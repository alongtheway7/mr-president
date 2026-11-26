import assert from 'node:assert/strict';
import test from 'node:test';
import { profileFor } from '../src/profiles.mjs';
import { makeWorld, upgradeBeliefProfiles, upgradeHistoricalProfiles, viewWorld } from '../src/world.mjs';

const now = Date.UTC(2026, 10, 23);

test('each modern atlas entry carries dated institutional, party and population evidence', () => {
  const world = makeWorld(2026, now);
  assert.equal(Object.keys(world.nations).length, 205);
  for (const nation of Object.values(world.nations)) {
    const evidence = nation.historicalEvidence;
    assert.ok(evidence.institution, `${nation.id} lacks institutions`);
    assert.ok(evidence.party, `${nation.id} lacks a governing affiliation record`);
    assert.ok(evidence.population?.value >= 0, `${nation.id} lacks population evidence`);
    assert.ok(evidence.religion?.communities.length, `${nation.id} lacks a religion record`);
  }
  assert.deepEqual(Object.values(world.nations).filter(nation => !nation.historicalLeader).map(nation => nation.id), ['western-sahara']);
  const kenya = world.nations.kenya;
  assert.equal(kenya.government, 'Presidential republic');
  assert.match(kenya.historicalLeader, /Ruto/);
  assert.match(kenya.court, /Supreme Court/);
  const uninhabited = world.nations['french-southern-and-antarctic-lands'];
  assert.equal(uninhabited.historicalEvidence.population.value, 0);
  assert.equal(uninhabited.religion, 'No permanent residents');
  const visible = viewWorld(world, null).world.nations.find(nation => nation.id === kenya.id);
  assert.ok(visible.startingOffice);
  assert.equal(visible.historicalLeader, kenya.historicalLeader);
});

test('starting-year profiles honor documented transitions and reject missing records', () => {
  assert.equal(profileFor('France', 1804).government, 'Consulate');
  assert.equal(profileFor('France', 1805).government, 'Empire');
  assert.match(profileFor('Germany', 1933).historicalLeader, /Schleicher/);
  assert.equal(profileFor('Germany', 1934).government, 'Totalitarian dictatorship');
  assert.equal(profileFor('India', 1947).government, 'British Indian administration');
  assert.equal(profileFor('India', 1948).government, 'Parliamentary dominion');
  assert.equal(profileFor('India', 1951).government, 'Federal parliamentary republic');
  assert.equal(profileFor('Japan', 1947).legislature, 'Imperial Diet');
  assert.equal(profileFor('Japan', 1948).legislature, 'National Diet');
  assert.equal(profileFor('Israel', 1948).startingName, 'Mandatory Palestine');
  assert.equal(profileFor('Bangladesh', 1971).startingName, 'East Pakistan');
  assert.equal(profileFor('Bangladesh', 1972).startingName, undefined);
  assert.equal(profileFor('China', 1982).historicalLeader, 'Hu Yaobang');
  assert.equal(profileFor('China', 1982).leaderTitle, 'CCP Chairman');
  assert.equal(profileFor('China', 2013).historicalLeader, 'Xi Jinping');
  assert.equal(profileFor('Vietnam', 1986).economy, 'Planned economy');
  assert.equal(profileFor('Vietnam', 1987).economy, 'Socialist-oriented market economy');
  assert.equal(profileFor('Cuba', 2026).economy, 'Planned economy');
  const unknown = profileFor('An undocumented fixture region', 1811);
  assert.equal(unknown.government, 'Government records unavailable');
  assert.equal(unknown.historicalEvidence.institution, null);
  assert.equal(unknown.historicalEvidence.party, null);
  assert.equal(unknown.historicalEvidence.population, null);
});

test('starting technology records depend on country and remain subject to era gates', () => {
  const england = profileFor('United Kingdom', 1840);
  assert.ok(england.knownTech.includes('rail'));
  assert.ok(england.historicalEvidence.technology.rail[0] <= 1840);
  assert.ok(!profileFor('Japan', 1840).knownTech.includes('rail'));
  assert.ok(profileFor('Japan', 1900).historicalEvidence.technology.rail);
  assert.ok(!profileFor('United States', 1900).knownTech.includes('internet'));
});

test('an early mapped Aboriginal community shows a dated identity source without invented national offices', () => {
  const world = makeWorld(1800, now);
  const alawa = world.nations.alawa;
  assert.equal(alawa.government, 'Aboriginal community governance');
  assert.equal(alawa.historicalEvidence.identity.source, 'AIATSIS AustLang');
  assert.equal(alawa.historicalEvidence.identity.code, 'N92');
  assert.equal(alawa.legislature, null);
  assert.equal(alawa.historicalEvidence.institution, null);
  assert.equal(alawa.knownTech.length, 0);
});

test('saved campaigns enrich unplayed governments and preserve player-established progress', () => {
  const world = makeWorld(2026, now);
  delete world.historicalProfileVersion;
  const kenya = world.nations.kenya;
  Object.assign(kenya, { government: 'Modeled republic', party: 'Civic coalition', chamberParty: 'Civic coalition', treasury: 400 });
  const france = world.nations.france;
  Object.assign(france, { owner: 'player', leader: 'The player', name: 'Player nation', government: 'Player government',
    party: 'Player party', religion: 'Player policy', treasury: 733 });
  world.wars.push({ id: 'saved-war', status: 'ended' });
  assert.ok(upgradeHistoricalProfiles(world));
  assert.equal(kenya.government, 'Presidential republic');
  assert.equal(kenya.chamberParty, kenya.party);
  assert.equal(kenya.treasury, 400);
  assert.equal(france.government, 'Player government');
  assert.equal(france.party, 'Player party');
  assert.equal(france.religion, 'Player policy');
  assert.equal(france.leader, 'The player');
  assert.equal(france.name, 'Player nation');
  assert.equal(france.treasury, 733);
  assert.ok(france.historicalEvidence.institution);
  assert.equal(world.wars[0].id, 'saved-war');
  assert.equal(upgradeHistoricalProfiles(world), false);
});

test('upgrading beliefs recovers old religion reforms and preserves game civic priorities and government', () => {
  const world = makeWorld(2026, now);
  delete world.beliefProfileVersion;
  const player = world.nations['united-states-of-america'];
  const saudi = world.nations['saudi-arabia'];
  const startingReligion = player.religion;
  delete player.religionPolicy;
  delete saudi.religionPolicy;
  Object.assign(player, {
    owner: 'player', leader: 'Player leader', government: 'Player government', religion: 'Hinduism',
    pendingReform: { category: 'faith', value: 1 }, beliefs: { ...player.beliefs, liberty: 31, faith: 72 },
  });
  saudi.historicalEvidence.religion = { communities: ['Islam'] };
  saudi.religion = 'Islam';

  assert.ok(upgradeBeliefProfiles(world));
  assert.equal(player.religion, startingReligion);
  assert.equal(player.religionPolicy, 'Hinduism');
  assert.equal(player.government, 'Player government');
  assert.equal(player.beliefs.liberty, 31);
  assert.equal(player.beliefs.faith, 72);
  assert.equal(player.pendingReform.category, 'faith');
  assert.equal(saudi.religionPolicy, null);
  assert.ok(player.historicalEvidence.civicBeliefs.metrics.length);
  const published = viewWorld(world, null).world.nations.find(nation => nation.id === player.id);
  assert.equal(published.religionPolicy, 'Hinduism');
  assert.deepEqual(published.historicalEvidence.religion, player.historicalEvidence.religion);
  assert.equal(upgradeBeliefProfiles(world), false);
});
