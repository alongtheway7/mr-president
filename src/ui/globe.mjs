// The largest moments: the map falls away, a globe turns to where it happened, and the news is told in one line.
import { geoArea, geoOrthographic, geoPath } from 'd3-geo';
import { icon } from './icons.mjs';
import { lowEffects } from './sky.mjs';
import { app, byId, html } from './store.mjs';
import { dayOf } from './world-view.mjs';
import { color } from './tokens.mjs';

const TURN = 2600;
let land = null;
let frame = 0;
let waiting = [];

// The atlas is far finer than a small globe needs.
function thin(feature) {
  const { type, coordinates } = feature.geometry;
  const polygons = (type === 'Polygon' ? [coordinates] : coordinates).flatMap(([ring]) => {
    const kept = ring.filter((point, index) => !index || index === ring.length - 1);
    const line = [kept[0]];
    for (const point of ring) if (Math.hypot(point[0] - line.at(-1)[0], point[1] - line.at(-1)[1]) > .7) line.push(point);
    if (line.length < 4) return [];
    line.push(line[0]);
    const shape = { type: 'Polygon', coordinates: [line] };
    // A thinned ring must still enclose the smaller side.
    if (geoArea(shape) > 2 * Math.PI) line.reverse();
    return [[line]];
  });
  return { type: 'MultiPolygon', coordinates: polygons };
}

function landShapes() {
  if (land?.key !== app.landKey) land = { key: app.landKey, shapes: new Map([...app.features].map(([id, feature]) => [id, thin(feature)])) };
  return land.shapes;
}

function turn(canvas, ids) {
  const page = document.documentElement;
  const size = Math.round(Math.min(canvas.closest('.long') ? 190 : 520, page.clientWidth - 48, page.clientHeight * .5));
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = canvas.height = Math.round(size * ratio);
  canvas.style.width = canvas.style.height = `${size}px`;
  const paint = canvas.getContext('2d');
  const projection = geoOrthographic().translate([size / 2, size / 2]).scale(size / 2 - 3).clipAngle(90).precision(1);
  const path = geoPath(projection, paint);
  const shapes = landShapes();
  const lit = new Set(ids);
  const target = app.geometry.get(ids.find(id => app.geometry.has(id)))?.label ?? [15, 18];
  const from = [-target[0] - 150, -8];
  const to = [-target[0], -Math.max(-50, Math.min(50, target[1])) * .8];
  const began = performance.now();
  const still = lowEffects();
  cancelAnimationFrame(frame);
  function draw(now) {
    if (!canvas.isConnected) return;
    const time = still ? 1 : Math.min(1, (now - began) / TURN);
    const ease = 1 - (1 - time) ** 3;
    const drift = still ? 0 : Math.max(0, now - began - TURN) / 900;
    projection.rotate([from[0] + (to[0] - from[0]) * ease - drift, from[1] + (to[1] - from[1]) * ease]);
    paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    paint.clearRect(0, 0, size, size);
    const sea = paint.createRadialGradient(size * .36, size * .3, 0, size / 2, size / 2, size / 2);
    sea.addColorStop(0, color.raise);
    sea.addColorStop(1, color.void);
    paint.fillStyle = sea;
    paint.beginPath();
    path({ type: 'Sphere' });
    paint.fill();
    paint.beginPath();
    for (const [id, shape] of shapes) if (!lit.has(id)) path(shape);
    paint.fillStyle = color.edge;
    paint.fill();
    if (lit.size) {
      paint.beginPath();
      for (const id of lit) if (shapes.has(id)) path(shapes.get(id));
      paint.fillStyle = color.light;
      paint.globalAlpha = .35 + .65 * ease;
      paint.fill();
      paint.globalAlpha = 1;
    }
    paint.strokeStyle = color.edge;
    paint.lineWidth = 1;
    paint.beginPath();
    path({ type: 'Sphere' });
    paint.stroke();
    if (!still) frame = requestAnimationFrame(draw);
  }
  draw(began);
}

// `more` is extra markup under the news, such as what an age amounted to.
export function showMoment(event, more = '') {
  const root = byId('moment');
  if (document.hidden || !root.hidden || !byId('rise').hidden || app.watchView || !app.features.size) {
    if (!waiting.some(([held]) => held.id === event.id)) waiting = [...waiting, [event, more]].slice(-3);
    return;
  }
  root.innerHTML = `<div class="moment${more ? ' long' : ''}" role="dialog" aria-modal="true" aria-labelledby="moment-title"><canvas width="1" height="1" aria-hidden="true"></canvas>
    <p class="quiet-text">${html(dayOf(event.at))}</p><h2 id="moment-title">${html(event.message)}</h2>${event.why ? `<p>${html(event.why)}</p>` : ''}${more}
    <button type="button" class="button primary" data-cmd="moment-close">${icon('next')}Go on</button></div>`;
  root.hidden = false;
  turn(root.querySelector('canvas'), event.nations ?? []);
  root.querySelector('button').focus({ preventScroll: true });
}

export function closeMoment() {
  const root = byId('moment');
  root.hidden = true;
  root.replaceChildren();
  cancelAnimationFrame(frame);
  nextMoment();
}
export function nextMoment() {
  if (!waiting.length || document.hidden || !byId('moment').hidden) return;
  const [next] = waiting;
  waiting = waiting.slice(1);
  showMoment(...next);
}
export const forgetMoments = () => { waiting = []; };
