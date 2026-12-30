import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  Youtube,
  Shield,
  Loader2,
  X,
  RefreshCw,
  ArrowLeft,
  Heart,
  ThumbsDown,
  MessageCircle,
  Share2,
  Bookmark,
  MoreHorizontal,
  Radio,
  Upload,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Bell,
  ExternalLink,
  Copy,
  Compass,
  History,
  MoreVertical,
  Download,
  CheckCircle2,
  Music2,
  Camera,
  Globe,
  Tv,
  BookOpen,
  Flame,
} from 'lucide-react';
import {
  saveVideoOffline,
  removeOfflineVideo,
  useOfflineVaultState,
  useOfflineConnectivity,
  useOfflineMediaSrc,
  normalizeMediaKey,
  SERVER_AWAKE_EVENT,
} from '../services/offlineVideoEngine';
import { VideoVoiceLanguageMenuItem } from './video/VideoVoiceMenuSection';

const OfflineMediaImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}> = ({ src, alt, className, loading = 'lazy' }) => {
  const resolved = useOfflineMediaSrc(src, false);
  if (!resolved) return null;
  return <img src={resolved} alt={alt} referrerPolicy="no-referrer" className={className} loading={loading} decoding="async" />;
};
import { api } from '../api';
import { warmVideoStreamFast, yieldPrewarmForActivePlayback } from '../utils/instantVideoPreloader';
import type { PlatformSource, ShortVideo, LongVideo, Post, UserProfile } from '../types';
import { useBackHandler } from '../hooks/useBackNavigation';
import {
  FireLikeIcon,
  FireDislikeIcon,
  TalkIcon,
  VaultIcon,
  BoostIcon,
  FIRE_ACTION_BOX_CLASS,
  FIRE_ACTION_BOX_ACTIVE_CLASS,
} from './fire/MotherlandIcons';
import {
  filterUnsuppressed,
  getRecentlyShownIds,
  getSectionExcludeIdsSet,
  isIdInExclusionSet,
  isLongDurationSeconds,
  parseMediaDurationSeconds,
  recordShownFeedIds,
  rotateSessionSeed,
  WATCH_SUPPRESSED_EVENT,
} from '../services/watchSuppression';
import { recordFeedSignal } from '../services/feedIntelligence';
import { prefetchCommentsForMedia } from '../services/comments/commentCacheEngine';
import { subscribeUserCountryChange } from '../services/countryCatalog';
import type { CreatorProfileTarget } from './CreatorProfileModal';
import {
  CollapsibleDescription,
  TranslatableText,
} from './common/ExpandableTranslatableText';
import { buildMotherlandVideoShareUrl, warmVideoThumbnail } from '../utils/videoShareLinks';
import {
  BROKEN_VIDEO_DETECTED_EVENT,
  BrokenVideoDetail,
  filterPlayableVideos,
  matchesBrokenVideoDetail,
} from '../services/brokenVideoGuard';
import { interleaveStrictFivePlatforms } from '../services/platformOrder';
import { SupportButton } from './common/SupportButton';

interface VideoSectionProps {
  currentUser: UserProfile | null;
  isVisible: boolean;
  initialShorts: ShortVideo[];
  initialLongVideos: LongVideo[];
  youtubeConnected: boolean;
  watchingVideo: LongVideo | null;
  isWatchMinimized: boolean;
  onWatchVideo: (video: LongVideo) => void;
  onMinimizeWatch: () => void;
  onStageAnchorChange: (el: HTMLDivElement | null) => void;
  onUpNextChange?: (video: LongVideo | null) => void;
  onOpenComments: (info: {
    postId?: string;
    youtubeVideoId?: string;
    title?: string;
    source?: PlatformSource;
    externalUrl?: string;
    creatorId?: string;
    creatorName?: string;
    creatorUsername?: string;
    creatorAvatar?: string;
    hasLiveTopStage?: boolean;
  }) => void;
  onOpenPlatformHub: () => void;
  onOpenShortsPlayer: (shortsList: ShortVideo[], startIndex: number) => void;
  onOpenUploadVideo: () => void;
  onOpenWatchHistory?: () => void;
  onOpenCreator?: (target: CreatorProfileTarget) => void;
  onSupportChanged?: () => void;
  refreshSignal?: number;
}

function socialPostToLongVideo(p: Post): LongVideo | null {
  if (!p.mediaUrl) return null;
  const durSec = parseMediaDurationSeconds(p.videoDuration, 0);
  if (durSec <= 120) return null;
  return {
    id: p.id,
    source: p.source,
    videoUrl: p.mediaUrl || '',
    thumbnailUrl: p.thumbnailUrl || '',
    title: p.content || `${p.author?.displayName || p.source} Video`,
    description: p.content || '',
    duration: p.videoDuration || `${Math.floor(durSec / 60)}:${String(durSec % 60).padStart(2, '0')}`,
    channel: {
      id: p.author?.id || `${p.source}_creator`,
      title: p.author?.displayName || p.source,
      avatar: p.author?.avatar || '',
      isVerified: p.author?.isVerified,
    },
    stats: {
      views: p.stats?.views || 0,
      likes: p.stats?.likes || 0,
      comments: p.stats?.comments || 0,
    },
    publishedAt: p.createdAt || new Date().toISOString(),
    tags: p.hashtags || [],
  };
}

function filterStrictLongVideos(list: LongVideo[]): LongVideo[] {
  const crossExclude = getSectionExcludeIdsSet('video', false);
  return filterPlayableVideos(filterUnsuppressed(list)).filter(
    (v) =>
      isLongDurationSeconds(v.duration, v.isLive) &&
      !isIdInExclusionSet(crossExclude, v.id, v.youtubeId)
  );
}

function interleaveAllPlatformVideos(
  ytItems: LongVideo[],
  socialPosts: Post[],
  extraVideos: LongVideo[] = []
): LongVideo[] {
  const recentSet = new Set(getRecentlyShownIds('video'));
  const crossExclude = getSectionExcludeIdsSet('video', false);
  const socialVideos = (socialPosts || [])
    .filter((p) => p.mediaType === 'video' && Boolean(p.mediaUrl))
    .map(socialPostToLongVideo)
    .filter((v): v is LongVideo => Boolean(v && !isIdInExclusionSet(crossExclude, v.id, v.youtubeId)));

  const safeExtra = filterStrictLongVideos(extraVideos);
  const safeYt = filterStrictLongVideos(ytItems);
  const ytBucket: LongVideo[] = [...safeYt, ...safeExtra.filter((v) => v.source === 'youtube')];
  const bbBucket: LongVideo[] = [
    ...socialVideos.filter((v) => v.source === 'bilibili'),
    ...safeExtra.filter((v) => v.source === 'bilibili'),
  ];
  const tkBucket: LongVideo[] = [
    ...socialVideos.filter((v) => v.source === 'tiktok'),
    ...safeExtra.filter((v) => v.source === 'tiktok'),
  ];
  const igBucket: LongVideo[] = [
    ...socialVideos.filter((v) => v.source === 'instagram'),
    ...safeExtra.filter((v) => v.source === 'instagram'),
  ];
  const fbBucket: LongVideo[] = [
    ...socialVideos.filter((v) => v.source === 'facebook'),
    ...safeExtra.filter((v) => v.source === 'facebook'),
  ];
  const rawNative = safeExtra.filter((v) => v.source === 'motherland');
  const nativeBucket =
    recentSet.size > 0 && rawNative.length > 1
      ? [
          ...rawNative.filter((v) => !isIdInExclusionSet(recentSet, v.id, v.youtubeId)),
          ...rawNative.filter((v) => isIdInExclusionSet(recentSet, v.id, v.youtubeId)),
        ]
      : rawNative;

  // Strict sequence: YouTube -> Bilibili -> TikTok -> Instagram -> Facebook (+ intermittent MOTHERLAND)
  const result = interleaveStrictFivePlatforms<LongVideo>({
    youtube: ytBucket,
    bilibili: bbBucket,
    tiktok: tkBucket,
    instagram: igBucket,
    facebook: fbBucket,
    motherland: nativeBucket,
    getKey: (item) => item.youtubeId || item.id,
    motherlandInterval: 5,
  });
  return filterStrictLongVideos(result);
}

function filterSocialForCategory(posts: Post[], categoryId: string): Post[] {
  if (!categoryId || categoryId === 'all' || categoryId === 'trending') return posts;
  const kwMap: Record<string, string[]> = {
    bangla: ['bangla', 'bd', 'dhaka', 'sylhet', 'chattogram', 'natok', 'kolkata', 'bengali'],
    hindi: ['hindi', 'bollywood', 'india', 'mumbai', 'desi', 'gaan'],
    music: ['music', 'song', 'cover', 'concert', 'singer', 'beat', 'dj', 'audio', 'guitar'],
    comedy: ['comedy', 'funny', 'prank', 'meme', 'laugh', 'roast', 'joke', 'skit'],
    sports: ['cricket', 'football', 'sport', 'goal', 'match', 'gym', 'fitness', 'workout'],
    tech: ['tech', 'phone', 'ai', 'app', 'coding', 'review', 'unbox', 'camera', 'laptop'],
    science: ['science', 'space', 'nasa', 'physics', 'planet', 'experiment', 'ocean'],
    nature: ['nature', 'wildlife', 'mountain', 'ocean', 'forest', 'sky', 'sunset', 'rain'],
    food: ['food', 'recipe', 'cook', 'biryani', 'streetfood', 'kitchen', 'chai', 'eat'],
    travel: ['travel', 'vlog', 'tour', 'beach', 'cox', 'trip', 'explore', 'adventure'],
    gaming: ['game', 'gaming', 'pubg', 'freefire', 'valorant', 'esports', 'stream'],
    education: ['learn', 'study', 'tutorial', 'tips', 'english', 'history', 'guide'],
    entertainment: ['movie', 'drama', 'cinema', 'dance', 'show', 'celebrity', 'acting'],
    news: ['news', 'update', 'live', 'report', 'breaking', 'world'],
  };
  const kws = kwMap[categoryId] || [categoryId.toLowerCase()];
  const matched = posts.filter((p) => {
    const hay = `${p.content || ''} ${(p.hashtags || []).join(' ')} ${p.author?.displayName || ''}`.toLowerCase();
    return kws.some((k) => hay.includes(k));
  });
  return matched.length >= 3 ? matched : posts;
}

const CATEGORIES = [
  { id: 'all', label: 'All Mix' },
  { id: 'trending', label: 'Trending' },
  { id: 'bangla', label: 'Bangla / BD' },
  { id: 'hindi', label: 'Hindi / IN' },
  { id: 'music', label: 'Music' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'sports', label: 'Sports' },
  { id: 'tech', label: 'Tech' },
  { id: 'science', label: 'Science' },
  { id: 'nature', label: '4K Nature' },
  { id: 'food', label: 'Food' },
  { id: 'travel', label: 'Travel' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'education', label: 'Education' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'news', label: 'News' },
];

export const VideoSection: React.FC<VideoSectionProps> = ({
  currentUser,
  isVisible,
  initialShorts,
  initialLongVideos,
  youtubeConnected,
  watchingVideo,
  isWatchMinimized,
  onWatchVideo,
  onMinimizeWatch,
  onStageAnchorChange,
  onUpNextChange,
  onOpenComments,
  onOpenPlatformHub,
  onOpenShortsPlayer,
  onOpenUploadVideo,
  onOpenWatchHistory,
  onOpenCreator,
  onSupportChanged,
  refreshSignal = 0,
}) => {
  // Search & Category State
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchHistory, setSearchHistory] = useState<string[]>([
    'Bangladesh 4K',
    'Sajek Valley',
    'Web Engineering',
    'Music',
  ]);
  const [showHistory, setShowHistory] = useState(false);

  // Live Section & Dedicated YouTube Live Browsing State
  const [liveStreams, setLiveStreams] = useState<LongVideo[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveMessage, setLiveMessage] = useState('');
  const [liveNextPageToken, setLiveNextPageToken] = useState<string | null>(null);
  const [isLiveViewOpen, setIsLiveViewOpen] = useState(false);
  const [liveSearchQuery, setLiveSearchQuery] = useState('');
  const [isLoadingMoreLive, setIsLoadingMoreLive] = useState(false);

  // Feeds State (Strictly large >120s widescreen videos; zero overlapping Shorts shelf)
  void initialShorts;
  void onOpenShortsPlayer;
  const [longVideosList, setLongVideosList] = useState<LongVideo[]>(() =>
    filterStrictLongVideos(initialLongVideos)
  );
  const [longPage, setLongPage] = useState(1);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [hasMoreVideos, setHasMoreVideos] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [youtubeFeedNotice, setYoutubeFeedNotice] = useState('');

  // Watch Page Action States (scoped cleanly per video ID)
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [likeCountOverrideMap, setLikeCountOverrideMap] = useState<Record<string, number>>({});
  const [commentCountOverrideMap, setCommentCountOverrideMap] = useState<Record<string, number>>({});
  const [dislikedMap, setDislikedMap] = useState<Record<string, boolean>>({});
  const [savedMap, setSavedMap] = useState<Record<string, boolean>>({});
  const [subscribedMap, setSubscribedMap] = useState<Record<string, boolean>>({});
  const [watchActionNotice, setWatchActionNotice] = useState<{ text: string; url?: string } | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);
  const offlineVault = useOfflineVaultState();
  const { isOnline } = useOfflineConnectivity();
  const isSavedOffline = (v: LongVideo) =>
    offlineVault.downloadedIds.has(v.id) || (v.youtubeId ? offlineVault.downloadedIds.has(v.youtubeId) : false);
  const isPlayableOffline = (v: LongVideo) => {
    if (!v.videoUrl) return false;
    return offlineVault.playableBlobKeys.has(normalizeMediaKey(v.videoUrl));
  };

  const savedScrollYRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const queryAbortRef = useRef<AbortController | null>(null);

  const isWatchPageOpen = Boolean(watchingVideo && !isWatchMinimized);

  // Inform PersistentWatchPlayer of the upcoming video + warm top thumbnails for zero-delay transitions
  useEffect(() => {
    if (!watchingVideo) {
      onUpNextChange?.(null);
      return;
    }
    const nextCandidates = longVideosList.filter((v) => v.id !== watchingVideo.id);
    onUpNextChange?.(nextCandidates[0] || null);
    nextCandidates.slice(0, 4).forEach((v) => warmVideoThumbnail(v.thumbnailUrl));
  }, [watchingVideo?.id, longVideosList, onUpNextChange]);

  // Preserve & restore window scroll when switching between tabs or exiting Watch Page
  useEffect(() => {
    if (isVisible && !isWatchPageOpen && savedScrollYRef.current > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedScrollYRef.current, behavior: 'auto' });
      });
    }
  }, [isVisible, isWatchPageOpen]);

  useEffect(() => {
    if (!isVisible || isWatchPageOpen) return;
    const onScroll = () => {
      savedScrollYRef.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [isVisible, isWatchPageOpen]);

  const handleCloseLiveView = useCallback(() => {
    setIsLiveViewOpen(false);
    recordShownFeedIds('live', liveStreams.map((l) => l.youtubeId || l.id));
    rotateSessionSeed();
    void api
      .getYouTubeLive('', liveSearchQuery.trim())
      .then((res) => {
        if (Array.isArray(res.items) && res.items.length > 0) {
          setLiveStreams(filterPlayableVideos(res.items));
          setLiveNextPageToken(res.nextPageToken || null);
          setLiveMessage(res.message || '');
        }
      })
      .catch(() => {});
  }, [liveStreams, liveSearchQuery]);

  // Register edge-swipe back handler for Dedicated Live View
  useBackHandler(
    'video-live-browse',
    isVisible && isLiveViewOpen && !isWatchPageOpen,
    handleCloseLiveView,
    40
  );

  // Register edge-swipe back handler when Full Watch Page is active
  useBackHandler(
    'video-watch-page',
    isVisible && isWatchPageOpen,
    () => {
      onMinimizeWatch();
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedScrollYRef.current, behavior: 'auto' });
      });
    },
    45
  );

  // Sync newly uploaded MOTHERLAND long videos cleanly without disturbing 4-platform rotation
  useEffect(() => {
    const unsuppressed = filterStrictLongVideos(initialLongVideos);
    if (unsuppressed.length > 0) {
      setLongVideosList((prev) => {
        if (prev.length === 0) return unsuppressed;
        const existingIds = new Set(prev.map((v) => v.youtubeId || v.id));
        const newNative = unsuppressed.filter(
          (v) => v.source === 'motherland' && !existingIds.has(v.youtubeId || v.id)
        );
        return newNative.length > 0 ? [...newNative, ...prev] : prev;
      });
    }
  }, [initialLongVideos]);

  // Live prune suppressed or broken videos immediately
  useEffect(() => {
    const onSuppressed = () => {
      setLongVideosList((prev) =>
        filterUnsuppressed(prev).length === prev.length
          ? prev
          : prev.filter(
              (v) =>
                (watchingVideo && (v.id === watchingVideo.id || (v.youtubeId && v.youtubeId === watchingVideo.youtubeId))) ||
                filterUnsuppressed([v]).length > 0
            )
      );
    };
    const onBroken = (event: Event) => {
      const detail = (event as CustomEvent<BrokenVideoDetail>).detail;
      if (!detail) return;
      setLongVideosList((prev) => prev.filter((v) => !matchesBrokenVideoDetail(v, detail)));
      setLiveStreams((prev) => prev.filter((v) => !matchesBrokenVideoDetail(v, detail)));
    };
    window.addEventListener(WATCH_SUPPRESSED_EVENT, onSuppressed);
    window.addEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    return () => {
      window.removeEventListener(WATCH_SUPPRESSED_EVENT, onSuppressed);
      window.removeEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    };
  }, [watchingVideo]);

  // Reset & hydrate per-video persistent MOTHERLAND interactions + prefetch comments when switching watching video
  useEffect(() => {
    setMoreMenuOpen(false);
    setWatchActionNotice(null);
    if (!watchingVideo) return;
    let active = true;
    const canonicalId = watchingVideo.youtubeId ? `yt_${watchingVideo.youtubeId}` : watchingVideo.id;

    prefetchCommentsForMedia({
      postId: watchingVideo.youtubeId ? undefined : watchingVideo.id,
      youtubeVideoId: watchingVideo.youtubeId,
      source: watchingVideo.source,
      externalUrl: watchingVideo.videoUrl,
      originalUrl: watchingVideo.videoUrl,
      delayMs: 120,
    });

    api
      .getVideoInteractions([canonicalId, watchingVideo.id])
      .then((res) => {
        if (!active) return;
        const entry = res.interactions?.[canonicalId] || res.interactions?.[watchingVideo.id];
        if (!entry) return;
        setLikedMap((m) => ({ ...m, [watchingVideo.id]: Boolean(entry.liked) }));
        setSavedMap((m) => ({ ...m, [watchingVideo.id]: Boolean(entry.saved) }));
        if (typeof entry.likes === 'number') {
          setLikeCountOverrideMap((m) => ({ ...m, [watchingVideo.id]: entry.likes }));
        }
        if (typeof entry.comments === 'number') {
          setCommentCountOverrideMap((m) => ({ ...m, [watchingVideo.id]: entry.comments }));
        }
      })
      .catch(() => {});

    if (api.getToken()) {
      api
        .getFollowedCreators()
        .then((res) => {
          if (!active) return;
          const isFollowed = (res.creators || []).some(
            (c) =>
              (c.creatorId && watchingVideo.channel?.id && c.creatorId.toLowerCase() === watchingVideo.channel.id.toLowerCase()) ||
              (c.displayName && watchingVideo.channel?.title && c.displayName.toLowerCase() === watchingVideo.channel.title.toLowerCase())
          );
          if (isFollowed) {
            setSubscribedMap((m) => ({ ...m, [watchingVideo.channel.id]: true }));
          }
        })
        .catch(() => {});

      if (watchingVideo.source === 'youtube' && watchingVideo.channel?.id) {
        api
          .getYouTubeSubscriptionStatus(watchingVideo.channel.id)
          .then((res) => {
            if (!active) return;
            if (res.connected && res.hasScope && res.subscribed) {
              setSubscribedMap((m) => ({ ...m, [watchingVideo.channel.id]: true }));
            }
          })
          .catch(() => {});
      }
    }

    return () => {
      active = false;
    };
  }, [watchingVideo?.id]);

  const [isRefreshingFeed, setIsRefreshingFeed] = useState(false);

  const refreshRecommendationsOnly = useCallback(async () => {
    setIsRefreshingFeed(true);
    rotateSessionSeed();
    const excludeSet = getSectionExcludeIdsSet('video', true);
    try {
      const [localLong, ytLong, socialMix] = await Promise.all([
        api.getLongVideos(false).catch(() => ({ videos: initialLongVideos })),
        api
          .getYouTubeFeed({
            type: 'long',
            bucket: 'video',
            category: selectedCategory,
            page: 1,
            pageSize: 12,
            minDurationSec: 121,
          })
          .catch(() => ({ items: [] })),
        api
          .getSocialMixedFeed(1, 20, undefined, {
            bucket: 'video',
            minDurationSec: 121,
            excludeIds: excludeSet,
            strictExclude: true,
          })
          .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false })),
      ]);
      const catSocial = filterSocialForCategory(socialMix.posts || [], selectedCategory);
      const merged = interleaveAllPlatformVideos(
        ytLong.items || [],
        catSocial,
        selectedCategory === 'all' ? localLong.videos || [] : []
      );
      if (merged.length > 0) {
        const cleaned = filterStrictLongVideos(merged);
        if (watchingVideo && !cleaned.some((v) => v.id === watchingVideo.id || (watchingVideo.youtubeId && v.youtubeId === watchingVideo.youtubeId))) {
          cleaned.unshift(watchingVideo);
        }
        setLongVideosList(cleaned);
        setNextPageToken((ytLong as any).nextPageToken || null);
        setHasMoreVideos(Boolean((ytLong as any).nextPageToken) || (ytLong as any).hasMore !== false);
        recordShownFeedIds('video', cleaned.map((v) => v.youtubeId || v.id));
      }
    } finally {
      setIsRefreshingFeed(false);
    }
  }, [initialLongVideos, selectedCategory, watchingVideo]);

  const hasLoadedHomepageRef = useRef(false);
  const pendingBackgroundRefreshRef = useRef(false);

  // Smart Staleness Auto-Refresh: quietly updates unseen recommendations without disturbing active player or other tabs
  useEffect(() => {
    if (refreshSignal <= 0 || !isOnline) return;
    if (!isVisible) {
      pendingBackgroundRefreshRef.current = true;
      return;
    }
    pendingBackgroundRefreshRef.current = false;
    void refreshRecommendationsOnly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal, isOnline, isVisible]);

  // Instant Feed Country Switch Refresh: update Video Section when active (or mark pending while hidden)
  useEffect(() => {
    return subscribeUserCountryChange(() => {
      if (!isOnline) return;
      if (!isVisible) {
        pendingBackgroundRefreshRef.current = true;
        return;
      }
      pendingBackgroundRefreshRef.current = false;
      void refreshRecommendationsOnly();
    });
  }, [isOnline, isVisible, refreshRecommendationsOnly]);

  // Self-heal Video Section if initial load ran while server was waking up (only when visible)
  useEffect(() => {
    const onAwake = () => {
      if (!isOnline) return;
      const srcs = new Set(longVideosList.map((v) => v.source));
      if (!srcs.has('bilibili') || !srcs.has('instagram') || !srcs.has('facebook')) {
        if (!isVisible) {
          pendingBackgroundRefreshRef.current = true;
          return;
        }
        pendingBackgroundRefreshRef.current = false;
        void refreshRecommendationsOnly();
      }
    };
    window.addEventListener(SERVER_AWAKE_EVENT, onAwake);
    return () => window.removeEventListener(SERVER_AWAKE_EVENT, onAwake);
  }, [isOnline, isVisible, longVideosList, refreshRecommendationsOnly]);

  // Load initial Video Homepage data strictly when Video section is first visited (saves bandwidth on Home/Movies/Books)
  useEffect(() => {
    if (!isVisible) return;
    if (hasLoadedHomepageRef.current) {
      if (pendingBackgroundRefreshRef.current && isOnline) {
        pendingBackgroundRefreshRef.current = false;
        void refreshRecommendationsOnly();
      }
      return;
    }
    hasLoadedHomepageRef.current = true;
    let mounted = true;

    async function loadHomepage() {
      setLiveLoading(true);
      try {
        const liveRes = await api.getYouTubeLive();
        if (mounted) {
          setLiveStreams(filterPlayableVideos(liveRes.items || []));
          setLiveNextPageToken(liveRes.nextPageToken || null);
          setLiveMessage(liveRes.message || '');
        }
      } catch {
        if (mounted) setLiveStreams([]);
      } finally {
        if (mounted) setLiveLoading(false);
      }

      try {
        const excludeSet = getSectionExcludeIdsSet('video', true);
        const [longRes, socialRes] = await Promise.all([
          api
            .getYouTubeFeed({
              type: 'long',
              bucket: 'video',
              category: 'all',
              page: 1,
              pageSize: 12,
              minDurationSec: 121,
            })
            .catch(() => ({ items: [], nextPageToken: null, hasMore: true })),
          api
            .getSocialMixedFeed(1, 28, undefined, {
              bucket: 'video',
              minDurationSec: 121,
              excludeIds: excludeSet,
              strictExclude: false,
            })
            .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false })),
        ]);
        if (mounted) {
          const combined = interleaveAllPlatformVideos(
            longRes.items || [],
            socialRes.posts || [],
            initialLongVideos
          );
          if (combined.length > 0) {
            const filteredLong = filterStrictLongVideos(combined);
            setLongVideosList(filteredLong);
            recordShownFeedIds('video', filteredLong.map((v) => v.youtubeId || v.id));
            const nonYt = filteredLong.filter((v) => v.source !== 'youtube' && v.videoUrl);
            [
              ...nonYt.filter((v) => v.source === 'bilibili'),
              ...nonYt.filter((v) => v.source !== 'bilibili'),
            ]
              .slice(0, 3)
              .forEach((v) => warmVideoStreamFast(v.videoUrl, 'video'));
            setNextPageToken(longRes.nextPageToken || null);
            setHasMoreVideos(
              Boolean(longRes.nextPageToken) || (longRes as any).hasMore !== false || Boolean(socialRes.hasMore)
            );
            setYoutubeFeedNotice('');
          } else {
            setYoutubeFeedNotice(
              youtubeConnected
                ? ''
                : 'Showing MOTHERLAND videos. Connect a YouTube Data API v3 key to browse live YouTube catalogs.'
            );
          }
        }
      } catch {
        // Keep initial MOTHERLAND videos
      }
    }

    loadHomepage();
    return () => {
      mounted = false;
    };
  }, [isVisible, youtubeConnected, isOnline]);

  const handleSearch = async (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    queryAbortRef.current?.abort();
    const controller = new AbortController();
    queryAbortRef.current = controller;

    setIsSearching(true);
    setShowHistory(false);
    setIsLiveViewOpen(false);
    if (isWatchPageOpen) onMinimizeWatch();
    recordFeedSignal({ signalType: 'search', searchQuery: clean });

    if (!searchHistory.includes(clean)) {
      setSearchHistory((prev) => [clean, ...prev.slice(0, 5)]);
    }

    try {
      const [allRes, ytRes] = await Promise.all([
        api.searchAll(clean, controller.signal).catch(() => null),
        api
          .searchYouTube(clean, '', 12, '', {
            continuous: true,
            signal: controller.signal,
          })
          .catch(() => ({ items: [], nextPageToken: null, message: '' })),
      ]);
      if (controller.signal.aborted) return;

      const localMatches = initialLongVideos.filter(
        (v) =>
          v.title.toLowerCase().includes(clean.toLowerCase()) ||
          v.description.toLowerCase().includes(clean.toLowerCase())
      );

      const ytVideos: LongVideo[] = (ytRes.items || []).map((item: any) => ({
        id: item.id,
        source: 'youtube',
        youtubeId: item.youtubeId,
        thumbnailUrl: item.thumbnailUrl,
        title: item.title,
        description: item.description,
        duration: item.duration || '0:00',
        channel: item.channel,
        stats: item.stats,
        publishedAt: item.publishedAt ? new Date(item.publishedAt).toLocaleDateString() : 'Recently',
      }));

      const allVideos = allRes?.videos || [];
      const allPosts = allRes?.posts || [];
      const mergedSearch = interleaveAllPlatformVideos(
        ytVideos.length > 0 ? ytVideos : allVideos.filter((v) => v.source === 'youtube'),
        allPosts,
        [...allVideos.filter((v) => v.source !== 'youtube'), ...localMatches]
      );

      setLongVideosList(mergedSearch);
      setNextPageToken(ytRes.nextPageToken || null);
      setHasMoreVideos(Boolean(ytRes.nextPageToken));
      setLongPage(1);
      setYoutubeFeedNotice(ytRes.message || '');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Video search error:', err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  };

  const handleSearchLive = async (q = liveSearchQuery, pageToken = '') => {
    if (!pageToken) {
      setLiveLoading(true);
    } else {
      setIsLoadingMoreLive(true);
    }
    try {
      const res = await api.getYouTubeLive(pageToken, q.trim());
      if (pageToken) {
        setLiveStreams((prev) => {
          const seen = new Set(prev.map((x) => x.youtubeId || x.id));
          return [...prev, ...filterPlayableVideos(res.items || []).filter((x) => !seen.has(x.youtubeId || x.id))];
        });
      } else {
        setLiveStreams(filterPlayableVideos(res.items || []));
      }
      setLiveNextPageToken(res.nextPageToken || null);
      setLiveMessage(res.message || '');
    } catch {
      // keep existing
    } finally {
      setLiveLoading(false);
      setIsLoadingMoreLive(false);
    }
  };

  const handleSelectCategory = async (cat: { id: string; label: string }) => {
    queryAbortRef.current?.abort();
    const controller = new AbortController();
    queryAbortRef.current = controller;

    setSelectedCategory(cat.id);
    setSearchQuery('');
    setIsSearching(true);
    setIsLiveViewOpen(false);
    if (isWatchPageOpen) onMinimizeWatch();

    try {
      const excludeSet = getSectionExcludeIdsSet('video', true);
      const [feedRes, socialRes] = await Promise.all([
        api
          .getYouTubeFeed({
            type: 'long',
            bucket: 'video',
            category: cat.id,
            page: 1,
            pageSize: 12,
            signal: controller.signal,
            minDurationSec: 121,
          })
          .catch(() => ({ items: [], nextPageToken: null, hasMore: true })),
        api
          .getSocialMixedFeed(1, 20, controller.signal, {
            bucket: 'video',
            minDurationSec: 121,
            excludeIds: excludeSet,
            strictExclude: false,
          })
          .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false })),
      ]);
      if (controller.signal.aborted) return;

      const catSocial = filterSocialForCategory(socialRes.posts || [], cat.id);
      const combinedCat = interleaveAllPlatformVideos(
        feedRes.items || [],
        catSocial,
        cat.id === 'all' ? initialLongVideos : []
      );
      if (combinedCat.length > 0) {
        const filteredCat = filterStrictLongVideos(combinedCat);
        setLongVideosList(filteredCat);
        recordShownFeedIds('video', filteredCat.map((v) => v.youtubeId || v.id));
        setNextPageToken(feedRes.nextPageToken || null);
        setHasMoreVideos(
          Boolean(feedRes.nextPageToken) || (feedRes as any).hasMore !== false || Boolean(socialRes.hasMore)
        );
        setLongPage(1);
      } else if (cat.id === 'all') {
        setLongVideosList(filterStrictLongVideos(initialLongVideos));
        setHasMoreVideos(false);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Category switch error:', err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsSearching(false);
      }
    }
  };

  const loadMoreVideos = useCallback(async () => {
    if (isLoadingMore || !hasMoreVideos) return;
    setIsLoadingMore(true);
    const controller = new AbortController();
    const excludeSet = getSectionExcludeIdsSet('video', true);
    try {
      const nextPage = longPage + 1;
      if (searchQuery.trim()) {
        const [ytRes, socialRes] = await Promise.all([
          api
            .searchYouTube(searchQuery, nextPageToken || '', 10, '', {
              continuous: true,
              signal: controller.signal,
            })
            .catch(() => ({ items: [], nextPageToken: null })),
          api
            .getSocialMixedFeed(nextPage, 12, controller.signal, {
              bucket: 'video',
              minDurationSec: 121,
              excludeIds: excludeSet,
              strictExclude: true,
            })
            .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false })),
        ]);
        const ytItems: LongVideo[] = (ytRes.items || []).map((item: any) => ({
          id: item.id || `${item.youtubeId}_${Date.now()}`,
          source: 'youtube',
          youtubeId: item.youtubeId,
          thumbnailUrl: item.thumbnailUrl,
          title: item.title,
          description: item.description,
          duration: item.duration || '0:00',
          channel: item.channel,
          stats: item.stats,
          publishedAt: item.publishedAt ? new Date(item.publishedAt).toLocaleDateString() : 'Recently',
        }));
        const items = interleaveAllPlatformVideos(ytItems, socialRes.posts || []);
        if (items.length > 0) {
          setLongVideosList((prev) => {
            const seen = new Set(prev.map((x) => x.youtubeId || x.id));
            return [...prev, ...items.filter((x) => !seen.has(x.youtubeId || x.id))];
          });
          setLongPage(nextPage);
        }
        setNextPageToken(ytRes.nextPageToken || null);
        setHasMoreVideos(Boolean(ytRes.nextPageToken) || Boolean(socialRes.hasMore));
      } else {
        let targetPage = longPage + 1;
        let token = nextPageToken || '';
        let appendedAny = false;

        for (let attempt = 0; attempt < 2; attempt++) {
          const [feedRes, socialRes] = await Promise.all([
            api
              .getYouTubeFeed({
                type: 'long',
                bucket: 'video',
                category: selectedCategory,
                pageToken: token,
                page: targetPage,
                pageSize: 12,
                signal: controller.signal,
                minDurationSec: 121,
              })
              .catch(() => ({ items: [], nextPageToken: null, hasMore: false })),
            api
              .getSocialMixedFeed(targetPage, 24, controller.signal, {
                bucket: 'video',
                minDurationSec: 121,
                excludeIds: excludeSet,
                strictExclude: false,
              })
              .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false })),
          ]);
          const catSocial = filterSocialForCategory(socialRes.posts || [], selectedCategory);
          const batch = filterStrictLongVideos(interleaveAllPlatformVideos(feedRes.items || [], catSocial));
          token = feedRes.nextPageToken || '';

          if (batch.length > 0) {
            setLongVideosList((prev) => {
              const seenIds = new Set(prev.map((x) => x.id));
              const seenExt = new Set(prev.map((x) => x.youtubeId || x.id));
              const uniqueBySource: Record<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland', LongVideo[]> = {
                youtube: [],
                bilibili: [],
                tiktok: [],
                instagram: [],
                facebook: [],
                motherland: [],
              };
              const fallbackBySource: Record<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland', LongVideo[]> = {
                youtube: [],
                bilibili: [],
                tiktok: [],
                instagram: [],
                facebook: [],
                motherland: [],
              };
              for (const x of batch) {
                const srcKey: 'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland' =
                  x.source === 'youtube' || x.source === 'bilibili' || x.source === 'tiktok' || x.source === 'instagram' || x.source === 'facebook'
                    ? x.source
                    : 'motherland';
                const key = x.youtubeId || x.id;
                if (!seenIds.has(x.id) && !seenExt.has(key)) {
                  seenIds.add(x.id);
                  seenExt.add(key);
                  uniqueBySource[srcKey].push(x);
                } else {
                  fallbackBySource[srcKey].push(x);
                }
              }
              const coreKeys: Array<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook'> = [
                'youtube',
                'bilibili',
                'tiktok',
                'instagram',
                'facebook',
              ];
              const freshMax = Math.max(...coreKeys.map((k) => uniqueBySource[k].length), 0);
              if (freshMax > 0) {
                const targetDepth = Math.min(4, Math.max(2, freshMax));
                for (const k of coreKeys) {
                  if (uniqueBySource[k].length < targetDepth && fallbackBySource[k].length > 0) {
                    for (let idx = 0; idx < fallbackBySource[k].length && uniqueBySource[k].length < targetDepth; idx++) {
                      const base = fallbackBySource[k][idx];
                      const rotId = `${base.id}__c${targetPage}_${idx}`;
                      if (!seenIds.has(rotId)) {
                        seenIds.add(rotId);
                        uniqueBySource[k].push({ ...base, id: rotId });
                      }
                    }
                  }
                }
              } else if (attempt === 1) {
                const cycle = Math.max(1, Math.floor(prev.length / Math.max(1, batch.length)));
                for (const x of batch) {
                  const srcKey: 'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland' =
                    x.source === 'youtube' || x.source === 'bilibili' || x.source === 'tiktok' || x.source === 'instagram' || x.source === 'facebook'
                      ? x.source
                      : 'motherland';
                  uniqueBySource[srcKey].push({ ...x, id: `${x.id}__c${cycle}` });
                }
              }

              const unique = interleaveStrictFivePlatforms<LongVideo>({
                youtube: uniqueBySource.youtube,
                bilibili: uniqueBySource.bilibili,
                tiktok: uniqueBySource.tiktok,
                instagram: uniqueBySource.instagram,
                facebook: uniqueBySource.facebook,
                motherland: uniqueBySource.motherland,
                getKey: (v) => v.id,
                motherlandInterval: 5,
              });
              if (unique.length > 0) {
                appendedAny = true;
                recordShownFeedIds('video', unique.map((v: LongVideo) => v.youtubeId || v.id));
              }
              return [...prev, ...unique];
            });
          }

          if (appendedAny) {
            break;
          }
          rotateSessionSeed();
          targetPage += 1;
        }

        setNextPageToken(token || null);
        setLongPage(targetPage);
        setHasMoreVideos(true);
      }
    } catch {
      // Ignore silent pagination errors
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, hasMoreVideos, searchQuery, nextPageToken, longPage, selectedCategory]);

  // Proactive seamless infinite scroll well ahead of bottom
  useEffect(() => {
    if (!isVisible || isWatchPageOpen || isLiveViewOpen || !hasMoreVideos) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !isLoadingMore) {
          loadMoreVideos();
        }
      },
      { threshold: 0.05, rootMargin: '1100px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isVisible, isWatchPageOpen, isLiveViewOpen, isLoadingMore, loadMoreVideos]);

  const openWatchView = (video: LongVideo) => {
    if (video.source !== 'youtube' && video.videoUrl) {
      yieldPrewarmForActivePlayback(2500);
      warmVideoStreamFast(video.videoUrl, 'video');
    }
    if (!isWatchPageOpen) {
      savedScrollYRef.current = window.scrollY;
    }
    onWatchVideo(video);
  };

  const handleBackToVideos = () => {
    onMinimizeWatch();
    requestAnimationFrame(() => {
      window.scrollTo({ top: savedScrollYRef.current, behavior: 'auto' });
    });
  };

  const handleToggleWatchLike = async (video: LongVideo, currentlyLiked: boolean, currentlyDisliked: boolean) => {
    setWatchActionNotice(null);
    if (!api.getToken()) {
      setWatchActionNotice({ text: 'Sign in on MOTHERLAND to like and save reactions.' });
      return;
    }
    const nextLiked = !currentlyLiked;
    setLikedMap((m) => ({ ...m, [video.id]: nextLiked }));
    if (nextLiked && currentlyDisliked) setDislikedMap((m) => ({ ...m, [video.id]: false }));
    if (nextLiked) {
      recordFeedSignal({
        signalType: 'like',
        videoId: video.youtubeId || video.id,
        creatorId: video.channel?.id,
        creatorName: video.channel?.title,
        title: video.title,
      });
    }
    const canonicalId = video.youtubeId ? `yt_${video.youtubeId}` : video.id;
    try {
      const res = await api.reactToPost(canonicalId, 'like', {
        creatorId: video.channel?.id,
        creatorName: video.channel?.title,
        title: video.title,
      });
      setLikedMap((m) => ({ ...m, [video.id]: Boolean(res.userInteractions?.isLiked ?? nextLiked) }));
      if (typeof res.likes === 'number') {
        setLikeCountOverrideMap((m) => ({ ...m, [video.id]: res.likes }));
      }
      if (video.source === 'youtube' && video.youtubeId) {
        api.rateYouTubeVideo(video.youtubeId, nextLiked ? 'like' : 'none').catch(() => {});
      }
    } catch {
      // Keep optimistic toggle cleanly
    }
  };

  const handleShareVideo = async (video: LongVideo) => {
    const shareUrl = buildMotherlandVideoShareUrl({
      id: video.id,
      youtubeId: video.youtubeId,
      source: video.source,
      isShort: false,
    });
    if (navigator.share) {
      try {
        await navigator.share({ title: video.title, url: shareUrl });
        return;
      } catch {
        // fallback
      }
    }
    navigator.clipboard?.writeText(shareUrl);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  };

  const renderVideoCard = (video: LongVideo) => (
    <article
      key={video.id}
      data-testid={`long-video-card-${video.id}`}
      onPointerEnter={() => {
        if (video.source !== 'youtube' && video.videoUrl) warmVideoStreamFast(video.videoUrl, 'video');
      }}
      onTouchStart={() => {
        if (video.source !== 'youtube' && video.videoUrl) warmVideoStreamFast(video.videoUrl, 'video');
      }}
      onClick={() => openWatchView(video)}
      className="cursor-pointer rounded-2xl overflow-hidden ml-glass ml-floating-tile ml-perf-card hover:border-[var(--accent-primary)] transition-all group"
    >
      <div className="relative aspect-video bg-black overflow-hidden">
        {video.thumbnailUrl ? (
          <OfflineMediaImage
            src={video.thumbnailUrl}
            alt={video.title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
            loading="lazy"
          />
        ) : null}
        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white font-semibold tabular-nums">
          {video.duration}
        </span>
        {isPlayableOffline(video) && (
          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-lg bg-emerald-600/90 text-white text-[10px] font-bold flex items-center gap-1 shadow">
            <CheckCircle2 className="w-3 h-3" />
            <span>অফলাইনে প্লেযোগ্য ✓</span>
          </span>
        )}
        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg ml-glass-icon-dark text-white text-[10px] font-semibold flex items-center gap-1">
          {video.source === 'youtube' ? (
            <>
              <Youtube className="w-3 h-3 text-red-400" /> YouTube
            </>
          ) : video.source === 'tiktok' ? (
            <>
              <Music2 className="w-3 h-3 text-pink-400" /> TikTok
            </>
          ) : video.source === 'instagram' ? (
            <>
              <Camera className="w-3 h-3 text-amber-400" /> Instagram
            </>
          ) : video.source === 'facebook' ? (
            <>
              <Globe className="w-3 h-3 text-blue-400" /> Facebook
            </>
          ) : video.source === 'rednote' ? (
            <>
              <BookOpen className="w-3 h-3 text-rose-400" /> RedNote
            </>
          ) : video.source === 'bilibili' ? (
            <>
              <Tv className="w-3 h-3 text-sky-400" /> Bilibili
            </>
          ) : video.source === 'douyin' ? (
            <>
              <Flame className="w-3 h-3 text-cyan-300" /> Douyin
            </>
          ) : (
            <>
              <Shield className="w-3 h-3 text-[#D0AF72]" /> MOTHERLAND
            </>
          )}
        </span>
      </div>

      <div className="p-3 flex gap-2.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenCreator?.({
              userId: video.channel.id,
              displayName: video.channel.title,
              avatar: video.channel.avatar,
              source: video.source,
              channelId: video.channel.id,
              subscriberCount: video.channel.subscriberCount,
            });
          }}
          className="flex-shrink-0 cursor-pointer"
          aria-label={`View ${video.channel.title} profile`}
        >
          {video.channel.avatar ? (
            <img
              src={video.channel.avatar}
              alt={video.channel.title}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-[var(--border-subtle)] mt-0.5 hover:ring-2 hover:ring-[var(--accent-primary)] transition"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] mt-0.5 flex items-center justify-center text-xs font-bold text-[var(--text-primary)]">
              {(video.channel.title || 'M').slice(0, 1).toUpperCase()}
            </div>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="text-xs sm:text-sm font-bold text-[var(--text-primary)] line-clamp-2 leading-snug group-hover:text-[var(--accent-primary)] transition-colors">
            <TranslatableText text={video.title} showToggle={false} />
          </h3>
          <div className="flex items-center gap-1.5 mt-1 min-w-0 flex-wrap">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenCreator?.({
                  userId: video.channel.id,
                  displayName: video.channel.title,
                  avatar: video.channel.avatar,
                  source: video.source,
                  channelId: video.channel.id,
                  subscriberCount: video.channel.subscriberCount,
                });
              }}
              className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] truncate text-left max-w-[140px]"
            >
              {video.channel.title}
            </button>
            <SupportButton
              creatorId={video.channel.id}
              source={video.source}
              displayName={video.channel.title}
              avatar={video.channel.avatar}
              channelId={video.source === 'youtube' ? video.channel.id : undefined}
              size="xs"
            />
          </div>
          <div className="text-[11px] text-[var(--text-muted)] tabular-nums flex items-center gap-1.5">
            <span className="truncate">{video.stats.views.toLocaleString()} views · {video.publishedAt}</span>
            {isSavedOffline(video) && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[var(--accent-primary)] shrink-0">
                <CheckCircle2 className="w-3 h-3" />
                <span>অফলাইন</span>
              </span>
            )}
          </div>
        </div>

        {/* 3-Dot Card Action Menu (Offline Download & Share) */}
        <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            data-testid={`video-card-menu-${video.id}`}
            onClick={() => setOpenCardMenuId((prev) => (prev === video.id ? null : video.id))}
            className="w-8 h-8 rounded-xl ml-glass-icon text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center"
            aria-label="Video options"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {openCardMenuId === video.id && (
            <div className="absolute right-0 bottom-9 z-30 w-48 ml-glass-elevated rounded-xl shadow-xl py-1 text-xs text-[var(--text-primary)] border border-amber-400/25">
              <VideoVoiceLanguageMenuItem
                dubKey={video.youtubeId || video.id}
                title={video.title}
                description={video.description}
                creatorName={video.channel.title}
                variant="glass"
                onDone={() => setOpenCardMenuId(null)}
              />
              <button
                type="button"
                data-testid={`video-offline-save-${video.id}`}
                onClick={async () => {
                  if (isSavedOffline(video)) {
                    await removeOfflineVideo(video.id);
                  } else {
                    await saveVideoOffline(video);
                  }
                  setOpenCardMenuId(null);
                }}
                className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2 font-semibold"
              >
                {isSavedOffline(video) ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                    <span>অফলাইনে সেভ ✓ (Remove)</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                    <span>অফলাইনে ডাউনলোড</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleShareVideo(video);
                  setOpenCardMenuId(null);
                }}
                className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
                <span>Copy Link</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );

  // =========================================================================
  // VIEW B: FIXED SPLIT STICKY LONG-FORM VIDEO WATCH PAGE
  // =========================================================================
  if (watchingVideo && !isWatchMinimized) {
    const recommendedList = longVideosList.filter((v) => v.id !== watchingVideo.id);
    const isLiked = Boolean(likedMap[watchingVideo.id] ?? watchingVideo.userInteractions?.isLiked);
    const isDisliked = Boolean(dislikedMap[watchingVideo.id]);
    const isSaved = Boolean(savedMap[watchingVideo.id]);
    const isSubscribed = Boolean(
      subscribedMap[watchingVideo.channel.id] ?? watchingVideo.userInteractions?.isSubscribed
    );
    const displayLikes = Math.max(
      watchingVideo.stats.likes,
      likeCountOverrideMap[watchingVideo.id] ?? 0
    );
    const displayComments = Math.max(
      watchingVideo.stats.comments,
      commentCountOverrideMap[watchingVideo.id] ?? 0
    );

    return (
      <div
        data-testid="video-watch-split-view"
        className="fixed top-[57px] inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom))] z-25 ml-canvas-bg overflow-hidden flex flex-col lg:grid lg:grid-cols-12 max-w-6xl mx-auto"
      >
        {/* Pinned Video Player Header + Anchor (NEVER scrolls away on mobile or desktop!) */}
        <div className="flex-shrink-0 lg:col-span-8 lg:flex lg:flex-col lg:overflow-hidden lg:pt-3 lg:pl-4">
          <div className="flex-shrink-0">
            <div className="ml-glass border-b border-amber-400/25 px-3 py-2 flex items-center justify-between gap-2 sm:rounded-t-2xl">
              <button
                type="button"
                onClick={handleBackToVideos}
                className="min-h-[38px] px-3 rounded-xl ml-glass-chip text-[var(--text-primary)] text-xs font-bold flex items-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4 text-[var(--accent-primary)]" />
                <span>Videos</span>
              </button>

              <div className="flex items-center justify-center gap-1.5 flex-1 min-w-0">
                <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">
                  {watchingVideo.channel.title}
                </span>
                <SupportButton
                  creatorId={watchingVideo.channel.id}
                  source={watchingVideo.source}
                  displayName={watchingVideo.channel.title}
                  avatar={watchingVideo.channel.avatar}
                  channelId={watchingVideo.source === 'youtube' ? watchingVideo.channel.id : undefined}
                  externalSupported={isSubscribed}
                  onAfterToggle={(next) => {
                    setSubscribedMap((m) => ({ ...m, [watchingVideo.channel.id]: next }));
                    onSupportChanged?.();
                  }}
                  size="xs"
                />
              </div>

              <button
                type="button"
                onClick={handleBackToVideos}
                className="min-h-[38px] px-3 rounded-xl ml-glass-chip border-amber-400/35 text-[var(--accent-primary)] text-xs font-bold flex items-center gap-1"
                aria-label="Minimize player"
                title="Minimize to persistent Mini-Player"
              >
                <ChevronDown className="w-4 h-4" />
                <span>Mini</span>
              </button>
            </div>

            {/* Single-Mount Player Anchor Box (Stationary while details & Up Next scroll) */}
            <div
              ref={onStageAnchorChange}
              data-testid="watch-player-anchor"
              className="w-full aspect-video bg-black sm:rounded-b-2xl overflow-hidden shadow-lg"
            />
          </div>

          {/* Desktop-only scrollable metadata under pinned player: Creator Card -> Title/Stats -> Description -> Fire Actions */}
          <div className="hidden lg:block flex-1 overflow-y-auto pt-3.5 pb-6 space-y-3 pr-1">
            {/* 1. Channel / Creator Card */}
            <div data-testid="watch-desktop-creator-card" className="p-3.5 rounded-2xl ml-glass flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  onOpenCreator?.({
                    userId: watchingVideo.channel.id,
                    displayName: watchingVideo.channel.title,
                    avatar: watchingVideo.channel.avatar,
                    source: watchingVideo.source,
                    channelId: watchingVideo.channel.id,
                    subscriberCount: watchingVideo.channel.subscriberCount,
                  })
                }
                className="flex items-center gap-3 min-w-0 flex-1 text-left group cursor-pointer"
              >
                {watchingVideo.channel.avatar ? (
                  <img
                    src={watchingVideo.channel.avatar}
                    alt={watchingVideo.channel.title}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full object-cover border border-[var(--border-subtle)] group-hover:ring-2 group-hover:ring-[var(--accent-primary)] transition shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center justify-center text-sm font-bold text-[var(--text-primary)] shrink-0">
                    {(watchingVideo.channel.title || 'M').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-bold text-sm text-[var(--text-primary)] group-hover:text-[var(--accent-primary)]">
                    <span className="truncate">{watchingVideo.channel.title}</span>
                    {watchingVideo.channel.isVerified && (
                      <span className="w-3.5 h-3.5 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] flex items-center justify-center text-[8px] font-bold shrink-0">
                        ✓
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)] block truncate">
                    {watchingVideo.channel.subscriberCount || 'Creator Channel'}
                  </span>
                </div>
              </button>
              <SupportButton
                creatorId={watchingVideo.channel.id}
                source={watchingVideo.source}
                displayName={watchingVideo.channel.title}
                avatar={watchingVideo.channel.avatar}
                channelId={watchingVideo.source === 'youtube' ? watchingVideo.channel.id : undefined}
                externalSupported={isSubscribed}
                onAfterToggle={(next) => {
                  setSubscribedMap((m) => ({ ...m, [watchingVideo.channel.id]: next }));
                  onSupportChanged?.();
                }}
                size="sm"
              />
            </div>
            {watchActionNotice && (
              <div className="p-2.5 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-xs text-[var(--accent-gold)] flex items-center justify-between gap-2">
                <span className="flex-1">{watchActionNotice.text}</span>
                {watchActionNotice.url && (
                  <a
                    href={watchActionNotice.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold shrink-0"
                  >
                    YouTube
                  </a>
                )}
              </div>
            )}

            {/* 2. Title & Stats */}
            <div data-testid="watch-desktop-title-block">
              <h1 className="text-xl font-extrabold text-[var(--text-primary)] leading-snug">
                <TranslatableText text={watchingVideo.title} />
              </h1>
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] mt-1.5 tabular-nums flex-wrap">
                {watchingVideo.isLive ? (
                  <span className="text-[var(--danger)] font-bold">
                    LIVE · {watchingVideo.liveViewers?.toLocaleString() || 0} watching
                  </span>
                ) : (
                  <span>{watchingVideo.stats.views.toLocaleString()} views</span>
                )}
                <span>·</span>
                <span>{watchingVideo.publishedAt}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  {watchingVideo.source === 'youtube' ? (
                    <>
                      <Youtube className="w-3.5 h-3.5 text-red-500" /> YouTube
                    </>
                  ) : watchingVideo.source === 'tiktok' ? (
                    <>
                      <Music2 className="w-3.5 h-3.5 text-pink-400" /> TikTok
                    </>
                  ) : watchingVideo.source === 'instagram' ? (
                    <>
                      <Camera className="w-3.5 h-3.5 text-amber-400" /> Instagram
                    </>
                  ) : watchingVideo.source === 'facebook' ? (
                    <>
                      <Globe className="w-3.5 h-3.5 text-blue-400" /> Facebook
                    </>
                  ) : watchingVideo.source === 'rednote' ? (
                    <>
                      <BookOpen className="w-3.5 h-3.5 text-rose-400" /> RedNote
                    </>
                  ) : watchingVideo.source === 'bilibili' ? (
                    <>
                      <Tv className="w-3.5 h-3.5 text-sky-400" /> Bilibili
                    </>
                  ) : watchingVideo.source === 'douyin' ? (
                    <>
                      <Flame className="w-3.5 h-3.5 text-cyan-300" /> Douyin
                    </>
                  ) : (
                    <>
                      <Shield className="w-3.5 h-3.5 text-[var(--accent-primary)]" /> MOTHERLAND
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* 3. Compact 1-Line Collapsible Description + Auto-Translation */}
            {watchingVideo.description && (
              <div data-testid="watch-desktop-description" className="p-3.5 rounded-2xl ml-glass">
                <CollapsibleDescription
                  text={watchingVideo.description}
                  minLengthToCollapse={60}
                  className="text-xs text-[var(--text-secondary)] leading-relaxed"
                />
              </div>
            )}

            {/* 4. Fire Action Buttons */}
            <div data-testid="watch-desktop-actions" className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              <button
                type="button"
                onClick={() => void handleToggleWatchLike(watchingVideo, isLiked, isDisliked)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${
                  isLiked ? FIRE_ACTION_BOX_ACTIVE_CLASS : FIRE_ACTION_BOX_CLASS
                }`}
              >
                <FireLikeIcon size={18} active={isLiked} />
                <span className="tabular-nums">{displayLikes.toLocaleString()}</span>
              </button>

              {watchingVideo.source !== 'youtube' && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !isDisliked;
                    setDislikedMap((m) => ({ ...m, [watchingVideo.id]: next }));
                    if (next && isLiked) setLikedMap((m) => ({ ...m, [watchingVideo.id]: false }));
                  }}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${
                    isDisliked ? FIRE_ACTION_BOX_ACTIVE_CLASS : FIRE_ACTION_BOX_CLASS
                  }`}
                >
                  <FireDislikeIcon size={18} active={isDisliked} />
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onOpenComments({
                    postId: watchingVideo.id,
                    youtubeVideoId: watchingVideo.youtubeId,
                    title: watchingVideo.title,
                    source: watchingVideo.source,
                    externalUrl: watchingVideo.videoUrl,
                    creatorId: watchingVideo.channel?.id,
                    creatorName: watchingVideo.channel?.title,
                    creatorAvatar: watchingVideo.channel?.avatar,
                    hasLiveTopStage: true,
                  })
                }
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${FIRE_ACTION_BOX_CLASS}`}
              >
                <TalkIcon size={18} />
                <span className="tabular-nums">{displayComments.toLocaleString()} Talk</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !isSaved;
                  setSavedMap((m) => ({ ...m, [watchingVideo.id]: next }));
                  api
                    .toggleSaveVideo({
                      videoId: watchingVideo.id,
                      videoType: 'long',
                      source: watchingVideo.source,
                      youtubeId: watchingVideo.youtubeId,
                      title: watchingVideo.title,
                      thumbnailUrl: watchingVideo.thumbnailUrl,
                      channelTitle: watchingVideo.channel.title,
                      channelAvatar: watchingVideo.channel.avatar,
                      duration: watchingVideo.duration,
                      videoUrl: watchingVideo.videoUrl,
                    })
                    .catch(() => {});
                }}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${
                  isSaved ? FIRE_ACTION_BOX_ACTIVE_CLASS : FIRE_ACTION_BOX_CLASS
                }`}
              >
                <VaultIcon size={18} active={isSaved} />
                <span>{isSaved ? 'Vaulted' : 'Vault'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleShareVideo(watchingVideo)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${FIRE_ACTION_BOX_CLASS}`}
              >
                {copiedShare ? <Check className="w-4 h-4 text-orange-400" /> : <BoostIcon size={18} />}
                <span>{copiedShare ? 'Copied' : 'Boost'}</span>
              </button>

              <button
                type="button"
                onClick={() => setMoreMenuOpen((o) => !o)}
                className="min-h-[40px] w-10 rounded-xl ml-glass-icon border-amber-400/30 text-[var(--text-primary)] flex items-center justify-center flex-shrink-0"
                aria-label="More video options"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>

            {moreMenuOpen && (
              <div className="p-2 rounded-2xl ml-glass-elevated border border-amber-400/25 flex flex-wrap items-center gap-2 text-xs">
                <div className="w-full rounded-xl bg-[var(--bg-surface-alt)] overflow-hidden">
                  <VideoVoiceLanguageMenuItem
                    dubKey={watchingVideo.youtubeId || watchingVideo.id}
                    title={watchingVideo.title}
                    description={watchingVideo.description}
                    creatorName={watchingVideo.channel.title}
                    variant="glass"
                    defaultExpanded
                    onDone={() => setMoreMenuOpen(false)}
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (isSavedOffline(watchingVideo)) {
                      await removeOfflineVideo(watchingVideo.id);
                    } else {
                      await saveVideoOffline(watchingVideo);
                    }
                    setMoreMenuOpen(false);
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] text-[var(--accent-primary)] font-bold flex items-center gap-1.5"
                >
                  {isSavedOffline(watchingVideo) ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>অফলাইনে সেভ ✓</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>অফলাইনে ডাউনলোড</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleShareVideo(watchingVideo);
                    setMoreMenuOpen(false);
                  }}
                  className="px-3 py-2 rounded-xl ml-glass-chip text-[var(--text-primary)] font-semibold flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span>Copy Link</span>
                </button>
                {watchingVideo.youtubeId && (
                  <a
                    href={`https://www.youtube.com/watch?v=${watchingVideo.youtubeId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMoreMenuOpen(false)}
                    className="px-3 py-2 rounded-xl ml-glass-chip text-[var(--text-primary)] font-semibold flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-red-500" />
                    <span>Open on YouTube</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Body below Pinned Player (Mobile: Metadata + Up Next | Desktop Right Column: Up Next) */}
        <div
          data-testid="watch-scrollable-details"
          className="flex-1 overflow-y-auto px-3 sm:px-4 lg:pl-0 lg:col-span-4 lg:pt-3 pb-8 space-y-4"
        >
          {/* Mobile-only Metadata Block: Creator Card -> Title/Stats -> Description -> Fire Actions */}
          <div className="lg:hidden pt-3.5 space-y-3">
            {/* 1. Mobile Creator Card */}
            <div data-testid="watch-mobile-creator-card" className="p-3.5 rounded-2xl ml-glass flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  onOpenCreator?.({
                    userId: watchingVideo.channel.id,
                    displayName: watchingVideo.channel.title,
                    avatar: watchingVideo.channel.avatar,
                    source: watchingVideo.source,
                    channelId: watchingVideo.channel.id,
                    subscriberCount: watchingVideo.channel.subscriberCount,
                  })
                }
                className="flex items-center gap-3 min-w-0 flex-1 text-left group cursor-pointer"
              >
                {watchingVideo.channel.avatar ? (
                  <img
                    src={watchingVideo.channel.avatar}
                    alt={watchingVideo.channel.title}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full object-cover border border-[var(--border-subtle)] shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center justify-center text-sm font-bold text-[var(--text-primary)] shrink-0">
                    {(watchingVideo.channel.title || 'M').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-bold text-sm text-[var(--text-primary)]">
                    <span className="truncate">{watchingVideo.channel.title}</span>
                    {watchingVideo.channel.isVerified && (
                      <span className="w-3.5 h-3.5 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] flex items-center justify-center text-[8px] font-bold shrink-0">
                        ✓
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)] block truncate">
                    {watchingVideo.channel.subscriberCount || 'Creator Channel'}
                  </span>
                </div>
              </button>
              <SupportButton
                creatorId={watchingVideo.channel.id}
                source={watchingVideo.source}
                displayName={watchingVideo.channel.title}
                avatar={watchingVideo.channel.avatar}
                channelId={watchingVideo.source === 'youtube' ? watchingVideo.channel.id : undefined}
                externalSupported={isSubscribed}
                onAfterToggle={(next) => {
                  setSubscribedMap((m) => ({ ...m, [watchingVideo.channel.id]: next }));
                  onSupportChanged?.();
                }}
                size="sm"
              />
            </div>
            {watchActionNotice && (
              <div className="p-2.5 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-xs text-[var(--accent-gold)] flex items-center justify-between gap-2">
                <span className="flex-1">{watchActionNotice.text}</span>
                {watchActionNotice.url && (
                  <a
                    href={watchActionNotice.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold shrink-0"
                  >
                    YouTube
                  </a>
                )}
              </div>
            )}

            {/* 2. Mobile Title & Stats */}
            <div data-testid="watch-mobile-title-block">
              <h1 className="text-base font-extrabold text-[var(--text-primary)] leading-snug">
                <TranslatableText text={watchingVideo.title} />
              </h1>
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] mt-1.5 tabular-nums flex-wrap">
                {watchingVideo.isLive ? (
                  <span className="text-[var(--danger)] font-bold">
                    LIVE · {watchingVideo.liveViewers?.toLocaleString() || 0} watching
                  </span>
                ) : (
                  <span>{watchingVideo.stats.views.toLocaleString()} views</span>
                )}
                <span>·</span>
                <span>{watchingVideo.publishedAt}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  {watchingVideo.source === 'youtube' ? (
                    <>
                      <Youtube className="w-3.5 h-3.5 text-red-500" /> YouTube
                    </>
                  ) : watchingVideo.source === 'tiktok' ? (
                    <>
                      <Music2 className="w-3.5 h-3.5 text-pink-400" /> TikTok
                    </>
                  ) : watchingVideo.source === 'instagram' ? (
                    <>
                      <Camera className="w-3.5 h-3.5 text-amber-400" /> Instagram
                    </>
                  ) : watchingVideo.source === 'facebook' ? (
                    <>
                      <Globe className="w-3.5 h-3.5 text-blue-400" /> Facebook
                    </>
                  ) : watchingVideo.source === 'rednote' ? (
                    <>
                      <BookOpen className="w-3.5 h-3.5 text-rose-400" /> RedNote
                    </>
                  ) : watchingVideo.source === 'bilibili' ? (
                    <>
                      <Tv className="w-3.5 h-3.5 text-sky-400" /> Bilibili
                    </>
                  ) : watchingVideo.source === 'douyin' ? (
                    <>
                      <Flame className="w-3.5 h-3.5 text-cyan-300" /> Douyin
                    </>
                  ) : (
                    <>
                      <Shield className="w-3.5 h-3.5 text-[var(--accent-primary)]" /> MOTHERLAND
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* 3. Mobile Compact 1-Line Collapsible Description + Auto-Translation */}
            {watchingVideo.description && (
              <div data-testid="watch-mobile-description" className="p-3.5 rounded-2xl ml-glass">
                <CollapsibleDescription
                  text={watchingVideo.description}
                  minLengthToCollapse={60}
                  className="text-xs text-[var(--text-secondary)] leading-relaxed"
                />
              </div>
            )}

            {/* 4. Mobile Fire Action Row */}
            <div data-testid="watch-mobile-actions" className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              <button
                type="button"
                onClick={() => void handleToggleWatchLike(watchingVideo, isLiked, isDisliked)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${
                  isLiked ? FIRE_ACTION_BOX_ACTIVE_CLASS : FIRE_ACTION_BOX_CLASS
                }`}
              >
                <FireLikeIcon size={18} active={isLiked} />
                <span className="tabular-nums">{displayLikes.toLocaleString()}</span>
              </button>

              {watchingVideo.source !== 'youtube' && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !isDisliked;
                    setDislikedMap((m) => ({ ...m, [watchingVideo.id]: next }));
                    if (next && isLiked) setLikedMap((m) => ({ ...m, [watchingVideo.id]: false }));
                  }}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${
                    isDisliked ? FIRE_ACTION_BOX_ACTIVE_CLASS : FIRE_ACTION_BOX_CLASS
                  }`}
                >
                  <FireDislikeIcon size={18} active={isDisliked} />
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  onOpenComments({
                    postId: watchingVideo.id,
                    youtubeVideoId: watchingVideo.youtubeId,
                    title: watchingVideo.title,
                    source: watchingVideo.source,
                    externalUrl: watchingVideo.videoUrl,
                    creatorId: watchingVideo.channel?.id,
                    creatorName: watchingVideo.channel?.title,
                    creatorAvatar: watchingVideo.channel?.avatar,
                    hasLiveTopStage: true,
                  })
                }
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${FIRE_ACTION_BOX_CLASS}`}
              >
                <TalkIcon size={18} />
                <span className="tabular-nums">{displayComments.toLocaleString()} Talk</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !isSaved;
                  setSavedMap((m) => ({ ...m, [watchingVideo.id]: next }));
                  api
                    .toggleSaveVideo({
                      videoId: watchingVideo.id,
                      videoType: 'long',
                      source: watchingVideo.source,
                      youtubeId: watchingVideo.youtubeId,
                      title: watchingVideo.title,
                      thumbnailUrl: watchingVideo.thumbnailUrl,
                      channelTitle: watchingVideo.channel.title,
                      channelAvatar: watchingVideo.channel.avatar,
                      duration: watchingVideo.duration,
                      videoUrl: watchingVideo.videoUrl,
                    })
                    .catch(() => {});
                }}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${
                  isSaved ? FIRE_ACTION_BOX_ACTIVE_CLASS : FIRE_ACTION_BOX_CLASS
                }`}
              >
                <VaultIcon size={18} active={isSaved} />
                <span>{isSaved ? 'Vaulted' : 'Vault'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleShareVideo(watchingVideo)}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 flex-shrink-0 ${FIRE_ACTION_BOX_CLASS}`}
              >
                {copiedShare ? <Check className="w-4 h-4 text-orange-400" /> : <BoostIcon size={18} />}
                <span>{copiedShare ? 'Copied' : 'Boost'}</span>
              </button>

              <button
                type="button"
                onClick={() => setMoreMenuOpen((o) => !o)}
                className="min-h-[40px] w-10 rounded-xl ml-glass-icon border-amber-400/30 text-[var(--text-primary)] flex items-center justify-center flex-shrink-0"
                aria-label="More video options"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </div>

            {moreMenuOpen && (
              <div className="p-2 rounded-2xl ml-glass-elevated border border-amber-400/25 space-y-2 text-xs">
                <div className="rounded-xl bg-[var(--bg-surface-alt)] overflow-hidden">
                  <VideoVoiceLanguageMenuItem
                    dubKey={watchingVideo.youtubeId || watchingVideo.id}
                    title={watchingVideo.title}
                    description={watchingVideo.description}
                    creatorName={watchingVideo.channel.title}
                    variant="glass"
                    defaultExpanded
                    onDone={() => setMoreMenuOpen(false)}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (isSavedOffline(watchingVideo)) {
                        await removeOfflineVideo(watchingVideo.id);
                      } else {
                        await saveVideoOffline(watchingVideo);
                      }
                      setMoreMenuOpen(false);
                    }}
                    className="px-3 py-2 rounded-xl bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] text-[var(--accent-primary)] font-bold flex items-center gap-1.5"
                  >
                    {isSavedOffline(watchingVideo) ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>অফলাইনে সেভ ✓</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" />
                        <span>অফলাইনে ডাউনলোড</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleShareVideo(watchingVideo);
                      setMoreMenuOpen(false);
                    }}
                    className="px-3 py-2 rounded-xl ml-glass-chip text-[var(--text-primary)] font-semibold flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    <span>Copy Link</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Up Next Recommendations */}
          <div className="space-y-3">
            <h2 className="text-sm font-extrabold text-[var(--text-primary)] tracking-tight">
              Up Next
            </h2>
            <div className="space-y-2.5">
              {recommendedList.map((video) => (
                <div
                  key={video.id}
                  onClick={() => openWatchView(video)}
                  className="flex gap-3 cursor-pointer group p-2 rounded-2xl ml-floating-tile border-transparent hover:border-amber-400/45 transition-all"
                >
                  <div className="relative w-40 aspect-video rounded-xl overflow-hidden bg-black flex-shrink-0">
                    {video.thumbnailUrl ? (
                      <img src={video.thumbnailUrl} alt={video.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    ) : null}
                    <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                      {video.duration}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0 py-0.5">
                    <h3 className="text-xs font-bold text-[var(--text-primary)] line-clamp-2 leading-snug group-hover:text-[var(--accent-primary)]">
                      <TranslatableText text={video.title} showToggle={false} />
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1 truncate">
                      {video.channel.title}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
                      {video.stats.views.toLocaleString()} views · {video.publishedAt}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW C: DEDICATED YOUTUBE LIVE BROWSING SECTION
  // =========================================================================
  if (isLiveViewOpen) {
    return (
      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-3 pb-28 space-y-4">
        <div className="ml-glass rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleCloseLiveView}
              className="w-10 h-10 rounded-xl ml-glass-icon text-[var(--text-primary)] flex items-center justify-center"
              aria-label="Back to Videos"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="text-base font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                <Radio className="w-4 h-4 text-red-500 animate-pulse" />
                <span>YouTube Live Broadcasts</span>
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Real-time active broadcasts via YouTube Data API
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSearchLive(liveSearchQuery, '');
            }}
            className="flex items-center gap-2 w-full sm:w-auto"
          >
            <input
              type="text"
              value={liveSearchQuery}
              onChange={(e) => setLiveSearchQuery(e.target.value)}
              placeholder="Search live channels or topics..."
              className="flex-1 sm:w-60 px-3 py-2 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-base sm:text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            <button
              type="submit"
              disabled={liveLoading}
              className="px-3.5 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold"
            >
              {liveLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Search'}
            </button>
          </form>
        </div>

        {liveLoading ? (
          <div className="py-12 flex flex-col items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
            <span>Loading active live broadcasts...</span>
          </div>
        ) : liveStreams.length === 0 ? (
          <div className="ml-glass rounded-2xl p-8 text-center space-y-3">
            <Radio className="w-8 h-8 text-red-500 mx-auto" />
            <p className="text-sm font-bold text-[var(--text-primary)]">
              No active live YouTube broadcasts returned
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              {liveMessage || 'Check your YouTube Data API v3 key configuration or try another search topic.'}
            </p>
            {!youtubeConnected && currentUser?.role === 'owner' && (
              <button
                type="button"
                onClick={onOpenPlatformHub}
                className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold"
              >
                Configure YouTube API Key
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {liveStreams.map((live) => (
                <article
                  key={live.id}
                  onClick={() => openWatchView(live)}
                  className="cursor-pointer rounded-2xl overflow-hidden ml-floating-tile ml-perf-card border border-amber-400/25 hover:border-amber-400/50 transition-all group"
                >
                  <div className="relative aspect-video bg-black overflow-hidden">
                    {live.thumbnailUrl ? (
                      <img src={live.thumbnailUrl} alt={live.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    ) : null}
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
                      LIVE
                    </span>
                    {typeof live.liveViewers === 'number' && live.liveViewers > 0 && (
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                        {live.liveViewers.toLocaleString()} watching
                      </span>
                    )}
                  </div>
                  <div className="p-3">
                    <h3 className="text-xs sm:text-sm font-bold text-[var(--text-primary)] line-clamp-2">
                      <TranslatableText text={live.title} showToggle={false} />
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1 truncate">
                      {live.channel.title}
                    </p>
                  </div>
                </article>
              ))}
            </div>

            {liveNextPageToken && (
              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => handleSearchLive(liveSearchQuery, liveNextPageToken)}
                  disabled={isLoadingMoreLive}
                  className="px-4 py-2 rounded-xl ml-glass-chip text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-2"
                >
                  {isLoadingMoreLive ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>Load More Live Streams</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // Split Recommended Videos cleanly — strictly large >120s widescreen cards across all platforms
  const displayedLongVideos = longVideosList;
  const topRecommended = displayedLongVideos.slice(0, 6);
  const moreRecommended = displayedLongVideos.slice(6);

  // =========================================================================
  // VIEW A: 6-SECTION YOUTUBE-STYLE VIDEO HOMEPAGE (ZERO AUTOPLAY ON LOAD)
  // =========================================================================
  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-3 pb-28 space-y-5">
      {/* SECTION 1: Sticky Top Search Bar, Upload Button & Swipeable Categories */}
      <section className="sticky top-[57px] z-20 ml-canvas-bg/95 backdrop-blur-md -mx-3 sm:-mx-4 px-3 sm:px-4 pt-2 pb-2.5 border-b border-amber-400/25 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <div className="flex items-center gap-2 ml-glass rounded-xl px-3 h-11 focus-within:border-[var(--accent-primary)] transition-colors">
              <Search className="w-4 h-4 text-[var(--text-muted)] flex-shrink-0" />
              <input
                type="text"
                placeholder="Search YouTube & MOTHERLAND videos..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setShowHistory(true)}
                onBlur={() => window.setTimeout(() => setShowHistory(false), 180)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setShowHistory(false);
                    void handleSearch(searchQuery);
                  } else if (e.key === 'Escape') {
                    setShowHistory(false);
                  }
                }}
                className="w-full bg-transparent text-base sm:text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    handleSelectCategory(CATEGORIES[0]);
                  }}
                  className="w-7 h-7 rounded-lg ml-glass-icon text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSearch(searchQuery)}
                disabled={isSearching}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-xs font-bold transition-colors"
              >
                {isSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
              </button>
            </div>

            {showHistory && searchHistory.length > 0 && (
              <div className="absolute top-12 left-0 right-0 z-30 ml-glass-elevated rounded-xl p-2.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-1.5 px-1">
                  <span>Recent Searches</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchHistory([]);
                      setShowHistory(false);
                    }}
                    className="text-[var(--accent-primary)] hover:underline font-semibold"
                  >
                    Clear
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {searchHistory.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSearchQuery(item);
                        handleSearch(item);
                      }}
                      className="px-2.5 py-1 rounded-lg ml-glass-chip text-xs text-[var(--text-primary)]"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void refreshRecommendationsOnly()}
            disabled={isRefreshingFeed}
            className="h-11 px-3 rounded-xl ml-glass hover:border-[var(--accent-primary)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1.5 flex-shrink-0 disabled:opacity-50"
            title="Refresh Video Feed"
            aria-label="Refresh Video Feed"
          >
            <RefreshCw className={`w-4 h-4 text-[var(--accent-primary)] ${isRefreshingFeed ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">Refresh</span>
          </button>

          {onOpenWatchHistory && (
            <button
              type="button"
              onClick={onOpenWatchHistory}
              className="h-11 px-3 rounded-xl ml-glass hover:border-[var(--accent-primary)] text-[var(--text-primary)] text-xs font-bold flex items-center gap-1.5 flex-shrink-0"
              title="Watch History"
              aria-label="Watch History"
            >
              <History className="w-4 h-4 text-[var(--accent-primary)]" />
              <span className="hidden md:inline">History</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenUploadVideo}
            className="h-11 px-3.5 rounded-xl bg-[var(--accent-royal)] hover:opacity-90 text-white border border-[var(--accent-gold-border)] text-xs font-bold flex items-center gap-1.5 flex-shrink-0 shadow-sm"
            title="Publish Video"
          >
            <Upload className="w-4 h-4 text-[var(--accent-gold)]" />
            <span className="hidden sm:inline">Upload</span>
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar touch-pan-xy pb-0.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              data-testid={`category-chip-${cat.id}`}
              onClick={() => handleSelectCategory(cat)}
              className={`min-h-[36px] px-3.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                selectedCategory === cat.id
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border-transparent shadow-sm'
                  : 'ml-glass-chip text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </section>

      {/* SECTION 2: YouTube Live Horizontal Section + Dedicated View Trigger */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setIsLiveViewOpen(true)}
            className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-2 hover:text-[var(--accent-primary)] transition-colors"
          >
            <Radio className="w-4 h-4 text-red-500" />
            <span>YouTube Live</span>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          </button>

          <div className="flex items-center gap-3">
            {!youtubeConnected && currentUser?.role === 'owner' && (
              <button
                type="button"
                onClick={onOpenPlatformHub}
                className="text-xs font-semibold text-[var(--accent-gold)] hover:underline"
              >
                Connect Key
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsLiveViewOpen(true)}
              className="text-xs font-bold text-[var(--accent-primary)] hover:underline flex items-center gap-0.5"
            >
              <span>See All Live</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {liveLoading ? (
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] py-3">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
            <span>Checking live YouTube broadcasts...</span>
          </div>
        ) : liveStreams.length > 0 ? (
          <div className="flex gap-3 overflow-x-auto no-scrollbar touch-pan-xy pb-1">
            {liveStreams.map((live) => (
              <div
                key={live.id}
                onClick={() => openWatchView(live)}
                className="w-64 flex-shrink-0 cursor-pointer rounded-2xl ml-glass ml-floating-tile overflow-hidden hover:border-[var(--accent-primary)] transition-colors"
              >
                <div className="relative aspect-video bg-black">
                  {live.thumbnailUrl ? (
                    <img src={live.thumbnailUrl} alt={live.title} className="w-full h-full object-cover" />
                  ) : null}
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold">
                    LIVE
                  </span>
                  {typeof live.liveViewers === 'number' && live.liveViewers > 0 && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-mono tabular-nums">
                      {live.liveViewers.toLocaleString()} watching
                    </span>
                  )}
                </div>
                <div className="p-2.5">
                  <h3 className="text-xs font-bold text-[var(--text-primary)] line-clamp-2">
                    <TranslatableText text={live.title} showToggle={false} />
                  </h3>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1 truncate">{live.channel.title}</p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl ml-glass flex items-center justify-between gap-3 text-xs">
            <span className="text-[var(--text-secondary)]">
              {liveMessage || 'No active live YouTube broadcasts available right now.'}
            </span>
            {currentUser?.role === 'owner' && (
              <button
                type="button"
                onClick={onOpenPlatformHub}
                className="px-3 py-1.5 rounded-xl ml-glass-chip border-amber-400/35 text-[var(--accent-primary)] font-bold flex-shrink-0"
              >
                API Settings
              </button>
            )}
          </div>
        )}
      </section>

      {/* SECTION 3: Recommended Videos */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
            Recommended Videos
          </h2>
          {youtubeFeedNotice && !youtubeConnected && currentUser?.role === 'owner' && (
            <button
              type="button"
              onClick={onOpenPlatformHub}
              className="text-[11px] text-[var(--accent-gold)] font-semibold hover:underline"
            >
              Connect YouTube Key
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {topRecommended.map(renderVideoCard)}
        </div>
      </section>

      {/* SECTION 4: Video Categories Discovery */}
      <section className="ml-glass rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-2">
            <Compass className="w-4 h-4 text-[var(--accent-primary)]" />
            <span>Explore Video Channels</span>
          </h2>
          <span className="text-[11px] text-[var(--text-muted)]">Tap to filter</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => handleSelectCategory(cat)}
              className={`p-2.5 rounded-xl border text-left transition-all ${
                selectedCategory === cat.id
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border-transparent shadow-sm'
                  : 'ml-floating-tile border-amber-400/20 text-[var(--text-primary)] hover:border-amber-400/50'
              }`}
            >
              <span className="text-xs font-bold block">{cat.label}</span>
              <span className="text-[10px] opacity-75">Top {cat.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* SECTION 5: More Recommended Videos & Infinite Pagination (All Large >2 Min Videos) */}
      <section className="space-y-3">
        {moreRecommended.length > 0 && (
          <>
            <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
              More Videos to Watch
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {moreRecommended.map(renderVideoCard)}
            </div>
          </>
        )}

        <div ref={sentinelRef} className="h-10" aria-hidden="true" />
      </section>
    </div>
  );
};
