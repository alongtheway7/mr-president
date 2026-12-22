// One frame of the map's history: a letter for the state of each country, in the order the countries came to be.
import { domesticTime } from './clock.mjs';
import { CONDITIONS, conditionOf, fightingNations } from './pulse.mjs';

const LETTERS = Object.fromEntries(Object.keys(CONDITIONS).map((id, index) => [id, 'abcdefghi'[index]]));
export const NOBODY = '-';
const BACK = Object.fromEntries(Object.entries(LETTERS).map(([id, letter]) => [letter, id]));

export function frameOf(world) {
  const now = domesticTime(world, world.lastTick);
  const fighting = fightingNations(world);
  const wars = (world.wars ?? []).filter(war => war.status !== 'ended');
  return { state: Object.values(world.nations).map(nation => LETTERS[conditionOf(nation, fighting, now)] ?? NOBODY).join(''), wars: wars.length };
}
// What a letter stands for, or null for land without a government at the time.
export const conditionAt = letter => BACK[letter] ?? null;
