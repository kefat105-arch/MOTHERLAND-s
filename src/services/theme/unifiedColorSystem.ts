import { GlassSkinId, loadGlassKeyboardSettings, saveGlassKeyboardSettings } from '../keyboard/keyboardSettings';

export type DisplayColorMode = 'manual' | 'auto';
export type AutoCycleIntervalMinutes = 5 | 10;

export interface DisplayColorPreferences {
  mode: DisplayColorMode;
  manualThemeId: GlassSkinId;
  autoIntervalMinutes: AutoCycleIntervalMinutes;
  cycleStartMs: number;
}

type RgbaTuple = [number, number, number, number];
type RgbTuple = [number, number, number];

export interface UnifiedPaletteTokens {
  id: GlassSkinId;
  titleEn: string;
  titleBn: string;
  subtitleBn: string;
  badgeText: string;
  previewGradient: string;
  isDark: boolean;
  isWaterMirror: boolean;
  canvas: RgbTuple;
  surface: RgbaTuple;
  surfaceSolid: RgbTuple;
  surfaceAlt: RgbaTuple;
  surfaceSoft: RgbaTuple;
  elevated: RgbaTuple;
  glass: RgbaTuple;
  textPrimary: RgbTuple;
  textSecondary: RgbTuple;
  textMuted: RgbTuple;
  borderSubtle: RgbaTuple;
  borderStrong: RgbaTuple;
  glassHighlight: RgbaTuple;
  glassRimBottom: RgbaTuple;
  glassBorderGold: RgbaTuple;
  glassRimGoldBottom: RgbaTuple;
  glassGlowGold: RgbaTuple;
  accentPrimary: RgbTuple;
  accentPrimaryHover: RgbTuple;
  accentPrimarySoft: RgbaTuple;
  accentPrimaryBorder: RgbaTuple;
  accentPrimaryContrast: RgbTuple;
  accentGold: RgbTuple;
  accentGoldSoft: RgbaTuple;
  accentGoldBorder: RgbaTuple;
  washTeal: RgbaTuple;
  washGold: RgbaTuple;
  washRoyal: RgbaTuple;
  washViolet: RgbaTuple;
  cardGradA: RgbaTuple;
  cardGradB: RgbaTuple;
  cardGradC: RgbaTuple;
  iconGradA: RgbaTuple;
  iconGradB: RgbaTuple;
  chipGradA: RgbaTuple;
  chipGradB: RgbaTuple;
  flameGradA: RgbaTuple;
  flameGradB: RgbaTuple;
  kbdShellRgb: RgbTuple;
  kbdKeyBg: RgbaTuple;
  kbdFnBg: RgbaTuple;
  kbdAccent: RgbaTuple;
  kbdAccentText: RgbTuple;
  kbdBorder: RgbaTuple;
  kbdText: RgbTuple;
}

export const UNIFIED_COLOR_ORDER: GlassSkinId[] = [
  'water-glass',
  'crystal-frost',
  'aurora-ice',
  'emerald-glass',
  'smoked-obsidian',
  'golden-flame',
  'youtube-dark',
  'youtube-light',
  'facebook-blue',
  'facebook-dark',
  'tiktok-dark',
  'tiktok-light',
  'instagram-sunset',
  'instagram-light',
  'bilibili-pink',
  'rednote-coral',
];

export const UNIFIED_COLOR_PALETTES: Record<GlassSkinId, UnifiedPaletteTokens> = {
  'water-glass': {
    id: 'water-glass',
    titleEn: 'Water Glass Mirror',
    titleBn: 'ওয়াটার গ্লাস (আয়না গ্লাস)',
    subtitleBn: 'একদম স্বচ্ছ আয়না-পানি গ্লাস ডিসপ্লে ও কিবোর্ড',
    badgeText: 'Crystal Mirror',
    previewGradient:
      'linear-gradient(135deg, rgba(255,255,255,0.96) 0%, rgba(196,238,255,0.72) 48%, rgba(255,255,255,0.92) 100%)',
    isDark: false,
    isWaterMirror: true,
    canvas: [232, 244, 255],
    surface: [255, 255, 255, 0.44],
    surfaceSolid: [246, 251, 255],
    surfaceAlt: [224, 242, 254, 0.48],
    surfaceSoft: [230, 245, 255, 0.56],
    elevated: [255, 255, 255, 0.62],
    glass: [255, 255, 255, 0.42],
    textPrimary: [7, 22, 42],
    textSecondary: [24, 52, 82],
    textMuted: [52, 84, 114],
    borderSubtle: [255, 255, 255, 0.88],
    borderStrong: [14, 116, 144, 0.30],
    glassHighlight: [255, 255, 255, 0.98],
    glassRimBottom: [125, 211, 252, 0.36],
    glassBorderGold: [255, 255, 255, 0.85],
    glassRimGoldBottom: [56, 189, 248, 0.40],
    glassGlowGold: [186, 230, 253, 0.42],
    accentPrimary: [10, 102, 130],
    accentPrimaryHover: [8, 82, 106],
    accentPrimarySoft: [14, 116, 144, 0.14],
    accentPrimaryBorder: [14, 116, 144, 0.36],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [2, 112, 178],
    accentGoldSoft: [56, 189, 248, 0.15],
    accentGoldBorder: [56, 189, 248, 0.36],
    washTeal: [125, 211, 252, 0.28],
    washGold: [255, 255, 255, 0.48],
    washRoyal: [147, 197, 253, 0.24],
    washViolet: [224, 242, 254, 0.32],
    cardGradA: [255, 255, 255, 0.56],
    cardGradB: [226, 246, 255, 0.42],
    cardGradC: [255, 255, 255, 0.52],
    iconGradA: [255, 255, 255, 0.68],
    iconGradB: [220, 242, 255, 0.48],
    chipGradA: [255, 255, 255, 0.60],
    chipGradB: [219, 240, 255, 0.46],
    flameGradA: [255, 255, 255, 0.58],
    flameGradB: [186, 230, 253, 0.34],
    kbdShellRgb: [236, 248, 255],
    kbdKeyBg: [255, 255, 255, 0.52],
    kbdFnBg: [214, 236, 252, 0.58],
    kbdAccent: [10, 102, 130, 0.94],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [255, 255, 255, 0.86],
    kbdText: [7, 22, 42],
  },
  'crystal-frost': {
    id: 'crystal-frost',
    titleEn: 'Crystal Frost Glass',
    titleBn: 'ক্রিস্টাল গ্লাস (লাইট)',
    subtitleBn: 'অ্যাপের মূল সাদা ফ্রস্টেড গ্লাস থিম',
    badgeText: 'App Light',
    previewGradient: 'linear-gradient(135deg, rgba(255,255,255,0.92), rgba(219,234,254,0.82))',
    isDark: false,
    isWaterMirror: false,
    canvas: [233, 238, 247],
    surface: [255, 255, 255, 0.66],
    surfaceSolid: [255, 255, 255],
    surfaceAlt: [235, 241, 252, 0.68],
    surfaceSoft: [235, 240, 248, 0.78],
    elevated: [255, 255, 255, 0.84],
    glass: [255, 255, 255, 0.64],
    textPrimary: [11, 18, 32],
    textSecondary: [51, 65, 85],
    textMuted: [71, 85, 105],
    borderSubtle: [255, 255, 255, 0.78],
    borderStrong: [15, 23, 42, 0.20],
    glassHighlight: [255, 255, 255, 0.96],
    glassRimBottom: [15, 23, 42, 0.12],
    glassBorderGold: [217, 165, 32, 0.36],
    glassRimGoldBottom: [202, 138, 4, 0.38],
    glassGlowGold: [234, 179, 8, 0.24],
    accentPrimary: [23, 98, 96],
    accentPrimaryHover: [17, 78, 76],
    accentPrimarySoft: [31, 110, 108, 0.12],
    accentPrimaryBorder: [31, 110, 108, 0.32],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [148, 108, 36],
    accentGoldSoft: [167, 130, 63, 0.12],
    accentGoldBorder: [167, 130, 63, 0.32],
    washTeal: [31, 110, 108, 0.18],
    washGold: [217, 165, 32, 0.18],
    washRoyal: [56, 102, 184, 0.14],
    washViolet: [124, 58, 237, 0.08],
    cardGradA: [255, 255, 255, 0.88],
    cardGradB: [246, 249, 255, 0.80],
    cardGradC: [254, 249, 232, 0.86],
    iconGradA: [255, 255, 255, 0.90],
    iconGradB: [244, 247, 255, 0.78],
    chipGradA: [255, 255, 255, 0.84],
    chipGradB: [242, 246, 254, 0.74],
    flameGradA: [255, 255, 255, 0.78],
    flameGradB: [249, 115, 22, 0.08],
    kbdShellRgb: [241, 246, 255],
    kbdKeyBg: [255, 255, 255, 0.78],
    kbdFnBg: [218, 228, 246, 0.76],
    kbdAccent: [23, 98, 96, 0.92],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [255, 255, 255, 0.48],
    kbdText: [11, 18, 32],
  },
  'aurora-ice': {
    id: 'aurora-ice',
    titleEn: 'Aurora Sapphire Glass',
    titleBn: 'অরোরা ব্লু গ্লাস',
    subtitleBn: 'গভীর স্যাফায়ার নীল ও সায়ান অরোরা গ্লাস',
    badgeText: 'Aurora',
    previewGradient: 'linear-gradient(135deg, rgba(14,165,233,0.68), rgba(67,56,202,0.82))',
    isDark: true,
    isWaterMirror: false,
    canvas: [9, 20, 42],
    surface: [16, 33, 66, 0.84],
    surfaceSolid: [15, 30, 60],
    surfaceAlt: [24, 48, 92, 0.78],
    surfaceSoft: [20, 40, 78, 0.82],
    elevated: [18, 36, 72, 0.90],
    glass: [14, 29, 58, 0.82],
    textPrimary: [244, 250, 255],
    textSecondary: [186, 224, 250],
    textMuted: [140, 184, 224],
    borderSubtle: [125, 211, 252, 0.24],
    borderStrong: [125, 211, 252, 0.40],
    glassHighlight: [186, 230, 253, 0.26],
    glassRimBottom: [3, 12, 30, 0.58],
    glassBorderGold: [56, 189, 248, 0.34],
    glassRimGoldBottom: [14, 165, 233, 0.44],
    glassGlowGold: [56, 189, 248, 0.24],
    accentPrimary: [14, 165, 233],
    accentPrimaryHover: [56, 189, 248],
    accentPrimarySoft: [14, 165, 233, 0.20],
    accentPrimaryBorder: [56, 189, 248, 0.44],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [125, 211, 252],
    accentGoldSoft: [56, 189, 248, 0.16],
    accentGoldBorder: [125, 211, 252, 0.36],
    washTeal: [14, 165, 233, 0.26],
    washGold: [99, 102, 241, 0.22],
    washRoyal: [37, 99, 235, 0.26],
    washViolet: [139, 92, 246, 0.18],
    cardGradA: [22, 44, 86, 0.88],
    cardGradB: [14, 28, 58, 0.86],
    cardGradC: [26, 42, 88, 0.88],
    iconGradA: [28, 56, 108, 0.86],
    iconGradB: [14, 30, 62, 0.84],
    chipGradA: [24, 50, 96, 0.86],
    chipGradB: [15, 32, 66, 0.82],
    flameGradA: [24, 48, 92, 0.82],
    flameGradB: [14, 165, 233, 0.16],
    kbdShellRgb: [14, 27, 51],
    kbdKeyBg: [186, 230, 253, 0.16],
    kbdFnBg: [30, 58, 138, 0.42],
    kbdAccent: [2, 132, 199, 0.94],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [125, 211, 252, 0.46],
    kbdText: [244, 250, 255],
  },
  'emerald-glass': {
    id: 'emerald-glass',
    titleEn: 'Motherland Emerald Glass',
    titleBn: 'মাদারল্যান্ড এমারেল্ড',
    subtitleBn: 'সবুজ এমারেল্ড ও সোনালি আভার রয়্যাল গ্লাস',
    badgeText: 'Motherland',
    previewGradient: 'linear-gradient(135deg, rgba(16,185,129,0.72), rgba(6,78,59,0.92))',
    isDark: true,
    isWaterMirror: false,
    canvas: [7, 26, 23],
    surface: [13, 40, 35, 0.86],
    surfaceSolid: [12, 36, 31],
    surfaceAlt: [20, 58, 50, 0.80],
    surfaceSoft: [17, 48, 42, 0.82],
    elevated: [15, 45, 39, 0.90],
    glass: [11, 34, 30, 0.84],
    textPrimary: [240, 253, 248],
    textSecondary: [180, 232, 210],
    textMuted: [134, 194, 170],
    borderSubtle: [110, 231, 183, 0.22],
    borderStrong: [110, 231, 183, 0.36],
    glassHighlight: [167, 243, 208, 0.22],
    glassRimBottom: [3, 18, 15, 0.58],
    glassBorderGold: [16, 185, 129, 0.34],
    glassRimGoldBottom: [52, 211, 153, 0.40],
    glassGlowGold: [16, 185, 129, 0.22],
    accentPrimary: [16, 185, 129],
    accentPrimaryHover: [52, 211, 153],
    accentPrimarySoft: [16, 185, 129, 0.18],
    accentPrimaryBorder: [52, 211, 153, 0.42],
    accentPrimaryContrast: [4, 38, 18],
    accentGold: [226, 189, 102],
    accentGoldSoft: [226, 189, 102, 0.16],
    accentGoldBorder: [226, 189, 102, 0.36],
    washTeal: [16, 185, 129, 0.26],
    washGold: [234, 179, 8, 0.14],
    washRoyal: [13, 148, 136, 0.22],
    washViolet: [5, 150, 105, 0.14],
    cardGradA: [18, 52, 46, 0.90],
    cardGradB: [12, 35, 31, 0.88],
    cardGradC: [22, 54, 42, 0.90],
    iconGradA: [22, 64, 56, 0.86],
    iconGradB: [12, 36, 31, 0.84],
    chipGradA: [20, 56, 48, 0.86],
    chipGradB: [13, 38, 33, 0.82],
    flameGradA: [20, 54, 46, 0.82],
    flameGradB: [16, 185, 129, 0.14],
    kbdShellRgb: [12, 33, 30],
    kbdKeyBg: [167, 243, 208, 0.15],
    kbdFnBg: [6, 78, 59, 0.48],
    kbdAccent: [16, 185, 129, 0.94],
    kbdAccentText: [4, 38, 18],
    kbdBorder: [110, 231, 183, 0.42],
    kbdText: [240, 253, 248],
  },
  'smoked-obsidian': {
    id: 'smoked-obsidian',
    titleEn: 'Smoked Obsidian Glass',
    titleBn: 'স্মোকড ব্ল্যাক (ডার্ক)',
    subtitleBn: 'অ্যাপের মূল চারকোল ডার্ক গ্লাস থিম',
    badgeText: 'App Dark',
    previewGradient: 'linear-gradient(135deg, rgba(15,23,42,0.95), rgba(30,41,59,0.86))',
    isDark: true,
    isWaterMirror: false,
    canvas: [11, 15, 23],
    surface: [22, 29, 46, 0.86],
    surfaceSolid: [22, 28, 41],
    surfaceAlt: [34, 43, 64, 0.80],
    surfaceSoft: [34, 43, 64, 0.80],
    elevated: [24, 30, 48, 0.88],
    glass: [18, 24, 38, 0.82],
    textPrimary: [245, 247, 250],
    textSecondary: [180, 192, 212],
    textMuted: [140, 154, 176],
    borderSubtle: [255, 255, 255, 0.18],
    borderStrong: [255, 255, 255, 0.30],
    glassHighlight: [255, 255, 255, 0.18],
    glassRimBottom: [0, 0, 0, 0.55],
    glassBorderGold: [250, 204, 21, 0.28],
    glassRimGoldBottom: [250, 204, 21, 0.40],
    glassGlowGold: [250, 204, 21, 0.20],
    accentPrimary: [43, 148, 144],
    accentPrimaryHover: [56, 170, 165],
    accentPrimarySoft: [43, 138, 134, 0.20],
    accentPrimaryBorder: [43, 138, 134, 0.42],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [220, 184, 118],
    accentGoldSoft: [208, 175, 114, 0.16],
    accentGoldBorder: [208, 175, 114, 0.36],
    washTeal: [43, 138, 134, 0.23],
    washGold: [250, 204, 21, 0.16],
    washRoyal: [56, 104, 184, 0.23],
    washViolet: [139, 92, 246, 0.11],
    cardGradA: [30, 39, 62, 0.90],
    cardGradB: [20, 26, 44, 0.88],
    cardGradC: [33, 34, 44, 0.90],
    iconGradA: [38, 48, 74, 0.86],
    iconGradB: [20, 26, 44, 0.84],
    chipGradA: [32, 41, 64, 0.86],
    chipGradB: [18, 24, 40, 0.82],
    flameGradA: [34, 42, 64, 0.80],
    flameGradB: [249, 115, 22, 0.10],
    kbdShellRgb: [9, 13, 22],
    kbdKeyBg: [255, 255, 255, 0.13],
    kbdFnBg: [255, 255, 255, 0.08],
    kbdAccent: [217, 165, 32, 0.94],
    kbdAccentText: [11, 15, 23],
    kbdBorder: [255, 255, 255, 0.20],
    kbdText: [248, 250, 252],
  },
  'golden-flame': {
    id: 'golden-flame',
    titleEn: 'Golden Flame Glass',
    titleBn: 'গোল্ডেন ফ্লেম গ্লাস',
    subtitleBn: 'সোনালি ও ফ্লেম অ্যাম্বার লাক্সারি গ্লাস',
    badgeText: 'Flame Gold',
    previewGradient: 'linear-gradient(135deg, rgba(245,158,11,0.72), rgba(92,40,12,0.92))',
    isDark: true,
    isWaterMirror: false,
    canvas: [20, 14, 10],
    surface: [38, 27, 18, 0.86],
    surfaceSolid: [33, 23, 15],
    surfaceAlt: [54, 38, 24, 0.80],
    surfaceSoft: [46, 33, 21, 0.80],
    elevated: [42, 30, 19, 0.90],
    glass: [32, 23, 15, 0.82],
    textPrimary: [255, 250, 238],
    textSecondary: [236, 212, 172],
    textMuted: [192, 164, 124],
    borderSubtle: [251, 191, 36, 0.24],
    borderStrong: [251, 191, 36, 0.38],
    glassHighlight: [254, 243, 199, 0.22],
    glassRimBottom: [12, 7, 3, 0.60],
    glassBorderGold: [245, 158, 11, 0.38],
    glassRimGoldBottom: [217, 119, 6, 0.46],
    glassGlowGold: [245, 158, 11, 0.25],
    accentPrimary: [245, 158, 11],
    accentPrimaryHover: [251, 191, 36],
    accentPrimarySoft: [245, 158, 11, 0.20],
    accentPrimaryBorder: [251, 191, 36, 0.44],
    accentPrimaryContrast: [24, 16, 4],
    accentGold: [251, 191, 36],
    accentGoldSoft: [251, 191, 36, 0.16],
    accentGoldBorder: [251, 191, 36, 0.40],
    washTeal: [217, 119, 6, 0.22],
    washGold: [250, 204, 21, 0.20],
    washRoyal: [180, 83, 9, 0.20],
    washViolet: [234, 88, 12, 0.12],
    cardGradA: [46, 33, 22, 0.90],
    cardGradB: [30, 21, 14, 0.88],
    cardGradC: [52, 34, 18, 0.90],
    iconGradA: [58, 41, 25, 0.86],
    iconGradB: [32, 22, 14, 0.84],
    chipGradA: [50, 36, 22, 0.86],
    chipGradB: [32, 22, 14, 0.82],
    flameGradA: [52, 36, 22, 0.82],
    flameGradB: [245, 158, 11, 0.18],
    kbdShellRgb: [24, 18, 11],
    kbdKeyBg: [254, 243, 199, 0.14],
    kbdFnBg: [146, 64, 14, 0.34],
    kbdAccent: [245, 158, 11, 0.95],
    kbdAccentText: [24, 16, 4],
    kbdBorder: [251, 191, 36, 0.44],
    kbdText: [255, 251, 235],
  },
  'youtube-dark': {
    id: 'youtube-dark',
    titleEn: 'YouTube Cinema Dark',
    titleBn: 'ইউটিউব ডার্ক (লাল-কালো)',
    subtitleBn: 'ইউটিউব থিম: গভীর সিনেমা ব্ল্যাক ও ক্রিমসন রেড',
    badgeText: 'YouTube Dark',
    previewGradient: 'linear-gradient(135deg, #0F0F0F 0%, #3F0A14 55%, #FF0033 100%)',
    isDark: true,
    isWaterMirror: false,
    canvas: [15, 15, 17],
    surface: [28, 28, 32, 0.88],
    surfaceSolid: [27, 27, 30],
    surfaceAlt: [42, 42, 48, 0.82],
    surfaceSoft: [38, 38, 44, 0.82],
    elevated: [34, 34, 39, 0.92],
    glass: [24, 24, 28, 0.86],
    textPrimary: [255, 255, 255],
    textSecondary: [204, 206, 214],
    textMuted: [156, 160, 172],
    borderSubtle: [255, 255, 255, 0.16],
    borderStrong: [255, 72, 100, 0.36],
    glassHighlight: [255, 255, 255, 0.18],
    glassRimBottom: [0, 0, 0, 0.62],
    glassBorderGold: [255, 40, 72, 0.34],
    glassRimGoldBottom: [255, 0, 51, 0.44],
    glassGlowGold: [255, 0, 51, 0.22],
    accentPrimary: [255, 0, 51],
    accentPrimaryHover: [255, 46, 85],
    accentPrimarySoft: [255, 0, 51, 0.18],
    accentPrimaryBorder: [255, 56, 92, 0.46],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [255, 118, 138],
    accentGoldSoft: [255, 0, 51, 0.15],
    accentGoldBorder: [255, 82, 110, 0.36],
    washTeal: [255, 0, 51, 0.18],
    washGold: [220, 38, 38, 0.14],
    washRoyal: [88, 28, 45, 0.24],
    washViolet: [24, 24, 32, 0.28],
    cardGradA: [36, 36, 40, 0.92],
    cardGradB: [22, 22, 26, 0.90],
    cardGradC: [44, 24, 30, 0.92],
    iconGradA: [48, 48, 54, 0.88],
    iconGradB: [26, 26, 30, 0.86],
    chipGradA: [40, 40, 46, 0.88],
    chipGradB: [24, 24, 28, 0.84],
    flameGradA: [42, 34, 38, 0.84],
    flameGradB: [255, 0, 51, 0.14],
    kbdShellRgb: [15, 15, 17],
    kbdKeyBg: [255, 255, 255, 0.13],
    kbdFnBg: [255, 0, 51, 0.18],
    kbdAccent: [255, 0, 51, 0.94],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [255, 80, 100, 0.38],
    kbdText: [255, 255, 255],
  },
  'youtube-light': {
    id: 'youtube-light',
    titleEn: 'YouTube Crisp Light',
    titleBn: 'ইউটিউব লাইট (সাদা-লাল)',
    subtitleBn: 'ইউটিউব লাইট থিম: পরিষ্কার সাদা ও ব্রাইট রেড',
    badgeText: 'YouTube Light',
    previewGradient: 'linear-gradient(135deg, #FFFFFF 0%, #FEE2E2 65%, #FF0000 100%)',
    isDark: false,
    isWaterMirror: false,
    canvas: [249, 249, 250],
    surface: [255, 255, 255, 0.88],
    surfaceSolid: [255, 255, 255],
    surfaceAlt: [243, 244, 246, 0.88],
    surfaceSoft: [242, 242, 245, 0.88],
    elevated: [255, 255, 255, 0.94],
    glass: [255, 255, 255, 0.82],
    textPrimary: [15, 15, 15],
    textSecondary: [64, 64, 72],
    textMuted: [96, 96, 106],
    borderSubtle: [228, 228, 234, 0.92],
    borderStrong: [220, 0, 0, 0.24],
    glassHighlight: [255, 255, 255, 0.98],
    glassRimBottom: [15, 23, 42, 0.12],
    glassBorderGold: [239, 68, 68, 0.26],
    glassRimGoldBottom: [220, 38, 38, 0.30],
    glassGlowGold: [248, 113, 113, 0.20],
    accentPrimary: [215, 0, 0],
    accentPrimaryHover: [185, 0, 0],
    accentPrimarySoft: [220, 0, 0, 0.10],
    accentPrimaryBorder: [220, 0, 0, 0.30],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [200, 30, 30],
    accentGoldSoft: [239, 68, 68, 0.12],
    accentGoldBorder: [239, 68, 68, 0.30],
    washTeal: [254, 202, 202, 0.34],
    washGold: [255, 255, 255, 0.50],
    washRoyal: [226, 232, 240, 0.28],
    washViolet: [254, 226, 226, 0.28],
    cardGradA: [255, 255, 255, 0.94],
    cardGradB: [250, 250, 252, 0.90],
    cardGradC: [255, 245, 245, 0.92],
    iconGradA: [255, 255, 255, 0.94],
    iconGradB: [244, 244, 247, 0.86],
    chipGradA: [255, 255, 255, 0.90],
    chipGradB: [243, 243, 246, 0.84],
    flameGradA: [255, 255, 255, 0.88],
    flameGradB: [254, 226, 226, 0.26],
    kbdShellRgb: [249, 249, 251],
    kbdKeyBg: [255, 255, 255, 0.92],
    kbdFnBg: [241, 232, 234, 0.88],
    kbdAccent: [215, 0, 0, 0.94],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [239, 68, 68, 0.28],
    kbdText: [15, 15, 15],
  },
  'facebook-blue': {
    id: 'facebook-blue',
    titleEn: 'Facebook Classic Blue',
    titleBn: 'ফেসবুক ব্লু (ক্লাসিক)',
    subtitleBn: 'ফেসবুক লাইট থিম: নীল অ্যাকসেন্ট ও ক্লিন হোয়াইট',
    badgeText: 'Facebook Blue',
    previewGradient: 'linear-gradient(135deg, #F0F2F5 0%, #DBEAFE 48%, #1877F2 100%)',
    isDark: false,
    isWaterMirror: false,
    canvas: [240, 242, 245],
    surface: [255, 255, 255, 0.90],
    surfaceSolid: [255, 255, 255],
    surfaceAlt: [230, 238, 250, 0.84],
    surfaceSoft: [235, 240, 248, 0.88],
    elevated: [255, 255, 255, 0.95],
    glass: [255, 255, 255, 0.85],
    textPrimary: [10, 22, 42],
    textSecondary: [56, 72, 96],
    textMuted: [84, 100, 124],
    borderSubtle: [208, 222, 244, 0.92],
    borderStrong: [24, 119, 242, 0.28],
    glassHighlight: [255, 255, 255, 0.98],
    glassRimBottom: [24, 119, 242, 0.14],
    glassBorderGold: [59, 130, 246, 0.30],
    glassRimGoldBottom: [24, 119, 242, 0.34],
    glassGlowGold: [59, 130, 246, 0.20],
    accentPrimary: [24, 119, 242],
    accentPrimaryHover: [16, 98, 212],
    accentPrimarySoft: [24, 119, 242, 0.12],
    accentPrimaryBorder: [24, 119, 242, 0.34],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [24, 119, 242],
    accentGoldSoft: [59, 130, 246, 0.12],
    accentGoldBorder: [59, 130, 246, 0.32],
    washTeal: [147, 197, 253, 0.32],
    washGold: [255, 255, 255, 0.48],
    washRoyal: [191, 219, 254, 0.34],
    washViolet: [219, 234, 254, 0.28],
    cardGradA: [255, 255, 255, 0.94],
    cardGradB: [245, 249, 255, 0.90],
    cardGradC: [238, 245, 255, 0.92],
    iconGradA: [255, 255, 255, 0.94],
    iconGradB: [235, 243, 255, 0.86],
    chipGradA: [255, 255, 255, 0.92],
    chipGradB: [232, 241, 254, 0.84],
    flameGradA: [255, 255, 255, 0.90],
    flameGradB: [219, 234, 254, 0.28],
    kbdShellRgb: [240, 244, 252],
    kbdKeyBg: [255, 255, 255, 0.92],
    kbdFnBg: [214, 228, 248, 0.88],
    kbdAccent: [24, 119, 242, 0.95],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [24, 119, 242, 0.30],
    kbdText: [10, 22, 42],
  },
  'facebook-dark': {
    id: 'facebook-dark',
    titleEn: 'Facebook Midnight Dark',
    titleBn: 'ফেসবুক ডার্ক (মিডনাইট)',
    subtitleBn: 'ফেসবুক ডার্ক মোড: চারকোল ও ইলেকট্রিক ব্লু',
    badgeText: 'FB Dark',
    previewGradient: 'linear-gradient(135deg, #18191A 0%, #1E293B 55%, #2D88FF 100%)',
    isDark: true,
    isWaterMirror: false,
    canvas: [24, 25, 26],
    surface: [36, 37, 40, 0.90],
    surfaceSolid: [36, 37, 40],
    surfaceAlt: [52, 54, 60, 0.84],
    surfaceSoft: [48, 50, 56, 0.84],
    elevated: [40, 42, 46, 0.92],
    glass: [32, 34, 38, 0.86],
    textPrimary: [243, 245, 248],
    textSecondary: [190, 200, 216],
    textMuted: [148, 158, 174],
    borderSubtle: [255, 255, 255, 0.16],
    borderStrong: [45, 136, 255, 0.36],
    glassHighlight: [255, 255, 255, 0.18],
    glassRimBottom: [0, 0, 0, 0.60],
    glassBorderGold: [45, 136, 255, 0.34],
    glassRimGoldBottom: [45, 136, 255, 0.42],
    glassGlowGold: [45, 136, 255, 0.22],
    accentPrimary: [45, 136, 255],
    accentPrimaryHover: [80, 156, 255],
    accentPrimarySoft: [45, 136, 255, 0.20],
    accentPrimaryBorder: [96, 165, 250, 0.44],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [120, 182, 255],
    accentGoldSoft: [45, 136, 255, 0.16],
    accentGoldBorder: [96, 165, 250, 0.36],
    washTeal: [45, 136, 255, 0.18],
    washGold: [59, 130, 246, 0.14],
    washRoyal: [30, 64, 175, 0.22],
    washViolet: [36, 37, 42, 0.24],
    cardGradA: [42, 44, 50, 0.92],
    cardGradB: [30, 32, 36, 0.90],
    cardGradC: [36, 44, 62, 0.92],
    iconGradA: [50, 52, 60, 0.88],
    iconGradB: [32, 34, 40, 0.86],
    chipGradA: [44, 46, 54, 0.88],
    chipGradB: [30, 32, 38, 0.84],
    flameGradA: [44, 46, 54, 0.84],
    flameGradB: [45, 136, 255, 0.14],
    kbdShellRgb: [24, 25, 28],
    kbdKeyBg: [255, 255, 255, 0.14],
    kbdFnBg: [45, 136, 255, 0.20],
    kbdAccent: [45, 136, 255, 0.94],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [96, 165, 250, 0.36],
    kbdText: [243, 244, 246],
  },
  'tiktok-dark': {
    id: 'tiktok-dark',
    titleEn: 'TikTok Neon Obsidian',
    titleBn: 'টিকটক ডার্ক (নিয়ন)',
    subtitleBn: 'টিকটক ডার্ক: সায়ান নিয়ন ও রোজ পিঙ্ক গ্লো',
    badgeText: 'TikTok Neon',
    previewGradient: 'linear-gradient(135deg, #07080D 0%, #25F4EE 52%, #FE2C55 100%)',
    isDark: true,
    isWaterMirror: false,
    canvas: [8, 10, 16],
    surface: [18, 22, 34, 0.88],
    surfaceSolid: [18, 21, 32],
    surfaceAlt: [30, 36, 54, 0.84],
    surfaceSoft: [26, 31, 46, 0.84],
    elevated: [22, 26, 40, 0.92],
    glass: [16, 20, 30, 0.86],
    textPrimary: [255, 255, 255],
    textSecondary: [198, 214, 232],
    textMuted: [148, 168, 192],
    borderSubtle: [37, 244, 238, 0.22],
    borderStrong: [254, 44, 85, 0.40],
    glassHighlight: [255, 255, 255, 0.20],
    glassRimBottom: [0, 0, 0, 0.65],
    glassBorderGold: [37, 244, 238, 0.36],
    glassRimGoldBottom: [254, 44, 85, 0.46],
    glassGlowGold: [37, 244, 238, 0.24],
    accentPrimary: [254, 44, 85],
    accentPrimaryHover: [255, 76, 112],
    accentPrimarySoft: [254, 44, 85, 0.20],
    accentPrimaryBorder: [254, 44, 85, 0.46],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [37, 244, 238],
    accentGoldSoft: [37, 244, 238, 0.16],
    accentGoldBorder: [37, 244, 238, 0.38],
    washTeal: [37, 244, 238, 0.20],
    washGold: [254, 44, 85, 0.18],
    washRoyal: [14, 116, 144, 0.20],
    washViolet: [254, 44, 85, 0.14],
    cardGradA: [24, 28, 44, 0.92],
    cardGradB: [14, 17, 26, 0.90],
    cardGradC: [34, 20, 34, 0.92],
    iconGradA: [32, 38, 56, 0.88],
    iconGradB: [16, 20, 30, 0.86],
    chipGradA: [26, 32, 48, 0.88],
    chipGradB: [16, 20, 30, 0.84],
    flameGradA: [26, 30, 44, 0.84],
    flameGradB: [254, 44, 85, 0.16],
    kbdShellRgb: [10, 12, 18],
    kbdKeyBg: [255, 255, 255, 0.13],
    kbdFnBg: [37, 244, 238, 0.16],
    kbdAccent: [254, 44, 85, 0.95],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [37, 244, 238, 0.40],
    kbdText: [255, 255, 255],
  },
  'tiktok-light': {
    id: 'tiktok-light',
    titleEn: 'TikTok Bright Studio',
    titleBn: 'টিকটক লাইট (স্টুডিও)',
    subtitleBn: 'টিকটক লাইট: ব্রাইট হোয়াইট, সায়ান ও পিঙ্ক',
    badgeText: 'TikTok Light',
    previewGradient: 'linear-gradient(135deg, #FFFFFF 0%, #CCFBF1 50%, #FFE4E6 100%)',
    isDark: false,
    isWaterMirror: false,
    canvas: [248, 251, 254],
    surface: [255, 255, 255, 0.90],
    surfaceSolid: [255, 255, 255],
    surfaceAlt: [236, 252, 250, 0.82],
    surfaceSoft: [242, 248, 252, 0.86],
    elevated: [255, 255, 255, 0.95],
    glass: [255, 255, 255, 0.84],
    textPrimary: [12, 18, 30],
    textSecondary: [54, 68, 86],
    textMuted: [82, 98, 118],
    borderSubtle: [208, 236, 240, 0.92],
    borderStrong: [225, 29, 72, 0.28],
    glassHighlight: [255, 255, 255, 0.98],
    glassRimBottom: [13, 148, 136, 0.14],
    glassBorderGold: [244, 63, 94, 0.30],
    glassRimGoldBottom: [20, 184, 166, 0.36],
    glassGlowGold: [45, 212, 191, 0.24],
    accentPrimary: [225, 29, 72],
    accentPrimaryHover: [190, 18, 60],
    accentPrimarySoft: [225, 29, 72, 0.11],
    accentPrimaryBorder: [225, 29, 72, 0.34],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [13, 148, 136],
    accentGoldSoft: [20, 184, 166, 0.14],
    accentGoldBorder: [20, 184, 166, 0.34],
    washTeal: [153, 246, 228, 0.34],
    washGold: [254, 205, 211, 0.34],
    washRoyal: [207, 250, 254, 0.32],
    washViolet: [255, 228, 230, 0.28],
    cardGradA: [255, 255, 255, 0.94],
    cardGradB: [244, 253, 252, 0.88],
    cardGradC: [255, 245, 247, 0.92],
    iconGradA: [255, 255, 255, 0.94],
    iconGradB: [238, 252, 250, 0.86],
    chipGradA: [255, 255, 255, 0.90],
    chipGradB: [240, 252, 250, 0.84],
    flameGradA: [255, 255, 255, 0.90],
    flameGradB: [255, 228, 230, 0.28],
    kbdShellRgb: [250, 252, 255],
    kbdKeyBg: [255, 255, 255, 0.92],
    kbdFnBg: [226, 248, 247, 0.88],
    kbdAccent: [225, 29, 72, 0.94],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [254, 44, 85, 0.30],
    kbdText: [12, 18, 30],
  },
  'instagram-sunset': {
    id: 'instagram-sunset',
    titleEn: 'Instagram Sunset Rose',
    titleBn: 'ইনস্টাগ্রাম ডার্ক (রোজ)',
    subtitleBn: 'ইনস্টাগ্রাম ডার্ক: সানসেট অ্যাম্বার ও ম্যাজেন্টা রোজ',
    badgeText: 'IG Sunset',
    previewGradient: 'linear-gradient(135deg, #2D0B3A 0%, #DD2A7B 58%, #F58529 100%)',
    isDark: true,
    isWaterMirror: false,
    canvas: [22, 9, 28],
    surface: [40, 16, 48, 0.86],
    surfaceSolid: [36, 14, 44],
    surfaceAlt: [58, 24, 68, 0.80],
    surfaceSoft: [48, 20, 58, 0.82],
    elevated: [46, 18, 54, 0.90],
    glass: [34, 13, 42, 0.84],
    textPrimary: [255, 245, 252],
    textSecondary: [238, 198, 224],
    textMuted: [196, 148, 182],
    borderSubtle: [244, 114, 182, 0.24],
    borderStrong: [244, 114, 182, 0.40],
    glassHighlight: [255, 228, 242, 0.22],
    glassRimBottom: [12, 4, 16, 0.62],
    glassBorderGold: [244, 114, 182, 0.36],
    glassRimGoldBottom: [245, 133, 41, 0.44],
    glassGlowGold: [221, 42, 123, 0.26],
    accentPrimary: [221, 42, 123],
    accentPrimaryHover: [244, 72, 148],
    accentPrimarySoft: [221, 42, 123, 0.20],
    accentPrimaryBorder: [244, 114, 182, 0.46],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [245, 166, 76],
    accentGoldSoft: [245, 133, 41, 0.16],
    accentGoldBorder: [245, 166, 76, 0.38],
    washTeal: [221, 42, 123, 0.24],
    washGold: [245, 133, 41, 0.20],
    washRoyal: [129, 52, 175, 0.24],
    washViolet: [193, 53, 132, 0.18],
    cardGradA: [50, 20, 60, 0.90],
    cardGradB: [32, 12, 38, 0.88],
    cardGradC: [56, 22, 44, 0.90],
    iconGradA: [62, 26, 72, 0.88],
    iconGradB: [34, 14, 42, 0.86],
    chipGradA: [54, 22, 64, 0.86],
    chipGradB: [34, 14, 42, 0.82],
    flameGradA: [54, 22, 64, 0.84],
    flameGradB: [245, 133, 41, 0.18],
    kbdShellRgb: [22, 9, 28],
    kbdKeyBg: [255, 228, 242, 0.14],
    kbdFnBg: [221, 42, 123, 0.24],
    kbdAccent: [221, 42, 123, 0.95],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [244, 114, 182, 0.40],
    kbdText: [255, 245, 250],
  },
  'instagram-light': {
    id: 'instagram-light',
    titleEn: 'Instagram Pearl Blush',
    titleBn: 'ইনস্টাগ্রাম লাইট (পার্ল)',
    subtitleBn: 'ইনস্টাগ্রাম লাইট: পার্ল পিঙ্ক ও গোল্ডেন আভা',
    badgeText: 'IG Pearl',
    previewGradient: 'linear-gradient(135deg, #FFF5F8 0%, #FDE68A 48%, #F472B6 100%)',
    isDark: false,
    isWaterMirror: false,
    canvas: [255, 246, 250],
    surface: [255, 255, 255, 0.88],
    surfaceSolid: [255, 255, 255],
    surfaceAlt: [252, 236, 244, 0.82],
    surfaceSoft: [253, 240, 247, 0.86],
    elevated: [255, 255, 255, 0.94],
    glass: [255, 255, 255, 0.82],
    textPrimary: [30, 11, 26],
    textSecondary: [82, 42, 72],
    textMuted: [110, 68, 98],
    borderSubtle: [249, 212, 232, 0.92],
    borderStrong: [219, 39, 119, 0.28],
    glassHighlight: [255, 255, 255, 0.98],
    glassRimBottom: [219, 39, 119, 0.14],
    glassBorderGold: [244, 114, 182, 0.34],
    glassRimGoldBottom: [236, 72, 153, 0.38],
    glassGlowGold: [249, 168, 212, 0.28],
    accentPrimary: [210, 28, 108],
    accentPrimaryHover: [182, 20, 92],
    accentPrimarySoft: [219, 39, 119, 0.12],
    accentPrimaryBorder: [219, 39, 119, 0.34],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [180, 96, 18],
    accentGoldSoft: [251, 191, 36, 0.16],
    accentGoldBorder: [245, 158, 11, 0.36],
    washTeal: [251, 207, 232, 0.38],
    washGold: [254, 240, 138, 0.32],
    washRoyal: [244, 114, 182, 0.20],
    washViolet: [245, 208, 254, 0.32],
    cardGradA: [255, 255, 255, 0.94],
    cardGradB: [255, 245, 250, 0.90],
    cardGradC: [255, 248, 236, 0.92],
    iconGradA: [255, 255, 255, 0.94],
    iconGradB: [254, 238, 246, 0.86],
    chipGradA: [255, 255, 255, 0.90],
    chipGradB: [253, 236, 245, 0.84],
    flameGradA: [255, 255, 255, 0.90],
    flameGradB: [253, 230, 138, 0.28],
    kbdShellRgb: [255, 246, 250],
    kbdKeyBg: [255, 255, 255, 0.92],
    kbdFnBg: [252, 231, 243, 0.88],
    kbdAccent: [210, 28, 108, 0.95],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [236, 72, 153, 0.32],
    kbdText: [30, 11, 26],
  },
  'bilibili-pink': {
    id: 'bilibili-pink',
    titleEn: 'Bilibili Pink Sky',
    titleBn: 'বিলিবিলি পিঙ্ক ও স্কাই',
    subtitleBn: 'বিলিবিলি থিম: মিষ্টি সাকুরা পিঙ্ক ও স্কাই ব্লু',
    badgeText: 'Bilibili',
    previewGradient: 'linear-gradient(135deg, #FFF0F5 0%, #FB7299 52%, #00A1D6 100%)',
    isDark: false,
    isWaterMirror: false,
    canvas: [254, 244, 248],
    surface: [255, 255, 255, 0.88],
    surfaceSolid: [255, 255, 255],
    surfaceAlt: [240, 248, 255, 0.84],
    surfaceSoft: [253, 238, 244, 0.86],
    elevated: [255, 255, 255, 0.94],
    glass: [255, 255, 255, 0.84],
    textPrimary: [26, 13, 20],
    textSecondary: [78, 46, 64],
    textMuted: [106, 72, 92],
    borderSubtle: [251, 182, 206, 0.72],
    borderStrong: [224, 62, 112, 0.30],
    glassHighlight: [255, 255, 255, 0.98],
    glassRimBottom: [0, 161, 214, 0.16],
    glassBorderGold: [251, 114, 153, 0.36],
    glassRimGoldBottom: [0, 161, 214, 0.34],
    glassGlowGold: [251, 114, 153, 0.24],
    accentPrimary: [216, 52, 102],
    accentPrimaryHover: [190, 38, 86],
    accentPrimarySoft: [251, 114, 153, 0.14],
    accentPrimaryBorder: [251, 114, 153, 0.38],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [0, 134, 180],
    accentGoldSoft: [0, 161, 214, 0.14],
    accentGoldBorder: [0, 161, 214, 0.34],
    washTeal: [186, 230, 253, 0.34],
    washGold: [251, 207, 232, 0.36],
    washRoyal: [125, 211, 252, 0.26],
    washViolet: [249, 168, 212, 0.28],
    cardGradA: [255, 255, 255, 0.94],
    cardGradB: [255, 245, 249, 0.90],
    cardGradC: [242, 250, 255, 0.92],
    iconGradA: [255, 255, 255, 0.94],
    iconGradB: [254, 236, 244, 0.86],
    chipGradA: [255, 255, 255, 0.90],
    chipGradB: [244, 250, 255, 0.84],
    flameGradA: [255, 255, 255, 0.90],
    flameGradB: [251, 182, 206, 0.26],
    kbdShellRgb: [255, 243, 248],
    kbdKeyBg: [255, 255, 255, 0.92],
    kbdFnBg: [252, 224, 236, 0.88],
    kbdAccent: [216, 52, 102, 0.95],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [251, 114, 153, 0.38],
    kbdText: [26, 13, 20],
  },
  'rednote-coral': {
    id: 'rednote-coral',
    titleEn: 'RedNote Coral Studio',
    titleBn: 'রেডনোট কোরাল ও ডুয়িন',
    subtitleBn: 'রেডনোট ও ডুয়িন থিম: কোরাল ক্রিমসন ও ফ্রেশ হোয়াইট',
    badgeText: 'RedNote',
    previewGradient: 'linear-gradient(135deg, #FFF5F5 0%, #FF2442 58%, #161823 100%)',
    isDark: false,
    isWaterMirror: false,
    canvas: [253, 246, 247],
    surface: [255, 255, 255, 0.90],
    surfaceSolid: [255, 255, 255],
    surfaceAlt: [254, 238, 240, 0.84],
    surfaceSoft: [254, 242, 244, 0.88],
    elevated: [255, 255, 255, 0.95],
    glass: [255, 255, 255, 0.84],
    textPrimary: [28, 9, 13],
    textSecondary: [82, 40, 48],
    textMuted: [110, 68, 76],
    borderSubtle: [254, 205, 211, 0.92],
    borderStrong: [225, 29, 58, 0.28],
    glassHighlight: [255, 255, 255, 0.98],
    glassRimBottom: [225, 29, 58, 0.14],
    glassBorderGold: [255, 36, 66, 0.32],
    glassRimGoldBottom: [225, 29, 58, 0.36],
    glassGlowGold: [253, 164, 175, 0.26],
    accentPrimary: [220, 24, 54],
    accentPrimaryHover: [190, 18, 44],
    accentPrimarySoft: [255, 36, 66, 0.11],
    accentPrimaryBorder: [255, 36, 66, 0.34],
    accentPrimaryContrast: [255, 255, 255],
    accentGold: [185, 28, 56],
    accentGoldSoft: [255, 36, 66, 0.12],
    accentGoldBorder: [255, 36, 66, 0.32],
    washTeal: [254, 205, 211, 0.34],
    washGold: [255, 241, 242, 0.44],
    washRoyal: [226, 232, 240, 0.24],
    washViolet: [254, 226, 226, 0.30],
    cardGradA: [255, 255, 255, 0.94],
    cardGradB: [255, 246, 247, 0.90],
    cardGradC: [255, 240, 242, 0.92],
    iconGradA: [255, 255, 255, 0.94],
    iconGradB: [254, 238, 240, 0.86],
    chipGradA: [255, 255, 255, 0.90],
    chipGradB: [254, 236, 238, 0.84],
    flameGradA: [255, 255, 255, 0.90],
    flameGradB: [254, 205, 211, 0.26],
    kbdShellRgb: [255, 246, 246],
    kbdKeyBg: [255, 255, 255, 0.92],
    kbdFnBg: [254, 226, 226, 0.88],
    kbdAccent: [220, 24, 54, 0.95],
    kbdAccentText: [255, 255, 255],
    kbdBorder: [255, 36, 66, 0.32],
    kbdText: [28, 9, 13],
  },
};

export const DISPLAY_COLOR_PREFS_STORAGE_KEY = 'motherland_display_color_prefs_v1';
export const DISPLAY_COLOR_PREFS_EVENT = 'ml:display-color-prefs-changed';

export function getAllUnifiedColorThemes(): UnifiedPaletteTokens[] {
  return UNIFIED_COLOR_ORDER.map((id) => UNIFIED_COLOR_PALETTES[id]);
}

function defaultPrefsFromLegacy(): DisplayColorPreferences {
  let legacyThemeDark = true;
  let keyboardSkin: GlassSkinId = 'smoked-obsidian';
  try {
    legacyThemeDark = localStorage.getItem('motherland_theme') !== 'light';
    keyboardSkin = loadGlassKeyboardSettings().skin;
  } catch {
    // ignore
  }
  const matched = UNIFIED_COLOR_PALETTES[keyboardSkin];
  const fallbackId: GlassSkinId =
    matched && matched.isDark === legacyThemeDark
      ? keyboardSkin
      : legacyThemeDark
      ? 'smoked-obsidian'
      : 'crystal-frost';
  return {
    mode: 'manual',
    manualThemeId: fallbackId,
    autoIntervalMinutes: 5,
    cycleStartMs: Date.now(),
  };
}

export function loadDisplayColorPrefs(): DisplayColorPreferences {
  const defaults = defaultPrefsFromLegacy();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(DISPLAY_COLOR_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DisplayColorPreferences>;
    const manualThemeId: GlassSkinId =
      parsed.manualThemeId && UNIFIED_COLOR_PALETTES[parsed.manualThemeId]
        ? parsed.manualThemeId
        : defaults.manualThemeId;
    const mode: DisplayColorMode = parsed.mode === 'auto' ? 'auto' : 'manual';
    const autoIntervalMinutes: AutoCycleIntervalMinutes =
      parsed.autoIntervalMinutes === 10 ? 10 : 5;
    const cycleStartMs =
      typeof parsed.cycleStartMs === 'number' && Number.isFinite(parsed.cycleStartMs)
        ? parsed.cycleStartMs
        : defaults.cycleStartMs;
    return {
      mode,
      manualThemeId,
      autoIntervalMinutes,
      cycleStartMs,
    };
  } catch {
    return defaults;
  }
}

export function saveDisplayColorPrefs(
  patch: Partial<DisplayColorPreferences>,
  options?: { syncKeyboardSkin?: boolean }
): DisplayColorPreferences {
  const current = loadDisplayColorPrefs();
  const next: DisplayColorPreferences = {
    ...current,
    ...patch,
  };
  try {
    localStorage.setItem(DISPLAY_COLOR_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }

  if (options?.syncKeyboardSkin !== false && next.mode === 'manual') {
    const currentKbd = loadGlassKeyboardSettings();
    if (currentKbd.skin !== next.manualThemeId) {
      saveGlassKeyboardSettings({ skin: next.manualThemeId });
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DISPLAY_COLOR_PREFS_EVENT, { detail: next }));
  }
  return next;
}

export function subscribeDisplayColorPrefs(
  listener: (prefs: DisplayColorPreferences) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (evt: Event) => {
    const detail = (evt as CustomEvent<DisplayColorPreferences>).detail;
    listener(detail || loadDisplayColorPrefs());
  };
  window.addEventListener(DISPLAY_COLOR_PREFS_EVENT, handler);
  return () => window.removeEventListener(DISPLAY_COLOR_PREFS_EVENT, handler);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}

function lerpRgba(a: RgbaTuple, b: RgbaTuple, t: number): RgbaTuple {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
    Number(lerp(a[3], b[3], t).toFixed(3)),
  ];
}

function toRgbCss(c: RgbTuple): string {
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function toHexCss(c: RgbTuple): string {
  return (
    '#' +
    c
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function toRgbaCss(c: RgbaTuple): string {
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${c[3]})`;
}

function smoothStep(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
}

function srgbToLinear(c: number): number {
  const v = Math.max(0, Math.min(255, c)) / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function wcagLuminance(rgb: RgbTuple): number {
  return (
    0.2126 * srgbToLinear(rgb[0]) +
    0.7152 * srgbToLinear(rgb[1]) +
    0.0722 * srgbToLinear(rgb[2])
  );
}

function wcagContrastRatio(a: RgbTuple, b: RgbTuple): number {
  const la = wcagLuminance(a);
  const lb = wcagLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function compositeOver(fg: RgbaTuple, bg: RgbTuple): RgbTuple {
  const a = Math.max(0, Math.min(1, fg[3]));
  return [
    Math.round(fg[0] * a + bg[0] * (1 - a)),
    Math.round(fg[1] * a + bg[1] * (1 - a)),
    Math.round(fg[2] * a + bg[2] * (1 - a)),
  ];
}

const CRISP_INK: RgbTuple = [9, 14, 26];
const CRISP_SNOW: RgbTuple = [252, 253, 255];

function ensureContrastAgainstSurfaces(
  candidate: RgbTuple,
  backgrounds: RgbTuple[],
  minRatio: number
): RgbTuple {
  const minCurrent = Math.min(...backgrounds.map((bg) => wcagContrastRatio(candidate, bg)));
  if (minCurrent >= minRatio) return candidate;

  // Choose whichever pole yields higher minimum contrast against all backgrounds
  const inkMin = Math.min(...backgrounds.map((bg) => wcagContrastRatio(CRISP_INK, bg)));
  const snowMin = Math.min(...backgrounds.map((bg) => wcagContrastRatio(CRISP_SNOW, bg)));
  const targetPole = inkMin >= snowMin ? CRISP_INK : CRISP_SNOW;

  let lo = 0;
  let hi = 1;
  let best = targetPole;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    const probe = lerpRgb(candidate, targetPole, mid);
    const ratio = Math.min(...backgrounds.map((bg) => wcagContrastRatio(probe, bg)));
    if (ratio >= minRatio) {
      best = probe;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

function enforcePaletteReadability(tokens: UnifiedPaletteTokens): UnifiedPaletteTokens {
  const cardBgApprox = compositeOver(tokens.cardGradA, tokens.canvas);
  const surfaceBgApprox = compositeOver(tokens.surface, tokens.canvas);
  const altBgApprox = compositeOver(tokens.surfaceAlt, tokens.canvas);
  const chipBgApprox = compositeOver(tokens.chipGradA, tokens.canvas);
  const checkBgs: RgbTuple[] = [
    tokens.canvas,
    tokens.surfaceSolid,
    surfaceBgApprox,
    cardBgApprox,
    altBgApprox,
    chipBgApprox,
  ];

  const avgLum =
    checkBgs.reduce((acc, c) => acc + wcagLuminance(c), 0) / checkBgs.length;
  const resolvedIsDark = avgLum < 0.24;

  const textPrimary = ensureContrastAgainstSurfaces(tokens.textPrimary, checkBgs, 7.0);
  const textSecondary = ensureContrastAgainstSurfaces(tokens.textSecondary, checkBgs, 4.8);
  const textMuted = ensureContrastAgainstSurfaces(tokens.textMuted, checkBgs, 3.8);
  const accentPrimaryContrast = ensureContrastAgainstSurfaces(
    tokens.accentPrimaryContrast,
    [tokens.accentPrimary, tokens.accentPrimaryHover],
    4.6
  );

  const kbdKeyApprox = compositeOver(tokens.kbdKeyBg, tokens.kbdShellRgb);
  const kbdFnApprox = compositeOver(tokens.kbdFnBg, tokens.kbdShellRgb);
  const kbdText = ensureContrastAgainstSurfaces(
    tokens.kbdText,
    [tokens.kbdShellRgb, kbdKeyApprox, kbdFnApprox],
    6.8
  );
  const kbdAccentRgb: RgbTuple = [
    tokens.kbdAccent[0],
    tokens.kbdAccent[1],
    tokens.kbdAccent[2],
  ];
  const kbdAccentText = ensureContrastAgainstSurfaces(
    tokens.kbdAccentText,
    [kbdAccentRgb],
    4.6
  );

  return {
    ...tokens,
    isDark: resolvedIsDark,
    textPrimary,
    textSecondary,
    textMuted,
    accentPrimaryContrast,
    kbdText,
    kbdAccentText,
  };
}

export interface ResolvedDisplayPalette {
  tokens: UnifiedPaletteTokens;
  fromTheme: UnifiedPaletteTokens;
  nextTheme: UnifiedPaletteTokens;
  blendProgress: number; // 0..1 within current segment
  secondsUntilNextTheme: number;
}

export function resolveDisplayPaletteAtTime(
  prefs: DisplayColorPreferences,
  nowMs: number = Date.now()
): ResolvedDisplayPalette {
  if (prefs.mode === 'manual') {
    const exact = enforcePaletteReadability(
      UNIFIED_COLOR_PALETTES[prefs.manualThemeId] || UNIFIED_COLOR_PALETTES['smoked-obsidian']
    );
    return {
      tokens: exact,
      fromTheme: exact,
      nextTheme: exact,
      blendProgress: 0,
      secondsUntilNextTheme: 0,
    };
  }

  const segmentMs = prefs.autoIntervalMinutes * 60 * 1000;
  const elapsed = Math.max(0, nowMs - prefs.cycleStartMs);
  const count = UNIFIED_COLOR_ORDER.length;
  const totalCycleMs = segmentMs * count;
  const posInCycle = elapsed % totalCycleMs;
  const idx = Math.floor(posInCycle / segmentMs) % count;
  const nextIdx = (idx + 1) % count;
  const rawProgress = (posInCycle % segmentMs) / segmentMs;
  const t = smoothStep(rawProgress);

  const fromTheme = UNIFIED_COLOR_PALETTES[UNIFIED_COLOR_ORDER[idx]];
  const nextTheme = UNIFIED_COLOR_PALETTES[UNIFIED_COLOR_ORDER[nextIdx]];

  const canvas = lerpRgb(fromTheme.canvas, nextTheme.canvas, t);
  const isWaterMirror =
    (fromTheme.isWaterMirror && t < 0.45) || (nextTheme.isWaterMirror && t > 0.55);

  // Snap text polarity quickly away from muddy gray if crossing between light & dark themes
  const textPolarityFlip = fromTheme.isDark !== nextTheme.isDark;
  const snappedTextT = textPolarityFlip ? (t < 0.5 ? 0 : 1) : t;

  const blended: UnifiedPaletteTokens = {
    id: t < 0.5 ? fromTheme.id : nextTheme.id,
    titleEn: t < 0.5 ? fromTheme.titleEn : nextTheme.titleEn,
    titleBn: t < 0.5 ? fromTheme.titleBn : nextTheme.titleBn,
    subtitleBn: t < 0.5 ? fromTheme.subtitleBn : nextTheme.subtitleBn,
    badgeText: 'Auto Gradual',
    previewGradient: t < 0.5 ? fromTheme.previewGradient : nextTheme.previewGradient,
    isDark: t < 0.5 ? fromTheme.isDark : nextTheme.isDark,
    isWaterMirror,
    canvas,
    surface: lerpRgba(fromTheme.surface, nextTheme.surface, t),
    surfaceSolid: lerpRgb(fromTheme.surfaceSolid, nextTheme.surfaceSolid, t),
    surfaceAlt: lerpRgba(fromTheme.surfaceAlt, nextTheme.surfaceAlt, t),
    surfaceSoft: lerpRgba(fromTheme.surfaceSoft, nextTheme.surfaceSoft, t),
    elevated: lerpRgba(fromTheme.elevated, nextTheme.elevated, t),
    glass: lerpRgba(fromTheme.glass, nextTheme.glass, t),
    textPrimary: lerpRgb(fromTheme.textPrimary, nextTheme.textPrimary, snappedTextT),
    textSecondary: lerpRgb(fromTheme.textSecondary, nextTheme.textSecondary, snappedTextT),
    textMuted: lerpRgb(fromTheme.textMuted, nextTheme.textMuted, snappedTextT),
    borderSubtle: lerpRgba(fromTheme.borderSubtle, nextTheme.borderSubtle, t),
    borderStrong: lerpRgba(fromTheme.borderStrong, nextTheme.borderStrong, t),
    glassHighlight: lerpRgba(fromTheme.glassHighlight, nextTheme.glassHighlight, t),
    glassRimBottom: lerpRgba(fromTheme.glassRimBottom, nextTheme.glassRimBottom, t),
    glassBorderGold: lerpRgba(fromTheme.glassBorderGold, nextTheme.glassBorderGold, t),
    glassRimGoldBottom: lerpRgba(fromTheme.glassRimGoldBottom, nextTheme.glassRimGoldBottom, t),
    glassGlowGold: lerpRgba(fromTheme.glassGlowGold, nextTheme.glassGlowGold, t),
    accentPrimary: lerpRgb(fromTheme.accentPrimary, nextTheme.accentPrimary, t),
    accentPrimaryHover: lerpRgb(fromTheme.accentPrimaryHover, nextTheme.accentPrimaryHover, t),
    accentPrimarySoft: lerpRgba(fromTheme.accentPrimarySoft, nextTheme.accentPrimarySoft, t),
    accentPrimaryBorder: lerpRgba(fromTheme.accentPrimaryBorder, nextTheme.accentPrimaryBorder, t),
    accentPrimaryContrast: lerpRgb(
      fromTheme.accentPrimaryContrast,
      nextTheme.accentPrimaryContrast,
      t
    ),
    accentGold: lerpRgb(fromTheme.accentGold, nextTheme.accentGold, t),
    accentGoldSoft: lerpRgba(fromTheme.accentGoldSoft, nextTheme.accentGoldSoft, t),
    accentGoldBorder: lerpRgba(fromTheme.accentGoldBorder, nextTheme.accentGoldBorder, t),
    washTeal: lerpRgba(fromTheme.washTeal, nextTheme.washTeal, t),
    washGold: lerpRgba(fromTheme.washGold, nextTheme.washGold, t),
    washRoyal: lerpRgba(fromTheme.washRoyal, nextTheme.washRoyal, t),
    washViolet: lerpRgba(fromTheme.washViolet, nextTheme.washViolet, t),
    cardGradA: lerpRgba(fromTheme.cardGradA, nextTheme.cardGradA, t),
    cardGradB: lerpRgba(fromTheme.cardGradB, nextTheme.cardGradB, t),
    cardGradC: lerpRgba(fromTheme.cardGradC, nextTheme.cardGradC, t),
    iconGradA: lerpRgba(fromTheme.iconGradA, nextTheme.iconGradA, t),
    iconGradB: lerpRgba(fromTheme.iconGradB, nextTheme.iconGradB, t),
    chipGradA: lerpRgba(fromTheme.chipGradA, nextTheme.chipGradA, t),
    chipGradB: lerpRgba(fromTheme.chipGradB, nextTheme.chipGradB, t),
    flameGradA: lerpRgba(fromTheme.flameGradA, nextTheme.flameGradA, t),
    flameGradB: lerpRgba(fromTheme.flameGradB, nextTheme.flameGradB, t),
    kbdShellRgb: lerpRgb(fromTheme.kbdShellRgb, nextTheme.kbdShellRgb, t),
    kbdKeyBg: lerpRgba(fromTheme.kbdKeyBg, nextTheme.kbdKeyBg, t),
    kbdFnBg: lerpRgba(fromTheme.kbdFnBg, nextTheme.kbdFnBg, t),
    kbdAccent: lerpRgba(fromTheme.kbdAccent, nextTheme.kbdAccent, t),
    kbdAccentText: lerpRgb(fromTheme.kbdAccentText, nextTheme.kbdAccentText, t),
    kbdBorder: lerpRgba(fromTheme.kbdBorder, nextTheme.kbdBorder, t),
    kbdText: lerpRgb(fromTheme.kbdText, nextTheme.kbdText, snappedTextT),
  };

  return {
    tokens: enforcePaletteReadability(blended),
    fromTheme,
    nextTheme,
    blendProgress: rawProgress,
    secondsUntilNextTheme: Math.max(0, Math.ceil(((1 - rawProgress) * segmentMs) / 1000)),
  };
}

export function applyDisplayPaletteToDocument(
  resolved: ResolvedDisplayPalette,
  prefs: DisplayColorPreferences
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const p = resolved.tokens;

  root.classList.toggle('dark', p.isDark);
  root.classList.toggle('water-glass', p.isWaterMirror);
  root.dataset.mlColorMode = prefs.mode;

  const s = root.style;
  s.setProperty('--bg-canvas', toHexCss(p.canvas));
  s.setProperty('--bg-surface', toRgbaCss(p.surface));
  s.setProperty('--bg-surface-solid', toHexCss(p.surfaceSolid));
  s.setProperty('--bg-surface-alt', toRgbaCss(p.surfaceAlt));
  s.setProperty('--ml-surface-soft', toRgbaCss(p.surfaceSoft));
  s.setProperty('--bg-elevated', toRgbaCss(p.elevated));
  s.setProperty('--bg-glass', toRgbaCss(p.glass));

  s.setProperty('--text-primary', toHexCss(p.textPrimary));
  s.setProperty('--text-secondary', toHexCss(p.textSecondary));
  s.setProperty('--text-muted', toHexCss(p.textMuted));

  s.setProperty('--border-subtle', toRgbaCss(p.borderSubtle));
  s.setProperty('--border-strong', toRgbaCss(p.borderStrong));
  s.setProperty('--glass-highlight', toRgbaCss(p.glassHighlight));
  s.setProperty('--glass-rim-bottom', toRgbaCss(p.glassRimBottom));
  s.setProperty('--glass-border-gold', toRgbaCss(p.glassBorderGold));
  s.setProperty('--glass-rim-gold-bottom', toRgbaCss(p.glassRimGoldBottom));
  s.setProperty('--glass-glow-gold', toRgbaCss(p.glassGlowGold));

  s.setProperty('--accent-primary', toHexCss(p.accentPrimary));
  s.setProperty('--accent-primary-hover', toHexCss(p.accentPrimaryHover));
  s.setProperty('--accent-primary-soft', toRgbaCss(p.accentPrimarySoft));
  s.setProperty('--accent-primary-border', toRgbaCss(p.accentPrimaryBorder));
  s.setProperty('--accent-primary-contrast', toHexCss(p.accentPrimaryContrast));

  s.setProperty('--accent-gold', toHexCss(p.accentGold));
  s.setProperty('--accent-gold-soft', toRgbaCss(p.accentGoldSoft));
  s.setProperty('--accent-gold-border', toRgbaCss(p.accentGoldBorder));

  s.setProperty('--wash-teal', toRgbaCss(p.washTeal));
  s.setProperty('--wash-gold', toRgbaCss(p.washGold));
  s.setProperty('--wash-royal', toRgbaCss(p.washRoyal));
  s.setProperty('--wash-violet', toRgbaCss(p.washViolet));

  s.setProperty(
    '--ml-card-bg',
    `linear-gradient(165deg, ${toRgbaCss(p.cardGradA)} 0%, ${toRgbaCss(p.cardGradB)} 58%, ${toRgbaCss(p.cardGradC)} 100%)`
  );
  s.setProperty(
    '--ml-icon-bg',
    `linear-gradient(160deg, ${toRgbaCss(p.iconGradA)}, ${toRgbaCss(p.iconGradB)})`
  );
  s.setProperty(
    '--ml-chip-bg',
    `linear-gradient(165deg, ${toRgbaCss(p.chipGradA)}, ${toRgbaCss(p.chipGradB)})`
  );
  s.setProperty(
    '--ml-flame-bg',
    `linear-gradient(155deg, ${toRgbaCss(p.flameGradA)}, ${toRgbaCss(p.flameGradB)})`
  );

  // Synced Keyboard Glass Variables (imperceptible gradual morph when Auto mode is active)
  s.setProperty('--ml-kbd-shell-rgb', `${p.kbdShellRgb[0]}, ${p.kbdShellRgb[1]}, ${p.kbdShellRgb[2]}`);
  s.setProperty('--ml-kbd-key-bg', toRgbaCss(p.kbdKeyBg));
  s.setProperty('--ml-kbd-fn-bg', toRgbaCss(p.kbdFnBg));
  s.setProperty('--ml-kbd-accent', toRgbaCss(p.kbdAccent));
  s.setProperty('--ml-kbd-accent-text', toRgbCss(p.kbdAccentText));
  s.setProperty('--ml-kbd-border', toRgbaCss(p.kbdBorder));
  s.setProperty('--ml-kbd-text', toRgbCss(p.kbdText));

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', toHexCss(p.canvas));
  }
  try {
    localStorage.setItem('motherland_theme', p.isDark ? 'dark' : 'light');
  } catch {
    // ignore
  }
}
