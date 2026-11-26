import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, emit, makeWorld, markPresent, mutate, viewWorld } from '../src/world.mjs';
import { economyBasis, incomeBreakdown } from '../src/domestic.mjs';
import { boost } from '../src/boosts.mjs';
import { DILEMMAS, DILEMMA_TIMING } from '../src/features/dilemmas.mjs';
import { REPORT_LIMITS, RETURN_ABSENCE } from '../src/features/return-report.mjs';

const now = Date.UTC(2026, 0, 2);
const HOUR = 3_600_000;
const MINUTE = 60_000;
const usa = 'united-states-of-america';
const player = { id: 'p1', email: 'p1@example.test' };
const rival = { id: 'p2', email: 'p2@example.test' };
const run = (world, type, fields = {}, at = now, user = player) =>
  mutate(world, user, { worldId: world.id, type, ...fields }, at, () => 'pending');

function claimed(year = 2026, country = usa) {
  const world = makeWorld(year, now);
  run(world, 'claim', { country, leader: 'Tester' });
  const nation = world.nations[country];
  nation.nextBillAt = Infinity;
  return { world, nation };
}

// The server's minute tick, without any visit from the player.
function tick(world, from, to, step = 30 * MINUTE) {
  for (let at = from + step; at < to; at += step) advanceWorld(world, at);
  advanceWorld(world, to);
}

function visit(world, at, user = player) {
  advanceWorld(world, at);
  markPresent(world, user, at);
}

const report = (world, user = player) => viewWorld(world, user).features.returnReport;
const dilemma = (world, user = player) => viewWorld(world, user).features.dilemmas?.open;

function openDilemma(world, nation, key, at = now) {
  nation.dilemma = { id: `${key}:test`, key, openedAt: at, expiresAt: at + DILEMMAS.find(entry => entry.id === key).hours * HOUR };
  nation.dilemmaNextAt = at + 15 * HOUR;
}

test('no report appears right after taking office or between ordinary polls', () => {
  const { world } = claimed();
  assert.equal(report(world), null);
  for (let at = now + 15_000; at < now + 2 * HOUR; at += 5 * MINUTE) visit(world, at);
  visit(world, now + 2 * HOUR);
  assert.equal(report(world), null);
  visit(world, now + 2 * HOUR + RETURN_ABSENCE - MINUTE);
  assert.equal(report(world), null);
});

test('a real absence reports income, completed work, events and next actions once', () => {
  const { world, nation } = claimed();
  run(world, 'invest', { project: 'schools' });
  const back = now + 12 * HOUR;
  const expected = incomeBreakdown(nation, world).net * 6;
  const before = nation.treasury;
  tick(world, now, now + 2 * HOUR);
  emit(world, 'diplomacy', `China imposed economic sanctions on ${nation.name}.`, now + 2 * HOUR);
  emit(world, 'politics', `${nation.legislature} met in ${nation.name}.`, now + 2 * HOUR);
  emit(world, 'battle', `A battle raged near ${nation.name}.`, now + 2 * HOUR);
  emit(world, 'politics', 'Something happened in Cuba.', now + 2 * HOUR);
  tick(world, now + 2 * HOUR, now + 9 * HOUR);
  // The shared wire keeps only recent entries.
  for (let index = 0; index < 200; index += 1) emit(world, 'research', 'Cuba completed research.', now + 9 * HOUR);
  tick(world, now + 9 * HOUR, back - MINUTE, MINUTE * 60);
  visit(world, back);

  const view = report(world);
  assert.equal(view.from, now);
  assert.equal(view.away, 12 * HOUR);
  assert.ok(Math.abs(view.earned - expected) < Math.abs(expected) * .15, `earned ${view.earned}, expected about ${expected}`);
  assert.deepEqual(view.treasury, [before, Math.round(nation.treasury * 100) / 100]);
  assert.ok(view.done.some(entry => /completed schools and libraries/.test(entry.message)));
  assert.ok(view.events.some(entry => entry.message.includes('met in')));
  assert.ok(view.threats.some(entry => entry.message.includes('sanctions on')));
  const all = [...view.done, ...view.events, ...view.threats].map(entry => entry.message);
  assert.ok(!all.some(message => /battle|Cuba/.test(message)));
  assert.equal(view.next.length, 3);
  assert.ok(view.next.every(item => item.text && item.tab));

  // Reloading keeps the same report.
  visit(world, back + 15_000);
  visit(world, back + 30_000);
  assert.equal(report(world).id, view.id);
  assert.equal(report(structuredClone(world)).id, view.id);

  assert.throws(() => run(world, 'dismissReturnReport', { report: 'old' }, back + MINUTE), /newer return report/);
  run(world, 'dismissReturnReport', { report: view.id }, back + MINUTE);
  assert.equal(report(world), null);
  visit(world, back + 2 * MINUTE);
  assert.equal(report(world), null);
  assert.throws(() => run(world, 'dismissReturnReport', { report: view.id }, back + 3 * MINUTE), /no return report/);
});

test('an undismissed report absorbs later absences and stays bounded', () => {
  const { world, nation } = claimed();
  const first = now + 3 * HOUR;
  for (let index = 0; index < 20; index += 1) emit(world, 'politics', `Item ${index} in ${nation.name}.`, now);
  visit(world, first);
  const early = report(world);
  assert.equal(early.events.length, REPORT_LIMITS.events);
  assert.equal(early.omitted, 20 - REPORT_LIMITS.events);
  const second = first + 4 * HOUR;
  visit(world, first + MINUTE);
  advanceWorld(world, first + 2 * HOUR);
  emit(world, 'politics', `Latest news from ${nation.name}.`, first + 2 * HOUR);
  visit(world, second);
  const joined = report(world);
  assert.equal(joined.from, now);
  assert.equal(joined.away, 3 * HOUR + 4 * HOUR - MINUTE);
  assert.ok(joined.earned > early.earned);
  assert.equal(joined.events.length, REPORT_LIMITS.events);
  assert.match(joined.events.at(-1).message, /Latest news/);
});

test('a country whose name sits inside another name only gets its own news', () => {
  const { world, nation } = claimed(2026, 'niger');
  emit(world, 'politics', 'Nigeria held a summit.', now);
  emit(world, 'politics', `${nation.name} held a summit.`, now);
  visit(world, now + HOUR);
  assert.deepEqual(report(world).events.map(entry => entry.message), [`${nation.name} held a summit.`]);
});

test('the report returns from a first action after an absence and is private', () => {
  const { world } = claimed();
  run(world, 'claim', { country: 'china', leader: 'Other' }, now, rival);
  advanceWorld(world, now + 5 * HOUR);
  run(world, 'invest', { project: 'schools' }, now + 5 * HOUR);
  assert.ok(report(world));
  assert.equal(report(world, rival), null);
  assert.equal(viewWorld(world, null).features.returnReport, null);
  assert.equal(viewWorld(world, null).features.dilemmas, null);
  const other = JSON.stringify(viewWorld(world, rival));
  assert.ok(!other.includes('returnWatch') && !other.includes(report(world).id));
  const own = JSON.stringify(report(world));
  assert.ok(!own.includes('p1') && !own.includes('example.test'));
});

test('leaving a country clears the report and a new office starts quietly', () => {
  const { world } = claimed();
  visit(world, now + 3 * HOUR);
  assert.ok(report(world));
  run(world, 'claim', { country: 'china', leader: 'Mover', confirm: true }, now + 3 * HOUR + MINUTE);
  assert.equal(report(world), null);
  assert.equal(world.nations[usa].dilemma, undefined);
  assert.equal(world.nations[usa].dilemmaNextAt, undefined);
  run(world, 'release', { confirm: true }, now + 3 * HOUR + 2 * MINUTE);
  assert.equal(world.players.p1.returnWatch, undefined);
  run(world, 'claim', { country: usa, leader: 'Back' }, now + 20 * HOUR);
  assert.equal(report(world), null);
  assert.equal(dilemma(world), null);
});

test('a campaign already running gets no instant report or dilemma', () => {
  const { world, nation } = claimed();
  delete world.players.p1.returnWatch;
  delete nation.dilemmaNextAt;
  const later = now + 20 * HOUR;
  advanceWorld(world, later);
  assert.equal(nation.dilemma, undefined);
  markPresent(world, player, later + MINUTE);
  assert.equal(report(world), null);
});

test('a player removed for inactivity leaves nothing behind', () => {
  const { world, nation } = claimed();
  tick(world, now, now + 7 * 24 * HOUR + HOUR, 3 * HOUR);
  assert.equal(nation.owner, null);
  assert.equal(nation.dilemma, undefined);
  assert.equal(world.players.p1.returnWatch, undefined);
  assert.equal(world.players.p1.returnReport, undefined);
});

test('dilemmas open for players only, after a quiet start, one at a time', () => {
  const { world, nation } = claimed();
  advanceWorld(world, now + DILEMMA_TIMING.firstDelay[0] - MINUTE);
  assert.equal(nation.dilemma, undefined);
  advanceWorld(world, now + DILEMMA_TIMING.firstDelay[1] + MINUTE);
  const first = dilemma(world);
  assert.ok(first);
  assert.ok(first.options.length >= 2 && first.options.length <= 3);
  assert.equal(first.options.filter(option => option.fallback).length, 1);
  const hours = (nation.dilemma.expiresAt - nation.dilemma.openedAt) / HOUR;
  assert.ok(hours >= 8 && hours <= 24);
  advanceWorld(world, now + DILEMMA_TIMING.firstDelay[1] + 30 * MINUTE);
  assert.equal(dilemma(world).id, first.id);
  assert.ok(Object.values(world.nations).every(entry => entry.owner || !entry.dilemma));
});

test('an ignored dilemma takes its mild default, about once or twice a day', () => {
  const { world, nation } = claimed();
  const treasury = [];
  let opened = 0;
  let seen;
  const days = 6;
  for (let at = now + HOUR; at <= now + days * 24 * HOUR; at += HOUR) {
    visit(world, at);
    if (nation.dilemma && nation.dilemma.id !== seen) {
      seen = nation.dilemma.id;
      opened += 1;
      treasury.push(nation.treasury);
    }
  }
  assert.ok(opened >= days && opened <= days * 2, `${opened} dilemmas in ${days} days`);
  assert.ok(world.nations[usa].dilemmaLog.every(entry => entry.defaulted));
  assert.ok(nation.dilemmaLog.length <= DILEMMA_TIMING.memory);
  assert.equal(new Set(nation.dilemmaLog.map(entry => entry.key)).size, nation.dilemmaLog.length);
  assert.ok(world.news.some(entry => /take its course/.test(entry.message)));
});

test('every default is mild and every era has matters to decide', () => {
  for (const definition of DILEMMAS) {
    assert.ok(definition.hours >= 8 && definition.hours <= 24, definition.id);
    assert.ok(definition.options.length >= 2 && definition.options.length <= 3, definition.id);
    const fallbacks = definition.options.filter(option => option.fallback);
    assert.equal(fallbacks.length, 1, definition.id);
    const [{ cost, influence, happiness, approval, legislature, treasury = 0, boost: lasting = {} }] = fallbacks;
    assert.ok(!cost && !influence && !happiness && !approval && !legislature, definition.id);
    assert.ok(treasury >= 0 && treasury <= .25, definition.id);
    assert.ok((lasting.days ?? 0) <= 2, definition.id);
    assert.ok(Math.abs(lasting.income ?? 0) <= .02, definition.id);
    assert.ok(Math.abs(lasting.happiness ?? 0) <= 2 && Math.abs(lasting.approval ?? 0) <= 2, definition.id);
  }
  for (let year = 1800; year <= 2100; year += 1) {
    const available = DILEMMAS.filter(({ years: [from, to] }) => year >= from && year <= to);
    assert.ok(available.length >= 3, `${year} offers ${available.length}`);
  }
});

test('the matters offered follow the game year', () => {
  for (const year of [1815, 1914, 2024]) {
    const { world, nation } = claimed(year, Object.keys(makeWorld(year, now).nations)[0]);
    advanceWorld(world, now + 13 * HOUR);
    const definition = DILEMMAS.find(entry => entry.id === nation.dilemma.key);
    const gameYear = year + 1;
    assert.ok(definition.years[0] <= gameYear && definition.years[1] >= year, `${definition.id} in ${year}`);
  }
});

test('a decision charges days of income and applies lasting effects', () => {
  const { world, nation } = claimed();
  openDilemma(world, nation, 'pandemic');
  nation.treasury = economyBasis(nation) * 10;
  nation.happiness = 50;
  const view = dilemma(world);
  assert.equal(view.expiresAt, now + 12 * HOUR);
  assert.equal(view.options[0].cost, economyBasis(nation) * 2);
  run(world, 'decideDilemma', { dilemma: view.id, option: 'vaccines' });
  assert.equal(nation.treasury, economyBasis(nation) * 8);
  assert.equal(boost(nation, 'happiness'), 3);
  assert.equal(nation.dilemma, undefined);
  assert.equal(nation.dilemmaLog.at(-1).defaulted, false);
  assert.equal(viewWorld(world, player).features.dilemmas.last.label, 'Fund vaccines and clinics');
  advanceWorld(world, now + DILEMMA_TIMING.cooldown - MINUTE);
  assert.equal(nation.dilemma, undefined);
  advanceWorld(world, now + 8 * 2 * HOUR + MINUTE);
  assert.equal(boost(nation, 'happiness'), 0);
});

test('the same choice costs a small country the same days of income', () => {
  const { world, nation } = claimed(2026, 'palau');
  openDilemma(world, nation, 'floods');
  assert.equal(dilemma(world).options[0].cost, Math.round(economyBasis(nation) * 1.25));
});

test('decisions are refused when stale, unaffordable, unknown or someone else’s', () => {
  const { world, nation } = claimed();
  assert.throws(() => run(world, 'decideDilemma', { dilemma: 'x', option: 'y' }), /no decision/);
  openDilemma(world, nation, 'scandal');
  const { id } = nation.dilemma;
  assert.throws(() => run(world, 'decideDilemma', { dilemma: 'other', option: 'dismiss' }), /already passed/);
  assert.throws(() => run(world, 'decideDilemma', { dilemma: id, option: 'nothing' }), /offered responses/);
  assert.throws(() => run(world, 'decideDilemma', { dilemma: id, option: '__proto__' }), /offered responses/);
  nation.influence = 2;
  assert.throws(() => run(world, 'decideDilemma', { dilemma: id, option: 'dismiss' }), /influence/);
  openDilemma(world, nation, 'floods');
  nation.treasury = 1;
  assert.throws(() => run(world, 'decideDilemma', { dilemma: nation.dilemma.id, option: 'relief' }), /treasury/);
  assert.equal(nation.treasury, 1);
  assert.throws(() => run(world, 'decideDilemma', { dilemma: nation.dilemma.id, option: 'local' }, now + 11 * HOUR), /closed/);
  assert.throws(() => run(world, 'decideDilemma', { dilemma: nation.dilemma.id, option: 'local' }, now, rival), /Claim a country/);
  run(world, 'claim', { country: 'china', leader: 'Other' }, now, rival);
  assert.throws(() => run(world, 'decideDilemma', { dilemma: nation.dilemma.id, option: 'local' }, now, rival), /no decision/);
});

test('a long offline gap settles the old matter and opens at most one answerable one', () => {
  const { world, nation } = claimed();
  openDilemma(world, nation, 'floods');
  const old = nation.dilemma.id;
  const back = now + 50 * HOUR;
  visit(world, back);
  assert.equal(nation.dilemmaLog.length, 1);
  assert.equal(nation.dilemmaLog[0].at, now + 10 * HOUR);
  assert.notEqual(nation.dilemma.id, old);
  assert.ok(nation.dilemma.expiresAt > back);
  assert.equal(boost(nation, 'happiness'), 0, 'a default that ran out while away leaves no boost');
  assert.ok(report(world).events.some(entry => entry.message.includes('take its course')));
  assert.ok(report(world).next[0].text.includes('before the window closes'));
});

test('faster clocks shorten the window in proportion', () => {
  const { world, nation } = claimed();
  mutate(world, { ...player, admin: true }, { worldId: world.id, type: 'setSpeed', speed: 24 }, now, () => 'pending');
  openDilemma(world, nation, 'pandemic');
  assert.equal(dilemma(world).expiresAt, now + 6 * HOUR);
});
