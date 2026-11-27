import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { berthRoute, waterGrid } from '../src/atlas-water.mjs';
import { battlePlace, frontOrder, sectorName } from '../src/battle-places.mjs';
import { sectorOrder } from '../src/sectors.mjs';
import { makeWorld, mutate, viewWorld, advanceWorld } from '../src/world.mjs';

const start = Date.UTC(2026, 0, 1);
const atlas = async file => JSON.parse(await readFile(new URL(`../public/data/geometry/${file}`, import.meta.url), 'utf8'));

test('sectors cover the home territory (and all 50 states for the modern US)', async () => {
  const geometry = await atlas('world-modern-expanded.json');
  const usa = geometry['united-states-of-america'];
  // All 50 US states, including Alaska and Hawaii, lie within US bounds.
  assert.equal(usa.seeds.length, 50);
  assert.equal(new Set(usa.names).size, 50);
  for (const [longitude, latitude] of usa.seeds) {
    assert.ok(longitude < -60 && longitude > -175 && latitude > 18, `${longitude}, ${latitude}`);
  }
  for (const [longitude, latitude] of geometry.france.seeds) {
    assert.ok(longitude > -6 && longitude < 10 && latitude > 41 && latitude < 52, `${longitude}, ${latitude}`);
  }
  for (const [id, country] of Object.entries(geometry)) {
    const expected = id === 'united-states-of-america' ? 50 : 4;
    assert.equal(country.seeds.length, expected);
    assert.equal(new Set(country.names).size, expected);
    assert.ok(country.home.length >= 1 && country.tone >= 0 && country.tone < 8);
  }
});

test('an advance starts at the sector nearest the advancing side', () => {
  const world = makeWorld(1938, start);
  const eastward = frontOrder(world, 'france', 'italy');
  assert.match(sectorName(world, 'france', eastward[0]), /east/i);
  const fromSpain = frontOrder(world, 'france', 'spain');
  assert.match(sectorName(world, 'france', fromSpain[0]), /south|west/i);
  assert.notEqual(eastward[0], fromSpain[0]);
  // The first battle of an Italian advance is near Italy, far from the Atlantic coast.
  const [longitude] = battlePlace(world, 'france', eastward[0], 1).coordinates;
  assert.ok(longitude > 3, `first battle at longitude ${longitude}`);
  assert.deepEqual(sectorOrder(undefined, undefined), [0, 1, 2, 3]);
});

test('a counter-attack takes the near sector first and the view lists the same order', () => {
  const world = makeWorld(1938, start);
  const user = { id: 'president', email: 'president@example.test' };
  const act = (type, fields) => mutate(world, user, { worldId: world.id, type, ...fields }, start);
  act('claim', { country: 'france', leader: 'President' });
  world.nations.france.influence = 500;
  act('declareWar', { target: 'italy' });
  advanceWorld(world, start + 60_000);
  const war = world.wars[0];
  war.progress = 0;
  war.defenseProgress = .25;
  delete war.engagement;
  advanceWorld(world, start + 120_000);
  assert.equal(war.engagement.region, 'france');
  const order = frontOrder(world, 'france', 'italy');
  assert.deepEqual(war.engagement.coordinates, battlePlace(world, 'france', order[1], war.engagement.number).coordinates);
  assert.equal(war.engagement.controlEnd.france[order[0]], 'italy');
  assert.equal(war.engagement.controlEnd.france.filter(holder => holder === 'italy').length, 1);
  assert.deepEqual(viewWorld(world, user).world.wars[0].sectorOrder.france, order);
  assert.equal(world.map.geometry, undefined);
});

test('fleets take separate berths in the sea nearest their targets', () => {
  const width = 40;
  const height = 12;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  // A wall of land splits the view into two seas.
  for (let y = 0; y < height; y++) pixels[(y * width + 20) * 4] = 0;
  const grid = waterGrid(width, height, pixels, 1, { every: true });
  const first = berthRoute(grid, [0, 6], [10, 6], [], 5);
  const second = berthRoute(grid, [0, 6], [10, 6], [first.at(-1)], 5);
  assert.ok(Math.hypot(first.at(-1)[0] - second.at(-1)[0], first.at(-1)[1] - second.at(-1)[1]) >= 5);
  // A berth east of the wall is approached from within that sea, even if the fleet's home lies west.
  const east = berthRoute(grid, [0, 6], [30, 6], [], 5);
  assert.ok(east.every(([x]) => x > 20));
  assert.equal(berthRoute(null, [0, 0], [1, 1]), null);
});
