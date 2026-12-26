/* SpiderDash Service Worker — subpath-safe app shell + lazy GLB caching */
const SHELL_CACHE = 'spiderdash-shell-v1';
const ASSETS_CACHE = 'spiderdash-assets-v1';
const MODELS_CACHE = 'spiderdash-models-v1';
const ACTIVE_CACHES = new Set([SHELL_CACHE, ASSETS_CACHE, MODELS_CACHE]);

const SHELL_PATHS = [
  './',
  './index.html',
  './favicon.svg',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

function getScopeUrl() {
  return self.registration.scope;
}

function isInScope(urlString) {
  return urlString.startsWith(getScopeUrl());
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => {
        const urls = SHELL_PATHS.map((p) => new URL(p, getScopeUrl()).href);
        return cache.addAll(urls);
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('spiderdash-') && !ACTIVE_CACHES.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = request.url;
  if (!isInScope(url)) return;

  const parsed = new URL(url);
  const scopePath = new URL(getScopeUrl()).pathname;
  const relPath = parsed.pathname.startsWith(scopePath)
    ? parsed.pathname.slice(scopePath.length)
    : parsed.pathname;

  // Navigation requests: network-first so online players always get new deploys,
  // with clean offline fallback to cached app shell.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(new URL('./index.html', getScopeUrl()).href, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (
            (await cache.match(request)) ||
            (await cache.match(new URL('./index.html', getScopeUrl()).href)) ||
            (await cache.match(new URL('./', getScopeUrl()).href)) ||
            new Response('SpiderDash is offline. Connect once to load the game.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        }),
    );
    return;
  }

  // Lazy runtime cache-first for heavy 3D GLBs (never precached up front).
  if (relPath.startsWith('models/') && relPath.endsWith('.glb')) {
    event.respondWith(cacheFirst(request, MODELS_CACHE));
    return;
  }

  // Hashed Vite asset bundles: cache-first.
  if (relPath.startsWith('assets/')) {
    event.respondWith(cacheFirst(request, ASSETS_CACHE));
    return;
  }

  // Shell resources (manifest, favicon, icons): cache-first with network fallback.
  if (
    relPath.startsWith('icons/') ||
    relPath === 'manifest.webmanifest' ||
    relPath === 'index.html' ||
    relPath === 'favicon.svg'
  ) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
  }
});
