// Seasons score each player-led government on four tracks. A season ending resets scores only: countries, claims,
// wars and legacy carry on untouched.
//
// Standing (how well the country is doing) is earned over real time, and does not depend on size except for a small part
// of Power. Progress is measured from where the government began. A player's result is their single best government of
// the season, never a sum, so releasing, reclaiming and switching countries cannot add up to a better score.
import { militaryAvailability, combatPower } from '../battle-units.mjs';
import { domesticTime } from '../clock.mjs';
import { economyBasis, ECONOMY_RULES } from '../domestic.mjs';
import { atWar, collectWars, development, legacyValue, treatyCounts } from './legacy.mjs';

const DAY = 86_400_000;
export const SEASON_RULES = Object.freeze({
  length: 70 * DAY,
  // Progress counts in full once a government has been held this long, so late country-hopping pays little.
  settle: 14 * DAY,
  hall: 12,
  board: 10,
});
export const TRACKS = Object.freeze([
  { id: 'prosperity', name: 'Prosperity', how: 'Happiness and treasury reserves over the season (up to 100), plus income growth (up to 100: doubling income is worth 40, five times as much about 93).' },
  { id: 'power', name: 'Power', how: 'Force readiness, defense, technology and size over the season (up to 100), plus build-up and victories (up to 100).' },
  { id: 'diplomacy', name: 'Diplomacy', how: 'Alliances, trade agreements and peace over the season (up to 150). Sanctions against you count against it.' },
  { id: 'legacy', name: 'Legacy', how: '10 points for every legacy point your government builds up this season (up to 150).' },
]);

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const zeroes = () => Object.fromEntries(TRACKS.map(track => [track.id, 0]));
const sumOf = scores => TRACKS.reduce((sum, track) => sum + scores[track.id], 0);

function ensureSeason(world, at) {
  return world.season ??= { number: 1, startedAt: at, endsAt: at + SEASON_RULES.length, hall: [] };
}

function newRun(world, nation, since, seen) {
  return {
    since, seen, standing: { prosperity: 0, power: 0, diplomacy: 0 }, wars: 0, warsSeen: seen, scores: zeroes(),
    base: {
      dev: development(nation), defense: nation.defenseLevel ?? 0, factories: nation.factories ?? 0,
      tech: nation.techLevel ?? 0, legacy: legacyValue(world, nation, domesticTime(world, seen)),
    },
  };
}

function standingNow(world, nation, strongest) {
  const basis = economyBasis(nation);
  const reserve = basis > 0 ? clamp(nation.treasury / (basis * 30), 0, 1) : 0;
  const { alliances, historical, trade } = treatyCounts(world, nation.id);
  const sanctions = Object.values(world.sanctions ?? {}).filter(entry => entry.to === nation.id).length;
  return {
    prosperity: 0.6 * nation.happiness + 40 * reserve,
    power: 20 * clamp(combatPower(nation) / strongest, 0, 1) + 40 * militaryAvailability(nation) +
      25 * (nation.defenseLevel ?? 0) / ECONOMY_RULES.maxDefenseLevel + 15 * (nation.techLevel ?? 0) / 100,
    diplomacy: clamp(12 * Math.min(5, alliances) + 4 * Math.min(3, historical) + 12 * Math.min(5, trade) +
      (atWar(world, nation.id) ? 0 : 18) - 6 * sanctions, 0, 150),
  };
}

function score(world, nation, run, until) {
  const settled = clamp((until - run.since) / SEASON_RULES.settle, 0, 1);
  const { base, standing } = run;
  // Logarithmic, so early growth counts and compounding does not hit the ceiling within a few weeks.
  const growth = base.dev > 0 ? 40 * Math.log2(Math.max(1, development(nation) / base.dev)) : 0;
  const buildUp = 5 * ((nation.defenseLevel ?? 0) - base.defense) + ((nation.factories ?? 0) - base.factories) +
    ((nation.techLevel ?? 0) - base.tech) + 10 * run.wars;
  const legacy = legacyValue(world, nation, domesticTime(world, until)) - base.legacy;
  return {
    prosperity: Math.round(standing.prosperity + settled * clamp(growth, 0, 100)),
    power: Math.round(standing.power + settled * clamp(buildUp, 0, 100)),
    diplomacy: Math.round(standing.diplomacy),
    legacy: Math.round(clamp(10 * legacy, 0, 150)),
  };
}

function update(world, ctx, until) {
  const season = world.season;
  const held = Object.values(world.nations).filter(nation => nation.owner);
  if (!held.length) return;
  const strongest = Math.max(1, ...Object.values(world.nations).map(combatPower));
  for (const nation of held) {
    const run = nation.seasonRun ??= newRun(world, nation, ctx.from - SEASON_RULES.settle, ctx.from);
    collectWars(world, nation, run, 'wars', until);
    const elapsed = until - Math.max(run.seen, season.startedAt);
    if (elapsed > 0 && ctx.active(nation)) {
      const current = standingNow(world, nation, strongest);
      for (const key of Object.keys(run.standing)) run.standing[key] += current[key] * elapsed / SEASON_RULES.length;
    }
    run.seen = Math.max(run.seen, until);
    run.scores = score(world, nation, run, run.seen);
  }
}

// Each player's best government this season, highest first. Entries keep the user id for the server only.
function standings(world) {
  const held = new Map(Object.values(world.nations).filter(nation => nation.owner).map(nation => [nation.owner, nation]));
  const entries = [];
  for (const userId of new Set([...Object.keys(world.players), ...held.keys()])) {
    const banked = world.players[userId]?.seasonBest;
    let best = banked?.number === world.season.number ? banked : null;
    const nation = held.get(userId);
    const scores = nation?.seasonRun?.scores;
    if (scores && (!best || sumOf(scores) >= best.total)) {
      best = { scores, total: sumOf(scores), leader: nation.leader, country: nation.name };
    }
    if (best?.total > 0) entries.push({ userId, leader: best.leader, country: best.country, scores: best.scores, total: best.total });
  }
  return entries.sort((a, b) => b.total - a.total);
}

const publicEntry = ({ userId, ...entry }) => entry;

function trackLeaders(entries) {
  return Object.fromEntries(TRACKS.flatMap(({ id }) => {
    const top = entries.reduce((best, entry) => entry.scores[id] > (best?.scores[id] ?? 0) ? entry : best, null);
    return top ? [[id, { leader: top.leader, country: top.country, score: top.scores[id] }]] : [];
  }));
}

function finishSeason(world, ctx) {
  const season = world.season;
  const entries = standings(world);
  if (entries.length) {
    const { leader, country, total } = entries[0];
    season.hall = [{ number: season.number, endedAt: season.endsAt, champion: { leader, country, total }, tracks: trackLeaders(entries) },
      ...season.hall].slice(0, SEASON_RULES.hall);
    ctx.emit('season', `Season ${season.number} is over. ${leader} of ${country} enters the hall of fame with ${total} points.`);
  }
  season.number += 1;
  season.startedAt = season.endsAt;
  season.endsAt = season.startedAt + SEASON_RULES.length;
  for (const player of Object.values(world.players)) delete player.seasonBest;
  for (const nation of Object.values(world.nations)) {
    if (nation.owner && nation.seasonRun) nation.seasonRun = newRun(world, nation, nation.seasonRun.since, season.startedAt);
  }
}

export default {
  id: 'seasons',
  upgrade(world) {
    let changed = !world.season;
    ensureSeason(world, world.lastTick);
    for (const nation of Object.values(world.nations)) {
      if (nation.owner && !nation.seasonRun) {
        // Governments already in office when seasons begin count as settled.
        nation.seasonRun = newRun(world, nation, world.lastTick - SEASON_RULES.settle, world.lastTick);
        changed = true;
      } else if (!nation.owner && nation.seasonRun) {
        delete nation.seasonRun;
        changed = true;
      }
    }
    return changed;
  },
  advance(world, ctx) {
    const season = ensureSeason(world, ctx.from);
    while (ctx.to >= season.endsAt) {
      update(world, ctx, season.endsAt);
      finishSeason(world, ctx);
    }
    update(world, ctx, ctx.to);
  },
  claim(world, nation, ctx) {
    ensureSeason(world, ctx.now);
    nation.seasonRun = newRun(world, nation, ctx.now, ctx.now);
  },
  release(world, nation) {
    const run = nation.seasonRun;
    delete nation.seasonRun;
    if (!run) return;
    const total = sumOf(run.scores);
    const player = world.players[nation.owner] ??= {};
    const { number } = world.season;
    if (total > 0 && (player.seasonBest?.number !== number || total > player.seasonBest.total)) {
      player.seasonBest = { number, scores: run.scores, total, leader: nation.leader, country: nation.name };
    }
  },
  view(world, nation) {
    const season = world.season;
    if (!season) return null;
    const entries = standings(world);
    const ranked = entries.map((entry, index) => ({ ...publicEntry(entry), rank: index + 1, you: entry.userId === nation?.owner }));
    const own = ranked.find(entry => entry.you);
    const current = nation?.seasonRun?.scores;
    return {
      number: season.number, endsAt: season.endsAt, players: ranked.length,
      board: ranked.slice(0, SEASON_RULES.board),
      you: own ?? null,
      current: current ? { scores: current, total: sumOf(current) } : null,
      leaders: trackLeaders(entries),
      hall: season.hall,
    };
  },
};
