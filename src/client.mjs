import { POWERS } from './watcher/powers.mjs';
import { CIVIC_BELIEF_QUESTIONS } from './civic-belief-questions.mjs';
import { app, byId, captureOpenPanels, clamp, drawClock, ensureReference, html, hydrateNationsFromReference, landlord, legends,
  patchLiveMetrics, request, restoreOpenPanels, stateQueryParams, stripLiveMetricValues, toast } from './ui/store.mjs';
import { renderLanding, renderScreens } from './ui/shell.mjs';
import { chronicle, loadCauses, loadChronicle, renderChronicle } from './ui/chronicle-view.mjs';
import { loadCountry, renderCountry } from './ui/country-view.mjs';
import { alertFollowed, digestOf, follows, lastVisit, rememberVisit, switchAlerts, toggleFollow } from './ui/follow.mjs';
import { openingOf, renderEnding, worldList } from './ui/timeline-view.mjs';
import { companyLine, goalChoice, paceLine, renderGenesis, renderRise } from './ui/genesis.mjs';
import { PACES } from './watcher/levels.mjs';
import { icon, mark, tintFor } from './ui/icons.mjs';
import { loadQuote, pleaCard, renderHand, renderInfluence, renderPowers } from './ui/powers-view.mjs';
import { castAt, drawSky, pulseAt, pulseNews } from './ui/sky.mjs';
import { ageSummary, announceFate, eraLine, renderOmens, stakeNow } from './ui/fate-view.mjs';
import { closeMoment, forgetMoments, nextMoment, showMoment } from './ui/globe.mjs';
import { closeReplay, openReplay, toggleReplay } from './ui/replay.mjs';
import { playSound, soundOn, switchSound, wakeSound } from './ui/sound.mjs';
import { rankedStories, renderTimeline, renderTicker, renderVitals, renderWorld, vitalOf } from './ui/world-view.mjs';
import { closeForceDetail, createMapController, renderForceDetail, renderSearch } from './ui/map.mjs';
import { createLiveChannel } from './ui/live.mjs';
import { renderAdmin } from './ui/admin.mjs';

const mapController = createMapController({ renderDesk, onWatchChange });
const phoneScreen = matchMedia('(max-width: 760px)');
// Changes arrive over a live connection where the browser supports it; ordinary requests remain the fallback.
const live = typeof WebSocket === 'function' && typeof DecompressionStream === 'function'
  ? createLiveChannel({ url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`, onChange: onWorldChanged }) : null;
let changeWaiting = false;
let changeTimer = null;

const SCREENS = new Set(['world', 'brief', 'powers', 'chronicle', 'admin']);

function setWatchSheet(open) {
  byId('watch-panel').classList.toggle('expanded', open);
  byId('watch-sheet-handle').setAttribute('aria-expanded', String(open));
}

// Watching a battle gives the desk to its forces and log, and hands it back afterwards.
function onWatchChange(open) {
  if (open) {
    app.tabBeforeWatch = app.activeTab;
    app.activeTab = 'battle';
    setWatchSheet(false);
  } else if (app.activeTab === 'battle') app.activeTab = app.tabBeforeWatch ?? 'world';
  renderDesk(true);
  showLanding();
}

const refreshDesk = () => renderDesk();

function renderDesk(force = false) {
  if (!SCREENS.has(app.activeTab) && !(app.activeTab === 'battle' && app.watchView)) app.activeTab = 'world';
  if (app.activeTab === 'brief') loadCountry(app.selected, refreshDesk);
  if (app.activeTab === 'chronicle') loadChronicle(refreshDesk);
  if (app.activeTab === 'powers') loadQuote(refreshDesk);
  const screens = renderScreens();
  if (screens !== app.lastScreens) {
    app.lastScreens = screens;
    byId('screens').innerHTML = screens;
  }
  renderVitals();
  const influence = renderInfluence();
  if (influence !== app.lastInfluence) {
    app.lastInfluence = influence;
    byId('influence').innerHTML = influence;
  }
  const root = byId('desk');
  // On a phone the battle panel is a sheet over the full-screen battle, whatever tab is chosen.
  root.classList.toggle('office', app.activeTab === 'admin');
  const showBattle = Boolean(app.watchView) && (app.activeTab === 'battle' || phoneScreen.matches);
  byId('watch-panel').hidden = !showBattle;
  root.hidden = showBattle;
  // A hand on the button is not shaken off.
  if (!force && holding) return;
  // Typing is never interrupted, except in the chronicle, whose search box is put back afterwards.
  const typing = root.contains(document.activeElement) ? document.activeElement.closest('form') : null;
  if (!force && typing && !typing.matches('[data-chronicle]')) return;
  const typed = typing?.matches('[data-chronicle]') ? { name: document.activeElement.name, at: document.activeElement.selectionStart, value: document.activeElement.value } : null;
  const views = {
    battle: () => '',
    world: () => renderWorld(renderHand(), `${pleaCard()}${firstSteps()}`, renderOmens(), renderTimeline() || eraLine()),
    brief: renderCountry,
    powers: renderPowers,
    chronicle: renderChronicle,
    admin: renderAdmin,
  };
  const markup = views[app.activeTab]();
  const template = stripLiveMetricValues(markup);
  if (!force && template === app.lastDeskTemplate) {
    patchLiveMetrics(root, markup);
    drawClock();
    return;
  }
  const openPanels = captureOpenPanels(root);
  // Another screen or another country starts from the top.
  const place = `${app.activeTab}|${app.activeTab === 'brief' ? app.selected : ''}`;
  const scrollTop = app.deskPlace === place ? root.scrollTop : 0;
  app.deskPlace = place;
  app.lastDeskTemplate = template;
  root.innerHTML = markup;
  // Sections stay as the player left them, including after a visit to another tab.
  for (const key of openPanels) app.openPanels.add(key);
  restoreOpenPanels(root, app.openPanels);
  root.scrollTop = scrollTop;
  if (typed) {
    const field = root.querySelector(`form[data-chronicle] [name="${typed.name}"]`);
    if (field) {
      if (typed.name === 'search') field.value = typed.value;
      field.focus({ preventScroll: true });
      if (typed.name === 'search') field.setSelectionRange(typed.at, typed.at);
    }
  }
  drawClock();
}

function renderAccount() {
  const root = byId('account');
  const key = JSON.stringify([app.state.user, app.state.googleClientId, app.state.development]);
  if (key === app.lastAccountKey) return;
  app.lastAccountKey = key;
  if (app.state.user) {
    const admin = app.state.user.admin ? '<button type="button" class="quiet" data-cmd="tab" data-id="admin">Admin</button>' : '';
    root.innerHTML = `<span class="account-name" title="${html(app.state.user.name)}">${html(app.state.user.name)}</span>${admin}<button type="button" class="quiet" data-cmd="logout">Sign out</button>`;
    return;
  }
  if (app.state.development) {
    root.innerHTML = '<button type="button" class="button" data-cmd="devlogin">Local sign in</button>';
    return;
  }
  if (!app.state.googleClientId) {
    root.innerHTML = '<span class="subtle small">Google sign-in unavailable</span>';
    return;
  }
  root.innerHTML = '<div id="google-login"></div>';
  renderGoogle(key);
}

let googleReady = null;

// The sign-in button appears in the header and again in the introduction over the map.
function mountGoogle() {
  if (!googleReady || app.state.user) return;
  for (const id of ['google-login', 'landing-login']) {
    const mount = byId(id);
    if (!mount) continue;
    mount.replaceChildren();
    googleReady.renderButton(mount, { type: id === 'google-login' && innerWidth < 420 ? 'icon' : 'standard', theme: 'filled_black', shape: 'rectangular', text: 'signin_with' });
  }
}

function showLanding() {
  if (renderLanding()) mountGoogle();
}

async function renderGoogle(key) {
  try {
    const { nonce } = await request('/api/auth/nonce');
    for (let attempt = 0; !window.google?.accounts?.id && attempt < 25; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (key !== app.lastAccountKey) return;
    const identity = window.google?.accounts?.id;
    if (!identity || !nonce) throw new Error('Google sign-in could not load.');
    identity.initialize({
      client_id: app.state.googleClientId, nonce,
      callback: async ({ credential }) => {
        if (!await post('/api/auth/google', { credential }, 'Signed in.')) renderGoogle(key);
      },
    });
    googleReady = identity;
    mountGoogle();
  } catch (error) {
    if (key === app.lastAccountKey) byId('account').innerHTML = '<button type="button" class="quiet" data-cmd="retrylogin">Retry sign-in</button>';
    toast(error.message, true);
  }
}

function renderSound() {
  const root = byId('sound');
  root.innerHTML = icon(soundOn() ? 'sound' : 'mute');
  root.setAttribute('aria-pressed', String(soundOn()));
}

function renderNotices() {
  const announcements = (app.state.world?.announcements ?? []).slice(0, 3).filter(note => !app.dismissed.has(note.id));
  const key = JSON.stringify(announcements);
  if (key === app.lastNoticesKey) return;
  app.lastNoticesKey = key;
  byId('notices').innerHTML = announcements.map(note => `<div class="notice"><div><h3>World announcement</h3><p>${html(note.message)}</p></div><button type="button" class="quiet" data-cmd="dismiss" data-id="${html(note.id)}">Mark read</button></div>`).join('');
}

const AWAY = 2 * 3_600_000;

// Catches the reader up once per visit, if they have been away long enough to miss something.
async function prepareDigest() {
  const { world } = app.state;
  if (!world?.vitals || app.digestFor === world.id) return;
  app.digestFor = world.id;
  const since = lastVisit(world.id);
  if (!since || app.lastResponse - since < AWAY) return;
  try {
    const { events } = await request('/api/chronicle?level=headline&limit=100');
    app.digest = digestOf(events, since);
    if (app.digest.length) renderDesk(true);
  } catch { /* The world itself is already on screen. */ }
}

function followNews() {
  const { world } = app.state;
  if (!world?.vitals) return;
  const fresh = pulseNews(world.ticker, tintFor);
  alertFollowed(fresh);
  announceFate();
  const loud = fresh.filter(event => ['headline', 'epoch'].includes(event.level) || (event.level === 'story' && event.nations.some(follows)));
  if (loud.length) playSound(loud.some(event => event.level === 'epoch') ? 'epoch' : loud[0].kind);
  for (const event of fresh.filter(item => item.level === 'epoch').reverse()) showMoment(event, event.type === 'era-ends' && world.ages[0] ? ageSummary(world.ages[0]) : event.type === 'timeline-ends' ? renderEnding(world.timeline?.summary) : '');
  renderTicker();
  prepareDigest();
  if (!document.hidden) rememberVisit(world.id, app.lastResponse);
}

function applyState(payload, force = false) {
  if (!payload || !Object.hasOwn(payload, 'world')) return;
  if (!force && payload.serverNow < app.lastResponse) return;
  app.lastResponse = payload.serverNow || Date.now();
  app.clockOffset = app.lastResponse - Date.now();
  const oldWorld = app.state.world?.id;
  const lostAdmin = app.state.user?.admin && !payload.user?.admin;
  app.state = payload;
  if (oldWorld !== app.state.world?.id) {
    closeReplay();
    forgetMoments();
    if (app.referenceCache.version !== app.state.referenceVersion) app.referenceCache = { version: null, nations: {} };
    app.fleetProgress.clear();
    app.viewTouched = false;
    app.selected = '';
    app.activeTab = 'world';
    Object.assign(app, { casting: null, country: null, storyOpen: null, digest: null, tickerId: undefined });
    mapController.resetView();
  }
  hydrateNationsFromReference();
  if (app.state.referenceVersion && app.referenceCache.version !== app.state.referenceVersion) {
    ensureReference(app.state.referenceVersion, () => {
      renderDesk(true);
      mapController.paintMap();
    });
  }
  if (!app.state.user?.admin && app.activeTab === 'admin') app.activeTab = 'world';
  drawClock();
  renderAccount();
  renderNotices();
  renderDesk(force || lostAdmin);
  followNews();
  showLanding();
  renderGenesis();
  renderRise(app.state.world?.watcher);
  renderTime();
  mapController.syncMap();
}

async function readState(present) {
  const update = await live?.sync({ present });
  if (update) {
    // Live updates leave out the unchanging country records, so have those in hand before drawing.
    if (!update.referenceVersion) return update;
    await ensureReference(update.referenceVersion);
    if (app.referenceCache.version === update.referenceVersion) return update;
  }
  return request(`/api/state${stateQueryParams(present)}`);
}

// The server reports that something changed. Several reports close together need one read.
function onWorldChanged() {
  if (app.pollPending) {
    changeWaiting = true;
    return;
  }
  clearTimeout(changeTimer);
  changeTimer = setTimeout(poll, 250);
}

async function poll() {
  if (app.pollPending || app.actionPending || document.hidden) return;
  app.pollPending = true;
  try {
    const response = await readState(true);
    document.body.classList.remove('offline');
    if (!app.actionPending) applyState(response);
  } catch (error) {
    document.body.classList.add('offline');
    console.error(error);
    if (!app.lastResponse) {
      byId('account').textContent = 'Connection unavailable';
      byId('map-status').textContent = error.message;
      mapController.syncMap();
    }
  } finally {
    app.pollPending = false;
    if (changeWaiting) {
      changeWaiting = false;
      onWorldChanged();
    }
  }
}

// A different account must not reuse what the previous one was sent, in this tab or another.
function accountChanged() {
  live?.reset();
  try { localStorage.setItem('mr-account', String(Date.now())); } catch { /* Storage can be unavailable. */ }
  // Reconnect now, so the next decision can use the live connection.
  onWorldChanged();
}

async function post(path, body, message) {
  if (app.actionPending) return false;
  app.actionPending = true;
  try {
    if (path === '/api/action' && live?.open) {
      await request(`${path}?ack=1`, body);
      // The decision is saved. If this read fails, the next one shows it.
      try { applyState(await readState(false), true); } catch { /* Retried by the next poll. */ }
    } else {
      const suffix = path === '/api/action' ? stateQueryParams(false) : '';
      const response = await request(`${path}${suffix}`, body);
      if (path !== '/api/action') accountChanged();
      applyState(response, true);
    }
    if (message) toast(message);
    return true;
  } catch (error) {
    toast(error.message, true);
    return false;
  } finally {
    app.actionPending = false;
  }
}

// What an administrator does goes to the visitors' world, never to their own.
const STEWARD = new Set(['init', 'reset', 'announce', 'setSpeed']);
function act(type, fields = {}, message) {
  return post('/api/action', { type, ...fields, ...(STEWARD.has(type) ? { steward: true } : { worldId: app.state.world?.id ?? null }) }, message);
}

function openDialog(title, markup, submit, onSubmit, danger = false) {
  const dialog = byId('dialog');
  app.dialogAction = onSubmit;
  byId('dialog-form').inert = false;
  byId('dialog-title').textContent = title;
  byId('dialog-body').innerHTML = markup;
  byId('dialog-actions').innerHTML = `<button class="quiet" type="button" data-close-dialog>Cancel</button><button class="button ${danger ? 'danger' : 'primary'}" type="submit">${html(submit)}</button>`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('input, textarea, select')?.focus();
}

function fieldValues(form) {
  const fields = Object.fromEntries(new FormData(form));
  for (const key of ['year', 'spend', 'speed', 'sectors', 'amount']) if (Object.hasOwn(fields, key) && fields[key] !== '') fields[key] = Number(fields[key]);
  return fields;
}

// Before anything else, a new god needs somebody to care about.
function firstSteps() {
  const own = app.state.world?.watcher;
  if (!own || own.favourites.length) return '';
  return `<section class="first"><h2>Choose someone to raise</h2><p class="quiet-text">Open a country on the map and make it your favourite. A poor one rewards you as well as a giant: what counts is how far it rises.</p></section>`;
}

async function makeFavourite(id) {
  const own = app.state.world?.watcher;
  const name = app.nations.get(id)?.name;
  if (!own || !name) return;
  if (own.favourites.length < own.slots) {
    if (await act('favour', { nation: id }, `${name} is yours to raise.`)) castAt([id]);
    return;
  }
  openDialog(`Raise ${name} instead`, `<p>You can favour ${own.slots === 1 ? 'one nation' : `${own.slots} nations`} at your level. Whom do you let go?</p><div class="form"><label>Give up<select name="instead">${own.favourites.map(item => `<option value="${html(item.nation)}">${html(app.nations.get(item.nation)?.name)}</option>`).join('')}</select></label></div>`,
    'Change favourite', values => act('favour', { nation: id, instead: values.instead }, `${name} is yours to raise.`));
}

function renderTime() {
  const root = byId('time');
  const { clock, world } = app.state;
  const labels = ['Slow', 'Steady', 'Fast', 'Swift'];
  const markup = clock && world ? `<button type="button" class="icon-button" data-cmd="pause" aria-label="${clock.paused ? 'Let time run' : 'Stop time'}" aria-pressed="${clock.paused}">${icon(clock.paused ? 'play' : 'pause')}</button>
    <label><span class="visually-hidden">Speed</span><select data-clock>${clock.speeds.map((speed, index) => `<option value="${speed}"${speed === world.speed ? ' selected' : ''}>${labels[index] ?? `${speed}×`}</option>`).join('')}</select></label>
    <button type="button" class="time-skip" data-cmd="skip-days" data-days="30" title="Leap forward 30 days">+30d</button>` : '';
  document.body.classList.toggle('paused', Boolean(clock?.paused && world));
  if (app.lastTime === markup) return;
  app.lastTime = markup;
  root.innerHTML = markup;
}

// Going from one world to another.
async function travel(action) {
  document.body.classList.add('hush');
  const done = await post('/api/action', action);
  document.body.classList.remove('hush');
  return done;
}

// Casting takes a moment of holding still, so that nothing this large happens by a slip of the finger.
const HOLD = 850;
let holding = null;
function letGo() {
  if (!holding) return;
  clearTimeout(holding.timer);
  holding.button.classList.remove('held');
  holding = null;
}
function hold(button) {
  if (holding || button.disabled) return;
  button.classList.add('held');
  holding = { button, timer: setTimeout(() => { letGo(); release(); }, HOLD) };
}
async function release() {
  const { casting } = app;
  if (!casting?.terms || casting.sending) return;
  casting.sending = true;
  const { power, target, other, war, fate, option, boost, terms } = casting;
  document.body.classList.add('hush');
  setTimeout(() => document.body.classList.remove('hush'), 2200);
  const fields = { power, ...(target ? { target } : {}), ...(other ? { other } : {}), ...(war ? { war } : {}), ...(fate ? { fate } : {}), ...(option ? { option } : {}), boost, price: terms.cost };
  const asked = app.state.world.watcher?.thanked?.act;
  if (await act('cast', fields)) {
    const { thanked, rivals } = app.state.world.watcher;
    const friend = thanked?.act !== asked && rivals.find(rival => rival.id === thanked?.from)?.name;
    playSound('cast');
    app.casting = null;
    const places = war ? (app.state.world.wars.find(item => item.id === war) ?? {}) : null;
    const lit = places ? [places[option === 'attackers' ? 'attacker' : 'defender']].filter(Boolean) : fate ? [terms.target].filter(Boolean) : [target, other].filter(Boolean);
    if (lit[0]) mapController.frameCountry(lit[0]);
    castAt(lit);
    const seen = power === 'sight' && app.state.world.watcher.acts.find(item => item.power === 'sight');
    toast(friend ? `${friend} will not forget this. ${thanked.pays} Influence.` : seen ? seen.note : fate ? 'History has felt it.' : terms.days ? `Done. The world will answer in ${terms.days} ${terms.days === 1 ? 'day' : 'days'}.` : 'Done. It is already at work.');
    renderDesk(true);
  } else {
    casting.sending = false;
    casting.asked = 0;
    renderDesk(true);
  }
}
document.addEventListener('pointerdown', event => { const button = event.target.closest('[data-cast-button]'); if (button && event.button === 0) hold(button); });
for (const kind of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(kind, letGo);
document.addEventListener('keydown', event => { const button = event.target.closest?.('[data-cast-button]'); if (button && [' ', 'Enter'].includes(event.key)) { event.preventDefault(); if (!event.repeat) hold(button); } });
document.addEventListener('keyup', event => { if ([' ', 'Enter'].includes(event.key)) letGo(); });
// Assistive technology sends a bare click, which cannot be held.
document.addEventListener('click', event => { const button = event.target.closest('[data-cast-button]'); if (button && !button.disabled && event.detail === 0 && !holding) release(); });
document.addEventListener('contextmenu', event => { if (event.target.closest('[data-cast-button]')) event.preventDefault(); });
document.addEventListener('change', event => {
  if (event.target.matches('[data-clock]')) act('clock', { speed: Number(event.target.value) });
  else if (event.target.matches('[data-cast="option"]')) {
    app.casting.option = event.target.value || null;
    renderDesk(true);
  } else if (event.target.matches('[data-cast="war"]')) {
    app.casting.war = event.target.value || null;
    if (POWERS[app.casting.power]?.options?.[0]?.[0] === 'attackers') app.casting.option = null;
    renderDesk(true);
  } else if (event.target.name === 'timeline' && event.target.form?.id === 'genesis') event.target.form.querySelector('#moment-choice').innerHTML = goalChoice(event.target.value);
  else if (event.target.name === 'rivals' && byId('company')) document.querySelectorAll('#company').forEach(node => { node.textContent = companyLine(event.target.value); });
  else if (event.target.name === 'pace' && byId('pace-about')) document.querySelectorAll('#pace-about').forEach(node => { node.textContent = paceLine(event.target.value); });
  else if (event.target.matches('[data-away]')) act('clock', { whenAway: event.target.checked ? 'pause' : 'run' }, event.target.checked ? 'It will wait for you.' : 'It will go on without you, for three days.');
});

// A country chosen while a power is waiting for its target goes to the power.
function pickTarget(id) {
  const { casting } = app;
  const land = landlord(id);
  if (!casting?.picking || app.activeTab !== 'powers' || !app.nations.get(land)?.life) return false;
  casting[casting.picking] = land;
  pulseAt(id);
  const power = POWERS[casting.power];
  const pair = power.target === 'pair';
  casting.picking = pair && !casting.other ? 'other' : pair && !casting.target ? 'target' : null;
  renderDesk(true);
  return true;
}

async function handleCommand(target) {
  const { cmd, id, action, ...fields } = target.dataset;
  switch (cmd) {
    case 'force-map': {
      closeForceDetail();
      app.forceSelection = { warId: id };
      target.setAttribute('aria-expanded', 'true');
      renderForceDetail();
      showLanding();
      byId('map-force-detail').querySelector('button')?.focus({ preventScroll: true });
      break;
    }
    case 'close-force-map':
      closeForceDetail(true);
      showLanding();
      break;
    case 'tab':
      if (app.watchView && phoneScreen.matches) mapController.closeBattleWatch(true);
      app.activeTab = id;
      renderDesk(true);
      break;
    case 'map-select':
      byId('country-search').value = '';
      renderSearch();
      if (pickTarget(id)) mapController.frameCountry(id);
      else mapController.selectCountry(id, true);
      break;
    case 'watch-battle':
      mapController.openBattleWatch(id);
      renderForceDetail();
      break;
    case 'close-battle-watch':
      mapController.closeBattleWatch(true);
      break;
    case 'dismiss-battle-result':
      if (app.watchView) {
        app.watchView.dismissedResult = Number(id) || app.watchView.shownResult?.number;
        app.watchView.shownResult = null;
      }
      byId('watch-result-card').hidden = true;
      break;
    case 'legend-filter': {
      const same = app.legendFilter?.view === app.mapView && app.legendFilter?.key === id;
      app.legendFilter = same ? null : { view: app.mapView, key: id };
      mapController.paintMap();
      break;
    }
    case 'power': {
      const power = POWERS[id];
      app.casting = { power: id, target: fields.target ?? null, other: fields.other ?? null, war: fields.war ?? null, fate: fields.fate ?? null, option: fields.option ?? null, boost: 0 };
      if ((!['war', 'fate'].includes(power.target) || power.ally) && !app.casting.target) app.casting.picking = 'target';
      else if (power.target === 'pair' && !app.casting.other) app.casting.picking = 'other';
      if (!app.watchView) app.activeTab = 'powers';
      else mapController.closeBattleWatch(true), app.activeTab = 'powers';
      renderDesk(true);
      byId('desk').scrollTop = 0;
      if (fields.target) mapController.frameCountry(fields.target);
      break;
    }
    case 'pick':
      app.casting.picking = app.casting.picking === id ? null : id;
      renderDesk(true);
      break;
    case 'cast-option':
    case 'cast-boost':
      app.casting[cmd === 'cast-boost' ? 'boost' : 'option'] = cmd === 'cast-boost' ? Number(id) : id;
      renderDesk(true);
      document.querySelector(`#desk [data-cmd="${cmd}"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    case 'ritual': {
      const { power, target, other, war, fate, option, boost } = app.casting;
      if (await act('ritual', { power, ...(target ? { target } : {}), ...(other ? { other } : {}), ...(war ? { war } : {}), ...(fate ? { fate } : {}), ...(option ? { option } : {}), boost })) {
        app.casting = null;
        toast('It has begun. Give it more when you can.');
        if (target) castAt([target]);
        renderDesk(true);
      }
      break;
    }
    case 'ritual-give': {
      const { ritual } = app.state.world.watcher;
      if (await act('offer', {})) {
        const done = !app.state.world.watcher.ritual;
        if (done && ritual.target) castAt([ritual.target]);
        toast(done ? 'It is complete.' : 'Given.');
      }
      break;
    }
    case 'ritual-abandon':
      openDialog('Let the ritual go', '<p>Seven tenths of what you gave comes back to you.</p>', 'Let it go', () => act('abandon', {}, 'It is over.'));
      break;
    case 'cast-close':
      app.casting = null;
      renderDesk(true);
      break;
    case 'favour':
      await makeFavourite(id);
      break;
    case 'doctrine': {
      const nationId = fields.nation;
      if (await act('doctrine', { nation: nationId, doctrine: id }, 'Its rulers feel a new purpose.')) {
        if (app.country?.id === nationId) app.country.at = 0;
        loadCountry(nationId, refreshDesk);
        renderDesk(true);
      }
      break;
    }
    case 'pace':
      await act('pace', { pace: id }, `Divine reach: ${PACES[id]?.name ?? id}.`);
      break;
    case 'skip-days': {
      const days = Number(fields.days) || 30;
      if (await act('clock', { skipDays: days }, `${days} days pass.`)) {
        if (app.country) app.country.at = 0;
        renderDesk(true);
      }
      break;
    }
    case 'domain':
      await act('domain', { domain: id }, 'You feel it settle.');
      break;
    case 'respec':
      openDialog('Start over', '<p>Every point you have spent comes back to you. You can do this once every four years of this world.</p>', 'Take them back', () => act('respec', {}, 'Your points are yours again.'));
      break;
    case 'stake':
      app.stake = Number(id);
      renderDesk(true);
      document.querySelector(`#desk [data-cmd="stake"][data-id="${id}"]`)?.focus({ preventScroll: true });
      break;
    case 'omen':
      if (await act('omen', { id, stake: stakeNow() })) toast('So you have said. Now watch.');
      break;
    case 'vow':
      await act('vow', { id }, 'You have given your word.');
      break;
    case 'vow-break':
      openDialog('Break your vow', '<p>Nothing is lost but the reward. A new vow will come to mind in a while.</p>', 'Break it', () => act('vow', {}, 'It is forgotten.'));
      break;
    case 'moment-close':
      closeMoment();
      break;
    case 'replay':
      if (app.watchView) mapController.closeBattleWatch(true);
      Object.assign(app, { mapView: 'pulse', vital: null, legendFilter: null });
      byId('map-mode').value = 'pulse';
      mapController.resetView();
      await openReplay(() => mapController.paintMap());
      break;
    case 'replay-play':
      toggleReplay();
      break;
    case 'replay-close':
      closeReplay();
      break;
    case 'sound':
      switchSound();
      renderSound();
      break;
    case 'plea-refuse':
      await act('refuse', {}, 'They turn away.');
      break;
    case 'name-age': {
      const { era } = app.state.world;
      openDialog('Name this age', `<p>Whatever you say, people will believe they thought of it. You can do this once in each age.</p><div class="form"><label>What it will be called<input name="name" maxlength="40" required autocomplete="off" list="age-ideas" placeholder="${html(era.ideas[0] ?? 'the Age of …')}"></label><datalist id="age-ideas">${era.ideas.map(name => `<option value="${html(name)}"></option>`).join('')}</datalist></div>`,
        'Name it', values => act('nameAge', { name: values.name }, 'So it will be written.'));
      break;
    }
    case 'truce':
      await act('truce', { accept: fields.accept === 'true' }, fields.accept === 'true' ? 'A truce, for a year.' : 'They will remember that.');
      break;
    case 'rise-close':
      byId('rise').hidden = true;
      byId('rise').replaceChildren();
      nextMoment();
      if (app.state.world?.watcher?.unspent) {
        app.casting = null;
        app.activeTab = 'powers';
        renderDesk(true);
      }
      break;
    case 'pause':
      await act('clock', { paused: !app.state.clock?.paused });
      break;
    case 'pressure':
      app.pressureOpen = app.pressureOpen === id ? null : id;
      renderDesk(true);
      document.querySelector(`#desk [data-cmd="pressure"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    case 'ending':
      showMoment({ id: 'ending', at: app.state.world.timeline.summary.at, message: app.state.world.timeline.name, nations: [] }, renderEnding(app.state.world.timeline.summary));
      break;
    case 'temple':
      if (await act('temple', { nation: id }, 'They have begun to build.')) castAt([id]);
      break;
    case 'worlds':
      if (!app.state.worlds?.length) break;
      openDialog('Your worlds', worldList(), '', null);
      byId('dialog-actions').innerHTML = '<button type="button" class="button" data-cmd="new-world">Begin another</button>';
      break;
    case 'stay':
      app.beginning = false;
      renderGenesis();
      break;
    case 'switch-world':
      byId('dialog').close();
      await travel({ type: 'switchWorld', slot: id });
      break;
    case 'forget-world':
      openDialog('Let this world go', '<p>It ends, with everything that happened in it. What you learned there stays with you.</p>', 'Let it go', () => post('/api/action', { type: 'forgetWorld', slot: id, confirm: true }, 'It is gone.'), true);
      break;
    case 'new-world':
      if (byId('dialog').open) byId('dialog').close();
      app.beginning = true;
      renderGenesis();
      byId('genesis-root').querySelector('input')?.focus({ preventScroll: true });
      break;
    case 'vital': {
      const vital = vitalOf(id);
      const off = app.vital === id;
      app.vital = off ? null : id;
      app.mapView = off ? 'pulse' : vital.view;
      app.legendFilter = !off && vital.filter && vital.view === 'pulse' ? { view: 'pulse', key: `is-${vital.filter}` } : null;
      byId('map-mode').value = app.mapView;
      if (!app.watchView) app.activeTab = 'world';
      renderDesk(true);
      mapController.paintMap();
      break;
    }
    case 'story': {
      const story = rankedStories().find(item => item.id === id);
      if (!story) break;
      const opening = app.storyOpen !== id;
      app.storyOpen = opening ? id : null;
      if (!app.watchView) app.activeTab = 'world';
      renderDesk(true);
      if (opening && story.nations[0]) {
        mapController.frameCountry(story.nations[0]);
        story.nations.slice(0, 6).forEach(nation => pulseAt(nation, tintFor(story.kind)));
      }
      mapController.paintMap();
      document.querySelector(`#desk [data-cmd="story"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    }
    case 'more-stories':
      app.moreStories = !app.moreStories;
      renderDesk(true);
      break;
    case 'digest-close':
      app.digest = null;
      renderDesk(true);
      break;
    case 'ticker':
    case 'show-nation':
      if (id) {
        mapController.frameCountry(id);
        pulseAt(id);
      }
      if (cmd === 'ticker' && id) mapController.selectCountry(id);
      break;
    case 'follow':
      toast(toggleFollow(id) ? 'Following. Its stories will come first.' : 'No longer following.');
      renderDesk(true);
      document.querySelector('#desk [data-cmd="follow"]')?.focus({ preventScroll: true });
      break;
    case 'alerts': {
      const result = await switchAlerts();
      toast({ on: 'You will hear about big news from countries you follow.', off: 'Alerts are off.', blocked: 'Your browser is blocking notifications for this site.', unsupported: 'This browser cannot show notifications.' }[result], ['blocked', 'unsupported'].includes(result));
      renderDesk(true);
      break;
    }
    case 'history-of':
      Object.assign(chronicle, { nation: id, search: '', topic: 'all' });
      app.activeTab = 'chronicle';
      renderDesk(true);
      byId('desk').scrollTop = 0;
      break;
    case 'causes':
      await loadCauses(Number(id), () => renderDesk(true));
      break;
    case 'chronicle-older':
      loadChronicle(refreshDesk, true);
      break;
    case 'effects':
      app.lowEffects = !app.lowEffects;
      try { localStorage.setItem('watcher-effects', app.lowEffects ? 'low' : 'full'); } catch { /* Storage can be unavailable. */ }
      target.setAttribute('aria-pressed', String(app.lowEffects));
      drawSky();
      break;
    case 'browse-nations':
      app.landingDismissed = true;
      try { sessionStorage.setItem('mr-landing', 'seen'); } catch { /* Storage can be unavailable. */ }
      showLanding();
      byId('map').focus({ preventScroll: true });
      break;
    case 'watch-sheet':
      setWatchSheet(!byId('watch-panel').classList.contains('expanded'));
      break;
    case 'battle-map':
      mapController.focusBattle(id, Number(fields.battleNumber));
      break;
    case 'dismiss':
      app.dismissed.add(Number(id));
      try { localStorage.setItem('watcher-notices', JSON.stringify([...app.dismissed].slice(-50))); } catch { /* Storage can be unavailable. */ }
      renderNotices();
      break;
    case 'devlogin':
      openDialog('Local sign-in', '<div class="form"><label>Test name<input name="name" maxlength="40" required autocomplete="off" placeholder="Admin or a player name"></label></div>',
        'Sign in', values => post('/api/auth/dev', { name: values.name }, 'Signed in locally.'));
      break;
    case 'retrylogin':
      app.lastAccountKey = '';
      renderAccount();
      break;
    case 'logout':
      if (app.actionPending) return;
      app.actionPending = true;
      try {
        await request('/api/auth/logout', {});
        window.google?.accounts?.id.disableAutoSelect();
        accountChanged();
        applyState(await request(`/api/state${stateQueryParams(false)}`), true);
        toast('Signed out.');
      } catch (error) {
        toast(error.message, true);
      } finally {
        app.actionPending = false;
      }
      break;
    default:
      break;
  }
}

document.addEventListener('click', event => {
  const target = event.target.closest('[data-cmd]');
  if (target) handleCommand(target);
  if (event.target.closest('[data-close-dialog]')) byId('dialog').close();
  if (!event.target.closest('.country-search')) byId('search-results').hidden = true;
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id === 'genesis') {
    event.preventDefault();
    const { name, sigil, year, rivals, pace, timeline, goal } = fieldValues(form);
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    button.textContent = 'The world is turning…';
    const again = form.dataset.again === 'true';
    if (!await post('/api/action', { type: 'newWorld', name, sigil, rivals, pace, ...(timeline ? { timeline, goal } : { year }), ...(!again ? {} : (app.state.worlds?.length ?? 0) < (app.state.worldsMost ?? 3) ? { keep: true } : { confirm: true }) })) {
      button.disabled = false;
      button.textContent = 'Try again';
    } else {
      app.beginning = false;
      renderGenesis();
      const line = openingOf(timeline);
      if (line) showMoment({ id: `opening-${timeline}`, at: app.lastResponse, message: line.opening, why: line.moment, nations: [] });
    }
    return;
  }
  if (form !== byId('dialog-form') && !form.dataset.action) return;
  event.preventDefault();
  if (app.actionPending) return;
  if (form === byId('dialog-form')) {
    if (!app.dialogAction) return;
    if (await app.dialogAction(fieldValues(form))) byId('dialog').close();
    return;
  }
  const action = form.dataset.action;
  const messages = {
    reset: 'The visitors’ world begins again.', setSpeed: 'Speed changed.',
    announce: 'Announcement published.',
  };
  await act(action, fieldValues(form), messages[action] || 'Done.');
});

let searchTimer = null;
function onChronicleInput(event) {
  const form = event.target.closest('form[data-chronicle]');
  if (!form) return false;
  const { search, topic, level } = fieldValues(form);
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (search === chronicle.search && topic === chronicle.topic && level === chronicle.level) return;
    Object.assign(chronicle, { search, topic, level });
    const { name, selectionStart } = document.activeElement ?? {};
    renderDesk(true);
    const field = document.querySelector(`form[data-chronicle] [name="${name}"]`);
    field?.focus({ preventScroll: true });
    if (name === 'search') field?.setSelectionRange(selectionStart, selectionStart);
  }, event.target.name === 'search' ? 350 : 0);
  return true;
}
document.addEventListener('input', onChronicleInput);
document.addEventListener('submit', event => { if (event.target.matches('form[data-chronicle]')) event.preventDefault(); });
byId('brand-mark').innerHTML = mark(30);
renderSound();
for (const kind of ['pointerdown', 'keydown']) document.addEventListener(kind, wakeSound, { passive: true });
try { app.risen = Number(localStorage.getItem('watcher-level')) || null; } catch { /* Storage can be unavailable. */ }
try { app.dismissed = new Set(JSON.parse(localStorage.getItem('watcher-notices') ?? '[]')); } catch { /* Storage can be unavailable. */ }
try { app.lowEffects = localStorage.getItem('watcher-effects') === 'low'; } catch { /* Storage can be unavailable. */ }
byId('country-search').addEventListener('input', renderSearch);
byId('country-search').addEventListener('focus', renderSearch);
byId('country-search').addEventListener('keydown', event => {
  const first = byId('search-results').querySelector('button');
  if (!first || byId('search-results').hidden) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    first.focus();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    handleCommand(first);
  } else if (event.key === 'Escape') byId('search-results').hidden = true;
});
byId('map-mode').addEventListener('change', event => {
  closeReplay();
  app.mapView = Object.hasOwn(legends, event.target.value) ? event.target.value : 'pulse';
  app.legendFilter = null;
  app.vital = null;
  renderVitals();
  const picker = byId('civic-question-picker');
  if (picker) picker.hidden = app.mapView !== 'civic';
  mapController.paintMap();
});
const civicSelect = byId('civic-question');
if (civicSelect) {
  civicSelect.innerHTML = CIVIC_BELIEF_QUESTIONS.map(({ id, label: text }) => `<option value="${html(id)}">${html(text)}</option>`).join('');
  civicSelect.addEventListener('change', () => {
    app.civicQuestion = CIVIC_BELIEF_QUESTIONS.find(question => question.id === civicSelect.value) ?? CIVIC_BELIEF_QUESTIONS[0];
    mapController.paintMap();
  });
}
document.querySelector('.zoom').addEventListener('click', event => {
  const { zoom } = event.target.closest('button')?.dataset ?? {};
  if (zoom === 'reset') mapController.resetView();
  if (zoom === 'in' || zoom === 'out') mapController.zoomAt(app.transform.k * (zoom === 'in' ? 1.42 : 1 / 1.42), app.mapSize[0] / 2, app.mapSize[1] / 2);
});

const canvas = byId('map');
const coordinates = event => {
  const rect = canvas.getBoundingClientRect();
  return [event.clientX - rect.left, event.clientY - rect.top];
};
const distance = ([x, y], [otherX, otherY]) => Math.hypot(x - otherX, y - otherY);
canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || event.target.closest('.war-marker, .story-pin')) return;
  const point = coordinates(event);
  app.pointerPositions.set(event.pointerId, point);
  if (!app.gesture) app.gesture = { start: point, id: event.target.dataset.country, moved: false };
  if (app.pointerPositions.size >= 2) app.gesture.moved = true;
  canvas.setPointerCapture(event.pointerId);
  byId('map-tooltip').hidden = true;
});
canvas.addEventListener('pointermove', event => {
  const point = coordinates(event);
  const oldPoint = app.pointerPositions.get(event.pointerId);
  if (!app.gesture || !oldPoint) {
    if (event.pointerType === 'mouse') mapController.showTooltip(event);
    return;
  }
  app.pointerPositions.set(event.pointerId, point);
  if (app.pointerPositions.size === 2) {
    const other = [...app.pointerPositions].find(([id]) => id !== event.pointerId)?.[1];
    const oldSpan = distance(other, oldPoint);
    if (oldSpan > 10) {
      mapController.zoomAt(app.transform.k * distance(other, point) / oldSpan, (point[0] + other[0]) / 2, (point[1] + other[1]) / 2);
      app.viewTouched = true;
      app.transform.x += (point[0] - oldPoint[0]) / 2;
      app.transform.y += (point[1] - oldPoint[1]) / 2;
      mapController.applyTransform();
    }
  } else if (app.gesture.moved || distance(app.gesture.start, point) > 5) {
    app.gesture.moved = true;
    app.viewTouched = true;
    app.transform.x += point[0] - oldPoint[0];
    app.transform.y += point[1] - oldPoint[1];
    mapController.applyTransform();
    canvas.classList.add('dragging');
  }
});
function finishPointer(event, choose) {
  app.pointerPositions.delete(event.pointerId);
  if (app.pointerPositions.size || !app.gesture) return;
  const target = app.gesture;
  app.gesture = null;
  canvas.classList.remove('dragging');
  if (choose && !target.moved && target.id && !pickTarget(target.id)) mapController.selectCountry(target.id);
}
canvas.addEventListener('pointerup', event => finishPointer(event, true));
canvas.addEventListener('pointercancel', event => finishPointer(event, false));
canvas.addEventListener('lostpointercapture', event => finishPointer(event, false));
canvas.addEventListener('pointerleave', () => { byId('map-tooltip').hidden = true; });
canvas.addEventListener('keydown', event => {
  const badge = event.target.closest('.war-marker, .story-pin');
  if (!badge || !['Enter', ' '].includes(event.key)) return;
  event.preventDefault();
  handleCommand(badge);
});
byId('map-force-detail').addEventListener('keydown', event => {
  if (event.key === 'Escape') closeForceDetail(true);
});
// Keyboard map controls: arrow keys pan, +/- zoom, 0 resets view.
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !byId('moment').hidden) { closeMoment(); return; }
  if (!app.mapGroup || event.metaKey || event.ctrlKey || event.altKey) return;
  const tag = document.activeElement?.tagName;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.activeElement?.isContentEditable || document.querySelector('dialog[open]')) return;
  const step = event.shiftKey ? 160 : 80;
  if (event.key === 'ArrowLeft') { event.preventDefault(); mapController.panBy(step, 0); }
  else if (event.key === 'ArrowRight') { event.preventDefault(); mapController.panBy(-step, 0); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); mapController.panBy(0, step); }
  else if (event.key === 'ArrowDown') { event.preventDefault(); mapController.panBy(0, -step); }
  else if (event.key === '+' || event.key === '=') { event.preventDefault(); mapController.zoomAt(app.transform.k * 1.42, app.mapSize[0] / 2, app.mapSize[1] / 2); }
  else if (event.key === '-' || event.key === '_') { event.preventDefault(); mapController.zoomAt(app.transform.k / 1.42, app.mapSize[0] / 2, app.mapSize[1] / 2); }
  else if (event.key === '0' && document.activeElement === canvas) { event.preventDefault(); mapController.resetView(); }
});
const minimap = byId('map-minimap');
if (minimap) {
  let draggingMini = false;
  const jumpMinimap = event => {
    const rect = minimap.getBoundingClientRect();
    const [width, height] = app.mapSize;
    const mx = clamp((event.clientX - rect.left) / rect.width, 0, 1) * width;
    const my = clamp((event.clientY - rect.top) / rect.height, 0, 1) * height;
    app.viewTouched = true;
    app.transform.x = width / 2 - mx * app.transform.k;
    app.transform.y = height / 2 - my * app.transform.k;
    mapController.applyTransform();
  };
  minimap.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    draggingMini = true;
    minimap.setPointerCapture(event.pointerId);
    jumpMinimap(event);
  });
  minimap.addEventListener('pointermove', event => { if (draggingMini) jumpMinimap(event); });
  minimap.addEventListener('pointerup', () => { draggingMini = false; });
  minimap.addEventListener('pointercancel', () => { draggingMini = false; });
}
byId('map-stage').addEventListener('wheel', event => {
  if (!app.mapGroup || !event.deltaY || event.target.closest('#map-force-detail')) return;
  event.preventDefault();
  byId('map-tooltip').hidden = true;
  const pixelDelta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? app.mapSize[1] : 1);
  mapController.zoomAt(app.transform.k * Math.exp(-clamp(pixelDelta, -250, 250) * .004), ...coordinates(event));
}, { passive: false });
new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  if (!width || !height) return;
  const nextSize = [Math.round(width), Math.round(height)];
  if (nextSize[0] === app.mapSize[0] && nextSize[1] === app.mapSize[1]) return;
  app.transform.x *= nextSize[0] / app.mapSize[0];
  app.transform.y *= nextSize[1] / app.mapSize[1];
  app.mapSize = nextSize;
  if (app.features.size) {
    mapController.buildMap();
    const watched = app.watchView && app.state.world?.wars.find(war => war.id === app.watchView.warId);
    if (watched) mapController.frameWatch(watched);
  }
}).observe(byId('map-stage'));

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { poll(); nextMoment(); }
});
window.addEventListener('storage', event => {
  if (event.key !== 'mr-account') return;
  live?.reset();
  poll();
});
phoneScreen.addEventListener('change', () => renderDesk(true));
// A toggled section is remembered while the player moves between tabs.
document.addEventListener('toggle', event => {
  const key = event.target.dataset?.panelKey;
  if (!key) return;
  if (event.target.open) app.openPanels.add(key);
  else app.openPanels.delete(key);
}, true);
try { app.landingDismissed = sessionStorage.getItem('mr-landing') === 'seen'; } catch { /* Storage can be unavailable. */ }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
poll();
let lastPollAt = Date.now();
setInterval(() => {
  const cadence = app.watchView ? 4_500 : 15_000;
  if (Date.now() - lastPollAt >= cadence) {
    lastPollAt = Date.now();
    poll();
  }
}, 1_500);
setInterval(drawClock, 1000);
