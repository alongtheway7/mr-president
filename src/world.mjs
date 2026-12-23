import { viewEra } from './currents/eras.mjs';
import { viewTimeline } from './timelines/engine.mjs';
import mapCatalog from './map-catalog.generated.mjs';
import { profileFor } from './profiles.mjs';
import { initDomestic, advanceDomestic, civicModifiers, constitutionOf, crisisDays, domesticAction, incomeBreakdown, moodBaseline, occupiedManpowerBonus, religionPolicyLabel, takeOffice } from './domestic.mjs';
import { DIPLOMACY_ACTIONS, advanceDiplomacy, allianceCloseness, coalitionAidView, declarationBlocker, diplomacyAction,
  viewCables, viewPublicOutreach, viewStatecraft, warFrontCapacity } from './diplomacy.mjs';
import { updateHistoricalDiplomacy } from './historical-diplomacy.mjs';
import { DEFAULT_SPEED, GAME_SPEEDS, domesticTime, gameElapsed, gameTimeAt, realDomesticDeadline } from './clock.mjs';
import { canReadWarIntel, counterIntelligence, finishIntelMission, hasIntelAdvisor, hasWarRecon, intelDisruption, intelEstimateMargin, intelligenceLevel, publishWeeklyIntelligence,
  seedNationalIntelligence, setIntelAgencyFocus, startIntelMission } from './intelligence.mjs';
import { archiveWarIntelligence, intelligenceAction, viewIntelligence } from './intel-reports.mjs';
import { recordWarPresence, viewWarSince } from './war-presence.mjs';
import { frontOrder, locateLegacyBattle, regionalBattlePlaces, sectorCountOf } from './battle-places.mjs';
import { viewWarAdvice } from './features/war-advisor.mjs';
import { viewWarOdds, viewWatcher } from './features/watcher.mjs';
import { advanceFeatures, featureAction, featureClaim, featurePresence, featureRelease, featureViews, isFeatureAction, upgradeFeatures } from './features.mjs';
import { recordEvent } from './events.mjs';
import { conditionOf, fightingNations, viewVitals } from './pulse.mjs';
import { trackStory, viewStories } from './stories.mjs';
import { topFaith, useProfiles } from './currents/faith.mjs';
import { illIn } from './currents/health.mjs';
import { combatPower, initMilitaryPool, militaryAvailability, recordMilitaryLosses, replenishMilitary } from './battle-units.mjs';

useProfiles(profileFor);

export const DAY = 86_400_000;
export const PRESENCE = 7 * 24 * 60 * 60 * 1000;
const OFFLINE_LIMIT = 7 * DAY;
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
      leader: 'AI administration', owner: null, lastSeen: 0,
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
  seedNationalIntelligence(world);
  updateHistoricalDiplomacy(world, now);
  upgradeFeatures(world);
  emit(world, 'world', `The world enters ${year}. National offices are open to new leaders.`, now);
  return world;
}

export function upgradeInitialUsParty(world) {
  if (!world || world.usPartySeedVersion >= US_PARTY_SEED_VERSION) return false;
  const us = world.nations['united-states'] || world.nations['united-states-of-america'];
  const legacyParty = world.startYear < 1828 ? 'Democratic-Republican Party' : 'Democratic Party';
  if (us && !us.owner && us.leader === 'AI administration' && us.officeSince === world.startedAt && us.party === legacyParty) {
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
    if (nation.owner || nation.officeSince !== world.startedAt || nation.leader !== 'AI administration') continue;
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
    if (nation.owner || nation.officeSince !== world.startedAt || nation.leader !== 'AI administration') continue;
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

export function nationOf(world, userId) {
  return userId && Object.values(world.nations).find(n => n.owner === userId);
}

function relinquish(world, nation, now) {
  featureRelease(world, nation, now, (kind, message) => emit(world, kind, message, now));
  nation.owner = null;
  nation.lastSeen = 0;
  nation.leader = 'AI administration';
}

export function markPresent(world, user, now) {
  world.activeUntil = now + PRESENCE;
  const nation = nationOf(world, user.id);
  recordWarPresence(world, user, nation, now);
  featurePresence(world, user, nation ?? null, now);
  if (nation) nation.lastSeen = now;
}

export function upgradeContinuousCombat(world, rolloutAt) {
  if (!world || Number.isFinite(world.continuousCombatAt)) return false;
  world.continuousCombatAt = Math.max(world.lastTick, rolloutAt);
  advanceWorld(world, world.continuousCombatAt);
  return true;
}

// `queueMail` lets AI governments send a player the war warning. Without it they declare war on no player.
export function advanceWorld(world, now, queueMail) {
  const from = world.lastTick;
  if (now <= from) return;
  if (world.living) {
    // The living world never waits for a visitor.
    world.activeUntil = Math.max(world.activeUntil ?? 0, now + PRESENCE);
    // A long gap is played out in steps, so that wars, elections and events can affect one another.
    if (now - from > LIVING_STEP) {
      const step = Math.max(LIVING_STEP, (now - from) / 400);
      for (let at = from + step; at < now; at += step) advanceWorld(world, Math.round(at));
      advanceWorld(world, now, queueMail);
      return;
    }
  }
  const send = (kind, message, details) => emit(world, kind, message, now, details);
  const nations = Object.values(world.nations);
  // Separate any period after a claimant's lease expires from their tenure.
  const expiryTimes = [world.activeUntil, world.continuousCombatAt];
  for (const n of nations) {
    if (n.owner) expiryTimes.push(n.lastSeen + PRESENCE, Math.max(from, n.lastSeen + OFFLINE_LIMIT));
  }
  const edges = expiryTimes.filter(at => at >= from && at < now);
  for (const end of [...new Set([...edges, now])].sort((a, b) => a - b)) {
    const start = world.lastTick;
    if (end > start) {
      const active = n => n.owner ? end <= n.lastSeen + PRESENCE : end <= world.activeUntil;
      const domesticStart = domesticTime(world, start);
      const domesticEnd = domesticTime(world, end);
      const year = new Date(gameTimeAt(world, start)).getUTCFullYear();
      const days = (domesticEnd - domesticStart) * DEFAULT_SPEED / DAY;
      const elapsedStart = gameElapsed(world, start);
      for (const n of nations) {
        if (active(n)) {
          const speed = ((n.lendLeaseUntil ?? 0) > elapsedStart ? 1.5 : 1) * (1 + occupiedManpowerBonus(n, world));
          replenishMilitary(n, year, days, speed);
        }
      }
      updateHistoricalDiplomacy(world, end);
      const openWars = new Set(world.wars.filter(war => war.status !== 'ended').map(war => war.id));
      // Only the final step may declare on a player, so that the warning runs from the present.
      advanceDiplomacy(world, start, end, send, end === now ? queueMail : undefined);
      for (const n of nations) {
        advanceDomestic(n, world, domesticStart, domesticEnd, active(n), send);
        if (n.owner) finishIntelMission(n, world, domesticEnd);
      }
      publishWeeklyIntelligence(world, domesticEnd, end);
      archiveWarIntelligence(world, domesticEnd, end,
        new Set(world.wars.filter(war => war.status === 'ended' && openWars.has(war.id)).map(war => war.id)));
      advanceFeatures(world, { from: start, to: end, domesticFrom: domesticStart, domesticTo: domesticEnd, days, emit: send, active });
      world.lastTick = end;
    }
    for (const n of nations) {
      if (!n.owner || n.lastSeen + OFFLINE_LIMIT > end) continue;
      relinquish(world, n, end);
      send('government', `${n.name} returned to AI administration after seven days of player inactivity.`);
    }
  }
}

function cleanText(value, label, max) {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
  if (!clean || clean.length > max || /[\p{Cc}\p{Cf}]/u.test(clean)) throw new ActionError(`${label} must be 1–${max} characters.`);
  return clean;
}

function officeDecisions(world, nation, now) {
  if (!nation?.owner) return [];
  const read = new Set(world.players[nation.owner]?.officeRead ?? []);
  const warAlerts = world.wars.flatMap(war => {
    if (war.status === 'ended') return [];
    const opponents = war.attackers.includes(nation.id) ? war.defenders.slice(1)
      : war.defenders.includes(nation.id) ? war.attackers.slice(1) : [];
    return opponents.map(country => ({
      id: `coalition:${war.id}:${nation.id}:${country}`,
      kind: 'coalition', country, warId: war.id, at: war.joinedAt?.[country] ?? null,
    }));
  });
  const skirmishes = (world.skirmishNotices?.[nation.id] ?? []).flatMap(notice => {
    const other = world.nations[notice.attacker];
    if (!other || notice.owner !== nation.owner) return [];
    return [{
      id: `skirmish:${notice.id}`, kind: 'skirmish', country: other.id, at: notice.at,
      declarationBlock: declarationBlocker(world, nation, other, now),
    }];
  });
  return [...warAlerts, ...skirmishes]
    .filter(alert => !read.has(alert.id))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}

export function mutate(world, user, action, now, queueMail) {
  if (!world) throw new ActionError('The administrator has not opened the world yet.', 409);
  if (action.worldId !== world.id) throw new ActionError('The world changed. Refresh before trying again.', 409);
  const nation = nationOf(world, user.id);
  if (nation && now - nation.lastSeen > PRESENCE) recordWarPresence(world, user, nation, now);
  const send = (kind, message) => emit(world, kind, message, now);
  if (action.type === 'setSpeed') {
    if (!user.admin) throw new ActionError('Administrator access required.', 403);
    if (!GAME_SPEEDS.includes(action.speed)) throw new ActionError(`Choose one of the available speeds: ${GAME_SPEEDS.map(speed => `${speed}×`).join(', ')}.`);
    if ((world.speed ?? DEFAULT_SPEED) !== action.speed) {
      advanceWorld(world, now);
      const elapsed = gameElapsed(world, now);
      world.speed = action.speed;
      (world.clockChanges ??= []).push({ at: now, elapsed, speed: action.speed });
      send('world', `The world clock now runs at ${action.speed}× real time.`);
    }
  } else if (action.type === 'announce') {
    if (!user.admin) throw new ActionError('Administrator access required.', 403);
    const message = cleanText(action.message, 'Announcement', 700);
    world.announcements.unshift({ id: ++world.sequence, message, at: now });
    if (world.announcements.length > 50) world.announcements.length = 50;
    send('announcement', message);
  } else if (action.type === 'dismiss') {
    const id = Number(action.id);
    if (!world.announcements.some(entry => entry.id === id)) throw new ActionError('Announcement not found.', 404);
    const player = world.players[user.id] ||= {};
    player.read = [...new Set([...(player.read || []), id])].filter(read => world.announcements.some(entry => entry.id === read));
  } else if (action.type === 'dismissOfficeDecision') {
    if (!officeDecisions(world, nation, now).some(alert => alert.id === action.alertId)) throw new ActionError('Office decision not found.', 404);
    const player = world.players[user.id] ||= {};
    player.officeRead = [...(player.officeRead ?? []), action.alertId].slice(-200);
  } else if (action.type === 'claim') {
    const next = Object.hasOwn(world.nations, action.country) && world.nations[action.country];
    if (!next) throw new ActionError('Select a country on the map.');
    if (next.owner) throw new ActionError('Another player already manages this country.', 409);
    if (nation && action.confirm !== true) throw new ActionError('Confirm that you want to leave your country first.', 409);
    if (world.wars.some(war => war.status !== 'ended' && (war.attacker === next.id || war.defender === next.id))) {
      throw new ActionError('This country has an active conflict or pending declaration.', 409);
    }
    const name = cleanText(action.leader, 'Leader name', 48);
    if (nation) relinquish(world, nation, now);
    next.owner = user.id;
    takeOffice(next, domesticTime(world, now), name, world);
    next.lastSeen = now;
    featureClaim(world, next, now, send);
    send('government', `${name} took office in ${next.name}${nation ? ` after leaving ${nation.name}` : ''}.`);
  } else if (action.type === 'release') {
    if (!nation || action.confirm !== true) throw new ActionError('Confirm that you want to leave your country.');
    relinquish(world, nation, now);
    send('government', `${nation.name} returned to AI administration.`);
  } else {
    if (!nation) throw new ActionError('Claim a country before taking this action.', 403);
    const virtualNow = domesticTime(world, now);
    if (isFeatureAction(action.type)) featureAction(world, nation, action, now, { user, emit: send, queueMail });
    else if (action.type === 'intelMission') startIntelMission(nation, world, action, virtualNow);
    else if (action.type === 'setIntelAgencyFocus') setIntelAgencyFocus(nation, action.focus, virtualNow);
    else if (action.type === 'counterIntel') {
      counterIntelligence(nation, world, action, virtualNow);
    } else if (['intelSharing', 'shareIntelReport', 'readIntelReport'].includes(action.type)) {
      intelligenceAction(world, nation, action, now);
    } else if (DIPLOMACY_ACTIONS.has(action.type)) {
      const openWars = action.type === 'offerPeace' || action.type === 'acceptPeace'
        ? world.wars.filter(war => war.status !== 'ended') : [];
      diplomacyAction(world, nation, action, now, send, queueMail);
      const ended = new Set(openWars.filter(war => war.status === 'ended').map(war => war.id));
      if (ended.size) archiveWarIntelligence(world, virtualNow, now, ended);
    }
    else domesticAction(nation, world, action, domesticTime(world, now), send);
  }
  markPresent(world, user, now);
  const player = world.players[user.id] ||= {};
  player.email = user.email;
}

function viewWar(world, war, nation) {
  const { power, ratings, forces, casualties, dailyCost, spent, unitLosses, reportedUnitLosses,
    reportedCasualties, recon, weekly, supportActions, supportResults, supportPrecise, engagement, engagements, battles, allyCalls, pendingArrivals,
    homeDefenseReviewed, joinedAt, intelDisruptions, initialSectorControl, finalSectorControl, supportAtEntry, coalitionJoined, fates,
    stances, theater, advice, ...visible } = war;
  const own = nation?.id;
  const virtualNow = domesticTime(world, world.lastTick);
  const detail = id => id === own || hasWarRecon(war, nation, id, virtualNow);
  const readable = (id, category) => canReadWarIntel(war, nation, id, category, virtualNow);
  const filter = (value, category) => Object.fromEntries(Object.entries(value ?? {}).filter(([id]) =>
    category ? readable(id, category) : detail(id)));
  const battleView = ({ losses, committedTroops, reinforcements, startFront, startDay, ...battle }) => ({
    ...battle, ...locateLegacyBattle(world, war, battle), losses: filter(losses, 'losses'),
    ...(committedTroops ? { committedTroops: filter(committedTroops, 'troops') } : {}),
    ...(reinforcements ? { reinforcements: filter(reinforcements, 'reinforcements') } : {}),
  });
  const report = weekly?.[own];
  const advantage = !power ? null : Math.abs(power.attackers - power.defenders) < .5 ? 'even' : power.attackers > power.defenders ? 'attackers' : 'defenders';
  const balance = power ? (power.attackers - power.defenders) / (power.attackers + power.defenders || 1) : 0;
  const frontMovement = Math.abs(balance) < .04 ? 'holding' : balance > 0 ? 'attackers' : 'defenders';
  const visibleTheater = theater ? {
    phase: theater.phase,
    domains: Object.fromEntries(Object.entries(theater.domains ?? {}).map(([key, domain]) => {
      const { ratio, ...clean } = domain;
      return [key, clean];
    })),
    momentum: Math.round((theater.momentum ?? 0) * 100) / 100,
    speed: Math.round((theater.speed ?? 0) * 10000) / 10000,
    stances: theater.stances,
    summary: theater.summary,
  } : null;
  const inWar = Boolean(own && (war.attackers.includes(own) || war.defenders.includes(own)));
  const ownIntelLevel = nation ? intelligenceLevel(nation) : 0;
  const fieldMargin = nation && ownIntelLevel >= 5 ? intelEstimateMargin(nation) : null;
  const stableEstimate = (seed, actual, margin) => {
    let h = 2166136261;
    for (const ch of seed) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    const unit = ((h >>> 0) / 0xffffffff) * 2 - 1;
    const raw = Math.max(1, actual * (1 + unit * margin));
    const step = raw >= 10_000 ? 500 : raw >= 1_000 ? 100 : raw >= 100 ? 10 : 1;
    return Math.max(1, Math.round(raw / step) * step);
  };
  return {
    ...visible, ...coalitionAidView(world, war, own), advantage, frontMovement,
    advice: viewWarAdvice(world, war, nation),
    warSince: viewWarSince(world, war, nation),
    ...(world.watcher && war.status !== 'ended' ? { odds: viewWarOdds(world, war) } : {}),
    sectorCounts: {
      [war.attacker]: sectorCountOf(world, war.attacker),
      [war.defender]: sectorCountOf(world, war.defender),
    },
    frontCapacity: warFrontCapacity(world, war),
    // For each of the two leaders' countries, the order in which the other side takes its sectors.
    sectorOrder: war.status === 'ended' ? undefined : {
      [war.defender]: frontOrder(world, war.defender, war.attacker),
      [war.attacker]: frontOrder(world, war.attacker, war.defender),
    },
    theater: visibleTheater,
    ownStance: inWar ? (stances?.[own] ?? 'balanced') : null,
    ratings: Object.fromEntries(Object.entries(filter(ratings, 'readiness')).map(([id, rating]) =>
      [id, detail(id) ? rating : { power: rating.power, readiness: rating.readiness }])),
    casualties: filter(casualties, 'losses'), dailyCost: filter(dailyCost), spent: filter(spent),
    unitLosses: filter(unitLosses, 'losses'),
    engagement: engagement ? battleView(engagement) : null,
    engagements: (engagements ?? (engagement ? [engagement] : [])).map(battleView),
    battles: (battles ?? []).map(battleView),
    battlePlaces: war.status === 'ended' ? [] : regionalBattlePlaces(world, [...new Set([
      war.attacker, war.defender,
      ...(world.nations[war.defender]?.neighbors ?? []),
      ...(world.nations[war.attacker]?.neighbors ?? []),
    ])]),
    unitMarkers: Object.fromEntries(Object.entries(forces ?? {}).map(([id, force]) => {
      const keys = Object.keys(force.remaining).filter(type => readable(id, type === 'troops' ? 'troops' : 'equipment'));
      const counts = units => keys.length ? Object.fromEntries(keys.map(type => [type, Math.floor(units[type] ?? 0)])) : undefined;
      const canEstimate = inWar && fieldMargin !== null && id !== own && !intelDisruption(war, nation, id, virtualNow);
      const estDay = Math.floor(war.battleDays ?? 0);
      const estEntries = canEstimate ? Object.entries(force.remaining)
        .filter(([type, count]) => count >= 1 && !keys.includes(type))
        .map(([type, count]) => [type, stableEstimate(`${war.id}|${id}|${type}|${estDay}`, count, fieldMargin)]) : [];
      return [id, {
        types: Object.keys(force.remaining).filter(type => force.remaining[type] >= 1),
        deployed: counts(force.remaining), committed: counts(force.initial ?? force.remaining),
        ...(estEntries.length ? { estimated: Object.fromEntries(estEntries), estimateMargin: Math.round(fieldMargin * 100) } : {}),
        sailing: force.remaining.ships >= 1 && war.battleDays < force.shipsArrive,
        seaProgress: Math.max(0, Math.min(1, 1 - (force.shipsArrive - war.battleDays) / 2)),
      }];
    })),
    reports: (war.reports ?? []).map(({ losses, unitLosses: lossesByType, committedTroops, reinforcements, ...entry }) =>
      ({ ...entry, losses: filter(losses, 'losses'), unitLosses: filter(lossesByType, 'losses'),
        ...(committedTroops ? { committedTroops: filter(committedTroops, 'troops') } : {}),
        ...(reinforcements ? { reinforcements: filter(reinforcements, 'reinforcements') } : {}) })),
    intel: report?.estimates ? { at: report.at, estimates: report.estimates, margin: hasIntelAdvisor(nation) ? report.margin : undefined } : undefined,
    supportAction: supportActions?.[own] ? { ...supportActions[own], dueAt: realDomesticDeadline(world, world.startedAt + (supportActions[own].dueAt - Date.UTC(world.startYear, 0, 1)) / DEFAULT_SPEED) } : null,
    supportResult: supportResults?.[own],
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

export function viewWorld(world, user, options = {}) {
  if (!world) return { world: null, nationId: null };
  const { compact = false, includeOutreach = true } = options;
  const nation = nationOf(world, user?.id);
  const read = user ? world.players[user.id]?.read || [] : [];
  const fields = compact ? livePublicFields : publicFields;
  const fighting = fightingNations(world);
  const domesticNow = domesticTime(world, world.lastTick);
  const features = featureViews(world, nation, world.lastTick);
  return {
    nationId: nation?.id || null,
    referenceVersion: referenceVersion(world),
    compact: Boolean(compact),
    officeDecisions: officeDecisions(world, nation, world.lastTick),
    intelligence: viewIntelligence(world, nation, domesticTime(world, world.lastTick)),
    cables: viewCables(world, nation),
    features,
    statecraft: viewStatecraft(world, nation, world.lastTick),
    ...(includeOutreach ? { publicOutreach: nation ? viewPublicOutreach(world, nation, world.lastTick) : null } : {}),
    world: {
      id: world.id, map: world.map, startYear: world.startYear, startedAt: world.startedAt,
      speed: world.speed ?? DEFAULT_SPEED, clockChanges: world.clockChanges, historicalDiplomacyYear: world.historicalDiplomacyYear,
      nations: Object.values(world.nations).map(n => {
        const publicNation = n === nation ? { ...n } : Object.fromEntries(fields.map(key => [key, n[key]]));
        if (compact && n === nation) {
          for (const key of referenceFields) delete publicNation[key];
        }
        delete publicNation.lastSeen;
        if (n === nation) {
          const real = time => realDomesticDeadline(world, time);
          for (const key of ['nextElectionAt', 'nextLegislativeAt', 'nextBillAt']) publicNation[key] = real(n[key]);
          publicNation.projects = n.projects.map(project => ({ ...project, endsAt: real(project.endsAt) }));
          if (n.research) publicNation.research = { ...n.research, endsAt: real(n.research.endsAt) };
          if (n.pendingReform) publicNation.pendingReform = { ...n.pendingReform, endsAt: real(n.pendingReform.endsAt) };
          if (n.intelMission) publicNation.intelMission = { ...n.intelMission, endsAt: real(n.intelMission.endsAt) };
          if (n.intelAgencyFocusReadyAt) publicNation.intelAgencyFocusReadyAt = real(n.intelAgencyFocusReadyAt);
          const breakdown = incomeBreakdown(n, world);
          publicNation.effectiveIncome = breakdown.effective;
          publicNation.incomeBreakdown = breakdown;
          publicNation.moodBaseline = moodBaseline(n, world);
          for (const key of ['bill', 'impeachment', 'confidenceMotion']) {
            if (n[key]) publicNation[key] = { ...n[key], endsAt: real(domesticTime(world, world.lastTick) + n[key].remainingDays * DAY / DEFAULT_SPEED) };
          }
          publicNation.civicModifiers = civicModifiers(n);
          publicNation.constitution = constitutionOf(n);
        }
        // A rounded public estimate that leaves out cabinet bonuses and does not expose force pools.
        const combatStrength = Math.round(combatPower({ ...n, cabinet: [] }) / 5) * 5;
        const militaryStrength = n.military * militaryAvailability(n);
        // Other countries' slowly drifting figures are shown to one decimal, so live updates only carry visible changes.
        if (n !== nation) {
          for (const key of ['happiness', 'approval']) {
            if (Number.isFinite(publicNation[key])) publicNation[key] = tenth(publicNation[key]);
          }
        }
        // Traits and condition are public; the exact figures behind them are rounded.
        delete publicNation.marks;
        const condition = conditionOf(n, fighting, domesticNow);
        if (condition) publicNation.condition = condition;
        if (n.gone) publicNation.gone = n.gone;
        if (n.life?.faith) {
          const [top, share] = topFaith(n.life.faith.shares);
          publicNation.faith = { top, share: Math.round(share), rising: n.life.faith.wave?.faith };
        }
        if (n.life?.pride) publicNation.pride = Math.round(n.life.pride.level / 2) * 2;
        const ill = illIn(n);
        if (ill > .002) publicNation.ill = Math.max(1, Math.round(ill * 100));
        if (n.life) publicNation.life = { traits: n.life.traits, prosperity: Math.round(n.life.prosperity / 5) * 5, stability: Math.round(n.life.stability / 5) * 5 };
        return { ...publicNation, combatStrength, militaryStrength: n === nation ? militaryStrength : tenth(militaryStrength), owner: Boolean(n.owner),
          startingOffice: !n.owner && n.officeSince === world.startedAt && n.leader === 'AI administration',
        };
      }),
      wars: world.wars.map(war => viewWar(world, war, nation)),
      relations: Object.fromEntries(Object.entries(world.relations).map(([key, pact]) => [
        key, pact.status === 'allied' && pact.countries.includes(nation?.id)
          ? { ...pact, closeness: allianceCloseness(world, pact, world.lastTick) } : pact,
      ])),
      news: world.news.slice(0, 100),
      ...(world.living ? {
        watcher: viewWatcher(world), timeline: viewTimeline(world, at => realDomesticDeadline(world, at)), era: world.timeline?.running ? null : viewEra(world), ages: world.ages ?? [], lands: world.lands ?? null, landKey: world.landKey ?? null, newFaith: world.newFaith?.name ?? null, gayest: world.gayest?.nation ?? null, vitals: viewVitals(world), stories: viewStories(world, features.crises?.active),
        ticker: (world.events ?? []).slice(0, 16).map(({ id, type, kind, level, message, nations, at, why }) => ({ id, type, kind, level, message, nations, at, ...(level === 'epoch' && why ? { why } : {}) })),
      } : {}),
      outreach: nation && Object.fromEntries(Object.entries(world.outreach ?? {}).filter(([key]) => key.startsWith(`${nation.id}|`))),
      announcements: user ? world.announcements.filter(item => !read.includes(item.id)) : [],
    },
  };
}
