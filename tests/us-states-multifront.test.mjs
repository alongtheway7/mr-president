import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { frontOrder, sectorCountOf, sectorName } from '../src/battle-places.mjs';
import { frontControl, maxBattleFronts, warFrontCapacity } from '../src/diplomacy.mjs';
import { sectorThresholdsFor, sectorUnit } from '../src/sectors.mjs';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';

const HOUR = 3_600_000;
const BASE = Date.UTC(2026, 0, 10);

test('build generates 50 US state boundaries and attaches all 50 states to the modern United States', async () => {
  const topo = JSON.parse(await readFile(new URL('../public/data/topo/us-states.json', import.meta.url), 'utf8'));
  assert.equal(topo.type, 'Topology');
  assert.equal(topo.objects.states.geometries.length, 50);

  const geo = JSON.parse(await readFile(new URL('../public/data/geometry/world-modern-expanded.json', import.meta.url), 'utf8'));
  const us = geo['united-states-of-america'];
  assert.ok(us, 'US geometry entry exists');
  assert.equal(us.subdivisions, 'us-states');
  assert.equal(us.names.length, 50);
  assert.equal(us.seeds.length, 50);
  assert.ok(us.names.includes('Alaska'));
  assert.ok(us.names.includes('Hawaii'));
  assert.ok(us.names.includes('California'));
  assert.ok(us.names.includes('Texas'));
});

test('US front ordering starts with nearest states and 50-state thresholds track individual state capture', () => {
  const world = makeWorld(2026, BASE, 2026);
  const usId = 'united-states-of-america';
  const ruId = 'russia';
  assert.equal(sectorCountOf(world, usId), 50);
  assert.equal(sectorCountOf(world, ruId), 4);
  assert.equal(sectorUnit(50), 'states');
  assert.equal(sectorUnit(4), 'sectors');

  const fromRussia = frontOrder(world, usId, ruId);
  assert.equal(fromRussia.length, 50);
  assert.equal(sectorName(world, usId, fromRussia[0]), 'Alaska');

  const thresholds = sectorThresholdsFor(50);
  assert.equal(thresholds.length, 50);
  const war = { attacker: ruId, defender: usId, progress: 0.05, defenseProgress: 0, sectorCounts: { [ruId]: 4, [usId]: 50 } };
  const control = frontControl(war);
  assert.equal(control.total, 50);
  assert.equal(control.side, 'attackers');
  assert.equal(control.count, 2, '5% advance into 50 states captures 2 states');
});

test('multi-battle capacity scales with military size and combat power and opens simultaneous fronts', () => {
  assert.equal(maxBattleFronts({ military: 20, techLevel: 20 }), 1);
  assert.equal(maxBattleFronts({ military: 45, techLevel: 50 }), 2);
  assert.equal(maxBattleFronts({ military: 68, techLevel: 70 }), 3);
  assert.equal(maxBattleFronts({ military: 92, techLevel: 90 }), 4);

  const world = makeWorld(2026, BASE, 2026);
  const us = world.nations['united-states-of-america'];
  const russia = world.nations.russia;
  assert.ok(maxBattleFronts(us) >= 3, 'US has high multi-front capacity');

  const user = { id: 'p1', name: 'President', email: 'p1@example.com' };
  mutate(world, user, { type: 'claim', country: 'russia', leader: 'Leader', worldId: world.id }, BASE);
  russia.influence = 100;
  mutate(world, user, { type: 'declareWar', target: 'united-states-of-america', worldId: world.id }, BASE + 1000);
  advanceWorld(world, BASE + 2 * HOUR);

  const view = viewWorld(world, user, BASE + 2 * HOUR);
  const war = view.world.wars.find(w => w.status !== 'ended');
  assert.ok(war, 'active US-Russia war exists');
  assert.equal(war.sectorCounts['united-states-of-america'], 50);
  assert.equal(war.frontCapacity, warFrontCapacity(world, world.wars[0]));
  assert.ok(war.engagements.length >= 2, 'superpower war opens multiple simultaneous battle fronts');
  const shareSum = war.engagements.reduce((sum, e) => sum + e.forceShare, 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-6, 'force shares sum to 100%');
  assert.equal(new Set(war.engagements.map(e => e.sectorIndex)).size, war.engagements.length, 'each simultaneous front fights in a distinct state');
});
