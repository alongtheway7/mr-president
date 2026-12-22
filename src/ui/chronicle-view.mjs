// The Chronicle: everything that has happened, searchable, with what led to what.
import { icon, iconFor, tintFor } from './icons.mjs';
import { app, html, request, toast } from './store.mjs';
import { renderAges } from './fate-view.mjs';
import { renderRecord } from './timeline-view.mjs';
import { dayOf } from './world-view.mjs';

export const TOPICS = [
  { id: 'all', name: 'Everything', kinds: [] },
  { id: 'war', name: 'War', kinds: ['war', 'battle', 'victory'] },
  { id: 'power', name: 'Power', kinds: ['politics', 'government', 'election', 'revolution', 'reform', 'impeachment', 'law'] },
  { id: 'pacts', name: 'Pacts and feuds', kinds: ['diplomacy'] },
  { id: 'ages', name: 'Ages and borders', kinds: ['era', 'borders', 'divine'] },
  { id: 'nature', name: 'Disaster and disease', kinds: ['disaster', 'health'] },
  { id: 'life', name: 'Faith, art and trade', kinds: ['faith', 'culture', 'economy', 'research', 'construction'] },
  { id: 'strange', name: 'Strange', kinds: ['strange'] },
];
export const LEVEL_NAMES = [['headline', 'Headlines only'], ['story', 'Stories'], ['murmur', 'Every murmur']];

export const chronicle = { topic: 'all', level: 'story', nation: '', search: '', events: [], next: null, loading: false, key: '', causes: new Map(), failed: false };

export function chronicleQuery(view, before = null) {
  const params = new URLSearchParams({ level: view.level, limit: '40' });
  const topic = TOPICS.find(item => item.id === view.topic);
  if (topic?.kinds.length) params.set('kinds', topic.kinds.join(','));
  if (view.nation) params.set('nation', view.nation);
  if (view.search.trim()) params.set('q', view.search.trim());
  if (before) params.set('before', before);
  return params.toString();
}

// Newer events are added above what is already on screen; older ones on request.
export async function loadChronicle(onReady, older = false) {
  const world = app.state.world?.id;
  if (!world || !app.state.world.vitals) return;
  const query = chronicleQuery(chronicle);
  const key = `${world}|${query}`;
  const newest = app.state.world.ticker?.[0]?.id;
  if (!older && chronicle.key === key && (chronicle.seen === newest || chronicle.loading)) return;
  if (older && (!chronicle.next || chronicle.loading)) return;
  const fresh = chronicle.key !== key;
  if (fresh) Object.assign(chronicle, { key, events: [], next: null, seen: null });
  chronicle.loading = true;
  if (fresh || older) onReady();
  try {
    const page = await request(`/api/chronicle?${older ? chronicleQuery(chronicle, chronicle.next) : query}`);
    if (chronicle.key !== key) return;
    const known = new Set(chronicle.events.map(event => event.id));
    const added = page.events.filter(event => !known.has(event.id));
    // Events are numbered as they are recorded, which can differ slightly from when they happened.
    chronicle.events = [...chronicle.events, ...added].sort((a, b) => b.at - a.at || b.id - a.id);
    if (older || fresh) chronicle.next = page.next;
    if (!older) chronicle.seen = newest;
    chronicle.failed = false;
  } catch (error) {
    if (chronicle.key === key) chronicle.failed = true;
    if (older) toast(error.message, true);
  } finally {
    if (chronicle.key === key) chronicle.loading = false;
  }
  onReady();
}

export async function loadCauses(id, onReady) {
  if (chronicle.causes.has(id)) {
    chronicle.causes.delete(id);
    onReady();
    return;
  }
  // Walk back through what led to this, a few steps at most.
  const chain = [];
  let wanted = chronicle.events.find(event => event.id === id)?.causes ?? [];
  try {
    for (let step = 0; step < 5 && wanted.length; step += 1) {
      const { events } = await request(`/api/chronicle?ids=${wanted.join(',')}`);
      if (!events.length) break;
      chain.push(...events);
      wanted = events.flatMap(event => event.causes ?? []).filter(cause => !chain.some(event => event.id === cause));
    }
  } catch (error) {
    toast(error.message, true);
    return;
  }
  chronicle.causes.set(id, chain);
  onReady();
}

export function byDay(events, day) {
  const days = [];
  for (const event of events) {
    const name = day(event.at);
    if (days.at(-1)?.day !== name) days.push({ day: name, events: [] });
    days.at(-1).events.push(event);
  }
  return days;
}

function row(event) {
  const chain = chronicle.causes.get(event.id);
  const strong = ['headline', 'epoch'].includes(event.level);
  const quiet = event.level === 'murmur';
  return `<li class="event${strong ? ' strong' : quiet ? ' murmur' : ''}" style="--tint:${tintFor(event.kind, event.type)}">${icon(iconFor(event.kind, event.type))}<div>
    <p>${event.nations[0] ? `<button type="button" class="event-link" data-cmd="show-nation" data-id="${html(event.nations[0])}">${html(event.message)}</button>` : html(event.message)}</p>
    ${event.why && !chain ? `<p class="why">${html(event.why)}</p>` : ''}
    ${event.hand ? `<p class="why hand">${icon('hand')}Your doing, in part</p>` : ''}
    ${event.causes?.length ? `<button type="button" class="text-button" data-cmd="causes" data-id="${event.id}" aria-expanded="${Boolean(chain)}">${chain ? 'Hide what led here' : 'What led here'}</button>` : ''}
    ${chain ? `<ol class="chain">${chain.length ? chain.map(cause => `<li><span>${html(dayOf(cause.at))}</span>${html(cause.message)}</li>`).join('') : '<li>That part of the record is lost.</li>'}</ol>` : ''}</div></li>`;
}

export function renderChronicle() {
  const nation = app.nations.get(chronicle.nation);
  const option = (value, name, chosen) => `<option value="${value}"${value === chosen ? ' selected' : ''}>${name}</option>`;
  const days = byDay(chronicle.events, dayOf);
  return `<section class="chronicle"><h2>${nation ? `The history of ${html(nation.name)}` : 'Chronicle'}</h2>
    <form class="chronicle-tools" data-chronicle>
      <label class="search-box">${icon('search')}<span class="visually-hidden">Search the chronicle</span><input type="search" name="search" placeholder="Search events" value="${html(chronicle.search)}" maxlength="60" autocomplete="off"></label>
      <label><span class="visually-hidden">Subject</span><select name="topic">${TOPICS.map(topic => option(topic.id, topic.name, chronicle.topic)).join('')}</select></label>
      <label><span class="visually-hidden">How much detail</span><select name="level">${LEVEL_NAMES.map(([id, name]) => option(id, name, chronicle.level)).join('')}</select></label>
    </form>
    ${nation ? '<button type="button" class="text-button" data-cmd="history-of" data-id="">Show the whole world</button>' : `<button type="button" class="button replay-open" data-cmd="replay">${icon('play')}Replay the map</button>${renderRecord()}${renderAges()}`}
    ${days.map(group => `<section class="day"><h3>${html(group.day)}</h3><ol class="events">${group.events.map(row).join('')}</ol></section>`).join('')}
    ${chronicle.loading ? '<div class="waiting" aria-label="Loading"><i></i><i></i><i></i></div>' : ''}
    ${!chronicle.loading && !days.length ? `<p class="quiet-text">${chronicle.failed ? 'The chronicle could not be reached. It will be tried again shortly.' : 'Nothing in the record matches.'}</p>` : ''}
    ${chronicle.next && !chronicle.loading ? '<button type="button" class="button" data-cmd="chronicle-older">Older events</button>' : ''}</section>`;
}
