import { createDecipheriv, createHmac, randomBytes } from 'node:crypto';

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
  | 'turkey'
  | 'uk'
  | 'kolkata_bn'
  | 'hindi_dub';

export type MovieGenre =
  | 'all'
  | 'action'
  | 'adventure'
  | 'comedy'
  | 'drama'
  | 'cartoon'
  | 'scifi'
  | 'romance'
  | 'thriller'
  | 'horror'
  | 'mystery'
  | 'fantasy'
  | 'family'
  | 'crime'
  | 'history';

export type MovieFormatType =
  | 'all'
  | 'movie'
  | 'drama_series'
  | 'natok'
  | 'web_series'
  | 'cartoon_anime'
  | 'documentary'
  | 'short_film'
  | 'song';
export type MovieHouseMode = 'cinema' | 'youtube';

export interface MovieLanguageOption {
  label: string;
  code?: string;
}

export interface MovieSubtitleTrack {
  label: string;
  lang?: string;
  url: string;
  isDefault?: boolean;
}

export interface MovieStoryboardData {
  urls: string[];
  interval: number;
  thumbWidth: number;
  thumbHeight: number;
  columns: number;
  rows: number;
  totalCount: number;
}

export interface MovieServerStream {
  name: string;
  label: string;
  quality?: string;
  type: 'embed' | 'direct' | 'hls';
  url: string;
  subtitles?: MovieSubtitleTrack[];
}

export interface MovieCatalogItem {
  id: string;
  source: 'youtube' | 'dailymotion' | 'archive' | 'bilibili' | 'rutube' | 'peertube' | 'odysee' | 'cinema';
  region: Exclude<MovieRegion, 'all' | 'kolkata_bn' | 'hindi_dub'>;
  regionLabel: string;
  genre: Exclude<MovieGenre, 'all'>;
  genreLabel: string;
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  typeLabel: string;
  title: string;
  description: string;
  youtubeId?: string;
  embedUrl?: string;
  backupEmbedUrls?: string[];
  videoUrl?: string;
  imdbId?: string;
  tmdbId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  thumbnailUrl: string;
  backdropUrl?: string;
  logoUrl?: string;
  rating?: string;
  runtime?: string;
  cast?: string[];
  director?: string[];
  genres?: string[];
  country?: string;
  streams?: MovieServerStream[];
  subtitles?: MovieSubtitleTrack[];
  availableLanguages?: MovieLanguageOption[];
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
  action: 'Action',
  adventure: 'Adventure',
  comedy: 'Comedy',
  drama: 'Drama',
  cartoon: 'Animation',
  scifi: 'Sci-Fi',
  romance: 'Romance',
  thriller: 'Thriller',
  horror: 'Horror',
  mystery: 'Mystery',
  fantasy: 'Fantasy',
  family: 'Family',
  crime: 'Crime',
  history: 'History',
};

const GENRE_QUERY_BOOST: Record<Exclude<MovieGenre, 'all'>, string> = {
  action: 'action blockbuster fight Hindi dubbed full movie',
  adventure: 'Avengers Avatar adventure fantasy Hindi dubbed full movie',
  comedy: 'comedy hilarious full movie drama',
  drama: 'emotional family drama full movie episode',
  cartoon: 'animated cartoon anime movie Hindi dubbed full movie',
  scifi: 'sci-fi fantasy superhero Avatar Avengers Hindi dubbed full movie',
  romance: 'romantic love story full drama movie',
  thriller: 'suspense mystery thriller full movie Hindi dubbed',
  horror: 'horror supernatural haunted full movie',
  mystery: 'mystery detective suspense full movie',
  fantasy: 'fantasy magic epic adventure full movie',
  family: 'family feel-good adventure full movie',
  crime: 'crime gangster heist thriller full movie',
  history: 'historical war biography epic full movie',
};

function classifyMovieGenre(
  title: string,
  description: string,
  defaultGenre: Exclude<MovieGenre, 'all'> = 'drama'
): { genre: Exclude<MovieGenre, 'all'>; genreLabel: string } {
  const hay = `${title} ${description}`.toLowerCase();
  if (
    /\b(cartoon|anime|animated|animation|doraemon|shinchan|pokemon|naruto|dragon ball|one piece|ghibli|pixar|disney|tom and jerry|bugs bunny|popeye|donghua)\b|কার্টুন|অ্যানিমে/i.test(
      hay
    )
  ) {
    return { genre: 'cartoon', genreLabel: GENRE_LABELS.cartoon };
  }
  if (/\b(horror|ghost|haunted|demon|conjuring|zombie|bhoot)\b/i.test(hay)) {
    return { genre: 'horror', genreLabel: GENRE_LABELS.horror };
  }
  if (/\b(mystery|detective|clue|whodunit|enigma)\b/i.test(hay)) {
    return { genre: 'mystery', genreLabel: GENRE_LABELS.mystery };
  }
  if (/\b(fantasy|magic|wizard|witch|dragon|myth)\b/i.test(hay)) {
    return { genre: 'fantasy', genreLabel: GENRE_LABELS.fantasy };
  }
  if (/\b(crime|gangster|heist|cartel|mafia|underworld)\b/i.test(hay)) {
    return { genre: 'crime', genreLabel: GENRE_LABELS.crime };
  }
  if (/\b(history|historical|biography|empire|dynasty|kingdom|war)\b/i.test(hay)) {
    return { genre: 'history', genreLabel: GENRE_LABELS.history };
  }
  if (/\b(family|kids|childhood|home)\b/i.test(hay)) {
    return { genre: 'family', genreLabel: GENRE_LABELS.family };
  }
  if (/\b(avengers|avatar|adventure|jungle|quest|pirate|expedition|treasure|hero|marvel|spider)\b/i.test(hay)) {
    return { genre: 'adventure', genreLabel: GENRE_LABELS.adventure };
  }
  if (/\b(sci-fi|scifi|space|alien|robot|future|matrix|cyber|galaxy|planet|time travel)\b/i.test(hay)) {
    return { genre: 'scifi', genreLabel: GENRE_LABELS.scifi };
  }
  if (/\b(comedy|funny|hasir|laugh|hilarious|humour|humor|কমেডি|হাসির)\b/i.test(hay)) {
    return { genre: 'comedy', genreLabel: GENRE_LABELS.comedy };
  }
  if (/\b(thriller|murder|suspense)\b/i.test(hay)) {
    return { genre: 'thriller', genreLabel: GENRE_LABELS.thriller };
  }
  if (/\b(action|fight|commando|killer|revenge|martial|kung fu|don)\b/i.test(hay)) {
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
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  typeLabel: string;
  defaultGenre: Exclude<MovieGenre, 'all'>;
  query: string;
  dmQuery?: string;
  rtQuery?: string;
  biliQuery?: string;
  ptQuery?: string;
  odyQuery?: string;
}

const REGION_LABELS: Record<CanonicalMovieRegion, string> = {
  bangla_bd: 'Bangladesh',
  india: 'India',
  pakistan: 'Pakistan',
  nepal: 'Nepal',
  china: 'China',
  korea: 'Korea',
  japan: 'Japan',
  hollywood: 'Hollywood',
  turkey: 'Turkey',
  uk: 'United Kingdom',
};

const REGION_MOVIE_QUERIES: Record<CanonicalMovieRegion, MovieQueryPlan[]> = {
  bangla_bd: [
    {
      region: 'bangla_bd',
      regionLabel: 'Bangladesh',
      contentType: 'movie',
      typeLabel: 'Bangla Movie',
      defaultGenre: 'action',
      query: 'Bangla full movie Bangladesh cinema HD',
      dmQuery: 'Bangla full movie',
      rtQuery: 'Bangla full movie',
      ptQuery: 'Bangla movie',
      biliQuery: 'Bangla cinema full movie',
      odyQuery: 'Bangla full movie',
    },
    {
      region: 'bangla_bd',
      regionLabel: 'Bangladesh',
      contentType: 'drama',
      typeLabel: 'Bangla Natok',
      defaultGenre: 'drama',
      query: 'Bangla natok full drama Mosharraf Karim Afran Nisho Apurba',
      dmQuery: 'Bangla natok full',
      rtQuery: 'Bangla natok full',
      ptQuery: 'Bangla natok',
      odyQuery: 'Bangla natok full',
    },
    {
      region: 'bangla_bd',
      regionLabel: 'Bangladesh',
      contentType: 'series',
      typeLabel: 'Bangla Web Series',
      defaultGenre: 'thriller',
      query: 'Bangla web series full episode Bachelor Point Syndicate',
      dmQuery: 'Bangla web series full episode',
      rtQuery: 'Bangla series episode',
      ptQuery: 'Bangla web series',
      odyQuery: 'Bangla web series episode',
    },
    {
      region: 'bangla_bd',
      regionLabel: 'Bangladesh',
      contentType: 'drama',
      typeLabel: 'Comedy Natok',
      defaultGenre: 'comedy',
      query: 'Bangla comedy natok full drama',
      dmQuery: 'Bangla comedy natok',
      rtQuery: 'Bangla new natok',
    },
  ],
  india: [
    {
      region: 'india',
      regionLabel: 'India',
      contentType: 'movie',
      typeLabel: 'Hindi & South Dubbed',
      defaultGenre: 'action',
      query: 'South Indian Hindi dubbed full movie HD official',
      dmQuery: 'Hindi dubbed full movie South',
      rtQuery: 'South Indian Hindi dubbed full movie',
      ptQuery: 'Hindi full movie',
      biliQuery: 'Indian action full movie',
      odyQuery: 'Hindi dubbed full movie',
    },
    {
      region: 'india',
      regionLabel: 'India',
      contentType: 'movie',
      typeLabel: 'Bengali Movie',
      defaultGenre: 'drama',
      query: 'Kolkata Bengali full movie Jeet Dev Prosenjit HD',
      dmQuery: 'Bengali full movie Kolkata',
      rtQuery: 'Bengali full movie',
      ptQuery: 'Bengali movie',
      odyQuery: 'Bengali full movie',
    },
    {
      region: 'india',
      regionLabel: 'India',
      contentType: 'series',
      typeLabel: 'Hindi Web Series',
      defaultGenre: 'thriller',
      query: 'Hindi web series full episode crime thriller',
      dmQuery: 'Hindi web series full episode',
      rtQuery: 'Hindi web series episode',
      ptQuery: 'Hindi series',
      odyQuery: 'Hindi web series episode',
    },
  ],
  pakistan: [
    {
      region: 'pakistan',
      regionLabel: 'Pakistan',
      contentType: 'drama',
      typeLabel: 'Pakistani Drama',
      defaultGenre: 'romance',
      query: 'Pakistani drama full episode Hum TV ARY Digital Geo',
      dmQuery: 'Pakistani drama full episode',
      rtQuery: 'Pakistani drama episode',
      ptQuery: 'Pakistani drama',
      odyQuery: 'Pakistani drama full episode',
    },
    {
      region: 'pakistan',
      regionLabel: 'Pakistan',
      contentType: 'movie',
      typeLabel: 'Pakistani Movie',
      defaultGenre: 'comedy',
      query: 'Pakistani full movie telefilm comedy HD',
      dmQuery: 'Pakistani telefilm full movie',
      rtQuery: 'Pakistani full movie',
      ptQuery: 'Pakistani movie',
    },
  ],
  nepal: [
    {
      region: 'nepal',
      regionLabel: 'Nepal',
      contentType: 'movie',
      typeLabel: 'Nepali Movie',
      defaultGenre: 'drama',
      query: 'Nepali full movie superhit official HD',
      dmQuery: 'Nepali full movie',
      rtQuery: 'Nepali full movie',
      ptQuery: 'Nepali movie',
    },
    {
      region: 'nepal',
      regionLabel: 'Nepal',
      contentType: 'drama',
      typeLabel: 'Nepali Drama',
      defaultGenre: 'comedy',
      query: 'Nepali serial drama full episode official',
      dmQuery: 'Nepali drama episode',
    },
  ],
  china: [
    {
      region: 'china',
      regionLabel: 'China',
      contentType: 'drama',
      typeLabel: 'Chinese Drama',
      defaultGenre: 'romance',
      query: 'Chinese drama Hindi dubbed full episode C-Drama',
      dmQuery: 'Chinese drama Hindi dubbed episode',
      rtQuery: 'Chinese drama Hindi dubbed',
      biliQuery: 'Chinese fantasy romance full',
      ptQuery: 'Chinese drama',
      odyQuery: 'Chinese drama Hindi dubbed',
    },
    {
      region: 'china',
      regionLabel: 'China',
      contentType: 'movie',
      typeLabel: 'Chinese Movie',
      defaultGenre: 'action',
      query: 'Chinese action fantasy movie Hindi dubbed full movie',
      dmQuery: 'Chinese movie Hindi dubbed full',
      rtQuery: 'Chinese movie Hindi dubbed',
      biliQuery: 'kung fu wuxia full movie',
      ptQuery: 'Chinese martial arts movie',
      odyQuery: 'Chinese movie Hindi dubbed',
    },
    {
      region: 'china',
      regionLabel: 'China',
      contentType: 'anime',
      typeLabel: 'Donghua & Anime',
      defaultGenre: 'cartoon',
      query: 'Chinese donghua anime full episode movie',
      dmQuery: 'donghua full episode',
      rtQuery: 'Chinese donghua anime',
      biliQuery: 'donghua 3d anime full',
      odyQuery: 'donghua anime episode',
    },
  ],
  korea: [
    {
      region: 'korea',
      regionLabel: 'Korea',
      contentType: 'drama',
      typeLabel: 'K-Drama',
      defaultGenre: 'romance',
      query: 'Korean drama Hindi dubbed full episode K-Drama',
      dmQuery: 'Korean drama Hindi dubbed',
      rtQuery: 'Korean drama Hindi dubbed',
      biliQuery: 'Korean drama full episode',
      ptQuery: 'Korean drama',
      odyQuery: 'Korean drama Hindi dubbed',
    },
    {
      region: 'korea',
      regionLabel: 'Korea',
      contentType: 'movie',
      typeLabel: 'Korean Movie',
      defaultGenre: 'thriller',
      query: 'Korean action thriller movie Hindi dubbed full movie',
      dmQuery: 'Korean full movie Hindi dubbed',
      rtQuery: 'Korean movie Hindi dubbed',
      ptQuery: 'Korean movie',
      odyQuery: 'Korean movie Hindi dubbed',
    },
  ],
  japan: [
    {
      region: 'japan',
      regionLabel: 'Japan',
      contentType: 'anime',
      typeLabel: 'Anime Movie',
      defaultGenre: 'cartoon',
      query: 'Japanese anime movie Hindi dubbed full movie',
      dmQuery: 'anime Hindi dubbed full movie',
      rtQuery: 'anime full movie Hindi',
      biliQuery: 'Japanese anime film full',
      ptQuery: 'Japanese anime movie',
      odyQuery: 'anime Hindi dubbed full',
    },
    {
      region: 'japan',
      regionLabel: 'Japan',
      contentType: 'anime',
      typeLabel: 'Anime Series',
      defaultGenre: 'cartoon',
      query: 'anime Hindi dubbed full episode series',
      dmQuery: 'anime Hindi dubbed episode',
      rtQuery: 'anime series Hindi dubbed',
      biliQuery: 'Japanese anime episode full',
      odyQuery: 'anime episode Hindi dubbed',
    },
  ],
  hollywood: [
    {
      region: 'hollywood',
      regionLabel: 'Hollywood',
      contentType: 'movie',
      typeLabel: 'Hollywood Movie',
      defaultGenre: 'adventure',
      query: 'Hollywood Avengers Avatar adventure movie Hindi dubbed full',
      dmQuery: 'Hollywood Hindi dubbed full movie',
      rtQuery: 'Hollywood full movie Hindi dubbed',
      ptQuery: 'sci-fi action full movie',
      biliQuery: 'Hollywood sci-fi action full movie',
      odyQuery: 'Hollywood movie Hindi dubbed',
    },
    {
      region: 'hollywood',
      regionLabel: 'Hollywood',
      contentType: 'series',
      typeLabel: 'Web Series',
      defaultGenre: 'scifi',
      query: 'Hollywood sci-fi action web series full episode',
      dmQuery: 'Hollywood series full episode Hindi',
      rtQuery: 'fantasy series episode',
      ptQuery: 'sci-fi web series episode',
      odyQuery: 'hollywood series episode',
    },
    {
      region: 'hollywood',
      regionLabel: 'Cartoons & Animation',
      contentType: 'anime',
      typeLabel: 'Anime & Cartoon',
      defaultGenre: 'cartoon',
      query: 'animated cartoon movie Hindi dubbed full movie',
      dmQuery: 'cartoon animated full movie Hindi',
      rtQuery: 'cartoon animated full movie',
      biliQuery: '3d animation movie full',
      ptQuery: 'animated feature film cartoon',
      odyQuery: 'animated cartoon movie full',
    },
  ],
  turkey: [
    {
      region: 'turkey',
      regionLabel: 'Turkey',
      contentType: 'drama',
      typeLabel: 'Turkish Drama',
      defaultGenre: 'history',
      query: 'Turkish drama Kurulus Osman Ertugrul series',
      dmQuery: 'Turkish drama full episode',
    },
  ],
  uk: [
    {
      region: 'uk',
      regionLabel: 'United Kingdom',
      contentType: 'series',
      typeLabel: 'British Series',
      defaultGenre: 'crime',
      query: 'British crime mystery series Sherlock Peaky Blinders',
      dmQuery: 'British mystery series full',
    },
  ],
};

const NON_MOVIE_NOISE_RE =
  /(?:kamera\s*arkas[iı\u0131]?|reacci[oó]n|resumen|роблокс|майнкрафт|прохождение|гайды?|\b(?:trailers?|teasers?|official\s*promos?|promos?|first\s*look|glimpse|making\s*of|behind\s*the\s*scenes|explained\s*in|explain\s*in\s*hindi|bangla\s*explanation|ending\s*explained|story\s*explained|every\s*.*explained|complete\s*story\s*&\s*timeline|movie\s*explanation|recaps?|reviews?|roasts?|reactions?|reacts\b|reaction\s*mashup|reaction\s*highlights|box\s*office|lyrical|jukebox|full\s*audio\s*song|all\s*songs|full\s*songs|video\s*songs?|movie\s*songs?|audio\s*songs?|title\s*song|item\s*song|songs?\s*compilation|(?:hindi|bangla|old)\s*(?:romantic|hit|melody)?\s*songs?|status\s*video|ringtone|capcut|template|tiktok|reels|shorts|roblox\w*|minecraft\w*|rblx|gta\w*|free\s*fire|pubg|destiny\s*2|back4blood|among\s*us|mario\s*party|lego\s*marvel|melon\s*playground|longplay|gmod|fan\s*theor(?:y|ies)|alur\s*cerita|alur\s*drakor|smartest\s*decisions|craziest.*moments|kill\s*count|rant\b|recipe|cake|chatni|ramblings|adult\s*web|adult\s*film|adult\s*movie|ullu|altbalaji|kooku|nuefliks|fliz|hunters|primeflix|atrangi|besharams|uncut|b\s*grade|hot\s*scene|hot\s*web|hot\s*video|hot\s*movie|desi\s*hot|masala\s*hot|bhabhi\s*hot|sexy|romance\s*hot|romantic\s*hot|bold\s*scene|bold\s*web|hotties|babes|mating|kissing\s*scene|bed\s*scene|bikini|nude|nudity|strip|nsfw|onlyfans|camgirl|kamasutra|sex|porn|xxx|erotic|dr\.?\s*sex|must\s*watch.*recommendations|top\s*\d+|news\s*\d+|news\s*bulletin|breaking\s*news|live\s*news|cnn\s*live|weather|polls?\s+counting|elections?\b|election\s*-?\s*updates?|samiti\s+results|chunav|pm\s*modi|vote\s*counting|panchayat\s*samiti|podcasts?|interviews?|press\s*meet|vlogs?|unboxing|gameplay|walkthrough|cutscenes?|friday\s*night\s*funkin|fnf\b|esports?|tournament|highlights|status|mashup|standup|live\s*stream|x-rated)\b|\bsong\b(?!.*(?:full\s*movie|natok|drama|cinema))|#shorts|অশ্লীল|সেক্স|হট\s*ভিডিও|কামসূত্র|总决赛|亚太杯|解说|(?:^|[\s([\-_])18\+(?=[\s)\]\-_]|$)|\+18)/i;

const YMOVIE_NOISE_RE =
  /(?:роблокс|майнкрафт|прохождение|гайды?|\b(?:trailers?|teasers?|official\s*promos?|first\s*look|glimpse|making\s*of|behind\s*the\s*scenes|explained\s*in|explain\s*in\s*hindi|bangla\s*explanation|ending\s*explained|story\s*explained|movie\s*explanation|recaps?|reviews?|roasts?|reactions?|reacts\b|status\s*video|ringtone|capcut|template|tiktok|reels|shorts|roblox\w*|minecraft\w*|rblx|gta\w*|free\s*fire|pubg|among\s*us|gameplay|walkthrough|cutscenes?|esports?|tournament|recipe|cooking|how\s*to\s*make|tutorial|vlogs?|daily\s*vlog|my\s*vlog|unboxing|tech\s*review|podcasts?|interviews?|press\s*meet|news\s*\d+|news\s*bulletin|breaking\s*news|live\s*news|weather|elections?\b|chunav|vote\s*counting|standup|adult\s*web|adult\s*film|adult\s*movie|ullu|altbalaji|kooku|uncut|hot\s*scene|hot\s*web|hot\s*video|sexy|bikini|nude|nudity|nsfw|onlyfans|kamasutra|sex|porn|xxx|erotic)\b|#shorts|অশ্লীল|সেক্স|হট\s*ভিডিও|কামসূত্র|ব্লগ|গেমপ্লে|রান্না|(?:^|[\s([\-_])18\+(?=[\s)\]\-_]|$)|\+18)/i;

const YMOVIE_SONG_RE =
  /(?:\b(?:song|songs|music\s*video|official\s*(?:music\s*)?video|lyric(?:al)?\s*video|audio\s*song|full\s*audio|video\s*song|movie\s*song|title\s*song|jukebox|ost|soundtrack|gaana|gaan|lofi|nasheed|gojol|cover\s*song|qawwali|mashup|coke\s*studio)\b|গান|সংগীত|মিউজিক\s*ভিডিও|গজল|অডিও\s*গান|ছবির\s*গান)/i;

const YT_POSITIVE_CINEMA_RE =
  /(?:\b(?:full\s*movie|movie|cinema|film|natok|telefilm|drama|web\s*series|serial|episode|ep\.?\s*\d+|season\s*\d+|anime|cartoon|animated|animation|hindi\s*dubbed|bangla\s*dubbed|bangla\s*natok|bangla\s*movie)\b|নাটক|টেলিফিল্ম|সিনেমা|পূর্ণদৈর্ঘ্য|মুভি|সিরিজ|ড্রামা|পর্ব|কার্টুন|অ্যানিমে)/i;

const GENERIC_QUERY_STOPWORDS = new Set([
  'full',
  'movie',
  'movies',
  'film',
  'drama',
  'natok',
  'bangla',
  'hindi',
  'dubbed',
  'episode',
  'episodes',
  'series',
  'season',
  'new',
  'latest',
  'hd',
  '4k',
  'the',
  'and',
  'part',
  'all',
  'of',
  'in',
  'to',
  'song',
  'songs',
  'music',
  'video',
  'audio',
  'official',
  'gaan',
  'gaana',
  'ost',
  'lyrics',
  'lyrical',
  'গান',
]);

const BENGALI_CINEMA_PHRASE_MAP: Array<[RegExp, string]> = [
  [/তুফান/g, 'Toofan'],
  [/প্রিয়তমা|প্রিয়তমা/g, 'Priyotoma'],
  [/হাওয়া|হাওয়া/g, 'Hawa'],
  [/সুড়ঙ্গ|সুরঙ্গ/g, 'Surongo'],
  [/পরাণ/g, 'Poran'],
  [/দামাল/g, 'Damal'],
  [/ব্যাচেলর\s*পয়েন্ট|ব্যাচেলর\s*পয়েন্ট/g, 'Bachelor Point'],
  [/কারাগার/g, 'Karagar'],
  [/তাকদীর/g, 'Taqdeer'],
  [/মহানগর/g, 'Mohanagar'],
  [/সিন্ডিকেট/g, 'Syndicate'],
  [/কাইজার/g, 'Kaiser'],
  [/অ্যাভেঞ্জার্স/g, 'Avengers'],
  [/স্পাইডার[\s-]*ম্যান/g, 'Spider-Man'],
  [/আয়রন[\s-]*ম্যান|আয়রন[\s-]*ম্যান/g, 'Iron Man'],
  [/ব্যাটম্যান/g, 'Batman'],
  [/সুপারম্যান/g, 'Superman'],
  [/অ্যাভাটার/g, 'Avatar'],
  [/টাইটানিক/g, 'Titanic'],
  [/ইনসেপশন/g, 'Inception'],
  [/ইন্টারস্টেলার/g, 'Interstellar'],
  [/জওয়ান|জওয়ান/g, 'Jawan'],
  [/পাঠান/g, 'Pathaan'],
  [/পুষ্পা/g, 'Pushpa'],
  [/অ্যানিমেল/g, 'Animal'],
  [/দঙ্গল/g, 'Dangal'],
  [/কল্কি/g, 'Kalki'],
  [/স্ত্রী/g, 'Stree'],
  [/স্কুইড\s*গেম/g, 'Squid Game'],
  [/নারুতো/g, 'Naruto'],
  [/ডোরেমন/g, 'Doraemon'],
  [/সলো\s*লেভেলিং/g, 'Solo Leveling'],
  [/ডেমন\s*স্লেয়ার|ডেমন\s*স্লেয়ার/g, 'Demon Slayer'],
  [/জুৎসু\s*কাইসেন|জুজুৎসু\s*কাইসেন/g, 'Jujutsu Kaisen'],
  [/ওয়ান\s*পিস|ওয়ান\s*পিস/g, 'One Piece'],
  [/হ্যারি\s*পটার/g, 'Harry Potter'],
  [/লর্ড\s*অব\s*দ্য\s*রিংস/g, 'Lord of the Rings'],
  [/ফাস্ট\s*অ্যান্ড\s*ফিউরিয়াস|ফাস্ট\s*এন্ড\s*ফিউরিয়াস/g, 'Fast and Furious'],
  [/মিশন\s*ইম্পসিবল/g, 'Mission Impossible'],
  [/জন\s*উইক/g, 'John Wick'],
  [/ভৌতিক\s*মুভি|ভুতের\s*মুভি|ভূতের\s*সিনেমা/g, 'Horror movie'],
  [/কমেডি\s*মুভি|হাসির\s*মুভি/g, 'Comedy movie'],
  [/রোমান্টিক\s*মুভি|ভালোবাসার\s*মুভি/g, 'Romance movie'],
  [/অ্যাকশন\s*মুভি|একশন\s*মুভি/g, 'Action movie'],
  [/সাইন্স\s*ফিকশন|সায়েন্স\s*ফিকশন/g, 'Sci-Fi movie'],
  [/হঠাৎ\s*বৃষ্টি/g, 'Hothat Brishti'],
  [/রংবাজ/g, 'Rangbaaz'],
  [/বাংলা\s*নাটক/g, 'Bangla natok'],
  [/বাংলা\s*মুভি/g, 'Bangla movie'],
  [/হিন্দি\s*মুভি/g, 'Hindi movie'],
  [/কোরিয়ান\s*ড্রামা|কোরিয়ান\s*ড্রামা/g, 'Korean drama'],
  [/অ্যানিমে/g, 'anime'],
  [/কার্টুন/g, 'cartoon'],
];

const BN_CHAR_MAP: Record<string, string> = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', '্': '', 'ং': 'ng', 'ঃ': 'h', 'ঁ': 'n',
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng',
  'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
  'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
  'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h',
  'ড়': 'r', 'ড়': 'r', 'ঢ়': 'rh', 'ঢ়': 'rh', 'য়': 'y', 'য়': 'y', 'ৎ': 't',
};

function transliterateBengaliToLatin(text: string): string {
  let out = '';
  for (const ch of text) {
    out += BN_CHAR_MAP[ch] !== undefined ? BN_CHAR_MAP[ch] : ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function normalizeCinemaSearchQuery(raw: string): string {
  let q = String(raw || '').trim();
  if (!q) return '';
  for (const [re, rep] of BENGALI_CINEMA_PHRASE_MAP) {
    q = q.replace(re, rep);
  }
  if (/[\u0980-\u09ff]/.test(q)) {
    const translit = transliterateBengaliToLatin(q);
    if (translit.length >= 2 && !/[\u0980-\u09ff]/.test(translit)) {
      q = translit;
    }
  }
  const low = q.toLowerCase().replace(/\s+/g, ' ');
  const typoMap: Array<[RegExp, string]> = [
    [/\ball\s*of\s*us\s*(?:are\s*)?death\b/gi, 'All of Us Are Dead'],
    [/\balice\s*(?:in\s*)?bod[oa]land\b/gi, 'Alice in Borderland'],
    [/\balice\s*(?:in\s*)?border\s*land\b/gi, 'Alice in Borderland'],
    [/\bsweet\s*hom[e]?\b/gi, 'Sweet Home'],
    [/\bsquide?\s*games?\b/gi, 'Squid Game'],
    [/\bweak\s*hir[oa]\b/gi, 'Weak Hero'],
    [/\bsolo\s*levl?ing\b/gi, 'Solo Leveling'],
    [/\bdemon\s*slayr\b/gi, 'Demon Slayer'],
    [/\bvincen[jz]o\b/gi, 'Vincenzo'],
    [/\bmir[jz]apur\b/gi, 'Mirzapur'],
    [/\bpanchay[ea]t\b/gi, 'Panchayat'],
    [/\bstranger\s*thing\b/gi, 'Stranger Things'],
    [/\bmoney\s*heist\b/gi, 'Money Heist'],
    [/\bk[\s-]?drama\b/gi, 'Korean drama'],
    [/\bc[\s-]?drama\b/gi, 'Chinese drama'],
  ];
  for (const [re, rep] of typoMap) {
    if (re.test(low)) {
      q = q.replace(re, rep);
    }
  }
  return q.trim();
}

const cinemaQueryTranslationCache = new Map<string, string>();

async function translateCinemaQueryToEnglish(raw: string): Promise<string> {
  const cleanRaw = String(raw || '').trim();
  if (!cleanRaw) return '';
  const hasNonLatin = /[^\u0000-\u024F\s\d.,!?'"():\-_/+&]/.test(cleanRaw);
  const preNormalized = normalizeCinemaSearchQuery(cleanRaw);
  if (!hasNonLatin) return preNormalized;

  // If phrase map already fully converted Bengali/non-Latin to English, return immediately
  const preStillNonLatin = /[^\u0000-\u024F\s\d.,!?'"():\-_/+&]/.test(preNormalized);
  const hasNonBanglaScript = /[^\u0000-\u024F\u0980-\u09FF\s\d.,!?'"():\-_/+&]/.test(cleanRaw);
  if (!hasNonBanglaScript && !preStillNonLatin && preNormalized.toLowerCase() !== transliterateBengaliToLatin(cleanRaw).toLowerCase()) {
    return preNormalized;
  }

  const cached = cinemaQueryTranslationCache.get(cleanRaw);
  if (cached) return cached;

  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(cleanRaw)}`,
      { signal: AbortSignal.timeout(1800) }
    );
    if (res.ok) {
      const json: any = await res.json().catch(() => null);
      const translated = Array.isArray(json?.[0])
        ? json[0].map((seg: any) => String(seg?.[0] || '')).join('').trim()
        : '';
      if (translated && translated.length >= 2) {
        const finalNorm = normalizeCinemaSearchQuery(translated);
        if (cinemaQueryTranslationCache.size > 400) cinemaQueryTranslationCache.clear();
        cinemaQueryTranslationCache.set(cleanRaw, finalNorm);
        return finalNorm;
      }
    }
  } catch {
    // Fall back silently to static phrase + transliteration
  }
  return preNormalized;
}

function extractSearchRelevanceTokens(q: string): string[] {
  return String(q || '')
    .toLowerCase()
    .split(/[^a-z0-9\u0980-\u09ff]+/i)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !GENERIC_QUERY_STOPWORDS.has(w));
}

function isCyrillicNoiseForQuery(title: string, query: string): boolean {
  const queryHasCyrillic = /[\u0400-\u04ff]/.test(String(query || ''));
  if (queryHasCyrillic) return false;
  const cyrillicCount = (String(title || '').match(/[\u0400-\u04ff]/g) || []).length;
  if (cyrillicCount < 3) return false;
  // Allow Cyrillic metadata ONLY if the English query tokens clearly match (e.g. "Solo Leveling 3 сезон")
  const tokens = extractSearchRelevanceTokens(query);
  const low = String(title || '').toLowerCase();
  if (tokens.length >= 2 && tokens.every((t) => low.includes(t))) {
    return false;
  }
  return true;
}

function isCinemaSearchRelevant(title: string, _description: string, rawQuery: string): boolean {
  const cleanQ = normalizeCinemaSearchQuery(rawQuery);
  if (!cleanQ) return true;
  if (isCyrillicNoiseForQuery(title, cleanQ)) return false;

  const tokens = extractSearchRelevanceTokens(cleanQ);
  const titleLow = String(title || '').toLowerCase();
  if (tokens.length === 0) return true;
  const matched = tokens.filter((t) => titleLow.includes(t) || (t.length >= 4 && titleLow.includes(t.slice(0, 4)))).length;
  if (tokens.length >= 2) {
    return matched >= Math.max(1, Math.ceil(tokens.length * 0.6));
  }
  return matched >= 1;
}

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

function isCartoonOrAnimeText(raw: string): boolean {
  return /\b(cartoon|anime|animated|animation|doraemon|shinchan|pokemon|naruto|dragon ball|one piece|ghibli|pixar|disney|tom and jerry|bugs bunny|popeye|donghua)\b|কার্টুন|অ্যানিমে/i.test(
    raw
  );
}

function resolveDetectedContentType(
  rawTitle: string,
  planType: 'movie' | 'drama' | 'series' | 'anime'
): 'movie' | 'drama' | 'series' | 'anime' {
  if (planType === 'anime' || isCartoonOrAnimeText(rawTitle)) return 'anime';
  if (/\b(series|season|web\s*series|ep\.?\s*\d+|episode\s*\d+|পর্ব)\b/i.test(rawTitle)) return 'series';
  if (planType === 'drama' || /\b(natok|drama|telefilm|serial)\b|নাটক|টেলিফিল্ম/i.test(rawTitle)) return 'drama';
  return planType;
}

function isValidCinemaItem(
  title: string,
  durationSeconds: number,
  contentType: 'movie' | 'drama' | 'series' | 'anime',
  relaxedSearch = false,
  description = ''
): boolean {
  if (!title || NON_MOVIE_NOISE_RE.test(`${title} ${description}`)) return false;
  if (/^(private video|deleted video|unavailable video)$/i.test(title.trim())) return false;
  if (contentType === 'anime') {
    return durationSeconds >= (relaxedSearch ? 300 : 540);
  }
  const minSeconds = relaxedSearch ? 300 : contentType === 'movie' ? 1800 : 720;
  return durationSeconds >= minSeconds;
}

function isValidYouTubeCinemaItem(
  title: string,
  description: string,
  durationSeconds: number,
  contentType: 'movie' | 'drama' | 'series' | 'anime',
  relaxedSearch = false,
  allowSongs = false
): boolean {
  if (!title) return false;
  if (/^(private video|deleted video|unavailable video)$/i.test(title.trim())) return false;
  const hay = `${title} ${description}`;
  if (allowSongs) {
    if (YMOVIE_NOISE_RE.test(hay)) return false;
    const isSong = YMOVIE_SONG_RE.test(hay);
    const isCinema = YT_POSITIVE_CINEMA_RE.test(hay);
    if (!isSong && !isCinema) return false;
    if (isSong && (durationSeconds <= 720 || !YT_POSITIVE_CINEMA_RE.test(title))) {
      return durationSeconds >= 90 && durationSeconds <= 5400;
    }
  } else {
    if (!isValidCinemaItem(title, durationSeconds, contentType, relaxedSearch, description)) return false;
    if (!YT_POSITIVE_CINEMA_RE.test(hay)) return false;
  }

  const isAnime = contentType === 'anime' || isCartoonOrAnimeText(hay);
  if (isAnime) {
    return durationSeconds >= (relaxedSearch ? 480 : 720);
  }
  if (contentType === 'movie' && !/\b(natok|drama|episode|ep\.?\s*\d+|series|season)\b|নাটক|পর্ব/i.test(title)) {
    return durationSeconds >= (relaxedSearch ? 1200 : 2100);
  }
  return durationSeconds >= (relaxedSearch ? 480 : 900);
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
  const minMinutes = relaxedSearch ? 5 : plan.contentType === 'movie' ? 30 : 10;
  const limit = relaxedSearch ? 16 : 12;
  const url = `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}&longer_than=${minMinutes}&fields=id,title,description,duration,thumbnail_720_url,views_total,status&sort=relevance&limit=${limit}&page=${page}`;
  try {
    const res = await fetch(url, { headers: DM_HEADERS, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.list) ? data.list : [];
    const out: MovieCatalogItem[] = [];
    for (const v of list) {
      const dmId = String(v?.id || '').trim();
      const dmStatus = String(v?.status || 'published').toLowerCase();
      if (dmStatus && dmStatus !== 'published' && dmStatus !== 'ready') continue;
      const rawTitle = String(v?.title || '').trim();
      const durSec = Number(v?.duration || 0);
      const rawDesc = decodeHtmlEntities(String(v?.description || '').replace(/<[^>]+>/g, '')).trim().slice(0, 220);
      if (!dmId || !isValidCinemaItem(rawTitle, durSec, plan.contentType, relaxedSearch, rawDesc)) continue;
      if (isCyrillicNoiseForQuery(rawTitle, query)) continue;
      const cleanTitle = cleanMovieDisplayTitle(rawTitle);
      if (relaxedSearch && !isCinemaSearchRelevant(rawTitle, rawDesc, query)) continue;
      const genreMeta = classifyMovieGenre(rawTitle, rawDesc, plan.defaultGenre);
      out.push({
        id: `dm_mov_${dmId}`,
        source: 'dailymotion',
        region: plan.region,
        regionLabel: plan.regionLabel,
        genre: genreMeta.genre,
        genreLabel: genreMeta.genreLabel,
        contentType: resolveDetectedContentType(rawTitle, plan.contentType),
        typeLabel: plan.typeLabel,
        title: cleanTitle,
        description: rawDesc,
        embedUrl: `https://www.dailymotion.com/embed/video/${encodeURIComponent(dmId)}?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false`,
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
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.results) ? data.results : [];
    const out: MovieCatalogItem[] = [];
    for (const v of list) {
      const rtId = String(v?.id || '').trim();
      const rawTitle = String(v?.title || '').trim();
      const durSec = Number(v?.duration || 0);
      const rawDesc = decodeHtmlEntities(String(v?.description || '').replace(/<[^>]+>/g, '')).trim().slice(0, 220);
      if (!rtId || v?.is_adult || !isValidCinemaItem(rawTitle, durSec, plan.contentType, relaxedSearch, rawDesc)) continue;
      if (!isCinemaSearchRelevant(rawTitle, rawDesc, query)) continue;
      const cleanTitle = cleanMovieDisplayTitle(rawTitle);
      const genreMeta = classifyMovieGenre(rawTitle, rawDesc, plan.defaultGenre);
      const rawThumb = String(v?.thumbnail_url || '').trim();
      out.push({
        id: `rt_mov_${rtId}`,
        source: 'rutube',
        region: plan.region,
        regionLabel: plan.regionLabel,
        genre: genreMeta.genre,
        genreLabel: genreMeta.genreLabel,
        contentType: resolveDetectedContentType(rawTitle, plan.contentType),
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

async function searchPeerTubeCinema(
  query: string,
  page: number,
  plan: Pick<MovieQueryPlan, 'region' | 'regionLabel' | 'contentType' | 'typeLabel' | 'defaultGenre'>,
  relaxedSearch = false
): Promise<MovieCatalogItem[]> {
  try {
    const minSec = relaxedSearch ? 300 : plan.contentType === 'anime' ? 540 : plan.contentType === 'movie' ? 1800 : 720;
    const start = Math.max(0, (page - 1) * 10);
    const url = `https://sepiasearch.org/api/v1/search/videos?search=${encodeURIComponent(
      query
    )}&durationMin=${minSec}&nsfw=false&count=12&start=${start}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'MotherlandCinema/1.0' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.data) ? data.data : [];
    const out: MovieCatalogItem[] = [];
    for (const v of list) {
      if (v?.nsfw || v?.isLive) continue;
      const rawTitle = String(v?.name || '').trim();
      const durSec = Number(v?.duration || 0);
      const embedRaw = String(v?.embedUrl || '').trim();
      const uid = String(v?.shortUUID || v?.uuid || '').trim();
      const rawDesc = decodeHtmlEntities(String(v?.description || v?.truncatedDescription || '').replace(/<[^>]+>/g, ''))
        .trim()
        .slice(0, 220);
      if (
        !uid ||
        !embedRaw.startsWith('https://') ||
        !isValidCinemaItem(rawTitle, durSec, plan.contentType, relaxedSearch, rawDesc) ||
        isCyrillicNoiseForQuery(rawTitle, query)
      ) {
        continue;
      }
      const cleanTitle = cleanMovieDisplayTitle(rawTitle);
      if (relaxedSearch && !isCinemaSearchRelevant(rawTitle, rawDesc, query)) continue;
      const genreMeta = classifyMovieGenre(rawTitle, rawDesc, plan.defaultGenre);
      const thumb = String(v?.previewUrl || v?.thumbnailUrl || '').trim();
      const sep = embedRaw.includes('?') ? '&' : '?';
      out.push({
        id: `pt_mov_${uid}`,
        source: 'peertube',
        region: plan.region,
        regionLabel: plan.regionLabel,
        genre: genreMeta.genre,
        genreLabel: genreMeta.genreLabel,
        contentType: resolveDetectedContentType(rawTitle, plan.contentType),
        typeLabel: plan.typeLabel,
        title: cleanTitle,
        description: rawDesc,
        embedUrl: `${embedRaw}${sep}autoplay=1&title=0&warningTitle=0&peertubeLink=0&p2p=0`,
        thumbnailUrl: thumb,
        duration: formatDurationSeconds(durSec),
        durationSeconds: durSec,
        channelTitle: String(v?.channel?.displayName || v?.account?.displayName || plan.regionLabel),
        views: Number(v?.views || 0),
        externalUrl: String(v?.url || embedRaw),
      });
    }
    return out;
  } catch {
    return [];
  }
}

const imdbPosterCache = new Map<string, { posterUrl: string | null; cachedAt: number }>();

function extractCoreMovieSearchTitle(rawTitle: string): string {
  return String(rawTitle || '')
    .replace(/\b(?:full\s*movie|full\s*drama|full\s*natok|hindi\s*dubbed|bangla\s*dubbed|eng\s*sub|official|hd|4k|superhit|latest|episode\s*\d+|ep\.?\s*\d+|part\s*\d+|season\s*\d+)\b/gi, ' ')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function lookupVerticalPosterFromApis(
  title: string,
  contentType: MovieCatalogItem['contentType']
): Promise<string | null> {
  const core = extractCoreMovieSearchTitle(title);
  if (core.length < 3 || core.length > 65) return null;
  const asciiAlnum = core.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (asciiAlnum.length < 3) return null;

  const cacheKey = `${contentType}:${core.toLowerCase()}`;
  const cached = imdbPosterCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < 24 * 60 * 60 * 1000) {
    return cached.posterUrl;
  }

  let posterUrl: string | null = null;
  try {
    const qSlug = encodeURIComponent(core.slice(0, 48));
    const coreWords = core.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);

    // 1. Anime / Cartoon -> Jikan (MyAnimeList) crisp vertical poster first, then IMDb fallback
    if (contentType === 'anime') {
      const jRes = await fetch(`https://api.jikan.moe/v4/anime?q=${qSlug}&limit=1&sfw=true`, {
        headers: { Accept: 'application/json', 'User-Agent': 'MotherlandCinema/1.0' },
        signal: AbortSignal.timeout(1300),
      }).catch(() => null);
      if (jRes?.ok) {
        const jData: any = await jRes.json().catch(() => null);
        const topAnime = jData?.data?.[0];
        const animeTitle = String(topAnime?.title || topAnime?.title_english || '').toLowerCase();
        const imgUrl = topAnime?.images?.jpg?.large_image_url || topAnime?.images?.jpg?.image_url;
        if (imgUrl && coreWords.some((w) => animeTitle.includes(w))) {
          posterUrl = String(imgUrl);
        }
      }
    }

    // 2. IMDb vertical poster lookup (Movies, Series, Dramas & Anime fallback)
    if (!posterUrl) {
      const res = await fetch(`https://v3.sg.media-imdb.com/suggestion/${asciiAlnum[0]}/${qSlug}.json`, {
        headers: { Accept: 'application/json', 'User-Agent': 'MotherlandCinema/1.0' },
        signal: AbortSignal.timeout(1300),
      }).catch(() => null);
      if (res?.ok) {
        const data: any = await res.json().catch(() => null);
        const items: any[] = Array.isArray(data?.d) ? data.d : [];
        const best = items.find((d) => {
          const img = d?.i;
          const label = String(d?.l || '').toLowerCase();
          if (!img?.imageUrl || !Number.isFinite(img.height) || !Number.isFinite(img.width)) return false;
          if (img.height <= img.width) return false;
          if (coreWords.length === 0) return false;
          const matches = coreWords.filter((w) => label.includes(w)).length;
          return matches >= Math.max(1, Math.ceil(coreWords.length * 0.65));
        });
        if (best?.i?.imageUrl) posterUrl = String(best.i.imageUrl);
      }
    }

    // 3. TVmaze show vertical poster fallback for Series / Drama
    if (!posterUrl && (contentType === 'series' || contentType === 'drama')) {
      const tvRes = await fetch(`https://api.tvmaze.com/search/shows?q=${qSlug}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'MotherlandCinema/1.0' },
        signal: AbortSignal.timeout(1200),
      }).catch(() => null);
      if (tvRes?.ok) {
        const tvList: any[] = await tvRes.json().catch(() => []);
        const bestShow = Array.isArray(tvList)
          ? tvList.find((row) => {
              const sName = String(row?.show?.name || '').toLowerCase();
              const img = row?.show?.image?.medium || row?.show?.image?.original;
              return Boolean(img) && coreWords.some((w) => sName.includes(w));
            })
          : null;
        const tvImg = bestShow?.show?.image?.medium || bestShow?.show?.image?.original;
        if (tvImg) posterUrl = String(tvImg).replace(/^http:\/\//i, 'https://');
      }
    }
  } catch {
    posterUrl = null;
  }

  if (imdbPosterCache.size > 600) {
    const first = imdbPosterCache.keys().next().value;
    if (first) imdbPosterCache.delete(first);
  }
  imdbPosterCache.set(cacheKey, { posterUrl, cachedAt: Date.now() });
  return posterUrl;
}

async function enrichMovieBoxPosters(items: MovieCatalogItem[]): Promise<MovieCatalogItem[]> {
  if (items.length === 0) return items;
  const targets = items.slice(0, 24);
  const posters = await Promise.race([
    Promise.all(
      targets.map((m) =>
        m.source === 'archive' ? Promise.resolve(null) : lookupVerticalPosterFromApis(m.title, m.contentType)
      )
    ),
    new Promise<Array<string | null>>((resolve) =>
      setTimeout(() => resolve(targets.map(() => null)), 1700)
    ),
  ]);
  return items.map((m, idx) => {
    const pUrl = idx < posters.length ? posters[idx] : null;
    return pUrl ? { ...m, thumbnailUrl: pUrl } : m;
  });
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
        return `/api/helper-bd/stream?url=${encodeURIComponent(mp4)}&title=cinema&bvid=${encodeURIComponent(bvid)}`;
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
  plan: Pick<MovieQueryPlan, 'region' | 'regionLabel' | 'contentType' | 'typeLabel' | 'defaultGenre'>,
  relaxedSearch = false
): Promise<MovieCatalogItem[]> {
  try {
    const durFlag = plan.contentType === 'movie' ? 4 : 3;
    const minSec = relaxedSearch ? 300 : plan.contentType === 'movie' ? 1200 : 540;
    const res = await fetch(
      `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(query)}&duration=${durFlag}&page=${page}`,
      { headers: BILI_MOV_HEADERS, signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.data?.result) ? data.data.result : [];
    const candidates = list
      .filter((v) => {
        if (!v?.bvid) return false;
        const rawTitle = String(v.title || '').replace(/<[^>]+>/g, '');
        const rawDesc = String(v.description || '').replace(/<[^>]+>/g, '');
        const dur = parseBiliDurStr(v.duration);
        return dur >= minSec && !NON_MOVIE_NOISE_RE.test(`${rawTitle} ${rawDesc}`);
      })
      .slice(0, 5);

    const resolved = await Promise.all(
      candidates.map(async (v) => {
        const rawTitle = String(v.title || '').replace(/<[^>]+>/g, '').trim();
        const cleanDesc = decodeHtmlEntities(String(v.description || '').replace(/<[^>]+>/g, '')).trim().slice(0, 200);
        if (relaxedSearch && !isCinemaSearchRelevant(rawTitle, cleanDesc, query)) return null;
        const bvid = String(v.bvid);
        const videoUrl = await resolveBilibiliMovMp4(bvid);
        if (!videoUrl) return null;
        const cleanTitle = cleanMovieDisplayTitle(rawTitle);
        const durSec = parseBiliDurStr(v.duration);
        const pic = String(v.pic || '').trim().replace(/^\/\//, 'https://').replace(/^http:\/\//, 'https://');
        const thumbUrl = pic ? `/api/helper-bd/image?url=${encodeURIComponent(pic)}` : '';
        const genreMeta = classifyMovieGenre(cleanTitle, cleanDesc, plan.defaultGenre);
        return {
          id: `bili_mov_${bvid}`,
          source: 'bilibili' as const,
          region: plan.region,
          regionLabel: plan.regionLabel,
          genre: genreMeta.genre,
          genreLabel: genreMeta.genreLabel,
          contentType: resolveDetectedContentType(rawTitle, plan.contentType),
          typeLabel: plan.typeLabel,
          title: cleanTitle,
          description: cleanDesc,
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

const ODYSEE_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
};

async function callLbrYProxy(method: string, params: Record<string, any>, timeoutMs = 4500): Promise<any | null> {
  try {
    const res = await fetch(`https://api.na-backend.odysee.com/api/v1/proxy?m=${encodeURIComponent(method)}`, {
      method: 'POST',
      headers: ODYSEE_HEADERS,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    return json?.result ?? null;
  } catch {
    return null;
  }
}

async function resolveOdyseeStreamingUrl(uri: string): Promise<string | null> {
  const res = await callLbrYProxy('get', { uri }, 4200);
  const s = String(res?.streaming_url || '').trim();
  if (!s.startsWith('https://')) return null;
  try {
    const probe = await fetch(s, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
      signal: AbortSignal.timeout(2400),
    });
    if (probe.status !== 200 && probe.status !== 206) {
      return null;
    }
  } catch {
    return null;
  }
  return s;
}

async function searchOdyseeCinema(
  query: string,
  page: number,
  plan: Pick<MovieQueryPlan, 'region' | 'regionLabel' | 'contentType' | 'typeLabel' | 'defaultGenre'>,
  relaxedSearch = false
): Promise<MovieCatalogItem[]> {
  try {
    const fromIdx = Math.max(0, (page - 1) * 12);
    const lhRes = await fetch(
      `https://lighthouse.odysee.tv/search?s=${encodeURIComponent(query)}&size=14&from=${fromIdx}&nsfw=false&mediaType=video`,
      { headers: { Accept: 'application/json', 'User-Agent': ODYSEE_HEADERS['User-Agent'] }, signal: AbortSignal.timeout(4000) }
    );
    if (!lhRes.ok) return [];
    const hits: any[] = await lhRes.json().catch(() => []);
    if (!Array.isArray(hits) || hits.length === 0) return [];

    const uris: string[] = [];
    for (const h of hits) {
      if (h?.claimId && h?.name) {
        uris.push(`lbry://${h.name}#${h.claimId}`);
      }
      if (uris.length >= 12) break;
    }
    if (uris.length === 0) return [];

    const resolvedMap = await callLbrYProxy('resolve', { urls: uris }, 4500);
    if (!resolvedMap || typeof resolvedMap !== 'object') return [];

    const minSec = relaxedSearch ? 420 : plan.contentType === 'anime' ? 600 : plan.contentType === 'movie' ? 1800 : 720;
    const out: MovieCatalogItem[] = [];
    for (const val of Object.values(resolvedMap) as any[]) {
      const claimId = String(val?.claim_id || '').trim();
      const claimName = String(val?.name || '').trim();
      if (!claimId || !claimName || val?.error) continue;
      const tags: string[] = Array.isArray(val?.value?.tags) ? val.value.tags : [];
      if (tags.some((tg) => /^(mature|nsfw|porn|18\+|xxx|erotic)$/i.test(String(tg)))) continue;

      const rawTitle = String(val?.value?.title || claimName.replace(/[-_]+/g, ' ')).trim();
      const rawDesc = decodeHtmlEntities(String(val?.value?.description || '').replace(/<[^>]+>/g, '')).trim().slice(0, 220);
      const durSec = Number(val?.value?.video?.duration || 0);
      if (durSec < minSec) continue;
      if (!isValidCinemaItem(rawTitle, durSec, plan.contentType, relaxedSearch, rawDesc)) continue;
      if (isCyrillicNoiseForQuery(rawTitle, query)) continue;
      if (relaxedSearch && !isCinemaSearchRelevant(rawTitle, rawDesc, query)) continue;

      const cleanTitle = cleanMovieDisplayTitle(rawTitle);
      const genreMeta = classifyMovieGenre(cleanTitle, rawDesc, plan.defaultGenre);
      const thumb = String(val?.value?.thumbnail?.url || '').trim();
      const lbryUri = `lbry://${claimName}#${claimId}`;
      out.push({
        id: `ody_mov_${claimId}`,
        source: 'odysee',
        region: plan.region,
        regionLabel: plan.regionLabel,
        genre: genreMeta.genre,
        genreLabel: genreMeta.genreLabel,
        contentType: resolveDetectedContentType(rawTitle, plan.contentType),
        typeLabel: plan.typeLabel,
        title: cleanTitle,
        description: rawDesc,
        embedUrl: `https://odysee.com/$/embed/${encodeURIComponent(claimName)}/${encodeURIComponent(claimId)}?autoplay=1&r=${encodeURIComponent(lbryUri)}`,
        thumbnailUrl: thumb.startsWith('https://') ? thumb : '',
        duration: formatDurationSeconds(durSec),
        durationSeconds: durSec,
        channelTitle: String(val?.signing_channel?.value?.title || val?.signing_channel?.name || plan.regionLabel),
        views: Number(val?.meta?.effective_amount || 0),
        externalUrl: lbryUri,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchArchivePublicDomainMovies(
  rows = 6,
  page = 1,
  qFilter = '',
  cartoonMode = false,
  regionHint?: CanonicalMovieRegion
): Promise<MovieCatalogItem[]> {
  const archiveQuery = qFilter
    ? `(${qFilter}) AND mediatype:movies AND format:"h.264"`
    : cartoonMode
      ? 'collection:animationandcartoons AND mediatype:movies AND format:"h.264"'
      : regionHint === 'india' || regionHint === 'bangla_bd'
        ? '(hindi OR bengali OR indian cinema) AND mediatype:movies AND format:"h.264" AND -song AND -capcut AND -trailer'
        : 'collection:feature_films AND mediatype:movies AND format:"h.264" AND year:[1955 TO 2026]';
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

      const reportedSec = Math.round(Number(mp4.length) || 0);
      const fileSize = Number(mp4.size || 0);
      const minRequiredSec = cartoonMode ? 420 : 1800;
      const minRequiredBytes = cartoonMode ? 5_000_000 : 20_000_000;
      if (reportedSec > 0 && reportedSec < minRequiredSec) return;
      if (fileSize > 0 && fileSize < minRequiredBytes) return;

      const sec = reportedSec >= minRequiredSec ? reportedSec : cartoonMode ? 600 : 4800;
      const titleStr = Array.isArray(d.title) ? String(d.title[0]) : String(d.title || id);
      const cleanArchTitle = cleanMovieDisplayTitle(titleStr);
      if (
        NON_MOVIE_NOISE_RE.test(`${cleanArchTitle} ${id}`) ||
        /\b(madness|vocabulary|tutorial|lecture|webinar|sermon|audiobook|stag|bananas)\b/i.test(`${cleanArchTitle} ${id}`)
      ) {
        return;
      }
      if (!qFilter && !cartoonMode && d.year && Number(d.year) > 0 && Number(d.year) < 1945) return;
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
      const genreMeta = classifyMovieGenre(titleStr, descStr, cartoonMode ? 'cartoon' : 'adventure');
      const targetRegion: CanonicalMovieRegion =
        regionHint === 'india' || regionHint === 'bangla_bd' ? regionHint : 'hollywood';

      results.push({
        id: `arch_mov_${id}`,
        source: 'archive',
        region: targetRegion,
        regionLabel: cartoonMode ? 'Animation' : targetRegion === 'india' ? 'India' : 'Hollywood',
        genre: cartoonMode ? 'cartoon' : genreMeta.genre,
        genreLabel: cartoonMode ? 'Animation' : genreMeta.genreLabel,
        contentType: cartoonMode ? 'anime' : 'movie',
        typeLabel: cartoonMode ? 'Animated Movie' : 'Classic Movie',
        title: cleanArchTitle,
        description: descStr || '',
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

interface ViralCinemaSeed {
  title: string;
  imdbId: string;
  tmdbId?: number;
  mediaType: 'tv' | 'movie';
  region: CanonicalMovieRegion;
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  genre: Exclude<MovieGenre, 'all'>;
  year?: string;
  youtubeId?: string;
}

interface CuratedNonYtEpisodeSpec {
  id: string;
  source: 'odysee' | 'rutube' | 'dailymotion' | 'bilibili' | 'peertube';
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  durationSeconds: number;
  lbryUri?: string;
  embedUrl?: string;
}

interface CuratedNonYtHit {
  id: string;
  source: 'odysee' | 'rutube' | 'dailymotion' | 'bilibili' | 'peertube';
  title: string;
  aliases?: string[];
  imdbId?: string;
  tmdbId?: number;
  region: CanonicalMovieRegion;
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  genre: Exclude<MovieGenre, 'all'>;
  typeLabel: string;
  year?: string;
  durationSeconds: number;
  lbryUri?: string;
  embedUrl?: string;
  episodes?: CuratedNonYtEpisodeSpec[];
}

// 100% NON-YOUTUBE verified playable MovieBox & Netflix Showcase Catalog (Bilibili / RuTube / Dailymotion / Odysee / PeerTube)
const NON_YT_CURATED_SHOWCASE: CuratedNonYtHit[] = [
  {
    id: 'bili_mov_BV12GhV68Euu',
    source: 'bilibili',
    title: 'All of Us Are Dead',
    aliases: ['all of us are dead', 'zombie school'],
    imdbId: 'tt14169960',
    tmdbId: 99966,
    region: 'korea',
    contentType: 'series',
    genre: 'thriller',
    typeLabel: 'K-Drama Series',
    year: '2022',
    durationSeconds: 7388,
    episodes: [
      {
        id: 'rt_mov_e633f91dce7d0bbaa52a2dae4572cb5a',
        source: 'rutube',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'All of Us Are Dead Season 1 Episode 1',
        durationSeconds: 1837,
        embedUrl: 'https://rutube.ru/play/embed/e633f91dce7d0bbaa52a2dae4572cb5a?p=1',
      },
      {
        id: 'bili_mov_BV12GhV68Euu',
        source: 'bilibili',
        seasonNumber: 1,
        episodeNumber: 2,
        title: 'All of Us Are Dead Full Season Cut',
        durationSeconds: 7388,
      },
    ],
  },
  {
    id: 'ody_mov_267c24fb4f844a152455500d401c6da7483f1eb7',
    source: 'odysee',
    title: 'Squid Game',
    aliases: ['squid game', 'squidgame'],
    imdbId: 'tt10919420',
    tmdbId: 93405,
    region: 'korea',
    contentType: 'series',
    genre: 'thriller',
    typeLabel: 'K-Drama Series',
    year: '2021',
    durationSeconds: 3643,
    lbryUri: 'lbry://Squid.Game#267c24fb4f844a152455500d401c6da7483f1eb7',
    embedUrl: 'https://odysee.com/$/embed/Squid.Game/267c24fb4f844a152455500d401c6da7483f1eb7?autoplay=1',
    episodes: [
      { id: 'ody_mov_267c24fb4f844a152455500d401c6da7483f1eb7', source: 'odysee', seasonNumber: 1, episodeNumber: 1, title: 'Squid Game Season 1 Episode 1', durationSeconds: 3643, lbryUri: 'lbry://Squid.Game#267c24fb4f844a152455500d401c6da7483f1eb7', embedUrl: 'https://odysee.com/$/embed/Squid.Game/267c24fb4f844a152455500d401c6da7483f1eb7?autoplay=1' },
      { id: 'ody_mov_c6cd955925ae6739b11d46acdc8d7ea37efa2f8c', source: 'odysee', seasonNumber: 1, episodeNumber: 5, title: 'Squid Game Season 1 Episode 5 (Hindi & English)', durationSeconds: 3164, lbryUri: 'lbry://Squid.Game.S01E05.1080p.WEB-DL.Hindi.5.1-English.5.1.ESub.x264-VegaMovies.CM#c6cd955925ae6739b11d46acdc8d7ea37efa2f8c', embedUrl: 'https://odysee.com/$/embed/Squid.Game.S01E05.1080p.WEB-DL.Hindi.5.1-English.5.1.ESub.x264-VegaMovies.CM/c6cd955925ae6739b11d46acdc8d7ea37efa2f8c?autoplay=1' },
      { id: 'rt_mov_2f7f54f2a64197403577d48e48d2c472', source: 'rutube', seasonNumber: 3, episodeNumber: 1, title: 'Squid Game New Season Episode 1', durationSeconds: 3205, embedUrl: 'https://rutube.ru/play/embed/2f7f54f2a64197403577d48e48d2c472?p=1' },
      { id: 'rt_mov_ddada9ef0be8c459891a05d1a0c1de89', source: 'rutube', seasonNumber: 3, episodeNumber: 2, title: 'Squid Game Special Episode', durationSeconds: 2640, embedUrl: 'https://rutube.ru/play/embed/ddada9ef0be8c459891a05d1a0c1de89?p=1' },
    ],
  },
  {
    id: 'bili_mov_BV1hf42127Gi',
    source: 'bilibili',
    title: 'Sweet Home',
    aliases: ['sweet home', 'sweethome'],
    imdbId: 'tt11612120',
    tmdbId: 96648,
    region: 'korea',
    contentType: 'series',
    genre: 'thriller',
    typeLabel: 'K-Drama Series',
    year: '2020',
    durationSeconds: 2863,
  },
  {
    id: 'bili_mov_BV18p4M6CE5f',
    source: 'bilibili',
    title: 'Alice in Borderland',
    aliases: ['alice in borderland', 'alice in bodoland', 'alice borderland'],
    imdbId: 'tt10795658',
    tmdbId: 110316,
    region: 'japan',
    contentType: 'series',
    genre: 'thriller',
    typeLabel: 'Thriller Series',
    year: '2020',
    durationSeconds: 3097,
    episodes: [
      { id: 'bili_mov_BV18p4M6CE5f', source: 'bilibili', seasonNumber: 1, episodeNumber: 1, title: 'Alice in Borderland Season 1 Episode 1', durationSeconds: 3097 },
      { id: 'bili_mov_BV1tP4y1B7xV', source: 'bilibili', seasonNumber: 2, episodeNumber: 1, title: 'Alice in Borderland Season 2 Episode 1', durationSeconds: 2657 },
      { id: 'rt_mov_3738260e34c0011ec69a83a7dd1d6599', source: 'rutube', seasonNumber: 1, episodeNumber: 2, title: 'Alice in Borderland Season 1 Full Cut', durationSeconds: 3587, embedUrl: 'https://rutube.ru/play/embed/3738260e34c0011ec69a83a7dd1d6599?p=1' },
      { id: 'rt_mov_c69c64d2a6ed970f76d35f790553a1ac', source: 'rutube', seasonNumber: 2, episodeNumber: 2, title: 'Alice in Borderland Season 2 Full Cut', durationSeconds: 4549, embedUrl: 'https://rutube.ru/play/embed/c69c64d2a6ed970f76d35f790553a1ac?p=1' },
    ],
  },
  {
    id: 'rt_mov_b212d2a356ec50b28712393530563933',
    source: 'rutube',
    title: 'Vincenzo',
    aliases: ['vincenzo', 'vincento'],
    imdbId: 'tt13433812',
    tmdbId: 117376,
    region: 'korea',
    contentType: 'series',
    genre: 'action',
    typeLabel: 'K-Drama Series',
    year: '2021',
    durationSeconds: 2439,
    embedUrl: 'https://rutube.ru/play/embed/b212d2a356ec50b28712393530563933?p=1',
    episodes: [
      { id: 'rt_mov_38b7f82cbea9ae343f33ab2c4233af5d', source: 'rutube', seasonNumber: 1, episodeNumber: 1, title: 'Vincenzo Episode 1', durationSeconds: 514, embedUrl: 'https://rutube.ru/play/embed/38b7f82cbea9ae343f33ab2c4233af5d?p=1' },
      { id: 'rt_mov_b212d2a356ec50b28712393530563933', source: 'rutube', seasonNumber: 1, episodeNumber: 21, title: 'Vincenzo Episode 21 (Hindi Dubbed)', durationSeconds: 2439, embedUrl: 'https://rutube.ru/play/embed/b212d2a356ec50b28712393530563933?p=1' },
    ],
  },
  {
    id: 'bili_mov_BV1RxeTz7EvT',
    source: 'bilibili',
    title: 'Solo Leveling',
    aliases: ['solo leveling', 'solo levling'],
    imdbId: 'tt21209876',
    tmdbId: 127532,
    region: 'japan',
    contentType: 'anime',
    genre: 'cartoon',
    typeLabel: 'Anime Series',
    year: '2024',
    durationSeconds: 17052,
    episodes: [
      { id: 'bili_mov_BV1XTxE66E6c', source: 'bilibili', seasonNumber: 1, episodeNumber: 1, title: 'Solo Leveling Season 1 Episode 1', durationSeconds: 632 },
      { id: 'bili_mov_BV1RxeTz7EvT', source: 'bilibili', seasonNumber: 1, episodeNumber: 2, title: 'Solo Leveling Season 1 Full Collection', durationSeconds: 17052 },
      { id: 'rt_mov_38bf4671779d7233fb9e67165571fee0', source: 'rutube', seasonNumber: 2, episodeNumber: 1, title: 'Solo Leveling Arise Episode 1', durationSeconds: 1240, embedUrl: 'https://rutube.ru/play/embed/38bf4671779d7233fb9e67165571fee0?p=1' },
      { id: 'rt_mov_819e6bcf83cececdd8e1fe565c558ef8', source: 'rutube', seasonNumber: 2, episodeNumber: 4, title: 'Solo Leveling Arise Episode 4', durationSeconds: 1172, embedUrl: 'https://rutube.ru/play/embed/819e6bcf83cececdd8e1fe565c558ef8?p=1' },
      { id: 'bili_mov_BV145CtzUErp', source: 'bilibili', seasonNumber: 2, episodeNumber: 5, title: 'Solo Leveling Season 2 Special Episode', durationSeconds: 1224 },
      { id: 'rt_mov_8573cf2c93399013442f5189979a4ffe', source: 'rutube', seasonNumber: 2, episodeNumber: 6, title: 'Solo Leveling Finale', durationSeconds: 1716, embedUrl: 'https://rutube.ru/play/embed/8573cf2c93399013442f5189979a4ffe?p=1' },
    ],
  },
  {
    id: 'ody_mov_2a1e27415835ae19e8d91fcaf647c26739276d66',
    source: 'odysee',
    title: 'Demon Slayer',
    aliases: ['demon slayer', 'kimetsu no yaiba'],
    imdbId: 'tt9335498',
    tmdbId: 85937,
    region: 'japan',
    contentType: 'anime',
    genre: 'cartoon',
    typeLabel: 'Anime Series',
    year: '2019',
    durationSeconds: 1432,
    lbryUri: 'lbry://Demon-Slayer-episode-1-in-hindi-dubbed-_source-(1)#2a1e27415835ae19e8d91fcaf647c26739276d66',
    embedUrl: 'https://odysee.com/$/embed/Demon-Slayer-episode-1-in-hindi-dubbed-_source-(1)/2a1e27415835ae19e8d91fcaf647c26739276d66?autoplay=1',
    episodes: [
      { id: 'ody_mov_2a1e27415835ae19e8d91fcaf647c26739276d66', source: 'odysee', seasonNumber: 1, episodeNumber: 1, title: 'Demon Slayer Season 1 Episode 1 (Hindi Dubbed)', durationSeconds: 1432, lbryUri: 'lbry://Demon-Slayer-episode-1-in-hindi-dubbed-_source-(1)#2a1e27415835ae19e8d91fcaf647c26739276d66', embedUrl: 'https://odysee.com/$/embed/Demon-Slayer-episode-1-in-hindi-dubbed-_source-(1)/2a1e27415835ae19e8d91fcaf647c26739276d66?autoplay=1' },
      { id: 'rt_mov_4cd03a7a4b059b4cc8c67901cb51337e', source: 'rutube', seasonNumber: 4, episodeNumber: 4, title: 'Demon Slayer Season 4 Episode 4', durationSeconds: 917, embedUrl: 'https://rutube.ru/play/embed/4cd03a7a4b059b4cc8c67901cb51337e?p=1' },
      { id: 'bili_mov_BV1fv4y1E7V9', source: 'bilibili', seasonNumber: 3, episodeNumber: 1, title: 'Demon Slayer Swordsmith Village Full', durationSeconds: 2349 },
    ],
  },
  {
    id: 'rt_mov_98b9b2c16c4539296ad8d5cbd15f45ec',
    source: 'rutube',
    title: 'Jujutsu Kaisen',
    aliases: ['jujutsu kaisen', 'jjk'],
    imdbId: 'tt12343534',
    tmdbId: 95479,
    region: 'japan',
    contentType: 'anime',
    genre: 'cartoon',
    typeLabel: 'Anime Series',
    year: '2020',
    durationSeconds: 1436,
    embedUrl: 'https://rutube.ru/play/embed/98b9b2c16c4539296ad8d5cbd15f45ec?p=1',
    episodes: [
      { id: 'rt_mov_98b9b2c16c4539296ad8d5cbd15f45ec', source: 'rutube', seasonNumber: 1, episodeNumber: 1, title: 'Jujutsu Kaisen Season 1 Episode 1', durationSeconds: 1436, embedUrl: 'https://rutube.ru/play/embed/98b9b2c16c4539296ad8d5cbd15f45ec?p=1' },
      { id: 'bili_mov_BV1UiuDzAECu', source: 'bilibili', seasonNumber: 1, episodeNumber: 2, title: 'Jujutsu Kaisen Season 1 Full Series', durationSeconds: 34490 },
      { id: 'bili_mov_BV1AsgczHEXY', source: 'bilibili', seasonNumber: 2, episodeNumber: 1, title: 'Jujutsu Kaisen Season 2 Full Series', durationSeconds: 32984 },
      { id: 'bili_mov_BV1ApoxBXEWx', source: 'bilibili', seasonNumber: 3, episodeNumber: 1, title: 'Jujutsu Kaisen: The Culling Game', durationSeconds: 17712 },
    ],
  },
  {
    id: 'bili_mov_BV1K2DLYsEjV',
    source: 'bilibili',
    title: 'Stranger Things',
    aliases: ['stranger things'],
    imdbId: 'tt4574334',
    tmdbId: 66732,
    region: 'hollywood',
    contentType: 'series',
    genre: 'scifi',
    typeLabel: 'Hollywood Series',
    year: '2016',
    durationSeconds: 3090,
  },
  {
    id: 'ody_mov_c6c2b17cb9d3aefc69695d248df8b6f7254cac7c',
    source: 'odysee',
    title: 'Operation Fortune: Ruse de Guerre',
    aliases: ['operation fortune', 'jason statham'],
    imdbId: 'tt7985704',
    tmdbId: 739405,
    region: 'hollywood',
    contentType: 'movie',
    genre: 'action',
    typeLabel: 'Hollywood Hindi Dubbed',
    year: '2023',
    durationSeconds: 6820,
    lbryUri: 'lbry://Operation-Fortune--Ruse-de-Guerre-(2023)-Hindi-Dubbed-Full-Movie-Watch-Online-HD-Print-Free-Download#c6c2b17cb9d3aefc69695d248df8b6f7254cac7c',
    embedUrl: 'https://odysee.com/$/embed/Operation-Fortune--Ruse-de-Guerre-(2023)-Hindi-Dubbed-Full-Movie-Watch-Online-HD-Print-Free-Download/c6c2b17cb9d3aefc69695d248df8b6f7254cac7c?autoplay=1',
  },
  {
    id: 'rt_mov_e1b92d599ff7572ec7b46dc6aa4411bb',
    source: 'rutube',
    title: 'Purple Hearts',
    aliases: ['purple hearts'],
    imdbId: 'tt4614584',
    tmdbId: 762975,
    region: 'hollywood',
    contentType: 'movie',
    genre: 'romance',
    typeLabel: 'Hollywood Romance',
    year: '2022',
    durationSeconds: 6203,
    embedUrl: 'https://rutube.ru/play/embed/e1b92d599ff7572ec7b46dc6aa4411bb?p=1',
  },
  {
    id: 'rt_mov_afdb5b56bbb6370ca0fdcbac536c9f29',
    source: 'rutube',
    title: 'Bang Bang!',
    aliases: ['bang bang', 'hrithik roshan'],
    imdbId: 'tt2905838',
    tmdbId: 277685,
    region: 'india',
    contentType: 'movie',
    genre: 'action',
    typeLabel: 'Hindi Blockbuster',
    year: '2014',
    durationSeconds: 8741,
    embedUrl: 'https://rutube.ru/play/embed/afdb5b56bbb6370ca0fdcbac536c9f29?p=1',
  },
  {
    id: 'rt_mov_dac6ef74a1bc4316ab5af492b541cf96',
    source: 'rutube',
    title: 'M3 (South Action Hindi Dubbed)',
    aliases: ['m3', 'mahesh babu', 'south hindi dubbed'],
    region: 'india',
    contentType: 'movie',
    genre: 'action',
    typeLabel: 'South Hindi Dubbed',
    year: '2016',
    durationSeconds: 9218,
    embedUrl: 'https://rutube.ru/play/embed/dac6ef74a1bc4316ab5af492b541cf96?p=1',
  },
  {
    id: 'dm_mov_x9tegn4',
    source: 'dailymotion',
    title: 'Bodyguard',
    aliases: ['bodyguard hindi', 'bodyguard'],
    region: 'india',
    contentType: 'movie',
    genre: 'action',
    typeLabel: 'Hindi Dubbed Movie',
    year: '2020',
    durationSeconds: 4869,
    embedUrl: 'https://www.dailymotion.com/embed/video/x9tegn4?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false',
  },
  {
    id: 'dm_mov_x81mcxl',
    source: 'dailymotion',
    title: 'Hothat Brishti',
    aliases: ['hothat brishti', 'হঠাৎ বৃষ্টি'],
    imdbId: 'tt0299993',
    region: 'bangla_bd',
    contentType: 'movie',
    genre: 'romance',
    typeLabel: 'Bangla Classic Movie',
    year: '1998',
    durationSeconds: 3592,
    embedUrl: 'https://www.dailymotion.com/embed/video/x81mcxl?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false',
  },
  {
    id: 'rt_mov_d233acc00a1934335d7e36fac1eca960',
    source: 'rutube',
    title: 'Encounter',
    aliases: ['encounter', 'bangla movie'],
    region: 'bangla_bd',
    contentType: 'movie',
    genre: 'action',
    typeLabel: 'Bangla Full Movie',
    year: '2015',
    durationSeconds: 8531,
    embedUrl: 'https://rutube.ru/play/embed/d233acc00a1934335d7e36fac1eca960?p=1',
  },
  {
    id: 'bili_mov_BV1uSyozgEGq',
    source: 'bilibili',
    title: 'Rangbaaz',
    aliases: ['rangbaaz', 'dev', 'koel mallick'],
    imdbId: 'tt3259370',
    region: 'india',
    contentType: 'movie',
    genre: 'action',
    typeLabel: 'Bengali Movie',
    year: '2013',
    durationSeconds: 8049,
  },
  {
    id: 'dm_mov_x7zyyun',
    source: 'dailymotion',
    title: 'Sweet 16 (Bangla Natok)',
    aliases: ['sweet 16', 'bangla natok'],
    region: 'bangla_bd',
    contentType: 'drama',
    genre: 'romance',
    typeLabel: 'Bangla Natok',
    year: '2021',
    durationSeconds: 2876,
    embedUrl: 'https://www.dailymotion.com/embed/video/x7zyyun?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false',
  },
  {
    id: 'dm_mov_x807zn4',
    source: 'dailymotion',
    title: 'ICU (Bangla Natok)',
    aliases: ['icu', 'bangla natok'],
    region: 'bangla_bd',
    contentType: 'drama',
    genre: 'romance',
    typeLabel: 'Bangla Natok',
    year: '2021',
    durationSeconds: 2631,
    embedUrl: 'https://www.dailymotion.com/embed/video/x807zn4?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false',
  },
  {
    id: 'dm_mov_x97k8zw',
    source: 'dailymotion',
    title: 'Bachelor Point',
    aliases: ['bachelor point', 'bangla web series', 'bangla natok'],
    region: 'bangla_bd',
    contentType: 'series',
    genre: 'comedy',
    typeLabel: 'Bangla Web Series',
    year: '2024',
    durationSeconds: 1288,
    embedUrl: 'https://www.dailymotion.com/embed/video/x97k8zw?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false',
    episodes: [
      { id: 'dm_mov_x97k8zw', source: 'dailymotion', seasonNumber: 1, episodeNumber: 1, title: 'Bachelor Point Season 1 Episode 1', durationSeconds: 1288, embedUrl: 'https://www.dailymotion.com/embed/video/x97k8zw?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false' },
      { id: 'dm_mov_x9l23bk', source: 'dailymotion', seasonNumber: 5, episodeNumber: 1, title: 'Bachelor Point Season 5 Episode 1', durationSeconds: 1268, embedUrl: 'https://www.dailymotion.com/embed/video/x9l23bk?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false' },
      { id: 'dm_mov_x9l266u', source: 'dailymotion', seasonNumber: 5, episodeNumber: 8, title: 'Bachelor Point Season 5 Episode 8', durationSeconds: 1335, embedUrl: 'https://www.dailymotion.com/embed/video/x9l266u?autoplay=1&mute=0&ui-logo=0&ui-start-screen-info=0&queue-enable=false&sharing-enable=false&endscreen-enable=false' },
      { id: 'pt_mov_bPz7KvckiFxudLHMMFd3XF', source: 'peertube', seasonNumber: 5, episodeNumber: 113, title: 'Bachelor Point Season 5 Episode 113', durationSeconds: 1378, embedUrl: 'https://clip.place/videos/embed/bPz7KvckiFxudLHMMFd3XF' },
    ],
  },
];

function curatedNonYtToCatalogItem(hit: CuratedNonYtHit): MovieCatalogItem {
  const thumb =
    hit.source === 'dailymotion'
      ? `https://www.dailymotion.com/thumbnail/video/${hit.id.replace(/^dm_mov_/, '')}`
      : '';
  return {
    id: hit.id,
    source: hit.source,
    region: hit.region,
    regionLabel: REGION_LABELS[hit.region],
    genre: hit.genre,
    genreLabel: GENRE_LABELS[hit.genre],
    contentType: hit.contentType,
    typeLabel: hit.typeLabel,
    title: hit.title,
    description: `${hit.title}${hit.year ? ` (${hit.year})` : ''}`,
    embedUrl: hit.embedUrl,
    imdbId: hit.imdbId,
    tmdbId: hit.tmdbId,
    seasonNumber: hit.episodes ? 1 : undefined,
    episodeNumber: hit.episodes ? hit.episodes[0]?.episodeNumber || 1 : undefined,
    thumbnailUrl: thumb,
    duration: formatDurationSeconds(hit.durationSeconds),
    durationSeconds: hit.durationSeconds,
    channelTitle: REGION_LABELS[hit.region],
    year: hit.year,
    views: 9200000,
    externalUrl: hit.lbryUri || hit.embedUrl || '',
  };
}

function curatedEpToCatalogItem(parent: CuratedNonYtHit, ep: CuratedNonYtEpisodeSpec): MovieCatalogItem {
  return {
    id: ep.id,
    source: ep.source,
    region: parent.region,
    regionLabel: REGION_LABELS[parent.region],
    genre: parent.genre,
    genreLabel: GENRE_LABELS[parent.genre],
    contentType: parent.contentType,
    typeLabel: `Episode ${ep.episodeNumber}`,
    title: ep.title,
    description: `${parent.title} — Season ${ep.seasonNumber} Episode ${ep.episodeNumber}`,
    embedUrl: ep.embedUrl,
    imdbId: parent.imdbId,
    tmdbId: parent.tmdbId,
    seasonNumber: ep.seasonNumber,
    episodeNumber: ep.episodeNumber,
    thumbnailUrl: '',
    duration: formatDurationSeconds(ep.durationSeconds),
    durationSeconds: ep.durationSeconds,
    channelTitle: REGION_LABELS[parent.region],
    year: parent.year,
    views: 8500000,
    externalUrl: ep.lbryUri || ep.embedUrl || '',
  };
}

function matchCuratedNonYtHits(q: string): CuratedNonYtHit[] {
  const cleanQ = normalizeCinemaSearchQuery(q).toLowerCase();
  const tokens = extractSearchRelevanceTokens(cleanQ);
  return NON_YT_CURATED_SHOWCASE.filter((hit) => {
    const hay = [hit.title, ...(hit.aliases || [])].join(' ').toLowerCase();
    if (hay.includes(cleanQ) || cleanQ.includes(hit.title.toLowerCase())) return true;
    if (tokens.length >= 2) {
      const m = tokens.filter((t) => hay.includes(t) || (t.length >= 4 && hay.includes(t.slice(0, 4)))).length;
      return m >= Math.ceil(tokens.length * 0.6);
    }
    return tokens.some((t) => hay.includes(t));
  });
}

function findCuratedNonYtParent(id: string, title: string): CuratedNonYtHit | undefined {
  const cleanT = extractCoreMovieSearchTitle(title).toLowerCase();
  return NON_YT_CURATED_SHOWCASE.find((hit) => {
    if (hit.id === id || hit.episodes?.some((e) => e.id === id)) return true;
    const hitLow = hit.title.toLowerCase();
    return Boolean(cleanT && (cleanT.includes(hitLow) || hitLow.includes(cleanT)));
  });
}

function scoreCinemaSearchResult(item: MovieCatalogItem, q: string): number {
  const cleanQ = normalizeCinemaSearchQuery(q).toLowerCase();
  const titleLow = item.title.toLowerCase();
  const tokens = extractSearchRelevanceTokens(cleanQ);
  let score = 0;

  const isRegionalOrCatQuery =
    /\b(bangla|bengali|dhaka|kolkata|natok|hindi|bollywood|korean|k[\s-]*drama|chinese|c[\s-]*drama|donghua|anime|cartoon|pakistani|turkish)\b/i.test(
      cleanQ
    );

  if (titleLow === cleanQ || titleLow.startsWith(`${cleanQ} (`)) score += isRegionalOrCatQuery ? 40 : 155;
  else if (titleLow.startsWith(cleanQ)) score += isRegionalOrCatQuery ? 30 : 130;
  else if (titleLow.includes(cleanQ)) score += isRegionalOrCatQuery ? 25 : 100;

  if (tokens.length > 0) {
    const matched = tokens.filter((t) => titleLow.includes(t)).length;
    score += Math.round((matched / tokens.length) * 65);
    if (matched === 0 && !isRegionalOrCatQuery) {
      score -= 80;
    }
  }

  // Regional & category search intent prioritization
  if (/\b(bangla|bengali|dhaka|kolkata|natok)\b/i.test(cleanQ) && item.region === 'bangla_bd') score += 130;
  if (/\b(hindi|bollywood)\b/i.test(cleanQ) && item.region === 'india') score += 130;
  if (/\b(korean|k[\s-]*drama)\b/i.test(cleanQ) && item.region === 'korea') score += 140;
  if (/\b(chinese|c[\s-]*drama|donghua)\b/i.test(cleanQ) && item.region === 'china') score += 140;
  if (/\b(anime|cartoon)\b/i.test(cleanQ) && (item.contentType === 'anime' || item.region === 'japan')) score += 140;
  if (/\b(pakistani)\b/i.test(cleanQ) && item.region === 'pakistan') score += 130;
  if (/\b(turkish)\b/i.test(cleanQ) && item.region === 'turkey') score += 130;

  // Strongly prefer real rated/released titles over unrated future/remake stubs
  const ratingNum = Number(item.rating || 0);
  if (Number.isFinite(ratingNum) && ratingNum > 0) {
    score += 45 + Math.min(35, Math.round(ratingNum * 3.5));
  }
  if (item.tmdbId) score += 22;
  if (item.imdbId) score += 20;

  const currentYr = new Date().getUTCFullYear();
  const yrNum = item.year ? parseInt(String(item.year).slice(0, 4), 10) : 0;
  if (yrNum >= 1950 && yrNum <= currentYr) {
    score += 18;
  } else if (yrNum > currentYr && !ratingNum) {
    score -= 95;
  } else if (!ratingNum && item.imdbId && !item.tmdbId) {
    score -= 30;
  }

  // Penalize roleplay, minecraft, parody, fan-films, documentaries/reunions unless queried
  if (
    /\b(minecraft|roleplay|parody|spoof|fan\s*film|reunion|making\s*of|behind\s*the\s*scenes|essay|explained|recap)\b/i.test(
      titleLow
    ) &&
    !/\b(minecraft|roleplay|parody|reunion|making|documentary)\b/i.test(cleanQ)
  ) {
    score -= 140;
  }

  if (item.durationSeconds >= 2400) score += 30;
  else if (item.durationSeconds >= 1100) score += 18;
  else if (item.durationSeconds < 600) score -= 45;

  if (/\b(?:ep\.?\s*1\b|episode\s*1\b|season\s*1\b)/i.test(item.title)) score += 15;
  if (CURATED_MOVIEBOX_SHOWCASE.some((h) => `cine_${h.imdbId}` === item.id)) score += 35;
  if (NON_YT_CURATED_SHOWCASE.some((h) => h.id === item.id)) score += 45;
  return score;
}

interface MovieBoxSeedEntry {
  imdbId: string;
  tmdbId: number;
  title: string;
  mediaType: 'movie' | 'series';
  region: CanonicalMovieRegion;
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  genre: Exclude<MovieGenre, 'all'>;
  year: string;
  rating?: string;
  runtime?: string;
  description: string;
}

const CURATED_MOVIEBOX_SHOWCASE: MovieBoxSeedEntry[] = [
  // Bangladesh & Bangla Blockbusters
  { imdbId: 'tt30415138', tmdbId: 1216385, title: 'Toofan', mediaType: 'movie', region: 'bangla_bd', contentType: 'movie', genre: 'action', year: '2024', rating: '7.5', runtime: '140 min', description: 'A notorious gangster rises to rule the underworld in a stylized high-octane Bangla action blockbuster.' },
  { imdbId: 'tt27690077', tmdbId: 1126498, title: 'Priyotoma', mediaType: 'movie', region: 'bangla_bd', contentType: 'movie', genre: 'romance', year: '2023', rating: '7.8', runtime: '145 min', description: 'A passionate romance turns into a poignant journey of love, sacrifice, and destiny.' },
  { imdbId: 'tt13337940', tmdbId: 862091, title: 'Hawa', mediaType: 'movie', region: 'bangla_bd', contentType: 'movie', genre: 'thriller', year: '2022', rating: '8.1', runtime: '141 min', description: 'Deep in the Bay of Bengal, a fishing trawler hauls up a mysterious woman instead of fish, sparking paranoia.' },
  { imdbId: 'tt27403638', tmdbId: 1109255, title: 'Surongo', mediaType: 'movie', region: 'bangla_bd', contentType: 'movie', genre: 'thriller', year: '2023', rating: '7.9', runtime: '142 min', description: 'An electrician digs an audacious underground tunnel toward a bank vault to win back his love.' },
  { imdbId: 'tt12302680', tmdbId: 109131, title: 'Bachelor Point', mediaType: 'series', region: 'bangla_bd', contentType: 'series', genre: 'comedy', year: '2018', rating: '8.4', runtime: '25 min', description: 'The chaotic, hilarious everyday lives of bachelors sharing an apartment in Dhaka.' },
  { imdbId: 'tt21439422', tmdbId: 208297, title: 'Karagar', mediaType: 'series', region: 'bangla_bd', contentType: 'series', genre: 'thriller', year: '2022', rating: '8.5', runtime: '35 min', description: 'A mute prisoner mysteriously appears inside a cell closed for fifty years, claiming to be centuries old.' },
  { imdbId: 'tt13605212', tmdbId: 114749, title: 'Taqdeer', mediaType: 'series', region: 'bangla_bd', contentType: 'series', genre: 'thriller', year: '2020', rating: '8.4', runtime: '32 min', description: 'A freezer-van driver discovers a lifeless body inside his truck, plunging him into a deadly chase.' },

  // India (Hindi & South Indian Blockbusters)
  { imdbId: 'tt15354916', tmdbId: 872906, title: 'Jawan', mediaType: 'movie', region: 'india', contentType: 'movie', genre: 'action', year: '2023', rating: '7.0', runtime: '169 min', description: 'A prison warden leads a vigilante squad to rectify systemic corruption while confronting his own past.' },
  { imdbId: 'tt16539454', tmdbId: 857598, title: 'Pushpa: The Rule - Part 2', mediaType: 'movie', region: 'india', contentType: 'movie', genre: 'action', year: '2024', rating: '6.8', runtime: '200 min', description: 'Pushpa Raj expands his red sandalwood syndicate across borders as ruthless rivals close in.' },
  { imdbId: 'tt8178634', tmdbId: 579974, title: 'RRR', mediaType: 'movie', region: 'india', contentType: 'movie', genre: 'action', year: '2022', rating: '7.8', runtime: '187 min', description: 'A fearless revolutionary and a British-serving officer forge an explosive brotherhood.' },
  { imdbId: 'tt12735488', tmdbId: 801688, title: 'Kalki 2898-AD', mediaType: 'movie', region: 'india', contentType: 'movie', genre: 'scifi', year: '2024', rating: '7.1', runtime: '181 min', description: 'In a dystopian future, a bounty hunter crosses paths with a prophecy that could reshape the world.' },
  { imdbId: 'tt1187043', tmdbId: 20453, title: '3 Idiots', mediaType: 'movie', region: 'india', contentType: 'movie', genre: 'comedy', year: '2009', rating: '8.4', runtime: '170 min', description: 'Two friends search for their long-lost college companion who inspired them to chase excellence, not success.' },
  { imdbId: 'tt5074352', tmdbId: 360814, title: 'Dangal', mediaType: 'movie', region: 'india', contentType: 'movie', genre: 'drama', year: '2016', rating: '8.3', runtime: '161 min', description: 'Former wrestler Mahavir Singh Phogat trains his daughters to become world-class champions.' },
  { imdbId: 'tt27510174', tmdbId: 1094274, title: 'Stree 2', mediaType: 'movie', region: 'india', contentType: 'movie', genre: 'comedy', year: '2024', rating: '7.0', runtime: '149 min', description: 'The town of Chanderi faces a terrifying new headless menace, forcing old allies to reunite.' },
  { imdbId: 'tt6473300', tmdbId: 84105, title: 'Mirzapur', mediaType: 'series', region: 'india', contentType: 'series', genre: 'thriller', year: '2018', rating: '8.4', runtime: '48 min', description: 'A shocking wedding incident entwines two families in a brutal turf war for control of Mirzapur.' },

  // Korea & China
  { imdbId: 'tt10919420', tmdbId: 93405, title: 'Squid Game', mediaType: 'series', region: 'korea', contentType: 'series', genre: 'thriller', year: '2021', rating: '8.0', runtime: '54 min', description: 'Hundreds of cash-strapped players accept a deadly invitation to compete in childhood games.' },
  { imdbId: 'tt14169960', tmdbId: 99966, title: 'All of Us Are Dead', mediaType: 'series', region: 'korea', contentType: 'series', genre: 'thriller', year: '2022', rating: '7.5', runtime: '60 min', description: 'A high school becomes ground zero for a zombie virus outbreak as trapped students fight to survive.' },
  { imdbId: 'tt11612120', tmdbId: 96648, title: 'Sweet Home', mediaType: 'series', region: 'korea', contentType: 'series', genre: 'thriller', year: '2020', rating: '7.3', runtime: '52 min', description: 'As humans turn into savage monsters, troubled teen Cha Hyun-su and his neighbors barricade themselves inside.' },
  { imdbId: 'tt13433812', tmdbId: 117376, title: 'Vincenzo', mediaType: 'series', region: 'korea', contentType: 'series', genre: 'action', year: '2021', rating: '8.4', runtime: '80 min', description: 'A Korean-Italian mafia consigliere returns to Seoul and delivers ruthless justice to a corrupt conglomerate.' },
  { imdbId: 'tt27668559', tmdbId: 215720, title: 'Queen of Tears', mediaType: 'series', region: 'korea', contentType: 'drama', genre: 'romance', year: '2024', rating: '8.2', runtime: '75 min', description: 'The queen of department stores and her small-town husband weather a miraculous crisis in marriage.' },
  { imdbId: 'tt5700672', tmdbId: 396535, title: 'Train to Busan', mediaType: 'movie', region: 'korea', contentType: 'movie', genre: 'thriller', year: '2016', rating: '7.6', runtime: '118 min', description: 'Passengers on a high-speed train to Busan battle for survival during a sudden zombie apocalypse.' },
  { imdbId: 'tt6751668', tmdbId: 496243, title: 'Parasite', mediaType: 'movie', region: 'korea', contentType: 'movie', genre: 'thriller', year: '2019', rating: '8.5', runtime: '132 min', description: 'Greed and class discrimination threaten a newly formed symbiotic relationship between two families.' },
  { imdbId: 'tt27920726', tmdbId: 204616, title: 'Hidden Love', mediaType: 'series', region: 'china', contentType: 'drama', genre: 'romance', year: '2023', rating: '8.0', runtime: '45 min', description: 'Sang Zhi reconnects with her older brother’s charismatic friend years after her childhood crush.' },
  { imdbId: 'tt10554898', tmdbId: 90762, title: 'The Untamed', mediaType: 'series', region: 'china', contentType: 'drama', genre: 'adventure', year: '2019', rating: '8.8', runtime: '45 min', description: 'Two soulful cultivators uncover a dark conspiracy behind tragic events across rival clans.' },

  // Japan Anime & Animation
  { imdbId: 'tt21209876', tmdbId: 127532, title: 'Solo Leveling', mediaType: 'series', region: 'japan', contentType: 'anime', genre: 'cartoon', year: '2024', rating: '8.3', runtime: '24 min', description: 'In a world of dungeon gates, the weakest hunter gains a mysterious system that lets him level up alone.' },
  { imdbId: 'tt9335498', tmdbId: 85937, title: 'Demon Slayer: Kimetsu no Yaiba', mediaType: 'series', region: 'japan', contentType: 'anime', genre: 'cartoon', year: '2019', rating: '8.6', runtime: '24 min', description: 'Tanjiro becomes a demon slayer to avenge his family and restore his sister Nezuko to humanity.' },
  { imdbId: 'tt12343534', tmdbId: 95479, title: 'Jujutsu Kaisen', mediaType: 'series', region: 'japan', contentType: 'anime', genre: 'cartoon', year: '2020', rating: '8.5', runtime: '24 min', description: 'Yuji Itadori swallows a cursed talisman and joins a secret academy of jujutsu sorcerers.' },
  { imdbId: 'tt2560140', tmdbId: 1429, title: 'Attack on Titan', mediaType: 'series', region: 'japan', contentType: 'anime', genre: 'cartoon', year: '2013', rating: '9.1', runtime: '24 min', description: 'Humanity fights for survival behind colossal walls against gigantic man-eating Titans.' },
  { imdbId: 'tt0988824', tmdbId: 31910, title: 'Naruto: Shippuden', mediaType: 'series', region: 'japan', contentType: 'anime', genre: 'cartoon', year: '2007', rating: '8.7', runtime: '24 min', description: 'Naruto Uzumaki returns stronger than ever to protect his village and fulfill his dream of becoming Hokage.' },
  { imdbId: 'tt0388629', tmdbId: 37854, title: 'One Piece', mediaType: 'series', region: 'japan', contentType: 'anime', genre: 'cartoon', year: '1999', rating: '9.0', runtime: '24 min', description: 'Monkey D. Luffy and his Straw Hat crew sail the Grand Line in pursuit of the ultimate treasure.' },
  { imdbId: 'tt5311514', tmdbId: 372058, title: 'Your Name.', mediaType: 'movie', region: 'japan', contentType: 'anime', genre: 'romance', year: '2016', rating: '8.4', runtime: '106 min', description: 'Two teenagers linked by a mysterious celestial phenomenon begin swapping bodies across distance and time.' },

  // Hollywood Blockbusters & Series
  { imdbId: 'tt1375666', tmdbId: 27205, title: 'Inception', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'scifi', year: '2010', rating: '8.8', runtime: '148 min', description: 'A master thief enters people’s dreams to steal secrets and faces one final impossible job: inception.' },
  { imdbId: 'tt0816692', tmdbId: 157336, title: 'Interstellar', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'scifi', year: '2014', rating: '8.7', runtime: '169 min', description: 'Explorers travel through a wormhole in space to secure humanity’s future beyond a dying Earth.' },
  { imdbId: 'tt0468569', tmdbId: 155, title: 'The Dark Knight', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'action', year: '2008', rating: '9.0', runtime: '152 min', description: 'Batman faces his greatest psychological and moral test when the Joker unleashes chaos on Gotham.' },
  { imdbId: 'tt4154796', tmdbId: 299534, title: 'Avengers: Endgame', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'adventure', year: '2019', rating: '8.4', runtime: '181 min', description: 'The surviving Avengers assemble one last time to reverse Thanos’s devastating snap.' },
  { imdbId: 'tt10872600', tmdbId: 634649, title: 'Spider-Man: No Way Home', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'adventure', year: '2021', rating: '8.2', runtime: '148 min', description: 'With Spider-Man’s identity exposed, a fractured multiverse brings formidable foes from every reality.' },
  { imdbId: 'tt15239678', tmdbId: 693134, title: 'Dune: Part Two', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'scifi', year: '2024', rating: '8.5', runtime: '166 min', description: 'Paul Atreides unites with the Fremen on Arrakis to avenge his family and alter the cosmos.' },
  { imdbId: 'tt6263850', tmdbId: 533535, title: 'Deadpool & Wolverine', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'action', year: '2024', rating: '7.6', runtime: '128 min', description: 'A listless Wade Wilson recruits a reluctant Wolverine to save his universe from erasure.' },
  { imdbId: 'tt15398776', tmdbId: 872585, title: 'Oppenheimer', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'drama', year: '2023', rating: '8.3', runtime: '180 min', description: 'The story of J. Robert Oppenheimer and his pivotal role in developing the atomic bomb.' },
  { imdbId: 'tt0120338', tmdbId: 597, title: 'Titanic', mediaType: 'movie', region: 'hollywood', contentType: 'movie', genre: 'romance', year: '1997', rating: '7.9', runtime: '194 min', description: 'Two passengers from different worlds fall deeply in love aboard the ill-fated RMS Titanic.' },
  { imdbId: 'tt4574334', tmdbId: 66732, title: 'Stranger Things', mediaType: 'series', region: 'hollywood', contentType: 'series', genre: 'scifi', year: '2016', rating: '8.7', runtime: '51 min', description: 'When a young boy vanishes in Hawkins, a small town uncovers secret experiments and supernatural forces.' },
  { imdbId: 'tt0903747', tmdbId: 1396, title: 'Breaking Bad', mediaType: 'series', region: 'hollywood', contentType: 'series', genre: 'thriller', year: '2008', rating: '9.5', runtime: '47 min', description: 'A struggling chemistry teacher turns to manufacturing crystal meth to secure his family’s future.' },
  { imdbId: 'tt6468322', tmdbId: 71446, title: 'Money Heist', mediaType: 'series', region: 'hollywood', contentType: 'series', genre: 'thriller', year: '2017', rating: '8.2', runtime: '50 min', description: 'A criminal mastermind named The Professor orchestrates the boldest heists in Spain’s history.' },
  { imdbId: 'tt13443470', tmdbId: 119051, title: 'Wednesday', mediaType: 'series', region: 'hollywood', contentType: 'series', genre: 'thriller', year: '2022', rating: '8.1', runtime: '48 min', description: 'Wednesday Addams navigates Nevermore Academy while investigating a supernatural murder spree.' },
];

const REGION_MOVIEBOX_CATALOG_CACHE = new Map<string, BooksCacheEntry<any>>();
const CINEMETA_META_CACHE = new Map<string, BooksCacheEntry<any>>();

function parseRuntimeMinutes(runtimeStr?: string): number {
  const m = String(runtimeStr || '').match(/(\d{1,4})/);
  return m ? Math.max(15, parseInt(m[1], 10)) * 60 : 5400;
}

function inferRegionFromCinemaMeta(
  countryRaw?: string,
  genresRaw?: string[],
  title?: string,
  fallback: CanonicalMovieRegion = 'hollywood'
): CanonicalMovieRegion {
  const c = String(countryRaw || '').toLowerCase();
  const g = (genresRaw || []).join(' ').toLowerCase();
  const t = String(title || '').toLowerCase();
  if (c.includes('bangladesh') || /\b(bangla|dhaka|chorki|hoichoi)\b/.test(t)) return 'bangla_bd';
  if (c.includes('india') || /\b(bollywood|hindi|tamil|telugu|malayalam|tollywood)\b/.test(t)) return 'india';
  if (c.includes('south korea') || c.includes('korea')) return 'korea';
  if (c.includes('china') || c.includes('hong kong') || c.includes('taiwan')) return 'china';
  if (c.includes('japan') || (g.includes('animation') && /\b(anime|naruto|slayer|jujutsu|titan|one piece|ghibli|leveling|doraemon|dragon ball|bleach|chainsaw|spy x family)\b/i.test(t))) return 'japan';
  if (c.includes('pakistan')) return 'pakistan';
  if (c.includes('nepal')) return 'nepal';
  if (c.includes('turkey') || /\b(ertugrul|osman|turkish)\b/.test(t)) return 'turkey';
  if (c.includes('united kingdom') || /\b(uk|britain|british)\b/.test(c)) return 'uk';
  return fallback;
}

function inferGenreFromCinemeta(genresRaw?: string[], fallback: Exclude<MovieGenre, 'all'> = 'drama'): Exclude<MovieGenre, 'all'> {
  const g = (genresRaw || []).map((x) => x.toLowerCase());
  if (g.some((x) => x.includes('animation'))) return 'cartoon';
  if (g.some((x) => x.includes('horror'))) return 'horror';
  if (g.some((x) => x.includes('mystery'))) return 'mystery';
  if (g.some((x) => x.includes('fantasy'))) return 'fantasy';
  if (g.some((x) => x.includes('crime'))) return 'crime';
  if (g.some((x) => x.includes('history') || x.includes('war'))) return 'history';
  if (g.some((x) => x.includes('family'))) return 'family';
  if (g.some((x) => x.includes('sci-fi') || x.includes('science fiction'))) return 'scifi';
  if (g.some((x) => x.includes('adventure'))) return 'adventure';
  if (g.some((x) => x.includes('action'))) return 'action';
  if (g.some((x) => x.includes('thriller'))) return 'thriller';
  if (g.some((x) => x.includes('comedy'))) return 'comedy';
  if (g.some((x) => x.includes('romance'))) return 'romance';
  if (g.some((x) => x.includes('drama'))) return 'drama';
  return fallback;
}

const MOVIE_PROXY_HMAC_SECRET =
  process.env.MOVIE_PROXY_SECRET ||
  process.env.SESSION_SECRET ||
  randomBytes(32).toString('hex');

const STATIC_ALLOWED_MOVIE_CDN_SUFFIXES = [
  'dailymotion.com',
  'dmcdn.net',
  'dmxleo.com',
  'rutube.ru',
  'rtbcdn.ru',
  'rutubelist.ru',
  'vkuser.net',
  'cdnvideo.ru',
  'bilivideo.com',
  'bilivideo.cn',
  'archive.org',
  'hscow.com',
  'fcxmb.com',
  'fhxod.com',
  'bhcxy.com',
  'fodcyy.com',
];

const DYNAMIC_ALLOWED_MOVIE_CDN_HOSTS = new Set<string>();

export function isSafePublicHttpsUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '::' ||
      /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
      /^(fc|fd|fe80)/i.test(host) ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
      host.includes(':')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function registerDynamicMovieCdnHost(rawUrl: string): void {
  const parsed = isSafePublicHttpsUrl(rawUrl);
  if (!parsed) return;
  const host = parsed.hostname.toLowerCase();
  if (DYNAMIC_ALLOWED_MOVIE_CDN_HOSTS.size >= 1200) {
    const first = DYNAMIC_ALLOWED_MOVIE_CDN_HOSTS.values().next().value;
    if (first) DYNAMIC_ALLOWED_MOVIE_CDN_HOSTS.delete(first);
  }
  DYNAMIC_ALLOWED_MOVIE_CDN_HOSTS.add(host);
  const parts = host.split('.');
  if (parts.length >= 2) {
    DYNAMIC_ALLOWED_MOVIE_CDN_HOSTS.add(parts.slice(-2).join('.'));
  }
}

function computeMovieProxySig(rawUrl: string): string {
  return createHmac('sha256', MOVIE_PROXY_HMAC_SECRET)
    .update(rawUrl)
    .digest('hex')
    .slice(0, 16);
}

export function signMovieProxyUrl(
  rawUrl: string,
  extra?: { seg?: boolean; sub?: boolean; audioIdx?: number; audioLang?: string }
): string {
  const parsed = isSafePublicHttpsUrl(rawUrl);
  if (!parsed) return rawUrl;
  const canonical = parsed.toString();
  registerDynamicMovieCdnHost(canonical);
  const sig = computeMovieProxySig(canonical);
  const qs = new URLSearchParams({ url: canonical, sig });
  if (extra?.seg) qs.set('seg', '1');
  if (extra?.sub) qs.set('sub', '1');
  if (typeof extra?.audioIdx === 'number' && Number.isFinite(extra.audioIdx) && extra.audioIdx >= 0) {
    qs.set('audioIdx', String(Math.floor(extra.audioIdx)));
  }
  if (extra?.audioLang && extra.audioLang.trim()) {
    qs.set('audioLang', extra.audioLang.trim().slice(0, 24));
  }
  return `/api/movies/hls-proxy?${qs.toString()}`;
}

export function verifyMovieProxyTarget(rawUrl: string, sig?: string): URL | null {
  const parsed = isSafePublicHttpsUrl(rawUrl);
  if (!parsed) return null;
  const canonical = parsed.toString();
  const cleanSig = String(sig || '').trim();
  if (cleanSig && cleanSig === computeMovieProxySig(canonical)) {
    registerDynamicMovieCdnHost(canonical);
    return parsed;
  }
  const host = parsed.hostname.toLowerCase();
  const staticOk = STATIC_ALLOWED_MOVIE_CDN_SUFFIXES.some(
    (s) => host === s || host.endsWith(`.${s}`)
  );
  if (staticOk) return parsed;
  for (const allowed of DYNAMIC_ALLOWED_MOVIE_CDN_HOSTS) {
    if (host === allowed || host.endsWith(`.${allowed}`)) {
      return parsed;
    }
  }
  return null;
}

export function buildCinemaServerStreams(params: {
  imdbId?: string;
  tmdbId?: number;
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  seasonNumber?: number;
  episodeNumber?: number;
  directEmbedUrl?: string;
  directVideoUrl?: string;
  resolvedStreams?: MovieServerStream[];
}): MovieServerStream[] {
  const streams: MovieServerStream[] = [];
  const seen = new Set<string>();

  const pushUnique = (s: MovieServerStream) => {
    if (!s.url || seen.has(s.url)) return;
    seen.add(s.url);
    streams.push(s);
  };

  for (const rs of params.resolvedStreams || []) {
    pushUnique(rs);
  }

  if (params.directVideoUrl) {
    const proxied =
      params.directVideoUrl.startsWith('/api/movies/hls-proxy')
        ? params.directVideoUrl
        : params.directVideoUrl.includes('.m3u8')
          ? signMovieProxyUrl(params.directVideoUrl)
          : params.directVideoUrl;
    pushUnique({
      name: 'Direct HD',
      label: 'Direct Stream',
      quality: 'HD',
      type: proxied.includes('.m3u8') || proxied.includes('/api/movies/hls-proxy') ? 'hls' : 'direct',
      url: proxied,
    });
  }

  if (
    params.directEmbedUrl &&
    !/youtube\.com|youtu\.be|youtube-nocookie\.com/i.test(params.directEmbedUrl)
  ) {
    pushUnique({
      name: `Server ${streams.length + 1}`,
      label: 'Cloud Mirror',
      quality: 'HD',
      type: 'embed',
      url: params.directEmbedUrl,
    });
  }

  const isSeries = params.contentType !== 'movie';
  const s = Math.max(1, Number(params.seasonNumber) || 1);
  const e = Math.max(1, Number(params.episodeNumber) || 1);
  const tmdb = params.tmdbId && Number(params.tmdbId) > 0 ? Number(params.tmdbId) : undefined;
  const imdb = params.imdbId && /^tt\d+$/i.test(params.imdbId) ? params.imdbId : undefined;

  if (tmdb) {
    if (isSeries) {
      pushUnique({ name: 'VidFast HD', label: 'Fast Cloud', quality: '1080p', type: 'embed', url: `https://vidfast.pro/tv/${tmdb}/${s}/${e}?autoPlay=true` });
      pushUnique({ name: 'VidLink Pro', label: 'Multi Audio', quality: '1080p', type: 'embed', url: `https://vidlink.pro/tv/${tmdb}/${s}/${e}?autoplay=true` });
      pushUnique({ name: 'VidNest HD', label: 'Backup Server', quality: 'HD', type: 'embed', url: `https://vidnest.fun/tv/${tmdb}/${s}/${e}` });
      pushUnique({ name: 'CinemaOS', label: 'Cloud Player', quality: 'HD', type: 'embed', url: `https://cinemaos.tech/player/${tmdb}/${s}/${e}` });
      pushUnique({ name: 'Mapple TV', label: 'Stream Mirror', quality: 'HD', type: 'embed', url: `https://mapple.uk/watch/tv/${tmdb}-${s}-${e}` });
      pushUnique({ name: 'PrimeSrc', label: 'Backup HD', quality: 'HD', type: 'embed', url: `https://primesrc.me/embed/tv?tmdb=${tmdb}&season=${s}&episode=${e}` });
    } else {
      pushUnique({ name: 'VidFast HD', label: 'Fast Cloud', quality: '1080p', type: 'embed', url: `https://vidfast.pro/movie/${tmdb}?autoPlay=true` });
      pushUnique({ name: 'VidLink Pro', label: 'Multi Audio', quality: '1080p', type: 'embed', url: `https://vidlink.pro/movie/${tmdb}?autoplay=true&title=true` });
      pushUnique({ name: 'VidNest HD', label: 'Backup Server', quality: 'HD', type: 'embed', url: `https://vidnest.fun/movie/${tmdb}` });
      pushUnique({ name: 'CinemaOS', label: 'Cloud Player', quality: 'HD', type: 'embed', url: `https://cinemaos.tech/player/${tmdb}` });
      pushUnique({ name: 'Mapple TV', label: 'Stream Mirror', quality: 'HD', type: 'embed', url: `https://mapple.uk/watch/movie/${tmdb}` });
      pushUnique({ name: 'PrimeSrc', label: 'Backup HD', quality: 'HD', type: 'embed', url: `https://primesrc.me/embed/movie?tmdb=${tmdb}` });
    }
  }

  if (imdb) {
    if (isSeries) {
      pushUnique({ name: 'VidSrc HD', label: 'Global Mirror', quality: 'HD', type: 'embed', url: `https://vidsrc-embed.su/embed/tv?imdb=${imdb}&season=${s}&episode=${e}` });
      if (!tmdb) {
        pushUnique({ name: 'PrimeSrc IMDb', label: 'Backup HD', quality: 'HD', type: 'embed', url: `https://primesrc.me/embed/tv?imdb=${imdb}&season=${s}&episode=${e}` });
      }
    } else {
      pushUnique({ name: 'VidSrc HD', label: 'Global Mirror', quality: 'HD', type: 'embed', url: `https://vidsrc-embed.su/embed/movie?imdb=${imdb}` });
      if (!tmdb) {
        pushUnique({ name: 'PrimeSrc IMDb', label: 'Backup HD', quality: 'HD', type: 'embed', url: `https://primesrc.me/embed/movie?imdb=${imdb}` });
      }
    }
  }

  return streams;
}

function upgradeMetahubUrl(url?: string, kind: 'poster' | 'background' | 'logo' = 'poster'): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (kind === 'poster' && clean.includes('images.metahub.space/poster/small/')) {
    return clean.replace('/poster/small/', '/poster/medium/');
  }
  return clean;
}

function mapCinemetaRawToItem(raw: any, forcedType?: 'movie' | 'series'): MovieCatalogItem | null {
  const imdbId = String(raw?.imdb_id || raw?.id || '').trim();
  if (!imdbId.startsWith('tt')) return null;
  const title = String(raw?.name || '').trim();
  if (!title) return null;

  const isSeries = (forcedType || raw?.type) === 'series';
  const genresArr: string[] = Array.isArray(raw?.genres)
    ? raw.genres.map(String)
    : Array.isArray(raw?.genre)
      ? raw.genre.map(String)
      : [];
  const countryStr = String(raw?.country || '').trim();
  const region = inferRegionFromCinemaMeta(countryStr, genresArr, title, 'hollywood');
  const genre = inferGenreFromCinemeta(genresArr, isSeries ? 'drama' : 'action');
  const isAnime =
    genresArr.some((g) => /animation/i.test(g)) &&
    (region === 'japan' || isCartoonOrAnimeText(title));
  const contentType: MovieCatalogItem['contentType'] = isAnime
    ? 'anime'
    : isSeries
      ? 'series'
      : 'movie';
  const tmdbId = Number(raw?.moviedb_id || 0) || undefined;
  const streams = buildCinemaServerStreams({
    imdbId,
    tmdbId,
    contentType,
    seasonNumber: isSeries ? 1 : undefined,
    episodeNumber: isSeries ? 1 : undefined,
  });

  const poster =
    upgradeMetahubUrl(raw?.poster, 'poster') ||
    `https://images.metahub.space/poster/medium/${imdbId}/img`;
  const backdrop =
    upgradeMetahubUrl(raw?.background, 'background') ||
    `https://images.metahub.space/background/medium/${imdbId}/img`;
  const logo = raw?.logo ? upgradeMetahubUrl(raw.logo, 'logo') : undefined;
  const year = String(raw?.year || raw?.releaseInfo || '').replace(/–.*$/, '').trim() || undefined;
  const runtime = String(raw?.runtime || '').trim() || (isSeries ? '45 min' : '120 min');
  const rating = raw?.imdbRating ? String(raw.imdbRating).trim() : undefined;
  const cast = Array.isArray(raw?.cast) ? raw.cast.slice(0, 8).map(String) : undefined;
  const director = Array.isArray(raw?.director) ? raw.director.slice(0, 4).map(String) : undefined;
  const durSec = parseRuntimeMinutes(runtime);

  return {
    id: `cine_${imdbId}`,
    source: 'cinema',
    region,
    regionLabel: REGION_LABELS[region],
    genre,
    genreLabel: GENRE_LABELS[genre],
    contentType,
    typeLabel:
      contentType === 'anime'
        ? 'Anime & Cartoon'
        : contentType === 'series'
          ? 'Web Series'
          : 'Movie',
    title,
    description: decodeHtmlEntities(String(raw?.description || '').trim()) || `${title}${year ? ` (${year})` : ''}`,
    embedUrl: streams[0]?.url,
    backupEmbedUrls: streams.slice(1).map((s) => s.url),
    streams,
    imdbId,
    tmdbId,
    seasonNumber: isSeries ? 1 : undefined,
    episodeNumber: isSeries ? 1 : undefined,
    thumbnailUrl: poster,
    backdropUrl: backdrop,
    logoUrl: logo,
    rating,
    runtime,
    cast,
    director,
    genres: genresArr.length > 0 ? genresArr.slice(0, 4) : undefined,
    country: countryStr || undefined,
    duration: runtime,
    durationSeconds: durSec,
    channelTitle: REGION_LABELS[region],
    year,
    views: Math.round((Number(raw?.popularity || 5) || 5) * 100000),
    externalUrl: `https://www.imdb.com/title/${imdbId}/`,
  };
}

function seedEntryToCatalogItem(seed: MovieBoxSeedEntry): MovieCatalogItem {
  const streams = buildCinemaServerStreams({
    imdbId: seed.imdbId,
    tmdbId: seed.tmdbId,
    contentType: seed.contentType,
    seasonNumber: seed.mediaType === 'series' ? 1 : undefined,
    episodeNumber: seed.mediaType === 'series' ? 1 : undefined,
  });
  return {
    id: `cine_${seed.imdbId}`,
    source: 'cinema',
    region: seed.region,
    regionLabel: REGION_LABELS[seed.region],
    genre: seed.genre,
    genreLabel: GENRE_LABELS[seed.genre],
    contentType: seed.contentType,
    typeLabel:
      seed.contentType === 'anime'
        ? 'Anime & Cartoon'
        : seed.contentType === 'series'
          ? 'Web Series'
          : seed.contentType === 'drama'
            ? 'Drama'
            : 'Movie',
    title: seed.title,
    description: seed.description,
    embedUrl: streams[0]?.url,
    backupEmbedUrls: streams.slice(1).map((s) => s.url),
    streams,
    imdbId: seed.imdbId,
    tmdbId: seed.tmdbId,
    seasonNumber: seed.mediaType === 'series' ? 1 : undefined,
    episodeNumber: seed.mediaType === 'series' ? 1 : undefined,
    thumbnailUrl: `https://images.metahub.space/poster/medium/${seed.imdbId}/img`,
    backdropUrl: `https://images.metahub.space/background/medium/${seed.imdbId}/img`,
    logoUrl: `https://images.metahub.space/logo/medium/${seed.imdbId}/img`,
    rating: seed.rating,
    runtime: seed.runtime || (seed.mediaType === 'series' ? '45 min' : '135 min'),
    duration: seed.runtime || (seed.mediaType === 'series' ? '45 min' : '135 min'),
    durationSeconds: parseRuntimeMinutes(seed.runtime),
    channelTitle: REGION_LABELS[seed.region],
    year: seed.year,
    views: 9600000,
    externalUrl: `https://www.imdb.com/title/${seed.imdbId}/`,
  };
}

async function fetchCinemetaCatalogJson(url: string): Promise<any[]> {
  const cached = readCache(REGION_MOVIEBOX_CATALOG_CACHE, url);
  if (cached) return cached;
  const data = await fetchJsonSafe(url, 3800);
  const metas = Array.isArray(data?.metas) ? data.metas : [];
  if (metas.length > 0) writeCache(REGION_MOVIEBOX_CATALOG_CACHE, url, metas);
  return metas;
}

async function fetchCinemetaMetaJson(mediaType: 'movie' | 'series', imdbId: string): Promise<any | null> {
  const key = `${mediaType}:${imdbId}`;
  const cached = readCache(CINEMETA_META_CACHE, key);
  if (cached) return cached;
  const data = await fetchJsonSafe(
    `https://v3-cinemeta.strem.io/meta/${mediaType}/${encodeURIComponent(imdbId)}.json`,
    3200
  );
  const meta = data?.meta || null;
  if (meta) writeCache(CINEMETA_META_CACHE, key, meta);
  return meta;
}

async function searchImdbSuggestionsCatalog(rawQ: string): Promise<MovieCatalogItem[]> {
  const clean = rawQ.trim();
  const slug = clean.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').trim();
  const firstChar = slug[0];
  if (!firstChar || !/[a-z0-9]/.test(firstChar)) return [];
  const url = `https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(slug.slice(0, 48))}.json`;
  const data = await fetchJsonSafe(url, 2600);
  const list: any[] = Array.isArray(data?.d) ? data.d : [];
  const out: MovieCatalogItem[] = [];
  for (const row of list) {
    const imdbId = String(row?.id || '').trim();
    const title = String(row?.l || '').trim();
    const qid = String(row?.qid || row?.q || '').toLowerCase();
    if (!imdbId.startsWith('tt') || !title) continue;
    // Skip video games / shorts / podcasts / parody / minecraft roleplay noise
    if (/(video\s*game|podcast|short|music\s*video)/i.test(qid)) continue;
    if (/\b(minecraft|roleplay|fan\s*film|parody)\b/i.test(title) && !/\b(minecraft|roleplay|parody)\b/i.test(clean)) {
      continue;
    }
    const isSeries = qid.includes('tv') || qid.includes('series') || qid.includes('mini');
    const posterRaw = String(row?.i?.imageUrl || '').trim();
    const poster = posterRaw
      ? posterRaw.replace(/\._V1_.*\.jpg$/i, '._V1_UX420_.jpg')
      : `https://images.metahub.space/poster/medium/${imdbId}/img`;
    const year = row?.y ? String(row.y) : undefined;
    const castStr = String(row?.s || '').trim();
    const contentType: MovieCatalogItem['contentType'] = isCartoonOrAnimeText(title)
      ? 'anime'
      : isSeries
        ? 'series'
        : 'movie';
    const region = inferRegionFromCinemaMeta('', [], `${title} ${castStr}`, 'hollywood');
    const streams = buildCinemaServerStreams({
      imdbId,
      contentType,
      seasonNumber: isSeries ? 1 : undefined,
      episodeNumber: isSeries ? 1 : undefined,
    });
    out.push({
      id: `cine_${imdbId}`,
      source: 'cinema',
      region,
      regionLabel: REGION_LABELS[region],
      genre: contentType === 'anime' ? 'cartoon' : 'drama',
      genreLabel: contentType === 'anime' ? GENRE_LABELS.cartoon : GENRE_LABELS.drama,
      contentType,
      typeLabel:
        contentType === 'anime'
          ? 'Anime & Cartoon'
          : isSeries
            ? 'Web Series'
            : 'Movie',
      title,
      description: castStr ? `${title}${year ? ` (${year})` : ''} · Cast: ${castStr}` : `${title}${year ? ` (${year})` : ''}`,
      embedUrl: streams[0]?.url,
      backupEmbedUrls: streams.slice(1).map((s) => s.url),
      streams,
      imdbId,
      seasonNumber: isSeries ? 1 : undefined,
      episodeNumber: isSeries ? 1 : undefined,
      thumbnailUrl: poster,
      backdropUrl: `https://images.metahub.space/background/medium/${imdbId}/img`,
      cast: castStr ? castStr.split(',').map((x) => x.trim()).filter(Boolean) : undefined,
      runtime: isSeries ? '45 min' : '125 min',
      duration: isSeries ? '45 min' : '125 min',
      durationSeconds: isSeries ? 2700 : 7500,
      channelTitle: REGION_LABELS[region],
      year,
      views: Math.max(100000, 10000000 - Number(row?.rank || 5000)),
      externalUrl: `https://www.imdb.com/title/${imdbId}/`,
    });
    if (out.length >= 12) break;
  }
  return out;
}

const CINEMA_GENRE_TO_CINEMETA: Record<Exclude<MovieGenre, 'all'>, string> = {
  action: 'Action',
  adventure: 'Adventure',
  comedy: 'Comedy',
  drama: 'Drama',
  cartoon: 'Animation',
  scifi: 'Sci-Fi',
  romance: 'Romance',
  thriller: 'Thriller',
  horror: 'Horror',
  mystery: 'Mystery',
  fantasy: 'Fantasy',
  family: 'Family',
  crime: 'Crime',
  history: 'History',
};

const CASTLE_API_BASE = 'https://api.hlowb.com';
const CASTLE_PKG = 'com.external.castle';
const CASTLE_CHANNEL = 'IndiaA';
const CASTLE_CLIENT = '1';
const CASTLE_LANG = 'en-US';
const CASTLE_HEADERS = {
  'User-Agent': 'okhttp/4.9.3',
  Accept: 'application/json',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: CASTLE_API_BASE,
};

let castleSecurityKeyCache: { key: string; expiresAt: number } | null = null;
const castleSearchCache = new Map<string, BooksCacheEntry<any[]>>();
const castleDetailCache = new Map<string, BooksCacheEntry<any>>();
const inflightCinemaResolves = new Map<
  string,
  Promise<{
    hlsUrl?: string;
    videoUrl?: string;
    streams?: MovieServerStream[];
    subtitles?: MovieSubtitleTrack[];
    availableLanguages?: MovieLanguageOption[];
    storyboard?: MovieStoryboardData;
  } | null>
>();

const resolvedStreamCache = new Map<
  string,
  {
    hlsUrl?: string;
    videoUrl?: string;
    streams?: MovieServerStream[];
    subtitles?: MovieSubtitleTrack[];
    availableLanguages?: MovieLanguageOption[];
    storyboard?: MovieStoryboardData;
    expiresAt: number;
  }
>();

function deriveCastleAesKey(securityKey: string): Buffer {
  const keyBytes = Buffer.from(securityKey, 'base64');
  const suffix = Buffer.from('T!BgJB', 'utf8');
  const combined = Buffer.concat([keyBytes, suffix]);
  if (combined.length < 16) {
    return Buffer.concat([combined, Buffer.alloc(16 - combined.length, 0)]);
  }
  return combined.subarray(0, 16);
}

function decryptCastlePayload(rawText: string, securityKey: string): any {
  let cipher = String(rawText || '').trim();
  if (!cipher) throw new Error('EMPTY_CASTLE_CIPHER');
  try {
    const parsed = JSON.parse(cipher);
    if (parsed && typeof parsed.data === 'string') {
      cipher = parsed.data.trim();
    }
  } catch {
    // Raw base64 ciphertext
  }
  const key = deriveCastleAesKey(securityKey);
  const decipher = createDecipheriv('aes-128-cbc', key, key);
  decipher.setAutoPadding(true);
  const decStr = Buffer.concat([
    decipher.update(Buffer.from(cipher, 'base64')),
    decipher.final(),
  ]).toString('utf8');
  const safeJson = decStr.replace(/([:{[,]\s*)(\d{16,})/g, '$1"$2"');
  return JSON.parse(safeJson);
}

async function getCastleSecurityKey(forceRefresh = false): Promise<string> {
  if (!forceRefresh && castleSecurityKeyCache && Date.now() < castleSecurityKeyCache.expiresAt) {
    return castleSecurityKeyCache.key;
  }
  const res = await fetch(
    `${CASTLE_API_BASE}/v0.1/system/getSecurityKey/1?channel=${CASTLE_CHANNEL}&clientType=${CASTLE_CLIENT}&lang=${CASTLE_LANG}`,
    { headers: { 'User-Agent': 'okhttp/4.9.3' }, signal: AbortSignal.timeout(4500) }
  );
  if (!res.ok) throw new Error(`CASTLE_KEY_HTTP_${res.status}`);
  const j: any = await res.json();
  const key = String(j?.data || '').trim();
  if (!key) throw new Error('CASTLE_KEY_EMPTY');
  castleSecurityKeyCache = { key, expiresAt: Date.now() + 25 * 60 * 1000 };
  return key;
}

async function searchCastleCatalog(secKey: string, keyword: string): Promise<any[]> {
  const cleanKw = keyword.trim();
  if (!cleanKw) return [];
  const cacheKey = cleanKw.toLowerCase();
  const hit = readCache(castleSearchCache, cacheKey);
  if (hit) return hit;

  const qs = new URLSearchParams({
    channel: CASTLE_CHANNEL,
    clientType: CASTLE_CLIENT,
    keyword: cleanKw,
    lang: CASTLE_LANG,
    mode: '1',
    packageName: CASTLE_PKG,
    page: '1',
    size: '18',
  });
  const res = await fetch(`${CASTLE_API_BASE}/film-api/v1.1.0/movie/searchByKeyword?${qs.toString()}`, {
    headers: CASTLE_HEADERS,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return [];
  const payload = decryptCastlePayload(await res.text(), secKey);
  const rows: any[] = payload?.data?.rows || payload?.rows || [];
  if (rows.length > 0) writeCache(castleSearchCache, cacheKey, rows);
  return rows;
}

async function fetchCastleMovieDetail(secKey: string, movieId: string): Promise<any | null> {
  const hit = readCache(castleDetailCache, movieId);
  if (hit) return hit;
  const qs = new URLSearchParams({
    channel: CASTLE_CHANNEL,
    clientType: CASTLE_CLIENT,
    lang: CASTLE_LANG,
    movieId: String(movieId),
    packageName: CASTLE_PKG,
  });
  const res = await fetch(`${CASTLE_API_BASE}/film-api/v1.9.9/movie?${qs.toString()}`, {
    headers: CASTLE_HEADERS,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const payload = decryptCastlePayload(await res.text(), secKey);
  const data = payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data
    : payload;
  if (data) writeCache(castleDetailCache, movieId, data);
  return data;
}

async function fetchCastleEpisodeVideo(
  secKey: string,
  movieId: string,
  episodeId: string,
  resolution: number,
  languageId?: string
): Promise<any | null> {
  const body: Record<string, string> = {
    mode: '1',
    appMarket: 'GuanWang',
    clientType: CASTLE_CLIENT,
    woolUser: 'false',
    apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
    androidVersion: '13',
    movieId: String(movieId),
    episodeId: String(episodeId),
    isNewUser: 'true',
    resolution: String(resolution),
    packageName: CASTLE_PKG,
  };
  if (languageId) body.languageId = String(languageId);

  const res = await fetch(
    `${CASTLE_API_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=${CASTLE_CLIENT}&packageName=${CASTLE_PKG}&channel=${CASTLE_CHANNEL}&lang=${CASTLE_LANG}`,
    {
      method: 'POST',
      headers: { ...CASTLE_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5500),
    }
  );
  if (!res.ok) return null;
  const payload = decryptCastlePayload(await res.text(), secKey);
  return payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data
    : payload;
}

function normalizeMatchTitle(t: string): string {
  return String(t || '')
    .toLowerCase()
    .replace(/[:\-–—_.,!?'’"()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreCastleCandidateRow(
  row: any,
  targetTitle: string,
  targetYear?: string,
  isSeriesHint?: boolean
): number {
  const rowTitle = String(row?.title || row?.name || '').trim();
  if (!rowTitle) return -1000;
  const normRow = normalizeMatchTitle(rowTitle);
  const normTarget = normalizeMatchTitle(targetTitle);
  let score = 0;
  if (normRow === normTarget) {
    score += 140;
  } else if (normRow.startsWith(normTarget) || normTarget.startsWith(normRow)) {
    score += 75;
  } else if (normRow.includes(normTarget) || normTarget.includes(normRow)) {
    score += 45;
  } else {
    const tTokens = normTarget.split(' ').filter((w) => w.length >= 2);
    const hits = tTokens.filter((w) => normRow.includes(w)).length;
    if (tTokens.length > 0 && hits === tTokens.length) score += 40;
    else if (hits === 0) return -500;
    else score += hits * 12;
  }

  // Penalize spin-offs / documentaries / making-of when searching main title
  if (/\b(making of|leveling of|challenge|behind the scenes|recap|summary|parody|spoof|trailer)\b/i.test(rowTitle) && !normTarget.includes('challenge')) {
    score -= 70;
  }

  if (targetYear && /^\d{4}$/.test(targetYear) && row?.publishTime) {
    const rowYr = new Date(Number(row.publishTime)).getUTCFullYear();
    const tgtYr = Number(targetYear);
    if (Number.isFinite(rowYr) && Number.isFinite(tgtYr)) {
      const diff = Math.abs(rowYr - tgtYr);
      if (diff === 0) score += 65;
      else if (diff === 1) score += 35;
      else if (diff >= 3) score -= 35;
    }
  }

  const rowType = Number(row?.movieType || row?.type || 0);
  if (isSeriesHint && (rowType === 2 || row?.isSeries === true)) score += 20;
  if (!isSeriesHint && rowType === 1) score += 15;
  return score;
}

function cleanCastleTitleForSearch(title: string): string {
  return String(title || '')
    .replace(/\s*—\s*S\d+\s*E\d+.*$/i, '')
    .replace(/\s*\(\d{4}\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveCastleCinemaStreams(params: {
  title: string;
  year?: string;
  region?: string;
  contentType?: string;
  season?: number;
  episode?: number;
  lang?: string;
}): Promise<{
  streams: MovieServerStream[];
  subtitles: MovieSubtitleTrack[];
  availableLanguages: MovieLanguageOption[];
  storyboard?: MovieStoryboardData;
} | null> {
  const cleanTitle = cleanCastleTitleForSearch(params.title);
  if (!cleanTitle || cleanTitle.length < 2) return null;
  const isSeries =
    params.contentType === 'series' ||
    params.contentType === 'anime' ||
    params.contentType === 'drama';
  const targetSeason = Math.max(1, Number(params.season) || 1);
  const targetEpisode = Math.max(1, Number(params.episode) || 1);
  const requestedLangLow = String(params.lang || '').trim().toLowerCase();

  const runWithKey = async (secKey: string) => {
    let rows = await searchCastleCatalog(secKey, cleanTitle);
    if (rows.length === 0 && /[:\-–—]/.test(cleanTitle)) {
      const basePart = cleanTitle.split(/[:\-–—]/)[0].trim();
      if (basePart.length >= 3) {
        rows = await searchCastleCatalog(secKey, basePart);
      }
    }
    if (rows.length === 0) {
      const words = cleanTitle.split(/\s+/).filter(Boolean);
      if (words.length >= 4) {
        rows = await searchCastleCatalog(secKey, words.slice(0, 3).join(' '));
      }
    }
    if (rows.length === 0 && params.year) {
      rows = await searchCastleCatalog(secKey, `${cleanTitle} ${params.year}`);
    }
    if (rows.length === 0) return null;

    const scored = rows
      .map((r) => ({
        row: r,
        id: String(r?.id || r?.redirectId || r?.redirectIdStr || '').trim(),
        score: scoreCastleCandidateRow(r, cleanTitle, params.year, isSeries),
      }))
      .filter((x) => x.id && x.score > 0)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) return null;

    let chosenDetail: any = null;
    let chosenId = scored[0].id;
    const inspectCount =
      scored.length >= 2 &&
      Math.abs(scored[0].score - scored[1].score) <= 45
        ? Math.min(3, scored.length)
        : 1;

    const detailsList = await Promise.all(
      scored.slice(0, inspectCount).map(async (cand) => ({
        cand,
        detail: await fetchCastleMovieDetail(secKey, cand.id).catch(() => null),
      }))
    );

    let bestCandidateScore = -9999;
    for (const entry of detailsList) {
      if (!entry.detail) continue;
      let bonus = entry.cand.score;
      const eps = Array.isArray(entry.detail?.episodes) ? entry.detail.episodes : [];
      const ep0Tracks: any[] = Array.isArray(eps[0]?.tracks) ? eps[0].tracks : [];
      const hasBengali = ep0Tracks.some(
        (t) => t?.abbreviate === 'bn' || /bengali|bangla/i.test(String(t?.languageName || ''))
      );
      const hasHindi = ep0Tracks.some(
        (t) => t?.abbreviate === 'hi' || /hindi/i.test(String(t?.languageName || ''))
      );
      const hasEnglish = ep0Tracks.some(
        (t) => t?.abbreviate === 'en' || /english/i.test(String(t?.languageName || ''))
      );
      if (params.region === 'bangla_bd') {
        if (hasBengali) bonus += 160;
        else if (hasHindi) bonus += 40;
      } else if (params.region === 'india') {
        if (hasHindi) bonus += 60;
        if (hasBengali) bonus += 30;
      } else if (hasEnglish) {
        bonus += 20;
      }
      if (isSeries && (Array.isArray(entry.detail?.seasons) || eps.length > 1)) {
        bonus += 40;
      }
      if (bonus > bestCandidateScore) {
        bestCandidateScore = bonus;
        chosenDetail = entry.detail;
        chosenId = entry.cand.id;
      }
    }

    if (!chosenDetail) return null;

    let activeId = chosenId;
    if (isSeries && Array.isArray(chosenDetail?.seasons) && chosenDetail.seasons.length > 0) {
      const seasonEntry = chosenDetail.seasons.find(
        (s: any) => Number(s?.number || 0) === targetSeason
      );
      if (seasonEntry?.movieId && String(seasonEntry.movieId) !== activeId) {
        const sDetail = await fetchCastleMovieDetail(secKey, String(seasonEntry.movieId)).catch(() => null);
        if (sDetail) {
          chosenDetail = sDetail;
          activeId = String(seasonEntry.movieId);
        }
      }
    }

    const episodes: any[] = Array.isArray(chosenDetail?.episodes) ? chosenDetail.episodes : [];
    const targetEp = isSeries
      ? episodes.find((e) => Number(e?.number || 0) === targetEpisode) ||
        episodes[targetEpisode - 1] ||
        episodes[0]
      : episodes[0];

    const episodeId = targetEp?.id ? String(targetEp.id) : '';
    if (!episodeId) return null;

    const rawTracks: any[] = Array.isArray(targetEp?.tracks) ? targetEp.tracks : [];
    const poolTracks = rawTracks;

    const matchesRequestedLang = (t: any): boolean => {
      if (!requestedLangLow) return false;
      const name = String(t?.languageName || '').trim().toLowerCase();
      const abbr = String(t?.abbreviate || '').trim().toLowerCase();
      return (
        name === requestedLangLow ||
        abbr === requestedLangLow ||
        name.includes(requestedLangLow) ||
        requestedLangLow.includes(name)
      );
    };

    const rankTrack = (t: any): number => {
      const name = String(t?.languageName || '').toLowerCase();
      const abbr = String(t?.abbreviate || '').toLowerCase();
      if (matchesRequestedLang(t)) return 500;
      if (params.region === 'bangla_bd') {
        if (abbr === 'bn' || name.includes('bengali')) return 240;
        if (abbr === 'hi' || name.includes('hindi')) return 190;
        if (abbr === 'en' || abbr === 'ost' || name.includes('english') || name === 'ost') return 160;
        if (t?.isDefault) return 150;
      } else if (params.region === 'india') {
        if (abbr === 'hi' || name.includes('hindi')) return 240;
        if (abbr === 'bn' || name.includes('bengali')) return 200;
        if (abbr === 'en' || abbr === 'ost' || name.includes('english') || name === 'ost') return 170;
        if (t?.isDefault) return 160;
      } else {
        if (t?.isDefault) return 240;
        if (abbr === 'en' || name.includes('english')) return 220;
        if (abbr === 'ost' || name === 'ost') return 200;
        if (abbr === 'bn' || name.includes('bengali')) return 180;
        if (abbr === 'hi' || name.includes('hindi')) return 170;
      }
      return 50;
    };

    const sortedAllTracks = [...poolTracks].sort((a, b) => rankTrack(b) - rankTrack(a));
    const availableLangsMap = new Map<string, MovieLanguageOption>();
    for (const tr of sortedAllTracks) {
      const lbl = String(tr?.languageName || tr?.abbreviate || '').trim();
      const code = String(tr?.abbreviate || '').trim() || undefined;
      if (!lbl) continue;
      const k = lbl.toLowerCase();
      if (!availableLangsMap.has(k)) {
        availableLangsMap.set(k, { label: lbl, code });
      }
    }
    const availableLanguages = Array.from(availableLangsMap.values());

    const subtitlesMap = new Map<string, MovieSubtitleTrack>();
    let storyboard: MovieStoryboardData | undefined;
    const streams: MovieServerStream[] = [];
    const seenStreamKeys = new Set<string>();

    const captureMetaFromVdata = (vdata: any) => {
      if (!vdata) return;
      const rawSubs: any[] = Array.isArray(vdata?.subtitles) ? vdata.subtitles : [];
      for (const sub of rawSubs) {
        const subUrl = String(sub?.url || '').trim();
        if (!subUrl || !isSafePublicHttpsUrl(subUrl)) continue;
        const lang = String(sub?.abbreviate || sub?.title || 'sub').toLowerCase();
        if (!subtitlesMap.has(lang) && subtitlesMap.size < 10) {
          subtitlesMap.set(lang, {
            label: String(sub?.title || sub?.abbreviate || 'Subtitle'),
            lang,
            url: signMovieProxyUrl(subUrl, { sub: true }),
            isDefault: Boolean(sub?.isDefault),
          });
        }
      }
      if (!storyboard && vdata?.storyboard && Array.isArray(vdata.storyboard.urls) && vdata.storyboard.urls.length > 0) {
        const safeUrls = vdata.storyboard.urls
          .map((u: any) => String(u || '').trim())
          .filter((u: string) => Boolean(isSafePublicHttpsUrl(u)))
          .map((u: string) => signMovieProxyUrl(u));
        if (safeUrls.length > 0) {
          storyboard = {
            urls: safeUrls,
            interval: Math.max(1, Number(vdata.storyboard.interval || 5)),
            thumbWidth: Math.max(64, Number(vdata.storyboard.thumbWidth || 192)),
            thumbHeight: Math.max(36, Number(vdata.storyboard.thumbHeight || 108)),
            columns: Math.max(1, Number(vdata.storyboard.columns || 10)),
            rows: Math.max(1, Number(vdata.storyboard.rows || 10)),
            totalCount: Math.max(1, Number(vdata.storyboard.totalCount || safeUrls.length * 100)),
          };
        }
      }
    };

    const extractCandidates = (vdata: any, reqRes: number): Array<{ url: string; quality: string; resOrder: number }> => {
      const out: Array<{ url: string; quality: string; resOrder: number }> = [];
      const resRank = (resNum: number) => (resNum === 2 ? 0 : resNum === 3 ? 1 : 2);
      if (Array.isArray(vdata?.videos)) {
        for (const v of vdata.videos) {
          const u = String(v?.url || '').trim();
          if (!u || !isSafePublicHttpsUrl(u)) continue;
          const qDesc = String(v?.resolutionDescription || '').trim();
          const resNum = Number(v?.resolution || reqRes);
          const qual = qDesc || (resNum === 3 ? '1080p' : resNum === 2 ? '720p' : '480p');
          out.push({ url: u, quality: qual, resOrder: resRank(resNum) });
        }
      }
      if (typeof vdata?.videoUrl === 'string' && vdata.videoUrl.trim()) {
        const u = vdata.videoUrl.trim();
        if (isSafePublicHttpsUrl(u)) {
          const qual =
            String(vdata?.resolutionDescription || '').trim() ||
            (reqRes === 3 ? '1080p' : reqRes === 2 ? '720p' : '480p');
          out.push({ url: u, quality: qual, resOrder: resRank(reqRes) });
        }
      }
      return out.sort((a, b) => a.resOrder - b.resOrder);
    };

    const pushLangStream = (
      cand: { url: string; quality: string },
      langLabel: string,
      opts?: { audioIdx?: number; audioLang?: string }
    ) => {
      const cleanLang = langLabel ? langLabel.trim() : 'Original';
      const dedupeKey = `${cleanLang.toLowerCase()}|${cand.quality.toLowerCase()}|${opts?.audioIdx ?? -1}|${cand.url}`;
      if (seenStreamKeys.has(dedupeKey)) return;
      seenStreamKeys.add(dedupeKey);
      const isM3u8 = cand.url.toLowerCase().includes('.m3u8');
      const proxiedUrl = isM3u8
        ? signMovieProxyUrl(cand.url, {
            audioIdx: opts?.audioIdx,
            audioLang: opts?.audioLang,
          })
        : cand.url;
      streams.push({
        name: `Server ${streams.length + 1}`,
        label: cleanLang,
        quality: cand.quality,
        type: isM3u8 ? 'hls' : 'direct',
        url: proxiedUrl,
      });
    };

    // Split multiplexed multi-audio TS tracks (existIndividualVideo === false) vs separate dub URLs
    const sharedTracks = sortedAllTracks.filter((t) => t?.existIndividualVideo === false);
    const individualTracks = sortedAllTracks.filter((t) => t?.existIndividualVideo !== false);

    // 1. Resolve shared multi-audio MPEG-TS container once, then generate isolated stream per language PID
    if (sharedTracks.length > 0) {
      const primaryShared = sharedTracks[0];
      const sharedSettled = await Promise.all(
        [2, 3, 1].map((resNum) =>
          fetchCastleEpisodeVideo(secKey, activeId, episodeId, resNum, String(primaryShared.languageId))
            .then((vdata) => ({ vdata, resNum }))
            .catch(() => null)
        )
      );
      const sharedCandidates: Array<{ url: string; quality: string; resOrder: number }> = [];
      const seenSharedUrls = new Set<string>();
      for (const item of sharedSettled) {
        if (!item?.vdata) continue;
        captureMetaFromVdata(item.vdata);
        for (const c of extractCandidates(item.vdata, item.resNum)) {
          if (!seenSharedUrls.has(c.url)) {
            seenSharedUrls.add(c.url);
            sharedCandidates.push(c);
          }
        }
      }
      sharedCandidates.sort((a, b) => a.resOrder - b.resOrder);

      for (let tPos = 0; tPos < sharedTracks.length; tPos++) {
        const tr = sharedTracks[tPos];
        const cleanLang = String(tr?.languageName || tr?.abbreviate || '').trim() || 'Original';
        const abbr = String(tr?.abbreviate || '').trim() || cleanLang;
        const pidIndex = typeof tr?.index === 'number' && Number.isFinite(tr.index) ? tr.index : tPos;
        for (const cand of sharedCandidates) {
          pushLangStream(cand, cleanLang, { audioIdx: pidIndex, audioLang: abbr });
        }
      }
    }

    // 2. Resolve individual separate-video dubbed tracks (up to 8 languages, 720p prioritized)
    if (individualTracks.length > 0) {
      const jobs = individualTracks.slice(0, 8).flatMap((t, idx) => {
        const resolutions = matchesRequestedLang(t) || idx < 2 ? [2, 3, 1] : [2, 1];
        return resolutions.map((resNum) =>
          fetchCastleEpisodeVideo(secKey, activeId, episodeId, resNum, String(t.languageId))
            .then((vdata) => ({
              vdata,
              lang: String(t.languageName || t.abbreviate || ''),
              abbr: String(t.abbreviate || t.languageName || ''),
              resNum,
              idx,
            }))
            .catch(() => null)
        );
      });
      const settled = (await Promise.all(jobs)).filter(Boolean) as Array<{
        vdata: any;
        lang: string;
        abbr: string;
        resNum: number;
        idx: number;
      }>;
      const resRank = (r: number) => (r === 2 ? 0 : r === 3 ? 1 : 2);
      settled.sort((a, b) => a.idx - b.idx || resRank(a.resNum) - resRank(b.resNum));
      for (const item of settled) {
        captureMetaFromVdata(item.vdata);
        for (const cand of extractCandidates(item.vdata, item.resNum)) {
          pushLangStream(cand, item.lang, { audioLang: item.abbr });
        }
      }
    }

    // 3. Generic fallback if track list returned nothing
    if (streams.length === 0) {
      const sharedSettled = await Promise.all(
        [2, 3, 1].map((resNum) =>
          fetchCastleEpisodeVideo(secKey, activeId, episodeId, resNum)
            .then((vdata) => ({ vdata, resNum }))
            .catch(() => null)
        )
      );
      for (const item of sharedSettled) {
        if (!item?.vdata) continue;
        captureMetaFromVdata(item.vdata);
        for (const cand of extractCandidates(item.vdata, item.resNum)) {
          pushLangStream(cand, 'Original');
        }
      }
    }

    if (streams.length === 0) return null;
    const subtitles = Array.from(subtitlesMap.values());
    for (const s of streams) {
      if (subtitles.length > 0) s.subtitles = subtitles;
    }
    return { streams, subtitles, availableLanguages, storyboard };
  };

  try {
    const secKey = await getCastleSecurityKey(false);
    return await runWithKey(secKey);
  } catch {
    try {
      const freshKey = await getCastleSecurityKey(true);
      return await runWithKey(freshKey);
    } catch {
      return null;
    }
  }
}

export async function resolveMovieDirectStream(
  source: string,
  itemId: string,
  embedUrlHint?: string,
  meta?: {
    title?: string;
    year?: string;
    region?: string;
    contentType?: string;
    season?: number;
    episode?: number;
    lang?: string;
  }
): Promise<{
  hlsUrl?: string;
  videoUrl?: string;
  fallbackEmbedUrl?: string;
  streams?: MovieServerStream[];
  subtitles?: MovieSubtitleTrack[];
  availableLanguages?: MovieLanguageOption[];
  storyboard?: MovieStoryboardData;
} | null> {
  const cleanSource = String(source || '').trim().toLowerCase();
  const cleanId = String(itemId || '').trim();
  const cleanLang = String(meta?.lang || '').trim().toLowerCase();
  const cacheKey = `${cleanSource}:${cleanId}:s${meta?.season || 0}:e${meta?.episode || 0}:${cleanLang}:${(meta?.title || '').toLowerCase()}`;
  const hit = resolvedStreamCache.get(cacheKey);
  if (hit && Date.now() < hit.expiresAt) {
    return {
      hlsUrl: hit.hlsUrl,
      videoUrl: hit.videoUrl,
      streams: hit.streams,
      subtitles: hit.subtitles,
      availableLanguages: hit.availableLanguages,
      storyboard: hit.storyboard,
    };
  }

  try {
    if (cleanSource === 'cinema' || (!cleanSource && cleanId.startsWith('cine_'))) {
      const existingInflight = inflightCinemaResolves.get(cacheKey);
      if (existingInflight) return await existingInflight;

      const promise = (async () => {
        let lookupTitle = String(meta?.title || '').trim();
        let lookupYear = String(meta?.year || '').trim() || undefined;
        let lookupRegion = String(meta?.region || '').trim() || undefined;
        let lookupType = String(meta?.contentType || '').trim() || 'movie';

        const imdbMatch = cleanId.match(/tt\d{5,10}/i);
        const seedMatch = imdbMatch
          ? CURATED_MOVIEBOX_SHOWCASE.find((x) => x.imdbId === imdbMatch[0])
          : undefined;
        if (seedMatch) {
          lookupTitle = lookupTitle || seedMatch.title;
          lookupYear = lookupYear || seedMatch.year;
          lookupRegion = lookupRegion || seedMatch.region;
          lookupType = seedMatch.contentType;
        }

        let resolvedTmdbId: number | undefined = seedMatch?.tmdbId;
        if (imdbMatch && (!lookupTitle || !resolvedTmdbId)) {
          const mType = meta?.season || meta?.episode || lookupType !== 'movie' ? 'series' : 'movie';
          const cmMeta =
            (await fetchCinemetaMetaJson(mType, imdbMatch[0]).catch(() => null)) ||
            (await fetchCinemetaMetaJson(mType === 'movie' ? 'series' : 'movie', imdbMatch[0]).catch(() => null));
          if (cmMeta?.name) {
            lookupTitle = lookupTitle || String(cmMeta.name);
            lookupYear = lookupYear || String(cmMeta.year || '').slice(0, 4) || undefined;
          }
          const metaTmdb = Number(cmMeta?.moviedb_id || 0);
          if (Number.isFinite(metaTmdb) && metaTmdb > 0) {
            resolvedTmdbId = metaTmdb;
          }
        }

        const verifiedEmbeds =
          imdbMatch || resolvedTmdbId
            ? buildCinemaServerStreams({
                imdbId: imdbMatch?.[0] || seedMatch?.imdbId,
                tmdbId: resolvedTmdbId,
                contentType:
                  lookupType === 'series' || lookupType === 'drama' || lookupType === 'anime'
                    ? lookupType
                    : 'movie',
                seasonNumber: meta?.season,
                episodeNumber: meta?.episode,
              })
            : [];

        if (lookupTitle) {
          const castleRes = await resolveCastleCinemaStreams({
            title: lookupTitle,
            year: lookupYear,
            region: lookupRegion,
            contentType: lookupType,
            season: meta?.season,
            episode: meta?.episode,
            lang: meta?.lang,
          });
          if (castleRes && castleRes.streams.length > 0) {
            const first = castleRes.streams[0];
            const combined = [...castleRes.streams];
            const seenUrls = new Set(combined.map((s) => s.url));
            for (const ve of verifiedEmbeds) {
              if (!seenUrls.has(ve.url)) {
                seenUrls.add(ve.url);
                combined.push(ve);
              }
            }
            const out = {
              hlsUrl: first.type === 'hls' ? first.url : undefined,
              videoUrl: first.type === 'direct' ? first.url : undefined,
              streams: combined,
              subtitles: castleRes.subtitles,
              availableLanguages: castleRes.availableLanguages,
              storyboard: castleRes.storyboard,
            };
            resolvedStreamCache.set(cacheKey, {
              ...out,
              expiresAt: Date.now() + 12 * 60 * 1000,
            });
            return out;
          }
        }

        // For IMDb/TMDB-identified cinema items, return exact verified multi-server embeds rather than speculative Odysee/Archive clips
        if (verifiedEmbeds.length > 0) {
          const out = {
            fallbackEmbedUrl: verifiedEmbeds[0].url,
            streams: verifiedEmbeds,
          };
          resolvedStreamCache.set(cacheKey, { ...out, expiresAt: Date.now() + 12 * 60 * 1000 });
          return out;
        }
        return null;
      })().finally(() => {
        inflightCinemaResolves.delete(cacheKey);
      });

      inflightCinemaResolves.set(cacheKey, promise);
      return await promise;
    }

    if (cleanSource === 'archive') {
      const arcId = cleanId.replace(/^arch?_mov_/, '');
      if (!arcId) return null;
      const metaJson = await fetchJsonSafe(`https://archive.org/metadata/${encodeURIComponent(arcId)}/files`, 4000);
      const files: any[] = Array.isArray(metaJson?.result) ? metaJson.result : [];
      const mp4File =
        files.find(
          (f) =>
            typeof f?.name === 'string' &&
            f.name.toLowerCase().endsWith('.mp4') &&
            !f.name.toLowerCase().includes('512kb')
        ) || files.find((f) => typeof f?.name === 'string' && f.name.toLowerCase().endsWith('.mp4'));
      if (!mp4File?.name) return null;
      const mp4Url = `https://archive.org/download/${encodeURIComponent(arcId)}/${encodeURIComponent(String(mp4File.name)).replace(/%2F/g, '/')}`;
      const out = {
        videoUrl: mp4Url,
        streams: [{ name: 'Direct HD', label: 'Archive MP4', quality: 'HD', type: 'direct' as const, url: mp4Url }],
      };
      resolvedStreamCache.set(cacheKey, { ...out, expiresAt: Date.now() + 20 * 60 * 1000 });
      return out;
    }

    if (cleanSource === 'odysee') {
      const claimId = cleanId.replace(/^ody_mov_/, '');
      let lbryUri = '';
      if (embedUrlHint) {
        try {
          const u = new URL(embedUrlHint);
          const rParam = u.searchParams.get('r');
          if (rParam && rParam.startsWith('lbry://')) {
            lbryUri = rParam;
          } else {
            const parts = u.pathname.replace(/^\/+\$\/embed\//, '').split('/').filter(Boolean);
            if (parts.length >= 2) {
              lbryUri = `lbry://${decodeURIComponent(parts[0])}#${decodeURIComponent(parts[1])}`;
            } else if (claimId) {
              lbryUri = `lbry://${claimId}`;
            }
          }
        } catch {
          lbryUri = '';
        }
      }
      if (!lbryUri && claimId) {
        const curatedParent = findCuratedNonYtParent(cleanId, '');
        const curatedEp = curatedParent?.episodes?.find((e) => e.id === cleanId);
        lbryUri = curatedEp?.lbryUri || curatedParent?.lbryUri || `lbry://${claimId}`;
      }
      if (!lbryUri) return null;
      const streamUrl = await resolveOdyseeStreamingUrl(lbryUri);
      if (!streamUrl) return null;
      resolvedStreamCache.set(cacheKey, { videoUrl: streamUrl, expiresAt: Date.now() + 20 * 60 * 1000 });
      return { videoUrl: streamUrl };
    }

    if (cleanSource === 'bilibili') {
      const bvid = cleanId.replace(/^bili_mov_/, '');
      if (!bvid) return null;
      const mp4 = await resolveBilibiliMovMp4(bvid);
      if (!mp4) return null;
      resolvedStreamCache.set(cacheKey, { videoUrl: mp4, expiresAt: Date.now() + 12 * 60 * 1000 });
      return { videoUrl: mp4 };
    }

    if (cleanSource === 'dailymotion') {
      const dmId = cleanId.replace(/^dm_mov_/, '');
      if (!dmId) return null;
      const cleanEmbed =
        embedUrlHint ||
        `https://www.dailymotion.com/embed/video/${encodeURIComponent(dmId)}?autoplay=1&mute=0&ui-logo=0&queue-enable=false&sharing-enable=false&endscreen-enable=false`;
      try {
        const res = await fetch(`https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(dmId)}`, {
          headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(3000),
        });
        if (res.ok) {
          const metaJson: any = await res.json().catch(() => null);
          const autoList: any[] = Array.isArray(metaJson?.qualities?.auto) ? metaJson.qualities.auto : [];
          const bestUrl = String(autoList.find((q) => q?.url && String(q.url).includes('.m3u8'))?.url || autoList[0]?.url || '').trim();
          if (bestUrl && !metaJson?.error) {
            const hlsUrl = signMovieProxyUrl(bestUrl);
            const out = {
              hlsUrl,
              fallbackEmbedUrl: cleanEmbed,
              streams: [
                { name: 'Direct HD', label: 'Direct Stream', quality: 'HD', type: 'hls' as const, url: hlsUrl },
                { name: 'Server 2', label: 'Cloud Mirror', quality: 'HD', type: 'embed' as const, url: cleanEmbed },
              ],
            };
            resolvedStreamCache.set(cacheKey, { ...out, expiresAt: Date.now() + 12 * 60 * 1000 });
            return out;
          }
        }
      } catch {
        // Fall through cleanly to embed backup
      }
      return {
        fallbackEmbedUrl: cleanEmbed,
        streams: [{ name: 'Server 1', label: 'Cloud Mirror', quality: 'HD', type: 'embed' as const, url: cleanEmbed }],
      };
    }

    if (cleanSource === 'rutube') {
      const rtId = cleanId.replace(/^rt_mov_/, '');
      if (!rtId) return null;
      const cleanEmbed = embedUrlHint || `https://rutube.ru/play/embed/${encodeURIComponent(rtId)}?p=1`;
      try {
        const res = await fetch(`https://rutube.ru/api/play/options/${encodeURIComponent(rtId)}/?no_404=true&referer=https://rutube.ru`, {
          headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(3000),
        });
        if (res.ok) {
          const metaJson: any = await res.json().catch(() => null);
          const m3u8Url = String(metaJson?.video_balancer?.m3u8 || '').trim();
          if (m3u8Url) {
            const hlsUrl = signMovieProxyUrl(m3u8Url);
            const out = {
              hlsUrl,
              fallbackEmbedUrl: cleanEmbed,
              streams: [
                { name: 'Direct HD', label: 'Direct Stream', quality: 'HD', type: 'hls' as const, url: hlsUrl },
                { name: 'Server 2', label: 'Cloud Mirror', quality: 'HD', type: 'embed' as const, url: cleanEmbed },
              ],
            };
            resolvedStreamCache.set(cacheKey, { ...out, expiresAt: Date.now() + 12 * 60 * 1000 });
            return out;
          }
        }
      } catch {
        // Fall through to embed backup
      }
      return {
        fallbackEmbedUrl: cleanEmbed,
        streams: [{ name: 'Server 1', label: 'Cloud Mirror', quality: 'HD', type: 'embed' as const, url: cleanEmbed }],
      };
    }

    if (cleanSource === 'peertube') {
      const uuid = cleanId.replace(/^pt_mov_/, '');
      if (!uuid) return null;
      let effectiveEmbed = embedUrlHint;
      if (!effectiveEmbed) {
        const curatedParent = findCuratedNonYtParent(cleanId, '');
        const curatedEp = curatedParent?.episodes?.find((e) => e.id === cleanId);
        effectiveEmbed = curatedEp?.embedUrl || curatedParent?.embedUrl;
      }
      if (!effectiveEmbed) return null;
      const parsed = new URL(effectiveEmbed);
      if (parsed.protocol !== 'https:') return null;
      const res = await fetch(`${parsed.origin}/api/v1/videos/${encodeURIComponent(uuid)}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return null;
      const metaJson: any = await res.json().catch(() => null);
      const mp4Url = String(
        metaJson?.files?.[0]?.fileUrl ||
        metaJson?.streamingPlaylists?.[0]?.files?.[0]?.fileUrl ||
        ''
      ).trim();
      if (mp4Url.startsWith('https://')) {
        resolvedStreamCache.set(cacheKey, { videoUrl: mp4Url, expiresAt: Date.now() + 12 * 60 * 1000 });
        return { videoUrl: mp4Url };
      }
      const ptHls = String(metaJson?.streamingPlaylists?.[0]?.playlistUrl || '').trim();
      if (ptHls.startsWith('https://')) {
        resolvedStreamCache.set(cacheKey, { hlsUrl: ptHls, expiresAt: Date.now() + 12 * 60 * 1000 });
        return { hlsUrl: ptHls };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function getMoviesCatalog(
  params: {
    region?: MovieRegion;
    type?: MovieFormatType;
    genre?: MovieGenre;
    q?: string;
    page?: number;
    mode?: MovieHouseMode;
  },
  _deps?: {
    searchYouTubeWebRich?: SearchYouTubeWebRichFn;
    fetchFromYouTubeApi?: FetchFromYouTubeApiFn;
  }
): Promise<{ items: MovieCatalogItem[]; suggestions: MovieCatalogItem[]; page: number; hasMore: boolean }> {
  const normRegion = normalizeMovieRegion(params.region);
  const type: MovieFormatType = params.type === 'song' ? 'all' : params.type || 'all';
  const genre: MovieGenre = params.genre || 'all';
  const rawQ = String(params.q || '').trim();
  const q = rawQ ? await translateCinemaQueryToEnglish(rawQ) : '';
  const page = Math.max(1, Number(params.page || 1));

  const cacheKey = `movies_moviebox_v3:${normRegion}:${type}:${genre}:${q.toLowerCase()}:${page}`;
  const cached = readCache(moviesCatalogCache, cacheKey);
  if (cached) {
    return { items: cached, suggestions: cached.slice(0, 12), page, hasMore: !Boolean(q) && cached.length >= 12 };
  }

  const isSearching = Boolean(q);
  const merged: MovieCatalogItem[] = [];
  const seenKey = new Set<string>();
  const addUnique = (item: MovieCatalogItem | null | undefined) => {
    if (!item || item.source === 'youtube' || item.youtubeId) return;
    const dedup = item.imdbId ? `imdb:${item.imdbId}` : `id:${item.id}`;
    if (seenKey.has(dedup)) return;
    seenKey.add(dedup);
    merged.push(item);
  };

  if (isSearching) {
    const qLow = q.toLowerCase();
    const rawQLow = rawQ.toLowerCase();
    const tokens = extractSearchRelevanceTokens(q);

    const searchRegionHint: CanonicalMovieRegion | null =
      /\b(bangla|bengali|dhaka|kolkata)\b|বাংলা/i.test(rawQLow + ' ' + qLow)
        ? 'bangla_bd'
        : /\b(hindi|bollywood|indian|south\s*indian)\b|হিন্দি/i.test(rawQLow + ' ' + qLow)
          ? 'india'
          : /\b(korean|k[\s-]*drama)\b|কোরিয়ান|কোরিয়ান/i.test(rawQLow + ' ' + qLow)
            ? 'korea'
            : /\b(chinese|c[\s-]*drama|donghua)\b/i.test(rawQLow + ' ' + qLow)
              ? 'china'
              : /\b(anime|japanese|cartoon)\b|অ্যানিমে|কার্টুন/i.test(rawQLow + ' ' + qLow)
                ? 'japan'
                : /\b(pakistani|urdu)\b/i.test(rawQLow + ' ' + qLow)
                  ? 'pakistan'
                  : /\b(turkish|turkey)\b/i.test(rawQLow + ' ' + qLow)
                    ? 'turkey'
                    : null;

    // 1. Instant showcase hits (title match OR regional/category search intent match)
    for (const seed of CURATED_MOVIEBOX_SHOWCASE) {
      const hay = `${seed.title} ${seed.description} ${seed.genre}`.toLowerCase();
      const titleHit =
        seed.title.toLowerCase().includes(qLow) ||
        qLow.includes(seed.title.toLowerCase()) ||
        (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
      const regionHit = Boolean(searchRegionHint && seed.region === searchRegionHint);
      if (titleHit || regionHit) {
        addUnique(seedEntryToCatalogItem(seed));
      }
    }
    for (const hit of NON_YT_CURATED_SHOWCASE) {
      const hay = [hit.title, hit.typeLabel, ...(hit.aliases || [])].join(' ').toLowerCase();
      const titleHit =
        hay.includes(qLow) ||
        qLow.includes(hit.title.toLowerCase()) ||
        (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
      const regionHit = Boolean(searchRegionHint && hit.region === searchRegionHint);
      if (titleHit || regionHit) {
        addUnique(curatedNonYtToCatalogItem(hit));
      }
    }

    // 2. Parallel Universal Cinema Search: Cinemeta Movies + Cinemeta Series + IMDb Suggestion (NEVER YouTube!)
    const wantsSeriesOnly = type === 'web_series';
    const wantsMovieOnly = type === 'movie';
    const genreMatch = qLow.match(/\b(horror|comedy|romance|action|sci-fi|scifi|thriller|mystery|fantasy|crime|adventure|animation)\b/i);
    const matchedCmGenre = genreMatch
      ? CINEMA_GENRE_TO_CINEMETA[
          (genreMatch[1].toLowerCase() === 'sci-fi'
            ? 'scifi'
            : genreMatch[1].toLowerCase() === 'animation'
              ? 'cartoon'
              : genreMatch[1].toLowerCase()) as Exclude<MovieGenre, 'all'>
        ]
      : '';

    const [cmMoviesRaw, cmSeriesRaw, imdbHits, cmGenreRaw] = await Promise.all([
      wantsSeriesOnly
        ? Promise.resolve([])
        : fetchCinemetaCatalogJson(`https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(q)}.json`).catch(() => []),
      wantsMovieOnly
        ? Promise.resolve([])
        : fetchCinemetaCatalogJson(`https://v3-cinemeta.strem.io/catalog/series/top/search=${encodeURIComponent(q)}.json`).catch(() => []),
      searchImdbSuggestionsCatalog(q).catch(() => []),
      matchedCmGenre
        ? fetchCinemetaCatalogJson(`https://v3-cinemeta.strem.io/catalog/movie/top/genre=${encodeURIComponent(matchedCmGenre)}.json`).catch(() => [])
        : Promise.resolve([]),
    ]);

    for (const raw of cmMoviesRaw) addUnique(mapCinemetaRawToItem(raw, 'movie'));
    for (const raw of cmSeriesRaw) addUnique(mapCinemetaRawToItem(raw, 'series'));
    for (const im of imdbHits) addUnique(im);
    for (const raw of cmGenreRaw.slice(0, 14)) addUnique(mapCinemetaRawToItem(raw, 'movie'));

    // Hydrate top 6 search results missing tmdbId in parallel (1.3s cap)
    const needTmdb = merged.filter((m) => m.imdbId && !m.tmdbId).slice(0, 6);
    if (needTmdb.length > 0) {
      await Promise.race([
        Promise.all(
          needTmdb.map(async (item) => {
            if (!item.imdbId) return;
            const mType = item.contentType === 'movie' ? 'movie' : 'series';
            const meta = await fetchCinemetaMetaJson(mType, item.imdbId).catch(() => null);
            if (!meta) return;
            const full = mapCinemetaRawToItem(meta, mType);
            if (full) {
              const idx = merged.findIndex((x) => x.id === item.id);
              if (idx >= 0) merged[idx] = full;
            }
          })
        ),
        new Promise<void>((r) => setTimeout(r, 1300)),
      ]);
    }

    // 3. Regional Bangla Natok / Archive / Cloud Fallback
    const isNatokOrBanglaRegional = /\b(natok|telefilm|bachelor\s*point|sweet\s*16|icu|bangla|documentary|short)\b|নাটক|বাংলা/i.test(rawQ + ' ' + q);
    if (merged.length < 4 || isNatokOrBanglaRegional) {
      const curatedNonYt = matchCuratedNonYtHits(q).map(curatedNonYtToCatalogItem);
      for (const c of curatedNonYt) addUnique(c);

      if (merged.length < 6 || /\b(natok|telefilm|short)\b/i.test(q)) {
        const planHint: Pick<MovieQueryPlan, 'region' | 'regionLabel' | 'contentType' | 'typeLabel' | 'defaultGenre'> = {
          region: isNatokOrBanglaRegional ? 'bangla_bd' : normRegion === 'all' ? 'hollywood' : normRegion,
          regionLabel: isNatokOrBanglaRegional ? 'Bangladesh' : 'Cinema',
          contentType: isNatokOrBanglaRegional ? 'drama' : 'movie',
          typeLabel: isNatokOrBanglaRegional ? 'Natok' : 'Movie',
          defaultGenre: genre === 'all' ? 'drama' : genre,
        };
        const [dmHits, odyHits, archHits] = await Promise.all([
          searchDailymotionCinema(q, 1, planHint, true).catch(() => []),
          searchOdyseeCinema(q, 1, planHint, true).catch(() => []),
          fetchArchivePublicDomainMovies(4, 1, q, false).catch(() => []),
        ]);
        for (const h of [...dmHits, ...odyHits, ...archHits]) {
          if (isCinemaSearchRelevant(h.title, h.description, q)) {
            addUnique(h);
          }
        }
      }
    }

    merged.sort((a, b) => scoreCinemaSearchResult(b, q) - scoreCinemaSearchResult(a, q));
  } else {
    const skip = (page - 1) * 40;
    const cmGenre =
      genre !== 'all'
        ? CINEMA_GENRE_TO_CINEMETA[genre]
        : type === 'cartoon_anime'
          ? 'Animation'
          : type === 'documentary'
            ? 'Documentary'
            : '';
    const movieFeedUrl = cmGenre
      ? `https://v3-cinemeta.strem.io/catalog/movie/top/genre=${encodeURIComponent(cmGenre)}${skip > 0 ? `&skip=${skip}` : ''}.json`
      : `https://v3-cinemeta.strem.io/catalog/movie/top${skip > 0 ? `/skip=${skip}` : ''}.json`;
    const seriesFeedUrl = cmGenre
      ? `https://v3-cinemeta.strem.io/catalog/series/top/genre=${encodeURIComponent(cmGenre)}${skip > 0 ? `&skip=${skip}` : ''}.json`
      : `https://v3-cinemeta.strem.io/catalog/series/top${skip > 0 ? `/skip=${skip}` : ''}.json`;

    const fetchMoviesFeed = type !== 'web_series' && type !== 'drama_series' && type !== 'natok';
    const fetchSeriesFeed = type !== 'movie' && type !== 'short_film';

    const regionExtraSearches: Promise<MovieCatalogItem[]>[] = [];
    if (
      page === 1 &&
      (normRegion === 'india' ||
        normRegion === 'bangla_bd' ||
        normRegion === 'korea' ||
        normRegion === 'japan' ||
        normRegion === 'pakistan' ||
        normRegion === 'nepal' ||
        normRegion === 'turkey' ||
        normRegion === 'uk')
    ) {
      const regKeywordMap: Partial<Record<CanonicalMovieRegion, string[]>> = {
        bangla_bd: ['Toofan', 'Priyotoma', 'Shakib Khan', 'Bangla'],
        india: ['Jawan', 'Pushpa', 'Bollywood', 'Hindi'],
        korea: ['Squid Game', 'Korean', 'Crash Landing', 'Vincenzo'],
        japan: ['Solo Leveling', 'Demon Slayer', 'Ghibli', 'Anime'],
        pakistan: ['Maula Jatt', 'Pakistani'],
        nepal: ['Kabaddi', 'Nepali'],
        turkey: ['Kurulus Osman', 'Dirilis Ertugrul', 'Turkish'],
        uk: ['Sherlock', 'Peaky Blinders', 'British'],
      };
      for (const kw of regKeywordMap[normRegion] || []) {
        regionExtraSearches.push(searchImdbSuggestionsCatalog(kw).catch(() => []));
      }
    }

    const [cmMovies, cmSeries, ...regResults] = await Promise.all([
      fetchMoviesFeed ? fetchCinemetaCatalogJson(movieFeedUrl).catch(() => []) : Promise.resolve([]),
      fetchSeriesFeed ? fetchCinemetaCatalogJson(seriesFeedUrl).catch(() => []) : Promise.resolve([]),
      ...regionExtraSearches,
    ]);

    if (page === 1) {
      for (const seed of CURATED_MOVIEBOX_SHOWCASE) {
        if (normRegion !== 'all' && seed.region !== normRegion) continue;
        if (genre !== 'all' && seed.genre !== genre) continue;
        if (type === 'movie' && seed.mediaType !== 'movie') continue;
        if (type === 'web_series' && seed.mediaType !== 'series') continue;
        if ((type === 'drama_series' || type === 'natok') && seed.contentType !== 'drama' && seed.contentType !== 'series') continue;
        if (type === 'cartoon_anime' && seed.contentType !== 'anime') continue;
        addUnique(seedEntryToCatalogItem(seed));
      }
    }

    const mappedMovies = cmMovies.map((r) => mapCinemetaRawToItem(r, 'movie')).filter((x): x is MovieCatalogItem => Boolean(x));
    const mappedSeries = cmSeries.map((r) => mapCinemetaRawToItem(r, 'series')).filter((x): x is MovieCatalogItem => Boolean(x));
    const maxLen = Math.max(mappedMovies.length, mappedSeries.length);
    for (let i = 0; i < maxLen; i++) {
      if (mappedMovies[i]) addUnique(mappedMovies[i]);
      if (mappedSeries[i]) addUnique(mappedSeries[i]);
    }

    for (const batch of regResults) {
      for (const it of batch) addUnique(it);
    }

    if (page === 1 && (normRegion === 'all' || normRegion === 'bangla_bd') && (type === 'all' || type === 'drama_series' || type === 'natok' || type === 'web_series')) {
      for (const hit of NON_YT_CURATED_SHOWCASE) {
        if (normRegion !== 'all' && hit.region !== normRegion) continue;
        if (genre !== 'all' && hit.genre !== genre) continue;
        if (hit.region === 'bangla_bd') {
          addUnique(curatedNonYtToCatalogItem(hit));
        }
      }
    }
  }

  let filtered = merged.filter((m) => m.source !== 'youtube' && !m.youtubeId);
  if (!isSearching) {
    if (normRegion !== 'all') {
      const regMatched = filtered.filter((m) => m.region === normRegion);
      if (regMatched.length > 0) filtered = regMatched;
    }
    if (type === 'movie') {
      const mOnly = filtered.filter((m) => m.contentType === 'movie');
      if (mOnly.length > 0) filtered = mOnly;
    } else if (type === 'web_series') {
      const sOnly = filtered.filter((m) => m.contentType === 'series' || m.contentType === 'anime');
      if (sOnly.length > 0) filtered = sOnly;
    } else if (type === 'drama_series' || type === 'natok') {
      const dOnly = filtered.filter((m) => m.contentType === 'drama' || m.contentType === 'series');
      if (dOnly.length > 0) filtered = dOnly;
    } else if (type === 'cartoon_anime' || genre === 'cartoon') {
      const aOnly = filtered.filter((m) => m.contentType === 'anime' || m.genre === 'cartoon' || isCartoonOrAnimeText(m.title));
      if (aOnly.length > 0) filtered = aOnly;
    } else if (type === 'short_film') {
      const shOnly = filtered.filter((m) => m.durationSeconds <= 3000 || m.contentType === 'movie');
      if (shOnly.length > 0) filtered = shOnly;
    }
  }

  const finalItems = filtered.slice(0, 90);
  const suggestions = finalItems.slice(0, 12);
  if (finalItems.length > 0) {
    writeCache(moviesCatalogCache, cacheKey, finalItems);
  }
  return {
    items: finalItems,
    suggestions,
    page,
    hasMore: !isSearching && finalItems.length >= 16,
  };
}

function extractEpisodeNumberFromTitle(title: string): number {
  const m =
    title.match(/(?:episode|ep\.?|part|vol\.?|পর্ব|খণ্ড)\s*[-:#]?\s*(\d{1,3})/i) ||
    title.match(/s\d{1,2}\s*e(\d{1,3})/i);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

function hasExplicitSeriesMarker(title: string): boolean {
  return (
    /(?:episode|ep\.?|season|part|vol\.?|serial|web\s*series|পর্ব|সিজন|খণ্ড)\s*[-:#]?\s*\d*/i.test(title) ||
    /\bs\d{1,2}\s*e\d{1,3}\b/i.test(title)
  );
}

function extractCoreSeriesTokens(title: string): string[] {
  const cleaned = String(title || '')
    .toLowerCase()
    .replace(/(?:episode|ep\.?|season|part|vol\.?|পর্ব|সিজন|খণ্ড)\s*[-:#]?\s*\d+/gi, ' ')
    .replace(/\bs\d{1,2}\s*e\d{1,3}\b/gi, ' ')
    .replace(/\b(?:full|movie|drama|natok|serial|series|bangla|hindi|dubbed|hd|4k|official|latest|new|subbed|eng|sub|anime|cartoon)\b/gi, ' ');
  return cleaned
    .split(/[^a-z0-9\u0980-\u09ff]+/i)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w));
}

function matchesSeriesCoreTitle(baseTitle: string, candidateTitle: string): boolean {
  const baseTokens = extractCoreSeriesTokens(baseTitle);
  if (baseTokens.length === 0) return false;
  const candLow = String(candidateTitle || '').toLowerCase();
  const hitCount = baseTokens.filter((t) => candLow.includes(t)).length;
  const required = baseTokens.length <= 2 ? baseTokens.length : Math.ceil(baseTokens.length * 0.75);
  return hitCount >= required;
}

export async function getMovieDetailWithEpisodes(
  params: {
    id: string;
    title: string;
    source?: MovieCatalogItem['source'];
    region?: Exclude<MovieRegion, 'all' | 'kolkata_bn' | 'hindi_dub'>;
    genre?: Exclude<MovieGenre, 'all'>;
    contentType?: 'movie' | 'drama' | 'series' | 'anime';
    channelTitle?: string;
    thumbnailUrl?: string;
    youtubeId?: string;
    embedUrl?: string;
    videoUrl?: string;
    imdbId?: string;
    tmdbId?: number;
    mode?: MovieHouseMode;
  },
  _deps?: { searchYouTubeWebRich?: SearchYouTubeWebRichFn }
): Promise<MovieDetailResult> {
  const region = normalizeMovieRegion(params.region) === 'all' ? 'hollywood' : (normalizeMovieRegion(params.region) as CanonicalMovieRegion);
  const regionLabel = REGION_LABELS[region] || 'Cinema';
  const defaultGenre: Exclude<MovieGenre, 'all'> = params.genre || 'drama';

  const imdbId =
    params.imdbId ||
    (params.id.startsWith('cine_tt') ? params.id.replace(/^cine_/, '') : undefined);

  if (imdbId && imdbId.startsWith('tt')) {
    const primaryType: 'movie' | 'series' = params.contentType === 'movie' ? 'movie' : 'series';
    const altType: 'movie' | 'series' = primaryType === 'movie' ? 'series' : 'movie';
    let meta = await fetchCinemetaMetaJson(primaryType, imdbId).catch(() => null);
    let resolvedType: 'movie' | 'series' = primaryType;
    if (!meta) {
      meta = await fetchCinemetaMetaJson(altType, imdbId).catch(() => null);
      if (meta) resolvedType = altType;
    }

    const mappedMovie = meta
      ? mapCinemetaRawToItem(meta, resolvedType)
      : null;

    const effectiveMovie: MovieCatalogItem = mappedMovie || {
      id: params.id,
      source: 'cinema',
      region,
      regionLabel,
      genre: defaultGenre,
      genreLabel: GENRE_LABELS[defaultGenre],
      contentType: params.contentType || (resolvedType === 'series' ? 'series' : 'movie'),
      typeLabel: resolvedType === 'series' ? 'Web Series' : 'Movie',
      title: params.title,
      description: `${params.title}`,
      imdbId,
      tmdbId: params.tmdbId,
      thumbnailUrl: params.thumbnailUrl || `https://images.metahub.space/poster/medium/${imdbId}/img`,
      backdropUrl: `https://images.metahub.space/background/medium/${imdbId}/img`,
      streams: [],
      duration: resolvedType === 'series' ? '45 min' : '125 min',
      durationSeconds: 3600,
      channelTitle: regionLabel,
      views: 8500000,
      externalUrl: `https://www.imdb.com/title/${imdbId}/`,
    };

    const resolvedDirect = await Promise.race([
      resolveMovieDirectStream('cinema', effectiveMovie.id, undefined, {
        title: effectiveMovie.title,
        year: effectiveMovie.year,
        region: effectiveMovie.region,
        contentType: effectiveMovie.contentType,
        season: effectiveMovie.contentType !== 'movie' ? 1 : undefined,
        episode: effectiveMovie.contentType !== 'movie' ? 1 : undefined,
      }).catch(() => null),
      new Promise<null>((r) => setTimeout(() => r(null), 5500)),
    ]);

    const fallbackEmbedStreams = buildCinemaServerStreams({
      imdbId,
      tmdbId: effectiveMovie.tmdbId,
      contentType: effectiveMovie.contentType,
      seasonNumber: effectiveMovie.contentType !== 'movie' ? 1 : undefined,
      episodeNumber: effectiveMovie.contentType !== 'movie' ? 1 : undefined,
    });

    if (resolvedDirect?.streams && resolvedDirect.streams.length > 0) {
      const mergedStreams: MovieServerStream[] = [];
      const seenDetailUrls = new Set<string>();
      for (const st of [...resolvedDirect.streams, ...fallbackEmbedStreams]) {
        if (!st.url || seenDetailUrls.has(st.url)) continue;
        seenDetailUrls.add(st.url);
        mergedStreams.push(st);
      }
      effectiveMovie.streams = mergedStreams;
      effectiveMovie.subtitles = resolvedDirect.subtitles;
      effectiveMovie.availableLanguages = resolvedDirect.availableLanguages;
      if (resolvedDirect.hlsUrl) effectiveMovie.videoUrl = resolvedDirect.hlsUrl;
      else if (resolvedDirect.videoUrl) effectiveMovie.videoUrl = resolvedDirect.videoUrl;
      effectiveMovie.embedUrl = mergedStreams[0]?.url;
    } else if (fallbackEmbedStreams.length > 0) {
      effectiveMovie.streams = fallbackEmbedStreams;
      effectiveMovie.embedUrl = fallbackEmbedStreams[0]?.url;
      effectiveMovie.backupEmbedUrls = fallbackEmbedStreams.slice(1).map((s) => s.url);
    }

    const episodes: MovieCatalogItem[] = [];
    const videos: any[] = Array.isArray(meta?.videos) ? meta.videos : [];
    const regularVideos = videos.filter((v) => Number(v?.season || 0) >= 1 && Number(v?.episode || v?.number || 0) >= 1);
    const chosenVideos = regularVideos.length > 0 ? regularVideos : videos;

    for (const v of chosenVideos.slice(0, 120)) {
      const sNum = Math.max(1, Number(v?.season || 1));
      const eNum = Math.max(1, Number(v?.episode || v?.number || 1));
      const epTitle = String(v?.name || v?.title || `Episode ${eNum}`).trim();
      const epStreams = buildCinemaServerStreams({
        imdbId,
        tmdbId: effectiveMovie.tmdbId,
        contentType: effectiveMovie.contentType === 'movie' ? 'series' : effectiveMovie.contentType,
        seasonNumber: sNum,
        episodeNumber: eNum,
      });
      episodes.push({
        id: `cine_${imdbId}_s${sNum}_e${eNum}`,
        source: 'cinema',
        region: effectiveMovie.region,
        regionLabel: effectiveMovie.regionLabel,
        genre: effectiveMovie.genre,
        genreLabel: effectiveMovie.genreLabel,
        contentType: effectiveMovie.contentType === 'movie' ? 'series' : effectiveMovie.contentType,
        typeLabel: `S${sNum} · E${eNum}`,
        title: `${effectiveMovie.title} — S${sNum} E${eNum}: ${epTitle}`,
        description: decodeHtmlEntities(String(v?.overview || v?.description || effectiveMovie.description || '').trim()),
        embedUrl: epStreams[0]?.url,
        backupEmbedUrls: epStreams.slice(1).map((st) => st.url),
        streams: epStreams,
        imdbId,
        tmdbId: effectiveMovie.tmdbId,
        seasonNumber: sNum,
        episodeNumber: eNum,
        thumbnailUrl: String(v?.thumbnail || effectiveMovie.backdropUrl || effectiveMovie.thumbnailUrl),
        backdropUrl: String(v?.thumbnail || effectiveMovie.backdropUrl || effectiveMovie.thumbnailUrl),
        rating: effectiveMovie.rating,
        runtime: effectiveMovie.runtime,
        cast: effectiveMovie.cast,
        director: effectiveMovie.director,
        genres: effectiveMovie.genres,
        duration: effectiveMovie.runtime || '45 min',
        durationSeconds: 2700,
        channelTitle: effectiveMovie.title,
        year: v?.released ? String(v.released).slice(0, 4) : effectiveMovie.year,
        views: 7500000,
        externalUrl: effectiveMovie.externalUrl,
      });
    }

    const relGenre = CINEMA_GENRE_TO_CINEMETA[effectiveMovie.genre] || 'Action';
    const relFeedRaw = await fetchCinemetaCatalogJson(
      `https://v3-cinemeta.strem.io/catalog/${resolvedType}/top/genre=${encodeURIComponent(relGenre)}.json`
    ).catch(() => []);
    const related: MovieCatalogItem[] = [];
    const seenRel = new Set<string>([effectiveMovie.id, `cine_${imdbId}`]);
    for (const r of relFeedRaw) {
      const mapped = mapCinemetaRawToItem(r, resolvedType);
      if (!mapped || seenRel.has(mapped.id)) continue;
      seenRel.add(mapped.id);
      related.push(mapped);
      if (related.length >= 12) break;
    }
    if (related.length < 12) {
      for (const seed of CURATED_MOVIEBOX_SHOWCASE) {
        if (seed.imdbId === imdbId) continue;
        const item = seedEntryToCatalogItem(seed);
        if (seenRel.has(item.id)) continue;
        seenRel.add(item.id);
        related.push(item);
        if (related.length >= 12) break;
      }
    }

    return { movie: effectiveMovie, episodes, related };
  }

  const curatedParent = findCuratedNonYtParent(params.id, params.title);
  const cleanTitle = String(params.title || '')
    .replace(/\b(episode|ep|part|season|full drama|full movie|hd|4k|\|\s*.*)\b.*$/i, '')
    .replace(/পর্ব\s*\d+.*$/i, '')
    .trim();
  const baseQuery = cleanTitle.length >= 3 ? cleanTitle : String(params.title || 'cinema').slice(0, 45);
  const isStandaloneMovie = params.contentType === 'movie' && !hasExplicitSeriesMarker(params.title);
  const canHaveEpisodes =
    params.source !== 'archive' &&
    !isStandaloneMovie &&
    (params.contentType === 'series' || params.contentType === 'drama' || params.contentType === 'anime' || hasExplicitSeriesMarker(params.title));

  const planHint = {
    region,
    regionLabel,
    contentType: (params.contentType === 'movie' ? 'drama' : params.contentType || 'drama') as 'drama' | 'series' | 'anime',
    typeLabel: 'Episode',
    defaultGenre,
  };

  let episodes: MovieCatalogItem[] = [];
  const seenEp = new Set<string>();
  const [epDmRes, epOdyRes] = canHaveEpisodes
    ? await Promise.all([
        searchDailymotionCinema(`${baseQuery} episode`, 1, planHint, true).catch(() => []),
        searchOdyseeCinema(`${baseQuery} episode`, 1, planHint, true).catch(() => []),
      ])
    : [[], []];

  const currentItemStub: MovieCatalogItem = {
    id: params.id,
    source: params.source && params.source !== 'youtube' ? params.source : params.embedUrl ? 'dailymotion' : 'archive',
    region,
    regionLabel,
    genre: defaultGenre,
    genreLabel: GENRE_LABELS[defaultGenre],
    contentType: params.contentType || 'drama',
    typeLabel: params.contentType === 'movie' ? 'Movie' : 'Episode',
    title: params.title,
    description: `${params.title}`,
    embedUrl: params.embedUrl,
    videoUrl: params.videoUrl,
    thumbnailUrl: params.thumbnailUrl || '',
    duration: '45 min',
    durationSeconds: 1800,
    channelTitle: params.channelTitle || regionLabel,
    views: 0,
    externalUrl: '',
  };

  if (canHaveEpisodes) {
    const rawEpisodes: MovieCatalogItem[] = [];
    const seenEpNums = new Set<string>();

    if (curatedParent?.episodes && curatedParent.episodes.length >= 2) {
      for (const epSpec of curatedParent.episodes) {
        const key = `${epSpec.seasonNumber}:${epSpec.episodeNumber}`;
        if (seenEp.has(epSpec.id) || seenEpNums.has(key)) continue;
        seenEp.add(epSpec.id);
        seenEpNums.add(key);
        rawEpisodes.push(curatedEpToCatalogItem(curatedParent, epSpec));
      }
    } else {
      const curEpNum = extractEpisodeNumberFromTitle(params.title);
      if (curEpNum < Number.MAX_SAFE_INTEGER) seenEpNums.add(`1:${curEpNum}`);
      seenEp.add(currentItemStub.id);
      rawEpisodes.push(currentItemStub);
    }

    for (const cand of [...epDmRes, ...epOdyRes]) {
      if (cand.source === 'youtube' || cand.youtubeId || seenEp.has(cand.id)) continue;
      const candEpNum = extractEpisodeNumberFromTitle(cand.title);
      if (candEpNum === Number.MAX_SAFE_INTEGER || !matchesSeriesCoreTitle(params.title, cand.title)) continue;
      const sNum = cand.seasonNumber || 1;
      const key = `${sNum}:${candEpNum}`;
      if (seenEpNums.has(key)) continue;
      seenEpNums.add(key);
      seenEp.add(cand.id);
      rawEpisodes.push({ ...cand, seasonNumber: sNum, episodeNumber: candEpNum });
    }

    if (rawEpisodes.length >= 2) {
      rawEpisodes.sort((a, b) => (a.seasonNumber || 1) - (b.seasonNumber || 1) || (a.episodeNumber || 0) - (b.episodeNumber || 0));
      episodes = rawEpisodes.slice(0, 24);
    }
  }

  const related: MovieCatalogItem[] = CURATED_MOVIEBOX_SHOWCASE.slice(0, 12).map(seedEntryToCatalogItem);
  return { movie: currentItemStub, episodes, related };
}



