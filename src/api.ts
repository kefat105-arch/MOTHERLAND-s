/**
 * MOTHERLAND Super App - API Client Service
 */

import type {
  UserProfile,
  PlatformSource,
  Post,
  Story,
  ShortVideo,
  LongVideo,
  SearchAccountResult,
  YouTubeCommentThread,
  YouTubeOAuthStatus,
  YouTubeUploadResult,
  Conversation,
  ChatMessage,
  FriendRequest,
  NotificationItem,
  PlatformAdapterInfo,
  PublishingJob,
  RegisterPayload,
  LoginPayload,
  AuthResult,
  CallRecord,
  DraftPost,
  SavedVideoItem,
  WatchHistoryRecord,
  ChatAttachment,
  ChatReplySnapshot,
  UserPrivacySettings,
  NotificationPreferences,
  DeviceSessionInfo,
  ServerRegistryEntry,
  ServerSwitchHistoryEntry,
  AdminConfigChatMessage,
  TranslationPreferences,
  GameCatalogEntry,
  LiveSpyCapacity,
  LiveSpyPublicState,
  LiveSpySecretAssignment,
  RecommendationSignalPayload,
  FollowedCreatorRecord,
} from './types';
import type {
  CoinTransaction,
  ExplorePlayerCard,
  ExploreProfileSettings,
  GameCenterCatalogItem,
  GameRoomFullState,
  GameRoomSummary,
  GameTaskItem,
  RankingEntry,
  RecentlyPlayedEntry,
  VoiceRoomFullState,
  VoiceRoomSummary,
} from './types/gameCenter';
export type {
  BookCategory,
  EducationCountry,
  EducationClassLevel,
  BookCatalogItem,
  BookChapterLink,
  BookReaderContent,
  MovieRegion,
  MovieGenre,
  MovieFormatType,
  MovieCatalogItem,
  MovieDetailResult,
} from './server/booksAndMoviesEngine';
export type {
  QuranSurahMeta,
  QuranAyah,
  QuranSurahData,
} from './server/quranEngine';
import type {
  BookCategory,
  EducationCountry,
  EducationClassLevel,
  BookCatalogItem,
  BookReaderContent,
  MovieRegion,
  MovieGenre,
  MovieFormatType,
  MovieCatalogItem,
  MovieDetailResult,
} from './server/booksAndMoviesEngine';
import type {
  QuranSurahMeta,
  QuranSurahData,
} from './server/quranEngine';
import {
  getCrossExcludeHeaderValue,
  getSectionExcludeIdsSet,
  getSuppressedIdsHeaderValue,
  getRecentlyShownIds,
  getSessionSeed,
  isIdInExclusionSet,
  isLongDurationSeconds,
  parseMediaDurationSeconds,
  recordShownFeedIds,
  type FeedShownBucket,
} from './services/watchSuppression';
import {
  getStoredUserCountry,
  setStoredUserCountry,
} from './services/countryCatalog';
import {
  isFollowedCreatorForFeed,
  recordFeedSignal,
  setFollowedCreatorsForFeed,
} from './services/feedIntelligence';
import { detectContentLanguage } from './shared/videoCategories';
import {
  isAppOnline,
  isMotherlandServerAvailable,
  probeMotherlandServerQuick,
  markConnectivityOffline,
  markMotherlandServerOffline,
  markMotherlandServerOnline,
  getOfflinePosts,
  getOfflineStories,
  getOfflineShorts,
  getOfflineLongVideos,
  mirrorOnlinePosts,
  mirrorOnlineStories,
  mirrorOnlineShorts,
  mirrorOnlineLongVideos,
} from './services/offlineVideoEngine';
import { directYouTubeService } from './services/directYouTubeService';
import { prefetchVideoDubbing } from './services/videoVoiceDubbingService';
import { warmVideoStreamFast } from './utils/instantVideoPreloader';
import {
  addLocalLiveComment,
  addLocalPostComment,
  claimLocalGameCenterTask,
  convertRobloxToGameCenterCatalog,
  deleteLocalCustomGameItem,
  deleteLocalDraft,
  deleteLocalPost,
  deleteLocalWatchHistoryItem,
  getLocalCustomGamesList,
  getLocalDrafts,
  getLocalGameCenterOverview,
  getLocalGameCenterRankings,
  getLocalLiveChannelSocial,
  getLocalLivePrefs,
  getLocalPostComments,
  getLocalPosts,
  getLocalSavedCollection,
  getLocalWatchHistory,
  isBackendUnavailableError,
  isBackendUnavailableStatus,
  markLocalStoryViewed,
  recordLocalGameCenterPlayed,
  recordLocalLiveRecent,
  recordLocalWatchProgress,
  saveLocalCustomGameItem,
  saveLocalDraft,
  SERVERLESS_GAMES_CATALOG,
  toggleLocalLiveFavorite,
  toggleLocalLiveLike,
  toggleLocalPostReaction,
  toggleLocalSavePost,
  toggleLocalSaveVideo,
} from './services/serverlessFallbackStore';
import {
  getServerlessLiveCatalog,
  resolveServerlessYoutubeLive,
} from './services/serverlessLiveTvService';
import {
  mirrorTikTokData,
  directTikTokService,
} from './services/directTikTokService';
import {
  directMetaSocialService,
  mirrorMetaSocialData,
} from './services/directMetaSocialService';
import {
  directChineseSocialService,
  mirrorChineseSocialData,
} from './services/directChineseSocialService';
import { standaloneSocialFeedService } from './services/standaloneSocialFeedService';
import {
  compactStorageImage,
  safeStorageSetItem,
} from './utils/safeStorage';
import { filterPlayableVideos } from './services/brokenVideoGuard';

const API_BASE = '/api';
const TOKEN_KEY = 'motherland_auth_token';
const REFRESH_TOKEN_KEY = 'motherland_refresh_token';
const CACHED_USER_KEY = 'motherland_cached_user_profile';
const SAVED_ACCOUNTS_KEY = 'motherland_saved_accounts';
const GOOGLE_AUTH_STORAGE_KEY = 'motherland_google_youtube_auth_v3';
let lastSocialEndpointFailAt = 0;

export interface SavedAccountItem {
  id: string;
  username: string;
  displayName: string;
  avatar: string;
  role?: string;
  token: string;
  refreshToken?: string;
}

export function getStoredAuthToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAuthToken(token: string): void {
  try {
    if (token) {
      safeStorageSetItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getStoredRefreshToken(): string {
  try {
    return localStorage.getItem(REFRESH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredRefreshToken(refreshToken: string): void {
  try {
    if (refreshToken) {
      safeStorageSetItem(REFRESH_TOKEN_KEY, refreshToken);
    } else {
      localStorage.removeItem(REFRESH_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getCachedUserProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.id ? (parsed as UserProfile) : null;
  } catch {
    return null;
  }
}

export function setCachedUserProfile(user: UserProfile | null): void {
  try {
    if (user && user.id) {
      const compactUser: UserProfile = {
        ...user,
        avatar: compactStorageImage(user.avatar),
        coverImage: compactStorageImage(user.coverImage),
      };
      safeStorageSetItem(CACHED_USER_KEY, JSON.stringify(compactUser));
    } else {
      localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAllAuthStorage(): void {
  setStoredAuthToken('');
  setStoredRefreshToken('');
  setCachedUserProfile(null);
}

export function getSavedAccounts(): SavedAccountItem[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveAccount(user: UserProfile, token: string, refreshToken?: string): void {
  try {
    const prev = getSavedAccounts();
    const existing = prev.find((a) => a.id === user.id);
    const sanitizedPrev = prev
      .filter((a) => a.id !== user.id)
      .map((a) => ({
        ...a,
        avatar: compactStorageImage(a.avatar),
      }));
    const accounts: SavedAccountItem[] = [
      {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        avatar: compactStorageImage(user.avatar),
        role: user.role,
        token,
        refreshToken: refreshToken || existing?.refreshToken || getStoredRefreshToken() || undefined,
      },
      ...sanitizedPrev,
    ];

    for (const maxCount of [5, 3, 2, 1]) {
      const slice = accounts.slice(0, maxCount);
      if (safeStorageSetItem(SAVED_ACCOUNTS_KEY, JSON.stringify(slice))) {
        return;
      }
    }

    // Last-resort minimal entry without avatars/extra metadata
    safeStorageSetItem(
      SAVED_ACCOUNTS_KEY,
      JSON.stringify([
        {
          id: accounts[0].id,
          username: accounts[0].username,
          displayName: accounts[0].displayName,
          avatar: '',
          role: accounts[0].role,
          token: accounts[0].token,
        },
      ])
    );
  } catch {
    // ignore storage quota errors gracefully
  }
}

export function removeSavedAccount(userId: string): void {
  try {
    const accounts = getSavedAccounts()
      .filter((a) => a.id !== userId)
      .map((a) => ({ ...a, avatar: compactStorageImage(a.avatar) }));
    safeStorageSetItem(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage errors
  }
}

function getStoredGoogleAccessToken(): string {
  try {
    const raw = localStorage.getItem(GOOGLE_AUTH_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    if (parsed?.accessToken && (!parsed.expiresAt || Number(parsed.expiresAt) > Date.now())) {
      return String(parsed.accessToken);
    }
    return '';
  } catch {
    return '';
  }
}

interface RefreshAttemptResult {
  ok: boolean;
  user?: UserProfile | null;
  token?: string;
  transientError?: boolean;
  sessionExpired?: boolean;
}

let refreshInFlightPromise: Promise<RefreshAttemptResult> | null = null;

export async function refreshAccessSession(explicitRefreshToken?: string): Promise<RefreshAttemptResult> {
  if (refreshInFlightPromise && !explicitRefreshToken) {
    return refreshInFlightPromise;
  }

  const run = async (): Promise<RefreshAttemptResult> => {
    const refreshToken = (explicitRefreshToken || getStoredRefreshToken() || '').trim();
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (refreshToken) {
        headers.set('x-refresh-token', refreshToken);
      }
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });

      if (res.status >= 500) {
        return { ok: false, transientError: true, sessionExpired: false };
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const explicitlyRevoked =
          res.status === 401 &&
          (errData?.sessionExpired === true ||
            errData?.error === 'SESSION_REVOKED' ||
            errData?.error === 'REFRESH_TOKEN_MISSING' ||
            errData?.error === 'ACCOUNT_UNAVAILABLE');
        return {
          ok: false,
          transientError: !explicitlyRevoked,
          sessionExpired: explicitlyRevoked,
        };
      }

      const data = await res.json().catch(() => ({}));
      if (data?.token) {
        setStoredAuthToken(data.token);
        if (data.refreshToken) {
          setStoredRefreshToken(data.refreshToken);
        }
        if (data.user) {
          setCachedUserProfile(data.user);
          saveAccount(data.user, data.token, data.refreshToken);
        }
        return {
          ok: true,
          user: data.user || getCachedUserProfile(),
          token: data.token,
          transientError: false,
          sessionExpired: false,
        };
      }

      return { ok: false, transientError: true, sessionExpired: false };
    } catch {
      return { ok: false, transientError: true, sessionExpired: false };
    }
  };

  if (explicitRefreshToken) {
    return run();
  }

  refreshInFlightPromise = run().finally(() => {
    refreshInFlightPromise = null;
  });
  return refreshInFlightPromise;
}

function buildAuthHeaders(url: string, options: RequestInit, tokenOverride?: string): Headers {
  const token = tokenOverride !== undefined ? tokenOverride : getStoredAuthToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const googleToken = getStoredGoogleAccessToken();
  if (googleToken && !headers.has('x-google-access-token')) {
    headers.set('x-google-access-token', googleToken);
  }
  if (!headers.has('x-user-country')) {
    headers.set('x-user-country', getStoredUserCountry());
  }
  if (
    url.includes('/posts') ||
    url.includes('/videos/') ||
    url.includes('/youtube/feed') ||
    url.includes('/youtube/live') ||
    url.includes('/social/mixed') ||
    url.includes('/stories') ||
    url.includes('/friends')
  ) {
    const suppressedHeader = getSuppressedIdsHeaderValue();
    if (suppressedHeader) {
      headers.set('x-suppressed-ids', suppressedHeader);
    }
    const scope: FeedShownBucket =
      url.includes('bucket=shorts') || url.includes('/shorts') || url.includes('type=shorts')
        ? 'shorts'
        : url.includes('/youtube/live')
          ? 'live'
          : url.includes('bucket=video') || url.includes('/videos/') || url.includes('/youtube/feed')
            ? 'video'
            : 'home';
    const crossHeader = getCrossExcludeHeaderValue(scope);
    if (crossHeader && !headers.has('x-cross-exclude-ids')) {
      headers.set('x-cross-exclude-ids', crossHeader);
    }
    const recentExcluded = getRecentlyShownIds(
      scope === 'shorts' ? 'shorts_consumed' : scope,
      false
    );
    if (recentExcluded.length > 0 && !headers.has('x-exclude-ids')) {
      headers.set('x-exclude-ids', recentExcluded.slice(0, 140).join(','));
    }
    if (!headers.has('x-feed-seed')) {
      headers.set('x-feed-seed', getSessionSeed());
    }
  }
  return headers;
}

async function authFetch(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs, ...fetchOptions } = options;
  const headers = buildAuthHeaders(url, fetchOptions);

  // Guard standard GET/POST boot/feed/search requests from hanging 90s while a sleeping free-tier server wakes up
  const defaultTimeout =
    url.includes('/upload') || url.includes('/offline/pack')
      ? 0
      : fetchOptions.method && fetchOptions.method !== 'GET'
      ? 15000
      : 7500;
  const effectiveTimeout = timeoutMs !== undefined ? timeoutMs : defaultTimeout;
  let timeoutController: AbortController | null = null;
  let timeoutId: number | null = null;
  let didTimeout = false;
  let combinedSignal = fetchOptions.signal;

  if (effectiveTimeout > 0 && typeof AbortController !== 'undefined') {
    timeoutController = new AbortController();
    const externalSig = fetchOptions.signal;
    if (externalSig) {
      if (externalSig.aborted) {
        timeoutController.abort();
      } else {
        externalSig.addEventListener('abort', () => timeoutController?.abort(), { once: true });
      }
    }
    if (typeof window !== 'undefined') {
      timeoutId = window.setTimeout(() => {
        didTimeout = true;
        timeoutController?.abort();
      }, effectiveTimeout);
    }
    combinedSignal = timeoutController.signal;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      credentials: fetchOptions.credentials || 'same-origin',
      ...fetchOptions,
      signal: combinedSignal,
      headers,
    });
  } catch (err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      markConnectivityOffline();
    } else if (!fetchOptions.signal?.aborted) {
      const isCoreHealthEndpoint = url.includes('/health') || url.includes('/auth/me');
      if (!didTimeout || isCoreHealthEndpoint) {
        markMotherlandServerOffline();
      }
    }
    throw err;
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }

  if (isBackendUnavailableStatus(res.status)) {
    markMotherlandServerOffline();
  } else if (res.status < 500) {
    markMotherlandServerOnline();
  }

  const isAuthEndpoint =
    url.includes('/auth/login') ||
    url.includes('/auth/register') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/logout');

  if (res.status === 401 && !isAuthEndpoint) {
    const refreshed = await refreshAccessSession();
    if (refreshed.ok && refreshed.token) {
      const retryHeaders = buildAuthHeaders(url, options, refreshed.token);
      return fetch(url, {
        credentials: options.credentials || 'same-origin',
        ...options,
        headers: retryHeaders,
      });
    }
  }

  return res;
}

async function parseJsonOrThrow<T = any>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  // Token & Saved Accounts Helpers
  getToken: getStoredAuthToken,
  setToken: setStoredAuthToken,
  getRefreshToken: getStoredRefreshToken,
  setRefreshToken: setStoredRefreshToken,
  getCachedUser: getCachedUserProfile,
  refreshSession: refreshAccessSession,
  getSavedAccounts,
  saveAccount,
  removeSavedAccount,

  // Health & Status
  async getHealth() {
    const res = await authFetch(`${API_BASE}/health`);
    return res.json();
  },

  async getStatus() {
    const res = await authFetch(`${API_BASE}/status`);
    return res.json();
  },

  // Direct Client <-> YouTube Data API v3 Integration (100% Independent from MOTHERLAND Backend)
  async getYouTubeStatus() {
    return directYouTubeService.getStatus();
  },

  async setYouTubeKey(apiKey: string) {
    const result = await directYouTubeService.setApiKey(apiKey);
    // Optional non-blocking sync with MOTHERLAND backend only if already awake & signed in
    if (isMotherlandServerAvailable() && getStoredAuthToken()) {
      void authFetch(`${API_BASE}/youtube/set-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey }),
      }).catch(() => {});
    }
    return result;
  },

  async searchYouTube(
    query: string,
    pageToken = '',
    maxResults = 15,
    videoDuration = '',
    options?: { continuous?: boolean; signal?: AbortSignal }
  ) {
    if (query?.trim()) {
      recordFeedSignal({ signalType: 'search', searchQuery: query.trim() });
    }
    // Always run browser-direct YouTube search so YouTube never waits on MOTHERLAND backend
    return directYouTubeService.searchVideos(query, pageToken, maxResults, videoDuration, options);
  },

  async searchAll(
    query: string,
    signal?: AbortSignal
  ): Promise<{
    videos: LongVideo[];
    shorts: ShortVideo[];
    posts: Post[];
    people: UserProfile[];
    accounts: SearchAccountResult[];
    accountPlatformCounts: {
      motherland: number;
      youtube: number;
      tiktok: number;
      instagram: number;
      facebook: number;
      rednote: number;
      bilibili: number;
      douyin: number;
    };
    videoPlatformCounts: {
      motherland: number;
      youtube: number;
      tiktok: number;
      instagram: number;
      facebook: number;
      rednote: number;
      bilibili: number;
      douyin: number;
    };
    queryLooksLikeName?: boolean;
  }> {
    const clean = query.trim();
    const zero = {
      motherland: 0,
      youtube: 0,
      tiktok: 0,
      instagram: 0,
      facebook: 0,
      rednote: 0,
      bilibili: 0,
      douyin: 0,
    };
    if (!clean) {
      return {
        videos: [],
        shorts: [],
        posts: [],
        people: [],
        accounts: [],
        accountPlatformCounts: zero,
        videoPlatformCounts: zero,
        queryLooksLikeName: false,
      };
    }
    recordFeedSignal({ signalType: 'search', searchQuery: clean });
    if (isMotherlandServerAvailable()) {
      try {
        const res = await authFetch(`${API_BASE}/search/all?q=${encodeURIComponent(clean)}`, {
          signal,
          timeoutMs: 6500,
        });
        const data = await parseJsonOrThrow<any>(res);
        if (Array.isArray(data?.posts)) {
          mirrorTikTokData(data.posts);
          mirrorMetaSocialData(data.posts);
          mirrorChineseSocialData(data.posts);
        }
        const videos = filterPlayableVideos(Array.isArray(data?.videos) ? data.videos : []);
        const shorts = filterPlayableVideos(Array.isArray(data?.shorts) ? data.shorts : []);
        const posts = filterPlayableVideos(Array.isArray(data?.posts) ? data.posts : []);
        const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
        return {
          ...data,
          videos,
          shorts,
          posts,
          accountPlatformCounts: {
            ...zero,
            ...(data?.accountPlatformCounts || {}),
            rednote: accounts.filter((c: any) => c.source === 'rednote').length,
            bilibili: accounts.filter((c: any) => c.source === 'bilibili').length,
            douyin: accounts.filter((c: any) => c.source === 'douyin').length,
          },
          videoPlatformCounts: {
            motherland: videos.filter((v: any) => v.source === 'motherland').length,
            youtube: videos.filter((v: any) => v.source === 'youtube').length,
            tiktok: videos.filter((v: any) => v.source === 'tiktok').length,
            instagram: videos.filter((v: any) => v.source === 'instagram').length,
            facebook: videos.filter((v: any) => v.source === 'facebook').length,
            rednote: videos.filter((v: any) => v.source === 'rednote').length,
            bilibili: videos.filter((v: any) => v.source === 'bilibili').length,
            douyin: videos.filter((v: any) => v.source === 'douyin').length,
          },
        };
      } catch (err: any) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
      }
    }

    // Independent browser-direct search across YouTube + TikTok + Instagram + Facebook + RedNote + Bilibili + Douyin
    if (isAppOnline()) {
      try {
        const [ytDirect, socialDirect] = await Promise.all([
          directYouTubeService.searchVideos(clean, '', 12, '', { continuous: false, signal }).catch(() => null),
          standaloneSocialFeedService.searchDirect(clean, signal).catch(() => ({ posts: [] as Post[], accounts: [] as SearchAccountResult[] })),
        ]);
        const ytVideos: LongVideo[] = filterPlayableVideos(
          (ytDirect?.items || []).map((item: any) => ({
            id: item.id,
            source: 'youtube' as const,
            youtubeId: item.youtubeId,
            thumbnailUrl: item.thumbnailUrl,
            title: item.title,
            description: item.description || '',
            duration: item.duration || '0:00',
            channel: item.channel,
            stats: item.stats || { views: 0, likes: 0, comments: 0 },
            publishedAt: item.publishedAt || '',
          }))
        );
        const socialPosts = filterPlayableVideos(socialDirect.posts || []);
        const toSearchLongVideo = (p: Post): LongVideo => ({
          id: p.id,
          source: p.source,
          videoUrl: p.mediaUrl || '',
          thumbnailUrl: p.thumbnailUrl || '',
          title: p.content || `${p.author?.displayName || p.source} Video`,
          description: p.content || '',
          duration: p.videoDuration || '0:45',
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
          publishedAt: p.createdAt || '',
          tags: p.hashtags || [],
        });
        const bbVid = socialPosts.filter((p) => p.source === 'bilibili' && p.mediaType === 'video' && p.mediaUrl).map(toSearchLongVideo);
        const tkVid = socialPosts.filter((p) => p.source === 'tiktok' && p.mediaType === 'video' && p.mediaUrl).map(toSearchLongVideo);
        const igVid = socialPosts.filter((p) => p.source === 'instagram' && p.mediaType === 'video' && p.mediaUrl).map(toSearchLongVideo);
        const fbVid = socialPosts.filter((p) => p.source === 'facebook' && p.mediaType === 'video' && p.mediaUrl).map(toSearchLongVideo);
        const mixedSearchVideos: LongVideo[] = [];
        const maxSearchRounds = Math.max(
          ytVideos.length,
          bbVid.length,
          tkVid.length,
          igVid.length,
          fbVid.length,
          1
        );
        for (let r = 0; r < maxSearchRounds; r++) {
          if (r < ytVideos.length) mixedSearchVideos.push(ytVideos[r]);
          if (r < bbVid.length) mixedSearchVideos.push(bbVid[r]);
          if (r < tkVid.length) mixedSearchVideos.push(tkVid[r]);
          if (r < igVid.length) mixedSearchVideos.push(igVid[r]);
          if (r < fbVid.length) mixedSearchVideos.push(fbVid[r]);
        }
        const accounts = socialDirect.accounts || [];
        return {
          videos: filterPlayableVideos(mixedSearchVideos),
          shorts: [],
          posts: socialPosts,
          people: [],
          accounts,
          accountPlatformCounts: {
            ...zero,
            youtube: ytVideos.length,
            tiktok: accounts.filter((c) => c.source === 'tiktok').length,
            instagram: accounts.filter((c) => c.source === 'instagram').length,
            facebook: accounts.filter((c) => c.source === 'facebook').length,
            rednote: accounts.filter((c) => c.source === 'rednote').length,
            bilibili: accounts.filter((c) => c.source === 'bilibili').length,
            douyin: accounts.filter((c) => c.source === 'douyin').length,
          },
          videoPlatformCounts: {
            ...zero,
            youtube: ytVideos.length,
            tiktok: tkVid.length,
            instagram: igVid.length,
            facebook: fbVid.length,
            rednote: 0,
            bilibili: bbVid.length,
            douyin: 0,
          },
          queryLooksLikeName: false,
        };
      } catch {
        // ignore
      }
    }
    return {
      videos: [],
      shorts: [],
      posts: [],
      people: [],
      accounts: [],
      accountPlatformCounts: zero,
      videoPlatformCounts: zero,
      queryLooksLikeName: false,
    };
  },

  async getYouTubeVideos(ids: string) {
    return directYouTubeService.getVideosByIds(ids);
  },

  async getYouTubeFeed(options: {
    type?: 'long' | 'shorts';
    bucket?: 'home' | 'video' | 'shorts';
    category?: string;
    pageToken?: string;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
    minDurationSec?: number;
  } = {}): Promise<{
    items: any[];
    nextPageToken: string | null;
    page: number;
    hasMore: boolean;
    category: string;
    type: string;
    quotaExceeded?: boolean;
    exhaustedReason?: string;
  }> {
    if (!isAppOnline()) {
      const items =
        options.type === 'shorts' ? await getOfflineShorts() : await getOfflineLongVideos();
      return {
        items,
        nextPageToken: null,
        page: 1,
        hasMore: false,
        category: options.category || 'all',
        type: options.type || 'long',
      };
    }

    try {
      const isShorts = options.type === 'shorts';
      const bucket = options.bucket || (isShorts ? 'shorts' : 'video');
      const includeSame = !isShorts || Boolean(options.pageToken) || (options.page || 1) > 1;
      const excludeIds = getSectionExcludeIdsSet(bucket, includeSame);
      const crossExcludeOnly = getSectionExcludeIdsSet(bucket, false);
      const minDur = options.minDurationSec ?? (isShorts ? 0 : 121);
      const data = await directYouTubeService.getFeed({
        ...options,
        bucket,
        excludeIds,
        hardExcludeIds: crossExcludeOnly,
        strictExclude: isShorts,
        minDurationSec: minDur,
      });
      const safeItems = filterPlayableVideos(Array.isArray(data?.items) ? data.items : []).filter(
        (it: any) =>
          !isIdInExclusionSet(crossExcludeOnly, it?.id, it?.youtubeId) &&
          (isShorts ? true : isLongDurationSeconds(it?.duration, it?.isLive))
      );
      if (isShorts && safeItems.length > 0) {
        void mirrorOnlineShorts(safeItems);
      } else if (safeItems.length > 0) {
        void mirrorOnlineLongVideos(safeItems);
      }
      return { ...data, items: safeItems };
    } catch (err) {
      if ((err as any)?.name === 'AbortError') {
        throw err;
      }
      return {
        items: [],
        nextPageToken: null,
        page: 1,
        hasMore: false,
        category: options.category || 'all',
        type: options.type || 'long',
      };
    }
  },

  async getYouTubeComments(videoId: string, pageToken = '', order = 'relevance'): Promise<{
    commentsDisabled: boolean;
    message?: string;
    items: YouTubeCommentThread[];
    nextPageToken?: string | null;
  }> {
    return directYouTubeService.getComments(videoId, pageToken, order);
  },

  async getSocialComments(params: {
    postId?: string;
    source?: string;
    videoUrl?: string;
  }): Promise<{
    items: Array<{
      id: string;
      authorName: string;
      authorUsername?: string;
      authorAvatar?: string;
      text: string;
      likesCount: number;
      createdAt: string;
      replyCount?: number;
      source?: string;
    }>;
  }> {
    if (!isAppOnline() || !isMotherlandServerAvailable()) return { items: [] };
    try {
      const qs = new URLSearchParams();
      if (params.postId) qs.set('postId', params.postId);
      if (params.source) qs.set('source', params.source);
      if (params.videoUrl) qs.set('videoUrl', params.videoUrl);
      const res = await authFetch(`${API_BASE}/social/comments?${qs.toString()}`, {
        timeoutMs: 5000,
      });
      if (!res.ok) return { items: [] };
      const data = await res.json();
      return { items: Array.isArray(data?.items) ? data.items : [] };
    } catch {
      return { items: [] };
    }
  },

  async getYouTubeLive(pageToken = '', q = ''): Promise<{
    items: LongVideo[];
    nextPageToken?: string | null;
    requiresApiKey?: boolean;
    error?: string;
    message?: string;
  }> {
    return directYouTubeService.getLiveStreams(pageToken, q);
  },

  async getYouTubeChannel(channelId: string, pageToken = ''): Promise<{
    channel: {
      id: string;
      source: 'youtube';
      title: string;
      description: string;
      customUrl?: string;
      avatar: string;
      bannerUrl?: string;
      subscriberCount: string;
      rawSubscriberCount: number | null;
      videoCount: number;
      viewCount: number;
      country?: string;
      publishedAt?: string;
      url: string;
    };
    videos: (LongVideo & { isShort?: boolean })[];
    smallVideos: (LongVideo & { isShort?: boolean })[];
    nextPageToken?: string | null;
  }> {
    return directYouTubeService.getChannelProfile(channelId, pageToken);
  },

  async getYouTubeSubscriptionStatus(channelId: string): Promise<{
    connected: boolean;
    hasScope: boolean;
    subscribed: boolean;
    subscriptionId: string | null;
    requiresScope?: string;
    message?: string;
  }> {
    return directYouTubeService.getSubscriptionStatus(channelId);
  },

  async subscribeYouTubeChannel(channelId: string, action: 'subscribe' | 'unsubscribe' = 'subscribe'): Promise<{
    success: boolean;
    subscribed: boolean;
    subscriptionId: string | null;
    requiresScope?: string;
    error?: string;
    message?: string;
  }> {
    if (action === 'subscribe' && channelId) {
      this.recordRecommendationSignal({ signalType: 'follow', creatorId: channelId });
    }
    return directYouTubeService.subscribeChannel(channelId, action);
  },

  async rateYouTubeVideo(videoId: string, rating: 'like' | 'dislike' | 'none' = 'like'): Promise<{
    success: boolean;
    videoId: string;
    rating: string;
  }> {
    if (rating === 'like' && videoId) {
      this.recordRecommendationSignal({ signalType: 'like', videoId });
    } else if (rating === 'dislike' && videoId) {
      this.recordRecommendationSignal({ signalType: 'not_interested', videoId });
    }
    return directYouTubeService.rateVideo(videoId, rating);
  },

  async postYouTubeComment(videoId: string, text: string): Promise<{
    success: boolean;
    comment: YouTubeCommentThread;
  }> {
    if (videoId && text.trim()) {
      this.recordRecommendationSignal({ signalType: 'comment', videoId, title: text.trim() });
    }
    return directYouTubeService.postComment(videoId, text);
  },

  recordRecommendationSignal(payload: RecommendationSignalPayload): void {
    recordFeedSignal(payload);
    if (getStoredAuthToken() && isMotherlandServerAvailable()) {
      void authFetch(`${API_BASE}/recommendation/signal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {});
    }
  },

  // Official YouTube OAuth 2.0 + Direct Upload
  async getYouTubeOAuthStatus(): Promise<YouTubeOAuthStatus> {
    const token = getStoredGoogleAccessToken();
    if (token) {
      return {
        oauthConfigured: true,
        clientOAuthReady: true,
        callbackUrl: '',
        connected: true,
        status: 'connected',
      };
    }
    if (!isMotherlandServerAvailable()) {
      return {
        oauthConfigured: false,
        callbackUrl: '',
        connected: false,
        status: 'not_configured',
      };
    }
    try {
      const res = await authFetch(`${API_BASE}/youtube/oauth/status`);
      return res.json();
    } catch {
      return {
        oauthConfigured: false,
        callbackUrl: '',
        connected: false,
        status: 'not_configured',
      };
    }
  },

  async getYouTubeOAuthUrl(): Promise<{
    authUrl?: string;
    callbackUrl?: string;
    error?: string;
    message?: string;
    missingEnvVars?: string[];
  }> {
    const res = await authFetch(`${API_BASE}/youtube/oauth/url`);
    return res.json();
  },

  async disconnectYouTubeOAuth(): Promise<{ success: boolean; connected: boolean }> {
    localStorage.removeItem(GOOGLE_AUTH_STORAGE_KEY);
    try {
      const res = await authFetch(`${API_BASE}/youtube/oauth/disconnect`, {
        method: 'POST',
      });
      return parseJsonOrThrow(res);
    } catch {
      return { success: true, connected: false };
    }
  },

  async getMyYouTubeVideos(): Promise<{
    hasChannel?: boolean;
    channel?: any;
    videos: any[];
    error?: string;
    message?: string;
  }> {
    return directYouTubeService.getMyChannelVideos();
  },

  async updateMyYouTubeVideo(
    videoId: string,
    payload: { title?: string; description?: string; privacyStatus?: 'public' | 'unlisted' | 'private'; tags?: string[] }
  ): Promise<{ success: boolean; video: any }> {
    return directYouTubeService.updateMyVideo(videoId, payload);
  },

  async deleteMyYouTubeVideo(videoId: string): Promise<{ success: boolean; videoId: string }> {
    return directYouTubeService.deleteMyVideo(videoId);
  },

  async uploadVideoToYouTube(params: {
    file: File;
    thumbnailFile?: File | null;
    title: string;
    description: string;
    privacyStatus: 'public' | 'unlisted' | 'private';
    madeForKids: boolean;
    categoryId?: string;
    tags?: string[];
    onProgress?: (percent: number) => void;
  }): Promise<YouTubeUploadResult> {
    let thumbnailBase64: string | undefined;
    let thumbnailMimeType: string | undefined;

    if (params.thumbnailFile) {
      thumbnailMimeType = params.thumbnailFile.type || 'image/jpeg';
      thumbnailBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read thumbnail image'));
        reader.readAsDataURL(params.thumbnailFile as File);
      });
    }

    const prepRes = await authFetch(`${API_BASE}/youtube/upload/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: params.title,
        description: params.description,
        privacyStatus: params.privacyStatus,
        madeForKids: params.madeForKids,
        categoryId: params.categoryId || '22',
        tags: params.tags || [],
        mimeType: params.file.type || 'video/mp4',
        fileSize: params.file.size,
        thumbnailBase64,
        thumbnailMimeType,
      }),
    });

    const prepData = await prepRes.json();
    if (!prepRes.ok || !prepData.sessionId) {
      return {
        success: false,
        error: prepData.error || 'YOUTUBE_PREPARE_FAILED',
        message: prepData.message || 'Unable to start YouTube upload.',
      };
    }

    return new Promise<YouTubeUploadResult>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', `${API_BASE}/youtube/upload/stream/${encodeURIComponent(prepData.sessionId)}`);
      xhr.withCredentials = true;
      const token = getStoredAuthToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      const googleToken = getStoredGoogleAccessToken();
      if (googleToken) xhr.setRequestHeader('x-google-access-token', googleToken);
      xhr.setRequestHeader('Content-Type', params.file.type || 'video/mp4');

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && params.onProgress) {
          params.onProgress(Math.min(96, Math.round((evt.loaded / evt.total) * 96)));
        }
      };

      xhr.onload = () => {
        if (params.onProgress) params.onProgress(100);
        try {
          const json = JSON.parse(xhr.responseText || '{}');
          resolve(json);
        } catch {
          resolve({ success: false, error: 'PARSE_ERROR', message: 'Invalid response from upload server.' });
        }
      };

      xhr.onerror = () => {
        resolve({ success: false, error: 'NETWORK_ERROR', message: 'Network error during video upload.' });
      };

      xhr.send(params.file);
    });
  },

  // MOTHERLAND Device Media Upload with Real Progress (Requires Active MOTHERLAND Social Media)
  async uploadMediaFile(
    file: File,
    onProgress?: (percent: number) => void,
    options?: { visibility?: 'public' | 'private'; conversationId?: string }
  ): Promise<{ url: string; filename: string; size: number; mimeType: string }> {
    if (!isMotherlandServerAvailable()) {
      const ready = await probeMotherlandServerQuick(2000);
      if (!ready) {
        throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার চেষ্টা করুন।');
      }
    }
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/media/upload`);
      xhr.withCredentials = true;
      const token = getStoredAuthToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
      xhr.setRequestHeader('x-mime-type', file.type || 'application/octet-stream');
      if (options?.visibility) {
        xhr.setRequestHeader('x-visibility', options.visibility);
      }
      if (options?.conversationId) {
        xhr.setRequestHeader('x-conversation-id', options.conversationId);
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
        }
      };

      xhr.onload = () => {
        if (onProgress) onProgress(100);
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && data.url) {
            resolve(data);
          } else {
            if (isBackendUnavailableStatus(xhr.status)) {
              markMotherlandServerOffline();
              reject(new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার চেষ্টা করুন।'));
            } else {
              reject(new Error(data.error || 'Media upload failed'));
            }
          }
        } catch {
          reject(new Error('Invalid upload response'));
        }
      };

      xhr.onerror = () => {
        markMotherlandServerOffline();
        reject(new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার চেষ্টা করুন।'));
      };
      xhr.send(file);
    });
  },

  // Authentication & Users (Multi-User Sovereign Accounts)
  async getFounderStatus(): Promise<{ hasOwner: boolean; needsBootstrap: boolean; totalUsers: number }> {
    const res = await authFetch(`${API_BASE}/auth/founder-status`);
    return parseJsonOrThrow(res);
  },

  async bootstrapFounder(data: {
    loginNumber: string;
    password: string;
    displayName?: string;
    username?: string;
  }): Promise<AuthResult> {
    const res = await authFetch(`${API_BASE}/auth/bootstrap-founder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await parseJsonOrThrow<AuthResult>(res);
    if (result.token) {
      setStoredAuthToken(result.token);
      if (result.refreshToken) {
        setStoredRefreshToken(result.refreshToken);
      }
      if (result.user) {
        if (result.user.country) setStoredUserCountry(result.user.country);
        setCachedUserProfile(result.user);
        saveAccount(result.user, result.token, result.refreshToken);
      }
    }
    return result;
  },

  async register(data: RegisterPayload): Promise<AuthResult> {
    const res = await authFetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await parseJsonOrThrow<AuthResult>(res);
    if (result.token) {
      setStoredAuthToken(result.token);
      if (result.refreshToken) {
        setStoredRefreshToken(result.refreshToken);
      }
      if (result.user) {
        if (result.user.country) setStoredUserCountry(result.user.country);
        setCachedUserProfile(result.user);
        saveAccount(result.user, result.token, result.refreshToken);
      }
    }
    return result;
  },

  async login(data: LoginPayload): Promise<AuthResult> {
    const res = await authFetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await parseJsonOrThrow<AuthResult>(res);
    if (result.token) {
      setStoredAuthToken(result.token);
      if (result.refreshToken) {
        setStoredRefreshToken(result.refreshToken);
      }
      if (result.user) {
        if (result.user.country) setStoredUserCountry(result.user.country);
        setCachedUserProfile(result.user);
        saveAccount(result.user, result.token, result.refreshToken);
      }
    }
    return result;
  },

  async loginWithFirebase(idToken: string, googleAccessToken?: string): Promise<AuthResult> {
    const res = await authFetch(`${API_BASE}/auth/firebase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, googleAccessToken }),
    });
    const result = await parseJsonOrThrow<AuthResult>(res);
    if (result.token) {
      setStoredAuthToken(result.token);
      if (result.refreshToken) {
        setStoredRefreshToken(result.refreshToken);
      }
      if (result.user) {
        if (result.user.country) setStoredUserCountry(result.user.country);
        setCachedUserProfile(result.user);
        saveAccount(result.user, result.token, result.refreshToken);
      }
    }
    return result;
  },

  async logout(): Promise<{ success: boolean }> {
    const res = await authFetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
    }).catch(() => null);
    clearAllAuthStorage();
    return res ? res.json().catch(() => ({ success: true })) : { success: true };
  },

  async getCurrentUser(): Promise<{
    user: UserProfile | null;
    isGuest?: boolean;
    sessionExpired?: boolean;
    transientError?: boolean;
    error?: string;
  }> {
    const cachedUser = getCachedUserProfile();
    if (!isMotherlandServerAvailable()) {
      return {
        user: cachedUser,
        isGuest: !cachedUser,
        sessionExpired: false,
        transientError: true,
        error: '',
      };
    }
    try {
      const res = await authFetch(`${API_BASE}/auth/me`, { timeoutMs: 4500 });
      if (res.status >= 500) {
        return {
          user: cachedUser,
          isGuest: !cachedUser,
          sessionExpired: false,
          transientError: true,
          error: `Server error (${res.status})`,
        };
      }
      if (!res.ok) {
        // authFetch already attempted refresh on 401; verify if refresh token is genuinely revoked
        const refreshAttempt = await refreshAccessSession();
        if (refreshAttempt.ok && refreshAttempt.user) {
          if (refreshAttempt.user.country) setStoredUserCountry(refreshAttempt.user.country);
          return {
            user: refreshAttempt.user,
            isGuest: false,
            sessionExpired: false,
            transientError: false,
          };
        }
        if (refreshAttempt.transientError) {
          return {
            user: cachedUser,
            isGuest: !cachedUser,
            sessionExpired: false,
            transientError: true,
            error: 'Temporary connection issue',
          };
        }
        const hadToken = Boolean(getStoredAuthToken() || getStoredRefreshToken() || cachedUser);
        return {
          user: null,
          isGuest: true,
          sessionExpired: hadToken && (res.status === 401 || res.status === 403),
          transientError: false,
          error: 'Unauthorized',
        };
      }
      const data = await res.json();
      if (data?.user) {
        if (data.user.country) setStoredUserCountry(data.user.country);
        setCachedUserProfile(data.user);
        if (getStoredAuthToken()) {
          saveAccount(data.user, getStoredAuthToken(), getStoredRefreshToken());
        }
      } else if (data?.isGuest) {
        // Check if we can silently restore via refresh token / cookie
        if (getStoredRefreshToken() || data?.canRefresh || getStoredAuthToken() || cachedUser) {
          const refreshAttempt = await refreshAccessSession();
          if (refreshAttempt.ok && refreshAttempt.user) {
            return {
              user: refreshAttempt.user,
              isGuest: false,
              sessionExpired: false,
              transientError: false,
            };
          }
          if (refreshAttempt.transientError) {
            return {
              user: cachedUser,
              isGuest: !cachedUser,
              sessionExpired: false,
              transientError: true,
              error: 'Temporary connection issue',
            };
          }
          return {
            user: null,
            isGuest: true,
            sessionExpired: Boolean(data?.sessionExpired || refreshAttempt.sessionExpired),
            transientError: false,
          };
        }
      }
      return { ...data, transientError: false };
    } catch (err: any) {
      return {
        user: cachedUser,
        isGuest: !cachedUser,
        sessionExpired: false,
        transientError: true,
        error: err?.message || 'Network unavailable',
      };
    }
  },

  async getActiveSessions(): Promise<{ sessions: DeviceSessionInfo[] }> {
    const res = await authFetch(`${API_BASE}/auth/sessions`);
    return parseJsonOrThrow(res);
  },

  async revokeSession(sessionId: string): Promise<{ success: boolean; revokedCurrent?: boolean }> {
    const res = await authFetch(`${API_BASE}/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
    const data = await parseJsonOrThrow<{ success: boolean; revokedCurrent?: boolean }>(res);
    if (data.revokedCurrent) {
      clearAllAuthStorage();
    }
    return data;
  },

  async logoutAllDevices(keepCurrent = true): Promise<{ success: boolean; removedCount: number; keptCurrent: boolean }> {
    const res = await authFetch(`${API_BASE}/auth/logout-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keepCurrent }),
    });
    const data = await parseJsonOrThrow<{ success: boolean; removedCount: number; keptCurrent: boolean }>(res);
    if (!keepCurrent) {
      clearAllAuthStorage();
    }
    return data;
  },

  async deleteMyAccount(payload: { password?: string; confirmUsername?: string }): Promise<{ success: boolean; deletedUserId: string }> {
    const res = await authFetch(`${API_BASE}/users/me`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await parseJsonOrThrow<{ success: boolean; deletedUserId: string }>(res);
    if (data.deletedUserId) {
      removeSavedAccount(data.deletedUserId);
    }
    clearAllAuthStorage();
    return data;
  },

  async sendOtp(identifier: string, type: 'register' | 'phone_verify' | 'forgot_password'): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`${API_BASE}/auth/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, type }),
    });
    return parseJsonOrThrow(res);
  },

  async verifyOtp(identifier: string, code: string, type: 'register' | 'phone_verify' | 'forgot_password'): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`${API_BASE}/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, code, type }),
    });
    return parseJsonOrThrow(res);
  },

  async forgotPassword(identifier: string): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`${API_BASE}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
    });
    return parseJsonOrThrow(res);
  },

  async resetPassword(data: { identifier: string; code: string; newPassword: string }): Promise<{ success: boolean; message: string }> {
    const res = await authFetch(`${API_BASE}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return parseJsonOrThrow(res);
  },

  async claimOwner(secret?: string): Promise<{ success: boolean; user?: UserProfile; message?: string }> {
    const res = await authFetch(`${API_BASE}/auth/claim-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret }),
    });
    return parseJsonOrThrow(res);
  },

  async updateProfile(profileData: Partial<UserProfile>): Promise<{ success: boolean; user: UserProfile }> {
    const res = await authFetch(`${API_BASE}/users/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profileData),
    });
    const parsed = await parseJsonOrThrow<{ success: boolean; user: UserProfile }>(res);
    if (parsed?.user?.country) {
      setStoredUserCountry(parsed.user.country);
      setCachedUserProfile(parsed.user);
    }
    return parsed;
  },

  async updatePreferences(data: {
    privacy?: Partial<UserPrivacySettings>;
    notificationPrefs?: Partial<NotificationPreferences>;
    translationPrefs?: Partial<TranslationPreferences>;
    dataSaver?: boolean;
  }): Promise<{ success: boolean; user: UserProfile }> {
    const res = await authFetch(`${API_BASE}/users/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return parseJsonOrThrow(res);
  },

  async reportUser(
    userId: string,
    payload: { reason: string; details?: string; conversationId?: string; messageId?: string }
  ): Promise<{ success: boolean }> {
    const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async getUserById(id: string): Promise<{
    user: UserProfile;
    posts: Post[];
    isFriend: boolean;
    isFollowing: boolean;
    isCurrentUser: boolean;
  }> {
    const res = await authFetch(`${API_BASE}/users/${id}`);
    return parseJsonOrThrow(res);
  },

  async getUserPosts(
    userId: string,
    page = 1,
    pageSize = 12
  ): Promise<{ posts: Post[]; total: number; page: number; hasMore: boolean }> {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
    });
    const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/posts?${params.toString()}`);
    return parseJsonOrThrow(res);
  },

  async searchUsers(query = ''): Promise<{ users: UserProfile[] }> {
    if (!isMotherlandServerAvailable()) return { users: [] };
    const res = await authFetch(`${API_BASE}/users?q=${encodeURIComponent(query)}`);
    return parseJsonOrThrow(res);
  },

  async getSocialMixedFeed(
    page = 1,
    pageSize = 8,
    signal?: AbortSignal,
    options?: {
      bucket?: 'home' | 'shorts' | 'video';
      minDurationSec?: number;
      maxDurationSec?: number;
      excludeIds?: Set<string>;
      strictExclude?: boolean;
    }
  ): Promise<{
    posts: Post[];
    creators: Array<{
      id: string;
      displayName: string;
      username: string;
      avatar: string;
      source: PlatformSource;
      bio?: string;
      followersCount?: number;
    }>;
    hasMore: boolean;
  }> {
    if (!isAppOnline()) {
      return { posts: [], creators: [], hasMore: false };
    }

    const bucket = options?.bucket;
    const minDurationSec = options?.minDurationSec ?? 0;
    const maxDurationSec = options?.maxDurationSec ?? 0;
    const combinedExclude = new Set<string>(
      bucket ? getSectionExcludeIdsSet(bucket, false) : []
    );
    if (options?.excludeIds) {
      options.excludeIds.forEach((id) => combinedExclude.add(id));
    }

    const filterReturnedSocialPosts = (list: Post[]): Post[] =>
      filterPlayableVideos(list).filter((p) => {
        if (isIdInExclusionSet(combinedExclude, p.id, p.externalId)) return false;
        const dur = parseMediaDurationSeconds(p.videoDuration, 0);
        if (minDurationSec > 0 && dur < minDurationSec) return false;
        if (maxDurationSec > 0 && dur > maxDurationSec) return false;
        return true;
      });

    const recentlyFailedSocial = Date.now() - lastSocialEndpointFailAt < 5000;
    if (!recentlyFailedSocial) {
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          seed: getSessionSeed(),
        });
        if (bucket) params.set('bucket', bucket);
        if (minDurationSec > 0) params.set('minDuration', String(minDurationSec));
        if (maxDurationSec > 0) params.set('maxDuration', String(maxDurationSec));
        if (options?.strictExclude !== false) params.set('strictExclude', '1');
        const extraHeaders: Record<string, string> = {};
        if (bucket) {
          const crossHdr = getCrossExcludeHeaderValue(bucket);
          if (crossHdr) extraHeaders['x-cross-exclude-ids'] = crossHdr;
        }
        const res = await authFetch(`${API_BASE}/social/mixed?${params.toString()}`, {
          signal,
          timeoutMs: 4500,
          headers: extraHeaders,
        });
        if (res.ok) {
          markMotherlandServerOnline();
          lastSocialEndpointFailAt = 0;
          const data = await res.json();
          const posts: Post[] = filterReturnedSocialPosts(Array.isArray(data?.posts) ? data.posts : []);
          const creators = Array.isArray(data?.creators) ? data.creators : [];
          if (posts.length > 0) {
            mirrorTikTokData(posts, creators);
            mirrorMetaSocialData(posts, creators);
            mirrorChineseSocialData(posts, creators);
            return {
              posts,
              creators,
              hasMore: Boolean(data?.hasMore),
            };
          }
        } else {
          lastSocialEndpointFailAt = Date.now();
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        lastSocialEndpointFailAt = Date.now();
      }
    }

    // Immediate browser-direct TikTok + Instagram + Facebook + Bilibili + RedNote + Douyin discovery (0ms server wait)
    try {
      const directRes = await standaloneSocialFeedService.getMixedFeed(page, pageSize, signal, {
        bucket,
        excludeIds: combinedExclude,
        minDurationSec: minDurationSec > 0 ? minDurationSec : undefined,
        maxDurationSec: maxDurationSec > 0 ? maxDurationSec : undefined,
      });
      return {
        ...directRes,
        posts: filterReturnedSocialPosts(directRes.posts || []),
      };
    } catch (err: any) {
      if (err?.name === 'AbortError' && signal?.aborted) throw err;
      return { posts: [], creators: [], hasMore: false };
    }
  },

  async getSocialCreatorProfile(params: {
    source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
  }): Promise<{
    creator: {
      id: string;
      source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
      displayName: string;
      username: string;
      avatar: string;
      bio: string;
      isVerified: boolean;
      followerCount: number;
      followingCount: number;
      heartCount: number;
      videoCount: number;
      profileUrl: string;
    };
    videos: Array<{
      id: string;
      title: string;
      thumbnailUrl: string;
      videoUrl: string;
      duration: string;
      durationSeconds: number;
      aspectRatio?: '9:16' | '16:9';
      views: number;
      likes: number;
      comments: number;
      shares: number;
      createdAt: string;
      source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
    }>;
  }> {
    if (isMotherlandServerAvailable()) {
      try {
        const qs = new URLSearchParams({ source: params.source });
        if (params.username) qs.set('username', params.username);
        if (params.userId) qs.set('userId', params.userId);
        if (params.displayName) qs.set('displayName', params.displayName);
        if (params.avatar) qs.set('avatar', params.avatar);
        const res = await authFetch(`${API_BASE}/social/creator?${qs.toString()}`, { timeoutMs: 5500 });
        const profile = await parseJsonOrThrow<any>(res);
        if (profile && Array.isArray(profile.videos)) {
          profile.videos = filterPlayableVideos(profile.videos);
        }
        return profile;
      } catch {
        // Fallback to cached social profile below
      }
    }

    if (params.source === 'tiktok') {
      const cached = await directTikTokService.getCachedCreatorProfile(params);
      if (cached) {
        cached.videos = filterPlayableVideos(cached.videos);
        return cached;
      }
    } else if (params.source === 'instagram' || params.source === 'facebook') {
      const cached = await directMetaSocialService.getCachedCreatorProfile({
        ...params,
        source: params.source,
      });
      if (cached) {
        cached.videos = filterPlayableVideos(cached.videos);
        return cached;
      }
    } else {
      const cached = await directChineseSocialService.getCachedCreatorProfile({
        ...params,
        source: params.source,
      });
      if (cached) {
        cached.videos = filterPlayableVideos(cached.videos);
        return cached;
      }
    }

    const handle = String(params.username || params.displayName || '').trim().replace(/^@/, '');
    const cleanUid = String(params.userId || '').replace(/^(bili|rn|dy)_/i, '').trim();
    return {
      creator: {
        id: params.userId || `${params.source}_${handle}`,
        source: params.source,
        displayName: params.displayName || handle || 'Creator',
        username: handle,
        avatar: params.avatar || '',
        bio: '',
        isVerified: false,
        followerCount: 0,
        followingCount: 0,
        heartCount: 0,
        videoCount: 0,
        profileUrl:
          params.source === 'instagram'
            ? `https://www.instagram.com/${encodeURIComponent(handle)}/`
            : params.source === 'facebook'
            ? `https://www.facebook.com/${encodeURIComponent(handle)}`
            : params.source === 'bilibili'
            ? `https://space.bilibili.com/${encodeURIComponent(cleanUid || handle)}`
            : params.source === 'rednote'
            ? `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(handle)}`
            : params.source === 'douyin'
            ? `https://www.douyin.com/search/${encodeURIComponent(handle)}`
            : `https://www.tiktok.com/@${encodeURIComponent(handle)}`,
      },
      videos: [],
    };
  },

  // Posts & Feed (MOTHERLAND Native + BD/IN/PK Mixed Social + Direct YouTube Parallel Merge)
  async getPosts(
    feedType: string = 'all',
    source = 'all',
    page = 1,
    pageSize = 10,
    ytCursor = '',
    signal?: AbortSignal
  ): Promise<{
    posts: Post[];
    total: number;
    page?: number;
    hasMore?: boolean;
    nextYtCursor?: string | null;
    quotaExceeded?: boolean;
    errorMessage?: string;
  }> {
    if (!isAppOnline()) {
      const cached = await getOfflinePosts();
      const filtered =
        feedType === 'motherland'
          ? cached.filter((p) => p.source === 'motherland')
          : cached;
      return {
        posts: filtered,
        total: filtered.length,
        page: 1,
        hasMore: false,
        nextYtCursor: null,
      };
    }

    const fetchMotherlandOnly = async () => {
      if (!isMotherlandServerAvailable()) {
        return { posts: [] as Post[], total: 0, hasMore: false };
      }
      const params = new URLSearchParams({
        feedType: feedType === 'saved' ? 'saved' : 'motherland',
        source: 'motherland',
        page: String(page),
        pageSize: String(
          feedType === 'motherland' || feedType === 'saved' || source === 'motherland'
            ? pageSize
            : Math.max(2, Math.floor(pageSize / 2))
        ),
      });
      const res = await authFetch(`${API_BASE}/posts?${params.toString()}`, {
        signal,
        timeoutMs: 4500,
      });
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`);
      }
      const data = await res.json();
      markMotherlandServerOnline();
      return data as { posts: Post[]; total: number; hasMore?: boolean };
    };

    // Pure MOTHERLAND / Saved feeds (gated cleanly until background readiness completes)
    if (feedType === 'saved') {
      if (!isMotherlandServerAvailable()) {
        return { posts: [], total: 0, page: 1, hasMore: false, nextYtCursor: null };
      }
      try {
        const data = await fetchMotherlandOnly();
        const safePosts = filterPlayableVideos(data?.posts || []);
        return { ...data, posts: safePosts, page, nextYtCursor: null };
      } catch (err) {
        if ((err as any)?.name === 'AbortError') throw err;
        markMotherlandServerOffline();
        return {
          posts: [],
          total: 0,
          page: 1,
          hasMore: false,
          nextYtCursor: null,
        };
      }
    }

    if (feedType === 'motherland' || source === 'motherland') {
      if (!isMotherlandServerAvailable()) {
        return { posts: [], total: 0, page: 1, hasMore: false, nextYtCursor: null };
      }
      try {
        const data = await fetchMotherlandOnly();
        const localCreated = page === 1 ? getLocalPosts() : [];
        const mergedMl = filterPlayableVideos(
          [...localCreated, ...(data?.posts || [])].filter(
            (p, i, arr) => arr.findIndex((x) => x.id === p.id) === i
          )
        );
        if (mergedMl.length > 0) {
          void mirrorOnlinePosts(mergedMl);
        }
        return { ...data, posts: mergedMl, total: Math.max(data.total || 0, mergedMl.length), page, nextYtCursor: null };
      } catch (err) {
        if ((err as any)?.name === 'AbortError') throw err;
        markMotherlandServerOffline();
        return {
          posts: [],
          total: 0,
          page: 1,
          hasMore: false,
          nextYtCursor: null,
        };
      }
    }

    // Mixed feeds ('all' | 'for_you'): Run Multi-Platform Social & Direct YouTube immediately; weave MOTHERLAND native only once awake!
    const ytTarget = Math.max(8, Math.ceil(pageSize * 0.6));
    const socialTarget = Math.max(24, pageSize * 2);
    const crossHomeExclude = getSectionExcludeIdsSet('home', false);
    const excludeSet = getSectionExcludeIdsSet('home', true);
    const withSoftLimit = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        let settled = false;
        const timer =
          typeof window !== 'undefined'
            ? window.setTimeout(() => {
                if (!settled) {
                  settled = true;
                  resolve(fallback);
                }
              }, ms)
            : null;
        promise.then(
          (val) => {
            if (timer !== null && typeof window !== 'undefined') window.clearTimeout(timer);
            if (!settled) {
              settled = true;
              resolve(val);
            }
          },
          (err) => {
            if (timer !== null && typeof window !== 'undefined') window.clearTimeout(timer);
            if (err?.name === 'AbortError' && signal?.aborted) {
              if (!settled) {
                settled = true;
                reject(err);
              }
              return;
            }
            if (!settled) {
              settled = true;
              resolve(fallback);
            }
          }
        );
      });

    const [mlSettled, socialSettled, ytSettled] = await Promise.allSettled([
      isMotherlandServerAvailable()
        ? fetchMotherlandOnly()
        : Promise.resolve({ posts: [] as Post[], total: 0, hasMore: false }),
      withSoftLimit(
        this.getSocialMixedFeed(page, socialTarget, signal, {
          bucket: 'home',
          excludeIds: excludeSet,
          strictExclude: false,
        }),
        8500,
        { posts: [], creators: [], hasMore: true }
      ),
      withSoftLimit(
        directYouTubeService.getDirectHomePosts({
          page,
          pageSize: ytTarget,
          ytCursor,
          signal,
          excludeIds: excludeSet,
          hardExcludeIds: crossHomeExclude,
          strictExclude: page > 1,
        }),
        8500,
        { posts: [], nextYtCursor: null, quotaExceeded: false }
      ),
    ]);

    if (
      signal?.aborted ||
      (mlSettled.status === 'rejected' && mlSettled.reason?.name === 'AbortError' && signal?.aborted) ||
      (socialSettled.status === 'rejected' && socialSettled.reason?.name === 'AbortError' && signal?.aborted) ||
      (ytSettled.status === 'rejected' && ytSettled.reason?.name === 'AbortError' && signal?.aborted)
    ) {
      throw new DOMException('Aborted', 'AbortError');
    }

    let mlPosts: Post[] = [];
    let mlTotal = 0;
    let mlHasMore = false;
    if (mlSettled.status === 'fulfilled') {
      mlPosts = filterPlayableVideos(Array.isArray(mlSettled.value?.posts) ? mlSettled.value.posts : []).filter(
        (p) => !isIdInExclusionSet(crossHomeExclude, p.id, p.externalId)
      );
      mlTotal = Number(mlSettled.value?.total || mlPosts.length);
      mlHasMore = Boolean(mlSettled.value?.hasMore);
    } else if (isBackendUnavailableError(mlSettled.reason)) {
      markMotherlandServerOffline();
    }

    let socialPosts: Post[] = [];
    let socialHasMore = false;
    if (socialSettled.status === 'fulfilled') {
      socialPosts = filterPlayableVideos(
        Array.isArray(socialSettled.value?.posts) ? socialSettled.value.posts : []
      ).filter((p) => !isIdInExclusionSet(crossHomeExclude, p.id, p.externalId));
      socialHasMore = Boolean(socialSettled.value?.hasMore);
    }

    let ytPosts: Post[] = [];
    let nextYtCursor: string | null = null;
    let quotaExceeded = false;
    if (ytSettled.status === 'fulfilled') {
      ytPosts = filterPlayableVideos(ytSettled.value.posts || []).filter(
        (p) => !isIdInExclusionSet(crossHomeExclude, p.id, p.externalId)
      );
      nextYtCursor = ytSettled.value.nextYtCursor;
      quotaExceeded = Boolean(ytSettled.value.quotaExceeded);
    }

    // Never allow Home to return 0 posts when network/unseen-history filters starve live queries
    if (ytPosts.length === 0) {
      try {
        const fbYt = await directYouTubeService.getDirectHomePosts({
          page,
          pageSize: ytTarget,
          ytCursor: '',
          signal,
          excludeIds: crossHomeExclude,
          hardExcludeIds: crossHomeExclude,
          strictExclude: false,
        });
        ytPosts = filterPlayableVideos(fbYt.posts || []).filter(
          (p) => !isIdInExclusionSet(crossHomeExclude, p.id, p.externalId)
        );
        if (!nextYtCursor) nextYtCursor = fbYt.nextYtCursor;
      } catch {
        // ignore fallback error
      }
    }
    if (socialPosts.length === 0) {
      try {
        const fbSocial = await standaloneSocialFeedService.getMixedFeed(page, socialTarget, signal, {
          bucket: 'home',
          excludeIds: crossHomeExclude,
        });
        socialPosts = filterPlayableVideos(fbSocial.posts || []).filter(
          (p) => !isIdInExclusionSet(crossHomeExclude, p.id, p.externalId)
        );
        if (fbSocial.hasMore) socialHasMore = true;
      } catch {
        // ignore fallback error
      }
    }

    // Prioritise unseen native MOTHERLAND posts over previously seen ones across refreshes & sessions
    if (mlPosts.length > 1 && excludeSet.size > 0) {
      const unseenMl = mlPosts.filter(
        (p) => !excludeSet.has(p.id) && !(p.externalId && excludeSet.has(p.externalId))
      );
      const seenMl = mlPosts.filter(
        (p) => excludeSet.has(p.id) || Boolean(p.externalId && excludeSet.has(p.externalId))
      );
      mlPosts = [...unseenMl, ...seenMl];
    }

    const prioritizeFollowedBucket = (list: Post[]): Post[] => {
      if (list.length <= 1) return list;
      const followed: Post[] = [];
      const rest: Post[] = [];
      for (const p of list) {
        if (isFollowedCreatorForFeed(p.author?.id, p.author?.displayName, p.author?.username)) {
          followed.push(p);
        } else {
          rest.push(p);
        }
      }
      return followed.length > 0 ? [...followed, ...rest] : list;
    };

    // Partition social posts strictly into all platform buckets
    mlPosts = prioritizeFollowedBucket(mlPosts);
    const bbPosts = prioritizeFollowedBucket(socialPosts.filter((p) => p.source === 'bilibili'));
    const tkPosts = prioritizeFollowedBucket(socialPosts.filter((p) => p.source === 'tiktok'));
    const igPosts = prioritizeFollowedBucket(socialPosts.filter((p) => p.source === 'instagram'));
    const fbPosts = prioritizeFollowedBucket(socialPosts.filter((p) => p.source === 'facebook'));
    ytPosts = prioritizeFollowedBucket(ytPosts);

    // Exact continuous platform rotation:
    // YouTube -> Bilibili -> TikTok -> Instagram -> Facebook (+ intermittent MOTHERLAND)
    const merged: Post[] = [];
    const seen = new Set<string>();
    const pushIfNew = (p: Post | undefined) => {
      if (!p || seen.has(p.id)) return false;
      seen.add(p.id);
      merged.push(p);
      return true;
    };

    let yi = 0;
    let bi = 0;
    let ti = 0;
    let ii = 0;
    let fi = 0;
    let mi = 0;
    const socialMaxRounds = Math.max(bbPosts.length, tkPosts.length, igPosts.length, fbPosts.length, 0);
    const maxRounds =
      socialMaxRounds > 0
        ? Math.min(Math.max(ytPosts.length, socialMaxRounds), socialMaxRounds + 1)
        : Math.max(ytPosts.length, mlPosts.length, 1);

    for (let r = 0; r < maxRounds && merged.length < pageSize; r++) {
      if (yi < ytPosts.length && merged.length < pageSize) pushIfNew(ytPosts[yi++]);
      if (bi < bbPosts.length && merged.length < pageSize) pushIfNew(bbPosts[bi++]);
      if (ti < tkPosts.length && merged.length < pageSize) pushIfNew(tkPosts[ti++]);
      if (ii < igPosts.length && merged.length < pageSize) pushIfNew(igPosts[ii++]);
      if (fi < fbPosts.length && merged.length < pageSize) pushIfNew(fbPosts[fi++]);
      // Interleave native MOTHERLAND posts intermittently ("মাঝে মাঝে") when MOTHERLAND has posts
      if (
        (r % 2 === 1 || (maxRounds === 1 && r === 0) || r === maxRounds - 1) &&
        mi < mlPosts.length &&
        merged.length < pageSize
      ) {
        pushIfNew(mlPosts[mi++]);
      }
    }
    while (mi < mlPosts.length && merged.length < pageSize) {
      pushIfNew(mlPosts[mi++]);
    }

    if (merged.length > 0) {
      void mirrorOnlinePosts(merged);
      recordShownFeedIds(
        'home',
        merged.map((p) => p.externalId || p.id)
      );
      // Warm ALL non-YouTube video streams in RAM + top 2 video dubs so every scroll plays at 0ms
      const playable = merged.filter((p) => p.mediaType === 'video' && Boolean(p.externalId || p.mediaUrl));
      playable.slice(0, 2).forEach((p, idx) => {
        if (p.source !== 'youtube' && p.mediaUrl) {
          warmVideoStreamFast(p.mediaUrl);
        }
        if (page === 1 && idx < 2) {
          prefetchVideoDubbing({
            dubKey: p.externalId || p.id,
            videoId: p.id,
            youtubeId: p.source === 'youtube' ? p.externalId || null : null,
            mediaUrl: p.mediaUrl || null,
            title: p.content,
            creatorName: p.author?.displayName,
          });
        }
      });
    }

    return {
      posts: merged,
      total: mlTotal + socialPosts.length + ytPosts.length,
      page,
      hasMore: mlHasMore || socialHasMore || Boolean(nextYtCursor) || merged.length > 0,
      nextYtCursor,
      quotaExceeded,
    };
  },

  async createPost(data: {
    content: string;
    mediaType?: 'image' | 'video' | 'none';
    mediaUrl?: string;
    images?: string[];
    thumbnailUrl?: string;
    mediaAspectRatio?: '1:1' | '4:5' | '16:9' | '9:16';
    hashtags?: string[];
    audience?: 'public' | 'friends' | 'only_me';
    platforms?: string[];
  }): Promise<{ post: Post; publishResults: any[] }> {
    if (!isMotherlandServerAvailable()) {
      const ready = await probeMotherlandServerQuick(2000);
      if (!ready) {
        throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার পোস্ট করুন।');
      }
    }
    const res = await authFetch(`${API_BASE}/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (isBackendUnavailableStatus(res.status)) {
      markMotherlandServerOffline();
      throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার পোস্ট করুন।');
    }
    return parseJsonOrThrow(res);
  },

  async sharePost(
    postId: string,
    caption?: string,
    postSnapshot?: {
      content?: string;
      mediaType?: 'image' | 'video' | 'none';
      mediaUrl?: string;
      thumbnailUrl?: string;
      mediaAspectRatio?: Post['mediaAspectRatio'];
      hashtags?: string[];
      source?: PlatformSource;
      externalUrl?: string;
      authorName?: string;
    }
  ): Promise<{ success: boolean; shares: number; post?: Post }> {
    this.recordRecommendationSignal({
      signalType: 'share',
      postId,
      title: caption || postSnapshot?.content,
      creatorName: postSnapshot?.authorName,
    });
    const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}/share`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        caption,
        ...(postSnapshot ? { postSnapshot } : {}),
      }),
    });
    return parseJsonOrThrow(res);
  },

  async reactToPost(
    postId: string,
    reaction: string,
    meta?: { creatorId?: string; creatorName?: string; title?: string }
  ): Promise<{ likes: number; userInteractions: any }> {
    this.recordRecommendationSignal({
      signalType: 'like',
      postId,
      creatorId: meta?.creatorId,
      creatorName: meta?.creatorName,
      title: meta?.title,
    });
    try {
      const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}/react`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reaction,
          ...(meta?.creatorId ? { creatorId: meta.creatorId } : {}),
          ...(meta?.creatorName ? { creatorName: meta.creatorName } : {}),
          ...(meta?.title ? { title: meta.title } : {}),
        }),
      });
      if (isBackendUnavailableStatus(res.status)) {
        return toggleLocalPostReaction(postId, reaction);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return toggleLocalPostReaction(postId, reaction);
      }
      throw err;
    }
  },

  async getPostComments(postId: string) {
    try {
      const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}/comments`);
      if (isBackendUnavailableStatus(res.status)) {
        return getLocalPostComments(postId);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return getLocalPostComments(postId);
      }
      throw err;
    }
  },

  async addPostComment(
    postId: string,
    text: string,
    parentId?: string,
    meta?: { creatorId?: string; creatorName?: string; title?: string }
  ) {
    this.recordRecommendationSignal({
      signalType: 'comment',
      postId,
      creatorId: meta?.creatorId,
      creatorName: meta?.creatorName,
      title: meta?.title || text,
    });
    try {
      const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          ...(parentId ? { parentId } : {}),
          ...(meta?.creatorId ? { creatorId: meta.creatorId } : {}),
          ...(meta?.creatorName ? { creatorName: meta.creatorName } : {}),
          ...(meta?.title ? { title: meta.title } : {}),
        }),
      });
      if (isBackendUnavailableStatus(res.status)) {
        return addLocalPostComment(postId, text, getCachedUserProfile(), parentId);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return addLocalPostComment(postId, text, getCachedUserProfile(), parentId);
      }
      throw err;
    }
  },

  async editPostComment(postId: string, commentId: string, text: string) {
    const res = await authFetch(
      `${API_BASE}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      }
    );
    return parseJsonOrThrow(res);
  },

  async deletePostComment(postId: string, commentId: string) {
    const res = await authFetch(
      `${API_BASE}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' }
    );
    return parseJsonOrThrow(res);
  },

  async togglePostCommentLike(postId: string, commentId: string) {
    const res = await authFetch(
      `${API_BASE}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`,
      { method: 'POST' }
    );
    return parseJsonOrThrow(res);
  },

  async toggleSavePost(postId: string): Promise<{ isSaved: boolean }> {
    const localResult = toggleLocalSavePost(postId);
    if (localResult.isSaved) {
      this.recordRecommendationSignal({ signalType: 'save', postId });
    }
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return localResult;
    }
    try {
      const res = await authFetch(`${API_BASE}/posts/${postId}/save`, {
        method: 'POST',
      });
      if (isBackendUnavailableStatus(res.status)) return localResult;
      return parseJsonOrThrow(res);
    } catch {
      return localResult;
    }
  },

  async updatePost(
    postId: string,
    payload: { content?: string; audience?: 'public' | 'friends' | 'only_me'; hashtags?: string[] }
  ): Promise<{ post: Post }> {
    const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async reportPost(postId: string, payload: { reason: string; details?: string }): Promise<{ success: boolean }> {
    const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async deletePost(postId: string) {
    deleteLocalPost(postId);
    if (postId.startsWith('post_local_') || !isMotherlandServerAvailable()) {
      return { success: true };
    }
    const res = await authFetch(`${API_BASE}/posts/${postId}`, {
      method: 'DELETE',
    });
    return parseJsonOrThrow(res);
  },

  // Stories (Multi-Platform Instant + MOTHERLAND Stories when awake)
  async getStories(signal?: AbortSignal): Promise<{ stories: Story[] }> {
    if (!isAppOnline()) {
      const offline = filterPlayableVideos(await getOfflineStories());
      return { stories: offline };
    }
    if (!isMotherlandServerAvailable()) {
      try {
        const stories = filterPlayableVideos(await standaloneSocialFeedService.getStandaloneStories(16, signal));
        return { stories };
      } catch (err: any) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        return { stories: [] };
      }
    }
    try {
      const res = await authFetch(`${API_BASE}/stories`, { signal, timeoutMs: 5500 });
      const data = await parseJsonOrThrow<{ stories: Story[] }>(res);
      markMotherlandServerOnline();
      const combined = filterPlayableVideos(Array.isArray(data?.stories) ? data.stories : []);
      if (combined.length > 0) {
        void mirrorOnlineStories(combined);
      }
      return { stories: combined };
    } catch (err) {
      if ((err as any)?.name === 'AbortError' && signal?.aborted) throw err;
      if (isBackendUnavailableError(err)) {
        markMotherlandServerOffline();
      }
      const stories = filterPlayableVideos(
        await standaloneSocialFeedService.getStandaloneStories(16, signal).catch(() => [])
      );
      return { stories };
    }
  },

  async createStory(data: { mediaUrl: string; mediaType?: 'image' | 'video'; caption?: string }) {
    if (!isMotherlandServerAvailable()) {
      const ready = await probeMotherlandServerQuick(2000);
      if (!ready) {
        throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার স্টোরি দিন।');
      }
    }
    const res = await authFetch(`${API_BASE}/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (isBackendUnavailableStatus(res.status)) {
      markMotherlandServerOffline();
      throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার স্টোরি দিন।');
    }
    return parseJsonOrThrow(res);
  },

  async markStoryViewed(storyId: string) {
    const localAck = markLocalStoryViewed(storyId);
    if (!isMotherlandServerAvailable()) return localAck;
    try {
      const res = await authFetch(`${API_BASE}/stories/${storyId}/view`, {
        method: 'POST',
      });
      if (!res.ok) return localAck;
      return res.json();
    } catch {
      return localAck;
    }
  },

  async deleteStory(storyId: string) {
    const res = await authFetch(`${API_BASE}/stories/${storyId}`, {
      method: 'DELETE',
    });
    return parseJsonOrThrow(res);
  },

  // Videos & Watch History / Suppression / Saved Collection / Drafts
  async getShorts(
    includeWatched = false,
    page = 1,
    pageSize = 12,
    pageToken = '',
    signal?: AbortSignal
  ): Promise<{
    shorts: ShortVideo[];
    page?: number;
    nextPageToken?: string | null;
    hasMore?: boolean;
    quotaExceeded?: boolean;
    exhaustedReason?: string;
  }> {
    if (!isAppOnline()) {
      return { shorts: await getOfflineShorts(), page: 1, nextPageToken: null, hasMore: false };
    }

    const shortsForbiddenSet = includeWatched
      ? new Set<string>()
      : getSectionExcludeIdsSet('shorts', page > 1 || Boolean(pageToken));

    const fetchNativeShorts = async () => {
      if (!isMotherlandServerAvailable()) {
        return { shorts: [], hasMore: false };
      }
      const params = new URLSearchParams({
        nativeOnly: '1',
        page: String(page),
        pageSize: String(Math.max(4, Math.floor(pageSize / 2))),
      });
      if (includeWatched) {
        params.set('includeWatched', '1');
      } else {
        params.set('strictExclude', '1');
      }
      const res = await authFetch(`${API_BASE}/videos/shorts?${params.toString()}`, {
        signal,
        timeoutMs: 4500,
      });
      if (!res.ok) throw new Error(`Shorts backend ${res.status}`);
      markMotherlandServerOnline();
      return (await res.json()) as { shorts: ShortVideo[]; hasMore?: boolean };
    };

    const [mlSettled, ytSettled, socialSettled] = await Promise.allSettled([
      fetchNativeShorts(),
      directYouTubeService.getDirectShortsFeed({
        page,
        pageSize: Math.max(5, Math.ceil(pageSize * 0.5)),
        pageToken,
        signal,
        excludeIds: shortsForbiddenSet,
      }),
      this.getSocialMixedFeed(page, Math.max(24, pageSize * 2), signal, {
        bucket: 'shorts',
        maxDurationSec: 180,
        excludeIds: shortsForbiddenSet,
        strictExclude: false,
      }),
    ]);

    if (
      (mlSettled.status === 'rejected' && mlSettled.reason?.name === 'AbortError') ||
      (ytSettled.status === 'rejected' && ytSettled.reason?.name === 'AbortError') ||
      (socialSettled.status === 'rejected' && socialSettled.reason?.name === 'AbortError')
    ) {
      throw new DOMException('Aborted', 'AbortError');
    }

    let nativeShorts: ShortVideo[] = [];
    if (mlSettled.status === 'fulfilled') {
      nativeShorts = filterPlayableVideos(Array.isArray(mlSettled.value?.shorts) ? mlSettled.value.shorts : []).filter(
        (s) => !isIdInExclusionSet(shortsForbiddenSet, s.id, s.youtubeId)
      );
    } else if (isBackendUnavailableError(mlSettled.reason)) {
      markMotherlandServerOffline();
    }

    let ytShorts: ShortVideo[] = [];
    let nextPageToken: string | null = null;
    let ytHasMore = false;
    let quotaExceeded = false;
    if (ytSettled.status === 'fulfilled') {
      ytShorts = filterPlayableVideos(ytSettled.value.shorts || []).filter(
        (s) => !isIdInExclusionSet(shortsForbiddenSet, s.id, s.youtubeId)
      );
      nextPageToken = ytSettled.value.nextPageToken;
      ytHasMore = Boolean(ytSettled.value.hasMore);
      quotaExceeded = Boolean(ytSettled.value.quotaExceeded);
    }

    const toShortFromPost = (p: Post): ShortVideo => {
      const durSec = parseMediaDurationSeconds(p.videoDuration, 24);
      return {
        id: p.id,
        source: p.source,
        videoUrl: p.mediaUrl || '',
        thumbnailUrl: p.thumbnailUrl || '',
        title: p.content || `${p.author.displayName} Reel`,
        caption: p.content || '',
        durationSeconds: Math.max(5, durSec),
        aspectRatio: '9:16',
        hashtags: p.hashtags || [],
        creator: {
          id: p.author.id,
          name: p.author.displayName,
          username: p.author.username,
          avatar: p.author.avatar,
          isVerified: p.author.isVerified,
        },
        stats: {
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
          shares: p.stats?.shares || 0,
          views: p.stats?.views || 0,
        },
        createdAt: p.createdAt,
      };
    };

    const socialShortPosts =
      socialSettled.status === 'fulfilled'
        ? (socialSettled.value?.posts || []).filter(
            (p) =>
              p.mediaType === 'video' &&
              Boolean(p.mediaUrl) &&
              !isIdInExclusionSet(shortsForbiddenSet, p.id, p.externalId)
          )
        : [];
    const prioritizeFollowedShorts = (list: ShortVideo[]): ShortVideo[] => {
      if (list.length <= 1) return list;
      const followed: ShortVideo[] = [];
      const rest: ShortVideo[] = [];
      for (const s of list) {
        if (isFollowedCreatorForFeed(s.creator?.id, s.creator?.name, s.creator?.username)) {
          followed.push(s);
        } else {
          rest.push(s);
        }
      }
      return followed.length > 0 ? [...followed, ...rest] : list;
    };

    const bbShorts = prioritizeFollowedShorts(socialShortPosts.filter((p) => p.source === 'bilibili').map(toShortFromPost));
    const tkShorts = prioritizeFollowedShorts(socialShortPosts.filter((p) => p.source === 'tiktok').map(toShortFromPost));
    const igShorts = prioritizeFollowedShorts(socialShortPosts.filter((p) => p.source === 'instagram').map(toShortFromPost));
    const fbShorts = prioritizeFollowedShorts(socialShortPosts.filter((p) => p.source === 'facebook').map(toShortFromPost));
    ytShorts = prioritizeFollowedShorts(ytShorts);
    nativeShorts = prioritizeFollowedShorts(nativeShorts);

    // Exact rotation: YouTube -> Bilibili -> TikTok -> Instagram -> Facebook (+ intermittent MOTHERLAND)
    const combined: ShortVideo[] = [];
    const seen = new Set<string>();
    const pushShort = (s: ShortVideo | undefined) => {
      if (!s || seen.has(s.id)) return;
      if (isIdInExclusionSet(shortsForbiddenSet, s.id, s.youtubeId)) return;
      seen.add(s.id);
      combined.push(s);
    };
    let ni = 0;
    let yi = 0;
    let bi = 0;
    let ti = 0;
    let ii = 0;
    let fi = 0;
    const socialShortRounds = Math.max(bbShorts.length, tkShorts.length, igShorts.length, fbShorts.length, 0);
    const maxShortRounds =
      socialShortRounds > 0
        ? Math.min(Math.max(ytShorts.length, socialShortRounds), socialShortRounds + 1)
        : Math.max(ytShorts.length, nativeShorts.length, 1);
    for (let r = 0; r < maxShortRounds; r++) {
      if (yi < ytShorts.length) pushShort(ytShorts[yi++]);
      if (bi < bbShorts.length) pushShort(bbShorts[bi++]);
      if (ti < tkShorts.length) pushShort(tkShorts[ti++]);
      if (ii < igShorts.length) pushShort(igShorts[ii++]);
      if (fi < fbShorts.length) pushShort(fbShorts[fi++]);
      if ((r % 2 === 1 || (maxShortRounds === 1 && r === 0) || r === maxShortRounds - 1) && ni < nativeShorts.length) {
        pushShort(nativeShorts[ni++]);
      }
    }
    while (ni < nativeShorts.length) pushShort(nativeShorts[ni++]);

    if (combined.length > 0) {
      combined
        .filter((s) => s.source !== 'youtube' && s.videoUrl)
        .slice(0, 2)
        .forEach((s) => warmVideoStreamFast(s.videoUrl));
      void mirrorOnlineShorts(combined);
      if (!includeWatched) {
        recordShownFeedIds(
          'shorts',
          combined.map((s) => s.youtubeId || s.id)
        );
      }
    }
    return {
      shorts: combined,
      page,
      nextPageToken,
      hasMore: true,
      quotaExceeded,
    };
  },

  async createShort(data: {
    videoUrl: string;
    thumbnailUrl?: string;
    title: string;
    caption?: string;
    hashtags?: string[];
    durationSeconds: number;
    aspectRatio?: string;
  }) {
    if (!isMotherlandServerAvailable()) {
      const ready = await probeMotherlandServerQuick(2000);
      if (!ready) {
        throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার শর্টস আপলোড করুন।');
      }
    }
    const res = await authFetch(`${API_BASE}/videos/shorts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (isBackendUnavailableStatus(res.status)) {
      markMotherlandServerOffline();
      throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার শর্টস আপলোড করুন।');
    }
    return parseJsonOrThrow(res);
  },

  async getLongVideos(includeWatched = false, signal?: AbortSignal): Promise<{ videos: LongVideo[] }> {
    if (!isAppOnline()) {
      return { videos: await getOfflineLongVideos() };
    }
    const qs = includeWatched ? '?includeWatched=1' : '';
    const crossVideoExclude = getSectionExcludeIdsSet('video', false);
    const recentVideoSet = includeWatched ? crossVideoExclude : getSectionExcludeIdsSet('video', true);

    const fetchNativeLong = async (): Promise<LongVideo[]> => {
      if (!isMotherlandServerAvailable()) return [];
      try {
        const res = await authFetch(`${API_BASE}/videos/long${qs}`, { signal, timeoutMs: 4500 });
        const data = await parseJsonOrThrow<{ videos: LongVideo[] }>(res);
        markMotherlandServerOnline();
        return Array.isArray(data?.videos) ? data.videos : [];
      } catch (err: any) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        if (isBackendUnavailableError(err)) markMotherlandServerOffline();
        return [];
      }
    };

    const postToLongVideo = (p: Post): LongVideo | null => {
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
    };

    const [nativeSettled, ytSettled, socialSettled] = await Promise.allSettled([
      isMotherlandServerAvailable() ? fetchNativeLong() : Promise.resolve([] as LongVideo[]),
      directYouTubeService.getFeed({
        type: 'long',
        bucket: 'video',
        category: 'all',
        pageSize: 16,
        signal,
        excludeIds: recentVideoSet,
        hardExcludeIds: crossVideoExclude,
        strictExclude: false,
        minDurationSec: 121,
      }),
      this.getSocialMixedFeed(1, 28, signal, {
        bucket: 'video',
        minDurationSec: 121,
        excludeIds: crossVideoExclude,
        strictExclude: false,
      }),
    ]);

    if (
      (nativeSettled.status === 'rejected' && nativeSettled.reason?.name === 'AbortError' && signal?.aborted) ||
      (ytSettled.status === 'rejected' && ytSettled.reason?.name === 'AbortError' && signal?.aborted) ||
      (socialSettled.status === 'rejected' && socialSettled.reason?.name === 'AbortError' && signal?.aborted)
    ) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const filterLongVideoList = (list: LongVideo[]) =>
      filterPlayableVideos(list).filter(
        (v) =>
          isLongDurationSeconds(v.duration, v.isLive) &&
          !isIdInExclusionSet(crossVideoExclude, v.id, v.youtubeId)
      );

    let nativeList = filterLongVideoList(nativeSettled.status === 'fulfilled' ? nativeSettled.value : []);
    if (!includeWatched && recentVideoSet.size > 0 && nativeList.length > 1) {
      nativeList = [
        ...nativeList.filter((v) => !isIdInExclusionSet(recentVideoSet, v.id, v.youtubeId)),
        ...nativeList.filter((v) => isIdInExclusionSet(recentVideoSet, v.id, v.youtubeId)),
      ];
    }

    const ytList: LongVideo[] = filterLongVideoList(
      ytSettled.status === 'fulfilled' ? ((ytSettled.value.items || []) as LongVideo[]) : []
    );
    const socialVideoPosts = filterPlayableVideos(
      socialSettled.status === 'fulfilled'
        ? (socialSettled.value?.posts || []).filter((p) => p.mediaType === 'video' && Boolean(p.mediaUrl))
        : []
    );
    const toSafeLongBucket = (src: PlatformSource) =>
      socialVideoPosts
        .filter((p) => p.source === src)
        .map(postToLongVideo)
        .filter((v): v is LongVideo => Boolean(v && !isIdInExclusionSet(crossVideoExclude, v.id, v.youtubeId)));
    const bbList = toSafeLongBucket('bilibili');
    const tkList = toSafeLongBucket('tiktok');
    const igList = toSafeLongBucket('instagram');
    const fbList = toSafeLongBucket('facebook');

    const combined: LongVideo[] = [];
    const seenIds = new Set<string>();
    const pushUnique = (v: LongVideo | undefined) => {
      if (!v) return;
      const key = v.youtubeId || v.id;
      if (!key || seenIds.has(key)) return;
      if (!isLongDurationSeconds(v.duration, v.isLive)) return;
      if (isIdInExclusionSet(crossVideoExclude, v.id, v.youtubeId)) return;
      seenIds.add(key);
      combined.push(v);
    };

    const socialLongRounds = Math.max(bbList.length, tkList.length, igList.length, fbList.length, 0);
    const maxRounds =
      socialLongRounds > 0
        ? Math.min(Math.max(ytList.length, socialLongRounds), socialLongRounds + 1)
        : Math.max(ytList.length, nativeList.length, 1);
    let yi = 0;
    let bi = 0;
    let ti = 0;
    let ii = 0;
    let fi = 0;
    let ni = 0;
    for (let r = 0; r < maxRounds; r++) {
      if (yi < ytList.length) pushUnique(ytList[yi++]);
      if (bi < bbList.length) pushUnique(bbList[bi++]);
      if (ti < tkList.length) pushUnique(tkList[ti++]);
      if (ii < igList.length) pushUnique(igList[ii++]);
      if (fi < fbList.length) pushUnique(fbList[fi++]);
      if ((r % 2 === 1 || (maxRounds === 1 && r === 0) || r === maxRounds - 1) && ni < nativeList.length) {
        pushUnique(nativeList[ni++]);
      }
    }
    while (ni < nativeList.length) pushUnique(nativeList[ni++]);

    if (combined.length > 0) {
      if (!includeWatched) {
        recordShownFeedIds(
          'video',
          combined.map((v) => v.youtubeId || v.id)
        );
      }
      void mirrorOnlineLongVideos(combined.slice(0, 20));
      return { videos: combined };
    }

    return { videos: [] };
  },

  async createLongVideo(data: { videoUrl: string; thumbnailUrl?: string; title: string; description?: string; duration?: string; tags?: string[] }) {
    if (!isMotherlandServerAvailable()) {
      const ready = await probeMotherlandServerQuick(2000);
      if (!ready) {
        throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার ভিডিও আপলোড করুন।');
      }
    }
    const res = await authFetch(`${API_BASE}/videos/long`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (isBackendUnavailableStatus(res.status)) {
      markMotherlandServerOffline();
      throw new Error('মাদারল্যান্ড সোশ্যাল মিডিয়া এখনো প্রস্তুত হচ্ছে—একটু পর আবার ভিডিও আপলোড করুন।');
    }
    return parseJsonOrThrow(res);
  },

  async recordWatchProgress(payload: {
    videoId: string;
    youtubeId?: string;
    videoType: 'long' | 'short';
    source?: string;
    title: string;
    thumbnailUrl?: string;
    channelTitle?: string;
    duration?: string;
    watchSeconds: number;
    durationSeconds?: number;
    completed?: boolean;
  }): Promise<{ success: boolean; record?: WatchHistoryRecord; suppressionDays?: number }> {
    recordFeedSignal({
      signalType: payload.completed ? 'complete' : 'watch_progress',
      videoId: payload.youtubeId || payload.videoId,
      creatorName: payload.channelTitle,
      title: payload.title,
      watchSeconds: payload.watchSeconds,
      durationSeconds: payload.durationSeconds,
      language: detectContentLanguage(`${payload.title} ${payload.channelTitle || ''}`),
    });
    const localRecord = recordLocalWatchProgress(payload);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return { success: true, record: localRecord, suppressionDays: 7 };
    }
    try {
      const res = await authFetch(`${API_BASE}/videos/watch-progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) {
        return { success: true, record: localRecord, suppressionDays: 7 };
      }
      return parseJsonOrThrow(res);
    } catch {
      return { success: true, record: localRecord, suppressionDays: 7 };
    }
  },

  async getWatchHistory(): Promise<{ history: WatchHistoryRecord[]; suppressionDays: number }> {
    const local = getLocalWatchHistory();
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return local;
    }
    try {
      const res = await authFetch(`${API_BASE}/videos/history`);
      if (!res.ok) return local;
      const data = await res.json();
      const mergedMap = new Map<string, WatchHistoryRecord>();
      for (const item of [...(data?.history || []), ...local.history]) {
        const key = item.youtubeId || item.videoId;
        if (key && !mergedMap.has(key)) mergedMap.set(key, item);
      }
      return {
        history: Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b.lastViewedAt).getTime() - new Date(a.lastViewedAt).getTime()
        ),
        suppressionDays: data?.suppressionDays || local.suppressionDays,
      };
    } catch {
      return local;
    }
  },

  async deleteWatchHistoryItem(videoId: string): Promise<{ success: boolean; removed: boolean }> {
    const localRemoved = deleteLocalWatchHistoryItem(videoId);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return { success: true, removed: localRemoved };
    }
    try {
      const res = await authFetch(`${API_BASE}/videos/history/${encodeURIComponent(videoId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return { success: true, removed: localRemoved };
      return parseJsonOrThrow(res);
    } catch {
      return { success: true, removed: localRemoved };
    }
  },

  async toggleSaveVideo(payload: {
    videoId: string;
    videoType: 'long' | 'short';
    source?: string;
    youtubeId?: string;
    title: string;
    thumbnailUrl?: string;
    channelTitle?: string;
    channelAvatar?: string;
    duration?: string;
    videoUrl?: string;
  }): Promise<{ isSaved: boolean; savedVideos?: SavedVideoItem[] }> {
    const localRes = toggleLocalSaveVideo(payload);
    if (localRes.isSaved) {
      this.recordRecommendationSignal({
        signalType: 'save',
        videoId: payload.youtubeId || payload.videoId,
        creatorName: payload.channelTitle,
        title: payload.title,
      });
    }
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return localRes;
    }
    try {
      const res = await authFetch(`${API_BASE}/videos/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async getSavedCollection(): Promise<{ posts: Post[]; videos: SavedVideoItem[] }> {
    const local = getLocalSavedCollection();
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return local;
    }
    try {
      const res = await authFetch(`${API_BASE}/saved`);
      if (!res.ok) return local;
      const data = await res.json();
      const postMap = new Map<string, Post>();
      for (const p of [...(data?.posts || []), ...local.posts]) {
        if (p?.id && !postMap.has(p.id)) postMap.set(p.id, p);
      }
      const videoMap = new Map<string, SavedVideoItem>();
      for (const v of [...(data?.videos || []), ...local.videos]) {
        const k = v.youtubeId || v.videoId;
        if (k && !videoMap.has(k)) videoMap.set(k, v);
      }
      return {
        posts: Array.from(postMap.values()),
        videos: Array.from(videoMap.values()),
      };
    } catch {
      return local;
    }
  },

  async getDrafts(): Promise<{ drafts: DraftPost[] }> {
    const local = getLocalDrafts();
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return local;
    }
    try {
      const res = await authFetch(`${API_BASE}/drafts`);
      if (!res.ok) return local;
      const data = await res.json();
      const merged = new Map<string, DraftPost>();
      for (const d of [...local.drafts, ...(data?.drafts || [])]) {
        if (d?.id && !merged.has(d.id)) merged.set(d.id, d);
      }
      return { drafts: Array.from(merged.values()) };
    } catch {
      return local;
    }
  },

  async saveDraft(draft: {
    id?: string;
    mode: 'post' | 'story' | 'short';
    content: string;
    shortTitle?: string;
    mediaType?: 'image' | 'video' | 'none';
    mediaUrl?: string;
    images?: string[];
    hashtags?: string[];
    audience?: 'public' | 'friends' | 'only_me';
  }): Promise<{ draft: DraftPost }> {
    const local = saveLocalDraft(draft);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return local;
    }
    try {
      const res = await authFetch(`${API_BASE}/drafts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (isBackendUnavailableStatus(res.status)) return local;
      return parseJsonOrThrow(res);
    } catch {
      return local;
    }
  },

  async deleteDraft(id: string): Promise<{ success: boolean }> {
    deleteLocalDraft(id);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return { success: true };
    }
    try {
      const res = await authFetch(`${API_BASE}/drafts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return { success: true };
      return parseJsonOrThrow(res);
    } catch {
      return { success: true };
    }
  },

  // Friends & Social Graph
  async getFriendsData(): Promise<{
    friends: UserProfile[];
    suggested: UserProfile[];
    pendingRequests: FriendRequest[];
    sentRequests: FriendRequest[];
    blockedUsers: UserProfile[];
  }> {
    if (!isMotherlandServerAvailable()) {
      return { friends: [], suggested: [], pendingRequests: [], sentRequests: [], blockedUsers: [] };
    }
    const res = await authFetch(`${API_BASE}/friends?seed=${encodeURIComponent(getSessionSeed())}`);
    return parseJsonOrThrow(res);
  },

  async sendFriendRequest(targetUserId: string): Promise<{ success: boolean; request?: any; status?: string }> {
    const res = await authFetch(`${API_BASE}/friends/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId }),
    });
    return parseJsonOrThrow(res);
  },

  async respondFriendRequest(requestId: string, action: 'accept' | 'reject' | 'cancel') {
    const res = await authFetch(`${API_BASE}/friends/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, action }),
    });
    return parseJsonOrThrow(res);
  },

  async removeFriend(userId: string) {
    const res = await authFetch(`${API_BASE}/friends/remove`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    return parseJsonOrThrow(res);
  },

  async toggleFollow(userId: string): Promise<{
    isFollowing: boolean;
    followersCount: number;
    followingCount: number;
    targetFollowersCount: number;
    targetFollowingCount: number;
  }> {
    this.recordRecommendationSignal({ signalType: 'follow', creatorId: userId });
    const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/follow`, {
      method: 'POST',
    });
    return parseJsonOrThrow(res);
  },

  async getUserNetwork(userId: string): Promise<{
    friends: UserProfile[];
    supporters: UserProfile[];
    supporting: UserProfile[];
  }> {
    const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/network`);
    return parseJsonOrThrow(res);
  },

  async toggleBlock(userId: string) {
    const res = await authFetch(`${API_BASE}/users/${userId}/block`, {
      method: 'POST',
    });
    return parseJsonOrThrow(res);
  },

  // Notifications
  async getNotifications(category?: string): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    if (!isMotherlandServerAvailable()) return { notifications: [], unreadCount: 0 };
    const params = new URLSearchParams();
    if (category && category !== 'all') params.set('category', category);
    const res = await authFetch(`${API_BASE}/notifications?${params.toString()}`);
    if (!res.ok) return { notifications: [], unreadCount: 0 };
    return res.json();
  },

  async markNotificationsRead(id?: string) {
    const res = await authFetch(`${API_BASE}/notifications/mark-read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    return parseJsonOrThrow(res);
  },

  async deleteNotification(id: string) {
    const res = await authFetch(`${API_BASE}/notifications/${id}`, {
      method: 'DELETE',
    });
    return parseJsonOrThrow(res);
  },

  // MOTHERLAND WAVE Messaging, Groups, Disappearing Messages, Calls & WebRTC
  async getWebRtcConfig(): Promise<{
    iceServers: { urls: string | string[]; username?: string; credential?: string }[];
    hasTurn: boolean;
  }> {
    const res = await authFetch(`${API_BASE}/webrtc/config`);
    return parseJsonOrThrow(res);
  },

  async getCallHistory(): Promise<{ calls: CallRecord[] }> {
    const res = await authFetch(`${API_BASE}/calls`);
    return parseJsonOrThrow(res);
  },

  async logCall(payload: {
    callId?: string;
    conversationId?: string;
    callType?: 'audio' | 'video';
    status?: CallRecord['status'];
    durationSeconds?: number;
    calleeIds?: string[];
  }): Promise<{ call: CallRecord }> {
    const res = await authFetch(`${API_BASE}/calls/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async getConversations(): Promise<{ conversations: Conversation[]; totalUnread?: number }> {
    if (!isMotherlandServerAvailable()) return { conversations: [], totalUnread: 0 };
    const res = await authFetch(`${API_BASE}/messages/conversations`);
    return parseJsonOrThrow(res);
  },

  async createDirectConversation(targetUserId: string): Promise<{ conversation: Conversation }> {
    const res = await authFetch(`${API_BASE}/messages/direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId }),
    });
    return parseJsonOrThrow(res);
  },

  async createGroupConversation(payload: {
    name: string;
    memberIds: string[];
    photo?: string;
  }): Promise<{ conversation: Conversation }> {
    const res = await authFetch(`${API_BASE}/messages/group`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async respondMessageRequest(
    conversationId: string,
    action: 'accept' | 'decline'
  ): Promise<{ conversation: Conversation }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/respond-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    return parseJsonOrThrow(res);
  },

  async addGroupMembers(
    conversationId: string,
    memberIds: string[]
  ): Promise<{ conversation: Conversation; systemMessage?: ChatMessage }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberIds }),
    });
    return parseJsonOrThrow(res);
  },

  async removeGroupMember(
    conversationId: string,
    userId: string
  ): Promise<{ conversation: Conversation; systemMessage?: ChatMessage }> {
    const res = await authFetch(
      `${API_BASE}/messages/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
    return parseJsonOrThrow(res);
  },

  async setGroupAdmin(
    conversationId: string,
    targetUserId: string,
    makeAdmin: boolean
  ): Promise<{ conversation: Conversation }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId, makeAdmin }),
    });
    return parseJsonOrThrow(res);
  },

  async leaveGroup(conversationId: string): Promise<{ success: boolean }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/leave`, {
      method: 'POST',
    });
    return parseJsonOrThrow(res);
  },

  async updateConversationSettings(
    conversationId: string,
    updates: {
      name?: string;
      photo?: string;
      disappearingSeconds?: number;
      isMuted?: boolean;
      isArchived?: boolean;
      isPinned?: boolean;
    }
  ): Promise<{ conversation: Conversation }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    return parseJsonOrThrow(res);
  },

  async searchChatMessages(conversationId: string, query: string): Promise<{ messages: ChatMessage[] }> {
    const res = await authFetch(
      `${API_BASE}/messages/${encodeURIComponent(conversationId)}/search?q=${encodeURIComponent(query)}`
    );
    return parseJsonOrThrow(res);
  },

  async getConversationMedia(conversationId: string): Promise<{
    items: (ChatAttachment & { messageId: string; senderName: string; createdAt: string })[];
    links: { url: string; messageId: string; senderName: string; createdAt: string }[];
  }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/media`);
    return parseJsonOrThrow(res);
  },

  async getMessages(
    conversationId: string,
    beforeId?: string,
    limit = 40,
    markRead = true
  ): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
    const params = new URLSearchParams({
      limit: String(limit),
      markRead: markRead ? '1' : '0',
    });
    if (beforeId) params.set('beforeId', beforeId);
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}?${params.toString()}`);
    return parseJsonOrThrow(res);
  },

  async markConversationRead(conversationId: string): Promise<{ success: boolean; unreadCount?: number }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/read`, {
      method: 'POST',
    });
    return parseJsonOrThrow(res);
  },

  async sendMessage(
    conversationId: string,
    text: string,
    mediaUrl?: string,
    extra?: {
      mediaType?: 'image' | 'video' | 'audio' | 'file';
      fileName?: string;
      fileSize?: number;
      mimeType?: string;
      attachments?: ChatAttachment[];
      audioDuration?: number;
      audioWaveform?: number[];
      replyTo?: ChatReplySnapshot;
      forwardedFrom?: { messageId: string; senderName: string };
      messageType?: 'text' | 'system' | 'call';
    }
  ): Promise<{ message: ChatMessage; conversation?: Conversation }> {
    const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, mediaUrl, ...extra }),
    });
    return parseJsonOrThrow(res);
  },

  async editMessage(conversationId: string, msgId: string, text: string): Promise<{ message: ChatMessage }> {
    const res = await authFetch(
      `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      }
    );
    return parseJsonOrThrow(res);
  },

  async deleteMessage(
    conversationId: string,
    msgId: string,
    mode: 'me' | 'everyone' = 'everyone'
  ): Promise<{ success: boolean; message: ChatMessage }> {
    const res = await authFetch(
      `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}?mode=${mode}`,
      { method: 'DELETE' }
    );
    return parseJsonOrThrow(res);
  },

  async reactToMessage(
    conversationId: string,
    msgId: string,
    emoji: string
  ): Promise<{ message: ChatMessage }> {
    const res = await authFetch(
      `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}/react`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emoji }),
      }
    );
    return parseJsonOrThrow(res);
  },

  async pinMessage(
    conversationId: string,
    msgId: string
  ): Promise<{ message: ChatMessage; pinnedMessageIds: string[] }> {
    const res = await authFetch(
      `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}/pin`,
      { method: 'POST' }
    );
    return parseJsonOrThrow(res);
  },

  // Platform Adapters
  async getPlatformAdapters(): Promise<{ adapters: PlatformAdapterInfo[] }> {
    if (!isMotherlandServerAvailable()) return { adapters: [] };
    const res = await authFetch(`${API_BASE}/platforms/status`);
    return res.json();
  },

  async multiPublish(data: { content: string; mediaUrl?: string; mediaType?: string; platforms: string[] }): Promise<PublishingJob> {
    const res = await authFetch(`${API_BASE}/platforms/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return parseJsonOrThrow(res);
  },

  // Multi-Server Registry & Owner Config Chat
  async getServers(): Promise<{
    servers: ServerRegistryEntry[];
    primaryServerId: string;
    dreamWorldServer?: ServerRegistryEntry;
  }> {
    const res = await authFetch(`${API_BASE}/servers`);
    return parseJsonOrThrow(res);
  },

  async createServer(payload: Partial<ServerRegistryEntry> & { name: string; baseUrl: string }): Promise<{ server: ServerRegistryEntry }> {
    const res = await authFetch(`${API_BASE}/servers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async updateServer(id: string, payload: Partial<ServerRegistryEntry>): Promise<{ server: ServerRegistryEntry }> {
    const res = await authFetch(`${API_BASE}/servers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async deleteServer(id: string): Promise<{ success: boolean }> {
    const res = await authFetch(`${API_BASE}/servers/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return parseJsonOrThrow(res);
  },

  async testServerHealth(id: string): Promise<{
    server?: ServerRegistryEntry;
    probeUrl: string;
    httpStatus: number;
    latencyMs: number;
    healthStatus: 'healthy' | 'degraded' | 'offline';
    error?: string;
  }> {
    const res = await authFetch(`${API_BASE}/servers/${encodeURIComponent(id)}/test`, { method: 'POST' });
    return parseJsonOrThrow(res);
  },

  async setPrimaryServer(id: string): Promise<{ server: ServerRegistryEntry; previousPrimaryId?: string }> {
    const res = await authFetch(`${API_BASE}/servers/${encodeURIComponent(id)}/set-primary`, { method: 'POST' });
    return parseJsonOrThrow(res);
  },

  async rollbackPrimaryServer(): Promise<{ server: ServerRegistryEntry }> {
    const res = await authFetch(`${API_BASE}/servers/rollback`, { method: 'POST' });
    return parseJsonOrThrow(res);
  },

  async getServerHistory(): Promise<{ history: ServerSwitchHistoryEntry[] }> {
    const res = await authFetch(`${API_BASE}/servers/history`);
    return parseJsonOrThrow(res);
  },

  async getAdminServerChat(): Promise<{ messages: AdminConfigChatMessage[] }> {
    const res = await authFetch(`${API_BASE}/admin/servers/chat`);
    return parseJsonOrThrow(res);
  },

  async sendAdminServerChat(text: string, confirm = false): Promise<{
    ownerMessage: AdminConfigChatMessage;
    systemMessage: AdminConfigChatMessage;
    servers: ServerRegistryEntry[];
  }> {
    const res = await authFetch(`${API_BASE}/admin/servers/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, confirm }),
    });
    return parseJsonOrThrow(res);
  },

  // Motherland live (Live TV Channels — 100% Serverless Browser-Direct via IPTV-org & YouTube Live)
  async getMotherlandLiveChannels(params?: {
    region?: string;
    category?: string;
    q?: string;
    refresh?: string;
  }): Promise<{
    channels: any[];
    total: number;
    counts?: { all: number; BD: number; BANGLA: number; CARTOON: number; PK: number; IN: number };
  }> {
    return getServerlessLiveCatalog(params);
  },

  async resolveMotherlandYoutubeLive(channelId: string): Promise<{
    videoId: string;
    title: string;
    channelAvatar?: string;
  }> {
    return resolveServerlessYoutubeLive(channelId, (q, cid) =>
      directYouTubeService.searchLiveBroadcastDirect(q, cid)
    );
  },

  async getMotherlandLiveChannelSocial(channelId: string): Promise<{
    likesCount: number;
    isLiked: boolean;
    comments: Array<{
      id: string;
      channelId: string;
      userId: string;
      authorName: string;
      authorAvatar?: string;
      text: string;
      createdAt: string;
    }>;
  }> {
    const local = getLocalLiveChannelSocial(channelId);
    if (!isMotherlandServerAvailable()) return local;
    try {
      const res = await authFetch(`${API_BASE}/motherland-live/channel-social/${encodeURIComponent(channelId)}`);
      if (!res.ok) return local;
      return res.json();
    } catch {
      return local;
    }
  },

  async toggleMotherlandLiveLike(channelId: string): Promise<{ likesCount: number; isLiked: boolean }> {
    const local = toggleLocalLiveLike(channelId);
    if (!isMotherlandServerAvailable()) return local;
    try {
      const res = await authFetch(`${API_BASE}/motherland-live/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId }),
      });
      if (isBackendUnavailableStatus(res.status)) return local;
      return parseJsonOrThrow(res);
    } catch {
      return local;
    }
  },

  async addMotherlandLiveComment(channelId: string, text: string): Promise<{
    comment: any;
    comments: any[];
  }> {
    const local = addLocalLiveComment(channelId, text, getCachedUserProfile());
    if (!isMotherlandServerAvailable()) return local;
    try {
      const res = await authFetch(`${API_BASE}/motherland-live/comment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId, text }),
      });
      if (isBackendUnavailableStatus(res.status)) return local;
      return parseJsonOrThrow(res);
    } catch {
      return local;
    }
  },

  async getMotherlandLivePrefs(): Promise<{ favorites: string[]; recent: string[] }> {
    const local = getLocalLivePrefs();
    if (!isMotherlandServerAvailable()) return local;
    try {
      const res = await authFetch(`${API_BASE}/motherland-live/prefs`);
      if (!res.ok) return local;
      return res.json();
    } catch {
      return local;
    }
  },

  async toggleMotherlandLiveFavorite(channelId: string): Promise<{ favorites: string[]; isFavorite: boolean }> {
    const local = toggleLocalLiveFavorite(channelId);
    if (!isMotherlandServerAvailable()) return local;
    try {
      const res = await authFetch(`${API_BASE}/motherland-live/favorite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId }),
      });
      if (isBackendUnavailableStatus(res.status)) return local;
      return parseJsonOrThrow(res);
    } catch {
      return local;
    }
  },

  async recordMotherlandLiveRecent(channelId: string): Promise<{ recent: string[] }> {
    const local = recordLocalLiveRecent(channelId);
    if (!isMotherlandServerAvailable()) return local;
    try {
      const res = await authFetch(`${API_BASE}/motherland-live/recent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId }),
      });
      if (!res.ok) return local;
      return res.json();
    } catch {
      return local;
    }
  },

  async resolveSharedLink(
    videoId: string,
    preferredType?: 'video' | 'short' | 'post'
  ): Promise<{
    found: boolean;
    kind: 'short' | 'long' | 'post';
    short?: ShortVideo;
    video?: LongVideo;
    post?: Post;
  }> {
    try {
      const typeQ = preferredType ? `?type=${encodeURIComponent(preferredType)}` : '';
      const res = await authFetch(
        `${API_BASE}/videos/resolve/${encodeURIComponent(videoId)}${typeQ}`
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.found) return data;
      }
    } catch {
      // Fall back to direct YouTube lookup when MOTHERLAND backend is unavailable
    }
    const ytResolved = await directYouTubeService.resolveDeepLinkYouTube(videoId, preferredType);
    if (ytResolved) return ytResolved;
    return { found: false, kind: preferredType === 'short' ? 'short' : 'long' };
  },

  // Games Hub, Custom User-Built 3D Games & LIVE SPY Multiplayer
  async getGamesCatalog(): Promise<{ games: GameCatalogEntry[] }> {
    try {
      const res = await authFetch(`${API_BASE}/games/catalog`);
      if (!res.ok) return { games: SERVERLESS_GAMES_CATALOG };
      const data = await res.json();
      return Array.isArray(data?.games) && data.games.length > 0
        ? data
        : { games: SERVERLESS_GAMES_CATALOG };
    } catch {
      return { games: SERVERLESS_GAMES_CATALOG };
    }
  },

  async getCustomGames(): Promise<{ customGames: any[] }> {
    const localGames = getLocalCustomGamesList();
    if (!isMotherlandServerAvailable()) {
      return { customGames: localGames };
    }
    try {
      const res = await authFetch(`${API_BASE}/games/custom`);
      if (!res.ok) return { customGames: localGames };
      const data = await res.json();
      const map = new Map<string, any>();
      for (const g of [...localGames, ...(data?.customGames || [])]) {
        if (g?.id && !map.has(g.id)) map.set(g.id, g);
      }
      return { customGames: Array.from(map.values()) };
    } catch {
      return { customGames: localGames };
    }
  },

  async saveCustomGame(definition: any): Promise<{ game: any }> {
    const localSaved = saveLocalCustomGameItem(definition);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return localSaved;
    }
    try {
      const res = await authFetch(`${API_BASE}/games/custom`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(definition),
      });
      if (isBackendUnavailableStatus(res.status)) return localSaved;
      return parseJsonOrThrow(res);
    } catch {
      return localSaved;
    }
  },

  async deleteCustomGame(id: string): Promise<{ ok: boolean }> {
    deleteLocalCustomGameItem(id);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return { ok: true };
    }
    try {
      const res = await authFetch(`${API_BASE}/games/custom/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return { ok: true };
      return res.json();
    } catch {
      return { ok: true };
    }
  },

  async getWorldServersSummary(): Promise<{
    servers: Record<
      string,
      {
        activeServers: number;
        totalPlayers: number;
        maxPerRoom: number;
        rooms: Array<{ serverNumber: number; players: number }>;
      }
    >;
  }> {
    try {
      const res = await authFetch(`${API_BASE}/games/worlds/servers`);
      if (!res.ok) return { servers: {} };
      return res.json();
    } catch {
      return { servers: {} };
    }
  },

  async getLiveSpyState(): Promise<{ state: LiveSpyPublicState | null }> {
    const res = await authFetch(`${API_BASE}/games/live-spy/state`);
    if (!res.ok) return { state: null };
    return res.json();
  },

  async getLiveSpySecret(): Promise<{ secret: LiveSpySecretAssignment | null }> {
    const res = await authFetch(`${API_BASE}/games/live-spy/secret`);
    if (!res.ok) return { secret: null };
    return res.json();
  },

  async joinLiveSpyQueue(capacity: LiveSpyCapacity): Promise<{ state: LiveSpyPublicState }> {
    const res = await authFetch(`${API_BASE}/games/live-spy/play-now`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ capacity }),
    });
    return parseJsonOrThrow(res);
  },

  async leaveLiveSpyRoom(): Promise<{ ok: boolean }> {
    const res = await authFetch(`${API_BASE}/games/live-spy/leave`, {
      method: 'POST',
    });
    if (!res.ok) return { ok: false };
    return res.json();
  },

  // ==========================================
  // GAME CENTER ECOSYSTEM (WEPLAY + VOICE ROOMS + EXPLORE)
  // ==========================================
  async getGameCenterOverview(): Promise<{
    catalog: GameCenterCatalogItem[];
    walletBalance: number;
    transactions: CoinTransaction[];
    recentlyPlayed: RecentlyPlayedEntry[];
    tasks: GameTaskItem[];
    matchesPlayed: number;
    matchesWon: number;
    activeVoiceRoomCount: number;
    activeGameRoomCount: number;
  }> {
    const localFallback = getLocalGameCenterOverview(
      convertRobloxToGameCenterCatalog(SERVERLESS_GAMES_CATALOG)
    );
    if (!isMotherlandServerAvailable()) {
      return localFallback;
    }
    try {
      const res = await authFetch(`${API_BASE}/game-center/overview`);
      if (!res.ok) return localFallback;
      const data = await res.json();
      if (!data?.catalog?.length && !data?.tasks?.length) {
        return localFallback;
      }
      return data;
    } catch {
      return localFallback;
    }
  },

  async claimGameCenterTask(taskId: string): Promise<{
    ok: boolean;
    error?: string;
    balance?: number;
    awarded?: number;
    tasks?: GameTaskItem[];
  }> {
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return claimLocalGameCenterTask(taskId);
    }
    try {
      const res = await authFetch(`${API_BASE}/game-center/tasks/${encodeURIComponent(taskId)}/claim`, {
        method: 'POST',
      });
      if (isBackendUnavailableStatus(res.status)) {
        return claimLocalGameCenterTask(taskId);
      }
      return parseJsonOrThrow(res);
    } catch {
      return claimLocalGameCenterTask(taskId);
    }
  },

  async recordGameCenterRecentlyPlayed(
    gameId: string,
    title: string,
    mode?: string
  ): Promise<{ recentlyPlayed: RecentlyPlayedEntry[] }> {
    const localRes = recordLocalGameCenterPlayed(gameId, title, mode);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return localRes;
    }
    try {
      const res = await authFetch(`${API_BASE}/game-center/recently-played`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId, title, mode }),
      });
      if (!res.ok) return localRes;
      return res.json();
    } catch {
      return localRes;
    }
  },

  async getGameCenterRankings(
    scope: 'global' | 'friends' | 'weekly' | 'monthly',
    gameId = 'all'
  ): Promise<{ rankings: RankingEntry[] }> {
    const local = getLocalGameCenterRankings(getCachedUserProfile());
    if (!isMotherlandServerAvailable()) {
      return local;
    }
    try {
      const res = await authFetch(
        `${API_BASE}/game-center/rankings?scope=${encodeURIComponent(scope)}&gameId=${encodeURIComponent(gameId)}`
      );
      if (!res.ok) return local;
      return res.json();
    } catch {
      return local;
    }
  },

  async getGameCenterRooms(params?: {
    filter?: 'all' | 'public' | 'private' | 'available' | 'friends' | 'recent';
    gameId?: string;
    search?: string;
  }): Promise<{ rooms: GameRoomSummary[] }> {
    try {
      const qs = new URLSearchParams();
      if (params?.filter) qs.set('filter', params.filter);
      if (params?.gameId) qs.set('gameId', params.gameId);
      if (params?.search) qs.set('search', params.search);
      const res = await authFetch(`${API_BASE}/game-center/rooms?${qs.toString()}`);
      if (!res.ok) return { rooms: [] };
      return res.json();
    } catch {
      return { rooms: [] };
    }
  },

  async createGameCenterRoom(payload: {
    gameId: string;
    title?: string;
    mode?: string;
    isPrivate?: boolean;
    password?: string;
    maxPlayers?: number;
  }): Promise<{ room: GameRoomFullState }> {
    const res = await authFetch(`${API_BASE}/game-center/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async joinGameCenterRoom(payload: {
    roomId?: string;
    roomCode?: string;
    password?: string;
  }): Promise<{ room: GameRoomFullState }> {
    const res = await authFetch(`${API_BASE}/game-center/rooms/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async matchmakeGameCenterRoom(payload: {
    gameId: string;
    mode?: string;
  }): Promise<{ room: GameRoomFullState; matchedExisting?: boolean }> {
    const res = await authFetch(`${API_BASE}/game-center/rooms/matchmake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async inviteToGameCenterRoom(payload: {
    targetUserId: string;
    roomId: string;
    roomCode?: string;
    roomTitle?: string;
  }): Promise<{ ok: boolean }> {
    const res = await authFetch(`${API_BASE}/game-center/rooms/invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async getVoiceRooms(): Promise<{ rooms: VoiceRoomSummary[] }> {
    try {
      const res = await authFetch(`${API_BASE}/game-center/voice-rooms`);
      if (!res.ok) return { rooms: [] };
      return res.json();
    } catch {
      return { rooms: [] };
    }
  },

  async createVoiceRoom(payload: {
    title: string;
    topic?: string;
    coverTheme?: VoiceRoomSummary['coverTheme'];
    isPrivate?: boolean;
    password?: string;
  }): Promise<{ room: VoiceRoomFullState }> {
    const res = await authFetch(`${API_BASE}/game-center/voice-rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async joinVoiceRoom(payload: {
    roomId?: string;
    roomCode?: string;
    password?: string;
  }): Promise<{ room: VoiceRoomFullState }> {
    const res = await authFetch(`${API_BASE}/game-center/voice-rooms/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async deleteVoiceRoom(roomId: string): Promise<{ ok: boolean }> {
    const res = await authFetch(`${API_BASE}/game-center/voice-rooms/${encodeURIComponent(roomId)}`, {
      method: 'DELETE',
    });
    return parseJsonOrThrow(res);
  },

  async inviteToVoiceRoom(payload: {
    targetUserId: string;
    roomId: string;
    roomCode?: string;
    roomTitle?: string;
  }): Promise<{ ok: boolean }> {
    const res = await authFetch(`${API_BASE}/game-center/voice-rooms/invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async getExplorePlayers(params?: {
    q?: string;
    status?: string;
    gender?: string;
  }): Promise<{ players: ExplorePlayerCard[]; onlineCount: number }> {
    try {
      const qs = new URLSearchParams();
      if (params?.q) qs.set('q', params.q);
      if (params?.status) qs.set('status', params.status);
      if (params?.gender) qs.set('gender', params.gender);
      const res = await authFetch(`${API_BASE}/game-center/explore?${qs.toString()}`);
      if (!res.ok) return { players: [], onlineCount: 0 };
      return res.json();
    } catch {
      return { players: [], onlineCount: 0 };
    }
  },

  async getExploreProfile(): Promise<{ profile: ExploreProfileSettings }> {
    const res = await authFetch(`${API_BASE}/game-center/explore/profile`);
    return parseJsonOrThrow(res);
  },

  async updateExploreProfile(
    updates: Partial<ExploreProfileSettings>
  ): Promise<{ profile: ExploreProfileSettings }> {
    const res = await authFetch(`${API_BASE}/game-center/explore/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    return parseJsonOrThrow(res);
  },

  async getVideoInteractions(ids: string[]): Promise<{
    interactions: Record<
      string,
      { liked: boolean; likes: number; saved: boolean; comments: number }
    >;
  }> {
    if (!isMotherlandServerAvailable()) return { interactions: {} };
    const cleaned = Array.from(new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))).slice(0, 60);
    if (cleaned.length === 0) return { interactions: {} };
    try {
      const res = await authFetch(
        `${API_BASE}/videos/interactions?ids=${encodeURIComponent(cleaned.join(','))}`
      );
      if (!res.ok) return { interactions: {} };
      const data = await res.json();
      if (data?.interactions && typeof data.interactions === 'object') {
        return { interactions: data.interactions };
      }
      const likedSet = new Set<string>(Array.isArray(data?.likedIds) ? data.likedIds : []);
      const savedSet = new Set<string>(Array.isArray(data?.savedIds) ? data.savedIds : []);
      const interactions: Record<string, { liked: boolean; likes: number; saved: boolean; comments: number }> = {};
      for (const id of cleaned) {
        interactions[id] = {
          liked: likedSet.has(id),
          likes: Number(data?.likeCounts?.[id] ?? 0),
          saved: savedSet.has(id),
          comments: Number(data?.commentCounts?.[id] ?? 0),
        };
      }
      return { interactions };
    } catch {
      return { interactions: {} };
    }
  },

  async getFollowedCreators(): Promise<{ creators: FollowedCreatorRecord[] }> {
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) return { creators: [] };
    try {
      const res = await authFetch(`${API_BASE}/creators/following`);
      if (!res.ok) return { creators: [] };
      const data = (await res.json()) as { creators?: FollowedCreatorRecord[] };
      const creators = Array.isArray(data?.creators) ? data.creators : [];
      setFollowedCreatorsForFeed(creators);
      return { creators };
    } catch {
      return { creators: [] };
    }
  },

  async toggleFollowCreator(creator: {
    creatorId: string;
    source: PlatformSource;
    displayName: string;
    username?: string;
    avatar?: string;
    channelId?: string;
  }): Promise<{ isFollowing: boolean; creators: FollowedCreatorRecord[] }> {
    const res = await authFetch(`${API_BASE}/creators/follow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(creator),
    });
    const data = await parseJsonOrThrow<{
      isFollowing: boolean;
      creators: FollowedCreatorRecord[];
    }>(res);
    if (Array.isArray(data?.creators)) {
      setFollowedCreatorsForFeed(data.creators);
    }
    return data;
  },

  // Meta Facebook Page & Personal Facebook ID/Friends Bridge
  async getMetaMessengerStatus(): Promise<{
    oauthConfigured: boolean;
    webhookConfigured: boolean;
    missingEnvVars?: string[];
    appUrl: string;
    callbackUrl: string;
    webhookUrl: string;
    connected: boolean;
    pageId: string | null;
    pageName: string | null;
    pageAvatar?: string | null;
    fbProfile?: {
      facebookInput: string;
      username: string;
      displayName: string;
      avatar?: string;
      profileUrl: string;
      mMeUrl: string;
      linkedAt: string;
    } | null;
    fbFriends?: Array<{
      id: string;
      name: string;
      username: string;
      avatar?: string;
      profileUrl: string;
      mMeUrl: string;
      addedAt: string;
    }>;
    matchedMotherlandUsers?: Array<{
      userId: string;
      displayName: string;
      username: string;
      avatar: string;
      fbUsername: string;
      fbDisplayName: string;
      mMeUrl: string;
    }>;
  }> {
    const res = await authFetch(`${API_BASE}/meta/messenger/status`);
    return parseJsonOrThrow(res);
  },

  async linkFbProfile(facebookUrlOrId: string, displayName?: string) {
    const res = await authFetch(`${API_BASE}/meta/messenger/fb-profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facebookUrlOrId, displayName }),
    });
    return parseJsonOrThrow<{ success: boolean; fbProfile: any }>(res);
  },

  async unlinkFbProfile() {
    const res = await authFetch(`${API_BASE}/meta/messenger/fb-profile`, { method: 'DELETE' });
    return parseJsonOrThrow<{ success: boolean }>(res);
  },

  async addFbFriend(friendUrlOrId: string, displayName?: string) {
    const res = await authFetch(`${API_BASE}/meta/messenger/fb-friends`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ friendUrlOrId, displayName }),
    });
    return parseJsonOrThrow<{ success: boolean; friend: any; fbFriends: any[] }>(res);
  },

  async removeFbFriend(friendId: string) {
    const res = await authFetch(`${API_BASE}/meta/messenger/fb-friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
    });
    return parseJsonOrThrow<{ success: boolean; fbFriends: any[] }>(res);
  },

  async getMetaMessengerOAuthUrl(): Promise<{
    authUrl?: string;
    callbackUrl?: string;
    webhookUrl?: string;
    error?: string;
    message?: string;
    missingEnvVars?: string[];
  }> {
    const res = await authFetch(`${API_BASE}/meta/messenger/oauth/url`);
    return res.json();
  },

  async disconnectMetaMessenger(): Promise<{ success: boolean; connected: boolean }> {
    const res = await authFetch(`${API_BASE}/meta/messenger/disconnect`, { method: 'POST' });
    return parseJsonOrThrow(res);
  },

  async getMetaMessengerConversations(): Promise<{
    conversations: Array<{
      id: string;
      participantId: string;
      participantName: string;
      participantAvatar?: string;
      updatedAt: string;
      lastMessageText: string;
      unreadCount: number;
    }>;
    pageName?: string;
    pageId?: string;
  }> {
    const res = await authFetch(`${API_BASE}/meta/messenger/conversations`);
    return parseJsonOrThrow(res);
  },

  async getMetaMessengerMessages(convId: string): Promise<{
    messages: Array<{
      id: string;
      senderId: string;
      senderName: string;
      isFromPage: boolean;
      text: string;
      timestamp: string;
    }>;
  }> {
    const res = await authFetch(`${API_BASE}/meta/messenger/conversations/${encodeURIComponent(convId)}/messages`);
    return parseJsonOrThrow(res);
  },

  async sendMetaMessengerMessage(payload: {
    recipientId: string;
    conversationId?: string;
    text: string;
  }): Promise<{
    success: boolean;
    conversationId: string;
    message: {
      id: string;
      senderId: string;
      senderName: string;
      isFromPage: boolean;
      text: string;
      timestamp: string;
    };
  }> {
    const res = await authFetch(`${API_BASE}/meta/messenger/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  // ==========================================
  // BOOKS & EDUCATION + MOVIES & DRAMA HUBS
  // ==========================================

  async getBooksCatalog(params: {
    category?: BookCategory;
    country?: EducationCountry;
    classLevel?: EducationClassLevel;
    q?: string;
    page?: number;
    suggestSeed?: number;
  }): Promise<{ items: BookCatalogItem[]; page: number; hasMore: boolean; suggestions?: BookCatalogItem[] }> {
    const qs = new URLSearchParams();
    if (params.category) qs.set('category', params.category);
    if (params.country) qs.set('country', params.country);
    if (params.classLevel) qs.set('classLevel', params.classLevel);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', String(params.page));
    if (params.suggestSeed !== undefined) qs.set('suggestSeed', String(params.suggestSeed));

    try {
      const controller = new AbortController();
      const t = window.setTimeout(() => controller.abort(), 14000);
      const res = await fetch(`${API_BASE}/books/catalog?${qs.toString()}`, {
        credentials: 'include',
        signal: controller.signal,
      });
      window.clearTimeout(t);
      if (res.ok) {
        markMotherlandServerOnline();
        return await res.json();
      }
    } catch {
      // Fallback directly to Wikisource + OpenLibrary CORS APIs if server is still waking
    }

    const qText = (params.q || '').trim() || 'রবীন্দ্রনাথ';
    const items: BookCatalogItem[] = [];
    try {
      const wsRes = await fetch(
        `https://bn.wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(qText)}&srnamespace=0&srlimit=16&format=json&origin=*`
      );
      if (wsRes.ok) {
        const wsJson = await wsRes.json();
        const hits = Array.isArray(wsJson?.query?.search) ? wsJson.query.search : [];
        const seen = new Set<string>();
        for (const h of hits) {
          const base = String(h?.title || '').split('/')[0].trim();
          if (!base || seen.has(base)) continue;
          seen.add(base);
          items.push({
            id: `ws_${encodeURIComponent(base)}`,
            source: 'wikisource',
            title: base,
            author: 'বাংলা উইকিসংকলন',
            category: 'literature',
            categoryLabel: 'বাংলা সাহিত্য',
            language: 'bn',
            country: 'GLOBAL',
            summary: String(h?.snippet || '').replace(/<[^>]+>/g, '') || base,
            pageTitle: base,
            externalUrl: `https://bn.wikisource.org/wiki/${encodeURIComponent(base)}`,
            readableInApp: true,
          });
        }
      }
    } catch {
      // Ignore direct fallback failure
    }
    return { items, page: params.page || 1, hasMore: false, suggestions: items.slice(0, 8) };
  },

  async getBookReaderContent(params: {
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
    const qs = new URLSearchParams();
    qs.set('id', params.id);
    qs.set('source', params.source);
    qs.set('title', params.title);
    if (params.pageTitle) qs.set('pageTitle', params.pageTitle);
    if (params.chapterTitle) qs.set('chapterTitle', params.chapterTitle);
    if (params.chapterOffset && params.chapterOffset > 0) qs.set('chapterOffset', String(params.chapterOffset));
    if (params.workKey) qs.set('workKey', params.workKey);
    if (params.archiveId) qs.set('archiveId', params.archiveId);
    if (params.textUrl) qs.set('textUrl', params.textUrl);
    if (params.author) qs.set('author', params.author);
    if (params.externalUrl) qs.set('externalUrl', params.externalUrl);

    try {
      const controller = new AbortController();
      const t = window.setTimeout(() => controller.abort(), 16000);
      const res = await fetch(`${API_BASE}/books/read?${qs.toString()}`, {
        credentials: 'include',
        signal: controller.signal,
      });
      window.clearTimeout(t);
      if (res.ok) {
        markMotherlandServerOnline();
        return await res.json();
      }
    } catch {
      // Fall back to direct CORS Wikisource fetch
    }

    const page = params.chapterTitle || params.pageTitle || params.title;
    if (params.source === 'wikisource' && page) {
      try {
        const wsRes = await fetch(
          `https://bn.wikisource.org/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=text&redirects=1&format=json&origin=*`
        );
        if (wsRes.ok) {
          const wsJson = await wsRes.json();
          const rawHtml = String(wsJson?.parse?.text?.['*'] || '');
          const textOnly = rawHtml
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(?:p|div|h1|h2|h3|h4|li)>/gi, '\n\n')
            .replace(/<[^>]+>/g, ' ');
          const paras = textOnly
            .split(/\n{2,}/)
            .map((p) => p.replace(/[ \t]+/g, ' ').trim())
            .filter((p) => p.length > 4);
          return {
            id: params.id,
            source: 'wikisource',
            title: params.title,
            author: params.author || 'বাংলা উইকিসংকলন',
            chapterTitle: page,
            chapters: [],
            paragraphs: paras.length > 0 ? paras : ['মূল পৃষ্ঠা থেকে রচনাটি লোড করা হচ্ছে।'],
            externalUrl: params.externalUrl || `https://bn.wikisource.org/wiki/${encodeURIComponent(page)}`,
            wordCount: paras.join(' ').split(/\s+/).length,
            readMinutes: Math.max(1, Math.ceil(paras.join(' ').split(/\s+/).length / 180)),
          };
        }
      } catch {
        // Ignore fallback failure
      }
    }

    return {
      id: params.id,
      source: params.source,
      title: params.title,
      author: params.author || 'Library',
      chapterTitle: params.chapterTitle || 'সম্পূর্ণ বই',
      chapters: [],
      paragraphs: ['বইটি লোড করতে সমস্যা হয়েছে। নিচের মূল উৎসে ক্লিক করে সরাসরি পড়ুন।'],
      externalUrl: params.externalUrl || 'https://bn.wikisource.org',
      wordCount: 15,
      readMinutes: 1,
    };
  },

  async getQuranSurahs(): Promise<{ surahs: QuranSurahMeta[] }> {
    try {
      const res = await fetch(`${API_BASE}/quran/surahs`, { credentials: 'include' });
      if (res.ok) {
        markMotherlandServerOnline();
        return await res.json();
      }
    } catch {
      // Fall back to direct AlQuran Cloud metadata if backend offline
    }
    try {
      const r = await fetch('https://api.alquran.cloud/v1/surah');
      const j = await r.json();
      const surahs: QuranSurahMeta[] = (j?.data || []).map((s: any) => ({
        number: Number(s.number),
        arabicName: String(s.name || ''),
        englishName: String(s.englishName || ''),
        bengaliName: String(s.englishName || ''),
        meaningBengali: String(s.englishNameTranslation || ''),
        revelationType: String(s.revelationType || '').toLowerCase() === 'medinan' ? 'মাদানী' : 'মক্কী',
        ayahCount: Number(s.numberOfAyahs || 0),
      }));
      return { surahs };
    } catch {
      return { surahs: [] };
    }
  },

  async getQuranSurah(surahNumber: number): Promise<QuranSurahData | null> {
    const num = Math.min(114, Math.max(1, Math.floor(surahNumber || 1)));
    try {
      const res = await fetch(`${API_BASE}/quran/surah/${num}`, { credentials: 'include' });
      if (res.ok) {
        markMotherlandServerOnline();
        return await res.json();
      }
    } catch {
      // Direct verified mirror fallback if needed
    }
    try {
      const r = await fetch(
        `https://api.alquran.cloud/v1/surah/${num}/editions/quran-uthmani,bn.bengali,en.transliteration,ar.alafasy`
      );
      if (r.ok) {
        const j = await r.json();
        const eds: any[] = j?.data || [];
        const uth = eds.find((e) => e?.edition?.identifier === 'quran-uthmani');
        const bn = eds.find((e) => e?.edition?.identifier === 'bn.bengali');
        const tr = eds.find((e) => e?.edition?.identifier === 'en.transliteration');
        const al = eds.find((e) => e?.edition?.identifier === 'ar.alafasy');
        if (uth?.ayahs?.length && bn?.ayahs?.length) {
          return {
            surah: {
              number: num,
              arabicName: String(uth.name || ''),
              englishName: String(uth.englishName || `Surah ${num}`),
              bengaliName: String(uth.englishName || `সূরা ${num}`),
              meaningBengali: String(uth.englishNameTranslation || ''),
              revelationType: String(uth.revelationType || '').toLowerCase() === 'medinan' ? 'মাদানী' : 'মক্কী',
              ayahCount: uth.ayahs.length,
            },
            bismillahPre: num !== 1 && num !== 9,
            ayahs: uth.ayahs.map((a: any, i: number) => ({
              numberInSurah: Number(a.numberInSurah || i + 1),
              globalNumber: Number(a.number || i + 1),
              arabic: String(a.text || '').replace(/\ufeff/g, '').trim(),
              bengaliPronunciation: String(tr?.ayahs?.[i]?.text || ''),
              bengaliMeaning: String(bn.ayahs[i]?.text || ''),
              audioUrl: String(
                al?.ayahs?.[i]?.audio ||
                  `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${Number(a.number || i + 1)}.mp3`
              ),
            })),
          };
        }
      }
    } catch {
      // Ignore error
    }
    return null;
  },

  async fetchPleasantTtsAudioUrl(
    text: string,
    options: {
      lang?: 'bn' | 'en';
      style?: string;
      mode?: 'quran-male-bn' | 'book-expressive' | 'default';
      signal?: AbortSignal;
    } = {}
  ): Promise<string | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (options.signal?.aborted) return null;
      try {
        const res = await fetch(`${API_BASE}/tts/speak`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            lang: options.lang,
            style: options.style,
            mode: options.mode,
          }),
          signal: options.signal,
        });
        if (res.ok) {
          const blob = await res.blob();
          if (blob.size >= 64) {
            return URL.createObjectURL(blob);
          }
        }
      } catch {
        if (options.signal?.aborted) return null;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 160));
      }
    }
    return null;
  },

  async getMoviesCatalog(params: {
    region?: MovieRegion;
    type?: MovieFormatType;
    genre?: MovieGenre;
    q?: string;
    page?: number;
  }): Promise<{ items: MovieCatalogItem[]; suggestions: MovieCatalogItem[]; page: number; hasMore: boolean }> {
    const qs = new URLSearchParams();
    if (params.region) qs.set('region', params.region);
    if (params.type) qs.set('type', params.type);
    if (params.genre) qs.set('genre', params.genre);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', String(params.page));

    try {
      const controller = new AbortController();
      const t = window.setTimeout(() => controller.abort(), 16000);
      const res = await fetch(`${API_BASE}/movies/catalog?${qs.toString()}`, {
        credentials: 'include',
        signal: controller.signal,
      });
      window.clearTimeout(t);
      if (res.ok) {
        markMotherlandServerOnline();
        return await res.json();
      }
    } catch {
      // Ignore error cleanly
    }
    return { items: [], suggestions: [], page: params.page || 1, hasMore: false };
  },

  async getMovieDetail(params: {
    id: string;
    title: string;
    source?: 'youtube' | 'dailymotion' | 'archive' | 'bilibili' | 'rutube';
    region?: Exclude<MovieRegion, 'all' | 'kolkata_bn' | 'hindi_dub'>;
    genre?: Exclude<MovieGenre, 'all'>;
    contentType?: 'movie' | 'drama' | 'series';
    channelTitle?: string;
    thumbnailUrl?: string;
    youtubeId?: string;
    embedUrl?: string;
    videoUrl?: string;
  }): Promise<MovieDetailResult> {
    const qs = new URLSearchParams();
    qs.set('id', params.id);
    qs.set('title', params.title);
    if (params.source) qs.set('source', params.source);
    if (params.region) qs.set('region', params.region);
    if (params.genre) qs.set('genre', params.genre);
    if (params.contentType) qs.set('contentType', params.contentType);
    if (params.channelTitle) qs.set('channelTitle', params.channelTitle);
    if (params.thumbnailUrl) qs.set('thumbnailUrl', params.thumbnailUrl);
    if (params.youtubeId) qs.set('youtubeId', params.youtubeId);
    if (params.embedUrl) qs.set('embedUrl', params.embedUrl);
    if (params.videoUrl) qs.set('videoUrl', params.videoUrl);

    try {
      const controller = new AbortController();
      const t = window.setTimeout(() => controller.abort(), 14000);
      const res = await fetch(`${API_BASE}/movies/detail?${qs.toString()}`, {
        credentials: 'include',
        signal: controller.signal,
      });
      window.clearTimeout(t);
      if (res.ok) {
        markMotherlandServerOnline();
        return await res.json();
      }
    } catch {
      // Ignore error cleanly
    }
    return { episodes: [], related: [] };
  },
};
