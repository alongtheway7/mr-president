import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { battleUpdateText, coalitionName, groupBattleLog, movementText } from '../src/ui/war-labels.mjs';
import { battleEra, battleLights } from '../src/battle-lights.mjs';

const names = { usa: 'United States of America', russia: 'Russia', canada: 'Canada', italy: 'Italy' };
const nameOf = id => names[id];
const war = { attacker: 'usa', defender: 'russia', attackers: ['usa', 'canada'], defenders: ['russia'],
  status: 'active', fightingSince: 1, frontMovement: 'holding' };

test('sides are named after their leaders', () => {
  assert.equal(coalitionName(war, 'attackers', nameOf), 'US-led coalition');
  assert.equal(coalitionName(war, 'defenders', nameOf), 'Russia');
  assert.equal(coalitionName({ ...war, defenders: ['russia', 'italy'] }, 'defenders', nameOf), 'Russia-led coalition');
});

test('movement is advancing, counter-attacking, driving back, or holding', () => {
  assert.equal(movementText(war, nameOf), 'Front holding');
  assert.equal(movementText({ ...war, frontMovement: 'attackers' }, nameOf), 'US-led coalition advancing');
  assert.equal(movementText({ ...war, frontMovement: 'defenders' }, nameOf), 'Russia counter-attacking');
  assert.equal(movementText({ ...war, frontMovement: 'attackers', progress: 0, defenseProgress: .04 }, nameOf), 'US-led coalition driving Russia back');
  assert.equal(movementText({ ...war, frontMovement: 'defenders', progress: .12, defenseProgress: 0 }, nameOf), 'Russia driving US-led coalition back');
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


test('the page declares an icon and a share preview', async () => {
  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const file of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'og-image.png']) {
    assert.ok(page.includes(file), `${file} is not referenced`);
    assert.ok((await readFile(new URL(`../public/${file}`, import.meta.url))).length > 100, `${file} is empty`);
  }
  assert.match(page, /name="twitter:card"/);
});

test('build generates quantized TopoJSON files for every atlas', async () => {
  const index = JSON.parse(await readFile(new URL('../public/data/index.json', import.meta.url), 'utf8'));
  for (const entry of index) {
    const topo = JSON.parse(await readFile(new URL(`../public/data/topo/${entry.file.replace('.geojson', '.json')}`, import.meta.url), 'utf8'));
    assert.equal(topo.type, 'Topology');
    assert.ok(topo.objects?.countries?.geometries?.length > 0, `${entry.file} topo missing countries`);
  }
});

test('armies are lights whose pattern shows the unit and the age, and which go out with losses', () => {
  assert.deepEqual([1805, 1890, 1938, 2026].map(battleEra), ['early', 'industrial', 'worldwar', 'modern']);
  for (const kind of ['troops', 'tanks', 'ships']) for (const year of [1805, 1890, 1938, 2026]) assert.ok(battleLights(kind, year).lights.length >= 3, `${kind} in ${year}`);
  assert.equal(battleLights('jets', 1805).lights.length, 0);
  assert.notDeepEqual(battleLights('troops', 1805).lights, battleLights('troops', 2026).lights);
  const lit = strength => battleLights('troops', 2026, strength).lights.filter(light => light.lit).length;
  assert.equal(lit(1), 20);
  assert.equal(lit(.5), 10);
  assert.equal(lit(.001), 1);
  assert.equal(lit(0), 0);
});
