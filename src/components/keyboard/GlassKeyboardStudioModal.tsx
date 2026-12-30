import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Flame,
  Globe,
  Keyboard,
  Languages,
  Search,
  Settings2,
  Smartphone,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  WORLD_KEYBOARD_LANGUAGES,
  getKeyboardLanguageById,
  searchWorldKeyboardLanguages,
} from '../../services/keyboard/keyboardLanguages';
import {
  deleteBeforeCaretInTarget,
  moveTargetCaret,
  replaceSelectionInTarget,
} from '../../services/keyboard/keyboardTextEngine';
import {
  GLASS_SKIN_THEMES,
  KEYBOARD_SETTINGS_CHANGED_EVENT,
  getNativeAndroidImeStatus,
  loadGlassKeyboardSettings,
  openNativeAndroidImeSettings,
  saveGlassKeyboardSettings,
  showNativeAndroidImePicker,
  type GlassKeyboardSettings,
  type GlassSkinId,
  type KeyboardHeightSize,
  type OneHandedMode,
} from '../../services/keyboard/keyboardSettings';
import { FIRE_EMOJI_CATALOG } from '../../data/fireEmojiCatalog';
import { FireRichText } from '../fire/FireRichText';
import { GlassSkinKeyboard } from './GlassSkinKeyboard';
import { useBackHandler } from '../../hooks/useBackNavigation';
import {
  UNIFIED_COLOR_ORDER,
  saveDisplayColorPrefs,
} from '../../services/theme/unifiedColorSystem';

interface GlassKeyboardStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type StudioTab = 'sandbox' | 'skins' | 'languages' | 'phone';

export const GlassKeyboardStudioModal: React.FC<GlassKeyboardStudioModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('sandbox');
  const [settings, setSettings] = useState<GlassKeyboardSettings>(() =>
    loadGlassKeyboardSettings()
  );
  const [sandboxText, setSandboxText] = useState(
    'আসসালামু আলাইকুম! MOTHERLAND Glass Keyboard [[fire:react_love]] [[fire:nat_tiger]] ✨🌍'
  );
  const [copiedSandbox, setCopiedSandbox] = useState(false);
  const [langSearch, setLangSearch] = useState('');
  const [nativeStatus, setNativeStatus] = useState(() => getNativeAndroidImeStatus());
  const sandboxInputRef = useRef<HTMLTextAreaElement | null>(null);

  useBackHandler('glass-keyboard-studio', isOpen, onClose, 38);

  useEffect(() => {
    if (!isOpen) return;
    setNativeStatus(getNativeAndroidImeStatus());
    const timer = window.setInterval(() => {
      setNativeStatus(getNativeAndroidImeStatus());
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    const onChanged = (evt: Event) => {
      const detail = (evt as CustomEvent<GlassKeyboardSettings>).detail;
      setSettings(detail || loadGlassKeyboardSettings());
    };
    window.addEventListener(KEYBOARD_SETTINGS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(KEYBOARD_SETTINGS_CHANGED_EVENT, onChanged);
  }, []);

  const updateSettings = (patch: Partial<GlassKeyboardSettings>) => {
    const next = saveGlassKeyboardSettings(patch);
    setSettings(next);
  };

  const togglePinnedLanguage = (langId: string) => {
    const exists = settings.enabledLanguageIds.includes(langId);
    let nextEnabled = exists
      ? settings.enabledLanguageIds.filter((x) => x !== langId)
      : [...settings.enabledLanguageIds, langId];
    if (nextEnabled.length === 0) {
      nextEnabled = [langId];
    }
    const nextActive =
      exists && settings.activeLanguageId === langId
        ? nextEnabled[0]
        : settings.activeLanguageId;
    updateSettings({
      enabledLanguageIds: nextEnabled,
      activeLanguageId: nextActive,
    });
  };

  const filteredLanguages = useMemo(
    () => searchWorldKeyboardLanguages(langSearch),
    [langSearch]
  );

  const activeLang = getKeyboardLanguageById(settings.activeLanguageId);

  if (!isOpen) return null;

  return (
    <div
      data-testid="glass-keyboard-studio-modal"
      className="fixed inset-0 z-[170] bg-black/70 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-5xl min-h-full sm:min-h-0 sm:max-h-[92vh] sm:rounded-3xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)] ml-glass-elevated shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl ml-glass-icon flex items-center justify-center text-[var(--accent-primary)] shrink-0">
              <Keyboard className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] truncate">
                MOTHERLAND Glass-Skin Keyboard
              </h2>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {WORLD_KEYBOARD_LANGUAGES.length}+ World Languages · {FIRE_EMOJI_CATALOG.length} Fire Emojis · Unicode · Phone IME
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Keyboard Studio"
            className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 px-4 py-2.5 border-b border-[var(--border-subtle)] overflow-x-auto no-scrollbar shrink-0 bg-[var(--bg-surface)]">
          {[
            { id: 'sandbox' as const, label: 'Live Keyboard', icon: Keyboard },
            { id: 'phone' as const, label: 'Phone System Setup', icon: Smartphone },
            { id: 'skins' as const, label: 'Glass Skins', icon: Sparkles },
            { id: 'languages' as const, label: `All Languages (${WORLD_KEYBOARD_LANGUAGES.length})`, icon: Globe },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                    : 'ml-glass-chip text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
          {/* ======================================================= */}
          {/* TAB 1: LIVE SANDBOX & INTERACTIVE GLASS KEYBOARD        */}
          {/* ======================================================= */}
          {activeTab === 'sandbox' && (
            <div className="space-y-4">
              {/* Quick In-App Toggle Row */}
              <div className="ml-glass rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    In-App Glass Keyboard Mode
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Active language: {activeLang.flag} {activeLang.nativeName} · Tap any chat, post or search box inside MOTHERLAND to type with Glass Keyboard
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="toggle-inapp-glass-keyboard-btn"
                  onClick={() =>
                    updateSettings({ inAppKeyboardEnabled: !settings.inAppKeyboardEnabled })
                  }
                  className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                    settings.inAppKeyboardEnabled
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                      : 'ml-glass-chip text-[var(--text-secondary)]'
                  }`}
                >
                  {settings.inAppKeyboardEnabled ? 'Enabled Everywhere ✓' : 'Turn On'}
                </button>
              </div>

              {/* Dual-View Playground: Editable Field + Rich Fire Emoji Preview */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="ml-glass rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-secondary)]">
                      Type with Glass Keyboard ({activeLang.flag} {activeLang.nativeName})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(sandboxText);
                            setCopiedSandbox(true);
                            window.setTimeout(() => setCopiedSandbox(false), 1800);
                          } catch {
                            // ignore
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg ml-glass-chip text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        {copiedSandbox ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSandboxText('')}
                        className="px-2.5 py-1 rounded-lg ml-glass-chip text-[11px] font-bold text-[var(--danger)] flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>
                  <textarea
                    ref={sandboxInputRef}
                    data-glass-keyboard-ignore="true"
                    inputMode="none"
                    value={sandboxText}
                    onChange={(e) => setSandboxText(e.target.value)}
                    rows={3}
                    dir={activeLang.rtl ? 'rtl' : 'ltr'}
                    placeholder="এখানে বাংলা (ami), English, العربية, 한국어 বা Fire Emoji টাইপ করে টেস্ট করুন..."
                    className="w-full rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] p-3 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] resize-none"
                  />
                </div>

                <div className="ml-glass rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-secondary)] flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-amber-500" />
                      Live Rich Render (Fire Emojis + Unicode)
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {Array.from(sandboxText).length} chars
                    </span>
                  </div>
                  <div
                    dir={activeLang.rtl ? 'rtl' : 'ltr'}
                    className="min-h-[82px] rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] p-3 text-sm text-[var(--text-primary)] leading-relaxed"
                  >
                    {sandboxText ? (
                      <FireRichText text={sandboxText} emojiSize="md" />
                    ) : (
                      <span className="text-[var(--text-muted)]">
                        Typed message &amp; Fire Emojis will preview here...
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Live Embedded Glass-Skin Keyboard */}
              <GlassSkinKeyboard
                variant="embedded"
                getContextBeforeCaret={() => {
                  const el = sandboxInputRef.current;
                  if (!el) return sandboxText;
                  const pos =
                    typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
                  return el.value.slice(0, pos);
                }}
                onInsertText={(replaceLeft, insertVal) => {
                  const el = sandboxInputRef.current;
                  if (el) {
                    replaceSelectionInTarget(el, replaceLeft, insertVal);
                  } else {
                    setSandboxText((prev) =>
                      (replaceLeft > 0 ? prev.slice(0, -replaceLeft) : prev) + insertVal
                    );
                  }
                }}
                onBackspace={() => {
                  const el = sandboxInputRef.current;
                  if (el) {
                    deleteBeforeCaretInTarget(el);
                  } else {
                    setSandboxText((prev) => prev.slice(0, -1));
                  }
                }}
                onEnter={() => {
                  const el = sandboxInputRef.current;
                  if (el) {
                    replaceSelectionInTarget(el, 0, '\n');
                  } else {
                    setSandboxText((prev) => prev + '\n');
                  }
                }}
                onMoveCaret={(delta) => {
                  if (sandboxInputRef.current) {
                    moveTargetCaret(sandboxInputRef.current, delta);
                  }
                }}
                onOpenStudio={() => setActiveTab('skins')}
              />
            </div>
          )}

          {/* ======================================================= */}
          {/* TAB 2: PHONE-WIDE SYSTEM KEYBOARD ACTIVATION            */}
          {/* ======================================================= */}
          {activeTab === 'phone' && (
            <div className="space-y-4">
              <div className="ml-glass rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-2xl ml-glass-icon flex items-center justify-center text-[var(--accent-primary)] shrink-0">
                    <Smartphone className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                      Use MOTHERLAND Keyboard Across Your Entire Phone
                    </h3>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                      যখন আপনার ফোনে MOTHERLAND অ্যাপ ইন্সটল করা থাকবে, তখন WhatsApp, Facebook, Messenger, Chrome বা ফোনের যেকোনো অ্যাপে এই গ্লাস কিবোর্ড সিস্টেম কিবোর্ড হিসেবে ব্যবহার করতে পারবেন।
                    </p>
                  </div>
                </div>

                {nativeStatus.isNativeAndroidApp ? (
                  <div className="p-4 rounded-2xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
                        <CheckCircle2
                          className={`w-4 h-4 ${
                            nativeStatus.imeSelected
                              ? 'text-emerald-500'
                              : nativeStatus.imeEnabled
                              ? 'text-amber-400'
                              : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <span>
                          {nativeStatus.imeSelected
                            ? 'MOTHERLAND Glass Keyboard is ACTIVE across your phone ✓'
                            : nativeStatus.imeEnabled
                            ? 'Enabled in Android — Step 2: Select as Active Keyboard'
                            : 'MOTHERLAND Native Android Host Detected — Ready to Activate'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => openNativeAndroidImeSettings()}
                        className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-xs font-bold cursor-pointer"
                      >
                        1. Enable in Android Keyboard Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => showNativeAndroidImePicker()}
                        className="min-h-[46px] px-4 py-2.5 rounded-xl ml-glass-chip text-[var(--text-primary)] text-xs font-bold cursor-pointer"
                      >
                        2. Set as Default Phone Keyboard
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] space-y-2">
                      <p className="text-xs font-extrabold text-[var(--text-primary)]">
                        Inside MOTHERLAND App (Active Now)
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        In-App Glass-Skin Keyboard works right now in Search, Comments, Posts, and Messenger with all {FIRE_EMOJI_CATALOG.length} Fire Emojis and {WORLD_KEYBOARD_LANGUAGES.length}+ world languages.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          updateSettings({ inAppKeyboardEnabled: true });
                          setActiveTab('sandbox');
                        }}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold cursor-pointer"
                      >
                        {settings.inAppKeyboardEnabled ? 'Active in App ✓' : 'Enable In-App Keyboard'}
                      </button>
                    </div>

                    <div className="p-4 rounded-2xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] space-y-2">
                      <p className="text-xs font-extrabold text-[var(--text-primary)]">
                        All Phone Apps (Android APK System IME)
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Browsers sandbox web tabs for security, so third-party apps (WhatsApp, Chrome, Instagram) use Android&apos;s native InputMethodService bundled inside the MOTHERLAND Android APK:
                      </p>
                      <ol className="text-xs text-[var(--text-primary)] space-y-1 list-decimal list-inside">
                        <li>Install &amp; open the MOTHERLAND Android APK.</li>
                        <li>Open Android Settings → System → Languages &amp; Input → On-screen keyboard.</li>
                        <li>Toggle on <strong>MOTHERLAND Glass Keyboard</strong> &amp; select it as default.</li>
                      </ol>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ======================================================= */}
          {/* TAB 3: GLASS SKINS & TACTILE CUSTOMIZATION              */}
          {/* ======================================================= */}
          {activeTab === 'skins' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {UNIFIED_COLOR_ORDER.map((skinId) => {
                  const s = GLASS_SKIN_THEMES[skinId];
                  const selected = settings.skin === skinId;
                  return (
                    <button
                      key={skinId}
                      type="button"
                      onClick={() => {
                        updateSettings({ skin: skinId });
                        saveDisplayColorPrefs(
                          { mode: 'manual', manualThemeId: skinId },
                          { syncKeyboardSkin: false }
                        );
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/40 bg-[var(--bg-surface-alt)]'
                          : 'ml-glass hover:border-[var(--accent-primary-border)]'
                      }`}
                    >
                      <div
                        className="h-14 rounded-xl mb-2.5 border border-white/40 flex items-center justify-center gap-1.5 px-2"
                        style={{ background: s.previewGradient }}
                      >
                        <span
                          className={`px-2 py-1 rounded-md text-[10px] font-bold shadow-sm ${
                            s.isDarkPreview ? 'bg-black/45 text-white' : 'bg-white/80 text-slate-900'
                          }`}
                        >
                          অ
                        </span>
                        <span
                          className={`px-2 py-1 rounded-md text-[10px] font-bold shadow-sm ${
                            s.isDarkPreview ? 'bg-black/45 text-white' : 'bg-white/80 text-slate-900'
                          }`}
                        >
                          A
                        </span>
                        <span
                          className={`px-2 py-1 rounded-md text-[10px] font-bold shadow-sm ${
                            s.isDarkPreview ? 'bg-black/45 text-white' : 'bg-white/80 text-slate-900'
                          }`}
                        >
                          ع
                        </span>
                      </div>
                      <p className="text-xs font-extrabold text-[var(--text-primary)]">{s.name}</p>
                      <p className="text-[11px] text-[var(--text-secondary)]">{s.nativeLabel}</p>
                    </button>
                  );
                })}
              </div>

              {/* Sliders & Switches */}
              <div className="ml-glass rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-bold text-[var(--text-primary)]">
                    <span>Glass Transparency</span>
                    <span className="tabular-nums">{settings.glassOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={45}
                    max={95}
                    value={settings.glassOpacity}
                    onChange={(e) => updateSettings({ glassOpacity: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-bold text-[var(--text-primary)]">
                    <span>Frosted Glass Blur</span>
                    <span className="tabular-nums">{settings.blurAmount}px</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={28}
                    value={settings.blurAmount}
                    onChange={(e) => updateSettings({ blurAmount: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[var(--text-primary)]">Keyboard Height</p>
                  <div className="flex gap-1.5">
                    {(['compact', 'standard', 'tall'] as KeyboardHeightSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => updateSettings({ heightSize: sz })}
                        className={`flex-1 py-2 rounded-xl text-xs font-bold capitalize cursor-pointer ${
                          settings.heightSize === sz
                            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                            : 'ml-glass-chip text-[var(--text-secondary)]'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[var(--text-primary)]">One-Handed Mode</p>
                  <div className="flex gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'Full Width' },
                        { id: 'left', label: 'Left Hand' },
                        { id: 'right', label: 'Right Hand' },
                      ] as Array<{ id: OneHandedMode; label: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateSettings({ oneHandedMode: m.id })}
                        className={`flex-1 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          settings.oneHandedMode === m.id
                            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                            : 'ml-glass-chip text-[var(--text-secondary)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  {[
                    {
                      key: 'showNumberRow' as const,
                      label: 'Number Row',
                      icon: Settings2,
                      val: settings.showNumberRow,
                    },
                    {
                      key: 'soundEnabled' as const,
                      label: 'Glass Click Sound',
                      icon: Volume2,
                      val: settings.soundEnabled,
                    },
                    {
                      key: 'hapticEnabled' as const,
                      label: 'Vibration Haptics',
                      icon: Smartphone,
                      val: settings.hapticEnabled,
                    },
                    {
                      key: 'autoCaps' as const,
                      label: 'Auto-Capitalize',
                      icon: Languages,
                      val: settings.autoCaps,
                    },
                  ].map((toggle) => {
                    const TIcon = toggle.icon;
                    return (
                      <button
                        key={toggle.key}
                        type="button"
                        onClick={() => updateSettings({ [toggle.key]: !toggle.val })}
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 cursor-pointer ${
                          toggle.val
                            ? 'bg-[var(--accent-primary-soft)] border border-[var(--accent-primary)] text-[var(--text-primary)]'
                            : 'ml-glass-chip text-[var(--text-secondary)]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <TIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{toggle.label}</span>
                        </span>
                        <span className="text-[10px] font-extrabold">
                          {toggle.val ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ======================================================= */}
          {/* TAB 4: ALL WORLD COUNTRIES & LANGUAGES MANAGER          */}
          {/* ======================================================= */}
          {activeTab === 'languages' && (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  inputMode="none"
                  value={langSearch}
                  onChange={(e) => setLangSearch(e.target.value)}
                  placeholder="Search country or language (Bangladesh, Arabic, Hindi, French, Russian, Japanese, Korean, Spanish...)"
                  className="w-full h-11 pl-10 pr-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredLanguages.map((lang) => {
                  const isActive = settings.activeLanguageId === lang.id;
                  const isPinned = settings.enabledLanguageIds.includes(lang.id);
                  return (
                    <div
                      key={lang.id}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2 transition-colors ${
                        isActive
                          ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)]'
                          : 'ml-glass'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          updateSettings({ activeLanguageId: lang.id });
                          setActiveTab('sandbox');
                        }}
                        className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                      >
                        <span className="text-xl shrink-0">{lang.flag}</span>
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                            {lang.nativeName}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)] truncate">
                            {lang.name} · {lang.region}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => togglePinnedLanguage(lang.id)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-bold shrink-0 cursor-pointer ${
                          isPinned
                            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                            : 'ml-glass-chip text-[var(--text-secondary)]'
                        }`}
                      >
                        {isPinned ? 'Active' : '+ Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
