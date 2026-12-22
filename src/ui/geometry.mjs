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
  const { pieces, label } = app.geometry.get(id) ?? {};
  if (!pieces) return atlasShape(id);
  // Land made of parts of the original countries.
  const sectors = pieces.map(([base, sector]) => atlasSectors(base)?.[sector]).filter(Boolean);
  if (!sectors.length) return null;
  const rings = sectors.flatMap(sector => sector.rings);
  const shape = { rings, seeds: pieces.map(([base, sector]) => atlasShape(base).seeds[sector]), mainBounds: ringBounds(rings), label: app.projection(label), sectors };
  cache.set(id, shape);
  return shape;
}

// The country as the atlas first drew it.
function atlasShape(id) {
  const key = `atlas:${id}`;
  if (cache.has(key)) return cache.get(key);
  const geo = app.base?.geometry.get(id);
  const feature = app.base?.features.get(id);
  if (!geo || !feature || !app.projection) return null;
  const { type, coordinates } = feature.geometry;
  const polygons = type === 'Polygon' ? [coordinates] : coordinates;
  const home = geo.home.map(index => polygons[index].map(ring => ring.map(point => app.projection(point))));
  const rings = home.flat();
  const seeds = geo.seeds.map(point => app.projection(point));
  const shape = { rings, seeds, mainBounds: ringBounds(home[0]), label: app.projection(geo.label), sectors: null };
  cache.set(key, shape);
  return shape;
}

// Each sector is either a real subdivision polygon (e.g. 50 US states) or the Voronoi part of home territory
// nearer its own seed than any other.
export function sectorShapes(id) {
  return app.geometry.get(id)?.pieces ? countryShape(id)?.sectors ?? null : atlasSectors(id);
}

function atlasSectors(id) {
  const shape = atlasShape(id);
  if (!shape) return null;
  if (!shape.sectors) {
    const geo = app.base.geometry.get(id);
    const subFeatures = geo?.subdivisions ? app.subdivisions?.get(geo.subdivisions) : null;
    if (subFeatures?.length) {
      shape.sectors = subFeatures.map((feature, index) => {
        const { type, coordinates } = feature.geometry;
        const polygons = type === 'Polygon' ? [coordinates] : coordinates;
        const rings = polygons.flatMap(poly => poly.map(ring => ring.map(pt => app.projection(pt)).filter(Boolean)));
        const seed = shape.seeds[index] ?? middle(rings, [0, 0]);
        return {
          rings, d: ringPath(rings), bounds: ringBounds(rings) ?? [...seed, ...seed],
          center: middle(rings, seed), name: feature.properties?.name,
        };
      });
    } else {
      shape.sectors = shape.seeds.map((seed, index) => {
        let rings = shape.rings;
        shape.seeds.forEach((other, i) => {
          if (i === index) return;
          const normal = [other[0] - seed[0], other[1] - seed[1]];
          rings = clipRings(rings, normal, dot(normal, mix(seed, other, 0.5)));
        });
        return { rings, d: ringPath(rings), bounds: ringBounds(rings) ?? [...seed, ...seed], center: middle(rings, seed) };
      });
    }
  }
  return shape.sectors;
}

// A new border bends as rivers and hills would have it. The bend depends only on the place, so both sides agree on it.
function wander(a, b, one, two) {
  const apart = Math.sqrt(span(one, two)) || 1;
  const normal = [(two[0] - one[0]) / apart, (two[1] - one[1]) / apart];
  const reach = Math.min(2.4, apart * .07);
  const steps = Math.max(1, Math.min(60, Math.round(Math.sqrt(span(a, b)) / .9)));
  const bend = ([x, y]) => {
    const along = x * normal[1] - y * normal[0];
    return reach * (.5 * Math.sin(along * .55 + one[0]) + .32 * Math.sin(along * 1.27 + one[1]) + .18 * Math.sin(along * 2.9 + two[0]));
  };
  return Array.from({ length: steps + 1 }, (_, step) => { const point = mix(a, b, step / steps); const far = bend(point); return [point[0] + normal[0] * far, point[1] + normal[1] * far]; });
}

const span = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
// The ground and the outline of land made of parts. Lines between two parts that belong together are left out.
export function landOutline(id) {
  const { pieces } = app.geometry.get(id);
  const byBase = new Map();
  for (const [base, sector] of pieces) byBase.set(base, [...(byBase.get(base) ?? []), sector]);
  const rings = [];
  const edges = new Map();
  for (const [base, kept] of byBase) {
    const geo = app.base.geometry.get(base);
    const { seeds } = atlasShape(base);
    const whole = kept.length === seeds.length;
    const own = new Set(kept);
    const { type, coordinates } = app.base.features.get(base).geometry;
    const polygons = type === 'Polygon' ? [coordinates] : coordinates;
    const divided = new Set(geo.home);
    const states = Boolean(geo.subdivisions) && !whole;
    const nearest = point => seeds.reduce((best, seed, index) => span(seed, point) < span(seeds[best], point) ? index : best, 0);
    const islands = states ? [] : polygons.filter((polygon, index) => whole || (!divided.has(index) && own.has(nearest(app.projection(polygon[0][0]))))).flatMap(polygon => polygon.map(ring => ring.map(point => app.projection(point))));
    const parts = whole ? [] : kept.flatMap(sector => atlasSectors(base)[sector].rings);
    for (const [ring, cut] of [...islands.map(item => [item, false]), ...parts.map(item => [item, !states])]) {
      const drawn = [];
      rings.push(drawn);
      const lines = ring.flatMap((a, index) => {
        const b = ring[(index + 1) % ring.length];
        if (cut) {
          const middlePoint = mix(a, b, .5);
          const [first, second] = seeds.map((seed, number) => [Math.sqrt(span(seed, middlePoint)), number]).sort((one, two) => one[0] - two[0]);
          if (second && second[0] - first[0] < .01) {
            // A line of equal distance to two parts we hold is a line inside the country.
            if (own.has(first[1]) && own.has(second[1])) return [[a, b, true]];
            const points = wander(a, b, seeds[Math.min(first[1], second[1])], seeds[Math.max(first[1], second[1])]);
            return points.slice(1).map((point, step) => [points[step], point, false]);
          }
        }
        return [[a, b, false]];
      });
      lines.forEach(([a, b, inside]) => {
        drawn.push(a);
        if (inside) return;
        const ends = [a, b].map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`);
        if (ends[0] === ends[1]) return;
        const key = [...ends].sort().join(' ');
        // Two neighbours that joined share this line, so it is drawn twice and cancels out.
        if (edges.has(key)) edges.delete(key); else edges.set(key, `M${ends[0]}L${ends[1]}`);
      });
    }
  }
  return { fill: ringPath(rings), edge: [...edges.values()].join('') };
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
  return shape.seeds.reduce((best, _, i) => distance(shape.seeds[i]) < distance(shape.seeds[best]) ? i : best, 0);
}

function hashSeed(text) {
  let h = 2166136261;
  for (const ch of String(text ?? '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return (h >>> 0) / 0xffffffff;
}

// Turns a straight front-line chord into a smooth, organic military front curve that stays anchored
// at both border endpoints and bulges naturally in the middle.
function organicCurvePoints([a, b], dir, seed, maxAmp) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-3) return [a, b];
  const steps = Math.max(6, Math.min(18, Math.round(len / 4)));
  const amp = Math.min(maxAmp, len * 0.085);
  const p1 = seed * Math.PI * 2;
  const p2 = ((seed * 7.31) % 1) * Math.PI * 2;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const envelope = Math.sin(t * Math.PI);
    const wave = 0.65 * Math.sin(t * Math.PI * 3 + p1) + 0.35 * Math.sin(t * Math.PI * 5 + p2);
    const offset = envelope * wave * amp;
    pts.push([
      a[0] + (b[0] - a[0]) * t + dir[0] * offset,
      a[1] + (b[1] - a[1]) * t + dir[1] * offset,
    ]);
  }
  return pts;
}

function smoothPath(points) {
  if (points.length < 2) return '';
  let d = `M${points[0][0].toFixed(2)},${points[0][1].toFixed(2)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i][0] + points[i + 1][0]) / 2;
    const midY = (points[i][1] + points[i + 1][1]) / 2;
    d += `Q${points[i][0].toFixed(2)},${points[i][1].toFixed(2)} ${midX.toFixed(2)},${midY.toFixed(2)}`;
  }
  const last = points[points.length - 1];
  return `${d}L${last[0].toFixed(2)},${last[1].toFixed(2)}`;
}

// The front inside the contested sector. The advance comes from the last sector taken, or from the
// nearest part of the advancing country, and `fraction` of the sector lies behind the line.
export function frontGeometry({ region, order, count, advancer, fraction }) {
  const sectors = sectorShapes(region);
  if (!sectors?.length) return null;
  const total = sectors.length;
  const sector = order[Math.min(count, total - 1)];
  const target = sectors[sector];
  if (!target) return null;
  let from = count > 0 ? sectors[order[Math.min(count, total) - 1]]?.center : null;
  if (!from || count >= total) {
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
  const span = Math.max(1e-3, high - low);
  // The line stays just inside the sector, so that it is always visible.
  const cut = low + Math.min(0.94, Math.max(0.06, fraction ?? 1)) * span;
  const across = [-dir[1], dir[0]];
  const crossings = target.rings.flatMap(ring => ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const da = dot(a, dir) - cut;
    const db = dot(b, dir) - cut;
    return (da < 0) !== (db < 0) ? [mix(a, b, da / (da - db))] : [];
  })).sort((a, b) => dot(a, across) - dot(b, across));
  const segments = [];
  for (let i = 0; i + 1 < crossings.length; i += 2) segments.push([crossings[i], crossings[i + 1]]);
  const seed = hashSeed(`${region}|${sector}`);
  const maxAmp = span * 0.09;
  const curves = segments.map((seg, i) => organicCurvePoints(seg, dir, (seed + i * 0.17) % 1, maxAmp));
  const longestIndex = segments.reduce((bestIdx, s, i) => {
    if (bestIdx < 0) return i;
    const prev = segments[bestIdx];
    return Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]) > Math.hypot(prev[1][0] - prev[0][0], prev[1][1] - prev[0][1]) ? i : bestIdx;
  }, -1);
  const longestCurve = longestIndex >= 0 ? curves[longestIndex] : null;
  const midPoint = longestCurve ? longestCurve[Math.floor(longestCurve.length / 2)] : target.center;
  return {
    region, sector, dir, cut, segments, curves,
    frontPath: curves.map(smoothPath).join(''),
    bounds: target.bounds, rings: target.rings,
    point: midPoint,
    captured: clipRings(target.rings, dir, cut),
  };
}
