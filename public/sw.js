/* RIVEN Service Worker — App Shell & Public Static Assets Only.
 * Security rule: NEVER cache authenticated API responses, Firebase Auth tokens,
 * Firestore payloads, LiveKit media, or private user attachments in public SW caches.
 */

const SW_VERSION = 'riven-sw-v2';
const SHELL_CACHE = `${SW_VERSION}-shell`;
const STATIC_CACHE = `${SW_VERSION}-static`;
const FONTS_CACHE = `${SW_VERSION}-fonts`;
const ALLOWED_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, FONTS_CACHE]);

const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

const DENY_HOST_SUBSTRINGS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
  'googleapis.com/identitytoolkit',
  'livekit.cloud',
  'turn.',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('riven-sw-') && !ALLOWED_CACHES.has(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (data.type === 'CLEAR_RUNTIME_CACHES') {
    event.waitUntil(
      Promise.all([caches.delete(STATIC_CACHE), caches.delete(FONTS_CACHE)]).catch(() => undefined)
    );
  }
});

function isDeniedRequest(request, url) {
  if (request.method !== 'GET') return true;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  if (request.headers.get('authorization')) return true;
  if (request.headers.get('accept')?.includes('text/event-stream')) return true;

  const isSameOrigin = url.origin === self.location.origin;
  if (isSameOrigin) {
    if (url.pathname.startsWith('/api/')) return true;
    if (url.pathname.startsWith('/__/')) return true;
    if (url.pathname === '/sw.js') return true;
    // Vite dev HMR / virtual module routes should always hit the network
    if (url.pathname.startsWith('/@vite') || url.pathname.startsWith('/@fs') || url.pathname.startsWith('/node_modules/')) {
      return true;
    }
  } else {
    const isGoogleFont =
      url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
    if (!isGoogleFont) return true;
    if (DENY_HOST_SUBSTRINGS.some((sub) => url.hostname.includes(sub))) return true;
  }

  return false;
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.slice(0, keys.length - maxEntries);
  await Promise.all(excess.map((req) => cache.delete(req)));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (isDeniedRequest(request, url)) return;

  // Navigation requests: network-first, fallback to cached shell or branded offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          return response;
        } catch {
          const cachedOffline = await caches.match('/offline.html');
          if (cachedOffline) return cachedOffline;
          return new Response('You are offline. Please reconnect to use RIVEN.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })()
    );
    return;
  }

  // Google Fonts: stale-while-revalidate
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONTS_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res && (res.status === 200 || res.type === 'opaque')) {
              void cache.put(request, res.clone());
              void trimCache(FONTS_CACHE, 40);
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Pre-cached public icons & manifest
  if (PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res && res.status === 200 && res.type === 'basic') {
              void cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
    return;
  }

  // Hashed Vite production static assets ONLY (/assets/*)
  if (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const res = await fetch(request);
        if (res && res.status === 200 && res.type === 'basic') {
          void cache.put(request, res.clone());
          void trimCache(STATIC_CACHE, 80);
        }
        return res;
      })
    );
  }
});

function sanitizeNotificationUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '/chats';
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Fall through to safe default
  }
  return '/chats';
}

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { body: event.data.text() };
  }

  const notif = payload.notification && typeof payload.notification === 'object' ? payload.notification : {};
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};

  const title = typeof (notif.title || payload.title) === 'string'
    ? String(notif.title || payload.title).slice(0, 120)
    : 'RIVEN';
  const body = typeof (notif.body || payload.body) === 'string'
    ? String(notif.body || payload.body).slice(0, 240)
    : 'You have new activity.';
  const targetUrl = sanitizeNotificationUrl(data.url || payload.url || '/chats');
  const tag = typeof (data.tag || payload.tag) === 'string'
    ? String(data.tag || payload.tag).slice(0, 96)
    : 'riven-alert';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      data: { url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url;
  const targetPath = sanitizeNotificationUrl(rawUrl);
  const fullTargetUrl = new URL(targetPath, self.location.origin).toString();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && 'focus' in client) {
            if ('navigate' in client) {
              void client.navigate(fullTargetUrl).catch(() => undefined);
            }
            return client.focus();
          }
        } catch {
          // Ignore malformed client URL
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fullTargetUrl);
      }
      return undefined;
    })
  );
});

