/**
 * Central Single-Active-Media Coordinator for Home Feed & Reels Carousel
 * Enforces Facebook-style feed playback rules:
 * 1. Only ONE inline video (or one horizontal Shorts carousel strip) plays at a time.
 * 2. Any playing video automatically pauses immediately when scrolled off-screen.
 * 3. Scrolling down/up automatically activates whichever video card is centered in the safe viewport.
 * 4. Manual tap/play on a lower/upper video immediately pauses any previously playing video.
 * 5. Navigating away from Home or opening any modal/fullscreen player immediately pauses all inline media.
 */

export interface AutoplayCandidate {
  id: string;
  element: HTMLElement;
  onActivate: () => void;
  onDeactivate: () => void;
}

const candidates = new Map<string, AutoplayCandidate>();
let activeId: string | null = null;
let manualLockId: string | null = null;
let isSuspended = false;
let homeFeedMuted = false;
const mutedListeners = new Set<(muted: boolean) => void>();

let rafScheduled = false;
let settleTimer: number | null = null;
let sharedObserver: IntersectionObserver | null = null;
let listenersAttached = false;

export function getHomeFeedMuted(): boolean {
  return homeFeedMuted;
}

export function setHomeFeedMuted(muted: boolean): void {
  if (homeFeedMuted === muted) return;
  homeFeedMuted = muted;
  mutedListeners.forEach((fn) => {
    try {
      fn(muted);
    } catch {
      // ignore
    }
  });
}

export function subscribeHomeFeedMuted(listener: (muted: boolean) => void): () => void {
  mutedListeners.add(listener);
  return () => {
    mutedListeners.delete(listener);
  };
}

function getVisibleRatioAndCenterDistance(el: HTMLElement): {
  visibleRatio: number;
  visiblePx: number;
  centerDistance: number;
} {
  if (typeof window === 'undefined' || !el.isConnected) {
    return { visibleRatio: 0, visiblePx: 0, centerDistance: Number.POSITIVE_INFINITY };
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return { visibleRatio: 0, visiblePx: 0, centerDistance: Number.POSITIVE_INFINITY };
  }

  const vh = window.innerHeight || 800;
  // Exclude sticky top header (~60px) and bottom navigation bar (~68px)
  const safeTop = 58;
  const safeBottom = Math.max(safeTop + 100, vh - 68);
  const safeCenter = (safeTop + safeBottom) / 2;

  const overlapTop = Math.max(rect.top, safeTop);
  const overlapBottom = Math.min(rect.bottom, safeBottom);
  const visiblePx = Math.max(0, overlapBottom - overlapTop);
  const visibleRatio = visiblePx / rect.height;
  const elCenter = (rect.top + rect.bottom) / 2;
  const centerDistance = Math.abs(elCenter - safeCenter);

  return { visibleRatio, visiblePx, centerDistance };
}

function deactivateCurrent(): void {
  if (!activeId) return;
  const prev = candidates.get(activeId);
  activeId = null;
  if (prev) {
    try {
      prev.onDeactivate();
    } catch {
      // ignore
    }
  }
}

export function pauseAllFeedAutoplay(): void {
  manualLockId = null;
  deactivateCurrent();
  candidates.forEach((c) => {
    try {
      c.onDeactivate();
    } catch {
      // ignore
    }
  });
}

function recomputeActiveCandidate(): void {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    deactivateCurrent();
    return;
  }
  if (isSuspended) {
    deactivateCurrent();
    return;
  }

  // First check if the currently active / manually locked video has scrolled out of view
  if (manualLockId) {
    const locked = candidates.get(manualLockId);
    if (!locked) {
      manualLockId = null;
    } else {
      const { visibleRatio } = getVisibleRatioAndCenterDistance(locked.element);
      // Pause immediately once the manually playing video moves out of view (< 35% visible)
      if (visibleRatio < 0.35) {
        manualLockId = null;
      } else {
        if (activeId !== locked.id) {
          deactivateCurrent();
          activeId = locked.id;
          locked.onActivate();
        }
        return;
      }
    }
  }

  if (activeId) {
    const cur = candidates.get(activeId);
    if (!cur) {
      activeId = null;
    } else {
      const { visibleRatio } = getVisibleRatioAndCenterDistance(cur.element);
      if (visibleRatio < 0.38) {
        deactivateCurrent();
      }
    }
  }

  // Rank visible candidates by how centered and visible they are in the safe viewport
  let best: AutoplayCandidate | null = null;
  let bestScore = -Infinity;
  let currentScore = -Infinity;

  candidates.forEach((cand) => {
    const { visibleRatio, centerDistance } = getVisibleRatioAndCenterDistance(cand.element);
    if (visibleRatio < 0.48) return;
    // Higher visibleRatio & closer to vertical center wins
    const score = visibleRatio * 220 - centerDistance * 0.45;
    if (cand.id === activeId) {
      currentScore = score;
    }
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  });

  if (!best) {
    deactivateCurrent();
    return;
  }

  const bestCand = best as AutoplayCandidate;

  // Hysteresis: keep the currently active card if it is still >= 48% visible and nearly as centered
  if (activeId && activeId !== bestCand.id && currentScore > -Infinity && bestScore - currentScore < 35) {
    return;
  }

  if (activeId !== bestCand.id) {
    deactivateCurrent();
    activeId = bestCand.id;
    try {
      bestCand.onActivate();
    } catch {
      // ignore
    }
  }
}

function scheduleRecompute(withSettle = false): void {
  if (typeof window === 'undefined') return;
  if (!rafScheduled) {
    rafScheduled = true;
    window.requestAnimationFrame(() => {
      rafScheduled = false;
      recomputeActiveCandidate();
    });
  }
  if (withSettle) {
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      settleTimer = null;
      recomputeActiveCandidate();
    }, 110);
  }
}

function ensureGlobalListeners(): void {
  if (typeof window === 'undefined' || listenersAttached) return;
  listenersAttached = true;

  const onScrollOrResize = () => scheduleRecompute(true);
  const onVisChange = () => scheduleRecompute(false);

  window.addEventListener('scroll', onScrollOrResize, { passive: true });
  window.addEventListener('resize', onScrollOrResize, { passive: true });
  document.addEventListener('visibilitychange', onVisChange);

  if (typeof IntersectionObserver !== 'undefined') {
    sharedObserver = new IntersectionObserver(
      () => {
        scheduleRecompute(true);
      },
      {
        threshold: [0, 0.2, 0.35, 0.48, 0.65, 0.85, 1],
      }
    );
  }
}

export function setAutoplaySuspended(suspended: boolean): void {
  if (isSuspended === suspended) return;
  isSuspended = suspended;
  if (suspended) {
    pauseAllFeedAutoplay();
  } else {
    scheduleRecompute(true);
  }
}

export function claimManualFeedPlayback(id: string): void {
  manualLockId = id;
  if (activeId && activeId !== id) {
    deactivateCurrent();
  }
  const target = candidates.get(id);
  if (target && !isSuspended) {
    if (activeId !== id) {
      activeId = id;
      try {
        target.onActivate();
      } catch {
        // ignore
      }
    }
  }
}

export function releaseManualFeedPlayback(id: string): void {
  if (manualLockId === id) {
    manualLockId = null;
  }
  if (activeId === id) {
    deactivateCurrent();
  }
}

export function isCandidateCurrentlyActive(id: string): boolean {
  return activeId === id && !isSuspended;
}

export function registerAutoplayCandidate(candidate: AutoplayCandidate): () => void {
  ensureGlobalListeners();
  candidates.set(candidate.id, candidate);
  sharedObserver?.observe(candidate.element);
  scheduleRecompute(true);

  return () => {
    sharedObserver?.unobserve(candidate.element);
    const existing = candidates.get(candidate.id);
    candidates.delete(candidate.id);
    if (manualLockId === candidate.id) manualLockId = null;
    if (activeId === candidate.id) {
      activeId = null;
      try {
        existing?.onDeactivate();
      } catch {
        // ignore
      }
    }
    scheduleRecompute(false);
  };
}
