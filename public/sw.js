// Scripta service worker.
// - Page navigations and the template catalogue: network-first, so a new deploy is picked up
//   on the next visit; the cached copy is only used when offline.
// - Hashed build files (/assets/…): cache-first. Their names change whenever their content does.
// - Preset files: stale-while-revalidate.
const CACHE = 'scripta-shell-v5';
const APP_BASE = new URL(self.registration.scope);
const ASSETS_PATH = new URL('assets/', APP_BASE).pathname;
const PRESETS_PATH = new URL('presets/', APP_BASE).pathname;
const SHELL = [new URL('./', APP_BASE).href, new URL('presets/templates.json', APP_BASE).href];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.all(SHELL.map(url => cache.add(url).catch(() => undefined))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const put = (request, response) => {
  if (response && response.ok) { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(request, copy)); }
  return response;
};

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' || url.pathname.endsWith('/templates.json')) {
    const key = request.mode === 'navigate' ? new URL('./', APP_BASE).href : request;
    event.respondWith(
      fetch(request).then(response => put(key, response)).catch(() => caches.match(key).then(hit => hit || Response.error())),
    );
    return;
  }

  if (url.pathname.startsWith(ASSETS_PATH)) {
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => put(request, response))));
    return;
  }

  if (url.pathname.startsWith(PRESETS_PATH)) {
    event.respondWith(caches.match(request).then(hit => {
      const refresh = fetch(request).then(response => put(request, response)).catch(() => hit);
      return hit || refresh;
    }));
  }
});
