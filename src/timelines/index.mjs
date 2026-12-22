// The historical timelines a player can enter. Every pressure is an event of record with a source; the wording is ours.
//
// A script has: name, year, ends, about, opening, moment, closing, after (the map of record to set beside the ending),
//   countries { short name: map id }, cast { short name: [leader, traits, millions of people, { name, government, stability }] },
//   feuds, friends, setup(h), goals { id: { name, about, score(h, timeline) } } and pressures, in order of date:
//   { id, on, title, weight 1-5, who: [mover, target], needs: [ids], when(h), text, why, lapse, run(h), instead(h), kind, level,
//     war: true  a choice of war, which a peaceful leader or a friendship can undo
//     fall: true a fall from power, which good order can prevent
//     grave: true an atrocity: no god may make it likelier, and preventing it is always a goal worth having
//     source     the title of the encyclopedia article that covers it }
import { GREAT_WAR } from './great-war.mjs';
import { GATHERING_STORM } from './gathering-storm.mjs';
import { BRINK } from './brink.mjs';
import { AFTER_THE_WALL } from './after-the-wall.mjs';

export const TIMELINES = { 1914: GREAT_WAR, 1938: GATHERING_STORM, 1962: BRINK, 1991: AFTER_THE_WALL };
