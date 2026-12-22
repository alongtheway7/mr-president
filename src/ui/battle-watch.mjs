import { BATTLE_STANCES, contestedFrontFraction, ENGAGEMENT_DAYS, frontControl, FRONT_SECTORS, sectorThresholds } from '../diplomacy.mjs';
import { BATTLE_SCALES, UNIT_NAMES } from '../battle-units.mjs';
import { INTEL_CATEGORIES } from '../intelligence.mjs';
import { sectorOrder, sectorUnit } from '../sectors.mjs';
import { frontGeometry } from './geometry.mjs';
import { battleLights } from '../battle-lights.mjs';
import { pushBattleCallout, stopBattleFx, syncBattleFx } from './battle-fx.mjs';
import {
  amount, app, button, byId, clamp, coalitionName, countdown, dateFormat, forceColors, gameDate, html, intelMetricNames,
  isParticipant, movementText, sectorCountOf, sectorName, shortDate, svg, unitPaths, units as compactUnits, watchSide,
} from './store.mjs';
import { color } from './tokens.mjs';
import { joinButtons } from './desk-diplomacy.mjs';
import { battleUpdateText, groupBattleLog } from './war-labels.mjs';

export const watchTerritoryColor = (war, id, captured = false) => {
  const side = watchSide(war, id);
  if (captured) return side === 'attackers' ? '#8a3524' : side === 'defenders' ? '#25496b' : color.edge;
  return side === 'attackers' ? '#43201a' : side === 'defenders' ? '#1b3146' : color.land;
};

function currentGameYear() {
  const date = gameDate(Date.now() + app.clockOffset);
  return (date && Number.isFinite(+date) ? date.getUTCFullYear() : null) ?? app.state.world?.startYear ?? 2026;
}

// A unit as seen from above: lights in formation, with dark gaps where some have gone out.
export function battleSprite(kind, scale, facing = 1, strength = 1, year = currentGameYear()) {
  const flip = facing < 0 ? -1 : 1;
  const sprite = svg('g', { class: `battle-sprite sprite-${kind}`, transform: `scale(${scale * flip} ${scale})` });
  const { shape, lights } = battleLights(kind, year, strength);
  sprite.append(svg('circle', { r: 21, class: 'swarm-glow' }));
  for (const { x, y, lit } of lights) sprite.append(svg('path', { d: shape, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`, class: lit ? 'light' : 'light out' }));
  return sprite;
}

export function fixedForceMarker([x, y], attributes = {}) {
  return svg('g', { ...attributes, 'data-map-x': x, 'data-map-y': y });
}

// Where the war is being fought: on the front inside the contested sector, or the attacked country.
export function warFront(war) {
  const { region, holder, order, count, fraction } = contestedFront(war);
  return frontGeometry({ region, order, count, advancer: holder, fraction });
}

export function warAnchor(war, front = war.fightingSince ? warFront(war) : null) {
  if (front) return front.point;
  const centroid = app.features.get(war.defender)?.properties.centroid;
  return centroid && app.projection ? app.projection(centroid) : null;
}

export function watchFormationFrame() {
  if (!app.watchView) return null;
  const stage = byId('map-stage').getBoundingClientRect();
  const header = byId('battle-watch').getBoundingClientRect();
  const stats = byId('battle-watch-stats').getBoundingClientRect();
  const top = Math.max(24, header.bottom - stage.top + 22);
  const bottom = Math.max(top + 60, stats.top - stage.top - 26);
  return { left: 48, right: Math.max(96, app.mapSize[0] - 48), top, bottom };
}

export function withinWatchFrame(x, y, zoom, frame) {
  const px = x * zoom + app.transform.x;
  const py = y * zoom + app.transform.y;
  return px >= frame.left && px <= frame.right && py >= frame.top && py <= frame.bottom;
}

export function watchFormationPosition(node, x, y, zoom, placed, frame) {
  const clampX = value => (clamp(value * zoom + app.transform.x, frame.left, frame.right) - app.transform.x) / zoom;
  const clampY = value => (clamp(value * zoom + app.transform.y, frame.top, Math.max(frame.top, frame.bottom)) - app.transform.y) / zoom;
  const px = clampX(x + Number(node.dataset.offsetX) / zoom);
  const py = clampY(y + Number(node.dataset.offsetY) / zoom);
  const side = node.dataset.watchSide === 'attackers' ? -1 : 1;
  for (const offset of [0, 38, -38, 72, -72]) {
    const candidate = clampY(py + offset * side / zoom);
    if (!placed.some(([a, b]) => Math.abs(px - a) * zoom < 76 && Math.abs(candidate - b) * zoom < 38)) {
      return [px, candidate];
    }
  }
  return [px, py];
}

export function watchBattle(war) {
  return war.engagement ?? war.battles?.[0];
}

const lossSummary = losses => Object.entries(losses)
  .map(([type, count]) => `${UNIT_NAMES[type]} −${amount(count)}`).join(' · ');

export function watchRecords(war) {
  const records = new Map();
  for (const battle of [war.engagement, ...(war.battles ?? [])].filter(Boolean)) {
    for (const event of battle.timeline ?? []) {
      if (event.type === 'arrival') {
        const name = app.nations.get(event.id)?.name ?? event.id;
        records.set(`arrival:${event.id}`, { at: event.at, kind: 'arrival', side: event.side, text: `${name} joined the coalition.` });
      } else if (event.type === 'fleet') {
        const name = app.nations.get(event.id)?.name ?? event.id;
        records.set(`fleet:${event.at}:${event.id}`, {
          at: event.at, kind: 'fleet', side: event.side,
          text: `${name} fleet arrived offshore for naval bombardment.`,
          callout: `${name} fleet offshore`,
        });
      } else if (event.type === 'stance') {
        const name = app.nations.get(event.id)?.name ?? event.id;
        const label = BATTLE_STANCES[event.stance]?.label ?? event.stance;
        records.set(`stance:${event.at}:${event.id}`, {
          at: event.at, kind: 'stance', side: event.side,
          text: `${name} ordered ${label.toLowerCase()}.`,
          callout: `${label}`,
        });
      } else if (event.type === 'control') {
        for (const change of event.changes) {
          const side = war.attackers.includes(change.to) ? 'attackers' : 'defenders';
          const name = app.nations.get(change.to)?.name ?? change.to;
          records.set(`control:${event.at}:${change.region}:${change.sector}`, {
            at: event.at, kind: 'front', side,
            text: `${name} took control of the ${sectorName(change.region, change.sector).toLowerCase()}.`,
            callout: `${sectorName(change.region, change.sector)} captured`,
          });
        }
      }
    }
  }
  for (const report of war.reports ?? []) {
    for (const [id, losses] of Object.entries(report.unitLosses ?? {})) {
      const side = war.attackers.includes(id) ? 'attackers' : 'defenders';
      const name = app.nations.get(id)?.name ?? id;
      const summary = lossSummary(losses);
      const firstType = Object.keys(losses)[0];
      if (summary) records.set(`loss:${report.at}:${id}`, {
        at: report.at, kind: 'loss', side, types: Object.keys(losses), nation: id, tally: losses,
        text: `${name} losses · ${summary}`,
        callout: `−${amount(losses[firstType])} ${UNIT_NAMES[firstType].toLowerCase()}`,
      });
    }
  }
  return records;
}

function battleIntel(war) {
  const own = app.state.nationId;
  const opponents = war.attackers.includes(own) ? war.defenders : war.defenders.includes(own) ? war.attackers : [];
  const intelligence = app.state.intelligence;
  if (!opponents.length || !intelligence) return [];
  if (war.status !== 'ended') {
    return (intelligence.current ?? []).filter(report =>
      report.warId === war.id && opponents.includes(report.target) && Object.keys(report.fields).length);
  }
  const reports = (intelligence.reports ?? []).filter(report => report.warId === war.id && !report.source);
  return opponents.flatMap(target => {
    const report = reports.find(entry => entry.target === target && entry.final)
      ?? reports.find(entry => entry.target === target);
    return report ? [report] : [];
  });
}

function renderBattleIntel(report) {
  const country = app.nations.get(report.target)?.name ?? report.target;
  const fields = Object.entries(report.fields).map(([category, data]) => {
    const heading = category === 'losses' ? 'Campaign losses' : INTEL_CATEGORIES[category];
    const confirmed = data.confidence === 'confirmed';
    const status = confirmed ? 'Confirmed' : 'Estimated';
    const confidence = data.stale ? `Stale · ${status.toLowerCase()}` : status;
    const at = data.at ?? report.at;
    const time = Number.isFinite(at) ? `<time>${html(dateFormat.format(gameDate(at)))}</time>` : '';
    const metrics = Object.entries(data.metrics).map(([key, value]) => {
      if (key === 'readiness') return `${amount(value)}% readiness`;
      return `${amount(value)} ${(intelMetricNames[key] ?? key).toLowerCase()}`;
    }).join(' · ');
    return `<li><div><strong>${html(heading)}</strong><span class="intel-confidence ${data.stale ? 'stale' : confirmed ? 'confirmed' : 'estimated'}">${confidence}</span></div>
      <p>${html(metrics)}</p>${time}</li>`;
  }).join('');
  return `<div class="battle-intel-report"><h4>${html(country)}</h4><ul>${fields}</ul></div>`;
}

export function paintWatchOverlay(war) {
  app.watchLayer.replaceChildren();
  app.watchLabels.replaceChildren();
  if (!war || !app.projection) {
    stopBattleFx();
    return;
  }
  const battle = watchBattle(war);
  const target = battle?.coordinates ? app.projection(battle.coordinates) : warAnchor(war);
  if (!target) {
    stopBattleFx();
    return;
  }

  const { k, x, y } = app.transform;
  const screen = ([a, b]) => [a * k + x, b * k + y];
  const [width] = app.mapSize;
  const frame = fixedForceMarker(target, { class: 'watch-regional-frame', transform: `translate(${target.join(' ')}) scale(${1 / k})` });
  app.watchLayer.append(frame);

  const front = contestedFront(war);
  const captured = new Set(front.order.slice(0, front.count));
  const townSide = place => {
    if (!place.region) return null;
    const nation = app.nations.get(place.region);
    const controller = place.region === front.region && captured.has(place.sector)
      ? front.holder
      : nation?.territoryHoldings?.[place.sector] ?? nation?.occupiedBy ?? place.region;
    return watchSide(war, controller);
  };

  syncBattleFx(war, target);

  const major = place => (place.population ?? 0) >= 250_000;
  const distance = point => Math.hypot(point[0] - target[0], point[1] - target[1]) * k;
  // The nearest places, with large cities counting as closer than they are.
  const nearby = (war.battlePlaces ?? []).map(place => ({ ...place, point: app.projection(place.coordinates) }))
    .filter(({ point }) => point && distance(point) > 12)
    .sort((a, b) => distance(a.point) / (major(a) ? 1.6 : 1) - distance(b.point) / (major(b) ? 1.6 : 1));

  const bounds = watchFormationFrame();
  const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  // Screen boxes already taken by the unit markers, so that names are not printed under them.
  const taken = [...(app.forceLayer?.children ?? [])].filter(node => node.dataset.watchSide && node.style.display !== 'none').map(node => {
    const [px, py] = screen([Number(node.dataset.groundX ?? node.dataset.mapX), Number(node.dataset.groundY ?? node.dataset.mapY)]);
    return [px - 32, py - 20, px + 32, py + 30];
  });

  const siteName = battle?.location?.split(',')[0] ?? app.nations.get(war.defender)?.name;
  let shown = 0;
  for (const [index, place] of [{ name: siteName, point: target }, ...nearby].entries()) {
    if (!place.name) continue;
    const [px, py] = screen(place.point);
    const extent = Math.min(place.name.length * 6.8 + 14, 155);
    const left = px + extent > width - 12;
    const box = index ? [left ? px - extent : px - 5, py - 14, left ? px + 5 : px + extent, py + 7]
      : [px - extent / 2 - 8, py - 44, px + extent / 2 + 8, py + 8];
    if (index && (box[0] < 10 || box[2] > width - 10 || box[1] < bounds.top - 14 || box[3] > bounds.bottom + 14 ||
      taken.some(other => overlaps(box, other)))) continue;
    const side = index ? townSide(place) : null;
    const cls = !index ? 'watch-city watch-objective' : major(place) ? 'watch-city watch-major-city' : 'watch-city watch-town';
    const dot = svg('g', {
      class: cls,
      ...(side ? { 'data-side': side } : {}),
      transform: `translate(${place.point.join(' ')}) scale(${1 / k})`,
    });
    if (!index) {
      dot.append(svg('path', { d: 'M0 0V-24', class: 'watch-flag-pole' }));
      dot.append(svg('path', { d: 'M0 -24h15l-4 5 4 5H0z', class: 'watch-flag' }));
      dot.append(svg('circle', { r: 4.5 }));
    } else if (major(place)) {
      dot.append(svg('rect', { x: -3.5, y: -3.5, width: 7, height: 7, transform: 'rotate(45)' }));
    } else {
      dot.append(svg('circle', { r: 2.8 }));
    }
    const name = svg('text', { x: index ? (left ? -9 : 9) : 0, y: index ? -6 : -31,
      'text-anchor': index ? (left ? 'end' : 'start') : 'middle' });
    name.textContent = place.name;
    dot.append(name);
    app.watchLabels.append(dot);
    taken.push(box);
    if (index && ++shown >= NEARBY_LABELS) break;
  }

  // Pin recent completed battles on the theatre map to show the campaign trail.
  for (const past of (war.battles ?? []).slice(0, 8)) {
    if (!past.coordinates || past.number === battle?.number) continue;
    const pt = app.projection(past.coordinates);
    if (!pt || distance(pt) < 16) continue;
    const [px, py] = screen(pt);
    if (px < 16 || px > width - 16 || py < bounds.top || py > bounds.bottom) continue;
    const side = ['attackers', 'defenders'].includes(past.result) ? past.result : 'neutral';
    const pin = svg('g', {
      class: 'watch-past-battle',
      'data-side': side,
      transform: `translate(${pt.join(' ')}) scale(${1 / k})`,
    });
    pin.append(svg('circle', { r: 7.5 }));
    const num = svg('text', { x: 0, y: 3, 'text-anchor': 'middle' });
    num.textContent = String(past.number ?? '');
    const title = svg('title');
    const winner = side === 'neutral' ? 'Inconclusive' : `${coalitionName(war, side)} victory`;
    title.textContent = `${past.name} — ${winner}`;
    pin.append(num, title);
    app.watchLabels.append(pin);
  }
}

const NEARBY_LABELS = 7;

const LOG_ICONS = {
  front: 'M3 1h2v14H3zM5 2h9l-2 3.5L14 9H5z',
  arrival: 'M7 2h2v5h5v2H9v5H7V9H2V7h5z',
  fleet: unitPaths.ships,
  stance: 'M2 3l6 5-6 5zM8 3l6 5-6 5z',
  loss: 'M3 2l5 4.6L13 2l1 1-4.6 5 4.6 5-1 1-5-4.6L3 14l-1-1 4.6-5L2 3z',
  status: 'M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  open: 'M2 1l9 9 1-1 2 3-2 2-3-2 1-1-9-9zM14 1l-9 9-1-1-2 3 2 2 3-2-1-1 9-9z',
  end: 'M8 1l2 5h5l-4 3.2L12.5 15 8 11.7 3.5 15 5 9.2 1 6h5z',
};
const LOG_LABELS = { front: 'Sector captured', arrival: 'Ally joined', fleet: 'Fleet arrived', stance: 'Orders changed',
  loss: 'Losses', status: 'Front report', open: 'Battle opened', end: 'Battle ended' };

export function renderWatchFeed(war) {
  const battle = watchBattle(war);
  const records = watchRecords(war);
  const previous = war.engagement && war.battles?.[0];
  const start = previous?.endedAt ?? battle?.startedAt ?? war.fightingSince ?? 0;
  const end = battle?.endedAt ?? Infinity;
  if (battle?.startedAt) records.set(`open:${battle.number}`, {
    at: battle.startedAt, kind: 'open', text: `Combat opened at ${battle.location ?? battle.name}.`,
  });
  for (const report of war.reports ?? []) {
    if (report.message) {
      const fullText = battleUpdateText(report);
      records.set(`report:${report.at}`, { at: report.at, kind: 'status', text: fullText });
    }
  }
  const completed = battle?.endedAt ? battle : previous;
  if (completed?.endedAt) {
    const side = ['attackers', 'defenders'].includes(completed.result) ? completed.result : null;
    const winner = side ? coalitionName(war, side) : '';
    records.set(`end:${completed.number}`, { at: completed.endedAt, side, kind: 'end',
      text: winner ? `${winner} won ${completed.name}.` : completed.result === 'ceasefire' ? 'A ceasefire ended the battle.' : 'The battle ended without a decisive winner.' });
  }
  const list = byId('battle-watch-feed-items');
  const entries = groupBattleLog([...records].filter(([, entry]) => entry.at >= start && entry.at <= end)).slice(0, 18);
  const active = new Set(entries.map(entry => entry.key));
  for (const item of [...list.children]) if (!active.has(item.dataset.logKey)) item.remove();
  for (const [index, entry] of entries.entries()) {
    let line = [...list.children].find(item => item.dataset.logKey === entry.key);
    if (!line) {
      line = document.createElement('li');
      line.dataset.logKey = entry.key;
      if (entry.side) line.dataset.side = entry.side;
      const kind = LOG_ICONS[entry.kind] ? entry.kind : 'status';
      line.dataset.kind = kind;
      const icon = svg('svg', { viewBox: '0 0 16 16', class: 'watch-log-icon', role: 'img', 'aria-label': LOG_LABELS[kind] });
      icon.append(svg('path', { d: LOG_ICONS[kind] }));
      line.append(icon, document.createElement('time'), document.createElement('span'));
    }
    const [, time, text] = line.children;
    const latest = dateFormat.format(gameDate(entry.to));
    const stamp = entry.count > 1 ? `${latest} · ×${entry.count} since ${dateFormat.format(gameDate(entry.from))}` : latest;
    const message = entry.kind === 'loss' && entry.count > 1
      ? `${app.nations.get(entry.nation)?.name ?? entry.nation} losses · ${lossSummary(entry.tally)}` : entry.text;
    // Only rewrite what changed, so a screen reader is not told about an unchanged row again.
    if (time.textContent !== stamp) time.textContent = stamp;
    if (text.textContent !== message) text.textContent = message;
    if (list.children[index] !== line) list.insertBefore(line, list.children[index] ?? null);
  }
  byId('battle-watch-feed-status').textContent = war.status === 'paused' ? 'Paused'
    : battle?.endedAt ? 'Battle complete' : entries.length ? 'Live dispatches' : 'Awaiting combat';
}

function domainChip(name, domain, war, isNaval = false) {
  if (!domain) return '';
  let text = 'None';
  let tone = 'none';
  if (isNaval && domain.leader === 'none' && (domain.attackersSailing || domain.defendersSailing)) {
    text = 'En route';
    tone = 'sailing';
  } else if (domain.leader === 'attackers') {
    text = `${app.nations.get(war.attacker)?.name ?? war.attacker} edge`;
    tone = 'attackers';
  } else if (domain.leader === 'defenders') {
    text = `${app.nations.get(war.defender)?.name ?? war.defender} edge`;
    tone = 'defenders';
  } else if (domain.leader === 'contested') {
    text = 'Contested';
    tone = 'contested';
  }
  return `<span class="watch-domain-chip" data-tone="${tone}"><b>${html(name)}</b> ${html(text)}</span>`;
}

export function renderWatchStats(war) {
  const battle = watchBattle(war);
  const own = app.state.nationId;
  const ownSide = ['attackers', 'defenders'].find(side => war[side].includes(own));
  const changes = (battle?.timeline ?? []).flatMap(event => event.type === 'control' ? event.changes : []);
  const gains = side => changes.filter(change => war[side].includes(change.to) && !war[side].includes(change.from)).length;
  const losses = side => changes.filter(change => war[side].includes(change.from) && !war[side].includes(change.to)).length;
  const sectors = ownSide ? `+${gains(ownSide)} / −${losses(ownSide)}`
    : ['attackers', 'defenders'].map(side => `${app.nations.get(side === 'attackers' ? war.attacker : war.defender)?.name ?? side} +${gains(side)}`).join(' · ');
  const report = war.reports?.[0];
  const enemyLosses = ownSide && report && Object.entries(report.losses ?? {})
    .filter(([id]) => !war[ownSide].includes(id));
  const latest = !report || !ownSide ? 'Awaiting report'
    : `Yours ${amount(report.losses?.[own] ?? 0)} · Foe ${enemyLosses.length
      ? `${amount(enemyLosses.reduce((total, [, loss]) => total + loss, 0))}` : 'unconfirmed'}`;

  const combat = war.status === 'ended' ? 'Concluded' : war.status === 'paused' ? 'Paused'
    : war.status === 'active' && war.fightingSince ? 'Live' : 'Pending';
  const scale = BATTLE_SCALES[battle?.scale ?? war.scale]?.label;
  byId('watch-combat').textContent = scale ? `${combat} · ${scale}` : combat;
  byId('watch-sectors').textContent = battle ? sectors : 'Awaiting battle';
  byId('watch-casualties').textContent = latest;
  // Casualty reports go to the countries fighting, so spectators are not shown an empty row.
  byId('watch-casualties').parentElement.hidden = !ownSide;

  const phaseEl = byId('battle-watch-phase');
  if (phaseEl) {
    phaseEl.textContent = war.status === 'ended' ? 'Concluded'
      : war.status === 'paused' ? 'Paused'
        : war.theater?.phase?.label ?? (war.fightingSince ? 'Active combat' : 'Mobilizing');
  }

  const domainsRoot = byId('watch-domains');
  if (domainsRoot) {
    const domains = war.theater?.domains;
    const htmlDomains = domains ? [
      domainChip('Air', domains.air, war),
      domainChip('Armor', domains.armor, war),
      domainChip('Naval', domains.naval, war, true),
    ].join('') : '';
    if (domainsRoot.innerHTML !== htmlDomains) domainsRoot.innerHTML = htmlDomains;
  }

  const stanceRoot = byId('watch-stance-bar');
  if (stanceRoot) {
    const canOrder = Boolean(ownSide && war.status !== 'ended');
    stanceRoot.hidden = !canOrder;
    if (canOrder) {
      const currentStance = war.ownStance ?? 'balanced';
      const stanceMarkup = `<span class="watch-stance-label">Orders</span>${Object.values(BATTLE_STANCES).map(stance => {
        const active = currentStance === stance.id;
        return `<button type="button" class="watch-stance-btn${active ? ' active' : ''}" data-cmd="act" data-action="setBattleStance" data-war-id="${html(war.id)}" data-stance="${stance.id}" title="${html(stance.summary)}" aria-pressed="${active}">${html(stance.short)}</button>`;
      }).join('')}`;
      if (stanceRoot.innerHTML !== stanceMarkup) stanceRoot.innerHTML = stanceMarkup;
    }
  }
}

function formatMod(factor) {
  if (!Number.isFinite(factor)) return null;
  const pct = Math.round((factor - 1) * 100);
  if (pct === 0) return '0%';
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`;
}

function renderDrivers(war, side) {
  const members = war[side];
  const entries = members.map(id => [id, war.ratings?.[id]]).filter(([, rating]) => rating);
  if (!entries.length) {
    const own = app.state.nationId;
    const ownNation = app.nations.get(own);
    const isEnemy = own && ((war.attackers.includes(own) && side === 'defenders') || (war.defenders.includes(own) && side === 'attackers'));
    const primaryTarget = side === 'attackers' ? war.attacker : war.defender;
    const canRecon = Boolean(isEnemy && war.status !== 'ended' && ownNation && !ownNation.intelMission);
    if (!isEnemy || war.status === 'ended') return '';
    const reconBtn = canRecon
      ? `<button type="button" class="button watch-recon-btn" data-cmd="intel-dispatch" data-mission="recon" data-target="${html(primaryTarget)}" data-war-id="${html(war.id)}">Dispatch recon (8 spy pts)</button>`
      : '';
    return `<div class="watch-drivers"><div class="watch-drivers-empty-row"><p class="watch-drivers-empty">Exact opposing figures require field recon or 3/3 intelligence coverage.</p>${reconBtn}</div></div>`;
  }
  const rows = entries.map(([id, r]) => {
    const name = app.nations.get(id)?.name ?? id;
    const pills = [
      Number.isFinite(r.readiness) ? `Readiness ${Math.round(r.readiness * 100)}%` : null,
      Number.isFinite(r.supportFactor) ? `Support ${formatMod(r.supportFactor)}` : null,
      Number.isFinite(r.armsFactor) && Math.abs(r.armsFactor - 1) >= 0.005 ? `Combined arms ${formatMod(r.armsFactor)}` : null,
      Number.isFinite(r.defenderBonus) && r.defenderBonus > 1 ? `Defense ${formatMod(r.defenderBonus)}` : null,
      Number.isFinite(r.territory) && Math.abs(r.territory - 1) >= 0.005 ? `Sectors ${formatMod(r.territory)}` : null,
      Number.isFinite(r.stanceFactor) && Math.abs(r.stanceFactor - 1) >= 0.005 ? `${BATTLE_STANCES[r.stance]?.short ?? 'Stance'} ${formatMod(r.stanceFactor)}` : null,
    ].filter(Boolean);
    return `<div class="watch-driver-row">
      <div class="watch-driver-head"><strong>${html(name)}</strong><span>${amount(r.power)} eff. power</span></div>
      ${pills.length ? `<div class="watch-driver-pills">${pills.map(p => `<span>${html(p)}</span>`).join('')}</div>` : ''}
    </div>`;
  }).join('');
  return `<div class="watch-drivers"><h4>Combat drivers</h4>${rows}</div>`;
}

export function renderWatchCoalitions(war, formations) {
  const root = byId('watch-coalitions');
  const tally = watchBattle(war)?.losses ?? {};
  const intelligence = battleIntel(war);
  const participant = isParticipant(war);
  const icon = (type, unknown = false) => `<svg viewBox="0 0 16 16" class="watch-card-icon${unknown ? ' unknown' : ''}" aria-hidden="true">
    <path d="${unitPaths[type]}"></path></svg>`;
  const markup = ['attackers', 'defenders'].map(side => {
    const entries = new Map(formations[side].map(item => [item.type, item]));
    const posture = BATTLE_STANCES[war.theater?.stances?.[side]]?.label;
    const members = war[side].map(id => app.nations.get(id)?.name ?? id).join(', ');
    const title = coalitionName(war, side);
    let withheld = false;
    const rows = Object.entries(UNIT_NAMES).map(([type, name]) => {
      const force = entries.get(type);
      const losses = war[side].flatMap(id => Object.hasOwn(tally, id) ? [tally[id][type] ?? 0] : []);
      const loss = losses.reduce((total, current) => total + current, 0);
      if (!force && !loss) return '';
      const known = force?.committed > 0;
      const pct = known ? Math.round(clamp(force.remaining / force.committed, 0, 1) * 100) : 0;
      const est = !known && force?.estimated > 0;
      const count = known
        ? `${amount(force.remaining)} / ${amount(force.committed)}`
        : est
          ? `~${amount(force.estimated)} est. (±${force.estimateMargin}%)`
          : !participant ? '' : force?.hidden.length ? 'Unconfirmed' : 'Unavailable';
      if (!known && !est) withheld = true;
      const icons = force ? icon(type).repeat(force.icons) + (force.hidden.length ? icon(type, true) : '') : '';
      return `<div class="watch-card-unit" data-unit-type="${type}">
        <div><strong>${name}</strong><span>${count}${known && force.hidden.length ? ' confirmed' : ''}</span></div>
        ${known ? `<div class="watch-strength-track" aria-hidden="true"><span style="width:${pct}%"></span></div>` : ''}
        ${icons ? `<div class="watch-card-icons" aria-hidden="true">${icons}</div>` : ''}
        ${losses.length ? `<small>${amount(loss)} confirmed lost</small>` : ''}</div>`;
    }).join('');
    const rivalReports = intelligence.filter(report => war[side].includes(report.target)).map(renderBattleIntel).join('');
    return `<article class="watch-coalition" data-side="${side}" aria-label="${html(title)}">
      <header class="watch-coalition-head">
        <div><h3>${html(title)}</h3><p class="watch-card-caption">${html(members)}</p></div>
        ${posture ? `<span class="watch-posture-pill">${html(posture)}</span>` : ''}
      </header>
      ${renderDrivers(war, side)}
      <div class="watch-units-block">${rows || '<p>No confirmed deployments.</p>'}</div>
      ${!participant && withheld ? '<p class="watch-card-caption">Exact strength is not public.</p>' : ''}
      ${rivalReports ? `<div class="watch-battle-intel"><strong>Field intelligence</strong>${rivalReports}</div>` : ''}</article>`;
  }).join('');
  if (markup !== app.watchView.coalitionMarkup) {
    root.innerHTML = markup;
    app.watchView.coalitionMarkup = markup;
  }
}

// One tug-of-war bar: where the front stands, which sectors have fallen and which way it is moving.
export function renderWatchScore(war) {
  const root = byId('watch-score');
  root.hidden = !war.fightingSince;
  renderRound(war);
  if (root.hidden) {
    byId('watch-lead').textContent = movementText(war);
    return;
  }
  const front = clamp((war.progress ?? 0) - (war.defenseProgress ?? 0), -1, 1);
  const position = `${50 + front * 50}%`;
  byId('watch-score-fill').style.width = position;
  const marker = byId('watch-score-marker');
  const motion = war.status === 'active' && ['attackers', 'defenders'].includes(war.frontMovement) ? war.frontMovement : 'holding';
  marker.style.left = position;
  marker.dataset.motion = motion;
  marker.textContent = motion === 'attackers' ? '▶' : motion === 'defenders' ? '◀' : '‖';
  const pips = byId('watch-score-pips');
  if (!pips.childElementCount) {
    pips.innerHTML = ['attackers', 'defenders'].flatMap(side => sectorThresholds.map(threshold =>
      `<i data-side="${side}" data-threshold="${threshold}" style="left:${50 + (side === 'attackers' ? 50 : -50) * threshold}%"></i>`)).join('');
  }
  for (const pip of pips.children) {
    const reached = (pip.dataset.side === 'attackers' ? front : -front) >= Number(pip.dataset.threshold);
    pip.classList.toggle('taken', reached);
  }
  for (const side of ['attackers', 'defenders']) byId(`watch-score-${side}`).textContent = coalitionName(war, side);
  byId('watch-lead').textContent = movementText(war);
  const caption = frontCaption(war);
  byId('watch-sector-label').textContent = caption;
  byId('watch-score-bar').setAttribute('aria-label',
    `${coalitionName(war, 'attackers')} against ${coalitionName(war, 'defenders')}. ${movementText(war)}. ${caption} Take all ${FRONT_SECTORS} sectors to win the war.`);
}

// Which country's ground is being fought over, and by whom.
export function contestedFront(war) {
  const { side, count, total: controlTotal } = frontControl(war);
  const counter = side === 'defenders';
  const region = counter ? war.attacker : war.defender;
  const holder = counter ? war.defender : war.attacker;
  const order = war.sectorOrder?.[region] ?? sectorOrder(app.geometry.get(region), app.geometry.get(holder));
  const total = war.sectorCounts?.[region] ?? order?.length ?? sectorCountOf(region) ?? controlTotal ?? FRONT_SECTORS;
  return {
    side, count, total, region, holder, order,
    sector: count < total ? order[count] : null,
    fraction: contestedFrontFraction(war, total),
  };
}

function frontCaption(war) {
  const { side, count, total, region, sector, fraction } = contestedFront(war);
  const target = app.nations.get(region)?.name ?? region;
  if (!side) return 'No ground has changed hands.';
  if (count >= total) return `${coalitionName(war, side)} holds all of ${target}.`;
  const pct = Math.round((fraction ?? 0) * 100);
  const rawName = sectorName(region, sector);
  const label = total === 50 ? rawName : rawName.toLowerCase();
  const unit = sectorUnit(total);
  const progress = pct > 0
    ? `${coalitionName(war, side)} holds ${pct}% of ${total === 50 ? `${label} (${target})` : `${target}’s ${label}`}.`
    : `Fighting in ${total === 50 ? `${label} (${target})` : `${target}’s ${label}`}.`;
  return count ? `${coalitionName(war, side)} holds ${count} of ${total} ${unit}. ${progress}` : progress;
}

function renderRound(war) {
  const root = byId('battle-watch-round');
  const battle = watchBattle(war);
  if (!battle) {
    root.textContent = '';
    return;
  }
  const label = `Round ${battle.number ?? 1}`;
  if (battle.endedAt || war.status !== 'active') {
    root.textContent = `${label} · ${battle.endedAt ? 'complete' : 'paused'}`;
    return;
  }
  // A round lasts one game day of combat. The server reports how much has been fought.
  const remaining = Math.max(0, ENGAGEMENT_DAYS - (battle.combatDays ?? 0));
  const at = app.lastResponse + remaining * 86_400_000 / (app.state.world.speed || 12);
  root.innerHTML = `${label} · ends in <span data-countdown="${Math.round(at)}">${countdown(at)}</span>`;
}

// Public facts about the battle, and the ways a country outside it can take part.
export function renderWatchFacts(war) {
  const { count, total, region, holder, order } = contestedFront(war);
  const name = id => app.nations.get(id)?.name ?? id;
  const nation = app.nations.get(region);
  const activeSectorSet = new Set((war.engagements ?? []).filter(e => e.region === region && Number.isInteger(e.sectorIndex)).map(e => e.sectorIndex));
  if (war.status !== 'ended' && order[count] !== undefined) activeSectorSet.add(order[count]);
  // For 50 US states, show captured states + active fronts + next upcoming states so the list stays focused.
  const visibleOrder = total > 8
    ? order.slice(Math.max(0, count - 4), Math.min(order.length, count + Math.max(6, activeSectorSet.size + 3)))
    : order;
  const sectors = war.fightingSince ? visibleOrder.map(index => {
    const position = order.indexOf(index);
    const controller = position < count ? holder : nation?.territoryHoldings?.[index] ?? nation?.occupiedBy ?? region;
    const contested = war.status !== 'ended' && activeSectorSet.has(index);
    return `<li data-side="${watchSide(war, controller) ?? ''}"${contested ? ' class="contested"' : ''}>
      <span>${html(sectorName(region, index))}</span><strong>${html(name(controller))}${contested ? ' · contested' : ''}</strong></li>`;
  }).join('') : '';
  const activeFronts = (war.engagements ?? []).length > 1 ? `<h3>Active fronts (${war.engagements.length} / ${war.frontCapacity ?? war.engagements.length} capacity)</h3>
    <ul class="watch-sector-list">${war.engagements.map(eng => `<li class="contested">
      <span>${html(eng.sectorName || eng.name)}</span>
      <strong>${Math.round((eng.forceShare ?? 0) * 100)}% force · ${Math.round((eng.progress ?? 0) * 100)}%</strong></li>`).join('')}</ul>` : '';
  const history = (war.battles ?? []).slice(0, 6).map(battle => {
    const result = ['attackers', 'defenders'].includes(battle.result) ? `${coalitionName(war, battle.result)} won`
      : battle.result === 'ceasefire' ? 'Ceasefire' : 'No decisive winner';
    return `<li data-side="${html(battle.result ?? '')}"><button type="button" class="battle-map-link" data-cmd="battle-map" data-id="${html(war.id)}" data-battle-number="${battle.number}">${html(battle.name)}</button>
      <span>${html(result)} · ${html(shortDate.format(gameDate(battle.endedAt)))}</span></li>`;
  }).join('');
  const own = app.nations.get(app.state.nationId);
  let actions = '';
  if (war.status !== 'ended') {
    if (isParticipant(war)) {
      actions = `${button('Open War Room', 'tab', { id: 'war-room' })}${button('Call allies', 'tab', { id: 'foreign' })}`;
    } else if (own) {
      actions = joinButtons(own, war).join('') ||
        '<p class="small subtle">To take a side, you need an ally fighting in this war or a rival on the other side.</p>';
    } else {
      const odds = war.odds && `<p><strong>${html(coalitionName(war, 'attackers'))}</strong> has a ${war.odds.attackers}% chance of coming out ahead.${war.odds.contested ? ' More than one god is pulling on this war.' : war.odds.unseen ? ' Something unseen has a hand in it.' : war.odds.touched ? ' You have a hand in it.' : ''}</p>`;
      actions = war.odds ? `${odds}${button('Lean on this war', 'power', { id: 'tide', war: war.id })}` : '<p class="small subtle">In a world of your own, you could lean on this war.</p>';
    }
  }
  const unitHeading = total === 50 ? `States (${count}/${total} taken)` : 'Sectors';
  const markup = `${actions ? `<div class="actions">${actions}</div>` : ''}
    ${activeFronts}
    ${sectors ? `<h3>${html(unitHeading)} · ${html(name(region))}</h3><ul class="watch-sector-list">${sectors}</ul>` : ''}
    ${history ? `<h3>Earlier battles</h3><ul class="watch-history">${history}</ul>` : ''}`;
  if (markup !== app.watchView.factsMarkup) {
    byId('watch-facts').innerHTML = markup;
    app.watchView.factsMarkup = markup;
  }
}

export function paintWatchSprites(war, anchor, formations, front) {
  const contested = contestedFront(war);
  // The direction from the attackers' side of the line to the defenders'.
  const sign = contested.side === 'defenders' ? -1 : 1;
  const [cos, sin] = front ? [front.dir[0] * sign, front.dir[1] * sign] : [1, 0];
  const region = contested.region;
  const perpX = -sin;
  const perpY = cos;
  // Determine horizontal facing so attackers always face defenders across the battle line
  const attackFacesRight = cos >= 0;

  for (const side of ['attackers', 'defenders']) {
    const sideDir = side === 'attackers' ? -1 : 1;
    const facing = side === 'attackers' ? (attackFacesRight ? 1 : -1) : (attackFacesRight ? -1 : 1);
    const rows = formations[side].filter(item => item.type !== 'ships' && (item.icons || item.hidden.length));
    for (const item of rows) {
      const unknown = !item.icons;
      const air = item.type === 'jets';
      // Each unit type has its own place along the front: infantry and armor side by side, aircraft behind.
      const spread = { troops: -44, tanks: 44 }[item.type] ?? 0;
      const depth = air ? 146 : 84;
      const ox = cos * sideDir * depth + perpX * spread;
      const oy = sin * sideDir * depth + perpY * spread;
      const marker = fixedForceMarker(anchor, {
        color: forceColors[side], class: `watch-formation watch-ground${air ? ' watch-air' : ''}`, 'aria-hidden': 'true',
        'data-watch-side': side, 'data-unit-type': item.type, 'data-unconfirmed': String(unknown),
        ...(!air ? { 'data-land-region': region } : {}),
        'data-offset-x': ox.toFixed(1),
        'data-offset-y': oy.toFixed(1),
      });

      const left = !unknown && item.committed > 0 ? clamp(item.remaining / item.committed, 0, 1) : 1;
      marker.append(battleSprite(item.type, 1, facing, left));

      if (unknown && !(item.estimated > 0)) {
        // An unconfirmed unit with no estimate is drawn as its icon alone.
        app.forceLayer.append(marker);
        continue;
      }
      // Compact on-map unit readout pill + strength bar
      const pill = svg('g', { class: 'watch-unit-pill', transform: 'translate(0 27)' });
      pill.append(svg('rect', { x: -31, y: -7, width: 62, height: 15, rx: 4, class: 'watch-unit-pill-bg' }));
      const label = svg('text', { x: 0, y: 2, 'text-anchor': 'middle', class: 'watch-unit-pill-text' });
      label.textContent = unknown ? `≈${compactUnits(item.estimated)} est.` : compactUnits(item.remaining);
      pill.append(label);
      if (!unknown && item.committed > 0) {
        const ratio = clamp(item.remaining / item.committed, 0, 1);
        pill.append(svg('rect', { x: -26, y: 5, width: 52, height: 2.2, rx: 1, class: 'watch-unit-hp-bg' }));
        pill.append(svg('rect', { x: -26, y: 5, width: (52 * ratio).toFixed(1), height: 2.2, rx: 1, class: 'watch-unit-hp-fill' }));
      }
      marker.append(pill);
      app.forceLayer.append(marker);
    }
  }
}

export function playWatchEvent() {
  if (!app.watchView || app.watchView.timer || !app.watchView.queue.length) return;
  const event = app.watchView.queue.shift();
  const war = app.state.world?.wars.find(item => item.id === app.watchView.warId);
  if (event.callout) pushBattleCallout(event.callout, event.side, event.types?.[0], event.kind === 'loss');
  if (event.kind !== 'front' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const groups = event.kind === 'loss' ? '.watch-ground, .fleet-marker' : '.watch-ground';
    for (const group of app.forceLayer.querySelectorAll(groups)) {
      const primary = group.dataset.watchSide === event.side;
      if (!primary || (event.kind === 'loss' && group.dataset.unconfirmed === 'true')) continue;
      const direction = group.dataset.watchSide === 'attackers' ? -1 : 1;
      for (const figure of group.querySelectorAll('.battle-sprite')) {
        if (event.kind === 'loss' && !event.types?.some(type => figure.classList.contains(`sprite-${type}`))) continue;
        const frames = event.kind === 'arrival' || event.kind === 'fleet'
          ? [{ opacity: .25, translate: `${direction * 14}px 0` }, { opacity: 1, translate: '0 0' }]
          : [{ filter: 'brightness(1)' }, { filter: 'brightness(2.2) saturate(1.4)', opacity: .65 }, { filter: 'brightness(1)', opacity: 1 }];
        figure.animate(frames, { duration: 650, easing: 'ease-out' });
      }
    }
  }
  byId('battle-watch-event').textContent = event.text;
  app.watchView.timer = setTimeout(() => {
    if (!app.watchView) return;
    app.watchView.timer = null;
    if (app.watchView.queue.length) {
      playWatchEvent();
    } else if (war?.theater?.summary && war.status === 'active') {
      byId('battle-watch-event').textContent = war.theater.summary;
    }
  }, 2200);
}

const watchFront = war => (war.progress ?? 0) - (war.defenseProgress ?? 0);
const advancingSide = shift => shift > 1e-8 ? 'attackers' : shift < -1e-8 ? 'defenders' : null;

export function createWatchController({ applyTransform, paintMap, closeForceDetail, onWatchChange }) {
  function centerWatch(point, zoom) {
    const [x, y] = point;
    app.transform = { x: app.mapSize[0] / 2 - x * zoom, y: app.mapSize[1] / 2 - y * zoom, k: zoom };
    // Unit markers keep their places while the player pans. A new framing places them afresh.
    for (const node of app.forceLayer?.children ?? []) delete node.dataset.positionZoom;
    applyTransform();
    // Fleets are placed on water found within this view.
    const framing = { ...app.transform };
    const moved = JSON.stringify(app.watchView.framing) !== JSON.stringify(framing);
    app.watchView.framing = framing;
    if (moved && app.watchView.painted) paintMap();
  }

  function frameWatch(war) {
    const battle = watchBattle(war);
    const front = war.fightingSince ? warFront(war) : null;
    const objective = battle?.coordinates ? app.projection(battle.coordinates) : null;
    const anchor = warAnchor(war, front) ?? objective;
    if (!anchor) return;
    const [width, height] = app.mapSize;
    const [left, top, right, bottom] = front?.bounds ?? [...anchor, ...anchor];
    // Close enough that the sector fills much of the view, with room for units beside the front.
    let zoom = clamp(Math.min(width * .6 / Math.max(right - left, .1), height * .5 / Math.max(bottom - top, .1)), 5, 20);
    let focus = anchor;
    if (objective) {
      const dx = Math.abs(objective[0] - anchor[0]);
      const dy = Math.abs(objective[1] - anchor[1]);
      const both = Math.min(width * .45 / Math.max(dx, .01), height * .35 / Math.max(dy, .01));
      // A distant objective is only pulled into view while the map can stay reasonably close.
      if (both >= 4.5) {
        zoom = Math.min(zoom, both);
        focus = [(anchor[0] + objective[0]) / 2, (anchor[1] + objective[1]) / 2];
      }
    }
    centerWatch(focus, zoom);
  }

  function renderBattleResultCard(war, battle) {
    const card = byId('watch-result-card');
    if (!card) return;
    if (!battle || !battle.endedAt || app.watchView?.dismissedResult === battle.number) {
      card.hidden = true;
      card.replaceChildren();
      return;
    }
    const side = ['attackers', 'defenders'].includes(battle.result) ? battle.result : null;
    const outcome = side ? `${coalitionName(war, side)} victory`
      : battle.result === 'ceasefire' ? 'Ceasefire' : 'Inconclusive';
    const sectorChanges = (battle.timeline ?? []).filter(event => event.type === 'control')
      .flatMap(event => event.changes ?? [])
      .map(change => `${sectorName(change.region, change.sector)} captured`);
    const totalLosses = Object.values(battle.losses ?? {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
    const parts = [outcome, ...sectorChanges.slice(0, 2), ...(totalLosses > 0 ? [`${compactUnits(Math.round(totalLosses))} casualties`] : [])];
    const markup = `<div class="watch-result-body">
        <p class="eyebrow">Battle concluded</p>
        <strong>${html(battle.name)}</strong>
        <p>${html(parts.join(' · '))}</p>
      </div>
      <button type="button" class="quiet" data-cmd="dismiss-battle-result" data-id="${battle.number}" aria-label="Dismiss battle result">×</button>`;
    if (app.watchView.resultMarkup !== markup) {
      app.watchView.resultMarkup = markup;
      card.innerHTML = markup;
    }
    card.dataset.side = side ?? 'neutral';
    card.hidden = false;
  }

  function closeBattleWatch(restore) {
    if (!app.watchView) return;
    const previous = app.watchView;
    app.watchView = null;
    clearTimeout(previous.timer);
    stopBattleFx();
    byId('battle-watch').hidden = true;
    byId('battle-watch-stats').hidden = true;
    const resultCard = byId('watch-result-card');
    if (resultCard) { resultCard.hidden = true; resultCard.replaceChildren(); }
    byId('watch-coalitions').replaceChildren();
    byId('watch-facts').replaceChildren();
    byId('battle-watch-feed-items').replaceChildren();
    byId('map-stage').classList.remove('watching');
    document.body.classList.remove('is-watching');
    onWatchChange(false);
    if (restore) {
      app.transform = previous.remembered;
      app.focusedBattle = previous.pin;
      applyTransform();
      paintMap();
      // The button that opened the watch may since have been redrawn, so look for its replacement.
      const opener = previous.opener?.isConnected && !previous.opener.closest('[hidden]') ? previous.opener
        : document.querySelector(`[data-cmd="watch-battle"][data-id="${CSS.escape(previous.warId)}"]`);
      opener?.focus({ preventScroll: true });
    }
  }

  function openBattleWatch(id) {
    const war = app.state.world?.wars.find(item => item.id === id && item.status !== 'ended');
    const anchor = war && app.projection && warAnchor(war);
    if (!anchor) return;
    if (app.watchView?.warId !== id) {
      if (app.watchView) closeBattleWatch(true);
      app.watchView = {
        warId: id, remembered: { ...app.transform }, pin: app.focusedBattle, opener: document.activeElement,
        number: watchBattle(war)?.number, front: watchFront(war),
        reportAt: war.reports?.[0]?.at,
        battleDays: war.battleDays,
        advancing: war.frontMovement === 'holding' ? null : war.frontMovement,
        seen: new Set(watchRecords(war).keys()), queue: [],
      };
      app.focusedBattle = null;
      app.battlePin?.replaceChildren();
      closeForceDetail();
      frameWatch(war);
      byId('map-stage').classList.add('watching');
      document.body.classList.add('is-watching');
      const pane = byId('battle-watch');
      pane.hidden = false;
      byId('battle-watch-stats').hidden = false;
      delete pane.dataset.warStatus;
      byId('battle-watch-event').textContent = war.theater?.summary ?? '';
      onWatchChange(true);
      paintMap();
      app.watchView.painted = true;
    }
    byId('battle-watch').querySelector('button')?.focus({ preventScroll: true });
  }

  function updateBattleWatch() {
    if (!app.watchView) return;
    const war = app.state.world?.wars.find(item => item.id === app.watchView.warId);
    if (!war) {
      closeBattleWatch(false);
      return;
    }
    const root = byId('battle-watch');
    const previousStatus = root.dataset.warStatus;
    root.dataset.warStatus = war.status;
    const current = watchBattle(war);
    renderWatchStats(war);
    renderWatchFeed(war);
    renderWatchScore(war);
    renderWatchFacts(war);
    const reportAt = war.reports?.[0]?.at;
    app.watchView.exchange = Boolean(war.status === 'active' && reportAt && reportAt > (app.watchView.reportAt ?? 0));
    app.watchView.reportAt = reportAt;
    byId('battle-watch-title').textContent = current?.name ?? (war.status === 'ended' ? 'War concluded' : 'Watching the front');
    if (war.status !== 'active') {
      clearTimeout(app.watchView.timer);
      app.watchView.timer = null;
      app.watchView.queue.length = 0;
      app.watchView.advancing = null;
      app.watchView.battleDays = war.battleDays;
      app.watchView.front = watchFront(war);
      byId('battle-watch-event').textContent = war.status === 'ended' ? 'The campaign has ended.'
        : war.status === 'paused' ? 'Combat paused.' : 'Waiting for combat to begin.';
      if (war.status === 'ended') renderBattleResultCard(war, war.battles?.[0]);
      return;
    }
    if (app.watchView.number !== current?.number && current) {
      if (app.watchView.number != null && war.battles?.[0]) {
        app.watchView.shownResult = war.battles[0];
      }
      frameWatch(war);
      app.watchView.number = current.number;
    }
    renderBattleResultCard(war, app.watchView.shownResult);

    const updates = [...watchRecords(war)].filter(([key]) => !app.watchView.seen.has(key));
    for (const [key] of updates) app.watchView.seen.add(key);
    const front = watchFront(war);
    const shift = front - app.watchView.front;
    if (shift || war.battleDays !== app.watchView.battleDays) {
      app.watchView.advancing = war.frontMovement === 'holding' ? null : advancingSide(shift);
    }
    app.watchView.battleDays = war.battleDays;
    app.watchView.front = front;
    app.watchView.queue.push(...updates.map(([, event]) => event).sort((a, b) => a.at - b.at));
    if (app.watchView.queue.length > 16) app.watchView.queue.splice(0, app.watchView.queue.length - 16);
    if (!app.watchView.timer && !app.watchView.queue.length) {
      const label = byId('battle-watch-event');
      if (war.theater?.summary) label.textContent = war.theater.summary;
      else if (!label.textContent || previousStatus !== 'active') label.textContent = 'Following live combat reports.';
    }
  }

  return { frameWatch, openBattleWatch, closeBattleWatch, updateBattleWatch };
}
