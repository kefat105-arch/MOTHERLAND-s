import { useEffect, useState } from 'react';
import { useGlobalGlassKeyboard } from '../components/keyboard/GlobalKeyboardProvider';

export interface KeyboardViewportInset {
  inAppKeyboardHeight: number;
  visualKeyboardHeight: number;
  bottomInsetPx: number;
  isAnyKeyboardOpen: boolean;
}

/**
 * Tracks exact live height of BOTH the MOTHERLAND docked Glass-Skin Keyboard
 * (`[data-testid="motherland-glass-keyboard"]`) via ResizeObserver AND any native OS
 * virtual keyboard via `window.visualViewport`, returning the pixel bottom inset so
 * fixed modals/drawers (like CommentsDrawer) sit cleanly ABOVE the keyboard.
 */
export function useKeyboardViewportInset(enabled = true): KeyboardViewportInset {
  const { isKeyboardOpen } = useGlobalGlassKeyboard();
  const [inAppKeyboardHeight, setInAppKeyboardHeight] = useState<number>(0);
  const [visualKeyboardHeight, setVisualKeyboardHeight] = useState<number>(0);

  // 1. Track native OS virtual keyboard height via visualViewport
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setVisualKeyboardHeight(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) {
      setVisualKeyboardHeight(0);
      return;
    }

    const updateVisual = () => {
      const occluded = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      // Ignore tiny < 80px browser chrome bars so normal mobile address bar hides don't shrink drawers
      setVisualKeyboardHeight(occluded >= 80 ? occluded : 0);
    };

    updateVisual();
    vv.addEventListener('resize', updateVisual);
    vv.addEventListener('scroll', updateVisual);
    window.addEventListener('resize', updateVisual);
    return () => {
      vv.removeEventListener('resize', updateVisual);
      vv.removeEventListener('scroll', updateVisual);
      window.removeEventListener('resize', updateVisual);
    };
  }, [enabled]);

  // 2. Track exact rendered height of MOTHERLAND docked Glass-Skin Keyboard
  useEffect(() => {
    if (!enabled || !isKeyboardOpen || typeof document === 'undefined') {
      setInAppKeyboardHeight(0);
      return;
    }

    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;

    const measure = () => {
      const el = document.querySelector<HTMLElement>('[data-testid="motherland-glass-keyboard"]');
      if (el) {
        const h = Math.round(el.getBoundingClientRect().height);
        setInAppKeyboardHeight(h > 0 ? h : 295);
        return el;
      }
      // Fallback initial estimate on the very first frame before ref mounts
      setInAppKeyboardHeight((prev) => (prev > 0 ? prev : 295));
      return null;
    };

    const bind = () => {
      const el = measure();
      if (el && typeof ResizeObserver !== 'undefined') {
        resizeObserver?.disconnect();
        resizeObserver = new ResizeObserver(() => {
          const h = Math.round(el.getBoundingClientRect().height);
          if (h > 0) setInAppKeyboardHeight(h);
        });
        resizeObserver.observe(el);
      }
    };

    bind();
    mutationObserver = new MutationObserver(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="motherland-glass-keyboard"]');
      if (el) {
        bind();
      }
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [enabled, isKeyboardOpen]);

  const effectiveInApp = isKeyboardOpen ? Math.max(inAppKeyboardHeight, 260) : 0;
  const bottomInsetPx = Math.max(effectiveInApp, visualKeyboardHeight);

  return {
    inAppKeyboardHeight: effectiveInApp,
    visualKeyboardHeight,
    bottomInsetPx,
    isAnyKeyboardOpen: bottomInsetPx > 0,
  };
}
