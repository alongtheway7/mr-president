import { realDomesticDeadline } from './clock.mjs';
import { canReadWarIntel, COVERAGE_MAX, hasIntelAdvisor, hasWarRecon, INTEL_CATEGORIES, INTEL_DAY, intelCoverage,
  intelDisruption, intelEstimateMargin, intelligenceLevel, LIVE_INTEL_LEVEL, opposingCountries } from './intelligence.mjs';

const categories = Object.keys(INTEL_CATEGORIES);
const equipment = ['tanks', 'jets', 'ships'];
const units = ['troops', ...equipment];
const maxReports = 160;
const maxWorldReports = 640;
const allies = (world, nation, other) => world.relations[[nation, other].sort().join('|')]?.status === 'allied';
const ownedReports = (world, id) => world.intelArchives?.[id] ?? [];

function actualMetrics(war, target, category) {
  const force = war.forces?.[target];
  if (!force) return null;
  switch (category) {
    case 'troops': return { troops: force.remaining.troops ?? 0 };
    case 'equipment': return Object.fromEntries(equipment.map(kind => [kind, force.remaining[kind] ?? 0]));
    case 'losses': return Object.fromEntries(units.map(kind => [kind, war.unitLosses?.[target]?.[kind]
      ?? (kind === 'troops' ? war.casualties?.[target] ?? 0 : 0)]));
    case 'reinforcements': {
      const joined = target !== war.attacker && target !== war.defender;
      return { troopsJoined: joined ? force.initial?.troops ?? 0 : force.reinforcedTroops ?? 0,
        tanksJoined: joined ? force.initial?.tanks ?? 0 : 0,
        aircraftJoined: joined ? force.initial?.jets ?? 0 : 0,
        shipsInbound: war.battleDays < force.shipsArrive ? force.remaining.ships ?? 0 : 0 };
    }
    case 'readiness': {
      const rate = war.ratings?.[target];
      return rate ? { effectivePower: rate.power, readiness: rate.readiness * 100 } : null;
    }
  }
}

function trueValues(war, target, category) {
  const metrics = actualMetrics(war, target, category);
  if (!metrics) return null;
  return Object.fromEntries(Object.entries(metrics).filter(([, value]) => Number.isFinite(value)).map(([key, value]) =>
    [key, key === 'effectivePower' ? Math.round(value * 10) / 10 : Math.floor(value)]));
}

function estimatedValues(values, margin) {
  const metrics = Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, Math.max(0, Math.round(value * (1 + (Math.random() * 2 - 1) * margin)))]));
  if (metrics.readiness > 100) metrics.readiness = 100;
  return metrics;
}

function compareValues(previous, current) {
  if (!previous || previous.confidence !== current.confidence || !previous.metrics) return {};
  return Object.fromEntries(Object.entries(current.metrics).flatMap(([key, value]) => {
    const before = previous.metrics[key];
    if (!Number.isFinite(before) || before === value) return [];
    return [[key, Math.round((value - before) * 10) / 10]];
  }));
}

function snapshot(war, nation, target, now, at, previous, final) {
  const fields = {};
  const observed = final && war.status === 'ended' ? { ...war, status: 'active' } : war;
  for (const category of categories) {
    const exact = canReadWarIntel(observed, nation, target, category, now);
    const coverage = intelCoverage(nation, target, category);
    if (!exact && !coverage && !['losses', 'readiness'].includes(category)) continue;
    const actual = trueValues(war, target, category);
    if (!actual || !Object.keys(actual).length) continue;
    const margin = intelEstimateMargin(nation, coverage);
    const field = { confidence: exact ? 'confirmed' : 'estimated', metrics: exact ? actual : estimatedValues(actual, margin),
      ...(!exact && hasIntelAdvisor(nation) ? { margin } : {}) };
    fields[category] = { ...field, changes: compareValues(previous?.fields[category], field) };
  }
  return { warId: war.id, target, at, virtualAt: now, final, fields };
}

function pushReport(world, id, report) {
  const archive = ((world.intelArchives ??= {})[id] ??= []);
  world.intelSequence = (world.intelSequence ?? 0) + 1;
  archive.unshift({ ...report, id: `intel-${world.intelSequence}` });
  if (archive.length > maxReports) archive.length = maxReports;
  const archives = Object.values(world.intelArchives).filter(entries => entries.length);
  const total = archives.reduce((sum, entries) => sum + entries.length, 0);
  if (total > maxWorldReports) {
    const time = entry => entry.receivedAt ?? entry.at;
    const oldest = archives.reduce((a, b) => time(a.at(-1)) <= time(b.at(-1)) ? a : b);
    oldest.pop();
  }
}

export function archiveWarIntelligence(world, now, at, ended = new Set()) {
  for (const war of world.wars) {
    const final = ended.has(war.id);
    if ((!final && war.status === 'ended') || !war.fightingSince) continue;
    for (const id of [...war.attackers, ...war.defenders]) {
      const nation = world.nations[id];
      if (!nation?.owner) continue;
      for (const target of opposingCountries(war, id)) {
        if (!war.forces?.[target] || intelDisruption(war, nation, target, now)) continue;
        const reports = ownedReports(world, id);
        const previous = reports.find(report => !report.source && report.warId === war.id && report.target === target);
        const covered = categories.some(category => intelCoverage(nation, target, category) > 0);
        const recon = hasWarRecon(war, nation, target, now);
        const live = recon || (intelligenceLevel(nation) >= LIVE_INTEL_LEVEL &&
          categories.some(category => intelCoverage(nation, target, category) >= COVERAGE_MAX));
        const frequency = live ? 1 : covered ? 3 : 7;
        if (!previous && !covered && !recon && !final && !war.weekly?.[id]?.estimates) continue;
        const signature = categories.map(category => [intelCoverage(nation, target, category),
          canReadWarIntel(war, nation, target, category, now)]).flat().join(':');
        if (!final && previous && signature === previous.signature && now - previous.virtualAt < frequency * INTEL_DAY) continue;
        const next = snapshot(war, nation, target, now, at, previous, final);
        if (Object.keys(next.fields).length) pushReport(world, id, { ...next, signature });
      }
    }
  }
}

function reportsFor(world, nation) {
  return ownedReports(world, nation.id).filter(report => !report.source || report.recipient === nation.owner);
}

export function intelligenceAction(world, nation, action, now) {
  const player = world.players[nation.owner] ??= {};
  if (action.type === 'intelSharing') {
    if (typeof action.enabled !== 'boolean') throw new Error('Choose whether to receive allied reports.');
    player.acceptsIntel = action.enabled;
    return;
  }
  const reports = reportsFor(world, nation);
  if (action.type === 'readIntelReport') {
    const all = action.reportId === 'all';
    const index = reports.findIndex(report => report.id === action.reportId);
    if (!all && index === -1) throw new Error('That report is unavailable.');
    const read = new Set(player.intelRead ?? []);
    const target = reports[index]?.target;
    // Reports arrive newest first. Leave any newer report unread if the player acted from an older tab.
    player.intelRead = reports.filter((report, position) =>
      all || read.has(report.id) || (report.target === target && position >= index)).map(report => report.id);
    return;
  }
  const report = reports.find(item => item.id === action.reportId && !item.source);
  const recipient = Object.hasOwn(world.nations, action.target) && world.nations[action.target];
  if (!report || !recipient?.owner || recipient.owner === nation.owner || !allies(world, nation.id, recipient.id) ||
      !world.players[recipient.owner]?.acceptsIntel || report.target === recipient.id) {
    throw new Error('Choose an original report and a consenting player ally.');
  }
  if (ownedReports(world, recipient.id).some(item => item.originId === report.id && item.source === nation.id && item.recipient === recipient.owner)) {
    throw new Error('You already shared this report with that ally.');
  }
  pushReport(world, recipient.id, { ...structuredClone(report), source: nation.id, sourceName: nation.name, originId: report.id,
    recipient: recipient.owner, receivedAt: now });
}

export function viewIntelligence(world, nation, now) {
  if (!nation?.owner) return null;
  const player = world.players[nation.owner];
  const read = new Set(player?.intelRead ?? []);
  const ownReports = reportsFor(world, nation);
  const openWars = world.wars.filter(war => war.status !== 'ended' && opposingCountries(war, nation.id).length);
  const current = openWars.flatMap(war => opposingCountries(war, nation.id).map(target => {
    const previous = ownReports.find(report => !report.source && report.warId === war.id && report.target === target);
    const blocked = intelDisruption(war, nation, target, now);
    const fields = {};
    for (const category of categories) {
      const exact = canReadWarIntel(war, nation, target, category, now);
      const actual = exact ? trueValues(war, target, category) : null;
      const saved = previous?.fields[category];
      if (actual && Object.keys(actual).length) {
        const field = { confidence: 'confirmed', metrics: actual };
        fields[category] = { ...field, changes: compareValues(saved, field), at: world.lastTick };
      } else if (saved) {
        fields[category] = { ...saved, at: previous.at,
          stale: Boolean(blocked || saved.confidence === 'confirmed' || now - previous.virtualAt > 8 * INTEL_DAY) };
      }
    }
    return { warId: war.id, target, fields,
      disruptionEndsAt: blocked ? realDomesticDeadline(world, blocked.until) : null,
      counterReadyAt: realDomesticDeadline(world, war.intelDisruptions?.[target]?.[nation.id]?.readyAt),
      reconEndsAt: hasWarRecon(war, nation, target, now) ? realDomesticDeadline(world, war.recon[nation.id][target]) : null };
  }));
  const recipients = Object.values(world.nations).filter(other => other.owner && other.owner !== nation.owner &&
    allies(world, nation.id, other.id) && world.players[other.owner]?.acceptsIntel).map(other => other.id);
  const unreadNations = new Set();
  const reports = ownReports.map(({ recipient, signature, virtualAt, originId, ...report }) => {
    const unread = !read.has(report.id) && !unreadNations.has(report.target);
    if (unread) unreadNations.add(report.target);
    return { ...report, unread };
  });
  return { current, acceptsSharing: Boolean(player?.acceptsIntel), recipients,
    unread: unreadNations.size, reports };
}
