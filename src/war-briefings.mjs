import { domesticTime } from './clock.mjs';
import { frontControl, sectorControllers } from './diplomacy.mjs';
import { canReadWarIntel } from './intelligence.mjs';
import { UNIT_NAMES } from './battle-units.mjs';

export const WAR_BRIEFING_ABSENCE = 45_000;
const units = Object.keys(UNIT_NAMES);

const coalitions = (war, id) => war.attackers.includes(id) ? [war.attackers, war.defenders]
  : war.defenders.includes(id) ? [war.defenders, war.attackers] : [[], []];
const cumulativeLosses = (war, id) => Object.fromEntries(units.map(type => [
  type, war.unitLosses?.[id]?.[type] ?? (type === 'troops' ? war.casualties?.[id] ?? 0 : 0),
]));
const supportValue = (war, id) => war.supportPrecise?.[id] ?? war.support?.[id];

function controlSnapshot(world, war, legal) {
  if (war.status === 'ended') {
    if (war.finalSectorControl) return war.finalSectorControl;
    // Older completed wars saved changes relative to the final provisional front.
    const captured = war.battles?.[0]?.controlEnd;
    if (!captured) return legal;
    const final = structuredClone(captured);
    for (const { region, sector, to } of war.territoryOutcome ?? []) {
      if (final[region]) final[region][sector] = to;
    }
    return final;
  }
  return sectorControllers(world, war, frontControl(war));
}

function activityBaseline(world, nation, at) {
  const wars = Object.fromEntries(world.wars.flatMap(war => {
    const [side] = coalitions(war, nation.id);
    if (!side.length || war.status === 'ended') return [];
    const legal = sectorControllers(world, war);
    return [[war.id, {
      battleDays: war.battleDays ?? 0, spent: war.spent?.[nation.id] ?? 0, support: supportValue(war, nation.id),
      legal, control: controlSnapshot(world, war, legal), status: war.status,
      losses: Object.fromEntries([...war.attackers, ...war.defenders].map(id => [id, cumulativeLosses(war, id)])),
    }]];
  }));
  return { nationId: nation.id, at, wars };
}

export function initializeWarBriefings(world, now) {
  if (!world || world.warBriefingsSeeded) return false;
  world.warBriefingsSeeded = true;
  for (const nation of Object.values(world.nations)) {
    if (!nation.owner) continue;
    const player = world.players[nation.owner] ??= {};
    player.warBriefingBaseline ??= activityBaseline(world, nation, now);
  }
  return true;
}

function territorialChanges(world, war, before) {
  const legal = sectorControllers(world, war);
  const current = controlSnapshot(world, war, legal);
  const startingLegal = before?.legal ?? war.initialSectorControl ?? legal;
  const startingControl = before?.control ?? startingLegal;
  return Object.entries(current).flatMap(([region, sectors]) => sectors.flatMap((to, sector) => {
    const oldLegal = startingLegal[region]?.[sector] ?? region;
    if (war.status === 'ended' && oldLegal !== to) return [{ region, sector, from: oldLegal, to, settled: true }];
    const from = startingControl[region]?.[sector] ?? region;
    return from === to ? [] : [{ region, sector, from, to }];
  }));
}

function estimatedCasualties(world, war, nation, target, from, to, newWar) {
  const weekly = war.weekly?.[nation.id];
  const archive = (world.intelArchives?.[nation.id] ?? []).flatMap(report => {
    const field = report.fields?.losses;
    return report.warId === war.id && report.target === target && !report.source && field?.confidence === 'estimated'
      ? [{ at: report.at, troops: field.metrics?.troops }] : [];
  });
  const samples = [...archive, { at: weekly?.at, troops: weekly?.estimates?.[target]?.estimatedCasualties }]
    .filter(sample => sample.at >= from && sample.at <= to && Number.isFinite(sample.troops))
    .sort((a, b) => a.at - b.at);
  const first = newWar ? { at: Math.max(from, war.fightingSince ?? war.startsAt ?? from), troops: 0 } : samples[0];
  const last = samples.at(-1);
  if (!first || !last || last.at <= first.at || last.troops < first.troops) return undefined;
  return { troops: last.troops - first.troops, from: first.at, to: last.at };
}

function reportFor(world, war, nation, baseline, to) {
  const [friends, foes] = coalitions(war, nation.id);
  const { at: from } = baseline;
  const before = baseline.wars[war.id];
  const newWar = !before && (war.declaredAt ?? war.startsAt) >= from;
  if (!friends.length || (!before && !newWar) || (war.status === 'ended' && war.endedAt <= from)) return null;
  const sectors = territorialChanges(world, war, before);
  const spending = Math.round(Math.max(0, (war.spent?.[nation.id] ?? 0) - (before?.spent ?? 0)) * 100) / 100;
  const oldSupport = before?.support ?? war.supportAtEntry?.[nation.id];
  const newSupport = supportValue(war, nation.id);
  const supportDelta = Number.isFinite(oldSupport) && Number.isFinite(newSupport)
    ? Math.round((newSupport - oldSupport) * 10) / 10 : null;
  const losses = id => {
    const total = cumulativeLosses(war, id);
    return Object.fromEntries(units.map(type => [type, Math.max(0, total[type] - (before?.losses[id]?.[type] ?? 0))]));
  };
  const changed = newWar || war.status !== before?.status || (war.battleDays ?? 0) > (before?.battleDays ?? 0) ||
    sectors.length || spending || supportDelta || [...friends, ...foes].some(id => !Object.hasOwn(before?.losses ?? {}, id)) ||
    friends.some(id => Object.values(losses(id)).some(Boolean));
  if (!changed) return null;
  const current = domesticTime(world, to);
  const opponents = foes.map(id => {
    const finalIntel = war.status === 'ended' && world.intelArchives?.[nation.id]?.some(report =>
      report.warId === war.id && report.target === id && !report.source && report.final && report.fields?.losses?.confidence === 'confirmed');
    if (canReadWarIntel(war, nation, id, 'losses', current) || finalIntel) return { id, losses: losses(id) };
    const estimate = estimatedCasualties(world, war, nation, id, from, to, newWar);
    return estimate ? { id, estimate } : { id };
  });
  return {
    id: `${war.id}:${from}:${to}`, warId: war.id, from, to,
    attackers: [...war.attackers], defenders: [...war.defenders],
    own: { id: nation.id, losses: losses(nation.id) },
    allies: friends.filter(id => id !== nation.id).map(id => ({ id, losses: losses(id) })),
    opponents, sectors, spending, supportDelta,
    status: war.status, ended: war.status === 'ended', ...(war.result ? { result: war.result } : {}),
  };
}

export function recordWarPresence(world, user, nation, now) {
  if (!user?.id) return false;
  if (!nation || nation.owner !== user.id) {
    if (world.players[user.id]) delete world.players[user.id].warBriefingBaseline;
    return false;
  }
  const player = world.players[user.id] ??= {};
  const baseline = player.warBriefingBaseline;
  if (baseline?.nationId === nation.id && now < baseline.at) return false;
  const returning = baseline?.nationId === nation.id && now - baseline.at > WAR_BRIEFING_ABSENCE;
  if (returning) {
    const reports = world.wars.map(war => reportFor(world, war, nation, baseline, now)).filter(Boolean);
    if (reports.length) player.warBriefings = [...reports, ...(player.warBriefings ?? [])];
  }
  player.warBriefingBaseline = activityBaseline(world, nation, now);
  return Boolean(returning);
}

export function viewWarBriefings(world, user, nation) {
  if (!user?.id || !nation || nation.owner !== user.id) return [];
  return (world.players[user.id]?.warBriefings ?? []).filter(report => report.own.id === nation.id);
}

export function readWarBriefing(world, user, nation, id) {
  if (!viewWarBriefings(world, user, nation).some(report => report.id === id)) throw new Error('War briefing not found.');
  const player = world.players[user.id];
  player.warBriefings = player.warBriefings.filter(report => report.id !== id);
}
