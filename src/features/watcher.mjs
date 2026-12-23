// The player as a god: Influence that grows with the world, favourites, devotion, and rivals who want the same things.
//
// world.watcher = { god, rivals, temper, devotion, acts, touched, sequence, day, witnessed, offer, rose }   only in private worlds
// god = { id: 'you', name, sigil, points, domains, used, influence, favourites: [{ nation, since, base, best }], recent }
// Points, domains, name and sigil outlive the world: the Worker keeps them in a table of their own.
import { domesticTime, realDomesticDeadline } from '../clock.mjs';
import { isRunnable } from '../domestic.mjs';
import { GAME_DAY, levelRank } from '../events.mjs';
import { addPoints, cast, changeDevotion, closePushes, settle } from '../watcher/acts.mjs';
import { DOMAIN_MOST, DOMAINS, domainPoints, favouritesAt, influenceCap, influencePerDay, levelAt, rankAt, TEMPLE_KEEPS, TEMPLE_NEEDS, templeCost, templePays, templesAt, unspentPoints } from '../watcher/levels.mjs';
import { answerOffer, makeRivals, natureOf, rivalTurn, TEMPERS } from '../watcher/rivals.mjs';
import { abandon, beginRitual, offer, tendRitual } from '../watcher/rituals.mjs';
import { electionOdds, quote, warChance } from '../watcher/powers.mjs';
import { contested, swayOf } from '../watcher/pushes.mjs';
import { stakeOmen, tendOmens, viewOmens } from '../watcher/omens.mjs';
import { breakVow, takeVow, tendVow, viewVows } from '../watcher/vows.mjs';
import { advanceEra, beginEra, nameEra } from '../currents/eras.mjs';
import { refusePlea, viewPlea } from '../watcher/pleas.mjs';

export const SIGILS = ['eclipse', 'thorn', 'wave', 'flame', 'key', 'feather'];
export const FAVOURITE_CHANGE = 1460 * GAME_DAY; // about four game years
const RESPEC_EVERY = 1460 * GAME_DAY;
const WITNESS = { each: 4, most: 5 };
const RISE_PAY = .012; // Influence each game day for each point a favourite has risen
const PATRON_PAY = .08;
const BELIEVER_PAY = .1; // for each country wholly devoted to you, in proportion
const PATRON_FROM = 40;
const MILESTONE = 8;

export const standingOf = nation => nation?.life ? nation.life.prosperity * .35 + nation.life.stability * .25 + nation.happiness * .2 + nation.approval * .2 : 0;
export const riseOf = (world, favourite) => Math.round((standingOf(world.nations[favourite.nation]) - favourite.base) * 10) / 10;
export const patronOf = (world, id) => {
  const [first] = Object.entries(world.watcher?.devotion[id] ?? {}).sort((a, b) => b[1] - a[1]);
  return first?.[1] >= PATRON_FROM ? first[0] : null;
};

// Makes the player of this world a god. `record` is what they bring from before.
export function enterWorld(world, record = {}, { temper = 'gentle' } = {}) {
  const god = { id: 'you', name: record.name ?? 'The Watcher', sigil: SIGILS.includes(record.sigil) ? record.sigil : SIGILS[0], points: record.points ?? 0,
    domains: { ...record.domains }, used: [...(record.used ?? [])], influence: world.timeline ? 120 : 40, ...(record.finished?.includes(world.timeline?.id) ? { rate: .5 } : {}), favourites: [], recent: [], respecAt: 0 };
  world.watcher = { god, temper: Object.hasOwn(TEMPERS, temper) ? temper : 'gentle', rivals: [], devotion: {}, acts: [], touched: {}, sequence: 0,
    day: Math.floor(domesticTime(world, world.lastTick) / GAME_DAY), witnessed: world.eventSequence ?? 0, offer: null, rose: null };
  world.watcher.rivals = makeRivals(world, world.watcher.temper);
  // Rivals start near the player's own strength.
  for (const rival of world.watcher.rivals) rival.points = Math.round(god.points * .8);
  for (const rival of world.watcher.rivals) for (const favourite of rival.favourites) favourite.base = standingOf(world.nations[favourite.nation]);
  // The world's first age begins with its god.
  delete world.era;
  beginEra(world, domesticTime(world, world.lastTick), world.lastTick);
}

export const recordOf = (god, finished) => ({ name: god.name, sigil: god.sigil, points: god.points, domains: god.domains, used: god.used, ...(finished?.length ? { finished } : {}) });
// A god who has been elsewhere brings back what they learned there.
export function returnTo(world, record) {
  if (!world?.watcher || !record) return;
  const { god } = world.watcher;
  if ((record.points ?? 0) > god.points) Object.assign(god, { points: record.points, domains: { ...record.domains }, used: [...(record.used ?? [])] });
}

// Where a god's Influence comes from, each game day.
function sourcesOf(world, actor) {
  const { devotion } = world.watcher;
  const held = Object.keys(devotion).filter(id => world.nations[id]?.life);
  return {
    level: influencePerDay(levelAt(actor.points).level),
    favourites: actor.favourites.reduce((sum, favourite) => sum + Math.max(0, riseOf(world, favourite)) * RISE_PAY, 0),
    believers: held.reduce((sum, id) => sum + (devotion[id][actor.id] ?? 0) / 100 * BELIEVER_PAY + (patronOf(world, id) === actor.id ? PATRON_PAY : 0), 0),
    temples: (actor.temples ?? []).reduce((sum, temple) => sum + templePays(devotion[temple.nation]?.[actor.id] ?? 0), 0),
  };
}
const income = (world, actor) => Object.values(sourcesOf(world, actor)).reduce((sum, value) => sum + value, 0);

function grow(world, actor, days) {
  const cap = influenceCap(levelAt(actor.points).level);
  if (actor.influence < cap) actor.influence = Math.min(cap, actor.influence + income(world, actor) * days);
  for (const favourite of actor.favourites) {
    // Each lasting step up is worth something once.
    const step = Math.floor(riseOf(world, favourite) / MILESTONE);
    if (step > (favourite.best ?? 0)) {
      favourite.best = step;
      addPoints(world, actor, 15);
      changeDevotion(world, favourite.nation, actor.id, 4);
    }
  }
}

const requireGod = world => {
  if (!world.watcher) throw new Error('This is not your world.');
  return world.watcher.god;
};
const nationIn = (world, id) => {
  if (typeof id !== 'string' || !Object.hasOwn(world.nations, id)) throw new Error('Choose a country in this world.');
  const nation = world.nations[id];
  if (!nation.life || !isRunnable(nation)) throw new Error('Nobody lives there.');
  return nation;
};

// What a player may ask of their world. The Worker calls this for private worlds; there are no other actions.
export const WATCHER_ACTIONS = {
  cast(world, action, now, emit) {
    const { power, target, other, war, fate, option, boost, price } = action;
    cast(world, requireGod(world), { power, target, other, war, fate, option, boost: Number(boost) || 0, price: Number.isFinite(price) ? price : undefined }, now, emit);
  },
  favour(world, action, now) {
    const god = requireGod(world);
    const nation = nationIn(world, action.nation);
    const t = domesticTime(world, now);
    if (god.favourites.some(item => item.nation === nation.id)) throw new Error(`${nation.name} is already a favourite.`);
    if (god.favourites.length >= favouritesAt(levelAt(god.points).level)) {
      const old = god.favourites.find(item => item.nation === action.instead);
      if (!old) throw new Error('Choose which favourite to give up.');
      const wait = old.since + FAVOURITE_CHANGE - t;
      if (wait > 0) throw new Error(`You chose ${world.nations[old.nation].name} too recently. You can change in ${Math.ceil(wait / GAME_DAY / 365 * 10) / 10} years.`);
      god.favourites = god.favourites.filter(item => item !== old);
    }
    god.favourites.push({ nation: nation.id, since: t, base: standingOf(nation), best: 0 });
    changeDevotion(world, nation.id, 'you', 10);
  },
  domain(world, action) {
    const god = requireGod(world);
    if (!Object.hasOwn(DOMAINS, action.domain ?? '')) throw new Error('Choose a domain.');
    if (unspentPoints(god) < 1) throw new Error('You have no points to spend. Rise a level first.');
    if ((god.domains[action.domain] ?? 0) >= DOMAIN_MOST) throw new Error('You have mastered this domain.');
    god.domains[action.domain] = (god.domains[action.domain] ?? 0) + 1;
  },
  respec(world, action, now) {
    const god = requireGod(world);
    const t = domesticTime(world, now);
    if (!domainPoints(god.domains)) throw new Error('You have not spent any points.');
    if (god.respecAt > t) throw new Error(`You can do this again in ${Math.ceil((god.respecAt - t) / GAME_DAY / 365 * 10) / 10} years.`);
    god.domains = {};
    god.respecAt = t + RESPEC_EVERY;
  },
  ritual(world, action, now, emit) {
    requireGod(world);
    const { power, target, other, war, fate, option, boost, amount } = action;
    beginRitual(world, { power, target, other, war, fate, option, boost: Number(boost) || 0 }, amount, now, emit);
  },
  offer(world, action, now, emit) { requireGod(world); offer(world, action.amount, now, emit); },
  abandon(world) { requireGod(world); abandon(world); },
  temple(world, action, now, emit) {
    const god = requireGod(world);
    const nation = nationIn(world, action.nation);
    const temples = god.temples ??= [];
    const cost = templeCost(temples.length);
    if (temples.some(temple => temple.nation === nation.id)) throw new Error(`You have a temple in ${nation.name} already.`);
    if (temples.length >= templesAt(levelAt(god.points).level)) throw new Error('You can raise more temples at a higher level.');
    if ((world.watcher.devotion[nation.id]?.you ?? 0) < TEMPLE_NEEDS) throw new Error(`${nation.name} must be ${TEMPLE_NEEDS}% devoted to you before anyone will build you a temple.`);
    if (god.influence < cost) throw new Error(`You need ${cost} Influence.`);
    god.influence -= cost;
    temples.push({ nation: nation.id, since: domesticTime(world, now) });
    addPoints(world, god, cost * .5);
    changeDevotion(world, nation.id, 'you', 8);
    emit('faith', `In ${nation.name}, people who have never met build the same small temple, to nobody in particular.`, { type: 'temple', level: 'story', nations: [nation.id], at: now, god: 'you', why: 'You asked, in your way.' });
  },
  omen(world, action, now) { requireGod(world); stakeOmen(world, action.id, action.stake, now); },
  vow(world, action, now) { requireGod(world); if (action.id) takeVow(world, action.id, now); else breakVow(world); },
  refuse(world, action, now) { requireGod(world); refusePlea(world, now); },
  nameAge(world, action, now, emit) { requireGod(world); nameEra(world, action.name, now, emit); },
  truce(world, action, now) { requireGod(world); answerOffer(world, action.accept === true, now); },
};

// Looking at the world is worth something: big news witnessed pays a little, once. Returns true if there was any.
export function witness(world) {
  const { watcher } = world;
  if (!watcher) return false;
  const fresh = (world.events ?? []).filter(event => event.id > watcher.witnessed && levelRank(event.level) >= 2);
  watcher.witnessed = Math.max(watcher.witnessed, world.eventSequence ?? 0);
  const cap = influenceCap(levelAt(watcher.god.points).level);
  if (fresh.length && watcher.god.influence < cap) watcher.god.influence = Math.min(cap, watcher.god.influence + Math.min(WITNESS.most, fresh.length) * WITNESS.each);
  return fresh.length > 0;
}

function viewAct(world, act) {
  const { due, strength, tired, backfire, by, ...shown } = act;
  return { ...shown, due: act.status === 'waiting' ? realDomesticDeadline(world, due) : null, odds: Math.round(act.odds * 100) };
}

export function viewWatcher(world) {
  const { watcher } = world;
  if (!watcher) return null;
  const { god } = watcher;
  const now = domesticTime(world, world.lastTick);
  const { level, into, needed } = levelAt(god.points);
  return {
    name: god.name, sigil: god.sigil, level, rank: rankAt(level).id, into, needed, unspent: unspentPoints(god), domains: god.domains, respec: god.respecAt <= now,
    influence: Math.floor(god.influence), cap: influenceCap(level), perDay: Math.round(income(world, god) * 100) / 100, sources: Object.fromEntries(Object.entries(sourcesOf(world, god)).map(([key, value]) => [key, Math.round(value * 100) / 100])),
    temples: { held: (god.temples ?? []).map(temple => ({ nation: temple.nation, pays: Math.round(templePays(watcher.devotion[temple.nation]?.you ?? 0) * 100) / 100 })), most: templesAt(level), cost: templeCost((god.temples ?? []).length), needs: TEMPLE_NEEDS }, slots: favouritesAt(level), rose: watcher.rose,
    favourites: god.favourites.map(item => ({ nation: item.nation, rise: Math.round(riseOf(world, item)), patron: patronOf(world, item.nation), changeAt: realDomesticDeadline(world, item.since + FAVOURITE_CHANGE) })),
    devotion: Object.fromEntries(Object.entries(watcher.devotion).filter(([, held]) => held.you >= 1).map(([id, held]) => [id, Math.round(held.you)])),
    acts: watcher.acts.slice(0, 24).map(act => viewAct(world, act)), temper: watcher.temper,
    rivals: watcher.rivals.map(rival => {
      const { name, title, nature, hue } = natureOf(rival.id);
      const own = levelAt(rival.points).level;
      return { id: rival.id, name, title, nature, hue, level: own, rank: rankAt(own).id, favourites: rival.favourites.map(item => item.nation), truce: rival.truceUntil > now,
        mood: rival.truceUntil > now ? 'at truce' : rival.mood <= -45 ? 'furious' : rival.mood <= -12 ? 'resentful' : rival.mood >= 18 ? 'warm' : 'watchful' };
    }),
    ritual: watcher.ritual ? { power: watcher.ritual.power, title: watcher.ritual.title, cost: watcher.ritual.cost, paid: Math.floor(watcher.ritual.paid), target: watcher.ritual.request.target ?? null, until: realDomesticDeadline(world, watcher.ritual.until), torn: watcher.ritual.torn } : null,
    offer: watcher.offer ? { from: watcher.offer.from, until: realDomesticDeadline(world, watcher.offer.until) } : null,
    ...viewPlea(world, at => realDomesticDeadline(world, at)), ...viewOmens(world, at => realDomesticDeadline(world, at)), ...viewVows(world, at => realDomesticDeadline(world, at)),
    wards: Object.values(world.nations).filter(nation => nation.ward?.by === 'you' && nation.ward.until > now).map(nation => nation.id),
  };
}

// Extra facts for a country that only matter to a god.
export function divineDetails(world, nation) {
  if (!world.watcher || !nation.life) return null;
  const now = domesticTime(world, world.lastTick);
  const devotion = world.watcher.devotion[nation.id] ?? {};
  return {
    devotion: Math.round(devotion.you ?? 0), patron: patronOf(world, nation.id), warded: nation.ward?.until > now && nation.ward.by === 'you', shielded: nation.shield?.until > now && nation.shield.by === 'you',
    election: nation.democratic && nation.nextElectionAt && !nation.occupiedBy ? { at: realDomesticDeadline(world, nation.nextElectionAt), days: Math.max(0, Math.round((nation.nextElectionAt - now) / GAME_DAY)), leader: Math.round(electionOdds(nation) * 100), pushed: Boolean(swayOf(nation)), contested: contested(nation.sways) } : null,
  };
}
export const viewWarOdds = (world, war) => ({ attackers: Math.round(warChance(world, war) * 100), contested: contested(war.fates), touched: (war.fates ?? []).some(fate => fate.by === 'you'), unseen: (war.fates ?? []).some(fate => fate.by !== 'you') });
export const viewQuote = (world, request) => quote(world, requireGod(world), request);

// The gods are paid by what an age brought them. Whoever gained most is its winner.
function eras(world, ctx) {
  // A timeline is an age of its own.
  if (world.timeline?.running) return;
  advanceEra(world, ctx.domesticTo, ctx.to, ctx.emit, age => {
    if (!world.watcher) return;
    const { god } = world.watcher;
    god.influence += age.winner === 'you' ? 60 : 25;
    addPoints(world, god, age.winner === 'you' ? 60 : 20);
  });
}

export default {
  id: 'watcher',
  advance(world, ctx) {
    const { watcher } = world;
    if (!watcher) {
      if (world.living) eras(world, ctx);
      return;
    }
    watcher.warsBegun = (watcher.warsBegun ?? 0) + (world.events ?? []).filter(event => event.id > (watcher.heard ?? world.eventSequence ?? 0) && event.kind === 'war' && /declared war/.test(event.message)).length;
    watcher.heard = world.eventSequence ?? 0;
    watcher.began ??= Math.floor(ctx.domesticFrom / GAME_DAY);
    // A temple falls when nobody comes to it any more.
    watcher.god.temples = (watcher.god.temples ?? []).filter(temple => world.nations[temple.nation]?.life && (watcher.devotion[temple.nation]?.you ?? 0) >= TEMPLE_KEEPS);
    // A country that joined another cannot be anyone's favourite any more.
    for (const actor of [watcher.god, ...watcher.rivals]) actor.favourites = actor.favourites.filter(item => world.nations[item.nation]?.life);
    grow(world, watcher.god, ctx.days);
    for (const rival of watcher.rivals) grow(world, rival, ctx.days);
    for (const actor of [watcher.god, ...watcher.rivals]) {
      const acts = actor.id === 'you' ? watcher.acts : actor.acts ?? [];
      for (const act of [...acts].reverse()) if (act.status === 'waiting' && act.due <= ctx.domesticTo) settle(world, actor, act, ctx.to, ctx.emit);
    }
    closePushes(world);
    const today = Math.floor(ctx.domesticTo / GAME_DAY);
    for (let day = Math.max(watcher.day + 1, today - 60); day <= today; day += 1) {
      for (const rival of watcher.rivals) rivalTurn(world, rival, day, ctx.to, ctx.emit);
      tendRitual(world, day, ctx.to, ctx.emit);
      tendOmens(world, day, ctx.to);
      tendVow(world, day, ctx.to, ctx.emit);
      // Neglect lets devotion fade.
      if (day % 10 === 0) for (const [id, held] of Object.entries(watcher.devotion)) {
        for (const god of Object.keys(held)) { held[god] = Math.round(held[god] * .985 * 10) / 10; if (held[god] < 1) delete held[god]; }
        if (!Object.keys(held).length) delete watcher.devotion[id];
      }
    }
    watcher.day = today;
    eras(world, ctx);
  },
};
