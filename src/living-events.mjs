// What can happen in the living world. The director in ./features/living.mjs chooses among these.
//
// Each entry:
//   id, kind      the event type and the World Wire kind it is shown as
//   level         murmur, story or headline
//   years         optional [from, to]
//   from          a mark the country must carry; that mark's event becomes the cause and the mark is used up (unless keep)
//   weight(c)     how likely this is here and now; 0 or less rules it out
//   other(c)      the second country, or null if there is none and the event cannot happen
//   run(c)        changes the world and returns the text; may set c.why
//   marks         [[tag, game days]] left on the country, which make other events possible
//
// c = { world, n, other, now, t, year, next, city, s, p, h, trait(id), mark(tag, nation), shift(changes, nation),
//       tag(tag, days, nation), neighbour(test), atWar(nation), replace(options), relate(status), calm() }
import { setBoost } from './boosts.mjs';
import { GAME_DAY } from './events.mjs';
import { beginWave, faithName, likelyFaith, STATE_NAMES } from './currents/faith.mjs';
import { beginPlague, plaguesNow } from './currents/health.mjs';
import { beginPride } from './currents/pride.mjs';
import { beginMovement, SYSTEMS } from './currents/systems.mjs';
import { MORE_EVENTS } from './more-events.mjs';
import { pick } from './seeded.mjs';

const low = (value, line) => Math.max(0, line - value) / 10;
const high = (value, line) => Math.max(0, value - line) / 10;
export const inside = (n, boxes) => {
  const [lon, lat] = n.centroid ?? [];
  return boxes.some(([west, east, south, north]) => lon >= west && lon <= east && lat >= south && lat <= north);
};
export const QUAKES = [[-125, -65, -56, 33], [-10, 60, 34, 47], [60, 105, 25, 45], [92, 180, -12, 46], [165, 180, -48, -10]];
export const VOLCANOES = [[-110, -65, -40, 24], [-25, -12, 60, 68], [10, 27, 34, 45], [92, 180, -20, 45], [28, 45, -5, 16]];
export const STORMS = [[-100, -58, 8, 35], [105, 150, 5, 42], [70, 95, 8, 25], [40, 60, -26, -10], [150, 180, -25, 5]];
export const DRY = [[-18, 55, 5, 36], [10, 42, -35, -12], [44, 78, 15, 45], [110, 155, -40, -12], [-118, -95, 18, 42], [-48, -36, -16, -2]];
const timed = (c, id, label, values, days, nation = c.n) => setBoost(nation, `event:${id}`, values, { until: c.t + days * GAME_DAY, label });
const free = c => !c.n.occupiedBy;
const authoritarian = c => !c.n.democratic;
const lines = (...options) => c => pick(options, c.next())(c);

const headed = text => text[0].toUpperCase() + text.slice(1);

const murmur = (id, kind, weight, text, extra = {}) => ({ id, kind, level: 'murmur', weight, run: text, ...extra });

export const LIVING_EVENTS = [
  ...MORE_EVENTS,
  // Politics
  { id: 'scandal', kind: 'politics', level: 'story', marks: [['scandal', 90]],
    weight: c => free(c) ? .5 + (c.trait('corrupt') ? 3 : 0) + (c.mark('resource') ? 2 : 0) : 0,
    run(c) {
      c.shift({ approval: -14, stability: -6, legislature: -8 });
      if (!c.spared && (c.trait('corrupt') || c.next() < .3)) c.n.misconduct = true;
      if (c.mark('resource')) c.because('resource');
      if (c.spared) return pick([`A minister in ${c.n.name} is caught taking bribes.`, `Leaked letters embarrass the government of ${c.n.name}.`], c.next());
      return pick([`Missing public money is traced to the office of ${c.n.leader} in ${c.n.name}.`,
        `Leaked letters embarrass ${c.n.leader} of ${c.n.name}.`, `${c.n.leader}'s closest adviser in ${c.n.name} is caught taking bribes.`], c.next());
    } },
  { id: 'resignation', kind: 'government', level: 'headline', from: 'scandal', weight: c => free(c) ? (1 + low(c.n.approval, 45) * 1.5) * c.guard : 0,
    run(c) {
      const { leader } = c.n;
      const next = c.replace({ keepParty: c.next() < .6 });
      return `${leader} resigns in ${c.n.name}. ${next} takes over.`;
    } },
  { id: 'cleared', kind: 'politics', level: 'story', from: 'scandal', weight: c => high(c.n.approval, 48) + .4,
    run(c) { c.shift({ approval: 8 }); c.n.misconduct = false; return `An inquiry clears ${c.spared ? 'the government' : c.n.leader} of ${c.n.name}.`; } },
  { id: 'protest', kind: 'politics', level: 'story', marks: [['unrest', 60]], weight: c => free(c) ? low(c.h, 52) * 1.6 + low(c.s, 45) : 0,
    run(c) {
      c.shift({ stability: -6, approval: -4 });
      c.why ??= `Happiness in ${c.n.name} has fallen to ${Math.round(c.h)}%.`;
      return pick([`Crowds fill the streets of ${c.city}.`, `Thousands march on the government in ${c.city}.`, `A general walkout empties the workshops of ${c.city}.`], c.next());
    } },
  { id: 'crackdown', kind: 'politics', level: 'story', from: 'unrest', keep: true, marks: [['ousted', 40]],
    weight: c => (authoritarian(c) ? 1.2 : .15) + (c.trait('paranoid') ? 1.5 : 0) + (c.trait('warlike') ? .6 : 0),
    run(c) {
      c.shift({ stability: 7, happiness: -7, approval: -6 });
      if (c.n.beliefs) c.n.beliefs.liberty = Math.max(0, c.n.beliefs.liberty - 5);
      return `${c.who} sends troops to clear the protests in ${c.city}.`;
    } },
  { id: 'concession', kind: 'politics', level: 'story', from: 'unrest', weight: c => .8 + (c.trait('reformer') ? 2 : 0) + (c.trait('beloved') ? 1 : 0),
    run(c) {
      c.shift({ stability: 9, happiness: 7, approval: 6 });
      if (c.n.beliefs) c.n.beliefs.liberty = Math.min(100, c.n.beliefs.liberty + 4);
      return `${c.n.leader} meets the protesters of ${c.n.name} and grants most of their demands.`;
    } },
  { id: 'uprising', kind: 'revolution', level: 'headline', from: 'unrest', marks: [['ousted', 120], ['reaction', 260]], weight: c => free(c) ? low(c.s, 32) * 2.2 * c.guard : 0,
    run(c) {
      const { leader } = c.n;
      const next = c.replace({ revolution: true });
      c.shift({ stability: 14, happiness: 10 });
      c.regime(.55);
      return `The uprising in ${c.n.name} wins. ${leader} ${c.spared ? 'gives up the office' : 'flees'} and ${next} takes power.`;
    } },
  { id: 'coup', kind: 'revolution', level: 'headline', marks: [['ousted', 120], ['unrest', 40], ['reaction', 260]],
    weight: c => free(c) ? (low(c.s, 30) * 1.4 + (c.trait('paranoid') ? low(c.s, 40) : 0)) * c.guard : 0,
    run(c) {
      const { leader } = c.n;
      c.why ??= `Order in ${c.n.name} had been failing for months.`;
      const next = c.replace({ revolution: true });
      c.n.legislatureSupport = 50;
      c.shift({ stability: 12, prosperity: -5 });
      c.regime(.6, 'One-party republic');
      return `Officers seize ${c.city}. ${next} replaces ${leader}.`;
    } },
  { id: 'plot-foiled', kind: 'politics', level: 'story', weight: c => free(c) ? (c.trait('paranoid') ? 1.3 : .12) + low(c.s, 38) * .5 : 0,
    run(c) { c.shift({ stability: 3, approval: 2 }); return `A plot against ${c.n.leader} is uncovered in ${c.city}.`; } },
  { id: 'purge', kind: 'politics', level: 'story', marks: [['ousted', 90]], weight: c => authoritarian(c) && c.trait('paranoid') ? 1.6 : 0,
    run(c) {
      c.shift({ stability: -5, happiness: -5, legislature: 10 });
      timed(c, 'purge', 'Purged officer corps', { combat: -.08 }, 120);
      c.why ??= `${c.who} trusts no one.`;
      return `${c.who} purges the generals of ${c.n.name}.`;
    } },
  { id: 'assassination', kind: 'government', level: 'headline', marks: [['unrest', 60], ['clash', 60], ['vacant', 70]],
    weight: c => free(c) && !c.spared ? (.05 + low(c.s, 40) * .35 + (c.mark('ousted') ? .5 : 0)) * c.guard : 0,
    run(c) {
      const { leader } = c.n;
      if (c.mark('ousted')) c.because('ousted');
      const next = c.replace({ keepParty: true });
      c.shift({ stability: -14, happiness: -6 });
      return `${leader} of ${c.n.name} is assassinated in ${c.place}. ${next} is sworn in under guard.`;
    } },
  { id: 'leader-ill', kind: 'government', level: 'story', marks: [['ill', 60]], weight: c => free(c) && !c.mark('ill') ? .12 + (c.trait('frail') ? 2.4 : 0) : 0,
    run(c) {
      c.shift({ stability: -4 });
      if (c.spared) return `${c.n.leader} of ${c.n.name} takes a long rest, and nobody says when it ends.`;
      return pick([`${c.n.leader} of ${c.n.name} has not been seen in public for days.`, `Doctors are called to ${c.n.leader} in ${c.city}.`], c.next());
    } },
  { id: 'leader-dies', kind: 'government', level: 'headline', from: 'ill', marks: [['vacant', 70]], weight: c => c.trait('frail') ? 1.6 : .7,
    run(c) {
      const { leader } = c.n;
      const loved = c.trait('beloved');
      const next = c.replace({ keepParty: true });
      c.shift({ stability: loved ? -4 : -8, happiness: loved ? -6 : 0 });
      if (c.spared) return `${leader} hands over the keys in ${c.n.name} and goes home to rest. ${next} inherits ${c.s < 40 ? 'a troubled country' : 'the office'}.`;
      if (loved) c.tag('martyr', 200);
      return `${leader} of ${c.n.name} has died. ${next} inherits ${c.s < 40 ? 'a troubled country' : 'the office'}.`;
    } },
  { id: 'leader-recovers', kind: 'government', level: 'story', from: 'ill', weight: () => 1.1,
    run(c) { c.shift({ approval: 9, stability: 4 }); return `${c.n.leader} returns to work in ${c.n.name}, to general relief.`; } },
  // The famous
  { id: 'famous', kind: 'culture', level: 'story', weight: c => c.famous() ? 6 : 0,
    run(c) { const fame = c.famous(); c.shift(fame.change); return fame.text(fame.name, c.city, c.n.name); } },
  // Succession
  { id: 'calm-succession', kind: 'government', level: 'story', from: 'vacant', weight: c => c.s > 50 ? 1.6 : .3,
    run(c) { c.shift({ stability: 6, approval: 8 }); return `${c.n.leader} takes the oath in ${c.n.name}, and the trains run on time.`; } },
  { id: 'snap-election', kind: 'government', level: 'story', from: 'vacant', weight: c => c.n.democratic && c.n.nextElectionAt ? 1.5 : 0,
    run(c) { c.n.nextElectionAt = c.t + 45 * GAME_DAY; c.n.candidate = true; c.shift({ stability: -3 }); return `${c.n.name} will vote within weeks. ${c.n.leader} wants a mandate of their own.`; } },
  { id: 'power-struggle', kind: 'government', level: 'story', from: 'vacant', marks: [['unrest', 60], ['ousted', 90]], weight: c => low(c.s, 55) * 1.1 + (c.n.democratic ? 0 : .5),
    run(c) { const { leader } = c.n; const next = c.replace({ keepParty: true }); c.shift({ stability: -11, approval: -5 }); return `${next} pushes ${leader} aside in ${c.n.name} before the chair is warm.`; } },
  { id: 'heirs', kind: 'revolution', level: 'headline', from: 'vacant', marks: [['unrest', 90], ['ousted', 150]], weight: c => /monarch|sultan|empire|emirate|kingdom/i.test(c.n.government) && !c.n.democratic ? 1 + low(c.s, 65) : 0,
    run(c) { c.shift({ stability: -20, prosperity: -9, happiness: -8 }); return `Two heirs claim the throne of ${c.n.name}, and both have an army.`; } },
  { id: 'martyr-rises', kind: 'politics', level: 'story', from: 'martyr', weight: () => .9,
    run(c) { c.shift({ approval: 9, happiness: 3 }); if (c.n.beliefs) c.n.beliefs.nationalism = Math.min(100, c.n.beliefs.nationalism + 6); return `Portraits of the lost leader hang in every window of ${c.city}. Their cause has never been stronger.`; } },
  { id: 'counter-revolution', kind: 'revolution', level: 'headline', from: 'reaction', marks: [['unrest', 60]], weight: c => c.n.life.former && c.n.life.former !== c.n.government ? .25 + low(c.s, 45) * .9 : 0,
    run(c) { const next = c.replace({ revolution: true }); c.restore(); c.shift({ stability: 5, happiness: -5 }); return `The old guard strikes back in ${c.n.name}. ${next} tears up the new constitution.`; } },
  { id: 'pamphlet', kind: 'politics', level: 'story', weight: c => free(c) && !c.n.life.movement ? low(c.s, 40) * .35 + (c.mark('martyr') ? .5 : 0) : 0,
    run(c) {
      const to = pick(Object.keys(SYSTEMS).filter(id => id !== c.n.government && id !== c.n.life.former), c.next());
      c.after = event => beginMovement(c.world, c.n, to, .35 + c.next() * .25, event, c.t);
      return `A pamphlet calling for ${SYSTEMS[to]} passes from hand to hand in ${c.city}.`;
    } },
  { id: 'exile-returns', kind: 'politics', level: 'story', from: 'ousted', marks: [['unrest', 40]], weight: () => .7,
    run(c) { c.shift({ stability: -7 }); return `Exiles slip back into ${c.n.name} and call for the government to fall.`; } },
  { id: 'exile-plot', kind: 'diplomacy', level: 'story', from: 'ousted', weight: () => .6, other: c => c.neighbour(n => !n.owner && !n.occupiedBy && c.relation(n)?.status !== 'allied'),
    run(c) { c.relate('rival'); c.tag('clash', 90); return `${c.other.name} shelters the exiles of ${c.n.name}, and the two governments stop speaking.`; } },
  { id: 'charter', kind: 'reform', level: 'story', weight: c => free(c) && c.trait('reformer') ? 1.3 : 0,
    run(c) {
      if (c.n.beliefs) c.n.beliefs.liberty = Math.min(100, c.n.beliefs.liberty + 7);
      c.shift({ happiness: 5, stability: 4 });
      c.why ??= `${c.n.leader} came to office promising change.`;
      return `${c.n.leader} signs a new charter of rights in ${c.city}.`;
    } },
  { id: 'separatists', kind: 'politics', level: 'story', marks: [['unrest', 80], ['breakaway', 200]], weight: c => free(c) && !c.mark('breakaway') && (c.n.population ?? 0) > 5e6 ? low(c.s, 52) * 2.4 : 0,
    run(c) { c.shift({ stability: -8 }); return `Separatists raise their own flag over ${c.city}.`; } },
  { id: 'liberation', kind: 'victory', level: 'headline', marks: [['clash', 120]],
    weight: c => c.n.occupiedBy && !c.n.owner ? (c.since('occupied') > 60 ? 4 : .2) : 0, other: c => c.world.nations[c.n.occupiedBy] ?? null,
    run(c) {
      delete c.n.occupiedBy;
      delete c.n.territoryHoldings;
      c.replace({ revolution: true });
      c.shift({ stability: 25, happiness: 25 });
      c.relate('rival');
      if (!c.other.owner) c.shift({ approval: -8, stability: -5 }, c.other);
      return `${c.n.name} throws off the rule of ${c.other.name}. ${c.n.leader} raises the old flag in ${c.place}.`;
    } },
  { id: 'resistance', kind: 'war', level: 'story', weight: c => c.n.occupiedBy ? 1.8 : 0, other: c => c.world.nations[c.n.occupiedBy] ?? null,
    run(c) { if (!c.other.owner) c.shift({ stability: -3 }, c.other); return `The resistance blows up a bridge used by ${c.other.name} near ${c.city}.`; } },

  // War and diplomacy
  { id: 'border-clash', kind: 'war', level: 'story', marks: [['clash', 90]], weight: c => free(c) && !c.atWar() ? .5 + (c.trait('warlike') ? 1.4 : 0) + (c.trait('reckless') ? .7 : 0) : 0,
    other: c => c.neighbour(n => !n.owner && !n.occupiedBy && !c.atWar(n) && c.relation(n)?.status !== 'allied'),
    run(c) {
      c.relate('rival');
      return pick([`Shots are fired on the border between ${c.n.name} and ${c.other.name}.`, `A patrol from ${c.n.name} is captured inside ${c.other.name}.`], c.next());
    } },
  { id: 'ultimatum', kind: 'diplomacy', level: 'story', from: 'clash', keep: true, weight: c => .8 + (c.trait('warlike') ? 1 : 0),
    other: c => c.neighbour(n => !n.owner && c.relation(n)?.status === 'rival'),
    run(c) { c.shift({ approval: 4 }); return `${c.n.leader} of ${c.n.name} gives ${c.other.name} ten days to back down.`; } },
  { id: 'border-talks', kind: 'diplomacy', level: 'story', from: 'clash', weight: c => .7 + (c.trait('reformer') ? 1 : 0),
    other: c => c.neighbour(n => !n.owner && c.relation(n)?.status === 'rival' && !c.relation(n).historical),
    run(c) { c.relate(null); c.shift({ stability: 3 }); return `${c.n.name} and ${c.other.name} agree a border line and shake hands.`; } },
  { id: 'mutiny', kind: 'war', level: 'story', weight: c => c.atWar() ? .5 + low(c.s, 50) : 0, marks: [['unrest', 40]],
    run(c) { timed(c, 'mutiny', 'Mutiny in the ranks', { combat: -.12 }, 12); c.shift({ stability: -5 }); return `Soldiers of ${c.n.name} refuse orders at the front.`; } },
  { id: 'war-hero', kind: 'war', level: 'story', weight: c => c.atWar() ? .9 : 0,
    run(c) { timed(c, 'hero', 'A hero at the front', { combat: .12 }, 15); c.shift({ approval: 5 }); return `A young captain from ${c.city} holds a hopeless position and becomes a legend in ${c.n.name}.`; } },
  { id: 'refugees', kind: 'diplomacy', level: 'story', weight: c => free(c) && !c.atWar() ? .9 : 0, marks: [['refugees', 60]],
    other: c => c.neighbour(n => c.atWar(n) || c.mark('hunger', n) || c.mark('disaster', n)),
    run(c) {
      const people = c.other.population ? Math.round(c.other.population * .002) : 0;
      if (people) { c.other.population -= people; if (c.n.population) c.n.population += people; }
      c.shift({ stability: -4, prosperity: -2 });
      if (c.atWar(c.other)) c.why ??= `${c.other.name} is at war.`;
      else c.because(c.mark('hunger', c.other) ? 'hunger' : 'disaster', c.other);
      return `Families fleeing ${c.other.name} cross into ${c.n.name}.`;
    } },
  { id: 'refugees-welcome', kind: 'politics', level: 'story', from: 'refugees', weight: () => .8,
    run(c) { c.shift({ prosperity: 4, happiness: 3 }); return `Newcomers reopen the empty streets of ${c.city}.`; } },
  { id: 'refugees-backlash', kind: 'politics', level: 'story', from: 'refugees', marks: [['unrest', 50]], weight: c => .3 + low(c.p, 50),
    run(c) { c.shift({ stability: -5, happiness: -3 }); return `Anger over the refugee camps spills into the streets of ${c.city}.`; } },
  { id: 'aid', kind: 'diplomacy', level: 'story', weight: c => free(c) && c.p > 52 ? 1 : 0, other: c => c.neighbour(n => c.mark('disaster', n) || c.mark('hunger', n)),
    run(c) {
      c.because(c.mark('disaster', c.other) ? 'disaster' : 'hunger', c.other);
      c.shift({ happiness: 4, stability: 3 }, c.other);
      if (c.relation(c.other)?.status === 'rival' && !c.relation(c.other).historical) {
        c.relate(null);
        return `Old enemies help each other: ${c.n.name} sends relief to ${c.other.name}, and the feud ends.`;
      }
      return `Relief trains from ${c.n.name} reach ${c.other.name}.`;
    } },
  { id: 'trade-row', kind: 'diplomacy', level: 'story', weight: c => free(c) ? .5 : 0, other: c => c.neighbour(n => !n.owner && c.relation(n)?.status !== 'allied'),
    run(c) { c.shift({ prosperity: -3 }); c.shift({ prosperity: -3 }, c.other); c.tag('clash', 40); return `${c.n.name} and ${c.other.name} close their markets to each other over ${pick(['fishing rights', 'grain prices', 'a river dam', 'timber duties', 'a stolen design'], c.next())}.`; } },

  { id: 'land-returned', kind: 'diplomacy', level: 'story', weight: c => c.n.territoryHoldings?.some(Boolean) && !c.atWar() ? 1.2 : 0,
    other: c => c.world.nations[c.n.territoryHoldings.find(Boolean)] ?? null,
    run(c) {
      const left = c.n.territoryHoldings.map(id => id === c.other.id ? null : id);
      if (left.some(Boolean)) c.n.territoryHoldings = left; else delete c.n.territoryHoldings;
      c.shift({ happiness: 6, approval: 6 });
      return `${c.other.name} hands back the land it took from ${c.n.name}.`;
    } },

  // Nature
  { id: 'quake', kind: 'disaster', level: 'story', marks: [['disaster', 45]], weight: c => inside(c.n, QUAKES) ? .55 : 0,
    run(c) { c.shift({ prosperity: -6, stability: -4, happiness: -5, population: -.0004 }); return pick([`The ground shakes under ${c.city}.`, `An earthquake cracks open the old quarter of ${c.city}.`], c.next()); } },
  { id: 'great-quake', kind: 'disaster', level: 'headline', marks: [['disaster', 90], ['hunger', 45]], weight: c => inside(c.n, QUAKES) ? .4 : 0,
    run(c) { c.shift({ prosperity: -15, stability: -9, happiness: -12, population: -.003 }); return `A great earthquake levels much of ${c.city}.`; } },
  { id: 'eruption', kind: 'disaster', level: 'headline', marks: [['disaster', 80], ['drought', 60]], weight: c => inside(c.n, VOLCANOES) ? .3 : 0,
    run(c) { c.shift({ prosperity: -12, happiness: -9, population: -.0015 }); return `A volcano wakes near ${c.city} and turns the day dark.`; } },
  { id: 'storm', kind: 'disaster', level: 'story', marks: [['disaster', 40]], weight: c => inside(c.n, STORMS) ? .7 : .05,
    run(c) { c.shift({ prosperity: -5, happiness: -4, population: -.0003 }); return `A violent storm tears the roofs from ${c.city}.`; } },
  { id: 'great-storm', kind: 'disaster', level: 'headline', marks: [['disaster', 80]], weight: c => inside(c.n, STORMS) ? .35 : 0,
    run(c) { c.shift({ prosperity: -13, stability: -6, happiness: -10, population: -.0015 }); return `The storm of the century drowns the coast near ${c.city}.`; } },
  { id: 'flood', kind: 'disaster', level: 'story', marks: [['disaster', 45], ['sickness', 40]], weight: c => inside(c.n, DRY) ? .1 : .4,
    run(c) { c.shift({ prosperity: -6, happiness: -4, population: -.0003 }); return `Rivers burst their banks and flood ${c.city}.`; } },
  { id: 'drought', kind: 'disaster', level: 'story', marks: [['drought', 90]], weight: c => inside(c.n, DRY) ? .8 : .1,
    run(c) { c.shift({ prosperity: -5 }); return `No rain has fallen on ${c.n.name} for a season.`; } },
  { id: 'wildfire', kind: 'disaster', level: 'story', marks: [['disaster', 30]], weight: c => inside(c.n, DRY) ? .3 : .12,
    run(c) { c.shift({ prosperity: -3, happiness: -3 }); return `Fire races through the hills above ${c.city}.`; } },
  { id: 'rebuilt', kind: 'construction', level: 'story', from: 'disaster', weight: c => .6 + high(c.p, 45),
    run(c) { c.shift({ prosperity: 6, happiness: 6, stability: 4 }); return `${c.n.name} rebuilds faster than anyone thought possible.`; } },
  { id: 'relief-failure', kind: 'politics', level: 'story', from: 'disaster', marks: [['unrest', 60]], weight: c => .2 + low(c.p, 48) + (c.trait('corrupt') ? 2 : 0),
    run(c) { c.shift({ approval: -12, stability: -8 }); return `Relief money vanishes in ${c.n.name} while ${c.city} waits in the cold.`; } },
  { id: 'meteor', kind: 'strange', level: 'headline', weight: () => .012, marks: [['disaster', 40], ['faith', 90]],
    run(c) { c.shift({ happiness: -5 }); return `A meteor lights the whole sky and strikes the hills outside ${c.city}.`; } },

  // Food and health
  { id: 'famine', kind: 'disaster', level: 'headline', from: 'drought', marks: [['hunger', 90]], weight: c => .5 + low(c.p, 50) * 1.5,
    run(c) { c.shift({ prosperity: -12, happiness: -13, stability: -8, population: -.006 }); return `Famine takes hold in ${c.n.name}.`; } },
  { id: 'poor-harvest', kind: 'disaster', level: 'story', from: 'drought', marks: [['hunger', 45]], weight: () => .9,
    run(c) { c.shift({ prosperity: -6, happiness: -6 }); return `The harvest fails across ${c.n.name}, and bread doubles in price.`; } },
  { id: 'rains-return', kind: 'disaster', level: 'story', from: 'drought', weight: () => .8,
    run(c) { c.shift({ prosperity: 6, happiness: 5 }); return `The rains return to ${c.n.name}, and people dance in ${c.city}.`; } },
  { id: 'bread-riot', kind: 'politics', level: 'story', from: 'hunger', marks: [['unrest', 70]], weight: c => 1.4 + low(c.s, 50),
    run(c) { c.shift({ stability: -10, approval: -8 }); return `Hungry crowds storm the granaries of ${c.city}.`; } },
  { id: 'outbreak', kind: 'health', level: 'story', marks: [['sickness', 60]], weight: c => .3 + low(c.p, 45) * .5 + (c.mark('hunger') ? .8 : 0),
    run(c) {
      c.shift({ happiness: -5, population: -.0006 });
      if (c.mark('hunger')) c.because('hunger');
      return pick([`A fever spreads through ${c.city}.`, `The hospitals of ${c.city} are full, and nobody can name the illness.`], c.next());
    } },
  { id: 'plague-begins', kind: 'health', level: 'headline', weight: c => c.n.population > 2e6 && plaguesNow(c.world).length < 1 && c.t - (c.world.plagues?.[0]?.began ?? -Infinity) > 420 * GAME_DAY ? .1 + low(c.p, 45) * .12 : 0,
    run(c) {
      const plague = beginPlague(c.world, c.n, c.t, {});
      c.after = event => { plague.event = event.id; };
      return `${headed(plague.name)} appears in ${c.city}. No doctor there has seen it before.`;
    } },
  { id: 'epidemic', kind: 'health', level: 'headline', from: 'sickness', keep: true, marks: [['slump', 60]], weight: c => .5 + low(c.p, 45),
    run(c) { c.shift({ prosperity: -10, happiness: -11, stability: -5, population: -.004 }); return `Epidemic in ${c.n.name}. ${c.city} is sealed off.`; } },
  { id: 'sickness-spreads', kind: 'health', level: 'story', marks: [['sickness', 50]], weight: c => c.mark('sickness') ? 0 : 1.6, other: c => c.neighbour(n => c.mark('sickness', n)),
    run(c) { c.because('sickness', c.other); c.shift({ happiness: -4, population: -.0005 }); return `The sickness in ${c.other.name} crosses into ${c.n.name}.`; } },
  { id: 'cure', kind: 'health', level: 'story', from: 'sickness', weight: c => .9 + (c.n.techLevel ?? 0) / 60,
    run(c) { c.shift({ happiness: 6, stability: 3 }); return `Doctors in ${c.city} bring the outbreak under control.`; } },

  // Faith
  { id: 'prophet', kind: 'faith', level: 'story', marks: [['faith', 120]], weight: c => .22 + low(c.h, 45) * .4,
    run(c) {
      if (c.n.life.faith && !c.n.life.faith.wave) { const faith = likelyFaith(c.world, c.n, c.next()); const strength = .8 + c.next() * 1.3; c.after = event => beginWave(c.world, c.n, faith, strength, event); }
      return pick([`A preacher in ${c.city} says the end is near, and thousands listen.`, `A shepherd near ${c.city} claims to have spoken with God.`, `Pilgrims gather around a silent stranger in ${c.city}.`], c.next()); } },
  { id: 'revival', kind: 'faith', level: 'story', from: 'faith', weight: () => 1,
    run(c) { if (c.n.beliefs) c.n.beliefs.tradition = Math.min(100, c.n.beliefs.tradition + 6); c.shift({ happiness: 5, stability: 4 }); return `Temples and churches overflow as a revival sweeps ${c.n.name}.`; } },
  { id: 'faith-adopted', kind: 'reform', level: 'story', from: 'newfaith', weight: c => .9 + (c.trait('pious') ? .8 : 0),
    run(c) { const { top } = c.n.life.faith; c.n.religionPolicy = STATE_NAMES[top]; c.shift({ stability: 6, approval: 6 }); return top === 'none' ? `${c.n.name} takes religion out of its laws.` : `${c.who} makes ${faithName(c.world, top)} the faith of the state in ${c.n.name}.`; } },
  { id: 'faith-suppressed', kind: 'politics', level: 'story', from: 'newfaith', marks: [['unrest', 90], ['faith', 90]], weight: c => .3 + (c.trait('paranoid') ? 1 : 0) + (c.n.democratic ? 0 : .5),
    run(c) { const { top } = c.n.life.faith; c.shift({ stability: -9, happiness: -6 }); return `${c.who} outlaws ${top === 'none' ? 'unbelief' : faithName(c.world, top)} in ${c.n.name}. The prisons fill, and so do the secret meetings.`; } },
  { id: 'faith-tolerated', kind: 'faith', level: 'story', from: 'newfaith', weight: c => .7 + (c.trait('reformer') ? .8 : 0),
    run(c) { c.n.religionPolicy = null; c.shift({ happiness: 5, stability: 4 }); return `Old and new believers in ${c.city} agree to share the square on feast days.`; } },
  { id: 'faith-clash', kind: 'faith', level: 'story', from: 'faith', marks: [['unrest', 60]], weight: c => .5 + (c.trait('pious') ? .7 : 0),
    run(c) { c.shift({ stability: -9 }); return `The new preachers and the old faith come to blows in ${c.city}.`; } },
  { id: 'false-prophet', kind: 'faith', level: 'story', from: 'faith', weight: () => .5,
    run(c) { if (c.n.beliefs) c.n.beliefs.tradition = Math.max(0, c.n.beliefs.tradition - 4); return `The prophet of ${c.n.name} is seen boarding a night train with the collection box.`; } },

  // Culture
  { id: 'festival', kind: 'culture', level: 'story', weight: c => high(c.h, 55) * .8,
    run(c) { c.shift({ happiness: 5 }); return pick([`${c.city} celebrates for three days and nobody can agree why.`, `The great festival of ${c.city} draws visitors from every border.`], c.next()); } },
  { id: 'triumph', kind: 'culture', level: 'story', years: [1896, 2200], weight: () => .35,
    run(c) { c.shift({ happiness: 6, approval: 3 }); return `${c.n.name} wins against all odds, and strangers embrace in ${c.city}.`; } },
  { id: 'art', kind: 'culture', level: 'story', weight: c => .15 + high(c.p, 50) * .5,
    run(c) { c.shift({ happiness: 4, prosperity: 2 }); timed(c, 'art', 'An artistic awakening', { influence: .3, happiness: 3 }, 120); return `Painters and poets crowd into ${c.city}. People are calling it a golden age.`; } },
  { id: 'pride', kind: 'culture', level: 'story', years: [1970, 2200], weight: c => (c.n.beliefs?.liberty ?? 50) >= 50 ? .4 : .06,
    run(c) { if (c.n.beliefs) c.n.beliefs.equality = Math.min(100, c.n.beliefs.equality + 3); c.shift({ happiness: 5 }); c.after = event => beginPride(c.world, c.n, 1.2, event); return `${c.city} holds its biggest Pride parade yet. The floats take four hours to pass.`; } },
  { id: 'suffrage', kind: 'culture', level: 'story', years: [1860, 1975], weight: c => .35,
    run(c) { if (c.n.beliefs) c.n.beliefs.equality = Math.min(100, c.n.beliefs.equality + 5); c.shift({ stability: -2 }); return `Women march for the vote in ${c.city}, and the crowd joins them.`; } },
  { id: 'panic', kind: 'culture', level: 'story', weight: c => .25,
    run(c) { return `Parents in ${c.city} are certain that ${pick(['a new dance', 'chewing gum', 'cheap novels', 'the latest haircut', 'late-night music'], c.next())} is ruining the young.`; } },

  // Economy
  { id: 'boom', kind: 'economy', level: 'story', marks: [['boom', 120]], weight: c => free(c) ? .2 + high(c.p, 50) * .5 : 0,
    run(c) { c.shift({ prosperity: 9, happiness: 5 }); return pick([`Order books are full and wages are rising in ${c.city}.`, `Cranes crowd the skyline of ${c.city}.`], c.next()); } },
  { id: 'crash', kind: 'economy', level: 'headline', from: 'boom', marks: [['slump', 120]], weight: () => .8,
    run(c) { c.shift({ prosperity: -20, happiness: -11, stability: -7 }); return `The boom in ${c.n.name} ends in a single afternoon. Banks in ${c.city} lock their doors.`; } },
  { id: 'bank-run', kind: 'economy', level: 'story', marks: [['slump', 80]], weight: c => low(c.p, 45) * .6 + (c.trait('reckless') ? .5 : 0),
    run(c) { c.shift({ prosperity: -8, happiness: -5 }); return `Queues form outside every bank in ${c.city}.`; } },
  { id: 'layoffs', kind: 'economy', level: 'story', from: 'slump', marks: [['unrest', 60]], weight: () => 1.1,
    run(c) { c.shift({ happiness: -6, stability: -6 }); return `Factories close across ${c.n.name}, and the idle gather in ${c.city}.`; } },
  { id: 'recovery', kind: 'economy', level: 'story', from: 'slump', weight: c => .7 + (c.trait('reformer') ? .7 : 0),
    run(c) { c.shift({ prosperity: 11, happiness: 6, stability: 4 }); return `Work returns to ${c.city}. The worst seems to be over in ${c.n.name}.`; } },
  { id: 'discovery', kind: 'economy', level: 'story', marks: [['resource', 240]], weight: c => .28,
    run(c) { c.shift({ prosperity: 8 }); return `Prospectors strike ${pick(c.year >= 1860 ? ['oil', 'gold', 'copper', 'gas', 'silver'] : ['gold', 'copper', 'silver', 'coal'], c.next())} outside ${c.city}.`; } },
  { id: 'resource-boom', kind: 'economy', level: 'story', from: 'resource', keep: true, marks: [['boom', 150]], weight: () => .5,
    run(c) { c.shift({ prosperity: 10, happiness: 4 }); return `New wealth pours into ${c.city} from the diggings.`; } },
  { id: 'strike', kind: 'economy', level: 'story', marks: [['unrest', 40]], weight: c => .15 + low(c.h, 50) * .5,
    run(c) { c.shift({ prosperity: -4, stability: -3 }); return `${pick(['Dockers', 'Miners', 'Railway workers', 'Teachers', 'Drivers'], c.next())} in ${c.city} put down their tools.`; } },
  { id: 'invention', kind: 'research', level: 'story', weight: c => .1 + (c.n.techLevel ?? 0) / 160,
    run(c) { c.shift({ prosperity: 5 }); c.n.techLevel = Math.min(100, (c.n.techLevel ?? 0) + 1); return `An inventor in ${c.city} builds a machine that makes a hundred trades obsolete.`; } },

  // Strange
  { id: 'goat', kind: 'strange', level: 'story', weight: () => .012, run: c => `A village near ${c.city} elects a goat as mayor. It is polling well.` },
  { id: 'statue', kind: 'strange', level: 'story', weight: () => .012, run: c => `The largest statue in ${c.city} vanishes overnight. There are no tracks.` },
  { id: 'lights', kind: 'strange', level: 'story', weight: () => .012, marks: [['faith', 60]], run: c => `Silent lights hang over ${c.city} for an hour and then go out one by one.` },
  { id: 'clock', kind: 'strange', level: 'story', weight: () => .012, run: c => `Every clock in ${c.city} stops at the same moment. Watchmakers blame each other.` },
  { id: 'whale', kind: 'strange', level: 'story', weight: () => .012, run: c => `A whale is found alive in a lake near ${c.city}, far from any sea.` },

  // Small things
  murmur('weather', 'murmur', () => 1, lines(c => `Fog keeps the boats of ${c.city} in harbour.`, c => `Rain falls on ${c.city} from morning to night.`, c => `A warm wind blows through ${c.city}.`)),
  murmur('market', 'murmur', () => 1.2, lines(c => `The price of onions is all anyone talks about in ${c.city}.`, c => `A new market opens in ${c.city}.`, c => `Traders in ${c.city} report a quiet week.`)),
  murmur('famous-seen', 'culture', c => c.famous() ? 3 : 0, c => { const { name } = c.famous(); return pick([`${name} is spotted buying bread in ${c.city}. The baker has framed the coin.`, `Two people in ${c.city} name their baby after ${name}.`, `A café in ${c.city} renames a sandwich after ${name}.`, `Somebody in ${c.city} swears that ${name} waved at them.`], c.next()); }),
  murmur('gossip', 'murmur', c => free(c) ? 1.2 : 0, lines(c => `${c.n.leader} of ${c.n.name} is seen dining alone.`, c => `A song mocking ${c.n.leader} is popular in ${c.city}.`, c => `${c.n.leader} opens a library in ${c.city}.`)),
  murmur('crime', 'murmur', () => .8, lines(c => `A jewel thief outwits the police of ${c.city} again.`, c => `Smugglers are caught near ${c.city} with four hundred clocks.`)),
  murmur('wedding', 'murmur', () => .7, lines(c => `Two rival families of ${c.city} are joined by a wedding.`, c => `Twins are born on the night train to ${c.city}.`)),
  murmur('science', 'murmur', () => .7, lines(c => `Scholars in ${c.city} argue over an old map.`, c => `A student in ${c.city} finds a new species of beetle.`)),
  murmur('grumbling', 'murmur', c => low(c.h, 50) * 1.5, lines(c => `Slogans appear on the walls of ${c.city}.`, c => `The queues in ${c.city} are longer this month.`)),
  murmur('contentment', 'murmur', c => high(c.h, 60) * 1.2, lines(c => `The cafés of ${c.city} stay open past midnight.`, c => `Children fly kites over ${c.city}.`)),
  murmur('troops', 'murmur', c => c.atWar() ? 2 : 0, lines(c => `Trains full of recruits leave ${c.city}.`, c => `Letters from the front reach ${c.city}.`)),
  murmur('omen', 'murmur', () => .3, lines(c => `Birds circle ${c.city} for a day and a night.`, c => `An old woman in ${c.city} predicts trouble in ${c.n.name}.`)),
];

export const eventById = new Map(LIVING_EVENTS.map(entry => [entry.id, entry]));
