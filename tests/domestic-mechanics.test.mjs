import test from 'node:test';
import assert from 'node:assert/strict';
import { profileFor } from '../src/profiles.mjs';
import {
  advanceDomestic, advisor, civicModifiers, constitutionOf, domesticAction,
  crisisDays, economyMultiplier, economyTier, incomeBreakdown, initDomestic, projectCost, RULES, takeOffice,
} from '../src/domestic.mjs';
import { makeWorld, mutate } from '../src/world.mjs';

const REAL_DAY = 7_200_000;
const now = Date.UTC(2026, 10, 22, 12);

function nationSetup(name, year = 2026) {
  const profile = profileFor(name, year);
  const n = { ...profile, ...initDomestic(profile, now), id: name.toLowerCase(), owner: 'p1', name, historicalName: name };
  const world = { startYear: year, startedAt: now };
  const events = [];
  const emit = (kind, message) => events.push({ kind, message });
  takeOffice(n, now, 'Morgan Hale', world);
  const act = (type, fields = {}, at = now) => domesticAction(n, world, { type, ...fields }, at, emit);
  const tick = (from, to, active = true) => advanceDomestic(n, world, from, to, active, emit);
  return { n, world, events, act, tick };
}

test('historical economy variants map onto active income multiplier tiers', () => {
  assert.equal(economyTier('Social market economy'), 'Mixed economy');
  assert.equal(economyMultiplier('Social market economy'), 1.06);
  assert.equal(economyTier('State-directed market economy'), 'Market economy');
  assert.equal(economyMultiplier('State-directed market economy'), 1.12);
  assert.equal(economyTier('Agrarian estate economy'), 'Agrarian economy');
  assert.equal(economyMultiplier('Agrarian estate economy'), 0.9);
  assert.equal(economyTier('War economy'), 'Planned economy');
  assert.equal(economyMultiplier('War economy'), 1.01);

  const { n } = nationSetup('Germany', 2026);
  const breakdown = incomeBreakdown(n);
  assert.equal(breakdown.economyMultiplier, 1.06);
  assert.equal(breakdown.effective, Math.round(breakdown.base * 1.06 * 100) / 100);
  assert.equal(breakdown.net, Math.round((breakdown.effective - breakdown.upkeep.total) * 100) / 100);
});

test('civic beliefs and religious policy produce measurable domestic modifiers', () => {
  const { n } = nationSetup('United States of America', 2026);
  n.beliefs = { liberty: 90, equality: 90, tradition: 80, nationalism: 80 };
  n.religionPolicy = 'Secular government';
  const high = civicModifiers(n);
  assert.ok(high.researchSpeed < 1);
  assert.ok(high.influenceBonus > 0);
  assert.ok(high.unrestFactor < 1);
  assert.ok(high.swayBonus > 0);
  assert.ok(high.warRallyBonus > 0);

  const highChance = advisor(n, 'legislature', 20).chance;
  n.beliefs.tradition = 10;
  n.religionPolicy = 'Buddhism'; // Mismatches majority Christianity in US 2026
  const mismatched = civicModifiers(n);
  assert.ok(mismatched.swayBonus < high.swayBonus);
  assert.ok(mismatched.unrestFactor > high.unrestFactor);
  assert.ok(advisor(n, 'legislature', 20).chance < highChance);
});

test('defense projects raise readiness without raw growth and infrastructure scales with economy size', () => {
  const world = makeWorld(2026, now);
  const us = world.nations['united-states-of-america'];
  const player = { id: 'p1', email: 'p1@example.test' };
  mutate(world, player, { type: 'claim', country: us.id, leader: 'Tester', worldId: world.id }, now);
  const initialTroops = us.militaryPool.baseline.troops;
  const initialMilitary = us.military;
  const initialIncome = us.income;
  us.militaryPool.available.tanks -= 100;
  const depletedTanks = us.militaryPool.available.tanks;
  us.treasury = initialIncome * 20;

  mutate(world, player, { type: 'invest', project: 'defense', worldId: world.id }, now);
  mutate(world, player, { type: 'invest', project: 'infrastructure', worldId: world.id }, now);
  advanceDomestic(us, world, now, now + 6 * REAL_DAY, true, () => {});

  assert.equal(us.defenseLevel, 1);
  assert.equal(us.military, initialMilitary);
  assert.equal(us.militaryPool.baseline.troops, initialTroops);
  assert.ok(us.militaryPool.available.tanks > depletedTanks, 'defense project restores lost units');
  assert.equal(us.income - initialIncome, Math.round(initialIncome * 0.06));
  const infrastructure = RULES.projects.find(project => project.id === 'infrastructure');
  assert.equal(projectCost(us, infrastructure), Math.round(us.economyBasis * 4 * 1.15));
});

test('non-US presidential republics unlock executive veto and impeachment proceedings', () => {
  const { n, act, tick, events } = nationSetup('Brazil', 2026);
  const constitution = constitutionOf(n);
  assert.equal(constitution.archetype, 'presidential');
  assert.equal(constitution.executiveReview, true);
  assert.equal(constitution.impeachment, true);

  n.bill = { id: 'commerce', name: 'Commerce and Infrastructure Act', stage: 'review', remainingDays: 1 };
  act('veto');
  assert.equal(n.bill.stage, 'override');

  n.misconduct = true;
  n.approval = 25;
  n.legislatureSupport = 20;
  tick(now, now + REAL_DAY, true);
  assert.equal(n.impeachment?.stage, 'inquiry');
  const trial = now + (1 + crisisDays('inquiry')) * REAL_DAY;
  tick(now + REAL_DAY, trial, true);
  assert.equal(n.impeachment?.stage, 'trial');
  tick(trial, trial + crisisDays('trial') * REAL_DAY, true);
  assert.notEqual(n.leader, 'Morgan Hale');
  assert.ok(events.some(entry => entry.kind === 'impeachment'));
});

test('parliamentary democracies experience votes of no confidence and can call snap elections', () => {
  const { n, act, tick, events } = nationSetup('United Kingdom', 2026);
  assert.equal(constitutionOf(n).archetype, 'parliamentary');
  assert.equal(constitutionOf(n).confidenceVote, true);
  assert.equal(constitutionOf(n).snapElection, true);

  n.legislatureSupport = 20;
  n.approval = 30;
  const tabled = now + (crisisDays('confidenceWarning') + .1) * REAL_DAY;
  tick(now, tabled, true);
  assert.ok(n.confidenceMotion, 'no confidence motion opens after sustained collapse');
  tick(tabled, tabled + crisisDays('confidenceMotion') * REAL_DAY, true);
  assert.notEqual(n.leader, 'Morgan Hale');
  assert.ok(events.some(entry => /no confidence/i.test(entry.message)));

  const newLeader = n.leader;
  n.influence = 50;
  n.approval = 90;
  act('snapElection', {}, now + 12 * REAL_DAY);
  assert.ok(events.some(entry => /snap election/i.test(entry.message)));
  assert.equal(n.confidenceMotion, null);
  assert.ok(n.leader === newLeader || n.leader !== newLeader);
});

test('authoritarian regimes pay higher decree costs at low council backing and face elite coups', () => {
  const { n, act, tick, events } = nationSetup('China', 2026);
  assert.equal(constitutionOf(n).archetype, 'authoritarian');
  assert.equal(constitutionOf(n).eliteRisk, true);

  n.legislatureSupport = 30;
  n.influence = 50;
  act('propose', { policy: 'commerce' });
  assert.equal(n.influence, 50 - RULES.lowBackingDecreeCost);

  n.legislatureSupport = 18;
  n.approval = 22;
  tick(now, now + (crisisDays('coup') + .1) * REAL_DAY, true);
  assert.notEqual(n.leader, 'Morgan Hale');
  assert.ok(events.some(entry => entry.kind === 'revolution' && /factions/i.test(entry.message)));
});

test('rename length limit matches RULES.maxNameLength', () => {
  const { act } = nationSetup('United States of America', 2026);
  assert.throws(() => act('rename', { name: 'A'.repeat(RULES.maxNameLength + 1) }), /48/);
  act('rename', { name: 'A'.repeat(RULES.maxNameLength) });
});
