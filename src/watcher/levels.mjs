// How a god grows: levels, ranks, Influence and the domains they specialise in.
export const MAX_LEVEL = 30;
export const RANKS = [
  { id: 'shade', name: 'Shade', from: 1, line: 'You are a chill in the room.' },
  { id: 'presence', name: 'Presence', from: 7, line: 'They have started to look over their shoulders.' },
  { id: 'spirit', name: 'Spirit', from: 13, line: 'Your name is spoken, though nobody agrees what it is.' },
  { id: 'demigod', name: 'Demigod', from: 19, line: 'Whole regions turn when you turn.' },
  { id: 'god', name: 'God', from: 25, line: 'There is nothing left that you cannot reach.' },
];
export const DOMAINS = {
  life: { name: 'Life and Death', about: 'Illness, healing and the fate of leaders' },
  war: { name: 'War', about: 'Battles, courage and truces' },
  crowns: { name: 'Crowns', about: 'Elections, unrest and the minds of rulers' },
  faith: { name: 'Faith', about: 'Protection and devotion' },
  heart: { name: 'Heart', about: 'Friendship and hatred between nations' },
  earth: { name: 'Earth', about: 'Harvests and hunger' },
};
export const DOMAIN_MOST = 10;
export const DOMAIN_COST = .03; // off the price for each point
export const DOMAIN_ODDS = .02; // added to the chance for each point
export const MASTERY = 5; // points at which backfires are half as likely

// Points from the start of a level to the start of the next.
export const pointsFor = level => 40 * level;
export function levelAt(points) {
  let level = 1;
  let left = Math.max(0, points);
  while (level < MAX_LEVEL && left >= pointsFor(level)) left -= pointsFor(level++);
  return { level, into: Math.floor(left), needed: level < MAX_LEVEL ? pointsFor(level) : null };
}
export const rankAt = level => RANKS.findLast(rank => level >= rank.from);

const progressOf = level => Math.max(0, Math.min(1, (level - 1) / (MAX_LEVEL - 1)));
export const influenceCap = level => {
  const p = progressOf(level);
  return Math.round((300 + 2100 * p + 600 * p ** 2) / 10) * 10;
};
// Each game day. Starts 10× higher than before (4/day, ~32/hr at Fast) and accelerates steeply up to 40/day at level 30.
export const influencePerDay = level => {
  const p = progressOf(level);
  return Math.round((4 + 24 * p + 12 * p ** 2) * 100) / 100;
};
export const PACES = {
  classic: { name: 'Measured', income: .25, cap: .6, start: 60, fatigue: 1, swapDays: 730, about: 'Influence builds slowly; every act must be weighed.' },
  standard: { name: 'Abundant', income: 1, cap: 1, start: 160, fatigue: 1, swapDays: 180, about: 'Rich Influence growth that accelerates sharply as you rise.' },
  almighty: { name: 'Almighty', income: 3, cap: 2, start: 600, fatigue: 0, swapDays: 0, slots: 5, about: 'Overflowing Influence, five favourites, guide any nation, and no cooldowns.' },
};
export const DOCTRINES = {
  militarize: { name: 'Prepare for war', icon: 'war', about: 'Builds factories and defenses, expands the army, and hungers for battle.' },
  conquer: { name: 'Expand borders', icon: 'clash', about: 'Arms heavily, picks quarrels with neighbours, and marches when ready.' },
  prosper: { name: 'Build wealth', icon: 'market', about: 'Invests in infrastructure, trade, and lasting national prosperity.' },
  enlighten: { name: 'Seek knowledge', icon: 'idea', about: 'Raises schools, advances technology, and modernises equipment.' },
  fortify: { name: 'Hold the peace', icon: 'ward', about: 'Strengthens defenses and order, seeks allies, and avoids reckless wars.' },
};
// A temple is Influence spent once that pays for as long as it stands, and pays more the more its people love you.
export const TEMPLE_NEEDS = 25; // devotion
export const TEMPLE_KEEPS = 8;
export const templesAt = level => 1 + Math.floor(level / 2);
export const templeCost = standing => 40 + standing * 20;
export const templePays = devotion => 1.2 + Math.min(100, devotion) * .018;
export const favouritesAt = (level, pace = 'standard') => PACES[pace]?.slots ?? (level >= 22 ? 5 : level >= 15 ? 4 : level >= 8 ? 3 : level >= 3 ? 2 : 1);
export const domainPoints = domains => Object.values(domains ?? {}).reduce((sum, value) => sum + value, 0);
export const unspentPoints = god => Math.max(0, levelAt(god.points).level - domainPoints(god.domains));
