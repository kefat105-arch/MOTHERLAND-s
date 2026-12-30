// Lightweight, zero-decoder-contention prewarmer for proxied social & native videos.
// Uses section-scoped priority so only the currently visible section warms streams,
// instantly cancelling stale background prewarms whenever the user switches sections.

import {
  getActiveFocusSection,
  isSectionFocused,
  subscribeActiveFocusSection,
  type AppFocusSection,
} from './sectionFocusCoordinator';

interface WarmQueueItem {
  url: string;
  section: AppFocusSection | 'any';
}

const MAX_WARMED_URLS = 80;
const warmedVideoUrls = new Set<string>();
const warmedHosts = new Set<string>();
const pendingQueue: WarmQueueItem[] = [];
const activeWarms = new Map<string, { section: AppFocusSection | 'any'; controller: AbortController }>();
const MAX_CONCURRENT_WARMS = 2;
let prewarmPausedUntil = 0;

subscribeActiveFocusSection((nextSection) => {
  // Briefly yield background prewarming on section switch so primary view data loads first
  yieldPrewarmForActivePlayback(650);

  // Drop queued prewarms from sections we navigated away from
  for (let i = pendingQueue.length - 1; i >= 0; i--) {
    const item = pendingQueue[i];
    if (item.section !== 'any' && item.section !== nextSection) {
      pendingQueue.splice(i, 1);
    }
  }

  // Abort in-flight prewarms belonging to inactive sections
  activeWarms.forEach((entry, url) => {
    if (entry.section !== 'any' && entry.section !== nextSection) {
      try {
        entry.controller.abort();
      } catch {
        // ignore abort errors
      }
      activeWarms.delete(url);
    }
  });
});

function isSameOriginProxyStream(url: string): boolean {
  return (
    url.startsWith('/api/helper-bd/stream') ||
    (typeof window !== 'undefined' && url.startsWith(`${window.location.origin}/api/helper-bd/stream`))
  );
}

export function yieldPrewarmForActivePlayback(durationMs = 2200): void {
  const until = Date.now() + Math.max(400, durationMs);
  if (until > prewarmPausedUntil) {
    prewarmPausedUntil = until;
  }
}

function pumpWarmQueue(): void {
  if (Date.now() < prewarmPausedUntil) {
    if (pendingQueue.length > 0 && typeof window !== 'undefined') {
      const waitMs = Math.min(2500, Math.max(250, prewarmPausedUntil - Date.now()));
      window.setTimeout(() => pumpWarmQueue(), waitMs);
    }
    return;
  }

  const currentSection = getActiveFocusSection();

  while (activeWarms.size < MAX_CONCURRENT_WARMS && pendingQueue.length > 0) {
    const item = pendingQueue.shift()!;
    if (item.section !== 'any' && item.section !== currentSection) {
      continue;
    }
    const cleanUrl = item.url;
    if (activeWarms.has(cleanUrl)) continue;

    const controller = new AbortController();
    activeWarms.set(cleanUrl, { section: item.section, controller });

    const sameOriginProxy = isSameOriginProxyStream(cleanUrl);
    const rangeEnd = sameOriginProxy ? 262143 : 65535;
    const isSameOrigin =
      cleanUrl.startsWith('/') ||
      (typeof window !== 'undefined' && cleanUrl.startsWith(window.location.origin));

    const timeoutId =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), sameOriginProxy ? 4000 : 2500)
        : null;

    void (async () => {
      try {
        await fetch(cleanUrl, {
          method: 'GET',
          headers: { Range: `bytes=0-${rangeEnd}` },
          mode: isSameOrigin ? 'same-origin' : 'cors',
          credentials: 'omit',
          signal: controller.signal,
        }).catch(() => {});
      } catch {
        // Ignore range prewarm failures or aborts on section switch
      } finally {
        if (timeoutId !== null && typeof window !== 'undefined') {
          window.clearTimeout(timeoutId);
        }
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
    if (warmedHosts.size >= 12) return;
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

export function warmVideoStreamFast(
  videoUrl?: string | null,
  sourceSection?: AppFocusSection
): void {
  if (typeof window === 'undefined' || !videoUrl || typeof videoUrl !== 'string') return;
  if (sourceSection && !isSectionFocused(sourceSection)) return;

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

  const entry: WarmQueueItem = { url: cleanUrl, section: sourceSection || 'any' };
  if (isSameOriginProxyStream(cleanUrl)) {
    if (pendingQueue.length >= 6) {
      pendingQueue.pop();
    }
    pendingQueue.unshift(entry);
  } else {
    if (pendingQueue.length >= 6) {
      pendingQueue.shift();
    }
    pendingQueue.push(entry);
  }
  pumpWarmQueue();
}
