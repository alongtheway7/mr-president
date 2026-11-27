import { geoArea, geoGraticule10, geoNaturalEarth1, geoPath } from 'd3-geo';
import { contestedFrontFraction, frontControl, FRONT_SECTORS } from '../diplomacy.mjs';
import { UNIT_NAMES } from '../battle-units.mjs';
import { routePosition, waterGrid, waterRoute } from '../atlas-water.mjs';
import { watchFormations } from '../watch-formations.mjs';
import { countryOverview } from '../features/agenda.mjs';
import {
  amount, app, button, byId, clamp, coalitionName, colors, forceColors, html, isParticipant, legends,
  movementText, normalized, relation, svg, unitPaths,
} from './store.mjs';
import {
  animateWatchExchange, battleSprite, createWatchController, fixedForceMarker,
  paintWatchOverlay, paintWatchSprites, playWatchEvent,
  renderWatchCoalitions, unitIcon, warAnchor, watchBadgeOffset, watchBattle,
  watchFormationFrame, watchFormationPosition, watchTerritoryColor, withinWatchFrame,
} from './battle-watch.mjs';

const religionColors = new Map([
  ['Christianity', 'christianity'], ['Islam', 'islam'], ['Buddhism', 'buddhism'], ['Hinduism', 'hinduism'],
  ['Judaism', 'judaism'], ['Religiously unaffiliated', 'unaffiliated'],
]);

function prepareFeature(feature) {
  feature.geometry.coordinates.forEach(polygon => polygon.forEach((ring, index) => {
    const clockwise = geoArea({ type: 'Polygon', coordinates: [ring] }) <= 2 * Math.PI;
    if ((index === 0) !== clockwise) ring.reverse();
  }));
  return feature;
}

function governmentKey(nation) {
  if (/monarchy|kingdom|imperial|sultanate/i.test(nation.government)) return 'monarchy';
  if (nation.democratic) return 'democracy';
  if (/republic/i.test(nation.government)) return 'republic';
  return 'centralized';
}

function economyKey(nation) {
  if (/planned|command|state led|state-led|state socialist/i.test(nation.economy)) return 'planned';
  if (/mixed|social market/i.test(nation.economy)) return 'mixed';
  if (/market|capitalist/i.test(nation.economy)) return 'market';
  return 'agrarian';
}

export function religionMapKey(record) {
  if (record?.status === 'majority') return religionColors.get(record.majority) ?? 'otherReligion';
  if (record?.status === 'mixed') return 'mixedReligion';
  if (record?.status === 'uninhabited') return 'uninhabited';
  return 'noEvidence';
}

export function religionMapLabel(record) {
  if (record?.status === 'majority') return `${record.majority} majority${Number.isFinite(record.majorityShare) ? ` · ${amount(record.majorityShare)}%` : ''}`;
  if (record?.status === 'mixed') return 'No recorded majority';
  if (record?.status === 'uninhabited') return 'No permanent residents';
  return record ? 'Affiliation shares unavailable' : 'No religious composition record';
}

function civicReading(nation) {
  return nation?.historicalEvidence?.civicBeliefs?.metrics.find(entry => entry.id === app.civicQuestion?.id);
}

function beliefsMapSummary(nation) {
  if (app.mapView === 'religion') {
    const record = nation?.historicalEvidence?.religion;
    return { label: religionMapLabel(record), detail: record && `${record.source} · ${record.year}` };
  }
  const reading = civicReading(nation);
  return {
    label: reading ? `${app.civicQuestion.label} · ${amount(reading.share)}%` : 'Survey unavailable for this starting year',
    detail: reading && [reading.source, reading.dateLabel ?? reading.year, reading.scope].filter(Boolean).join(' · '),
  };
}

function countryColor(nation) {
  if (app.mapView === 'religion') return colors[religionMapKey(nation?.historicalEvidence?.religion)];
  if (app.mapView === 'civic') {
    const share = civicReading(nation)?.share;
    if (!Number.isFinite(share)) return colors.noEvidence;
    return colors[share < 25 ? 'civicLow' : share < 50 ? 'civicLowerMiddle' : share < 75 ? 'civicUpperMiddle' : 'civicHigh'];
  }
  if (!nation) return colors.open;
  if (app.mapView === 'government') return colors[governmentKey(nation)];
  if (app.mapView === 'economy') return colors[economyKey(nation)];
  if (app.mapView === 'military') {
    const strength = nation.combatStrength ?? 0;
    return colors[strength >= 115 ? 'peak' : strength >= 70 ? 'middle' : 'valley'];
  }
  if (app.mapView === 'relations') {
    if (nation.id === app.state.nationId) return colors.mine;
    const status = relation(app.state.nationId, nation.id)?.status;
    return colors[{ allied: 'ally', rival: 'rival', proposed: 'proposal' }[status] || 'neutral'];
  }
  if (nation.occupiedBy) return colors.occupied;
  if (nation.id === app.state.nationId) return colors.mine;
  return colors[nation.owner ? 'held' : 'open'];
}

function controllerColor(id) {
  if (id === app.state.nationId) return colors.mine;
  let hue = 0;
  for (const char of id) hue = (hue * 31 + char.codePointAt(0)) % 360;
  return `hsl(${hue} 54% 54%)`;
}

function visibleLosses(war, id) {
  const now = Date.now() + app.clockOffset;
  return war.reports?.find(report => report.unitLosses?.[id] && now >= report.at && now - report.at < 75_000);
}

function isPointOnAnyLand(a, b, preferredId) {
  const pt = new DOMPoint(a, b);
  const preferred = preferredId && app.shapes.get(preferredId);
  if (preferred?.isPointInFill(pt)) return true;
  for (const [id, shape] of app.shapes) {
    if (id === preferredId) continue;
    const box = shape.getBBox();
    if (a >= box.x && a <= box.x + box.width && b >= box.y && b <= box.y + box.height && shape.isPointInFill(pt)) {
      return true;
    }
  }
  return false;
}

function onAtlasLand(node, x, y, zoom, placed, frame) {
  const regionId = node.dataset.landRegion;
  const target = app.shapes.get(regionId);
  if (!target) return null;
  const initial = [x + Number(node.dataset.offsetX) / zoom, y + Number(node.dataset.offsetY) / zoom];
  const margin = 6 / zoom;
  const check = (px, py) => isPointOnAnyLand(px, py, regionId);
  const dry = (a, b) => check(a, b) && check(a - margin, b) && check(a + margin, b) && check(a, b - margin) && check(a, b + margin);
  // The closest dry spot to the unit's own place beside the front, wherever the border runs.
  for (const radius of [0, 12, 24, 38, 54, 72, 95, 120, 150]) {
    const steps = radius ? 12 : 1;
    for (let step = 0; step < steps; step++) {
      const angle = step * (Math.PI * 2 / steps);
      const [a, b] = [initial[0] + radius * Math.cos(angle) / zoom, initial[1] + radius * Math.sin(angle) / zoom];
      if (frame && !withinWatchFrame(a, b, zoom, frame)) continue;
      const overSprite = placed.some(([px, py]) => Math.abs(a - px) * zoom < 60 && Math.abs(b - py) * zoom < 46);
      if (!overSprite && dry(a, b)) return [a, b];
    }
  }
  // Fallback: stay on dry land near the battle anchor itself (never over ocean)
  for (const radius of [0, 10, 22, 36, 52]) {
    const steps = radius ? 12 : 1;
    for (let step = 0; step < steps; step++) {
      const angle = step * (Math.PI * 2 / steps);
      const [a, b] = [x + radius * Math.cos(angle) / zoom, y + radius * Math.sin(angle) / zoom];
      if (isPointOnAnyLand(a, b, regionId)) return [a, b];
    }
  }
  return [x, y];
}

function updateForceTransforms() {
  if (!app.forceLayer) return;
  const k = app.transform.k;
  app.forceLayer.classList.toggle('detailed', k >= 4);
  const placed = [];
  const frame = watchFormationFrame();
  const objective = app.watchView?.target;
  if (objective) placed.push(objective, [objective[0], objective[1] - 30 / k]);
  for (const node of app.forceLayer.children) {
    const x = Number(node.dataset.mapX);
    const y = Number(node.dataset.mapY);
    if (node.dataset.landRegion) {
      if (node.dataset.positionZoom === String(k)) continue;
      node.dataset.positionZoom = String(k);
      const position = onAtlasLand(node, x, y, k, placed, frame);
      node.style.display = position ? '' : 'none';
      node.querySelector('.watch-formation-leader')?.remove();
      if (position) {
        placed.push(position);
        [node.dataset.groundX, node.dataset.groundY] = position;
        node.setAttribute('transform', `translate(${position[0]} ${position[1]}) scale(${1 / k})`);
      }
    } else {
      const air = node.classList.contains('watch-air');
      const [px, py] = air && frame ? watchFormationPosition(node, x, y, k, placed, frame) : [x, y];
      if (air) {
        placed.push([px, py]);
        [node.dataset.groundX, node.dataset.groundY] = [px, py];
      }
      node.setAttribute('transform', `translate(${px} ${py}) scale(${1 / k})`);
    }
  }
}

const FRONT_SECTION_LAGS = [0.14, 0.04, 0, 0.06, 0.16];

function paintSectors(shape, sectors, contested, id, watchWar) {
  if (!sectors.some(Boolean) && contested == null) return;
  const bounds = shape.getBBox();
  if (!bounds.width || !bounds.height) return;
  const clipId = `front-clip-${app.shapes.size}-${id}`;
  const clip = svg('clipPath', { id: clipId });
  clip.append(svg('path', { d: shape.getAttribute('d') }));
  app.warLayer.append(clip);
  const bandWidth = bounds.width / FRONT_SECTORS;
  for (let i = 0; i < FRONT_SECTORS; i++) {
    const owner = sectors[i];
    if (!owner && contested !== i) continue;
    const area = { x: bounds.x + i * bandWidth, y: bounds.y, width: bandWidth, height: bounds.height, 'clip-path': `url(#${clipId})`, 'pointer-events': 'none' };
    if (owner) app.warLayer.append(svg('rect', { ...area, fill: watchWar ? watchTerritoryColor(watchWar, owner, owner !== id) : controllerColor(owner) }));
    if (contested === i) {
      if (watchWar) {
        const fraction = contestedFrontFraction(watchWar) ?? 0;
        const control = frontControl(watchWar);
        const advancingId = control.side === 'defenders' ? watchWar.defender : watchWar.attacker;
        const advancingColor = watchTerritoryColor(watchWar, advancingId, advancingId !== id);
        const sectionCount = FRONT_SECTION_LAGS.length;
        const sectionH = bounds.height / sectionCount;
        const lineSegments = [];
        for (let r = 0; r < sectionCount; r++) {
          const raw = clamp(fraction * 1.18 - FRONT_SECTION_LAGS[r], 0, 1);
          const secFrac = Math.round(raw * 20) / 20;
          const sy = bounds.y + r * sectionH;
          const cutX = area.x + bandWidth * secFrac;
          if (secFrac > 0) {
            app.warLayer.append(svg('rect', {
              x: area.x, y: sy, width: bandWidth * secFrac, height: sectionH + 0.25,
              fill: advancingColor, 'clip-path': `url(#${clipId})`, 'pointer-events': 'none',
            }));
          }
          // Subtle contested hatching band right along the active front edge
          const beltW = bandWidth * 0.18;
          app.warLayer.append(svg('rect', {
            x: Math.max(area.x, cutX - beltW * 0.35), y: sy, width: beltW, height: sectionH + 0.25,
            fill: 'url(#watch-stripes)', 'clip-path': `url(#${clipId})`, 'pointer-events': 'none',
          }));
          lineSegments.push([cutX, sy], [cutX, sy + sectionH]);
        }
        const d = lineSegments.map(([px, py], idx) => `${idx === 0 ? 'M' : 'L'}${px.toFixed(2)} ${py.toFixed(2)}`).join(' ');
        const clipped = svg('g', { 'clip-path': `url(#${clipId})`, 'pointer-events': 'none' });
        const strokes = ['watch-front-line-glow', 'watch-front-line'].map(name => svg('path', { d, class: name }));
        clipped.append(...strokes);
        app.warLayer.append(clipped);
        // The line slides from where it last stood, so a gain or a loss can be seen happening.
        const cut = area.x + bandWidth * fraction;
        const before = app.watchView.frontLine;
        app.watchView.frontLine = { id, cut };
        if (before?.id === id && before.cut !== cut && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          for (const stroke of strokes) stroke.animate([{ translate: `${before.cut - cut}px 0` }, { translate: '0 0' }], { duration: 650, easing: 'ease-out' });
        }
      } else {
        app.warLayer.append(svg('rect', { ...area, fill: 'url(#battle-stripes)' }));
      }
    }
    if (watchWar && i && sectors[i - 1] !== owner) {
      app.warLayer.append(svg('line', { ...area, x1: area.x, x2: area.x, y1: area.y, y2: area.y + area.height, class: 'watch-control-edge' }));
    }
  }
}

function paintFrontMarker(war, front, anchor) {
  const moving = war.status === 'active' && war.frontMovement !== 'holding' && Boolean(war.fightingSince);
  const side = war.frontMovement === 'defenders' ? 'defenders' : 'attackers';
  const direction = front.side && side !== front.side ? -1 : 1;
  const marker = fixedForceMarker(anchor, { class: `front-graphic ${war.status}`, 'aria-hidden': 'true' });
  const glyph = svg('g', { transform: `scale(${direction} 1)`, color: moving ? forceColors[side] : '#a2afbc' });
  if (!moving && war.status === 'active' && war.fightingSince) {
    glyph.append(svg('path', { d: 'M-23 -4h15m-15 8h15', class: 'front-holding' }));
  } else {
    glyph.append(svg('path', { d: 'M-46 0h31', class: `front-arrow${moving ? ' front-moving' : ' front-waiting'}` }));
    glyph.append(svg('path', { d: 'm-17 -6 10 6-10 6z', class: 'front-arrowhead' }));
  }
  marker.append(glyph);
  app.forceLayer.append(marker);
}

function paintForceBadge(war, side, anchor) {
  const direction = side === 'attackers' ? -1 : 1;
  const dy = direction * 22;
  const team = war[side];
  const marker = fixedForceMarker(anchor, { role: 'button', tabindex: '0', class: 'force-badge',
    color: forceColors[side], 'aria-label': `${coalitionName(war, side)} in ${war.engagement?.name ?? 'the campaign'}`,
    'aria-controls': 'map-force-detail', 'aria-expanded': String(app.forceSelection?.warId === war.id && app.forceSelection?.side === side),
    'data-cmd': 'force-map', 'data-id': war.id, 'data-side': side });
  const center = direction * (app.watchView?.warId === war.id ? watchBadgeOffset() : 29);
  marker.append(svg('rect', { x: center - 21, y: dy - 16, width: 42, height: 32, rx: 8, class: 'force-badge-hit' }));
  const text = svg('text', { x: center, y: dy + 4, 'text-anchor': 'middle', class: 'force-badge-count' });
  text.textContent = `${side === 'attackers' ? 'A' : 'D'} · ${team.length}`;
  marker.append(text);
  const detail = svg('g', { class: 'force-map-labels', 'aria-hidden': 'true' });
  for (const [row, id] of team.entries()) {
    const types = war.unitMarkers?.[id]?.types ?? [];
    const x = direction * 56;
    const y = dy + direction * row * 14;
    const label = svg('text', { x: x + direction * types.length * 13, y: y + 4, class: 'force-country',
      'text-anchor': direction < 0 ? 'end' : 'start' });
    label.textContent = app.nations.get(id)?.name ?? id;
    detail.append(label);
    for (const [index, kind] of types.entries()) {
      const offset = x + direction * index * 13 - (direction < 0 ? 13 : 0);
      detail.append(unitIcon(kind, offset, y - 6));
    }
  }
  marker.append(detail);
  const reports = team.map(id => visibleLosses(war, id)).filter(Boolean);
  if (reports.length) {
    const at = Math.max(...reports.map(report => report.at));
    const key = `${war.id}|${side}`;
    const pulse = svg('circle', { cx: center + direction * 20, cy: dy - 13, r: 4,
      class: `force-loss${app.animatedLosses.get(key) === at ? '' : ' force-loss-pulse'}`, 'aria-hidden': 'true' });
    marker.append(pulse);
    app.animatedLosses.set(key, at);
  }
  app.forceLayer.append(marker);
}

function projectedWater() {
  if (app.mapWater) return app.mapWater;
  const [width, height] = app.mapSize;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = '#fff';
  const globe = new Path2D(geoPath(app.projection)({ type: 'Sphere' }));
  context.fill(globe);
  context.fillStyle = '#000';
  context.strokeStyle = '#000';
  context.lineWidth = 13;
  context.stroke(globe);
  for (const shape of app.shapes.values()) {
    const outline = shape.getAttribute('d');
    if (!outline) continue;
    const coast = new Path2D(outline);
    context.fill(coast);
    context.stroke(coast);
  }
  app.mapWater = waterGrid(width, height, context.getImageData(0, 0, width, height).data);
  return app.mapWater;
}

function moveFleetSprite(ship, route, from, to) {
  const started = performance.now();
  function frame(now) {
    if (!ship.isConnected) return;
    const time = clamp((now - started) / 900, 0, 1);
    const [x, y] = routePosition(route, from + (to - from) * time);
    ship.dataset.mapX = x;
    ship.dataset.mapY = y;
    ship.setAttribute('transform', `translate(${x} ${y}) scale(${1 / app.transform.k})`);
    if (time < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function paintFleets(war, anchor, formations) {
  const closeUp = app.watchView?.warId === war.id;
  const moving = war.status === 'active' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const side of ['attackers', 'defenders']) {
    const ships = formations?.[side]?.find(item => item.type === 'ships');
    const fleetLeader = ids => ids.find(id => war.unitMarkers?.[id]?.sailing && app.features.has(id)) ?? ids.find(id => app.features.has(id));
    const fleetGroups = closeUp
      ? [[fleetLeader(ships?.known ?? []), ships], [fleetLeader(ships?.hidden ?? []), null]].filter(([id]) => id)
      : war[side].map(id => [id, null]);
    for (const [id, formation] of fleetGroups) {
      const fleet = war.unitMarkers?.[id];
      const origin = app.features.get(id)?.properties.centroid;
      const navalLoss = closeUp && visibleLosses(war, id)?.unitLosses[id]?.ships > 0;
      if (!origin || !(fleet?.sailing || (closeUp && fleet?.types.includes('ships')) || navalLoss)) continue;
      const key = `${war.id}|${id}`;
      const destination = anchor.map(value => value.toFixed(1)).join(',');
      let cached = app.waterRoutes.get(key);
      if (cached?.destination !== destination) {
        const route = waterRoute(projectedWater(), app.projection(origin), anchor);
        cached = { destination, route };
        app.waterRoutes.set(key, cached);
      }
      if (!cached.route) continue;
      const progress = fleet?.sailing ? clamp(fleet.seaProgress, 0, 1) : 1;
      const previous = app.fleetProgress.get(key);
      const animate = moving && previous?.destination === destination && previous.progress < progress;
      const ship = fixedForceMarker(routePosition(cached.route, animate ? previous.progress : progress),
        { class: `fleet-marker${closeUp ? ' watch-formation' : ''}`, color: forceColors[side], 'data-watch-side': side,
          ...(closeUp ? { 'data-unit-type': 'ships', 'data-unconfirmed': String(!formation) } : {}), 'aria-hidden': 'true' });
      const figure = svg('g', { class: moving && fleet?.sailing ? 'fleet-moving' : '' });
      if (closeUp) figure.append(svg('circle', { r: 16, class: 'watch-unit-halo' }));
      figure.append(battleSprite('ships', closeUp ? .56 : .40, side === 'attackers' ? 1 : -1));
      ship.append(figure);
      app.forceLayer.append(ship);
      if (animate) moveFleetSprite(ship, cached.route, previous.progress, progress);
      app.fleetProgress.set(key, { destination, progress });
    }
  }
}

export function renderForceDetail() {
  const root = byId('map-force-detail');
  const war = app.state.world?.wars.find(item => item.id === app.forceSelection?.warId && item.status !== 'ended');
  if (!war) {
    app.forceSelection = null;
    root.hidden = true;
    if (app.forceDetailKey) root.replaceChildren();
    app.forceDetailKey = null;
    return;
  }
  const side = app.forceSelection.side;
  const title = war.engagement?.name ?? [war.attacker, war.defender].map(id => app.nations.get(id)?.name ?? id).join(' vs. ');
  const movement = movementText(war);
  const participant = isParticipant(war);
  let withheld = false;
  const items = war[side].map(id => {
    const force = war.unitMarkers?.[id];
    const counts = force?.deployed;
    const types = force?.types ?? [];
    // A unit type this country never committed is not listed as zero.
    const keys = [...new Set([...Object.keys(counts ?? {}).filter(kind => counts[kind] > 0 || force.committed?.[kind] > 0), ...types])];
    const composition = keys.map(kind => `<span class="force-detail-unit">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="${unitPaths[kind]}"></path></svg>
      ${UNIT_NAMES[kind]}${Object.hasOwn(counts ?? {}, kind) ? ` ${amount(counts[kind])}` : ''}</span>`).join('');
    const loss = visibleLosses(war, id)?.unitLosses[id];
    const losses = loss ? Object.entries(loss).map(([kind, count]) => `${UNIT_NAMES[kind]} ${amount(count)}`).join(' · ') : '';
    const unconfirmed = keys.some(kind => !Object.hasOwn(counts ?? {}, kind));
    withheld ||= unconfirmed;
    const note = !unconfirmed ? (keys.length ? '' : '<span>Awaiting deployed force report.</span>')
      : !participant ? '' : counts ? '<span>Some counts are unconfirmed.</span>' : '<span>Counts unconfirmed.</span>';
    return `<li><strong>${html(app.nations.get(id)?.name ?? id)}</strong>
      ${composition ? `<div class="force-detail-unit-list">${composition}</div>` : ''}
      ${note}
      ${force?.sailing ? '<span>Fleet en route</span>' : types.includes('ships') ? '<span>Fleet offshore</span>' : ''}${losses ? `<span class="force-loss-text">Recent losses · ${html(losses)}</span>` : ''}</li>`;
  }).join('');
  const watching = app.watchView?.warId === war.id;
  const markup = `<header><div><strong>${html(coalitionName(war, side))}</strong><p>${html(title)}</p><p>${html(movement)}</p>
    ${watching ? '' : button('Watch battle', 'watch-battle', { id: war.id })}</div>
    <button type="button" class="quiet force-close" data-cmd="close-force-map" aria-label="Close deployed forces">×</button></header>
    <ul>${items}</ul>${!participant && withheld ? '<p class="small subtle">Exact force counts are not public.</p>' : ''}`;
  if (app.forceDetailKey !== markup) {
    const focused = root.contains(document.activeElement);
    root.innerHTML = markup;
    app.forceDetailKey = markup;
    if (focused) root.querySelector('button')?.focus({ preventScroll: true });
  }
  root.hidden = false;
}

function forceBadgeNode(warId, side) {
  return [...(app.forceLayer?.children ?? [])].find(node => node.dataset.id === warId && node.dataset.side === side);
}

export function closeForceDetail(restore = false) {
  const previous = app.forceSelection;
  app.forceSelection = null;
  renderForceDetail();
  if (previous) {
    const badge = forceBadgeNode(previous.warId, previous.side);
    badge?.setAttribute('aria-expanded', 'false');
    if (restore) badge?.focus({ preventScroll: true });
  }
}

export function renderSearch() {
  const root = byId('search-results');
  const query = normalized(byId('country-search').value.trim());
  const results = query && [...app.features.values()].filter(feature => {
    if (!feature.properties.playable) return false;
    const country = app.nations.get(feature.properties.id);
    return normalized(`${feature.properties.name} ${country?.name || ''}`).includes(query);
  }).slice(0, 10);
  root.hidden = !query;
  if (!query) return;
  const allNations = [...app.nations.values()];
  root.innerHTML = results.length ? results.map(feature => {
    const { id, historicalName } = feature.properties;
    const nation = app.nations.get(id);
    const name = nation?.name || historicalName;
    const startingName = nation?.startingName ?? historicalName;
    const overview = nation ? countryOverview(nation, allNations) : null;
    const badge = overview ? `<span class="difficulty-chip ${overview.rating.toLowerCase()}">${html(overview.rating)}</span>` : '';
    return `<button type="button" data-cmd="map-select" data-id="${html(id)}"><span>${html(name)}${name === startingName ? '' : ` <small class="subtle">${html(startingName)}</small>`}</span>${badge}</button>`;
  }).join('') : '<p class="small subtle">No matching country.</p>';
}

export function mapReference(world) {
  const map = world?.map;
  if (!map) return 'Modern reference · Natural Earth 5.1.2';
  const borders = map.label || map.source || `${map.year} border reference`;
  return `${world.startYear} start · ${borders}`;
}

export function createMapController({ renderDesk, onWatchChange }) {
  let watchController;

  function applyTransform() {
    const [width, height] = app.mapSize;
    updateForceTransforms();
    app.transform.x = clamp(app.transform.x, width * (1 - app.transform.k), 0);
    app.transform.y = clamp(app.transform.y, height * (1 - app.transform.k), 0);
    app.mapGroup?.setAttribute('transform', `translate(${app.transform.x} ${app.transform.y}) scale(${app.transform.k})`);
    // The grid is context for the whole globe. It fades out between 4× and 6× zoom.
    byId('map-stage').style.setProperty('--graticule-fade', clamp((6 - app.transform.k) / 2, 0, 1).toFixed(2));
    const watched = app.watchView && app.state.world?.wars.find(war => war.id === app.watchView.warId);
    byId('watch-stripes')?.setAttribute('patternTransform', `rotate(35) scale(${1 / app.transform.k})`);
    if (app.watchLayer) paintWatchOverlay(watched);
    if (app.focusedBattle && app.battlePin) {
      const [x, y] = app.projection(app.focusedBattle.coordinates);
      app.battlePin.setAttribute('transform', `translate(${x} ${y}) scale(${1 / app.transform.k})`);
      if (!app.battlePin.firstChild) {
        const name = svg('text', { y: -13, 'text-anchor': 'middle' });
        name.textContent = app.focusedBattle.name;
        app.battlePin.append(svg('circle', { r: 7 }), name);
      }
    }
  }

  function paintMap() {
    if (!app.mapGroup) return;
    const conflicts = app.state.world?.wars ?? [];
    const ongoing = conflicts.filter(war => war.status !== 'ended');
    watchController.updateBattleWatch();
    const watched = conflicts.find(war => war.id === app.watchView?.warId);
    const beliefsLayer = !watched && (app.mapView === 'religion' || app.mapView === 'civic');
    const mapWars = beliefsLayer ? [] : ongoing;
    const front = new Map();
    app.contestedSectors.clear();
    for (const war of mapWars) {
      if (watched && war !== watched) continue;
      if (!war.fightingSince) continue;
      const control = frontControl(war);
      const counter = control.side === 'defenders';
      front.set(counter ? war.attacker : war.defender, { ...control, war, controller: counter ? war.defender : war.attacker });
    }
    app.warLayer.replaceChildren();
    for (const [id, shape] of app.shapes) {
      const nation = app.nations.get(id);
      const background = !app.features.get(id).properties.playable;
      const base = watched ? watchTerritoryColor(watched, nation?.occupiedBy ?? id, Boolean(nation?.occupiedBy && nation.occupiedBy !== id)) : background ? '#273347' : countryColor(nation);
      shape.setAttribute('fill', !watched && nation?.occupiedBy && app.mapView === 'control' ? controllerColor(nation.occupiedBy) : base);
      if (!background) {
        const name = nation?.name ?? app.features.get(id).properties.historicalName;
        const summary = beliefsLayer && beliefsMapSummary(nation);
        shape.setAttribute('aria-label', summary ? `${name}, ${summary.label}` : name);
      }
      if (nation && (watched || app.mapView === 'control')) {
        const conflict = front.get(id);
        const holdings = nation.territoryHoldings ?? [];
        const sectors = watched && (conflict || holdings.some(Boolean))
          ? Array.from({ length: FRONT_SECTORS }, (_, sector) => holdings[sector] ?? nation.occupiedBy ?? id) : [...holdings];
        for (let i = 0; i < (conflict?.count ?? 0); i++) sectors[i] = conflict.controller;
        const contested = conflict && (!watched || conflict.count < FRONT_SECTORS) ? Math.min(conflict.count, FRONT_SECTORS - 1) : null;
        if (contested != null) app.contestedSectors.set(id, { ...conflict, index: contested, heldBy: sectors[contested] || nation.occupiedBy || id });
        paintSectors(shape, sectors, contested, id, watched);
      }
      shape.classList.toggle('selected', id === app.selected);
      shape.classList.toggle('mine', id === app.state.nationId);
    }
    const focused = app.forceLayer.contains(document.activeElement) ? document.activeElement.dataset : null;
    app.forceLayer.replaceChildren();
    const formations = watched && Object.fromEntries(['attackers', 'defenders']
      .map(side => [side, watchFormations(watched.unitMarkers, watched[side])]));
    if (watched) renderWatchCoalitions(watched, formations);
    for (const war of mapWars) {
      if (watched && war !== watched) continue;
      const frontState = frontControl(war);
      const battle = watched && watchBattle(war);
      const anchor = battle?.coordinates ? app.projection(battle.coordinates) : warAnchor(war, frontState);
      if (!anchor) continue;
      if (watched) app.watchView.target = anchor;
      if (!watched) {
        paintFrontMarker(war, frontState, anchor);
        paintForceBadge(war, 'attackers', anchor);
        paintForceBadge(war, 'defenders', anchor);
      }
      paintFleets(war, anchor, formations);
      if (watched) paintWatchSprites(war, anchor, formations);
    }
    updateForceTransforms();
    paintWatchOverlay(watched);
    animateWatchExchange();
    if (focused) forceBadgeNode(focused.id, focused.side)?.focus({ preventScroll: true });
    renderForceDetail();
    playWatchEvent();
    const entries = mapWars.length
      ? [...legends[app.mapView], ['attackers', 'War declarer’s side'], ['defenders', 'Defending side']] : legends[app.mapView];
    const watchKey = (side, color) => `<span><i class="swatch" style="--color:${color}" aria-hidden="true"></i>${html(coalitionName(watched, side))}</span>`;
    byId('legend').innerHTML = watched
      ? `${watchKey('attackers', '#ff7d63')}${watchKey('defenders', '#5ccfff')}<span><i class="swatch watch-contested-swatch" aria-hidden="true"></i>Contested sector</span>${isParticipant(watched) ? '<span>Unit bars show confirmed remaining strength</span>' : ''}`
      : entries.map(([key, name]) => `<span><i class="swatch" style="--color:${colors[key] ?? forceColors[key]}" aria-hidden="true"></i>${html(name)}</span>`).join('') + (app.mapView === 'control' && (front.size || [...app.nations.values()].some(n => n.occupiedBy || n.territoryHoldings)) ? '<span><i class="swatch battle-swatch" aria-hidden="true"></i>Contested · solid sectors show control</span>' : '');
    const legendNote = byId('belief-layer-note');
    if (legendNote) {
      legendNote.hidden = !beliefsLayer;
      const covered = app.mapView === 'civic' && [...app.nations.values()].filter(nation => civicReading(nation)).length;
      legendNote.textContent = app.mapView === 'religion' ? 'Colors use affiliation records available for the starting year. Select a country for its source and date.'
        : covered ? `Share who ${app.civicQuestion.response}. Results for ${covered} of ${app.nations.size} regions.`
          : 'No comparable survey results for this question and starting year.';
    }
  }

  watchController = createWatchController({ applyTransform, paintMap, closeForceDetail, onWatchChange });

  function buildMap() {
    const canvas = byId('map');
    app.mapWater = null;
    app.waterRoutes.clear();
    const [width, height] = app.mapSize;
    canvas.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const globe = { type: 'Sphere' };
    app.projection = geoNaturalEarth1().fitExtent([[10, 9], [width - 10, height - 9]], globe);
    const path = geoPath(app.projection).digits(1);
    canvas.replaceChildren();
    const defs = svg('defs');
    const stripes = svg('pattern', { id: 'battle-stripes', width: '6', height: '6', patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(35)' });
    stripes.append(svg('path', { d: 'M 1 0 V 6', stroke: '#ffdaab', 'stroke-opacity': '.85', 'stroke-width': '2' }));
    const watchStripes = svg('pattern', { id: 'watch-stripes', width: 12, height: 12, patternUnits: 'userSpaceOnUse' });
    watchStripes.append(svg('path', { d: 'M 1 0 V 12', stroke: '#ffab85', 'stroke-opacity': '.32', 'stroke-width': 3 }));
    defs.append(stripes, watchStripes);
    canvas.append(defs);
    app.mapGroup = svg('g');
    app.mapGroup.append(svg('path', { d: path(globe), class: 'ocean' }));
    app.mapGroup.append(svg('path', { d: path(geoGraticule10()), class: 'graticule' }));
    const territoryLayer = svg('g');
    app.warLayer = svg('g', { 'aria-hidden': 'true' });
    app.shapes = new Map();
    for (const [id, feature] of app.features) {
      const playable = feature.properties.playable;
      const shape = svg('path', { d: path(feature), class: `territory${playable ? '' : ' background'}`, 'data-country': playable ? id : '' });
      if (playable) shape.setAttribute('aria-label', feature.properties.historicalName);
      territoryLayer.append(shape);
      app.shapes.set(id, shape);
    }
    app.battlePin = svg('g', { 'aria-hidden': 'true', class: 'battle-pin' });
    app.forceLayer = svg('g', { class: 'force-layer' });
    app.watchLayer = svg('g', { class: 'watch-overlay', 'aria-hidden': 'true' });
    app.watchLabels = svg('g', { class: 'watch-overlay', 'aria-hidden': 'true' });
    app.mapGroup.append(territoryLayer, app.warLayer, app.watchLayer, app.forceLayer, app.watchLabels, app.battlePin);
    canvas.append(app.mapGroup);
    applyTransform();
    paintMap();
  }

  async function syncMap() {
    const current = app.state.world;
    const next = current?.map?.file || 'world-modern-expanded.geojson';
    byId('world-state').textContent = current ? 'SHARED MULTIPLAYER WORLD' : 'ATLAS PREVIEW';
    byId('map-reference').textContent = mapReference(current);
    if (app.mapFile === next) {
      paintMap();
      return;
    }
    if (!/^[a-zA-Z0-9.-]+$/.test(next)) return;
    const ticket = ++app.mapTicket;
    byId('map-status').hidden = false;
    byId('map-status').textContent = 'Loading atlas…';
    try {
      const response = await fetch(`/data/${next}`);
      if (!response.ok) throw new Error('The map could not be loaded.');
      const data = await response.json();
      if (ticket !== app.mapTicket) return;
      app.mapFile = next;
      app.features = new Map(data.features.map(prepareFeature).map(feature => [feature.properties.id, feature]));
      if (app.selected && !app.features.has(app.selected)) app.selected = '';
      byId('map-status').hidden = true;
      buildMap();
      renderSearch();
    } catch (error) {
      if (ticket === app.mapTicket) byId('map-status').textContent = error.message;
    }
  }

  function resetView() {
    if (app.watchView) {
      const war = app.state.world?.wars.find(item => item.id === app.watchView.warId);
      if (war) {
        watchController.frameWatch(war);
        return;
      }
    }
    watchController.closeBattleWatch(false);
    app.focusedBattle = null;
    closeForceDetail();
    app.battlePin?.replaceChildren();
    app.transform = { x: 0, y: 0, k: 1 };
    applyTransform();
  }

  function focusBattle(warId, number) {
    const wasWatching = Boolean(app.watchView);
    watchController.closeBattleWatch(false);
    const war = app.state.world?.wars.find(item => item.id === warId);
    const battle = [war?.engagement, ...(war?.battles ?? [])].find(item => item?.number === number);
    if (!battle?.coordinates || !app.projection) return;
    app.focusedBattle = battle;
    app.battlePin?.replaceChildren();
    const [x, y] = app.projection(battle.coordinates);
    const k = Math.max(8, app.transform.k);
    app.transform = { x: app.mapSize[0] / 2 - x * k, y: app.mapSize[1] / 2 - y * k, k };
    applyTransform();
    if (wasWatching) paintMap();
    byId('map-stage').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  function zoomAt(k, x, y) {
    const target = clamp(k, 1, app.watchView ? 40 : 18);
    const ratio = target / app.transform.k;
    app.transform = { x: x - (x - app.transform.x) * ratio, y: y - (y - app.transform.y) * ratio, k: target };
    applyTransform();
  }

  function selectCountry(id, center = false, scroll = false) {
    if (!app.features.has(id) && !app.nations.has(id)) return;
    app.selected = id;
    // While a battle is on screen the desk keeps showing it.
    if (app.activeTab !== 'foreign' && !app.watchView) app.activeTab = 'brief';
    if (center && app.projection && app.features.has(id)) {
      const [x, y] = app.projection(app.features.get(id).properties.centroid);
      const k = 3;
      app.transform = { x: app.mapSize[0] / 2 - x * k, y: app.mapSize[1] / 2 - y * k, k };
      applyTransform();
    }
    renderDesk(true);
    paintMap();
    if (scroll && innerWidth <= 760) {
      byId('desk-nav').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  }

  function showTooltip(event) {
    const tip = byId('map-tooltip');
    const id = event.target.dataset.country;
    if (app.gesture || !id) {
      tip.hidden = true;
      return;
    }
    const feature = app.features.get(id)?.properties;
    const country = app.nations.get(id);
    if (!feature) return;
    const name = country?.name ?? feature.historicalName;
    const startingName = country?.startingName ?? feature.historicalName;
    const rect = byId('map-stage').getBoundingClientRect();
    const battle = app.contestedSectors.get(id);
    const layer = !app.watchView && (app.mapView === 'religion' || app.mapView === 'civic') && beliefsMapSummary(country);
    let information = layer ? `<div>${html(layer.label)}</div>${layer.detail ? `<div class="subtle">${html(layer.detail)}</div>` : ''}` : '';
    const shape = app.shapes.get(id);
    const matrix = battle && shape?.getScreenCTM();
    if (matrix) {
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const bounds = shape.getBBox();
      const sector = bounds.width ? clamp(Math.floor((point.x - bounds.x) / bounds.width * FRONT_SECTORS), 0, FRONT_SECTORS - 1) : -1;
      if (sector === battle.index) {
        const nameOf = countryId => app.nations.get(countryId)?.name || countryId;
        const { war } = battle;
        const advantage = war.advantage === 'attackers' || war.advantage === 'defenders'
          ? coalitionName(war, war.advantage)
          : war.advantage === 'even' ? 'Even' : 'Awaiting report';
        const members = key => `<dt>${html(coalitionName(war, key))}</dt><dd>${html(war[key].map(nameOf).join(', '))}</dd>`;
        information = `<dl class="battle-tooltip">${members('attackers')}${members('defenders')}<dt>Controls this sector</dt><dd>${html(nameOf(battle.heldBy))}</dd><dt>Battle advantage</dt><dd>${html(advantage)}${war.status === 'paused' ? ' · combat paused' : ''}</dd></dl>`;
      }
    }
    tip.innerHTML = `<strong>${html(name)}</strong>${name === startingName ? '' : `<span class="subtle">Historical name: ${html(startingName)}</span>`}${information}`;
    tip.hidden = false;
    tip.style.left = `${clamp(event.clientX - rect.left + 12, 4, Math.max(4, rect.width - tip.offsetWidth - 4))}px`;
    tip.style.top = `${clamp(event.clientY - rect.top + 14, 4, Math.max(4, rect.height - tip.offsetHeight - 4))}px`;
  }

  return {
    applyTransform, paintMap, buildMap, syncMap, resetView, focusBattle, zoomAt,
    selectCountry, showTooltip, openBattleWatch: watchController.openBattleWatch,
    closeBattleWatch: watchController.closeBattleWatch, frameWatch: watchController.frameWatch,
  };
}
