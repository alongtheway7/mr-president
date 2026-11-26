import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { geoContains, geoNaturalEarth1, geoPath } from 'd3-geo';

const root = new URL('../', import.meta.url);
const read = async file => JSON.parse(await readFile(new URL(file, root), 'utf8'));
const index = await read('public/data/index.json');
const project = geoNaturalEarth1();
const path = geoPath(project);
const places = (await read('scripts/battle-places.json')).map(([name, longitude, latitude, population]) => {
  const coordinates = [longitude, latitude];
  return { name, coordinates, population, point: project(coordinates) };
});

function selectSpread(list, limit, minDist) {
  const picked = [];
  for (const item of list) {
    if (picked.length >= limit) break;
    if (picked.every(other => Math.hypot(item.point[0] - other.point[0], item.point[1] - other.point[1]) >= minDist)) {
      picked.push(item);
    }
  }
  if (picked.length < limit) {
    for (const item of list) {
      if (picked.length >= limit) break;
      if (!picked.includes(item)) picked.push(item);
    }
  }
  return picked;
}

function battlePlaces(feature) {
  const [[left, top], [right, bottom]] = path.bounds(feature);
  if (!(right > left)) return null;
  const local = places.filter(({ point: [x, y], coordinates }) =>
    x >= left && x <= right && y >= top && y <= bottom && geoContains(feature, coordinates));
  if (!local.length) return null;
  const width = (right - left) / 4;
  const height = Math.max(1, bottom - top);
  const minDist = Math.min(width, height) * 0.16;
  return Array.from({ length: 4 }, (_, sector) => {
    const start = left + sector * width;
    const end = start + width;
    const within = local.filter(({ point: [x] }) => x >= start && (sector === 3 ? x <= end : x < end));
    const byDistance = place => Math.max(0, start - place.point[0], place.point[0] - end);
    const candidates = within.length ? within.sort((a, b) => b.population - a.population)
      : [...local].sort((a, b) => byDistance(a) - byDistance(b));
    const chosen = within.length ? selectSpread(candidates, 16, minDist) : candidates.slice(0, 1);
    return chosen.map(({ name, coordinates, population }) => [name, coordinates, !within.length, population || 0]);
  });
}
function borderNeighbors(features) {
  const edges = new Map();
  const neighbors = new Map();
  for (const { properties, geometry } of features) {
    if (!properties.playable) continue;
    const { id } = properties;
    neighbors.set(id, new Set());
    for (const polygon of geometry.coordinates) {
      for (const ring of polygon) {
        for (let i = 1; i < ring.length; i++) {
          const a = ring[i - 1].join(',');
          const b = ring[i].join(',');
          if (a === b) continue;
          const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
          const other = edges.get(edge);
          if (!other) edges.set(edge, id);
          else if (other !== id) {
            neighbors.get(id).add(other);
            neighbors.get(other).add(id);
          }
        }
      }
    }
  }
  return neighbors;
}
const catalogs = await Promise.all(index.map(async entry => {
  const collection = await read(`public/data/${entry.file}`);
  const neighbors = borderNeighbors(collection.features);
  const nations = collection.features.flatMap(({ properties: p }) => p.playable ? [{
    id: p.id, historicalName: p.historicalName, centroid: p.centroid,
    isoA3: p.isoA3, historicalAuthority: p.sovereign, neighbors: [...neighbors.get(p.id)],
  }] : []);
  if (!nations.length || new Set(nations.map(n => n.id)).size !== nations.length) {
    throw new Error(`Missing or duplicate regions in ${entry.file}`);
  }
  const placesByNation = Object.fromEntries(collection.features.flatMap(feature => {
    if (!feature.properties.playable) return [];
    const locations = battlePlaces(feature);
    return locations ? [[feature.properties.id, locations]] : [];
  }));
  return { ...entry, nations, placesByNation };
}));
await writeFile(new URL('src/map-catalog.generated.mjs', root), `export default ${JSON.stringify(catalogs)};\n`);
if (!process.argv.includes('--data-only')) {
  await build({ entryPoints: ['src/client.mjs'], outfile: 'public/app.js', bundle: true, format: 'esm', target: 'es2022', minify: true });
}
