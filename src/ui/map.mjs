import { geoArea, geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature as topoFeatures } from 'topojson-client';
import { FRONT_SECTORS } from '../diplomacy.mjs';
import { UNIT_NAMES } from '../battle-units.mjs';
import { berthRoute, routePosition, waterGrid, waterRoute } from '../atlas-water.mjs';
import { watchFormations } from '../watch-formations.mjs';
import {
  amount, app, button, byId, clamp, coalitionName, colors, forceColors, html, isParticipant, legends,
  landlord, mapTones, movementText, normalized, playerColors, relation, svg, unitPaths,
} from './store.mjs';
import {
  battleSprite, contestedFront, createWatchController, fixedForceMarker,
  paintWatchOverlay, paintWatchSprites, playWatchEvent,
  renderWatchCoalitions, warAnchor, warFront,
  watchFormationFrame, watchFormationPosition, watchTerritoryColor, withinWatchFrame,
} from './battle-watch.mjs';
import { clearGeometry, countryShape, ringPath, sectorAt, sectorShapes } from './geometry.mjs';
import { applyLands, drawnLand } from './lands.mjs';
import { conditionNow } from './replay.mjs';
import { paintCountryLabels } from './map-labels.mjs';
import { CONDITIONS } from '../pulse.mjs';
import { conditionTint, icon, iconFor, ICONS, tintFor } from './icons.mjs';
import { drawSky, placeLights, pulseAt } from './sky.mjs';
import { color, conditionFill, rainbow } from './tokens.mjs';
import { FAITHS } from '../currents/faith.mjs';
import { rankedStories } from './world-view.mjs';

// Set by the build. Map files are cached under it until their content changes.
const DATA_VERSION = typeof __DATA_VERSION__ === 'string' ? __DATA_VERSION__ : 'local';

// The northern and southern limits of the default view: Antarctica and the far Arctic are left out.
const VIEW_NORTH = 84;
const VIEW_SOUTH = -58;

const religionColors = new Map([
  ['Christianity', 'christianity'], ['Islam', 'islam'], ['Buddhism', 'buddhism'], ['Hinduism', 'hinduism'],
  ['Judaism', 'judaism'], ['Religiously unaffiliated', 'unaffiliated'],
]);

export function prepareFeature(feature) {
  feature.geometry.coordinates.forEach(polygon => polygon.forEach((ring, index) => {
    const clockwise = geoArea({ type: 'Polygon', coordinates: [ring] }) <= 2 * Math.PI;
    if ((index === 0) !== clockwise) ring.reverse();
  }));
  return feature;
}

export function governmentKey(nation) {
  const gov = String(nation?.government ?? '');
  if (!gov || /unavailable|unrecorded/i.test(gov)) return 'noEvidence';
  if (/colonial|colonies|externally appointed|overseas|protection/i.test(gov)) return 'colony';
  if (/military/i.test(gov)) return 'military';
  if (/one-party|communist|fascist|dictatorship|autocracy|socialist state/i.test(gov)) return 'oneParty';
  if (/monarchy|kingdom|imperial|sultanate|emirate|shogunate|royal|chiefly/i.test(gov)) {
    if (nation.democratic || /constitutional|parliamentary/i.test(gov)) return 'monarchy';
    return 'absoluteMonarchy';
  }
  if (nation.democratic) return 'democracy';
  if (/republic/i.test(gov)) return 'republic';
  return 'centralized';
}

function economyKey(nation) {
  if (/planned|command|state led|state-led|state socialist/i.test(nation.economy)) return 'planned';
  if (/mixed|social market/i.test(nation.economy)) return 'mixed';
  if (/market|capitalist/i.test(nation.economy)) return 'market';
  return 'agrarian';
}

// What people believe now. A country without a majority is shown as such.
const faithKey = nation => !nation?.faith ? 'uninhabited' : nation.faith.share <= 50 ? 'mixedReligion' : nation.faith.top;
const plagueKey = nation => { const ill = nation?.ill ?? 0; return ill >= 18 ? 'ill4' : ill >= 9 ? 'ill3' : ill >= 4 ? 'ill2' : ill > 0 ? 'ill1' : 'ill0'; };
const prideKey = nation => { const level = nation?.pride ?? 0; return level >= 82 ? 'pride4' : level >= 60 ? 'pride3' : level >= 38 ? 'pride2' : level >= 18 ? 'pride1' : 'pride0'; };
export const faithTitle = id => id === 'newfaith' ? app.state.world?.newFaith?.replace(/^./, letter => letter.toUpperCase()) ?? 'A new faith' : FAITHS[id] ?? id;

const step = value => value >= 72 ? 'rich' : value >= 56 ? 'comfortable' : value >= 40 ? 'steady' : value >= 24 ? 'poor' : 'destitute';

function nationLegendKey(nation, view = app.mapView) {
  if (view === 'pulse') { const condition = conditionNow(nation); return condition ? `is-${condition}` : 'open'; }
  if (view === 'prosperity' || view === 'order') return nation?.life ? step(nation.life[view === 'order' ? 'stability' : 'prosperity']) : 'open';
  if (view === 'religion') return faithKey(nation);
  if (view === 'plague') return plagueKey(nation);
  if (view === 'pride') return prideKey(nation);
  if (view === 'civic') {
    const share = civicReading(nation)?.share;
    if (!Number.isFinite(share)) return 'noEvidence';
    return share < 25 ? 'civicLow' : share < 50 ? 'civicLowerMiddle' : share < 75 ? 'civicUpperMiddle' : 'civicHigh';
  }
  if (!nation) return 'open';
  if (view === 'government') return governmentKey(nation);
  if (view === 'economy') return economyKey(nation);
  if (view === 'military') {
    const strength = nation.combatStrength ?? 0;
    return strength >= 115 ? 'peak' : strength >= 70 ? 'middle' : 'valley';
  }
  if (view === 'relations') {
    const centre = app.state.nationId || app.selected;
    if (nation.id === centre) return 'mine';
    const status = relation(centre, nation.id)?.status;
    return { allied: 'ally', rival: 'rival', proposed: 'proposal' }[status] || 'neutral';
  }
  if (nation.id === app.state.nationId) return 'mine';
  if (nation.owner) return 'held';
  return 'ai';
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
    if (!nation?.faith) return { label: 'Nobody lives here' };
    const { top, share, rising } = nation.faith;
    return { label: `${faithTitle(top)}, ${share}%`, detail: rising ? `${faithTitle(rising)} is rising` : '' };
  }
  const reading = civicReading(nation);
  return {
    label: reading ? `${app.civicQuestion.label} · ${amount(reading.share)}%` : 'Survey unavailable for this starting year',
    detail: reading && [reading.source, reading.dateLabel ?? reading.year, reading.scope].filter(Boolean).join(' · '),
  };
}

// Each condition has a pattern as well as a colour, so it can be told apart without colour.
const CONDITION_MARKS = {
  war: [['path', { d: 'M0 0V8M4 0V8', 'stroke-width': 1.6 }]],
  plague: [['circle', { cx: 2, cy: 2, r: 1.1 }], ['circle', { cx: 6, cy: 6, r: 1.1 }]],
  revolt: [['path', { d: 'M0 4H8', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }]],
  collapsed: [['path', { d: 'M0 0L8 8M8 0L0 8', 'stroke-width': .9 }]],
  occupied: [['path', { d: 'M0 0V8', 'stroke-width': 3 }]],
};

// Pride washes across a country in full colour.
function rainbowPaint() {
  if (!byId('condition-proud')) {
    const gradient = svg('linearGradient', { id: 'condition-proud', x1: 0, y1: 0, x2: 1, y2: 1 });
    rainbow.forEach((stop, index) => gradient.append(svg('stop', { offset: (index / (rainbow.length - 1)).toFixed(2), 'stop-color': stop })));
    app.mapDefs.append(gradient);
  }
  return 'url(#condition-proud)';
}

function conditionPaint(id) {
  if (id === 'proud') return rainbowPaint();
  const marks = CONDITION_MARKS[id];
  if (!marks) return conditionFill[id] ?? color.land;
  const key = `condition-${id}`;
  if (!byId(key)) {
    const pattern = svg('pattern', { id: key, class: 'hatch', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: `rotate(45) scale(${1 / app.transform.k})` });
    pattern.append(svg('rect', { width: 8, height: 8, fill: conditionFill[id] }));
    for (const [name, attributes] of marks) {
      const line = name === 'path';
      pattern.append(svg(name, { ...attributes, fill: line ? 'none' : color[id], stroke: line ? color[id] : 'none', opacity: .34 }));
    }
    app.mapDefs.append(pattern);
  }
  return `url(#${key})`;
}

function countryColor(nation) {
  if (app.mapView === 'pulse') return conditionPaint(conditionNow(nation));
  if (app.mapView === 'prosperity' || app.mapView === 'order') return colors[nationLegendKey(nation)];
  if (app.mapView === 'religion') return colors[faithKey(nation)];
  if (app.mapView === 'plague') return colors[plagueKey(nation)];
  if (app.mapView === 'pride') return nation && nation.id === app.state.world?.gayest ? conditionPaint('proud') : colors[prideKey(nation)];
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
    const centre = app.state.nationId || app.selected;
    if (nation.id === centre) return colors.mine;
    const status = relation(centre, nation.id)?.status;
    return colors[{ allied: 'ally', rival: 'rival', proposed: 'proposal' }[status] || 'neutral'];
  }
  return controlColor(nation);
}

const hash = text => [...text].reduce((total, char) => (total * 31 + char.codePointAt(0)) % 100_003, 0);

// A country's own colour in the Control view, whoever may be occupying it.
function controlColor(nation) {
  if (nation.id === app.state.nationId) return colors.mine;
  if (nation.owner) return playerColors[hash(String(nation.owner === true ? nation.id : nation.owner)) % playerColors.length];
  const tone = app.geometry.get(nation.id)?.tone;
  return mapTones[tone] ?? colors.open;
}

// The brighter colour that marks ground a country occupies.
function occupantColor(id) {
  if (id === app.state.nationId) return colors.mine;
  const nation = app.nations.get(id);
  if (nation?.owner) return controlColor(nation);
  return playerColors[hash(id) % playerColors.length];
}

// Occupied land blends toward the occupier's colour with a fine diagonal accent instead of harsh stripes.
function hatch(base, stripe) {
  const id = `hatch-${hash(`${base}|${stripe}`)}`;
  if (!byId(id)) {
    const pattern = svg('pattern', { id, class: 'hatch', width: 9, height: 9, patternUnits: 'userSpaceOnUse',
      patternTransform: `rotate(45) scale(${1 / app.transform.k})` });
    pattern.append(
      svg('rect', { width: 9, height: 9, fill: base }),
      svg('rect', { width: 9, height: 9, fill: stripe, 'fill-opacity': '0.32' }),
      svg('rect', { width: 1.5, height: 9, fill: stripe, 'fill-opacity': '0.72' }),
    );
    app.mapDefs.append(pattern);
  }
  return `url(#${id})`;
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
  const placed = [];
  const markers = [];
  const frame = watchFormationFrame();
  const objective = app.watchView?.target;
  if (objective) placed.push(objective, [objective[0], objective[1] - 30 / k]);
  for (const node of app.forceLayer.children) {
    if (node.classList.contains('fleet-route')) continue;
    const x = Number(node.dataset.mapX);
    let y = Number(node.dataset.mapY);
    if (node.classList.contains('war-marker')) {
      // Two wars fought close together stack upwards rather than covering each other.
      while (markers.some(([a, b]) => Math.abs(x - a) * k < 40 && Math.abs(y - b) * k < 36)) y -= 38 / k;
      markers.push([x, y]);
      node.setAttribute('transform', `translate(${x} ${y}) scale(${1 / k})`);
      continue;
    }
    if (node.dataset.landRegion) {
      if (node.dataset.positionZoom === String(k)) continue;
      node.dataset.positionZoom = String(k);
      const position = onAtlasLand(node, x, y, k, placed, frame);
      node.style.display = position ? '' : 'none';
      if (position) {
        placed.push(position);
        [node.dataset.groundX, node.dataset.groundY] = position;
        node.setAttribute('transform', `translate(${position[0]} ${position[1]}) scale(${1 / k})`);
      }
    } else {
      const air = node.classList.contains('watch-air');
      const [px, py] = air && frame ? watchFormationPosition(node, x, y, k, placed, frame) : [x, y];
      // Ships offshore claim their space first, so land units are not drawn over them.
      if (node.classList.contains('fleet-marker') && node.classList.contains('watch-formation')) placed.push([x, y]);
      if (air) {
        placed.push([px, py]);
        [node.dataset.groundX, node.dataset.groundY] = [px, py];
      }
      node.setAttribute('transform', `translate(${px} ${py}) scale(${1 / k})`);
    }
  }
}

// Paints the sectors of one country that someone else holds, and all sectors/states currently being fought over.
function paintSectors(id, sectors, front, watched, extraContested = []) {
  const shapes = sectorShapes(id);
  if (!shapes) return;
  const nation = app.nations.get(id);
  const add = (d, attributes) => app.warLayer.append(svg('path', { d, 'pointer-events': 'none', 'fill-rule': 'evenodd', ...attributes }));
  shapes.forEach((shape, index) => {
    const owner = sectors[index];
    if (watched) {
      if (owner) add(shape.d, { fill: watchTerritoryColor(watched, owner, owner !== id) });
      add(shape.d, { class: 'watch-control-edge', fill: 'none' });
    } else if (owner && owner !== id) add(shape.d, { fill: hatch(controlColor(nation), occupantColor(owner)) });
  });
  for (const sectorIdx of extraContested) {
    if (front && sectorIdx === front.sector) continue;
    const extra = shapes[sectorIdx];
    if (extra?.d) add(extra.d, { fill: watched ? 'url(#watch-stripes)' : 'url(#battle-stripes)' });
  }
  if (!front) return;
  const contested = shapes[front.sector];
  if (!contested) return;
  if (!watched) {
    add(contested.d, { fill: 'url(#battle-stripes)' });
    return;
  }
  add(ringPath(front.captured), { fill: watchTerritoryColor(watched, front.advancer, true) });
  add(contested.d, { fill: 'url(#watch-stripes)' });
  const d = front.frontPath || front.segments.map(([[ax, ay], [bx, by]]) => `M${ax.toFixed(2)},${ay.toFixed(2)}L${bx.toFixed(2)},${by.toFixed(2)}`).join('');
  const strokes = ['watch-front-line-glow', 'watch-front-line-edge', 'watch-front-line'].map(name => svg('path', { d, class: name, 'pointer-events': 'none' }));
  // Draw subtle directional push chevrons along the curved front line when one side is advancing.
  const pushSide = watched.status === 'active' && ['attackers', 'defenders'].includes(watched.frontMovement) ? watched.frontMovement : null;
  if (pushSide && front.curves?.length) {
    const pushDir = (front.advancer === watched.attacker ? pushSide === 'attackers' : pushSide === 'defenders') ? 1 : -1;
    const dx = front.dir[0] * pushDir;
    const dy = front.dir[1] * pushDir;
    const px = -dy;
    const py = dx;
    const size = Math.max(0.45, Math.min(2.2, Math.hypot(front.bounds[2] - front.bounds[0], front.bounds[3] - front.bounds[1]) * 0.03));
    const chevronParts = [];
    for (const curve of front.curves) {
      if (curve.length < 4) continue;
      for (const frac of [0.3, 0.5, 0.7]) {
        const pt = curve[Math.floor(frac * (curve.length - 1))];
        const tip = [pt[0] + dx * size * 1.1, pt[1] + dy * size * 1.1];
        const left = [pt[0] - dx * size * 0.5 + px * size * 0.8, pt[1] - dy * size * 0.5 + py * size * 0.8];
        const right = [pt[0] - dx * size * 0.5 - px * size * 0.8, pt[1] - dy * size * 0.5 - py * size * 0.8];
        chevronParts.push(`M${left[0].toFixed(2)},${left[1].toFixed(2)}L${tip[0].toFixed(2)},${tip[1].toFixed(2)}L${right[0].toFixed(2)},${right[1].toFixed(2)}`);
      }
    }
    if (chevronParts.length) strokes.push(svg('path', { d: chevronParts.join(''), class: 'watch-front-chevron', 'pointer-events': 'none' }));
  }
  app.warLayer.append(...strokes);
  // The line slides from where it last stood, so a gain or a loss can be seen happening.
  const before = app.watchView.frontLine;
  const key = `${id}|${front.sector}`;
  app.watchView.frontLine = { key, cut: front.cut };
  if (before?.key === key && before.cut !== front.cut && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const shift = before.cut - front.cut;
    for (const stroke of strokes) {
      stroke.animate([{ translate: `${shift * front.dir[0]}px ${shift * front.dir[1]}px` }, { translate: '0px 0px' }], { duration: 650, easing: 'ease-out' });
    }
  }
}

const SWORDS = 'M-8 -8L5 5M8 -8L-5 5M-8 2L-2 8M8 2L2 8M-7 7L-8.500 8.500M7 7L8.500 8.500';

// Signs for the main stories, on the country they concern. Wars have markers of their own.
function paintStoryPins(watched) {
  app.pinLayer.replaceChildren();
  if (watched || app.mapView !== 'pulse' || app.replay) return;
  const taken = new Set();
  for (const story of rankedStories()) {
    const [id] = story.nations;
    if (story.warId || !id || taken.has(id) || !app.shapes.has(id) || taken.size >= 8) continue;
    const point = countryShape(id)?.label;
    if (!point) continue;
    taken.add(id);
    const pin = svg('g', { class: `story-pin${app.storyOpen === story.id ? ' open' : ''}`, role: 'button', tabindex: '0', 'data-cmd': 'story', 'data-id': story.id,
      'data-map-x': point[0], 'data-map-y': point[1], 'aria-label': story.title, style: `--tint:${tintFor(story.kind, story.type)}` });
    const title = svg('title');
    title.textContent = story.title;
    const drawing = svg('g', { transform: 'translate(-8.500 -8.500) scale(.71)', class: 'pin-icon' });
    drawing.innerHTML = ICONS[iconFor(story.kind, story.type)];
    pin.append(title, svg('circle', { r: 14, class: 'pin-disc' }), drawing);
    app.pinLayer.append(pin);
  }
  placeStoryPins();
}

function placeStoryPins() {
  const k = app.transform.k;
  const size = app.mapSize[0] < 700 ? .72 : 1;
  const placed = [...(app.forceLayer?.querySelectorAll('.war-marker') ?? [])].map(node => [Number(node.dataset.mapX), Number(node.dataset.mapY) - 42 / k]);
  for (const pin of app.pinLayer?.children ?? []) {
    const [x, y] = [Number(pin.dataset.mapX), Number(pin.dataset.mapY)];
    // Signs that would cover one another wait until the map is closer.
    const covered = placed.some(([a, b]) => Math.hypot(a - x, b - y) * k < 30 * size);
    pin.style.display = covered ? 'none' : '';
    if (covered) continue;
    placed.push([x, y]);
    // Above the country's name rather than over it.
    pin.setAttribute('transform', `translate(${x} ${y - 21 * size / k}) scale(${size / k})`);
  }
}

// One marker per war, on the front: crossed swords and the number of countries on each side.
function paintWarMarker(war, anchor) {
  const live = war.status === 'active' && Boolean(war.fightingSince);
  const open = app.forceSelection?.warId === war.id;
  const marker = fixedForceMarker(anchor, { role: 'button', tabindex: '0', class: `war-marker${live ? ' live' : ''}`,
    'aria-label': `War: ${coalitionName(war, 'attackers')} against ${coalitionName(war, 'defenders')}, ${war.attackers.length} against ${war.defenders.length}. ${movementText(war)}.`,
    'aria-controls': 'map-force-detail', 'aria-expanded': String(open), 'data-cmd': 'force-map', 'data-id': war.id });
  // The badge floats above the front, on a pin, so it does not cover the countries fighting.
  marker.append(svg('path', { d: 'M0 0V-14', class: 'war-marker-pin' }), svg('circle', { r: 3, class: 'war-marker-spot' }));
  const badge = svg('g', { transform: 'translate(0 -42)' });
  if (live) badge.append(svg('circle', { r: 14, class: 'war-marker-pulse' }));
  badge.append(svg('circle', { r: 14, class: 'war-marker-hit' }), svg('path', { d: SWORDS, class: 'war-marker-swords', transform: 'scale(.82)' }));
  const count = svg('g', { transform: 'translate(0 21)' });
  count.append(svg('rect', { x: -18, y: -8, width: 36, height: 15, rx: 7, class: 'war-marker-count-bg' }));
  const text = svg('text', { y: 3, 'text-anchor': 'middle', class: 'war-marker-count' });
  for (const [side, value] of [['attackers', war.attackers.length], ['defenders', war.defenders.length]]) {
    const part = svg('tspan', { 'data-side': side });
    part.textContent = value;
    text.append(part);
    if (side === 'attackers') {
      const versus = svg('tspan', {});
      versus.textContent = ' v ';
      text.append(versus);
    }
  }
  count.append(text);
  badge.append(count);
  marker.append(badge);
  const reports = [...war.attackers, ...war.defenders].map(id => visibleLosses(war, id)).filter(Boolean);
  if (reports.length) {
    const at = Math.max(...reports.map(report => report.at));
    badge.append(svg('circle', { cx: 12, cy: -11, r: 4, 'aria-hidden': 'true',
      class: `force-loss${app.animatedLosses.get(war.id) === at ? '' : ' force-loss-pulse'}` }));
    app.animatedLosses.set(war.id, at);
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
  context.fillStyle = 'black';
  context.strokeStyle = 'black';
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

// Water within the view a watched battle was framed at, in screen pixels.
function regionalWater() {
  const view = app.watchView;
  const key = JSON.stringify(view.framing);
  if (view.water?.key === key) return view.water.grid;
  const [width, height] = app.mapSize;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const { k, x, y } = view.framing;
  const frame = watchFormationFrame();
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.setTransform(k, 0, 0, k, x, y);
  context.fillStyle = 'black';
  context.strokeStyle = 'black';
  context.lineWidth = 10 / k;
  for (const shape of app.shapes.values()) {
    const outline = shape.getAttribute('d');
    if (!outline) continue;
    const coast = new Path2D(outline);
    context.fill(coast);
    context.stroke(coast);
  }
  // Keep ships out from under the panels and the zoom buttons.
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillRect(0, 0, width, frame.top - 10);
  context.fillRect(0, frame.bottom + 10, width, height);
  context.fillRect(0, 0, 24, height);
  context.fillRect(width - 64, 0, 64, height);
  view.water = { key, grid: waterGrid(width, height, context.getImageData(0, 0, width, height).data, 6, { every: true }) };
  return view.water.grid;
}

function routeLine(route, side) {
  app.forceLayer.append(svg('path', { d: `M${route.map(([a, b]) => `${a.toFixed(2)},${b.toFixed(2)}`).join('L')}`,
    class: 'fleet-route', color: forceColors[side], 'aria-hidden': 'true' }));
}

function paintFleet(key, route, fleet, side, { closeUp, formation, moving }) {
  const progress = fleet?.sailing ? clamp(fleet.seaProgress, 0, 1) : 1;
  const destination = route.at(-1).map(value => value.toFixed(1)).join(',');
  const previous = app.fleetProgress.get(key);
  const animate = moving && previous?.destination === destination && previous.progress < progress;
  if (fleet?.sailing) routeLine(route, side);
  const ship = fixedForceMarker(routePosition(route, animate ? previous.progress : progress),
    { class: `fleet-marker${closeUp ? ' watch-formation' : ''}`, color: forceColors[side], 'data-watch-side': side,
      ...(closeUp ? { 'data-unit-type': 'ships', 'data-unconfirmed': String(!formation) } : {}), 'aria-hidden': 'true' });
  const figure = svg('g', { class: moving && fleet?.sailing ? 'fleet-moving' : '' });
  if (closeUp) figure.append(svg('circle', { r: 16, class: 'watch-unit-halo' }));
  figure.append(battleSprite('ships', closeUp ? .9 : .5, side === 'attackers' ? 1 : -1));
  ship.append(figure);
  app.forceLayer.append(ship);
  if (animate) moveFleetSprite(ship, route, previous.progress, progress);
  app.fleetProgress.set(key, { destination, progress });
}

// At world zoom only fleets still crossing are drawn, with their routes.
function paintFleets(war, anchor) {
  const moving = war.status === 'active' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const side of ['attackers', 'defenders']) {
    for (const id of war[side]) {
      const fleet = war.unitMarkers?.[id];
      const origin = app.features.get(id)?.properties.centroid;
      if (!origin || !fleet?.sailing) continue;
      const key = `${war.id}|${id}`;
      const destination = anchor.map(value => value.toFixed(1)).join(',');
      let cached = app.waterRoutes.get(key);
      if (cached?.destination !== destination) {
        cached = { destination, route: waterRoute(projectedWater(), app.projection(origin), anchor) };
        app.waterRoutes.set(key, cached);
      }
      if (cached.route) paintFleet(key, cached.route, fleet, side, { moving });
    }
  }
}

// In a watched battle each side's fleet lies offshore near the objective, on its own side of it.
function paintWatchFleets(war, anchor, formations, front) {
  if (!app.watchView.framing) return;
  const moving = war.status === 'active' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { k, x, y } = app.watchView.framing;
  const screen = ([a, b]) => [a * k + x, b * k + y];
  const toMap = ([a, b]) => [(a - x) / k, (b - y) / k];
  const sign = contestedFront(war).side === 'defenders' ? -1 : 1;
  const dir = front ? [front.dir[0] * sign, front.dir[1] * sign] : [1, 0];
  const taken = [screen(anchor)];
  for (const side of ['attackers', 'defenders']) {
    const ships = formations[side].find(item => item.type === 'ships');
    const lead = ids => ids.find(id => war.unitMarkers?.[id]?.sailing && app.features.has(id)) ?? ids.find(id => app.features.has(id));
    const reach = side === 'attackers' ? -130 : 130;
    const target = [screen(anchor)[0] + dir[0] * reach, screen(anchor)[1] + dir[1] * reach];
    for (const [id, formation] of [[lead(ships?.known ?? []), ships], [lead(ships?.hidden ?? []), null]].filter(([found]) => found)) {
      const fleet = war.unitMarkers?.[id];
      const origin = app.features.get(id).properties.centroid;
      const navalLoss = visibleLosses(war, id)?.unitLosses[id]?.ships > 0;
      if (!origin || !(fleet?.sailing || fleet?.types.includes('ships') || navalLoss)) continue;
      const route = berthRoute(regionalWater(), screen(app.projection(origin)), target, taken, 60);
      // No water in view means no fleet can be shown near this battle.
      if (!route) continue;
      taken.push(route.at(-1));
      paintFleet(`${war.id}|${id}|watch`, route.map(toMap), fleet, side, { closeUp: true, formation, moving });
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
  const title = war.engagement?.name ?? 'Campaign not yet joined';
  const participant = isParticipant(war);
  let withheld = false;
  const item = id => {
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
  };
  const sides = ['attackers', 'defenders'].map(side =>
    `<section data-side="${side}"><h4>${html(coalitionName(war, side))}</h4><ul>${war[side].map(item).join('')}</ul></section>`).join('');
  const watching = app.watchView?.warId === war.id;
  const name = id => app.nations.get(id)?.name ?? id;
  const markup = `<header><div><strong>${html(name(war.attacker))} vs. ${html(name(war.defender))}</strong><p>${html(title)}</p><p>${html(movementText(war))}</p>
    ${war.aim?.motive === 'coalition' ? '<p>A coalition formed against an aggressor.</p>' : ''}
    ${watching ? '' : button('Watch the front', 'watch-battle', { id: war.id }, 'primary')}</div>
    <button type="button" class="quiet force-close" data-cmd="close-force-map" aria-label="Close">${icon('close')}</button></header>
    ${sides}${!participant && withheld ? '<p class="small subtle">Exact force counts are not public.</p>' : ''}`;
  if (app.forceDetailKey !== markup) {
    const focused = root.contains(document.activeElement);
    root.innerHTML = markup;
    app.forceDetailKey = markup;
    if (focused) root.querySelector('button')?.focus({ preventScroll: true });
  }
  root.hidden = false;
}

function warMarkerNode(warId) {
  return [...(app.forceLayer?.children ?? [])].find(node => node.classList.contains('war-marker') && node.dataset.id === warId);
}

export function closeForceDetail(restore = false) {
  const previous = app.forceSelection;
  app.forceSelection = null;
  renderForceDetail();
  if (previous) {
    const marker = warMarkerNode(previous.warId);
    marker?.setAttribute('aria-expanded', 'false');
    if (restore) marker?.focus({ preventScroll: true });
  }
}

export function renderSearch() {
  const root = byId('search-results');
  const query = normalized(byId('country-search').value.trim());
  const results = query && [...app.features.values()].filter(feature => {
    if (!feature.properties.playable) return false;
    const country = app.nations.get(feature.properties.id);
    return normalized(`${feature.properties.name} ${country?.name || ''}`).includes(query);
  });
  // Names that begin with what was typed come first, so "Italy" is offered before "Eritrea (Italy)".
  const rank = feature => normalized(app.nations.get(feature.properties.id)?.name ?? feature.properties.name).startsWith(query) ? 0 : 1;
  if (results) results.splice(0, results.length, ...results.sort((a, b) => rank(a) - rank(b)).slice(0, 10));
  root.hidden = !query;
  if (!query) return;
  root.innerHTML = results.length ? results.map(feature => {
    const { id, historicalName } = feature.properties;
    const nation = app.nations.get(id);
    const name = nation?.name || historicalName;
    const startingName = nation?.startingName ?? historicalName;
    const badge = nation?.condition ? `<span class="tip-condition" style="--tint:${conditionTint(nation.condition)}">${icon(nation.condition)}${CONDITIONS[nation.condition]}</span>` : '';
    return `<button type="button" data-cmd="map-select" data-id="${html(id)}"><span>${html(name)}${name === startingName ? '' : ` <small class="subtle">${html(startingName)}</small>`}</span>${badge}</button>`;
  }).join('') : '<p class="small subtle">No matching country.</p>';
}

export function mapReference(world) {
  const map = world?.map;
  if (!map) return 'Modern reference · Natural Earth 5.1.2';
  const borders = map.label || map.source || `${map.year} border reference`;
  return `World began in ${world.startYear}. ${borders}.`;
}

export function createMapController({ renderDesk, onWatchChange }) {
  let watchController;

  function applyTransform() {
    const [width, height] = app.mapSize;
    updateForceTransforms();
    app.transform.x = clamp(app.transform.x, width * (1 - app.transform.k), 0);
    app.transform.y = clamp(app.transform.y, height * (1 - app.transform.k), 0);
    app.mapGroup?.setAttribute('transform', `translate(${app.transform.x} ${app.transform.y}) scale(${app.transform.k})`);
    drawSky();
    placeStoryPins();
    const watched = app.watchView && app.state.world?.wars.find(war => war.id === app.watchView.warId);
    byId('watch-stripes')?.setAttribute('patternTransform', `rotate(35) scale(${1 / app.transform.k})`);
    byId('battle-stripes')?.setAttribute('patternTransform', `rotate(35) scale(${1 / app.transform.k})`);
    for (const pattern of app.mapDefs?.querySelectorAll('.hatch') ?? []) pattern.setAttribute('patternTransform', `rotate(45) scale(${1 / app.transform.k})`);
    paintCountryLabels();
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
    updateMinimap();
  }

  function paintMap() {
    if (!app.mapGroup) return;
    const conflicts = app.state.world?.wars ?? [];
    const ongoing = conflicts.filter(war => war.status !== 'ended');
    watchController.updateBattleWatch();
    const watched = conflicts.find(war => war.id === app.watchView?.warId);
    const beliefsLayer = !watched && (app.mapView === 'religion' || app.mapView === 'civic');
    const mapWars = beliefsLayer || app.replay ? [] : ongoing;
    const fronts = new Map();
    app.contestedSectors.clear();
    for (const war of mapWars) {
      if (watched && war !== watched) continue;
      if (!war.fightingSince) continue;
      const state = contestedFront(war);
      const geometry = warFront(war);
      fronts.set(war.id, geometry);
      const total = state.total ?? FRONT_SECTORS;
      const current = state.count < total && geometry ? { ...geometry, advancer: state.holder } : null;
      const entry = app.contestedSectors.get(state.region) ?? { war, taken: new Map(), front: null, extra: new Set() };
      for (const index of state.order.slice(0, state.count)) entry.taken.set(index, state.holder);
      if (current && !entry.front) Object.assign(entry, { war, front: current });
      for (const eng of war.engagements ?? []) {
        if (eng.region === state.region && Number.isInteger(eng.sectorIndex)) entry.extra.add(eng.sectorIndex);
      }
      app.contestedSectors.set(state.region, entry);
    }
    app.warLayer.replaceChildren();
    app.glowLayer.replaceChildren();
    for (const [id, shape] of app.shapes) {
      const nation = app.nations.get(id);
      const background = !app.features.get(id).properties.playable;
      const occupier = nation?.occupiedBy && nation.occupiedBy !== id ? nation.occupiedBy : null;
      let fill = background ? color.idle : countryColor(nation);
      if (watched) fill = watchTerritoryColor(watched, occupier ?? id, Boolean(occupier));
      else if (occupier && app.mapView === 'control') fill = hatch(controlColor(nation), occupantColor(occupier));
      shape.setAttribute('fill', fill);
      if (!background) {
        const name = nation?.name ?? app.features.get(id).properties.historicalName;
        const summary = beliefsLayer && beliefsMapSummary(nation);
        shape.setAttribute('aria-label', summary ? `${name}, ${summary.label}` : name);
      }
      if (nation && (watched || app.mapView === 'control')) {
        const contest = app.contestedSectors.get(id);
        const holdings = nation.territoryHoldings ?? [];
        const total = app.geometry.get(id)?.names?.length ?? FRONT_SECTORS;
        const sectors = watched && (contest || holdings.some(Boolean))
          ? Array.from({ length: total }, (_, sector) => holdings[sector] ?? nation.occupiedBy ?? id) : [...holdings];
        for (const [sector, holder] of contest?.taken ?? []) sectors[sector] = holder;
        if (contest?.front) contest.heldBy = sectors[contest.front.sector] || nation.occupiedBy || id;
        if (sectors.some(Boolean) || contest?.front || contest?.extra?.size) {
          paintSectors(id, sectors, contest?.front, watched, [...(contest?.extra ?? [])]);
        }
      }
      shape.classList.toggle('selected', id === app.selected);
      shape.classList.toggle('mine', id === app.state.nationId);
      const filterKey = !watched && app.legendFilter?.view === app.mapView ? app.legendFilter.key : null;
      const matchesFilter = !filterKey || background
        || (filterKey === 'occupied' ? Boolean(occupier) : nationLegendKey(nation, app.mapView) === filterKey);
      shape.classList.toggle('legend-dimmed', Boolean(filterKey && !matchesFilter));
    }
    // Countries at war are tinted by side.
    if (!watched && app.mapView === 'control') {
      for (const war of mapWars) {
        for (const side of ['attackers', 'defenders']) {
          for (const id of war[side]) {
            const d = app.shapes.get(id)?.getAttribute('d');
            if (d) app.warLayer.append(svg('path', { d, class: 'war-tint', 'data-side': side, 'pointer-events': 'none' }));
          }
        }
      }
    }
    // A glow picks out the player's own country and the selected one.
    for (const [id, kind] of [[app.state.nationId, 'mine'], [app.selected, 'selected']]) {
      const d = !watched && (app.edges.get(id) ?? app.shapes.get(id)?.getAttribute('d'));
      if (d) app.glowLayer.append(svg('path', { d, class: `map-glow ${kind}` }));
    }
    app.mapGroup.classList.toggle('has-selection', Boolean(!watched && app.selected && app.shapes.has(app.selected)));
    const focused = app.forceLayer.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    app.forceLayer.replaceChildren();
    const formations = watched && Object.fromEntries(['attackers', 'defenders']
      .map(side => [side, watchFormations(watched.unitMarkers, watched[side])]));
    if (watched) renderWatchCoalitions(watched, formations);
    for (const war of mapWars) {
      if (watched && war !== watched) continue;
      const front = fronts.get(war.id) ?? null;
      const anchor = warAnchor(war, front);
      if (!anchor) continue;
      if (!watched) {
        paintFleets(war, anchor);
        paintWarMarker(war, anchor);
        continue;
      }
      const battle = war.engagement ?? war.battles?.[0];
      app.watchView.target = battle?.coordinates ? app.projection(battle.coordinates) : anchor;
      paintWatchFleets(war, anchor, formations, front);
      paintWatchSprites(war, anchor, formations, front);
    }
    updateForceTransforms();
    paintStoryPins(watched);
    drawSky();
    paintWatchOverlay(watched);
    paintCountryLabels();
    if (focused) warMarkerNode(focused)?.focus({ preventScroll: true });
    renderForceDetail();
    playWatchEvent();
    paintLegend(watched, mapWars);
    const legendNote = byId('belief-layer-note');
    if (legendNote) {
      legendNote.hidden = !beliefsLayer;
      const covered = app.mapView === 'civic' && [...app.nations.values()].filter(nation => civicReading(nation)).length;
      legendNote.textContent = app.mapView === 'religion' ? app.state.world?.newFaith ? `The new faith is ${app.state.world.newFaith}.` : ''
        : covered ? `Share who ${app.civicQuestion.response}. Results for ${covered} of ${app.nations.size} regions.`
          : 'No comparable survey results for this question and starting year.';
    }
  }

  function paintLegend(watched, mapWars) {
    const swatch = (color, label) => `<span><i class="swatch" style="--color:${color}" aria-hidden="true"></i>${html(label)}</span>`;
    if (watched) {
      byId('legend').innerHTML = swatch(forceColors.attackers, coalitionName(watched, 'attackers')) + swatch(forceColors.defenders, coalitionName(watched, 'defenders'))
        + '<span><i class="swatch watch-contested-swatch" aria-hidden="true"></i>Contested sector</span>'
        + (isParticipant(watched) ? '<span>Unit bars show confirmed remaining strength</span>' : '');
      return;
    }
    const activeKey = app.legendFilter?.view === app.mapView ? app.legendFilter.key : null;
    const chip = (key, label) => `<button type="button" class="legend-chip" data-cmd="legend-filter" data-id="${html(key)}" aria-pressed="${activeKey === key}"><i class="swatch" style="--color:${colors[key]}" aria-hidden="true"></i>${html(label)}</button>`;
    let markup = legends[app.mapView].map(([key, label]) => chip(key, label)).join('');
    if (mapWars.length) {
      if (app.mapView === 'control') markup += swatch(forceColors.attackers, 'War declarer’s side') + swatch(forceColors.defenders, 'Defending side');
      markup += '<span><i class="swatch battle-swatch" aria-hidden="true"></i>Contested sector</span>';
    }
    byId('legend').innerHTML = markup;
  }

  function buildMinimap() {
    const mini = byId('minimap-svg');
    if (!mini || !app.projection) return;
    const [width, height] = app.mapSize;
    mini.setAttribute('viewBox', `0 0 ${width} ${height}`);
    mini.replaceChildren();
    const land = svg('g', { class: 'minimap-land' });
    for (const shape of app.shapes.values()) {
      const d = shape.getAttribute('d');
      if (d) land.append(svg('path', { d }));
    }
    const viewport = svg('rect', { class: 'minimap-viewport', x: 0, y: 0, width, height });
    mini.append(land, viewport);
    app.minimapViewport = viewport;
  }

  function updateMinimap() {
    const box = byId('map-minimap');
    if (!box || !app.minimapViewport) return;
    const landingVisible = !byId('landing')?.hidden;
    const show = app.transform.k > 1.35 && !app.watchView && !landingVisible && !matchMedia('(max-width: 760px)').matches;
    box.hidden = !show;
    if (!show) return;
    const [width, height] = app.mapSize;
    const { x, y, k } = app.transform;
    app.minimapViewport.setAttribute('x', (-x / k).toFixed(1));
    app.minimapViewport.setAttribute('y', (-y / k).toFixed(1));
    app.minimapViewport.setAttribute('width', (width / k).toFixed(1));
    app.minimapViewport.setAttribute('height', (height / k).toFixed(1));
  }

  function panBy(dx, dy) {
    if (!app.mapGroup) return;
    app.viewTouched = true;
    app.transform.x += dx;
    app.transform.y += dy;
    applyTransform();
  }

  watchController = createWatchController({ applyTransform, paintMap, closeForceDetail, onWatchChange });

  // The whole inhabited world, or on a phone a closer view that fills the stage around your nation.
  function homeView() {
    const [width, height] = app.mapSize;
    const [, north] = app.projection([0, VIEW_NORTH]);
    const [, south] = app.projection([0, VIEW_SOUTH]);
    if (!matchMedia('(max-width: 760px)').matches) {
      // Fill the stage a little more, giving up empty Pacific in the west so that New Zealand stays in view.
      const k = clamp(height / (south - north), 1, 1.07);
      return { k, x: width * (1 - k), y: clamp(height / 2 - (north + south) / 2 * k, height * (1 - k), 0) };
    }
    const k = clamp(height / (south - north), 1, 6);
    const focus = countryShape(app.state.nationId)?.label ?? app.projection([10, 22]);
    return {
      k, x: clamp(width / 2 - focus[0] * k, width * (1 - k), 0),
      y: clamp(height / 2 - (north + south) / 2 * k, height * (1 - k), 0),
    };
  }

  function buildMap() {
    const canvas = byId('map');
    app.mapWater = null;
    app.waterRoutes.clear();
    clearGeometry();
    const [width, height] = app.mapSize;
    canvas.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const band = { type: 'MultiPoint', coordinates: Array.from({ length: 37 }, (_, i) => i * 10 - 180)
      .flatMap(longitude => [[longitude, VIEW_NORTH], [longitude, VIEW_SOUTH]]) };
    app.projection = geoNaturalEarth1().fitExtent([[6, 6], [width - 6, height - 6]], band);
    const path = geoPath(app.projection).digits(1);
    canvas.replaceChildren();
    const defs = svg('defs');
    const stripes = svg('pattern', { id: 'battle-stripes', width: '6', height: '6', patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
    stripes.append(svg('rect', { width: '6', height: '6', fill: color.war, 'fill-opacity': '.16' }));
    stripes.append(svg('path', { d: 'M 0 0 V 6', stroke: color.war, 'stroke-opacity': '.7', 'stroke-width': '1' }));
    const watchStripes = svg('pattern', { id: 'watch-stripes', width: '9', height: '9', patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
    watchStripes.append(svg('rect', { width: '9', height: '9', fill: color.war, 'fill-opacity': '.06' }));
    watchStripes.append(svg('path', { d: 'M 0 0 V 9', stroke: color.war, 'stroke-opacity': '.3', 'stroke-width': '1' }));
    defs.append(stripes, watchStripes);
    app.mapDefs = defs;
    canvas.append(defs);
    app.mapGroup = svg('g');
    const territoryLayer = svg('g');
    const subdivisionLayer = svg('g', { class: 'subdivision-borders', 'aria-hidden': 'true' });
    app.warLayer = svg('g', { 'aria-hidden': 'true' });
    app.shapes = new Map();
    app.edges = new Map();
    for (const [id, feature] of app.features) {
      const playable = feature.properties.playable;
      const { fill, edge } = drawnLand(id, path);
      const shape = svg('path', { d: fill, class: `territory${playable ? '' : ' background'}${edge ? ' pieced' : ''}`, 'data-country': playable ? id : '' });
      if (edge) {
        app.edges.set(id, edge);
        subdivisionLayer.append(svg('path', { d: edge, class: 'land-edge', 'pointer-events': 'none' }));
      }
      if (playable) shape.setAttribute('aria-label', feature.properties.historicalName);
      territoryLayer.append(shape);
      app.shapes.set(id, shape);
      const subKey = app.base.geometry.get(id)?.subdivisions;
      // The lines an empire will break along are not shown before it does.
      const subFeatures = subKey === 'us-states' ? app.subdivisions.get(subKey) : null;
      if (subFeatures?.length) {
        for (const sub of subFeatures) {
          subdivisionLayer.append(svg('path', {
            d: path(sub), class: 'subdivision-border', 'pointer-events': 'none',
            'data-subdivision': sub.properties?.name ?? '',
          }));
        }
      }
    }
    app.glowLayer = svg('g', { 'aria-hidden': 'true' });
    app.nameLayer = svg('g', { 'aria-hidden': 'true', class: 'country-names' });
    app.battlePin = svg('g', { 'aria-hidden': 'true', class: 'battle-pin' });
    app.forceLayer = svg('g', { class: 'force-layer' });
    app.pinLayer = svg('g', { class: 'story-pins' });
    app.watchLayer = svg('g', { class: 'watch-overlay', 'aria-hidden': 'true' });
    app.watchLabels = svg('g', { class: 'watch-overlay', 'aria-hidden': 'true' });
    app.mapGroup.append(territoryLayer, subdivisionLayer, app.warLayer, app.glowLayer, app.nameLayer, app.watchLayer, app.pinLayer, app.forceLayer, app.watchLabels, app.battlePin);
    canvas.append(app.mapGroup);
    buildMinimap();
    placeLights();
    if (!app.viewTouched && !app.watchView) app.transform = homeView();
    applyTransform();
    paintMap();
  }

  async function syncMap() {
    const current = app.state.world;
    const next = current?.map?.file || 'world-modern-expanded.geojson';
    byId('map-reference').textContent = current ? `World began in ${current.startYear}.` : '';
    byId('map-reference').title = mapReference(current);
    if (app.mapFile === next && app.base) {
      if (applyLands()) {
        app.selected = landlord(app.selected);
        buildMap();
      } else paintMap();
      return;
    }
    if (!/^[a-zA-Z0-9.-]+$/.test(next)) return;
    const ticket = ++app.mapTicket;
    byId('map-status').hidden = false;
    byId('map-status').textContent = 'Lighting the map…';
    try {
      const load = async url => {
        const response = await fetch(url);
        if (!response.ok) throw new Error('The map could not be loaded.');
        return response.json();
      };
      const file = next.replace('.geojson', '.json');
      const [topology, geometry] = await Promise.all(['topo', 'geometry'].map(folder => load(`/data/${folder}/${file}?v=${DATA_VERSION}`)));
      const data = topoFeatures(topology, topology.objects.countries);
      const subKeys = [...new Set(Object.values(geometry).map(g => g?.subdivisions).filter(Boolean))];
      for (const key of subKeys) {
        if (!app.subdivisions.has(key)) {
          const subTopo = await load(`/data/topo/${key}.json?v=${DATA_VERSION}`);
          const objKey = Object.keys(subTopo.objects)[0];
          app.subdivisions.set(key, topoFeatures(subTopo, subTopo.objects[objKey]).features);
        }
      }
      if (ticket !== app.mapTicket) return;
      app.mapFile = next;
      app.base = { geometry: new Map(Object.entries(geometry)), features: new Map(data.features.map(prepareFeature).map(feature => [feature.properties.id, feature])) };
      app.landKey = null;
      applyLands();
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
    app.viewTouched = false;
    app.transform = app.projection ? homeView() : { x: 0, y: 0, k: 1 };
    applyTransform();
  }

  function focusBattle(warId, number) {
    const wasWatching = Boolean(app.watchView);
    watchController.closeBattleWatch(false);
    const war = app.state.world?.wars.find(item => item.id === warId);
    const battle = [war?.engagement, ...(war?.battles ?? [])].find(item => item?.number === number);
    if (!battle?.coordinates || !app.projection) return;
    app.focusedBattle = battle;
    app.viewTouched = true;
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
    app.viewTouched = true;
    app.transform = { x: x - (x - app.transform.x) * ratio, y: y - (y - app.transform.y) * ratio, k: target };
    applyTransform();
  }

  // Frames a country's main landmass, leaving some of its neighbourhood in view.
  function frameCountry(country) {
    const id = landlord(country);
    const bounds = countryShape(id)?.mainBounds;
    if (!bounds) return;
    const [width, height] = app.mapSize;
    const [left, top, right, bottom] = bounds;
    const k = clamp(Math.min(width * .45 / (right - left), height * .55 / (bottom - top)), 1, 14);
    app.viewTouched = true;
    app.transform = { k, x: width / 2 - (left + right) / 2 * k, y: height / 2 - (top + bottom) / 2 * k };
    applyTransform();
  }

  function selectCountry(country, center = false) {
    const id = landlord(country);
    if (!app.features.has(id) && !app.nations.has(id)) return;
    app.selected = id;
    // While a battle is on screen the desk keeps showing it.
    if (app.activeTab !== 'foreign' && !app.watchView) app.activeTab = 'brief';
    pulseAt(id);
    if (center && app.projection && !app.watchView) frameCountry(id);
    renderDesk(true);
    paintMap();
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
    if (battle?.front) {
      const { k, x, y } = app.transform;
      const frame = byId('map').getBoundingClientRect();
      const point = [(event.clientX - frame.left - x) / k, (event.clientY - frame.top - y) / k];
      if (sectorAt(id, point) === battle.front.sector) {
        const nameOf = countryId => app.nations.get(countryId)?.name || countryId;
        const { war } = battle;
        const advantage = war.advantage === 'attackers' || war.advantage === 'defenders'
          ? coalitionName(war, war.advantage)
          : war.advantage === 'even' ? 'Even' : 'Awaiting report';
        const members = key => `<dt>${html(coalitionName(war, key))}</dt><dd>${html(war[key].map(nameOf).join(', '))}</dd>`;
        information = `<dl class="battle-tooltip">${members('attackers')}${members('defenders')}<dt>Controls this sector</dt><dd>${html(nameOf(battle.heldBy))}</dd><dt>Battle advantage</dt><dd>${html(advantage)}${war.status === 'paused' ? ' · combat paused' : ''}</dd></dl>`;
      }
    }
    const condition = conditionNow(country);
    const state = condition && app.mapView === 'pulse' ? `<span class="tip-condition" style="--tint:${conditionTint(condition)}">${icon(condition)}${CONDITIONS[condition]}</span>` : '';
    tip.innerHTML = `<strong>${html(name)}</strong>${state}${name === startingName ? '' : `<span class="subtle">Once ${html(startingName)}</span>`}${information}`;
    tip.hidden = false;
    tip.style.left = `${clamp(event.clientX - rect.left + 12, 4, Math.max(4, rect.width - tip.offsetWidth - 4))}px`;
    tip.style.top = `${clamp(event.clientY - rect.top + 14, 4, Math.max(4, rect.height - tip.offsetHeight - 4))}px`;
  }

  return {
    applyTransform, paintMap, buildMap, syncMap, resetView, focusBattle, zoomAt, panBy, updateMinimap,
    selectCountry, frameCountry, showTooltip, openBattleWatch: watchController.openBattleWatch,
    closeBattleWatch: watchController.closeBattleWatch, frameWatch: watchController.frameWatch,
  };
}
