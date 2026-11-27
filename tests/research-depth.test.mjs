import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, PRESENCE, viewWorld } from '../src/world.mjs';
import { developmentLevel, moodBaseline, researchCost, researchDuration, researchEntry, RULES } from '../src/domestic.mjs';
import { combatPower } from '../src/battle-units.mjs';
import { boost } from '../src/boosts.mjs';
import { DOCTRINE_RULES, PROGRAMS, programName } from '../src/programs.mjs';

const now = Date.UTC(2026, 0, 2);
const gameDay = 7_200_000;
const usa = 'united-states-of-america';
const player = { id: 'p1', email: 'p1@example.test' };
const run = (world, type, fields = {}, at = world.lastTick) =>
  mutate(world, player, { worldId: world.id, type, ...fields }, at, () => 'pending');

function claimed() {
  const world = makeWorld(2026, now);
  world.crises.nextAt = Number.MAX_SAFE_INTEGER;
  run(world, 'claim', { country: usa, leader: 'Tester' });
  const nation = world.nations[usa];
  Object.assign(nation, { treasury: nation.income * 1000, influence: 200, nextBillAt: Number.MAX_SAFE_INTEGER });
  return { world, nation };
}

function tick(world, at) {
  for (const nation of Object.values(world.nations)) if (nation.owner) nation.lastSeen = at;
  world.activeUntil = at + PRESENCE;
  advanceWorld(world, at);
}

test('national programs repeat, cost more each level and take 8 to 24 real hours', () => {
  const { world, nation } = claimed();
  const program = researchEntry('program-economy');
  const income = nation.income;
  assert.equal(researchCost(nation, program), nation.economyBasis * program.incomeDays);
  run(world, 'research', { tech: program.id });
  assert.equal(nation.research.name, 'Digital economy program');
  tick(world, now + 13 * gameDay);
  assert.equal(nation.research, null);
  assert.equal(nation.programs.economy, 1);
  assert.equal(nation.income, income + Math.round(income * 0.03));
  assert.equal(researchCost(nation, program), Math.round(nation.economyBasis * program.incomeDays * 1.15));

  const plain = { cabinet: [], beliefs: { liberty: 50 } };
  assert.equal(researchDuration(plain, program, 0) * 2, 8, 'the first level is 8 real hours');
  assert.equal(researchDuration(plain, program, 19) * 2, 24, 'later levels stop at 24 real hours');
});

test('program names follow the era', () => {
  const [economy] = PROGRAMS;
  assert.equal(programName(economy, 1815), 'Workshop and canal program');
  assert.equal(programName(economy, 1914), 'Industrial expansion program');
  assert.equal(programName(economy, 1960), 'Postwar growth program');
  assert.equal(programName(economy, 2024), 'Digital economy program');
});

test('one program can be queued behind itself and runs while the player is away', () => {
  const { world, nation } = claimed();
  run(world, 'research', { tech: 'program-military' });
  run(world, 'queueAdd', { kind: 'research', item: 'program-military' });
  const [queued] = viewWorld(world, player).features.queues.research.items;
  assert.equal(queued.cost, researchCost(nation, researchEntry('program-military'), 1));
  tick(world, now + 30 * gameDay);
  assert.equal(nation.programs.military, 2);
  assert.equal(nation.queue.research.length, 0);
  assert.equal(combatPower({ ...nation, programs: { military: 5 } }), combatPower({ ...nation, programs: {} }) * 1.1);
});

test('programs stop at their highest level', () => {
  const { world, nation } = claimed();
  nation.programs = { society: 9 };
  run(world, 'research', { tech: 'program-society' });
  assert.throws(() => run(world, 'queueAdd', { kind: 'research', item: 'program-society' }), /cannot be raised/);
  tick(world, now + 13 * gameDay);
  assert.equal(nation.programs.society, 10);
  assert.throws(() => run(world, 'research', { tech: 'program-society' }), /highest level/);
});

test('a national doctrine needs three program levels, trades one strength for another and can be changed', () => {
  const { world, nation } = claimed();
  assert.throws(() => run(world, 'setNationalDoctrine', { doctrine: 'fortress' }), /3 levels/);
  nation.programs = { military: 3, economy: 3 };
  const influence = nation.influence;
  const strength = combatPower(nation);
  run(world, 'setNationalDoctrine', { doctrine: 'fortress' });
  assert.equal(nation.influence, influence - DOCTRINE_RULES.cost);
  assert.equal(boost(nation, 'income'), -0.04);
  assert.ok(combatPower(nation) > strength);
  assert.throws(() => run(world, 'setNationalDoctrine', { doctrine: 'fortress' }), /already follows/);
  run(world, 'setNationalDoctrine', { doctrine: 'trade' });
  assert.equal(boost(nation, 'income'), 0.08);
  assert.equal(boost(nation, 'combat'), -0.05);
  const seen = viewWorld(world, null).world.nations.find(entry => entry.id === usa);
  assert.equal(seen.doctrine, 'trade', 'other players can see the doctrine');
  tick(world, now + 40 * gameDay);
  assert.equal(boost(nation, 'income'), 0.08, 'the doctrine does not expire');
});

test('completed projects are development levels that raise research speed and stability', () => {
  const { world, nation } = claimed();
  const program = researchEntry('program-economy');
  const slow = researchDuration(nation, program);
  const calm = moodBaseline(nation, world).happiness;
  run(world, 'invest', { project: 'schools' });
  run(world, 'invest', { project: 'institutions' });
  assert.equal(developmentLevel(nation, 'schools'), 0, 'work under construction does not count');
  tick(world, now + 6 * gameDay);
  assert.equal(developmentLevel(nation, 'schools'), 1);
  assert.equal(developmentLevel(nation, 'institutions'), 1);
  assert.ok(Math.abs(researchDuration(nation, program) - slow / 1.02) < 1e-9);
  assert.equal(moodBaseline(nation, world).happiness, calm + 1);
});

test('civic institutions stop at ten levels', () => {
  const { world, nation } = claimed();
  nation.builds = { institutions: 9 };
  run(world, 'invest', { project: 'institutions' });
  assert.equal(nation.builds.institutions, 10);
  assert.throws(() => run(world, 'queueAdd', { kind: 'build', item: 'institutions' }), /cannot be raised/);
  tick(world, now + 6 * gameDay);
  assert.throws(() => run(world, 'invest', { project: 'institutions' }), /highest level/);
  assert.equal(RULES.projects.find(project => project.id === 'institutions').maxLevel, 10);
});
