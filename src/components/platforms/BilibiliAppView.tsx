import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleDollarSign,
  Compass,
  Home,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Tv,
  User,
  X,
} from 'lucide-react';
import { api } from '../../api';
import type { PlatformSource, Post, ReactionType } from '../../types';
import { FIRE_REACTIONS } from '../../data/fireEmojiCatalog';
import { BoostIcon, FireLikeIcon, TalkIcon, VaultIcon } from '../fire/MotherlandIcons';
import { SupportButton } from '../common/SupportButton';
import { TranslatableText } from '../common/ExpandableTranslatableText';
import { BilibiliBrandIcon } from './PlatformBrandIcons';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../../utils/videoStallRecovery';
import { warmVideoStreamFast, yieldPrewarmForActivePlayback } from '../../utils/instantVideoPreloader';
import { unwrapDirectMediaUrl } from '../../services/standaloneSocialFeedService';
import {
  formatCompactCount,
  formatDurationLabel,
  PlatformQuickSwitcher,
  SafeAvatarImg,
  SafeThumbImg,
  type PlatformWorkspaceProps,
} from './platformTypes';

type BiliTopTab = 'recommend' | 'popular' | 'anime' | 'tech' | 'life' | 'gaming';
type BiliBottomTab = 'home' | 'dynamic' | 'favorites' | 'mine';

const BILI_DANMAKU_SAMPLES = [
  '2333333',
  '前方高能预警!',
  'UP主太强了!',
  '打卡支持',
  '好好看啊',
  '一键三连已投币',
  '画质真清晰',
];

const DANMAKU_OFFSET_CLASSES = ['pl-2', 'pl-12', 'pl-24', 'pl-36'];

export const BilibiliAppView: React.FC<PlatformWorkspaceProps> = ({
  currentUser,
  isCommentsOpen = false,
  onBackToSuperApp,
  onSelectPlatform,
  onOpenAuth,
  onOpenCreate,
  onOpenComments,
  onOpenCreator,
  onReact,
  onToggleSave,
  onSharePost,
}) => {
  const [topTab, setTopTab] = useState<BiliTopTab>('recommend');
  const [bottomTab, setBottomTab] = useState<BiliBottomTab>('home');
  const [videos, setVideos] = useState<Post[]>([]);
  const [searchCreators, setSearchCreators] = useState<
    Array<{
      id: string;
      displayName: string;
      username: string;
      avatar: string;
      source: PlatformSource;
    }>
  >([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [activeWatch, setActiveWatch] = useState<Post | null>(null);
  const [danmakuOn, setDanmakuOn] = useState(true);
  const [danmakuInput, setDanmakuInput] = useState('');
  const [customDanmaku, setCustomDanmaku] = useState<string[]>([]);
  const [userReactions, setUserReactions] = useState<Record<string, ReactionType>>({});
  const [watchPickerOpen, setWatchPickerOpen] = useState(false);
  const [coinedIds, setCoinedIds] = useState<Record<string, boolean>>({});
  const [favIds, setFavIds] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState('');
  const likedIds = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const [id, rx] of Object.entries(userReactions)) {
      if (rx) map[id] = true;
    }
    return map;
  }, [userReactions]);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const hydratedRef = useRef(false);
  const videosRef = useRef<Post[]>([]);
  const loadedIdsRef = useRef<Set<string>>(new Set());
  const pageRef = useRef(1);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    videosRef.current = videos;
    const nextSet = new Set<string>();
    for (const v of videos) {
      if (v.id) nextSet.add(v.id);
      if (v.externalId) nextSet.add(v.externalId);
    }
    loadedIdsRef.current = nextSet;
  }, [videos]);

  const fetchBilibili = useCallback(
    async (targetPage = 1, append = false, query?: string) => {
      if (append) {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else if (videosRef.current.length === 0 || query !== undefined) {
        setLoading(true);
      }
      try {
        let attemptPage = targetPage;
        let finalFetched: Post[] = [];
        let fetchedCreators: Array<{
          id: string;
          displayName: string;
          username: string;
          avatar: string;
          source: PlatformSource;
        }> = [];
        let serverHasMore = true;
        const maxTries = append && !query ? 2 : 1;

        for (let attempt = 0; attempt < maxTries; attempt++) {
          const res = await api.getSocialMixedFeed(attemptPage, 20, undefined, {
            bucket: 'bilibili',
            sourceFilter: 'bilibili',
            query: query || undefined,
            excludeIds: append && !query ? new Set(loadedIdsRef.current) : undefined,
            strictExclude: !query && attempt === 0,
          });
          const fetched = (res.posts || []).filter((p: Post) => p.source === 'bilibili');
          if (Array.isArray(res.creators) && res.creators.length > 0 && attempt === 0) {
            fetchedCreators = res.creators.filter(
              (c) => c.source === 'bilibili' || !c.source
            );
          }
          serverHasMore = res.hasMore !== false;
          const netNew = fetched.filter(
            (p) => !loadedIdsRef.current.has(p.id) && (!p.externalId || !loadedIdsRef.current.has(p.externalId))
          );
          finalFetched = fetched;
          if (!append || netNew.length > 0 || !serverHasMore) break;
          attemptPage += 1;
        }

        if (!append) {
          setSearchCreators(query ? fetchedCreators : []);
        } else if (query && fetchedCreators.length > 0) {
          setSearchCreators((prev) => {
            const seen = new Set(prev.map((c) => `${c.source}:${c.id}`));
            const merged = [...prev];
            for (const c of fetchedCreators) {
              const key = `${c.source}:${c.id}`;
              if (!seen.has(key)) {
                seen.add(key);
                merged.push(c);
              }
            }
            return merged;
          });
        }

        setVideos((prev) => {
          if (!append) return finalFetched.length > 0 || query ? finalFetched : prev;
          const seen = new Set(prev.map((x) => x.externalId || x.id));
          const seenId = new Set(prev.map((x) => x.id));
          const next = [...prev];
          for (const item of finalFetched) {
            const k = item.externalId || item.id;
            if (!seen.has(k) && !seenId.has(item.id)) {
              seen.add(k);
              seenId.add(item.id);
              next.push(item);
            }
          }
          return next;
        });
        pageRef.current = attemptPage;
        setPage(attemptPage);
        setHasMore(!query ? serverHasMore : Boolean(serverHasMore) && finalFetched.length > 0);
      } catch {
        if (query) setHasMore(false);
      } finally {
        loadingMoreRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  // 0ms instant SWR hydration from cached browser pool
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    void api.getCachedSocialPlatformInstant('bilibili', 24).then((cached) => {
      if (cached.posts.length > 0) {
        setVideos((prev) => (prev.length > 0 ? prev : cached.posts));
        setLoading(false);
      }
    });
  }, []);

  useEffect(() => {
    void fetchBilibili(1, false, submittedSearch || undefined);
  }, [fetchBilibili, submittedSearch]);

  // Debounced live search when typing in top header
  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === submittedSearch) return;
    const timer = window.setTimeout(() => {
      setSubmittedSearch(trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [searchText, submittedSearch]);

  useEffect(() => {
    if (!hasMore || loadingMore || loading || bottomTab !== 'home') return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingMoreRef.current) {
          void fetchBilibili(pageRef.current + 1, true, submittedSearch || undefined);
        }
      },
      { rootMargin: '950px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loadingMore, loading, page, bottomTab, submittedSearch, videos.length, fetchBilibili]);

  // Prewarm top visible Bilibili video streams so tapping any card starts playback immediately
  useEffect(() => {
    if (activeWatch || videos.length === 0) return;
    videos.slice(0, 4).forEach((v) => {
      if (v.mediaUrl) warmVideoStreamFast(v.mediaUrl);
    });
  }, [videos, activeWatch]);

  const upCreators = useMemo(() => {
    const seen = new Set<string>();
    const list: Post['author'][] = [];
    for (const v of videos) {
      const k = v.author.username || v.author.id;
      if (!seen.has(k)) {
        seen.add(k);
        list.push(v.author);
      }
      if (list.length >= 16) break;
    }
    return list;
  }, [videos]);

  const matchingSearchCreators = useMemo(() => {
    const q = submittedSearch.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set<string>();
    const combined: Array<{
      id: string;
      displayName: string;
      username: string;
      avatar: string;
      source: PlatformSource;
    }> = [];
    for (const c of searchCreators) {
      const key = `${c.source}:${c.id}:${(c.username || '').toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(c);
      }
    }
    for (const v of videos) {
      const hay = `${v.author.displayName} ${v.author.username}`.toLowerCase();
      if (hay.includes(q)) {
        const key = `bilibili:${v.author.id}:${(v.author.username || '').toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          combined.push({
            id: v.author.id,
            displayName: v.author.displayName,
            username: v.author.username,
            avatar: v.author.avatar,
            source: 'bilibili',
          });
        }
      }
    }
    return combined.slice(0, 14);
  }, [submittedSearch, searchCreators, videos]);

  const displayedVideos = useMemo(() => {
    let list = videos;
    if (bottomTab === 'favorites') {
      return videos.filter((v) => favIds[v.id] || v.userInteractions?.isSaved);
    }
    if (topTab === 'popular') {
      return [...list].sort((a, b) => (b.stats?.likes || 0) - (a.stats?.likes || 0));
    }
    if (topTab !== 'recommend') {
      const q = topTab.toLowerCase();
      const matched = list.filter((v) => {
        const hay = `${v.content || ''} ${v.categoryLabel || ''} ${(v.hashtags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
      if (matched.length > 0) return matched;
    }
    return list;
  }, [videos, bottomTab, topTab, favIds]);

  const upNextVideos = useMemo(() => {
    if (!activeWatch) return [];
    return videos.filter((v) => v.id !== activeWatch.id).slice(0, 8);
  }, [videos, activeWatch]);

  const handleSelectTopTab = (t: BiliTopTab) => {
    setBottomTab('home');
    setTopTab(t);
    if (t === 'recommend' || t === 'popular') {
      if (submittedSearch) {
        setSearchText('');
        setSubmittedSearch('');
      }
      return;
    }
    const localCount = videos.filter((v) => {
      const hay = `${v.content || ''} ${v.categoryLabel || ''} ${(v.hashtags || []).join(' ')}`.toLowerCase();
      return hay.includes(t);
    }).length;
    if (localCount < 6) {
      void fetchBilibili(1, false, t);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedSearch(searchText.trim());
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 1800);
  };

  const handleShare = async (post: Post) => {
    await onSharePost?.(post.id);
    const url = post.originalUrl || window.location.href;
    if (navigator.share) {
      await navigator.share({ title: post.content || 'Bilibili Video', url }).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(url).catch(() => {});
      showToast('Share link copied');
    }
  };

  const allDanmaku = useMemo(
    () => [...customDanmaku.slice(-4), ...BILI_DANMAKU_SAMPLES.slice(0, 4)],
    [customDanmaku]
  );

  return (
    <div
      data-testid="bilibili-app-view"
      className="min-h-screen ml-canvas-bg text-zinc-900 dark:text-zinc-100 flex flex-col"
    >
      {/* Authentic Bilibili Top Bar */}
      <header className="sticky top-0 z-40 bg-white/75 dark:bg-[#151924]/80 backdrop-blur-md border-b border-amber-500/20 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2 flex items-center gap-2">
          <PlatformQuickSwitcher
            activePlatform="bilibili"
            onSelectPlatform={onSelectPlatform}
            onBackToSuperApp={onBackToSuperApp}
          />

          <div className="flex items-center gap-1.5 shrink-0">
            <BilibiliBrandIcon className="w-7 h-7 rounded-lg" />
            <span className="hidden sm:inline text-base font-extrabold tracking-tight text-[#FB7299]">
              bilibili
            </span>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex-1 min-w-0 relative flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  if (!e.target.value.trim() && submittedSearch) setSubmittedSearch('');
                }}
                placeholder="Search Bilibili videos, UP creators & danmaku..."
                className="w-full h-10 pl-9 pr-8 rounded-full bg-zinc-100 dark:bg-white/10 text-xs sm:text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FB7299]/60"
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    setSubmittedSearch('');
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="h-10 px-3.5 rounded-full bg-[#FB7299] hover:bg-[#e85d87] text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              Search
            </button>
          </form>

          <button
            type="button"
            onClick={() => void fetchBilibili(1, false, submittedSearch || undefined)}
            className="w-10 h-10 rounded-full ml-glass-icon flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Refresh Bilibili"
          >
            <RefreshCw className={`w-4 h-4 text-[#FB7299] ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Channel Tab Strip */}
        <div className="max-w-6xl mx-auto px-3 sm:px-4 flex items-center gap-5 overflow-x-auto no-scrollbar border-t border-zinc-100 dark:border-white/5">
          {(
            [
              { id: 'recommend', label: 'Recommend' },
              { id: 'popular', label: 'Popular' },
              { id: 'anime', label: 'Anime' },
              { id: 'tech', label: 'Tech' },
              { id: 'life', label: 'Life & Vlog' },
              { id: 'gaming', label: 'Gaming' },
            ] as const
          ).map((t) => {
            const active = topTab === t.id && bottomTab === 'home';
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTopTab(t.id)}
                className={`relative py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'text-[#FB7299] font-bold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {t.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#FB7299]" />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-2.5 sm:px-4 py-3 pb-24 space-y-3">
        {/* Matching UP Creators on Search */}
        {submittedSearch.trim().length > 0 && matchingSearchCreators.length > 0 && (
          <section className="p-3 rounded-2xl ml-glass space-y-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#FB7299]">
              UP Creators ({matchingSearchCreators.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {matchingSearchCreators.map((c) => (
                <div
                  key={`${c.source}:${c.id}:${c.username}`}
                  className="p-2.5 rounded-xl ml-glass-chip flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCreator({
                        id: c.id,
                        name: c.displayName,
                        username: c.username,
                        avatar: c.avatar,
                        source: c.source || 'bilibili',
                      })
                    }
                    className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                  >
                    <SafeAvatarImg
                      src={c.avatar}
                      name={c.displayName}
                      className="w-10 h-10 rounded-full ring-1 ring-[#FB7299]/50"
                      fallbackBg="bg-[#FB7299] text-white"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{c.displayName}</p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        @{c.username || 'up_creator'}
                      </p>
                    </div>
                  </button>
                  <SupportButton
                    creatorId={c.id}
                    source={c.source || 'bilibili'}
                    displayName={c.displayName}
                    username={c.username}
                    avatar={c.avatar}
                    size="xs"
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Dynamic Tab Followed UP Creator Strip */}
        {bottomTab === 'dynamic' && upCreators.length > 0 && (
          <section className="p-3 rounded-2xl ml-glass space-y-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
              Active UP Creators
            </h2>
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
              {upCreators.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    onOpenCreator({
                      id: c.id,
                      name: c.displayName,
                      username: c.username,
                      avatar: c.avatar,
                      source: 'bilibili',
                    })
                  }
                  className="flex flex-col items-center gap-1 shrink-0 w-16 cursor-pointer"
                >
                  <SafeAvatarImg
                    src={c.avatar}
                    name={c.displayName}
                    className="w-12 h-12 rounded-full ring-2 ring-[#FB7299]/60"
                    fallbackBg="bg-[#FB7299] text-white"
                  />
                  <span className="text-[11px] font-semibold truncate w-full text-center">
                    {c.displayName}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {bottomTab === 'mine' && (
          <div className="p-4 rounded-2xl ml-glass flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <SafeAvatarImg
                src={currentUser?.avatar}
                name={currentUser?.displayName || 'Bili Guest'}
                className="w-12 h-12 rounded-full"
                fallbackBg="bg-[#FB7299] text-white"
              />
              <div className="min-w-0">
                <p className="font-bold text-sm truncate">
                  {currentUser?.displayName || 'Bilibili Space'}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {Object.values(favIds).filter(Boolean).length} Favorites ·{' '}
                  {Object.values(coinedIds).filter(Boolean).length} Coins ·{' '}
                  {Object.values(likedIds).filter(Boolean).length} Likes
                </p>
              </div>
            </div>
            {!currentUser && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="h-10 px-4 rounded-full bg-[#FB7299] text-white text-xs font-bold cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>
        )}

        {loading && displayedVideos.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center gap-2 text-zinc-500">
            <Loader2 className="w-7 h-7 animate-spin text-[#FB7299]" />
            <span className="text-xs">Loading Bilibili videos...</span>
          </div>
        ) : displayedVideos.length === 0 ? (
          <div className="py-16 text-center rounded-2xl ml-glass space-y-3">
            <Tv className="w-8 h-8 text-[#FB7299] mx-auto" />
            <p className="text-sm font-bold">
              {bottomTab === 'favorites'
                ? 'No favorite Bilibili videos yet'
                : 'No matching Bilibili videos'}
            </p>
            <button
              type="button"
              onClick={() => {
                setBottomTab('home');
                setTopTab('recommend');
                setSubmittedSearch('');
                setSearchText('');
                void fetchBilibili(1, false);
              }}
              className="h-10 px-4 rounded-full bg-[#FB7299] text-white text-xs font-bold cursor-pointer"
            >
              Show Recommend
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
            {displayedVideos.map((video) => (
              <article
                key={video.id}
                onPointerEnter={() => {
                  if (video.mediaUrl) warmVideoStreamFast(video.mediaUrl);
                }}
                onTouchStart={() => {
                  if (video.mediaUrl) warmVideoStreamFast(video.mediaUrl);
                }}
                className="rounded-2xl ml-glass ml-floating-tile ml-perf-card overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => {
                    yieldPrewarmForActivePlayback(2500);
                    setActiveWatch(video);
                  }}
                  className="relative aspect-video w-full bg-zinc-900 overflow-hidden group text-left cursor-pointer"
                >
                  <SafeThumbImg
                    src={video.thumbnailUrl}
                    alt={video.content}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    fallbackLabel="bilibili"
                  />
                  <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/80 to-transparent" />
                  <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between text-[10px] text-white font-medium tabular-nums">
                    <span className="flex items-center gap-2">
                      <span>
                        ▶ {formatCompactCount(video.stats?.views || (video.stats?.likes || 100) * 9)}
                      </span>
                      <span>弹 {formatCompactCount(video.stats?.comments || 18)}</span>
                    </span>
                    {video.videoDuration && (
                      <span className="px-1 py-0.5 rounded bg-black/60 font-mono text-[10px]">
                        {formatDurationLabel(video.videoDuration)}
                      </span>
                    )}
                  </div>
                </button>

                <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      yieldPrewarmForActivePlayback(2500);
                      setActiveWatch(video);
                    }}
                    className="text-left text-xs sm:text-[13px] font-semibold leading-snug line-clamp-2 hover:text-[#FB7299] transition-colors cursor-pointer"
                  >
                    <TranslatableText text={video.content || 'Bilibili Video'} showToggle={false} />
                  </button>

                  <div className="flex items-center justify-between gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreator({
                          id: video.author.id,
                          name: video.author.displayName,
                          username: video.author.username,
                          avatar: video.author.avatar,
                          source: 'bilibili',
                        })
                      }
                      className="flex items-center gap-1 min-w-0 hover:text-[#FB7299] cursor-pointer"
                    >
                      <span className="px-1 rounded text-[9px] font-bold border border-zinc-300 dark:border-zinc-600 text-zinc-500 dark:text-zinc-300 shrink-0">
                        UP
                      </span>
                      <span className="truncate">{video.author.displayName}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const has = Boolean(userReactions[video.id]);
                          setUserReactions((prev) => {
                            const next = { ...prev };
                            if (has) delete next[video.id];
                            else next[video.id] = 'like';
                            return next;
                          });
                          onReact?.(video.id, userReactions[video.id] || 'like');
                        }}
                        className="w-7 h-7 rounded-lg ml-glass-icon flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label="React to Bilibili video"
                      >
                        {(() => {
                          const rx = FIRE_REACTIONS.find((r) => r.type === userReactions[video.id]);
                          return rx ? (
                            <img src={rx.assetUrl} alt={rx.label} className="w-3.5 h-3.5 object-contain" />
                          ) : (
                            <FireLikeIcon size={14} active={false} />
                          );
                        })()}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenComments({
                            postId: video.id,
                            source: 'bilibili',
                            externalUrl: video.originalUrl || video.mediaUrl,
                            originalUrl: video.originalUrl,
                            title: video.content?.slice(0, 45),
                            creatorId: video.author.id,
                            creatorName: video.author.displayName,
                            creatorUsername: video.author.username,
                            creatorAvatar: video.author.avatar,
                            mediaType: video.mediaType || 'video',
                            videoUrl: video.mediaUrl,
                            thumbnailUrl: video.thumbnailUrl,
                          })
                        }
                        className="w-7 h-7 rounded-lg ml-glass-icon flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label="Open Bilibili comments"
                      >
                        <TalkIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <div ref={sentinelRef} className="h-6" aria-hidden="true" />
      </main>

      {/* Authentic Bilibili Watch Theater Overlay */}
      {activeWatch && (
        <div
          className={
            isCommentsOpen
              ? 'fixed top-0 inset-x-0 h-[38dvh] z-[57] bg-black flex items-start justify-center p-0'
              : 'fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4'
          }
          onClick={() => !isCommentsOpen && setActiveWatch(null)}
        >
          <div
            className={
              isCommentsOpen
                ? 'w-full max-w-lg sm:max-w-2xl h-full bg-black overflow-hidden flex flex-col'
                : 'w-full h-full sm:h-auto sm:max-h-[92dvh] sm:max-w-3xl ml-glass-elevated sm:rounded-2xl overflow-hidden flex flex-col shadow-2xl'
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className={isCommentsOpen ? 'relative bg-black w-full h-full shrink-0' : 'relative bg-black aspect-video w-full shrink-0'}>
              {activeWatch.mediaUrl ? (
                <video
                  key={activeWatch.id}
                  src={unwrapDirectMediaUrl(activeWatch.mediaUrl) || activeWatch.mediaUrl}
                  poster={activeWatch.thumbnailUrl}
                  controls
                  autoPlay
                  playsInline
                  preload="auto"
                  onCanPlay={(e) => {
                    const v = e.currentTarget;
                    if (v.paused) {
                      v.play().catch((err) => {
                        if (err?.name === 'NotAllowedError') {
                          v.muted = true;
                          v.play().catch(() => {});
                        }
                      });
                    }
                  }}
                  onWaiting={(e) => {
                    yieldPrewarmForActivePlayback(2500);
                    handleVideoStallOrWait(e.currentTarget);
                  }}
                  onStalled={(e) => {
                    yieldPrewarmForActivePlayback(2500);
                    handleVideoStallOrWait(e.currentTarget);
                  }}
                  onPlaying={(e) => clearVideoStallRecovery(e.currentTarget)}
                  onPause={(e) => {
                    if (isVideoRecoveringStall(e.currentTarget)) return;
                    clearVideoStallRecovery(e.currentTarget);
                  }}
                  onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                  onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
                  className="w-full h-full object-contain"
                />
              ) : (
                <SafeThumbImg
                  src={activeWatch.thumbnailUrl}
                  alt={activeWatch.content}
                  className="w-full h-full object-contain"
                />
              )}

              {/* Live Danmaku Layer */}
              {danmakuOn && (
                <div className="pointer-events-none absolute inset-x-0 top-3 bottom-12 overflow-hidden flex flex-col gap-2 px-4 opacity-85">
                  {allDanmaku.map((txt, i) => (
                    <span
                      key={`${txt}_${i}`}
                      className={`text-xs font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
                        DANMAKU_OFFSET_CLASSES[i % DANMAKU_OFFSET_CLASSES.length]
                      }`}
                    >
                      {txt}
                    </span>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setActiveWatch(null)}
                className="absolute top-2.5 right-2.5 w-10 h-10 rounded-full ml-glass-icon-dark text-white flex items-center justify-center cursor-pointer"
                aria-label="Close player"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className={isCommentsOpen ? 'hidden' : 'p-4 space-y-3 overflow-y-auto'}>
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm sm:text-base font-bold leading-snug">
                  <TranslatableText text={activeWatch.content || 'Bilibili Video'} showToggle={false} />
                </h2>
                <button
                  type="button"
                  onClick={() => setDanmakuOn((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 cursor-pointer ${
                    danmakuOn
                      ? 'bg-[#00A1D6] text-white'
                      : 'bg-zinc-200 dark:bg-white/10 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  弹幕 {danmakuOn ? 'ON' : 'OFF'}
                </button>
              </div>

              {/* Interactive Danmaku Sender */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const txt = danmakuInput.trim();
                  if (!txt) return;
                  setCustomDanmaku((prev) => [...prev, txt]);
                  setDanmakuInput('');
                  setDanmakuOn(true);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={danmakuInput}
                  onChange={(e) => setDanmakuInput(e.target.value)}
                  placeholder="Send live danmaku comment onto video..."
                  className="flex-1 h-9 px-3 rounded-full bg-zinc-100 dark:bg-white/10 text-xs focus:outline-none focus:ring-2 focus:ring-[#00A1D6]/50"
                />
                <button
                  type="submit"
                  className="h-9 px-3.5 rounded-full bg-[#00A1D6] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </form>

              {/* UP Creator Row */}
              <div className="flex items-center justify-between gap-2 py-2 border-y border-zinc-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    const target = activeWatch;
                    setActiveWatch(null);
                    onOpenCreator({
                      id: target.author.id,
                      name: target.author.displayName,
                      username: target.author.username,
                      avatar: target.author.avatar,
                      source: 'bilibili',
                    });
                  }}
                  className="flex items-center gap-2.5 min-w-0 cursor-pointer"
                >
                  <SafeAvatarImg
                    src={activeWatch.author.avatar}
                    name={activeWatch.author.displayName}
                    className="w-9 h-9 rounded-full"
                    fallbackBg="bg-[#FB7299] text-white"
                  />
                  <div className="text-left min-w-0">
                    <p className="text-xs font-bold truncate">{activeWatch.author.displayName}</p>
                    <p className="text-[11px] text-zinc-500">Bilibili UP Creator</p>
                  </div>
                </button>
                <SupportButton
                  creatorId={activeWatch.author.id}
                  source="bilibili"
                  displayName={activeWatch.author.displayName}
                  username={activeWatch.author.username}
                  avatar={activeWatch.author.avatar}
                  size="sm"
                />
              </div>

              {/* Standardized MOTHERLAND Action Row */}
              <div className="relative grid grid-cols-5 gap-1.5 text-center">
                {watchPickerOpen && (
                  <div className="absolute -top-14 left-1 z-20 flex items-center gap-1 px-2.5 py-1.5 rounded-full ml-glass-elevated shadow-xl">
                    {FIRE_REACTIONS.map((rx) => (
                      <button
                        key={rx.type}
                        type="button"
                        onClick={() => {
                          setUserReactions((p) => ({ ...p, [activeWatch.id]: rx.type }));
                          onReact?.(activeWatch.id, rx.type);
                          setWatchPickerOpen(false);
                        }}
                        className="w-8 h-8 rounded-full hover:scale-125 transition-transform flex items-center justify-center cursor-pointer"
                        aria-label={rx.label}
                        title={rx.label}
                      >
                        <img src={rx.assetUrl} alt={rx.label} className="w-5 h-5 object-contain" />
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const currentRx = userReactions[activeWatch.id];
                    setUserReactions((p) => {
                      const next = { ...p };
                      if (currentRx) delete next[activeWatch.id];
                      else next[activeWatch.id] = 'like';
                      return next;
                    });
                    onReact?.(activeWatch.id, currentRx || 'like');
                    setWatchPickerOpen(false);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setWatchPickerOpen((v) => !v);
                  }}
                  className={`py-2 rounded-xl flex flex-col items-center gap-1 text-xs font-semibold cursor-pointer ${
                    userReactions[activeWatch.id]
                      ? 'ml-flame-box-active text-[#FB7299]'
                      : 'ml-glass-chip'
                  }`}
                >
                  {(() => {
                    const rx = FIRE_REACTIONS.find((r) => r.type === userReactions[activeWatch.id]);
                    return rx ? (
                      <img src={rx.assetUrl} alt={rx.label} className="w-4 h-4 object-contain" />
                    ) : (
                      <FireLikeIcon size={16} active={false} />
                    );
                  })()}
                  <span className="tabular-nums flex items-center gap-0.5">
                    <span>
                      {formatCompactCount((activeWatch.stats?.likes || 0) + (userReactions[activeWatch.id] ? 1 : 0))}
                    </span>
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        setWatchPickerOpen((v) => !v);
                      }}
                      className="text-[10px] opacity-60 hover:opacity-100"
                    >
                      ▾
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCoinedIds((p) => ({ ...p, [activeWatch.id]: !p[activeWatch.id] }));
                    showToast('Coin sent');
                  }}
                  className={`py-2 rounded-xl flex flex-col items-center gap-1 text-xs font-semibold cursor-pointer ${
                    coinedIds[activeWatch.id]
                      ? 'ml-flame-box-active text-[#00A1D6]'
                      : 'ml-glass-chip'
                  }`}
                >
                  <CircleDollarSign className="w-4 h-4" />
                  <span>Coin</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextSaved = !(favIds[activeWatch.id] ?? activeWatch.userInteractions?.isSaved);
                    setFavIds((p) => ({ ...p, [activeWatch.id]: nextSaved }));
                    onToggleSave?.(activeWatch.id);
                    showToast(nextSaved ? 'Saved to Favorites' : 'Removed from Favorites');
                  }}
                  className={`py-2 rounded-xl flex flex-col items-center gap-1 text-xs font-semibold cursor-pointer ${
                    favIds[activeWatch.id] ?? activeWatch.userInteractions?.isSaved
                      ? 'ml-flame-box-active text-amber-500'
                      : 'ml-glass-chip'
                  }`}
                >
                  <VaultIcon
                    className="w-4 h-4"
                    active={Boolean(favIds[activeWatch.id] ?? activeWatch.userInteractions?.isSaved)}
                  />
                  <span>Favorite</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onOpenComments({
                      postId: activeWatch.id,
                      source: 'bilibili',
                      externalUrl: activeWatch.originalUrl || activeWatch.mediaUrl,
                      originalUrl: activeWatch.originalUrl,
                      title: activeWatch.content?.slice(0, 45),
                      creatorId: activeWatch.author.id,
                      creatorName: activeWatch.author.displayName,
                      creatorUsername: activeWatch.author.username,
                      creatorAvatar: activeWatch.author.avatar,
                      hasLiveTopStage: true,
                    })
                  }
                  className="py-2 rounded-xl flex flex-col items-center gap-1 text-xs font-semibold ml-glass-chip cursor-pointer"
                >
                  <TalkIcon className="w-4 h-4" />
                  <span className="tabular-nums">{formatCompactCount(activeWatch.stats?.comments)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare(activeWatch)}
                  className="py-2 rounded-xl flex flex-col items-center gap-1 text-xs font-semibold ml-glass-chip cursor-pointer"
                >
                  <BoostIcon className="w-4 h-4" />
                  <span>Share</span>
                </button>
              </div>

              {/* Up Next Video Queue */}
              {upNextVideos.length > 0 && (
                <div className="pt-2 space-y-2 border-t border-zinc-200 dark:border-white/10">
                  <p className="text-xs font-extrabold text-zinc-500 uppercase tracking-wider">
                    Up Next
                  </p>
                  <div className="space-y-2">
                    {upNextVideos.slice(0, 5).map((nv) => (
                      <button
                        key={nv.id}
                        type="button"
                        onClick={() => setActiveWatch(nv)}
                        className="w-full flex items-center gap-2.5 text-left p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <div className="relative w-28 aspect-video rounded-lg overflow-hidden bg-zinc-900 shrink-0">
                          <SafeThumbImg
                            src={nv.thumbnailUrl}
                            alt={nv.content}
                            className="w-full h-full object-cover"
                          />
                          <Play className="w-3.5 h-3.5 text-white fill-white absolute bottom-1 right-1" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold line-clamp-2 leading-snug">
                            <TranslatableText text={nv.content || 'Bilibili Video'} showToggle={false} />
                          </p>
                          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                            UP {nv.author.displayName}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-zinc-900 text-white text-xs font-bold shadow-xl">
          {toast}
        </div>
      )}

      {/* Authentic Bilibili Bottom Navigation */}
      <nav
        aria-label="Bilibili Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/78 dark:bg-[#151924]/82 backdrop-blur-md border-t border-amber-500/20 px-2 pt-1 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => setBottomTab('home')}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'home' ? 'text-[#FB7299]' : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'home' ? 'ml-glass-icon' : ''}`}>
              <Home className="w-4 h-4" />
            </span>
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('dynamic')}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'dynamic' ? 'text-[#FB7299]' : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'dynamic' ? 'ml-glass-icon' : ''}`}>
              <Compass className="w-4 h-4" />
            </span>
            <span>Dynamic</span>
          </button>
          <button
            type="button"
            onClick={() => (currentUser ? onOpenCreate('menu') : onOpenAuth())}
            className="min-h-[46px] flex items-center justify-center cursor-pointer"
            aria-label="Upload Video"
          >
            <span className="w-10 h-8 rounded-xl bg-[#FB7299] border border-amber-300/60 text-white flex items-center justify-center shadow-sm">
              <Plus className="w-5 h-5" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('favorites')}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'favorites' ? 'text-[#FB7299]' : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'favorites' ? 'ml-glass-icon' : ''}`}>
              <Sparkles className="w-4 h-4" />
            </span>
            <span>Favorites</span>
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('mine')}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'mine' ? 'text-[#FB7299]' : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'mine' ? 'ml-glass-icon' : ''}`}>
              <User className="w-4 h-4" />
            </span>
            <span>Mine</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
