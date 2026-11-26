import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, makeWorld, mutate, viewWorld } from '../src/world.mjs';
import { upgradeFeatures } from '../src/features.mjs';
import { boost } from '../src/boosts.mjs';
import { incomeBreakdown } from '../src/domestic.mjs';
import { DOCTRINES, doctrineCost, warValue } from '../src/features/legacy.mjs';
import { SEASON_RULES } from '../src/features/seasons.mjs';

const now = Date.UTC(2026, 0, 2);
const DAY = 86_400_000;
// One game year is a little over thirty real days at the default 12x clock.
const YEAR = 365.25 * 7_200_000;
const first = { id: 'secret-user-one', email: 'one@example.test' };
const second = { id: 'secret-user-two', email: 'two@example.test' };
const usa = 'united-states-of-america';

const run = (world, user, type, fields = {}, at = world.lastTick) =>
  mutate(world, user, { worldId: world.id, type, ...fields }, at, () => 'pending');
const claim = (world, user, country, at = world.lastTick) => {
  run(world, user, 'claim', { country, leader: `Leader of ${country}`, confirm: true }, at);
  return world.nations[country];
};
const legacyOf = (world, user = first) => world.players[user.id]?.legacy ?? { points: 0, total: 0, history: [], doctrines: {} };
const view = (world, user = first) => viewWorld(world, user).features;

// Players check in every few days, which keeps their countries.
function advance(world, to, stride = 5 * DAY) {
  while (world.lastTick < to) {
    const at = Math.min(to, world.lastTick + stride);
    for (const nation of Object.values(world.nations)) if (nation.owner) nation.lastSeen = at;
    advanceWorld(world, at);
  }
}

// Election and legislature rolls always succeed, so two runs can be compared.
function lucky(t) {
  t.mock.method(Math, 'random', () => 0);
}

function claimed(country = usa) {
  const world = makeWorld(2026, now);
  const nation = claim(world, first, country, now);
  return { world, nation };
}

test('a term that ends in defeat adds legacy and starts a new chapter', () => {
  const { world, nation } = claimed();
  advance(world, now + 25 * DAY);
  assert.equal(legacyOf(world).total, 0);
  const pending = view(world).legacy.pending.total;
  assert.ok(pending > 0, 'the open chapter shows what it is building');
  advance(world, now + 35 * DAY);
  assert.ok(legacyOf(world).total > 2, 'the first game year already pays');
  advance(world, now + 125 * DAY);
  const record = legacyOf(world);
  assert.deepEqual(record.history.map(entry => entry.outcome), ['defeated', 'review', 'review', 'review']);
  assert.ok(record.points >= doctrineCost(0), `a full term buys a first doctrine, got ${record.points}`);
  assert.equal(nation.owner, first.id);
  assert.ok(nation.legacyPeriod.start > now + 100 * DAY);
});

test('re-election pays the term as well', t => {
  lucky(t);
  const { world, nation } = claimed('united-kingdom');
  run(world, first, 'campaign');
  advance(world, now + 155 * DAY);
  assert.equal(nation.termLog[0].outcome, 'reelected');
  assert.equal(legacyOf(world).history[0].outcome, 'reelected');
  assert.ok(legacyOf(world).points > 0);
});

test('snap elections never pay more than serving the same time in one term', t => {
  lucky(t);
  const quiet = claimed('united-kingdom');
  const snapping = claimed('united-kingdom');
  for (let round = 1; round <= 12; round += 1) {
    const at = now + round * 10 * DAY;
    advance(quiet.world, at);
    advance(snapping.world, at);
    snapping.nation.influence = 500;
    run(snapping.world, first, 'snapElection', {}, at);
    run(snapping.world, first, 'snapElection', {}, at);
  }
  const end = now + 121 * DAY;
  advance(quiet.world, end);
  advance(snapping.world, end);
  const value = ({ world }) => legacyOf(world).total + view(world).legacy.pending.total;
  assert.ok(legacyOf(snapping.world).history.length > 1);
  assert.ok(value(snapping) <= value(quiet) + .2, `${value(snapping)} against ${value(quiet)}`);
});

test('a chapter closes every game year, also after catch-up', () => {
  const { world, nation } = claimed('saudi-arabia');
  assert.equal(nation.nextElectionAt, null);
  assert.equal(view(world).legacy.nextAt, now + YEAR);
  const end = now + 100 * DAY;
  nation.lastSeen = end;
  advanceWorld(world, end);
  const { history, total } = legacyOf(world);
  assert.deepEqual(history.map(entry => entry.outcome), ['review', 'review', 'review']);
  assert.ok(total > 5);
  assert.equal(nation.owner, first.id);
});

test('the next chapter date is the review or an earlier election', () => {
  const { world, nation } = claimed();
  assert.equal(view(world).legacy.nextAt, now + YEAR);
  assert.equal(view(world).legacy.electionFirst, false);
  nation.nextElectionAt = now + YEAR / 2;
  assert.equal(view(world).legacy.nextAt, now + YEAR / 2);
  assert.equal(view(world).legacy.electionFirst, true);
});

test('leaving a country forfeits the open term, so releasing and reclaiming earns nothing', () => {
  const { world } = claimed();
  let at = now;
  for (let round = 0; round < 8; round += 1) {
    at += 5 * DAY;
    advance(world, at);
    run(world, first, 'release', { confirm: true });
    claim(world, first, round % 2 ? usa : 'palau');
  }
  assert.equal(legacyOf(world).total, 0);
  assert.equal(legacyOf(world).points, 0);
  assert.ok(view(world).legacy.pending.total < .2);
  assert.equal(world.nations.palau.legacyPeriod, undefined);
});

test('a finished term is paid even if the country is left before the next tick', t => {
  lucky(t);
  const { world, nation } = claimed('united-kingdom');
  advance(world, now + 60 * DAY);
  nation.influence = 100;
  run(world, first, 'snapElection');
  run(world, first, 'release', { confirm: true });
  assert.ok(legacyOf(world).total > 1);
  assert.equal(nation.termLog, undefined);
});

test('inactivity pays finished terms and drops the unfinished one', () => {
  const { world, nation } = claimed('saudi-arabia');
  advance(world, now + 120 * DAY);
  advanceWorld(world, now + 140 * DAY);
  assert.equal(nation.owner, null);
  assert.deepEqual(legacyOf(world).history.map(entry => entry.outcome), ['review', 'review', 'review', 'review']);
  assert.equal(nation.legacyPeriod, undefined);
  assert.equal(nation.seasonRun, undefined);
});

test('doctrines cost points, stop at their top level and follow the player between countries', () => {
  const { world, nation } = claimed('palau');
  assert.throws(() => run(world, first, 'adoptDoctrine', { doctrine: 'nothing' }), /Choose a doctrine/);
  assert.throws(() => run(world, first, 'adoptDoctrine', { doctrine: 'prosperity' }), /4 legacy points/);
  assert.equal(nation.boosts?.legacy, undefined);
  world.players[first.id].legacy = { points: 100, total: 100, carry: 0, doctrines: {}, history: [] };
  const income = incomeBreakdown(nation, world).effective;
  for (let level = 0; level < 3; level += 1) run(world, first, 'adoptDoctrine', { doctrine: 'prosperity' });
  assert.throws(() => run(world, first, 'adoptDoctrine', { doctrine: 'prosperity' }), /highest level/);
  run(world, first, 'adoptDoctrine', { doctrine: 'security' });
  assert.equal(legacyOf(world).points, 100 - 4 - 8 - 12 - 4);
  assert.equal(boost(nation, 'income'), .09);
  assert.equal(nation.boosts.legacy.until, null);
  assert.ok(incomeBreakdown(nation, world).effective > income);

  const next = claim(world, first, usa);
  assert.equal(nation.boosts.legacy, undefined);
  assert.equal(boost(next, 'income'), .09);
  assert.equal(boost(next, 'counterIntel'), 5);
  run(world, first, 'release', { confirm: true });
  assert.equal(next.boosts.legacy, undefined);
  const successor = claim(world, second, usa);
  assert.equal(successor.boosts?.legacy, undefined);
  assert.ok(DOCTRINES.every(doctrine => doctrine.levels <= 3));
});

test('only fought and successful wars count, and a weak opponent counts for less', () => {
  const world = makeWorld(2026, now);
  const war = (attacker, defender, extra) => ({ attacker, defender, attackers: [attacker], defenders: [defender], battleDays: 3, ...extra });
  const strong = warValue(world, war('palau', usa, { result: 'attackers' }), 'palau');
  const weak = warValue(world, war(usa, 'palau', { result: 'attackers' }), usa);
  assert.ok(strong > weak && weak > 0);
  assert.equal(warValue(world, war(usa, 'china', { result: 'attackers', battleDays: 0 }), usa), 0);
  assert.equal(warValue(world, war(usa, 'china', { result: 'attackers' }), 'china'), 0);
  assert.ok(warValue(world, war(usa, 'china', { result: 'peace' }), 'china') > 0);
  assert.equal(warValue(world, war(usa, 'china', { result: 'peace' }), usa), 0);
  assert.equal(warValue(world, war(usa, 'china', { result: 'peace', settlement: { side: 'attackers', count: 1 } }), 'china'), 0);
});

test('a running campaign is upgraded without touching claims or treasuries', () => {
  const { world, nation } = claimed();
  delete world.season;
  delete nation.legacyPeriod;
  delete nation.seasonRun;
  nation.officeSince -= 10 * DAY;
  nation.termLog = [{ at: now - DAY, outcome: 'removed', owner: 'secret-user-old', officeSince: now - 20 * DAY, leader: 'Old', approval: 50, happiness: 50, income: 1 }];
  const { treasury, happiness } = nation;
  assert.equal(upgradeFeatures(world), true);
  assert.equal(upgradeFeatures(world), false);
  assert.deepEqual(nation.termLog, []);
  assert.equal(nation.owner, first.id);
  assert.equal(nation.treasury, treasury);
  assert.equal(nation.happiness, happiness);
  assert.equal(nation.boosts?.legacy, undefined);
  assert.equal(nation.legacyPeriod.start, nation.officeSince);
  assert.equal(world.season.number, 1);
  assert.ok(view(world).legacy.pending.total > 0, 'time already served counts');
});

test('advancing before any upgrade fills in missing state', () => {
  const { world, nation } = claimed();
  delete world.season;
  delete nation.legacyPeriod;
  delete nation.seasonRun;
  advance(world, now + DAY);
  assert.ok(nation.legacyPeriod && nation.seasonRun);
  assert.equal(world.season.number, 1);
});

test('a small peaceful country that improves itself can lead the season', () => {
  const world = makeWorld(2026, now);
  const small = claim(world, first, 'palau', now);
  claim(world, second, usa, now);
  for (let day = 0; day < 30; day += 2) {
    advance(world, now + day * DAY);
    small.treasury = small.income * 100;
    for (const project of ['infrastructure', 'defense', 'services']) {
      try { run(world, first, 'invest', { project }); } catch { /* both build slots are busy */ }
    }
  }
  advance(world, now + 30 * DAY);
  const seasons = view(world).seasons;
  assert.equal(seasons.board[0].country, small.name);
  assert.equal(seasons.you.rank, 1);
  const [leader, other] = seasons.board;
  assert.ok(leader.scores.prosperity > other.scores.prosperity);
});

test('standing hardly depends on size', () => {
  const world = makeWorld(2026, now);
  claim(world, first, 'palau', now);
  claim(world, second, usa, now);
  advance(world, now + 30 * DAY);
  const [leader, other] = view(world).seasons.board;
  assert.ok(other.total > leader.total * .75, `${other.total} against ${leader.total}`);
});

test('switching countries keeps only the best single government', () => {
  const { world } = claimed();
  advance(world, now + 20 * DAY);
  const before = view(world).seasons.you.total;
  assert.ok(before > 0);
  for (const [index, country] of ['palau', 'china', 'france', 'japan'].entries()) {
    claim(world, first, country);
    advance(world, now + (22 + index * 2) * DAY);
  }
  const seasons = view(world).seasons;
  assert.equal(seasons.players, 1);
  assert.equal(seasons.you.total, before);
  assert.equal(seasons.you.country, world.nations[usa].name);
  assert.ok(seasons.current.total < before);
  run(world, first, 'release', { confirm: true });
  assert.equal(viewWorld(world, second).features.seasons.board[0].total, before);
});

test('a season ending resets scores only', () => {
  const { world, nation } = claimed();
  world.players[first.id].legacy = { points: 20, total: 20, carry: 0, doctrines: {}, history: [] };
  run(world, first, 'adoptDoctrine', { doctrine: 'civic' });
  advance(world, now + 69 * DAY);
  const total = view(world).seasons.you.total;
  const treasury = nation.treasury;
  const wars = world.wars.length;
  const legacy = legacyOf(world).total;
  advance(world, now + SEASON_RULES.length);
  const seasons = view(world).seasons;
  assert.equal(seasons.number, 2);
  assert.equal(seasons.endsAt, now + 2 * SEASON_RULES.length);
  assert.equal(seasons.hall.length, 1);
  assert.equal(seasons.hall[0].number, 1);
  assert.ok(seasons.hall[0].champion.total >= total);
  assert.equal(seasons.current.total, 0);
  assert.equal(seasons.board.length, 0);
  assert.equal(nation.owner, first.id);
  assert.ok(nation.treasury >= treasury);
  assert.ok(world.wars.length >= wars);
  assert.ok(legacyOf(world).total >= legacy);
  assert.equal(legacyOf(world).doctrines.civic, 1);
  assert.equal(boost(nation, 'happiness'), 2);
  assert.ok(world.news.some(entry => entry.kind === 'season'));
});

test('a long silence rolls over several seasons and records only the ones played', () => {
  const { world, nation } = claimed();
  advance(world, now + 10 * DAY);
  advanceWorld(world, now + 3 * SEASON_RULES.length + DAY);
  assert.equal(nation.owner, null);
  assert.equal(world.season.number, 4);
  assert.ok(world.season.endsAt > world.lastTick);
  assert.equal(world.season.hall.length, 1);
  assert.equal(world.players[first.id].seasonBest, undefined);
});

test('views never carry user ids or emails', () => {
  const world = makeWorld(2026, now);
  claim(world, first, usa, now);
  claim(world, second, 'palau', now);
  advance(world, now + SEASON_RULES.length + 60 * DAY);
  for (const user of [first, second, null, { id: 'visitor', email: 'v@example.test' }]) {
    const features = viewWorld(world, user).features;
    const sent = JSON.stringify({ legacy: features.legacy, seasons: features.seasons });
    assert.doesNotMatch(sent, /secret-user|example\.test|userId/);
    if (!user || user.id === 'visitor') {
      assert.equal(features.legacy, null);
      assert.equal(features.seasons.you, null);
      assert.equal(features.seasons.current, null);
    }
  }
  assert.ok(world.season.hall.length);
});
