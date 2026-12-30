/**
 * Isolated Serverless Movie House Engine (মুভি হাউস — MovieBox & Netflix Style)
 *
 * Strictly ZERO YouTube results, trailers, or fallbacks.
 * Uses Cinemeta CORS catalog + IMDb/TMDB multi-server cinema streams + local curated showcase.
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

const MOVIES_CACHE_KEY = 'ml_domain_movies_cache_v4';
const MOVIE_DETAIL_CACHE_KEY = 'ml_domain_movie_detail_cache_v4';

function buildClientStreams(_params: {
  imdbId?: string;
  tmdbId?: number;
  contentType: 'movie' | 'drama' | 'series' | 'anime';
  seasonNumber?: number;
  episodeNumber?: number;
}): MovieServerStream[] {
  return [];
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
    const q = String(params.q || '').trim();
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
    const combined = [...remoteItems, ...CURATED_MOVIEBOX_FALLBACK, ...cached]
      .filter((m) => m.source !== 'youtube' && !m.youtubeId)
      .filter((m) => !q || `${m.title} ${m.description}`.toLowerCase().includes(q.toLowerCase()))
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
    if (source === 'odysee' || source === 'cinema' || source === 'archive') {
      if (Date.now() < movieResolveBackoffUntil) return null;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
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
          if (res.ok) {
            const data = await res.json();
            if (data?.videoUrl || data?.hlsUrl || (Array.isArray(data?.streams) && data.streams.length > 0)) {
              return data;
            }
          } else if (res.status === 404 || res.status >= 500) {
            movieResolveBackoffUntil = Date.now() + 30_000;
          }
        } finally {
          if (t !== null && typeof window !== 'undefined') window.clearTimeout(t);
        }
      } catch {
        movieResolveBackoffUntil = Date.now() + 30_000;
      }
    }
    return null;
  },
};
