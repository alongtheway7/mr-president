import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, markPresent, mutate } from '../src/world.mjs';
import { ROW_LENGTH, fromRows, toRows } from '../src/storage.mjs';

const start = Date.UTC(2026, 10, 22);
const player = { id: 'p1', email: 'p1@example.test', name: 'One' };
const wire = value => JSON.parse(JSON.stringify(value));

function campaign() {
  const world = makeWorld(2026, start);
  mutate(world, player, { type: 'claim', country: 'united-states-of-america', leader: 'Alice', worldId: world.id }, start);
  return world;
}

test('a campaign survives being split into rows', () => {
  const world = campaign();
  advanceWorld(world, start + 3_600_000);
  const rows = toRows(world);
  const restored = fromRows(rows);
  assert.deepEqual(restored, wire(world));
  assert.deepEqual(Object.keys(restored.nations), Object.keys(world.nations));
  for (const text of rows.values()) assert.ok(text.length <= ROW_LENGTH);
});

test('long parts continue across rows without cutting characters', () => {
  const world = campaign();
  world.news.unshift({ id: 1, message: '🕊️'.repeat(200) });
  const rows = toRows(world, 101);
  assert.ok(rows.size > 20);
  for (const text of rows.values()) assert.equal(Buffer.from(text, 'utf8').toString('utf8'), text);
  // Row order from storage is not guaranteed.
  assert.deepEqual(fromRows(new Map([...rows].reverse())), wire(world));
});

test('a routine tick leaves reference records and quiet collections alone', () => {
  const world = campaign();
  const before = toRows(world);
  const next = structuredClone(world);
  markPresent(next, player, start + 60_000);
  advanceWorld(next, start + 60_000);
  const after = toRows(next);
  const changed = [...after].filter(([key, text]) => before.get(key) !== text);
  assert.ok(!changed.some(([key]) => key.startsWith('reference#') || key.startsWith('relations#')),
    `unexpected rewrite: ${changed.map(([key]) => key)}`);
  const total = rows => [...rows].reduce((sum, [, text]) => sum + Buffer.byteLength(text), 0);
  assert.ok(total(changed) < total(after) * 0.65, `rewrote ${total(changed)} of ${total(after)} bytes`);
});

test('an incomplete save is reported rather than loaded', () => {
  const rows = toRows(campaign());
  rows.delete('reference#0');
  assert.throws(() => fromRows(rows), /incomplete/);
});
