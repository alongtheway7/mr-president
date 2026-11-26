/** Reproducible public map import. Run: node scripts/history.mjs */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'public/data');
const revision = '4b5039e50d8d2464b065bd76ad6086cd4597108d';
const base = `https://raw.githubusercontent.com/aourednik/historical-basemaps/${revision}`;
const naturalEarthRevision = 'v5.1.2';
const naturalEarthBase = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${naturalEarthRevision}/geojson`;
const modernFile = 'world-modern.geojson';
const expandedModernFile = 'world-modern-expanded.geojson';

async function get(url, json = true) {
  const response = await fetch(url, { headers: { 'user-agent': 'MrPresident-map-import/1.0' } });
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  return json ? response.json() : response.text();
}

function slug(name) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `region-${createHash('sha256').update(name).digest('hex').slice(0, 10)}`;
}

function rounded(coords) {
  if (typeof coords[0] === 'number') return coords.slice(0, 2).map(n => Math.round(n * 10000) / 10000);
  return coords.map(rounded);
}

// Use the largest landmass for the label/war-arrow anchor. Unwrap rings before
// finding their planar centroid so Pacific crossings do not place labels at 0°.
function centroid(polygons) {
  let largest = { area: -1, point: [0, 0] };
  for (const polygon of polygons) {
    const ring = polygon[0];
    if (!ring || ring.length < 4) continue;
    const unwrapped = [ring[0]];
    for (const pair of ring.slice(1)) {
      let lon = pair[0];
      const previous = unwrapped.at(-1)[0];
      while (lon - previous > 180) lon -= 360;
      while (lon - previous < -180) lon += 360;
      unwrapped.push([lon, pair[1]]);
    }
    let twiceArea = 0, x = 0, y = 0;
    for (let i = 0; i < unwrapped.length - 1; i++) {
      const [a, b] = unwrapped[i], [c, d] = unwrapped[i + 1];
      const cross = a * d - c * b;
      twiceArea += cross;
      x += (a + c) * cross;
      y += (b + d) * cross;
    }
    if (Math.abs(twiceArea) > largest.area && Math.abs(twiceArea) > 1e-8) {
      let lon = x / (3 * twiceArea);
      lon = ((lon + 180) % 360 + 360) % 360 - 180;
      largest = { area: Math.abs(twiceArea), point: [lon, y / (3 * twiceArea)] };
    }
  }
  return largest.point.map(n => Math.round(n * 10000) / 10000);
}

function normalize(source, year, modern = false) {
  const groups = new Map();
  const unnamed = [];
  for (const feature of source.features) {
    if (!feature.geometry || !['Polygon', 'MultiPolygon'].includes(feature.geometry.type)) continue;
    const p = feature.properties ?? {};
    const name = String(modern ? p.ADMIN ?? p.NAME_EN ?? p.NAME ?? '' : p.NAME ?? '').trim();
    const polygons = feature.geometry.type === 'Polygon' ? [rounded(feature.geometry.coordinates)] : rounded(feature.geometry.coordinates);
    if (!name || name === 'Antarctica') {
      unnamed.push(...polygons);
      continue;
    }
    let entry = groups.get(name);
    if (!entry) {
      entry = {
        name,
        sovereign: String(modern ? p.SOVEREIGNT ?? name : p.SUBJECTO ?? name).trim() || name,
        isoA3: modern && p.ISO_A3 !== '-99' ? p.ISO_A3 : null,
        borderPrecision: modern ? 2 : Number(p.BORDERPRECISION) || 1,
        polygons: []
      };
      groups.set(name, entry);
    }
    entry.polygons.push(...polygons);
  }
  const usedIds = new Set();
  const features = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)).map(entry => {
    let id = slug(entry.name);
    if (usedIds.has(id)) id += `-${createHash('sha256').update(entry.name).digest('hex').slice(0, 6)}`;
    usedIds.add(id);
    return {
      type: 'Feature', id,
      properties: {
        id, name: entry.name, historicalName: entry.name, sovereign: entry.sovereign,
        isoA3: entry.isoA3, centroid: centroid(entry.polygons), sourceYear: year,
        borderPrecision: entry.borderPrecision, playable: true
      },
      geometry: { type: 'MultiPolygon', coordinates: entry.polygons }
    };
  });
  if (unnamed.length) features.unshift({
    type: 'Feature', id: 'unmapped-land',
    properties: { id: 'unmapped-land', name: 'Unmapped land', historicalName: 'Unmapped land', playable: false, sourceYear: year, centroid: [0, -80] },
    geometry: { type: 'MultiPolygon', coordinates: unnamed }
  });
  return { type: 'FeatureCollection', metadata: { sourceYear: year, source: modern ? 'Natural Earth' : 'Historical Basemaps', revision: modern ? naturalEarthRevision : revision, license: modern ? 'Public domain' : 'GPL-3.0-only', referenceOnly: true }, features };
}

await mkdir(out, { recursive: true });
const indexFile = resolve(out, 'index.json');
const modernOnly = process.argv.includes('--modern-only');
const savedIndex = await readFile(indexFile, 'utf8').then(JSON.parse).catch(error => {
  if (error.code === 'ENOENT' && !modernOnly) return [];
  throw error;
});
const index = savedIndex.filter(entry => modernOnly
  ? ![modernFile, expandedModernFile].includes(entry.file)
  : Number.isInteger(entry.referenceYear));
if (!modernOnly) {
  const sourceIndex = await get(`${base}/index.json`);
  for (const item of sourceIndex.years.filter(item => item.year >= 1800)) {
    const data = normalize(await get(`${base}/geojson/${item.filename}`), item.year);
    const file = `world-${item.year}.geojson`;
    await writeFile(resolve(out, file), JSON.stringify(data));
    index.push({ year: item.year, file, source: 'Historical Basemaps', license: 'GPL-3.0-only', countries: data.features.filter(f => f.properties.playable).length });
    console.log(`${item.year}: ${index.at(-1).countries} named playable regions`);
  }
  await writeFile(resolve(out, 'historical-basemaps-LICENSE.txt'), await get(`${base}/LICENSE`, false));
}
index.sort((a, b) => a.year - b.year);
const [modernSource, detailedModernSource] = await Promise.all([
  get(`${naturalEarthBase}/ne_110m_admin_0_countries.geojson`),
  get(`${naturalEarthBase}/ne_50m_admin_0_countries.geojson`),
]);
const modern = normalize(modernSource, 2026, true);
// 2026 is a game reference slot, not a claim that Natural Earth was surveyed in
// 2026. The release and accuracy caveat are explicit in the index and docs.
modern.metadata.referenceLabel = 'Modern reference · Natural Earth 5.1.2';
const legacyNames = new Set(modern.features.filter(f => f.properties.playable).map(f => f.properties.name));
const expandedModern = normalize({
  features: detailedModernSource.features.filter(({ properties }) => legacyNames.has(properties.ADMIN) ||
    properties.TYPE === 'Sovereign country' || properties.ADMIN === 'Antarctica'),
}, 2026, true);
const expandedNames = new Set(expandedModern.features.filter(f => f.properties.playable).map(f => f.properties.name));
if ([...legacyNames].some(name => !expandedNames.has(name)) || expandedNames.size !== 205) {
  throw new Error('Unexpected Natural Earth country coverage in the expanded modern atlas.');
}
expandedModern.metadata.referenceLabel = 'Modern reference · Natural Earth 5.1.2 (1:50m)';
expandedModern.metadata.scale = '1:50m';
await writeFile(resolve(out, modernFile), JSON.stringify(modern));
await writeFile(resolve(out, expandedModernFile), JSON.stringify(expandedModern));
index.push(
  { year: 2026, file: modernFile, source: 'Natural Earth 5.1.2', license: 'Public domain', countries: legacyNames.size, label: modern.metadata.referenceLabel },
  { year: 2026, file: expandedModernFile, source: 'Natural Earth 5.1.2', license: 'Public domain', countries: expandedNames.size, label: expandedModern.metadata.referenceLabel },
);
await writeFile(indexFile, JSON.stringify(index, null, 2));
await writeFile(resolve(out, 'ATTRIBUTION.txt'), `Historical maps: André Ourednik and contributors, Historical Basemaps.
https://github.com/aourednik/historical-basemaps
Pinned revision: ${revision}
License: GNU GPL version 3 (see historical-basemaps-LICENSE.txt).
Changes: rounded coordinates, merged regions with identical names, normalized properties and label centroids.
The 1991 and 1992 supplements adapt the 1960 map to show independent Bangladesh, join East and West Germany, and show post-Soviet countries from the 1994 reference.
The 2012 supplement adapts the 2010 map with a South Sudan split based on the Natural Earth boundary.
The supplements retain the GPL-3.0 license.
Source and reproducible imports: scripts/history.mjs and scripts/build-atlas-supplement.py in the Mr. President source distribution.

1970 source and 1972 and 1977 supplements: Jeffrey Kropelnicki, Grace Johnson, Len Kne, and Mark Lindberg (2022). Historical National Boundaries. Data Repository for the University of Minnesota.
https://doi.org/10.13020/146x-1412
Licensed under Creative Commons Attribution 3.0 United States: https://creativecommons.org/licenses/by/3.0/us/
Changes: topology cleanup, geometry simplification, normalized properties, and the Bangladesh and Vietnam supplements.

Modern maps: Natural Earth, version ${naturalEarthRevision}.
https://www.naturalearthdata.com/about/terms-of-use/
Natural Earth vector and raster map data are in the public domain.
The 1:110m Admin 0 Countries reference remains available for saved worlds.
The 1:50m edition retains those playable regions and adds the smaller Natural Earth sovereign country records.
Coordinates and properties were normalized for gameplay.

Maps are generalized, sometimes approximate and disputed. A map snapshot is not an exact history for every year.
`);
console.log(`Imported ${index.length} reference maps.`);
