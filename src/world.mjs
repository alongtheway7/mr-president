import { viewEra } from './currents/eras.mjs';
import { viewTimeline } from './timelines/engine.mjs';
import mapCatalog from './map-catalog.generated.mjs';
import { profileFor } from './profiles.mjs';
import { advanceDomestic, crisisDays, initDomestic, occupiedManpowerBonus, religionPolicyLabel } from './domestic.mjs';
import { advanceDiplomacy, warFrontCapacity } from './diplomacy.mjs';
import { updateHistoricalDiplomacy } from './historical-diplomacy.mjs';
import { DEFAULT_SPEED, GAME_SPEEDS, domesticTime, gameElapsed, gameTimeAt, realDomesticDeadline } from './clock.mjs';
import { frontOrder, locateLegacyBattle, regionalBattlePlaces, sectorCountOf } from './battle-places.mjs';
import { viewWarOdds, viewWatcher } from './features/watcher.mjs';
import { activeCrisis } from './features/crises.mjs';
import { advanceFeatures, upgradeFeatures } from './features.mjs';
import { recordEvent } from './events.mjs';
import { conditionOf, fightingNations, viewVitals } from './pulse.mjs';
import { trackStory, viewStories } from './stories.mjs';
import { topFaith, useProfiles } from './currents/faith.mjs';
import { illIn } from './currents/health.mjs';
import { combatPower, initMilitaryPool, recordMilitaryLosses, replenishMilitary } from './battle-units.mjs';

useProfiles(profileFor);

export const DAY = 86_400_000;
export const PRESENCE = 7 * 24 * 60 * 60 * 1000;
const LIVING_STEP = 60 * 60 * 1000;
const US_PARTY_SEED_VERSION = 1;
const HISTORICAL_PROFILE_VERSION = 1;
const BELIEF_PROFILE_VERSION = 1;
const BALANCE_VERSION = 1;
const referenceFields = ['historicalName', 'historicalAuthority', 'startingName', 'startingAuthority', 'isoA3', 'centroid', 'verified', 'historicalNotes', 'historicalLeader', 'historicalEvidence'];
const publicFields = ['id', 'name', ...referenceFields, 'leader', 'leaderTitle', 'government', 'democratic', 'economy', 'religion', 'religionPolicy', 'party', 'population', 'military', 'techLevel', 'happiness', 'approval', 'beliefs', 'occupiedBy', 'puppetOf', 'territoryHoldings', 'legislature', 'court', 'knownTech', 'doctrine'];
const livePublicFields = publicFields.filter(key => !referenceFields.includes(key));

export class ActionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function gameNow(world, realNow) {
  return gameTimeAt(world, realNow);
}

export function historicalAtlasForYear(year) {
  return year >= 2020 ? mapCatalog.at(-1) : mapCatalog.findLast(entry => !entry.timeline && entry.year <= year);
}

export function makeWorld(year, now, maxYear = new Date(now).getUTCFullYear(), { timeline = false } = {}) {
  if (!Number.isInteger(year) || year < 1800 || year > maxYear) throw new ActionError(`Choose a whole starting year from 1800 through ${maxYear}.`);
  // The saved campaign keeps only the atlas description; battle places and geometry stay in the catalog.
  const { nations: regions, placesByNation, geometry, ...map } = (timeline && mapCatalog.find(entry => entry.timeline && entry.year === year)) || historicalAtlasForYear(year);
  const nations = Object.fromEntries(regions.map(region => {
    const profile = profileFor(region, year);
    return [region.id, {
      ...region, ...profile, ...initDomestic(profile, now), name: profile.startingName ?? region.historicalName,
      leader: 'AI administration',
    }];
  }));
  const world = {
    id: crypto.randomUUID(), startYear: year, startedAt: now, lastTick: now, continuousCombatAt: now,
    map, nations, wars: [], relations: {}, players: {}, activeUntil: 0,
    news: [], announcements: [], sequence: 0, usPartySeedVersion: US_PARTY_SEED_VERSION, historicalPartiesSeeded: true,
    historicalProfileVersion: HISTORICAL_PROFILE_VERSION, beliefProfileVersion: BELIEF_PROFILE_VERSION,
    balanceVersion: BALANCE_VERSION,
  };
  upgradeMilitaryPools(world);
  updateHistoricalDiplomacy(world, now);
  upgradeFeatures(world);
  emit(world, 'world', `The world enters ${year}. National offices are open to new leaders.`, now);
  return world;
}

export function upgradeInitialUsParty(world) {
  if (!world || world.usPartySeedVersion >= US_PARTY_SEED_VERSION) return false;
  const us = world.nations['united-states'] || world.nations['united-states-of-america'];
  const legacyParty = world.startYear < 1828 ? 'Democratic-Republican Party' : 'Democratic Party';
  if (us && us.leader === 'AI administration' && us.officeSince === world.startedAt && us.party === legacyParty) {
    const { party, parties, historicalNotes } = profileFor(us.historicalName, world.startYear);
    if (us.chamberParty === legacyParty) us.chamberParty = party;
    Object.assign(us, { party, parties, historicalNotes });
  }
  world.usPartySeedVersion = US_PARTY_SEED_VERSION;
  return true;
}

export function upgradeInitialHistoricalParties(world) {
  if (!world || world.historicalPartiesSeeded) return false;
  for (const nation of Object.values(world.nations)) {
    if (nation.officeSince !== world.startedAt || nation.leader !== 'AI administration') continue;
    const priorParty = nation.party;
    const { party, parties, partySource, historicalNotes } = profileFor(nation, world.startYear);
    nation.historicalNotes = historicalNotes;
    nation.partySource = partySource;
    if (!partySource) continue;
    if (nation.chamberParty === priorParty) nation.chamberParty = party;
    Object.assign(nation, { party, parties });
  }
  world.historicalPartiesSeeded = true;
  return true;
}

export function upgradeHistoricalProfiles(world) {
  if (!world || world.historicalProfileVersion >= HISTORICAL_PROFILE_VERSION) return false;
  for (const nation of Object.values(world.nations)) {
    const profile = profileFor(nation, world.startYear);
    const { historicalNotes, historicalEvidence, historicalLeader, startingName, startingAuthority, verified } = profile;
    Object.assign(nation, { historicalNotes, historicalEvidence, historicalLeader, startingName, startingAuthority, verified });
    if (nation.officeSince !== world.startedAt || nation.leader !== 'AI administration') continue;
    if (startingName && nation.name === nation.historicalName) nation.name = startingName;

    const { government, democratic, legislature, court, leaderTitle, termYears, population, religion, economy,
      party, parties, partySource } = profile;
    Object.assign(nation, { government, democratic, legislature, court, leaderTitle, termYears, population, religion, economy });
    nation.nextElectionAt = initDomestic(profile, world.startedAt).nextElectionAt;
    if (partySource || !nation.partySource) {
      if (nation.chamberParty === nation.party) nation.chamberParty = party;
      Object.assign(nation, { party, parties, partySource });
    }
  }
  world.historicalProfileVersion = HISTORICAL_PROFILE_VERSION;
  return true;
}

export function upgradeBeliefProfiles(world) {
  if (!world || world.beliefProfileVersion >= BELIEF_PROFILE_VERSION) return false;
  for (const nation of Object.values(world.nations)) {
    const previousReligion = nation.historicalEvidence?.religion?.communities?.join(', ');
    if (!Object.hasOwn(nation, 'religionPolicy')) {
      const legacy = nation.religion;
      const wasReformed = legacy === 'Secular government' || (previousReligion && legacy !== previousReligion);
      nation.religionPolicy = wasReformed && religionPolicyLabel(legacy) ? legacy : null;
    }
    const profile = profileFor(nation, world.startYear);
    const { religion, civicBeliefs } = profile.historicalEvidence;
    nation.religion = profile.religion;
    Object.assign(nation.historicalEvidence ??= {}, { religion, civicBeliefs });
    if (nation.historicalNotes) nation.historicalNotes = nation.historicalNotes.replace('Beliefs and military strength are simulation ratings.', 'Military strength is a game rating.');
  }
  world.beliefProfileVersion = BELIEF_PROFILE_VERSION;
  return true;
}

// Moves a running campaign to income-based prices and longer crisis windows without touching claims or progress.
export function upgradeBalance(world) {
  if (!world || world.balanceVersion >= BALANCE_VERSION) return false;
  for (const nation of Object.values(world.nations)) {
    nation.economyBasis ??= nation.income;
    nation.builds ??= nation.factories ? { factory: nation.factories } : {};
    // Earlier laws changed income by a few dollars once. Record the latest so its lasting mood effect applies.
    nation.statutes ??= nation.lastLaw && !nation.lastLaw.overturned ? { [nation.lastLaw.id]: 0 } : {};
    nation.defenseLevel ??= 0;
    const extend = (pending, key) => {
      if (pending) pending.remainingDays = Math.max(pending.remainingDays, crisisDays(key));
    };
    extend(nation.bill, nation.bill?.stage);
    extend(nation.impeachment, ['senate', 'trial'].includes(nation.impeachment?.stage) ? 'trial' : 'inquiry');
    extend(nation.confidenceMotion, 'confidenceMotion');
  }
  world.balanceVersion = BALANCE_VERSION;
  return true;
}

export function upgradeMilitaryPools(world) {
  if (!world) return false;
  const year = new Date(gameTimeAt(world, world.lastTick)).getUTCFullYear();
  const added = Object.values(world.nations).filter(nation => !nation.militaryPool);
  for (const nation of added) {
    nation.militaryPool = initMilitaryPool(nation, world.startYear, year);
    for (const war of world.wars) {
      if (war.status === 'ended') continue;
      const losses = war.unitLosses?.[nation.id] ?? { troops: war.casualties?.[nation.id] ?? 0 };
      recordMilitaryLosses(nation, losses);
    }
  }
  return added.length > 0;
}

// In the living world every item is also an event with a level; murmurs stay out of the news.
export function emit(world, kind, message, now, details = {}) {
  let extra = {};
  let event;
  if (world.living) {
    now = details.at ?? now;
    event = recordEvent(world, kind, message, now, details);
    trackStory(world, event);
    if (event.level === 'murmur') return event;
    extra = { level: event.level, type: event.type, event: event.id, nations: event.nations, ...(event.why ? { why: event.why } : {}) };
  }
  world.news.unshift({ id: ++world.sequence, kind, message, at: now, gameAt: gameNow(world, now), ...extra });
  if (world.news.length > 160) world.news.length = 160;
  return event;
}

export function upgradeContinuousCombat(world, rolloutAt) {
  if (!world || Number.isFinite(world.continuousCombatAt)) return false;
  world.continuousCombatAt = Math.max(world.lastTick, rolloutAt);
  advanceWorld(world, world.continuousCombatAt);
  return true;
}

export function advanceWorld(world, now) {
  const from = world.lastTick;
  if (now <= from) return;
  if (world.living) {
    // The living world never waits for a visitor.
    world.activeUntil = Math.max(world.activeUntil ?? 0, now + PRESENCE);
    // A long gap is played out in steps, so that wars, elections and events can affect one another.
    if (now - from > LIVING_STEP) {
      const step = Math.max(LIVING_STEP, (now - from) / 400);
      for (let at = from + step; at < now; at += step) advanceWorld(world, Math.round(at));
      advanceWorld(world, now);
      return;
    }
  }
  const send = (kind, message, details) => emit(world, kind, message, now, details);
  const nations = Object.values(world.nations);
  // Without the living world, governments rest once nobody has looked in for a week.
  const edges = [world.activeUntil, world.continuousCombatAt].filter(at => at >= from && at < now);
  for (const end of [...new Set([...edges, now])].sort((a, b) => a - b)) {
    const start = world.lastTick;
    if (end > start) {
      const active = end <= world.activeUntil;
      const domesticStart = domesticTime(world, start);
      const domesticEnd = domesticTime(world, end);
      const year = new Date(gameTimeAt(world, start)).getUTCFullYear();
      const days = (domesticEnd - domesticStart) * DEFAULT_SPEED / DAY;
      for (const n of nations) {
        if (active) {
          replenishMilitary(n, year, days, 1 + occupiedManpowerBonus(n, world));
        }
      }
      updateHistoricalDiplomacy(world, end);
      advanceDiplomacy(world, start, end, send);
      for (const n of nations) advanceDomestic(n, world, domesticStart, domesticEnd, active, send);
      advanceFeatures(world, { from: start, to: end, domesticFrom: domesticStart, domesticTo: domesticEnd, days, emit: send });
      world.lastTick = end;
    }
  }
}

function cleanText(value, label, max) {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  if (!clean || clean.length > max || /[\p{Cc}\p{Cf}]/u.test(clean)) throw new ActionError(`${label} must be 1–${max} characters.`);
  return clean;
}

// What an administrator can do to the visitors' world.
export function mutate(world, user, action, now) {
  if (!world) throw new ActionError('The administrator has not opened the world yet.', 409);
  if (action.worldId !== world.id) throw new ActionError('The world changed. Refresh before trying again.', 409);
  if (!user.admin) throw new ActionError('Administrator access required.', 403);
  if (action.type === 'setSpeed') {
    if (!GAME_SPEEDS.includes(action.speed)) throw new ActionError(`Choose one of the available speeds: ${GAME_SPEEDS.map(speed => `${speed}×`).join(', ')}.`);
    if ((world.speed ?? DEFAULT_SPEED) === action.speed) return;
    advanceWorld(world, now);
    const elapsed = gameElapsed(world, now);
    world.speed = action.speed;
    (world.clockChanges ??= []).push({ at: now, elapsed, speed: action.speed });
    emit(world, 'world', `The world clock now runs at ${action.speed}× real time.`, now);
  } else if (action.type === 'announce') {
    const message = cleanText(action.message, 'Announcement', 700);
    world.announcements.unshift({ id: ++world.sequence, message, at: now });
    if (world.announcements.length > 50) world.announcements.length = 50;
    emit(world, 'announcement', message, now);
  } else throw new ActionError('That is not something an administrator does.');
}

// What anyone can see of a war. The strength of the armies stays with their generals.
function viewWar(world, war) {
  const { power, ratings, forces, casualties, dailyCost, spent, unitLosses, reportedUnitLosses, reportedCasualties, engagement, engagements, battles,
    allyCalls, pendingArrivals, homeDefenseReviewed, joinedAt, initialSectorControl, finalSectorControl, supportAtEntry, fates, theater, weekly, ...visible } = war;
  const battleView = ({ losses, committedTroops, reinforcements, startFront, startDay, ...battle }) => ({ ...battle, ...locateLegacyBattle(world, war, battle) });
  const advantage = !power ? null : Math.abs(power.attackers - power.defenders) < .5 ? 'even' : power.attackers > power.defenders ? 'attackers' : 'defenders';
  const balance = power ? (power.attackers - power.defenders) / (power.attackers + power.defenders || 1) : 0;
  const over = war.status === 'ended';
  return {
    ...visible, advantage, frontMovement: Math.abs(balance) < .04 ? 'holding' : balance > 0 ? 'attackers' : 'defenders',
    ...(world.watcher && !over ? { odds: viewWarOdds(world, war) } : {}),
    sectorCounts: { [war.attacker]: sectorCountOf(world, war.attacker), [war.defender]: sectorCountOf(world, war.defender) },
    frontCapacity: warFrontCapacity(world, war),
    // For each of the two leaders' countries, the order in which the other side takes its sectors.
    sectorOrder: over ? undefined : { [war.defender]: frontOrder(world, war.defender, war.attacker), [war.attacker]: frontOrder(world, war.attacker, war.defender) },
    theater: theater ? {
      phase: theater.phase, domains: Object.fromEntries(Object.entries(theater.domains ?? {}).map(([key, { ratio, ...domain }]) => [key, domain])),
      momentum: Math.round((theater.momentum ?? 0) * 100) / 100, speed: Math.round((theater.speed ?? 0) * 10000) / 10000, summary: theater.summary,
    } : null,
    engagement: engagement ? battleView(engagement) : null,
    engagements: (engagements ?? (engagement ? [engagement] : [])).map(battleView),
    battles: (battles ?? []).map(battleView),
    battlePlaces: over ? [] : regionalBattlePlaces(world, [...new Set([war.attacker, war.defender, ...(world.nations[war.defender]?.neighbors ?? []), ...(world.nations[war.attacker]?.neighbors ?? [])])]),
    unitMarkers: Object.fromEntries(Object.entries(forces ?? {}).map(([id, force]) => [id, {
      types: Object.keys(force.remaining).filter(type => force.remaining[type] >= 1),
      sailing: force.remaining.ships >= 1 && war.battleDays < force.shipsArrive,
      seaProgress: Math.max(0, Math.min(1, 1 - (force.shipsArrive - war.battleDays) / 2)),
    }])),
    reports: (war.reports ?? []).map(({ losses, unitLosses: _lost, committedTroops, reinforcements, ...entry }) => entry),
  };
}

export function referenceVersion(world) {
  if (!world) return null;
  return `${world.id}:${world.landKey ?? 0}:${world.historicalProfileVersion ?? 0}:${world.beliefProfileVersion ?? 0}:${world.usPartySeedVersion ?? 0}`;
}

export function viewReference(world) {
  if (!world) return { worldId: null, referenceVersion: null, nations: {} };
  return {
    worldId: world.id,
    referenceVersion: referenceVersion(world),
    nations: Object.fromEntries(Object.values(world.nations).map(n => [
      n.id, Object.fromEntries(referenceFields.map(key => [key, n[key]])),
    ])),
  };
}

const tenth = value => Math.round(value * 10) / 10;

export function viewWorld(world, options = {}) {
  if (!world) return { world: null };
  const compact = Boolean(options?.compact);
  const fields = compact ? livePublicFields : publicFields;
  const fighting = fightingNations(world);
  const domesticNow = domesticTime(world, world.lastTick);
  return {
    referenceVersion: referenceVersion(world),
    compact: Boolean(compact),
    world: {
      id: world.id, map: world.map, startYear: world.startYear, startedAt: world.startedAt,
      speed: world.speed ?? DEFAULT_SPEED, clockChanges: world.clockChanges, historicalDiplomacyYear: world.historicalDiplomacyYear,
      nations: Object.values(world.nations).map(n => {
        const shown = Object.fromEntries(fields.map(key => [key, n[key]]));
        // Slowly drifting figures are shown to one decimal, so live updates only carry visible changes.
        for (const key of ['happiness', 'approval']) if (Number.isFinite(shown[key])) shown[key] = tenth(shown[key]);
        // A rounded public estimate that leaves out cabinet bonuses and does not expose force pools.
        shown.combatStrength = Math.round(combatPower({ ...n, cabinet: [] }) / 5) * 5;
        const condition = conditionOf(n, fighting, domesticNow);
        if (condition) shown.condition = condition;
        if (n.gone) shown.gone = n.gone;
        if (n.life) shown.life = { traits: n.life.traits, prosperity: Math.round(n.life.prosperity / 5) * 5, stability: Math.round(n.life.stability / 5) * 5 };
        if (n.life?.faith) {
          const [top, share] = topFaith(n.life.faith.shares);
          shown.faith = { top, share: Math.round(share), rising: n.life.faith.wave?.faith };
        }
        if (n.life?.pride) shown.pride = Math.round(n.life.pride.level / 2) * 2;
        const ill = illIn(n);
        if (ill > .002) shown.ill = Math.max(1, Math.round(ill * 100));
        return shown;
      }),
      wars: world.wars.map(war => viewWar(world, war)),
      relations: world.relations,
      news: world.news.slice(0, 100),
      ...(world.living ? {
        watcher: viewWatcher(world), timeline: viewTimeline(world, at => realDomesticDeadline(world, at)), era: world.timeline?.running ? null : viewEra(world), ages: world.ages ?? [], lands: world.lands ?? null, landKey: world.landKey ?? null, newFaith: world.newFaith?.name ?? null, gayest: world.gayest?.nation ?? null, vitals: viewVitals(world), stories: viewStories(world, activeCrisis(world)),
        ticker: (world.events ?? []).slice(0, 16).map(({ id, type, kind, level, message, nations, at, why }) => ({ id, type, kind, level, message, nations, at, ...(level === 'epoch' && why ? { why } : {}) })),
      } : {}),
      announcements: world.announcements,
    },
  };
}
