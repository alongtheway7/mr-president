import history from './historical-relations.json' with { type: 'json' };
import partyHistory from '../public/data/ruling-parties.json' with { type: 'json' };
import { gameTimeAt } from './clock.mjs';

const chronologyVersion = 2;
const aliases = {
  'united-states': 'USA', 'united-states-of-america': 'USA',
  'united-kingdom-of-great-britain-and-ireland': 'GBR',
  ussr: 'RUS', 'russian-empire': 'RUS', 'west-germany': 'DEU', 'east-germany': 'DDR',
  'korea-republic-of': 'KOR', 'korea-democratic-people-s-republic-of': 'PRK',
};
const natoAccessions = {
  BEL: 1949, CAN: 1949, DNK: 1949, FRA: 1949, ISL: 1949, ITA: 1949, LUX: 1949, NLD: 1949, NOR: 1949,
  PRT: 1949, GBR: 1949, USA: 1949, GRC: 1952, TUR: 1952, DEU: 1955, ESP: 1982, CZE: 1999, HUN: 1999,
  POL: 1999, BGR: 2004, EST: 2004, LVA: 2004, LTU: 2004, ROU: 2004, SVK: 2004, SVN: 2004, ALB: 2009,
  HRV: 2009, MNE: 2017, MKD: 2020, FIN: 2023, SWE: 2024,
};
const historicalSources = {
  ATOP: 'ATOP documented mutual-defense pact',
  COW: 'Correlates of War documented mutual-defense pact',
};
const modernPacts = [
  ['AUS', 'USA', 1952, 'ANZUS treaty'],
  ['KOR', 'USA', 1954, 'U.S.–Republic of Korea Mutual Defense Treaty'],
  ['JPN', 'USA', 1960, 'U.S.–Japan Security Treaty'],
  ['PHL', 'USA', 1952, 'U.S.–Philippines Mutual Defense Treaty'],
];

function stateIds(world) {
  const states = new Map();
  for (const nation of Object.values(world.nations)) {
    const code = nation.isoA3 || aliases[nation.id] || partyHistory.regions[nation.id];
    const rank = nation.isoA3 ? 3 : aliases[nation.id] ? 2 : 1;
    if (code && rank > (states.get(code)?.rank ?? 0)) states.set(code, { id: nation.id, rank });
  }
  return states;
}

export function updateHistoricalDiplomacy(world, now) {
  if (!world) return false;
  const year = new Date(gameTimeAt(world, now)).getUTCFullYear();
  if (!Number.isFinite(year) || (world.historicalDiplomacyYear === year && world.historicalDiplomacyVersion === chronologyVersion)) return false;
  const states = stateIds(world);
  const defaults = {};
  const add = (first, second, status, basis, sinceYear) => {
    const a = states.get(first)?.id;
    const b = states.get(second)?.id;
    if (!a || !b || a === b) return;
    const countries = [a, b].sort();
    defaults[countries.join('|')] = { countries, status, historical: basis, sinceYear };
  };
  for (const [a, b, start, end] of history.rivals) {
    if (year >= start && year <= end) add(a, b, 'rival', 'Correlates of War documented armed dispute');
  }
  const nato = Object.keys(natoAccessions).filter(code => natoAccessions[code] <= year);
  if (year >= 2022) {
    for (const member of nato) add(member, 'RUS', 'rival', 'NATO 2022 Strategic Concept');
    add('UKR', 'RUS', 'rival', 'UN General Assembly resolution ES-11/1');
  }
  for (const [a, b, start, end, source] of history.allies) {
    if (year >= start && year <= end) add(a, b, 'allied', historicalSources[source], start);
  }
  for (const [a, b, start, name] of modernPacts) {
    if (year >= start) add(a, b, 'allied', name, start);
  }
  for (const [members, treaty] of [[nato, 'North Atlantic Treaty'], [
    year >= 2002 ? ['ARM', 'BLR', 'KAZ', 'KGZ', 'RUS', 'TJK'] : [], 'Collective Security Treaty Organization',
  ]]) {
    for (const [index, member] of members.entries()) {
      for (const ally of members.slice(index + 1)) {
        const sinceYear = members === nato ? Math.max(natoAccessions[member], natoAccessions[ally]) : 2002;
        add(member, ally, 'allied', treaty, sinceYear);
      }
    }
  }

  // A historical baseline must never put opposing sides of a live campaign in an alliance.
  for (const war of world.wars) {
    if (war.status === 'ended') continue;
    for (const attacker of war.attackers) {
      for (const defender of war.defenders) {
        const key = [attacker, defender].sort().join('|');
        if (defaults[key]?.status === 'allied') delete defaults[key];
      }
    }
  }
  for (const [key, prior] of Object.entries(world.relations)) {
    if (prior.historical && !Object.hasOwn(defaults, key)) delete world.relations[key];
  }
  for (const [key, next] of Object.entries(defaults)) {
    const prior = world.relations[key];
    if (world.relationOverrides?.[key] || (prior && !prior.historical)) continue;
    const ongoingAlliance = prior?.status === 'allied' && next.status === 'allied';
    world.relations[key] = { ...next, since: prior?.since ?? now };
    if (ongoingAlliance && prior.goodwill !== undefined) world.relations[key].goodwill = prior.goodwill;
  }
  world.historicalDiplomacyYear = year;
  world.historicalDiplomacyVersion = chronologyVersion;
  return true;
}
