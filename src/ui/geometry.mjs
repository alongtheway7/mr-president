// Screen geometry for a country's home territory: its four sectors and the front inside one of them.
// Everything is in the atlas projection's coordinates, before pan and zoom.
import { app } from './store.mjs';

const SECTORS = 4;
let cache = new Map();

export function clearGeometry() {
  cache = new Map();
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// Keeps the part of each ring where dot(point, normal) <= limit.
export function clipRings(rings, normal, limit) {
  return rings.flatMap(ring => {
    const kept = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const da = dot(a, normal) - limit;
      const db = dot(b, normal) - limit;
      if (da <= 0) kept.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) kept.push(mix(a, b, da / (da - db)));
    }
    return kept.length > 2 ? [kept] : [];
  });
}

export const ringPath = rings => rings.map(ring => `M${ring.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join('L')}Z`).join('');

export function ringBounds(rings) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return left <= right ? [left, top, right, bottom] : null;
}

// Area-weighted middle of the rings.
function middle(rings, fallback) {
  let area = 0;
  let x = 0;
  let y = 0;
  for (const ring of rings) {
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const cross = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      a += cross;
      cx += (ring[j][0] + ring[i][0]) * cross;
      cy += (ring[j][1] + ring[i][1]) * cross;
    }
    if (!a) continue;
    const weight = Math.abs(a / 2);
    area += weight;
    x += cx / (3 * a) * weight;
    y += cy / (3 * a) * weight;
  }
  return area ? [x / area, y / area] : fallback;
}

export function countryShape(id) {
  if (cache.has(id)) return cache.get(id);
  const geo = app.geometry.get(id);
  const feature = app.features.get(id);
  if (!geo || !feature || !app.projection) return null;
  const { type, coordinates } = feature.geometry;
  const polygons = type === 'Polygon' ? [coordinates] : coordinates;
  const home = geo.home.map(index => polygons[index].map(ring => ring.map(point => app.projection(point))));
  const rings = home.flat();
  const seeds = geo.seeds.map(point => app.projection(point));
  const shape = { rings, seeds, mainBounds: ringBounds(home[0]), label: app.projection(geo.label), sectors: null };
  cache.set(id, shape);
  return shape;
}

// Each sector is the part of the home territory nearer its own seed than any other.
export function sectorShapes(id) {
  const shape = countryShape(id);
  if (!shape) return null;
  shape.sectors ??= shape.seeds.map((seed, index) => {
    let rings = shape.rings;
    shape.seeds.forEach((other, i) => {
      if (i === index) return;
      const normal = [other[0] - seed[0], other[1] - seed[1]];
      rings = clipRings(rings, normal, dot(normal, mix(seed, other, 0.5)));
    });
    return { rings, d: ringPath(rings), bounds: ringBounds(rings) ?? [...seed, ...seed], center: middle(rings, seed) };
  });
  return shape.sectors;
}

// Which sector a point on the country's home territory falls in, or -1 elsewhere.
export function sectorAt(id, [x, y]) {
  const shape = countryShape(id);
  if (!shape) return -1;
  let inside = false;
  for (const ring of shape.rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
  }
  if (!inside) return -1;
  const distance = seed => (seed[0] - x) ** 2 + (seed[1] - y) ** 2;
  return Array.from({ length: SECTORS }, (_, i) => i).reduce((best, i) => distance(shape.seeds[i]) < distance(shape.seeds[best]) ? i : best, 0);
}

// The front inside the contested sector. The advance comes from the last sector taken, or from the
// nearest part of the advancing country, and `fraction` of the sector lies behind the line.
export function frontGeometry({ region, order, count, advancer, fraction }) {
  const sectors = sectorShapes(region);
  if (!sectors) return null;
  const sector = order[Math.min(count, SECTORS - 1)];
  const target = sectors[sector];
  let from = count > 0 ? sectors[order[Math.min(count, SECTORS) - 1]].center : null;
  if (!from || count >= SECTORS) {
    const source = countryShape(advancer);
    const distance = p => (p[0] - target.center[0]) ** 2 + (p[1] - target.center[1]) ** 2;
    from = source ? [...source.seeds, source.label].reduce((near, p) => distance(p) < distance(near) ? p : near) : null;
  }
  let dir = from ? [target.center[0] - from[0], target.center[1] - from[1]] : [1, 0];
  const length = Math.hypot(...dir) || 1;
  dir = dir[0] || dir[1] ? [dir[0] / length, dir[1] / length] : [1, 0];
  const along = target.rings.flatMap(ring => ring.map(point => dot(point, dir)));
  const low = along.length ? Math.min(...along) : dot(target.center, dir);
  const high = along.length ? Math.max(...along) : low;
  // The line stays just inside the sector, so that it is always visible.
  const cut = low + Math.min(0.94, Math.max(0.06, fraction ?? 1)) * (high - low);
  const across = [-dir[1], dir[0]];
  const crossings = target.rings.flatMap(ring => ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const da = dot(a, dir) - cut;
    const db = dot(b, dir) - cut;
    return (da < 0) !== (db < 0) ? [mix(a, b, da / (da - db))] : [];
  })).sort((a, b) => dot(a, across) - dot(b, across));
  const segments = [];
  for (let i = 0; i + 1 < crossings.length; i += 2) segments.push([crossings[i], crossings[i + 1]]);
  const longest = segments.reduce((best, s) => !best || Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]) >
    Math.hypot(best[1][0] - best[0][0], best[1][1] - best[0][1]) ? s : best, null);
  return {
    region, sector, dir, cut, segments, bounds: target.bounds, rings: target.rings,
    point: longest ? mix(longest[0], longest[1], 0.5) : target.center,
    captured: clipRings(target.rings, dir, cut),
  };
}
