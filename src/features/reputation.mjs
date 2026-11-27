// Aggressor reputation, the AI coalitions it provokes, and the rare wars AI governments start against players.
// See the contract in ../features.mjs. ../diplomacy.mjs records aggression and carries out the declarations.
//
// world.players[userId].aggression = { score, at }   reputation follows the player and fades with real time
// world.coalitions[nationId] = { target, owner, members, since, rivalries, sanctions }
// world.players[userId].aiWarAt and world.nextAiPlayerWarAt keep AI wars rare.
// All times here are real milliseconds.
import { combatPower, militaryAvailability } from '../battle-units.mjs';
import { incomeBreakdown } from '../domestic.mjs';
import { nearby } from '../geography.mjs';
import { isShielded } from './protection.mjs';
import { activeTreaty, TREATY_TYPES } from './treaties.mjs';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const REPUTATION = Object.freeze({
  max: 100,
  fadePerDay: 3,
  watched: 30,
  aggressor: 60, // a coalition forms
  settled: 40, // and disbands once reputation falls below this
  declare: 15,
  declarePerDoubling: 8, // extra for each doubling of your strength over the target's
  declareGapLimit: 20,
  join: 8,
  skirmish: 3,
  conquest: 30,
  sector: 8,
  puppet: 20,
  clause: 5,
  restore: 15, // given back for each country restored
  allianceFree: 20,
  alliancePenalty: 0.4, // AI alliance willingness lost for each point above allianceFree
});

export const COALITION = Object.freeze({ size: 4, defenders: 2 });

// AI governments review their options every 18 real hours. These keep attacks on players rare.
export const AI_WAR = Object.freeze({
  chance: 0.02, // per exposed player and review
  coalitionChance: 0.04, // per player facing a coalition and review
  playerCooldownDays: 21,
  worldCooldownDays: 3,
  seenWithinHours: 72, // only players who are around to answer the warning
  recoveryHours: 48, // no new attack right after a war
  weakRatio: 1.5, // attacker strength needed against a weak player
  overextendedRatio: 0.9, // and against an overextended one
  allyWeight: 0.5, // how much of its strongest allies' strength deters an attacker
  lowForces: 0.65,
  heldCountries: 2,
  minHappiness: 55,
  aimSectors: 2, // the war ends in the attacker's terms once it holds this many sectors
  resolve: 0.2, // how firmly an attacking AI refuses early peace
  gainingFront: 0.05, // it also refuses while its front is this far ahead
  breakingSupport: 30, // unless its public support falls below this
});

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const pairKey = (a, b) => [a, b].sort().join('|');
const relationOf = (world, a, b) => world.relations?.[pairKey(a.id, b.id)];
const allied = (world, a, b) => relationOf(world, a, b)?.status === 'allied';
const atWar = (world, id) => (world.wars ?? []).some(war => war.status !== 'ended' && (war.attackers.includes(id) || war.defenders.includes(id)));
const holds = (holder, nation) => nation.occupiedBy === holder.id || nation.puppetOf === holder.id ||
  Boolean(nation.territoryHoldings?.includes(holder.id));
const heldBy = (world, holder) => Object.values(world.nations).filter(other => other.id !== holder.id && holds(holder, other));
const listNames = names => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';

// ---- Reputation ----

export function aggressionOf(world, nation, now) {
  const record = nation?.owner ? world.players?.[nation.owner]?.aggression : null;
  if (!record) return 0;
  return Math.max(0, record.score - REPUTATION.fadePerDay * Math.max(0, now - record.at) / DAY);
}

// Only players carry a reputation. Negative points repair it.
export function addAggression(world, nation, points, now) {
  if (!nation?.owner || !points) return;
  const current = aggressionOf(world, nation, now);
  if (points < 0 && !current) return;
  const player = (world.players ??= {})[nation.owner] ??= {};
  player.aggression = { score: clamp(current + points, 0, REPUTATION.max), at: now };
}

export function reputationLevel(score) {
  return score >= REPUTATION.aggressor ? 'aggressor' : score >= REPUTATION.watched ? 'watched' : 'respected';
}

// Taking back what another country holds is not aggression.
export const reclaiming = (nation, other) => holds(other, nation);

export function declarationAggression(nation, other) {
  if (reclaiming(nation, other)) return 0;
  const gap = Math.log2(Math.max(1, (combatPower(nation) || 1) / (combatPower(other) || 1)));
  return Math.round(REPUTATION.declare + Math.min(REPUTATION.declareGapLimit, gap * REPUTATION.declarePerDoubling));
}

export function settlementAggression({ count = 0, clause } = {}) {
  return count * REPUTATION.sector + (clause === 'puppet' ? REPUTATION.puppet : clause ? REPUTATION.clause : 0);
}

export function alliancePenalty(world, nation, now) {
  return Math.max(0, aggressionOf(world, nation, now) - REPUTATION.allianceFree) * REPUTATION.alliancePenalty;
}

// Why these two cannot make friends: one belongs to the coalition against the other.
export function coalitionBlocker(world, left, right) {
  if (world.coalitions?.[left.id]?.members.includes(right.id)) return `${right.name} belongs to the coalition against ${left.name}.`;
  if (world.coalitions?.[right.id]?.members.includes(left.id)) return `${left.name} belongs to the coalition against ${right.name}.`;
  return null;
}

// ---- Rare AI wars against players ----

// An AI government that is free to fight this country.
function mayStrike(world, nation, target, now) {
  if (nation.owner || nation.id === target.id || nation.occupiedBy || nation.puppetOf || atWar(world, nation.id)) return false;
  if (allied(world, nation, target) || activeTreaty(world, 'non_aggression', nation.id, target.id, now)) return false;
  return !Object.values(world.dmzs ?? {}).some(entry => entry.target === nation.id && entry.by === target.id && entry.until > now);
}

// Signs that a country is stretched thin.
export function overextension(world, nation) {
  const signs = [];
  if (militaryAvailability(nation) < AI_WAR.lowForces) signs.push('forces');
  if (heldBy(world, nation).length >= AI_WAR.heldCountries) signs.push('occupations');
  if (incomeBreakdown(nation, world).net <= 0) signs.push('finances');
  return signs;
}

// The share of its allies' strength that a country can count on: up to three allies free to join its side.
export function allyBacking(world, target) {
  const free = Object.values(world.relations ?? {}).filter(entry => entry.status === 'allied' && entry.countries.includes(target.id))
    .map(entry => world.nations[entry.countries.find(id => id !== target.id)])
    .filter(ally => ally && !ally.occupiedBy && !atWar(world, ally.id));
  return free.map(combatPower).sort((a, b) => b - a).slice(0, 3).reduce((sum, power) => sum + power, 0) * AI_WAR.allyWeight;
}

// Neighbours and rivals that are far stronger, or about as strong while the player is overextended. Strongest first.
// Governments that the player's allies would outmatch stay away.
export function threatsAgainst(world, target, now) {
  const stretched = overextension(world, target).length > 0;
  const power = combatPower(target) || 1;
  const backing = allyBacking(world, target);
  return Object.values(world.nations).flatMap(nation => {
    const feud = relationOf(world, nation, target);
    const rival = feud?.status === 'rival' && !feud.historical;
    if (!rival && !nearby(nation, target)) return [];
    if (!mayStrike(world, nation, target, now) || (nation.happiness ?? 0) < AI_WAR.minHappiness) return [];
    const strength = combatPower(nation);
    if (strength <= backing) return [];
    const ratio = strength / power;
    const motive = ratio >= AI_WAR.weakRatio ? 'weakness' : stretched && ratio >= AI_WAR.overextendedRatio ? 'overextension' : null;
    return motive ? [{ nation, motive, ratio }] : [];
  }).sort((a, b) => b.ratio - a.ratio);
}

export function openToAttack(world, nation, now) {
  if (!nation.owner || nation.occupiedBy || nation.puppetOf || isShielded(world, nation, now) || atWar(world, nation.id)) return false;
  if (!(now - nation.lastSeen <= AI_WAR.seenWithinHours * HOUR)) return false;
  const lastAttack = world.players?.[nation.owner]?.aiWarAt;
  if (lastAttack !== undefined && lastAttack + AI_WAR.playerCooldownDays * DAY > now) return false;
  return !(world.wars ?? []).some(war => war.status === 'ended' && war.endedAt + AI_WAR.recoveryHours * HOUR > now &&
    (war.attackers.includes(nation.id) || war.defenders.includes(nation.id)));
}

// Numbers from 0 to 1 that depend only on the hour and the key, so the same moment always gives the same answer.
export function hourlyRoll(now) {
  const seed = Math.floor(now / HOUR) >>> 0;
  return key => {
    let code = seed;
    for (const letter of key) code = Math.imul(code ^ letter.codePointAt(0), 16777619);
    // Stir the bits so that neighbouring hours and similar keys give unrelated numbers.
    code = Math.imul(code ^ (code >>> 16), 0x85ebca6b);
    code = Math.imul(code ^ (code >>> 13), 0xc2b2ae35);
    return ((code ^ (code >>> 16)) >>> 0) / 2 ** 32;
  };
}

// Decides whether an AI government goes to war with a player at this review. Almost every review ends without one.
// `canDeclare(attacker, target)` applies the ordinary declaration rules.
export function planAiWar(world, now, canDeclare, roll = hourlyRoll(now)) {
  if ((world.nextAiPlayerWarAt ?? 0) > now) return null;
  const targets = Object.values(world.nations).filter(nation => openToAttack(world, nation, now))
    .sort((a, b) => roll(`order:${a.id}`) - roll(`order:${b.id}`));
  for (const target of targets) {
    const coalition = world.coalitions?.[target.id];
    if (coalition && roll(`coalition:${target.id}`) < AI_WAR.coalitionChance) {
      const ready = coalition.members.map(id => world.nations[id])
        .filter(member => member && mayStrike(world, member, target, now) && canDeclare(member, target))
        .sort((a, b) => combatPower(b) - combatPower(a));
      const strength = ready.reduce((sum, member) => sum + combatPower(member), 0);
      if (ready.length && strength >= combatPower(target) + allyBacking(world, target)) {
        return { attacker: ready[0], target, motive: 'coalition', supporters: ready.slice(1).map(member => member.id) };
      }
    }
    if (roll(`opening:${target.id}`) < AI_WAR.chance) {
      const threats = threatsAgainst(world, target, now).filter(({ nation }) => canDeclare(nation, target));
      if (threats.length) {
        const { nation, motive } = threats[Math.floor(roll(`choice:${target.id}`) * threats.length)];
        return { attacker: nation, target, motive };
      }
    }
  }
  return null;
}

// ---- Coalitions ----

// Governments bound to the aggressor by an alliance or a treaty stay out.
function mayJoin(world, nation, target, now) {
  return !nation.owner && nation.id !== target.id && !nation.occupiedBy && !nation.puppetOf && !allied(world, nation, target) &&
    !Object.keys(TREATY_TYPES).some(type => activeTreaty(world, type, nation.id, target.id, now));
}

// Those the aggressor has harmed come first, then its neighbours and their neighbours, rivals and strong powers.
function recruits(world, target, now) {
  const conquests = heldBy(world, target);
  return Object.values(world.nations).filter(nation => mayJoin(world, nation, target, now)).map(nation => ({
    nation,
    weight: (conquests.includes(nation) ? 60 : 0) + (nearby(nation, target) ? 50 : 0) +
      (conquests.some(other => other !== nation && nearby(nation, other)) ? 40 : 0) +
      (relationOf(world, nation, target)?.status === 'rival' ? 30 : 0) + combatPower(nation) / 4,
  })).sort((a, b) => b.weight - a.weight || a.nation.id.localeCompare(b.nation.id))
    .slice(0, COALITION.size).map(entry => entry.nation);
}

// Members name the aggressor a rival, sanction it and stop trading. What the coalition adds is recorded,
// so that only those measures are lifted afterwards.
function formCoalition(world, target, now, emit) {
  const members = recruits(world, target, now);
  if (!members.length) return false;
  const record = { target: target.id, owner: target.owner, members: [], since: now, rivalries: [], sanctions: [] };
  for (const member of members) {
    record.members.push(member.id);
    const key = pairKey(member.id, target.id);
    const current = world.relations[key];
    if (!current?.historical && !current?.rivalBy?.includes(member.id)) {
      world.relations[key] = { countries: [member.id, target.id].sort(), status: 'rival', since: now,
        rivalBy: [...(current?.rivalBy ?? []), member.id] };
      record.rivalries.push(key);
    }
    const sanction = `${member.id}|${target.id}`;
    if (!(world.sanctions ??= {})[sanction]) {
      world.sanctions[sanction] = { from: member.id, to: target.id, since: now };
      record.sanctions.push(sanction);
    }
    if (world.economicPacts?.[key]) delete world.economicPacts[key];
  }
  (world.coalitions ??= {})[target.id] = record;
  emit?.('war', `A coalition formed against ${target.name} over its aggression. ${listNames(members.map(member => member.name))} imposed sanctions.`);
  return true;
}

function withdraw(world, record, id) {
  const sanction = `${id}|${record.target}`;
  if (record.sanctions.includes(sanction)) delete world.sanctions?.[sanction];
  const key = pairKey(id, record.target);
  const relation = world.relations[key];
  if (record.rivalries.includes(key) && relation?.status === 'rival' && relation.rivalBy?.includes(id)) {
    const rest = relation.rivalBy.filter(other => other !== id);
    if (rest.length) world.relations[key] = { ...relation, rivalBy: rest };
    else delete world.relations[key];
  }
  record.members = record.members.filter(member => member !== id);
  record.sanctions = record.sanctions.filter(entry => entry !== sanction);
  record.rivalries = record.rivalries.filter(entry => entry !== key);
}

// A coalition that wins its war makes the aggressor give back what it holds, and considers the matter closed.
export function answerToCoalition(world, target, now) {
  const freed = heldBy(world, target);
  for (const nation of freed) {
    if (nation.occupiedBy === target.id) delete nation.occupiedBy;
    if (nation.puppetOf === target.id) delete nation.puppetOf;
    if (nation.territoryHoldings?.includes(target.id)) {
      const rest = nation.territoryHoldings.map(holder => holder === target.id ? null : holder);
      if (rest.some(Boolean)) nation.territoryHoldings = rest;
      else delete nation.territoryHoldings;
    }
  }
  const score = aggressionOf(world, target, now);
  addAggression(world, target, Math.min(score / 2, REPUTATION.settled - 1) - score, now);
  return listNames(freed.map(nation => nation.name));
}

function disband(world, record, emit) {
  for (const id of [...record.members]) withdraw(world, record, id);
  delete world.coalitions[record.target];
  emit?.('diplomacy', `The coalition against ${world.nations[record.target]?.name ?? record.target} disbanded.`);
}

function advance(world, ctx) {
  for (const record of Object.values(world.coalitions ?? {})) {
    const target = world.nations[record.target];
    // A coalition stays together until a war it started is over, even if reputation fades meanwhile.
    const fighting = (world.wars ?? []).some(war => war.status !== 'ended' && war.defender === record.target &&
      war.aim?.motive === 'coalition');
    if (!target?.owner || target.owner !== record.owner ||
        (!fighting && aggressionOf(world, target, ctx.to) < REPUTATION.settled)) {
      disband(world, record, ctx.emit);
      continue;
    }
    for (const id of [...record.members]) {
      const member = world.nations[id];
      if (!member || member.owner || member.occupiedBy || member.puppetOf || allied(world, member, target)) withdraw(world, record, id);
    }
    if (!record.members.length) disband(world, record, ctx.emit);
  }
  for (const nation of Object.values(world.nations)) {
    if (!nation.owner || world.coalitions?.[nation.id]) continue;
    if (aggressionOf(world, nation, ctx.to) >= REPUTATION.aggressor) formCoalition(world, nation, ctx.to, ctx.emit);
  }
}

// ---- What players see ----

function view(world, nation, ctx) {
  const watched = Object.values(world.nations).flatMap(other => {
    const level = reputationLevel(aggressionOf(world, other, ctx.now));
    return level === 'respected' ? [] : [{ id: other.id, level }];
  });
  const coalitions = Object.values(world.coalitions ?? {}).map(({ target, members, since }) => ({ target, members, since }));
  if (!nation?.owner) return { own: null, watched, coalitions };
  const score = aggressionOf(world, nation, ctx.now);
  return {
    watched,
    coalitions,
    own: {
      score: Math.round(score),
      level: reputationLevel(score),
      coalition: coalitions.find(entry => entry.target === nation.id) ?? null,
      protected: isShielded(world, nation, ctx.now),
      overextended: overextension(world, nation),
      threats: threatsAgainst(world, nation, ctx.now).slice(0, 3).map(({ nation: other, motive }) => ({ id: other.id, motive })),
    },
  };
}

export default {
  id: 'reputation',
  advance,
  view,
  // A country that gets a player leaves every coalition, and takes none of its measures with it.
  claim(world, nation) {
    for (const record of Object.values(world.coalitions ?? {})) {
      if (record.members.includes(nation.id)) withdraw(world, record, nation.id);
    }
  },
  release(world, nation, ctx) {
    const record = world.coalitions?.[nation.id];
    if (record) disband(world, record, ctx.emit);
  },
};
