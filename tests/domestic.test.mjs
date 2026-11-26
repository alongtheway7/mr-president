import test from 'node:test';
import assert from 'node:assert/strict';
import { profileFor } from '../src/profiles.mjs';
import { RULES, advisor, initDomestic, takeOffice, advanceDomestic, domesticAction } from '../src/domestic.mjs';

const REAL_DAY = 7_200_000;
const now = Date.UTC(2026, 10, 22, 21);

function setup(name = 'United States of America', year = 1800) {
  const profile = profileFor(name, year);
  const n = {
    ...profile, ...initDomestic(profile, now), id: name.toLowerCase(), owner: 'player-1',
    name, historicalName: name,
  };
  const world = { startYear: year, startedAt: now };
  const events = [];
  const emit = (kind, message) => events.push({ kind, message });
  takeOffice(n, now, 'Ada Lane', world);
  const act = (type, details = {}, at = now) => domesticAction(n, world, { type, ...details }, at, emit);
  const tick = (from, to, active) => advanceDomestic(n, world, from, to, active, emit);
  return { n, events, act, tick, world };
}

test('the 12x world gives a US president a four-calendar-year term; overdue elections wait for presence', () => {
  const { n, events, tick } = setup();
  const election = n.nextElectionAt;
  assert.equal(election - now, (Date.UTC(1804, 0, 1) - Date.UTC(1800, 0, 1)) / 12);
  const oldParty = n.party;
  const oldBeliefs = { ...n.beliefs };
  tick(now, election + 1, false);
  assert.equal(n.leader, 'Ada Lane');
  assert.equal(n.party, oldParty);
  const matureRate = n.influenceRate;
  tick(election + 1, election + 20_000, true);
  assert.equal(n.owner, 'player-1');
  assert.notEqual(n.leader, 'Ada Lane');
  assert.notEqual(n.party, oldParty);
  assert.notDeepEqual(n.beliefs, oldBeliefs);
  assert.ok(n.influenceRate < matureRate);
  assert.ok(events.some(entry => entry.kind === 'election'));
});

test('the 12x world gives San Marino captains a six-calendar-month term', () => {
  const { n, world } = setup('San Marino', 2026);
  const gameEpoch = Date.UTC(2026, 0, 1);
  const toDomesticTime = day => now + (day - gameEpoch) / 12;
  assert.equal(n.termYears, 0.5);
  assert.equal(n.nextElectionAt, toDomesticTime(Date.UTC(2026, 6, 1)));

  const lateAugust = toDomesticTime(Date.UTC(2026, 7, 31));
  takeOffice(n, lateAugust, 'Ada Lane', world);
  assert.equal(n.nextElectionAt, toDomesticTime(Date.UTC(2027, 1, 28)));
  takeOffice(n, now, 'Ada Lane');
  assert.equal(n.nextElectionAt, now + Math.round(0.5 * 365.2425 * REAL_DAY));
});

test('offline time finishes construction and research while a constitutional change waits', () => {
  const { n, act, tick, events } = setup('United States of America', 1825);
  const oldTreasury = n.treasury;
  const oldHappiness = n.happiness;
  assert.throws(() => act('research', { tech: 'internet' }), /available in 1991/);
  assert.equal(n.treasury, oldTreasury);
  const known = RULES.technologies.find(item => item.year <= 1825 && !n.knownTech.includes(item.id));
  assert.ok(known);
  act('research', { tech: known.id });
  act('invest', { project: 'services' });
  act('reform', { category: 'government', value: 'Parliamentary democracy' });
  tick(now, now + 35 * REAL_DAY, false);
  assert.equal(n.projects.length, 0);
  assert.equal(n.research, null);
  assert.ok(n.knownTech.includes(known.id));
  assert.ok(n.happiness > oldHappiness);
  assert.equal(n.government, 'Presidential republic');
  assert.equal(n.pendingReform.remainingDays, 1);
  tick(now + 35 * REAL_DAY, now + 36 * REAL_DAY, true);
  assert.equal(n.government, 'Parliamentary democracy');
  assert.equal(n.leaderTitle, 'Prime Minister');
  assert.ok(events.some(entry => entry.kind === 'research'));
});

test('domestic influence purchases are validated and a rename preserves the historical marker', () => {
  const { n, act, world } = setup();
  assert.throws(() => act('sway', { kind: 'court', spend: '30' }), /10 to 100/);
  assert.throws(() => act('reform', { category: '__proto__', value: 1 }), /civic priority/);
  assert.equal(n.influence, 70);
  act('rename', { name: 'Atlantic Republic' });
  assert.equal(n.historicalName, 'United States of America');
  assert.equal(n.name, 'Atlantic Republic');
  assert.equal(n.influence, 35);
  const smaller = advisor(n, 'court', 10).chance;
  const larger = advisor(n, 'court', 35).chance;
  assert.ok(larger > smaller);
  act('hire', { role: 'justice' });
  assert.ok(advisor(n, 'court', 10).chance > smaller);
  takeOffice(n, now + 1000, 'Ada Lane', world);
  assert.equal(n.influence, 5, 'reclaiming the same country does not replenish spent influence');
});

test('religious policy reforms preserve the historical religious communities', () => {
  const { n, act, tick, events } = setup('United States of America', 2026);
  const priorReligion = n.religion;
  const historicalReligion = structuredClone(n.historicalEvidence.religion);
  assert.equal(n.religionPolicy, null);

  act('reform', { category: 'religion', value: 'Christianity' });
  assert.equal(n.influence, 70 - RULES.reformCost);
  assert.equal(n.religionPolicy, null);
  tick(now, now + REAL_DAY, true);
  assert.equal(n.religionPolicy, 'Christianity');
  assert.equal(n.religion, priorReligion);
  assert.deepEqual(n.historicalEvidence.religion, historicalReligion);
  assert.ok(events.some(event => event.kind === 'reform' && event.message.includes('Official recognition of Christianity')));

  const afterReform = n.influence;
  assert.throws(() => act('reform', { category: 'religion', value: 'Christianity' }, now + REAL_DAY), /different system/);
  assert.equal(n.influence, afterReform);
});

test('civic reforms use the modeled priorities and a queued legacy faith reform can finish', () => {
  const { n, act, tick, events } = setup();
  const priorTradition = n.beliefs.tradition;
  const priorFaith = 35;
  n.beliefs.faith = priorFaith;
  assert.throws(() => act('reform', { category: 'faith', value: 1 }), /civic priority/);
  assert.equal(n.influence, 70);
  act('reform', { category: 'tradition', value: -1 });
  tick(now, now + REAL_DAY, true);
  assert.equal(n.beliefs.tradition, priorTradition - 8);
  assert.equal(n.beliefs.faith, priorFaith);
  assert.ok(events.some(event => event.kind === 'reform' && event.message.includes('civic priority for tradition')));

  n.pendingReform = { category: 'faith', value: 1, remainingDays: 0.35, endsAt: now + 1.35 * REAL_DAY };
  tick(now + REAL_DAY, now + 2 * REAL_DAY, true);
  assert.equal(n.pendingReform, null);
  assert.equal(n.beliefs.faith, priorFaith + 8);
  assert.equal(n.religionPolicy, null);
});

test('US veto pauses for legislative override, and a court challenge can reverse the law’s economic effect', () => {
  const { n, act, tick } = setup();
  n.bill = { id: 'commerce', name: 'Commerce and Infrastructure Act', stage: 'review', remainingDays: 1 };
  const oldIncome = n.income;
  act('veto');
  assert.equal(n.bill.stage, 'override');
  tick(now, now + 4 * REAL_DAY, true);
  assert.equal(n.bill, null);
  assert.equal(n.income, oldIncome);

  n.bill = { id: 'commerce', name: 'Commerce and Infrastructure Act', stage: 'review', remainingDays: 1 };
  act('sign', {}, now + 4 * REAL_DAY);
  assert.ok(n.income > oldIncome);
  n.courtSupport = 0;
  act('challenge', {}, now + 4 * REAL_DAY);
  tick(now + 4 * REAL_DAY, now + 8 * REAL_DAY, true);
  assert.equal(n.income, oldIncome);
  assert.equal(n.lastLaw.overturned, true);
});

test('Congress cannot remove a low-popularity president without an in-game misconduct allegation', () => {
  const { n, tick, events } = setup();
  n.approval = 26;
  n.legislatureSupport = 19;
  tick(now, now + REAL_DAY, true);
  assert.equal(n.impeachment, null);
  assert.equal(n.leader, 'Ada Lane');
  n.misconduct = true;
  tick(now + REAL_DAY, now + 2 * REAL_DAY, true);
  assert.equal(n.impeachment.stage, 'house');
  tick(now + 2 * REAL_DAY, now + 8 * REAL_DAY, true);
  assert.equal(n.impeachment.stage, 'senate');
  const previousParty = n.party;
  tick(now + 8 * REAL_DAY, now + 16 * REAL_DAY, true);
  assert.notEqual(n.leader, 'Ada Lane');
  assert.equal(n.party, previousParty);
  assert.ok(events.some(entry => entry.kind === 'impeachment' && /Vice President/.test(entry.message)));
});

test('an autonomous AI investment is queued only while the world is active', () => {
  const { n, tick, events } = setup('France');
  n.owner = null;
  n.treasury = n.income * 100;
  tick(now, now + REAL_DAY, false);
  assert.equal(n.projects.length, 0);
  tick(now + REAL_DAY, now + 2 * REAL_DAY, true);
  assert.equal(n.projects.length, 1);
  tick(now + 2 * REAL_DAY, now + 8 * REAL_DAY, false);
  assert.equal(n.projects.length, 0);
  assert.equal(events.length, 0);
});
