import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, markPresent, mutate, viewWorld } from '../src/world.mjs';
import { applyDelta, assemble, heldHashes, makeDelta } from '../src/live-protocol.mjs';
import { createLiveChannel } from '../src/ui/live.mjs';

const start = Date.UTC(2026, 10, 22);
const player = { id: 'p1', email: 'p1@example.test', name: 'One' };
const wire = value => JSON.parse(JSON.stringify(value));
const bytes = value => Buffer.byteLength(JSON.stringify(value));

function campaign() {
  const world = makeWorld(2026, start);
  mutate(world, player, { type: 'claim', country: 'united-states-of-america', leader: 'Alice', worldId: world.id }, start);
  mutate(world, player, { type: 'declareWar', target: 'russia', worldId: world.id }, start);
  return world;
}

test('deltas rebuild the exact view and stay small between ticks', () => {
  const world = campaign();
  const client = new Map();
  let base = new Map();
  let now = start;
  const sizes = [];
  for (let step = 0; step < 60; step++) {
    const view = wire(viewWorld(world, player, { compact: true }));
    const { set, drop, hashes } = makeDelta(view, base, ['publicOutreach']);
    applyDelta(client, wire({ set, drop }));
    base = hashes;
    assert.deepEqual(assemble(client), view);
    sizes.push(bytes({ set, drop }));
    now += step % 10 === 9 ? 3_600_000 : 15_000;
    markPresent(world, player, now);
    advanceWorld(world, now);
  }
  const full = sizes[0];
  const routine = sizes.slice(1).filter((_, index) => (index + 1) % 10 !== 0).sort((a, b) => a - b);
  const median = routine[Math.floor(routine.length / 2)];
  assert.ok(median < full * 0.1, `a routine update (${median} bytes) should be under a tenth of the full view (${full} bytes)`);
});

test('a receiver that reports its hashes gets only what it is missing', () => {
  const world = campaign();
  const view = wire(viewWorld(world, player, { compact: true }));
  const client = applyDelta(new Map(), makeDelta(view));
  const unchanged = makeDelta(view, new Map(Object.entries(heldHashes(client))));
  assert.deepEqual(unchanged.set, {});
  assert.deepEqual(unchanged.drop, []);

  view.world.nations.splice(3, 1);
  view.world.news.unshift({ id: 999, kind: 'world', message: 'New dispatch', at: start });
  view.cables = { ...view.cables, unread: 7 };
  const changed = makeDelta(view, new Map(Object.entries(heldHashes(client))));
  assert.deepEqual(assemble(applyDelta(client, wire(changed))), view);
  assert.ok(Object.keys(changed.set).length <= 5);
  assert.equal(changed.drop.length, 1);
});

test('a view that is only sometimes requested stays with the receiver', () => {
  const world = campaign();
  const withDesk = wire(viewWorld(world, player, { compact: true }));
  const without = wire(viewWorld(world, player, { compact: true, includeOutreach: false }));
  const first = makeDelta(withDesk);
  const client = applyDelta(new Map(), first);

  const second = makeDelta(without, first.hashes, ['publicOutreach']);
  assert.deepEqual(second.drop, []);
  applyDelta(client, second);
  assert.equal(assemble(client).publicOutreach, undefined);

  const third = makeDelta(withDesk, second.hashes, ['publicOutreach']);
  assert.ok(!Object.keys(third.set).some(path => path.startsWith('/publicOutreach')), 'an unchanged desk is not sent again');
  assert.deepEqual(assemble(applyDelta(client, third)), withDesk);
});

// A stand-in for the server end of the connection that follows the same protocol as the Worker.
function fakeServer(view) {
  const log = [];
  class Socket {
    constructor() {
      this.readyState = 0;
      this.held = null;
      Socket.current = this;
      queueMicrotask(() => { this.readyState = 1; this.onopen(); });
    }
    send(text) {
      const request = JSON.parse(text);
      log.push(request);
      let base = this.held && this.held.rev === request.rev ? this.held.hashes : null;
      if (!base && request.have) base = new Map(Object.entries(request.have));
      if (!base) return queueMicrotask(() => this.onmessage({ data: JSON.stringify({ t: 'need', n: request.n }) }));
      const { set, drop, hashes } = makeDelta(view(), base);
      this.held = { rev: `r${log.length}`, hashes };
      const data = JSON.stringify({ t: 'state', n: request.n, rev: this.held.rev, serverNow: log.length, set, drop });
      queueMicrotask(() => this.onmessage({ data }));
    }
    close() { this.readyState = 3; }
  }
  return { Socket, log };
}

test('the browser channel applies updates, recovers after server sleep and resets cleanly', async () => {
  let view = { world: { id: 'w', nations: [{ id: 'a', treasury: 1 }], wars: [], news: [] }, nationId: 'a' };
  const { Socket, log } = fakeServer(() => view);
  let time = 1_000;
  const channel = createLiveChannel({ url: 'ws://local', Socket, now: () => time });

  assert.deepEqual((await channel.sync({ present: true })).world, view.world);
  view = { ...view, world: { ...view.world, nations: [{ id: 'a', treasury: 2 }] } };
  assert.equal((await channel.sync({ present: true })).world.nations[0].treasury, 2);
  assert.equal(log[1].have, undefined, 'a quick follow-up relies on the server memory');

  Socket.current.held = null;
  const recovered = await channel.sync({ present: true });
  assert.equal(recovered.world.nations[0].treasury, 2);
  assert.ok(log.at(-1).have, 'the server asked what the browser holds');

  recovered.world.nations[0].treasury = 500;
  assert.equal((await channel.sync({})).world.nations[0].treasury, 2, 'callers cannot alter the held copy');

  time += 30_000;
  await channel.sync({});
  assert.ok(log.at(-1).have, 'after a quiet spell the browser reports unprompted');

  channel.reset();
  await channel.sync({});
  assert.deepEqual(log.at(-1).have, {});
});

test('the browser channel yields to ordinary requests when it cannot connect', async () => {
  let attempts = 0;
  class Refused {
    constructor() { attempts++; queueMicrotask(() => this.onclose({ code: 1006 })); }
    close() {}
  }
  let time = 1_000;
  const channel = createLiveChannel({ url: 'ws://local', Socket: Refused, now: () => time });
  assert.equal(await channel.sync({}), null);
  assert.equal(await channel.sync({}), null);
  assert.equal(attempts, 1, 'it waits before trying again');
  time += 5_000;
  assert.equal(await channel.sync({}), null);
  assert.equal(attempts, 2);
});
