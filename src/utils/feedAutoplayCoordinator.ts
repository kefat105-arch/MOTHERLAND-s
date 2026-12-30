/**
 * Central Single-Active-Media Coordinator for Home Feed & Reels Carousel
 * Enforces Facebook-style feed playback rules:
 * 1. Only ONE inline video (or one horizontal Shorts carousel strip) plays at a time.
 * 2. Any playing video automatically pauses immediately when scrolled off-screen.
 * 3. Scrolling down/up automatically activates whichever video card is centered in the safe viewport.
 * 4. Manual tap/play on a lower/upper video immediately pauses any previously playing video.
 * 5. Navigating away from Home or opening any modal/fullscreen player immediately pauses all inline media.
 */

import { getCommentsMediaLocked } from './commentsMediaLock';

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
let lastScrollEventAt = 0;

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
  if (typeof document !== 'undefined' && document.hidden) {
    deactivateCurrent();
    return;
  }
  if (isSuspended || getCommentsMediaLocked()) {
    deactivateCurrent();
    return;
  }

  // First check if the currently active / manually locked video has scrolled out of view
  if (manualLockId) {
    const locked = candidates.get(manualLockId);
    if (!locked) {
      manualLockId = null;
    } else {
      const { visibleRatio, visiblePx } = getVisibleRatioAndCenterDistance(locked.element);
      // Keep manually started video playing while reasonably visible, then release cleanly
      if (visibleRatio < 0.14 && visiblePx < 45) {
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

  let activeVisibleRatio = 0;
  if (activeId) {
    const cur = candidates.get(activeId);
    if (!cur) {
      activeId = null;
    } else {
      const { visibleRatio, visiblePx } = getVisibleRatioAndCenterDistance(cur.element);
      activeVisibleRatio = visibleRatio;
      if (visibleRatio < 0.15 && visiblePx < 45) {
        deactivateCurrent();
        activeVisibleRatio = 0;
      }
    }
  }

  // Rank visible candidates by how centered and visible they are in the safe viewport
  let best: AutoplayCandidate | null = null;
  let bestScore = -Infinity;
  let bestRatio = 0;
  let currentScore = -Infinity;

  candidates.forEach((cand) => {
    const { visibleRatio, centerDistance } = getVisibleRatioAndCenterDistance(cand.element);
    if (cand.id === activeId && visibleRatio >= 0.15) {
      currentScore = visibleRatio * 220 - centerDistance * 0.45;
    }
    if (visibleRatio < 0.48) return;
    // Higher visibleRatio & closer to vertical center wins
    const score = visibleRatio * 220 - centerDistance * 0.45;
    if (cand.id === activeId) {
      currentScore = score;
    }
    if (score > bestScore) {
      bestScore = score;
      bestRatio = visibleRatio;
      best = cand;
    }
  });

  if (!best) {
    if (activeId) {
      const cur = candidates.get(activeId);
      if (!cur || getVisibleRatioAndCenterDistance(cur.element).visibleRatio < 0.15) {
        deactivateCurrent();
      }
    }
    return;
  }

  const bestCand = best as AutoplayCandidate;

  // Strong sticky hysteresis: never interrupt an actively playing visible video on minor scroll/layout jitter
  const requiredLead = activeVisibleRatio >= 0.25 ? 140 : 65;
  if (activeId && activeId !== bestCand.id && currentScore > -Infinity) {
    if (bestScore - currentScore < requiredLead || (activeVisibleRatio >= 0.35 && bestRatio < activeVisibleRatio + 0.18)) {
      return;
    }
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

function recomputeActiveBoundsOnly(): void {
  if (typeof document !== 'undefined' && document.hidden) {
    deactivateCurrent();
    return;
  }
  if (isSuspended) {
    deactivateCurrent();
    return;
  }
  if (manualLockId) {
    const locked = candidates.get(manualLockId);
    if (!locked) {
      manualLockId = null;
    } else {
      const { visibleRatio, visiblePx } = getVisibleRatioAndCenterDistance(locked.element);
      if (visibleRatio < 0.14 && visiblePx < 45) {
        manualLockId = null;
      }
    }
  }
  if (activeId) {
    const cur = candidates.get(activeId);
    if (!cur) {
      activeId = null;
    } else if (activeId !== manualLockId) {
      const { visibleRatio, visiblePx } = getVisibleRatioAndCenterDistance(cur.element);
      if (visibleRatio < 0.15 && visiblePx < 45) {
        deactivateCurrent();
      }
    }
  }
}

function scheduleRecompute(withSettle = false): void {
  if (typeof window === 'undefined') return;
  if (!rafScheduled) {
    rafScheduled = true;
    window.requestAnimationFrame(() => {
      rafScheduled = false;
      // While the user is actively flinging/scrolling fast, only pause offscreen active video
      // (1-2 rect reads) instead of measuring all 50+ cards and mounting decoders mid-fling.
      if (Date.now() - lastScrollEventAt < 85) {
        recomputeActiveBoundsOnly();
      } else {
        recomputeActiveCandidate();
      }
    });
  }
  if (withSettle) {
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      settleTimer = null;
      recomputeActiveCandidate();
    }, 95);
  }
}

function ensureGlobalListeners(): void {
  if (typeof window === 'undefined' || listenersAttached) return;
  listenersAttached = true;

  const onScroll = () => {
    lastScrollEventAt = Date.now();
    scheduleRecompute(true);
  };
  const onResize = () => scheduleRecompute(true);
  const onVisChange = () => scheduleRecompute(false);

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisChange);

  if (typeof IntersectionObserver !== 'undefined') {
    sharedObserver = new IntersectionObserver(
      () => {
        scheduleRecompute(true);
      },
      {
        threshold: [0, 0.25, 0.5, 0.75],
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
  if (getCommentsMediaLocked()) return;
  manualLockId = id;
  if (activeId && activeId !== id) {
    deactivateCurrent();
  }
  const target = candidates.get(id);
  if (target && !isSuspended && !getCommentsMediaLocked()) {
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
  if (!activeId) {
    scheduleRecompute(true);
  }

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
      scheduleRecompute(false);
    }
  };
}
