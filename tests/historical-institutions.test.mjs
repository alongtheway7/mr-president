import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { historicalInstitutionsFor } from '../src/historical-institutions.mjs';

test('the expanded modern atlas has an institutional description for every playable region', () => {
  const data = new URL('../public/data/', import.meta.url);
  const atlas = JSON.parse(readFileSync(new URL('index.json', data))).at(-1);
  const regions = JSON.parse(readFileSync(new URL(atlas.file, data))).features.map(item => item.properties);
  const missing = regions.filter(region => region.playable && !historicalInstitutionsFor(region, 2026)?.government);
  assert.deepEqual(missing.map(region => region.historicalName), []);
  const withoutExecutive = regions.filter(region => region.playable && !historicalInstitutionsFor(region, 2026)?.historicalLeader);
  assert.deepEqual(withoutExecutive.map(region => region.historicalName), ['Western Sahara']);
});

test('January starts preserve office changes and constitutional identities', () => {
  assert.equal(historicalInstitutionsFor('United States of America', 1800).historicalLeader, 'John Adams');
  assert.equal(historicalInstitutionsFor('Germany', 1933).historicalLeader, 'Kurt von Schleicher');
  assert.equal(historicalInstitutionsFor('India', 1947).leaderTitle, 'Viceroy and Governor-General of India');
  assert.equal(historicalInstitutionsFor('India', 1948).government, 'Parliamentary dominion');
  assert.equal(historicalInstitutionsFor('Canada', 1980).government, 'Federal parliamentary monarchy');
  assert.equal(historicalInstitutionsFor('France', 2026).headOfState.name, 'Emmanuel Macron');
  assert.equal(historicalInstitutionsFor('Australia', 1901).historicalLeader, 'Edmund Barton');
});

test('atlas labels honor different historical polities and leave unsupported fields unassigned', () => {
  assert.equal(historicalInstitutionsFor('Prussia', 1800).historicalLeader, 'Friedrich Wilhelm III');
  assert.equal(historicalInstitutionsFor('Prussia', 1914), null);
  assert.equal(historicalInstitutionsFor('Bhutan', 1815).leaderTitle, 'Druk Desi');
  assert.equal(historicalInstitutionsFor('Kingdom of Hawaii', 1893).historicalLeader, 'Liliʻuokalani');
  assert.equal(historicalInstitutionsFor('Tibet', 1951).historicalLeader, 'Tenzin Gyatso');
  assert.equal(historicalInstitutionsFor('Western Sahara', 2026).historicalLeader, undefined);
});

test('archival fallback resolves small states independently of similar country codes', () => {
  const dominica = historicalInstitutionsFor('Dominica', 2026);
  assert.equal(dominica.historicalLeader, 'Roosevelt Skerrit');
  assert.equal(dominica.legislature, 'House of Assembly');
  assert.equal(dominica.institutionYear, 2025);
  assert.equal(historicalInstitutionsFor('Belize', 2026).historicalLeader, 'John Briceño');
  assert.equal(historicalInstitutionsFor('Kiribati', 2026).termYears, 4);
  assert.equal(historicalInstitutionsFor('Northern Cyprus', 2026).historicalLeader, 'Tufan Erhürman');
  assert.equal(historicalInstitutionsFor('Dominica', 2027), null);
});
