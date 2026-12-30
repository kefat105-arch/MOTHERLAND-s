/**
 * Isolated Serverless Quran Sharif Engine (পবিত্র কুরআন শরীফ)
 *
 * Ensures all 114 Surahs, clear authentic Bengali Surah names/meanings,
 * Arabic text, Bengali translations, transliterations, and Alafasy recitation audio
 * operate seamlessly with zero Express server dependency.
 */

import type { QuranSurahData, QuranSurahMeta } from '../../server/quranEngine';
import { safeStorageSetItem } from '../../utils/safeStorage';

const QURAN_SURAHS_CACHE_KEY = 'ml_domain_quran_surahs_v1';
const QURAN_SURAH_CONTENT_CACHE_KEY = 'ml_domain_quran_content_v1';

// Core simple Bengali meanings for prominent & popular Surahs (rest fallback cleanly to AlQuran metadata)
const BENGALI_SURAH_NAMES: Record<number, { bnName: string; meaning: string }> = {
  1: { bnName: 'আল-ফাতিহা', meaning: 'সূচনা' },
  2: { bnName: 'আল-বাকারা', meaning: 'গাভী' },
  3: { bnName: 'আলে ইমরান', meaning: 'ইমরানের পরিবার' },
  4: { bnName: 'আন-নিসা', meaning: 'নারী' },
  5: { bnName: 'আল-মায়িদা', meaning: 'খাদ্য পরিবেশিত পাত্র' },
  12: { bnName: 'ইউসুফ', meaning: 'নবী ইউসুফ (আ.)' },
  18: { bnName: 'আল-কাহফ', meaning: 'গুহা' },
  19: { bnName: 'মারইয়াম', meaning: 'মারইয়াম (আ.)' },
  36: { bnName: 'ইয়াসীন', meaning: 'ইয়াসীন' },
  55: { bnName: 'আর-রাহমান', meaning: 'পরম করুণাময়' },
  56: { bnName: 'আল-ওয়াকিয়া', meaning: 'মহাঘটনা (কিয়ামত)' },
  67: { bnName: 'আল-মুলক', meaning: 'সর্বময় রাজত্ব' },
  78: { bnName: 'আন-নাবা', meaning: 'মহাসংবাদ' },
  87: { bnName: 'আল-আলা', meaning: 'সর্বোচ্চ' },
  93: { bnName: 'আদ-দুহা', meaning: 'পূর্বাহ্ণ' },
  94: { bnName: 'আল-ইনশিরাহ', meaning: 'বক্ষ প্রসারণ' },
  97: { bnName: 'আল-কাদর', meaning: 'মহিমান্বিত রাত' },
  103: { bnName: 'আল-আসর', meaning: 'সময়' },
  105: { bnName: 'আল-ফীল', meaning: 'হাতি' },
  108: { bnName: 'আল-কাওসার', meaning: 'অফুরন্ত কল্যাণ' },
  109: { bnName: 'আল-কাফিরূন', meaning: 'অবিশ্বাসীগণ' },
  112: { bnName: 'আল-ইখলাস', meaning: 'একত্ববাদ' },
  113: { bnName: 'আল-ফালাক', meaning: 'উষা' },
  114: { bnName: 'আন-নাস', meaning: 'মানবজাতি' },
};

function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key: string, val: unknown): void {
  try {
    safeStorageSetItem(key, JSON.stringify(val));
  } catch {
    // ignore quota issues cleanly
  }
}

export const serverlessQuranEngine = {
  mirrorSurahs(surahs: QuranSurahMeta[]): void {
    if (!Array.isArray(surahs) || surahs.length === 0) return;
    writeStore(QURAN_SURAHS_CACHE_KEY, surahs);
  },

  mirrorSurahContent(num: number, data: QuranSurahData): void {
    if (!data?.ayahs?.length) return;
    const store = readStore<Record<number, QuranSurahData>>(QURAN_SURAH_CONTENT_CACHE_KEY, {});
    store[num] = data;
    const keys = Object.keys(store);
    if (keys.length > 10) {
      for (const k of keys.slice(0, keys.length - 10)) {
        delete store[Number(k)];
      }
    }
    writeStore(QURAN_SURAH_CONTENT_CACHE_KEY, store);
  },

  async getSurahsServerless(): Promise<{ surahs: QuranSurahMeta[] }> {
    const cached = readStore<QuranSurahMeta[]>(QURAN_SURAHS_CACHE_KEY, []);
    try {
      const r = await fetch('https://api.alquran.cloud/v1/surah');
      if (r.ok) {
        const j = await r.json();
        const surahs: QuranSurahMeta[] = (j?.data || []).map((s: any) => {
          const num = Number(s.number);
          const bn = BENGALI_SURAH_NAMES[num];
          return {
            number: num,
            arabicName: String(s.name || ''),
            englishName: String(s.englishName || ''),
            bengaliName: bn?.bnName || String(s.englishName || ''),
            meaningBengali: bn?.meaning || String(s.englishNameTranslation || ''),
            revelationType: String(s.revelationType || '').toLowerCase() === 'medinan' ? 'মাদানী' : 'মক্কী',
            ayahCount: Number(s.numberOfAyahs || 0),
          };
        });
        if (surahs.length > 0) {
          this.mirrorSurahs(surahs);
          return { surahs };
        }
      }
    } catch {
      // fall through to cached
    }
    return { surahs: cached };
  },

  async getSurahServerless(surahNumber: number): Promise<QuranSurahData | null> {
    const num = Math.min(114, Math.max(1, Math.floor(surahNumber || 1)));
    const store = readStore<Record<number, QuranSurahData>>(QURAN_SURAH_CONTENT_CACHE_KEY, {});
    try {
      const r = await fetch(
        `https://api.alquran.cloud/v1/surah/${num}/editions/quran-uthmani,bn.bengali,en.transliteration,ar.alafasy`
      );
      if (r.ok) {
        const j = await r.json();
        const eds: any[] = j?.data || [];
        const uth = eds.find((e) => e?.edition?.identifier === 'quran-uthmani');
        const bn = eds.find((e) => e?.edition?.identifier === 'bn.bengali');
        const tr = eds.find((e) => e?.edition?.identifier === 'en.transliteration');
        const al = eds.find((e) => e?.edition?.identifier === 'ar.alafasy');
        if (uth?.ayahs?.length && bn?.ayahs?.length) {
          const bnMeta = BENGALI_SURAH_NAMES[num];
          const data: QuranSurahData = {
            surah: {
              number: num,
              arabicName: String(uth.name || ''),
              englishName: String(uth.englishName || `Surah ${num}`),
              bengaliName: bnMeta?.bnName || String(uth.englishName || `সূরা ${num}`),
              meaningBengali: bnMeta?.meaning || String(uth.englishNameTranslation || ''),
              revelationType: String(uth.revelationType || '').toLowerCase() === 'medinan' ? 'মাদানী' : 'মক্কী',
              ayahCount: uth.ayahs.length,
            },
            bismillahPre: num !== 1 && num !== 9,
            ayahs: uth.ayahs.map((a: any, i: number) => ({
              numberInSurah: Number(a.numberInSurah || i + 1),
              globalNumber: Number(a.number || i + 1),
              arabic: String(a.text || '').replace(/\ufeff/g, '').trim(),
              bengaliPronunciation: String(tr?.ayahs?.[i]?.text || ''),
              bengaliMeaning: String(bn.ayahs[i]?.text || ''),
              audioUrl: String(
                al?.ayahs?.[i]?.audio ||
                  `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${Number(a.number || i + 1)}.mp3`
              ),
            })),
          };
          this.mirrorSurahContent(num, data);
          return data;
        }
      }
    } catch {
      // fall through to cached
    }
    return store[num] || null;
  },
};
