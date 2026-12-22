// The night over the map: city lights, the edge of daylight, and ripples where something has just happened.
// One canvas above the map. It draws only when something changes, and stops when the page is hidden.
import { app, byId, gameDate, worldNow } from './store.mjs';
import { conditionNow } from './replay.mjs';
import { color, time } from './tokens.mjs';

const GLOW = { thriving: 1, proud: 1, calm: .72, uneasy: .5, revolt: .55, plague: .4, war: .28, occupied: .3, collapsed: .1 };
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
let lights = [];
let sprites = new Map();
let pulses = [];
let frame = 0;
let known = null;

export const lowEffects = () => app.lowEffects || calmMotion.matches;

function sprite(tint) {
  if (sprites.has(tint)) return sprites.get(tint);
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const paint = canvas.getContext('2d');
  const gradient = paint.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, tint);
  gradient.addColorStop(.18, `${tint}cc`);
  gradient.addColorStop(.5, `${tint}2e`);
  gradient.addColorStop(1, `${tint}00`);
  paint.fillStyle = gradient;
  paint.fillRect(0, 0, size, size);
  sprites.set(tint, canvas);
  return canvas;
}

// Called when the map is built: every city's place on the flat map.
export function placeLights() {
  lights = [];
  for (const [id, geo] of app.geometry) {
    for (const [lon, lat, size] of geo.cities ?? []) {
      const point = app.projection?.([lon, lat]);
      if (point) lights.push([point[0], point[1], size, id]);
    }
  }
  drawSky();
}

function drawDaylight(paint, width, height) {
  const date = gameDate(worldNow());
  if (!date || lowEffects()) return;
  const { x, y, k } = app.transform;
  const [left] = app.projection([-179.9, 0]);
  const [right] = app.projection([179.9, 0]);
  const span = (right - left) * k;
  const noon = left * k + x + span * (1 - (date.getUTCHours() + date.getUTCMinutes() / 60) / 24);
  for (const centre of [noon - span, noon, noon + span]) {
    const day = paint.createLinearGradient(centre - span * .3, 0, centre + span * .3, 0);
    day.addColorStop(0, `${color.moon}00`);
    day.addColorStop(.5, `${color.moon}0d`);
    day.addColorStop(1, `${color.moon}00`);
    paint.fillStyle = day;
    paint.fillRect(centre - span * .3, Math.max(0, y), span * .6, height);
  }
}

export function drawSky() {
  const canvas = byId('sky');
  if (!canvas || !app.projection) return;
  const [width, height] = app.mapSize;
  const ratio = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const paint = canvas.getContext('2d');
  paint.setTransform(ratio, 0, 0, ratio, 0, 0);
  paint.clearRect(0, 0, width, height);
  if (app.watchView) return;
  drawDaylight(paint, width, height);
  const { x, y, k } = app.transform;
  const quiet = app.mapView === 'pulse' ? 1 : .35;
  const grow = Math.min(3.2, k ** .42) * Math.min(1.25, Math.max(.5, width / 1100));
  const glow = sprite(color.light);
  const strength = new Map();
  paint.fillStyle = color.light;
  for (const [mapX, mapY, size, id] of lights) {
    const px = mapX * k + x;
    const py = mapY * k + y;
    if (px < -9 || py < -9 || px > width + 9 || py > height + 9) continue;
    if (!strength.has(id)) {
      const nation = app.nations.get(id);
      strength.set(id, (GLOW[conditionNow(nation)] ?? .55) * (.55 + (nation?.life?.prosperity ?? 50) / 110) * quiet);
    }
    const alpha = strength.get(id);
    if (size > .28) {
      const radius = (2.2 + size * 5) * grow;
      paint.globalAlpha = Math.min(1, alpha);
      paint.drawImage(glow, px - radius, py - radius, radius * 2, radius * 2);
    } else {
      const radius = (.35 + size * 1.7) * grow;
      paint.globalAlpha = Math.min(1, alpha * (.35 + size * 1.9));
      if (radius < 1) paint.fillRect(px - radius, py - radius, radius * 2, radius * 2);
      else {
        paint.beginPath();
        paint.arc(px, py, radius, 0, Math.PI * 2);
        paint.fill();
      }
    }
  }
  paint.globalAlpha = 1;
  drawPulses(paint);
}

function drawPulses(paint) {
  const now = performance.now();
  pulses = pulses.filter(pulse => now - pulse.start < pulse.length);
  const { x, y, k } = app.transform;
  for (const pulse of pulses) {
    const age = Math.max(0, (now - pulse.start) / pulse.length);
    const [px, py] = [pulse.at[0] * k + x, pulse.at[1] * k + y];
    paint.strokeStyle = pulse.tint;
    paint.lineWidth = 1.5;
    if (pulse.beam) {
      const width = 5 + 42 * Math.sin(Math.min(1, age * 1.4) * Math.PI) ** 2;
      const light = paint.createLinearGradient(0, 0, 0, py);
      light.addColorStop(0, `${pulse.tint}00`);
      light.addColorStop(1, pulse.tint);
      paint.globalAlpha = .55 * Math.sin(Math.min(1, age * 1.4) * Math.PI);
      paint.fillStyle = light;
      paint.beginPath();
      paint.moveTo(px - width * .25, 0);
      paint.lineTo(px + width * .25, 0);
      paint.lineTo(px + width, py);
      paint.lineTo(px - width, py);
      paint.fill();
      paint.drawImage(sprite(pulse.tint), px - width * 2, py - width, width * 4, width * 2);
    }
    if (pulse.from) {
      // Something crossed a border: a light travels from one country to the other.
      const [fx, fy] = [pulse.from[0] * k + x, pulse.from[1] * k + y];
      const bend = Math.hypot(px - fx, py - fy) * .22;
      const [cx, cy] = [(fx + px) / 2, (fy + py) / 2 - bend];
      const reach = Math.min(1, age * 1.8);
      paint.globalAlpha = 1 - Math.max(0, age - .6) / .4;
      paint.beginPath();
      for (let step = 0; step <= 24 * reach; step += 1) {
        const t = step / 24;
        const point = [(1 - t) ** 2 * fx + 2 * (1 - t) * t * cx + t * t * px, (1 - t) ** 2 * fy + 2 * (1 - t) * t * cy + t * t * py];
        if (step) paint.lineTo(...point); else paint.moveTo(...point);
      }
      paint.stroke();
    }
    for (const delay of pulse.strong ? [0, .18, .36] : [0]) {
      const part = (age - delay) / (1 - delay);
      if (part <= 0) continue;
      paint.globalAlpha = (1 - part) * .9;
      paint.beginPath();
      paint.arc(px, py, 4 + part * (pulse.strong ? 54 : 24), 0, Math.PI * 2);
      paint.stroke();
    }
  }
  paint.globalAlpha = 1;
  if (pulses.length && !document.hidden) {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(drawSky);
  }
}

const centre = id => {
  const nation = app.geometry.get(id);
  const label = nation?.label;
  return label && app.projection ? app.projection(label) : null;
};

// Marks events that arrived since the last update. The first update only sets the starting point.
export function pulseNews(ticker, tintFor) {
  const newest = ticker?.[0]?.id ?? 0;
  const world = app.state.world?.id;
  if (known?.world !== world) {
    known = { world, id: newest };
    return [];
  }
  const fresh = (ticker ?? []).filter(event => event.id > known.id);
  known.id = Math.max(known.id, newest);
  if (!lowEffects() && !document.hidden) {
    fresh.forEach((event, index) => {
      const at = centre(event.nations[0]);
      if (!at) return;
      const strong = ['headline', 'epoch'].includes(event.level);
      const travels = event.nations.length === 2 && ['war', 'health', 'diplomacy'].includes(event.kind) && event.level !== 'murmur';
      pulses.push({ at, from: travels ? centre(event.nations[1]) : null, tint: tintFor(event.kind), strong,
        start: performance.now() + index * 180, length: strong ? time.headline * 1.5 : time.headline * .8 });
    });
    drawSky();
  }
  return fresh;
}

// A power falls on a country: a column of light, and a ring that spreads from where it lands.
export function castAt(ids) {
  const now = performance.now();
  ids.forEach((id, index) => {
    const at = centre(id);
    if (at) pulses.push({ at, from: null, tint: color.moon, strong: true, beam: !lowEffects(), start: now + index * 220, length: lowEffects() ? 900 : 2600 });
  });
  drawSky();
}

export function pulseAt(id, tint = color.moon) {
  const at = centre(id);
  if (!at || lowEffects()) return;
  pulses.push({ at, from: null, tint, strong: false, start: performance.now(), length: 1100 });
  drawSky();
}

// Daylight moves slowly, so a few times a minute is enough.
setInterval(() => { if (!document.hidden && !pulses.length && app.projection && !lowEffects()) drawSky(); }, 6000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) drawSky(); });
