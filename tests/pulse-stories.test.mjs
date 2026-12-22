import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { advanceWorld, emit, makeWorld, viewWorld } from '../src/world.mjs';
import { countryDetails, enableLivingWorld } from '../src/features/living.mjs';
import { conditionOf, CONDITIONS, viewVitals } from '../src/pulse.mjs';
import { viewStories } from '../src/stories.mjs';
import { setMark } from '../src/events.mjs';
import { domesticTime } from '../src/clock.mjs';
import { byDay, chronicleQuery, TOPICS } from '../src/ui/chronicle-view.mjs';
import { digestOf } from '../src/ui/follow.mjs';
import { ICONS, iconFor } from '../src/ui/icons.mjs';
import { LIVING_EVENTS } from '../src/living-events.mjs';
import { color, conditionFill, tokensCss } from '../src/ui/tokens.mjs';

const start = Date.UTC(2026, 11, 22);
const HOUR = 3_600_000;
function living(year = 1960) {
  const world = makeWorld(year, start);
  Object.assign(world, { id: 'pulse-test', speed: 192, clockChanges: [{ at: start, elapsed: 0, speed: 192 }] });
  enableLivingWorld(world);
  return world;
}

test('each condition is recognised, the most serious first', () => {
  const now = 1_000_000;
  const nation = (stability, prosperity, extra = {}) => ({ id: 'x', life: { stability, prosperity }, ...extra });
  const none = new Set();
  const marked = (tag, stability = 60) => { const n = nation(stability, 50); setMark(n, tag, 10, now, { id: 1, message: 'Because.' }); return n; };
  assert.equal(conditionOf({ id: 'x' }, none, now), null);
  assert.equal(conditionOf(nation(60, 50), none, now), 'calm');
  assert.equal(conditionOf(nation(60, 80), none, now), 'thriving');
  assert.equal(conditionOf(nation(30, 50), none, now), 'uneasy');
  assert.equal(conditionOf(marked('disaster'), none, now), 'uneasy');
  assert.equal(conditionOf(marked('unrest', 40), none, now), 'revolt');
  assert.equal(conditionOf(marked('sickness'), none, now), 'plague');
  assert.equal(conditionOf(marked('sickness'), new Set(['x']), now), 'war');
  assert.equal(conditionOf(nation(5, 50), new Set(['x']), now), 'collapsed');
  assert.equal(conditionOf(nation(60, 50, { occupiedBy: 'y' }), none, now), 'occupied');
});

test('events that follow from one another become one story', () => {
  const world = living();
  const say = (message, details) => emit(world, 'disaster', message, start + 1000, { level: 'story', nations: ['france'], ...details });
  const drought = say('No rain has fallen on France for a season.', { tags: ['drought'] });
  const famine = say('Famine takes hold in France.', { level: 'headline', tags: ['hunger'], why: drought.message, causes: [drought.id] });
  say('Something else happens in Spain.', { nations: ['spain'], tags: ['boom'] });
  assert.equal(world.stories.length, 2);
  const story = world.stories.find(entry => entry.id === famine.storyId);
  assert.equal(story.id, drought.storyId);
  assert.deepEqual([story.title, story.why, story.count, story.level], [famine.message, drought.message, 2, 'headline']);
  const shown = viewStories(world);
  assert.equal(shown[0].title, famine.message);
  assert.match(shown[0].next, /riots/);
  // Old stories make room for new ones.
  advanceWorld(world, start + 20 * HOUR);
  assert.ok(!world.stories.some(entry => entry.id === famine.storyId && entry.tagUntil < domesticTime(world, world.lastTick)));
});

test('the view carries conditions, vitals, stories and the ticker, and nothing private', () => {
  const world = living(2026);
  for (let at = start + HOUR / 2; at <= start + 12 * HOUR; at += HOUR / 2) advanceWorld(world, at);
  const view = viewWorld(world, null).world;
  assert.ok(view.nations.filter(nation => nation.condition).every(nation => CONDITIONS[nation.condition]));
  assert.ok(view.nations.filter(nation => nation.condition).length > 200);
  assert.deepEqual(Object.keys(view.vitals), ['wars', 'plagues', 'revolts', 'tension', 'economy', 'thriving']);
  assert.equal(view.vitals.wars.value, view.wars.filter(war => war.status !== 'ended').length);
  assert.ok(view.stories.length > 0 && view.stories.length <= 14);
  for (const story of view.stories) {
    assert.match(story.title, /[.!]$/, story.title);
    assert.doesNotMatch(`${story.title}${story.why}${story.next}`, /undefined|NaN/);
    assert.ok(story.progress === null || (story.progress >= 0 && story.progress <= 100));
  }
  assert.ok(view.ticker.length <= 16);
  assert.ok(view.nations.every(nation => !nation.marks) && !view.trends);
  assert.ok(viewVitals(world).economy.value > 20);
  assert.ok(JSON.stringify(world).length < 1_900_000);
});

test('worlds under the earlier rules still have a view', () => {
  const view = viewWorld(makeWorld(1914, start), null).world;
  assert.equal(view.vitals, undefined);
  assert.equal(view.stories, undefined);
});

test('a country can be looked at closely', () => {
  const world = living();
  for (let at = start + HOUR; at <= start + 24 * HOUR; at += HOUR) advanceWorld(world, at);
  const details = countryDetails(world, world.nations.france);
  assert.ok(details.trends.happiness.length >= 5);
  assert.ok(details.trends.happiness.length <= 18);
  assert.ok(details.prospects.length > 0 && details.prospects.every(item => item.label && item.share <= 100));
  assert.ok(details.friends.every(id => world.nations[id]));
});

test('the chronicle asks for what was chosen and groups it by day', () => {
  const query = new URLSearchParams(chronicleQuery({ level: 'headline', topic: 'war', nation: 'peru', search: ' coup ' }, 50));
  assert.deepEqual(Object.fromEntries(query), { level: 'headline', limit: '40', kinds: 'war,battle,victory', nation: 'peru', q: 'coup', before: '50' });
  assert.deepEqual(byDay([{ at: 3 }, { at: 3 }, { at: 1 }], at => `day ${at}`).map(group => [group.day, group.events.length]), [['day 3', 2], ['day 1', 1]]);
  // Every kind of event belongs to a subject, so nothing can only be found under Everything.
  const covered = new Set(TOPICS.flatMap(topic => topic.kinds));
  assert.deepEqual([...new Set(LIVING_EVENTS.map(entry => entry.kind))].filter(kind => kind !== 'murmur' && !covered.has(kind)), []);
});

test('the digest picks the biggest news since the last visit, one item for each country', () => {
  const events = [
    { id: 1, at: 5, level: 'headline', kind: 'war', nations: ['a'] }, { id: 2, at: 20, level: 'headline', kind: 'war', nations: ['a'] },
    { id: 3, at: 21, level: 'headline', kind: 'war', nations: ['a'], why: 'Because.' }, { id: 4, at: 22, level: 'epoch', kind: 'world', nations: [] },
    { id: 5, at: 23, level: 'headline', kind: 'war', nations: ['b'] },
  ];
  assert.deepEqual(digestOf(events, 10, 3).map(event => event.id), [3, 4, 5]);
});

test('every event and condition has an icon, and every condition a colour', () => {
  for (const id of Object.keys(CONDITIONS)) assert.ok(ICONS[id] && conditionFill[id], id);
  for (const entry of LIVING_EVENTS) assert.ok(ICONS[iconFor(entry.kind, entry.id)], entry.id);
  assert.match(tokensCss(), /--void: #07090b;/);
});

const luminance = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
  .map(value => value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
test('text and signs stand out from the dark', () => {
  for (const [name, needed] of [['moon', 7], ['mist', 4.5], ['dim', 4.5], ['war', 4.5], ['plague', 4.5], ['revolt', 4.5], ['faith', 4.5], ['thriving', 4.5], ['uneasy', 4.5], ['collapsed', 4.5], ['occupied', 4.5], ['alert', 4.5]]) {
    const ratio = (luminance(color[name]) + .05) / (luminance(color.raise) + .05);
    assert.ok(ratio >= needed, `${name} has ${ratio.toFixed(1)}:1`);
  }
});

test('colours of the new interface come from the tokens alone', async () => {
  // The battle view and the office keep their own until they are replaced.
  const earlier = new Set(['tokens.mjs', 'battle-watch.mjs', 'battle-fx.mjs']);
  const files = [...(await readdir(new URL('../src/ui/', import.meta.url))).filter(name => name.endsWith('.mjs') && !earlier.has(name)).map(name => `../src/ui/${name}`), '../public/watcher.css'];
  for (const file of files) {
    const text = await readFile(new URL(file, import.meta.url), 'utf8');
    assert.deepEqual(text.match(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b(?![-\w])/gi)?.filter(value => /\d/.test(value) || value.length > 4) ?? [], [], file);
  }
});
