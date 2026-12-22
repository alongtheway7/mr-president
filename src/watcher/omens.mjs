// Omens: the player reads a sign about what is coming and stakes Influence on it. The chance behind each sign comes from
// the state of the world, measured with scripts/omens.mjs. A sign the player has a hand in pays nothing and costs nothing.
//
// world.watcher.signs = [{ id, kind, text, until, ...what it is about }]   on offer
// world.watcher.omens = [{ ...sign, stake, pays, at, status, note }]        open: status 'open'; then 'true', 'false' or 'void'
import { domesticTime } from '../clock.mjs';
import { isRunnable } from '../domestic.mjs';
import { GAME_DAY, markOf } from '../events.mjs';
import { hasTrait } from '../leaders.mjs';
import { plaguesNow, capital } from '../currents/health.mjs';
import { pick, stream } from '../seeded.mjs';
import { addPoints } from './acts.mjs';
import { levelAt } from './levels.mjs';
import { electionOdds, warChance } from './powers.mjs';

export const OMENS_OPEN = 3;
export const LEAST_STAKE = 5;
export const mostStake = level => Math.min(25, 9 + level * 2);
const SIGNS = 4;
const LASTS = 16 * GAME_DAY;
const KEPT = 14;
const [LEAST, MOST] = [.14, .78];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const curve = value => 1 / (1 + Math.exp(-value));

// A little more than fair, because reading the world well is the point of the game.
export const paysFor = chance => Math.round(clamp(1.06 / chance, 1.2, 4) * 10) / 10;

const fighting = (world, id) => world.wars.some(war => war.status !== 'ended' && [...war.attackers, ...war.defenders].includes(id));
const lives = nation => nation.life && isRunnable(nation) && !nation.owner && !nation.occupiedBy;
const nameOf = (world, id) => world.nations[id].name;
const daysAfter = (omen, now) => (now - omen.from) / GAME_DAY;

// Each kind: `find` proposes something to foretell, `chance` says how likely it is, and `result` returns true, false,
// 'void' when it can no longer be judged, or undefined while it is still open.
const KINDS = {
  war: {
    find(world, next) {
      const war = pick(world.wars.filter(item => item.status === 'active' && item.battleDays > 2 && item.battleDays < 32), next());
      if (!war) return null;
      const side = warChance(world, war) * (.6 + next() * .8) > .5 ? 'attackers' : 'defenders';
      const [one, two] = side === 'attackers' ? [war.attacker, war.defender] : [war.defender, war.attacker];
      return { war: war.id, side, nation: one, text: `${nameOf(world, one)} comes out ahead of ${nameOf(world, two)} in their war.` };
    },
    chance(world, sign) {
      const war = world.wars.find(item => item.id === sign.war && item.status !== 'ended');
      if (!war) return null;
      const odds = warChance(world, war);
      return sign.side === 'attackers' ? odds : 1 - odds;
    },
    result(world, omen) {
      const war = world.wars.find(item => item.id === omen.war);
      if (!war) return 'void';
      if (war.status !== 'ended') return undefined;
      const winner = war.settlement?.count || war.settlement?.clause ? war.settlement.side : war.result;
      return ['attackers', 'defenders'].includes(winner) ? winner === omen.side : 'void';
    },
  },
  vote: {
    find(world, next, now) {
      const nation = pick(Object.values(world.nations).filter(item => lives(item) && item.democratic && item.nextElectionAt > now + 12 * GAME_DAY && item.nextElectionAt < now + 80 * GAME_DAY), next());
      if (!nation) return null;
      const stays = next() < .5;
      return { nation: nation.id, stays, polls: nation.nextElectionAt, text: stays ? `${nation.leader} keeps office when ${nation.name} votes.` : `${nation.leader} loses office when ${nation.name} votes.` };
    },
    chance(world, sign) {
      const nation = world.nations[sign.nation];
      if (!nation?.life || nation.nextElectionAt !== sign.polls) return null;
      return sign.stays ? electionOdds(nation) : 1 - electionOdds(nation);
    },
    result(world, omen, now) {
      const nation = world.nations[omen.nation];
      if (nation.lastElection?.polls === omen.polls) return Boolean(nation.lastElection.won) === omen.stays;
      return !nation.life || nation.occupiedBy || now > omen.polls + 30 * GAME_DAY || (nation.nextElectionAt && nation.nextElectionAt !== omen.polls && now > omen.polls) ? 'void' : undefined;
    },
  },
  fall: {
    days: 120,
    find(world, next, now) {
      const all = Object.values(world.nations).filter(item => lives(item));
      const shaky = all.filter(item => markOf(item, 'ill', now) || markOf(item, 'scandal', now) || markOf(item, 'unrest', now) || item.life.stability < 32);
      const nation = pick(shaky.length ? shaky : all, next());
      return nation && { nation: nation.id, leader: nation.leader, text: `${nation.leader} is no longer leading ${nation.name} within 120 days.` };
    },
    chance(world, sign, now) {
      const nation = world.nations[sign.nation];
      if (!nation?.life || nation.leader !== sign.leader) return null;
      const soon = nation.democratic && nation.nextElectionAt && nation.nextElectionAt < now + this.days * GAME_DAY ? 1 - electionOdds(nation) : 0;
      const plots = curve(-2.5 + (markOf(nation, 'ill', now) ? 1.1 : 0) + (markOf(nation, 'scandal', now) ? .6 : 0) + (markOf(nation, 'unrest', now) ? .45 : 0) + clamp((35 - nation.life.stability) / 18, -1, 1.2)) * (nation.shield?.until > now ? .15 : 1);
      return 1 - (1 - soon) * (1 - plots);
    },
    result(world, omen, now) {
      const nation = world.nations[omen.nation];
      return nation.leader !== omen.leader || !nation.life ? true : daysAfter(omen, now) > this.days ? false : undefined;
    },
  },
  richer: {
    days: 100,
    find(world, next) {
      const nation = pick(Object.values(world.nations).filter(item => lives(item) && item.population > 1e6), next());
      if (!nation) return null;
      const up = next() < .5;
      return { nation: nation.id, up, text: `${nation.name} is ${up ? 'richer' : 'poorer'} in 100 days than it is today.` };
    },
    chance(world, sign) {
      const nation = world.nations[sign.nation];
      if (!nation?.life) return null;
      const aim = nation.life.base + (fighting(world, nation.id) ? -14 : 0) + (hasTrait(nation, 'corrupt') ? -8 : 0) + (hasTrait(nation, 'reformer') ? 7 : 0);
      const odds = curve((aim - nation.life.prosperity) * .37 / 3.3);
      return sign.up ? odds : 1 - odds;
    },
    begin: (world, omen) => { omen.before = world.nations[omen.nation].life.prosperity; },
    result(world, omen, now) {
      const nation = world.nations[omen.nation];
      return !nation.life ? 'void' : daysAfter(omen, now) < this.days ? undefined : (nation.life.prosperity > omen.before) === omen.up;
    },
  },
  storm: {
    find(world, next) {
      const wars = 1 + Math.floor(next() * 3);
      return { wars, days: 30, text: `${['At least one new war begins', 'At least two new wars begin', 'At least three new wars begin'][wars - 1]} within 30 days.` };
    },
    // New wars arrive at a fairly steady pace, learned from this world as it goes.
    chance(world, sign, now) {
      const days = Math.max(0, Math.floor(now / GAME_DAY) - (world.watcher.began ?? Math.floor(now / GAME_DAY)));
      const expected = 30 * (warsBegun(world) + WAR_PACE * 180) / (days + 180);
      let none = 0;
      for (let count = 0, term = Math.exp(-expected); count < sign.wars; count += 1, term *= expected / count) none += term;
      // Wars come in clusters, so a rush of them is a little less likely than a steady pace would suggest.
      return .06 + (1 - none) * .76;
    },
    begin: (world, omen) => { omen.before = warsBegun(world); },
    result: (world, omen, now) => warsBegun(world) - omen.before >= omen.wars ? true : daysAfter(omen, now) > omen.days ? false : undefined,
  },
  plague: {
    days: 60,
    find(world, next) {
      const plague = pick(plaguesNow(world), next());
      if (!plague) return null;
      const reach = plague.reached + 2 + Math.floor(next() * Math.max(3, plague.reached * .8));
      return { plague: plague.id, reach, nation: plague.from, text: `${capital(plague.name)} reaches ${reach} countries within 60 days.` };
    },
    chance(world, sign) {
      const plague = plaguesNow(world).find(item => item.id === sign.plague);
      if (!plague || plague.reached >= sign.reach) return null;
      const ill = Object.values(world.nations).reduce((sum, nation) => sum + (nation.life?.sick?.[plague.id]?.now > .015 ? 1 : 0), 0);
      const expected = ill * (plague.spread * 4 - .3) * (1 - plague.cure) * 1.5;
      return .1 + .75 * curve((expected - (sign.reach - plague.reached)) / (1.6 + expected * .45));
    },
    result(world, omen, now) {
      const plague = world.plagues?.find(item => item.id === omen.plague);
      return !plague ? 'void' : plague.reached >= omen.reach ? true : plague.over || daysAfter(omen, now) > this.days ? false : undefined;
    },
  },
};

const WAR_PACE = .03; // new wars a day in an ordinary world
const warsBegun = world => world.watcher.warsBegun ?? 0;
export const chanceOf = (world, sign, now) => { const value = KINDS[sign.kind].chance(world, sign, now); return value === null ? null : clamp(value, .02, .98); };

const LOUD = { plague: ['plague', 'cure'], storm: ['distrust', 'hatred', 'whisper', 'peace'] };
// Has the player acted on what this is about, since `since`?
export function handIn(world, sign, since) {
  const war = sign.war && world.wars.find(item => item.id === sign.war);
  const ids = new Set([sign.nation, ...(war ? [...war.attackers, ...war.defenders] : [])]);
  return world.watcher.acts.some(act => (act.at >= since || ['waiting', 'working'].includes(act.status)) && act.power !== 'sight' &&
    (LOUD[sign.kind]?.includes(act.power) || (sign.kind !== 'storm' && sign.kind !== 'plague' && (ids.has(act.target) || ids.has(act.other) || (war && act.war === war.id)))));
}

export function makeSign(world, kind, next, now) {
  const found = KINDS[kind].find(world, next, now);
  if (!found) return null;
  const sign = { kind, ...found };
  const chance = chanceOf(world, sign, now);
  return chance >= LEAST && chance <= MOST ? { ...sign, chance } : null;
}
export const beginOmen = (world, sign, real, now) => { const omen = { ...sign, at: real, from: now }; KINDS[sign.kind].begin?.(world, omen); return omen; };
export const resultOf = (world, omen, now) => KINDS[omen.kind].result(world, omen, now);
export const OMEN_KINDS = Object.keys(KINDS);

function refresh(world, now, day) {
  const { watcher } = world;
  watcher.signs = (watcher.signs ?? []).filter(sign => sign.until > now && chanceOf(world, sign, now) !== null && !handIn(world, sign, world.lastTick));
  const next = stream(`${world.id}:signs:${day}`);
  const held = new Set([...watcher.signs, ...(watcher.omens ?? []).filter(omen => omen.status === 'open')].map(item => item.kind + (item.nation ?? item.war ?? '')));
  const month = 30 * GAME_DAY * 12 / (world.speed ?? 12);
  for (let attempt = 0; attempt < 24 && watcher.signs.length < SIGNS; attempt += 1) {
    const sign = makeSign(world, pick(OMEN_KINDS, next()), next, now);
    if (!sign || held.has(sign.kind + (sign.nation ?? '')) || watcher.signs.some(item => item.kind === sign.kind) || handIn(world, sign, world.lastTick - month)) continue;
    delete sign.chance;
    watcher.signs.push({ id: `sign-${watcher.sequence = (watcher.sequence ?? 0) + 1}`, ...sign, until: now + LASTS });
  }
}

export function stakeOmen(world, id, stake, real) {
  const { watcher } = world;
  const { god } = watcher;
  const now = domesticTime(world, real);
  const sign = (watcher.signs ?? []).find(item => item.id === id && item.until > now);
  if (!sign) throw new Error('That sign has faded.');
  if ((watcher.omens ?? []).filter(item => item.status === 'open').length >= OMENS_OPEN) throw new Error(`You can hold ${OMENS_OPEN} omens at a time.`);
  const most = mostStake(levelAt(god.points).level);
  const amount = Math.round(Number(stake));
  if (!(amount >= LEAST_STAKE && amount <= most)) throw new Error(`Stake between ${LEAST_STAKE} and ${most}.`);
  if (god.influence < amount) throw new Error(`You have only ${Math.floor(god.influence)} Influence.`);
  const chance = chanceOf(world, sign, now);
  if (chance === null || chance > MOST + .1 || chance < LEAST - .08) throw new Error('The matter is as good as settled. Choose another sign.');
  if (handIn(world, sign, real)) throw new Error('You already have a hand in this.');
  god.influence -= amount;
  watcher.signs = watcher.signs.filter(item => item !== sign);
  watcher.omens = [{ ...beginOmen(world, sign, real, now), stake: amount, pays: paysFor(chance), status: 'open' }, ...(watcher.omens ?? [])].slice(0, KEPT);
}

// Once a game day.
export function tendOmens(world, day, real) {
  const { watcher } = world;
  const now = domesticTime(world, real);
  for (const omen of watcher.omens ?? []) {
    if (omen.status !== 'open') continue;
    if (handIn(world, omen, omen.at)) {
      Object.assign(omen, { status: 'void', note: 'You had a hand in this, so it does not count. Your stake came back.', ended: real });
      watcher.god.influence += omen.stake;
      continue;
    }
    const result = resultOf(world, omen, now);
    if (result === undefined) continue;
    omen.ended = real;
    if (result === 'void') {
      Object.assign(omen, { status: 'void', note: 'It could no longer be judged. Your stake came back.' });
      watcher.god.influence += omen.stake;
    } else if (result) {
      const won = Math.round(omen.stake * omen.pays);
      Object.assign(omen, { status: 'true', note: `It came true. You gained ${won} Influence.` });
      // A win counts in full, even above what a god of this level can store.
      watcher.god.influence += won;
      addPoints(world, watcher.god, 8 + omen.stake * .5);
      watcher.trueOmens = (watcher.trueOmens ?? 0) + 1;
    } else Object.assign(omen, { status: 'false', note: 'It did not come to pass.' });
  }
  if (day % 3 === 0 || !watcher.signs) refresh(world, now, day);
}

export function viewOmens(world, toReal) {
  const { watcher } = world;
  const now = domesticTime(world, world.lastTick);
  return {
    signs: (watcher.signs ?? []).flatMap(sign => { const chance = chanceOf(world, sign, now); return chance === null || sign.until <= now ? [] : [{ id: sign.id, kind: sign.kind, text: sign.text, nation: sign.nation ?? null, pays: paysFor(chance), chance: Math.round(chance * 20) * 5, until: toReal(sign.until) }]; }),
    omens: (watcher.omens ?? []).map(({ id, kind, text, nation, stake, pays, status, note, at }) => ({ id, kind, text, nation: nation ?? null, stake, pays, status, note, at })),
    stakes: { least: LEAST_STAKE, most: mostStake(levelAt(watcher.god.points).level), open: OMENS_OPEN }, right: watcher.trueOmens ?? 0,
  };
}
