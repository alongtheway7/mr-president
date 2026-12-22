// A task too dear to pay for at once can be paid in parts. The longer it takes, the likelier someone notices.
//
// world.watcher.ritual = { request, power, title, cost, paid, since, until, torn }
import { domesticTime } from '../clock.mjs';
import { GAME_DAY } from '../events.mjs';
import { chance } from '../seeded.mjs';
import { cast, titleOf } from './acts.mjs';
import { quote } from './powers.mjs';

const LASTS = 240 * GAME_DAY;
const TORN = .14;

const amountOf = (god, amount, needed) => {
  const wanted = Number.isFinite(amount) ? Math.floor(amount) : Math.floor(god.influence);
  return Math.max(0, Math.min(wanted, Math.floor(god.influence), Math.ceil(needed)));
};

export function beginRitual(world, request, amount, real, emit) {
  const { watcher } = world;
  const { god } = watcher;
  if (watcher.ritual) throw new Error('One ritual at a time. Finish it or let it go.');
  const terms = quote(world, god, request, real);
  if (terms.blocked && !terms.short) throw new Error(terms.blocked);
  if (!terms.short) throw new Error('You can afford this now. There is no need for a ritual.');
  const now = domesticTime(world, real);
  watcher.ritual = { request, power: request.power, title: titleOf(world, request), cost: terms.cost, paid: 0, since: now, until: now + LASTS, torn: 0 };
  offer(world, amount, real, emit);
}

export function offer(world, amount, real, emit) {
  const { watcher } = world;
  const { god, ritual } = watcher;
  if (!ritual) throw new Error('There is no ritual under way.');
  const given = amountOf(god, amount, ritual.cost - ritual.paid);
  if (given < 1) throw new Error('You have nothing to give yet.');
  god.influence -= given;
  ritual.paid += given;
  if (ritual.paid >= ritual.cost) complete(world, real, emit);
}

function complete(world, real, emit) {
  const { watcher } = world;
  const { god, ritual } = watcher;
  watcher.ritual = null;
  // The world has moved since it began. If the task makes no sense any more, nothing is lost.
  const held = god.influence;
  god.influence = held + ritual.cost * 6;
  const terms = quote(world, god, ritual.request, real);
  if (terms.blocked) {
    god.influence = held + ritual.paid;
    throw Object.assign(new Error(`${terms.blocked} What you gave has come back to you.`), { settled: true });
  }
  god.influence = held + terms.cost;
  cast(world, god, ritual.request, real, emit);
}

export function abandon(world) {
  const { god, ritual } = world.watcher;
  if (!ritual) throw new Error('There is no ritual under way.');
  god.influence += Math.floor(ritual.paid * .7);
  world.watcher.ritual = null;
}

// Once a game day. Gods who dislike you pull at what you are building.
export function tendRitual(world, day, real, emit) {
  const { watcher } = world;
  const { ritual } = watcher;
  if (!ritual) return;
  const now = domesticTime(world, real);
  if (ritual.until <= now) {
    watcher.god.influence += Math.floor(ritual.paid * .5);
    watcher.ritual = null;
    return;
  }
  const foe = watcher.temper === 'fierce' && watcher.rivals.find(rival => rival.mood < -12 && rival.truceUntil <= now);
  if (!foe || ritual.paid < 20 || ritual.torn >= 3 || chance(`${world.id}:torn:${day}`) >= .02) return;
  const lost = Math.ceil(ritual.paid * TORN);
  ritual.paid -= lost;
  ritual.torn += 1;
  emit('strange', 'Every candle in a dozen cities goes out at once.', { type: 'ritual-torn', level: 'story', nations: [ritual.request.target].filter(id => world.nations[id]), at: real, god: 'unseen',
    why: `Someone tore at your ritual. You lost ${lost} Influence.` });
}
