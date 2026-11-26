import test from 'node:test';
import assert from 'node:assert/strict';
import { constitutionOf, formatDollars } from '../src/domestic.mjs';
import { countryOverview } from '../src/features/agenda.mjs';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';
import { DEFAULT_SPEED } from '../src/clock.mjs';

const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);
const HOUR = 3_600_000;
const DOMESTIC_DAY = 86_400_000 / DEFAULT_SPEED;
const alice = { id: 'user:alice', name: 'Alice', email: 'alice@example.test' };

function setupClaimed(year = 1960) {
  const world = makeWorld(year, T0, 2026);
  const preferred = Object.values(world.nations).find(n => n.democratic && constitutionOf(n).executiveReview);
  const id = preferred?.id ?? Object.keys(world.nations)[0];
  mutate(world, alice, { type: 'claim', country: id, leader: 'Alice Vance', worldId: world.id }, T0);
  return { world, nationId: id, nation: world.nations[id] };
}

test('formatDollars renders large numbers compactly and small numbers cleanly', () => {
  assert.equal(formatDollars(3_601_025), '$3.6M');
  assert.equal(formatDollars(1_250_000_000), '$1.3B');
  assert.equal(formatDollars(45_200), '$45.2K');
  assert.equal(formatDollars(-3_601_025), '-$3.6M');
  assert.equal(formatDollars(290), '$290');
  assert.equal(formatDollars(0), '$0');
});

test('countryOverview assigns meaningful difficulty ratings and one-line summaries', () => {
  const world = makeWorld(2024, T0, 2026);
  const view = viewWorld(world, null);
  const nations = view.world.nations;
  const us = nations.find(n => n.id === 'united-states-of-america');
  const palau = nations.find(n => n.id === 'palau') ?? nations.slice().sort((a, b) => a.combatStrength - b.combatStrength)[0];

  const usOverview = countryOverview(us, nations);
  assert.equal(usOverview.rating, 'Easy');
  assert.match(usOverview.summary, /major/i);

  const smallOverview = countryOverview(palau, nations);
  assert.ok(['Challenging', 'Hard'].includes(smallOverview.rating), `Expected small nation to be Challenging or Hard, got ${smallOverview.rating}`);
  assert.ok(smallOverview.summary.length > 20 && !smallOverview.summary.includes('\n'));

  const occupiedOverview = countryOverview({ ...us, occupiedBy: 'france' }, nations);
  assert.equal(occupiedOverview.rating, 'Hard');
  assert.match(occupiedOverview.summary, /occupied/i);
});

test('agenda provides three objectives, guided first session progress, and claimable rewards', () => {
  const { world, nation } = setupClaimed(1960);
  const initial = viewWorld(world, alice).features.agenda;
  assert.equal(initial.objectives.length, 3);
  assert.equal(initial.guide.active, true);
  assert.equal(initial.guide.completed, 0);
  assert.equal(initial.readyCount, 0);

  // Claiming before completion is rejected.
  assert.throws(() => mutate(world, alice, { type: 'claimAgenda', objective: 'guide-project', worldId: world.id }, T0 + 1000),
    /Complete the objective/);

  // Start a construction project to satisfy guide-project.
  const influenceBefore = nation.influence;
  mutate(world, alice, { type: 'invest', project: 'infrastructure', worldId: world.id }, T0 + 2000);
  const readyView = viewWorld(world, alice).features.agenda;
  assert.equal(readyView.readyCount, 1);
  assert.equal(readyView.objectives[0].done, true);

  mutate(world, alice, { type: 'claimAgenda', objective: 'guide-project', worldId: world.id }, T0 + 3000);
  assert.equal(nation.influence, Math.round((influenceBefore + 10) * 100) / 100);

  const afterClaim = viewWorld(world, alice).features.agenda;
  assert.equal(afterClaim.guide.completed, 1);
  assert.equal(afterClaim.objectives.length, 3);
  assert.ok(!afterClaim.objectives.some(item => item.id === 'guide-project'));

  // Dismissing the guide hides the guide banner while keeping 3 agenda objectives.
  mutate(world, alice, { type: 'dismissOnboarding', worldId: world.id }, T0 + 4000);
  const afterDismiss = viewWorld(world, alice).features.agenda;
  assert.equal(afterDismiss.guide.active, false);
  assert.equal(afterDismiss.objectives.length, 3);
});

test('notifications fire for approaching elections, bills on desk, war declarations, and finished queues', () => {
  const { world, nation } = setupClaimed(1960);

  // 1. Trigger bill on desk & approaching election.
  nation.bill = { id: 'relief', name: 'Social Relief Act', stage: 'review', remainingDays: 6, startedAt: T0 };
  nation.nextElectionAt = T0 + 10 * DOMESTIC_DAY;
  nation.candidate = false;
  advanceWorld(world, T0 + 5 * 60_000);

  let feed = viewWorld(world, alice).features.notifications;
  assert.ok(feed.items.some(item => item.kind === 'bills'), 'Expected bill-on-desk notification');
  assert.ok(feed.items.some(item => item.kind === 'elections'), 'Expected approaching election notification');

  // 2. Trigger finished construction queue.
  mutate(world, alice, { type: 'invest', project: 'services', worldId: world.id }, T0 + 6 * 60_000);
  advanceWorld(world, T0 + 7 * 60_000);
  // Advance past project completion (services is 3 game days = 6 real hours at 12x).
  advanceWorld(world, T0 + 12 * HOUR);
  feed = viewWorld(world, alice).features.notifications;
  assert.ok(feed.items.some(item => item.kind === 'queues'), 'Expected finished queue notification');

  // 3. Trigger war declaration notification.
  const target = Object.values(world.nations).find(other => other.id !== nation.id && !other.owner);
  nation.influence = 100;
  mutate(world, alice, { type: 'declareWar', target: target.id, worldId: world.id }, T0 + 13 * HOUR);
  advanceWorld(world, T0 + 13 * HOUR + 60_000);
  feed = viewWorld(world, alice).features.notifications;
  assert.ok(feed.items.some(item => item.kind === 'wars'), 'Expected war declaration notification');

  // 4. Acknowledge notifications & save/remove push subscription.
  const unreadBefore = feed.unread;
  assert.ok(unreadBefore >= 4);
  mutate(world, alice, { type: 'ackNotifications', upTo: feed.latestSeq, worldId: world.id }, T0 + 14 * HOUR);
  assert.equal(viewWorld(world, alice).features.notifications.unread, 0);

  mutate(world, alice, {
    type: 'savePushSubscription',
    subscription: { endpoint: 'https://push.example.test/sub/123456', keys: { p256dh: 'abc123', auth: 'def456' } },
    worldId: world.id,
  }, T0 + 14 * HOUR + 1000);
  assert.equal(viewWorld(world, alice).features.notifications.subscriptionCount, 1);

  mutate(world, alice, {
    type: 'notificationPrefs',
    elections: false, bills: true, wars: true, queues: false,
    worldId: world.id,
  }, T0 + 14 * HOUR + 2000);
  const prefs = viewWorld(world, alice).features.notifications.prefs;
  assert.equal(prefs.elections, false);
  assert.equal(prefs.bills, true);
  assert.equal(prefs.queues, false);
});
