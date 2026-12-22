// The record of what happens in the living world. Every event names its countries and, where known, its cause.
//
// world.events holds the most recent ones, newest first. The Worker copies each one to the `chronicle` table.
// nation.marks = [{ tag, until, event, message }] remembers recent trouble or luck, so later events can follow from it.
import { domesticTime, gameTimeAt } from './clock.mjs';
import { traceHand } from './watcher/hand.mjs';

export const LEVELS = ['murmur', 'story', 'headline', 'epoch'];
export const EVENTS_KEPT = 200;
const MARKS_KEPT = 8;
const MAJOR_POPULATION = 60_000_000;
// Domestic time runs at 12× the real clock, so one game day is two hours of it.
export const GAME_DAY = 7_200_000;

const KIND_LEVELS = {
  borders: 'epoch', era: 'epoch', divine: 'story', revolution: 'headline', victory: 'headline', season: 'headline', announcement: 'headline',
  election: 'story', impeachment: 'story', reform: 'story', diplomacy: 'story', war: 'story', politics: 'story', government: 'story', world: 'story',
  law: 'murmur', research: 'murmur', construction: 'murmur', battle: 'murmur',
};

export const levelRank = level => Math.max(0, LEVELS.indexOf(level));

function levelOf(world, kind, message, nations) {
  if (kind === 'world' && /^Global crisis/.test(message)) return 'epoch';
  const major = nations.some(id => (world.nations[id]?.population ?? 0) >= MAJOR_POPULATION);
  if (kind === 'war') return /declared war/.test(message) ? 'headline' : /^Fighting began/.test(message) || (/ joined the war /.test(message) && !major) ? 'murmur' : 'story';
  if (kind === 'battle') {
    // The turning point of a campaign is a story. The rest is detail for the chronicle.
    const held = message.match(/ controls (\d+) of (\d+)/);
    return held && held[1] * 2 === Number(held[2]) ? 'story' : 'murmur';
  }
  if (kind === 'diplomacy' && /opened voting/.test(message)) return 'murmur';
  if (kind === 'reform' && /priority|policy to|economy/.test(message)) return major ? 'story' : 'murmur';
  const level = KIND_LEVELS[kind] ?? 'story';
  return level === 'story' && major && ['election', 'reform'].includes(kind) ? 'headline' : level;
}

const letter = /[\p{L}\p{M}]/u;
// The countries a plain message mentions. Longer names are matched first, so Guinea is not found in Guinea-Bissau.
export function nationsIn(world, message) {
  let rest = message;
  const found = [];
  for (const nation of Object.values(world.nations).sort((a, b) => b.name.length - a.name.length)) {
    const at = rest.indexOf(nation.name);
    if (at < 0 || letter.test(rest[at - 1] ?? '') || letter.test(rest[at + nation.name.length] ?? '')) continue;
    found.push([message.indexOf(nation.name), nation.id]);
    rest = rest.replaceAll(nation.name, '\u0000');
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, id]) => id);
}

export const markOf = (nation, tag, domesticNow) => nation?.marks?.find(mark => mark.tag === tag && mark.until > domesticNow);

export function setMark(nation, tag, days, domesticNow, event) {
  nation.marks = [
    { tag, until: domesticNow + days * GAME_DAY, event: event?.id ?? null, message: event?.message ?? '' },
    ...(nation.marks ?? []).filter(mark => mark.tag !== tag && mark.until > domesticNow),
  ].slice(0, MARKS_KEPT);
}

export function clearMark(nation, tag) {
  if (nation.marks) nation.marks = nation.marks.filter(mark => mark.tag !== tag);
}

// Which kinds of recent trouble can explain an event that did not name its own cause.
const EXPLAINS = {
  revolution: ['reaction', 'unrest', 'hunger', 'slump', 'scandal', 'sickness'],
  impeachment: ['scandal'],
  election: ['scandal', 'slump', 'hunger', 'unrest', 'boom'],
  reform: ['martyr', 'ousted', 'unrest', 'scandal'],
  war: ['clash', 'ousted'],
};

// Adds an event and returns it. `details` may give level, type, nations, place, why, causes and tags.
export function recordEvent(world, kind, message, at, details = {}) {
  const nations = details.nations ?? nationsIn(world, message);
  const level = details.level ?? levelOf(world, kind, message, nations);
  let { why, causes = [] } = details;
  if (!why && !causes.length && EXPLAINS[kind] && nations.length) {
    const domesticNow = domesticTime(world, at);
    const mark = EXPLAINS[kind].map(tag => markOf(world.nations[nations[0]], tag, domesticNow)).find(Boolean);
    if (mark?.message) {
      why = mark.message;
      if (mark.event) causes = [mark.event];
    }
  }
  const event = {
    id: world.eventSequence = (world.eventSequence ?? 0) + 1, type: details.type ?? kind, kind, level, message, nations, at,
    gameAt: gameTimeAt(world, at), ...(details.place ? { place: details.place } : {}), ...(why ? { why } : {}),
    ...(causes.length ? { causes: [...new Set(causes)] } : {}), ...(details.god ? { god: details.god } : {}), ...(details.tags?.length ? { tags: details.tags } : {}),
  };
  world.events = [event, ...(world.events ?? [])];
  if (world.events.length > EVENTS_KEPT) world.events.length = EVENTS_KEPT;
  traceHand(world, event, details.act);
  const rank = levelRank(level);
  if (rank >= 1) world.living.storyAt = Math.max(world.living.storyAt ?? 0, at);
  if (rank >= 2) world.living.headlineAt = Math.max(world.living.headlineAt ?? 0, at);
  return event;
}
