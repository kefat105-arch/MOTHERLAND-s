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
  PostComment,
  ReactionType,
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
  MovieHouseMode,
  MovieLanguageOption,
  MovieServerStream,
  MovieSubtitleTrack,
  MovieStoryboardData,
  MovieCatalogItem,
  MovieDetailResult,
} from './server/booksAndMoviesEngine';
export type {
  QuranSurahMeta,
  QuranAyah,
  QuranSurahData,
} from './server/quranEngine';

const movieDetailPromiseCache = new Map<string, { promise: Promise<MovieDetailResult>; expiresAt: number }>();
const movieStreamPromiseCache = new Map<
  string,
  {
    promise: Promise<{
      hlsUrl?: string | null;
      videoUrl?: string | null;
      streams?: MovieServerStream[];
      subtitles?: MovieSubtitleTrack[];
      availableLanguages?: MovieLanguageOption[];
      storyboard?: MovieStoryboardData;
    } | null>;
    expiresAt: number;
  }
>();

import type {
  BookCategory,
  EducationCountry,
  EducationClassLevel,
  BookCatalogItem,
  BookReaderContent,
  MovieRegion,
  MovieGenre,
  MovieFormatType,
  MovieHouseMode,
  MovieLanguageOption,
  MovieServerStream,
  MovieSubtitleTrack,
  MovieStoryboardData,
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
import { interleaveStrictFivePlatforms } from './services/platformOrder';
import {
  detectClientCountryCode,
  getCountryOption,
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
  SERVER_FREE_MODE,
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
import { getActiveFocusSection } from './utils/sectionFocusCoordinator';
import {
  addLocalLiveComment,
  addLocalMovieComment,
  addLocalPostComment,
  claimLocalGameCenterTask,
  convertRobloxToGameCenterCatalog,
  createLocalGameRoom,
  createLocalVoiceRoom,
  deleteLocalCustomGameItem,
  deleteLocalDraft,
  deleteLocalMovieComment,
  deleteLocalPost,
  deleteLocalPostComment,
  deleteLocalWatchHistoryItem,
  editLocalPostComment,
  getLocalCalls,
  getLocalCustomGamesList,
  getLocalDrafts,
  getLocalExploreProfile,
  getLocalGameCenterOverview,
  getLocalGameCenterRankings,
  getLocalGameRoomsSummary,
  getLocalLiveChannelSocial,
  getLocalLivePrefs,
  getLocalMovieInteractions,
  getLocalPostComments,
  getLocalPosts,
  getLocalSavedCollection,
  getLocalVoiceRoomsSummary,
  getLocalWatchHistory,
  isBackendUnavailableError,
  isBackendUnavailableStatus,
  joinLocalGameRoom,
  joinLocalVoiceRoom,
  likeLocalMovieComment,
  logLocalCall,
  markLocalStoryViewed,
  reactToLocalMovie,
  recordLocalGameCenterPlayed,
  recordLocalLiveRecent,
  recordLocalWatchProgress,
  saveLocalCustomGameItem,
  saveLocalDraft,
  SERVERLESS_GAMES_CATALOG,
  toggleLocalLiveFavorite,
  toggleLocalLiveLike,
  toggleLocalPostCommentLike,
  toggleLocalPostReaction,
  toggleSaveLocalMovie,
  toggleLocalSavePost,
  toggleLocalSaveVideo,
  updateLocalExploreProfile,
} from './services/serverlessFallbackStore';
import {
  EXTERNAL_GAMES_CATALOG,
  type ExternalGameCategory,
  type ExternalGameEntry,
} from './components/games/externalGamesCatalog';
import {
  getServerlessLiveCatalog,
  resolveServerlessYoutubeLive,
} from './services/serverlessLiveTvService';
import {
  mirrorTikTokData,
  directTikTokService,
} from './services/directTikTokService';
import { tiktokEngine } from './services/platforms/tiktokEngine';
import { bilibiliEngine, mirrorBilibiliComments } from './services/platforms/bilibiliEngine';
import { instagramEngine } from './services/platforms/instagramEngine';
import { facebookEngine } from './services/platforms/facebookEngine';
import { serverlessAuthProcessor } from './services/motherland/serverlessAuthProcessor';
import { serverlessMotherlandEngine } from './services/motherland/serverlessMotherlandEngine';
import { serverlessInteractionsEngine } from './services/motherland/serverlessInteractionsEngine';
import { serverlessBooksEngine } from './services/books/serverlessBooksEngine';
import { serverlessQuranEngine } from './services/quran/serverlessQuranEngine';
import { serverlessMovieHouseEngine } from './services/movies/serverlessMovieHouseEngine';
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

function capHeaderCsv(raw: string, maxBytes: number): string {
  if (!raw || maxBytes <= 0) return '';
  const ascii = raw.replace(/[^\x20-\x7E]/g, '').trim();
  if (ascii.length <= maxBytes) return ascii;
  const sliced = ascii.slice(0, maxBytes);
  const lastComma = sliced.lastIndexOf(',');
  return lastComma > 0 ? sliced.slice(0, lastComma) : sliced;
}

function isFeedListingUrl(url: string, method?: string): boolean {
  const m = (method || 'GET').toUpperCase();
  if (m !== 'GET') return false;
  const pathOnly = url.split('?')[0];
  if (pathOnly.endsWith('/posts') || pathOnly.endsWith('/stories') || pathOnly.endsWith('/friends')) {
    return true;
  }
  return (
    pathOnly.includes('/videos/') ||
    pathOnly.includes('/youtube/feed') ||
    pathOnly.includes('/youtube/live') ||
    pathOnly.includes('/social/mixed')
  );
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
  if (isFeedListingUrl(url, options.method)) {
    const suppressedHeader = capHeaderCsv(getSuppressedIdsHeaderValue(160), 2400);
    if (suppressedHeader) {
      headers.set('x-suppressed-ids', suppressedHeader);
    }
    const scope: FeedShownBucket =
      url.includes('bucket=facebook') || url.includes('sourceFilter=facebook')
        ? 'facebook'
        : url.includes('bucket=instagram') || url.includes('sourceFilter=instagram')
          ? 'instagram'
          : url.includes('bucket=tiktok') || url.includes('sourceFilter=tiktok')
            ? 'tiktok'
            : url.includes('bucket=bilibili') || url.includes('sourceFilter=bilibili')
              ? 'bilibili'
              : url.includes('bucket=shorts') || url.includes('/shorts') || url.includes('type=shorts')
                ? 'shorts'
                : url.includes('/youtube/live')
                  ? 'live'
                  : url.includes('bucket=video') || url.includes('/videos/') || url.includes('/youtube/feed')
                    ? 'video'
                    : 'home';
    const crossHeader = capHeaderCsv(getCrossExcludeHeaderValue(scope, 80), 1200);
    if (crossHeader && !headers.has('x-cross-exclude-ids')) {
      headers.set('x-cross-exclude-ids', crossHeader);
    }
    const recentExcluded = getRecentlyShownIds(
      scope === 'shorts' ? 'shorts_consumed' : scope,
      false
    );
    if (recentExcluded.length > 0 && !headers.has('x-exclude-ids')) {
      const excludeCsv = capHeaderCsv(recentExcluded.slice(0, 80).join(','), 1200);
      if (excludeCsv) {
        headers.set('x-exclude-ids', excludeCsv);
      }
    }
    if (!headers.has('x-feed-seed')) {
      headers.set('x-feed-seed', getSessionSeed());
    }
  }
  return headers;
}

const API_SNAPSHOT_CACHE_KEY = 'ml_offline_api_snapshot_v1';
const API_SNAPSHOT_MAX_ENTRIES = 28;
const API_SNAPSHOT_MAX_BYTES = 120_000;
let memoryApiSnapshots: Record<string, { ts: number; body: string }> | null = null;

function getApiSnapshotMap(): Record<string, { ts: number; body: string }> {
  if (memoryApiSnapshots) return memoryApiSnapshots;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(API_SNAPSHOT_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        memoryApiSnapshots = parsed;
        return memoryApiSnapshots!;
      }
    }
  } catch {
    // ignore corrupt snapshot storage
  }
  memoryApiSnapshots = {};
  return memoryApiSnapshots;
}

function isSnapshotCacheableUrl(url: string, method?: string): boolean {
  if (method && method.toUpperCase() !== 'GET') return false;
  const pathOnly = url.split('?')[0].toLowerCase();
  if (
    pathOnly.includes('/health') ||
    pathOnly.includes('/auth/') ||
    pathOnly.includes('/owner/') ||
    pathOnly.includes('/admin/') ||
    pathOnly.includes('/vault') ||
    pathOnly.includes('/privacy') ||
    pathOnly.includes('/media/') ||
    pathOnly.includes('/helper-bd/stream') ||
    pathOnly.includes('/movies/proxy')
  ) {
    return false;
  }
  return pathOnly.startsWith('/api/') || pathOnly.startsWith(API_BASE);
}

function readApiSnapshotResponse(url: string): Response | null {
  const map = getApiSnapshotMap();
  const entry = map[url];
  if (!entry || typeof entry.body !== 'string') return null;
  return new Response(entry.body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'X-Motherland-Snapshot': '1',
    },
  });
}

function saveApiSnapshotBody(url: string, jsonText: string): void {
  if (!jsonText || jsonText.length > API_SNAPSHOT_MAX_BYTES) return;
  const map = getApiSnapshotMap();
  map[url] = { ts: Date.now(), body: jsonText };
  const keys = Object.keys(map);
  if (keys.length > API_SNAPSHOT_MAX_ENTRIES) {
    keys.sort((a, b) => (map[a]?.ts || 0) - (map[b]?.ts || 0));
    for (let i = 0; i < keys.length - API_SNAPSHOT_MAX_ENTRIES; i++) {
      delete map[keys[i]];
    }
  }
  try {
    safeStorageSetItem(API_SNAPSHOT_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors gracefully
  }
}

async function authFetch(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs, ...fetchOptions } = options;
  const headers = buildAuthHeaders(url, fetchOptions);
  const canUseSnapshot = isSnapshotCacheableUrl(url, fetchOptions.method);

  if (canUseSnapshot && !isMotherlandServerAvailable()) {
    const cachedRes = readApiSnapshotResponse(url);
    if (cachedRes) return cachedRes;
  }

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
    if (canUseSnapshot && !fetchOptions.signal?.aborted) {
      const cachedRes = readApiSnapshotResponse(url);
      if (cachedRes) return cachedRes;
    }
    throw err;
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }

  if (isBackendUnavailableStatus(res.status)) {
    markMotherlandServerOffline();
    if (canUseSnapshot) {
      const cachedRes = readApiSnapshotResponse(url);
      if (cachedRes) return cachedRes;
    }
  } else if (res.status < 500) {
    const resCt = (res.headers.get('content-type') || '').toLowerCase();
    // Detect static SPA fallback returning index.html for /api/* when Express backend is down
    if (url.startsWith('/api/') && resCt.includes('text/html')) {
      markMotherlandServerOffline();
      if (canUseSnapshot) {
        const cachedRes = readApiSnapshotResponse(url);
        if (cachedRes) return cachedRes;
      }
      return new Response(JSON.stringify({ error: 'Backend server unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    markMotherlandServerOnline();
    if (canUseSnapshot && res.ok) {
      if (resCt.includes('application/json')) {
        void res
          .clone()
          .text()
          .then((txt) => saveApiSnapshotBody(url, txt))
          .catch(() => {});
      }
    }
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
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  if (ct.includes('text/html') || rawText.trimStart().startsWith('<!DOCTYPE') || rawText.trimStart().startsWith('<html')) {
    markMotherlandServerOffline();
    const err = new Error('Backend server unavailable') as Error & { status?: number };
    err.status = 503;
    throw err;
  }
  let data: any = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = {};
    }
  }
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

  async getYouTubeStatus() {
    const res = await authFetch(`${API_BASE}/youtube/status`);
    return res.json();
  },

  async setYouTubeKey(apiKey: string) {
    const res = await authFetch(`${API_BASE}/youtube/set-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    });
    return parseJsonOrThrow(res);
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
    const isServerCursor = Boolean(
      pageToken && (pageToken.startsWith('mlqs_') || pageToken.startsWith('dyn_') || pageToken.startsWith('page_'))
    );
    const fetchServerSearch = async (tok: string) => {
      const qs = new URLSearchParams({
        q: query,
        maxResults: String(maxResults),
      });
      if (tok) qs.set('pageToken', tok);
      if (videoDuration) qs.set('videoDuration', videoDuration);
      if (options?.continuous) qs.set('continuous', '1');
      const res = await authFetch(`${API_BASE}/youtube/search?${qs.toString()}`, {
        signal: options?.signal,
        timeoutMs: 9500,
      });
      if (!res.ok) throw new Error(`Search failed (${res.status})`);
      markMotherlandServerOnline();
      return res.json();
    };

    if (isServerCursor && isAppOnline() && isMotherlandServerAvailable()) {
      try {
        return await fetchServerSearch(pageToken);
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
      }
    }

    const directRes = await directYouTubeService.searchVideos(
      query,
      isServerCursor ? '' : pageToken,
      maxResults,
      videoDuration,
      options
    );
    if (
      isAppOnline() &&
      isMotherlandServerAvailable() &&
      (directRes.quotaFallback || (directRes.items?.length || 0) === 0 || (options?.continuous && !directRes.nextPageToken))
    ) {
      try {
        const srvRes = await fetchServerSearch(isServerCursor ? pageToken : '');
        if (Array.isArray(srvRes?.items) && srvRes.items.length > 0) {
          return srvRes;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err;
      }
    }
    return directRes;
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

    const isShorts = options.type === 'shorts';
    const bucket = options.bucket || (isShorts ? 'shorts' : 'video');
    const includeSame = !isShorts || Boolean(options.pageToken) || (options.page || 1) > 1;
    const excludeIds = getSectionExcludeIdsSet(bucket, includeSame);
    const crossExcludeOnly = getSectionExcludeIdsSet(bucket, false);
    const minDur = options.minDurationSec ?? (isShorts ? 0 : 121);
    const rawTok = options.pageToken || '';
    const isServerToken = Boolean(rawTok && !rawTok.startsWith('ytd_'));

    const fetchServerYouTubeFeed = async (tok: string) => {
      const qs = new URLSearchParams({
        type: options.type || 'long',
        bucket,
        category: options.category || 'all',
        page: String(options.page || 1),
        pageSize: String(options.pageSize || 20),
        seed: getSessionSeed(),
      });
      if (tok) qs.set('pageToken', tok);
      if (minDur > 0) qs.set('minDurationSec', String(minDur));
      const exList = Array.from(excludeIds).slice(-180);
      const crossList = Array.from(crossExcludeOnly).slice(-120);
      const hdrs: Record<string, string> = {};
      if (exList.length > 0) hdrs['x-exclude-ids'] = exList.join(',');
      if (crossList.length > 0) hdrs['x-cross-exclude-ids'] = crossList.join(',');
      const res = await authFetch(`${API_BASE}/youtube/feed?${qs.toString()}`, {
        signal: options.signal,
        timeoutMs: 9500,
        headers: hdrs,
      });
      if (!res.ok) throw new Error(`Feed failed (${res.status})`);
      markMotherlandServerOnline();
      return res.json();
    };

    try {
      if (isServerToken && isMotherlandServerAvailable()) {
        const srvData = await fetchServerYouTubeFeed(rawTok);
        const safeSrv = filterPlayableVideos(
          (Array.isArray(srvData?.items) ? srvData.items : []) as any[]
        ).filter(
          (it: any) =>
            !isIdInExclusionSet(crossExcludeOnly, it?.id, it?.youtubeId) &&
            (isShorts ? true : isLongDurationSeconds(it?.duration, it?.isLive))
        );
        if (safeSrv.length > 0) {
          if (isShorts) void mirrorOnlineShorts(safeSrv);
          else void mirrorOnlineLongVideos(safeSrv);
          return { ...srvData, items: safeSrv };
        }
      }

      const data = await directYouTubeService.getFeed({
        ...options,
        pageToken: isServerToken ? '' : rawTok,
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

      if (
        isMotherlandServerAvailable() &&
        (data?.quotaExceeded || safeItems.length < 4)
      ) {
        try {
          const srvData = await fetchServerYouTubeFeed(isServerToken ? rawTok : '');
          const safeSrv = filterPlayableVideos(
            (Array.isArray(srvData?.items) ? srvData.items : []) as any[]
          ).filter(
            (it: any) =>
              !isIdInExclusionSet(crossExcludeOnly, it?.id, it?.youtubeId) &&
              (isShorts ? true : isLongDurationSeconds(it?.duration, it?.isLive))
          );
          if (safeSrv.length >= safeItems.length && safeSrv.length > 0) {
            if (isShorts) void mirrorOnlineShorts(safeSrv);
            else void mirrorOnlineLongVideos(safeSrv);
            return { ...srvData, items: safeSrv };
          }
        } catch (srvErr: any) {
          if (srvErr?.name === 'AbortError') throw srvErr;
        }
      }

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
      if (isMotherlandServerAvailable()) {
        try {
          const srvData = await fetchServerYouTubeFeed(isServerToken ? rawTok : '');
          const safeSrv = filterPlayableVideos(
            (Array.isArray(srvData?.items) ? srvData.items : []) as any[]
          ).filter(
            (it: any) =>
              !isIdInExclusionSet(crossExcludeOnly, it?.id, it?.youtubeId) &&
              (isShorts ? true : isLongDurationSeconds(it?.duration, it?.isLive))
          );
          return { ...srvData, items: safeSrv };
        } catch {
          // fall through to empty fallback
        }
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
    originalUrl?: string;
    cursor?: string;
    count?: number;
  }): Promise<{
    commentsDisabled?: boolean;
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
      replies?: any[];
    }>;
    nextCursor?: string | null;
    hasMore?: boolean;
    total?: number;
  }> {
    if (!isAppOnline()) {
      if (params.source === 'bilibili' && params.postId) {
        const cached = await bilibiliEngine.getCachedComments(params.postId);
        return {
          items: cached.map((c) => ({
            id: c.id,
            authorName: c.authorName,
            authorUsername: c.authorUsername,
            authorAvatar: c.authorAvatar,
            text: c.text,
            likesCount: c.likes,
            createdAt: c.createdAt,
            replyCount: c.replies?.length || 0,
            source: 'bilibili',
            replies: c.replies,
          })),
          nextCursor: null,
          hasMore: false,
          total: cached.length,
        };
      }
      return { items: [], nextCursor: null, hasMore: false, total: 0 };
    }

    if (isMotherlandServerAvailable()) {
      try {
        const qs = new URLSearchParams();
        if (params.postId) qs.set('postId', params.postId);
        if (params.source) qs.set('source', params.source);
        if (params.videoUrl) qs.set('videoUrl', params.videoUrl);
        if (params.originalUrl) qs.set('originalUrl', params.originalUrl);
        if (params.cursor) qs.set('cursor', params.cursor);
        if (params.count) qs.set('count', String(params.count));
        const res = await authFetch(`${API_BASE}/social/comments?${qs.toString()}`, {
          timeoutMs: 6500,
        });
        if (res.ok) {
          const data = await res.json();
          const items = Array.isArray(data?.items) ? data.items : [];
          if (params.source === 'bilibili' && params.postId && items.length > 0) {
            mirrorBilibiliComments(
              params.postId,
              items.map((it: any) => ({
                id: String(it.id),
                authorName: String(it.authorName || 'Bilibili User'),
                authorUsername: it.authorUsername,
                authorAvatar: String(it.authorAvatar || ''),
                text: String(it.text || ''),
                likes: Number(it.likesCount ?? it.likes ?? 0),
                createdAt: String(it.createdAt || new Date().toISOString()),
                replies: Array.isArray(it.replies) ? it.replies : [],
              }))
            );
          }
          if (items.length > 0 || data?.commentsDisabled || params.source !== 'tiktok') {
            return {
              commentsDisabled: Boolean(data?.commentsDisabled),
              items,
              nextCursor: data?.nextCursor ?? null,
              hasMore: Boolean(data?.hasMore),
              total: Number(data?.total ?? items.length),
            };
          }
        }
      } catch {
        // Fall through to browser-direct / serverless fallback below
      }
    }

    // Serverless browser-direct fallback for TikTok comments
    if (params.source === 'tiktok' && params.postId) {
      const directTk = await tiktokEngine.getDirectTikTokComments({
        postId: params.postId,
        originalUrl: params.originalUrl || params.videoUrl,
        cursor: params.cursor,
        count: params.count || 30,
      });
      return {
        commentsDisabled: directTk.commentsDisabled,
        items: directTk.items.map((c) => ({
          id: c.id,
          authorName: c.authorName,
          authorUsername: c.authorUsername,
          authorAvatar: c.authorAvatar,
          text: c.text,
          likesCount: c.likes,
          createdAt: c.createdAt,
          replyCount: c.replies?.length || 0,
          source: 'tiktok',
          replies: c.replies?.map((r) => ({
            id: r.id,
            authorName: r.authorName,
            authorUsername: r.authorUsername,
            authorAvatar: r.authorAvatar,
            text: r.text,
            likesCount: r.likes,
            createdAt: r.createdAt,
            source: 'tiktok',
          })),
        })),
        nextCursor: directTk.nextCursor,
        hasMore: directTk.hasMore,
        total: directTk.total,
      };
    }

    if (params.source === 'bilibili' && params.postId) {
      const cached = await bilibiliEngine.getCachedComments(params.postId);
      return {
        items: cached.map((c) => ({
          id: c.id,
          authorName: c.authorName,
          authorUsername: c.authorUsername,
          authorAvatar: c.authorAvatar,
          text: c.text,
          likesCount: c.likes,
          createdAt: c.createdAt,
          replyCount: c.replies?.length || 0,
          source: 'bilibili',
          replies: c.replies,
        })),
        nextCursor: null,
        hasMore: false,
        total: cached.length,
      };
    }

    return { items: [], nextCursor: null, hasMore: false, total: 0 };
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
    if (!pageToken.startsWith('ytchc_')) {
      try {
        return await directYouTubeService.getChannelProfile(channelId, pageToken);
      } catch {
        // Fallback to backend channel endpoint (includes YouTube web scraper when Data API quota hits)
      }
    }
    const qs = pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : '';
    const res = await authFetch(`${API_BASE}/youtube/channel/${encodeURIComponent(channelId)}${qs}`, {
      timeoutMs: 12000,
    });
    return parseJsonOrThrow(res);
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

  // MOTHERLAND Device Media Upload with Real Progress + Serverless Fallback
  async uploadMediaFile(
    file: File,
    onProgress?: (percent: number) => void,
    options?: { visibility?: 'public' | 'private'; conversationId?: string }
  ): Promise<{ url: string; filename: string; size: number; mimeType: string }> {
    if (!isMotherlandServerAvailable()) {
      const ready = await probeMotherlandServerQuick(1200);
      if (!ready) {
        return serverlessMotherlandEngine.uploadMediaServerless(file, onProgress);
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
          } else if (isBackendUnavailableStatus(xhr.status)) {
            markMotherlandServerOffline();
            void serverlessMotherlandEngine.uploadMediaServerless(file, onProgress).then(resolve, reject);
          } else {
            reject(new Error(data.error || 'Media upload failed'));
          }
        } catch {
          void serverlessMotherlandEngine.uploadMediaServerless(file, onProgress).then(resolve, reject);
        }
      };

      xhr.onerror = () => {
        markMotherlandServerOffline();
        void serverlessMotherlandEngine.uploadMediaServerless(file, onProgress).then(resolve, reject);
      };
      xhr.send(file);
    });
  },

  // Authentication & Users (Multi-User Sovereign Accounts + 100% Serverless Auth Processor)
  async getFounderStatus(): Promise<{
    hasOwner: boolean;
    needsBootstrap: boolean;
    ownerDeferred?: boolean;
    totalUsers: number;
  }> {
    const localStatus = serverlessAuthProcessor.getFounderStatusServerless();
    if (!isMotherlandServerAvailable()) {
      return localStatus;
    }
    try {
      const res = await authFetch(`${API_BASE}/auth/founder-status`, { timeoutMs: 3500 });
      if (isBackendUnavailableStatus(res.status)) return localStatus;
      return await parseJsonOrThrow(res);
    } catch {
      return localStatus;
    }
  },

  async bootstrapFounder(data: {
    loginNumber: string;
    password: string;
    displayName?: string;
    username?: string;
  }): Promise<AuthResult> {
    let result: AuthResult | null = null;
    if (isMotherlandServerAvailable()) {
      try {
        const res = await authFetch(`${API_BASE}/auth/bootstrap-founder`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        if (!isBackendUnavailableStatus(res.status)) {
          result = await parseJsonOrThrow<AuthResult>(res);
        }
      } catch (err) {
        if (!isBackendUnavailableError(err)) throw err;
      }
    }
    if (!result) {
      result = await serverlessAuthProcessor.bootstrapFounderServerless(data);
    } else if (result.user) {
      void serverlessAuthProcessor.mirrorAuthenticatedSession(result.user, data.password);
    }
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
    let result: AuthResult | null = null;
    if (isMotherlandServerAvailable()) {
      try {
        const res = await authFetch(`${API_BASE}/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        if (!isBackendUnavailableStatus(res.status)) {
          result = await parseJsonOrThrow<AuthResult>(res);
        }
      } catch (err) {
        if (!isBackendUnavailableError(err)) throw err;
      }
    }
    if (!result) {
      result = await serverlessAuthProcessor.registerServerless(data);
    } else if (result.user) {
      void serverlessAuthProcessor.mirrorAuthenticatedSession(result.user, data.password);
    }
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
    let result: AuthResult | null = null;
    if (isMotherlandServerAvailable()) {
      try {
        const res = await authFetch(`${API_BASE}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        if (!isBackendUnavailableStatus(res.status)) {
          result = await parseJsonOrThrow<AuthResult>(res);
        }
      } catch (err) {
        if (!isBackendUnavailableError(err)) throw err;
      }
    }
    if (!result) {
      result = await serverlessAuthProcessor.loginServerless(data);
    } else if (result.user) {
      void serverlessAuthProcessor.mirrorAuthenticatedSession(result.user, data.password);
    }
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
    if (!isMotherlandServerAvailable()) {
      const cached = getCachedUserProfile();
      if (cached) {
        return { token: getStoredAuthToken() || '', refreshToken: getStoredRefreshToken() || '', user: cached };
      }
      throw new Error('Backend server unavailable');
    }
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
        void serverlessAuthProcessor.mirrorAuthenticatedSession(result.user);
      }
    }
    return result;
  },

  async loginWithGoogle(accessToken: string): Promise<AuthResult> {
    if (!isMotherlandServerAvailable()) {
      const cached = getCachedUserProfile();
      if (cached) {
        return { token: getStoredAuthToken() || '', refreshToken: getStoredRefreshToken() || '', user: cached };
      }
      throw new Error('Backend server unavailable');
    }
    const res = await authFetch(`${API_BASE}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken }),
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
        void serverlessAuthProcessor.mirrorAuthenticatedSession(result.user);
      }
    }
    return result;
  },

  async logout(): Promise<{ success: boolean }> {
    const res = isMotherlandServerAvailable()
      ? await authFetch(`${API_BASE}/auth/logout`, {
          method: 'POST',
        }).catch(() => null)
      : null;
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

  async sendOtp(
    identifier: string,
    type: 'register' | 'phone_verify' | 'forgot_password',
    country?: string
  ): Promise<{ success: boolean; message: string; normalizedIdentifier?: string; previewCode?: string }> {
    const localOtp = () => {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      try {
        sessionStorage.setItem(`ml_local_otp_${identifier.trim().toLowerCase()}_${type}`, code);
      } catch {
        // ignore
      }
      return {
        success: true,
        message: 'Verification code generated on device.',
        normalizedIdentifier: identifier.trim(),
        previewCode: code,
      };
    };
    if (!isMotherlandServerAvailable()) return localOtp();
    try {
      const res = await authFetch(`${API_BASE}/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, type, country }),
      });
      if (isBackendUnavailableStatus(res.status)) return localOtp();
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localOtp();
      throw err;
    }
  },

  async verifyOtp(
    identifier: string,
    code: string,
    type: 'register' | 'phone_verify' | 'forgot_password',
    country?: string
  ): Promise<{ success: boolean; message: string; normalizedIdentifier?: string }> {
    const localVerify = () => {
      const stored = (() => {
        try {
          return sessionStorage.getItem(`ml_local_otp_${identifier.trim().toLowerCase()}_${type}`) || '';
        } catch {
          return '';
        }
      })();
      if (stored && stored !== code.trim()) {
        throw new Error('Invalid verification code.');
      }
      return { success: true, message: 'Verified.', normalizedIdentifier: identifier.trim() };
    };
    if (!isMotherlandServerAvailable()) return localVerify();
    try {
      const res = await authFetch(`${API_BASE}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, code, type, country }),
      });
      if (isBackendUnavailableStatus(res.status)) return localVerify();
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localVerify();
      throw err;
    }
  },

  async forgotPassword(identifier: string): Promise<{ success: boolean; message: string }> {
    const localForgot = () => ({
      success: true,
      message: 'You can reset your password directly on this device.',
    });
    if (!isMotherlandServerAvailable()) return localForgot();
    try {
      const res = await authFetch(`${API_BASE}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier }),
      });
      if (isBackendUnavailableStatus(res.status)) return localForgot();
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localForgot();
      throw err;
    }
  },

  async resetPassword(data: { identifier: string; code: string; newPassword: string }): Promise<{ success: boolean; message: string }> {
    try {
      const res = await authFetch(`${API_BASE}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (isBackendUnavailableStatus(res.status)) {
        return serverlessAuthProcessor.resetPasswordServerless(data.identifier, data.newPassword);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return serverlessAuthProcessor.resetPasswordServerless(data.identifier, data.newPassword);
      }
      throw err;
    }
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
    const localApply = () => {
      const updated = serverlessAuthProcessor.updateProfileServerless(getCachedUserProfile(), profileData);
      setCachedUserProfile(updated.user);
      if (getStoredAuthToken()) {
        saveAccount(updated.user, getStoredAuthToken(), getStoredRefreshToken());
      }
      return updated;
    };
    if (!isMotherlandServerAvailable()) {
      return localApply();
    }
    try {
      const res = await authFetch(`${API_BASE}/users/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileData),
      });
      if (isBackendUnavailableStatus(res.status)) return localApply();
      const parsed = await parseJsonOrThrow<{ success: boolean; user: UserProfile }>(res);
      if (parsed?.user) {
        if (parsed.user.country) setStoredUserCountry(parsed.user.country);
        setCachedUserProfile(parsed.user);
        void serverlessAuthProcessor.mirrorAuthenticatedSession(parsed.user);
      }
      return parsed;
    } catch (err) {
      if (isBackendUnavailableError(err)) return localApply();
      throw err;
    }
  },

  async updatePreferences(data: {
    privacy?: Partial<UserPrivacySettings>;
    notificationPrefs?: Partial<NotificationPreferences>;
    translationPrefs?: Partial<TranslationPreferences>;
    dataSaver?: boolean;
  }): Promise<{ success: boolean; user: UserProfile }> {
    const localApply = () => {
      const current = getCachedUserProfile();
      if (!current) {
        throw new Error('Please sign in first.');
      }
      const nextPatch: Partial<UserProfile> = {
        ...(data.privacy ? { privacy: { ...(current.privacy || { profileVisibility: 'public', showOnlineStatus: true, allowDirectMessages: 'everyone', showContactInfo: true }), ...data.privacy } } : {}),
        ...(data.notificationPrefs ? { notificationPrefs: { ...(current as any).notificationPrefs, ...data.notificationPrefs } } : {}),
        ...(data.translationPrefs ? { translationPrefs: { ...(current as any).translationPrefs, ...data.translationPrefs } } : {}),
        ...(typeof data.dataSaver === 'boolean' ? { dataSaver: data.dataSaver } : {}),
      };
      const updated = serverlessAuthProcessor.updateProfileServerless(current, nextPatch);
      setCachedUserProfile(updated.user);
      if (getStoredAuthToken()) {
        saveAccount(updated.user, getStoredAuthToken(), getStoredRefreshToken());
      }
      return updated;
    };
    if (!isMotherlandServerAvailable()) return localApply();
    try {
      const res = await authFetch(`${API_BASE}/users/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (isBackendUnavailableStatus(res.status)) return localApply();
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localApply();
      throw err;
    }
  },

  async reportUser(
    userId: string,
    payload: { reason: string; details?: string; conversationId?: string; messageId?: string }
  ): Promise<{ success: boolean }> {
    if (!isMotherlandServerAvailable()) return { success: true };
    try {
      const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { success: true };
      return parseJsonOrThrow(res);
    } catch {
      return { success: true };
    }
  },

  async getUserById(id: string): Promise<{
    user: UserProfile;
    posts: Post[];
    isFriend: boolean;
    isFollowing: boolean;
    isCurrentUser: boolean;
  }> {
    if (!isMotherlandServerAvailable()) {
      return serverlessMotherlandEngine.getUserByIdServerless(id, getCachedUserProfile());
    }
    try {
      const res = await authFetch(`${API_BASE}/users/${id}`);
      if (isBackendUnavailableStatus(res.status)) {
        return serverlessMotherlandEngine.getUserByIdServerless(id, getCachedUserProfile());
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return serverlessMotherlandEngine.getUserByIdServerless(id, getCachedUserProfile());
      }
      throw err;
    }
  },

  async getUserPosts(
    userId: string,
    page = 1,
    pageSize = 24
  ): Promise<{ posts: Post[]; total: number; page: number; hasMore: boolean }> {
    if (!isMotherlandServerAvailable()) {
      return serverlessMotherlandEngine.getUserPostsServerless(userId, page, pageSize);
    }
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/posts?${params.toString()}`);
      if (isBackendUnavailableStatus(res.status)) {
        return serverlessMotherlandEngine.getUserPostsServerless(userId, page, pageSize);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return serverlessMotherlandEngine.getUserPostsServerless(userId, page, pageSize);
      }
      throw err;
    }
  },

  async searchUsers(query = ''): Promise<{ users: UserProfile[] }> {
    const fallbackUsers = () => {
      const f = serverlessInteractionsEngine.getFriendsDataServerless();
      const pool = [...f.friends, ...f.suggested];
      const q = query.trim().toLowerCase();
      return {
        users: q
          ? pool.filter((u) => `${u.displayName} ${u.username}`.toLowerCase().includes(q))
          : pool,
      };
    };
    if (!isMotherlandServerAvailable()) return fallbackUsers();
    try {
      const res = await authFetch(`${API_BASE}/users?q=${encodeURIComponent(query)}`);
      if (!res.ok) return fallbackUsers();
      return parseJsonOrThrow(res);
    } catch {
      return fallbackUsers();
    }
  },

  async getSocialMixedFeed(
    page = 1,
    pageSize = 8,
    signal?: AbortSignal,
    options?: {
      bucket?: FeedShownBucket;
      minDurationSec?: number;
      maxDurationSec?: number;
      excludeIds?: Set<string>;
      strictExclude?: boolean;
      sourceFilter?: 'bilibili' | 'tiktok' | 'instagram' | 'facebook';
      mediaOnly?: 'video';
      query?: string;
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
    const wantsMixedFormats =
      (options?.sourceFilter === 'facebook' || options?.sourceFilter === 'instagram') &&
      options?.mediaOnly !== 'video' &&
      bucket !== 'shorts' &&
      minDurationSec === 0;
    const hardExclude = new Set<string>(
      bucket ? getSectionExcludeIdsSet(bucket, false) : []
    );
    if (options?.strictExclude !== false && options?.excludeIds) {
      options.excludeIds.forEach((id) => hardExclude.add(id));
    }
    const softExclude = new Set<string>(hardExclude);
    if (options?.excludeIds) {
      options.excludeIds.forEach((id) => softExclude.add(id));
    }

    const filterReturnedSocialPosts = (list: Post[]): Post[] => {
      const safe = filterPlayableVideos(list).filter((p) => {
        if (!wantsMixedFormats) {
          if (p.mediaType === 'image' || p.mediaType === 'none') return false;
        } else {
          if (options?.sourceFilter === 'instagram' && p.mediaType === 'none') return false;
          if (p.mediaType === 'none' && String(p.content || '').trim().length < 8) return false;
          if (
            p.mediaType === 'image' &&
            !p.mediaUrl &&
            (!Array.isArray(p.images) || p.images.length === 0)
          ) {
            return false;
          }
        }
        if (isIdInExclusionSet(hardExclude, p.id, p.externalId)) return false;
        if (p.mediaType === 'video' || !wantsMixedFormats) {
          const dur = parseMediaDurationSeconds(p.videoDuration, 0);
          if (minDurationSec > 0 && dur < minDurationSec) return false;
          if (maxDurationSec > 0 && dur > maxDurationSec) return false;
        }
        return true;
      });
      if (options?.strictExclude === false && softExclude.size > hardExclude.size) {
        const unseen = safe.filter((p) => !isIdInExclusionSet(softExclude, p.id, p.externalId));
        const reserve = safe.filter((p) => isIdInExclusionSet(softExclude, p.id, p.externalId));
        return [...unseen, ...reserve];
      }
      return safe;
    };

    const recentlyFailedSocial = Date.now() - lastSocialEndpointFailAt < 1200;
    if (isAppOnline() && !SERVER_FREE_MODE && !recentlyFailedSocial) {
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          seed: getSessionSeed(),
        });
        if (bucket) params.set('bucket', bucket);
        if (options?.sourceFilter) params.set('sourceFilter', options.sourceFilter);
        if (options?.mediaOnly === 'video') params.set('mediaOnly', 'video');
        if (options?.query) params.set('q', options.query.trim());
        if (minDurationSec > 0) params.set('minDuration', String(minDurationSec));
        if (maxDurationSec > 0) params.set('maxDuration', String(maxDurationSec));
        if (options?.strictExclude !== false) params.set('strictExclude', '1');
        const extraHeaders: Record<string, string> = {};
        if (bucket) {
          const crossHdr = getCrossExcludeHeaderValue(bucket);
          if (crossHdr) extraHeaders['x-cross-exclude-ids'] = crossHdr;
        }
        if (options?.excludeIds && options.excludeIds.size > 0) {
          const exArr = Array.from(options.excludeIds).slice(-240);
          if (exArr.length > 0) extraHeaders['x-exclude-ids'] = exArr.join(',');
        }
        const res = await authFetch(`${API_BASE}/social/mixed?${params.toString()}`, {
          signal,
          timeoutMs: 9500,
          headers: extraHeaders,
        });
        if (res.ok) {
          markMotherlandServerOnline();
          lastSocialEndpointFailAt = 0;
          const data = await res.json();
          const rawPosts: Post[] = Array.isArray(data?.posts) ? data.posts : [];
          const scopedPosts = options?.sourceFilter
            ? rawPosts.filter((p) => p.source === options.sourceFilter)
            : rawPosts;
          const posts: Post[] = filterReturnedSocialPosts(scopedPosts);
          const creators = Array.isArray(data?.creators) ? data.creators : [];
          if (posts.length > 0 || creators.length > 0) {
            mirrorTikTokData(posts, creators);
            mirrorMetaSocialData(posts, creators);
            mirrorChineseSocialData(posts, creators);
            return {
              posts,
              creators,
              hasMore: Boolean(data?.hasMore),
            };
          }
        } else if (res.status >= 500) {
          lastSocialEndpointFailAt = Date.now();
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        lastSocialEndpointFailAt = Date.now();
      }
    }

    // Immediate browser-direct TikTok + Instagram + Facebook + Bilibili + RedNote + Douyin discovery (0ms server wait)
    try {
      const directBucket =
        bucket === 'home' || bucket === 'shorts' || bucket === 'video' ||
        bucket === 'facebook' || bucket === 'instagram' || bucket === 'tiktok' || bucket === 'bilibili'
          ? bucket
          : undefined;
      const directRes = await standaloneSocialFeedService.getMixedFeed(page, pageSize, signal, {
        bucket: directBucket,
        excludeIds: hardExclude,
        minDurationSec: minDurationSec > 0 ? minDurationSec : undefined,
        maxDurationSec: maxDurationSec > 0 ? maxDurationSec : undefined,
        sourceFilter: options?.sourceFilter,
        mediaOnly: options?.mediaOnly,
        query: options?.query,
      });
      const scopedDirect = options?.sourceFilter
        ? (directRes.posts || []).filter((p) => p.source === options.sourceFilter)
        : directRes.posts || [];
      return {
        ...directRes,
        posts: filterReturnedSocialPosts(scopedDirect),
      };
    } catch (err: any) {
      if (err?.name === 'AbortError' && signal?.aborted) throw err;
      return { posts: [], creators: [], hasMore: false };
    }
  },

  async getCachedSocialPlatformInstant(
    sourceFilter: 'bilibili' | 'tiktok' | 'instagram' | 'facebook',
    limit = 24
  ): Promise<{ posts: Post[]; creators: any[] }> {
    try {
      const directRes = await standaloneSocialFeedService.getMixedFeed(1, limit, undefined, {
        sourceFilter,
      });
      const allowMixed = sourceFilter === 'facebook' || sourceFilter === 'instagram';
      return {
        posts: filterPlayableVideos((directRes.posts || []).filter((p) => p.source === sourceFilter)).filter(
          (p) => (allowMixed ? (sourceFilter === 'instagram' ? p.mediaType !== 'none' : true) : p.mediaType !== 'image' && p.mediaType !== 'none')
        ),
        creators: directRes.creators || [],
      };
    } catch {
      return { posts: [], creators: [] };
    }
  },

  async getSocialCreatorProfile(params: {
    source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
    cursor?: string;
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
    nextCursor?: string | null;
    hasMore?: boolean;
  }> {
    if (isMotherlandServerAvailable()) {
      try {
        const qs = new URLSearchParams({ source: params.source });
        if (params.username) qs.set('username', params.username);
        if (params.userId) qs.set('userId', params.userId);
        if (params.displayName) qs.set('displayName', params.displayName);
        if (params.avatar) qs.set('avatar', params.avatar);
        if (params.cursor) qs.set('cursor', params.cursor);
        const res = await authFetch(`${API_BASE}/social/creator?${qs.toString()}`, { timeoutMs: 14000 });
        const profile = await parseJsonOrThrow<any>(res);
        if (profile && Array.isArray(profile.videos)) {
          profile.videos = filterPlayableVideos(profile.videos);
        }
        return profile;
      } catch {
        // Fallback to browser-direct / cached social profile below
      }
    }

    if (params.source === 'tiktok') {
      const directTk = await tiktokEngine.getDirectTikTokCreatorProfile(params);
      if (directTk) {
        directTk.videos = filterPlayableVideos(directTk.videos);
        return directTk;
      }
    } else if (params.source === 'instagram') {
      const cached = await instagramEngine.getCachedCreatorProfile(params);
      if (cached) {
        cached.videos = filterPlayableVideos(cached.videos);
        return cached;
      }
    } else if (params.source === 'facebook') {
      const cached = await facebookEngine.getCachedCreatorProfile(params);
      if (cached) {
        cached.videos = filterPlayableVideos(cached.videos);
        return cached;
      }
    } else if (params.source === 'bilibili') {
      const cached = await bilibiliEngine.getCachedCreatorProfile(params);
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
      nextCursor: null,
      hasMore: false,
    };
  },

  // Posts & Feed (MOTHERLAND Native + BD/IN/PK Mixed Social + Direct YouTube Parallel Merge)
  async getPosts(
    feedType: string = 'all',
    source = 'all',
    page = 1,
    pageSize = 10,
    ytCursor = '',
    signal?: AbortSignal,
    query?: string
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
      const qLower = String(query || '').trim().toLowerCase();
      const filtered =
        feedType === 'motherland'
          ? cached.filter((p) => p.source === 'motherland')
          : cached;
      const searched = qLower
        ? filtered.filter((p) => `${p.content || ''} ${p.author?.displayName || ''}`.toLowerCase().includes(qLower))
        : filtered;
      return {
        posts: searched,
        total: searched.length,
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
      if (query && query.trim()) {
        params.set('q', query.trim());
      }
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

    // Pure MOTHERLAND / Saved feeds (100% serverless fallback when backend offline)
    if (feedType === 'saved') {
      if (!isMotherlandServerAvailable()) {
        const localSaved = getLocalSavedCollection();
        return {
          posts: filterPlayableVideos(localSaved.posts),
          total: localSaved.posts.length,
          page: 1,
          hasMore: false,
          nextYtCursor: null,
        };
      }
      try {
        const data = await fetchMotherlandOnly();
        const safePosts = filterPlayableVideos(data?.posts || []);
        return { ...data, posts: safePosts, page, nextYtCursor: null };
      } catch (err) {
        if ((err as any)?.name === 'AbortError') throw err;
        markMotherlandServerOffline();
        const localSaved = getLocalSavedCollection();
        return {
          posts: filterPlayableVideos(localSaved.posts),
          total: localSaved.posts.length,
          page: 1,
          hasMore: false,
          nextYtCursor: null,
        };
      }
    }

    if (feedType === 'motherland' || source === 'motherland') {
      if (!isMotherlandServerAvailable()) {
        const localMl = await serverlessMotherlandEngine.getMotherlandFeedServerless(page, pageSize);
        return {
          ...localMl,
          posts: filterPlayableVideos(localMl.posts),
          nextYtCursor: null,
        };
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
        const localMl = await serverlessMotherlandEngine.getMotherlandFeedServerless(page, pageSize);
        return {
          ...localMl,
          posts: filterPlayableVideos(localMl.posts),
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
        10000,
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
        10000,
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

    const prioritizeUnseenAndFollowed = (list: Post[]): Post[] => {
      if (list.length <= 1) return list;
      const unseenFollowed: Post[] = [];
      const unseenRest: Post[] = [];
      const seenReserve: Post[] = [];
      for (const p of list) {
        const isSeen = isIdInExclusionSet(excludeSet, p.id, p.externalId);
        if (isSeen) {
          seenReserve.push(p);
        } else if (isFollowedCreatorForFeed(p.author?.id, p.author?.displayName, p.author?.username)) {
          unseenFollowed.push(p);
        } else {
          unseenRest.push(p);
        }
      }
      return [...unseenFollowed, ...unseenRest, ...seenReserve];
    };

    // Partition social posts strictly into all platform buckets (unseen first, followed boosted, reserve at tail)
    mlPosts = prioritizeUnseenAndFollowed(mlPosts);
    const bbPosts = prioritizeUnseenAndFollowed(socialPosts.filter((p) => p.source === 'bilibili'));
    const tkPosts = prioritizeUnseenAndFollowed(socialPosts.filter((p) => p.source === 'tiktok'));
    const igPosts = prioritizeUnseenAndFollowed(socialPosts.filter((p) => p.source === 'instagram'));
    const fbPosts = prioritizeUnseenAndFollowed(socialPosts.filter((p) => p.source === 'facebook'));
    ytPosts = prioritizeUnseenAndFollowed(ytPosts);

    // Exact continuous platform rotation:
    // YouTube -> Bilibili -> TikTok -> Instagram -> Facebook (+ intermittent MOTHERLAND)
    const merged = interleaveStrictFivePlatforms<Post>({
      youtube: ytPosts,
      bilibili: bbPosts,
      tiktok: tkPosts,
      instagram: igPosts,
      facebook: fbPosts,
      motherland: mlPosts,
      limit: pageSize,
      getKey: (p) => p.id,
      motherlandInterval: 5,
    });

    if (merged.length > 0) {
      void mirrorOnlinePosts(merged);
      recordShownFeedIds(
        'home',
        merged.map((p) => p.externalId || p.id)
      );
      // Warm top non-YouTube video streams (prioritizing proxied Bilibili) + top 2 video dubs so every scroll plays fast
      const playable = merged.filter((p) => p.mediaType === 'video' && Boolean(p.externalId || p.mediaUrl));
      const nonYtPlayable = playable.filter((p) => p.source !== 'youtube' && p.mediaUrl);
      const biliFirstPlayable = [
        ...nonYtPlayable.filter((p) => p.source === 'bilibili'),
        ...nonYtPlayable.filter((p) => p.source !== 'bilibili'),
      ];
      biliFirstPlayable.slice(0, 4).forEach((p) => {
        if (p.mediaUrl) warmVideoStreamFast(p.mediaUrl, 'home');
      });
      playable.slice(0, 2).forEach((p, idx) => {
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
      const ready = await probeMotherlandServerQuick(1200);
      if (!ready) {
        return serverlessMotherlandEngine.createPostServerless(data, getCachedUserProfile());
      }
    }
    try {
      const res = await authFetch(`${API_BASE}/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (isBackendUnavailableStatus(res.status)) {
        markMotherlandServerOffline();
        return serverlessMotherlandEngine.createPostServerless(data, getCachedUserProfile());
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        markMotherlandServerOffline();
        return serverlessMotherlandEngine.createPostServerless(data, getCachedUserProfile());
      }
      throw err;
    }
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
    const localShare = async () => {
      const user = getCachedUserProfile();
      if (!user) return { success: true, shares: 1 };
      const ratio =
        postSnapshot?.mediaAspectRatio && postSnapshot.mediaAspectRatio !== 'original'
          ? postSnapshot.mediaAspectRatio
          : undefined;
      const created = await serverlessMotherlandEngine.createPostServerless(
        {
          content: caption || postSnapshot?.content || 'Shared a video',
          mediaType: postSnapshot?.mediaType || 'none',
          mediaUrl: postSnapshot?.mediaUrl,
          thumbnailUrl: postSnapshot?.thumbnailUrl,
          mediaAspectRatio: ratio,
          hashtags: postSnapshot?.hashtags,
        },
        user
      );
      return { success: true, shares: 1, post: created.post };
    };
    if (!isMotherlandServerAvailable()) return localShare();
    try {
      const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caption,
          ...(postSnapshot ? { postSnapshot } : {}),
        }),
      });
      if (isBackendUnavailableStatus(res.status)) return localShare();
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localShare();
      throw err;
    }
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
    if (!isMotherlandServerAvailable()) {
      return toggleLocalPostReaction(postId, reaction);
    }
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
    const cleanId = String(postId || '').trim();
    if (!cleanId) {
      return { comments: [] };
    }
    if (!isMotherlandServerAvailable()) {
      return getLocalPostComments(cleanId);
    }
    try {
      let res = await authFetch(`${API_BASE}/post-comments?postId=${encodeURIComponent(cleanId)}`);
      if (res.status === 404) {
        res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(cleanId)}/comments`);
      }
      if (isBackendUnavailableStatus(res.status) || res.status === 400) {
        return getLocalPostComments(cleanId);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return getLocalPostComments(cleanId);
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
    const cleanId = String(postId || '').trim();
    this.recordRecommendationSignal({
      signalType: 'comment',
      postId: cleanId,
      creatorId: meta?.creatorId,
      creatorName: meta?.creatorName,
      title: meta?.title || text,
    });
    if (!isMotherlandServerAvailable()) {
      return addLocalPostComment(cleanId, text, getCachedUserProfile(), parentId);
    }
    try {
      const payload = JSON.stringify({
        postId: cleanId,
        text,
        ...(parentId ? { parentId } : {}),
        ...(meta?.creatorId ? { creatorId: meta.creatorId } : {}),
        ...(meta?.creatorName ? { creatorName: meta.creatorName } : {}),
        ...(meta?.title ? { title: meta.title } : {}),
      });
      let res = await authFetch(`${API_BASE}/post-comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      if (res.status === 404) {
        res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(cleanId)}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        });
      }
      if (isBackendUnavailableStatus(res.status)) {
        return addLocalPostComment(cleanId, text, getCachedUserProfile(), parentId);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return addLocalPostComment(cleanId, text, getCachedUserProfile(), parentId);
      }
      throw err;
    }
  },

  async editPostComment(postId: string, commentId: string, text: string) {
    if (!isMotherlandServerAvailable()) {
      return editLocalPostComment(postId, commentId, text);
    }
    try {
      const res = await authFetch(
        `${API_BASE}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        }
      );
      if (isBackendUnavailableStatus(res.status)) {
        return editLocalPostComment(postId, commentId, text);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return editLocalPostComment(postId, commentId, text);
      }
      throw err;
    }
  },

  async deletePostComment(postId: string, commentId: string) {
    if (!isMotherlandServerAvailable()) {
      return deleteLocalPostComment(postId, commentId);
    }
    try {
      const res = await authFetch(
        `${API_BASE}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
        { method: 'DELETE' }
      );
      if (isBackendUnavailableStatus(res.status)) {
        return deleteLocalPostComment(postId, commentId);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return deleteLocalPostComment(postId, commentId);
      }
      throw err;
    }
  },

  async togglePostCommentLike(postId: string, commentId: string) {
    if (!isMotherlandServerAvailable()) {
      return toggleLocalPostCommentLike(postId, commentId);
    }
    try {
      const res = await authFetch(
        `${API_BASE}/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`,
        { method: 'POST' }
      );
      if (isBackendUnavailableStatus(res.status)) {
        return toggleLocalPostCommentLike(postId, commentId);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return toggleLocalPostCommentLike(postId, commentId);
      }
      throw err;
    }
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
    if (!isMotherlandServerAvailable()) {
      return serverlessMotherlandEngine.updatePostServerless(postId, payload);
    }
    try {
      const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) {
        return serverlessMotherlandEngine.updatePostServerless(postId, payload);
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        return serverlessMotherlandEngine.updatePostServerless(postId, payload);
      }
      throw err;
    }
  },

  async reportPost(postId: string, payload: { reason: string; details?: string }): Promise<{ success: boolean }> {
    if (!isMotherlandServerAvailable()) return { success: true };
    try {
      const res = await authFetch(`${API_BASE}/posts/${encodeURIComponent(postId)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { success: true };
      return parseJsonOrThrow(res);
    } catch {
      return { success: true };
    }
  },

  async deletePost(postId: string) {
    deleteLocalPost(postId);
    if (postId.startsWith('post_local_') || !isMotherlandServerAvailable()) {
      return { success: true };
    }
    try {
      const res = await authFetch(`${API_BASE}/posts/${postId}`, {
        method: 'DELETE',
      });
      if (isBackendUnavailableStatus(res.status)) return { success: true };
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return { success: true };
      throw err;
    }
  },

  // Stories (Multi-Platform Instant + MOTHERLAND Stories when awake)
  async getStories(signal?: AbortSignal): Promise<{ stories: Story[] }> {
    if (!isAppOnline()) {
      const offline = filterPlayableVideos(await getOfflineStories());
      return { stories: offline };
    }
    if (!isMotherlandServerAvailable()) {
      try {
        const [directStories, mlStories] = await Promise.all([
          standaloneSocialFeedService.getStandaloneStories(16, signal).catch(() => []),
          serverlessMotherlandEngine.getStoriesServerless().catch(() => []),
        ]);
        const merged = filterPlayableVideos([...mlStories, ...directStories]).filter(
          (s, i, arr) => arr.findIndex((x) => x.id === s.id) === i
        );
        return { stories: merged };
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
      const [directStories, mlStories] = await Promise.all([
        standaloneSocialFeedService.getStandaloneStories(16, signal).catch(() => []),
        serverlessMotherlandEngine.getStoriesServerless().catch(() => []),
      ]);
      const stories = filterPlayableVideos([...mlStories, ...directStories]).filter(
        (s, i, arr) => arr.findIndex((x) => x.id === s.id) === i
      );
      return { stories };
    }
  },

  async createStory(data: { mediaUrl: string; mediaType?: 'image' | 'video'; caption?: string }) {
    if (!isMotherlandServerAvailable()) {
      const ready = await probeMotherlandServerQuick(1200);
      if (!ready) {
        return serverlessMotherlandEngine.createStoryServerless(data, getCachedUserProfile());
      }
    }
    try {
      const res = await authFetch(`${API_BASE}/stories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (isBackendUnavailableStatus(res.status)) {
        markMotherlandServerOffline();
        return serverlessMotherlandEngine.createStoryServerless(data, getCachedUserProfile());
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        markMotherlandServerOffline();
        return serverlessMotherlandEngine.createStoryServerless(data, getCachedUserProfile());
      }
      throw err;
    }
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
    if (!isMotherlandServerAvailable()) return { success: true };
    try {
      const res = await authFetch(`${API_BASE}/stories/${storyId}`, {
        method: 'DELETE',
      });
      if (!res.ok) return { success: true };
      return parseJsonOrThrow(res);
    } catch {
      return { success: true };
    }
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
    const localUploadedShorts = page === 1 ? serverlessInteractionsEngine.getLocalCreatedShorts() : [];
    if (!isAppOnline()) {
      const offline = await getOfflineShorts();
      return { shorts: [...localUploadedShorts, ...offline], page: 1, nextPageToken: null, hasMore: false };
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
    nativeShorts = prioritizeFollowedShorts([...localUploadedShorts, ...nativeShorts]);

    // Exact rotation: YouTube -> Bilibili -> TikTok -> Instagram -> Facebook (+ intermittent MOTHERLAND)
    const combined = interleaveStrictFivePlatforms<ShortVideo>({
      youtube: ytShorts,
      bilibili: bbShorts,
      tiktok: tkShorts,
      instagram: igShorts,
      facebook: fbShorts,
      motherland: nativeShorts,
      getKey: (s) => (isIdInExclusionSet(shortsForbiddenSet, s.id, s.youtubeId) ? '' : s.youtubeId || s.id),
      motherlandInterval: 5,
    });

    if (combined.length > 0) {
      const nonYtShorts = combined.filter((s) => s.source !== 'youtube' && s.videoUrl);
      const shortsSection = getActiveFocusSection() === 'shorts' ? 'shorts' : 'home';
      [
        ...nonYtShorts.filter((s) => s.source === 'bilibili'),
        ...nonYtShorts.filter((s) => s.source !== 'bilibili'),
      ]
        .slice(0, 4)
        .forEach((s) => warmVideoStreamFast(s.videoUrl, shortsSection));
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
      const ready = await probeMotherlandServerQuick(1200);
      if (!ready) {
        return serverlessInteractionsEngine.createShortServerless(data, getCachedUserProfile());
      }
    }
    try {
      const res = await authFetch(`${API_BASE}/videos/shorts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (isBackendUnavailableStatus(res.status)) {
        markMotherlandServerOffline();
        return serverlessInteractionsEngine.createShortServerless(data, getCachedUserProfile());
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        markMotherlandServerOffline();
        return serverlessInteractionsEngine.createShortServerless(data, getCachedUserProfile());
      }
      throw err;
    }
  },

  async getLongVideos(includeWatched = false, signal?: AbortSignal): Promise<{ videos: LongVideo[] }> {
    const localCreatedLong = serverlessInteractionsEngine.getLocalCreatedLongVideos();
    if (!isAppOnline()) {
      const offline = await getOfflineLongVideos();
      return { videos: [...localCreatedLong, ...offline] };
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
      this.getSocialMixedFeed(1, 36, signal, {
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

    let nativeList = filterLongVideoList([
      ...localCreatedLong,
      ...(nativeSettled.status === 'fulfilled' ? nativeSettled.value : []),
    ]);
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

    const combined = interleaveStrictFivePlatforms<LongVideo>({
      youtube: ytList,
      bilibili: bbList,
      tiktok: tkList,
      instagram: igList,
      facebook: fbList,
      motherland: nativeList,
      getKey: (v) => {
        if (!isLongDurationSeconds(v.duration, v.isLive)) return '';
        if (isIdInExclusionSet(crossVideoExclude, v.id, v.youtubeId)) return '';
        return v.youtubeId || v.id;
      },
      motherlandInterval: 5,
    });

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
      const ready = await probeMotherlandServerQuick(1200);
      if (!ready) {
        return serverlessInteractionsEngine.createLongVideoServerless(data, getCachedUserProfile());
      }
    }
    try {
      const res = await authFetch(`${API_BASE}/videos/long`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (isBackendUnavailableStatus(res.status)) {
        markMotherlandServerOffline();
        return serverlessInteractionsEngine.createLongVideoServerless(data, getCachedUserProfile());
      }
      return parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) {
        markMotherlandServerOffline();
        return serverlessInteractionsEngine.createLongVideoServerless(data, getCachedUserProfile());
      }
      throw err;
    }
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

  // Friends & Social Graph (100% Serverless Resilient)
  async getFriendsData(): Promise<{
    friends: UserProfile[];
    suggested: UserProfile[];
    pendingRequests: FriendRequest[];
    sentRequests: FriendRequest[];
    blockedUsers: UserProfile[];
  }> {
    if (!isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.getFriendsDataServerless();
    }
    try {
      const res = await authFetch(`${API_BASE}/friends?seed=${encodeURIComponent(getSessionSeed())}`);
      if (!res.ok) return serverlessInteractionsEngine.getFriendsDataServerless();
      const data = await parseJsonOrThrow<{
        friends: UserProfile[];
        suggested: UserProfile[];
        pendingRequests: FriendRequest[];
        sentRequests: FriendRequest[];
        blockedUsers: UserProfile[];
      }>(res);
      serverlessInteractionsEngine.mirrorFriendsData(data);
      return data;
    } catch {
      return serverlessInteractionsEngine.getFriendsDataServerless();
    }
  },

  async sendFriendRequest(targetUserId: string): Promise<{ success: boolean; request?: any; status?: string }> {
    const localRes = serverlessInteractionsEngine.sendFriendRequestServerless(targetUserId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/friends/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId }),
      });
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async respondFriendRequest(requestId: string, action: 'accept' | 'reject' | 'cancel') {
    const localRes = serverlessInteractionsEngine.respondFriendRequestServerless(requestId, action);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/friends/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, action }),
      });
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async removeFriend(userId: string) {
    const localRes = serverlessInteractionsEngine.removeFriendServerless(userId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/friends/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async toggleFollow(userId: string): Promise<{
    isFollowing: boolean;
    followersCount: number;
    followingCount: number;
    targetFollowersCount: number;
    targetFollowingCount: number;
  }> {
    this.recordRecommendationSignal({ signalType: 'follow', creatorId: userId });
    const fallback = {
      isFollowing: true,
      followersCount: 0,
      followingCount: 1,
      targetFollowersCount: 1,
      targetFollowingCount: 0,
    };
    if (!isMotherlandServerAvailable()) return fallback;
    try {
      const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/follow`, {
        method: 'POST',
      });
      if (!res.ok) return fallback;
      return parseJsonOrThrow(res);
    } catch {
      return fallback;
    }
  },

  async getUserNetwork(userId: string): Promise<{
    friends: UserProfile[];
    supporters: UserProfile[];
    supporting: UserProfile[];
  }> {
    const fallback = () => {
      const f = serverlessInteractionsEngine.getFriendsDataServerless();
      return { friends: f.friends, supporters: [], supporting: [] };
    };
    if (!isMotherlandServerAvailable()) return fallback();
    try {
      const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/network`);
      if (!res.ok) return fallback();
      return parseJsonOrThrow(res);
    } catch {
      return fallback();
    }
  },

  async toggleBlock(userId: string) {
    const localRes = serverlessInteractionsEngine.toggleBlockServerless(userId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/users/${userId}/block`, {
        method: 'POST',
      });
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  // Notifications (100% Serverless Resilient)
  async getNotifications(category?: string): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    if (!isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.getNotificationsServerless(category);
    }
    try {
      const params = new URLSearchParams();
      if (category && category !== 'all') params.set('category', category);
      const res = await authFetch(`${API_BASE}/notifications?${params.toString()}`);
      if (!res.ok) return serverlessInteractionsEngine.getNotificationsServerless(category);
      const data = await res.json();
      if (Array.isArray(data?.notifications)) {
        serverlessInteractionsEngine.mirrorNotifications(data.notifications);
      }
      return data;
    } catch {
      return serverlessInteractionsEngine.getNotificationsServerless(category);
    }
  },

  async markNotificationsRead(id?: string) {
    const localRes = serverlessInteractionsEngine.markNotificationsReadServerless(id);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/notifications/mark-read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async deleteNotification(id: string) {
    const localRes = serverlessInteractionsEngine.deleteNotificationServerless(id);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/notifications/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  // MOTHERLAND WAVE Messaging, Groups, Disappearing Messages, Calls & WebRTC
  async getWebRtcConfig(): Promise<{
    iceServers: { urls: string | string[]; username?: string; credential?: string }[];
    hasTurn: boolean;
  }> {
    const defaultIce = {
      iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
      hasTurn: false,
    };
    if (!isMotherlandServerAvailable()) return defaultIce;
    try {
      const res = await authFetch(`${API_BASE}/webrtc/config`);
      if (!res.ok) return defaultIce;
      return await parseJsonOrThrow(res);
    } catch {
      return defaultIce;
    }
  },

  async getCallHistory(): Promise<{ calls: CallRecord[] }> {
    const localCalls = getLocalCalls();
    if (!isMotherlandServerAvailable()) return localCalls;
    try {
      const res = await authFetch(`${API_BASE}/calls`);
      if (!res.ok) return localCalls;
      return await parseJsonOrThrow(res);
    } catch {
      return localCalls;
    }
  },

  async logCall(payload: {
    callId?: string;
    conversationId?: string;
    callType?: 'audio' | 'video';
    status?: CallRecord['status'];
    durationSeconds?: number;
    calleeIds?: string[];
  }): Promise<{ call: CallRecord }> {
    const localRes = logLocalCall({
      calleeId: payload.calleeIds?.[0] || payload.callId || 'member',
      callType: payload.callType || 'audio',
      status: payload.status || 'ended',
      durationSeconds: payload.durationSeconds,
      conversationId: payload.conversationId,
    });
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/calls/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return localRes;
      return await parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async getConversations(): Promise<{ conversations: Conversation[]; totalUnread?: number }> {
    if (!isMotherlandServerAvailable()) return serverlessInteractionsEngine.getConversationsServerless();
    try {
      const res = await authFetch(`${API_BASE}/messages/conversations`);
      if (!res.ok) return serverlessInteractionsEngine.getConversationsServerless();
      const data = await parseJsonOrThrow<{ conversations: Conversation[]; totalUnread?: number }>(res);
      if (Array.isArray(data?.conversations)) {
        serverlessInteractionsEngine.mirrorConversations(data.conversations);
      }
      return data;
    } catch {
      return serverlessInteractionsEngine.getConversationsServerless();
    }
  },

  async createDirectConversation(targetUserId: string): Promise<{ conversation: Conversation }> {
    if (!isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.createDirectConversationServerless(targetUserId, getCachedUserProfile());
    }
    try {
      const res = await authFetch(`${API_BASE}/messages/direct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId }),
      });
      if (!res.ok) {
        return serverlessInteractionsEngine.createDirectConversationServerless(targetUserId, getCachedUserProfile());
      }
      return parseJsonOrThrow(res);
    } catch {
      return serverlessInteractionsEngine.createDirectConversationServerless(targetUserId, getCachedUserProfile());
    }
  },

  async createGroupConversation(payload: {
    name: string;
    memberIds: string[];
    photo?: string;
  }): Promise<{ conversation: Conversation }> {
    if (!isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.createGroupConversationServerless(payload, getCachedUserProfile());
    }
    try {
      const res = await authFetch(`${API_BASE}/messages/group`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        return serverlessInteractionsEngine.createGroupConversationServerless(payload, getCachedUserProfile());
      }
      return parseJsonOrThrow(res);
    } catch {
      return serverlessInteractionsEngine.createGroupConversationServerless(payload, getCachedUserProfile());
    }
  },

  async respondMessageRequest(
    conversationId: string,
    action: 'accept' | 'decline'
  ): Promise<{ conversation: Conversation }> {
    if (!isMotherlandServerAvailable()) {
      const st = serverlessInteractionsEngine.getMessengerStore();
      const conv = st.conversations.find((c) => c.id === conversationId) || st.conversations[0];
      return { conversation: conv };
    }
    try {
      const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/respond-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      return parseJsonOrThrow(res);
    } catch {
      const st = serverlessInteractionsEngine.getMessengerStore();
      return { conversation: st.conversations.find((c) => c.id === conversationId) || st.conversations[0] };
    }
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
    if (!isMotherlandServerAvailable()) return { success: true };
    try {
      const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/leave`, {
        method: 'POST',
      });
      if (!res.ok) return { success: true };
      return parseJsonOrThrow(res);
    } catch {
      return { success: true };
    }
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
    const st = serverlessInteractionsEngine.getMessengerStore();
    const conv = st.conversations.find((c) => c.id === conversationId);
    if (conv) {
      Object.assign(conv, updates);
      serverlessInteractionsEngine.saveMessengerStore(st);
    }
    if (!isMotherlandServerAvailable() && conv) return { conversation: conv };
    try {
      const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok && conv) return { conversation: conv };
      return parseJsonOrThrow(res);
    } catch {
      if (conv) return { conversation: conv };
      throw new Error('Could not update conversation settings');
    }
  },

  async searchChatMessages(conversationId: string, query: string): Promise<{ messages: ChatMessage[] }> {
    const localSearch = () => {
      const msgs = serverlessInteractionsEngine.getMessagesServerless(conversationId).messages;
      const q = query.trim().toLowerCase();
      return { messages: q ? msgs.filter((m) => String(m.text || '').toLowerCase().includes(q)) : msgs };
    };
    if (!isMotherlandServerAvailable()) return localSearch();
    try {
      const res = await authFetch(
        `${API_BASE}/messages/${encodeURIComponent(conversationId)}/search?q=${encodeURIComponent(query)}`
      );
      if (!res.ok) return localSearch();
      return parseJsonOrThrow(res);
    } catch {
      return localSearch();
    }
  },

  async getConversationMedia(conversationId: string): Promise<{
    items: (ChatAttachment & { messageId: string; senderName: string; createdAt: string })[];
    links: { url: string; messageId: string; senderName: string; createdAt: string }[];
  }> {
    if (!isMotherlandServerAvailable()) return { items: [], links: [] };
    try {
      const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/media`);
      if (!res.ok) return { items: [], links: [] };
      return parseJsonOrThrow(res);
    } catch {
      return { items: [], links: [] };
    }
  },

  async getMessages(
    conversationId: string,
    beforeId?: string,
    limit = 40,
    markRead = true
  ): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
    if (!isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.getMessagesServerless(conversationId);
    }
    try {
      const params = new URLSearchParams({
        limit: String(limit),
        markRead: markRead ? '1' : '0',
      });
      if (beforeId) params.set('beforeId', beforeId);
      const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}?${params.toString()}`);
      if (!res.ok) return serverlessInteractionsEngine.getMessagesServerless(conversationId);
      const data = await parseJsonOrThrow<{ messages: ChatMessage[]; hasMore: boolean }>(res);
      const st = serverlessInteractionsEngine.getMessengerStore();
      if (Array.isArray(data?.messages) && data.messages.length > 0 && !beforeId) {
        st.messagesByConv[conversationId] = data.messages.slice(-150);
        serverlessInteractionsEngine.saveMessengerStore(st);
      }
      return data;
    } catch {
      return serverlessInteractionsEngine.getMessagesServerless(conversationId);
    }
  },

  async markConversationRead(conversationId: string): Promise<{ success: boolean; unreadCount?: number }> {
    if (!isMotherlandServerAvailable()) return { success: true, unreadCount: 0 };
    try {
      const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}/read`, {
        method: 'POST',
      });
      if (!res.ok) return { success: true, unreadCount: 0 };
      return parseJsonOrThrow(res);
    } catch {
      return { success: true, unreadCount: 0 };
    }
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
    if (!isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.sendMessageServerless(
        conversationId,
        text,
        getCachedUserProfile(),
        mediaUrl,
        extra
      );
    }
    try {
      const res = await authFetch(`${API_BASE}/messages/${encodeURIComponent(conversationId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, mediaUrl, ...extra }),
      });
      if (!res.ok) {
        return serverlessInteractionsEngine.sendMessageServerless(
          conversationId,
          text,
          getCachedUserProfile(),
          mediaUrl,
          extra
        );
      }
      return parseJsonOrThrow(res);
    } catch {
      return serverlessInteractionsEngine.sendMessageServerless(
        conversationId,
        text,
        getCachedUserProfile(),
        mediaUrl,
        extra
      );
    }
  },

  async editMessage(conversationId: string, msgId: string, text: string): Promise<{ message: ChatMessage }> {
    const localRes = serverlessInteractionsEngine.editMessageServerless(conversationId, msgId, text);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(
        `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        }
      );
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async deleteMessage(
    conversationId: string,
    msgId: string,
    mode: 'me' | 'everyone' = 'everyone'
  ): Promise<{ success: boolean; message: ChatMessage }> {
    const localRes = serverlessInteractionsEngine.deleteMessageServerless(conversationId, msgId, mode);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(
        `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}?mode=${mode}`,
        { method: 'DELETE' }
      );
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async reactToMessage(
    conversationId: string,
    msgId: string,
    emoji: string
  ): Promise<{ message: ChatMessage }> {
    const uid = getCachedUserProfile()?.id || 'local';
    const localRes = serverlessInteractionsEngine.reactToMessageServerless(conversationId, msgId, emoji, uid);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(
        `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}/react`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emoji }),
        }
      );
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async pinMessage(
    conversationId: string,
    msgId: string
  ): Promise<{ message: ChatMessage; pinnedMessageIds: string[] }> {
    const localRes = serverlessInteractionsEngine.pinMessageServerless(conversationId, msgId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(
        `${API_BASE}/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(msgId)}/pin`,
        { method: 'POST' }
      );
      if (!res.ok) return localRes;
      return parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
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

  // Owner-Only AES-256-GCM Encrypted Lock Vault
  async getOwnerVault(): Promise<{
    lockStatus: {
      lockedFileName: string;
      algorithm: string;
      encryptedOnDisk: boolean;
      initialized: boolean;
      secretCount: number;
      lastUpdatedAt: string | null;
    };
    secrets: Array<{
      keyName: string;
      label: string;
      category: 'api_key' | 'oauth' | 'database' | 'storage' | 'credential' | 'note';
      maskedPreview: string;
      length: number;
      updatedAt: string;
      updatedBy: string;
    }>;
    systemIntegrations: Array<{
      name: string;
      label: string;
      configured: boolean;
      source: string;
    }>;
    databaseDriver: string;
  }> {
    const res = await authFetch(`${API_BASE}/owner/vault`);
    return parseJsonOrThrow(res);
  },

  async saveOwnerVaultSecret(payload: {
    keyName: string;
    value: string;
    label?: string;
    category?: 'api_key' | 'oauth' | 'database' | 'storage' | 'credential' | 'note';
  }) {
    const res = await authFetch(`${API_BASE}/owner/vault/secret`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return parseJsonOrThrow(res);
  },

  async revealOwnerVaultSecret(keyName: string): Promise<{
    keyName: string;
    label: string;
    value: string;
    updatedAt: string;
  }> {
    const res = await authFetch(`${API_BASE}/owner/vault/reveal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyName }),
    });
    return parseJsonOrThrow(res);
  },

  async deleteOwnerVaultSecret(keyName: string): Promise<{ success: boolean }> {
    const res = await authFetch(`${API_BASE}/owner/vault/secret/${encodeURIComponent(keyName)}`, {
      method: 'DELETE',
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
    countries?: Array<{ code: string; name: string; flag: string; count: number }>;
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
    if (isMotherlandServerAvailable()) {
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
    }
    const ytResolved = await directYouTubeService.resolveDeepLinkYouTube(videoId, preferredType);
    if (ytResolved) return ytResolved;
    return { found: false, kind: preferredType === 'short' ? 'short' : 'long' };
  },

  // Games Hub, Custom User-Built 3D Games & LIVE SPY Multiplayer
  async getGamesCatalog(): Promise<{ games: GameCatalogEntry[] }> {
    if (!isMotherlandServerAvailable()) {
      return { games: SERVERLESS_GAMES_CATALOG };
    }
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
    if (!isMotherlandServerAvailable()) return { servers: {} };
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
    if (!isMotherlandServerAvailable()) return { rooms: [] };
    try {
      const qs = new URLSearchParams();
      if (params?.filter) qs.set('filter', params.filter);
      if (params?.gameId) qs.set('gameId', params.gameId);
      if (params?.search) qs.set('search', params.search);
      const res = await authFetch(`${API_BASE}/game-center/rooms?${qs.toString()}`);
      if (!res.ok) return getLocalGameRoomsSummary();
      return res.json();
    } catch {
      return getLocalGameRoomsSummary();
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
    const localRes = createLocalGameRoom(payload, getCachedUserProfile());
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/game-center/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) return localRes;
      return await parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localRes;
      throw err;
    }
  },

  async joinGameCenterRoom(payload: {
    roomId?: string;
    roomCode?: string;
    password?: string;
  }): Promise<{ room: GameRoomFullState }> {
    const localRes = joinLocalGameRoom(payload, getCachedUserProfile());
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/game-center/rooms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) return localRes;
      return await parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localRes;
      throw err;
    }
  },

  async matchmakeGameCenterRoom(payload: {
    gameId: string;
    mode?: string;
  }): Promise<{ room: GameRoomFullState; matchedExisting?: boolean }> {
    const localRes = { ...createLocalGameRoom(payload, getCachedUserProfile()), matchedExisting: false };
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/game-center/rooms/matchmake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) return localRes;
      return await parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localRes;
      throw err;
    }
  },

  async inviteToGameCenterRoom(payload: {
    targetUserId: string;
    roomId: string;
    roomCode?: string;
    roomTitle?: string;
  }): Promise<{ ok: boolean }> {
    if (!isMotherlandServerAvailable()) return { ok: true };
    try {
      const res = await authFetch(`${API_BASE}/game-center/rooms/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { ok: true };
      return await parseJsonOrThrow(res);
    } catch {
      return { ok: true };
    }
  },

  async getVoiceRooms(): Promise<{ rooms: VoiceRoomSummary[] }> {
    if (!isMotherlandServerAvailable()) return getLocalVoiceRoomsSummary();
    try {
      const res = await authFetch(`${API_BASE}/game-center/voice-rooms`);
      if (!res.ok) return getLocalVoiceRoomsSummary();
      return res.json();
    } catch {
      return getLocalVoiceRoomsSummary();
    }
  },

  async createVoiceRoom(payload: {
    title: string;
    topic?: string;
    coverTheme?: VoiceRoomSummary['coverTheme'];
    isPrivate?: boolean;
    password?: string;
  }): Promise<{ room: VoiceRoomFullState }> {
    const localRes = createLocalVoiceRoom(payload, getCachedUserProfile());
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/game-center/voice-rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) return localRes;
      return await parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localRes;
      throw err;
    }
  },

  async joinVoiceRoom(payload: {
    roomId?: string;
    roomCode?: string;
    password?: string;
  }): Promise<{ room: VoiceRoomFullState }> {
    const localRes = joinLocalVoiceRoom(payload, getCachedUserProfile());
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/game-center/voice-rooms/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (isBackendUnavailableStatus(res.status)) return localRes;
      return await parseJsonOrThrow(res);
    } catch (err) {
      if (isBackendUnavailableError(err)) return localRes;
      throw err;
    }
  },

  async deleteVoiceRoom(roomId: string): Promise<{ ok: boolean }> {
    if (!isMotherlandServerAvailable()) return { ok: true };
    try {
      const res = await authFetch(`${API_BASE}/game-center/voice-rooms/${encodeURIComponent(roomId)}`, {
        method: 'DELETE',
      });
      if (isBackendUnavailableStatus(res.status)) return { ok: true };
      return await parseJsonOrThrow(res);
    } catch {
      return { ok: true };
    }
  },

  async inviteToVoiceRoom(payload: {
    targetUserId: string;
    roomId: string;
    roomCode?: string;
    roomTitle?: string;
  }): Promise<{ ok: boolean }> {
    if (!isMotherlandServerAvailable()) return { ok: true };
    try {
      const res = await authFetch(`${API_BASE}/game-center/voice-rooms/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { ok: true };
      return await parseJsonOrThrow(res);
    } catch {
      return { ok: true };
    }
  },

  async getExplorePlayers(params?: {
    q?: string;
    status?: string;
    gender?: string;
  }): Promise<{ players: ExplorePlayerCard[]; onlineCount: number }> {
    if (!isMotherlandServerAvailable()) return { players: [], onlineCount: 0 };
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
    const localProfile = getLocalExploreProfile();
    if (!isMotherlandServerAvailable()) return localProfile;
    try {
      const res = await authFetch(`${API_BASE}/game-center/explore/profile`);
      if (!res.ok) return localProfile;
      return await parseJsonOrThrow(res);
    } catch {
      return localProfile;
    }
  },

  async updateExploreProfile(
    updates: Partial<ExploreProfileSettings>
  ): Promise<{ profile: ExploreProfileSettings }> {
    const localRes = updateLocalExploreProfile(updates);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/game-center/explore/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) return localRes;
      return await parseJsonOrThrow(res);
    } catch {
      return localRes;
    }
  },

  async getVideoInteractions(ids: string[]): Promise<{
    interactions: Record<
      string,
      { liked: boolean; likes: number; saved: boolean; comments: number }
    >;
  }> {
    const cleaned = Array.from(new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))).slice(0, 60);
    if (cleaned.length === 0) return { interactions: {} };
    if (!isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.getVideoInteractionsServerless(cleaned);
    }
    try {
      const res = await authFetch(
        `${API_BASE}/videos/interactions?ids=${encodeURIComponent(cleaned.join(','))}`
      );
      if (!res.ok) return serverlessInteractionsEngine.getVideoInteractionsServerless(cleaned);
      const data = await res.json();
      if (data?.interactions && typeof data.interactions === 'object') {
        serverlessInteractionsEngine.mirrorVideoInteractions(data.interactions);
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
      serverlessInteractionsEngine.mirrorVideoInteractions(interactions);
      return { interactions };
    } catch {
      return serverlessInteractionsEngine.getVideoInteractionsServerless(cleaned);
    }
  },

  async getFollowedCreators(): Promise<{ creators: FollowedCreatorRecord[] }> {
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return serverlessInteractionsEngine.getFollowedCreatorsServerless();
    }
    try {
      const res = await authFetch(`${API_BASE}/creators/following`);
      if (!res.ok) return serverlessInteractionsEngine.getFollowedCreatorsServerless();
      const data = (await res.json()) as { creators?: FollowedCreatorRecord[] };
      const creators = Array.isArray(data?.creators) ? data.creators : [];
      setFollowedCreatorsForFeed(creators);
      serverlessInteractionsEngine.mirrorFollowedCreators(creators);
      return { creators };
    } catch {
      return serverlessInteractionsEngine.getFollowedCreatorsServerless();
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
    const localRes = serverlessInteractionsEngine.toggleFollowCreatorServerless(creator);
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return localRes;
    }
    try {
      const res = await authFetch(`${API_BASE}/creators/follow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(creator),
      });
      if (isBackendUnavailableStatus(res.status)) return localRes;
      const data = await parseJsonOrThrow<{
        isFollowing: boolean;
        creators: FollowedCreatorRecord[];
      }>(res);
      if (Array.isArray(data?.creators)) {
        setFollowedCreatorsForFeed(data.creators);
        serverlessInteractionsEngine.mirrorFollowedCreators(data.creators);
      }
      return data;
    } catch {
      return localRes;
    }
  },

  async followCreatorByLink(url: string): Promise<{
    alreadyFollowing: boolean;
    isFollowing?: boolean;
    creator: FollowedCreatorRecord;
    creators: FollowedCreatorRecord[];
  }> {
    const res = await authFetch(`${API_BASE}/creators/follow-by-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await parseJsonOrThrow<{
      alreadyFollowing: boolean;
      isFollowing?: boolean;
      creator: FollowedCreatorRecord;
      creators: FollowedCreatorRecord[];
    }>(res);
    if (Array.isArray(data?.creators)) {
      setFollowedCreatorsForFeed(data.creators);
      serverlessInteractionsEngine.mirrorFollowedCreators(data.creators);
    }
    return data;
  },

  async getFollowedCreatorsNewVideos(excludeIds: string[] = []): Promise<{ posts: Post[] }> {
    if (!getStoredAuthToken() || !isMotherlandServerAvailable()) {
      return { posts: [] };
    }
    try {
      const headers: Record<string, string> = {};
      if (excludeIds.length > 0) {
        const csv = capHeaderCsv(excludeIds.slice(0, 80).join(','), 1200);
        if (csv) headers['x-exclude-ids'] = csv;
      }
      const res = await authFetch(`${API_BASE}/creators/new-videos`, {
        headers,
        timeoutMs: 4500,
      });
      if (!res.ok) return { posts: [] };
      const data = await res.json();
      return { posts: Array.isArray(data?.posts) ? data.posts : [] };
    } catch {
      return { posts: [] };
    }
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

    if (isMotherlandServerAvailable()) {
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
          const data = await res.json();
          const ck = `${params.category || 'all'}:${params.country || 'all'}:${(params.q || '').trim()}:${params.page || 1}`;
          serverlessBooksEngine.mirrorCatalog(ck, data?.items || []);
          return data;
        }
        if (isBackendUnavailableStatus(res.status)) markMotherlandServerOffline();
      } catch (err) {
        if (isBackendUnavailableError(err)) markMotherlandServerOffline();
      }
    }

    return serverlessBooksEngine.getBooksCatalogServerless(params);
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

    if (isMotherlandServerAvailable()) {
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
          const content = await res.json();
          const ck = `${params.source}:${params.id}:${params.chapterTitle || ''}:${params.chapterOffset || 0}`;
          serverlessBooksEngine.mirrorReader(ck, content);
          return content;
        }
        if (isBackendUnavailableStatus(res.status)) markMotherlandServerOffline();
      } catch (err) {
        if (isBackendUnavailableError(err)) markMotherlandServerOffline();
      }
    }

    return serverlessBooksEngine.getBookReaderServerless(params);
  },

  async getQuranSurahs(): Promise<{ surahs: QuranSurahMeta[] }> {
    if (isMotherlandServerAvailable()) {
      try {
        const res = await fetch(`${API_BASE}/quran/surahs`, { credentials: 'include' });
        if (res.ok) {
          markMotherlandServerOnline();
          const data = await res.json();
          if (Array.isArray(data?.surahs)) {
            serverlessQuranEngine.mirrorSurahs(data.surahs);
          }
          return data;
        }
        if (isBackendUnavailableStatus(res.status)) markMotherlandServerOffline();
      } catch (err) {
        if (isBackendUnavailableError(err)) markMotherlandServerOffline();
      }
    }
    return serverlessQuranEngine.getSurahsServerless();
  },

  async getQuranSurah(surahNumber: number): Promise<QuranSurahData | null> {
    const num = Math.min(114, Math.max(1, Math.floor(surahNumber || 1)));
    if (isMotherlandServerAvailable()) {
      try {
        const res = await fetch(`${API_BASE}/quran/surah/${num}`, { credentials: 'include' });
        if (res.ok) {
          markMotherlandServerOnline();
          const data = await res.json();
          if (data?.ayahs?.length) {
            serverlessQuranEngine.mirrorSurahContent(num, data);
          }
          return data;
        }
        if (isBackendUnavailableStatus(res.status)) markMotherlandServerOffline();
      } catch (err) {
        if (isBackendUnavailableError(err)) markMotherlandServerOffline();
      }
    }
    return serverlessQuranEngine.getSurahServerless(num);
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
    if (!isMotherlandServerAvailable()) return null;
    const maxAttempts = options.mode === 'quran-male-bn' ? 3 : 2;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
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
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 180));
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
    mode?: MovieHouseMode;
  }): Promise<{ items: MovieCatalogItem[]; suggestions: MovieCatalogItem[]; page: number; hasMore: boolean }> {
    const qs = new URLSearchParams();
    if (params.region) qs.set('region', params.region);
    if (params.type) qs.set('type', params.type);
    if (params.genre) qs.set('genre', params.genre);
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', String(params.page));
    qs.set('mode', 'cinema');

    if (isMotherlandServerAvailable()) {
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
          const data = await res.json();
          serverlessMovieHouseEngine.mirrorCatalog({ ...params, mode: 'cinema' }, data);
          return data;
        }
        if (isBackendUnavailableStatus(res.status)) markMotherlandServerOffline();
      } catch (err) {
        if (isBackendUnavailableError(err)) markMotherlandServerOffline();
      }
    }
    return serverlessMovieHouseEngine.getCatalogServerless({ ...params, mode: 'cinema' });
  },

  async getMovieDetail(params: {
    id: string;
    title: string;
    source?: MovieCatalogItem['source'];
    region?: Exclude<MovieRegion, 'all' | 'kolkata_bn' | 'hindi_dub'>;
    genre?: Exclude<MovieGenre, 'all'>;
    contentType?: 'movie' | 'drama' | 'series' | 'anime';
    channelTitle?: string;
    thumbnailUrl?: string;
    youtubeId?: string;
    embedUrl?: string;
    videoUrl?: string;
    imdbId?: string;
    tmdbId?: number;
    mode?: MovieHouseMode;
  }): Promise<MovieDetailResult> {
    const mode: MovieHouseMode = 'cinema';
    const cacheKey = `${mode}:${params.source || ''}:${params.id}:${params.imdbId || ''}`;
    const existing = movieDetailPromiseCache.get(cacheKey);
    if (existing && Date.now() < existing.expiresAt) {
      return existing.promise;
    }

    const qs = new URLSearchParams();
    qs.set('id', params.id);
    qs.set('title', params.title);
    qs.set('mode', mode);
    if (params.source && params.source !== 'youtube') qs.set('source', params.source);
    if (params.region) qs.set('region', params.region);
    if (params.genre) qs.set('genre', params.genre);
    if (params.contentType) qs.set('contentType', params.contentType);
    if (params.channelTitle) qs.set('channelTitle', params.channelTitle);
    if (params.thumbnailUrl) qs.set('thumbnailUrl', params.thumbnailUrl);
    if (params.embedUrl) qs.set('embedUrl', params.embedUrl);
    if (params.videoUrl) qs.set('videoUrl', params.videoUrl);
    if (params.imdbId) qs.set('imdbId', params.imdbId);
    if (params.tmdbId) qs.set('tmdbId', String(params.tmdbId));

    const promise = (async (): Promise<MovieDetailResult> => {
      if (isMotherlandServerAvailable()) {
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
            const detail = await res.json();
            serverlessMovieHouseEngine.mirrorDetail(params.id, detail);
            return detail;
          }
          if (isBackendUnavailableStatus(res.status)) markMotherlandServerOffline();
        } catch (err) {
          if (isBackendUnavailableError(err)) markMotherlandServerOffline();
        }
      }
      movieDetailPromiseCache.delete(cacheKey);
      return serverlessMovieHouseEngine.getDetailServerless({
        id: params.id,
        title: params.title,
        imdbId: params.imdbId,
        tmdbId: params.tmdbId,
        contentType: params.contentType,
        source: params.source,
        mode,
      });
    })();

    movieDetailPromiseCache.set(cacheKey, {
      promise,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return promise;
  },

  async resolveMovieStream(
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
    const cleanSource = String(source || 'cinema').trim().toLowerCase();
    const cleanId = String(id || '').trim();
    if (!cleanSource || (!cleanId && !meta?.title)) return null;
    if (
      cleanSource !== 'cinema' &&
      cleanSource !== 'archive' &&
      cleanSource !== 'dailymotion' &&
      cleanSource !== 'rutube' &&
      cleanSource !== 'peertube' &&
      cleanSource !== 'odysee' &&
      cleanSource !== 'bilibili'
    ) {
      return null;
    }

    const cleanLang = String(meta?.lang || '').trim().toLowerCase();
    const cacheKey = `${cleanSource}:${cleanId}:s${meta?.season || 0}:e${meta?.episode || 0}:${cleanLang}:${(meta?.title || '').toLowerCase()}`;
    const existing = movieStreamPromiseCache.get(cacheKey);
    if (existing && Date.now() < existing.expiresAt) {
      return existing.promise;
    }

    const qs = new URLSearchParams({ source: cleanSource, id: cleanId });
    if (embedUrl) qs.set('embedUrl', embedUrl);
    if (meta?.title) qs.set('title', meta.title);
    if (meta?.year) qs.set('year', meta.year);
    if (meta?.region) qs.set('region', meta.region);
    if (meta?.contentType) qs.set('contentType', meta.contentType);
    if (meta?.season) qs.set('season', String(meta.season));
    if (meta?.episode) qs.set('episode', String(meta.episode));
    if (meta?.lang) qs.set('lang', meta.lang);

    const promise = (async () => {
      if (isMotherlandServerAvailable()) {
        try {
          const controller = new AbortController();
          const t = window.setTimeout(() => controller.abort(), cleanSource === 'cinema' ? 9500 : 4500);
          const res = await fetch(`${API_BASE}/movies/resolve-stream?${qs.toString()}`, {
            credentials: 'include',
            signal: controller.signal,
          });
          window.clearTimeout(t);
          if (res.ok) {
            return await res.json();
          }
          if (isBackendUnavailableStatus(res.status)) markMotherlandServerOffline();
        } catch (err) {
          if (isBackendUnavailableError(err)) markMotherlandServerOffline();
        }
      }
      const fallbackStream = await serverlessMovieHouseEngine.resolveStreamServerless(cleanSource, cleanId, embedUrl, meta);
      if (!fallbackStream) movieStreamPromiseCache.delete(cacheKey);
      return fallbackStream;
    })();

    movieStreamPromiseCache.set(cacheKey, {
      promise,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return promise;
  },

  async getMovieInteractions(movieId: string): Promise<{
    likes: number;
    reaction: ReactionType | null;
    isLiked: boolean;
    isSaved: boolean;
    commentsCount: number;
    comments: PostComment[];
  }> {
    const localState = getLocalMovieInteractions(movieId);
    if (!isMotherlandServerAvailable()) {
      return localState;
    }
    try {
      const res = await authFetch(`${API_BASE}/movies/${encodeURIComponent(movieId)}/interactions`);
      if (!res.ok) {
        return localState;
      }
      return await res.json();
    } catch {
      return localState;
    }
  },

  async reactToMovie(
    movieId: string,
    reaction: ReactionType = 'like'
  ): Promise<{ likes: number; isLiked: boolean; reaction: ReactionType | null }> {
    const localRes = reactToLocalMovie(movieId, reaction);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/movies/${encodeURIComponent(movieId)}/react`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reaction }),
      });
      if (!res.ok) return localRes;
      return await parseJsonOrThrow<{ likes: number; isLiked: boolean; reaction: ReactionType | null }>(res);
    } catch {
      return localRes;
    }
  },

  async toggleSaveMovie(movieId: string): Promise<{ isSaved: boolean }> {
    const localRes = toggleSaveLocalMovie(movieId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/movies/${encodeURIComponent(movieId)}/save`, {
        method: 'POST',
      });
      if (!res.ok) return localRes;
      return await parseJsonOrThrow<{ isSaved: boolean }>(res);
    } catch {
      return localRes;
    }
  },

  async addMovieComment(
    movieId: string,
    text: string,
    parentId?: string
  ): Promise<{ comment: PostComment; totalComments: number }> {
    const localRes = addLocalMovieComment(movieId, text, getCachedUserProfile(), parentId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(`${API_BASE}/movies/${encodeURIComponent(movieId)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, ...(parentId ? { parentId } : {}) }),
      });
      if (!res.ok) return localRes;
      return await parseJsonOrThrow<{ comment: PostComment; totalComments: number }>(res);
    } catch {
      return localRes;
    }
  },

  async likeMovieComment(
    movieId: string,
    commentId: string
  ): Promise<{ isLiked: boolean; likesCount: number; comment: PostComment }> {
    const localRes = likeLocalMovieComment(movieId, commentId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(
        `${API_BASE}/movies/${encodeURIComponent(movieId)}/comments/${encodeURIComponent(commentId)}/like`,
        {
          method: 'POST',
        }
      );
      if (!res.ok) return localRes;
      return await parseJsonOrThrow<{ isLiked: boolean; likesCount: number; comment: PostComment }>(res);
    } catch {
      return localRes;
    }
  },

  async deleteMovieComment(
    movieId: string,
    commentId: string
  ): Promise<{ success: boolean; totalComments: number }> {
    const localRes = deleteLocalMovieComment(movieId, commentId);
    if (!isMotherlandServerAvailable()) return localRes;
    try {
      const res = await authFetch(
        `${API_BASE}/movies/${encodeURIComponent(movieId)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: 'DELETE',
        }
      );
      if (!res.ok) return localRes;
      return await parseJsonOrThrow<{ success: boolean; totalComments: number }>(res);
    } catch {
      return localRes;
    }
  },

  // Country-safe Non-PII User Statistics Summary
  async getUsersSummary(): Promise<{
    totalUsers: number;
    detectedCountry: string;
    countries: Array<{ code: string; name: string; flag: string; count: number }>;
  }> {
    const buildLocalFallback = () => {
      const detected = detectClientCountryCode() || getStoredUserCountry();
      const local = serverlessAuthProcessor.getLocalNonOwnerUsersSummary();
      return {
        totalUsers: local.totalUsers,
        detectedCountry: detected,
        countries: local.countries.map((c) => {
          const opt = getCountryOption(c.code);
          return {
            code: opt.code,
            name: opt.name,
            flag: opt.flag,
            count: c.count,
          };
        }),
      };
    };

    if (!isMotherlandServerAvailable()) {
      return buildLocalFallback();
    }
    try {
      const res = await authFetch(`${API_BASE}/stats/users-summary`, { timeoutMs: 4000 });
      if (!res.ok) return buildLocalFallback();
      const data = await parseJsonOrThrow<{
        totalUsers: number;
        detectedCountry?: string;
        countries?: Array<{ code: string; name: string; flag: string; count: number }>;
      }>(res);
      return {
        totalUsers: Math.max(0, Number(data?.totalUsers || 0)),
        detectedCountry: data?.detectedCountry || detectClientCountryCode() || getStoredUserCountry(),
        countries: Array.isArray(data?.countries) ? data.countries : [],
      };
    } catch {
      return buildLocalFallback();
    }
  },

  // Worldwide HTML5/WebGL Games Discovery + Quality-First Search
  async searchGlobalGames(query: string, category?: string): Promise<ExternalGameEntry[]> {
    const cleanQ = String(query || '').trim();
    const cleanCat = String(category || 'all').trim();

    if (isMotherlandServerAvailable()) {
      try {
        const qs = new URLSearchParams();
        if (cleanQ) qs.set('q', cleanQ);
        if (cleanCat && cleanCat !== 'all') qs.set('category', cleanCat);
        const res = await authFetch(`${API_BASE}/games/search?${qs.toString()}`, { timeoutMs: 5000 });
        if (res.ok) {
          const data = await parseJsonOrThrow<{ items?: ExternalGameEntry[] }>(res);
          if (Array.isArray(data?.items) && data.items.length > 0) {
            return data.items;
          }
        }
      } catch {
        // Fall through smoothly to direct GamePix CORS + curated catalog
      }
    }

    const qLower = cleanQ.toLowerCase();
    const words = qLower.split(/\s+/).filter(Boolean);
    const localMatches = EXTERNAL_GAMES_CATALOG.filter((g) => {
      if (!qLower) return true;
      const hay = `${g.title} ${g.genreLabel} ${g.description} ${g.tags.join(' ')} ${g.creator}`.toLowerCase();
      return hay.includes(qLower) || (words.length > 0 && words.every((w) => hay.includes(w)));
    });

    const remotePool: ExternalGameEntry[] = [];
    try {
      const pages = [1, 2];
      const settled = await Promise.allSettled(
        pages.map(async (page) => {
          const r = await fetch(
            `https://feeds.gamepix.com/v2/json?sid=1&pagination=96&page=${page}&order=quality`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (!r.ok) return [];
          const json: any = await r.json().catch(() => null);
          return Array.isArray(json?.items) ? json.items : [];
        })
      );
      const seenUrl = new Set(localMatches.map((g) => g.playUrl));
      for (const s of settled) {
        if (s.status !== 'fulfilled') continue;
        for (const item of s.value) {
          const playUrl = String(item?.url || '').trim();
          const thumb = String(item?.banner_image || item?.image || '').trim();
          const title = String(item?.title || '').trim();
          if (!playUrl || !thumb || !title || seenUrl.has(playUrl)) continue;
          const desc = String(item?.description || '').replace(/\s+/g, ' ').trim();
          const catRaw = String(item?.category || '').toLowerCase();
          const hay = `${title} ${catRaw} ${desc}`.toLowerCase();
          if (qLower && !hay.includes(qLower) && !(words.length > 0 && words.every((w) => hay.includes(w)))) {
            continue;
          }
          seenUrl.add(playUrl);
          const mappedCat: ExternalGameCategory = /royale|battleground/.test(hay)
            ? 'battle_royale'
            : /multiplayer/.test(catRaw)
              ? 'multiplayer'
              : /board|card|chess|ludo|carrom/.test(hay)
                ? 'ludo_board'
                : /racing|car|drift|moto/.test(hay)
                  ? 'racing'
                  : /sport|soccer|football|cricket|basketball/.test(hay)
                    ? 'sports'
                    : /shooter|fps|sniper|gun|tank|combat/.test(hay)
                      ? 'shooter_battle'
                      : 'action_3d';
          const qScore = Math.max(0.55, Math.min(0.99, Number(item?.quality_score || 0.78)));
          const players = Math.max(1200, Math.round(qScore * 6400));
          remotePool.push({
            id: `ext_global_${String(item?.id || title.replace(/\W+/g, '_'))}`,
            title,
            creator: 'GamePix Global',
            category: mappedCat,
            genreLabel: `${catRaw ? catRaw.charAt(0).toUpperCase() + catRaw.slice(1) : 'Global'} · Playable`,
            description: desc || `Play ${title} directly inside MOTHERLAND Games.`,
            playUrl,
            thumbnail: thumb,
            isMultiplayer: /multiplayer|2 player|online|battle|pvp/i.test(hay),
            ratingPct: Math.min(98, Math.max(76, Math.round(qScore * 99))),
            activePlayersLabel: `${(players / 1000).toFixed(1)}K`,
            activePlayersSort: players,
            rankScore: Math.round(qScore * 95),
            tags: [catRaw, 'global', 'online'].filter(Boolean),
            orientation: item?.orientation === 'portrait' ? 'portrait' : 'landscape',
          });
        }
      }
    } catch {
      // keep local matches
    }

    return [...localMatches, ...remotePool]
      .sort(
        (a, b) =>
          b.rankScore - a.rankScore ||
          b.ratingPct - a.ratingPct ||
          b.activePlayersSort - a.activePlayersSort
      )
      .slice(0, 72);
  },
};
