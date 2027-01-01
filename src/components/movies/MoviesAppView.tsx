import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Film,
  Heart,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Play,
  Reply,
  RotateCw,
  Search,
  Send,
  Server,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  api,
  type MovieCatalogItem,
  type MovieDetailResult,
  type MovieFormatType,
  type MovieGenre,
  type MovieLanguageOption,
  type MovieRegion,
  type MovieServerStream,
  type MovieStoryboardData,
  type MovieSubtitleTrack,
} from '../../api';
import type { PostComment, ReactionType, UserProfile } from '../../types';
import { useBackHandler, useHorizontalSwipeDismiss } from '../../hooks/useBackNavigation';
import { useFirebase } from '../../contexts/FirebaseContext';
import {
  addFirestoreMovieComment,
  fetchFirestoreMovieCommentsOnce,
  fetchFirestoreMovieState,
  toggleFirestoreMovieLike,
} from '../../services/firebase/firebaseMoviesService';
import { serverlessMovieHouseEngine } from '../../services/movies/serverlessMovieHouseEngine';
import { resolveCastleCinemaInBrowser } from '../../services/movies/castleClientResolver';
import {
  hasExplicitMenuLanguagePreference,
  queueTranslation,
  useTranslationPrefs,
} from '../../services/translationService';
import { FIRE_REACTIONS } from '../../data/fireEmojiCatalog';
import {
  BoostIcon,
  FireLikeIcon,
  TalkIcon,
  VaultIcon,
} from '../fire/MotherlandIcons';
import { CinemaProPlayer, type CinemaLanguageOption } from './CinemaProPlayer';

interface MoviesAppViewProps {
  onBack: () => void;
  currentUser?: UserProfile | null;
  onOpenAuth?: () => void;
}

const WATCHLIST_STORAGE_KEY = 'motherland_movie_house_watchlist_v2';
const PROGRESS_STORAGE_KEY = 'motherland_movie_progress_v1';

interface SavedMovieProgress {
  movie: MovieCatalogItem;
  seconds: number;
  duration: number;
  updatedAt: number;
}

const COUNTRY_OPTIONS: Array<{ key: MovieRegion; label: string }> = [
  { key: 'all', label: 'All Countries' },
  { key: 'bangla_bd', label: 'Bangladesh' },
  { key: 'india', label: 'India' },
  { key: 'hollywood', label: 'Hollywood' },
  { key: 'korea', label: 'Korea' },
  { key: 'china', label: 'China' },
  { key: 'japan', label: 'Japan' },
  { key: 'pakistan', label: 'Pakistan' },
  { key: 'nepal', label: 'Nepal' },
  { key: 'turkey', label: 'Turkey' },
  { key: 'uk', label: 'United Kingdom' },
];

const FORMAT_LIST: Array<{ key: MovieFormatType; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'movie', label: 'Movie' },
  { key: 'drama_series', label: 'Drama' },
  { key: 'natok', label: 'Natok' },
  { key: 'web_series', label: 'Web Series' },
  { key: 'cartoon_anime', label: 'Anime & Cartoon' },
  { key: 'documentary', label: 'Documentary' },
  { key: 'short_film', label: 'Short Film' },
];

const GENRE_LIST: Array<{ key: MovieGenre; label: string }> = [
  { key: 'all', label: 'All Genres' },
  { key: 'adventure', label: 'Adventure' },
  { key: 'comedy', label: 'Comedy' },
  { key: 'action', label: 'Action' },
  { key: 'drama', label: 'Drama' },
  { key: 'thriller', label: 'Thriller' },
  { key: 'romance', label: 'Romance' },
  { key: 'scifi', label: 'Sci-Fi' },
  { key: 'horror', label: 'Horror' },
  { key: 'mystery', label: 'Mystery' },
  { key: 'fantasy', label: 'Fantasy' },
  { key: 'cartoon', label: 'Animation' },
  { key: 'family', label: 'Family' },
  { key: 'crime', label: 'Crime' },
  { key: 'history', label: 'History' },
];

const DEFAULT_UI_STRINGS = [
  'Movie House',
  'Search movies, dramas, natoks, web series, anime...',
  'Saved',
  'Save',
  'Like',
  'Comment',
  'Share',
  'Copied',
  'Audio Language',
  'Original',
  'Servers',
  'Browse More Movies & Series',
  'No movies found matching your filters',
  'Try another search or switch country/genre',
  'Write a comment on this movie...',
  'Post',
  'No comments yet. Be the first to share your thoughts.',
  'Reply',
  'Cancel',
  'Replying to',
  'Sign in to like & comment',
  'Episodes',
  'Season',
  'Cast',
  'Director',
  'Trending Top 10',
  'Popular Series & Dramas',
  'Hollywood & Global',
  'Bangladesh & India',
  'Korean & Chinese',
  'Anime & Animation',
  'Loading...',
  'Loading direct cinema stream...',
  'Stream unavailable. Switch server or select another movie below.',
  'Close Player',
  'Play Now',
  'Continue Watching',
  'Top 10 Today',
  'Featured Cinema',
  'Resume',
  'Previous',
  'Next',
] as const;

type UiKey = (typeof DEFAULT_UI_STRINGS)[number];

function isNonYouTubeMovie(m: MovieCatalogItem | null | undefined): m is MovieCatalogItem {
  if (!m) return false;
  if (m.source === 'youtube' || Boolean(m.youtubeId)) return false;
  const urlCheck = `${m.embedUrl || ''} ${m.videoUrl || ''} ${m.externalUrl || ''}`.toLowerCase();
  if (
    urlCheck.includes('youtube.com') ||
    urlCheck.includes('youtu.be') ||
    urlCheck.includes('youtube-nocookie.com')
  ) {
    return false;
  }
  return true;
}

function isDirectMediaPlayableUrl(url?: string | null): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('.mp4') ||
    lower.includes('.m3u8') ||
    lower.includes('.webm') ||
    lower.includes('/api/movies/hls-proxy') ||
    lower.includes('archive.org/download/')
  );
}

function loadWatchlist(): MovieCatalogItem[] {
  try {
    const raw =
      localStorage.getItem(WATCHLIST_STORAGE_KEY) ||
      localStorage.getItem('motherland_movie_watchlist_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isNonYouTubeMovie) : [];
  } catch {
    return [];
  }
}

function loadWatchProgressMap(): Record<string, SavedMovieProgress> {
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, SavedMovieProgress> = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, SavedMovieProgress>)) {
      if (entry && entry.movie && isNonYouTubeMovie(entry.movie) && Number(entry.seconds) > 5) {
        out[id] = entry;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveWatchProgressMap(map: Record<string, SavedMovieProgress>): void {
  try {
    // Keep most recent 24 entries to stay well within localStorage quota
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      .slice(0, 24);
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore quota errors
  }
}

function pickPreferredStreamIdx(
  streams: MovieServerStream[],
  langLabel?: string,
  preferredQuality?: string
): number {
  if (!Array.isArray(streams) || streams.length === 0) return 0;
  const targetLang = (langLabel || '').trim().toLowerCase();
  const targetQual = (preferredQuality || '720p').trim().toLowerCase();

  let candidates = streams.map((s, idx) => ({ s, idx }));
  if (targetLang) {
    const exact = candidates.filter(({ s }) => (s.label || '').trim().toLowerCase() === targetLang);
    if (exact.length > 0) {
      candidates = exact;
    } else {
      const partial = candidates.filter(({ s }) =>
        (s.label || '').trim().toLowerCase().includes(targetLang)
      );
      if (partial.length > 0) candidates = partial;
    }
  }

  const qualHit = candidates.find(
    ({ s }) => (s.quality || '').trim().toLowerCase() === targetQual
  );
  if (qualHit) return qualHit.idx;

  const hdHit = candidates.find(({ s }) => (s.quality || '').trim().toLowerCase() === '720p');
  if (hdHit) return hdHit.idx;

  const fullHdHit = candidates.find(({ s }) => (s.quality || '').trim().toLowerCase() === '1080p');
  if (fullHdHit) return fullHdHit.idx;

  return candidates[0]?.idx ?? 0;
}

export const MoviesAppView: React.FC<MoviesAppViewProps> = ({
  onBack,
  currentUser,
  onOpenAuth,
}) => {
  const { firebaseUser } = useFirebase();
  const translationPrefs = useTranslationPrefs();

  const shouldTranslateUi =
    hasExplicitMenuLanguagePreference() &&
    translationPrefs.enabled &&
    translationPrefs.targetLang !== 'en';

  const [translatedDict, setTranslatedDict] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!shouldTranslateUi) {
      setTranslatedDict({});
      return;
    }
    let cancelled = false;
    const allStrings: string[] = [
      ...DEFAULT_UI_STRINGS,
      ...COUNTRY_OPTIONS.map((c) => c.label),
      ...FORMAT_LIST.map((f) => f.label),
      ...GENRE_LIST.map((g) => g.label),
    ];
    Promise.all(
      allStrings.map(async (src) => {
        const res = await queueTranslation(src, translationPrefs.targetLang);
        return [src, res.translatedText || src] as const;
      })
    )
      .then((pairs) => {
        if (cancelled) return;
        const map: Record<string, string> = {};
        for (const [k, v] of pairs) map[k] = v;
        setTranslatedDict(map);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shouldTranslateUi, translationPrefs.targetLang]);

  const t = useCallback(
    (en: UiKey | string): string => {
      if (!shouldTranslateUi) return en;
      return translatedDict[en] || en;
    },
    [shouldTranslateUi, translatedDict]
  );

  // Catalog & Filters
  const [region, setRegion] = useState<MovieRegion>('all');
  const [genre, setGenre] = useState<MovieGenre>('all');
  const [formatType, setFormatType] = useState<MovieFormatType>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [showWatchlistOnly, setShowWatchlistOnly] = useState(false);

  const [movies, setMovies] = useState<MovieCatalogItem[]>([]);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [watchlist, setWatchlist] = useState<MovieCatalogItem[]>(loadWatchlist);
  const [watchProgressMap, setWatchProgressMap] = useState<Record<string, SavedMovieProgress>>(
    loadWatchProgressMap
  );
  const [heroIndex, setHeroIndex] = useState<number>(0);

  // Inline Top Player & Stream State
  const [playingMovie, setPlayingMovie] = useState<MovieCatalogItem | null>(null);
  const [detailData, setDetailData] = useState<MovieDetailResult>({ episodes: [], related: [] });
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedServerIdx, setSelectedServerIdx] = useState<number>(0);
  const [isTheaterWide, setIsTheaterWide] = useState<boolean>(false);
  const [isPlayerFullscreen, setIsPlayerFullscreen] = useState<boolean>(false);
  const [isEmbedRotatedFs, setIsEmbedRotatedFs] = useState<boolean>(false);
  const [resolvedHlsUrl, setResolvedHlsUrl] = useState<string | null>(null);
  const [resolvedVideoUrl, setResolvedVideoUrl] = useState<string | null>(null);
  const [resolvedStreams, setResolvedStreams] = useState<MovieServerStream[]>([]);
  const [resolvedSubtitles, setResolvedSubtitles] = useState<MovieSubtitleTrack[]>([]);
  const [resolvedLanguages, setResolvedLanguages] = useState<MovieLanguageOption[]>([]);
  const [resolvedStoryboard, setResolvedStoryboard] = useState<MovieStoryboardData | undefined>(
    undefined
  );
  const [resumeAtSeconds, setResumeAtSeconds] = useState<number>(0);
  const [activeLanguageLabel, setActiveLanguageLabel] = useState<string>('');
  const [isLanguageMenuOpen, setIsLanguageMenuOpen] = useState<boolean>(false);
  const [isResolvingStream, setIsResolvingStream] = useState<boolean>(false);

  // Persistent Movie Social State (Likes, Reactions, Comments, Share, Save)
  const [movieLikes, setMovieLikes] = useState<number>(0);
  const [movieIsLiked, setMovieIsLiked] = useState<boolean>(false);
  const [movieReaction, setMovieReaction] = useState<ReactionType | null>(null);
  const [showReactionsPicker, setShowReactionsPicker] = useState<boolean>(false);
  const [isSavedRemote, setIsSavedRemote] = useState<boolean>(false);
  const [movieComments, setMovieComments] = useState<PostComment[]>([]);
  const [movieCommentsCount, setMovieCommentsCount] = useState<number>(0);
  const [showCommentsPanel, setShowCommentsPanel] = useState<boolean>(false);
  const [commentDraft, setCommentDraft] = useState<string>('');
  const [replyingTo, setReplyingTo] = useState<{ id: string; name: string } | null>(null);
  const [isSubmittingComment, setIsSubmittingComment] = useState<boolean>(false);
  const [shareToast, setShareToast] = useState<string>('');

  const theaterSessionRef = useRef<number>(0);
  const playbackPosRef = useRef<number>(0);
  const lastProgressSavedAtRef = useRef<number>(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const playerTopRef = useRef<HTMLDivElement | null>(null);
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const shareToastTimerRef = useRef<number | null>(null);

  const movieCommentsSwipe = useHorizontalSwipeDismiss(
    () => setShowCommentsPanel(false),
    showCommentsPanel
  );

  useBackHandler(
    'movies-comments-panel',
    showCommentsPanel,
    () => setShowCommentsPanel(false),
    60
  );
  useBackHandler(
    'movies-inline-player',
    Boolean(playingMovie),
    () => {
      setIsPlayerFullscreen(false);
      setPlayingMovie(null);
    },
    35
  );
  useBackHandler('movies-hub-view', !playingMovie, onBack, 12);

  useEffect(() => {
    const origins = ['https://images.metahub.space'];
    const links: HTMLLinkElement[] = [];
    for (const href of origins) {
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = href;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
      links.push(link);
    }
    return () => {
      for (const link of links) link.remove();
      if (shareToastTimerRef.current) window.clearTimeout(shareToastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 340);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (showWatchlistOnly) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setPage(1);

    api
      .getMoviesCatalog({
        region,
        type: formatType,
        genre,
        q: activeQuery,
        page: 1,
        mode: 'cinema',
      })
      .then((res) => {
        if (cancelled) return;
        const items = (Array.isArray(res?.items) ? res.items : []).filter(isNonYouTubeMovie);
        setMovies(items);
      })
      .catch(() => {
        if (!cancelled) setMovies([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [region, genre, formatType, activeQuery, showWatchlistOnly]);

  const handleLoadMore = useCallback(async () => {
    if (isLoadingMore || showWatchlistOnly || isLoading) return;
    setIsLoadingMore(true);
    const nextPage = page + 1;
    try {
      const res = await api.getMoviesCatalog({
        region,
        type: formatType,
        genre,
        q: activeQuery,
        page: nextPage,
        mode: 'cinema',
      });
      const incoming = (Array.isArray(res?.items) ? res.items : []).filter(isNonYouTubeMovie);
      if (incoming.length > 0) {
        setMovies((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...incoming.filter((m) => !seen.has(m.id))];
        });
        setPage(nextPage);
      }
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, showWatchlistOnly, isLoading, page, region, genre, formatType, activeQuery]);

  useEffect(() => {
    if (showWatchlistOnly || isLoading || movies.length === 0) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !isLoadingMore) {
          void handleLoadMore();
        }
      },
      { threshold: 0.05, rootMargin: '1600px' }
    );
    obs.observe(sentinel);
    return () => obs.disconnect();
  }, [showWatchlistOnly, isLoading, movies.length, isLoadingMore, handleLoadMore]);

  const watchlistIds = useMemo(() => new Set(watchlist.map((m) => m.id)), [watchlist]);

  const toggleWatchlist = useCallback((movie: MovieCatalogItem) => {
    setWatchlist((prev) => {
      const exists = prev.some((m) => m.id === movie.id);
      const next = exists ? prev.filter((m) => m.id !== movie.id) : [movie, ...prev];
      try {
        localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage limits
      }
      return next;
    });
  }, []);

  // Load persistent Likes + Comments from Backend DB & Firestore for active movie
  const loadMovieSocialState = useCallback(
    async (movie: MovieCatalogItem, sessionId: number) => {
      const [backendRes, fsState, fsComments] = await Promise.all([
        api.getMovieInteractions(movie.id),
        fetchFirestoreMovieState(movie.id, firebaseUser),
        fetchFirestoreMovieCommentsOnce(movie.id),
      ]);

      if (theaterSessionRef.current !== sessionId) return;

      const mergedLikes = Math.max(Number(backendRes.likes || 0), Number(fsState.likesCount || 0));
      setMovieLikes(mergedLikes);
      setMovieIsLiked(Boolean(backendRes.isLiked || fsState.isLiked));
      setMovieReaction(backendRes.reaction || (fsState.isLiked ? 'like' : null));
      setIsSavedRemote(Boolean(backendRes.isSaved));

      const baseComments: PostComment[] = Array.isArray(backendRes.comments)
        ? [...backendRes.comments]
        : [];
      const seenKeys = new Set(
        baseComments.map((c) => `${c.userDisplayName}:${c.text}`.toLowerCase())
      );
      for (const fc of fsComments) {
        const key = `${fc.authorName}:${fc.text}`.toLowerCase();
        if (!seenKeys.has(key) && !baseComments.some((c) => c.id === fc.id)) {
          seenKeys.add(key);
          baseComments.push({
            id: fc.id,
            postId: `movie_social_${movie.id}`,
            userId: fc.authorUid,
            userDisplayName: fc.authorName,
            userUsername: fc.authorName.toLowerCase().replace(/[^a-z0-9]+/g, ''),
            userAvatar: fc.authorAvatar || '',
            text: fc.text,
            createdAt: fc.createdAtMs ? new Date(fc.createdAtMs).toISOString() : new Date().toISOString(),
            likesCount: 0,
            isLiked: false,
            replies: [],
          });
        }
      }
      setMovieComments(baseComments);
      setMovieCommentsCount(
        Math.max(
          Number(backendRes.commentsCount || 0),
          Number(fsState.commentsCount || 0),
          baseComments.length
        )
      );
    },
    [firebaseUser]
  );

  const openTheater = useCallback(
    async (
      movie: MovieCatalogItem,
      options?: { keepEpisodes?: boolean; seriesTitle?: string; lang?: string; freshStart?: boolean }
    ) => {
      if (!isNonYouTubeMovie(movie)) return;
      const sessionId = ++theaterSessionRef.current;

      const savedEntry = !options?.freshStart ? watchProgressMap[movie.id] : undefined;
      const savedSec =
        savedEntry &&
        savedEntry.seconds > 10 &&
        (!savedEntry.duration || savedEntry.seconds < savedEntry.duration * 0.96)
          ? savedEntry.seconds
          : 0;
      playbackPosRef.current = savedSec;

      setPlayingMovie(movie);
      setSelectedServerIdx(0);
      setIsPlayerFullscreen(false);
      setIsEmbedRotatedFs(false);
      setResumeAtSeconds(savedSec);
      setResolvedHlsUrl(null);
      setResolvedVideoUrl(null);
      setResolvedStreams([]);
      setResolvedSubtitles([]);
      setResolvedLanguages([]);
      setResolvedStoryboard(undefined);
      setActiveLanguageLabel(options?.lang || '');
      setIsLanguageMenuOpen(false);
      setShowReactionsPicker(false);
      setShowCommentsPanel(false);
      setReplyingTo(null);
      setCommentDraft('');
      setMovieLikes(0);
      setMovieIsLiked(false);
      setMovieReaction(null);
      setIsSavedRemote(false);
      setMovieComments([]);
      setMovieCommentsCount(0);

      // Scroll straight to the top so the pinned YouTube-watch player is immediately at y=0
      window.setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 30);

      if (!options?.keepEpisodes) {
        setDetailData({ movie, episodes: [], related: [] });
        setSelectedSeason(movie.seasonNumber || 1);
      }

      // Load persistent likes & comments in parallel
      void loadMovieSocialState(movie, sessionId);

      const preDirect = Array.isArray(movie.streams)
        ? movie.streams.filter((s) => s.type === 'hls' || s.type === 'direct')
        : [];
      const needsResolve =
        preDirect.length === 0 &&
        !movie.videoUrl &&
        (movie.source === 'cinema' ||
          movie.source === 'archive' ||
          movie.source === 'dailymotion' ||
          movie.source === 'rutube' ||
          movie.source === 'peertube' ||
          movie.source === 'odysee' ||
          movie.source === 'bilibili');

      if (needsResolve) {
        setIsResolvingStream(true);
        const lookupTitle = options?.seriesTitle || movie.title;
        const applyResolvedPayload = (effective: any) => {
          if (theaterSessionRef.current !== sessionId || !effective) return;
          if (effective.storyboard && Array.isArray(effective.storyboard.urls)) {
            setResolvedStoryboard(effective.storyboard);
          }
          if (Array.isArray(effective.streams) && effective.streams.length > 0) {
            const directOnly = effective.streams.filter(
              (s: MovieServerStream) => s.type === 'hls' || s.type === 'direct'
            );
            const embedOnly = effective.streams.filter(
              (s: MovieServerStream) => s.type !== 'hls' && s.type !== 'direct'
            );
            const ordered = [...directOnly, ...embedOnly];
            setResolvedStreams((prev) => {
              const combined = [...ordered];
              const seen = new Set(combined.map((x) => x.url));
              for (const p of prev) {
                if (p.url && !seen.has(p.url)) {
                  seen.add(p.url);
                  combined.push(p);
                }
              }
              const dirs = combined.filter((x) => x.type === 'hls' || x.type === 'direct');
              const embs = combined.filter((x) => x.type !== 'hls' && x.type !== 'direct');
              return [...dirs, ...embs];
            });
            const preferredLang =
              options?.lang || effective.availableLanguages?.[0]?.label || ordered[0]?.label;
            const bestIdx = pickPreferredStreamIdx(ordered, preferredLang, '720p');
            setSelectedServerIdx(bestIdx);
            if (ordered[bestIdx]?.label) {
              setActiveLanguageLabel(ordered[bestIdx].label);
            }
          }
          if (Array.isArray(effective.subtitles) && effective.subtitles.length > 0) {
            setResolvedSubtitles(effective.subtitles);
          }
          if (Array.isArray(effective.availableLanguages) && effective.availableLanguages.length > 0) {
            setResolvedLanguages(effective.availableLanguages);
            if (!options?.lang && !effective.streams?.length) {
              setActiveLanguageLabel(effective.availableLanguages[0]?.label || '');
            }
          }
          if (effective.hlsUrl) {
            setResolvedHlsUrl(effective.hlsUrl);
          } else if (effective.videoUrl) {
            setResolvedVideoUrl(effective.videoUrl);
          }
        };

        const browserCastlePromise =
          movie.source === 'cinema'
            ? resolveCastleCinemaInBrowser({
                title: lookupTitle,
                year: movie.year,
                region: movie.region,
                contentType: movie.contentType,
                season: movie.seasonNumber,
                episode: movie.episodeNumber,
                lang: options?.lang,
              }).catch(() => null)
            : Promise.resolve(null);

        const serverResolvePromise = api
          .resolveMovieStream(movie.source, movie.id, movie.embedUrl, {
            title: lookupTitle,
            year: movie.year,
            region: movie.region,
            contentType: movie.contentType,
            season: movie.seasonNumber,
            episode: movie.episodeNumber,
            lang: options?.lang,
          })
          .catch(() => null);

        // Apply browser Castle immediately as soon as it resolves (user IP bypasses server blacklist)
        void browserCastlePromise.then((castleRes) => {
          if (castleRes && castleRes.streams.length > 0) {
            applyResolvedPayload(castleRes);
          }
        });

        void Promise.all([browserCastlePromise, serverResolvePromise])
          .then(async ([castleRes, serverRes]) => {
            if (theaterSessionRef.current !== sessionId) return;
            const castleHasDirect = Boolean(
              castleRes?.streams?.some((s) => s.type === 'hls' || s.type === 'direct')
            );
            const serverHasDirect = Boolean(
              serverRes?.hlsUrl ||
                serverRes?.videoUrl ||
                serverRes?.streams?.some((s) => s.type === 'hls' || s.type === 'direct')
            );

            if (serverRes && !castleHasDirect) {
              applyResolvedPayload(serverRes);
            } else if (serverRes && serverHasDirect && !castleHasDirect) {
              applyResolvedPayload(serverRes);
            } else if (serverRes?.streams?.length) {
              // Merge server backup embeds/streams behind browser Castle direct streams
              setResolvedStreams((prev) => {
                const seen = new Set(prev.map((x) => x.url));
                const next = [...prev];
                for (const s of serverRes.streams || []) {
                  if (s.url && !seen.has(s.url)) {
                    seen.add(s.url);
                    next.push(s);
                  }
                }
                const dirs = next.filter((x) => x.type === 'hls' || x.type === 'direct');
                const embs = next.filter((x) => x.type !== 'hls' && x.type !== 'direct');
                return [...dirs, ...embs];
              });
            }

            if (!castleHasDirect && !serverHasDirect && !serverRes?.streams?.length) {
              const clientBackup = await serverlessMovieHouseEngine
                .resolveClientBackupStreams(movie.source, movie.id, movie.embedUrl, {
                  title: lookupTitle,
                  year: movie.year,
                  region: movie.region,
                  contentType: movie.contentType,
                  season: movie.seasonNumber,
                  episode: movie.episodeNumber,
                  lang: options?.lang,
                })
                .catch(() => null);
              if (clientBackup) {
                applyResolvedPayload(clientBackup);
              }
            }
          })
          .finally(() => {
            if (theaterSessionRef.current === sessionId) setIsResolvingStream(false);
          });
      } else {
        setIsResolvingStream(false);
      }

      if (!options?.keepEpisodes) {
        setIsLoadingDetail(true);
        try {
          const detail = await api.getMovieDetail({
            id: movie.id,
            title: movie.title,
            source: movie.source,
            region: movie.region,
            genre: movie.genre,
            contentType: movie.contentType,
            channelTitle: movie.channelTitle,
            thumbnailUrl: movie.thumbnailUrl,
            embedUrl: movie.embedUrl,
            videoUrl: movie.videoUrl,
            imdbId: movie.imdbId,
            tmdbId: movie.tmdbId,
            mode: 'cinema',
          });
          if (theaterSessionRef.current !== sessionId) return;

          const cleanEpisodes = (detail.episodes || []).filter(isNonYouTubeMovie);
          const cleanRelated = (detail.related || []).filter(isNonYouTubeMovie);
          const cleanDetailMovie =
            detail.movie && isNonYouTubeMovie(detail.movie) ? detail.movie : movie;

          setDetailData({
            movie: cleanDetailMovie,
            episodes: cleanEpisodes,
            related: cleanRelated,
          });

          if (cleanDetailMovie) {
            if (Array.isArray(cleanDetailMovie.subtitles) && cleanDetailMovie.subtitles.length > 0) {
              setResolvedSubtitles((prev) => (prev.length > 0 ? prev : cleanDetailMovie.subtitles!));
            }
            setPlayingMovie((prev) =>
              prev && prev.id === movie.id ? { ...cleanDetailMovie, ...prev, ...cleanDetailMovie } : prev
            );
          }

          if (cleanEpisodes.length > 0) {
            const firstSeason = cleanEpisodes[0].seasonNumber || 1;
            setSelectedSeason(movie.seasonNumber || firstSeason);
          }
        } finally {
          if (theaterSessionRef.current === sessionId) setIsLoadingDetail(false);
        }
      }
    },
    [loadMovieSocialState, watchProgressMap]
  );

  // Build available playback servers (Strictly zero YouTube; Direct HLS/MP4 prioritized first)
  const activeMetaMovie = detailData.movie || playingMovie;
  const availableStreams = useMemo<MovieServerStream[]>(() => {
    if (!playingMovie) return [];
    const list: MovieServerStream[] = [];
    const seenUrls = new Set<string>();

    const pushStream = (s: MovieServerStream) => {
      const url = (s.url || '').trim();
      if (!url || seenUrls.has(url)) return;
      const lower = url.toLowerCase();
      if (
        lower.includes('youtube.com') ||
        lower.includes('youtu.be') ||
        lower.includes('youtube-nocookie.com')
      ) {
        return;
      }
      seenUrls.add(url);
      list.push(s);
    };

    for (const rs of resolvedStreams) {
      pushStream(rs);
    }

    const directCandidate = resolvedHlsUrl || resolvedVideoUrl || playingMovie.videoUrl;
    if (directCandidate && isDirectMediaPlayableUrl(directCandidate)) {
      const isHls =
        Boolean(resolvedHlsUrl) ||
        directCandidate.includes('.m3u8') ||
        directCandidate.includes('/api/movies/hls-proxy');
      pushStream({
        name: 'Direct HD',
        label: 'Direct Stream',
        quality: '1080P',
        type: isHls ? 'hls' : 'direct',
        url: directCandidate,
      });
    }

    const effType = playingMovie.contentType || activeMetaMovie?.contentType;
    const isEpisodic = effType === 'series' || effType === 'drama' || effType === 'anime';

    for (const s of activeMetaMovie?.streams || []) {
      if (!isEpisodic || (!playingMovie.seasonNumber && !playingMovie.episodeNumber)) {
        pushStream(s);
      }
    }
    for (const s of playingMovie.streams || []) {
      pushStream(s);
    }

    if (playingMovie.embedUrl && !isDirectMediaPlayableUrl(playingMovie.embedUrl)) {
      pushStream({
        name: `Server ${list.length + 1}`,
        label: 'Cloud Source',
        quality: 'HD',
        type: 'embed',
        url: playingMovie.embedUrl,
      });
    }

    for (const backupUrl of playingMovie.backupEmbedUrls || []) {
      if (backupUrl) {
        pushStream({
          name: `Server ${list.length + 1}`,
          label: 'Backup Source',
          quality: 'HD',
          type: 'embed',
          url: backupUrl,
        });
      }
    }

    const directs = list.filter((s) => s.type === 'hls' || s.type === 'direct');
    const embeds = list.filter((s) => s.type !== 'hls' && s.type !== 'direct');
    return [...directs, ...embeds];
  }, [playingMovie, activeMetaMovie, resolvedHlsUrl, resolvedVideoUrl, resolvedStreams]);

  const activeServer = availableStreams[selectedServerIdx] || availableStreams[0] || null;

  // Build deduplicated audio language options from resolvedLanguages + stream labels
  const languageOptions = useMemo<CinemaLanguageOption[]>(() => {
    const list: CinemaLanguageOption[] = [];
    const seen = new Set<string>();
    for (const lang of resolvedLanguages) {
      const label = (lang.label || '').trim();
      if (!label) continue;
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push({ label, code: lang.code });
      }
    }
    for (const s of availableStreams) {
      const label = (s.label || '').trim();
      if (!label || /^(direct stream|cloud source|backup source)$/i.test(label)) continue;
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push({ label });
      }
    }
    if (list.length === 0) {
      list.push({ label: t('Original') });
    }
    return list;
  }, [resolvedLanguages, availableStreams, t]);

  const effectiveActiveLanguage =
    activeLanguageLabel ||
    activeServer?.label ||
    languageOptions[0]?.label ||
    t('Original');

  const handleSelectLanguage = useCallback(
    async (langLabel: string) => {
      if (!playingMovie) return;
      const currentPos = playbackPosRef.current;
      const currentQual = (activeServer?.quality || '720p').toLowerCase();

      setResumeAtSeconds(currentPos);
      setActiveLanguageLabel(langLabel);
      setIsLanguageMenuOpen(false);

      // First check if availableStreams already has a stream for this language (instant switch!)
      const hasMatchInCurrent = availableStreams.some((s) => {
        const lbl = (s.label || '').trim().toLowerCase();
        const target = langLabel.trim().toLowerCase();
        return lbl === target || lbl.includes(target);
      });

      if (hasMatchInCurrent) {
        const bestIdx = pickPreferredStreamIdx(availableStreams, langLabel, currentQual);
        setSelectedServerIdx(bestIdx);
        return;
      }

      // Only ask server if the selected language isn't already in availableStreams
      const matchedOpt = resolvedLanguages.find(
        (l) => l.label.toLowerCase() === langLabel.toLowerCase()
      );
      const langParam = matchedOpt?.code || langLabel;
      const sessionId = theaterSessionRef.current;
      setIsResolvingStream(true);
      try {
        let res = await api
          .resolveMovieStream(playingMovie.source, playingMovie.id, playingMovie.embedUrl, {
            title: playingMovie.title,
            year: playingMovie.year,
            region: playingMovie.region,
            contentType: playingMovie.contentType,
            season: playingMovie.seasonNumber,
            episode: playingMovie.episodeNumber,
            lang: langParam,
          })
          .catch(() => null);
        const hasDirect = Boolean(
          res?.streams?.some((s) => s.type === 'hls' || s.type === 'direct')
        );
        if (!hasDirect && playingMovie.source === 'cinema') {
          const browserRes = await resolveCastleCinemaInBrowser({
            title: playingMovie.title,
            year: playingMovie.year,
            region: playingMovie.region,
            contentType: playingMovie.contentType,
            season: playingMovie.seasonNumber,
            episode: playingMovie.episodeNumber,
            lang: langParam,
          }).catch(() => null);
          if (browserRes && browserRes.streams.length > 0) {
            res = browserRes;
          }
        }
        if (theaterSessionRef.current !== sessionId || !res) return;
        setResumeAtSeconds(playbackPosRef.current || currentPos);
        if (res.storyboard && Array.isArray(res.storyboard.urls)) {
          setResolvedStoryboard(res.storyboard);
        }
        if (Array.isArray(res.streams) && res.streams.length > 0) {
          const merged = [...res.streams];
          const seen = new Set(merged.map((s) => `${s.label}|${s.quality}|${s.url}`));
          for (const prev of resolvedStreams) {
            const key = `${prev.label}|${prev.quality}|${prev.url}`;
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(prev);
            }
          }
          setResolvedStreams(merged);
          const bestIdx = pickPreferredStreamIdx(merged, langLabel, currentQual);
          setSelectedServerIdx(bestIdx);
        }
        if (Array.isArray(res.subtitles) && res.subtitles.length > 0) {
          setResolvedSubtitles(res.subtitles);
        }
        if (Array.isArray(res.availableLanguages) && res.availableLanguages.length > 0) {
          setResolvedLanguages(res.availableLanguages);
        }
        if (res.hlsUrl) setResolvedHlsUrl(res.hlsUrl);
        else if (res.videoUrl) setResolvedVideoUrl(res.videoUrl);
      } finally {
        if (theaterSessionRef.current === sessionId) {
          setIsResolvingStream(false);
        }
      }
    },
    [playingMovie, activeServer?.quality, availableStreams, resolvedLanguages, resolvedStreams]
  );

  const handleSelectServerIdx = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= availableStreams.length) return;
      const chosen = availableStreams[idx];
      if (playbackPosRef.current > 1) {
        setResumeAtSeconds(playbackPosRef.current);
      }
      setSelectedServerIdx(idx);
      const lbl = (chosen?.label || '').trim();
      if (lbl && !/^(direct stream|cloud source|backup source)$/i.test(lbl)) {
        setActiveLanguageLabel(lbl);
      }
    },
    [availableStreams]
  );

  const handlePlayerProgress = useCallback(
    (seconds: number, durationSeconds: number) => {
      playbackPosRef.current = seconds;
      if (!playingMovie || seconds < 8) return;
      const now = Date.now();
      if (now - lastProgressSavedAtRef.current < 4000) return;
      lastProgressSavedAtRef.current = now;
      setWatchProgressMap((prev) => {
        const next: Record<string, SavedMovieProgress> = {
          ...prev,
          [playingMovie.id]: {
            movie: playingMovie,
            seconds,
            duration: durationSeconds || 0,
            updatedAt: now,
          },
        };
        saveWatchProgressMap(next);
        return next;
      });
    },
    [playingMovie]
  );

  const handleRemoveProgress = useCallback((movieId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setWatchProgressMap((prev) => {
      const next = { ...prev };
      delete next[movieId];
      saveWatchProgressMap(next);
      return next;
    });
  }, []);

  // Persistent Reaction / Like Handler
  const handleReactMovie = async (reaction: ReactionType = 'like') => {
    if (!playingMovie) return;
    if (!currentUser) {
      onOpenAuth?.();
      return;
    }

    const prevLiked = movieIsLiked;
    const prevReaction = movieReaction;
    const prevCount = movieLikes;

    // Optimistic UI update
    const isTogglingOff = prevLiked && prevReaction === reaction;
    setShowReactionsPicker(false);
    setMovieIsLiked(!isTogglingOff);
    setMovieReaction(isTogglingOff ? null : reaction);
    setMovieLikes(Math.max(0, prevCount + (isTogglingOff ? -1 : prevLiked ? 0 : 1)));

    try {
      const res = await api.reactToMovie(playingMovie.id, reaction);
      setMovieLikes(res.likes);
      setMovieIsLiked(res.isLiked);
      setMovieReaction(res.reaction);
      if (firebaseUser?.emailVerified) {
        void toggleFirestoreMovieLike(
          firebaseUser,
          playingMovie.id,
          playingMovie.title,
          prevLiked
        ).catch(() => {});
      }
    } catch {
      setMovieIsLiked(prevLiked);
      setMovieReaction(prevReaction);
      setMovieLikes(prevCount);
    }
  };

  // Persistent Save Handler
  const handleToggleSave = async () => {
    if (!playingMovie) return;
    toggleWatchlist(playingMovie);
    if (!currentUser) return;
    try {
      const res = await api.toggleSaveMovie(playingMovie.id);
      setIsSavedRemote(Boolean(res.isSaved));
    } catch {
      // Keep local save even if offline
    }
  };

  // Share Handler
  const handleShareMovie = async () => {
    if (!playingMovie) return;
    const shareUrl = `${window.location.origin}?movie=${encodeURIComponent(playingMovie.id)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: playingMovie.title,
          text: `Watch ${playingMovie.title} on Movie House`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareToast(t('Copied'));
      if (shareToastTimerRef.current) window.clearTimeout(shareToastTimerRef.current);
      shareToastTimerRef.current = window.setTimeout(() => setShareToast(''), 2000);
    } catch {
      // ignore
    }
  };

  // Persistent Comment Submit
  const handleSubmitMovieComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playingMovie || isSubmittingComment) return;
    if (!currentUser) {
      onOpenAuth?.();
      return;
    }
    const cleanText = commentDraft.trim();
    if (!cleanText) return;

    setIsSubmittingComment(true);
    try {
      const res = await api.addMovieComment(playingMovie.id, cleanText, replyingTo?.id);
      if (res?.comment) {
        if (replyingTo?.id) {
          setMovieComments((prev) =>
            prev.map((c) =>
              c.id === replyingTo.id
                ? { ...c, replies: [...(c.replies || []), res.comment] }
                : c
            )
          );
        } else {
          setMovieComments((prev) => [...prev, res.comment]);
        }
        setMovieCommentsCount(Number(res.totalComments || movieCommentsCount + 1));
      }
      if (!replyingTo && firebaseUser?.emailVerified) {
        void addFirestoreMovieComment(
          firebaseUser,
          playingMovie.id,
          playingMovie.title,
          cleanText
        ).catch(() => {});
      }
      setCommentDraft('');
      setReplyingTo(null);
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleLikeMovieComment = async (commentId: string) => {
    if (!playingMovie) return;
    if (!currentUser) {
      onOpenAuth?.();
      return;
    }
    try {
      const res = await api.likeMovieComment(playingMovie.id, commentId);
      setMovieComments((prev) =>
        prev.map((c) => {
          if (c.id === commentId) {
            return { ...c, isLiked: res.isLiked, likesCount: res.likesCount };
          }
          if (c.replies?.some((r) => r.id === commentId)) {
            return {
              ...c,
              replies: c.replies.map((r) =>
                r.id === commentId ? { ...r, isLiked: res.isLiked, likesCount: res.likesCount } : r
              ),
            };
          }
          return c;
        })
      );
    } catch {
      // ignore
    }
  };

  const handleDeleteMovieComment = async (commentId: string) => {
    if (!playingMovie || !currentUser) return;
    try {
      const res = await api.deleteMovieComment(playingMovie.id, commentId);
      setMovieComments((prev) =>
        prev
          .filter((c) => c.id !== commentId)
          .map((c) => ({
            ...c,
            replies: c.replies ? c.replies.filter((r) => r.id !== commentId) : [],
          }))
      );
      setMovieCommentsCount(Math.max(0, Number(res.totalComments ?? movieCommentsCount - 1)));
    } catch {
      // ignore
    }
  };

  const episodesList = useMemo(
    () => (detailData.episodes || []).filter(isNonYouTubeMovie),
    [detailData.episodes]
  );

  const availableSeasons = useMemo(() => {
    const seasons = new Set<number>();
    for (const ep of episodesList) {
      seasons.add(ep.seasonNumber || 1);
    }
    return Array.from(seasons).sort((a, b) => a - b);
  }, [episodesList]);

  const filteredSeasonEpisodes = useMemo(() => {
    if (availableSeasons.length <= 1) return episodesList;
    return episodesList.filter((ep) => (ep.seasonNumber || 1) === selectedSeason);
  }, [episodesList, availableSeasons.length, selectedSeason]);

  const nextEpisodeItem = useMemo<MovieCatalogItem | null>(() => {
    if (!playingMovie || episodesList.length === 0) return null;
    const curIdx = episodesList.findIndex(
      (ep) =>
        ep.id === playingMovie.id ||
        (Boolean(ep.episodeNumber) &&
          ep.seasonNumber === playingMovie.seasonNumber &&
          ep.episodeNumber === playingMovie.episodeNumber)
    );
    if (curIdx >= 0 && curIdx + 1 < episodesList.length) {
      return episodesList[curIdx + 1];
    }
    return null;
  }, [playingMovie, episodesList]);

  const showShelves =
    !playingMovie &&
    !showWatchlistOnly &&
    !activeQuery &&
    region === 'all' &&
    formatType === 'all' &&
    genre === 'all' &&
    movies.length > 0;

  const heroMovies = useMemo(() => {
    if (!showShelves) return [];
    const withArtwork = movies.filter((m) => Boolean(m.backdropUrl || m.thumbnailUrl));
    return (withArtwork.length > 0 ? withArtwork : movies).slice(0, 5);
  }, [showShelves, movies]);

  useEffect(() => {
    if (heroMovies.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroMovies.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [heroMovies.length]);

  const activeHeroMovie = heroMovies[heroIndex % Math.max(1, heroMovies.length)] || null;

  const continueWatchingList = useMemo(() => {
    if (!showShelves) return [];
    return Object.values(watchProgressMap)
      .filter((entry) => entry.seconds > 10 && (!entry.duration || entry.seconds < entry.duration * 0.96))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12);
  }, [showShelves, watchProgressMap]);

  const topTenTrending = useMemo(() => {
    if (!showShelves) return [];
    return movies.slice(0, 10);
  }, [showShelves, movies]);

  const shelves = useMemo(() => {
    if (!showShelves) return [];
    const series = movies
      .filter((m) => m.contentType === 'series' || m.contentType === 'drama')
      .slice(0, 14);
    const hollywood = movies.filter((m) => m.region === 'hollywood').slice(0, 14);
    const southAsia = movies
      .filter((m) => m.region === 'bangla_bd' || m.region === 'india')
      .slice(0, 14);
    const asian = movies
      .filter((m) => m.region === 'korea' || m.region === 'china')
      .slice(0, 14);
    const anime = movies
      .filter(
        (m) => m.contentType === 'anime' || m.genre === 'cartoon' || m.region === 'japan'
      )
      .slice(0, 14);

    return [
      { id: 'series', title: t('Popular Series & Dramas'), items: series },
      { id: 'hollywood', title: t('Hollywood & Global'), items: hollywood },
      { id: 'south_asia', title: t('Bangladesh & India'), items: southAsia },
      { id: 'asian', title: t('Korean & Chinese'), items: asian },
      { id: 'anime', title: t('Anime & Animation'), items: anime },
    ].filter((s) => s.items.length > 0);
  }, [showShelves, movies, t]);

  const displayMovies = showWatchlistOnly ? watchlist : movies;

  const renderPosterCard = (movie: MovieCatalogItem) => {
    const isBroken = Boolean(failedThumbs[movie.id]);
    const isCurrentlyPlaying = playingMovie?.id === movie.id;
    const savedProg = watchProgressMap[movie.id];
    const watchedPct =
      savedProg && savedProg.duration > 0
        ? Math.max(4, Math.min(100, (savedProg.seconds / savedProg.duration) * 100))
        : 0;

    return (
      <button
        key={`card-${movie.id}`}
        type="button"
        onClick={() => void openTheater(movie)}
        className="group relative text-left cursor-pointer select-none w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] rounded-xl"
      >
        <div
          className={`relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-[var(--bg-surface-alt)] border transition-all duration-300 ${
            isCurrentlyPlaying
              ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary-border)] shadow-lg'
              : 'border-[var(--border-subtle)] group-hover:border-[var(--accent-primary-border)] group-hover:shadow-xl'
          }`}
        >
          {movie.thumbnailUrl && !isBroken ? (
            <img
              src={movie.thumbnailUrl}
              alt={movie.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedThumbs((prev) => ({ ...prev, [movie.id]: true }))
              }
              className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-[var(--bg-surface-alt)] p-3 text-center">
              <Film className="mb-2 h-7 w-7 text-[var(--accent-primary)]" />
              <span className="line-clamp-3 text-xs font-semibold text-[var(--text-primary)]">
                {movie.title}
              </span>
            </div>
          )}

          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-45 group-hover:opacity-85 transition-opacity duration-300" />

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] shadow-2xl scale-90 group-hover:scale-100 transition-transform duration-200">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </div>
          </div>

          {watchedPct > 0 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-white/25">
              <div className="h-full bg-[var(--accent-primary)]" style={{ width: `${watchedPct}%` }} />
            </div>
          )}
        </div>

        <div className="mt-2 px-0.5">
          <h3 className="line-clamp-1 text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
            {movie.title}
          </h3>
          <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
            {[
              movie.rating ? `★ ${movie.rating}` : null,
              movie.year || null,
              movie.typeLabel || null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </button>
    );
  };

  const activeReactionOption =
    FIRE_REACTIONS.find((r) => r.type === (movieReaction || 'like')) || FIRE_REACTIONS[0];
  const isMovieSaved = Boolean(
    playingMovie && (isSavedRemote || watchlistIds.has(playingMovie.id))
  );

  const browseHeaderBlock = (
    <header
      className={`${
        playingMovie ? 'relative z-20' : 'sticky top-0 z-30'
      } border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] backdrop-blur-md transition-colors`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-3 py-2 sm:flex-nowrap sm:gap-3 sm:px-6">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-9 w-9 items-center justify-center rounded-lg ml-glass-icon text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
            {t('Movie House')}
          </h1>
        </div>

        <div className="order-3 w-full sm:order-2 sm:flex-1">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (showWatchlistOnly) setShowWatchlistOnly(false);
              }}
              placeholder={t('Search movies, dramas, natoks, web series, anime...')}
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] pl-9 pr-8 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setActiveQuery('');
                }}
                aria-label="Clear search"
                className="absolute right-2 flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowWatchlistOnly((prev) => !prev)}
          className={`order-2 sm:order-3 ml-auto sm:ml-0 h-9 shrink-0 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            showWatchlistOnly
              ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
              : 'ml-glass-chip text-[var(--text-primary)]'
          }`}
        >
          {t('Saved')} ({watchlist.length})
        </button>
      </div>

      {/* Clean Single Country Select + Format Text Strip + Genre Text Strip */}
      {!showWatchlistOnly ? (
        <div className="mx-auto max-w-7xl space-y-1.5 border-t border-[var(--border-subtle)] px-3 py-2 sm:px-6">
          {/* Row 1: Single Country Selector + Text Format Categories */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <div className="relative shrink-0">
              <select
                aria-label="Select Country"
                value={region}
                onChange={(e) => setRegion(e.target.value as MovieRegion)}
                className="h-8 appearance-none rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] pl-2.5 pr-7 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none cursor-pointer"
              >
                {COUNTRY_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                    {t(opt.label)}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-secondary)]" />
            </div>

            <span className="h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

            {FORMAT_LIST.map((tab) => {
              const active = formatType === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFormatType(tab.key)}
                  className={`h-8 shrink-0 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-alt)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t(tab.label)}
                </button>
              );
            })}
          </div>

          {/* Row 2: Text Genre Categories */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {GENRE_LIST.map((tab) => {
              const active = genre === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setGenre(tab.key)}
                  className={`h-7 shrink-0 rounded-md px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] ring-1 ring-[var(--accent-primary-border)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-alt)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t(tab.label)}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </header>
  );

  return (
    <div className="min-h-screen ml-canvas-bg text-[var(--text-primary)] pb-24 transition-colors duration-700">
      {/* Browse Mode: Sticky Filter Header at Top */}
      {!playingMovie ? browseHeaderBlock : null}

      {/* ================================================================= */}
      {/* YOUTUBE-WATCH STYLE PINNED TOP PLAYER + SOCIAL & CATALOG BELOW    */}
      {/* ================================================================= */}
      {playingMovie ? (
        <>
          <div
            ref={playerTopRef}
            className={`sticky top-0 w-full bg-black shadow-2xl ${
              isPlayerFullscreen || isEmbedRotatedFs ? 'z-[95]' : 'z-40'
            }`}
          >
            <div className="mx-auto w-full max-w-5xl">
              <div
                className={`relative w-full bg-black ${
                  isTheaterWide
                    ? 'h-[62vh] sm:h-[74vh]'
                    : 'aspect-video max-h-[44vh] sm:max-h-[68vh]'
                }`}
              >
                {activeServer ? (
                  activeServer.type === 'hls' || activeServer.type === 'direct' ? (
                    <CinemaProPlayer
                      key={`${playingMovie.id}-${activeServer.url}`}
                      title={activeMetaMovie?.title || playingMovie.title}
                      videoUrl={activeServer.url}
                      thumbnailUrl={
                        activeMetaMovie?.backdropUrl ||
                        playingMovie.backdropUrl ||
                        playingMovie.thumbnailUrl
                      }
                      streams={availableStreams}
                      activeStreamIdx={selectedServerIdx}
                      onSelectStreamIdx={handleSelectServerIdx}
                      availableLanguages={languageOptions}
                      activeLanguageLabel={effectiveActiveLanguage}
                      onSelectLanguage={(langLabel) => void handleSelectLanguage(langLabel)}
                      subtitles={resolvedSubtitles}
                      storyboard={resolvedStoryboard}
                      resumeAtSeconds={resumeAtSeconds}
                      onProgressSeconds={handlePlayerProgress}
                      hasNextEpisode={Boolean(nextEpisodeItem)}
                      onNextEpisode={() => {
                        if (!nextEpisodeItem) return;
                        void openTheater(
                          {
                            ...nextEpisodeItem,
                            imdbId:
                              nextEpisodeItem.imdbId ||
                              activeMetaMovie?.imdbId ||
                              playingMovie.imdbId,
                            tmdbId:
                              nextEpisodeItem.tmdbId ||
                              activeMetaMovie?.tmdbId ||
                              playingMovie.tmdbId,
                            region:
                              activeMetaMovie?.region ||
                              nextEpisodeItem.region ||
                              playingMovie.region,
                            contentType:
                              activeMetaMovie?.contentType ||
                              nextEpisodeItem.contentType ||
                              'series',
                          },
                          {
                            keepEpisodes: true,
                            seriesTitle: activeMetaMovie?.title || playingMovie.title,
                            lang: effectiveActiveLanguage,
                            freshStart: true,
                          }
                        );
                      }}
                      isTheaterWide={isTheaterWide}
                      onToggleTheaterWide={() => setIsTheaterWide((prev) => !prev)}
                      onFullscreenChange={setIsPlayerFullscreen}
                      onClose={() => {
                        setIsPlayerFullscreen(false);
                        setIsEmbedRotatedFs(false);
                        setPlayingMovie(null);
                      }}
                      onFallbackStream={() => {
                        const langNorm = effectiveActiveLanguage.trim().toLowerCase();
                        const nextSameLangIdx = availableStreams.findIndex(
                          (s, i) =>
                            i > selectedServerIdx &&
                            (s.label || '').trim().toLowerCase() === langNorm
                        );
                        if (nextSameLangIdx >= 0) {
                          handleSelectServerIdx(nextSameLangIdx);
                        } else if (selectedServerIdx + 1 < availableStreams.length) {
                          handleSelectServerIdx(selectedServerIdx + 1);
                        }
                      }}
                    />
                  ) : (
                    <div
                      className={
                        isEmbedRotatedFs
                          ? 'fixed inset-0 z-[120] bg-black overflow-hidden flex items-center justify-center'
                          : 'relative w-full h-full overflow-hidden'
                      }
                    >
                      <div
                        className={
                          isEmbedRotatedFs && window.innerHeight > window.innerWidth
                            ? 'relative bg-black overflow-hidden'
                            : 'relative w-full h-full'
                        }
                        style={
                          isEmbedRotatedFs && window.innerHeight > window.innerWidth
                            ? {
                                width: '100vh',
                                height: '100vw',
                                transform: 'rotate(90deg)',
                                transformOrigin: 'center center',
                              }
                            : undefined
                        }
                      >
                        <iframe
                          key={`${playingMovie.id}-${activeServer.url}`}
                          src={activeServer.url}
                          title={playingMovie.title}
                          className="h-full w-full border-0 bg-black"
                          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                          allowFullScreen
                          referrerPolicy="no-referrer"
                          sandbox={
                            /vidlink\.pro|vidfast\.pro|vidnest\.fun|cinemaos\.tech|mapple\.uk|primesrc\.me|vidsrc|vidrock\./i.test(
                              activeServer.url
                            )
                              ? 'allow-scripts allow-same-origin allow-forms allow-presentation'
                              : undefined
                          }
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setIsPlayerFullscreen(false);
                            setIsEmbedRotatedFs(false);
                            setPlayingMovie(null);
                          }}
                          className="absolute top-3 left-3 z-20 rounded-lg bg-black/75 border border-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-black cursor-pointer"
                        >
                          {t('Close Player')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEmbedRotatedFs((r) => !r)}
                          aria-label={isEmbedRotatedFs ? 'Exit Fullscreen' : 'Fullscreen Rotate'}
                          className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-lg bg-black/75 border border-white/25 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-black cursor-pointer"
                        >
                          {isEmbedRotatedFs ? (
                            <Minimize2 className="w-4 h-4" />
                          ) : (
                            <>
                              <RotateCw className="w-3.5 h-3.5" />
                              <Maximize2 className="w-4 h-4" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )
                ) : isResolvingStream ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-200">
                    <Loader2 className="h-8 w-8 animate-spin text-[var(--accent-primary)]" />
                    <p className="text-xs font-medium">{t('Loading direct cinema stream...')}</p>
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-4 text-center text-zinc-200">
                    <p className="text-xs sm:text-sm font-medium max-w-md">
                      {t('Stream unavailable. Switch server or select another movie below.')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlayerFullscreen(false);
                        setPlayingMovie(null);
                      }}
                      className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
                    >
                      {t('Close Player')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <section className="mx-auto max-w-7xl border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {/* SLIM APP-STYLE ACTION BAR RIGHT BELOW PLAYER (Like · Comment · Share · Save) */}
            <div className="relative border-t border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] px-2 sm:px-4 py-1">
              <div className="grid grid-cols-4 gap-1 items-center">
                {/* Like + Long/Right Reaction Picker */}
                <div className="relative flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => void handleReactMovie(movieIsLiked ? (movieReaction || 'like') : 'like')}
                    onMouseEnter={() => setShowReactionsPicker(true)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setShowReactionsPicker((s) => !s);
                    }}
                    className={`h-8 w-full flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      movieIsLiked
                        ? 'text-orange-500 bg-orange-500/10 font-bold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {movieIsLiked ? (
                      <img
                        src={activeReactionOption.assetUrl}
                        alt={activeReactionOption.label}
                        className="w-4 h-4 object-contain shrink-0"
                      />
                    ) : (
                      <FireLikeIcon size={15} active={false} className="shrink-0" />
                    )}
                    <span className="truncate">
                      {movieIsLiked ? activeReactionOption.label : t('Like')}
                    </span>
                    {movieLikes > 0 && (
                      <span className="text-[11px] tabular-nums opacity-85">
                        {movieLikes}
                      </span>
                    )}
                  </button>

                  {showReactionsPicker && (
                    <div
                      onMouseLeave={() => setShowReactionsPicker(false)}
                      className="absolute bottom-9 left-0 z-30 flex items-center gap-1 p-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl backdrop-blur-md max-w-[90vw] overflow-x-auto no-scrollbar"
                    >
                      {FIRE_REACTIONS.map((r) => (
                        <button
                          key={r.type}
                          type="button"
                          title={r.label}
                          onClick={() => void handleReactMovie(r.type)}
                          className="p-1 rounded-full hover:scale-125 transition-transform cursor-pointer shrink-0"
                        >
                          <img src={r.assetUrl} alt={r.label} className="w-6 h-6 object-contain" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Comment */}
                <button
                  type="button"
                  onClick={() => {
                    setShowCommentsPanel((prev) => !prev);
                    window.setTimeout(() => commentInputRef.current?.focus(), 60);
                  }}
                  className={`h-8 w-full flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    showCommentsPanel
                      ? 'text-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <TalkIcon size={15} className="shrink-0" />
                  <span className="truncate">{t('Comment')}</span>
                  {movieCommentsCount > 0 && (
                    <span className="text-[11px] tabular-nums opacity-85">
                      {movieCommentsCount}
                    </span>
                  )}
                </button>

                {/* Share */}
                <button
                  type="button"
                  onClick={() => void handleShareMovie()}
                  className="h-8 w-full flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <BoostIcon size={15} className="shrink-0" />
                  <span className="truncate">{shareToast || t('Share')}</span>
                </button>

                {/* Save */}
                <button
                  type="button"
                  onClick={() => void handleToggleSave()}
                  className={`h-8 w-full flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    isMovieSaved
                      ? 'text-[var(--accent-primary)] bg-[var(--accent-primary-soft)] font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <VaultIcon size={15} active={isMovieSaved} className="shrink-0" />
                  <span className="truncate">{isMovieSaved ? t('Saved') : t('Save')}</span>
                </button>
              </div>
            </div>

            {/* DOWNWARD ARROW (▾) LANGUAGE SWITCHER BAR DIRECTLY BELOW SOCIAL ACTIONS */}
            <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 sm:px-5 py-1.5">
              <button
                type="button"
                onClick={() => setIsLanguageMenuOpen((o) => !o)}
                className="flex w-full items-center justify-between text-xs font-semibold text-[var(--text-primary)] hover:opacity-90 cursor-pointer py-0.5"
              >
                <span className="truncate">
                  {t('Audio Language')}:{' '}
                  <span className="text-[var(--accent-primary)] font-bold">{effectiveActiveLanguage}</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--text-secondary)] transition-transform duration-200 ${
                    isLanguageMenuOpen ? 'rotate-180 text-[var(--accent-primary)]' : ''
                  }`}
                />
              </button>

              {isLanguageMenuOpen && (
                <div className="mt-2 flex flex-wrap gap-1.5 pb-1">
                  {languageOptions.map((langOpt) => {
                    const isAct =
                      langOpt.label.toLowerCase() === effectiveActiveLanguage.toLowerCase();
                    return (
                      <button
                        key={langOpt.label}
                        type="button"
                        onClick={() => void handleSelectLanguage(langOpt.label)}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          isAct
                            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                            : 'ml-glass-chip text-[var(--text-primary)]'
                        }`}
                      >
                        {langOpt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Inline Persistent Movie Comments Drawer/Section */}
            {showCommentsPanel && (
              <div
                {...movieCommentsSwipe.handlers}
                style={movieCommentsSwipe.style}
                className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 sm:px-5 py-3 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                    <MessageSquare className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    <span>
                      {t('Comment')} ({movieCommentsCount})
                    </span>
                  </div>
                  {!currentUser && (
                    <button
                      type="button"
                      onClick={() => onOpenAuth?.()}
                      className="text-[11px] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      {t('Sign in to like & comment')}
                    </button>
                  )}
                </div>

                <form onSubmit={(e) => void handleSubmitMovieComment(e)} className="space-y-1.5">
                  {replyingTo && (
                    <div className="flex items-center justify-between rounded bg-[var(--bg-surface-alt)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
                      <span>
                        {t('Replying to')} <strong>{replyingTo.name}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyingTo(null)}
                        className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {t('Cancel')}
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      ref={commentInputRef}
                      type="text"
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      placeholder={t('Write a comment on this movie...')}
                      maxLength={1000}
                      className="h-9 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isSubmittingComment || !commentDraft.trim()}
                      className="h-9 shrink-0 rounded-lg bg-[var(--accent-primary)] px-3.5 text-xs font-bold text-[var(--accent-primary-contrast)] disabled:opacity-45 flex items-center gap-1 cursor-pointer"
                    >
                      {isSubmittingComment ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>{t('Post')}</span>
                    </button>
                  </div>
                </form>

                {movieComments.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)] py-2">
                    {t('No comments yet. Be the first to share your thoughts.')}
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {movieComments.map((cmt) => (
                      <div key={cmt.id} className="space-y-1.5">
                        <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-2.5">
                          <div className="h-7 w-7 shrink-0 rounded-full overflow-hidden bg-[var(--accent-primary-soft)] flex items-center justify-center text-[11px] font-bold text-[var(--accent-primary)]">
                            {cmt.userAvatar ? (
                              <img
                                src={cmt.userAvatar}
                                alt={cmt.userDisplayName}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              cmt.userDisplayName.slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {cmt.userDisplayName}
                              </span>
                              <span className="text-[10px] text-[var(--text-muted)] tabular-nums shrink-0">
                                {new Date(cmt.createdAt).toLocaleDateString()}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[var(--text-primary)] break-words">{cmt.text}</p>
                            <div className="mt-1.5 flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                              <button
                                type="button"
                                onClick={() => void handleLikeMovieComment(cmt.id)}
                                className={`flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer ${
                                  cmt.isLiked ? 'text-rose-500 font-bold' : ''
                                }`}
                              >
                                <Heart className={`h-3 w-3 ${cmt.isLiked ? 'fill-current' : ''}`} />
                                <span className="tabular-nums">{cmt.likesCount || 0}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingTo({ id: cmt.id, name: cmt.userDisplayName });
                                  commentInputRef.current?.focus();
                                }}
                                className="flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Reply className="h-3 w-3" />
                                <span>{t('Reply')}</span>
                              </button>
                              {currentUser && cmt.userId === currentUser.id && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteMovieComment(cmt.id)}
                                  className="flex items-center gap-1 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {Array.isArray(cmt.replies) && cmt.replies.length > 0 && (
                          <div className="ml-6 space-y-1.5 border-l border-[var(--border-subtle)] pl-3">
                            {cmt.replies.map((rep) => (
                              <div
                                key={rep.id}
                                className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-2"
                              >
                                <div className="h-6 w-6 shrink-0 rounded-full overflow-hidden bg-[var(--accent-primary-soft)] flex items-center justify-center text-[10px] font-bold text-[var(--accent-primary)]">
                                  {rep.userAvatar ? (
                                    <img
                                      src={rep.userAvatar}
                                      alt={rep.userDisplayName}
                                      className="h-full w-full object-cover"
                                    />
                                  ) : (
                                    rep.userDisplayName.slice(0, 1).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <span className="text-[11px] font-bold text-[var(--text-primary)]">
                                    {rep.userDisplayName}
                                  </span>
                                  <p className="text-xs text-[var(--text-primary)] break-words">{rep.text}</p>
                                  <div className="mt-1 flex items-center gap-3 text-[10px] text-[var(--text-secondary)]">
                                    <button
                                      type="button"
                                      onClick={() => void handleLikeMovieComment(rep.id)}
                                      className={`flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer ${
                                        rep.isLiked ? 'text-rose-500 font-bold' : ''
                                      }`}
                                    >
                                      <Heart
                                        className={`h-2.5 w-2.5 ${rep.isLiked ? 'fill-current' : ''}`}
                                      />
                                      <span className="tabular-nums">{rep.likesCount || 0}</span>
                                    </button>
                                    {currentUser && rep.userId === currentUser.id && (
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteMovieComment(rep.id)}
                                        className="text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                                      >
                                        <Trash2 className="h-2.5 w-2.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Compact Multi-Server Row + Metadata + Episodes */}
            <div className="px-3 sm:px-6 py-3 space-y-3 bg-[var(--bg-surface)]">
              {availableStreams.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)] shrink-0 mr-1">
                    <Server className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    {t('Servers')}:
                  </span>
                  {availableStreams.map((srv, idx) => (
                    <button
                      key={`${srv.name}-${srv.url}-${idx}`}
                      type="button"
                      onClick={() => handleSelectServerIdx(idx)}
                      className={`h-7 shrink-0 rounded-md px-2.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        idx === selectedServerIdx
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                          : 'ml-glass-chip text-[var(--text-primary)]'
                      }`}
                    >
                      {srv.name} · {srv.label}
                      {srv.quality ? ` (${srv.quality})` : ''}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <h2 className="text-base sm:text-xl font-extrabold text-[var(--text-primary)]">
                  {activeMetaMovie?.title || playingMovie.title}
                  {playingMovie.episodeNumber
                    ? ` — S${playingMovie.seasonNumber || 1} E${playingMovie.episodeNumber}`
                    : ''}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  {[
                    activeMetaMovie?.rating || playingMovie.rating
                      ? `★ ${activeMetaMovie?.rating || playingMovie.rating}`
                      : null,
                    activeMetaMovie?.year || playingMovie.year || null,
                    activeMetaMovie?.runtime || playingMovie.runtime || playingMovie.duration || null,
                    activeMetaMovie?.country || playingMovie.country || playingMovie.regionLabel || null,
                    (activeMetaMovie?.genres || playingMovie.genres)?.length
                      ? (activeMetaMovie?.genres || playingMovie.genres)!.slice(0, 3).join(', ')
                      : playingMovie.genreLabel,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {(activeMetaMovie?.description || playingMovie.description) && (
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-3">
                    {playingMovie.episodeNumber && playingMovie.description
                      ? playingMovie.description
                      : activeMetaMovie?.description || playingMovie.description}
                  </p>
                )}
                {(activeMetaMovie?.cast?.length || activeMetaMovie?.director?.length) && (
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                    {activeMetaMovie?.cast?.length ? (
                      <span>
                        <strong className="text-[var(--text-primary)]">{t('Cast')}:</strong>{' '}
                        {activeMetaMovie.cast.slice(0, 5).join(', ')}
                      </span>
                    ) : null}
                    {activeMetaMovie?.director?.length ? (
                      <span>
                        <strong className="text-[var(--text-primary)]">{t('Director')}:</strong>{' '}
                        {activeMetaMovie.director.slice(0, 2).join(', ')}
                      </span>
                    ) : null}
                  </div>
                )}
              </div>

              {isLoadingDetail ? (
                <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
                  <span>{t('Loading...')}</span>
                </div>
              ) : null}

              {episodesList.length > 0 && (
                <div className="pt-1">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {t('Episodes')} ({filteredSeasonEpisodes.length})
                    </span>
                    {availableSeasons.length > 1 && (
                      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                        {availableSeasons.map((seasonNum) => (
                          <button
                            key={seasonNum}
                            type="button"
                            onClick={() => setSelectedSeason(seasonNum)}
                            className={`h-7 shrink-0 rounded px-2.5 text-[11px] font-bold cursor-pointer ${
                              seasonNum === selectedSeason
                                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                                : 'ml-glass-chip text-[var(--text-primary)]'
                            }`}
                          >
                            {t('Season')} {seasonNum}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {filteredSeasonEpisodes.map((ep) => {
                      const isPlayingEp =
                        playingMovie.id === ep.id ||
                        (playingMovie.seasonNumber === ep.seasonNumber &&
                          playingMovie.episodeNumber === ep.episodeNumber &&
                          Boolean(ep.episodeNumber));
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => {
                            void openTheater(
                              {
                                ...ep,
                                imdbId: ep.imdbId || activeMetaMovie?.imdbId || playingMovie.imdbId,
                                tmdbId: ep.tmdbId || activeMetaMovie?.tmdbId || playingMovie.tmdbId,
                                region: activeMetaMovie?.region || ep.region || playingMovie.region,
                                contentType:
                                  activeMetaMovie?.contentType || ep.contentType || 'series',
                              },
                              {
                                keepEpisodes: true,
                                seriesTitle: activeMetaMovie?.title || playingMovie.title,
                              }
                            );
                          }}
                          className={`w-44 shrink-0 rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                            isPlayingEp
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] hover:border-[var(--accent-primary-border)]'
                          }`}
                        >
                          <p className="text-[11px] font-bold text-[var(--accent-primary)] tabular-nums">
                            S{ep.seasonNumber || selectedSeason} · E{ep.episodeNumber || 1}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-xs font-semibold text-[var(--text-primary)]">
                            {ep.title}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
          {browseHeaderBlock}
        </>
      ) : null}

      {/* ================================================================= */}
      {/* MOVIES & SERIES BROWSE CATALOG ALWAYS ACCESSIBLE BELOW PLAYER     */}
      {/* ================================================================= */}
      <main className="mx-auto max-w-7xl px-3 sm:px-6 pt-4">
        {playingMovie && (
          <h2 className="mb-3 text-sm sm:text-base font-extrabold text-[var(--text-primary)] tracking-tight">
            {t('Browse More Movies & Series')}
          </h2>
        )}

        {isLoading ? (
          <div className="space-y-6">
            {!playingMovie && (
              <div className="h-[300px] sm:h-[400px] w-full animate-pulse rounded-2xl bg-[var(--bg-surface-alt)]" />
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <div className="aspect-[2/3] w-full animate-pulse rounded-xl bg-[var(--bg-surface-alt)]" />
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--bg-surface-alt)]" />
                </div>
              ))}
            </div>
          </div>
        ) : displayMovies.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-subtle)] ml-glass-elevated py-16 text-center px-4">
            <Film className="mb-2 h-8 w-8 text-[var(--text-muted)]" />
            <p className="text-sm font-bold text-[var(--text-primary)]">{t('No movies found matching your filters')}</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{t('Try another search or switch country/genre')}</p>
          </div>
        ) : showShelves ? (
          <div className="space-y-8">
            {/* Widescreen Cinema Hero Showcase */}
            {activeHeroMovie && (
              <section
                aria-label={t('Featured Cinema')}
                className="relative min-h-[310px] sm:min-h-[420px] w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-zinc-950 shadow-2xl"
              >
                {(activeHeroMovie.backdropUrl || activeHeroMovie.thumbnailUrl) && (
                  <img
                    src={activeHeroMovie.backdropUrl || activeHeroMovie.thumbnailUrl}
                    alt={activeHeroMovie.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover object-center transition-all duration-700"
                  />
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/60 to-black/25" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/95 via-black/65 to-transparent" />

                <div className="relative z-10 flex min-h-[310px] sm:min-h-[420px] flex-col justify-end p-5 sm:p-8 md:p-10">
                  <div className="max-w-2xl space-y-2.5 sm:space-y-3">
                    <p className="inline-block rounded-md bg-[var(--accent-primary)] px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-[var(--accent-primary-contrast)] shadow">
                      {t('Featured Cinema')}
                    </p>
                    <h2
                      className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight"
                      style={{ textWrap: 'balance' }}
                    >
                      {activeHeroMovie.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-zinc-200 tabular-nums">
                      {activeHeroMovie.rating ? (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {activeHeroMovie.rating}
                        </span>
                      ) : null}
                      {activeHeroMovie.rating && activeHeroMovie.year ? (
                        <span aria-hidden="true">·</span>
                      ) : null}
                      {activeHeroMovie.year ? <span>{activeHeroMovie.year}</span> : null}
                      {activeHeroMovie.typeLabel ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeHeroMovie.typeLabel}</span>
                        </>
                      ) : null}
                      {activeHeroMovie.genres?.length ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeHeroMovie.genres.slice(0, 3).join(', ')}</span>
                        </>
                      ) : activeHeroMovie.genreLabel ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeHeroMovie.genreLabel}</span>
                        </>
                      ) : null}
                    </div>
                    {activeHeroMovie.description && (
                      <p className="line-clamp-2 text-xs sm:text-sm leading-relaxed text-zinc-200 max-w-xl">
                        {activeHeroMovie.description}
                      </p>
                    )}

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => void openTheater(activeHeroMovie)}
                        className="inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-5 text-xs sm:text-sm font-bold text-[var(--accent-primary-contrast)] shadow-lg hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        <span>{t('Play Now')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleWatchlist(activeHeroMovie)}
                        className={`inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                          watchlistIds.has(activeHeroMovie.id)
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                            : 'border-white/25 bg-black/55 text-white hover:bg-white/15 backdrop-blur-sm'
                        }`}
                      >
                        <Bookmark
                          className={`h-4 w-4 ${
                            watchlistIds.has(activeHeroMovie.id) ? 'fill-current' : ''
                          }`}
                        />
                        <span>
                          {watchlistIds.has(activeHeroMovie.id) ? t('Saved') : t('Save')}
                        </span>
                      </button>
                    </div>
                  </div>

                  {heroMovies.length > 1 && (
                    <div className="mt-4 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-1.5">
                        {heroMovies.map((hm, idx) => (
                          <button
                            key={hm.id}
                            type="button"
                            aria-label={hm.title}
                            onClick={() => setHeroIndex(idx)}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              idx === heroIndex % heroMovies.length
                                ? 'w-7 bg-[var(--accent-primary)]'
                                : 'w-2.5 bg-white/35 hover:bg-white/60'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={t('Previous')}
                          onClick={() =>
                            setHeroIndex(
                              (prev) => (prev - 1 + heroMovies.length) % heroMovies.length
                            )
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-black/60 text-white hover:bg-white/15 cursor-pointer"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={t('Next')}
                          onClick={() =>
                            setHeroIndex((prev) => (prev + 1) % heroMovies.length)
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-black/60 text-white hover:bg-white/15 cursor-pointer"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Continue Watching Shelf (Persistent Timestamp Resume) */}
            {continueWatchingList.length > 0 && (
              <section>
                <h2 className="mb-3 text-base sm:text-lg font-extrabold text-[var(--text-primary)] tracking-tight">
                  {t('Continue Watching')}
                </h2>
                <div className="flex gap-3.5 overflow-x-auto no-scrollbar snap-x pb-1">
                  {continueWatchingList.map((entry) => {
                    const m = entry.movie;
                    const pct =
                      entry.duration > 0
                        ? Math.max(5, Math.min(99, (entry.seconds / entry.duration) * 100))
                        : 25;
                    const watchedMin = Math.max(1, Math.round(entry.seconds / 60));
                    return (
                      <div
                        key={`cw-${m.id}`}
                        onClick={() => void openTheater(m)}
                        className="group relative w-[210px] sm:w-[250px] shrink-0 snap-start cursor-pointer"
                      >
                        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] group-hover:border-[var(--accent-primary-border)] transition-colors">
                          {(m.backdropUrl || m.thumbnailUrl) && !failedThumbs[m.id] ? (
                            <img
                              src={m.backdropUrl || m.thumbnailUrl}
                              alt={m.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-[var(--bg-surface-alt)]">
                              <Film className="h-7 w-7 text-[var(--accent-primary)]" />
                            </div>
                          )}
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] shadow-xl">
                              <Play className="ml-0.5 h-4 w-4 fill-current" />
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label="Remove from Continue Watching"
                            onClick={(e) => handleRemoveProgress(m.id, e)}
                            className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-md bg-black/75 text-zinc-200 opacity-0 group-hover:opacity-100 hover:bg-black hover:text-white transition-opacity cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                            <div
                              className="h-full bg-[var(--accent-primary)]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <div className="mt-1.5 px-0.5">
                          <h3 className="line-clamp-1 text-xs sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                            {m.title}
                          </h3>
                          <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                            {t('Resume')} · {watchedMin}m
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Ranked Top 10 Today Shelf */}
            {topTenTrending.length > 0 && (
              <section>
                <h2 className="mb-3 text-base sm:text-lg font-extrabold text-[var(--text-primary)] tracking-tight">
                  {t('Top 10 Today')}
                </h2>
                <div className="flex gap-4 overflow-x-auto no-scrollbar snap-x pb-1">
                  {topTenTrending.map((m, idx) => (
                    <div
                      key={`top10-${m.id}`}
                      className="flex shrink-0 snap-start items-end"
                    >
                      <span
                        aria-hidden="true"
                        className="select-none pr-1.5 text-[64px] sm:text-[82px] font-extrabold leading-[0.82] tracking-tighter text-[var(--text-primary)] opacity-20 tabular-nums"
                      >
                        {idx + 1}
                      </span>
                      <div className="w-[132px] sm:w-[156px]">
                        {renderPosterCard(m)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {shelves.map((shelf) => (
              <section key={shelf.id}>
                <h2 className="mb-3 text-base sm:text-lg font-extrabold text-[var(--text-primary)] tracking-tight">
                  {shelf.title}
                </h2>
                <div className="flex gap-3.5 overflow-x-auto no-scrollbar snap-x pb-1">
                  {shelf.items.map((m) => (
                    <div key={`${shelf.id}-${m.id}`} className="w-[140px] sm:w-[168px] shrink-0 snap-start">
                      {renderPosterCard(m)}
                    </div>
                  ))}
                </div>
              </section>
            ))}

            <section>
              <h2 className="mb-3 text-base sm:text-lg font-extrabold text-[var(--text-primary)] tracking-tight">
                {t('Browse More Movies & Series')}
              </h2>
              <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                {displayMovies.map((m) => renderPosterCard(m))}
              </div>
            </section>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
            {displayMovies.map((m) => renderPosterCard(m))}
          </div>
        )}

        <div ref={sentinelRef} className="h-10 w-full flex items-center justify-center mt-4">
          {isLoadingMore && <Loader2 className="h-5 w-5 animate-spin text-[var(--accent-primary)]" />}
        </div>
      </main>
    </div>
  );
};
