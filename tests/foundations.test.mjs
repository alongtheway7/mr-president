import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, upgradeBalance, viewWorld } from '../src/world.mjs';
import { crisisDays, moodBaseline, projectCost, RULES, techCost } from '../src/domestic.mjs';
import { combatPower } from '../src/battle-units.mjs';
import { aiPeaceResponse, ALLIANCE_LIMIT, declarationCost } from '../src/diplomacy.mjs';

const now = Date.UTC(2026, 0, 2);
const gameDay = 7_200_000;
const usa = 'united-states-of-america';
const player = { id: 'p1', email: 'p1@example.test' };
const run = (world, type, fields = {}, at = now) => mutate(world, player, { worldId: world.id, type, ...fields }, at, () => 'pending');

function claimed(country = usa) {
  const world = makeWorld(2026, now);
  run(world, 'claim', { country, leader: 'Tester' });
  return { world, nation: world.nations[country] };
}

test('every country pays the same number of days of income for the same project', () => {
  const world = makeWorld(2026, now);
  const infrastructure = RULES.projects.find(project => project.id === 'infrastructure');
  for (const id of [usa, 'palau', 'china']) {
    const nation = world.nations[id];
    assert.equal(projectCost(nation, infrastructure), nation.income * infrastructure.incomeDays);
    assert.equal(techCost(nation, { cost: 300 }), nation.income * 2);
  }
});

test('construction cannot be paid for out of ordinary income alone', () => {
  const { world, nation } = claimed('palau');
  const start = nation.treasury;
  let at = now;
  for (let round = 0; round < 12; round += 1) {
    for (const project of ['infrastructure', 'schools']) {
      try { run(world, 'invest', { project }, at); } catch { /* unaffordable or still building */ }
    }
    at += 5 * gameDay;
    advanceWorld(world, at);
  }
  assert.ok(nation.treasury < start, 'constant building drains the treasury');
});

test('happiness and approval drift toward a baseline, independent of tick size', () => {
  const single = claimed();
  const stepped = claimed();
  for (const { nation } of [single, stepped]) Object.assign(nation, { happiness: 100, approval: 100, nextBillAt: Infinity });
  advanceWorld(single.world, now + 12 * gameDay);
  for (let step = 1; step <= 120; step += 1) advanceWorld(stepped.world, now + step * gameDay / 10);
  assert.ok(single.nation.happiness < 90 && single.nation.happiness > moodBaseline(single.nation, single.world).happiness);
  assert.ok(Math.abs(single.nation.happiness - stepped.nation.happiness) < .5);
});

test('repeated public spending cannot hold the public at full contentment', () => {
  const { world, nation } = claimed();
  nation.nextBillAt = Infinity;
  let at = now;
  for (let round = 0; round < 40; round += 1) {
    nation.treasury = nation.income * 100;
    run(world, 'invest', { project: 'services' }, at);
    at += 3 * gameDay;
    advanceWorld(world, at);
  }
  assert.ok(nation.happiness < 90, `happiness settled at ${nation.happiness}`);
});

test('combat power follows force size and population, not the military rating', () => {
  const world = makeWorld(2026, now);
  const small = world.nations.palau;
  const large = world.nations[usa];
  small.military = 100;
  assert.ok(combatPower(large) > combatPower(small) * 3);
  const before = combatPower(small);
  small.militaryPool.available.troops *= 10;
  small.militaryPool.baseline.troops *= 10;
  assert.equal(combatPower(small), before, 'troops beyond the population limit add nothing');
});

test('declaring war costs influence, more against a much weaker country', () => {
  const { world, nation } = claimed();
  const weak = declarationCost(nation, world.nations.cuba);
  const peer = declarationCost(nation, world.nations.china);
  assert.ok(weak > peer && peer >= 20 && weak <= 60);
  nation.influence = weak - 1;
  assert.throws(() => run(world, 'declareWar', { target: 'cuba' }), /influence to declare war/);
  assert.equal(world.wars.length, 0);
  nation.influence = weak + 3;
  run(world, 'declareWar', { target: 'cuba' });
  assert.equal(nation.influence, 3);
  assert.equal(viewWorld(world, player).statecraft.warCosts.cuba, weak);
});

test('AI governments refuse peace while winning and concede ground only when pressed', () => {
  const war = { attacker: 'a', defender: 'b', progress: 0, defenseProgress: .3, battleDays: 2, support: { b: 70 } };
  const ai = { id: 'b' };
  assert.equal(aiPeaceResponse(war, ai, null).accepted, false);
  assert.equal(aiPeaceResponse({ ...war, support: { b: 20 } }, ai, null).accepted, true);
  const pressed = { ...war, progress: .45, defenseProgress: 0 };
  assert.equal(aiPeaceResponse(pressed, ai, null).accepted, true);
  assert.equal(aiPeaceResponse(pressed, ai, { side: 'attackers', count: 1 }).accepted, true);
  assert.equal(aiPeaceResponse(pressed, ai, { side: 'attackers', count: 2 }).accepted, false);
  assert.equal(aiPeaceResponse(war, ai, { side: 'defenders', count: 1 }).accepted, true);
});

test('alliances formed in play are limited while historical pacts stay', () => {
  const { world, nation } = claimed();
  const others = Object.keys(world.nations).filter(id => id !== usa && !world.relations[[usa, id].sort().join('|')]);
  for (const id of others.slice(0, ALLIANCE_LIMIT)) {
    world.relations[[usa, id].sort().join('|')] = { countries: [usa, id].sort(), status: 'allied', since: now };
  }
  assert.throws(() => run(world, 'proposeAlliance', { target: others[ALLIANCE_LIMIT] }), /maximum 5 new alliances/);
  assert.ok(Object.values(world.relations).filter(entry => entry.historical && entry.countries.includes(nation.id)).length > ALLIANCE_LIMIT);
});

test('AI diplomacy runs for weeks without proposing a refused alliance', () => {
  const world = makeWorld(2026, now);
  for (let tick = 1; tick <= 60; tick += 1) {
    const at = now + tick * 18 * 3_600_000;
    world.activeUntil = at + 1000;
    assert.doesNotThrow(() => advanceWorld(world, at));
  }
});

test('a bill waits twelve real hours on the desk before it becomes law', () => {
  const { world, nation } = claimed();
  nation.bill = { id: 'commerce', name: 'Commerce and Infrastructure Act', stage: 'review', remainingDays: crisisDays('review') };
  advanceWorld(world, now + 11 * 3_600_000);
  assert.equal(nation.bill?.stage, 'review');
  assert.equal(viewWorld(world, player).world.nations.find(entry => entry.id === usa).bill.endsAt, now + 12 * 3_600_000);
  advanceWorld(world, now + 12 * 3_600_000 + 1000);
  assert.equal(nation.bill, null);
});

test('upgrading a running campaign keeps progress and extends pending crises once', () => {
  const { world, nation } = claimed();
  delete world.balanceVersion;
  for (const entry of Object.values(world.nations)) {
    for (const key of ['economyBasis', 'builds', 'statutes', 'defenseLevel']) delete entry[key];
  }
  Object.assign(nation, { treasury: 1234, factories: 2, impeachment: { stage: 'house', remainingDays: .05 } });
  assert.equal(upgradeBalance(world), true);
  assert.equal(nation.economyBasis, nation.income);
  assert.equal(nation.owner, 'p1');
  assert.equal(nation.treasury, 1234);
  assert.deepEqual(nation.builds, { factory: 2 });
  assert.equal(nation.impeachment.remainingDays, crisisDays('inquiry'));
  assert.equal(upgradeBalance(world), false);
});
