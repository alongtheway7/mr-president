import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceWorld, makeWorld, markPresent, mutate, PRESENCE, upgradeContinuousCombat, viewWorld } from '../src/world.mjs';

const start = Date.UTC(2026, 0, 1);
const user = { id: 'president', email: 'president@example.test' };
const country = 'united-states-of-america';
const realCombatDay = 7_200_000;

test('rollout preserves prior pauses, then keeps one return summary across reloads', () => {
  let world = makeWorld(2026, start);
  const action = (type, at, fields = {}) => mutate(world, user, { worldId: world.id, type, ...fields }, at);
  const rollout = start + 2 * realCombatDay;
  const presence = 7 * 24 * 60 * 60 * 1000;
  // Model a save made by the previous version. The legacy player stopped activity before rollout.
  world.continuousCombatAt = rollout;
  action('claim', start, { country, leader: 'President' });
  action('declareWar', start, { target: 'russia' });
  advanceWorld(world, start + 50_000);
  assert.equal(world.wars[0].status, 'paused');
  const beforeRolloutDays = world.wars[0].battleDays;
  delete world.continuousCombatAt;
  delete world.players[user.id].warVisit;
  assert.equal(upgradeContinuousCombat(world, rollout), true);
  assert.equal(world.wars[0].battleDays, beforeRolloutDays);
  assert.equal(upgradeContinuousCombat(world, rollout + 1), false);
  markPresent(world, user, rollout);
  assert.equal(viewWorld(world, user).world.wars[0].warSince, undefined);
  const returned = rollout + 2 * realCombatDay;
  advanceWorld(world, returned);
  assert.equal(world.wars[0].status, 'active');
  assert.ok(world.wars[0].battleDays >= 2);
  assert.equal(viewWorld(world, null).world.wars[0].warSince, undefined);
  markPresent(world, user, returned);
  const since = viewWorld(world, user).world.wars[0].warSince;
  assert.ok(since.troops > 0);
  world = JSON.parse(JSON.stringify(world));
  markPresent(world, user, returned);
  assert.deepEqual(viewWorld(world, user).world.wars[0].warSince, since);
});
