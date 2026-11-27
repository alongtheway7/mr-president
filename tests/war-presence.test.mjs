// The "since your last visit" line, and the upgrade that removes the war briefings of earlier releases.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { recordWarPresence, upgradeWarPresence, viewWarSince, WAR_VISIT_GAP } from '../src/war-presence.mjs';
import { makeWorld, markPresent, mutate, viewWorld } from '../src/world.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'cloudflare:workers') return next(specifier, context);
    const source = 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});
globalThis.WebSocketRequestResponsePair ??= class {};
const { WorldRoom } = await import('../src/worker.mjs');

const now = Date.UTC(2026, 0, 2);
const later = now + WAR_VISIT_GAP + 1;
const user = { id: 'player', email: 'player@example.test' };

function fixture() {
  const nations = Object.fromEntries(['home', 'enemy'].map(id => [id, { id }]));
  nations.home.owner = user.id;
  const war = { id: 'war-1', attacker: 'home', defender: 'enemy', attackers: ['home'], defenders: ['enemy'], status: 'active',
    declaredAt: now - 500, progress: .25, defenseProgress: 0, support: { home: 68 }, unitLosses: { home: { troops: 1_000 } } };
  const world = { players: {}, nations, wars: [war] };
  const visit = at => recordWarPresence(world, user, nations.home, at);
  const since = () => viewWarSince(world, war, nations.home);
  return { world, nations, war, visit, since };
}

test('a return after an absence sums up what changed, and the summary lasts for the visit', () => {
  const { war, visit, since } = fixture();
  assert.equal(visit(now), false);
  assert.equal(since(), undefined);
  Object.assign(war, { progress: .45, support: { home: 63 }, unitLosses: { home: { troops: 4_200 } } });
  assert.equal(visit(later), true);
  assert.deepEqual(since(), { sectors: 1, support: -5, troops: 3_200 });
  war.unitLosses.home.troops = 5_000;
  assert.equal(visit(later + 15_000), false);
  assert.deepEqual(since(), { sectors: 1, support: -5, troops: 3_200 }, 'a poll during the visit changes nothing');
  assert.equal(visit(later + 15_000 + WAR_VISIT_GAP + 1), true);
  assert.deepEqual(since(), { sectors: 0, support: 0, troops: 0 });
});

test('lost ground counts against us', () => {
  const { war, visit, since } = fixture();
  visit(now);
  Object.assign(war, { progress: 0, defenseProgress: .45 });
  visit(later);
  assert.equal(since().sectors, -3);
});

test('a war that ended while away is summed up once, without a sector count', () => {
  const { war, visit, since } = fixture();
  visit(now);
  Object.assign(war, { status: 'ended', endedAt: now + 100, unitLosses: { home: { troops: 1_500 } } });
  visit(later);
  assert.deepEqual(since(), { support: 0, troops: 500 });
  visit(later + WAR_VISIT_GAP + 1);
  assert.equal(since(), undefined);
});

test('another government never sees the summary, and leaving office forgets it', () => {
  const { world, nations, war, visit, since } = fixture();
  visit(now);
  visit(later);
  assert.ok(since());
  assert.equal(viewWarSince(world, war, { id: 'enemy', owner: 'rival' }), undefined);
  nations.home.owner = null;
  recordWarPresence(world, user, null, later + 1);
  assert.equal(world.players[user.id].warVisit, undefined);
});

test('the campaign view carries the summary and no briefings', () => {
  const world = makeWorld(2026, now);
  const act = (type, at, fields = {}) => mutate(world, user, { worldId: world.id, type, ...fields }, at);
  act('claim', now, { country: 'united-states-of-america', leader: 'President' });
  act('declareWar', now, { target: 'russia' });
  markPresent(world, user, later);
  const view = viewWorld(world, user);
  assert.equal(view.warBriefings, undefined);
  assert.ok(view.world.wars[0].warSince);
  assert.equal(viewWorld(world, null).world.wars[0].warSince, undefined);
  assert.throws(() => act('readWarBriefing', later, { briefingId: 'x' }));
});

// The tables an earlier release left behind, loaded by this one.
function database() {
  const db = new DatabaseSync(':memory:');
  const room = () => new WorldRoom({
    storage: {
      sql: { exec(query, ...values) {
        const rows = db.prepare(query).all(...values);
        return { toArray: () => rows };
      } },
      transactionSync: change => change(),
    },
    setWebSocketAutoResponse() {},
    getWebSockets: () => [],
    waitUntil() {},
  }, { DEVELOPMENT: '1' });
  const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => row.name);
  return { db, room, tables };
}

test('a save with war briefings loads, they are cleared, and nothing else changes', t => {
  const world = makeWorld(2026, now);
  mutate(world, user, { worldId: world.id, type: 'claim', country: 'united-states-of-america', leader: 'President' }, now);
  mutate(world, user, { worldId: world.id, type: 'declareWar', target: 'russia' }, now);
  delete world.players[user.id].warVisit;
  t.mock.method(Date, 'now', () => now);
  const { db, room, tables } = database();
  room().save(world);
  const saved = room().world;
  const expected = JSON.parse(JSON.stringify(saved));

  // Put back what the previous release stored.
  const old = structuredClone(saved);
  old.warBriefingsSeeded = true;
  old.players[user.id].warBriefingBaseline = { nationId: 'united-states-of-america', at: now, wars: {} };
  room().save(old);
  db.exec(`CREATE TABLE war_return_briefings (player TEXT NOT NULL, id TEXT NOT NULL, observed INTEGER NOT NULL,
    details TEXT NOT NULL, PRIMARY KEY (player, id))`);
  db.prepare('INSERT INTO war_return_briefings VALUES (?, ?, ?, ?)').run(user.id, 'war:1', now, '{"id":"war:1"}');

  const loaded = room().world;
  assert.deepEqual(JSON.parse(JSON.stringify(loaded)), expected);
  assert.equal(loaded.id, world.id);
  assert.ok(!tables().includes('war_return_briefings'));
  const stored = db.prepare('SELECT value FROM world_parts').all().map(row => row.value).join('')
    + db.prepare('SELECT state FROM world').get().state;
  assert.ok(!stored.includes('warBriefing'));
  assert.equal(upgradeWarPresence(loaded), false);
});

test('briefings saved inside a player record are cleared too', () => {
  const world = { warBriefingsSeeded: true, players: { a: { warBriefings: [{ id: 'x' }], email: 'a@example.test' } } };
  assert.equal(upgradeWarPresence(world), true);
  assert.deepEqual(world, { players: { a: { email: 'a@example.test' } } });
});
