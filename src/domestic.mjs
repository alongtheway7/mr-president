import { TECHNOLOGIES } from './technologies.mjs';
import { hasPort, restoreMilitary } from './battle-units.mjs';
import { boost } from './boosts.mjs';
import { inventLeader, inventTraits, traitSum } from './leaders.mjs';
import { gameTimeAt } from './clock.mjs';
import { chance } from './seeded.mjs';
import { setMark } from './events.mjs';
import { majorityOf, STATE_NAMES } from './currents/faith.mjs';
import { pushEvents, swayOf } from './watcher/pushes.mjs';

const DAY = 86_400_000;
const SPEED = 12;
const REAL_GAME_DAY = DAY / SPEED;
const clamp = (value, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const catalogItem = (items, id) => items.find(item => item.id === id);
const hasRole = (n, role) => n.cabinet.some(member => member.role === role);
const noNews = () => {};
const GOVERNMENTS = {
  'Presidential republic': { democratic: true, termYears: 4, leaderTitle: 'President', legislature: 'National Assembly', court: 'Constitutional Court' },
  'Parliamentary democracy': { democratic: true, termYears: 5, leaderTitle: 'Prime Minister', legislature: 'Parliament', court: 'High Court' },
  'Constitutional monarchy': { democratic: true, termYears: 4, leaderTitle: 'Prime Minister', legislature: 'Parliament', court: 'High Court' },
  'Absolute monarchy': { democratic: false, termYears: 0, leaderTitle: 'Monarch', legislature: 'Royal council', court: 'Royal courts' },
  'One-party republic': { democratic: false, termYears: 0, leaderTitle: 'Chair', legislature: 'National council', court: 'High Court' },
  'Federal republic': { democratic: true, termYears: 5, leaderTitle: 'President', legislature: 'Federal Assembly', court: 'Federal Court' },
  'Military rule': { democratic: false, termYears: 0, leaderTitle: 'General', legislature: 'Military council', court: 'Military courts' },
  Theocracy: { democratic: false, termYears: 0, leaderTitle: 'High Keeper', legislature: 'Council of the Faithful', court: 'Courts of the Faithful' },
  'Communist state': { democratic: false, termYears: 0, leaderTitle: 'General Secretary', legislature: 'Supreme council', court: 'People’s Court' },
};

const ECONOMIES = { 'Market economy': 1.12, 'Mixed economy': 1.06, 'Planned economy': 1.01, 'Agrarian economy': 0.9 };

export function economyTier(economy) {
  if (Object.hasOwn(ECONOMIES, economy)) return economy;
  const label = String(economy ?? '');
  if (/planned|command|state led|state-led|state socialist|war economy/i.test(label)) return 'Planned economy';
  if (/mixed|social market|socialist market|reconstruction/i.test(label)) return 'Mixed economy';
  if (/market|capitalist/i.test(label)) return 'Market economy';
  if (/agrarian|colonial/i.test(label)) return 'Agrarian economy';
  return 'Mixed economy';
}

export function economyMultiplier(economy) {
  return ECONOMIES[economyTier(economy)] ?? 1;
}

export function civicModifiers(n) {
  const beliefs = n?.beliefs ?? {};
  const liberty = beliefs.liberty ?? 50;
  const equality = beliefs.equality ?? 50;
  const tradition = beliefs.tradition ?? 50;
  const nationalism = beliefs.nationalism ?? 50;
  // What people believe now, where the living world keeps track of it.
  const majority = n?.life?.faith ? STATE_NAMES[majorityOf(n)] ?? null
    : n?.historicalEvidence?.religion?.status === 'majority' ? n.historicalEvidence.religion.majority : null;
  const policy = n?.religionPolicy ?? null;
  const secular = policy === 'Secular government';
  const alignedFaith = Boolean(policy && !secular && majority && policy === majority);
  const mismatchedFaith = Boolean(policy && !secular && majority && policy !== majority);
  const researchSpeed = Math.round(clamp(1 - (liberty - 50) * 0.002 - (secular ? 0.05 : 0), 0.85, 1.12) * 1000) / 1000;
  const influenceBonus = Math.round(((liberty - 50) * 0.004 + (secular ? 0.04 : 0)) * 100) / 100;
  const unrestFactor = Math.round(clamp(1 - (equality - 50) * 0.004 - (alignedFaith ? 0.1 : 0) + (mismatchedFaith ? 0.15 : 0), 0.7, 1.35) * 100) / 100;
  const swayBonus = Math.round((tradition - 50) * 0.08) + (alignedFaith ? 4 : mismatchedFaith ? -3 : 0);
  const warRallyBonus = Math.round((nationalism - 50) * 0.12 * 10) / 10;
  const religionEffect = !policy ? null
    : secular ? 'Secular policy: +5% research speed and +0.04 daily influence'
      : alignedFaith ? 'Aligned with majority faith: +4% institutional backing and -10% unrest buildup'
        : mismatchedFaith ? 'Friction with majority faith: -3% institutional backing and +15% unrest buildup'
          : 'Symbolic official recognition';
  return { researchSpeed, influenceBonus, unrestFactor, swayBonus, warRallyBonus, religionEffect };
}

// Money is priced in "days of the country's own income" so that every country faces the same choices.
const ECONOMY_RULES = {
  buildCostGrowth: 1.15,
  maxDefenseLevel: 10,
  techCostPerDay: 150,
  upkeep: { cabinetRole: 0.03, armyBase: 0.05, armyPerRating: 0.0015, defenseLevel: 0.015, occupation: 0.02, occupiedShare: 0.06 },
  policyIncome: { relief: -0.03, commerce: 0.03, levy: 0.06 },
};

// Happiness and approval close this share of the gap to their baseline each game day.
const MOOD_DRIFT_PER_DAY = 0.04;
const ECONOMY_MOOD = { 'Market economy': 0, 'Mixed economy': 2, 'Planned economy': -2, 'Agrarian economy': -1 };
const STATUTE_MOOD = {
  relief: { happiness: 5, approval: 4 },
  commerce: { happiness: 2, approval: 2 },
  oversight: { happiness: 1, approval: 4 },
  levy: { happiness: -6, approval: -7 },
};

// Crisis windows in real hours at the default clock. One game day is two real hours at 12×,
// so faster clocks shorten these windows in proportion.
const CRISIS_HOURS = {
  debate: 8, review: 12, override: 8, judicial: 8,
  inquiry: 12, trial: 16,
  confidenceWarning: 8, confidenceMotion: 12, coup: 12,
};
export const crisisDays = key => CRISIS_HOURS[key] * 3_600_000 / REAL_GAME_DAY;

// What each completed level of a permanent project or program is worth, beyond its immediate effect.
const DEVELOPMENT_RULES = {
  researchPerSchool: 0.02,
  unrestPerStability: 0.03,
  influencePerSociety: 0.08,
};

// The starting income anchors prices. Growth after that makes everything relatively more affordable.
export function economyBasis(n) {
  return Number(n?.economyBasis ?? n?.income) || 0;
}

function projectCost(n, project) {
  const repeats = project.repeatable ? 0 : n.builds?.[project.id] ?? 0;
  return Math.round(economyBasis(n) * project.incomeDays * ECONOMY_RULES.buildCostGrowth ** repeats);
}

// Completed levels of a permanent project. Work still under construction does not count.
function developmentLevel(n, id) {
  return Math.max(0, (n?.builds?.[id] ?? 0) - (n?.projects ?? []).filter(project => project.id === id).length);
}

// Whether no further level of this project can be started.
function projectMaxed(n, project) {
  if (project.id === 'defense') return (n.defenseLevel ?? 0) >= ECONOMY_RULES.maxDefenseLevel;
  return Boolean(project.maxLevel) && (n.builds?.[project.id] ?? 0) >= project.maxLevel;
}

const CIVIC_PRIORITIES = Object.freeze({
  liberty: 'Civil liberties',
  equality: 'Social equality',
  tradition: 'Tradition',
  nationalism: 'National identity',
});

const RULES = {
  maxNameLength: 48,
  renameCost: 35,
  reformCost: 38,
  campaignCost: 25,
  snapElectionCost: 20,
  proposalCost: 12,
  lowBackingDecreeCost: 15,
  swayMin: 10,
  swayMax: 100,
  roles: [
    { id: 'chief', name: 'Chief of Staff', cost: 35, description: 'Improves influence growth and electoral odds.', person: 'Morgan Bell' },
    { id: 'finance', name: 'Finance Minister', cost: 30, description: 'Raises daily treasury income by 12%.', person: 'Samira Vale' },
    { id: 'science', name: 'Science Minister', cost: 25, description: 'Completes newly queued research 25% faster.', person: 'Emil Hart' },
    { id: 'justice', name: 'Justice Advisor', cost: 30, description: 'Improves your estimate for winning institutional backing.', person: 'Dana Reyes' },
    { id: 'defense', name: 'Defense Minister', cost: 30, description: 'Speeds defense projects and helps your forces in a campaign.', person: 'Nadia Stone' },
    { id: 'intelligence', name: 'Intelligence Advisor', cost: 30, description: 'Improves mission odds and explains the uncertainty in weekly war reports.', person: 'Alex Mercer' },
  ],
  projects: [
    { id: 'services', name: 'Public services', incomeDays: 2, repeatable: true, days: 3, description: 'Lifts happiness and public approval for a while.' },
    { id: 'infrastructure', name: 'Infrastructure', incomeDays: 4, days: 5, description: 'Permanently adds 6% to base daily income.' },
    { id: 'defense', name: 'Defense readiness', incomeDays: 3.5, days: 5, description: 'Raises force quality by 4% (10 levels) and restores some lost units. Adds army upkeep.' },
    { id: 'factory', name: 'Military factory', incomeDays: 8, days: 4, description: 'Builds a military factory, increasing force replenishment speed by 5% (up to 400% max boost).' },
    { id: 'schools', name: 'Schools and libraries', incomeDays: 2.5, days: 4, description: 'Improves happiness and the national technology score. Each completed level speeds research by 2%.' },
    { id: 'institutions', name: 'Civic institutions', incomeDays: 3, days: 4, maxLevel: 10, description: 'Raises the happiness and approval baselines by 1 and slows unrest by 3% per level, up to 10 levels.' },
  ],
  policies: [
    { id: 'relief', name: 'Household Relief Act', description: 'Raises happiness and approval while in force. Daily income −3%. Replaces the revenue act.', popular: true },
    { id: 'commerce', name: 'Commerce and Infrastructure Act', description: 'Daily income +3% while in force and a calmer public mood.', popular: true },
    { id: 'oversight', name: 'Public Integrity Act', description: 'Improves institutional trust and public approval.', popular: true },
    { id: 'levy', name: 'Emergency Revenue Act', description: 'Daily income +6% while in force, at a lasting cost to happiness. Replaces household relief.', popular: false },
  ],
  reforms: {
    government: Object.keys(GOVERNMENTS).slice(0, 5),
    economy: Object.keys(ECONOMIES),
    religion: ['Secular government', 'Christianity', 'Islam', 'Hinduism', 'Buddhism', 'Judaism', 'Sikhism', 'Shinto', 'Indigenous traditions'],
  },
  technologies: TECHNOLOGIES,
};

export function religionPolicyLabel(value) {
  if (!RULES.reforms.religion.includes(value)) return null;
  return value === 'Secular government' ? value : `Official recognition of ${value}`;
}

function deadlineAfterYears(years, world, now) {
  if (!world) return now + Math.round(years * 365.2425 * REAL_GAME_DAY);
  const epoch = Date.UTC(world.startYear, 0, 1);
  const date = new Date(epoch + (now - world.startedAt) * SPEED);
  const month = date.getUTCMonth() + Math.round(years * 12);
  date.setUTCMonth(month);
  if (date.getUTCMonth() !== month % 12) date.setUTCDate(0);
  return world.startedAt + Math.round((date.getTime() - epoch) / SPEED);
}

function termDeadline(n, world, now) {
  return n.democratic && n.termYears ? deadlineAfterYears(n.termYears, world, now) : null;
}

function isUS(n) {
  return n.leaderTitle === 'President' && n.legislature === 'Congress' &&
    /^United States(?: of America)?$/i.test(n.historicalName);
}

function constitutionOf(n) {
  const us = isUS(n);
  const archetype = !n?.democratic ? 'authoritarian'
    : /presidential/i.test(n.government || '') ? 'presidential' : 'parliamentary';
  return {
    us,
    archetype,
    executiveReview: archetype === 'presidential' && Boolean(n.legislature),
    impeachment: archetype === 'presidential' && Boolean(n.legislature),
    confidenceVote: archetype === 'parliamentary' && Boolean(n.legislature),
    snapElection: archetype === 'parliamentary' && Boolean(n.nextElectionAt),
    eliteRisk: archetype === 'authoritarian',
  };
}

export function initDomestic(profile, now = Date.now()) {
  return {
    happiness: 62,
    approval: 59,
    influence: 70,
    influenceRate: 1.68,
    legislatureSupport: profile.democratic ? 55 : 62,
    courtSupport: 50,
    chamberParty: profile.party,
    nextElectionAt: termDeadline(profile, null, now),
    nextLegislativeAt: null,
    officeSince: now,
    terms: 0,
    candidate: false,
    cabinet: [],
    projects: [],
    research: null,
    pendingReform: null,
    religionPolicy: null,
    bill: null,
    lastLaw: null,
    nextBillAt: now + 2 * REAL_GAME_DAY,
    unrestDays: 0,
    noConfidenceDays: 0,
    confidenceMotion: null,
    coupDays: 0,
    misconduct: false,
    impeachment: null,
    nextAiProjectAt: now,
    economyBasis: profile.income,
    builds: {},
    statutes: {},
    defenseLevel: 0,
  };
}

function takeOffice(n, now, leader, world) {
  n.leader = leader;
  n.officeSince = now;
  n.nextElectionAt = termDeadline(n, world, now);
  n.nextLegislativeAt = isUS(n) ? deadlineAfterYears(2, world, now) : null;
  n.candidate = false;
  n.terms = 0;
  n.influence = Math.min(70, n.influence);
  n.influenceRate = influenceRate(n, now, world);
  n.unrestDays = 0;
  n.noConfidenceDays = 0;
  n.confidenceMotion = null;
  n.coupDays = 0;
  n.misconduct = false;
  n.impeachment = null;
}

function territoryShare(other, holderId) {
  if (!other || !holderId || other.id === holderId) return 0;
  if (other.occupiedBy === holderId) return 1;
  if (Array.isArray(other.territoryHoldings)) {
    const held = other.territoryHoldings.filter(id => id === holderId).length;
    if (held > 0) return held / Math.max(1, other.territoryHoldings.length);
  }
  return 0;
}

function strategicTraits(nation) {
  if (!nation) return { port: false, resources: false, manpower: false, labels: [] };
  const port = hasPort(nation);
  const resources = economyBasis(nation) >= 12_000_000 || /market|mixed/i.test(String(nation.economy ?? ''));
  const manpower = (nation.population ?? 0) >= 10_000_000;
  const labels = [];
  if (port) labels.push('Deep-water ports');
  if (resources) labels.push('Resource & industrial hub');
  if (manpower) labels.push('Manpower reserve');
  return { port, resources, manpower, labels };
}

export function occupiedManpowerBonus(n, world) {
  if (!world?.nations || !n?.id) return 0;
  let extraPop = 0;
  for (const other of Object.values(world.nations)) {
    const share = territoryShare(other, n.id);
    if (share > 0) extraPop += (other.population ?? 0) * share * 0.1;
  }
  if (extraPop <= 0) return 0;
  const ownPop = Math.max(1_000_000, n.population ?? 1_000_000);
  return Math.min(0.4, Math.round((extraPop / ownPop) * 1000) / 1000);
}

function occupiedCount(n, world) {
  if (!world?.nations || !n?.id) return 0;
  let count = 0;
  for (const other of Object.values(world.nations)) {
    if (other.occupiedBy === n.id) count += 1;
  }
  return count;
}

function incomeBreakdown(n, world) {
  const base = Number(n.income) || 0;
  const tier = economyTier(n.economy);
  const econMult = economyMultiplier(n.economy);
  const financeMult = hasRole(n, 'finance') ? 1.12 : 1;
  let occupationTribute = 0;
  let occupiedPorts = 0;
  if (world && n.id) {
    if (world.nations) {
      for (const other of Object.values(world.nations)) {
        const share = territoryShare(other, n.id);
        if (share > 0) {
          const traits = strategicTraits(other);
          const rate = traits.resources ? 0.20 : 0.15;
          occupationTribute += (Number(other.income) || 0) * rate * share;
          if (traits.port && share >= 0.5) occupiedPorts += 1;
        }
      }
    }
  }
  const portBonus = Math.min(0.06, occupiedPorts * 0.02);
  const occupiedPenalty = n.occupiedBy ? 0.25 : 0;
  const statecraftMult = Math.max(0.4, 1 + portBonus - occupiedPenalty);
  const boostMultiplier = 1 + boost(n, 'income');
  const rawEffective = Math.max(5, base * econMult * financeMult * statecraftMult * boostMultiplier)
    + occupationTribute;
  const effective = Math.round(Math.max(5, rawEffective) * 100) / 100;
  const upkeep = upkeepBreakdown(n, world);
  return { net: Math.round((effective - upkeep.total) * 100) / 100, effective };
}

function upkeepBreakdown(n, world) {
  const rates = ECONOMY_RULES.upkeep;
  const basis = economyBasis(n);
  const round = value => Math.round(value * 100) / 100;
  const cabinet = round(basis * rates.cabinetRole * (n.cabinet?.length ?? 0));
  const military = round(basis * (rates.armyBase + rates.armyPerRating * (n.military ?? 0) + rates.defenseLevel * (n.defenseLevel ?? 0)));
  let occupation = 0;
  if (world?.nations && n.id) {
    for (const other of Object.values(world.nations)) {
      if (other.occupiedBy === n.id) occupation += basis * rates.occupation + (Number(other.income) || 0) * rates.occupiedShare;
    }
  }
  occupation = round(occupation);
  return { cabinet, military, occupation, total: round(cabinet + military + occupation) };
}

// The levels that happiness and approval settle toward when nothing else happens.
export function moodBaseline(n, world) {
  const factors = [];
  let happiness = 55;
  let approval = 52;
  const add = (label, mood, standing = mood) => {
    if (!mood && !standing) return;
    happiness += mood;
    approval += standing;
    factors.push({ label, happiness: mood, approval: standing });
  };
  add('Economic system', ECONOMY_MOOD[economyTier(n.economy)] ?? 0);
  for (const id of Object.keys(n.statutes ?? {})) {
    const effect = STATUTE_MOOD[id];
    if (effect) add(catalogItem(RULES.policies, id).name, effect.happiness, effect.approval);
  }
  if (n.life) {
    const conditions = Math.round((n.life.prosperity - 50) * 0.75);
    add('Living conditions', conditions, Math.round(conditions * 0.8));
    add('Leadership', traitSum(n, 'mood'), traitSum(n, 'standing'));
  }
  if (n.cabinet && hasRole(n, 'chief')) add('Chief of Staff', 0, 3);
  add('Civic institutions', developmentLevel(n, 'institutions'));
  const war = world?.wars?.find(entry => entry.status !== 'ended' && (entry.attackers?.includes(n.id) || entry.defenders?.includes(n.id)));
  if (war) {
    const offensive = war.attackers.includes(n.id);
    add(offensive ? 'Offensive war' : 'Defensive war', offensive ? -8 : -4);
  }
  if (n.occupiedBy) add('Foreign occupation', -12);
  else if (n.territoryHoldings) add('Lost territory', -2 * n.territoryHoldings.filter(Boolean).length);
  if (economyBasis(n) > 0 && Number(n.treasury) < economyBasis(n) * 0.5) add('Empty treasury', -12);
  add('Programs and events', boost(n, 'happiness'), boost(n, 'approval'));
  return { happiness: clamp(happiness), approval: clamp(approval), factors };
}

function driftMood(n, world, days) {
  const baseline = moodBaseline(n, world);
  const remaining = (1 - MOOD_DRIFT_PER_DAY) ** days;
  for (const key of ['happiness', 'approval']) {
    if (Number.isFinite(n[key])) n[key] = clamp(baseline[key] + (n[key] - baseline[key]) * remaining);
  }
}

function influenceRate(n, now, world) {
  const happiness = clamp(n.happiness);
  const experience = clamp((now - n.officeSince) / (14 * REAL_GAME_DAY), 0, 1);
  const majority = n.party === n.chamberParty && n.legislatureSupport >= 50 ? 0.28 : 0;
  const civicBonus = n.beliefs ? civicModifiers(n).influenceBonus : 0;
  const garrisonUpkeep = occupiedCount(n, world) * 0.35;
  const raw = (0.45 + 4.2 * (happiness / 100) ** 1.7 + majority + (hasRole(n, 'chief') ? 0.35 : 0) + civicBonus) *
    (0.45 + 0.55 * experience) - garrisonUpkeep + boost(n, 'influence');
  return Math.max(0.1, raw);
}

// Gains shrink as a public that is already content has less left to give. Losses apply in full.
function sentiment(n, happiness, approval = happiness) {
  const apply = (value, change) => clamp(value + (change > 0 ? change * Math.min(1, (100 - value) / 50) : change));
  n.happiness = apply(n.happiness, happiness);
  n.approval = apply(n.approval, approval);
}

function grantProject(n, id, world, now) {
  if (id === 'services') {
    const eqBoost = n.beliefs ? ((n.beliefs.equality ?? 50) - 50) * 0.04 : 0;
    sentiment(n, 9 + eqBoost, 7 + eqBoost * 0.5);
  }
  if (id === 'infrastructure') n.income += Math.round(n.income * 0.06);
  if (id === 'defense') {
    n.defenseLevel = Math.min(ECONOMY_RULES.maxDefenseLevel, (n.defenseLevel ?? 0) + 1);
    restoreMilitary(n, 0.1);
  }
  if (id === 'factory') {
    n.factories = Math.min(80, (n.factories ?? 0) + 1);
  }
  if (id === 'schools') {
    sentiment(n, 5, 4);
    n.techLevel = clamp(n.techLevel + 2);
  }
}

function accrue(n, world, from, to) {
  if (to <= from) return;
  const days = (to - from) / REAL_GAME_DAY;
  n.treasury = Math.max(0, n.treasury + incomeBreakdown(n, world).net * days);
  const maturity = n.officeSince + 14 * REAL_GAME_DAY;
  const earlyDays = clamp((maturity - from) / REAL_GAME_DAY, 0, days);
  const earlyRate = influenceRate(n, from + earlyDays * REAL_GAME_DAY / 2, world);
  const matureRate = influenceRate(n, Math.max(maturity, to), world);
  n.influence = clamp(n.influence + earlyRate * earlyDays + matureRate * (days - earlyDays), 0, 1000);
}

function passiveProgress(n, world, from, to) {
  let cursor = from;
  for (const job of n.projects.filter(project => project.endsAt <= to).sort((a, b) => a.endsAt - b.endsAt)) {
    const when = Math.max(cursor, job.endsAt);
    accrue(n, world, cursor, when);
    cursor = when;
    grantProject(n, job.id, world, when);
    n.projects = n.projects.filter(project => project !== job);
  }
  accrue(n, world, cursor, to);
  n.influenceRate = influenceRate(n, to, world);
}

const firstNames = ['Adrian', 'Amina', 'Avery', 'Camille', 'Daniel', 'Gabriel', 'Imani', 'Jordan', 'Mara', 'Marin', 'Nadia', 'Noor', 'Ren', 'Rosa', 'Samir', 'Tariq'];
const surnames = ['Arden', 'Belmont', 'Castell', 'Fernandez', 'Han', 'Haddad', 'Meyer', 'Moreau', 'Nakamura', 'Okafor', 'Park', 'Ramos', 'Silva', 'Wells'];

function hash(text) {
  let value = 2166136261;
  for (const character of String(text)) value = Math.imul(value ^ character.codePointAt(0), 16777619);
  return value >>> 0;
}

function opponent(n, revolution = false, keepParty = false) {
  const seed = hash(`${n.id}:${n.leader}:${n.nextElectionAt}`);
  // Somebody a god has called comes first, then whoever ./people.mjs expects, then somebody invented.
  const named = [n.line?.called, keepParty ? n.line?.deputy : n.line?.rival].find(person => person && person.name !== n.leader);
  const living = n.life ? named?.name ?? inventLeader(n, seed) : null;
  const alternate = n.parties.find(party => party !== n.party);
  const direction = seed % 2 === 0 ? 1 : -1;
  return {
    name: living ?? `${firstNames[seed % firstNames.length]} ${surnames[Math.floor(seed / firstNames.length) % surnames.length]}`,
    ...(living && named ? { real: true, spared: named.spared, traits: named.traits } : {}),
    party: keepParty ? n.party : (living && named?.party && (n.parties.find(party => party.toLowerCase().includes(named.party.toLowerCase()) || named.party.toLowerCase().includes(party.toLowerCase())) ?? named.party)) || (alternate ?? (revolution ? 'Provisional Coalition' : 'Civic Opposition')),
    beliefs: {
      ...n.beliefs,
      liberty: clamp(n.beliefs.liberty + 9 * direction),
      tradition: clamp(n.beliefs.tradition - 7 * direction),
    },
  };
}

function succeed(n, world, now, next) {
  if (n.life) n.past = [...(n.past ?? []), [n.leader, new Date(gameTimeAt(world, world.lastTick)).getUTCFullYear()]].slice(-5);
  takeOffice(n, now, next.name, world);
  if (n.life) n.life = { ...n.life, traits: next.traits ?? inventTraits(`${n.id}:${next.name}:${Math.round(now)}`), since: now, real: next.real === true, spared: next.spared === true };
  if (n.line?.called?.name === next.name) delete n.line.called;
  n.party = next.party;
  n.beliefs = next.beliefs;
  if (!n.parties.includes(next.party)) n.parties.push(next.party);
  n.cabinet = [];
  n.influence = Math.min(20, n.influence);
  n.approval = clamp((n.happiness + 55) / 2);
  n.influenceRate = influenceRate(n, now, world);
}

// Who would take over if the leader lost.
export const challengerOf = n => opponent(n).name;

export function electionChance(n) {
  return Math.round(clamp(12 + n.approval * 0.67 + (n.happiness - 50) * 0.35 +
    (hasRole(n, 'chief') ? 8 : 0) + (n.party === n.chamberParty ? 5 : 0), 5, 95));
}

function resolveElection(n, world, now, emit) {
  if (!n.nextElectionAt || now < n.nextElectionAt) return;
  const next = opponent(n);
  // Seeded in the living world, so that the same world repeats exactly.
  const roll = world.living ? chance(`${world.id}:election:${n.id}:${n.nextElectionAt}`) : Math.random();
  const sways = n.sways?.filter(sway => sway.polls <= now) ?? [];
  const pushed = sways.length ? swayOf(n) : 0;
  const won = n.backed && !pushed ? true : (n.candidate || n.backed) && roll * 100 < Math.max(3, Math.min(97, electionChance(n) + (n.backed ?? 0) + pushed));
  const causes = pushEvents(sways);
  if (n.sways || world.watcher) n.lastElection = { won, name: won ? n.leader : next.name, at: world.lastTick, polls: n.nextElectionAt };
  if (n.sways) {
    delete n.sways;
    // A result that nobody expected is not always believed.
    if (sways.some(sway => sway.loud && (sway.for === 'incumbent') === won) && chance(`${world.id}:fraud:${n.id}:${n.nextElectionAt}`) < .45) {
      const event = emit('politics', `Many in ${n.name} refuse to believe the result.`, { nations: [n.id], level: 'story', why: 'Nobody they know voted for the winner.', causes });
      if (event) setMark(n, 'unrest', 60, now, event);
    }
  }
  if (won) {
    n.terms += 1;
    n.candidate = false;
    n.nextElectionAt = termDeadline(n, world, now);
    if (isUS(n)) n.nextLegislativeAt = deadlineAfterYears(2, world, now);
    n.legislatureSupport = clamp((n.legislatureSupport + n.approval) / 2);
    n.chamberParty = n.legislatureSupport >= 50 ? n.party : next.party;
    emit('election', `${n.leader} won another term in ${n.name}.`, { nations: [n.id], why: `Approval stood at ${Math.round(n.approval)}%.`, causes });
    return;
  }
  const former = n.leader;
  const why = !n.candidate ? `${former} did not stand again.` : `Approval had slipped to ${Math.round(n.approval)}%.`;
  succeed(n, world, now, next);
  n.chamberParty = next.party;
  n.legislatureSupport = 52;
  emit('election', `${next.name} of the ${next.party} succeeded ${former} in ${n.name}.`, { nations: [n.id], why, causes });
}

function resolveMidterm(n, world, now, emit) {
  if (!n.nextLegislativeAt || now < n.nextLegislativeAt) return;
  const alternative = opponent(n).party;
  n.legislatureSupport = clamp(Math.round((n.approval + n.legislatureSupport) / 2));
  n.chamberParty = n.legislatureSupport >= 50 ? n.party : alternative;
  n.nextLegislativeAt = deadlineAfterYears(2, world, now);
  emit('election', `The ${n.chamberParty} won a congressional majority in ${n.name}'s midterm elections.`);
}

function advanceCrisis(n, world, now, days, emit) {
  const constitution = constitutionOf(n);
  const civic = civicModifiers(n);
  const unrestThreshold = constitution.eliteRisk ? 35 : 27;
  const regimeFactor = constitution.eliteRisk ? 1.35 : 1;
  const stability = 1 + DEVELOPMENT_RULES.unrestPerStability *
    developmentLevel(n, 'institutions');
  if (n.happiness < unrestThreshold) n.unrestDays += days * civic.unrestFactor * regimeFactor / stability;
  else n.unrestDays = Math.max(0, n.unrestDays - days * 2);

  if (n.unrestDays >= 12) {
    const next = opponent(n, true);
    succeed(n, world, now, next);
    sentiment(n, 12, 10);
    emit('revolution', `After prolonged unrest, ${next.name} took office in ${n.name} with the ${next.party}.`, { nations: [n.id], why: `Life in ${n.name} had been miserable for weeks.` });
    return true;
  }

  // Presidential / semi-presidential impeachment on misconduct.
  if (constitution.impeachment && n.misconduct) {
    if (!n.impeachment && n.legislatureSupport < 32 && n.approval < 42) {
      n.impeachment = { stage: constitution.us ? 'house' : 'inquiry', remainingDays: crisisDays('inquiry') };
      const chamber = constitution.us ? 'The House' : n.legislature;
      emit('impeachment', `${chamber} opened an impeachment inquiry into alleged misconduct in ${n.name}.`);
      return false;
    }
    if (!n.impeachment) return false;
    n.impeachment.remainingDays -= days;
    if (n.impeachment.remainingDays > 0) return false;
    if ((n.impeachment.stage === 'house' || n.impeachment.stage === 'inquiry') && n.legislatureSupport < 50) {
      n.impeachment = { stage: constitution.us ? 'senate' : 'trial', remainingDays: crisisDays('trial') };
      const message = constitution.us
        ? `The House approved articles of impeachment. A Senate trial has begun in ${n.name}.`
        : `${n.legislature} approved articles of impeachment. A removal trial has begun in ${n.name}.`;
      emit('impeachment', message);
      return false;
    }
    const removed = (n.impeachment.stage === 'senate' || n.impeachment.stage === 'trial') && n.legislatureSupport <= 33;
    n.impeachment = null;
    n.misconduct = false;
    if (!removed) {
      emit('impeachment', `Impeachment proceedings in ${n.name} ended without removal.`);
      return false;
    }
    const next = opponent(n, false, true);
    succeed(n, world, now, next);
    const removalMessage = constitution.us
      ? `The Senate convicted and removed the president of ${n.name}. Vice President ${next.name} took office.`
      : `${n.legislature} removed the ${n.leaderTitle.toLowerCase()} of ${n.name}. ${next.name} took office.`;
    emit('impeachment', removalMessage);
    return true;
  }

  // Parliamentary vote of no confidence when legislative support and approval collapse.
  if (constitution.confidenceVote) {
    if (!n.confidenceMotion) {
      if (n.legislatureSupport < 28 && n.approval < 38) n.noConfidenceDays = (n.noConfidenceDays ?? 0) + days;
      else n.noConfidenceDays = Math.max(0, (n.noConfidenceDays ?? 0) - days * 2);
      if (n.noConfidenceDays >= crisisDays('confidenceWarning')) {
        n.noConfidenceDays = 0;
        n.confidenceMotion = { remainingDays: crisisDays('confidenceMotion') };
        emit('politics', `${n.legislature} tabled a vote of no confidence against ${n.leader}'s government in ${n.name}.`);
      }
      return false;
    }
    n.confidenceMotion.remainingDays -= days;
    if (n.confidenceMotion.remainingDays > 0) return false;
    const fell = n.legislatureSupport < 45;
    n.confidenceMotion = null;
    if (!fell) {
      emit('politics', `${n.leader} survived the vote of no confidence in ${n.name}.`);
      return false;
    }
    const next = opponent(n);
    succeed(n, world, now, next);
    n.chamberParty = next.party;
    n.legislatureSupport = 54;
    emit('election', `${n.legislature} passed a vote of no confidence in ${n.name}. ${next.name} of the ${next.party} formed a new government.`);
    return true;
  }

  // Authoritarian / monarchical elite-backing crisis.
  if (constitution.eliteRisk) {
    if (n.legislatureSupport < 22 && n.approval < 30) n.coupDays = (n.coupDays ?? 0) + days;
    else n.coupDays = Math.max(0, (n.coupDays ?? 0) - days * 2);
    if (n.coupDays >= crisisDays('coup')) {
      const next = opponent(n, true);
      succeed(n, world, now, next);
      n.legislatureSupport = 55;
      sentiment(n, 6, 8);
      emit('revolution', `Senior factions in ${n.name} ousted the leadership. ${next.name} assumed power.`);
      return true;
    }
  }
  return false;
}

// Puts a new system of government in place and remembers the one before it.
export function adoptGovernment(n, value, world, now) {
  if (n.life) n.life.former = n.government;
  Object.assign(n, GOVERNMENTS[value], {
    government: value, candidate: false, terms: 0, impeachment: null, confidenceMotion: null,
    noConfidenceDays: 0, coupDays: 0, nextLegislativeAt: null,
  });
  n.nextElectionAt = termDeadline(n, world, now);
}

function finishReform(n, world, now, emit) {
  const { category, value } = n.pendingReform;
  n.pendingReform = null;
  let outcome;
  if (category === 'government') {
    adoptGovernment(n, value, world, now);
    sentiment(n, -4, -5);
    outcome = `adopted ${value}`;
  } else if (category === 'economy') {
    n.economy = value;
    sentiment(n, -2, -2);
    outcome = `adopted ${value}`;
  } else if (category === 'religion') {
    n.religionPolicy = value;
    sentiment(n, -2, -2);
    outcome = `set its religious policy to ${religionPolicyLabel(value) ?? value}`;
  } else {
    n.beliefs[category] = clamp(n.beliefs[category] + value * 8);
    outcome = category === 'faith' ? 'completed its existing faith reform'
      : `changed its civic priority for ${(CIVIC_PRIORITIES[category] ?? category).toLowerCase()}`;
  }
  emit('reform', `${n.name} ${outcome}.`, { nations: [n.id], ...(n.life ? { why: `${n.leader} pushed the change through.` } : {}) });
}

function enactLaw(n, policy, now, emit) {
  const oldIncome = n.income;
  const priorStatutes = { ...n.statutes };
  if (policy.id === 'relief') sentiment(n, 8, 5);
  if (policy.id === 'commerce') sentiment(n, 3, 3);
  if (policy.id === 'oversight') {
    sentiment(n, 3, 5);
    n.legislatureSupport = clamp(n.legislatureSupport + 8);
    n.misconduct = false;
  }
  if (policy.id === 'levy') sentiment(n, -8, -8);
  setStatute(n, policy.id);
  n.lastLaw = { id: policy.id, name: policy.name, enactedAt: now, challenged: false, incomeDelta: n.income - oldIncome, priorStatutes };
  n.bill = null;
  n.nextBillAt = now + 6 * REAL_GAME_DAY;
  emit('law', `${n.name} enacted the ${policy.name}.`);
}

// Each act is in force once. Its income effect is removed again when the act is replaced.
function setStatute(n, id) {
  n.statutes = { ...n.statutes };
  const opposite = id === 'relief' ? 'levy' : id === 'levy' ? 'relief' : null;
  if (opposite && Object.hasOwn(n.statutes, opposite)) {
    n.income -= n.statutes[opposite];
    delete n.statutes[opposite];
  }
  if (Object.hasOwn(n.statutes, id)) return;
  const delta = Math.round(economyBasis(n) * (ECONOMY_RULES.policyIncome[id] ?? 0));
  n.income += delta;
  n.statutes[id] = delta;
}

function overturnLaw(n) {
  n.income -= n.lastLaw.incomeDelta;
  if (n.lastLaw.priorStatutes) n.statutes = { ...n.lastLaw.priorStatutes };
  n.lastLaw.overturned = true;
}

function openBill(n, policy, emit) {
  n.bill = { id: policy.id, name: policy.name, stage: 'debate', remainingDays: crisisDays('debate') };
  emit('law', `${n.legislature} in ${n.name} opened debate on the ${policy.name}.`);
}

// Repeatable in the living world.
const draw = (n, world, kind) => (world.living ? chance(`${world.id}:${kind}:${n.id}:${n.nextBillAt}`) : Math.random()) * 100;

function advanceBill(n, world, now, days, emit) {
  if (!n.bill) {
    if (!n.democratic || now < n.nextBillAt) return;
    const options = RULES.policies.filter(policy => policy.id !== n.lastLaw?.id);
    openBill(n, options[hash(`${n.id}:${n.nextBillAt}`) % options.length], emit);
    return;
  }
  n.bill.remainingDays -= days;
  if (n.bill.remainingDays > 0) return;
  const policy = catalogItem(RULES.policies, n.bill.id);
  if (n.bill.stage === 'judicial') {
    // A higher court score represents stronger backing for the government's position.
    if (draw(n, world, 'court') >= n.courtSupport) {
      overturnLaw(n);
      emit('law', `${n.court} struck down the ${policy.name} in ${n.name}.`);
    } else emit('law', `${n.court} upheld the ${policy.name} in ${n.name}.`);
    n.bill = null;
    return;
  }
  if (n.bill.stage === 'override') {
    if (n.legislatureSupport >= 67) enactLaw(n, policy, now, emit);
    else {
      emit('law', `${n.legislature || 'The legislature'} did not reach a two-thirds majority to override the veto in ${n.name}.`);
      n.bill = null;
      n.nextBillAt = now + 4 * REAL_GAME_DAY;
    }
    return;
  }
  if (n.bill.stage === 'review') {
    enactLaw(n, policy, now, emit);
    return;
  }
  const support = n.legislatureSupport + (policy.popular ? 8 : -7) + (n.party === n.chamberParty ? 5 : 0);
  if (draw(n, world, 'bill') >= clamp(support, 10, 95)) {
    n.bill = null;
    n.nextBillAt = now + 3 * REAL_GAME_DAY;
    emit('law', `${n.legislature} in ${n.name} defeated the ${policy.name}.`);
  } else if (constitutionOf(n).executiveReview) {
    n.bill.stage = 'review';
    n.bill.remainingDays = crisisDays('review');
    emit('law', `${n.legislature} sent the ${policy.name} to the ${(n.leaderTitle || 'leader').toLowerCase()} of ${n.name} for signature or veto.`);
  } else enactLaw(n, policy, now, emit);
}

function queueProject(n, project, now) {
  n.treasury -= projectCost(n, project);
  if (!project.repeatable) n.builds = { ...n.builds, [project.id]: (n.builds?.[project.id] ?? 0) + 1 };
  const speed = (project.id === 'defense' && hasRole(n, 'defense') ? 0.75 : 1) * (1 - boost(n, 'build'));
  n.projects.push({ id: project.id, name: project.name, endsAt: now + project.days * speed * REAL_GAME_DAY });
}

const DOCTRINE_PROJECTS = {
  militarize: ['factory', 'defense', 'infrastructure'],
  conquer: ['factory', 'defense', 'infrastructure'],
  prosper: ['infrastructure', 'services', 'schools'],
  enlighten: ['schools', 'institutions', 'infrastructure'],
  fortify: ['defense', 'institutions', 'services'],
};

function aiProject(n, now, world = null) {
  if (now < n.nextAiProjectAt || n.projects.length) return;
  const seed = hash(`${n.id}:${Math.floor(now / (10 * REAL_GAME_DAY))}`);
  const doctrine = world?.watcher?.doctrines?.[n.id];
  const preferred = DOCTRINE_PROJECTS[doctrine]
    ?.map(id => catalogItem(RULES.projects, id))
    .find(item => item && !projectMaxed(n, item) && n.treasury >= projectCost(n, item) * 1.35);
  const project = preferred ?? (n.happiness < 53 ? RULES.projects[0] : RULES.projects[seed % RULES.projects.length]);
  const reserve = preferred ? 1.35 : 2;
  if (!projectMaxed(n, project) && n.treasury >= projectCost(n, project) * reserve) queueProject(n, project, now);
  n.nextAiProjectAt = now + ((preferred ? 10 : 17) + seed % (preferred ? 9 : 15)) * REAL_GAME_DAY;
}

// Forces a change of leader outside an election. Returns the new leader's name.
export function replaceLeader(n, world, now, { revolution = false, keepParty = false } = {}) {
  const next = opponent(n, revolution, keepParty);
  succeed(n, world, now, next);
  return next.name;
}

export const isRunnable = n => n.population !== 0;

// A country no player holds still has elections, laws, reforms and falls from power.
function governAlone(n, world, now, days, emit) {
  if (n.occupiedBy) {
    // Occupiers hold no elections.
    if (n.nextElectionAt && n.nextElectionAt <= now) n.nextElectionAt = now + 30 * REAL_GAME_DAY;
    return;
  }
  const { leader } = n;
  // In a timeline, only history or a god brings down the leaders it is about.
  if (n.backed ? (n.coupDays = 0, n.unrestDays = 0, n.impeachment = null, n.misconduct = false) : advanceCrisis(n, world, now, days, emit) || n.leader !== leader) return;
  resolveElection(n, world, now, emit);
  resolveMidterm(n, world, now, emit);
  if (n.pendingReform) {
    n.pendingReform.remainingDays = Math.max(0, n.pendingReform.remainingDays - days);
    if (!n.pendingReform.remainingDays) finishReform(n, world, now, emit);
  }
  // Ordinary lawmaking is quiet and slower than under a player: only the result is worth a word.
  const hadBill = Boolean(n.bill);
  const law = n.lastLaw;
  advanceBill(n, world, now, days, noNews);
  if (n.lastLaw !== law) emit('law', `${n.name} enacted the ${n.lastLaw.name}.`);
  if (hadBill && !n.bill) n.nextBillAt = now + (150 + hash(`${n.id}:${Math.round(now)}`) % 210) * REAL_GAME_DAY;
}

export function advanceDomestic(n, world, from, to, active, emit = noNews) {
  if (!(to > from)) return;
  passiveProgress(n, world, from, to);
  if (!active) return;
  const days = (to - from) / REAL_GAME_DAY;
  driftMood(n, world, days);
  aiProject(n, to, world);
  if (world.living && n.life) governAlone(n, world, to, days, emit);
}

