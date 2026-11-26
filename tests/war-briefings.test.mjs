import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeWarBriefings, readWarBriefing, recordWarPresence, viewWarBriefings } from '../src/war-briefings.mjs';

const now = Date.UTC(2026, 0, 2);
const user = { id: 'player' };
const other = { id: 'other' };
const later = now + 90_000;

function fixture() {
  const nations = Object.fromEntries(['home', 'ally', 'enemy', 'enemy2'].map(id => [id, { id }]));
  const nation = nations.home;
  nation.owner = user.id;
  nations.ally.owner = other.id;
  const war = { id: 'war-1', attacker: 'home', defender: 'enemy', attackers: ['home', 'ally'], defenders: ['enemy', 'enemy2'],
    status: 'active', declaredAt: now - 500, fightingSince: now - 100, battleDays: 1, progress: 0, defenseProgress: 0,
    spent: { home: 10 }, support: { home: 68 }, unitLosses: { home: { troops: 20 }, ally: { tanks: 3 }, enemy: { troops: 50 } } };
  const world = { startedAt: now - 1000, startYear: 2026, players: {}, nations, wars: [war] };
  return { world, nation, war };
}

test('a returning player receives each interval once and acknowledges it across reloads', () => {
  const { world, nation, war } = fixture();
  assert.equal(initializeWarBriefings(world, now), true);
  assert.equal(initializeWarBriefings(world, later), false);
  war.battleDays += 2;
  war.unitLosses.home.troops += 6;
  war.unitLosses.ally.tanks += 8;
  war.unitLosses.enemy.troops += 25;
  war.spent.home = 12.28;
  war.support.home = 63;
  war.progress = .22;
  war.recon = { home: { enemy: later + 1 } };
  assert.equal(recordWarPresence(world, user, nation, later), true);
  const [brief] = viewWarBriefings(world, user, nation);
  assert.deepEqual(brief.own.losses, { troops: 6, tanks: 0, jets: 0, ships: 0 });
  assert.deepEqual(brief.allies, [{ id: 'ally', losses: { troops: 0, tanks: 8, jets: 0, ships: 0 } }]);
  assert.deepEqual(brief.opponents, [{ id: 'enemy', losses: { troops: 25, tanks: 0, jets: 0, ships: 0 } }, { id: 'enemy2' }]);
  assert.deepEqual(brief.sectors, [{ region: 'enemy', sector: 0, from: 'enemy', to: 'home' }]);
  assert.equal(brief.spending, 2.28);
  assert.equal(brief.supportDelta, -5);
  assert.equal(brief.from, now);
  assert.equal(brief.to, later);
  assert.deepEqual(viewWarBriefings(world, other, nation), []);
  assert.throws(() => readWarBriefing(world, other, nation, brief.id), /not found/);
  recordWarPresence(world, user, nation, later);
  recordWarPresence(world, user, nation, later + 2000);
  assert.equal(viewWarBriefings(world, user, nation).length, 1);
  const reloaded = JSON.parse(JSON.stringify(world));
  readWarBriefing(reloaded, user, reloaded.nations.home, brief.id);
  assert.equal(viewWarBriefings(reloaded, user, reloaded.nations.home).length, 0);
});

test('different return intervals retain distinct IDs without counting old losses again', () => {
  const { world, nation, war } = fixture();
  recordWarPresence(world, user, nation, now);
  war.unitLosses.home.troops += 5;
  recordWarPresence(world, user, nation, later);
  const first = viewWarBriefings(world, user, nation)[0];
  war.unitLosses.home.troops += 2;
  recordWarPresence(world, user, nation, later + 90_000);
  const [second] = viewWarBriefings(world, user, nation);
  assert.notEqual(first.id, second.id);
  assert.equal(second.own.losses.troops, 2);
  readWarBriefing(world, user, nation, first.id);
  assert.deepEqual(viewWarBriefings(world, user, nation).map(report => report.id), [second.id]);
});

test('net gains and peace transfers use preserved legal and final control', () => {
  const { world, nation, war } = fixture();
  war.progress = .22;
  initializeWarBriefings(world, now);
  war.status = 'ended';
  war.result = 'peace';
  war.endedAt = later - 10;
  war.finalSectorControl = { home: ['home', 'home', 'home', 'home'], enemy: ['home', 'enemy', 'enemy', 'enemy'] };
  world.nations.enemy.occupiedBy = 'enemy2';
  recordWarPresence(world, user, nation, later);
  const [brief] = viewWarBriefings(world, user, nation);
  assert.equal(brief.ended, true);
  assert.equal(brief.result, 'peace');
  assert.deepEqual(brief.sectors, [{ region: 'enemy', sector: 0, from: 'enemy', to: 'home', settled: true }]);
});

test('an opposing estimate never counts a sampled total from before departure', () => {
  const { world, nation, war } = fixture();
  initializeWarBriefings(world, now);
  const report = (at, troops) => ({ at, warId: war.id, target: 'enemy', fields: { losses: { confidence: 'estimated', metrics: { troops } } } });
  world.intelArchives = { home: [report(now - 20, 10), report(now + 20, 70)] };
  war.weekly = { home: { at: now + 35, estimates: { enemy: { estimatedCasualties: 82 }, enemy2: { estimatedCasualties: 71 } } } };
  war.battleDays += 1;
  recordWarPresence(world, user, nation, later);
  const [brief] = viewWarBriefings(world, user, nation);
  assert.deepEqual(brief.opponents, [{ id: 'enemy', estimate: { troops: 12, from: now + 20, to: now + 35 } }, { id: 'enemy2' }]);
});

test('a war that starts and ends while the player is away reports from first combat', () => {
  const { world, nation, war } = fixture();
  world.wars = [];
  initializeWarBriefings(world, now);
  war.declaredAt = now + 3;
  war.fightingSince = now + 20;
  war.endedAt = later - 5;
  war.status = 'ended';
  war.result = 'defenders';
  war.supportAtEntry = { home: 75 };
  war.weekly = { home: { at: now + 55, estimates: { enemy: { estimatedCasualties: 45 } } } };
  world.wars.push(war);
  recordWarPresence(world, user, nation, later);
  const [brief] = viewWarBriefings(world, user, nation);
  assert.equal(brief.result, 'defenders');
  assert.equal(brief.own.losses.troops, 20);
  assert.equal(brief.supportDelta, -7);
  assert.equal(brief.spending, 10);
  assert.deepEqual(brief.opponents, [{ id: 'enemy', estimate: { troops: 45, from: now + 20, to: now + 55 } }, { id: 'enemy2' }]);
});
