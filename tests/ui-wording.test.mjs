import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { battleUpdateText, coalitionName, groupBattleLog, mergeDispatches, movementText } from '../src/ui/war-labels.mjs';
import { wireGroups, wireIcon } from '../src/ui/wire.mjs';
import { BATTLE_ERAS, battleArtByEra, battleArtForYear, battleEra } from '../src/battle-art.mjs';

const names = { usa: 'United States of America', russia: 'Russia', canada: 'Canada', italy: 'Italy' };
const nameOf = id => names[id];
const war = { attacker: 'usa', defender: 'russia', attackers: ['usa', 'canada'], defenders: ['russia'],
  status: 'active', fightingSince: 1, frontMovement: 'holding' };

test('sides are named after their leaders', () => {
  assert.equal(coalitionName(war, 'attackers', nameOf), 'US-led coalition');
  assert.equal(coalitionName(war, 'defenders', nameOf), 'Russia');
  assert.equal(coalitionName({ ...war, defenders: ['russia', 'italy'] }, 'defenders', nameOf), 'Russia-led coalition');
});

test('movement is advancing, counter-attacking or holding', () => {
  assert.equal(movementText(war, nameOf), 'Front holding');
  assert.equal(movementText({ ...war, frontMovement: 'attackers' }, nameOf), 'US-led coalition advancing');
  assert.equal(movementText({ ...war, frontMovement: 'defenders' }, nameOf), 'Russia counter-attacking');
  assert.equal(movementText({ ...war, status: 'paused' }, nameOf), 'Combat paused');
  assert.equal(movementText({ ...war, fightingSince: null }, nameOf), 'Combat pending');
});

test('routine updates do not contradict the front summary', () => {
  const detail = 'France is advancing — France leads the armor clash.';
  assert.equal(battleUpdateText({ message: 'Battle update: The front is holding.', detail }), `Battle update: ${detail}`);
  assert.equal(battleUpdateText({ message: 'Battle update: Italy pushes back.', detail }), `Battle update: Italy pushes back. ${detail}`);
  assert.equal(battleUpdateText({ message: 'Italy controls 1 of 4 sectors in France.', detail }), 'Italy controls 1 of 4 sectors in France.');
});

test('the battle log merges repeats and keeps changes', () => {
  const status = (at, text) => [`report:${at}`, { at, kind: 'status', text }];
  const loss = (at, nation, troops) => [`loss:${at}:${nation}`, { at, kind: 'loss', nation, tally: { troops }, text: `${nation} ${troops}` }];
  const rows = groupBattleLog([
    status(1, 'holding'), loss(1, 'usa', 10), status(2, 'holding'), loss(2, 'usa', 5), status(3, 'holding'),
    status(4, 'advancing'), status(5, 'holding'),
    ['control:6', { at: 6, kind: 'front', text: 'captured' }],
    status(7, 'holding'), loss(7, 'usa', 1),
  ]);
  assert.deepEqual(rows.map(row => [row.kind, row.text, row.count, row.from, row.to]).filter(([kind]) => kind === 'status'), [
    ['status', 'holding', 1, 7, 7], ['status', 'holding', 1, 5, 5], ['status', 'advancing', 1, 4, 4], ['status', 'holding', 3, 1, 3],
  ]);
  const losses = rows.filter(row => row.kind === 'loss');
  assert.deepEqual(losses.map(row => [row.count, row.tally.troops]), [[1, 1], [2, 15]]);
  assert.equal(losses[1].key, 'loss:1:usa');
  assert.deepEqual(rows.map(row => row.to), [...rows.map(row => row.to)].sort((a, b) => b - a));
});

test('the War Room merges repeated dispatches and totals their losses', () => {
  const report = (at, message, troops) => ({ at, message, losses: { usa: troops }, unitLosses: { usa: { troops, tanks: 1 } } });
  const reports = [report(1, 'Battle update: The front is holding.', 4), report(2, 'Battle update: The front is holding.', 6),
    report(3, 'Reinforcements arrived.', 0)];
  const rows = mergeDispatches(reports);
  assert.deepEqual(rows.map(row => [row.text, row.count, row.from, row.at]), [
    ['Reinforcements arrived.', 1, 3, 3], ['Battle update: The front is holding.', 2, 1, 2],
  ]);
  assert.deepEqual(rows[1].losses, { usa: 10 });
  assert.deepEqual(rows[1].unitLosses, { usa: { troops: 10, tanks: 2 } });
  assert.deepEqual(reports[1].unitLosses, { usa: { troops: 6, tanks: 1 } });
});

test('the page declares an icon and a share preview', async () => {
  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const file of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'og-image.png']) {
    assert.ok(page.includes(file), `${file} is not referenced`);
    assert.ok((await readFile(new URL(`../public/${file}`, import.meta.url))).length > 100, `${file} is empty`);
  }
  assert.match(page, /name="twitter:card"/);
});

test('the World Wire groups entries by day, merges war joins and marks own nation', () => {
  const entries = [
    { kind: 'war', day: 'May 4', message: 'Canada joined the war on United States of America’s side.' },
    { kind: 'war', day: 'May 4', message: 'United Kingdom joined the war on United States of America’s side.' },
    { kind: 'war', day: 'May 4', message: 'France joined the war on United States of America’s side.' },
    { kind: 'battle', day: 'May 4', message: 'Battle of Anchorage began.' },
    { kind: 'politics', day: 'May 3', message: 'United States of America passed a reform.' },
  ];
  const groups = wireGroups(entries, entry => entry.day, ['United States of America']);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].day, 'May 4');
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[0].items[0].message, 'France, United Kingdom and Canada joined the war on United States of America’s side.');
  assert.equal(groups[0].items[0].own, true);
  assert.equal(groups[0].items[1].own, false);
  assert.equal(groups[1].day, 'May 3');
  assert.equal(groups[1].items[0].own, true);
  assert.ok(wireIcon('politics').length > 0);
  assert.ok(wireIcon('unknown-kind').length > 0);
});

test('build generates quantized TopoJSON files for every atlas', async () => {
  const index = JSON.parse(await readFile(new URL('../public/data/index.json', import.meta.url), 'utf8'));
  for (const entry of index) {
    const topo = JSON.parse(await readFile(new URL(`../public/data/topo/${entry.file.replace('.geojson', '.json')}`, import.meta.url), 'utf8'));
    assert.equal(topo.type, 'Topology');
    assert.ok(topo.objects?.countries?.geometries?.length > 0, `${entry.file} topo missing countries`);
  }
});

test('era sprite sets cover all four periods and all four military arms', () => {
  assert.equal(battleEra(1805), 'early');
  assert.equal(battleEra(1890), 'industrial');
  assert.equal(battleEra(1938), 'worldwar');
  assert.equal(battleEra(2026), 'modern');
  for (const era of BATTLE_ERAS) {
    for (const arm of ['troops', 'tanks', 'jets', 'ships']) {
      assert.ok(Array.isArray(battleArtByEra[era][arm]) && battleArtByEra[era][arm].length > 0, `${era}.${arm} missing`);
    }
  }
  assert.notEqual(battleArtForYear(1805).ships, battleArtForYear(2026).ships);
  assert.notEqual(battleArtForYear(1938).jets, battleArtForYear(2026).jets);
});
