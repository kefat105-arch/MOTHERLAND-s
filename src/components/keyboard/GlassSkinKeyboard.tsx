import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowBigUpDash,
  Clipboard,
  ChevronDown,
  Delete,
  Flame,
  Globe,
  CornerDownLeft,
  Mic,
  MicOff,
  Search,
  Settings2,
  Smile,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  getKeyboardLanguageById,
  searchWorldKeyboardLanguages,
  type KeyboardLanguage,
} from '../../services/keyboard/keyboardLanguages';
import {
  applyHangulKey,
  applyTelexKey,
  backspaceHangulChar,
  getSuggestionsForContext,
  recordLearnedWord,
  transliterateAvroBangla,
  transliterateHindiPhonetic,
  transliterateRomajiToHiragana,
} from '../../services/keyboard/keyboardTextEngine';
import {
  FIRE_EMOJI_CATALOG,
  FIRE_EMOJI_CATEGORIES,
  UNICODE_EMOJI_CATALOG,
  UNICODE_EMOJI_CATEGORIES,
  getRecentKeyboardEmojis,
  pushRecentKeyboardEmoji,
  type RecentEmojiItem,
  type UnicodeEmojiCategory,
} from '../../services/keyboard/unicodeEmojiCatalog';
import { FIRE_EMOJI_MAP, type FireEmojiCategory } from '../../data/fireEmojiCatalog';
import {
  GLASS_SKIN_THEMES,
  loadGlassKeyboardSettings,
  playGlassKeyClick,
  saveGlassKeyboardSettings,
  KEYBOARD_SETTINGS_CHANGED_EVENT,
  type GlassKeyboardSettings,
  type GlassSkinId,
} from '../../services/keyboard/keyboardSettings';
import {
  UNIFIED_COLOR_ORDER,
  loadDisplayColorPrefs,
  saveDisplayColorPrefs,
  subscribeDisplayColorPrefs,
  type DisplayColorMode,
} from '../../services/theme/unifiedColorSystem';

export interface GlassSkinKeyboardProps {
  /** Called whenever a character, committed word, or emoji token should be inserted (optional if using active DOM target callbacks). */
  onInsertText: (replaceLeftChars: number, textToInsert: string) => void;
  onBackspace: () => void;
  onEnter: () => void;
  onMoveCaret?: (delta: number) => void;
  onClose?: () => void;
  onOpenStudio?: () => void;
  /** Live context before caret from active input, used for Hangul / Telex / Pinyin / suggestions. */
  getContextBeforeCaret?: () => string;
  /** Renders docked (fixed bottom) vs embedded inside Studio sandbox. */
  variant?: 'docked' | 'embedded';
  className?: string;
}

type KeyboardSubPanel = 'keys' | 'emoji' | 'languages' | 'clipboard';
type SymbolLayer = 'letters' | 'symbols1' | 'symbols2';

const SYMBOLS_1_ROWS: [string[], string[], string[]] = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['@', '#', '৳', '$', '_', '&', '-', '+', '(', ')'],
  ['*', '"', "'", ':', ';', '!', '?', '/', '\\'],
];

const SYMBOLS_2_ROWS: [string[], string[], string[]] = [
  ['~', '`', '|', '•', '√', 'π', '÷', '×', '§', '∆'],
  ['£', '€', '¥', '₹', '^', '°', '=', '{', '}', '%'],
  ['©', '®', '™', '✓', '[', ']', '<', '>', '…'],
];

const SKIN_CYCLE: GlassSkinId[] = UNIFIED_COLOR_ORDER;

export const GlassSkinKeyboard: React.FC<GlassSkinKeyboardProps> = ({
  onInsertText,
  onBackspace,
  onEnter,
  onMoveCaret,
  onClose,
  onOpenStudio,
  getContextBeforeCaret,
  variant = 'docked',
  className = '',
}) => {
  const [settings, setSettings] = useState<GlassKeyboardSettings>(() =>
    loadGlassKeyboardSettings()
  );
  const [displayColorMode, setDisplayColorMode] = useState<DisplayColorMode>(
    () => loadDisplayColorPrefs().mode
  );
  const [isDarkDoc, setIsDarkDoc] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );
  const [subPanel, setSubPanel] = useState<KeyboardSubPanel>('keys');
  const [symbolLayer, setSymbolLayer] = useState<SymbolLayer>('letters');
  const [shiftMode, setShiftMode] = useState<'off' | 'once' | 'caps'>('off');

  // Phonetic composition buffer (Avro Bangla, Pinyin, Romaji, Hindi Phonetic)
  const [phoneticBuffer, setPhoneticBuffer] = useState('');
  const [phoneticRenderedLen, setPhoneticRenderedLen] = useState(0);
  // Bumps whenever target text or caret position changes so predictive bar always re-evaluates
  const [contextSyncTick, setContextSyncTick] = useState(0);
  const bumpContextSync = useCallback(() => {
    setContextSyncTick((t) => (t + 1) % 1000000);
  }, []);

  // Key press bubble & long-press popover
  const [activeKeyPopup, setActiveKeyPopup] = useState<{
    key: string;
    label: string;
    variants?: string[];
    showVariants: boolean;
  } | null>(null);

  // Emoji drawer state
  const [emojiTab, setEmojiTab] = useState<'fire' | 'unicode'>('fire');
  const [fireCategory, setFireCategory] = useState<'All' | FireEmojiCategory>('All');
  const [unicodeCategory, setUnicodeCategory] = useState<UnicodeEmojiCategory>('Smileys');
  const [emojiSearch, setEmojiSearch] = useState('');
  const [recentEmojis, setRecentEmojis] = useState<RecentEmojiItem[]>(() =>
    getRecentKeyboardEmojis()
  );

  // Language drawer search
  const [langSearch, setLangSearch] = useState('');
  const [internalSearchTarget, setInternalSearchTarget] = useState<'none' | 'emoji' | 'languages'>('none');

  // Voice dictation state
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const recognitionRef = useRef<any>(null);

  // Timers & gestures
  const longPressTimerRef = useRef<number | null>(null);
  const backspaceHoldTimerRef = useRef<number | null>(null);
  const backspaceRepeatRef = useRef<number | null>(null);
  const lastShiftTapRef = useRef<number>(0);
  const spaceSwipeStartXRef = useRef<number | null>(null);
  const spaceSwipeMovedRef = useRef<boolean>(false);
  const kbdSwipeRef = useRef<{ x: number; y: number; time: number; ignored: boolean } | null>(null);

  useEffect(() => {
    const onSettingsChanged = (evt: Event) => {
      const detail = (evt as CustomEvent<GlassKeyboardSettings>).detail;
      setSettings(detail || loadGlassKeyboardSettings());
    };
    window.addEventListener(KEYBOARD_SETTINGS_CHANGED_EVENT, onSettingsChanged);
    const unsubColorPrefs = subscribeDisplayColorPrefs((prefs) => {
      setDisplayColorMode(prefs.mode);
    });
    const observer = new MutationObserver(() => {
      setIsDarkDoc(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    const onDocInputOrCaret = () => bumpContextSync();
    document.addEventListener('input', onDocInputOrCaret, true);
    document.addEventListener('selectionchange', onDocInputOrCaret);
    document.addEventListener('focusin', onDocInputOrCaret, true);

    return () => {
      window.removeEventListener(KEYBOARD_SETTINGS_CHANGED_EVENT, onSettingsChanged);
      unsubColorPrefs();
      observer.disconnect();
      document.removeEventListener('input', onDocInputOrCaret, true);
      document.removeEventListener('selectionchange', onDocInputOrCaret);
      document.removeEventListener('focusin', onDocInputOrCaret, true);
    };
  }, [bumpContextSync]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      if (backspaceHoldTimerRef.current) window.clearTimeout(backspaceHoldTimerRef.current);
      if (backspaceRepeatRef.current) window.clearInterval(backspaceRepeatRef.current);
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const activeLang: KeyboardLanguage = useMemo(
    () => getKeyboardLanguageById(settings.activeLanguageId),
    [settings.activeLanguageId]
  );

  // Clear phonetic buffer whenever switching language
  useEffect(() => {
    setPhoneticBuffer('');
    setPhoneticRenderedLen(0);
    setSymbolLayer('letters');
  }, [activeLang.id]);

  const isAutoColorSync = displayColorMode === 'auto';
  const baseSkin = GLASS_SKIN_THEMES[settings.skin] || GLASS_SKIN_THEMES['crystal-frost'];
  const alphaFloat = (settings.glassOpacity / 100).toFixed(2);
  const shellBackground = isAutoColorSync
    ? `rgba(var(--ml-kbd-shell-rgb, 22, 30, 48), ${alphaFloat})`
    : (isDarkDoc ? baseSkin.shellBgDark : baseSkin.shellBgLight).replace('VAR_ALPHA', alphaFloat);
  const keyBg = isAutoColorSync
    ? 'var(--ml-kbd-key-bg)'
    : isDarkDoc
    ? baseSkin.keyBgDark
    : baseSkin.keyBgLight;
  const fnKeyBg = isAutoColorSync
    ? 'var(--ml-kbd-fn-bg)'
    : isDarkDoc
    ? baseSkin.fnKeyBgDark
    : baseSkin.fnKeyBgLight;
  const textColor = isAutoColorSync
    ? 'var(--ml-kbd-text)'
    : isDarkDoc
    ? baseSkin.textDark
    : baseSkin.textLight;
  const skin = isAutoColorSync
    ? {
        ...baseSkin,
        accentBg: 'var(--ml-kbd-accent)',
        accentText: 'var(--ml-kbd-accent-text)',
        borderTint: 'var(--ml-kbd-border)',
      }
    : baseSkin;

  const keyHeightClass =
    settings.heightSize === 'compact'
      ? 'h-[38px] sm:h-[42px]'
      : settings.heightSize === 'tall'
      ? 'h-[48px] sm:h-[52px]'
      : 'h-[43px] sm:h-[46px]';

  const triggerFeedback = useCallback(
    (kind: 'letter' | 'fn' | 'space' = 'letter') => {
      if (settings.soundEnabled) {
        playGlassKeyClick(kind);
      }
      if (settings.hapticEnabled && typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate(kind === 'space' ? 12 : 8);
        } catch {
          // ignore
        }
      }
    },
    [settings.soundEnabled, settings.hapticEnabled]
  );

  const commitPhoneticReset = useCallback(() => {
    setPhoneticBuffer('');
    setPhoneticRenderedLen(0);
  }, []);

  const handleCharacterKey = useCallback(
    (rawChar: string) => {
      triggerFeedback('letter');
      const mode = activeLang.scriptMode;

      // Real-time phonetic modes (Avro Bangla, Hindi Phonetic, Romaji Japanese, Pinyin)
      if (
        symbolLayer === 'letters' &&
        (mode === 'avro-bn' || mode === 'phonetic-hi' || mode === 'romaji-ja' || mode === 'pinyin-zh') &&
        /^[a-zA-Z.:^,]$/.test(rawChar)
      ) {
        // Pinyin keeps Latin letters in input while candidate bar shows Hanzi!
        if (mode === 'pinyin-zh' && /^[a-zA-Z]$/.test(rawChar)) {
          const nextBuf = phoneticBuffer + rawChar.toLowerCase();
          onInsertText(0, rawChar.toLowerCase());
          setPhoneticBuffer(nextBuf);
          setPhoneticRenderedLen(nextBuf.length);
          if (shiftMode === 'once') setShiftMode('off');
          bumpContextSync();
          return;
        }

        if (mode === 'avro-bn') {
          const nextBuf = phoneticBuffer + rawChar;
          const nextBangla = transliterateAvroBangla(nextBuf);
          onInsertText(phoneticRenderedLen, nextBangla);
          setPhoneticBuffer(nextBuf);
          setPhoneticRenderedLen(nextBangla.length);
          if (shiftMode === 'once') setShiftMode('off');
          bumpContextSync();
          return;
        }

        if (mode === 'phonetic-hi' && /^[a-zA-Z]$/.test(rawChar)) {
          const nextBuf = phoneticBuffer + rawChar;
          const nextHindi = transliterateHindiPhonetic(nextBuf);
          onInsertText(phoneticRenderedLen, nextHindi);
          setPhoneticBuffer(nextBuf);
          setPhoneticRenderedLen(nextHindi.length);
          if (shiftMode === 'once') setShiftMode('off');
          bumpContextSync();
          return;
        }

        if (mode === 'romaji-ja' && /^[a-zA-Z']$/.test(rawChar)) {
          const nextBuf = phoneticBuffer + rawChar.toLowerCase();
          const nextKana = transliterateRomajiToHiragana(nextBuf);
          onInsertText(phoneticRenderedLen, nextKana);
          setPhoneticBuffer(nextBuf);
          setPhoneticRenderedLen(nextKana.length);
          if (shiftMode === 'once') setShiftMode('off');
          bumpContextSync();
          return;
        }
      }

      // Korean 2-Set Hangul live composition
      if (symbolLayer === 'letters' && mode === 'hangul-ko') {
        const before = getContextBeforeCaret?.() || '';
        const tail = before ? Array.from(before).pop() || '' : '';
        const composed = applyHangulKey(tail, rawChar);
        onInsertText(composed.replaceLen, composed.text);
        if (shiftMode === 'once') setShiftMode('off');
        bumpContextSync();
        return;
      }

      // Vietnamese Telex live accent & tone combiner
      if (symbolLayer === 'letters' && mode === 'telex-vi' && /^[a-zA-Z]$/.test(rawChar)) {
        const before = getContextBeforeCaret?.() || '';
        const tail = before ? Array.from(before).pop() || '' : '';
        const telex = applyTelexKey(tail, rawChar);
        onInsertText(telex.replaceLen, telex.text);
        if (shiftMode === 'once') setShiftMode('off');
        bumpContextSync();
        return;
      }

      commitPhoneticReset();
      onInsertText(0, rawChar);
      if (shiftMode === 'once') {
        setShiftMode('off');
      }
      bumpContextSync();
    },
    [
      triggerFeedback,
      activeLang.scriptMode,
      symbolLayer,
      phoneticBuffer,
      phoneticRenderedLen,
      onInsertText,
      shiftMode,
      getContextBeforeCaret,
      commitPhoneticReset,
      bumpContextSync,
    ]
  );

  const handleBackspacePress = useCallback(() => {
    triggerFeedback('fn');
    const mode = activeLang.scriptMode;

    if (
      phoneticBuffer.length > 0 &&
      (mode === 'avro-bn' || mode === 'phonetic-hi' || mode === 'romaji-ja' || mode === 'pinyin-zh')
    ) {
      const nextBuf = phoneticBuffer.slice(0, -1);
      if (!nextBuf) {
        for (let k = 0; k < phoneticRenderedLen; k++) {
          onBackspace();
        }
        setPhoneticBuffer('');
        setPhoneticRenderedLen(0);
        bumpContextSync();
        return;
      }
      if (mode === 'pinyin-zh') {
        onBackspace();
        setPhoneticBuffer(nextBuf);
        setPhoneticRenderedLen(nextBuf.length);
        bumpContextSync();
        return;
      }
      const nextOut =
        mode === 'avro-bn'
          ? transliterateAvroBangla(nextBuf)
          : mode === 'phonetic-hi'
          ? transliterateHindiPhonetic(nextBuf)
          : transliterateRomajiToHiragana(nextBuf);
      onInsertText(phoneticRenderedLen, nextOut);
      setPhoneticBuffer(nextBuf);
      setPhoneticRenderedLen(nextOut.length);
      bumpContextSync();
      return;
    }

    if (mode === 'hangul-ko') {
      const before = getContextBeforeCaret?.() || '';
      const tail = before ? Array.from(before).pop() || '' : '';
      const reduced = backspaceHangulChar(tail);
      if (reduced) {
        onInsertText(1, reduced);
        bumpContextSync();
        return;
      }
    }

    onBackspace();
    bumpContextSync();
  }, [
    triggerFeedback,
    activeLang.scriptMode,
    phoneticBuffer,
    phoneticRenderedLen,
    onBackspace,
    onInsertText,
    getContextBeforeCaret,
    bumpContextSync,
  ]);

  const handleSpacePress = useCallback(() => {
    triggerFeedback('space');
    if (activeLang.scriptMode === 'pinyin-zh' && phoneticBuffer) {
      const candidates = getSuggestionsForContext(activeLang, phoneticBuffer, '');
      if (candidates.length > 0) {
        onInsertText(phoneticRenderedLen, candidates[0]);
        recordLearnedWord(activeLang.id, candidates[0]);
        commitPhoneticReset();
        bumpContextSync();
        return;
      }
    }
    const before = getContextBeforeCaret?.() || '';
    const lastWord = before.split(/\s+/).pop() || '';
    if (lastWord) recordLearnedWord(activeLang.id, lastWord);
    commitPhoneticReset();
    onInsertText(0, ' ');
    if (settings.autoCaps && before.trimEnd().endsWith('.')) {
      setShiftMode('once');
    }
    bumpContextSync();
  }, [
    triggerFeedback,
    activeLang,
    phoneticBuffer,
    phoneticRenderedLen,
    onInsertText,
    commitPhoneticReset,
    getContextBeforeCaret,
    settings.autoCaps,
    bumpContextSync,
  ]);

  const handleEnterPress = useCallback(() => {
    triggerFeedback('fn');
    commitPhoneticReset();
    onEnter();
    bumpContextSync();
  }, [triggerFeedback, commitPhoneticReset, onEnter, bumpContextSync]);

  const handleSuggestionTap = useCallback(
    (word: string) => {
      triggerFeedback('letter');
      if (phoneticRenderedLen > 0) {
        onInsertText(phoneticRenderedLen, word + (activeLang.scriptMode === 'pinyin-zh' ? '' : ' '));
        recordLearnedWord(activeLang.id, word);
        commitPhoneticReset();
        bumpContextSync();
        return;
      }
      const before = getContextBeforeCaret?.() || '';
      const match = before.match(/([^\s]+)$/);
      const replaceLen = match ? match[1].length : 0;
      onInsertText(replaceLen, word + ' ');
      recordLearnedWord(activeLang.id, word);
      bumpContextSync();
    },
    [
      triggerFeedback,
      phoneticRenderedLen,
      onInsertText,
      activeLang.id,
      activeLang.scriptMode,
      commitPhoneticReset,
      getContextBeforeCaret,
      bumpContextSync,
    ]
  );

  const cycleLanguage = useCallback(() => {
    triggerFeedback('fn');
    const list = settings.enabledLanguageIds;
    if (list.length <= 1) {
      setSubPanel('languages');
      return;
    }
    const idx = list.indexOf(activeLang.id);
    const nextId = list[(idx + 1) % list.length];
    const updated = saveGlassKeyboardSettings({ activeLanguageId: nextId });
    setSettings(updated);
  }, [triggerFeedback, settings.enabledLanguageIds, activeLang.id]);

  const selectLanguage = useCallback(
    (langId: string) => {
      triggerFeedback('fn');
      const updated = saveGlassKeyboardSettings({ activeLanguageId: langId });
      setSettings(updated);
      setSubPanel('keys');
    },
    [triggerFeedback]
  );

  const cycleSkin = useCallback(() => {
    triggerFeedback('fn');
    const idx = SKIN_CYCLE.indexOf(settings.skin);
    const nextSkin = SKIN_CYCLE[(idx + 1) % SKIN_CYCLE.length];
    const updated = saveGlassKeyboardSettings({ skin: nextSkin });
    setSettings(updated);
    saveDisplayColorPrefs({ mode: 'manual', manualThemeId: nextSkin }, { syncKeyboardSkin: false });
  }, [triggerFeedback, settings.skin]);

  const handleShiftPress = () => {
    triggerFeedback('fn');
    const now = Date.now();
    if (now - lastShiftTapRef.current < 320) {
      setShiftMode((prev) => (prev === 'caps' ? 'off' : 'caps'));
      lastShiftTapRef.current = 0;
      return;
    }
    lastShiftTapRef.current = now;
    setShiftMode((prev) => (prev === 'off' ? 'once' : 'off'));
  };

  const toggleVoiceDictation = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;
    if (isListeningVoice) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListeningVoice(false);
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = activeLang.code || 'bn-BD';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript;
        if (transcript) {
          onInsertText(0, transcript + ' ');
          bumpContextSync();
        }
      };
      rec.onerror = () => setIsListeningVoice(false);
      rec.onend = () => setIsListeningVoice(false);
      recognitionRef.current = rec;
      setIsListeningVoice(true);
      rec.start();
    } catch {
      setIsListeningVoice(false);
    }
  };

  const handleInsertEmoji = (kind: 'fire' | 'unicode', insertValue: string, idOrChar: string) => {
    triggerFeedback('letter');
    commitPhoneticReset();
    onInsertText(0, insertValue);
    setRecentEmojis(pushRecentKeyboardEmoji({ kind, value: idOrChar }));
    bumpContextSync();
  };

  // Current context suggestions (re-evaluates synchronously whenever contextSyncTick updates)
  const precedingText = getContextBeforeCaret?.() || '';
  const trailingWordMatch = precedingText.match(/([^\s]+)$/);
  const trailingWord = trailingWordMatch ? trailingWordMatch[1] : '';
  const wordsBeforeCaret = precedingText.trimEnd().split(/\s+/).filter(Boolean);
  const previousCommittedWord = trailingWord
    ? wordsBeforeCaret.length >= 2
      ? wordsBeforeCaret[wordsBeforeCaret.length - 2]
      : ''
    : wordsBeforeCaret[wordsBeforeCaret.length - 1] || '';

  const suggestions = useMemo(() => {
    void contextSyncTick;
    return getSuggestionsForContext(
      activeLang,
      phoneticBuffer,
      trailingWord,
      previousCommittedWord
    );
  }, [activeLang, phoneticBuffer, trailingWord, previousCommittedWord, contextSyncTick]);

  // Active key rows
  const currentRows = useMemo(() => {
    if (symbolLayer === 'symbols1') return SYMBOLS_1_ROWS;
    if (symbolLayer === 'symbols2') return SYMBOLS_2_ROWS;
    if (shiftMode !== 'off' && activeLang.shiftRows) return activeLang.shiftRows;
    return activeLang.rows;
  }, [symbolLayer, shiftMode, activeLang]);

  const filteredFireEmojis = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    return FIRE_EMOJI_CATALOG.filter((item) => {
      if (fireCategory !== 'All' && item.category !== fireCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [fireCategory, emojiSearch]);

  const filteredUnicodeEmojis = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    return UNICODE_EMOJI_CATALOG.filter((item) => {
      if (!q && item.category !== unicodeCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [unicodeCategory, emojiSearch]);

  const filteredLanguages = useMemo(
    () => searchWorldKeyboardLanguages(langSearch),
    [langSearch]
  );

  // Key press handlers with long-press accent popover
  const handleKeyDown = (keyChar: string, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const variants = activeLang.longPress?.[keyChar] || activeLang.longPress?.[keyChar.toLowerCase()];
    setActiveKeyPopup({
      key: keyChar,
      label: keyChar,
      variants,
      showVariants: false,
    });
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    if (variants && variants.length > 0) {
      longPressTimerRef.current = window.setTimeout(() => {
        setActiveKeyPopup((prev) =>
          prev && prev.key === keyChar ? { ...prev, showVariants: true } : prev
        );
      }, 360);
    }
  };

  const handleKeyUp = (keyChar: string) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (activeKeyPopup?.key === keyChar && activeKeyPopup.showVariants) {
      // Keep variant chooser open until user taps a variant or outside
      return;
    }
    setActiveKeyPopup(null);
    handleCharacterKey(keyChar);
  };

  const startBackspaceHold = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    handleBackspacePress();
    if (backspaceHoldTimerRef.current) window.clearTimeout(backspaceHoldTimerRef.current);
    if (backspaceRepeatRef.current) window.clearInterval(backspaceRepeatRef.current);
    backspaceHoldTimerRef.current = window.setTimeout(() => {
      backspaceRepeatRef.current = window.setInterval(() => {
        handleBackspacePress();
      }, 65);
    }, 360);
  };

  const stopBackspaceHold = () => {
    if (backspaceHoldTimerRef.current) {
      window.clearTimeout(backspaceHoldTimerRef.current);
      backspaceHoldTimerRef.current = null;
    }
    if (backspaceRepeatRef.current) {
      window.clearInterval(backspaceRepeatRef.current);
      backspaceRepeatRef.current = null;
    }
  };

  const oneHandedMarginClass =
    settings.oneHandedMode === 'left'
      ? 'mr-auto max-w-[88%]'
      : settings.oneHandedMode === 'right'
      ? 'ml-auto max-w-[88%]'
      : 'mx-auto w-full';

  return (
    <div
      data-testid="motherland-glass-keyboard"
      onMouseDown={(e) => e.preventDefault()}
      onTouchStart={(e) => {
        if (variant !== 'docked' || !onClose) return;
        const target = e.target as Element | null;
        const ignored = Boolean(
          target?.closest?.('[data-kbd-spacebar="true"], .overflow-x-auto, .overflow-x-scroll')
        );
        const t = e.touches[0];
        if (!t) return;
        kbdSwipeRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), ignored };
      }}
      onTouchEnd={(e) => {
        const start = kbdSwipeRef.current;
        kbdSwipeRef.current = null;
        if (!start || start.ignored || variant !== 'docked' || !onClose) return;
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        const elapsed = Date.now() - start.time;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);
        if (
          (absDx >= 66 || (absDx >= 42 && elapsed <= 260)) &&
          absDx > absDy * 1.4
        ) {
          e.stopPropagation();
          if (longPressTimerRef.current) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          setActiveKeyPopup(null);
          stopBackspaceHold();
          onClose();
        }
      }}
      onTouchCancel={() => {
        kbdSwipeRef.current = null;
      }}
      style={{
        backgroundColor: shellBackground,
        backdropFilter: `blur(${settings.blurAmount}px) saturate(165%)`,
        WebkitBackdropFilter: `blur(${settings.blurAmount}px) saturate(165%)`,
        borderColor: skin.borderTint,
        color: textColor,
        transition: 'background-color 1.2s linear, border-color 1.2s linear, color 1.0s linear',
      }}
      className={`${
        variant === 'docked'
          ? 'fixed bottom-0 left-0 right-0 z-[180] border-t rounded-t-3xl shadow-[0_-18px_50px_rgba(0,0,0,0.34)]'
          : 'w-full border rounded-3xl shadow-2xl'
      } select-none overflow-hidden ${className}`}
    >
      {/* Top specular glass highlight edge */}
      <div
        className="h-[1px] w-full opacity-70 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, transparent 4%, rgba(255,255,255,0.65) 50%, transparent 96%)',
        }}
      />

      <div className={`${oneHandedMarginClass} max-w-2xl px-1.5 sm:px-2.5 pt-1 pb-2 space-y-1.5`}>
        {/* DEDICATED PREDICTIVE WORD SUGGESTION STRIP (Always full-width & unobscured) */}
        {subPanel === 'keys' && (
          <div
            data-testid="keyboard-suggestion-bar"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar py-1 border-b"
            style={{ borderColor: skin.borderTint }}
          >
            {phoneticBuffer && (
              <span
                className="px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold shrink-0 border"
                style={{
                  borderColor: skin.accentBg,
                  backgroundColor: fnKeyBg,
                  color: textColor,
                }}
              >
                {phoneticBuffer}
              </span>
            )}
            {suggestions.slice(0, 5).map((word, idx) => (
              <button
                key={`${word}_${idx}`}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => handleSuggestionTap(word)}
                className={`h-8 px-3 rounded-lg text-xs sm:text-[13px] whitespace-nowrap transition-transform active:scale-95 shrink-0 flex-1 min-w-fit text-center ${
                  idx === 0 && (phoneticBuffer || trailingWord)
                    ? 'font-bold border'
                    : 'font-semibold'
                }`}
                style={{
                  backgroundColor:
                    idx === 0 && (phoneticBuffer || trailingWord) ? keyBg : fnKeyBg,
                  borderColor:
                    idx === 0 && (phoneticBuffer || trailingWord)
                      ? skin.accentBg
                      : 'transparent',
                  color: textColor,
                }}
              >
                {word}
              </button>
            ))}
          </div>
        )}

        {/* TOP TOOLBAR STRIP */}
        <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar pb-0.5">
          <div className="flex items-center gap-1 shrink-0">
            {/* Fire Emoji Button */}
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                triggerFeedback('fn');
                setEmojiTab('fire');
                setSubPanel((p) => (p === 'emoji' && emojiTab === 'fire' ? 'keys' : 'emoji'));
              }}
              title="MOTHERLAND Fire Emojis (229)"
              aria-label="Fire Emojis"
              className={`h-8 px-2.5 rounded-xl flex items-center gap-1 shrink-0 text-xs font-bold transition-transform active:scale-95 ${
                subPanel === 'emoji' && emojiTab === 'fire' ? 'ring-1 ring-amber-400/70' : ''
              }`}
              style={{
                backgroundColor:
                  subPanel === 'emoji' && emojiTab === 'fire' ? skin.accentBg : fnKeyBg,
                color:
                  subPanel === 'emoji' && emojiTab === 'fire' ? skin.accentText : textColor,
              }}
            >
              <Flame className="w-4 h-4 text-amber-400" />
            </button>

            {/* Unicode Emoji Button */}
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                triggerFeedback('fn');
                setEmojiTab('unicode');
                setSubPanel((p) => (p === 'emoji' && emojiTab === 'unicode' ? 'keys' : 'emoji'));
              }}
              title="World Unicode Emojis"
              aria-label="Unicode Emojis"
              className="h-8 px-2.5 rounded-xl flex items-center shrink-0 text-xs font-bold transition-transform active:scale-95"
              style={{
                backgroundColor:
                  subPanel === 'emoji' && emojiTab === 'unicode' ? skin.accentBg : fnKeyBg,
                color:
                  subPanel === 'emoji' && emojiTab === 'unicode' ? skin.accentText : textColor,
              }}
            >
              <Smile className="w-4 h-4" />
            </button>

            {/* World Language Switcher Button */}
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                triggerFeedback('fn');
                setSubPanel((p) => (p === 'languages' ? 'keys' : 'languages'));
              }}
              title="Switch World Language"
              aria-label="Languages"
              className="h-8 px-2.5 rounded-xl flex items-center gap-1 shrink-0 text-[11px] font-bold transition-transform active:scale-95"
              style={{
                backgroundColor: subPanel === 'languages' ? skin.accentBg : fnKeyBg,
                color: subPanel === 'languages' ? skin.accentText : textColor,
              }}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{activeLang.flag}</span>
              <span className="hidden sm:inline opacity-80">{activeLang.code.toUpperCase()}</span>
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">

          {/* Clipboard */}
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              triggerFeedback('fn');
              setSubPanel((p) => (p === 'clipboard' ? 'keys' : 'clipboard'));
            }}
            title="Clipboard History"
            aria-label="Clipboard"
            className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95"
            style={{
              backgroundColor: subPanel === 'clipboard' ? skin.accentBg : fnKeyBg,
              color: subPanel === 'clipboard' ? skin.accentText : textColor,
            }}
          >
            <Clipboard className="w-4 h-4" />
          </button>

          {/* Voice Mic (when supported) */}
          {typeof window !== 'undefined' &&
            Boolean(
              (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
            ) && (
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={toggleVoiceDictation}
                title="Voice Typing"
                aria-label="Voice Typing"
                className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95"
                style={{
                  backgroundColor: isListeningVoice ? '#DC2626' : fnKeyBg,
                  color: isListeningVoice ? '#FFFFFF' : textColor,
                }}
              >
                {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}

          {/* Quick Glass Skin Switch */}
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={cycleSkin}
            title={`Glass Skin: ${skin.name}`}
            aria-label="Cycle Glass Skin"
            className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95"
            style={{ backgroundColor: fnKeyBg }}
          >
            <Sparkles className="w-4 h-4" />
          </button>

          {/* Open Studio Settings */}
          {onOpenStudio && (
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={onOpenStudio}
              title="Keyboard Settings & World Languages"
              aria-label="Keyboard Settings"
              className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95"
              style={{ backgroundColor: fnKeyBg }}
            >
              <Settings2 className="w-4 h-4" />
            </button>
          )}

          {/* Collapse Keyboard */}
          {onClose && (
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={onClose}
              title="Hide Keyboard"
              aria-label="Hide Keyboard"
              className="h-8 w-8 rounded-xl flex items-center justify-center shrink-0 transition-transform active:scale-95"
              style={{ backgroundColor: fnKeyBg }}
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          )}
          </div>
        </div>

        {/* ========================================================= */}
        {/* PANEL A: MAIN TACTILE KEYBOARD KEYS                       */}
        {/* ========================================================= */}
        {subPanel === 'keys' && (
          <div className="space-y-1.5 relative">
            {/* Long-press accent/conjunct popup bar */}
            {activeKeyPopup?.showVariants && activeKeyPopup.variants && (
              <div
                className="absolute -top-12 left-1/2 -translate-x-1/2 z-40 px-2 py-1.5 rounded-2xl border shadow-2xl flex items-center gap-1"
                style={{
                  backgroundColor: shellBackground,
                  backdropFilter: 'blur(20px)',
                  borderColor: skin.borderTint,
                }}
              >
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    handleCharacterKey(activeKeyPopup.key);
                    setActiveKeyPopup(null);
                  }}
                  className="min-w-[34px] h-9 px-2 rounded-xl text-sm font-bold flex items-center justify-center"
                  style={{ backgroundColor: keyBg }}
                >
                  {activeKeyPopup.key}
                </button>
                {activeKeyPopup.variants.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => {
                      handleCharacterKey(v);
                      setActiveKeyPopup(null);
                    }}
                    className="min-w-[34px] h-9 px-2 rounded-xl text-sm font-bold flex items-center justify-center hover:opacity-90"
                    style={{ backgroundColor: skin.accentBg, color: skin.accentText }}
                  >
                    {v}
                  </button>
                ))}
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setActiveKeyPopup(null)}
                  className="w-7 h-9 rounded-lg flex items-center justify-center opacity-70"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Optional Top Number Row */}
            {settings.showNumberRow && symbolLayer === 'letters' && (
              <div className="flex gap-1">
                {activeLang.digits.map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => handleCharacterKey(digit)}
                    className="flex-1 h-8 sm:h-9 rounded-lg border text-xs sm:text-sm font-semibold flex items-center justify-center transition-transform active:scale-95"
                    style={{
                      backgroundColor: keyBg,
                      borderColor: skin.borderTint,
                    }}
                  >
                    {digit}
                  </button>
                ))}
              </div>
            )}

            {/* Row 1 */}
            <div className="flex gap-1">
              {currentRows[0].map((ch) => {
                const hasVariants = Boolean(
                  symbolLayer === 'letters' &&
                    (activeLang.longPress?.[ch] || activeLang.longPress?.[ch.toLowerCase()])
                );
                const isPressed = activeKeyPopup?.key === ch;
                return (
                  <button
                    key={ch}
                    type="button"
                    onPointerDown={(e) => handleKeyDown(ch, e)}
                    onPointerUp={() => handleKeyUp(ch)}
                    onPointerLeave={() => {
                      if (!activeKeyPopup?.showVariants) setActiveKeyPopup(null);
                    }}
                    className={`relative flex-1 min-w-0 ${keyHeightClass} rounded-xl border text-base sm:text-lg font-semibold flex items-center justify-center transition-transform ${
                      isPressed ? 'scale-95' : ''
                    }`}
                    style={{
                      backgroundColor: keyBg,
                      borderColor: skin.borderTint,
                      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 5px rgba(0,0,0,0.14)',
                    }}
                  >
                    {isPressed && !activeKeyPopup?.showVariants && (
                      <span
                        className="absolute -top-11 left-1/2 -translate-x-1/2 w-10 h-10 rounded-xl border flex items-center justify-center text-xl font-bold shadow-lg pointer-events-none z-30"
                        style={{
                          backgroundColor: skin.accentBg,
                          color: skin.accentText,
                          borderColor: skin.borderTint,
                        }}
                      >
                        {ch}
                      </span>
                    )}
                    <span className="truncate px-0.5">{ch}</span>
                    {hasVariants && (
                      <span className="absolute top-0.5 right-1 text-[8px] opacity-45 leading-none">
                        •
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Row 2 */}
            <div className="flex gap-1 px-2 sm:px-3">
              {currentRows[1].map((ch) => {
                const hasVariants = Boolean(
                  symbolLayer === 'letters' &&
                    (activeLang.longPress?.[ch] || activeLang.longPress?.[keyLower(ch)])
                );
                const isPressed = activeKeyPopup?.key === ch;
                return (
                  <button
                    key={ch}
                    type="button"
                    onPointerDown={(e) => handleKeyDown(ch, e)}
                    onPointerUp={() => handleKeyUp(ch)}
                    onPointerLeave={() => {
                      if (!activeKeyPopup?.showVariants) setActiveKeyPopup(null);
                    }}
                    className={`relative flex-1 min-w-0 ${keyHeightClass} rounded-xl border text-base sm:text-lg font-semibold flex items-center justify-center transition-transform ${
                      isPressed ? 'scale-95' : ''
                    }`}
                    style={{
                      backgroundColor: keyBg,
                      borderColor: skin.borderTint,
                      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 5px rgba(0,0,0,0.14)',
                    }}
                  >
                    {isPressed && !activeKeyPopup?.showVariants && (
                      <span
                        className="absolute -top-11 left-1/2 -translate-x-1/2 w-10 h-10 rounded-xl border flex items-center justify-center text-xl font-bold shadow-lg pointer-events-none z-30"
                        style={{
                          backgroundColor: skin.accentBg,
                          color: skin.accentText,
                          borderColor: skin.borderTint,
                        }}
                      >
                        {ch}
                      </span>
                    )}
                    <span className="truncate px-0.5">{ch}</span>
                    {hasVariants && (
                      <span className="absolute top-0.5 right-1 text-[8px] opacity-45 leading-none">
                        •
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Row 3 (Shift / Symbol-2 + Letters + Backspace) */}
            <div className="flex gap-1">
              {symbolLayer === 'letters' ? (
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={handleShiftPress}
                  aria-label="Shift"
                  className={`w-11 sm:w-13 ${keyHeightClass} rounded-xl border flex items-center justify-center transition-transform active:scale-95 shrink-0`}
                  style={{
                    backgroundColor: shiftMode !== 'off' ? skin.accentBg : fnKeyBg,
                    color: shiftMode !== 'off' ? skin.accentText : textColor,
                    borderColor: skin.borderTint,
                  }}
                >
                  {shiftMode === 'caps' ? (
                    <ArrowBigUpDash className="w-5 h-5" />
                  ) : (
                    <ArrowUp className="w-5 h-5" />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    triggerFeedback('fn');
                    setSymbolLayer((l) => (l === 'symbols1' ? 'symbols2' : 'symbols1'));
                  }}
                  className={`w-12 sm:w-14 ${keyHeightClass} rounded-xl border text-xs font-bold flex items-center justify-center shrink-0`}
                  style={{ backgroundColor: fnKeyBg, borderColor: skin.borderTint }}
                >
                  {symbolLayer === 'symbols1' ? '=\\<' : '123'}
                </button>
              )}

              {currentRows[2].map((ch) => {
                const isPressed = activeKeyPopup?.key === ch;
                return (
                  <button
                    key={ch}
                    type="button"
                    onPointerDown={(e) => handleKeyDown(ch, e)}
                    onPointerUp={() => handleKeyUp(ch)}
                    onPointerLeave={() => {
                      if (!activeKeyPopup?.showVariants) setActiveKeyPopup(null);
                    }}
                    className={`relative flex-1 min-w-0 ${keyHeightClass} rounded-xl border text-base sm:text-lg font-semibold flex items-center justify-center transition-transform ${
                      isPressed ? 'scale-95' : ''
                    }`}
                    style={{
                      backgroundColor: keyBg,
                      borderColor: skin.borderTint,
                      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 5px rgba(0,0,0,0.14)',
                    }}
                  >
                    {isPressed && !activeKeyPopup?.showVariants && (
                      <span
                        className="absolute -top-11 left-1/2 -translate-x-1/2 w-10 h-10 rounded-xl border flex items-center justify-center text-xl font-bold shadow-lg pointer-events-none z-30"
                        style={{
                          backgroundColor: skin.accentBg,
                          color: skin.accentText,
                          borderColor: skin.borderTint,
                        }}
                      >
                        {ch}
                      </span>
                    )}
                    <span className="truncate px-0.5">{ch}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onPointerDown={startBackspaceHold}
                onPointerUp={stopBackspaceHold}
                onPointerLeave={stopBackspaceHold}
                onPointerCancel={stopBackspaceHold}
                aria-label="Backspace"
                className={`w-11 sm:w-13 ${keyHeightClass} rounded-xl border flex items-center justify-center transition-transform active:scale-95 shrink-0`}
                style={{ backgroundColor: fnKeyBg, borderColor: skin.borderTint }}
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>

            {/* Row 4 (Bottom Bar: ?123 · Globe · Comma · Space · Period · Enter) */}
            <div className="flex gap-1">
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  triggerFeedback('fn');
                  setSymbolLayer((l) => (l === 'letters' ? 'symbols1' : 'letters'));
                }}
                className={`w-12 sm:w-14 ${keyHeightClass} rounded-xl border text-xs font-bold flex items-center justify-center shrink-0`}
                style={{ backgroundColor: fnKeyBg, borderColor: skin.borderTint }}
              >
                {symbolLayer === 'letters' ? '?123' : 'ABC'}
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={cycleLanguage}
                title="Cycle Language"
                aria-label="Switch Language"
                className={`w-10 sm:w-11 ${keyHeightClass} rounded-xl border flex items-center justify-center shrink-0`}
                style={{ backgroundColor: fnKeyBg, borderColor: skin.borderTint }}
              >
                <Globe className="w-4 h-4" />
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => handleCharacterKey(activeLang.rtl ? '،' : ',')}
                className={`w-9 sm:w-10 ${keyHeightClass} rounded-xl border text-base font-bold flex items-center justify-center shrink-0`}
                style={{ backgroundColor: fnKeyBg, borderColor: skin.borderTint }}
              >
                {activeLang.rtl ? '،' : ','}
              </button>

              {/* Spacebar with horizontal swipe cursor control */}
              <button
                type="button"
                data-kbd-spacebar="true"
                onPointerDown={(e) => {
                  e.preventDefault();
                  spaceSwipeStartXRef.current = e.clientX;
                  spaceSwipeMovedRef.current = false;
                }}
                onPointerMove={(e) => {
                  if (spaceSwipeStartXRef.current === null || !onMoveCaret) return;
                  const diff = e.clientX - spaceSwipeStartXRef.current;
                  if (Math.abs(diff) >= 16) {
                    spaceSwipeMovedRef.current = true;
                    onMoveCaret(diff > 0 ? 1 : -1);
                    bumpContextSync();
                    spaceSwipeStartXRef.current = e.clientX;
                  }
                }}
                onPointerUp={() => {
                  const dragged = spaceSwipeMovedRef.current;
                  spaceSwipeStartXRef.current = null;
                  spaceSwipeMovedRef.current = false;
                  if (!dragged) {
                    handleSpacePress();
                  }
                }}
                onPointerCancel={() => {
                  spaceSwipeStartXRef.current = null;
                  spaceSwipeMovedRef.current = false;
                }}
                className={`flex-1 ${keyHeightClass} rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98]`}
                style={{
                  backgroundColor: keyBg,
                  borderColor: skin.borderTint,
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 2px 5px rgba(0,0,0,0.14)',
                }}
              >
                <span className="truncate opacity-85">
                  {activeLang.flag} {activeLang.spaceLabel}
                </span>
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() =>
                  handleCharacterKey(activeLang.id === 'bn-provat' ? '।' : '.')
                }
                className={`w-9 sm:w-10 ${keyHeightClass} rounded-xl border text-base font-bold flex items-center justify-center shrink-0`}
                style={{ backgroundColor: fnKeyBg, borderColor: skin.borderTint }}
              >
                {activeLang.id === 'bn-provat' ? '।' : '.'}
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={handleEnterPress}
                aria-label="Enter"
                className={`w-13 sm:w-16 ${keyHeightClass} rounded-xl border flex items-center justify-center transition-transform active:scale-95 shrink-0`}
                style={{
                  backgroundColor: skin.accentBg,
                  color: skin.accentText,
                  borderColor: skin.borderTint,
                }}
              >
                <CornerDownLeft className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* PANEL B: FULL APP FIRE EMOJIS (229) + UNICODE EMOJIS      */}
        {/* ========================================================= */}
        {subPanel === 'emoji' && (
          <div className="space-y-2">
            {/* Switcher + Search */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setEmojiTab('fire')}
                className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0"
                style={{
                  backgroundColor: emojiTab === 'fire' ? skin.accentBg : fnKeyBg,
                  color: emojiTab === 'fire' ? skin.accentText : textColor,
                }}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Fire ({FIRE_EMOJI_CATALOG.length})</span>
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setEmojiTab('unicode')}
                className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0"
                style={{
                  backgroundColor: emojiTab === 'unicode' ? skin.accentBg : fnKeyBg,
                  color: emojiTab === 'unicode' ? skin.accentText : textColor,
                }}
              >
                <Smile className="w-3.5 h-3.5" />
                <span>Unicode</span>
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() =>
                  setInternalSearchTarget((t) => (t === 'emoji' ? 'none' : 'emoji'))
                }
                className="flex-1 min-w-0 h-8 px-2.5 rounded-xl border text-xs flex items-center gap-1.5 text-left"
                style={{
                  borderColor: internalSearchTarget === 'emoji' ? skin.accentBg : skin.borderTint,
                  backgroundColor: keyBg,
                }}
              >
                <Search className="w-3.5 h-3.5 opacity-65 shrink-0" />
                <span className="truncate opacity-85">
                  {emojiSearch || 'Search emoji...'}
                </span>
              </button>

              {emojiSearch && (
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setEmojiSearch('')}
                  aria-label="Clear Emoji Search"
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: fnKeyBg }}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (internalSearchTarget === 'emoji') {
                    setEmojiSearch((s) => s.slice(0, -1));
                  } else {
                    handleBackspacePress();
                  }
                }}
                aria-label="Backspace"
                className="w-9 h-8 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: fnKeyBg }}
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>

            {/* Inline Glass QWERTY Strip for Emoji Search (never opens OS keyboard) */}
            {internalSearchTarget === 'emoji' && (
              <div className="space-y-1 py-1">
                {[
                  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
                  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
                  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
                ].map((r, rIdx) => (
                  <div key={rIdx} className="flex gap-1 justify-center">
                    {r.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => {
                          triggerFeedback('letter');
                          setEmojiSearch((s) => s + k);
                        }}
                        className="flex-1 h-8 rounded-lg border text-xs font-bold flex items-center justify-center active:scale-95"
                        style={{ backgroundColor: keyBg, borderColor: skin.borderTint }}
                      >
                        {k}
                      </button>
                    ))}
                    {rIdx === 2 && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => setInternalSearchTarget('none')}
                        className="px-2.5 h-8 rounded-lg text-[11px] font-bold"
                        style={{ backgroundColor: skin.accentBg, color: skin.accentText }}
                      >
                        Done
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Category Bar */}
            {emojiTab === 'fire' ? (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {(['All', ...FIRE_EMOJI_CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setFireCategory(cat)}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0"
                    style={{
                      backgroundColor: fireCategory === cat ? skin.accentBg : fnKeyBg,
                      color: fireCategory === cat ? skin.accentText : textColor,
                    }}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {UNICODE_EMOJI_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setEmojiSearch('');
                      setUnicodeCategory(cat.id);
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1"
                    style={{
                      backgroundColor: unicodeCategory === cat.id ? skin.accentBg : fnKeyBg,
                      color: unicodeCategory === cat.id ? skin.accentText : textColor,
                    }}
                  >
                    <span>{cat.icon}</span>
                    <span className="text-[10px]">{cat.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Recent Strip (if any) */}
            {!emojiSearch && recentEmojis.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
                <span className="text-[10px] opacity-65 font-semibold px-1 shrink-0">Recent</span>
                {recentEmojis.slice(0, 12).map((rec) => {
                  if (rec.kind === 'fire') {
                    const fireItem = FIRE_EMOJI_MAP[rec.value];
                    if (!fireItem) return null;
                    return (
                      <button
                        key={`rec_${rec.value}`}
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => handleInsertEmoji('fire', fireItem.token, fireItem.id)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 hover:scale-110 transition-transform"
                        style={{ backgroundColor: keyBg }}
                        title={fireItem.name}
                      >
                        <img
                          src={fireItem.assetUrl}
                          alt={fireItem.name}
                          className="w-6 h-6 object-contain"
                          loading="lazy"
                        />
                      </button>
                    );
                  }
                  return (
                    <button
                      key={`rec_u_${rec.value}`}
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => handleInsertEmoji('unicode', rec.value, rec.value)}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-lg shrink-0 hover:scale-110 transition-transform"
                      style={{ backgroundColor: keyBg }}
                    >
                      {rec.value}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Main Emoji Grid */}
            <div className="h-[170px] overflow-y-auto pr-0.5">
              {emojiTab === 'fire' ? (
                <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
                  {filteredFireEmojis.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => handleInsertEmoji('fire', item.token, item.id)}
                      title={item.name}
                      className="h-11 rounded-xl flex items-center justify-center hover:scale-105 transition-transform active:scale-95"
                      style={{ backgroundColor: keyBg }}
                    >
                      <img
                        src={item.assetUrl}
                        alt={item.name}
                        className="w-8 h-8 object-contain"
                        loading="lazy"
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-8 sm:grid-cols-10 gap-1">
                  {filteredUnicodeEmojis.map((item) => (
                    <button
                      key={`${item.category}_${item.char}`}
                      type="button"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => handleInsertEmoji('unicode', item.char, item.char)}
                      title={item.name}
                      className="h-10 rounded-xl text-xl flex items-center justify-center hover:scale-110 transition-transform active:scale-95"
                      style={{ backgroundColor: keyBg }}
                    >
                      {item.char}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setSubPanel('keys')}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold"
                style={{ backgroundColor: fnKeyBg }}
              >
                ABC
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={handleSpacePress}
                className="flex-1 mx-2 py-1.5 rounded-xl text-xs font-semibold text-center"
                style={{ backgroundColor: keyBg }}
              >
                Space
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={handleEnterPress}
                className="px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"
                style={{ backgroundColor: skin.accentBg, color: skin.accentText }}
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
                <span>Enter</span>
              </button>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* PANEL C: WORLD LANGUAGES QUICK SEARCH & SWITCHER          */}
        {/* ========================================================= */}
        {subPanel === 'languages' && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() =>
                  setInternalSearchTarget((t) => (t === 'languages' ? 'none' : 'languages'))
                }
                className="flex-1 min-w-0 h-9 px-3 rounded-xl border text-xs flex items-center gap-2 text-left"
                style={{
                  borderColor:
                    internalSearchTarget === 'languages' ? skin.accentBg : skin.borderTint,
                  backgroundColor: keyBg,
                }}
              >
                <Search className="w-3.5 h-3.5 opacity-65 shrink-0" />
                <span className="truncate opacity-85">
                  {langSearch || 'Tap to search country or language...'}
                </span>
              </button>
              {langSearch && (
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setLangSearch('')}
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: fnKeyBg }}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  setInternalSearchTarget('none');
                  setSubPanel('keys');
                }}
                className="px-3 h-9 rounded-xl text-xs font-bold shrink-0"
                style={{ backgroundColor: fnKeyBg }}
              >
                Done
              </button>
            </div>

            {/* Inline Glass QWERTY Strip for Language Search (never opens OS keyboard) */}
            {internalSearchTarget === 'languages' && (
              <div className="space-y-1 py-0.5">
                {[
                  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
                  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
                  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
                ].map((r, rIdx) => (
                  <div key={rIdx} className="flex gap-1 justify-center">
                    {r.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => {
                          triggerFeedback('letter');
                          setLangSearch((s) => s + k);
                        }}
                        className="flex-1 h-8 rounded-lg border text-xs font-bold flex items-center justify-center active:scale-95"
                        style={{ backgroundColor: keyBg, borderColor: skin.borderTint }}
                      >
                        {k}
                      </button>
                    ))}
                    {rIdx === 2 && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => {
                          triggerFeedback('fn');
                          setLangSearch((s) => s.slice(0, -1));
                        }}
                        className="px-2.5 h-8 rounded-lg text-xs font-bold flex items-center justify-center"
                        style={{ backgroundColor: fnKeyBg }}
                      >
                        <Delete className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="h-[198px] overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 pr-0.5">
              {filteredLanguages.map((lang) => {
                const isActive = lang.id === activeLang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => selectLanguage(lang.id)}
                    className="p-2 rounded-xl border text-left transition-transform active:scale-95 flex items-center gap-2 min-w-0"
                    style={{
                      backgroundColor: isActive ? skin.accentBg : keyBg,
                      color: isActive ? skin.accentText : textColor,
                      borderColor: skin.borderTint,
                    }}
                  >
                    <span className="text-lg shrink-0">{lang.flag}</span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{lang.nativeName}</p>
                      <p className="text-[10px] opacity-75 truncate">{lang.name}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* PANEL D: CLIPBOARD HISTORY VAULT                          */}
        {/* ========================================================= */}
        {subPanel === 'clipboard' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold">Clipboard Vault</p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={async () => {
                    try {
                      const txt = await navigator.clipboard.readText();
                      if (txt && txt.trim()) {
                        const nextList = [
                          txt.trim(),
                          ...settings.clipboardHistory.filter((x) => x !== txt.trim()),
                        ].slice(0, 15);
                        setSettings(saveGlassKeyboardSettings({ clipboardHistory: nextList }));
                        onInsertText(0, txt);
                      }
                    } catch {
                      // clipboard permission unavailable
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold"
                  style={{ backgroundColor: skin.accentBg, color: skin.accentText }}
                >
                  Paste from Device
                </button>
                {settings.clipboardHistory.length > 0 && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setSettings(saveGlassKeyboardSettings({ clipboardHistory: [] }))
                    }
                    className="p-1.5 rounded-lg"
                    style={{ backgroundColor: fnKeyBg }}
                    title="Clear Clipboard"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setSubPanel('keys')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold"
                  style={{ backgroundColor: fnKeyBg }}
                >
                  Keys
                </button>
              </div>
            </div>

            <div className="h-[190px] overflow-y-auto space-y-1.5 pr-0.5">
              {settings.clipboardHistory.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 opacity-70">
                  <Clipboard className="w-6 h-6 mb-1.5" />
                  <p className="text-xs font-semibold">
                    No saved clips yet. Tap &ldquo;Paste from Device&rdquo; to insert &amp; save text.
                  </p>
                </div>
              ) : (
                settings.clipboardHistory.map((clip, i) => (
                  <button
                    key={`${i}_${clip.slice(0, 16)}`}
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => {
                      triggerFeedback('letter');
                      onInsertText(0, clip);
                    }}
                    className="w-full p-2.5 rounded-xl border text-left text-xs line-clamp-2 hover:opacity-90"
                    style={{ backgroundColor: keyBg, borderColor: skin.borderTint }}
                  >
                    {clip}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

function keyLower(ch: string): string {
  return ch ? ch.toLowerCase() : '';
}
