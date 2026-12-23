// Now and then another god asks for your help with a country it loves. Doing as it asks pays, and is remembered.
//
// watcher.plea = { from, power, target, other, war, option, text, pays, until }   one at a time
// watcher.pleaAt   no god asks again before this
import { GAME_DAY, markOf } from '../events.mjs';
import { domesticTime } from '../clock.mjs';
import { hasTrait } from '../leaders.mjs';
import { pick } from '../seeded.mjs';
import { influenceCap, levelAt } from './levels.mjs';
import { natureOf } from './gods.mjs';
import { POWERS, quote } from './powers.mjs';

const ASKS = .02; // chance each game day, for each god
const LASTS = 60 * GAME_DAY;
const REST = 90 * GAME_DAY;
const PAYS = 1.3; // of the price at the time of asking, so that helping never costs you
const THANKS = 35;
export const WARM = 18; // from this mood on, a god is kind to your favourites

// What this god's favourites need badly enough to ask for.
function needs(world, rival, now) {
  const yours = new Set(world.watcher.god.favourites.map(item => item.nation));
  return rival.favourites.flatMap(({ nation: id }) => {
    const nation = world.nations[id];
    if (!nation?.life || nation.occupiedBy) return [];
    const { prosperity, stability } = nation.life;
    const list = [];
    const war = world.wars.find(item => item.status === 'active' && !item.history && (item.attackers.includes(id) || item.defenders.includes(id)));
    if (war) {
      const side = war.attackers.includes(id) ? 'attackers' : 'defenders';
      // Nobody asks you to fight your own.
      if (!war[side === 'attackers' ? 'defenders' : 'attackers'].some(other => yours.has(other))) list.push({ power: 'tide', war: war.id, option: side, text: `${nation.name} is at war. Lean on it for them.` });
    }
    if (prosperity < 42) list.push({ power: 'bless', target: id, text: `${nation.name} is poor and hungry. Bless its harvest.` });
    if (stability < 42) list.push({ power: 'soothe', target: id, text: `${nation.name} is coming apart. Soothe its crowds.` });
    if (markOf(nation, 'ill', now)) list.push({ power: 'heal', target: id, text: `${nation.leader} of ${nation.name} is ill. Heal them.` });
    if (nation.democratic && nation.nextElectionAt > now + 5 * GAME_DAY && nation.nextElectionAt < now + 120 * GAME_DAY && natureOf(rival.id).loves.some(trait => hasTrait(nation, trait))) list.push({ power: 'sway', target: id, option: 'incumbent', text: `${nation.name} votes soon. Keep ${nation.leader} in office.` });
    const feud = Object.values(world.relations).find(entry => entry.status === 'rival' && !entry.historical && entry.countries.includes(id));
    const other = feud && world.nations[feud.countries.find(country => country !== id)];
    if (other?.life && !world.wars.some(item => item.status !== 'ended' && [item.attacker, item.defender].includes(id))) list.push({ power: 'mend', target: id, other: other.id, text: `${nation.name} and ${other.name} have hated each other long enough. Mend it.` });
    return list;
  });
}

// Whether what was asked for can still be done.
const stands = (world, plea, real) => { const terms = quote(world, world.watcher.god, plea, real); return !terms.blocked || terms.short; };

// Once a game day, for each god.
export function tendPlea(world, rival, next, real) {
  const { watcher } = world;
  const now = domesticTime(world, real);
  if (watcher.plea) {
    if (watcher.plea.from !== rival.id) return;
    if (watcher.plea.until <= now) close(world, rival, now, -5);
    else if (!stands(world, watcher.plea, real)) close(world, rival, now, 0);
    return;
  }
  if ((watcher.pleaAt ?? 0) > now || rival.mood < -45 || next() >= ASKS) return;
  const { level } = levelAt(watcher.god.points);
  const wanted = needs(world, rival, now).flatMap(need => {
    if (POWERS[need.power].level > level) return [];
    const terms = quote(world, watcher.god, need, real);
    return (terms.blocked && !terms.short) || terms.cost > influenceCap(level) ? [] : [{ ...need, pays: Math.round(terms.cost * PAYS) }];
  });
  if (wanted.length) watcher.plea = { from: rival.id, ...pick(wanted, next()), until: now + LASTS };
}

function close(world, rival, now, change) {
  const { watcher } = world;
  rival.mood = Math.max(-100, Math.min(100, rival.mood + change));
  watcher.plea = null;
  watcher.pleaAt = now + REST;
}

// Called for everything the player does. Trying counts: the world's answer is not yours to give.
export function answerPlea(world, act, now) {
  const { plea, god } = world.watcher;
  if (!plea || act.power !== plea.power || (plea.option && act.option !== plea.option)) return;
  const asked = plea.war ? act.war === plea.war : plea.other ? [act.target, act.other].sort().join() === [plea.target, plea.other].sort().join() : act.target === plea.target;
  if (!asked) return;
  const rival = world.watcher.rivals.find(item => item.id === plea.from);
  god.influence += plea.pays;
  world.watcher.thanked = { from: plea.from, pays: plea.pays, act: act.id };
  close(world, rival, now, THANKS);
}

export function refusePlea(world, real) {
  const { plea, rivals } = world.watcher;
  if (!plea) throw new Error('Nobody is asking any more.');
  close(world, rivals.find(item => item.id === plea.from), domesticTime(world, real), -10);
}

export const viewPlea = (world, toReal) => {
  const { plea, thanked } = world.watcher;
  return { plea: plea ? { ...plea, until: toReal(plea.until) } : null, thanked: thanked ?? null };
};
