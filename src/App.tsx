import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Shield,
  Sparkles,
  Image as ImageIcon,
  Film,
  Flame,
  RefreshCw,
  Loader2,
  TrendingUp,
  Compass,
  PlaySquare,
  Youtube,
  ChevronRight,
  Bookmark,
  ArrowLeft,
  ArrowRight,
  LogIn,
  Users,
  UserPlus,
  UserCheck,
  X,
  AlertCircle,
  PlusCircle,
  Music2,
  Camera,
  Globe,
  Tv,
  BookOpen,
} from 'lucide-react';
import {
  useOfflineConnectivity,
  useMotherlandServerReady,
  isAppOnline,
  isMotherlandServerAvailable,
  getOfflinePosts,
  getOfflineShorts,
  getOfflineLongVideos,
  getOfflineStories,
  SERVER_AWAKE_EVENT,
  startSilentServerWakeup,
} from './services/offlineVideoEngine';
import { api } from './api';
import type {
  UserProfile,
  PlatformSource,
  Post,
  Story,
  ShortVideo,
  LongVideo,
  NotificationItem,
  PlatformAdapterInfo,
  ReactionType,
  ChatMessage,
  FriendRequest,
} from './types';

import { Header } from './components/Header';
import { BottomNav, NavTab } from './components/BottomNav';
import { StoriesBar } from './components/StoriesBar';
import { PostCard } from './components/PostCard';
import { VideoSection } from './components/VideoSection';
import { PersistentWatchPlayer } from './components/PersistentWatchPlayer';
import { ProfileView } from './components/ProfileView';
import { MenuView } from './components/MenuView';
import { CommentsDrawer } from './components/CommentsDrawer';
import { CreateModal, CreateEntryMode } from './components/CreateModal';
import { VideoPublishFlow } from './components/VideoPublishFlow';
import { ShortsPlayerModal } from './components/ShortsPlayerModal';
import { MessagesDrawer, MessengerTab } from './components/MessagesDrawer';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { PlatformHubModal } from './components/PlatformHubModal';
import { AuthModal } from './components/AuthModal';
import { SocialAppsHub } from './components/social-apps/SocialAppsHub';
import { MotherlandLogo } from './components/layout/MotherlandLogo';
import { YouTubeFullExperience } from './components/video/YouTubeFullExperience';
import { CallOverlay } from './components/wave/CallOverlay';
import { PullToRefresh } from './components/common/PullToRefresh';
import { SectionErrorBoundary } from './components/common/SectionErrorBoundary';
import { SearchModal } from './components/SearchModal';
import { WatchHistoryModal } from './components/WatchHistoryModal';
import { CreatorProfileModal, CreatorProfileTarget } from './components/CreatorProfileModal';
import { MotherlandLiveView } from './components/live/MotherlandLiveView';
import { ServerManagementModal } from './components/ServerManagementModal';
import { GamesHubView } from './components/games/GamesHubView';
import { BmGamesIcon } from './components/games/BmGamesIcon';
import { BooksAppView } from './components/books/BooksAppView';
import { MoviesAppView } from './components/movies/MoviesAppView';
import { MotherlandAILogo } from './components/ai/MotherlandAILogo';
import { MotherlandAIWorkspace } from './components/ai/MotherlandAIWorkspace';
import type { PlatformAppId } from './components/platforms/PlatformBrandIcons';
import { MotherlandNativeAppView } from './components/platforms/MotherlandNativeAppView';
import { BilibiliAppView } from './components/platforms/BilibiliAppView';
import { TikTokAppView } from './components/platforms/TikTokAppView';
import { InstagramAppView } from './components/platforms/InstagramAppView';
import { FacebookAppView } from './components/platforms/FacebookAppView';
import { useWebRTC } from './hooks/useWebRTC';
import {
  useBackHandler,
  useHorizontalSectionPager,
  subscribeEdgeSwipeProgress,
} from './hooks/useBackNavigation';
import { useRealtime, RealtimeEvent } from './hooks/useRealtime';
import {
  filterUnsuppressed,
  getSectionExcludeIdsSet,
  isIdInExclusionSet,
  isLongDurationSeconds,
  markShortsConsumed,
  recordShownFeedIds,
  rotateSessionSeed,
  setWatchSuppressionUserId,
  WATCH_SUPPRESSED_EVENT,
} from './services/watchSuppression';
import {
  setFeedIntelUserId,
  recordFeedSignal,
  setFollowedCreatorsForFeed,
} from './services/feedIntelligence';
import { parseGoogleOAuthHashRedirect } from './services/youtubeAuthService';
import { setTranslationPrefs } from './services/translationService';
import { TranslatableText } from './components/common/ExpandableTranslatableText';
import { playNotificationChime, playMessageChime } from './utils/motherlandSoundEngine';
import { parseMotherlandDeepLink } from './utils/videoShareLinks';
import { interleaveStrictFivePlatforms } from './services/platformOrder';
import { isInlineVideoActive, getActiveInlineVideoIds } from './utils/youtubePlayerBridge';
import { pauseAllFeedAutoplay, setAutoplaySuspended } from './utils/feedAutoplayCoordinator';
import { HomeShortsCarousel } from './components/HomeShortsCarousel';
import { HomeLiveCarousel } from './components/HomeLiveCarousel';
import {
  FIREBASE_AUTH_SESSION_EVENT,
  useFirebase,
} from './contexts/FirebaseContext';
import {
  BROKEN_VIDEO_DETECTED_EVENT,
  BrokenVideoDetail,
  filterPlayableVideos,
  matchesBrokenVideoDetail,
} from './services/brokenVideoGuard';
import {
  hydrateSupportState,
  SUPPORT_CHANGED_EVENT,
  syncFollowedCreatorsIntoSupportState,
} from './services/supportState';
import {
  subscribeUserCountryChange,
  syncDetectedCountryIfUnset,
} from './services/countryCatalog';
import { serverlessAuthProcessor } from './services/motherland/serverlessAuthProcessor';
import { SupportButton } from './components/common/SupportButton';
import {
  setActiveFocusSection,
  type AppFocusSection,
} from './utils/sectionFocusCoordinator';
import {
  applyDisplayPaletteToDocument,
  loadDisplayColorPrefs,
  resolveDisplayPaletteAtTime,
  saveDisplayColorPrefs,
  subscribeDisplayColorPrefs,
  type DisplayColorPreferences,
} from './services/theme/unifiedColorSystem';

const LEGACY_FEED_CACHE_KEY = 'motherland_instant_cache_v1';
const BOOT_SNAPSHOT_KEY = 'motherland_boot_snapshot_v3';
const LAST_USER_HINT_KEY = 'motherland_last_user_hint';
const HOME_PAGE_SIZE = 18;

interface BootSnapshotData {
  savedAt: number;
  userId?: string | null;
  posts?: Post[];
  stories?: Story[];
  shorts?: ShortVideo[];
  longVideos?: LongVideo[];
  liveStreams?: LongVideo[];
  socialCreators?: Array<{
    id: string;
    displayName: string;
    username: string;
    avatar: string;
    source: PlatformSource;
    followersCount?: number;
  }>;
}

function readBootSnapshot(): BootSnapshotData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BOOT_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BootSnapshotData;
    if (!parsed || typeof parsed !== 'object') return null;
    // Expire boot snapshot cleanly after 48h
    if (parsed.savedAt && Date.now() - Number(parsed.savedAt) > 48 * 60 * 60 * 1000) {
      return null;
    }
    const cachedUser = api.getCachedUser();
    if (parsed.userId && cachedUser?.id && parsed.userId !== cachedUser.id) {
      return null;
    }
    const bootPosts = Array.isArray(parsed.posts) ? filterPlayableVideos(parsed.posts) : [];
    return {
      ...parsed,
      posts: bootPosts,
      stories: Array.isArray(parsed.stories) ? filterPlayableVideos(parsed.stories) : [],
      shorts: Array.isArray(parsed.shorts) ? filterPlayableVideos(parsed.shorts) : [],
      longVideos: Array.isArray(parsed.longVideos) ? filterPlayableVideos(parsed.longVideos) : [],
      liveStreams: Array.isArray(parsed.liveStreams) ? filterPlayableVideos(parsed.liveStreams) : [],
    };
  } catch {
    return null;
  }
}

function compactText(val: unknown, maxLen: number): string {
  const s = typeof val === 'string' ? val : '';
  if (!s) return '';
  if (s.startsWith('data:') && s.length > 4096) return '';
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function compactUrlForBoot(val: unknown): string {
  const s = typeof val === 'string' ? val : '';
  if (!s) return '';
  // Never store giant base64 media payloads inside boot localStorage snapshot
  if (s.startsWith('data:') && s.length > 4096) return '';
  return s;
}

function writeBootSnapshot(snap: BootSnapshotData): void {
  if (typeof window === 'undefined') return;
  try {
    const compactPosts: Post[] = (snap.posts || []).slice(0, 60).map((p) => ({
      ...p,
      content: compactText(p.content, 240),
      mediaUrl: compactUrlForBoot(p.mediaUrl) || undefined,
      thumbnailUrl: compactUrlForBoot(p.thumbnailUrl) || undefined,
      images: Array.isArray(p.images)
        ? p.images.slice(0, 4).map(compactUrlForBoot).filter(Boolean)
        : undefined,
      author: {
        ...p.author,
        avatar: compactUrlForBoot(p.author?.avatar),
      },
      comments: undefined,
    }));

    const compactShorts: ShortVideo[] = (snap.shorts || []).slice(0, 60).map((s) => ({
      ...s,
      title: compactText(s.title, 140),
      caption: compactText(s.caption, 140),
      thumbnailUrl: compactUrlForBoot(s.thumbnailUrl),
      videoUrl: compactUrlForBoot(s.videoUrl),
      creator: {
        ...s.creator,
        avatar: compactUrlForBoot(s.creator?.avatar),
      },
    }));

    const compactLongVideos: LongVideo[] = (snap.longVideos || []).slice(0, 40).map((v) => ({
      ...v,
      title: compactText(v.title, 140),
      description: compactText(v.description, 160),
      thumbnailUrl: compactUrlForBoot(v.thumbnailUrl),
      videoUrl: v.videoUrl ? compactUrlForBoot(v.videoUrl) || undefined : undefined,
      channel: {
        ...v.channel,
        avatar: compactUrlForBoot(v.channel?.avatar),
      },
    }));

    const compactStories: Story[] = (snap.stories || []).slice(0, 30).map((st) => ({
      ...st,
      mediaUrl: compactUrlForBoot(st.mediaUrl),
      userAvatar: compactUrlForBoot(st.userAvatar),
    }));

    const compactLive: LongVideo[] = (snap.liveStreams || []).slice(0, 18).map((v) => ({
      ...v,
      title: compactText(v.title, 120),
      description: '',
      thumbnailUrl: compactUrlForBoot(v.thumbnailUrl),
      channel: {
        ...v.channel,
        avatar: compactUrlForBoot(v.channel?.avatar),
      },
    }));

    const compactCreators = (snap.socialCreators || []).slice(0, 28).map((c) => ({
      ...c,
      avatar: compactUrlForBoot(c.avatar),
    }));

    const compact: BootSnapshotData = {
      savedAt: Date.now(),
      userId: snap.userId || null,
      posts: compactPosts,
      stories: compactStories,
      shorts: compactShorts,
      longVideos: compactLongVideos,
      liveStreams: compactLive,
      socialCreators: compactCreators,
    };
    try {
      localStorage.removeItem(LEGACY_FEED_CACHE_KEY);
    } catch {
      // ignore
    }
    const serialized = JSON.stringify(compact);
    if (serialized.length > 420_000) {
      throw new Error('Boot snapshot exceeds compact budget');
    }
    localStorage.setItem(BOOT_SNAPSHOT_KEY, serialized);
  } catch {
    // Fallback smaller compact slice if device localStorage quota is tight
    try {
      const tiny: BootSnapshotData = {
        savedAt: Date.now(),
        userId: snap.userId || null,
        posts: (snap.posts || []).slice(0, 18).map((p) => ({
          ...p,
          content: compactText(p.content, 120),
          mediaUrl: compactUrlForBoot(p.mediaUrl) || undefined,
          thumbnailUrl: compactUrlForBoot(p.thumbnailUrl) || undefined,
          author: {
            ...p.author,
            avatar: compactUrlForBoot(p.author?.avatar),
          },
          images: undefined,
          comments: undefined,
        })),
        stories: (snap.stories || []).slice(0, 12).map((st) => ({
          ...st,
          mediaUrl: compactUrlForBoot(st.mediaUrl),
          userAvatar: compactUrlForBoot(st.userAvatar),
        })),
        shorts: (snap.shorts || []).slice(0, 18).map((s) => ({
          ...s,
          title: compactText(s.title, 100),
          caption: '',
          thumbnailUrl: compactUrlForBoot(s.thumbnailUrl),
          videoUrl: compactUrlForBoot(s.videoUrl),
          creator: { ...s.creator, avatar: compactUrlForBoot(s.creator?.avatar) },
        })),
        longVideos: (snap.longVideos || []).slice(0, 14).map((v) => ({
          ...v,
          title: compactText(v.title, 100),
          description: '',
          thumbnailUrl: compactUrlForBoot(v.thumbnailUrl),
          videoUrl: undefined,
          channel: { ...v.channel, avatar: compactUrlForBoot(v.channel?.avatar) },
        })),
        liveStreams: [],
        socialCreators: [],
      };
      localStorage.setItem(BOOT_SNAPSHOT_KEY, JSON.stringify(tiny));
    } catch {
      // ignore quota limits
    }
  }
}

function isEligibleShortVideo(short: ShortVideo): boolean {
  if (typeof short.durationSeconds === 'number') {
    return short.durationSeconds > 0 && short.durationSeconds <= 180;
  }
  return short.source !== 'youtube';
}

export default function App() {
  const { syncPostToCloud, signOutFirebase } = useFirebase();
  // Navigation & Theme
  const [activeNav, setActiveNav] = useState<NavTab>('home');
  const prevNavBeforeAIRef = useRef<NavTab>('home');
  const isAIOpen = activeNav === 'ai';
  const [feedFilter, setFeedFilter] = useState<'all' | 'for_you' | 'motherland' | 'saved'>('all');
  const [displayColorPrefs, setDisplayColorPrefs] = useState<DisplayColorPreferences>(() =>
    loadDisplayColorPrefs()
  );
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const initial = resolveDisplayPaletteAtTime(loadDisplayColorPrefs(), Date.now());
    return initial.tokens.isDark ? 'dark' : 'light';
  });

  useEffect(() => {
    return subscribeDisplayColorPrefs((prefs) => {
      setDisplayColorPrefs(prefs);
    });
  }, []);

  useEffect(() => {
    const applyTick = () => {
      const resolved = resolveDisplayPaletteAtTime(displayColorPrefs, Date.now());
      applyDisplayPaletteToDocument(resolved, displayColorPrefs);
      const nextTheme: 'dark' | 'light' = resolved.tokens.isDark ? 'dark' : 'light';
      setTheme((prev) => (prev === nextTheme ? prev : nextTheme));
    };

    applyTick();
    if (displayColorPrefs.mode !== 'auto') return;

    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      applyTick();
    }, 2500);

    const onVisibilityChange = () => {
      if (!document.hidden) applyTick();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [displayColorPrefs]);

  const toggleTheme = () => {
    const nextIsDark = theme !== 'dark';
    const nextThemeId = nextIsDark ? 'smoked-obsidian' : 'crystal-frost';
    const saved = saveDisplayColorPrefs({
      mode: 'manual',
      manualThemeId: nextThemeId,
    });
    setDisplayColorPrefs(saved);
  };

  const initialSnapRef = useRef<BootSnapshotData | null>(null);
  if (initialSnapRef.current === null) {
    initialSnapRef.current = readBootSnapshot() || { savedAt: 0 };
  }
  const bootSnap = initialSnapRef.current;

  // Core Data (user session & Home feed restored instantaneously on Frame 0, feeds refreshed silently in background)
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => api.getCachedUser());
  const [authToken, setAuthToken] = useState<string>(() => api.getToken() || '');
  const { isOnline } = useOfflineConnectivity();
  const isMotherlandReady = useMotherlandServerReady();
  const wasOfflineRef = useRef<boolean>(!isOnline);
  const [posts, setPosts] = useState<Post[]>(() =>
    Array.isArray(bootSnap.posts) ? bootSnap.posts : []
  );
  const [stories, setStories] = useState<Story[]>(() =>
    Array.isArray(bootSnap.stories) ? bootSnap.stories : []
  );
  const [shorts, setShorts] = useState<ShortVideo[]>(() =>
    Array.isArray(bootSnap.shorts) ? bootSnap.shorts.filter(isEligibleShortVideo) : []
  );
  const [shortsPage, setShortsPage] = useState(1);
  const [shortsNextPageToken, setShortsNextPageToken] = useState<string | null>(null);
  const [shortsHasMore, setShortsHasMore] = useState(true);
  const [shortsExhaustedNotice, setShortsExhaustedNotice] = useState('');
  const [isLoadingMoreShorts, setIsLoadingMoreShorts] = useState(false);

  const [longVideos, setLongVideos] = useState<LongVideo[]>(() =>
    Array.isArray(bootSnap.longVideos) ? bootSnap.longVideos : []
  );
  const [liveStreams, setLiveStreams] = useState<LongVideo[]>(() =>
    Array.isArray(bootSnap.liveStreams) ? bootSnap.liveStreams : []
  );
  const [isLoadingHomeLive, setIsLoadingHomeLive] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [adapters, setAdapters] = useState<PlatformAdapterInfo[]>([]);
  const [youtubeStatus, setYoutubeStatus] = useState<any>({ configured: false });

  // Realtime & Section Refresh Signals
  const [friendsRefreshSignal, setFriendsRefreshSignal] = useState(0);
  const [videoRefreshSignal, setVideoRefreshSignal] = useState(0);
  const [ytRefreshSignal, setYtRefreshSignal] = useState(0);
  const [messagesRealtimeSignal, setMessagesRealtimeSignal] = useState(0);
  const [incomingRealtimeMessage, setIncomingRealtimeMessage] = useState<{
    conversationId: string;
    message: ChatMessage;
  } | null>(null);
  const [onlineUsersMap, setOnlineUsersMap] = useState<Record<string, boolean>>({});
  const [typingMap, setTypingMap] = useState<
    Record<string, { userId: string; userName: string; expiresAt: number }>
  >({});
  const [chatTargetUserId, setChatTargetUserId] = useState<string | null>(null);
  const handleCallSignalRef = useRef<(payload: Record<string, any>) => void>(() => {});
  const currentUserRef = useRef<UserProfile | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const activeCallPhaseRef = useRef<string>('idle');
  currentUserRef.current = currentUser;
  const spyEventListenersRef = useRef<Set<(evt: RealtimeEvent) => void>>(new Set());
  const subscribeSpyEvents = useCallback((listener: (evt: RealtimeEvent) => void) => {
    spyEventListenersRef.current.add(listener);
    return () => {
      spyEventListenersRef.current.delete(listener);
    };
  }, []);

  // Loading States (Never block initial render with a slow splash wall)
  const [isLoadingFeed, setIsLoadingFeed] = useState(false);
  const [isFetchingInitialPosts, setIsFetchingInitialPosts] = useState(
    () => !(Array.isArray(bootSnap.posts) && bootSnap.posts.length > 0)
  );
  const [isLoadingHomePosts, setIsLoadingHomePosts] = useState(false);
  const [isLoadingHomeShorts, setIsLoadingHomeShorts] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [homeFeedPage, setHomeFeedPage] = useState(1);
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState(true);
  const [homeFeedError, setHomeFeedError] = useState('');
  const [homeShortsError, setHomeShortsError] = useState('');
  const [peopleDiscovery, setPeopleDiscovery] = useState<{
    suggested: UserProfile[];
    pendingRequests: FriendRequest[];
    loaded: boolean;
  }>({ suggested: [], pendingRequests: [], loaded: false });
  const [socialCreators, setSocialCreators] = useState<
    Array<{
      id: string;
      displayName: string;
      username: string;
      avatar: string;
      source: PlatformSource;
      followersCount?: number;
    }>
  >(() => (Array.isArray(bootSnap.socialCreators) ? bootSnap.socialCreators : []));
  const [followedSocialCreators, setFollowedSocialCreators] = useState<Record<string, boolean>>({});
  const [sentRequestIds, setSentRequestIds] = useState<Record<string, boolean>>({});
  const [expiredSessionHint, setExpiredSessionHint] = useState<{
    displayName?: string;
    username?: string;
    avatar?: string;
  } | null>(null);
  const lastAutoRefreshRef = useRef<number>(Date.now());
  const homeSentinelRef = useRef<HTMLDivElement | null>(null);
  const homeYtCursorRef = useRef<string>('');
  const homePostsAbortRef = useRef<AbortController | null>(null);
  const homeMorePostsAbortRef = useRef<AbortController | null>(null);
  const homePostsReqSeqRef = useRef<number>(0);
  const shortsAbortRef = useRef<AbortController | null>(null);
  const shortsMoreAbortRef = useRef<AbortController | null>(null);
  const shortsReqSeqRef = useRef<number>(0);
  const longVideosAbortRef = useRef<AbortController | null>(null);
  const longVideosReqSeqRef = useRef<number>(0);
  const isLoadingMorePostsRef = useRef<boolean>(false);
  const homeEmptyScrollRetryRef = useRef<number>(0);
  const isLoadingMoreShortsRef = useRef<boolean>(false);
  const isBootstrappingRef = useRef<boolean>(false);
  const sessionExpiredPromptedRef = useRef(false);
  const savedScrollRef = useRef<number>(0);
  const savedHomeScrollRef = useRef<number>(0);
  const activeNavRef = useRef<NavTab>(activeNav);
  activeNavRef.current = activeNav;
  const feedFilterRef = useRef<'all' | 'for_you' | 'motherland' | 'saved'>(feedFilter);
  feedFilterRef.current = feedFilter;
  const postsRef = useRef<Post[]>(posts);
  postsRef.current = posts;
  const shortsRef = useRef<ShortVideo[]>(shorts);
  shortsRef.current = shorts;
  const longVideosRef = useRef<LongVideo[]>(longVideos);
  longVideosRef.current = longVideos;
  const homeFeedPageRef = useRef<number>(homeFeedPage);
  homeFeedPageRef.current = homeFeedPage;
  const hasMorePostsRef = useRef<boolean>(hasMorePosts);
  hasMorePostsRef.current = hasMorePosts;
  const homeFeedCacheRef = useRef<
    Record<
      'all' | 'for_you' | 'motherland' | 'saved',
      { posts: Post[]; page: number; hasMore: boolean; ytCursor: string; loadedOnce: boolean }
    >
  >({
    all: {
      posts: Array.isArray(bootSnap.posts) ? bootSnap.posts : [],
      page: 1,
      hasMore: true,
      ytCursor: '',
      loadedOnce: Boolean(Array.isArray(bootSnap.posts) && bootSnap.posts.length > 0),
    },
    for_you: { posts: [], page: 1, hasMore: true, ytCursor: '', loadedOnce: false },
    motherland: { posts: [], page: 1, hasMore: true, ytCursor: '', loadedOnce: false },
    saved: { posts: [], page: 1, hasMore: false, ytCursor: '', loadedOnce: false },
  });

  // Persistent Long-Form Watch Player State
  const [activeWatchVideo, setActiveWatchVideo] = useState<LongVideo | null>(null);
  const [upNextWatchVideo, setUpNextWatchVideo] = useState<LongVideo | null>(null);
  const [isWatchMinimized, setIsWatchMinimized] = useState(false);
  const [watchAnchorElement, setWatchAnchorElement] = useState<HTMLDivElement | null>(null);

  // Modals & Drawers
  const [createModalState, setCreateModalState] = useState<{
    isOpen: boolean;
    initialMode: CreateEntryMode;
  }>({ isOpen: false, initialMode: 'menu' });

  const [videoPublishState, setVideoPublishState] = useState<{
    isOpen: boolean;
    initialDestination: 'select' | 'motherland' | 'youtube';
  }>({ isOpen: false, initialDestination: 'select' });

  const [shortsPlayerState, setShortsPlayerState] = useState<{
    isOpen: boolean;
    list: ShortVideo[];
    initialIndex: number;
  }>({ isOpen: false, list: [], initialIndex: 0 });

  const [isMessagesOpen, setIsMessagesOpen] = useState(false);
  const [messagesInitialTab, setMessagesInitialTab] = useState<MessengerTab>('chats');
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isPlatformHubOpen, setIsPlatformHubOpen] = useState(false);
  const [isSocialAppsOpen, setIsSocialAppsOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isWatchHistoryOpen, setIsWatchHistoryOpen] = useState(false);
  const [isServerModalOpen, setIsServerModalOpen] = useState(false);
  const [creatorTarget, setCreatorTarget] = useState<CreatorProfileTarget | null>(null);
  const [commentsDrawerState, setCommentsDrawerState] = useState<{
    isOpen: boolean;
    postId?: string;
    youtubeVideoId?: string;
    source?: PlatformSource;
    externalUrl?: string;
    originalUrl?: string;
    title?: string;
    creatorId?: string;
    creatorName?: string;
    creatorUsername?: string;
    creatorAvatar?: string;
    mediaType?: 'image' | 'video' | 'none' | 'text';
    videoUrl?: string;
    thumbnailUrl?: string;
    startTime?: number;
    hasLiveTopStage?: boolean;
  }>({ isOpen: false });

  // Edge swipe back indicator
  const [edgeSwipePx, setEdgeSwipePx] = useState(0);
  useEffect(() => {
    return subscribeEdgeSwipeProgress(setEdgeSwipePx);
  }, []);

  // Track Home scroll position continuously while Home is visible & not in full-screen player
  useEffect(() => {
    if (activeNav !== 'home' || shortsPlayerState.isOpen) return;
    const onScroll = () => {
      savedHomeScrollRef.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [activeNav, shortsPlayerState.isOpen]);

  const navigateToHomeRef = useRef<
    (options?: { scrollMode?: 'restore' | 'top'; forceRefresh?: boolean }) => void
  >(() => {});

  // Sub-tab back navigation (Friends / Video / Menu / Profile / YouTube -> Home)
  useBackHandler(
    'app-youtube-tab',
    activeNav === 'youtube',
    () => navigateToHomeRef.current({ scrollMode: 'restore' }),
    12
  );
  useBackHandler(
    'app-sub-tab',
    activeNav !== 'home' && activeNav !== 'youtube',
    () => navigateToHomeRef.current({ scrollMode: 'restore' }),
    10
  );

  // Helper to prompt auth for guests when attempting authenticated actions
  const requireSignedIn = useCallback((): boolean => {
    if (!currentUser) {
      setIsAuthOpen(true);
      return false;
    }
    return true;
  }, [currentUser]);

  const refreshUnreadMessages = useCallback(async () => {
    if (!api.getToken() && !currentUserRef.current) {
      setUnreadMessagesCount(0);
      return;
    }
    try {
      const data = await api.getConversations();
      setUnreadMessagesCount(data.totalUnread || 0);
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!api.getToken() && !currentUserRef.current) {
      setNotifications([]);
      return;
    }
    try {
      const notifData = await api.getNotifications();
      const items = notifData.notifications || [];
      items.forEach((n) => seenNotifIdsRef.current.add(n.id));
      setNotifications(items);
    } catch (err) {
      console.error('Refresh notifications error:', err);
    }
  }, []);

  useEffect(() => {
    const onLocalNotifAdded = (evt: Event) => {
      const incoming = (evt as CustomEvent<NotificationItem>).detail;
      if (!incoming?.id) return;
      const alreadySeen = seenNotifIdsRef.current.has(incoming.id);
      seenNotifIdsRef.current.add(incoming.id);
      setNotifications((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });
      if (!alreadySeen && activeCallPhaseRef.current !== 'connected') {
        void playNotificationChime();
      }
    };
    window.addEventListener('ml:notification-added', onLocalNotifAdded);
    return () => window.removeEventListener('ml:notification-added', onLocalNotifAdded);
  }, []);

  // Live WebSocket subscription
  const handleRealtimeEvent = useCallback(
    (evt: RealtimeEvent) => {
      if (evt.type === 'chat:message' && evt.message && evt.conversationId) {
        setIncomingRealtimeMessage({
          conversationId: evt.conversationId,
          message: evt.message,
        });
        setMessagesRealtimeSignal((s) => s + 1);
        refreshUnreadMessages();
        const me = currentUserRef.current;
        if (
          me &&
          evt.message.senderId !== me.id &&
          me.notificationPrefs?.messages !== false &&
          activeCallPhaseRef.current === 'idle'
        ) {
          playMessageChime();
        }
      } else if (
        evt.type === 'chat:read' ||
        evt.type === 'chat:message_update' ||
        evt.type === 'chat:message_delete' ||
        evt.type === 'conv:update' ||
        evt.type === 'meta:messenger:message'
      ) {
        setMessagesRealtimeSignal((s) => s + 1);
        refreshUnreadMessages();
      } else if (evt.type === 'chat:typing' && evt.conversationId && evt.userId) {
        const convId = String(evt.conversationId);
        if (evt.isTyping) {
          setTypingMap((prev) => ({
            ...prev,
            [convId]: {
              userId: String(evt.userId),
              userName: String(evt.userName || 'Someone'),
              expiresAt: Date.now() + 3500,
            },
          }));
        } else {
          setTypingMap((prev) => {
            if (!prev[convId]) return prev;
            const next = { ...prev };
            delete next[convId];
            return next;
          });
        }
      } else if (evt.type === 'call:signal') {
        handleCallSignalRef.current(evt);
      } else if (evt.type === 'friend:update') {
        setFriendsRefreshSignal((s) => s + 1);
        refreshNotifications();
        void refreshPeopleDiscovery();
        api.getCurrentUser().then((r) => {
          if (r.user) setCurrentUser(r.user);
        }).catch(() => {});
      } else if (evt.type === 'notification:new' && evt.notification) {
        const incomingId = String(evt.notification.id || '');
        const alreadySeen = incomingId ? seenNotifIdsRef.current.has(incomingId) : false;
        if (incomingId) seenNotifIdsRef.current.add(incomingId);
        setNotifications((prev) => {
          if (prev.some((n) => n.id === evt.notification.id)) return prev;
          return [evt.notification, ...prev];
        });
        if (!alreadySeen && activeCallPhaseRef.current !== 'connected') {
          void playNotificationChime();
        }
      } else if (evt.type === 'presence:update' && evt.userId) {
        setOnlineUsersMap((prev) => ({
          ...prev,
          [evt.userId]: Boolean(evt.isOnline),
        }));
      } else if (
        typeof evt.type === 'string' &&
        (evt.type.startsWith('spy:') ||
          evt.type.startsWith('world:') ||
          evt.type.startsWith('gamehub:') ||
          evt.type.startsWith('voice:'))
      ) {
        spyEventListenersRef.current.forEach((cb) => cb(evt));
      }
    },
    [refreshUnreadMessages, refreshNotifications]
  );

  const { sendEvent: sendWsEvent } = useRealtime(
    currentUser ? (authToken || '__cookie__') : '',
    handleRealtimeEvent
  );

  const {
    call: activeCall,
    localStream,
    remoteStream,
    startCall,
    acceptIncomingCall,
    declineIncomingCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchCamera,
    switchToAudioOnly,
    handleCallSignal,
  } = useWebRTC({
    currentUser,
    sendWsEvent,
    onCallEnded: () => setMessagesRealtimeSignal((s) => s + 1),
  });
  handleCallSignalRef.current = handleCallSignal;
  activeCallPhaseRef.current = activeCall?.phase || 'idle';

  // Deep-link resolver for MOTHERLAND-native shared URLs (/video/:id, /shorts/:id, /post/:id)
  const resolveAndOpenDeepLink = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const parsed = parseMotherlandDeepLink(window.location.pathname, window.location.search);
    if (!parsed) return;
    try {
      const resolved = await api.resolveSharedLink(parsed.id, parsed.kind);
      if (!resolved.found) return;
      if (resolved.kind === 'short' && resolved.short) {
        const targetShort = resolved.short;
        setShortsPlayerState((prev) => {
          const others = prev.list.filter(
            (s) => s.id !== targetShort.id && (!targetShort.youtubeId || s.youtubeId !== targetShort.youtubeId)
          );
          return {
            isOpen: true,
            list: [targetShort, ...others],
            initialIndex: 0,
          };
        });
      } else if (resolved.kind === 'long' && resolved.video) {
        setActiveWatchVideo(resolved.video);
        setIsWatchMinimized(false);
        setActiveNav('video');
      } else if (resolved.kind === 'post' && resolved.post) {
        const sharedPost = resolved.post;
        setPosts((prev) => {
          const rest = prev.filter((p) => p.id !== sharedPost.id);
          return [sharedPost, ...rest];
        });
        setActiveNav('home');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch {
      // Ignore invalid deep link silently
    }
  }, []);

  // Initial Data Bootstrap (runs in parallel with OAuth hash completion, zero startup splash block)
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_FEED_CACHE_KEY);
    } catch {
      // ignore
    }
    parseGoogleOAuthHashRedirect()
      .then((gAuth) => {
        if (gAuth) {
          void bootstrapApp();
        }
      })
      .catch(() => {});

    // Pre-hydrate IndexedDB offline vault on startup only when offline
    if (
      !isAppOnline() &&
      (postsRef.current.length === 0 ||
        shortsRef.current.length === 0 ||
        longVideosRef.current.length === 0)
    ) {
      void Promise.all([
        getOfflinePosts(),
        getOfflineShorts(),
        getOfflineLongVideos(),
        getOfflineStories(),
      ]).then(([offPosts, offShorts, offLong, offStories]) => {
        if (postsRef.current.length === 0 && offPosts.length > 0) {
          setPosts(offPosts);
          setIsFetchingInitialPosts(false);
        }
        if (shortsRef.current.length === 0 && offShorts.length > 0) {
          setShorts(offShorts);
        }
        if (longVideosRef.current.length === 0 && offLong.length > 0) {
          setLongVideos(offLong);
        }
        if (offStories.length > 0) {
          setStories((prev) => (prev.length === 0 ? offStories : prev));
        }
      });
    }

    serverlessAuthProcessor.purgeOwnerAccountsFromBrowser();
    void api
      .getUsersSummary()
      .then((summary) => {
        syncDetectedCountryIfUnset(summary?.detectedCountry);
      })
      .catch(() => {
        syncDetectedCountryIfUnset();
      });
    void bootstrapApp();
    void resolveAndOpenDeepLink();

    const onFirebaseAuthSession = (evt: Event) => {
      const custom = evt as CustomEvent<{ user?: UserProfile }>;
      if (custom.detail?.user) {
        handleAuthSuccess(custom.detail.user);
      }
    };
    window.addEventListener(FIREBASE_AUTH_SESSION_EVENT, onFirebaseAuthSession);

    // Silent background re-hydration once MOTHERLAND Social Media backend becomes ready
    // NEVER abort the active initial standalone Home/Shorts/Video fetch during boot
    const onServerAwake = () => {
      void api
        .getCurrentUser()
        .then((res) => {
          if (res?.user) {
            setCurrentUser(res.user);
            void syncFollowedCreatorsState();
            void refreshPeopleDiscovery(res.user);
          } else {
            void refreshPeopleDiscovery();
          }
        })
        .catch(() => {});
      void refreshNotifications();
      void refreshUnreadMessages();
      void api
        .getPlatformAdapters()
        .then((res) => {
          if (Array.isArray(res?.adapters)) setAdapters(res.adapters);
        })
        .catch(() => {});

      const hasAllFiveFeedPlatforms = (items: Array<{ source?: string }>) => {
        const srcs = new Set(items.map((x) => x?.source).filter(Boolean));
        return (
          srcs.has('youtube') &&
          srcs.has('bilibili') &&
          srcs.has('tiktok') &&
          srcs.has('instagram') &&
          srcs.has('facebook')
        );
      };

      if (feedFilterRef.current === 'motherland' || feedFilterRef.current === 'saved') {
        void loadPosts(feedFilterRef.current, true, { preserveExisting: true, silent: true });
      } else if (postsRef.current.length > 0 && !hasAllFiveFeedPlatforms(postsRef.current)) {
        // Initial boot happened before backend woke up (e.g. YouTube + TikTok fallback only): upgrade cleanly to all 5 platforms + MOTHERLAND
        void loadPosts(feedFilterRef.current, true, { preserveExisting: false, silent: true });
      } else if (!isBootstrappingRef.current && postsRef.current.length > 0) {
        // Gently merge fresh MOTHERLAND posts into active Home feed without aborting standalone content
        void api
          .getPosts('motherland', 'all', 1, 6)
          .then((mlData) => {
            const incomingMl = dedupeHomePosts(mlData?.posts || []);
            if (incomingMl.length === 0) return;
            setPosts((prev) => {
              const seen = new Set(prev.map((p) => p.externalId || p.id));
              const freshMl = incomingMl.filter((p) => !seen.has(p.externalId || p.id));
              if (freshMl.length === 0) return prev;
              const merged = [...prev];
              freshMl.forEach((mlPost, idx) => {
                const insertPos = Math.min(merged.length, 4 + idx * 7);
                merged.splice(insertPos, 0, mlPost);
              });
              return merged;
            });
          })
          .catch(() => {});
      }

      if (
        (activeNavRef.current === 'home' || activeNavRef.current === 'shorts') &&
        (shortsRef.current.length === 0 || !hasAllFiveFeedPlatforms(shortsRef.current))
      ) {
        void refreshHomeShorts({ preserveExisting: true });
      }
      if (longVideosRef.current.length === 0 || !hasAllFiveFeedPlatforms(longVideosRef.current)) {
        setVideoRefreshSignal((s) => s + 1);
      }
    };
    window.addEventListener(SERVER_AWAKE_EVENT, onServerAwake);

    const onPopState = () => {
      void resolveAndOpenDeepLink();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener(FIREBASE_AUTH_SESSION_EVENT, onFirebaseAuthSession);
      window.removeEventListener(SERVER_AWAKE_EVENT, onServerAwake);
      window.removeEventListener('popstate', onPopState);
    };
  }, [resolveAndOpenDeepLink]);

  useEffect(() => {
    setWatchSuppressionUserId(currentUser?.id || null);
    setFeedIntelUserId(currentUser?.id || null);
    void hydrateSupportState(Boolean(currentUser?.id));
  }, [currentUser?.id]);

  // Persist lightweight Frame-0 SWR boot snapshot so reopening later starts instantaneously like Facebook
  useEffect(() => {
    if (posts.length === 0 && shorts.length === 0 && stories.length === 0) return;
    const timer = window.setTimeout(() => {
      writeBootSnapshot({
        savedAt: Date.now(),
        userId: currentUser?.id || null,
        posts: feedFilterRef.current === 'all' ? posts : undefined,
        stories,
        shorts,
        longVideos,
        liveStreams,
        socialCreators,
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [currentUser?.id, posts, stories, shorts, longVideos, liveStreams, socialCreators]);

  // Coordinate network/decoder focus strictly onto whichever section the user is viewing
  useEffect(() => {
    let section: AppFocusSection = 'other';
    if (shortsPlayerState.isOpen) {
      section = 'shorts';
    } else if (
      activeNav === 'home' ||
      activeNav === 'shorts' ||
      activeNav === 'books' ||
      activeNav === 'movies' ||
      activeNav === 'video' ||
      activeNav === 'menu'
    ) {
      section = activeNav;
    }
    setActiveFocusSection(section);
  }, [activeNav, shortsPlayerState.isOpen]);

  // Pause all Home feed inline videos & muted Shorts previews whenever navigating away or opening full-screen/overlay modals
  useEffect(() => {
    const anyOverlayBlocking =
      shortsPlayerState.isOpen ||
      Boolean(activeWatchVideo && !isWatchMinimized) ||
      isSearchOpen ||
      isMessagesOpen ||
      isNotificationsOpen ||
      isPlatformHubOpen ||
      isAuthOpen ||
      isSocialAppsOpen ||
      isWatchHistoryOpen ||
      Boolean(creatorTarget) ||
      isServerModalOpen ||
      createModalState.isOpen ||
      videoPublishState.isOpen ||
      commentsDrawerState.isOpen ||
      activeNav === 'ai';
    setAutoplaySuspended(activeNav !== 'home' || anyOverlayBlocking);
  }, [
    activeNav,
    shortsPlayerState.isOpen,
    activeWatchVideo,
    isWatchMinimized,
    isSearchOpen,
    isMessagesOpen,
    isNotificationsOpen,
    isPlatformHubOpen,
    isAuthOpen,
    isSocialAppsOpen,
    isWatchHistoryOpen,
    creatorTarget,
    isServerModalOpen,
    createModalState.isOpen,
    videoPublishState.isOpen,
    commentsDrawerState.isOpen,
  ]);

  // Live permanent watched suppression + broken-video quarantine pruning across all feeds & caches
  useEffect(() => {
    const onSuppressed = () => {
      setPosts((prev) => {
        const next = prev.filter(
          (p) => isInlineVideoActive(p.id, p.externalId) || filterUnsuppressed([p], true).length > 0
        );
        homeFeedCacheRef.current[feedFilterRef.current] = {
          ...homeFeedCacheRef.current[feedFilterRef.current],
          posts: next,
        };
        return next;
      });
      setShorts((prev) =>
        shortsPlayerState.isOpen ? prev : filterUnsuppressed(prev).filter(isEligibleShortVideo)
      );
      setLongVideos((prev) =>
        prev.filter(
          (v) =>
            (activeWatchVideo &&
              (v.id === activeWatchVideo.id ||
                (v.youtubeId && v.youtubeId === activeWatchVideo.youtubeId))) ||
            filterUnsuppressed([v]).length > 0
        )
      );
    };
    const onBroken = (event: Event) => {
      const detail = (event as CustomEvent<BrokenVideoDetail>).detail;
      if (!detail) return;
      (['all', 'for_you', 'motherland', 'saved'] as const).forEach((tab) => {
        const cached = homeFeedCacheRef.current[tab];
        if (cached?.posts?.length) {
          homeFeedCacheRef.current[tab] = {
            ...cached,
            posts: cached.posts.filter((p) => !matchesBrokenVideoDetail(p, detail)),
          };
        }
      });
      setPosts((prev) => prev.filter((p) => !matchesBrokenVideoDetail(p, detail)));
      setStories((prev) => prev.filter((s) => !matchesBrokenVideoDetail(s, detail)));
      setShorts((prev) => prev.filter((s) => !matchesBrokenVideoDetail(s, detail)));
      setLiveStreams((prev) => prev.filter((v) => !matchesBrokenVideoDetail(v, detail)));
      setLongVideos((prev) => prev.filter((v) => !matchesBrokenVideoDetail(v, detail)));
      setShortsPlayerState((st) => {
        if (!st.isOpen || st.list.length === 0) return st;
        const filteredList = st.list.filter((item) => !matchesBrokenVideoDetail(item, detail));
        if (filteredList.length === st.list.length) return st;
        return {
          ...st,
          list: filteredList,
          initialIndex: Math.min(st.initialIndex, Math.max(0, filteredList.length - 1)),
        };
      });
      if (activeWatchVideo && matchesBrokenVideoDetail(activeWatchVideo, detail)) {
        const nextPlayable = longVideosRef.current.find(
          (v) => !matchesBrokenVideoDetail(v, detail) && v.id !== activeWatchVideo.id
        );
        setActiveWatchVideo(nextPlayable || null);
      }
    };
    window.addEventListener(WATCH_SUPPRESSED_EVENT, onSuppressed);
    window.addEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    return () => {
      window.removeEventListener(WATCH_SUPPRESSED_EVENT, onSuppressed);
      window.removeEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    };
  }, [shortsPlayerState.isOpen, activeWatchVideo]);

  const refreshPeopleDiscovery = useCallback(async (userOverride?: UserProfile | null) => {
    const activeUser = userOverride !== undefined ? userOverride : currentUserRef.current;
    try {
      const socialPromise = api.getSocialMixedFeed(1, 24).catch(() => ({
        posts: [] as Post[],
        creators: [] as Array<{
          id: string;
          displayName: string;
          username: string;
          avatar: string;
          source: PlatformSource;
          bio?: string;
          followersCount?: number;
        }>,
        hasMore: false,
      }));
      let suggestedList: UserProfile[] = [];
      let pendingList: FriendRequest[] = [];

      if (isMotherlandServerAvailable()) {
        if (activeUser || api.getToken()) {
          const fr = await api.getFriendsData().catch(() => null);
          if (fr) {
            suggestedList = fr.suggested || [];
            pendingList = fr.pendingRequests || [];
          } else {
            const res = await api.searchUsers('').catch(() => ({ users: [] as UserProfile[] }));
            suggestedList = (res.users || []).filter((u) => u.id !== activeUser?.id);
          }
        } else {
          const res = await api.searchUsers('').catch(() => ({ users: [] as UserProfile[] }));
          suggestedList = res.users || [];
        }
      }

      setPeopleDiscovery({
        suggested: suggestedList,
        pendingRequests: pendingList,
        loaded: true,
      });

      const socialRes = await socialPromise;
      const existingUserIds = new Set(suggestedList.map((u) => u.id));
      if (activeUser?.id) existingUserIds.add(activeUser.id);
      const filteredCreators = (socialRes.creators || []).filter(
        (c) => Boolean(c && c.id && c.displayName && !existingUserIds.has(c.id))
      );
      setSocialCreators(filteredCreators);
    } catch {
      setPeopleDiscovery((prev) => ({ ...prev, loaded: true }));
    }
  }, []);

  const syncFollowedCreatorsState = useCallback(async () => {
    if (!api.getToken()) {
      setFollowedSocialCreators({});
      setFollowedCreatorsForFeed([]);
      return;
    }
    try {
      const res = await api.getFollowedCreators();
      const map: Record<string, boolean> = {};
      for (const c of res.creators || []) {
        if (c.username) map[`${c.source}:${c.username}`] = true;
        if (c.creatorId) map[`${c.source}:${c.creatorId}`] = true;
        if (c.displayName) map[`${c.source}:${c.displayName}`] = true;
      }
      setFollowedSocialCreators(map);
      if (Array.isArray(res.creators)) {
        syncFollowedCreatorsIntoSupportState(res.creators, true);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  const refreshCurrentUserCounts = useCallback(async () => {
    try {
      const res = await api.getCurrentUser();
      if (res.user) setCurrentUser(res.user);
    } catch {
      // ignore
    }
  }, []);

  const dedupeHomePosts = (rawList: Post[]): Post[] => {
    const crossHomeExclude = getSectionExcludeIdsSet('home', false);
    const filtered = filterPlayableVideos(filterUnsuppressed(rawList || [], true)).filter(
      (p) => !isIdInExclusionSet(crossHomeExclude, p.id, p.externalId)
    );
    const seen = new Set<string>();
    const deduped: Post[] = [];
    for (const p of filtered) {
      const extKey = p.externalId || p.id;
      if (!seen.has(p.id) && !seen.has(extKey)) {
        seen.add(p.id);
        seen.add(extKey);
        deduped.push(p);
      }
    }
    return deduped;
  };

  const commitHomeFeedResult = (
    targetFilter: 'all' | 'for_you' | 'motherland' | 'saved',
    nextPosts: Post[],
    nextHasMore: boolean,
    nextYtCursor: string,
    options?: { allowEmpty?: boolean; preserveExisting?: boolean; errorMsg?: string }
  ) => {
    const cached = homeFeedCacheRef.current[targetFilter];
    const currentVisible = feedFilterRef.current === targetFilter ? postsRef.current : cached.posts;
    const preserveExisting = options?.preserveExisting !== false;

    if (nextPosts.length > 0) {
      // Protect any inline video post currently playing/paused by the user so refresh never kills playback
      const activeIds = getActiveInlineVideoIds();
      let finalPosts = nextPosts;
      if (activeIds.size > 0 && currentVisible.length > 0) {
        const activeVisible = currentVisible.filter((p) =>
          isInlineVideoActive(p.id, p.externalId)
        );
        if (activeVisible.length > 0) {
          const nextKeySet = new Set<string>();
          nextPosts.forEach((p) => {
            nextKeySet.add(p.id);
            if (p.externalId) nextKeySet.add(p.externalId);
          });
          const missingActive = activeVisible.filter(
            (p) => !nextKeySet.has(p.id) && (!p.externalId || !nextKeySet.has(p.externalId))
          );
          if (missingActive.length > 0) {
            finalPosts = [...missingActive, ...nextPosts];
          }
        }
      }

      homeFeedCacheRef.current[targetFilter] = {
        posts: finalPosts,
        page: 1,
        hasMore: nextHasMore,
        ytCursor: nextYtCursor,
        loadedOnce: true,
      };
      recordShownFeedIds('home', finalPosts.map((p) => p.externalId || p.id));
      if (feedFilterRef.current === targetFilter) {
        homeYtCursorRef.current = nextYtCursor;
        setPosts(finalPosts);
        setHomeFeedPage(1);
        setHasMorePosts(nextHasMore);
        setHomeFeedError('');
      }
      return;
    }

    // Empty result returned — determine whether this is a genuine empty collection or a failure/starvation
    const canCommitEmpty =
      Boolean(options?.allowEmpty) &&
      !options?.errorMsg &&
      (targetFilter === 'saved' || targetFilter === 'motherland');

    if (canCommitEmpty) {
      homeFeedCacheRef.current[targetFilter] = {
        posts: [],
        page: 1,
        hasMore: false,
        ytCursor: '',
        loadedOnce: true,
      };
      if (feedFilterRef.current === targetFilter) {
        homeYtCursorRef.current = '';
        setPosts([]);
        setHomeFeedPage(1);
        setHasMorePosts(false);
        setHomeFeedError('');
      }
      return;
    }

    if (preserveExisting && currentVisible.length > 0) {
      // Never wipe valid existing posts when refresh fails or temporarily returns 0 items
      homeFeedCacheRef.current[targetFilter] = {
        ...cached,
        posts: currentVisible,
        loadedOnce: true,
      };
      if (feedFilterRef.current === targetFilter && !cached.loadedOnce) {
        setPosts(currentVisible);
      }
      return;
    }

    homeFeedCacheRef.current[targetFilter] = {
      ...cached,
      posts: [],
      page: 1,
      hasMore: false,
      ytCursor: '',
      loadedOnce: true,
    };
    if (feedFilterRef.current === targetFilter) {
      setPosts([]);
      setHomeFeedPage(1);
      setHasMorePosts(false);
      if (options?.errorMsg) {
        setHomeFeedError(options.errorMsg);
      }
    }
  };

  const commitShortsResult = (
    rawShorts: ShortVideo[] | null,
    nextPageToken: string | null,
    hasMoreVal: boolean,
    options?: { preserveExisting?: boolean; errorMsg?: string }
  ) => {
    const preserveExisting = options?.preserveExisting !== false;
    if (Array.isArray(rawShorts)) {
      const crossShortsExclude = getSectionExcludeIdsSet('shorts', false);
      const fresh = filterPlayableVideos(filterUnsuppressed(rawShorts))
        .filter(isEligibleShortVideo)
        .filter((s) => !isIdInExclusionSet(crossShortsExclude, s.id, s.youtubeId));
      if (fresh.length > 0) {
        setShorts(fresh);
        setShortsPage(1);
        setShortsNextPageToken(nextPageToken || null);
        setShortsHasMore(hasMoreVal);
        setShortsExhaustedNotice('');
        setHomeShortsError('');
        recordShownFeedIds('shorts', fresh.map((s) => s.youtubeId || s.id));
        return;
      }
    }
    // Never overwrite valid existing Small Videos with an empty array on failure/starvation
    if (preserveExisting && shortsRef.current.length > 0) {
      return;
    }
    if (options?.errorMsg && shortsRef.current.length === 0) {
      setHomeShortsError(options.errorMsg);
    }
  };

  const refreshHomeShorts = async (options?: { forceLoading?: boolean; preserveExisting?: boolean }) => {
    const reqSeq = ++shortsReqSeqRef.current;
    shortsAbortRef.current?.abort();
    shortsMoreAbortRef.current?.abort();
    isLoadingMoreShortsRef.current = false;
    const controller = new AbortController();
    shortsAbortRef.current = controller;

    if (options?.forceLoading || shortsRef.current.length === 0) {
      setIsLoadingHomeShorts(true);
    }
    setHomeShortsError('');

    try {
      const res = await api.getShorts(false, 1, 12, '', controller.signal);
      if (reqSeq !== shortsReqSeqRef.current || controller.signal.aborted) return;
      commitShortsResult(
        res.shorts || [],
        res.nextPageToken || null,
        res.hasMore !== false,
        {
          preserveExisting: options?.preserveExisting !== false,
          errorMsg: res.exhaustedReason || '',
        }
      );
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== shortsReqSeqRef.current) return;
      if (shortsRef.current.length === 0) {
        setHomeShortsError(err?.message || 'Unable to load Small Videos');
      }
    } finally {
      if (reqSeq === shortsReqSeqRef.current) {
        setIsLoadingHomeShorts(false);
      }
    }
  };

  const refreshHomeLive = async (options?: { forceLoading?: boolean }) => {
    if (options?.forceLoading || liveStreams.length === 0) {
      setIsLoadingHomeLive(true);
    }
    try {
      const res = await api.getYouTubeLive('', '');
      if (Array.isArray(res.items) && res.items.length > 0) {
        setLiveStreams(filterPlayableVideos(res.items));
      }
    } catch {
      // Keep existing live streams if temporary error
    } finally {
      setIsLoadingHomeLive(false);
    }
  };

  const bootstrapApp = async (options?: { preserveExisting?: boolean; silent?: boolean }) => {
    isBootstrappingRef.current = true;
    const preserveExisting = options?.preserveExisting !== false;
    const isSilent = Boolean(options?.silent);
    const activeFilterAtStart = feedFilterRef.current;
    const postsSeq = ++homePostsReqSeqRef.current;
    const shortsSeq = ++shortsReqSeqRef.current;
    const longSeq = ++longVideosReqSeqRef.current;

    homePostsAbortRef.current?.abort();
    homeMorePostsAbortRef.current?.abort();
    shortsAbortRef.current?.abort();
    shortsMoreAbortRef.current?.abort();
    longVideosAbortRef.current?.abort();
    isLoadingMorePostsRef.current = false;
    isLoadingMoreShortsRef.current = false;
    setIsLoadingMorePosts(false);
    setIsLoadingMoreShorts(false);

    const postsController = new AbortController();
    const shortsController = new AbortController();
    const longController = new AbortController();
    homePostsAbortRef.current = postsController;
    shortsAbortRef.current = shortsController;
    longVideosAbortRef.current = longController;

    if (postsRef.current.length === 0) {
      setIsLoadingHomePosts(true);
    }
    if (!isSilent && shortsRef.current.length === 0) {
      setIsLoadingHomeShorts(true);
    }

    try {
      setAuthToken(api.getToken() || '');
      if (postsRef.current.length === 0) {
        setHomeFeedError('');
      }
      // Start silent background check without delaying app startup (YouTube, Live TV, TikTok, IG, FB run immediately)
      startSilentServerWakeup();

      const serverReady = isMotherlandServerAvailable();
      const hasOptimisticSession = Boolean(currentUserRef.current || api.getToken());
      const postsPromise = api
        .getPosts(activeFilterAtStart, 'all', 1, HOME_PAGE_SIZE, '', postsController.signal)
        .then(async (pData) => {
          if (postsSeq !== homePostsReqSeqRef.current || postsController.signal.aborted) return pData;
          const nextPosts = dedupeHomePosts(pData.posts || []);
          const apiErr = (pData as any).errorMessage ? String((pData as any).errorMessage) : '';
          if (nextPosts.length === 0 && postsRef.current.length === 0 && !isAppOnline()) {
            const offFallback = await getOfflinePosts().catch(() => []);
            if (offFallback.length > 0 && postsSeq === homePostsReqSeqRef.current) {
              commitHomeFeedResult(activeFilterAtStart, offFallback, true, '', {
                allowEmpty: false,
                preserveExisting: true,
              });
            }
          } else {
            commitHomeFeedResult(
              activeFilterAtStart,
              nextPosts,
              pData.hasMore !== false,
              (pData as any).nextYtCursor || '',
              {
                allowEmpty: !apiErr && !(pData as any).quotaExceeded,
                preserveExisting,
                errorMsg: '',
              }
            );
          }
          return pData;
        })
        .catch(async (err: any) => {
          if (
            err?.name !== 'AbortError' &&
            postsSeq === homePostsReqSeqRef.current &&
            postsRef.current.length === 0 &&
            !isAppOnline()
          ) {
            const offFallback = await getOfflinePosts().catch(() => []);
            if (offFallback.length > 0) {
              commitHomeFeedResult(activeFilterAtStart, offFallback, true, '', {
                allowEmpty: false,
                preserveExisting: true,
              });
            }
          }
          throw err;
        })
        .finally(() => {
          if (postsSeq === homePostsReqSeqRef.current) {
            setIsLoadingHomePosts(false);
            setIsFetchingInitialPosts(false);
          }
        });

      const shortsPromise = api
        .getShorts(false, 1, 12, '', shortsController.signal)
        .then((sData) => {
          if (shortsSeq === shortsReqSeqRef.current && !shortsController.signal.aborted) {
            commitShortsResult(
              sData.shorts || [],
              sData.nextPageToken || null,
              sData.hasMore !== false,
              { preserveExisting, errorMsg: sData.exhaustedReason || '' }
            );
          }
          return sData;
        })
        .catch((err: any) => {
          if (err?.name !== 'AbortError' && shortsSeq === shortsReqSeqRef.current && shortsRef.current.length === 0) {
            setHomeShortsError(err?.message || 'Unable to load Small Videos');
          }
          throw err;
        })
        .finally(() => {
          if (shortsSeq === shortsReqSeqRef.current) {
            setIsLoadingHomeShorts(false);
          }
        });

      const storiesPromise = api.getStories(postsController.signal).then((stData) => {
        if (Array.isArray(stData?.stories) && (stData.stories.length > 0 || !preserveExisting)) {
          setStories(filterPlayableVideos(stData.stories));
        }
        return stData;
      });

      const runLongLoad = () =>
        api.getLongVideos(false, longController.signal).then((lData) => {
          if (longSeq === longVideosReqSeqRef.current && !longController.signal.aborted) {
            const crossVideoExclude = getSectionExcludeIdsSet('video', false);
            const nextLongVideos = filterPlayableVideos(filterUnsuppressed(lData.videos || [])).filter(
              (v) =>
                isLongDurationSeconds(v.duration, v.isLive) &&
                !isIdInExclusionSet(crossVideoExclude, v.id, v.youtubeId)
            );
            if (nextLongVideos.length > 0 || !preserveExisting || longVideosRef.current.length === 0) {
              setLongVideos(nextLongVideos);
            }
          }
          return lData;
        });

      const runLiveLoad = () =>
        api.getYouTubeLive('', '').then((lvData) => {
          if (Array.isArray(lvData?.items) && lvData.items.length > 0) {
            setLiveStreams(filterPlayableVideos(lvData.items));
          }
          return lvData;
        });

      const isVideoFocusAtBoot = activeNavRef.current === 'video';
      const longPromise = isVideoFocusAtBoot ? runLongLoad() : Promise.resolve(null);
      const livePromise =
        isVideoFocusAtBoot || liveStreams.length === 0 ? runLiveLoad() : Promise.resolve(null);

      const [
        userSettled,
        ytRes,
        adaptRes,
        notifRes,
        ,
        ,
        ,
        ,
        convRes,
      ] = await Promise.allSettled([
        serverReady
          ? api.getCurrentUser().catch(() => ({
              user: api.getCachedUser(),
              sessionExpired: false,
              transientError: true,
            }))
          : Promise.resolve({
              user: api.getCachedUser(),
              sessionExpired: false,
              transientError: true,
            }),
        api.getYouTubeStatus(),
        serverReady ? api.getPlatformAdapters() : Promise.resolve({ adapters: [] }),
        serverReady && hasOptimisticSession
          ? api.getNotifications()
          : Promise.resolve({ notifications: [] }),
        storiesPromise,
        shortsPromise,
        longPromise,
        livePromise,
        serverReady && hasOptimisticSession
          ? api.getConversations()
          : Promise.resolve({ totalUnread: 0 }),
        postsPromise,
      ]);

      if (!isVideoFocusAtBoot && !longController.signal.aborted && longVideosRef.current.length === 0) {
        window.setTimeout(() => {
          if (!longController.signal.aborted && activeNavRef.current === 'video') {
            void runLongLoad().catch(() => {});
          }
        }, 1800);
      }

      const userData =
        userSettled.status === 'fulfilled'
          ? userSettled.value
          : { user: api.getCachedUser(), sessionExpired: false, transientError: true };
      let resolvedUser = userData.user || null;

      if (!resolvedUser && userData.transientError) {
        // Never log out on temporary network/server error: keep cached user logged in
        resolvedUser = api.getCachedUser() || currentUserRef.current || null;
      }

      setWatchSuppressionUserId(resolvedUser?.id || null);
      setFeedIntelUserId(resolvedUser?.id || null);
      setAuthToken(api.getToken() || '');
      if (resolvedUser) {
        void syncFollowedCreatorsState();
      }

      if (resolvedUser) {
        if (resolvedUser.translationPrefs) {
          setTranslationPrefs(resolvedUser.translationPrefs);
        }
        sessionExpiredPromptedRef.current = false;
        setExpiredSessionHint(null);
        try {
          localStorage.setItem(
            LAST_USER_HINT_KEY,
            JSON.stringify({
              displayName: resolvedUser.displayName,
              username: resolvedUser.username,
              avatar: compactUrlForBoot(resolvedUser.avatar),
            })
          );
        } catch {
          // ignore
        }
      } else if (userData.sessionExpired && !userData.transientError) {
        api.setToken('');
        api.setRefreshToken('');
        setAuthToken('');
        let hint: { displayName?: string; username?: string; avatar?: string } | null = null;
        try {
          const raw = localStorage.getItem(LAST_USER_HINT_KEY);
          if (raw) hint = JSON.parse(raw);
        } catch {
          hint = null;
        }
        setExpiredSessionHint(hint);
        if (!sessionExpiredPromptedRef.current) {
          sessionExpiredPromptedRef.current = true;
          setIsAuthOpen(true);
        }
      }

      const ytData = ytRes.status === 'fulfilled' ? ytRes.value : { configured: false };
      const adaptData = adaptRes.status === 'fulfilled' ? adaptRes.value : { adapters: [] };
      const notifData = notifRes.status === 'fulfilled' ? notifRes.value : { notifications: [] };
      const convData = convRes.status === 'fulfilled' ? convRes.value : { totalUnread: 0 };

      let resolvedNotifs = notifData.notifications || [];
      let resolvedUnread = (convData as any).totalUnread || 0;

      // If authenticated via HttpOnly session cookie (e.g., localStorage cleared), load user notifications & chats too
      if (resolvedUser && !api.getToken()) {
        const [cookieNotifs, cookieConvs] = await Promise.all([
          api.getNotifications().catch(() => ({ notifications: [] })),
          api.getConversations().catch(() => ({ totalUnread: 0 })),
        ]);
        resolvedNotifs = cookieNotifs.notifications || [];
        resolvedUnread = (cookieConvs as any).totalUnread || 0;
      }

      setCurrentUser(resolvedUser);
      setYoutubeStatus(ytData);
      setAdapters(adaptData.adapters || []);
      setNotifications(resolvedNotifs);
      setUnreadMessagesCount(resolvedUnread);

      lastAutoRefreshRef.current = Date.now();
      void refreshPeopleDiscovery(resolvedUser);
    } catch (err) {
      console.error('Bootstrap error:', err);
    } finally {
      setIsLoadingFeed(false);
      setIsFetchingInitialPosts(false);
      if (postsSeq === homePostsReqSeqRef.current) {
        setIsLoadingHomePosts(false);
      }
      if (shortsSeq === shortsReqSeqRef.current) {
        setIsLoadingHomeShorts(false);
      }
      isBootstrappingRef.current = false;
    }
  };

  const loadPosts = async (
    type: 'all' | 'for_you' | 'motherland' | 'saved' = feedFilterRef.current,
    reset = true,
    options?: { preserveExisting?: boolean; silent?: boolean }
  ) => {
    const reqSeq = ++homePostsReqSeqRef.current;
    homeEmptyScrollRetryRef.current = 0;
    homePostsAbortRef.current?.abort();
    homeMorePostsAbortRef.current?.abort();
    isLoadingMorePostsRef.current = false;
    setIsLoadingMorePosts(false);

    const controller = new AbortController();
    homePostsAbortRef.current = controller;

    // Immediately sync cached posts when switching filters so valid content appears with zero flicker
    if (reset && feedFilterRef.current === type) {
      const cached = homeFeedCacheRef.current[type];
      if (cached.posts.length > 0 && postsRef.current.length === 0) {
        setPosts(cached.posts);
        setHomeFeedPage(cached.page);
        setHasMorePosts(cached.hasMore);
        homeYtCursorRef.current = cached.ytCursor;
      }
    }

    const hasVisibleForTarget =
      (feedFilterRef.current === type && postsRef.current.length > 0) ||
      homeFeedCacheRef.current[type].posts.length > 0;

    if (!options?.silent || !hasVisibleForTarget) {
      setIsLoadingHomePosts(true);
    }

    try {
      if (reset) {
        if (!hasVisibleForTarget) {
          setHomeFeedError('');
        }
        const data = await api.getPosts(type, 'all', 1, HOME_PAGE_SIZE, '', controller.signal);
        if (controller.signal.aborted || reqSeq !== homePostsReqSeqRef.current) return;

        const deduped = dedupeHomePosts(data.posts || []);
        const apiErr = (data as any).errorMessage ? String((data as any).errorMessage) : '';
        commitHomeFeedResult(
          type,
          deduped,
          data.hasMore !== false,
          data.nextYtCursor || '',
          {
            allowEmpty: !apiErr && !(data as any).quotaExceeded,
            preserveExisting: options?.preserveExisting !== false,
            errorMsg: apiErr,
          }
        );
        if ((type === 'all' || type === 'for_you') && currentUserRef.current && api.getToken()) {
          void deliverSupportedCreatorDropsOnce(type);
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== homePostsReqSeqRef.current) return;
      console.error('Failed to load posts:', err);
      commitHomeFeedResult(type, [], true, '', {
        allowEmpty: false,
        preserveExisting: options?.preserveExisting !== false,
        errorMsg: err?.message || 'Unable to load posts',
      });
    } finally {
      if (reqSeq === homePostsReqSeqRef.current) {
        setIsLoadingHomePosts(false);
      }
    }
  };

  const creatorDropsLastCheckedRef = useRef<number>(0);

  const deliverSupportedCreatorDropsOnce = async (targetFilter: 'all' | 'for_you') => {
    const activeUser = currentUserRef.current;
    if (!activeUser?.id || !api.getToken() || !isMotherlandServerAvailable()) return;
    if (Date.now() - creatorDropsLastCheckedRef.current < 45000) return;
    creatorDropsLastCheckedRef.current = Date.now();

    const storageKey = `motherland_creator_drops_seen_v1_${activeUser.id}`;
    let seenIds: string[] = [];
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) seenIds = parsed.map((x) => String(x)).filter(Boolean);
      }
    } catch {
      seenIds = [];
    }

    try {
      const res = await api.getFollowedCreatorsNewVideos(seenIds);
      const candidates = filterPlayableVideos(filterUnsuppressed(res.posts || [], true));
      if (candidates.length === 0) return;

      const seenSet = new Set(seenIds);
      const existingSet = new Set<string>();
      postsRef.current.forEach((p) => {
        existingSet.add(p.id);
        if (p.externalId) existingSet.add(p.externalId);
      });

      const freshDrops: Post[] = [];
      for (const item of candidates) {
        const dropKey = item.externalId || item.id;
        if (seenSet.has(item.id) || seenSet.has(dropKey) || existingSet.has(item.id) || existingSet.has(dropKey)) {
          continue;
        }
        seenSet.add(item.id);
        seenSet.add(dropKey);
        existingSet.add(item.id);
        existingSet.add(dropKey);
        freshDrops.push(item);
        if (freshDrops.length >= 2) break;
      }
      if (freshDrops.length === 0) return;

      try {
        localStorage.setItem(storageKey, JSON.stringify(Array.from(seenSet).slice(-160)));
      } catch {
        // ignore quota errors
      }

      if (feedFilterRef.current !== targetFilter) return;
      setPosts((prev) => {
        const prevKeys = new Set<string>();
        prev.forEach((p) => {
          prevKeys.add(p.id);
          if (p.externalId) prevKeys.add(p.externalId);
        });
        const uniqueDrops = freshDrops.filter(
          (d) => !prevKeys.has(d.id) && (!d.externalId || !prevKeys.has(d.externalId))
        );
        if (uniqueDrops.length === 0) return prev;
        const nextList = [...prev];
        if (uniqueDrops[0]) {
          nextList.splice(Math.min(2, nextList.length), 0, uniqueDrops[0]);
        }
        if (uniqueDrops[1]) {
          nextList.splice(Math.min(8, nextList.length), 0, uniqueDrops[1]);
        }
        homeFeedCacheRef.current[targetFilter] = {
          ...homeFeedCacheRef.current[targetFilter],
          posts: nextList,
        };
        return nextList;
      });
    } catch {
      // silent background drop check
    }
  };

  const handleSelectFeedFilter = (nextFilter: 'all' | 'for_you' | 'motherland' | 'saved') => {
    const prevFilter = feedFilterRef.current;
    if (prevFilter !== nextFilter) {
      // Save current filter's state before switching
      homeFeedCacheRef.current[prevFilter] = {
        ...homeFeedCacheRef.current[prevFilter],
        posts: postsRef.current,
        page: homeFeedPageRef.current,
        hasMore: hasMorePostsRef.current,
        ytCursor: homeYtCursorRef.current,
      };
      setFeedFilter(nextFilter);
      feedFilterRef.current = nextFilter;

      const targetCached = homeFeedCacheRef.current[nextFilter];
      if (targetCached.posts.length > 0) {
        setPosts(targetCached.posts);
        setHomeFeedPage(targetCached.page);
        setHasMorePosts(targetCached.hasMore);
        homeYtCursorRef.current = targetCached.ytCursor;
        setHomeFeedError('');
      } else {
        setPosts([]);
        setHomeFeedPage(1);
        setHasMorePosts(nextFilter !== 'saved');
        homeYtCursorRef.current = '';
        setHomeFeedError('');
      }
    }
    void loadPosts(nextFilter, true, { preserveExisting: true });
  };

  const loadMorePosts = async (isManualTrigger = false) => {
    if (isLoadingMorePostsRef.current || isLoadingMorePosts || !hasMorePosts) return;
    if (isManualTrigger) {
      homeEmptyScrollRetryRef.current = 0;
    }
    const activeType = feedFilterRef.current;
    const capturedResetSeq = homePostsReqSeqRef.current;
    homeMorePostsAbortRef.current?.abort();
    const controller = new AbortController();
    homeMorePostsAbortRef.current = controller;

    isLoadingMorePostsRef.current = true;
    setIsLoadingMorePosts(true);
    setHomeFeedError('');
    try {
      let targetPage = homeFeedPageRef.current + 1;
      let addedAny = false;
      let nextHasMore = true;

      for (let attempt = 0; attempt < 2; attempt++) {
        const data = await api.getPosts(
          activeType,
          'all',
          targetPage,
          HOME_PAGE_SIZE,
          homeYtCursorRef.current,
          controller.signal
        );
        if (
          controller.signal.aborted ||
          capturedResetSeq !== homePostsReqSeqRef.current ||
          feedFilterRef.current !== activeType
        ) {
          return;
        }

        const nextYtCursor = data.nextYtCursor || '';
        homeYtCursorRef.current = nextYtCursor;
        nextHasMore = data.hasMore !== false;

        if (data.posts && data.posts.length > 0) {
          const crossHomeExclude = getSectionExcludeIdsSet('home', false);
          const filtered = filterPlayableVideos(filterUnsuppressed(data.posts, true)).filter(
            (p) => !isIdInExclusionSet(crossHomeExclude, p.id, p.externalId)
          );
          const existingKeys = new Set<string>();
          postsRef.current.forEach((p) => {
            existingKeys.add(p.id);
            if (p.externalId) existingKeys.add(p.externalId);
          });
          const uniqueBySource: Record<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland', Post[]> = {
            youtube: [],
            bilibili: [],
            tiktok: [],
            instagram: [],
            facebook: [],
            motherland: [],
          };
          const fallbackBySource: Record<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland', Post[]> = {
            youtube: [],
            bilibili: [],
            tiktok: [],
            instagram: [],
            facebook: [],
            motherland: [],
          };
          for (const p of filtered) {
            const srcKey: 'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland' =
              p.source === 'youtube' || p.source === 'bilibili' || p.source === 'tiktok' || p.source === 'instagram' || p.source === 'facebook'
                ? p.source
                : 'motherland';
            const extKey = p.externalId || p.id;
            if (!existingKeys.has(p.id) && !existingKeys.has(extKey)) {
              existingKeys.add(p.id);
              existingKeys.add(extKey);
              uniqueBySource[srcKey].push(p);
            } else {
              fallbackBySource[srcKey].push(p);
            }
          }

          const hasFreshCore =
            uniqueBySource.youtube.length +
              uniqueBySource.bilibili.length +
              uniqueBySource.tiktok.length +
              uniqueBySource.instagram.length +
              uniqueBySource.facebook.length >
            0;
          if (hasFreshCore) {
            const coreKeys: Array<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook'> = [
              'youtube',
              'bilibili',
              'tiktok',
              'instagram',
              'facebook',
            ];
            const freshCoreMax = Math.max(
              ...coreKeys.map((k) => uniqueBySource[k].length),
              1
            );
            const targetCycleDepth = Math.min(3, Math.max(2, freshCoreMax));
            for (const k of coreKeys) {
              if (uniqueBySource[k].length < targetCycleDepth && fallbackBySource[k].length > 0) {
                for (let idx = 0; idx < fallbackBySource[k].length && uniqueBySource[k].length < targetCycleDepth; idx++) {
                  const base = fallbackBySource[k][idx];
                  const rotatedId = `${base.id}__c${targetPage}_${idx}`;
                  if (!existingKeys.has(rotatedId)) {
                    existingKeys.add(rotatedId);
                    uniqueBySource[k].push({ ...base, id: rotatedId });
                  }
                }
              }
            }
          }

          const uniqueIncoming = interleaveStrictFivePlatforms<Post>({
            youtube: uniqueBySource.youtube,
            bilibili: uniqueBySource.bilibili,
            tiktok: uniqueBySource.tiktok,
            instagram: uniqueBySource.instagram,
            facebook: uniqueBySource.facebook,
            motherland: uniqueBySource.motherland,
            limit: HOME_PAGE_SIZE,
            getKey: (p) => p.id,
            motherlandInterval: 5,
          });

          if (uniqueIncoming.length > 0) {
            addedAny = true;
            homeEmptyScrollRetryRef.current = 0;
            recordShownFeedIds('home', uniqueIncoming.map((p) => p.externalId || p.id));
            setPosts((prev) => {
              const seen = new Set<string>();
              prev.forEach((p) => {
                seen.add(p.id);
              });
              const appendList = uniqueIncoming.filter((p) => {
                if (seen.has(p.id)) return false;
                seen.add(p.id);
                return true;
              });
              const merged = [...prev, ...appendList];
              homeFeedCacheRef.current[activeType] = {
                posts: merged,
                page: targetPage,
                hasMore: nextHasMore,
                ytCursor: nextYtCursor,
                loadedOnce: true,
              };
              return merged;
            });
            setHomeFeedPage(targetPage);
            break;
          }
        }

        if (!nextHasMore || activeType === 'motherland' || activeType === 'saved') {
          break;
        }
        rotateSessionSeed();
        targetPage += 1;
      }

      if (!addedAny) {
        homeEmptyScrollRetryRef.current += 1;
        rotateSessionSeed();
      }

      const isFiniteTab = activeType === 'motherland' || activeType === 'saved';
      if (isFiniteTab && !addedAny && !nextHasMore) {
        setHasMorePosts(false);
      } else {
        setHasMorePosts(isFiniteTab ? nextHasMore : true);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError' && capturedResetSeq === homePostsReqSeqRef.current) {
        console.error('Load more posts error:', err);
        setHomeFeedError(err?.message || 'Failed to load more posts');
      }
    } finally {
      isLoadingMorePostsRef.current = false;
      setIsLoadingMorePosts(false);
    }
  };

  // Continuous Cursor-Based Infinite Shorts Loader (Strict <=180s)
  const handleLoadMoreShorts = async () => {
    if (isLoadingMoreShortsRef.current || isLoadingMoreShorts) return;
    const capturedSeq = shortsReqSeqRef.current;
    shortsMoreAbortRef.current?.abort();
    const controller = new AbortController();
    shortsMoreAbortRef.current = controller;

    isLoadingMoreShortsRef.current = true;
    setIsLoadingMoreShorts(true);
    try {
      let targetPage = shortsPage + 1;
      let token = shortsNextPageToken || '';
      let appended = false;

      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await api.getShorts(false, targetPage, 12, token, controller.signal);
        if (controller.signal.aborted || capturedSeq !== shortsReqSeqRef.current) return;

        const crossShortsExclude = getSectionExcludeIdsSet('shorts', false);
        const fetched = filterPlayableVideos(filterUnsuppressed(res.shorts || []))
          .filter(isEligibleShortVideo)
          .filter((s) => !isIdInExclusionSet(crossShortsExclude, s.id, s.youtubeId));

        token = res.nextPageToken || '';
        setShortsNextPageToken(token || null);

        if (fetched.length > 0) {
          appended = true;
          recordShownFeedIds('shorts', fetched.map((s) => s.youtubeId || s.id));
          setShorts((prev) => {
            const existingIds = new Set(prev.map((s) => s.id));
            const existingExt = new Set(prev.map((s) => s.youtubeId || s.id));
            const uniqueBySource: Record<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland', ShortVideo[]> = {
              youtube: [],
              bilibili: [],
              tiktok: [],
              instagram: [],
              facebook: [],
              motherland: [],
            };
            const fallbackBySource: Record<'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland', ShortVideo[]> = {
              youtube: [],
              bilibili: [],
              tiktok: [],
              instagram: [],
              facebook: [],
              motherland: [],
            };
            for (const s of fetched) {
              const srcKey: 'youtube' | 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | 'motherland' =
                s.source === 'youtube' || s.source === 'bilibili' || s.source === 'tiktok' || s.source === 'instagram' || s.source === 'facebook'
                  ? s.source
                  : 'motherland';
              const key = s.youtubeId || s.id;
              if (!existingIds.has(s.id) && !existingExt.has(key)) {
                existingIds.add(s.id);
                existingExt.add(key);
                uniqueBySource[srcKey].push(s);
              } else {
                fallbackBySource[srcKey].push(s);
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
              const targetDepth = Math.min(3, Math.max(2, freshMax));
              for (const k of coreKeys) {
                if (uniqueBySource[k].length < targetDepth && fallbackBySource[k].length > 0) {
                  for (let idx = 0; idx < fallbackBySource[k].length && uniqueBySource[k].length < targetDepth; idx++) {
                    const base = fallbackBySource[k][idx];
                    const rotId = `${base.id}__c${targetPage}_${idx}`;
                    if (!existingIds.has(rotId)) {
                      existingIds.add(rotId);
                      uniqueBySource[k].push({ ...base, id: rotId });
                    }
                  }
                }
              }
            }
            const unique = interleaveStrictFivePlatforms<ShortVideo>({
              youtube: uniqueBySource.youtube,
              bilibili: uniqueBySource.bilibili,
              tiktok: uniqueBySource.tiktok,
              instagram: uniqueBySource.instagram,
              facebook: uniqueBySource.facebook,
              motherland: uniqueBySource.motherland,
              getKey: (s) => s.id,
              motherlandInterval: 5,
            });
            const merged = [...prev, ...unique];
            setShortsPlayerState((st) =>
              st.isOpen && !st.list.some((item) => item.isLive) ? { ...st, list: merged } : st
            );
            return merged;
          });
          setShortsPage(targetPage);
          break;
        }
        rotateSessionSeed();
        targetPage += 1;
      }

      if (!appended) {
        setShortsPage(targetPage);
      }
      setShortsHasMore(true);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Load more shorts error:', err);
      }
    } finally {
      isLoadingMoreShortsRef.current = false;
      setIsLoadingMoreShorts(false);
    }
  };

  // Non-destructive Home recovery + navigation helper
  const navigateToHome = useCallback((options?: { scrollMode?: 'restore' | 'top'; forceRefresh?: boolean }) => {
    const wasOnHome = activeNavRef.current === 'home';
    setActiveNav('home');

    if (options?.scrollMode === 'top' || wasOnHome) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedHomeScrollRef.current, behavior: 'auto' });
      });
    }

    const needsPostsRecovery = postsRef.current.length === 0;
    const needsShortsRecovery = shortsRef.current.length === 0;
    const isStale = Date.now() - lastAutoRefreshRef.current > 25000;

    if (options?.forceRefresh || wasOnHome || needsPostsRecovery || isStale) {
      if (options?.forceRefresh || wasOnHome) {
        rotateSessionSeed();
      }
      lastAutoRefreshRef.current = Date.now();
      void loadPosts(feedFilterRef.current, true, { preserveExisting: true, silent: !needsPostsRecovery });
    }
    if (options?.forceRefresh || wasOnHome || needsShortsRecovery || isStale) {
      void refreshHomeShorts({ forceLoading: needsShortsRecovery, preserveExisting: true });
    }
    if (options?.forceRefresh || wasOnHome || isStale || liveStreams.length === 0) {
      void refreshHomeLive({ forceLoading: liveStreams.length === 0 });
    }
    if (options?.forceRefresh || wasOnHome || isStale) {
      api
        .getStories()
        .then((s) => {
          if (Array.isArray(s.stories) && s.stories.length > 0) setStories(filterPlayableVideos(s.stories));
        })
        .catch(() => {});
    }
  }, []);
  navigateToHomeRef.current = navigateToHome;

  // Reset creator-drop cooldown whenever user adds/removes supported creators, and refresh immediately when Country changes
  useEffect(() => {
    const onSupportChanged = () => {
      creatorDropsLastCheckedRef.current = 0;
    };
    window.addEventListener(SUPPORT_CHANGED_EVENT, onSupportChanged);
    const unsubscribeCountry = subscribeUserCountryChange(() => {
      rotateSessionSeed();
      (['all', 'for_you'] as const).forEach((tab) => {
        homeFeedCacheRef.current[tab] = {
          posts: [],
          page: 1,
          hasMore: true,
          ytCursor: '',
          loadedOnce: false,
        };
      });
      setVideoRefreshSignal((s) => s + 1);
      lastAutoRefreshRef.current = Date.now();
      if (feedFilterRef.current === 'all' || feedFilterRef.current === 'for_you') {
        void loadPosts(feedFilterRef.current, true, { preserveExisting: false, silent: false });
      }
      void refreshHomeShorts({ preserveExisting: false });
      void refreshHomeLive();
      void refreshPeopleDiscovery(currentUserRef.current);
    });
    return () => {
      window.removeEventListener(SUPPORT_CHANGED_EVENT, onSupportChanged);
      unsubscribeCountry();
    };
  }, []);

  // Automatic Background Auto-Refresh (on app re-entry / focus + every 90s when not actively watching)
  useEffect(() => {
    const runSilentAutoRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (shortsPlayerState.isOpen || (activeWatchVideo && !isWatchMinimized)) return;
      lastAutoRefreshRef.current = Date.now();
      // Skip disturbing Home feed when an inline video is actively playing in Home
      if (getActiveInlineVideoIds().size === 0) {
        void loadPosts(feedFilterRef.current, true, { preserveExisting: true, silent: true });
      }
      api
        .getStories()
        .then((s) => {
          if (Array.isArray(s.stories) && s.stories.length > 0) setStories(filterPlayableVideos(s.stories));
        })
        .catch(() => {});
      void refreshHomeShorts({ forceLoading: false, preserveExisting: true });
      void refreshHomeLive({ forceLoading: false });
      if (activeNav === 'video') {
        setVideoRefreshSignal((s) => s + 1);
      } else if (activeNav === 'youtube') {
        setYtRefreshSignal((s) => s + 1);
      }
    };

    const onFocusOrVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (!currentUserRef.current && (api.getToken() || api.getRefreshToken() || api.getCachedUser())) {
          api
            .getCurrentUser()
            .then((res) => {
              if (res.user) {
                setCurrentUser(res.user);
                setAuthToken(api.getToken() || '');
                if (res.user.translationPrefs) setTranslationPrefs(res.user.translationPrefs);
              }
            })
            .catch(() => {});
        }
        if (Date.now() - lastAutoRefreshRef.current > 15000) {
          runSilentAutoRefresh();
        }
      }
    };

    const intervalId = window.setInterval(() => {
      if (Date.now() - lastAutoRefreshRef.current >= 90000) {
        runSilentAutoRefresh();
      }
    }, 30000);

    document.addEventListener('visibilitychange', onFocusOrVisibility);
    window.addEventListener('focus', onFocusOrVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onFocusOrVisibility);
      window.removeEventListener('focus', onFocusOrVisibility);
    };
  }, [activeNav, shortsPlayerState.isOpen, activeWatchVideo, isWatchMinimized]);

  // Track reconnect without wiping or interrupting already-loaded online video feeds
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      if (!shortsPlayerState.isOpen && !(activeWatchVideo && !isWatchMinimized) && getActiveInlineVideoIds().size === 0) {
        void bootstrapApp({ preserveExisting: true });
      }
    }
  }, [isOnline, shortsPlayerState.isOpen, activeWatchVideo, isWatchMinimized]);

  // IntersectionObserver for Home Feed infinite scroll
  useEffect(() => {
    if (activeNav !== 'home') return;
    const sentinel = homeSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const isInfiniteFeed = feedFilter === 'all' || feedFilter === 'for_you';
        if (
          entries[0].isIntersecting &&
          !isLoadingMorePosts &&
          hasMorePosts &&
          (isInfiniteFeed || homeEmptyScrollRetryRef.current < 3)
        ) {
          void loadMorePosts(false);
        }
      },
      { threshold: 0.01, rootMargin: '3000px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeNav, isLoadingMorePosts, hasMorePosts, homeFeedPage, feedFilter, posts.length]);

  const refreshAll = async () => {
    setIsRefreshing(true);
    rotateSessionSeed();
    await bootstrapApp({ preserveExisting: true });
    setIsRefreshing(false);
  };

  // Full-Screen Small Video open/close preserving exact scroll position
  const openShortsPlayer = (list: ShortVideo[], startIndex = 0) => {
    pauseAllFeedAutoplay();
    if (!shortsPlayerState.isOpen) {
      savedScrollRef.current = window.scrollY;
    }
    setShortsPlayerState({
      isOpen: true,
      list: list.length > 0 ? list : shorts,
      initialIndex: startIndex,
    });
  };

  const closeShortsPlayer = () => {
    const closingList = shortsPlayerState.list || [];
    const wasLiveSession = closingList.some((s) => Boolean(s.isLive));
    if (closingList.length > 0) {
      if (wasLiveSession) {
        recordShownFeedIds('live', closingList.map((s) => s.youtubeId || s.id));
        rotateSessionSeed();
        void refreshHomeLive({ forceLoading: false });
      } else {
        // Consume every Short from the closed session so re-entering Shorts ALWAYS shows 100% fresh videos
        markShortsConsumed(closingList.map((s) => s.youtubeId || s.id));
        setShorts([]);
        setShortsPage(1);
        setShortsNextPageToken(null);
        setShortsHasMore(true);
        rotateSessionSeed();
        void refreshHomeShorts({ forceLoading: false, preserveExisting: false });
      }
    }
    setShortsPlayerState((prev) => ({ ...prev, isOpen: false }));
    if (typeof window !== 'undefined' && /^\/shorts\//.test(window.location.pathname)) {
      window.history.replaceState(null, '', '/');
    }
    requestAnimationFrame(() => {
      window.scrollTo({ top: savedScrollRef.current, behavior: 'auto' });
    });
  };

  const MAIN_SWIPE_TABS = ['home', 'shorts', 'books', 'movies', 'video', 'menu'] as const;
  type MainSwipeTab = (typeof MAIN_SWIPE_TABS)[number];

  const closeShortsForSectionSwitch = () => {
    if (!shortsPlayerState.isOpen) return;
    const closingList = shortsPlayerState.list || [];
    const wasLiveSession = closingList.some((s) => Boolean(s.isLive));
    if (closingList.length > 0) {
      if (wasLiveSession) {
        recordShownFeedIds('live', closingList.map((s) => s.youtubeId || s.id));
        rotateSessionSeed();
        void refreshHomeLive({ forceLoading: false });
      } else {
        markShortsConsumed(closingList.map((s) => s.youtubeId || s.id));
        setShorts([]);
        setShortsPage(1);
        setShortsNextPageToken(null);
        setShortsHasMore(true);
        rotateSessionSeed();
        void refreshHomeShorts({ forceLoading: false, preserveExisting: false });
      }
    }
    setShortsPlayerState((prev) => ({ ...prev, isOpen: false }));
    if (typeof window !== 'undefined' && /^\/shorts\//.test(window.location.pathname)) {
      window.history.replaceState(null, '', '/');
    }
  };

  const activateMainNavTab = (tab: NavTab, options?: { fromSwipe?: boolean }) => {
    if (tab === 'shorts') {
      const crossShortsExclude = getSectionExcludeIdsSet('shorts', false);
      const latestUnsuppressed = filterPlayableVideos(filterUnsuppressed(shortsRef.current))
        .filter(isEligibleShortVideo)
        .filter((s) => !isIdInExclusionSet(crossShortsExclude, s.id, s.youtubeId));
      if (!isOnline && latestUnsuppressed.length === 0) {
        void getOfflineShorts().then((offList) => {
          const chosen = offList.length > 0 ? offList : latestUnsuppressed;
          openShortsPlayer(chosen, 0);
        });
        return;
      }
      openShortsPlayer(latestUnsuppressed, 0);
      const reqSeq = ++shortsReqSeqRef.current;
      shortsAbortRef.current?.abort();
      const controller = new AbortController();
      shortsAbortRef.current = controller;
      setIsLoadingHomeShorts(true);
      api
        .getShorts(false, 1, 12, '', controller.signal)
        .then((res) => {
          if (controller.signal.aborted || reqSeq !== shortsReqSeqRef.current) return;
          const nextExclude = getSectionExcludeIdsSet('shorts', false);
          const fresh = filterPlayableVideos(filterUnsuppressed(res.shorts || []))
            .filter(isEligibleShortVideo)
            .filter((s) => !isIdInExclusionSet(nextExclude, s.id, s.youtubeId));
          if (fresh.length > 0) {
            setShorts(fresh);
            setShortsPage(1);
            setShortsNextPageToken(res.nextPageToken || null);
            setShortsHasMore(res.hasMore !== false);
            recordShownFeedIds('shorts', fresh.map((s) => s.youtubeId || s.id));
            setShortsPlayerState((prev) =>
              prev.isOpen && prev.list.length > 0
                ? prev
                : { isOpen: true, list: fresh, initialIndex: 0 }
            );
          }
        })
        .catch(() => {})
        .finally(() => {
          if (reqSeq === shortsReqSeqRef.current) {
            setIsLoadingHomeShorts(false);
          }
        });
      return;
    }

    if (shortsPlayerState.isOpen) {
      closeShortsForSectionSwitch();
    }

    if (tab === 'video' && activeNav === 'video' && activeWatchVideo && !isWatchMinimized && !options?.fromSwipe) {
      setIsWatchMinimized(true);
      return;
    }
    if (tab === 'home') {
      navigateToHome({
        scrollMode: options?.fromSwipe
          ? 'restore'
          : activeNavRef.current === 'home'
          ? 'top'
          : 'restore',
      });
      return;
    }
    setActiveNav(tab);
    if (tab === 'video') {
      setVideoRefreshSignal((s) => s + 1);
    } else if (tab === 'menu') {
      refreshNotifications();
      refreshUnreadMessages();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useHorizontalSectionPager(
    (dir) => {
      const currentTab: MainSwipeTab | null = shortsPlayerState.isOpen
        ? 'shorts'
        : MAIN_SWIPE_TABS.includes(activeNav as MainSwipeTab)
        ? (activeNav as MainSwipeTab)
        : null;
      if (!currentTab) return false;
      const idx = MAIN_SWIPE_TABS.indexOf(currentTab);
      const nextIdx = dir === 'next' ? idx + 1 : idx - 1;
      return nextIdx >= 0 && nextIdx < MAIN_SWIPE_TABS.length;
    },
    (dir) => {
      const currentTab: MainSwipeTab | null = shortsPlayerState.isOpen
        ? 'shorts'
        : MAIN_SWIPE_TABS.includes(activeNav as MainSwipeTab)
        ? (activeNav as MainSwipeTab)
        : null;
      if (!currentTab) return false;
      const idx = MAIN_SWIPE_TABS.indexOf(currentTab);
      const nextIdx = dir === 'next' ? idx + 1 : idx - 1;
      if (nextIdx < 0 || nextIdx >= MAIN_SWIPE_TABS.length) return false;
      activateMainNavTab(MAIN_SWIPE_TABS[nextIdx], { fromSwipe: true });
      return true;
    },
    true
  );

  // Reactions & Post Actions
  const handleReact = async (postId: string, reaction: ReactionType) => {
    if (!requireSignedIn()) return;
    const targetPost = postsRef.current.find((p) => p.id === postId);
    if (targetPost) {
      recordFeedSignal({
        signalType: 'like',
        postId: targetPost.externalId || targetPost.id,
        creatorId: targetPost.author?.id,
        creatorName: targetPost.author?.displayName,
        categoryId: targetPost.categoryId,
        subcategory: targetPost.subcategory,
        title: targetPost.content,
        tags: targetPost.hashtags,
        language: targetPost.language,
      });
    }
    try {
      const res = await api.reactToPost(postId, reaction, {
        creatorId: targetPost?.author?.id,
        creatorName: targetPost?.author?.displayName,
        title: targetPost?.content,
      });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, stats: { ...p.stats, likes: res.likes }, userInteractions: res.userInteractions }
            : p
        )
      );
    } catch (err) {
      console.error('React error:', err);
    }
  };

  const handleToggleSave = async (postId: string) => {
    if (!requireSignedIn()) return;
    const targetPost = postsRef.current.find((p) => p.id === postId);
    try {
      const res = await api.toggleSavePost(postId);
      if (res.isSaved && targetPost) {
        recordFeedSignal({
          signalType: 'save',
          postId: targetPost.externalId || targetPost.id,
          creatorId: targetPost.author?.id,
          creatorName: targetPost.author?.displayName,
          categoryId: targetPost.categoryId,
          subcategory: targetPost.subcategory,
          title: targetPost.content,
          tags: targetPost.hashtags,
          language: targetPost.language,
        });
      }
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, userInteractions: { ...p.userInteractions, isSaved: res.isSaved } }
            : p
        )
      );
    } catch (err) {
      console.error('Toggle save error:', err);
    }
  };

  const handleSharePost = async (postId: string) => {
    if (!requireSignedIn()) return;
    const targetPost = postsRef.current.find((p) => p.id === postId);
    if (targetPost) {
      recordFeedSignal({
        signalType: 'share',
        postId: targetPost.externalId || targetPost.id,
        creatorId: targetPost.author?.id,
        creatorName: targetPost.author?.displayName,
        categoryId: targetPost.categoryId,
        subcategory: targetPost.subcategory,
        title: targetPost.content,
        tags: targetPost.hashtags,
        language: targetPost.language,
      });
    }
    try {
      const res = await api.sharePost(
        postId,
        undefined,
        targetPost
          ? {
              content: targetPost.content,
              mediaType: targetPost.mediaType,
              mediaUrl: targetPost.mediaUrl,
              thumbnailUrl: targetPost.thumbnailUrl,
              mediaAspectRatio: targetPost.mediaAspectRatio,
              hashtags: targetPost.hashtags,
              source: targetPost.source,
              authorName: targetPost.author?.displayName,
            }
          : undefined
      );
      if (res.success && res.post) {
        const sharedItem = res.post;
        setPosts((prev) => [
          sharedItem,
          ...prev.map((p) =>
            p.id === postId
              ? { ...p, stats: { ...p.stats, shares: res.shares ?? p.stats.shares + 1 } }
              : p
          ),
        ]);
      }
    } catch (err) {
      console.error('Share post error:', err);
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!requireSignedIn()) return;
    try {
      await api.deletePost(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      void refreshCurrentUserCounts();
    } catch (err) {
      console.error('Delete post error:', err);
    }
  };

  const handleEditPost = async (postId: string, content: string, audience?: Post['audience']) => {
    if (!requireSignedIn()) return;
    const res = await api.updatePost(postId, { content, ...(audience ? { audience } : {}) });
    if (res.post) {
      setPosts((prev) => prev.map((p) => (p.id === postId ? res.post : p)));
    }
  };

  const handleReportPost = async (postId: string, reason: string) => {
    if (!requireSignedIn()) return;
    await api.reportPost(postId, { reason });
  };

  const handleBlockUser = async (userId: string) => {
    if (!requireSignedIn()) return;
    await api.toggleBlock(userId);
    setPosts((prev) => prev.filter((p) => p.author.id !== userId));
  };

  const handleStoryViewed = async (storyId: string) => {
    try {
      await api.markStoryViewed(storyId);
      setStories((prev) =>
        prev.map((s) => (s.id === storyId ? { ...s, isViewed: true } : s))
      );
    } catch (err) {
      console.error('Story viewed error:', err);
    }
  };

  const handleDeleteStory = async (storyId: string) => {
    if (!requireSignedIn()) return;
    try {
      await api.deleteStory(storyId);
      setStories((prev) => prev.filter((s) => s.id !== storyId));
    } catch (err) {
      console.error('Delete story error:', err);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!requireSignedIn()) return;
    try {
      await api.markNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (err) {
      console.error('Mark read error:', err);
    }
  };

  const handleAuthSuccess = (user: UserProfile) => {
    setCurrentUser(user);
    if (user.translationPrefs) {
      setTranslationPrefs(user.translationPrefs);
    }
    setAuthToken(api.getToken() || '');
    bootstrapApp();
  };

  const clearUserFeedCaches = () => {
    homeFeedCacheRef.current.saved = { posts: [], page: 1, hasMore: false, ytCursor: '', loadedOnce: false };
    homeFeedCacheRef.current.for_you = { ...homeFeedCacheRef.current.for_you, loadedOnce: false };
  };

  const handleLogout = async () => {
    try {
      await api.logout();
      await signOutFirebase().catch(() => {});
      setCurrentUser(null);
      setAuthToken('');
      setNotifications([]);
      setUnreadMessagesCount(0);
      setExpiredSessionHint(null);
      setFollowedSocialCreators({});
      setFollowedCreatorsForFeed([]);
      clearUserFeedCaches();
      if (feedFilterRef.current === 'saved') {
        setFeedFilter('all');
        feedFilterRef.current = 'all';
      }
      try {
        localStorage.removeItem(LAST_USER_HINT_KEY);
        localStorage.removeItem(BOOT_SNAPSHOT_KEY);
      } catch {
        // ignore
      }
      await bootstrapApp({ preserveExisting: true });
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  const handleAccountDeleted = async () => {
    setCurrentUser(null);
    setAuthToken('');
    setNotifications([]);
    setUnreadMessagesCount(0);
    setExpiredSessionHint(null);
    setFollowedSocialCreators({});
    setFollowedCreatorsForFeed([]);
    clearUserFeedCaches();
    if (feedFilterRef.current === 'saved') {
      setFeedFilter('all');
      feedFilterRef.current = 'all';
    }
    try {
      localStorage.removeItem(LAST_USER_HINT_KEY);
      localStorage.removeItem(BOOT_SNAPSHOT_KEY);
    } catch {
      // ignore
    }
    setActiveNav('home');
    await bootstrapApp({ preserveExisting: true });
  };

  const handleSwitchAccount = async (account: UserProfile) => {
    setCurrentUser(account);
    setAuthToken(api.getToken() || '');
    clearUserFeedCaches();
    await bootstrapApp({ preserveExisting: true });
  };

  // Show loading screen ONLY during initial bootstrap fetch — guests proceed seamlessly after bootstrap completes
  if (isLoadingFeed) {
    return (
      <div className="min-h-screen ml-canvas-bg text-[var(--text-primary)] flex flex-col items-center justify-center p-4">
        <MotherlandLogo size={64} showText={false} className="mb-4 animate-pulse" />
        <h2 className="text-lg font-extrabold tracking-widest text-[var(--accent-primary)]">
          MOTHERLAND
        </h2>
        <p className="text-xs text-[var(--text-secondary)] mt-2">Loading feed...</p>
      </div>
    );
  }

  const unreadNotificationsCount = currentUser ? notifications.filter((n) => !n.isRead).length : 0;
  const firstName = currentUser ? currentUser.displayName.split(' ')[0] || currentUser.username : 'Guest';
  const hasMiniPlayer = Boolean(
    activeWatchVideo && activeNav !== 'ai' && (isWatchMinimized || activeNav !== 'video')
  );

  const openAISection = () => {
    if (activeNav !== 'ai') {
      prevNavBeforeAIRef.current = activeNav;
    }
    pauseAllFeedAutoplay();
    setAutoplaySuspended(true);
    if (shortsPlayerState.isOpen) {
      setShortsPlayerState((prev) => ({ ...prev, isOpen: false }));
    }
    if (activeWatchVideo && !isWatchMinimized) {
      setIsWatchMinimized(true);
    }
    try {
      document.querySelectorAll('video, audio').forEach((el) => {
        const mediaEl = el as HTMLMediaElement;
        if (typeof mediaEl.pause === 'function') mediaEl.pause();
      });
      document.querySelectorAll('iframe[src*="youtube.com"]').forEach((fr) => {
        try {
          (fr as HTMLIFrameElement).contentWindow?.postMessage(
            '{"event":"command","func":"pauseVideo","args":""}',
            '*'
          );
        } catch {
          // ignore cross-origin postMessage failures
        }
      });
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      window.dispatchEvent(new CustomEvent('motherland-pause-all-media'));
    } catch {
      // ignore DOM pause errors
    }
    setActiveNav('ai');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const closeAISection = () => {
    const target = prevNavBeforeAIRef.current && prevNavBeforeAIRef.current !== 'ai'
      ? prevNavBeforeAIRef.current
      : 'home';
    setActiveNav(target);
  };

  // Render inline horizontal Small Video carousel inside Home feed (Facebook Reels muted swipe preview; tap opens with sound)
  const renderHomeShortsStrip = (offset = 0) => {
    const activePostVideoKeys = new Set<string>();
    posts.forEach((p) => {
      if (p.id) activePostVideoKeys.add(p.id);
      if (p.externalId) activePostVideoKeys.add(p.externalId);
    });
    const dedupedHomeShorts = shorts.filter(
      (s) =>
        !activePostVideoKeys.has(s.id) &&
        (!s.youtubeId || (!activePostVideoKeys.has(s.youtubeId) && !activePostVideoKeys.has(`yt_${s.youtubeId}`)))
    );
    return (
      <HomeShortsCarousel
        offset={offset}
        shorts={dedupedHomeShorts.length > 0 ? dedupedHomeShorts : shorts}
        isLoading={isFetchingInitialPosts || isLoadingHomeShorts || isLoadingMoreShorts || isRefreshing}
        error={homeShortsError}
        onRetry={() => void refreshHomeShorts({ forceLoading: true, preserveExisting: false })}
        onOpenShorts={(list, startIdx) => openShortsPlayer(list, startIdx)}
      />
    );
  };

  // Render inline horizontal 9:16 Live Video carousel inside Home feed (muted preview; tap opens Shorts-style Live player)
  const renderHomeLiveStrip = (offset = 0) => (
    <HomeLiveCarousel
      offset={offset}
      liveStreams={liveStreams}
      isLoading={isFetchingInitialPosts || isLoadingHomeLive || isRefreshing}
      onRetry={() => void refreshHomeLive({ forceLoading: true })}
      onOpenLiveAsShorts={(list, startIdx) => openShortsPlayer(list, startIdx)}
      onOpenLiveHub={() => setActiveNav('motherland_live')}
    />
  );

  // Render inline horizontal People Discovery & Friend Requests strip inside Home feed
  const renderHomePeopleStrip = () => {
    const hasRequests = peopleDiscovery.pendingRequests.length > 0;
    const suggestedIds = new Set(peopleDiscovery.suggested.map((p) => p.id));

    // Combine real social creators from /api/social/mixed + distinct YouTube/social authors in loaded homePosts
    const creatorCards: Array<{
      id: string;
      displayName: string;
      username: string;
      avatar: string;
      source: PlatformSource;
      followersCount?: number;
    }> = [];
    const seenCreatorKeys = new Set<string>();
    for (const c of socialCreators) {
      if (!c?.id || suggestedIds.has(c.id) || seenCreatorKeys.has(c.id)) continue;
      seenCreatorKeys.add(c.id);
      creatorCards.push(c);
    }
    for (const p of posts) {
      if (creatorCards.length >= 24) break;
      const author = p?.author;
      if (!author?.id || author.id === currentUser?.id || suggestedIds.has(author.id) || seenCreatorKeys.has(author.id)) {
        continue;
      }
      if (!author.displayName) continue;
      seenCreatorKeys.add(author.id);
      creatorCards.push({
        id: author.id,
        displayName: author.displayName,
        username: author.username || author.displayName.toLowerCase().replace(/\s+/g, '_'),
        avatar: author.avatar || '',
        source: p.source || 'motherland',
      });
    }

    const hasSuggested = peopleDiscovery.suggested.length > 0 || creatorCards.length > 0;

    return (
      <section
        data-testid="home-people-strip"
        data-horizontal-strip="true"
        data-no-pull-refresh="true"
        className="ml-glass rounded-2xl p-3.5 w-full min-w-0"
      >
        <div className="flex items-center justify-between mb-3 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] flex items-center justify-center text-[var(--accent-primary)] shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-sm text-[var(--text-primary)] truncate">
              {hasRequests ? 'Friend Requests & People' : 'People & Creators You May Know'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!requireSignedIn()) return;
              setMessagesInitialTab('friends');
              setIsMessagesOpen(true);
            }}
            className="text-xs font-bold text-[var(--accent-primary)] hover:underline flex items-center gap-0.5 min-h-[36px] px-1 shrink-0"
          >
            <span>See all</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div
          data-horizontal-strip="true"
          className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1 touch-pan-xy"
        >
          {peopleDiscovery.pendingRequests.map((req) => (
            <div
              key={`req-${req.id}`}
              className="flex-shrink-0 w-[166px] rounded-2xl ml-glass ml-floating-tile overflow-hidden snap-start flex flex-col"
            >
              <button
                type="button"
                onClick={() =>
                  setCreatorTarget({
                    userId: req.sender.id,
                    displayName: req.sender.displayName,
                    username: req.sender.username,
                    avatar: req.sender.avatar,
                    source: 'motherland',
                  })
                }
                className="w-full h-28 bg-black/20 overflow-hidden block"
              >
                {req.sender.avatar ? (
                  <img
                    src={req.sender.avatar}
                    alt={req.sender.displayName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-[var(--accent-primary-soft)] flex items-center justify-center text-2xl font-bold text-[var(--accent-primary)]">
                    {req.sender.displayName?.[0] || 'U'}
                  </div>
                )}
              </button>
              <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {req.sender.displayName}
                    </p>
                    <SupportButton
                      creatorId={req.sender.id}
                      source="motherland"
                      displayName={req.sender.displayName}
                      username={req.sender.username}
                      avatar={req.sender.avatar}
                      size="xs"
                    />
                  </div>
                  <p className="text-[10px] text-[var(--accent-gold)] font-semibold truncate">
                    Sent friend request
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!requireSignedIn()) return;
                      await api.respondFriendRequest(req.id, 'accept').catch(() => {});
                      void refreshPeopleDiscovery();
                      void refreshCurrentUserCounts();
                    }}
                    className="flex-1 min-h-[34px] rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-[11px] font-bold"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!requireSignedIn()) return;
                      await api.respondFriendRequest(req.id, 'reject').catch(() => {});
                      void refreshPeopleDiscovery();
                    }}
                    className="w-8 min-h-[34px] rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] flex items-center justify-center"
                    aria-label="Decline request"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {peopleDiscovery.suggested.map((person) => {
            const isSent = Boolean(sentRequestIds[person.id]);
            return (
              <div
                key={`sug-${person.id}`}
                className="flex-shrink-0 w-[166px] rounded-2xl ml-glass ml-floating-tile overflow-hidden snap-start flex flex-col"
              >
                <button
                  type="button"
                  onClick={() =>
                    setCreatorTarget({
                      userId: person.id,
                      displayName: person.displayName,
                      username: person.username,
                      avatar: person.avatar,
                      source: 'motherland',
                    })
                  }
                  className="w-full h-28 bg-black/20 overflow-hidden block"
                >
                  {person.avatar ? (
                    <img
                      src={person.avatar}
                      alt={person.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-[var(--accent-primary-soft)] flex items-center justify-center text-2xl font-bold text-[var(--accent-primary)]">
                      {person.displayName?.[0] || 'U'}
                    </div>
                  )}
                </button>
                <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setCreatorTarget({
                            userId: person.id,
                            displayName: person.displayName,
                            username: person.username,
                            avatar: person.avatar,
                            source: 'motherland',
                          })
                        }
                        className="text-xs font-bold text-[var(--text-primary)] truncate hover:underline text-left cursor-pointer"
                      >
                        {person.displayName}
                      </button>
                      <SupportButton
                        creatorId={person.id}
                        source="motherland"
                        displayName={person.displayName}
                        username={person.username}
                        avatar={person.avatar}
                        size="xs"
                      />
                    </div>
                    <p className="text-[10px] text-[var(--text-secondary)] truncate">
                      @{person.username}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSent}
                    onClick={async () => {
                      if (!requireSignedIn()) return;
                      try {
                        await api.sendFriendRequest(person.id);
                        setSentRequestIds((prev) => ({ ...prev, [person.id]: true }));
                      } catch {
                        // ignore
                      }
                    }}
                    className={`w-full min-h-[34px] rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 ${
                      isSent
                        ? 'ml-flame-box-active text-[var(--text-primary)]'
                        : 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                    }`}
                  >
                    {isSent ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Requested</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add Friend</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}

          {creatorCards.map((creator) => {
            const isFollowingSocial = Boolean(
              (creator.username && followedSocialCreators[`${creator.source}:${creator.username}`]) ||
                followedSocialCreators[`${creator.source}:${creator.id}`] ||
                (creator.displayName && followedSocialCreators[`${creator.source}:${creator.displayName}`])
            );
            return (
              <div
                key={`cr-${creator.source}-${creator.id}`}
                className="flex-shrink-0 w-[166px] rounded-2xl ml-glass ml-floating-tile overflow-hidden snap-start flex flex-col"
              >
                <button
                  type="button"
                  onClick={() =>
                    setCreatorTarget({
                      userId: creator.source === 'youtube' ? undefined : creator.id,
                      channelId: creator.source === 'youtube' ? creator.id : undefined,
                      displayName: creator.displayName,
                      username: creator.username,
                      avatar: creator.avatar,
                      source: creator.source,
                      subscriberCount: creator.followersCount
                        ? `${creator.followersCount.toLocaleString()} followers`
                        : undefined,
                    })
                  }
                  className="relative w-full h-28 bg-black/20 overflow-hidden block"
                >
                  {creator.avatar ? (
                    <img
                      src={creator.avatar}
                      alt={creator.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-[var(--accent-primary-soft)] flex items-center justify-center text-2xl font-bold text-[var(--accent-primary)]">
                      {creator.displayName?.[0] || 'C'}
                    </div>
                  )}
                  <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-lg bg-black/70 backdrop-blur-sm flex items-center justify-center">
                    {creator.source === 'youtube' ? (
                      <Youtube className="w-3.5 h-3.5 text-red-500" />
                    ) : creator.source === 'tiktok' ? (
                      <Music2 className="w-3.5 h-3.5 text-pink-400" />
                    ) : creator.source === 'instagram' ? (
                      <Camera className="w-3.5 h-3.5 text-amber-400" />
                    ) : creator.source === 'facebook' ? (
                      <Globe className="w-3.5 h-3.5 text-blue-400" />
                    ) : creator.source === 'rednote' ? (
                      <BookOpen className="w-3.5 h-3.5 text-rose-400" />
                    ) : creator.source === 'bilibili' ? (
                      <Tv className="w-3.5 h-3.5 text-sky-400" />
                    ) : creator.source === 'douyin' ? (
                      <Flame className="w-3.5 h-3.5 text-cyan-300" />
                    ) : (
                      <Shield className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    )}
                  </span>
                </button>
                <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setCreatorTarget({
                            userId: creator.source === 'youtube' ? undefined : creator.id,
                            channelId: creator.source === 'youtube' ? creator.id : undefined,
                            displayName: creator.displayName,
                            username: creator.username,
                            avatar: creator.avatar,
                            source: creator.source,
                            subscriberCount: creator.followersCount
                              ? `${creator.followersCount.toLocaleString()} followers`
                              : undefined,
                          })
                        }
                        className="text-xs font-bold text-[var(--text-primary)] truncate hover:underline text-left cursor-pointer"
                      >
                        {creator.displayName}
                      </button>
                      <SupportButton
                        creatorId={creator.id}
                        source={creator.source}
                        displayName={creator.displayName}
                        username={creator.username}
                        avatar={creator.avatar}
                        channelId={creator.source === 'youtube' ? creator.id : undefined}
                        externalSupported={isFollowingSocial}
                        size="xs"
                      />
                    </div>
                    <p className="text-[10px] text-[var(--text-secondary)] truncate">
                      @{creator.username}
                    </p>
                  </div>
                  <SupportButton
                    creatorId={creator.id}
                    source={creator.source}
                    displayName={creator.displayName}
                    username={creator.username}
                    avatar={creator.avatar}
                    channelId={creator.source === 'youtube' ? creator.id : undefined}
                    externalSupported={isFollowingSocial}
                    onAfterToggle={() => {
                      void syncFollowedCreatorsState();
                      void refreshCurrentUserCounts();
                    }}
                    size="sm"
                    className="w-full min-h-[34px] rounded-xl"
                  />
                </div>
              </div>
            );
          })}

          {!hasRequests && !hasSuggested && (
            <button
              type="button"
              onClick={() => {
                if (currentUser) {
                  setMessagesInitialTab('friends');
                  setIsMessagesOpen(true);
                } else {
                  setIsAuthOpen(true);
                }
              }}
              className="flex-shrink-0 w-full min-w-[240px] rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] px-4 py-5 flex items-center gap-3 text-left hover:border-[var(--accent-primary-border)] transition-colors"
            >
              <div className="w-11 h-11 rounded-full bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] flex items-center justify-center text-[var(--accent-primary)] shrink-0">
                <UserPlus className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  {currentUser ? 'Find friends in Messenger' : 'Sign in to discover people'}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  {currentUser
                    ? 'Search real accounts or manage requests inside MOTHERLAND Messenger.'
                    : 'Create an account or sign in to add friends.'}
                </p>
              </div>
            </button>
          )}
        </div>
      </section>
    );
  };

  const isDedicatedPlatformView =
    activeNav === 'youtube' ||
    activeNav === 'ai' ||
    activeNav === 'motherland_app' ||
    activeNav === 'bilibili' ||
    activeNav === 'tiktok' ||
    activeNav === 'instagram' ||
    activeNav === 'facebook';

  const handleSelectPlatformFromRail = (platform: PlatformAppId) => {
    setActiveNav(platform);
    if (platform === 'youtube') {
      setYtRefreshSignal((s) => s + 1);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-screen w-full max-w-[100vw] overflow-x-clip ml-canvas-bg text-[var(--text-primary)] font-['Plus_Jakarta_Sans'] flex flex-col selection:bg-[var(--accent-primary)] selection:text-[var(--accent-primary-contrast)] transition-colors">
      {/* Subtle Bidirectional Horizontal Swipe Back Indicator */}
      {edgeSwipePx > 14 && (
        <div
          className="fixed left-2 top-1/2 -translate-y-1/2 z-[70] w-10 h-10 rounded-full bg-[var(--accent-royal)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] flex items-center justify-center shadow-2xl pointer-events-none"
          style={{
            transform: `translate(${Math.min(44, edgeSwipePx * 0.45)}px, -50%) scale(${Math.min(1.08, 0.75 + edgeSwipePx / 160)})`,
            opacity: Math.min(1, edgeSwipePx / 50),
          }}
        >
          <ArrowLeft className="w-4 h-4" />
        </div>
      )}
      {edgeSwipePx < -14 && (
        <div
          className="fixed right-2 top-1/2 -translate-y-1/2 z-[70] w-10 h-10 rounded-full bg-[var(--accent-royal)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] flex items-center justify-center shadow-2xl pointer-events-none"
          style={{
            transform: `translate(${-Math.min(44, Math.abs(edgeSwipePx) * 0.45)}px, -50%) scale(${Math.min(1.08, 0.75 + Math.abs(edgeSwipePx) / 160)})`,
            opacity: Math.min(1, Math.abs(edgeSwipePx) / 50),
          }}
        >
          <ArrowRight className="w-4 h-4" />
        </div>
      )}

      {/* 1. Header (hidden inside full-screen YouTube, AI & dedicated platform views) */}
      {!isDedicatedPlatformView && (
        <Header
          currentUser={currentUser}
          unreadNotifications={unreadNotificationsCount}
          unreadMessages={unreadMessagesCount + peopleDiscovery.pendingRequests.length}
          activePlatform={null}
          isMotherlandLiveActive={activeNav === 'motherland_live'}
          onOpenNotifications={() => {
            if (requireSignedIn()) {
              refreshNotifications();
              setIsNotificationsOpen(true);
            }
          }}
          onOpenMessages={() => {
            if (requireSignedIn()) {
              refreshUnreadMessages();
              setMessagesInitialTab('chats');
              setIsMessagesOpen(true);
            }
          }}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenProfile={() => {
            setActiveNav('profile');
            if (postsRef.current.length === 0) {
              void loadPosts(feedFilterRef.current, true, { preserveExisting: true });
            }
            api.getCurrentUser().then((r) => r.user && setCurrentUser(r.user)).catch(() => {});
          }}
          onOpenAuth={() => setIsAuthOpen(true)}
          onSelectPlatform={handleSelectPlatformFromRail}
          onOpenMotherlandLive={() => {
            setActiveNav('motherland_live');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onLogoClick={() => {
            setActiveNav('home');
            window.scrollTo({ top: 0, behavior: 'smooth' });
            refreshAll();
          }}
        />
      )}

      {/* Main Content Area */}
      <main className={`flex-1 ${isDedicatedPlatformView ? 'pb-0' : hasMiniPlayer ? 'pb-40' : 'pb-24'}`}>
        {/* ========================================================= */}
        {/* TAB 1: HOME FEED (Persists across tab navigation!)        */}
        {/* ========================================================= */}
        <div className={activeNav === 'home' ? '' : 'hidden'}>
          <SectionErrorBoundary sectionName="home">
          <PullToRefresh onRefresh={refreshAll} disabled={isRefreshing || activeNav !== 'home'}>
            <div className="max-w-6xl mx-auto px-2.5 sm:px-4 py-3.5 sm:py-4 grid grid-cols-1 lg:grid-cols-12 gap-5 w-full min-w-0">
              {/* Center Feed Column */}
              <div className="lg:col-span-8 space-y-3.5 min-w-0">
                {/* Quick Create Box (Slim Premium Top Bar) */}
                <div
                  data-testid="home-quick-composer"
                  className="relative overflow-hidden ml-glass rounded-2xl px-3 py-2 sm:px-3.5 sm:py-2.5"
                >
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--accent-primary-border)] to-transparent opacity-75" />
                  {currentUser ? (
                    <>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setActiveNav('profile')}
                          className="flex-shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                          aria-label="Open profile"
                        >
                          {currentUser.avatar ? (
                            <img
                              src={currentUser.avatar}
                              alt={currentUser.displayName}
                              className="w-9 h-9 rounded-full object-cover ring-1 ring-[var(--border-strong)]"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)]/40 flex items-center justify-center text-xs font-bold text-[var(--accent-primary)]">
                              {currentUser.displayName?.[0] || 'U'}
                            </div>
                          )}
                        </button>
                        <button
                          type="button"
                          data-testid="composer-mind-trigger"
                          onClick={() => setCreateModalState({ isOpen: true, initialMode: 'post' })}
                          className="flex-1 min-h-[38px] bg-[var(--bg-surface-alt)]/80 hover:bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary-border)] rounded-full px-3.5 py-1.5 text-left text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                        >
                          What's on your mind, {firstName}?
                        </button>
                      </div>

                      <div className="mt-2 pt-2 border-t border-[var(--border-subtle)]/75 grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          data-testid="composer-photo-btn"
                          onClick={() => setCreateModalState({ isOpen: true, initialMode: 'post' })}
                          className="min-h-[36px] rounded-xl ml-glass-chip flex items-center justify-center gap-1.5 text-xs font-semibold tracking-[0.01em] text-[var(--text-primary)] transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
                        >
                          <ImageIcon className="w-4 h-4 text-[var(--accent-primary)] flex-shrink-0" />
                          <span>Photo</span>
                        </button>

                        <button
                          type="button"
                          data-testid="composer-video-btn"
                          onClick={() =>
                            setVideoPublishState({ isOpen: true, initialDestination: 'select' })
                          }
                          className="min-h-[36px] rounded-xl ml-glass-chip flex items-center justify-center gap-1.5 text-xs font-semibold tracking-[0.01em] text-[var(--text-primary)] transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
                        >
                          <Film className="w-4 h-4 text-[var(--accent-gold)] flex-shrink-0" />
                          <span>Video</span>
                        </button>

                        <button
                          type="button"
                          data-testid="composer-story-btn"
                          onClick={() => setCreateModalState({ isOpen: true, initialMode: 'story' })}
                          className="min-h-[36px] rounded-xl ml-glass-chip flex items-center justify-center gap-1.5 text-xs font-semibold tracking-[0.01em] text-[var(--text-primary)] transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] cursor-pointer"
                        >
                          <PlusCircle className="w-4 h-4 text-rose-500 dark:text-rose-400 flex-shrink-0" />
                          <span>Story</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-3 py-0.5">
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-[var(--text-primary)] truncate">
                          Welcome to MOTHERLAND
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] truncate">
                          Sign in to publish posts, add friends, and chat in real time.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsAuthOpen(true)}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 transition-colors"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>Sign In</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Stories Carousel (Left-to-Right below Quick Create) */}
                <div className="ml-glass rounded-2xl p-2 sm:p-2.5">
                  <StoriesBar
                    currentUser={currentUser}
                    stories={stories}
                    onCreateStory={() => {
                      if (requireSignedIn()) setCreateModalState({ isOpen: true, initialMode: 'story' });
                    }}
                    onStoryViewed={handleStoryViewed}
                    onDeleteStory={handleDeleteStory}
                    onOpenCreator={(c) =>
                      setCreatorTarget({
                        userId: c.id,
                        displayName: c.name,
                        username: c.username,
                        avatar: c.avatar,
                        source: c.source || 'motherland',
                        channelId: c.id,
                      })
                    }
                  />
                </div>

                {/* Feed Filter Tabs (All, For You, MOTHERLAND, Saved) */}
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="flex items-center gap-1 ml-glass p-1 rounded-xl overflow-x-auto no-scrollbar">
                    {(
                      [
                        { key: 'all', label: 'All' },
                        { key: 'for_you', label: 'For You' },
                        { key: 'motherland', label: 'MOTHERLAND' },
                        { key: 'saved', label: 'Saved' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        data-testid={`feed-tab-${tab.key}`}
                        onClick={() => {
                          if (tab.key === 'saved' && !requireSignedIn()) return;
                          handleSelectFeedFilter(tab.key);
                        }}
                        className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                          feedFilter === tab.key
                            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border border-amber-300/40 shadow-sm'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    data-testid="bm-games-hub-btn"
                    onClick={() => {
                      setActiveNav('games');
                      window.scrollTo({ top: 0, behavior: 'auto' });
                    }}
                    className="w-10 h-10 rounded-xl ml-glass-icon text-[var(--text-primary)] flex items-center justify-center transition-all active:scale-95 flex-shrink-0 cursor-pointer"
                    title="BM Games"
                    aria-label="BM Games"
                  >
                    <BmGamesIcon className="w-6 h-6" />
                  </button>
                </div>

              {/* Feed Stream with Interspersed Shorts Discovery Carousels */}
              {(isFetchingInitialPosts || isLoadingHomePosts || isRefreshing) &&
              posts.length === 0 ? (
                <div className="space-y-4">
                  {[0, 1].map((idx) => (
                    <div key={idx} className="ml-glass rounded-2xl p-4 space-y-3 animate-pulse">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[var(--bg-surface-alt)]" />
                        <div className="space-y-1.5 flex-1">
                          <div className="h-3 w-32 rounded bg-[var(--bg-surface-alt)]" />
                          <div className="h-2.5 w-20 rounded bg-[var(--bg-surface-alt)]" />
                        </div>
                      </div>
                      <div className="h-40 w-full rounded-xl bg-[var(--bg-surface-alt)]" />
                    </div>
                  ))}
                  {renderHomeShortsStrip(0)}
                </div>
              ) : posts.length === 0 ? (
                <>
                  {homeFeedError ? (
                    <div className="py-12 text-center ml-glass rounded-2xl p-6 text-[var(--text-secondary)] space-y-3">
                      <p className="text-sm font-semibold text-[var(--accent-danger)] inline-flex items-center gap-1.5 justify-center">
                        <AlertCircle className="w-4 h-4" />
                        <span>{homeFeedError}</span>
                      </p>
                      <div>
                        <button
                          type="button"
                          onClick={() => void loadPosts(feedFilter, true, { preserveExisting: false })}
                          className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry Feed</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="py-14 text-center ml-glass rounded-2xl p-6 text-[var(--text-secondary)]">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {feedFilter === 'saved' ? 'No saved posts yet.' : 'No posts in this feed yet.'}
                      </p>
                      <div className="mt-3 flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => void loadPosts(feedFilter, true, { preserveExisting: false })}
                          className="px-4 py-2 rounded-xl ml-glass hover:bg-[var(--bg-surface-alt)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Refresh</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (requireSignedIn()) {
                              setCreateModalState({ isOpen: true, initialMode: 'post' });
                            }
                          }}
                          className="px-4 py-2 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold"
                        >
                          Create Post
                        </button>
                      </div>
                    </div>
                  )}
                  {renderHomeShortsStrip(0)}
                  {renderHomePeopleStrip()}
                  {renderHomeLiveStrip(0)}
                </>
              ) : (
                <>
                  {posts.map((post, idx) => {
                    const showShortsAfter =
                      (idx === 1 && posts.length >= 2) ||
                      (idx > 10 && (idx - 1) % 12 === 0) ||
                      (posts.length === 1 && idx === 0);
                    const showPeopleAfter =
                      (idx === 3 && posts.length >= 4) ||
                      (posts.length > 0 && posts.length < 4 && idx === posts.length - 1);
                    const showLiveAfter =
                      (idx === 4 && posts.length >= 5) ||
                      (idx > 8 && (idx - 4) % 9 === 0) ||
                      (posts.length >= 1 && posts.length < 5 && idx === posts.length - 1);

                    return (
                      <React.Fragment key={post.id}>
                        <PostCard
                          post={post}
                          currentUser={currentUser}
                          onReact={handleReact}
                          onOpenComments={(id, ytId, meta) => {
                            setAutoplaySuspended(true);
                            setCommentsDrawerState({
                              isOpen: true,
                              postId: id,
                              youtubeVideoId: ytId,
                              source: meta?.source || post.source,
                              externalUrl: meta?.externalUrl || post.originalUrl || post.mediaUrl,
                              originalUrl: meta?.originalUrl || post.originalUrl,
                              title: post.content.substring(0, 40),
                              creatorId: meta?.creatorId || post.author?.id,
                              creatorName: meta?.creatorName || post.author?.displayName,
                              creatorUsername: meta?.creatorUsername || post.author?.username,
                              creatorAvatar: meta?.creatorAvatar || post.author?.avatar,
                              mediaType: meta?.mediaType || post.mediaType,
                              videoUrl: meta?.videoUrl || post.mediaUrl,
                              thumbnailUrl: meta?.thumbnailUrl || post.thumbnailUrl,
                              startTime: meta?.startTime,
                            });
                          }}
                          onToggleSave={handleToggleSave}
                          onSharePost={handleSharePost}
                          onDeletePost={handleDeletePost}
                          onEditPost={handleEditPost}
                          onReportPost={handleReportPost}
                          onBlockUser={handleBlockUser}
                          onOpenCreator={(c) =>
                            setCreatorTarget({
                              userId: c.id,
                              displayName: c.name,
                              username: c.username,
                              avatar: c.avatar,
                              source: c.source || 'motherland',
                              channelId: c.id,
                            })
                          }
                        />
                        {showShortsAfter && renderHomeShortsStrip(idx)}
                        {showPeopleAfter && renderHomePeopleStrip()}
                        {showLiveAfter && renderHomeLiveStrip(idx)}
                      </React.Fragment>
                    );
                  })}

                  {/* Silent Automatic Infinite Scroll Sentinel */}
                  <div ref={homeSentinelRef} className="text-center py-4">
                    {homeFeedError ? (
                      <div className="inline-flex flex-col items-center gap-2 px-4 py-3 rounded-2xl ml-glass">
                        <p className="text-xs text-[var(--accent-danger)] font-semibold flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5" />
                          <span>{homeFeedError}</span>
                        </p>
                        <button
                          type="button"
                          onClick={() => (posts.length === 0 ? loadPosts(feedFilter, true, { preserveExisting: false }) : loadMorePosts(true))}
                          className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      </div>
                    ) : (
                      <div className="h-8" aria-hidden="true" />
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Clean Right Desktop Sidebar */}
            <div className="hidden lg:block lg:col-span-4 space-y-4">
              <div className="ml-glass rounded-2xl p-4 space-y-2.5">
                <h3 className="font-bold text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                  Shortcuts
                </h3>

                <button
                  type="button"
                  onClick={() => {
                    if (requireSignedIn()) {
                      setVideoPublishState({ isOpen: true, initialDestination: 'select' });
                    }
                  }}
                  className="w-full p-2.5 rounded-xl ml-glass-chip text-left flex items-center justify-between transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center shrink-0">
                      <Film className="w-4 h-4 text-[var(--accent-gold)]" />
                    </span>
                    <div>
                      <span className="font-bold text-xs text-[var(--text-primary)] block">
                        Publish Video
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        MOTHERLAND or YouTube
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveNav('video')}
                  className="w-full p-2.5 rounded-xl ml-glass-chip text-left flex items-center justify-between transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center shrink-0">
                      <PlaySquare className="w-4 h-4 text-[var(--accent-primary)]" />
                    </span>
                    <div>
                      <span className="font-bold text-xs text-[var(--text-primary)] block">
                        Video Theater
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        Live streams &amp; long-form watch
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => setIsSocialAppsOpen(true)}
                  data-testid="sidebar-marketplace-btn"
                  className="w-full p-2.5 rounded-xl ml-glass-chip text-left flex items-center justify-between transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center shrink-0">
                      <Compass className="w-4 h-4 text-[var(--accent-primary)]" />
                    </span>
                    <div>
                      <span className="font-bold text-xs text-[var(--text-primary)] block">
                        Marketplace · Social Apps
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        YouTube, Facebook, TikTok, Instagram
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => setActiveNav('youtube')}
                  className="w-full p-2.5 rounded-xl ml-glass-chip text-left flex items-center justify-between transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center shrink-0">
                      <Youtube className="w-4 h-4 text-[#FF0000]" />
                    </span>
                    <div>
                      <span className="font-bold text-xs text-[var(--text-primary)] block">
                        MOTHERLAND YouTube
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        Full YouTube, Shorts &amp; Studio
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </button>
              </div>

              {/* Explore Topics */}
              <div className="ml-glass rounded-2xl p-4 space-y-2.5">
                <h3 className="font-bold text-xs uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>Explore Topics</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveNav('video')}
                  className="w-full p-2.5 rounded-xl hover:bg-[var(--bg-surface-alt)] text-left transition-colors"
                >
                  <span className="text-[10px] text-[var(--accent-primary)] font-bold block">
                    #Creators
                  </span>
                  <span className="text-xs text-[var(--text-primary)] font-semibold block">
                    Community Films &amp; Shorts
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('video')}
                  className="w-full p-2.5 rounded-xl hover:bg-[var(--bg-surface-alt)] text-left transition-colors"
                >
                  <span className="text-[10px] text-[var(--accent-gold)] font-bold block">
                    #Travel4K
                  </span>
                  <span className="text-xs text-[var(--text-primary)] font-semibold block">
                    Nature &amp; Travel Documentaries
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!requireSignedIn()) return;
                    handleSelectFeedFilter('saved');
                  }}
                  className="w-full p-2.5 rounded-xl hover:bg-[var(--bg-surface-alt)] text-left transition-colors flex items-center gap-2"
                >
                  <Bookmark className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span className="text-xs text-[var(--text-primary)] font-semibold">
                    View Saved Posts
                  </span>
                </button>
              </div>
            </div>
            </div>
          </PullToRefresh>
          </SectionErrorBoundary>
        </div>

        {/* Friends & People Discovery are integrated natively inside MOTHERLAND Messenger */}

        {/* ========================================================= */}
        {/* TAB 3: VIDEO (Persists exact state when hidden/Shorts!)   */}
        {/* ========================================================= */}
        <div className={activeNav === 'video' ? '' : 'hidden'}>
          <SectionErrorBoundary sectionName="video" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
          <VideoSection
            currentUser={currentUser}
            isVisible={activeNav === 'video'}
            initialShorts={[]}
            initialLongVideos={longVideos.filter((v) => isLongDurationSeconds(v.duration, v.isLive))}
            youtubeConnected={Boolean(youtubeStatus.configured && youtubeStatus.valid)}
            watchingVideo={activeWatchVideo}
            isWatchMinimized={isWatchMinimized}
            onWatchVideo={(video) => {
              setActiveWatchVideo(video);
              setIsWatchMinimized(false);
            }}
            onMinimizeWatch={() => setIsWatchMinimized(true)}
            onStageAnchorChange={setWatchAnchorElement}
            onUpNextChange={setUpNextWatchVideo}
            onOpenComments={({ postId, youtubeVideoId, title, source, externalUrl, creatorId, creatorName, creatorUsername, creatorAvatar, hasLiveTopStage }) =>
              setCommentsDrawerState({
                isOpen: true,
                postId,
                youtubeVideoId,
                source,
                externalUrl,
                title,
                creatorId,
                creatorName,
                creatorUsername,
                creatorAvatar,
                hasLiveTopStage,
              })
            }
            onOpenPlatformHub={() => setIsPlatformHubOpen(true)}
            onOpenShortsPlayer={(list, idx) => openShortsPlayer(list, idx)}
            onOpenUploadVideo={() => {
              if (requireSignedIn()) {
                setVideoPublishState({ isOpen: true, initialDestination: 'select' });
              }
            }}
            onOpenWatchHistory={() => {
              if (requireSignedIn()) setIsWatchHistoryOpen(true);
            }}
            onOpenCreator={(target) => setCreatorTarget(target)}
            onSupportChanged={() => {
              void refreshCurrentUserCounts();
              void syncFollowedCreatorsState();
            }}
            refreshSignal={videoRefreshSignal}
          />
          </SectionErrorBoundary>
        </div>

        {/* ========================================================= */}
        {/* TAB 4: MENU HUB                                           */}
        {/* ========================================================= */}
        {activeNav === 'menu' && (
          <SectionErrorBoundary sectionName="menu" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
          <MenuView
            currentUser={currentUser}
            theme={theme}
            onToggleTheme={toggleTheme}
            unreadNotifications={unreadNotificationsCount}
            unreadMessages={unreadMessagesCount}
            youtubeKeyConnected={Boolean(youtubeStatus.configured && youtubeStatus.valid)}
            onOpenProfile={() => setActiveNav('profile')}
            onOpenFriends={() => {
              if (requireSignedIn()) {
                setMessagesInitialTab('friends');
                setIsMessagesOpen(true);
              }
            }}
            onOpenSavedPosts={() => {
              if (!requireSignedIn()) return;
              setActiveNav('home');
              handleSelectFeedFilter('saved');
            }}
            onOpenNotifications={() => {
              if (requireSignedIn()) setIsNotificationsOpen(true);
            }}
            onOpenMessages={() => {
              if (requireSignedIn()) {
                setMessagesInitialTab('chats');
                setIsMessagesOpen(true);
              }
            }}
            onOpenYouTubePublish={() => {
              if (requireSignedIn()) {
                setVideoPublishState({ isOpen: true, initialDestination: 'youtube' });
              }
            }}
            onOpenSocialApps={() => setIsSocialAppsOpen(true)}
            onOpenPlatformHub={() => setIsPlatformHubOpen(true)}
            onOpenWatchHistory={() => {
              if (requireSignedIn()) setIsWatchHistoryOpen(true);
            }}
            onOpenMotherlandLive={() => {
              setActiveNav('motherland_live');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenServerManagement={() => setIsServerModalOpen(true)}
            onUserUpdated={(updated) => setCurrentUser(updated)}
            onPlayOfflineVideo={(video) => {
              setActiveWatchVideo(video);
              setIsWatchMinimized(false);
              setActiveNav('video');
            }}
            onPlayOfflineShort={(short, list) => {
              const idx = list.findIndex((s) => s.id === short.id);
              openShortsPlayer(list.length > 0 ? list : [short], idx >= 0 ? idx : 0);
            }}
            posts={posts}
            onAuthSuccess={handleAuthSuccess}
            onOpenAuth={() => setIsAuthOpen(true)}
            onLogout={handleLogout}
          />
          </SectionErrorBoundary>
        )}

        {/* ========================================================= */}
        {/* TAB 5: PROFILE                                            */}
        {/* ========================================================= */}
        {activeNav === 'profile' && (
          <SectionErrorBoundary sectionName="profile" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
          <ProfileView
            currentUser={currentUser}
            userPosts={posts}
            userShorts={shorts}
            userLongVideos={longVideos}
            onProfileUpdated={(updated) => setCurrentUser(updated)}
            onOpenPlatformHub={() => setIsPlatformHubOpen(true)}
            onOpenComments={(id, ytId, meta) =>
              setCommentsDrawerState({
                isOpen: true,
                postId: id,
                youtubeVideoId: ytId,
                source: meta?.source,
                externalUrl: meta?.externalUrl,
                originalUrl: meta?.originalUrl,
                creatorId: meta?.creatorId,
                creatorName: meta?.creatorName,
                creatorUsername: meta?.creatorUsername,
                creatorAvatar: meta?.creatorAvatar,
                mediaType: meta?.mediaType,
                videoUrl: meta?.videoUrl,
                thumbnailUrl: meta?.thumbnailUrl,
                startTime: meta?.startTime,
              })
            }
            onReact={handleReact}
            onToggleSave={handleToggleSave}
            onSharePost={handleSharePost}
            onDeletePost={handleDeletePost}
            onEditPost={handleEditPost}
            onReportPost={handleReportPost}
            onBlockUser={handleBlockUser}
            onOpenCreator={(c) =>
              setCreatorTarget({
                userId: c.id,
                displayName: c.name,
                username: c.username,
                avatar: c.avatar,
                source: c.source || 'motherland',
                channelId: c.channelId || c.id,
              })
            }
            onOpenAuthModal={() => setIsAuthOpen(true)}
            onLogout={handleLogout}
            onAccountDeleted={handleAccountDeleted}
            onSwitchAccount={handleSwitchAccount}
          />
          </SectionErrorBoundary>
        )}
        {/* ========================================================= */}
        {/* TAB 6: MOTHERLAND YOUTUBE FULL EXPERIENCE                 */}
        {/* ========================================================= */}
        {activeNav === 'youtube' && (
          <SectionErrorBoundary sectionName="youtube" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
          <YouTubeFullExperience
            onBackToMotherland={() => navigateToHome({ scrollMode: 'restore' })}
            refreshSignal={ytRefreshSignal}
          />
          </SectionErrorBoundary>
        )}

        {/* ========================================================= */}
        {/* DEDICATED PLATFORM EXPERIENCES                            */}
        {/* (Motherland -> YouTube -> Bilibili -> TikTok -> IG -> FB) */}
        {/* ========================================================= */}
        {(activeNav === 'motherland_app' ||
          activeNav === 'bilibili' ||
          activeNav === 'tiktok' ||
          activeNav === 'instagram' ||
          activeNav === 'facebook') &&
          (() => {
            const sharedPlatformProps = {
              currentUser,
              stories,
              shorts,
              onBackToSuperApp: () => navigateToHome({ scrollMode: 'restore' }),
              onSelectPlatform: handleSelectPlatformFromRail,
              onOpenAuth: () => setIsAuthOpen(true),
              onOpenCreate: (mode: 'menu' | 'post' | 'story' | 'short' = 'menu') => {
                if (requireSignedIn()) {
                  setCreateModalState({ isOpen: true, initialMode: mode });
                }
              },
              onOpenVideoPublish: () => {
                if (requireSignedIn()) {
                  setVideoPublishState({ isOpen: true, initialDestination: 'select' });
                }
              },
              onOpenMessages: () => {
                if (requireSignedIn()) {
                  refreshUnreadMessages();
                  setMessagesInitialTab('chats');
                  setIsMessagesOpen(true);
                }
              },
              isCommentsOpen: commentsDrawerState.isOpen,
              onOpenComments: (meta: {
                postId?: string;
                youtubeVideoId?: string;
                source?: PlatformSource;
                externalUrl?: string;
                originalUrl?: string;
                title?: string;
                creatorId?: string;
                creatorName?: string;
                creatorUsername?: string;
                creatorAvatar?: string;
                mediaType?: 'image' | 'video' | 'none' | 'text';
                videoUrl?: string;
                thumbnailUrl?: string;
                startTime?: number;
                hasLiveTopStage?: boolean;
              }) =>
                setCommentsDrawerState({
                  isOpen: true,
                  ...meta,
                }),
              onOpenCreator: (c: {
                id: string;
                name: string;
                username?: string;
                avatar?: string;
                source?: PlatformSource;
                channelId?: string;
              }) =>
                setCreatorTarget({
                  userId: c.id,
                  displayName: c.name,
                  username: c.username,
                  avatar: c.avatar,
                  source: c.source || 'motherland',
                  channelId: c.channelId || c.id,
                }),
              onOpenShortsPlayer: (list: ShortVideo[], initialIndex: number) =>
                openShortsPlayer(list, initialIndex),
              onReact: handleReact,
              onToggleSave: handleToggleSave,
              onSharePost: handleSharePost,
              onDeletePost: handleDeletePost,
              onEditPost: handleEditPost,
              onReportPost: handleReportPost,
              onBlockUser: handleBlockUser,
            };

            const node =
              activeNav === 'motherland_app' ? (
                <MotherlandNativeAppView {...sharedPlatformProps} />
              ) : activeNav === 'bilibili' ? (
                <BilibiliAppView {...sharedPlatformProps} />
              ) : activeNav === 'tiktok' ? (
                <TikTokAppView {...sharedPlatformProps} />
              ) : activeNav === 'instagram' ? (
                <InstagramAppView {...sharedPlatformProps} />
              ) : (
                <FacebookAppView {...sharedPlatformProps} />
              );

            return (
              <SectionErrorBoundary
                key={activeNav}
                sectionName={activeNav}
                onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}
              >
                {node}
              </SectionErrorBoundary>
            );
          })()}

        {/* ========================================================= */}
        {/* TAB 7: MOTHERLAND LIVE (LIVE TV, MOVIES & DRAMA)          */}
        {/* ========================================================= */}
        {activeNav === 'motherland_live' && (
          <SectionErrorBoundary sectionName="motherland_live" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
          <MotherlandLiveView
            currentUser={currentUser}
            onBack={() => navigateToHome({ scrollMode: 'restore' })}
            onOpenAuth={() => setIsAuthOpen(true)}
          />
          </SectionErrorBoundary>
        )}

        {/* ========================================================= */}
        {/* TAB 8: MOTHERLAND GAMES HUB (BM GAMES)                    */}
        {/* ========================================================= */}
        {activeNav === 'games' && (
          <SectionErrorBoundary sectionName="games" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
          <GamesHubView
            currentUser={currentUser}
            sendWsEvent={sendWsEvent}
            subscribeSpyEvents={subscribeSpyEvents}
            unreadMessagesCount={unreadMessagesCount}
            onlineUsersMap={onlineUsersMap}
            onOpenMessenger={(tab) => {
              if (!requireSignedIn()) return;
              setMessagesInitialTab(tab || 'chats');
              setIsMessagesOpen(true);
            }}
            onOpenChatWithUser={(userId) => {
              if (!requireSignedIn()) return;
              setChatTargetUserId(userId);
              setIsMessagesOpen(true);
            }}
            onViewUserProfile={(u) =>
              setCreatorTarget({
                userId: u.userId,
                displayName: u.displayName,
                username: u.username,
                avatar: u.avatar,
                source: 'motherland',
              })
            }
            onBack={() => navigateToHome({ scrollMode: 'restore' })}
            onRequireAuth={() => setIsAuthOpen(true)}
          />
          </SectionErrorBoundary>
        )}

        {/* ========================================================= */}
        {/* TAB 9: BOOKS, LITERATURE & EDUCATION HUB                  */}
        {/* ========================================================= */}
        {activeNav === 'books' && (
          <SectionErrorBoundary sectionName="books" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
            <BooksAppView onBack={() => navigateToHome({ scrollMode: 'restore' })} />
          </SectionErrorBoundary>
        )}

        {/* ========================================================= */}
        {/* TAB 10: MOVIES, DRAMA & WEB SERIES HUB                    */}
        {/* ========================================================= */}
        {activeNav === 'movies' && (
          <SectionErrorBoundary sectionName="movies" onBackToHome={() => navigateToHome({ scrollMode: 'restore' })}>
            <MoviesAppView
              onBack={() => navigateToHome({ scrollMode: 'restore' })}
              currentUser={currentUser}
              onOpenAuth={() => setIsAuthOpen(true)}
            />
          </SectionErrorBoundary>
        )}
      </main>

      {/* Persistent Zero-Restart Watch Player + Floating Docked Mini-Player */}
      <PersistentWatchPlayer
        video={activeWatchVideo}
        upNextVideo={
          upNextWatchVideo ||
          longVideos.find((v) => v.id !== activeWatchVideo?.id) ||
          null
        }
        isMinimized={isWatchMinimized}
        isFullWatchVisible={activeNav === 'video' && !isWatchMinimized}
        isCommentsOpen={commentsDrawerState.isOpen}
        isPausedByOverlay={
          shortsPlayerState.isOpen ||
          activeNav === 'ai' ||
          activeNav === 'youtube' ||
          activeNav === 'games' ||
          activeNav === 'motherland_live' ||
          activeNav === 'books' ||
          activeNav === 'movies'
        }
        anchorElement={watchAnchorElement}
        onMinimize={() => setIsWatchMinimized(true)}
        onExpand={() => {
          setActiveNav('video');
          setIsWatchMinimized(false);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onClose={() => {
          setActiveWatchVideo(null);
          setIsWatchMinimized(false);
          if (typeof window !== 'undefined' && /^\/video\//.test(window.location.pathname)) {
            window.history.replaceState(null, '', '/');
          }
        }}
        onPlaybackError={(failedVideo) => {
          const next = longVideosRef.current.find(
            (v) => v.id !== failedVideo.id && (!failedVideo.youtubeId || v.youtubeId !== failedVideo.youtubeId)
          );
          setActiveWatchVideo(next || null);
        }}
      />

      {/* 2. Bottom Navigation */}
      {!isDedicatedPlatformView && (
        <BottomNav
          activeTab={shortsPlayerState.isOpen ? 'shorts' : activeNav}
          onTabChange={(tab) => activateMainNavTab(tab)}
          onOpenCreate={() => {
            if (requireSignedIn()) {
              setCreateModalState({ isOpen: true, initialMode: 'menu' });
            }
          }}
        />
      )}

      {/* Floating Tiny Icon-Only MOTHERLAND AI Emblem above MENU button */}
      {!isDedicatedPlatformView && !shortsPlayerState.isOpen && (
        <MotherlandAILogo onClick={openAISection} />
      )}

      {/* Full Dedicated MOTHERLAND Master AI Section */}
      <SectionErrorBoundary sectionName="ai" onBackToHome={closeAISection}>
        <MotherlandAIWorkspace
          isOpen={isAIOpen}
          onClose={closeAISection}
          currentUser={currentUser}
        />
      </SectionErrorBoundary>

      {/* 3. Create Hub Modal */}
      {currentUser && (
        <CreateModal
          isOpen={createModalState.isOpen}
          onClose={() => setCreateModalState((prev) => ({ ...prev, isOpen: false }))}
          currentUser={currentUser}
          initialMode={createModalState.initialMode}
          onOpenVideoPublish={() => {
            setCreateModalState({ isOpen: false, initialMode: 'menu' });
            setVideoPublishState({ isOpen: true, initialDestination: 'select' });
          }}
          onPostCreated={(createdPost) => {
            if (createdPost) {
              void syncPostToCloud(createdPost);
            }
            void loadPosts(feedFilterRef.current, true, { preserveExisting: true });
            void refreshCurrentUserCounts();
          }}
          onStoryCreated={() =>
            api
              .getStories()
              .then((res) => {
                if (Array.isArray(res.stories) && res.stories.length > 0) setStories(res.stories);
              })
              .catch(() => {})
          }
          onShortCreated={() => {
            void refreshHomeShorts({ forceLoading: false, preserveExisting: true });
            void refreshCurrentUserCounts();
          }}
        />
      )}

      {/* 4. Dual Video Publishing Modal */}
      {currentUser && (
        <VideoPublishFlow
          isOpen={videoPublishState.isOpen}
          onClose={() => setVideoPublishState((prev) => ({ ...prev, isOpen: false }))}
          currentUser={currentUser}
          initialDestination={videoPublishState.initialDestination}
          onMotherlandVideoCreated={() => {
            api
              .getLongVideos()
              .then((res) => {
                if (Array.isArray(res.videos) && res.videos.length > 0) setLongVideos(res.videos);
              })
              .catch(() => {});
            void loadPosts(feedFilterRef.current, true, { preserveExisting: true });
            void refreshCurrentUserCounts();
          }}
          onMotherlandPostCreated={() => {
            void loadPosts(feedFilterRef.current, true, { preserveExisting: true });
            void refreshCurrentUserCounts();
          }}
          onYouTubeConnectionChanged={() => bootstrapApp({ preserveExisting: true })}
        />
      )}

      {/* 5. Shared Full-Screen Shorts Player Modal */}
      {(() => {
        const isLiveShortsSession = shortsPlayerState.list.some((s) => Boolean(s.isLive));
        return (
          <ShortsPlayerModal
            isOpen={shortsPlayerState.isOpen}
            isCommentsOpen={commentsDrawerState.isOpen}
            shorts={shortsPlayerState.list}
            initialIndex={shortsPlayerState.initialIndex}
            onClose={closeShortsPlayer}
            onHorizontalSwipe={(dir) => {
              activateMainNavTab(dir === 'next' ? 'books' : 'home', { fromSwipe: true });
            }}
            onLoadMore={isLiveShortsSession ? undefined : handleLoadMoreShorts}
            isLoadingMore={isLiveShortsSession ? false : isLoadingMoreShorts}
            hasMoreShorts={isLiveShortsSession ? false : shortsHasMore}
            exhaustedNotice={isLiveShortsSession ? '' : shortsExhaustedNotice}
            onOpenComments={({ postId, youtubeVideoId, title, source, externalUrl, creatorId, creatorName, creatorUsername, creatorAvatar, hasLiveTopStage }) =>
              setCommentsDrawerState({
                isOpen: true,
                postId,
                youtubeVideoId,
                source,
                externalUrl,
                title,
                creatorId,
                creatorName,
                creatorUsername,
                creatorAvatar,
                hasLiveTopStage,
              })
            }
            onOpenCreator={(target) => setCreatorTarget(target)}
            onSupportChanged={() => {
              void refreshCurrentUserCounts();
              void syncFollowedCreatorsState();
            }}
          />
        );
      })()}

      {/* 6. Comments Drawer */}
      <CommentsDrawer
        isOpen={commentsDrawerState.isOpen}
        onClose={() => setCommentsDrawerState({ isOpen: false })}
        postId={commentsDrawerState.postId}
        youtubeVideoId={commentsDrawerState.youtubeVideoId}
        source={commentsDrawerState.source}
        externalUrl={commentsDrawerState.externalUrl}
        originalUrl={commentsDrawerState.originalUrl}
        title={commentsDrawerState.title}
        creatorId={commentsDrawerState.creatorId}
        creatorName={commentsDrawerState.creatorName}
        creatorUsername={commentsDrawerState.creatorUsername}
        creatorAvatar={commentsDrawerState.creatorAvatar}
        mediaType={commentsDrawerState.mediaType}
        videoUrl={commentsDrawerState.videoUrl}
        thumbnailUrl={commentsDrawerState.thumbnailUrl}
        startTime={commentsDrawerState.startTime}
        hasLiveTopStage={commentsDrawerState.hasLiveTopStage}
        currentUser={currentUser}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenCreator={(c) =>
          setCreatorTarget({
            userId: c.id,
            displayName: c.name,
            username: c.username,
            avatar: c.avatar,
            source: c.source || 'motherland',
            channelId: c.id,
          })
        }
      />

      {/* 7. MOTHERLAND Messenger Drawer (Chats, Friends, Requests, Suggestions & Calls) */}
      <MessagesDrawer
        isOpen={isMessagesOpen}
        onClose={() => setIsMessagesOpen(false)}
        currentUser={currentUser}
        targetUserId={chatTargetUserId}
        initialTab={messagesInitialTab}
        friendsRefreshSignal={friendsRefreshSignal}
        onRefreshUser={() => {
          void refreshPeopleDiscovery();
          void refreshCurrentUserCounts();
        }}
        onClearTargetUser={() => setChatTargetUserId(null)}
        onUnreadCountChange={(totalUnread) => setUnreadMessagesCount(totalUnread)}
        realtimeSignal={messagesRealtimeSignal}
        incomingRealtimeMessage={incomingRealtimeMessage}
        onlineUsersMap={onlineUsersMap}
        typingMap={typingMap}
        onOpenAuth={() => setIsAuthOpen(true)}
        sendWsEvent={sendWsEvent}
        onStartCall={startCall}
      />

      {/* 8. Notifications Drawer */}
      <NotificationsDrawer
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={notifications}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onRefreshNotifications={refreshNotifications}
      />

      {/* 9. Platform Integrations & API Hub Modal */}
      <PlatformHubModal
        isOpen={isPlatformHubOpen}
        onClose={() => setIsPlatformHubOpen(false)}
        isOwner={currentUser?.role === 'owner'}
        adapters={adapters}
        youtubeStatus={youtubeStatus}
        onKeyUpdated={bootstrapApp}
      />

      {/* 10. Authentication & Account Switcher Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onAuthSuccess={handleAuthSuccess}
        expiredSessionHint={expiredSessionHint}
      />

      {/* 11. Marketplace · Social Apps */}
      <SocialAppsHub
        isOpen={isSocialAppsOpen}
        onClose={() => setIsSocialAppsOpen(false)}
      />

      {/* 12. Real-Time WebRTC Audio / Video Call Overlay */}
      <CallOverlay
        call={activeCall}
        localStream={localStream}
        remoteStream={remoteStream}
        onAccept={acceptIncomingCall}
        onDecline={declineIncomingCall}
        onEnd={endCall}
        onToggleMute={toggleMute}
        onToggleCamera={toggleCamera}
        onSwitchCamera={switchCamera}
        onSwitchToAudioOnly={switchToAudioOnly}
      />

      {/* 13. Universal Always-Accessible Search Modal */}
      <SearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        cachedPosts={posts}
        cachedShorts={shorts}
        cachedLongVideos={longVideos}
        cachedCreators={socialCreators}
        onWatchVideo={(video) => {
          setIsSearchOpen(false);
          setActiveWatchVideo(video);
          setIsWatchMinimized(false);
          setActiveNav('video');
        }}
        onOpenShortsPlayer={(list, idx) => {
          setIsSearchOpen(false);
          openShortsPlayer(list, idx);
        }}
        onOpenCreator={(user) => {
          setIsSearchOpen(false);
          setCreatorTarget({
            userId: user.id,
            displayName: user.displayName,
            username: user.username,
            avatar: user.avatar,
            source: 'motherland',
          });
        }}
        onOpenSocialCreator={(account) => {
          setIsSearchOpen(false);
          setCreatorTarget({
            userId: account.userId || account.id,
            channelId: account.channelId,
            displayName: account.displayName,
            username: account.username,
            avatar: account.avatar,
            source: account.source,
            subscriberCount: account.subscriberCount,
          });
        }}
      />

      {/* 14. Watch History Modal (Revisit 7-Day Suppressed Videos) */}
      <WatchHistoryModal
        isOpen={isWatchHistoryOpen}
        onClose={() => setIsWatchHistoryOpen(false)}
        onPlayHistoryItem={(item) => {
          setIsWatchHistoryOpen(false);
          if (item.videoType === 'short') {
            openShortsPlayer(
              [
                {
                  id: item.videoId,
                  source: item.source === 'youtube' ? 'youtube' : 'motherland',
                  youtubeId: item.youtubeId,
                  videoUrl: '',
                  thumbnailUrl: item.thumbnailUrl || '',
                  title: item.title,
                  caption: item.title,
                  hashtags: [],
                  creator: {
                    id: 'history',
                    name: item.channelTitle || 'Creator',
                    username: 'creator',
                    avatar: '',
                  },
                  stats: { likes: 0, comments: 0, shares: 0, views: 0 },
                  createdAt: item.lastViewedAt,
                },
              ],
              0
            );
          } else {
            setActiveWatchVideo({
              id: item.videoId,
              source: item.source === 'youtube' ? 'youtube' : 'motherland',
              youtubeId: item.youtubeId,
              thumbnailUrl: item.thumbnailUrl || '',
              title: item.title,
              description: '',
              duration: item.duration || '0:00',
              channel: {
                id: 'history',
                title: item.channelTitle || 'Creator',
                avatar: '',
              },
              stats: { views: 0, likes: 0, comments: 0 },
              publishedAt: new Date(item.lastViewedAt).toLocaleDateString(),
            });
            setIsWatchMinimized(false);
            setActiveNav('video');
          }
        }}
      />

      {/* 15. Clickable Creator Profile Modal */}
      <CreatorProfileModal
        target={creatorTarget}
        currentUser={currentUser}
        onClose={() => setCreatorTarget(null)}
        onOpenAuth={() => setIsAuthOpen(true)}
        onOpenChatWithUser={(userId) => {
          setCreatorTarget(null);
          if (!requireSignedIn()) return;
          setChatTargetUserId(userId);
          setIsMessagesOpen(true);
        }}
        onPlayVideo={(video) => {
          setCreatorTarget(null);
          setActiveWatchVideo(video);
          setIsWatchMinimized(false);
          setActiveNav('video');
        }}
        onPlayShort={(shortList, index) => {
          setCreatorTarget(null);
          openShortsPlayer(shortList, index);
        }}
        onSupportChanged={() => {
          void refreshCurrentUserCounts();
          void syncFollowedCreatorsState();
        }}
      />

      {/* 16. Multi-Server Registry & Owner Config Chat Modal */}
      <ServerManagementModal
        isOpen={isServerModalOpen}
        onClose={() => setIsServerModalOpen(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
