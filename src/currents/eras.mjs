// Ages of the world. Each gathers a character from what happens in it, is named once that character is plain, and ends
// after a few years. In a private world it closes with a summary of what the player made of it.
//
// A god may name an age once, in place of whatever people were going to call it.
//
// world.era = { number, since, seen, tally: { theme: points }, counts, name, theme, yours, namedAt, length, start }
// world.ages = [{ number, name, theme, from, to, counts, ...what the player did }]   newest first
import { domesticTime } from '../clock.mjs';
import { GAME_DAY } from '../events.mjs';
import { pick, stream } from '../seeded.mjs';

const KEPT = 12;
const EARLIEST = 240; // days before an age can be named
const LATEST = 520;
const YOURS_FROM = 60; // days before a god can name it
const LONGEST = 40;

// How often each theme comes up in an ordinary year, from scripts/omens.mjs, so that only the unusual names an age.
const USUAL = { fire: 76, sickness: 21, crowns: 82, ash: 20, faith: 9, rainbow: 6, plenty: 38, hunger: 16, borders: 5 };
const NAMES = {
  fire: ['the Burning Years', 'the Age of Iron', 'the Red Decade', 'the Years of the Drum'], sickness: ['the Long Sickness', 'the Fever Years', 'the Quiet Wards'], crowns: ['the Fall of Crowns', 'the Restless Years', 'the Age of Barricades'],
  ash: ['the Age of Ash', 'the Broken Earth', 'the Years of Storm'], faith: ['the Great Awakening', 'the Age of Prophets', 'the Years of Bells'], rainbow: ['the Rainbow Years', 'the Long Parade', 'the Age of Sequins'],
  plenty: ['the Golden Years', 'the Age of Plenty', 'the Bright Decade'], hunger: ['the Lean Years', 'the Empty Granaries', 'the Grey Decade'], borders: ['the Redrawing of the Map', 'the Age of New Flags'], calm: ['the Long Quiet', 'the Gentle Years', 'the Pause'],
};
export const THEMES = { fire: 'War', sickness: 'Sickness', crowns: 'Upheaval', ash: 'Disaster', faith: 'Faith', rainbow: 'Pride', plenty: 'Plenty', hunger: 'Hardship', borders: 'New borders', calm: 'Peace' };
const BECAUSE = {
  fire: 'So many wars, and so few reasons.', sickness: 'Nobody shakes hands any more.', crowns: 'No chair has stayed warm for long.', ash: 'The ground, the sea and the sky have all taken their turn.', faith: 'There is a preacher on every corner.', rainbow: 'It has become difficult to buy feathers.',
  plenty: 'Most people alive cannot remember better times.', hunger: 'Everyone has learned to make soup from nothing.', borders: 'The mapmakers have not slept.', calm: 'Historians complain that there is nothing to write down.',
};
const TYPE = { pride: 'rainbow', 'pride-spreads': 'rainbow', gayest: 'rainbow', pushback: 'rainbow', crash: 'hunger', 'bank-run': 'hunger', layoffs: 'hunger', default: 'hunger', 'general-strike': 'hunger', counterfeit: 'hunger', famine: 'hunger', 'poor-harvest': 'hunger', locusts: 'hunger', strike: 'hunger',
  'bumper-crop': 'plenty', art: 'plenty', 'trade-pact': 'plenty', 'great-work': 'plenty', canal: 'plenty', 'baby-boom': 'plenty', festival: 'plenty', 'border-clash': 'fire' };
const KIND = { war: 'fire', battle: 'fire', victory: 'fire', health: 'sickness', revolution: 'crowns', politics: 'crowns', government: 'crowns', disaster: 'ash', faith: 'faith', economy: 'plenty', research: 'plenty', construction: 'plenty', borders: 'borders' };
const WEIGHT = { murmur: 0, story: 1, headline: 3, epoch: 5 };

const count = world => Object.values(world.nations).filter(nation => nation.life).length;
const people = world => Object.values(world.nations).reduce((sum, nation) => sum + (nation.population ?? 0), 0);

export function beginEra(world, now, real) {
  const number = (world.era?.number ?? 0) + 1;
  world.era = { number, since: now, sinceReal: real, seen: world.eventSequence ?? 0, tally: {}, counts: { wars: 0, leaders: 0, born: 0 }, name: null, theme: null, length: Math.round(1150 + stream(`${world.id}:era:${number}`)() * 700),
    start: { nations: count(world), people: people(world), ...(world.watcher ? { points: Object.fromEntries([world.watcher.god, ...world.watcher.rivals].map(god => [god.id, god.points])), rise: Object.fromEntries(world.watcher.god.favourites.map(item => [item.nation, world.nations[item.nation]?.life?.prosperity ?? 0])),
      omens: world.watcher.trueOmens ?? 0, vows: world.watcher.keptVows ?? 0 } : {}) } };
}

function listen(world) {
  const { era } = world;
  for (const event of world.events ?? []) {
    if (event.id <= era.seen) break;
    const theme = TYPE[event.type] ?? KIND[event.kind];
    if (theme) era.tally[theme] = Math.round(((era.tally[theme] ?? 0) + (WEIGHT[event.level] ?? 0)) * 10) / 10;
    if (event.kind === 'war' && /declared war/.test(event.message)) era.counts.wars += 1;
    if (['resignation', 'uprising', 'coup', 'assassination', 'leader-dies', 'power-struggle', 'counter-revolution'].includes(event.type) || event.kind === 'revolution') era.counts.leaders += 1;
    if (event.type === 'secession') era.counts.born += 1;
  }
  era.seen = world.eventSequence ?? era.seen;
}

// The theme that stands out most, and by how much.
export function characterOf(era, days) {
  const years = Math.max(.3, days / 365);
  // The more countries there are, the more wars there will be.
  const usualOf = theme => USUAL[theme] * (theme === 'fire' ? Math.max(.6, (era.start.nations ?? 156) / 156) ** 1.4 : 1);
  if ((era.tally.fire ?? 0) / years < usualOf('fire') * .45) return ['calm', 2];
  const [first] = Object.keys(USUAL).map(theme => [theme, usualOf(theme)]).map(([theme, usual]) => [theme, ((era.tally[theme] ?? 0) + usual * .25) / (usual * (years + .25))]).sort((a, b) => b[1] - a[1]);
  return first;
}

function chooseName(world, theme) {
  const used = new Set((world.ages ?? []).map(age => age.name));
  const fresh = NAMES[theme].filter(name => !used.has(name));
  return pick(fresh.length ? fresh : NAMES[theme], stream(`${world.id}:era-name:${world.era.number}`)());
}

function summary(world, now, real) {
  const { era, watcher } = world;
  const age = { number: era.number, name: era.name, theme: era.theme, from: era.sinceReal, to: real, days: Math.round((now - era.since) / GAME_DAY), counts: era.counts, nations: count(world) - era.start.nations, people: Math.round((people(world) / Math.max(1, era.start.people) - 1) * 100) };
  if (!watcher) return age;
  const gods = [watcher.god, ...watcher.rivals].map(god => ({ id: god.id, points: Math.round(god.points - (era.start.points?.[god.id] ?? god.points)) })).sort((a, b) => b.points - a.points);
  const act = watcher.acts.filter(item => item.at >= era.sinceReal && item.count).sort((a, b) => b.count - a.count)[0];
  const omen = (watcher.omens ?? []).filter(item => item.status === 'true' && item.at >= era.sinceReal).sort((a, b) => b.stake * b.pays - a.stake * a.pays)[0];
  const rise = watcher.god.favourites.filter(item => world.nations[item.nation]?.life).map(item => ({ nation: item.nation, name: world.nations[item.nation].name, by: Math.round(world.nations[item.nation].life.prosperity - (era.start.rise?.[item.nation] ?? world.nations[item.nation].life.prosperity)) })).sort((a, b) => b.by - a.by)[0];
  const before = Math.max(0, ...(world.ages ?? []).map(item => item.points ?? 0));
  const { points } = gods.find(god => god.id === 'you');
  return { ...age, gods, winner: gods[0].id, points, record: points > before && (world.ages ?? []).length > 0, before, omens: (watcher.trueOmens ?? 0) - (era.start.omens ?? 0), vows: (watcher.keptVows ?? 0) - (era.start.vows ?? 0),
    ...(act ? { act: { title: act.title, count: act.count } } : {}), ...(omen ? { omen: { text: omen.text, won: Math.round(omen.stake * omen.pays) } } : {}), ...(rise ? { rise } : {}) };
}

// Once a game day. `reward` pays the player when an age closes.
export function advanceEra(world, now, real, emit, reward) {
  if (!world.era) beginEra(world, now, real);
  listen(world);
  const { era } = world;
  const days = (now - era.since) / GAME_DAY;
  if (!era.name && days >= EARLIEST) {
    const [theme, lead] = characterOf(era, days);
    if (lead >= 1.5 || days >= LATEST) {
      Object.assign(era, { theme, name: chooseName(world, theme), namedAt: now });
      emit('era', `People have begun to call these ${era.name}.`, { type: 'era-named', level: 'epoch', nations: [], at: real, why: BECAUSE[theme] });
      era.seen = world.eventSequence;
    }
  }
  if (days < era.length || !era.name) return;
  if (era.yours) [era.theme] = characterOf(era, days);
  const age = summary(world, now, real);
  world.ages = [age, ...(world.ages ?? [])].slice(0, KEPT);
  const name = era.name.replace(/^the /, 'The ');
  emit('era', era.yours ? `So ended ${era.name}. Something else is beginning.` : `${name} are over. Something else is beginning.`.replace(/(Age[^.]*|Map|Decade|Sickness|Awakening|Parade|Quiet|Pause|Earth|Crowns) are over/, '$1 is over'), { type: 'era-ends', level: 'epoch', nations: [], at: real,
    why: `${age.counts.wars} wars were declared and ${age.counts.leaders} leaders fell${age.nations ? `, and the world has ${Math.abs(age.nations)} ${Math.abs(age.nations) === 1 ? 'country' : 'countries'} ${age.nations > 0 ? 'more' : 'fewer'}` : ''}.` });
  reward?.(age);
  beginEra(world, now, real);
}

const daysOf = world => (domesticTime(world, world.lastTick) - world.era.since) / GAME_DAY;

// The player gives the age a name of its own, once.
export function nameEra(world, text, real, emit) {
  const { era } = world;
  if (!era || world.timeline?.running) throw new Error('This time has a name already, in every schoolbook.');
  if (era.yours) throw new Error('You have named this age. The next one will need a name too.');
  if (daysOf(world) < YOURS_FROM) throw new Error('It is too soon to say what kind of age this is.');
  const name = String(text ?? '').trim().replace(/\s+/gu, ' ').replace(/^The /, 'the ');
  if (!name || name.length > LONGEST || !/^[\p{L}\p{M}\p{N} .,!?'’-]+$/u.test(name)) throw new Error(`Choose a name of up to ${LONGEST} letters.`);
  const before = era.name;
  Object.assign(era, { name, yours: true, theme: characterOf(era, daysOf(world))[0], namedAt: domesticTime(world, real) });
  emit('era', before ? `One morning nobody says “${before.replace(/^the /, '')}” any more. They say “${name}”.` : `Everyone has started to call this time “${name}”.`, { type: 'era-named', level: 'headline', nations: [], at: real, god: 'you', why: 'You said it once, very quietly.' });
}

export function viewEra(world) {
  const { era } = world;
  if (!era) return null;
  return { number: era.number, name: era.name, theme: era.theme, from: era.sinceReal, yours: era.yours === true, nameable: !era.yours && daysOf(world) >= YOURS_FROM, ideas: NAMES[characterOf(era, daysOf(world))[0]].filter(name => name !== era.name).slice(0, 3), share: Math.min(1, Math.round((world.currents?.day * GAME_DAY - era.since) / GAME_DAY / era.length * 50) / 50) };
}
