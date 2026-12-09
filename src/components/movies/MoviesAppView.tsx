import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronRight,
  Clapperboard,
  Film,
  Flame,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  api,
  type MovieCatalogItem,
  type MovieDetailResult,
  type MovieFormatType,
  type MovieGenre,
  type MovieRegion,
} from '../../api';
import { useBackHandler } from '../../hooks/useBackNavigation';
import {
  buildYouTubeEmbedUrl,
  parseYTInfoMessage,
  registerYTListeningHandshake,
  sendYTCommand,
} from '../../utils/youtubePlayerBridge';

interface MoviesAppViewProps {
  onBack: () => void;
}

const WATCHLIST_STORAGE_KEY = 'motherland_movie_house_watchlist_v2';

const REGION_TABS: Array<{ key: MovieRegion; label: string }> = [
  { key: 'all', label: 'সব' },
  { key: 'bangla_bd', label: 'বাংলাদেশ' },
  { key: 'india', label: 'ভারত' },
  { key: 'pakistan', label: 'পাকিস্তান' },
  { key: 'nepal', label: 'নেপাল' },
  { key: 'china', label: 'চায়না' },
  { key: 'korea', label: 'কোরিয়ান' },
  { key: 'japan', label: 'জাপানি' },
  { key: 'hollywood', label: 'হলিউড' },
];

const GENRE_TABS: Array<{ key: MovieGenre; label: string }> = [
  { key: 'all', label: 'সব ধরন' },
  { key: 'adventure', label: 'অ্যাডভেঞ্চার' },
  { key: 'action', label: 'অ্যাকশন' },
  { key: 'comedy', label: 'কমেডি' },
  { key: 'drama', label: 'ড্রামা' },
  { key: 'scifi', label: 'সাই-ফাই' },
  { key: 'romance', label: 'রোমান্স' },
  { key: 'thriller', label: 'থ্রিলার' },
];

const FORMAT_TABS: Array<{ key: MovieFormatType; label: string }> = [
  { key: 'all', label: 'সব' },
  { key: 'movie', label: 'মুভি' },
  { key: 'drama_series', label: 'ড্রামা / সিরিজ' },
];

function formatPlaybackSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

// Custom Spotless Cinema Player for YouTube sources:
// Disables native controls (`controls: false`), blocks hover chrome (`pointer-events-none`),
// hides startup/pause profile+title bar behind clean cover artwork, and provides crisp custom controls
// with ZERO profile pic, ZERO title overlay, ZERO settings gear icon inside the screen!
const SpotlessYouTubeCinemaPlayer: React.FC<{
  youtubeId: string;
  thumbnailUrl?: string;
}> = ({ youtubeId, thumbnailUrl }) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [playerState, setPlayerState] = useState<number>(-1);
  const [hasSettledPlaying, setHasSettledPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showHud, setShowHud] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const settleTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);

  const embedSrc = useMemo(
    () =>
      buildYouTubeEmbedUrl(youtubeId, {
        autoplay: true,
        controls: false,
        mute: false,
        nocookie: true,
      }),
    [youtubeId]
  );

  useEffect(() => {
    setPlayerState(-1);
    setHasSettledPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setShowHud(false);
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
  }, [youtubeId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const info = parseYTInfoMessage(event, iframeRef.current);
      if (!info) return;
      if (typeof info.currentTime === 'number') setCurrentTime(info.currentTime);
      if (typeof info.duration === 'number' && info.duration > 0) setDuration(info.duration);
      if (typeof info.muted === 'boolean') setIsMuted(info.muted);
      if (typeof info.playerState === 'number') {
        setPlayerState(info.playerState);
        if (info.playerState === 1) {
          if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = window.setTimeout(() => {
            setHasSettledPlaying(true);
          }, 950);
        } else {
          if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
          setHasSettledPlaying(false);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const bumpHud = useCallback(() => {
    setShowHud(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setShowHud(false);
    }, 3400);
  }, []);

  const togglePlayPause = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (playerState === 1) {
      sendYTCommand(iframeRef.current, 'pauseVideo');
    } else {
      sendYTCommand(iframeRef.current, 'playVideo');
    }
    bumpHud();
  };

  const seekRelative = (deltaSec: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = Math.max(0, currentTime + deltaSec);
    setCurrentTime(target);
    sendYTCommand(iframeRef.current, 'seekTo', [target, true]);
    bumpHud();
  };

  const handleSliderSeek = (val: number) => {
    setCurrentTime(val);
    sendYTCommand(iframeRef.current, 'seekTo', [val, true]);
    bumpHud();
  };

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    sendYTCommand(iframeRef.current, nextMuted ? 'mute' : 'unMute');
    bumpHud();
  };

  const toggleFullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        void stageRef.current?.requestFullscreen?.();
      }
    } catch {
      // Ignore fullscreen error in embedded environments
    }
    bumpHud();
  };

  const isPlaying = playerState === 1;
  const showShieldCover = !hasSettledPlaying;

  return (
    <div
      ref={stageRef}
      onClick={() => {
        if (!isPlaying) {
          sendYTCommand(iframeRef.current, 'playVideo');
        }
        bumpHud();
      }}
      className="relative w-full h-full bg-black overflow-hidden select-none cursor-pointer group"
    >
      {/* Frameless pointer-events-none YouTube embed without controls or bottom gear icon */}
      <iframe
        ref={iframeRef}
        key={youtubeId}
        src={embedSrc}
        title="Cinema Video"
        onLoad={() => registerYTListeningHandshake(iframeRef.current, 1)}
        className="w-full h-full border-0 pointer-events-none"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
        allowFullScreen
      />

      {/* Clean Cover Shield while loading or paused — ZERO profile pic, ZERO video title, ZERO YouTube logo */}
      {showShieldCover && (
        <div className="absolute inset-0 bg-black flex items-center justify-center transition-opacity duration-300">
          {thumbnailUrl && (
            <img
              src={thumbnailUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-55"
            />
          )}
          <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
            {isPlaying || playerState === 3 ? (
              <div className="w-12 h-12 rounded-full bg-black/60 border border-white/15 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#00D676]" />
              </div>
            ) : (
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label="Play video"
                className="w-14 h-14 rounded-full bg-[#00D676] hover:bg-[#00C069] text-[#051B11] shadow-2xl flex items-center justify-center transition-transform hover:scale-105"
              >
                <Play className="w-6 h-6 fill-current ml-0.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Clean Spotless Custom Control Bar (ONLY Play/Pause, Seek, Mute, Fullscreen — NO settings icon!) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 px-3 sm:px-4 pt-8 pb-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent transition-opacity duration-200 ${
          showHud || !isPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto'
        }`}
      >
        {/* Seek Progress Bar */}
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-[10px] font-semibold text-zinc-200 tabular-nums w-11">
            {formatPlaybackSec(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration > 0 ? Math.floor(duration) : 100}
            value={Math.min(Math.floor(currentTime), duration > 0 ? Math.floor(duration) : 100)}
            onChange={(e) => handleSliderSeek(Number(e.target.value))}
            aria-label="Seek timeline"
            className="flex-1 h-1 accent-[#00D676] cursor-pointer"
          />
          <span className="text-[10px] font-semibold text-zinc-400 tabular-nums w-11 text-right">
            {duration > 0 ? formatPlaybackSec(duration) : '--:--'}
          </span>
        </div>

        {/* Clean Icon Buttons */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-white"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
            </button>
            <button
              type="button"
              onClick={(e) => seekRelative(-10, e)}
              aria-label="Rewind 10 seconds"
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-zinc-200"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={(e) => seekRelative(10, e)}
              aria-label="Forward 10 seconds"
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-zinc-200"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-zinc-200"
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Toggle fullscreen"
              className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center text-zinc-200"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function loadWatchlist(): MovieCatalogItem[] {
  try {
    const raw =
      localStorage.getItem(WATCHLIST_STORAGE_KEY) ||
      localStorage.getItem('motherland_movie_watchlist_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const MoviesAppView: React.FC<MoviesAppViewProps> = ({ onBack }) => {
  const [region, setRegion] = useState<MovieRegion>('all');
  const [genre, setGenre] = useState<MovieGenre>('all');
  const [formatType, setFormatType] = useState<MovieFormatType>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [showWatchlistOnly, setShowWatchlistOnly] = useState(false);

  const [movies, setMovies] = useState<MovieCatalogItem[]>([]);
  const [suggestions, setSuggestions] = useState<MovieCatalogItem[]>([]);
  const [heroIndex, setHeroIndex] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [watchlist, setWatchlist] = useState<MovieCatalogItem[]>(loadWatchlist);

  // মুভি হাউস Theater Modal State
  const [playingMovie, setPlayingMovie] = useState<MovieCatalogItem | null>(null);
  const [detailData, setDetailData] = useState<MovieDetailResult>({ episodes: [], related: [] });
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [activeEpIndex, setActiveEpIndex] = useState<number>(0);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(
    'movies-theater-modal',
    Boolean(playingMovie),
    () => setPlayingMovie(null),
    35
  );
  useBackHandler('movies-hub-view', !playingMovie, onBack, 12);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setActiveQuery(searchInput.trim());
    }, 360);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (showWatchlistOnly) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setPage(1);
    setHeroIndex(0);
    api
      .getMoviesCatalog({
        region,
        type: formatType,
        genre,
        q: activeQuery,
        page: 1,
      })
      .then((res) => {
        if (!cancelled) {
          setMovies(Array.isArray(res?.items) ? res.items : []);
          setSuggestions(Array.isArray(res?.suggestions) ? res.suggestions : []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMovies([]);
          setSuggestions([]);
        }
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
      });
      const incoming = Array.isArray(res?.items) ? res.items : [];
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

  // Continuous bottom auto-load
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
      { threshold: 0.05, rootMargin: '650px' }
    );
    obs.observe(sentinel);
    return () => obs.disconnect();
  }, [showWatchlistOnly, isLoading, movies.length, isLoadingMore, handleLoadMore]);

  const heroPool = useMemo(() => {
    const base = suggestions.length > 0 ? suggestions : movies.slice(0, 6);
    return base.slice(0, 6);
  }, [suggestions, movies]);

  // Subtle auto-rotate featured hero showcase every 6.5s when browsing
  useEffect(() => {
    if (heroPool.length <= 1 || playingMovie || showWatchlistOnly || activeQuery) return;
    const timer = window.setInterval(() => {
      setHeroIndex((idx) => (idx + 1) % heroPool.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [heroPool.length, playingMovie, showWatchlistOnly, activeQuery]);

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

  const openMovieTheater = useCallback(
    async (movie: MovieCatalogItem, preserveEpisodes = false, epIdx = 0) => {
      setPlayingMovie(movie);
      setActiveEpIndex(epIdx);
      if (!preserveEpisodes) {
        setDetailData({ episodes: [], related: [] });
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
            youtubeId: movie.youtubeId,
            embedUrl: movie.embedUrl,
            videoUrl: movie.videoUrl,
          });
          setDetailData(detail);
          // Sync active episode index to exact playing item (defaults cleanly to Episode 1 at index 0)
          const matchedIdx = (detail.episodes || []).findIndex((e) => e.id === movie.id);
          setActiveEpIndex(matchedIdx >= 0 ? matchedIdx : 0);
        } finally {
          setIsLoadingDetail(false);
        }
      }
    },
    []
  );

  const visibleMovies = useMemo(() => {
    if (!showWatchlistOnly) return movies;
    return watchlist.filter((m) => {
      if (region !== 'all' && m.region !== region) return false;
      if (genre !== 'all' && m.genre !== genre) return false;
      if (!activeQuery) return true;
      return `${m.title} ${m.genreLabel || ''} ${m.regionLabel}`
        .toLowerCase()
        .includes(activeQuery.toLowerCase());
    });
  }, [showWatchlistOnly, watchlist, movies, region, genre, activeQuery]);

  // Multi-country horizontal shelves when browsing Home ("সব" + no search query)
  const regionShelves = useMemo(() => {
    if (showWatchlistOnly || activeQuery || region !== 'all' || visibleMovies.length === 0) {
      return [];
    }
    const groups: Array<{
      key: string;
      targetRegion?: MovieRegion;
      title: string;
      items: MovieCatalogItem[];
    }> = [
      {
        key: 'suggested',
        title: 'আপনার জন্য সাজেস্ট',
        items: (suggestions.length > 0 ? suggestions : visibleMovies).slice(0, 12),
      },
      {
        key: 'bangla_bd',
        targetRegion: 'bangla_bd',
        title: 'বাংলাদেশ সিনেমা ও নাটক',
        items: visibleMovies.filter((m) => m.region === 'bangla_bd').slice(0, 14),
      },
      {
        key: 'india',
        targetRegion: 'india',
        title: 'ভারত — বাংলা ও হিন্দি-সাউথ ডাবিং',
        items: visibleMovies.filter((m) => m.region === 'india').slice(0, 14),
      },
      {
        key: 'korea',
        targetRegion: 'korea',
        title: 'কোরিয়ান ড্রামা ও মুভি (হিন্দি ডাবিং)',
        items: visibleMovies.filter((m) => m.region === 'korea').slice(0, 14),
      },
      {
        key: 'china',
        targetRegion: 'china',
        title: 'চায়না ও উক্সিয়া (হিন্দি ডাবিং)',
        items: visibleMovies.filter((m) => m.region === 'china').slice(0, 14),
      },
      {
        key: 'japan',
        targetRegion: 'japan',
        title: 'জাপানি মুভি ও অ্যানিমে (হিন্দি ডাবিং)',
        items: visibleMovies.filter((m) => m.region === 'japan').slice(0, 14),
      },
      {
        key: 'pakistan_nepal',
        title: 'পাকিস্তান ও নেপাল',
        items: visibleMovies
          .filter((m) => m.region === 'pakistan' || m.region === 'nepal')
          .slice(0, 14),
      },
      {
        key: 'hollywood',
        targetRegion: 'hollywood',
        title: 'হলিউড (হিন্দি ডাবিং)',
        items: visibleMovies.filter((m) => m.region === 'hollywood').slice(0, 14),
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [showWatchlistOnly, activeQuery, region, visibleMovies, suggestions]);

  // Spotless poster card: ZERO overlaid badges, channel pics, names, or icons inside poster cover.
  // Title + subtle Genre label rendered neatly beneath the poster artwork.
  const renderPosterCard = (movie: MovieCatalogItem, compactHorizontal = false) => {
    const thumbBroken = Boolean(failedThumbs[movie.id]);
    const genreLabel = movie.genreLabel || 'ড্রামা';
    return (
      <button
        key={movie.id}
        type="button"
        onClick={() => void openMovieTheater(movie)}
        className={`group text-left focus:outline-none ${
          compactHorizontal ? 'w-[136px] sm:w-[164px] shrink-0' : 'w-full'
        }`}
      >
        <div className="w-full aspect-[3/4] rounded-xl overflow-hidden bg-[#151A26] border border-white/5 group-hover:border-[#00D676]/60 transition-colors">
          {!thumbBroken && movie.thumbnailUrl ? (
            <img
              src={movie.thumbnailUrl}
              alt={movie.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setFailedThumbs((p) => ({ ...p, [movie.id]: true }))}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#1A2233] via-[#121622] to-[#0B0D14] flex items-center justify-center">
              <Film className="w-7 h-7 text-zinc-600" />
            </div>
          )}
        </div>
        <p className="mt-1.5 text-xs sm:text-[13px] font-medium text-zinc-100 leading-snug line-clamp-2 text-left group-hover:text-[#00D676] transition-colors">
          {movie.title}
        </p>
        <p className="mt-0.5 text-[10px] sm:text-[11px] font-medium text-zinc-400 truncate text-left">
          {genreLabel}
        </p>
      </button>
    );
  };

  const activeHeroMovie = heroPool[heroIndex] || heroPool[0] || null;
  const episodesList = detailData.episodes || [];
  const hasPlayingInEpisodes = playingMovie
    ? episodesList.some((e) => e.id === playingMovie.id)
    : false;

  return (
    <div
      data-testid="movies-app-view"
      className="min-h-[85vh] -mx-2 sm:-mx-4 px-3 sm:px-5 pt-2 pb-28 bg-[#0B0D14] text-zinc-100 rounded-2xl space-y-5"
    >
      {/* মুভি হাউস Top Navigation & Search */}
      <div className="sticky top-[56px] z-20 -mx-3 sm:-mx-5 px-3 sm:px-5 py-3 bg-[#0B0D14]/95 backdrop-blur-md border-b border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[42px] min-w-[42px] rounded-xl bg-[#151A26] hover:bg-[#1E2536] border border-white/10 flex items-center justify-center text-zinc-100"
              aria-label="Back to feed"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#00D676] text-[#051B11] flex items-center justify-center shrink-0">
                <Clapperboard className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white truncate">
                  মুভি হাউস
                </h1>
              </div>
            </div>
          </div>

          {/* Desktop Search Bar */}
          <div className="hidden sm:block flex-1 max-w-md mx-4 relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="মুভি, বাংলা নাটক, হিন্দি ডাবিং ড্রামা বা সিরিজ খুঁজুন..."
              className="w-full min-h-[40px] pl-10 pr-9 py-1.5 rounded-xl bg-[#151A26] border border-white/10 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#00D676]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setActiveQuery('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white"
                aria-label="Clear movie search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowWatchlistOnly((v) => !v)}
            className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors shrink-0 ${
              showWatchlistOnly
                ? 'bg-[#00D676] text-[#051B11] border-[#00D676]'
                : 'bg-[#151A26] text-zinc-100 border-white/10 hover:border-white/20'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>তালিকা ({watchlist.length})</span>
          </button>
        </div>

        {/* Mobile Search Bar */}
        <div className="sm:hidden relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="মুভি, কোরিয়ান-চায়না হিন্দি ডাবিং বা নাটক খুঁজুন..."
            className="w-full min-h-[42px] pl-10 pr-10 py-2 rounded-xl bg-[#151A26] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#00D676]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setActiveQuery('');
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white"
              aria-label="Clear movie search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Region Filter Row + Format Row */}
        {!showWatchlistOnly && (
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {REGION_TABS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setRegion(r.key)}
                    className={`min-h-[34px] px-3.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition-colors shrink-0 ${
                      region === r.key
                        ? 'bg-[#00D676] text-[#051B11]'
                        : 'bg-[#151A26] text-zinc-300 hover:text-white border border-white/5'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {FORMAT_TABS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setFormatType(f.key)}
                    className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                      formatType === f.key
                        ? 'bg-white text-[#0B0D14]'
                        : 'bg-[#151A26] text-zinc-400 hover:text-zinc-200 border border-white/5'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Genre Filter Row */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {GENRE_TABS.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => setGenre(g.key)}
                  className={`min-h-[28px] px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors shrink-0 ${
                    genre === g.key
                      ? 'bg-emerald-500/20 text-[#00D676] border border-[#00D676]/45'
                      : 'bg-[#121622] text-zinc-400 hover:text-zinc-200 border border-white/5'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      {isLoading ? (
        <div className="space-y-5">
          <div className="h-48 sm:h-60 rounded-2xl bg-[#151A26] animate-pulse" />
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div key={idx} className="space-y-2 animate-pulse">
                <div className="aspect-[3/4] rounded-xl bg-[#151A26]" />
                <div className="h-3 w-4/5 rounded bg-[#151A26]" />
              </div>
            ))}
          </div>
        </div>
      ) : visibleMovies.length === 0 ? (
        <div className="rounded-2xl bg-[#131722] border border-white/10 p-12 text-center space-y-3">
          <Tv className="w-9 h-9 text-zinc-500 mx-auto" />
          <p className="text-sm font-bold text-white">
            {showWatchlistOnly ? 'আপনার ওয়াচলিস্ট এখনও খালি' : 'এই বিভাগে কোনো মুভি বা নাটক পাওয়া যায়নি'}
          </p>
          <p className="text-xs text-zinc-400">অন্য দেশ, ধরন বা নাম লিখে খুঁজুন।</p>
        </div>
      ) : (
        <div className="space-y-7">
          {/* Movie House Featured Showcase (Clean Cover Art + Text Outside Artwork) */}
          {!showWatchlistOnly && !activeQuery && activeHeroMovie && (
            <section className="rounded-2xl bg-gradient-to-br from-[#141A28] via-[#101420] to-[#0D1018] border border-white/10 overflow-hidden">
              <div className="grid grid-cols-1 sm:grid-cols-12 items-stretch">
                {/* Clean Poster / Scene Artwork — ZERO overlaid text or avatars */}
                <button
                  type="button"
                  onClick={() => void openMovieTheater(activeHeroMovie)}
                  className="sm:col-span-5 md:col-span-4 aspect-video sm:aspect-[16/10] bg-black overflow-hidden focus:outline-none"
                >
                  {!failedThumbs[activeHeroMovie.id] && activeHeroMovie.thumbnailUrl ? (
                    <img
                      src={activeHeroMovie.thumbnailUrl}
                      alt={activeHeroMovie.title}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedThumbs((p) => ({ ...p, [activeHeroMovie.id]: true }))
                      }
                      className="w-full h-full object-cover hover:scale-[1.02] transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-[#151A26]">
                      <Film className="w-10 h-10 text-zinc-600" />
                    </div>
                  )}
                </button>

                {/* Text & Action Outside Artwork */}
                <div className="sm:col-span-7 md:col-span-8 p-4 sm:p-6 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[11px] font-bold text-[#00D676]">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>আপনার জন্য নির্বাচিত</span>
                      <span className="text-zinc-500">·</span>
                      <span className="text-zinc-300">{activeHeroMovie.genreLabel}</span>
                    </div>
                    <h2 className="text-base sm:text-xl font-extrabold text-white line-clamp-2 leading-snug">
                      {activeHeroMovie.title}
                    </h2>
                    {activeHeroMovie.description && (
                      <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
                        {activeHeroMovie.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => void openMovieTheater(activeHeroMovie)}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#00D676] hover:bg-[#00C069] text-[#051B11] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>এখনই দেখুন</span>
                    </button>

                    {heroPool.length > 1 && (
                      <div className="flex items-center gap-1.5">
                        {heroPool.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setHeroIndex(idx)}
                            aria-label={`Featured movie ${idx + 1}`}
                            className={`h-1.5 rounded-full transition-all ${
                              idx === heroIndex
                                ? 'w-5 bg-[#00D676]'
                                : 'w-1.5 bg-zinc-600 hover:bg-zinc-400'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Horizontal Multi-Region Shelves */}
          {regionShelves.length > 0 && (
            <div className="space-y-6">
              {regionShelves.map((shelf, sIdx) => (
                <section key={shelf.key} className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-1.5">
                      {sIdx === 0 && <Flame className="w-4 h-4 text-[#00D676]" />}
                      <span>{shelf.title}</span>
                    </h2>
                    {shelf.targetRegion && (
                      <button
                        type="button"
                        onClick={() => setRegion(shelf.targetRegion!)}
                        className="text-xs font-semibold text-[#00D676] inline-flex items-center gap-0.5 hover:underline"
                      >
                        <span>সব দেখুন</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                    {shelf.items.map((movie) => renderPosterCard(movie, true))}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* Dense Poster Grid */}
          <section className="space-y-3">
            <h2 className="text-sm sm:text-base font-extrabold text-white">
              {showWatchlistOnly
                ? 'সংরক্ষিত তালিকা'
                : activeQuery
                  ? `"${activeQuery}" অনুসন্ধানের ফলাফল`
                  : region === 'all' && genre === 'all'
                    ? 'সব মুভি, নাটক ও সিরিজ'
                    : `${REGION_TABS.find((r) => r.key === region)?.label || ''} ${
                        genre !== 'all' ? `· ${GENRE_TABS.find((g) => g.key === genre)?.label || ''}` : ''
                      }`}
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-x-3 gap-y-4">
              {visibleMovies.map((movie) => renderPosterCard(movie, false))}
            </div>
          </section>

          {!showWatchlistOnly && (
            <div ref={sentinelRef} className="pt-2 pb-4 text-center">
              <button
                type="button"
                onClick={() => void handleLoadMore()}
                disabled={isLoadingMore}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-[#151A26] hover:bg-[#1E2536] border border-white/10 text-xs font-bold text-zinc-200 inline-flex items-center gap-2"
              >
                {isLoadingMore ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#00D676]" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-[#00D676]" />
                )}
                <span>আরও মুভি ও নাটক লোড করুন</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* মুভি হাউস Cinema Detail & Spotless Player Modal */}
      {playingMovie && (
        <div
          data-testid="movie-theater-modal"
          className="fixed inset-0 z-50 bg-[#0B0D14] text-zinc-100 flex flex-col overflow-hidden"
        >
          <header className="px-3 sm:px-5 py-2.5 bg-[#121622] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setPlayingMovie(null)}
                className="min-w-[42px] min-h-[42px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center"
                aria-label="Close cinema player"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">
                  {playingMovie.title}
                </h2>
                <p className="text-[11px] text-zinc-400 truncate">
                  {[playingMovie.regionLabel, playingMovie.genreLabel, playingMovie.typeLabel]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => toggleWatchlist(playingMovie)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 ${
                watchlistIds.has(playingMovie.id)
                  ? 'bg-[#00D676] text-[#051B11]'
                  : 'bg-white/10 hover:bg-white/15 text-white'
              }`}
            >
              <Bookmark
                className={`w-4 h-4 ${watchlistIds.has(playingMovie.id) ? 'fill-current' : ''}`}
              />
              <span>{watchlistIds.has(playingMovie.id) ? 'সংরক্ষিত' : 'তালিকায় রাখুন'}</span>
            </button>
          </header>

          <div className="flex-1 overflow-y-auto">
            <div className="max-w-5xl mx-auto p-3 sm:p-5 space-y-6">
              {/* Spotless Theater Screen — ZERO overlay text, channel avatars, title, or settings icons */}
              <div className="w-full aspect-video rounded-2xl overflow-hidden bg-black border border-white/10 shadow-2xl">
                {playingMovie.youtubeId ? (
                  <SpotlessYouTubeCinemaPlayer
                    youtubeId={playingMovie.youtubeId}
                    thumbnailUrl={playingMovie.thumbnailUrl}
                  />
                ) : playingMovie.embedUrl ? (
                  <iframe
                    key={playingMovie.embedUrl}
                    src={playingMovie.embedUrl}
                    title={playingMovie.title}
                    className="w-full h-full border-0"
                    allow="autoplay; fullscreen; picture-in-picture"
                    allowFullScreen
                  />
                ) : playingMovie.videoUrl ? (
                  <video
                    key={playingMovie.videoUrl}
                    src={playingMovie.videoUrl}
                    poster={playingMovie.thumbnailUrl}
                    controls
                    controlsList="nodownload noplaybackrate"
                    disablePictureInPicture
                    autoPlay
                    playsInline
                    className="w-full h-full bg-black"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-zinc-400 text-sm">
                    ভিডিও প্লে করা যাচ্ছে না
                  </div>
                )}
              </div>

              {/* Clean Metadata Below Player */}
              <div className="space-y-1.5">
                <h2 className="text-lg sm:text-xl font-extrabold text-white">
                  {playingMovie.title}
                </h2>
                {playingMovie.description && (
                  <p className="text-xs text-zinc-400 leading-relaxed line-clamp-3">
                    {playingMovie.description}
                  </p>
                )}
              </div>

              {/* Numbered Episodes Grid (Episode 1 included & highlighted properly) */}
              {isLoadingDetail ? (
                <div className="py-4 flex items-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#00D676]" />
                  <span>পর্ব ও সম্পর্কিত মুভি লোড হচ্ছে...</span>
                </div>
              ) : (
                <>
                  {episodesList.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-extrabold text-white">পর্বসমূহ (Episodes)</h3>
                        <span className="text-xs text-zinc-400">{episodesList.length}টি পর্ব</span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {episodesList.map((ep, idx) => {
                          const selected = hasPlayingInEpisodes
                            ? playingMovie.id === ep.id
                            : idx === activeEpIndex;
                          return (
                            <button
                              key={ep.id}
                              type="button"
                              onClick={() => void openMovieTheater(ep, true, idx)}
                              title={ep.title}
                              className={`min-w-[48px] h-[44px] px-3 rounded-xl font-bold text-xs transition-colors border ${
                                selected
                                  ? 'bg-[#00D676] text-[#051B11] border-[#00D676]'
                                  : 'bg-[#151A26] hover:bg-[#1E2536] text-zinc-100 border-white/10'
                              }`}
                            >
                              {idx + 1}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {detailData.related.length > 0 && (
                    <section className="space-y-3 pb-6">
                      <h3 className="text-sm font-extrabold text-white">আরও দেখুন</h3>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-x-3 gap-y-4">
                        {detailData.related.map((rel) => renderPosterCard(rel, false))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
