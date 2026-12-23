// How openly and joyfully a country is queer, from hidden to the gayest nation on Earth. It spreads like good news.
//
// nation.life.pride = { level, roots, wave: { strength, event, god }, told, rest }
import { setBoost } from '../boosts.mjs';
import { GAME_DAY, setMark } from '../events.mjs';
import { neighboursOf } from '../geography.mjs';
import { hasTrait } from '../leaders.mjs';
import { chance } from '../seeded.mjs';

const FADES = .94;
const RESTS = 400 * GAME_DAY;
const clamp = (value, low = 0, high = 100) => Math.max(low, Math.min(high, value));

export function seedPride(world, nation, year = world.startYear) {
  const { liberty = 50, equality = 50, tradition = 50 } = nation.beliefs ?? {};
  const age = year < 1969 ? .3 : year < 1990 ? .55 : year < 2010 ? .8 : 1;
  const level = Math.round(clamp((liberty * .5 + equality * .35 + (100 - tradition) * .35 - 12 + (chance(`${world.id}:pride:${nation.id}`) - .5) * 36) * age, 2, 82));
  nation.life.pride = { level, roots: level, told: level >= 60 ? 2 : level >= 40 ? 1 : 0 };
}

export function beginPride(world, nation, strength, event, god) {
  if (!nation.life.pride) seedPride(world, nation);
  const held = nation.life.pride;
  if (held.wave?.strength >= strength) return false;
  held.wave = { strength, event: event?.id ?? held.wave?.event ?? null, ...(god ? { god } : {}) };
  return true;
}
export const resistsPride = nation => hasTrait(nation, 'pious') || hasTrait(nation, 'paranoid') || (!nation.democratic && (nation.beliefs?.tradition ?? 50) > 60);

const shift = (nation, { happiness = 0, stability = 0, prosperity = 0, approval = 0 }) => {
  nation.happiness = clamp(nation.happiness + happiness);
  nation.approval = clamp(nation.approval + approval);
  nation.life.stability = clamp(nation.life.stability + stability);
  nation.life.prosperity = clamp(nation.life.prosperity + prosperity, 2, 98);
};

// What a country does when it gets there, once each.
const STEPS = [
  { at: 40, run: nation => (shift(nation, { happiness: 4 }), [`${nation.name} throws its first great Pride. The rain does not stop anyone.`, 'story']) },
  { at: 60, run: nation => {
    if (nation.beliefs) { nation.beliefs.equality = clamp(nation.beliefs.equality + 6); nation.beliefs.liberty = clamp(nation.beliefs.liberty + 4); }
    shift(nation, { happiness: 6, stability: 3 });
    return [`${nation.name} opens marriage to everyone. Florists report a national shortage.`, 'headline'];
  } },
  { at: 75, run: (nation, now) => {
    shift(nation, { prosperity: 9, happiness: 5 });
    setBoost(nation, 'pride', { happiness: 5, income: .05 }, { until: now + 900 * GAME_DAY, label: 'The place to be' });
    return [`Everyone wants a holiday in ${nation.name}. Its hotels, songs and jackets are the envy of the world.`, 'story', ['boom']];
  } },
  { at: 90, run: nation => {
    if (!hasTrait(nation, 'beloved')) nation.life.traits = ['beloved', nation.life.traits.find(id => !['corrupt', 'paranoid'].includes(id)) ?? 'reformer'];
    shift(nation, { approval: 14, happiness: 4 });
    if (nation.life.real) return [`${nation.leader} of ${nation.name} leads the parade in a white suit, and is adored.`, 'headline'];
    return [`${nation.leader} of ${nation.name} comes out in a white suit, on live radio, and is adored.`, 'headline'];
  } },
];
const TITLE_AT = 97;

const REIGN = 540 * GAME_DAY;

function crown(world, nation, wave, now, real, emit) {
  const former = world.nations[world.gayest?.nation];
  // A crown is worn for a while, and only lost to someone more fabulous.
  if (former === nation || (former && (now - world.gayest.since < REIGN || former.life.pride.level >= nation.life.pride.level))) return;
  world.gayest = { nation: nation.id, since: now };
  shift(nation, { happiness: 8, prosperity: 5, stability: 5 });
  emit('culture', `${nation.name} is declared the Gayest Nation on Earth${former ? `, taking the crown from ${former.name}, who throw the party` : ''}.`, { type: 'gayest', level: 'headline', nations: [nation.id, ...(former ? [former.id] : [])], at: real,
    why: 'The parade has not technically ended since spring.', causes: wave?.event ? [wave.event] : [] });
}

function pushback(world, nation, wave, now, real, emit) {
  shift(nation, { stability: -7, happiness: -3, approval: -5 });
  const event = emit('politics', `${nation.life.spared ? 'The government' : nation.leader} bans the parade in ${nation.name}. It happens anyway, twice as long.`, { type: 'pushback', level: 'story', nations: [nation.id], at: real,
    why: nation.life.spared ? 'Somebody in an office is not in the mood.' : `${nation.leader} is not in the mood.`, causes: wave.event ? [wave.event] : [], tags: ['unrest'] });
  setMark(nation, 'unrest', 60, now, event);
  wave.strength *= .8;
  wave.fought = true;
}

// Once every ten game days for each country.
export function reviewPride(world, nation, day, now, real, emit) {
  if (!nation.life.pride) seedPride(world, nation);
  const held = nation.life.pride;
  const gap = held.roots - held.level;
  held.level += gap * .006;
  held.roots -= gap * .02;
  const { wave } = held;
  if (!wave) { held.level = Math.round(held.level * 10) / 10; held.roots = Math.round(held.roots * 10) / 10; return; }
  if (!wave.fought && held.level > 25 && resistsPride(nation) && chance(`${world.id}:ban:${nation.id}:${day}`) < .22) pushback(world, nation, wave, now, real, emit);
  held.level = clamp(held.level + wave.strength * (resistsPride(nation) ? .75 : 1));
  shift(nation, { happiness: wave.strength * .12, prosperity: wave.strength * .05 });
  const step = STEPS[held.told];
  if (step && held.level >= step.at) {
    held.told += 1;
    const [message, level, tags = []] = step.run(nation, now);
    const event = emit('culture', message, { type: 'pride', level, nations: [nation.id], at: real, causes: wave.event ? [wave.event] : [], why: 'It has been a very good year for dancing.', tags });
    for (const tag of tags) setMark(nation, tag, 120, now, event);
    if (event) wave.event = event.id;
  }
  if (held.level >= TITLE_AT) crown(world, nation, wave, now, real, emit);
  for (const other of neighboursOf(world, nation)) {
    if (!other.life || other.owner || other.life.pride?.wave || (other.life.pride?.rest ?? 0) > now || (other.life.pride?.level ?? 0) > held.level || wave.strength < 1) continue;
    if (chance(`${world.id}:mood:${nation.id}:${other.id}:${day}`) >= wave.strength * .02) continue;
    const event = emit('culture', `${other.name} catches the mood from ${nation.name}. Sequins sell out by noon.`, { type: 'pride-spreads', level: wave.strength > 2.5 ? 'story' : 'murmur', nations: [other.id, nation.id], at: real,
      why: `The music carries over the border.`, causes: wave.event ? [wave.event] : [] });
    beginPride(world, other, wave.strength * .55, event, wave.god);
  }
  wave.strength *= FADES;
  if (wave.strength < .25) { delete held.wave; held.rest = now + RESTS; }
  held.level = Math.round(held.level * 10) / 10;
  held.roots = Math.round(held.roots * 10) / 10;
}
