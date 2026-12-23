import { DEFAULT_SPEED, domesticTime, gameElapsed, gameTimeAt } from './clock.mjs';
import { BATTLE_SCALES, combatPower, computeCombinedArms, mobilizeBattle, readiness, applyUnitLosses, capDeployedUnits, recordMilitaryLosses } from './battle-units.mjs';
import { economyBasis } from './domestic.mjs';
import { battlePlace, frontOrder, sectorCountOf, sectorName } from './battle-places.mjs';
import { sectorThresholdsFor, sectorUnit } from './sectors.mjs';
import { nearby } from './geography.mjs';
import { GAME_DAY, markOf } from './events.mjs';
import { hasTrait, regionOf, REGIONS } from './leaders.mjs';
import { chance, pick, stream } from './seeded.mjs';
import { LONG_PUSH, fadeFates, fateOf, pushEvents } from './watcher/pushes.mjs';

const hour = 60 * 60 * 1000;
const oneDay = 24 * 60 * 60 * 1000;
const peaceTruce = 24 * hour;
const returnBriefingWindow = 7 * oneDay;
const sideLimit = 4;
const allyReviewDelay = 60_000;
const allyRetryDays = 7;
// Alliances formed in play are limited. Dated historical pacts do not count against the limit.
const ALLIANCE_LIMIT = 5;
export const FRONT_SECTORS = 4;
// How far the front must move before each sector falls.
export const sectorThresholds = [.2, .4, .6, .8];
const combatReportDays = .25;
const combatReportMs = 60_000;
export const ENGAGEMENT_DAYS = 1;

const BATTLE_PHASES = [
  { id: 'recon', label: 'Recon & bombardment', end: 0.28, speed: 0.84, troopLoss: 0.85, equipLoss: 1.15 },
  { id: 'assault', label: 'Main assault', end: 0.76, speed: 1.12, troopLoss: 1.12, equipLoss: 1.05 },
  { id: 'exploitation', label: 'Breakthrough & hold', end: 1.01, speed: 1.04, troopLoss: 0.96, equipLoss: 0.9 },
];

export function battlePhaseAt(combatDays = 0) {
  const progress = Math.max(0, Math.min(1, (combatDays || 0) / ENGAGEMENT_DAYS));
  const phase = BATTLE_PHASES.find(entry => progress < entry.end) ?? BATTLE_PHASES.at(-1);
  return { id: phase.id, label: phase.label, progress, speed: phase.speed, troopLoss: phase.troopLoss, equipLoss: phase.equipLoss };
}

export function frontControl(war, totalSectors = null) {
  const front = (war.progress ?? 0) - (war.defenseProgress ?? 0);
  const side = front > 0 ? 'attackers' : front < 0 ? 'defenders' : null;
  const target = side === 'attackers' ? war.defender : side === 'defenders' ? war.attacker : null;
  const total = totalSectors ?? (target ? war.sectorCounts?.[target] : null) ?? FRONT_SECTORS;
  const thresholds = sectorThresholdsFor(total);
  return { side, count: thresholds.filter(threshold => Math.abs(front) >= threshold).length, total };
}

export function contestedFrontFraction(war, totalSectors = null) {
  const progress = Math.abs((war.progress ?? 0) - (war.defenseProgress ?? 0));
  const { count, total } = frontControl(war, totalSectors);
  if (count >= total) return null;
  const thresholds = sectorThresholdsFor(total);
  const start = thresholds[count - 1] ?? 0;
  return Math.min(1, Math.max(0, (progress - start) / (thresholds[count] - start)));
}

// Simultaneous battle fronts a nation can sustain based on military size and combat power.
export function maxBattleFronts(nation) {
  if (!nation) return 1;
  const military = nation.military ?? 0;
  const power = combatPower(nation);
  if (military >= 80 && power >= 110) return 4;
  if (military >= 60 && power >= 75) return 3;
  if (military >= 35 && power >= 40) return 2;
  return 1;
}

export function warFrontCapacity(world, war) {
  const capOf = ids => Math.max(1, ...(ids ?? []).map(id => maxBattleFronts(world.nations?.[id])));
  return Math.max(capOf(war.attackers), capOf(war.defenders));
}

const FRONT_SHARES = {
  1: [1],
  2: [0.6, 0.4],
  3: [0.45, 0.3, 0.25],
  4: [0.35, 0.25, 0.22, 0.18],
};

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const relationKey = (left, right) => [left, right].sort().join('|');
const includes = (war, id) => war.attackers.includes(id) || war.defenders.includes(id);
const conflict = (world, id) => world.wars.find(war => war.status !== 'ended' && includes(war, id));
const relation = (world, left, right) => world.relations[relationKey(left, right)];

function fail(message) {
  throw new Error(message);
}

function recordRelation(world, left, right, status, now, details = {}) {
  const countries = [left, right].sort();
  world.relations[countries.join('|')] = { countries, status, since: now, ...details };
}

function allianceRestriction(world, nation, other, current) {
  if (current?.status === 'allied') return 'These countries already have an alliance.';
  if (current?.status === 'proposed') return 'An alliance proposal is already on the table.';
  if (current?.rivalBy?.length) return 'End the rivalry before proposing an alliance.';
  const homeWar = conflict(world, nation.id);
  if (homeWar && homeWar === conflict(world, other.id)) return 'Settle your war before forming an alliance.';
  return allianceLimitBlocker(world, nation, other);
}

function allianceCount(world, id) {
  return Object.values(world.relations ?? {}).filter(entry =>
    entry.status === 'allied' && !entry.historical && entry.countries.includes(id)).length;
}

function allianceLimitBlocker(world, nation, other) {
  if (allianceCount(world, nation.id) >= ALLIANCE_LIMIT) return `${nation.name} already has the maximum ${ALLIANCE_LIMIT} new alliances.`;
  if (allianceCount(world, other.id) >= ALLIANCE_LIMIT) return `${other.name} already has the maximum ${ALLIANCE_LIMIT} new alliances.`;
  return null;
}

const ALLIANCE_THRESHOLD = 58;
const HAPPY_ENOUGH = 25;

// How willing an AI government is to ally: common enemies, similar politics, useful strength and stable leadership.
function allianceAffinity(world, nation, other) {
  const rivals = new Set();
  const otherRivals = new Set();
  const otherAllies = [];
  for (const entry of Object.values(world.relations ?? {})) {
    for (const [id, found] of [[nation.id, rivals], [other.id, otherRivals]]) {
      if (entry.status === 'rival' && entry.countries.includes(id)) found.add(entry.countries.find(country => country !== id));
    }
    if (entry.status === 'allied' && entry.countries.includes(other.id)) otherAllies.push(entry.countries.find(country => country !== other.id));
  }
  const shared = [...rivals].filter(id => otherRivals.has(id)).length;
  const beliefKeys = ['liberty', 'equality', 'tradition', 'nationalism'];
  const difference = beliefKeys.reduce((total, key) =>
    total + Math.abs((nation.beliefs?.[key] ?? 50) - (other.beliefs?.[key] ?? 50)), 0) / beliefKeys.length;
  const system = Boolean(nation.democratic) === Boolean(other.democratic) ? 6 : -10;
  const strength = clamp(Math.log2((combatPower(nation) || 1) / (combatPower(other) || 1)) * 12, -12, 8);
  const stability = clamp(((nation.happiness ?? 50) - 55) * .5, -10, 10);
  const entanglement = otherAllies.some(id => rivals.has(id)) ? -15 : 0;
  return 40 + Math.min(30, shared * 15) + system + clamp((15 - difference) * .5, -12, 8) + strength + stability + entanglement;
}

function wouldAlly(world, nation, other) {
  return (other.happiness ?? 50) >= HAPPY_ENOUGH && clamp(Math.round(allianceAffinity(world, nation, other)), 0, 100) >= ALLIANCE_THRESHOLD;
}

function pact(world, nation, other, action, now, emit) {
  const current = relation(world, nation.id, other.id);
  const key = relationKey(nation.id, other.id);
  const rivals = current?.rivalBy ?? [];
  if (action === 'proposeAlliance') {
    const blocker = allianceRestriction(world, nation, other, current);
    if (blocker) fail(blocker);
    if (!wouldAlly(world, nation, other)) fail(`${other.name} declined for now.`);
    recordRelation(world, nation.id, other.id, 'allied', now);
    emit('diplomacy', `${nation.name} and ${other.name} signed an alliance.`);
    return;
  }
  if (action === 'breakAlliance') {
    if (current?.status !== 'allied') fail('There is no alliance to end.');
    delete world.relations[key];
    (world.relationOverrides ??= {})[key] = true;
    emit('diplomacy', `${nation.name} ended its alliance with ${other.name}.`);
    return;
  }
  if (action === 'rival') {
    if (rivals.includes(nation.id)) fail('You already declared this country a rival.');
    recordRelation(world, nation.id, other.id, 'rival', now, { rivalBy: [...rivals, nation.id] });
    emit('diplomacy', `${nation.name} named ${other.name} a rival.`);
    return;
  }
  if (!rivals.includes(nation.id) && !(current?.historical && current.status === 'rival')) fail('Only the country that named a rival can withdraw that declaration.');
  const remaining = rivals.filter(id => id !== nation.id);
  if (remaining.length) recordRelation(world, nation.id, other.id, 'rival', now, { rivalBy: remaining });
  else {
    delete world.relations[key];
    (world.relationOverrides ??= {})[key] = true;
  }
  emit('diplomacy', `${nation.name} withdrew its rivalry declaration against ${other.name}.`);
}

function declarationBlocker(world, nation, other, now) {
  if (conflict(world, nation.id) || conflict(world, other.id)) return 'One of these countries is already involved in a war.';
  if (relation(world, nation.id, other.id)?.status === 'allied') return 'End the alliance before declaring war.';
  const recent = world.wars.some(war => war.status === 'ended' && war.endedAt + peaceTruce > now &&
    [war.attacker, war.defender].includes(nation.id) && [war.attacker, war.defender].includes(other.id));
  if (recent) return 'The truce remains in force for 24 real hours after peace.';
  return null;
}

function declare(world, nation, other, now, emit) {
  const blocked = declarationBlocker(world, nation, other, now);
  if (blocked) fail(blocked);
  world.wars.unshift({
    id: crypto.randomUUID(), attacker: nation.id, defender: other.id, attackers: [nation.id], defenders: [other.id],
    declaredAt: now, startsAt: now, status: 'active', progress: 0, defenseProgress: 0, battleDays: 0,
  });
  emit('war', `${nation.name} declared war on ${other.name}.`);
}

function canIntervene(world, nation, friends, opponents) {
  const ally = friends.some(id => relation(world, nation.id, id)?.status === 'allied');
  const rival = opponents.some(id => relation(world, nation.id, id)?.status === 'rival');
  const opposingAlly = opponents.some(id => relation(world, nation.id, id)?.status === 'allied');
  return (ally || rival) && !opposingAlly;
}

const otherSide = side => side === 'attackers' ? 'defenders' : 'attackers';

function allyIneligibility(world, war, nation, side) {
  if (nation.occupiedBy) return 'Country is occupied';
  if (conflict(world, nation.id)) return 'Already fighting in a war';
  if (war[side].length >= sideLimit) return 'Coalition is full';
  if (war[otherSide(side)].some(id => relation(world, nation.id, id)?.status === 'allied')) return 'Allied with the opposing side';
  return null;
}

function alliedCountries(world, id) {
  return Object.values(world.relations)
    .filter(entry => entry.status === 'allied' && entry.countries.includes(id))
    .map(entry => world.nations[entry.countries.find(country => country !== id)])
    .filter(Boolean);
}

function allianceCloseness(world, pact, now) {
  const historicalAge = pact.sinceYear ? gameTimeAt(world, now) - Date.UTC(pact.sinceYear, 0, 1) : null;
  const age = historicalAge ?? gameElapsed(world, now) - gameElapsed(world, pact.since ?? now);
  return Math.min(100, Math.floor(25 + clamp(age / (365 * oneDay) * 8, 0, 50) + (pact.goodwill ?? 0)));
}

function improveCloseness(pact, amount) {
  pact.goodwill = Math.min(75, (pact.goodwill ?? 0) + amount);
}

function homeDefense(war, id) {
  return id === war.attacker && Boolean(war.fightingSince) && war.defenseProgress > 0;
}

function aidChance(world, pact, ally, defensive, now) {
  return Math.round((defensive ? 19 : 7) + allianceCloseness(world, pact, now) * .4 + clamp(ally.happiness ?? 55, 0, 100) * .25);
}

function queueDefensiveAid(world, war, defended, side, now) {
  for (const ally of alliedCountries(world, defended)) {
    if (allyIneligibility(world, war, ally, side)) continue;
    const call = war.allyCalls[ally.id];
    if (side === 'attackers') {
      const reviewed = war.homeDefenseReviewed ??= {};
      if (reviewed[ally.id] || (call?.status === 'considering' && call.side !== side)) continue;
      reviewed[ally.id] = true;
      if (call?.status === 'considering') {
        call.homeDefense = true;
        continue;
      }
    } else if (call) {
      continue;
    }
    war.allyCalls[ally.id] = { from: defended, side, status: 'considering', reviewAt: now + allyReviewDelay,
      automatic: true, homeDefense: side === 'attackers' };
  }
}

function reviewAllyCalls(world, war, now, emit) {
  if (war.status !== 'active' || battleUntil(world, now) < now) return;
  war.allyCalls ??= {};
  queueDefensiveAid(world, war, war.defender, 'defenders', now);
  if (homeDefense(war, war.attacker)) queueDefensiveAid(world, war, war.attacker, 'attackers', now);
  for (const [id, call] of Object.entries(war.allyCalls)) {
    const ally = world.nations[id];
    if (call.status !== 'considering' || call.reviewAt > now) continue;
    const pact = relation(world, call.from, id);
    const reason = allyIneligibility(world, war, ally, call.side) || (pact?.status !== 'allied' ? 'The alliance has ended' : null);
    if (reason) {
      Object.assign(call, { status: 'ineligible', reason });
      continue;
    }
    const roll = world.living ? chance(`${world.id}:aid:${war.attacker}:${war.defender}:${war.declaredAt}:${ally.id}:${now}`) : Math.random();
    if (roll * 100 < aidChance(world, pact, ally, call.side === 'defenders' || call.homeDefense, now)) {
      intervene(world, ally, war, call.side, now, emit);
    } else {
      Object.assign(call, { status: 'declined', reason: 'The government declined to join', retryAt: gameElapsed(world, now) + allyRetryDays * oneDay });
    }
  }
}

// Why a country cannot enter a war on this side right now, or null.
function joinBlocker(world, nation, war, side) {
  if (side !== 'attackers' && side !== 'defenders') return 'Choose the side to support.';
  if (conflict(world, nation.id)) return 'Your country is already involved in a war.';
  if (war[side].length >= sideLimit) return 'That coalition is full.';
  if (nation.occupiedBy) return 'Your country is occupied.';
  if (!canIntervene(world, nation, war[side], war[otherSide(side)])) return 'You need an alliance on that side or a rival across the front.';
  return null;
}

function intervene(world, nation, war, side, now, emit) {
  const blocked = joinBlocker(world, nation, war, side);
  if (blocked) fail(blocked);
  war[side].push(nation.id);
  (war.joinedAt ??= {})[nation.id] = now;
  const timeline = war.engagement ? (war.engagement.timeline ??= []) : (war.pendingArrivals ??= []);
  timeline.push({ type: 'arrival', id: nation.id, side, at: now });
  const call = war.allyCalls?.[nation.id];
  if (call) {
    call.status = call.side === side ? 'joined' : 'ineligible';
    if (call.side !== side) call.reason = 'Joined the opposing side';
    else {
      delete call.reason;
      const pact = relation(world, call.from, nation.id);
      if (pact?.status === 'allied') improveCloseness(pact, 6);
    }
  }
  const friend = world.nations[side === 'attackers' ? war.attacker : war.defender];
  emit('war', `${nation.name} joined the war on ${friend.name}’s side.`);
}

function sectorControllers(world, war, front) {
  const invader = front?.side === 'attackers' ? war.attacker : war.defender;
  const target = front?.side === 'attackers' ? war.defender : war.attacker;
  const taken = new Set(front?.count ? frontOrder(world, target, invader).slice(0, front.count) : []);
  return Object.fromEntries([war.attacker, war.defender].map(id => {
    const nation = world.nations[id];
    const total = sectorCountOf(world, id);
    const sectors = Array.from({ length: total }, (_, sector) =>
      id === target && taken.has(sector) ? invader : nation.territoryHoldings?.[sector] ?? nation.occupiedBy ?? id);
    return [id, sectors];
  }));
}

function sectorChanges(before, after) {
  return Object.entries(after).flatMap(([region, sectors]) => sectors.flatMap((to, sector) => {
    const from = before[region][sector];
    return from === to ? [] : [{ region, sector, from, to }];
  }));
}

// Wars of record run for as long as they did, not for one campaign. history = { days, side, reach, ratio, tilt }: left alone,
// the front moves `reach` toward `side` over that many days. What gods and events do to it is added to that.
function historySpeed(world, war, balance) {
  const { days, side, reach, tilt = 0, from = 0 } = war.history;
  const front = war.progress - war.defenseProgress;
  const push = fateOf(war) * LONG_PUSH;
  // Once its course is run, a war of record stands still until something ends it.
  if (war.battleDays > from + days) return push;
  const sign = side === 'attackers' ? 1 : -1;
  const strength = clamp(Math.log(balance / (war.history.ratio ||= balance)) * .3, -.2, .2);
  const drift = (sign * (reach - tilt) + strength) / days;
  // Only a god can carry the front all the way.
  return (Math.abs(front) > .92 && Math.sign(drift) === Math.sign(front) ? 0 : drift) + push;
}
// Starts a war that the record knows about, whatever else its countries are doing.
export function beginHistoricWar(world, attacker, target, now, emit, { days, side, reach, attackers = [], defenders = [], why }) {
  const war = { id: `h-${world.sequence = (world.sequence ?? 0) + 1}`, attacker: attacker.id, defender: target.id, attackers: [attacker.id, ...attackers], defenders: [target.id, ...defenders], declaredAt: now, startsAt: now, status: 'active',
    progress: 0, defenseProgress: 0, battleDays: 0, history: { days, side, reach }, why };
  world.wars.unshift(war);
  recordRelation(world, attacker.id, target.id, 'rival', now);
  emit('war', `${attacker.name} declared war on ${target.name}.`, { level: 'murmur', nations: [attacker.id, target.id] });
  return war;
}
export const endHistoricWar = (world, war, result, now, emit) => finishWar(world, war, result, now, emit);

// Ends a war where it stands, without a winner.
export const callTruce = (world, war, now, emit) => finishWar(world, war, 'peace', now, emit);

// Starts a war willed by a god between two nations, or marks the target if one is already fighting elsewhere.
export function declareDivineWar(world, nation, other, now, emit, details = {}) {
  const key = relationKey(nation.id, other.id);
  recordRelation(world, nation.id, other.id, 'rival', now, { rivalBy: [nation.id] });
  (world.relationOverrides ??= {})[key] = true;
  if (nation.occupiedBy || other.occupiedBy || conflict(world, nation.id) || conflict(world, other.id)) {
    if (nation.life) nation.life.warTarget = other.id;
    return emit('diplomacy', `${nation.name} vows to settle accounts with ${other.name} as soon as its hands are free.`, { level: 'story', nations: [nation.id, other.id], ...details });
  }
  if (nation.life?.warTarget === other.id) delete nation.life.warTarget;
  const event = emit('war', `${nation.name} declared war on ${other.name}.`, { level: 'headline', nations: [nation.id, other.id], ...details });
  world.wars.unshift({
    id: crypto.randomUUID(), attacker: nation.id, defender: other.id, attackers: [nation.id], defenders: [other.id],
    declaredAt: now, startsAt: now, status: 'active', progress: 0, defenseProgress: 0, battleDays: 0,
    ...(event?.id ? { causeEvent: event.id } : {}),
  });
  return event;
}

// Draws a third country into an ongoing war on a chosen side, breaking opposing alliances if needed.
export function interveneInWar(world, nation, war, side, now, emit, details = {}) {
  if (!war || war.status === 'ended' || (side !== 'attackers' && side !== 'defenders')) return null;
  if (nation.occupiedBy || conflict(world, nation.id) || war[side].length >= sideLimit) return null;
  for (const enemyId of war[otherSide(side)]) {
    if (relation(world, nation.id, enemyId)?.status === 'allied') {
      const key = relationKey(nation.id, enemyId);
      delete world.relations[key];
      (world.relationOverrides ??= {})[key] = true;
    }
  }
  const enemyLeader = war[otherSide(side) === 'attackers' ? 'attacker' : 'defender'];
  if (!relation(world, nation.id, enemyLeader)) {
    recordRelation(world, nation.id, enemyLeader, 'rival', now, { rivalBy: [nation.id] });
    (world.relationOverrides ??= {})[relationKey(nation.id, enemyLeader)] = true;
  }
  war[side].push(nation.id);
  (war.joinedAt ??= {})[nation.id] = now;
  const timeline = war.engagement ? (war.engagement.timeline ??= []) : (war.pendingArrivals ??= []);
  timeline.push({ type: 'arrival', id: nation.id, side, at: now });
  if (war.allyCalls?.[nation.id]) war.allyCalls[nation.id] = { ...war.allyCalls[nation.id], status: 'joined' };
  const friend = world.nations[side === 'attackers' ? war.attacker : war.defender];
  return emit('war', `${nation.name} joined the war on ${friend.name}’s side.`, { level: 'headline', nations: [nation.id, friend.id], ...details });
}

// Settles a single war by divine ceasefire, either freezing current sector gains or restoring pre-war lines.
export function settleWarPeace(world, war, whitePeace, now, emit, details = {}) {
  if (!war || war.status === 'ended') return null;
  const control = frontControl(war);
  if (!whitePeace && control.side && control.count > 0) {
    war.settlement = { side: control.side, count: Math.min(control.count, Math.max(1, control.total - 1)) };
  } else {
    delete war.settlement;
  }
  let lastEvent = null;
  finishWar(world, war, 'peace', now, (kind, message, extra) => {
    lastEvent = emit(kind, message, { level: 'headline', nations: [war.attacker, war.defender], ...extra, ...details });
    return lastEvent;
  });
  return lastEvent;
}

// Taking back what another country holds is not conquest.
const holds = (holder, nation) => nation.occupiedBy === holder.id || Boolean(nation.territoryHoldings?.includes(holder.id));

function finishWar(world, war, result, now, emit, endReason = 'ceasefire') {
  if (world.living && ['attackers', 'defenders'].includes(result)) {
    // A small country can beat a giant but cannot hold it. It takes a border region instead.
    const [winner, loser] = (result === 'attackers' ? [war.attacker, war.defender] : [war.defender, war.attacker]).map(id => world.nations[id]);
    if (!holds(loser, winner) && (result === 'attackers' || war.defenseProgress >= 1) &&
        (loser.population || 0) > (winner.population || 0) * 2.5) {
      war.settlement = { side: result, count: 1 };
      result = 'peace';
    }
    const days = Math.max(1, Math.round(war.battleDays));
    const causes = [...(war.causeEvent ? [war.causeEvent] : []), ...pushEvents(war.fates)];
    emit = because(emit, `It was decided after ${days} ${days === 1 ? 'day' : 'days'} of fighting.`, causes);
  }
  const previous = sectorControllers(world, war);
  const battleResult = endReason === 'ceasefire' ? 'ceasefire' : result === 'peace' ? 'draw' : result;
  closeEngagement(war, now, battleResult, endReason);
  const attacker = world.nations[war.attacker];
  const defender = world.nations[war.defender];
  war.status = 'ended';
  war.result = result;
  war.endedAt = now;
  if (result === 'peace' && war.settlement?.count) {
    const { side, count } = war.settlement;
    const [victor, target] = side === 'attackers' ? [attacker, defender] : [defender, attacker];
    const total = sectorCountOf(world, target.id);
    const taken = new Set(frontOrder(world, target.id, victor.id).slice(0, count));
    target.territoryHoldings = Array.from({ length: total }, (_, i) => taken.has(i) ? victor.id : target.territoryHoldings?.[i] ?? null);
    emit('war', `${victor.name} kept ${count} of ${total} ${sectorUnit(total)} in ${target.name} under the peace agreement.`);
  } else if (result === 'attackers') {
    if (attacker.occupiedBy === defender.id) {
      delete attacker.occupiedBy;
      delete attacker.territoryHoldings;
      emit('victory', `${attacker.name} won the war and regained control of its territory.`);
    } else {
      defender.occupiedBy = attacker.id;
      delete defender.territoryHoldings;
      emit('victory', `${attacker.name} defeated ${defender.name} and now rules it.`);
    }
  } else if (result === 'defenders') {
    if (defender.occupiedBy === attacker.id) {
      delete defender.occupiedBy;
      delete defender.territoryHoldings;
      emit('victory', `${defender.name} won the war and regained control of its territory.`);
    } else if (war.defenseProgress >= 1) {
      attacker.occupiedBy = defender.id;
      delete attacker.territoryHoldings;
      emit('victory', `${defender.name} defeated ${attacker.name} and took control of its territory.`);
    } else emit('victory', `${defender.name} turned back ${attacker.name} and kept control of its territory.`);
  } else {
    emit('war', `${attacker.name} and ${defender.name} concluded their war without a territorial change.`);
  }
  war.finalSectorControl = sectorControllers(world, war);
  war.territoryOutcome = sectorChanges(previous, war.finalSectorControl);
}

function ensureWarSectorCounts(world, war) {
  const attackerCount = sectorCountOf(world, war.attacker);
  const defenderCount = sectorCountOf(world, war.defender);
  if (war.sectorCounts?.[war.attacker] !== attackerCount || war.sectorCounts?.[war.defender] !== defenderCount) {
    war.sectorCounts = { [war.attacker]: attackerCount, [war.defender]: defenderCount };
  }
  return war.sectorCounts;
}

function openEngagement(world, war, now, beforeDays, front, startFront, controlStart) {
  if (war.engagement) return war.engagement;
  const region = front.side === 'defenders' ? war.attacker : war.defender;
  const advancer = front.side === 'defenders' ? war.defender : war.attacker;
  const order = frontOrder(world, region, advancer);
  const total = order.length || FRONT_SECTORS;
  const sectorIndex = order[Math.min(front.count, total - 1)];
  const sector = sectorName(world, region, sectorIndex);
  const location = `${sector}, ${world.nations[region].name}`;
  war.engagementCount = (war.engagementCount ?? 0) + 1;
  const place = battlePlace(world, region, sectorIndex, war.engagementCount);
  war.engagement = {
    number: war.engagementCount,
    slot: 0,
    sectorIndex,
    sectorName: sector,
    name: total === 50 ? `Battle of ${place?.name?.replace(/^Battle (?:of|near) /, '') || sector} (${sector})`
      : `Battle for ${world.nations[region].name}’s ${sector.toLowerCase()}`,
    location, ...place, startedAt: now, startDay: beforeDays, startFront,
    region, controlStart, timeline: war.pendingArrivals ?? [],
    attackers: [...war.attackers], defenders: [...war.defenders], losses: {},
  };
  delete war.pendingArrivals;
  return war.engagement;
}

// Opens and updates secondary simultaneous battle fronts when large military powers fight.
function syncSimultaneousEngagements(world, war, now, front, phase) {
  const primary = war.engagement;
  if (!primary) {
    delete war.engagements;
    return;
  }
  const region = primary.region;
  const advancer = region === war.defender ? war.attacker : war.defender;
  const order = frontOrder(world, region, advancer);
  const total = order.length || FRONT_SECTORS;
  const capacity = warFrontCapacity(world, war);
  const remaining = Math.max(1, total - (front.count ?? 0));
  const activeCount = Math.min(capacity, remaining, 4);
  const shares = FRONT_SHARES[activeCount] ?? FRONT_SHARES[1];
  const baseFraction = contestedFrontFraction(war, total) ?? 0;

  primary.slot = 0;
  primary.forceShare = shares[0];
  primary.progress = baseFraction;
  if (primary.sectorIndex === undefined) {
    primary.sectorIndex = order[Math.min(front.count ?? 0, total - 1)];
    primary.sectorName = sectorName(world, region, primary.sectorIndex);
  }

  const list = [primary];
  const existing = war.engagements ?? [];
  for (let slot = 1; slot < activeCount; slot++) {
    const sectorIndex = order[Math.min((front.count ?? 0) + slot, total - 1)];
    if (sectorIndex === undefined || list.some(e => e.sectorIndex === sectorIndex)) continue;
    const prev = existing.find(e => e.slot === slot && e.region === region && e.sectorIndex === sectorIndex);
    const sector = sectorName(world, region, sectorIndex);
    const place = prev ? { name: prev.name, location: prev.location, coordinates: prev.coordinates }
      : battlePlace(world, region, sectorIndex, (war.engagementCount ?? 1) + slot);
    const secondaryProgress = clamp(baseFraction * (shares[slot] / shares[0]) * 0.9, 0, 0.95);
    list.push({
      number: prev?.number ?? `${primary.number}.${slot + 1}`,
      slot,
      sectorIndex,
      sectorName: sector,
      region,
      name: place?.name ?? `Battle for ${sector}`,
      location: place?.location ?? `${sector}, ${world.nations[region].name}`,
      coordinates: place?.coordinates ?? world.nations[region].centroid,
      startedAt: prev?.startedAt ?? now,
      combatDays: primary.combatDays ?? 0,
      scale: primary.scale ?? war.scale,
      lead: primary.lead ?? 'even',
      phase: phase?.label ?? null,
      forceShare: shares[slot],
      progress: secondaryProgress,
      attackers: [...war.attackers],
      defenders: [...war.defenders],
    });
  }
  war.engagements = list;
}

function closeEngagement(war, now, result, endReason) {
  if (!war.engagement) return;
  const engagement = war.engagement;
  const { startFront, startDay, ...record } = engagement;
  war.battles ??= [];
  war.battles.unshift({ ...record, endedAt: now, result, endReason });
  if (war.battles.length > 12) war.battles.length = 12;
  delete war.engagement;
  delete war.engagements;
}

// Wars pause while nobody has watched a world for a long time.
function battleUntil(world, end, from = end) {
  return from >= (world.continuousCombatAt ?? -Infinity) ? end : Math.min(end, world.activeUntil ?? 0);
}

function publicSupport(nation, war, defensive, rival) {
  const rally = defensive ? 13 : rival ? 7 : -13;
  const nationalism = nation.beliefs ? ((nation.beliefs.nationalism ?? 50) - 50) * 0.12 : 0;
  return clamp((nation.happiness ?? 55) + rally + nationalism - war.battleDays * 0.5, 0, 100);
}

function applyWarFatigue(world, war, days) {
  const support = {};
  const trend = {};
  const beforeDays = war.battleDays - days;
  const previousWar = { ...war, battleDays: beforeDays };
  war.supportAtEntry ??= {};
  for (const id of [...war.attackers, ...war.defenders]) {
    const nation = world.nations[id];
    const defensive = war.defenders.includes(id);
    const enemy = defensive ? war.attacker : war.defender;
    const rival = relation(world, id, enemy)?.status === 'rival';
    const previous = war.supportPrecise?.[id] ?? publicSupport(nation, previousWar, defensive, rival);
    war.supportAtEntry[id] ??= previous;
    const backing = publicSupport(nation, war, defensive, rival);
    const discontent = Math.max(0, 52 - backing) / 52;
    if (discontent > 0) {
      nation.influence = Math.max(0, (nation.influence ?? 0) - discontent * days * 1.1);
      nation.happiness = Math.max(0, (nation.happiness ?? 55) - discontent * days * 0.23);
      if (Number.isFinite(nation.approval)) nation.approval = Math.max(0, nation.approval - discontent * days * 0.5);
    }
    const current = publicSupport(nation, war, defensive, rival);
    support[id] = Math.round(current);
    war.supportPrecise ??= {};
    war.supportPrecise[id] = current;
    trend[id] = days > 0 ? Math.round(clamp((current - previous) / days, -100, 100) * 10) / 10 : 0;
  }
  war.support = support;
  war.supportTrend = trend;
}

function territoryBalance(world, war) {
  const balance = {};
  const control = frontControl(war);
  const holder = control.side === 'attackers' ? war.attacker : war.defender;
  const contested = control.side === 'attackers' ? war.defender : war.attacker;
  const taken = new Set(control.count ? frontOrder(world, contested, holder).slice(0, control.count) : []);
  for (const nation of Object.values(world.nations)) {
    const frontline = nation.id === contested && control.count > 0;
    if (!frontline && !nation.occupiedBy && !nation.territoryHoldings) continue;
    const total = sectorCountOf(world, nation.id);
    const weight = FRONT_SECTORS / total;
    for (let sector = 0; sector < total; sector++) {
      const ruler = frontline && taken.has(sector) ? holder : nation.occupiedBy || nation.territoryHoldings?.[sector];
      if (!ruler || ruler === nation.id) continue;
      balance[ruler] = (balance[ruler] ?? 0) + weight;
      balance[nation.id] = (balance[nation.id] ?? 0) - weight;
    }
  }
  return balance;
}

function buildTheaterSummary(world, war, arms, phase, speed) {
  const attacker = world.nations[war.attacker]?.name ?? war.attacker;
  const defender = world.nations[war.defender]?.name ?? war.defender;
  const sideName = side => side === 'attackers' ? attacker : defender;
  const notes = [];
  if (arms.domains.air.leader === 'attackers' || arms.domains.air.leader === 'defenders') {
    notes.push(`${sideName(arms.domains.air.leader)} holds air superiority`);
  } else if (arms.domains.air.leader === 'contested') {
    notes.push('Airspace is fiercely contested');
  }
  if (arms.domains.armor.leader === 'attackers' || arms.domains.armor.leader === 'defenders') {
    notes.push(`${sideName(arms.domains.armor.leader)} leads the armor clash`);
  }
  if (arms.domains.naval.leader === 'attackers' || arms.domains.naval.leader === 'defenders') {
    notes.push(`${sideName(arms.domains.naval.leader)} fleets provide coastal fire support`);
  } else if (arms.domains.naval.attackersSailing || arms.domains.naval.defendersSailing) {
    notes.push('Naval task forces are en route offshore');
  }

  const front = (war.progress ?? 0) - (war.defenseProgress ?? 0);
  const leadClause = speed > 0.0025
    ? (front >= 0 ? `${attacker} is advancing deeper into ${defender}` : `${attacker} is driving ${defender} back`)
    : speed < -0.0025
      ? (front <= 0 ? `${defender} is advancing into ${attacker}` : `${defender} is pushing ${attacker} back`)
      : 'Front is deadlocked in heavy attrition';
  const driverClause = notes.length ? notes.slice(0, 2).join('; ') : `${defender} holds an entrenched +8% defensive edge`;
  return `${leadClause} — ${driverClause}.`;
}

// Daily war spending is a share of income, rising with the size of the military establishment.
function warExpense(nation) {
  const basis = economyBasis(nation);
  const military = nation.military ?? 0;
  return Math.round(basis ? basis * (.35 + military * .003) : 8 + military * .22);
}

function recordCombat(world, war, days, now, previous, beforeDays, deployments, emit, combatContext = null) {
  war.casualties ??= {};
  war.reportedCasualties ??= { ...war.casualties };
  war.spent ??= {};
  war.dailyCost = {};
  war.reportedUnitLosses ??= {};
  war.unitLosses ??= {};
  const engagement = war.engagement;
  const arms = combatContext?.arms;
  const phase = combatContext?.phase ?? battlePhaseAt(engagement?.combatDays ?? 0);
  let equipmentLost = false;
  const arrivedFleets = [];
  for (const id of [...war.attackers, ...war.defenders]) {
    const nation = world.nations[id];
    const defensive = war.defenders.includes(id);
    const side = defensive ? 'defenders' : 'attackers';
    const opposingPower = defensive ? war.power.attackers : war.power.defenders;
    const expense = warExpense(nation);
    const paid = Math.min(Math.max(0, nation.treasury ?? 0), expense * days);
    if (Number.isFinite(nation.treasury)) nation.treasury -= paid;
    war.dailyCost[id] = expense;
    war.spent[id] = (war.spent[id] ?? 0) + paid;
    const share = opposingPower / (war.power.attackers + war.power.defenders || 1);
    const force = war.forces[id];
    if ((force.remaining.ships ?? 0) >= 1 && force.shipsArrive > 0 && beforeDays < force.shipsArrive && war.battleDays >= force.shipsArrive) {
      arrivedFleets.push({ id, side });
      (engagement.timeline ??= []).push({ type: 'fleet', id, side, at: now });
    }
    const baseMods = arms?.lossMultipliers?.[side];
    const lossContext = baseMods ? {
      lossMultipliers: {
        troops: baseMods.troops * phase.troopLoss,
        tanks: baseMods.tanks * phase.equipLoss,
        jets: baseMods.jets * phase.equipLoss,
        ships: baseMods.ships * phase.equipLoss,
      },
    } : null;
    const losses = applyUnitLosses(force, beforeDays, days, share, BATTLE_SCALES[war.scale], lossContext);
    recordMilitaryLosses(nation, losses);
    if (Object.keys(losses).some(kind => kind !== 'troops')) equipmentLost = true;
    const totals = war.unitLosses[id] ??= {};
    if (!engagement[side].includes(id)) engagement[side].push(id);
    const battleLosses = engagement.losses[id] ??= {};
    for (const [kind, count] of Object.entries(losses)) {
      totals[kind] = (totals[kind] ?? 0) + count;
      battleLosses[kind] = (battleLosses[kind] ?? 0) + count;
    }
    war.casualties[id] = (war.casualties[id] ?? 0) + (losses.troops ?? 0);
  }
  const control = frontControl(war);
  const changed = previous.count !== control.count || (control.count && previous.side !== control.side);
  const [attacker, defender] = [world.nations[war.attacker].name, world.nations[war.defender].name];
  const leader = control.side === 'attackers' ? attacker : defender;
  const target = control.side === 'attackers' ? defender : attacker;
  const last = war.reports?.[0];
  let summary;
  if (changed) summary = control.count ? `${leader} controls ${control.count} of ${control.total} ${sectorUnit(control.total)} in ${target}.` : 'The defenders of the contested territory regained all provisional sectors.';
  else if (arrivedFleets.length) summary = `${arrivedFleets.map(({ id }) => world.nations[id]?.name ?? id).join(' and ')} naval forces arrived offshore for coastal bombardment.`;
  else if (Object.keys(deployments).length) summary = 'New troop formations arrived as reinforcements.';
  else if (!last) summary = `Fighting opened between ${attacker} and ${defender}.`;
  else if (war.battleDays - (last.battleDays ?? 0) >= combatReportDays || now - last.at >= combatReportMs || (equipmentLost && now - last.at >= 15_000)) {
    const front = war.progress - war.defenseProgress;
    const oldFront = last.front ?? front;
    const advance = front - oldFront;
    const move = advance >= .02 ? `${attacker} advances` : advance <= -.02 ? `${defender} pushes back` : 'The front is holding';
    summary = `Battle update: ${move}.`;
  }
  if (summary) {
    war.reports ??= [];
    const losses = {};
    for (const [id, total] of Object.entries(war.casualties)) {
      const delta = Math.round(total) - Math.round(war.reportedCasualties[id] ?? 0);
      if (delta > 0) losses[id] = delta;
    }
    war.reportedCasualties = { ...war.casualties };
    const unitLosses = {};
    for (const [id, totals] of Object.entries(war.unitLosses)) {
      const prior = war.reportedUnitLosses[id] ?? {};
      const delta = Object.fromEntries(Object.entries(totals).map(([kind, total]) => [kind, total - (prior[kind] ?? 0)]).filter(([, count]) => count > 0));
      if (Object.keys(delta).length) unitLosses[id] = delta;
      war.reportedUnitLosses[id] = { ...totals };
    }
    war.reports.unshift({ at: now, battleDays: war.battleDays, front: war.progress - war.defenseProgress, message: summary,
      detail: war.theater?.summary, phase: phase.id,
      scale: engagement.scale, committedTroops: { ...engagement.committedTroops }, reinforcements: deployments, losses, unitLosses });
    if (war.reports.length > 18) war.reports.length = 18;
  }
  if (changed && control.count > (war.majorSectors?.[control.side] ?? 0)) {
    war.majorSectors ??= {};
    war.majorSectors[control.side] = control.count;
    emit('battle', `${engagement.name}: ${summary}`);
  } else if (beforeDays < 6 && war.battleDays >= 6 && !control.count) {
    emit('battle', `A prolonged battle between ${attacker} and ${defender} has left the front contested.`);
  }
}

function advanceWarStep(world, war, from, to, emit) {
  if (war.status === 'ended') return;
  if (to < war.startsAt) return;
  const start = Math.max(from, war.startsAt);
  const gameDay = oneDay / (world.speed ?? DEFAULT_SPEED);
  const allowedUntil = battleUntil(world, to, start);
  const days = Math.max(0, allowedUntil - start) / gameDay;
  if (days === 0) {
    war.status = allowedUntil === to ? 'active' : 'paused';
    return;
  }
  if (!war.fightingSince) {
    war.fightingSince = start;
    war.initialSectorControl = sectorControllers(world, war);
    emit('war', `Fighting began between ${world.nations[war.attacker].name} and ${world.nations[war.defender].name}.`);
  }
  ensureWarSectorCounts(world, war);
  const previous = frontControl(war);
  const beforeDays = war.battleDays;
  const balance = territoryBalance(world, war);
  war.ratings = {};
  const year = new Date(gameTimeAt(world, start)).getUTCFullYear() || world.startYear || 2026;
  const deployments = mobilizeBattle(world, war, year, beforeDays);
  const currentPhase = battlePhaseAt(war.engagement ? beforeDays - war.engagement.startDay : 0);
  const arms = computeCombinedArms(world, war, beforeDays);
  const power = side => war[side].reduce((sum, id) => {
    const nation = world.nations[id];
    const force = war.forces[id];
    capDeployedUnits(nation, force.remaining);
    const ready = readiness(force, beforeDays);
    const support = war.supportPrecise?.[id] ?? publicSupport(nation, war, side === 'defenders', false);
    const supportFactor = .8 + support / 250;
    const territory = clamp(1 + (balance[id] ?? 0) * .05, .8, 1.2);
    const defenderBonus = side === 'defenders' ? 1.08 : 1;
    const armsFactor = arms.powerFactor[side];
    const basePower = combatPower(nation);
    const techFactor = 0.8 + (nation.techLevel ?? 0) / 250;
    const rating = basePower * ready * supportFactor * territory * defenderBonus * armsFactor;
    war.ratings[id] = {
      power: rating, basePower, techFactor, readiness: ready, support, supportFactor,
      territory, defenderBonus, armsFactor,
    };
    return sum + rating;
  }, 0);
  const offense = power('attackers');
  const defense = power('defenders');
  war.power = { attackers: offense, defenders: defense };
  const rawBalance = clamp((offense - defense) / (offense + defense || 1) + fateOf(war), -1, 1);
  const pushingSide = rawBalance >= 0 ? 'attackers' : 'defenders';
  const speed = war.history ? historySpeed(world, war, offense / (defense || 1)) : rawBalance * 0.07 * arms.breakthroughFactor[pushingSide] * currentPhase.speed;
  const front = war.progress - war.defenseProgress;
  const timeToLimit = speed > 0 ? (1 - front) / speed : speed < 0 ? (-1 - front) / speed : Infinity;
  const longest = war.history ? (war.history.from ?? 0) + war.history.days * 1.6 + 60 : 80;
  const battleDays = Math.min(days, timeToLimit, Math.max(1e-6, longest - war.battleDays));
  const nextFront = clamp(front + speed * battleDays, -1, 1);
  war.progress = Math.max(0, nextFront);
  war.defenseProgress = Math.max(0, -nextFront);
  war.battleDays += battleDays;
  fadeFates(war, battleDays);
  const current = frontControl(war);
  const controlBefore = sectorControllers(world, war, previous);
  const engagement = openEngagement(world, war, start, beforeDays, previous.side ? previous : current, front, controlBefore);
  engagement.scale = war.scale;
  engagement.committedTroops ??= {};
  engagement.reinforcements ??= {};
  for (const id of [...war.attackers, ...war.defenders]) {
    const reinforcement = deployments[id] ?? 0;
    engagement.committedTroops[id] = engagement.committedTroops[id] === undefined
      ? Math.floor(war.forces[id].remaining.troops) : engagement.committedTroops[id] + reinforcement;
    if (reinforcement) engagement.reinforcements[id] = (engagement.reinforcements[id] ?? 0) + reinforcement;
  }
  engagement.combatDays = war.battleDays - engagement.startDay;
  const phase = battlePhaseAt(engagement.combatDays);
  war.theater = {
    phase: { id: phase.id, label: phase.label, progress: phase.progress },
    domains: arms.domains,
    momentum: clamp(rawBalance * 1.4, -1, 1),
    speed,
    summary: buildTheaterSummary(world, war, arms, phase, speed),
  };
  const gain = nextFront - engagement.startFront;
  engagement.frontShift = gain;
  engagement.lead = gain > 1e-8 ? 'attackers' : gain < -1e-8 ? 'defenders' : 'even';
  syncSimultaneousEngagements(world, war, start, current, phase);
  applyWarFatigue(world, war, battleDays);
  war.status = allowedUntil === to ? 'active' : 'paused';
  const endedAt = start + battleDays * gameDay;
  engagement.controlEnd = sectorControllers(world, war, current);
  const changes = sectorChanges(controlBefore, engagement.controlEnd);
  if (changes.length) (engagement.timeline ??= []).push({ type: 'control', at: endedAt, changes });
  recordCombat(world, war, battleDays, endedAt, previous, beforeDays, deployments, emit, { arms, phase });
  if (nextFront >= 1 - 1e-10) finishWar(world, war, 'attackers', endedAt, emit, 'front-limit');
  else if (nextFront <= -1 + 1e-10) finishWar(world, war, 'defenders', endedAt, emit, 'front-limit');
  else if (war.battleDays >= longest - 1e-5) {
    const result = war.history ? 'peace' : nextFront >= 0.6 ? 'attackers' : nextFront <= -0.6 ? 'defenders' : 'peace';
    if (result === 'attackers') war.progress = 1;
    if (result === 'defenders') war.defenseProgress = 1;
    finishWar(world, war, result, endedAt, emit, 'campaign-limit');
  } else {
    const movedSector = current.count !== previous.count || (previous.side && current.side && previous.side !== current.side);
    if (movedSector || engagement.combatDays >= ENGAGEMENT_DAYS - 1e-8) {
      const threshold = movedSector ? 0 : .008;
      const result = gain > threshold ? 'attackers' : gain < -threshold ? 'defenders' : 'draw';
      closeEngagement(war, endedAt, result, movedSector ? 'sector-change' : 'battle-day');
    }
  }
}

function advanceWar(world, war, from, to, emit) {
  if (war.status === 'ended') return;
  const day = oneDay / (world.speed ?? DEFAULT_SPEED);
  let cursor = Math.max(from, war.startsAt);
  const until = battleUntil(world, to, cursor);
  while (cursor < until && war.status !== 'ended') {
    const remaining = war.engagement ? Math.max(.000001, ENGAGEMENT_DAYS - (war.battleDays - war.engagement.startDay)) : ENGAGEMENT_DAYS;
    const next = Math.min(until, cursor + Math.max(1, remaining * day));
    advanceWarStep(world, war, cursor, next, emit);
    cursor = next;
  }
  if (war.status === 'ended') return;
  if (cursor < to || war.status === 'warning') advanceWarStep(world, war, cursor, to, emit);
}

function hash(number, value) {
  let code = number >>> 0;
  for (const letter of value) code = Math.imul(code ^ letter.codePointAt(0), 16777619);
  return code >>> 0;
}

const LIVING_WARS = { most: 6, occupiedShare: 0.08 };

// In the living world each region goes its own way on the game clock, so a faster world has more diplomacy.
function advanceRegions(world, to, emit) {
  const { living } = world;
  const today = Math.floor(gameElapsed(world, to) / oneDay);
  living.diplomacyDay ??= today - 1;
  for (let day = Math.max(living.diplomacyDay + 1, today - 60); day <= today; day += 1) {
    tireOfWar(world, day, to, emit);
    REGIONS.forEach((region, index) => {
      if ((day + index * 3) % 8 === 0) reviewRegion(world, region, `${world.id}:${region}:${day}`, to, emit);
    });
  }
  living.diplomacyDay = today;
}

// Two AI governments whose war is going nowhere stop fighting.
function tireOfWar(world, day, to, emit) {
  for (const war of world.wars) {
    if (war.status !== 'active' || war.history || war.battleDays < 25) continue;
    if (Math.abs(war.progress - war.defenseProgress) < .18 && chance(`${world.id}:${war.attacker}:${war.defender}:${war.declaredAt}:${day}`) < .07) finishWar(world, war, 'peace', to, emit);
  }
}

// Adds a reason to whatever an action reports.
const because = (emit, why, event) => (kind, message, details) => emit(kind, message, { why, ...(event ? { causes: [event].flat() } : {}), ...details });

function reviewRegion(world, region, key, to, emit) {
  const next = stream(key);
  const roll = next();
  if (roll >= .3) return;
  const fighting = new Set(world.wars.filter(war => war.status !== 'ended').flatMap(war => [...war.attackers, ...war.defenders]));
  // While a timeline runs, the countries it is about leave their quarrels to history.
  const free = Object.values(world.nations).filter(nation => nation.life && !nation.occupiedBy && !fighting.has(nation.id) && !world.timeline?.cast.includes(nation.id));
  const locals = free.filter(nation => regionOf(nation) === region).map(nation => [next(), nation]).sort((a, b) => a[0] - b[0]).map(([, nation]) => nation);
  const mine = new Set(locals.map(nation => nation.id));
  const ready = new Set(free.map(nation => nation.id));
  const pacts = status => Object.values(world.relations).filter(entry => entry.status === status && !entry.historical &&
    entry.countries.some(id => mine.has(id)) && entry.countries.every(id => ready.has(id)));
  const doctrineOf = id => world.watcher?.doctrines?.[id] ?? null;
  if (roll < .11) {
    const now = domesticTime(world, to);
    const agitated = id => {
      const n = world.nations[id];
      return Boolean(n && (markOf(n, 'clash', now) || (n.life?.lean?.until > now && n.life.lean.to === 'war') || n.life?.warTarget || ['militarize', 'conquer'].includes(doctrineOf(id))));
    };
    const warRivals = Object.values(world.relations).filter(entry => entry.status === 'rival' &&
      (!entry.historical || entry.countries.some(agitated)) &&
      entry.countries.some(id => mine.has(id)) && entry.countries.every(id => ready.has(id)));
    const wars = world.wars.filter(war => war.status !== 'ended' && !war.history).length;
    const held = Object.values(world.nations).filter(nation => nation.occupiedBy).length;
    let best = null;
    for (const entry of warRivals) {
      for (const [first, second] of [entry.countries, [...entry.countries].reverse()].map(pair => pair.map(id => world.nations[id]))) {
        const ratio = (combatPower(first) || 1) / (combatPower(second) || 1);
        const doc = doctrineOf(first.id);
        const docPush = doc === 'conquer' ? .9 : doc === 'militarize' ? .55 : doc === 'fortify' ? -.8 : 0;
        const targeted = first.life.warTarget === second.id ? 1.5 : 0;
        const appetite = next() + (hasTrait(first, 'warlike') ? .7 : 0) + (hasTrait(first, 'reckless') ? .4 : 0) + (markOf(first, 'clash', now) ? .5 : 0) + (first.life.lean?.until > now ? { war: .7, peace: -.9 }[first.life.lean.to] ?? 0 : 0) +
          docPush + targeted + clamp(Math.log2(ratio) * .3, -.8, .4) - (Math.log2((second.population || 1) / (first.population || 1)) > 2 ? .6 : 0) -
          // The world watches over a country in its first year and a half.
          (second.life.bornAt && now - second.life.bornAt < 540 * GAME_DAY ? 1.1 : 0);
        if (appetite > (best?.appetite ?? .75) && !declarationBlocker(world, first, second, to)) best = { appetite, first, second, pushed: targeted > 0 || docPush > 0 || (first.life.lean?.until > now && first.life.lean.to === 'war') };
      }
    }
    if (!best) return;
    const cap = (world.timeline ? 2 : LIVING_WARS.most) + (best.pushed ? 3 : 0);
    if (wars >= cap || (!best.pushed && held > Object.keys(world.nations).length * LIVING_WARS.occupiedShare)) return;
    if (best.first.life.warTarget === best.second.id) delete best.first.life.warTarget;
    const clash = markOf(best.first, 'clash', to && now);
    const why = clash?.message || (hasTrait(best.first, 'warlike') ? `${best.first.leader} has wanted this war for a long time.` : 'The two countries have been rivals for years.');
    declare(world, best.first, best.second, to, because(emit, why, [clash?.event, best.first.life.lean?.to === 'war' && best.first.life.lean.until > now ? best.first.life.lean.event : null].filter(Boolean)), undefined, { why });
    return;
  }
  if (roll < .24) {
    for (const nation of locals) {
      const doc = doctrineOf(nation.id);
      const hostile = doc === 'conquer' ? true : doc === 'fortify' ? false : roll < .17;
      const other = free.find(entry => entry.id !== nation.id && nearby(nation, entry) && !relation(world, nation.id, entry.id));
      if (!other) continue;
      if (hostile) pact(world, nation, other, 'rival', to, because(emit, doc === 'conquer' ? `${nation.name} is looking for room to grow.` : hasTrait(nation, 'paranoid') ? `${nation.leader} sees enemies everywhere.` : `An old quarrel over the border between them has flared up.`));
      else if (!allianceLimitBlocker(world, nation, other) && (doc === 'fortify' || wouldAlly(world, nation, other))) pact(world, nation, other, 'proposeAlliance', to, because(emit, nation.democratic === other.democratic ? 'Their governments see the world the same way.' : 'Both fear the same neighbours.'));
      else continue;
      return;
    }
    return;
  }
  const ending = pick([...pacts(roll < .275 ? 'rival' : 'allied'), null], next());
  if (!ending) return;
  const [first, second] = ending.countries.map(id => world.nations[id]);
  if (ending.status === 'allied') pact(world, first, second, 'breakAlliance', to, because(emit, `${first.leader} and ${second.leader} could not agree.`));
  else {
    delete world.relations[relationKey(first.id, second.id)];
    emit('diplomacy', `${first.name} and ${second.name} settle their quarrel.`);
  }
}

function advanceAi(world, to, emit) {
  if (world.living) advanceRegions(world, to, emit);
  if ((world.activeUntil ?? 0) < to) return;
  world.nextAiDiplomacyAt ??= (world.startedAt ?? to) + 18 * hour;
  if (to < world.nextAiDiplomacyAt) return;
  world.nextAiDiplomacyAt = to + 18 * hour;

  const occupied = new Set(world.wars.filter(war => war.status !== 'ended').flatMap(war => [...war.attackers, ...war.defenders]));
  const unclaimed = Object.values(world.nations).filter(nation => !nation.occupiedBy && !occupied.has(nation.id));
  const seed = Math.floor(to / hour);
  const selections = unclaimed.map(nation => [hash(seed, nation.id), nation]).sort((left, right) => left[0] - right[0]);
  // Keep voluntary intervention by established game rivals in already-active wars.
  for (const war of world.wars) {
    if (war.history) continue;
    if (war.status !== 'active' || to > war.startsAt + 36 * hour || battleUntil(world, to) < to) continue;
    for (const side of ['defenders', 'attackers']) {
      const opposing = war[otherSide(side)];
      const volunteer = selections.find(([score, nation]) => score % 4 === 0 && !war.allyCalls?.[nation.id] &&
        !allyIneligibility(world, war, nation, side) && opposing.some(id => {
          const feud = relation(world, nation.id, id);
          return feud?.status === 'rival' && !feud.historical;
        }));
      if (volunteer) {
        intervene(world, volunteer[1], war, side, to, emit);
        return;
      }
    }
  }

  if (world.living) return;
  const ready = id => Object.hasOwn(world.nations, id) &&
    !world.nations[id].occupiedBy && !occupied.has(id);
  const rivalries = Object.values(world.relations).filter(entry => entry.status === 'rival' && !entry.historical && entry.countries.every(ready));
  if (rivalries.length && hash(seed, 'declarations') % 3 === 0) {
    const entry = rivalries[seed % rivalries.length];
    const first = world.nations[entry.rivalBy?.[0] ?? entry.countries[0]];
    const second = world.nations[entry.countries.find(id => id !== first.id)];
    if (first.happiness >= 50 && combatPower(first) >= combatPower(second) * 0.85 &&
        !world.wars.some(war => war.endedAt + peaceTruce > to &&
          [war.attacker, war.defender].includes(first.id) && [war.attacker, war.defender].includes(second.id))) {
      declare(world, first, second, to, emit);
      return;
    }
  }

  for (const [score, nation] of selections.slice(0, 20)) {
    const other = selections.find(([, candidate]) => candidate.id !== nation.id &&
      nearby(nation, candidate) && !relation(world, nation.id, candidate.id))?.[1];
    if (!other) continue;
    if (score % 3 === 0) pact(world, nation, other, 'rival', to, emit);
    else if (!allianceLimitBlocker(world, nation, other) && wouldAlly(world, nation, other)) {
      pact(world, nation, other, 'proposeAlliance', to, emit);
    } else continue;
    return;
  }
}

export function advanceDiplomacy(world, from, to, emit) {
  if (to <= from) return;
  const cutoff = world.continuousCombatAt;
  if (from < cutoff && cutoff < to) {
    advanceDiplomacy(world, from, cutoff, emit);
    advanceDiplomacy(world, cutoff, to, emit);
    return;
  }
  world.wars ??= [];
  world.relations ??= {};
  for (const war of world.wars) {
    advanceWar(world, war, from, to, emit);
    // Who joins a war of record, and when, is for history to say.
    if (war.history) continue;
    if ((world.activeUntil ?? 0) >= to) reviewAllyCalls(world, war, to, emit);
  }
  const ended = world.wars.filter(war => war.status === 'ended').sort((a, b) => b.endedAt - a.endedAt);
  if (ended.length > 50) {
    const expired = new Set(ended.slice(50).filter(war => war.endedAt + returnBriefingWindow <= to).map(war => war.id));
    if (expired.size) world.wars = world.wars.filter(war => !expired.has(war.id));
  }
  advanceAi(world, to, emit);
}
