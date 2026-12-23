// The living world: AI countries have leaders with traits, their fortunes rise and fall, and a director picks events
// that the state of the world has made likely. See ../living-events.mjs for the events themselves.
//
// world.living = { version, day, storyAt, headlineAt, recent, diplomacyDay }   absent in worlds under the earlier rules
// nation.life = { traits, since, prosperity, stability, base, occupiedAt, eventAt }
// Everything here follows game time and uses seeded choices, so the same world run with the same ticks repeats exactly.
import { setBoost } from '../boosts.mjs';
import { regionalBattlePlaces } from '../battle-places.mjs';
import { domesticTime, gameTimeAt, realDomesticDeadline } from '../clock.mjs';
import { adoptGovernment, economyTier, isRunnable, replaceLeader } from '../domestic.mjs';
import { maxBattleFronts } from '../diplomacy.mjs';
import { clearMark, GAME_DAY, levelRank, markOf, setMark, recordEvent } from '../events.mjs';
import { neighboursOf } from '../geography.mjs';
import { bringPeople, callable, drawLine, fameIn, seatReal, tooOld } from '../people.mjs';
import { shiftNation } from '../fortunes.mjs';
import { hasTrait, inventLeader, inventTraits, regionOf, traitSum } from '../leaders.mjs';
import { DRY, inside, LIVING_EVENTS, QUAKES } from '../living-events.mjs';
import { chance, pick, seedOf, stream } from '../seeded.mjs';
import { bolsterMilitary, combatPower } from '../battle-units.mjs';
import { daysLeft, sampleTrend, sampleVitals, TREND_KEYS } from '../pulse.mjs';
import { closeStories, PROSPECTS } from '../stories.mjs';
import { LEANS } from '../watcher/powers.mjs';
import { faithName, seedFaith } from '../currents/faith.mjs';
import { seedPride } from '../currents/pride.mjs';
import { SYSTEMS } from '../currents/systems.mjs';
import { divideNation, divisible, free, uniteNations } from '../currents/nations.mjs';
import { divineDetails } from './watcher.mjs';

const VERSION = 1;
export const DIRECTOR = Object.freeze({
  slot: GAME_DAY / 8, // about one real minute at 192×
  murmur: 0.5, // chance per slot
  storyFrom: 8, // slots of quiet before another story may come
  storyBy: 20, // and after this many one always does
  story: 0.16,
  headlineDays: 18, // game days between headlines the director may add
  headline: 0.05,
  candidates: 30,
  recent: 14, // events remembered so that the same kind does not repeat
});
const REVIEW_DAYS = 10;
const ADOPTABLE = new Set(Object.keys(SYSTEMS));
const ENDED_WARS_KEPT = 12;
// In a timeline, what befalls the countries it is about is for history or a god to decide.
const UPSETS = new Set(['resignation', 'uprising', 'coup', 'assassination', 'leader-ill', 'leader-dies', 'power-struggle', 'heirs', 'counter-revolution', 'snap-election', 'pamphlet', 'separatists', 'secession', 'union-talks', 'union', 'liberation', 'border-clash', 'assassins-traced', 'plague-begins', 'general-strike', 'default', 'alliance-frays', 'summit', 'dynasty-wedding', 'exile-plot', 'river-dispute', 'land-returned']);
const PLACEHOLDER = 'AI administration';

const clamp = (value, low = 0, high = 100) => Math.max(low, Math.min(high, value));
const atWar = (world, nation) => world.wars.some(war => war.status !== 'ended' && (war.attackers.includes(nation.id) || war.defenders.includes(nation.id)));
const lives = nation => isRunnable(nation);
const pairKey = (a, b) => [a, b].sort().join('|');

function begin(world, nation, now) {
  const next = stream(`${world.id}:life:${nation.id}`);
  const base = Math.round(26 + next() * 50);
  nation.life = { traits: inventTraits(`${world.id}:${nation.id}`), since: now, base, prosperity: clamp(base + (next() - .5) * 24), stability: Math.round(40 + next() * 40) };
  seedFaith(world, nation);
  seedPride(world, nation);
  if (nation.termYears && nation.nextElectionAt) {
    // Spread the first elections over a full term instead of holding them all on one day.
    nation.nextElectionAt = now + Math.round(next() * nation.termYears * 365.2425 * GAME_DAY);
  }
}

function seat(world, nation, now) {
  if (nation.leader !== PLACEHOLDER || seatReal(world, nation, now)) return;
  nation.leader = inventLeader(nation, `${world.id}:${nation.id}:${Math.round(now)}`);
}

// Turns on the living world in a new or running campaign. Returns true if anything changed.
export function enableLivingWorld(world) {
  if (!world || world.living?.version >= VERSION) return false;
  const now = domesticTime(world, world.lastTick);
  world.living = { version: VERSION, day: Math.floor(now / GAME_DAY), storyAt: world.lastTick, headlineAt: world.lastTick, recent: [] };
  world.events ??= [];
  for (const nation of Object.values(world.nations)) {
    if (!isRunnable(nation)) continue;
    begin(world, nation, now);
    seat(world, nation, now);
  }
  world.people = 1;
  return true;
}

// Every ten game days each AI country takes stock: its fortunes move and its leader makes plans.
function review(world, nation, day, now) {
  const { life } = nation;
  const next = stream(`${world.id}:review:${nation.id}:${day}`);
  const fighting = atWar(world, nation);
  const doctrine = world.watcher?.doctrines?.[nation.id] ?? null;
  if (nation.occupiedBy) life.occupiedAt ??= now;
  else delete life.occupiedAt;
  if (doctrine === 'prosper' && life.base < 94) life.base = Math.round(Math.min(94, life.base + .45) * 10) / 10;
  if ((doctrine === 'militarize' || doctrine === 'conquer') && !nation.occupiedBy) {
    nation.military = Math.min(100, Math.round(((nation.military ?? 10) + .5) * 10) / 10);
    const year = new Date(gameTimeAt(world, world.lastTick)).getUTCFullYear() || world.startYear || 2026;
    bolsterMilitary(nation, year, .04, .015);
  }
  if (doctrine === 'enlighten' && !nation.occupiedBy) {
    nation.techLevel = Math.min(100, Math.round(((nation.techLevel ?? 20) + .5) * 10) / 10);
    const year = new Date(gameTimeAt(world, world.lastTick)).getUTCFullYear() || world.startYear || 2026;
    bolsterMilitary(nation, year, .02, 0);
  }
  if (doctrine === 'fortify' && !nation.occupiedBy && (nation.defenseLevel ?? 0) < 10 && day % 40 === 0) {
    nation.defenseLevel = Math.min(10, (nation.defenseLevel ?? 0) + 1);
  }
  const aim = clamp(life.base + (doctrine === 'prosper' ? 6 : 0) + (fighting ? -14 : 0) + (nation.occupiedBy ? -18 : 0) + (hasTrait(nation, 'corrupt') ? -8 : 0) + (hasTrait(nation, 'reformer') ? 7 : 0));
  life.prosperity = Math.round(clamp(life.prosperity + (aim - life.prosperity) * .045 + (next() - .5) * 7, 2, 98) * 10) / 10;
  const calm = 14 + (doctrine === 'fortify' ? 8 : 0) + nation.happiness * .75 + traitSum(nation, 'stability') + (nation.occupiedBy ? -20 : 0) + (fighting ? -5 : 0);
  life.stability = Math.round(clamp(life.stability + (calm - life.stability) * .14 + (next() - .5) * 6) * 10) / 10;
  const backing = clamp(nation.approval * 1.15 - 14 + (nation.party === nation.chamberParty ? 6 : -4));
  nation.legislatureSupport = clamp(nation.legislatureSupport + (backing - nation.legislatureSupport) * .3);
  if (nation.population > 0) nation.population = Math.round(nation.population * (1 + .0003 * (.4 + life.prosperity / 100) - (fighting ? .0002 : 0)));
  sampleTrend(world, nation, combatPower(nation));
  setBoost(nation, 'life', { income: Math.round((life.prosperity - 50) / 2.5) / 100 }, { until: null, label: 'Living conditions' });
  drawLine(world, nation);
  // Tired or unpopular leaders do not stand again.
  nation.candidate = Boolean(nation.nextElectionAt) && ((nation.approval > 30 && (nation.terms ?? 0) < 2) || Boolean(nation.sways?.some(sway => sway.for === 'incumbent')));
  if (nation.backed || nation.occupiedBy || nation.pendingReform || (life.reformAt ?? 0) > now) return;
  const leaning = life.lean?.until > now ? life.lean.to : null;
  const eager = leaning === 'reform' ? .06 : hasTrait(nation, 'reformer') ? .02 : hasTrait(nation, 'paranoid') && life.stability < 45 ? .02 : .003;
  if (next() >= eager) return;
  life.reformAt = now + 900 * GAME_DAY;
  if (next() < .35) plan(nation, 'economy', pick(['Market economy', 'Mixed economy', 'Planned economy'].filter(value => value !== nation.economy), next()), now);
  else if (hasTrait(nation, 'reformer') && !nation.democratic) plan(nation, 'government', pick(['Presidential republic', 'Parliamentary democracy', 'Constitutional monarchy'], next()), now);
  else if (hasTrait(nation, 'paranoid') && nation.democratic) plan(nation, 'government', 'One-party republic', now);
}

function plan(nation, category, value, now) {
  nation.pendingReform = { category, value, remainingDays: 6, endsAt: now + 6 * GAME_DAY };
}

function context(world, nation, now, t, next) {
  const c = {
    world, n: nation, now, t, next, year: new Date(gameTimeAt(world, now)).getUTCFullYear(), why: undefined, causes: [],
    get s() { return nation.life.stability; }, get p() { return nation.life.prosperity; }, get h() { return nation.happiness; },
    trait: id => hasTrait(nation, id),
    mark: (tag, other = nation) => markOf(other, tag, t),
    atWar: (other = nation) => atWar(world, other),
    relation: other => world.relations[pairKey(nation.id, other.id)],
    since: what => what === 'occupied' && nation.life.occupiedAt ? (t - nation.life.occupiedAt) / GAME_DAY : 0,
    quakes: () => inside(nation, QUAKES),
    dry: () => inside(nation, DRY),
    // Plots rarely succeed against a leader a god is shielding.
    get guard() { return nation.shield?.until > t ? .05 : 1; },
    // Left to itself, the map changes rarely.
    settled: () => !world.timeline?.running && t - (world.landAt ?? domesticTime(world, world.startedAt) - 360 * GAME_DAY) > 420 * GAME_DAY && Object.keys(world.lands ?? {}).length < 24,
    canDivide: () => c.settled() && free(world, nation) && divisible(world, nation),
    canUnite(other = neighboursOf(world, nation).find(item => c.relation(item)?.status === 'allied')) {
      return Boolean(other && other !== nation && c.settled() && free(world, nation) && free(world, other) && c.relation(other)?.status === 'allied' && (nation.population ?? 0) + (other.population ?? 0) < 2.5e8);
    },
    divide() { world.landAt = t; return divideNation(world, nation, t); },
    unite(other) { world.landAt = t; return uniteNations(world, nation, other); },
    neighbour(test) {
      const found = neighboursOf(world, nation).filter(other => isRunnable(other) && test(other));
      return found.length ? found[seedOf(`${world.id}:${nation.id}:${Math.floor(t / GAME_DAY)}`) % found.length] : null;
    },
    because(tag, other = nation) {
      const mark = markOf(other, tag, t);
      if (!mark?.message) return;
      c.why ??= mark.message;
      if (mark.event) c.causes.push(mark.event);
    },
    shift: (changes, other = nation) => shiftNation(other, changes),
    tags: [],
    tag(tag, days, other = nation) { c.tags.push([tag, days, other]); },
    // Real people who are alive today are spared invented crimes, illness and death. Blame falls on their government.
    spared: nation.life.spared === true, who: nation.life.spared ? `The government of ${nation.name}` : nation.leader,
    famous: () => fameIn(world, nation, c.year, `${world.id}:${nation.id}:${Math.floor(t / (30 * GAME_DAY))}`),
    replace(options) { drawLine(world, nation); return replaceLeader(nation, world, t, options); },
    restore() { adoptGovernment(nation, ADOPTABLE.has(nation.life.former) ? nation.life.former : nation.democratic ? 'One-party republic' : 'Presidential republic', world, t); },
    regime(odds, preferred) {
      if (next() >= odds) return;
      const options = nation.democratic ? ['One-party republic'] : preferred && nation.government !== preferred && next() < .5 ? [preferred]
        : ['Presidential republic', 'Parliamentary democracy'];
      plan(nation, 'government', pick(options, next()), t);
    },
    relate(status) {
      const key = pairKey(nation.id, c.other.id);
      // The feuds a timeline turns on are not settled by chance.
      if (world.timeline?.running && world.timeline.feuds?.includes(key)) return;
      const current = world.relations[key];
      if (current?.historical && status !== 'rival') return;
      if (status) {
        if (current?.status === status) return;
        world.relations[key] = { countries: [nation.id, c.other.id].sort(), status, since: now, ...(status === 'rival' ? { rivalBy: [nation.id] } : {}) };
      } else delete world.relations[key];
      (world.relationOverrides ??= {})[key] = true;
    },
  };
  return c;
}

function place(world, nation, number) {
  const places = regionalBattlePlaces(world, [nation.id]).sort((a, b) => b.population - a.population).slice(0, 8);
  // Large cities come up most often.
  return places.length ? places[Math.min(places.length - 1, Math.floor(number ** 1.6 * places.length))] : null;
}

function choose(world, level, now, t, slot) {
  const next = stream(`${world.id}:${level}:${slot}`);
  const all = Object.values(world.nations).filter(nation => lives(nation) && nation.life);
  if (!all.length) return null;
  const picked = new Set();
  for (let index = 0; index < DIRECTOR.candidates; index += 1) picked.add(pick(all, next()));
  // Trouble already under way always gets a chance to develop.
  if (level !== 'murmur') for (const nation of all) if (nation.marks?.some(mark => mark.until > t)) picked.add(nation);
  const year = new Date(gameTimeAt(world, now)).getUTCFullYear();
  const recent = world.living.recent;
  const options = [];
  let total = 0;
  for (const nation of picked) {
    const c = context(world, nation, now, t, next);
    const rested = clamp((t - (nation.life.eventAt ?? 0)) / (20 * GAME_DAY), .1, 1);
    const crowded = recent.slice(0, 4).filter(entry => entry[1] === regionOf(nation)).length;
    for (const entry of LIVING_EVENTS) {
      // The rarest turns come in place of a headline.
      if ((entry.level === 'epoch' ? 'headline' : entry.level) !== level || (entry.years && (year < entry.years[0] || year > entry.years[1]))) continue;
      if (entry.from && !c.mark(entry.from)) continue;
      let weight = entry.weight(c);
      if (!(weight > 0)) continue;
      if (UPSETS.has(entry.id) && world.timeline?.cast.includes(nation.id) && !world.watcher?.touched[c.mark(entry.from)?.event]) weight *= .01;
      // A continuing story is worth more than a new one, and is not held back by having been in the news.
      weight *= entry.from ? 5 : rested;
      // What a player set in motion is likelier to go somewhere.
      if (entry.from && world.watcher?.touched[c.mark(entry.from).event]) weight *= 4;
      // A thought someone put there makes some choices likelier.
      if (leansTo(nation, entry.id, t)) weight = weight * 5 + 1;
      weight *= .3 ** recent.filter(item => item[0] === entry.id).length * .75 ** crowded;
      options.push([weight, entry, c]);
      total += weight;
    }
  }
  for (let attempt = 0; attempt < 12 && total > 0; attempt += 1) {
    let point = next() * total;
    const index = options.findIndex(([weight]) => (point -= weight) < 0);
    if (index < 0) return null;
    const [weight, entry, c] = options[index];
    c.other = entry.other ? entry.other(c) : null;
    if (!entry.other || c.other) return { entry, c };
    options.splice(index, 1);
    total -= weight;
  }
  return null;
}

const leansTo = (nation, event, t) => Boolean(nation.life.lean?.until > t && LEANS[nation.life.lean.to]?.events.includes(event));

function happen(world, { entry, c }, emit, details = {}) {
  const { n } = c;
  if (leansTo(n, entry.id, c.t)) {
    if (n.life.lean.event) c.causes.push(n.life.lean.event);
  }
  const spot = place(world, n, c.next());
  c.city = spot ? spot.name : n.name;
  c.place = spot && spot.name !== n.name ? spot.name : 'the capital';
  if (entry.from) c.because(entry.from);
  let message = entry.run(c);
  // A town alone does not say where in the world something happened.
  if (spot && !message.includes(n.name)) message = message.replace(spot.name, `${spot.name}, ${n.name}`);
  const event = emit(entry.kind, message, {
    type: entry.id, level: entry.level, nations: [n.id, ...(c.other ? [c.other.id] : [])], at: c.now, why: c.why, causes: c.causes,
    place: spot ? { name: spot.name, coordinates: spot.coordinates } : null, tags: (entry.marks ?? []).map(([tag]) => tag), ...details,
  });
  if (entry.from && !entry.keep) clearMark(n, entry.from);
  for (const [tag, days, other] of [...(entry.marks ?? []), ...c.tags]) setMark(other ?? n, tag, days, c.t, event);
  c.after?.(event);
  if (levelRank(entry.level) > 0) {
    n.life.eventAt = c.t;
    world.living.recent = [[entry.id, regionOf(n)], ...world.living.recent].slice(0, DIRECTOR.recent);
  }
  return event;
}

// Makes an event happen whether or not it was likely. For gods.
export function forceEvent(world, id, nation, now, emit, details) {
  const t = domesticTime(world, now);
  const c = context(world, nation, now, t, stream(`${world.id}:force:${id}:${nation.id}:${now}`));
  return happen(world, { entry: LIVING_EVENTS.find(item => item.id === id), c }, emit, details);
}

// Makes one named event happen in one country now. Returns false when it cannot happen there.
export function playEvent(world, id, nation, now, emit) {
  const entry = LIVING_EVENTS.find(item => item.id === id);
  const t = domesticTime(world, now);
  const c = context(world, nation, now, t, stream(`${world.id}:play:${id}:${nation.id}:${now}`));
  if (!entry || (entry.from && !c.mark(entry.from)) || !(entry.weight(c) > 0)) return false;
  c.other = entry.other ? entry.other(c) : null;
  if (entry.other && !c.other) return false;
  happen(world, { entry, c }, emit);
  return true;
}

// What the state of a country makes likely, most likely first. Shares are of everything that could happen there.
export function prospects(world, nation) {
  if (!nation.life || !lives(nation)) return [];
  const now = world.lastTick;
  const t = domesticTime(world, now);
  const c = context(world, nation, now, t, stream(`${world.id}:prospects:${nation.id}`));
  const options = LIVING_EVENTS.flatMap(entry => {
    if (entry.level === 'murmur' || (entry.years && (c.year < entry.years[0] || c.year > entry.years[1])) || (entry.from && !c.mark(entry.from))) return [];
    let weight = entry.weight(c);
    if (!(weight > 0) || (entry.other && !entry.other(c))) return [];
    if (entry.from) weight *= 5;
    return [[entry, weight]];
  });
  const total = options.reduce((sum, [, weight]) => sum + weight, 0);
  return options.sort((a, b) => b[1] - a[1]).filter(([entry]) => PROSPECTS[entry.id]).slice(0, 4)
    .map(([entry, weight]) => ({ id: entry.id, kind: entry.kind, label: PROSPECTS[entry.id], share: Math.round(weight / total * 100) }));
}

// What is spreading through one country.
function currentsOf(world, nation) {
  const { faith, pride, sick, movement } = nation.life ?? {};
  return {
    faiths: faith ? Object.entries(faith.shares).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, share]) => ({ id, name: faithName(world, id), share: Math.round(share) })) : [],
    rising: faith?.wave ? faithName(world, faith.wave.faith) : null, estimated: Boolean(faith?.estimated),
    pride: pride ? Math.round(pride.level) : null, awakening: Boolean(pride?.wave), gayest: world.gayest?.nation === nation.id,
    ill: Object.entries(sick ?? {}).flatMap(([id, entry]) => {
      const plague = world.plagues?.find(item => item.id === id);
      return plague && entry.now > .002 ? [{ name: plague.name, now: Math.max(1, Math.round(entry.now * 100)), shut: entry.shut === true }] : [];
    }),
    movement: movement ? { to: SYSTEMS[movement.to], stage: movement.stage } : null,
  };
}

// The details of one country that are only sent when someone looks at it.
export function countryDetails(world, nation) {
  const t = domesticTime(world, world.lastTick);
  const people = status => Object.values(world.relations).filter(entry => entry.status === status && entry.countries.includes(nation.id))
    .map(entry => entry.countries.find(id => id !== nation.id)).filter(id => world.nations[id]);
  const pool = nation.militaryPool?.available;
  const capabilities = nation.life ? {
    combat: Math.round(combatPower(nation)),
    military: Math.round(nation.military ?? 0),
    tech: Math.round(nation.techLevel ?? 0),
    defense: nation.defenseLevel ?? 0,
    factories: nation.factories ?? 0,
    economy: economyTier(nation.economy),
    fronts: maxBattleFronts(nation),
    units: pool ? {
      troops: Math.floor(pool.troops ?? 0),
      tanks: Math.floor(pool.tanks ?? 0),
      jets: Math.floor(pool.jets ?? 0),
      ships: Math.floor(pool.ships ?? 0),
    } : null,
  } : null;
  return {
    id: nation.id, trends: Object.fromEntries(TREND_KEYS.map((key, index) => [key, world.trends?.[nation.id]?.[index] ?? []])),
    marks: (nation.marks ?? []).filter(mark => mark.until > t).map(({ tag, until, event, message }) => ({ tag, days: daysLeft(until, t), event, message })),
    prospects: prospects(world, nation), friends: people('allied').slice(0, 12), foes: people('rival').slice(0, 12),
    divine: divineDetails(world, nation), currents: currentsOf(world, nation), capabilities,
    callable: nation.life ? callable(world, nation).map(({ name, known }) => ({ name, known })) : [], next: nation.line?.for === nation.leader ? (nation.line.called ?? nation.line.rival)?.name ?? null : null,
    since: nation.life?.since ? realDomesticDeadline(world, nation.life.since) : null, terms: nation.terms ?? 0,
  };
}

function direct(world, ctx) {
  const { living } = world;
  const first = Math.floor(ctx.domesticFrom / DIRECTOR.slot) + 1;
  const last = Math.floor(ctx.domesticTo / DIRECTOR.slot);
  // The rules before this one stamp their news with the end of the interval. Within it, only the director's own pace counts.
  let storyAt = Math.min(living.storyAt ?? 0, ctx.from);
  let headlineAt = Math.min(living.headlineAt ?? 0, ctx.from);
  for (let slot = first; slot <= last; slot += 1) {
    const t = slot * DIRECTOR.slot;
    const now = Math.min(ctx.to, Math.round(realDomesticDeadline(world, t)));
    const since = at => (now - at) * (world.speed ?? 12) / 12;
    const quiet = since(storyAt) / DIRECTOR.slot;
    const key = `${world.id}:slot:${slot}`;
    let level = null;
    if (since(headlineAt) > DIRECTOR.headlineDays * GAME_DAY && quiet >= 4 && chance(`${key}:headline`) < DIRECTOR.headline) level = 'headline';
    else if (quiet >= DIRECTOR.storyBy || (quiet >= DIRECTOR.storyFrom && chance(`${key}:story`) < DIRECTOR.story)) level = 'story';
    else if (chance(`${key}:murmur`) < DIRECTOR.murmur) level = 'murmur';
    const chosen = level && (choose(world, level, now, t, slot) ?? (level === 'headline' ? choose(world, 'story', now, t, slot) : null));
    if (!chosen) continue;
    happen(world, chosen, ctx.emit);
    if (levelRank(chosen.entry.level) >= 1) storyAt = now;
    if (levelRank(chosen.entry.level) >= 2) headlineAt = now;
  }
}

// Finished wars between AI countries live on in the chronicle; only the latest stay in the campaign itself.
function forgetWars(world) {
  let kept = 0;
  const old = new Set(world.wars.filter(war => war.status === 'ended').sort((a, b) => b.endedAt - a.endedAt)
    .filter(() => ++kept > ENDED_WARS_KEPT));
  if (old.size) world.wars = world.wars.filter(war => !old.has(war));
}

export default {
  id: 'living',
  // Worlds that began before real people were in the game get them now.
  upgrade(world) {
    if (!world?.living || world.people >= 1) return false;
    if (bringPeople(world)) recordEvent(world, 'era', 'Every newspaper prints new faces on the same morning, and everyone swears they were always there.', world.lastTick, { type: 'new-faces', level: 'story', nations: [], why: 'The world remembers who its people were.' });
    return true;
  },
  advance(world, ctx) {
    if (!world.living) return;
    const today = Math.floor(ctx.domesticTo / GAME_DAY);
    const nations = Object.values(world.nations).filter(lives);
    for (const nation of nations) {
      if (!nation.life) begin(world, nation, ctx.domesticTo);
      seat(world, nation, ctx.domesticTo);
      if (nation.marks?.some(mark => mark.until <= ctx.domesticTo)) nation.marks = nation.marks.filter(mark => mark.until > ctx.domesticTo);
    }
    for (let day = Math.max(world.living.day + 1, today - 400); day <= today; day += 1) {
      for (const nation of nations) if ((day + seedOf(nation.id)) % REVIEW_DAYS === 0) review(world, nation, day, day * GAME_DAY);
    }
    world.living.day = today;
    // Nobody governs for ever.
    for (const nation of nations) if (!nation.backed && !nation.occupiedBy && tooOld(world, nation)) forceEvent(world, 'leader-dies', nation, ctx.to, ctx.emit);
    sampleVitals(world, today, ctx.domesticTo);
    closeStories(world, ctx.domesticTo);
    direct(world, ctx);
    forgetWars(world);
  },
};

