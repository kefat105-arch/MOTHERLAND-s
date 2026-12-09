export type BookCategory =
  | 'all'
  | 'literature'
  | 'novel'
  | 'poetry'
  | 'drama'
  | 'story'
  | 'education';

export type EducationCountry = 'all' | 'BD' | 'IN';
export type EducationClassLevel = 'all' | '1-5' | '6-8' | '9-10' | '11-12' | 'university';

export interface BookCatalogItem {
  id: string;
  source: 'wikisource' | 'openlibrary' | 'archive' | 'gutenberg' | 'nctb' | 'ncert' | 'wbbse';
  title: string;
  author: string;
  category: Exclude<BookCategory, 'all'>;
  categoryLabel: string;
  language: 'bn' | 'en' | 'bn-en';
  country?: 'BD' | 'IN' | 'GLOBAL';
  classLevel?: Exclude<EducationClassLevel, 'all'>;
  board?: string;
  year?: string;
  coverUrl?: string;
  summary: string;
  pageTitle?: string;
  workKey?: string;
  archiveId?: string;
  textUrl?: string;
  externalUrl: string;
  readableInApp: boolean;
}

export interface BookChapterLink {
  title: string;
  pageTitle: string;
  index: number;
}

export interface BookReaderContent {
  id: string;
  source: BookCatalogItem['source'];
  title: string;
  author: string;
  chapterTitle: string;
  chapters: BookChapterLink[];
  paragraphs: string[];
  embedUrl?: string;
  pdfUrl?: string;
  externalUrl: string;
  wordCount: number;
  readMinutes: number;
  hasMoreChapters?: boolean;
  nextOffset?: number;
}

export type MovieRegion =
  | 'all'
  | 'bangla_bd'
  | 'india'
  | 'pakistan'
  | 'nepal'
  | 'china'
  | 'korea'
  | 'japan'
  | 'hollywood'
  | 'kolkata_bn'
  | 'hindi_dub';

export type MovieGenre =
  | 'all'
  | 'action'
  | 'adventure'
  | 'comedy'
  | 'drama'
  | 'scifi'
  | 'romance'
  | 'thriller';

export type MovieFormatType = 'all' | 'movie' | 'drama_series';

export interface MovieCatalogItem {
  id: string;
  source: 'youtube' | 'dailymotion' | 'archive' | 'bilibili' | 'rutube';
  region: Exclude<MovieRegion, 'all' | 'kolkata_bn' | 'hindi_dub'>;
  regionLabel: string;
  genre: Exclude<MovieGenre, 'all'>;
  genreLabel: string;
  contentType: 'movie' | 'drama' | 'series';
  typeLabel: string;
  title: string;
  description: string;
  youtubeId?: string;
  embedUrl?: string;
  videoUrl?: string;
  thumbnailUrl: string;
  duration: string;
  durationSeconds: number;
  channelTitle: string;
  channelId?: string;
  year?: string;
  views: number;
  externalUrl: string;
}

export interface MovieDetailResult {
  movie?: MovieCatalogItem;
  episodes: MovieCatalogItem[];
  related: MovieCatalogItem[];
}

interface SearchYouTubeWebRichFn {
  (
    query: string,
    pageNum?: number,
    pageSize?: number,
    videoDuration?: string
  ): Promise<{ items: any[]; channels: any[]; videoIds: string[]; nextPageToken: string | null }>;
}

interface FetchFromYouTubeApiFn {
  (endpoint: string, params: Record<string, string>): Promise<any>;
}

interface BooksCacheEntry<T> {
  value: T;
  expiresAt: number;
}

const booksCatalogCache = new Map<string, BooksCacheEntry<BookCatalogItem[]>>();
const bookReaderCache = new Map<string, BooksCacheEntry<BookReaderContent>>();
const moviesCatalogCache = new Map<string, BooksCacheEntry<MovieCatalogItem[]>>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function readCache<T>(map: Map<string, BooksCacheEntry<T>>, key: string): T | null {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    map.delete(key);
    return null;
  }
  return hit.value;
}

function writeCache<T>(map: Map<string, BooksCacheEntry<T>>, key: string, value: T, maxSize = 180): void {
  if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function fetchJsonSafe(url: string, timeoutMs = 8500): Promise<any | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'MotherlandLibraryHub/1.0 (+https://motherland.social)',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchTextSafe(url: string, timeoutMs = 8500): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'MotherlandLibraryHub/1.0 (+https://motherland.social)',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripWikisourceHtmlToParagraphs(rawHtml: string): string[] {
  if (!rawHtml) return [];
  let cleaned = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<sup[^>]*class="[^"]*reference[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<span[^>]*class="[^"]*mw-editsection[^"]*"[^>]*>[\s\S]*?<\/span>/gi, '')
    .replace(/<div[^>]*class="[^"]*(?:ws-noexport|navigation|noprint|printfooter|catlinks|toc)[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<table[^>]*class="[^"]*(?:ws-header|headertemplate|metadata|infobox)[^"]*"[^>]*>[\s\S]*?<\/table>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h1|h2|h3|h4|li|blockquote|poem)>/gi, '\n\n');

  cleaned = decodeHtmlEntities(cleaned.replace(/<[^>]+>/g, ''));

  return cleaned
    .split(/\n{2,}/)
    .map((para) =>
      para
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
    )
    .filter((para) => {
      if (para.length < 3) return false;
      if (/^(উইকিসংকলন|পরিচ্ছেদ|সম্পাদনা|তথ্যসূত্র|আরও দেখুন|বহিঃসংযোগ|পূর্ববর্তী|পরবর্তী)$/i.test(para)) return false;
      return true;
    });
}

function formatDurationSeconds(sec: number): string {
  const clean = Math.max(0, Math.round(sec));
  const h = Math.floor(clean / 3600);
  const m = Math.floor((clean % 3600) / 60);
  const s = clean % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// ==========================================
// 1. BENGALI LITERATURE & EDUCATION CATALOG
// ==========================================

interface WikisourceSeedWork {
  pageTitle: string;
  title: string;
  author: string;
  category: 'novel' | 'poetry' | 'drama' | 'story';
  categoryLabel: string;
  year?: string;
  summary: string;
}

// Verified canonical pages on bn.wikisource.org (every entry links to a real UTF-8 Bengali Wikisource work)
const VERIFIED_BENGALI_WIKISOURCE_WORKS: WikisourceSeedWork[] = [
  {
    pageTitle: 'গোরা (রবীন্দ্রনাথ ঠাকুর)',
    title: 'গোরা',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'novel',
    categoryLabel: 'উপন্যাস',
    year: '১৯১০',
    summary: 'রবীন্দ্রনাথ ঠাকুরের কালজয়ী উপন্যাস — ঔপনিবেশিক বাংলায় ধর্ম, সমাজ ও আত্মপরিচয়ের অনুসন্ধান।',
  },
  {
    pageTitle: 'যোগাযোগ (রবীন্দ্রনাথ ঠাকুর)',
    title: 'যোগাযোগ',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'novel',
    categoryLabel: 'উপন্যাস',
    year: '১৯২৯',
    summary: 'মধুসূদন ও কুমুদিনীর ব্যক্তিত্বের সংঘাত এবং পারিবারিক মর্যাদার সূক্ষ্ম মনস্তাত্ত্বিক আখ্যান।',
  },
  {
    pageTitle: 'শ্রীকান্ত (প্রথম পর্ব)',
    title: 'শ্রীকান্ত (প্রথম পর্ব)',
    author: 'শরৎচন্দ্র চট্টোপাধ্যায়',
    category: 'novel',
    categoryLabel: 'উপন্যাস',
    year: '১৯১৭',
    summary: 'ভবঘুরে শ্রীকান্ত ও ইন্দ্রনাথের অমর ভ্রমণ ও জীবনগাথা — শরৎচন্দ্রের শ্রেষ্ঠ আখ্যান।',
  },
  {
    pageTitle: 'দেবদাস (শরৎচন্দ্র চট্টোপাধ্যায়)',
    title: 'দেবদাস',
    author: 'শরৎচন্দ্র চট্টোপাধ্যায়',
    category: 'novel',
    categoryLabel: 'উপন্যাস',
    year: '১৯১৭',
    summary: 'দেবদাস ও পার্বতীর চিরন্তন প্রেম ও বেদনার উপাখ্যান।',
  },
  {
    pageTitle: 'কপালকুণ্ডলা (বঙ্কিমচন্দ্র চট্টোপাধ্যায়, ১৮৭০)',
    title: 'কপালকুণ্ডলা',
    author: 'বঙ্কিমচন্দ্র চট্টোপাধ্যায়',
    category: 'novel',
    categoryLabel: 'উপন্যাস',
    year: '১৮৬৬',
    summary: 'বাংলা রোমান্টিক উপন্যাসের পথিকৃৎ — সমুদ্রতীরের অরণ্যচারিণী কপালকুণ্ডলার আখ্যান।',
  },
  {
    pageTitle: 'কড়ি ও কোমল (রবীন্দ্রনাথ ঠাকুর, ১৮৮৬)',
    title: 'কড়ি ও কোমল',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'poetry',
    categoryLabel: 'কবিতা',
    year: '১৮৮৬',
    summary: 'মরিতে চাহি না আমি সুন্দর ভুবনে — মানবজীবন ও সৌন্দর্যের কাব্যগ্রন্থ।',
  },
  {
    pageTitle: 'গীতাঞ্জলি (১৯১৩)',
    title: 'গীতাঞ্জলি',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'poetry',
    categoryLabel: 'কবিতা',
    year: '১৯১০',
    summary: 'নোবেল পুরস্কারপ্রাপ্ত অমর কাব্যগ্রন্থ — ভক্তি, প্রকৃতি ও মানবতাবোধের সুর।',
  },
  {
    pageTitle: 'সোনার তরী (১৮৯৩)',
    title: 'সোনার তরী',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'poetry',
    categoryLabel: 'কবিতা',
    year: '১৮৯৪',
    summary: 'পদ্মার পাড়ে রচিত রবীন্দ্রনাথের অবিস্মরণীয় কাব্যসংকলন।',
  },
  {
    pageTitle: 'অগ্নি-বীণা',
    title: 'অগ্নিবীণা',
    author: 'কাজী নজরুল ইসলাম',
    category: 'poetry',
    categoryLabel: 'কবিতা',
    year: '১৯২২',
    summary: 'বিদ্রোহী কবি কাজী নজরুল ইসলামের প্রথম ও যুগান্তকারী কাব্যগ্রন্থ — বিদ্রোহী ও প্রলয়োল্লাস।',
  },
  {
    pageTitle: 'সঞ্চয়িতা',
    title: 'সঞ্চয়িতা',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'poetry',
    categoryLabel: 'কবিতা',
    year: '১৯৩১',
    summary: 'রবীন্দ্রনাথ ঠাকুরের স্ব-নির্বাচিত শ্রেষ্ঠ কবিতা ও গানের বৃহৎ সংকলন।',
  },
  {
    pageTitle: 'সটীক মেঘনাদবধ কাব্য',
    title: 'মেঘনাদবধ কাব্য (সটীক)',
    author: 'মাইকেল মধুসূদন দত্ত',
    category: 'poetry',
    categoryLabel: 'কবিতা',
    year: '১৮৬১',
    summary: 'অমিত্রাক্ষর ছন্দে রচিত বাংলা সাহিত্যের শ্রেষ্ঠ আধুনিক মহাকাব্য।',
  },
  {
    pageTitle: 'রূপসী বাংলা',
    title: 'রূপসী বাংলা',
    author: 'জীবনানন্দ দাশ',
    category: 'poetry',
    categoryLabel: 'কবিতা',
    year: '১৯৫৭',
    summary: 'আবার আসিব ফিরে — বাংলার নদী, ঘাস ও শরতের অমিয় সনেট সংকলন।',
  },
  {
    pageTitle: 'ডাকঘর',
    title: 'ডাকঘর',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'drama',
    categoryLabel: 'নাটক',
    year: '১৯১২',
    summary: 'অসুস্থ বালক অমলের জানালা দিয়ে দেখা পৃথিবী ও অসীম মুক্তির প্রতীকী নাটক।',
  },
  {
    pageTitle: 'বিসর্জ্জন',
    title: 'বিসর্জন',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'drama',
    categoryLabel: 'নাটক',
    year: '১৮৯০',
    summary: 'ধর্মীয় অন্ধত্ব বনাম মানবতা ও করুণার দ্বন্দ্ব নিয়ে কালজয়ী কাব্যনাট্য।',
  },
  {
    pageTitle: 'নীলদর্পণ (প্রচার পুস্তিকা)',
    title: 'নীলদর্পণ',
    author: 'দীনবন্ধু মিত্র',
    category: 'drama',
    categoryLabel: 'নাটক',
    year: '১৮৬০',
    summary: 'বাংলার নীলচাষিদের ওপর নীলকরদের অত্যাচার ও প্রতিবাদের ঐতিহাসিক নাটক।',
  },
  {
    pageTitle: 'গল্পগুচ্ছ (প্রথম খণ্ড)',
    title: 'গল্পগুচ্ছ (প্রথম খণ্ড)',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'story',
    categoryLabel: 'গল্প ও প্রবন্ধ',
    year: '১৯০০',
    summary: 'কাবুলিওয়ালা, পোস্টমাস্টার, ছুটি ও সমাপ্তিসহ রবীন্দ্রনাথের অমর ছোটগল্পের ভাণ্ডার।',
  },
  {
    pageTitle: 'কাবুলিওয়ালা',
    title: 'কাবুলিওয়ালা',
    author: 'রবীন্দ্রনাথ ঠাকুর',
    category: 'story',
    categoryLabel: 'গল্প ও প্রবন্ধ',
    year: '১৮৯২',
    summary: 'রহমত ও মিনির মর্মস্পর্শী স্নেহ-ভালোবাসার চিরায়ত বাংলা ছোটগল্প।',
  },
  {
    pageTitle: 'সুকুমার সমগ্র রচনাবলী (প্রথম খণ্ড)',
    title: 'সুকুমার সমগ্র রচনাবলী',
    author: 'সুকুমার রায়',
    category: 'story',
    categoryLabel: 'গল্প ও প্রবন্ধ',
    year: '১৯২৩',
    summary: 'সুকুমার রায়ের অবিস্মরণীয় হাস্যরস, আবোল তাবোল ও হযবরল গল্পসমগ্র।',
  },
  {
    pageTitle: 'শরৎ-সাহিত্য-সংগ্রহ (দ্বিতীয় সম্ভার)',
    title: 'শরৎ-সাহিত্য-সংগ্রহ',
    author: 'শরৎচন্দ্র চট্টোপাধ্যায়',
    category: 'story',
    categoryLabel: 'গল্প ও প্রবন্ধ',
    year: '১৯২০',
    summary: 'শরৎচন্দ্র চট্টোপাধ্যায়ের জনপ্রিয় গল্প ও উপন্যাসের সংকলন।',
  },
];

// Official Curriculum Portals & Verified Public Textbook Catalog (Bangladesh NCTB + India WBBSE/WBCHSE/NCERT)
const CURRICULUM_EDUCATION_CATALOG: BookCatalogItem[] = [
  // Bangladesh (NCTB)
  {
    id: 'edu_bd_1_5_bangla',
    source: 'nctb',
    title: 'আমার বাংলা বই (প্রাথমিক শ্রেণি ১ম – ৫ম)',
    author: 'জাতীয় শিক্ষাক্রম ও পাঠ্যপুস্তক বোর্ড (NCTB)',
    category: 'education',
    categoryLabel: 'এডুকেশন · বাংলাদেশ',
    language: 'bn',
    country: 'BD',
    classLevel: '1-5',
    board: 'NCTB বাংলাদেশ',
    year: '২০২৫',
    summary: 'বাংলাদেশ জাতীয় শিক্ষাক্রম অনুযায়ী প্রাথমিক স্তরের (১ম থেকে ৫ম শ্রেণি) বাংলা, ইংরেজি ও গণিত পাঠ্যপুস্তক পোর্টাল।',
    externalUrl: 'https://nctb.portal.gov.bd/site/page/6169878e-2085-4996-b89f-7d39b86c79c6',
    readableInApp: false,
  },
  {
    id: 'edu_bd_6_8_all',
    source: 'nctb',
    title: 'মাধ্যমিক পাঠ্যপুস্তক — ৬ষ্ঠ, ৭ম ও ৮ম শ্রেণি',
    author: 'জাতীয় শিক্ষাক্রম ও পাঠ্যপুস্তক বোর্ড (NCTB)',
    category: 'education',
    categoryLabel: 'এডুকেশন · বাংলাদেশ',
    language: 'bn',
    country: 'BD',
    classLevel: '6-8',
    board: 'NCTB বাংলাদেশ',
    year: '২০২৫',
    summary: 'সাহিত্য কণিকা, গণিত, বিজ্ঞান ও ইতিহাসসহ ৬ষ্ঠ থেকে ৮ম শ্রেণির সরকারি এনসিটিবি পাঠ্যবইসমূহ।',
    externalUrl: 'https://nctb.portal.gov.bd/site/page/7a6021ea-17d7-4f88-ae34-3669e46c0a21',
    readableInApp: false,
  },
  {
    id: 'edu_bd_9_10_ssc',
    source: 'nctb',
    title: 'এসএসসি / ৯ম–১০ম শ্রেণি পাঠ্যপুস্তক (বিজ্ঞান, মানবিক ও ব্যবসায়)',
    author: 'জাতীয় শিক্ষাক্রম ও পাঠ্যপুস্তক বোর্ড (NCTB)',
    category: 'education',
    categoryLabel: 'এডুকেশন · বাংলাদেশ',
    language: 'bn-en',
    country: 'BD',
    classLevel: '9-10',
    board: 'NCTB বাংলাদেশ',
    year: '২০২৫',
    summary: 'বাংলা সাহিত্য, পদার্থবিজ্ঞান, রসায়ন, উচ্চতর গণিত, জীববিজ্ঞান ও ইংরেজি প্রথম-দ্বিতীয় পত্র।',
    externalUrl: 'https://nctb.portal.gov.bd/site/page/c469362f-01bc-40d9-af0c-c70565c8fc58',
    readableInApp: false,
  },
  {
    id: 'edu_bd_11_12_hsc',
    source: 'nctb',
    title: 'এইচএসসি / একাদশ–দ্বাদশ শ্রেণি পাঠ্যবই ও সহপাঠ',
    author: 'জাতীয় শিক্ষাক্রম ও পাঠ্যপুস্তক বোর্ড (NCTB)',
    category: 'education',
    categoryLabel: 'এডুকেশন · বাংলাদেশ',
    language: 'bn-en',
    country: 'BD',
    classLevel: '11-12',
    board: 'NCTB বাংলাদেশ',
    year: '২০২৫',
    summary: 'সাহিত্যপাঠ, লালসালু, সিরাজউদ্দৌলা, English For Today এবং আইসিটি সরকারি পাঠ্যপুস্তক।',
    externalUrl: 'https://nctb.portal.gov.bd/site/page/2821c03b-6b69-4138-b5d4-3bc2f2a6481b',
    readableInApp: false,
  },
  {
    id: 'edu_bd_univ_muktopath',
    source: 'nctb',
    title: 'মুক্তপাঠ ও বাংলাদেশ জাতীয় ই-তথ্যকোষ (অনার্স / বিসিএস)',
    author: 'a2i বাংলাদেশ · উচ্চশিক্ষা পোর্টাল',
    category: 'education',
    categoryLabel: 'এডুকেশন · বাংলাদেশ',
    language: 'bn-en',
    country: 'BD',
    classLevel: 'university',
    board: 'বিশ্ববিদ্যালয় ও বিসিএস',
    year: '২০২৫',
    summary: 'বিশ্ববিদ্যালয় স্তর, দক্ষতা উন্নয়ন, বাংলা সাহিত্য ও বিসিএস প্রস্তুতির জন্য উন্মুক্ত পাঠ্যসম্পদ।',
    externalUrl: 'https://muktopath.gov.bd/',
    readableInApp: false,
  },
  // India & West Bengal (WBBSE, WBCHSE, NCERT)
  {
    id: 'edu_in_wbbse_1_5',
    source: 'wbbse',
    title: 'পাতাবাহার, আমার বই ও সহজ পাঠ (পশ্চিমবঙ্গ ১ম – ৫ম শ্রেণি)',
    author: 'পশ্চিমবঙ্গ প্রাথমিক শিক্ষা পর্ষদ (WBBPE)',
    category: 'education',
    categoryLabel: 'এডুকেশন · পশ্চিমবঙ্গ / ভারত',
    language: 'bn',
    country: 'IN',
    classLevel: '1-5',
    board: 'বাংলার শিক্ষা (WB)',
    year: '২০২৫',
    summary: 'পশ্চিমবঙ্গ সরকারি বিদ্যালয়ের ১ম থেকে ৫ম শ্রেণির বাংলা পাতাবাহার, সহজ পাঠ ও আমার গণিত ই-টেক্সটবুক।',
    externalUrl: 'https://banglarshiksha.gov.in/Frontend/e_textbook',
    readableInApp: false,
  },
  {
    id: 'edu_in_wbbse_6_8',
    source: 'wbbse',
    title: 'সাহিত্যমেলা, পরিবেশ ও গণিতপ্রভা (WBBSE ৬ষ্ঠ – ৮ম শ্রেণি)',
    author: 'পশ্চিমবঙ্গ মধ্যশিক্ষা পর্ষদ (WBBSE)',
    category: 'education',
    categoryLabel: 'এডুকেশন · পশ্চিমবঙ্গ / ভারত',
    language: 'bn',
    country: 'IN',
    classLevel: '6-8',
    board: 'WBBSE পশ্চিমবঙ্গ',
    year: '২০২৫',
    summary: '৬ষ্ঠ, ৭ম ও ৮ম শ্রেণির সাহিত্যমেলা, ভাষাচর্চা, গণিতপ্রভা এবং ইতিহাস-ভূগোল ই-পাঠ্যবই।',
    externalUrl: 'https://wbbse.wb.gov.in/',
    readableInApp: false,
  },
  {
    id: 'edu_in_wbbse_9_10',
    source: 'wbbse',
    title: 'মাধ্যমিক পাঠ্যপুস্তক (WBBSE ৯ম – ১০ম শ্রেণি · বাংলা ও বিজ্ঞান)',
    author: 'পশ্চিমবঙ্গ মধ্যশিক্ষা পর্ষদ (WBBSE)',
    category: 'education',
    categoryLabel: 'এডুকেশন · পশ্চিমবঙ্গ / ভারত',
    language: 'bn-en',
    country: 'IN',
    classLevel: '9-10',
    board: 'WBBSE মাধ্যমিক',
    year: '২০২৫',
    summary: 'সাহিত্য সঞ্চয়ন, কোনি, ভৌতবিজ্ঞান, জীবনবিজ্ঞান ও গণিত প্রকাশ — পশ্চিমবঙ্গ মাধ্যমিক সিলেবাস।',
    externalUrl: 'https://banglarshiksha.gov.in/Frontend/e_textbook',
    readableInApp: false,
  },
  {
    id: 'edu_in_wbchse_11_12',
    source: 'wbbse',
    title: 'উচ্চমাধ্যমিক পাঠ্যপুস্তক (WBCHSE একাদশ – দ্বাদশ শ্রেণি)',
    author: 'পশ্চিমবঙ্গ উচ্চমাধ্যমিক শিক্ষা সংসদ',
    category: 'education',
    categoryLabel: 'এডুকেশন · পশ্চিমবঙ্গ / ভারত',
    language: 'bn-en',
    country: 'IN',
    classLevel: '11-12',
    board: 'WBCHSE উচ্চমাধ্যমিক',
    year: '২০২৫',
    summary: 'সেমিস্টার পদ্ধতিসহ একাদশ-দ্বাদশ শ্রেণির বাংলা সাহিত্য চর্চা, পদার্থবিদ্যা, রসায়ন ও ইতিহাস।',
    externalUrl: 'https://wbchse.wb.gov.in/',
    readableInApp: false,
  },
  {
    id: 'edu_in_ncert_all',
    source: 'ncert',
    title: 'NCERT Official E-Books & ePathshala (Class 1 – 12)',
    author: 'National Council of Educational Research and Training (India)',
    category: 'education',
    categoryLabel: 'এডুকেশন · ভারত (NCERT)',
    language: 'en',
    country: 'IN',
    classLevel: '11-12',
    board: 'NCERT / CBSE India',
    year: '২০২৫',
    summary: 'Class 1 to 12 official NCERT Mathematics, Physics, Chemistry, Biology, Economics & Social Science PDFs.',
    externalUrl: 'https://ncert.nic.in/textbook.php',
    readableInApp: false,
  },
  {
    id: 'edu_in_ndli_univ',
    source: 'ncert',
    title: 'National Digital Library of India (NDLI — University & WBCS/UPSC)',
    author: 'IIT Kharagpur · Ministry of Education India',
    category: 'education',
    categoryLabel: 'এডুকেশন · ভারত (উচ্চশিক্ষা)',
    language: 'bn-en',
    country: 'IN',
    classLevel: 'university',
    board: 'NDLI India',
    year: '২০২৫',
    summary: 'লক্ষ লক্ষ বাংলা ও ইংরেজি একাডেমিক বই, গবেষণা প্রবন্ধ ও বিশ্ববিদ্যালয়ের পাঠ্যবইয়ের ডিজিটাল সংগ্রহ।',
    externalUrl: 'https://ndl.iitkgp.ac.in/',
    readableInApp: false,
  },
];

function wikisourceSeedToItem(w: WikisourceSeedWork): BookCatalogItem {
  return {
    id: `ws_${encodeURIComponent(w.pageTitle)}`,
    source: 'wikisource',
    title: w.title,
    author: w.author,
    category: w.category,
    categoryLabel: w.categoryLabel,
    language: 'bn',
    country: 'GLOBAL',
    year: w.year,
    summary: w.summary,
    pageTitle: w.pageTitle,
    externalUrl: `https://bn.wikisource.org/wiki/${encodeURIComponent(w.pageTitle)}`,
    readableInApp: true,
  };
}

async function fetchWikisourceCategory(categoryName: string, catKey: 'novel' | 'poetry' | 'drama' | 'story', catLabel: string): Promise<BookCatalogItem[]> {
  const url = `https://bn.wikisource.org/w/api.php?action=query&list=categorymembers&cmtitle=${encodeURIComponent(categoryName)}&cmnamespace=0&cmlimit=18&format=json&origin=*`;
  const data = await fetchJsonSafe(url, 6500);
  const members = Array.isArray(data?.query?.categorymembers) ? data.query.categorymembers : [];
  return members
    .filter((m: any) => m?.title && !String(m.title).includes('/'))
    .map((m: any) => {
      const title = String(m.title).trim();
      return {
        id: `ws_${encodeURIComponent(title)}`,
        source: 'wikisource' as const,
        title,
        author: 'উইকিসংকলন (বাংলা সাহিত্য)',
        category: catKey,
        categoryLabel: catLabel,
        language: 'bn' as const,
        country: 'GLOBAL' as const,
        summary: `বাংলা উইকিসংকলন থেকে পূর্ণাঙ্গ পাঠযোগ্য ${catLabel}: ${title}`,
        pageTitle: title,
        externalUrl: `https://bn.wikisource.org/wiki/${encodeURIComponent(title)}`,
        readableInApp: true,
      };
    });
}

async function searchWikisourceLive(query: string): Promise<BookCatalogItem[]> {
  const clean = query.trim();
  if (!clean) return [];
  const url = `https://bn.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(clean)}&srnamespace=0&srlimit=16&format=json&origin=*`;
  const data = await fetchJsonSafe(url, 6500);
  const results = Array.isArray(data?.query?.search) ? data.query.search : [];
  const items: BookCatalogItem[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    const rawTitle = String(r?.title || '').trim();
    const baseTitle = rawTitle.split('/')[0];
    if (!baseTitle || seen.has(baseTitle)) continue;
    seen.add(baseTitle);
    const snippet = decodeHtmlEntities(String(r?.snippet || '').replace(/<[^>]+>/g, '')).trim();
    items.push({
      id: `ws_${encodeURIComponent(baseTitle)}`,
      source: 'wikisource',
      title: baseTitle,
      author: 'বাংলা উইকিসংকলন',
      category: 'literature',
      categoryLabel: 'বাংলা সাহিত্য',
      language: 'bn',
      country: 'GLOBAL',
      summary: snippet || `উইকিসংকলনে সংরক্ষিত পূর্ণাঙ্গ বাংলা রচনা: ${baseTitle}`,
      pageTitle: baseTitle,
      externalUrl: `https://bn.wikisource.org/wiki/${encodeURIComponent(baseTitle)}`,
      readableInApp: true,
    });
  }
  return items;
}

async function searchOpenLibraryBooks(query: string, limit = 16, countryHint?: 'BD' | 'IN', page = 1): Promise<BookCatalogItem[]> {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=${limit}&page=${page}&fields=key,title,author_name,first_publish_year,cover_i,ia,has_fulltext,language,subject`;
  const data = await fetchJsonSafe(url, 7500);
  const docs = Array.isArray(data?.docs) ? data.docs : [];
  return docs
    .filter((d: any) => d?.title && d?.key)
    .map((d: any) => {
      const iaList = Array.isArray(d.ia) ? d.ia : [];
      const archiveId = iaList[0] ? String(iaList[0]) : undefined;
      const author = Array.isArray(d.author_name) && d.author_name.length > 0 ? d.author_name.slice(0, 2).join(', ') : 'Unknown Author';
      const coverUrl = d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined;
      const langs = Array.isArray(d.language) ? d.language : [];
      const isBn = langs.includes('ben') || /[\u0980-\u09FF]/.test(String(d.title || ''));
      const workKey = String(d.key);
      return {
        id: archiveId ? `arch_${archiveId}` : `ol_${workKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        source: archiveId ? 'archive' : 'openlibrary',
        title: String(d.title).trim(),
        author,
        category: countryHint ? 'education' : 'literature',
        categoryLabel: countryHint
          ? countryHint === 'BD'
            ? 'এডুকেশন · বাংলাদেশ'
            : 'এডুকেশন · ভারত'
          : isBn
            ? 'দুই বাংলার সাহিত্য'
            : 'বই ও গ্রন্থাগার',
        language: isBn ? 'bn' : 'en',
        country: countryHint || 'GLOBAL',
        year: d.first_publish_year ? String(d.first_publish_year) : undefined,
        coverUrl,
        summary: Array.isArray(d.subject) && d.subject.length > 0
          ? d.subject.slice(0, 4).join(' · ')
          : `${author} রচিত প্রকাশিত বই ও গ্রন্থ।`,
        workKey,
        archiveId,
        externalUrl: archiveId ? `https://archive.org/details/${encodeURIComponent(archiveId)}` : `https://openlibrary.org${workKey}`,
        readableInApp: true,
      } as BookCatalogItem;
    });
}

async function searchArchiveOrgBooks(
  query: string,
  options: { category?: BookCategory; country?: EducationCountry; classLevel?: EducationClassLevel; rows?: number; page?: number } = {}
): Promise<BookCatalogItem[]> {
  const rows = options.rows || 14;
  const pg = Math.max(1, options.page || 1);
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(`(${query}) AND mediatype:texts`)}&fl[]=identifier,title,creator,year,subject,language,description&sort[]=downloads+desc&rows=${rows}&page=${pg}&output=json`;
  const data = await fetchJsonSafe(url, 8000);
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  return docs
    .filter((d: any) => d?.identifier && d?.title)
    .map((d: any) => {
      const identifier = String(d.identifier);
      const rawDesc = Array.isArray(d.description) ? d.description[0] : d.description;
      const cleanDesc = decodeHtmlEntities(String(rawDesc || '').replace(/<[^>]+>/g, '')).trim().slice(0, 180);
      const titleStr = Array.isArray(d.title) ? String(d.title[0]) : String(d.title);
      const creatorStr = Array.isArray(d.creator) ? d.creator.slice(0, 2).join(', ') : String(d.creator || 'Digital Library');
      const isEdu = options.category === 'education';
      return {
        id: `arch_${identifier}`,
        source: 'archive' as const,
        title: titleStr.trim(),
        author: creatorStr.trim(),
        category: isEdu ? 'education' : 'literature',
        categoryLabel: isEdu
          ? options.country === 'IN'
            ? 'এডুকেশন · ভারত'
            : options.country === 'BD'
              ? 'এডুকেশন · বাংলাদেশ'
              : 'এডুকেশন ও পাঠ্যবই'
          : 'ই-লাইব্রেরি বই',
        language: /[\u0980-\u09FF]/.test(titleStr) || String(d.language || '').toLowerCase().includes('ben') ? 'bn' : 'bn-en',
        country: options.country === 'BD' || options.country === 'IN' ? options.country : 'GLOBAL',
        classLevel: options.classLevel && options.classLevel !== 'all' ? options.classLevel : undefined,
        year: d.year ? String(d.year) : undefined,
        coverUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        summary: cleanDesc || `ইন্টারনেট আর্কাইভ থেকে সরাসরি পড়ার উপযোগী সম্পূর্ণ ডিজিটাল বই (${creatorStr}).`,
        archiveId: identifier,
        externalUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
        readableInApp: true,
      };
    });
}

async function searchGutendexBooks(query = '', page = 1): Promise<BookCatalogItem[]> {
  const qs = query.trim()
    ? `search=${encodeURIComponent(query.trim())}&page=${page}`
    : `languages=en&sort=popular&page=${page}`;
  const data = await fetchJsonSafe(`https://gutendex.com/books/?${qs}`, 7500);
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .filter((b: any) => b?.id && b?.title)
    .slice(0, 16)
    .map((b: any) => {
      const formats = b?.formats || {};
      const textUrl =
        formats['text/plain; charset=utf-8'] ||
        formats['text/plain; charset=us-ascii'] ||
        formats['text/plain'] ||
        undefined;
      const coverUrl = formats['image/jpeg'] || undefined;
      const authorName =
        Array.isArray(b?.authors) && b.authors[0]?.name
          ? String(b.authors[0].name).replace(/,\s*/g, ' ').trim()
          : 'Classic Author';
      const subj = Array.isArray(b?.subjects) && b.subjects.length > 0 ? String(b.subjects[0]).split('--')[0].trim() : 'বিশ্বসাহিত্য';
      return {
        id: `gut_${b.id}`,
        source: 'gutenberg' as const,
        title: String(b.title).trim(),
        author: authorName,
        category: 'novel' as const,
        categoryLabel: subj || 'বিশ্বসাহিত্য',
        language: 'en' as const,
        country: 'GLOBAL' as const,
        coverUrl,
        summary: `${authorName} রচিত বিশ্বখ্যাত গ্রন্থ (${subj}) — সম্পূর্ণ বইটি সরাসরি পৃষ্ঠা উল্টে পড়া যাবে।`,
        textUrl: typeof textUrl === 'string' ? textUrl : undefined,
        externalUrl: `https://www.gutenberg.org/ebooks/${b.id}`,
        readableInApp: true,
      };
    });
}

const BOOK_SUGGESTION_TOPICS = [
  'Humayun Ahmed Rabindranath Bengali',
  'Satyajit Ray Feluda Adventure Bengali',
  'Bankimchandra Sarat Chandra Bangla novel',
  'Kazi Nazrul Islam Jibanananda Das poem',
  'Sherlock Holmes Mystery Adventure classic',
  'Science History Universe Astronomy',
  'Philosophy Biography Autobiography',
  'Shakespeare World Classics Drama',
];

export async function getBooksCatalog(params: {
  category?: BookCategory;
  country?: EducationCountry;
  classLevel?: EducationClassLevel;
  q?: string;
  page?: number;
  suggestSeed?: number;
}): Promise<{ items: BookCatalogItem[]; page: number; hasMore: boolean; suggestions: BookCatalogItem[] }> {
  const category: BookCategory = params.category || 'all';
  const country: EducationCountry = params.country || 'all';
  const classLevel: EducationClassLevel = params.classLevel || 'all';
  const q = String(params.q || '').trim();
  const page = Math.max(1, Number(params.page || 1));
  const suggestSeed = Math.max(0, Number(params.suggestSeed || 0));

  const cacheKey = `books:${category}:${country}:${classLevel}:${q.toLowerCase()}:${page}:${suggestSeed}`;
  const cached = readCache(booksCatalogCache, cacheKey);
  if (cached) {
    return {
      items: cached,
      page,
      hasMore: !q || cached.length >= 8,
      suggestions: cached.slice(0, 12),
    };
  }

  let results: BookCatalogItem[] = [];
  const rotTopic = BOOK_SUGGESTION_TOPICS[(page - 1 + suggestSeed) % BOOK_SUGGESTION_TOPICS.length];

  if (q) {
    const [wsLive, olLive, archLive, gutLive] = await Promise.all([
      page === 1 ? searchWikisourceLive(q) : Promise.resolve([]),
      searchOpenLibraryBooks(q, 14, undefined, page),
      searchArchiveOrgBooks(q, { category, country, classLevel, rows: 12, page }),
      searchGutendexBooks(q, page),
    ]);
    const localCurated =
      page === 1
        ? [...VERIFIED_BENGALI_WIKISOURCE_WORKS.map(wikisourceSeedToItem), ...CURRICULUM_EDUCATION_CATALOG].filter((b) => {
            const hay = `${b.title} ${b.author} ${b.summary} ${b.board || ''}`.toLowerCase();
            return hay.includes(q.toLowerCase());
          })
        : [];
    results = [...localCurated, ...wsLive, ...gutLive, ...olLive, ...archLive];
  } else if (category === 'education') {
    const filteredPortals =
      page === 1
        ? CURRICULUM_EDUCATION_CATALOG.filter((b) => {
            if (country !== 'all' && b.country !== country) return false;
            if (classLevel !== 'all' && b.classLevel !== classLevel) return false;
            return true;
          })
        : [];

    const eduQueries: string[] = [];
    if (country === 'BD' || country === 'all') {
      eduQueries.push(
        classLevel === '1-5'
          ? 'NCTB Bangla textbook Bangladesh primary'
          : classLevel === '9-10'
            ? 'NCTB SSC Bangladesh textbook science math'
            : classLevel === '11-12'
              ? 'NCTB HSC Bangladesh textbook'
              : classLevel === 'university'
                ? 'Bangladesh university BCS general knowledge'
                : 'NCTB Bangladesh textbook'
      );
    }
    if (country === 'IN' || country === 'all') {
      eduQueries.push(
        classLevel === '9-10'
          ? 'NCERT class 10 WBBSE Madhyamik textbook'
          : classLevel === '11-12'
            ? 'NCERT class 12 physics mathematics textbook'
            : classLevel === '1-5'
              ? 'West Bengal primary sahaj path NCERT primary'
              : 'NCERT textbook WBBSE West Bengal'
      );
    }

    const archiveBatches = await Promise.all(
      eduQueries.map((eq) =>
        searchArchiveOrgBooks(eq, {
          category: 'education',
          country: country === 'all' ? undefined : country,
          classLevel,
          rows: 12,
          page,
        })
      )
    );
    results = [...filteredPortals, ...archiveBatches.flat()];
  } else if (page > 1) {
    // Deep pagination: bring fresh waves from Gutenberg, OpenLibrary & Internet Archive across rotating topics!
    const [gutMore, olMore, archMore] = await Promise.all([
      searchGutendexBooks(category === 'all' || category === 'literature' ? '' : category, page),
      searchOpenLibraryBooks(rotTopic, 14, undefined, page),
      searchArchiveOrgBooks(rotTopic, { category: 'literature', rows: 14, page }),
    ]);
    results = [...gutMore, ...olMore, ...archMore];
  } else {
    // Page 1 Literature / Home: combine verified Bengali classics + live Wikisource + OpenLibrary + Archive + Gutenberg
    const curatedLit = VERIFIED_BENGALI_WIKISOURCE_WORKS.map(wikisourceSeedToItem).filter(
      (b) => category === 'all' || category === 'literature' || b.category === category
    );

    const promises: Promise<BookCatalogItem[]>[] = [];
    if (category === 'novel' || category === 'all' || category === 'literature') {
      promises.push(fetchWikisourceCategory('বিষয়শ্রেণী:উপন্যাস', 'novel', 'উপন্যাস'));
    }
    if (category === 'poetry' || category === 'all' || category === 'literature') {
      promises.push(fetchWikisourceCategory('বিষয়শ্রেণী:কবিতা', 'poetry', 'কবিতা'));
    }
    if (category === 'drama' || category === 'all' || category === 'literature') {
      promises.push(fetchWikisourceCategory('বিষয়শ্রেণী:নাটক', 'drama', 'নাটক'));
    }
    if (category === 'story' || category === 'all' || category === 'literature') {
      promises.push(fetchWikisourceCategory('বিষয়শ্রেণী:ছোটগল্প', 'story', 'গল্প ও প্রবন্ধ'));
    }
    if (category === 'all' || category === 'literature' || category === 'novel') {
      promises.push(searchOpenLibraryBooks(rotTopic, 16, undefined, 1));
      promises.push(searchArchiveOrgBooks('Bengali Sahitya Banglar Boi', { category: 'literature', rows: 14, page: 1 }));
      promises.push(searchGutendexBooks('', 1 + (suggestSeed % 3)));
    } else {
      promises.push(searchGutendexBooks(category, 1));
    }

    const fetchedLists = await Promise.all(promises);
    const interleaveEdu = category === 'all' ? CURRICULUM_EDUCATION_CATALOG.slice(0, 4) : [];
    results = [...curatedLit, ...fetchedLists.flat(), ...interleaveEdu];
  }

  // Deduplicate cleanly by normalized title + source
  const deduped: BookCatalogItem[] = [];
  const seenKeys = new Set<string>();
  for (const item of results) {
    const key = `${item.id}::${item.title.toLowerCase().trim()}`;
    const titleKey = item.title.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seenKeys.has(key) || seenKeys.has(titleKey)) continue;
    seenKeys.add(key);
    seenKeys.add(titleKey);
    deduped.push(item);
  }

  // Interleave languages/sources gently on page 1 so Bengali classics + illustrated world classics appear side by side
  const suggestions = deduped
    .filter((b) => b.readableInApp)
    .slice(suggestSeed > 0 ? 4 : 0, (suggestSeed > 0 ? 4 : 0) + 12);

  writeCache(booksCatalogCache, cacheKey, deduped);
  return {
    items: deduped,
    page,
    hasMore: deduped.length >= 6,
    suggestions: suggestions.length > 0 ? suggestions : deduped.slice(0, 10),
  };
}

export async function getBookReaderContent(params: {
  id: string;
  source: BookCatalogItem['source'];
  title: string;
  pageTitle?: string;
  chapterTitle?: string;
  chapterOffset?: number;
  workKey?: string;
  archiveId?: string;
  textUrl?: string;
  author?: string;
  externalUrl?: string;
}): Promise<BookReaderContent> {
  const source = params.source || 'wikisource';
  const offset = Math.max(0, Number(params.chapterOffset || 0));
  const activePage = String(params.chapterTitle || params.pageTitle || params.title || '').trim();
  const cacheKey = `read:${source}:${params.id}:${activePage}:${offset}:${params.archiveId || ''}:${params.textUrl || ''}`;
  const cached = readCache(bookReaderCache, cacheKey);
  if (cached) return cached;

  const fallbackUrl =
    params.externalUrl ||
    (params.archiveId
      ? `https://archive.org/details/${encodeURIComponent(params.archiveId)}`
      : params.workKey
        ? `https://openlibrary.org${params.workKey}`
        : `https://bn.wikisource.org/wiki/${encodeURIComponent(activePage)}`);

  // 0. Project Gutenberg full plain-text book reader (continuous multi-chunk book flow)
  if (source === 'gutenberg') {
    let txtUrl = params.textUrl;
    if (!txtUrl) {
      const gutId = params.id.replace(/^gut_/, '');
      const gMeta = await fetchJsonSafe(`https://gutendex.com/books/${encodeURIComponent(gutId)}`, 6500);
      const fmts = gMeta?.formats || {};
      txtUrl =
        fmts['text/plain; charset=utf-8'] ||
        fmts['text/plain; charset=us-ascii'] ||
        fmts['text/plain'] ||
        undefined;
    }
    let paragraphs: string[] = [];
    let hasMoreChapters = false;
    if (txtUrl && /^https?:\/\//i.test(txtUrl)) {
      const rawTxt = await fetchTextSafe(txtUrl, 9000);
      if (rawTxt) {
        let body = rawTxt;
        const startIdx = body.search(/\*\*\*\s*START OF (THIS|THE) PROJECT GUTENBERG/i);
        if (startIdx >= 0) {
          const lineEnd = body.indexOf('\n', startIdx);
          if (lineEnd >= 0) body = body.slice(lineEnd + 1);
        }
        const endIdx = body.search(/\*\*\*\s*END OF (THIS|THE) PROJECT GUTENBERG/i);
        if (endIdx > 0) body = body.slice(0, endIdx);
        const allParas = body
          .split(/\r?\n\s*\r?\n/)
          .map((p) => p.replace(/\s+/g, ' ').trim())
          .filter((p) => p.length > 15);
        const chunkSize = 240;
        const sliceStart = offset * chunkSize;
        paragraphs = allParas.slice(sliceStart, sliceStart + chunkSize);
        hasMoreChapters = sliceStart + chunkSize < allParas.length;
      }
    }
    if (paragraphs.length === 0 && offset === 0) {
      paragraphs = [`${params.title} — বিশ্বসাহিত্য সংগ্রহ। সম্পূর্ণ সংস্করণ দেখতে নিচের উৎস লিংকে যান।`];
    }
    const wordCount = paragraphs.join(' ').split(/\s+/).length;
    const out: BookReaderContent = {
      id: params.id,
      source: 'gutenberg',
      title: params.title,
      author: params.author || 'Classic Literature',
      chapterTitle: offset > 0 ? `অংশ ${offset + 1}` : 'সম্পূর্ণ সংস্করণ',
      chapters: [],
      paragraphs,
      externalUrl: fallbackUrl,
      wordCount,
      readMinutes: Math.max(2, Math.ceil(wordCount / 180)),
      hasMoreChapters,
      nextOffset: hasMoreChapters ? offset + 1 : undefined,
    };
    writeCache(bookReaderCache, cacheKey, out);
    return out;
  }

  // 1. Wikisource continuous whole-book Bengali reader (automatically stitches sequential chapters!)
  if (source === 'wikisource' && activePage) {
    const baseRoot = String(params.pageTitle || params.title || activePage).split('/')[0];
    const parseUrl = `https://bn.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(activePage)}&prop=text|sections|links&redirects=1&format=json&origin=*`;
    const parseData = await fetchJsonSafe(parseUrl, 9000);
    const parsed = parseData?.parse;

    let subpageChapters: BookChapterLink[] = [];
    const rootParseData =
      activePage === baseRoot
        ? parseData
        : await fetchJsonSafe(
            `https://bn.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(baseRoot)}&prop=links&redirects=1&format=json&origin=*`,
            6500
          );
    const rootLinks = Array.isArray(rootParseData?.parse?.links) ? rootParseData.parse.links : [];
    const resolvedRootTitle = String(rootParseData?.parse?.title || baseRoot).trim();
    const seenChap = new Set<string>();
    for (const lnk of rootLinks) {
      const lt = String(lnk?.['*'] || '').trim();
      if (
        lnk?.exists !== undefined &&
        (lt.startsWith(`${baseRoot}/`) || lt.startsWith(`${resolvedRootTitle}/`)) &&
        !seenChap.has(lt)
      ) {
        seenChap.add(lt);
        const prefixLen = lt.startsWith(`${resolvedRootTitle}/`) ? resolvedRootTitle.length + 1 : baseRoot.length + 1;
        subpageChapters.push({
          title: lt.slice(prefixLen),
          pageTitle: lt,
          index: subpageChapters.length + 1,
        });
      }
    }

    let finalPageTitle = parsed?.title || activePage;
    let paragraphs = stripWikisourceHtmlToParagraphs(parsed?.text?.['*'] || '');

    // If disambiguation page ("নামে বিভিন্ন লেখক"), follow first matching full work link
    if (!params.chapterTitle && subpageChapters.length === 0 && /বিভিন্ন লেখক|দ্ব্যর্থতা/.test(paragraphs.join(' '))) {
      const altCandidate = rootLinks.find(
        (lnk: any) =>
          lnk?.exists !== undefined &&
          String(lnk?.['*'] || '').includes(baseRoot) &&
          !String(lnk?.['*'] || '').includes(':')
      );
      if (altCandidate?.['*']) {
        const altTitle = String(altCandidate['*']).trim();
        const altData = await fetchJsonSafe(
          `https://bn.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(altTitle)}&prop=text|links&redirects=1&format=json&origin=*`,
          9000
        );
        const altLinks = Array.isArray(altData?.parse?.links) ? altData.parse.links : [];
        for (const al of altLinks) {
          const lt = String(al?.['*'] || '').trim();
          if (al?.exists !== undefined && lt.startsWith(`${altTitle}/`) && !seenChap.has(lt)) {
            seenChap.add(lt);
            subpageChapters.push({
              title: lt.slice(altTitle.length + 1),
              pageTitle: lt,
              index: subpageChapters.length + 1,
            });
          }
        }
        const altParas = stripWikisourceHtmlToParagraphs(altData?.parse?.text?.['*'] || '');
        if (altParas.length > 0) {
          paragraphs = altParas;
          finalPageTitle = altTitle;
        }
      }
    }

    let hasMoreChapters = false;
    let nextOffset: number | undefined;

    // Seamless whole-book concatenation: load 4 consecutive chapters in parallel instead of breaking per chapter
    if (subpageChapters.length > 0) {
      const totalCharsRoot = paragraphs.reduce((acc, p) => acc + p.length, 0);
      const startIndex = params.chapterTitle
        ? Math.max(0, subpageChapters.findIndex((c) => c.pageTitle === params.chapterTitle))
        : offset;

      // Load sequential batch if requested via offset OR if root page is a TOC (< 900 chars) or multi-chapter book
      if (offset > 0 || !params.chapterTitle || totalCharsRoot < 900) {
        const batchChapters = subpageChapters.slice(startIndex, startIndex + 4);
        if (batchChapters.length > 0) {
          const batchResults = await Promise.all(
            batchChapters.map(async (ch) => {
              const chData = await fetchJsonSafe(
                `https://bn.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(ch.pageTitle)}&prop=text&redirects=1&format=json&origin=*`,
                8500
              );
              return {
                ch,
                paras: stripWikisourceHtmlToParagraphs(chData?.parse?.text?.['*'] || ''),
              };
            })
          );
          const stitched: string[] = [];
          if (offset === 0 && !params.chapterTitle && totalCharsRoot >= 450 && paragraphs.length > 0) {
            stitched.push(...paragraphs);
          }
          for (const entry of batchResults) {
            if (entry.paras.length === 0) continue;
            if (entry.ch.title && !entry.paras[0]?.includes(entry.ch.title)) {
              stitched.push(`— ${entry.ch.title} —`);
            }
            stitched.push(...entry.paras);
          }
          if (stitched.length > 0) {
            paragraphs = stitched;
            finalPageTitle = batchChapters[0].title;
            const consumedEnd = startIndex + batchChapters.length;
            hasMoreChapters = consumedEnd < subpageChapters.length;
            nextOffset = hasMoreChapters ? consumedEnd : undefined;
          }
        }
      }
    }

    const joined = paragraphs.join(' ');
    const wordCount = joined ? joined.split(/\s+/).length : 0;
    const out: BookReaderContent = {
      id: params.id,
      source: 'wikisource',
      title: params.title || baseRoot,
      author: params.author || 'বাংলা উইকিসংকলন',
      chapterTitle: finalPageTitle === baseRoot ? 'সম্পূর্ণ বই' : finalPageTitle.replace(`${baseRoot}/`, ''),
      chapters: subpageChapters.slice(0, 80),
      paragraphs:
        paragraphs.length > 0
          ? paragraphs
          : ['এই রচনাটির পাঠ্য উইকিসংকলনে তালিকা আকারে বিন্যস্ত আছে। নিচের মূল উৎসে পড়ুন।'],
      externalUrl: `https://bn.wikisource.org/wiki/${encodeURIComponent(activePage)}`,
      wordCount,
      readMinutes: Math.max(1, Math.ceil(wordCount / 180)),
      hasMoreChapters,
      nextOffset,
    };
    writeCache(bookReaderCache, cacheKey, out);
    return out;
  }

  // Try resolving OpenLibrary work edition ocaid -> Internet Archive readable book automatically
  let resolvedArchiveId = params.archiveId || (source === 'archive' ? params.id.replace(/^arch_/, '') : undefined);
  if (!resolvedArchiveId && source === 'openlibrary' && params.workKey) {
    const eds = await fetchJsonSafe(`https://openlibrary.org${params.workKey}/editions.json?limit=6`, 5500);
    const edHit = Array.isArray(eds?.entries) ? eds.entries.find((e: any) => e?.ocaid) : null;
    if (edHit?.ocaid) {
      resolvedArchiveId = String(edHit.ocaid);
    }
  }

  // 2. Internet Archive / Archive-backed OpenLibrary full readable book (chunked pagination support)
  if (resolvedArchiveId || source === 'archive') {
    const aid = resolvedArchiveId || params.id.replace(/^arch_/, '');
    const meta = await fetchJsonSafe(`https://archive.org/metadata/${encodeURIComponent(aid)}`, 7000);
    const files: any[] = Array.isArray(meta?.files) ? meta.files : [];
    const txtFile = files.find((f) => typeof f?.name === 'string' && f.name.endsWith('_djvu.txt'));
    const pdfFile = files.find((f) => typeof f?.name === 'string' && f.name.toLowerCase().endsWith('.pdf'));

    let paragraphs: string[] = [];
    let hasMoreChapters = false;
    if (txtFile?.name) {
      const rawTxt = await fetchTextSafe(`https://archive.org/download/${encodeURIComponent(aid)}/${encodeURIComponent(txtFile.name)}`, 8500);
      if (rawTxt) {
        const allParas = rawTxt
          .split(/\n{2,}/)
          .map((p) => p.replace(/\s+/g, ' ').trim())
          .filter((p) => p.length > 20);
        const chunkSize = 220;
        const sliceStart = offset * chunkSize;
        paragraphs = allParas.slice(sliceStart, sliceStart + chunkSize);
        hasMoreChapters = sliceStart + chunkSize < allParas.length;
      }
    }
    const rawMetaDesc = meta?.metadata?.description;
    if (paragraphs.length === 0 && rawMetaDesc && offset === 0) {
      paragraphs = [decodeHtmlEntities(String(Array.isArray(rawMetaDesc) ? rawMetaDesc[0] : rawMetaDesc).replace(/<[^>]+>/g, '')).trim()];
    }

    const joined = paragraphs.join(' ');
    const wordCount = joined ? joined.split(/\s+/).length : 0;
    const out: BookReaderContent = {
      id: params.id,
      source: 'archive',
      title: params.title,
      author: params.author || String(meta?.metadata?.creator || 'Digital Library'),
      chapterTitle: offset > 0 ? `অংশ ${offset + 1}` : 'সম্পূর্ণ ডিজিটাল সংস্করণ',
      chapters: [],
      paragraphs,
      embedUrl: `https://archive.org/embed/${encodeURIComponent(aid)}?ui=embed`,
      pdfUrl: pdfFile?.name ? `https://archive.org/download/${encodeURIComponent(aid)}/${encodeURIComponent(pdfFile.name)}` : undefined,
      externalUrl: `https://archive.org/details/${encodeURIComponent(aid)}`,
      wordCount,
      readMinutes: Math.max(1, Math.ceil(wordCount / 180)),
      hasMoreChapters,
      nextOffset: hasMoreChapters ? offset + 1 : undefined,
    };
    writeCache(bookReaderCache, cacheKey, out);
    return out;
  }

  // 3. OpenLibrary work metadata & synopsis reader
  if (source === 'openlibrary' && params.workKey) {
    const workData = await fetchJsonSafe(`https://openlibrary.org${params.workKey}.json`, 7000);
    const desc =
      typeof workData?.description === 'string'
        ? workData.description
        : typeof workData?.description?.value === 'string'
          ? workData.description.value
          : '';
    const subjects = Array.isArray(workData?.subjects) ? workData.subjects.slice(0, 12).join(', ') : '';
    const paras: string[] = [];
    if (desc) paras.push(desc);
    if (subjects) paras.push(`বিষয়বস্তু: ${subjects}`);
    if (paras.length === 0) {
      paras.push(`${params.title} — Open Library গ্রন্থাগারে নিবন্ধিত বই। সম্পূর্ণ সংস্করণ দেখতে নিচের উৎস লিংকে যান।`);
    }
    const out: BookReaderContent = {
      id: params.id,
      source: 'openlibrary',
      title: params.title,
      author: params.author || 'Open Library',
      chapterTitle: 'বই পরিচিতি ও সংস্করণ',
      chapters: [],
      paragraphs: paras,
      externalUrl: fallbackUrl,
      wordCount: paras.join(' ').split(/\s+/).length,
      readMinutes: 2,
    };
    writeCache(bookReaderCache, cacheKey, out);
    return out;
  }

  return {
    id: params.id,
    source,
    title: params.title,
    author: params.author || 'পাঠ্যবই পোর্টাল',
    chapterTitle: 'অফিসিয়াল পাঠ্যবই পোর্টাল',
    chapters: [],
    paragraphs: [
      `${params.title} সরকারি শিক্ষাবোর্ডের অফিসিয়াল ডিজিটাল পাঠ্যপুস্তক পোর্টালে সংরক্ষিত আছে। নিচের বাটনে ক্লিক করে সরাসরি অফিশিয়াল পিডিএফ বা ই-বুক পড়ুন।`,
    ],
    externalUrl: fallbackUrl,
    wordCount: 25,
    readMinutes: 1,
  };
}

// ==========================================
// 2. MOVIE HOUSE (মুভি হাউস) MULTI-SOURCE ENGINE
// ==========================================

type CanonicalMovieRegion = Exclude<MovieRegion, 'all' | 'kolkata_bn' | 'hindi_dub'>;

function normalizeMovieRegion(r?: MovieRegion): 'all' | CanonicalMovieRegion {
  if (!r || r === 'all') return 'all';
  if (r === 'kolkata_bn' || r === 'hindi_dub') return 'india';
  return r;
}

const GENRE_LABELS: Record<Exclude<MovieGenre, 'all'>, string> = {
  action: 'অ্যাকশন',
  adventure: 'অ্যাডভেঞ্চার',
  comedy: 'কমেডি',
  drama: 'ড্রামা',
  scifi: 'সাই-ফাই ও ফ্যান্টাসি',
  romance: 'রোমান্স',
  thriller: 'থ্রিলার',
};

const GENRE_QUERY_BOOST: Record<Exclude<MovieGenre, 'all'>, string> = {
  action: 'action blockbuster fight Hindi dubbed full movie',
  adventure: 'Avengers Avatar adventure fantasy Hindi dubbed full movie',
  comedy: 'comedy hilarious full movie drama',
  drama: 'emotional family drama full movie episode',
  scifi: 'sci-fi fantasy superhero Avatar Avengers Hindi dubbed full movie',
  romance: 'romantic love story full drama movie',
  thriller: 'suspense mystery thriller full movie Hindi dubbed',
};

function classifyMovieGenre(
  title: string,
  description: string,
  defaultGenre: Exclude<MovieGenre, 'all'> = 'drama'
): { genre: Exclude<MovieGenre, 'all'>; genreLabel: string } {
  const hay = `${title} ${description}`.toLowerCase();
  if (/\b(avengers|avatar|adventure|jungle|quest|pirate|expedition|treasure|fantasy|magic|dragon|hero|marvel|spider)\b/i.test(hay)) {
    return { genre: 'adventure', genreLabel: GENRE_LABELS.adventure };
  }
  if (/\b(sci-fi|scifi|space|alien|robot|future|matrix|cyber|galaxy|planet|time travel)\b/i.test(hay)) {
    return { genre: 'scifi', genreLabel: GENRE_LABELS.scifi };
  }
  if (/\b(comedy|funny|hasir|laugh|hilarious|humour|humor|কমেডি|হাসির)\b/i.test(hay)) {
    return { genre: 'comedy', genreLabel: GENRE_LABELS.comedy };
  }
  if (/\b(thriller|mystery|crime|detective|murder|suspense|horror|ghost|bhoot)\b/i.test(hay)) {
    return { genre: 'thriller', genreLabel: GENRE_LABELS.thriller };
  }
  if (/\b(action|fight|war|commando|killer|revenge|martial|kung fu|don|mafia)\b/i.test(hay)) {
    return { genre: 'action', genreLabel: GENRE_LABELS.action };
  }
  if (/\b(love|romance|romantic|prem|valobasha|ishq|pyar|heart)\b/i.test(hay)) {
    return { genre: 'romance', genreLabel: GENRE_LABELS.romance };
  }
  return { genre: defaultGenre, genreLabel: GENRE_LABELS[defaultGenre] };
}

interface MovieQueryPlan {
  region: CanonicalMovieRegion;
  regionLabel: string;
  contentType: 'movie' | 'drama' | 'series';
  typeLabel: string;
  defaultGenre: Exclude<MovieGenre, 'all'>;
  query: string;
  dmQuery?: string;
  rtQuery?: string;
  biliQuery?: string;
}

const REGION_LABELS: Record<CanonicalMovieRegion, string> = {
  bangla_bd: 'বাংলাদেশ',
  india: 'ভারত',
  pakistan: 'পাকিস্তান',
  nepal: 'নেপাল',
  china: 'চায়না',
  korea: 'কোরিয়ান',
  japan: 'জাপানি',
  hollywood: 'হলিউড',
};

const REGION_MOVIE_QUERIES: Record<CanonicalMovieRegion, MovieQueryPlan[]> = {
  bangla_bd: [
    {
      region: 'bangla_bd',
      regionLabel: 'বাংলাদেশ',
      contentType: 'movie',
      typeLabel: 'বাংলা মুভি',
      defaultGenre: 'action',
      query: 'Bangla full movie Bangladesh cinema HD',
      dmQuery: 'Bangla full movie Bangladesh',
      rtQuery: 'Bangla full movie',
    },
    {
      region: 'bangla_bd',
      regionLabel: 'বাংলাদেশ',
      contentType: 'drama',
      typeLabel: 'বাংলা নাটক',
      defaultGenre: 'drama',
      query: 'Bangla natok full drama Mosharraf Karim Afran Nisho Apurba',
      dmQuery: 'Bangla natok full',
      rtQuery: 'Bangla natok',
    },
    {
      region: 'bangla_bd',
      regionLabel: 'বাংলাদেশ',
      contentType: 'drama',
      typeLabel: 'কমেডি নাটক',
      defaultGenre: 'comedy',
      query: 'Bangla comedy natok full drama',
      dmQuery: 'Bangla comedy natok',
      rtQuery: 'Bangla new natok',
    },
  ],
  india: [
    {
      region: 'india',
      regionLabel: 'ভারত',
      contentType: 'movie',
      typeLabel: 'হিন্দি ও সাউথ ডাবিং',
      defaultGenre: 'action',
      query: 'South Indian Hindi dubbed full movie HD official',
      dmQuery: 'Hindi dubbed full movie South',
      rtQuery: 'South Hindi dubbed full movie',
    },
    {
      region: 'india',
      regionLabel: 'ভারত',
      contentType: 'movie',
      typeLabel: 'কলকাতা বাংলা মুভি',
      defaultGenre: 'drama',
      query: 'Kolkata Bengali full movie Jeet Dev Prosenjit HD',
      dmQuery: 'Bengali full movie Kolkata',
      rtQuery: 'Bengali full movie',
    },
    {
      region: 'india',
      regionLabel: 'ভারত',
      contentType: 'series',
      typeLabel: 'হিন্দি ওয়েব সিরিজ',
      defaultGenre: 'comedy',
      query: 'Hindi web series full episode Bollywood Hindi full movie',
      dmQuery: 'Bollywood full movie Hindi',
      rtQuery: 'Bollywood Hindi movie',
    },
  ],
  pakistan: [
    {
      region: 'pakistan',
      regionLabel: 'পাকিস্তান',
      contentType: 'drama',
      typeLabel: 'পাকিস্তানি ড্রামা',
      defaultGenre: 'romance',
      query: 'Pakistani drama full episode Hum TV ARY Digital Geo',
      dmQuery: 'Pakistani drama full episode',
      rtQuery: 'Pakistani drama',
    },
    {
      region: 'pakistan',
      regionLabel: 'পাকিস্তান',
      contentType: 'movie',
      typeLabel: 'পাকিস্তানি মুভি',
      defaultGenre: 'comedy',
      query: 'Pakistani full movie telefilm comedy HD',
      dmQuery: 'Pakistani telefilm full movie',
      rtQuery: 'Pakistani full movie',
    },
  ],
  nepal: [
    {
      region: 'nepal',
      regionLabel: 'নেপাল',
      contentType: 'movie',
      typeLabel: 'নেপালি মুভি',
      defaultGenre: 'drama',
      query: 'Nepali full movie superhit official HD',
      dmQuery: 'Nepali full movie',
      rtQuery: 'Nepali movie',
    },
    {
      region: 'nepal',
      regionLabel: 'নেপাল',
      contentType: 'drama',
      typeLabel: 'নেপালি নাটক',
      defaultGenre: 'comedy',
      query: 'Nepali serial drama full episode official',
      dmQuery: 'Nepali drama episode',
    },
  ],
  china: [
    {
      region: 'china',
      regionLabel: 'চায়না (হিন্দি ডাবিং)',
      contentType: 'drama',
      typeLabel: 'চাইনিজ ড্রামা হিন্দি',
      defaultGenre: 'romance',
      query: 'Chinese drama Hindi dubbed full episode C-Drama',
      dmQuery: 'Chinese drama Hindi dubbed episode',
      rtQuery: 'Chinese drama Hindi dubbed',
      biliQuery: 'Chinese fantasy romance full',
    },
    {
      region: 'china',
      regionLabel: 'চায়না (হিন্দি ডাবিং)',
      contentType: 'movie',
      typeLabel: 'চাইনিজ মুভি হিন্দি',
      defaultGenre: 'action',
      query: 'Chinese action fantasy movie Hindi dubbed full movie',
      dmQuery: 'Chinese movie Hindi dubbed full',
      rtQuery: 'Chinese movie Hindi dubbed',
      biliQuery: 'kung fu wuxia full movie',
    },
  ],
  korea: [
    {
      region: 'korea',
      regionLabel: 'কোরিয়ান (হিন্দি ডাবিং)',
      contentType: 'drama',
      typeLabel: 'কে-ড্রামা হিন্দি',
      defaultGenre: 'romance',
      query: 'Korean drama Hindi dubbed full episode K-Drama',
      dmQuery: 'Korean drama Hindi dubbed',
      rtQuery: 'Korean drama Hindi dubbed',
    },
    {
      region: 'korea',
      regionLabel: 'কোরিয়ান (হিন্দি ডাবিং)',
      contentType: 'movie',
      typeLabel: 'কোরিয়ান মুভি হিন্দি',
      defaultGenre: 'thriller',
      query: 'Korean action thriller movie Hindi dubbed full movie',
      dmQuery: 'Korean full movie Hindi dubbed',
      rtQuery: 'Korean movie Hindi',
    },
  ],
  japan: [
    {
      region: 'japan',
      regionLabel: 'জাপানি (হিন্দি ডাবিং)',
      contentType: 'movie',
      typeLabel: 'জাপানি মুভি ও অ্যানিমে হিন্দি',
      defaultGenre: 'adventure',
      query: 'Japanese anime movie Hindi dubbed full movie',
      dmQuery: 'anime Hindi dubbed full movie',
      rtQuery: 'anime movie Hindi',
      biliQuery: 'Japanese anime film full',
    },
    {
      region: 'japan',
      regionLabel: 'জাপানি (হিন্দি ডাবিং)',
      contentType: 'series',
      typeLabel: 'জাপানি সিরিজ হিন্দি',
      defaultGenre: 'action',
      query: 'Japanese drama anime Hindi dubbed full episode',
      dmQuery: 'anime Hindi dubbed episode',
      rtQuery: 'Japanese anime Hindi dubbed',
    },
  ],
  hollywood: [
    {
      region: 'hollywood',
      regionLabel: 'হলিউড (হিন্দি ডাবিং)',
      contentType: 'movie',
      typeLabel: 'হলিউড হিন্দি ডাবিং',
      defaultGenre: 'adventure',
      query: 'Hollywood Avengers Avatar adventure movie Hindi dubbed full',
      dmQuery: 'Hollywood Hindi dubbed full movie',
      rtQuery: 'Avengers Hindi',
    },
    {
      region: 'hollywood',
      regionLabel: 'হলিউড (হিন্দি ডাবিং)',
      contentType: 'movie',
      typeLabel: 'হলিউড অ্যাকশন ও সাই-ফাই',
      defaultGenre: 'scifi',
      query: 'Hollywood action sci-fi fantasy Hindi dubbed full movie',
      dmQuery: 'Hollywood sci-fi Hindi dubbed movie',
      rtQuery: 'Hollywood full movie Hindi dubbed',
    },
  ],
};

const NON_MOVIE_NOISE_RE =
  /\b(trailer|teaser|official promo|first look|glimpse|making of|behind the scenes|explained in|movie explanation|review|roast|reaction|box office|lyrical|jukebox|full audio song|video song|status video|shorts|#shorts|18\+|adult web|hot scene|top \d+ .*drama)\b/i;

function cleanMovieDisplayTitle(raw: string): string {
  let t = decodeHtmlEntities(String(raw || '')).trim();
  const pipeParts = t.split(/\s*\|\s*/);
  if (pipeParts.length > 1 && pipeParts[0].trim().length >= 3) {
    t = pipeParts[0].trim();
  }
  t = t
    .replace(/\s*\((?:full movie|bangla movie|bangla natok|hindi dubbed|hd|4k|official|new movie|latest|20\d{2})\)/gi, '')
    .replace(/\s*\[(?:full movie|hd|4k|official|hindi dubbed|eng sub|subbed)\]/gi, '')
    .replace(/\s*-\s*(?:full movie|bangla new natok|bangla natok|official hd|full episode|pakistani drama|nepali full movie).*$/i, '')
    .replace(/#\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length >= 2 ? t : String(raw || '').trim();
}

function isValidCinemaItem(
  title: string,
  durationSeconds: number,
  contentType: 'movie' | 'drama' | 'series',
  relaxedSearch = false
): boolean {
  if (!title || NON_MOVIE_NOISE_RE.test(title)) return false;
  if (/^(private video|deleted video|unavailable video)$/i.test(title.trim())) return false;
  // During user search, allow 10-minute+ episodes/natoks/multi-part films; browsing keeps longer threshold
  const minSeconds = relaxedSearch ? 600 : contentType === 'movie' ? 1920 : 900;
  return durationSeconds >= minSeconds;
}

const DM_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'MotherlandCinema/1.0',
};

async function searchDailymotionCinema(
  query: string,
  page: number,
  plan: Pick<MovieQueryPlan, 'region' | 'regionLabel' | 'contentType' | 'typeLabel' | 'defaultGenre'>,
  relaxedSearch = false
): Promise<MovieCatalogItem[]> {
  const minMinutes = relaxedSearch ? 10 : plan.contentType === 'movie' ? 32 : 14;
  const url = `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}&longer_than=${minMinutes}&fields=id,title,description,duration,thumbnail_720_url,views_total&sort=relevance&limit=10&page=${page}`;
  try {
    const res = await fetch(url, { headers: DM_HEADERS, signal: AbortSignal.timeout(6500) });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.list) ? data.list : [];
    const out: MovieCatalogItem[] = [];
    for (const v of list) {
      const dmId = String(v?.id || '').trim();
      const rawTitle = String(v?.title || '').trim();
      const durSec = Number(v?.duration || 0);
      if (!dmId || !isValidCinemaItem(rawTitle, durSec, plan.contentType, relaxedSearch)) continue;
      const cleanTitle = cleanMovieDisplayTitle(rawTitle);
      const rawDesc = decodeHtmlEntities(String(v?.description || '').replace(/<[^>]+>/g, '')).trim().slice(0, 220);
      const genreMeta = classifyMovieGenre(rawTitle, rawDesc, plan.defaultGenre);
      out.push({
        id: `dm_mov_${dmId}`,
        source: 'dailymotion',
        region: plan.region,
        regionLabel: plan.regionLabel,
        genre: genreMeta.genre,
        genreLabel: genreMeta.genreLabel,
        contentType: plan.contentType,
        typeLabel: plan.typeLabel,
        title: cleanTitle,
        description: rawDesc,
        embedUrl: `https://www.dailymotion.com/embed/video/${encodeURIComponent(dmId)}?autoplay=1&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false`,
        thumbnailUrl: String(v?.thumbnail_720_url || `https://www.dailymotion.com/thumbnail/video/${dmId}`),
        duration: formatDurationSeconds(durSec),
        durationSeconds: durSec,
        channelTitle: plan.regionLabel,
        views: Number(v?.views_total || 0),
        externalUrl: `https://www.dailymotion.com/video/${dmId}`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchRutubeCinema(
  query: string,
  page: number,
  plan: Pick<MovieQueryPlan, 'region' | 'regionLabel' | 'contentType' | 'typeLabel' | 'defaultGenre'>,
  relaxedSearch = false
): Promise<MovieCatalogItem[]> {
  try {
    const url = `https://rutube.ru/api/search/video/?query=${encodeURIComponent(query)}&page=${page}&format=json`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'MotherlandCinema/1.0' },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.results) ? data.results : [];
    const out: MovieCatalogItem[] = [];
    for (const v of list) {
      const rtId = String(v?.id || '').trim();
      const rawTitle = String(v?.title || '').trim();
      const durSec = Number(v?.duration || 0);
      if (!rtId || v?.is_adult || !isValidCinemaItem(rawTitle, durSec, plan.contentType, relaxedSearch)) continue;
      const cleanTitle = cleanMovieDisplayTitle(rawTitle);
      const rawDesc = decodeHtmlEntities(String(v?.description || '').replace(/<[^>]+>/g, '')).trim().slice(0, 220);
      const genreMeta = classifyMovieGenre(rawTitle, rawDesc, plan.defaultGenre);
      const isDrama = plan.contentType !== 'movie' || /\b(natok|drama|episode|ep\s*\d+|series|season)\b/i.test(rawTitle);
      const rawThumb = String(v?.thumbnail_url || '').trim();
      out.push({
        id: `rt_mov_${rtId}`,
        source: 'rutube',
        region: plan.region,
        regionLabel: plan.regionLabel,
        genre: genreMeta.genre,
        genreLabel: genreMeta.genreLabel,
        contentType: isDrama ? (/\b(series|season|ep)\b/i.test(rawTitle) ? 'series' : 'drama') : 'movie',
        typeLabel: plan.typeLabel,
        title: cleanTitle,
        description: rawDesc,
        embedUrl: `https://rutube.ru/play/embed/${encodeURIComponent(rtId)}?p=1`,
        thumbnailUrl: rawThumb.startsWith('http') ? rawThumb : '',
        duration: formatDurationSeconds(durSec),
        durationSeconds: durSec,
        channelTitle: plan.regionLabel,
        views: Number(v?.hits || 0),
        externalUrl: `https://rutube.ru/video/${rtId}/`,
      });
      if (out.length >= 10) break;
    }
    return out;
  } catch {
    return [];
  }
}

const BILI_MOV_HEADERS = {
  Referer: 'https://www.bilibili.com/',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  Cookie: 'buvid3=00000000-0000-0000-0000-00000000000000000infoc;',
};

function parseBiliDurStr(raw: unknown): number {
  const parts = String(raw || '').trim().split(':').map(Number);
  if (parts.length === 2 && parts.every(Number.isFinite)) return parts[0] * 60 + parts[1];
  if (parts.length === 3 && parts.every(Number.isFinite)) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

async function resolveBilibiliMovMp4(bvid: string): Promise<string | null> {
  try {
    const pgRes = await fetch(`https://api.bilibili.com/x/player/pagelist?bvid=${encodeURIComponent(bvid)}`, {
      headers: BILI_MOV_HEADERS,
      signal: AbortSignal.timeout(3500),
    });
    const pgJson: any = pgRes.ok ? await pgRes.json().catch(() => null) : null;
    const cid = Number(pgJson?.data?.[0]?.cid || 0);
    if (!cid) return null;
    for (const qn of [32, 16, 64]) {
      const pRes = await fetch(
        `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvid)}&cid=${cid}&qn=${qn}&fnval=1&platform=html5&high_quality=1`,
        { headers: BILI_MOV_HEADERS, signal: AbortSignal.timeout(3800) }
      ).catch(() => null);
      if (!pRes || !pRes.ok) continue;
      const pJson: any = await pRes.json().catch(() => null);
      const mp4 = String(pJson?.data?.durl?.[0]?.url || '').trim().replace(/^http:\/\//i, 'https://');
      if (mp4 && mp4.startsWith('https://')) {
        return `/api/helper-bd/stream?url=${encodeURIComponent(mp4)}&title=cinema`;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function searchBilibiliCinema(
  query: string,
  page: number,
  plan: Pick<MovieQueryPlan, 'region' | 'regionLabel' | 'contentType' | 'typeLabel' | 'defaultGenre'>
): Promise<MovieCatalogItem[]> {
  try {
    const durFlag = plan.contentType === 'movie' ? 4 : 3;
    const res = await fetch(
      `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(query)}&duration=${durFlag}&page=${page}`,
      { headers: BILI_MOV_HEADERS, signal: AbortSignal.timeout(5500) }
    );
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.data?.result) ? data.data.result : [];
    const candidates = list
      .filter((v) => v?.bvid && parseBiliDurStr(v.duration) >= 1200)
      .slice(0, 4);

    const resolved = await Promise.all(
      candidates.map(async (v) => {
        const bvid = String(v.bvid);
        const videoUrl = await resolveBilibiliMovMp4(bvid);
        if (!videoUrl) return null;
        const cleanTitle = cleanMovieDisplayTitle(String(v.title || '').replace(/<[^>]+>/g, ''));
        const durSec = parseBiliDurStr(v.duration);
        const pic = String(v.pic || '').trim().replace(/^\/\//, 'https://').replace(/^http:\/\//, 'https://');
        const thumbUrl = pic ? `/api/helper-bd/image?url=${encodeURIComponent(pic)}` : '';
        const genreMeta = classifyMovieGenre(cleanTitle, String(v.description || ''), plan.defaultGenre);
        return {
          id: `bili_mov_${bvid}`,
          source: 'bilibili' as const,
          region: plan.region,
          regionLabel: plan.regionLabel,
          genre: genreMeta.genre,
          genreLabel: genreMeta.genreLabel,
          contentType: plan.contentType,
          typeLabel: plan.typeLabel,
          title: cleanTitle,
          description: decodeHtmlEntities(String(v.description || '').replace(/<[^>]+>/g, '')).trim().slice(0, 200),
          videoUrl,
          thumbnailUrl: thumbUrl,
          duration: formatDurationSeconds(durSec),
          durationSeconds: durSec,
          channelTitle: String(v.author || plan.regionLabel),
          views: Number(v.play || 0),
          externalUrl: `https://www.bilibili.com/video/${bvid}`,
        } as MovieCatalogItem;
      })
    );
    return resolved.filter((x): x is MovieCatalogItem => Boolean(x));
  } catch {
    return [];
  }
}

async function fetchArchivePublicDomainMovies(rows = 6, page = 1, qFilter = ''): Promise<MovieCatalogItem[]> {
  const archiveQuery = qFilter
    ? `(${qFilter}) AND mediatype:movies`
    : 'collection:feature_films AND mediatype:movies AND format:"h.264"';
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
    archiveQuery
  )}&fl[]=identifier,title,creator,year,description,downloads&sort[]=downloads+desc&rows=${rows}&page=${page}&output=json`;
  const data = await fetchJsonSafe(url, 8000);
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  const results: MovieCatalogItem[] = [];

  await Promise.all(
    docs.slice(0, rows).map(async (d: any) => {
      const id = String(d?.identifier || '').trim();
      if (!id) return;
      const meta = await fetchJsonSafe(`https://archive.org/metadata/${encodeURIComponent(id)}/files`, 5500);
      const files: any[] = Array.isArray(meta?.result) ? meta.result : [];
      const mp4 =
        files.find(
          (f) =>
            typeof f?.name === 'string' &&
            f.name.toLowerCase().endsWith('.mp4') &&
            !f.name.toLowerCase().includes('512kb')
        ) || files.find((f) => typeof f?.name === 'string' && f.name.toLowerCase().endsWith('.mp4'));
      if (!mp4?.name) return;

      const sec = Math.max(3600, Math.round(Number(mp4.length) || 5400));
      const titleStr = Array.isArray(d.title) ? String(d.title[0]) : String(d.title || id);
      const cleanArchTitle = cleanMovieDisplayTitle(titleStr);
      if (/\b(sex madness|vocabulary|tutorial|lecture|webinar|sermon|audiobook)\b/i.test(cleanArchTitle)) return;
      if (qFilter) {
        const words = qFilter
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length >= 3);
        const lowTitle = cleanArchTitle.toLowerCase();
        if (words.length > 0 && !words.some((w) => lowTitle.includes(w))) return;
      }
      const rawDesc = Array.isArray(d.description) ? d.description[0] : d.description;
      const descStr = decodeHtmlEntities(String(rawDesc || '').replace(/<[^>]+>/g, '')).trim().slice(0, 220);
      const genreMeta = classifyMovieGenre(titleStr, descStr, 'adventure');

      results.push({
        id: `arch_mov_${id}`,
        source: 'archive',
        region: 'hollywood',
        regionLabel: 'হলিউড ক্লাসিক',
        genre: genreMeta.genre,
        genreLabel: genreMeta.genreLabel,
        contentType: 'movie',
        typeLabel: 'ক্লাসিক মুভি (ফ্রি)',
        title: cleanArchTitle,
        description: descStr || 'Public domain classic feature film from Internet Archive.',
        videoUrl: `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(mp4.name)}`,
        thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        duration: formatDurationSeconds(sec),
        durationSeconds: sec,
        channelTitle: Array.isArray(d.creator) ? d.creator[0] : String(d.creator || 'Internet Archive Cinema'),
        year: d.year ? String(d.year) : undefined,
        views: Number(d.downloads) || 0,
        externalUrl: `https://archive.org/details/${encodeURIComponent(id)}`,
      });
    })
  );

  return results;
}

export async function getMoviesCatalog(
  params: {
    region?: MovieRegion;
    type?: MovieFormatType;
    genre?: MovieGenre;
    q?: string;
    page?: number;
  },
  deps: {
    searchYouTubeWebRich: SearchYouTubeWebRichFn;
    fetchFromYouTubeApi?: FetchFromYouTubeApiFn;
  }
): Promise<{ items: MovieCatalogItem[]; suggestions: MovieCatalogItem[]; page: number; hasMore: boolean }> {
  const normRegion = normalizeMovieRegion(params.region);
  const type: MovieFormatType = params.type || 'all';
  const genre: MovieGenre = params.genre || 'all';
  const q = String(params.q || '').trim();
  const page = Math.max(1, Number(params.page || 1));

  const cacheKey = `movies_v3:${normRegion}:${type}:${genre}:${q.toLowerCase()}:${page}`;
  const cached = readCache(moviesCatalogCache, cacheKey);
  if (cached) {
    return { items: cached, suggestions: cached.slice(0, 10), page, hasMore: true };
  }

  const isSearching = Boolean(q);
  let plans: MovieQueryPlan[] = [];
  if (q) {
    const inferredRegion: CanonicalMovieRegion = normRegion === 'all' ? 'bangla_bd' : normRegion;
    const exactTypeLabel =
      type === 'drama_series' ? 'ড্রামা ও নাটক' : type === 'movie' ? 'পূর্ণদৈর্ঘ্য মুভি' : 'মুভি ও নাটক';
    // 1. Exact clean search across all websites (preserves Bangla natoks, K-dramas, Indian/Hollywood titles without corrupting keywords!)
    plans.push({
      region: normRegion === 'all' ? 'india' : inferredRegion,
      regionLabel: normRegion === 'all' ? 'সিনেমা ও নাটক' : REGION_LABELS[inferredRegion],
      contentType: type === 'drama_series' ? 'drama' : 'movie',
      typeLabel: exactTypeLabel,
      defaultGenre: genre === 'all' ? 'drama' : genre,
      query: q,
      dmQuery: q,
      rtQuery: q,
      biliQuery: q,
    });

    // 2. Companion Hindi-dubbed query (when user searches global foreign movies/dramas or selects foreign regions)
    if (
      normRegion !== 'bangla_bd' &&
      normRegion !== 'pakistan' &&
      normRegion !== 'nepal' &&
      !/bangla|bengali|natok|kolkata|nepali|pakistani/i.test(q) &&
      !/hindi/i.test(q)
    ) {
      plans.push({
        region: normRegion === 'all' ? 'hollywood' : inferredRegion,
        regionLabel: normRegion === 'all' ? 'হিন্দি ডাবিং' : REGION_LABELS[inferredRegion],
        contentType: type === 'drama_series' ? 'drama' : 'movie',
        typeLabel: 'হিন্দি ডাবিং',
        defaultGenre: genre === 'all' ? 'adventure' : genre,
        query: `${q} Hindi dubbed`,
        dmQuery: `${q} Hindi dubbed`,
        rtQuery: `${q} hindi`,
      });
    }
  } else if (genre !== 'all') {
    const targetRegions: CanonicalMovieRegion[] =
      normRegion === 'all' ? ['hollywood', 'india', 'bangla_bd', 'korea', 'china'] : [normRegion];
    plans = targetRegions.map((reg) => {
      const regWord =
        reg === 'bangla_bd'
          ? 'Bangla'
          : reg === 'india'
            ? 'Hindi South Indian'
            : reg === 'korea'
              ? 'Korean Hindi dubbed'
              : reg === 'china'
                ? 'Chinese Hindi dubbed'
                : reg === 'japan'
                  ? 'Japanese anime Hindi dubbed'
                  : reg === 'pakistan'
                    ? 'Pakistani'
                    : reg === 'nepal'
                      ? 'Nepali'
                      : 'Hollywood Hindi dubbed';
      return {
        region: reg,
        regionLabel: REGION_LABELS[reg],
        contentType: type === 'drama_series' ? 'drama' : 'movie',
        typeLabel: GENRE_LABELS[genre],
        defaultGenre: genre,
        query: `${regWord} ${GENRE_QUERY_BOOST[genre]}`,
        dmQuery: `${regWord} ${genre} full`,
        rtQuery: `${regWord} ${genre}`,
        biliQuery: reg === 'china' || reg === 'japan' || reg === 'hollywood' ? `${genre} full` : undefined,
      };
    });
  } else if (normRegion === 'all') {
    const regionsOrder: CanonicalMovieRegion[] = [
      'bangla_bd',
      'india',
      'hollywood',
      'korea',
      'china',
      'japan',
      'pakistan',
      'nepal',
    ];
    for (const r of regionsOrder) {
      const regionPlans = REGION_MOVIE_QUERIES[r];
      const filtered = regionPlans.filter((p) => {
        if (type === 'movie' && p.contentType !== 'movie') return false;
        if (type === 'drama_series' && p.contentType === 'movie') return false;
        return true;
      });
      plans.push(...(filtered.length > 0 ? filtered.slice(0, 2) : [regionPlans[0]]));
    }
  } else {
    plans = REGION_MOVIE_QUERIES[normRegion].filter((p) => {
      if (type === 'movie' && p.contentType !== 'movie') return false;
      if (type === 'drama_series' && p.contentType === 'movie') return false;
      return true;
    });
    if (plans.length === 0) {
      plans = REGION_MOVIE_QUERIES[normRegion];
    }
  }

  const pageFlavor = page > 1 ? ['latest', 'superhit', 'classic', 'new'][page % 4] : '';
  const fetchedGroups = await Promise.all(
    plans.map(async (plan): Promise<MovieCatalogItem[]> => {
      const subTasks: Promise<MovieCatalogItem[]>[] = [];

      // 1. Dailymotion multi-site source
      if (plan.dmQuery) {
        subTasks.push(
          searchDailymotionCinema(
            pageFlavor ? `${plan.dmQuery} ${pageFlavor}` : plan.dmQuery,
            page,
            plan,
            isSearching
          )
        );
      }

      // 2. RuTube multi-site source
      if (plan.rtQuery) {
        subTasks.push(
          searchRutubeCinema(
            pageFlavor ? `${plan.rtQuery} ${pageFlavor}` : plan.rtQuery,
            page,
            plan,
            isSearching
          )
        );
      }

      // 3. Bilibili multi-site source (full films & series)
      if (plan.biliQuery) {
        subTasks.push(searchBilibiliCinema(plan.biliQuery, page, plan));
      }

      // 4. YouTube cinema source (complementing multi-site catalogs)
      subTasks.push(
        deps
          .searchYouTubeWebRich(pageFlavor ? `${plan.query} ${pageFlavor}` : plan.query, page, 8, 'long')
          .then((res) =>
            res.items
              .filter((it) =>
                it?.youtubeId &&
                isValidCinemaItem(String(it.title || ''), Number(it.durationSeconds || 0), plan.contentType, isSearching)
              )
              .map((it) => {
                const vid = String(it.youtubeId);
                const rawTitleText = String(it.title || '').trim();
                const titleText = cleanMovieDisplayTitle(rawTitleText);
                const descText = String(it.description || '').trim();
                const genreMeta = classifyMovieGenre(rawTitleText, descText, plan.defaultGenre);
                const isDramaOrSeries =
                  plan.contentType !== 'movie' || /\b(natok|drama|episode|ep\s*\d+|series|season)\b/i.test(rawTitleText);
                return {
                  id: `yt_mov_${vid}`,
                  source: 'youtube' as const,
                  region: plan.region,
                  regionLabel: plan.regionLabel,
                  genre: genreMeta.genre,
                  genreLabel: genreMeta.genreLabel,
                  contentType: isDramaOrSeries
                    ? /\b(series|season|ep)\b/i.test(rawTitleText)
                      ? 'series'
                      : 'drama'
                    : 'movie',
                  typeLabel: plan.typeLabel,
                  title: titleText,
                  description: descText,
                  youtubeId: vid,
                  thumbnailUrl: String(it.thumbnailUrl || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`),
                  duration: String(it.duration || formatDurationSeconds(Number(it.durationSeconds || 0))),
                  durationSeconds: Number(it.durationSeconds || 0),
                  channelTitle: String(it.channel?.title || 'Cinema'),
                  channelId: it.channel?.id || undefined,
                  year: it.publishedAt ? String(it.publishedAt) : undefined,
                  views: Number(it.stats?.views || 0),
                  externalUrl: `https://www.youtube.com/watch?v=${vid}`,
                } as MovieCatalogItem;
              })
          )
          .catch(() => [])
      );

      const settled = await Promise.all(subTasks);
      // Balanced round-robin interleave so Dailymotion, RuTube, Bilibili, and YouTube sit side-by-side!
      const combined: MovieCatalogItem[] = [];
      const subMax = Math.max(0, ...settled.map((s) => s.length));
      for (let k = 0; k < subMax; k++) {
        for (const s of settled) {
          if (s[k]) combined.push(s[k]);
        }
      }
      return combined;
    })
  );

  // Interleave evenly across regions & multi-site sources
  let merged: MovieCatalogItem[] = [];
  const maxLen = Math.max(0, ...fetchedGroups.map((g) => g.length));
  const seenKeys = new Set<string>();
  const seenTitles = new Set<string>();
  for (let i = 0; i < maxLen; i++) {
    for (const group of fetchedGroups) {
      const item = group[i];
      if (!item) continue;
      const dedupKey = item.youtubeId || item.id;
      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF]+/g, '');
      if (seenKeys.has(dedupKey) || (normTitle.length > 6 && seenTitles.has(`${item.source}:${normTitle}`))) continue;
      seenKeys.add(dedupKey);
      seenTitles.add(`${item.source}:${normTitle}`);
      merged.push(item);
    }
  }

  // Optional batch embeddable verification via YouTube API when quota permits
  if (deps.fetchFromYouTubeApi && merged.length > 0) {
    try {
      const verifyIds = merged
        .filter((m) => m.youtubeId)
        .slice(0, 40)
        .map((m) => m.youtubeId as string);
      if (verifyIds.length > 0) {
        const ytCheck = await deps.fetchFromYouTubeApi('videos', {
          part: 'status',
          id: verifyIds.join(','),
        });
        const blockedSet = new Set<string>();
        for (const item of ytCheck?.items || []) {
          if (item?.status?.embeddable === false || (item?.status?.privacyStatus && item.status.privacyStatus !== 'public')) {
            blockedSet.add(String(item.id));
          }
        }
        if (blockedSet.size > 0) {
          merged = merged.filter((m) => !m.youtubeId || !blockedSet.has(m.youtubeId));
        }
      }
    } catch {
      // Ignore quota limits
    }
  }

  // Enrich Hollywood / All / Search with Internet Archive direct MP4 feature films
  if ((normRegion === 'all' || normRegion === 'hollywood' || q) && type !== 'drama_series') {
    const archiveMovies = await fetchArchivePublicDomainMovies(q ? 4 : normRegion === 'hollywood' ? 6 : 4, page, q);
    if (archiveMovies.length > 0) {
      const insertAt = Math.min(2, merged.length);
      merged = [...merged.slice(0, insertAt), ...archiveMovies, ...merged.slice(insertAt)];
    }
  }

  const suggestions = merged.slice(0, 12);
  writeCache(moviesCatalogCache, cacheKey, merged);
  return { items: merged, suggestions, page, hasMore: true };
}

function extractEpisodeNumberFromTitle(title: string): number {
  const m = title.match(/(?:episode|ep\.?|part|পর্ব)\s*[-:#]?\s*(\d{1,3})/i);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

export async function getMovieDetailWithEpisodes(
  params: {
    id: string;
    title: string;
    source?: 'youtube' | 'dailymotion' | 'archive' | 'bilibili' | 'rutube';
    region?: Exclude<MovieRegion, 'all' | 'kolkata_bn' | 'hindi_dub'>;
    genre?: Exclude<MovieGenre, 'all'>;
    contentType?: 'movie' | 'drama' | 'series';
    channelTitle?: string;
    thumbnailUrl?: string;
    youtubeId?: string;
    embedUrl?: string;
    videoUrl?: string;
  },
  deps: { searchYouTubeWebRich: SearchYouTubeWebRichFn }
): Promise<MovieDetailResult> {
  const cleanTitle = String(params.title || '')
    .replace(/\b(episode|ep|part|full drama|full movie|hd|4k|\|\s*.*)\b.*$/i, '')
    .replace(/পর্ব\s*\d+.*$/i, '')
    .trim();
  const baseQuery = cleanTitle.length >= 3 ? cleanTitle : String(params.title || 'cinema').slice(0, 45);
  const region = normalizeMovieRegion(params.region) === 'all' ? 'bangla_bd' : (normalizeMovieRegion(params.region) as CanonicalMovieRegion);
  const regionLabel = REGION_LABELS[region] || 'সিনেমা';
  const defaultGenre: Exclude<MovieGenre, 'all'> = params.genre || 'drama';

  const planHint = {
    region,
    regionLabel,
    contentType: (params.contentType === 'movie' ? 'drama' : params.contentType || 'drama') as 'drama' | 'series',
    typeLabel: 'এপিসোড',
    defaultGenre,
  };

  const [epDmRes, epRtRes, epYtRes, relDmRes, relYtRes] = await Promise.all([
    params.source === 'archive'
      ? Promise.resolve([])
      : searchDailymotionCinema(`${baseQuery} episode`, 1, planHint, true).catch(() => []),
    params.source === 'archive'
      ? Promise.resolve([])
      : searchRutubeCinema(`${baseQuery} episode`, 1, planHint, true).catch(() => []),
    params.source === 'archive'
      ? Promise.resolve({ items: [] })
      : deps.searchYouTubeWebRich(`${baseQuery} episode`, 1, 10, 'long').catch(() => ({ items: [] })),
    searchDailymotionCinema(REGION_MOVIE_QUERIES[region]?.[0]?.dmQuery || baseQuery, 1, planHint, true).catch(() => []),
    deps
      .searchYouTubeWebRich(
        REGION_MOVIE_QUERIES[region]?.[0]?.query || baseQuery,
        1,
        8,
        'long'
      )
      .catch(() => ({ items: [] })),
  ]);

  const mapRaw = (it: any, typeHint: 'movie' | 'drama' | 'series'): MovieCatalogItem | null => {
    if (!it?.youtubeId) return null;
    const vid = String(it.youtubeId);
    const rawStr = String(it.title || '').trim();
    const titleStr = cleanMovieDisplayTitle(rawStr);
    const durSec = Number(it.durationSeconds || 0);
    if (!rawStr || NON_MOVIE_NOISE_RE.test(rawStr) || durSec < 600) return null;
    const genreMeta = classifyMovieGenre(rawStr, String(it.description || ''), defaultGenre);
    return {
      id: `yt_mov_${vid}`,
      source: 'youtube',
      region,
      regionLabel,
      genre: genreMeta.genre,
      genreLabel: genreMeta.genreLabel,
      contentType: typeHint,
      typeLabel: typeHint === 'movie' ? 'পূর্ণদৈর্ঘ্য মুভি' : 'এপিসোড',
      title: titleStr,
      description: String(it.description || '').trim(),
      youtubeId: vid,
      thumbnailUrl: String(it.thumbnailUrl || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`),
      duration: String(it.duration || formatDurationSeconds(durSec)),
      durationSeconds: durSec,
      channelTitle: String(it.channel?.title || params.channelTitle || 'Cinema'),
      channelId: it.channel?.id || undefined,
      year: it.publishedAt ? String(it.publishedAt) : undefined,
      views: Number(it.stats?.views || 0),
      externalUrl: `https://www.youtube.com/watch?v=${vid}`,
    };
  };

  const currentItemStub: MovieCatalogItem = {
    id: params.id,
    source: params.source || (params.youtubeId ? 'youtube' : params.embedUrl ? 'dailymotion' : 'archive'),
    region,
    regionLabel,
    genre: defaultGenre,
    genreLabel: GENRE_LABELS[defaultGenre],
    contentType: params.contentType || 'drama',
    typeLabel: params.contentType === 'movie' ? 'পূর্ণদৈর্ঘ্য মুভি' : 'এপিসোড',
    title: params.title,
    description: '',
    youtubeId: params.youtubeId || (params.id.startsWith('yt_mov_') ? params.id.replace(/^yt_mov_/, '') : undefined),
    embedUrl: params.embedUrl,
    videoUrl: params.videoUrl,
    thumbnailUrl:
      params.thumbnailUrl ||
      (params.youtubeId ? `https://i.ytimg.com/vi/${params.youtubeId}/hqdefault.jpg` : ''),
    duration: '',
    durationSeconds: 1800,
    channelTitle: params.channelTitle || regionLabel,
    views: 0,
    externalUrl: '',
  };

  const seenEp = new Set<string>();
  const rawEpisodes: MovieCatalogItem[] = [];
  if (params.contentType !== 'movie') {
    seenEp.add(currentItemStub.id);
    rawEpisodes.push(currentItemStub);
  }

  for (const multiEp of [...epDmRes, ...epRtRes]) {
    if (!seenEp.has(multiEp.id)) {
      seenEp.add(multiEp.id);
      rawEpisodes.push(multiEp);
    }
  }
  for (const it of epYtRes.items || []) {
    const mapped = mapRaw(it, params.contentType === 'series' ? 'series' : 'drama');
    if (mapped && !seenEp.has(mapped.id)) {
      seenEp.add(mapped.id);
      rawEpisodes.push(mapped);
    }
  }

  // Sort episodes cleanly from Episode 1 upwards so clicking or opening Episode 1 always maps to button '1'!
  rawEpisodes.sort((a, b) => {
    const na = extractEpisodeNumberFromTitle(a.title);
    const nb = extractEpisodeNumberFromTitle(b.title);
    if (na !== nb) return na - nb;
    return a.id === params.id ? -1 : b.id === params.id ? 1 : 0;
  });

  // Ensure the opened video is always present in episodes when series/drama has >= 1 other episode
  const episodes = rawEpisodes.length > 1 ? rawEpisodes.slice(0, 18) : [];

  const related: MovieCatalogItem[] = [];
  for (const dmRel of relDmRes) {
    if (dmRel.id !== params.id && !seenEp.has(dmRel.id)) {
      seenEp.add(dmRel.id);
      related.push(dmRel);
    }
  }
  for (const it of relYtRes.items || []) {
    const mapped = mapRaw(it, params.contentType || 'movie');
    if (mapped && mapped.id !== params.id && !seenEp.has(mapped.id)) {
      seenEp.add(mapped.id);
      related.push(mapped);
    }
  }

  return { episodes, related: related.slice(0, 12) };
}

