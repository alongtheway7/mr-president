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

const between = (level, low, high) => low + (high - low) * (level - 1) / (MAX_LEVEL - 1);
export const influenceCap = level => Math.round(between(level, 160, 800) / 10) * 10;
// Each game day. At 192×, a real hour holds eight game days: about 3 an hour at first and 20 at the top.
export const influencePerDay = level => between(level, .4, 2.5);
// A temple is Influence spent once that pays for as long as it stands, and pays more the more its people love you.
export const TEMPLE_NEEDS = 25; // devotion
export const TEMPLE_KEEPS = 8;
export const templesAt = level => 1 + Math.floor(level / 2);
export const templeCost = standing => 40 + standing * 20;
export const templePays = devotion => .12 + Math.min(100, devotion) * .0014;
export const favouritesAt = level => level >= 19 ? 3 : level >= 7 ? 2 : 1;
export const domainPoints = domains => Object.values(domains ?? {}).reduce((sum, value) => sum + value, 0);
export const unspentPoints = god => Math.max(0, levelAt(god.points).level - domainPoints(god.domains));
