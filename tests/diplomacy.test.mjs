import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDiplomacy, frontControl } from '../src/diplomacy.mjs';
import { warBetween } from './war-between.mjs';

const hour = 3_600_000;
const start = Date.UTC(2026, 10, 22);
const warningEnd = start + 24 * hour;

function setup() {
  const definitions = [
    ['alder', 'Alder', 100, 60, 0], ['beach', 'Beach', 8, 65, 5],
    ['cliff', 'Cliff', 55, 67, 10], ['delta', 'Delta', 35, 60, 95],
  ];
  const nations = Object.fromEntries(definitions.map(([id, name, military, happiness, longitude]) => [id, {
    id, name, military, happiness, centroid: [longitude, 10], techLevel: 50, influence: 350,
  }]));
  const world = { startedAt: start, activeUntil: Infinity, continuousCombatAt: start, nations, wars: [], relations: {} };
  const news = [];
  const emit = (kind, message) => news.push({ kind, message });
  const relate = (a, b, status) => { world.relations[[a, b].sort().join('|')] = { countries: [a, b].sort(), status, since: start, ...(status === 'rival' ? { rivalBy: [a] } : {}) }; };
  return { world, nations, emit, news, relate };
}

test('the battle feed reports a contested front before either side captures territory', () => {
  const { world, nations, emit } = setup();
  nations.alder.military = nations.beach.military = 50;
  const war = warBetween(world, 'alder', 'beach', warningEnd);
  advanceDiplomacy(world, warningEnd, warningEnd + 1000, emit);
  assert.equal(war.reports.length, 1);
  advanceDiplomacy(world, warningEnd + 1000, warningEnd + 62_000, emit);
  assert.equal(frontControl(war).count, 0);
  assert.equal(war.reports.length, 2);
  assert.match(war.reports[0].message, /Battle update: The front is holding/);
});

test('named engagements show a live lead, a winner and the actual simulated losses', () => {
  const { world, nations, emit } = setup();
  for (const [id, troops, equipment] of [['alder', 900_000, 1000], ['beach', 40_000, 10]]) {
    const baseline = { troops, tanks: equipment, jets: equipment, ships: equipment };
    nations[id].militaryPool = { baseline, available: { ...baseline } };
  }
  const war = warBetween(world, 'alder', 'beach', warningEnd);
  advanceDiplomacy(world, warningEnd, warningEnd + hour, emit);
  assert.match(war.engagement.name, /Battle for Beach’s western sector/);
  assert.equal(war.engagement.location, 'Western sector, Beach');
  assert.equal(war.engagement.lead, 'attackers');
  assert.equal(war.engagement.endedAt, undefined);
  advanceDiplomacy(world, warningEnd + hour, warningEnd + 3 * hour, emit);
  assert.equal(war.battles[0].result, 'attackers');
  assert.equal(war.battles[0].scale, 'standard');
  assert.equal(war.battles[0].endReason, 'battle-day');
  assert.deepEqual(war.battles[0].controlStart, war.battles[0].controlEnd);
  assert.deepEqual(war.battles[0].timeline, []);
  assert.equal(war.battles[0].endedAt, warningEnd + 2 * hour);
  assert.equal(war.engagement.number, 2);
  for (const id of ['alder', 'beach']) {
    assert.ok(war.casualties[id] > 0);
    for (const [type, total] of Object.entries(war.unitLosses[id])) {
      assert.equal((war.battles[0].losses[id][type] ?? 0) + (war.engagement.losses[id][type] ?? 0), total);
    }
  }
});

test('battle records distinguish temporary captures and recaptures from peace transfers', () => {
  const { world, nations, emit } = setup();
  const war = warBetween(world, 'alder', 'beach', warningEnd);
  war.progress = .199;
  advanceDiplomacy(world, warningEnd, warningEnd + hour, emit);
  const capture = war.battles[0];
  assert.equal(capture.controlStart.beach[0], 'beach');
  assert.equal(capture.controlEnd.beach[0], 'alder');
  assert.deepEqual(capture.timeline[0].changes, [{ region: 'beach', sector: 0, from: 'beach', to: 'alder' }]);
  assert.equal(nations.beach.territoryHoldings, undefined);
  nations.beach.military = 1000;
  nations.alder.military = 1;
  advanceDiplomacy(world, warningEnd + hour, warningEnd + 2 * hour, emit);
  const retake = war.battles[0];
  assert.equal(retake.controlStart.beach[0], 'alder');
  assert.equal(retake.controlEnd.beach[0], 'beach');
  assert.deepEqual(retake.timeline[0].changes, [{ region: 'beach', sector: 0, from: 'alder', to: 'beach' }]);
  assert.equal(war.territoryOutcome, undefined);
  assert.deepEqual(capture.controlEnd.beach, ['alder', 'beach', 'beach', 'beach']);
});

test('a defending coalition can counterattack and keep territory in the aggressor', () => {
  const { world, nations, emit } = setup();
  nations.alder.military = 8;
  nations.beach.military = 100;
  const war = warBetween(world, 'alder', 'beach', warningEnd);
  const before = warningEnd + 24 * hour;
  advanceDiplomacy(world, warningEnd, before, emit);
  assert.equal(frontControl(war).side, 'defenders');
  assert.ok(frontControl(war).count > 0);
  advanceDiplomacy(world, before, before + 72 * hour, emit);
  assert.equal(war.status, 'ended');
  assert.equal(nations.alder.occupiedBy, 'beach');
  assert.equal(nations.beach.territoryHoldings, undefined);
});

test('a war proceeds with nobody watching', () => {
  const { world, nations, emit, relate } = setup();
  const cutoff = start + 2 * hour;
  Object.assign(world, { continuousCombatAt: cutoff, activeUntil: 0 });
  const war = warBetween(world, 'alder', 'beach', start);
  advanceDiplomacy(world, start, cutoff, emit);
  assert.equal(war.battleDays, 0);
  assert.equal(war.status, 'paused');

  advanceDiplomacy(world, cutoff, cutoff + 2 * hour, emit);
  assert.equal(war.battleDays, 1);
  assert.equal(war.fightingSince, cutoff);
  assert.equal(war.status, 'active');
  assert.equal(world.wars.length, 1);
});

test('completed wars remain available for a week even when the archive exceeds 50', () => {
  const { world, emit } = setup();
  world.wars = Array.from({ length: 52 }, (_, index) => ({
    id: `war-${index}`, status: 'ended', endedAt: start + index,
    attackers: ['alder'], defenders: ['beach'],
  }));

  const sixDays = start + 6 * 24 * hour;
  advanceDiplomacy(world, start + 100, sixDays, emit);
  assert.equal(world.wars.length, 52);

  advanceDiplomacy(world, sixDays, start + 7 * 24 * hour + 100, emit);
  assert.equal(world.wars.length, 50);
  assert.ok(world.wars.some(war => war.id === 'war-51'));
});

test('allies come to the defence of a country under attack, and not to the aid of its attacker', t => {
  t.mock.method(Math, 'random', () => .1);
  const { world, nations, emit, relate } = setup();
  world.relations['beach|cliff'] = { countries: ['beach', 'cliff'], status: 'allied', since: start };
  relate('alder', 'delta', 'allied');
  const war = warBetween(world, 'alder', 'beach', warningEnd);
  const later = warningEnd + 40 * hour;
  world.activeUntil = later + 65_000;
  advanceDiplomacy(world, later - 1000, later, emit);
  assert.equal(war.allyCalls.cliff.status, 'considering');
  assert.equal(war.allyCalls.delta, undefined);
  advanceDiplomacy(world, later, later + 60_000, emit);
  assert.deepEqual(war.defenders, ['beach', 'cliff']);
  assert.deepEqual(war.attackers, ['alder']);
  assert.equal(war.allyCalls.cliff.status, 'joined');
  assert.equal(war.allyCalls.delta, undefined);
});

test('AI allies reconsider once when the original attacker is fighting on home territory', t => {
  const { world, nations, emit, relate } = setup();
  relate('alder', 'cliff', 'allied');
  const war = warBetween(world, 'alder', 'beach', warningEnd);
  war.defenseProgress = .25;
  war.fightingSince = warningEnd;
  war.allyCalls = { cliff: { from: 'alder', side: 'attackers', status: 'declined', reviewAt: warningEnd } };
  world.activeUntil = warningEnd + 180_001;
  let rolls = 0;
  t.mock.method(Math, 'random', () => {
    rolls++;
    return .42;
  });
  advanceDiplomacy(world, warningEnd, warningEnd + 1000, emit);
  assert.equal(war.allyCalls.cliff.status, 'considering');
  assert.equal(war.allyCalls.cliff.homeDefense, true);
  advanceDiplomacy(world, warningEnd + 1000, warningEnd + 61_000, emit);
  assert.equal(war.allyCalls.cliff.status, 'joined');
  assert.deepEqual(war.attackers, ['alder', 'cliff']);
  assert.equal(rolls, 1);
  advanceDiplomacy(world, warningEnd + 61_000, warningEnd + 150_000, emit);
  assert.equal(rolls, 1);
  assert.equal(world.wars.length, 1);
});

test('governments act now and then, one step at a time, and go to war with their rivals', () => {
  const { world, nations, emit, news, relate } = setup();
  relate('alder', 'beach', 'rival');
  let from = start;
  for (let tick = 1; tick <= 12 && world.wars.length === 0; tick++) {
    const to = start + tick * 18 * hour;
    world.activeUntil = to + 45_000;
    const previous = news.length;
    advanceDiplomacy(world, from, to, emit);
    assert.ok(news.length <= previous + 1);
    from = to;
  }
  assert.equal(world.wars.length, 1);
  assert.equal(world.wars[0].defender, 'beach');
});

test('unpopular fighting lowers approval and influence', () => {
  const { world, nations, emit, relate } = setup();
  nations.alder.happiness = 28;
  nations.alder.approval = 34;
  warBetween(world, 'alder', 'beach', warningEnd);
  advanceDiplomacy(world, warningEnd, warningEnd + 12 * hour, emit);
  assert.ok(nations.alder.approval < 34);
  assert.ok(nations.alder.happiness < 28);
  assert.ok(nations.alder.influence < 350);
  assert.equal(nations.beach.influence, 350);
});
