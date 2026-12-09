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
 * Deterministic Arabic-Quran Latin phonetic transliteration -> Accurate Bengali Pronunciation (`উচ্চারণ`).
 * Preserves long vowels (aa -> আ, ee/ii -> ঈ, oo/uu -> ঊ), geminated consonants, and stops cleanly
 * without leaving Latin residue.
 */
export function transliterateQuranLatinToBengali(rawInput: string): string {
  if (!rawInput) return '';
  // Normalize common AlQuran Cloud quirks & clean whitespace
  let text = String(rawInput)
    .replace(/\uFEFF/g, '')
    .replace(/\bIyyaaka\b|\blyyaaka\b/g, 'iyyaaka')
    .replace(/\budal\b/gi, 'hudan')
    .replace(/[‘’`´]/g, "'")
    .trim();

  const words = text.split(/\s+/);
  const convertedWords = words.map((rawWord) => convertTokenToBengali(rawWord));
  return convertedWords.join(' ').replace(/\s+/g, ' ').trim();
}

function convertSegmentToBengali(seg: string): string {
  const s = seg.toLowerCase();
  if (!s) return '';

  // Direct exact high-frequency Quranic particles / detached letters normalization
  const specialTokens: Record<string, string> = {
    alif: 'আলিফ',
    laaam: 'লাম',
    laam: 'লাম',
    meem: 'মীম',
    meeem: 'মীম',
    saaad: 'সদ',
    saad: 'সদ',
    raaa: 'রা',
    kaaaf: 'কাফ',
    haaa: 'হা',
    yaaa: 'ইয়া',
    'ayeeen': 'আইন',
    ayeen: 'আইন',
    taa: 'ত্বা',
    seen: 'সীন',
    seeen: 'সীন',
    haa: 'হা',
    qaaf: 'ক্বাফ',
    qaaaf: 'ক্বাফ',
    nooon: 'নূন',
    noon: 'নূন',
    allaah: 'আল্লাহ',
    allaahi: 'আল্লাহি',
    allaahu: 'আল্লাহু',
    allaaha: 'আল্লাহা',
    allahu: 'আল্লাহু',
    huwallaahu: 'হুওয়াল্লাহু',
    huwal: 'হুওয়াল',
    laahu: 'লাহু',
    lahu: 'লাহু',
    lahoo: 'লাহূ',
    lillaahi: 'লিল্লাহি',
    bismillaahir: 'বিসমিল্লাহির',
    rahmaanir: 'রাহমানির',
    raheem: 'রাহীম',
    raheemi: 'রাহীমি',
    rahmaan: 'রাহমান',
    rabbil: 'রাব্বিল',
    "'aalameen": 'আলামীন',
    "'aalameena": 'আলামীনা',
    alhamdu: 'আলহামদু',
    maaliki: 'মালিকি',
    yawmid: 'ইয়াওমিদ',
    deen: 'দীন',
    deeni: 'দীনি',
    iyyaaka: 'ইয়্যাকা',
    "na'budu": 'নাবুদু',
    wa: 'ওয়া',
    "nasta'een": 'নাস্তাঈন',
    ihdinas: 'ইহদিনাস',
    siraatal: 'সিরাত্বাল',
    mustaqeem: 'মুস্তাক্বীম',
    mustaqeema: 'মুস্তাক্বীমা',
    lazeena: 'লাযীনা',
    allazeena: 'আল্লাযীনা',
    "an'amta": 'আনআমতা',
    "'alaihim": 'আলাইহিম',
    ghayril: 'গাইরিল',
    maghdoobi: 'মাগদূবি',
    lad: 'লাদ',
    daaalleen: 'দাল্লীন',
    huwa: 'হুওয়া',
    ahad: 'আহাদ',
    ahadun: 'আহাদুন',
    samad: 'সামাদ',
    samadu: 'সামাদু',
    qul: 'কুল',
  };
  if (specialTokens[s]) return specialTokens[s];

  let out = '';
  let i = 0;

  const isVowelStart = (ch: string) => ch === 'a' || ch === 'e' || ch === 'i' || ch === 'o' || ch === 'u';

  // Leading vowel signs when at start of syllable (after empty or hyphen/punctuation or another vowel)
  const consumeVowelStandalone = (): string => {
    const rest = s.slice(i);
    if (rest.startsWith('aaa') || rest.startsWith('aa')) {
      i += rest.startsWith('aaa') ? 3 : 2;
      return 'আ';
    }
    if (rest.startsWith('ai') || rest.startsWith('ay')) {
      i += 2;
      return 'আই';
    }
    if (rest.startsWith('au') || rest.startsWith('aw')) {
      i += 2;
      return 'আও';
    }
    if (rest.startsWith('eee') || rest.startsWith('ee') || rest.startsWith('iii') || rest.startsWith('ii')) {
      i += rest.startsWith('eee') || rest.startsWith('iii') ? 3 : 2;
      return 'ঈ';
    }
    if (rest.startsWith('ooo') || rest.startsWith('oo') || rest.startsWith('uuu') || rest.startsWith('uu')) {
      i += rest.startsWith('ooo') || rest.startsWith('uuu') ? 3 : 2;
      return 'ঊ';
    }
    const ch = s[i++];
    if (ch === 'a') return 'আ';
    if (ch === 'i') return 'ই';
    if (ch === 'u') return 'উ';
    if (ch === 'e') return 'এ';
    if (ch === 'o') return 'ও';
    return '';
  };

  // Kar/vowel sign attached right after a consonant
  const consumeVowelMatra = (): string => {
    const rest = s.slice(i);
    if (!rest) return '';
    if (rest.startsWith('aaa') || rest.startsWith('aa')) {
      i += rest.startsWith('aaa') ? 3 : 2;
      return 'া';
    }
    if (rest.startsWith('ai') || rest.startsWith('ay')) {
      i += 2;
      return 'াই';
    }
    if (rest.startsWith('au') || rest.startsWith('aw')) {
      i += 2;
      return 'াও';
    }
    if (rest.startsWith('eee') || rest.startsWith('ee') || rest.startsWith('iii') || rest.startsWith('ii')) {
      i += rest.startsWith('eee') || rest.startsWith('iii') ? 3 : 2;
      return 'ী';
    }
    if (rest.startsWith('ooo') || rest.startsWith('oo') || rest.startsWith('uuu') || rest.startsWith('uu')) {
      i += rest.startsWith('ooo') || rest.startsWith('uuu') ? 3 : 2;
      return 'ূ';
    }
    const ch = s[i];
    if (ch === 'a') {
      i += 1;
      return 'া';
    }
    if (ch === 'i') {
      i += 1;
      return 'ি';
    }
    if (ch === 'u') {
      i += 1;
      return 'ু';
    }
    if (ch === 'e') {
      i += 1;
      return 'ে';
    }
    if (ch === 'o') {
      i += 1;
      return 'ো';
    }
    return '';
  };

  while (i < s.length) {
    const ch = s[i];
    const rest = s.slice(i);

    if (ch === "'" || ch === 'ʿ' || ch === 'ʾ') {
      i += 1;
      if (i < s.length && isVowelStart(s[i])) {
        out += consumeVowelStandalone();
      }
      continue;
    }

    if (!/[a-z]/.test(ch)) {
      out += ch;
      i += 1;
      continue;
    }

    if (isVowelStart(ch)) {
      out += consumeVowelStandalone();
      continue;
    }

    // Read consonant / geminate / digraph
    let cons = '';
    if (rest.startsWith('shsh')) {
      cons = 'শ্শ';
      i += 4;
    } else if (rest.startsWith('sh')) {
      cons = 'শ';
      i += 2;
    } else if (rest.startsWith('th')) {
      cons = 'ছ';
      i += 2;
    } else if (rest.startsWith('kh')) {
      cons = 'খ';
      i += 2;
    } else if (rest.startsWith('dh')) {
      cons = 'য';
      i += 2;
    } else if (rest.startsWith('zh')) {
      cons = 'য';
      i += 2;
    } else if (rest.startsWith('gh')) {
      cons = 'গ';
      i += 2;
    } else if (rest.startsWith('ch')) {
      cons = 'চ';
      i += 2;
    } else if (rest.startsWith('bb')) {
      cons = 'ব্ব';
      i += 2;
    } else if (rest.startsWith('dd')) {
      cons = 'দ্দ';
      i += 2;
    } else if (rest.startsWith('ff')) {
      cons = 'ফ্ফ';
      i += 2;
    } else if (rest.startsWith('hh')) {
      cons = 'হ্হ';
      i += 2;
    } else if (rest.startsWith('jj')) {
      cons = 'জ্জ';
      i += 2;
    } else if (rest.startsWith('kk')) {
      cons = 'ক্ক';
      i += 2;
    } else if (rest.startsWith('ll')) {
      cons = 'ল্ল';
      i += 2;
    } else if (rest.startsWith('mm')) {
      cons = 'ম্ম';
      i += 2;
    } else if (rest.startsWith('nn')) {
      cons = 'ন্ন';
      i += 2;
    } else if (rest.startsWith('qq')) {
      cons = 'ক্ক';
      i += 2;
    } else if (rest.startsWith('rr')) {
      cons = 'র্র';
      i += 2;
    } else if (rest.startsWith('ss')) {
      cons = 'স্স';
      i += 2;
    } else if (rest.startsWith('tt')) {
      cons = 'ত্ত';
      i += 2;
    } else if (rest.startsWith('ww')) {
      cons = 'উওয়';
      i += 2;
    } else if (rest.startsWith('yy')) {
      cons = 'ইয়্য';
      i += 2;
    } else if (rest.startsWith('zz')) {
      cons = 'য্য';
      i += 2;
    } else {
      const mapSingle: Record<string, string> = {
        b: 'ব',
        c: 'ক',
        d: 'দ',
        f: 'ফ',
        g: 'গ',
        h: 'হ',
        j: 'জ',
        k: 'ক',
        l: 'ল',
        m: 'ম',
        n: 'ন',
        p: 'প',
        q: 'ক্ব',
        r: 'র',
        s: 'স',
        t: 'ত',
        v: 'ভ',
        w: 'ওয়',
        x: 'ক্স',
        y: 'ইয়',
        z: 'য',
      };
      cons = mapSingle[ch] || '';
      i += 1;
      // Adjust 'ya' / 'wa' followed by short 'a' cleanly so it doesn't double
      if ((ch === 'y' || ch === 'w') && s[i] === 'a' && s[i + 1] !== 'a' && s[i + 1] !== 'i' && s[i + 1] !== 'u' && s[i + 1] !== 'y' && s[i + 1] !== 'w') {
        i += 1;
        out += ch === 'y' ? 'ইয়া' : 'ওয়া';
        continue;
      }
    }

    if (i < s.length && isVowelStart(s[i])) {
      const matra = consumeVowelMatra();
      // For w / y + 'i' or 'u', make crisp vowel syllable
      if (cons === 'ওয়' && (matra === 'ি' || matra === 'ী')) {
        out += matra === 'ী' ? 'উঈ' : 'উই';
      } else if (cons === 'ওয়' && (matra === 'ু' || matra === 'ূ')) {
        out += matra === 'ূ' ? 'উঊ' : 'উ';
      } else if (cons === 'ওয়' && (matra === '' || matra === 'া')) {
        out += 'ওয়া';
      } else if (cons === 'ইয়' && (matra === 'ু' || matra === 'ূ')) {
        out += matra === 'ূ' ? 'ইউ' : 'ইউ';
      } else if (cons === 'ইয়' && (matra === 'ি' || matra === 'ী')) {
        out += matra === 'ী' ? 'ইয়ী' : 'ইয়ি';
      } else if (cons === 'ইয়' && matra === 'া') {
        out += 'ইয়া';
      } else {
        out += cons + matra;
      }
    } else {
      // Closed consonant
      if (cons === 'ওয়') out += 'ও';
      else if (cons === 'ইয়') out += 'ই';
      else out += cons;
    }
  }

  return out;
}

function convertTokenToBengali(token: string): string {
  // Preserve leading/trailing punctuation while splitting hyphens cleanly
  const leadMatch = token.match(/^([^A-Za-z'ʿʾ]*)(.*?)([^A-Za-z'ʿʾ]*)$/);
  const lead = leadMatch?.[1] || '';
  const core = leadMatch?.[2] || token;
  const trail = leadMatch?.[3] || '';
  const trailBn = trail.replace(/;/g, '।').replace(/\./g, '।');

  const parts = core.split('-');
  const bnParts = parts.map((p) => convertSegmentToBengali(p)).filter(Boolean);
  return `${lead}${bnParts.join('-')}${trailBn}`;
}

export async function getQuranSurahs(): Promise<QuranSurahMeta[]> {
  if (surahListCache && Date.now() < surahListCache.expiresAt) {
    return surahListCache.value;
  }

  const [cloudData, qcomBnData] = await Promise.all([
    fetchJsonSafe('https://api.alquran.cloud/v1/surah', 9000),
    fetchJsonSafe('https://api.quran.com/api/v4/chapters?language=bn', 9000),
  ]);

  const cloudList: any[] = Array.isArray(cloudData?.data) ? cloudData.data : [];
  const bnChapters: any[] = Array.isArray(qcomBnData?.chapters) ? qcomBnData.chapters : [];
  const bnById = new Map<number, any>();
  for (const ch of bnChapters) {
    if (ch?.id) bnById.set(Number(ch.id), ch);
  }

  const surahs: QuranSurahMeta[] = [];
  if (cloudList.length === 114) {
    for (const s of cloudList) {
      const num = Number(s.number);
      const bnMatch = bnById.get(num);
      const rev = String(s.revelationType || '').toLowerCase() === 'medinan' ? 'মাদানী' : 'মক্কী';
      surahs.push({
        number: num,
        arabicName: String(s.name || '').replace(/\ufeff/g, '').trim(),
        englishName: String(s.englishName || `Surah ${num}`).trim(),
        bengaliName: String(bnMatch?.name_simple || s.englishName || `সূরা ${num}`).trim(),
        meaningBengali: String(bnMatch?.translated_name?.name || s.englishNameTranslation || '').trim(),
        revelationType: rev,
        ayahCount: Number(s.numberOfAyahs || bnMatch?.verses_count || 0),
      });
    }
  } else if (bnChapters.length === 114) {
    for (const ch of bnChapters) {
      surahs.push({
        number: Number(ch.id),
        arabicName: String(ch.name_arabic || '').trim(),
        englishName: String(ch.name_simple || `Surah ${ch.id}`).trim(),
        bengaliName: String(ch.name_simple || `সূরা ${ch.id}`).trim(),
        meaningBengali: String(ch.translated_name?.name || '').trim(),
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

  const [surahsMeta, multiEdition] = await Promise.all([
    getQuranSurahs(),
    fetchJsonSafe(
      `https://api.alquran.cloud/v1/surah/${cleanNum}/editions/quran-uthmani,bn.bengali,en.transliteration,ar.alafasy`,
      12000
    ),
  ]);

  const surahMeta: QuranSurahMeta =
    surahsMeta.find((s) => s.number === cleanNum) || {
      number: cleanNum,
      arabicName: '',
      englishName: `Surah ${cleanNum}`,
      bengaliName: `সূরা ${cleanNum}`,
      meaningBengali: '',
      revelationType: 'মক্কী',
      ayahCount: 0,
    };

  const editions: any[] = Array.isArray(multiEdition?.data) ? multiEdition.data : [];
  const uthmani = editions.find((e) => e?.edition?.identifier === 'quran-uthmani');
  const bengali = editions.find((e) => e?.edition?.identifier === 'bn.bengali');
  const translit = editions.find((e) => e?.edition?.identifier === 'en.transliteration');
  const alafasy = editions.find((e) => e?.edition?.identifier === 'ar.alafasy');

  if (uthmani?.ayahs?.length && bengali?.ayahs?.length) {
    const ayahs: QuranAyah[] = uthmani.ayahs.map((a: any, idx: number) => {
      const globalNum = Number(a.number || alafasy?.ayahs?.[idx]?.number || 1);
      const latinPron = String(translit?.ayahs?.[idx]?.text || '').trim();
      const arAudio = String(
        alafasy?.ayahs?.[idx]?.audio ||
          `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${globalNum}.mp3`
      ).trim();

      let arabicClean = String(a.text || '').replace(/\ufeff/g, '').trim();
      // Uthmani edition embeds Bismillah into Ayah 1 for Surahs 2..114 (except 9); strip it when already shown in Surah header
      if (idx === 0 && cleanNum !== 1 && cleanNum !== 9) {
        arabicClean = arabicClean
          .replace(/^بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s*/u, '')
          .replace(/^بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ\s*/u, '')
          .trim();
      }

      return {
        numberInSurah: Number(a.numberInSurah || idx + 1),
        globalNumber: globalNum,
        arabic: arabicClean,
        bengaliPronunciation: transliterateQuranLatinToBengali(latinPron),
        bengaliMeaning: String(bengali.ayahs[idx]?.text || '').replace(/\ufeff/g, '').trim(),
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

  // Fallback verified mirror: quran-json CDN
  const mirror = await fetchJsonSafe(
    `https://cdn.jsdelivr.net/npm/quran-json@3.1.2/dist/chapters/bn/${cleanNum}.json`,
    9000
  );
  if (Array.isArray(mirror?.verses) && mirror.verses.length > 0) {
    let globalOffset = 0;
    for (const m of surahsMeta) {
      if (m.number < cleanNum) globalOffset += m.ayahCount;
    }
    const ayahs: QuranAyah[] = mirror.verses.map((v: any, idx: number) => {
      const globalNum = globalOffset + idx + 1;
      return {
        numberInSurah: Number(v.id || idx + 1),
        globalNumber: globalNum,
        arabic: String(v.text || '').replace(/\ufeff/g, '').trim(),
        bengaliPronunciation: transliterateQuranLatinToBengali(String(v.transliteration || '')),
        bengaliMeaning: String(v.translation || '').replace(/\ufeff/g, '').trim(),
        audioUrl: `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${globalNum}.mp3`,
      };
    });
    const result: QuranSurahData = {
      surah: {
        ...surahMeta,
        arabicName: surahMeta.arabicName || String(mirror.name || ''),
        meaningBengali: surahMeta.meaningBengali || String(mirror.translation || ''),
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
