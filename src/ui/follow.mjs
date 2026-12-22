// What this browser remembers for its owner: followed countries, and when they last looked.
const FOLLOW = 'watcher-follow';
const VISIT = 'watcher-visit';
const ALERTS = 'watcher-alerts';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage can be unavailable. */ } };

let followed = null;
const list = () => followed ??= new Set([].concat(read(FOLLOW, [])).filter(id => typeof id === 'string'));

export const follows = id => list().has(id);
export const followedNations = () => [...list()];
export function toggleFollow(id) {
  if (!list().delete(id)) list().add(id);
  write(FOLLOW, [...list()]);
  return follows(id);
}

export const lastVisit = worldId => { const visit = read(VISIT, null); return visit?.world === worldId ? visit.at : null; };
export const rememberVisit = (worldId, at) => write(VISIT, { world: worldId, at });

export const alertsOn = () => read(ALERTS, false) === true && globalThis.Notification?.permission === 'granted';
export async function switchAlerts() {
  if (alertsOn()) { write(ALERTS, false); return 'off'; }
  if (typeof Notification === 'undefined') return 'unsupported';
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  write(ALERTS, permission === 'granted');
  return permission === 'granted' ? 'on' : 'blocked';
}

// Big news from a followed country, while the page is in the background.
export function alertFollowed(events) {
  if (!alertsOn() || !document.hidden) return;
  for (const event of events) {
    if (!['headline', 'epoch'].includes(event.level) || !event.nations.some(follows)) continue;
    try { new Notification(event.message, { tag: `watcher-${event.id}`, icon: '/apple-touch-icon.png' }); } catch { /* Some browsers allow this only from a service worker. */ }
  }
}

// The few things most worth knowing after time away: the biggest first, no country twice.
export function digestOf(events, since, keep = 5) {
  const rank = event => (event.level === 'epoch' ? 4 : 0) + (event.nations.some(follows) ? 3 : 0) + (event.why ? 1 : 0) + (event.kind === 'diplomacy' ? -1 : 0);
  const taken = new Set();
  return events.filter(event => event.at > since).sort((a, b) => rank(b) - rank(a) || b.at - a.at)
    .filter(event => { const [id] = event.nations; if (id && taken.has(id)) return false; if (id) taken.add(id); return true; })
    .slice(0, keep).sort((a, b) => a.at - b.at);
}
