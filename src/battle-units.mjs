import { boost } from './boosts.mjs';
import { programLevel } from './programs.mjs';
// Counts represent formations committed to the game campaign, not national inventories.
import materialHistory from '../public/data/military-material.json' with { type: 'json' };
import partyHistory from '../public/data/ruling-parties.json' with { type: 'json' };
import personnelHistory from '../public/data/military-personnel.json' with { type: 'json' };

export const UNIT_NAMES = { troops: 'Troops', tanks: 'Tanks', jets: 'Jets', ships: 'Ships' };
const kinds = Object.keys(UNIT_NAMES);
export const BATTLE_SCALES = {
  limited: { label: 'Limited', personnel: 0, deployment: .02, troopLoss: .004 },
  standard: { label: 'Standard', personnel: 100_000, deployment: .04, troopLoss: .009 },
  major: { label: 'Major', personnel: 1_000_000, deployment: .08, troopLoss: .015 },
};
const weights = { troops: 1, tanks: 35, jets: 50, ships: 70 };
const landlocked = new Set('AFG AND ARM AUT AZE BTN BOL BWA BFA BDI CAF TCD CZE ETH HUN KAZ KGZ LAO LSO LIE LUX MWI MLI MDA MNG NPL NER MKD PRY RWA SMR SRB SVK SSD SWZ CHE TJK TKM UGA UZB VAT ZMB ZWE'.split(' '));
const sum = (values, fn) => kinds.reduce((total, key) => total + fn(key, values[key] ?? 0), 0);

const countryCode = nation => nation.isoA3 || partyHistory.regions[nation.id] || (nation.id === 'united-states' ? 'USA' : '');
export const hasPort = nation => !landlocked.has(countryCode(nation));

function estimatedFormations(nation, year) {
  const strength = Math.max(1, nation.military ?? 0);
  const tech = nation.techLevel ?? 0;
  const records = materialHistory[countryCode(nation)];
  let material = records?.[year];
  if (year > 2022 && year <= 2026) material = records?.['2022'];
  material ??= 1;
  return {
    troops: Math.max(300, Math.round((350 + strength * 210) * material)),
    tanks: year >= 1916 && tech >= 39 ? Math.round(strength * 4 * material) : 0,
    jets: year >= 1944 && tech >= 53 ? Math.round(strength * 2 * material) : 0,
    ships: hasPort(nation) && strength >= 20 ? Math.round(strength * .85 * material) : 0,
  };
}

export function initMilitaryPool(nation, startYear, equipmentYear = startYear) {
  const baseline = estimatedFormations(nation, equipmentYear);
  const records = personnelHistory[countryCode(nation)];
  // Carry the last published observation forward for recent starts. Earlier gaps remain game estimates.
  const sourceYear = records?.[startYear] !== undefined ? startYear
    : startYear > 2022 && records?.[2022] !== undefined ? 2022 : null;
  baseline.troops = sourceYear === null ? estimatedFormations(nation, startYear).troops : records[sourceYear];
  return { baseline, available: { ...baseline }, sourceYear };
}

export function recordMilitaryLosses(nation, losses) {
  const pool = nation.militaryPool;
  if (!pool) return;
  for (const kind of kinds) pool.available[kind] = Math.max(0, pool.available[kind] - (losses[kind] ?? 0));
}

export function expandMilitaryPool(nation, year, troopGrowth = 1.04) {
  const pool = nation.militaryPool;
  if (!pool) return;
  const estimates = estimatedFormations(nation, year);
  for (const kind of kinds) {
    if (kind === 'troops') {
      const scaled = Math.round(pool.baseline.troops * troopGrowth);
      const grown = Math.min(Math.max(estimates.troops, scaled), troopLimit(nation));
      pool.baseline.troops = Math.max(pool.baseline.troops, grown);
    } else if (estimates[kind] > pool.baseline[kind]) {
      pool.baseline[kind] = estimates[kind];
    }
  }
}

// Population bounds how large a fighting force can usefully be.
const troopShare = 0.03;
const equipmentPopulation = 5_000_000;
const troopLimit = nation => nation.population > 0 ? Math.max(300, Math.round(nation.population * troopShare)) : Infinity;

export function effectiveForceSize(nation) {
  const pool = nation.militaryPool;
  if (!pool) return 0;
  const equipmentShare = nation.population > 0 ? Math.min(1, nation.population / equipmentPopulation) : 1;
  return sum(pool.available, (kind, count) => kind === 'troops'
    ? Math.min(count, troopLimit(nation)) : count * weights[kind] * equipmentShare);
}

// Strength grows with the logarithm of force size. Technology and readiness set its quality.
export function combatPower(nation) {
  const cabinet = nation.cabinet;
  const defense = Array.isArray(cabinet) && cabinet.some(member => member.role === 'defense') ? 1.1 : 1;
  const base = nation.militaryPool
    ? Math.max(5, 5 + 35 * Math.log10(Math.max(1, effectiveForceSize(nation) / 200))) * (0.5 + 0.5 * militaryAvailability(nation))
    : (15 + (nation.military ?? 0)) * militaryAvailability(nation);
  return base * (0.8 + (nation.techLevel ?? 0) / 250) * (1 + 0.04 * (nation.defenseLevel ?? 0))
    * (1 + 0.02 * programLevel(nation, 'military')) * defense * (1 + boost(nation, 'combat'));
}

export function restoreMilitary(nation, share) {
  const pool = nation.militaryPool;
  if (!pool) return;
  for (const kind of kinds) {
    pool.available[kind] = Math.min(pool.baseline[kind], pool.available[kind] + (pool.baseline[kind] - pool.available[kind]) * share);
  }
}

export function replenishMilitary(nation, year, days, speedMultiplier = 1) {
  const pool = nation.militaryPool;
  if (!pool || days <= 0) return;
  const estimates = estimatedFormations(nation, year);
  const factoryBoost = 1 + Math.min(4, Math.max(0, nation.factories ?? 0) * 0.05);
  const boost = Math.max(0.5, Number(speedMultiplier) || 1) * factoryBoost;
  for (const kind of kinds) {
    if (estimates[kind] > pool.baseline[kind]) pool.baseline[kind] = estimates[kind];
    const capacity = pool.baseline[kind];
    // Replacement pacing follows the scale of the game formations, even when the historical pool is much larger.
    const replacementBase = Math.min(capacity, estimates[kind]);
    const rate = Math.max(.1, replacementBase * (kind === 'troops' ? .002 : .001)) * boost;
    pool.available[kind] = Math.min(capacity, pool.available[kind] + rate * days);
  }
}

export function militaryAvailability(nation) {
  const pool = nation.militaryPool;
  if (!pool) return 1;
  const capacity = sum(pool.baseline, (kind, count) => count * weights[kind]);
  return capacity > 0 ? sum(pool.available, (kind, count) => count * weights[kind]) / capacity : 0;
}

export function capDeployedUnits(nation, remaining) {
  const pool = nation.militaryPool;
  if (!pool) return;
  for (const kind of kinds) remaining[kind] = Math.min(remaining[kind], Math.floor(pool.available[kind]));
}

export function seedForce(nation, objective, year, battleDay, troops) {
  const initial = estimatedFormations(nation, year);
  if (troops !== undefined) initial.troops = troops;
  if (!hasPort(objective)) initial.ships = 0;
  capDeployedUnits(nation, initial);
  return { initial, remaining: { ...initial }, shipsArrive: battleDay + (nation.id === objective.id ? 0 : 2) };
}

function personnel(nation, year) {
  return Math.max(0, Math.floor(nation.militaryPool?.available.troops ?? estimatedFormations(nation, year).troops));
}

export function mobilizeBattle(world, war, year, battleDay) {
  const members = [...new Set([...war.attackers, ...war.defenders])];
  const usable = members.reduce((total, id) => total + personnel(world.nations[id], year), 0);
  const prior = BATTLE_SCALES[war.scale]?.personnel ?? 0;
  war.scale = Object.keys(BATTLE_SCALES).findLast(key => BATTLE_SCALES[key].personnel <= Math.max(usable, prior));
  const scale = BATTLE_SCALES[war.scale];
  const deployments = {};
  war.forces ??= {};
  for (const id of members) {
    const nation = world.nations[id];
    const available = personnel(nation, year);
    const reserved = world.wars.reduce((total, other) => total + (other !== war && other.status !== 'ended'
      ? Math.ceil(other.forces?.[id]?.remaining?.troops ?? 0) : 0), 0);
    const free = Math.max(0, available - reserved);
    const target = Math.floor(available * scale.deployment);
    const force = war.forces[id];
    if (!force) {
      war.forces[id] = seedForce(nation, world.nations[war.defender], year, battleDay, Math.min(free, target));
      continue;
    }
    // A saved deployment keeps its losses and may receive only the unfilled portion of its target.
    force.remaining.troops = Math.min(force.remaining.troops ?? 0, free);
    force.initial ??= { ...force.remaining };
    const extra = Math.min(Math.max(0, target - (force.initial.troops ?? 0)), free - Math.ceil(force.remaining.troops));
    if (extra > 0) {
      force.initial.troops = (force.initial.troops ?? 0) + extra;
      force.remaining.troops += extra;
      force.reinforcedTroops = (force.reinforcedTroops ?? 0) + extra;
      deployments[id] = extra;
    }
  }
  return deployments;
}

export function readiness(force, day) {
  const committed = sum(force.initial, (key, value) => value * weights[key]);
  const available = sum(force.remaining, (key, value) => key === 'ships' && day < force.shipsArrive ? 0 : value * weights[key]);
  return committed > 0 ? available / committed : 0;
}

export function computeCombinedArms(world, war, day, stances = {}) {
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const summary = {
    attackers: { troops: 0, tanks: 0, jets: 0, ships: 0, sailingShips: 0, techSum: 0, count: 0, bombardWeight: 0 },
    defenders: { troops: 0, tanks: 0, jets: 0, ships: 0, sailingShips: 0, techSum: 0, count: 0, bombardWeight: 0 },
  };
  for (const side of ['attackers', 'defenders']) {
    for (const id of war[side]) {
      const force = war.forces?.[id];
      const nation = world.nations[id];
      if (!force || !nation) continue;
      const bucket = summary[side];
      const bombardBoost = stances[id] === 'bombard' ? 1.25 : 1;
      bucket.troops += Math.max(0, force.remaining.troops ?? 0);
      bucket.tanks += Math.max(0, force.remaining.tanks ?? 0) * bombardBoost;
      bucket.jets += Math.max(0, force.remaining.jets ?? 0) * bombardBoost;
      const ships = Math.max(0, force.remaining.ships ?? 0);
      if (ships >= 1) {
        if (day >= (force.shipsArrive ?? 0)) bucket.ships += ships * bombardBoost;
        else bucket.sailingShips += ships;
      }
      bucket.techSum += nation.techLevel ?? 40;
      bucket.count += 1;
      if (stances[id] === 'bombard') bucket.bombardWeight += 1;
    }
  }
  const avgTech = side => summary[side].count ? summary[side].techSum / summary[side].count : 40;
  const domainInfo = (aVal, dVal, extra = {}) => {
    const total = aVal + dVal;
    if (total < 1) return { leader: 'none', ratio: 0, intensity: 0, attackersActive: false, defendersActive: false, ...extra };
    const ratio = clamp((aVal - dVal) / total, -1, 1);
    const leader = ratio > 0.15 ? 'attackers' : ratio < -0.15 ? 'defenders' : 'contested';
    const intensity = clamp(Math.log10(1 + total) / 3.5, 0.2, 1);
    return { leader, ratio, intensity, attackersActive: aVal >= 1, defendersActive: dVal >= 1, ...extra };
  };

  const airA = summary.attackers.jets * (0.7 + avgTech('attackers') / 200);
  const airD = summary.defenders.jets * (0.7 + avgTech('defenders') / 200);
  const armorA = summary.attackers.tanks * (0.7 + avgTech('attackers') / 250);
  const armorD = summary.defenders.tanks * (0.7 + avgTech('defenders') / 250);
  const navalA = summary.attackers.ships;
  const navalD = summary.defenders.ships;

  const air = domainInfo(airA, airD);
  const armor = domainInfo(armorA, armorD);
  const naval = domainInfo(navalA, navalD, {
    attackersSailing: summary.attackers.sailingShips >= 1,
    defendersSailing: summary.defenders.sailingShips >= 1,
  });
  const infantry = domainInfo(summary.attackers.troops, summary.defenders.troops);

  const sidePowerFactor = side => {
    const sign = side === 'attackers' ? 1 : -1;
    const edge = (air.ratio * 0.08 + armor.ratio * 0.07 + naval.ratio * 0.06) * sign;
    return clamp(1 + edge, 0.88, 1.18);
  };

  const lossMultipliers = side => {
    const enemy = side === 'attackers' ? 'defenders' : 'attackers';
    const enemySign = enemy === 'attackers' ? 1 : -1;
    const enemyAirEdge = Math.max(0, air.ratio * enemySign);
    const enemyArmorEdge = Math.max(0, armor.ratio * enemySign);
    const enemyNavalEdge = Math.max(0, naval.ratio * enemySign);
    const enemyTech = avgTech(enemy);
    const enemyHasJets = summary[enemy].jets >= 1;
    const enemyHasTanks = summary[enemy].tanks >= 1;
    const enemyHasShips = summary[enemy].ships >= 1;

    return {
      troops: clamp(1 + enemyAirEdge * 0.25 + enemyArmorEdge * 0.15 + enemyNavalEdge * 0.10, 0.85, 1.45),
      tanks: clamp((enemyHasTanks ? 0.85 : 0.45) + (enemyHasJets ? 0.25 : 0) + enemyAirEdge * 0.35 + enemyArmorEdge * 0.2, 0.4, 1.5),
      jets: clamp((enemyHasJets ? 0.75 : 0.15) + clamp(enemyTech / 200, 0.1, 0.45) + enemyAirEdge * 0.35, 0.22, 1.45),
      ships: clamp((enemyHasShips ? 0.7 : 0.08) + (enemyHasJets ? 0.35 : 0.05) + enemyAirEdge * 0.3 + enemyNavalEdge * 0.25, 0.12, 1.4),
    };
  };

  return {
    domains: { air, armor, naval, infantry },
    powerFactor: { attackers: sidePowerFactor('attackers'), defenders: sidePowerFactor('defenders') },
    breakthroughFactor: {
      attackers: 1 + Math.max(0, armor.ratio) * 0.14 + Math.max(0, air.ratio) * 0.08,
      defenders: 1 + Math.max(0, -armor.ratio) * 0.14 + Math.max(0, -air.ratio) * 0.08,
    },
    lossMultipliers: { attackers: lossMultipliers('attackers'), defenders: lossMultipliers('defenders') },
  };
}

export function applyUnitLosses(force, day, days, opposingShare, scale, context = null) {
  const losses = {};
  const multipliers = context?.lossMultipliers;
  for (const key of kinds) {
    const exposedDays = key === 'ships' ? Math.max(0, day + days - Math.max(day, force.shipsArrive ?? 0)) : days;
    const before = force.remaining[key] ?? 0;
    const troopRate = scale && opposingShare > 0 ? scale.troopLoss * (.5 + opposingShare) : .02 * opposingShare;
    const baseRate = key === 'troops' ? troopRate : .02 * opposingShare;
    const rate = Math.min(0.65, baseRate * (multipliers?.[key] ?? 1));
    const after = before * (1 - rate) ** exposedDays;
    force.remaining[key] = after;
    const initial = force.initial[key] ?? 0;
    const lost = Math.floor(initial - after + 1e-8) - Math.floor(initial - before + 1e-8);
    if (lost > 0) losses[key] = lost;
  }
  return losses;
}
