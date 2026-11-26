// Legacy prestige. A finished term, or four game years without an election, turns what a government achieved into
// points for the player. Points buy permanent doctrines that follow the player to any country they later hold.
//
// Farming is prevented by paying for time served: every part of an award is proportional to the time covered, or capped
// in proportion to it, so splitting a term (snap elections) never pays more. Leaving a country forfeits the open term.
import { clearBoost, setBoost } from '../boosts.mjs';
import { domesticTime } from '../clock.mjs';
import { economyBasis } from '../domestic.mjs';

const GAME_DAY = 7_200_000;
export const LEGACY_RULES = Object.freeze({
  termYears: 4,
  maxWeight: 1.25,
  // A government that holds elections is only reviewed without one if its term somehow runs this long.
  electoralLimitYears: 6,
  costPerLevel: 4,
  history: 8,
});
const TERM = LEGACY_RULES.termYears * 365.25 * GAME_DAY;

export const DOCTRINES = Object.freeze([
  { id: 'prosperity', name: 'Open economy', levels: 3, boost: { income: 0.03 }, effect: '+3% daily income' },
  { id: 'civic', name: 'Civic trust', levels: 3, boost: { happiness: 2, approval: 2 }, effect: '+2 happiness and approval baselines' },
  { id: 'statecraft', name: 'Statecraft', levels: 3, boost: { influence: 0.1 }, effect: '+0.1 influence per game day' },
  { id: 'science', name: 'Learned society', levels: 3, boost: { research: 0.04 }, effect: '4% faster research' },
  { id: 'works', name: 'Public works', levels: 3, boost: { build: 0.04 }, effect: '4% faster construction' },
  { id: 'command', name: 'General staff', levels: 3, boost: { combat: 0.03 }, effect: '+3% combat power' },
  { id: 'security', name: 'Security service', levels: 3, boost: { counterIntel: 5 }, effect: '+5 points against hostile espionage' },
  { id: 'planning', name: 'Long-range planning', levels: 2, boost: { queueSlots: 1 }, effect: '+1 build and research queue slot' },
]);

export const doctrineCost = level => LEGACY_RULES.costPerLevel * (level + 1);

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const tenth = value => Math.round(value * 10) / 10;
const emptyRecord = () => ({ points: 0, total: 0, carry: 0, doctrines: {}, history: [] });

function recordOf(world, userId) {
  return world.players[userId]?.legacy ?? emptyRecord();
}

function ownRecord(world, userId) {
  const player = world.players[userId] ??= {};
  return player.legacy ??= emptyRecord();
}

// Income without the acts in force, so that passing and replacing laws does not count as growth.
export function development(nation, income = nation.income) {
  return Number(income) - Object.values(nation.statutes ?? {}).reduce((sum, delta) => sum + delta, 0);
}

export const atWar = (world, id) => world.wars.some(war => war.status !== 'ended' && (war.attackers.includes(id) || war.defenders.includes(id)));

// Treaties made in play. Pacts inherited from the starting year are not an achievement.
export function treatyCounts(world, id) {
  let alliances = 0;
  let historical = 0;
  for (const entry of Object.values(world.relations ?? {})) {
    if (entry.status !== 'allied' || !entry.countries.includes(id)) continue;
    if (entry.historical) historical += 1;
    else alliances += 1;
  }
  const trade = Object.values(world.economicPacts ?? {}).filter(entry => entry.status === 'active' && entry.countries.includes(id)).length;
  return { alliances, historical, trade };
}

// What a finished war is worth to one participant: 0 for a loss or a war that never reached the field.
export function warValue(world, war, id) {
  const side = war.attackers.includes(id) ? 'attackers' : war.defenders.includes(id) ? 'defenders' : null;
  if (!side || !(war.battleDays >= 1)) return 0;
  const value = war.result === side ? 3
    : war.result !== 'peace' ? 0
      : war.settlement?.side === side ? 2
        : side === 'defenders' && !war.settlement ? 1.5 : 0;
  if (!value) return 0;
  const foe = world.nations[side === 'attackers' ? war.defender : war.attacker];
  const ratio = Math.sqrt(economyBasis(foe) / (economyBasis(world.nations[id]) || 1));
  const principal = war.attacker === id || war.defender === id;
  return value * clamp(ratio || 0.25, 0.25, 1.25) * (principal ? 1 : 0.5);
}

// Adds the value of wars that ended since the state last looked, and remembers how far it has read.
export function collectWars(world, nation, state, key, until = Infinity) {
  let newest = state.warsSeen;
  for (const war of world.wars) {
    if (war.status !== 'ended' || !(war.endedAt > state.warsSeen) || war.endedAt > until) continue;
    state[key] += warValue(world, war, nation.id);
    newest = Math.max(newest, war.endedAt);
  }
  state.warsSeen = newest;
}

function newPeriod(nation, start, seen, warsSeen) {
  return { start, seen, base: development(nation), days: 0, approval: 0, treaties: 0, peace: 0, warBank: 0, warsSeen };
}

// A running campaign gets credit for the time its current governments have already served.
function seedPeriod(nation, seen, warsSeen) {
  const served = (nation.termLog ?? []).filter(entry => entry.owner === nation.owner).map(entry => entry.officeSince);
  return newPeriod(nation, Math.min(nation.officeSince, ...served), seen, warsSeen);
}

function snapshot(world, nation, approval = nation.approval) {
  const { alliances, trade } = treatyCounts(world, nation.id);
  return { approval, treaties: alliances + trade, war: atWar(world, nation.id) };
}

function track(period, until, now) {
  const days = (until - period.seen) / GAME_DAY;
  if (!(days > 0)) return;
  period.days += days;
  period.approval += now.approval * days;
  period.treaties += now.treaties * days;
  period.peace += now.war ? 0 : days;
  period.seen = until;
}

function assess(period, from, at, dev, now) {
  const weight = clamp((at - from) / TERM, 0, LEGACY_RULES.maxWeight);
  const average = (key, fallback) => period.days > 0 ? period[key] / period.days : fallback;
  const growth = period.base > 0 ? Math.max(0, dev / period.base - 1) : 0;
  const parts = {
    growth: Math.min(6 * weight, 12 * growth),
    approval: weight * clamp(average('approval', now.approval), 0, 100) / 20,
    treaties: weight * Math.min(4, average('treaties', now.treaties) / 2),
    peace: weight * 2 * average('peace', now.war ? 0 : 1),
    wars: Math.min(period.warBank, 5 * weight),
  };
  return { parts, total: Object.values(parts).reduce((sum, value) => sum + value, 0) };
}

function close(world, nation, { at, from, dev, outcome, leader, now }, ctx) {
  const period = nation.legacyPeriod;
  const { parts, total } = assess(period, from, at, dev, now);
  const record = ownRecord(world, nation.owner);
  record.total += total;
  record.carry += total;
  const points = Math.floor(record.carry + 1e-9);
  record.carry -= points;
  record.points += points;
  record.history = [{
    at: ctx.toReal(at), country: nation.name, leader, outcome, points,
    parts: Object.fromEntries(Object.entries(parts).map(([key, value]) => [key, tenth(value)])),
  }, ...record.history].slice(0, LEGACY_RULES.history);
  nation.legacyPeriod = {
    ...newPeriod(nation, at, at, period.warsSeen),
    base: Math.max(period.base, dev), warBank: period.warBank - parts.wars,
  };
  if (points) ctx.emit?.('legacy', `${leader}’s government of ${nation.name} added ${points} legacy point${points === 1 ? '' : 's'}.`);
}

function closeFinishedTerms(world, nation, ctx) {
  const finished = (nation.termLog ?? [])
    .filter(entry => entry.owner === nation.owner && entry.at <= ctx.virtualNow)
    .sort((a, b) => a.at - b.at);
  for (const entry of finished) {
    const period = nation.legacyPeriod;
    if (entry.at <= period.start) continue;
    const now = snapshot(world, nation, entry.approval);
    track(period, entry.at, now);
    close(world, nation, {
      at: entry.at, from: Math.max(period.start, entry.officeSince), dev: development(nation, entry.income),
      outcome: entry.outcome, leader: entry.leader, now,
    }, ctx);
  }
  const period = nation.legacyPeriod;
  period.start = Math.max(period.start, nation.officeSince);
}

const holdsElections = nation => Boolean(nation.democratic && nation.nextElectionAt);
const reviewSpan = nation => holdsElections(nation) ? LEGACY_RULES.electoralLimitYears / LEGACY_RULES.termYears * TERM : TERM;

function settle(world, nation, ctx) {
  nation.legacyPeriod ??= seedPeriod(nation, ctx.domesticFrom, ctx.from);
  collectWars(world, nation, nation.legacyPeriod, 'warBank');
  closeFinishedTerms(world, nation, ctx);
  if (!ctx.active(nation)) {
    nation.legacyPeriod.seen = Math.max(nation.legacyPeriod.seen, ctx.domesticTo);
    return;
  }
  const span = reviewSpan(nation);
  while (ctx.domesticTo - nation.legacyPeriod.start >= span) {
    const period = nation.legacyPeriod;
    const at = period.start + span;
    const now = snapshot(world, nation);
    track(period, at, now);
    close(world, nation, { at, from: period.start, dev: development(nation), outcome: 'review', leader: nation.leader, now }, ctx);
  }
  track(nation.legacyPeriod, ctx.domesticTo, snapshot(world, nation));
}

// What the open term would add if it ended now.
export function pendingLegacy(world, nation, virtualNow) {
  const period = nation.legacyPeriod;
  if (!period) return { parts: {}, total: 0 };
  return assess(period, period.start, Math.max(period.start, virtualNow), development(nation), snapshot(world, nation));
}

// Banked and still open legacy together. Closing a term moves value between the two without adding any.
export function legacyValue(world, nation, virtualNow) {
  return recordOf(world, nation.owner).total + pendingLegacy(world, nation, virtualNow).total;
}

function syncDoctrines(world, nation) {
  const levels = recordOf(world, nation.owner).doctrines;
  const values = {};
  for (const doctrine of DOCTRINES) {
    const level = levels[doctrine.id] ?? 0;
    if (!level) continue;
    for (const [key, amount] of Object.entries(doctrine.boost)) values[key] = Math.round(((values[key] ?? 0) + amount * level) * 1000) / 1000;
  }
  const current = nation.boosts?.legacy;
  if (!Object.keys(values).length) {
    if (!current) return false;
    clearBoost(nation, 'legacy');
    return true;
  }
  if (current && Object.keys(values).every(key => current[key] === values[key])) return false;
  setBoost(nation, 'legacy', values, { label: 'Legacy doctrines' });
  return true;
}

export default {
  id: 'legacy',
  actions: {
    adoptDoctrine(world, nation, action) {
      const doctrine = DOCTRINES.find(entry => entry.id === action.doctrine);
      if (!doctrine) throw new Error('Choose a doctrine.');
      const held = recordOf(world, nation.owner);
      const level = held.doctrines[doctrine.id] ?? 0;
      if (level >= doctrine.levels) throw new Error(`${doctrine.name} is already at its highest level.`);
      const cost = doctrineCost(level);
      if (held.points < cost) throw new Error(`You need ${cost} legacy points for that doctrine.`);
      const record = ownRecord(world, nation.owner);
      record.points -= cost;
      record.doctrines = { ...record.doctrines, [doctrine.id]: level + 1 };
      syncDoctrines(world, nation);
    },
  },
  upgrade(world) {
    let changed = false;
    for (const nation of Object.values(world.nations)) {
      if (!nation.owner) {
        if (nation.legacyPeriod || nation.termLog) {
          delete nation.legacyPeriod;
          delete nation.termLog;
          changed = true;
        }
        continue;
      }
      // Terms served by an earlier player are not this player's business.
      if (nation.termLog?.some(entry => entry.owner !== nation.owner)) {
        nation.termLog = nation.termLog.filter(entry => entry.owner === nation.owner);
        changed = true;
      }
      if (!nation.legacyPeriod) {
        nation.legacyPeriod = seedPeriod(nation, domesticTime(world, world.lastTick), world.lastTick);
        changed = true;
      }
      changed = syncDoctrines(world, nation) || changed;
    }
    return changed;
  },
  advance(world, ctx) {
    for (const nation of Object.values(world.nations)) {
      if (!nation.owner) continue;
      settle(world, nation, ctx);
      syncDoctrines(world, nation);
    }
  },
  claim(world, nation, ctx) {
    delete nation.termLog;
    nation.legacyPeriod = newPeriod(nation, ctx.virtualNow, ctx.virtualNow, ctx.now);
    syncDoctrines(world, nation);
  },
  release(world, nation, ctx) {
    // A term that has already ended is still paid. The open one is forfeited.
    if (nation.legacyPeriod) {
      collectWars(world, nation, nation.legacyPeriod, 'warBank');
      closeFinishedTerms(world, nation, ctx);
    }
    clearBoost(nation, 'legacy');
    delete nation.legacyPeriod;
    delete nation.termLog;
  },
  view(world, nation, ctx) {
    if (!nation?.owner) return null;
    const { points, total, doctrines, history } = recordOf(world, nation.owner);
    const pending = pendingLegacy(world, nation, ctx.virtualNow);
    const electoral = holdsElections(nation);
    const start = nation.legacyPeriod?.start ?? nation.officeSince;
    return {
      points, earned: Math.floor(total + 1e-9), doctrines, history, electoral,
      nextAt: ctx.toReal(electoral ? nation.nextElectionAt : start + TERM),
      pending: {
        total: tenth(pending.total),
        parts: Object.fromEntries(Object.entries(pending.parts).map(([key, value]) => [key, tenth(value)])),
      },
    };
  },
};
