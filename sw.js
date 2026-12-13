const CACHE_NAME = 'apbudget-v4-6';

/**
 * Все модули приложения кэшируются при установке, чтобы интерфейс
 * открывался офлайн даже при первом повторном запуске.
 */
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './css/base.css',
  './css/layout.css',
  './css/components.css',
  './css/screens.css',
  './js/main.js',
  './js/config.js',
  './js/services/googleAuth.js',
  './js/services/driveApi.js',
  './js/services/driveSync.js',
  './js/ui/analytics.js',
  './js/ui/charts.js',
  './js/ui/data.js',
  './js/ui/dom.js',
  './js/ui/drive-conflict.js',
  './js/ui/format.js',
  './js/ui/icons.js',
  './js/ui/operation-draft.js',
  './js/ui/period-ui.js',
  './js/ui/periods.js',
  './js/ui/router.js',
  './js/ui/sheet.js',
  './js/ui/toast.js',
  './js/ui/screens/all-operations.js',
  './js/ui/screens/categories.js',
  './js/ui/screens/home.js',
  './js/ui/screens/operation.js',
  './js/ui/screens/reports.js',
  './js/ui/screens/settings.js',
  './js/ui/screens/transfer.js',
  './js/ui/screens/wallets.js',
  './src/index.js',
  './src/app.js',
  './src/core/datetime.js',
  './src/core/errors.js',
  './src/core/ids.js',
  './src/core/money.js',
  './src/core/validation.js',
  './src/db/db.js',
  './src/db/initialize.js',
  './src/db/schema.js',
  './src/repositories/categories.js',
  './src/repositories/operation-core.js',
  './src/repositories/operations.js',
  './src/repositories/settings.js',
  './src/repositories/snapshot-validation.js',
  './src/repositories/snapshots.js',
  './src/repositories/transfers.js',
  './src/repositories/wallets.js',
];

const NETWORK_ONLY_HOSTS = [
  'accounts.google.com',
  'oauth2.googleapis.com',
  'googleapis.com',
];

function isNetworkOnly(url) {
  return NETWORK_ONLY_HOSTS.some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
  );
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const fallback = await caches.match(request, { ignoreSearch: true });
    if (fallback) {
      return fallback;
    }
    throw error;
  }
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put('./index.html', response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match('./index.html', { ignoreSearch: true });
    if (cached) {
      return cached;
    }

    const root = await caches.match('./', { ignoreSearch: true });
    if (root) {
      return root;
    }

    throw new Error('Офлайн-версия ещё не сохранена.');
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('apbudget-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);

  // Google OAuth и Drive всегда идут в сеть: кэшировать токены и данные нельзя.
  if (isNetworkOnly(url)) {
    event.respondWith(fetch(request));
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});
