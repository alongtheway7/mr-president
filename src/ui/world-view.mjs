// The World screen: vitals along the top, the stories that matter most, followed countries and the latest line of news.
import { CONDITIONS } from '../pulse.mjs';
import { alertsOn, followedNations, follows } from './follow.mjs';
import { conditionTint, icon, iconFor, tintFor } from './icons.mjs';
import { app, byId, gameDate, html, shortDate } from './store.mjs';

const nationOf = id => app.nations.get(id);
const nameOf = id => nationOf(id)?.name ?? id;
const strong = level => ['headline', 'epoch'].includes(level);
export const dayOf = at => { const date = gameDate(at); return date && Number.isFinite(+date) ? shortDate.format(date) : ''; };

// How a number has moved over the last month of game time, and whether that is welcome.
const VITALS = [
  { key: 'wars', icon: 'war', one: 'war', many: 'wars', title: 'Wars', bad: 1, view: 'pulse', filter: 'war', kinds: ['war'] },
  { key: 'plagues', icon: 'plague', one: 'country ill', many: 'countries ill', title: 'Sickness', bad: 1, view: 'plague', filter: 'plague', kinds: ['health'] },
  { key: 'revolts', icon: 'revolt', one: 'country in revolt', many: 'in revolt', title: 'Unrest', bad: 1, view: 'pulse', filter: 'revolt', kinds: ['politics', 'revolution'] },
  { key: 'thriving', icon: 'thriving', one: 'country thriving', many: 'thriving', title: 'Better days', bad: -1, view: 'pulse', filter: 'thriving', kinds: ['economy', 'culture', 'construction', 'research'] },
  { key: 'tension', icon: 'tension', title: 'War and diplomacy', word: value => value >= 70 ? 'World on edge' : value >= 40 ? 'World uneasy' : 'World at ease', bad: 1, view: 'control', kinds: ['war', 'diplomacy'] },
  { key: 'economy', icon: 'market', title: 'Trade and work', word: value => value >= 60 ? 'Trade booming' : value >= 44 ? 'Trade steady' : 'World slump', bad: -1, view: 'prosperity', kinds: ['economy'] },
];

export function renderVitals() {
  const root = byId('vitals');
  const { vitals } = app.state.world ?? {};
  root.hidden = !vitals;
  if (!vitals) return;
  const markup = VITALS.map(item => {
    const { value, change } = vitals[item.key];
    const pressed = app.vital === item.key;
    const trend = change ? `<span class="trend ${change * item.bad > 0 ? 'worse' : 'better'}" title="${Math.abs(change)} ${change > 0 ? 'more' : 'fewer'} than a month ago">${icon(change > 0 ? 'up' : 'down')}<span class="visually-hidden">${change > 0 ? 'rising' : 'falling'}</span></span>` : '';
    const text = item.word ? `<strong>${item.word(value)}</strong>` : `<strong>${value}</strong> <span>${value === 1 ? item.one : item.many}</span>`;
    return `<button type="button" class="vital" data-cmd="vital" data-id="${item.key}" aria-pressed="${pressed}" style="--tint:${conditionTint(item.filter)}">${icon(item.icon)}<span>${text}</span>${trend}</button>`;
  }).join('');
  if (app.vitalsMarkup === markup) return;
  app.vitalsMarkup = markup;
  const focused = document.activeElement?.dataset?.cmd === 'vital' ? document.activeElement.dataset.id : null;
  root.innerHTML = markup;
  if (focused) root.querySelector(`[data-id="${focused}"]`)?.focus();
}

export const vitalOf = key => VITALS.find(item => item.key === key);

export function rankedStories() {
  const wanted = vitalOf(app.vital)?.kinds;
  return (app.state.world?.stories ?? []).filter(story => !wanted || wanted.includes(story.kind))
    .map(story => ({ ...story, rank: story.score + (story.nations.some(follows) ? 40 : 0) })).sort((a, b) => b.rank - a.rank);
}

export const nationChip = id => nationOf(id) ? `<button type="button" class="chip" data-cmd="map-select" data-id="${html(id)}">${html(nameOf(id))}</button>` : '';

function storyCard(story) {
  const open = app.storyOpen === story.id;
  const bar = story.progress === null ? '' : `<span class="bar" role="img" aria-label="${html(story.measure)}: ${story.progress}%" title="${html(story.measure)}"><i style="width:${Math.max(3, story.progress)}%"></i></span>`;
  const own = app.state.world.watcher;
  const more = open ? `<div class="story-more"><div class="chips">${story.nations.slice(0, 8).map(nationChip).join('')}</div>
    <div class="actions">
      ${story.warId ? `<button type="button" class="button" data-cmd="watch-battle" data-id="${html(story.warId)}">Watch the front</button>` : ''}
      ${story.warId && own ? `<button type="button" class="button" data-cmd="power" data-id="tide" data-war="${html(story.warId)}"${own.level < 5 ? ' disabled' : ''}>Lean on war</button>
        <button type="button" class="button" data-cmd="power" data-id="rally" data-war="${html(story.warId)}"${own.level < 4 ? ' disabled' : ''}>Draw ally in</button>
        <button type="button" class="button" data-cmd="power" data-id="ceasefire" data-war="${html(story.warId)}"${own.level < 6 ? ' disabled' : ''}>Ceasefire</button>` : ''}
    </div></div>` : '';
  return `<li class="story${open ? ' open' : ''}" style="--tint:${tintFor(story.kind, story.type)}">
    <button type="button" class="story-main" data-cmd="story" data-id="${html(story.id)}" aria-expanded="${open}">
      ${icon(iconFor(story.kind, story.type))}
      <span class="story-text"><strong>${html(story.title)}</strong>${story.why ? `<span class="why">${html(story.why)}</span>` : ''}${story.contested ? '<span class="why unseen">Another god is pulling on this.</span>' : ''}${story.hand ? `<span class="why hand">${icon('hand')}Your doing, in part</span>` : ''}${bar}
      ${story.next ? `<span class="next"><span class="visually-hidden">What may come next: </span>${html(story.next)}</span>` : ''}</span>
    </button>${more}</li>`;
}

export const eventRow = event => `<li class="event${strong(event.level) ? ' strong' : ''}" style="--tint:${tintFor(event.kind, event.type)}">${icon(iconFor(event.kind, event.type))}
  <div><p>${html(event.message)}</p>${event.why ? `<p class="why">${html(event.why)}</p>` : ''}${event.hand ? `<p class="why hand">${icon('hand')}Your doing, in part</p>` : ''}</div></li>`;

function digest() {
  if (!app.digest?.length) return '';
  return `<section class="digest"><header><h2>While you were away</h2><button type="button" class="icon-button" data-cmd="digest-close" aria-label="Dismiss">${icon('close')}</button></header>
    <ol class="events">${app.digest.map(eventRow).join('')}</ol></section>`;
}

function following() {
  const nations = followedNations().map(nationOf).filter(Boolean);
  if (!nations.length) return `<section><h2>Following</h2><p class="quiet-text">Open a country and follow it to keep it here. Its stories move to the top.</p></section>`;
  const rows = nations.map(nation => `<li><button type="button" class="row" data-cmd="map-select" data-id="${html(nation.id)}" style="--tint:${conditionTint(nation.condition)}">
    ${icon(nation.condition ?? 'calm')}<strong>${html(nation.name)}</strong><span>${CONDITIONS[nation.condition] ?? ''}</span></button></li>`).join('');
  return `<section><header><h2>Following</h2><button type="button" class="text-button" data-cmd="alerts" aria-pressed="${alertsOn()}">${icon('bell')}${alertsOn() ? 'Alerts on' : 'Alert me'}</button></header><ul class="rows">${rows}</ul></section>`;
}

export { renderTimeline } from './timeline-view.mjs';
export function renderWorld(extras = '', lead = '', fate = '', era = '') {
  const { world } = app.state;
  if (!world) return `<section><h2>No world yet</h2><p class="quiet-text">It will appear here once the administrator opens one.</p></section>`;
  const stories = rankedStories();
  const filter = vitalOf(app.vital);
  const shown = stories.slice(0, app.moreStories ? 14 : 5);
  const title = filter ? `<header><h2>${filter.title}</h2>
    <button type="button" class="text-button" data-cmd="vital" data-id="${filter.key}">Show everything</button></header>` : '<h2>What the world is doing</h2>';
  const covered = new Set(shown.map(story => story.title));
  const latest = (world.news ?? []).filter(item => !covered.has(item.message) && (!filter || filter.kinds.includes(item.kind))).slice(0, 6);
  return `${era}${lead}${digest()}<section>${title}
      ${shown.length ? `<ol class="stories">${shown.map(storyCard).join('')}</ol>` : `<p class="quiet-text">${filter ? 'Nothing of the kind is under way. Enjoy it while it lasts.' : 'The world is holding its breath. The first stories will appear here.'}</p>`}
      ${stories.length > 5 ? `<button type="button" class="text-button" data-cmd="more-stories">${app.moreStories ? 'Show fewer' : `Show ${stories.length - 5} more`}</button>` : ''}</section>
    ${extras}
    ${fate}
    ${following()}
    <section><header><h2>Latest</h2><button type="button" class="text-button" data-cmd="tab" data-id="chronicle">Open the chronicle</button></header>
      <ol class="events">${latest.map(eventRow).join('')}</ol></section>`;
}

export function renderTicker() {
  const root = byId('ticker');
  const items = app.state.world?.ticker ?? [];
  root.hidden = !items.length;
  if (!items.length) return;
  const newest = items[0].id;
  if (app.tickerId === newest) return;
  const first = app.tickerId === undefined;
  app.tickerId = newest;
  root.innerHTML = `<ol>${items.slice(0, 6).map((item, index) => `<li class="${index || first ? '' : 'fresh'}${strong(item.level) ? ' strong' : ''}" style="--tint:${tintFor(item.kind)}">
    <button type="button" data-cmd="ticker" data-id="${html(item.nations[0] ?? '')}">${icon(iconFor(item.kind))}<span>${html(item.message)}</span></button></li>`).join('')}</ol>`;
}
