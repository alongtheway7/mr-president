import assert from 'node:assert/strict';
import test from 'node:test';
import { applyUnitLosses, BATTLE_SCALES, mobilizeBattle, recordMilitaryLosses } from '../src/battle-units.mjs';
import { advanceDiplomacy } from '../src/diplomacy.mjs';
import { makeWorld, viewWorld } from '../src/world.mjs';

const now = Date.UTC(2026, 0, 2);
const us = 'united-states-of-america';
const russia = 'russia';

function conflict(attacker, defender, id = 'war') {
  return { id, attacker, defender, attackers: [attacker], defenders: [defender],
    status: 'active', startsAt: now, battleDays: 0, progress: 0, defenseProgress: 0 };
}

test('a major campaign commits configured shares and uses the proposed even-match loss target', () => {
  const world = makeWorld(2026, now);
  const war = conflict(us, russia);
  world.wars.push(war);
  assert.deepEqual(mobilizeBattle(world, war, 2026, 0), {});
  assert.equal(war.scale, 'major');
  assert.equal(war.forces[us].initial.troops, 108_800);
  assert.equal(war.forces[russia].initial.troops, 95_200);
  let combined = 0;
  for (const id of [us, russia]) {
    const force = war.forces[id];
    const loss = applyUnitLosses(force, 0, 1, .5, BATTLE_SCALES.major);
    assert.equal(loss.ships, undefined);
    recordMilitaryLosses(world.nations[id], loss);
    combined += loss.troops;
  }
  assert.equal(combined, 3060);
  assert.deepEqual(mobilizeBattle(world, war, 2026, 1), {});
  const before = war.forces[us].remaining.troops;
  for (let day = 1; day < 80; day++) {
    const loss = applyUnitLosses(war.forces[us], day, 1, .5, BATTLE_SCALES.major);
    recordMilitaryLosses(world.nations[us], loss);
  }
  assert.ok(war.forces[us].remaining.troops > 0 && war.forces[us].remaining.troops < before);
  assert.ok(world.nations[us].militaryPool.available.troops >= war.forces[us].remaining.troops);
});

test('reallocation fills only the unmet deployment target and protects concurrent reservations', () => {
  const world = makeWorld(2026, now);
  const a = 'canada';
  const b = 'belgium';
  const c = 'netherlands';
  for (const id of [a, b, c]) world.nations[id].militaryPool.available.troops = 2000;
  const other = conflict(a, c, 'older');
  const war = conflict(a, b, 'newer');
  other.forces = { [a]: { initial: { troops: 2000 }, remaining: { troops: 1990 } } };
  world.wars.push(other, war);
  mobilizeBattle(world, war, 2026, 0);
  assert.equal(war.scale, 'limited');
  assert.equal(war.forces[a].initial.troops, 10);
  assert.equal(war.forces[b].initial.troops, 40);
  other.status = 'ended';
  war.forces[a].remaining.troops = 7;
  war.casualties = { [a]: 3 };
  assert.deepEqual(mobilizeBattle(world, war, 2026, 1), { [a]: 30 });
  assert.equal(war.forces[a].initial.troops, 40);
  assert.equal(war.forces[a].remaining.troops, 37);
  assert.equal(war.forces[a].reinforcedTroops, 30);
  assert.equal(war.casualties[a], 3);
  assert.deepEqual(mobilizeBattle(world, war, 2026, 2), {});
});

test('scale and troop deployments reach the battle record without revealing exact enemy strength', () => {
  const world = makeWorld(2026, now);
  const war = conflict(us, russia);
  const actor = { id: 'home' };
  world.nations[us].owner = actor.id;
  world.nations[russia].owner = 'enemy';
  world.wars.push(war);
  advanceDiplomacy(world, now, now + 7_200_000, () => {});
  const result = viewWorld(world, actor).world.wars[0];
  assert.equal(result.scale, 'major');
  const battle = result.engagement ?? result.battles[0];
  assert.equal(battle.scale, 'major');
  assert.equal(battle.committedTroops[us], 108_800);
  assert.equal(battle.committedTroops[russia], undefined);
  assert.ok(battle.losses[us].troops > 1000);
  assert.equal(battle.losses[russia], undefined);
  const publicWar = viewWorld(world, null).world.wars[0];
  assert.ok(publicWar.reports.length);
  assert.ok(publicWar.reports.every(report => !Object.keys(report.committedTroops).length && !Object.keys(report.reinforcements).length));
});

test('standard and limited losses scale in short combat and ships are exposed only after arrival', () => {
  const run = scale => applyUnitLosses({
    initial: { troops: 10_000, ships: 1000 }, remaining: { troops: 10_000, ships: 1000 }, shipsArrive: .75,
  }, 0, 1, .5, BATTLE_SCALES[scale]);
  assert.deepEqual(run('limited'), { troops: 40, ships: 2 });
  assert.deepEqual(run('standard'), { troops: 90, ships: 2 });
  assert.deepEqual(run('major'), { troops: 150, ships: 2 });
});
