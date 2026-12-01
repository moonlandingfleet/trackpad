/* Trackpad service worker — minimal, network-first with cache fallback.
 * Purpose: make the app installable as a PWA on the phone. Static shell only;
 * WebSocket traffic and POSTs are never intercepted. */
const CACHE = 'trackpad-v42';
const SHELL = ['/', '/index.html', '/manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Never serve stale API responses from cache.
  if (url.pathname.startsWith('/transcribe') || url.pathname.startsWith('/health')) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // Opportunistic cache write; ignore failures (opaque/oversized etc.)
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      .catch(() =>
        caches.match(e.request).then((hit) => hit || caches.match('/index.html'))
      )
  );
});
