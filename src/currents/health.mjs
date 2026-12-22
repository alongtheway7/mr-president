// Plagues that travel along borders, trade and war, thin out as people recover, and always end.
//
// world.plagues = [{ id, name, began, from, spread, deadly, cure, reached, dead, event, god, told, over }]
// nation.life.sick = { plagueId: { now, was, shut } }   shares of the people ill now and already recovered
import { GAME_DAY } from '../events.mjs';
import { neighboursOf } from '../geography.mjs';
import { hasTrait } from '../leaders.mjs';
import { chance, pick, stream } from '../seeded.mjs';

const NAMES = ['Grey Fever', 'Glass Cough', 'the Drowse', 'Red Sweat', 'Harbour Fever', 'Paper Lung', 'the Shivers', 'Blue Pox', 'Marsh Sleep', 'Copper Throat', 'the Long Yawn', 'Winter Eye'];
export const PLAGUES_MOST = 3;
const RECOVERS = .085; // share of the ill who get better each day
const NOTICED = .015;
const LONGEST = 700; // days; by then any plague has burnt out

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const lived = nation => nation.life && nation.population > 0;
export const capital = text => text[0].toUpperCase() + text.slice(1);
export const plaguesNow = world => (world.plagues ?? []).filter(plague => !plague.over);
export const illIn = nation => Object.values(nation?.life?.sick ?? {}).reduce((sum, entry) => sum + entry.now, 0);

export function beginPlague(world, nation, now, { event, god, force = 1 } = {}) {
  if (plaguesNow(world).length >= PLAGUES_MOST || !lived(nation)) return null;
  const number = (world.plagueCount = (world.plagueCount ?? 0) + 1);
  const next = stream(`${world.id}:plague:${number}`);
  const used = new Set((world.plagues ?? []).map(plague => plague.name));
  const names = NAMES.filter(name => !used.has(name));
  const plague = { id: `p${number}`, name: pick(names.length ? names : NAMES, next()), began: now, from: nation.id, spread: .2 + next() * .13 * force, deadly: .008 + next() ** 2 * .05 * force,
    cure: 0, reached: 1, dead: 0, event: event?.id ?? null, ...(god ? { god } : {}), told: 0 };
  world.plagues = [plague, ...(world.plagues ?? [])].slice(0, 12);
  (nation.life.sick ??= {})[plague.id] = { now: .004, was: 0 };
  return plague;
}

const medicine = nation => clamp((nation.techLevel ?? 0) / 100 * .5 + nation.life.prosperity / 100 * .5, 0, 1);

function infect(world, plague, from, to, day, real, emit) {
  (to.life.sick ??= {})[plague.id] = { now: .002, was: 0 };
  plague.reached += 1;
  const large = (to.population ?? 0) > 4e7;
  const milestone = [5, 15, 40, 80].includes(plague.reached);
  const event = emit('health', `${capital(plague.name)} reaches ${to.name}${milestone ? `, its ${plague.reached}th country` : ''}.`, {
    type: 'plague-spreads', level: milestone ? 'headline' : large || plague.reached <= 3 ? 'story' : 'murmur', nations: [to.id, from.id], at: real,
    why: `Travellers brought it from ${from.name}.`, causes: plague.event ? [plague.event] : [] });
  if (event && event.level !== 'murmur') plague.event = event.id;
}

function respond(world, plague, nation, entry, day, real, emit) {
  if (entry.shut !== undefined || entry.now < .03) return;
  const eager = .1 + (nation.democratic ? 0 : .06) + (hasTrait(nation, 'paranoid') ? .15 : 0) - (hasTrait(nation, 'reckless') || hasTrait(nation, 'corrupt') ? .08 : 0);
  const roll = chance(`${world.id}:shut:${plague.id}:${nation.id}:${day}`);
  if (roll < eager) {
    entry.shut = true;
    emit('health', `${nation.name} closes its borders against ${plague.name}.`, { type: 'quarantine', level: (nation.population ?? 0) > 2e7 ? 'story' : 'murmur', nations: [nation.id], at: real,
      why: `${Math.round(entry.now * 100)} in every hundred people are ill.`, causes: plague.event ? [plague.event] : [] });
  } else if (entry.now > .12) entry.shut = false;
}

// One game day of every plague.
export function advancePlagues(world, day, now, real, emit) {
  for (const plague of plaguesNow(world)) {
    const next = stream(`${world.id}:${plague.id}:${day}`);
    const age = (now - plague.began) / GAME_DAY;
    const hit = Object.values(world.nations).filter(nation => lived(nation) && nation.life.sick?.[plague.id]?.now > 0);
    // Medicine learns fastest where people are ill and doctors are good.
    plague.cure = clamp(plague.cure + (.0009 + Math.min(hit.length, 30) * .00012) * (.5 + hit.reduce((sum, nation) => sum + medicine(nation), 0) / Math.max(1, hit.length)) + (age > LONGEST * .7 ? .01 : 0), 0, 1);
    for (const nation of hit) {
      const entry = nation.life.sick[plague.id];
      respond(world, plague, nation, entry, day, real, emit);
      const catches = plague.spread * (1 - .35 * medicine(nation)) * (entry.shut ? .62 : 1) * (1 - .75 * plague.cure);
      const fresh = catches * entry.now * Math.max(0, 1 - entry.now - entry.was);
      const better = entry.now * (RECOVERS + .05 * plague.cure + .02 * medicine(nation));
      const dead = Math.round(nation.population * entry.now * RECOVERS * plague.deadly * (1.3 - medicine(nation)));
      entry.now = clamp(entry.now + fresh - better, 0, 1);
      entry.was = clamp(entry.was + better, 0, 1);
      if (dead > 0) { nation.population = Math.max(1, nation.population - dead); plague.dead += dead; }
      nation.life.prosperity = clamp(nation.life.prosperity - entry.now * (entry.shut ? .7 : .45), 2, 98);
      if (entry.now < .0008) { entry.now = 0; continue; }
      if (entry.now < NOTICED) continue;
      const leave = entry.now * (entry.shut ? .25 : 1) * (1 - .6 * plague.cure);
      const reach = (other, odds) => { if (lived(other) && !other.life.sick?.[plague.id] && next() < leave * odds) infect(world, plague, nation, other, day, real, emit); };
      for (const other of neighboursOf(world, nation)) reach(other, .3);
      // Ships and aircraft carry it further than any border.
      const all = Object.values(world.nations);
      reach(pick(all, next()), .4);
    }
    for (const war of world.wars) {
      if (war.status === 'ended') continue;
      const all = [...war.attackers, ...war.defenders].map(id => world.nations[id]);
      const ill = all.find(nation => nation.life?.sick?.[plague.id]?.now > NOTICED);
      if (ill) for (const other of all) if (lived(other) && !other.life.sick?.[plague.id] && next() < .03) infect(world, plague, ill, other, day, real, emit);
    }
    if (plague.cure >= .5 && !plague.told) {
      plague.told = 1;
      const [best] = hit.sort((a, b) => medicine(b) - medicine(a));
      if (best) emit('health', `Doctors in ${best.name} find a treatment for ${plague.name}.`, { type: 'treatment', level: 'story', nations: [best.id], at: real, causes: plague.event ? [plague.event] : [], why: `It has reached ${plague.reached} ${plague.reached === 1 ? 'country' : 'countries'}.` });
    }
    if (!Object.values(world.nations).some(nation => nation.life?.sick?.[plague.id]?.now > 0) || age > LONGEST) finish(world, plague, real, emit);
  }
}

export const countOf = value => value >= 1e6 ? `${(value / 1e6).toFixed(value >= 1e7 ? 0 : 1)} million` : value >= 1000 ? `${Math.round(value / 1000)},000` : String(Math.round(value));

function finish(world, plague, real, emit) {
  plague.over = true;
  for (const nation of Object.values(world.nations)) {
    if (!nation.life?.sick?.[plague.id]) continue;
    delete nation.life.sick[plague.id];
    if (!Object.keys(nation.life.sick).length) delete nation.life.sick;
  }
  emit('health', `${capital(plague.name)} is over.`, { type: 'plague-ends', level: plague.reached >= 8 ? 'headline' : 'story', nations: [plague.from], at: real, causes: plague.event ? [plague.event] : [],
    why: `It reached ${plague.reached} ${plague.reached === 1 ? 'country' : 'countries'} and took ${countOf(plague.dead)} lives.` });
}

// A god lends the doctors a hand.
export function healPlague(world, nation) {
  const [id, entry] = Object.entries(nation.life.sick ?? {}).sort((a, b) => b[1].now - a[1].now)[0] ?? [];
  const plague = world.plagues?.find(item => item.id === id);
  if (!plague) return null;
  entry.was = clamp(entry.was + entry.now * .85, 0, 1);
  entry.now *= .15;
  plague.cure = clamp(plague.cure + .3, 0, 1);
  return plague;
}
