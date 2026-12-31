import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Home,
  Loader2,
  MessageSquare,
  Music2,
  Play,
  Plus,
  Search,
  User,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../../api';
import type { PlatformSource, Post, ReactionType, UserProfile } from '../../types';
import { FIRE_REACTIONS } from '../../data/fireEmojiCatalog';
import { BoostIcon, FireLikeIcon, TalkIcon, VaultIcon } from '../fire/MotherlandIcons';
import { SupportButton } from '../common/SupportButton';
import {
  SUPPORT_CHANGED_EVENT,
  getSupportedCreatorsList,
  hydrateSupportState,
  isCreatorSupported,
  type SupportedCreatorSnapshot,
} from '../../services/supportState';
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
import {
  formatCompactCount,
  PlatformQuickSwitcher,
  SafeAvatarImg,
  SafeThumbImg,
  type PlatformWorkspaceProps,
} from './platformTypes';

type TikTokTopTab = 'explore' | 'following' | 'foryou';
type TikTokBottomTab = 'home' | 'friends' | 'inbox' | 'profile';
type TikTokProfileTab = 'liked' | 'saved';

export const TikTokAppView: React.FC<PlatformWorkspaceProps> = ({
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
  const [topTab, setTopTab] = useState<TikTokTopTab>('foryou');
  const [bottomTab, setBottomTab] = useState<TikTokBottomTab>('home');
  const [profileTab, setProfileTab] = useState<TikTokProfileTab>('saved');
  const [items, setItems] = useState<Post[]>([]);
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [userReactions, setUserReactions] = useState<Record<string, ReactionType>>({});
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [burstHeartKey, setBurstHeartKey] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<Post[]>([]);
  const [searchCreators, setSearchCreators] = useState<Array<{
    id: string;
    displayName: string;
    username: string;
    avatar: string;
    source: PlatformSource;
    bio?: string;
    followersCount?: number;
  }>>([]);
  const [serverCreators, setServerCreators] = useState<Array<{
    id: string;
    displayName: string;
    username: string;
    avatar: string;
    source: PlatformSource;
    bio?: string;
    followersCount?: number;
  }>>([]);
  const [searching, setSearching] = useState(false);
  const [toast, setToast] = useState('');
  const [supportedCreators, setSupportedCreators] = useState<SupportedCreatorSnapshot[]>(() =>
    getSupportedCreatorsList('tiktok')
  );
  const [followedVideos, setFollowedVideos] = useState<Post[]>([]);
  const [loadingFollowing, setLoadingFollowing] = useState(false);
  const fetchedFollowedKeysRef = useRef<Set<string>>(new Set());

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const gridSentinelRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartTimeRef = useRef<number>(0);
  const lastTapRef = useRef<number>(0);
  const hydratedRef = useRef(false);
  const itemsRef = useRef<Post[]>([]);
  const loadedIdsRef = useRef<Set<string>>(new Set());
  const pageRef = useRef(1);
  const loadingMoreRef = useRef(false);
  const pausedRef = useRef(false);
  const activeIndexRef = useRef(0);
  activeIndexRef.current = activeIndex;

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const likedIds = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const [id, rx] of Object.entries(userReactions)) {
      if (rx) map[id] = true;
    }
    return map;
  }, [userReactions]);

  useEffect(() => {
    itemsRef.current = items;
    const nextSet = new Set<string>();
    for (const p of items) {
      if (p.id) nextSet.add(p.id);
      if (p.externalId) nextSet.add(p.externalId);
    }
    loadedIdsRef.current = nextSet;
  }, [items]);

  const loadVideos = useCallback(async (targetPage = 1, append = false, query?: string) => {
    if (append) {
      if (loadingMoreRef.current) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else if (!query && itemsRef.current.length === 0) {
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
        bio?: string;
        followersCount?: number;
      }> = [];
      let serverHasMore = true;
      const maxTries = append && !query ? 2 : 1;

      for (let attempt = 0; attempt < maxTries; attempt++) {
        const res = await api.getSocialMixedFeed(attemptPage, 20, undefined, {
          bucket: 'tiktok',
          sourceFilter: 'tiktok',
          query,
          excludeIds: append && !query ? new Set(loadedIdsRef.current) : undefined,
          strictExclude: !query && attempt === 0,
        });
        const fetched = (res.posts || []).filter(
          (p: Post) => p.source === 'tiktok' && (p.mediaUrl || p.thumbnailUrl)
        );
        if (Array.isArray(res.creators) && res.creators.length > 0) {
          fetchedCreators = res.creators.filter((c) => c.source === 'tiktok');
        }
        serverHasMore = res.hasMore !== false;
        const netNew = fetched.filter(
          (p) => !loadedIdsRef.current.has(p.id) && (!p.externalId || !loadedIdsRef.current.has(p.externalId))
        );
        finalFetched = fetched;
        if (!append || netNew.length > 0 || !serverHasMore) break;
        attemptPage += 1;
      }

      if (query) {
        setSearchResults(finalFetched);
        setSearchCreators(fetchedCreators);
      } else {
        if (fetchedCreators.length > 0) {
          setServerCreators((prev) => {
            const seen = new Set(prev.map((c) => (c.username || c.id).toLowerCase()));
            const merged = [...prev];
            for (const c of fetchedCreators) {
              const k = (c.username || c.id).toLowerCase();
              if (!seen.has(k)) {
                seen.add(k);
                merged.push(c);
              }
            }
            return merged;
          });
        }
        setItems((prev) => {
          if (!append) {
            if (finalFetched.length === 0) return prev;
            if (prev.length === 0) return finalFetched;
            const active = prev[Math.min(activeIndexRef.current, prev.length - 1)];
            if (!active) return finalFetched;
            const activeKey = active.externalId || active.id;
            const rest = finalFetched.filter((x) => (x.externalId || x.id) !== activeKey && x.id !== active.id);
            return [active, ...rest];
          }
          const seen = new Set(prev.map((x) => x.externalId || x.id));
          const seenId = new Set(prev.map((x) => x.id));
          const merged = [...prev];
          for (const it of finalFetched) {
            const key = it.externalId || it.id;
            if (!seen.has(key) && !seenId.has(it.id)) {
              seen.add(key);
              seenId.add(it.id);
              merged.push(it);
            }
          }
          return merged;
        });
        pageRef.current = attemptPage;
        setPage(attemptPage);
        setHasMore(serverHasMore || !append);
      }
    } catch {
      // keep existing items and allow retry
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setLoading(false);
      setSearching(false);
    }
  }, []);

  // 0ms instant SWR hydration from cached browser pool
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    void api.getCachedSocialPlatformInstant('tiktok', 24).then((cached) => {
      if (cached.posts.length > 0) {
        setItems((prev) => (prev.length > 0 ? prev : cached.posts));
        setLoading(false);
      }
    });
  }, []);

  useEffect(() => {
    void loadVideos(1, false);
  }, [loadVideos]);

  // Keep TikTok Following creators synced live with SupportButton & server state
  useEffect(() => {
    const refreshSupported = () => {
      setSupportedCreators(getSupportedCreatorsList('tiktok'));
    };
    refreshSupported();
    void hydrateSupportState().then(refreshSupported).catch(() => {});
    window.addEventListener(SUPPORT_CHANGED_EVENT, refreshSupported);
    return () => {
      window.removeEventListener(SUPPORT_CHANGED_EVENT, refreshSupported);
    };
  }, []);

  // Load real videos for each supported TikTok creator when Following tab is active
  useEffect(() => {
    if (topTab !== 'following' || bottomTab !== 'home') return;
    setActiveIndex(0);
    if (supportedCreators.length === 0) {
      setFollowedVideos([]);
      setLoadingFollowing(false);
      return;
    }

    const activeKeySet = new Set(
      supportedCreators.map(
        (c) => `tiktok:${(c.creatorId || c.username || c.displayName || '').trim().toLowerCase()}`
      )
    );
    // Prune videos from unfollowed creators immediately
    setFollowedVideos((prev) =>
      prev.filter((p) =>
        isCreatorSupported({
          creatorId: p.author.id,
          source: 'tiktok',
          username: p.author.username,
          displayName: p.author.displayName,
        })
      )
    );

    const toFetch = supportedCreators
      .filter((c) => {
        const k = `tiktok:${(c.creatorId || c.username || c.displayName || '').trim().toLowerCase()}`;
        return k && !fetchedFollowedKeysRef.current.has(k);
      })
      .slice(0, 8);

    if (toFetch.length === 0) return;

    let cancelled = false;
    setLoadingFollowing(true);

    void Promise.all(
      toFetch.map(async (c) => {
        const fetchKey = `tiktok:${(c.creatorId || c.username || c.displayName || '').trim().toLowerCase()}`;
        try {
          const prof = await api.getSocialCreatorProfile({
            source: 'tiktok',
            userId: c.creatorId,
            username: c.username,
            displayName: c.displayName,
            avatar: c.avatar,
          });
          fetchedFollowedKeysRef.current.add(fetchKey);
          const authorId = c.creatorId || prof?.creator?.id || c.username || c.displayName;
          const authorName = prof?.creator?.displayName || c.displayName || c.username || 'Creator';
          const authorUsername = (prof?.creator?.username || c.username || '').replace(/^@+/, '');
          const authorAvatar = prof?.creator?.avatar || c.avatar || '';
          const mapped: Post[] = (prof?.videos || [])
            .filter((v) => v && (v.videoUrl || v.thumbnailUrl))
            .map((v) => ({
              id: v.id,
              externalId: v.id,
              author: {
                id: authorId,
                displayName: authorName,
                username: authorUsername,
                avatar: authorAvatar,
              },
              source: 'tiktok' as PlatformSource,
              mediaType: 'video' as const,
              mediaUrl: v.videoUrl,
              thumbnailUrl: v.thumbnailUrl,
              duration: v.duration,
              content: v.title || '',
              hashtags: [],
              audience: 'public' as const,
              createdAt: v.createdAt || new Date().toISOString(),
              stats: {
                likes: Number(v.likes || 0),
                comments: Number(v.comments || 0),
                shares: Number(v.shares || 0),
              },
            }));
          return mapped;
        } catch {
          return [] as Post[];
        }
      })
    )
      .then((batches) => {
        if (cancelled) return;
        const incoming = batches.flat();
        if (incoming.length === 0) return;
        setFollowedVideos((prev) => {
          const seen = new Set<string>();
          const combined: Post[] = [];
          for (const post of [...incoming, ...prev]) {
            const key = String(post.externalId || post.id);
            if (!key || seen.has(key)) continue;
            const postAuthorKey = `tiktok:${(post.author.id || post.author.username || post.author.displayName || '').trim().toLowerCase()}`;
            if (
              activeKeySet.has(postAuthorKey) ||
              isCreatorSupported({
                creatorId: post.author.id,
                source: 'tiktok',
                username: post.author.username,
                displayName: post.author.displayName,
              })
            ) {
              seen.add(key);
              combined.push(post);
            }
          }
          return combined;
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingFollowing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [topTab, bottomTab, supportedCreators]);

  // Debounced live TikTok search
  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchText.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSearching(true);
      void loadVideos(1, false, trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [searchText, searchOpen, loadVideos]);

  // Load real friends when opening Friends tab
  useEffect(() => {
    if (bottomTab !== 'friends' || !currentUser) return;
    void api
      .getFriendsData()
      .then((data) => {
        if (Array.isArray(data?.friends)) setFriends(data.friends);
      })
      .catch(() => {});
  }, [bottomTab, currentUser]);

  const creatorsList = useMemo(() => {
    const map = new Map<string, Post['author']>();
    for (const c of serverCreators) {
      const k = (c.username || c.id).toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          id: c.id,
          username: c.username,
          displayName: c.displayName,
          avatar: c.avatar,
        });
      }
    }
    for (const p of items) {
      const k = (p.author.username || p.author.id).toLowerCase();
      if (!map.has(k)) map.set(k, p.author);
    }
    return Array.from(map.values());
  }, [items, serverCreators]);

  const matchingSearchCreators = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!searchOpen || !q) return [];
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    const map = new Map<string, { id: string; displayName: string; username: string; avatar: string }>();
    for (const c of searchCreators) {
      const k = (c.username || c.id).toLowerCase();
      if (!map.has(k)) map.set(k, c);
    }
    for (const p of searchResults) {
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
    for (const c of creatorsList) {
      const hay = `${c.displayName} ${c.username}`.toLowerCase();
      if (hay.includes(q) || (tokens.length > 0 && tokens.every((t) => hay.includes(t)))) {
        const k = (c.username || c.id).toLowerCase();
        if (!map.has(k)) map.set(k, c);
      }
    }
    return Array.from(map.values()).slice(0, 12);
  }, [searchOpen, searchText, searchCreators, searchResults, creatorsList]);

  const displayedItems = useMemo(() => {
    if (bottomTab === 'profile') {
      if (profileTab === 'liked') {
        const liked = items.filter((p) => likedIds[p.id]);
        return liked.length > 0 ? liked : items;
      }
      const savedList = items.filter((p) => savedIds[p.id] || p.userInteractions?.isSaved);
      return savedList.length > 0 ? savedList : items;
    }
    if (topTab === 'following') {
      if (supportedCreators.length === 0) {
        return [];
      }
      const seen = new Set<string>();
      const followedFeed: Post[] = [];
      for (const post of [...followedVideos, ...items]) {
        const key = String(post.externalId || post.id);
        if (!key || seen.has(key)) continue;
        if (
          isCreatorSupported({
            creatorId: post.author.id,
            source: 'tiktok',
            username: post.author.username,
            displayName: post.author.displayName,
          })
        ) {
          seen.add(key);
          followedFeed.push(post);
        }
      }
      return followedFeed;
    }
    return items;
  }, [items, followedVideos, supportedCreators, bottomTab, profileTab, topTab, likedIds, savedIds]);

  // Preload next page near end in For You swipe view (Following shows strictly followed creators)
  useEffect(() => {
    if (
      bottomTab === 'home' &&
      topTab === 'foryou' &&
      !searchOpen &&
      hasMore &&
      !loadingMoreRef.current &&
      displayedItems.length > 0 &&
      activeIndex >= displayedItems.length - 5
    ) {
      void loadVideos(pageRef.current + 1, true);
    }
  }, [activeIndex, displayedItems.length, bottomTab, topTab, searchOpen, hasMore, loadVideos]);

  // Infinite scroll sentinel for Explore grid view
  useEffect(() => {
    if (searchOpen || topTab !== 'explore' || bottomTab !== 'home' || !hasMore || loadingMore || loading) return;
    const el = gridSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingMoreRef.current) {
          void loadVideos(pageRef.current + 1, true);
        }
      },
      { rootMargin: '2000px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [searchOpen, topTab, bottomTab, hasMore, loadingMore, loading, items.length, loadVideos]);

  const currentVideo = displayedItems[activeIndex] || displayedItems[0] || null;
  const nextVideo = displayedItems[activeIndex + 1] || null;

  useEffect(() => {
    setFrameReady(false);
    const v = videoRef.current;
    if (!v || !currentVideo) return;
    v.currentTime = 0;
    setPaused(false);
    const playPromise = v.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        v.muted = true;
        setMuted(true);
        void v.play().catch(() => {});
      });
    }
  }, [currentVideo?.id]);

  useEffect(() => {
    if (!nextVideo) return;
    if (nextVideo.thumbnailUrl && typeof Image !== 'undefined') {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = nextVideo.thumbnailUrl;
    }
    if (nextVideo.mediaUrl) {
      warmVideoStreamFast(unwrapDirectMediaUrl(nextVideo.mediaUrl) || nextVideo.mediaUrl);
    }
  }, [nextVideo?.id, nextVideo?.mediaUrl, nextVideo?.thumbnailUrl]);

  const goNext = useCallback(() => {
    if (displayedItems.length === 0) return;
    setActiveIndex((i) => {
      const next = Math.min(displayedItems.length - 1, i + 1);
      if (next >= displayedItems.length - 3 && hasMore && !loadingMoreRef.current) {
        void loadVideos(pageRef.current + 1, true);
      }
      return next;
    });
  }, [displayedItems.length, hasMore, loadVideos]);

  const goPrev = useCallback(() => {
    setActiveIndex((i) => Math.max(0, i - 1));
  }, []);

  useEffect(() => {
    if (topTab === 'explore' || searchOpen || bottomTab !== 'home') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [topTab, searchOpen, bottomTab, goNext, goPrev]);

  const reactToPost = (post: Post, reaction: ReactionType) => {
    setUserReactions((prev) => {
      const current = prev[post.id];
      const next = { ...prev };
      if (current === reaction) {
        delete next[post.id];
      } else {
        next[post.id] = reaction;
      }
      return next;
    });
    setReactionPickerId(null);
    onReact?.(post.id, reaction);
  };

  const toggleSave = (post: Post) => {
    const nextSaved = !savedIds[post.id];
    setSavedIds((prev) => ({ ...prev, [post.id]: nextSaved }));
    onToggleSave?.(post.id);
    setToast(nextSaved ? 'Saved to Vault' : 'Removed from Vault');
    window.setTimeout(() => setToast(''), 1800);
  };

  const handleShare = async (post: Post) => {
    if (onSharePost) {
      await onSharePost(post.id);
      setToast('Shared to MOTHERLAND');
      window.setTimeout(() => setToast(''), 1800);
    }
    const url = post.originalUrl || window.location.href;
    if (navigator.share) {
      await navigator.share({ title: post.content || 'TikTok Video', url }).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(url).catch(() => {});
      setToast('Link copied');
      window.setTimeout(() => setToast(''), 1800);
    }
  };

  const handleVideoSurfaceClick = () => {
    if (!currentVideo) return;
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      setUserReactions((prev) => ({ ...prev, [currentVideo.id]: 'love' }));
      onReact?.(currentVideo.id, 'love');
      setBurstHeartKey((k) => k + 1);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {});
      setPaused(false);
    } else {
      v.pause();
      setPaused(true);
    }
  };

  const runSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q) {
      setSearchResults([]);
      setSearchCreators([]);
      return;
    }
    setSearching(true);
    void loadVideos(1, false, q);
  };

  return (
    <div
      data-testid="tiktok-app-view"
      className="relative w-full h-[100dvh] z-30 bg-[#000000] text-white flex flex-col select-none overflow-hidden"
    >
      {/* Lightweight Metadata-Only Next Video Warmup */}
      {bottomTab === 'home' && topTab !== 'explore' && !searchOpen && nextVideo?.mediaUrl && (
        <video src={nextVideo.mediaUrl} preload="metadata" muted playsInline className="hidden" />
      )}

      {/* Top TikTok Header Bar */}
      <div className="relative z-30 flex items-center justify-between px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 bg-gradient-to-b from-black/85 via-black/45 to-transparent">
        <PlatformQuickSwitcher
          activePlatform="tiktok"
          onSelectPlatform={onSelectPlatform}
          onBackToSuperApp={onBackToSuperApp}
          dark
        />

        {/* Center Tabs: Explore | Following | For You */}
        <div className="flex items-center gap-3 sm:gap-5 text-sm font-bold">
          {(
            [
              { id: 'explore', label: 'Explore' },
              { id: 'following', label: 'Following' },
              { id: 'foryou', label: 'For You' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setBottomTab('home');
                setSearchOpen(false);
                setTopTab(t.id);
              }}
              className={`relative py-1.5 transition-colors cursor-pointer ${
                topTab === t.id && bottomTab === 'home'
                  ? 'text-white'
                  : 'text-white/60 hover:text-white/90'
              }`}
            >
              <span>{t.label}</span>
              {topTab === t.id && bottomTab === 'home' && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-6 h-[2.5px] rounded-full bg-white" />
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
          aria-label="Search TikTok"
        >
          {searchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
        </button>
      </div>

      {/* Main TikTok Viewport */}
      <div className="flex-1 relative overflow-hidden">
        {bottomTab === 'friends' ? (
          <div className="h-full overflow-y-auto px-3 pb-24 pt-2 max-w-4xl mx-auto space-y-4">
            {friends.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-sm font-extrabold">Your Friends</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {friends.map((fr) => (
                    <div
                      key={fr.id}
                      className="p-3 rounded-2xl ml-glass-icon-dark flex items-center justify-between gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCreator({
                            id: fr.id,
                            name: fr.displayName,
                            username: fr.username,
                            avatar: fr.avatar,
                            source: 'motherland',
                          })
                        }
                        className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                      >
                        <SafeAvatarImg src={fr.avatar} name={fr.displayName} className="w-11 h-11 rounded-full" />
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{fr.displayName}</p>
                          <p className="text-xs text-white/60 truncate">@{fr.username}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenMessages?.()}
                        className="h-9 px-3 rounded-xl bg-[#FE2C55] text-xs font-bold cursor-pointer"
                      >
                        Message
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h2 className="text-sm font-extrabold">TikTok Creators</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {creatorsList.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-2xl ml-glass-icon-dark flex items-center justify-between gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreator({
                          id: c.id,
                          name: c.displayName,
                          username: c.username,
                          avatar: c.avatar,
                          source: 'tiktok',
                        })
                      }
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <SafeAvatarImg src={c.avatar} name={c.displayName} className="w-11 h-11 rounded-full" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{c.displayName}</p>
                        <p className="text-xs text-white/60 truncate">@{c.username || 'creator'}</p>
                      </div>
                    </button>
                    <SupportButton
                      creatorId={c.id}
                      source="tiktok"
                      displayName={c.displayName}
                      username={c.username}
                      avatar={c.avatar}
                      size="xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : bottomTab === 'inbox' ? (
          <div className="h-full overflow-y-auto px-4 pb-24 pt-3 max-w-2xl mx-auto space-y-4">
            <div className="p-4 rounded-2xl ml-glass-icon-dark flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold">Direct Messages</h2>
                <p className="text-xs text-white/60 mt-0.5">Chat with creators and friends</p>
              </div>
              <button
                type="button"
                onClick={() => (currentUser ? onOpenMessages?.() : onOpenAuth())}
                className="h-10 px-4 rounded-xl bg-[#FE2C55] text-xs font-bold cursor-pointer"
              >
                Open Chat
              </button>
            </div>
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white/60">Recent Activity</h3>
              {creatorsList.slice(0, 8).map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl ml-glass-icon-dark flex items-center justify-between gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCreator({
                        id: c.id,
                        name: c.displayName,
                        username: c.username,
                        avatar: c.avatar,
                        source: 'tiktok',
                      })
                    }
                    className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                  >
                    <SafeAvatarImg src={c.avatar} name={c.displayName} className="w-10 h-10 rounded-full" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{c.displayName}</p>
                      <p className="text-[11px] text-white/60">Posted a new video</p>
                    </div>
                  </button>
                  <SupportButton
                    creatorId={c.id}
                    source="tiktok"
                    displayName={c.displayName}
                    username={c.username}
                    avatar={c.avatar}
                    size="xs"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : searchOpen || topTab === 'explore' || bottomTab === 'profile' ? (
          <div className="h-full overflow-y-auto touch-pan-y px-3 pb-24 pt-2 max-w-5xl mx-auto">
            {searchOpen && (
              <form onSubmit={runSearch} className="mb-3 flex gap-2">
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search TikTok creators, trends & sounds..."
                  className="flex-1 h-11 px-4 rounded-xl bg-white/10 border border-white/15 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-[#FE2C55]"
                />
                <button
                  type="submit"
                  className="h-11 px-4 rounded-xl bg-[#FE2C55] hover:bg-[#e11d48] text-xs font-bold cursor-pointer"
                >
                  Search
                </button>
              </form>
            )}

            {bottomTab === 'profile' && (
              <div className="mb-4 space-y-3">
                <div className="p-4 rounded-2xl ml-glass-icon-dark flex items-center gap-3">
                  <SafeAvatarImg
                    src={currentUser?.avatar}
                    name={currentUser?.displayName || 'TikTok Viewer'}
                    className="w-14 h-14 rounded-full"
                    fallbackBg="bg-[#FE2C55] text-white"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-base truncate">
                      {currentUser?.displayName || 'Guest Creator'}
                    </p>
                    <p className="text-xs text-white/60">
                      @{currentUser?.username || 'tiktok_viewer'} · {Object.values(savedIds).filter(Boolean).length} Saved · {Object.values(likedIds).filter(Boolean).length} Liked
                    </p>
                  </div>
                  {!currentUser && (
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="h-10 px-4 rounded-xl bg-[#FE2C55] text-xs font-bold cursor-pointer"
                    >
                      Sign In
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 border-b border-white/15">
                  <button
                    type="button"
                    onClick={() => setProfileTab('saved')}
                    className={`min-h-[44px] text-xs font-bold border-b-2 cursor-pointer ${
                      profileTab === 'saved' ? 'border-white text-white' : 'border-transparent text-white/55'
                    }`}
                  >
                    Favorites ({Object.values(savedIds).filter(Boolean).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfileTab('liked')}
                    className={`min-h-[44px] text-xs font-bold border-b-2 cursor-pointer ${
                      profileTab === 'liked' ? 'border-white text-white' : 'border-transparent text-white/55'
                    }`}
                  >
                    Liked ({Object.values(likedIds).filter(Boolean).length})
                  </button>
                </div>
              </div>
            )}

            {searching ? (
              <div className="py-16 flex justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#FE2C55]" />
              </div>
            ) : (
              <div className="space-y-4">
                {searchOpen && searchText.trim() && matchingSearchCreators.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-white/70">
                      Accounts
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {matchingSearchCreators.map((c) => (
                        <div
                          key={c.id}
                          className="p-2.5 rounded-2xl ml-glass-icon-dark flex items-center justify-between gap-2.5"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCreator({
                                id: c.id,
                                name: c.displayName,
                                username: c.username,
                                avatar: c.avatar,
                                source: 'tiktok',
                              })
                            }
                            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                          >
                            <SafeAvatarImg src={c.avatar} name={c.displayName} className="w-11 h-11 rounded-full" />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-white truncate">{c.displayName}</p>
                              <p className="text-xs text-white/60 truncate">@{c.username}</p>
                            </div>
                          </button>
                          <SupportButton
                            creatorId={c.id}
                            source="tiktok"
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

                {searchOpen && searchText.trim() && searchResults.length === 0 && matchingSearchCreators.length === 0 ? (
                  <div className="py-12 text-center space-y-2 text-white/70">
                    <p className="text-sm font-bold">No matching TikTok videos or accounts</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {(searchOpen && searchText.trim() ? searchResults : displayedItems).map((post, idx) => (
                      <button
                        key={post.id}
                        type="button"
                        onClick={() => {
                          if (searchOpen && searchResults.length > 0) {
                            setItems((prev) => [
                              ...searchResults,
                              ...prev.filter((x) => !searchResults.some((s) => s.id === x.id)),
                            ]);
                            setActiveIndex(idx);
                          } else {
                            const targetIdx = displayedItems.findIndex((x) => x.id === post.id);
                            setActiveIndex(targetIdx >= 0 ? targetIdx : 0);
                          }
                          setSearchOpen(false);
                          setTopTab('foryou');
                          setBottomTab('home');
                        }}
                        className="relative aspect-[9/16] rounded-2xl ml-floating-tile overflow-hidden bg-zinc-900 text-left group cursor-pointer"
                      >
                        <SafeThumbImg
                          src={post.thumbnailUrl}
                          alt={post.content}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          fallbackLabel={post.author?.displayName || 'TikTok'}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                        <div className="absolute bottom-2 left-2 right-2">
                          <p className="text-[11px] font-semibold line-clamp-2 leading-snug text-white">
                            <TranslatableText text={post.content || post.author?.displayName || ''} showToggle={false} />
                          </p>
                          <div className="flex items-center justify-between text-[10px] text-white/75 mt-1 tabular-nums">
                            <span className="truncate">@{post.author?.username || post.author?.displayName}</span>
                            <span>🔥 {formatCompactCount(post.stats?.likes)}</span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {!searchOpen && topTab === 'explore' && bottomTab === 'home' && (
              <div ref={gridSentinelRef} className="h-6" aria-hidden="true" />
            )}
          </div>
        ) : loading && !currentVideo && topTab !== 'following' ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-white/70">
            <Loader2 className="w-8 h-8 animate-spin text-[#FE2C55]" />
            <span className="text-xs font-medium">Loading TikTok For You...</span>
          </div>
        ) : currentVideo ? (
          <div
            className="h-full w-full flex items-center justify-center relative"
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
                  onBackToSuperApp();
                  return;
                }
              }
              if (startY === null) return;
              const endY = e.changedTouches[0]?.clientY ?? startY;
              const delta = startY - endY;
              if (delta > 55) goNext();
              else if (delta < -55) goPrev();
            }}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > 48) {
                if (e.deltaY > 0) goNext();
                else goPrev();
              }
            }}
          >
            {/* 9:16 Edge-to-Edge Video Stage (docks cleanly at top 38dvh when comments open) */}
            <div
              className={
                isCommentsOpen
                  ? 'fixed top-0 inset-x-0 z-[57] h-[38dvh] w-full max-w-lg sm:max-w-2xl mx-auto bg-black overflow-hidden cursor-pointer'
                  : 'relative w-full max-w-[460px] h-full mx-auto bg-black overflow-hidden cursor-pointer'
              }
              onClick={handleVideoSurfaceClick}
            >
              {currentVideo.mediaUrl ? (
                <>
                  {currentVideo.thumbnailUrl && (
                    <SafeThumbImg
                      src={currentVideo.thumbnailUrl}
                      alt={currentVideo.content}
                      className={`absolute inset-0 z-[2] w-full h-full object-cover pointer-events-none transition-opacity duration-200 ${
                        frameReady ? 'opacity-0' : 'opacity-100'
                      }`}
                    />
                  )}
                  <video
                    ref={videoRef}
                    key={currentVideo.id}
                    src={unwrapDirectMediaUrl(currentVideo.mediaUrl) || currentVideo.mediaUrl}
                    poster={currentVideo.thumbnailUrl}
                    playsInline
                    loop
                    preload="auto"
                    muted={muted}
                    onLoadedData={() => setFrameReady(true)}
                    onWaiting={(e) => {
                      yieldPrewarmForActivePlayback(2500);
                      handleVideoStallOrWait(e.currentTarget, {
                        isExpectedPlaying: () => !pausedRef.current,
                      });
                    }}
                    onStalled={(e) => {
                      yieldPrewarmForActivePlayback(2500);
                      handleVideoStallOrWait(e.currentTarget, {
                        isExpectedPlaying: () => !pausedRef.current,
                      });
                    }}
                    onPlaying={(e) => {
                      clearVideoStallRecovery(e.currentTarget);
                      setFrameReady(true);
                    }}
                    onPause={(e) => {
                      if (isVideoRecoveringStall(e.currentTarget)) return;
                      clearVideoStallRecovery(e.currentTarget);
                      if (!pausedRef.current && !e.currentTarget.ended) {
                        handleVideoStallOrWait(e.currentTarget, {
                          isExpectedPlaying: () => !pausedRef.current,
                        });
                      }
                    }}
                    onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                    onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
                    onCanPlay={(e) => {
                      const v = e.currentTarget;
                      if (!pausedRef.current && v.paused) {
                        v.play().catch((err) => {
                          if (err?.name === 'NotAllowedError') {
                            v.muted = true;
                            setMuted(true);
                            v.play().catch(() => {});
                          }
                        });
                      }
                    }}
                    className="w-full h-full object-cover"
                  />
                </>
              ) : (
                <SafeThumbImg
                  src={currentVideo.thumbnailUrl}
                  alt={currentVideo.content}
                  className="w-full h-full object-cover"
                />
              )}

              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

              {paused && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-16 h-16 rounded-full ml-glass-icon-dark flex items-center justify-center">
                    <Play className="w-8 h-8 text-white fill-white ml-1" />
                  </div>
                </div>
              )}

              {burstHeartKey > 0 && (
                <div
                  key={burstHeartKey}
                  className="pointer-events-none absolute inset-0 flex items-center justify-center animate-ping"
                >
                  <FireLikeIcon size={76} active />
                </div>
              )}

              {!isCommentsOpen && (
              <div
                className="absolute left-3.5 right-20 bottom-3.5 z-20 space-y-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() =>
                    onOpenCreator({
                      id: currentVideo.author.id,
                      name: currentVideo.author.displayName,
                      username: currentVideo.author.username,
                      avatar: currentVideo.author.avatar,
                      source: 'tiktok',
                    })
                  }
                  className="text-sm font-extrabold text-white hover:underline cursor-pointer"
                >
                  @{currentVideo.author.username || currentVideo.author.displayName}
                </button>
                <p className="text-[13px] text-white/95 line-clamp-3 leading-snug">
                  <TranslatableText text={currentVideo.content || ''} showToggle={false} />
                </p>
                <div className="flex items-center gap-1.5 text-xs text-white/85 pt-0.5">
                  <Music2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    Original sound — {currentVideo.author.displayName}
                  </span>
                </div>
              </div>
              )}

              {!isCommentsOpen && (
              <div
                className="absolute right-2.5 bottom-3.5 z-20 flex flex-col items-center gap-3.5"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="relative pb-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCreator({
                        id: currentVideo.author.id,
                        name: currentVideo.author.displayName,
                        username: currentVideo.author.username,
                        avatar: currentVideo.author.avatar,
                        source: 'tiktok',
                      })
                    }
                    className="w-12 h-12 rounded-full border-2 border-white overflow-hidden block cursor-pointer"
                  >
                    <SafeAvatarImg
                      src={currentVideo.author.avatar}
                      name={currentVideo.author.displayName}
                      className="w-full h-full"
                    />
                  </button>
                  <div className="absolute -bottom-1 left-1/2 -translate-x-1/2">
                    <SupportButton
                      creatorId={currentVideo.author.id}
                      source="tiktok"
                      displayName={currentVideo.author.displayName}
                      username={currentVideo.author.username}
                      avatar={currentVideo.author.avatar}
                      size="xs"
                      variant="overlay"
                    />
                  </div>
                </div>

                {/* MOTHERLAND Fire Reaction */}
                <div className="relative flex flex-col items-center">
                  {reactionPickerId === currentVideo.id && (
                    <div className="absolute right-14 top-1/2 -translate-y-1/2 z-30 flex items-center gap-1 p-1.5 rounded-2xl ml-glass-elevated bg-zinc-950/90 shadow-2xl">
                      {FIRE_REACTIONS.map((rx) => (
                        <button
                          key={rx.type}
                          type="button"
                          onClick={() => reactToPost(currentVideo, rx.type)}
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
                    onClick={() => reactToPost(currentVideo, userReactions[currentVideo.id] || 'like')}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setReactionPickerId((cur) => (cur === currentVideo.id ? null : currentVideo.id));
                    }}
                    className="flex flex-col items-center gap-0.5 min-w-[44px] justify-center cursor-pointer"
                  >
                    <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                      {(() => {
                        const rx = FIRE_REACTIONS.find((r) => r.type === userReactions[currentVideo.id]);
                        return rx ? (
                          <img
                            src={rx.assetUrl}
                            alt={rx.label}
                            className="w-7 h-7 object-contain drop-shadow-[0_0_8px_rgba(255,140,0,0.85)]"
                          />
                        ) : (
                          <FireLikeIcon size={25} active={false} />
                        );
                      })()}
                    </span>
                    <span className="text-[11px] font-bold tabular-nums drop-shadow">
                      {formatCompactCount((currentVideo.stats?.likes || 0) + (likedIds[currentVideo.id] ? 1 : 0))}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReactionPickerId((cur) => (cur === currentVideo.id ? null : currentVideo.id))}
                    className="mt-0.5 text-[10px] text-orange-300 font-bold leading-none px-2 py-1 rounded-lg ml-glass-icon-dark cursor-pointer"
                    aria-label="Choose fire reaction"
                  >
                    +🔥
                  </button>
                </div>

                {/* MOTHERLAND Talk Comment */}
                <button
                  type="button"
                  onClick={() =>
                    onOpenComments({
                      postId: currentVideo.id,
                      source: 'tiktok',
                      externalUrl: currentVideo.originalUrl || currentVideo.mediaUrl,
                      originalUrl: currentVideo.originalUrl,
                      title: currentVideo.content?.slice(0, 45),
                      creatorId: currentVideo.author.id,
                      creatorName: currentVideo.author.displayName,
                      creatorUsername: currentVideo.author.username,
                      creatorAvatar: currentVideo.author.avatar,
                      hasLiveTopStage: true,
                    })
                  }
                  className="flex flex-col items-center gap-0.5 min-w-[44px] justify-center cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                    <TalkIcon size={24} />
                  </span>
                  <span className="text-[11px] font-bold tabular-nums drop-shadow">
                    {formatCompactCount(currentVideo.stats?.comments)}
                  </span>
                </button>

                {/* MOTHERLAND Vault Save */}
                <button
                  type="button"
                  onClick={() => toggleSave(currentVideo)}
                  className="flex flex-col items-center gap-0.5 min-w-[44px] justify-center cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                    <VaultIcon size={23} active={Boolean(savedIds[currentVideo.id])} />
                  </span>
                  <span className="text-[11px] font-bold drop-shadow">
                    {savedIds[currentVideo.id] ? 'Saved' : 'Save'}
                  </span>
                </button>

                {/* MOTHERLAND Boost Share */}
                <button
                  type="button"
                  onClick={() => void handleShare(currentVideo)}
                  className="flex flex-col items-center gap-0.5 min-w-[44px] justify-center cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                    <BoostIcon size={24} />
                  </span>
                  <span className="text-[11px] font-bold tabular-nums drop-shadow">
                    {formatCompactCount(currentVideo.stats?.shares)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                  aria-label={muted ? 'Unmute video' : 'Mute video'}
                >
                  {muted ? (
                    <VolumeX className="w-4 h-4 text-white" />
                  ) : (
                    <Disc3 className="w-5 h-5 text-white animate-spin" />
                  )}
                </button>
              </div>
              )}
            </div>
          </div>
        ) : topTab === 'following' && bottomTab === 'home' ? (
          <div className="h-full overflow-y-auto px-4 pb-24 pt-6 max-w-xl mx-auto flex flex-col items-center justify-center text-center">
            {loadingFollowing ? (
              <div className="flex flex-col items-center gap-3 text-white/75">
                <Loader2 className="w-8 h-8 animate-spin text-[#FE2C55]" />
                <span className="text-xs font-medium">Loading Following feed...</span>
              </div>
            ) : supportedCreators.length === 0 ? (
              <div className="w-full space-y-5">
                <div className="space-y-2">
                  <div className="mx-auto w-14 h-14 rounded-2xl ml-glass-icon-dark flex items-center justify-center">
                    <Users className="w-7 h-7 text-[#FE2C55]" />
                  </div>
                  <h2 className="text-base font-extrabold text-white">No Following Creators Yet</h2>
                  <p className="text-xs text-white/65 max-w-sm mx-auto leading-relaxed">
                    Tap Follow on creators you support in For You or pick below to see their TikTok videos here.
                  </p>
                </div>

                {creatorsList.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                    {creatorsList.slice(0, 6).map((c) => (
                      <div
                        key={c.id}
                        className="p-2.5 rounded-2xl ml-glass-icon-dark flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenCreator({
                              id: c.id,
                              name: c.displayName,
                              username: c.username,
                              avatar: c.avatar,
                              source: 'tiktok',
                            })
                          }
                          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                        >
                          <SafeAvatarImg src={c.avatar} name={c.displayName} className="w-10 h-10 rounded-full" />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{c.displayName}</p>
                            <p className="text-[11px] text-white/60 truncate">@{c.username || 'creator'}</p>
                          </div>
                        </button>
                        <SupportButton
                          creatorId={c.id}
                          source="tiktok"
                          displayName={c.displayName}
                          username={c.username}
                          avatar={c.avatar}
                          size="xs"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setTopTab('foryou');
                    setBottomTab('home');
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#FE2C55] hover:bg-[#e11d48] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Browse For You
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <Users className="w-9 h-9 text-[#FE2C55] mx-auto" />
                <p className="text-sm font-bold text-white">No new videos from creators you follow yet</p>
                <p className="text-xs text-white/60">
                  Following {supportedCreators.length} creator{supportedCreators.length === 1 ? '' : 's'}. Check For You for more clips.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      fetchedFollowedKeysRef.current.clear();
                      setSupportedCreators(getSupportedCreatorsList('tiktok'));
                    }}
                    className="px-4 py-2 rounded-xl ml-glass-icon-dark text-white text-xs font-bold cursor-pointer"
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopTab('foryou')}
                    className="px-4 py-2 rounded-xl bg-[#FE2C55] text-white text-xs font-bold cursor-pointer"
                  >
                    Go to For You
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-white/70">
            <Volume2 className="w-8 h-8 text-[#FE2C55]" />
            <p className="text-sm font-semibold">No TikTok clips available yet</p>
            <button
              type="button"
              onClick={() => void loadVideos(1, false)}
              className="px-4 py-2 rounded-xl bg-[#FE2C55] text-white text-xs font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {toast && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-zinc-900/95 border border-white/20 text-xs font-semibold text-white shadow-xl">
            {toast}
          </div>
        )}
      </div>

      {/* Authentic TikTok Bottom Navigation */}
      <nav
        aria-label="TikTok Bottom Navigation"
        className="relative z-30 bg-[#05070D]/90 border-t border-amber-400/20 px-2 pt-1 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
      >
        <div className="max-w-lg mx-auto grid grid-cols-5 items-center">
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setTopTab('foryou');
              setBottomTab('home');
            }}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'home' ? 'text-white' : 'text-white/55'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'home' ? 'ml-glass-icon-dark' : ''}`}>
              <Home className="w-4 h-4" />
            </span>
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setBottomTab('friends');
            }}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'friends' ? 'text-white' : 'text-white/55'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'friends' ? 'ml-glass-icon-dark' : ''}`}>
              <Users className="w-4 h-4" />
            </span>
            <span>Friends</span>
          </button>
          <button
            type="button"
            onClick={() => (currentUser ? onOpenCreate('short') : onOpenAuth())}
            className="min-h-[46px] flex items-center justify-center cursor-pointer"
            aria-label="Create TikTok Video"
          >
            <span className="relative w-11 h-7 rounded-lg bg-white text-black border border-amber-300/70 flex items-center justify-center shadow-[_-3px_0_0_#25F4EE,_3px_0_0_#FE2C55]">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setBottomTab('inbox');
            }}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'inbox' ? 'text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'inbox' ? 'ml-glass-icon-dark' : ''}`}>
              <MessageSquare className="w-4 h-4" />
            </span>
            <span>Inbox</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setBottomTab('profile');
            }}
            className={`min-h-[46px] flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer ${
              bottomTab === 'profile' ? 'text-white' : 'text-white/55'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${bottomTab === 'profile' ? 'ml-glass-icon-dark' : ''}`}>
              <User className="w-4 h-4" />
            </span>
            <span>Profile</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
