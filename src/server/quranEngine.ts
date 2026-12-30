export interface QuranSurahMeta {
  number: number;
  arabicName: string;
  englishName: string;
  bengaliName: string;
  meaningBengali: string;
  revelationType: 'মক্কী' | 'মাদানী';
  ayahCount: number;
}

export interface QuranAyah {
  numberInSurah: number;
  globalNumber: number;
  arabic: string;
  bengaliPronunciation: string;
  bengaliMeaning: string;
  audioUrl: string;
}

export interface QuranSurahData {
  surah: QuranSurahMeta;
  bismillahPre: boolean;
  ayahs: QuranAyah[];
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

let surahListCache: CacheEntry<QuranSurahMeta[]> | null = null;
const surahContentCache = new Map<number, CacheEntry<QuranSurahData>>();
const QURAN_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours — verified static scripture

// Authentic 114 Surah Bengali Names & Clear Bengali Meanings
const QURAN_SURAHS_BN: Record<number, { bnName: string; meaning: string }> = {
  1: { bnName: 'আল-ফাতিহা', meaning: 'সূচনা' },
  2: { bnName: 'আল-বাকারা', meaning: 'গাভী' },
  3: { bnName: 'আলে ইমরান', meaning: 'ইমরানের পরিবার' },
  4: { bnName: 'আন-নিসা', meaning: 'নারী' },
  5: { bnName: 'আল-মায়িদা', meaning: 'খাদ্য পরিবেশিত পাত্র' },
  6: { bnName: 'আল-আনআম', meaning: 'গবাদি পশু' },
  7: { bnName: 'আল-আরাফ', meaning: 'উঁচু স্থান' },
  8: { bnName: 'আল-আনফাল', meaning: 'যুদ্ধলব্ধ সম্পদ' },
  9: { bnName: 'আত-তাওবা', meaning: 'তওবা ও ক্ষমা' },
  10: { bnName: 'ইউনুস', meaning: 'নবী ইউনুস (আ.)' },
  11: { bnName: 'হূদ', meaning: 'নবী হূদ (আ.)' },
  12: { bnName: 'ইউসুফ', meaning: 'নবী ইউসুফ (আ.)' },
  13: { bnName: 'আর-রাদ', meaning: 'বজ্রপাত' },
  14: { bnName: 'ইবরাহীম', meaning: 'নবী ইবরাহীম (আ.)' },
  15: { bnName: 'আল-হিজর', meaning: 'পাথরের উপত্যকা' },
  16: { bnName: 'আন-নাহল', meaning: 'মৌমাছি' },
  17: { bnName: 'বনী ইসরাঈল', meaning: 'রাতের ভ্রমণ' },
  18: { bnName: 'আল-কাহফ', meaning: 'গুহা' },
  19: { bnName: 'মারইয়াম', meaning: 'মারইয়াম (আ.)' },
  20: { bnName: 'ত্বা-হা', meaning: 'ত্বা-হা' },
  21: { bnName: 'আল-আম্বিয়া', meaning: 'নবীগণ' },
  22: { bnName: 'আল-হজ্জ', meaning: 'হজ্জ' },
  23: { bnName: 'আল-মুমিনূন', meaning: 'মুমিনগণ' },
  24: { bnName: 'আন-নূর', meaning: 'আলো' },
  25: { bnName: 'আল-ফুরকান', meaning: 'সত্য-মিথ্যার পার্থক্যকারী' },
  26: { bnName: 'আশ-শুআরা', meaning: 'কবিগণ' },
  27: { bnName: 'আন-নামল', meaning: 'পিপীলিকা' },
  28: { bnName: 'আল-কাসাস', meaning: 'কাহিনী' },
  29: { bnName: 'আল-আনকাবূত', meaning: 'মাকড়সা' },
  30: { bnName: 'আর-রূম', meaning: 'রোম জাতি' },
  31: { bnName: 'লুকমান', meaning: 'হাকীম লুকমান' },
  32: { bnName: 'আস-সাজদা', meaning: 'সিজদা' },
  33: { bnName: 'আল-আহযাব', meaning: 'সম্মিলিত দলসমূহ' },
  34: { bnName: 'সাবা', meaning: 'সাবা অঞ্চল' },
  35: { bnName: 'ফাতির', meaning: 'সৃষ্টিকর্তা' },
  36: { bnName: 'ইয়াসীন', meaning: 'ইয়াসীন' },
  37: { bnName: 'আস-সাফফাত', meaning: 'সারিবদ্ধভাবে দণ্ডায়মান' },
  38: { bnName: 'সদ', meaning: 'সদ' },
  39: { bnName: 'আয-যুমার', meaning: 'দলসমূহ' },
  40: { bnName: 'আল-মুমিন (গাফির)', meaning: 'ক্ষমাকারী' },
  41: { bnName: 'হা-মীম সাজদা', meaning: 'সুস্পষ্ট বিবরণ' },
  42: { bnName: 'আশ-শূরা', meaning: 'পরামর্শ' },
  43: { bnName: 'আয-যুখরুফ', meaning: 'স্বর্ণালংকার' },
  44: { bnName: 'আদ-দুখান', meaning: 'ধোঁয়া' },
  45: { bnName: 'আল-জাসিয়া', meaning: 'নতজানু' },
  46: { bnName: 'আল-আহকাফ', meaning: 'বালুর পাহাড়' },
  47: { bnName: 'মুহাম্মাদ', meaning: 'নবী মুহাম্মাদ (সা.)' },
  48: { bnName: 'আল-ফাতহ', meaning: 'বিজয়' },
  49: { bnName: 'আল-হুজুরাত', meaning: 'বাসগৃহের কক্ষসমূহ' },
  50: { bnName: 'ক্বাফ', meaning: 'ক্বাফ' },
  51: { bnName: 'আয-যারিয়াত', meaning: 'বিক্ষেপকারী বাতাস' },
  52: { bnName: 'আত-তূর', meaning: 'তূর পাহাড়' },
  53: { bnName: 'আন-নাজম', meaning: 'নক্ষত্র' },
  54: { bnName: 'আল-কামার', meaning: 'চাঁদ' },
  55: { bnName: 'আর-রাহমান', meaning: 'পরম করুণাময়' },
  56: { bnName: 'আল-ওয়াকিয়া', meaning: 'মহাপ্রলয়' },
  57: { bnName: 'আল-হাদীদ', meaning: 'লোহা' },
  58: { bnName: 'আল-মুজাদালা', meaning: 'বিতর্ককারিণী' },
  59: { bnName: 'আল-হাশর', meaning: 'সমাবেশ' },
  60: { bnName: 'আল-মুমতাহিনা', meaning: 'পরীক্ষিত নারী' },
  61: { bnName: 'আস-সাফ', meaning: 'সারিবদ্ধ কাতার' },
  62: { bnName: 'আল-জুমুআ', meaning: 'জুমুআর দিন' },
  63: { bnName: 'আল-মুনাফিকূন', meaning: 'মুনাফিকগণ' },
  64: { bnName: 'আত-তাগাবুন', meaning: 'লাভ-ক্ষতি প্রকাশ' },
  65: { bnName: 'আত-তালাক', meaning: 'তালাক' },
  66: { bnName: 'আত-তাহরীম', meaning: 'নিষিদ্ধকরণ' },
  67: { bnName: 'আল-মুলক', meaning: 'সর্বময় রাজত্ব' },
  68: { bnName: 'আল-কালাম', meaning: 'কলম' },
  69: { bnName: 'আল-হাক্কা', meaning: 'অনিবার্য সত্য' },
  70: { bnName: 'আল-মাআরিজ', meaning: 'আরোহণের সিঁড়ি' },
  71: { bnName: 'নূহ', meaning: 'নবী নূহ (আ.)' },
  72: { bnName: 'আল-জিন', meaning: 'জিন জাতি' },
  73: { bnName: 'আল-মুযযাম্মিল', meaning: 'বস্ত্রাবৃত' },
  74: { bnName: 'আল-মুদ্দাসসির', meaning: 'চাদর আবৃত' },
  75: { bnName: 'আল-কিয়ামা', meaning: 'কিয়ামত' },
  76: { bnName: 'আদ-দাহর (আল-ইনসান)', meaning: 'মানুষ' },
  77: { bnName: 'আল-মুরসালাত', meaning: 'প্রেরিত বায়ু' },
  78: { bnName: 'আন-নাবা', meaning: 'মহাসংবাদ' },
  79: { bnName: 'আন-নাযিআত', meaning: 'প্রাণ হরণকারী' },
  80: { bnName: 'আবাসা', meaning: 'ভ্রু কুঁচকালেন' },
  81: { bnName: 'আত-তাকভীর', meaning: 'আলো নিভে যাওয়া' },
  82: { bnName: 'আল-ইনফিতার', meaning: 'বিদীর্ণ হওয়া' },
  83: { bnName: 'আল-মুতাফফিফীন', meaning: 'পরিমাপে কম দানকারী' },
  84: { bnName: 'আল-ইনশিকাক', meaning: 'ফেটে যাওয়া' },
  85: { bnName: 'আল-বুরূজ', meaning: 'নক্ষত্রপুঞ্জ' },
  86: { bnName: 'আত-তারিক', meaning: 'রাতের আগন্তুক' },
  87: { bnName: 'আল-আলা', meaning: 'সর্বোচ্চ' },
  88: { bnName: 'আল-গাশিয়া', meaning: 'আচ্ছন্নকারী ঘটনা' },
  89: { bnName: 'আল-ফাজর', meaning: 'ভোরবেলা' },
  90: { bnName: 'আল-বালাদ', meaning: 'নগরী' },
  91: { bnName: 'আশ-শামস', meaning: 'সূর্য' },
  92: { bnName: 'আল-লাইল', meaning: 'রাত' },
  93: { bnName: 'আদ-দুহা', meaning: 'পূর্বাহ্ন' },
  94: { bnName: 'আল-ইনশিরাহ', meaning: 'বক্ষ প্রসারণ' },
  95: { bnName: 'আত-তীন', meaning: 'ডুমুর ফল' },
  96: { bnName: 'আল-আলাক', meaning: 'জমাট রক্তপিণ্ড' },
  97: { bnName: 'আল-কাদর', meaning: 'মহিমান্বিত রাত' },
  98: { bnName: 'আল-বাইয়িনা', meaning: 'সুস্পষ্ট প্রমাণ' },
  99: { bnName: 'আয-যিলযাল', meaning: 'ভূমিকম্প' },
  100: { bnName: 'আল-আদিয়াত', meaning: 'দ্রুতগামী অশ্ব' },
  101: { bnName: 'আল-কারিআ', meaning: 'মহা প্রলয়' },
  102: { bnName: 'আত-তাকাসুর', meaning: 'প্রাচুর্যের প্রতিযোগিতা' },
  103: { bnName: 'আল-আসর', meaning: 'সময়' },
  104: { bnName: 'আল-হুমাযা', meaning: 'পরনিন্দুক' },
  105: { bnName: 'আল-ফীল', meaning: 'হস্তী বাহিনী' },
  106: { bnName: 'কুরাইশ', meaning: 'কুরাইশ গোত্র' },
  107: { bnName: 'আল-মাঊন', meaning: 'নিত্যপ্রয়োজনীয় সাহায্য' },
  108: { bnName: 'আল-কাওসার', meaning: 'অসীম কল্যাণ' },
  109: { bnName: 'আল-কাফিরূন', meaning: 'অস্বীকারকারীগণ' },
  110: { bnName: 'আন-নাসর', meaning: 'সাহায্য ও বিজয়' },
  111: { bnName: 'আল-লাহাব', meaning: 'জ্বলন্ত শিখা' },
  112: { bnName: 'আল-ইখলাস', meaning: 'একনিষ্ঠ তাওহীদ' },
  113: { bnName: 'আল-ফালাক', meaning: 'ভোরের আলো' },
  114: { bnName: 'আন-নাস', meaning: 'মানবজাতি' },
};

async function fetchJsonSafe(url: string, timeoutMs = 9000): Promise<any | null> {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MotherlandQuranReader/1.0',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Clean simple authentic Bengali translation text:
 * - Removes inline footnote digits like [১], [২], [1]
 * - Fixes spelling/quote artifacts (নি‘আমত -> নিয়ামত, ‘ইবাদাত -> ইবাদাত, আত্নগোপন -> আত্মগোপন)
 * - Normalizes whitespace cleanly without changing Quranic meaning
 */
export function cleanBengaliQuranMeaning(raw: string): string {
  return String(raw || '')
    .replace(/\uFEFF/g, '')
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s*\[[০-৯0-9]+\]/g, '')
    .replace(/‘ইবাদাত/g, 'ইবাদাত')
    .replace(/নি‘আমত/g, 'নিয়ামত')
    .replace(/নি‘আমতে/g, 'নিয়ামতে')
    .replace(/মু‘জিযা/g, 'মুজিযা')
    .replace(/আত্নগোপন|আত্নগোপন/g, 'আত্মগোপন')
    .replace(/\s+([।,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// --- Direct Tajweed-aware Arabic-to-Bengali Phonetic Transliteration Engine ---
const MUQATTAAT: Record<string, string> = {
  الم: 'আলিফ-লাম-মীম',
  المص: 'আলিফ-লাম-মীম-সদ',
  الر: 'আলিফ-লাম-রা',
  المر: 'আলিফ-লাম-মীম-রা',
  كهيعص: 'কাফ-হা-ইয়া-আইন-সদ',
  طه: 'ত্বা-হা',
  طسم: 'ত্বা-সীন-মীম',
  طس: 'ত্বা-সীন',
  يس: 'ইয়া-সীন',
  ص: 'সদ',
  حم: 'হা-মীম',
  عسق: 'আইন-সীন-ক্বাফ',
  ق: 'ক্বাফ',
  ن: 'নূন',
};

const SUN_LETTERS = new Set([
  'ت',
  'ث',
  'د',
  'ذ',
  'ر',
  'ز',
  'س',
  'ش',
  'ص',
  'ض',
  'ط',
  'ظ',
  'ل',
  'ن',
]);

const HARAKAT_FATHA = '\u064E';
const HARAKAT_DAMMA = '\u064F';
const HARAKAT_KASRA = '\u0650';
const HARAKAT_SUKUN = '\u0652';
const HARAKAT_SHADDA = '\u0651';
const HARAKAT_FATHATAN = '\u064B';
const HARAKAT_DAMMATAN = '\u064C';
const HARAKAT_KASRATAN = '\u064D';
const DAGGER_ALIF = '\u0670';
const SILENT_ZERO = '\u06DF';
const SMALL_HIGH_MEEM = '\u06E2';
const SMALL_LOW_MEEM = '\u06ED';
const MADDAH = '\u0653';
const HAMZA_BELOW = '\u0655';
const SMALL_WAW = '\u06E5';
const SMALL_YA = '\u06E6';

const CONS_BN: Record<string, string> = {
  ب: 'ব',
  ت: 'ত',
  ث: 'ছ',
  ج: 'জ',
  ح: 'হ',
  خ: 'খ',
  د: 'দ',
  ذ: 'য',
  ر: 'র',
  ز: 'য',
  س: 'স',
  ش: 'শ',
  ص: 'স',
  ض: 'দ',
  ط: 'ত্ব',
  ظ: 'য',
  غ: 'গ',
  ف: 'ফ',
  ق: 'ক্ব',
  ك: 'ক',
  ل: 'ল',
  م: 'ম',
  ن: 'ন',
  ه: 'হ',
  ة: 'ত',
  و: 'ওয়',
  ي: 'ইয়',
  ى: 'ইয়',
};

function stripToBaseLetters(word: string): string {
  return word
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/ٱ/g, 'ا');
}

function parseArabicWordUnits(word: string): Array<{ ch: string; marks: string }> {
  const units: Array<{ ch: string; marks: string }> = [];
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (/[\u06D6-\u06DC\u06DE\u06E0\u06E1\u06E3\u06E4\u06E7-\u06EC]/.test(ch)) continue;
    if (/[\u064B-\u065F\u0670\u06DF\u06E2\u06E5\u06E6\u06ED]/.test(ch)) {
      if (units.length > 0) units[units.length - 1].marks += ch;
      continue;
    }
    units.push({ ch, marks: '' });
  }
  return units;
}

function isVowelMark(marks: string): boolean {
  return /[\u064B-\u0650\u0670]/.test(marks);
}

function matraForVowel(v: string): string {
  if (v === 'a' || v === 'aa') return 'া';
  if (v === 'i') return 'ি';
  if (v === 'ii') return 'ী';
  if (v === 'u') return 'ু';
  if (v === 'uu') return 'ূ';
  return '';
}

function standaloneForVowel(v: string): string {
  if (v === 'a' || v === 'aa') return 'আ';
  if (v === 'i') return 'ই';
  if (v === 'ii') return 'ঈ';
  if (v === 'u') return 'উ';
  if (v === 'uu') return 'ঊ';
  return '';
}

function combineConsAndVowel(bnCons: string, vowel: string): string {
  if (!bnCons) return standaloneForVowel(vowel);
  if (bnCons === 'ওয়') {
    if (vowel === 'i') return 'উই';
    if (vowel === 'ii') return 'উঈ';
    if (vowel === 'u') return 'উ';
    if (vowel === 'uu') return 'ঊ';
    if (vowel === 'a' || vowel === 'aa') return 'ওয়া';
    return 'ও';
  }
  if (bnCons === 'ইয়') {
    if (vowel === 'i') return 'ইয়ি';
    if (vowel === 'ii') return 'ইয়ী';
    if (vowel === 'u') return 'ইউ';
    if (vowel === 'uu') return 'ইঊ';
    if (vowel === 'a' || vowel === 'aa') return 'ইয়া';
    return 'ই';
  }
  if (bnCons === 'ইয়্য') {
    if (vowel === 'i') return 'ইয়্যি';
    if (vowel === 'ii') return 'ইয়্যী';
    if (vowel === 'u') return 'ইয়্যু';
    if (vowel === 'uu') return 'ইয়্যূ';
    if (vowel === 'a' || vowel === 'aa') return 'ইয়্যা';
    return 'ইয়্য';
  }
  return bnCons + matraForVowel(vowel);
}

function doubleConsonant(c: string): string {
  if (!c) return '';
  if (c === 'ত্ব') return 'ত্ত্ব';
  if (c === 'ক্ব') return 'ক্ক্ব';
  if (c === 'ওয়') return 'উওয়';
  if (c === 'ইয়') return 'ইয়্য';
  return c + '\u09CD' + c;
}

export function transliterateQuranArabicToBengali(arabicText: string): string {
  const cleanText = String(arabicText || '').replace(/\uFEFF/g, '').trim();
  if (!cleanText) return '';
  const rawTokens = cleanText.split(/\s+/).filter(Boolean);
  const outTokens: string[] = [];

  for (let wIdx = 0; wIdx < rawTokens.length; wIdx++) {
    const rawWord = rawTokens[wIdx];
    const isLastWordInAyah = wIdx === rawTokens.length - 1;
    const baseLetters = stripToBaseLetters(rawWord);
    if (MUQATTAAT[baseLetters]) {
      outTokens.push(MUQATTAAT[baseLetters]);
      continue;
    }

    const hasPause = /[ۛۖۗۚ]/.test(rawWord) || isLastWordInAyah;
    const endPunct = /[ۛۖۗۚ]/.test(rawWord) && !isLastWordInAyah ? '।' : '';
    const units = parseArabicWordUnits(rawWord);
    if (units.length === 0) continue;

    // Exact Allah word forms
    if (baseLetters === 'الله') {
      const lastMarks = units[units.length - 1].marks;
      const endV = isLastWordInAyah
        ? ''
        : lastMarks.includes(HARAKAT_DAMMA)
          ? 'ু'
          : lastMarks.includes(HARAKAT_KASRA)
            ? 'ি'
            : lastMarks.includes(HARAKAT_FATHA)
              ? 'া'
              : '';
      const prev = outTokens[outTokens.length - 1];
      const startsWasl = units[0].ch === 'ٱ';
      if (startsWasl && wIdx > 0 && prev && !prev.endsWith('।')) {
        outTokens[outTokens.length - 1] = prev + 'ল্লাহ' + endV + endPunct;
      } else {
        outTokens.push('আল্লাহ' + endV + endPunct);
      }
      continue;
    }
    if (baseLetters === 'لله') {
      const lastMarks = units[units.length - 1].marks;
      const endV = isLastWordInAyah
        ? ''
        : lastMarks.includes(HARAKAT_DAMMA)
          ? 'ু'
          : lastMarks.includes(HARAKAT_KASRA)
            ? 'ি'
            : lastMarks.includes(HARAKAT_FATHA)
              ? 'া'
              : '';
      outTokens.push('লিল্লাহ' + endV + endPunct);
      continue;
    }

    const nextUnits = wIdx + 1 < rawTokens.length ? parseArabicWordUnits(rawTokens[wIdx + 1]) : [];
    const nextStartsWithShadda = nextUnits.length > 0 && nextUnits[0].marks.includes(HARAKAT_SHADDA);
    const nextConsChar = nextUnits.length > 0 ? nextUnits[0].ch : '';

    let out = '';
    let i = 0;

    const startsWithWasl = units[0].ch === 'ٱ';
    const isAlifLam =
      (units[0].ch === 'ٱ' || units[0].ch === 'ا') &&
      units[1]?.ch === 'ل' &&
      (!isVowelMark(units[1]?.marks || '') || units[1]?.marks.includes(HARAKAT_SHADDA));

    if (isAlifLam) {
      const lamHasShadda = units[1]?.marks.includes(HARAKAT_SHADDA);
      const sunFollows =
        !lamHasShadda &&
        Boolean(units[2] && units[2].marks.includes(HARAKAT_SHADDA) && SUN_LETTERS.has(units[2].ch));
      const prev = outTokens[outTokens.length - 1];
      const canJoinPrev = startsWithWasl && wIdx > 0 && Boolean(prev) && !prev.endsWith('।');

      if (lamHasShadda) {
        if (canJoinPrev) {
          outTokens[outTokens.length - 1] = prev + 'ল';
        } else {
          out += 'আল্';
        }
        const u1 = units[1];
        let v1 = u1.marks.includes(HARAKAT_KASRA) ? 'i' : u1.marks.includes(HARAKAT_DAMMA) ? 'u' : 'a';
        if (u1.marks.includes(DAGGER_ALIF)) v1 = 'aa';
        out += combineConsAndVowel('ল', v1);
        i = 2;
      } else if (canJoinPrev) {
        if (sunFollows) {
          const u2 = units[2];
          const sunBn = CONS_BN[u2.ch] || '';
          outTokens[outTokens.length - 1] = prev + sunBn;
          let v2 = u2.marks.includes(HARAKAT_KASRA) ? 'i' : u2.marks.includes(HARAKAT_DAMMA) ? 'u' : 'a';
          if (u2.marks.includes(DAGGER_ALIF)) v2 = 'aa';
          if (v2 === 'a' && units[3]?.ch === 'ا' && !isVowelMark(units[3].marks) && !units[3].marks.includes(SILENT_ZERO)) {
            v2 = 'aa';
            i = 4;
          } else if (v2 === 'i' && (units[3]?.ch === 'ي' || units[3]?.ch === 'ى') && !isVowelMark(units[3].marks) && !units[3].marks.includes(SILENT_ZERO)) {
            v2 = 'ii';
            i = 4;
          } else if (v2 === 'u' && units[3]?.ch === 'و' && !isVowelMark(units[3].marks) && !units[3].marks.includes(SILENT_ZERO)) {
            v2 = 'uu';
            i = 4;
          } else {
            i = 3;
          }
          out += combineConsAndVowel(sunBn, v2);
        } else {
          outTokens[outTokens.length - 1] = prev + 'ল';
          i = 2;
        }
      } else {
        if (sunFollows) {
          const u2 = units[2];
          const sunBn = CONS_BN[u2.ch] || '';
          let v2 = u2.marks.includes(HARAKAT_KASRA) ? 'i' : u2.marks.includes(HARAKAT_DAMMA) ? 'u' : 'a';
          if (u2.marks.includes(DAGGER_ALIF)) v2 = 'aa';
          if (v2 === 'a' && units[3]?.ch === 'ا' && !isVowelMark(units[3].marks) && !units[3].marks.includes(SILENT_ZERO)) {
            v2 = 'aa';
            i = 4;
          } else if (v2 === 'i' && (units[3]?.ch === 'ي' || units[3]?.ch === 'ى') && !isVowelMark(units[3].marks) && !units[3].marks.includes(SILENT_ZERO)) {
            v2 = 'ii';
            i = 4;
          } else if (v2 === 'u' && units[3]?.ch === 'و' && !isVowelMark(units[3].marks) && !units[3].marks.includes(SILENT_ZERO)) {
            v2 = 'uu';
            i = 4;
          } else {
            i = 3;
          }
          out += 'আ' + sunBn + '-' + combineConsAndVowel(sunBn, v2);
        } else {
          out += 'আল-';
          i = 2;
        }
      }
    } else if (startsWithWasl) {
      if (wIdx === 0 || outTokens.length === 0 || outTokens[outTokens.length - 1].endsWith('।')) {
        const u3 = units[2];
        out += u3 && u3.marks.includes(HARAKAT_DAMMA) ? 'উ' : 'ই';
      }
      i = 1;
    }

    while (i < units.length) {
      const u = units[i];
      const ch = u.ch;
      const m = u.marks;
      const isFinalUnit =
        i === units.length - 1 ||
        (i === units.length - 2 &&
          (units[units.length - 1].marks.includes(SILENT_ZERO) ||
            (units[units.length - 1].ch === 'ا' && !isVowelMark(units[units.length - 1].marks))));

      if (m.includes(SILENT_ZERO) || ch === 'ـ') {
        i++;
        continue;
      }

      // Silent carrier ى or و with dagger alif when it doesn't carry fatha (e.g., صَلَوٰةَ, هُدًى)
      if ((ch === 'ى' || ch === 'و') && m.includes(DAGGER_ALIF) && !m.includes(HARAKAT_FATHA) && !m.includes(HARAKAT_SHADDA)) {
        if (!out.endsWith('া') && !out.endsWith('আ')) out += 'া';
        if (m.includes(HARAKAT_FATHATAN) && !hasPause) {
          if (nextStartsWithShadda && ['ل', 'ر', 'م', 'ن'].includes(nextConsChar)) {
            out += CONS_BN[nextConsChar] || '';
          } else if (!(nextStartsWithShadda && ['و', 'ي'].includes(nextConsChar))) {
            out += 'ন';
          }
        }
        i++;
        continue;
      }

      if (ch === 'ى' && !isVowelMark(m) && !m.includes(HARAKAT_SHADDA)) {
        if (!out.endsWith('া') && !out.endsWith('আ')) out += 'া';
        i++;
        continue;
      }

      if (ch === 'ا' || ch === 'أ' || ch === 'إ' || ch === 'آ' || ch === 'ء' || ch === 'ئ' || ch === 'ؤ') {
        if (ch === 'ا' && !isVowelMark(m) && !m.includes(MADDAH)) {
          i++;
          continue;
        }
        let v = 'a';
        if (ch === 'إ' || m.includes(HARAKAT_KASRA) || m.includes(HAMZA_BELOW)) v = 'i';
        else if (m.includes(HARAKAT_DAMMA)) v = 'u';
        else if (ch === 'آ' || m.includes(MADDAH) || m.includes(DAGGER_ALIF)) v = 'aa';
        else if (m.includes(HARAKAT_FATHA)) v = 'a';
        else if (m.includes(HARAKAT_SUKUN)) {
          i++;
          continue;
        }

        const nu = units[i + 1];
        if (v === 'i' && nu?.ch === 'ي' && nu.marks.includes(HARAKAT_SHADDA)) {
          let nv = nu.marks.includes(HARAKAT_KASRA) ? 'i' : nu.marks.includes(HARAKAT_DAMMA) ? 'u' : 'a';
          const nu2 = units[i + 2];
          if (nv === 'a' && nu2?.ch === 'ا' && !isVowelMark(nu2.marks)) {
            nv = 'aa';
            i += 3;
          } else {
            i += 2;
          }
          out += combineConsAndVowel('ইয়্য', nv);
          continue;
        }

        if (v === 'a' && nu?.ch === 'ا' && !isVowelMark(nu.marks) && !nu.marks.includes(SILENT_ZERO)) {
          v = 'aa';
          i++;
        } else if (v === 'i' && (nu?.ch === 'ي' || nu?.ch === 'ى') && !isVowelMark(nu.marks) && !nu.marks.includes(SILENT_ZERO)) {
          v = 'ii';
          i++;
        } else if (v === 'u' && nu?.ch === 'و' && !isVowelMark(nu.marks) && !nu.marks.includes(SILENT_ZERO)) {
          v = 'uu';
          i++;
        }

        if (m.includes(HARAKAT_FATHATAN)) out += standaloneForVowel('a') + (hasPause && isFinalUnit ? '' : 'ন');
        else if (m.includes(HARAKAT_KASRATAN)) out += hasPause && isFinalUnit ? '' : standaloneForVowel('i') + 'ন';
        else if (m.includes(HARAKAT_DAMMATAN)) out += hasPause && isFinalUnit ? '' : standaloneForVowel('u') + 'ন';
        else out += standaloneForVowel(v);
        i++;
        continue;
      }

      if (ch === 'ع') {
        if (m.includes(HARAKAT_SUKUN) || !isVowelMark(m)) {
          i++;
          continue;
        }
        let v = m.includes(HARAKAT_KASRA) ? 'i' : m.includes(HARAKAT_DAMMA) ? 'u' : 'a';
        if (m.includes(DAGGER_ALIF) || m.includes(MADDAH)) v = 'aa';
        const nu = units[i + 1];
        if (v === 'a' && nu?.ch === 'ا' && !isVowelMark(nu.marks) && !nu.marks.includes(SILENT_ZERO)) {
          v = 'aa';
          i++;
        } else if (v === 'i' && (nu?.ch === 'ي' || nu?.ch === 'ى') && !isVowelMark(nu.marks) && !nu.marks.includes(SILENT_ZERO)) {
          v = 'ii';
          i++;
        } else if (v === 'u' && nu?.ch === 'و' && !isVowelMark(nu.marks) && !nu.marks.includes(SILENT_ZERO)) {
          v = 'uu';
          i++;
        }
        if (!(hasPause && isFinalUnit && v.length === 1)) {
          out += standaloneForVowel(v);
        }
        i++;
        continue;
      }

      if (ch === 'ٱ' && units[i + 1]?.ch === 'ل' && !isVowelMark(units[i + 1]?.marks || '')) {
        const u2 = units[i + 2];
        const sunFollows = u2 && u2.marks.includes(HARAKAT_SHADDA) && SUN_LETTERS.has(u2.ch);
        if (sunFollows) {
          out += CONS_BN[u2.ch] || '';
          let v2 = u2.marks.includes(HARAKAT_KASRA) ? 'i' : u2.marks.includes(HARAKAT_DAMMA) ? 'u' : 'a';
          if (u2.marks.includes(DAGGER_ALIF)) v2 = 'aa';
          const u3 = units[i + 3];
          if (v2 === 'a' && u3?.ch === 'ا' && !isVowelMark(u3.marks) && !u3.marks.includes(SILENT_ZERO)) {
            v2 = 'aa';
            i += 4;
          } else if (v2 === 'i' && (u3?.ch === 'ي' || u3?.ch === 'ى') && !isVowelMark(u3.marks) && !u3.marks.includes(SILENT_ZERO)) {
            v2 = 'ii';
            i += 4;
          } else if (v2 === 'u' && u3?.ch === 'و' && !isVowelMark(u3.marks) && !u3.marks.includes(SILENT_ZERO)) {
            v2 = 'uu';
            i += 4;
          } else {
            i += 3;
          }
          out += combineConsAndVowel(CONS_BN[u2.ch], v2);
        } else {
          out += 'ল';
          i += 2;
        }
        continue;
      }
      if (ch === 'ٱ') {
        i++;
        continue;
      }

      const bnC = CONS_BN[ch] || '';
      if (!bnC) {
        i++;
        continue;
      }

      if (ch === 'ة' && isFinalUnit && (hasPause || !isVowelMark(m))) {
        out += 'হ';
        i++;
        continue;
      }

      const hasShadda = i > 0 && m.includes(HARAKAT_SHADDA);
      const nextSameWordCons = units[i + 1]?.ch || '';
      const isTrueIqlab =
        (m.includes(SMALL_HIGH_MEEM) || m.includes(SMALL_LOW_MEEM)) &&
        (nextSameWordCons === 'ب' || (isFinalUnit && !hasPause && nextConsChar === 'ب'));

      if (m.includes(HARAKAT_FATHATAN) || m.includes(HARAKAT_KASRATAN) || m.includes(HARAKAT_DAMMATAN)) {
        if (hasPause && isFinalUnit) {
          const cStr = hasShadda ? doubleConsonant(bnC) : bnC;
          if (m.includes(HARAKAT_FATHATAN) && units[i + 1]?.ch === 'ا') {
            out += combineConsAndVowel(cStr, 'aa');
            i += 2;
          } else {
            out += cStr;
            i++;
          }
          continue;
        }
        const v = m.includes(HARAKAT_KASRATAN) ? 'i' : m.includes(HARAKAT_DAMMATAN) ? 'u' : 'a';
        const cStr = hasShadda ? doubleConsonant(bnC) : bnC;
        out += combineConsAndVowel(cStr, v);
        // Handle هُدًى followed by trailing silent ى before idgham
        const trailingSilentYa = units[i + 1]?.ch === 'ى' && units[i + 1]?.marks.includes(DAGGER_ALIF);
        if (isTrueIqlab) {
          out += 'ম';
        } else if (nextStartsWithShadda && ['ل', 'ر', 'م', 'ن'].includes(nextConsChar)) {
          out += CONS_BN[nextConsChar] || '';
        } else if (nextStartsWithShadda && ['و', 'ي'].includes(nextConsChar)) {
          // Idgham with ghunnah
        } else {
          out += 'ন';
        }
        i += trailingSilentYa ? 2 : 1;
        continue;
      }

      let v = '';
      if (m.includes(DAGGER_ALIF)) v = 'aa';
      else if (m.includes(HARAKAT_FATHA)) v = 'a';
      else if (m.includes(HARAKAT_KASRA)) v = 'i';
      else if (m.includes(HARAKAT_DAMMA)) v = 'u';

      const nu = units[i + 1];
      const nextIsSilentDagger =
        nu &&
        (nu.ch === 'و' || nu.ch === 'ي' || nu.ch === 'ى') &&
        nu.marks.includes(DAGGER_ALIF) &&
        !nu.marks.includes(HARAKAT_FATHA);
      let consumedMadd = false;
      if (
        v &&
        !nextIsSilentDagger &&
        nu &&
        !isVowelMark(nu.marks) &&
        !nu.marks.includes(HARAKAT_SUKUN) &&
        !nu.marks.includes(HARAKAT_SHADDA) &&
        !nu.marks.includes(SILENT_ZERO)
      ) {
        if (v === 'a' && (nu.ch === 'ا' || nu.ch === 'ى')) {
          v = 'aa';
          consumedMadd = true;
        } else if (v === 'i' && (nu.ch === 'ي' || nu.ch === 'ى')) {
          v = 'ii';
          consumedMadd = true;
        } else if (v === 'u' && nu.ch === 'و') {
          v = 'uu';
          consumedMadd = true;
        }
      }
      if (m.includes(SMALL_WAW) || nu?.ch === SMALL_WAW) {
        v = 'uu';
        if (nu?.ch === SMALL_WAW) consumedMadd = true;
      }
      if (m.includes(SMALL_YA) || nu?.ch === SMALL_YA) {
        v = 'ii';
        if (nu?.ch === SMALL_YA) consumedMadd = true;
      }

      const isFinalWithMadd =
        consumedMadd &&
        (i + 1 === units.length - 1 ||
          (i + 1 === units.length - 2 && units[units.length - 1].marks.includes(SILENT_ZERO)));

      if (hasPause && isFinalUnit && v.length === 1) {
        const cStr = hasShadda ? doubleConsonant(bnC) : bnC;
        if (ch === 'و') out += 'ও';
        else if (ch === 'ي' || ch === 'ى') out += 'ই';
        else out += cStr;
        i++;
        continue;
      }

      if (!v) {
        if (isTrueIqlab) {
          out += 'ম';
        } else if (
          ch === 'ن' &&
          i === units.length - 1 &&
          !hasPause &&
          nextStartsWithShadda &&
          ['ل', 'ر', 'م', 'ن', 'و', 'ي'].includes(nextConsChar)
        ) {
          if (['ل', 'ر', 'م', 'ن'].includes(nextConsChar)) {
            out += CONS_BN[nextConsChar] || '';
          }
        } else if (hasShadda) {
          out += doubleConsonant(bnC);
        } else if (ch === 'و') {
          out += 'ও';
        } else if (ch === 'ي' || ch === 'ى') {
          out += 'ই';
        } else {
          out += bnC;
        }
        i++;
        continue;
      }

      const cStr = hasShadda ? doubleConsonant(bnC) : bnC;
      out += combineConsAndVowel(cStr, v);
      i += consumedMadd ? 2 : 1;
      if (isFinalWithMadd) break;
    }

    if (endPunct) out += endPunct;
    if (out) outTokens.push(out);
  }

  return outTokens.join(' ').replace(/\s+।/g, '।').replace(/\s+/g, ' ').trim();
}

export async function getQuranSurahs(): Promise<QuranSurahMeta[]> {
  if (surahListCache && Date.now() < surahListCache.expiresAt) {
    return surahListCache.value;
  }

  const cloudData = await fetchJsonSafe('https://api.alquran.cloud/v1/surah', 9000);
  const cloudList: any[] = Array.isArray(cloudData?.data) ? cloudData.data : [];

  const surahs: QuranSurahMeta[] = [];
  if (cloudList.length === 114) {
    for (const s of cloudList) {
      const num = Number(s.number);
      const bnMeta = QURAN_SURAHS_BN[num];
      const rev = String(s.revelationType || '').toLowerCase() === 'medinan' ? 'মাদানী' : 'মক্কী';
      surahs.push({
        number: num,
        arabicName: String(s.name || '').replace(/\uFEFF/g, '').trim(),
        englishName: String(s.englishName || `Surah ${num}`).trim(),
        bengaliName: bnMeta?.bnName || String(s.englishName || `সূরা ${num}`),
        meaningBengali: bnMeta?.meaning || String(s.englishNameTranslation || ''),
        revelationType: rev,
        ayahCount: Number(s.numberOfAyahs || 0),
      });
    }
  } else {
    const qcomBnData = await fetchJsonSafe('https://api.quran.com/api/v4/chapters?language=bn', 9000);
    const bnChapters: any[] = Array.isArray(qcomBnData?.chapters) ? qcomBnData.chapters : [];
    for (const ch of bnChapters) {
      const num = Number(ch.id);
      const bnMeta = QURAN_SURAHS_BN[num];
      surahs.push({
        number: num,
        arabicName: String(ch.name_arabic || '').trim(),
        englishName: String(ch.name_simple || `Surah ${num}`).trim(),
        bengaliName: bnMeta?.bnName || String(ch.name_simple || `সূরা ${num}`),
        meaningBengali: bnMeta?.meaning || String(ch.translated_name?.name || '').trim(),
        revelationType: String(ch.revelation_place || '').toLowerCase() === 'madinah' ? 'মাদানী' : 'মক্কী',
        ayahCount: Number(ch.verses_count || 0),
      });
    }
  }

  if (surahs.length > 0) {
    surahListCache = { value: surahs, expiresAt: Date.now() + QURAN_CACHE_TTL_MS };
  }
  return surahs;
}

export async function getQuranSurah(surahNumber: number): Promise<QuranSurahData | null> {
  const cleanNum = Math.min(114, Math.max(1, Math.floor(surahNumber || 1)));
  const cached = surahContentCache.get(cleanNum);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  // Fetch verified Uthmani Arabic + Mishary Alafasy Qirat + Official Simple Authentic Bengali Translation (Rowwad Translation Center)
  // Plus fallback bn.bengali in case Rowwad API is momentarily unreachable
  const [surahsMeta, multiEdition, rwwadData] = await Promise.all([
    getQuranSurahs(),
    fetchJsonSafe(
      `https://api.alquran.cloud/v1/surah/${cleanNum}/editions/quran-uthmani,ar.alafasy,bn.bengali`,
      12000
    ),
    fetchJsonSafe(
      `https://quranenc.com/api/v1/translation/sura/bengali_rwwad/${cleanNum}`,
      12000
    ),
  ]);

  const bnFallbackMeta = QURAN_SURAHS_BN[cleanNum];
  const surahMeta: QuranSurahMeta =
    surahsMeta.find((s) => s.number === cleanNum) || {
      number: cleanNum,
      arabicName: '',
      englishName: `Surah ${cleanNum}`,
      bengaliName: bnFallbackMeta?.bnName || `সূরা ${cleanNum}`,
      meaningBengali: bnFallbackMeta?.meaning || '',
      revelationType: 'মক্কী',
      ayahCount: 0,
    };

  const editions: any[] = Array.isArray(multiEdition?.data) ? multiEdition.data : [];
  const uthmani = editions.find((e) => e?.edition?.identifier === 'quran-uthmani');
  const alafasy = editions.find((e) => e?.edition?.identifier === 'ar.alafasy');
  const bnCloud = editions.find((e) => e?.edition?.identifier === 'bn.bengali');
  const rwwadList: any[] = Array.isArray(rwwadData?.result) ? rwwadData.result : [];
  const rwwadByAyah = new Map<number, string>();
  for (const item of rwwadList) {
    const ayaNum = Number(item?.aya || 0);
    if (ayaNum > 0 && item?.translation) {
      rwwadByAyah.set(ayaNum, cleanBengaliQuranMeaning(String(item.translation)));
    }
  }

  // If Rowwad API missed, also try Quran.com Taisirul Quran (161) before falling back to Muhiuddin Khan (bn.bengali)
  let qcom161List: string[] = [];
  if (rwwadByAyah.size === 0) {
    const q161 = await fetchJsonSafe(
      `https://api.quran.com/api/v4/quran/translations/161?chapter_number=${cleanNum}`,
      9000
    );
    if (Array.isArray(q161?.translations)) {
      qcom161List = q161.translations.map((t: any) => cleanBengaliQuranMeaning(String(t?.text || '')));
    }
  }

  if (uthmani?.ayahs?.length) {
    const ayahs: QuranAyah[] = uthmani.ayahs.map((a: any, idx: number) => {
      const ayahNumInSurah = Number(a.numberInSurah || idx + 1);
      const globalNum = Number(a.number || alafasy?.ayahs?.[idx]?.number || 1);
      const arAudio = String(
        alafasy?.ayahs?.[idx]?.audio ||
          `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${globalNum}.mp3`
      ).trim();

      let arabicClean = String(a.text || '').replace(/\uFEFF/g, '').trim();
      // Uthmani edition embeds Bismillah into Ayah 1 for Surahs 2..114 (except 9); strip it cleanly since it appears in Surah header
      if (idx === 0 && cleanNum !== 1 && cleanNum !== 9) {
        arabicClean = arabicClean
          .replace(/^بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s*/u, '')
          .replace(/^بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ\s*/u, '')
          .trim();
      }

      const rwwadMeaning = rwwadByAyah.get(ayahNumInSurah);
      const meaning =
        rwwadMeaning ||
        qcom161List[idx] ||
        cleanBengaliQuranMeaning(String(bnCloud?.ayahs?.[idx]?.text || ''));

      return {
        numberInSurah: ayahNumInSurah,
        globalNumber: globalNum,
        arabic: arabicClean,
        bengaliPronunciation: transliterateQuranArabicToBengali(arabicClean),
        bengaliMeaning: meaning,
        audioUrl: arAudio,
      };
    });

    const result: QuranSurahData = {
      surah: {
        ...surahMeta,
        ayahCount: ayahs.length,
      },
      bismillahPre: cleanNum !== 1 && cleanNum !== 9,
      ayahs,
    };
    surahContentCache.set(cleanNum, { value: result, expiresAt: Date.now() + QURAN_CACHE_TTL_MS });
    return result;
  }

  return null;
}
