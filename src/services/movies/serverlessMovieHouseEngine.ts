/**
 * Isolated Serverless Movie House Engine (মুভি হাউস — MovieBox & Netflix Style)
 *
 * Strictly ZERO YouTube results, trailers, or fallbacks.
 * Works 100% even when Express backend is offline:
 * - Multilingual CORS query translation (Bengali, Hindi, Arabic, Korean, Japanese, etc.)
 * - Cinemeta CORS catalog + Archive.org + Odysee + Dailymotion direct browser playback resolvers
 * - Local persistent showcase & watch/detail cache
 */

import type {
  MovieCatalogItem,
  MovieDetailResult,
  MovieFormatType,
  MovieGenre,
  MovieHouseMode,
  MovieLanguageOption,
  MovieRegion,
  MovieServerStream,
  MovieStoryboardData,
  MovieSubtitleTrack,
} from '../../server/booksAndMoviesEngine';
import { safeStorageSetItem } from '../../utils/safeStorage';
import { resolveCastleCinemaInBrowser } from './castleClientResolver';

const MOVIES_CACHE_KEY = 'ml_domain_movies_cache_v4';
const MOVIE_DETAIL_CACHE_KEY = 'ml_domain_movie_detail_cache_v4';

const CLIENT_PHRASE_MAP: Array<[RegExp, string]> = [
  [/হ্যারি\s*পটার/g, 'Harry Potter'],
  [/তুফান/g, 'Toofan'],
  [/প্রিয়তমা|প্রিয়তমা/g, 'Priyotoma'],
  [/হাওয়া|হাওয়া/g, 'Hawa'],
  [/সুড়ঙ্গ|সুরঙ্গ/g, 'Surongo'],
  [/পরাণ/g, 'Poran'],
  [/দামাল/g, 'Damal'],
  [/অ্যাভেঞ্জার্স/g, 'Avengers'],
  [/স্পাইডার[\s-]*ম্যান/g, 'Spider-Man'],
  [/ব্যাটম্যান/g, 'Batman'],
  [/সুপারম্যান/g, 'Superman'],
  [/অ্যাভাটার/g, 'Avatar'],
  [/টাইটানিক/g, 'Titanic'],
  [/ইনসেপশন/g, 'Inception'],
  [/জওয়ান|জওয়ান/g, 'Jawan'],
  [/পাঠান/g, 'Pathaan'],
  [/পুষ্পা/g, 'Pushpa'],
  [/স্কুইড\s*গেম/g, 'Squid Game'],
  [/সলো\s*লেভেলিং/g, 'Solo Leveling'],
  [/ডেমন\s*স্লেয়ার|ডেমন\s*স্লেয়ার/g, 'Demon Slayer'],
  [/ভৌতিক\s*মুভি|ভুতের\s*মুভি|ভূতের\s*সিনেমা/g, 'Horror movie'],
  [/কমেডি\s*মুভি|হাসির\s*মুভি/g, 'Comedy movie'],
  [/রোমান্টিক\s*মুভি/g, 'Romance movie'],
  [/অ্যাকশন\s*মুভি|একশন\s*মুভি/g, 'Action movie'],
  [/বাংলা\s*নাটক/g, 'Bangla natok'],
  [/বাংলা\s*মুভি/g, 'Bangla movie'],
  [/হিন্দি\s*মুভি/g, 'Hindi movie'],
  [/কোরিয়ান\s*ড্রামা|কোরিয়ান\s*ড্রামা/g, 'Korean drama'],
  [/অ্যানিমে/g, 'anime'],
  [/কার্টুন/g, 'cartoon'],
];

const clientQueryTranslationCache = new Map<string, string>();

async function translateMovieQueryClientFallback(rawQuery: string): Promise<string> {
  let q = String(rawQuery || '').trim();
  if (!q) return '';
  for (const [re, rep] of CLIENT_PHRASE_MAP) {
    q = q.replace(re, rep);
  }
  const hasNonLatin = /[^\u0000-\u024F\s\d.,!?'"():\-_/+&]/.test(q);
  if (!hasNonLatin) return q.trim();

  const cached = clientQueryTranslationCache.get(q);
  if (cached) return cached;

  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(q)}`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (res.ok) {
      const json: any = await res.json().catch(() => null);
      const translated = Array.isArray(json?.[0])
        ? json[0].map((seg: any) => String(seg?.[0] || '')).join('').trim()
        : '';
      if (translated && translated.length >= 2) {
        if (clientQueryTranslationCache.size > 300) clientQueryTranslationCache.clear();
        clientQueryTranslationCache.set(q, translated);
        return translated;
      }
    }
  } catch {
    // keep partially mapped query
  }
  return q.trim();
}

function buildClientStreams(params: {
  imdbId?: string;
  tmdbId?: number;
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  seasonNumber?: number;
  episodeNumber?: number;
}): MovieServerStream[] {
  const streams: MovieServerStream[] = [];
  const isSeries = params.contentType !== 'movie';
  const s = Math.max(1, Number(params.seasonNumber) || 1);
  const e = Math.max(1, Number(params.episodeNumber) || 1);
  const tmdb = params.tmdbId && Number(params.tmdbId) > 0 ? Number(params.tmdbId) : undefined;
  const imdb = params.imdbId && /^tt\d+$/i.test(params.imdbId) ? params.imdbId : undefined;

  if (tmdb) {
    if (isSeries) {
      streams.push(
        { name: 'VidFast HD', label: 'Fast Cloud', quality: '1080p', type: 'embed', url: `https://vidfast.pro/tv/${tmdb}/${s}/${e}?autoPlay=true` },
        { name: 'VidLink Pro', label: 'Multi Audio', quality: '1080p', type: 'embed', url: `https://vidlink.pro/tv/${tmdb}/${s}/${e}?autoplay=true` },
        { name: 'VidNest HD', label: 'Backup Server', quality: 'HD', type: 'embed', url: `https://vidnest.fun/tv/${tmdb}/${s}/${e}` },
        { name: 'CinemaOS', label: 'Cloud Player', quality: 'HD', type: 'embed', url: `https://cinemaos.tech/player/${tmdb}/${s}/${e}` },
        { name: 'Mapple TV', label: 'Stream Mirror', quality: 'HD', type: 'embed', url: `https://mapple.uk/watch/tv/${tmdb}-${s}-${e}` },
        { name: 'PrimeSrc', label: 'Backup HD', quality: 'HD', type: 'embed', url: `https://primesrc.me/embed/tv?tmdb=${tmdb}&season=${s}&episode=${e}` }
      );
    } else {
      streams.push(
        { name: 'VidFast HD', label: 'Fast Cloud', quality: '1080p', type: 'embed', url: `https://vidfast.pro/movie/${tmdb}?autoPlay=true` },
        { name: 'VidLink Pro', label: 'Multi Audio', quality: '1080p', type: 'embed', url: `https://vidlink.pro/movie/${tmdb}?autoplay=true&title=true` },
        { name: 'VidNest HD', label: 'Backup Server', quality: 'HD', type: 'embed', url: `https://vidnest.fun/movie/${tmdb}` },
        { name: 'CinemaOS', label: 'Cloud Player', quality: 'HD', type: 'embed', url: `https://cinemaos.tech/player/${tmdb}` },
        { name: 'Mapple TV', label: 'Stream Mirror', quality: 'HD', type: 'embed', url: `https://mapple.uk/watch/movie/${tmdb}` },
        { name: 'PrimeSrc', label: 'Backup HD', quality: 'HD', type: 'embed', url: `https://primesrc.me/embed/movie?tmdb=${tmdb}` }
      );
    }
  }
  if (imdb) {
    if (isSeries) {
      streams.push({ name: 'VidSrc HD', label: 'Global Mirror', quality: 'HD', type: 'embed', url: `https://vidsrc-embed.su/embed/tv?imdb=${imdb}&season=${s}&episode=${e}` });
    } else {
      streams.push({ name: 'VidSrc HD', label: 'Global Mirror', quality: 'HD', type: 'embed', url: `https://vidsrc-embed.su/embed/movie?imdb=${imdb}` });
    }
  }
  return streams;
}

const CURATED_MOVIEBOX_FALLBACK: MovieCatalogItem[] = [
  {
    id: 'cine_tt30415138',
    source: 'cinema',
    region: 'bangla_bd',
    regionLabel: 'Bangladesh',
    genre: 'action',
    genreLabel: 'Action',
    contentType: 'movie',
    typeLabel: 'Movie',
    title: 'Toofan',
    description: 'A notorious gangster rises to rule the underworld in a stylized high-octane Bangla action blockbuster.',
    imdbId: 'tt30415138',
    tmdbId: 1216385,
    thumbnailUrl: 'https://images.metahub.space/poster/medium/tt30415138/img',
    backdropUrl: 'https://images.metahub.space/background/medium/tt30415138/img',
    rating: '7.5',
    runtime: '140 min',
    year: '2024',
    duration: '140 min',
    durationSeconds: 8400,
    channelTitle: 'Bangladesh',
    views: 9500000,
    externalUrl: 'https://www.imdb.com/title/tt30415138/',
    streams: buildClientStreams({ imdbId: 'tt30415138', tmdbId: 1216385, contentType: 'movie' }),
    embedUrl: buildClientStreams({ imdbId: 'tt30415138', tmdbId: 1216385, contentType: 'movie' })[0]?.url,
  },
  {
    id: 'cine_tt15354916',
    source: 'cinema',
    region: 'india',
    regionLabel: 'India',
    genre: 'action',
    genreLabel: 'Action',
    contentType: 'movie',
    typeLabel: 'Movie',
    title: 'Jawan',
    description: 'A prison warden leads a vigilante squad to rectify systemic corruption while confronting his own past.',
    imdbId: 'tt15354916',
    tmdbId: 872906,
    thumbnailUrl: 'https://images.metahub.space/poster/medium/tt15354916/img',
    backdropUrl: 'https://images.metahub.space/background/medium/tt15354916/img',
    rating: '7.0',
    runtime: '169 min',
    year: '2023',
    duration: '169 min',
    durationSeconds: 10140,
    channelTitle: 'India',
    views: 9400000,
    externalUrl: 'https://www.imdb.com/title/tt15354916/',
    streams: buildClientStreams({ imdbId: 'tt15354916', tmdbId: 872906, contentType: 'movie' }),
    embedUrl: buildClientStreams({ imdbId: 'tt15354916', tmdbId: 872906, contentType: 'movie' })[0]?.url,
  },
  {
    id: 'cine_tt1375666',
    source: 'cinema',
    region: 'hollywood',
    regionLabel: 'Hollywood',
    genre: 'scifi',
    genreLabel: 'Sci-Fi',
    contentType: 'movie',
    typeLabel: 'Movie',
    title: 'Inception',
    description: 'A master thief enters people’s dreams to steal secrets and faces one final impossible job.',
    imdbId: 'tt1375666',
    tmdbId: 27205,
    thumbnailUrl: 'https://images.metahub.space/poster/medium/tt1375666/img',
    backdropUrl: 'https://images.metahub.space/background/medium/tt1375666/img',
    rating: '8.8',
    runtime: '148 min',
    year: '2010',
    duration: '148 min',
    durationSeconds: 8880,
    channelTitle: 'Hollywood',
    views: 9800000,
    externalUrl: 'https://www.imdb.com/title/tt1375666/',
    streams: buildClientStreams({ imdbId: 'tt1375666', tmdbId: 27205, contentType: 'movie' }),
    embedUrl: buildClientStreams({ imdbId: 'tt1375666', tmdbId: 27205, contentType: 'movie' })[0]?.url,
  },
  {
    id: 'cine_tt10919420',
    source: 'cinema',
    region: 'korea',
    regionLabel: 'Korea',
    genre: 'thriller',
    genreLabel: 'Thriller',
    contentType: 'series',
    typeLabel: 'Web Series',
    title: 'Squid Game',
    description: 'Hundreds of cash-strapped players accept a deadly invitation to compete in childhood games.',
    imdbId: 'tt10919420',
    tmdbId: 93405,
    seasonNumber: 1,
    episodeNumber: 1,
    thumbnailUrl: 'https://images.metahub.space/poster/medium/tt10919420/img',
    backdropUrl: 'https://images.metahub.space/background/medium/tt10919420/img',
    rating: '8.0',
    runtime: '54 min',
    year: '2021',
    duration: '54 min',
    durationSeconds: 3240,
    channelTitle: 'Korea',
    views: 9600000,
    externalUrl: 'https://www.imdb.com/title/tt10919420/',
    streams: buildClientStreams({ imdbId: 'tt10919420', tmdbId: 93405, contentType: 'series', seasonNumber: 1, episodeNumber: 1 }),
    embedUrl: buildClientStreams({ imdbId: 'tt10919420', tmdbId: 93405, contentType: 'series', seasonNumber: 1, episodeNumber: 1 })[0]?.url,
  },
  {
    id: 'cine_tt21209876',
    source: 'cinema',
    region: 'japan',
    regionLabel: 'Japan',
    genre: 'cartoon',
    genreLabel: 'Animation',
    contentType: 'anime',
    typeLabel: 'Anime & Cartoon',
    title: 'Solo Leveling',
    description: 'In a world of dungeon gates, the weakest hunter gains a mysterious system that lets him level up alone.',
    imdbId: 'tt21209876',
    tmdbId: 127532,
    seasonNumber: 1,
    episodeNumber: 1,
    thumbnailUrl: 'https://images.metahub.space/poster/medium/tt21209876/img',
    backdropUrl: 'https://images.metahub.space/background/medium/tt21209876/img',
    rating: '8.3',
    runtime: '24 min',
    year: '2024',
    duration: '24 min',
    durationSeconds: 1440,
    channelTitle: 'Japan',
    views: 9400000,
    externalUrl: 'https://www.imdb.com/title/tt21209876/',
    streams: buildClientStreams({ imdbId: 'tt21209876', tmdbId: 127532, contentType: 'anime', seasonNumber: 1, episodeNumber: 1 }),
    embedUrl: buildClientStreams({ imdbId: 'tt21209876', tmdbId: 127532, contentType: 'anime', seasonNumber: 1, episodeNumber: 1 })[0]?.url,
  },
];

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    safeStorageSetItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota
  }
}

function mapCinemetaBrowserMeta(raw: any, forcedType: 'movie' | 'series'): MovieCatalogItem | null {
  const imdbId = String(raw?.imdb_id || raw?.id || '').trim();
  const title = String(raw?.name || '').trim();
  if (!imdbId.startsWith('tt') || !title) return null;
  const isSeries = forcedType === 'series';
  const tmdbId = Number(raw?.moviedb_id || 0) || undefined;
  const contentType: MovieCatalogItem['contentType'] = isSeries ? 'series' : 'movie';
  const streams = buildClientStreams({
    imdbId,
    tmdbId,
    contentType,
    seasonNumber: isSeries ? 1 : undefined,
    episodeNumber: isSeries ? 1 : undefined,
  });
  return {
    id: `cine_${imdbId}`,
    source: 'cinema',
    region: 'hollywood',
    regionLabel: 'Cinema',
    genre: 'drama',
    genreLabel: 'Drama',
    contentType,
    typeLabel: isSeries ? 'Web Series' : 'Movie',
    title,
    description: String(raw?.description || title),
    imdbId,
    tmdbId,
    seasonNumber: isSeries ? 1 : undefined,
    episodeNumber: isSeries ? 1 : undefined,
    thumbnailUrl: String(raw?.poster || `https://images.metahub.space/poster/medium/${imdbId}/img`).replace('/poster/small/', '/poster/medium/'),
    backdropUrl: String(raw?.background || `https://images.metahub.space/background/medium/${imdbId}/img`),
    rating: raw?.imdbRating ? String(raw.imdbRating) : undefined,
    runtime: String(raw?.runtime || (isSeries ? '45 min' : '120 min')),
    cast: Array.isArray(raw?.cast) ? raw.cast.slice(0, 6) : undefined,
    director: Array.isArray(raw?.director) ? raw.director.slice(0, 3) : undefined,
    genres: Array.isArray(raw?.genres) ? raw.genres.slice(0, 4) : undefined,
    streams,
    embedUrl: streams[0]?.url,
    backupEmbedUrls: streams.slice(1).map((s) => s.url),
    duration: String(raw?.runtime || (isSeries ? '45 min' : '120 min')),
    durationSeconds: isSeries ? 2700 : 7200,
    channelTitle: 'Movie House',
    year: raw?.year ? String(raw.year) : undefined,
    views: 8500000,
    externalUrl: `https://www.imdb.com/title/${imdbId}/`,
  };
}

function cleanLookupPhrase(raw: string): string {
  return String(raw || '')
    .replace(/\s*—\s*S\d+\s*E\d+.*$/i, '')
    .replace(/\s*\(\d{4}\)\s*$/i, '')
    .replace(/[:\-–—_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleMatchesLoosely(candidateTitle: string, query: string): boolean {
  const tokens = cleanLookupPhrase(query)
    .toLowerCase()
    .split(' ')
    .filter((w) => w.length >= 3);
  if (tokens.length === 0) return true;
  const low = String(candidateTitle || '').toLowerCase();
  const hits = tokens.filter((t) => low.includes(t)).length;
  return hits >= Math.max(1, Math.floor(tokens.length * 0.5));
}

async function resolveBrowserArchiveMp4(queryTitle: string): Promise<MovieServerStream[]> {
  try {
    const qUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `(${queryTitle}) AND mediatype:movies AND format:"h.264"`
    )}&fl[]=identifier,title&sort[]=downloads+desc&rows=5&output=json`;
    const res = await fetch(qUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return [];
    const data = await res.json();
    const docs: any[] = Array.isArray(data?.response?.docs) ? data.response.docs : [];
    const out: MovieServerStream[] = [];
    for (const d of docs.slice(0, 3)) {
      const id = String(d?.identifier || '').trim();
      const t = Array.isArray(d?.title) ? String(d.title[0] || id) : String(d?.title || id);
      if (!id || !titleMatchesLoosely(t, queryTitle)) continue;
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}/files`, {
        signal: AbortSignal.timeout(4500),
      }).catch(() => null);
      if (!metaRes?.ok) continue;
      const metaJson = await metaRes.json().catch(() => null);
      const files: any[] = Array.isArray(metaJson?.result) ? metaJson.result : [];
      const mp4 =
        files.find(
          (f) =>
            typeof f?.name === 'string' &&
            f.name.toLowerCase().endsWith('.mp4') &&
            !f.name.toLowerCase().includes('512kb') &&
            Number(f?.size || 0) > 8_000_000
        ) ||
        files.find((f) => typeof f?.name === 'string' && f.name.toLowerCase().endsWith('.mp4'));
      if (mp4?.name) {
        const mp4Url = `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(String(mp4.name)).replace(/%2F/g, '/')}`;
        out.push({
          name: `Archive ${out.length + 1}`,
          label: 'Direct Archive HD',
          quality: 'HD',
          type: 'direct',
          url: mp4Url,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function resolveBrowserOdyseeEmbeds(queryTitle: string): Promise<MovieServerStream[]> {
  try {
    const res = await fetch(
      `https://lighthouse.lbry.com/search?s=${encodeURIComponent(queryTitle)}&size=6&nsfw=false&mediaType=video`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return [];
    const hits: any[] = await res.json().catch(() => []);
    if (!Array.isArray(hits)) return [];
    const out: MovieServerStream[] = [];
    for (const h of hits) {
      const claimId = String(h?.claimId || '').trim();
      const name = String(h?.name || '').trim();
      const title = String(h?.title || name).trim();
      if (!claimId || !name || !titleMatchesLoosely(title, queryTitle)) continue;
      if (/\b(trailer|teaser|short|review|react)\b/i.test(title)) continue;
      out.push({
        name: `Odysee ${out.length + 1}`,
        label: 'Odysee Cloud HD',
        quality: 'HD',
        type: 'embed',
        url: `https://odysee.com/$/embed/${encodeURIComponent(name)}/${encodeURIComponent(claimId)}?autoplay=1`,
      });
      if (out.length >= 2) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function resolveBrowserDailymotionEmbeds(queryTitle: string): Promise<MovieServerStream[]> {
  try {
    const res = await fetch(
      `https://api.dailymotion.com/videos?search=${encodeURIComponent(`${queryTitle} full movie`)}&fields=id,title,duration&sort=relevance&limit=8`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    const list: any[] = Array.isArray(data?.list) ? data.list : [];
    const out: MovieServerStream[] = [];
    for (const v of list) {
      const id = String(v?.id || '').trim();
      const title = String(v?.title || '').trim();
      const dur = Number(v?.duration || 0);
      if (!id || dur < 300 || !titleMatchesLoosely(title, queryTitle)) continue;
      if (/\b(trailer|teaser|promo|status|shorts|reaction)\b/i.test(title)) continue;
      out.push({
        name: `Cloud ${out.length + 1}`,
        label: 'Cloud Mirror HD',
        quality: 'HD',
        type: 'embed',
        url: `https://www.dailymotion.com/embed/video/${encodeURIComponent(id)}?autoplay=1&mute=0&ui-logo=0&queue-enable=false&sharing-enable=false&endscreen-enable=false`,
      });
      if (out.length >= 2) break;
    }
    return out;
  } catch {
    return [];
  }
}

let movieResolveBackoffUntil = 0;

export const serverlessMovieHouseEngine = {
  mirrorCatalog(
    params: {
      mode?: MovieHouseMode;
      region?: MovieRegion;
      type?: MovieFormatType | 'song';
      genre?: MovieGenre;
      q?: string;
    },
    result: { items: MovieCatalogItem[]; suggestions: MovieCatalogItem[]; page: number; hasMore: boolean }
  ): void {
    const filteredItems = (result.items || []).filter((m) => m.source !== 'youtube' && !m.youtubeId);
    if (filteredItems.length === 0) return;
    const store = readJson<Record<string, MovieCatalogItem[]>>(MOVIES_CACHE_KEY, {});
    const key = `cinema:${params.region || 'all'}:${params.type || 'all'}:${params.genre || 'all'}:${(params.q || '').trim().toLowerCase()}`;
    store[key] = filteredItems.slice(0, 60);
    const poolKey = 'cinema:all:all:all:';
    store[poolKey] = [...filteredItems, ...(store[poolKey] || [])]
      .filter((m, i, arr) => arr.findIndex((x) => x.id === m.id) === i)
      .slice(0, 90);
    const keys = Object.keys(store);
    if (keys.length > 16) {
      for (const oldKey of keys.slice(0, keys.length - 16)) {
        if (oldKey !== poolKey) delete store[oldKey];
      }
    }
    writeJson(MOVIES_CACHE_KEY, store);
  },

  mirrorDetail(id: string, detail: MovieDetailResult): void {
    if (!id) return;
    const store = readJson<Record<string, MovieDetailResult>>(MOVIE_DETAIL_CACHE_KEY, {});
    store[id] = {
      movie: detail.movie,
      episodes: (detail.episodes || []).filter((e) => e.source !== 'youtube' && !e.youtubeId).slice(0, 40),
      related: (detail.related || []).filter((r) => r.source !== 'youtube' && !r.youtubeId).slice(0, 12),
    };
    const keys = Object.keys(store);
    if (keys.length > 20) {
      for (const oldKey of keys.slice(0, keys.length - 20)) delete store[oldKey];
    }
    writeJson(MOVIE_DETAIL_CACHE_KEY, store);
  },

  async getCatalogServerless(params: {
    region?: MovieRegion;
    type?: MovieFormatType | 'song';
    genre?: MovieGenre;
    q?: string;
    page?: number;
    mode?: MovieHouseMode;
  }): Promise<{ items: MovieCatalogItem[]; suggestions: MovieCatalogItem[]; page: number; hasMore: boolean }> {
    const rawQ = String(params.q || '').trim();
    const q = rawQ ? await translateMovieQueryClientFallback(rawQ) : '';
    const page = Math.max(1, Number(params.page || 1));

    const remoteItems: MovieCatalogItem[] = [];
    const seen = new Set<string>();

    // Query Cinemeta directly (CORS-enabled) so even serverless Movie House searches ANY movie/series!
    try {
      const mUrl = q
        ? `https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(q)}.json`
        : `https://v3-cinemeta.strem.io/catalog/movie/top.json`;
      const sUrl = q
        ? `https://v3-cinemeta.strem.io/catalog/series/top/search=${encodeURIComponent(q)}.json`
        : `https://v3-cinemeta.strem.io/catalog/series/top.json`;
      const [mRes, sRes] = await Promise.all([fetch(mUrl), fetch(sUrl)]);
      const [mJson, sJson] = await Promise.all([
        mRes.ok ? mRes.json() : { metas: [] },
        sRes.ok ? sRes.json() : { metas: [] },
      ]);
      const mList = Array.isArray(mJson?.metas) ? mJson.metas : [];
      const sList = Array.isArray(sJson?.metas) ? sJson.metas : [];
      const max = Math.max(mList.length, sList.length);
      for (let i = 0; i < max; i++) {
        if (mList[i]) {
          const item = mapCinemetaBrowserMeta(mList[i], 'movie');
          if (item && !seen.has(item.id)) {
            seen.add(item.id);
            remoteItems.push(item);
          }
        }
        if (sList[i]) {
          const item = mapCinemetaBrowserMeta(sList[i], 'series');
          if (item && !seen.has(item.id)) {
            seen.add(item.id);
            remoteItems.push(item);
          }
        }
      }
    } catch {
      // Fall back cleanly to local cached + curated MovieBox showcase
    }

    const store = readJson<Record<string, MovieCatalogItem[]>>(MOVIES_CACHE_KEY, {});
    const cached = store['cinema:all:all:all:'] || [];
    const qLower = q.toLowerCase();
    const combined = [...remoteItems, ...CURATED_MOVIEBOX_FALLBACK, ...cached]
      .filter((m) => m.source !== 'youtube' && !m.youtubeId)
      .filter((m) => !qLower || `${m.title} ${m.description}`.toLowerCase().includes(qLower) || remoteItems.some((r) => r.id === m.id))
      .filter((m, i, arr) => arr.findIndex((x) => x.id === m.id) === i);

    return {
      items: combined.slice(0, 60),
      suggestions: combined.slice(0, 12),
      page,
      hasMore: !q && combined.length >= 12,
    };
  },

  async getDetailServerless(params: {
    id: string;
    title?: string;
    imdbId?: string;
    tmdbId?: number;
    contentType?: 'movie' | 'drama' | 'series' | 'anime';
    source?: MovieCatalogItem['source'];
    mode?: MovieHouseMode;
  }): Promise<MovieDetailResult> {
    const detailStore = readJson<Record<string, MovieDetailResult>>(MOVIE_DETAIL_CACHE_KEY, {});
    const hit = detailStore[params.id];
    if (hit) {
      return {
        movie: hit.movie,
        episodes: (hit.episodes || []).filter((e) => e.source !== 'youtube' && !e.youtubeId),
        related: (hit.related || []).filter((r) => r.source !== 'youtube' && !r.youtubeId),
      };
    }

    const imdbId = params.imdbId || (params.id.startsWith('cine_tt') ? params.id.replace(/^cine_/, '') : '');
    if (imdbId.startsWith('tt')) {
      try {
        const type = params.contentType === 'movie' ? 'movie' : 'series';
        const res = await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${encodeURIComponent(imdbId)}.json`);
        if (res.ok) {
          const j = await res.json();
          const meta = j?.meta;
          if (meta) {
            const mapped = mapCinemetaBrowserMeta(meta, type);
            const tmdb = Number(meta?.moviedb_id || params.tmdbId || 0) || undefined;
            const episodes: MovieCatalogItem[] = (Array.isArray(meta?.videos) ? meta.videos : [])
              .filter((v: any) => Number(v?.season || 0) >= 1)
              .slice(0, 60)
              .map((v: any): MovieCatalogItem => {
                const sNum = Number(v.season || 1);
                const eNum = Number(v.episode || v.number || 1);
                const streams = buildClientStreams({ imdbId, tmdbId: tmdb, contentType: 'series', seasonNumber: sNum, episodeNumber: eNum });
                return {
                  id: `cine_${imdbId}_s${sNum}_e${eNum}`,
                  source: 'cinema',
                  region: 'hollywood',
                  regionLabel: 'Cinema',
                  genre: 'drama',
                  genreLabel: 'Drama',
                  contentType: 'series',
                  typeLabel: `S${sNum} · E${eNum}`,
                  title: `${meta.name} — S${sNum} E${eNum}: ${v.name || `Episode ${eNum}`}`,
                  description: String(v.overview || meta.description || ''),
                  imdbId,
                  tmdbId: tmdb,
                  seasonNumber: sNum,
                  episodeNumber: eNum,
                  thumbnailUrl: String(v.thumbnail || mapped?.backdropUrl || ''),
                  backdropUrl: String(v.thumbnail || mapped?.backdropUrl || ''),
                  streams,
                  embedUrl: streams[0]?.url,
                  duration: String(meta.runtime || '45 min'),
                  durationSeconds: 2700,
                  channelTitle: String(meta.name || 'Movie House'),
                  views: 7500000,
                  externalUrl: `https://www.imdb.com/title/${imdbId}/`,
                };
              });
            return {
              movie: mapped || undefined,
              episodes,
              related: CURATED_MOVIEBOX_FALLBACK.filter((m) => m.id !== params.id).slice(0, 8),
            };
          }
        }
      } catch {
        // Fallback below
      }
    }

    return {
      episodes: [],
      related: CURATED_MOVIEBOX_FALLBACK.filter((m) => m.id !== params.id).slice(0, 8),
    };
  },

  async resolveClientBackupStreams(
    source: string,
    id: string,
    embedUrl?: string,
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
    hlsUrl?: string | null;
    videoUrl?: string | null;
    streams?: MovieServerStream[];
    subtitles?: MovieSubtitleTrack[];
    availableLanguages?: MovieLanguageOption[];
    storyboard?: MovieStoryboardData;
  } | null> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (embedUrl) {
        return {
          streams: [{ name: 'Server 1', label: 'Cloud Mirror', quality: 'HD', type: 'embed', url: embedUrl }],
        };
      }
      return null;
    }

    const rawTitle = String(meta?.title || '').trim();
    const translated = rawTitle ? await translateMovieQueryClientFallback(rawTitle) : '';
    const cleanTitle = cleanLookupPhrase(translated || rawTitle);

    // 1. Primary Direct Stream: Browser-side Castle Cinema resolver (multi-language + subtitles + direct MP4/HLS)
    if (cleanTitle.length >= 2) {
      const castleBrowserRes = await resolveCastleCinemaInBrowser({
        title: cleanTitle,
        year: meta?.year,
        region: meta?.region,
        contentType: meta?.contentType,
        season: meta?.season,
        episode: meta?.episode,
        lang: meta?.lang,
      }).catch(() => null);
      if (castleBrowserRes && castleBrowserRes.streams.length > 0) {
        return castleBrowserRes;
      }
    }

    const collected: MovieServerStream[] = [];
    const seenUrls = new Set<string>();
    const pushUnique = (st: MovieServerStream) => {
      if (!st.url || seenUrls.has(st.url)) return;
      seenUrls.add(st.url);
      collected.push(st);
    };

    if (source === 'archive') {
      const arcId = String(id || '').replace(/^arch?_mov_/, '');
      if (arcId) {
        try {
          const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(arcId)}/files`, {
            signal: AbortSignal.timeout(4500),
          });
          if (metaRes.ok) {
            const metaJson = await metaRes.json();
            const files: any[] = Array.isArray(metaJson?.result) ? metaJson.result : [];
            const mp4 = files.find((f) => typeof f?.name === 'string' && f.name.toLowerCase().endsWith('.mp4'));
            if (mp4?.name) {
              const mp4Url = `https://archive.org/download/${encodeURIComponent(arcId)}/${encodeURIComponent(String(mp4.name)).replace(/%2F/g, '/')}`;
              pushUnique({ name: 'Direct HD', label: 'Archive MP4', quality: 'HD', type: 'direct', url: mp4Url });
            }
          }
        } catch {
          // ignore
        }
      }
    }

    if (embedUrl && !/youtube\.com|youtu\.be|youtube-nocookie\.com/i.test(embedUrl)) {
      pushUnique({ name: `Server ${collected.length + 1}`, label: 'Cloud Mirror', quality: 'HD', type: 'embed', url: embedUrl });
    }

    const imdbMatch = String(id || '').match(/tt\d{5,10}/i);
    if (imdbMatch) {
      const clientBackups = buildClientStreams({
        imdbId: imdbMatch[0],
        contentType: (meta?.contentType === 'series' || meta?.contentType === 'drama' || meta?.contentType === 'anime' ? meta.contentType : 'movie'),
        seasonNumber: meta?.season,
        episodeNumber: meta?.episode,
      });
      for (const cb of clientBackups) pushUnique(cb);
    } else if (cleanTitle.length >= 2) {
      const seasonHint = meta?.season && meta?.episode ? `${cleanTitle} S${meta.season} E${meta.episode}` : cleanTitle;
      const [archStreams, odyStreams, dmStreams] = await Promise.all([
        resolveBrowserArchiveMp4(cleanTitle),
        resolveBrowserOdyseeEmbeds(seasonHint),
        resolveBrowserDailymotionEmbeds(seasonHint),
      ]);
      for (const s of [...archStreams, ...odyStreams, ...dmStreams]) {
        pushUnique(s);
      }
    }

    if (collected.length === 0) return null;
    const directFirst = collected.find((s) => s.type === 'direct' || s.type === 'hls');
    return {
      hlsUrl: directFirst?.type === 'hls' ? directFirst.url : null,
      videoUrl: directFirst?.type === 'direct' ? directFirst.url : null,
      streams: collected.map((s, idx) => ({
        ...s,
        name: s.name || (idx === 0 && (s.type === 'direct' || s.type === 'hls') ? 'Direct HD' : `Server ${idx + 1}`),
      })),
    };
  },

  async resolveStreamServerless(
    source: string,
    id: string,
    embedUrl?: string,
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
    hlsUrl?: string | null;
    videoUrl?: string | null;
    streams?: MovieServerStream[];
    subtitles?: MovieSubtitleTrack[];
    availableLanguages?: MovieLanguageOption[];
    storyboard?: MovieStoryboardData;
  } | null> {
    if (
      source === 'odysee' ||
      source === 'cinema' ||
      source === 'archive' ||
      source === 'dailymotion' ||
      source === 'rutube' ||
      source === 'peertube'
    ) {
      if (Date.now() >= movieResolveBackoffUntil && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        try {
          const qs = new URLSearchParams({ source, id });
          if (embedUrl) qs.set('embedUrl', embedUrl);
          if (meta?.title) qs.set('title', meta.title);
          if (meta?.year) qs.set('year', meta.year);
          if (meta?.region) qs.set('region', meta.region);
          if (meta?.contentType) qs.set('contentType', meta.contentType);
          if (meta?.season) qs.set('season', String(meta.season));
          if (meta?.episode) qs.set('episode', String(meta.episode));
          if (meta?.lang) qs.set('lang', meta.lang);
          const controller = new AbortController();
          const t = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 8000) : null;
          try {
            const res = await fetch(`/api/movies/resolve-stream?${qs.toString()}`, {
              credentials: 'include',
              signal: controller.signal,
            });
            const contentType = res.headers.get('content-type') || '';
            if (res.ok && contentType.includes('application/json')) {
              const data = await res.json();
              if (data?.videoUrl || data?.hlsUrl || (Array.isArray(data?.streams) && data.streams.length > 0)) {
                return data;
              }
            } else if (res.status === 404 || res.status >= 500 || contentType.includes('text/html')) {
              movieResolveBackoffUntil = Date.now() + 30_000;
            }
          } finally {
            if (t !== null && typeof window !== 'undefined') window.clearTimeout(t);
          }
        } catch {
          movieResolveBackoffUntil = Date.now() + 30_000;
        }
      }

      // Direct browser backup (works 100% when backend is off or unindexed!)
      return this.resolveClientBackupStreams(source, id, embedUrl, meta);
    }
    return null;
  },
};
