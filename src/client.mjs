import { advisor, RULES } from './domestic.mjs';
import { CIVIC_BELIEF_QUESTIONS } from './civic-belief-questions.mjs';
import { frontControl, STATECRAFT } from './diplomacy.mjs';
import { REPUTATION } from './features/reputation.mjs';
import {
  COVERAGE_MAX, INTEL_CATEGORIES, INTEL_MISSIONS, INTEL_PROGRAMS, INTEL_SPY_ASSIGNMENTS,
  intelligenceLevel, intelChance, intelCoverage, intelMissionDays, previewIntelProgram, spyPoints,
} from './intelligence.mjs';
import {
  advisorMarkup, app, button, byId, captureOpenPanels, clamp, dateFormat, drawClock,
  ensureReference, featureState, formatGameDuration, gameDate, html, hydrateNationsFromReference, label, legends,
  patchLiveMetrics, pendingAdvice, request, restoreOpenPanels, shortDate, stateQueryParams,
  stripLiveMetricValues, toast, warRoomWars,
} from './ui/store.mjs';
import { foldSections, isOffice, renderLanding, renderNationBar, renderNavigation, renderScreens } from './ui/shell.mjs';
import { chronicle, loadCauses, loadChronicle, renderChronicle } from './ui/chronicle-view.mjs';
import { loadCountry, renderCountry } from './ui/country-view.mjs';
import { alertFollowed, digestOf, lastVisit, rememberVisit, switchAlerts, toggleFollow } from './ui/follow.mjs';
import { mark, tintFor } from './ui/icons.mjs';
import { drawSky, pulseAt, pulseNews } from './ui/sky.mjs';
import { rankedStories, renderTicker, renderVitals, renderWorld, vitalOf } from './ui/world-view.mjs';
import { closeForceDetail, createMapController, renderForceDetail, renderSearch } from './ui/map.mjs';
import { createLiveChannel } from './ui/live.mjs';
import { dispatchBrowserNotifications, registerNotificationWorker, requestBrowserNotifications } from './ui/notifications.mjs';
import { reformOptions, renderAdmin, renderCouncil, renderEconomy, renderOffice } from './ui/desk-domestic.mjs';
import { renderForeign } from './ui/desk-diplomacy.mjs';
import { intelMissionTime, outreachProjection, renderIntel } from './ui/desk-intel.mjs';
import { renderWarRoom } from './ui/desk-war.mjs';
import { featureBadge, featureMessages, featureTabs, featureTabViews, withFeaturePanels } from './ui/features.mjs';

const mapController = createMapController({ renderDesk, onWatchChange });
const phoneScreen = matchMedia('(max-width: 760px)');
// Changes arrive over a live connection where the browser supports it; ordinary requests remain the fallback.
const live = typeof WebSocket === 'function' && typeof DecompressionStream === 'function'
  ? createLiveChannel({ url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`, onChange: onWorldChanged }) : null;
let changeWaiting = false;
let changeTimer = null;

function allTabs(own) {
  const tabs = [['world', 'World'], ['brief', 'Country'], ['chronicle', 'Chronicle']];
  if (own) tabs.push(['office', 'Office'], ['council', 'Council'], ['economy', 'Development'], ['foreign', 'Diplomacy'], ['intel', 'Intelligence Center'], ...featureTabs());
  if (app.state.user?.admin) tabs.push(['admin', 'Admin']);
  if (own && warRoomWars(own.id).length) tabs.push(['war-room', 'War Room']);
  if (app.watchView) tabs.unshift(['battle', 'Battle']);
  return tabs;
}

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
  const own = app.nations.get(app.state.nationId);
  const tabs = allTabs(own);
  if (!tabs.some(([id]) => id === app.activeTab)) app.activeTab = 'world';
  if (app.activeTab === 'brief') loadCountry(app.selected, refreshDesk);
  if (app.activeTab === 'chronicle') loadChronicle(refreshDesk);
  const screens = renderScreens(Boolean(own));
  if (screens !== app.lastScreens) {
    app.lastScreens = screens;
    byId('screens').innerHTML = screens;
  }
  renderVitals();
  const attention = app.state.officeDecisions?.length ?? 0;
  const unreadCables = app.state.cables?.unread ?? 0;
  const unreadIntel = app.state.intelligence?.unread ?? 0;
  const advice = pendingAdvice(own?.id);
  const unread = {
    office: [attention, 'awaiting attention'],
    foreign: [unreadCables, unreadCables === 1 ? 'unread diplomatic cable' : 'unread diplomatic cables'],
    intel: [unreadIntel, unreadIntel === 1 ? 'nation with unread intelligence' : 'nations with unread intelligence'],
    'war-room': [advice, advice === 1 ? 'war advisor recommendation' : 'war advisor recommendations'],
  };
  const badges = Object.fromEntries(tabs.map(([id]) => {
    const [count, description] = unread[id] ?? [0, 'awaiting attention'];
    return [id, [count + featureBadge(id, own), description]];
  }));
  const navigation = renderNavigation(tabs, badges);
  if (navigation !== app.lastNavKey) {
    app.lastNavKey = navigation;
    byId('desk-nav').innerHTML = navigation;
  }
  renderNationBar();
  const root = byId('desk');
  // On a phone the battle panel is a sheet over the full-screen battle, whatever tab is chosen.
  root.classList.toggle('office', isOffice(app.activeTab) || app.activeTab === 'admin');
  const showBattle = Boolean(app.watchView) && (app.activeTab === 'battle' || phoneScreen.matches);
  byId('watch-panel').hidden = !showBattle;
  root.hidden = showBattle;
  // Typing is never interrupted, except in the chronicle, whose search box is put back afterwards.
  const typing = root.contains(document.activeElement) ? document.activeElement.closest('form') : null;
  if (!force && typing && !typing.matches('[data-chronicle]')) return;
  const typed = typing?.matches('[data-chronicle]') ? { name: document.activeElement.name, at: document.activeElement.selectionStart, value: document.activeElement.value } : null;
  const views = {
    battle: () => '',
    world: renderWorld,
    brief: () => renderCountry(own),
    chronicle: renderChronicle,
    office: () => renderOffice(own),
    council: () => renderCouncil(own),
    economy: () => renderEconomy(own),
    foreign: () => renderForeign(own),
    intel: () => renderIntel(own),
    'war-room': () => renderWarRoom(own),
    admin: renderAdmin,
    ...featureTabViews(own),
  };
  const markup = withFeaturePanels(app.activeTab, views[app.activeTab](), own);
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
  foldSections(root, app.activeTab);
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

function renderNotices() {
  const announcements = app.state.world?.announcements ?? app.state.announcements ?? [];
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
  alertFollowed(pulseNews(world.ticker, tintFor));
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
  const oldNation = app.state.nationId;
  const lostAdmin = app.state.user?.admin && !payload.user?.admin;
  const previousOutreach = app.state.publicOutreach;
  app.state = payload;
  if (!Object.hasOwn(payload, 'publicOutreach') && oldWorld === payload.world?.id) {
    app.state.publicOutreach = previousOutreach;
  }
  if (oldWorld !== app.state.world?.id) {
    if (app.referenceCache.version !== app.state.referenceVersion) app.referenceCache = { version: null, nations: {} };
    app.animatedLosses.clear();
    app.fleetProgress.clear();
    app.viewTouched = false;
    app.selected = app.state.nationId || '';
    app.outreachTarget = '';
    app.activeTab = 'world';
    Object.assign(app, { country: null, storyOpen: null, digest: null, tickerId: undefined });
    mapController.resetView();
  } else if (oldNation !== app.state.nationId && app.state.nationId) {
    app.selected = app.state.nationId;
    app.outreachTarget = '';
    app.activeTab = 'office';
  }
  hydrateNationsFromReference();
  if (app.state.referenceVersion && app.referenceCache.version !== app.state.referenceVersion) {
    ensureReference(app.state.referenceVersion, () => {
      renderDesk(true);
      mapController.paintMap();
    });
  }
  if (!app.state.user && ['office', 'admin', 'council', 'economy', 'foreign', 'intel'].includes(app.activeTab)) app.activeTab = 'world';
  if (app.state.user?.admin && !app.state.world) app.activeTab = 'admin';
  drawClock();
  renderAccount();
  renderNotices();
  renderDesk(force || lostAdmin);
  followNews();
  showLanding();
  mapController.syncMap();
  dispatchBrowserNotifications(app.state, tab => {
    app.activeTab = tab;
    renderDesk(true);
  });
}

async function readState(present) {
  const update = await live?.sync({ present, outreach: ['intel', 'foreign'].includes(app.activeTab) });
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

function act(type, fields = {}, message) {
  return post('/api/action', { type, ...fields, worldId: app.state.world?.id ?? null }, message);
}

// A refused step is saved in the advisor log rather than returned as an error.
async function answerAdvice(accept, warId, adviceId) {
  if (!await act(accept ? 'acceptAdvice' : 'denyAdvice', { warId, adviceId })) {
    poll();
    return;
  }
  const entry = app.state.world?.wars.find(war => war.id === warId)?.advice?.log[0];
  if (entry?.id === adviceId) {
    if (entry.result === 'failed') toast(entry.message, true);
    else toast(accept ? 'Advice accepted.' : 'Advice denied.');
  }
  byId('advice-heading')?.focus({ preventScroll: true });
}

async function answerDeskAdvice(accept, tab, adviceId) {
  if (!await act(accept ? 'acceptDeskAdvice' : 'denyDeskAdvice', { tab, adviceId })) {
    poll();
    return;
  }
  const entry = featureState('deskAdvisors')?.tabs?.[tab]?.log?.[0];
  if (entry?.id === adviceId) {
    if (entry.result === 'failed') toast(entry.message, true);
    else toast(accept ? 'Advice accepted.' : 'Advice denied.');
  }
  byId(`desk-advice-heading-${tab}`)?.focus({ preventScroll: true });
}

function openDialog(title, markup, submit, onSubmit, danger = false) {
  const dialog = byId('dialog');
  app.dialogAction = onSubmit;
  byId('dialog-title').textContent = title;
  byId('dialog-body').innerHTML = markup;
  byId('dialog-actions').innerHTML = `<button class="quiet" type="button" data-close-dialog>Cancel</button><button class="button ${danger ? 'danger' : 'primary'}" type="submit">${html(submit)}</button>`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('input, textarea, select')?.focus();
}

function fieldValues(form) {
  const fields = Object.fromEntries(new FormData(form));
  for (const key of ['year', 'spend', 'speed', 'sectors', 'amount']) if (Object.hasOwn(fields, key) && fields[key] !== '') fields[key] = Number(fields[key]);
  if (form.dataset.action === 'reform' && !Object.hasOwn(RULES.reforms, fields.category)) fields.value = Number(fields.value);
  if (form.dataset.action === 'notificationPrefs') {
    for (const input of form.querySelectorAll('input[type="checkbox"]')) {
      fields[input.name] = input.checked;
    }
  }
  return fields;
}

function briefSpyAssignment(fields) {
  const nation = app.nations.get(app.state.nationId);
  const target = app.nations.get(fields.target);
  const mission = INTEL_MISSIONS.find(item => item.id === fields.mission);
  const assignment = mission?.id === 'coverage' ? INTEL_SPY_ASSIGNMENTS[fields.category]
    : mission?.id === 'recon' ? INTEL_SPY_ASSIGNMENTS.recon : null;
  if (!nation || !target || !assignment) return;
  const category = mission.id === 'coverage' ? fields.category : null;
  const next = category ? Math.min(COVERAGE_MAX, intelCoverage(nation, target.id, category) + 1) : 0;
  const result = category ? `Successful return raises ${INTEL_CATEGORIES[category].toLowerCase()} coverage to ${next}/${COVERAGE_MAX}.`
    : 'A successful return unlocks exact wartime figures for seven game days.';
  openDialog(`Operation ${assignment.operation}`, `<p><strong>Private briefing for the ${html(nation.leaderTitle || 'leader')}</strong></p>
    <p>Our intelligence team is ready for an assignment in ${html(target.name)}. ${html(assignment.objective)}</p>
    <p>${html(result)} ${assignment.use ? html(assignment.use) : ''}</p>
    <p class="small subtle">${mission.cost} spy points · ${intelMissionTime(nation, mission)} · ${intelChance(nation, mission)}% success</p>`,
  'Dispatch team', () => act('intelMission', { mission: mission.id, target: target.id, category, warId: fields.warId }, 'Intelligence team dispatched.'));
}

function briefIntelProgram(id) {
  const nation = app.nations.get(app.state.nationId);
  const mission = INTEL_MISSIONS.find(item => item.id === id && item.gain);
  if (!nation || !mission || intelligenceLevel(nation) >= 10) return;
  const preview = previewIntelProgram(nation, mission);
  const program = INTEL_PROGRAMS[mission.id];
  const speaker = nation.cabinet?.find(member => member.role === 'intelligence')?.name ?? 'Intelligence Desk';
  const liveMilestone = preview.reachesLiveIntel
    ? '<p>Mature rival files become eligible for live wartime figures at Level 7.</p>' : '';
  const focusMilestone = preview.nextLevel === 10 ? '<p>Level 10 unlocks a choice of agency focus.</p>' : '';
  const perk = preview.perkApplied ? program.perk : 'This program’s specialty bonus is already at its maximum.';
  const reportDate = new Date(+gameDate(Date.now() + app.clockOffset) + intelMissionDays(nation, mission) * 86_400_000);
  openDialog(mission.name, `<p><strong>${html(speaker)}</strong> · Briefing for the ${html(nation.leaderTitle || 'leader')}</p>
    <p>On success, your agency reaches Level ${preview.nextLevel} and earns ${preview.nextRate} spy points per active game day.</p>
    <p>${html(perk)}</p>${liveMilestone}${focusMilestone}
    <p class="small subtle">${mission.cost} spy points · ${intelMissionTime(nation, mission)} · ${preview.chance}% success</p>
    <p class="small subtle">Expected report ${html(dateFormat.format(reportDate))} game time.</p>`,
  'Authorize program', () => act('intelMission', { mission: mission.id }, 'Intelligence program authorized.'));
}

function briefPublicOutreach(id, targetId) {
  const nation = app.nations.get(app.state.nationId);
  const counterpart = app.nations.get(targetId);
  const desk = app.state.publicOutreach;
  const plan = desk?.plans.find(item => item.id === id);
  const target = desk?.targets.find(item => item.id === targetId);
  if (!nation || !counterpart || !plan || !target || spyPoints(nation) < plan.cost) return;
  const joint = plan.id === 'joint';
  if (joint ? target.jointBlocker : target.outreachBlocker) return;
  const speaker = nation.cabinet?.find(member => member.role === 'intelligence')?.name ?? 'Diplomatic advisor';
  const briefing = `<p><strong>${html(speaker)}</strong> · Briefing for the ${html(nation.leaderTitle || 'leader')}</p>
    <p>${html(plan.description)}</p>`;
  const title = `${plan.name} with ${counterpart.name}`;
  if (joint) {
    const terms = target.player ? `The invitation expires in ${plan.hours} real hours. Your office spends ${plan.cost} spy points if they accept.`
      : `The initiative takes effect immediately and costs ${plan.cost} spy points. Another joint initiative is available in ${plan.hours} real hours.`;
    openDialog(title, `${briefing}
      <p>Our goal is to build closer ties with ${html(counterpart.name)}.</p>
      ${outreachProjection('Alliance closeness / 100', target.closeness, target.afterCloseness)}
      <p class="small subtle">${terms}</p>`,
    target.player ? 'Send invitation' : 'Start joint initiative', () => act('jointOutreach', { target: targetId },
      target.player ? 'Joint initiative invitation sent.' : 'Joint initiative completed.'));
    return;
  }
  const expected = target.currentScore == null ? '<p>Their player decides whether to sign an alliance.</p>'
    : `${outreachProjection('Alliance score / 100', target.currentScore, target.afterScore)}
      <p>${target.afterAccepted ? 'While the campaign is active, their government is expected to accept an alliance proposal.'
    : 'Their government is expected to decline an alliance proposal after this gesture.'}</p>`;
  openDialog(title, `${briefing}
    <p>Our goal is to build goodwill in ${html(counterpart.name)} and open the door to an alliance.</p>${expected}
    <p>When the campaign ends, it adds up to ${plan.goodwill} lasting goodwill.</p>
    <p class="small subtle">${plan.cost} spy points · ${plan.hours} real hours</p>`,
  'Authorize campaign', () => act('foreignOutreach', { target: targetId, plan: plan.id }, 'Outreach campaign started.'));
}

async function handleCommand(target) {
  const { cmd, id, action, ...fields } = target.dataset;
  switch (cmd) {
    case 'act':
      await act(action, fields, featureMessages()[action] || 'Decision recorded.');
      break;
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
      if (id === 'intel' && !app.state.publicOutreach && app.state.nationId) poll();
      break;
    case 'accept-advice':
    case 'deny-advice':
      await answerAdvice(cmd === 'accept-advice', fields.warId, id);
      break;
    case 'advice-next':
      app.adviceShown[fields.warId] = id;
      renderDesk(true);
      document.querySelector('#desk [data-cmd="advice-next"]')?.focus({ preventScroll: true });
      break;
    case 'accept-desk-advice':
    case 'deny-desk-advice':
      await answerDeskAdvice(cmd === 'accept-desk-advice', fields.tab, id);
      break;
    case 'desk-advice-next':
      app.deskAdviceShown[fields.tab] = id;
      renderDesk(true);
      document.querySelector('#desk [data-cmd="desk-advice-next"]')?.focus({ preventScroll: true });
      break;
    case 'intel-file':
      app.intelTarget = id;
      app.activeTab = 'intel';
      renderDesk(true);
      if (!app.state.publicOutreach) poll();
      break;
    case 'intel-dispatch':
      briefSpyAssignment(fields);
      break;
    case 'intel-program':
      briefIntelProgram(id);
      break;
    case 'outreach-brief':
      briefPublicOutreach(id, fields.target);
      break;
    case 'outreach-reply': {
      const accept = fields.accept === 'true';
      if (await act('decideJointOutreach', { target: fields.target, invitationId: id, accept })) {
        const status = app.state.publicOutreach?.invitations.find(invitation => invitation.id === id)?.status;
        toast(status === 'accepted' ? 'Joint initiative accepted.' : status === 'declined' ? 'Joint initiative declined.'
          : 'The joint initiative is no longer available.', status !== 'accepted' && status !== 'declined');
      }
      break;
    }
    case 'intel-war':
      app.activeTab = 'war-room';
      app.warRoomWar = id;
      renderDesk(true);
      byId('desk').scrollTop = 0;
      break;
    case 'intel-sharing':
      await act('intelSharing', { enabled: fields.enabled === 'true' }, 'Sharing preference updated.');
      break;
    case 'intel-older':
      app.intelReportLimit += 8;
      renderDesk(true);
      break;
    case 'map-select':
      byId('country-search').value = '';
      renderSearch();
      mapController.selectCountry(id, true);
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
    case 'vital': {
      const vital = vitalOf(id);
      const off = app.vital === id;
      app.vital = off ? null : id;
      app.mapView = off ? 'pulse' : vital.view;
      app.legendFilter = !off && vital.filter ? { view: 'pulse', key: `is-${vital.filter}` } : null;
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
    case 'war-pick':
      app.warRoomWar = id;
      renderDesk(true);
      document.querySelector(`#desk [data-cmd="war-pick"][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
      break;
    case 'battle-map':
      mapController.focusBattle(id, Number(fields.battleNumber));
      break;
    case 'foreign-select':
      mapController.selectCountry(id, true);
      break;
    case 'cable-dialog': {
      const warId = fields.warId;
      const recipient = fields.target ? app.nations.get(fields.target) : null;
      const heading = warId ? 'Send coalition dispatch' : `Send diplomatic cable to ${recipient?.name ?? fields.target}`;
      const hint = warId ? 'Delivered privately to all allies fighting on your side.' : 'Delivered privately to the target nation’s diplomatic desk.';
      openDialog(heading, `<p class="small subtle">${hint}</p><div class="form"><label>Message<textarea name="message" maxlength="${STATECRAFT.cableMaxLength}" rows="4" required></textarea></label></div>`,
        'Send cable', values => act('sendCable', { ...(warId ? { warId } : { target: fields.target }), message: values.message }, 'Diplomatic cable sent.'));
      break;
    }
    case 'alliance-dialog': {
      const targetCountry = app.nations.get(fields.target);
      if (!targetCountry) return;
      openDialog(`Propose alliance to ${targetCountry.name}`, `<div class="form"><label>Optional diplomatic note<textarea name="note" maxlength="${STATECRAFT.cableNoteLength}" rows="3" placeholder="Share mutual defense goals or terms…"></textarea></label></div>`,
        'Send proposal', values => act('proposeAlliance', { target: fields.target, note: values.note || undefined }, 'Alliance proposal sent.'));
      break;
    }
    case 'peace-dialog': {
      const war = app.state.world?.wars.find(entry => entry.id === fields.warId && entry.status !== 'ended');
      if (!war) return;
      const control = frontControl(war);
      const sectorOptions = control.count ? Array.from({ length: control.count }, (_, idx) => {
        const count = idx + 1;
        return `<option value="${count}"${count === control.count ? ' selected' : ''}>Transfer ${count} of ${control.count} held sector${count === 1 ? '' : 's'}</option>`;
      }).join('') : '';
      openDialog('Negotiate peace', `<div class="form">
        <label>Territorial terms<select name="terms">
          <option value="white">Peace without territorial transfers</option>
          ${control.count ? '<option value="frontline">Include held frontline sectors</option>' : ''}
        </select></label>
        ${control.count ? `<label>Sectors transferred (if frontline selected)<select name="sectors">${sectorOptions}</select></label>` : ''}
        ${control.count ? `<label>Additional peace clause<select name="clause">
          <option value="">None</option>
          <option value="reparations">War reparations (10% income for 14 days)</option>
          <option value="dmz">Demilitarised zone (−15% combat, no war for 14 days)</option>
          ${control.count >= 2 ? '<option value="puppet">Puppet state (12% tribute & diplomatic alignment)</option>' : ''}
        </select></label>` : ''}
        <label>Optional diplomatic note<textarea name="note" maxlength="${STATECRAFT.cableNoteLength}" rows="3" placeholder="Add a message to the opposing leader…"></textarea></label>
      </div>`, 'Send peace offer', values => act('offerPeace', {
        warId: war.id,
        terms: values.terms === 'frontline' ? 'frontline' : undefined,
        sectors: values.terms === 'frontline' ? values.sectors : undefined,
        clause: values.clause || undefined,
        note: values.note || undefined,
      }, 'Peace offer sent.'));
      break;
    }
    case 'claim': {
      const country = app.nations.get(id);
      if (!country || !app.state.user) return;
      const switchWarning = app.state.nationId ? '<p class="small subtle">Your current nation will go back to AI control.</p>' : '';
      openDialog(`Take office in ${country.name}`, `${switchWarning}<div class="form"><label>Leader name<input name="leader" maxlength="${RULES.maxNameLength}" required autocomplete="off"></label></div>`, 'Take office',
        values => act('claim', { country: id, leader: values.leader, confirm: Boolean(app.state.nationId) }, 'You have taken office.'));
      break;
    }
    case 'release':
      openDialog('Step down', '<p class="subtle">AI will take control of your country. You can claim another available country afterward.</p>', 'Step down',
        () => act('release', { confirm: true }, 'Your country returned to AI control.'), true);
      break;
    case 'war':
    case 'skirmish': {
      const targetCountry = app.nations.get(fields.target);
      if (!targetCountry) return;
      const war = cmd === 'war';
      const explanation = war
        ? targetCountry.owner
          ? 'Fighting begins after a 24-hour real-time warning. The other player will be notified by email. Allies and rivals may join either side. Combat continues while you’re offline.'
          : 'Fighting can begin immediately and continues while you’re offline. Allies and rivals may join either side.'
        : 'A border skirmish is limited in scope and cannot capture territory.';
      const cost = war ? app.state.statecraft?.warCosts?.[targetCountry.id] : null;
      const price = cost ? `<p>This declaration costs <strong>${cost} influence</strong>. You have ${Math.floor(app.nations.get(app.state.nationId)?.influence ?? 0)}. Attacking a much weaker country costs more.</p>` : '';
      const infamy = war ? app.state.statecraft?.warReputation?.[targetCountry.id] : REPUTATION.skirmish;
      const standing = infamy ? `<p class="small">Adds <strong>${infamy}</strong> to your aggressor reputation (now ${featureState('reputation')?.own?.score ?? 0}). At ${REPUTATION.aggressor}, AI governments form a coalition against you.</p>` : '';
      openDialog(`${war ? 'Declare war on' : 'Skirmish with'} ${targetCountry.name}`, `<p class="subtle">${html(explanation)}</p>${price}${standing}`, war ? 'Declare war' : 'Begin skirmish',
        () => act(war ? 'declareWar' : 'skirmish', { target: fields.target }, war ? 'Declaration issued.' : 'Skirmish recorded.'), true);
      break;
    }
    case 'dismiss':
      await act('dismiss', { id });
      break;
    case 'enable-notifications': {
      const result = await requestBrowserNotifications();
      if (result.permission === 'granted') {
        if (result.subscription && app.state.nationId) {
          await act('savePushSubscription', { subscription: result.subscription }, 'Browser alerts enabled.');
        } else {
          toast('Browser alerts enabled.');
        }
      } else if (result.permission === 'denied') {
        toast('Browser notifications are blocked in your browser settings.', true);
      } else if (result.permission === 'unsupported') {
        toast('This browser does not support notifications.', true);
      }
      renderDesk(true);
      break;
    }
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
    init: 'The world is open.', reset: 'The world has been reset.', setSpeed: 'Game speed updated.',
    announce: 'Announcement published.', rename: 'Nation renamed.', research: 'Research started.',
    invest: 'Construction started.', setNationalDoctrine: 'National doctrine adopted.', ...featureMessages(),
  };
  await act(action, fieldValues(form), messages[action] || 'Decision recorded.');
});

function onFormInput(event) {
  const input = event.target;
  if (input.id === 'outreach-target') {
    if (event.type === 'change') {
      app.outreachTarget = input.value;
      renderDesk(true);
      byId('outreach-target')?.focus({ preventScroll: true });
    }
    return;
  }
  if (input.id === 'intel-target') {
    app.intelTarget = input.value;
    renderDesk(true);
    byId('intel-target')?.focus({ preventScroll: true });
    return;
  }
  const form = input.closest('form[data-action]');
  if (!form) return;
  const nation = app.nations.get(app.state.nationId);
  if (form.dataset.action === 'sway' && nation) {
    const { kind, spend } = fieldValues(form);
    byId('sway-points').textContent = spend;
    byId('sway-advice').innerHTML = advisorMarkup(advisor(nation, kind, spend));
  }
  if (form.dataset.action === 'reform' && input.name === 'category') form.elements.value.innerHTML = reformOptions(input.value, nation);
  if (input.name === 'policy') {
    const policy = RULES.policies.find(item => item.id === input.value);
    byId('policy-description').textContent = policy?.description || '';
  }
  if (input.name === 'project') {
    const project = RULES.projects.find(item => item.id === input.value);
    byId('project-description').textContent = project ? `${project.description} ${formatGameDuration(project.days)}.` : '';
  }
}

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
document.addEventListener('input', event => { if (!onChronicleInput(event)) onFormInput(event); });
document.addEventListener('submit', event => { if (event.target.matches('form[data-chronicle]')) event.preventDefault(); });
byId('brand-mark').innerHTML = mark(30);
try { app.lowEffects = localStorage.getItem('watcher-effects') === 'low'; } catch { /* Storage can be unavailable. */ }
document.addEventListener('change', onFormInput);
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
  if (choose && !target.moved && target.id) mapController.selectCountry(target.id);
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
  if (!document.hidden) poll();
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
registerNotificationWorker(tab => {
  app.activeTab = tab;
  renderDesk(true);
});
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
