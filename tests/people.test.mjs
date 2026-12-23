import assert from 'node:assert/strict';
import test from 'node:test';
import record from '../src/leaders-record.json' with { type: 'json' };
import { FIELDS, FIGURES } from '../src/figures.mjs';
import { domesticTime } from '../src/clock.mjs';
import { electionChance, replaceLeader } from '../src/domestic.mjs';
import { countryDetails, enableLivingWorld, forceEvent, playEvent } from '../src/features/living.mjs';
import { enterWorld } from '../src/features/watcher.mjs';
import { LIVING_EVENTS } from '../src/living-events.mjs';
import { bringPeople, callable, drawLine, leaderOn, lifeOf } from '../src/people.mjs';
import { cast, settle } from '../src/watcher/acts.mjs';
import { quote } from '../src/watcher/powers.mjs';
import { advanceWorld, emit, makeWorld } from '../src/world.mjs';

const start = Date.UTC(2026, 11, 22);
const say = world => (kind, message, details) => emit(world, kind, message, start, details);
function living(year, id = `people-${year}`) {
  const world = Object.assign(makeWorld(year, start), { id, speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  return world;
}
const named = (world, ...ids) => ids.map(id => world.nations[id].leader);

test('a world begins with the people who really governed', () => {
  assert.deepEqual(named(living(1939), 'germany', 'ussr', 'united-kingdom', 'italy', 'united-states'), ['Adolf Hitler', 'Joseph Stalin', 'Neville Chamberlain', 'Benito Mussolini', 'Franklin D. Roosevelt']);
  assert.deepEqual(named(living(1962), 'united-states', 'ussr', 'china', 'cuba'), ['John F. Kennedy', 'Nikita Khrushchev', 'Mao Zedong', 'Fidel Castro']);
  assert.deepEqual(named(living(2026), 'united-states-of-america', 'united-kingdom', 'ukraine', 'italy', 'mexico', 'india'), ['Donald Trump', 'Andy Burnham', 'Volodymyr Zelenskyy', 'Giorgia Meloni', 'Claudia Sheinbaum', 'Narendra Modi']);
  const today = living(2026);
  const settled = Object.values(today.nations).filter(nation => nation.life);
  assert.ok(settled.filter(nation => nation.life.real).length > settled.length * .95);
});

test('the record is in order: known people, dated terms that do not overlap', () => {
  for (const [code, terms] of Object.entries(record.terms)) terms.forEach(([person, from, to], index) => {
    assert.ok(record.people[person], code);
    assert.ok(!to || to > from, `${code} ${record.people[person][0]}`);
    if (index) assert.ok(terms[index - 1][2] && terms[index - 1][2] <= from, `${code} ${record.people[person][0]} ${from}`);
    const [name, born, died] = record.people[person];
    assert.ok(!born || Math.floor(from / 10_000) >= born, `${name} governed ${code} before birth`);
    assert.ok(!died || Math.floor(from / 10_000) <= died, `${name} governed ${code} after death`);
  });
  for (const figure of FIGURES) assert.ok(record.terms[figure.code] && FIELDS[figure.field] && figure.born > 1700, figure.name);
  assert.equal(new Set(FIGURES.map(figure => figure.name)).size, FIGURES.length);
});

test('whoever follows is a real person who was alive, and usually the one who did follow', () => {
  const world = living(1933);
  const { germany } = world.nations;
  assert.equal(germany.leader, 'Kurt von Schleicher');
  drawLine(world, germany);
  for (const person of [germany.line.rival, germany.line.deputy]) assert.ok(person && (lifeOf(person.name).died || 9999) >= 1933);
  let hitler = 0;
  for (let index = 0; index < 60; index += 1) {
    const other = { ...structuredClone(germany), line: undefined };
    drawLine({ ...world, id: `line-${index}` }, other);
    hitler += [other.line.rival?.name, other.line.deputy?.name].includes('Adolf Hitler');
  }
  assert.ok(hitler > 30, `Hitler was next in line in ${hitler} of 60 worlds`);
  const { rival } = germany.line;
  replaceLeader(germany, world, domesticTime(world, start), { revolution: true });
  assert.equal(germany.leader, rival.name);
  assert.ok(germany.life.real);
});

test('real people who are alive are spared crimes, illness and death', () => {
  for (const event of ['scandal', 'crackdown', 'purge', 'leader-ill', 'leader-dies', 'gaffe', 'palace-extravagance', 'decree', 'power-struggle']) {
    const world = living(2026, `spared-${event}`);
    const nation = world.nations.france;
    const { leader } = nation;
    const entry = LIVING_EVENTS.find(item => item.id === event);
    assert.ok(entry, event);
    const told = forceEvent(world, event, nation, start, say(world));
    assert.doesNotMatch(told.message, /has died|bribes from|public money|doctors/i);
    if (['scandal', 'crackdown', 'purge', 'gaffe', 'palace-extravagance', 'decree'].includes(event)) assert.ok(!`${told.message}${told.why ?? ''}`.includes(leader), `${event}: ${told.message}`);
    assert.ok(!nation.misconduct);
  }
  const world = living(2026);
  assert.equal(playEvent(world, 'assassination', world.nations.france, start, say(world)), false);
});

test('a god can call somebody famous to power', () => {
  const world = living(2026, 'called');
  enterWorld(world, { points: 5000, influence: 900 }, { temper: 'off' });
  const { god } = world.watcher;
  god.influence = 900;
  const usa = world.nations['united-states-of-america'];
  assert.ok(countryDetails(world, usa).callable.some(person => person.name === 'Elon Musk'));
  assert.match(quote(world, god, { power: 'call', target: usa.id, option: 'Napoleon Bonaparte' }).blocked, /Choose who/);
  const act = cast(world, god, { power: 'call', target: usa.id, option: 'Elon Musk' }, start, say(world));
  Object.assign(act, { odds: 1, backfire: 0 });
  settle(world, god, act, start, say(world));
  assert.equal(act.status, 'worked');
  assert.match(world.events[0].message, /Elon Musk/);
  assert.equal(usa.line.called.name, 'Elon Musk');
  assert.ok(electionChance(usa) < 100);
  replaceLeader(usa, world, domesticTime(world, start));
  assert.equal(usa.leader, 'Elon Musk');
  assert.equal(usa.line?.called, undefined, 'a call is answered once');
});

test('famous people are only seen where and when they lived', () => {
  const at = (year, id) => callable(living(year), living(year).nations[id]).map(person => person.name);
  assert.ok(at(1962, 'united-states').includes('Martin Luther King Jr.'));
  assert.ok(!at(1962, 'united-states').includes('Elon Musk'));
  assert.ok(!at(1914, 'united-states').includes('Abraham Lincoln'));
});

test('worlds that began with invented leaders are given the real ones, once', () => {
  const world = living(2003, 'older');
  delete world.people;
  for (const nation of Object.values(world.nations)) if (nation.life) { Object.assign(nation, { leader: 'Avery Whitlock' }); Object.assign(nation.life, { real: false, spared: false }); }
  assert.ok(bringPeople(world) > 150);
  assert.equal(world.nations.france.leader, 'Jacques Chirac');
  assert.equal(bringPeople(world), 0);
});

test('nobody governs for ever, and years without a record still have leaders', () => {
  const world = living(2026, 'long-run');
  for (let day = 1; day <= 2; day += 1) advanceWorld(world, start + day * 86_400_000);
  for (const nation of Object.values(world.nations)) {
    if (!nation.life || nation.gone) continue;
    assert.ok(nation.leader && nation.leader !== 'AI administration', nation.name);
    const life = lifeOf(nation.leader);
    if (nation.life.real && life?.died) assert.ok(life.died > 2020, `${nation.leader} is dead`);
  }
  assert.equal(leaderOn(world.nations.france, Date.UTC(1700, 0, 1)), null);
});
