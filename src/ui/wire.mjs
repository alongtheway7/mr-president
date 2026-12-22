// The World Wire: dispatches grouped by game day, with a country-joins-war run told in one line.

export const WIRE_FILTERS = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'battles', label: 'Battles', kinds: ['battle', 'victory'] },
  { id: 'conflict', label: 'War & diplomacy', kinds: ['war', 'battle', 'victory', 'diplomacy'] },
  { id: 'politics', label: 'Politics', kinds: ['government', 'politics', 'reform', 'law', 'election', 'impeachment', 'revolution'] },
  { id: 'development', label: 'Economy & culture', kinds: ['research', 'construction', 'economy', 'culture', 'faith'] },
  { id: 'disasters', label: 'Disasters', kinds: ['disaster', 'health'] },
  { id: 'announcements', label: 'Announcements', kinds: ['world', 'announcement'] },
];

export const WIRE_ICONS = {
  war: 'M2 1l9 9 1-1 2 3-2 2-3-2 1-1-9-9zM14 1l-9 9-1-1-2 3 2 2 3-2-1-1 9-9z',
  battle: 'M3 2l5 4.6L13 2l1 1-4.6 5 4.6 5-1 1-5-4.6L3 14l-1-1 4.6-5L2 3z',
  victory: 'M8 1l2 5h5l-4 3.2L12.5 15 8 11.7 3.5 15 5 9.2 1 6h5z',
  diplomacy: 'M2 3h12v8H8l-4 3v-3H2z',
  government: 'M8 1l7 4H1zM2 6h2v6H2zm5 0h2v6H7zm5 0h2v6h-2zM1 13h14v2H1z',
  law: 'M7 1h2v2h5v1l-2 5a2.5 2.5 0 0 1-4 0L9 5v8h3v2H4v-2h3V5L8 9a2.5 2.5 0 0 1-4 0L2 4V3h5zM4 5.5 3 8h2zm8 0L11 8h2z',
  election: 'M3 7h3V5l5-4 2 3-4 3h4v8H3zm2 2v4h6V9z',
  research: 'M6 1h4v1H9v4l5 8v1H2v-1l5-8V2H6zm1.5 7L5 12h6L8.5 8z',
  construction: 'M2 14V7l4 3V7l4 3V4h4v10z',
  world: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 2c1 0 2 2 2 5s-1 5-2 5-2-2-2-5 1-5 2-5ZM3 7h10v2H3z',
};
const ICON_FOR = { politics: 'government', impeachment: 'government', revolution: 'government', reform: 'law', announcement: 'world', economy: 'construction', culture: 'victory', faith: 'world', disaster: 'battle', health: 'battle', strange: 'world' };
export const wireIcon = kind => WIRE_ICONS[kind] ?? WIRE_ICONS[ICON_FOR[kind]] ?? WIRE_ICONS.world;

const JOINED = /^(.+) joined the war on (.+)’s side\.$/;

const list = names => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

// Newest first. `dayOf` names the game day of an entry; `own` lists the viewer's country names.
export function wireGroups(entries, dayOf, own = []) {
  const days = [];
  for (const entry of entries) {
    const day = dayOf(entry);
    let group = days.at(-1);
    if (group?.day !== day) days.push(group = { day, items: [] });
    const joined = entry.kind === 'war' && entry.message.match(JOINED);
    const earlier = joined && group.items.find(item => item.side === joined[2]);
    if (earlier) {
      // The feed runs newest first, so each further match joined before the names already listed.
      earlier.names.unshift(joined[1]);
      earlier.message = `${list(earlier.names)} joined the war on ${earlier.side}’s side.`;
    } else {
      group.items.push({ kind: entry.kind, message: entry.message, ...(entry.why ? { why: entry.why } : {}), ...(entry.level && entry.level !== 'story' ? { level: entry.level } : {}), ...(joined ? { side: joined[2], names: [joined[1]] } : {}) });
    }
  }
  for (const group of days) {
    for (const item of group.items) item.own = own.some(name => name && item.message.includes(name));
  }
  return days;
}
