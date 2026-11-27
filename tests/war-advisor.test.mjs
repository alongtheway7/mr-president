import assert from 'node:assert/strict';
import test from 'node:test';
import { aiPeaceResponse, SUPPORT_ACTIONS } from '../src/diplomacy.mjs';
import warAdvisor, { ADVISOR, adviseWar, refreshAdvice, viewWarAdvice } from '../src/features/war-advisor.mjs';
import { advanceWorld, makeWorld, markPresent, mutate, viewWorld } from '../src/world.mjs';

const hour = 3_600_000;
const now = Date.UTC(2026, 0, 10);

// A war in which nothing calls for advice: even front, content public, no spy points, no allies.
function fixture() {
  const nation = id => ({ id, name: id[0].toUpperCase() + id.slice(1), owner: null, influence: 50, happiness: 60,
    approval: 55, military: 40, income: 100, treasury: 10_000, spyPoints: 0, techLevel: 50 });
  const nations = Object.fromEntries(['home', 'enemy', 'friend', 'cousin', 'other'].map(id => [id, nation(id)]));
  nations.home.owner = 'player';
  const war = {
    id: 'war', attacker: 'home', defender: 'enemy', attackers: ['home'], defenders: ['enemy'], status: 'active',
    declaredAt: now - 48 * hour, startsAt: now - 48 * hour, fightingSince: now - 40 * hour,
    progress: 0, defenseProgress: 0, battleDays: 4, support: { home: 70, enemy: 60 }, supportTrend: { home: 0, enemy: 0 },
    ratings: { home: { readiness: .6 } }, theater: { speed: 0 },
    forces: { home: { remaining: { troops: 100_000, tanks: 100, jets: 50, ships: 0 }, shipsArrive: 0 } },
  };
  const world = { startedAt: now - 100 * hour, startYear: 2026, lastTick: now, nations, wars: [war], relations: {}, players: {} };
  return { world, war, nation: nations.home, nations };
}
const advise = ({ world, war, nation }, at = now) => adviseWar(world, nation, war, at);
const kinds = (setup, at) => advise(setup, at).map(item => item.kind);
const only = (setup, kind) => advise(setup).find(item => item.kind === kind);
const ally = (world, id, goodwill = 0) => {
  world.relations[[id, 'home'].sort().join('|')] = { countries: [id, 'home'].sort(), status: 'allied', since: world.startedAt, goodwill };
};

test('a quiet war calls for no advice, and an ended war gets none', () => {
  const setup = fixture();
  assert.deepEqual(advise(setup), []);
  setup.war.support.home = 20;
  setup.war.status = 'ended';
  assert.deepEqual(advise(setup), []);
});

test('accepting an offer is advised when it keeps what we hold or when we are losing', () => {
  const setup = fixture();
  const { war } = setup;
  war.peaceOfferedBy = 'enemy';
  assert.deepEqual(only(setup, 'accept-peace').action, { type: 'acceptPeace', warId: 'war' });
  // A white peace would give up the ground we are winning.
  war.progress = .45;
  assert.equal(only(setup, 'accept-peace'), undefined);
  war.peaceTerms = { side: 'attackers', count: 2 };
  assert.ok(only(setup, 'accept-peace'));
  war.peaceTerms = { side: 'attackers', count: 1 };
  assert.equal(only(setup, 'accept-peace'), undefined);
  // Their terms take our ground, and we are losing.
  Object.assign(war, { progress: 0, defenseProgress: .25, peaceTerms: { side: 'defenders', count: 1 } });
  assert.match(only(setup, 'accept-peace').reason, /losing/);
  // The front moved back, so the offer could no longer be accepted.
  war.defenseProgress = .1;
  assert.equal(only(setup, 'accept-peace'), undefined);
});

test('only the countries that began a war are advised on peace', () => {
  const setup = fixture();
  const { war, nations } = setup;
  nations.friend.owner = 'friend-player';
  war.attackers.push('friend');
  war.peaceOfferedBy = 'enemy';
  assert.ok(!adviseWar(setup.world, nations.friend, war, now).some(item => item.kind.endsWith('peace')));
});

test('a peace offer is advised from two held sectors with falling support, on terms the AI accepts', () => {
  const setup = fixture();
  const { war, nations } = setup;
  Object.assign(war, { progress: .45, supportTrend: { home: -1 } });
  const item = only(setup, 'offer-peace');
  const { action } = item;
  assert.equal(action.type, 'offerPeace');
  assert.equal(action.terms, 'frontline');
  assert.ok(action.sectors >= 1 && action.sectors <= 2);
  const terms = { side: 'attackers', count: action.sectors, ...(action.clause ? { clause: action.clause } : {}) };
  assert.equal(aiPeaceResponse(war, nations.enemy, terms).accepted, true);
  assert.match(item.title, /keep \d sector/);
  war.supportTrend.home = 0;
  assert.equal(only(setup, 'offer-peace'), undefined);
  Object.assign(war, { progress: .25, supportTrend: { home: -1 } });
  assert.equal(only(setup, 'offer-peace'), undefined, 'one sector is not enough');
  Object.assign(war, { progress: .45, peaceOfferedBy: 'home' });
  assert.equal(only(setup, 'offer-peace'), undefined, 'our offer is already on the table');
});

test('reaching the war aim is enough to advise peace', () => {
  const setup = fixture();
  Object.assign(setup.war, { progress: .25, aim: { motive: 'opening', sectors: 1 } });
  setup.war.support.enemy = 5;
  assert.ok(only(setup, 'offer-peace'));
});

test('no peace offer is advised that the AI would refuse', () => {
  const setup = fixture();
  // An AI government that chose this war holds out until its public support gives way.
  Object.assign(setup.war, { attacker: 'enemy', defender: 'home', attackers: ['enemy'], defenders: ['home'],
    defenseProgress: .45, supportTrend: { home: -1 }, aim: { motive: 'opening', sectors: 3 } });
  assert.equal(only(setup, 'offer-peace'), undefined);
  setup.war.support.enemy = 0;
  assert.ok(only(setup, 'offer-peace'));
});

test('rallying is advised for weak or falling support, with the best affordable plan', () => {
  const setup = fixture();
  const { war, nation } = setup;
  war.support.home = 50;
  assert.equal(only(setup, 'rally').action.type, 'warSupportAction');
  Object.assign(war, { support: { home: 70 }, supportTrend: { home: -2 } });
  assert.match(only(setup, 'rally').reason, /falling/);
  nation.influence = SUPPORT_ACTIONS[0].cost;
  assert.equal(only(setup, 'rally').action.plan, SUPPORT_ACTIONS[0].id, 'only the cheapest plan is affordable');
  nation.influence = 1;
  assert.equal(only(setup, 'rally'), undefined);
  nation.influence = 50;
  war.supportActions = { home: { name: 'National address' } };
  assert.equal(only(setup, 'rally'), undefined);
  delete war.supportActions;
  war.supportTrend.home = 0;
  assert.equal(only(setup, 'rally'), undefined);
});

const stances = setup => advise(setup).filter(item => item.action.type === 'setBattleStance').map(item => item.action.stance);

test('digging in is advised when losing ground or short of readiness', () => {
  const setup = fixture();
  setup.war.theater.speed = -.01;
  assert.deepEqual(stances(setup), ['fortify']);
  setup.war.theater.speed = 0;
  setup.war.ratings.home.readiness = .4;
  assert.deepEqual(stances(setup), ['fortify']);
  setup.war.stances = { home: 'fortify' };
  assert.deepEqual(stances(setup), [], 'a stance already set is never suggested');
  // While digging in is still called for, no other order is suggested in its place.
  setup.war.forces.home.remaining.tanks = 100_000;
  assert.deepEqual(stances(setup), []);
});

test('pressing the assault needs the momentum, readiness and a treasury that covers it', () => {
  const setup = fixture();
  const { war, nation } = setup;
  war.theater.speed = .01;
  war.ratings.home.readiness = .82;
  const [item] = advise(setup);
  assert.equal(item.action.stance, 'assault');
  assert.match(item.reason, /82%/);
  war.ratings.home.readiness = .65;
  assert.deepEqual(stances(setup), []);
  war.ratings.home.readiness = .82;
  nation.treasury = 10;
  assert.deepEqual(stances(setup), []);
  // For the side that is defending, momentum runs the other way.
  nation.treasury = 10_000;
  war.theater.speed = -.01;
  assert.deepEqual(stances(setup), ['fortify']);
});

test('a combined strike suits an equipment-heavy force, and only one order is advised at a time', () => {
  const setup = fixture();
  const { war } = setup;
  war.forces.home.remaining = { troops: 1_000, tanks: 100, jets: 50, ships: 20 };
  assert.deepEqual(stances(setup), ['bombard']);
  war.theater.speed = .01;
  war.ratings.home.readiness = .9;
  assert.deepEqual(stances(setup), ['assault']);
  war.stances = { home: 'assault' };
  assert.deepEqual(stances(setup), []);
});

test('standard operations are advised when the treasury runs low at a costly tempo', () => {
  const setup = fixture();
  setup.nation.treasury = 20;
  assert.deepEqual(stances(setup), []);
  setup.war.stances = { home: 'assault' };
  assert.deepEqual(stances(setup), ['balanced']);
});

test('the closest ally able to join is called', () => {
  const setup = fixture();
  const { world, war } = setup;
  ally(world, 'friend', 5);
  ally(world, 'cousin', 40);
  const item = only(setup, 'call-ally');
  assert.equal(item.action.target, 'cousin');
  assert.equal(item.action.type, 'callAlly');
  war.allyCalls = { cousin: { from: 'home', side: 'attackers', status: 'considering' } };
  assert.equal(only(setup, 'call-ally').action.target, 'friend');
  war.allyCalls.friend = { from: 'home', side: 'attackers', status: 'declined', retryAt: Number.MAX_SAFE_INTEGER };
  assert.equal(only(setup, 'call-ally'), undefined);
});

test('pressure on the enemy home front needs spy points and an unpressured enemy', () => {
  const setup = fixture();
  setup.nation.spyPoints = 8;
  assert.deepEqual(only(setup, 'pressure').action, { type: 'spyPressure', warId: 'war', target: 'enemy' });
  setup.war.supportPressure = { enemy: setup.war.battleDays + 1 };
  assert.equal(only(setup, 'pressure'), undefined);
  setup.war.supportPressure.enemy = setup.war.battleDays;
  assert.ok(only(setup, 'pressure'));
  setup.nation.spyPoints = 7;
  assert.equal(only(setup, 'pressure'), undefined);
});

test('a request for aid is answered with joining or staying out', () => {
  const setup = fixture();
  const { world, war, nations } = setup;
  Object.assign(war, { attacker: 'friend', attackers: ['friend'] });
  ally(world, 'friend');
  assert.deepEqual(advise(setup), []);
  war.allyCalls = { home: { from: 'friend', side: 'attackers', status: 'considering' } };
  assert.deepEqual(advise(setup).map(item => item.action), [{ type: 'joinWar', warId: 'war', side: 'attackers' }]);
  nations.home.happiness = 30;
  assert.deepEqual(advise(setup).map(item => item.action.type), ['declineAlly']);
  nations.home.happiness = 60;
  war.defenseProgress = .6;
  assert.match(advise(setup)[0].reason, /losing badly/);
  war.defenseProgress = 0;
  nations.home.occupiedBy = 'other';
  assert.equal(advise(setup)[0].action.type, 'declineAlly');
  delete nations.home.occupiedBy;
  // Joining must wait out another player's warning day, so there is nothing to answer yet.
  nations.enemy.owner = 'enemy-player';
  Object.assign(war, { requiresPlayerWarning: false, declaredAt: now - hour });
  assert.deepEqual(advise(setup), []);
});

test('the queue keeps the three most urgent suggestions in order and stays still until they change', () => {
  const setup = fixture();
  const { world, war, nation } = setup;
  Object.assign(war, { progress: .45, supportTrend: { home: -1 }, ratings: { home: { readiness: .4 } } });
  nation.spyPoints = 20;
  ally(world, 'friend');
  assert.deepEqual(kinds(setup), ['offer-peace', 'rally', 'fortify', 'call-ally', 'pressure']);
  const state = refreshAdvice(world, nation, war, now);
  assert.equal(state.items.length, ADVISOR.queue);
  assert.deepEqual(state.items.map(item => item.kind), ['offer-peace', 'rally', 'fortify']);
  const first = structuredClone(state.items);
  war.ratings.home.readiness = .3;
  assert.deepEqual(refreshAdvice(world, nation, war, now + hour).items, first);
  war.supportActions = { home: { name: 'National address' } };
  const next = refreshAdvice(world, nation, war, now + 2 * hour);
  assert.deepEqual(next.items.map(item => item.kind), ['offer-peace', 'fortify', 'call-ally']);
  assert.deepEqual(next.items.map(item => item.createdAt), [now, now, now + 2 * hour]);
});

test('a new government does not inherit its predecessor’s advice', () => {
  const setup = fixture();
  const { world, war, nation } = setup;
  war.support.home = 30;
  const state = refreshAdvice(world, nation, war, now);
  state.denied.pressure = now + hour;
  state.log.push({ title: 'Old decision', result: 'denied' });
  nation.owner = 'successor';
  const fresh = refreshAdvice(world, nation, war, now);
  assert.deepEqual([fresh.owner, fresh.log, fresh.denied], ['successor', [], {}]);
});

// The same rules in a real campaign, through the actions a player sends.
const player = { id: 'player', email: 'player@example.test' };
const rival = { id: 'rival', email: 'rival@example.test' };
const US = 'united-states-of-america';
const start = Date.UTC(2026, 0, 1);

function campaign() {
  const world = makeWorld(2026, start);
  const act = (type, at, fields = {}, who = player) => mutate(world, who, { worldId: world.id, type, ...fields }, at, () => 'queued');
  act('claim', start, { country: US, leader: 'President' });
  act('declareWar', start, { target: 'russia' });
  const war = world.wars[0];
  const nation = world.nations[US];
  nation.influence = 100;
  nation.spyPoints = 30;
  markPresent(world, player, start);
  const view = () => viewWorld(world, player).world.wars.find(entry => entry.id === war.id).advice;
  const queued = kind => war.advice[US].items.find(item => item.kind === kind);
  const accept = (item, at = start) => act('acceptAdvice', at, { warId: war.id, adviceId: item.id });
  const deny = (item, at = start) => act('denyAdvice', at, { warId: war.id, adviceId: item.id });
  return { world, war, nation, act, view, queued, accept, deny };
}

test('advice appears with the declaration and only its government sees it', () => {
  const { world, view } = campaign();
  assert.ok(view().items.length);
  assert.ok(view().items.every(item => item.title && item.reason && item.cost && !item.action));
  assert.equal(viewWorld(world, null).world.wars[0].advice, undefined);
  mutate(world, rival, { worldId: world.id, type: 'claim', country: 'canada', leader: 'Neighbour' }, start);
  assert.equal(viewWorld(world, rival).world.wars[0].advice, undefined);
  assert.ok(!JSON.stringify(viewWorld(world, rival)).includes(view().items[0].id));
});

test('accepting advice runs the real action, charges its cost and logs it', () => {
  const { war, nation, view, queued, accept } = campaign();
  const item = queued('pressure');
  accept(item);
  assert.equal(nation.spyPoints, 22);
  assert.ok(war.supportPressure.russia > 0);
  assert.equal(view().log[0].result, 'accepted');
  assert.equal(view().log[0].title, item.title);
  assert.ok(!view().items.some(entry => entry.kind === 'pressure'));
  assert.throws(() => accept(item), /out of date/);
});

test('denying advice rests that kind for six hours', () => {
  const { world, nation, war, view, queued, deny } = campaign();
  deny(queued('pressure'));
  assert.equal(view().log[0].result, 'denied');
  assert.equal(nation.spyPoints, 30);
  assert.equal(war.advice[US].denied.pressure, start + ADVISOR.cooldown);
  assert.ok(!adviseWar(world, nation, war, start + ADVISOR.cooldown - 1).some(item => item.kind === 'pressure'));
  assert.ok(adviseWar(world, nation, war, start + ADVISOR.cooldown).some(item => item.kind === 'pressure'));
});

test('a suggestion overtaken by events is refused and nothing is charged', () => {
  const { war, nation, queued, accept } = campaign();
  const item = queued('pressure');
  war.supportPressure = { russia: war.battleDays + 5 };
  assert.throws(() => accept(item), /out of date/);
  assert.equal(nation.spyPoints, 30);
});

test('a refused action is logged as failed, rests that kind and charges nothing', () => {
  const { nation, view, queued, accept } = campaign();
  const item = queued('pressure');
  nation.spyPoints = 0;
  accept(item);
  const [entry] = view().log;
  assert.equal(entry.result, 'failed');
  assert.match(entry.message, /spy points/);
  assert.ok(!view().items.some(queue => queue.kind === 'pressure'));
  assert.equal(nation.spyPoints, 0);
});

test('a new peace offer clears an earlier refusal to accept', () => {
  const world = makeWorld(2026, start);
  const queue = () => 'queued';
  const act = (who, type, at, fields = {}) => mutate(world, who, { worldId: world.id, type, ...fields }, at, queue);
  act(player, 'claim', start, { country: US, leader: 'President' });
  act(rival, 'claim', start, { country: 'mexico', leader: 'Neighbour' });
  delete world.relations[`mexico|${US}`];
  delete world.players[player.id].shield;
  delete world.nations[US].shieldUntil;
  delete world.players[rival.id].shield;
  delete world.nations.mexico.shieldUntil;
  world.nations[US].influence = 100;
  act(player, 'declareWar', start, { target: 'mexico' });
  const war = world.wars[0];
  act(rival, 'offerPeace', start + 1000, { warId: war.id });
  markPresent(world, player, start + 1000);
  const first = war.advice[US].items.find(item => item.kind === 'accept-peace');
  act(player, 'denyAdvice', start + 2000, { warId: war.id, adviceId: first.id });
  assert.ok(!war.advice[US].items.some(item => item.kind === 'accept-peace'));
  act(rival, 'offerPeace', start + 3000, { warId: war.id });
  markPresent(world, player, start + 3000);
  const second = war.advice[US].items.find(item => item.kind === 'accept-peace');
  assert.notEqual(second.id, first.id);
  act(player, 'acceptAdvice', start + 4000, { warId: war.id, adviceId: second.id });
  assert.equal(war.status, 'ended');
  assert.equal(war.result, 'peace');
  const advice = viewWorld(world, player).world.wars[0].advice;
  assert.deepEqual(advice.items, []);
  assert.equal(advice.log[0].result, 'accepted');
});

test('the world tick keeps advice current without a visit', () => {
  const { world, war } = campaign();
  delete war.advice;
  advanceWorld(world, start + 60_000);
  assert.ok(war.advice[US].items.length);
});

// Idle mode, driven through the feature's own hooks.
function idle() {
  const setup = fixture();
  const { world, war, nation } = setup;
  nation.spyPoints = 20;
  war.support.home = 40;
  const ctx = at => ({ now: at, virtualNow: at, emit() {} });
  const tick = at => warAdvisor.advance(world, ctx(at));
  const toggle = (enabled, at) => warAdvisor.actions.advisorAuto(world, nation, { enabled }, ctx(at));
  const log = () => war.advice.home.log.map(entry => [entry.kind, entry.result, Boolean(entry.auto)]);
  tick(now);
  return { ...setup, tick, toggle, log };
}
const after = ADVISOR.autoAfter;

test('the advisor does nothing on its own unless the player allows it', () => {
  const { world, nation, war, tick, log } = idle();
  assert.deepEqual(warAdvisor.view(world, nation), { auto: false });
  tick(now + 5 * after);
  assert.deepEqual(log(), []);
  assert.equal(nation.spyPoints, 20);
  assert.ok(viewWarAdvice(world, war, nation).items.every(item => !item.autoAt));
});

test('once allowed, steps unanswered for 30 minutes are accepted and logged as automatic', () => {
  const { world, nation, war, tick, toggle, log } = idle();
  toggle('true', now + after);
  assert.deepEqual(warAdvisor.view(world, nation), { auto: true });
  assert.ok(viewWarAdvice(world, war, nation).items.every(item => item.autoAt === now + 2 * after));
  // The wait before the setting was switched on does not count.
  tick(now + 2 * after - 1);
  assert.deepEqual(log(), []);
  tick(now + 2 * after);
  assert.deepEqual(log().sort(), [['pressure', 'accepted', true], ['rally', 'accepted', true]]);
  assert.equal(nation.spyPoints, 12);
  assert.ok(nation.influence < 50);
  assert.ok(war.supportActions.home);
});

test('peace and joining a war are never decided by the advisor', () => {
  const { world, war, nation, tick, toggle, log } = idle();
  Object.assign(war, { peaceOfferedBy: 'enemy', progress: 0, defenseProgress: .45 });
  war.peaceTerms = { side: 'defenders', count: 2 };
  nation.spyPoints = 0;
  war.support.home = 80;
  toggle(true, now);
  tick(now + 1);
  tick(now + 10 * after);
  assert.equal(war.status, 'active');
  assert.deepEqual(log(), []);
  assert.deepEqual(war.advice.home.items.map(item => item.kind), ['accept-peace']);
  assert.equal(viewWarAdvice(world, war, nation).items[0].autoAt, undefined);

  Object.assign(war, { attacker: 'friend', attackers: ['friend'], peaceOfferedBy: undefined, advice: undefined,
    allyCalls: { home: { from: 'friend', side: 'attackers', status: 'considering' } } });
  ally(world, 'friend');
  tick(now + 11 * after);
  tick(now + 20 * after);
  assert.deepEqual(war.advice.home.items.map(item => item.kind), ['aid']);
  assert.deepEqual(war.attackers, ['friend']);
  assert.equal(war.allyCalls.home.status, 'considering');
});

test('switching the setting off, or leaving office, stops the advisor', () => {
  const { world, nation, tick, toggle, log } = idle();
  toggle(true, now);
  toggle('false', now + 1);
  tick(now + 2 * after);
  assert.deepEqual(log(), []);
  toggle(true, now);
  warAdvisor.release(world, nation);
  assert.deepEqual(warAdvisor.view(world, nation), { auto: false });
});

test('the world tick acts for an absent player who allowed it', () => {
  const { world, war, act, view } = campaign();
  act('advisorAuto', start, { enabled: 'true' });
  assert.equal(viewWorld(world, player).features.warAdvisor.auto, true);
  assert.ok(view().items.some(item => item.autoAt === start + ADVISOR.autoAfter));
  world.players[player.id].advisorAuto.since -= ADVISOR.autoAfter;
  for (const item of war.advice[US].items) item.createdAt -= ADVISOR.autoAfter;
  advanceWorld(world, start + 60_000);
  assert.ok(view().log.some(entry => entry.auto && entry.result === 'accepted'));
});
