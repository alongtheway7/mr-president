import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';
import { economyBasis, projectCost, RULES, techCost } from '../src/domestic.mjs';
import { setBoost } from '../src/boosts.mjs';
import { upgradeFeatures } from '../src/features.mjs';
import { domesticTime } from '../src/clock.mjs';
import { queueCapacity } from '../src/features/queues.mjs';

const now = Date.UTC(2026, 0, 2);
const hour = 3_600_000;
const minute = 60_000;
const gameDay = 2 * hour;
const usa = 'united-states-of-america';
const player = { id: 'p1', email: 'p1@example.test' };
const rival = { id: 'p2', email: 'p2@example.test' };
const run = (world, type, fields = {}, at = now, user = player) =>
  mutate(world, user, { worldId: world.id, type, ...fields }, at, () => 'pending');
const project = id => RULES.projects.find(entry => entry.id === id);
const queued = (nation, kind = 'build') => nation.queue[kind].map(item => item.id);
const running = nation => nation.projects.map(entry => entry.id);
const desk = (world, user = player) => viewWorld(world, user).features.queues;

function claimed(country = usa) {
  const world = makeWorld(2026, now);
  run(world, 'claim', { country, leader: 'Tester' });
  const nation = world.nations[country];
  // Keep politics out of the way.
  Object.assign(nation, { nextBillAt: Infinity, treasury: economyBasis(nation) * 200, happiness: 60 });
  return { world, nation };
}

const add = (world, kind, items, at = now) => items.forEach(item => run(world, 'queueAdd', { kind, item }, at));

function tick(world, from, to, step = minute) {
  for (let at = from + step; at < to; at += step) advanceWorld(world, at);
  advanceWorld(world, to);
}

test('queued jobs fill free crews at once and are paid for when they start', () => {
  const { world, nation } = claimed();
  const before = nation.treasury;
  const price = projectCost(nation, project('infrastructure')) + projectCost(nation, project('schools'));
  add(world, 'build', ['infrastructure', 'schools']);
  assert.deepEqual(running(nation), ['infrastructure', 'schools']);
  assert.deepEqual(queued(nation), []);
  assert.equal(nation.treasury, before - price);

  const waiting = nation.treasury;
  add(world, 'build', ['factory', 'services', 'defense']);
  assert.deepEqual(queued(nation), ['factory', 'services', 'defense']);
  assert.equal(nation.treasury, waiting, 'nothing is paid at queueing');
  const view = desk(world);
  assert.equal(view.build.capacity, 3);
  assert.match(view.build.items[0].status.text, /free construction crew/);
  assert.equal(view.build.items[0].status.at, now + 4 * gameDay);
  assert.ok(view.build.hours >= 8 && view.build.hours <= 24, `queued ${view.build.hours} hours`);

  // Schools finishes after four game days and the factory takes its crew within the same tick.
  tick(world, now, now + 4 * gameDay + minute);
  assert.deepEqual(running(nation), ['infrastructure', 'factory']);
  assert.equal(nation.projects[1].endsAt, domesticTime(world, now) + 8 * gameDay, 'started the moment the crew was free');
  assert.deepEqual(queued(nation), ['services', 'defense']);
});

test('queue actions refuse bad requests without changing anything', () => {
  const { world, nation } = claimed();
  const refuse = (type, fields, pattern) => {
    const saved = structuredClone(nation);
    assert.throws(() => run(world, type, fields), pattern);
    assert.deepEqual(nation, saved);
  };
  refuse('queueAdd', { kind: 'army', item: 'services' }, /construction or the research queue/);
  refuse('queueAdd', { kind: 'build', item: 'palace' }, /Choose a project/);
  refuse('queueAdd', { kind: 'research', item: 'steam' }, /already available/);
  refuse('queueRemove', { key: '99' }, /no longer in the queue/);
  refuse('queueOrder', { order: 'coup', enabled: 'on' }, /Choose a standing order/);
  refuse('queueOrder', { order: 'happiness', enabled: 'maybe' }, /on or off/);
  refuse('queueOrder', { order: 'happiness', enabled: 'on', min: '95' }, /from 30 to 80/);
  refuse('queueOrder', { order: 'happiness', enabled: 'on', reserve: '-1' }, /reserve/);
  refuse('queueOrder', { order: 'reinvest', enabled: 'on', reserve: '' }, /reserve/);
  refuse('queueOrder', { order: 'reinvest', enabled: 'on', item: 'palace' }, /Choose a project/);
  assert.throws(() => run(world, 'queueAdd', { kind: 'build', item: 'schools' }, now, rival), /Claim a country/);

  add(world, 'build', ['services', 'schools', 'infrastructure', 'infrastructure', 'infrastructure']);
  refuse('queueAdd', { kind: 'build', item: 'schools' }, /queue is full \(3 waiting slots\)/);
  refuse('queueMove', { key: String(nation.queue.build[0].key), move: 'up' }, /cannot move/);
  refuse('queueMove', { key: String(nation.queue.build[0].key), move: 'sideways' }, /cannot move/);

  nation.defenseLevel = 10;
  nation.queue.build = [];
  refuse('queueAdd', { kind: 'build', item: 'defense' }, /cannot be raised/);
  nation.knownTech = nation.knownTech.filter(id => !['internet', 'renewables'].includes(id));
  add(world, 'research', ['internet', 'renewables']);
  assert.equal(nation.research.id, 'internet');
  refuse('queueAdd', { kind: 'research', item: 'renewables' }, /queue is full/);
});

test('jobs can be reordered and removed', () => {
  const { world, nation } = claimed();
  add(world, 'build', ['services', 'schools', 'infrastructure', 'factory']);
  const [first, second] = nation.queue.build;
  run(world, 'queueMove', { key: String(second.key), move: 'up' });
  assert.deepEqual(queued(nation), ['factory', 'infrastructure']);
  run(world, 'queueRemove', { key: String(first.key) });
  assert.deepEqual(queued(nation), ['factory']);
});

test('the first job short of money holds its place, says why and stays quiet', () => {
  const { world, nation } = claimed();
  nation.treasury = economyBasis(nation) * 3;
  add(world, 'build', ['factory', 'services']);
  assert.deepEqual(running(nation), []);
  const [factory, services] = desk(world).build.items;
  assert.match(factory.status.text, /Waiting for funds/);
  assert.ok(factory.status.at > now);
  assert.match(services.status.text, /behind Military factory/);

  const news = world.news.length;
  tick(world, now, now + hour);
  assert.deepEqual(running(nation), []);
  assert.equal(world.news.length, news, 'a blocked job writes nothing');
  tick(world, now + hour, factory.status.at + minute);
  assert.equal(running(nation)[0], 'factory');
  assert.ok(nation.treasury >= 0);
});

test('a job that income can never pay for is passed over', () => {
  const { world, nation } = claimed();
  nation.treasury = economyBasis(nation) * 3;
  setBoost(nation, 'test', { income: -0.5 });
  nation.military = 100;
  nation.defenseLevel = 10;
  nation.cabinet = Array.from({ length: 20 }, () => ({ role: 'justice', name: 'x' }));
  add(world, 'build', ['factory', 'services']);
  assert.deepEqual(running(nation), ['services']);
  assert.match(desk(world).build.items[0].status.text, /Upkeep currently takes all income/);
});

test('a project already under way does not jam the jobs behind it', () => {
  const { world, nation } = claimed();
  add(world, 'build', ['schools']);
  add(world, 'build', ['schools', 'services']);
  assert.deepEqual(running(nation), ['schools', 'services']);
  assert.deepEqual(queued(nation), ['schools']);
  assert.match(desk(world).build.items[0].status.text, /already under construction/);
});

test('a queued job that became impossible is removed with a note', () => {
  const { world, nation } = claimed();
  nation.knownTech = nation.knownTech.filter(id => !['internet', 'renewables'].includes(id));
  add(world, 'research', ['internet', 'renewables']);
  nation.knownTech.push('renewables');
  advanceWorld(world, now + minute);
  assert.deepEqual(queued(nation, 'research'), []);
  assert.match(desk(world).note, /Removed Modern renewable grid.*already known/);
});

test('one long interval does the queued work that minute ticks would', () => {
  const setup = () => {
    const { world, nation } = claimed();
    nation.knownTech = nation.knownTech.filter(id => !['steam', 'vaccination'].includes(id));
    add(world, 'build', ['schools', 'services', 'infrastructure', 'infrastructure', 'factory']);
    add(world, 'research', ['steam', 'vaccination']);
    return { world, nation };
  };
  // Under the seven days after which an absent player leaves office.
  const end = now + 70 * gameDay;
  const long = setup();
  const stepped = setup();
  advanceWorld(long.world, end);
  tick(stepped.world, now, end, 10 * minute);
  for (const { nation, world } of [long, stepped]) {
    assert.deepEqual(running(nation), []);
    assert.deepEqual(queued(nation), []);
    assert.equal(nation.research, null);
    assert.ok(nation.knownTech.includes('steam') && nation.knownTech.includes('vaccination'));
    assert.deepEqual(nation.builds, { schools: 1, infrastructure: 2, factory: 1 });
    assert.deepEqual(world.players.p1.queueWorks, { build: 5, research: 2 });
  }
  assert.ok(Math.abs(long.nation.treasury - stepped.nation.treasury) < economyBasis(long.nation) * 15);
});

test('catch-up never runs the same project on two crews at once or spends money before it arrived', () => {
  const { world, nation } = claimed();
  add(world, 'build', ['schools', 'infrastructure', 'infrastructure', 'infrastructure']);
  // Five days for the running infrastructure, then two more copies one after the other.
  advanceWorld(world, now + 12 * gameDay);
  assert.deepEqual(running(nation), ['infrastructure']);
  assert.equal(nation.projects[0].endsAt, domesticTime(world, now) + 15 * gameDay);

  const poor = claimed();
  poor.nation.treasury = 0;
  add(poor.world, 'build', ['factory']);
  advanceWorld(poor.world, now + 11 * gameDay);
  const factory = poor.nation.projects.find(entry => entry.id === 'factory');
  // Eight days of income cannot be saved in under eight days; construction then takes four.
  assert.ok(!factory || factory.endsAt >= domesticTime(poor.world, now) + 12 * gameDay);
  assert.ok(poor.nation.treasury >= 0);
});

test('an inactive country starts nothing and loses its orders on release', () => {
  const { world, nation } = claimed();
  add(world, 'build', ['services', 'schools', 'infrastructure', 'factory']);
  run(world, 'queueOrder', { order: 'reinvest', enabled: 'on' });
  const works = () => world.players.p1.queueWorks.build;
  advanceWorld(world, now + 30 * 24 * hour);
  assert.equal(nation.owner, null);
  assert.equal(nation.queue, undefined);
  const built = works();
  const builds = structuredClone(nation.builds);
  world.activeUntil = 0;
  advanceWorld(world, now + 40 * 24 * hour);
  assert.equal(works(), built);
  assert.deepEqual(nation.builds, builds, 'nothing queued runs for an inactive country');
});

test('the happiness order starts public services but never dips into its reserve', () => {
  const { world, nation } = claimed();
  const cost = projectCost(nation, project('services'));
  const reserve = economyBasis(nation) * 5;
  nation.happiness = 40;
  nation.treasury = reserve + cost - economyBasis(nation) / 2;
  run(world, 'queueOrder', { order: 'happiness', enabled: 'on', min: '55', reserve: '5' });
  assert.deepEqual(running(nation), []);
  assert.match(desk(world).orders.happiness.status.text, /price and reserve/);
  const due = desk(world).orders.happiness.status.at;
  tick(world, now, due + minute);
  assert.deepEqual(running(nation), ['services']);
  assert.ok(nation.treasury >= reserve, 'reserve kept');

  nation.treasury = economyBasis(nation) * 100;
  nation.happiness = 70;
  tick(world, due + minute, due + 7 * gameDay);
  assert.deepEqual(running(nation), [], 'content public, no spending');
});

test('the happiness order takes the next crew ahead of the queue', () => {
  const { world, nation } = claimed();
  add(world, 'build', ['schools', 'infrastructure', 'factory']);
  nation.happiness = 40;
  run(world, 'queueOrder', { order: 'happiness', enabled: 'on' });
  tick(world, now, now + 4 * gameDay + minute);
  assert.ok(running(nation).includes('services'));
  assert.deepEqual(queued(nation), ['factory']);
});

test('surplus reinvestment waits for the queue and keeps its reserve', () => {
  const { world, nation } = claimed();
  nation.treasury = economyBasis(nation) * 14;
  add(world, 'build', ['schools', 'services', 'factory']);
  run(world, 'queueOrder', { order: 'reinvest', enabled: 'on', item: 'infrastructure', reserve: '10' });
  assert.match(desk(world).orders.reinvest.status.text, /queue to empty/);
  nation.queue.build = [];
  nation.projects = [];
  nation.treasury = economyBasis(nation) * 13;
  advanceWorld(world, now + minute);
  assert.deepEqual(running(nation), []);
  nation.treasury = economyBasis(nation) * 15;
  advanceWorld(world, now + 2 * minute);
  assert.deepEqual(running(nation), ['infrastructure']);
  assert.ok(nation.treasury >= economyBasis(nation) * 10);
});

test('the campaign order announces a candidacy shortly before the election', () => {
  const { world, nation } = claimed();
  const start = domesticTime(world, now);
  Object.assign(nation, { nextElectionAt: start + 5 * gameDay, influence: 70, candidate: false, terms: 0 });
  run(world, 'queueOrder', { order: 'campaign', enabled: 'on' });
  assert.equal(nation.candidate, false);
  assert.equal(desk(world).orders.campaign.status.at, now + 2 * gameDay);
  tick(world, now, now + 2 * gameDay + minute);
  assert.equal(nation.candidate, true);
  assert.equal(desk(world).orders.campaign.status.text, 'Your candidacy is active');
});

test('slots are earned by finishing work and can be boosted', () => {
  const { world, nation } = claimed();
  assert.equal(queueCapacity(world, nation, 'build'), 3);
  assert.equal(queueCapacity(world, nation, 'research'), 1);
  // Immediate construction counts too.
  let at = now;
  for (let round = 0; round < 2; round += 1) {
    run(world, 'invest', { project: 'services' }, at);
    run(world, 'invest', { project: 'schools' }, at);
    at += 4 * gameDay + minute;
    advanceWorld(world, at);
  }
  assert.equal(world.players.p1.queueWorks.build, 4);
  assert.equal(queueCapacity(world, nation, 'build'), 4);
  world.players.p1.queueWorks = { build: 100, research: 100 };
  assert.equal(queueCapacity(world, nation, 'build'), 6);
  assert.equal(queueCapacity(world, nation, 'research'), 3);
  setBoost(nation, 'legacy', { queueSlots: 2 });
  assert.equal(queueCapacity(world, nation, 'build'), 8);
  assert.equal(desk(world).research.capacity, 5);
});

test('leaving office clears plans, keeps earned slots and credits running campaigns', () => {
  const { world, nation } = claimed();
  world.players.p1.queueWorks = { build: 8, research: 1 };
  add(world, 'build', ['services', 'schools', 'factory']);
  run(world, 'queueOrder', { order: 'campaign', enabled: 'on' });
  run(world, 'release', { confirm: true });
  assert.equal(nation.queue, undefined);
  run(world, 'claim', { country: usa, leader: 'Again' });
  assert.deepEqual(queued(nation), []);
  assert.equal(desk(world).orders.campaign.on, false);
  assert.equal(queueCapacity(world, nation, 'build'), 5);

  // A campaign saved before queues existed.
  delete nation.queue;
  delete world.players.p1.queueWorks;
  nation.builds = { infrastructure: 3, factory: 5 };
  const treasury = nation.treasury;
  assert.equal(upgradeFeatures(world), true);
  assert.deepEqual(world.players.p1.queueWorks, { build: 8, research: 0 });
  assert.equal(nation.treasury, treasury);
  advanceWorld(world, now + minute);
  assert.deepEqual(queued(nation), []);
});

test('queues are private and change nothing until used', () => {
  const { world, nation } = claimed();
  run(world, 'claim', { country: 'china', leader: 'Rival' }, now, rival);
  add(world, 'build', ['services', 'schools', 'factory']);
  const other = viewWorld(world, rival);
  assert.deepEqual(other.features.queues.build.items, []);
  assert.equal(other.world.nations.find(entry => entry.id === usa).queue, undefined);
  assert.equal(viewWorld(world, null).features.queues, null);
  assert.ok(!JSON.stringify(desk(world)).includes('p1'));

  const china = world.nations.china;
  const projects = china.projects.length;
  advanceWorld(world, now + hour);
  assert.equal(china.projects.length, projects);
  assert.equal(nation.queue.build.length, 1);
  assert.equal(world.nations.cuba.queue, undefined);
});

test('queued research is priced like an immediate order', () => {
  const { world, nation } = claimed();
  nation.knownTech = nation.knownTech.filter(id => id !== 'internet');
  const before = nation.treasury;
  add(world, 'research', ['internet']);
  assert.equal(nation.treasury, before - techCost(nation, RULES.technologies.find(tech => tech.id === 'internet')));
});
