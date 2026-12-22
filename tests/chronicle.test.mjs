// The Worker keeps every event of the living world in its own table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { makeWorld } from '../src/world.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'cloudflare:workers') return next(specifier, context);
    const source = 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});
globalThis.WebSocketRequestResponsePair ??= class {};
const { WorldRoom } = await import('../src/worker.mjs');

const start = Date.UTC(2026, 11, 22);
const HOUR = 3_600_000;
const admin = { id: 'admin', email: 'admin@example.test', name: 'Admin', admin: true };

function room(db = new DatabaseSync(':memory:')) {
  const ctx = {
    storage: {
      sql: { exec(query, ...values) {
        const rows = db.prepare(query).all(...values);
        return { toArray: () => rows };
      } },
      transactionSync: change => change(),
    },
    setWebSocketAutoResponse() {}, getWebSockets: () => [], waitUntil() {},
  };
  return { object: new WorldRoom(ctx, { DEVELOPMENT: '1' }), db };
}
const get = async (object, query = '') => {
  const response = await object.fetch(new Request(`https://room.internal/chronicle${query}`));
  return { status: response.status, ...await response.json() };
};
const tick = object => object.fetch(new Request('https://room.internal/tick'));
const act = (object, action) => object.fetch(new Request('https://room.internal/state', { method: 'POST', body: JSON.stringify({ user: admin, action, present: true, dev: true }) }));

test('a running campaign comes alive in place and its history is kept, paged and filtered', async t => {
  let clock = start;
  t.mock.method(Date, 'now', () => clock);
  const { db } = room();
  const old = makeWorld(1914, start);
  old.speed = 192;
  old.clockChanges = [{ at: start, elapsed: 0, speed: 192 }];
  db.prepare('INSERT INTO world (id, state) VALUES (1, ?)').run(JSON.stringify(old));
  const { object } = room(db);
  assert.equal(object.world.id, old.id, 'the campaign is the same one');
  assert.ok(object.world.living);

  for (let step = 0; step < 24; step += 1) {
    clock += HOUR / 2;
    assert.equal((await tick(object)).status, 204);
  }
  const total = db.prepare('SELECT COUNT(*) AS count, MAX(id) AS top FROM chronicle').get();
  assert.equal(total.top, object.world.eventSequence);
  assert.equal(total.count, object.world.eventSequence, 'no event is lost');
  assert.ok(total.count > object.world.events.length);

  const first = await get(object, '?limit=20');
  assert.equal(first.events.length, 20);
  assert.ok(first.events.every(event => event.level !== 'murmur'));
  const second = await get(object, `?limit=20&before=${first.next}`);
  assert.ok(second.events[0].id < first.events.at(-1).id);
  assert.ok((await get(object, '?level=headline')).events.every(event => ['headline', 'epoch'].includes(event.level)));
  assert.ok((await get(object, '?level=murmur')).events.some(event => event.level === 'murmur'));
  const nation = first.events.find(event => event.nations.length).nations[0];
  assert.ok((await get(object, `?nation=${nation}`)).events.every(event => event.nations.includes(nation)));
  assert.equal((await get(object, "?nation=x'%20OR%201=1")).status, 400);
  assert.equal((await get(object, '?level=loud')).status, 400);
  const wars = (await get(object, '?kinds=war,battle&level=murmur')).events;
  assert.ok(wars.every(event => ['war', 'battle'].includes(event.kind)));
  const word = first.events[0].message.split(' ')[0];
  assert.ok((await get(object, `?q=${encodeURIComponent(word.toUpperCase())}`)).events.some(event => event.id === first.events[0].id));
  assert.equal((await get(object, "?q=%25'%22;DROP")).events.length, 0);
  assert.deepEqual((await get(object, '?ids=3,1')).events.map(event => event.id), [3, 1]);

  const country = await object.fetch(new Request(`https://room.internal/country?id=${nation}`));
  assert.equal(country.status, 200);
  assert.equal((await country.json()).id, nation);
  assert.equal((await object.fetch(new Request('https://room.internal/country?id=atlantis'))).status, 404);

  // A restart continues where the campaign stopped.
  const again = room(db).object;
  assert.equal(again.savedEventId, total.top);
  clock += HOUR / 2;
  await tick(again);
  const later = db.prepare('SELECT COUNT(*) AS count FROM chronicle').get().count;
  assert.equal(later, again.world.eventSequence);

  // A new world starts a new history.
  assert.equal((await act(again, { type: 'reset', worldId: again.world.id, confirm: 'RESET', year: 1960 })).status, 200);
  assert.ok(again.world.living);
  const events = (await get(again, '?level=murmur')).events;
  assert.ok(events.length < 5 && events.every(event => event.at >= clock));
});
