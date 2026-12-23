// Keeps the map files of the current release.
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
