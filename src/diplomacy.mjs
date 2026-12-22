import { endShield, shieldBlocker } from './features/protection.mjs';
import { addAggression, AI_WAR, alliancePenalty, answerToCoalition, COALITION, coalitionBlocker, declarationAggression,
  planAiWar, reclaiming, REPUTATION, settlementAggression } from './features/reputation.mjs';
import { treatyBlocker } from './features/treaties.mjs';
import { clearBoost, setBoost } from './boosts.mjs';
import { DEFAULT_SPEED, domesticTime, gameElapsed, gameTimeAt } from './clock.mjs';
import { BATTLE_SCALES, combatPower, computeCombinedArms, mobilizeBattle, readiness, applyUnitLosses, capDeployedUnits, recordMilitaryLosses } from './battle-units.mjs';
import { economyBasis, formatDollars, strategicTraits } from './domestic.mjs';
import { INTELLIGENCE, spyPoints } from './intelligence.mjs';
import { battlePlace, frontOrder, sectorCountOf, sectorName } from './battle-places.mjs';
import { sectorThresholdsFor, sectorUnit } from './sectors.mjs';
import { nearby } from './geography.mjs';
import { GAME_DAY, markOf } from './events.mjs';
import { hasTrait, regionOf, REGIONS } from './leaders.mjs';
import { chance, pick, stream } from './seeded.mjs';
import { LONG_PUSH, fadeFates, fateOf, pushEvents } from './watcher/pushes.mjs';

const hour = 60 * 60 * 1000;
const oneDay = 24 * 60 * 60 * 1000;
const presenceWindow = 45 * 1000;
const declarationDelay = 24 * hour;
const peaceTruce = 24 * hour;
const returnBriefingWindow = 7 * oneDay;
const skirmishCooldown = 6 * hour;
const sideLimit = 4;
const allyReviewDelay = 60_000;
const allyRetryDays = 7;
const aidOffers = [0, 10, 20, 30];
export const ALLIANCE_OUTREACH_COST = 10;
export const ALLIANCE_OUTREACH_GAIN = 8;
const outreachRules = { boost: 15, goodwillCap: 15, goodwillDecayDays: 7, allianceThreshold: 58, happinessMinimum: 25 };
const outreachPlans = [
  { id: 'cultural', name: 'Cultural exchange', cost: INTELLIGENCE.outreachCost, hours: 24, goodwill: 4,
    description: 'Our delegation will host public exchanges with their citizens and cultural institutions.' },
  { id: 'delegation', name: 'Goodwill delegation', cost: INTELLIGENCE.outreachCost, hours: 12, goodwill: 5,
    description: 'Our envoy will make a short official visit to build goodwill with their government.' },
  { id: 'joint', name: 'Joint initiative', cost: INTELLIGENCE.outreachCost, hours: 24, closeness: ALLIANCE_OUTREACH_GAIN,
    description: 'Invite our ally to sponsor a joint diplomatic program and strengthen the alliance.' },
];
const jointPlan = outreachPlans.find(plan => plan.id === 'joint');
export const SUPPORT_CAMPAIGN = { cost: 10, days: 5, perDay: 2 };
export const SUPPORT_ACTIONS = [
  { id: 'address', name: 'National address', cost: 8, days: 1, chance: 80, boost: 3 },
  { id: 'briefings', name: 'Open briefings for the press', cost: 12, days: 3, chance: 75, boost: 6 },
  { id: 'relief', name: 'Aid for military families', cost: 16, days: 4, chance: 85, boost: 8 },
  { id: 'coalition', name: 'Build a cross-party consensus', cost: 20, days: 5, chance: 60, boost: 10 },
];
export const supportChance = (nation, action) => Math.min(95, Math.max(20, Math.round(action.chance + ((nation.approval ?? 55) - 55) * .3)));
// Alliances formed in play are limited. Dated historical pacts do not count against the limit.
export const ALLIANCE_LIMIT = 5;
export const WAR_DECLARATION = { baseCost: 20, mismatchCost: 15, maxExtra: 40 };
export const FRONT_SECTORS = 4;
// How far the front must move before each sector falls.
export const sectorThresholds = [.2, .4, .6, .8];
const combatReportDays = .25;
const combatReportMs = 60_000;
export const ENGAGEMENT_DAYS = 1;

export const BATTLE_STANCES = {
  assault: {
    id: 'assault', label: 'Press assault', short: 'Assault',
    summary: '+22% push power, +28% losses, +25% cost',
    powerOffense: 1.22, powerDefense: 0.94, speedBonus: 1.15, troopLoss: 1.28, equipLoss: 1.22, cost: 1.25,
  },
  balanced: {
    id: 'balanced', label: 'Standard ops', short: 'Standard',
    summary: 'Balanced push, attrition, and war spending',
    powerOffense: 1, powerDefense: 1, speedBonus: 1, troopLoss: 1, equipLoss: 1, cost: 1,
  },
  fortify: {
    id: 'fortify', label: 'Dig in', short: 'Fortified',
    summary: '+18% defensive hold, −26% losses, slower push',
    powerOffense: 0.88, powerDefense: 1.18, speedBonus: 0.78, troopLoss: 0.74, equipLoss: 0.8, cost: 0.85,
  },
  bombard: {
    id: 'bombard', label: 'Combined strike', short: 'Bombard',
    summary: '+25% air/armor/naval weight, −20% troop losses, +20% cost',
    powerOffense: 1.08, powerDefense: 1.06, speedBonus: 1.04, troopLoss: 0.8, equipLoss: 1.18, cost: 1.2,
  },
};

export const BATTLE_PHASES = [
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

export const PEACE_CLAUSES = {
  reparations: {
    id: 'reparations',
    name: 'War reparations',
    summary: 'The defeated side pays 10% of daily income to the victor for 14 real days.',
    minSectors: 1,
    aiWeight: 0.15,
    durationMs: 14 * oneDay,
    rate: 0.10,
  },
  dmz: {
    id: 'dmz',
    name: 'Demilitarised zone',
    summary: 'Imposes −15% combat power and bars war declarations against the victor for 14 real days.',
    minSectors: 1,
    aiWeight: 0.20,
    durationMs: 14 * oneDay,
  },
  puppet: {
    id: 'puppet',
    name: 'Puppet state',
    summary: 'Installs a client government paying 12% income tribute and aligned in diplomacy (requires 2+ held sectors).',
    minSectors: 2,
    aiWeight: 0.45,
  },
};

export const STATECRAFT = {
  tradeMaxPartners: 5,
  tradeBonusPct: 4,
  sanctionCost: 10,
  sanctionPenaltyPct: 6,
  sanctionSelfCostPct: 2,
  lendLeaseDays: [2, 5, 10],
  lendLeaseBoostDays: 5,
  lendLeaseCooldownDays: 3,
  cableMaxLength: 400,
  cableNoteLength: 280,
  cableCooldownMs: 10_000,
  maxWorldCables: 200,
};

export const DIPLOMACY_ACTIONS = new Set([
  'proposeAlliance', 'acceptAlliance', 'breakAlliance', 'rival', 'clearRival',
  'declareWar', 'skirmish', 'joinWar', 'callAlly', 'declineAlly', 'offerPeace', 'acceptPeace', 'supportCampaign', 'warSupportAction', 'spyPressure', 'setBattleStance', 'foreignOutreach', 'strengthenAlliance',
  'jointOutreach', 'decideJointOutreach',
  'proposeTrade', 'acceptTrade', 'endTrade', 'sendLendLease', 'imposeSanctions', 'liftSanctions', 'releaseOccupied', 'sendCable', 'readCables',
]);

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const relationKey = (left, right) => [left, right].sort().join('|');
const outreachKey = (from, to) => `${from}|${to}`;
const includes = (war, id) => war.attackers.includes(id) || war.defenders.includes(id);
const conflict = (world, id) => world.wars.find(war => war.status !== 'ended' && includes(war, id));
const relation = (world, left, right) => world.relations[relationKey(left, right)];

function fail(message) {
  throw new Error(message);
}

function spendSpyPoints(nation, cost) {
  if (spyPoints(nation) < cost) fail(`You need ${cost} spy points.`);
  nation.spyPoints = spyPoints(nation) - cost;
}

function targetFor(world, nation, id) {
  if (typeof id !== 'string' || id === nation.id || !Object.hasOwn(world.nations, id)) {
    fail('Choose another country on the map.');
  }
  return world.nations[id];
}

function recordRelation(world, left, right, status, now, details = {}) {
  const countries = [left, right].sort();
  world.relations[countries.join('|')] = { countries, status, since: now, ...details };
}

function allianceRestriction(world, nation, other, current) {
  if (current?.status === 'allied') return 'These countries already have an alliance.';
  if (current?.status === 'proposed') return 'An alliance proposal is already on the table.';
  const coalition = coalitionBlocker(world, nation, other);
  if (coalition) return coalition;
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

function outreachGoodwill(world, key, now) {
  const record = world.outreachGoodwill?.[key];
  if (!record) return 0;
  const decayInterval = outreachRules.goodwillDecayDays * oneDay;
  const elapsed = gameElapsed(world, now) - record.elapsed;
  return Math.max(0, record.points - Math.floor(Math.max(0, elapsed) / decayInterval));
}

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

function aiAlliancePreview(world, nation, other, now) {
  const key = outreachKey(nation.id, other.id);
  const goodwill = outreachGoodwill(world, key, now);
  const active = world.outreach?.[key] > now;
  const happiness = other.happiness ?? 50;
  const score = Math.round(allianceAffinity(world, nation, other) + goodwill - alliancePenalty(world, nation, now));
  const currentScore = clamp(score + (active ? outreachRules.boost : 0), 0, 100);
  const afterScore = clamp(score + outreachRules.boost, 0, 100);
  const meetsHappiness = happiness >= outreachRules.happinessMinimum;
  const currentAccepted = meetsHappiness && currentScore >= outreachRules.allianceThreshold;
  const afterAccepted = meetsHappiness && afterScore >= outreachRules.allianceThreshold;
  return { goodwill, active, currentScore, afterScore, currentAccepted, afterAccepted, meetsHappiness };
}

function markOutreachAlliance(world, nation, other, now) {
  for (const key of [outreachKey(nation.id, other.id), outreachKey(other.id, nation.id)]) {
    const campaign = world.outreachCampaigns?.[key];
    if (campaign && campaign.endsAt > now) campaign.allianceSigned = true;
  }
}

function cleanOptionalNote(value, max = STATECRAFT.cableNoteLength) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') fail('Enter a valid diplomatic message.');
  const clean = value.trim().replace(/\s+/gu, ' ');
  if (!clean) return null;
  if (clean.length > max || /[\p{Cc}\p{Cf}]/u.test(clean)) fail(`Diplomatic notes must be 1–${max} characters.`);
  return clean;
}

function pushCable(world, cable) {
  const cables = (world.cables ??= []);
  cables.unshift({ id: crypto.randomUUID(), ...cable });
  if (cables.length > STATECRAFT.maxWorldCables) cables.length = STATECRAFT.maxWorldCables;
}

function activeTradeCount(world, nationId) {
  return Object.values(world.economicPacts ?? {}).filter(entry => entry.status === 'active' && entry.countries.includes(nationId)).length;
}

export function canProposeAiTrade(world, nation, other, now) {
  if (!nation || !other || nation.id === other.id || other.owner) return false;
  const key = relationKey(nation.id, other.id);
  const current = world.economicPacts?.[key];
  if (current?.status === 'active' || current?.status === 'proposed') return false;
  if (activeTradeCount(world, nation.id) >= STATECRAFT.tradeMaxPartners) return false;
  if (activeTradeCount(world, other.id) >= STATECRAFT.tradeMaxPartners) return false;
  const homeWar = conflict(world, nation.id);
  if (homeWar && homeWar === conflict(world, other.id)) return false;
  if (coalitionBlocker(world, nation, other)) return false;
  const rel = relation(world, nation.id, other.id);
  if (rel?.rivalBy?.length) return false;
  if (world.sanctions?.[outreachKey(nation.id, other.id)] || world.sanctions?.[outreachKey(other.id, nation.id)]) return false;
  const preview = aiAlliancePreview(world, nation, other, now);
  const allied = rel?.status === 'allied';
  const happiness = other.happiness ?? 50;
  const stabilityScore = 100 - Math.abs((nation.happiness ?? 50) - happiness) + preview.goodwill + (preview.active ? outreachRules.boost : 0);
  if (!allied && (!preview.meetsHappiness || stabilityScore < 50)) return false;
  return true;
}

function tradeAction(world, nation, other, type, now, emit) {
  const key = relationKey(nation.id, other.id);
  const pacts = (world.economicPacts ??= {});
  const current = pacts[key];
  if (type === 'endTrade') {
    if (!current) fail('There is no trade agreement or proposal to end.');
    delete pacts[key];
    emit('diplomacy', current.status === 'active'
      ? `${nation.name} ended its trade agreement with ${other.name}.`
      : `The trade proposal between ${nation.name} and ${other.name} was withdrawn.`);
    return;
  }
  const rel = relation(world, nation.id, other.id);
  const homeWar = conflict(world, nation.id);
  if (homeWar && homeWar === conflict(world, other.id)) fail('Settle your war before opening trade.');
  const coalition = coalitionBlocker(world, nation, other);
  if (coalition) fail(coalition);
  if (rel?.rivalBy?.length) fail('End the rivalry before signing a trade agreement.');
  if (world.sanctions?.[outreachKey(nation.id, other.id)] || world.sanctions?.[outreachKey(other.id, nation.id)]) {
    fail('Lift economic sanctions before signing a trade agreement.');
  }
  if (type === 'acceptTrade') {
    if (current?.status !== 'proposed' || current.proposedBy !== other.id) fail('There is no incoming trade proposal.');
    if (activeTradeCount(world, nation.id) >= STATECRAFT.tradeMaxPartners) fail(`You already have the maximum ${STATECRAFT.tradeMaxPartners} active trade agreements.`);
    if (activeTradeCount(world, other.id) >= STATECRAFT.tradeMaxPartners) fail(`${other.name} already has the maximum number of trade agreements.`);
    pacts[key] = { countries: [nation.id, other.id].sort(), status: 'active', since: now };
    emit('diplomacy', `${nation.name} and ${other.name} signed a bilateral trade agreement.`);
    return;
  }
  if (current?.status === 'active') fail('These countries already have a trade agreement.');
  if (current?.status === 'proposed') fail('A trade proposal is already pending.');
  if (activeTradeCount(world, nation.id) >= STATECRAFT.tradeMaxPartners) fail(`You already have the maximum ${STATECRAFT.tradeMaxPartners} active trade agreements.`);
  if (other.owner) {
    pacts[key] = { countries: [nation.id, other.id].sort(), status: 'proposed', proposedBy: nation.id, since: now };
    emit('diplomacy', `${nation.name} proposed a trade agreement with ${other.name}.`);
  } else {
    const preview = aiAlliancePreview(world, nation, other, now);
    const allied = rel?.status === 'allied';
    const happiness = other.happiness ?? 50;
    const stabilityScore = 100 - Math.abs((nation.happiness ?? 50) - happiness) + preview.goodwill + (preview.active ? outreachRules.boost : 0);
    if (!allied && (!preview.meetsHappiness || stabilityScore < 50)) {
      fail(`${other.name} declined a trade agreement for now. Build goodwill or improve stability first.`);
    }
    if (activeTradeCount(world, other.id) >= STATECRAFT.tradeMaxPartners) fail(`${other.name} already has the maximum number of trade agreements.`);
    pacts[key] = { countries: [nation.id, other.id].sort(), status: 'active', since: now };
    emit('diplomacy', `${nation.name} and ${other.name} signed a bilateral trade agreement.`);
  }
}

export function lendLeaseAmount(nation, days) {
  return Math.round((economyBasis(nation) || 100) * days);
}

function sendLendLease(world, nation, other, days, now, emit) {
  if (!STATECRAFT.lendLeaseDays.includes(days)) {
    fail(`Choose a lend-lease package worth ${STATECRAFT.lendLeaseDays.join(', ')} days of income.`);
  }
  const amount = lendLeaseAmount(nation, days);
  const war = conflict(world, other.id);
  if (!war) fail(`${other.name} is not currently engaged in a war.`);
  const otherSideName = warSide(war, other.id);
  const opposing = war[otherSide(otherSideName)];
  if (opposing.includes(nation.id)) fail('You cannot send lend-lease to an enemy.');
  const rel = relation(world, nation.id, other.id);
  const allied = rel?.status === 'allied';
  const sameSide = war[otherSideName].includes(nation.id);
  const fightingRival = opposing.some(id => relation(world, nation.id, id)?.status === 'rival');
  if (!allied && !sameSide && !fightingRival) {
    fail('Lend-lease requires an alliance, shared coalition, or a rival on the opposing side.');
  }
  const key = outreachKey(nation.id, other.id);
  const elapsed = gameElapsed(world, now);
  const cooldownUntil = world.lendLeaseCooldowns?.[key] ?? 0;
  if (elapsed < cooldownUntil) fail('Your logistics desk needs 3 game days between lend-lease shipments to the same country.');
  if ((nation.treasury ?? 0) < amount) fail(`You need ${formatDollars(amount)} in the treasury for that lend-lease package.`);
  nation.treasury -= amount;
  other.treasury = (other.treasury ?? 0) + amount;
  other.lendLeaseUntil = Math.max(other.lendLeaseUntil ?? 0, elapsed + STATECRAFT.lendLeaseBoostDays * oneDay);
  (world.lendLeaseCooldowns ??= {})[key] = elapsed + STATECRAFT.lendLeaseCooldownDays * oneDay;
  if (allied) improveCloseness(rel, 4);
  emit('diplomacy', `${nation.name} sent a ${formatDollars(amount)} wartime lend-lease package to ${other.name}.`);
}

function sanctionAction(world, nation, other, impose, now, emit) {
  const sanctions = (world.sanctions ??= {});
  const key = outreachKey(nation.id, other.id);
  if (!impose) {
    if (!sanctions[key]) fail('You have not imposed sanctions on this country.');
    delete sanctions[key];
    emit('diplomacy', `${nation.name} lifted economic sanctions on ${other.name}.`);
    return;
  }
  if (sanctions[key]) fail('Sanctions are already in place against this country.');
  if (relation(world, nation.id, other.id)?.status === 'allied') fail('End your alliance before imposing sanctions.');
  if ((nation.influence ?? 0) < STATECRAFT.sanctionCost) fail(`You need ${STATECRAFT.sanctionCost} influence to impose sanctions.`);
  nation.influence -= STATECRAFT.sanctionCost;
  sanctions[key] = { from: nation.id, to: other.id, since: now };
  const tradeKey = relationKey(nation.id, other.id);
  if (world.economicPacts?.[tradeKey]) delete world.economicPacts[tradeKey];
  emit('diplomacy', `${nation.name} imposed economic sanctions on ${other.name}.`);
}

function releaseOccupied(world, nation, other, now, emit) {
  const fullOccupation = other.occupiedBy === nation.id;
  const isPuppet = other.puppetOf === nation.id;
  const heldSectors = Array.isArray(other.territoryHoldings) && other.territoryHoldings.includes(nation.id);
  if (!fullOccupation && !heldSectors && !isPuppet) fail(`Your country does not hold occupied territory or a puppet government in ${other.name}.`);
  if (fullOccupation) delete other.occupiedBy;
  if (isPuppet) delete other.puppetOf;
  if (heldSectors) {
    const remaining = other.territoryHoldings.map(holder => holder === nation.id ? null : holder);
    if (remaining.some(Boolean)) other.territoryHoldings = remaining;
    else delete other.territoryHoldings;
  }
  nation.approval = clamp((nation.approval ?? 55) + 6, 0, 100);
  nation.happiness = clamp((nation.happiness ?? 55) + 4, 0, 100);
  addAggression(world, nation, -REPUTATION.restore, now);
  const key = outreachKey(nation.id, other.id);
  const existing = outreachGoodwill(world, key, now);
  (world.outreachGoodwill ??= {})[key] = { points: Math.min(outreachRules.goodwillCap, existing + 10), elapsed: gameElapsed(world, now) };
  emit('diplomacy', `${nation.name} restored sovereignty to ${other.name}.`);
}

function sendCable(world, nation, action, now) {
  const text = cleanOptionalNote(action.message, STATECRAFT.cableMaxLength);
  if (!text) fail(`Enter a diplomatic cable between 1 and ${STATECRAFT.cableMaxLength} characters.`);
  const last = world.cableRateLimit?.[nation.id] ?? 0;
  if (now - last < STATECRAFT.cableCooldownMs) fail('Wait a few seconds before sending another diplomatic cable.');
  let recipients;
  let scope = 'bilateral';
  let warId = null;
  if (action.warId) {
    const war = world.wars.find(entry => entry.id === action.warId && entry.status !== 'ended');
    const side = war && warSide(war, nation.id);
    if (!side) fail('You can only send coalition dispatches inside an active war you are part of.');
    recipients = war[side].filter(id => id !== nation.id);
    if (!recipients.length) fail('There are no other coalition members to receive this dispatch.');
    scope = 'coalition';
    warId = war.id;
  } else {
    const other = targetFor(world, nation, action.target);
    recipients = [other.id];
  }
  (world.cableRateLimit ??= {})[nation.id] = now;
  pushCable(world, {
    from: nation.id, senderName: nation.name, recipients, scope, warId, message: text, at: now,
  });
}

function readCables(world, nation, cableId) {
  const player = world.players?.[nation.owner];
  if (!player) return;
  const incoming = (world.cables ?? []).filter(cable => cable.recipients?.includes(nation.id));
  const read = new Set(player.cablesRead ?? []);
  if (cableId === 'all' || !cableId) {
    for (const cable of incoming) read.add(cable.id);
  } else {
    if (!incoming.some(cable => cable.id === cableId)) fail('Cable not found.');
    read.add(cableId);
  }
  player.cablesRead = [...read].filter(id => incoming.some(cable => cable.id === id)).slice(-STATECRAFT.maxWorldCables);
}

export function viewCables(world, nation) {
  if (!nation?.owner) return null;
  const read = new Set(world.players?.[nation.owner]?.cablesRead ?? []);
  const items = (world.cables ?? [])
    .filter(cable => cable.from === nation.id || cable.recipients?.includes(nation.id))
    .slice(0, 60)
    .map(cable => ({
      ...cable,
      unread: cable.from !== nation.id && !read.has(cable.id),
    }));
  return { unread: items.filter(item => item.unread).length, items };
}

export function viewStatecraft(world, nation, now) {
  if (!nation?.id) return null;
  const elapsed = gameElapsed(world, now);
  const trade = Object.values(world.economicPacts ?? {}).filter(entry => entry.countries.includes(nation.id));
  const sanctions = Object.values(world.sanctions ?? {}).filter(entry => entry.from === nation.id || entry.to === nation.id);
  const occupied = Object.values(world.nations).filter(other =>
    other.occupiedBy === nation.id || other.territoryHoldings?.includes(nation.id) || other.puppetOf === nation.id,
  ).map(other => ({
    id: other.id,
    full: other.occupiedBy === nation.id,
    puppet: other.puppetOf === nation.id,
    sectors: (other.territoryHoldings ?? []).filter(holder => holder === nation.id).length,
    traits: strategicTraits(other).labels,
  }));
  const reparations = Object.values(world.reparations ?? {}).filter(rep =>
    (!rep.until || rep.until > now) && (rep.from === nation.id || rep.to === nation.id),
  );
  const dmzs = Object.values(world.dmzs ?? {}).filter(entry =>
    (!entry.until || entry.until > now) && (entry.target === nation.id || entry.by === nation.id),
  );
  const lendLeaseCooldowns = Object.fromEntries(
    Object.entries(world.lendLeaseCooldowns ?? {})
      .filter(([key, until]) => key.startsWith(`${nation.id}|`) && until > elapsed)
      .map(([key, until]) => [key.split('|')[1], Math.ceil((until - elapsed) / oneDay)]),
  );
  const targets = nation.owner ? Object.values(world.nations).filter(other => other.id !== nation.id) : [];
  const warCosts = Object.fromEntries(targets.map(other => [other.id, declarationCost(nation, other)]));
  const warReputation = Object.fromEntries(targets.map(other => [other.id, declarationAggression(nation, other)]));
  return {
    trade, sanctions, occupied, reparations, dmzs, lendLeaseCooldowns, warCosts, warReputation,
    lendLeaseActive: (nation.lendLeaseUntil ?? 0) > elapsed,
  };
}

function pact(world, nation, other, action, now, emit, note) {
  const current = relation(world, nation.id, other.id);
  const key = relationKey(nation.id, other.id);
  const rivals = current?.rivalBy ?? [];
  if (action === 'proposeAlliance') {
    const blocker = allianceRestriction(world, nation, other, current);
    if (blocker) fail(blocker);
    if (other.owner) {
      const cleanNote = cleanOptionalNote(note);
      recordRelation(world, nation.id, other.id, 'proposed', now, { proposedBy: nation.id, ...(cleanNote ? { note: cleanNote } : {}) });
      if (cleanNote) pushCable(world, { from: nation.id, senderName: nation.name, recipients: [other.id], scope: 'proposal', message: `Alliance proposal: ${cleanNote}`, at: now });
      emit('diplomacy', `${nation.name} proposed an alliance with ${other.name}.`);
    } else {
      if (!aiAlliancePreview(world, nation, other, now).currentAccepted) {
        const wary = alliancePenalty(world, nation, now) ? ' Your aggressor reputation counts against you.' : '';
        fail(`${other.name} declined for now. Shared rivals, similar politics, strength, stable leadership and outreach improve your chances.${wary}`);
      }
      recordRelation(world, nation.id, other.id, 'allied', now);
      markOutreachAlliance(world, nation, other, now);
      emit('diplomacy', `${nation.name} and ${other.name} signed an alliance.`);
    }
    return;
  }
  if (action === 'acceptAlliance') {
    if (current?.status !== 'proposed' || current.proposedBy !== other.id) fail('There is no incoming alliance proposal.');
    const limit = allianceLimitBlocker(world, nation, other);
    if (limit) fail(limit);
    recordRelation(world, nation.id, other.id, 'allied', now);
    markOutreachAlliance(world, nation, other, now);
    emit('diplomacy', `${nation.name} and ${other.name} signed an alliance.`);
    return;
  }
  if (action === 'breakAlliance') {
    if (!['allied', 'proposed'].includes(current?.status)) fail('There is no alliance or proposal to end.');
    delete world.relations[key];
    (world.relationOverrides ??= {})[key] = true;
    emit('diplomacy', current.status === 'allied' ? `${nation.name} ended its alliance with ${other.name}.` :
      `The alliance proposal between ${nation.name} and ${other.name} was withdrawn.`);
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

export function declarationBlocker(world, nation, other, now) {
  if (conflict(world, nation.id) || conflict(world, other.id)) return 'One of these countries is already involved in a war.';
  if (nation.puppetOf === other.id) return `A puppet government cannot declare war on ${other.name}.`;
  if (relation(world, nation.id, other.id)?.status === 'allied') return 'End the alliance before declaring war.';
  const dmz = Object.values(world.dmzs ?? {}).find(entry => entry.target === nation.id && entry.by === other.id && entry.until > now);
  if (dmz) return `A demilitarised zone prevents declaring war on ${other.name}.`;
  const nap = treatyBlocker(world, nation, other, now);
  if (nap) return nap;
  const recent = world.wars.some(war => war.status === 'ended' && war.endedAt + peaceTruce > now &&
    [war.attacker, war.defender].includes(nation.id) && [war.attacker, war.defender].includes(other.id));
  if (recent) return 'The truce remains in force for 24 real hours after peace.';
  return shieldBlocker(world, nation, other, now);
}

// Attacking a much weaker country costs more political capital.
export function declarationCost(nation, other) {
  const mismatch = Math.log2(Math.max(1, (combatPower(nation) || 1) / (combatPower(other) || 1)));
  return Math.round(WAR_DECLARATION.baseCost + Math.min(WAR_DECLARATION.maxExtra, mismatch * WAR_DECLARATION.mismatchCost));
}

// `details` marks a war an AI government chose to start against a player: its limited aim and any partners.
function declare(world, nation, other, now, emit, queueMail, details = {}) {
  const blocked = declarationBlocker(world, nation, other, now);
  if (blocked) fail(blocked);
  const cost = nation.owner ? declarationCost(nation, other) : 0;
  if (cost && (nation.influence ?? 0) < cost) fail(`You need ${cost} influence to declare war on ${other.name}.`);

  const requiresPlayerWarning = Boolean(other.owner);
  const war = {
    id: crypto.randomUUID(), attacker: nation.id, defender: other.id,
    attackers: [nation.id], defenders: [other.id],
    declaredAt: now, startsAt: now + (requiresPlayerWarning ? declarationDelay : 0),
    status: requiresPlayerWarning ? 'warning' : 'active', requiresPlayerWarning,
    progress: 0, defenseProgress: 0, battleDays: 0, ...details,
  };
  if (requiresPlayerWarning) {
    if (typeof queueMail !== 'function') fail('Player war notifications are unavailable. Try again later.');
    const queued = queueMail(other.owner, { kind: 'war', attacker: nation.name, defender: other.name, startsAt: war.startsAt, warId: war.id });
    if (queued === 'pending') war.noticePending = true;
  }
  if (cost) nation.influence -= cost;
  addAggression(world, nation, declarationAggression(nation, other), now);
  const tradeKey = relationKey(nation.id, other.id);
  if (world.economicPacts?.[tradeKey]) delete world.economicPacts[tradeKey];
  world.wars.unshift(war);
  const headline = !details.aim ? `${nation.name} declared war on ${other.name}.`
    : details.aim.motive === 'coalition' ? `A coalition led by ${nation.name} declared war on ${other.name}.`
      : `${nation.name} saw an opening and declared war on ${other.name}.`;
  const warning = requiresPlayerWarning ? ' Combat may begin in 24 real hours.' : '';
  emit('war', `${headline}${warning}`);
  endShield(world, nation, now);
}

function canIntervene(world, nation, friends, opponents) {
  const ally = friends.some(id => relation(world, nation.id, id)?.status === 'allied');
  const rival = opponents.some(id => relation(world, nation.id, id)?.status === 'rival');
  const opposingAlly = opponents.some(id => relation(world, nation.id, id)?.status === 'allied');
  return (ally || rival) && !opposingAlly;
}

const warSide = (war, id) => war.attackers.includes(id) ? 'attackers' : war.defenders.includes(id) ? 'defenders' : null;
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

export function allianceCloseness(world, pact, now) {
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

function aidChance(world, pact, ally, defensive, spend, now) {
  const baseline = (defensive ? 19 : 7) + allianceCloseness(world, pact, now) * .4
    + clamp(ally.happiness ?? 55, 0, 100) * .25;
  return Math.round(baseline + (95 - baseline) * spend / 40);
}

function retryTime(world, call, now) {
  return call.retryAt ?? gameElapsed(world, call.reviewAt ?? now) + allyRetryDays * oneDay;
}

function canOfferAid(world, call, nation, ally, spend, now) {
  if (!call || call.status === 'ineligible') return true;
  if (ally.owner) return false;
  if (call.status === 'declined') return gameElapsed(world, now) >= retryTime(world, call, now);
  return call.status === 'considering' && call.automatic && call.from === nation.id && spend > 0;
}

function allianceAidTerms(world, war, side, nation, ally, pact, call, reason, now) {
  const offers = !reason && pact?.status === 'allied' ? (ally.owner ? [0] : aidOffers) : [];
  const defensive = side === 'defenders' || (call?.status === 'considering' && call.homeDefense) || homeDefense(war, nation.id);
  return { defensive, offers: offers.filter(spend => canOfferAid(world, call, nation, ally, spend, now)) };
}

function callAlly(world, war, nation, target, spend, now, emit) {
  const side = warSide(war, nation.id);
  if (!side || relation(world, nation.id, target.id)?.status !== 'allied') fail('Call an ally of your country from within this war.');
  const reason = allyIneligibility(world, war, target, side);
  if (reason) fail(reason);
  if (!aidOffers.includes(spend) || (target.owner && spend > 0)) fail('Choose a valid influence offer for an AI ally.');
  if ((nation.influence ?? 0) < spend) fail('You do not have enough influence for that offer.');
  war.allyCalls ??= {};
  if (!canOfferAid(world, war.allyCalls[target.id], nation, target, spend, now)) fail('This ally has already been called for this war.');
  const current = war.allyCalls[target.id];
  const defensive = (current?.status === 'considering' && current.homeDefense) || homeDefense(war, nation.id);
  war.allyCalls[target.id] = { from: nation.id, side, status: 'considering', reviewAt: now + allyReviewDelay,
    spend, payer: spend > 0 ? nation.owner : undefined, homeDefense: Boolean(defensive) };
  emit('diplomacy', `${nation.name} requested help from ${target.name}.`);
}

export function coalitionAidView(world, war, own) {
  if (!own || war.status === 'ended') return {};
  const side = warSide(war, own);
  const request = war.allyCalls?.[own];
  if (!side) return request?.status === 'considering' ? { aidRequest: { from: request.from, side: request.side } } : {};
  const now = world.lastTick ?? world.startedAt;
  const requester = world.nations[own];
  const ids = new Set(alliedCountries(world, own).map(nation => nation.id));
  for (const [id, call] of Object.entries(war.allyCalls ?? {})) {
    if (call.side === side && id !== own) ids.add(id);
  }
  return { coalitionAid: [...ids].map(id => {
    const ally = world.nations[id];
    const pact = relation(world, own, id);
    const closeness = pact?.status === 'allied' ? allianceCloseness(world, pact, now) : null;
    if (war[side].includes(id)) return { id, status: 'joined', closeness };
    const call = war.allyCalls?.[id];
    const reason = allyIneligibility(world, war, ally, side);
    const status = call?.side === side ? call.status : reason ? 'ineligible' : 'available';
    const { defensive, offers } = allianceAidTerms(world, war, side, requester, ally, pact, call, reason, now);
    return {
      id, status, closeness, reason: reason ?? (call?.side === side ? call.reason ??
        (call.homeDefense && call.status === 'considering' ? 'Reviewing defense of home territory' : undefined) : undefined),
      player: Boolean(ally.owner),
      offers: offers.map(spend => ({ spend, chance: ally.owner ? null : aidChance(world, pact, ally, defensive, spend, now) })),
      retryDays: !ally.owner && call?.status === 'declined' && call.side === side
        ? Math.max(0, Math.ceil((retryTime(world, call, now) - gameElapsed(world, now)) / oneDay)) : 0,
      spent: call?.from === own ? call.spent : undefined,
    };
  }) };
}

function outreachRestriction(other, blocker, preview) {
  if (blocker) return blocker;
  if (other.owner) return 'A player decides whether to accept an alliance.';
  if (preview.active) return 'A public outreach campaign is already underway.';
  if (!preview.meetsHappiness) return `${other.name} must have at least ${outreachRules.happinessMinimum} happiness.`;
  if (preview.goodwill >= outreachRules.goodwillCap && (preview.currentAccepted || !preview.afterAccepted)) {
    return 'Goodwill is full and outreach would not change their decision.';
  }
  return null;
}

function startPublicOutreach(world, nation, other, planId, now, emit) {
  const plan = outreachPlans.find(item => item.goodwill && item.id === planId);
  if (!plan) fail('Choose a public outreach campaign.');
  const structuralBlocker = allianceRestriction(world, nation, other, relation(world, nation.id, other.id));
  const preview = aiAlliancePreview(world, nation, other, now);
  const blocker = outreachRestriction(other, structuralBlocker, preview);
  if (blocker) fail(blocker);
  spendSpyPoints(nation, plan.cost);
  const target = other.id;
  const key = outreachKey(nation.id, target);
  const endsAt = now + plan.hours * hour;
  (world.outreach ??= {})[key] = endsAt;
  (world.outreachCampaigns ??= {})[key] = {
    id: `${key}:${now}`, from: nation.id, target, plan: plan.id, goodwill: plan.goodwill, startedAt: now, endsAt,
  };
  emit('diplomacy', `${nation.name} opened a ${plan.name.toLowerCase()} with ${other.name}.`);
}

function settlePublicOutreach(world, now) {
  for (const [key, until] of Object.entries(world.outreach ?? {})) {
    if (until <= now) delete world.outreach[key];
  }
  for (const [key, item] of Object.entries(world.outreachCampaigns ?? {})) {
    if (item.outcome || item.endsAt > now) continue;
    const existing = outreachGoodwill(world, key, item.endsAt);
    const points = Math.min(outreachRules.goodwillCap, existing + item.goodwill);
    const gained = points - existing;
    if (gained) {
      (world.outreachGoodwill ??= {})[key] = { points, elapsed: gameElapsed(world, item.endsAt) };
    }
    const agreement = item.allianceSigned ? 'An alliance was signed.' : 'The campaign ended without an alliance.';
    item.outcome = `${agreement} ${gained ? `Earned ${gained} lasting goodwill.` : 'Goodwill was already at its limit.'}`;
  }
  for (const invitation of Object.values(world.jointOutreach ?? {})) {
    if (invitation.status !== 'pending') continue;
    const status = jointInvitationStatus(world, invitation, now);
    if (status !== 'pending') Object.assign(invitation, { status, finishedAt: status === 'expired' ? invitation.endsAt : now });
  }
}

function jointInvitationStatus(world, invitation, now) {
  if (invitation.status !== 'pending') return invitation.status;
  if (invitation.endsAt <= now) return 'expired';
  const pact = relation(world, invitation.from, invitation.to);
  if (world.nations[invitation.from]?.owner !== invitation.senderOwner ||
      world.nations[invitation.to]?.owner !== invitation.recipientOwner ||
      pact?.status !== 'allied' || pact.since !== invitation.pactSince) return 'unavailable';
  return 'pending';
}

function jointRestriction(world, nation, other, pact, now) {
  if (pact?.status !== 'allied') return 'Only existing allies can join an initiative.';
  if (allianceCloseness(world, pact, now) >= 100) return 'This alliance is already at full closeness.';
  const prior = world.jointOutreach?.[relationKey(nation.id, other.id)];
  if (!prior) return null;
  const status = jointInvitationStatus(world, prior, now);
  if (status === 'pending') return 'There is already a joint invitation for this alliance.';
  if (['accepted', 'declined'].includes(status) && now < prior.finishedAt + jointPlan.hours * hour) {
    return 'This alliance recently considered a joint initiative. Try again after its cooldown.';
  }
  return null;
}

function finishJointOutreach(world, nation, other, pact, invitation, now, emit) {
  const before = allianceCloseness(world, pact, now);
  if (before >= 100 || spyPoints(nation) < jointPlan.cost) {
    Object.assign(invitation, { status: 'unavailable', finishedAt: now });
    return;
  }
  spendSpyPoints(nation, jointPlan.cost);
  improveCloseness(pact, jointPlan.closeness);
  const closenessGain = allianceCloseness(world, pact, now) - before;
  Object.assign(invitation, { status: 'accepted', finishedAt: now, closenessGain });
  emit('diplomacy', `${nation.name} and ${other.name} launched a joint diplomatic initiative.`);
}

function startJointOutreach(world, nation, other, now, emit) {
  const pact = relation(world, nation.id, other.id);
  const blocker = jointRestriction(world, nation, other, pact, now);
  if (blocker) fail(blocker);
  if (spyPoints(nation) < jointPlan.cost) fail(`You need ${jointPlan.cost} spy points.`);
  const key = relationKey(nation.id, other.id);
  const invitation = {
    id: `${key}:${now}`, from: nation.id, to: other.id, startedAt: now, endsAt: now + jointPlan.hours * hour,
    status: 'pending', senderOwner: nation.owner, recipientOwner: other.owner, pactSince: pact.since,
  };
  (world.jointOutreach ??= {})[key] = invitation;
  if (!other.owner) finishJointOutreach(world, nation, other, pact, invitation, now, emit);
}

function decideJointOutreach(world, nation, sender, action, now, emit) {
  const invitation = world.jointOutreach?.[relationKey(nation.id, sender.id)];
  if (!invitation || invitation.id !== action.invitationId || invitation.to !== nation.id ||
      invitation.from !== sender.id || invitation.recipientOwner !== nation.owner ||
      jointInvitationStatus(world, invitation, now) !== 'pending') fail('There is no incoming joint invitation to decide.');
  if (typeof action.accept !== 'boolean') fail('Decide whether to accept or decline the invitation.');
  if (!action.accept) {
    Object.assign(invitation, { status: 'declined', finishedAt: now });
    return;
  }
  const pact = relation(world, nation.id, sender.id);
  finishJointOutreach(world, sender, nation, pact, invitation, now, emit);
}

function jointAidPreview(world, nation, other, pact, improvedPact, now) {
  if (other.owner) return [];
  const war = conflict(world, nation.id);
  if (war?.status !== 'active') return [];
  const side = warSide(war, nation.id);
  const reason = allyIneligibility(world, war, other, side);
  const call = war.allyCalls?.[other.id];
  const terms = allianceAidTerms(world, war, side, nation, other, pact, call, reason, now);
  if (!terms.offers.length) return [];
  const offers = terms.offers.map(spend => ({ spend,
    before: aidChance(world, pact, other, terms.defensive, spend, now),
    after: aidChance(world, improvedPact, other, terms.defensive, spend, now),
  }));
  return [{ warId: war.id, ...offers[0], offers }];
}

export function viewPublicOutreach(world, nation, now) {
  const targets = Object.values(world.nations).filter(other => other.id !== nation.id).map(other => {
    const pact = relation(world, nation.id, other.id);
    const structuralBlocker = allianceRestriction(world, nation, other, pact);
    const player = Boolean(other.owner);
    const preview = aiAlliancePreview(world, nation, other, now);
    const allianceBlocker = structuralBlocker ?? (!player && !preview.meetsHappiness
      ? `${other.name} must have at least ${outreachRules.happinessMinimum} happiness.` : null);
    const showScore = !player && !structuralBlocker;
    const allied = pact?.status === 'allied';
    const improvedPact = allied ? { ...pact } : null;
    if (improvedPact) improveCloseness(improvedPact, jointPlan.closeness);
    return {
      id: other.id, relation: allied ? 'ally' : pact?.status === 'rival' ? 'rival' : 'neutral', player,
      goodwill: preview.goodwill, allianceBlocker, outreachBlocker: outreachRestriction(other, structuralBlocker, preview),
      currentScore: showScore ? preview.currentScore : null, afterScore: showScore ? preview.afterScore : null,
      currentAccepted: showScore ? preview.currentAccepted : null, afterAccepted: showScore ? preview.afterAccepted : null,
      jointBlocker: jointRestriction(world, nation, other, pact, now),
      closeness: allied ? allianceCloseness(world, pact, now) : null,
      afterCloseness: allied ? allianceCloseness(world, improvedPact, now) : null,
      aid: allied ? jointAidPreview(world, nation, other, pact, improvedPact, now) : [],
    };
  });
  const campaigns = Object.values(world.outreachCampaigns ?? {}).filter(item => item.from === nation.id)
    .map(({ id, target, plan, startedAt, endsAt, outcome, allianceSigned }) => ({ id, target, plan, startedAt, endsAt,
      status: now < endsAt ? 'active' : 'completed', outcome: outcome ?? (allianceSigned ? 'An alliance was signed.' : undefined),
    }));
  for (const [key, endsAt] of Object.entries(world.outreach ?? {})) {
    const [from, target] = key.split('|');
    if (from !== nation.id || endsAt <= now || world.outreachCampaigns?.[key]?.endsAt === endsAt) continue;
    campaigns.push({ id: `${key}:legacy`, target, plan: 'cultural', status: 'active',
      startedAt: endsAt - oneDay, endsAt, legacy: true });
  }
  const invitations = Object.values(world.jointOutreach ?? {}).filter(item => item.from === nation.id || item.to === nation.id)
    .map(item => ({ id: item.id, from: item.from, to: item.to, startedAt: item.startedAt, endsAt: item.endsAt,
      status: jointInvitationStatus(world, item, now), closenessGain: item.closenessGain,
    }));
  return { rules: outreachRules, plans: outreachPlans, targets,
    campaigns: campaigns.sort((a, b) => b.startedAt - a.startedAt), invitations: invitations.sort((a, b) => b.startedAt - a.startedAt) };
}

function queueDefensiveAid(world, war, defended, side, now) {
  for (const ally of alliedCountries(world, defended)) {
    if (ally.owner || allyIneligibility(world, war, ally, side)) continue;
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
  if (war.status !== 'active' || war.noticePending || battleUntil(world, war, now) < now) return;
  war.allyCalls ??= {};
  queueDefensiveAid(world, war, war.defender, 'defenders', now);
  if (homeDefense(war, war.attacker)) queueDefensiveAid(world, war, war.attacker, 'attackers', now);
  for (const [id, call] of Object.entries(war.allyCalls)) {
    const ally = world.nations[id];
    if (call.status !== 'considering' || ally.owner || call.reviewAt > now) continue;
    const pact = relation(world, call.from, id);
    const sender = world.nations[call.from];
    const spend = call.spend ?? 0;
    const reason = allyIneligibility(world, war, ally, call.side) ||
      (pact?.status !== 'allied' ? 'The alliance has ended' :
        spend > 0 && sender.owner !== call.payer ? 'The government that offered influence changed' :
          (sender.influence ?? 0) < spend ? 'The offered influence was no longer available' : null);
    if (reason) {
      Object.assign(call, { status: 'ineligible', reason });
      continue;
    }
    if (spend > 0) sender.influence -= spend;
    call.spent = spend;
    const roll = world.living ? chance(`${world.id}:aid:${war.attacker}:${war.defender}:${war.declaredAt}:${ally.id}:${now}`) : Math.random();
    if (roll * 100 < aidChance(world, pact, ally, call.side === 'defenders' || call.homeDefense, spend, now)) {
      intervene(world, ally, war, call.side, now, emit);
    } else {
      Object.assign(call, { status: 'declined', reason: 'The government declined to join', retryAt: gameElapsed(world, now) + allyRetryDays * oneDay });
    }
  }
}

// Joining must not skip the day's warning another player is owed.
export function joinWaits(world, nation, war, side, now) {
  return Boolean(nation.owner) && war.requiresPlayerWarning === false && now < war.declaredAt + declarationDelay &&
    war[otherSide(side)].some(id => world.nations[id]?.owner);
}

// Why a country cannot enter a war on this side right now, or null.
export function joinBlocker(world, nation, war, side, now) {
  if (side !== 'attackers' && side !== 'defenders') return 'Choose the side to support.';
  if (conflict(world, nation.id)) return 'Your country is already involved in a war.';
  if (war[side].length >= sideLimit) return 'That coalition is full.';
  if (nation.occupiedBy) return 'Your country is occupied.';
  if (joinWaits(world, nation, war, side, now)) {
    return 'Joining would start combat against another player. Wait until 24 real hours after the declaration to join this side.';
  }
  if (!canIntervene(world, nation, war[side], war[otherSide(side)])) return 'You need an alliance on that side or a rival across the front.';
  return null;
}

function intervene(world, nation, war, side, now, emit) {
  const blocked = joinBlocker(world, nation, war, side, now);
  if (blocked) fail(blocked);
  war[side].push(nation.id);
  (war.joinedAt ??= {})[nation.id] = now;
  if (side === 'attackers' && !reclaiming(world.nations[war.attacker], world.nations[war.defender])) {
    addAggression(world, nation, REPUTATION.join, now);
  }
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

// A coalition marches with the leader of its war, and comes to the defence of whoever an aggressor attacks.
function coalitionSupport(world, war, now, emit) {
  if (war.status !== 'active' || war.noticePending || war.coalitionJoined) return;
  const leading = war.aim?.motive === 'coalition';
  const side = leading ? 'attackers' : 'defenders';
  const partners = (leading ? war.supporters : world.coalitions?.[war.attacker]?.members) ?? [];
  if (!partners.length) return;
  war.coalitionJoined = true;
  let places = leading ? sideLimit : COALITION.defenders;
  for (const id of partners) {
    const partner = world.nations[id];
    if (places <= 0 || !partner || partner.owner || allyIneligibility(world, war, partner, side) ||
        !canIntervene(world, partner, war[side], war[otherSide(side)])) continue;
    intervene(world, partner, war, side, now, emit);
    places -= 1;
  }
}

export function sectorControllers(world, war, front) {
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
    requiresPlayerWarning: false, progress: 0, defenseProgress: 0, battleDays: 0, history: { days, side, reach }, why };
  world.wars.unshift(war);
  recordRelation(world, attacker.id, target.id, 'rival', now);
  emit('war', `${attacker.name} declared war on ${target.name}.`, { level: 'murmur', nations: [attacker.id, target.id] });
  return war;
}
export const endHistoricWar = (world, war, result, now, emit) => finishWar(world, war, result, now, emit);

// Ends a war where it stands, without a winner.
export const callTruce = (world, war, now, emit) => finishWar(world, war, 'peace', now, emit);

function finishWar(world, war, result, now, emit, endReason = 'ceasefire') {
  if (world.living && ['attackers', 'defenders'].includes(result)) {
    // A small country can beat a giant but cannot hold it. It takes a border region instead.
    const [winner, loser] = (result === 'attackers' ? [war.attacker, war.defender] : [war.defender, war.attacker]).map(id => world.nations[id]);
    if (!reclaiming(winner, loser) && !loser.owner && !winner.owner && (result === 'attackers' || war.defenseProgress >= 1) &&
        (loser.population || 0) > (winner.population || 0) * 2.5) {
      war.settlement = { side: result, count: 1 };
      result = 'peace';
    }
    const days = Math.max(1, Math.round(war.battleDays));
    emit = because(emit, `It was decided after ${days} ${days === 1 ? 'day' : 'days'} of fighting.`, pushEvents(war.fates));
  }
  const previous = sectorControllers(world, war);
  const dictated = endReason === 'war-aim';
  const battleResult = endReason === 'ceasefire' ? 'ceasefire' : dictated ? 'attackers' : result === 'peace' ? 'draw' : result;
  closeEngagement(war, now, battleResult, endReason);
  const attacker = world.nations[war.attacker];
  const defender = world.nations[war.defender];
  const reclaimed = reclaiming(attacker, defender);
  war.status = 'ended';
  war.result = result;
  war.endedAt = now;
  delete war.peaceOfferedBy;
  delete war.peaceOfferedAt;
  delete war.peaceTerms;
  delete war.peaceNote;
  if (result === 'peace' && (war.settlement?.count || war.settlement?.clause)) {
    const { side, count = 0, clause } = war.settlement;
    const victor = side === 'attackers' ? attacker : defender;
    const target = side === 'attackers' ? defender : attacker;
    if (count > 0) {
      const total = sectorCountOf(world, target.id);
      const taken = new Set(frontOrder(world, target.id, victor.id).slice(0, count));
      target.territoryHoldings = Array.from({ length: total }, (_, i) => taken.has(i) ? victor.id : target.territoryHoldings?.[i] ?? null);
    }
    const clausesText = [];
    if (clause === 'reparations') {
      const def = PEACE_CLAUSES.reparations;
      const key = `${target.id}|${victor.id}`;
      (world.reparations ??= {})[key] = { id: key, from: target.id, to: victor.id, rate: def.rate, since: now, until: now + def.durationMs };
      clausesText.push('war reparations (10% income for 14 days)');
    } else if (clause === 'puppet') {
      target.puppetOf = victor.id;
      recordRelation(world, victor.id, target.id, 'allied', now);
      clausesText.push('puppet state status');
    } else if (clause === 'dmz') {
      const def = PEACE_CLAUSES.dmz;
      const key = `${target.id}|${victor.id}`;
      (world.dmzs ??= {})[key] = { id: key, target: target.id, by: victor.id, since: now, until: now + def.durationMs };
      setBoost(target, 'dmz', { combat: -0.15 }, { until: null, label: 'Demilitarised zone' });
      clausesText.push('a 14-day demilitarised zone');
    }
    if (side === 'attackers' && !reclaimed) addAggression(world, victor, settlementAggression(war.settlement), now);
    const totalTargetSectors = sectorCountOf(world, target.id);
    const sectorPart = count > 0 ? `${victor.name} kept ${count} of ${totalTargetSectors} ${sectorUnit(totalTargetSectors)} in ${target.name}` : `${victor.name} and ${target.name} signed peace`;
    const clausePart = clausesText.length ? ` with ${clausesText.join(' and ')}` : '';
    if (!dictated) emit('war', `${sectorPart}${clausePart} under the peace agreement.`);
    else if (war.aim.motive === 'coalition') {
      const freed = answerToCoalition(world, target, now);
      emit('war', `The coalition led by ${victor.name} forced its terms on ${target.name}: ${freed ? `freedom for ${freed} and ` : ''}war reparations for 14 days.`);
    } else emit('war', `${victor.name} broke through and dictated terms to ${target.name}: war reparations for 14 days, with no territory taken.`);
  } else if (result === 'attackers') {
    if (attacker.occupiedBy === defender.id) {
      delete attacker.occupiedBy;
      delete attacker.territoryHoldings;
      emit('victory', `${attacker.name} won the war and regained control of its territory.`);
    } else {
      defender.occupiedBy = attacker.id;
      delete defender.territoryHoldings;
      addAggression(world, attacker, REPUTATION.conquest, now);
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

// An AI government weighs the front, its own war fatigue and how long the fighting has lasted.
export function aiPeaceResponse(war, ai, terms) {
  const aiSide = ai.id === war.attacker ? 'attackers' : 'defenders';
  if (terms?.side === aiSide) return { accepted: true };
  const front = (war.progress ?? 0) - (war.defenseProgress ?? 0);
  const lead = aiSide === 'attackers' ? -front : front;
  const support = war.support?.[ai.id] ?? ai.happiness ?? 55;
  const score = lead + Math.max(0, 55 - support) / 100 + (war.battleDays ?? 0) / 200;
  const sectorWeight = terms?.count ? .15 + .2 * terms.count : 0;
  const clauseWeight = terms?.clause ? (PEACE_CLAUSES[terms.clause]?.aiWeight ?? 0) : 0;
  // A government that chose to attack a player holds out for a while, and for as long as it is
  // gaining ground, unless its public support breaks.
  const attacking = Boolean(war.aim) && aiSide === 'attackers';
  const resolve = attacking ? Math.max(0, AI_WAR.resolve - (war.battleDays ?? 0) / 100) : 0;
  const gaining = attacking && front > AI_WAR.gainingFront && support >= AI_WAR.breakingSupport;
  const needed = ((sectorWeight || clauseWeight) ? sectorWeight + clauseWeight : -.05) + resolve;
  return { accepted: !gaining && score >= needed - 1e-9, score, needed };
}

function negotiate(world, nation, war, action, now, emit) {
  if (war.attacker !== nation.id && war.defender !== nation.id) fail('Only the two countries that began the war can negotiate peace.');
  const other = world.nations[war.attacker === nation.id ? war.defender : war.attacker];
  if (action.type === 'acceptPeace') {
    if (war.peaceOfferedBy !== other.id) fail('There is no peace offer from the other side.');
    if (war.peaceTerms) {
      const control = frontControl(war);
      const minSectors = Math.max(war.peaceTerms.count ?? 0, war.peaceTerms.clause ? (PEACE_CLAUSES[war.peaceTerms.clause]?.minSectors ?? 1) : 0);
      if (control.side !== war.peaceTerms.side || control.count < minSectors) fail('The front has changed. Ask the other side for a new offer.');
      war.settlement = war.peaceTerms;
    }
    finishWar(world, war, 'peace', now, emit);
    return;
  }
  const control = frontControl(war);
  const clause = action.clause && PEACE_CLAUSES[action.clause] ? action.clause : null;
  if (action.clause && !clause) fail('Choose a valid peace clause.');
  let terms = null;
  if (action.terms === 'frontline') {
    if (!control.count) fail('No sectors are currently held. You can offer peace without transfers.');
    const requested = action.sectors === undefined ? control.count : Number(action.sectors);
    if (!Number.isInteger(requested) || requested < 1 || requested > control.count) {
      fail(`Choose between 1 and ${control.count} held sectors for this peace offer.`);
    }
    terms = { side: control.side, count: requested };
  }
  if (clause) {
    const def = PEACE_CLAUSES[clause];
    if (control.count < def.minSectors) {
      fail(`${def.name} requires holding at least ${def.minSectors} sector${def.minSectors === 1 ? '' : 's'} on the front.`);
    }
    terms = { ...(terms ?? { side: control.side, count: 0 }), clause };
  }
  if (war.peaceOfferedBy && war.peaceOfferedBy !== nation.id) fail('The other side has an outstanding peace offer.');
  const note = cleanOptionalNote(action.note);
  if (!other.owner) {
    if (!aiPeaceResponse(war, other, terms).accepted) {
      fail(war.aim && other.id === war.attacker
        ? `${other.name} started this war and will not settle yet. Stop their advance, or wait for their war support to fall.`
        : terms
          ? `${other.name} declined the peace terms. Gain more ground, ask for less, or wait for their war support to fall.`
          : `${other.name} believes it is winning and declined peace. Push the front back or wait for their war support to fall.`);
    }
    if (terms) war.settlement = terms;
    finishWar(world, war, 'peace', now, emit);
    return;
  }
  war.peaceOfferedBy = nation.id;
  war.peaceOfferedAt = now;
  war.peaceTerms = terms;
  if (note) {
    war.peaceNote = note;
    pushCable(world, { from: nation.id, senderName: nation.name, recipients: [other.id], scope: 'peace', warId: war.id, message: `Peace offer: ${note}`, at: now });
  } else delete war.peaceNote;
  const parts = [];
  if (terms?.count) parts.push(`a transfer of ${terms.count} sectors`);
  if (terms?.clause) parts.push(PEACE_CLAUSES[terms.clause].name.toLowerCase());
  emit('war', `${nation.name} offered peace to ${other.name}${parts.length ? ` with ${parts.join(' and ')}` : ' without territorial transfers'}.`);
}

function skirmish(world, nation, other, now, emit) {
  if (!nearby(nation, other)) fail('Skirmishes are limited to neighboring countries.');
  if (conflict(world, nation.id) || conflict(world, other.id)) fail('Skirmishes cannot take place during a declared war involving either country.');
  if (relation(world, nation.id, other.id)?.status === 'allied') fail('You cannot skirmish with an ally.');
  if (nation.puppetOf === other.id) fail(`A puppet government cannot skirmish with ${other.name}.`);
  const nap = treatyBlocker(world, nation, other, now);
  if (nap) fail(nap);
  if ((nation.skirmishUntil ?? 0) > now || (other.skirmishUntil ?? 0) > now) {
    fail('Both countries need a six hour stand down after a skirmish.');
  }
  const shield = shieldBlocker(world, nation, other, now);
  if (shield) fail(shield);
  nation.skirmishUntil = now + skirmishCooldown;
  other.skirmishUntil = now + skirmishCooldown;
  nation.influence = Math.max(0, (nation.influence ?? 0) - 2);
  nation.happiness = Math.max(0, (nation.happiness ?? 55) - 0.5);
  addAggression(world, nation, REPUTATION.skirmish, now);
  if (other.owner) {
    const notices = ((world.skirmishNotices ??= {})[other.id] ??= []);
    notices.unshift({ id: crypto.randomUUID(), attacker: nation.id, owner: other.owner, at: now });
    if (notices.length > 10) notices.length = 10;
  }
  emit('war', `${nation.name} and ${other.name} had a minor border skirmish. No territory changed hands.`);
  endShield(world, nation, now);
}

export function diplomacyAction(world, nation, action, now, emit, queueMail) {
  if (!DIPLOMACY_ACTIONS.has(action?.type)) fail('Unknown diplomacy action.');
  world.wars ??= [];
  world.relations ??= {};
  settlePublicOutreach(world, now);
  if (['joinWar', 'callAlly', 'declineAlly', 'offerPeace', 'acceptPeace', 'supportCampaign', 'warSupportAction', 'spyPressure', 'setBattleStance'].includes(action.type)) {
    const war = world.wars.find(entry => entry.id === action.warId && entry.status !== 'ended');
    if (!war) fail('That war has ended or could not be found.');
    if (action.type === 'joinWar') return intervene(world, nation, war, action.side, now, emit);
    if (action.type === 'callAlly') return callAlly(world, war, nation, targetFor(world, nation, action.target), action.spend ?? 0, now, emit);
    if (action.type === 'declineAlly') {
      const call = war.allyCalls?.[nation.id];
      if (call?.status !== 'considering') fail('There is no outstanding request for aid.');
      Object.assign(call, { status: 'declined', reason: 'The player declined the request' });
      return;
    }
    if (action.type === 'setBattleStance') {
      const side = warSide(war, nation.id);
      if (!side) fail('Your nation must be part of this war.');
      const stance = BATTLE_STANCES[action.stance];
      if (!stance) fail('Choose a valid tactical stance.');
      war.stances ??= {};
      if (war.stances[nation.id] === stance.id) return;
      war.stances[nation.id] = stance.id;
      if (war.engagement) {
        (war.engagement.timeline ??= []).push({ type: 'stance', id: nation.id, side, stance: stance.id, at: now });
      }
      if (war.theater?.stances) war.theater.stances[side] = stance.id;
      return;
    }
    if (action.type === 'warSupportAction') {
      if (!includes(war, nation.id)) fail('Your nation must be part of this war.');
      const plan = SUPPORT_ACTIONS.find(item => item.id === action.plan);
      if (!plan) fail('Choose a war support action.');
      war.supportActions ??= {};
      if (war.supportActions[nation.id]) fail('Finish the current support action first.');
      if ((nation.influence ?? 0) < plan.cost) fail(`You need ${plan.cost} influence.`);
      nation.influence -= plan.cost;
      war.supportActions[nation.id] = { name: plan.name, chance: supportChance(nation, plan), boost: plan.boost,
        dueAt: gameTimeAt(world, now) + plan.days * oneDay };
      return;
    }
    if (action.type === 'spyPressure') {
      const opponents = war.attackers.includes(nation.id) ? war.defenders : war.defenders.includes(nation.id) ? war.attackers : [];
      if (!opponents.includes(action.target)) fail('Choose an opposing country in this war.');
      if ((war.supportPressure?.[action.target] ?? 0) > war.battleDays) fail('Pressure is already affecting that country.');
      spendSpyPoints(nation, INTELLIGENCE.pressureCost);
      war.supportPressure ??= {};
      war.supportPressure[action.target] = war.battleDays + INTELLIGENCE.pressureDays;
      return;
    }
    if (action.type === 'supportCampaign') {
      if (!includes(war, nation.id)) fail('Your nation must be part of this war.');
      const current = war.supportCampaigns?.[nation.id];
      if (current && current.until > war.battleDays) fail('A public support campaign is already running.');
      if ((nation.influence ?? 0) < SUPPORT_CAMPAIGN.cost) fail(`You need ${SUPPORT_CAMPAIGN.cost} influence.`);
      nation.influence -= SUPPORT_CAMPAIGN.cost;
      war.supportCampaigns ??= {};
      war.supportCampaigns[nation.id] = { until: war.battleDays + SUPPORT_CAMPAIGN.days };
      return;
    }
    return negotiate(world, nation, war, action, now, emit);
  }
  if (action.type === 'sendCable') return sendCable(world, nation, action, now);
  if (action.type === 'readCables') return readCables(world, nation, action.cableId);
  const other = targetFor(world, nation, action.target);
  if (['proposeTrade', 'acceptTrade', 'endTrade'].includes(action.type)) return tradeAction(world, nation, other, action.type, now, emit);
  if (action.type === 'sendLendLease') return sendLendLease(world, nation, other, Number(action.days), now, emit);
  if (action.type === 'imposeSanctions') return sanctionAction(world, nation, other, true, now, emit);
  if (action.type === 'liftSanctions') return sanctionAction(world, nation, other, false, now, emit);
  if (action.type === 'releaseOccupied') return releaseOccupied(world, nation, other, now, emit);
  if (action.type === 'strengthenAlliance') {
    const pact = relation(world, nation.id, other.id);
    if (pact?.status !== 'allied') fail('Choose a country you are allied with.');
    if (allianceCloseness(world, pact, now) >= 100) fail('This alliance is already at full closeness.');
    if ((nation.influence ?? 0) < ALLIANCE_OUTREACH_COST) fail('You do not have enough influence for outreach.');
    nation.influence -= ALLIANCE_OUTREACH_COST;
    improveCloseness(pact, ALLIANCE_OUTREACH_GAIN);
    return;
  }
  if (action.type === 'foreignOutreach') {
    return startPublicOutreach(world, nation, other, action.plan ?? 'cultural', now, emit);
  }
  if (action.type === 'jointOutreach') return startJointOutreach(world, nation, other, now, emit);
  if (action.type === 'decideJointOutreach') return decideJointOutreach(world, nation, other, action, now, emit);
  if (action.type === 'declareWar') return declare(world, nation, other, now, emit, queueMail);
  if (action.type === 'skirmish') return skirmish(world, nation, other, now, emit);
  return pact(world, nation, other, action.type, now, emit, action.note);
}

function onlineUntil(nation) {
  return Number.isFinite(nation.lastSeen) ? nation.lastSeen + presenceWindow : 0;
}

function battleUntil(world, war, end, from = end) {
  if (from >= (world.continuousCombatAt ?? -Infinity)) return end;
  // Preserve the presence policy for intervals that predate the rollout.
  const attackers = war.attackers.map(id => world.nations[id]).filter(nation => nation.owner);
  const defenders = war.defenders.map(id => world.nations[id]).filter(nation => nation.owner);
  if (attackers.length && defenders.length) return end;
  if (attackers.length || defenders.length) {
    const principal = world.nations[attackers.length ? war.attacker : war.defender];
    const permitted = principal.owner ? onlineUntil(principal) : Math.max(...[...attackers, ...defenders].map(onlineUntil));
    return Math.min(end, permitted);
  }
  return Math.min(end, world.activeUntil ?? 0);
}

export function startWaitingAiWars(world, now, hasPlayerNotice) {
  let changed = false;
  for (const war of world?.wars ?? []) {
    if (war.status !== 'warning' || war.startsAt <= now || war.requiresPlayerWarning || war.noticePending || hasPlayerNotice(war.id)) continue;
    if ([war.attackers, war.defenders].every(side => side.some(id => world.nations[id]?.owner))) continue;
    war.requiresPlayerWarning = false;
    war.startsAt = now;
    war.status = battleUntil(world, war, now) === now ? 'active' : 'paused';
    changed = true;
  }
  return changed;
}

function publicSupport(nation, war, defensive, rival) {
  const rally = defensive ? 13 : rival ? 7 : -13;
  const nationalism = nation.beliefs ? ((nation.beliefs.nationalism ?? 50) - 50) * 0.12 : 0;
  return clamp((nation.happiness ?? 55) + rally + nationalism - war.battleDays * 0.5 + (war.supportBonus?.[nation.id] ?? 0) - (war.pressurePenalty?.[nation.id] ?? 0), 0, 100);
}

function applyWarFatigue(world, war, days) {
  const support = {};
  const trend = {};
  const beforeDays = war.battleDays - days;
  const previousWar = { ...war, battleDays: beforeDays };
  war.supportBonus ??= {};
  previousWar.supportBonus = { ...war.supportBonus };
  war.pressurePenalty ??= {};
  previousWar.pressurePenalty = { ...war.pressurePenalty };
  war.supportAtEntry ??= {};
  for (const id of [...war.attackers, ...war.defenders]) {
    const nation = world.nations[id];
    const defensive = war.defenders.includes(id);
    const enemy = defensive ? war.attacker : war.defender;
    const rival = relation(world, id, enemy)?.status === 'rival';
    const campaign = war.supportCampaigns?.[id];
    const campaignDays = campaign ? clamp(campaign.until - beforeDays, 0, days) : 0;
    const bonus = war.supportBonus[id] ?? 0;
    const nextBonus = clamp(bonus + campaignDays * SUPPORT_CAMPAIGN.perDay - (days - campaignDays), 0, 10);
    if (nextBonus || bonus) war.supportBonus[id] = nextBonus;
    const pressureDays = clamp((war.supportPressure?.[id] ?? 0) - beforeDays, 0, days);
    const penalty = war.pressurePenalty[id] ?? 0;
    const nextPenalty = clamp(penalty + pressureDays * 1.5 - (days - pressureDays), 0, 7.5);
    if (nextPenalty || penalty) war.pressurePenalty[id] = nextPenalty;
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

function dominantStance(war, side) {
  const counts = {};
  for (const id of war[side]) {
    const key = BATTLE_STANCES[war.stances?.[id]] ? war.stances[id] : 'balanced';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const primary = BATTLE_STANCES[war.stances?.[side === 'attackers' ? war.attacker : war.defender]] ? war.stances[side === 'attackers' ? war.attacker : war.defender] : 'balanced';
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || (a[0] === primary ? -1 : 1))[0]?.[0] ?? 'balanced';
}

function buildTheaterSummary(world, war, arms, phase, speed, stances) {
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
  if (stances.attackers === 'assault') notes.push(`${attacker} is pressing an all-out assault`);
  else if (stances.attackers === 'bombard') notes.push(`${attacker} is prioritizing combined-arms strikes`);
  if (stances.defenders === 'fortify') notes.push(`${defender} is dug in on defensive lines`);
  else if (stances.defenders === 'assault') notes.push(`${defender} launched a counter-offensive`);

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
export function warExpense(nation, stance) {
  const basis = economyBasis(nation);
  const military = nation.military ?? 0;
  return Math.round((basis ? basis * (.35 + military * .003) : 8 + military * .22) * stance.cost);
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
    const stance = BATTLE_STANCES[war.stances?.[id]] ?? BATTLE_STANCES.balanced;
    const opposingPower = defensive ? war.power.attackers : war.power.defenders;
    const expense = warExpense(nation, stance);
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
        troops: baseMods.troops * stance.troopLoss * phase.troopLoss,
        tanks: baseMods.tanks * stance.equipLoss * phase.equipLoss,
        jets: baseMods.jets * stance.equipLoss * phase.equipLoss,
        ships: baseMods.ships * stance.equipLoss * phase.equipLoss,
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
  if (war.status === 'ended' || war.noticePending) return;
  if (to < war.startsAt) return;
  const start = Math.max(from, war.startsAt);
  const gameDay = oneDay / (world.speed ?? DEFAULT_SPEED);
  const allowedUntil = battleUntil(world, war, to, start);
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
  const arms = computeCombinedArms(world, war, beforeDays, war.stances);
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
    const stance = BATTLE_STANCES[war.stances?.[id]] ?? BATTLE_STANCES.balanced;
    const stanceFactor = side === 'defenders' ? stance.powerDefense : stance.powerOffense;
    const basePower = combatPower(nation);
    const techFactor = 0.8 + (nation.techLevel ?? 0) / 250;
    const rating = basePower * ready * supportFactor * territory * defenderBonus * armsFactor * stanceFactor;
    war.ratings[id] = {
      power: rating, basePower, techFactor, readiness: ready, support, supportFactor,
      territory, defenderBonus, armsFactor, stanceFactor, stance: stance.id,
    };
    return sum + rating;
  }, 0);
  const offense = power('attackers');
  const defense = power('defenders');
  war.power = { attackers: offense, defenders: defense };
  const rawBalance = clamp((offense - defense) / (offense + defense || 1) + fateOf(war), -1, 1);
  const pushingSide = rawBalance >= 0 ? 'attackers' : 'defenders';
  const pushingStance = BATTLE_STANCES[dominantStance(war, pushingSide)] ?? BATTLE_STANCES.balanced;
  const speed = war.history ? historySpeed(world, war, offense / (defense || 1)) : rawBalance * 0.07 * arms.breakthroughFactor[pushingSide] * pushingStance.speedBonus * currentPhase.speed;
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
  const sideStances = { attackers: dominantStance(war, 'attackers'), defenders: dominantStance(war, 'defenders') };
  war.theater = {
    phase: { id: phase.id, label: phase.label, progress: phase.progress },
    domains: arms.domains,
    momentum: clamp(rawBalance * 1.4, -1, 1),
    speed,
    stances: sideStances,
    summary: buildTheaterSummary(world, war, arms, phase, speed, sideStances),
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
  if (war.aim && world.nations[war.defender].owner && current.side === 'attackers' && current.count >= war.aim.sectors) {
    // An attack on a player has a limited aim: once it holds enough ground, the attacker dictates terms and leaves.
    war.settlement = { side: 'attackers', count: 0, clause: 'reparations' };
    finishWar(world, war, 'peace', endedAt, emit, 'war-aim');
  } else if (nextFront >= 1 - 1e-10) finishWar(world, war, 'attackers', endedAt, emit, 'front-limit');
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
  if (war.status === 'ended' || war.noticePending) return;
  const day = oneDay / (world.speed ?? DEFAULT_SPEED);
  let cursor = Math.max(from, war.startsAt);
  const until = battleUntil(world, war, to, cursor);
  while (cursor < until && war.status !== 'ended') {
    const remaining = war.engagement ? Math.max(.000001, ENGAGEMENT_DAYS - (war.battleDays - war.engagement.startDay)) : ENGAGEMENT_DAYS;
    const next = Math.min(until, cursor + Math.max(1, remaining * day));
    advanceWarStep(world, war, cursor, next, emit);
    cursor = next;
  }
  if (war.status === 'ended') return;
  if (cursor < to || war.status === 'warning') advanceWarStep(world, war, cursor, to, emit);
  if (war.status === 'ended') return;
  const gameNow = gameTimeAt(world, to);
  for (const [id, action] of Object.entries(war.supportActions ?? {})) {
    if (action.dueAt > gameNow) continue;
    delete war.supportActions[id];
    const success = Math.random() * 100 < action.chance;
    war.supportBonus ??= {};
    if (success) war.supportBonus[id] = Math.min(15, (war.supportBonus[id] ?? 0) + action.boost);
    war.supportResults ??= {};
    war.supportResults[id] = { at: to, message: `${action.name} ${success ? `succeeded. Support received a ${action.boost}-point boost.` : 'failed. Public support did not improve.'}` };
  }
}

function hash(number, value) {
  let code = number >>> 0;
  for (const letter of value) code = Math.imul(code ^ letter.codePointAt(0), 16777619);
  return code >>> 0;
}

// Rarely, an AI government (or a coalition) goes to war with a player. The player always gets the 24-hour warning.
function attackPlayer(world, now, emit, queueMail) {
  const plan = planAiWar(world, now, (attacker, target) =>
    Boolean(world.players?.[target.owner]?.email) && !declarationBlocker(world, attacker, target, now));
  if (!plan) return false;
  const { attacker, target, motive, supporters } = plan;
  try {
    declare(world, attacker, target, now, emit, queueMail,
      { aim: { motive, sectors: AI_WAR.aimSectors }, ...(supporters ? { supporters } : {}) });
  } catch (error) {
    // A notice that cannot be queued must not stop the world clock. No war starts without one.
    console.warn('An AI declaration was not made', error.message);
    return false;
  }
  world.players[target.owner].aiWarAt = now;
  world.nextAiPlayerWarAt = now + AI_WAR.worldCooldownDays * oneDay;
  return true;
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
    if (war.status !== 'active' || war.history || war.battleDays < 25 || [...war.attackers, ...war.defenders].some(id => world.nations[id].owner)) continue;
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
  const free = Object.values(world.nations).filter(nation => !nation.owner && nation.life && !nation.occupiedBy && !fighting.has(nation.id) && !world.timeline?.cast.includes(nation.id));
  const locals = free.filter(nation => regionOf(nation) === region).map(nation => [next(), nation]).sort((a, b) => a[0] - b[0]).map(([, nation]) => nation);
  const mine = new Set(locals.map(nation => nation.id));
  const ready = new Set(free.map(nation => nation.id));
  const pacts = status => Object.values(world.relations).filter(entry => entry.status === status && !entry.historical &&
    entry.countries.some(id => mine.has(id)) && entry.countries.every(id => ready.has(id)));
  if (roll < .11) {
    const wars = world.wars.filter(war => war.status !== 'ended' && !war.history).length;
    const held = Object.values(world.nations).filter(nation => nation.occupiedBy).length;
    if (wars >= (world.timeline ? 2 : LIVING_WARS.most) || held > Object.keys(world.nations).length * LIVING_WARS.occupiedShare) return;
    const now = domesticTime(world, to);
    let best = null;
    for (const entry of pacts('rival')) {
      for (const [first, second] of [entry.countries, [...entry.countries].reverse()].map(pair => pair.map(id => world.nations[id]))) {
        const ratio = (combatPower(first) || 1) / (combatPower(second) || 1);
        const appetite = next() + (hasTrait(first, 'warlike') ? .7 : 0) + (hasTrait(first, 'reckless') ? .4 : 0) + (markOf(first, 'clash', now) ? .5 : 0) + (first.life.lean?.until > now ? { war: .7, peace: -.9 }[first.life.lean.to] ?? 0 : 0) +
          clamp(Math.log2(ratio) * .3, -.8, .4) - (Math.log2((second.population || 1) / (first.population || 1)) > 2 ? .6 : 0) -
          // The world watches over a country in its first year and a half.
          (second.life.bornAt && now - second.life.bornAt < 540 * GAME_DAY ? 1.1 : 0);
        if (appetite > (best?.appetite ?? .75) && !declarationBlocker(world, first, second, to)) best = { appetite, first, second };
      }
    }
    if (best) {
      const clash = markOf(best.first, 'clash', now);
      const why = clash?.message || (hasTrait(best.first, 'warlike') ? `${best.first.leader} has wanted this war for a long time.` : 'The two countries have been rivals for years.');
      declare(world, best.first, best.second, to, because(emit, why, [clash?.event, best.first.life.lean?.to === 'war' && best.first.life.lean.until > now ? best.first.life.lean.event : null].filter(Boolean)), undefined, { why });
    }
    return;
  }
  if (roll < .24) {
    const hostile = roll < .17;
    for (const nation of locals) {
      const other = free.find(entry => entry.id !== nation.id && nearby(nation, entry) && !relation(world, nation.id, entry.id));
      if (!other) continue;
      if (hostile) pact(world, nation, other, 'rival', to, because(emit, hasTrait(nation, 'paranoid') ? `${nation.leader} sees enemies everywhere.` : `An old quarrel over the border between them has flared up.`));
      else if (!allianceLimitBlocker(world, nation, other) && aiAlliancePreview(world, nation, other, to).currentAccepted) pact(world, nation, other, 'proposeAlliance', to, because(emit, nation.democratic === other.democratic ? 'Their governments see the world the same way.' : 'Both fear the same neighbours.'));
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

function advanceAi(world, to, emit, queueMail) {
  if (world.living) advanceRegions(world, to, emit);
  if ((world.activeUntil ?? 0) < to) return;
  world.nextAiDiplomacyAt ??= (world.startedAt ?? to) + 18 * hour;
  if (to < world.nextAiDiplomacyAt) return;
  world.nextAiDiplomacyAt = to + 18 * hour;
  // Without a way to send the warning, players are left alone.
  if (queueMail && attackPlayer(world, to, emit, queueMail)) return;

  const occupied = new Set(world.wars.filter(war => war.status !== 'ended').flatMap(war => [...war.attackers, ...war.defenders]));
  const unclaimed = Object.values(world.nations).filter(nation => !nation.owner && !nation.occupiedBy && !occupied.has(nation.id));
  const seed = Math.floor(to / hour);
  const selections = unclaimed.map(nation => [hash(seed, nation.id), nation]).sort((left, right) => left[0] - right[0]);
  // Keep voluntary intervention by established game rivals in already-active wars.
  for (const war of world.wars) {
    if (war.history) continue;
    if (war.status !== 'active' || to > war.startsAt + 36 * hour || battleUntil(world, war, to) < to) continue;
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
  const ready = id => Object.hasOwn(world.nations, id) && !world.nations[id].owner &&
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
    else if (!allianceLimitBlocker(world, nation, other) && aiAlliancePreview(world, nation, other, to).currentAccepted) {
      pact(world, nation, other, 'proposeAlliance', to, emit);
    } else continue;
    return;
  }
}

export function advanceDiplomacy(world, from, to, emit, queueMail) {
  if (to <= from) return;
  const cutoff = world.continuousCombatAt;
  if (from < cutoff && cutoff < to) {
    advanceDiplomacy(world, from, cutoff, emit);
    advanceDiplomacy(world, cutoff, to, emit, queueMail);
    return;
  }
  world.wars ??= [];
  world.relations ??= {};
  for (const [key, rep] of Object.entries(world.reparations ?? {})) {
    if (rep.until && rep.until <= to) delete world.reparations[key];
  }
  for (const [key, entry] of Object.entries(world.dmzs ?? {})) {
    if (entry.until && entry.until <= to) {
      delete world.dmzs[key];
      const stillDmz = Object.values(world.dmzs ?? {}).some(other => other.target === entry.target && other.until > to);
      if (!stillDmz && world.nations?.[entry.target]) clearBoost(world.nations[entry.target], 'dmz');
    }
  }
  settlePublicOutreach(world, to);
  for (const war of world.wars) {
    advanceWar(world, war, from, to, emit);
    // Who joins a war of record, and when, is for history to say.
    if (war.history) continue;
    if ((world.activeUntil ?? 0) >= to) reviewAllyCalls(world, war, to, emit);
    coalitionSupport(world, war, to, emit);
  }
  const ended = world.wars.filter(war => war.status === 'ended').sort((a, b) => b.endedAt - a.endedAt);
  if (ended.length > 50) {
    const expired = new Set(ended.slice(50).filter(war => war.endedAt + returnBriefingWindow <= to).map(war => war.id));
    if (expired.size) world.wars = world.wars.filter(war => !expired.has(war.id));
  }
  advanceAi(world, to, emit, queueMail);
}
