import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Home,
  Layers,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Play,
  PlusSquare,
  Search,
  Send,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../../api';
import type { PlatformSource, Post, ReactionType } from '../../types';
import { FIRE_REACTIONS } from '../../data/fireEmojiCatalog';
import { BoostIcon, FireLikeIcon, TalkIcon, VaultIcon } from '../fire/MotherlandIcons';
import { SupportButton } from '../common/SupportButton';
import { TranslatableText } from '../common/ExpandableTranslatableText';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../../utils/videoStallRecovery';
import {
  warmVideoStreamFast,
  yieldPrewarmForActivePlayback,
} from '../../utils/instantVideoPreloader';
import { unwrapDirectMediaUrl } from '../../services/standaloneSocialFeedService';
import { getSectionExcludeIdsSet, recordShownFeedIds } from '../../services/watchSuppression';
import {
  formatCompactCount,
  PlatformQuickSwitcher,
  SafeAvatarImg,
  SafeThumbImg,
  type PlatformWorkspaceProps,
} from './platformTypes';

type IgBottomTab = 'home' | 'search' | 'reels' | 'profile';
type IgProfileTab = 'all' | 'saved';

const IG_EXPLORE_CATEGORIES = [
  { id: 'all', label: 'Explore' },
  { id: 'music', label: 'Music', q: 'music' },
  { id: 'travel', label: 'Travel', q: 'travel' },
  { id: 'food', label: 'Food', q: 'food' },
  { id: 'cricket', label: 'Sports', q: 'cricket' },
  { id: 'comedy', label: 'Comedy', q: 'comedy' },
];

function getIgPhotoList(post: Post): string[] {
  const urls: string[] = [];
  const pushUnique = (raw?: string | null) => {
    const clean = unwrapDirectMediaUrl(raw || undefined) || String(raw || '').trim();
    if (!clean || clean.startsWith('blob:') || clean.startsWith('data:text')) return;
    if (!urls.includes(clean)) urls.push(clean);
  };
  if (Array.isArray(post.images)) {
    for (const img of post.images) pushUnique(img);
  }
  if (post.mediaType === 'image') {
    pushUnique(post.mediaUrl);
    pushUnique(post.thumbnailUrl);
  }
  return urls;
}

export const InstagramAppView: React.FC<PlatformWorkspaceProps> = ({
  currentUser,
  isCommentsOpen = false,
  onBackToSuperApp,
  onSelectPlatform,
  onOpenAuth,
  onOpenCreate,
  onOpenMessages,
  onOpenComments,
  onOpenCreator,
  onReact,
  onToggleSave,
  onSharePost,
}) => {
  const [tab, setTab] = useState<IgBottomTab>('home');
  const [profileTab, setProfileTab] = useState<IgProfileTab>('all');
  const [exploreCat, setExploreCat] = useState('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [searchCreators, setSearchCreators] = useState<Array<{
    id: string;
    displayName: string;
    username: string;
    avatar: string;
    source: PlatformSource;
  }>>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [userReactions, setUserReactions] = useState<Record<string, ReactionType>>({});
  const [pickerPostId, setPickerPostId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [carouselIdxMap, setCarouselIdxMap] = useState<Record<string, number>>({});
  const [expandedCaptions, setExpandedCaptions] = useState<Record<string, boolean>>({});
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [reelIdx, setReelIdx] = useState(0);
  const [reelFrameReady, setReelFrameReady] = useState(false);
  const [heartBurstPostId, setHeartBurstPostId] = useState<string | null>(null);
  const [storyIdx, setStoryIdx] = useState<number | null>(null);
  const [photoLightbox, setPhotoLightbox] = useState<{ post: Post; photos: string[]; index: number } | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [toast, setToast] = useState('');
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef<{ id: string; t: number }>({ id: '', t: 0 });
  const carouselTouchXRef = useRef<{ id: string; x: number } | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartTimeRef = useRef<number>(0);
  const lastReelWheelRef = useRef(0);
  const hydratedRef = useRef(false);
  const postsRef = useRef<Post[]>([]);
  const loadedIdsRef = useRef<Set<string>>(new Set());
  const pageRef = useRef(1);
  const loadingMoreRef = useRef(false);
  const playingIdRef = useRef<string | null>(null);
  const reelIdxRef = useRef(0);
  const reelsBootstrappedRef = useRef(false);
  playingIdRef.current = playingId;
  reelIdxRef.current = reelIdx;

  const likedIds = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const [id, rx] of Object.entries(userReactions)) {
      if (rx) map[id] = true;
    }
    return map;
  }, [userReactions]);

  useEffect(() => {
    postsRef.current = posts;
    const nextSet = new Set<string>();
    for (const p of posts) {
      if (p.id) nextSet.add(p.id);
      if (p.externalId) nextSet.add(p.externalId);
    }
    loadedIdsRef.current = nextSet;
  }, [posts]);

  const fetchInstagram = useCallback(
    async (
      targetPage = 1,
      append = false,
      query?: string,
      mediaOnly?: 'video'
    ) => {
      if (append) {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else if (postsRef.current.length === 0 || query !== undefined) {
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
          const excludeSet =
            append && !query
              ? new Set([...getSectionExcludeIdsSet('instagram', true), ...loadedIdsRef.current])
              : getSectionExcludeIdsSet('instagram', true);
          let res = await api.getSocialMixedFeed(attemptPage, 20, undefined, {
            bucket: 'instagram',
            sourceFilter: 'instagram',
            mediaOnly,
            query: query || undefined,
            excludeIds: !query ? excludeSet : undefined,
            strictExclude: !query && attempt === 0,
          });
          if ((!res.posts || res.posts.length === 0) && !query && attempt === 0) {
            res = await api.getSocialMixedFeed(attemptPage, 20, undefined, {
              bucket: 'instagram',
              sourceFilter: 'instagram',
              mediaOnly,
              excludeIds: append ? new Set(loadedIdsRef.current) : undefined,
              strictExclude: false,
            });
          }

          const fetched = (res.posts || []).filter(
            (p: Post) => p.source === 'instagram' && p.mediaType !== 'none'
          );
          if (Array.isArray(res.creators)) {
            fetchedCreators = res.creators.filter((c) => c.source === 'instagram');
          }
          serverHasMore = res.hasMore !== false;
          const netNew = fetched.filter(
            (p) => !loadedIdsRef.current.has(p.id) && (!p.externalId || !loadedIdsRef.current.has(p.externalId))
          );
          finalFetched = fetched;
          if (!append || netNew.length > 0 || !serverHasMore) break;
          attemptPage += 1;
        }

        if (finalFetched.length > 0 && !query) {
          recordShownFeedIds(
            'instagram',
            finalFetched.flatMap((p) => [p.id, p.externalId])
          );
        }

        if (query && !append) {
          setSearchCreators(fetchedCreators);
        }

        setPosts((prev) => {
          if (!append) {
            if (query) return finalFetched;
            if (finalFetched.length === 0) return prev;
            if (prev.length === 0) return finalFetched;
            if (mediaOnly === 'video') {
              const seen = new Set(finalFetched.map((x) => x.externalId || x.id));
              const rest = prev.filter((x) => !seen.has(x.externalId || x.id));
              return [...finalFetched, ...rest];
            }
            const activeFeed = playingIdRef.current ? prev.find((p) => p.id === playingIdRef.current) : null;
            const activeReel = prev.filter((p) => p.mediaType === 'video')[
              Math.min(reelIdxRef.current, Math.max(0, prev.filter((p) => p.mediaType === 'video').length - 1))
            ];
            const pinned = activeFeed || activeReel;
            if (!pinned) return finalFetched;
            const pinnedKey = pinned.externalId || pinned.id;
            const rest = finalFetched.filter((x) => (x.externalId || x.id) !== pinnedKey && x.id !== pinned.id);
            return [pinned, ...rest];
          }
          const seen = new Set(prev.map((x) => x.externalId || x.id));
          const seenId = new Set(prev.map((x) => x.id));
          const next = [...prev];
          for (const it of finalFetched) {
            const k = it.externalId || it.id;
            if (!seen.has(k) && !seenId.has(it.id)) {
              seen.add(k);
              seenId.add(it.id);
              next.push(it);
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

  // Instant 0ms SWR hydration from browser cache
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    void api.getCachedSocialPlatformInstant('instagram', 24).then((cached) => {
      if (cached.posts.length > 0) {
        setPosts((prev) => (prev.length > 0 ? prev : cached.posts));
        setLoading(false);
      }
    });
  }, []);

  useEffect(() => {
    void fetchInstagram(1, false, submittedSearch || undefined, tab === 'reels' ? 'video' : undefined);
  }, [fetchInstagram, submittedSearch, tab]);

  // Reels tab must contain playable video-only Reels
  const reelPosts = useMemo(
    () => posts.filter((p) => p.mediaType === 'video' && Boolean(p.mediaUrl)),
    [posts]
  );

  useEffect(() => {
    if (tab !== 'reels' || reelsBootstrappedRef.current) return;
    if (reelPosts.length < 6) {
      reelsBootstrappedRef.current = true;
      void fetchInstagram(1, true, submittedSearch || undefined, 'video');
    }
  }, [tab, reelPosts.length, submittedSearch, fetchInstagram]);

  // Debounced live IG search in Search tab
  useEffect(() => {
    if (tab !== 'search') return;
    const trimmed = searchQuery.trim();
    if (trimmed === submittedSearch) return;
    const timer = window.setTimeout(() => {
      setSubmittedSearch(trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [searchQuery, tab, submittedSearch]);

  useEffect(() => {
    if (!hasMore || loadingMore || loading || tab === 'reels' || tab === 'profile') return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingMoreRef.current) {
          void fetchInstagram(pageRef.current + 1, true, submittedSearch || undefined);
        }
      },
      { rootMargin: '2000px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loadingMore, loading, page, tab, submittedSearch, posts.length, fetchInstagram]);

  // Preload next Reels batch cleanly when swiping near the end of Reels
  useEffect(() => {
    if (
      tab === 'reels' &&
      hasMore &&
      !loadingMoreRef.current &&
      reelPosts.length > 0 &&
      reelIdx >= reelPosts.length - 5
    ) {
      void fetchInstagram(pageRef.current + 1, true, submittedSearch || undefined, 'video');
    }
  }, [tab, reelIdx, reelPosts.length, hasMore, submittedSearch, fetchInstagram]);

  useEffect(() => {
    if (tab !== 'reels') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const totalReels = postsRef.current.filter((p) => p.mediaType === 'video' && Boolean(p.mediaUrl)).length;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setReelIdx((i) => Math.min(Math.max(0, totalReels - 1), i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setReelIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab]);

  useEffect(() => {
    if (!photoLightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPhotoLightbox(null);
      } else if (e.key === 'ArrowRight') {
        setPhotoLightbox((cur) =>
          cur ? { ...cur, index: Math.min(cur.photos.length - 1, cur.index + 1) } : null
        );
      } else if (e.key === 'ArrowLeft') {
        setPhotoLightbox((cur) =>
          cur ? { ...cur, index: Math.max(0, cur.index - 1) } : null
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photoLightbox]);

  const storyItems = useMemo(() => {
    const seen = new Set<string>();
    const list: Post[] = [];
    for (const p of posts) {
      const key = p.author.username || p.author.id;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(p);
      }
      if (list.length >= 14) break;
    }
    return list;
  }, [posts]);

  // Auto-advance IG story lightbox
  useEffect(() => {
    if (storyIdx === null || storyItems.length === 0) return;
    const timer = window.setTimeout(() => {
      if (storyIdx < storyItems.length - 1) setStoryIdx(storyIdx + 1);
      else setStoryIdx(null);
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [storyIdx, storyItems.length]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      tab === 'profile' && profileTab === 'saved'
        ? posts.filter((p) => savedIds[p.id] || p.userInteractions?.isSaved)
        : posts;
    if (!q) return base;
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    return base.filter((p) => {
      const hay = `${p.content || ''} ${p.author.displayName} ${p.author.username} ${(p.hashtags || []).join(' ')}`.toLowerCase();
      return hay.includes(q) || (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
    });
  }, [posts, tab, profileTab, savedIds, searchQuery]);

  const matchingSearchCreators = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (tab !== 'search' || !q) return [];
    const map = new Map<string, { id: string; displayName: string; username: string; avatar: string }>();
    for (const c of searchCreators) {
      const k = (c.username || c.id).toLowerCase();
      if (!map.has(k)) map.set(k, c);
    }
    for (const p of filteredPosts) {
      const k = (p.author.username || p.author.id).toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          id: p.author.id,
          displayName: p.author.displayName,
          username: p.author.username,
          avatar: p.author.avatar,
        });
      }
    }
    return Array.from(map.values()).slice(0, 10);
  }, [tab, searchQuery, searchCreators, filteredPosts]);

  const safeReelIdx = Math.min(reelIdx, Math.max(0, reelPosts.length - 1));
  const activeReel = reelPosts[safeReelIdx] || null;
  const nextReel = reelPosts[safeReelIdx + 1] || null;

  useEffect(() => {
    setReelFrameReady(false);
  }, [activeReel?.id]);

  useEffect(() => {
    if (tab !== 'reels' || !nextReel) return;
    if (nextReel.thumbnailUrl && typeof Image !== 'undefined') {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = nextReel.thumbnailUrl;
    }
    if (nextReel.mediaUrl) {
      warmVideoStreamFast(unwrapDirectMediaUrl(nextReel.mediaUrl) || nextReel.mediaUrl);
    }
  }, [tab, nextReel?.id, nextReel?.mediaUrl, nextReel?.thumbnailUrl]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 1800);
  };

  const reactToPost = (postId: string, reaction: ReactionType) => {
    setUserReactions((prev) => {
      const next = { ...prev };
      if (next[postId] === reaction) delete next[postId];
      else next[postId] = reaction;
      return next;
    });
    setPickerPostId(null);
    onReact?.(postId, reaction);
  };

  const handleToggleSavePost = (postId: string) => {
    const nextSaved = !savedIds[postId];
    setSavedIds((p) => ({ ...p, [postId]: nextSaved }));
    onToggleSave?.(postId);
    showToast(nextSaved ? 'Saved to Vault' : 'Removed from Vault');
  };

  const handleShare = async (post: Post) => {
    if (onSharePost) {
      await onSharePost(post.id);
      showToast('Shared to MOTHERLAND');
    }
    const url = post.originalUrl || window.location.href;
    if (navigator.share) {
      await navigator.share({ title: post.content || 'Instagram', url }).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(url).catch(() => {});
      showToast('Link copied');
    }
  };

  const openPostComments = (post: Post, hasLiveTopStage = false) => {
    onOpenComments({
      postId: post.id,
      source: 'instagram',
      externalUrl: post.originalUrl || post.mediaUrl,
      originalUrl: post.originalUrl,
      title: post.content?.slice(0, 45),
      creatorId: post.author.id,
      creatorName: post.author.displayName,
      creatorUsername: post.author.username,
      creatorAvatar: post.author.avatar,
      mediaType: post.mediaType,
      videoUrl: post.mediaType === 'video' ? post.mediaUrl : undefined,
      thumbnailUrl: post.thumbnailUrl || getIgPhotoList(post)[0],
      ...(hasLiveTopStage ? { hasLiveTopStage: true } : {}),
    });
  };

  const openGridTile = (post: Post) => {
    if (post.mediaType === 'video' && post.mediaUrl) {
      const rIdx = reelPosts.findIndex((x) => x.id === post.id);
      if (rIdx >= 0) {
        setReelIdx(rIdx);
        setTab('reels');
        return;
      }
    }
    const photos = getIgPhotoList(post);
    if (photos.length > 0) {
      setPhotoLightbox({ post, photos, index: 0 });
    } else if (post.thumbnailUrl) {
      setPhotoLightbox({ post, photos: [post.thumbnailUrl], index: 0 });
    }
  };

  const triggerDoubleTapHeart = (post: Post) => {
    setUserReactions((p) => ({ ...p, [post.id]: 'love' }));
    onReact?.(post.id, 'love');
    setHeartBurstPostId(post.id);
    window.setTimeout(() => setHeartBurstPostId(null), 650);
  };

  return (
    <div
      data-testid="instagram-app-view"
      className="min-h-screen ml-canvas-bg text-zinc-950 dark:text-zinc-50 flex flex-col"
    >
      {/* Lightweight Metadata-Only Preloader for Next Reel */}
      {tab === 'reels' && nextReel?.mediaUrl && (
        <video src={nextReel.mediaUrl} preload="metadata" muted playsInline className="hidden" />
      )}

      {/* Authentic Instagram Header */}
      <header className="sticky top-0 z-40 bg-white/85 dark:bg-[#0D1017]/90 backdrop-blur-md border-b border-zinc-200/70 dark:border-white/10 px-3 sm:px-5 py-2 shadow-[0_2px_12px_rgba(15,23,42,0.06)]">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <PlatformQuickSwitcher
              activePlatform="instagram"
              onSelectPlatform={onSelectPlatform}
              onBackToSuperApp={onBackToSuperApp}
            />
            <span className="text-xl font-bold font-serif tracking-tight select-none">
              Instagram
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => (currentUser ? onOpenCreate('post') : onOpenAuth())}
              className="w-11 h-11 rounded-xl ml-glass-icon flex items-center justify-center cursor-pointer"
              aria-label="Create post"
            >
              <PlusSquare className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setActivityOpen(true)}
              className="relative w-11 h-11 rounded-xl ml-glass-icon flex items-center justify-center cursor-pointer"
              aria-label="Activity"
            >
              <FireLikeIcon size={20} active={Object.values(likedIds).some(Boolean)} />
              {Object.values(likedIds).some(Boolean) && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-orange-500" />
              )}
            </button>
            <button
              type="button"
              onClick={() => (currentUser ? onOpenMessages?.() : onOpenAuth())}
              className="w-11 h-11 rounded-xl ml-glass-icon flex items-center justify-center cursor-pointer"
              aria-label="Direct messages"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-2xl w-full mx-auto pb-24">
        {tab === 'search' ? (
          <div className="p-3 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubmittedSearch(searchQuery.trim());
              }}
              className="relative flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Instagram photos, reels & creators..."
                  className="w-full h-11 pl-10 pr-8 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#DD2A7B]/50"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSubmittedSearch('');
                      setExploreCat('all');
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="h-11 px-4 rounded-xl bg-gradient-to-r from-[#FD5949] to-[#D6249F] text-white text-xs font-bold cursor-pointer"
              >
                Search
              </button>
            </form>

            {/* Explore Category Filter Buttons */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {IG_EXPLORE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setExploreCat(cat.id);
                    const q = cat.q || '';
                    setSearchQuery(q);
                    setSubmittedSearch(q);
                  }}
                  className={`h-10 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                    exploreCat === cat.id
                      ? 'ml-glass-chip ring-1 ring-[#DD2A7B]/60 text-[#DD2A7B] dark:text-amber-300'
                      : 'ml-glass-chip hover:brightness-95'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {loading && filteredPosts.length === 0 && matchingSearchCreators.length === 0 ? (
              <div className="py-16 flex justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#DD2A7B]" />
              </div>
            ) : filteredPosts.length === 0 && matchingSearchCreators.length === 0 ? (
              <div className="py-14 text-center space-y-2">
                <p className="text-sm font-bold">No matching posts or accounts found</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSubmittedSearch('');
                    setSearchCreators([]);
                    setExploreCat('all');
                  }}
                  className="h-10 px-4 rounded-xl bg-[#DD2A7B] text-white text-xs font-bold cursor-pointer"
                >
                  Reset Explore
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {matchingSearchCreators.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                      Accounts
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {matchingSearchCreators.map((c) => (
                        <div
                          key={c.id}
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
                                source: 'instagram',
                              })
                            }
                            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                          >
                            <SafeAvatarImg src={c.avatar} name={c.displayName} className="w-10 h-10 rounded-full" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">{c.displayName}</p>
                              <p className="text-[11px] text-zinc-500 truncate">@{c.username}</p>
                            </div>
                          </button>
                          <SupportButton
                            creatorId={c.id}
                            source="instagram"
                            displayName={c.displayName}
                            username={c.username}
                            avatar={c.avatar}
                            size="xs"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {filteredPosts.length > 0 && (
                  <div className="grid grid-cols-3 gap-0.5 sm:gap-1.5">
                    {filteredPosts.map((p) => {
                      const photos = getIgPhotoList(p);
                      const isCarousel = photos.length >= 2;
                      const isVideo = p.mediaType === 'video';
                      const thumb = p.thumbnailUrl || photos[0];
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => openGridTile(p)}
                          className="relative aspect-square rounded-lg bg-zinc-900 ml-floating-tile overflow-hidden group cursor-pointer"
                        >
                          <SafeThumbImg
                            src={thumb}
                            alt={p.content}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            fallbackLabel="IG"
                          />
                          {isCarousel ? (
                            <Layers className="w-4 h-4 text-white absolute top-2 right-2 drop-shadow" />
                          ) : isVideo ? (
                            <Play className="w-4 h-4 text-white fill-white/80 absolute top-2 right-2 drop-shadow" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : tab === 'reels' ? (
          activeReel ? (
            <div
              className={
                isCommentsOpen
                  ? 'fixed top-0 inset-x-0 z-[57] h-[38dvh] max-w-lg sm:max-w-2xl mx-auto bg-black overflow-hidden'
                  : 'relative h-[calc(100dvh-116px)] max-w-md mx-auto bg-black overflow-hidden'
              }
              onTouchStart={(e) => {
                touchStartYRef.current = e.touches[0]?.clientY ?? null;
                touchStartXRef.current = e.touches[0]?.clientX ?? null;
                touchStartTimeRef.current = Date.now();
              }}
              onTouchEnd={(e) => {
                const startY = touchStartYRef.current;
                const startX = touchStartXRef.current;
                const elapsed = Date.now() - touchStartTimeRef.current;
                touchStartYRef.current = null;
                touchStartXRef.current = null;
                if (isCommentsOpen) return;
                if (startX !== null && startY !== null) {
                  const endX = e.changedTouches[0]?.clientX ?? startX;
                  const endY = e.changedTouches[0]?.clientY ?? startY;
                  const dx = endX - startX;
                  const dy = Math.abs(endY - startY);
                  if (
                    (Math.abs(dx) >= 68 || (Math.abs(dx) >= 36 && elapsed <= 260)) &&
                    dy < 65 &&
                    Math.abs(dx) > dy * 1.35
                  ) {
                    setTab('home');
                    return;
                  }
                }
                if (startY === null) return;
                const endY = e.changedTouches[0]?.clientY ?? startY;
                const delta = startY - endY;
                if (delta > 50) setReelIdx((i) => Math.min(Math.max(0, reelPosts.length - 1), i + 1));
                else if (delta < -50) setReelIdx((i) => Math.max(0, i - 1));
              }}
              onWheel={(e) => {
                const now = Date.now();
                if (now - lastReelWheelRef.current < 360) return;
                if (Math.abs(e.deltaY) > 35) {
                  lastReelWheelRef.current = now;
                  if (e.deltaY > 0) setReelIdx((i) => Math.min(Math.max(0, reelPosts.length - 1), i + 1));
                  else setReelIdx((i) => Math.max(0, i - 1));
                }
              }}
            >
              {activeReel.mediaUrl ? (
                <>
                  {activeReel.thumbnailUrl && (
                    <SafeThumbImg
                      src={activeReel.thumbnailUrl}
                      alt={activeReel.content}
                      className={`absolute inset-0 z-[2] w-full h-full object-cover pointer-events-none transition-opacity duration-200 ${
                        reelFrameReady ? 'opacity-0' : 'opacity-100'
                      }`}
                    />
                  )}
                  <video
                    key={activeReel.id}
                    src={unwrapDirectMediaUrl(activeReel.mediaUrl) || activeReel.mediaUrl}
                    poster={activeReel.thumbnailUrl}
                    autoPlay
                    loop
                    playsInline
                    preload="auto"
                    muted={muted}
                    onLoadedData={() => setReelFrameReady(true)}
                    onCanPlay={(e) => {
                      const v = e.currentTarget;
                      if (v.paused) {
                        v.play().catch((err) => {
                          if (err?.name === 'NotAllowedError') {
                            v.muted = true;
                            setMuted(true);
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
                    onPlaying={(e) => {
                      clearVideoStallRecovery(e.currentTarget);
                      setReelFrameReady(true);
                    }}
                    onPause={(e) => {
                      if (isVideoRecoveringStall(e.currentTarget)) return;
                      clearVideoStallRecovery(e.currentTarget);
                    }}
                    onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                    onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
                    onClick={() => setMuted((m) => !m)}
                    className="w-full h-full object-cover cursor-pointer"
                  />
                </>
              ) : (
                <SafeThumbImg
                  src={activeReel.thumbnailUrl}
                  alt={activeReel.content}
                  className="w-full h-full object-cover"
                />
              )}
              {!isCommentsOpen && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 to-transparent" />
              )}

              {!isCommentsOpen && (
                <div className="absolute left-3.5 right-20 bottom-4 text-white space-y-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCreator({
                        id: activeReel.author.id,
                        name: activeReel.author.displayName,
                        username: activeReel.author.username,
                        avatar: activeReel.author.avatar,
                        source: 'instagram',
                      })
                    }
                    className="flex items-center gap-2 cursor-pointer"
                  >
                    <SafeAvatarImg
                      src={activeReel.author.avatar}
                      name={activeReel.author.displayName}
                      className="w-8 h-8 rounded-full border border-white/60"
                    />
                    <span className="text-xs font-bold">
                      {activeReel.author.username || activeReel.author.displayName}
                    </span>
                  </button>
                  <p className="text-xs text-white/95 line-clamp-2">
                    <TranslatableText text={activeReel.content || ''} showToggle={false} />
                  </p>
                </div>
              )}

              {!isCommentsOpen && (
                <div className="absolute right-2.5 bottom-4 flex flex-col items-center gap-3 text-white">
                  {/* MOTHERLAND Fire Reaction */}
                  <div className="relative flex flex-col items-center">
                    {pickerPostId === activeReel.id && (
                      <div className="absolute right-14 top-1/2 -translate-y-1/2 z-30 flex items-center gap-1 p-1.5 rounded-2xl ml-glass-elevated bg-zinc-950/90 shadow-2xl">
                        {FIRE_REACTIONS.map((rx) => (
                          <button
                            key={rx.type}
                            type="button"
                            onClick={() => reactToPost(activeReel.id, rx.type)}
                            className="p-1 rounded-xl hover:scale-125 transition-transform cursor-pointer"
                            title={rx.label}
                          >
                            <img src={rx.assetUrl} alt={rx.label} className="w-7 h-7 object-contain" />
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => reactToPost(activeReel.id, userReactions[activeReel.id] || 'like')}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setPickerPostId((cur) => (cur === activeReel.id ? null : activeReel.id));
                      }}
                      className="min-w-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                    >
                      <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                        {(() => {
                          const rx = FIRE_REACTIONS.find((r) => r.type === userReactions[activeReel.id]);
                          return rx ? (
                            <img src={rx.assetUrl} alt={rx.label} className="w-6 h-6 object-contain drop-shadow-[0_0_8px_rgba(255,140,0,0.85)]" />
                          ) : (
                            <FireLikeIcon size={24} active={false} />
                          );
                        })()}
                      </span>
                      <span className="text-[10px] font-semibold tabular-nums drop-shadow">
                        {formatCompactCount((activeReel.stats?.likes || 0) + (likedIds[activeReel.id] ? 1 : 0))}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerPostId((cur) => (cur === activeReel.id ? null : activeReel.id))}
                      className="mt-0.5 text-[10px] text-orange-300 font-bold leading-none px-2 py-1 rounded-lg ml-glass-icon-dark cursor-pointer"
                      aria-label="Choose fire reaction"
                    >
                      +🔥
                    </button>
                  </div>

                  {/* MOTHERLAND Talk Comment */}
                  <button
                    type="button"
                    onClick={() => openPostComments(activeReel, true)}
                    className="min-w-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                      <TalkIcon size={24} />
                    </span>
                    <span className="text-[10px] font-semibold tabular-nums drop-shadow">
                      {formatCompactCount(activeReel.stats?.comments)}
                    </span>
                  </button>

                  {/* MOTHERLAND Boost Share */}
                  <button
                    type="button"
                    onClick={() => void handleShare(activeReel)}
                    className="min-w-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                    aria-label="Share"
                  >
                    <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                      <BoostIcon size={24} />
                    </span>
                    <span className="text-[10px] font-semibold tabular-nums drop-shadow">
                      {formatCompactCount(activeReel.stats?.shares)}
                    </span>
                  </button>

                  {/* MOTHERLAND Vault Save */}
                  <button
                    type="button"
                    onClick={() => handleToggleSavePost(activeReel.id)}
                    className="min-w-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                    aria-label="Save"
                  >
                    <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                      <VaultIcon size={23} active={Boolean(savedIds[activeReel.id] || activeReel.userInteractions?.isSaved)} />
                    </span>
                    <span className="text-[10px] font-semibold drop-shadow">
                      {savedIds[activeReel.id] ? 'Saved' : 'Save'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                    aria-label="Toggle mute"
                  >
                    {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="py-20 flex flex-col items-center gap-2 text-zinc-500">
              {loading ? (
                <>
                  <Loader2 className="w-7 h-7 animate-spin text-[#DD2A7B]" />
                  <span className="text-xs">Loading Instagram Reels...</span>
                </>
              ) : (
                <>
                  <p className="text-sm font-bold">No Reels loaded yet</p>
                  <button
                    type="button"
                    onClick={() => void fetchInstagram(1, true, undefined, 'video')}
                    className="h-10 px-4 rounded-xl bg-[#DD2A7B] text-white text-xs font-bold cursor-pointer"
                  >
                    Load Reels
                  </button>
                </>
              )}
            </div>
          )
        ) : (
          <>
            {/* Instagram Stories Rainbow Ring Tray */}
            {tab === 'home' && storyItems.length > 0 && (
              <div className="flex items-center gap-3 overflow-x-auto no-scrollbar px-3 py-3 border-b border-zinc-200 dark:border-zinc-800">
                {storyItems.map((item, idx) => (
                  <button
                    key={item.author.username || item.author.id}
                    type="button"
                    onClick={() => setStoryIdx(idx)}
                    className="flex flex-col items-center gap-1 shrink-0 w-16 cursor-pointer"
                  >
                    <div className="p-[2.5px] rounded-full bg-gradient-to-tr from-[#FDF497] via-[#FD5949] to-[#D6249F]">
                      <div className="p-[2px] rounded-full bg-white dark:bg-black">
                        <SafeAvatarImg
                          src={item.author.avatar}
                          name={item.author.displayName}
                          className="w-13 h-13 rounded-full"
                          fallbackBg="bg-gradient-to-tr from-[#FD5949] to-[#D6249F] text-white"
                        />
                      </div>
                    </div>
                    <span className="text-[11px] truncate w-full text-center">
                      {item.author.username || item.author.displayName}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {tab === 'profile' && (
              <div className="border-b border-zinc-200 dark:border-zinc-800">
                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <SafeAvatarImg
                      src={currentUser?.avatar}
                      name={currentUser?.displayName || 'IG User'}
                      className="w-16 h-16 rounded-full"
                      fallbackBg="bg-[#DD2A7B] text-white"
                    />
                    <div>
                      <p className="font-bold text-sm">{currentUser?.displayName || 'Instagram Viewer'}</p>
                      <p className="text-xs text-zinc-500">
                        @{currentUser?.username || 'instagram_guest'} · {Object.values(savedIds).filter(Boolean).length} Saved
                      </p>
                    </div>
                  </div>
                  {!currentUser && (
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="h-10 px-4 rounded-lg bg-[#0095F6] text-white text-xs font-bold cursor-pointer"
                    >
                      Log In
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 border-t border-zinc-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setProfileTab('all')}
                    className={`min-h-[44px] text-xs font-bold border-b-2 cursor-pointer ${
                      profileTab === 'all'
                        ? 'border-zinc-950 dark:border-white'
                        : 'border-transparent text-zinc-400'
                    }`}
                  >
                    Posts ({posts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfileTab('saved')}
                    className={`min-h-[44px] text-xs font-bold border-b-2 cursor-pointer ${
                      profileTab === 'saved'
                        ? 'border-zinc-950 dark:border-white'
                        : 'border-transparent text-zinc-400'
                    }`}
                  >
                    Saved ({Object.values(savedIds).filter(Boolean).length})
                  </button>
                </div>
              </div>
            )}

            {loading && filteredPosts.length === 0 ? (
              <div className="py-20 flex flex-col items-center gap-2 text-zinc-500">
                <Loader2 className="w-7 h-7 animate-spin text-[#DD2A7B]" />
                <span className="text-xs">Loading Instagram feed...</span>
              </div>
            ) : tab === 'profile' ? (
              filteredPosts.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <p className="text-sm font-bold">No saved posts yet</p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-0.5 p-0.5">
                  {filteredPosts.map((p) => {
                    const photos = getIgPhotoList(p);
                    const isCarousel = photos.length >= 2;
                    const isVideo = p.mediaType === 'video';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => openGridTile(p)}
                        className="relative aspect-square bg-zinc-900 overflow-hidden cursor-pointer"
                      >
                        <SafeThumbImg
                          src={p.thumbnailUrl || photos[0]}
                          alt={p.content}
                          className="w-full h-full object-cover"
                        />
                        {isCarousel ? (
                          <Layers className="w-4 h-4 text-white absolute top-2 right-2 drop-shadow" />
                        ) : isVideo ? (
                          <Play className="w-4 h-4 text-white fill-white/80 absolute top-2 right-2 drop-shadow" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="px-2.5 sm:px-0 py-2 space-y-4">
                {filteredPosts.map((post, idx) => {
                  const isPlaying = playingId === post.id;
                  const liked = Boolean(likedIds[post.id]);
                  const saved = Boolean(savedIds[post.id] || post.userInteractions?.isSaved);
                  const photos = getIgPhotoList(post);
                  const isCarousel = photos.length >= 2;
                  const slideIdx = Math.min(carouselIdxMap[post.id] || 0, Math.max(0, photos.length - 1));
                  const caption = String(post.content || '').trim();
                  const isLongCaption = caption.length > 130;
                  const isExpanded = Boolean(expandedCaptions[post.id]);
                  const visibleCaption =
                    isLongCaption && !isExpanded ? `${caption.slice(0, 124).trimEnd()}...` : caption;

                  return (
                    <React.Fragment key={post.id}>
                      <article className="ml-glass ml-perf-card rounded-2xl overflow-hidden pb-3.5">
                        {/* Authentic IG Header */}
                        <div className="px-3 py-2.5 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCreator({
                                id: post.author.id,
                                name: post.author.displayName,
                                username: post.author.username,
                                avatar: post.author.avatar,
                                source: 'instagram',
                              })
                            }
                            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                          >
                            <div className="p-[1.5px] rounded-full bg-gradient-to-tr from-[#FDF497] via-[#FD5949] to-[#D6249F] shrink-0">
                              <SafeAvatarImg
                                src={post.author.avatar}
                                name={post.author.displayName}
                                className="w-8 h-8 rounded-full border border-white dark:border-black"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold truncate flex items-center gap-1">
                                <span className="truncate">
                                  {post.author.username || post.author.displayName}
                                </span>
                                {post.author.isVerified && (
                                  <span className="w-3.5 h-3.5 rounded-full bg-[#0095F6] text-white inline-flex items-center justify-center text-[9px] shrink-0">
                                    ✓
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                {post.mediaType === 'video'
                                  ? `Original audio · ${post.author.displayName}`
                                  : post.categoryLabel || 'Instagram'}
                              </p>
                            </div>
                          </button>
                          <div className="flex items-center gap-1">
                            <SupportButton
                              creatorId={post.author.id}
                              source="instagram"
                              displayName={post.author.displayName}
                              username={post.author.username}
                              avatar={post.author.avatar}
                              size="xs"
                            />
                            <button
                              type="button"
                              onClick={() => openGridTile(post)}
                              className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                              aria-label="Inspect post"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Authentic IG Media: Multi-Photo Carousel | Single Photo | Inline Reel Video */}
                        <div className="relative aspect-[4/5] max-h-[560px] w-full bg-black overflow-hidden">
                          {photos.length > 0 && post.mediaType !== 'video' ? (
                            <div
                              className="relative w-full h-full select-none"
                              onTouchStart={(e) => {
                                carouselTouchXRef.current = {
                                  id: post.id,
                                  x: e.touches[0]?.clientX ?? 0,
                                };
                              }}
                              onTouchEnd={(e) => {
                                if (!isCarousel || carouselTouchXRef.current?.id !== post.id) return;
                                const dx = (e.changedTouches[0]?.clientX ?? 0) - carouselTouchXRef.current.x;
                                carouselTouchXRef.current = null;
                                if (dx < -40 && slideIdx < photos.length - 1) {
                                  setCarouselIdxMap((m) => ({ ...m, [post.id]: slideIdx + 1 }));
                                } else if (dx > 40 && slideIdx > 0) {
                                  setCarouselIdxMap((m) => ({ ...m, [post.id]: slideIdx - 1 }));
                                }
                              }}
                              onClick={() => {
                                const now = Date.now();
                                if (lastTapRef.current.id === post.id && now - lastTapRef.current.t < 280) {
                                  triggerDoubleTapHeart(post);
                                  lastTapRef.current = { id: '', t: 0 };
                                  return;
                                }
                                lastTapRef.current = { id: post.id, t: now };
                              }}
                            >
                              <SafeThumbImg
                                src={photos[slideIdx]}
                                alt={post.content}
                                className="w-full h-full object-cover"
                                fallbackLabel="IG"
                              />

                              {/* Carousel 1/N Badge */}
                              {isCarousel && (
                                <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-black/70 text-white text-[11px] font-bold tabular-nums">
                                  {slideIdx + 1}/{photos.length}
                                </span>
                              )}

                              {/* Lightbox zoom trigger */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPhotoLightbox({ post, photos, index: slideIdx });
                                }}
                                className="absolute bottom-3 right-3 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 cursor-pointer"
                                aria-label="View full photo"
                              >
                                <Maximize2 className="w-4 h-4" />
                              </button>

                              {/* Carousel Prev / Next Arrows */}
                              {isCarousel && slideIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCarouselIdxMap((m) => ({ ...m, [post.id]: Math.max(0, slideIdx - 1) }));
                                  }}
                                  className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer"
                                  aria-label="Previous slide"
                                >
                                  <span className="w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center">
                                    <ChevronLeft className="w-4 h-4" />
                                  </span>
                                </button>
                              )}
                              {isCarousel && slideIdx < photos.length - 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCarouselIdxMap((m) => ({
                                      ...m,
                                      [post.id]: Math.min(photos.length - 1, slideIdx + 1),
                                    }));
                                  }}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center cursor-pointer"
                                  aria-label="Next slide"
                                >
                                  <span className="w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center">
                                    <ChevronRight className="w-4 h-4" />
                                  </span>
                                </button>
                              )}
                            </div>
                          ) : isPlaying && post.mediaUrl ? (
                            <video
                              key={post.id}
                              src={unwrapDirectMediaUrl(post.mediaUrl) || post.mediaUrl}
                              poster={post.thumbnailUrl}
                              autoPlay
                              controls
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
                              className="w-full h-full object-contain bg-black"
                            />
                          ) : (
                            <div
                              className="relative w-full h-full cursor-pointer"
                              onClick={() => {
                                const now = Date.now();
                                if (lastTapRef.current.id === post.id && now - lastTapRef.current.t < 260) {
                                  triggerDoubleTapHeart(post);
                                  lastTapRef.current = { id: '', t: 0 };
                                  return;
                                }
                                lastTapRef.current = { id: post.id, t: now };
                                if (post.mediaUrl) setPlayingId(post.id);
                              }}
                            >
                              <SafeThumbImg
                                src={post.thumbnailUrl}
                                alt={post.content}
                                className="w-full h-full object-cover"
                              />
                              {post.mediaUrl && (
                                <div className="absolute inset-0 flex items-center justify-center bg-black/15">
                                  <span className="w-12 h-12 rounded-full ml-glass-icon-dark text-white flex items-center justify-center shadow-lg">
                                    <Play className="w-5 h-5 fill-white ml-0.5" />
                                  </span>
                                </div>
                              )}
                              {post.mediaType === 'video' && (
                                <span className="absolute top-3 right-3 w-7 h-7 rounded-lg bg-black/60 text-white flex items-center justify-center">
                                  <Film className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>
                          )}

                          {heartBurstPostId === post.id && (
                            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                              <FireLikeIcon size={88} active className="animate-ping" />
                            </div>
                          )}
                        </div>

                        {/* Carousel Pagination Indicator Dots */}
                        {isCarousel && (
                          <div className="flex items-center justify-center gap-1.5 pt-2.5">
                            {photos.slice(0, 10).map((_, dIdx) => (
                              <button
                                key={`${post.id}_dot_${dIdx}`}
                                type="button"
                                onClick={() => setCarouselIdxMap((m) => ({ ...m, [post.id]: dIdx }))}
                                aria-label={`Slide ${dIdx + 1}`}
                                className={`rounded-full transition-all cursor-pointer ${
                                  dIdx === slideIdx
                                    ? 'w-2 h-2 bg-[#0095F6]'
                                    : 'w-1.5 h-1.5 bg-zinc-300 dark:bg-zinc-600'
                                }`}
                              />
                            ))}
                          </div>
                        )}

                        {/* Authentic Instagram Left Icons + Right-Aligned Save Action Row */}
                        <div className="px-3 pt-2 flex items-center justify-between relative">
                          <div className="flex items-center gap-1 relative">
                            <button
                              type="button"
                              onClick={() => reactToPost(post.id, userReactions[post.id] || 'like')}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setPickerPostId((cur) => (cur === post.id ? null : post.id));
                              }}
                              className={`min-h-[44px] px-2.5 flex items-center justify-center gap-1 rounded-xl text-xs cursor-pointer ${
                                liked ? 'ml-flame-box-active font-bold' : 'hover:bg-black/5 dark:hover:bg-white/5 font-semibold'
                              }`}
                              aria-label="Like"
                            >
                              {(() => {
                                const rx = FIRE_REACTIONS.find((r) => r.type === userReactions[post.id]);
                                return rx ? (
                                  <img src={rx.assetUrl} alt={rx.label} className="w-5 h-5 object-contain" />
                                ) : (
                                  <FireLikeIcon size={21} active={false} />
                                );
                              })()}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPickerPostId((cur) => (cur === post.id ? null : post.id))}
                              aria-label="Choose fire reaction"
                              className="min-h-[44px] px-1.5 rounded-xl text-[10px] font-bold text-zinc-400 hover:text-orange-400 cursor-pointer"
                            >
                              ▾
                            </button>

                            {pickerPostId === post.id && (
                              <div className="absolute bottom-12 left-0 z-30 flex items-center gap-1 p-1.5 ml-glass-elevated rounded-2xl shadow-xl">
                                {FIRE_REACTIONS.map((r) => (
                                  <button
                                    key={r.type}
                                    type="button"
                                    title={r.label}
                                    onClick={() => reactToPost(post.id, r.type)}
                                    className="p-1 rounded-xl hover:scale-125 transition-transform cursor-pointer"
                                  >
                                    <img src={r.assetUrl} alt={r.label} className="w-7 h-7 object-contain" />
                                  </button>
                                ))}
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => openPostComments(post)}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                              aria-label="Comment"
                            >
                              <TalkIcon size={21} />
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleShare(post)}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                              aria-label="Share"
                            >
                              <BoostIcon size={21} />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleToggleSavePost(post.id)}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                            aria-label="Save"
                          >
                            <VaultIcon size={21} active={Boolean(saved)} />
                          </button>
                        </div>

                        {/* Authentic IG Likes + Bold Username & Expandable Caption + View All Comments */}
                        <div className="px-3.5 pt-0.5 space-y-1 text-xs sm:text-[13px]">
                          <p className="font-bold tabular-nums">
                            {formatCompactCount((post.stats?.likes || 0) + (liked ? 1 : 0))} likes
                          </p>
                          {caption && (
                            <p className="leading-snug">
                              <span className="font-bold mr-1.5">
                                {post.author.username || post.author.displayName}
                              </span>
                              <TranslatableText text={visibleCaption} showToggle={false} />
                              {isLongCaption && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedCaptions((prev) => ({
                                      ...prev,
                                      [post.id]: !isExpanded,
                                    }))
                                  }
                                  className="ml-1.5 font-semibold text-zinc-500 dark:text-zinc-400 cursor-pointer"
                                >
                                  {isExpanded ? 'less' : 'more'}
                                </button>
                              )}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => openPostComments(post)}
                            className="text-zinc-500 dark:text-zinc-400 text-xs cursor-pointer block"
                          >
                            View all {formatCompactCount(post.stats?.comments)} comments
                          </button>
                        </div>
                      </article>

                      {/* Suggested Instagram Creators Horizontal Strip */}
                      {tab === 'home' && idx === 1 && storyItems.length >= 3 && (
                        <section className="px-3 py-4 rounded-2xl ml-glass space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-extrabold">Suggested for you</span>
                            <button
                              type="button"
                              onClick={() => setTab('search')}
                              className="text-xs font-bold text-[#0095F6] cursor-pointer"
                            >
                              Explore
                            </button>
                          </div>
                          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                            {storyItems.slice(0, 8).map((st) => (
                              <div
                                key={st.author.id}
                                className="w-36 shrink-0 p-3 rounded-2xl ml-glass ml-floating-tile flex flex-col items-center gap-2 text-center"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenCreator({
                                      id: st.author.id,
                                      name: st.author.displayName,
                                      username: st.author.username,
                                      avatar: st.author.avatar,
                                      source: 'instagram',
                                    })
                                  }
                                  className="cursor-pointer"
                                >
                                  <SafeAvatarImg
                                    src={st.author.avatar}
                                    name={st.author.displayName}
                                    className="w-14 h-14 rounded-full mx-auto"
                                  />
                                  <p className="text-xs font-bold truncate w-28 mt-1.5">
                                    {st.author.username || st.author.displayName}
                                  </p>
                                </button>
                                <SupportButton
                                  creatorId={st.author.id}
                                  source="instagram"
                                  displayName={st.author.displayName}
                                  username={st.author.username}
                                  avatar={st.author.avatar}
                                  size="xs"
                                />
                              </div>
                            ))}
                          </div>
                        </section>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
            {tab !== 'profile' && (
              <div ref={sentinelRef} className="h-6" aria-hidden="true" />
            )}
          </>
        )}
      </main>

      {/* Instagram Photo / Carousel Lightbox Viewer Modal */}
      {photoLightbox && (
        <div
          className="fixed inset-0 z-[75] bg-black/95 text-white flex flex-col"
          onClick={() => setPhotoLightbox(null)}
        >
          <div
            className="px-3 sm:px-5 py-3 flex items-center justify-between border-b border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                const p = photoLightbox.post;
                setPhotoLightbox(null);
                onOpenCreator({
                  id: p.author.id,
                  name: p.author.displayName,
                  username: p.author.username,
                  avatar: p.author.avatar,
                  source: 'instagram',
                });
              }}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            >
              <SafeAvatarImg
                src={photoLightbox.post.author.avatar}
                name={photoLightbox.post.author.displayName}
                className="w-8 h-8 rounded-full"
              />
              <span className="text-xs font-bold truncate">
                {photoLightbox.post.author.username || photoLightbox.post.author.displayName}
              </span>
              {photoLightbox.photos.length > 1 && (
                <span className="text-[11px] text-white/60 tabular-nums">
                  · {photoLightbox.index + 1}/{photoLightbox.photos.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPhotoLightbox(null)}
              className="w-11 h-11 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
              aria-label="Close photo"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="flex-1 relative flex items-center justify-center p-2 sm:p-6 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <SafeThumbImg
              src={photoLightbox.photos[photoLightbox.index]}
              alt={photoLightbox.post.content}
              className="max-w-full max-h-full object-contain rounded-lg"
              fallbackLabel="IG"
            />
            {photoLightbox.photos.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={photoLightbox.index === 0}
                  onClick={() =>
                    setPhotoLightbox((cur) =>
                      cur ? { ...cur, index: Math.max(0, cur.index - 1) } : null
                    )
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full ml-glass-icon-dark flex items-center justify-center disabled:opacity-30 cursor-pointer"
                  aria-label="Previous slide"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={photoLightbox.index >= photoLightbox.photos.length - 1}
                  onClick={() =>
                    setPhotoLightbox((cur) =>
                      cur
                        ? { ...cur, index: Math.min(cur.photos.length - 1, cur.index + 1) }
                        : null
                    )
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full ml-glass-icon-dark flex items-center justify-center disabled:opacity-30 cursor-pointer"
                  aria-label="Next slide"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          <div
            className="px-4 py-3 border-t border-white/10 bg-black/80 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            {photoLightbox.post.content && (
              <p className="text-xs sm:text-sm text-white/90 line-clamp-2">
                <span className="font-bold mr-1.5">
                  {photoLightbox.post.author.username || photoLightbox.post.author.displayName}
                </span>
                {photoLightbox.post.content}
              </p>
            )}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    reactToPost(photoLightbox.post.id, userReactions[photoLightbox.post.id] || 'like')
                  }
                  className="min-w-[44px] min-h-[44px] rounded-xl ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                  aria-label="Like"
                >
                  <FireLikeIcon size={20} active={Boolean(likedIds[photoLightbox.post.id])} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = photoLightbox.post;
                    setPhotoLightbox(null);
                    openPostComments(p);
                  }}
                  className="min-w-[44px] min-h-[44px] rounded-xl ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                  aria-label="Comment"
                >
                  <TalkIcon size={20} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare(photoLightbox.post)}
                  className="min-w-[44px] min-h-[44px] rounded-xl ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                  aria-label="Share"
                >
                  <BoostIcon size={20} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleToggleSavePost(photoLightbox.post.id)}
                className="min-w-[44px] min-h-[44px] rounded-xl ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Save"
              >
                <VaultIcon size={20} active={Boolean(savedIds[photoLightbox.post.id])} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Story Progress Viewer Modal */}
      {storyIdx !== null && storyItems[storyIdx] && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center p-0 sm:p-4"
          onClick={() => setStoryIdx(null)}
        >
          <div
            className="relative w-full h-full sm:max-w-md sm:h-[88dvh] sm:rounded-2xl overflow-hidden bg-zinc-950 text-white flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="absolute top-2.5 inset-x-3 z-20 flex gap-1">
              {storyItems.map((st, idx) => (
                <div key={st.id} className="h-0.5 flex-1 rounded-full bg-white/30 overflow-hidden">
                  <div
                    className={`h-full bg-white ${
                      idx <= storyIdx ? 'w-full' : 'w-0'
                    }`}
                  />
                </div>
              ))}
            </div>

            <div className="absolute top-5 inset-x-3 z-20 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const st = storyItems[storyIdx];
                  setStoryIdx(null);
                  onOpenCreator({
                    id: st.author.id,
                    name: st.author.displayName,
                    username: st.author.username,
                    avatar: st.author.avatar,
                    source: 'instagram',
                  });
                }}
                className="flex items-center gap-2 cursor-pointer"
              >
                <SafeAvatarImg
                  src={storyItems[storyIdx].author.avatar}
                  name={storyItems[storyIdx].author.displayName}
                  className="w-8 h-8 rounded-full border border-white"
                />
                <span className="text-xs font-bold">
                  {storyItems[storyIdx].author.username || storyItems[storyIdx].author.displayName}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setStoryIdx(null)}
                className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Close story"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 relative flex items-center justify-center bg-black">
              {storyItems[storyIdx].mediaType === 'video' && storyItems[storyIdx].mediaUrl ? (
                <video
                  key={storyItems[storyIdx].id}
                  src={unwrapDirectMediaUrl(storyItems[storyIdx].mediaUrl) || storyItems[storyIdx].mediaUrl}
                  poster={storyItems[storyIdx].thumbnailUrl}
                  autoPlay
                  playsInline
                  loop
                  onWaiting={(e) => handleVideoStallOrWait(e.currentTarget)}
                  onStalled={(e) => handleVideoStallOrWait(e.currentTarget)}
                  onPlaying={(e) => clearVideoStallRecovery(e.currentTarget)}
                  onPause={(e) => {
                    if (isVideoRecoveringStall(e.currentTarget)) return;
                    clearVideoStallRecovery(e.currentTarget);
                  }}
                  onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                  onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <SafeThumbImg
                  src={getIgPhotoList(storyItems[storyIdx])[0] || storyItems[storyIdx].thumbnailUrl}
                  alt={storyItems[storyIdx].content}
                  className="w-full h-full object-contain bg-black"
                />
              )}
              <button
                type="button"
                onClick={() => setStoryIdx((i) => (i !== null && i > 0 ? i - 1 : 0))}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Previous story"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setStoryIdx((i) => (i !== null && i < storyItems.length - 1 ? i + 1 : null))
                }
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Next story"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-gradient-to-t from-black to-transparent flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = storyItems[storyIdx];
                  setStoryIdx(null);
                  if (target.mediaType === 'video') {
                    const idxInReels = reelPosts.findIndex((p) => p.id === target.id);
                    setReelIdx(idxInReels >= 0 ? idxInReels : 0);
                    setTab('reels');
                  } else {
                    const ph = getIgPhotoList(target);
                    if (ph.length > 0) setPhotoLightbox({ post: target, photos: ph, index: 0 });
                  }
                }}
                className="flex-1 h-10 px-4 rounded-full ml-glass-icon-dark text-xs font-bold text-left truncate cursor-pointer"
              >
                {storyItems[storyIdx].mediaType === 'video' ? 'Watch Reel · ' : 'View Post · '}
                {storyItems[storyIdx].content || storyItems[storyIdx].author.displayName}
              </button>
              <button
                type="button"
                onClick={() => reactToPost(storyItems[storyIdx].id, userReactions[storyItems[storyIdx].id] || 'like')}
                className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Like story"
              >
                <FireLikeIcon size={20} active={Boolean(likedIds[storyItems[storyIdx].id])} />
              </button>
              <button
                type="button"
                onClick={() => void handleShare(storyItems[storyIdx])}
                className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Share story"
              >
                <BoostIcon size={20} />
              </button>
              <button
                type="button"
                onClick={() => handleToggleSavePost(storyItems[storyIdx].id)}
                className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Save story"
              >
                <VaultIcon size={20} active={Boolean(savedIds[storyItems[storyIdx].id])} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Activity Notifications Modal */}
      {activityOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActivityOpen(false)}
        >
          <div
            className="w-full sm:max-w-md ml-glass-elevated rounded-t-2xl sm:rounded-2xl p-4 max-h-[75dvh] overflow-y-auto space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Activity</h3>
              <button
                type="button"
                onClick={() => setActivityOpen(false)}
                className="w-10 h-10 rounded-full ml-glass-icon flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {storyItems.slice(0, 6).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setActivityOpen(false);
                    onOpenCreator({
                      id: item.author.id,
                      name: item.author.displayName,
                      username: item.author.username,
                      avatar: item.author.avatar,
                      source: 'instagram',
                    });
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                >
                  <SafeAvatarImg
                    src={item.author.avatar}
                    name={item.author.displayName}
                    className="w-10 h-10 rounded-full"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">
                      {item.author.username || item.author.displayName}
                    </p>
                    <p className="text-[11px] text-zinc-500 truncate">
                      {item.mediaType === 'video' ? 'Shared a new Reel' : 'Shared a new Photo'}
                    </p>
                  </div>
                </button>
                <SupportButton
                  creatorId={item.author.id}
                  source="instagram"
                  displayName={item.author.displayName}
                  username={item.author.username}
                  avatar={item.author.avatar}
                  size="xs"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}

      {/* Authentic Instagram Bottom Navigation */}
      <nav
        aria-label="Instagram Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/85 dark:bg-[#0D1017]/90 backdrop-blur-md border-t border-zinc-200/70 dark:border-white/10 px-2 pt-1 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => setTab('home')}
            className={`min-h-[46px] flex items-center justify-center cursor-pointer ${
              tab === 'home' ? 'text-zinc-950 dark:text-white' : 'text-zinc-400'
            }`}
            aria-label="Instagram Home"
          >
            <span className={`w-10 h-9 rounded-xl flex items-center justify-center ${tab === 'home' ? 'ml-glass-icon' : ''}`}>
              <Home className="w-5 h-5" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`min-h-[46px] flex items-center justify-center cursor-pointer ${
              tab === 'search' ? 'text-zinc-950 dark:text-white' : 'text-zinc-400'
            }`}
            aria-label="Instagram Search"
          >
            <span className={`w-10 h-9 rounded-xl flex items-center justify-center ${tab === 'search' ? 'ml-glass-icon' : ''}`}>
              <Search className="w-5 h-5" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => (currentUser ? onOpenCreate('post') : onOpenAuth())}
            className="min-h-[46px] flex items-center justify-center text-zinc-900 dark:text-white cursor-pointer"
            aria-label="Create Instagram Post"
          >
            <span className="w-10 h-9 rounded-xl ml-glass-icon flex items-center justify-center">
              <PlusSquare className="w-5 h-5" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('reels')}
            className={`min-h-[46px] flex items-center justify-center cursor-pointer ${
              tab === 'reels' ? 'text-zinc-950 dark:text-white' : 'text-zinc-400'
            }`}
            aria-label="Instagram Reels"
          >
            <span className={`w-10 h-9 rounded-xl flex items-center justify-center ${tab === 'reels' ? 'ml-glass-icon' : ''}`}>
              <Film className="w-5 h-5" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`min-h-[46px] flex items-center justify-center cursor-pointer ${
              tab === 'profile' ? 'text-zinc-950 dark:text-white' : 'text-zinc-400'
            }`}
            aria-label="Instagram Profile"
          >
            <span className={`w-10 h-9 rounded-xl flex items-center justify-center ${tab === 'profile' ? 'ml-glass-icon' : ''}`}>
              <User className="w-5 h-5" />
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
};
