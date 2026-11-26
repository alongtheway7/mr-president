import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { geoContains } from 'd3-geo';
import { makeWorld } from '../src/world.mjs';

const now = Date.UTC(2026, 0, 1);
const atlas = filename => JSON.parse(readFileSync(new URL(`../public/data/${filename}`, import.meta.url), 'utf8'));
const playable = features => features.filter(item => item.properties.playable);

test('the expanded modern atlas supports small states and keeps the existing country IDs', () => {
  const legacy = playable(atlas('world-modern.geojson').features);
  const expanded = playable(atlas('world-modern-expanded.geojson').features);
  const world = makeWorld(2026, now);
  assert.equal(world.map.file, 'world-modern-expanded.geojson');
  assert.equal(legacy.length, 176);
  assert.equal(expanded.length, 205);
  for (const { id } of legacy) assert.ok(world.nations[id], id);
  for (const id of ['andorra', 'barbados', 'malta', 'nauru', 'singapore', 'tuvalu', 'vatican']) {
    assert.ok(world.nations[id], id);
    const country = expanded.find(item => item.id === id);
    assert.ok(geoContains(country, country.properties.centroid), id);
  }
});

test('South Sudan is independent from the first January after secession', () => {
  const before = makeWorld(2011, now);
  const after = makeWorld(2012, now);
  const next = makeWorld(2019, now);
  assert.equal(before.map.file, 'world-2010.geojson');
  assert.equal(before.nations['south-sudan'], undefined);
  assert.equal(after.map.file, 'world-2012.geojson');
  assert.equal(after.map.referenceYear, 2010);
  assert.equal(next.map.file, after.map.file);
  assert.equal(after.nations['south-sudan'].isoA3, 'SSD');
  assert.ok(after.nations['south-sudan'].neighbors.includes('sudan'));
  assert.ok(after.nations.sudan.neighbors.includes('south-sudan'));
  const regions = atlas(after.map.file).features;
  const juba = [31.5825, 4.8517];
  assert.ok(geoContains(regions.find(item => item.id === 'south-sudan'), juba));
  assert.equal(geoContains(regions.find(item => item.id === 'sudan'), juba), false);
});

test('January starts respect German reunification and Soviet dissolution', () => {
  const divided = makeWorld(1990, now);
  assert.equal(divided.map.file, 'world-1977.geojson');
  assert.ok(divided.nations['east-germany']);
  assert.ok(divided.nations['west-germany']);

  const reunited = makeWorld(1991, now);
  assert.equal(reunited.map.file, 'world-1991.geojson');
  assert.ok(reunited.nations.ussr);
  assert.equal(reunited.nations['east-germany'], undefined);
  assert.equal(reunited.nations['west-germany'], undefined);
  assert.ok(reunited.nations.germany.neighbors.includes('poland'));
  const germany = atlas(reunited.map.file).features.find(item => item.id === 'germany');
  assert.ok(geoContains(germany, [13.405, 52.52]));
  assert.ok(geoContains(germany, [7.0982, 50.7374]));

  const postSoviet = makeWorld(1992, now);
  assert.equal(postSoviet.map.file, 'world-1992.geojson');
  assert.equal(postSoviet.nations.ussr, undefined);
  for (const id of ['armenia', 'azerbaijan', 'belarus', 'estonia', 'georgia', 'kazakhstan', 'kyrgyzstan',
    'latvia', 'lithuania', 'moldova', 'russia', 'tajikistan', 'turkmenistan', 'ukraine', 'uzbekistan']) {
    assert.ok(postSoviet.nations[id], id);
  }
  assert.ok(postSoviet.nations.ukraine.neighbors.includes('czechoslovakia'));
  assert.ok(postSoviet.nations.russia.neighbors.includes('ukraine'));
  assert.ok(postSoviet.nations.kazakhstan.neighbors.includes('china'));
  assert.ok(postSoviet.nations.armenia.neighbors.includes('turkey'));
});

test('Cold War starts reflect Bangladesh independence and formal Vietnamese reunification', () => {
  const before = makeWorld(1971, now);
  assert.equal(before.map.file, 'world-1970.geojson');
  assert.equal(before.nations.bangladesh, undefined);
  assert.ok(before.nations['north-vietnam'].neighbors.includes('south-vietnam'));
  assert.ok(before.nations['north-yemen'].neighbors.includes('south-yemen'));
  const dhaka = [90.4125, 23.8103];
  const pakistan = atlas(before.map.file).features.find(item => item.id === 'pakistan');
  assert.ok(geoContains(pakistan, dhaka));

  const independent = makeWorld(1972, now);
  assert.equal(independent.map.file, 'world-1972.geojson');
  assert.equal(independent.nations.bangladesh.isoA3, 'BGD');
  assert.ok(independent.nations.bangladesh.neighbors.includes('india'));
  assert.ok(independent.nations['south-vietnam']);
  const east = atlas(independent.map.file).features.find(item => item.id === 'bangladesh');
  assert.ok(geoContains(east, dhaka));

  const after = makeWorld(1977, now);
  assert.equal(after.map.file, 'world-1977.geojson');
  assert.equal(after.nations['north-vietnam'], undefined);
  assert.equal(after.nations['south-vietnam'], undefined);
  assert.ok(after.nations.vietnam.neighbors.includes('china'));
  assert.ok(after.nations.vietnam.neighbors.includes('cambodia'));
  for (const year of [1977, 1990, 1991, 1992]) {
    const world = makeWorld(year, now);
    assert.ok(world.nations.bangladesh.neighbors.includes('india'), String(year));
    assert.ok(world.nations.vietnam, String(year));
  }
});
