// Historical timelines, the pull of history, saved worlds, temples, and where Influence comes from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { advanceWorld, emit, makeWorld, viewWorld } from '../src/world.mjs';
import { enableLivingWorld } from '../src/features/living.mjs';
import { enterWorld, viewWatcher, WATCHER_ACTIONS } from '../src/features/watcher.mjs';
import { beginTimeline, dateOf, driftOf, pullOf, pressureById, toolsFor, viewTimeline } from '../src/timelines/engine.mjs';
import { TIMELINES } from '../src/timelines/index.mjs';
import { cast, settle } from '../src/watcher/acts.mjs';
import { quote } from '../src/watcher/powers.mjs';
import { attackerOdds } from '../src/watcher/pushes.mjs';
import { influencePerDay, templesAt } from '../src/watcher/levels.mjs';
import { landGeometry, landPlaces, partNames } from '../src/battle-places.mjs';
import { domesticTime } from '../src/clock.mjs';
import { ICONS } from '../src/ui/icons.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'cloudflare:workers') return next(specifier, context);
    return { url: `data:text/javascript,${encodeURIComponent('export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }')}`, shortCircuit: true };
  },
});
globalThis.WebSocketRequestResponsePair ??= class {};

const start = Date.UTC(2026, 11, 22);
const HOUR = 3_600_000;
function enter(id, { goal = 'record', temper = 'off', seed = 'test', god = {} } = {}) {
  const world = makeWorld(Number(id), start, 2026, { timeline: true });
  Object.assign(world, { id: `line-${id}-${seed}`, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  beginTimeline(world, id, goal, start, say(world));
  enterWorld(world, god, { temper });
  return world;
}
const say = world => (kind, message, details) => emit(world, kind, message, world.lastTick, details);
const until = (world, date) => { while (Date.UTC(world.startYear, 0, 1) + (world.lastTick - start) * 192 < Date.parse(date)) advanceWorld(world, world.lastTick + HOUR * 2); };

test('every timeline is in order, sourced, and written in whole sentences', () => {
  for (const [id, line] of Object.entries(TIMELINES)) {
    assert.ok(line.pressures.length >= 25, `${id} has ${line.pressures.length}`);
    assert.ok(line.goals.none && line.goals.record, id);
    const seen = new Set();
    let last = Date.UTC(line.year, 0, 1);
    for (const item of line.pressures) {
      assert.ok(!seen.has(item.id), item.id);
      for (const need of item.needs ?? []) assert.ok(seen.has(need), `${item.id} needs ${need}, which does not come first`);
      seen.add(item.id);
      assert.ok(dateOf(item) >= last && dateOf(item) <= Date.parse(`${line.ends}T12:00Z`), item.id);
      last = dateOf(item);
      assert.ok(item.weight >= 1 && item.weight <= 5 && item.source && item.title && item.who?.length, item.id);
      for (const text of [item.text, item.why, item.lapse]) if (typeof text === 'string') assert.match(text, /^[\p{Lu}“].*[.!]$/u, `${item.id}: ${text}`);
      assert.doesNotMatch(item.title, /\.$/);
      if (item.weight >= 4) assert.ok(item.lapse || item.needs, `${item.id} says nothing when it does not happen`);
    }
  }
});

test('the empires of a timeline are made of the countries that followed them, and ordinary worlds are not', () => {
  const world = enter('1991');
  assert.equal(partNames(world, 'ussr').length, 15);
  assert.ok(landPlaces(world, 'ussr').flat().some(([name]) => name === 'Tashkent'));
  const plain = makeWorld(1991, start, 2026);
  assert.equal(landGeometry(plain, 'ussr').seeds.length, 4, 'a world begun before keeps its four sectors');
  assert.equal(plain.map.file, 'world-1991.geojson');
});

test('left alone, 1914 becomes the Great War, and four empires become many countries', () => {
  const world = enter('1914');
  until(world, '1914-09-01');
  assert.equal(world.timeline.done['war-france'].went, true);
  const west = world.wars.find(war => war.id === world.timeline.wars.west);
  assert.ok(west.defenders.includes('united-kingdom-of-great-britain-and-ireland'));
  until(world, '1915-06-01');
  assert.equal(west.status, 'active', 'and it does not end after eighty days');
  until(world, '1919-07-02');
  assert.equal(world.timeline.running, false);
  assert.ok(driftOf(world) < .25, `drifted ${driftOf(world)}`);
  const names = Object.values(world.nations).filter(nation => nation.life).map(nation => nation.name);
  for (const name of ['Czechoslovakia', 'Hungary', 'Poland', 'Soviet Russia']) assert.ok(names.includes(name), name);
  assert.equal(world.nations['russian-empire'].leader, 'Vladimir Lenin');
  assert.ok(!world.wars.some(war => war.history && war.status !== 'ended'));
  const { summary } = viewTimeline(world, at => at);
  assert.ok(summary.kept > 30 && summary.score > 50);
  advanceWorld(world, world.lastTick + 20 * HOUR);
  assert.ok(viewWorld(world, null).world, 'and the world goes on');
});

test('a god can stop the Great War, and each way of doing so counts', () => {
  const world = enter('1914', { goal: 'peace', seed: 'stop' });
  const shot = pressureById(world, 'sarajevo');
  const war = pressureById(world, 'war-serbia');
  assert.ok(pullOf(world, shot).pull > .98);
  const { god } = world.watcher;
  god.influence = 5000;
  const terms = quote(world, god, { power: 'fate', fate: 'sarajevo', option: 'against' });
  assert.ok(terms.cost > 20 && terms.shift.after < terms.shift.before);
  const act = cast(world, god, { power: 'fate', fate: 'sarajevo', option: 'against' }, start, say(world));
  assert.equal(act.status, 'working');
  assert.ok(pullOf(world, shot).pull < .7);
  const h = toolsFor(world, start, () => null);
  const before = pullOf(world, war).pull;
  h.relate('austria', 'serbia', 'allied');
  assert.ok(pullOf(world, war).pull < before - .4, 'friends do not go to war');
  world.nations['austro-hungarian-empire'].leader = 'Somebody Else';
  assert.match(pullOf(world, war).reasons.join(), /no longer leads/);
  world.timeline.bends.sarajevo = -1.2;
  until(world, '1914-12-30');
  assert.equal(world.timeline.done.sarajevo.went, false);
  assert.equal(world.timeline.done['war-france'].went, false, 'nothing follows from what did not happen');
  assert.equal(act.status, 'worked');
  assert.ok(viewTimeline(world, at => at).goal.share > 90);
  assert.match(world.events.find(event => event.type === 'history-sarajevo')?.why ?? 'In our history', /In our history/);
});

test('a pact that history made does not stop the war that history made', () => {
  const world = enter('1938');
  const attack = pressureById(world, 'war-barbarossa');
  world.timeline.done['war-poland'] = { went: true };
  pressureById(world, 'pact').run(toolsFor(world, start, () => null));
  assert.equal(pullOf(world, attack).pull, 1);
  toolsFor(world, start, () => null).relate('germany', 'ussr', 'allied');
  assert.ok(pullOf(world, attack).pull < .6, 'but a friendship does');
});

test('no god can hasten an atrocity, and preventing one is a goal', () => {
  for (const [id, line] of Object.entries(TIMELINES)) {
    const grave = line.pressures.filter(item => item.grave);
    assert.ok(grave.length, id);
    const world = enter(id);
    world.watcher.god.influence = 5000;
    for (const item of grave) {
      assert.match(quote(world, world.watcher.god, { power: 'fate', fate: item.id, option: 'with' }).blocked, /No god may hasten/);
      assert.ok(!quote(world, world.watcher.god, { power: 'fate', fate: item.id, option: 'against' }).blocked, item.id);
    }
  }
  const world = enter('1991', { goal: 'mercy' });
  world.timeline.done['rwanda-genocide'] = { went: false };
  assert.equal(viewTimeline(world, at => at).goal.share, 100);
});

test('the odds of a war of record follow its front and what is done to it', () => {
  const war = { progress: .1, defenseProgress: 0, battleDays: 100, history: { days: 1000, side: 'defenders', reach: .8 }, fates: [] };
  const plain = attackerOdds(war);
  assert.ok(plain < .2, String(plain));
  assert.ok(attackerOdds(war, 1, .2) > plain);
});

test('the people who govern in a timeline are the ones who did', () => {
  const world = enter('1991');
  for (const [id, name] of [['ussr', 'Mikhail Gorbachev'], ['united-states', 'George H. W. Bush'], ['south-africa', 'F. W. de Klerk'], ['iraq', 'Saddam Hussein']]) assert.equal(world.nations[id].leader, name);
  assert.equal(enter('1938').nations.germany.leader, 'Adolf Hitler');
  // Nobody still alive is called corrupt or paranoid.
  for (const nation of Object.values(world.nations)) if (nation.life?.spared) assert.ok(!nation.life.traits.some(trait => ['corrupt', 'paranoid'].includes(trait)), nation.leader);
});

test('Influence grows with levels, believers and temples', () => {
  assert.ok(influencePerDay(1) >= .4 && influencePerDay(30) > influencePerDay(1) * 5);
  const world = makeWorld(2026, start);
  Object.assign(world, { id: 'temples', speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  enterWorld(world, { points: 300 }, { temper: 'off' });
  const { god } = world.watcher;
  god.influence = 95;
  const raise = nation => WATCHER_ACTIONS.temple(world, { nation }, start, say(world));
  assert.throws(() => raise('ghana'), /devoted to you/);
  world.watcher.devotion = { ghana: { you: 60 }, togo: { you: 60 }, benin: { you: 60 } };
  const before = viewWatcher(world).perDay;
  raise('ghana');
  assert.equal(god.influence, 55);
  const seen = viewWatcher(world);
  assert.ok(seen.perDay > before + .15);
  assert.ok(seen.sources.temples > .15 && seen.sources.believers > 0);
  assert.throws(() => raise('ghana'), /already/);
  assert.throws(() => raise('togo'), /need 60/);
  assert.equal(templesAt(1), 1);
  world.watcher.devotion.ghana.you = 5;
  advanceWorld(world, start + HOUR);
  assert.equal(god.temples.length, 0, 'and falls when nobody comes');
  assert.ok(domesticTime(world, world.lastTick) && ICONS.temple);
});

test('a player keeps three worlds, and only the one they are in moves', async t => {
  const { WorldRoom } = await import('../src/worker.mjs');
  let clock = Date.UTC(2026, 11, 22, 12);
  t.mock.method(Date, 'now', () => clock);
  const db = new DatabaseSync(':memory:');
  const storage = { alarm: null, sql: { exec: (query, ...values) => { const rows = db.prepare(query).all(...values); return { toArray: () => rows }; } }, transactionSync: change => change(), getAlarm: async () => storage.alarm, setAlarm: async at => { storage.alarm = at; } };
  const ctx = { storage, setWebSocketAutoResponse() {}, getWebSockets: () => [], waitUntil() {} };
  let object = new WorldRoom(ctx, { DEVELOPMENT: '1' });
  const call = async action => { const response = await object.fetch(new Request('https://room.internal/state', { method: 'POST', headers: { 'X-Room-Role': 'private' }, body: JSON.stringify({ user: { id: 'p1', name: 'One', email: 'one@example.test' }, action, present: true, dev: true }) })); return { status: response.status, ...await response.json() }; };
  const history = async () => (await (await object.fetch(new Request('https://room.internal/chronicle?level=story&limit=100'))).json()).events;
  let state = await call({ type: 'newWorld', year: 2026, name: 'Owl', sigil: 'wave', rivals: 'gentle' });
  const home = state.world.id;
  assert.equal(state.worlds.length, 1);
  state = await call({ type: 'favour', nation: 'mali', worldId: home });
  const before = new Set((await history()).map(event => event.message));
  const told = before.size;
  const homeDate = state.worlds[0].date;

  state = await call({ type: 'newWorld', timeline: '1962', goal: 'brink', name: 'Owl', rivals: 'off', keep: true });
  assert.equal(state.status, 200, state.error);
  assert.equal(state.world.timeline.name, 'On the Brink');
  assert.equal(state.world.startYear, 1962);
  assert.deepEqual(state.worlds.map(world => world.current), [true, false]);
  assert.ok((await history()).every(event => !before.has(event.message)), 'histories are kept apart');
  assert.equal((await call({ type: 'newWorld', timeline: '1066', keep: true })).status, 400);
  clock += 30 * HOUR;
  state = await call(null);
  assert.ok(state.world.watcher.influence > 120);
  // What a god learns goes with them.
  object.world.watcher.god.points = 900;
  object.save(object.world);
  // Survives a restart while another world is put away.
  object = new WorldRoom(ctx, { DEVELOPMENT: '1' });
  const other = state.worlds.find(world => !world.current).slot;
  state = await call({ type: 'switchWorld', slot: other });
  assert.equal(state.status, 200, state.error);
  assert.equal(state.world.id, home);
  assert.deepEqual(state.world.watcher.favourites.map(item => item.nation), ['mali']);
  assert.ok(state.world.watcher.level > 1, 'levels follow the god');
  assert.ok(state.worlds[0].date - homeDate < 30 * 86_400_000, 'time stood still at home');
  assert.ok((await history()).filter(event => before.has(event.message)).length >= Math.min(told, 90) * .9, 'and home remembers its own');
  clock += HOUR;
  assert.ok((await call(null)).worlds[0].date > homeDate, 'and runs again');

  state = await call({ type: 'newWorld', timeline: '1914', goal: 'none', rivals: 'off', keep: true });
  assert.equal(state.worlds.length, 3);
  assert.equal((await call({ type: 'newWorld', year: 2026, keep: true })).status, 409, 'three is the most');
  const gone = state.worlds.find(world => world.year === 1962).slot;
  assert.equal((await call({ type: 'forgetWorld', slot: gone })).status, 409);
  state = await call({ type: 'forgetWorld', slot: gone, confirm: true });
  assert.deepEqual(state.worlds.map(world => world.year).sort(), [1914, 2026]);
  assert.equal((await call({ type: 'switchWorld', slot: gone })).status, 404);
  assert.equal(state.world.startYear, 1914);
});
