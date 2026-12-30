import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Keyboard } from 'lucide-react';
import {
  deleteBeforeCaretInTarget,
  getTargetSelectionRange,
  isEditableElement,
  moveTargetCaret,
  replaceSelectionInTarget,
  triggerEnterInTarget,
  type EditableTarget,
} from '../../services/keyboard/keyboardTextEngine';
import {
  KEYBOARD_SETTINGS_CHANGED_EVENT,
  loadGlassKeyboardSettings,
  saveGlassKeyboardSettings,
  type GlassKeyboardSettings,
} from '../../services/keyboard/keyboardSettings';
import { GlassSkinKeyboard } from './GlassSkinKeyboard';
import { GlassKeyboardStudioModal } from './GlassKeyboardStudioModal';

interface GlobalKeyboardContextValue {
  openKeyboard: (target?: EditableTarget | null) => void;
  closeKeyboard: () => void;
  openStudio: () => void;
  isKeyboardOpen: boolean;
  isStudioOpen: boolean;
  settings: GlassKeyboardSettings;
}

const GlobalKeyboardContext = createContext<GlobalKeyboardContextValue>({
  openKeyboard: () => {},
  closeKeyboard: () => {},
  openStudio: () => {},
  isKeyboardOpen: false,
  isStudioOpen: false,
  settings: loadGlassKeyboardSettings(),
});

export function useGlobalGlassKeyboard(): GlobalKeyboardContextValue {
  return useContext(GlobalKeyboardContext);
}

const EDITABLE_SELECTOR =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="color"]):not([type="hidden"]), textarea, [contenteditable]:not([contenteditable="false"])';

function suppressOsKeyboardOnElement(el: HTMLElement, suppress: boolean): void {
  if (suppress) {
    if (!el.hasAttribute('data-ml-orig-inputmode')) {
      el.setAttribute('data-ml-orig-inputmode', el.getAttribute('inputmode') ?? '__unset__');
    }
    if (el.getAttribute('inputmode') !== 'none') {
      el.setAttribute('inputmode', 'none');
    }
  } else if (el.hasAttribute('data-ml-orig-inputmode')) {
    const orig = el.getAttribute('data-ml-orig-inputmode');
    el.removeAttribute('data-ml-orig-inputmode');
    if (orig === '__unset__' || orig === null) {
      el.removeAttribute('inputmode');
    } else {
      el.setAttribute('inputmode', orig);
    }
  }
}

function applyOsKeyboardSuppressionToSubtree(root: ParentNode, suppress: boolean): void {
  try {
    if (root instanceof HTMLElement && root.matches(EDITABLE_SELECTOR)) {
      suppressOsKeyboardOnElement(root, suppress);
    }
    root.querySelectorAll<HTMLElement>(EDITABLE_SELECTOR).forEach((el) => {
      suppressOsKeyboardOnElement(el, suppress);
    });
  } catch {
    // ignore invalid selector queries on SVG/fragment nodes
  }
}

function askNativeHostHideOsKeyboard(): void {
  try {
    const bridge = window.MotherlandAndroidKeyboard as
      | (Window['MotherlandAndroidKeyboard'] & { hideSystemKeyboard?: () => void })
      | undefined;
    bridge?.hideSystemKeyboard?.();
  } catch {
    // ignore
  }
}

export const GlobalKeyboardProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [settings, setSettings] = useState<GlassKeyboardSettings>(() =>
    loadGlassKeyboardSettings()
  );
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [hasFocusedInput, setHasFocusedInput] = useState(false);
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const activeTargetRef = useRef<EditableTarget | null>(null);

  useEffect(() => {
    const onSettings = (evt: Event) => {
      const detail = (evt as CustomEvent<GlassKeyboardSettings>).detail;
      setSettings(detail || loadGlassKeyboardSettings());
    };
    window.addEventListener(KEYBOARD_SETTINGS_CHANGED_EVENT, onSettings);
    return () => window.removeEventListener(KEYBOARD_SETTINGS_CHANGED_EVENT, onSettings);
  }, []);

  // Pre-emptively set inputmode="none" on ALL inputs/textareas/contentEditables across the entire app
  // so Android/iOS OS keyboards NEVER pop up alongside the MOTHERLAND Glass-Skin Keyboard.
  useEffect(() => {
    const suppress = Boolean(settings.inAppKeyboardEnabled);
    applyOsKeyboardSuppressionToSubtree(document.body, suppress);

    if (!suppress) return;

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'childList') {
          m.addedNodes.forEach((node) => {
            if (node instanceof HTMLElement) {
              applyOsKeyboardSuppressionToSubtree(node, true);
            }
          });
        } else if (m.type === 'attributes' && m.target instanceof HTMLElement) {
          if (
            m.target.matches(EDITABLE_SELECTOR) &&
            m.target.getAttribute('inputmode') !== 'none'
          ) {
            suppressOsKeyboardOnElement(m.target, true);
          }
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inputmode', 'contenteditable'],
    });

    return () => {
      observer.disconnect();
    };
  }, [settings.inAppKeyboardEnabled]);

  // Track clipboard copy events inside the app for Clipboard Vault
  useEffect(() => {
    const onCopy = () => {
      try {
        const selected = window.getSelection()?.toString()?.trim();
        if (!selected || selected.length > 500) return;
        const cur = loadGlassKeyboardSettings();
        const nextList = [
          selected,
          ...cur.clipboardHistory.filter((x) => x !== selected),
        ].slice(0, 15);
        saveGlassKeyboardSettings({ clipboardHistory: nextList });
      } catch {
        // ignore
      }
    };
    document.addEventListener('copy', onCopy);
    return () => document.removeEventListener('copy', onCopy);
  }, []);

  // Detect pointerdown/touchstart BEFORE focus AND focusin on editable fields
  useEffect(() => {
    const shouldAutoOpenOnFocus = () => {
      if (typeof window === 'undefined') return false;
      return (
        window.matchMedia('(pointer: coarse)').matches ||
        window.innerWidth < 1024 ||
        Boolean(window.MotherlandAndroidKeyboard?.isNativeHost?.())
      );
    };

    const prepareBeforeFocus = (evt: Event) => {
      const curSettings = loadGlassKeyboardSettings();
      if (!curSettings.inAppKeyboardEnabled) return;
      const target = evt.target as Element | null;
      if (target instanceof HTMLElement && target.matches(EDITABLE_SELECTOR)) {
        suppressOsKeyboardOnElement(target, true);
        askNativeHostHideOsKeyboard();
      }
    };

    const onFocusIn = (evt: FocusEvent) => {
      const target = evt.target as Element | null;
      if (!isEditableElement(target)) return;
      activeTargetRef.current = target;
      setHasFocusedInput(true);

      const curSettings = loadGlassKeyboardSettings();
      if (curSettings.inAppKeyboardEnabled) {
        suppressOsKeyboardOnElement(target, true);
        askNativeHostHideOsKeyboard();
        if (shouldAutoOpenOnFocus()) {
          setIsKeyboardOpen(true);
          window.setTimeout(() => {
            askNativeHostHideOsKeyboard();
            try {
              target.scrollIntoView({ block: 'center', behavior: 'smooth' });
            } catch {
              // ignore
            }
          }, 120);
        }
      }
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        const active = document.activeElement;
        if (isEditableElement(active)) return;
        setHasFocusedInput(false);
      }, 140);
    };

    document.addEventListener('pointerdown', prepareBeforeFocus, true);
    document.addEventListener('touchstart', prepareBeforeFocus, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      document.removeEventListener('pointerdown', prepareBeforeFocus, true);
      document.removeEventListener('touchstart', prepareBeforeFocus, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
    };
  }, []);

  // Dismiss docked Glass Keyboard cleanly when tapping outside or swiping left/right across screen
  useEffect(() => {
    if (!isKeyboardOpen) return;

    let pointerStart: {
      x: number;
      y: number;
      time: number;
      insideSafeZone: boolean;
    } | null = null;

    let touchSwipeStart: {
      x: number;
      y: number;
      time: number;
      ignored: boolean;
      fromEdge: boolean;
    } | null = null;

    const isSafeKeyboardOrInputTarget = (target: Element | null): boolean => {
      if (!target) return false;
      if (
        target.closest?.(
          '[data-testid="motherland-glass-keyboard"], [data-testid="floating-glass-keyboard-trigger"], [data-keep-keyboard-open]'
        )
      ) {
        return true;
      }
      return Boolean(
        isEditableElement(target) ||
          target.closest?.('input, textarea, select, [contenteditable="true"], [data-editable]')
      );
    };

    const closeDockedKeyboardCleanly = (shouldBlurInput: boolean) => {
      setIsKeyboardOpen(false);
      if (shouldBlurInput) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && isEditableElement(active)) {
          active.blur();
        }
      }
    };

    const onPointerDownCapture = (e: PointerEvent) => {
      const target = e.target as Element | null;
      pointerStart = {
        x: e.clientX,
        y: e.clientY,
        time: Date.now(),
        insideSafeZone: isSafeKeyboardOrInputTarget(target),
      };
    };

    const onPointerUpCapture = (e: PointerEvent) => {
      const start = pointerStart;
      pointerStart = null;
      if (!start || start.insideSafeZone) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) < 12) {
        window.setTimeout(() => {
          closeDockedKeyboardCleanly(true);
        }, 0);
      }
    };

    const onTouchStartCapture = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      const target = e.target as Element | null;
      const inKeyboard = Boolean(target?.closest?.('[data-testid="motherland-glass-keyboard"]'));
      const ignored = Boolean(
        target?.closest?.(
          '[data-kbd-spacebar="true"], .overflow-x-auto, .overflow-x-scroll, input[type="range"]'
        )
      );
      const fromEdge = t.clientX <= 44 || t.clientX >= window.innerWidth - 44;
      touchSwipeStart = {
        x: t.clientX,
        y: t.clientY,
        time: Date.now(),
        ignored: ignored || inKeyboard, // GlassSkinKeyboard handles swipes directly on its panel
        fromEdge,
      };
    };

    const onTouchEndCapture = (e: TouchEvent) => {
      const start = touchSwipeStart;
      touchSwipeStart = null;
      if (!start || start.ignored) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const elapsed = Date.now() - start.time;
      const threshold = start.fromEdge ? 48 : 82;
      if (
        (absDx >= threshold || (absDx >= 52 && elapsed <= 240)) &&
        absDx > absDy * 1.5
      ) {
        closeDockedKeyboardCleanly(true);
      }
    };

    window.addEventListener('pointerdown', onPointerDownCapture, true);
    window.addEventListener('pointerup', onPointerUpCapture, true);
    window.addEventListener('touchstart', onTouchStartCapture, true);
    window.addEventListener('touchend', onTouchEndCapture, true);

    return () => {
      window.removeEventListener('pointerdown', onPointerDownCapture, true);
      window.removeEventListener('pointerup', onPointerUpCapture, true);
      window.removeEventListener('touchstart', onTouchStartCapture, true);
      window.removeEventListener('touchend', onTouchEndCapture, true);
    };
  }, [isKeyboardOpen]);

  const openKeyboard = useCallback((explicitTarget?: EditableTarget | null) => {
    if (explicitTarget && isEditableElement(explicitTarget)) {
      activeTargetRef.current = explicitTarget;
      suppressOsKeyboardOnElement(explicitTarget, true);
      explicitTarget.focus();
    } else if (document.activeElement && isEditableElement(document.activeElement)) {
      activeTargetRef.current = document.activeElement;
      suppressOsKeyboardOnElement(document.activeElement, true);
    }
    askNativeHostHideOsKeyboard();
    setIsKeyboardOpen(true);
  }, []);

  const closeKeyboard = useCallback(() => {
    setIsKeyboardOpen(false);
  }, []);

  const openStudio = useCallback(() => {
    setIsKeyboardOpen(false);
    setIsStudioOpen(true);
  }, []);

  const getValidTarget = (): EditableTarget | null => {
    const active = document.activeElement;
    if (isEditableElement(active)) {
      activeTargetRef.current = active;
      return active;
    }
    const stored = activeTargetRef.current;
    if (stored && document.contains(stored) && isEditableElement(stored)) {
      return stored;
    }
    return null;
  };

  return (
    <GlobalKeyboardContext.Provider
      value={{
        openKeyboard,
        closeKeyboard,
        openStudio,
        isKeyboardOpen,
        isStudioOpen,
        settings,
      }}
    >
      <div className={isKeyboardOpen ? 'pb-[310px] transition-[padding]' : ''}>
        {children}
      </div>

      {/* Subtle Floating Trigger when typing in an input & docked keyboard is minimized */}
      {settings.inAppKeyboardEnabled && hasFocusedInput && !isKeyboardOpen && (
        <button
          type="button"
          data-testid="floating-glass-keyboard-trigger"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openKeyboard()}
          title="Open MOTHERLAND Glass Keyboard"
          className="fixed bottom-20 right-3 z-[185] h-11 px-3.5 rounded-2xl ml-glass-elevated text-xs font-bold text-[var(--text-primary)] flex items-center gap-2 shadow-xl hover:scale-105 active:scale-95 transition-transform cursor-pointer"
        >
          <Keyboard className="w-4 h-4 text-[var(--accent-primary)]" />
          <span className="hidden sm:inline">Glass Keyboard</span>
        </button>
      )}

      {/* Docked Universal In-App Glass-Skin Keyboard (above all modals including Studio search) */}
      {isKeyboardOpen && (
        <GlassSkinKeyboard
          variant="docked"
          className="!z-[195]"
          getContextBeforeCaret={() => {
            const target = getValidTarget();
            if (!target) return '';
            const { value, start } = getTargetSelectionRange(target);
            return value.slice(0, start);
          }}
          onInsertText={(replaceLeft, text) => {
            const target = getValidTarget();
            if (!target) return;
            replaceSelectionInTarget(target, replaceLeft, text);
          }}
          onBackspace={() => {
            const target = getValidTarget();
            if (!target) return;
            deleteBeforeCaretInTarget(target);
          }}
          onEnter={() => {
            const target = getValidTarget();
            if (!target) return;
            triggerEnterInTarget(target);
          }}
          onMoveCaret={(delta) => {
            const target = getValidTarget();
            if (!target) return;
            moveTargetCaret(target, delta);
          }}
          onOpenStudio={openStudio}
          onClose={() => setIsKeyboardOpen(false)}
        />
      )}

      {/* Full Studio, Skins, All World Languages & Phone System Setup */}
      <GlassKeyboardStudioModal
        isOpen={isStudioOpen}
        onClose={() => setIsStudioOpen(false)}
      />
    </GlobalKeyboardContext.Provider>
  );
};
