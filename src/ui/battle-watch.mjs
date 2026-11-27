import { geoContains, geoPath } from 'd3-geo';
import { BATTLE_STANCES, contestedFrontFraction, ENGAGEMENT_DAYS, frontControl, FRONT_SECTORS } from '../diplomacy.mjs';
import { BATTLE_SCALES, UNIT_NAMES } from '../battle-units.mjs';
import { INTEL_CATEGORIES } from '../intelligence.mjs';
import { sectorNames } from '../battle-places.mjs';
import { battleArt } from '../battle-art.mjs';
import { computeBattleBearing, pushBattleCallout, stopBattleFx, syncBattleFx } from './battle-fx.mjs';
import {
  amount, app, byId, clamp, coalitionName, dateFormat, forceColors, gameDate, html, intelMetricNames,
  isParticipant, movementText, shortDate, svg, unitPaths, units as compactUnits, watchSide,
} from './store.mjs';
import { battleUpdateText, groupBattleLog } from './war-labels.mjs';

export const watchTerritoryColor = (war, id, captured = false) => {
  const side = watchSide(war, id);
  if (captured) return side === 'attackers' ? '#8a444d' : side === 'defenders' ? '#2e6c8c' : '#2c3b4f';
  return side === 'attackers' ? '#4c242b' : side === 'defenders' ? '#193b50' : '#1b2634';
};

export function unitIcon(kind, x, y) {
  return svg('path', { d: unitPaths[kind], transform: `translate(${x} ${y}) scale(.78)`, class: 'force-icon' });
}

export function battleSprite(kind, scale, facing = 1) {
  const flip = facing < 0 ? -1 : 1;
  const sprite = svg('g', { class: `battle-sprite sprite-${kind}`, transform: `scale(${scale * flip} ${scale})` });
  if (battleArt[kind]) {
    const image = svg('g', { transform: 'translate(-24 -16)' });
    for (const [d, fill] of battleArt[kind]) image.append(svg('path', { d, fill }));
    sprite.append(image);
  } else {
    sprite.append(unitIcon(kind, -6, -6));
  }
  return sprite;
}

export function fixedForceMarker([x, y], attributes = {}) {
  return svg('g', { ...attributes, 'data-map-x': x, 'data-map-y': y });
}

export function warAnchor(war, front) {
  const id = front.side === 'defenders' ? war.attacker : war.defender;
  const point = war.engagement?.coordinates;
  if (point && (!war.engagement.region || war.engagement.region === id)) return app.projection(point);
  const centroid = app.features.get(id)?.properties.centroid;
  if (!centroid) return null;
  const [x, y] = app.projection(centroid);
  const bounds = app.shapes.get(id)?.getBBox();
  if (!bounds?.width || !war.fightingSince) return [x, y];
  return [bounds.x + bounds.width * (Math.min(front.count, FRONT_SECTORS - 1) + .5) / FRONT_SECTORS, y];
}

export function watchBadgeOffset() {
  return Math.min(115, app.mapSize[0] * .34);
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

export function paintWatchFrontLine(area, id, war) {
  const fraction = contestedFrontFraction(war);
  if (fraction == null) return;
  const x = area.x + area.width * fraction;
  const clip = svg('g', { 'clip-path': area['clip-path'] });
  const line = svg('line', { x1: x, x2: x, y1: area.y,
    y2: area.y + area.height, class: 'watch-front-line', 'data-front-fraction': fraction });
  const previous = app.watchView.frontLine;
  app.watchView.frontLine = { id, x, width: area.width };
  clip.append(line);
  app.warLayer.append(clip);
  if (previous?.id === id && previous.width === area.width && previous.x !== x &&
      war.status === 'active' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    line.animate([{ transform: `translateX(${previous.x - x}px)` }, { transform: 'translateX(0px)' }],
      { duration: 650, easing: 'ease-out' });
  }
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
            text: `${name} took control of the ${sectorNames[change.sector].toLowerCase()}.`,
            callout: `${sectorNames[change.sector]} captured`,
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

export function battleIntel(war) {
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

export function renderBattleIntel(report) {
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
  const target = battle?.coordinates ? app.projection(battle.coordinates) : warAnchor(war, frontControl(war));
  if (!target) {
    stopBattleFx();
    return;
  }

  const { k, x, y } = app.transform;
  const screen = ([a, b]) => [a * k + x, b * k + y];
  const [width, height] = app.mapSize;
  const frame = fixedForceMarker(target, { class: 'watch-regional-frame', transform: `translate(${target.join(' ')}) scale(${1 / k})` });
  app.watchLayer.append(frame);

  const front = frontControl(war);
  const counter = front.side === 'defenders';
  const contestedRegion = counter ? war.attacker : war.defender;
  const advancingId = counter ? war.defender : war.attacker;
  const townSide = place => {
    if (!place.region) return null;
    const nation = app.nations.get(place.region);
    const controller = place.region === contestedRegion && Number.isInteger(place.sector) && place.sector < front.count
      ? advancingId
      : nation?.territoryHoldings?.[place.sector] ?? nation?.occupiedBy ?? place.region;
    return watchSide(war, controller);
  };

  const nearby = (war.battlePlaces ?? []).map(place => ({ ...place, point: app.projection(place.coordinates) }))
    .filter(({ point }) => point && Math.hypot(point[0] - target[0], point[1] - target[1]) * k > 12)
    .sort((a, b) => Math.hypot(a.point[0] - target[0], a.point[1] - target[1]) - Math.hypot(b.point[0] - target[0], b.point[1] - target[1]));

  const visibleNearbyPoints = nearby.slice(0, 6).map(p => p.point);
  syncBattleFx(war, target, visibleNearbyPoints);

  const siteName = battle?.location?.split(',')[0] ?? app.nations.get(war.defender)?.name;
  const labels = [];
  for (const [index, place] of [{ name: siteName, point: target, population: 1_000_000 }, ...nearby].entries()) {
    if (!place.name) continue;
    const [px, py] = screen(place.point);
    const extent = Math.min(place.name.length * 6.8 + 14, 155);
    const left = px + extent > width - 12;
    const box = [left ? px - extent : px - 5, py - 14, left ? px + 5 : px + extent, py + 7];
    if (index && (box[0] < 10 || box[2] > width - 10 || py < 78 || py > height - 82 ||
      labels.some(other => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1]))) continue;
    const major = (place.population ?? 0) >= 250_000;
    const side = index ? townSide(place) : null;
    const cls = !index ? 'watch-city watch-objective' : major ? 'watch-city watch-major-city' : 'watch-city watch-town';
    const dot = svg('g', {
      class: cls,
      ...(side ? { 'data-side': side } : {}),
      transform: `translate(${place.point.join(' ')}) scale(${1 / k})`,
    });
    if (!index) {
      dot.append(svg('circle', { r: 14, class: 'watch-target-ring' }));
      dot.append(svg('circle', { r: 5.5 }));
    } else if (major) {
      dot.append(svg('rect', { x: -3.5, y: -3.5, width: 7, height: 7, transform: 'rotate(45)' }));
    } else {
      dot.append(svg('circle', { r: 2.8 }));
    }
    const name = svg('text', { x: index ? (left ? -9 : 9) : 0, y: index ? -6 : -21,
      'text-anchor': index ? (left ? 'end' : 'start') : 'middle' });
    name.textContent = place.name;
    dot.append(name);
    app.watchLabels.append(dot);
    labels.push(box);
    if (labels.length >= 26) break;
  }
}

export function renderWatchFeed(war) {
  const battle = watchBattle(war);
  const records = watchRecords(war);
  const previous = war.engagement && war.battles?.[0];
  const start = previous?.endedAt ?? battle?.startedAt ?? war.fightingSince ?? 0;
  const end = battle?.endedAt ?? Infinity;
  if (battle?.startedAt) records.set(`open:${battle.number}`, {
    at: battle.startedAt, text: `Combat opened at ${battle.location ?? battle.name}.`,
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
    records.set(`end:${completed.number}`, { at: completed.endedAt, side,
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
      line.append(document.createElement('time'), document.createElement('span'));
    }
    const [time, text] = line.children;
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

  const progress = byId('battle-watch-progress');
  const elapsed = battle?.endedAt ? 100 : Math.min(99, Math.floor((battle?.combatDays ?? 0) / ENGAGEMENT_DAYS * 100));
  progress.value = elapsed;
  byId('battle-watch-progress-label').textContent = battle?.endedAt
    ? 'Battle round complete' : `Battle round #${battle?.number ?? 1} · ${elapsed}%`;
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
  const lead = battle?.lead;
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
  byId('watch-lead').textContent = war.status === 'active' && war.fightingSince ? movementText(war)
    : ['attackers', 'defenders'].includes(lead) ? `${coalitionName(war, lead)} ahead` : 'Even';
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

export function renderWatchSectorOverview(war) {
  const panel = byId('watch-sector-overview');
  panel.hidden = !war.fightingSince || war.status === 'ended';
  if (panel.hidden) return;
  const { side, count } = frontControl(war);
  const counter = side === 'defenders';
  const target = app.nations.get(counter ? war.attacker : war.defender);
  const advancingId = counter ? war.defender : war.attacker;
  const advancing = app.nations.get(advancingId);
  const movingSide = watchSide(war, advancingId);
  const targetSide = watchSide(war, target?.id);
  const frac = contestedFrontFraction(war) ?? 0;
  const sectorPct = Math.round(frac * 100);
  const front = byId('watch-sector-front');
  const label = byId('watch-sector-label');
  const factions = byId('watch-sector-factions');
  const sectorName = sectorNames[Math.min(count, FRONT_SECTORS - 1)] ?? 'sector';
  const targetName = target?.name ?? 'target';
  const advancingName = advancing?.name ?? 'Advancing side';
  const verb = war.status !== 'active' || war.frontMovement !== movingSide ? 'holding in'
    : movingSide === 'defenders' ? 'counter-attacking into' : 'advancing into';
  const mover = movingSide ? coalitionName(war, movingSide) : advancingName;
  label.textContent = count >= FRONT_SECTORS
    ? `${mover} controls all ${FRONT_SECTORS} sectors of ${targetName}`
    : count === 0
      ? `${mover} ${verb} ${targetName}’s ${sectorName.toLowerCase()} (${sectorPct}% captured)`
      : `${mover} holds ${count}/${FRONT_SECTORS} of ${targetName} · ${verb[0].toUpperCase()}${verb.slice(1)} the ${sectorName.toLowerCase()} (${sectorPct}%)`;
  if (factions) {
    factions.innerHTML = `<span class="watch-faction-key" data-side="${movingSide}">${html(advancingName)}</span>` +
      `<span>vs</span><span class="watch-faction-key" data-side="${targetSide}">${html(targetName)}</span>`;
  }
  panel.setAttribute('aria-label', `${advancingName} holds ${count} of ${FRONT_SECTORS} sectors in ${targetName}, ${sectorPct}% through the ${sectorName}. Capture all ${FRONT_SECTORS} sectors to win the war.`);
  for (const [index, tile] of [...panel.querySelectorAll('i')].entries()) {
    const controller = index < count ? advancingId : target?.territoryHoldings?.[index] ?? target?.occupiedBy ?? target?.id;
    const holderName = app.nations.get(controller)?.name ?? controller;
    tile.dataset.side = watchSide(war, controller) ?? '';
    const isContested = index === count;
    tile.classList.toggle('contested', isContested);
    tile.title = isContested
      ? `${sectorNames[index]} of ${targetName}: Contested (${sectorPct}% captured by ${advancingName})`
      : `${sectorNames[index]} of ${targetName}: Held by ${holderName}`;
    if (isContested) {
      tile.dataset.advancing = movingSide ?? '';
      tile.style.setProperty('--capture-pct', `${sectorPct}%`);
    } else {
      delete tile.dataset.advancing;
      tile.style.removeProperty('--capture-pct');
    }
  }
  front.hidden = count >= FRONT_SECTORS;
  front.style.left = `${100 * (count + frac) / FRONT_SECTORS}%`;
}

export function paintWatchSprites(war, anchor, formations) {
  const region = war.engagement?.region ?? (frontControl(war).side === 'defenders' ? war.attacker : war.defender);
  const bearing = computeBattleBearing(war);
  const cos = Math.cos(bearing);
  const sin = Math.sin(bearing);
  const perpX = -sin;
  const perpY = cos;
  // Determine horizontal facing so attackers always face defenders across the battle line
  const attackFacesRight = cos >= 0;

  for (const side of ['attackers', 'defenders']) {
    const sideDir = side === 'attackers' ? -1 : 1;
    const facing = side === 'attackers' ? (attackFacesRight ? 1 : -1) : (attackFacesRight ? -1 : 1);
    const rows = formations[side].filter(item => item.type !== 'ships' && (item.icons || item.hidden.length));
    const count = rows.length;
    for (const [index, item] of rows.entries()) {
      const unknown = !item.icons;
      const air = item.type === 'jets';
      const spread = (index - (count - 1) / 2) * 52;
      const depth = air ? 104 : (item.type === 'tanks' ? 88 : 66);
      const ox = cos * (sideDir * depth + app.watchView.offset) + perpX * spread;
      const oy = sin * (sideDir * depth + app.watchView.offset) + perpY * spread;
      const marker = fixedForceMarker(anchor, {
        color: forceColors[side], class: `watch-formation watch-ground${air ? ' watch-air' : ''}`, 'aria-hidden': 'true',
        'data-watch-side': side, 'data-unit-type': item.type, 'data-unconfirmed': String(unknown),
        ...(!air ? { 'data-land-region': region } : {}),
        'data-offset-x': ox.toFixed(1),
        'data-offset-y': oy.toFixed(1),
      });

      // Subtle tactical halo disc behind unit
      marker.append(svg('circle', { r: 17, class: 'watch-unit-halo' }));
      marker.append(battleSprite(item.type, item.type === 'troops' ? .64 : item.type === 'tanks' ? .66 : .62, facing));

      if (unknown && !(item.estimated > 0)) {
        // An unconfirmed unit with no estimate is drawn as its icon alone.
        app.forceLayer.append(marker);
        continue;
      }
      // Compact on-map unit readout pill + strength bar
      const pill = svg('g', { class: 'watch-unit-pill', transform: 'translate(0 21)' });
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

export function animateWatchExchange() {
  if (!app.watchView || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const shift = app.watchView.previousOffset - app.watchView.offset;
  if (!shift) return;
  for (const side of ['attackers', 'defenders']) {
    const groups = [...app.forceLayer.querySelectorAll(`.watch-ground[data-watch-side="${side}"]`)]
      .filter(group => group.style.display !== 'none');
    for (const group of groups) {
      for (const sprite of group.querySelectorAll('.battle-sprite')) {
        sprite.animate([{ translate: `${shift}px 0` }, { translate: '0 0' }], { duration: 520, easing: 'ease-out' });
      }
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

export function createWatchController({ applyTransform, paintMap, closeForceDetail }) {
  function centerWatch(point, zoom) {
    const [x, y] = point;
    app.transform = { x: app.mapSize[0] / 2 - x * zoom, y: app.mapSize[1] / 2 - y * zoom, k: zoom };
    applyTransform();
  }

  function frameWatch(war) {
    const battle = watchBattle(war);
    const anchor = battle?.coordinates ? app.projection(battle.coordinates) : warAnchor(war, frontControl(war));
    if (!anchor) return;
    const [width, height] = app.mapSize;
    // Frame the regional theater so nearby towns, cities, and surrounding borders are clearly visible
    const nearby = (war.battlePlaces ?? [])
      .filter(place => !battle?.region || place.region === battle.region)
      .map(({ coordinates }) => app.projection(coordinates))
      .map(([x, y]) => Math.max(Math.abs(x - anchor[0]) / (width * .36), Math.abs(y - anchor[1]) / (height * .32)))
      .filter(distance => distance > .003).sort((a, b) => a - b);
    const regionalSpan = nearby[4] ?? nearby[2] ?? nearby[0] ?? 1 / 7;
    const zoom = clamp(1 / regionalSpan, 4.5, 11);
    const polygons = app.features.get(battle?.region)?.geometry.coordinates ?? [];
    const land = battle?.coordinates && polygons.map(coordinates => ({ type: 'Polygon', coordinates }))
      .find(polygon => geoContains(polygon, battle.coordinates));
    const bounds = land && geoPath(app.projection).bounds(land);
    const span = bounds && Math.min(bounds[1][0] - bounds[0][0], bounds[1][1] - bounds[0][1]);
    centerWatch(anchor, span > 0 ? clamp(Math.max(zoom, 85 / span), 4.5, 18) : zoom);
  }

  function closeBattleWatch(restore) {
    if (!app.watchView) return;
    const previous = app.watchView;
    app.watchView = null;
    clearTimeout(previous.timer);
    stopBattleFx();
    byId('battle-watch').hidden = true;
    byId('battle-watch-stats').hidden = true;
    byId('battle-watch-feed').hidden = true;
    byId('watch-coalitions').hidden = true;
    byId('watch-coalitions').replaceChildren();
    byId('battle-watch-feed-items').replaceChildren();
    byId('map-stage').classList.remove('watching');
    if (restore) {
      app.transform = previous.remembered;
      app.focusedBattle = previous.pin;
      applyTransform();
      paintMap();
      if (previous.opener?.isConnected) previous.opener.focus({ preventScroll: true });
    }
  }

  function openBattleWatch(id) {
    const war = app.state.world?.wars.find(item => item.id === id && item.status !== 'ended');
    const anchor = war && app.projection && warAnchor(war, frontControl(war));
    if (!anchor) return;
    if (app.watchView?.warId !== id) {
      if (app.watchView) closeBattleWatch(true);
      app.watchView = {
        warId: id, remembered: { ...app.transform }, pin: app.focusedBattle, opener: document.activeElement,
        number: watchBattle(war)?.number, front: watchFront(war), anchorFront: watchFront(war),
        reportAt: war.reports?.[0]?.at, offset: 0,
        battleDays: war.battleDays,
        advancing: war.frontMovement === 'holding' ? null : war.frontMovement,
        seen: new Set(watchRecords(war).keys()), queue: [],
      };
      app.focusedBattle = null;
      app.battlePin?.replaceChildren();
      closeForceDetail();
      frameWatch(war);
      byId('map-stage').classList.add('watching');
      const pane = byId('battle-watch');
      pane.hidden = false;
      byId('battle-watch-stats').hidden = false;
      byId('battle-watch-feed').hidden = false;
      byId('watch-coalitions').hidden = false;
      delete pane.dataset.warStatus;
      byId('battle-watch-event').textContent = war.theater?.summary ?? '';
      paintMap();
    }
    byId('map-stage').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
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
    renderWatchSectorOverview(war);
    const reportAt = war.reports?.[0]?.at;
    app.watchView.exchange = Boolean(war.status === 'active' && reportAt && reportAt > (app.watchView.reportAt ?? 0));
    app.watchView.reportAt = reportAt;
    app.watchView.previousOffset = app.watchView.offset;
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
      return;
    }
    if (app.watchView.number !== current?.number && current) {
      frameWatch(war);
      app.watchView.number = current.number;
      app.watchView.anchorFront = watchFront(war);
      app.watchView.previousOffset = 0;
    }

    const updates = [...watchRecords(war)].filter(([key]) => !app.watchView.seen.has(key));
    for (const [key] of updates) app.watchView.seen.add(key);
    const front = watchFront(war);
    const shift = front - app.watchView.front;
    if (shift || war.battleDays !== app.watchView.battleDays) {
      app.watchView.advancing = war.frontMovement === 'holding' ? null : advancingSide(shift);
    }
    app.watchView.battleDays = war.battleDays;
    app.watchView.front = front;
    app.watchView.offset = clamp((front - app.watchView.anchorFront) * 320, -24, 24);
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
