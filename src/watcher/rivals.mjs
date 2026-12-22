// Computer-run gods. They pay the same prices, face the same odds and rise through the same levels as the player.
import { domesticTime } from '../clock.mjs';
import { isRunnable } from '../domestic.mjs';
import { GAME_DAY, markOf } from '../events.mjs';
import { hasTrait } from '../leaders.mjs';
import { illIn } from '../currents/health.mjs';
import { nearby } from '../geography.mjs';
import { pick, stream } from '../seeded.mjs';
import { cast } from './acts.mjs';
import { levelAt } from './levels.mjs';
import { quote, relationBetween } from './powers.mjs';

export const PANTHEON = [
  { id: 'korrin', name: 'Korrin', title: 'the Red', nature: 'Loves war, and those who win them.', domain: 'war', loves: ['warlike', 'reckless'], hue: 'ember',
    likes: { tide: 5, distrust: 4, whisper: 3, stir: 1, topple: 1, hatred: 4, divide: 1 }, lean: 'war' },
  { id: 'vesna', name: 'Vesna', title: 'the Gardener', nature: 'Protects the weak and feeds the hungry.', domain: 'earth', loves: ['reformer', 'beloved', 'pious'], hue: 'leaf',
    likes: { bless: 5, soothe: 4, mend: 3, heal: 3, cure: 6, ward: 2, rainbow: 1, tide: 1, muse: 3, peace: 5 }, lean: 'peace' },
  { id: 'ilvane', name: 'Ilvane', title: 'the Whisperer', nature: 'Collects crowns, and the people under them.', domain: 'crowns', loves: ['paranoid', 'corrupt'], hue: 'violet',
    likes: { whisper: 5, sway: 5, regime: 3, sicken: 2, stir: 2, topple: 4, shield: 3, divide: 2 }, lean: 'order' },
  { id: 'morwen', name: 'Morwen', title: 'the Pale', nature: 'Believes that endings are beautiful.', domain: 'life', loves: ['frail', 'pious'], hue: 'frost',
    likes: { sicken: 4, blight: 4, plague: 1.5, death: 2, stir: 2, distrust: 1, cataclysm: 3, topple: 1 }, lean: 'reform' },
  { id: 'thessaly', name: 'Thessaly', title: 'the Devout', nature: 'Wants every bell in the world to ring at once.', domain: 'faith', loves: ['pious', 'beloved'], hue: 'gold',
    likes: { prophet: 6, ward: 3, soothe: 3, bless: 2, whisper: 1, muse: 2, unite: 1 }, lean: 'peace' },
];
export const TEMPERS = { off: { name: 'None', gods: 0, rate: 0 }, gentle: { name: 'Gentle', gods: 2, rate: .03 }, fierce: { name: 'Fierce', gods: 4, rate: .06 } };
export const natureOf = id => PANTHEON.find(god => god.id === id);

export function makeRivals(world, temper) {
  const next = stream(`${world.id}:pantheon`);
  const chosen = [...PANTHEON].map(god => [next(), god]).sort((a, b) => a[0] - b[0]).slice(0, TEMPERS[temper]?.gods ?? 0).map(([, god]) => god);
  const taken = new Set();
  return chosen.map(god => {
    const suited = Object.values(world.nations).filter(nation => nation.life && isRunnable(nation) && !taken.has(nation.id) && (nation.population ?? 0) > 1e6 && god.loves.some(trait => hasTrait(nation, trait)));
    const nation = suited.length ? pick(suited, next()) : null;
    if (nation) taken.add(nation.id);
    return { id: god.id, points: 0, influence: 30, domains: { [god.domain]: 1 }, used: [], recent: [], acts: [], mood: 0, truceUntil: 0, favourites: nation ? [{ nation: nation.id, since: domesticTime(world, world.lastTick) }] : [] };
  });
}

// A god of faith has one creed, chosen when the world began.
const creedOf = (world, rival) => pick(['newfaith', 'christianity', 'islam', 'buddhism', 'hinduism', 'traditional'], stream(`${world.id}:creed:${rival.id}`)());

// Everything this god might want to do now, with how much it wants to.
function wishes(world, rival, nature, next, now, gentle) {
  const list = [];
  const own = new Set(rival.favourites.map(item => item.nation));
  const yours = new Set(world.watcher.god.favourites.map(item => item.nation));
  const spared = gentle || rival.truceUntil > now;
  const want = (power, weight, fields) => { if (nature.likes[power] && weight > 0) list.push([nature.likes[power] * weight, { power, ...fields }]); };
  for (const war of world.wars) {
    // The wars of a timeline are between history and the player.
    if (war.status === 'ended' || war.history) continue;
    for (const [side, ids] of [['attackers', war.attackers], ['defenders', war.defenders]]) {
      const cares = ids.some(id => own.has(id)) ? 3 : side === (nature.id === 'korrin' ? 'attackers' : 'defenders') ? .5 : 0;
      const against = war[side === 'attackers' ? 'defenders' : 'attackers'].some(id => yours.has(id));
      if (spared && against) continue;
      // An enemy answers a push of yours.
      const answers = (war.fates ?? []).some(fate => fate.by === 'you' && fate.side !== side) && rival.mood < -15 ? 2.5 : 0;
      want('tide', cares + answers, { war: war.id, option: side });
    }
  }
  const alive = Object.values(world.nations).filter(nation => nation.life && isRunnable(nation) && !nation.owner);
  const sample = new Set([...rival.favourites.map(item => world.nations[item.nation]).filter(Boolean), ...Array.from({ length: 6 }, () => pick(alive, next()))]);
  if (!spared && rival.mood < -30) for (const id of yours) sample.add(world.nations[id]);
  for (const nation of sample) {
    const mine = own.has(nation.id) ? 3 : 1;
    const target = nation.id;
    const { stability, prosperity } = nation.life;
    const harm = own.has(target) ? 0 : yours.has(target) ? (spared ? 0 : rival.mood < -30 ? 3 : .6) : 1;
    want('bless', mine * (prosperity < 45 ? 1.5 : .5), { target });
    want('soothe', mine * (stability < 45 ? 1.5 : .2), { target });
    want('heal', markOf(nation, 'ill', now) ? mine * 2 : 0, { target });
    want('ward', own.has(target) && !(nation.ward?.until > now) ? 1 : 0, { target });
    want('whisper', mine * .6, { target, option: nature.lean });
    want('stir', harm * (stability < 50 ? 1 : .3), { target });
    want('blight', harm * .8, { target });
    want('cure', illIn(nation) > .01 ? mine * 2 : 0, { target });
    want('rainbow', mine * .5, { target });
    want('plague', harm * .5, { target });
    want('death', harm * (markOf(nation, 'ill', now) ? 2 : .3), { target });
    want('prophet', mine, { target, option: creedOf(world, rival) });
    want('regime', stability < 50 ? harm : 0, { target, option: nation.democratic ? 'One-party republic' : 'Absolute monarchy' });
    want('muse', mine * (prosperity > 40 ? .7 : .1), { target });
    want('shield', own.has(target) && !(nation.shield?.until > now) ? 1 : 0, { target });
    want('topple', harm * (stability < 50 ? 1 : .3), { target });
    want('cataclysm', harm * .3, { target, option: ['great-quake', 'great-storm', 'eruption'][Math.floor(next() * 3)] });
    want('hatred', own.has(target) ? 0 : harm * .12, { target });
    want('peace', mine * .12, { target });
    // A map redrawn too often is no map at all.
    if (now - (world.landAt ?? 0) > 700 * GAME_DAY) want('divide', harm * .06, { target });
    want('sicken', harm * (hasTrait(nation, 'frail') ? 1.5 : .6), { target });
    if (nation.democratic && nation.nextElectionAt && nation.nextElectionAt - now < 200 * GAME_DAY) want('sway', nature.loves.some(trait => hasTrait(nation, trait)) ? 1.5 : .8, { target, option: nature.loves.some(trait => hasTrait(nation, trait)) ? 'incumbent' : 'challenger' });
    const neighbour = alive.find(other => other !== nation && nearby(nation, other));
    if (neighbour) {
      const status = relationBetween(world, target, neighbour.id)?.status;
      want('distrust', status === 'rival' || own.has(neighbour.id) ? 0 : harm, { target, other: neighbour.id });
      if (now - (world.landAt ?? 0) > 700 * GAME_DAY) want('unite', status === 'allied' ? .06 : 0, { target, other: neighbour.id });
      want('mend', status === 'rival' ? mine : .2, { target, other: neighbour.id });
    }
  }
  return list;
}

// Once a game day, a god may act.
export function rivalTurn(world, rival, day, real, emit) {
  const temper = TEMPERS[world.watcher.temper] ?? TEMPERS.off;
  const next = stream(`${world.id}:rival:${rival.id}:${day}`);
  const now = domesticTime(world, real);
  rival.mood = Math.round(rival.mood * .994 * 100) / 100;
  offerTruce(world, rival, next, now);
  // Gods grow as they learn, and lean on what they love.
  const { level } = levelAt(rival.points);
  const nature = natureOf(rival.id);
  rival.domains[nature.domain] = Math.min(10, Math.ceil(level * .7));
  if (next() >= temper.rate) return;
  const options = wishes(world, rival, nature, next, now, world.watcher.temper === 'gentle').map(([weight, request]) => [weight, request, quote(world, rival, request, real)])
    .filter(([,, terms]) => !terms.blocked && (terms.chance ?? 1) > .35);
  let point = next() * options.reduce((sum, [weight]) => sum + weight, 0);
  const chosen = options.find(([weight]) => (point -= weight) < 0);
  if (chosen) cast(world, rival, chosen[1], real, emit);
}

function offerTruce(world, rival, next, now) {
  const { watcher } = world;
  if (watcher.offer?.until <= now) watcher.offer = null;
  if (watcher.offer || rival.truceUntil > now || watcher.temper !== 'fierce' || rival.mood > -10 || rival.mood < -70 || next() >= .012) return;
  watcher.offer = { from: rival.id, until: now + 40 * GAME_DAY };
}

export function answerOffer(world, accept, real) {
  const { watcher } = world;
  if (!watcher.offer) throw new Error('That offer has passed.');
  const rival = watcher.rivals.find(item => item.id === watcher.offer.from);
  const now = domesticTime(world, real);
  watcher.offer = null;
  if (accept) Object.assign(rival, { truceUntil: now + 365 * GAME_DAY, mood: Math.max(rival.mood, 0) + 15 });
  else rival.mood = Math.max(-100, rival.mood - 10);
}
