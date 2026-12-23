// Countries that are born, and countries that become one.
import { distanceBetween, landOf } from '../borders.mjs';
import { landGeometry, landPlaces } from '../battle-places.mjs';
import { initDomestic, isRunnable } from '../domestic.mjs';
import { inventLeader, inventTraits } from '../leaders.mjs';
import { chance, pick, seedOf } from '../seeded.mjs';

const pairKey = (a, b) => [a, b].sort().join('|');
export const free = (world, nation) => nation?.life && isRunnable(nation) && !nation.owner && !nation.occupiedBy &&
  !world.wars.some(war => war.status !== 'ended' && [...war.attackers, ...war.defenders].includes(nation.id));
const pieces = parts => parts.flatMap(([base, sectors]) => sectors.map(sector => [base, sector]));
const gather = list => {
  const parts = new Map();
  for (const [base, sector] of list) parts.set(base, [...(parts.get(base) ?? []), sector].sort((a, b) => a - b));
  return [...parts];
};

function settleLand(world, changes) {
  world.lands = { ...world.lands, ...changes };
  world.landVersion = (world.landVersion ?? 0) + 1;
  // Tells one arrangement of the land from any other, including one that was worked out and then thrown away.
  world.landKey = `${world.landVersion}-${seedOf(JSON.stringify(world.lands)).toString(36)}`;
}

// How many countries can still be cut from this one.
export const divisible = (world, nation) => (landGeometry(world, nation.id)?.seeds.length ?? 0) >= 2;

const DIRECTION = /^(north|south|east|west|central)[a-z-]*/i;
function nameOf(world, parent, names, city, roll) {
  const taken = new Set(Object.values(world.nations).map(nation => nation.name));
  const direction = names.map(name => name.match(DIRECTION)?.[0]).find(Boolean);
  const cap = text => text.replace(/^./, letter => letter.toUpperCase());
  const options = [direction && `${cap(direction.toLowerCase())} ${parent.name}`, city && `Free State of ${city}`, city && `${city} Republic`, `New ${parent.name}`].filter(Boolean);
  const first = pick(options, roll);
  return [first, ...options, ...options.map(option => `${option} (${(world.landVersion ?? 0) + 1})`)].find(option => !taken.has(option));
}

// Splits some of its land away. Returns the new country, or null when it cannot be done.
export function divideNation(world, parent, now) {
  const geometry = landGeometry(world, parent.id);
  if (!geometry || geometry.seeds.length < 2 || !free(world, parent)) return null;
  const parts = landOf(world, parent.id, geometry.seeds.length);
  const all = pieces(parts);
  const places = landPlaces(world, parent.id);
  const people = all.map((_, index) => (places[index] ?? []).reduce((sum, place) => sum + (place[3] || 0), 0) + 1);
  const heart = people.indexOf(Math.max(...people));
  const roll = chance(`${world.id}:divide:${parent.id}:${world.landVersion ?? 0}`);
  let leaving;
  let returning = null;
  if (parts.length > 1) {
    // A union comes apart along its old seam, and the country it swallowed gets its name back.
    const [base] = parts.find(([id]) => world.nations[id]?.gone === parent.id) ?? parts.find(([id]) => id !== all[heart][0]) ?? parts[1];
    leaving = all.map((piece, index) => [piece, index]).filter(([[id]]) => id === base).map(([, index]) => index);
    if (world.nations[base]?.gone) returning = world.nations[base];
  } else {
    const order = all.map((_, index) => index).filter(index => index !== heart).sort((a, b) => distanceBetween(geometry.seeds[b], geometry.seeds[heart]) - distanceBetween(geometry.seeds[a], geometry.seeds[heart]));
    const first = order[Math.floor(roll * Math.min(order.length, 2))];
    const size = all.length > 8 ? Math.round(all.length * (.16 + roll * .16)) : all.length >= 4 && roll > .45 ? 2 : 1;
    leaving = [first, ...order.filter(index => index !== first).sort((a, b) => distanceBetween(geometry.seeds[a], geometry.seeds[first]) - distanceBetween(geometry.seeds[b], geometry.seeds[first]))].slice(0, Math.min(size, all.length - 1));
  }
  return carve(world, parent, leaving, now, { returning, seam: parts.length === 2 });
}

// Makes a country of some of another's land. History and gods both use this. `made` may give an id, name, leader, traits,
// government and share of the people.
export function carve(world, parent, leaving, now, { returning = null, seam = false, ...made } = {}) {
  const geometry = landGeometry(world, parent.id);
  const all = pieces(landOf(world, parent.id, geometry.seeds.length));
  const places = landPlaces(world, parent.id);
  const people = all.map((_, index) => (places[index] ?? []).reduce((sum, place) => sum + (place[3] || 0), 0) + 1);
  const roll = chance(`${world.id}:divide:${parent.id}:${world.landVersion ?? 0}`);
  const gone = new Set(leaving);
  const share = made.share ?? Math.min(.6, Math.max(.05, (leaving.reduce((sum, index) => sum + people[index], 0) / people.reduce((sum, value) => sum + value, 0) + leaving.length / all.length) / 2));
  const id = returning?.id ?? (made.id && !world.nations[made.id]?.life ? made.id : null) ?? `born-${(world.born = (world.born ?? 0) + 1)}`;
  const city = leaving.flatMap(index => places[index] ?? []).sort((a, b) => (b[3] || 0) - (a[3] || 0))[0]?.[0];
  const seeds = leaving.map(index => geometry.seeds[index]);
  const child = structuredClone(parent);
  for (const key of ['boosts', 'marks', 'sways', 'ward', 'dilemma', 'dilemmaNextAt', 'dilemmaLog', 'territoryHoldings', 'puppetOf', 'termLog', 'lastElection', 'religionPolicy', 'line', 'past']) delete child[key];
  const name = made.name ?? returning?.formerName ?? nameOf(world, parent, leaving.map(index => geometry.names[index]), city, chance(`${world.id}:name:${id}:${world.landVersion ?? 0}`));
  Object.assign(child, initDomestic({ ...child, income: Math.round(parent.income * share) }, now), {
    id, name, historicalName: name, startingName: null, isoA3: returning?.isoA3 ?? null, historicalLeader: null, historicalEvidence: returning?.historicalEvidence ?? { religion: null, civicBeliefs: null },
    historicalNotes: `Broke away from ${parent.name}.`, partySource: null, owner: null, lastSeen: 0,
    centroid: [seeds.reduce((sum, seed) => sum + seed[0], 0) / seeds.length, seeds.reduce((sum, seed) => sum + seed[1], 0) / seeds.length].map(value => Math.round(value * 100) / 100),
    neighbors: [...new Set([parent.id, ...(parent.neighbors ?? [])])], population: Math.round((parent.population ?? 0) * share), income: Math.round(parent.income * share), treasury: Math.round((parent.treasury ?? 0) * share), religionPolicy: null,
  });
  child.party = child.parties?.find(party => party !== parent.party) ?? child.party;
  child.leader = made.leader ?? inventLeader(child, `${world.id}:${id}:${world.landVersion ?? 0}`);
  child.life = { ...structuredClone(parent.life), traits: made.traits ?? inventTraits(`${world.id}:${id}:${world.landVersion ?? 0}`), since: now, stability: 46, prosperity: Math.max(20, parent.life.prosperity - 6), base: Math.max(26, Math.min(76, parent.life.base + Math.round((roll - .5) * 24))), bornAt: now };
  for (const key of ['lean', 'movement', 'former', 'occupiedAt', 'real', 'spared']) delete child.life[key];
  scale(child.militaryPool, share);
  scale(parent.militaryPool, 1 - share * .8);
  parent.population = Math.round((parent.population ?? 0) * (1 - share));
  parent.income = Math.round(parent.income * (1 - share * .8));
  delete parent.territoryHoldings;
  delete child.occupiedBy;
  delete child.gone;
  delete child.shield;
  if (returning && seam && parent.formerName) { parent.name = parent.formerName; delete parent.formerName; }
  world.nations[id] = child;
  settleLand(world, { [id]: gather(leaving.map(index => all[index])), [parent.id]: gather(all.filter((_, index) => !gone.has(index))) });
  return child;
}

// Hands land from one country to another, with the people who live there.
export function cede(world, from, to, sectors) {
  const all = pieces(landOf(world, from.id, landGeometry(world, from.id).seeds.length));
  const gone = new Set(sectors);
  if (!gone.size || gone.size >= all.length) return false;
  const held = pieces(landOf(world, to.id, landGeometry(world, to.id)?.seeds.length ?? 0));
  const moved = Math.round((from.population ?? 0) * Math.min(.5, gone.size / all.length * .6));
  from.population -= moved;
  to.population = (to.population ?? 0) + moved;
  for (const nation of [from, to]) delete nation.territoryHoldings;
  from.neighbors = [...new Set([...(from.neighbors ?? []), to.id])];
  settleLand(world, { [to.id]: gather([...held, ...all.filter((_, index) => gone.has(index))]), [from.id]: gather(all.filter((_, index) => !gone.has(index))) });
  return true;
}

function scale(pool, share) {
  for (const group of ['baseline', 'available']) for (const key of Object.keys(pool?.[group] ?? {})) pool[group][key] = Math.max(0, Math.round(pool[group][key] * share * 100) / 100);
}

// Joins two countries. The first keeps its place in the world; the second lives on only as land. Returns the new name.
export function uniteNations(world, one, two, name) {
  if (!free(world, one) || !free(world, two) || one === two) return null;
  const count = id => landGeometry(world, id)?.seeds.length ?? 0;
  if (!count(one.id) || !count(two.id)) return null;
  const parts = gather([...pieces(landOf(world, one.id, count(one.id))), ...pieces(landOf(world, two.id, count(two.id)))]);
  const total = (one.population ?? 0) + (two.population ?? 0);
  const weigh = (a, b) => total ? (a * (one.population ?? 0) + b * (two.population ?? 0)) / total : a;
  for (const key of ['happiness', 'approval', 'techLevel']) one[key] = weigh(one[key], two[key]);
  for (const key of ['prosperity', 'stability']) one.life[key] = weigh(one.life[key], two.life[key]);
  const shares = {};
  for (const side of [one, two]) for (const [id, share] of Object.entries(side.life.faith?.shares ?? {})) shares[id] = (shares[id] ?? 0) + share * (total ? (side.population ?? 0) / total : .5);
  if (one.life.faith) Object.assign(one.life.faith, { shares, roots: { ...shares }, top: Object.entries(shares).sort((a, b) => b[1] - a[1])[0]?.[0] ?? one.life.faith.top });
  if (one.life.pride && two.life.pride) one.life.pride.level = weigh(one.life.pride.level, two.life.pride.level);
  for (const group of ['baseline', 'available']) for (const key of Object.keys(one.militaryPool?.[group] ?? {})) one.militaryPool[group][key] += two.militaryPool?.[group]?.[key] ?? 0;
  for (const key of ['income', 'treasury', 'economyBasis']) one[key] = Math.round((one[key] ?? 0) + (two[key] ?? 0));
  one.population = total;
  one.neighbors = [...new Set([...(one.neighbors ?? []), ...(two.neighbors ?? [])])].filter(id => id !== one.id && id !== two.id);
  one.formerName ??= one.name;
  two.formerName = two.name;
  const joined = name ?? `${one.name}–${two.name} Union`;
  one.name = joined.length > 48 ? `Union of ${one.name}` : joined;
  delete one.territoryHoldings;
  // What pointed at the second country now points at the first.
  for (const nation of Object.values(world.nations)) {
    if (nation.occupiedBy === two.id) nation.occupiedBy = one.id;
    if (nation.puppetOf === two.id) nation.puppetOf = one.id;
    if (nation.territoryHoldings) nation.territoryHoldings = nation.territoryHoldings.map(id => id === two.id ? one.id : id);
  }
  for (const [key, entry] of Object.entries(world.relations)) {
    if (!entry.countries.includes(two.id)) continue;
    delete world.relations[key];
    const other = entry.countries.find(id => id !== two.id);
    const next = pairKey(one.id, other);
    if (other !== one.id && !world.relations[next] && !entry.historical) world.relations[next] = { ...entry, countries: [one.id, other].sort(), ...(entry.rivalBy ? { rivalBy: entry.rivalBy.map(id => id === two.id ? one.id : id) } : {}) };
  }
  for (const list of ['economicPacts', 'sanctions', 'reparations', 'dmzs', 'treaties', 'coalitions']) for (const key of Object.keys(world[list] ?? {})) if (key === two.id || key.split('|').includes(two.id)) delete world[list][key];
  const { watcher } = world;
  if (watcher) {
    for (const god of [watcher.god, ...watcher.rivals]) {
      if (god.temples) god.temples = god.temples.filter(temple => temple.nation !== two.id || !god.temples.some(other => other.nation === one.id)).map(temple => temple.nation === two.id ? { ...temple, nation: one.id } : temple);
      const held = god.favourites.find(item => item.nation === two.id);
      if (!held) continue;
      if (god.favourites.some(item => item.nation === one.id)) god.favourites = god.favourites.filter(item => item !== held);
      else held.nation = one.id;
    }
    for (const [god, value] of Object.entries(watcher.devotion[two.id] ?? {})) (watcher.devotion[one.id] ??= {})[god] = Math.max(watcher.devotion[one.id][god] ?? 0, value);
    delete watcher.devotion[two.id];
  }
  if (world.gayest?.nation === two.id) world.gayest.nation = one.id;
  for (const plague of Object.keys(two.life.sick ?? {})) (one.life.sick ??= {})[plague] ??= two.life.sick[plague];
  Object.assign(two, { gone: one.id, population: 0, owner: null });
  for (const key of ['life', 'marks', 'boosts', 'sways', 'ward', 'territoryHoldings', 'occupiedBy', 'puppetOf']) delete two[key];
  if (world.trends) delete world.trends[two.id];
  settleLand(world, { [one.id]: parts, [two.id]: [] });
  return one.name;
}
