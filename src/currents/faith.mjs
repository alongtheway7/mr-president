// What people believe, and how it moves. Shares of the population shift with waves of conversion that cross borders,
// and pull slowly back toward what a country has long believed, so that the world keeps its variety.
//
// nation.life.faith = { shares: { id: percent }, roots: { id: percent }, estimated, wave: { faith, strength, event, god }, rest, top }
// world.newFaith = { name }   a faith that did not exist before this world began
import { GAME_DAY, setMark } from '../events.mjs';
import { neighboursOf } from '../geography.mjs';
import { hasTrait, regionOf } from '../leaders.mjs';
import { chance, pick } from '../seeded.mjs';

// The historical tables are too large for a browser, so ../world.mjs hands them over on the server.
let profileFor = () => null;
export const useProfiles = lookup => { profileFor = lookup; };

export const FAITHS = {
  christianity: 'Christianity', islam: 'Islam', hinduism: 'Hinduism', buddhism: 'Buddhism', judaism: 'Judaism', traditional: 'Traditional faiths', none: 'No religion', newfaith: 'A new faith',
};
const NEW_NAMES = ['the Quiet Flame', 'the Ninth Dawn', 'the Salt Path', 'the Lantern Way', 'the Open Hand', 'the House of Rain'];
const FADES = .93;
const RESTS = 500 * GAME_DAY;
const LEAST = .15;

const round = value => Math.round(value * 10) / 10;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const faithName = (world, id) => id === 'newfaith' ? world.newFaith?.name ?? 'a new faith' : FAITHS[id] ?? id;

const KNOWN = [[/islam|muslim/i, 'islam'], [/christ|catholic|orthodox|protestant|anglican|church/i, 'christianity'], [/hindu/i, 'hinduism'], [/buddh/i, 'buddhism'], [/juda|jew/i, 'judaism'],
  [/unaffiliated|secular|atheis/i, 'none'], [/shinto|tradition|folk|dao|syncretic|confuc|indigenous|sikh|jain|other religion/i, 'traditional']];
const faithIn = text => KNOWN.find(([pattern]) => pattern.test(text))?.[1];

function normal(shares) {
  const entries = Object.entries(shares).filter(([, value]) => value > .05);
  const total = entries.reduce((sum, [, value]) => sum + value, 0) || 1;
  return Object.fromEntries(entries.map(([id, value]) => [id, round(value / total * 100)]));
}
export const topFaith = shares => Object.entries(shares).sort((a, b) => b[1] - a[1])[0] ?? ['none', 100];

function fromRecord(record) {
  if (!record?.communities?.length) return null;
  const ids = [...new Set([record.status === 'majority' ? faithIn(record.majority) : null, ...record.communities.map(faithIn)].filter(Boolean))];
  if (!ids.length) return null;
  const first = Number.isFinite(record.majorityShare) ? record.majorityShare : record.status === 'mixed' ? 46 : 64;
  const shares = { [ids[0]]: first };
  // The records name the other communities in order of size, without saying how large each is.
  const rest = ids.slice(1);
  const weight = rest.reduce((sum, _, index) => sum + .5 ** index, 0) || 1;
  rest.forEach((id, index) => { shares[id] = (100 - first) * .5 ** index / weight; });
  return normal(shares);
}

function fromPlace(nation) {
  const [lon, lat] = nation.centroid ?? [0, 0];
  switch (regionOf(nation)) {
    case 'Middle East': return { islam: 88, christianity: 8, judaism: 4 };
    case 'Africa': return lat > 9 ? { islam: 58, traditional: 32, christianity: 10 } : { traditional: 58, christianity: 32, islam: 10 };
    case 'South Asia': return lon < 72 || (lon > 88 && lat < 27 && lat > 20) ? { islam: 80, hinduism: 17, buddhism: 3 } : lon > 79 && lat < 10 ? { buddhism: 68, hinduism: 20, islam: 12 } : { hinduism: 74, islam: 20, traditional: 6 };
    case 'East Asia': return lat < 7 && lon > 94 && lon < 141 ? { islam: 72, traditional: 18, christianity: 10 } : lon > 116 && lon < 128 && lat < 20 ? { christianity: 82, islam: 8, traditional: 10 } : { traditional: 52, buddhism: 42, christianity: 6 };
    case 'Steppe': return lat > 50 ? { christianity: 78, islam: 12, traditional: 10 } : lon > 87 ? { buddhism: 60, traditional: 40 } : { islam: 82, christianity: 14, traditional: 4 };
    default: return { christianity: 90, traditional: 6, judaism: 1, none: 3 };
  }
}

export function seedFaith(world, nation) {
  const own = fromRecord(nation.historicalEvidence?.religion);
  let shares = own;
  if (!shares) {
    // No record for the time: start from what is known of the same place today, before most people left religion.
    const modern = fromRecord(profileFor(nation, 2020).historicalEvidence?.religion);
    if (modern) shares = normal({ ...modern, none: (modern.none ?? 0) * (world.startYear < 1950 ? .1 : .5) });
  }
  shares ??= normal(fromPlace(nation));
  nation.life.faith = { shares, roots: { ...shares }, ...(own ? {} : { estimated: true }), top: topFaith(shares)[0] };
}

const known = (world, id) => id === 'newfaith' ? (world.newFaith ??= { name: pick(NEW_NAMES, chance(`${world.id}:newfaith`)) }) : FAITHS[id];

// Starts a wave of conversion. A stronger one already under way is left alone.
export function beginWave(world, nation, faith, strength, event, god) {
  known(world, faith);
  const held = nation.life.faith;
  if (!held || (held.wave && held.wave.strength >= strength && held.wave.faith !== faith)) return false;
  held.wave = { faith, strength: Math.max(strength, held.wave?.faith === faith ? held.wave.strength : 0), event: event?.id ?? held.wave?.event ?? null, ...(god ? { god } : {}) };
  return true;
}

// The faith a preacher here would most likely bring.
export function likelyFaith(world, nation, roll) {
  const { shares } = nation.life.faith;
  const [top] = topFaith(shares);
  const around = neighboursOf(world, nation).map(other => other.life?.faith?.top).filter(id => id && id !== top);
  const minorities = Object.keys(shares).filter(id => id !== top);
  if (roll < .18) return 'newfaith';
  return pick([...around, ...minorities, 'none'], (roll - .18) / .82);
}

function flip(world, nation, from, to, now, real, emit) {
  const { wave } = nation.life.faith;
  const [name, old] = [faithName(world, to), faithName(world, from)];
  const message = to === 'none' ? `Most people in ${nation.name} no longer follow any religion.` : `${name[0].toUpperCase()}${name.slice(1)} is now the largest faith in ${nation.name}.`;
  const event = emit('faith', message, { type: 'conversion', level: (nation.population ?? 0) > 3e7 ? 'headline' : 'story', nations: [nation.id], at: real,
    why: from === 'none' ? 'Few people believed in anything before.' : `${old[0].toUpperCase()}${old.slice(1)} had been the largest until now.`, causes: wave?.event ? [wave.event] : [], tags: ['newfaith'] });
  setMark(nation, 'newfaith', 200, now, event);
  if (wave && event) wave.event = event.id;
}

// How many countries follow each faith. Taken once a day.
export function countFaiths(world) {
  const led = {};
  let all = 0;
  for (const nation of Object.values(world.nations)) {
    const top = nation.life?.faith?.top;
    if (!top) continue;
    all += 1;
    led[top] = (led[top] ?? 0) + 1;
  }
  world.currents.faiths ??= { ...led };
  // The more a faith has won since the world began, the harder the rest hold on to their own.
  return faith => clamp(1 - Math.max(0, (led[faith] ?? 0) - (world.currents.faiths[faith] ?? 0)) / Math.max(1, all) * 5, .08, 1);
}

// Once every ten game days for each country.
export function reviewFaith(world, nation, day, now, real, emit, welcome = () => 1) {
  if (!nation.life.faith) seedFaith(world, nation);
  const held = nation.life.faith;
  const { shares, roots, wave } = held;
  for (const id of new Set([...Object.keys(shares), ...Object.keys(roots)])) {
    const gap = (roots[id] ?? 0) - (shares[id] ?? 0);
    shares[id] = (shares[id] ?? 0) + gap * .009;
    roots[id] = (roots[id] ?? 0) - gap * .007;
  }
  if (wave) {
    const resisted = wave.strength * (hasTrait(nation, 'pious') && held.top !== wave.faith ? .7 : 1) * clamp(1.25 - (nation.beliefs?.tradition ?? 50) / 200, .7, 1.2) * (.35 + .65 * welcome(wave.faith));
    const moved = Math.min(resisted, 100 - (shares[wave.faith] ?? 0));
    const others = 100 - (shares[wave.faith] ?? 0) || 1;
    for (const id of Object.keys(shares)) if (id !== wave.faith) shares[id] -= shares[id] / others * moved;
    shares[wave.faith] = (shares[wave.faith] ?? 0) + moved;
    // Word travels. Each border takes something out of it.
    for (const other of neighboursOf(world, nation)) {
      const theirs = other.life?.faith;
      if (!theirs || theirs.wave || theirs.top === wave.faith || (theirs.rest ?? 0) > now || other.owner || wave.strength < .8) continue;
      if (chance(`${world.id}:word:${nation.id}:${other.id}:${day}`) >= wave.strength * .035 * welcome(wave.faith)) continue;
      const event = emit('faith', `${wave.faith === 'none' ? 'Doubt' : `Word of ${faithName(world, wave.faith)}`} crosses from ${nation.name} into ${other.name}.`,
        { type: 'faith-spreads', level: wave.strength > 2 ? 'story' : 'murmur', nations: [other.id, nation.id], at: real, causes: wave.event ? [wave.event] : [], why: `Many in ${nation.name} already believe.` });
      beginWave(world, other, wave.faith, wave.strength * .74, event, wave.god);
    }
    wave.strength *= FADES;
    if (wave.strength < LEAST) { delete held.wave; held.rest = now + RESTS; }
  }
  held.shares = normal(shares);
  held.roots = normal(roots);
  const [top, share] = topFaith(held.shares);
  // A change of the largest faith counts once it is clear.
  if (top !== held.top && share > (held.shares[held.top] ?? 0) + 3) {
    flip(world, nation, held.top, top, now, real, emit);
    held.top = top;
  }
}

export const majorityOf = nation => {
  const held = nation?.life?.faith;
  if (!held) return null;
  const [id, share] = topFaith(held.shares);
  return share > 50 && id !== 'none' ? id : null;
};
// The older rules know state religions by these names.
export const STATE_NAMES = { christianity: 'Christianity', islam: 'Islam', hinduism: 'Hinduism', buddhism: 'Buddhism', judaism: 'Judaism', traditional: 'Indigenous traditions', newfaith: 'A new faith', none: 'Secular government' };
