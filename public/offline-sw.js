// MOTHERLAND Lightweight Offline Service Worker (handles instant app shell, sleeping-server / offline feeds, and offline media playback)
const SHELL_CACHE = 'motherland-app-shell-v4';
const MEDIA_CACHE = 'motherland-offline-media-v1';
const API_CACHE = 'motherland-api-feed-v4';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => {
      return cache.addAll(['/icon.svg', '/pwa-192x192.png']).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith('motherland-app-shell-') && k !== SHELL_CACHE) ||
                (k.startsWith('motherland-api-feed-') && k !== API_CACHE) ||
                k.startsWith('workbox-')
            )
            .map((k) => caches.delete(k))
        )
      ),
    ])
  );
});

async function fetchWithTimeout(request, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function buildRangeResponse(request, cachedResponse) {
  const rangeHeader = request.headers.get('range');
  if (!rangeHeader || !cachedResponse) return cachedResponse;

  try {
    const buf = await cachedResponse.arrayBuffer();
    const total = buf.byteLength;
    const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
    if (!match) return cachedResponse;

    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
    if (Number.isNaN(start) || start >= total || start > end) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }

    const sliced = buf.slice(start, end + 1);
    const headers = new Headers(cachedResponse.headers);
    headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
    headers.set('Content-Length', String(sliced.byteLength));
    headers.set('Accept-Ranges', 'bytes');
    if (!headers.get('Content-Type')) {
      headers.set('Content-Type', 'video/mp4');
    }

    return new Response(sliced, {
      status: 206,
      statusText: 'Partial Content',
      headers,
    });
  } catch {
    return cachedResponse;
  }
}

function isViteOrDevRequest(url) {
  const p = url.pathname;
  return (
    p.startsWith('/src/') ||
    p.startsWith('/@') ||
    p.startsWith('/node_modules/') ||
    p.endsWith('.ts') ||
    p.endsWith('.tsx') ||
    p.endsWith('.jsx') ||
    p === '/registerSW.js' ||
    p === '/sw.js' ||
    p === '/offline-sw.js' ||
    (url.searchParams.has('t') && p.includes('@vite'))
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Skip WebSockets, Vite dev modules, HMR pings, and Chrome extensions
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.pathname.startsWith('/ws') || isViteOrDevRequest(url)) return;

  // 1. Uploaded & Offline Media Video Files: Serve from MediaCache immediately if already saved, else fetch & pass through
  if (
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/api/media/') ||
    url.pathname.startsWith('/api/helper-bd/stream')
  ) {
    event.respondWith(
      (async () => {
        const mediaCache = await caches.open(MEDIA_CACHE);
        const cacheKey = url.pathname + url.search;
        const preCached =
          (await mediaCache.match(cacheKey)) ||
          (await mediaCache.match(url.pathname)) ||
          (await mediaCache.match(req));

        if (preCached && self.navigator && self.navigator.onLine === false) {
          return buildRangeResponse(req, preCached);
        }

        try {
          const networkRes = await fetch(req);
          if (networkRes && networkRes.status === 200 && !req.headers.get('range')) {
            mediaCache.put(cacheKey, networkRes.clone()).catch(() => {});
          }
          return networkRes;
        } catch {
          if (preCached) {
            return buildRangeResponse(req, preCached);
          }
          return new Response('Offline media unavailable', { status: 503 });
        }
      })()
    );
    return;
  }

  // 2. Read-only Feed & Hub APIs: network timeout + seamless cached fallback when sleeping/offline
  if (
    url.origin === self.location.origin &&
    (url.pathname === '/api/posts' ||
      url.pathname === '/api/stories' ||
      url.pathname === '/api/social/mixed' ||
      url.pathname === '/api/youtube/live' ||
      url.pathname === '/api/live/streams' ||
      url.pathname.startsWith('/api/videos/') ||
      url.pathname.startsWith('/api/books') ||
      url.pathname.startsWith('/api/movies/catalog') ||
      url.pathname.startsWith('/api/quran/') ||
      url.pathname === '/api/creators/following' ||
      url.pathname === '/api/notifications' ||
      url.pathname === '/api/friends' ||
      url.pathname === '/api/messages/conversations' ||
      url.pathname === '/api/auth/me')
  ) {
    event.respondWith(
      (async () => {
        const apiCache = await caches.open(API_CACHE);
        try {
          const res = await fetchWithTimeout(req, 8000);
          if (res && res.ok) {
            apiCache.put(req, res.clone()).catch(() => {});
            return res;
          }
          if (res && res.status >= 500) {
            const cached = await apiCache.match(req);
            if (cached) return cached;
          }
          return res;
        } catch {
          const cached = await apiCache.match(req);
          if (cached) return cached;
          return new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      })()
    );
    return;
  }

  // Skip other /api/ calls
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) {
    return;
  }

  // 3. App Shell & Static Production Assets: Generous timeout NetworkFirst with safe offline fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(SHELL_CACHE);
        try {
          const res = await fetchWithTimeout(req, req.mode === 'navigate' ? 15000 : 20000);
          if (res && res.status === 200) {
            if (req.mode === 'navigate') {
              const htmlPreview = await res.clone().text().catch(() => '');
              // Never cache Vite dev HTML into production shell cache
              if (!htmlPreview.includes('/@vite/client')) {
                shellCache.put(req, res.clone()).catch(() => {});
              }
            } else {
              shellCache.put(req, res.clone()).catch(() => {});
            }
            return res;
          }
          if (res && res.status >= 500) {
            const cached = await shellCache.match(req);
            if (cached) return cached;
            if (req.mode === 'navigate') {
              return (await shellCache.match('/')) || (await shellCache.match('/index.html')) || res;
            }
          }
          return res;
        } catch {
          const cached = await shellCache.match(req);
          if (cached) return cached;
          if (req.mode === 'navigate') {
            return (
              (await shellCache.match('/')) ||
              (await shellCache.match('/index.html')) ||
              new Response('Offline', { status: 503 })
            );
          }
          return fetch(req);
        }
      })()
    );
  }
});
