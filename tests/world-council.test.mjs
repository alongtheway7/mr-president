import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, PRESENCE, viewWorld } from '../src/world.mjs';
import { upgradeFeatures } from '../src/features.mjs';
import { incomeBreakdown } from '../src/domestic.mjs';
import { combatPower } from '../src/battle-units.mjs';
import { boost } from '../src/boosts.mjs';
import { realDomesticDeadline } from '../src/clock.mjs';
import { COUNCIL, sanctionBlocker, tallySession } from '../src/features/council.mjs';

const now = Date.UTC(2026, 0, 2);
const day = 86_400_000;
const usa = 'united-states-of-america';
const alice = { id: 'user-alice', email: 'alice@example.test' };
const bob = { id: 'user-bob', email: 'bob@example.test' };
const admin = { id: 'user-admin', email: 'admin@example.test', admin: true };

const run = (world, user, type, fields = {}, at = world.lastTick) =>
  mutate(world, user, { worldId: world.id, type, ...fields }, at, () => 'pending');

function claimed(country = usa) {
  const world = makeWorld(2026, now);
  // Global crises add boosts of their own. strategic-depth.test.mjs covers them.
  world.crises.nextAt = Number.MAX_SAFE_INTEGER;
  run(world, alice, 'claim', { country, leader: 'Alice' });
  return { world, nation: world.nations[country] };
}

// Advances the world while its players keep checking in.
function tick(world, at) {
  for (const nation of Object.values(world.nations)) if (nation.owner) nation.lastSeen = at;
  world.activeUntil = at + PRESENCE;
  advanceWorld(world, at);
}

const close = world => tick(world, world.council.session.closesAt);
const reopen = world => tick(world, world.council.session.opensAt + COUNCIL.cycleMs);

// Sets every AI government's politics so that climate motions are clearly popular or unpopular.
function politics(world, green) {
  for (const nation of Object.values(world.nations)) {
    if (!nation.owner) nation.beliefs = { liberty: green ? 100 : 0, equality: green ? 100 : 0, tradition: 50, nationalism: green ? 0 : 100 };
  }
}

function rivalsOf(world, target) {
  for (const id of world.council.session.seats) {
    if (id === target) continue;
    const countries = [id, target].sort();
    world.relations[countries.join('|')] = { countries, status: 'rival', since: now };
  }
}

// Files a sanctions motion and advances to the session that hears it.
function sanctionsSession(world, user, target) {
  world.nations[user === alice ? usa : 'france'].influence = 100;
  run(world, user, 'councilPropose', { motion: 'sanctions', target });
  close(world);
  reopen(world);
  assert.equal(world.council.session.motion, 'sanctions');
  assert.equal(world.council.session.target, target);
}

test('a new campaign opens a vote and changes nothing before it closes', () => {
  const { world, nation } = claimed();
  const { session } = world.council;
  assert.equal(session.number, 1);
  assert.equal(session.motion, 'climate');
  assert.equal(session.closesAt, now + COUNCIL.votingMs);
  assert.equal(session.seats.length, COUNCIL.majorSeats + COUNCIL.rotatingSeats);
  politics(world, true);
  tick(world, session.closesAt - 60_000);
  assert.equal(world.council.active, null);
  assert.ok(Object.values(world.nations).every(entry => !entry.boosts?.council));
  assert.equal(nation.boosts?.council, undefined);
});

test('upgrading a running campaign seats a council once and leaves progress alone', () => {
  const { world, nation } = claimed();
  delete world.council;
  Object.assign(nation, { treasury: 4321, happiness: 71 });
  assert.equal(upgradeFeatures(world), true);
  assert.equal(world.council.session.opensAt, world.lastTick);
  assert.equal(world.council.active, null);
  assert.equal(nation.treasury, 4321);
  assert.equal(nation.happiness, 71);
  assert.equal(nation.owner, alice.id);
  const seated = world.council.session;
  upgradeFeatures(world);
  assert.equal(world.council.session, seated);
});

test('advancing before an upgrade seats the council without applying anything', () => {
  const { world } = claimed();
  delete world.council;
  tick(world, now + 60_000);
  assert.equal(world.council.session.number, 1);
  assert.equal(world.council.active, null);
});

test('votes carry national weight and committed influence', () => {
  const { world, nation } = claimed();
  nation.influence = 60;
  assert.throws(() => run(world, alice, 'councilVote', { vote: 'maybe' }), /yes or no/);
  assert.throws(() => run(world, alice, 'councilVote', { vote: 'yes', spend: '7' }), /steps of 5/);
  assert.throws(() => run(world, alice, 'councilVote', { vote: 'yes', spend: '55' }), /up to 50/);
  assert.throws(() => run(world, bob, 'councilVote', { vote: 'yes' }), /Claim a country/);
  run(world, alice, 'councilVote', { vote: 'yes' });
  const base = viewWorld(world, alice).features.council.own.weight;
  run(world, alice, 'councilVote', { vote: 'yes', spend: '20' });
  assert.equal(nation.influence, 40);
  assert.equal(viewWorld(world, alice).features.council.own.weight, base + 4);
  assert.throws(() => run(world, alice, 'councilVote', { vote: 'yes' }), /already recorded/);
  assert.throws(() => run(world, alice, 'councilVote', { vote: 'yes', spend: '35' }), /up to 50/);
  nation.influence = 3;
  assert.throws(() => run(world, alice, 'councilVote', { vote: 'yes', spend: '5' }), /need 5 influence/);
  run(world, alice, 'councilVote', { vote: 'no' });
  assert.equal(world.council.session.votes[usa].commit, 20);
  assert.deepEqual(tallySession(world, world.council.session).roll.find(([id]) => id === usa), [usa, 'no', base + 4]);
  assert.throws(() => run(world, alice, 'councilVote', { vote: 'yes' }, world.council.session.closesAt), /Voting has closed/);
});

test('a passed resolution lasts until the following vote and spares quiet AI countries', () => {
  const { world, nation } = claimed();
  politics(world, true);
  const before = incomeBreakdown(nation, world).effective;
  close(world);
  const { active, last } = world.council;
  assert.equal(last.passed, true);
  assert.equal(active.expiresAt, now + COUNCIL.votingMs + COUNCIL.cycleMs);
  assert.equal(boost(nation, 'income'), -.03);
  assert.equal(boost(nation, 'happiness'), 4);
  assert.ok(incomeBreakdown(nation, world).effective < before);
  assert.equal(realDomesticDeadline(world, nation.boosts.council.until), active.expiresAt);
  assert.equal(Object.values(world.nations).filter(entry => entry.boosts?.council).length, 1);
  assert.match(world.news.map(item => item.message).join(), /passed Climate accord/);

  reopen(world);
  assert.equal(world.council.session.number, 2);
  assert.equal(world.council.session.motion, 'science');
  assert.equal(boost(nation, 'happiness'), 4, 'the earlier resolution holds while the next vote is open');
  tick(world, active.expiresAt);
  assert.notEqual(world.council.active?.session, 1);
  assert.equal(boost(nation, 'happiness'), 0);
});

test('a rejected motion has no effect', () => {
  const { world, nation } = claimed();
  politics(world, false);
  close(world);
  assert.equal(world.council.last.passed, false);
  assert.equal(world.council.active, null);
  assert.equal(nation.boosts?.council, undefined);
});

test('a speed change keeps the resolution ending at the same real time', () => {
  const { world, nation } = claimed();
  politics(world, true);
  close(world);
  const { expiresAt } = world.council.active;
  run(world, admin, 'setSpeed', { speed: 96 });
  tick(world, world.lastTick + day);
  assert.equal(boost(nation, 'happiness'), 4);
  assert.equal(Math.round(realDomesticDeadline(world, nation.boosts.council.until)), expiresAt);
  tick(world, expiresAt + 1);
  assert.equal(boost(nation, 'happiness'), 0);
});

test('lobbying costs influence, sends a cable and can turn delegations', () => {
  const { world, nation } = claimed();
  run(world, bob, 'claim', { country: 'france', leader: 'Bob' });
  politics(world, false);
  nation.influence = 100;
  const { seats } = world.council.session;
  const open = seats.filter(id => !world.nations[id].owner);
  // A mildly opposed delegation that one approach can win over.
  const target = world.nations[open[0]];
  Object.assign(target, { beliefs: { liberty: 50, equality: 20, tradition: 50, nationalism: 50 }, economy: 'Mixed economy' });
  for (const key of Object.keys(world.relations)) if (key.includes(target.id)) delete world.relations[key];
  const stanceOf = user => viewWorld(world, user).features.council.seats.find(seat => seat.id === target.id);
  const rivalView = stanceOf(bob);
  const before = stanceOf(alice).stance;
  assert.notEqual(before, 'yes');

  assert.throws(() => run(world, alice, 'councilLobby', { target: 'france', stance: 'yes' }), /ordinary diplomatic cable/);
  const unseated = Object.keys(world.nations).find(id => !seats.includes(id) && !world.nations[id].owner);
  assert.throws(() => run(world, alice, 'councilLobby', { target: unseated, stance: 'yes' }), /seat in this session/);
  assert.throws(() => run(world, alice, 'councilLobby', { target: target.id, stance: 'abstain' }), /yes or no/);
  assert.throws(() => run(world, alice, 'councilLobby', { target: target.id, stance: 'yes', message: 'x'.repeat(281) }), /at most 280/);

  run(world, alice, 'councilLobby', { target: target.id, stance: 'yes', message: 'Think of the coasts.' });
  assert.equal(nation.influence, 100 - COUNCIL.lobbyCost);
  assert.equal(world.cables[0].scope, 'lobby');
  assert.deepEqual(world.cables[0].recipients, [target.id]);
  assert.match(viewWorld(world, alice).cables.items[0].message, /vote yes on Climate accord\. Think of the coasts\./);
  assert.equal(viewWorld(world, bob).cables.items.length, 0);
  assert.equal(stanceOf(alice).lobbied, 'yes');
  assert.notEqual(stanceOf(alice).stance, 'no');
  assert.deepEqual(stanceOf(bob), rivalView, 'others do not see the approach');
  assert.throws(() => run(world, alice, 'councilLobby', { target: target.id, stance: 'no' }), /already lobbied/);

  for (const id of open.slice(1, COUNCIL.lobbyLimit)) run(world, alice, 'councilLobby', { target: id, stance: 'yes' });
  assert.throws(() => run(world, alice, 'councilLobby', { target: open[COUNCIL.lobbyLimit], stance: 'yes' }), /5 delegations/);
  const enemy = open[COUNCIL.lobbyLimit + 1];
  world.wars.push({ id: 'w', attacker: 'france', defender: enemy, attackers: ['france'], defenders: [enemy], status: 'active' });
  assert.throws(() => run(world, bob, 'councilLobby', { target: enemy, stance: 'no' }), /you are fighting/);
  world.wars.length = 0;
  world.nations.france.influence = 2;
  assert.throws(() => run(world, bob, 'councilLobby', { target: open[0], stance: 'no' }), /need 8 influence/);
});

test('a filed motion takes the next session, and nobody holds two in a row', () => {
  const { world, nation } = claimed();
  run(world, bob, 'claim', { country: 'france', leader: 'Bob' });
  nation.influence = 100;
  world.nations.france.influence = 100;
  assert.throws(() => run(world, alice, 'councilPropose', { motion: 'everything' }), /Choose a motion/);
  run(world, alice, 'councilPropose', { motion: 'development' });
  assert.equal(nation.influence, 100 - COUNCIL.proposeCost);
  assert.throws(() => run(world, alice, 'councilPropose', { motion: 'arms' }), /already has a motion/);
  assert.throws(() => run(world, bob, 'councilPropose', { motion: 'development' }), /already waiting/);
  assert.equal(viewWorld(world, bob).features.council.queue[0].by, usa);

  close(world);
  reopen(world);
  assert.equal(world.council.session.motion, 'development');
  assert.equal(world.council.session.by, usa);
  assert.equal(world.council.session.votes[usa].vote, 'yes');
  assert.equal(world.council.queue.length, 0);

  run(world, alice, 'councilPropose', { motion: 'arms' });
  close(world);
  reopen(world);
  assert.equal(world.council.session.by, null, 'the rotating agenda comes between two motions from one government');
  assert.equal(world.council.session.motion, 'science');
  close(world);
  reopen(world);
  assert.equal(world.council.session.motion, 'arms');
  assert.equal(world.council.session.by, usa);
});

test('new leaders, peaceful players and recent targets cannot be named', () => {
  const { world, nation } = claimed();
  run(world, bob, 'claim', { country: 'france', leader: 'Bob' });
  nation.influence = 100;
  const file = target => run(world, alice, 'councilPropose', { motion: 'sanctions', target });
  assert.throws(() => file(usa), /against itself/);
  assert.throws(() => file('nowhere'), /Choose a country/);
  assert.throws(() => file('france'), /new-leader protection/);
  assert.ok(viewWorld(world, alice).features.council.closedTargets.includes('france'));
  tick(world, now + 10 * day);
  assert.throws(() => file('france'), /war it started|own war/);
  assert.equal(nation.influence >= 100, true, 'refusals cost nothing');
  world.council.immune.cuba = world.council.session.number + 1;
  assert.throws(() => file('cuba'), /recently/);
});

test('sanctions need a broad majority and fall only on the named government', () => {
  const { world, nation } = claimed();
  run(world, bob, 'claim', { country: 'france', leader: 'Bob' });
  tick(world, now + 10 * day);
  world.nations.france.influence = 100;
  run(world, bob, 'declareWar', { target: 'cuba' });
  assert.equal(sanctionBlocker(world, 'france', world.council.session.number + 1, world.lastTick), null);
  sanctionsSession(world, alice, 'france');
  const { session } = world.council;
  assert.equal(viewWorld(world, bob).features.council.approaches, 0);
  nation.influence = 100;
  const seat = session.seats.find(id => !world.wars.some(war => war.status !== 'ended' &&
    [...war.attackers, ...war.defenders].includes(id)));
  run(world, alice, 'councilLobby', { target: seat, stance: 'yes' });
  assert.equal(viewWorld(world, bob).features.council.approaches, 1);
  assert.equal(viewWorld(world, alice).features.council.approaches, 0);

  // An evenly split room is not enough.
  const split = { ...session, seats: [], votes: { [usa]: { vote: 'yes', base: 12, commit: 0 }, france: { vote: 'no', base: 10, commit: 0 } } };
  assert.equal(tallySession(world, split).carried, false);

  world.wars = world.wars.filter(war => war.attacker === 'france');
  rivalsOf(world, 'france');
  run(world, alice, 'councilVote', { vote: 'yes', spend: '50' });
  close(world);
  assert.equal(world.council.last.passed, true);
  const france = world.nations.france;
  assert.equal(boost(france, 'income'), -.08);
  assert.equal(boost(france, 'happiness'), -3);
  assert.equal(nation.boosts?.council, undefined);
  assert.equal(Object.values(world.nations).filter(entry => entry.boosts?.council).length, 1);
  assert.throws(() => run(world, alice, 'councilPropose', { motion: 'sanctions', target: 'france' }), /recently/);

  // A different leader who takes over the named country does not inherit the penalty.
  run(world, bob, 'release', { confirm: true });
  const carol = { id: 'user-carol', email: 'carol@example.test' };
  run(world, carol, 'claim', { country: 'france', leader: 'Carol' });
  assert.equal(france.boosts?.council, undefined);
  tick(world, world.lastTick + 60_000);
  assert.equal(france.boosts?.council, undefined);
  // The leader who was named cannot shed it by leaving and returning.
  run(world, carol, 'release', { confirm: true });
  run(world, bob, 'claim', { country: 'france', leader: 'Bob' });
  assert.equal(boost(france, 'income'), -.08);
});

test('a motion lapses when the named country changes hands during the vote', () => {
  const { world, nation } = claimed();
  sanctionsSession(world, alice, 'cuba');
  rivalsOf(world, 'cuba');
  run(world, bob, 'claim', { country: 'cuba', leader: 'Bob' });
  run(world, alice, 'councilVote', { vote: 'yes', spend: '50' });
  nation.influence = 100;
  close(world);
  assert.equal(world.council.last.lapsed, true);
  assert.equal(world.council.last.passed, false);
  assert.equal(world.nations.cuba.boosts?.council, undefined);
});

test('a motion that has become ineligible is refunded instead of heard', () => {
  const { world, nation } = claimed();
  nation.influence = 100;
  run(world, alice, 'councilPropose', { motion: 'sanctions', target: 'cuba' });
  run(world, bob, 'claim', { country: 'cuba', leader: 'Bob' });
  close(world);
  world.council.session.opensAt = world.lastTick - COUNCIL.cycleMs;
  nation.influence = 10;
  tick(world, world.lastTick + 60_000);
  assert.notEqual(world.council.session.motion, 'sanctions');
  assert.equal(world.council.queue.length, 0);
  assert.ok(nation.influence >= 10 + COUNCIL.proposeCost, 'the filing fee is returned');
});

test('the arms accord limits attackers and pays everyone else', () => {
  const { world, nation } = claimed();
  run(world, bob, 'claim', { country: 'france', leader: 'Bob' });
  Object.assign(world.council.session, { motion: 'arms' });
  for (const entry of Object.values(world.nations)) {
    if (!entry.owner) Object.assign(entry, { military: 10, democratic: true, beliefs: { liberty: 50, equality: 50, tradition: 50, nationalism: 0 } });
  }
  tick(world, now + 4 * day);
  world.wars = [{ id: 'w', attacker: usa, defender: 'cuba', attackers: [usa], defenders: ['cuba'], status: 'paused', battleDays: 0,
    progress: 0, defenseProgress: 0, declaredAt: world.lastTick, startsAt: world.lastTick }];
  const strength = combatPower(nation);
  close(world);
  assert.equal(world.council.last.passed, true);
  assert.equal(boost(nation, 'combat'), -.08);
  assert.equal(boost(nation, 'income'), 0);
  assert.ok(combatPower(nation) < strength);
  assert.equal(boost(world.nations.france, 'income'), .04);
  assert.equal(world.nations.cuba.boosts?.council, undefined);
  world.wars = [];
  tick(world, world.lastTick + 60_000);
  assert.equal(boost(nation, 'combat'), 0);
  assert.equal(boost(nation, 'income'), .04);
});

test('a long absence never applies expired results or shortens the next vote', () => {
  const { world, nation } = claimed();
  politics(world, true);
  const later = now + 60 * day;
  tick(world, later);
  assert.equal(world.council.active, null);
  assert.equal(nation.boosts?.council, undefined);
  assert.equal(world.council.session.number, 2);
  assert.equal(world.council.session.opensAt, later);
  assert.equal(world.council.session.closesAt, later + COUNCIL.votingMs);
});

test('regular ticks keep the weekly cadence with bounded state', () => {
  const { world } = claimed();
  for (let at = now + day / 2; at <= now + 100 * day; at += day / 2) tick(world, at);
  const { council } = world;
  assert.equal(council.session.number, 15);
  assert.equal(council.session.opensAt, now + 14 * COUNCIL.cycleMs);
  assert.equal(council.history.length, 8);
  assert.ok(JSON.stringify(council).length < 5000);
  assert.ok(Object.keys(council.immune).length <= 4);
});

test('leaving office withdraws the vote, lobbying and filed motion', () => {
  const { world, nation } = claimed();
  nation.influence = 100;
  const seat = world.council.session.seats[0];
  run(world, alice, 'councilVote', { vote: 'yes' });
  run(world, alice, 'councilLobby', { target: seat, stance: 'yes' });
  run(world, alice, 'councilPropose', { motion: 'arms' });
  run(world, alice, 'claim', { country: 'france', leader: 'Alice', confirm: true });
  assert.deepEqual(world.council.session.votes, {});
  assert.deepEqual(world.council.session.lobbies, []);
  assert.deepEqual(world.council.queue, []);
  assert.equal(viewWorld(world, alice).features.council.own.vote, null);
  run(world, alice, 'councilVote', { vote: 'no' });
  world.nations.france.lastSeen = world.lastTick - 7 * day + 1000;
  advanceWorld(world, world.lastTick + 2000);
  assert.equal(world.nations.france.owner, null);
  assert.deepEqual(world.council.session.votes, {}, 'an inactive government leaves its ballot behind');
});

test('ballots stay secret while voting and views never expose accounts', () => {
  const { world, nation } = claimed();
  run(world, bob, 'claim', { country: 'france', leader: 'Bob' });
  tick(world, now + 10 * day);
  reopen(world);
  nation.influence = 100;
  run(world, alice, 'councilVote', { vote: 'yes', spend: '25' });
  run(world, alice, 'councilLobby', { target: world.council.session.seats[0], stance: 'yes' });
  const other = viewWorld(world, bob).features.council;
  assert.equal(other.own.vote, null);
  assert.ok(other.seats.every(seat => !seat.lobbied));
  assert.ok(!JSON.stringify(other).includes('"commit":25'));
  const visitor = viewWorld(world, null).features.council;
  assert.equal(visitor.own, undefined);
  assert.equal(visitor.last?.roll, undefined);
  run(world, alice, 'councilPropose', { motion: 'sanctions', target: 'cuba' });
  close(world);
  reopen(world);
  for (const user of [alice, bob, null]) {
    const payload = JSON.stringify(viewWorld(world, user).features.council);
    assert.doesNotMatch(payload, /user-|@example|targetOwner/);
    assert.ok(payload.length < 8000, `${payload.length} bytes`);
  }
});
