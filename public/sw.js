// Service Worker for Mr. President browser & Web Push notifications.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

// Map files are large and change only with a release. Each is requested with the release's version,
// so a kept copy is always the right one.
const ATLAS_CACHE = 'mr-atlas';

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.searchParams.has('v') ||
    !/^\/data\/(topo|geometry)\//.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(ATLAS_CACHE);
    const kept = await cache.match(event.request);
    if (kept) return kept;
    const response = await fetch(event.request);
    if (response.ok) {
      const copy = response.clone();
      // Replace the previous release's copy of this file.
      event.waitUntil(cache.delete(event.request, { ignoreSearch: true }).then(() => cache.put(event.request, copy)).catch(() => {}));
    }
    return response;
  })());
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {
    data = { title: 'Mr. President', body: event.data?.text() || 'New dispatch awaiting your office.' };
  }
  const title = data.title || 'Mr. President';
  const options = {
    body: data.body || 'Your office has an update.',
    tag: data.tag || 'mr-president-alert',
    data: { tab: data.tab || 'office', url: data.url || '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  const tab = event.notification.data?.tab || 'office';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin) {
          client.postMessage({ type: 'mr-notification-click', tab });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
