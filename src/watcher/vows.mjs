// Vows: one long aim at a time, for a large reward. Two or three are offered; the player takes one and has a few years.
//
// world.watcher.vows = [{ id, kind, text, pays, years, ... }]   on offer
// world.watcher.vow = { ...the one taken, from, until, share }  share is how much of it is done, 0 to 1
import { combatPower } from '../battle-units.mjs';
import { domesticTime } from '../clock.mjs';
import { isRunnable } from '../domestic.mjs';
import { GAME_DAY } from '../events.mjs';
import { neighboursOf } from '../geography.mjs';
import { faithName } from '../currents/faith.mjs';
import { plaguesNow, capital } from '../currents/health.mjs';
import { SYSTEMS } from '../currents/systems.mjs';
import { pick, stream } from '../seeded.mjs';
import { addPoints } from './acts.mjs';
import { levelAt } from './levels.mjs';
import { relationBetween } from './powers.mjs';

const YEAR = 365 * GAME_DAY;
const OFFER_LASTS = 120 * GAME_DAY;
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const lives = nation => nation?.life && isRunnable(nation);
const alive = world => Object.values(world.nations).filter(nation => lives(nation) && nation.population > 2e6 && !nation.occupiedBy);

// `done` returns how much of the vow is kept, 1 when it is, or null when it cannot be kept any more.
const KINDS = {
  raise: {
    from: 1,
    find(world, next) {
      const nation = pick(alive(world).filter(item => item.life.prosperity < 36), next());
      return nation && { nation: nation.id, goal: Math.round(nation.life.prosperity + 26), start: Math.round(nation.life.prosperity), pays: 160, years: 3, text: `Lift ${nation.name} out of poverty` };
    },
    done: (world, vow) => { const nation = world.nations[vow.nation]; return nation.life ? (nation.life.prosperity - vow.start) / (vow.goal - vow.start) : null; },
  },
  might: {
    from: 1,
    find(world, next) {
      const nation = pick(alive(world), next());
      if (!nation) return null;
      const start = Math.round(combatPower(nation));
      const goal = Math.max(start + 18, Math.round(start * 1.35));
      return { nation: nation.id, start, goal, pays: 180, years: 3, text: `Raise ${nation.name}’s military strength to ${goal}` };
    },
    done: (world, vow) => { const nation = world.nations[vow.nation]; return nation?.life ? (combatPower(nation) - vow.start) / Math.max(1, vow.goal - vow.start) : null; },
  },
  friends: {
    from: 1,
    find(world, next) {
      const nation = pick(alive(world), next());
      const other = nation && neighboursOf(world, nation).find(item => lives(item) && relationBetween(world, nation.id, item.id)?.status === 'rival' && !relationBetween(world, nation.id, item.id).historical);
      return other && { nation: nation.id, other: other.id, pays: 140, years: 2, text: `Make allies of ${nation.name} and ${other.name}, who hate each other` };
    },
    done: (world, vow) => { if (!world.nations[vow.nation].life || !world.nations[vow.other].life) return null; const status = relationBetween(world, vow.nation, vow.other)?.status; return status === 'allied' ? 1 : status === 'rival' ? 0 : .5; },
  },
  conquer: {
    from: 2,
    find(world, next) {
      const nation = pick(alive(world), next());
      const other = nation && neighboursOf(world, nation).find(item => lives(item) && !item.occupiedBy && relationBetween(world, nation.id, item.id)?.status !== 'allied');
      return other && { nation: nation.id, other: other.id, pays: 240, years: 3, text: `See ${nation.name} defeat ${other.name} and take its land` };
    },
    done(world, vow) {
      const nation = world.nations[vow.nation];
      const other = world.nations[vow.other];
      if (!nation?.life || !other) return null;
      if (other.occupiedBy === vow.nation || other.gone === vow.nation || other.territoryHoldings?.includes(vow.nation)) return 1;
      const war = world.wars.find(item => item.status !== 'ended' && ((item.attackers.includes(vow.nation) && item.defenders.includes(vow.other)) || (item.defenders.includes(vow.nation) && item.attackers.includes(vow.other))));
      if (!war) return relationBetween(world, vow.nation, vow.other)?.status === 'rival' ? .2 : 0;
      const push = war.attackers.includes(vow.nation) ? (war.progress ?? 0) - (war.defenseProgress ?? 0) : (war.defenseProgress ?? 0) - (war.progress ?? 0);
      return Math.max(.25, Math.min(.95, .45 + push * .5));
    },
  },
  calm: {
    from: 2,
    find: () => ({ pays: 240, years: 5, days: 0, text: 'See the whole world at peace for thirty days' }),
    daily(world, vow) { vow.days = world.wars.some(war => war.status !== 'ended') ? 0 : vow.days + 1; vow.best = Math.max(vow.best ?? 0, vow.days); },
    done: (world, vow) => vow.days / 30,
  },
  dance: {
    from: 4,
    find(world, next) {
      const nation = pick(alive(world).filter(item => (item.life.pride?.level ?? 0) < 45), next());
      return nation && world.startYear >= 1960 ? { nation: nation.id, pays: 220, years: 4, start: nation.life.pride.level, text: `Make ${nation.name} the Gayest Nation on Earth` } : null;
    },
    done: (world, vow) => { const nation = world.nations[vow.nation]; return !nation.life ? null : world.gayest?.nation === nation.id ? 1 : Math.min(.95, (nation.life.pride.level - vow.start) / (100 - vow.start)); },
  },
  heal: {
    from: 5,
    find(world) { const plague = plaguesNow(world).find(item => item.reached >= 3 && item.cure < .4); return plague ? { plague: plague.id, pays: 200, years: 1, start: plague.cure, text: `Bring ${capital(plague.name)} to an end within the year` } : null; },
    done: (world, vow) => { const plague = world.plagues.find(item => item.id === vow.plague); return !plague || plague.over ? 1 : Math.min(.95, (plague.cure - vow.start) / (1 - vow.start)); },
  },
  faith: {
    from: 6,
    find(world, next) {
      const led = {};
      for (const nation of alive(world)) led[nation.life.faith.top] = (led[nation.life.faith.top] ?? 0) + 1;
      const faith = pick(['newfaith', 'buddhism', 'traditional', 'judaism', 'hinduism', 'none', 'islam', 'christianity'].filter(id => (led[id] ?? 0) < 45), next());
      return faith && { faith, start: led[faith] ?? 0, goal: (led[faith] ?? 0) + 4, pays: 260, years: 5, text: `Win four more countries for ${faith === 'none' ? 'unbelief' : faithName(world, faith)}` };
    },
    done: (world, vow) => (Object.values(world.nations).filter(nation => nation.life?.faith?.top === vow.faith).length - vow.start) / (vow.goal - vow.start),
  },
  crown: {
    from: 10,
    find(world, next) {
      const nation = pick(alive(world), next());
      const to = nation && pick(Object.keys(SYSTEMS).filter(id => id !== nation.government), next());
      return nation && { nation: nation.id, to, pays: 280, years: 4, text: `Turn ${nation.name} into ${SYSTEMS[to]}` };
    },
    done: (world, vow) => { const nation = world.nations[vow.nation]; return !nation.life ? null : nation.government === vow.to ? 1 : nation.life.movement?.to === vow.to ? nation.life.movement.stage * .25 : 0; },
  },
};

export function takeVow(world, id, real) {
  const { watcher } = world;
  if (watcher.vow) throw new Error('You have made one vow already. Keep it or break it.');
  const vow = (watcher.vows ?? []).find(item => item.id === id);
  if (!vow) throw new Error('That is no longer yours to promise.');
  const now = domesticTime(world, real);
  watcher.vow = { ...vow, from: now, until: now + vow.years * YEAR, share: 0 };
  watcher.vows = [];
}
export function breakVow(world) {
  if (!world.watcher.vow) throw new Error('You have made no vow.');
  world.watcher.vow = null;
  world.watcher.vowsAt = domesticTime(world, world.lastTick) + 60 * GAME_DAY;
}

// Once a game day.
export function tendVow(world, day, real, emit) {
  const { watcher } = world;
  const now = domesticTime(world, real);
  const { vow } = watcher;
  if (vow) {
    KINDS[vow.kind].daily?.(world, vow);
    const share = KINDS[vow.kind].done(world, vow);
    if (share !== null && share < 1 && vow.until > now) { vow.share = Math.round(clamp(share) * 100) / 100; return; }
    watcher.vow = null;
    watcher.vowsAt = now + 30 * GAME_DAY;
    const kept = share >= 1;
    watcher.lastVow = { text: vow.text, kept, pays: kept ? vow.pays : 0, at: real };
    if (kept) {
      watcher.god.influence += vow.pays;
      watcher.keptVows = (watcher.keptVows ?? 0) + 1;
      addPoints(world, watcher.god, vow.pays * .8);
      emit('divine', `${vow.text}. It is done.`, { type: 'vow-kept', level: 'story', nations: [vow.nation, vow.other].filter(Boolean), at: real, god: 'you', why: 'You made a vow, and kept it.' });
    }
    return;
  }
  watcher.vows = (watcher.vows ?? []).filter(item => item.expires > now && valid(world, item));
  if (watcher.vows.length || (watcher.vowsAt ?? 0) > now) return;
  const next = stream(`${world.id}:vows:${day}`);
  const { level } = levelAt(watcher.god.points);
  const kinds = Object.keys(KINDS).filter(kind => KINDS[kind].from <= level).sort((a, b) => order(world, day, a) - order(world, day, b));
  for (const kind of kinds) {
    if (watcher.vows.length >= 3) break;
    const found = KINDS[kind].find(world, next);
    if (found) watcher.vows.push({ id: `vow-${watcher.sequence = (watcher.sequence ?? 0) + 1}`, kind, ...found, expires: now + OFFER_LASTS });
  }
}
const order = (world, day, kind) => stream(`${world.id}:vow:${day}:${kind}`)();
const valid = (world, vow) => { const share = KINDS[vow.kind].done(world, { days: 0, ...vow }); return share !== null && share < 1; };

export const viewVows = (world, toReal) => ({
  vow: world.watcher.vow ? { id: world.watcher.vow.id, text: world.watcher.vow.text, pays: world.watcher.vow.pays, share: world.watcher.vow.share, until: toReal(world.watcher.vow.until), nation: world.watcher.vow.nation ?? null } : null,
  vows: (world.watcher.vows ?? []).map(({ id, text, pays, years, nation }) => ({ id, text, pays, years, nation: nation ?? null })), lastVow: world.watcher.lastVow ?? null, kept: world.watcher.keptVows ?? 0,
});
