import assert from 'node:assert/strict';
import test from 'node:test';
import atlas from '../src/map-catalog.generated.mjs';
import { historicalPartyFor, partySeriesCode } from '../src/historical-party.mjs';
import { usPresidentialParties } from '../src/us-presidential-parties.mjs';

test('every playable modern atlas entry has a named governing affiliation or documented alternative in 2020–2026', () => {
  const { nations } = atlas.findLast(snapshot => snapshot.year <= 2026);
  const usa = nations.find(nation => nation.isoA3 === 'USA');
  assert.ok(usa);
  assert.equal(usPresidentialParties(2026).party, 'Republican Party');
  for (let year = 2020; year <= 2026; year++) {
    for (const nation of nations.filter(item => item !== usa)) {
      const record = historicalPartyFor(nation.historicalName, year, nation);
      assert.ok(record?.party && record.source, `${nation.historicalName}, ${year}`);
    }
  }
});

test('historical identities resolve to appropriate past parties without inventing a missing record', () => {
  assert.equal(partySeriesCode('Burma'), 'MMR');
  assert.equal(partySeriesCode('Korea, Republic of'), 'KOR');
  assert.equal(partySeriesCode('Korea'), 'KOR-UNIFIED');
  assert.equal(historicalPartyFor('Korea', 1880)?.party, 'Joseon royal court');
  assert.equal(historicalPartyFor('Congo', 1800), null);
  assert.equal(historicalPartyFor('Russian Empire', 1928), null);
  assert.equal(historicalPartyFor('USSR', 1992), null);
  assert.equal(historicalPartyFor('Dutch Guinea', 1956)?.party, 'Dutch appointed administration');
  assert.equal(historicalPartyFor('Dominion of Newfoundland', 1934)?.party, 'United Newfoundland Party');
  assert.equal(historicalPartyFor('Dominion of Newfoundland', 1935)?.party, 'Commission of Government');
  assert.equal(historicalPartyFor('Viceroyalty of New Spain', 1800)?.party, 'Spanish viceregal administration');
  assert.equal(historicalPartyFor('Viceroyalty of New Spain', 1850), null);
});

test('source labels distinguish absent party systems and contested authority from partisan rule', () => {
  assert.equal(historicalPartyFor('Falkland Islands', 2026)?.kind, 'nonpartisan');
  assert.equal(historicalPartyFor('Tuvalu', 2026)?.kind, 'nonpartisan');
  assert.equal(historicalPartyFor('Switzerland', 2026)?.kind, 'coalition');
  assert.equal(historicalPartyFor('Western Sahara', 2026)?.kind, 'disputed');
  assert.equal(historicalPartyFor('Afghanistan', 2026)?.kind, 'movement');
  assert.equal(historicalPartyFor('Saint Vincent and the Grenadines', 2025)?.party, 'Unity Labour Party');
  assert.equal(historicalPartyFor('Saint Vincent and the Grenadines', 2026)?.party, 'New Democratic Party');
  assert.match(historicalPartyFor('Saint Vincent and the Grenadines', 2026)?.sourceUrl, /^https:\/\/data\.ipu\.org\//);
});

test('Soviet and Yugoslav party names respect January 1 at a mid-year renaming', () => {
  assert.equal(historicalPartyFor('USSR', 1925)?.party, 'Russian Communist Party (Bolsheviks)');
  assert.equal(historicalPartyFor('USSR', 1926)?.party, 'All-Union Communist Party (Bolsheviks)');
  assert.equal(historicalPartyFor('Yugoslavia', 1952)?.party, 'Communist Party of Yugoslavia');
  assert.equal(historicalPartyFor('Yugoslavia', 1953)?.party, 'League of Communists of Yugoslavia');
});
