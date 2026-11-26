// Browser Notification & Service Worker integration for Mr. President.
const STORAGE_KEY = 'mr-notified-ids';
let registrationPromise = null;

export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission() {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

export function registerNotificationWorker(onClickTab) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker.register('/sw.js').catch(() => null);
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'mr-notification-click' && event.data.tab) {
        onClickTab?.(event.data.tab);
      }
    });
  }
  return registrationPromise;
}

function loadSentIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSentIds(ids) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(-100)));
  } catch { /* Storage can be unavailable. */ }
}

export async function requestBrowserNotifications() {
  if (!notificationsSupported()) return { permission: 'unsupported', subscription: null };
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') return { permission, subscription: null };
  const reg = await registerNotificationWorker();
  let subscription = null;
  try {
    if (reg?.pushManager) {
      const existing = await reg.pushManager.getSubscription();
      if (existing) subscription = existing.toJSON();
    }
  } catch { /* PushManager optional when VAPID is not configured. */ }
  return { permission, subscription };
}

export async function dispatchBrowserNotifications(state, onClickTab) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  const feed = state?.features?.notifications;
  if (!feed?.items?.length) return;
  const sent = loadSentIds();
  const seen = new Set(sent);
  const fresh = feed.items.filter(item => item.unread && !seen.has(item.id));
  if (!fresh.length) return;

  const reg = await registerNotificationWorker(onClickTab);
  for (const item of fresh.slice(0, 3)) {
    seen.add(item.id);
    sent.push(item.id);
    try {
      if (reg?.showNotification) {
        await reg.showNotification(item.title, {
          body: item.body,
          tag: item.id,
          data: { tab: item.tab || 'office', url: '/' },
        });
      } else {
        const note = new Notification(item.title, { body: item.body, tag: item.id });
        note.onclick = () => {
          window.focus();
          onClickTab?.(item.tab || 'office');
          note.close();
        };
      }
    } catch { /* Ignore browser notification errors in restricted contexts. */ }
  }
  saveSentIds(sent);
}
