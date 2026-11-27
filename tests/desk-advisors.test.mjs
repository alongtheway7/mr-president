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

test('trade recommendations track world.economicPacts and do not repeat the same partner', () => {
  const { world, user, nation } = setupWorld();
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const foreign = viewWorld(world, user, BASE + i * 1000).features.deskAdvisors.tabs.foreign;
    const tradeItem = foreign.items.find(item => item.kind === 'propose-trade');
    assert.ok(tradeItem, `trade recommendation #${i + 1} is offered`);
    assert.ok(!seen.has(tradeItem.id), `does not repeat partner ${tradeItem.id}`);
    seen.add(tradeItem.id);

    mutate(world, user, { type: 'acceptDeskAdvice', tab: 'foreign', adviceId: tradeItem.id, worldId: world.id }, BASE + (i + 1) * 1000);
    const after = viewWorld(world, user, BASE + (i + 1) * 1000).features.deskAdvisors.tabs.foreign;
    assert.equal(after.log[0].result, 'accepted');
    assert.ok(!after.items.some(item => item.id === tradeItem.id), 'accepted partner is not re-queued');
  }
  const finalForeign = viewWorld(world, user, BASE + 4000).features.deskAdvisors.tabs.foreign;
  assert.ok(!finalForeign.items.some(item => item.kind === 'propose-trade'), 'stops recommending new trade once 3 pacts exist');

  // Incoming trade proposal on world.economicPacts is surfaced.
  const otherId = Object.keys(world.nations).find(id => id !== nation.id && !seen.has(`propose-trade:${id}`));
  const key = [nation.id, otherId].sort().join('|');
  world.economicPacts[key] = { countries: [nation.id, otherId].sort(), status: 'proposed', proposedBy: otherId, since: BASE + 5000 };
  advanceWorld(world, BASE + 60_000);
  const incoming = viewWorld(world, user, BASE + 60_000).features.deskAdvisors.tabs.foreign;
  assert.ok(incoming.items.some(item => item.id === `accept-trade:${otherId}`), 'surfaces incoming trade proposal from economicPacts');
});

test('strengthen-ally uses real allianceCloseness and cools down after being accepted', () => {
  const { world, user, nation } = setupWorld();
  nation.influence = 200;
  const allyId = Object.keys(world.nations).find(id => id !== nation.id);
  const key = [nation.id, allyId].sort().join('|');
  // Clear any other alliances so only our test alliance exists.
  for (const [relKey, rel] of Object.entries(world.relations)) {
    if (rel.status === 'allied' && rel.countries?.includes(nation.id)) delete world.relations[relKey];
  }
  // High closeness (>= 85) should NOT be recommended.
  world.relations[key] = { countries: [nation.id, allyId].sort(), status: 'allied', since: BASE, goodwill: 65 };
  advanceWorld(world, BASE + 1000);
  let foreign = viewWorld(world, user, BASE + 1000).features.deskAdvisors.tabs.foreign;
  assert.ok(!foreign.items.some(item => item.kind === 'strengthen-ally'), 'does not recommend strengthening alliance at 90 closeness');

  // Lower closeness (< 85) is recommended once, then cools down instead of repeating immediately.
  world.relations[key].goodwill = 10;
  advanceWorld(world, BASE + 2000);
  foreign = viewWorld(world, user, BASE + 2000).features.deskAdvisors.tabs.foreign;
  const item = foreign.items.find(entry => entry.kind === 'strengthen-ally');
  assert.ok(item, 'recommends strengthening alliance when real closeness is below 85');
  assert.match(item.reason, /35 \/ 100/, 'shows computed closeness rather than hardcoded 50');

  mutate(world, user, { type: 'acceptDeskAdvice', tab: 'foreign', adviceId: item.id, worldId: world.id }, BASE + 3000);
  const after = viewWorld(world, user, BASE + 3000).features.deskAdvisors.tabs.foreign;
  assert.equal(after.log[0].result, 'accepted');
  assert.ok(!after.items.some(entry => entry.kind === 'strengthen-ally'), 'does not immediately re-queue strengthen-ally after accepting');
});

test('sway cools down after being accepted instead of immediately repeating', () => {
  const { world, user, nation } = setupWorld();
  nation.influence = 200;
  nation.legislatureSupport = 30;
  // Fill cabinet & statutes so sway is surfaced immediately.
  nation.cabinet = ['finance', 'science', 'diplomacy', 'intelligence', 'defense'].map(role => ({ role, name: role }));
  nation.statutes = { relief: 0, commerce: 0, oversight: 0 };
  advanceWorld(world, BASE + 1000);

  const councilTab = viewWorld(world, user, BASE + 1000).features.deskAdvisors.tabs.council;
  const swayItem = councilTab.items.find(entry => entry.kind === 'sway');
  assert.ok(swayItem, 'recommends swaying legislature when support is low');

  mutate(world, user, { type: 'acceptDeskAdvice', tab: 'council', adviceId: swayItem.id, worldId: world.id }, BASE + 2000);
  const after = viewWorld(world, user, BASE + 2000).features.deskAdvisors.tabs.council;
  assert.equal(after.log[0].result, 'accepted');
  assert.ok(!after.items.some(entry => entry.kind === 'sway'), 'sway cools down after accepting even if support is still below 55');
});

test('counter-intel recommendation passes warId and target and respects disruption cooldown', () => {
  const { world, user, nation } = setupWorld();
  const enemyId = Object.keys(world.nations).find(id => id !== nation.id);
  world.wars.push({
    id: 'war-ci-1',
    status: 'active',
    attacker: nation.id,
    defender: enemyId,
    attackers: [nation.id],
    defenders: [enemyId],
    fightingSince: BASE,
    startedAt: BASE,
  });
  nation.spyPoints = 30;
  advanceWorld(world, BASE + 1000);

  const intelTab = viewWorld(world, user, BASE + 1000).features.deskAdvisors.tabs.intel;
  const ciItem = intelTab.items.find(entry => entry.kind === 'counter-intel');
  assert.ok(ciItem, 'offers counter-intel during active combat');

  mutate(world, user, { type: 'acceptDeskAdvice', tab: 'intel', adviceId: ciItem.id, worldId: world.id }, BASE + 2000);
  const after = viewWorld(world, user, BASE + 2000).features.deskAdvisors.tabs.intel;
  assert.equal(after.log[0].result, 'accepted', 'counter-intel succeeds instead of failing on missing warId/target');
  assert.ok(!after.items.some(entry => entry.kind === 'counter-intel'), 'counter-intel is not re-queued while on cooldown');
});
