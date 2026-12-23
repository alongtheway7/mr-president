import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, gameNow, makeWorld, mutate, upgradeInitialHistoricalParties, upgradeInitialUsParty, upgradeMilitaryPools, viewWorld } from '../src/world.mjs';
import { profileFor } from '../src/profiles.mjs';
import { updateHistoricalDiplomacy } from '../src/historical-diplomacy.mjs';
import { realDomesticDeadline } from '../src/clock.mjs';
import { pack, unpack } from '../src/session.mjs';
import { warBetween } from './war-between.mjs';

const now = Date.UTC(2026, 10, 22);
const player = { id: 'player', email: 'player@example.test' };
const admin = { id: 'administrator', email: 'admin@example.test', admin: true };
const execute = (world, user, action, time = now) => mutate(world, user, { ...action, worldId: world.id }, time);

test('upgrading the active campaign seeds pools once and keeps existing war losses', () => {
  const world = makeWorld(2026, now);
  const us = world.nations['united-states-of-america'];
  const war = warBetween(world, us.id, 'canada');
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

test('an administrator can change speed without moving the date or an election in game', () => {
  const world = makeWorld(2026, now);
  const us = world.nations['united-states-of-america'];
  const electionAt = () => gameNow(world, realDomesticDeadline(world, us.nextElectionAt));
  const election = electionAt();
  const later = now + DAY / 2;
  const before = gameNow(world, later);
  assert.throws(() => execute(world, player, { type: 'setSpeed', speed: 48 }, later), /Administrator/);
  assert.throws(() => execute(world, admin, { type: 'setSpeed', speed: 2 }, later), /Choose/);
  assert.throws(() => execute(world, admin, { type: 'claim', country: 'france' }, later), /not something/);
  execute(world, admin, { type: 'setSpeed', speed: 48 }, later);
  assert.equal(gameNow(world, later), before);
  assert.equal(gameNow(world, later + DAY), before + 48 * DAY);
  assert.ok(Math.abs(electionAt() - election) < 60_000);
  execute(world, admin, { type: 'setSpeed', speed: 192 }, later + DAY);
  assert.equal(gameNow(world, later + DAY + DAY / 24), before + 56 * DAY);
  assert.equal(viewWorld(world).world.speed, 192);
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

test('old campaigns get the historical U.S. seed once', () => {
  const world = makeWorld(2026, now);
  const us = world.nations['united-states-of-america'];
  delete world.usPartySeedVersion;
  us.party = us.chamberParty = 'Democratic Party';
  us.treasury += 75;
  const treasury = us.treasury;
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

test('sector-only battle reports gain stable map locations in existing campaigns', () => {
  const world = makeWorld(2026, now);
  const us = 'united-states-of-america';
  const war = warBetween(world, us, 'canada');
  const battle = { number: 1, name: 'Battle for Canada’s western sector', location: 'Western sector, Canada', losses: {} };
  war.engagement = battle;
  war.battles = [{ ...battle, endedAt: now }];
  const [visible] = viewWorld(world).world.wars;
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
  delete relations[canada];
  (world.relationOverrides ??= {})[canada] = true;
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

test('announcements require an administrator and reach everyone who watches', () => {
  const world = makeWorld(2026, now);
  assert.throws(() => execute(world, player, { type: 'announce', message: 'Welcome.' }), /Administrator/);
  execute(world, admin, { type: 'announce', message: 'Welcome.' });
  assert.deepEqual(viewWorld(world).world.announcements.map(note => note.message), ['Welcome.']);
});

test('session signatures resist tampering, purpose confusion, and expired cookies', async () => {
  const secret = 'isolated signing key for the test';
  const token = await pack(secret, 'account', player, 100, now);
  assert.deepEqual(await unpack(secret, 'account', token, now), player);
  assert.equal(await unpack(secret, 'nonce', token, now), null);
  assert.equal(await unpack(secret, 'account', `a${token.slice(1)}`, now), null);
  assert.equal(await unpack(secret, 'account', token, now + 100), null);
});
