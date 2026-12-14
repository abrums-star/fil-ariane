// Offline cache for Le fil d'Ariane, so the app opens from the home screen with no network.
//
// Strategy: network first, cache as the fallback. Online, a phone always gets the newest
// files (there is no build step and no versioned file names); offline, or on a network that
// does not answer within 3 seconds, it gets the last copy it saw.
//
// SHELL is every file the app needs to start. A file missing here still works online but
// breaks the first offline start: tests/sw.test.js fails when src/ and this list disagree.
// Bump CACHE only to throw away everything phones have stored.

const CACHE = 'fil-v1';

const SHELL = [
  './',
  'styles.css',
  'manifest.webmanifest',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'fonts/bricolage-grotesque.woff2',
  'fonts/figtree.woff2',
  'src/app.js',
  'src/config.js',
  'src/cycle.js',
  'src/day.js',
  'src/demo.js',
  'src/drag.js',
  'src/foods.js',
  'src/i18n.js',
  'src/merge.js',
  'src/sheet.js',
  'src/stats.js',
  'src/store.js',
  'src/sync-client.js',
  'src/sync.js',
  'src/time.js',
  'src/toast.js',
  'src/trends.js',
  'src/ui.js',
];

const SLOW_MS = 3000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // the sync server is never cached

  // Every way of opening the app (?demo, ?profile=..., an invite link) is the same page.
  const key = request.mode === 'navigate' ? new Request('./') : request;
  event.respondWith(networkFirst(event, request, key));
});

async function networkFirst(event, request, key) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key, { ignoreSearch: true });

  // 'no-cache' = always ask the server whether the file changed, so a phone never mixes a new
  // page with an old stylesheet kept by the browser's own cache.
  const fresh = fetch(request.url, { cache: 'no-cache' }).then((response) => {
    if (response.ok) event.waitUntil(cache.put(key, response.clone()));
    return response;
  });
  if (!cached) return fresh;

  const slow = new Promise((resolve) => setTimeout(() => resolve(cached), SLOW_MS));
  return Promise.race([fresh.catch(() => cached), slow]);
}
