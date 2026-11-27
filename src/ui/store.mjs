import { gameTimeAt } from '../clock.mjs';
import { CIVIC_BELIEF_QUESTIONS } from '../civic-belief-questions.mjs';
import { UNIT_NAMES } from '../battle-units.mjs';
import { DEFAULT_SECTOR_NAMES } from '../sectors.mjs';
import * as labels from './war-labels.mjs';

export const byId = id => document.getElementById(id);
export const svgNamespace = 'http://www.w3.org/2000/svg';
export const formatNumber = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
export const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
export const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Muted colours for AI governments; no two neighbours share one. Players get strong ones.
export const mapTones = ['#3f5873', '#59668c', '#3a6a70', '#6a6285', '#4d7062', '#7a6672', '#486f8c', '#66706a'];
export const playerColors = ['#e69f00', '#c8609e', '#35a97c', '#d9c936', '#8a7be0', '#e0763a', '#4aa8d8'];

const stripes = (a, b) => `repeating-linear-gradient(135deg, ${a} 0 3px, ${b} 3px 6px)`;
const blocks = list => `linear-gradient(90deg, ${list.map((c, i) => `${c} ${i * 100 / list.length}% ${(i + 1) * 100 / list.length}%`).join(', ')})`;

export const colors = {
  open: '#415975', ai: blocks(mapTones.slice(0, 4)), held: blocks(playerColors.slice(0, 3)), mine: '#f2c14e',
  occupied: stripes('#4d6580', '#e0763a'),
  // Okabe-Ito inspired colour-blind-safe data palettes
  democracy: '#0072b2', republic: '#56b4e9', monarchy: '#009e73', absoluteMonarchy: '#cc79a7',
  colony: '#e69f00', oneParty: '#d55e00', military: '#b89c2e', centralized: '#6e7b8b',
  mixed: '#56b4e9', market: '#009e73', planned: '#d55e00', agrarian: '#e69f00',
  christianity: '#0072b2', islam: '#009e73', buddhism: '#e69f00', hinduism: '#d55e00', judaism: '#cc79a7',
  unaffiliated: '#56b4e9', otherReligion: '#f0e442', mixedReligion: '#7e7396', uninhabited: '#2b3544', noEvidence: '#414a55',
  civicLow: '#234663', civicLowerMiddle: '#3c78a3', civicUpperMiddle: '#56b4e9', civicHigh: '#b2e0f5',
  valley: '#3e4c66', middle: '#7a68a6', peak: '#e69f00',
  ally: '#009e73', rival: '#d55e00', proposal: '#e69f00', neutral: '#405676',
};

export const legends = {
  control: [['ai', 'AI nations'], ['held', 'Players'], ['mine', 'Your nation'], ['occupied', 'Occupied']],
  government: [['democracy', 'Electoral'], ['republic', 'Other republic'], ['monarchy', 'Constitutional monarchy'],
    ['absoluteMonarchy', 'Absolute monarchy'], ['colony', 'Colony / external'], ['oneParty', 'One-party / autocracy'],
    ['military', 'Military'], ['centralized', 'Other'], ['noEvidence', 'Unrecorded']],
  economy: [['market', 'Market'], ['mixed', 'Mixed'], ['planned', 'State led'], ['agrarian', 'Agrarian / other']],
  religion: [['christianity', 'Christianity'], ['islam', 'Islam'], ['buddhism', 'Buddhism'], ['hinduism', 'Hinduism'],
    ['judaism', 'Judaism'], ['unaffiliated', 'Unaffiliated'], ['otherReligion', 'Other religion'],
    ['mixedReligion', 'No majority'], ['noEvidence', 'Shares unavailable'], ['uninhabited', 'No permanent residents']],
  civic: [['civicLow', 'Under 25%'], ['civicLowerMiddle', '25% to under 50%'], ['civicUpperMiddle', '50% to under 75%'], ['civicHigh', '75% or more'],
    ['noEvidence', 'Survey unavailable']],
  military: [['valley', 'Low'], ['middle', 'Medium'], ['peak', 'High']],
  relations: [['ally', 'Allied'], ['rival', 'Rival'], ['proposal', 'Proposed alliance'], ['neutral', 'Neutral']],
};

export const unitPaths = {
  troops: 'M8 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM4 8h8l1 4h-3l-1 3H7l-1-3H3Z',
  tanks: 'M3 8h10l2 2v3H1v-3ZM5 7V5h5v1h5v1Z',
  ships: 'M2 9h12l-2 4H4ZM5 8V5h6v3ZM7 4V2h1v2Z',
  jets: 'M7 1h2l1 6 5 4v2l-5-2-1 3H7l-1-3-5 2v-2l5-4Z',
};
export const forceColors = { attackers: '#ff9676', defenders: '#68d4ff' };
export const watchColors = { attackers: '#ff7d63', defenders: '#5ccfff' };
export const intelMetricNames = {
  ...UNIT_NAMES,
  troopsJoined: 'Reinforcing troops committed',
  tanksJoined: 'Reinforcing tanks committed',
  aircraftJoined: 'Reinforcing aircraft committed',
  shipsInbound: 'Ships en route',
  effectivePower: 'Effective power',
  readiness: 'Unit readiness',
};

export const app = {
  state: {},
  nations: new Map(),
  features: new Map(),
  shapes: new Map(),
  referenceCache: { version: null, nations: {} },
  referenceLoading: null,
  mapFile: '',
  mapTicket: 0,
  mapGroup: null,
  geometry: new Map(),
  subdivisions: new Map(),
  nameLayer: null,
  glowLayer: null,
  viewTouched: false,
  warLayer: null,
  forceLayer: null,
  watchLayer: null,
  watchLabels: null,
  forceSelection: null,
  forceDetailKey: null,
  watchView: null,
  mapWater: null,
  waterRoutes: new Map(),
  fleetProgress: new Map(),
  battlePin: null,
  focusedBattle: null,
  contestedSectors: new Map(),
  animatedLosses: new Map(),
  projection: null,
  selected: '',
  activeTab: 'brief',
  intelTarget: '',
  outreachTarget: '',
  intelReportLimit: 8,
  groupTabs: {},
  openPanels: new Set(),
  nationBarMarkup: '',
  wireFilter: 'all',
  landingDismissed: false,
  landingMarkup: '',
  warRoomWar: '',
  adviceShown: {},
  deskAdviceShown: {},
  tabBeforeWatch: null,
  mapView: 'control',
  legendFilter: null,
  civicQuestion: CIVIC_BELIEF_QUESTIONS[0],
  mapSize: [920, 490],
  transform: { x: 0, y: 0, k: 1 },
  lastResponse: 0,
  clockOffset: 0,
  actionPending: false,
  pollPending: false,
  lastAccountKey: '',
  lastDeskTemplate: '',
  lastNewsKey: '',
  lastNoticesKey: '',
  lastNavKey: '',
  toastTimer: null,
  dialogAction: null,
  pointerPositions: new Map(),
  gesture: null,
};

export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export const html = escapeHTML;
export const amount = value => formatNumber.format(Number(value) || 0);
export const units = value => compact.format(Number(value) || 0);
export const clamp = (number, lower, upper) => Math.max(lower, Math.min(upper, number));
export const normalized = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
export const label = value => String(value ?? '').replace(/[-_]/g, ' ').replace(/^./, char => char.toUpperCase());
const nationName = id => app.nations.get(id)?.name ?? id;
export const coalitionName = (war, side) => labels.coalitionName(war, side, nationName);
export const movementText = war => labels.movementText(war, nationName);
export const isParticipant = war => Boolean(app.state.nationId) &&
  [...war.attackers, ...war.defenders].includes(app.state.nationId);
export const watchSide = (war, id) => ['attackers', 'defenders'].find(side => war[side].includes(id));

export function svg(name, attributes) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes ?? {})) element.setAttribute(key, value);
  return element;
}

export function toast(message, error = false) {
  const target = byId('toast');
  target.textContent = message;
  target.classList.toggle('error', error);
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => { target.textContent = ''; }, error ? 7000 : 3000);
}

export async function request(path, body) {
  const response = await fetch(path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request returned ${response.status}.`);
  return payload;
}

export function stateQueryParams(present = false) {
  const params = new URLSearchParams();
  if (present) params.set('present', '1');
  if (app.referenceCache.version) params.set('compact', '1');
  if (!['intel', 'foreign'].includes(app.activeTab)) params.set('outreach', '0');
  const query = params.toString();
  return query ? `?${query}` : '';
}

export async function ensureReference(version, onReady) {
  if (!version || app.referenceCache.version === version) return false;
  if (app.referenceLoading === version) return false;
  app.referenceLoading = version;
  try {
    const data = await request(`/api/reference?v=${encodeURIComponent(version)}`);
    if (data?.referenceVersion === version && data.nations) {
      app.referenceCache = { version, nations: data.nations };
      hydrateNationsFromReference();
      onReady?.();
      return true;
    }
  } catch {
    // Non-fatal; next full poll can fill reference data.
  } finally {
    if (app.referenceLoading === version) app.referenceLoading = null;
  }
  return false;
}

export function hydrateNationsFromReference() {
  const refs = app.referenceCache.nations;
  const list = app.state.world?.nations ?? [];
  const merged = list.map(nation => {
    const ref = refs[nation.id];
    if (ref && app.state.compact) return { ...ref, ...nation };
    if (!app.state.compact && nation.historicalEvidence !== undefined) {
      refs[nation.id] = {
        historicalName: nation.historicalName, historicalAuthority: nation.historicalAuthority,
        startingName: nation.startingName, startingAuthority: nation.startingAuthority,
        isoA3: nation.isoA3, centroid: nation.centroid, verified: nation.verified,
        historicalNotes: nation.historicalNotes, historicalLeader: nation.historicalLeader,
        historicalEvidence: nation.historicalEvidence,
      };
    }
    return nation;
  });
  if (app.state.world) app.state.world.nations = merged;
  if (!app.state.compact && app.state.referenceVersion && list.length) {
    app.referenceCache.version = app.state.referenceVersion;
  }
  app.nations = new Map(merged.map(nation => [nation.id, nation]));
}

export function gameDate(realTime) {
  if (!app.state.world) return null;
  return new Date(gameTimeAt(app.state.world, Number(realTime)));
}

export function countdown(at) {
  const seconds = Math.max(0, Math.ceil((at - Date.now() - app.clockOffset) / 1000));
  if (seconds === 0) return 'Due';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${seconds % 60}s`;
  return `${seconds}s`;
}

export function formatRealDuration(ms) {
  const totalMinutes = Math.max(1, Math.round(ms / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days) return hours ? `${days}d ${hours}h` : `${days}d`;
  if (hours) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m`;
}

export function formatGameDuration(gameDays) {
  const days = Number(gameDays) || 0;
  const speed = app.state.world?.speed || 12;
  const realMs = days * 86_400_000 / speed;
  const roundedDays = Number(days.toFixed(1));
  return `${formatRealDuration(realMs)} real (${roundedDays} game ${roundedDays === 1 ? 'day' : 'days'})`;
}

export function drawClock() {
  const current = gameDate(Date.now() + app.clockOffset);
  const speed = app.state.world?.speed || 12;
  byId('game-clock').textContent = current && Number.isFinite(+current) ? dateFormat.format(current) : 'Awaiting inauguration';
  byId('clock-meta').textContent = current ? `${speed}× speed · 1 game day = ${formatRealDuration(86_400_000 / speed)} real` : '';
  document.querySelectorAll('[data-countdown]').forEach(node => { node.textContent = countdown(Number(node.dataset.countdown)); });
}

export function relation(a, b) {
  return a && b && app.state.world?.relations?.[[a, b].sort().join('|')];
}

export function warsFor(id) {
  return (app.state.world?.wars ?? []).filter(war => war.status !== 'ended' && (war.attackers.includes(id) || war.defenders.includes(id)));
}

export function warRoomWars(id) {
  const wars = app.state.world?.wars ?? [];
  // An ally's request for help is answered in the War Room too.
  const asked = wars.filter(war => war.status !== 'ended' && war.aidRequest && id === app.state.nationId);
  const recent = wars.filter(war => war.status === 'ended' && war.battles?.length &&
    (war.attackers.includes(id) || war.defenders.includes(id))).sort((a, b) => b.endedAt - a.endedAt)[0];
  return [...warsFor(id), ...asked, ...(recent ? [recent] : [])];
}

export const pendingAdvice = id => id ? warRoomWars(id).reduce((total, war) => total + (war.advice?.items.length ?? 0), 0) : 0;

export function button(text, command, fields = {}, variant = '', disabled = false) {
  const attributes = Object.entries(fields).map(([key, value]) => ` data-${key}="${html(value)}"`).join('');
  return `<button type="button" class="button ${variant}" data-cmd="${command}"${attributes}${disabled ? ' disabled' : ''}>${html(text)}</button>`;
}

export function sendButton(text, action, fields = {}, variant = '', disabled = false) {
  return button(text, 'act', { ...fields, action }, variant, disabled);
}

export function briefingRows(rows) {
  return `<dl class="brief">${rows.filter(([, value]) => value !== undefined && value !== null && value !== '').map(([key, value]) => `<div><dt>${html(key)}</dt><dd>${html(value)}</dd></div>`).join('')}</dl>`;
}

export function metric(caption, value, liveKey = '') {
  const attr = liveKey ? ` data-live-metric="${html(liveKey)}"` : '';
  return `<div class="metric"><span>${html(caption)}</span><strong${attr}>${html(value)}</strong></div>`;
}

export function due(at) {
  return `<span data-countdown="${Number(at)}">${countdown(Number(at))}</span>`;
}

export function advisorMarkup(data) {
  return `<blockquote class="advisor"><p>${html(data.quote)}</p><cite class="small subtle">${html(data.name)} · ${html(data.title)}</cite></blockquote>`;
}

export function evidenceLink(source, url) {
  return /^https:\/\//i.test(url ?? '') ? `<a href="${html(url)}" target="_blank" rel="noopener">${html(source)}</a>` : html(source);
}

export const sectorName = (region, sector) => app.geometry.get(region)?.names[sector] ?? DEFAULT_SECTOR_NAMES[sector] ?? `Sector ${sector + 1}`;
export const sectorCountOf = region => app.geometry.get(region)?.names?.length ?? DEFAULT_SECTOR_NAMES.length;

export function battleTerritoryName(change) {
  return `${sectorName(change.region, change.sector)}, ${app.nations.get(change.region)?.name ?? change.region}`;
}

export function battleControllerName(id) {
  return app.nations.get(id)?.name ?? id;
}

export function stripLiveMetricValues(markup) {
  // Normalize live metric values & countdown text so ticking numbers patch in-place instead of resetting DOM.
  return markup
    .replace(/(data-live-metric="[^"]+">)[^<]*(<\/strong>)/g, '$1$2')
    .replace(/(data-countdown="[^"]+">)[^<]*(<\/span>)/g, '$1$2');
}

export function patchLiveMetrics(root, markup) {
  const temp = document.createElement('div');
  temp.innerHTML = markup;
  const fresh = new Map([...temp.querySelectorAll('[data-live-metric]')].map(el => [el.dataset.liveMetric, el.textContent]));
  for (const node of root.querySelectorAll('[data-live-metric]')) {
    const next = fresh.get(node.dataset.liveMetric);
    if (next !== undefined && node.textContent !== next) node.textContent = next;
  }
}

export function captureOpenPanels(root) {
  return new Set([...root.querySelectorAll('details[data-panel-key][open]')].map(el => el.dataset.panelKey));
}

export function restoreOpenPanels(root, openKeys) {
  if (!openKeys?.size) return;
  for (const el of root.querySelectorAll('details[data-panel-key]')) {
    if (openKeys.has(el.dataset.panelKey)) el.open = true;
  }
}

export const realTimeFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function formatAdvisorTime(at) {
  const ms = Number(at);
  if (!Number.isFinite(ms)) return '';
  const gDate = gameDate(ms);
  const gameText = gDate && Number.isFinite(+gDate) ? dateFormat.format(gDate) : '';
  const realText = realTimeFormat.format(new Date(ms));
  return gameText ? `${gameText} · ${realText}` : realText;
}

export const featureState = id => app.state.features?.[id];
