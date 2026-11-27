import assert from 'node:assert/strict';
import test from 'node:test';
import { DESK_ADVISOR, TAB_IDS } from '../src/features/desk-advisors.mjs';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const BASE = Date.UTC(2026, 0, 10);

function setupWorld() {
  const world = makeWorld(2026, BASE, 2026);
  const user = { id: 'player-1', name: 'Alice', email: 'alice@example.com' };
  const countryId = Object.keys(world.nations).find(id => id.includes('united-states')) ?? Object.keys(world.nations)[0];
  mutate(world, user, { type: 'claim', country: countryId, leader: 'President Alice', worldId: world.id }, BASE);
  const nation = world.nations[countryId];
  nation.treasury = 500_000_000;
  nation.influence = 80;
  nation.spyPoints = 30;
  return { world, user, nation, countryId };
}

test('desk advisors expose all six non-war tabs with suggestions and timestamped logs', () => {
  const { world, user, nation } = setupWorld();
  const view = viewWorld(world, user, BASE);
  const tabs = view.features.deskAdvisors.tabs;
  assert.deepEqual(Object.keys(tabs), TAB_IDS);

  // Economy advisor should suggest construction & research when idle and wealthy.
  assert.ok(tabs.economy.items.length >= 1, 'economy advisor has at least one suggestion');
  const first = tabs.economy.items[0];
  assert.equal(tabs.economy.auto, false);

  mutate(world, user, { type: 'acceptDeskAdvice', tab: 'economy', adviceId: first.id, worldId: world.id }, BASE + 60_000);
  const after = viewWorld(world, user, BASE + 60_000).features.deskAdvisors.tabs.economy;
  assert.equal(after.log.length, 1);
  assert.equal(after.log[0].id, first.id);
  assert.equal(after.log[0].result, 'accepted');
  assert.equal(after.log[0].at, BASE + 60_000);
  assert.ok(nation.projects.length > 0 || nation.research !== null, 'real domestic action executed');
});

test('denying desk advice logs a timestamped refusal and cools down that kind for 6 hours', () => {
  const { world, user } = setupWorld();
  const initial = viewWorld(world, user, BASE).features.deskAdvisors.tabs.council;
  const item = initial.items[0];
  assert.ok(item, 'council advisor suggests hiring or policy');

  mutate(world, user, { type: 'denyDeskAdvice', tab: 'council', adviceId: item.id, worldId: world.id }, BASE + 1000);
  const after = viewWorld(world, user, BASE + 1000).features.deskAdvisors.tabs.council;
  assert.equal(after.log[0].result, 'denied');
  assert.equal(after.log[0].at, BASE + 1000);
  assert.ok(!after.items.some(entry => entry.kind === item.kind), 'denied kind is suppressed during cooldown');
});

test('per-tab auto toggle runs unanswered suggestions after 30 real minutes and logs them as automatic with timestamps', () => {
  const { world, user } = setupWorld();
  // World Council has an open session from world creation.
  const before = viewWorld(world, user, BASE).features.deskAdvisors.tabs['world-council'];
  const voteItem = before.items.find(item => item.kind === 'council-vote');
  assert.ok(voteItem, 'world council advisor suggests voting on the open motion');

  mutate(world, user, { type: 'deskAdvisorAuto', tab: 'world-council', enabled: true, worldId: world.id }, BASE + 1000);
  const withAuto = viewWorld(world, user, BASE + 1000).features.deskAdvisors.tabs['world-council'];
  assert.equal(withAuto.auto, true);
  assert.equal(withAuto.items[0].autoAt, BASE + 1000 + DESK_ADVISOR.autoAfter);

  // Advance 29 minutes: should not auto-accept yet.
  advanceWorld(world, BASE + 29 * MINUTE);
  assert.equal(viewWorld(world, user, BASE + 29 * MINUTE).features.deskAdvisors.tabs['world-council'].log.length, 0);

  // Advance past 30 real minutes: advisor votes automatically and timestamps the log entry.
  const runAt = BASE + 30 * MINUTE + 2000;
  advanceWorld(world, runAt);
  const after = viewWorld(world, user, runAt).features.deskAdvisors.tabs['world-council'];
  assert.equal(after.log.length, 1);
  assert.equal(after.log[0].result, 'accepted');
  assert.equal(after.log[0].auto, true);
  assert.equal(after.log[0].at, runAt);
  assert.ok(viewWorld(world, user, runAt).features.council.own.vote, 'council vote was cast automatically');
});

test('incoming alliance proposals stay player-only even when foreign advisor auto mode is enabled', () => {
  const { world, user, nation } = setupWorld();
  const otherId = Object.keys(world.nations).find(id => id !== nation.id);
  const key = [nation.id, otherId].sort().join('|');
  world.relations[key] = { countries: [nation.id, otherId].sort(), status: 'proposed', proposedBy: otherId };

  mutate(world, user, { type: 'deskAdvisorAuto', tab: 'foreign', enabled: true, worldId: world.id }, BASE + 1000);
  const foreignTab = viewWorld(world, user, BASE + 1000).features.deskAdvisors.tabs.foreign;
  const allianceItem = foreignTab.items.find(item => item.kind === 'accept-alliance');
  assert.ok(allianceItem, 'foreign advisor surfaces incoming alliance proposal');
  assert.equal(allianceItem.autoAt, undefined, 'alliance acceptance never has an autoAt deadline');

  advanceWorld(world, BASE + HOUR);
  assert.equal(world.relations[key].status, 'proposed', 'alliance proposal still waits for the player');
});

test('leaving office clears desk advisor state', () => {
  const { world, user } = setupWorld();
  mutate(world, user, { type: 'deskAdvisorAuto', tab: 'economy', enabled: true, worldId: world.id }, BASE + 1000);
  assert.ok(world.players[user.id].deskAdvisors);

  mutate(world, user, { type: 'release', confirm: true, worldId: world.id }, BASE + 2000);
  assert.equal(world.players[user.id].deskAdvisors, undefined);
});
