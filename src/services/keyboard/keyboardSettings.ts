import { DEFAULT_ENABLED_LANGUAGE_IDS, getKeyboardLanguageById } from './keyboardLanguages';

export type GlassSkinId =
  | 'water-glass'
  | 'crystal-frost'
  | 'smoked-obsidian'
  | 'aurora-ice'
  | 'emerald-glass'
  | 'golden-flame'
  | 'youtube-dark'
  | 'youtube-light'
  | 'facebook-blue'
  | 'facebook-dark'
  | 'tiktok-dark'
  | 'tiktok-light'
  | 'instagram-sunset'
  | 'instagram-light'
  | 'bilibili-pink'
  | 'rednote-coral';

export type KeyboardHeightSize = 'compact' | 'standard' | 'tall';
export type OneHandedMode = 'none' | 'left' | 'right';

export interface GlassKeyboardSettings {
  inAppKeyboardEnabled: boolean;
  skin: GlassSkinId;
  glassOpacity: number; // 45..95
  blurAmount: number; // 8..28
  heightSize: KeyboardHeightSize;
  showNumberRow: boolean;
  soundEnabled: boolean;
  hapticEnabled: boolean;
  autoCaps: boolean;
  oneHandedMode: OneHandedMode;
  activeLanguageId: string;
  enabledLanguageIds: string[];
  clipboardHistory: string[];
}

export interface GlassSkinDefinition {
  id: GlassSkinId;
  name: string;
  nativeLabel: string;
  previewGradient: string;
  isDarkPreview?: boolean;
  shellBgLight: string;
  shellBgDark: string;
  keyBgLight: string;
  keyBgDark: string;
  fnKeyBgLight: string;
  fnKeyBgDark: string;
  accentBg: string;
  accentText: string;
  borderTint: string;
  textLight: string;
  textDark: string;
}

export const GLASS_SKIN_THEMES: Record<GlassSkinId, GlassSkinDefinition> = {
  'water-glass': {
    id: 'water-glass',
    name: 'Water Glass Mirror',
    nativeLabel: 'ওয়াটার গ্লাস (আয়না গ্লাস)',
    previewGradient:
      'linear-gradient(135deg, rgba(255,255,255,0.95) 0%, rgba(196,238,255,0.75) 48%, rgba(255,255,255,0.92) 100%)',
    shellBgLight: 'rgba(236, 248, 255, VAR_ALPHA)',
    shellBgDark: 'rgba(214, 238, 255, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.48)',
    keyBgDark: 'rgba(255, 255, 255, 0.42)',
    fnKeyBgLight: 'rgba(214, 236, 252, 0.56)',
    fnKeyBgDark: 'rgba(196, 228, 252, 0.48)',
    accentBg: 'rgba(14, 116, 144, 0.92)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(255, 255, 255, 0.85)',
    textLight: '#07182B',
    textDark: '#07182B',
  },
  'crystal-frost': {
    id: 'crystal-frost',
    name: 'Crystal Frost Glass',
    nativeLabel: 'ক্রিস্টাল গ্লাস (লাইট)',
    previewGradient: 'linear-gradient(135deg, rgba(255,255,255,0.92), rgba(219,234,254,0.82))',
    shellBgLight: 'rgba(241, 246, 255, VAR_ALPHA)',
    shellBgDark: 'rgba(22, 30, 48, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.78)',
    keyBgDark: 'rgba(255, 255, 255, 0.16)',
    fnKeyBgLight: 'rgba(218, 228, 246, 0.76)',
    fnKeyBgDark: 'rgba(15, 23, 42, 0.48)',
    accentBg: 'rgba(31, 110, 108, 0.92)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(255, 255, 255, 0.48)',
    textLight: '#0B1220',
    textDark: '#F8FAFC',
  },
  'smoked-obsidian': {
    id: 'smoked-obsidian',
    name: 'Smoked Obsidian Glass',
    nativeLabel: 'স্মোকড ব্ল্যাক (ডার্ক)',
    previewGradient: 'linear-gradient(135deg, rgba(15,23,42,0.95), rgba(30,41,59,0.86))',
    isDarkPreview: true,
    shellBgLight: 'rgba(17, 24, 39, VAR_ALPHA)',
    shellBgDark: 'rgba(9, 13, 22, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.16)',
    keyBgDark: 'rgba(255, 255, 255, 0.13)',
    fnKeyBgLight: 'rgba(255, 255, 255, 0.10)',
    fnKeyBgDark: 'rgba(255, 255, 255, 0.08)',
    accentBg: 'rgba(217, 165, 32, 0.94)',
    accentText: '#090D16',
    borderTint: 'rgba(255, 255, 255, 0.20)',
    textLight: '#F8FAFC',
    textDark: '#F8FAFC',
  },
  'aurora-ice': {
    id: 'aurora-ice',
    name: 'Aurora Sapphire Glass',
    nativeLabel: 'অরোরা ব্লু গ্লাস',
    previewGradient: 'linear-gradient(135deg, rgba(14,165,233,0.68), rgba(67,56,202,0.84))',
    isDarkPreview: true,
    shellBgLight: 'rgba(224, 242, 254, VAR_ALPHA)',
    shellBgDark: 'rgba(14, 27, 51, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.72)',
    keyBgDark: 'rgba(186, 230, 253, 0.16)',
    fnKeyBgLight: 'rgba(186, 230, 253, 0.62)',
    fnKeyBgDark: 'rgba(30, 58, 138, 0.42)',
    accentBg: 'rgba(2, 132, 199, 0.94)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(125, 211, 252, 0.46)',
    textLight: '#082F49',
    textDark: '#F0F9FF',
  },
  'emerald-glass': {
    id: 'emerald-glass',
    name: 'Motherland Emerald Glass',
    nativeLabel: 'মাদারল্যান্ড এমারেল্ড',
    previewGradient: 'linear-gradient(135deg, rgba(16,185,129,0.72), rgba(6,78,59,0.92))',
    isDarkPreview: true,
    shellBgLight: 'rgba(232, 247, 241, VAR_ALPHA)',
    shellBgDark: 'rgba(12, 33, 30, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.74)',
    keyBgDark: 'rgba(167, 243, 208, 0.15)',
    fnKeyBgLight: 'rgba(167, 243, 208, 0.54)',
    fnKeyBgDark: 'rgba(6, 78, 59, 0.48)',
    accentBg: 'rgba(16, 185, 129, 0.94)',
    accentText: '#042513',
    borderTint: 'rgba(110, 231, 183, 0.42)',
    textLight: '#053B2C',
    textDark: '#ECFDF5',
  },
  'golden-flame': {
    id: 'golden-flame',
    name: 'Golden Flame Glass',
    nativeLabel: 'গোল্ডেন ফ্লেম গ্লাস',
    previewGradient: 'linear-gradient(135deg, rgba(245,158,11,0.76), rgba(92,40,12,0.94))',
    isDarkPreview: true,
    shellBgLight: 'rgba(30, 22, 14, VAR_ALPHA)',
    shellBgDark: 'rgba(24, 18, 11, VAR_ALPHA)',
    keyBgLight: 'rgba(254, 243, 199, 0.16)',
    keyBgDark: 'rgba(254, 243, 199, 0.14)',
    fnKeyBgLight: 'rgba(180, 83, 9, 0.34)',
    fnKeyBgDark: 'rgba(146, 64, 14, 0.34)',
    accentBg: 'rgba(245, 158, 11, 0.95)',
    accentText: '#1A1105',
    borderTint: 'rgba(251, 191, 36, 0.44)',
    textLight: '#FFFBEB',
    textDark: '#FFFBEB',
  },
  'youtube-dark': {
    id: 'youtube-dark',
    name: 'YouTube Cinema Dark',
    nativeLabel: 'ইউটিউব ডার্ক (লাল-কালো)',
    previewGradient: 'linear-gradient(135deg, #0F0F0F 0%, #3F0A14 55%, #FF0033 100%)',
    isDarkPreview: true,
    shellBgLight: 'rgba(18, 18, 20, VAR_ALPHA)',
    shellBgDark: 'rgba(15, 15, 17, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.14)',
    keyBgDark: 'rgba(255, 255, 255, 0.12)',
    fnKeyBgLight: 'rgba(255, 0, 51, 0.18)',
    fnKeyBgDark: 'rgba(255, 0, 51, 0.16)',
    accentBg: 'rgba(255, 0, 51, 0.92)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(255, 80, 100, 0.36)',
    textLight: '#FFFFFF',
    textDark: '#FFFFFF',
  },
  'youtube-light': {
    id: 'youtube-light',
    name: 'YouTube Crisp Light',
    nativeLabel: 'ইউটিউব লাইট (সাদা-লাল)',
    previewGradient: 'linear-gradient(135deg, #FFFFFF 0%, #FEE2E2 65%, #FF0000 100%)',
    shellBgLight: 'rgba(252, 252, 253, VAR_ALPHA)',
    shellBgDark: 'rgba(250, 248, 249, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.92)',
    keyBgDark: 'rgba(255, 255, 255, 0.88)',
    fnKeyBgLight: 'rgba(241, 232, 234, 0.86)',
    fnKeyBgDark: 'rgba(241, 232, 234, 0.82)',
    accentBg: 'rgba(220, 0, 0, 0.94)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(239, 68, 68, 0.28)',
    textLight: '#0F0F0F',
    textDark: '#0F0F0F',
  },
  'facebook-blue': {
    id: 'facebook-blue',
    name: 'Facebook Classic Blue',
    nativeLabel: 'ফেসবুক ব্লু (ক্লাসিক)',
    previewGradient: 'linear-gradient(135deg, #F0F2F5 0%, #DBEAFE 48%, #1877F2 100%)',
    shellBgLight: 'rgba(240, 244, 252, VAR_ALPHA)',
    shellBgDark: 'rgba(235, 241, 250, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.92)',
    keyBgDark: 'rgba(255, 255, 255, 0.88)',
    fnKeyBgLight: 'rgba(214, 228, 248, 0.88)',
    fnKeyBgDark: 'rgba(214, 228, 248, 0.84)',
    accentBg: 'rgba(24, 119, 242, 0.95)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(24, 119, 242, 0.30)',
    textLight: '#0B1628',
    textDark: '#0B1628',
  },
  'facebook-dark': {
    id: 'facebook-dark',
    name: 'Facebook Midnight Dark',
    nativeLabel: 'ফেসবুক ডার্ক (মিডনাইট)',
    previewGradient: 'linear-gradient(135deg, #18191A 0%, #1E293B 55%, #2D88FF 100%)',
    isDarkPreview: true,
    shellBgLight: 'rgba(24, 25, 26, VAR_ALPHA)',
    shellBgDark: 'rgba(20, 22, 26, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.14)',
    keyBgDark: 'rgba(255, 255, 255, 0.12)',
    fnKeyBgLight: 'rgba(45, 136, 255, 0.20)',
    fnKeyBgDark: 'rgba(45, 136, 255, 0.18)',
    accentBg: 'rgba(45, 136, 255, 0.94)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(96, 165, 250, 0.34)',
    textLight: '#F3F4F6',
    textDark: '#F3F4F6',
  },
  'tiktok-dark': {
    id: 'tiktok-dark',
    name: 'TikTok Neon Obsidian',
    nativeLabel: 'টিকটক ডার্ক (নিয়ন)',
    previewGradient: 'linear-gradient(135deg, #07080D 0%, #25F4EE 52%, #FE2C55 100%)',
    isDarkPreview: true,
    shellBgLight: 'rgba(10, 12, 18, VAR_ALPHA)',
    shellBgDark: 'rgba(8, 10, 15, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.13)',
    keyBgDark: 'rgba(255, 255, 255, 0.11)',
    fnKeyBgLight: 'rgba(37, 244, 238, 0.16)',
    fnKeyBgDark: 'rgba(254, 44, 85, 0.18)',
    accentBg: 'rgba(254, 44, 85, 0.95)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(37, 244, 238, 0.38)',
    textLight: '#FFFFFF',
    textDark: '#FFFFFF',
  },
  'tiktok-light': {
    id: 'tiktok-light',
    name: 'TikTok Bright Studio',
    nativeLabel: 'টিকটক লাইট (স্টুডিও)',
    previewGradient: 'linear-gradient(135deg, #FFFFFF 0%, #CCFBF1 50%, #FFE4E6 100%)',
    shellBgLight: 'rgba(250, 252, 255, VAR_ALPHA)',
    shellBgDark: 'rgba(246, 250, 255, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.92)',
    keyBgDark: 'rgba(255, 255, 255, 0.88)',
    fnKeyBgLight: 'rgba(226, 248, 247, 0.86)',
    fnKeyBgDark: 'rgba(226, 248, 247, 0.82)',
    accentBg: 'rgba(225, 29, 72, 0.94)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(254, 44, 85, 0.30)',
    textLight: '#0F172A',
    textDark: '#0F172A',
  },
  'instagram-sunset': {
    id: 'instagram-sunset',
    name: 'Instagram Sunset Rose',
    nativeLabel: 'ইনস্টাগ্রাম ডার্ক (রোজ)',
    previewGradient: 'linear-gradient(135deg, #2D0B3A 0%, #DD2A7B 58%, #F58529 100%)',
    isDarkPreview: true,
    shellBgLight: 'rgba(28, 12, 34, VAR_ALPHA)',
    shellBgDark: 'rgba(22, 9, 28, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 228, 242, 0.14)',
    keyBgDark: 'rgba(255, 228, 242, 0.12)',
    fnKeyBgLight: 'rgba(221, 42, 123, 0.24)',
    fnKeyBgDark: 'rgba(221, 42, 123, 0.22)',
    accentBg: 'rgba(221, 42, 123, 0.95)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(244, 114, 182, 0.38)',
    textLight: '#FFF5FA',
    textDark: '#FFF5FA',
  },
  'instagram-light': {
    id: 'instagram-light',
    name: 'Instagram Pearl Blush',
    nativeLabel: 'ইনস্টাগ্রাম লাইট (পার্ল)',
    previewGradient: 'linear-gradient(135deg, #FFF5F8 0%, #FDE68A 48%, #F472B6 100%)',
    shellBgLight: 'rgba(255, 246, 250, VAR_ALPHA)',
    shellBgDark: 'rgba(254, 242, 247, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.92)',
    keyBgDark: 'rgba(255, 255, 255, 0.88)',
    fnKeyBgLight: 'rgba(252, 231, 243, 0.88)',
    fnKeyBgDark: 'rgba(252, 231, 243, 0.84)',
    accentBg: 'rgba(219, 39, 119, 0.95)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(236, 72, 153, 0.32)',
    textLight: '#1E0B1A',
    textDark: '#1E0B1A',
  },
  'bilibili-pink': {
    id: 'bilibili-pink',
    name: 'Bilibili Pink Sky',
    nativeLabel: 'বিলিবিলি পিঙ্ক ও স্কাই',
    previewGradient: 'linear-gradient(135deg, #FFF0F5 0%, #FB7299 52%, #00A1D6 100%)',
    shellBgLight: 'rgba(255, 243, 248, VAR_ALPHA)',
    shellBgDark: 'rgba(252, 240, 246, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.92)',
    keyBgDark: 'rgba(255, 255, 255, 0.88)',
    fnKeyBgLight: 'rgba(252, 224, 236, 0.88)',
    fnKeyBgDark: 'rgba(252, 224, 236, 0.84)',
    accentBg: 'rgba(232, 65, 115, 0.95)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(251, 114, 153, 0.38)',
    textLight: '#1A0D14',
    textDark: '#1A0D14',
  },
  'rednote-coral': {
    id: 'rednote-coral',
    name: 'RedNote Coral Studio',
    nativeLabel: 'রেডনোট কোরাল ও ডুয়িন',
    previewGradient: 'linear-gradient(135deg, #FFF5F5 0%, #FF2442 58%, #161823 100%)',
    shellBgLight: 'rgba(255, 246, 246, VAR_ALPHA)',
    shellBgDark: 'rgba(254, 240, 240, VAR_ALPHA)',
    keyBgLight: 'rgba(255, 255, 255, 0.92)',
    keyBgDark: 'rgba(255, 255, 255, 0.88)',
    fnKeyBgLight: 'rgba(254, 226, 226, 0.88)',
    fnKeyBgDark: 'rgba(254, 226, 226, 0.84)',
    accentBg: 'rgba(225, 29, 58, 0.95)',
    accentText: '#FFFFFF',
    borderTint: 'rgba(255, 36, 66, 0.32)',
    textLight: '#1C090D',
    textDark: '#1C090D',
  },
};

const KEYBOARD_SETTINGS_STORAGE_KEY = 'motherland_glass_keyboard_settings_v1';
export const KEYBOARD_SETTINGS_CHANGED_EVENT = 'ml:glass-keyboard-settings-changed';

export function getDefaultKeyboardSettings(): GlassKeyboardSettings {
  return {
    inAppKeyboardEnabled: true,
    skin: 'crystal-frost',
    glassOpacity: 76,
    blurAmount: 20,
    heightSize: 'standard',
    showNumberRow: true,
    soundEnabled: false,
    hapticEnabled: true,
    autoCaps: true,
    oneHandedMode: 'none',
    activeLanguageId: 'bn-avro',
    enabledLanguageIds: [...DEFAULT_ENABLED_LANGUAGE_IDS],
    clipboardHistory: [],
  };
}

export function loadGlassKeyboardSettings(): GlassKeyboardSettings {
  const defaults = getDefaultKeyboardSettings();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(KEYBOARD_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GlassKeyboardSettings>;
    const enabled = Array.isArray(parsed.enabledLanguageIds) && parsed.enabledLanguageIds.length > 0
      ? Array.from(new Set(parsed.enabledLanguageIds.map((x) => getKeyboardLanguageById(x).id)))
      : defaults.enabledLanguageIds;
    const activeLang = parsed.activeLanguageId
      ? getKeyboardLanguageById(parsed.activeLanguageId).id
      : enabled[0] || defaults.activeLanguageId;
    if (!enabled.includes(activeLang)) {
      enabled.unshift(activeLang);
    }
    return {
      ...defaults,
      ...parsed,
      skin:
        parsed.skin && GLASS_SKIN_THEMES[parsed.skin]
          ? parsed.skin
          : defaults.skin,
      glassOpacity:
        typeof parsed.glassOpacity === 'number'
          ? Math.max(45, Math.min(95, parsed.glassOpacity))
          : defaults.glassOpacity,
      blurAmount:
        typeof parsed.blurAmount === 'number'
          ? Math.max(8, Math.min(28, parsed.blurAmount))
          : defaults.blurAmount,
      enabledLanguageIds: enabled,
      activeLanguageId: activeLang,
      clipboardHistory: Array.isArray(parsed.clipboardHistory)
        ? parsed.clipboardHistory.filter((x) => typeof x === 'string' && x.trim()).slice(0, 16)
        : [],
    };
  } catch {
    return defaults;
  }
}

export function saveGlassKeyboardSettings(
  patch: Partial<GlassKeyboardSettings>
): GlassKeyboardSettings {
  const current = loadGlassKeyboardSettings();
  const next: GlassKeyboardSettings = {
    ...current,
    ...patch,
  };
  try {
    localStorage.setItem(KEYBOARD_SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<GlassKeyboardSettings>(KEYBOARD_SETTINGS_CHANGED_EVENT, { detail: next })
    );
  }
  return next;
}

let sharedAudioCtx: AudioContext | null = null;

export function playGlassKeyClick(type: 'letter' | 'fn' | 'space' = 'letter'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = 'sine';
    const baseFreq = type === 'space' ? 280 : type === 'fn' ? 360 : 460;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, now + 0.025);

    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);

    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.028);
  } catch {
    // ignore sound errors
  }
}

declare global {
  interface Window {
    MotherlandAndroidKeyboard?: {
      isNativeHost?: () => boolean;
      isMotherlandImeEnabled?: () => boolean;
      isMotherlandImeSelected?: () => boolean;
      openImeSettings?: () => void;
      showImePicker?: () => void;
      hideSystemKeyboard?: () => void;
    };
  }
}

export function getNativeAndroidImeStatus(): {
  isNativeAndroidApp: boolean;
  imeEnabled: boolean;
  imeSelected: boolean;
} {
  if (typeof window === 'undefined') {
    return { isNativeAndroidApp: false, imeEnabled: false, imeSelected: false };
  }
  const bridge = window.MotherlandAndroidKeyboard;
  if (!bridge) {
    return { isNativeAndroidApp: false, imeEnabled: false, imeSelected: false };
  }
  try {
    return {
      isNativeAndroidApp: Boolean(bridge.isNativeHost?.()),
      imeEnabled: Boolean(bridge.isMotherlandImeEnabled?.()),
      imeSelected: Boolean(bridge.isMotherlandImeSelected?.()),
    };
  } catch {
    return { isNativeAndroidApp: false, imeEnabled: false, imeSelected: false };
  }
}

export function openNativeAndroidImeSettings(): boolean {
  try {
    window.MotherlandAndroidKeyboard?.openImeSettings?.();
    return Boolean(window.MotherlandAndroidKeyboard?.isNativeHost?.());
  } catch {
    return false;
  }
}

export function showNativeAndroidImePicker(): boolean {
  try {
    window.MotherlandAndroidKeyboard?.showImePicker?.();
    return Boolean(window.MotherlandAndroidKeyboard?.isNativeHost?.());
  } catch {
    return false;
  }
}
