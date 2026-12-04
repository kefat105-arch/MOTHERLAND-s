// Lightweight, zero-overhead background preloader for native MP4/WebM & proxied social videos.
// Uses a strictly bounded 2-concurrent-fetch queue + 1 auto-releasing hidden <video> slot
// so warming opening keyframes NEVER saturates Chromium sockets or hardware decoders even
// after watching 20–50+ videos in a row.

const MAX_WARMED_URLS = 80;
const warmedVideoUrls = new Set<string>();
const warmedHosts = new Set<string>();
const pendingQueue: string[] = [];
const activeWarms = new Set<string>();
const MAX_CONCURRENT_WARMS = 2;

let preloadVideoSlot: HTMLVideoElement | null = null;
let preloadReleaseTimer: number | null = null;

function releasePreloadSlot(): void {
  if (preloadReleaseTimer !== null) {
    window.clearTimeout(preloadReleaseTimer);
    preloadReleaseTimer = null;
  }
  if (!preloadVideoSlot) return;
  try {
    preloadVideoSlot.onloadeddata = null;
    preloadVideoSlot.onerror = null;
    preloadVideoSlot.pause();
    if (preloadVideoSlot.getAttribute('src')) {
      preloadVideoSlot.removeAttribute('src');
      preloadVideoSlot.load();
    }
  } catch {
    // Ignore
  }
}

function getOrCreatePreloadSlot(): HTMLVideoElement | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  if (preloadVideoSlot) return preloadVideoSlot;
  const el = document.createElement('video');
  el.preload = 'metadata';
  el.muted = true;
  el.playsInline = true;
  el.setAttribute('playsinline', '');
  el.setAttribute('aria-hidden', 'true');
  el.style.position = 'fixed';
  el.style.width = '1px';
  el.style.height = '1px';
  el.style.top = '-9999px';
  el.style.left = '-9999px';
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
  document.body.appendChild(el);
  preloadVideoSlot = el;
  return el;
}

function pumpWarmQueue(): void {
  while (activeWarms.size < MAX_CONCURRENT_WARMS && pendingQueue.length > 0) {
    const cleanUrl = pendingQueue.shift()!;
    if (activeWarms.has(cleanUrl)) continue;
    activeWarms.add(cleanUrl);

    void (async () => {
      try {
        await fetch(cleanUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-262143' },
          mode:
            cleanUrl.startsWith('/') || cleanUrl.startsWith(window.location.origin)
              ? 'same-origin'
              : 'cors',
          credentials: 'omit',
          signal: AbortSignal.timeout(4500),
        }).catch(() => {});
      } catch {
        // Ignore range prewarm failures on strict CORS CDNs
      } finally {
        activeWarms.delete(cleanUrl);
        pumpWarmQueue();
      }
    })();
  }
}

export function preconnectMediaOrigin(mediaUrl?: string | null): void {
  if (typeof document === 'undefined' || !mediaUrl || typeof mediaUrl !== 'string') return;
  try {
    const url = new URL(mediaUrl, window.location.origin);
    if (url.origin === window.location.origin) return;
    if (warmedHosts.has(url.origin)) return;
    if (warmedHosts.size >= 16) return;
    warmedHosts.add(url.origin);

    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = url.origin;
    link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
  } catch {
    // Ignore invalid URLs
  }
}

export function warmVideoStreamFast(videoUrl?: string | null): void {
  if (typeof window === 'undefined' || !videoUrl || typeof videoUrl !== 'string') return;
  const cleanUrl = videoUrl.trim();
  if (!cleanUrl || cleanUrl.startsWith('blob:') || cleanUrl.startsWith('data:')) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  preconnectMediaOrigin(cleanUrl);

  if (warmedVideoUrls.has(cleanUrl)) return;
  if (warmedVideoUrls.size >= MAX_WARMED_URLS) {
    const oldest = warmedVideoUrls.values().next().value;
    if (oldest) warmedVideoUrls.delete(oldest);
  }
  warmedVideoUrls.add(cleanUrl);

  if (pendingQueue.length >= 6) {
    // Keep only freshest targets if user scrolls fast
    pendingQueue.shift();
  }
  pendingQueue.push(cleanUrl);
  pumpWarmQueue();

  // Warm media decoder briefly using a single auto-releasing <video preload="metadata"> slot
  try {
    const slot = getOrCreatePreloadSlot();
    if (slot) {
      if (preloadReleaseTimer !== null) {
        window.clearTimeout(preloadReleaseTimer);
      }
      slot.onloadeddata = () => releasePreloadSlot();
      slot.onerror = () => releasePreloadSlot();
      if (slot.getAttribute('src') !== cleanUrl) {
        slot.src = cleanUrl;
        slot.load();
      }
      preloadReleaseTimer = window.setTimeout(() => releasePreloadSlot(), 1800);
    }
  } catch {
    // Ignore
  }
}
