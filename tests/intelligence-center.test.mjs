import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';
import { finishIntelMission, INTEL_DAY, INTEL_MISSIONS, intelChance, intelEstimateMargin, intelMissionDays, previewIntelProgram,
  seedNationalIntelligence, spyRate } from '../src/intelligence.mjs';
import { archiveWarIntelligence } from '../src/intel-reports.mjs';

const now = Date.UTC(2026, 0, 2);
const country = 'united-states-of-america';
const user = { id: 'us-user', email: 'player@example.test' };
const ally = { id: 'ally-user', email: 'ally@example.test' };
const observer = { id: 'observer' };
const run = (world, who, type, fields = {}, at = now) => mutate(world, who, { worldId: world.id, type, ...fields }, at);

function fixture() {
  const world = makeWorld(2026, now);
  run(world, user, 'claim', { country, leader: 'Test leader' });
  run(world, ally, 'claim', { country: 'united-kingdom', leader: 'Test ally' });
  const us = world.nations[country];
  us.spyPoints = 60;
  const war = {
    id: 'war-1', attacker: country, defender: 'canada', attackers: [country], defenders: ['canada'],
    status: 'active', startsAt: now - 100, fightingSince: now - 10, battleDays: 1,
    forces: { canada: { initial: { troops: 800, tanks: 30, ships: 4 }, remaining: { troops: 700, tanks: 26, ships: 4 }, shipsArrive: 2 } },
    ratings: { canada: { power: 54, readiness: .82, support: 77 } },
    casualties: { canada: 100 }, unitLosses: { canada: { troops: 100, tanks: 4 } },
    reports: [{ at: now, message: 'Combat update', losses: { canada: 100 }, unitLosses: { canada: { tanks: 4 } } }],
  };
  world.wars.push(war);
  world.relations[[country, 'united-kingdom'].sort().join('|')] = { status: 'allied', countries: [country, 'united-kingdom'], since: now };
  return { world, war, us };
}

test('era seeds are idempotent and preserve legacy progress and in-flight missions', () => {
  const { world, us } = fixture();
  assert.equal(us.intelligenceLevel, 8);
  const early = makeWorld(1800, now);
  assert.equal(Object.values(early.nations).find(nation => nation.historicalName.includes('United States')).intelligenceLevel, 1);
  delete world.intelSeeded;
  us.intelligenceLevel = 1;
  const mission = { id: 'training', endsAt: now + INTEL_DAY, chance: 100 };
  us.intelMission = mission;
  assert.equal(seedNationalIntelligence(world), true);
  assert.equal(us.intelligenceLevel, 9);
  assert.equal(us.intelMission, mission);
  assert.equal(seedNationalIntelligence(world), false);
  assert.equal(us.intelligenceLevel, 9);
});

test('prewar coverage persists and live readiness, equipment and losses are independently private', () => {
  const { world, war, us } = fixture();
  assert.throws(() => run(world, user, 'intelMission', { mission: 'coverage', target: '__proto__', category: 'troops' }));
  for (let index = 0; index < 3; index++) {
    run(world, user, 'intelMission', { mission: 'coverage', target: 'canada', category: 'troops' });
    finishIntelMission(us, world, us.intelMission.endsAt - 1);
    assert.equal(us.intelMission.id, 'coverage');
    us.intelMission.chance = 100;
    finishIntelMission(us, world, us.intelMission.endsAt);
  }
  let state = viewWorld(world, user);
  assert.equal(state.world.wars[0].unitMarkers.canada.deployed.troops, 700);
  assert.equal(state.world.wars[0].unitMarkers.canada.deployed.tanks, undefined);
  assert.equal(state.world.wars[0].unitMarkers.canada.committed.troops, 800);
  assert.equal(state.world.wars[0].casualties.canada, undefined);
  us.intelFiles.canada.coverage.readiness = 3;
  us.intelFiles.canada.coverage.losses = 3;
  state = viewWorld(world, user);
  assert.deepEqual(state.world.wars[0].ratings.canada, { power: 54, readiness: .82 });
  assert.equal(state.world.wars[0].casualties.canada, 100);
  assert.equal(state.world.wars[0].reports[0].unitLosses.canada.tanks, 4);
  assert.equal(viewWorld(world, observer).intelligence, null);
  assert.equal(viewWorld(world, ally).world.wars[0].unitMarkers.canada.deployed, undefined);
  war.status = 'ended';
  assert.equal(viewWorld(world, user).world.wars[0].unitMarkers.canada.deployed, undefined);
  const nextWar = { ...war, id: 'war-2', status: 'active' };
  world.wars.push(nextWar);
  assert.equal(viewWorld(world, user).world.wars[1].unitMarkers.canada.deployed.troops, 700);
  assert.equal(us.intelFiles.canada.coverage.troops, 3);
});

test('counterintelligence keeps the prior report stale and restores live access without a debit', () => {
  const { world, war, us } = fixture();
  us.intelFiles = { canada: { coverage: { troops: 3 } } };
  archiveWarIntelligence(world, now, now);
  assert.equal(viewWorld(world, user).intelligence.reports[0].fields.troops.metrics.troops, 700);
  const enemy = { id: 'enemy', email: 'enemy@example.test' };
  world.nations.canada.owner = enemy.id;
  world.nations.canada.spyPoints = 10;
  run(world, enemy, 'counterIntel', { target: country, warId: war.id });
  assert.throws(() => run(world, enemy, 'counterIntel', { target: country, warId: war.id }), /cooldown/);
  war.forces.canada.remaining.troops = 500;
  archiveWarIntelligence(world, now + INTEL_DAY, now + INTEL_DAY);
  world.lastTick = now + INTEL_DAY;
  let state = viewWorld(world, user);
  assert.equal(state.world.wars[0].unitMarkers.canada.deployed, undefined);
  assert.equal(state.world.wars[0].intelDisruptions, undefined);
  assert.equal(state.intelligence.current[0].fields.troops.metrics.troops, 700);
  assert.equal(state.intelligence.current[0].fields.troops.stale, true);
  const points = us.spyPoints;
  world.lastTick = now + 3 * INTEL_DAY;
  state = viewWorld(world, user);
  assert.equal(state.intelligence.current[0].fields.troops.metrics.troops, 500);
  assert.equal(state.intelligence.current[0].fields.troops.changes.troops, -200);
  assert.equal(us.spyPoints, points);
  assert.equal(us.intelFiles.canada.coverage.troops, 3);
});

test('allied sharing requires consent and preserves a dated snapshot without granting live access', () => {
  const { world, war, us } = fixture();
  us.intelFiles = { canada: { coverage: { troops: 3 } } };
  archiveWarIntelligence(world, now, now);
  const original = viewWorld(world, user).intelligence.reports[0];
  const fields = { target: 'united-kingdom', reportId: original.id };
  assert.throws(() => run(world, user, 'shareIntelReport', fields), /consenting/);
  run(world, ally, 'intelSharing', { enabled: true });
  run(world, user, 'shareIntelReport', fields);
  assert.throws(() => run(world, user, 'shareIntelReport', fields), /already shared/);
  war.forces.canada.remaining.troops = 600;
  const received = viewWorld(world, ally).intelligence;
  assert.equal(received.unread, 1);
  const dated = received.reports[0];
  assert.equal(dated.source, country);
  assert.equal(dated.recipient, undefined);
  assert.equal(dated.at, original.at);
  assert.equal(dated.fields.troops.metrics.troops, 700);
  assert.equal(viewWorld(world, ally).world.wars[0].unitMarkers.canada.deployed, undefined);
  assert.throws(() => run(world, ally, 'shareIntelReport', { target: country, reportId: dated.id }), /original report/);
  run(world, ally, 'readIntelReport', { reportId: dated.id });
  assert.equal(viewWorld(world, ally).intelligence.unread, 0);
  run(world, ally, 'release', { confirm: true });
  run(world, observer, 'claim', { country: 'united-kingdom', leader: 'Successor' });
  assert.deepEqual(viewWorld(world, observer).intelligence.reports, []);
});

test('the world tick archives reports using the game clock and advisor ranges', () => {
  const { world, us } = fixture();
  us.cabinet.push({ role: 'intelligence' });
  us.intelFiles = { canada: { coverage: { equipment: 1 } } };
  advanceWorld(world, now + 1);
  const { intelligence } = viewWorld(world, user);
  assert.ok(intelligence.unread > 0);
  assert.equal(intelligence.reports[0].fields.equipment.confidence, 'estimated');
  assert.ok(intelligence.reports[0].fields.equipment.margin > 0);
  assert.equal(intelligence.reports[0].at, now + 1);
});

test('only the latest unread report per nation alerts, and acknowledging it keeps the archive', () => {
  const { world, us } = fixture();
  us.intelFiles = { canada: { coverage: { troops: 3 } } };
  archiveWarIntelligence(world, now, now);
  const [old] = viewWorld(world, user).intelligence.reports;
  archiveWarIntelligence(world, now + INTEL_DAY, now + INTEL_DAY);
  const [latest] = viewWorld(world, user).intelligence.reports;
  const other = { ...world.intelArchives[country][0], id: 'intel-test-shared', target: 'france',
    source: 'united-kingdom', recipient: user.id };
  world.intelArchives[country].unshift(other);
  const view = () => viewWorld(world, user).intelligence;
  assert.equal(view().unread, 2);
  assert.deepEqual(view().reports.filter(report => report.unread).map(report => report.id), [other.id, latest.id]);
  run(world, user, 'readIntelReport', { reportId: old.id });
  assert.equal(view().unread, 2);
  run(world, user, 'readIntelReport', { reportId: latest.id });
  assert.equal(view().unread, 1);
  assert.equal(view().reports.length, 3);
  assert.deepEqual(view().reports.filter(report => report.unread).map(report => report.id), [other.id]);
  archiveWarIntelligence(world, now + 2 * INTEL_DAY, now + 2 * INTEL_DAY);
  assert.equal(view().unread, 2);
  run(world, user, 'readIntelReport', { reportId: 'all' });
  assert.equal(view().unread, 0);
  assert.equal(view().reports.length, 4);
});

test('dispatching spies records the operation, spends once, and debriefs success or failure', () => {
  const { world, us } = fixture();
  const orders = { mission: 'coverage', target: 'canada', category: 'equipment' };
  run(world, user, 'intelMission', orders);
  assert.equal(us.intelMission.name, 'Operation Iron Ledger');
  assert.equal(us.spyPoints, 52);
  assert.throws(() => run(world, user, 'intelMission', orders), /already underway/);
  assert.equal(us.spyPoints, 52);
  us.intelMission.chance = 100;
  finishIntelMission(us, world, now + INTEL_DAY);
  assert.equal(us.intelMission.id, 'coverage');
  finishIntelMission(us, world, now + 2 * INTEL_DAY);
  assert.equal(us.intelFiles.canada.coverage.equipment, 1);
  assert.match(us.lastIntelResult, /Operation Iron Ledger.*Canada.*Your spies returned with a report/);
  run(world, user, 'intelMission', orders, now + 2 * INTEL_DAY);
  us.intelMission.chance = 0;
  finishIntelMission(us, world, now + 4 * INTEL_DAY);
  assert.equal(us.intelFiles.canada.coverage.equipment, 1);
  assert.match(us.lastIntelResult, /returned without a reliable report/);
});

test('national programs forecast the actual capped gain and keep their distinct benefits', () => {
  const { world, us } = fixture();
  const program = id => INTEL_MISSIONS.find(item => item.id === id);
  const forecast = previewIntelProgram(us, program('network'));
  assert.equal(forecast.nextLevel, 10);
  assert.equal(forecast.gain, 2);
  assert.equal(forecast.nextRate, spyRate(us) + 2);
  assert.equal(forecast.capped, true);

  us.intelligenceLevel = 3;
  let at = now;
  for (const id of ['training', 'liaison', 'network']) {
    run(world, user, 'intelMission', { mission: id }, at);
    us.intelMission.chance = 100;
    at = us.intelMission.endsAt;
    finishIntelMission(us, world, at);
    assert.equal(us.intelPrograms[id], 1);
  }
  assert.equal(us.intelligenceLevel, 9);
  assert.match(us.lastIntelResult, /9/);
  const withoutPerks = { ...us, intelligenceLevel: 5, intelPrograms: {} };
  const withPerks = { ...us, intelligenceLevel: 5 };
  assert.ok(intelEstimateMargin(withPerks) < intelEstimateMargin(withoutPerks));
  assert.ok(intelChance(withPerks, program('coverage')) > intelChance(withoutPerks, program('coverage')));
  assert.ok(intelMissionDays(withPerks, program('coverage')) < intelMissionDays(withoutPerks, program('coverage')));
  assert.equal(intelMissionDays(withPerks, program('recon')), program('recon').days);
});

test('Level 10 agency focus is private, changes only after the game-clock cooldown, and has a real effect', () => {
  const { world, war, us } = fixture();
  const settler = { ...user, admin: true };
  assert.throws(() => run(world, user, 'setIntelAgencyFocus', { focus: 'analysis' }), /10/);
  us.intelligenceLevel = 10;
  us.cabinet.push({ role: 'intelligence' });
  assert.throws(() => run(world, user, 'setIntelAgencyFocus', { focus: '__proto__' }));
  run(world, settler, 'setSpeed', { speed: 192 });
  run(world, user, 'setIntelAgencyFocus', { focus: 'analysis' });
  const withoutFocus = { ...us, intelAgencyFocus: null };
  assert.ok(intelEstimateMargin(us) < intelEstimateMargin(withoutFocus));
  const deadline = now + 7 * INTEL_DAY / 16;
  assert.equal(viewWorld(world, user).world.nations.find(n => n.id === country).intelAgencyFocusReadyAt, deadline);
  assert.equal(viewWorld(world, ally).world.nations.find(n => n.id === country).intelAgencyFocus, undefined);
  assert.throws(() => run(world, user, 'setIntelAgencyFocus', { focus: 'coverage' }, deadline - 1));
  run(world, user, 'setIntelAgencyFocus', { focus: 'coverage' }, deadline);
  const mission = INTEL_MISSIONS.find(item => item.id === 'coverage');
  assert.ok(intelMissionDays(us, mission) < intelMissionDays(withoutFocus, mission));
  run(world, user, 'setIntelAgencyFocus', { focus: 'counterintelligence' }, now + 14 * INTEL_DAY / 16);
  const enemy = { id: 'enemy', email: 'enemy@example.test' };
  world.nations.canada.owner = enemy.id;
  world.nations.canada.spyPoints = 10;
  run(world, enemy, 'counterIntel', { target: country, warId: war.id }, now + 14 * INTEL_DAY / 16);
  const event = war.intelDisruptions[country].canada;
  assert.equal(event.until - now - 14 * INTEL_DAY, 2.25 * INTEL_DAY);
});
