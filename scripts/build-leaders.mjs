// Builds src/leaders-record.json: who led each country and when, who stood against them, and when they lived.
//
//   node scripts/build-leaders.mjs --fetch    asks Wikidata again (about a minute), then compiles
//   node scripts/build-leaders.mjs            compiles from the last answers, kept in .wrangler/leaders (not committed)
//
// Wikidata is CC0. The office that counts in each year comes from the game's own institutional record, which also
// names a leader for most years. Where the two agree, Wikidata's dates are used.
import fs from 'node:fs';
import catalog from '../src/map-catalog.generated.mjs';
import { countryNameKey } from '../src/profile-facts.mjs';
import { profileFor } from '../src/profiles.mjs';
import { MANUAL } from './leaders-by-hand.mjs';

const ROOT = new URL('../', import.meta.url);
const CACHE = new URL('.wrangler/leaders/', ROOT);
const TODAY = Number(new Date().toISOString().slice(0, 10).replaceAll('-', ''));
const LAST_YEAR = Math.floor(TODAY / 10_000);
const OPEN = 99_999_999;
const { regions } = JSON.parse(fs.readFileSync(new URL('public/data/institution-history.json', ROOT)));

// Offices Wikidata does not list under their country.
const EXTRA = Object.fromEntries(`SUN:Q1048744 Q4376682 Q62113171 Q1255261|CHN:Q849418 Q2708520 Q268218|VNM:Q848786|LAO:Q3849458 Q60297595|CUB:Q5453787|DEU:Q7050658 Q484079 Q4970706|PRK:Q56876342 Q707631|POL:Q11710857|YUG:Q24944203 Q1419999 Q24944206 Q100235719|ITA:Q271148 Q796897|PRU:Q3240735 Q621709|PRT:Q58800860|BGR:Q12298699|EGY:Q6412232 Q4115925|IRQ:Q3254084|ETH:Q10962705|RUS:Q2618625|TUR:Q15315411|FRA:Q3439814 Q18384454 Q5373953 Q1131971|GRC:Q87071077|KOR:Q6296418|IND:Q192711 Q641589|LBN:Q22001564|PAK:Q735575|URY:Q4524807|TCD:Q28003132|LVA:Q369500|DNK:Q795477|JPN:Q131767|NPL:Q19700527 Q30100626|VNS:Q3276067|ZAF:Q890030 Q1511951|ZWE:Q2348310|VAT:Q19546|TIB:Q37349|CSK:Q15233311 Q28530145 Q12018139|AFG:Q17323565 Q17323614|TUN:Q744514|LBY:Q132745563|MMR:Q27334179|SRB:Q835586|SARD:Q58006791|AUH:Q166877|AUE:Q166877|ESP:Q3847454 Q973658|MAR:Q14566713|BVR:Q4389210|SXN:Q111594854|HVR:Q16852400|IDN:Q1432239|HKG:Q1159846|MDG:Q65556515`
  .split('|').map(line => { const [code, ids] = line.split(':'); return [code, ids.split(' ')]; }));
// The only office that counts, whatever the institutional record says.
const ONLY = { VAT: 'Q19546' };
// States that are gone, and the ones that came before today's.
const GONE = { DDR: 'Q16957', SUN: 'Q15180', YUG: 'Q36704', YUGK: 'Q191077', CSK: 'Q33946', PRU: 'Q27306', OTT: 'Q12560', RUE: 'Q34266', QING: 'Q8733', AUH: 'Q28513', AUE: 'Q131964', VNS: 'Q180573', YAR: 'Q267584', YMD: 'Q199841', HAW: 'Q156418', TWS: 'Q188586', SARD: 'Q165154', BRE: 'Q217230', DEUE: 'Q43287', WEI: 'Q41304', REICH: 'Q7318', ITK: 'Q172579', JPE: 'Q188712', ZAIR: 'Q6500954', RHO: 'Q217169', SWN: 'Q62589', BVR: 'Q154195', SXN: 'Q153015', HVR: 'Q164079', WRG: 'Q159631', BDN: 'Q186320', XKX: 'Q1246' };
const FOLD = { RUS: ['RUS', 'RUE'], TUR: ['TUR', 'OTT'], CHN: ['CHN', 'QING'], DEU: ['DEU', 'DEUE', 'WEI', 'REICH'], ITA: ['ITA', 'ITK'], JPN: ['JPN', 'JPE'], BRA: ['BRA', 'BRE'], YUG: ['YUG', 'YUGK'], SWE: ['SWE', 'SWN'], COD: ['COD', 'ZAIR'], ZWE: ['ZWE', 'RHO'] };
const SMALL = ['BHS', 'BLZ', 'GRD', 'DMA', 'LCA', 'VCT', 'ATG', 'KNA', 'WSM', 'TON', 'TUV', 'KIR', 'NRU', 'PLW', 'MHL', 'FSM', 'AND', 'MCO', 'LIE', 'SMR', 'VAT', 'BRN', 'GRL', 'PRI'];
// Map names the institutional record does not know: [code, first year, last year].
const NAMES = { ussr: ['SUN'], 'white-russia': ['SUN'], yugoslavia: ['YUG'], czechoslovakia: ['CSK'], 'east-germany': ['DDR'], prussia: ['PRU'], 'russian-empire': ['RUS'], 'austrian-empire': ['AUE'], 'austria-hungary': ['AUH'], 'austro-hungarian-empire': ['AUH'], 'kingdom-of-sardinia': ['SARD'], 'north-vietnam': ['VNM'], 'south-vietnam': ['VNS'], 'north-yemen': ['YAR'], 'south-yemen': ['YMD'], tibet: ['TIB'], 'kingdom-of-hawaii': ['HAW'], 'sweden-norway': ['SWE'], 'swedennorway': ['SWE'], 'papal-states': ['VAT'], vatican: ['VAT'], 'vatican-city': ['VAT'], bahamas: ['BHS'], 'the-bahamas': ['BHS'], belize: ['BLZ'], grenada: ['GRD'], dominica: ['DMA'], 'saint-lucia': ['LCA'], 'saint-vincent-and-the-grenadines': ['VCT'], 'antigua-and-barbuda': ['ATG'], 'saint-kitts-and-nevis': ['KNA'], samoa: ['WSM'], tonga: ['TON'], tuvalu: ['TUV'], kiribati: ['KIR'], nauru: ['NRU'], palau: ['PLW'], 'marshall-islands': ['MHL'], 'federated-states-of-micronesia': ['FSM'], andorra: ['AND'], monaco: ['MCO'], liechtenstein: ['LIE'], 'san-marino': ['SMR'], brunei: ['BRN'], greenland: ['GRL', 1979], 'puerto-rico': ['PRI', 1949], 'korea-democratic-people-s-republic-of': ['PRK'], 'korea-republic-of': ['KOR'], 'republic-of-turkey': ['TUR'], 'ottoman-sultanate': ['TUR'], rhodesia: ['ZWE', 1965, 1979], macedonia: ['MKD'], byelarus: ['BLR'], 'chinese-warlords': ['CHN'], 'upper-volta': ['BFA'], tanzania: ['TZA'], 'somali-republic': ['SOM'], 'denmark-norway': ['DNK'], 'bosnia-herzegovina': ['BIH', 1992], 'japan-usa': ['JPN'], 'united-arab-republic': ['EGY'], congo: ['COG', 1960], imerina: ['MDG', 1800, 1897], 'merina-kingdom': ['MDG'], 'soviet-union': ['SUN'] };
const NEVER = new Set(['korea-usa', 'zanzibar', 'sultinate-of-zanzibar']);

// --- Asking Wikidata

const AGENT = { 'User-Agent': 'historical-game-data-builder/1.0' };
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));
async function pool(items, size, run) {
  const out = [];
  let index = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (index < items.length) { const at = index++; out[at] = await run(items[at]); } }));
  return out.flat();
}
async function ask(query) {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const response = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { ...AGENT, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: `query=${encodeURIComponent(query)}`, signal: AbortSignal.timeout(40_000) });
      if (response.ok) return (await response.json()).results.bindings.map(row => Object.fromEntries(Object.entries(row).map(([key, { value }]) => [key, value.replace(/^http:\/\/www\.wikidata\.org\/entity\//, '')])));
    } catch { /* tried again below */ }
    await new Promise(done => setTimeout(done, 2500 * attempt));
  }
  throw new Error(`Wikidata did not answer: ${query.slice(0, 120)}`);
}
const items = ids => ids.map(id => `wd:${id}`).join(' ');

async function fetchAll() {
  const isos = [...new Set([...Object.values(regions).map(([code]) => code), ...SMALL])].filter(code => /^[A-Z]{3}$/.test(code));
  const countries = await ask(`SELECT ?c ?iso WHERE { VALUES ?iso { ${isos.map(code => `"${code}"`).join(' ')} } ?c wdt:P298 ?iso }`);
  const codes = new Map([...countries.map(row => [row.c, row.iso]), ...Object.entries(GONE).map(([code, id]) => [id, code])]);
  const groups = chunk([...codes.keys()], 30);
  const direct = (await Promise.all([['P6', 'g'], ['P35', 's']].map(([property, role]) => pool(groups, 2, async ids =>
    (await ask(`SELECT ?c ?p ?s ?e WHERE { VALUES ?c { ${items(ids)} } ?c p:${property} ?st . ?st ps:${property} ?p . OPTIONAL { ?st pq:P580 ?s } OPTIONAL { ?st pq:P582 ?e } }`)).map(row => [codes.get(row.c), role, row.p, row.s, row.e]))))).flat();
  const offices = (await Promise.all([['P1313', 'g'], ['P1906', 's']].map(([property, role]) => pool(groups, 2, async ids =>
    (await ask(`SELECT ?c ?o WHERE { VALUES ?c { ${items(ids)} } ?c wdt:${property} ?o }`)).map(row => [codes.get(row.c), role, row.o]))))).flat();
  const officeIds = [...new Set([...offices.map(([, , id]) => id), ...Object.values(EXTRA).flat()])];
  const holders = await pool(chunk(officeIds, 10), 4, async ids =>
    (await ask(`SELECT ?o ?p ?s ?e WHERE { VALUES ?o { ${items(ids)} } ?st ps:P39 ?o . ?p p:P39 ?st . OPTIONAL { ?st pq:P580 ?s } OPTIONAL { ?st pq:P582 ?e } }`)).map(row => [row.o, row.p, row.s, row.e]));
  const elections = await pool(chunk(officeIds, 30), 4, async ids =>
    (await ask(`SELECT ?o ?p ?d WHERE { VALUES ?o { ${items(ids)} } ?x wdt:P541 ?o ; wdt:P726 ?p ; wdt:P585 ?d }`)).map(row => [row.o, row.p, row.d]));
  const people = {};
  const ids = [...new Set([...direct.map(row => row[2]), ...holders.map(row => row[1]), ...elections.map(row => row[1])])].filter(id => /^Q\d+$/.test(id));
  await pool(chunk(ids, 350), 4, async part => {
    for (const row of await ask(`SELECT ?p (SAMPLE(?le) AS ?l) (SAMPLE(?lm) AS ?m) (MIN(?b) AS ?born) (MIN(?d) AS ?died) (SAMPLE(?n) AS ?links) WHERE { VALUES ?p { ${items(part)} } OPTIONAL { ?p rdfs:label ?le FILTER(LANG(?le) = "en") } OPTIONAL { ?p rdfs:label ?lm FILTER(LANG(?lm) = "mul") } OPTIONAL { ?p wdt:P569 ?b } OPTIONAL { ?p wdt:P570 ?d } OPTIONAL { ?p wikibase:sitelinks ?n } } GROUP BY ?p`)) people[row.p] = { ...people[row.p], n: row.l ?? row.m, b: row.born, d: row.died, k: Number(row.links) };
    for (const row of await ask(`SELECT ?p ?l ?s WHERE { VALUES ?p { ${items(part)} } ?p p:P102 ?st . ?st ps:P102 ?y . ?y rdfs:label ?l FILTER(LANG(?l) = "en") OPTIONAL { ?st pq:P580 ?s } }`)) ((people[row.p] ??= {}).y ??= []).push([row.l, Number(row.s?.slice(0, 4)) || 0]);
    return [];
  });
  // People named by hand who never turned up under an office.
  const known = new Set(Object.values(people).filter(person => person.b || person.d).map(person => person.n));
  const missing = [...new Set(Object.values(MANUAL).flat().map(line => line.split(':')[0]))].filter(name => name !== '|' && !name.includes('@') && !known.has(name));
  for (const language of ['en', 'mul']) for (const names of chunk(missing, 60)) {
    for (const row of await ask(`SELECT ?l ?p ?b ?d ?n WHERE { VALUES ?l { ${names.map(name => `${JSON.stringify(name)}@${language}`).join(' ')} } { ?p rdfs:label ?l } UNION { ?p skos:altLabel ?l } ?p wdt:P31 wd:Q5 ; wdt:P569 ?b ; wikibase:sitelinks ?n . OPTIONAL { ?p wdt:P570 ?d } }`)) {
      const held = Object.entries(people).find(([, person]) => person.n === row.l && person.byName);
      if (held && held[1].k >= Number(row.n)) continue;
      if (held) delete people[held[0]];
      people[row.p] = { ...people[row.p], n: row.l, b: row.b, d: row.d, k: Number(row.n), byName: true };
    }
  }
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(new URL('answers.json', CACHE), JSON.stringify({ direct, offices, holders, elections, people }));
}
if (process.argv.includes('--fetch')) await fetchAll();

// --- Compiling

const { direct, offices, holders, elections, people: P } = JSON.parse(fs.readFileSync(new URL('answers.json', CACHE)));
const held = Map.groupBy(holders, ([office]) => office);
const isReal = id => Boolean(P[id]?.n && (P[id].b || P[id].d)); // Television presidents have no birthday.
const dayOf = text => { const match = /^\+?(-?\d+)-(\d\d)-(\d\d)/.exec(text ?? ''); return match ? Number(match[1]) * 10_000 + Math.max(1, Number(match[2])) * 100 + Math.max(1, Number(match[3])) : null; };
const yearOf = text => Math.trunc((dayOf(text) ?? 0) / 10_000);

const SKIP = new Set(['the', 'von', 'van', 'der', 'den', 'ibn', 'bin', 'sir', 'general', 'prince', 'king', 'sheikh', 'iii', 'dos', 'del', 'los']);
const wordsOf = text => (text ?? '').normalize('NFD').replace(/[\u0300-\u036f’'`ʻ.]/g, '').replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/đ/gi, 'd').replace(/ı/g, 'i').toLowerCase().split(/[^a-z]+/).filter(word => word.length > 2 && !SKIP.has(word));
function edits(a, b) {
  const grid = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j += 1) grid[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) grid[i][j] = Math.min(grid[i - 1][j] + 1, grid[i][j - 1] + 1, grid[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
  return grid[a.length][b.length];
}
const alike = (a, b) => a === b || (a.length > 4 && b.length > 4 && (a.startsWith(b.slice(0, 5)) || edits(a, b) <= 1 + (a.length > 7)));
function likeness(recorded, name) {
  const [a, b] = [wordsOf(recorded), wordsOf(name)];
  return a.length && b.length ? b.filter(word => a.some(other => alike(word, other))).length / b.length + (alike(a.at(-1), b.at(-1)) ? .5 : 0) : 0;
}

const HEAD = /king|queen|emperor|empress|shah|sultan|emir|amir|prince|pope|duke|tsar|monarch|supreme|head of state|^president(?! of the (council|gov))|ruler|chair|leader of|caudillo|khan/i;
const officesOf = code => ({
  g: offices.filter(([owner, role]) => role === 'g' && (FOLD[code] ?? [code]).includes(owner)).map(row => row[2]),
  s: offices.filter(([owner, role]) => role === 's' && (FOLD[code] ?? [code]).includes(owner)).map(row => row[2]),
  x: EXTRA[code] ?? [],
});

function tenuresOf(code) {
  const found = new Map();
  const add = (id, role, office, from, to) => {
    if (!from || !isReal(id) || (ONLY[code] && office !== ONLY[code])) return;
    const key = `${id}:${office}:${Math.floor(from / 100)}`;
    if (!found.has(key) || (!found.get(key).e && to)) found.set(key, { id, role, office, s: from, e: to });
  };
  for (const [role, list] of Object.entries(officesOf(code))) for (const office of new Set(list)) for (const [, id, from, to] of held.get(office) ?? []) add(id, role, office, dayOf(from), dayOf(to));
  for (const [owner, role, id, from, to] of direct) if ((FOLD[code] ?? [code]).includes(owner)) add(id, role, `direct-${role}`, dayOf(from), dayOf(to));
  const all = [...found.values()].sort((a, b) => a.s - b.s);
  for (const list of Map.groupBy(all, item => item.office).values()) list.forEach((item, index) => {
    const died = dayOf(P[item.id].d);
    item.e ||= list.slice(index + 1).find(other => other.s > item.s)?.s ?? died ?? OPEN;
    if (died && item.e > died) item.e = Math.max(died, item.s);
  });
  return all;
}

const labels = new Map();
for (const [id, person] of Object.entries(P)) if (isReal(id) && (P[labels.get(person.n)]?.k ?? -1) < (person.k || 0)) labels.set(person.n, id);
const unknown = new Set();
// Lays the hand-written list over what was found.
function byHand(code, rows) {
  const lines = (MANUAL[code] ?? []).map(line => { const [who, from] = line.split(':'); const [name, life] = who.split('@'); return { name, life, s: Number(from) }; });
  lines.slice(0, -1).forEach(({ name, life, s }, index) => {
    if (name === '|') return;
    const e = lines[index + 1].s;
    if (life) { const [born, died] = life.split('-'); P[`hand:${name}`] = { n: name, b: `${born}-01-01`, d: died && `${died}-12-31` }; }
    const id = life ? `hand:${name}` : labels.get(name);
    if (!id) unknown.add(name);
    const kept = rows.flatMap(row => row.e <= s || row.s >= e ? [row] : [...(row.s < s ? [{ ...row, e: s }] : []), ...(row.e > e ? [{ ...row, s: e }] : [])]);
    rows.splice(0, rows.length, ...[...kept, { ...(id ? { id } : { raw: name }), s, e }].sort((a, b) => a.s - b.s));
  });
}

const atlasFor = year => year >= 2020 ? catalog.at(-1) : catalog.findLast(entry => !entry.timeline && entry.year <= year);
function codeOf(name, year) {
  const key = countryNameKey(name);
  const entry = NEVER.has(key) ? null : NAMES[key] ?? regions[key];
  return entry && year >= (entry[1] ?? 0) && year <= (entry[2] ?? 3000) ? entry[0] : null;
}
const years = {};
const keys = {};
for (let year = 1800; year <= LAST_YEAR; year += 1) for (const region of atlasFor(year).nations) {
  const code = codeOf(region.historicalName, year);
  if (code) (years[code] ??= {})[year] ??= region;
}
for (const [key, entry] of [...Object.entries(regions), ...Object.entries(NAMES)]) if (!NEVER.has(key) && years[entry[0]]) keys[key] = entry;

const record = {};
const count = { matched: 0, named: 0, empty: 0 };
for (const [code, byYear] of Object.entries(years)) {
  const tenures = tenuresOf(code);
  const pool = [...new Set(Object.values(officesOf(code)).flat().flatMap(office => (held.get(office) ?? []).map(row => row[1])))].filter(isReal);
  const rows = [];
  const gaps = [];
  const officeIn = {};
  for (const year of Object.keys(byYear).map(Number)) {
    const { leaderTitle = '', historicalLeader } = profileFor(byYear[year], year);
    const recorded = !historicalLeader || ONLY[code] || /collective|short-lived/i.test(historicalLeader) ? null : historicalLeader;
    const [from, to] = [year * 10_000 + 101, (year + 1) * 10_000 + 101];
    const role = HEAD.test(leaderTitle) ? 's' : 'g';
    const active = tenures.filter(item => item.s <= from + 200 && item.e >= from);
    const best = (list, least) => list.map(item => [likeness(recorded, P[item.id].n) + (item.role === role ? .01 : 0), item]).filter(([value]) => value >= least).sort((a, b) => b[0] - a[0])[0]?.[1];
    const pick = recorded ? best(active, .5) ?? best(tenures.filter(item => item.s <= to && item.e >= from - 20_000), .9)
      : ONLY[code] ? active.at(-1) : active.filter(item => item.role === role).at(-1);
    if (pick) {
      officeIn[year] = pick.office;
      const same = tenures.filter(item => item.office === pick.office && item.s < to && item.e > from);
      rows.push(...(same.length ? same.map(item => ({ id: item.id, s: Math.max(item.s, from), e: item.e === OPEN && year === LAST_YEAR ? OPEN : Math.min(item.e, to) })) : [{ id: pick.id, s: from, e: to }]));
      count.matched += 1;
      continue;
    }
    if (!recorded) { gaps.push([year, from, to]); continue; }
    const id = pool.map(other => [likeness(recorded, P[other].n), other]).filter(([value, other]) => value >= 1 && (yearOf(P[other].b) || 0) <= year - 14 && (yearOf(P[other].d) || 3000) >= year - 1).sort((a, b) => b[0] - a[0])[0]?.[1];
    rows.push({ ...(id ? { id } : { raw: recorded }), s: from, e: to });
    count[id ? 'matched' : 'named'] += 1;
  }
  // Years without a record follow the office that counted before or after them.
  for (const [year, from, to] of gaps) {
    let office;
    for (let step = 1; step <= 25 && !office; step += 1) office = officeIn[year + step] ?? officeIn[year - step];
    const same = office ? tenures.filter(item => item.office === office && item.s < to && item.e > from) : [];
    rows.push(...same.map(item => ({ id: item.id, s: Math.max(item.s, from), e: item.e === OPEN && year === LAST_YEAR ? OPEN : Math.min(item.e, to) })));
    count[same.length ? 'matched' : 'empty'] += 1;
  }
  const out = [];
  for (const row of rows.sort((a, b) => a.s - b.s)) {
    const last = out.at(-1);
    if (last && last.id === row.id && last.raw === row.raw && row.s <= last.e + 10_000) last.e = Math.max(last.e, row.e);
    else { if (last && last.e > row.s) last.e = row.s; out.push({ ...row }); }
  }
  byHand(code, out);
  const days = ({ s, e }) => (Math.floor(e / 10_000) - Math.floor(s / 10_000)) * 365 + (Math.floor(e / 100) % 100 - Math.floor(s / 100) % 100) * 30 + e % 100 - s % 100;
  // Someone who only minded the chair for a few weeks is left out.
  record[code] = out.reduce((list, row) => {
    const last = list.at(-1);
    if (last && (days(row) < 21 || (last.id && last.id === row.id && row.s <= last.e + 100))) last.e = Math.max(last.e, row.e);
    else if (days(row) > 0) list.push(row);
    return list;
  }, []);
}

// --- Names as the game shows them

const ROYAL = /^(.*?\b(?:[IVX]+|the Great)) of [A-Z][\w\s-]*$/;
const NAMED = { 'Henry Temple': 'Lord Palmerston', 'Arthur Wellesley': 'Duke of Wellington', 'Robert Gascoyne-Cecil': 'Lord Salisbury', 'William Lamb': 'Lord Melbourne', 'Robert Jenkinson': 'Lord Liverpool', 'Charles Grey': 'Earl Grey', 'Edward Smith-Stanley': 'Lord Derby', 'Edward Geoffrey Stanley': 'Lord Derby', 'George Hamilton-Gordon': 'Lord Aberdeen', 'Archibald Primrose': 'Lord Rosebery', 'John Russell': 'Lord John Russell', 'F. J. Robinson': 'Lord Goderich', 'Frederick John Robinson': 'Lord Goderich', 'William Wyndham Grenville': 'Lord Grenville', 'William Cavendish-Bentinck': 'Duke of Portland', 'Saud of Saudi Arabia': 'King Saud', 'Faisal of Saudi Arabia': 'King Faisal', 'Khalid of Saudi Arabia': 'King Khalid', 'Abdullah of Saudi Arabia': 'King Abdullah', 'Salman of Saudi Arabia': 'King Salman', 'Napoleon': 'Napoleon Bonaparte', 'Franklin Delano Roosevelt': 'Franklin D. Roosevelt', 'Lázaro Cárdenas segundo': 'Lázaro Cárdenas', 'Salman bin Hamad': 'Salman bin Hamad Al Khalifa' };
const isPope = new Set((held.get(ONLY.VAT) ?? []).map(row => row[1]));
function shown(name, id) {
  let text = name.replace(/, (?!Jr|Sr).*$/, '').replace(/\s*\[[^\]]*\]|\s*\([^)]*\)|\s*"[^"]*"/g, ' ').replace(/\s+/g, ' ').trim();
  text = text.replace(ROYAL, '$1').replace(/^(General|Dr\.?|Prince|Viscount) (?=\S+ \S+ ?\S*)/, '');
  if (!id) text = text.split(' ').map(word => /^[A-ZÀ-Þ]{3,}$/.test(word) && !/^[IVX]+$/.test(word) ? word[0] + word.slice(1).toLowerCase() : word).join(' ');
  if (isPope.has(id) && !text.startsWith('Pope')) text = `Pope ${text}`;
  return NAMED[text] ?? NAMED[name] ?? text;
}
const partyOf = person => (person?.y ?? []).toSorted((a, b) => b[1] - a[1])[0]?.[0].replace(/\s*\([^)]*\)/, '') ?? 0;

const people = [];
const index = new Map();
const owner = new Map();
const parties = [];
function indexOf({ id, raw }) {
  const name = shown(raw ?? P[id].n, id);
  if (!index.has(name)) {
    const party = partyOf(P[id]);
    if (party && !parties.includes(party)) parties.push(party);
    index.set(name, people.length);
    people.push([name, yearOf(P[id]?.b) || 0, yearOf(P[id]?.d) || 0, party ? parties.indexOf(party) + 1 : 0]);
    owner.set(name, id);
  } else if (id && owner.get(name) !== id) {
    // Two people share this name, so neither one's dates can be used.
    const held = people[index.get(name)];
    [held[1], held[2]] = [0, held[2] && yearOf(P[id].d) ? Math.max(held[2], yearOf(P[id].d)) : 0];
  }
  return index.get(name);
}
const terms = Object.fromEntries(Object.entries(record).map(([code, rows]) => [code, rows.map(row => {
  const at = indexOf(row);
  // A name without dates that turns up after its owner died belongs to somebody else of that name.
  if (people[at][2] && Math.floor(row.s / 10_000) > people[at][2]) people[at][2] = Math.floor(row.e / 10_000);
  // Nobody governs before they are born: the match, or the birthday, is wrong, so neither date is kept.
  if (people[at][1] > Math.floor(row.s / 10_000) - (row.s > 19600000 ? 14 : 0)) people[at][1] = 0;
  return [at, row.s, row.e === OPEN ? 0 : row.e];
})]));

// People who stood for the office that counts, the best known of each decade.
const rivals = {};
for (const code of Object.keys(record)) {
  const own = new Set(Object.values(officesOf(code)).flat());
  const seen = new Map();
  for (const [office, id, on] of elections) {
    if (!own.has(office) || !isReal(id) || !(P[id].k >= 15) || !P[id].b || P[id].n === 'David Duke') continue;
    const key = `${id}:${Math.floor(yearOf(on) / 10)}`;
    if (!seen.has(key) || seen.get(key).year < yearOf(on)) seen.set(key, { id, year: yearOf(on), k: P[id].k });
  }
  const list = [...Map.groupBy([...seen.values()].filter(item => item.year >= 1800), item => Math.floor(item.year / 10)).values()].flatMap(group => group.sort((a, b) => b.k - a.k).slice(0, 8)).sort((a, b) => a.year - b.year);
  if (list.length) rivals[code] = list.map(item => [indexOf(item), item.year]);
}

fs.writeFileSync(new URL('src/leaders-record.json', ROOT), `${JSON.stringify({ source: 'Wikidata (CC0)', asOf: TODAY, keys, parties, people, terms, rivals })}\n`);
console.log(`${Object.keys(terms).length} countries, ${people.length} people, ${Object.values(rivals).flat().length} rivals. Country-years: ${count.matched} dated, ${count.named} by name only, ${count.empty} empty.${unknown.size ? ` Not found: ${[...unknown].join(', ')}.` : ''}`);
