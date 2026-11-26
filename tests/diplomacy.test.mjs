import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceDiplomacy, allianceCloseness, coalitionAidView, declarationCost, diplomacyAction, frontControl, startWaitingAiWars } from '../src/diplomacy.mjs';

const hour = 3_600_000;
const start = Date.UTC(2026, 10, 22);
const warningEnd = start + 24 * hour;

function setup() {
  const definitions = [
    ['alder', 'Alder', 100, 60, 0], ['beach', 'Beach', 8, 65, 5],
    ['cliff', 'Cliff', 55, 67, 10], ['delta', 'Delta', 35, 60, 95],
  ];
  const nations = Object.fromEntries(definitions.map(([id, name, military, happiness, longitude]) => [id, {
    id, name, military, happiness, centroid: [longitude, 10], techLevel: 50,
    influence: 350, owner: id, lastSeen: start,
  }]));
  const world = { startedAt: start, activeUntil: 0, nations, wars: [], relations: {} };
  const news = [];
  const mail = [];
  const emit = (kind, message) => news.push({ kind, message });
  const act = (id, type, data, now = start) => diplomacyAction(world, nations[id],
    { type, ...data }, now, emit, (recipient, details) => mail.push({ recipient, ...details }));
  return { world, nations, act, emit, news, mail };
}

test('a player war sends timed notice, waits 24 real hours, and resolves while both players are offline', () => {
  const { world, nations, act, emit, mail } = setup();
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  assert.equal(war.startsAt, warningEnd);
  assert.deepEqual(mail, [{ recipient: 'beach', kind: 'war', attacker: 'Alder', defender: 'Beach', startsAt: warningEnd, warId: war.id }]);

  advanceDiplomacy(world, start, warningEnd - 1, emit);
  assert.equal(war.status, 'warning');
  assert.equal(war.progress, 0);
  advanceDiplomacy(world, warningEnd - 1, warningEnd + 24 * hour, emit);
  assert.equal(war.status, 'active');
  assert.ok(war.progress > 0);
  assert.equal(nations.beach.occupiedBy, undefined);

  advanceDiplomacy(world, warningEnd + 24 * hour, warningEnd + 6 * 24 * hour, emit);
  assert.equal(war.result, 'attackers');
  assert.equal(nations.beach.occupiedBy, 'alder');
  assert.equal(nations.beach.owner, 'beach');
  assert.throws(() => act('alder', 'declareWar', { target: 'beach' }, war.endedAt + 20 * hour), /truce/);
});

test('a battle tracks losses and spending and negotiated peace keeps captured sectors', () => {
  const { world, nations, emit, news, act } = setup();
  const baseline = { troops: 50_000, tanks: 1_000, jets: 1_000, ships: 1_000 };
  nations.alder.militaryPool = { baseline, available: { ...baseline } };
  nations.alder.treasury = 1000;
  nations.beach.treasury = 1000;
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  const first = warningEnd + 24 * hour;
  advanceDiplomacy(world, warningEnd, first, emit);
  const control = frontControl(war);
  assert.equal(control.side, 'attackers');
  assert.ok(control.count > 0);
  assert.ok(war.casualties.alder > 0 && war.casualties.beach > 0);
  for (const [kind, total] of Object.entries(war.unitLosses.alder)) {
    assert.equal(nations.alder.militaryPool.available[kind], baseline[kind] - total);
  }
  assert.ok(war.dailyCost.alder > 0);
  assert.equal(nations.alder.treasury + war.spent.alder, 1000);
  assert.ok(war.reports.length);
  assert.equal(war.reports.reduce((total, report) => total + (report.losses.alder ?? 0), 0), Math.round(war.reportedCasualties.alder));
  assert.ok(news.some(entry => entry.kind === 'battle'));
  advanceDiplomacy(world, first, first + hour, emit);
  assert.ok(war.ratings.alder.territory > 1);
  assert.ok(war.ratings.beach.territory < 1);
  act('alder', 'offerPeace', { warId: war.id, terms: 'frontline' }, first + hour);
  act('beach', 'acceptPeace', { warId: war.id }, first + hour);
  assert.equal(war.status, 'ended');
  assert.equal(nations.beach.territoryHoldings.filter(id => id === 'alder').length, war.settlement.count);
  assert.equal(war.territoryOutcome.length, war.settlement.count);
  assert.deepEqual(war.territoryOutcome[0], { region: 'beach', sector: 0, from: 'beach', to: 'alder' });
  nations.beach.territoryHoldings[0] = 'cliff';
  assert.equal(war.finalSectorControl.beach[0], 'alder');
});

test('the battle feed reports a contested front before either side captures territory', () => {
  const { world, nations, emit, act } = setup();
  nations.alder.military = nations.beach.military = 50;
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  advanceDiplomacy(world, warningEnd, warningEnd + 1000, emit);
  assert.equal(war.reports.length, 1);
  advanceDiplomacy(world, warningEnd + 1000, warningEnd + 62_000, emit);
  assert.equal(frontControl(war).count, 0);
  assert.equal(war.reports.length, 2);
  assert.match(war.reports[0].message, /Battle update: The front is holding/);
});

test('named engagements show a live lead, a winner and the actual simulated losses', () => {
  const { world, nations, emit, act } = setup();
  for (const [id, troops, equipment] of [['alder', 900_000, 1000], ['beach', 40_000, 10]]) {
    const baseline = { troops, tanks: equipment, jets: equipment, ships: equipment };
    nations[id].militaryPool = { baseline, available: { ...baseline } };
  }
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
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
  act('alder', 'offerPeace', { warId: war.id }, warningEnd + 3 * hour);
  act('beach', 'acceptPeace', { warId: war.id }, warningEnd + 3 * hour);
  assert.equal(war.engagement, undefined);
  assert.equal(war.battles[0].result, 'ceasefire');
  assert.equal(war.battles[0].endReason, 'ceasefire');
  assert.deepEqual(war.territoryOutcome, []);
});

test('battle records distinguish temporary captures and recaptures from peace transfers', () => {
  const { world, nations, emit, act } = setup();
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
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

test('influence funds one public support campaign and the boost follows combat time', () => {
  const { world, nations, emit, act } = setup();
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  const before = nations.alder.influence;
  act('alder', 'supportCampaign', { warId: war.id });
  assert.equal(nations.alder.influence, before - 10);
  assert.throws(() => act('alder', 'supportCampaign', { warId: war.id }), /already running/);
  assert.throws(() => act('cliff', 'supportCampaign', { warId: war.id }), /part of this war/);
  assert.equal(war.supportBonus, undefined);
  advanceDiplomacy(world, warningEnd, warningEnd + 2 * hour, emit);
  assert.equal(war.supportBonus.alder, 2);
  assert.ok(war.supportTrend.alder > 0);
  advanceDiplomacy(world, warningEnd + 2 * hour, warningEnd + 12 * hour, emit);
  assert.equal(war.supportBonus.alder, 9);
  advanceDiplomacy(world, warningEnd + 12 * hour, warningEnd + 14 * hour, emit);
  assert.ok(war.supportTrend.alder < 0);
});

test('spy pressure spends points and affects only the chosen enemy’s war support', () => {
  const { world, nations, emit, act } = setup();
  nations.alder.spyPoints = 20;
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  assert.throws(() => act('alder', 'spyPressure', { warId: war.id, target: 'cliff' }), /opposing country/);
  act('alder', 'spyPressure', { warId: war.id, target: 'beach' });
  assert.equal(nations.alder.spyPoints, 12);
  assert.throws(() => act('alder', 'spyPressure', { warId: war.id, target: 'beach' }), /already affecting/);
  advanceDiplomacy(world, warningEnd, warningEnd + 4 * hour, emit);
  assert.equal(war.pressurePenalty.beach, 3);
  assert.equal(war.pressurePenalty.alder, undefined);
});

test('a defending coalition can counterattack and keep territory in the aggressor', () => {
  const { world, nations, emit, act } = setup();
  nations.alder.military = 8;
  nations.beach.military = 100;
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  const before = warningEnd + 24 * hour;
  advanceDiplomacy(world, warningEnd, before, emit);
  assert.equal(frontControl(war).side, 'defenders');
  assert.ok(frontControl(war).count > 0);
  act('beach', 'offerPeace', { warId: war.id, terms: 'frontline' }, before);
  act('alder', 'acceptPeace', { warId: war.id }, before);
  assert.ok(nations.alder.territoryHoldings.includes('beach'));
  assert.equal(nations.beach.territoryHoldings, undefined);
});

test('fighting stays frozen when a declared player war has an unsent notice', () => {
  const { world, nations, emit } = setup();
  diplomacyAction(world, nations.alder, { type: 'declareWar', target: 'beach' }, start, emit, () => 'pending');
  const [war] = world.wars;
  advanceDiplomacy(world, warningEnd, warningEnd + hour, emit);
  assert.equal(war.status, 'warning');
  assert.equal(war.battleDays, 0);
  delete war.noticePending;
  advanceDiplomacy(world, warningEnd + hour, warningEnd + 2 * hour, emit);
  assert.equal(war.battleDays, 0.5);
});

test('a paused player-versus-AI war resumes at rollout without replaying the offline interval', () => {
  const { world, nations, act, emit, mail } = setup();
  const cutoff = start + 8 * hour;
  world.continuousCombatAt = cutoff;
  nations.beach.owner = null;
  act('alder', 'declareWar', { target: 'beach' });
  assert.equal(mail.length, 0);
  const [war] = world.wars;
  assert.equal(war.startsAt, start);
  advanceDiplomacy(world, start, start + hour, emit);
  assert.equal(war.status, 'paused');
  assert.equal(war.battleDays, 45_000 / (2 * hour));
  const foughtWhileOnline = war.battleDays;

  advanceDiplomacy(world, start + hour, cutoff + hour, emit);
  assert.equal(war.battleDays, foughtWhileOnline + .5);
  assert.equal(war.status, 'active');
  assert.ok(war.progress > 0);
});

test('waiting AI wars are released at the upgrade time while emailed PvP warnings stay intact', () => {
  const { world, nations, act, emit } = setup();
  nations.beach.owner = null;
  act('alder', 'declareWar', { target: 'beach' });
  act('cliff', 'declareWar', { target: 'delta' });
  const [human, ai] = world.wars;
  delete human.requiresPlayerWarning;
  nations.delta.owner = null;
  Object.assign(ai, { status: 'warning', startsAt: warningEnd, requiresPlayerWarning: undefined });
  const upgradeAt = start + hour;
  world.continuousCombatAt = upgradeAt;
  assert.equal(startWaitingAiWars(world, upgradeAt, id => id === human.id), true);
  assert.equal(ai.startsAt, upgradeAt);
  assert.equal(ai.status, 'active');
  assert.equal(human.startsAt, warningEnd);
  assert.equal(human.status, 'warning');
  assert.equal(startWaitingAiWars(world, upgradeAt, id => id === human.id), false);
  assert.equal(ai.battleDays, 0);
  advanceDiplomacy(world, upgradeAt, upgradeAt + 5_000, emit);
  assert.ok(ai.battleDays > 0);
});

test('an AI-versus-AI war proceeds with no humans online after rollout', () => {
  const { world, nations, act, emit } = setup();
  const cutoff = start + 2 * hour;
  world.continuousCombatAt = cutoff;
  nations.alder.owner = null;
  nations.beach.owner = null;
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  advanceDiplomacy(world, start, cutoff, emit);
  assert.equal(war.battleDays, 0);
  assert.equal(war.status, 'paused');

  advanceDiplomacy(world, cutoff, cutoff + 2 * hour, emit);
  assert.equal(war.battleDays, 1);
  assert.equal(war.fightingSince, cutoff);
  assert.equal(war.status, 'active');
  assert.equal(world.wars.length, 1);
});

test('completed wars remain available across a player absence even when the archive exceeds 50', () => {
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

test('another player accepts an alliance, joins their side, and peace requires the opposing side', () => {
  const { world, act } = setup();
  act('beach', 'proposeAlliance', { target: 'cliff' });
  assert.equal(world.relations['beach|cliff'].status, 'proposed');
  assert.throws(() => act('beach', 'acceptAlliance', { target: 'cliff' }), /incoming/);
  act('cliff', 'acceptAlliance', { target: 'beach' });
  assert.equal(world.relations['beach|cliff'].status, 'allied');

  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  assert.throws(() => act('cliff', 'joinWar', { warId: war.id, side: 'attackers' }), /alliance/);
  assert.throws(() => act('beach', 'callAlly', { warId: war.id, target: 'cliff', spend: 10 }), /AI ally/);
  act('beach', 'callAlly', { warId: war.id, target: 'cliff' });
  assert.equal(coalitionAidView(world, war, 'cliff').aidRequest.from, 'beach');
  assert.equal(coalitionAidView(world, war, 'delta').aidRequest, undefined);
  act('cliff', 'declineAlly', { warId: war.id });
  assert.equal(coalitionAidView(world, war, 'beach').coalitionAid[0].status, 'declined');
  act('cliff', 'joinWar', { warId: war.id, side: 'defenders' });
  assert.deepEqual(war.defenders, ['beach', 'cliff']);
  advanceDiplomacy(world, warningEnd, warningEnd + 1_000, () => {});
  assert.deepEqual(war.engagement.timeline[0], { id: 'cliff', type: 'arrival', side: 'defenders', at: start });
  assert.equal(coalitionAidView(world, war, 'beach').coalitionAid[0].status, 'joined');
  act('alder', 'offerPeace', { warId: war.id });
  assert.throws(() => act('cliff', 'acceptPeace', { warId: war.id }), /began the war/);
  act('beach', 'acceptPeace', { warId: war.id });
  assert.equal(war.result, 'peace');
});

test('AI reviews defensive aid in ongoing wars and offensive aid only when called', t => {
  const rolls = [0.10, 0.99];
  t.mock.method(Math, 'random', () => rolls.shift());
  const { world, nations, act, emit } = setup();
  delete nations.cliff.owner;
  delete nations.delta.owner;
  world.relations['beach|cliff'] = { countries: ['beach', 'cliff'], status: 'allied', since: start };
  act('alder', 'proposeAlliance', { target: 'delta' });
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  const later = warningEnd + 40 * hour;
  world.activeUntil = later + 65_000;
  advanceDiplomacy(world, later - 1000, later, emit);
  assert.equal(war.allyCalls.cliff.status, 'considering');
  assert.equal(war.allyCalls.delta, undefined);
  act('alder', 'callAlly', { warId: war.id, target: 'delta' }, later);
  assert.throws(() => act('alder', 'callAlly', { warId: war.id, target: 'delta' }, later), /already been called/);
  advanceDiplomacy(world, later, later + 60_000, emit);
  assert.deepEqual(war.defenders, ['beach', 'cliff']);
  assert.deepEqual(war.attackers, ['alder']);
  assert.equal(war.allyCalls.cliff.status, 'joined');
  assert.equal(war.allyCalls.delta.status, 'declined');
});

test('AI allies reconsider once when the original attacker is fighting on home territory', t => {
  const { world, nations, act, emit } = setup();
  delete nations.cliff.owner;
  act('alder', 'proposeAlliance', { target: 'cliff' });
  act('alder', 'proposeAlliance', { target: 'delta' });
  act('delta', 'acceptAlliance', { target: 'alder' });
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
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
  assert.equal(war.allyCalls.delta, undefined);
  advanceDiplomacy(world, warningEnd + 1000, warningEnd + 61_000, emit);
  assert.equal(war.allyCalls.cliff.status, 'joined');
  assert.deepEqual(war.attackers, ['alder', 'cliff']);
  assert.equal(war.allyCalls.cliff.spent, 0);
  assert.equal(rolls, 1);
  advanceDiplomacy(world, warningEnd + 61_000, warningEnd + 150_000, emit);
  assert.equal(rolls, 1);
  assert.equal(world.wars.length, 1);
});

test('alliance age, outreach and influence improve aid odds and offers debit once upon review', t => {
  const { world, nations, act, emit } = setup();
  delete nations.delta.owner;
  act('alder', 'proposeAlliance', { target: 'delta' });
  const pact = world.relations['alder|delta'];
  assert.equal(allianceCloseness(world, pact, start), 25);
  assert.ok(allianceCloseness(world, pact, start + 365 * 24 * hour / 12) > 25);
  act('alder', 'declareWar', { target: 'beach' });
  const funded = nations.alder.influence;
  const [war] = world.wars;
  const offers = () => coalitionAidView(world, war, 'alder').coalitionAid[0].offers;
  const initial = offers();
  assert.deepEqual(initial.map(offer => offer.spend), [0, 10, 20, 30]);
  assert.ok(initial.every((offer, i) => i === 0 || offer.chance > initial[i - 1].chance));
  act('alder', 'strengthenAlliance', { target: 'delta' });
  assert.equal(nations.alder.influence, funded - 10);
  assert.equal(allianceCloseness(world, pact, start), 33);
  assert.ok(offers()[0].chance > initial[0].chance);
  const now = warningEnd + hour;
  world.activeUntil = now + 60_001;
  assert.throws(() => act('alder', 'callAlly', { warId: war.id, target: 'delta', spend: 40 }, now), /valid influence/);
  act('alder', 'callAlly', { warId: war.id, target: 'delta', spend: 30 }, now);
  assert.equal(nations.alder.influence, funded - 10);
  let roll = 0.99;
  t.mock.method(Math, 'random', () => roll);
  advanceDiplomacy(world, now, now + 60_000, emit);
  assert.equal(war.allyCalls.delta.status, 'declined');
  assert.equal(war.allyCalls.delta.spent, 30);
  assert.ok(Math.abs(nations.alder.influence - (funded - 40)) < .01);
  assert.throws(() => act('alder', 'callAlly', { warId: war.id, target: 'delta', spend: 20 }, now + 60_001), /already been called/);
  const retry = now + 60_000 + 7 * 24 * hour / 12;
  world.activeUntil = retry + 60_002;
  world.lastTick = retry;
  assert.equal(offers().length, 4);
  act('alder', 'callAlly', { warId: war.id, target: 'delta', spend: 20 }, retry);
  roll = 0.50;
  advanceDiplomacy(world, retry, retry + 60_000, emit);
  assert.equal(war.allyCalls.delta.status, 'joined');
  assert.equal(pact.goodwill, 14);
  assert.equal(war.allyCalls.delta.spent, 20);
  assert.ok(Math.abs(nations.alder.influence - (funded - 60)) < .01);
  advanceDiplomacy(world, retry + 60_000, retry + 60_001, emit);
  assert.ok(Math.abs(nations.alder.influence - (funded - 60)) < .01);
});

test('an ineligible paid aid request does not spend influence', () => {
  const { world, nations, act, emit } = setup();
  delete nations.delta.owner;
  act('alder', 'proposeAlliance', { target: 'delta' });
  const cost = declarationCost(nations.alder, nations.beach);
  act('alder', 'declareWar', { target: 'beach' });
  const [war] = world.wars;
  act('alder', 'callAlly', { warId: war.id, target: 'delta', spend: 30 }, warningEnd);
  nations.alder.owner = 'different-player';
  world.activeUntil = warningEnd + 60_001;
  advanceDiplomacy(world, warningEnd, warningEnd + 60_000, emit);
  assert.equal(war.allyCalls.delta.status, 'ineligible');
  assert.match(war.allyCalls.delta.reason, /government.*changed/);
  assert.equal(war.allyCalls.delta.spent, undefined);
  assert.ok(Math.abs(nations.alder.influence - (350 - cost)) < .01);
});

test('skirmishes are limited by adjacency and cooldown and leave ownership untouched', () => {
  const { world, nations, act } = setup();
  assert.throws(() => act('alder', 'skirmish', { target: 'delta' }), /neighboring/);
  act('alder', 'skirmish', { target: 'beach' });
  assert.equal(world.wars.length, 0);
  assert.equal(nations.beach.occupiedBy, undefined);
  assert.equal(nations.alder.influence, 348);
  assert.throws(() => act('beach', 'skirmish', { target: 'cliff' }), /stand down/);
  act('beach', 'skirmish', { target: 'cliff' }, start + 6 * hour);
});

test('shared border metadata overrides centroid proximity for skirmishes', () => {
  const { nations, act } = setup();
  nations.alder.neighbors = ['delta'];
  nations.delta.neighbors = ['alder'];
  nations.beach.neighbors = [];
  assert.throws(() => act('alder', 'skirmish', { target: 'beach' }), /neighboring/);
  act('alder', 'skirmish', { target: 'delta' });
});

test('AI diplomacy is occasional and only makes war declarations against unclaimed countries', () => {
  const { world, nations, act, emit, news } = setup();
  nations.alder.owner = null;
  nations.beach.owner = null;
  nations.cliff.owner = null;
  act('alder', 'rival', { target: 'beach' });
  act('alder', 'rival', { target: 'delta' });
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
  assert.equal(nations[world.wars[0].attacker].owner, null);
});

test('unpopular fighting lowers approval and influence', () => {
  const { world, nations, act, emit } = setup();
  nations.alder.happiness = 28;
  nations.alder.approval = 34;
  act('alder', 'declareWar', { target: 'beach' });
  advanceDiplomacy(world, warningEnd, warningEnd + 12 * hour, emit);
  assert.ok(nations.alder.approval < 34);
  assert.ok(nations.alder.happiness < 28);
  assert.ok(nations.alder.influence < 350);
  assert.equal(nations.beach.influence, 350);
});

test('player war declarations leave state untouched if notifications cannot be queued', () => {
  const { world, nations, emit, news } = setup();
  const action = { type: 'declareWar', target: 'beach' };
  assert.throws(() => diplomacyAction(world, nations.alder, action, start, emit, () => {
    throw new Error('Delivery is unavailable');
  }), /Delivery/);
  assert.equal(world.wars.length, 0);
  assert.equal(news.length, 0);
});
