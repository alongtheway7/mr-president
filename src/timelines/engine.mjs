// Runs a historical timeline. What happened in our history arrives as pressures: each has a date, and a pull that says how
// likely it is to happen here too. The pull weakens as the world drifts from the record or as somebody leans on it.
//
// world.timeline = { id, goal, cast, base, wars, done, bends, weight, drift, endsAt, running, summary }
//   base   { nationId: { leader, government } }   how the record knows each country, to notice what has changed
//   done   { pressureId: { went: true | false, at, event } }
//   bends  { pressureId: number }                 what gods have added to or taken from a pull
import { domesticTime, gameTimeAt } from '../clock.mjs';
import { partNames } from '../battle-places.mjs';
import { beginHistoricWar, endHistoricWar } from '../diplomacy.mjs';
import { adoptGovernment, isRunnable } from '../domestic.mjs';
import { markOf, setMark } from '../events.mjs';
import { shiftNation } from '../fortunes.mjs';
import { beginPlague } from '../currents/health.mjs';
import { carve, cede, uniteNations } from '../currents/nations.mjs';
import { inventLeader, inventTraits, REAL } from '../leaders.mjs';
import { chance } from '../seeded.mjs';
import { TIMELINES } from './index.mjs';

const DAY = 86_400_000;
const FIRM = .985;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const pairKey = (a, b) => [a, b].sort().join('|');
export const dateOf = pressure => Date.parse(`${pressure.on}T06:00:00Z`);
export const scriptOf = world => TIMELINES[world.timeline?.id];
// Short names to country ids. Countries that did not exist at the start get theirs when they are born.
const idFor = (world, name) => world.timeline.names?.[name] ?? scriptOf(world).countries[name] ?? name;

// The tools a script uses to change the world. Countries go by the short names a timeline gives them.
export function toolsFor(world, real, emit) {
  const { timeline } = world;
  const script = scriptOf(world);
  const now = domesticTime(world, real);
  const idOf = name => idFor(world, name);
  const n = name => { let found = world.nations[idOf(name)]; while (found?.gone) found = world.nations[found.gone]; return found; };
  const alive = name => { const own = world.nations[idOf(name)]; return Boolean(own?.life && isRunnable(own) && !own.gone); };
  const free = name => alive(name) && !world.nations[idOf(name)].occupiedBy;
  const war = key => world.wars.find(item => item.id === timeline.wars[key] && item.status !== 'ended') ?? null;
  const at = nation => { timeline.base[nation.id] = { leader: nation.leader, government: nation.government }; };
  const quiet = (kind, message, details = {}) => emit(kind, message, { level: 'murmur', at: real, ...details });
  const h = {
    world, now, real, n, alive, free, war,
    went: id => timeline.done[id]?.went === true,
    chance: key => chance(`${world.id}:history:${key}`),
    status: (a, b) => world.relations[pairKey(n(a)?.id, n(b)?.id)]?.status ?? null,
    holds: (by, name) => alive(name) && n(name).occupiedBy === n(by)?.id,
    shift: (name, changes) => { if (alive(name)) shiftNation(n(name), changes); },
    mark: (name, tag, days) => { if (alive(name)) (h.marks ??= []).push([n(name), tag, days]); },
    relate(a, b, status) {
      if (!alive(a) || !alive(b)) return;
      const key = pairKey(n(a).id, n(b).id);
      if (status) world.relations[key] = { countries: [n(a).id, n(b).id].sort(), status, since: real };
      else delete world.relations[key];
      (world.relationOverrides ??= {})[key] = true;
      // What history itself settles is not held against what it does next.
      if (timeline.feuds) timeline.feuds = [...timeline.feuds.filter(pair => pair !== key), ...(status === 'rival' ? [key] : [])];
    },
    leader(name, person, traits) {
      if (!alive(name)) return;
      const nation = n(name);
      // Where a script names nobody, the record says who took over in the following days.
      if (person || !REAL.seat(world, nation, now, 25)) {
        nation.leader = person ?? inventLeader(nation, `${world.id}:${name}:${Math.round(now)}`);
        nation.life = { ...nation.life, traits: traits ?? inventTraits(`${world.id}:${nation.leader}`), since: now, real: Boolean(person), spared: REAL.isSpared(nation.leader) };
      }
      nation.life.recorded = nation.life.real === true;
      delete nation.line;
      nation.approval = Math.max(nation.approval, 52);
      at(nation);
    },
    govern(name, system) { if (alive(name) && n(name).government !== system) { adoptGovernment(n(name), system, world, now); at(n(name)); } },
    rename(name, title) { if (alive(name)) { const nation = n(name); nation.name = title; world.landVersion = (world.landVersion ?? 0) + 1; world.landKey = `${world.landVersion}-named`; } },
    begin(key, a, b, terms) {
      if (!free(a) || !free(b) || war(key)) return null;
      const side = list => (list ?? []).filter(name => free(name)).map(name => n(name).id);
      const made = beginHistoricWar(world, n(a), n(b), real, quiet, { ...terms, attackers: side(terms.attackers), defenders: side(terms.defenders) });
      timeline.wars[key] = made.id;
      return made;
    },
    join(key, side, name) {
      const found = war(key);
      if (!found || !free(name) || [...found.attackers, ...found.defenders].includes(n(name).id)) return;
      found[side].push(n(name).id);
      (found.joinedAt ??= {})[n(name).id] = real;
    },
    leave(name) {
      const nation = n(name);
      for (const found of world.wars) {
        if (found.status === 'ended' || !nation) continue;
        if (found.attacker === nation.id || found.defender === nation.id) { if (found.history) endHistoricWar(world, found, 'peace', real, quiet); }
        else for (const side of ['attackers', 'defenders']) found[side] = found[side].filter(id => id !== nation.id);
      }
    },
    // How far a war has gone the way of one side, from -1 to 1.
    front(key, side) { const found = war(key); return found ? (found.progress - found.defenseProgress) * (side === 'attackers' ? 1 : -1) : null; },
    // The war changes course: within `days` the front will stand `reach` of the way over on this side.
    turn(key, { days, side, reach }) {
      const found = war(key);
      if (!found) return;
      const move = (side === 'attackers' ? reach : -reach) - (found.progress - found.defenseProgress);
      found.history = { days, side: move >= 0 ? 'attackers' : 'defenders', reach: Math.abs(move), from: found.battleDays };
    },
    end(key, result = 'peace') { const found = war(key); if (found) endHistoricWar(world, found, result, real, quiet); },
    occupy(by, ...names) {
      for (const name of names) {
        if (!alive(name) || !alive(by) || n(name) === n(by)) continue;
        h.leave(name);
        n(name).occupiedBy = n(by).id;
        delete n(name).territoryHoldings;
      }
    },
    release(...names) {
      for (const name of names) {
        if (!alive(name) || !n(name).occupiedBy) continue;
        delete n(name).occupiedBy;
        delete n(name).territoryHoldings;
        shiftNation(n(name), { stability: 22, happiness: 20 });
      }
    },
    // The parts of a country that go by these names.
    parts: (name, titles) => partNames(world, n(name).id).flatMap((part, index) => titles.includes(part) ? [index] : []),
    carve(from, titles, made) {
      if (!alive(from)) return null;
      const parts = h.parts(from, titles);
      if (!parts.length || parts.length >= partNames(world, n(from).id).length) return null;
      const id = made.id ? idOf(made.id) : undefined;
      const born = carve(world, n(from), parts, now, { ...made, id });
      if (made.id) (timeline.names ??= {})[made.id] = born.id;
      if (made.leader) Object.assign(born.life, { real: true, spared: REAL.isSpared(made.leader) });
      else REAL.seat(world, born, now, 25);
      born.life.recorded = born.life.real === true;
      if (made.government) adoptGovernment(born, made.government, world, now);
      if (made.people) born.population = made.people;
      timeline.cast.push(born.id);
      born.backed = 45;
      at(born);
      return born;
    },
    cede(from, to, titles) { if (alive(from) && alive(to) && n(from) !== n(to)) return cede(world, n(from), n(to), h.parts(from, titles)); return false; },
    unite(one, two, title) { return alive(one) && alive(two) ? uniteNations(world, n(one), n(two), title) : null; },
    plague(name, title, force) {
      if (!alive(name)) return;
      const plague = beginPlague(world, n(name), now, { force });
      if (plague) { plague.name = title; h.after = event => { plague.event = event?.id ?? null; }; }
    },
  };
  return h;
}

// What gods have done to a country lately. Chance alone does not loosen the grip of history.
function handsOn(world, id, real) {
  const span = 260 * DAY / (world.speed ?? 12);
  const acts = [...(world.watcher?.acts ?? []), ...(world.watcher?.rivals ?? []).flatMap(rival => rival.acts ?? [])].filter(act => act.target === id && ['worked', 'working'].includes(act.status) && real - act.at < span);
  return { help: acts.filter(act => ['soothe', 'bless', 'cure', 'muse', 'heal'].includes(act.power)).length, harm: acts.filter(act => ['stir', 'blight', 'plague', 'cataclysm', 'regime', 'topple'].includes(act.power)).length };
}

// How likely a pressure is to happen here, with the reasons it is not certain.
export function pullOf(world, pressure, real = world.lastTick) {
  const { timeline } = world;
  const h = toolsFor(world, real, () => null);
  const reasons = [];
  if (pressure.needs?.some(id => timeline.done[id]?.went === false)) return { pull: 0, reasons: ['What led to it never happened'] };
  if (pressure.when && !pressure.needs?.some(id => !timeline.done[id]) && !pressure.when(h)) return { pull: 0, reasons: ['The world is no longer as it would need to be'] };
  const [mover, target] = pressure.who ?? [];
  if (mover && !h.alive(mover)) return { pull: 0, reasons: ['The country behind it is gone'] };
  // What the whole story hangs on is certain, until somebody interferes.
  const most = pressure.weight >= 4 ? 1 : FIRM;
  let pull = most;
  const less = (by, why) => { pull -= by; reasons.push(why); };
  const now = domesticTime(world, real);
  if (mover) {
    const nation = h.n(mover);
    const base = timeline.base[nation.id];
    if (nation.occupiedBy && !pressure.captive) return { pull: 0, reasons: [`${nation.name} is occupied`] };
    if (base && nation.leader !== base.leader) less(.24, `${base.leader} no longer leads ${nation.name}`);
    if (base && nation.government !== base.government) less(.3, `${nation.name} is governed differently`);
    const lean = nation.life.lean?.until > now ? nation.life.lean.to : null;
    if (pressure.war && lean === 'peace') less(.32, `${nation.leader} is thinking of peace`);
    if (pressure.war && lean === 'war') { pull += .15; reasons.push(`${nation.leader} is thinking of war`); }
    const { help, harm } = handsOn(world, nation.id, real);
    if (pressure.fall && help) less(Math.min(.45, help * .16), `${nation.name} has been helped, and is steadier for it`);
    if (pressure.fall && harm) pull += .1;
    if (pressure.war && harm) less(Math.min(.3, harm * .09), `${nation.name} has troubles of its own`);
    if (pressure.fall && nation.shield?.until > now) less(.3, `${nation.leader} is shielded`);
  }
  if (pressure.war && target && h.alive(target)) {
    const status = h.status(mover, target);
    if (status === 'allied') less(.5, `${h.n(mover).name} and ${h.n(target).name} are allies`);
    else if (status !== 'rival' && timeline.feuds?.includes(pairKey(h.n(mover).id, h.n(target).id))) less(.25, `${h.n(mover).name} and ${h.n(target).name} have made up`);
  }
  // A world that has left the record behind owes it less.
  const drift = driftOf(world);
  if (drift > .08) less(drift * .4, 'This world has gone its own way');
  const bend = timeline.bends[pressure.id] ?? 0;
  if (bend) { pull += bend; reasons.push(bend < 0 ? 'Someone has leaned against it' : 'Someone has leaned on it'); }
  return { pull: clamp(pull, 0, most), reasons };
}

export const driftOf = world => world.timeline.weight ? world.timeline.drift / world.timeline.weight : 0;
export const pressureById = (world, id) => scriptOf(world)?.pressures.find(item => item.id === id);

export const moverOf = (world, pressure) => { const id = idFor(world, pressure.who[0]); return world.nations[id] ? id : world.timeline.cast[0]; };
export function bend(world, id, amount) { const { bends } = world.timeline; bends[id] = Math.round(clamp((bends[id] ?? 0) + amount, -1.2, 1.2) * 1000) / 1000; }

// Puts the world on the eve of the story: the borders, leaders and quarrels of the day.
export function beginTimeline(world, id, goal, real, emit) {
  const script = TIMELINES[id];
  world.timeline = { id, goal: script.goals[goal] ? goal : 'none', cast: [], base: {}, wars: {}, done: {}, bends: {}, weight: 0, drift: 0, endsAt: Date.parse(`${script.ends}T12:00:00Z`), running: true, summary: null };
  const { timeline } = world;
  const h = toolsFor(world, real, emit);
  for (const [name, [leader, traits, people, extra]] of Object.entries(script.cast)) {
    const nation = h.n(name);
    if (!nation) throw new Error(`Timeline ${id} has no country called ${name}.`);
    if (people) nation.population = Math.round(people * 1e6);
    if (extra?.name) nation.name = extra.name;
    timeline.cast.push(nation.id);
    if (leader) h.leader(name, leader, traits);
    else if (traits && !nation.life.spared) nation.life.traits = traits;
    if (extra?.government) h.govern(name, extra.government);
    nation.backed = 45;
    nation.life.stability = extra?.stability ?? Math.max(nation.life.stability, 52);
    timeline.base[nation.id] = { leader: nation.leader, government: nation.government };
  }
  script.setup?.(h);
  timeline.feuds = (script.feuds ?? []).map(([a, b]) => { h.relate(a, b, 'rival'); return pairKey(h.n(a).id, h.n(b).id); });
  for (const [a, b] of script.friends ?? []) h.relate(a, b, 'allied');
  timeline.start = { people: total(world), nations: Object.values(world.nations).filter(nation => nation.life).length };
  emit('era', script.opening, { type: 'timeline-begins', level: 'headline', nations: [], at: real, why: script.moment });
}
const total = world => Object.values(world.nations).reduce((sum, nation) => sum + (nation.population ?? 0), 0);

const long = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const spokenDate = pressure => long.format(dateOf(pressure));

function decide(world, pressure, real, emit) {
  const { timeline } = world;
  const { pull } = pullOf(world, pressure, real);
  const goes = chance(`${world.id}:history:${pressure.id}`) < pull;
  const h = toolsFor(world, real, emit);
  const say = value => typeof value === 'function' ? value(h) : value;
  const causes = (pressure.needs ?? []).map(id => timeline.done[id]?.event).filter(Boolean);
  const who = [...new Set((pressure.who ?? []).map(name => h.n(name)?.id).filter(Boolean))];
  const bent = (timeline.bends[pressure.id] ?? 0) !== 0;
  timeline.weight += pressure.weight;
  let event;
  if (goes) {
    const text = say(pressure.text);
    const why = say(pressure.why);
    pressure.run?.(h);
    const born = pressure.shows?.map(name => h.n(name)?.id).filter(Boolean) ?? [];
    event = emit(pressure.kind ?? 'politics', text, { type: `history-${pressure.id}`, level: pressure.level ?? (pressure.weight >= 5 ? 'epoch' : pressure.weight >= 3 ? 'headline' : 'story'), nations: [...new Set([...born, ...who])].filter(id => world.nations[id]?.life), at: real, why, causes });
    for (const [nation, tag, days] of h.marks ?? []) setMark(nation, tag, days, h.now, event);
    h.after?.(event);
  } else {
    timeline.drift += pressure.weight;
    pressure.instead?.(h);
    // Something that could not have happened any more is noted quietly.
    const level = pull === 0 && !bent ? (pressure.weight >= 4 ? 'story' : 'murmur') : pressure.weight >= 5 ? 'epoch' : pressure.weight >= 3 ? 'headline' : 'story';
    event = emit(pressure.kind ?? 'politics', say(pressure.lapse) ?? `${spokenDate(pressure).replace(/ \d+$/, '')} passes like any other day.`, { type: `history-${pressure.id}`, level, nations: who.filter(id => world.nations[id]?.life), at: real, why: `In our history: ${pressure.title}, ${spokenDate(pressure)}.`, causes });
    if (world.watcher && bent) world.watcher.defied = (world.watcher.defied ?? 0) + 1;
  }
  timeline.done[pressure.id] = { went: goes, at: real, event: event?.id ?? null };
}

// Countries at the heart of a timeline do not fall apart by chance.
function steady(world, days) {
  for (const id of world.timeline.cast) {
    const nation = world.nations[id];
    if (!nation?.life) continue;
    const floor = nation.occupiedBy ? 12 : markOf(nation, 'unrest', domesticTime(world, world.lastTick)) ? 28 : 40;
    if (nation.life.stability < floor) nation.life.stability = Math.min(floor, nation.life.stability + .6 * days);
    if (nation.life.prosperity < 24) nation.life.prosperity = Math.min(24, nation.life.prosperity + .3 * days);
    if (nation.happiness < 30) nation.happiness = Math.min(30, nation.happiness + .4 * days);
  }
}

export function advanceTimeline(world, ctx, reward) {
  const { timeline } = world;
  if (!timeline?.running) return;
  const script = scriptOf(world);
  const today = gameTimeAt(world, ctx.to);
  steady(world, ctx.days);
  for (const pressure of script.pressures) {
    if (timeline.done[pressure.id] || dateOf(pressure) > today) continue;
    decide(world, pressure, ctx.to, ctx.emit);
  }
  if (today < timeline.endsAt) return;
  timeline.running = false;
  timeline.summary = summarise(world, ctx.to);
  for (const nation of Object.values(world.nations)) delete nation.backed;
  // From here on, nobody knows what comes next.
  ctx.emit('era', `${script.closing}`, { type: 'timeline-ends', level: 'epoch', nations: [], at: ctx.to, why: `${Math.round(driftOf(world) * 100)}% of what we remember never happened here.` });
  reward?.(timeline.summary);
  timeline.cast = [];
}

export const goalShare = world => {
  const goal = scriptOf(world).goals[world.timeline.goal];
  return goal?.score ? Math.round(clamp(goal.score(toolsFor(world, world.lastTick, () => null), world.timeline), 0, 1) * 100) : null;
};

function summarise(world, real) {
  const script = scriptOf(world);
  const { timeline } = world;
  const decided = script.pressures.filter(item => timeline.done[item.id]);
  const list = went => decided.filter(item => timeline.done[item.id].went === went).sort((a, b) => b.weight - a.weight).slice(0, 8).sort((a, b) => dateOf(a) - dateOf(b)).map(item => ({ id: item.id, title: item.title, on: spokenDate(item) }));
  return { at: real, drift: Math.round(driftOf(world) * 100), kept: decided.filter(item => timeline.done[item.id].went).length, broken: decided.filter(item => !timeline.done[item.id].went).length, changed: list(false), same: list(true), goal: timeline.goal, score: goalShare(world),
    people: Math.round((total(world) / timeline.start.people - 1) * 1000) / 10, nations: Object.values(world.nations).filter(nation => nation.life).length - timeline.start.nations, defied: world.watcher?.defied ?? 0, record: script.after };
}

const SHOWN = 6;
export function viewTimeline(world, toReal) {
  const { timeline } = world;
  if (!timeline) return null;
  const script = scriptOf(world);
  const goal = script.goals[timeline.goal];
  const today = gameTimeAt(world, world.lastTick);
  const real = pressure => toReal((dateOf(pressure) - Date.UTC(world.startYear, 0, 1)) / 12 + world.startedAt);
  const ahead = timeline.running ? script.pressures.filter(item => !timeline.done[item.id]) : [];
  // The next great turning is always in view, however far off, so that there is time to do something about it.
  const great = ahead.slice(SHOWN - 1).find(item => item.weight === 5);
  const next = ahead.slice(0, SHOWN - 1).some(item => item.weight === 5) || !great ? ahead.slice(0, SHOWN) : [...ahead.slice(0, SHOWN - 1), great];
  return {
    id: timeline.id, name: script.name, running: timeline.running, drift: Math.round(driftOf(world) * 100), goal: goal ? { id: timeline.goal, name: goal.name, about: goal.about, share: goalShare(world) } : null,
    share: clamp((today - Date.UTC(world.startYear, 0, 1)) / (timeline.endsAt - Date.UTC(world.startYear, 0, 1)), 0, 1), summary: timeline.summary,
    next: next.map(item => { const { pull, reasons } = pullOf(world, item); return { id: item.id, title: item.title, on: spokenDate(item), at: real(item), days: Math.max(0, Math.round((dateOf(item) - today) / DAY)), pull: Math.min(99, Math.round(pull * 100)), reasons: reasons.slice(0, 3), about: item.about ?? null, grave: Boolean(item.grave), weight: item.weight, source: item.source, nations: (item.who ?? []).map(name => world.nations[idFor(world, name)]).filter(nation => nation?.life).map(nation => nation.id), bend: Math.round((timeline.bends[item.id] ?? 0) * 100) }; }),
    past: script.pressures.filter(item => timeline.done[item.id]).slice(-60).map(item => ({ id: item.id, title: item.title, on: spokenDate(item), went: timeline.done[item.id].went, source: item.source })).reverse(),
  };
}
