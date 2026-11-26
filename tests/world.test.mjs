import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, DAY, gameNow, makeWorld, markPresent, mutate, upgradeInitialHistoricalParties, upgradeInitialUsParty, upgradeMilitaryPools, viewWorld } from '../src/world.mjs';
import { profileFor } from '../src/profiles.mjs';
import { updateHistoricalDiplomacy } from '../src/historical-diplomacy.mjs';
import { pack, unpack } from '../src/session.mjs';
import { finishIntelMission, publishWeeklyIntelligence, INTEL_DAY, spyRate } from '../src/intelligence.mjs';

test('national forces use historical personnel and replenish without revealing exact pools to other players', () => {
  const world = makeWorld(1945, now);
  const nation = world.nations['united-states'];
  execute(world, player, { type: 'claim', country: nation.id, leader: 'Test' });
  const pool = nation.militaryPool;
  assert.equal(pool.sourceYear, 1945);
  assert.equal(pool.baseline.troops, 12_123_000);
  assert.ok(pool.baseline.tanks > 0);
  pool.available.troops -= 400;
  pool.available.tanks -= 2;
  const depleted = viewWorld(world, player).world.nations.find(entry => entry.id === nation.id).militaryStrength;
  assert.ok(depleted < nation.military);
  assert.equal(viewWorld(world, null).world.nations.find(entry => entry.id === nation.id).militaryPool, undefined);
  const before = { ...pool.available };
  advanceWorld(world, now + 60_000);
  assert.ok(pool.available.troops > before.troops);
  assert.ok(pool.available.tanks > before.tanks);
  const after = { ...pool.available };
  markPresent(world, player, now + 60_000);
  advanceWorld(world, now + DAY);
  assert.notDeepEqual(pool.available, after);
  markPresent(world, player, now + DAY);
  advanceWorld(world, now + DAY + 30_000);
  assert.ok(pool.available.troops > after.troops);
  assert.ok(viewWorld(world, player).world.nations.find(entry => entry.id === nation.id).militaryStrength > depleted);
});

test('upgrading the active campaign seeds pools once and keeps existing war losses', () => {
  const world = makeWorld(2026, now);
  const us = world.nations['united-states-of-america'];
  execute(world, player, { type: 'claim', country: us.id, leader: 'Test' });
  execute(world, player, { type: 'breakAlliance', target: 'canada' });
  execute(world, player, { type: 'declareWar', target: 'canada' });
  const [war] = world.wars;
  delete us.militaryPool;
  war.unitLosses = { [us.id]: { troops: 50, tanks: 2 } };
  assert.equal(upgradeMilitaryPools(world), true);
  assert.equal(us.militaryPool.sourceYear, 2022);
  assert.equal(us.militaryPool.available.troops, us.militaryPool.baseline.troops - 50);
  assert.equal(us.militaryPool.available.tanks, us.militaryPool.baseline.tanks - 2);
  assert.equal(upgradeMilitaryPools(world), false);
  assert.equal(war.unitLosses[us.id].troops, 50);
  assert.equal(makeWorld(1800, now).nations[us.id].militaryPool.sourceYear, null);
});

const now = Date.UTC(2026, 10, 22);
const player = { id: 'player', email: 'player@example.test' };
const admin = { id: 'administrator', email: 'admin@example.test', admin: true };
const execute = (world, user, action, time = now) => mutate(world, user, { ...action, worldId: world.id }, time);

test('administration chooses a historical start and the calendar advances twelve times as fast', () => {
  const world = makeWorld(1820, now);
  assert.equal(world.map.year, 1815);
  assert.equal(gameNow(world, now + 4 * 60 * 60_000), Date.UTC(1820, 0, 3));
  assert.throws(() => makeWorld(1799, now));
  assert.throws(() => makeWorld(2027, now));
  const atlas = makeWorld(1800, now);
  assert.ok(Object.keys(atlas.nations).length > 500);
  assert.ok(Buffer.byteLength(JSON.stringify(atlas)) < 1_900_000, 'largest world fits in one SQLite row');
});

test('admins can change speed without moving the date, changing the election date in game or shortening a real PvP warning', () => {
  const world = makeWorld(2026, now);
  const us = 'united-states-of-america';
  execute(world, player, { type: 'claim', country: us, leader: 'Adrian Clark' });
  execute(world, admin, { type: 'claim', country: 'canada', leader: 'Evelyn Barker' });
  delete world.nations.canada.shieldUntil; // Canada is declared on below, so it is not a protected newcomer here.
  execute(world, player, { type: 'breakAlliance', target: 'canada' });
  mutate(world, player, { type: 'declareWar', target: 'canada', worldId: world.id }, now, () => 'pending');
  const [war] = world.wars;
  const originalElection = viewWorld(world, player).world.nations.find(n => n.id === us).nextElectionAt;
  const electionGameDate = gameNow(world, originalElection);
  const later = now + DAY / 2;
  const before = gameNow(world, later);
  assert.throws(() => execute(world, player, { type: 'setSpeed', speed: 48 }, later), /Administrator/);
  assert.throws(() => execute(world, admin, { type: 'setSpeed', speed: 2 }, later), /Choose/);
  execute(world, admin, { type: 'setSpeed', speed: 48 }, later);
  assert.equal(gameNow(world, later), before);
  assert.equal(gameNow(world, later + DAY), before + 48 * DAY);
  assert.equal(war.startsAt, now + DAY);
  assert.equal(war.battleDays, 0);
  const projectedElection = viewWorld(world, player).world.nations.find(n => n.id === us).nextElectionAt;
  assert.equal(projectedElection, later + (originalElection - later) / 4);
  assert.equal(gameNow(world, projectedElection), electionGameDate);
  execute(world, admin, { type: 'setSpeed', speed: 24 }, later + DAY);
  assert.equal(gameNow(world, later + 2 * DAY), before + 72 * DAY);
  const switchAt = later + 2 * DAY;
  execute(world, admin, { type: 'setSpeed', speed: 96 }, switchAt);
  assert.equal(gameNow(world, switchAt + DAY / 24), before + 76 * DAY);
  execute(world, admin, { type: 'setSpeed', speed: 192 }, switchAt + DAY / 24);
  assert.equal(gameNow(world, switchAt + DAY / 12), before + 84 * DAY);
  assert.equal(viewWorld(world, admin).world.speed, 192);
  assert.equal(war.startsAt, now + DAY);
});

test('country claims are exclusive, do not expose account information, and expire after seven real days', () => {
  const world = makeWorld(2026, now);
  const country = 'united-states-of-america';
  execute(world, player, { type: 'claim', country, leader: 'Adrian Clark' });
  assert.throws(() => execute(world, admin, { type: 'claim', country, leader: 'Evelyn Barker' }), /already manages/);
  assert.throws(() => mutate(world, player, { type: 'release', worldId: 'stale', confirm: true }, now), /world changed/i);
  const privateView = viewWorld(world, player);
  assert.equal(privateView.nationId, country);
  const publicView = viewWorld(world, null);
  assert.equal(publicView.nationId, null);
  assert.ok(publicView.world.nations.find(n => n.id === country).owner);
  assert.doesNotMatch(JSON.stringify(privateView), /player@example\.test/);
  advanceWorld(world, now + 7 * DAY - 1);
  assert.equal(world.nations[country].owner, player.id);
  advanceWorld(world, now + 7 * DAY);
  assert.equal(world.nations[country].owner, null);
  assert.match(world.news[0].message, /seven days/);
});

test('the U.S. launches with the party in office on January 1, including when inauguration follows that month', () => {
  for (const [year, expected] of [
    [1800, 'Federalist Party'], [1801, 'Federalist Party'], [1802, 'Democratic-Republican Party'],
    [1829, 'National Republican Party'], [1841, 'Democratic Party'], [1842, 'Unaffiliated'], [1850, 'Whig Party'],
    [1865, 'Republican Party'], [1866, 'Democratic Party'], [1893, 'Republican Party'], [1894, 'Democratic Party'],
    [2021, 'Republican Party'], [2025, 'Democratic Party'], [2026, 'Republican Party'],
  ]) {
    const profile = profileFor('United States of America', year);
    assert.equal(profile.party, expected, `January 1, ${year}`);
    assert.ok(profile.parties.includes(expected));
  }
  assert.equal(makeWorld(2026, now).nations['united-states-of-america'].party, 'Republican Party');
  assert.notEqual(profileFor('United States Virgin Islands', 2026).legislature, 'Congress');
});

test('old campaigns get the historical U.S. seed once and preserve a player-controlled presidency', () => {
  const world = makeWorld(2026, now);
  const us = world.nations['united-states-of-america'];
  delete world.usPartySeedVersion;
  us.party = us.chamberParty = 'Democratic Party';
  us.treasury += 75;
  const treasury = us.treasury;
  const claimed = structuredClone(world);
  execute(claimed, player, { type: 'claim', country: us.id, leader: 'Adrian Clark' }, now + 500);
  const claimedState = structuredClone(claimed.nations[us.id]);
  assert.equal(upgradeInitialUsParty(claimed), true);
  assert.deepEqual(claimed.nations[us.id], claimedState);

  assert.equal(upgradeInitialUsParty(world), true);
  assert.equal(us.party, 'Republican Party');
  assert.equal(us.chamberParty, 'Republican Party');
  assert.equal(us.treasury, treasury);
  assert.match(us.historicalNotes, /January 1/);
  us.party = 'Democratic Party';
  assert.equal(upgradeInitialUsParty(world), false);
  assert.equal(us.party, 'Democratic Party');
});

test('international starting parties use the appropriate year and handle nonpartisan states and missing data', () => {
  assert.equal(profileFor('United Kingdom', 2024).party, 'Conservative Party');
  assert.equal(profileFor('United Kingdom', 2025).party, 'Labour Party');
  assert.equal(profileFor('Germany', 2026).party, 'Christian Democratic Union');
  assert.equal(profileFor('Saudi Arabia', 2026).party, 'Nonpartisan government');
  assert.match(profileFor('Canada', 1800).historicalNotes, /starting party unavailable/);
});

test('the global update repairs untouched governments without changing former player governments', () => {
  const world = makeWorld(2026, now);
  const uk = world.nations['united-kingdom'];
  const canada = world.nations.canada;
  delete world.historicalPartiesSeeded;
  uk.party = uk.chamberParty = 'Conservative Party';
  canada.party = 'A player coalition';
  canada.officeSince = now + 20;
  assert.equal(upgradeInitialHistoricalParties(world), true);
  assert.equal(uk.party, 'Labour Party');
  assert.equal(canada.party, 'A player coalition');
  assert.equal(upgradeInitialHistoricalParties(world), false);
});

test('fog of war redacts exact enemy data, with weekly estimates and timed reconnaissance', () => {
  const world = makeWorld(2026, now);
  const us = 'united-states-of-america';
  execute(world, player, { type: 'claim', country: us, leader: 'Test' });
  const nation = world.nations[us];
  execute(world, player, { type: 'breakAlliance', target: 'canada' });
  execute(world, player, { type: 'declareWar', target: 'canada' });
  const war = world.wars[0];
  const battle = { name: 'Battle for the western sector', losses: { [us]: { troops: 4 }, canada: { troops: 15, tanks: 3 } } };
  Object.assign(war, { ratings: { [us]: { power: 110 }, canada: { power: 88 } }, casualties: { [us]: 10, canada: 59 },
    engagement: battle, battles: [battle],
    forces: { [us]: { initial: { troops: 500, ships: 4 }, remaining: { troops: 400, ships: 2.9 }, shipsArrive: 1 },
      canada: { initial: { troops: 215, tanks: 6 }, remaining: { troops: 200, tanks: 3 }, shipsArrive: 0 } },
    reports: [{ at: now, message: 'Battle update', losses: { [us]: 10, canada: 59 }, unitLosses: { canada: { tanks: 3 } } }] });
  const view = () => viewWorld(world, player).world.wars[0];
  assert.equal(view().ratings[us].power, 110);
  assert.equal(view().ratings.canada, undefined);
  assert.equal(view().casualties.canada, undefined);
  assert.deepEqual(view().unitMarkers[us].deployed, { troops: 400, ships: 2 });
  assert.equal(view().unitMarkers.canada.deployed, undefined);
  assert.deepEqual(view().unitMarkers[us].committed, { troops: 500, ships: 4 });
  assert.equal(view().unitMarkers.canada.committed, undefined);
  assert.equal(viewWorld(world, null).world.wars[0].unitMarkers[us].committed, undefined);
  assert.equal(viewWorld(world, null).world.wars[0].unitMarkers[us].deployed, undefined);
  assert.equal(view().reports[0].unitLosses.canada, undefined);
  assert.deepEqual(view().engagement.losses, { [us]: { troops: 4 } });
  assert.deepEqual(view().battles[0].losses, { [us]: { troops: 4 } });
  assert.deepEqual(viewWorld(world, null).world.wars[0].engagement.losses, {});
  publishWeeklyIntelligence(world, now, now);
  publishWeeklyIntelligence(world, now + 7 * INTEL_DAY, now + 7 * INTEL_DAY);
  assert.ok(Number.isFinite(view().intel.estimates.canada.estimatedCasualties));
  assert.equal(view().intel.margin, undefined);
  nation.cabinet.push({ role: 'intelligence' });
  assert.ok(view().intel.margin > 0);
  nation.spyPoints = 50;
  execute(world, player, { type: 'intelMission', mission: 'recon', target: 'canada', warId: war.id });
  nation.intelMission.chance = 100;
  finishIntelMission(nation, world, now + INTEL_DAY);
  assert.equal(view().ratings.canada, undefined);
  finishIntelMission(nation, world, now + 2 * INTEL_DAY);
  world.lastTick = now + 2 * INTEL_DAY;
  assert.equal(view().ratings.canada.power, 88);
  assert.deepEqual(view().unitMarkers.canada.deployed, { troops: 200, tanks: 3 });
  assert.deepEqual(view().unitMarkers.canada.committed, { troops: 215, tanks: 6 });
  assert.equal(view().reports[0].unitLosses.canada.tanks, 3);
  assert.equal(view().engagement.losses.canada.tanks, 3);
  assert.equal(view().battles[0].losses.canada.troops, 15);
  world.lastTick = now + 9 * INTEL_DAY;
  assert.equal(view().ratings.canada, undefined);
  assert.equal(view().engagement.losses.canada, undefined);
  assert.equal(view().unitMarkers.canada.deployed, undefined);
  assert.equal(view().unitMarkers.canada.committed, undefined);
  const rate = spyRate(nation);
  execute(world, player, { type: 'intelMission', mission: 'training' }, world.lastTick);
  nation.intelMission.chance = 100;
  finishIntelMission(nation, world, now + 12 * INTEL_DAY);
  assert.equal(spyRate(nation), rate + 1);
});

test('sector-only battle reports gain stable map locations in existing campaigns', () => {
  const world = makeWorld(2026, now);
  const us = 'united-states-of-america';
  execute(world, player, { type: 'claim', country: us, leader: 'Test' });
  execute(world, player, { type: 'breakAlliance', target: 'canada' });
  execute(world, player, { type: 'declareWar', target: 'canada' });
  const war = world.wars[0];
  const battle = { number: 1, name: 'Battle for Canada’s western sector', location: 'Western sector, Canada', losses: {} };
  war.engagement = battle;
  war.battles = [{ ...battle, endedAt: now }];
  const [visible] = viewWorld(world, player).world.wars;
  assert.equal(visible.engagement.name, 'Battle of Vancouver');
  assert.equal(visible.engagement.location, 'Vancouver, Canada');
  assert.deepEqual(visible.engagement.coordinates, [-123.12359, 49.27536]);
  assert.deepEqual(visible.battles[0].coordinates, visible.engagement.coordinates);
  assert.equal(war.engagement.name, 'Battle for Canada’s western sector');
});

test('historical relationships follow the game year and respect explicit changes', () => {
  const world = makeWorld(2023, now);
  const us = 'united-states-of-america';
  const relations = world.relations;
  const canada = `canada|${us}`;
  const sweden = `sweden|${us}`;
  assert.equal(relations[canada].historical, 'North Atlantic Treaty');
  assert.equal(relations[canada].sinceYear, 1949);
  relations[canada].goodwill = 7;
  delete world.historicalDiplomacyVersion;
  assert.equal(updateHistoricalDiplomacy(world, now), true);
  assert.equal(relations[canada].goodwill, 7);
  assert.equal(relations[sweden], undefined);
  assert.equal(relations['russia|ukraine'].status, 'rival');
  assert.equal(relations['belarus|russia'].historical, 'Collective Security Treaty Organization');
  execute(world, player, { type: 'claim', country: us, leader: 'Test' });
  assert.throws(() => execute(world, player, { type: 'declareWar', target: 'canada' }), /End the alliance/);
  execute(world, player, { type: 'breakAlliance', target: 'canada' });
  world.wars.push({ status: 'active', attackers: ['sweden'], defenders: ['canada'] });
  const custom = { countries: ['germany', us], status: 'allied', since: now };
  relations[`germany|${us}`] = custom;
  assert.equal(updateHistoricalDiplomacy(world, now + 366 * DAY / 12), true);
  assert.equal(relations[sweden].historical, 'North Atlantic Treaty');
  assert.equal(relations[sweden].sinceYear, 2024);
  assert.equal(relations[canada], undefined);
  assert.equal(relations[`germany|${us}`], custom);
  assert.equal(relations['canada|sweden'], undefined);
  assert.equal(world.wars.length, 1);
  assert.ok(Object.values(makeWorld(1914, now).relations).some(entry => entry.historical?.startsWith('ATOP')));
  assert.deepEqual(makeWorld(1800, now).relations, {});
});

test('Office decisions are private, cover saved coalitions, and can be dismissed independently', () => {
  const world = makeWorld(2026, now);
  const us = 'united-states-of-america';
  execute(world, player, { type: 'claim', country: us, leader: 'Test' });
  execute(world, admin, { type: 'claim', country: 'canada', leader: 'Admin' });
  // Neither leader is a protected newcomer: the skirmish is accepted and its notice offers an unblocked declaration.
  delete world.nations.canada.shieldUntil;
  delete world.nations[us].shieldUntil;
  execute(world, admin, { type: 'breakAlliance', target: us });
  execute(world, admin, { type: 'skirmish', target: us });
  const decisions = () => viewWorld(world, player).officeDecisions;
  const [skirmish] = decisions();
  assert.equal(skirmish.country, 'canada');
  assert.equal(skirmish.kind, 'skirmish');
  assert.equal(skirmish.declarationBlock, null);
  assert.deepEqual(viewWorld(world, null).officeDecisions, []);
  assert.deepEqual(viewWorld(world, admin).officeDecisions, []);
  assert.throws(() => execute(world, admin, { type: 'dismissOfficeDecision', alertId: skirmish.id }), /not found/);
  execute(world, player, { type: 'dismissOfficeDecision', alertId: skirmish.id });
  assert.deepEqual(decisions(), []);
  execute(world, player, { type: 'declareWar', target: 'russia' });
  const [war] = world.wars;
  war.defenders.push('belarus');
  const [joined] = decisions();
  assert.equal(joined.kind, 'coalition');
  assert.equal(joined.warId, war.id);
  assert.equal(joined.at, null);
  execute(world, player, { type: 'dismissOfficeDecision', alertId: joined.id });
  war.defenders.push('kazakhstan');
  war.joinedAt = { kazakhstan: now + 1000 };
  assert.deepEqual(decisions().map(alert => [alert.country, alert.at]), [['kazakhstan', now + 1000]]);
  war.status = 'ended';
  assert.deepEqual(decisions(), []);
});

test('announcements require an admin and remain unread independently for each player', () => {
  const world = makeWorld(2026, now);
  assert.throws(() => execute(world, player, { type: 'announce', message: 'Welcome.' }), /Administrator/);
  execute(world, admin, { type: 'announce', message: 'Welcome.' });
  const [{ id }] = viewWorld(world, player).world.announcements;
  execute(world, player, { type: 'dismiss', id });
  assert.equal(viewWorld(world, player).world.announcements.length, 0);
  assert.equal(viewWorld(world, admin).world.announcements.length, 1);
  assert.equal(viewWorld(world, null).world.announcements.length, 0);
});

test('session signatures resist tampering, purpose confusion, and expired cookies', async () => {
  const secret = 'isolated signing key for the test';
  const token = await pack(secret, 'account', player, 100, now);
  assert.deepEqual(await unpack(secret, 'account', token, now), player);
  assert.equal(await unpack(secret, 'nonce', token, now), null);
  assert.equal(await unpack(secret, 'account', `a${token.slice(1)}`, now), null);
  assert.equal(await unpack(secret, 'account', token, now + 100), null);
});
