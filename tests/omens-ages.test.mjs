// Borders that move, omens, vows, ages, the larger powers, more events and the replay of the map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { advanceWorld, emit, makeWorld, viewReference, viewWorld } from '../src/world.mjs';
import { countryDetails, enableLivingWorld, playEvent } from '../src/features/living.mjs';
import { enterWorld, viewWatcher, WATCHER_ACTIONS } from '../src/features/watcher.mjs';
import { divideNation, uniteNations } from '../src/currents/nations.mjs';
import { advanceEra, characterOf } from '../src/currents/eras.mjs';
import { LIVING_EVENTS } from '../src/living-events.mjs';
import { landGeometry, landPlaces, sectorCountOf } from '../src/battle-places.mjs';
import { neighboursOf } from '../src/geography.mjs';
import { diplomacyAction } from '../src/diplomacy.mjs';
import { cast, settle } from '../src/watcher/acts.mjs';
import { POWERS, quote, regionAround, relationBetween } from '../src/watcher/powers.mjs';
import { chanceOf, handIn, paysFor, stakeOmen, tendOmens } from '../src/watcher/omens.mjs';
import { tendVow } from '../src/watcher/vows.mjs';
import { PANTHEON } from '../src/watcher/rivals.mjs';
import { domesticTime } from '../src/clock.mjs';
import { GAME_DAY, setMark } from '../src/events.mjs';
import { isRunnable } from '../src/domestic.mjs';
import { conditionAt, frameOf, NOBODY } from '../src/replay.mjs';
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
function living(year = 2026, god = {}, id = 'ages') {
  const world = makeWorld(year, start);
  Object.assign(world, { id, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  if (god) { enterWorld(world, {}, { temper: god.temper ?? 'off' }); Object.assign(world.watcher.god, { points: 99_999, influence: 9999 }, god); }
  return world;
}
const now = world => domesticTime(world, world.lastTick);
const say = world => (kind, message, details) => emit(world, kind, message, world.lastTick, details);
const run = (world, hours, step = 1) => { const end = world.lastTick + hours * HOUR; while (world.lastTick < end) advanceWorld(world, Math.min(end, world.lastTick + step * HOUR)); };
const people = world => Object.values(world.nations).reduce((sum, nation) => sum + (nation.population ?? 0), 0);
// Casts a power and makes it work, or go wrong.
function make(world, request, outcome = 'works') {
  const act = cast(world, world.watcher.god, request, world.lastTick, say(world));
  if (act.status !== 'waiting') return act;
  Object.assign(act, outcome === 'works' ? { odds: 1 } : { odds: 0, backfire: 1 });
  settle(world, world.watcher.god, act, world.lastTick, say(world));
  return act;
}

test('a country that splits leaves two whole countries, and every rule knows them', () => {
  const world = living();
  const { spain } = world.nations;
  const before = people(world);
  const sectors = sectorCountOf(world, 'spain');
  const towns = landPlaces(world, 'spain').flat().length;
  const born = divideNation(world, spain, now(world));
  assert.ok(born && born.id !== 'spain' && born.name !== 'Spain' && born.leader !== spain.leader);
  assert.ok(Math.abs(people(world) - before) < 5, 'nobody is lost or made up');
  assert.equal(sectorCountOf(world, 'spain') + sectorCountOf(world, born.id), sectors);
  assert.equal(landPlaces(world, 'spain').flat().length + landPlaces(world, born.id).flat().length, towns);
  assert.ok(neighboursOf(world, born).includes(spain) && neighboursOf(world, spain).includes(born));
  assert.ok(viewReference(world).nations[born.id].centroid);
  const seen = viewWorld(world, null).world;
  assert.ok(seen.nations.find(nation => nation.id === born.id).condition);
  assert.match(seen.landKey, /^1-/);
  assert.ok(countryDetails(world, born).prospects);
  run(world, 10);
  assert.ok(isRunnable(born) && born.life && world.trends[born.id]);
});

test('two countries become one, and everything that pointed at the second finds the first', () => {
  const world = living(2026, { temper: 'gentle' });
  const { portugal, spain, france } = world.nations;
  const total = portugal.population + spain.population;
  world.watcher.god.favourites = [{ nation: 'spain', since: 0, base: 50, best: 0 }];
  world.watcher.devotion = { spain: { you: 30 } };
  world.relations['france|spain'] = { countries: ['france', 'spain'], status: 'rival', since: 1, rivalBy: ['spain'] };
  delete world.relations['france|portugal'];
  const name = uniteNations(world, portugal, spain);
  assert.equal(portugal.name, name);
  assert.equal(portugal.population, total);
  assert.equal(spain.gone, 'portugal');
  assert.equal(isRunnable(spain), false);
  assert.equal(world.watcher.god.favourites[0].nation, 'portugal');
  assert.equal(world.watcher.devotion.portugal.you, 30);
  assert.equal(relationBetween(world, 'france', 'portugal').status, 'rival');
  assert.equal(relationBetween(world, 'france', 'spain'), undefined);
  assert.equal(sectorCountOf(world, 'portugal'), landGeometry(world, 'portugal').seeds.length);
  assert.equal(neighboursOf(world, france).includes(spain), false);
  assert.equal(viewWorld(world, null).world.nations.find(nation => nation.id === 'spain').gone, 'portugal');
  run(world, 6);
  // A union that breaks up gives the lost country back its name and its land.
  world.wars = [];
  delete portugal.occupiedBy;
  const back = divideNation(world, portugal, now(world));
  assert.equal(back.id, 'spain');
  assert.equal(back.name, 'Spain');
  assert.equal(back.gone, undefined);
  assert.equal(portugal.name, 'Portugal');
  run(world, 10);
});

test('a war can be fought over land that has changed hands', () => {
  const world = living(1960);
  const born = divideNation(world, world.nations.france, now(world));
  world.wars = [];
  delete world.nations.france.occupiedBy;
  world.nations.france.influence = 500;
  world.relations[['france', born.id].sort().join('|')] = { countries: ['france', born.id].sort(), status: 'rival', since: 0, rivalBy: ['france'] };
  try { diplomacyAction(world, world.nations.france, { type: 'declareWar', nation: born.id, target: born.id, country: born.id }, world.lastTick, say(world)); } catch (error) { assert.doesNotMatch(error.message, /undefined|null|reading/); }
  run(world, 14);
  assert.ok(viewWorld(world, null).world.wars);
});

test('a country at war, occupied or in one piece cannot be split', () => {
  const world = living();
  world.nations.france.occupiedBy = 'germany';
  assert.equal(divideNation(world, world.nations.france, now(world)), null);
  assert.match(quote(world, world.watcher.god, { power: 'divide', target: 'france' }).blocked, /occupied/);
  assert.match(quote(world, world.watcher.god, { power: 'unite', target: 'spain', other: 'japan' }).blocked, /too far apart/);
  assert.equal(uniteNations(world, world.nations.spain, world.nations.france), null);
});

test('independence and unions happen by themselves, but seldom', () => {
  const world = living(2026, null);
  world.wars = [];
  const { nigeria } = world.nations;
  run(world, 1);
  world.wars = world.wars.filter(war => ![...war.attackers, ...war.defenders].includes('nigeria'));
  delete nigeria.occupiedBy;
  nigeria.life.stability = 20;
  world.landAt = now(world) - 500 * GAME_DAY;
  assert.equal(playEvent(world, 'secession', nigeria, world.lastTick, say(world)), false, 'not without separatists');
  setMark(nigeria, 'breakaway', 100, now(world), null);
  assert.equal(playEvent(world, 'secession', nigeria, world.lastTick, say(world)), true);
  const [event] = world.events;
  assert.equal(event.level, 'epoch');
  assert.equal(event.nations.length, 2);
  setMark(nigeria, 'breakaway', 100, now(world), null);
  assert.equal(playEvent(world, 'secession', nigeria, world.lastTick, say(world)), false, 'and not twice in a year');
});

test('there are at least 150 kinds of event, all told apart and all in plain words', () => {
  const told = LIVING_EVENTS.filter(entry => entry.level !== 'murmur');
  assert.ok(told.length >= 150, String(told.length));
  assert.equal(new Set(LIVING_EVENTS.map(entry => entry.id)).size, LIVING_EVENTS.length);
  const left = new Set(LIVING_EVENTS.flatMap(entry => (entry.marks ?? []).map(([tag]) => tag)).concat(['vacant', 'newfaith', 'newborn', 'jealous', 'martyr', 'reaction', 'breakaway', 'closer']));
  for (const entry of LIVING_EVENTS) if (entry.from) assert.ok(left.has(entry.from), `${entry.id} waits for ${entry.from}, which nothing leaves`);
});

test('every event can happen without breaking the world', () => {
  const played = new Set();
  for (const year of [1880, 2026]) {
    const base = living(year, null, `every-${year}`);
    const nations = Object.values(base.nations).filter(nation => nation.life && nation.population > 4e6);
    for (const [index, entry] of LIVING_EVENTS.entries()) {
      if (played.has(entry.id)) continue;
      for (let turn = 0; turn < 14 && !played.has(entry.id); turn += 1) {
        const nation = nations[(index * 7 + turn * 11) % nations.length];
        const world = turn ? base : structuredClone(base);
        const target = world.nations[nation.id];
        if (!target.life || target.gone) continue;
        if (entry.from) setMark(target, entry.from, 50, now(world), null);
        if (playEvent(world, entry.id, target, world.lastTick, say(world))) {
          played.add(entry.id);
          const [event] = world.events;
          assert.doesNotMatch(`${event.message} ${event.why ?? ''}`, /undefined|null|NaN|\[object/, entry.id);
          assert.ok(event.message.length < 190, `${entry.id}: ${event.message}`);
        }
      }
    }
  }
  assert.ok(played.size > LIVING_EVENTS.length * .72, `${played.size} of ${LIVING_EVENTS.length}`);
});

test('every power has a sign, opens within thirty levels, and is wanted by gods who can use it', () => {
  for (const [id, power] of Object.entries(POWERS)) {
    assert.ok(ICONS[power.icon], id);
    assert.ok(power.level >= 1 && power.level <= 30, id);
  }
  for (const god of PANTHEON) for (const id of Object.keys(god.likes)) assert.ok(POWERS[id], `${god.id} likes ${id}`);
});

test('the largest powers do what they say, and go wrong as they warn', () => {
  for (const outcome of ['works', 'backfires']) {
    const world = living(2026, {}, `large-${outcome}`);
    world.wars = [];
    for (const nation of Object.values(world.nations)) delete nation.occupiedBy;
    const { peru, chile, mali, egypt, poland } = world.nations;
    const count = () => Object.values(world.nations).filter(isRunnable).length;
    const nations = count();
    const { leader } = poland;
    const split = make(world, { power: 'divide', target: 'mali' }, outcome);
    assert.equal(count() - nations, outcome === 'works' ? 1 : 0, split.note);
    assert.equal(split.status, outcome === 'works' ? 'worked' : 'backfired');
    const joined = make(world, { power: 'unite', target: 'peru', other: 'chile' }, outcome);
    assert.equal(chile.gone, outcome === 'works' ? 'peru' : undefined, joined.note);
    make(world, { power: 'topple', target: 'poland' }, outcome);
    assert.equal(poland.leader === leader, outcome !== 'works');
    make(world, { power: 'hatred', target: 'egypt' }, outcome);
    const feuds = () => { const region = regionAround(world, egypt).map(nation => nation.id); return Object.values(world.relations).filter(entry => entry.status === 'rival' && entry.countries.every(id => region.includes(id))).length; };
    if (outcome === 'works') {
      assert.ok(feuds() > 2);
      make(world, { power: 'peace', target: 'egypt' });
      assert.equal(feuds(), 0);
    }
    for (const option of ['great-quake', 'great-storm', 'eruption']) assert.match(make(world, { power: 'cataclysm', target: 'japan', option }, outcome).status, outcome === 'works' ? /worked/ : /backfired/);
    make(world, { power: 'muse', target: 'ghana' }, outcome);
    assert.ok(mali.life && peru.life);
    run(world, 5);
  }
});

test('a shielded leader is hard to topple, and Divine Sight names the gods', () => {
  const world = living(2026, { temper: 'fierce' });
  const { ghana } = world.nations;
  const rival = world.watcher.rivals[0];
  make(world, { power: 'shield', target: 'ghana' });
  assert.ok(ghana.shield.until > now(world));
  Object.assign(rival, { points: 99_999, influence: 9999 });
  const plain = quote(world, rival, { power: 'topple', target: 'togo' });
  assert.ok(quote(world, rival, { power: 'topple', target: 'ghana' }).chance < plain.chance);
  assert.match(quote(world, world.watcher.god, { power: 'shield', target: 'ghana' }).blocked, /already shielded/);
  assert.match(make(world, { power: 'sight', target: 'ghana' }).note, /No other god/);
  const act = cast(world, rival, { power: 'bless', target: 'ghana' }, world.lastTick, say(world));
  act.odds = 1;
  settle(world, rival, act, world.lastTick, say(world));
  const seen = make(world, { power: 'sight', target: 'ghana' });
  assert.match(seen.note.toLowerCase(), new RegExp(`${rival.id} blessed its fields`));
  const alone = living();
  assert.match(quote(alone, alone.watcher.god, { power: 'sight', target: 'ghana' }).blocked, /no other gods/);
});

test('an omen is staked, judged and paid, and a hand in it calls it off', () => {
  const world = living();
  const { watcher } = world;
  tendOmens(world, 1, world.lastTick);
  assert.ok(watcher.signs.length >= 2, String(watcher.signs.length));
  assert.equal(new Set(watcher.signs.map(sign => sign.kind)).size, watcher.signs.length, 'no two of a kind');
  for (const sign of viewWatcher(world).signs) assert.ok(sign.pays >= 1.2 && sign.pays <= 4 && sign.chance >= 10 && sign.chance <= 85);
  const sign = { id: 'sign-x', kind: 'richer', nation: 'ghana', up: true, text: 'Ghana is richer.', until: Infinity };
  Object.assign(world.nations.ghana.life, { prosperity: 50, base: 50 });
  watcher.signs = [sign, { ...sign, id: 'sign-y', nation: 'togo' }];
  const { influence } = watcher.god;
  assert.throws(() => stakeOmen(world, 'sign-x', 500, world.lastTick), /Stake between/);
  assert.throws(() => stakeOmen(world, 'sign-z', 5, world.lastTick), /faded/);
  stakeOmen(world, 'sign-x', 20, world.lastTick);
  assert.equal(watcher.god.influence, influence - 20);
  const [omen] = watcher.omens;
  omen.from -= 101 * GAME_DAY;
  world.nations.ghana.life.prosperity = 60;
  tendOmens(world, 2, world.lastTick);
  assert.equal(omen.status, 'true');
  assert.equal(watcher.god.influence, influence - 20 + Math.round(20 * omen.pays));
  // One the player pushes along is called off.
  Object.assign(world.nations.togo.life, { prosperity: 50, base: 50 });
  watcher.signs = [{ ...sign, id: 'sign-y', nation: 'togo' }];
  stakeOmen(world, 'sign-y', 10, world.lastTick);
  make(world, { power: 'bless', target: 'togo' });
  assert.equal(handIn(world, watcher.omens[0], watcher.omens[0].at), true);
  const held = watcher.god.influence;
  tendOmens(world, 4, world.lastTick);
  assert.equal(watcher.omens[0].status, 'void');
  assert.equal(watcher.god.influence, held + 10);
  assert.throws(() => { watcher.signs = [{ ...sign, id: 'sign-w', nation: 'togo' }]; stakeOmen(world, 'sign-w', 5, world.lastTick); }, /hand in this/);
  assert.equal(paysFor(.5), 2.1);
  assert.equal(paysFor(.1), 4);
  assert.equal(chanceOf(world, { kind: 'war', war: 'none' }, now(world)), null);
});

test('a vow is offered, taken, kept and rewarded', () => {
  const world = living(2026, { points: 0, influence: 50 });
  const { watcher } = world;
  tendVow(world, 1, world.lastTick, say(world));
  assert.ok(watcher.vows.length >= 1 && watcher.vows.length <= 3);
  watcher.vows = [{ id: 'vow-1', kind: 'raise', nation: 'mali', start: 20, goal: 40, pays: 40, years: 3, text: 'Lift Mali out of poverty', expires: Infinity }];
  WATCHER_ACTIONS.vow(world, { id: 'vow-1' }, world.lastTick);
  assert.throws(() => WATCHER_ACTIONS.vow(world, { id: 'vow-1' }, world.lastTick), /one vow/);
  world.nations.mali.life.prosperity = 30;
  tendVow(world, 2, world.lastTick, say(world));
  assert.equal(viewWatcher(world).vow.share, .5);
  world.nations.mali.life.prosperity = 41;
  const { influence, points } = watcher.god;
  tendVow(world, 3, world.lastTick, say(world));
  assert.equal(watcher.vow, null);
  assert.equal(watcher.god.influence, influence + 40);
  assert.ok(watcher.god.points > points);
  assert.equal(world.events[0].type, 'vow-kept');
  watcher.vow = { ...watcher.vows?.[0], id: 'v', kind: 'raise', nation: 'mali', start: 41, goal: 60, pays: 40, years: 3, text: 'x', until: Infinity };
  WATCHER_ACTIONS.vow(world, {}, world.lastTick);
  assert.equal(watcher.vow, null);
});

test('an age is named for what fills it, ends with a reckoning, and gives way to the next', () => {
  const world = living(2026, { temper: 'gentle', points: 100, influence: 10 });
  assert.equal(characterOf({ tally: { fire: 100, faith: 60 }, start: { nations: 156 } }, 365)[0], 'faith');
  assert.equal(characterOf({ tally: { fire: 5 }, start: { nations: 156 } }, 365)[0], 'calm');
  world.era.tally = { fire: 60, rainbow: 90 };
  const t = now(world);
  advanceEra(world, t + 250 * GAME_DAY, world.lastTick, say(world));
  assert.equal(world.era.theme, 'rainbow');
  assert.equal(world.events[0].level, 'epoch');
  assert.ok(world.events[0].message.includes(world.era.name));
  world.watcher.god.points += 500;
  const { name } = world.era;
  let paid = null;
  advanceEra(world, t + 2000 * GAME_DAY, world.lastTick, say(world), age => { paid = age; });
  assert.equal(paid.name, name);
  assert.equal(paid.winner, 'you');
  assert.equal(paid.points, 600);
  assert.equal(world.era.number, 2);
  assert.equal(world.era.name, null);
  assert.equal(viewWorld(world, null).world.ages[0].name, name);
});

test('a frame of the map can be read back', () => {
  const world = living();
  const frame = frameOf(world);
  const ids = Object.keys(world.nations);
  assert.equal(frame.state.length, ids.length);
  const seen = viewWorld(world, null).world;
  for (const nation of seen.nations) assert.equal(conditionAt(frame.state[ids.indexOf(nation.id)]) ?? undefined, nation.condition);
  assert.ok(conditionAt(NOBODY) === null);
});

test('the Worker keeps a history of the map and lets a player stake, vow and look back', async t => {
  const { WorldRoom } = await import('../src/worker.mjs');
  let clock = Date.UTC(2026, 11, 22, 12);
  t.mock.method(Date, 'now', () => clock);
  const db = new DatabaseSync(':memory:');
  const storage = { alarm: null, sql: { exec: (query, ...values) => { const rows = db.prepare(query).all(...values); return { toArray: () => rows }; } }, transactionSync: change => change(), getAlarm: async () => storage.alarm, setAlarm: async at => { storage.alarm = at; } };
  const object = new WorldRoom({ storage, setWebSocketAutoResponse() {}, getWebSockets: () => [], waitUntil() {} }, { DEVELOPMENT: '1' });
  const call = async action => (await object.fetch(new Request('https://room.internal/state', { method: 'POST', headers: { 'X-Room-Role': 'private' }, body: JSON.stringify({ user: { id: 'p1', name: 'One', email: 'one@example.test' }, action, present: true, dev: true }) }))).json();
  let state = await call({ type: 'newWorld', year: 2026, name: 'Owl', sigil: 'wave', rivals: 'gentle' });
  const worldId = state.world.id;
  for (let hour = 0; hour < 8; hour += 1) { clock += HOUR; state = await call(null); }
  const replay = await (await object.fetch(new Request('https://room.internal/replay'))).json();
  assert.equal(replay.worldId, worldId);
  assert.ok(replay.frames.length >= 5, String(replay.frames.length));
  assert.equal(replay.frames[0].state.length, replay.nations.length);
  const [sign] = state.world.watcher.signs;
  assert.ok(sign);
  state = await call({ type: 'omen', id: sign.id, stake: 5, worldId });
  assert.equal(state.world.watcher.omens[0].text, sign.text);
  assert.ok(state.world.watcher.vows.length);
  state = await call({ type: 'vow', id: state.world.watcher.vows[0].id, worldId });
  assert.ok(state.world.watcher.vow);
  // A new world starts its history afresh.
  await call({ type: 'newWorld', year: 1914, name: 'Owl', rivals: 'off', confirm: true });
  assert.equal((await (await object.fetch(new Request('https://room.internal/replay'))).json()).frames.length, 1);
});

test('the page has a place for the globe, the replay and the sound', async () => {
  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const id of ['moment', 'replay', 'sound']) assert.match(page, new RegExp(`id="${id}"`));
});
