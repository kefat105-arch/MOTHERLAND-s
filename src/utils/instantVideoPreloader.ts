// Lightweight, zero-overhead background preloader for native MP4/WebM & proxied social videos.
// Uses a tiny 2-slot reusable hidden <video preload="auto"> pool + bounded LRU set so
// upcoming feed/Shorts/Up-Next videos have their headers & opening frames decoded in RAM
// before the user reaches them — eliminating visible loading delays on play/swipe.

const MAX_WARMED_URLS = 80;
const warmedVideoUrls = new Set<string>();
const warmedHosts = new Set<string>();

const PRELOAD_POOL_SIZE = 2;
const preloadVideoPool: HTMLVideoElement[] = [];
let preloadCursor = 0;

function getOrCreatePreloadSlot(): HTMLVideoElement | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  if (preloadVideoPool.length < PRELOAD_POOL_SIZE) {
    const el = document.createElement('video');
    el.preload = 'auto';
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
    preloadVideoPool.push(el);
    return el;
  }
  const slot = preloadVideoPool[preloadCursor % PRELOAD_POOL_SIZE];
  preloadCursor = (preloadCursor + 1) % PRELOAD_POOL_SIZE;
  return slot;
}

export function preconnectMediaOrigin(mediaUrl?: string | null): void {
  if (typeof document === 'undefined' || !mediaUrl || typeof mediaUrl !== 'string') return;
  try {
    const url = new URL(mediaUrl, window.location.origin);
    if (url.origin === window.location.origin) return;
    if (warmedHosts.has(url.origin)) return;
    if (warmedHosts.size >= 24) return;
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

  // 1) Warm HTTP range cache (moov atom + opening GOP keyframes) so <video> plays at 0ms
  try {
    void fetch(cleanUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-524287' },
      mode: cleanUrl.startsWith('/') || cleanUrl.startsWith(window.location.origin) ? 'same-origin' : 'cors',
      credentials: 'omit',
      signal: AbortSignal.timeout(5500),
    }).catch(() => {});
  } catch {
    // Ignore range prewarm failures on strict CORS CDNs; hidden <video> slot handles them below
  }

  // 2) Warm media decoder buffer via reusable 2-slot hidden <video preload="auto">
  try {
    const slot = getOrCreatePreloadSlot();
    if (slot && slot.getAttribute('src') !== cleanUrl) {
      slot.src = cleanUrl;
      slot.load();
    }
  } catch {
    // Ignore
  }
}
