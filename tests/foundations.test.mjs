import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, upgradeBalance } from '../src/world.mjs';
import { crisisDays, moodBaseline } from '../src/domestic.mjs';
import { combatPower } from '../src/battle-units.mjs';

const now = Date.UTC(2026, 0, 2);
const gameDay = 7_200_000;
const usa = 'united-states-of-america';
function claimed() {
  const world = makeWorld(2026, now);
  world.activeUntil = Infinity;
  return { world, nation: world.nations[usa] };
}

test('happiness and approval drift toward a baseline, independent of tick size', () => {
  const single = claimed();
  const stepped = claimed();
  for (const { nation } of [single, stepped]) Object.assign(nation, { happiness: 100, approval: 100, nextBillAt: Infinity });
  advanceWorld(single.world, now + 12 * gameDay);
  for (let step = 1; step <= 120; step += 1) advanceWorld(stepped.world, now + step * gameDay / 10);
  assert.ok(single.nation.happiness < 90 && single.nation.happiness > moodBaseline(single.nation, single.world).happiness);
  assert.ok(Math.abs(single.nation.happiness - stepped.nation.happiness) < .5);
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

test('diplomacy runs for weeks without proposing a refused alliance', () => {
  const world = makeWorld(2026, now);
  for (let tick = 1; tick <= 60; tick += 1) {
    const at = now + tick * 18 * 3_600_000;
    world.activeUntil = at + 1000;
    assert.doesNotThrow(() => advanceWorld(world, at));
  }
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
  assert.equal(nation.treasury, 1234);
  assert.deepEqual(nation.builds, { factory: 2 });
  assert.equal(nation.impeachment.remainingDays, crisisDays('inquiry'));
  assert.equal(upgradeBalance(world), false);
});
