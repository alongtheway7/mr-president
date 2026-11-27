import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, PRESENCE, viewWorld } from '../src/world.mjs';
import { aiPeaceResponse, declarationBlocker } from '../src/diplomacy.mjs';
import { addAggression, AI_WAR, aggressionOf, COALITION, declarationAggression, openToAttack, planAiWar,
  REPUTATION, threatsAgainst } from '../src/features/reputation.mjs';

const hour = 3_600_000;
const day = 24 * hour;
const start = Date.UTC(2026, 0, 2);
const player = { id: 'p1', email: 'p1@example.test' };
const usa = 'united-states-of-america';

const run = (world, type, fields = {}, at = world.lastTick, queue = () => 'pending') =>
  mutate(world, player, { worldId: world.id, type, ...fields }, at, queue);

// A claimed country without new-leader protection.
function claimed(country) {
  const world = makeWorld(2026, start);
  world.crises.nextAt = Number.MAX_SAFE_INTEGER;
  run(world, 'claim', { country, leader: 'Tester' });
  const nation = world.nations[country];
  world.players[player.id].shield = { until: 0 };
  delete nation.shieldUntil;
  delete nation.shieldSince;
  Object.assign(nation, { influence: 500, treasury: nation.income * 200, nextBillAt: Number.MAX_SAFE_INTEGER });
  return { world, nation };
}

// Advances while the player keeps checking in.
function tick(world, at, queue) {
  for (const nation of Object.values(world.nations)) if (nation.owner) nation.lastSeen = at;
  world.activeUntil = at + PRESENCE;
  advanceWorld(world, at, queue);
}

function runUntil(world, end, step = 6 * hour) {
  for (let at = world.lastTick + step; world.lastTick < end; at += step) tick(world, Math.min(at, end));
}

// Brings the world to the first review, a few days on, at which an AI government decides to attack.
function reviewWithAttack(world, nation, from = start + 2 * day) {
  for (let at = from; at < from + 400 * day; at += hour) {
    nation.lastSeen = at - hour;
    const plan = planAiWar(world, at, (attacker, target) => !declarationBlocker(world, attacker, target, at));
    if (!plan) continue;
    world.lastTick = at - 60_000;
    world.nextAiDiplomacyAt = at - 1;
    world.activeUntil = at + PRESENCE;
    return { at, plan };
  }
  throw new Error('No AI government ever attacked.');
}

function attacked(country = 'mongolia') {
  const { world, nation } = claimed(country);
  const { at, plan } = reviewWithAttack(world, nation);
  const mail = [];
  advanceWorld(world, at, (owner, details) => {
    mail.push({ owner, ...details });
    return 'pending';
  });
  const war = world.wars.find(entry => entry.defender === country);
  return { world, nation, war, mail, at, plan };
}

test('only weak or overextended players are exposed', () => {
  const weak = claimed('mongolia');
  const threats = threatsAgainst(weak.world, weak.nation, start);
  assert.ok(threats.length > 0);
  assert.ok(threats.every(threat => threat.motive === 'weakness' && threat.ratio >= AI_WAR.weakRatio));
  assert.ok(threats.every(threat => !threat.nation.owner));

  const strong = claimed(usa);
  assert.deepEqual(threatsAgainst(strong.world, strong.nation, start), []);
  const pool = strong.nation.militaryPool;
  // Half its forces lost: neighbours of similar strength now see an opening, unless allies stand behind it.
  for (const kind of Object.keys(pool.available)) pool.available[kind] = pool.baseline[kind] * 0.5;
  assert.deepEqual(threatsAgainst(strong.world, strong.nation, start), [], 'its alliances still deter them');
  for (const [key, relation] of Object.entries(strong.world.relations)) {
    if (relation.status === 'allied' && relation.countries.includes(usa)) delete strong.world.relations[key];
  }
  const stretched = threatsAgainst(strong.world, strong.nation, start);
  assert.ok(stretched.length > 0);
  assert.ok(stretched.every(threat => threat.motive === 'overextension' && threat.ratio >= AI_WAR.overextendedRatio));
});

test('strong allies deter an attacker, and an ally never attacks', () => {
  const { world, nation } = claimed('mongolia');
  const [first] = threatsAgainst(world, nation, start);
  const ally = (id) => {
    const countries = [nation.id, id].sort();
    world.relations[countries.join('|')] = { countries, status: 'allied', since: start };
  };
  ally(first.nation.id);
  assert.ok(threatsAgainst(world, nation, start).every(threat => threat.nation !== first.nation));
  for (const id of [usa, 'india', 'japan']) ally(id);
  assert.deepEqual(threatsAgainst(world, nation, start), []);
});

test('protected, absent, warring and recently attacked players are left alone', () => {
  const { world, nation } = claimed('mongolia');
  nation.lastSeen = start;
  assert.equal(openToAttack(world, nation, start + hour), true);
  assert.equal(openToAttack(world, nation, start + (AI_WAR.seenWithinHours + 1) * hour), false, 'away too long');

  nation.shieldUntil = start + day;
  nation.shieldSince = start;
  assert.equal(openToAttack(world, nation, start + hour), false, 'under protection');
  delete nation.shieldUntil;

  world.players[player.id].aiWarAt = start - (AI_WAR.playerCooldownDays - 1) * day;
  assert.equal(openToAttack(world, nation, start + hour), false, 'attacked recently');
  delete world.players[player.id].aiWarAt;

  world.wars.push({ id: 'w', status: 'ended', endedAt: start - hour, attackers: ['china'], defenders: [nation.id] });
  assert.equal(openToAttack(world, nation, start + hour), false, 'just out of a war');
  world.wars[0].status = 'active';
  assert.equal(openToAttack(world, nation, start + hour), false, 'already fighting');
});

test('attacks are rare: about one review in fifty for an exposed player', () => {
  const { world, nation } = claimed('mongolia');
  const reviews = 20_000;
  let attacks = 0;
  for (let review = 0; review < reviews; review++) {
    const at = start + review * 18 * hour;
    nation.lastSeen = at;
    if (planAiWar(world, at, () => true)) attacks++;
  }
  assert.ok(attacks / reviews > 0.014 && attacks / reviews < 0.027, `attack share ${attacks / reviews}`);
  world.nextAiPlayerWarAt = start + 400 * day;
  nation.lastSeen = start;
  for (let review = 0; review < 200; review++) assert.equal(planAiWar(world, start + review * hour, () => true), null);
});

test('without an email channel or address, no AI government declares war on a player', () => {
  const { world, nation } = claimed('mongolia');
  const { at } = reviewWithAttack(world, nation);
  const silent = structuredClone(world);
  advanceWorld(silent, at);
  assert.ok(!silent.wars.some(war => war.defender === nation.id));

  delete world.players[player.id].email;
  advanceWorld(world, at, () => 'pending');
  assert.ok(!world.wars.some(war => war.defender === nation.id));
});

test('a failing notice queue never stops the world clock', t => {
  const { world, nation } = claimed('mongolia');
  const { at } = reviewWithAttack(world, nation);
  t.mock.method(console, 'warn', () => {});
  advanceWorld(world, at, () => { throw new Error('mail is down'); });
  assert.equal(world.lastTick, at);
  assert.ok(!world.wars.some(war => war.defender === nation.id));
  assert.equal(world.players[player.id].aiWarAt, undefined);
});

test('an AI attack sends the 24-hour email warning and starts the cooldowns', () => {
  const { world, nation, war, mail, at } = attacked();
  assert.ok(war, 'a war was declared');
  assert.equal(world.nations[war.attacker].owner, null);
  assert.equal(war.status, 'warning');
  assert.equal(war.startsAt, at + day);
  assert.equal(war.noticePending, true);
  assert.deepEqual(war.aim, { motive: 'weakness', sectors: AI_WAR.aimSectors });
  assert.deepEqual(mail, [{ owner: player.id, kind: 'war', attacker: world.nations[war.attacker].name,
    defender: nation.name, startsAt: war.startsAt, warId: war.id }]);
  assert.equal(world.players[player.id].aiWarAt, at);
  assert.equal(world.nextAiPlayerWarAt, at + AI_WAR.worldCooldownDays * day);
  assert.match(world.news.map(item => item.message).join(' '), /saw an opening and declared war/);
  const seen = viewWorld(world, player).world.wars.find(entry => entry.id === war.id);
  assert.equal(seen.aim.sectors, AI_WAR.aimSectors);
});

test('an AI aggressor will not settle at once, and a victory takes reparations instead of the country', () => {
  const { world, nation, war } = attacked();
  delete war.noticePending;
  assert.throws(() => run(world, 'offerPeace', { warId: war.id }), /will not settle yet/);
  const attacker = world.nations[war.attacker];
  const later = (progress, defenseProgress, support = 60) => aiPeaceResponse(
    { ...war, battleDays: 25, progress, defenseProgress, support: { [attacker.id]: support } }, attacker, null).accepted;
  assert.equal(later(0, 0), true, 'a held front ends in peace once its resolve has faded');
  assert.equal(later(0.3, 0), false, 'a gaining attacker fights on');
  assert.equal(later(0.1, 0, 10), true, 'unless its public support breaks');
  assert.equal(later(0, 0.3), true, 'a losing attacker settles');

  runUntil(world, war.startsAt + 8 * day);
  assert.equal(war.status, 'ended');
  assert.equal(war.result, 'peace');
  assert.equal(war.battles[0].endReason, 'war-aim');
  assert.equal(war.battles[0].result, 'attackers');
  assert.equal(nation.occupiedBy, undefined);
  assert.equal(nation.territoryHoldings, undefined);
  const reparations = world.reparations?.[`${nation.id}|${attacker.id}`];
  assert.ok(reparations, 'the loser pays reparations');
  assert.match(world.news.map(item => item.message).join(' '), /dictated terms/);
});

test('declaring on the weak raises reputation most, reclaiming costs nothing, and it fades', () => {
  const { world, nation } = claimed(usa);
  const { mexico, canada, palau } = { mexico: world.nations.mexico, canada: world.nations.canada, palau: world.nations.palau };
  assert.ok(declarationAggression(nation, palau) > declarationAggression(nation, mexico));
  mexico.occupiedBy = canada.id;
  canada.territoryHoldings = [mexico.id, null, null, null];
  assert.equal(declarationAggression(mexico, canada), 0, 'taking back held land');

  const expected = declarationAggression(nation, palau);
  run(world, 'declareWar', { target: palau.id });
  assert.equal(aggressionOf(world, nation, world.lastTick), expected);
  assert.equal(aggressionOf(world, nation, world.lastTick + 2 * day), expected - 2 * REPUTATION.fadePerDay);
  assert.equal(aggressionOf(world, nation, world.lastTick + 60 * day), 0);
});

test('conquest raises reputation and restoring the country repairs it', () => {
  const { world, nation } = claimed(usa);
  const palau = world.nations.palau;
  run(world, 'declareWar', { target: palau.id });
  const [war] = world.wars;
  const before = aggressionOf(world, nation, world.lastTick);
  war.progress = 0.999;
  runUntil(world, world.lastTick + 2 * hour, hour);
  assert.equal(palau.occupiedBy, nation.id);
  const after = aggressionOf(world, nation, war.endedAt);
  assert.ok(after > before + REPUTATION.conquest - 1, `reputation ${before} to ${after}`);
  run(world, 'releaseOccupied', { target: palau.id });
  assert.ok(Math.abs(aggressionOf(world, nation, world.lastTick) - (after - REPUTATION.restore)) < 1);
});

function coalitionAgainstUS() {
  const { world, nation } = claimed(usa);
  addAggression(world, nation, 75, world.lastTick);
  tick(world, world.lastTick + 60_000);
  return { world, nation, record: world.coalitions?.[nation.id] };
}

test('an aggressor provokes a coalition that sanctions it and refuses its offers, then disbands', () => {
  const { world, nation, record } = coalitionAgainstUS();
  assert.ok(record, 'a coalition formed');
  assert.equal(record.members.length, COALITION.size);
  const [first] = record.members;
  for (const id of record.members) {
    assert.equal(world.nations[id].owner, null);
    assert.notEqual(world.relations[[id, nation.id].sort().join('|')]?.status, 'allied');
    assert.ok(world.sanctions[`${id}|${nation.id}`]);
  }
  assert.throws(() => run(world, 'proposeAlliance', { target: first }), /coalition against/);
  assert.throws(() => run(world, 'proposeTrade', { target: first }), /coalition against/);
  const seen = viewWorld(world, player).features.reputation;
  assert.equal(seen.own.level, 'aggressor');
  assert.deepEqual(seen.own.coalition.members, record.members);
  assert.equal(viewWorld(world, null).features.reputation.coalitions.length, 1);

  world.sanctions[`mexico-test|${nation.id}`] = { from: 'mexico-test', to: nation.id };
  runUntil(world, world.lastTick + 13 * day, day);
  assert.equal(world.coalitions[nation.id], undefined);
  for (const id of record.members) {
    assert.equal(world.sanctions[`${id}|${nation.id}`], undefined);
    assert.ok(!world.relations[[id, nation.id].sort().join('|')]?.rivalBy?.includes(id));
  }
  assert.ok(world.sanctions[`mexico-test|${nation.id}`], 'other sanctions stay');
});

test('a country that gets a player leaves the coalition and takes its measures with it', () => {
  const { world, nation, record } = coalitionAgainstUS();
  const [member] = record.members;
  const other = { id: 'p2', email: 'p2@example.test' };
  mutate(world, other, { worldId: world.id, type: 'claim', country: member, leader: 'Second' }, world.lastTick);
  assert.ok(!world.coalitions[nation.id].members.includes(member));
  assert.equal(world.sanctions[`${member}|${nation.id}`], undefined);

  mutate(world, player, { worldId: world.id, type: 'release', confirm: true }, world.lastTick);
  assert.equal(world.coalitions[nation.id], undefined);
  assert.ok(!Object.values(world.sanctions).some(entry => entry.to === nation.id));
});

test('coalition members come to the defence of a country the aggressor attacks', () => {
  const { world, nation, record } = coalitionAgainstUS();
  const victim = Object.values(world.nations).find(other => !other.owner && other.id !== nation.id &&
    !record.members.includes(other.id) && !declarationBlocker(world, nation, other, world.lastTick) &&
    record.members.every(id => world.relations[[id, other.id].sort().join('|')]?.status !== 'allied'));
  run(world, 'declareWar', { target: victim.id });
  const war = world.wars[0];
  tick(world, world.lastTick + 60_000);
  tick(world, world.lastTick + 60_000);
  assert.equal(war.defenders.length, 1 + COALITION.defenders);
  assert.ok(war.defenders.slice(1).every(id => record.members.includes(id)));
});

test('a coalition war frees the aggressor’s conquests when it wins', () => {
  const { world, nation } = claimed(usa);
  const palau = world.nations.palau;
  palau.occupiedBy = nation.id;
  addAggression(world, nation, 100, world.lastTick);
  tick(world, world.lastTick + 60_000);
  assert.ok(world.coalitions[nation.id]);

  // Keep the reputation high until a review at which the coalition decides to act.
  let found = null;
  for (let at = start + 2 * day; !found && at < start + 400 * day; at += hour) {
    nation.lastSeen = at - hour;
    world.players[player.id].aggression = { score: 100, at };
    const plan = planAiWar(world, at, (attacker, target) => !declarationBlocker(world, attacker, target, at));
    if (plan?.motive === 'coalition') found = { at, plan };
  }
  assert.ok(found, 'the coalition eventually acts');
  Object.assign(world, { lastTick: found.at - 60_000, nextAiDiplomacyAt: found.at - 1, activeUntil: found.at + PRESENCE });
  advanceWorld(world, found.at, () => 'pending');
  const war = world.wars.find(entry => entry.defender === nation.id);
  assert.equal(war.aim.motive, 'coalition');
  assert.equal(war.status, 'warning');
  assert.ok(war.supporters.length > 0);
  delete war.noticePending;

  tick(world, war.startsAt + 60_000);
  tick(world, war.startsAt + 120_000);
  assert.ok(war.attackers.length > 1, 'partners march with the leader');
  war.progress = 0.45;
  war.defenseProgress = 0;
  tick(world, war.startsAt + hour);
  assert.equal(war.status, 'ended');
  assert.equal(war.battles[0].endReason, 'war-aim');
  assert.equal(palau.occupiedBy, undefined);
  assert.equal(nation.occupiedBy, undefined);
  assert.ok(world.reparations[`${nation.id}|${war.attacker}`]);
  assert.ok(aggressionOf(world, nation, war.endedAt) < REPUTATION.settled);
  tick(world, world.lastTick + 60_000);
  assert.equal(world.coalitions[nation.id], undefined);
});
