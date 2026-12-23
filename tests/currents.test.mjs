import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, emit, makeWorld, viewWorld } from '../src/world.mjs';
import { countryDetails, enableLivingWorld } from '../src/features/living.mjs';
import { enterWorld, viewWatcher, WATCHER_ACTIONS } from '../src/features/watcher.mjs';
import { beginWave, countFaiths, FAITHS, majorityOf, STATE_NAMES, topFaith } from '../src/currents/faith.mjs';
import { beginPlague, illIn, PLAGUES_MOST, plaguesNow } from '../src/currents/health.mjs';
import { beginPride } from '../src/currents/pride.mjs';
import { beginMovement, FREE, SYSTEMS } from '../src/currents/systems.mjs';
import { adoptGovernment, civicModifiers } from '../src/domestic.mjs';
import { cast, settle } from '../src/watcher/acts.mjs';
import { quote } from '../src/watcher/powers.mjs';
import { domesticTime } from '../src/clock.mjs';
import { markOf, setMark } from '../src/events.mjs';
import { conditionOf } from '../src/pulse.mjs';
import { viewStories } from '../src/stories.mjs';
import { legends } from '../src/ui/store.mjs';

const start = Date.UTC(2026, 11, 22);
const HOUR = 3_600_000;
function living(year = 2026, god = null) {
  const world = makeWorld(year, start);
  Object.assign(world, { id: 'currents', speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  if (god) { enterWorld(world, {}, { temper: god.temper ?? 'off' }); Object.assign(world.watcher.god, god); }
  return world;
}
const say = world => (kind, message, details) => emit(world, kind, message, world.lastTick, details);
const sum = shares => Object.values(shares).reduce((total, value) => total + value, 0);
const run = (world, hours, step = 1) => { const end = world.lastTick + hours * HOUR; while (world.lastTick < end) advanceWorld(world, Math.min(end, world.lastTick + step * HOUR)); };

test('every country starts with believable faiths, from records where there are any', () => {
  const now = living(2026);
  const { shares } = now.nations.egypt.life.faith;
  assert.ok(Math.abs(shares.islam - 95.2) < .5);
  assert.equal(now.nations.egypt.life.faith.estimated, undefined);
  const old = living(1914);
  for (const world of [now, old]) for (const nation of Object.values(world.nations)) {
    if (!nation.life) continue;
    assert.ok(Math.abs(sum(nation.life.faith.shares) - 100) < 1, nation.id);
    assert.ok(Object.keys(nation.life.faith.shares).every(id => FAITHS[id]), nation.id);
  }
  assert.equal(old.nations.france.life.faith.top, 'christianity');
  assert.equal(old.nations.egypt.life.faith.top, 'islam');
  assert.equal(old.nations.egypt.life.faith.estimated, true, 'and says so when it is a guess');
  assert.ok((old.nations.france.life.faith.shares.none ?? 0) < 10, 'few people had left religion by then');
});

test('a wave converts a country, crosses borders and leaves the rest of the world its variety', () => {
  const world = living();
  const { france } = world.nations;
  assert.equal(beginWave(world, france, 'newfaith', 4.5, { id: 1 }), true);
  assert.equal(beginWave(world, france, 'islam', 2, null), false, 'a weaker wave does not displace a stronger one');
  assert.ok(world.newFaith.name);
  run(world, 40);
  assert.ok(france.life.faith.shares.newfaith > 25, `${france.life.faith.shares.newfaith}%`);
  const touched = Object.values(world.nations).filter(nation => (nation.life?.faith.shares.newfaith ?? 0) > 1);
  assert.ok(touched.length > 1 && touched.length < 70);
  const tops = new Set(Object.values(world.nations).filter(nation => nation.life).map(nation => nation.life.faith.top));
  assert.ok(tops.size >= 4, [...tops].join());
  assert.ok(Math.abs(sum(france.life.faith.shares) - 100) < 1);
});

test('the more a faith has won, the harder it is to win more', () => {
  const world = living();
  run(world, 1);
  const before = countFaiths(world)('newfaith');
  assert.equal(before, 1);
  const nations = Object.values(world.nations).filter(nation => nation.life);
  for (const nation of nations.slice(0, Math.round(nations.length * .12))) nation.life.faith.top = 'newfaith';
  const later = countFaiths(world)('newfaith');
  assert.ok(later < .5 && later >= .08, String(later));
  assert.equal(countFaiths(world)('christianity'), 1, 'a faith that was always large is not held back for it');
});

test('the law follows what people believe now, not what they believed at the start', () => {
  const world = living();
  const { egypt } = world.nations;
  egypt.religionPolicy = 'Islam';
  assert.equal(majorityOf(egypt), 'islam');
  const settled = civicModifiers(egypt).unrestFactor;
  egypt.life.faith.shares = { buddhism: 90, islam: 10 };
  assert.equal(STATE_NAMES[majorityOf(egypt)], 'Buddhism');
  assert.ok(civicModifiers(egypt).unrestFactor > settled);
  assert.deepEqual(topFaith({ a: 1, b: 5 }), ['b', 5]);
});

test('plagues spread, kill, are treated and always end', () => {
  for (const id of ['one', 'two']) {
    const world = living();
    world.id = id;
    const people = Object.values(world.nations).reduce((total, nation) => total + (nation.population || 0), 0);
    const plague = beginPlague(world, world.nations.india, domesticTime(world, start), { event: { id: 1 } });
    run(world, 10);
    assert.ok(illIn(world.nations.india) > 0);
    assert.ok(viewWorld(world, null).world.nations.find(nation => nation.id === 'india').ill >= 1);
    run(world, 85);
    assert.equal(plague.over, true, `${plague.name} after ${plague.reached} countries`);
    assert.ok(plague.dead > 0 && plague.dead < people * .03, `${plague.dead} dead`);
    assert.ok(Object.values(world.nations).every(nation => !nation.life?.sick?.[plague.id]));
  }
});

test('there is a limit to how sick the world can be, and a cure for each country', () => {
  const world = living(2026, { points: 99_999, influence: 9999 });
  const now = domesticTime(world, start);
  const places = Object.values(world.nations).filter(nation => nation.population > 5e6);
  for (let index = 0; index < 6; index += 1) beginPlague(world, places[index], now);
  assert.equal(plaguesNow(world).length, PLAGUES_MOST);
  assert.match(quote(world, world.watcher.god, { power: 'plague', target: places[9].id }).blocked, /sick enough/);
  const [first] = places;
  first.life.sick[Object.keys(first.life.sick)[0]].now = .3;
  const plague = plaguesNow(world).find(item => first.life.sick[item.id]);
  const act = cast(world, world.watcher.god, { power: 'cure', target: first.id }, start, say(world));
  act.odds = 1;
  settle(world, world.watcher.god, act, start, say(world));
  assert.ok(illIn(first) < .06);
  assert.ok(plague.cure >= .3, 'a cure in one place helps everywhere');
  const story = viewStories(world).find(item => item.id === `plague:${plague.id}`);
  assert.ok(!story || /undefined|NaN/.test(JSON.stringify(story)) === false);
});

test('an awakening ends in parades, weddings and a crown', () => {
  const world = living();
  const { spain } = world.nations;
  Object.assign(spain.life, { traits: ['reformer', 'beloved'], stability: 70, prosperity: 60 });
  spain.life.pride.level = 45;
  beginPride(world, spain, 7, { id: 1 });
  const seen = new Map();
  for (let hour = 0; hour < 40; hour += 1) { run(world, 1); for (const event of world.events) seen.set(event.id, event); }
  assert.ok(spain.life.pride.level > 80, String(spain.life.pride.level));
  const told = [...seen.values()].map(event => event.message).join(' ');
  assert.match(told, /opens marriage to everyone/);
  assert.equal(world.gayest?.nation !== undefined, /Gayest Nation on Earth/.test(told));
  assert.equal(conditionOf({ id: 'x', life: { stability: 60, prosperity: 60, pride: { level: 95 } } }, new Set(), 0), 'proud');
});

test('movements win peacefully, win by force or fail, and every system can be adopted', () => {
  const world = living();
  const { france } = world.nations;
  for (const id of Object.keys(SYSTEMS)) {
    adoptGovernment(france, id, world, domesticTime(world, start));
    assert.equal(france.government, id);
    assert.equal(france.democratic, FREE.has(id));
    assert.equal(Boolean(france.nextElectionAt), FREE.has(id), id);
    assert.ok(france.leaderTitle && france.legislature && france.court);
  }
  const outcome = (strength, stability, traits) => {
    const made = living();
    made.id = `move-${strength}-${stability}`;
    const nation = made.nations.chile;
    Object.assign(nation.life, { stability, traits });
    const { leader } = nation;
    beginMovement(made, nation, 'Federal republic', strength, { id: 1 }, domesticTime(made, start));
    for (let hour = 0; hour < 13; hour += 1) { nation.life.stability = stability; run(made, 1); }
    assert.equal(nation.life.movement, undefined, 'it is settled one way or the other');
    return { nation, changed: nation.government === 'Federal republic', sameLeader: nation.leader === leader, made };
  };
  const peaceful = outcome(1.5, 75, ['reformer', 'beloved']);
  assert.ok(peaceful.changed);
  const forced = outcome(1.5, 30, ['paranoid', 'corrupt']);
  assert.ok(forced.changed && !forced.sameLeader);
  assert.ok(markOf(forced.nation, 'reaction', domesticTime(forced.made, forced.made.lastTick)), 'what is taken by force can be taken back');
  assert.equal(outcome(-1, 90, ['pious', 'frail']).changed, false);
});

test('a leader never simply vanishes: somebody has to follow', () => {
  const world = living(2026, { points: 99_999, influence: 9999 });
  const { peru } = world.nations;
  assert.ok(peru.life.real && peru.life.spared, 'the real president of Peru governs, and is alive');
  Object.assign(peru, { leader: 'Paloma Quiroga', line: undefined });
  Object.assign(peru.life, { traits: ['beloved', 'reformer'], real: false, spared: false });
  const { leader } = peru;
  const healthy = quote(world, world.watcher.god, { power: 'death', target: 'peru' });
  setMark(peru, 'ill', 40, domesticTime(world, start), { id: 1, message: 'Ill.' });
  assert.ok(quote(world, world.watcher.god, { power: 'death', target: 'peru' }).cost < healthy.cost, 'an illness first makes it cheaper');
  peru.marks = [];
  const act = cast(world, world.watcher.god, { power: 'death', target: 'peru' }, start, say(world));
  act.odds = 1;
  settle(world, world.watcher.god, act, start, say(world));
  assert.notEqual(peru.leader, leader);
  const now = domesticTime(world, start);
  assert.ok(markOf(peru, 'vacant', now) && markOf(peru, 'martyr', now));
});

test('what is too dear to pay at once can be paid in parts', () => {
  const world = living(2026, { points: 5000, influence: 60 });
  const { god } = world.watcher;
  const { china } = world.nations;
  Object.assign(china.life, { stability: 80, traits: ['warlike', 'reckless'] });
  const request = { power: 'death', target: 'china' };
  const terms = quote(world, god, request);
  assert.ok(terms.short && terms.cost > 60);
  assert.throws(() => WATCHER_ACTIONS.cast(world, request, start, say(world)), /need/);
  assert.throws(() => WATCHER_ACTIONS.ritual(world, { power: 'stir', target: 'peru' }, start, say(world)), /no need for a ritual/);
  WATCHER_ACTIONS.ritual(world, request, start, say(world));
  assert.equal(god.influence, 0);
  assert.equal(viewWatcher(world).ritual.paid, 60);
  assert.throws(() => WATCHER_ACTIONS.ritual(world, request, start, say(world)), /One ritual/);
  assert.throws(() => WATCHER_ACTIONS.offer(world, {}, start, say(world)), /nothing to give/);
  assert.equal(world.watcher.acts.length, 0);
  god.influence = 1000;
  WATCHER_ACTIONS.offer(world, {}, start, say(world));
  assert.equal(world.watcher.ritual, null);
  assert.equal(god.influence, 1000 - (terms.cost - 60));
  assert.equal(world.watcher.acts[0].power, 'death');

  // One whose purpose is gone gives back what was given.
  god.influence = 50;
  WATCHER_ACTIONS.ritual(world, { power: 'regime', target: 'china', option: 'Theocracy' }, start, say(world));
  china.government = 'Theocracy';
  god.influence = 5000;
  assert.throws(() => WATCHER_ACTIONS.offer(world, {}, start, say(world)), error => error.settled === true && /come back/.test(error.message));
  assert.equal(world.watcher.ritual, null);
  assert.equal(Math.round(god.influence), 5050);
});

test('the browser is told what spreads, and has a key for every layer', () => {
  const world = living();
  world.newFaith = { name: 'the Salt Path' };
  run(world, 1);
  const view = viewWorld(world, null).world;
  const france = view.nations.find(nation => nation.id === 'france');
  assert.ok(FAITHS[france.faith.top] && france.faith.share > 0 && Number.isFinite(france.pride));
  assert.equal(view.newFaith, 'the Salt Path');
  const { currents } = countryDetails(world, world.nations.france);
  assert.ok(currents.faiths.length > 1 && currents.faiths.every(item => item.name));
  for (const layer of ['religion', 'plague', 'pride']) assert.ok(legends[layer].length >= 5);
  assert.deepEqual(Object.keys(FAITHS).filter(id => !legends.religion.some(([key]) => key === id)), []);
});

test('a world already being played takes these up where it stands', () => {
  const world = living(2026, { points: 5000, influence: 500 });
  run(world, 2);
  delete world.currents;
  for (const nation of Object.values(world.nations)) if (nation.life) { delete nation.life.faith; delete nation.life.pride; }
  const { id } = world;
  assert.ok(viewWorld(world, null).world.nations.length > 200);
  assert.ok(countryDetails(world, world.nations.france).currents);
  for (const [power, option] of [['prophet', 'islam'], ['rainbow'], ['plague'], ['regime', 'Theocracy'], ['death']]) assert.ok(quote(world, world.watcher.god, { power, target: 'france', option }).cost > 0, power);
  run(world, 1);
  assert.equal(world.id, id);
  assert.ok(Object.values(world.nations).filter(nation => nation.life).every(nation => nation.life.faith && nation.life.pride));
});
