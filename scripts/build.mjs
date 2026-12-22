import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { geoNaturalEarth1 } from 'd3-geo';
import { topology } from 'topojson-server';
import { tokensCss } from '../src/ui/tokens.mjs';
import { colourMap, countryGeometry, inPolygon, subdivisionGeometry } from './geometry.mjs';

const root = new URL('../', import.meta.url);
const read = async file => JSON.parse(await readFile(new URL(file, root), 'utf8'));
const index = await read('public/data/index.json');
// The historical timelines use the same maps, with their empires divided along the borders that followed. They have files of
// their own, so that ordinary worlds from the same years keep the sectors they began with. See build-successors.py.
const successors = await read('public/data/successors.json');
const TIMELINE_MAPS = { 1914: 'world-1914.geojson', 1938: 'world-1938.geojson', 1962: 'world-1960.geojson', 1991: 'world-1991.geojson' };
const timelines = Object.entries(TIMELINE_MAPS).map(([year, from]) => ({ ...index.find(entry => entry.file === from), year: Number(year), from, file: `history-${year}.geojson`, timeline: true, empires: successors[year] }));
const pieceKey = (year, id) => `parts-${year}-${id}`;

// The map files take a while to work out and depend only on these inputs, so they are kept until one changes.
const STAMP = new URL('node_modules/.cache/mr-president-atlas.json', root);
const inputs = ['public/data/index.json', 'public/data/us-states.geojson', 'scripts/battle-places.json', 'scripts/geometry.mjs', 'scripts/build.mjs', 'package-lock.json', 'public/data/successors.json',
  ...index.map(entry => `public/data/${entry.file}`)];
const inputHash = createHash('sha256');
for (const file of inputs) inputHash.update(file).update(await readFile(new URL(file, root)));
const inputKey = inputHash.digest('hex');
const outputs = ['src/map-catalog.generated.mjs', 'public/data/topo/us-states.json',
  ...timelines.flatMap(({ year, empires }) => Object.keys(empires).map(id => `public/data/topo/${pieceKey(year, id)}.json`)),
  ...[...index, ...timelines].flatMap(({ file }) => ['geometry', 'topo'].map(folder => `public/data/${folder}/${file.replace('.geojson', '.json')}`))];
const held = await readFile(STAMP, 'utf8').then(JSON.parse, () => null);
// Compares sizes as well, so that a half-written or edited file is made again.
const sizes = () => Promise.all(outputs.map(file => stat(new URL(file, root)).then(entry => entry.size, () => -1)));
const current = held?.key === inputKey && JSON.stringify(await sizes()) === JSON.stringify(held.sizes);
let { dataVersion } = held ?? {};
if (!current) {
  dataVersion = await buildAtlas();
  await mkdir(new URL('.', STAMP), { recursive: true });
  await writeFile(STAMP, JSON.stringify({ key: inputKey, dataVersion, sizes: await sizes() }));
}

async function buildAtlas() {
const usStatesCollection = await read('public/data/us-states.geojson');
const usStatesSubdivisions = subdivisionGeometry(usStatesCollection);
const project = geoNaturalEarth1();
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

// Battle locations for each sector of a country's home territory.
function battlePlaces(feature, geometry) {
  const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  // Each landmass with its bounding box, so that most places are ruled out at once.
  const home = geometry.home.map(index => {
    const lons = polygons[index][0].map(p => p[0]);
    const lats = polygons[index][0].map(p => p[1]);
    return { rings: polygons[index], box: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] };
  });
  const local = places.filter(({ coordinates: [lon, lat] }) => home.some(({ rings, box }) =>
    lon >= box[0] && lat >= box[1] && lon <= box[2] && lat <= box[3] && inPolygon([lon, lat], rings)));
  if (!local.length) return null;
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const seeds = geometry.seedPoints;
  const sectorOf = point => seeds.reduce((best, seed, i) => distance(point, seed) < distance(point, seeds[best]) ? i : best, 0);
  const xs = geometry.flat.flatMap(rings => rings[0].map(p => p[0]));
  const ys = geometry.flat.flatMap(rings => rings[0].map(p => p[1]));
  const minDist = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.06;
  return seeds.map((seed, sector) => {
    const within = local.filter(({ point }) => sectorOf(point) === sector);
    const chosen = within.length ? selectSpread(within.sort((a, b) => b.population - a.population), 16, minDist)
      : [local.reduce((best, place) => distance(place.point, seed) < distance(best.point, seed) ? place : best)];
    return chosen.map(({ name, coordinates, population }) => [name, coordinates, !within.length, population || 0]);
  });
}
// Battle locations for each state/subdivision of a subdivided country (e.g., 50 US states).
function subdivisionBattlePlaces(subdivisions) {
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  return subdivisions.states.map(state => {
    const within = places.filter(({ coordinates: [lon, lat] }) => state.boxes.some(({ rings, box }) =>
      lon >= box[0] && lat >= box[1] && lon <= box[2] && lat <= box[3] && inPolygon([lon, lat], rings)));
    if (within.length) {
      return selectSpread(within.sort((a, b) => b.population - a.population), 6, 4)
        .map(({ name, coordinates, population }) => [name, coordinates, false, population || 0]);
    }
    const nearest = places.reduce((best, place) => distance(place.point, state.seedPoint) < distance(best.point, state.seedPoint) ? place : best);
    return [[nearest.name, nearest.coordinates, true, nearest.population || 0]];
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
await mkdir(new URL('public/data/geometry/', root), { recursive: true });
await mkdir(new URL('public/data/topo/', root), { recursive: true });
// Identifies this build's map files, so a browser can keep them until they change.
const versions = [];
// Coordinates are quantised to about 400 m, finer than a screen pixel at the closest zoom.
const QUANTIZATION = 1e5;
const usStatesTopo = JSON.stringify(topology({ states: usStatesCollection }, QUANTIZATION));
await writeFile(new URL('public/data/topo/us-states.json', root), usStatesTopo);
versions.push(createHash('sha256').update(usStatesTopo).digest('hex'));
const usStatePlaces = subdivisionBattlePlaces(usStatesSubdivisions);
const isModernUs = (year, id) => year >= 1959 && ['united-states', 'united-states-of-america'].includes(id);
const catalogs = await Promise.all([...timelines, ...index].map(async ({ empires, from, ...entry }) => {
  const collection = await read(`public/data/${from ?? entry.file}`);
  const divided = {};
  for (const [id, parts] of Object.entries(empires ?? {})) {
    const pieces = { type: 'FeatureCollection', features: parts.map(({ name, geometry }) => ({ type: 'Feature', properties: { name }, geometry })) };
    const shape = subdivisionGeometry(pieces);
    divided[id] = { ...shape, places: subdivisionBattlePlaces(shape) };
    const topo = JSON.stringify(topology({ parts: pieces }, QUANTIZATION));
    await writeFile(new URL(`public/data/topo/${pieceKey(entry.year, id)}.json`, root), topo);
    versions.push(createHash('sha256').update(topo).digest('hex'));
  }
  const neighbors = borderNeighbors(collection.features);
  const nations = collection.features.flatMap(({ properties: p }) => p.playable ? [{
    id: p.id, historicalName: p.historicalName, centroid: p.centroid,
    isoA3: p.isoA3, historicalAuthority: p.sovereign, neighbors: [...neighbors.get(p.id)],
  }] : []);
  if (!nations.length || new Set(nations.map(n => n.id)).size !== nations.length) {
    throw new Error(`Missing or duplicate regions in ${entry.file}`);
  }
  const tones = colourMap(neighbors);
  const placesByNation = {};
  const geometry = {};
  const atlas = {};
  for (const feature of collection.features) {
    const { id, playable } = feature.properties;
    if (!playable) continue;
    const shape = countryGeometry(feature.geometry);
    const subdivided = isModernUs(entry.year, id);
    const empire = divided[id];
    const { seeds, names } = empire ?? (subdivided ? usStatesSubdivisions : shape);
    const locations = empire ? empire.places : subdivided ? usStatePlaces : battlePlaces(feature, shape);
    if (locations) placesByNation[id] = locations;
    const { home, label, area, outline } = shape;
    // The server orders fronts by distance; the browser draws sectors, labels and colours.
    geometry[id] = { seeds, names, outline };
    // City lights: longitude, latitude and brightness of the largest places.
    const cities = (locations ?? []).flat().filter(place => place[3] > 0).sort((a, b) => b[3] - a[3]).slice(0, 40)
      .map(([, [lon, lat],, people]) => [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100, Math.round(Math.min(1, Math.sqrt(people / 8e6)) * 100) / 100]);
    atlas[id] = { home, seeds, names, cities, label, area, outline, tone: tones.get(id), ...(empire ? { subdivisions: pieceKey(entry.year, id) } : subdivided ? { subdivisions: 'us-states' } : {}) };
  }
  const file = entry.file.replace('.geojson', '.json');
  const files = [['geometry', JSON.stringify(atlas)], ['topo', JSON.stringify(topology({ countries: collection }, QUANTIZATION))]];
  for (const [folder, content] of files) await writeFile(new URL(`public/data/${folder}/${file}`, root), content);
  versions.push(createHash('sha256').update(files.map(([, content]) => content).join('')).digest('hex'));
  return { ...entry, nations, placesByNation, geometry };
}));
await writeFile(new URL('src/map-catalog.generated.mjs', root), `export default ${JSON.stringify(catalogs)};\n`);
return createHash('sha256').update(versions.sort().join('')).digest('hex').slice(0, 12);
}

await writeFile(new URL('public/tokens.css', root), tokensCss());
if (!process.argv.includes('--data-only')) {
  await build({ entryPoints: ['src/client.mjs'], outfile: 'public/app.js', bundle: true, format: 'esm', target: 'es2022', minify: true,
    define: { __DATA_VERSION__: JSON.stringify(dataVersion) } });
}
