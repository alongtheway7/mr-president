// Build-time map geometry for each country: which landmasses make up its home territory, four
// sectors that divide that territory, where its name goes, and a map colour no neighbour shares.
import { geoArea, geoDistance, geoNaturalEarth1 } from 'd3-geo';

export const SECTORS = 4;
export const TONES = 8;
// Landmasses closer than this (about 900 km) to the home territory belong to it.
const HOME_REACH = 900 / 6371;
const SAMPLES = 480;
const OUTLINE_POINTS = 28;
// Detail kept in a coastline for sampling and label placement.
const RING_POINTS = 320;

const projection = geoNaturalEarth1();
const round = (value, digits = 3) => Number(value.toFixed(digits));
const polygonsOf = geometry => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;

// The atlas files do not agree on ring direction, so take the smaller of the two possible areas.
function ringArea(ring) {
  const area = geoArea({ type: 'Polygon', coordinates: [ring] });
  return Math.min(area, 4 * Math.PI - area);
}

function spread(items, count) {
  if (items.length <= count) return items;
  return Array.from({ length: count }, (_, i) => items[Math.floor(i * items.length / count)]);
}

function meanLongitude(ring) {
  let x = 0;
  let y = 0;
  for (const [longitude] of ring) {
    x += Math.cos(longitude * Math.PI / 180);
    y += Math.sin(longitude * Math.PI / 180);
  }
  return Math.atan2(y, x) * 180 / Math.PI;
}

// Single linkage outwards from the largest landmass. Pieces across the date line are left out:
// they draw at the far edge of the map, where they cannot share a sector with the rest.
export function homePolygons(polygons) {
  const parts = polygons.map((polygon, index) => ({
    index, area: ringArea(polygon[0]), longitude: meanLongitude(polygon[0]),
    // A few representative vertices are enough to measure gaps between landmasses.
    points: spread(polygon[0], 40),
  })).sort((a, b) => b.area - a.area);
  const main = parts[0];
  const home = [main];
  let waiting = parts.slice(1).filter(part => Math.abs(part.longitude - main.longitude) <= 180);
  for (let i = 0; i < home.length && waiting.length; i++) {
    waiting = waiting.filter(part => {
      const near = part.points.some(a => home[i].points.some(b => geoDistance(a, b) <= HOME_REACH));
      if (near) home.push(part);
      return !near;
    });
  }
  return home.map(part => part.index);
}

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
export const inPolygon = (point, rings) => inRing(point, rings[0]) && !rings.slice(1).some(hole => inRing(point, hole));

function boundsOf(ring) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const [x, y] of ring) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return [left, top, right, bottom];
}

function planarArea(ring) {
  let total = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) total += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return Math.abs(total / 2);
}

// Evenly spaced points over the home territory. Small islands carry weight only for their size.
function samplePoints(polygons) {
  const total = polygons.reduce((sum, rings) => sum + planarArea(rings[0]), 0);
  let step = Math.sqrt(total / SAMPLES) || 0.01;
  for (;;) {
    const points = [];
    for (const rings of polygons) {
      const [left, top, right, bottom] = boundsOf(rings[0]);
      for (let y = top + step / 2; y < bottom; y += step) {
        for (let x = left + step / 2; x < right; x += step) if (inPolygon([x, y], rings)) points.push([x, y]);
      }
    }
    if (points.length >= SECTORS * 12) return points;
    if (step < 5e-3) {
      // Too small or too scattered for a grid: use a point on each landmass and around its coast.
      return [...points, ...polygons.flatMap(rings => [poleOfInaccessibility(rings), ...spread(rings[0], 12)])];
    }
    step /= 2;
  }
}

function edgeDistance([x, y], rings) {
  let closest = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      let [ax, ay] = ring[i];
      const dx = ring[j][0] - ax;
      const dy = ring[j][1] - ay;
      const length = dx * dx + dy * dy;
      if (length) {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length));
        ax += dx * t;
        ay += dy * t;
      }
      closest = Math.min(closest, (x - ax) ** 2 + (y - ay) ** 2);
    }
  }
  return (inPolygon([x, y], rings) ? 1 : -1) * Math.sqrt(closest);
}

// The point furthest from any border, which is where a label sits best.
export function poleOfInaccessibility(rings) {
  const [left, top, right, bottom] = boundsOf(rings[0]);
  let best = { point: rings[0][0], distance: -Infinity };
  let center = [(left + right) / 2, (top + bottom) / 2];
  let width = right - left;
  let height = bottom - top;
  // Search a coarse grid, then search again around the best cell.
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i <= 12; i++) {
      for (let j = 0; j <= 12; j++) {
        const point = [center[0] - width / 2 + width * i / 12, center[1] - height / 2 + height * j / 12];
        const distance = edgeDistance(point, rings);
        if (distance > best.distance) best = { point, distance };
      }
    }
    center = best.point;
    width /= 4;
    height /= 4;
  }
  return best.point;
}

const distance2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
const nearestIndex = (point, seeds) => seeds.reduce((best, seed, i) => distance2(point, seed) < distance2(point, seeds[best]) ? i : best, 0);
const average = points => points.reduce(([x, y], p) => [x + p[0] / points.length, y + p[1] / points.length], [0, 0]);

// Four compact regions of similar size, ordered from west to east.
function divide(points) {
  // Start spaced along the country's longest direction, then settle into compact regions.
  const [cx, cy] = average(points);
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const [x, y] of points) {
    xx += (x - cx) ** 2;
    yy += (y - cy) ** 2;
    xy += (x - cx) * (y - cy);
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const along = ([x, y]) => x * Math.cos(angle) + y * Math.sin(angle);
  const ordered = [...points].sort((a, b) => along(a) - along(b));
  let centers = Array.from({ length: SECTORS }, (_, i) => ordered[Math.floor((i + 0.5) * ordered.length / SECTORS)]);
  for (let pass = 0; pass < 32; pass++) {
    const groups = centers.map(() => []);
    for (const point of points) groups[nearestIndex(point, centers)].push(point);
    centers = groups.map((group, i) => group.length ? average(group) : centers[i]);
  }
  // A seed must be on land, and each must be distinct.
  const chosen = [];
  for (const center of centers) {
    const free = points.filter(p => !chosen.some(other => distance2(p, other) < 1e-8));
    chosen.push((free.length ? free : points).reduce((best, p) => distance2(p, center) < distance2(best, center) ? p : best));
  }
  return chosen.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

// Compass names, chosen together so that no two sectors of a country share one.
const DIRECTIONS = [['Eastern', 0], ['South-eastern', 45], ['Southern', 90], ['South-western', 135],
  ['Western', 180], ['North-western', 225], ['Northern', 270], ['North-eastern', 315], ['Central', null]];

export function sectorLabels(seeds, middle) {
  const reach = Math.max(...seeds.map(seed => Math.sqrt(distance2(seed, middle)))) || 1;
  const costs = seeds.map(([x, y]) => {
    const radius = Math.hypot(x - middle[0], y - middle[1]) / reach;
    // Screen coordinates grow southwards.
    const bearing = Math.atan2(y - middle[1], x - middle[0]) * 180 / Math.PI;
    return DIRECTIONS.map(([name, angle]) => angle === null ? radius * 2.4
      : Math.abs(((bearing - angle + 540) % 360) - 180) / 90 + (angle % 90 ? 0.12 : 0) + (radius < 0.25 ? 0.5 : 0));
  });
  let best = { total: Infinity, names: [] };
  const search = (index, used, total, names) => {
    if (total >= best.total) return;
    if (index === seeds.length) {
      best = { total, names };
      return;
    }
    DIRECTIONS.forEach(([name], i) => {
      if (!used.has(i)) search(index + 1, new Set(used).add(i), total + costs[index][i], [...names, `${name} sector`]);
    });
  };
  search(0, new Set(), 0, []);
  return best.names;
}

export function countryGeometry(geometry) {
  const polygons = polygonsOf(geometry);
  const home = homePolygons(polygons);
  const flat = home.map(index => polygons[index].map(ring => spread(ring, RING_POINTS).map(point => projection(point))));
  const points = samplePoints(flat);
  const seeds = divide(points);
  const lonLat = point => projection.invert(point).map(value => round(value));
  const outer = home.flatMap(index => polygons[index][0]);
  return {
    home,
    seeds: seeds.map(lonLat),
    names: sectorLabels(seeds, average(points)),
    label: lonLat(poleOfInaccessibility(flat[0])),
    // Share of the sphere covered by the largest landmass, used to rank labels.
    area: round(ringArea(polygons[home[0]][0]), 7),
    outline: spread(outer, OUTLINE_POINTS).map(point => point.map(value => round(value, 2))),
    flat, seedPoints: seeds,
  };
}

// 50 US states as fightable territories: one stable seed & name per state.
export function subdivisionGeometry(collection) {
  const lonLat = point => projection.invert(point).map(value => round(value));
  const states = collection.features.map(feature => {
    const polygons = polygonsOf(feature.geometry);
    const largest = polygons.reduce((best, poly) => ringArea(poly[0]) > ringArea(best[0]) ? poly : best, polygons[0]);
    const flatRings = largest.map(ring => spread(ring, RING_POINTS).map(point => projection(point)));
    const seedPoint = poleOfInaccessibility(flatRings);
    const boxes = polygons.map(rings => {
      const lons = rings[0].map(p => p[0]);
      const lats = rings[0].map(p => p[1]);
      return { rings, box: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] };
    });
    return {
      name: feature.properties.name,
      seed: lonLat(seedPoint),
      seedPoint,
      boxes,
    };
  });
  return {
    names: states.map(s => s.name),
    seeds: states.map(s => s.seed),
    seedPoints: states.map(s => s.seedPoint),
    states,
  };
}

// Greedy colouring of the border graph, most-connected countries first.
export function colourMap(neighbors) {
  const tones = new Map();
  const used = new Array(TONES).fill(0);
  const order = [...neighbors.keys()].sort((a, b) => neighbors.get(b).size - neighbors.get(a).size || a.localeCompare(b));
  for (const id of order) {
    const taken = new Set([...neighbors.get(id)].map(other => tones.get(other)));
    const free = used.map((count, tone) => [count, tone]).filter(([, tone]) => !taken.has(tone)).sort((a, b) => a[0] - b[0]);
    const tone = free.length ? free[0][1] : used.indexOf(Math.min(...used));
    tones.set(id, tone);
    used[tone]++;
  }
  return tones;
}
