const CACHE = 'scripta-shell-v4';
const APP_BASE = new URL(self.registration.scope);
const SHELL = [
  new URL('./', APP_BASE).href,
  new URL('index.html', APP_BASE).href,
  new URL('presets/templates.json', APP_BASE).href,
  new URL('favicon.svg', APP_BASE).href,
];
const PRESETS_PATH = new URL('presets/', APP_BASE).pathname;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL))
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

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      const path = new URL(request.url).pathname;
      const shouldCache = response.ok && (
        ['script', 'style', 'image', 'font'].includes(request.destination) ||
        path.startsWith(PRESETS_PATH)
      );
      if (shouldCache) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(request, copy));
      }
      return response;
    })),
  );
});
