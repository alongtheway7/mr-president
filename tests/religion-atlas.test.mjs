import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { historicalFactsFor } from '../src/profile-facts.mjs';

const religion = (region, year = 2026) => historicalFactsFor(region, year).religion;

test('the latest atlas has religion evidence or a documented limitation for each playable region', async () => {
  const map = JSON.parse(await readFile(new URL('../public/data/world-modern-expanded.geojson', import.meta.url), 'utf8'));
  for (const { properties: region } of map.features.filter(({ properties }) => properties.playable)) {
    const info = religion(region);
    assert.ok(info, `${region.id} lacks a religion record`);
    assert.ok(info.year <= 2026, region.id);
    assert.ok(info.communities.length, region.id);
    assert.match(info.sourceUrl, /^https:\/\//);
    assert.ok(['majority', 'mixed', 'limited', 'uninhabited'].includes(info.status));
    assert.equal(Boolean(info.majority), info.status === 'majority', region.id);
    if (info.majorityShare !== undefined) assert.ok(info.majorityShare > 50 && info.majorityShare <= 100, region.id);
  }
});

test('North Korea has documented traditions without a claimed nationwide majority', () => {
  const current = religion('North Korea');
  assert.equal(current.status, 'limited');
  assert.deepEqual(current.communities, ['Buddhism', 'Cheondoism', 'Christianity', 'Korean folk traditions']);
  assert.equal(current.year, 2023);
  assert.equal(current.majorityShare, undefined);
  assert.equal(religion('North Korea', 2002).year, 2002);
  assert.equal(religion("Korea, Democratic People's Republic of", 1960).status, 'limited');
  assert.equal(religion('North Korea', 1945), null);
  assert.equal(religion('South Korea').status, 'mixed');
});

test('a combined residual group, legal religion or absent population cannot imply a majority', () => {
  assert.equal(religion('Taiwan').status, 'limited');
  assert.equal(religion('Somaliland').status, 'limited');
  assert.equal(religion('Northern Cyprus').status, 'limited');
  assert.equal(religion('French Southern and Antarctic Lands').status, 'uninhabited');
  assert.equal(religion('An unsourced historical region', 1800), null);
});

test('dated local and historical census records do not backfill before coverage', () => {
  assert.equal(religion('Canada', 1870), null);
  assert.equal(religion('Canada', 1878).status, 'limited');
  assert.equal(religion('Canada', 1885).year, 1881);
  assert.equal(religion('Canada').majorityShare, 53.3);
  assert.equal(religion('British Raj', 1880), null);
  assert.equal(religion('British Raj', 1890).status, 'limited');
  assert.equal(religion('British Raj', 1948), null);
  assert.equal(religion('North Yemen', 1970).year, 1970);
  assert.equal(religion('South Yemen', 1970).year, 1970);
  assert.equal(religion('South Yemen', 1991), null);
});
