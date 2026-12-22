// The frame around the map: grouped navigation, the nation header, the signed-out introduction
// and long desk sections that open on request.
import { formatDollars as treasury } from '../domestic.mjs';
import { icon, mark } from './icons.mjs';
import { amount, app, byId, compact, html, gameDate, warsFor, worldNow } from './store.mjs';

const SCREENS = [['world', 'World', 'world'], ['brief', 'Country', 'country'], ['powers', 'Powers', 'hand'], ['chronicle', 'Chronicle', 'history']];
export const isOffice = tab => !['world', 'brief', 'powers', 'chronicle', 'battle', 'admin'].includes(tab);

// The main screens. A dot marks something waiting for a decision.
export function renderScreens() {
  const own = app.state.world?.watcher;
  const waiting = own && (own.unspent || own.offer);
  const items = [...(app.watchView ? [['battle', 'Battle', 'war']] : []), ...SCREENS];
  return items.map(([id, title, sign]) => `<button type="button" class="screen" data-cmd="tab" data-id="${id}"${app.activeTab === id ? ' aria-current="page"' : ''}>${icon(sign)}<span>${title}</span>${id === 'powers' && waiting ? '<i class="dot"><span class="visually-hidden">needs a decision</span></i>' : ''}</button>`).join('');
}

const NAV_GROUPS = [
  { id: 'overview', title: 'Overview', tabs: ['office', 'agenda'],
    icon: 'M8 1 1 7h2v8h4v-5h2v5h4V7h2z' },
  { id: 'government', title: 'Government', tabs: ['council', 'economy', 'legacy'],
    icon: 'M8 1l7 4H1zM2 6h2v6H2zm5 0h2v6H7zm5 0h2v6h-2zM1 13h14v2H1z' },
  { id: 'world', title: 'World', tabs: ['foreign', 'world-council', 'intel'],
    icon: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 2c1 0 2 2 2 5s-1 5-2 5-2-2-2-5 1-5 2-5ZM3 7h10v2H3z' },
  { id: 'war', title: 'War Room', tabs: ['war-room'],
    icon: 'M2 1l9 9 1-1 2 3-2 2-3-2 1-1-9-9zM14 1l-9 9-1-1-2 3 2 2 3-2-1-1 9-9z' },
];
// The administrator's tools live in the account menu rather than the nation's navigation.
const OUTSIDE_NAV = ['admin', 'world', 'brief', 'powers', 'chronicle', 'battle'];

const badgeMarkup = (count, description) => count > 0
  ? `<span aria-label="${count} ${description}" class="office-badge">${count > 9 ? '9+' : count}</span>` : '';

// `tabs` is a list of [id, title]; `badges` maps a tab id to [count, description].
export function renderNavigation(tabs, badges) {
  const titles = new Map(tabs);
  const grouped = new Set(NAV_GROUPS.flatMap(group => group.tabs));
  if (!isOffice(app.activeTab)) return '';
  const groups = NAV_GROUPS.map(group => ({
    ...group,
    // A tab no group claims stays reachable under Overview.
    tabs: [...group.tabs, ...(group.id === 'overview' ? tabs.map(([id]) => id).filter(id => !grouped.has(id) && !OUTSIDE_NAV.includes(id)) : [])]
      .filter(id => titles.has(id)),
  })).filter(group => group.tabs.length);
  const current = groups.find(group => group.tabs.includes(app.activeTab));
  if (current) app.groupTabs[current.id] = app.activeTab;
  // With only the briefing to show, there is nothing to navigate.
  if (groups.length === 1 && groups[0].tabs.length === 1 && current) return '';
  const atWar = Boolean(app.state.nationId && warsFor(app.state.nationId).length);
  const top = groups.map(group => {
    const target = group.tabs.includes(app.groupTabs[group.id]) ? app.groupTabs[group.id] : group.tabs[0];
    const counts = group.tabs.map(id => badges[id]?.[0] ?? 0);
    const count = counts.reduce((sum, n) => sum + n, 0);
    const active = group === current;
    return `<button type="button" data-cmd="tab" data-id="${target}" data-group="${group.id}" class="nav-group${active ? ' active' : ''}${group.id === 'war' && atWar ? ' at-war' : ''}"${active ? ' aria-current="true"' : ''}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="${group.icon}"></path></svg><span>${group.title}</span>${badgeMarkup(count, 'awaiting attention')}</button>`;
  }).join('');
  const sub = current && current.tabs.length > 1 ? `<div class="nav-tabs">${current.tabs.map(id =>
    `<button type="button" data-cmd="tab" data-id="${id}" class="${app.activeTab === id ? 'active' : ''}"${app.activeTab === id ? ' aria-current="page"' : ''}>${titles.get(id)}${badgeMarkup(...(badges[id] ?? [0, '']))}</button>`).join('')}</div>` : '';
  return `<div class="nav-groups">${top}</div>${sub}`;
}

export function renderNationBar() {
  const root = byId('nation-bar');
  const nation = app.nations.get(app.state.nationId);
  const show = Boolean(nation) && isOffice(app.activeTab);
  root.hidden = !show;
  if (!show) return;
  const stats = [['Treasury', treasury(nation.treasury)], ['Approval', `${Math.round(nation.approval)}%`], ['Influence', amount(Math.floor(nation.influence))]];
  const markup = `<button type="button" class="nation-bar-name" data-cmd="tab" data-id="office" title="Open your office">${html(nation.name)}</button>
    <dl>${stats.map(([term, value]) => `<div><dt>${term}</dt><dd>${html(value)}</dd></div>`).join('')}</dl>`;
  if (app.nationBarMarkup !== markup) {
    app.nationBarMarkup = markup;
    root.innerHTML = markup;
  }
}

// The introduction a visitor sees over the map until they sign in or choose to browse.
export function renderLanding() {
  const root = byId('landing');
  const world = app.state.world;
  const show = Boolean(world && !app.state.user && !app.landingDismissed && !app.watchView && !app.forceSelection);
  root.hidden = !show;
  if (!show) {
    app.landingMarkup = '';
    root.replaceChildren();
    return false;
  }
  const date = gameDate(worldNow());
  const signIn = app.state.development ? '<button type="button" class="button" data-cmd="devlogin">Sign in</button>'
    : app.state.googleClientId ? '<div id="landing-login" class="landing-login"></div>' : '';
  const markup = `${mark(56)}<h2>A world that runs itself</h2>
    <p>${world.nations.length} countries, living through ${date.getUTCFullYear()}. Leaders rise and fall, and wars start for reasons you can trace. Watch it as long as you like. Sign in, and you get a world of your own to bend.</p>
    <div class="actions"><button type="button" class="button primary" data-cmd="browse-nations">Start watching</button>${signIn}</div>`;
  if (app.landingMarkup === markup) return false;
  app.landingMarkup = markup;
  root.innerHTML = markup;
  return true;
}

// Desk tabs that run long show their first section and fold the rest under their headings.
const FOLDING_TABS = new Set(['office', 'council', 'economy', 'foreign', 'intel', 'legacy', 'world-council']);
const KEEP_OPEN = '.office-decisions, .return-briefings, .agenda-card, .advice-card, .advisor-log-card';

export function foldSections(root, tab) {
  if (!FOLDING_TABS.has(tab)) return;
  const sections = [...root.querySelectorAll(':scope > section.card')];
  if (sections.length < 3) return;
  const used = new Map();
  sections.forEach((section, index) => {
    const heading = section.querySelector(':scope > h3, :scope > .card-title > h3');
    // Anything asking for a decision stays in view.
    if (!index || !heading || section.matches(KEEP_OPEN) || section.querySelector('.button.primary:not(:disabled), .danger-text')) return;
    const title = heading.textContent.trim();
    const repeat = used.get(title) ?? 0;
    used.set(title, repeat + 1);
    const details = document.createElement('details');
    details.className = `${section.className} folded`;
    details.dataset.panelKey = `${tab}:${title}${repeat ? `:${repeat}` : ''}`;
    const summary = document.createElement('summary');
    const titleRow = heading.parentElement === section ? heading : heading.parentElement;
    summary.append(...(titleRow === heading ? [heading] : [titleRow]));
    details.append(summary, ...section.childNodes);
    for (const attribute of section.attributes) if (attribute.name !== 'class') details.setAttribute(attribute.name, attribute.value);
    section.replaceWith(details);
  });
}

export const compactCount = value => Math.abs(value) >= 10_000 ? compact.format(value) : amount(value);
