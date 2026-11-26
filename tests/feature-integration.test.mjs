import assert from 'node:assert/strict';
import test from 'node:test';
import { makeWorld, mutate } from '../src/world.mjs';

const now = Date.UTC(2026, 0, 1);
const user = id => ({ id, name: id, email: `${id}@example.test`, admin: false });
const act = (world, who, type, fields = {}) => mutate(world, who, { type, ...fields, worldId: world.id }, now);

test('new-leader protection also refuses a border skirmish', () => {
  const world = makeWorld(2026, now);
  const first = user('first');
  act(world, first, 'claim', { country: 'united-states-of-america', leader: 'First' });
  act(world, user('second'), 'claim', { country: 'mexico', leader: 'Second' });
  delete world.relations['mexico|united-states-of-america'];
  assert.throws(() => act(world, first, 'skirmish', { target: 'mexico' }), /new-leader protection/);
  assert.ok(world.nations['united-states-of-america'].shieldUntil, 'a refused attack keeps the attacker protected');
});

test('a new leader does not inherit the effects of earlier decisions', () => {
  const world = makeWorld(2026, now);
  const first = user('first');
  act(world, first, 'claim', { country: 'canada', leader: 'First' });
  world.nations.canada.boosts = { 'dilemma:test': { income: 0.02, until: Number.MAX_SAFE_INTEGER, label: 'Test' } };
  act(world, first, 'release', { confirm: true });
  assert.equal(world.nations.canada.boosts?.['dilemma:test'], undefined);
});
