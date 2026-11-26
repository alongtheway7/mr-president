import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';
import { upgradeFeatures } from '../src/features.mjs';
import { boost, setBoost } from '../src/boosts.mjs';
import { isShielded, SHIELD_DAYS } from '../src/features/protection.mjs';
import { detectionChance, ESPIONAGE, OPERATIONS, successChance } from '../src/features/espionage.mjs';

const now = Date.UTC(2026, 0, 2);
const hour = 3_600_000;
const day = 24 * hour;
const gameDay = 2 * hour;
const countries = ['united-states-of-america', 'cuba', 'china', 'france'];
const players = countries.map((_, i) => ({ id: `user-${i}`, email: `p${i}@example.test`, name: `P${i}` }));
const run = (world, player, type, fields = {}, at = now) =>
  mutate(world, player, { worldId: world.id, type, ...fields }, at, () => 'pending');

// Player i holds countries[i]. Protection is removed unless a test is about it.
function setup({ count = 2, protectedLeaders = false } = {}) {
  const world = makeWorld(2026, now);
  const nations = players.slice(0, count).map((player, i) => {
    run(world, player, 'claim', { country: countries[i], leader: `Leader ${i}` });
    const nation = world.nations[countries[i]];
    Object.assign(nation, { spyPoints: 60, influence: 200, nextBillAt: Number.MAX_SAFE_INTEGER });
    if (!protectedLeaders) {
      delete nation.shieldUntil;
      world.players[player.id].shield.until = 0;
    }
    return nation;
  });
  return { world, nations };
}

function rolls(t, ...values) {
  t.mock.method(Math, 'random', () => values.length ? values.shift() : .999);
}

const espionage = (world, player) => viewWorld(world, player).features.espionage;
const ownView = (world, player) => {
  const view = viewWorld(world, player);
  return view.world.nations.find(nation => nation.id === view.nationId);
};

test('a new leader cannot be declared on until protection runs out', () => {
  const { world, nations: [, cuba] } = setup({ protectedLeaders: true });
  assert.equal(cuba.shieldUntil, now + SHIELD_DAYS * day);
  assert.ok(SHIELD_DAYS >= 5 && SHIELD_DAYS <= 7);
  // The second leader attacks no one; the first loses protection by attacking an AI country.
  assert.throws(() => run(world, players[0], 'declareWar', { target: 'cuba' }), /new-leader protection/);
  assert.equal(world.wars.length, 0);
  assert.equal(isShielded(world, world.nations[countries[0]], now), true, 'a refused attack keeps protection');
  const visitor = viewWorld(world, null).features.protection;
  assert.equal(visitor.until, null);
  assert.deepEqual(visitor.shielded.map(entry => entry.id).sort(), ['cuba', countries[0]]);
  assert.ok(!JSON.stringify(visitor).includes('user-'));
  assert.equal(viewWorld(world, players[1]).features.protection.until, cuba.shieldUntil);

  const later = now + SHIELD_DAYS * day + hour;
  advanceWorld(world, later);
  assert.equal(cuba.shieldUntil, undefined);
  world.nations[countries[0]].influence = 200;
  run(world, players[0], 'declareWar', { target: 'cuba' }, later);
  assert.equal(world.wars.length, 1);
});

test('attacking ends protection for good, through release, reclaim and a change of country', () => {
  const { world, nations: [usa] } = setup({ protectedLeaders: true });
  run(world, players[0], 'declareWar', { target: 'jamaica' });
  assert.equal(usa.shieldUntil, undefined);
  assert.equal(world.players['user-0'].shield.until, now);
  run(world, players[0], 'claim', { country: 'france', leader: 'Again', confirm: true }, now + 1000);
  assert.equal(world.nations.france.shieldUntil, undefined);
  run(world, players[0], 'release', { confirm: true }, now + 2000);
  run(world, players[0], 'claim', { country: 'china', leader: 'Third' }, now + 3000);
  assert.equal(world.nations.china.shieldUntil, undefined);
});

test('changing country carries only the remaining protection, never a new window', () => {
  const { world, nations: [usa] } = setup({ count: 1, protectedLeaders: true });
  const original = usa.shieldUntil;
  run(world, players[0], 'claim', { country: 'france', leader: 'Mover', confirm: true }, now + day);
  assert.equal(usa.shieldUntil, undefined);
  assert.equal(world.nations.france.shieldUntil, original);
  run(world, players[0], 'release', { confirm: true }, now + 2 * day);
  run(world, players[0], 'claim', { country: 'china', leader: 'Late' }, now + 8 * day);
  assert.equal(world.nations.china.shieldUntil, undefined);
});

test('inactivity release does not renew protection', () => {
  const { world, nations: [usa] } = setup({ count: 1, protectedLeaders: true });
  advanceWorld(world, now + 20 * day);
  assert.equal(usa.owner, null);
  assert.equal(usa.shieldUntil, undefined);
  run(world, players[0], 'claim', { country: usa.id, leader: 'Back' }, now + 20 * day);
  assert.equal(usa.shieldUntil, undefined);
});

test('joining a war on either side ends protection', () => {
  const { world, nations: [usa] } = setup({ count: 1, protectedLeaders: true });
  world.activeUntil = now + day;
  world.wars.unshift({
    id: 'w', attacker: 'jamaica', defender: 'haiti', attackers: ['jamaica'], defenders: ['haiti'], declaredAt: now - hour,
    startsAt: now - hour, status: 'active', progress: 0, defenseProgress: 0, battleDays: 0,
  });
  world.relations[[usa.id, 'haiti'].sort().join('|')] = { countries: [usa.id, 'haiti'].sort(), status: 'allied', since: now };
  run(world, players[0], 'joinWar', { warId: 'w', side: 'defenders' }, now + 1000);
  assert.equal(isShielded(world, usa, now + 1000), false);
  advanceWorld(world, now + 61_000);
  assert.equal(usa.shieldUntil, undefined);
  assert.equal(world.players['user-0'].shield.until, now + 61_000);
});

test('leaders already in a running campaign receive no protection and keep their wars', () => {
  const { world, nations: [usa] } = setup();
  run(world, players[0], 'declareWar', { target: 'cuba' });
  delete world.protectionSeeded;
  for (const player of Object.values(world.players)) delete player.shield;
  const wars = structuredClone(world.wars);
  assert.equal(upgradeFeatures(world), true);
  assert.equal(upgradeFeatures(world), false);
  assert.deepEqual(world.wars, wars);
  assert.equal(usa.shieldUntil, undefined);
  run(world, players[0], 'release', { confirm: true });
  run(world, players[0], 'claim', { country: 'france', leader: 'Veteran' });
  assert.equal(world.nations.france.shieldUntil, undefined);
  run(world, players[2], 'claim', { country: 'china', leader: 'Newcomer' });
  assert.equal(world.nations.china.shieldUntil, now + SHIELD_DAYS * day);
});

test('operations are refused against AI, self, allies, enemies, protected and absent leaders', () => {
  const { world, nations: [usa, cuba] } = setup();
  const order = (target, plan = 'propaganda', at = now) => run(world, players[0], 'espionageLaunch', { target, plan }, at);
  assert.throws(() => order('france'), /another player/);
  assert.throws(() => order(usa.id), /another player/);
  assert.throws(() => order('__proto__'), /another player/);
  assert.throws(() => order(cuba.id, 'toString'), /covert operation/);
  const key = [usa.id, cuba.id].sort().join('|');
  world.relations[key] = { countries: key.split('|'), status: 'allied', since: now };
  assert.throws(() => order(cuba.id), /End the alliance/);
  delete world.relations[key];
  cuba.shieldUntil = now + day;
  cuba.shieldSince = now;
  assert.throws(() => order(cuba.id), /new-leader protection/);
  delete cuba.shieldUntil;
  cuba.lastSeen = now - ESPIONAGE.absentHours * hour - 1;
  assert.throws(() => order(cuba.id), /cannot be targeted right now/);
  cuba.lastSeen = now;
  assert.throws(() => order(cuba.id, 'election'), /No election campaign/);
  usa.spyPoints = 3;
  assert.throws(() => order(cuba.id), /spy points/);
  usa.spyPoints = 60;
  run(world, players[0], 'declareWar', { target: cuba.id });
  assert.throws(() => order(cuba.id), /at war/);
  assert.equal(usa.spyPoints, 60);
  assert.equal(world.players['user-0'].espionage?.mission, undefined);
});

test('ordering an operation ends the sponsor’s protection', () => {
  const { world, nations: [usa, cuba] } = setup({ protectedLeaders: true });
  delete cuba.shieldUntil;
  run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'propaganda' });
  assert.equal(usa.shieldUntil, undefined);
  assert.equal(world.players['user-0'].shield.until, now);
});

test('an uncaught operation damages the target without ever naming the sponsor', t => {
  const { world, nations: [usa, cuba] } = setup();
  cuba.projects = [{ id: 'infrastructure', name: 'Infrastructure', endsAt: now + 5 * gameDay }];
  run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'sabotage' });
  assert.equal(usa.spyPoints, 60 - OPERATIONS.sabotage.cost);
  const waiting = viewWorld(world, players[1]);
  assert.deepEqual(waiting.features.espionage.incidents, []);
  assert.ok(!JSON.stringify(waiting).includes('"hits"'));
  assert.equal(espionage(world, players[0]).mission.endsAt, now + gameDay);
  assert.throws(() => run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'propaganda' }), /in the field/);

  const news = world.news.length;
  const influence = usa.influence;
  rolls(t, 0, .999);
  advanceWorld(world, now + gameDay);
  assert.equal(cuba.projects[0].endsAt, now + (5 + ESPIONAGE.delayDays) * gameDay);
  assert.equal(world.news.slice(0, world.news.length - news).filter(entry => /covert/.test(entry.message)).length, 0);
  assert.ok(usa.influence >= influence);
  const [incident] = espionage(world, players[1]).incidents;
  assert.match(incident.message, /source is unknown/);
  assert.ok(!Object.hasOwn(incident, 'sponsor'));
  const target = viewWorld(world, players[1]);
  const traces = JSON.stringify([ownView(world, players[1]), target.features.espionage.incidents, target.features.espionage.reports]);
  assert.ok(!traces.includes(usa.id) && !traces.includes(usa.name) && !traces.includes('user-0'));
  const report = espionage(world, players[0]).reports[0];
  assert.deepEqual([report.success, report.caught], [true, false]);
  // Third parties learn nothing about the operation.
  assert.deepEqual(espionage(world, players[2]), null);
  assert.ok(!JSON.stringify(viewWorld(world, null)).includes(report.message));
});

test('a sabotaged project is never delayed twice, and a quiet worksite yields nothing', t => {
  const { world, nations: [usa, cuba] } = setup();
  cuba.projects = [{ id: 'schools', name: 'Schools', endsAt: now + 4 * gameDay, sabotaged: true }];
  run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'sabotage' });
  rolls(t, 0, .999);
  advanceWorld(world, now + gameDay);
  assert.equal(cuba.projects[0].endsAt, now + 4 * gameDay);
  assert.equal(espionage(world, players[0]).reports[0].success, false);
  assert.equal(cuba.espionageIncidents, undefined);
  assert.equal(usa.spyPoints < 60, true);
});

test('a caught operation names the sponsor to the target and costs the sponsor', t => {
  const { world, nations: [usa, cuba] } = setup();
  run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'propaganda' });
  advanceWorld(world, now + gameDay - 60_000);
  const before = { influence: usa.influence, approval: usa.approval, target: cuba.approval };
  rolls(t, .999, 0);
  advanceWorld(world, now + gameDay);
  assert.ok(before.influence - usa.influence > ESPIONAGE.caughtInfluence - 1);
  assert.ok(before.approval - usa.approval > ESPIONAGE.caughtApproval - 1);
  assert.ok(Math.abs(cuba.approval - before.target) < 1, 'a failed operation does no damage');
  const [incident] = espionage(world, players[1]).incidents;
  assert.equal(incident.sponsor, usa.id);
  assert.match(incident.message, new RegExp(usa.name));
  assert.match(world.news[0].message, /exposed a covert propaganda operation/);
});

test('approval damage is bounded and propaganda never stacks', t => {
  const { world, nations: [, cuba] } = setup({ count: 3 });
  cuba.approval = ESPIONAGE.approvalFloor + 2;
  run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'propaganda' });
  rolls(t, 0, .999);
  advanceWorld(world, now + gameDay);
  assert.ok(cuba.approval >= ESPIONAGE.approvalFloor);
  assert.equal(boost(cuba, 'approval'), -4);
  assert.throws(() => run(world, players[2], 'espionageLaunch', { target: cuba.id, plan: 'propaganda' }, now + gameDay), /cannot be targeted/);
  advanceWorld(world, now + (2 + ESPIONAGE.moodDays) * gameDay);
  assert.equal(boost(cuba, 'approval'), 0);
});

test('limits on a target are shared across sponsors and survive changes of country', () => {
  const { world, nations: [usa, cuba, china] } = setup({ count: 4 });
  const order = (i, target, plan, at) => run(world, players[i], 'espionageLaunch', { target, plan }, at);
  order(0, cuba.id, 'propaganda', now);
  order(2, cuba.id, 'sabotage', now);
  assert.throws(() => order(3, cuba.id, 'sabotage', now), /cannot be targeted/);
  assert.equal(espionage(world, players[3]).targets.find(entry => entry.id === cuba.id).blocked.propaganda,
    'That government cannot be targeted right now.');
  // Switching countries does not reset the sponsor's own cooldown.
  run(world, players[0], 'claim', { country: 'japan', leader: 'New', confirm: true }, now + 25 * hour);
  world.nations.japan.spyPoints = 60;
  cuba.lastSeen = now + 25 * hour;
  assert.equal(usa.espionageIncidents, undefined);
  assert.throws(() => order(0, cuba.id, 'sabotage', now + 25 * hour), /needs time to recover/);
  // The shared window has passed, but the same kind of operation is still resting.
  china.lastSeen = now + 25 * hour;
  world.nations.france.spyPoints = 60;
  assert.throws(() => order(3, cuba.id, 'propaganda', now + 25 * hour), /cannot be targeted/);
  cuba.lastSeen = now + 49 * hour;
  order(3, cuba.id, 'propaganda', now + 49 * hour);
});

test('election interference needs an open campaign and works once per election', t => {
  const { world, nations: [, cuba, china] } = setup({ count: 3 });
  const polling = now + 28 * gameDay;
  Object.assign(cuba, { democratic: true, nextElectionAt: polling, approval: 60 });
  run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'election' });
  rolls(t, 0, .999);
  advanceWorld(world, now + gameDay);
  assert.ok(cuba.approval < 53);
  assert.equal(cuba.boosts.espionageElection.until, polling);

  // The shared limits have expired, but this election has already been interfered with.
  const later = now + ESPIONAGE.repeatHours * hour + hour;
  advanceWorld(world, later);
  cuba.lastSeen = later;
  china.spyPoints = 60;
  const order = () => run(world, players[2], 'espionageLaunch', { target: cuba.id, plan: 'election' }, later);
  assert.equal(cuba.nextElectionAt, polling);
  assert.throws(order, /cannot be targeted right now/);

  // An election called early ends the interference, and the next campaign is a new one.
  cuba.nextElectionAt = later + 10 * gameDay;
  advanceWorld(world, later + 60_000);
  assert.equal(cuba.boosts?.espionageElection, undefined);
  order();
});

test('counterintelligence lowers success and raises detection', () => {
  const { world, nations: [usa, cuba] } = setup();
  const base = [successChance(usa, cuba, 'sabotage', now), detectionChance(usa, cuba, true, now)];
  run(world, players[1], 'espionageDefense', { level: 'guarded' });
  assert.ok(successChance(usa, cuba, 'sabotage', now) < base[0]);
  assert.ok(detectionChance(usa, cuba, true, now) > base[1]);
  assert.throws(() => run(world, players[1], 'espionageDefense', { level: 'guarded' }), /already at that alert/);
  run(world, players[1], 'espionageDefense', { level: 'maximum' });
  assert.throws(() => run(world, players[1], 'espionageDefense', { level: 'guarded' }), /already at that alert/);
  assert.throws(() => run(world, players[1], 'espionageDefense', { level: 'constructor' }), /alert level/);
  assert.equal(espionage(world, players[1]).alert.until, now + ESPIONAGE.alertDays * gameDay);
  const guarded = successChance(usa, cuba, 'sabotage', now);
  setBoost(cuba, 'test', { counterIntel: 20 });
  assert.ok(successChance(usa, cuba, 'sabotage', now) < guarded);
  assert.equal(espionage(world, players[0]).odds.sabotage, OPERATIONS.sabotage.chance, 'defenses stay secret');
  advanceWorld(world, now + (ESPIONAGE.alertDays + 1) * gameDay);
  assert.equal(cuba.counterAlert, undefined);
});

test('an operation is refunded when the target leaves or war breaks out', () => {
  for (const change of ['release', 'war']) {
    const { world, nations: [usa, cuba] } = setup();
    run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'propaganda' });
    if (change === 'release') run(world, players[1], 'release', { confirm: true });
    else run(world, players[1], 'declareWar', { target: usa.id });
    advanceWorld(world, now + gameDay);
    assert.equal(usa.spyPoints, 60);
    assert.equal(espionage(world, players[0]).reports[0].cancelled, true);
    assert.deepEqual(world.players['user-1'].espionage.hits, []);
    assert.equal(cuba.boosts?.espionagePropaganda, undefined);
  }
});

test('a long absence resolves safely and release clears espionage state', t => {
  const { world, nations: [usa, cuba] } = setup();
  run(world, players[0], 'espionageLaunch', { target: cuba.id, plan: 'propaganda' });
  advanceWorld(world, now + 5 * day);
  assert.equal(espionage(world, players[0]).reports[0].cancelled, true, 'nothing is done to a long-absent leader');
  assert.equal(cuba.boosts?.espionagePropaganda, undefined);

  const fresh = setup();
  run(fresh.world, players[0], 'espionageLaunch', { target: 'cuba', plan: 'propaganda' });
  rolls(t, 0, 0);
  advanceWorld(fresh.world, now + day);
  run(fresh.world, players[1], 'espionageDefense', { level: 'guarded' }, now + day);
  run(fresh.world, players[1], 'release', { confirm: true }, now + day);
  run(fresh.world, players[0], 'release', { confirm: true }, now + day);
  for (const nation of [fresh.nations[0], fresh.nations[1]]) {
    assert.equal(nation.espionageIncidents, undefined);
    assert.equal(nation.counterAlert, undefined);
    assert.equal(nation.boosts?.espionagePropaganda, undefined);
  }
  assert.equal(fresh.world.players['user-0'].espionage.reports, undefined);
  assert.equal(usa.owner, 'user-0');
});
