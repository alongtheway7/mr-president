import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, emit, makeWorld, mutate } from '../src/world.mjs';
import { enableLivingWorld, playEvent } from '../src/features/living.mjs';
import { LIVING_EVENTS } from '../src/living-events.mjs';
import { markOf, nationsIn, setMark } from '../src/events.mjs';
import { domesticTime } from '../src/clock.mjs';
import { regionOf } from '../src/leaders.mjs';

const start = Date.UTC(2026, 11, 22);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function living(year, id = 'test-world', speed = 192) {
  const world = makeWorld(year, start);
  world.id = id;
  world.speed = speed;
  world.clockChanges = [{ at: start, elapsed: 0, speed }];
  enableLivingWorld(world);
  return world;
}

function run(world, days, step = 20 * 60_000) {
  const events = new Map();
  for (let at = world.lastTick + step; at <= start + days * DAY; at += step) {
    advanceWorld(world, at);
    for (const event of world.events) events.set(event.id, event);
  }
  return [...events.values()].sort((a, b) => a.id - b.id);
}

test('a world without players keeps making news that names its places and causes', () => {
  const world = living(1960);
  const before = Object.fromEntries(Object.values(world.nations).map(n => [n.id, [n.leader, n.government].join()]));
  const events = run(world, 3);
  const told = events.filter(event => event.level !== 'murmur');
  assert.ok(told.length >= 3 * 60, `${told.length} stories in three days`);
  let last = start;
  for (const event of told.toSorted((a, b) => a.at - b.at)) {
    assert.ok(event.at - last <= 40 * 60_000, `silence of ${(event.at - last) / 60_000} minutes`);
    last = event.at;
  }
  for (const event of events) {
    assert.doesNotMatch(event.message + (event.why ?? ''), /undefined|NaN|null|\[object/, event.message);
    assert.ok(event.nations.every(id => world.nations[id]));
  }
  assert.ok(told.filter(event => event.why).length > told.length * 0.3);
  assert.ok(Object.values(world.nations).filter(n => before[n.id] !== [n.leader, n.government].join()).length >= 15);
  assert.ok(world.news.every(item => item.level !== 'murmur'), 'murmurs stay out of the news');
  assert.ok(world.events.length <= 200);
  assert.ok(world.wars.filter(war => war.status !== 'ended').length <= 8);
});

test('the same world repeats exactly', () => {
  const [first, second] = [living(1914), living(1914)].map(world => run(world, 1).map(event => event.message));
  assert.deepEqual(first, second);
  assert.notDeepEqual(run(living(1914, 'another-world'), 1).map(event => event.message), first);
});

test('one long gap is played out rather than skipped', () => {
  const world = living(1914);
  world.activeUntil = 0;
  advanceWorld(world, start + 10 * DAY);
  assert.equal(world.lastTick, start + 10 * DAY);
  assert.ok(world.eventSequence > 1000, `${world.eventSequence} events`);
  for (let index = 1; index < world.events.length; index += 1) assert.ok(world.events[index - 1].id > world.events[index].id);
});

test('worlds under the earlier rules are untouched until the living world is switched on', () => {
  const world = makeWorld(1914, start);
  advanceWorld(world, start + HOUR);
  assert.equal(world.living, undefined);
  assert.equal(world.events, undefined);
  assert.ok(Object.values(world.nations).every(n => n.leader === 'AI administration' && !n.life));
  assert.equal(enableLivingWorld(world), true);
  assert.equal(enableLivingWorld(world), false);
  const alive = Object.values(world.nations).filter(n => n.population !== 0);
  assert.ok(alive.every(n => n.life.traits.length === 2 && n.leader !== 'AI administration'));
  const elections = alive.map(n => n.nextElectionAt).filter(Boolean);
  assert.ok(new Set(elections).size > elections.length * 0.9, 'first elections are spread out');
});

test('every event can happen and tells a complete sentence', () => {
  const tried = new Set();
  const worlds = { 1980: living(1980), 1900: living(1900) };
  const now = start + 1000;
  for (const entry of LIVING_EVENTS) {
    const year = entry.years?.[1] < 1980 ? 1900 : 1980;
    // Borders are not put back, so these two get a world to themselves.
    const world = ['secession', 'union', 'union-talks'].includes(entry.id) ? structuredClone(worlds[year]) : worlds[year];
    const t = domesticTime(world, now);
    const say = (kind, message, details) => emit(world, kind, message, now, details);
    world.landAt = t - 900 * 7_200_000;
    for (const nation of Object.values(world.nations)) {
      if (!nation.life) continue;
      const saved = structuredClone(nation);
      const relations = structuredClone(world.relations);
      const next = Object.values(world.nations).find(other => other.life && other.id !== nation.id && other.neighbors?.includes(nation.id));
      const nextSaved = next && structuredClone(next);
      nation.life.stability = 12; nation.life.prosperity = 70; nation.happiness = 40;
      nation.life.traits = entry.id === 'charter' ? ['reformer', 'pious'] : ['paranoid', 'corrupt'];
      if (['bank-run', 'relief-failure'].includes(entry.id)) nation.life.prosperity = 20;
      if (['festival', 'contentment'].includes(entry.id)) nation.happiness = 80;
      if (['purge', 'crackdown'].includes(entry.id)) nation.democratic = false;
      if (['union', 'union-talks'].includes(entry.id) && next) {
        Object.assign(nation.life, { stability: 70, suitor: next.id });
        nation.life.traits = ['beloved', 'reformer'];
      }
      if (entry.id === 'amnesty') nation.life.traits = ['reformer', 'pious'];
      if (entry.id === 'baby-boom') nation.happiness = 80;
      if (['police-strike', 'default', 'veterans', 'siege-hunger'].includes(entry.id)) nation.life.prosperity = 15;
      if (entry.id === 'deserters') nation.happiness = 20;
      if (['hunger-strike', 'amnesty'].includes(entry.id)) setMark(nation, 'ousted', 20, t, { id: 1, message: 'Something happened before.' });
      if (entry.id === 'quacks') setMark(nation, 'sickness', 20, t, { id: 1, message: 'Something happened before.' });
      if (['union', 'union-talks', 'alliance-frays'].includes(entry.id) && next) world.relations[[nation.id, next.id].sort().join('|')] = { countries: [nation.id, next.id].sort(), status: 'allied', since: now };
      if (entry.id === 'heirs') Object.assign(nation, { government: 'Hereditary monarchy', democratic: false });
      if (entry.id === 'snap-election') Object.assign(nation, { democratic: true, nextElectionAt: t + 1e9 });
      if (entry.id === 'counter-revolution') nation.life.former = nation.government === 'Theocracy' ? 'Military rule' : 'Theocracy';
      if (['liberation', 'resistance'].includes(entry.id) && next) nation.occupiedBy = next.id;
      if (entry.id === 'land-returned' && next) nation.territoryHoldings = [next.id, null, null, null];
      if (['ultimatum', 'border-talks'].includes(entry.id) && next) {
        const key = [nation.id, next.id].sort().join('|');
        world.relations[key] = { countries: [nation.id, next.id].sort(), status: 'rival', since: now, rivalBy: [nation.id] };
      }
      if (['refugees', 'aid'].includes(entry.id) && next) setMark(next, 'disaster', 20, t, { id: 1, message: 'A storm.' });
      if (entry.id === 'sickness-spreads' && next) setMark(next, 'sickness', 20, t, { id: 1, message: 'A fever.' });
      const war = { id: 'w', status: 'active', attackers: [nation.id], defenders: [] };
      if (['mutiny', 'war-hero', 'troops', 'truce-of-songs', 'siege-hunger', 'deserters'].includes(entry.id)) world.wars.push(war);
      if (entry.from) setMark(nation, entry.from, 20, t, { id: 1, message: 'Something happened before.' });
      const played = (!entry.years || (year >= entry.years[0] && year <= entry.years[1])) && playEvent(world, entry.id, nation, now, say);
      const event = world.events[0];
      world.wars = world.wars.filter(item => item !== war);
      if (played) {
        assert.match(event.message, /^\p{Lu}.*[.!]$/u, `${entry.id}: ${event.message}`);
        assert.doesNotMatch(event.message, /undefined|NaN|\[object/, entry.id);
        if (entry.from) assert.equal(event.why, 'Something happened before.', entry.id);
        if (entry.from && !entry.keep && !entry.marks?.some(([tag]) => tag === entry.from)) assert.equal(markOf(nation, entry.from, t), undefined, entry.id);
        for (const [tag] of entry.marks ?? []) assert.equal(markOf(nation, tag, t).event, event.id, entry.id);
        tried.add(entry.id);
      }
      for (const [target, copy] of [[nation, saved], [next, nextSaved]]) {
        if (!target) continue;
        for (const key of Object.keys(target)) delete target[key];
        Object.assign(target, copy);
      }
      world.relations = relations;
      if (played) break;
    }
  }
  assert.deepEqual(LIVING_EVENTS.map(entry => entry.id).filter(id => !tried.has(id)), []);
});

test('global crises reach countries that no player holds', () => {
  const world = living(1960);
  world.crises.nextAt = start + HOUR;
  advanceWorld(world, start + 2 * HOUR);
  assert.ok(world.crises.active);
  assert.ok(world.crises.active.progress > 0);
  assert.ok(Object.values(world.nations).filter(n => n.boosts?.crisisStrain).length > 100);
  assert.ok(world.events.some(event => event.level === 'epoch'));
});

test('an occupied country holds no elections and can free itself', () => {
  const world = living(1960);
  const [held, holder] = ['france', 'spain'].map(id => world.nations[id]);
  held.occupiedBy = holder.id;
  held.nextElectionAt = domesticTime(world, start) + 1;
  const { leader } = held;
  advanceWorld(world, start + 60_000);
  assert.equal(held.leader, leader);
  held.life.occupiedAt = domesticTime(world, start) - 100 * 7_200_000;
  assert.equal(playEvent(world, 'liberation', held, start + 60_000, (kind, message, details) => emit(world, kind, message, start + 60_000, details)), true);
  assert.equal(held.occupiedBy, undefined);
  assert.notEqual(held.leader, leader);
});

test('a player keeps control of their own country and an AI leader follows them', () => {
  const world = living(2026);
  const user = { id: 'p1', email: 'p1@example.test', name: 'One' };
  mutate(world, user, { type: 'claim', country: 'france', leader: 'Test Leader', worldId: world.id }, start + 1000);
  for (let at = start + HOUR; at <= start + 6 * HOUR; at += HOUR) advanceWorld(world, at);
  assert.equal(world.nations.france.leader, 'Test Leader');
  mutate(world, user, { type: 'release', confirm: true, worldId: world.id }, start + 6 * HOUR + 1000);
  advanceWorld(world, start + 7 * HOUR);
  assert.ok(!['Test Leader', 'AI administration'].includes(world.nations.france.leader));
});

test('country names are found whole and in order', () => {
  const world = { nations: Object.fromEntries(['Guinea', 'Guinea-Bissau', 'Niger', 'Nigeria', 'Mali'].map(name => [name, { id: name, name }])) };
  assert.deepEqual(nationsIn(world, 'Nigeria declared war on Guinea-Bissau.'), ['Nigeria', 'Guinea-Bissau']);
  assert.deepEqual(nationsIn(world, 'Mali and Guinea signed an alliance.'), ['Mali', 'Guinea']);
});

test('parts of the world are recognised from map centres', () => {
  const world = makeWorld(2026, start);
  const expected = { france: 'Europe', brazil: 'Latin America', canada: 'North America', japan: 'East Asia', india: 'South Asia', kenya: 'Africa', egypt: 'Middle East', australia: 'Oceania', kazakhstan: 'Steppe' };
  for (const [id, region] of Object.entries(expected)) assert.equal(regionOf(world.nations[id]), region, id);
});
