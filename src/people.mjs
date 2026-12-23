// Real people: who governed each country and when, who stood against them, and who was famous.
//
// Only the server loads this, because the record is large. What the rest of the game needs is kept on the nation:
//   nation.life.real     a real person governs
//   nation.life.spared   that person is alive today, so no event invents a crime, an illness or a death for them
//   nation.line          { for, rival, deputy } who would follow the present leader, from the other side and from their own
import record from './leaders-record.json' with { type: 'json' };
import { gameTimeAt } from './clock.mjs';
import { FIELDS, FIGURES } from './figures.mjs';
import { REAL, TRAITS } from './leaders.mjs';
import { pick, stream } from './seeded.mjs';

const OLDEST = 84;
const YOUNGEST = 25;
const LAST = Math.floor(record.asOf / 10_000);

const byName = new Map(FIGURES.map(({ name, born, died }) => [name, { name, born, died, party: null }]));
for (const [name, born, died, party] of record.people) byName.set(name, { name, born, died, party: party ? record.parties[party - 1] : null });
export const lifeOf = name => byName.get(name) ?? null;
// People whose dates nobody knows are taken to be alive if they could be.
const alive = (person, lastSeen = 0) => person.died === 0 && (person.born ? person.born > 1910 : lastSeen > 1955);

const keyOf = text => String(text ?? '').normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// A country in the record, by the name it has now or the name it began with.
export function codeOf(nation, year) {
  for (const name of [nation.name, nation.historicalName, nation.startingName]) {
    const entry = record.keys[keyOf(name)];
    if (entry && year >= (entry[1] ?? 0) && year <= (entry[2] ?? 9999) && record.terms[entry[0]]) return entry[0];
  }
  return null;
}
const dayOf = date => { const at = new Date(date); return at.getUTCFullYear() * 10_000 + (at.getUTCMonth() + 1) * 100 + at.getUTCDate(); };
const personAt = index => byName.get(record.people[index][0]);
const could = (person, year) => {
  if (person.died && person.died < year) return false;
  return !person.born || (year - person.born >= YOUNGEST && year - person.born <= OLDEST);
};

// Who really governed this country on a date, or null.
export function leaderOn(nation, date) {
  const [day, year] = [dayOf(date), new Date(date).getUTCFullYear()];
  const term = record.terms[codeOf(nation, year)]?.findLast(([, from, to]) => from <= day && (!to || to > day));
  if (!term) return null;
  const person = personAt(term[0]);
  return year > LAST && !could(person, year) ? null : { ...person, spared: alive(person, Math.floor((term[2] || record.asOf) / 10_000)), since: term[1] };
}

// How they are known. Everyone else gets traits that insult nobody who is still alive.
const KNOWN = {
  'Adolf Hitler': ['warlike', 'paranoid'], 'Joseph Stalin': ['paranoid', 'warlike'], 'Benito Mussolini': ['warlike', 'reckless'], 'Winston Churchill': ['warlike', 'beloved'], 'Franklin D. Roosevelt': ['reformer', 'beloved'],
  'Abraham Lincoln': ['reformer', 'beloved'], 'Napoleon Bonaparte': ['warlike', 'beloved'], 'Mao Zedong': ['paranoid', 'reckless'], 'Pol Pot': ['paranoid', 'warlike'], 'Idi Amin': ['paranoid', 'corrupt'], 'Mobutu Sese Seko': ['corrupt', 'paranoid'],
  'Saddam Hussein': ['warlike', 'paranoid'], 'Nelson Mandela': ['beloved', 'reformer'], 'John F. Kennedy': ['beloved', 'reformer'], 'Richard Nixon': ['paranoid', 'reformer'], 'Mikhail Gorbachev': ['reformer', 'reckless'], 'Boris Yeltsin': ['reckless', 'beloved'],
  'Otto von Bismarck': ['warlike', 'shrewd'], 'Margaret Thatcher': ['stubborn', 'reformer'], 'Ferdinand Marcos': ['corrupt', 'charming'], 'Suharto': ['corrupt', 'paranoid'], 'Nicolae Ceaușescu': ['paranoid', 'corrupt'], 'Francisco Franco': ['pious', 'paranoid'],
  'Mustafa Kemal Atatürk': ['reformer', 'beloved'], 'Fidel Castro': ['charming', 'stubborn'], 'Ruhollah Khomeini': ['pious', 'stubborn'], 'Muammar Gaddafi': ['reckless', 'paranoid'], 'Kim Il-sung': ['paranoid', 'warlike'], 'Kim Jong Il': ['paranoid', 'warlike'], 'Vladimir Lenin': ['reckless', 'paranoid'],
  'Vladimir Putin': ['warlike', 'shrewd'], 'Kim Jong Un': ['warlike', 'stubborn'], 'Volodymyr Zelenskyy': ['stubborn', 'charming'], 'Donald Trump': ['stubborn', 'charming'], 'Barack Obama': ['charming', 'reformer'], 'Elon Musk': ['reckless', 'reformer'],
};
const KIND = ['shrewd', 'stubborn', 'charming', 'reformer', 'beloved'];
const MILD = [...KIND, 'pious', 'warlike', 'reckless'];
const HARSH = ['warlike', 'pious', 'paranoid', 'reckless', 'shrewd', 'stubborn', 'reformer'];
export function traitsOf(person, { spared, democratic, year = 0 }) {
  if (KNOWN[person.name]) return KNOWN[person.name];
  const next = stream(`traits:${person.name}`);
  const pool = spared ? KIND : democratic ? MILD : HARSH;
  const first = !spared && person.born && year - person.born > 76 ? 'frail' : pick(pool, next());
  return [first, pick(pool.filter(id => id !== first && !(first === 'paranoid' && id === 'beloved')), next())].filter(id => TRAITS[id]);
}

const yearIn = (world, real = world.lastTick) => new Date(gameTimeAt(world, real)).getUTCFullYear();

// Puts the person who really governed at this moment in the chair. Returns false when the record has nobody.
export function seatReal(world, nation, now, ahead = 0) {
  // A world that begins this year begins with the leaders of today, not those of January.
  const at = gameTimeAt(world, world.lastTick);
  const person = leaderOn(nation, new Date(at).getUTCFullYear() === LAST ? Date.UTC(LAST, Math.floor(record.asOf / 100) % 100 - 1, record.asOf % 100) : at + ahead * 86_400_000);
  if (!person) return false;
  nation.leader = person.name;
  Object.assign(nation.life, { traits: traitsOf(person, { spared: person.spared, democratic: nation.democratic, year: yearIn(world) }), since: now, real: true, spared: person.spared });
  delete nation.line;
  return true;
}

const plain = text => String(text ?? '').toLowerCase().replace(/\b(the|of|party|national|movement)\b/g, '').replace(/[^\p{L}]+/gu, '');
const sameParty = (a, b) => { const [x, y] = [plain(a), plain(b)]; return Boolean(x && y) && (x === y || x.includes(y) || y.includes(x)); };

// Everyone who might plausibly govern a country in a given year, with how likely each is to be the one.
function hopefuls(world, nation, year) {
  const code = codeOf(nation, year);
  if (!code) return [];
  const on = Math.min(year, LAST);
  const found = new Map();
  const add = (person, weight, seen, extra = {}) => {
    if (person.name === nation.leader || !could(person, year) || (nation.past ?? []).some(([name, until]) => name === person.name && year - until < 5)) return;
    if ((found.get(person.name)?.weight ?? 0) < weight) found.set(person.name, { person, weight, spared: alive(person, seen), ...extra });
  };
  let next = 0;
  for (const [index, from, to] of record.terms[code]) {
    const [start, end] = [Math.floor(from / 10_000), to ? Math.floor(to / 10_000) : 9999];
    if (start <= on && end >= on) add(personAt(index), 14, end);
    else if (start > on && start <= on + 8 && next < 2) { next += 1; add(personAt(index), next === 1 ? 9 : 4, end); }
    else if (end < on && end >= on - 12) add(personAt(index), .8, end);
  }
  for (const [index, stood] of record.rivals[code] ?? []) if (stood >= on - 8 && stood <= on + 6) add(personAt(index), 2.2, stood);
  for (const figure of FIGURES) if (figure.runs && figure.code === code) add(byName.get(figure.name), 1.6, figure.died, { famous: figure.field });
  return [...found.values()];
}

const drawn = (list, number) => {
  let point = number * list.reduce((sum, item) => sum + item.weight, 0);
  return list.find(item => (point -= item.weight) < 0) ?? list.at(-1) ?? null;
};
const HEIRS = /monarchy|emirate|sultanate/i;

// Decides who would follow the present leader. Kept on the nation, so that polls, prices and results all name the same person.
export function drawLine(world, nation) {
  if (nation.owner || !nation.life || nation.line?.for === nation.leader) return;
  const year = yearIn(world);
  const next = stream(`${world.id}:line:${nation.id}:${nation.leader}:${year}`);
  const list = hopefuls(world, nation, year);
  // A crown goes to whoever wore it next, or to somebody invented.
  const heirs = !nation.democratic && HEIRS.test(nation.government) ? list.filter(item => item.weight >= 9) : list;
  const card = item => item && { name: item.person.name, party: item.person.party, spared: item.spared, traits: traitsOf(item.person, { spared: item.spared, democratic: nation.democratic, year }) };
  const own = heirs.filter(item => !item.person.party || sameParty(item.person.party, nation.party));
  const other = heirs.filter(item => !item.person.party || !sameParty(item.person.party, nation.party));
  const rival = card(drawn(other.length ? other : heirs, next()));
  const deputy = card(drawn((own.length ? own : heirs).filter(item => item.person.name !== rival?.name), next()));
  const called = nation.line?.called && nation.line.called.name !== nation.leader ? nation.line.called : null;
  nation.line = { for: nation.leader, rival, deputy, ...(called ? { called } : {}) };
}

// People a god could call into politics here: the famous, and those who have stood before.
export function callable(world, nation) {
  const year = yearIn(world);
  const code = codeOf(nation, year);
  if (!code) return [];
  const famous = FIGURES.filter(figure => figure.code === code && figure.name !== nation.leader && could(byName.get(figure.name), year)).map(figure => ({ name: figure.name, known: FIELDS[figure.field][0], spared: alive(byName.get(figure.name)) }));
  const names = new Set(famous.map(item => item.name));
  return [...famous, ...hopefuls(world, nation, year).filter(item => !names.has(item.person.name)).sort((a, b) => b.weight - a.weight).slice(0, 8)
    .map(item => ({ name: item.person.name, known: item.person.party ?? 'In politics', spared: item.spared }))];
}

export function callUp(world, nation, name) {
  const item = callable(world, nation).find(other => other.name === name);
  if (!item) return false;
  drawLine(world, nation);
  nation.line.called = { name, party: lifeOf(name).party, spared: item.spared, traits: traitsOf(lifeOf(name), { spared: item.spared, democratic: nation.democratic, year: yearIn(world) }) };
  return true;
}

// Something a famous person of this country does. Null where nobody is known.
export function fameIn(world, nation, year, key) {
  const code = codeOf(nation, year);
  const list = code ? FIGURES.filter(figure => figure.code === code && year >= figure.born + 17 && year <= (figure.died || figure.born + OLDEST) && figure.name !== nation.leader) : [];
  if (!list.length) return null;
  const next = stream(`fame:${key}`);
  const figure = pick(list, next());
  const [, lines, change] = FIELDS[figure.field];
  return { name: figure.name, change, text: pick(lines, next()) };
}

// A leader the record names could not have lived for ever.
export function tooOld(world, nation) {
  const person = nation.life?.real && lifeOf(nation.leader);
  return Boolean(person?.born) && yearIn(world) - person.born > 92;
}

// Gives a world that began with invented leaders the people who were really there. Returns how many chairs changed hands.
export function bringPeople(world) {
  if (!world?.living || world.people >= 1) return 0;
  world.people = 1;
  let changed = 0;
  for (const nation of Object.values(world.nations)) {
    if (nation.owner || !nation.life || nation.life.real) continue;
    const base = world.timeline?.base[nation.id];
    const { leader } = nation;
    const known = lifeOf(leader);
    if (known) { Object.assign(nation.life, { real: true, spared: alive(known) }); continue; }
    if (!seatReal(world, nation, nation.life.since)) continue;
    // A timeline notices when somebody else governs. This is not that.
    if (base?.leader === leader) base.leader = nation.leader;
    changed += 1;
  }
  return changed;
}

Object.assign(REAL, { seat: seatReal, isSpared: name => Boolean(byName.get(name) && alive(byName.get(name))), callable, callUp });
