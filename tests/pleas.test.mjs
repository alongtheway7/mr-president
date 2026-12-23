// Gods who ask for help, and ages the player names.
import assert from 'node:assert/strict';
import test from 'node:test';
import { domesticTime } from '../src/clock.mjs';
import { advanceEra } from '../src/currents/eras.mjs';
import { GAME_DAY } from '../src/events.mjs';
import { enableLivingWorld } from '../src/features/living.mjs';
import { enterWorld, WATCHER_ACTIONS, viewWatcher } from '../src/features/watcher.mjs';
import { tendPlea } from '../src/watcher/pleas.mjs';
import { advanceWorld, emit, makeWorld, viewWorld } from '../src/world.mjs';

const start = Date.UTC(2026, 11, 22);
const HOUR = 3_600_000;
const say = (world, at = world.lastTick) => (kind, message, details) => emit(world, kind, message, at, details);
function living(id, temper = 'gentle') {
  const world = Object.assign(makeWorld(2026, start), { id, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  enterWorld(world, { points: 2000 }, { temper });
  world.watcher.god.influence = 200;
  return world;
}
// A world in which a god's favourite, and nothing else, is in need.
function asking(id) {
  const world = living(id);
  const [rival] = world.watcher.rivals;
  const nation = world.nations[rival.favourites[0].nation];
  world.wars = [];
  for (const [key, entry] of Object.entries(world.relations)) if (entry.countries.includes(nation.id) && entry.status === 'rival') delete world.relations[key];
  Object.assign(nation, { nextElectionAt: null, marks: [] });
  Object.assign(nation.life, { prosperity: 20, stability: 70 });
  tendPlea(world, rival, () => 0, start);
  return { world, rival, nation, plea: world.watcher.plea };
}

test('a god whose favourite suffers asks, and remembers who helped', () => {
  const { world, rival, nation, plea } = asking('plea');
  assert.deepEqual([plea.from, plea.power, plea.target], [rival.id, 'bless', nation.id]);
  assert.equal(viewWatcher(world).plea.text, plea.text);
  const { influence } = world.watcher.god;
  WATCHER_ACTIONS.cast(world, { power: 'soothe', target: nation.id }, start, say(world));
  assert.ok(world.watcher.plea, 'something else is not what was asked');
  WATCHER_ACTIONS.cast(world, { power: 'bless', target: nation.id }, start, say(world));
  assert.equal(world.watcher.plea, null);
  const spent = world.watcher.acts.slice(0, 2).reduce((sum, act) => sum + act.cost, 0);
  assert.equal(Math.round(world.watcher.god.influence), Math.round(influence - spent + plea.pays));
  assert.ok(plea.pays > world.watcher.acts[0].cost, 'helping never costs you');
  assert.ok(rival.mood >= 35 && viewWatcher(world).rivals[0].mood === 'warm');
  tendPlea(world, rival, () => 0, start);
  assert.equal(world.watcher.plea, null, 'nobody asks again at once');
});

test('refusing or ignoring a god is remembered too, and a plea that no longer makes sense is dropped', () => {
  const refused = asking('refused');
  WATCHER_ACTIONS.refuse(refused.world, {}, start);
  assert.equal(refused.rival.mood, -10);
  assert.throws(() => WATCHER_ACTIONS.refuse(refused.world, {}, start), /Nobody is asking/);
  const ignored = asking('ignored');
  ignored.world.watcher.plea.until = 0;
  tendPlea(ignored.world, ignored.rival, () => 0, start);
  assert.deepEqual([ignored.world.watcher.plea, ignored.rival.mood], [null, -5]);
  const gone = asking('gone');
  gone.nation.life = undefined;
  tendPlea(gone.world, gone.rival, () => 0, start);
  assert.deepEqual([gone.world.watcher.plea, gone.rival.mood], [null, 0]);
});

test('pleas come by themselves, now and then, and only for what you can do', () => {
  const world = living('often', 'fierce');
  let asked = 0;
  let last = null;
  for (let at = start + HOUR; at <= start + 72 * HOUR; at += HOUR) {
    advanceWorld(world, at);
    const { plea } = world.watcher;
    if (plea && plea.text !== last) asked += 1;
    last = plea?.text ?? last;
  }
  assert.ok(asked >= 1 && asked <= 9, `asked ${asked} times in three days`);
});

test('a player names an age once, and it is remembered by that name', () => {
  const world = living('named');
  assert.throws(() => WATCHER_ACTIONS.nameAge(world, { name: 'the Age of Owls' }, start, say(world)), /too soon/);
  world.era.since -= 100 * GAME_DAY;
  const { era } = viewWorld(world).world;
  assert.ok(era.nameable && era.ideas.length >= 2);
  for (const name of ['', 'x'.repeat(41), '<b>Me</b>']) assert.throws(() => WATCHER_ACTIONS.nameAge(world, { name }, start, say(world)), /up to 40/);
  WATCHER_ACTIONS.nameAge(world, { name: 'The  Age of Owls' }, start, say(world));
  assert.equal(world.era.name, 'the Age of Owls');
  assert.match(world.events[0].message, /the Age of Owls/);
  assert.equal(viewWorld(world).world.era.yours, true);
  assert.throws(() => WATCHER_ACTIONS.nameAge(world, { name: 'Again' }, start, say(world)), /have named/);
  advanceEra(world, domesticTime(world, start) + 2000 * GAME_DAY, start, say(world));
  assert.equal(world.ages[0].name, 'the Age of Owls');
  assert.match(world.events[0].message, /So ended the Age of Owls/);
  assert.equal(world.era.name, null);
});
