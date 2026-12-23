// What a god can do, what it costs and how likely it is to work. Every price and chance comes from quote(), for the
// player and the rival gods alike.
import { combatPower, hasPort } from '../battle-units.mjs';
import { domesticTime } from '../clock.mjs';
import { challengerOf, electionChance, isRunnable } from '../domestic.mjs';
import { GAME_DAY, markOf } from '../events.mjs';
import { hasTrait, REAL } from '../leaders.mjs';
import { FAITHS } from '../currents/faith.mjs';
import { illIn, PLAGUES_MOST, plaguesNow } from '../currents/health.mjs';
import { resistsPride } from '../currents/pride.mjs';
import { distanceTo, FREE, SYSTEMS } from '../currents/systems.mjs';
import { divisible, free } from '../currents/nations.mjs';
import { nearby, neighboursOf } from '../geography.mjs';
import { inside, QUAKES, STORMS, VOLCANOES } from '../living-events.mjs';
import { DOMAIN_COST, DOMAIN_ODDS, levelAt, MASTERY, PACES } from './levels.mjs';
import { attackerOdds, contested, SWAY_MOST, swayOf } from './pushes.mjs';
import { moverOf as pullTarget, pressureById, pullOf } from '../timelines/engine.mjs';

export const LEANS = {
  war: { name: 'Toward war', traits: ['warlike', 'reckless'], against: ['reformer', 'beloved'], events: ['border-clash', 'ultimatum'] },
  peace: { name: 'Toward peace', traits: ['reformer', 'beloved', 'pious'], against: ['warlike', 'paranoid'], events: ['border-talks', 'aid', 'concession', 'refugees-welcome'] },
  reform: { name: 'Toward reform', traits: ['reformer'], against: ['paranoid', 'corrupt'], events: ['charter', 'concession'] },
  order: { name: 'Toward an iron hand', traits: ['paranoid', 'warlike'], against: ['reformer', 'beloved'], events: ['crackdown', 'purge', 'plot-foiled'] },
};

const PREACHED = ['newfaith', 'christianity', 'islam', 'hinduism', 'buddhism', 'judaism', 'traditional', 'none'];

// target: what must be chosen. `kind` is help, harm or either. `days` is how long the world takes to answer.
export const POWERS = {
  fate: { name: 'Bend history', icon: 'history', domain: 'faith', base: 24, level: 1, target: 'fate', kind: 'either', days: 0, options: [['against', 'Against it'], ['with', 'With it']],
    about: 'Leans on something that history says will happen. Go against it, or make sure of it.', risk: '' },
  whisper: { name: 'Whisper to a leader', icon: 'whisper', domain: 'crowns', base: 8, level: 1, target: 'nation', kind: 'either', days: 1, options: Object.entries(LEANS).map(([id, { name }]) => [id, name]),
    about: 'Puts a thought in a leader’s head. For three months their choices lean the way you want.', risk: 'They hear voices, and grow paranoid.' },
  stir: { name: 'Stir the crowd', icon: 'revolt', domain: 'crowns', base: 10, level: 1, target: 'nation', kind: 'harm', days: 1,
    about: 'Anger finds its way into the streets. Order and approval fall, and worse may follow.', risk: 'The crowd rallies around the leader instead.' },
  soothe: { name: 'Soothe the crowd', icon: 'calm', domain: 'crowns', base: 10, level: 1, target: 'nation', kind: 'help', days: 1,
    about: 'Tempers cool. Order and happiness rise, and unrest fades.', risk: 'The quiet is taken for weakness.' },
  bless: { name: 'Bless the harvest', icon: 'thriving', domain: 'earth', base: 15, level: 1, target: 'nation', kind: 'help', days: 3,
    about: 'Full barns and good prices. Prosperity and happiness rise, and a boom may follow.', risk: 'A glut ruins the farmers.' },
  blight: { name: 'Blight the harvest', icon: 'drought', domain: 'earth', base: 15, level: 1, target: 'nation', kind: 'harm', days: 3,
    about: 'Crops fail. Prosperity falls and hunger spreads, with everything that brings.', risk: 'Neighbours rush to help, and the country is loved for it.' },
  arm: { name: 'Forge an arsenal', icon: 'build', domain: 'war', base: 22, level: 1, target: 'nation', kind: 'help', days: 2,
    about: 'Raises military factories, expands the armed forces, and fills regiments with fresh troops, armour, aircraft and ships.', risk: 'Faulty ordnance stalls in the yards and drains the treasury.' },
  distrust: { name: 'Sow distrust', icon: 'clash', domain: 'heart', base: 12, level: 1, target: 'pair', kind: 'harm', days: 2,
    about: 'Turns two neighbours against each other. They become rivals, and may come to blows.', risk: 'The plot is found out, and they grow closer.' },
  mend: { name: 'Mend ties', icon: 'pact', domain: 'heart', base: 12, level: 1, target: 'pair', kind: 'help', days: 2,
    about: 'Ends a feud between two countries, or turns strangers into allies.', risk: 'An insult at the table makes it worse.' },
  incite: { name: 'Beat the drums of war', icon: 'war', domain: 'war', base: 32, level: 2, target: 'pair', kind: 'harm', days: 2,
    about: 'Compels the first nation to march on the second and declare war.', risk: 'Generals balk, peace crowds fill the streets, and the target fortifies.' },
  enrich: { name: 'Open a vein of wealth', icon: 'market', domain: 'earth', base: 26, level: 2, target: 'nation', kind: 'help', days: 2,
    about: 'Permanently raises a nation’s economic base, daily income, infrastructure and treasury.', risk: 'A speculative bubble bursts and leaves a slump.' },
  sway: { name: 'Sway an election', icon: 'vote', domain: 'crowns', base: 25, level: 2, target: 'election', kind: 'either', days: 0, options: [['incumbent', 'For the leader'], ['challenger', 'For the challenger']],
    about: 'Moves votes until polling day. A big push in a lopsided race looks like fraud.', risk: 'A disputed result and protests.' },
  fortify: { name: 'Drill the legions', icon: 'ward', domain: 'war', base: 28, level: 3, target: 'nation', kind: 'help', days: 2,
    about: 'Permanently raises defense readiness, restores lost units, and sharpens combat power.', risk: 'Harsh conscription stirs anger outside the barracks.' },
  enlighten: { name: 'Spark a breakthrough', icon: 'idea', domain: 'crowns', base: 30, level: 3, target: 'nation', kind: 'help', days: 2,
    about: 'Permanently advances national technology, raises schools, and unlocks modern military formations.', risk: 'A public experiment backfires and divides the academy.' },
  sicken: { name: 'Strike a leader ill', icon: 'sickness', domain: 'life', base: 30, level: 3, target: 'nation', kind: 'harm', days: 2,
    about: 'The leader falls ill. They may recover, or they may not. Plots thrive in the meantime. Real people alive today only take a long rest.', risk: 'Sympathy makes them more popular than ever.' },
  heal: { name: 'Heal a leader', icon: 'heart', domain: 'life', base: 30, level: 3, target: 'nation', kind: 'help', days: 1,
    about: 'A leader who is ill gets out of bed.', risk: 'The cure changes them.' },
  ward: { name: 'Ward a nation', icon: 'ward', domain: 'faith', base: 30, level: 3, target: 'nation', kind: 'help', days: 0,
    about: 'For two months, hostile powers from other gods are far more likely to fail here.', risk: '' },
  rally: { name: 'Draw into a war', icon: 'clash', domain: 'war', base: 36, level: 4, target: 'war', ally: true, kind: 'either', days: 1, options: [['attackers', 'For the attackers'], ['defenders', 'For the defenders']],
    about: 'Brings a chosen nation into an ongoing war on the side you name.', risk: 'Officers and lawmakers refuse to march into another’s war.' },
  flourish: { name: 'Swell the cities', icon: 'thriving', domain: 'life', base: 32, level: 4, target: 'nation', kind: 'help', days: 3,
    about: 'Grows population and manpower reserves permanently while lifting prosperity and happiness.', risk: 'Rapid growth strains housing and stirs grumbling.' },
  call: { name: 'Call someone to power', icon: 'person', domain: 'crowns', base: 40, level: 4, target: 'nation', kind: 'either', days: 2, people: true,
    about: 'Somebody famous wakes up wanting to govern. They stand at an early election, or wait for the chair to empty.', risk: 'They laugh, and go back to work.' },
  rainbow: { name: 'Rainbow Awakening', icon: 'pride', domain: 'heart', base: 45, level: 4, target: 'nation', kind: 'help', days: 2,
    about: 'A country becomes spectacularly gay. Parades, weddings, a boom in tourism and song, and neighbours who catch the mood.', risk: 'A loud culture war before the dancing starts.' },
  cure: { name: 'Cure a plague', icon: 'heart', domain: 'life', base: 45, level: 5, target: 'nation', kind: 'help', days: 1,
    about: 'Lifts the sickness from a country, and brings a cure for everyone nearer.', risk: 'The sickness learns, and comes back stronger.' },
  sabotage: { name: 'Cripple the arsenals', icon: 'spark', domain: 'war', base: 30, level: 5, target: 'nation', kind: 'harm', days: 2,
    about: 'Blows up depots and yards, cutting an enemy’s ready forces, readiness and combat strength.', risk: 'Sentries catch the raiders and double every frontier guard.' },
  ceasefire: { name: 'Demand a ceasefire', icon: 'pact', domain: 'heart', base: 42, level: 6, target: 'war', kind: 'help', days: 1, options: [['truce', 'Keep captured borderlands'], ['white', 'Return taken borderlands']],
    about: 'Brings one active war to an immediate halt, either locking in taken sectors or restoring old lines.', risk: 'Envoys walk out in fury and the shelling resumes.' },
  prophet: { name: 'Raise a prophet', icon: 'faith', domain: 'faith', base: 50, level: 6, target: 'nation', kind: 'either', days: 3, options: PREACHED.map(id => [id, FAITHS[id]]),
    about: 'A voice in the marketplace, and then a crowd. A faith you choose spreads from here across borders.', risk: 'The prophet is laughed out of town, and the old faith hardens.' },
  plague: { name: 'Loose a plague', icon: 'plague', domain: 'life', base: 45, level: 7, target: 'nation', kind: 'harm', days: 3,
    about: 'A new sickness begins here. It follows roads, ships and armies, and nobody can say where it stops.', risk: 'It breaks out in a country that loves you instead.' },
  regime: { name: 'Remake a government', icon: 'law', domain: 'crowns', base: 80, level: 10, target: 'nation', kind: 'either', days: 3, options: Object.keys(SYSTEMS).map(id => [id, id]),
    about: 'An idea takes root and grows into a movement. Over months it wins, or it is crushed. A peaceful change lasts longer than a forced one.', risk: 'The wrong idea catches on.' },
  death: { name: 'Death’s touch', icon: 'death', domain: 'life', base: 90, level: 10, target: 'nation', kind: 'harm', days: 2,
    about: 'A leader’s illness turns, or a staircase gives way. Then comes the fight over who follows. Real people alive today leave office instead.', risk: 'They walk away without a scratch, and people call it a sign.' },
  tide: { name: 'Turn the tide of war', icon: 'war', domain: 'war', base: 40, level: 5, target: 'war', kind: 'either', days: 0, options: [['attackers', 'For the attackers'], ['defenders', 'For the defenders']],
    about: 'Leans on one side of a war for as long as it lasts, a little less each day.', risk: 'The doomed side finds a hero.' },
  muse: { name: 'Send a muse', icon: 'art', domain: 'heart', base: 35, level: 5, target: 'nation', kind: 'help', days: 2,
    about: 'A golden age of art and science. Prosperity, happiness and invention rise together.', risk: 'The neighbours grow jealous.' },
  shield: { name: 'Shield a leader', icon: 'ward', domain: 'crowns', base: 55, level: 8, target: 'nation', kind: 'help', days: 0,
    about: 'For four months, coups, plots and scandals slide off them.', risk: '' },
  topple: { name: 'Topple a leader', icon: 'crown', domain: 'crowns', base: 55, level: 8, target: 'nation', kind: 'harm', days: 3,
    about: 'Allies desert them, and a scandal or a plot finishes the work. Somebody else takes the chair.', risk: 'The plot is found out, and they rule by fear.' },
  sight: { name: 'Divine Sight', icon: 'watch', domain: 'faith', base: 25, level: 13, target: 'nation', kind: 'either', days: 0,
    about: 'Shows which gods have touched a country in the last half year, and what they did.', risk: '' },
  cataclysm: { name: 'Cataclysm', icon: 'quake', domain: 'earth', base: 120, level: 19, target: 'nation', kind: 'harm', days: 2, options: [['great-quake', 'Earthquake'], ['great-storm', 'Storm'], ['eruption', 'Eruption']],
    about: 'The ground, the sea or the mountain answers you. A great city will not look the same.', risk: 'Old enemies come running to help, and stay friends.' },
  peace: { name: 'Great Peace', icon: 'pact', domain: 'heart', base: 150, level: 25, target: 'nation', kind: 'help', days: 3,
    about: 'A country and all its neighbours lay down their arms. Wars among them stop, and feuds are forgotten.', risk: 'Everyone suspects a trick.' },
  hatred: { name: 'Great Hatred', icon: 'clash', domain: 'war', base: 150, level: 25, target: 'nation', kind: 'harm', days: 3,
    about: 'A country and all its neighbours turn on one another. Wars will follow.', risk: 'They unite against whoever began it.' },
  divide: { name: 'Split a nation', icon: 'collapsed', domain: 'crowns', base: 200, level: 26, target: 'nation', kind: 'harm', days: 5,
    about: 'Part of a country declares independence. The map changes for good.', risk: 'Civil war, and the country holds.' },
  unite: { name: 'Unite two nations', icon: 'layers', domain: 'heart', base: 200, level: 26, target: 'pair', kind: 'help', days: 5,
    about: 'Two neighbours become one country, with one flag and one army. The map changes for good.', risk: 'The wedding ends in a brawl, and they are enemies.' },
};
// These always do what they say.
export const CERTAIN = new Set(['ward', 'shield', 'sight']);
export const SHIELD_DAYS = 120;
export const regionAround = (world, nation) => [nation, ...neighboursOf(world, nation).filter(other => other.life && isRunnable(other))].slice(0, 9);
export const BOOSTS = [{ price: 1, odds: 0, push: 1 }, { price: 1.5, odds: .1, push: 1.4 }, { price: 2, odds: .16, push: 1.7 }];
export const WARD_DAYS = 60;
const SWAY_POINTS = 18;
const TIDE_STRENGTH = .12;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const relationBetween = (world, a, b) => world.relations[[a, b].sort().join('|')];
export const warded = (nation, now) => (nation.ward?.until ?? 0) > now;
export const devotionTo = (world, id, god) => world.watcher?.devotion?.[id]?.[god] ?? 0;

function sizeOf(nation) {
  const people = (nation.population ?? 0) / 1e6;
  return people < 5 ? [.7, 'Small country'] : people < 50 ? [1, 'Mid-sized country'] : people < 300 ? [1.6, 'Large country'] : [2.2, 'Giant country'];
}
function resistanceOf(nation) {
  const { stability } = nation.life;
  return stability < 35 ? [.8, 'Already shaken'] : stability < 68 ? [1, 'Steady'] : [1.4, 'Very stable'];
}
const LEAP = { likely: .8, plausible: 1, wild: 1.6 };
const byChance = chance => chance >= .45 ? [LEAP.likely, 'It may happen anyway'] : chance >= .2 ? [LEAP.plausible, 'It could happen'] : [LEAP.wild, 'Against all odds'];

// Weaker each time the same god does the same thing to the same country within 45 days (disabled in Almighty mode).
export function fatigue(world, actor, power, target, now) {
  if (actor.id === 'you' && PACES[world.watcher?.pace]?.fatigue === 0) return 0;
  return (actor.recent ?? []).filter(item => item.power === power && item.target === target && now - item.at < 45 * GAME_DAY).length;
}

// Rules out what makes no sense, in words a player can act on.
function reject(world, request, power, now) {
  const nation = world.nations[request.target];
  if (power.target === 'fate') {
    if (!world.timeline?.running) return 'Nobody knows what comes next in this world.';
    const pressure = pressureById(world, request.fate);
    if (!pressure || world.timeline.done[pressure.id]) return 'That is already history.';
    if (!power.options.some(([id]) => id === request.option)) return 'Choose which way to lean.';
    if (request.option === 'with' && pressure.grave) return 'No god may hasten this.';
    if (pullOf(world, pressure, now && world.lastTick).pull === 0) return 'It cannot happen any more.';
    return null;
  }
  if (power.target === 'war') {
    const war = world.wars.find(item => item.id === request.war && item.status !== 'ended');
    if (!war) return 'That war is over.';
    if (power.options && !power.options.some(([id]) => id === request.option)) return 'Choose a side.';
    if (request.power === 'ceasefire' && war.history) return 'Only history can end this war.';
    if (power.ally) {
      if (!nation || !isRunnable(nation) || !nation.life) return 'Choose a country to bring in.';
      if (nation.occupiedBy) return `${nation.name} is occupied and has no army of its own.`;
      if (war.attackers.includes(nation.id) || war.defenders.includes(nation.id)) return `${nation.name} is already in that war.`;
      if (world.wars.some(item => item.status !== 'ended' && (item.attackers.includes(nation.id) || item.defenders.includes(nation.id)))) return `${nation.name} is already fighting another war.`;
      if (war[request.option].length >= 4) return 'That coalition is already full.';
    }
    return null;
  }
  if (!nation) return 'Choose a country.';
  if (!isRunnable(nation) || !nation.life) return 'Nobody lives there.';
  if (power.options && !power.options.some(([id]) => id === request.option)) return 'Choose which way to lean.';
  if (power.people && !REAL.callable(world, nation).some(person => person.name === request.option)) return 'Choose who to call.';
  if (request.power === 'heal' && !markOf(nation, 'ill', now)) return `${nation.leader} is not ill.`;
  if (request.power === 'sicken' && markOf(nation, 'ill', now)) return `${nation.leader} is already ill.`;
  if (request.power === 'cure' && illIn(nation) < .002) return `No plague has reached ${nation.name}.`;
  if (request.power === 'plague' && plaguesNow(world).length >= PLAGUES_MOST) return 'The world is sick enough already.';
  if (request.power === 'plague' && illIn(nation) > .002) return `${nation.name} is already ill.`;
  if (request.power === 'prophet' && (nation.life.faith?.shares[request.option] ?? 0) > 80) return 'Nearly everyone there believes this already.';
  if (request.power === 'rainbow' && nation.life.pride?.wave?.strength > 4) return `${nation.name} is already dancing.`;
  if (request.power === 'rainbow' && nation.life.pride?.level >= 97) return `${nation.name} could not possibly be any gayer.`;
  if (request.power === 'regime' && nation.government === request.option) return `${nation.name} is already governed that way.`;
  if (request.power === 'regime' && nation.life.movement) return `A movement is already under way in ${nation.name}.`;
  if (request.power === 'sight' && !world.watcher?.rivals.length) return 'There are no other gods in this world.';
  if (request.power === 'shield' && nation.shield?.until > now) return `${nation.leader} is already shielded.`;
  if (request.power === 'peace' && !troubled(world, regionAround(world, nation))) return 'They are at peace already.';
  if (request.power === 'hatred' && regionAround(world, nation).length < 3) return `${nation.name} has too few neighbours to hate.`;
  if (request.power === 'divide' && !divisible(world, nation)) return `${nation.name} is too small to split.`;
  if (['divide', 'unite'].includes(request.power) && !free(world, nation)) return `${nation.name} is at war or occupied. Its borders are not its own.`;
  if (nation.occupiedBy && ['shield', 'topple', 'whisper', 'sicken', 'sway', 'death', 'regime', 'call', 'arm', 'fortify', 'incite', 'sabotage'].includes(request.power)) return `${nation.name} is occupied and has no say of its own.`;
  if (power.target === 'election' && !(nation.democratic && nation.nextElectionAt)) return `${nation.name} holds no elections.`;
  if (power.target === 'pair') {
    const other = world.nations[request.other];
    if (!other || other === nation || !other.life || !isRunnable(other)) return 'Choose a second country.';
    if (request.power === 'unite') return !free(world, other) ? `${other.name} is at war or occupied. Its borders are not its own.` : !nearby(nation, other) ? 'They are too far apart to be one country.' : null;
    if (request.power === 'incite') {
      if (other.occupiedBy) return `${other.name} is already occupied.`;
      if (world.wars.some(war => war.status !== 'ended' && (war.attackers.includes(nation.id) || war.defenders.includes(nation.id)))) return `${nation.name} is already fighting a war.`;
      if (world.wars.some(war => war.status !== 'ended' && (war.attackers.includes(other.id) || war.defenders.includes(other.id)))) return `${other.name} is already in a war. Draw ${nation.name} into it instead.`;
      if (!nearby(nation, other) && !(hasPort(nation) && hasPort(other))) return 'Neither borders nor sea lanes connect their armies.';
      return null;
    }
    const relation = relationBetween(world, nation.id, other.id);
    if (world.wars.some(war => war.status !== 'ended' && [nation.id, other.id].every(id => war.attackers.includes(id) || war.defenders.includes(id)))) return 'They are already at war.';
    if (request.power === 'distrust' && relation?.status === 'rival') return 'They already hate each other.';
    if (request.power === 'mend' && relation?.status === 'allied') return 'They are already allies.';
  }
  return null;
}

// Wars and feuds within a group of countries.
export function troubled(world, region) {
  const ids = new Set(region.map(nation => nation.id));
  return world.wars.some(war => war.status !== 'ended' && ids.has(war.attacker) && ids.has(war.defender)) || Object.values(world.relations).some(entry => entry.status === 'rival' && entry.countries.every(id => ids.has(id)));
}

const RISKY = { 'great-quake': [QUAKES, 'It lies on a fault'], 'great-storm': [STORMS, 'Storms know the way'], eruption: [VOLCANOES, 'The mountain is restless'] };
function leapOf(world, request, nation, now) {
  const { stability, prosperity } = nation?.life ?? {};
  switch (request.power) {
    case 'whisper': {
      const lean = LEANS[request.option];
      return lean.traits.some(id => hasTrait(nation, id)) ? [LEAP.likely, 'It suits them'] : lean.against.some(id => hasTrait(nation, id)) ? [LEAP.wild, 'Against their nature'] : [LEAP.plausible, 'They could be persuaded'];
    }
    case 'stir': return stability < 42 ? [LEAP.likely, 'Tempers are already short'] : stability < 70 ? [LEAP.plausible, 'It could happen'] : [LEAP.wild, 'People are content'];
    case 'soothe': return stability > 50 ? [LEAP.likely, 'Mostly calm already'] : stability > 24 ? [LEAP.plausible, 'It could happen'] : [LEAP.wild, 'On the edge of collapse'];
    case 'bless': return prosperity > 58 ? [LEAP.likely, 'Times are already good'] : prosperity > 26 ? [LEAP.plausible, 'It could happen'] : [LEAP.wild, 'The land is ruined'];
    case 'blight': return markOf(nation, 'drought', now) || prosperity < 35 ? [LEAP.likely, 'The fields are already failing'] : prosperity < 70 ? [LEAP.plausible, 'It could happen'] : [LEAP.wild, 'The barns are full'];
    case 'distrust': return relationBetween(world, request.target, request.other)?.status === 'allied' ? [LEAP.wild, 'They are allies'] : [LEAP.plausible, 'They hardly know each other'];
    case 'mend': return relationBetween(world, request.target, request.other)?.status === 'rival' ? [relationBetween(world, request.target, request.other).historical ? LEAP.wild : LEAP.plausible, 'They are enemies'] : [LEAP.plausible, 'They hardly know each other'];
    case 'sicken': return hasTrait(nation, 'frail') ? [LEAP.likely, 'Never in good health'] : [LEAP.plausible, 'In good health'];
    case 'death': return markOf(nation, 'ill', now) ? [LEAP.likely, 'Already ill'] : hasTrait(nation, 'frail') ? [LEAP.likely, 'Never in good health'] : [LEAP.wild, 'In good health'];
    case 'rainbow': return (nation.life.pride?.level ?? 0) >= 45 ? [LEAP.likely, 'Half way there already'] : resistsPride(nation) ? [LEAP.wild, 'The leader will not like it'] : [LEAP.plausible, 'They could be persuaded'];
    case 'prophet': { const share = nation.life.faith?.shares[request.option] ?? 0; return share >= 20 ? [LEAP.likely, 'Many believe already'] : share >= 2 ? [LEAP.plausible, 'A few believe already'] : [LEAP.wild, 'Unheard of here']; }
    case 'plague': return prosperity < 35 ? [LEAP.likely, 'Crowded and poor'] : prosperity < 72 ? [LEAP.plausible, 'It could happen'] : [LEAP.wild, 'Clean water and good doctors'];
    case 'cure': return illIn(nation) > .15 ? [LEAP.wild, 'The sickness is everywhere'] : [LEAP.plausible, 'Still contained'];
    case 'regime': {
      const willing = hasTrait(nation, 'reformer') && FREE.has(request.option) || hasTrait(nation, 'paranoid') && !FREE.has(request.option) || hasTrait(nation, 'pious') && request.option === 'Theocracy';
      return willing ? [LEAP.plausible, 'The leader is half convinced'] : distanceTo(nation, request.option) > 1 ? [LEAP.wild, 'The opposite of what they have'] : [LEAP.plausible, 'Not so different from now'];
    }
    case 'muse': return prosperity > 55 ? [LEAP.likely, 'Artists are already arriving'] : prosperity > 28 ? [LEAP.plausible, 'It could happen'] : [LEAP.wild, 'Too hungry for poetry'];
    case 'topple': return hasTrait(nation, 'beloved') ? [LEAP.wild, 'Their people adore them'] : stability < 45 || nation.approval < 35 || markOf(nation, 'scandal', now) ? [LEAP.likely, 'They are already tottering'] : [LEAP.plausible, 'They have enemies'];
    case 'cataclysm': { const [boxes, label] = RISKY[request.option]; return inside(nation, boxes) ? [LEAP.plausible, label] : [LEAP.wild, 'Nothing like it has happened here']; }
    case 'peace': return world.wars.some(war => war.status !== 'ended' && regionAround(world, nation).some(item => item.id === war.attacker)) ? [LEAP.wild, 'Blood has been spilt'] : [LEAP.plausible, 'Old quarrels'];
    case 'hatred': return troubled(world, regionAround(world, nation)) ? [LEAP.likely, 'Old quarrels'] : [LEAP.plausible, 'They hardly know each other'];
    case 'divide': return markOf(nation, 'breakaway', now) ? [LEAP.likely, 'Separatists are waiting'] : stability < 50 ? [LEAP.plausible, 'It is coming apart already'] : [LEAP.wild, 'They are one people'];
    case 'unite': { const status = relationBetween(world, request.target, request.other)?.status; return status === 'allied' ? [LEAP.plausible, 'They are allies'] : [LEAP.wild, status === 'rival' ? 'They are enemies' : 'They hardly know each other']; }
    case 'arm': return prosperity > 52 || hasTrait(nation, 'warlike') ? [LEAP.likely, 'Forges are ready'] : prosperity < 25 ? [LEAP.wild, 'Iron and coin are scarce'] : [LEAP.plausible, 'Factories can be raised'];
    case 'fortify': return hasTrait(nation, 'warlike') || markOf(nation, 'clash', now) ? [LEAP.likely, 'The officers are eager'] : stability < 30 ? [LEAP.wild, 'The ranks are disorderly'] : [LEAP.plausible, 'The army listens'];
    case 'enrich': return prosperity > 55 ? [LEAP.likely, 'Trade is already brisk'] : stability < 28 ? [LEAP.wild, 'Merchants fear the streets'] : [LEAP.plausible, 'Room to grow'];
    case 'enlighten': return (nation.techLevel ?? 0) >= 55 || prosperity > 58 ? [LEAP.likely, 'Scholars are already at work'] : prosperity < 26 ? [LEAP.wild, 'Few can spare the schooling'] : [LEAP.plausible, 'Curious minds await'];
    case 'flourish': return prosperity > 55 && nation.happiness > 58 ? [LEAP.likely, 'Families are thriving'] : markOf(nation, 'hunger', now) || prosperity < 28 ? [LEAP.wild, 'Times are lean'] : [LEAP.plausible, 'Towns have room to grow'];
    case 'sabotage': return stability < 42 || markOf(nation, 'unrest', now) ? [LEAP.likely, 'Guards are careless'] : stability > 72 ? [LEAP.wild, 'Every depot is watched'] : [LEAP.plausible, 'A gate left ajar'];
    case 'incite': {
      const status = relationBetween(world, request.target, request.other)?.status;
      return status === 'allied' ? [LEAP.wild, 'They are allies'] : status === 'rival' && (hasTrait(nation, 'warlike') || markOf(nation, 'clash', now)) ? [LEAP.likely, 'Rifles are already loaded'] : status === 'rival' ? [LEAP.plausible, 'Old bad blood'] : hasTrait(nation, 'reformer') ? [LEAP.wild, 'No stomach for war'] : [LEAP.plausible, 'A quarrel can be found'];
    }
    case 'rally': {
      const war = world.wars.find(item => item.id === request.war);
      const friends = war?.[request.option] ?? [];
      const foes = war?.[request.option === 'attackers' ? 'defenders' : 'attackers'] ?? [];
      if (foes.some(id => relationBetween(world, nation.id, id)?.status === 'allied')) return [LEAP.wild, 'Friends across the front'];
      if (friends.some(id => relationBetween(world, nation.id, id)?.status === 'allied') || foes.some(id => relationBetween(world, nation.id, id)?.status === 'rival')) return [LEAP.likely, 'Bound by pacts or old grudges'];
      return [LEAP.plausible, 'Waiting to see which way it turns'];
    }
    case 'ceasefire': {
      const war = world.wars.find(item => item.id === request.war);
      return (war?.battleDays ?? 0) > 22 ? [LEAP.likely, 'Both armies are weary'] : (war?.battleDays ?? 0) < 5 ? [LEAP.wild, 'The guns have barely opened'] : [LEAP.plausible, 'Envoys can still talk'];
    }
    default: return [1, ''];
  }
}

const standing = (nation, extra = 0) => {
  const base = electionChance(nation);
  // In a timeline, those who won the vote in our history are hard to unseat.
  return clamp((nation.candidate || nation.backed || extra > 0 ? base : 5) + (nation.backed ?? 0) + clamp(swayOf(nation) + extra, -SWAY_MOST, SWAY_MOST), 3, 97) / 100;
};
const ratioOf = (world, war) => {
  const sum = side => war[side].reduce((total, id) => total + (combatPower(world.nations[id]) || 1), 0);
  return sum('attackers') / sum('defenders');
};
export const warChance = (world, war, extra = 0) => attackerOdds(war, ratioOf(world, war), extra);
export const electionOdds = nation => standing(nation);

// What it takes to lean on history. The more hangs on an event, the more it costs to move.
const GRAVITY = { 1: .6, 2: .8, 3: 1, 4: 1.35, 5: 1.7 };
const BEND = .34;
function quoteFate(world, actor, request, power, fate, now, level, boost) {
  const tired = fatigue(world, actor, 'fate', fate.id, now);
  const points = actor.domains?.[power.domain] ?? 0;
  const before = pullOf(world, fate).pull;
  const push = BEND * boost.push * .7 ** tired * (1 + points * DOMAIN_ODDS);
  const after = clamp(before + (request.option === 'with' ? push : -push), 0, .997);
  const factors = [];
  const add = (value, label) => { if (value !== 1) factors.push({ label, value: Math.round(value * 100) / 100 }); return value; };
  let times = add(GRAVITY[fate.weight], fate.weight >= 4 ? 'Much hangs on it' : fate.weight <= 2 ? 'A small thing' : 'It matters');
  // Going along with history is cheap.
  times *= request.option === 'with' ? add(.6, 'It wants to happen') : before > .75 ? add(1.4, 'History pulls hard') : before < .4 ? add(.8, 'It is already in doubt') : 1;
  if (points) times *= add(1 - points * DOMAIN_COST, 'Your domain');
  if (boost.price > 1) times *= add(boost.price, 'Extra force');
  const cost = Math.max(1, Math.round(power.base * times));
  const nation = world.nations[world.timeline.cast[0]];
  const target = (fate.who ?? []).length ? pullTarget(world, fate) : nation?.id;
  return { power: 'fate', target, cost, base: power.base, factors, chance: null, shift: { before, after, strength: push, of: `“${fate.title}” happening here` }, days: 0, tired, backfire: 0,
    blocked: cost > (actor.influence ?? 0) + 1e-9 ? `You need ${cost} Influence.` : null, locked: false, short: level >= power.level && cost > (actor.influence ?? 0) + 1e-9 };
}

// The full terms of an act: price with reasons, chance or change in chance, and what could go wrong.
export function quote(world, actor, request, real = world.lastTick) {
  const power = Object.hasOwn(POWERS, request.power ?? '') ? POWERS[request.power] : null;
  if (!power) return { blocked: 'Choose a power.' };
  const now = domesticTime(world, real);
  const { level } = levelAt(actor.points);
  const blocked = reject(world, request, power, now);
  if (blocked) return { blocked };
  const boost = BOOSTS[request.boost] ?? BOOSTS[0];
  const war = power.target === 'war' ? world.wars.find(item => item.id === request.war) : null;
  const certain = CERTAIN.has(request.power);
  // A war is as hard to move as the bigger of its two leading countries.
  const fate = power.target === 'fate' ? pressureById(world, request.fate) : null;
  if (fate) return quoteFate(world, actor, request, power, fate, now, level, boost);
  const nation = war && !power.ally ? [war.attacker, war.defender].map(id => world.nations[id]).sort((a, b) => (b.population ?? 0) - (a.population ?? 0))[0] : world.nations[request.target];
  const key = war ? (power.ally ? `${war.id}:${nation.id}` : war.id) : nation.id;
  const tired = fatigue(world, actor, request.power, key, now);
  const weight = .6 ** tired;
  const points = actor.domains?.[power.domain] ?? 0;
  const factors = [];
  const add = (value, label) => { if (value !== 1) factors.push({ label, value: Math.round(value * 100) / 100 }); return value; };
  let times = add(...sizeOf(nation));
  if (power.kind !== 'help' && request.power !== 'tide' && !certain) times *= add(...resistanceOf(nation));
  let chance = null;
  let shift = null;
  if (request.power === 'tide') {
    const forAttack = request.option === 'attackers';
    const push = TIDE_STRENGTH * boost.push * weight * (1 + points * DOMAIN_ODDS);
    const before = warChance(world, war);
    const after = warChance(world, war, forAttack ? push : -push);
    shift = { before: forAttack ? before : 1 - before, after: forAttack ? after : 1 - after, strength: push,
      of: `${world.nations[forAttack ? war.attacker : war.defender].name} coming out ahead`, contested: contested(war.fates) };
    times *= add(...byChance(shift.before));
  } else if (power.target === 'election') {
    const forLeader = request.option === 'incumbent';
    const push = SWAY_POINTS * boost.push * weight * (1 + points * DOMAIN_ODDS);
    const before = standing(nation);
    const after = standing(nation, forLeader ? push : -push);
    shift = { before: forLeader ? before : 1 - before, after: forLeader ? after : 1 - after, strength: push,
      of: `${forLeader ? nation.leader : challengerOf(nation, world)} winning`, contested: contested(nation.sways), days: Math.max(0, Math.round((nation.nextElectionAt - now) / GAME_DAY)) };
    times *= add(...byChance(shift.before));
  } else {
    const leap = leapOf(world, request, nation, now);
    times *= add(...leap);
    chance = .78 + points * DOMAIN_ODDS + boost.odds - (leap[0] > 1 ? .2 : leap[0] < 1 ? -.08 : 0) - (power.kind === 'harm' && nation.life.stability >= 68 ? .1 : 0) +
      (power.kind === 'help' ? devotionTo(world, nation.id, actor.id) * .0015 : 0);
    if (power.kind !== 'help' && warded(nation, now) && nation.ward.by !== actor.id) chance -= .45;
    if (power.kind === 'harm' && request.power === 'topple' && nation.shield?.until > now && nation.shield.by !== actor.id) chance -= .5;
    if (certain) chance = 1;
    else chance = clamp(chance * (.4 + .6 * weight), .1, .95);
  }
  times = clamp(times, .4, 5);
  const favouredIds = request.power === 'tide' ? [war[request.option === 'attackers' ? 'attacker' : 'defender']]
    : request.power === 'ceasefire' ? [war.attacker, war.defender]
    : request.power === 'rally' ? [nation.id, war[request.option === 'attackers' ? 'attacker' : 'defender']]
    : [nation.id];
  if ((actor.favourites ?? []).some(item => favouredIds.includes(item.nation))) times *= add(.8, 'Your favourite');
  if (points) times *= add(1 - points * DOMAIN_COST, 'Your domain');
  if (boost.price > 1) times *= add(boost.price, 'Extra force');
  const cost = Math.max(1, Math.round(power.base * times));
  return {
    power: request.power, target: nation.id, cost, base: power.base, factors, chance, shift, days: power.days, tired,
    backfire: certain ? 0 : (power.kind === 'help' ? .3 : .4) * (points >= MASTERY ? .5 : 1),
    blocked: level < power.level ? `Opens at level ${power.level}.` : cost > (actor.influence ?? 0) + 1e-9 ? `You need ${cost} Influence.` : null,
    locked: level < power.level, short: level >= power.level && cost > (actor.influence ?? 0) + 1e-9,
  };
}
