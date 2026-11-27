// Runs the real world tick of the Worker against an in-memory database, so that an AI declaration is
// queued, emailed and released exactly as in production.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { makeWorld, mutate, PRESENCE } from '../src/world.mjs';
import { declarationBlocker } from '../src/diplomacy.mjs';
import { planAiWar } from '../src/features/reputation.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'cloudflare:workers') return next(specifier, context);
    const source = 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});
globalThis.WebSocketRequestResponsePair ??= class {};
const { WorldRoom } = await import('../src/worker.mjs');

const hour = 3_600_000;
const day = 24 * hour;
const start = Date.UTC(2026, 0, 2);
const player = { id: 'p1', email: 'p1@example.test' };

function room(env) {
  const db = new DatabaseSync(':memory:');
  const pending = [];
  const ctx = {
    storage: {
      sql: { exec(query, ...values) {
        const rows = db.prepare(query).all(...values);
        return { toArray: () => rows };
      } },
      transactionSync: change => change(),
    },
    setWebSocketAutoResponse() {},
    getWebSockets: () => [],
    waitUntil: promise => pending.push(promise),
  };
  return { object: new WorldRoom(ctx, env), db, pending };
}

// A campaign one minute before a review at which an AI government will attack the player.
function brink() {
  const world = makeWorld(2026, start);
  world.crises.nextAt = Number.MAX_SAFE_INTEGER;
  mutate(world, player, { worldId: world.id, type: 'claim', country: 'mongolia', leader: 'Tester' }, start);
  const nation = world.nations.mongolia;
  world.players[player.id].shield = { until: 0 };
  delete nation.shieldUntil;
  for (let at = start + 2 * day; at < start + 400 * day; at += hour) {
    nation.lastSeen = at - hour;
    if (!planAiWar(world, at, (attacker, target) => !declarationBlocker(world, attacker, target, at))) continue;
    Object.assign(world, { lastTick: at - 60_000, nextAiDiplomacyAt: at - 1, activeUntil: at + PRESENCE });
    return { world, at };
  }
  throw new Error('No AI government ever attacked.');
}

const tick = object => object.fetch(new Request('https://room.internal/tick'));

test('the world tick emails the warning for an AI declaration and then lets the war begin', async t => {
  const { world, at } = brink();
  let clock = at;
  t.mock.method(Date, 'now', () => clock);
  const { object, db } = room({ DEVELOPMENT: '1' });
  object.save(world);

  assert.equal((await tick(object)).status, 204);
  const war = object.world.wars.find(entry => entry.defender === 'mongolia');
  assert.ok(war, 'an AI government declared war');
  assert.equal(war.status, 'warning');
  assert.equal(war.noticePending, undefined, 'the notice was delivered');
  const mail = db.prepare('SELECT recipient, details, done FROM mail').all();
  assert.equal(mail.length, 1);
  assert.equal(mail[0].recipient, player.email);
  assert.equal(mail[0].done, 1);
  assert.equal(JSON.parse(mail[0].details).warId, war.id);

  object.world.nations.mongolia.lastSeen = war.startsAt;
  clock = war.startsAt + 5 * 60_000;
  assert.equal((await tick(object)).status, 204);
  const fighting = object.world.wars.find(entry => entry.id === war.id);
  assert.equal(fighting.status, 'active');
  assert.ok(fighting.battleDays > 0);
});

test('a visit that advances the world also queues the AI warning', async t => {
  const { world, at } = brink();
  t.mock.method(Date, 'now', () => at);
  const { object, db, pending } = room({ DEVELOPMENT: '1' });
  object.save(world);
  object.observe({ id: 'visitor', email: 'visitor@example.test' }, true, at);
  await Promise.all(pending);
  assert.ok(object.world.wars.some(entry => entry.defender === 'mongolia'));
  assert.equal(db.prepare('SELECT done FROM mail').all()[0]?.done, 1);
});

test('without email delivery the tick runs and no AI government declares war on a player', async t => {
  const { world, at } = brink();
  t.mock.method(Date, 'now', () => at);
  const { object, db } = room({});
  object.save(world);
  assert.equal((await tick(object)).status, 204);
  assert.equal(object.world.lastTick, at);
  assert.ok(!object.world.wars.some(entry => entry.defender === 'mongolia'));
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM mail').get().count, 0);
});
