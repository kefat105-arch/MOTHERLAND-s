import React, { useEffect, useRef, useState } from 'react';

interface BackEntry {
  id: string;
  priority: number;
  handler: () => void;
}

interface SectionPagerConfig {
  canStep: (direction: 'next' | 'prev') => boolean;
  onStep: (direction: 'next' | 'prev') => boolean;
}

const backStack: BackEntry[] = [];
let activeSectionPager: SectionPagerConfig | null = null;
let globalListenersAttached = false;
let historyDepth = 0;

function getTopEntry(): BackEntry | null {
  if (backStack.length === 0) return null;
  // Highest priority wins; ties break by most recently registered
  let best = backStack[backStack.length - 1];
  for (let i = backStack.length - 1; i >= 0; i--) {
    if (backStack[i].priority > best.priority) {
      best = backStack[i];
    }
  }
  return best;
}

function hasOverlayBackHandler(): boolean {
  const top = getTopEntry();
  return Boolean(top && top.priority > 15);
}

let lastBackTriggerMs = 0;

export function triggerTopBackAction(): boolean {
  const now = Date.now();
  if (now - lastBackTriggerMs < 180) return false;
  const top = getTopEntry();
  if (!top) return false;
  lastBackTriggerMs = now;
  top.handler();
  return true;
}

type ProgressListener = (progressPx: number) => void;
const progressListeners = new Set<ProgressListener>();

export function subscribeEdgeSwipeProgress(cb: ProgressListener): () => void {
  progressListeners.add(cb);
  return () => {
    progressListeners.delete(cb);
  };
}

function notifyEdgeProgress(px: number) {
  progressListeners.forEach((cb) => cb(px));
}

function ensureGlobalBackListeners() {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;

  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let trackingSwipe = false;
  let lockedHorizontal = false;

  const isBlockedTarget = (target: EventTarget | null, touchX: number, touchY: number): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    if (
      target.closest(
        'input, textarea, select, [contenteditable="true"], [role="slider"], [data-no-edge-back="true"], [data-player-control="true"]'
      )
    ) {
      return true;
    }

    // Avoid interfering with native <video controls> bottom scrubber area
    const videoEl = target.closest('video');
    if (videoEl && videoEl.hasAttribute('controls')) {
      const rect = videoEl.getBoundingClientRect();
      if (rect.height > 80 && touchY >= rect.bottom - 52) {
        return true;
      }
    }

    // Allow screen-edge swipes everywhere, even over scrollable horizontal strips
    const nearEdge = touchX <= 28 || touchX >= window.innerWidth - 28;
    if (nearEdge) return false;

    // Avoid hijacking horizontal scroll trays / carousels / tab bars in middle of screen
    let el: HTMLElement | null = target;
    while (el && el !== document.body) {
      if (el.dataset.horizontalStrip === 'true') {
        return true;
      }
      if (el.scrollWidth > el.clientWidth + 6) {
        const overflowX = window.getComputedStyle(el).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll') {
          return true;
        }
      }
      el = el.parentElement;
    }
    return false;
  };

  window.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches.length !== 1 || (backStack.length === 0 && !activeSectionPager)) {
        trackingSwipe = false;
        lockedHorizontal = false;
        return;
      }
      const t = e.touches[0];
      if (!isBlockedTarget(e.target, t.clientX, t.clientY)) {
        trackingSwipe = true;
        lockedHorizontal = false;
        startX = t.clientX;
        startY = t.clientY;
        startTime = Date.now();
      } else {
        trackingSwipe = false;
        lockedHorizontal = false;
      }
    },
    { passive: true }
  );

  window.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (!trackingSwipe || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const absDx = Math.abs(dx);
      const dy = Math.abs(t.clientY - startY);

      if (!lockedHorizontal) {
        if (dy > 42 && absDx < 30) {
          trackingSwipe = false;
          notifyEdgeProgress(0);
          return;
        }
        if (absDx >= 18 && absDx > dy * 1.45) {
          lockedHorizontal = true;
        } else {
          return;
        }
      }

      if (dy > 68 && absDx < dy * 1.1) {
        trackingSwipe = false;
        lockedHorizontal = false;
        notifyEdgeProgress(0);
        return;
      }

      const dir: 'next' | 'prev' = dx < 0 ? 'next' : 'prev';
      const canAct =
        hasOverlayBackHandler() ||
        (activeSectionPager ? activeSectionPager.canStep(dir) : false) ||
        (backStack.length > 0 && !activeSectionPager);
      if (!canAct) {
        notifyEdgeProgress(0);
        return;
      }

      const signedProgress = dx > 0 ? Math.min(96, dx) : -Math.min(96, absDx);
      notifyEdgeProgress(signedProgress);
    },
    { passive: true }
  );

  const finishSwipe = (e: TouchEvent) => {
    if (!trackingSwipe) return;
    const wasLocked = lockedHorizontal;
    trackingSwipe = false;
    lockedHorizontal = false;
    const t = e.changedTouches[0];
    const dx = t ? t.clientX - startX : 0;
    const absDx = Math.abs(dx);
    const dy = t ? Math.abs(t.clientY - startY) : 999;
    const elapsed = Date.now() - startTime;
    notifyEdgeProgress(0);

    if (
      (absDx >= 72 || (wasLocked && absDx >= 42 && elapsed <= 260)) &&
      dy < 65 &&
      absDx > dy * 1.4
    ) {
      if (hasOverlayBackHandler()) {
        triggerTopBackAction();
        return;
      }
      const dir: 'next' | 'prev' = dx < 0 ? 'next' : 'prev';
      if (activeSectionPager && activeSectionPager.onStep(dir)) {
        return;
      }
      triggerTopBackAction();
    }
  };

  window.addEventListener('touchend', finishSwipe, { passive: true });
  window.addEventListener(
    'touchcancel',
    () => {
      trackingSwipe = false;
      lockedHorizontal = false;
      notifyEdgeProgress(0);
    },
    { passive: true }
  );

  // Sync Android/browser hardware Back button via history stack
  window.addEventListener('popstate', () => {
    const handled = triggerTopBackAction();
    if (handled) {
      historyDepth = Math.max(0, historyDepth - 1);
      // Keep a guard entry if more stacked views exist
      if (backStack.length > 1 && historyDepth === 0) {
        try {
          window.history.pushState({ mlBack: true }, '');
          historyDepth++;
        } catch {
          // Ignore sandbox history limits
        }
      }
    }
  });
}

/**
 * Registers a top-level main section pager for stepping left/right across tabs
 * when no modal/overlay/comments sheet (priority > 15) is active.
 */
export function useHorizontalSectionPager(
  canStep: (direction: 'next' | 'prev') => boolean,
  onStep: (direction: 'next' | 'prev') => boolean,
  enabled = true
) {
  const canStepRef = useRef(canStep);
  const onStepRef = useRef(onStep);
  canStepRef.current = canStep;
  onStepRef.current = onStep;

  useEffect(() => {
    ensureGlobalBackListeners();
    if (!enabled) return;
    const pager: SectionPagerConfig = {
      canStep: (dir) => canStepRef.current(dir),
      onStep: (dir) => onStepRef.current(dir),
    };
    activeSectionPager = pager;
    return () => {
      if (activeSectionPager === pager) {
        activeSectionPager = null;
      }
    };
  }, [enabled]);
}

/**
 * Registers an active modal, drawer, watch player, or sub-tab onto the global
 * back stack for bidirectional horizontal swipe + hardware/browser back support.
 */
export function useBackHandler(
  id: string,
  enabled: boolean,
  onBack: () => void,
  priority = 10
) {
  useEffect(() => {
    ensureGlobalBackListeners();
    if (!enabled) return;

    const entry: BackEntry = { id, priority, handler: onBack };
    backStack.push(entry);

    if (historyDepth < 1) {
      try {
        window.history.pushState({ mlBack: id }, '');
        historyDepth++;
      } catch {
        // Ignore history restrictions
      }
    }

    return () => {
      const idx = backStack.indexOf(entry);
      if (idx !== -1) backStack.splice(idx, 1);
    };
  }, [id, enabled, priority, onBack]);
}

/**
 * Reusable bidirectional horizontal swipe-to-dismiss hook for inline comment panels,
 * drawers, and cards (left-to-right OR right-to-left).
 */
export function useHorizontalSwipeDismiss(onDismiss: () => void, enabled = true) {
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragXRef = useRef(0);
  const sessionRef = useRef<{
    x: number;
    y: number;
    time: number;
    axis: 'x' | 'scroll' | null;
  } | null>(null);

  const reset = () => {
    sessionRef.current = null;
    dragXRef.current = 0;
    setDragX(0);
    setIsDragging(false);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (!enabled || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="slider"]')) {
      return;
    }
    const t = e.touches[0];
    sessionRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), axis: null };
    dragXRef.current = 0;
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const s = sessionRef.current;
    if (!enabled || !s || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (s.axis === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.axis = 'x';
        setIsDragging(true);
      } else {
        s.axis = 'scroll';
        return;
      }
    }
    if (s.axis === 'x') {
      e.stopPropagation();
      dragXRef.current = dx;
      setDragX(dx);
    }
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const s = sessionRef.current;
    if (!s) return;
    const elapsed = Date.now() - s.time;
    const lx = dragXRef.current;
    const shouldClose =
      enabled &&
      s.axis === 'x' &&
      (Math.abs(lx) >= 65 || (Math.abs(lx) >= 34 && elapsed <= 260));
    if (s.axis === 'x') e.stopPropagation();
    reset();
    if (shouldClose) onDismiss();
  };

  const onTouchCancel = () => {
    reset();
  };

  return {
    dragX,
    isDragging,
    handlers: {
      'data-no-edge-back': 'true' as const,
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
    style:
      dragX !== 0
        ? {
            transform: `translateX(${dragX}px)`,
            opacity: Math.max(0.35, 1 - Math.abs(dragX) / 340),
            transition: isDragging ? 'none' : 'transform 0.2s ease, opacity 0.2s ease',
          }
        : undefined,
  };
}

