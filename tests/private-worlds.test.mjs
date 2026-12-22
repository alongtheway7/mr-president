// Each signed-in player has a world of their own, with its own clock, and a god who outlives it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'cloudflare:workers') return next(specifier, context);
    const source = 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});
globalThis.WebSocketRequestResponsePair ??= class {};
const { default: worker, WorldRoom } = await import('../src/worker.mjs');

const start = Date.UTC(2026, 11, 22, 12);
const HOUR = 3_600_000;
const user = { id: 'p1', name: 'One', email: 'one@example.test' };

function room(db = new DatabaseSync(':memory:'), env = {}) {
  const storage = { alarm: null,
    sql: { exec: (query, ...values) => { const rows = db.prepare(query).all(...values); return { toArray: () => rows }; } },
    transactionSync: change => change(), getAlarm: async () => storage.alarm, setAlarm: async at => { storage.alarm = at; } };
  const object = new WorldRoom({ storage, setWebSocketAutoResponse() {}, getWebSockets: () => [], waitUntil() {} }, { DEVELOPMENT: '1', ...env });
  return { object, db, storage };
}
const call = async (object, action = null, role = 'private', present = true) => {
  const response = await object.fetch(new Request('https://room.internal/state', { method: 'POST', headers: { 'X-Room-Role': role }, body: JSON.stringify({ user, action, present, dev: true }) }));
  return { status: response.status, ...await response.json() };
};
async function ring({ object, storage }) { storage.alarm = null; await object.alarm(); }

test('a player begins a world, acts in it, pauses it and begins another as the same god', async t => {
  let clock = start;
  t.mock.method(Date, 'now', () => clock);
  const home = room();
  const { object, storage } = home;
  const empty = await call(object);
  assert.equal(empty.world, null);
  assert.equal(empty.mode, 'private');
  assert.equal((await call(object, { type: 'cast', power: 'stir', target: 'france' })).status, 409);
  assert.equal((await call(object, { type: 'newWorld', year: 1960, name: '<b>', rivals: 'gentle' })).status, 400);

  let state = await call(object, { type: 'newWorld', year: 1960, name: 'Night Owl', sigil: 'wave', rivals: 'fierce' });
  assert.equal(state.status, 200);
  assert.equal(state.world.watcher.name, 'Night Owl');
  assert.equal(state.world.watcher.rivals.length, 4);
  assert.ok(state.world.ticker.length > 10, 'the world is already busy');
  assert.ok(storage.alarm > clock, 'and will move by itself');
  const worldId = state.world.id;

  // Nothing of the old game works here.
  assert.equal((await call(object, { type: 'claim', country: 'france', leader: 'Me', worldId })).status, 400);
  assert.equal((await call(object, { type: 'reset', year: 1914, confirm: 'RESET', worldId })).status, 400);

  state = await call(object, { type: 'favour', nation: 'mali', worldId });
  assert.deepEqual(state.world.watcher.favourites.map(item => item.nation), ['mali']);
  const before = state.world.watcher.influence;
  const quote = await (await object.fetch(new Request('https://room.internal/quote?power=bless&target=mali'))).json();
  assert.ok(quote.cost > 0 && quote.chance > .5 && !quote.blocked);
  assert.equal((await call(object, { type: 'cast', power: 'bless', target: 'mali', price: 1, worldId })).status, 400, 'a price that rose is refused');
  state = await call(object, { type: 'cast', power: 'bless', target: 'mali', price: quote.cost, worldId });
  assert.equal(state.world.watcher.influence, before - quote.cost);
  assert.equal(state.world.watcher.acts[0].status, 'waiting');
  clock += HOUR;
  await ring(home);
  state = await call(object);
  assert.notEqual(state.world.watcher.acts[0].status, 'waiting');
  const at = JSON.stringify([state.world.wars, state.world.watcher, state.world.nations]).search(/"by"|"fates"|"sways"|"ward"/);
  assert.equal(at, -1, 'who else pushes is not sent to the browser');

  // Paused, the world stands still for as long as the player likes, and no Influence comes in.
  await call(object, { type: 'clock', paused: true, worldId });
  const held = await call(object);
  clock += 30 * HOUR;
  storage.alarm = null;
  const later = await call(object);
  assert.equal(later.serverNow, held.serverNow);
  assert.equal(later.world.watcher.influence, held.world.watcher.influence);
  assert.equal(storage.alarm, null);
  await call(object, { type: 'clock', paused: false, worldId });
  clock += HOUR;
  assert.equal((await call(object)).serverNow, held.serverNow + HOUR);
  state = await call(object, { type: 'clock', speed: 48, worldId });
  assert.equal(state.world.speed, 48);
  assert.equal((await call(object, { type: 'clock', speed: 5000, worldId })).status, 400);

  // The god survives a restart and a new world.
  const points = object.world.watcher.god.points;
  assert.ok(points > 0);
  const again = room(home.db);
  assert.equal((await call(again.object)).world.id, worldId);
  assert.equal((await call(again.object, { type: 'newWorld', year: 1914, rivals: 'off' })).status, 409);
  state = await call(again.object, { type: 'newWorld', year: 1914, rivals: 'off', confirm: true });
  assert.notEqual(state.world.id, worldId);
  assert.equal(state.world.watcher.name, 'Night Owl');
  assert.equal(again.object.world.watcher.god.points, points);
  assert.equal(state.world.watcher.rivals.length, 0);
  assert.equal(state.world.watcher.favourites.length, 0);
});

test('a world left alone runs for three days, stops, and picks up when its god returns', async t => {
  let clock = start;
  t.mock.method(Date, 'now', () => clock);
  const home = room();
  const { object, storage } = home;
  await call(object, { type: 'newWorld', year: 1960, name: 'Owl', rivals: 'gentle' });
  const began = object.world.lastTick;
  for (let hours = 0; hours < 90; hours += 6) {
    clock += 6 * HOUR;
    if (storage.alarm !== null) await ring(home);
  }
  assert.equal(storage.alarm, null, 'no more alarms');
  const ran = (object.world.lastTick - began) / HOUR;
  assert.ok(ran >= 60 && ran <= 73, `ran for ${ran} hours`);
  const stopped = object.world.lastTick;
  const state = await call(object);
  assert.equal(state.clock.paused, false);
  assert.ok(state.serverNow - stopped <= 7 * HOUR, 'the days nobody watched did not happen');
  assert.ok(storage.alarm > clock);
});

test('a lost alarm is set again, and what was witnessed is kept', async t => {
  let clock = start;
  t.mock.method(Date, 'now', () => clock);
  const home = room();
  const { object, storage } = home;
  await call(object, { type: 'newWorld', year: 1960, name: 'Owl', rivals: 'off' });
  storage.alarm = clock - 10 * 60_000;
  await call(object);
  assert.equal(storage.alarm, clock + 60_000, 'an alarm that never rang does not stop the world');
  clock += 1000;
  await call(object);
  assert.equal(storage.alarm, clock + 59_000, 'one that is still to come is left alone');
  storage.alarm = clock + 5 * 60_000;
  await call(object);
  assert.equal(storage.alarm, clock + 60_000, 'and it comes sooner while somebody watches');

  object.world.watcher.god.influence = 10;
  object.world.events.unshift({ ...object.world.events[0], id: ++object.world.eventSequence, level: 'headline' });
  clock += 1000;
  assert.equal((await call(object)).world.watcher.influence, 13);
  assert.equal(room(home.db).object.world.watcher.god.influence, 13);
});

test('signed-in players reach their own room and visitors the shared one', async () => {
  const asked = [];
  const env = { DEVELOPMENT: '1', ADMIN_EMAIL: 'admin@example.test', WORLD: { idFromName: name => name, get: name => ({ fetch: async (url, options) => { asked.push([name, typeof url === 'string' ? new URL(url).pathname : '', options?.body ? JSON.parse(options.body) : null]); return Response.json({ ok: true }); } }) } };
  const base = 'http://localhost:8787';
  const login = async name => (await worker.fetch(new Request(`${base}/api/auth/dev`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }), env)).headers.get('Set-Cookie').split(';')[0];
  await worker.fetch(new Request(`${base}/api/state`), env);
  assert.equal(asked.at(-1)[0], 'shared-world-v1');
  const one = await login('one');
  const admin = await login('admin');
  await worker.fetch(new Request(`${base}/api/state`, { headers: { cookie: one } }), env);
  assert.equal(asked.at(-1)[0], 'watcher-v1:local:one');
  for (const path of ['chronicle', 'country?id=x', 'quote?power=stir', 'reference']) {
    await worker.fetch(new Request(`${base}/api/${path}`, { headers: { cookie: one } }), env);
    assert.equal(asked.at(-1)[0], 'watcher-v1:local:one', path);
  }
  const act = (cookie, action) => worker.fetch(new Request(`${base}/api/action`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', cookie }, body: JSON.stringify(action) }), env);
  assert.equal((await act(one, { type: 'reset', steward: true })).status, 403);
  assert.equal((await act(admin, { type: 'claim', steward: true })).status, 403);
  await act(admin, { type: 'announce', message: 'Hello.', steward: true });
  assert.ok(asked.some(([name, , body]) => name === 'shared-world-v1' && body?.action?.type === 'announce'));
  assert.equal(asked.at(-1)[0], 'watcher-v1:local:admin');
});

test('the visitors’ world is replaced once for each edition and never otherwise', async t => {
  let clock = start;
  t.mock.method(Date, 'now', () => clock);
  const tick = object => object.fetch(new Request('https://room.internal/tick'));
  const old = room();
  const steward = { id: 'a', name: 'A', email: 'a@example.test', admin: true };
  await old.object.fetch(new Request('https://room.internal/state', { method: 'POST', headers: { 'X-Room-Role': 'shared' }, body: JSON.stringify({ user: steward, action: { type: 'init', year: 1914, steward: true }, present: true, dev: true }) }));
  const first = old.object.world.id;
  await tick(old.object);
  assert.equal(old.object.world.id, first, 'no edition is set, so nothing happens');

  const next = room(old.db, { PUBLIC_EDITION: '2' });
  assert.equal(next.object.world.id, first);
  assert.equal((await tick(next.object)).status, 204);
  const second = next.object.world.id;
  assert.notEqual(second, first);
  assert.equal(next.object.world.startYear, 2026);
  assert.equal(next.object.world.watcher, undefined);
  assert.ok(next.object.world.events.length > 10);
  assert.deepEqual(next.object.world.players, {});
  assert.equal(old.db.prepare('SELECT COUNT(*) AS count FROM chronicle WHERE at < ?').get(start - 11 * HOUR).count, 0);
  clock += HOUR;
  await tick(next.object);
  const again = room(old.db, { PUBLIC_EDITION: '2' });
  await tick(again.object);
  assert.equal(again.object.world.id, second, 'the same edition never replaces it again');

  // A player's own world is never touched by this.
  const own = room(undefined, { PUBLIC_EDITION: '2' });
  await call(own.object, { type: 'newWorld', year: 1960, name: 'Owl', rivals: 'off' });
  const { id } = own.object.world;
  await tick(own.object);
  assert.equal(own.object.world.id, id);
});
