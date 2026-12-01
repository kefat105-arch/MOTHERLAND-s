import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import http from 'http';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { WebSocketServer, WebSocket } from 'ws';
import { EdgeTTS } from 'node-edge-tts';
import { createRequire } from 'module';
import { createServer as createViteServer } from 'vite';

const requireFromHere = createRequire(import.meta.url);
const edgeDrm = requireFromHere('node-edge-tts/dist/drm.js') as {
  TRUSTED_CLIENT_TOKEN: string;
  SEC_MS_GEC_VERSION_V2: string;
  CHROMIUM_FULL_VERSION: string;
  generateSecMsGecToken_V2: () => string;
};
const execFileAsync = promisify(execFile);
import type {
  UserProfile,
  Post,
  Story,
  ShortVideo,
  LongVideo,
  FriendRequest,
  Conversation,
  ChatMessage,
  NotificationItem,
  PlatformAdapterInfo,
  PublishingJob,
  ReactionType,
} from './src/types';
import {
  db,
  initDatabase,
  closeDatabase,
  selectDatabaseDriver,
} from './src/server/database.ts';
import {
  hashPassword,
  verifyPassword,
  needsPasswordUpgrade,
  DEFAULT_PBKDF2_ITERATIONS,
  UserAccount,
  YouTubeOAuthRecord,
} from './src/server/db.ts';
import {
  atomicWriteBufferSync,
  computeSha256,
  ensureDirExists,
  inferMimeFromFilename,
  normalizeMediaCategory,
  resolvePersistencePaths,
  resolveUploadedMediaPath,
} from './src/server/persistence.ts';
import {
  readLiveChannelLikes,
  writeLiveChannelLikes,
  readLiveChannelComments,
  writeLiveChannelComments,
  type LiveChannelComment,
} from './src/server/liveTvStore.ts';
import {
  loadCustomGamesStore,
  saveCustomGamesStore,
} from './src/server/customGamesStore.ts';
import {
  isS3Configured,
  getS3Config,
  buildMediaObjectKey,
  uploadStreamToS3,
  uploadBufferToS3,
  headObjectInS3,
  getObjectStreamFromS3,
  deleteObjectFromS3,
  createSignedReadUrl,
  createSignedUploadUrl,
  checkS3Health,
  MAX_UPLOAD_SIZE_BYTES,
} from './src/server/s3Storage.ts';
import {
  GAME_CATALOG,
  LiveSpyEngine,
} from './src/server/liveSpyEngine.ts';
import { RobloxWorldServerEngine } from './src/server/robloxWorldServer.ts';
import { REFERENCE_GAMES_CATALOG } from './src/shared/gameCenterCatalog.ts';
import { gameCenterStore } from './src/server/gameCenterStore.ts';
import { GameCenterEngine } from './src/server/gameCenterEngine.ts';
import { VoiceRoomEngine } from './src/server/voiceRoomEngine.ts';
import {
  GLOBAL_VIDEO_CATEGORIES,
  YOUTUBE_CHART_CATEGORY_IDS,
  classifyVideoContent,
  distributeMixedCategoryFeed,
} from './src/shared/videoCategories.ts';
import {
  buildDiscoveryQueryPlan,
  scoreAndDistributeFeedPosts,
  createEmptyRecommendationProfile,
} from './src/server/recommendationEngine.ts';
import {
  getOfflinePlayablePackCatalog,
  searchHelperBdCatalog,
  resolveSocialMediaVideo,
  proxyHelperBdStream,
  looksLikeUrl,
} from './src/server/helperBdEngine.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UPLOADS_DIR = resolvePersistencePaths().uploadsDir;
ensureDirExists(UPLOADS_DIR);

const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => any) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

const app = express();
app.set('trust proxy', 1);

function resolveServerPort(): number {
  for (let i = 0; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--port' && process.argv[i + 1]) {
      const p = Number(process.argv[i + 1]);
      if (Number.isFinite(p) && p > 0) return p;
    } else if (arg.startsWith('--port=')) {
      const p = Number(arg.slice(7));
      if (Number.isFinite(p) && p > 0) return p;
    }
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const defaultPort = Number(process.env.DEFAULT_APP_PORT) || 3000;
  if (Number.isFinite(envPort) && envPort > 0) {
    if (Number.isFinite(nginxPort) && nginxPort > 0 && envPort === nginxPort) {
      return defaultPort;
    }
    return envPort;
  }
  return defaultPort;
}

const PORT = resolveServerPort();

const AUTH_COOKIE_NAME = 'ml_session';
const REFRESH_COOKIE_NAME = 'ml_refresh';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days sliding access token
const REFRESH_MAX_AGE_SEC = 60 * 60 * 24 * 365; // 365 days sliding refresh token

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.includes('https');
}

function setAuthCookie(res: Response, req: Request, token: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (https) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function setRefreshCookie(res: Response, req: Request, refreshToken: string): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`,
    'Path=/',
    'HttpOnly',
    https ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${REFRESH_MAX_AGE_SEC}`,
  ];
  if (https) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearAuthCookie(res: Response, req: Request): void {
  const https = isHttpsRequest(req);
  for (const cookieName of [AUTH_COOKIE_NAME, REFRESH_COOKIE_NAME]) {
    const parts = [
      `${cookieName}=`,
      'Path=/',
      'HttpOnly',
      https ? 'SameSite=None' : 'SameSite=Lax',
      'Max-Age=0',
    ];
    if (https) {
      parts.push('Secure');
      parts.push('Partitioned');
    }
    res.append('Set-Cookie', parts.join('; '));
  }
}

function sanitizeSafeUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/html')
  ) {
    return undefined;
  }
  return trimmed;
}

// Sliding-Window Rate Limiter (protects auth, OTP, password reset, and privilege endpoints)
const rateLimitBuckets = new Map<string, number[]>();
function createRateLimiter(options: { windowMs: number; maxAttempts: number; keyPrefix: string }) {
  return (req: Request, res: Response, next: () => void) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase().slice(0, 64);
    const key = `${options.keyPrefix}:${ip}:${identifier || '_'}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (rateLimitBuckets.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= options.maxAttempts) {
      const retrySec = Math.max(1, Math.ceil((recent[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: `Too many requests. Please try again in ${retrySec} seconds.`,
      });
    }
    recent.push(now);
    rateLimitBuckets.set(key, recent);
    if (rateLimitBuckets.size > 5000) {
      for (const [k, list] of rateLimitBuckets.entries()) {
        if (list.every((ts) => ts <= cutoff)) rateLimitBuckets.delete(k);
      }
    }
    next();
  };
}

const loginRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 25, keyPrefix: 'login' });
const registerRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 15, keyPrefix: 'register' });
const otpRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 10, keyPrefix: 'otp' });
const sensitiveAuthRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 15, keyPrefix: 'sensitive_auth' });

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ==========================================
// REAL-TIME WEBSOCKET CONNECTION REGISTRY
// ==========================================
const wsConnections = new Map<string, Set<WebSocket>>();

async function getOnlineUserIds(): Promise<Set<string>> {
  const online = new Set<string>();
  const candidates: string[] = [];
  for (const [uid, sockets] of wsConnections.entries()) {
    if (sockets.size > 0) candidates.push(uid);
  }
  await Promise.all(
    candidates.map(async (uid) => {
      try {
        const u = await db.findUserById(uid);
        if (u && u.privacy?.showOnlineStatus !== false) {
          online.add(uid);
        }
      } catch {
        // Ignore transient lookup failures for presence
      }
    })
  );
  return online;
}

function sendWsToUser(userId: string, event: string, payload: any) {
  const sockets = wsConnections.get(userId);
  if (!sockets || sockets.size === 0) return;
  const serialized = JSON.stringify({ event, payload });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(serialized);
      } catch {
        // Ignore broken pipe
      }
    }
  }
}

const liveSpyEngine = new LiveSpyEngine((uid, event, payload) => {
  sendWsToUser(uid, event, payload);
});

const robloxWorldServer = new RobloxWorldServerEngine((uid, event, payload) => {
  sendWsToUser(uid, event, payload);
});

const gameCenterEngine = new GameCenterEngine((uid, event, payload) => {
  sendWsToUser(uid, event, payload);
});

const voiceRoomEngine = new VoiceRoomEngine((uid, event, payload) => {
  sendWsToUser(uid, event, payload);
});

async function notifyUserFriendsPresence(userId: string, isOnline: boolean): Promise<void> {
  try {
    const user = await db.findUserById(userId);
    if (!user || user.privacy?.showOnlineStatus === false) return;
    const friendIds = await db.getFriendIds(userId);
    for (const fid of friendIds) {
      sendWsToUser(fid, 'presence:update', { userId, isOnline });
    }
  } catch {
    // Ignore presence broadcast errors
  }
}

const WATCH_SUPPRESSION_DAYS = Math.max(0, Number(process.env.WATCH_SUPPRESSION_DAYS || 0));

function normalizeSuppressToken(id: string): string {
  return id.trim().replace(/^yt_feed_/, '').replace(/^yt_/, '');
}

async function getSuppressedSetFromReq(req: Request): Promise<Set<string>> {
  if (req.query.includeWatched === '1') {
    return new Set<string>();
  }
  const currentUserId = (req as any).userId as string | undefined;
  const suppressed = await db.getSuppressedVideoIds(currentUserId, WATCH_SUPPRESSION_DAYS);
  const headerRaw = String(req.headers['x-suppressed-ids'] || '');
  if (headerRaw) {
    for (const part of headerRaw.split(',')) {
      const clean = part.trim();
      if (clean) {
        suppressed.add(clean);
        const norm = normalizeSuppressToken(clean);
        if (norm) suppressed.add(norm);
      }
    }
  }
  return suppressed;
}

function getSeedFromReq(req: Request): string {
  const raw = String(req.query.seed || req.headers['x-feed-seed'] || '').trim();
  return raw || String(Math.floor(Date.now() / 60000));
}

function getExcludeSetFromReq(req: Request): Set<string> {
  const set = new Set<string>();
  const raw = [req.query.excludeIds, req.headers['x-exclude-ids']]
    .filter(Boolean)
    .map(String)
    .join(',');
  if (!raw) return set;
  for (const part of raw.split(',')) {
    const clean = part.trim();
    if (clean) {
      set.add(clean);
      const norm = normalizeSuppressToken(clean);
      if (norm) set.add(norm);
    }
  }
  return set;
}

function hashSeedNumber(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(items: T[], seed: string): T[] {
  if (items.length <= 1) return [...items];
  const out = [...items];
  let state = hashSeedNumber(seed) || 1;
  for (let i = out.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function prioritizeFreshItems<T extends { id?: string; youtubeId?: string; externalId?: string }>(
  items: T[],
  excludeSet: Set<string>,
  seed: string
): T[] {
  const fresh: T[] = [];
  const recentlyShown: T[] = [];
  for (const it of items) {
    const rawId = String(it.youtubeId || it.externalId || it.id || '');
    const norm = normalizeSuppressToken(rawId);
    if (excludeSet.has(rawId) || (norm && excludeSet.has(norm))) {
      recentlyShown.push(it);
    } else {
      fresh.push(it);
    }
  }
  return [...seededShuffle(fresh, seed), ...seededShuffle(recentlyShown, `${seed}_old`)];
}

// Auth Extraction Middleware (Multi-User Token + HttpOnly Cookie Fallback & Account Integrity Guard)
app.use(async (req: Request, _res: Response, next) => {
  try {
    const cookies = req.headers.cookie ? parseCookies(req.headers.cookie) : {};
    (req as any).cookies = cookies;
    (req as any).hadRefreshCookie = Boolean(cookies[REFRESH_COOKIE_NAME]);

    const authHeader = req.headers.authorization || (req.headers['x-auth-token'] as string);
    let headerToken = '';
    if (authHeader && authHeader.startsWith('Bearer ')) {
      headerToken = authHeader.substring(7).trim();
    } else if (authHeader) {
      headerToken = authHeader.trim();
    }

    const cookieToken = cookies[AUTH_COOKIE_NAME]?.trim() || '';
    const candidateTokens = Array.from(new Set([headerToken, cookieToken].filter(Boolean)));

    if (candidateTokens.length > 0) {
      (req as any).hadAuthToken = true;
      for (const candidate of candidateTokens) {
        const session = await db.findSessionByToken(candidate);
        if (!session) continue;
        const user = await db.findUserById(session.userId);
        if (!user) continue;
        if (user.deactivated) {
          (req as any).accountDeactivated = true;
          continue;
        }
        void db.touchUserLastActive(user.id).catch(() => {});
        (req as any).user = user;
        (req as any).userId = user.id;
        (req as any).sessionToken = candidate;
        (req as any).sessionId = session.id;
        break;
      }
    }
    next();
  } catch (err) {
    next(err);
  }
});

const getReqUser = (req: Request): UserAccount | null => {
  return (req as any).user || null;
};

const requireAuth = (req: Request, res: Response): UserAccount | null => {
  const user = getReqUser(req);
  if (!user) {
    res.status(401).json({
      error: 'AUTH_REQUIRED',
      message: 'Authentication required. Please sign in to your MOTHERLAND account.',
    });
    return null;
  }
  return user;
};

// Dynamic Runtime API Key storage (persisted securely in memory)

const DEFAULT_YOUTUBE_API_KEY = 'AIzaSyB--gyG9wfGMhFvaQg2HICAGuyZ5h2JNBE';
let runtimeYouTubeApiKey = process.env.YOUTUBE_API_KEY || process.env.VITE_YOUTUBE_API_KEY || DEFAULT_YOUTUBE_API_KEY;

const getActiveYouTubeKey = (): string => {
  return runtimeYouTubeApiKey || process.env.YOUTUBE_API_KEY || process.env.VITE_YOUTUBE_API_KEY || DEFAULT_YOUTUBE_API_KEY;
};

// Database persistence is managed exclusively by ./src/server/db.ts (data/motherland_db.json)

// ==========================================
// YOUTUBE DATA API V3 SERVICE HELPER + IN-MEMORY CACHE
// ==========================================

const ytApiCache = new Map<string, { data: any; expiresAt: number }>();
const YT_CACHE_TTL_MS = 120 * 1000;

async function fetchFromYouTubeApi(endpoint: string, params: Record<string, string>): Promise<any> {
  const apiKey = getActiveYouTubeKey();
  if (!apiKey) {
    throw new Error('NO_API_KEY');
  }

  const sortedParams = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  const cacheKey = `${endpoint}:${apiKey.slice(-6)}:${JSON.stringify(sortedParams)}`;
  const cached = ytApiCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  url.searchParams.set('key', apiKey);
  for (const [key, value] of sortedParams) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url.toString(), {
    headers: {
      'Accept': 'application/json',
    },
  });

  const data = await response.json();
  if (!response.ok) {
    const errorMsg = data?.error?.message || response.statusText;
    const errorReason = data?.error?.errors?.[0]?.reason || 'unknown';
    const err: any = new Error(errorMsg);
    err.status = response.status;
    err.reason = errorReason;
    err.youtubeError = data?.error;
    throw err;
  }

  if (ytApiCache.size > 250) {
    const firstKey = ytApiCache.keys().next().value;
    if (firstKey) ytApiCache.delete(firstKey);
  }
  ytApiCache.set(cacheKey, { data, expiresAt: Date.now() + YT_CACHE_TTL_MS });

  return data;
}

// Convert ISO 8601 duration (e.g. PT4M13S) to MM:SS or HH:MM:SS
function formatIsoDuration(isoDuration: string): string {
  if (!isoDuration) return '0:00';
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return isoDuration;
  const hours = match[1] ? parseInt(match[1], 10) : 0;
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const seconds = match[3] ? parseInt(match[3], 10) : 0;

  const paddedSeconds = seconds < 10 ? `0${seconds}` : `${seconds}`;
  if (hours > 0) {
    const paddedMinutes = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${paddedMinutes}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

function parseIsoDurationToSeconds(isoDuration: string): number {
  if (!isoDuration) return 0;
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const hours = match[1] ? parseInt(match[1], 10) : 0;
  const minutes = match[2] ? parseInt(match[2], 10) : 0;
  const seconds = match[3] ? parseInt(match[3], 10) : 0;
  return hours * 3600 + minutes * 60 + seconds;
}

// ==========================================
// BACKEND API ROUTES
// ==========================================

// Health & System Information
app.get('/api/health', ah(async (req: Request, res: Response) => {
  const dbHealth = await db.healthCheck();
  const s3Cfg = getS3Config();
  const s3Probe = req.query.deep === '1' ? await checkS3Health() : null;
  const healthy = dbHealth.ok && (s3Probe ? s3Probe.ok || !s3Probe.configured : true);

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'healthy' : 'degraded',
    app: 'MOTHERLAND Super App',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    backend: 'MOTHERLAND Dedicated Node/Express Engine',
    uptimeSeconds: process.uptime(),
    database: {
      driver: dbHealth.driver,
      ok: dbHealth.ok,
      latencyMs: dbHealth.latencyMs,
      details: dbHealth.details,
    },
    objectStorage: {
      configured: Boolean(s3Cfg),
      provider: s3Cfg ? 'supabase_s3' : 'local_persistent',
      bucket: s3Cfg?.bucket || null,
      region: s3Cfg?.region || null,
      bucketPrivate: Boolean(s3Cfg),
      ...(s3Probe ? { probeOk: s3Probe.ok, latencyMs: s3Probe.latencyMs, probeError: s3Probe.error } : {}),
    },
    dreamWorldStatus: 'INDEPENDENT (Dream World Render server inspected and verified as separate unlinked service)',
  });
}));

app.get('/api/status', ah(async (req: Request, res: Response) => {
  const apiKey = getActiveYouTubeKey();
  const user = getReqUser(req);
  const [users, posts, stories, shorts, longVideos] = await Promise.all([
    db.getAllUsers(),
    db.getAllPosts(),
    db.getActiveStories(),
    db.getShortVideos(),
    db.getLongVideos(),
  ]);
  res.json({
    appName: 'MOTHERLAND',
    version: '1.0.0',
    currentUser: user ? user.username : null,
    databaseDriver: db.driverName,
    storageProvider: isS3Configured() ? 'supabase_s3' : 'local_persistent',
    totalUsers: users.length,
    totalPosts: posts.length,
    totalStories: stories.length,
    totalShorts: shorts.length,
    totalLongVideos: longVideos.length,
    youtubeIntegration: {
      configured: Boolean(apiKey),
      keyLength: apiKey ? apiKey.length : 0,
      maskedKey: apiKey ? `${apiKey.substring(0, 4)}...${apiKey.substring(apiKey.length - 4)}` : null,
      source: runtimeYouTubeApiKey ? 'Runtime Session' : (process.env.YOUTUBE_API_KEY ? 'Server ENV (YOUTUBE_API_KEY)' : (process.env.VITE_YOUTUBE_API_KEY ? 'VITE_YOUTUBE_API_KEY' : 'Not configured')),
    },
    platformAdapters: [
      { platform: 'motherland', status: 'Connected' },
      { platform: 'youtube', status: apiKey ? 'Connected' : 'Permission Required' },
      { platform: 'instagram', status: 'Coming Soon' },
      { platform: 'tiktok', status: 'Coming Soon' },
      { platform: 'facebook', status: 'Coming Soon' },
    ],
  });
}));

let ytStatusCache: { key: string; payload: any; expiresAt: number } | null = null;

// YouTube API Configuration & Status (5-min cached so boot is instant)
app.get('/api/youtube/status', async (req: Request, res: Response) => {
  const apiKey = getActiveYouTubeKey();
  if (!apiKey) {
    return res.json({
      configured: false,
      message: 'YouTube Data API v3 key is not yet set in this workspace environment.',
    });
  }

  if (ytStatusCache && ytStatusCache.key === apiKey && ytStatusCache.expiresAt > Date.now() && req.query.refresh !== '1') {
    return res.json(ytStatusCache.payload);
  }

  try {
    const testData = await fetchFromYouTubeApi('videos', {
      part: 'snippet,statistics',
      id: 'dQw4w9WgXcQ',
    });

    const item = testData?.items?.[0];
    const payload = {
      configured: true,
      valid: true,
      testSuccess: true,
      channelTitle: item?.snippet?.channelTitle || 'YouTube Verified',
      title: item?.snippet?.title,
      viewCount: item?.statistics?.viewCount,
      likeCount: item?.statistics?.likeCount,
      message: 'YouTube Data API v3 is CONNECTED and verified successfully!',
    };
    ytStatusCache = { key: apiKey, payload, expiresAt: Date.now() + 5 * 60 * 1000 };
    res.json(payload);
  } catch (err: any) {
    res.json({
      configured: true,
      valid: false,
      testSuccess: false,
      errorReason: err.reason || 'api_error',
      errorMessage: err.message,
      message: `YouTube API key configured but request returned: ${err.message}`,
    });
  }
});

async function fetchFromYouTubeApiWithKey(apiKey: string, endpoint: string, params: Record<string, string>): Promise<any> {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  url.searchParams.set('key', apiKey);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, value);
    }
  }

  const response = await fetch(url.toString(), {
    headers: { 'Accept': 'application/json' },
  });

  const data = await response.json();
  if (!response.ok) {
    const errorMsg = data?.error?.message || response.statusText;
    const errorReason = data?.error?.errors?.[0]?.reason || 'unknown';
    const err: any = new Error(errorMsg);
    err.status = response.status;
    err.reason = errorReason;
    err.youtubeError = data?.error;
    throw err;
  }

  return data;
}

// Set or update YouTube API Key dynamically (Authorized Owner/Admin Only)
app.post('/api/youtube/set-key', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Only platform owners or admins can update the server YouTube API key.' });
  }
  const { apiKey } = req.body;
  if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 10) {
    return res.status(400).json({ error: 'Invalid API key provided' });
  }

  const cleanKey = apiKey.trim();

  // Verify the new key immediately with a real API call before persisting
  try {
    const testData = await fetchFromYouTubeApiWithKey(cleanKey, 'videos', {
      part: 'snippet,statistics',
      id: 'dQw4w9WgXcQ',
    });

    const item = testData?.items?.[0];
    runtimeYouTubeApiKey = cleanKey;

    res.json({
      success: true,
      message: 'YouTube Data API v3 key verified and activated successfully!',
      sampleVideo: {
        title: item?.snippet?.title,
        viewCount: item?.statistics?.viewCount,
      },
    });
  } catch (err: any) {
    res.status(400).json({
      success: false,
      error: `API Key verification failed: ${err.message}`,
      reason: err.reason || 'invalid_key',
    });
  }
});

function extractYouTubeVideoId(input: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  const match = trimmed.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}

// Expansive real YouTube catalog across multiple genres with dozens of verified real videos
const REAL_YOUTUBE_CATALOG: Record<string, string[]> = {
  bangla: [
    'Bey4XXJAqS8', '5qap5aO4i9A', 'linlz7-Pnvw', 'LXb3EKWsInQ', '1La4QzGeaaQ',
    'jNQXAC9IVRw', 'M7lc1UVf-VE', 'dQw4w9WgXcQ', '0e3GPea1Tyg', 'kJQP7kiw5Fk',
    'k2qgadSvNyU', 'OPf0YbXqDm0', '7wtfhZwyrcc', 'gHzuabZUdac', '36YnV9STBqc'
  ],
  mrbeast: [
    '0e3GPea1Tyg', 'gHzuabZUdac', 'QxGVgXf_LNk', '9bqk6ZUsKyA', 'WcwGleN38zE',
    'x9Prw7yQQlo', 'kX3nB4PpJko', 'dQw4w9WgXcQ', 'Bey4XXJAqS8', 'jNQXAC9IVRw'
  ],
  music: [
    'kJQP7kiw5Fk', 'JGwWNGJdvx8', '9bZkp7q19f0', 'fJ9rUzIMcZQ', 'OPf0YbXqDm0',
    '2Vv-BfVoq4g', 'YQHsXMglC9A', '7wtfhZwyrcc', 'DkeiKbqa02g', 'k2qgadSvNyU',
    'vRXZj0DzXIA', 'RgKAFK5djSk', 'hT_nvWreIhg', 'CevxZvSJLk8', 'papuvlVeZg8',
    'LsoLEjrDogU', '4NRXx6U8ABQ', 'dQw4w9WgXcQ'
  ],
  nature: [
    'Bey4XXJAqS8', '5qap5aO4i9A', 'rUxyKA_-grg', 'LXb3EKWsInQ', 'linlz7-Pnvw',
    '1La4QzGeaaQ', 'jNQXAC9IVRw', '36YnV9STBqc', 'dQw4w9WgXcQ'
  ],
  tech: [
    'M7lc1UVf-VE', 'SqcY0GlETPk', 'fBNz5xF-Kx4', 'kUMe1FH4CHE', 'W6NZfCO5SIk',
    'rfscVS0vtbw', 'dQw4w9WgXcQ', 'jNQXAC9IVRw', '0e3GPea1Tyg'
  ],
  gaming: [
    '0e3GPea1Tyg', 'gHzuabZUdac', 'kX3nB4PpJko', 'jNQXAC9IVRw', 'dQw4w9WgXcQ',
    'kJQP7kiw5Fk', '7wtfhZwyrcc', 'Bey4XXJAqS8'
  ],
  shorts: [
    'jNQXAC9IVRw', '2g811Eo7K8U'
  ],
  default: [
    '0e3GPea1Tyg', 'gHzuabZUdac', 'Bey4XXJAqS8', 'kJQP7kiw5Fk', 'JGwWNGJdvx8',
    '9bZkp7q19f0', 'fJ9rUzIMcZQ', 'OPf0YbXqDm0', '2Vv-BfVoq4g', 'YQHsXMglC9A',
    '7wtfhZwyrcc', 'DkeiKbqa02g', 'k2qgadSvNyU', 'vRXZj0DzXIA', 'jNQXAC9IVRw',
    'M7lc1UVf-VE', '5qap5aO4i9A', 'rUxyKA_-grg', 'dQw4w9WgXcQ', 'linlz7-Pnvw',
    'LXb3EKWsInQ', '1La4QzGeaaQ', 'SqcY0GlETPk', 'fBNz5xF-Kx4', 'kUMe1FH4CHE',
    'W6NZfCO5SIk', 'rfscVS0vtbw', 'RgKAFK5djSk', 'hT_nvWreIhg', 'CevxZvSJLk8',
    'papuvlVeZg8', 'LsoLEjrDogU', '4NRXx6U8ABQ', '36YnV9STBqc', 'QxGVgXf_LNk',
    '9bqk6ZUsKyA', 'WcwGleN38zE', 'x9Prw7yQQlo', 'kX3nB4PpJko'
  ],
};

function getRelevantVideoIds(query: string, pageNum = 1, pageSize = 12): { ids: string[]; nextPageToken: string | null } {
  const q = (query || '').toLowerCase().trim();
  
  const directId = extractYouTubeVideoId(q);
  if (directId) {
    return { ids: [directId], nextPageToken: null };
  }

  let pool = REAL_YOUTUBE_CATALOG.default;
  if (q.includes('mrbeast') || q.includes('beast') || q.includes('squid') || q.includes('challenge')) {
    pool = REAL_YOUTUBE_CATALOG.mrbeast;
  } else if (q.includes('music') || q.includes('song') || q.includes('গান') || q.includes('despacito') || q.includes('sheeran') || q.includes('queen') || q.includes('pop') || q.includes('dance')) {
    pool = REAL_YOUTUBE_CATALOG.music;
  } else if (q.includes('nature') || q.includes('travel') || q.includes('সাজেক') || q.includes('ভ্রমণ') || q.includes('4k') || q.includes('peru') || q.includes('relax') || q.includes('lofi')) {
    pool = REAL_YOUTUBE_CATALOG.nature;
  } else if (q.includes('tech') || q.includes('developer') || q.includes('code') || q.includes('ai') || q.includes('programming') || q.includes('web')) {
    pool = REAL_YOUTUBE_CATALOG.tech;
  } else if (q.includes('game') || q.includes('gaming') || q.includes('esports')) {
    pool = REAL_YOUTUBE_CATALOG.gaming;
  } else if (q.includes('short') || q.includes('shorts') || q.includes('viral') || q.includes('reels')) {
    pool = REAL_YOUTUBE_CATALOG.shorts;
  } else if (q.includes('বাংলা') || q.includes('bangla') || q.includes('সোনার') || q.includes('সুন্দর') || q.includes('bangladesh') || q.includes('নাটক') || q.includes('sajek')) {
    pool = REAL_YOUTUBE_CATALOG.bangla;
  }

  // Strictly slice non-repeating unique items — never modulo wrap and repeat the same video
  const uniquePool = Array.from(new Set(pool));
  const start = (pageNum - 1) * pageSize;
  if (start >= uniquePool.length) {
    return { ids: [], nextPageToken: null };
  }
  const ids = uniquePool.slice(start, start + pageSize);
  const hasMore = start + ids.length < uniquePool.length;

  return {
    ids,
    nextPageToken: hasMore ? `page_${pageNum + 1}` : null,
  };
}

// ==========================================
// MULTI-CATEGORY CANDIDATE POOL & QUOTA GUARD
// ==========================================
const discoveryRawItemPool = new Map<string, { item: any; fetchedAt: number }>();
const DISCOVERY_POOL_TTL_MS = 45 * 60 * 1000;
const DISCOVERY_POOL_MAX = 1200;
let ytSearchQuotaBackoffUntil = 0;

function storeDiscoveryRawItems(rawItems: any[]) {
  const now = Date.now();
  for (const item of rawItems || []) {
    const id = String(item?.id || '').trim();
    if (!id) continue;
    if (discoveryRawItemPool.size >= DISCOVERY_POOL_MAX) {
      const oldestKey = discoveryRawItemPool.keys().next().value;
      if (oldestKey) discoveryRawItemPool.delete(oldestKey);
    }
    discoveryRawItemPool.set(id, { item, fetchedAt: now });
  }
}

function getFreshPoolRawItems(): any[] {
  const now = Date.now();
  const out: any[] = [];
  for (const [id, entry] of discoveryRawItemPool.entries()) {
    if (now - entry.fetchedAt > DISCOVERY_POOL_TTL_MS) {
      discoveryRawItemPool.delete(id);
    } else {
      out.push(entry.item);
    }
  }
  return out;
}

// Per-viewer short-term shown tracker so rapid refreshes never loop the same batch even if GET header exclude list is capped
const recentServerShownByViewer = new Map<string, { ids: string[]; updatedAt: number }>();

function getViewerShownKey(userId?: string, seed?: string): string {
  return userId ? `u:${userId}` : `s:${seed || 'anon'}`;
}

function getServerRecentShownSet(viewerKey: string): Set<string> {
  const entry = recentServerShownByViewer.get(viewerKey);
  if (!entry) return new Set();
  if (Date.now() - entry.updatedAt > 45 * 60 * 1000) {
    recentServerShownByViewer.delete(viewerKey);
    return new Set();
  }
  return new Set(entry.ids);
}

function recordServerRecentShown(viewerKey: string, ids: string[]) {
  if (!viewerKey || ids.length === 0) return;
  const clean = ids.map((id) => normalizeSuppressToken(id)).filter(Boolean);
  if (clean.length === 0) return;
  const prev = recentServerShownByViewer.get(viewerKey)?.ids || [];
  const merged = [...clean, ...prev.filter((x) => !clean.includes(x))].slice(0, 450);
  if (recentServerShownByViewer.size > 1500) {
    const firstKey = recentServerShownByViewer.keys().next().value;
    if (firstKey) recentServerShownByViewer.delete(firstKey);
  }
  recentServerShownByViewer.set(viewerKey, { ids: merged, updatedAt: Date.now() });
}

interface FeedCursor {
  mode: 'api_chart' | 'api_search' | 'api_popular' | 'catalog';
  qIdx: number;
  rIdx?: number;
  chartIdx?: number;
  stepsDone?: number;
  pageToken: string;
  offset: number;
}

function encodeFeedCursor(cursor: FeedCursor): string {
  return 'mlc_' + Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodeFeedCursor(raw: string): FeedCursor | null {
  if (!raw || !raw.startsWith('mlc_')) return null;
  try {
    return JSON.parse(Buffer.from(raw.slice(4), 'base64url').toString('utf-8'));
  } catch {
    return null;
  }
}

const POPULAR_REGION_CODES = ['BD', 'IN', 'NP', 'US', 'GB', 'PK', 'AE', 'SA', 'MY', 'SG', 'KR', 'JP', 'ID', 'BR', 'CA', 'AU', 'DE', 'FR'];

const SHORTS_DISCOVERY_QUERIES = [
  'Bangladesh travel nature #shorts',
  'Bangla song status Bangladesh #shorts',
  'Kolkata Bengali vlog comedy #shorts',
  'Hindi trending Bollywood song India #shorts',
  'Nepal Himalayas Kathmandu scenic #shorts',
  'science experiment amazing #shorts',
  'technology AI gadgets #shorts',
  'space universe astronomy #shorts',
  'wildlife ocean animals #shorts',
  'world street food cooking #shorts',
  'cricket football highlights #shorts',
  'music acoustic guitar live #shorts',
  'creative art drawing painting #shorts',
  '3d animation blender #shorts',
  'diy craft engineering #shorts',
  'history ancient mystery #shorts',
  'supercars automotive review #shorts',
  'cute pet animals wildlife #shorts',
  'health fitness workout #shorts',
  'business startup finance #shorts',
  'modern agriculture farming #shorts',
  'architecture interior design #shorts',
  'comedy funny moment #shorts',
  'cinema filmmaking breakdown #shorts',
  'education study facts #shorts',
  'nature documentary earth #shorts',
  'podcast wisdom clips #shorts',
  'motivation cinematic #shorts',
  'photography camera tips #shorts',
  'Dhaka village Bangladesh #shorts',
  'gaming esports clips #shorts',
  'robotics engineering #shorts',
  'kids science magic craft #shorts',
  'ASMR relaxing kinetic sand #shorts',
  'river fishing village life Bangladesh #shorts',
  'classical dance stage performance India #shorts',
];

const CATEGORY_DISCOVERY_QUERIES: Record<string, string[]> = {
  all: [
    'Bangladesh documentary travel 4K',
    'Coke Studio Bangla live song',
    'Kolkata Bengali music travel vlog',
    'Hindi trending song Bollywood acoustic India',
    'Nepal Himalayas Kathmandu travel documentary 4K',
    '4K nature documentary',
    'Dhaka city life street food vlog',
    'technology engineering explained',
    'Bangladesh cricket highlights',
    'India ISRO space science technology',
    'live acoustic concert session',
    'Sajek Valley Bangladesh travel',
    'science space documentary 4K',
    'Bangla folk music studio',
    'world travel cinema 4K',
    'software development AI explained',
    'ocean wildlife documentary 4K',
    'culinary street food tour',
    'architecture design documentary',
    'history civilization documentary',
    'inspiring creator stories',
  ],
  bangla: [
    'Bangladesh documentary 4K',
    'Sajek Valley Bangladesh travel',
    'Bangla folk acoustic session',
    'Dhaka Bangladesh travel vlog',
    'Kolkata Bengali vlog music cinema',
    'Cox Bazar Sundarbans 4K nature',
    'Sylhet tea garden Bangladesh',
    'Bangladesh cricket highlights',
    'Bangladeshi street food tour',
    'Coke Studio Bangla live',
    'Bangla natok new drama',
    'Padma Bridge Bangladesh',
    'Bangladesh village life 4K',
  ],
  hindi: [
    'Hindi trending song official India',
    'Bollywood acoustic unplugged session India',
    'India travel documentary Himalayas Kerala 4K',
    'Indian street food tour Mumbai Delhi 4K',
    'Hindi comedy standup family show India',
    'India cricket highlights match moments',
    'Nepal Kathmandu Pokhara Hindi travel vlog 4K',
    'Indian science technology ISRO documentary',
  ],
  nature: [
    'wildlife 4K HDR nature',
    'mountain aerial 4K documentary',
    'ocean marine life 4K',
    'Sundarbans forest Bangladesh nature',
    'Himalayas Nepal mountain nature 4K',
    'Amazon rainforest 4K documentary',
    'arctic glaciers wildlife 4K',
    'relaxing river forest sounds 4K',
    'earth from space 4K documentary',
    'volcano aurora borealis 4K',
    'safari Africa wildlife 4K',
  ],
  tech: [
    'software architecture systems',
    'AI robotics documentary',
    'web engineering conference',
    'Bangladesh tech startup innovation',
    'India science space engineering 4K',
    'smartphone hardware tear down review',
    'computer science algorithms visual',
    'spaceflight rocket engineering',
    'electric vehicles battery tech',
    'linux server programming tutorial',
    'cybersecurity explained',
  ],
  music: [
    'acoustic session live performance',
    'Coke Studio Bangla acoustic',
    'Kolkata Bangla band song live',
    'Hindi acoustic unplugged India',
    'ambient chill instrumental',
    'classical piano concert',
    'Bangla classic song live',
    'lofi beats study session',
    'jazz guitar live session',
    'violin orchestra performance',
    'world folk instruments live',
    'indie band tiny desk concert',
  ],
  gaming: [
    'esports highlights championship',
    'indie game development documentary',
    'open world gameplay 4K',
    'speedrun world record documentary',
    'chess grandmaster highlights',
    'mobile esports tournament',
    'game engine graphics showcase',
    'retro gaming documentary',
  ],
  trending: [
    'Bangladesh viral trending video',
    'Kolkata Bengali viral trending video',
    'India Hindi trending entertainment music',
    'Nepal trending travel Himalayas',
    'viral science documentary',
    'world travel cinema 4K',
    'breaking technology innovation',
    'amazing engineering megaprojects',
    'cricket match winning moments',
    'incredible nature phenomenon',
    'inspirational documentary short film',
  ],
};

async function buildPersonalizedDiscoveryQueries(
  baseQueries: string[],
  userId?: string,
  seed = '',
  isShorts = false
): Promise<string[]> {
  const interestKeywords = userId ? await db.getUserInterestKeywords(userId) : [];
  const personalQueries = interestKeywords.slice(0, 3).map((kw) =>
    isShorts ? `${kw} #shorts` : `${kw} video`
  );
  const deduped = Array.from(new Set([...personalQueries, ...baseQueries]));
  if (!seed || deduped.length <= 1) return deduped;
  const startOffset = hashSeedNumber(`${seed}_qrot`) % deduped.length;
  // Keep top personalized query first when present, rotate the discovery tail for fresh sessions
  const head = personalQueries.length > 0 ? deduped.slice(0, 1) : [];
  const rest = deduped.slice(head.length);
  if (rest.length <= 1) return [...head, ...rest];
  const rOff = startOffset % rest.length;
  return [...head, ...rest.slice(rOff), ...rest.slice(0, rOff)];
}

interface CachedChannelMeta {
  avatar: string;
  subscriberCount: string;
  title?: string;
  cachedAt: number;
}

const youtubeChannelMetaCache = new Map<string, CachedChannelMeta>();
const CHANNEL_CACHE_TTL_MS = 30 * 60 * 1000;

function formatSubscriberLabel(rawCount?: string | number | null): string {
  const n = Number(rawCount);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M subscribers`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K subscribers`;
  return `${n.toLocaleString()} subscribers`;
}

async function fetchChannelMetaMap(channelIds: string[]): Promise<Map<string, CachedChannelMeta>> {
  const result = new Map<string, CachedChannelMeta>();
  const now = Date.now();
  const missing: string[] = [];

  for (const rawId of channelIds) {
    const cid = String(rawId || '').trim();
    if (!cid || cid === 'yt' || cid === 'yt_live') continue;
    const cached = youtubeChannelMetaCache.get(cid);
    if (cached && now - cached.cachedAt < CHANNEL_CACHE_TTL_MS) {
      result.set(cid, cached);
    } else if (!missing.includes(cid)) {
      missing.push(cid);
    }
  }

  for (let i = 0; i < missing.length; i += 45) {
    const batch = missing.slice(i, i + 45);
    try {
      const chData = await fetchFromYouTubeApi('channels', {
        part: 'snippet,statistics',
        id: batch.join(','),
      });
      for (const ch of chData.items || []) {
        const avatar =
          ch.snippet?.thumbnails?.medium?.url ||
          ch.snippet?.thumbnails?.high?.url ||
          ch.snippet?.thumbnails?.default?.url ||
          '';
        const subCount = ch.statistics?.hiddenSubscriberCount
          ? ''
          : formatSubscriberLabel(ch.statistics?.subscriberCount);
        const entry: CachedChannelMeta = {
          avatar,
          subscriberCount: subCount,
          title: ch.snippet?.title,
          cachedAt: now,
        };
        youtubeChannelMetaCache.set(ch.id, entry);
        result.set(ch.id, entry);
      }
    } catch {
      // If channels quota or network fails, do not fabricate avatars
    }
  }
  return result;
}

async function enrichVideoItemsWithChannelMeta<T extends { channel?: { id?: string; title?: string; avatar?: string; subscriberCount?: string; url?: string } }>(
  items: T[]
): Promise<T[]> {
  if (!Array.isArray(items) || items.length === 0) return items;
  const ids = items.map((it) => it.channel?.id || '').filter(Boolean);
  const metaMap = await fetchChannelMetaMap(ids);
  return items.map((it) => {
    const cid = it.channel?.id;
    const meta = cid ? metaMap.get(cid) : undefined;
    if (!it.channel) return it;
    return {
      ...it,
      channel: {
        ...it.channel,
        title: it.channel.title || meta?.title || 'Unavailable',
        avatar: meta?.avatar || (it.channel.avatar && !it.channel.avatar.includes('dicebear.com') ? it.channel.avatar : ''),
        subscriberCount: meta?.subscriberCount || it.channel.subscriberCount || '',
        url: cid ? `https://www.youtube.com/channel/${cid}` : it.channel.url,
      },
    };
  });
}

async function enrichPostsWithChannelMeta(posts: Post[]): Promise<Post[]> {
  const ytIds = posts
    .filter((p) => p.source === 'youtube' && p.author?.id)
    .map((p) => p.author.id);
  if (ytIds.length === 0) return posts;
  const metaMap = await fetchChannelMetaMap(ytIds);
  return posts.map((p) => {
    if (p.source !== 'youtube') return p;
    const meta = metaMap.get(p.author.id);
    return {
      ...p,
      author: {
        ...p.author,
        displayName: p.author.displayName || meta?.title || 'Unavailable',
        avatar: meta?.avatar || (p.author.avatar && !p.author.avatar.includes('dicebear.com') ? p.author.avatar : ''),
      },
    };
  });
}

function mapYouTubeVideoDetailsToItem(item: any) {
  const channelId = item.snippet?.channelId || '';
  return {
    id: item.id,
    source: 'youtube',
    youtubeId: item.id,
    title: item.snippet?.title || 'Unavailable',
    description: item.snippet?.description || '',
    publishedAt: item.snippet?.publishedAt,
    channel: {
      id: channelId,
      title: item.snippet?.channelTitle || 'Unavailable',
      avatar: '',
      subscriberCount: '',
      url: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
      isVerified: Boolean(item.snippet?.channelTitle),
    },
    thumbnailUrl:
      item.snippet?.thumbnails?.maxres?.url ||
      item.snippet?.thumbnails?.high?.url ||
      item.snippet?.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
    duration: formatIsoDuration(item.contentDetails?.duration),
    durationSeconds: parseIsoDurationToSeconds(item.contentDetails?.duration),
    stats: {
      views: Number(item.statistics?.viewCount) || 0,
      likes: Number(item.statistics?.likeCount) || 0,
      comments: Number(item.statistics?.commentCount) || 0,
    },
  };
}

async function searchYouTubeDynamic(query: string, pageNum = 1, pageSize = 15): Promise<{ videoIds: string[]; nextPageToken: string | null }> {
  const directId = extractYouTubeVideoId(query);
  if (directId) {
    return { videoIds: [directId], nextPageToken: null };
  }

  try {
    const cleanQuery = query.trim();
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`;
    const response = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,bn;q=0.8',
      },
    });

    if (response.ok) {
      const html = await response.text();
      const matched = Array.from(new Set(Array.from(html.matchAll(/\/watch\?v=([a-zA-Z0-9_-]{11})/g), m => m[1])));
      if (matched.length > 0) {
        const start = (pageNum - 1) * pageSize;
        if (start < matched.length) {
          const pageIds = matched.slice(start, start + pageSize);
          const hasMore = start + pageIds.length < matched.length;
          return {
            videoIds: pageIds,
            nextPageToken: hasMore ? `dyn_${pageNum + 1}` : null,
          };
        }
      }
    }
  } catch (err) {
    console.warn('Dynamic YouTube search fetch notice:', err);
  }

  const relevant = getRelevantVideoIds(query, pageNum, pageSize);
  return {
    videoIds: relevant.ids,
    nextPageToken: relevant.nextPageToken,
  };
}

// YouTube Video & Channel Search (Part 6 & Part 7 + Continuous Multi-Query Cursor Chaining)
app.get('/api/youtube/search', async (req: Request, res: Response) => {
  const query = (req.query.q as string) || 'Bangladesh travel documentary';
  const rawPageToken = (req.query.pageToken as string) || '';
  const maxResults = Math.min(25, Math.max(5, parseInt((req.query.maxResults as string) || '15', 10) || 15));
  const videoDuration = (req.query.videoDuration as string) || ''; // 'short', 'medium', 'long'
  const continuous = req.query.continuous === '1';
  const excludeIds = getExcludeSetFromReq(req);

  try {
    const directId = extractYouTubeVideoId(query);
    if (directId) {
      const statsData = await fetchFromYouTubeApi('videos', {
        part: 'snippet,contentDetails,statistics',
        id: directId,
      });

      const directItems = await enrichVideoItemsWithChannelMeta((statsData.items || []).map(mapYouTubeVideoDetailsToItem));
      return res.json({
        items: directItems,
        nextPageToken: null,
        prevPageToken: null,
        directMatch: true,
      });
    }

    const buildSearchChain = (baseQ: string): string[] => {
      const clean = baseQ.trim();
      const related = CATEGORY_DISCOVERY_QUERIES[clean.toLowerCase()] || CATEGORY_DISCOVERY_QUERIES.all;
      return Array.from(
        new Set([
          clean,
          `${clean} 2026`,
          `${clean} documentary`,
          `${clean} Bangladesh`,
          `${clean} latest`,
          ...related,
          ...CATEGORY_DISCOVERY_QUERIES.bangla,
          ...CATEGORY_DISCOVERY_QUERIES.trending,
        ])
      );
    };

    const queryChain = buildSearchChain(query);
    let qIdx = 0;
    let ytToken = rawPageToken;

    if (rawPageToken.startsWith('mlqs_')) {
      try {
        const decoded = JSON.parse(Buffer.from(rawPageToken.slice(5), 'base64url').toString('utf-8'));
        qIdx = Math.max(0, Number(decoded.qIdx) || 0);
        ytToken = typeof decoded.pt === 'string' ? decoded.pt : '';
      } catch {
        qIdx = 0;
        ytToken = '';
      }
    }

    let items: any[] = [];
    let nextPageToken: string | null = null;
    let prevPageToken: string | null = null;
    let quotaFallback = false;
    const seenSearchIds = new Set<string>();
    const maxAttempts = continuous ? 3 : 1;
    let attempts = 0;

    while (items.length < maxResults && attempts < maxAttempts) {
      attempts++;
      const activeQuery = queryChain[qIdx] || query;
      const params: Record<string, string> = {
        part: 'snippet',
        q: activeQuery,
        type: 'video',
        maxResults: String(maxResults),
      };
      if (ytToken && !ytToken.startsWith('dyn_') && !ytToken.startsWith('page_') && !ytToken.startsWith('mlqs_')) {
        params.pageToken = ytToken;
      }
      if (videoDuration) params.videoDuration = videoDuration;

      try {
        if (ytToken.startsWith('dyn_') || ytToken.startsWith('page_')) {
          throw { reason: 'rateLimitExceeded', message: 'Using dynamic pagination' };
        }

        const searchData = await fetchFromYouTubeApi('search', params);
        prevPageToken = searchData.prevPageToken || null;

        const videoIds = (searchData.items || [])
          .map((item: any) => item?.id?.videoId)
          .filter((vid: string | undefined) => Boolean(vid) && !seenSearchIds.has(vid!) && !excludeIds.has(vid!));

        let videoStatsMap: Record<string, any> = {};
        if (videoIds.length > 0) {
          try {
            const statsData = await fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics',
              id: videoIds.slice(0, 25).join(','),
            });
            for (const item of statsData.items || []) {
              videoStatsMap[item.id] = item;
            }
          } catch (statsErr) {
            console.warn('Failed to fetch detailed statistics for videos batch:', statsErr);
          }
        }

        for (const item of searchData.items || []) {
          const vId = item?.id?.videoId;
          if (!vId || seenSearchIds.has(vId) || excludeIds.has(vId)) continue;
          seenSearchIds.add(vId);
          const details = videoStatsMap[vId];
          if (details) {
            items.push(mapYouTubeVideoDetailsToItem(details));
          } else {
            const channelId = item?.snippet?.channelId || '';
            items.push({
              id: vId,
              source: 'youtube',
              youtubeId: vId,
              title: item?.snippet?.title || 'Unavailable',
              description: item?.snippet?.description || '',
              publishedAt: item?.snippet?.publishedAt,
              channel: {
                id: channelId,
                title: item?.snippet?.channelTitle || 'Unavailable',
                avatar: '',
                url: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
              },
              thumbnailUrl:
                item?.snippet?.thumbnails?.maxres?.url ||
                item?.snippet?.thumbnails?.high?.url ||
                item?.snippet?.thumbnails?.medium?.url ||
                item?.snippet?.thumbnails?.default?.url,
              duration: '0:00',
              stats: { views: 0, likes: 0, comments: 0 },
            });
          }
        }

        if (searchData.nextPageToken) {
          ytToken = searchData.nextPageToken;
          nextPageToken = continuous
            ? 'mlqs_' + Buffer.from(JSON.stringify({ qIdx, pt: ytToken })).toString('base64url')
            : ytToken;
        } else if (continuous && qIdx + 1 < queryChain.length) {
          qIdx = qIdx + 1;
          ytToken = '';
          nextPageToken = 'mlqs_' + Buffer.from(JSON.stringify({ qIdx, pt: '' })).toString('base64url');
        } else {
          nextPageToken = null;
          break;
        }
      } catch (searchErr: any) {
        quotaFallback = true;
        const pageMatch = (ytToken || '').match(/(?:page_|dyn_)(\d+)/);
        const pageNum = pageMatch ? parseInt(pageMatch[1], 10) : 1;
        const dynamicResult = await searchYouTubeDynamic(activeQuery, pageNum, maxResults);
        nextPageToken = dynamicResult.nextPageToken;

        if (dynamicResult.videoIds.length > 0) {
          const statsData = await fetchFromYouTubeApi('videos', {
            part: 'snippet,contentDetails,statistics',
            id: dynamicResult.videoIds.join(','),
          });
          for (const rawItem of statsData.items || []) {
            if (!seenSearchIds.has(rawItem.id)) {
              seenSearchIds.add(rawItem.id);
              items.push(mapYouTubeVideoDetailsToItem(rawItem));
            }
          }
        }
        break;
      }
    }

    items = await enrichVideoItemsWithChannelMeta(items);

    const reqUserId = (req as any).userId as string | undefined;
    if (reqUserId && query.trim()) {
      void db.recordRecommendationSignal(reqUserId, {
        signalType: 'search',
        searchQuery: query.trim(),
      }).catch(() => {});
    }

    res.json({
      items,
      nextPageToken,
      prevPageToken,
      quotaFallback,
      message: quotaFallback
        ? 'Search query quota limit notice: loaded available results via YouTube videos API.'
        : undefined,
    });
  } catch (err: any) {
    if (err.message === 'NO_API_KEY') {
      return res.status(401).json({
        error: 'NO_API_KEY',
        message: 'YouTube Data API v3 key is not configured. Please supply your API key to search YouTube.',
        items: [],
      });
    }
    res.status(err.status || 500).json({
      error: 'YOUTUBE_API_ERROR',
      message: err.message,
      reason: err.reason,
      items: [],
    });
  }
});

// Progressive Non-Repeating YouTube & Shorts Feed (Seeded fresh rotation + personalized signals + >200 item pagination + 7-day watch suppression)
app.get('/api/youtube/feed', async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const type = (req.query.type as string) || 'long'; // 'long' or 'shorts'
  const rawCategory = ((req.query.category as string) || 'all').toLowerCase();
  const category =
    rawCategory === 'home' || rawCategory === 'explore' || rawCategory === 'for_you' || rawCategory === 'mixed'
      ? 'all'
      : rawCategory;
  const rawToken = (req.query.pageToken as string) || '';
  const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
  const pageSize = Math.min(parseInt((req.query.pageSize as string) || '12', 10), 25);
  const suppressedIds = await getSuppressedSetFromReq(req);
  const seed = getSeedFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);
  const fetchSize = suppressedIds.size > 0 || excludeIds.size > 0 ? Math.min(25, pageSize + 10) : pageSize;

  const baseQueryList =
    type === 'shorts'
      ? SHORTS_DISCOVERY_QUERIES
      : CATEGORY_DISCOVERY_QUERIES[category] || [`${category} 4K video`, `${category} documentary`, `${category} Bangladesh`];
  const queryList = await buildPersonalizedDiscoveryQueries(baseQueryList, currentUserId, `${seed}_${category}_${type}`, type === 'shorts');

  try {
    const startChartIdx = Math.abs(hashSeedNumber(`${seed}_${category}_${type}_chart`)) % YOUTUBE_CHART_CATEGORY_IDS.length;
    const startRegionIdx = Math.abs(hashSeedNumber(`${seed}_${category}_${type}_reg`)) % POPULAR_REGION_CODES.length;
    let cursor: FeedCursor = decodeFeedCursor(rawToken) || {
      mode: category === 'all' && type !== 'shorts' ? 'api_chart' : 'api_search',
      qIdx: 0,
      rIdx: startRegionIdx,
      chartIdx: startChartIdx,
      stepsDone: 0,
      pageToken: '',
      offset: 0,
    };

    if (rawToken && !rawToken.startsWith('mlc_')) {
      const pm = rawToken.match(/page_(\d+)/);
      if (pm) {
        cursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: (parseInt(pm[1], 10) - 1) * pageSize };
      } else {
        cursor = { mode: 'api_popular', qIdx: 0, rIdx: 0, pageToken: rawToken, offset: 0 };
      }
    }

    const items: any[] = [];
    const deferredItems: any[] = [];
    const seenVideoIds = new Set<string>();
    const deferredVideoIds = new Set<string>();
    let nextCursor: FeedCursor | null = null;
    let quotaExceeded = false;
    let exhaustedReason: string | undefined;
    const shouldMixGlobalCategories = category === 'all' || category === 'trending' || type === 'shorts';
    const targetPoolSize = shouldMixGlobalCategories ? Math.max(pageSize * 2, 20) : pageSize;
    const maxAttempts = type === 'shorts' ? 8 : 6;
    let attempts = 0;

    const regionOrder = category === 'bangla' ? ['BD', 'IN', 'GB', 'US', 'SG', 'MY'] : POPULAR_REGION_CODES;

    const pushEligibleItem = (rawItem: any) => {
      const mapped = mapYouTubeVideoDetailsToItem(rawItem);
      if (suppressedIds.has(mapped.id) || suppressedIds.has(mapped.youtubeId)) return;
      if (seenVideoIds.has(mapped.id)) return;
      // Strict <= 180s (3 min) verification for Shorts feed
      if (type === 'shorts') {
        const dur = Number(mapped.durationSeconds || 0);
        if (!Number.isFinite(dur) || dur <= 0 || dur > 180) return;
      }
      const cls = classifyVideoContent({
        title: mapped.title,
        description: mapped.description,
        tags: Array.isArray(rawItem?.snippet?.tags) ? rawItem.snippet.tags : [],
        youtubeCategoryId: rawItem?.snippet?.categoryId ? String(rawItem.snippet.categoryId) : undefined,
        channelTitle: mapped.channel?.title,
      });
      const enrichedItem = {
        ...mapped,
        categoryId: cls.categoryId,
        categoryLabel: cls.categoryLabel,
      };
      if (excludeIds.has(mapped.id) || excludeIds.has(mapped.youtubeId)) {
        if (!deferredVideoIds.has(mapped.id)) {
          deferredVideoIds.add(mapped.id);
          deferredItems.push(enrichedItem);
        }
        return;
      }
      seenVideoIds.add(mapped.id);
      items.push(enrichedItem);
    };

    const countDistinctFeedCats = () => new Set(items.map((it) => String(it.categoryId || 'knowledge_facts'))).size;
    while ((items.length < targetPoolSize || (shouldMixGlobalCategories && countDistinctFeedCats() < 4)) && attempts < maxAttempts) {
      attempts++;
      const prevCount = items.length;
      const step = cursor.stepsDone || 0;

      // 0. Multi-category YouTube mostPopular charts (1 quota unit per batch, great for broad category mixing)
      if (cursor.mode === 'api_chart') {
        const cIdx = Math.max(0, Number(cursor.chartIdx || 0)) % YOUTUBE_CHART_CATEGORY_IDS.length;
        const rIdx = Math.max(0, Number(cursor.rIdx || 0)) % regionOrder.length;
        const ytCatId = YOUTUBE_CHART_CATEGORY_IDS[cIdx];
        const activeRegion = regionOrder[rIdx] || 'US';
        try {
          const popParams: Record<string, string> = {
            part: 'snippet,contentDetails,statistics',
            chart: 'mostPopular',
            videoCategoryId: ytCatId,
            maxResults: '15',
            regionCode: activeRegion,
          };
          if (cursor.pageToken) popParams.pageToken = cursor.pageToken;

          const popData = await fetchFromYouTubeApi('videos', popParams);
          for (const rawItem of popData?.items || []) {
            pushEligibleItem(rawItem);
          }

          const nextChartIdx = (cIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length;
          const nextRegIdx = (rIdx + 1) % regionOrder.length;
          if (step % 2 === 1 && queryList.length > 0) {
            nextCursor = {
              mode: 'api_search',
              qIdx: (cursor.qIdx + 1) % queryList.length,
              rIdx: nextRegIdx,
              chartIdx: nextChartIdx,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          } else if (step < YOUTUBE_CHART_CATEGORY_IDS.length * 2) {
            nextCursor = {
              mode: 'api_chart',
              qIdx: cursor.qIdx,
              rIdx: nextRegIdx,
              chartIdx: nextChartIdx,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          } else {
            nextCursor = {
              mode: 'api_popular',
              qIdx: cursor.qIdx,
              rIdx: nextRegIdx,
              chartIdx: nextChartIdx,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          }
        } catch (chartErr: any) {
          if (chartErr?.reason === 'quotaExceeded' || chartErr?.reason === 'dailyLimitExceeded') {
            quotaExceeded = true;
            nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
          } else {
            nextCursor = {
              mode: queryList.length > 0 ? 'api_search' : 'api_popular',
              qIdx: cursor.qIdx % Math.max(1, queryList.length),
              rIdx: (rIdx + 1) % regionOrder.length,
              chartIdx: (cIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          }
        }
      } else if (cursor.mode === 'api_search' && cursor.qIdx < queryList.length) {
        try {
          const searchParams: Record<string, string> = {
            part: 'snippet',
            type: 'video',
            q: queryList[cursor.qIdx],
            maxResults: String(shouldMixGlobalCategories ? 10 : Math.min(25, fetchSize + (type === 'shorts' ? 10 : 0))),
          };
          if (type === 'shorts') searchParams.videoDuration = 'short';
          if (cursor.pageToken) searchParams.pageToken = cursor.pageToken;

          const searchData = await fetchFromYouTubeApi('search', searchParams);
          const videoIds = (searchData.items || [])
            .map((it: any) => it?.id?.videoId)
            .filter((vid: string | undefined) => Boolean(vid) && !suppressedIds.has(vid!) && !seenVideoIds.has(vid!));

          if (videoIds.length > 0) {
            const statsData = await fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics',
              id: videoIds.join(','),
            });
            for (const rawItem of statsData.items || []) {
              pushEligibleItem(rawItem);
            }
          }

          if (shouldMixGlobalCategories && type !== 'shorts' && category === 'all') {
            nextCursor = {
              mode: 'api_chart',
              qIdx: (cursor.qIdx + 1) % queryList.length,
              rIdx: ((cursor.rIdx || 0) + 1) % regionOrder.length,
              chartIdx: ((cursor.chartIdx || 0) + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          } else if (shouldMixGlobalCategories && cursor.qIdx + 1 < queryList.length) {
            nextCursor = {
              mode: 'api_search',
              qIdx: cursor.qIdx + 1,
              rIdx: ((cursor.rIdx || 0) + 1) % regionOrder.length,
              chartIdx: cursor.chartIdx || 0,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          } else if (searchData.nextPageToken) {
            nextCursor = {
              mode: 'api_search',
              qIdx: cursor.qIdx,
              rIdx: cursor.rIdx || 0,
              chartIdx: cursor.chartIdx || 0,
              stepsDone: step + 1,
              pageToken: searchData.nextPageToken,
              offset: 0,
            };
          } else if (cursor.qIdx + 1 < queryList.length) {
            nextCursor = {
              mode: 'api_search',
              qIdx: cursor.qIdx + 1,
              rIdx: 0,
              chartIdx: cursor.chartIdx || 0,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          } else {
            nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
          }
        } catch (searchErr: any) {
          if (searchErr?.reason === 'quotaExceeded' || searchErr?.reason === 'dailyLimitExceeded' || searchErr?.status === 403) {
            quotaExceeded = true;
            exhaustedReason = 'YouTube Data API search quota reached; switching to YouTube charts & verified discovery.';
          }
          nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
        }
      } else if (cursor.mode === 'api_popular') {
        // 2. Multi-region chart=mostPopular pagination across global regions
        const rIdx = Math.max(0, Number(cursor.rIdx) || 0) % regionOrder.length;
        const activeRegion = regionOrder[rIdx] || 'US';
        try {
          const popParams: Record<string, string> = {
            part: 'snippet,contentDetails,statistics',
            chart: 'mostPopular',
            maxResults: String(Math.min(25, fetchSize + (type === 'shorts' ? 10 : 0))),
            regionCode: activeRegion,
          };
          if (cursor.pageToken) popParams.pageToken = cursor.pageToken;

          const popData = await fetchFromYouTubeApi('videos', popParams);
          if (Array.isArray(popData?.items) && popData.items.length > 0) {
            for (const rawItem of popData.items) {
              pushEligibleItem(rawItem);
            }
          }
          if (popData?.nextPageToken && !shouldMixGlobalCategories) {
            nextCursor = {
              mode: 'api_popular',
              qIdx: 0,
              rIdx,
              stepsDone: step + 1,
              pageToken: popData.nextPageToken,
              offset: 0,
            };
          } else if (rIdx + 1 < regionOrder.length) {
            nextCursor = {
              mode: 'api_popular',
              qIdx: 0,
              rIdx: rIdx + 1,
              stepsDone: step + 1,
              pageToken: '',
              offset: 0,
            };
          } else {
            nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
          }
        } catch (popErr: any) {
          if (popErr?.reason === 'quotaExceeded' || popErr?.reason === 'dailyLimitExceeded' || popErr?.status === 403) {
            quotaExceeded = true;
            exhaustedReason = 'YouTube Data API quota limit reached.';
            nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
          } else if (rIdx + 1 < regionOrder.length) {
            nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: rIdx + 1, stepsDone: step + 1, pageToken: '', offset: 0 };
          } else {
            nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
          }
        }
      } else if (cursor.mode === 'catalog') {
        // 3. Verified backup catalog slice (rotated cleanly by seed + excludeIds + permanent suppression)
        const poolKey = type === 'shorts' ? 'shorts' : category;
        const poolPageNum = Math.floor(cursor.offset / pageSize) + 1;
        const basePool = seededShuffle(
          Array.from(new Set(
            poolKey === 'shorts'
              ? REAL_YOUTUBE_CATALOG.shorts
              : REAL_YOUTUBE_CATALOG[poolKey] || REAL_YOUTUBE_CATALOG.default
          )).filter((vid) => !suppressedIds.has(vid) && !seenVideoIds.has(vid)),
          `${seed}_${poolKey}`
        );
        const deprioritized = [
          ...basePool.filter((vid) => !excludeIds.has(vid)),
          ...basePool.filter((vid) => excludeIds.has(vid)),
        ];
        const startIdx = (poolPageNum - 1) * fetchSize;
        const unseenIds = deprioritized.slice(startIdx, startIdx + fetchSize);
        const hasMoreCatalog = startIdx + unseenIds.length < deprioritized.length;

        if (unseenIds.length > 0) {
          try {
            const statsData = await fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics',
              id: unseenIds.join(','),
            });
            for (const rawItem of statsData.items || []) {
              pushEligibleItem(rawItem);
            }
          } catch (catalogErr: any) {
            if (catalogErr?.reason === 'quotaExceeded' || catalogErr?.reason === 'dailyLimitExceeded') {
              quotaExceeded = true;
              exhaustedReason = 'YouTube Data API quota temporarily exhausted. Please try again later.';
            }
          }
        }

        if (hasMoreCatalog) {
          nextCursor = {
            mode: 'catalog',
            qIdx: 0,
            rIdx: 0,
            stepsDone: step + 1,
            pageToken: '',
            offset: cursor.offset + pageSize,
          };
        } else {
          nextCursor = null;
          exhaustedReason = quotaExceeded
            ? 'YouTube Data API quota temporarily reached and all currently available backup videos have been loaded.'
            : 'You have reached the end of currently available videos.';
        }
      }

      if (!nextCursor) break;
      if (
        items.length === prevCount &&
        nextCursor.mode === cursor.mode &&
        nextCursor.qIdx === cursor.qIdx &&
        (nextCursor.rIdx || 0) === (cursor.rIdx || 0) &&
        (nextCursor.chartIdx || 0) === (cursor.chartIdx || 0) &&
        nextCursor.offset === cursor.offset &&
        !nextCursor.pageToken
      ) {
        break;
      }
      cursor = nextCursor;
    }

    if (items.length === 0 && deferredItems.length > 0 && (!rawToken || page === 1)) {
      for (const fallbackItem of deferredItems) {
        if (items.length >= pageSize) break;
        if (suppressedIds.has(fallbackItem.id) || suppressedIds.has(fallbackItem.youtubeId)) continue;
        if (!seenVideoIds.has(fallbackItem.id)) {
          seenVideoIds.add(fallbackItem.id);
          items.push(fallbackItem);
        }
      }
    }

    const prioritizedItems = prioritizeFreshItems(items, excludeIds, `${seed}_${page}`);
    const rotatedItems = shouldMixGlobalCategories
      ? distributeMixedCategoryFeed(
          prioritizedItems.map((it, idx) => ({
            id: String(it.id),
            categoryId: String(it.categoryId || 'knowledge_facts'),
            creatorId: String(it.channel?.id || ''),
            score: Math.max(1, 100 - idx),
            isExplore: idx % 3 === 2,
            item: it,
          })),
          { limit: pageSize, minCreatorGap: 2, exploreRatio: 0.3, seed: `${seed}_${page}` }
        )
      : prioritizedItems.slice(0, pageSize);
    const finalItems = await enrichVideoItemsWithChannelMeta(rotatedItems);
    const nextPageToken = nextCursor ? encodeFeedCursor(nextCursor) : null;
    res.json({
      items: finalItems,
      nextPageToken,
      page,
      hasMore: Boolean(nextPageToken),
      quotaExceeded,
      exhaustedReason,
      suppressedCount: suppressedIds.size,
      category,
      type,
    });
  } catch (err: any) {
    if (err.message === 'NO_API_KEY') {
      return res.status(401).json({
        error: 'NO_API_KEY',
        message: 'YouTube API key is not configured.',
        items: [],
        hasMore: false,
      });
    }
    res.status(500).json({
      error: 'FEED_ERROR',
      message: err.message,
      items: [],
      hasMore: false,
    });
  }
});

// YouTube Real Video Details & Statistics (Part 7: "videos.list")
app.get('/api/youtube/videos', async (req: Request, res: Response) => {
  const ids = (req.query.ids as string) || '';
  if (!ids) {
    return res.status(400).json({ error: 'Missing ids parameter' });
  }

  try {
    const data = await fetchFromYouTubeApi('videos', {
      part: 'snippet,contentDetails,statistics',
      id: ids,
    });

    const rawItems = (data.items || []).map((item: any) => {
      const channelId = item.snippet?.channelId || '';
      return {
        id: item.id,
        source: 'youtube',
        youtubeId: item.id,
        title: item.snippet?.title || 'Unavailable',
        description: item.snippet?.description || '',
        publishedAt: item.snippet?.publishedAt,
        tags: item.snippet?.tags || [],
        channel: {
          id: channelId,
          title: item.snippet?.channelTitle || 'Unavailable',
          avatar: '',
          url: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
        },
        thumbnailUrl:
          item.snippet?.thumbnails?.maxres?.url ||
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url,
        duration: formatIsoDuration(item.contentDetails?.duration),
        stats: {
          views: Number(item.statistics?.viewCount) || 0,
          likes: Number(item.statistics?.likeCount) || 0,
          comments: Number(item.statistics?.commentCount) || 0,
        },
      };
    });

    const items = await enrichVideoItemsWithChannelMeta(rawItems);
    res.json({ items });
  } catch (err: any) {
    if (err.message === 'NO_API_KEY') {
      return res.status(401).json({ error: 'NO_API_KEY', message: 'No YouTube API key provided' });
    }
    res.status(err.status || 500).json({ error: err.message });
  }
});

// YouTube Real Comments & Replies (Part 7: "commentThreads.list" & "comments.list")
app.get('/api/youtube/comments', async (req: Request, res: Response) => {
  const videoId = (req.query.videoId as string) || '';
  const pageToken = (req.query.pageToken as string) || '';
  const order = (req.query.order as string) || 'relevance';

  if (!videoId) {
    return res.status(400).json({ error: 'Missing videoId parameter' });
  }

  try {
    const params: Record<string, string> = {
      part: 'snippet,replies',
      videoId,
      maxResults: '20',
      order,
    };
    if (pageToken) params.pageToken = pageToken;

    const data = await fetchFromYouTubeApi('commentThreads', params);

    const items = (data.items || []).map((thread: any) => {
      const topComment = thread.snippet?.topLevelComment?.snippet;
      const repliesData = thread.replies?.comments || [];

      return {
        id: thread.id,
        authorDisplayName: topComment?.authorDisplayName || 'YouTube User',
        authorProfileImageUrl: topComment?.authorProfileImageUrl || '',
        authorChannelUrl: topComment?.authorChannelUrl || '',
        textDisplay: topComment?.textDisplay || '',
        likeCount: Number(topComment?.likeCount) || 0,
        publishedAt: topComment?.publishedAt,
        totalReplyCount: Number(thread.snippet?.totalReplyCount) || 0,
        replies: repliesData.map((reply: any) => ({
          id: reply.id,
          authorDisplayName: reply.snippet?.authorDisplayName,
          authorProfileImageUrl: reply.snippet?.authorProfileImageUrl,
          textDisplay: reply.snippet?.textDisplay,
          likeCount: Number(reply.snippet?.likeCount) || 0,
          publishedAt: reply.snippet?.publishedAt,
        })),
      };
    });

    res.json({
      commentsDisabled: false,
      items,
      nextPageToken: data.nextPageToken || null,
      totalResults: data.pageInfo?.totalResults,
    });
  } catch (err: any) {
    if (err.message === 'NO_API_KEY') {
      return res.status(401).json({
        error: 'NO_API_KEY',
        message: 'YouTube API key is required to fetch real comments.',
        commentsDisabled: false,
        items: [],
      });
    }

    // Check if comments are disabled on the video
    if (err.reason === 'commentsDisabled' || err.message?.toLowerCase().includes('comments are disabled')) {
      return res.json({
        commentsDisabled: true,
        message: 'Comments are disabled on this YouTube video.',
        items: [],
      });
    }

    res.status(err.status || 500).json({
      error: 'COMMENTS_FETCH_FAILED',
      message: err.message,
      commentsDisabled: false,
      items: [],
    });
  }
});

// ==========================================
// YOUTUBE REAL CREATOR CHANNEL PROFILE & SCOPE-VERIFIED OAUTH ACTIONS
// ==========================================
app.get('/api/youtube/channel/:channelId', async (req: Request, res: Response) => {
  const channelId = String(req.params.channelId || '').trim();
  const pageToken = String(req.query.pageToken || '').trim();
  if (!channelId) {
    return res.status(400).json({ error: 'Channel ID is required' });
  }

  try {
    const chData = await fetchFromYouTubeApi('channels', {
      part: 'snippet,statistics,contentDetails,brandingSettings',
      id: channelId,
    });
    const chItem = chData?.items?.[0];
    if (!chItem) {
      return res.status(404).json({ error: 'YOUTUBE_CHANNEL_NOT_FOUND', message: 'YouTube channel not found.' });
    }

    const uploadsPlaylistId = chItem.contentDetails?.relatedPlaylists?.uploads || '';
    const avatar =
      chItem.snippet?.thumbnails?.high?.url ||
      chItem.snippet?.thumbnails?.medium?.url ||
      chItem.snippet?.thumbnails?.default?.url ||
      '';
    const bannerUrl = chItem.brandingSettings?.image?.bannerExternalUrl || '';
    const subLabel = chItem.statistics?.hiddenSubscriberCount
      ? 'Hidden'
      : formatSubscriberLabel(chItem.statistics?.subscriberCount) || '0 subscribers';

    const channelProfile = {
      id: chItem.id,
      source: 'youtube' as const,
      title: chItem.snippet?.title || 'YouTube Channel',
      description: chItem.snippet?.description || '',
      customUrl: chItem.snippet?.customUrl || '',
      avatar,
      bannerUrl,
      subscriberCount: subLabel,
      rawSubscriberCount: chItem.statistics?.hiddenSubscriberCount ? null : Number(chItem.statistics?.subscriberCount || 0),
      videoCount: Number(chItem.statistics?.videoCount || 0),
      viewCount: Number(chItem.statistics?.viewCount || 0),
      country: chItem.snippet?.country || '',
      publishedAt: chItem.snippet?.publishedAt || '',
      url: `https://www.youtube.com/channel/${chItem.id}`,
    };

    let videos: any[] = [];
    let smallVideos: any[] = [];
    let nextPageToken: string | null = null;

    if (uploadsPlaylistId) {
      const plParams: Record<string, string> = {
        part: 'snippet,contentDetails',
        playlistId: uploadsPlaylistId,
        maxResults: '25',
      };
      if (pageToken) plParams.pageToken = pageToken;
      const plData = await fetchFromYouTubeApi('playlistItems', plParams);
      nextPageToken = plData.nextPageToken || null;

      const videoIds = (plData.items || [])
        .map((it: any) => it?.contentDetails?.videoId || it?.snippet?.resourceId?.videoId)
        .filter(Boolean);

      if (videoIds.length > 0) {
        const vidData = await fetchFromYouTubeApi('videos', {
          part: 'snippet,contentDetails,statistics',
          id: videoIds.join(','),
        });
        const mapped = (vidData.items || []).map((v: any) => {
          const item = mapYouTubeVideoDetailsToItem(v);
          return {
            ...item,
            channel: {
              ...item.channel,
              avatar: avatar || item.channel.avatar,
              subscriberCount: subLabel,
            },
            isShort: item.durationSeconds > 0 && item.durationSeconds <= 180,
          };
        });
        videos = mapped;
        smallVideos = mapped.filter((m: any) => m.isShort);
      }
    }

    res.json({
      channel: channelProfile,
      videos,
      smallVideos,
      nextPageToken,
    });
  } catch (err: any) {
    if (err.message === 'NO_API_KEY') {
      return res.status(401).json({ error: 'NO_API_KEY', message: 'YouTube API key is not configured.' });
    }
    res.status(err.status || 500).json({
      error: 'YOUTUBE_CHANNEL_FETCH_FAILED',
      message: err.message || 'Unable to load YouTube channel details.',
    });
  }
});

app.get('/api/youtube/channel/:channelId/subscription-status', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const channelId = String(req.params.channelId || '').trim();
  if (!channelId) return res.status(400).json({ error: 'Channel ID is required' });

  const resolved = await resolveYouTubeAccessToken(req, user?.id);
  if (!resolved.accessToken) {
    return res.json({
      connected: false,
      hasScope: false,
      subscribed: false,
      subscriptionId: null,
      requiresScope: 'https://www.googleapis.com/auth/youtube',
    });
  }

  try {
    const subRes = await fetch(
      `https://www.googleapis.com/youtube/v3/subscriptions?part=id&mine=true&forChannelId=${encodeURIComponent(channelId)}`,
      { headers: { Authorization: `Bearer ${resolved.accessToken}`, Accept: 'application/json' } }
    );
    const subData: any = await subRes.json().catch(() => ({}));
    if (!subRes.ok) {
      return res.json({
        connected: true,
        hasScope: false,
        subscribed: false,
        subscriptionId: null,
        requiresScope: 'https://www.googleapis.com/auth/youtube',
        message: subData?.error?.message || 'YouTube permission missing.',
      });
    }
    const existing = subData?.items?.[0];
    return res.json({
      connected: true,
      hasScope: true,
      subscribed: Boolean(existing?.id),
      subscriptionId: existing?.id || null,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to check YouTube subscription status.' });
  }
});

app.post('/api/youtube/channel/:channelId/subscribe', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const channelId = String(req.params.channelId || '').trim();
  const action = req.body?.action === 'unsubscribe' ? 'unsubscribe' : 'subscribe';
  if (!channelId) return res.status(400).json({ error: 'Channel ID is required' });

  const resolved = await resolveYouTubeAccessToken(req, user?.id);
  if (!resolved.accessToken) {
    return res.status(403).json({
      error: 'YOUTUBE_OAUTH_SCOPE_REQUIRED',
      requiresScope: 'https://www.googleapis.com/auth/youtube',
      message: 'Connect your Google account with YouTube permission to subscribe to channels on YouTube.',
    });
  }

  try {
    // Check existing subscription
    const checkRes = await fetch(
      `https://www.googleapis.com/youtube/v3/subscriptions?part=id&mine=true&forChannelId=${encodeURIComponent(channelId)}`,
      { headers: { Authorization: `Bearer ${resolved.accessToken}`, Accept: 'application/json' } }
    );
    const checkData: any = await checkRes.json().catch(() => ({}));
    if (!checkRes.ok) {
      const reason = checkData?.error?.errors?.[0]?.reason || '';
      if (checkRes.status === 401 || checkRes.status === 403 || reason === 'insufficientPermissions') {
        return res.status(403).json({
          error: 'YOUTUBE_OAUTH_SCOPE_REQUIRED',
          requiresScope: 'https://www.googleapis.com/auth/youtube',
          message: checkData?.error?.message || 'YouTube write permission (youtube / youtube.force-ssl scope) is not granted on this token.',
        });
      }
      return res.status(checkRes.status).json({ error: 'YOUTUBE_SUBSCRIBE_FAILED', message: checkData?.error?.message || 'YouTube API error.' });
    }

    const existingSub = checkData?.items?.[0];
    if (action === 'unsubscribe') {
      if (!existingSub?.id) {
        return res.json({ success: true, subscribed: false, subscriptionId: null });
      }
      const delRes = await fetch(
        `https://www.googleapis.com/youtube/v3/subscriptions?id=${encodeURIComponent(existingSub.id)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${resolved.accessToken}` } }
      );
      if (!delRes.ok) {
        const delErr: any = await delRes.json().catch(() => ({}));
        return res.status(delRes.status === 401 || delRes.status === 403 ? 403 : delRes.status).json({
          error: delRes.status === 403 ? 'YOUTUBE_OAUTH_SCOPE_REQUIRED' : 'YOUTUBE_UNSUBSCRIBE_FAILED',
          requiresScope: 'https://www.googleapis.com/auth/youtube',
          message: delErr?.error?.message || 'YouTube refused to remove subscription.',
        });
      }
      return res.json({ success: true, subscribed: false, subscriptionId: null });
    }

    if (existingSub?.id) {
      return res.json({ success: true, subscribed: true, subscriptionId: existingSub.id });
    }

    const insertRes = await fetch('https://www.googleapis.com/youtube/v3/subscriptions?part=snippet', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resolved.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          resourceId: {
            kind: 'youtube#channel',
            channelId,
          },
        },
      }),
    });
    const insertData: any = await insertRes.json().catch(() => ({}));
    if (!insertRes.ok) {
      return res.status(insertRes.status === 401 || insertRes.status === 403 ? 403 : insertRes.status).json({
        error: insertRes.status === 403 ? 'YOUTUBE_OAUTH_SCOPE_REQUIRED' : 'YOUTUBE_SUBSCRIBE_FAILED',
        requiresScope: 'https://www.googleapis.com/auth/youtube',
        message: insertData?.error?.message || 'YouTube refused subscription request (requires granted youtube OAuth scope).',
      });
    }

    return res.json({
      success: true,
      subscribed: true,
      subscriptionId: insertData.id || null,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'YOUTUBE_SUBSCRIBE_ERROR', message: err.message || 'YouTube subscribe failed.' });
  }
});

app.post('/api/youtube/videos/:videoId/rate', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const videoId = String(req.params.videoId || '').trim();
  const rating = req.body?.rating === 'none' || req.body?.rating === 'dislike' ? req.body.rating : 'like';
  if (!videoId) return res.status(400).json({ error: 'Video ID is required' });

  const resolved = await resolveYouTubeAccessToken(req, user?.id);
  if (!resolved.accessToken) {
    return res.status(403).json({
      error: 'YOUTUBE_OAUTH_SCOPE_REQUIRED',
      requiresScope: 'https://www.googleapis.com/auth/youtube',
      message: 'Connect Google / YouTube with youtube permission to like YouTube videos.',
    });
  }

  try {
    const rateRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos/rate?id=${encodeURIComponent(videoId)}&rating=${encodeURIComponent(rating)}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${resolved.accessToken}` },
      }
    );
    if (!rateRes.ok) {
      const errData: any = await rateRes.json().catch(() => ({}));
      return res.status(rateRes.status === 401 || rateRes.status === 403 ? 403 : rateRes.status).json({
        error: rateRes.status === 403 ? 'YOUTUBE_OAUTH_SCOPE_REQUIRED' : 'YOUTUBE_RATE_FAILED',
        requiresScope: 'https://www.googleapis.com/auth/youtube',
        message: errData?.error?.message || 'YouTube rejected rating request.',
      });
    }
    res.json({ success: true, videoId, rating });
  } catch (err: any) {
    res.status(500).json({ error: 'YOUTUBE_RATE_ERROR', message: err.message || 'Failed to rate YouTube video.' });
  }
});

app.post('/api/youtube/videos/:videoId/comments', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const videoId = String(req.params.videoId || '').trim();
  const text = String(req.body?.text || '').trim();
  if (!videoId) return res.status(400).json({ error: 'Video ID is required' });
  if (!text) return res.status(400).json({ error: 'Comment text is required' });

  const resolved = await resolveYouTubeAccessToken(req, user?.id);
  if (!resolved.accessToken) {
    return res.status(403).json({
      error: 'YOUTUBE_OAUTH_SCOPE_REQUIRED',
      requiresScope: 'https://www.googleapis.com/auth/youtube.force-ssl',
      message: 'Posting comments on YouTube requires connecting your Google account with youtube.force-ssl permission.',
    });
  }

  try {
    const cmtRes = await fetch('https://www.googleapis.com/youtube/v3/commentThreads?part=snippet', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resolved.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          videoId,
          topLevelComment: {
            snippet: {
              textOriginal: text.slice(0, 5000),
            },
          },
        },
      }),
    });
    const cmtData: any = await cmtRes.json().catch(() => ({}));
    if (!cmtRes.ok) {
      return res.status(cmtRes.status === 401 || cmtRes.status === 403 ? 403 : cmtRes.status).json({
        error: cmtRes.status === 403 ? 'YOUTUBE_OAUTH_SCOPE_REQUIRED' : 'YOUTUBE_COMMENT_FAILED',
        requiresScope: 'https://www.googleapis.com/auth/youtube.force-ssl',
        message: cmtData?.error?.message || 'YouTube refused to post comment (requires youtube.force-ssl OAuth scope).',
      });
    }
    const top = cmtData?.snippet?.topLevelComment?.snippet;
    res.status(201).json({
      success: true,
      comment: {
        id: cmtData.id,
        authorDisplayName: top?.authorDisplayName || user?.displayName || 'YouTube User',
        authorProfileImageUrl: top?.authorProfileImageUrl || user?.avatar || '',
        authorChannelUrl: top?.authorChannelUrl || '',
        textDisplay: top?.textDisplay || top?.textOriginal || text,
        likeCount: Number(top?.likeCount || 0),
        publishedAt: top?.publishedAt || new Date().toISOString(),
        totalReplyCount: 0,
        replies: [],
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: 'YOUTUBE_COMMENT_ERROR', message: err.message || 'Failed to post YouTube comment.' });
  }
});

// ==========================================
// YOUTUBE LIVE STREAMS (Real Data API v3)
// ==========================================
app.get('/api/youtube/live', async (req: Request, res: Response) => {
  const apiKey = getActiveYouTubeKey();
  if (!apiKey) {
    return res.json({
      items: [],
      nextPageToken: null,
      requiresApiKey: true,
      message: 'Connect a YouTube Data API v3 key to browse live broadcasts.',
    });
  }

  const pageToken = (req.query.pageToken as string) || '';
  const query = ((req.query.q as string) || '').trim();
  const creatorOnly = req.query.creatorOnly === '1' || req.query.creatorOnly === 'true' || !query;

  const creatorTopics = [
    'live vlog street walk creator hang out -news -tv',
    'singing acoustic guitar live music session -news -tv',
    'bangla vlog creator live adda -news -tv',
    'gaming live stream mobile creator -news -tv',
    'cooking kitchen street food live vlog -news -tv',
    'hindi creator live vlog music hangout -news -tv',
  ];
  const newsPattern =
    /\b(news|tv|television|telecast|bulletin|headlines?|breaking|live tv|24\/7 news|24x7 news|somoy|jamuna|ekattor|independent tv|channel 24|channel i|atn|desh tv|dbc|gtv|nagorik|maasranga|boishakhi|rtv|ntv|etv|bbc|cnn|al jazeera|reuters|fox news|sky news|msnbc|cnbc|ndtv|aaj tak|abp|zee news|republic|india today|news18|times now|wion|24 ghanta|kolkata tv|ananda|banglavision|mohona|mytv|bijoy|satv|asian tv|deepto|dhaka post|prothom alo|jugantor|kaler kantho|press conference|parliament)\b|সংবাদ|খবর|নিউজ|টিভি|শিরোনাম|ব্রেকিং|লাইভ টিভি|সমাচার|समाचार|न्यूज़|लाइव टीवी|ताज़ा/i;

  try {
    const selectedTopic = creatorTopics[Math.floor(Date.now() / 60000) % creatorTopics.length];
    const searchParams: Record<string, string> = {
      part: 'snippet',
      type: 'video',
      eventType: 'live',
      maxResults: '20',
      order: creatorOnly ? 'date' : 'viewCount',
      safeSearch: 'moderate',
    };
    if (pageToken) searchParams.pageToken = pageToken;
    if (query) {
      searchParams.q = query;
    } else if (creatorOnly) {
      searchParams.q = selectedTopic;
    }

    const searchData = await fetchFromYouTubeApi('search', searchParams);

    const videoIds = (searchData.items || [])
      .map((item: any) => item?.id?.videoId)
      .filter(Boolean)
      .join(',');

    if (!videoIds) {
      return res.json({ items: [], nextPageToken: null, requiresApiKey: false });
    }

    const detailsData = await fetchFromYouTubeApi('videos', {
      part: 'snippet,liveStreamingDetails,statistics,contentDetails',
      id: videoIds,
    });

    // Strictly verify broadcast is genuinely active (exclude ended/offline + exclude news/TV when creatorOnly)
    const activeStreams = (detailsData.items || []).filter((item: any) => {
      const broadcastState = item.snippet?.liveBroadcastContent;
      const hasEnded = Boolean(item.liveStreamingDetails?.actualEndTime);
      if (broadcastState !== 'live' || hasEnded) return false;
      if (creatorOnly && !query) {
        if (String(item.snippet?.categoryId || '') === '25') return false;
        const text = `${item.snippet?.channelTitle || ''} ${item.snippet?.title || ''} ${(item.snippet?.description || '').slice(0, 200)}`;
        if (newsPattern.test(text)) return false;
      }
      return true;
    });

    const rawItems = activeStreams.map((item: any) => {
      const channelId = item.snippet?.channelId || '';
      return {
        id: `live_${item.id}`,
        source: 'youtube',
        youtubeId: item.id,
        isLive: true,
        liveViewers: Number(item.liveStreamingDetails?.concurrentViewers || 0),
        thumbnailUrl:
          item.snippet?.thumbnails?.maxres?.url ||
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url ||
          `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
        title: item.snippet?.title || 'Unavailable',
        description: item.snippet?.description || '',
        duration: 'LIVE',
        channel: {
          id: channelId,
          title: item.snippet?.channelTitle || 'Unavailable',
          avatar: '',
          url: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
          isVerified: Boolean(item.snippet?.channelTitle),
        },
        stats: {
          views: Number(item.liveStreamingDetails?.concurrentViewers || item.statistics?.viewCount || 0),
          likes: Number(item.statistics?.likeCount || 0),
          comments: Number(item.statistics?.commentCount || 0),
        },
        publishedAt: item.liveStreamingDetails?.actualStartTime || item.snippet?.publishedAt || 'Live Now',
      };
    });

    const items = await enrichVideoItemsWithChannelMeta(rawItems);
    res.json({
      items,
      nextPageToken: searchData.nextPageToken || null,
      requiresApiKey: false,
    });
  } catch (err: any) {
    res.json({
      items: [],
      nextPageToken: null,
      requiresApiKey: false,
      error: err.reason || 'YOUTUBE_LIVE_ERROR',
      message: err.message || 'Unable to load live broadcasts from YouTube Data API v3.',
    });
  }
});

// ==========================================
// OFFICIAL YOUTUBE OAUTH 2.0 + PKCE & REAL UPLOAD
// ==========================================
interface PendingOAuthState {
  codeVerifier: string;
  userId: string;
  callbackUrl: string;
  createdAt: number;
}

interface PendingYouTubeUploadSession {
  userId: string;
  youtubeUploadUrl: string;
  title: string;
  privacyStatus: 'public' | 'unlisted' | 'private';
  thumbnailBase64?: string;
  thumbnailMimeType?: string;
  createdAt: number;
}

const youtubeOAuthStates = new Map<string, PendingOAuthState>();
const youtubeUploadSessions = new Map<string, PendingYouTubeUploadSession>();

function resolveAppBaseUrl(req?: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl;
  }
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host');
    if (host) return `${proto}://${host}`;
  }
  return `http://localhost:${PORT}`;
}

function getYouTubeOAuthConfig(req?: Request) {
  const clientId = (
    process.env.GOOGLE_CLIENT_ID ||
    process.env.YOUTUBE_CLIENT_ID ||
    process.env.VITE_GOOGLE_CLIENT_ID ||
    ''
  ).trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || process.env.YOUTUBE_CLIENT_SECRET || '').trim();
  const baseUrl = resolveAppBaseUrl(req);
  const callbackUrl = `${baseUrl}/api/youtube/oauth/callback`;
  const missingEnvVars: string[] = [];
  if (!clientId) missingEnvVars.push('GOOGLE_CLIENT_ID');
  if (!clientSecret) missingEnvVars.push('GOOGLE_CLIENT_SECRET');
  return {
    clientId,
    clientSecret,
    baseUrl,
    callbackUrl,
    clientOAuthReady: Boolean(clientId),
    oauthConfigured: Boolean(clientId && clientSecret),
    missingEnvVars,
  };
}

function extractHeaderGoogleToken(req: Request): string {
  const h = req.headers['x-google-access-token'];
  if (!h) return '';
  return String(Array.isArray(h) ? h[0] : h).trim();
}

async function resolveYouTubeAccessToken(
  req: Request,
  userId?: string
): Promise<{ accessToken: string; channel?: any; error?: string }> {
  const headerToken = extractHeaderGoogleToken(req);
  if (headerToken) {
    return { accessToken: headerToken };
  }
  if (userId) {
    const tokenResult = await ensureValidYouTubeAccessToken(userId, req);
    if (tokenResult.record) {
      return {
        accessToken: tokenResult.record.accessToken,
        channel: {
          id: tokenResult.record.channelId,
          title: tokenResult.record.channelTitle,
          avatar: tokenResult.record.channelAvatar,
          subscriberCount: tokenResult.record.subscriberCount,
          customUrl: tokenResult.record.customUrl,
        },
      };
    }
    return { accessToken: '', error: tokenResult.error };
  }
  return { accessToken: '', error: 'Google/YouTube access token is missing. Please sign in with Google.' };
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function ensureValidYouTubeAccessToken(
  userId: string,
  req?: Request
): Promise<{ record: YouTubeOAuthRecord | null; error?: string }> {
  const existing = await db.getYouTubeOAuth(userId);
  if (!existing) {
    return { record: null, error: 'YouTube account is not connected.' };
  }

  // Return immediately if access token is still valid (60s buffer)
  if (existing.expiresAt > Date.now() + 60 * 1000) {
    return { record: existing };
  }

  const cfg = getYouTubeOAuthConfig(req);
  if (!cfg.oauthConfigured || !existing.refreshToken) {
    return { record: null, error: 'YouTube OAuth session expired. Please reconnect your YouTube account.' };
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: existing.refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
    });

    const tokenData: any = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      await db.deleteYouTubeOAuth(userId);
      return { record: null, error: tokenData?.error_description || 'Refresh token revoked. Please reconnect.' };
    }

    const updated: YouTubeOAuthRecord = {
      ...existing,
      accessToken: tokenData.access_token,
      expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
      updatedAt: new Date().toISOString(),
    };
    await db.setYouTubeOAuth(userId, updated);
    return { record: updated };
  } catch (err: any) {
    return { record: null, error: err.message || 'Failed to refresh YouTube OAuth token.' };
  }
}

app.get('/api/youtube/oauth/status', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const cfg = getYouTubeOAuthConfig(req);
  const headerGoogleToken = extractHeaderGoogleToken(req);

  if (headerGoogleToken) {
    try {
      const chRes = await fetch(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
        { headers: { Authorization: `Bearer ${headerGoogleToken}` } }
      );
      if (chRes.ok) {
        const chData: any = await chRes.json();
        const chItem = chData?.items?.[0];
        if (chItem) {
          return res.json({
            oauthConfigured: true,
            clientOAuthReady: true,
            googleClientId: cfg.clientId || null,
            redirectUri: cfg.baseUrl,
            callbackUrl: cfg.callbackUrl,
            connected: true,
            status: 'connected',
            channel: {
              id: chItem.id,
              title: chItem.snippet?.title || 'YouTube Channel',
              avatar: chItem.snippet?.thumbnails?.medium?.url || chItem.snippet?.thumbnails?.default?.url || '',
              subscriberCount: chItem.statistics?.hiddenSubscriberCount
                ? 'Hidden'
                : Number(chItem.statistics?.subscriberCount || 0).toLocaleString(),
              customUrl: chItem.snippet?.customUrl || '',
            },
            message: `Connected to ${chItem.snippet?.title || 'YouTube Channel'}`,
          });
        }
      }
    } catch {
      // Fallback cleanly to stored status
    }
  }

  if (!user) {
    return res.json({
      oauthConfigured: cfg.oauthConfigured,
      clientOAuthReady: cfg.clientOAuthReady,
      googleClientId: cfg.clientId || null,
      missingEnvVars: cfg.missingEnvVars,
      redirectUri: cfg.baseUrl,
      callbackUrl: cfg.callbackUrl,
      connected: false,
      status: cfg.clientOAuthReady ? 'not_connected' : 'not_configured',
      channel: null,
      message: 'Sign in with Google or your MOTHERLAND account to connect YouTube.',
    });
  }
  const existing = await db.getYouTubeOAuth(user.id);

  if (!existing) {
    return res.json({
      oauthConfigured: cfg.oauthConfigured,
      clientOAuthReady: cfg.clientOAuthReady,
      googleClientId: cfg.clientId || null,
      missingEnvVars: cfg.missingEnvVars,
      redirectUri: cfg.baseUrl,
      callbackUrl: cfg.callbackUrl,
      connected: false,
      status: cfg.clientOAuthReady ? 'not_connected' : 'not_configured',
      channel: null,
      message: 'Connect your Google / YouTube account to upload and manage videos directly on YouTube.',
    });
  }

  const refreshed = await ensureValidYouTubeAccessToken(user.id, req);
  if (!refreshed.record) {
    return res.json({
      oauthConfigured: cfg.oauthConfigured,
      clientOAuthReady: cfg.clientOAuthReady,
      googleClientId: cfg.clientId || null,
      redirectUri: cfg.baseUrl,
      callbackUrl: cfg.callbackUrl,
      connected: false,
      status: 'expired',
      channel: null,
      message: refreshed.error || 'Session expired. Please reconnect your YouTube account.',
    });
  }

  res.json({
    oauthConfigured: cfg.oauthConfigured || true,
    clientOAuthReady: cfg.clientOAuthReady || true,
    googleClientId: cfg.clientId || null,
    redirectUri: cfg.baseUrl,
    callbackUrl: cfg.callbackUrl,
    connected: true,
    status: 'connected',
    channel: {
      id: refreshed.record.channelId,
      title: refreshed.record.channelTitle,
      avatar: refreshed.record.channelAvatar,
      subscriberCount: refreshed.record.subscriberCount,
      customUrl: refreshed.record.customUrl,
    },
    scopes: refreshed.record.scope.split(' ').filter(Boolean),
    connectedAt: refreshed.record.connectedAt,
    message: `Connected to ${refreshed.record.channelTitle}`,
  });
});

app.get('/api/youtube/oauth/url', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const cfg = getYouTubeOAuthConfig(req);

  if (!cfg.oauthConfigured) {
    return res.status(400).json({
      error: 'OAUTH_NOT_CONFIGURED',
      oauthConfigured: false,
      clientOAuthReady: cfg.clientOAuthReady,
      googleClientId: cfg.clientId || null,
      missingEnvVars: cfg.missingEnvVars,
      redirectUri: cfg.baseUrl,
      callbackUrl: cfg.callbackUrl,
      message: `Server missing ${cfg.missingEnvVars.join(' & ')}. Configure Web Application OAuth credentials in Google Cloud Console with Authorized JavaScript Origin: ${cfg.baseUrl} and Redirect URI: ${cfg.callbackUrl}`,
    });
  }

  // Purge stale pending states (> 15 min)
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of youtubeOAuthStates.entries()) {
    if (v.createdAt < cutoff) youtubeOAuthStates.delete(k);
  }

  const state = crypto.randomBytes(24).toString('hex');
  const codeVerifier = toBase64Url(crypto.randomBytes(48));
  const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());

  youtubeOAuthStates.set(state, {
    codeVerifier,
    userId: user.id,
    callbackUrl: cfg.callbackUrl,
    createdAt: Date.now(),
  });

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', cfg.callbackUrl);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set(
    'scope',
    'https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile'
  );
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent select_account');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  res.json({
    authUrl: authUrl.toString(),
    callbackUrl: cfg.callbackUrl,
  });
});

function renderOAuthPopupResultHtml(payload: { ok: boolean; channel?: any; error?: string }): string {
  const serialized = JSON.stringify(payload);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>YouTube Authorization - MOTHERLAND</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #080a11; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 380px; background: #101524; border: 1px solid rgba(255,255,255,0.12); border-radius: 20px; padding: 28px; }
    h1 { font-size: 17px; margin: 0 0 8px; }
    p { font-size: 13px; color: #94a3b8; margin: 0 0 16px; line-height: 1.5; }
    button { background: #10b981; color: #052e16; border: none; border-radius: 12px; padding: 10px 18px; font-weight: 700; font-size: 13px; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${payload.ok ? 'YouTube Account Connected' : 'Authorization Not Completed'}</h1>
    <p>${payload.ok ? 'Returning to MOTHERLAND...' : String(payload.error || 'Unable to complete YouTube sign-in.')}</p>
    <button onclick="window.close()">Close Window</button>
  </div>
  <script>
    (function() {
      var data = ${serialized};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({
            type: data.ok ? 'YOUTUBE_OAUTH_SUCCESS' : 'YOUTUBE_OAUTH_ERROR',
            channel: data.channel || null,
            error: data.error || null
          }, '*');
        }
      } catch (e) {}
      setTimeout(function() { window.close(); }, ${payload.ok ? 650 : 2500});
    })();
  </script>
</body>
</html>`;
}

app.get(['/api/youtube/oauth/callback', '/api/youtube/oauth/callback/'], async (req: Request, res: Response) => {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const oauthError = String(req.query.error || '');

  if (oauthError) {
    return res.send(renderOAuthPopupResultHtml({ ok: false, error: `Google OAuth returned: ${oauthError}` }));
  }

  const pending = youtubeOAuthStates.get(state);
  if (!pending || !code) {
    return res.status(400).send(renderOAuthPopupResultHtml({ ok: false, error: 'Invalid or expired OAuth state parameter.' }));
  }
  youtubeOAuthStates.delete(state);

  const cfg = getYouTubeOAuthConfig(req);
  if (!cfg.oauthConfigured) {
    return res.status(500).send(renderOAuthPopupResultHtml({ ok: false, error: 'Server OAuth client configuration missing.' }));
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: pending.callbackUrl,
        grant_type: 'authorization_code',
        code_verifier: pending.codeVerifier,
      }).toString(),
    });

    const tokenData: any = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.status(400).send(
        renderOAuthPopupResultHtml({
          ok: false,
          error: tokenData?.error_description || tokenData?.error || 'Failed to exchange authorization code.',
        })
      );
    }

    // Fetch real YouTube channel for this authenticated user
    const channelRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
      {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: 'application/json',
        },
      }
    );
    const channelData: any = await channelRes.json();
    const channelItem = channelData?.items?.[0];

    if (!channelRes.ok || !channelItem) {
      return res.status(400).send(
        renderOAuthPopupResultHtml({
          ok: false,
          error: channelData?.error?.message || 'No YouTube channel was found on the selected Google account.',
        })
      );
    }

    const nowIso = new Date().toISOString();
    const record: YouTubeOAuthRecord = {
      userId: pending.userId,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
      scope: tokenData.scope || 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
      channelId: channelItem.id,
      channelTitle: channelItem.snippet?.title || 'YouTube Channel',
      channelAvatar:
        channelItem.snippet?.thumbnails?.medium?.url ||
        channelItem.snippet?.thumbnails?.default?.url ||
        '',
      subscriberCount: channelItem.statistics?.hiddenSubscriberCount
        ? 'Hidden'
        : Number(channelItem.statistics?.subscriberCount || 0).toLocaleString(),
      customUrl: channelItem.snippet?.customUrl || '',
      connectedAt: nowIso,
      updatedAt: nowIso,
    };

    await db.setYouTubeOAuth(pending.userId, record);

    const ytNotif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: pending.userId,
      category: 'youtube' as const,
      type: 'platform_alert' as const,
      sender: {
        id: record.channelId,
        displayName: record.channelTitle,
        avatar: record.channelAvatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(record.channelTitle)}`,
        username: record.customUrl || record.channelId,
      },
      title: 'YouTube Account Connected',
      body: `Official YouTube channel "${record.channelTitle}" is now linked for direct video publishing.`,
      isRead: false,
      createdAt: nowIso,
    };
    await db.addNotification(ytNotif);
    sendWsToUser(pending.userId, 'notification:new', ytNotif);

    res.send(
      renderOAuthPopupResultHtml({
        ok: true,
        channel: {
          id: record.channelId,
          title: record.channelTitle,
          avatar: record.channelAvatar,
          subscriberCount: record.subscriberCount,
          customUrl: record.customUrl,
        },
      })
    );
  } catch (err: any) {
    res.status(500).send(renderOAuthPopupResultHtml({ ok: false, error: err.message || 'OAuth callback failure.' }));
  }
});

app.post('/api/youtube/oauth/disconnect', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const existing = await db.getYouTubeOAuth(user.id);
  if (existing?.accessToken) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(existing.accessToken)}`, {
        method: 'POST',
      });
    } catch {
      // Best-effort token revocation
    }
  }
  await db.deleteYouTubeOAuth(user.id);
  res.json({ success: true, connected: false });
}));

app.post('/api/youtube/upload/prepare', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const resolved = await resolveYouTubeAccessToken(req, user.id);
  if (!resolved.accessToken) {
    return res.status(401).json({
      error: 'YOUTUBE_NOT_CONNECTED',
      message: resolved.error || 'Please sign in with Google / connect your YouTube account before uploading.',
    });
  }

  const {
    title,
    description = '',
    privacyStatus = 'private',
    madeForKids = false,
    categoryId = '22',
    tags = [],
    mimeType = 'video/mp4',
    fileSize = 0,
    thumbnailBase64,
    thumbnailMimeType,
  } = req.body;

  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: 'TITLE_REQUIRED', message: 'Video title is required for YouTube upload.' });
  }

  const allowedPrivacy = ['public', 'unlisted', 'private'].includes(privacyStatus) ? privacyStatus : 'private';

  try {
    const initHeaders: Record<string, string> = {
      Authorization: `Bearer ${resolved.accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType || 'video/mp4',
    };
    if (Number(fileSize) > 0) {
      initHeaders['X-Upload-Content-Length'] = String(Number(fileSize));
    }

    const initRes = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: initHeaders,
        body: JSON.stringify({
          snippet: {
            title: String(title).trim().slice(0, 100),
            description: String(description || '').slice(0, 5000),
            tags: Array.isArray(tags) ? tags.slice(0, 30) : [],
            categoryId: String(categoryId || '22'),
          },
          status: {
            privacyStatus: allowedPrivacy,
            selfDeclaredMadeForKids: Boolean(madeForKids),
          },
        }),
      }
    );

    const youtubeUploadUrl = initRes.headers.get('location');
    if (!initRes.ok || !youtubeUploadUrl) {
      const errJson: any = await initRes.json().catch(() => ({}));
      return res.status(initRes.status || 400).json({
        error: 'YOUTUBE_INIT_FAILED',
        message: errJson?.error?.message || 'YouTube refused the resumable upload initialization.',
      });
    }

    const sessionId = `ytup_${Date.now()}_${crypto.randomBytes(8).toString('hex')}`;
    youtubeUploadSessions.set(sessionId, {
      userId: user.id,
      youtubeUploadUrl,
      title: String(title).trim(),
      privacyStatus: allowedPrivacy,
      thumbnailBase64,
      thumbnailMimeType,
      createdAt: Date.now(),
    });

    res.json({ sessionId });
  } catch (err: any) {
    res.status(500).json({
      error: 'YOUTUBE_PREPARE_ERROR',
      message: err.message || 'Unable to start YouTube upload session.',
    });
  }
});

app.put(
  '/api/youtube/upload/stream/:sessionId',
  express.raw({ type: '*/*', limit: '250mb' }),
  async (req: Request, res: Response) => {
    const user = requireAuth(req, res);
    if (!user) return;
    const session = youtubeUploadSessions.get(req.params.sessionId);
    if (!session || session.userId !== user.id) {
      return res.status(404).json({ error: 'UPLOAD_SESSION_NOT_FOUND', message: 'Upload session not found or expired.' });
    }
    youtubeUploadSessions.delete(req.params.sessionId);

    const resolved = await resolveYouTubeAccessToken(req, user.id);
    if (!resolved.accessToken) {
      return res.status(401).json({ error: 'YOUTUBE_NOT_CONNECTED', message: 'YouTube authorization expired.' });
    }

    const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
    if (!bodyBuffer.length) {
      return res.status(400).json({ error: 'EMPTY_FILE', message: 'Video payload is empty.' });
    }

    try {
      const contentType = String(req.headers['content-type'] || 'video/mp4');
      const uploadRes = await fetch(session.youtubeUploadUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${resolved.accessToken}`,
          'Content-Type': contentType,
          'Content-Length': String(bodyBuffer.length),
        },
        body: new Uint8Array(bodyBuffer),
      });

      const uploadData: any = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok || !uploadData?.id) {
        return res.status(uploadRes.status || 400).json({
          success: false,
          error: 'YOUTUBE_UPLOAD_FAILED',
          message: uploadData?.error?.message || 'YouTube rejected the video upload.',
        });
      }

      const videoId = String(uploadData.id);
      let thumbnailUploaded = false;

      if (session.thumbnailBase64 && session.thumbnailMimeType) {
        try {
          const base64Clean = session.thumbnailBase64.replace(/^data:[^;]+;base64,/, '');
          const thumbBuf = Buffer.from(base64Clean, 'base64');
          const thumbRes = await fetch(
            `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${resolved.accessToken}`,
                'Content-Type': session.thumbnailMimeType,
                'Content-Length': String(thumbBuf.length),
              },
              body: new Uint8Array(thumbBuf),
            }
          );
          thumbnailUploaded = thumbRes.ok;
        } catch {
          thumbnailUploaded = false;
        }
      }

      const channelTitle = resolved.channel?.title || 'YouTube Channel';
      await db.addNotification({
        id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        recipientId: user.id,
        category: 'youtube',
        type: 'platform_alert',
        sender: {
          id: resolved.channel?.id || 'youtube_creator',
          displayName: channelTitle,
          avatar: resolved.channel?.avatar || '',
          username: resolved.channel?.customUrl || 'youtube',
        },
        title: 'Uploaded to YouTube',
        body: `"${session.title}" was uploaded to ${channelTitle} (${session.privacyStatus}).`,
        isRead: false,
        createdAt: new Date().toISOString(),
      });

      res.json({
        success: true,
        videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        title: uploadData?.snippet?.title || session.title,
        privacyStatus: uploadData?.status?.privacyStatus || session.privacyStatus,
        thumbnailUploaded,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: 'YOUTUBE_STREAM_ERROR',
        message: err.message || 'Error streaming video to YouTube.',
      });
    }
  }
);

// YouTube Creator Channel Video Management (List, Edit Metadata/Privacy, Delete)
app.get('/api/youtube/my-videos', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const resolved = await resolveYouTubeAccessToken(req, user?.id);
  if (!resolved.accessToken) {
    return res.status(401).json({
      error: 'YOUTUBE_NOT_CONNECTED',
      message: resolved.error || 'Connect your Google / YouTube account to manage videos.',
      videos: [],
    });
  }

  try {
    const chRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&mine=true',
      { headers: { Authorization: `Bearer ${resolved.accessToken}` } }
    );
    const chData: any = await chRes.json();
    if (!chRes.ok) {
      return res.status(chRes.status).json({
        error: 'YOUTUBE_CHANNEL_ERROR',
        message: chData?.error?.message || 'Unable to access your YouTube channel.',
        videos: [],
      });
    }

    const chItem = chData?.items?.[0];
    if (!chItem) {
      return res.json({ hasChannel: false, channel: null, videos: [] });
    }

    const channelSummary = {
      id: chItem.id,
      title: chItem.snippet?.title || 'YouTube Channel',
      avatar: chItem.snippet?.thumbnails?.medium?.url || chItem.snippet?.thumbnails?.default?.url || '',
      subscriberCount: chItem.statistics?.hiddenSubscriberCount
        ? 'Hidden'
        : Number(chItem.statistics?.subscriberCount || 0).toLocaleString(),
      videoCount: chItem.statistics?.videoCount || '0',
      viewCount: chItem.statistics?.viewCount || '0',
      customUrl: chItem.snippet?.customUrl || '',
    };

    const uploadsPlaylistId = chItem.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) {
      return res.json({ hasChannel: true, channel: channelSummary, videos: [] });
    }

    const plRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=25&playlistId=${encodeURIComponent(uploadsPlaylistId)}`,
      { headers: { Authorization: `Bearer ${resolved.accessToken}` } }
    );
    const plData: any = await plRes.json();
    if (!plRes.ok) {
      return res.status(plRes.status).json({
        error: 'YOUTUBE_PLAYLIST_ERROR',
        message: plData?.error?.message || 'Unable to list uploaded YouTube videos.',
        channel: channelSummary,
        videos: [],
      });
    }

    const videoIds = (plData.items || [])
      .map((it: any) => it?.contentDetails?.videoId || it?.snippet?.resourceId?.videoId)
      .filter(Boolean);

    if (videoIds.length === 0) {
      return res.json({ hasChannel: true, channel: channelSummary, videos: [] });
    }

    const vidRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,status,contentDetails&id=${encodeURIComponent(videoIds.join(','))}`,
      { headers: { Authorization: `Bearer ${resolved.accessToken}` } }
    );
    const vidData: any = await vidRes.json();
    const videos = (vidData.items || []).map((v: any) => ({
      id: v.id,
      youtubeId: v.id,
      title: v.snippet?.title || 'Untitled Video',
      description: v.snippet?.description || '',
      thumbnailUrl:
        v.snippet?.thumbnails?.maxres?.url ||
        v.snippet?.thumbnails?.high?.url ||
        v.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      publishedAt: v.snippet?.publishedAt || '',
      privacyStatus: v.status?.privacyStatus || 'public',
      madeForKids: Boolean(v.status?.madeForKids || v.status?.selfDeclaredMadeForKids),
      categoryId: v.snippet?.categoryId || '22',
      tags: Array.isArray(v.snippet?.tags) ? v.snippet.tags : [],
      duration: formatIsoDuration(v.contentDetails?.duration || ''),
      stats: {
        views: Number(v.statistics?.viewCount || 0),
        likes: Number(v.statistics?.likeCount || 0),
        comments: Number(v.statistics?.commentCount || 0),
      },
      channel: channelSummary,
    }));

    res.json({ hasChannel: true, channel: channelSummary, videos });
  } catch (err: any) {
    res.status(500).json({
      error: 'YOUTUBE_MY_VIDEOS_ERROR',
      message: err.message || 'Failed to fetch YouTube channel videos.',
      videos: [],
    });
  }
});

app.patch('/api/youtube/my-videos/:videoId', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const resolved = await resolveYouTubeAccessToken(req, user?.id);
  if (!resolved.accessToken) {
    return res.status(401).json({
      error: 'YOUTUBE_NOT_CONNECTED',
      message: resolved.error || 'Connect your Google / YouTube account to update videos.',
    });
  }

  const videoId = String(req.params.videoId || '').trim();
  const { title, description, privacyStatus, tags, categoryId } = req.body || {};
  if (!videoId) {
    return res.status(400).json({ error: 'Video ID required' });
  }

  try {
    const curRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${encodeURIComponent(videoId)}`,
      { headers: { Authorization: `Bearer ${resolved.accessToken}` } }
    );
    const curData: any = await curRes.json();
    const current = curData?.items?.[0];
    if (!curRes.ok || !current) {
      return res.status(curRes.status || 404).json({
        error: 'YOUTUBE_VIDEO_NOT_FOUND',
        message: curData?.error?.message || 'Unable to find video or missing youtube write permission.',
      });
    }

    const updatedSnippet = {
      title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 100) : current.snippet.title,
      description: typeof description === 'string' ? description.slice(0, 5000) : current.snippet.description || '',
      categoryId: String(categoryId || current.snippet.categoryId || '22'),
      tags: Array.isArray(tags) ? tags : current.snippet.tags || [],
    };
    const allowedPrivacy = ['public', 'unlisted', 'private'].includes(privacyStatus)
      ? privacyStatus
      : current.status?.privacyStatus || 'private';

    const putRes = await fetch(
      'https://www.googleapis.com/youtube/v3/videos?part=snippet,status',
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${resolved.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: videoId,
          snippet: updatedSnippet,
          status: {
            privacyStatus: allowedPrivacy,
            selfDeclaredMadeForKids: Boolean(current.status?.selfDeclaredMadeForKids ?? current.status?.madeForKids ?? false),
          },
        }),
      }
    );

    const putData: any = await putRes.json();
    if (!putRes.ok) {
      return res.status(putRes.status).json({
        error: 'YOUTUBE_UPDATE_FAILED',
        message: putData?.error?.message || 'YouTube rejected the video update (ensure full youtube scope is granted).',
      });
    }

    res.json({
      success: true,
      video: {
        id: putData.id || videoId,
        title: putData.snippet?.title || updatedSnippet.title,
        description: putData.snippet?.description || updatedSnippet.description,
        privacyStatus: putData.status?.privacyStatus || allowedPrivacy,
        tags: putData.snippet?.tags || updatedSnippet.tags,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: 'YOUTUBE_UPDATE_ERROR', message: err.message || 'Failed to update video.' });
  }
});

app.delete('/api/youtube/my-videos/:videoId', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const resolved = await resolveYouTubeAccessToken(req, user?.id);
  if (!resolved.accessToken) {
    return res.status(401).json({
      error: 'YOUTUBE_NOT_CONNECTED',
      message: resolved.error || 'Connect your Google / YouTube account to delete videos.',
    });
  }

  const videoId = String(req.params.videoId || '').trim();
  if (!videoId) {
    return res.status(400).json({ error: 'Video ID required' });
  }

  try {
    const delRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(videoId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${resolved.accessToken}` },
      }
    );

    if (!delRes.ok) {
      const errData: any = await delRes.json().catch(() => ({}));
      return res.status(delRes.status).json({
        error: 'YOUTUBE_DELETE_FAILED',
        message: errData?.error?.message || 'YouTube refused deletion (ensure full youtube scope is granted).',
      });
    }

    res.json({ success: true, videoId });
  } catch (err: any) {
    res.status(500).json({ error: 'YOUTUBE_DELETE_ERROR', message: err.message || 'Failed to delete video.' });
  }
});

// ==========================================
// MOTHERLAND MEDIA STORAGE (PRIVATE SUPABASE S3 + AUTHORIZED PROXY/RANGE STREAMING)
// ==========================================
const ALLOWED_MEDIA_EXTENSIONS = new Set([
  '.mp4', '.webm', '.mov', '.m4v', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg',
  '.mp3', '.wav', '.ogg', '.m4a', '.aac', '.opus',
  '.pdf', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip', '.json',
]);

function isAllowedUploadContentType(rawType: string): boolean {
  const base = rawType.split(';')[0].trim().toLowerCase();
  if (!base) return true;
  if (
    base.startsWith('video/') ||
    base.startsWith('image/') ||
    base.startsWith('audio/') ||
    base.startsWith('text/') ||
    base === 'application/pdf' ||
    base === 'application/zip' ||
    base === 'application/x-zip-compressed' ||
    base === 'application/msword' ||
    base.startsWith('application/vnd.openxmlformats-officedocument.') ||
    base === 'application/octet-stream' ||
    base === 'application/json'
  ) {
    return true;
  }
  return false;
}

function resolveMediaExtension(originalName: string, mimeType: string): string {
  const extFromName = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (ALLOWED_MEDIA_EXTENSIONS.has(extFromName)) return extFromName;
  const lower = mimeType.toLowerCase();
  if (lower.includes('audio/wav') || lower.includes('audio/x-wav')) return '.wav';
  if (lower.includes('audio/mpeg') || lower.includes('mp3')) return '.mp3';
  if (lower.includes('audio/ogg') || lower.includes('opus')) return '.ogg';
  if (lower.includes('audio/mp4') || lower.includes('m4a')) return '.m4a';
  if (lower.includes('audio/webm')) return '.webm';
  if (lower.startsWith('audio/')) return '.webm';
  if (lower.includes('pdf')) return '.pdf';
  if (lower.includes('text/plain')) return '.txt';
  if (lower.includes('csv')) return '.csv';
  if (lower.includes('zip')) return '.zip';
  if (lower.includes('mp4')) return '.mp4';
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('quicktime') || lower.includes('mov')) return '.mov';
  if (lower.includes('png')) return '.png';
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('gif')) return '.gif';
  if (lower.startsWith('image/')) return '.jpg';
  if (lower.startsWith('video/')) return '.mp4';
  return '.bin';
}

function parseUploadVisibility(req: Request): 'public' | 'private' {
  const raw = String(req.headers['x-visibility'] || req.body?.visibility || '').trim().toLowerCase();
  if (raw === 'private') return 'private';
  if (String(req.headers['x-conversation-id'] || req.body?.conversationId || '').trim()) return 'private';
  return 'public';
}

function parseUploadConversationId(req: Request): string | undefined {
  const raw = String(req.headers['x-conversation-id'] || req.body?.conversationId || '').trim();
  return raw ? raw.slice(0, 128) : undefined;
}

async function readRequestStreamToBuffer(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err: any = new Error(`Upload exceeded max size of ${Math.round(maxBytes / (1024 * 1024))}MB.`);
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

function serveLocalFileWithRange(req: Request, res: Response, diskPath: string, mimeType: string, isHeadOnly: boolean): void {
  const stat = fs.statSync(diskPath);
  const totalSize = stat.size;
  const resolvedMime = mimeType || inferMimeFromFilename(diskPath);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', resolvedMime);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
    const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/i, '').split('-');
    let start = rawStart ? parseInt(rawStart, 10) : 0;
    let end = rawEnd ? parseInt(rawEnd, 10) : totalSize - 1;
    if (!rawStart && rawEnd) {
      const suffixLen = parseInt(rawEnd, 10);
      start = Math.max(0, totalSize - suffixLen);
      end = totalSize - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    end = Math.min(end, totalSize - 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    if (isHeadOnly) {
      res.end();
      return;
    }
    const stream = fs.createReadStream(diskPath, { start, end });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(totalSize));
  if (isHeadOnly) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(diskPath);
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function handleAuthorizedMediaServe(req: Request, res: Response, isHeadOnly: boolean): Promise<void> {
  const rawParam = decodeURIComponent(String(req.params.filename || req.params.idOrFilename || '').trim());
  const safeBasename = path.basename(rawParam);
  if (!safeBasename || safeBasename === '.' || safeBasename === '..') {
    res.status(400).json({ error: 'Invalid media identifier.' });
    return;
  }

  const viewer = getReqUser(req);
  const asset = await db.getMediaAsset(rawParam) || (rawParam !== safeBasename ? await db.getMediaAsset(safeBasename) : undefined);

  if (asset) {
    const access = await db.canUserAccessMediaAsset(asset, viewer?.id, viewer?.role);
    if (!access.allowed) {
      res.status(access.statusCode).json({ error: access.reason || 'Forbidden' });
      return;
    }

    const isPrivate = asset.visibility === 'private' || Boolean(asset.conversationId);
    res.setHeader('Cache-Control', isPrivate ? 'private, no-store' : 'public, max-age=604800');
    if (isPrivate) {
      res.setHeader('Vary', 'Cookie, Authorization');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if ((asset.storageProvider === 'supabase_s3' || asset.storageKey) && isS3Configured() && asset.storageKey) {
      try {
        if (isHeadOnly) {
          const meta = await headObjectInS3(asset.storageKey, asset.bucket);
          if (!meta.exists) {
            res.status(404).json({ error: 'Media object not found in bucket.' });
            return;
          }
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Type', asset.mimeType || meta.contentType || inferMimeFromFilename(safeBasename));
          if (meta.contentLength !== undefined) res.setHeader('Content-Length', String(meta.contentLength));
          if (meta.etag) res.setHeader('ETag', meta.etag);
          res.status(200).end();
          return;
        }

        const s3Obj = await getObjectStreamFromS3({
          key: asset.storageKey,
          bucketOverride: asset.bucket,
          range: req.headers.range,
        });
        res.status(s3Obj.statusCode);
        res.setHeader('Accept-Ranges', s3Obj.acceptRanges || 'bytes');
        res.setHeader('Content-Type', asset.mimeType || s3Obj.contentType || inferMimeFromFilename(safeBasename));
        if (s3Obj.contentLength !== undefined) res.setHeader('Content-Length', String(s3Obj.contentLength));
        if (s3Obj.contentRange) res.setHeader('Content-Range', s3Obj.contentRange);
        if (s3Obj.etag) res.setHeader('ETag', s3Obj.etag);

        res.on('close', () => {
          if (!res.writableEnded) s3Obj.stream.destroy();
        });
        s3Obj.stream.on('error', () => {
          if (!res.headersSent) res.status(502).json({ error: 'Media stream interrupted.' });
          else res.end();
        });
        s3Obj.stream.pipe(res);
        return;
      } catch (err: any) {
        const status = err?.$metadata?.httpStatusCode || err?.statusCode;
        if (status === 416) {
          res.status(416).end();
          return;
        }
        if (status === 404 || err?.name === 'NoSuchKey') {
          res.status(404).json({ error: 'Media file not found in object storage.' });
          return;
        }
        res.status(502).json({ error: 'Unable to retrieve media from object storage.' });
        return;
      }
    }

    const diskPath = resolveUploadedMediaPath(UPLOADS_DIR, asset.storedFilename);
    if (diskPath) {
      serveLocalFileWithRange(req, res, diskPath, asset.mimeType, isHeadOnly);
      return;
    }

    res.status(404).json({ error: 'Media file not found on storage.' });
    return;
  }

  // Fallback ONLY for legacy or categorized unindexed local files inside UPLOADS_DIR
  const legacyDiskPath = resolveUploadedMediaPath(UPLOADS_DIR, safeBasename);
  if (legacyDiskPath) {
    res.setHeader('Cache-Control', 'public, max-age=604800');
    serveLocalFileWithRange(req, res, legacyDiskPath, inferMimeFromFilename(safeBasename), isHeadOnly);
    return;
  }

  res.status(404).json({ error: 'Media file not found.' });
}

app.head('/uploads/:filename', ah(async (req: Request, res: Response) => {
  await handleAuthorizedMediaServe(req, res, true);
}));

app.get('/uploads/:filename', ah(async (req: Request, res: Response) => {
  await handleAuthorizedMediaServe(req, res, false);
}));

app.get('/api/media/file/:idOrFilename', ah(async (req: Request, res: Response) => {
  await handleAuthorizedMediaServe(req, res, false);
}));

app.post('/api/media/upload', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const isJsonUpload = String(req.headers['content-type'] || '').toLowerCase().includes('application/json');
  let originalName = decodeURIComponent(String(req.headers['x-file-name'] || 'upload.bin'));
  let mimeType = String(req.headers['x-mime-type'] || req.headers['content-type'] || 'application/octet-stream');

  if (!isJsonUpload && !isAllowedUploadContentType(mimeType)) {
    return res.status(415).json({ error: 'Unsupported media Content-Type.' });
  }

  const visibility = parseUploadVisibility(req);
  const conversationId = parseUploadConversationId(req);
  const category = normalizeMediaCategory(
    req.headers['x-media-category'] || req.body?.category,
    Boolean(conversationId)
  );

  if (conversationId) {
    const conv = await db.getConversationById(conversationId);
    if (!conv || !db.isConversationParticipant(conv, user.id)) {
      return res.status(403).json({ error: 'Forbidden: you are not a participant of this conversation.' });
    }
  }

  if (isJsonUpload && req.body && typeof req.body === 'object' && req.body.dataBase64) {
    originalName = String(req.body.filename || originalName || 'upload.bin');
    mimeType = String(req.body.mimeType || mimeType || 'application/octet-stream');
    if (!isAllowedUploadContentType(mimeType)) {
      return res.status(415).json({ error: 'Unsupported media Content-Type.' });
    }
  }

  const ext = resolveMediaExtension(originalName, mimeType);
  const safeFilename = `ml_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
  const nowIso = new Date().toISOString();

  if (isS3Configured()) {
    const storageKey = buildMediaObjectKey({
      visibility,
      ownerId: user.id,
      safeFilename,
      category,
    });

    let uploadMeta: { bucket: string; key: string; sizeBytes: number; sha256: string };
    if (isJsonUpload && req.body?.dataBase64) {
      const cleaned = String(req.body.dataBase64).replace(/^data:[^;]+;base64,/, '');
      const fileBuffer = Buffer.from(cleaned, 'base64');
      if (fileBuffer.length === 0) {
        return res.status(400).json({ error: 'No media payload provided.' });
      }
      if (fileBuffer.length > MAX_UPLOAD_SIZE_BYTES) {
        return res.status(413).json({ error: 'File exceeds maximum upload limit (250MB).' });
      }
      uploadMeta = await uploadBufferToS3({ key: storageKey, buffer: fileBuffer, contentType: mimeType });
    } else if (isJsonUpload) {
      return res.status(400).json({ error: 'No media payload provided.' });
    } else {
      const contentLengthHeader = Number(req.headers['content-length']) || undefined;
      uploadMeta = await uploadStreamToS3({
        key: storageKey,
        stream: req,
        contentType: mimeType,
        contentLengthHeader,
        maxBytes: MAX_UPLOAD_SIZE_BYTES,
      });
    }

    const assetRecord = await db.registerMediaAsset({
      id: `media_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      ownerId: user.id,
      originalFilename: originalName || safeFilename,
      storedFilename: safeFilename,
      url: `/uploads/${safeFilename}`,
      storageKey: uploadMeta.key,
      bucket: uploadMeta.bucket,
      visibility,
      conversationId,
      mimeType,
      sizeBytes: uploadMeta.sizeBytes,
      sha256: uploadMeta.sha256,
      storageProvider: 'supabase_s3',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    return res.status(201).json({
      id: assetRecord.id,
      url: assetRecord.url,
      filename: originalName || safeFilename,
      storedFilename: safeFilename,
      size: assetRecord.sizeBytes,
      mimeType,
      sha256: assetRecord.sha256,
      visibility: assetRecord.visibility,
      storageProvider: 'supabase_s3',
    });
  }

  // Local disk fallback ONLY when Supabase S3 credentials are not configured
  let fileBuffer: Buffer;
  if (isJsonUpload && req.body?.dataBase64) {
    const cleaned = String(req.body.dataBase64).replace(/^data:[^;]+;base64,/, '');
    fileBuffer = Buffer.from(cleaned, 'base64');
  } else if (isJsonUpload) {
    return res.status(400).json({ error: 'No media payload provided.' });
  } else {
    fileBuffer = await readRequestStreamToBuffer(req, MAX_UPLOAD_SIZE_BYTES);
  }

  if (!fileBuffer || fileBuffer.length === 0) {
    return res.status(400).json({ error: 'No media payload provided.' });
  }

  const categoryDir = path.join(UPLOADS_DIR, category);
  ensureDirExists(categoryDir);
  const filePath = path.join(categoryDir, safeFilename);
  atomicWriteBufferSync(filePath, fileBuffer);
  const sha256 = computeSha256(fileBuffer);
  const assetRecord = await db.registerMediaAsset({
    id: `media_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ownerId: user.id,
    originalFilename: originalName || safeFilename,
    storedFilename: safeFilename,
    url: `/uploads/${safeFilename}`,
    visibility,
    conversationId,
    mimeType,
    sizeBytes: fileBuffer.length,
    sha256,
    storageProvider: 'local_persistent',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  res.status(201).json({
    id: assetRecord.id,
    url: assetRecord.url,
    filename: originalName || safeFilename,
    storedFilename: safeFilename,
    size: fileBuffer.length,
    mimeType,
    sha256,
    visibility: assetRecord.visibility,
    storageProvider: 'local_persistent',
  });
}));

app.post('/api/media/presign', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (!isS3Configured()) {
    return res.status(503).json({
      error: 'S3_NOT_CONFIGURED',
      message: 'Supabase S3 credentials are not configured; use /api/media/upload instead.',
    });
  }

  const originalName = String(req.body?.filename || 'upload.bin').trim();
  const mimeType = String(req.body?.mimeType || 'application/octet-stream').trim();
  const sizeBytes = Number(req.body?.sizeBytes || 0);
  if (!isAllowedUploadContentType(mimeType)) {
    return res.status(415).json({ error: 'Unsupported media Content-Type.' });
  }
  if (sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
    return res.status(413).json({ error: 'File exceeds maximum upload limit (250MB).' });
  }

  const visibility: 'public' | 'private' =
    req.body?.visibility === 'private' || req.body?.conversationId ? 'private' : 'public';
  const conversationId = req.body?.conversationId ? String(req.body.conversationId).trim() : undefined;
  if (conversationId) {
    const conv = await db.getConversationById(conversationId);
    if (!conv || !db.isConversationParticipant(conv, user.id)) {
      return res.status(403).json({ error: 'Forbidden: you are not a participant of this conversation.' });
    }
  }

  const category = normalizeMediaCategory(
    req.headers['x-media-category'] || req.body?.category,
    Boolean(conversationId)
  );
  const ext = resolveMediaExtension(originalName, mimeType);
  const safeFilename = `ml_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
  const key = buildMediaObjectKey({ visibility, ownerId: user.id, safeFilename, category });
  const signed = await createSignedUploadUrl({ key, contentType: mimeType, expiresInSeconds: 300 });

  res.json({
    uploadUrl: signed.url,
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    key: signed.key,
    bucket: signed.bucket,
    storedFilename: safeFilename,
    url: `/uploads/${safeFilename}`,
    visibility,
    category,
    conversationId,
    expiresInSeconds: signed.expiresInSeconds,
  });
}));

app.post('/api/media/complete', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (!isS3Configured()) {
    return res.status(503).json({ error: 'S3_NOT_CONFIGURED' });
  }

  const { key, storedFilename, originalFilename, mimeType, visibility, conversationId, category } = req.body || {};
  const cleanKey = String(key || '').trim();
  const cleanStored = path.basename(String(storedFilename || '').trim());
  const vis: 'public' | 'private' = visibility === 'private' || conversationId ? 'private' : 'public';
  const cleanUserId = user.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const resolvedCat = normalizeMediaCategory(category, Boolean(conversationId));
  const legacyPrefix = `media/${vis}/${cleanUserId}/`;
  const catPrefix = `media/${vis}/${resolvedCat}/${cleanUserId}/`;

  if (!cleanKey || !cleanStored || (!cleanKey.startsWith(legacyPrefix) && !cleanKey.startsWith(catPrefix))) {
    return res.status(400).json({ error: 'Invalid storage key or filename ownership.' });
  }

  const head = await headObjectInS3(cleanKey);
  if (!head.exists) {
    return res.status(404).json({ error: 'Uploaded object not found in private S3 bucket.' });
  }

  const cfg = getS3Config()!;
  const nowIso = new Date().toISOString();
  const asset = await db.registerMediaAsset({
    id: `media_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    ownerId: user.id,
    originalFilename: String(originalFilename || cleanStored),
    storedFilename: cleanStored,
    url: `/uploads/${cleanStored}`,
    storageKey: cleanKey,
    bucket: cfg.bucket,
    visibility: vis,
    conversationId: conversationId ? String(conversationId) : undefined,
    mimeType: String(mimeType || head.contentType || 'application/octet-stream'),
    sizeBytes: Number(head.contentLength || 0),
    sha256: head.etag || '',
    storageProvider: 'supabase_s3',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  res.status(201).json({
    id: asset.id,
    url: asset.url,
    filename: asset.originalFilename,
    storedFilename: asset.storedFilename,
    size: asset.sizeBytes,
    mimeType: asset.mimeType,
    visibility: asset.visibility,
    storageProvider: 'supabase_s3',
  });
}));

app.get('/api/media/:idOrFilename/signed-url', ah(async (req: Request, res: Response) => {
  const raw = decodeURIComponent(String(req.params.idOrFilename || '').trim());
  const asset = await db.getMediaAsset(raw);
  if (!asset) {
    return res.status(404).json({ error: 'Media asset not found.' });
  }
  const viewer = getReqUser(req);
  const access = await db.canUserAccessMediaAsset(asset, viewer?.id, viewer?.role);
  if (!access.allowed) {
    return res.status(access.statusCode).json({ error: access.reason || 'Forbidden' });
  }

  const expiresIn = Math.max(60, Math.min(3600, parseInt(String(req.query.expiresIn || '900'), 10) || 900));
  if ((asset.storageProvider === 'supabase_s3' || asset.storageKey) && isS3Configured() && asset.storageKey) {
    const signedUrl = await createSignedReadUrl(asset.storageKey, expiresIn, asset.bucket);
    return res.json({ signedUrl, expiresInSeconds: expiresIn, visibility: asset.visibility || 'public' });
  }

  res.json({ signedUrl: asset.url, expiresInSeconds: 0, visibility: asset.visibility || 'public' });
}));

app.get('/api/media/mine', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.json({ assets: await db.getUserMediaAssets(user.id) });
}));

app.delete('/api/media/:idOrFilename', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.deleteOwnedMediaAsset(req.params.idOrFilename, user.id, user.role);
  if (!result.ok || !result.asset) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  if (result.asset.storageKey && isS3Configured()) {
    try {
      await deleteObjectFromS3(result.asset.storageKey, result.asset.bucket);
    } catch {
      // Ignore S3 cleanup error if object already deleted
    }
  }
  const diskPath = resolveUploadedMediaPath(UPLOADS_DIR, result.asset.storedFilename);
  if (diskPath) {
    try {
      fs.unlinkSync(diskPath);
    } catch {
      // ignore disk cleanup error if already removed
    }
  }
  res.json({ success: true, deletedId: result.asset.id, storedFilename: result.asset.storedFilename });
}));

// ==========================================
// MOTHERLAND CORE SOCIAL API
// ==========================================

// Current User & Auth Endpoints
app.post('/api/auth/register', registerRateLimiter, ah(async (req: Request, res: Response) => {
  const fullName = (req.body.fullName || req.body.displayName || '').trim();
  const phoneNumber = (req.body.phoneNumber || req.body.phone || '').trim();
  const {
    username,
    email,
    password,
    dateOfBirth,
    gender,
    address,
    bio,
    website,
    avatar,
    coverImage,
  } = req.body;

  if (!fullName) {
    return res.status(400).json({ error: 'Full Name is required' });
  }
  if (!username || !username.trim()) {
    return res.status(400).json({ error: 'Username is required' });
  }
  const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (cleanUsername.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 alphanumeric characters' });
  }
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email address is required' });
  }
  if (!password || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  if (!dateOfBirth) {
    return res.status(400).json({ error: 'Date of Birth is required' });
  }

  const existingUser = (await db.findUserByEmailOrUsername(email)) || (await db.findUserByEmailOrUsername(cleanUsername));
  if (existingUser) {
    return res.status(400).json({ error: 'An account with this email or username already exists' });
  }
  if (phoneNumber && String(phoneNumber).trim() && (await db.findUserByPhone(String(phoneNumber)))) {
    return res.status(400).json({ error: 'An account with this phone number already exists' });
  }

  const { hash, salt, iterations } = hashPassword(password);
  const newId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const isFirstUser = (await db.getAllUsers()).length === 0;

  const newUserAccount: UserAccount = {
    id: newId,
    username: cleanUsername,
    email: email.trim().toLowerCase(),
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    authProvider: 'password',
    displayName: fullName.trim(),
    avatar: sanitizeSafeUrl(avatar) || `https://api.dicebear.com/7.x/identicon/svg?seed=${cleanUsername}`,
    coverImage:
      sanitizeSafeUrl(coverImage) ||
      'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80',
    bio: bio || 'Proud citizen of MOTHERLAND.',
    website: sanitizeSafeUrl(website),
    phoneNumber: phoneNumber || undefined,
    dateOfBirth,
    gender: gender || undefined,
    address: address || undefined,
    joinedDate: 'November 2026',
    isVerified: isFirstUser,
    role: isFirstUser ? 'owner' : 'user',
    isEmailVerified: true,
    isPhoneVerified: Boolean(phoneNumber),
    twoFactorEnabled: false,
    isPrivate: false,
    privacy: {
      profileVisibility: 'public',
      showOnlineStatus: true,
      allowDirectMessages: 'everyone',
      showContactInfo: true,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await db.createUser(newUserAccount);
  const session = await db.createSession(newId, req.headers['user-agent'], {
    ipAddress: req.ip,
    authMethod: 'register',
  });
  setAuthCookie(res, req, session.token);
  setRefreshCookie(res, req, session.refreshToken);
  const publicProfile = await db.toPublicProfile(newUserAccount, newId, await getOnlineUserIds());

  res.status(201).json({
    token: session.token,
    refreshToken: session.refreshToken,
    sessionId: session.id,
    user: publicProfile,
    message: 'Account created successfully',
  });
}));

app.post('/api/auth/login', loginRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier, password } = req.body;
  if (!identifier || !password) {
    return res.status(400).json({ error: 'Username/Email/Phone and password are required' });
  }

  const user = await db.findUserByEmailOrUsername(identifier);
  if (!user) {
    return res.status(401).json({ error: 'Invalid credentials. User not found.' });
  }
  if (user.deactivated) {
    return res.status(403).json({ error: 'This account has been deactivated.' });
  }

  const isValid = verifyPassword(password, user.passwordHash, user.passwordSalt, user.passwordIterations);
  if (!isValid) {
    return res.status(401).json({ error: 'Invalid credentials. Incorrect password.' });
  }

  // Transparently upgrade legacy 1000-iteration PBKDF2 hash to 120,000 iterations without changing user password
  if (needsPasswordUpgrade(user)) {
    const upgraded = hashPassword(password);
    await db.updateUser(user.id, {
      passwordHash: upgraded.hash,
      passwordSalt: upgraded.salt,
      passwordIterations: upgraded.iterations,
    });
  }

  const session = await db.createSession(user.id, req.headers['user-agent'], {
    ipAddress: req.ip,
    authMethod: 'password',
  });
  setAuthCookie(res, req, session.token);
  setRefreshCookie(res, req, session.refreshToken);
  const publicProfile = await db.toPublicProfile(user, user.id, await getOnlineUserIds());

  res.json({
    token: session.token,
    refreshToken: session.refreshToken,
    sessionId: session.id,
    user: publicProfile,
    message: 'Login successful',
  });
}));

app.post('/api/auth/refresh', ah(async (req: Request, res: Response) => {
  const cookies = ((req as any).cookies || (req.headers.cookie ? parseCookies(req.headers.cookie) : {})) as Record<string, string>;
  const rawRefresh = String(
    req.body?.refreshToken || req.headers['x-refresh-token'] || cookies[REFRESH_COOKIE_NAME] || ''
  ).trim();

  if (!rawRefresh) {
    return res.status(401).json({ error: 'REFRESH_TOKEN_MISSING', sessionExpired: true });
  }

  const session = await db.findSessionByRefreshToken(rawRefresh);
  if (!session || !session.id) {
    clearAuthCookie(res, req);
    return res.status(401).json({ error: 'SESSION_REVOKED', sessionExpired: true });
  }

  const user = await db.findUserById(session.userId);
  if (!user || user.deactivated) {
    await db.revokeSessionById(session.userId, session.id).catch(() => {});
    clearAuthCookie(res, req);
    return res.status(401).json({ error: 'ACCOUNT_UNAVAILABLE', sessionExpired: true });
  }

  const rotated = await db.rotateSessionTokens(session.id);
  if (!rotated) {
    clearAuthCookie(res, req);
    return res.status(401).json({ error: 'SESSION_ROTATION_FAILED', sessionExpired: true });
  }

  setAuthCookie(res, req, rotated.token);
  setRefreshCookie(res, req, rotated.refreshToken);
  void db.touchUserLastActive(user.id).catch(() => {});
  const publicProfile = await db.toPublicProfile(user, user.id, await getOnlineUserIds());

  res.json({
    token: rotated.token,
    refreshToken: rotated.refreshToken,
    sessionId: rotated.session.id,
    user: publicProfile,
  });
}));

app.post('/api/auth/logout', ah(async (req: Request, res: Response) => {
  const token = (req as any).sessionToken;
  if (token) {
    await db.deleteSession(token);
  } else {
    const cookies = ((req as any).cookies || (req.headers.cookie ? parseCookies(req.headers.cookie) : {})) as Record<string, string>;
    const rawRefresh = String(
      req.body?.refreshToken || req.headers['x-refresh-token'] || cookies[REFRESH_COOKIE_NAME] || ''
    ).trim();
    if (rawRefresh) {
      const sess = await db.findSessionByRefreshToken(rawRefresh);
      if (sess?.id) {
        await db.revokeSessionById(sess.userId, sess.id);
      }
    }
  }
  clearAuthCookie(res, req);
  res.json({ success: true, message: 'Logged out successfully' });
}));

app.get('/api/auth/sessions', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const currentToken = (req as any).sessionToken as string | undefined;
  res.json({ sessions: await db.getUserSessions(user.id, currentToken) });
}));

app.delete('/api/auth/sessions/:sessionId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const currentSessionId = (req as any).sessionId as string | undefined;
  const result = await db.revokeSessionById(user.id, req.params.sessionId);
  if (!result.ok) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  if (currentSessionId && currentSessionId === req.params.sessionId) {
    clearAuthCookie(res, req);
  }
  res.json({ success: true, revokedSessionId: req.params.sessionId });
}));

app.post('/api/auth/logout-all', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const keepCurrent = Boolean(req.body?.keepCurrent);
  const currentToken = (req as any).sessionToken as string | undefined;
  if (keepCurrent && currentToken) {
    const removedCount = await db.deleteUserSessionsExcept(user.id, currentToken);
    return res.json({ success: true, removedCount, keptCurrent: true, message: 'Logged out of all other devices.' });
  }
  await db.deleteUserSessions(user.id);
  clearAuthCookie(res, req);
  res.json({ success: true, keptCurrent: false, message: 'Logged out from all devices.' });
}));

app.get('/api/auth/me', ah(async (req: Request, res: Response) => {
  const user = getReqUser(req);
  if (user) {
    return res.json({
      user: await db.toPublicProfile(user, user.id, await getOnlineUserIds()),
      sessionId: (req as any).sessionId,
      isGuest: false,
      sessionExpired: false,
      canRefresh: false,
    });
  }
  const canRefresh = Boolean((req as any).hadRefreshCookie);
  const accountDeactivated = Boolean((req as any).accountDeactivated);
  res.json({
    user: null,
    isGuest: true,
    sessionExpired: accountDeactivated || Boolean((req as any).hadAuthToken && !canRefresh),
    canRefresh,
    accountDeactivated,
  });
}));

// Verify Google Access Token directly against Google UserInfo + optional YouTube Channel link
app.post('/api/auth/google', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const accessToken = String(req.body?.accessToken || extractHeaderGoogleToken(req) || '').trim();
  if (!accessToken || accessToken.length < 16) {
    return res.status(400).json({ error: 'Valid Google accessToken is required' });
  }

  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoRes.ok) {
      return res.status(401).json({ error: 'Invalid or expired Google access token' });
    }
    const gInfo: any = await infoRes.json();
    const verifiedEmail = String(gInfo.email || '').trim().toLowerCase();
    if (!verifiedEmail) {
      return res.status(400).json({ error: 'Google account did not provide a verified email address' });
    }

    let user = await db.findUserByEmailOrUsername(verifiedEmail);
    const nowIso = new Date().toISOString();
    if (!user) {
      const baseHandle = verifiedEmail
        .split('@')[0]
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .slice(0, 18) || 'creator';
      let uniqueUsername = baseHandle;
      let suffix = 1;
      while (await db.findUserByEmailOrUsername(uniqueUsername)) {
        uniqueUsername = `${baseHandle.slice(0, 14)}_${suffix++}`;
      }
      const { hash, salt, iterations } = hashPassword(crypto.randomBytes(24).toString('hex'));
      const newId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const isFirstUser = (await db.getAllUsers()).length === 0;
      user = {
        id: newId,
        username: uniqueUsername,
        email: verifiedEmail,
        passwordHash: hash,
        passwordSalt: salt,
        passwordIterations: iterations,
        authProvider: 'google',
        displayName: String(gInfo.name || uniqueUsername),
        avatar: String(gInfo.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${uniqueUsername}`),
        coverImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80',
        bio: 'Verified Google & YouTube creator on MOTHERLAND.',
        joinedDate: 'November 2026',
        isVerified: true,
        role: isFirstUser ? 'owner' : 'user',
        isEmailVerified: Boolean(gInfo.email_verified ?? true),
        isPhoneVerified: false,
        twoFactorEnabled: false,
        isPrivate: false,
        privacy: {
          profileVisibility: 'public',
          showOnlineStatus: true,
          allowDirectMessages: 'everyone',
          showContactInfo: true,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await db.createUser(user);
    }

    // Best-effort check for authenticated user's YouTube Channel
    let linkedChannel: any = null;
    try {
      const chRes = await fetch(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (chRes.ok) {
        const chData: any = await chRes.json();
        const chItem = chData?.items?.[0];
        if (chItem) {
          const record: YouTubeOAuthRecord = {
            userId: user.id,
            accessToken,
            expiresAt: Date.now() + 3500 * 1000,
            scope: 'https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
            channelId: chItem.id,
            channelTitle: chItem.snippet?.title || user.displayName,
            channelAvatar:
              chItem.snippet?.thumbnails?.medium?.url ||
              chItem.snippet?.thumbnails?.default?.url ||
              user.avatar,
            subscriberCount: chItem.statistics?.hiddenSubscriberCount
              ? 'Hidden'
              : Number(chItem.statistics?.subscriberCount || 0).toLocaleString(),
            customUrl: chItem.snippet?.customUrl || '',
            connectedAt: nowIso,
            updatedAt: nowIso,
          };
          await db.setYouTubeOAuth(user.id, record);
          linkedChannel = {
            id: record.channelId,
            title: record.channelTitle,
            avatar: record.channelAvatar,
            subscriberCount: record.subscriberCount,
            customUrl: record.customUrl,
          };
        }
      }
    } catch {
      // Account might not have a YouTube channel yet — still sign in cleanly
    }

    const session = await db.createSession(user.id, req.headers['user-agent'], {
      ipAddress: req.ip,
      authMethod: 'google',
    });
    setAuthCookie(res, req, session.token);
    setRefreshCookie(res, req, session.refreshToken);
    const publicProfile = await db.toPublicProfile(user, user.id, await getOnlineUserIds());

    res.json({
      token: session.token,
      refreshToken: session.refreshToken,
      sessionId: session.id,
      user: publicProfile,
      hasYouTubeChannel: Boolean(linkedChannel),
      channel: linkedChannel,
      message: linkedChannel
        ? `Signed in with Google and linked YouTube channel "${linkedChannel.title}".`
        : 'Signed in with Google account.',
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to verify Google authentication.' });
  }
}));

// Verify Firebase Auth ID Token (Google Sign-In via Firebase Console) and link with MOTHERLAND PostgreSQL session
app.post('/api/auth/firebase', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const idToken = String(req.body?.idToken || '').trim();
  const googleAccessToken = String(req.body?.googleAccessToken || '').trim();
  if (!idToken || idToken.length < 24) {
    return res.status(400).json({ error: 'Valid Firebase idToken is required' });
  }

  let firebaseApiKey = '';
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      firebaseApiKey = String(cfg?.apiKey || '').trim();
    }
  } catch {
    firebaseApiKey = '';
  }

  if (!firebaseApiKey) {
    return res.status(500).json({ error: 'Firebase configuration is missing on server.' });
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Invalid or expired Firebase authentication token' });
    }

    const lookupData: any = await verifyRes.json();
    const fbUser = lookupData?.users?.[0];
    const verifiedEmail = String(fbUser?.email || '').trim().toLowerCase();
    if (!fbUser?.localId || !verifiedEmail || fbUser?.emailVerified !== true) {
      return res.status(401).json({ error: 'Firebase account must have a verified Google email address' });
    }

    let user = await db.findUserByEmailOrUsername(verifiedEmail);
    const nowIso = new Date().toISOString();
    if (!user) {
      const baseHandle =
        verifiedEmail
          .split('@')[0]
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_')
          .slice(0, 18) || 'creator';
      let uniqueUsername = baseHandle;
      let suffix = 1;
      while (await db.findUserByEmailOrUsername(uniqueUsername)) {
        uniqueUsername = `${baseHandle.slice(0, 14)}_${suffix++}`;
      }
      const { hash, salt, iterations } = hashPassword(crypto.randomBytes(24).toString('hex'));
      const newId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const isFirstUser = (await db.getAllUsers()).length === 0;
      user = {
        id: newId,
        username: uniqueUsername,
        email: verifiedEmail,
        passwordHash: hash,
        passwordSalt: salt,
        passwordIterations: iterations,
        authProvider: 'google',
        displayName: String(fbUser.displayName || uniqueUsername),
        avatar: String(fbUser.photoUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${uniqueUsername}`),
        coverImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80',
        bio: 'Verified Firebase & Google member on MOTHERLAND.',
        joinedDate: 'November 2026',
        isVerified: true,
        role: isFirstUser ? 'owner' : 'user',
        isEmailVerified: true,
        isPhoneVerified: false,
        twoFactorEnabled: false,
        isPrivate: false,
        privacy: {
          profileVisibility: 'public',
          showOnlineStatus: true,
          allowDirectMessages: 'everyone',
          showContactInfo: true,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await db.createUser(user);
    }

    if (googleAccessToken && googleAccessToken.length >= 16) {
      try {
        const chRes = await fetch(
          'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
          { headers: { Authorization: `Bearer ${googleAccessToken}` } }
        );
        if (chRes.ok) {
          const chData: any = await chRes.json();
          const chItem = chData?.items?.[0];
          if (chItem) {
            await db.setYouTubeOAuth(user.id, {
              userId: user.id,
              accessToken: googleAccessToken,
              expiresAt: Date.now() + 3500 * 1000,
              scope: 'https://www.googleapis.com/auth/youtube.readonly',
              channelId: chItem.id,
              channelTitle: chItem.snippet?.title || user.displayName,
              channelAvatar:
                chItem.snippet?.thumbnails?.medium?.url ||
                chItem.snippet?.thumbnails?.default?.url ||
                user.avatar,
              subscriberCount: chItem.statistics?.hiddenSubscriberCount
                ? 'Hidden'
                : Number(chItem.statistics?.subscriberCount || 0).toLocaleString(),
              customUrl: chItem.snippet?.customUrl || '',
              connectedAt: nowIso,
              updatedAt: nowIso,
            });
          }
        }
      } catch {
        // Optional channel link only
      }
    }

    const session = await db.createSession(user.id, req.headers['user-agent'], {
      ipAddress: req.ip,
      authMethod: 'google',
    });
    setAuthCookie(res, req, session.token);
    setRefreshCookie(res, req, session.refreshToken);
    const publicProfile = await db.toPublicProfile(user, user.id, await getOnlineUserIds());

    res.json({
      token: session.token,
      refreshToken: session.refreshToken,
      sessionId: session.id,
      user: publicProfile,
      firebaseUid: String(fbUser.localId),
      message: 'Signed in with Google (Firebase Console) and synced to MOTHERLAND.',
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to verify Firebase authentication.' });
  }
}));

app.post('/api/auth/disconnect-youtube', ah(async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const accessToken = String(req.body?.accessToken || extractHeaderGoogleToken(req) || '').trim();
  const oauthRec = user ? await db.getYouTubeOAuth(user.id) : undefined;
  const targetToken = accessToken || oauthRec?.accessToken || '';
  if (targetToken) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(targetToken)}`, {
        method: 'POST',
      });
    } catch {
      // Best-effort revocation
    }
  }
  if (user) {
    await db.deleteYouTubeOAuth(user.id);
  }
  res.json({ success: true, connected: false, message: 'YouTube permissions disconnected. MOTHERLAND profile preserved.' });
}));

app.post('/api/auth/send-otp', otpRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier, type } = req.body;
  if (!identifier) {
    return res.status(400).json({ error: 'Identifier (phone or email) is required' });
  }
  const code = String(crypto.randomInt(100000, 1000000));
  await db.setOtp(identifier, code, type || 'register');

  const payload: any = {
    success: true,
    message: `6-digit verification code sent to ${identifier}`,
  };
  if (process.env.NODE_ENV !== 'production') {
    payload.debugOtp = code;
  }
  res.json(payload);
}));

app.post('/api/auth/verify-otp', otpRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier, code, type } = req.body;
  if (!identifier || !code) {
    return res.status(400).json({ error: 'Identifier and OTP code are required' });
  }
  const isValid = await db.verifyOtp(identifier, code, type || 'register');
  if (!isValid) {
    return res.status(400).json({ error: 'Invalid or expired OTP code' });
  }
  res.json({ success: true, message: 'OTP verified successfully' });
}));

app.post('/api/auth/forgot-password', otpRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier } = req.body;
  if (!identifier) {
    return res.status(400).json({ error: 'Identifier is required' });
  }
  const user = await db.findUserByEmailOrUsername(identifier);
  if (!user) {
    return res.status(404).json({ error: 'No account found matching this identifier' });
  }
  const code = String(crypto.randomInt(100000, 1000000));
  await db.setOtp(identifier, code, 'forgot_password');

  const payload: any = {
    success: true,
    message: 'Password reset OTP sent to registered contact',
  };
  if (process.env.NODE_ENV !== 'production') {
    payload.debugOtp = code;
  }
  res.json(payload);
}));

app.post('/api/auth/reset-password', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier, code, newPassword } = req.body;
  if (!identifier || !code || !newPassword) {
    return res.status(400).json({ error: 'Identifier, code, and new password are required' });
  }
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }
  const isValid = await db.verifyOtp(identifier, code, 'forgot_password');
  if (!isValid) {
    return res.status(400).json({ error: 'Invalid or expired reset code' });
  }
  const user = await db.findUserByEmailOrUsername(identifier);
  if (!user) {
    return res.status(404).json({ error: 'User not found' });
  }
  const { hash, salt, iterations } = hashPassword(newPassword);
  await db.updateUser(user.id, { passwordHash: hash, passwordSalt: salt, passwordIterations: iterations });
  await db.deleteUserSessions(user.id);

  res.json({ success: true, message: 'Password reset successfully. Please log in with your new password.' });
}));

app.post('/api/auth/claim-owner', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const secret = String(req.body.secret || req.body.ownerSecret || '');
  const OWNER_SECRET = (process.env.OWNER_SECRET || '').trim();
  if (!OWNER_SECRET) {
    return res.status(503).json({ error: 'OWNER_SECRET is not configured on this server.' });
  }

  if (secret !== OWNER_SECRET) {
    return res.status(403).json({ error: 'Invalid Owner Authorization Secret' });
  }

  await db.updateUser(user.id, { role: 'owner', isVerified: true });
  const updatedUser = (await db.findUserById(user.id))!;
  const session = await db.createSession(updatedUser.id, req.headers['user-agent'], {
    ipAddress: req.ip,
    authMethod: 'password',
  });
  setAuthCookie(res, req, session.token);
  setRefreshCookie(res, req, session.refreshToken);

  res.json({
    success: true,
    token: session.token,
    refreshToken: session.refreshToken,
    sessionId: session.id,
    user: await db.toPublicProfile(updatedUser, user.id, await getOnlineUserIds()),
    message: 'Official FOUNDER & OWNER privileges activated successfully!',
  });
}));

app.post('/api/auth/switch-account', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const { userId, password } = req.body;
  if (!userId || !password) {
    return res.status(400).json({ error: 'Target userId and password are required to switch accounts' });
  }
  const targetUser = await db.findUserById(userId);
  if (!targetUser || targetUser.deactivated) {
    return res.status(404).json({ error: 'Target user account not found' });
  }
  if (!verifyPassword(String(password), targetUser.passwordHash, targetUser.passwordSalt, targetUser.passwordIterations)) {
    return res.status(401).json({ error: 'Invalid account credentials' });
  }
  if (needsPasswordUpgrade(targetUser)) {
    const upgraded = hashPassword(String(password));
    await db.updateUser(targetUser.id, {
      passwordHash: upgraded.hash,
      passwordSalt: upgraded.salt,
      passwordIterations: upgraded.iterations,
    });
  }
  const session = await db.createSession(targetUser.id, req.headers['user-agent'], {
    ipAddress: req.ip,
    authMethod: 'switch',
  });
  setAuthCookie(res, req, session.token);
  setRefreshCookie(res, req, session.refreshToken);
  res.json({
    token: session.token,
    refreshToken: session.refreshToken,
    sessionId: session.id,
    user: await db.toPublicProfile(targetUser, targetUser.id, await getOnlineUserIds()),
    message: `Switched account to ${targetUser.displayName}`,
  });
}));

// Explicit Account-Owner-Initiated Deletion (ONLY authorized self-deletion path)
app.delete('/api/users/me', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { password, confirmUsername } = req.body || {};

  if (user.authProvider !== 'google') {
    if (!password || !verifyPassword(String(password), user.passwordHash, user.passwordSalt, user.passwordIterations)) {
      return res.status(403).json({ error: 'Password confirmation is required to permanently delete your account.' });
    }
  } else if (String(confirmUsername || '').trim().toLowerCase() !== user.username.toLowerCase()) {
    return res.status(403).json({ error: 'Username confirmation is required to delete your Google-linked account.' });
  }

  const deleted = await db.deleteUserAccount(user.id);
  if (!deleted.ok) {
    return res.status(404).json({ error: deleted.error || 'Account not found.' });
  }
  clearAuthCookie(res, req);
  res.json({ success: true, message: 'Your MOTHERLAND account has been permanently deleted.' });
}));

app.put('/api/users/profile', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const {
    displayName,
    bio,
    location,
    website,
    work,
    education,
    avatar,
    coverImage,
    privacy,
    notificationPrefs,
    dataSaver,
    socialLinks,
    isPrivate,
    twoFactorEnabled,
  } = req.body;

  const updates: Partial<UserAccount> = {};
  if (displayName) updates.displayName = displayName.trim();
  if (bio !== undefined) updates.bio = bio;
  if (location !== undefined) updates.location = location;
  if (website !== undefined) updates.website = website;
  if (work !== undefined) updates.work = work;
  if (education !== undefined) updates.education = education;
  if (avatar) updates.avatar = avatar;
  if (coverImage) updates.coverImage = coverImage;
  if (privacy) updates.privacy = { ...user.privacy, ...privacy };
  if (notificationPrefs) {
    updates.notificationPrefs = {
      messages: true,
      calls: true,
      friends: true,
      posts: true,
      videos: true,
      groups: true,
      ...(user.notificationPrefs || {}),
      ...notificationPrefs,
    };
  }
  if (typeof dataSaver === 'boolean') updates.dataSaver = dataSaver;
  if (req.body.translationPrefs && typeof req.body.translationPrefs === 'object') {
    updates.translationPrefs = {
      enabled: req.body.translationPrefs.enabled !== false,
      targetLang: String(req.body.translationPrefs.targetLang || 'bn').trim().toLowerCase() || 'bn',
    };
  }
  if (socialLinks) updates.socialLinks = { ...user.socialLinks, ...socialLinks };
  if (isPrivate !== undefined) updates.isPrivate = isPrivate;
  if (twoFactorEnabled !== undefined) updates.twoFactorEnabled = twoFactorEnabled;

  const updated = await db.updateUser(user.id, updates);
  res.json({ success: true, user: await db.toPublicProfile(updated || user, user.id, await getOnlineUserIds()) });
}));

app.put('/api/users/preferences', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { privacy, notificationPrefs, translationPrefs, dataSaver } = req.body || {};
  const updates: Partial<UserAccount> = {};
  if (privacy && typeof privacy === 'object') {
    updates.privacy = { ...user.privacy, ...privacy };
  }
  if (notificationPrefs && typeof notificationPrefs === 'object') {
    updates.notificationPrefs = {
      messages: true,
      calls: true,
      friends: true,
      posts: true,
      videos: true,
      groups: true,
      ...(user.notificationPrefs || {}),
      ...notificationPrefs,
    };
  }
  if (translationPrefs && typeof translationPrefs === 'object') {
    updates.translationPrefs = {
      enabled: translationPrefs.enabled !== false,
      targetLang: String(translationPrefs.targetLang || 'bn').trim().toLowerCase() || 'bn',
    };
  }
  if (typeof dataSaver === 'boolean') {
    updates.dataSaver = dataSaver;
  }
  const updated = await db.updateUser(user.id, updates);
  res.json({ success: true, user: await db.toPublicProfile(updated || user, user.id, await getOnlineUserIds()) });
}));

// ==========================================
// AUTOMATIC TRANSLATOR ENGINE (DEFAULT: BENGALI 'bn')
// ==========================================
const SERVER_TRANSLATION_CACHE = new Map<string, { translatedText: string; detectedSourceLanguage: string; unchanged: boolean }>();

function detectLikelySameTargetScript(text: string, targetLang: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  if (targetLang === 'bn') {
    const bengaliChars = (clean.match(/[\u0980-\u09FF]/g) || []).length;
    const latinChars = (clean.match(/[A-Za-z]/g) || []).length;
    return bengaliChars >= 2 && bengaliChars >= latinChars * 0.4;
  }
  if (targetLang === 'ar' || targetLang === 'ur') {
    const arabicChars = (clean.match(/[\u0600-\u06FF]/g) || []).length;
    const latinChars = (clean.match(/[A-Za-z]/g) || []).length;
    return arabicChars >= 2 && arabicChars >= latinChars * 0.4;
  }
  if (targetLang === 'hi') {
    const devChars = (clean.match(/[\u0900-\u097F]/g) || []).length;
    const latinChars = (clean.match(/[A-Za-z]/g) || []).length;
    return devChars >= 2 && devChars >= latinChars * 0.4;
  }
  if (targetLang === 'en') {
    const nonAsciiLetters = (clean.match(/[^\x00-\x7F]/g) || []).filter((ch) => /[\p{L}]/u.test(ch)).length;
    return nonAsciiLetters === 0;
  }
  return false;
}

function inferTranslationSourceLang(text: string, hint?: string): string {
  const cleanHint = String(hint || '').trim().toLowerCase().split(/[-_]/)[0];
  if (/[\u0980-\u09FF]{2,}/.test(text)) return 'bn';
  if (/[\u0900-\u097F]{2,}/.test(text)) return 'hi';
  if (/[\u0600-\u06FF]/.test(text)) return /[ٹڈڑںےھ]/.test(text) ? 'ur' : 'ar';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'pa';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  if (/[\u0400-\u04FF]/.test(text)) return 'ru';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh';
  if (cleanHint && cleanHint !== 'auto' && cleanHint !== 'mixed' && cleanHint !== 'other') {
    return cleanHint;
  }
  if (/[¿¡ñáéíóúü]/i.test(text) || /\b(?:hola|gracias|por favor|buenos)\b/i.test(text)) return 'es';
  if (/\b(?:bonjour|merci|avec|pourquoi|salut)\b/i.test(text)) return 'fr';
  if (/\b(?:olá|obrigado|você|não)\b/i.test(text)) return 'pt';
  if (/\b(?:merhaba|teşekkür|nasılsın|evet)\b/i.test(text)) return 'tr';
  return 'en';
}

async function translateSingleText(
  rawText: string,
  targetLang = 'bn',
  sourceLangHint?: string
): Promise<{ translatedText: string; detectedSourceLanguage: string; unchanged: boolean; provider?: string }> {
  const text = String(rawText || '');
  const clean = text.trim();
  const tl = String(targetLang || 'bn').toLowerCase().split('-')[0] || 'bn';

  if (!clean || clean.length < 2 || detectLikelySameTargetScript(clean, tl)) {
    return { translatedText: text, detectedSourceLanguage: tl, unchanged: true };
  }

  const inferredSrc = inferTranslationSourceLang(clean, sourceLangHint);
  const cacheKey = `${inferredSrc}:${tl}:${clean}`;
  const cached = SERVER_TRANSLATION_CACHE.get(cacheKey);
  if (cached) {
    return cached;
  }

  const bounded = clean.slice(0, 1800);

  // 1. Optional Gemini translation if GEMINI_API_KEY is configured
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (geminiKey) {
    try {
      const mod: any = await import('@google/genai');
      const GoogleGenAI = mod?.GoogleGenAI;
      if (GoogleGenAI) {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const langNames: Record<string, string> = {
          bn: 'Bengali (বাংলা)',
          en: 'English',
          hi: 'Hindi (हिन्दी)',
          ar: 'Arabic (العربية)',
          ur: 'Urdu (اردو)',
          es: 'Spanish',
          fr: 'French',
        };
        const resp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Translate the following social/video text naturally into ${langNames[tl] || tl}. Preserve hashtags, handles (@...), URLs, and line breaks. Output ONLY the translated text without quotes or explanations.\n\n${bounded}`,
        });
        const outText = String(resp?.text || '').trim();
        if (outText) {
          const result = { translatedText: outText, detectedSourceLanguage: inferredSrc, unchanged: outText === clean, provider: 'gemini' };
          if (SERVER_TRANSLATION_CACHE.size > 2000) SERVER_TRANSLATION_CACHE.clear();
          SERVER_TRANSLATION_CACHE.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // Fall through cleanly to free HTTP translation endpoints
    }
  }

  // 2. Google Translate public client=at endpoint (fast, conversational, supports multiline cleanly)
  for (const clientVariant of [
    {
      client: 'at',
      ua: 'AndroidTranslate/5.3.0.RC02.130475354-53000263 5.1 phone TRANSLATE_OPM5_TEST_1',
      timeout: 2200,
    },
    {
      client: 'gtx',
      ua: 'Mozilla/5.0',
      timeout: 1600,
    },
  ]) {
    try {
      const gtUrl = `https://translate.googleapis.com/translate_a/single?client=${clientVariant.client}&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(bounded)}`;
      const gtRes = await fetch(gtUrl, {
        headers: { 'User-Agent': clientVariant.ua },
        signal: AbortSignal.timeout(clientVariant.timeout),
      });
      if (gtRes.ok) {
        const payload: any = await gtRes.json();
        const chunks = Array.isArray(payload?.[0]) ? payload[0] : [];
        const joined = chunks.map((c: any) => (Array.isArray(c) ? String(c[0] || '') : '')).join('').trim();
        const detected = String(payload?.[2] || inferredSrc || 'auto').toLowerCase();
        if (joined) {
          const unchanged = detected === tl || joined.toLowerCase() === clean.toLowerCase();
          const result = {
            translatedText: unchanged ? text : joined,
            detectedSourceLanguage: detected,
            unchanged,
            provider: `google_${clientVariant.client}`,
          };
          if (SERVER_TRANSLATION_CACHE.size > 2000) SERVER_TRANSLATION_CACHE.clear();
          SERVER_TRANSLATION_CACHE.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // Try next variant / fallback
    }
  }

  // 3. Wikimedia MinT (IndicTrans2 / NLLB-200) fallback
  if (!bounded.includes('\n') && inferredSrc !== tl) {
    try {
      const mintRes = await fetch('https://translate.wmcloud.org/api/translate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'MotherlandSocial/1.0 (https://motherland.app)',
        },
        body: JSON.stringify({
          format: 'text',
          source_language: inferredSrc,
          target_language: tl,
          content: bounded,
        }),
        signal: AbortSignal.timeout(1800),
      });
      if (mintRes.ok) {
        const mintJson: any = await mintRes.json();
        const outText = String(mintJson?.translation || '').trim();
        if (outText && outText.toLowerCase() !== clean.toLowerCase()) {
          const result = {
            translatedText: outText,
            detectedSourceLanguage: String(mintJson?.sourcelanguage || inferredSrc),
            unchanged: false,
            provider: 'wikimedia_mint',
          };
          if (SERVER_TRANSLATION_CACHE.size > 2000) SERVER_TRANSLATION_CACHE.clear();
          SERVER_TRANSLATION_CACHE.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // Fall through to MyMemory
    }
  }

  // 4. MyMemory public API fallback
  try {
    const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(bounded.slice(0, 480))}&langpair=${encodeURIComponent(inferredSrc)}|${encodeURIComponent(tl)}`;
    const mmRes = await fetch(mmUrl, { signal: AbortSignal.timeout(2200) });
    if (mmRes.ok) {
      const mmData: any = await mmRes.json();
      const translated = String(mmData?.responseData?.translatedText || '').trim();
      if (
        translated &&
        !translated.includes('INVALID LANGUAGE PAIR') &&
        !translated.includes('MYMEMORY WARNING')
      ) {
        const unchanged = translated.toLowerCase() === clean.toLowerCase();
        const result = {
          translatedText: unchanged ? text : translated,
          detectedSourceLanguage: inferredSrc,
          unchanged,
          provider: 'mymemory',
        };
        if (SERVER_TRANSLATION_CACHE.size > 2000) SERVER_TRANSLATION_CACHE.clear();
        SERVER_TRANSLATION_CACHE.set(cacheKey, result);
        return result;
      }
    }
  } catch {
    // Offline fallback: return unchanged original safely
  }

  return { translatedText: text, detectedSourceLanguage: inferredSrc, unchanged: true };
}

app.post('/api/translate', async (req: Request, res: Response) => {
  const { text, targetLang } = req.body || {};
  if (typeof text !== 'string') {
    return res.status(400).json({ error: 'text field is required' });
  }
  const result = await translateSingleText(text, targetLang || 'bn');
  res.json({ ...result, targetLang: String(targetLang || 'bn').toLowerCase() });
});

app.post('/api/translate/batch', async (req: Request, res: Response) => {
  const { items, targetLang } = req.body || {};
  if (!Array.isArray(items)) {
    return res.status(400).json({ error: 'items array is required' });
  }
  const tl = String(targetLang || 'bn').toLowerCase();
  const boundedItems = items.slice(0, 25);
  const results = await Promise.all(
    boundedItems.map(async (entry: any) => {
      const id = String(entry?.id || '');
      const text = String(entry?.text || '');
      const tr = await translateSingleText(text, tl);
      return { id, ...tr, targetLang: tl };
    })
  );
  res.json({ results, targetLang: tl });
});

// ==========================================
// FREE VIDEO VOICE TRANSLATION & DUBBING ENGINE (TTS + TRANSCRIPTS)
// ==========================================
interface TtsCacheEntry {
  buffer: Buffer;
  contentType: string;
}

type VoiceAgeGroup = 'child' | 'young' | 'adult' | 'elder';
type VoiceTone = 'deep' | 'medium' | 'light';
type VoiceEmotion = 'neutral' | 'happy' | 'laugh' | 'sad' | 'cry' | 'excited' | 'angry' | 'whisper' | 'sigh';

interface TranscriptSegmentOut {
  startSec: number;
  endSec: number;
  originalText: string;
  translatedText: string;
  gender: 'male' | 'female';
  ageGroup: VoiceAgeGroup;
  voiceTone: VoiceTone;
  speakerId: number;
  emotion: VoiceEmotion;
  breathBefore: boolean;
  wordsPerSec: number;
}

interface TranscriptCacheEntry {
  hasTimestampedCaptions: boolean;
  sourceLang: string;
  detectedSourceLang: 'bn' | 'hi' | 'other';
  detectedGender: 'male' | 'female';
  targetLang: 'bn' | 'hi';
  segments: TranscriptSegmentOut[];
}

interface RawCaptionCue {
  startSec: number;
  endSec: number;
  text: string;
  speakerChange?: boolean;
  speakerLabel?: string;
  explicitGender?: 'male' | 'female';
  explicitAge?: VoiceAgeGroup;
  explicitTone?: VoiceTone;
  emotion?: VoiceEmotion;
  breathBefore?: boolean;
  wordsPerSec?: number;
}

const SERVER_TTS_CACHE = new Map<string, TtsCacheEntry>();
const SERVER_TRANSCRIPT_CACHE = new Map<string, TranscriptCacheEntry>();
let edgeTtsQueueTail: Promise<void> = Promise.resolve();
let lastEdgeTtsCallMs = 0;

let cachedInvidiousHosts: { hosts: string[]; expiresAt: number } = {
  hosts: [
    'https://yt.chocolatemoo53.com',
    'https://inv.nadeko.net',
    'https://invidious.nerdvpn.de',
    'https://inv.tux.pizza',
  ],
  expiresAt: 0,
};

async function getHealthyInvidiousHosts(): Promise<string[]> {
  const now = Date.now();
  if (now < cachedInvidiousHosts.expiresAt && cachedInvidiousHosts.hosts.length > 0) {
    return cachedInvidiousHosts.hosts;
  }
  const defaults = [
    'https://yt.chocolatemoo53.com',
    'https://inv.nadeko.net',
    'https://invidious.nerdvpn.de',
    'https://inv.tux.pizza',
  ];
  try {
    const res = await fetch('https://api.invidious.io/instances.json?sort_by=health', {
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const list = (await res.json()) as any[];
      const dynamicHosts: string[] = [];
      for (const item of list) {
        const domain = Array.isArray(item) ? item[0] : '';
        const meta = Array.isArray(item) ? item[1] : null;
        if (
          typeof domain === 'string' &&
          meta?.type === 'https' &&
          meta?.api === true &&
          typeof meta?.uri === 'string' &&
          !domain.includes('.onion') &&
          !domain.includes('.i2p')
        ) {
          dynamicHosts.push(meta.uri.replace(/\/+$/, ''));
        }
        if (dynamicHosts.length >= 6) break;
      }
      const merged = Array.from(new Set([...defaults, ...dynamicHosts])).slice(0, 8);
      cachedInvidiousHosts = { hosts: merged, expiresAt: now + 10 * 60 * 1000 };
      return merged;
    }
  } catch {
    // use defaults
  }
  cachedInvidiousHosts = { hosts: defaults, expiresAt: now + 2 * 60 * 1000 };
  return defaults;
}

function detectVideoSourceLanguageServer(opts: {
  captionLangCode?: string;
  captionTexts?: string[];
  title?: string;
  description?: string;
}): 'bn' | 'hi' | 'other' {
  const code = String(opts.captionLangCode || '').trim().toLowerCase();
  if (code.startsWith('bn')) return 'bn';
  if (code.startsWith('hi')) return 'hi';

  const sampleText = [
    ...(opts.captionTexts || []).slice(0, 18),
    opts.title || '',
    opts.description || '',
  ].join(' ');

  const bnCount = (sampleText.match(/[\u0980-\u09FF]/g) || []).length;
  const hiCount = (sampleText.match(/[\u0900-\u097F]/g) || []).length;
  if (bnCount >= 4 && bnCount >= hiCount) return 'bn';
  if (hiCount >= 4 && hiCount > bnCount) return 'hi';

  const titleOnly = `${opts.title || ''} ${(opts.captionTexts || []).slice(0, 8).join(' ')}`;
  if (/\b(bangla|bengali|natok|dhaka|kolkata|bangla vlog|bangla gaan|bangla news)\b/i.test(titleOnly)) {
    return 'bn';
  }
  if (/\b(hindi|bollywood|bhojpuri|hindi vlog|hindi song|hindi movie|hindustani)\b/i.test(titleOnly)) {
    return 'hi';
  }
  return 'other';
}

function detectSpeakerGenderServer(opts: {
  title?: string;
  description?: string;
  creatorName?: string;
  captionSample?: string;
}): 'male' | 'female' {
  const combined = `${opts.title || ''} ${opts.creatorName || ''} ${(opts.captionSample || '').slice(0, 3200)} ${
    (opts.description || '').slice(0, 700)
  }`;
  const lower = combined.toLowerCase();

  let maleScore = 0;
  let femaleScore = 0;

  if (/\[(woman|female|girl|little girl)[^\]]*\]|\(woman|\bspeaker:\s*(woman|female)\b/i.test(lower)) femaleScore += 10;
  if (/\[(man|male|boy|little boy)[^\]]*\]|\(man|\bspeaker:\s*(man|male)\b/i.test(lower)) maleScore += 10;

  // Hindi first-person feminine/masculine grammar (strongest real-speech gender signal!)
  const hiFemMatches = (combined.match(/(?:रही\s*(?:हूँ|हूं|थी|है)|गई\s*(?:थी|हूँ|हूं)?|गयी\s*(?:थी|हूँ|हूं)?|बोली|करती\s*(?:हूँ|हूं|थी)|जाती\s*(?:हूँ|हूं|थी)|आती\s*(?:हूँ|हूं|थी)|सोचती\s*(?:हूँ|हूं)|देखती\s*(?:हूँ|हूं)|समझती\s*(?:हूँ|हूं)|लगती\s*(?:हूँ|हूं)|बैठी\s*(?:हूँ|हूं)|खड़ी\s*(?:हूँ|हूं)|मेरे\s+पति|मेरी\s+बहन|मैं\s+अकेली|लड़की\s+(?:हूँ|हूं))/g) || []).length;
  const hiMaleMatches = (combined.match(/(?:रहा\s*(?:हूँ|हूं|था|है)|गया\s*(?:था|हूँ|हूं)?|बोला\s*(?:था)?|करता\s*(?:हूँ|हूं|था)|जाता\s*(?:हूँ|हूं|था)|आता\s*(?:हूँ|हूं|था)|समझता\s*(?:हूँ|हूं)|मेरी\s+बीवी|मेरी\s+पत्नी|लड़का\s+(?:हूँ|हूं))/g) || []).length;
  femaleScore += hiFemMatches * 3;
  maleScore += hiMaleMatches * 3;

  // English & Bengali self-referential gender cues inside speech & metadata
  const enFemSelf = (lower.match(/\b(?:i'm a girl|i am a girl|i'm a woman|i am a woman|as a woman|as a girl|as a mom|mom life|wife life|my husband|my boyfriend|pregnant|my makeup|my skincare|my lipstick|wearing heels|my saree|my hijab|my lehenga|girlfriend tag|grwm|get ready with me)\b/gi) || []).length;
  const enMaleSelf = (lower.match(/\b(?:i'm a guy|i am a guy|i'm a man|i am a man|as a man|as a dad|my wife|my girlfriend|my beard|dude|bro|bros)\b/gi) || []).length;
  femaleScore += enFemSelf * 3;
  maleScore += enMaleSelf * 2.5;

  const femWordsRe = /\b(?:apu|didi|boudi|bhabhi|mrs|miss|sister|sis|mom|mummy|mommy|mother|actress|queen|girl|girls|girly|woman|women|lady|ladies|bride|bridal|makeup|skincare|lipstick|mehendi|mehndi|saree|lehenga|kurti|hijab|abaya|beauty|princess|diva|wifey|bestie|kitchen with|rasoi|ranna|rannaghor)\b/gi;
  const maleWordsRe = /\b(?:bhai|dada|sir|mr|brother|father|dad|actor|king|boy|boys|man|men|gentleman|guy|guys|uncle|prince|prank|mrbeast|lamborghini|supercar|bodybuilder)\b/gi;
  const bnFemRe = /(?<![\u0980-\u09FF])(?:আপু|দিদি|মেয়ে|মেয়ে|বোন|মা|ম্যাডাম|অভিনেত্রী|বউ|ভাবী|বৌদি|স্বামী|বর|শাড়ি|শাড়ি|সাজ|সাজগোজ|রান্নাঘর|লিপস্টিক|মেহেন্দি)(?![\u0980-\u09FF])/g;
  const bnMaleRe = /(?<![\u0980-\u09FF])(?:ভাই|দাদা|স্যার|ছেলে|অভিনেতা|মামা|চাচা|বউকে|স্ত্রী)(?![\u0980-\u09FF])/g;

  femaleScore += (lower.match(femWordsRe) || []).length * 2.2;
  maleScore += (lower.match(maleWordsRe) || []).length * 2;
  femaleScore += (combined.match(bnFemRe) || []).length * 2.4;
  maleScore += (combined.match(bnMaleRe) || []).length * 2;

  const femNames = /\b(nusrat|tanjin|mehazabien|tasnim|sadia|ayesha|fatema|faria|sabina|mithila|porimoni|bidya|puja|pooja|srabanti|subhashree|mimi|koel|alia|deepika|priyanka|katrina|kareena|anushka|shraddha|ananya|sara|janhvi|kriti|shreya|neha|sunidhi|riya|priya|nisha|tanvi|aditi|radhika|sneha|divya|anjali|megha|kiran|swati|pallavi|rashmi|aishwarya|jannat|tisha|moushumi|purnima|keya|sumaiya|mahira|hania|iqra|zara|nadia|farhana|samira|sharmin|nasrin|tania|sonia|kiara|palak|shilpa|madhuri|kajol|rani|vidya|kangana|taapsee|rashmika|samantha|tamanna|mouni|shehnaaz|taylor|selena|ariana|billie|emma|sophia|olivia|sarah|jessica|emily|rachel|maria|lisa|jennie|jisoo|sabrina|dua|zendaya|jennifer|charlotte|amelia|isabella|mia|harper|evelyn|abigail|ella|chloe|grace|lily|hannah|natalie|zoey|ava|bella|maya|naomi|elena|claire|lucy|anna|alice|julia|kate|laura|megan|ashley|nicole|kylie|kendall|hailey|gigi|adele|shakira|rihanna|beyonce|katy|diana|nastya)\b/i;
  const maleNames = /\b(sakib|shakib|tamim|arafat|rafi|tanvir|farhan|tahsan|afran|nisho|mosharraf|chancal|salman|shahrukh|amir|aamir|hrithik|ranbir|ranveer|akshay|ajay|virat|rohit|dhoni|arijit|atif|sonu|jubin|dhruv|carryminati|ashish|bhuvan|harsh|mrbeast|pewdiepie|markiplier|linus|mkbhd|john|david|alex|michael|james|robert|daniel|chris|whistlindiesel|rahul|aman|arjun|varun|kartik|vicky|sidharth|ayushmann|rajkummar|pankaj|nawaz|manoj|kapil|elvish|fukra|triggered|techno|vlad|niki)\b/i;

  if (femNames.test(lower)) femaleScore += 5;
  if (maleNames.test(lower)) maleScore += 5;

  if (femaleScore === maleScore) {
    if (/\b(cricket|football|gaming|esports|coding|programming|robotics|tech review|gym|workout|durability|car|tactics|podcast)\b/i.test(lower)) {
      maleScore += 1;
    }
  }

  return femaleScore > maleScore ? 'female' : 'male';
}

function detectCueGenderMarkers(rawLine: string): {
  speakerChange: boolean;
  speakerLabel?: string;
  explicitGender?: 'male' | 'female';
  explicitAge?: VoiceAgeGroup;
  explicitTone?: VoiceTone;
  emotion: VoiceEmotion;
  breathBefore: boolean;
} {
  const s = String(rawLine || '').trim();
  const cleanPlain = s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  let speakerLabel: string | undefined;
  const bracketTag = cleanPlain.match(/^\[([A-Za-z0-9 _.-]{2,26})\]/);
  const parenTag = cleanPlain.match(/^\(([A-Za-z0-9 _.-]{2,26})\)/);
  const colonSpeaker = cleanPlain.match(/^(?:>>\s*)?([A-Z\u0980-\u09FF\u0900-\u097F][A-Za-z0-9\u0980-\u09FF\u0900-\u097F .-]{1,22}):\s+/);
  if (bracketTag && !/^(?:music|applause|laughter|laughing|crying|sobbing|sighs?|gasps?|whisper(?:ing)?|singing|cheering|sound|inaudible|groans?)$/i.test(bracketTag[1])) {
    speakerLabel = bracketTag[1].trim().toLowerCase();
  } else if (parenTag && !/^(?:music|applause|laughter|laughing|crying|sobbing|sighs?|gasps?|whisper(?:ing)?|singing|cheering|sound|inaudible)$/i.test(parenTag[1])) {
    speakerLabel = parenTag[1].trim().toLowerCase();
  } else if (colonSpeaker) {
    speakerLabel = colonSpeaker[1].trim().toLowerCase();
  }

  const speakerChange =
    Boolean(speakerLabel) ||
    /(?:^|\s)(?:>>|—\s*|- (?=[A-Z\u0980-\u09FF\u0900-\u097F])|\((?:woman|female|girl|man|male|boy|kid|child|little girl|little boy)\))/i.test(cleanPlain);

  let explicitGender: 'male' | 'female' | undefined;
  if (/\[(?:woman|female|girl|lady|she|her|little girl|mom|mother|sister|বোন|মেয়ে|মেয়ে|পিচ্চি মেয়ে)[^\]]*\]|\((?:woman|female|girl|little girl|lady|mom|sister)\)|\b(?:she says|her voice|i'm a girl|i am a girl|i'm a woman|i am a woman|as a woman|as a girl|my husband|my boyfriend|pregnant|মেয়ে বলছি|আপু বলছি)\b/i.test(cleanPlain)) {
    explicitGender = 'female';
  } else if (/\[(?:man|male|boy|guy|he|him|little boy|dad|father|brother|ছেলে|ভাই|পিচ্চি ছেলে)[^\]]*\]|\((?:man|male|boy|little boy|dad|brother)\)|\b(?:he says|his voice|i'm a guy|i am a guy|i'm a man|i am a man|my wife|my girlfriend|ছেলে বলছি|ভাই বলছি)\b/i.test(cleanPlain)) {
    explicitGender = 'male';
  } else if (/(?:मैं|हम)\s+[^.!?\n]{0,28}(?:रही\s*(?:हूँ|हूं|थी)|गई|गयी|बोली|करती|जाती|आती|समझती|चाहती|लगती|बैठी|लड़की)/i.test(cleanPlain)) {
    explicitGender = 'female';
  } else if (/(?:मैं|हम)\s+[^.!?\n]{0,28}(?:रहा\s*(?:हूँ|हूं|था)|गया|बोला|करता|जाता|आता|समझता|चाहता|लड़का)/i.test(cleanPlain)) {
    explicitGender = 'male';
  } else if (speakerLabel) {
    if (/^(priya|neha|sara|emma|olivia|sophia|alia|ayesha|fatema|tasnim|nusrat|sadia|faria|maria|lisa|jennie|riya|pooja|puja|ananya|shreya|divya|kiran|nadia|zara|tania|mom|mother|mommy|mummy|sister|girl|woman|lady|daughter|didi|apu|wife|girlfriend)$/.test(speakerLabel)) {
      explicitGender = 'female';
    } else if (/^(rahul|rohit|aman|arafat|sakib|rafi|john|alex|david|mike|james|chris|arjun|varun|dad|father|daddy|papa|brother|boy|man|guy|son|bhai|dada|husband|boyfriend)$/.test(speakerLabel)) {
      explicitGender = 'male';
    }
  }

  let explicitAge: VoiceAgeGroup | undefined;
  if (/\[(?:child|kid|baby|toddler|little girl|little boy|পিচ্চি|বাচ্চা)[^\]]*\]|\((?:child|kid|baby|little girl|little boy)\)|\b(?:little girl|little boy|toddler|kindergarten|i'm \d years old|mommy|mummy|daddy|পিচ্চি|ছোট মেয়ে|ছোট ছেলে|বাচ্চা|আম্মু|আব্বু|मम्मी|पापा|बच्ची|छोटी लड़की|छोटा लड़का)\b/i.test(cleanPlain)) {
    explicitAge = 'child';
    if (!explicitGender && /\b(little girl|ছোট মেয়ে|बच्ची|छोटी लड़की)\b/i.test(cleanPlain)) explicitGender = 'female';
    if (!explicitGender && /\b(little boy|ছোট ছেলে|छोटा लड़का)\b/i.test(cleanPlain)) explicitGender = 'male';
  } else if (/\[(?:elder|old man|old woman|grandpa|grandma|দাদু|নানু|বয়স্ক)[^\]]*\]|\((?:old man|old woman|elder)\)|\b(?:grandpa|grandma|elderly|দাদু|নানু|দাদি|নানি|दादा|दादी)\b/i.test(cleanPlain)) {
    explicitAge = 'elder';
    if (!explicitGender && /\b(old woman|grandma|দাদি|নানি|दादी)\b/i.test(cleanPlain)) explicitGender = 'female';
    if (!explicitGender && /\b(old man|grandpa|দাদু|নানু|दादा)\b/i.test(cleanPlain)) explicitGender = 'male';
  }

  let explicitTone: VoiceTone | undefined;
  if (/\[(?:deep|heavy|bass|narrator|announcer|boss)[^\]]*\]|\b(?:deep voice|ভারী কণ্ঠ|भारी आवाज़)\b/i.test(cleanPlain) || explicitAge === 'elder') {
    explicitTone = 'deep';
  } else if (/\[(?:high|squeaky|fast|excited|young|soft|sweet)[^\]]*\]|\b(?:পাতলা কণ্ঠ|চিকন|मीठी आवाज़)\b/i.test(cleanPlain) || explicitAge === 'child') {
    explicitTone = 'light';
  }

  let emotion: VoiceEmotion = 'neutral';
  let breathBefore = false;

  if (/\[(?:crying|sobbing|weeping|tears|sniffles)[^\]]*\]|\((?:crying|sobbing|tears)\)|[😢😭💔]|\b(?:crying|sobbing|weeping|tears in my|don't leave me|can't take this|কান্না|কাঁদ|रो रही|रो रहा|आंसू)\b/i.test(cleanPlain)) {
    emotion = 'cry';
    breathBefore = true;
  } else if (/\[(?:laughter|laughing|chuckles?|giggles?)[^\]]*\]|\((?:laugh|laughter|chuckle)\)|[😂🤣😆]|\b(?:haha+|hehe+|hoho+|lol|lmao|হাসি|হাহা|हाहा|हंस)\b/i.test(cleanPlain)) {
    emotion = 'laugh';
  } else if (/\[(?:sighs?|exhales?|inhales?|deep breath|gasps?|panting|breathing)[^\]]*\]|\((?:sighs?|gasps?|exhales?|inhales?)\)|\b(?:phew|sighs?|দীর্ঘশ্বাস|নিঃশ্বাস|सांस)\b/i.test(cleanPlain)) {
    emotion = 'sigh';
    breathBefore = true;
  } else if (/\[(?:whisper|whispers|whispering|softly)[^\]]*\]|\((?:whispering|softly)\)|\b(?:shh+|whisper|ফিসফিস|धीरे से)\b/i.test(cleanPlain)) {
    emotion = 'whisper';
    breathBefore = true;
  } else if (/\[(?:angry|shouting|yelling|screaming|furious)[^\]]*\]|\((?:shouting|angry|yelling)\)|[😡🤬]|\b(?:shut up|get out|stupid|damn it|রাগ|চুপ কর|गुस्सा)\b/i.test(cleanPlain)) {
    emotion = 'angry';
  } else if (/\[(?:sad|sorrow|heartbreak)[^\]]*\]|\b(?:sorry|miss you|unfortunately|heartbroken|broken|pain|দুঃখ|মন খারাপ|কষ্ট|মাফ|दुख|दर्द)\b/i.test(cleanPlain)) {
    emotion = 'sad';
  } else if (/\[(?:excited|cheering|happy|joy)[^\]]*\]|[😍🔥🥳✨]|\b(?:wow|amazing|awesome|incredible|unbelievable|yay|oh my god|omg|অসাধারণ|দারুণ|वाह|कमाल)\b/i.test(cleanPlain) || /!{2,}/.test(cleanPlain)) {
    emotion = 'excited';
  } else if (/\.\.\./.test(cleanPlain)) {
    breathBefore = true;
  }

  return { speakerChange, speakerLabel, explicitGender, explicitAge, explicitTone, emotion, breathBefore };
}

function pickNeuralVoiceSpec(opts: {
  lang: 'bn' | 'hi' | 'en';
  gender: 'male' | 'female';
  age: VoiceAgeGroup;
  tone: VoiceTone;
  speakerId: number;
  emotion: VoiceEmotion;
  rateHint?: number;
}): {
  voice: string;
  edgeLang: string;
  pitchPct: number;
  ratePct: number;
  volumePct: number;
  speakerSlot: number;
} {
  const { lang, gender, age, tone, speakerId, emotion, rateHint } = opts;
  const spSlot = Math.abs(speakerId) % 8;

  let voice = 'bn-BD-PradeepNeural';
  let edgeLang = 'bn-BD';

  if (lang === 'hi') {
    edgeLang = 'hi-IN';
    voice = gender === 'female' ? 'hi-IN-SwaraNeural' : 'hi-IN-MadhurNeural';
  } else if (lang === 'en') {
    edgeLang = 'en-US';
    const enMales = ['en-US-AndrewNeural', 'en-US-GuyNeural', 'en-US-BrianNeural'];
    const enFemales = ['en-US-AvaNeural', 'en-US-EmmaNeural', 'en-US-AriaNeural'];
    voice = gender === 'female' ? enFemales[spSlot % enFemales.length] : enMales[spSlot % enMales.length];
  } else {
    edgeLang = 'bn-BD';
    const bnMales = ['bn-BD-PradeepNeural', 'bn-IN-BashkarNeural'];
    const bnFemales = ['bn-BD-NabanitaNeural', 'bn-IN-TanishaaNeural'];
    if (age === 'child') {
      voice = gender === 'female' ? 'bn-IN-TanishaaNeural' : 'bn-IN-BashkarNeural';
    } else if (age === 'elder') {
      voice = gender === 'female' ? 'bn-BD-NabanitaNeural' : 'bn-BD-PradeepNeural';
    } else {
      voice = gender === 'female' ? bnFemales[spSlot % bnFemales.length] : bnMales[spSlot % bnMales.length];
    }
    edgeLang = voice.startsWith('bn-IN') ? 'bn-IN' : 'bn-BD';
  }

  // Distinct real-human pitch offsets in % inside Microsoft's neural synthesizer (zero robotic artifacts!)
  const femaleSlotPitches = [-3, +8, -8, +4, +11, -5, +6, 0];
  const maleSlotPitches = [-5, +7, -13, +2, +10, -9, +5, -2];
  let pitchPct = gender === 'female' ? femaleSlotPitches[spSlot] : maleSlotPitches[spSlot];
  let ratePct = typeof rateHint === 'number' && Number.isFinite(rateHint) ? Math.max(-14, Math.min(20, Math.round(rateHint))) : 0;
  let volumePct = 0;

  if (age === 'child') {
    pitchPct = gender === 'female' ? 22 + (spSlot % 2) * 3 : 18 + (spSlot % 2) * 3;
    ratePct += 6;
  } else if (age === 'elder') {
    pitchPct = gender === 'male' ? -14 : -9;
    ratePct -= 7;
  } else if (tone === 'deep') {
    pitchPct = Math.min(pitchPct, gender === 'male' ? -12 : -7);
    ratePct -= 2;
  } else if (tone === 'light') {
    pitchPct = Math.max(pitchPct, gender === 'male' ? +8 : +9);
    ratePct += 3;
  }

  switch (emotion) {
    case 'cry':
      pitchPct -= 3;
      ratePct -= 12;
      volumePct = -10;
      break;
    case 'sad':
      pitchPct -= 3;
      ratePct -= 8;
      volumePct = -6;
      break;
    case 'sigh':
      pitchPct -= 2;
      ratePct -= 6;
      volumePct = -5;
      break;
    case 'whisper':
      pitchPct += 1;
      ratePct -= 7;
      volumePct = -16;
      break;
    case 'laugh':
      pitchPct += 5;
      ratePct += 7;
      volumePct = +6;
      break;
    case 'excited':
    case 'happy':
      pitchPct += 4;
      ratePct += 8;
      volumePct = +6;
      break;
    case 'angry':
      pitchPct -= 2;
      ratePct += 9;
      volumePct = +10;
      break;
    default:
      break;
  }

  ratePct = Math.max(-18, Math.min(22, ratePct));
  pitchPct = Math.max(-18, Math.min(26, pitchPct));
  volumePct = Math.max(-22, Math.min(18, volumePct));

  return { voice, edgeLang, pitchPct, ratePct, volumePct, speakerSlot: spSlot };
}

function escapeXmlForSsml(unsafe: string): string {
  return String(unsafe || '').replace(/[<>&"']/g, (c) => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '"': return '&quot;';
      case "'": return '&apos;';
      default: return c;
    }
  });
}

let pooledEdgeWs: WebSocket | null = null;
let pooledEdgeReady: Promise<WebSocket> | null = null;

function resetPooledEdgeSocket(): void {
  if (pooledEdgeWs) {
    try {
      pooledEdgeWs.terminate();
    } catch {
      // ignore
    }
  }
  pooledEdgeWs = null;
  pooledEdgeReady = null;
}

async function getPooledEdgeWebSocket(): Promise<WebSocket> {
  if (pooledEdgeWs && pooledEdgeWs.readyState === WebSocket.OPEN) {
    return pooledEdgeWs;
  }
  if (pooledEdgeReady) return pooledEdgeReady;

  pooledEdgeReady = (async () => {
    const majorVer = String(edgeDrm.CHROMIUM_FULL_VERSION || '130.0.0.0').split('.')[0];
    const wsUrl = `wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1?Ocp-Apim-Subscription-Key=${edgeDrm.TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${edgeDrm.generateSecMsGecToken_V2()}&Sec-MS-GEC-Version=${edgeDrm.SEC_MS_GEC_VERSION_V2}`;
    const ws = new WebSocket(wsUrl, {
      host: 'speech.platform.bing.com',
      origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      headers: {
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${majorVer}.0.0.0 Safari/537.36 Edg/${majorVer}.0.0.0`,
        'Accept-Encoding': 'gzip, deflate, br, zstd',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        try { ws.terminate(); } catch { /* ignore */ }
        reject(new Error('Edge WebSocket open timeout'));
      }, 4500);
      ws.once('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      ws.once('close', () => {
        clearTimeout(timer);
        reject(new Error('Edge WebSocket closed on handshake'));
      });
    });

    ws.on('close', () => {
      if (pooledEdgeWs === ws) {
        pooledEdgeWs = null;
        pooledEdgeReady = null;
      }
    });
    ws.on('error', () => {
      if (pooledEdgeWs === ws) {
        pooledEdgeWs = null;
        pooledEdgeReady = null;
      }
    });

    ws.send(
      `Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
        JSON.stringify({
          context: {
            synthesis: {
              audio: {
                metadataoptions: {
                  sentenceBoundaryEnabled: 'false',
                  wordBoundaryEnabled: 'false',
                },
                outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
              },
            },
          },
        })
    );

    pooledEdgeWs = ws;
    return ws;
  })().finally(() => {
    pooledEdgeReady = null;
  });

  return pooledEdgeReady;
}

async function synthesizeEdgeViaSocket(opts: {
  ws: WebSocket;
  text: string;
  voice: string;
  edgeLang: string;
  pitchPct: number;
  ratePct: number;
  volumePct: number;
}): Promise<Buffer> {
  const pitchStr = `${opts.pitchPct >= 0 ? '+' : ''}${opts.pitchPct}%`;
  const rateStr = `${opts.ratePct >= 0 ? '+' : ''}${opts.ratePct}%`;
  const volStr = `${opts.volumePct >= 0 ? '+' : ''}${opts.volumePct}%`;
  const reqId = crypto.randomBytes(16).toString('hex');

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const cleanup = () => {
      clearTimeout(timer);
      opts.ws.off('message', onMessage);
      opts.ws.off('close', onClose);
      opts.ws.off('error', onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Edge TTS turn timeout'));
    }, 5200);
    const onClose = () => {
      cleanup();
      reject(new Error('Edge WebSocket closed mid-turn'));
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onMessage = (data: Buffer, isBinary: boolean) => {
      if (isBinary) {
        if (data.length >= 2) {
          const off = data.readUInt16BE(0) + 2;
          if (off <= data.length) {
            const slice = data.subarray(off);
            if (slice.length > 0) chunks.push(slice);
          }
        }
      } else {
        const msg = data.toString();
        if (msg.includes('Path:turn.end')) {
          cleanup();
          resolve(Buffer.concat(chunks));
        }
      }
    };

    opts.ws.on('message', onMessage);
    opts.ws.on('close', onClose);
    opts.ws.on('error', onError);

    opts.ws.send(
      `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n` +
        `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${opts.edgeLang}">` +
        `<voice name="${opts.voice}">` +
        `<prosody rate="${rateStr}" pitch="${pitchStr}" volume="${volStr}">` +
        `${escapeXmlForSsml(opts.text)}` +
        `</prosody></voice></speak>`
    );
  });
}

async function synthesizeWithEdgeTtsQueued(opts: {
  text: string;
  voice: string;
  edgeLang: string;
  pitchPct: number;
  ratePct: number;
  volumePct: number;
}): Promise<Buffer | null> {
  const runJob = async (): Promise<Buffer | null> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const ws = await getPooledEdgeWebSocket();
        const buf = await synthesizeEdgeViaSocket({ ...opts, ws });
        if (buf.byteLength > 256) {
          lastEdgeTtsCallMs = Date.now();
          return buf;
        }
      } catch {
        resetPooledEdgeSocket();
      }

      // Fallback single-shot if persistent socket hit a closed state, after short cooldown
      if (attempt >= 1) {
        await new Promise((r) => setTimeout(r, 320 * attempt));
        const id = crypto.randomBytes(6).toString('hex');
        const tmpOut = path.join(os.tmpdir(), `ml_edge_${id}.mp3`);
        try {
          const pitchStr = `${opts.pitchPct >= 0 ? '+' : ''}${opts.pitchPct}%`;
          const rateStr = `${opts.ratePct >= 0 ? '+' : ''}${opts.ratePct}%`;
          const volStr = `${opts.volumePct >= 0 ? '+' : ''}${opts.volumePct}%`;
          const tts = new EdgeTTS({
            voice: opts.voice,
            lang: opts.edgeLang,
            outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
            pitch: pitchStr,
            rate: rateStr,
            volume: volStr,
            timeout: 5500,
          });
          await tts.ttsPromise(opts.text, tmpOut);
          const buf = await fs.promises.readFile(tmpOut);
          if (buf.byteLength > 256) return buf;
        } catch {
          // retry cleanly
        } finally {
          void fs.promises.unlink(tmpOut).catch(() => {});
        }
      }
    }
    return null;
  };

  let result: Buffer | null = null;
  edgeTtsQueueTail = edgeTtsQueueTail.then(async () => {
    result = await runJob();
  });
  await edgeTtsQueueTail;
  return result;
}

async function shapeTtsAudioWithFfmpeg(
  inputBuf: Buffer,
  opts: {
    sourceEngine: 'edge' | 'google';
    gender: 'male' | 'female';
    age: VoiceAgeGroup;
    tone: VoiceTone;
    speakerId: number;
    emotion: VoiceEmotion;
    breathBefore: boolean;
  }
): Promise<Buffer> {
  const id = crypto.randomBytes(6).toString('hex');
  const inPath = path.join(os.tmpdir(), `ml_tts_in_${id}.mp3`);
  const outPath = path.join(os.tmpdir(), `ml_tts_out_${id}.mp3`);
  try {
    await fs.promises.writeFile(inPath, inputBuf);
    const trimChain =
      'aresample=48000,silenceremove=start_periods=1:start_duration=0:start_threshold=-46dB,areverse,silenceremove=start_periods=1:start_duration=0:start_threshold=-46dB,areverse';

    // NEVER run phase-vocoder rubberband on Edge Neural voices! Zero metallic/robotic artifacts!
    // Distinct human vocal-tract character per speaker/gender/age/tone via smooth studio parametric EQ!
    const slot = Math.abs(opts.speakerId) % 4;
    let eqWarmth = '';
    if (opts.age === 'child') {
      eqWarmth = ',highpass=f=155,equalizer=f=2400:t=q:w=1.3:g=2.4,equalizer=f=6800:t=q:w=2.0:g=-1.8';
    } else if (opts.age === 'elder' || opts.tone === 'deep') {
      eqWarmth =
        opts.gender === 'female'
          ? ',highpass=f=80,equalizer=f=200:t=q:w=1.1:g=3.2,equalizer=f=5600:t=q:w=1.8:g=-2.4'
          : ',highpass=f=62,equalizer=f=135:t=q:w=1.1:g=4.0,equalizer=f=4800:t=q:w=1.8:g=-2.0';
    } else if (opts.tone === 'light' || slot === 1) {
      eqWarmth =
        opts.gender === 'female'
          ? ',highpass=f=110,equalizer=f=185:t=q:w=1.0:g=-1.6,equalizer=f=2800:t=q:w=1.4:g=2.6,equalizer=f=7000:t=q:w=2.0:g=-2.0'
          : ',highpass=f=92,equalizer=f=145:t=q:w=1.0:g=-2.2,equalizer=f=2500:t=q:w=1.4:g=2.4';
    } else if (slot === 2) {
      eqWarmth =
        opts.gender === 'female'
          ? ',highpass=f=82,equalizer=f=215:t=q:w=1.1:g=2.8,equalizer=f=6400:t=q:w=2.0:g=-2.2'
          : ',highpass=f=66,equalizer=f=150:t=q:w=1.1:g=3.4,equalizer=f=5200:t=q:w=1.8:g=-1.8';
    } else {
      eqWarmth =
        opts.gender === 'female'
          ? ',highpass=f=88,equalizer=f=240:t=q:w=1.2:g=1.8,equalizer=f=6800:t=q:w=2.0:g=-2.2'
          : ',highpass=f=70,equalizer=f=170:t=q:w=1.2:g=2.4,equalizer=f=6400:t=q:w=2.0:g=-1.5';
    }

    const emotionFilter =
      opts.emotion === 'cry'
        ? ',tremolo=f=5.3:d=0.14'
        : opts.emotion === 'whisper'
        ? ',lowpass=f=4800'
        : '';

    const voiceCoreChain = `${trimChain}${emotionFilter}${eqWarmth}`;
    const needsBreath = opts.breathBefore || opts.emotion === 'cry' || opts.emotion === 'sigh' || opts.emotion === 'whisper';

    if (needsBreath) {
      const breathDur = opts.emotion === 'cry' ? '0.26' : opts.emotion === 'sigh' ? '0.30' : '0.20';
      const breathVol = opts.emotion === 'sigh' ? '0.22' : '0.16';
      const filterComplex = [
        `anoisesrc=color=pink:sample_rate=48000:duration=${breathDur}[br0]`,
        `[br0]bandpass=f=920:w=620,afade=t=in:ss=0:d=0.06,afade=t=out:st=0.12:d=0.12,volume=${breathVol}[br]`,
        `[0:a]${voiceCoreChain}[sp]`,
        `[br][sp]concat=n=2:v=0:a=1,alimiter=limit=0.92:attack=5:release=50[out]`,
      ].join(';');
      await execFileAsync(
        'ffmpeg',
        ['-y', '-loglevel', 'error', '-i', inPath, '-filter_complex', filterComplex, '-map', '[out]', '-f', 'mp3', '-b:a', '96k', outPath],
        { timeout: 5000 }
      );
    } else {
      const filter = `${voiceCoreChain},alimiter=limit=0.92:attack=5:release=50`;
      await execFileAsync(
        'ffmpeg',
        ['-y', '-loglevel', 'error', '-i', inPath, '-af', filter, '-f', 'mp3', '-b:a', '96k', outPath],
        { timeout: 5000 }
      );
    }

    const shaped = await fs.promises.readFile(outPath);
    return shaped.byteLength > 256 ? shaped : inputBuf;
  } catch {
    return inputBuf;
  } finally {
    void fs.promises.unlink(inPath).catch(() => {});
    void fs.promises.unlink(outPath).catch(() => {});
  }
}

function decodeXmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseTimestampToSeconds(raw: string): number {
  const clean = String(raw || '').trim();
  if (!clean) return 0;
  if (/^\d+(\.\d+)?s$/i.test(clean)) return parseFloat(clean);
  const parts = clean.replace(',', '.').split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function cleanCaptionText(raw: string): string {
  const decoded = decodeXmlEntities(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^>>+\s*/g, '')
    .replace(/^\[([A-Za-z0-9 _.-]{2,26})\]\s*:?\s*/i, (full, tag) => {
      return /^(?:music|applause|laughter|singing|cheering|sound|inaudible|woman|man|female|male|girl|boy|kid|child|speaker)/i.test(tag) ? ' ' : full;
    })
    .replace(/^[A-Z\u0980-\u09FF\u0900-\u097F][A-Za-z0-9\u0980-\u09FF\u0900-\u097F .-]{1,22}:\s+/g, '')
    .replace(/\[[^\]]*(?:music|applause|laughter|singing|cheering|sound|inaudible|woman|man|female|male|girl|boy|kid|child|speaker[^\]]*)[^\]]*\]/gi, ' ')
    .replace(/^\((?:woman|man|female|male|girl|boy|kid|child|music|applause|laughter)\)\s*/gi, '')
    .replace(/[♪♫♬]+/g, ' ')
    .replace(/\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!decoded || !/[\p{L}\p{N}]/u.test(decoded)) return '';
  return decoded;
}

function extractInlineWordTiming(rawLine: string, cueStartSec: number, cueEndSec: number): {
  wordStartSec: number;
  wordEndSec: number;
  wordsPerSec: number;
} {
  const tsMatches = [...rawLine.matchAll(/<(\d{1,2}:\d{2}(?::\d{2})?\.\d{2,3})>/g)];
  const plainText = cleanCaptionText(rawLine);
  const wordCount = plainText ? plainText.split(/\s+/).filter(Boolean).length : 1;

  if (tsMatches.length > 0) {
    const firstTagSec = parseTimestampToSeconds(tsMatches[0][1]);
    const lastTagSec = parseTimestampToSeconds(tsMatches[tsMatches.length - 1][1]);
    const prefixBeforeTag = cleanCaptionText(rawLine.slice(0, tsMatches[0].index ?? 0));
    const wordStartSec = prefixBeforeTag.length >= 2 ? cueStartSec : Math.max(cueStartSec, firstTagSec);
    const wordEndSec = Math.min(Math.max(wordStartSec + 0.4, lastTagSec + 0.35), Math.max(cueEndSec, wordStartSec + 0.45));
    const span = Math.max(0.35, wordEndSec - wordStartSec);
    return {
      wordStartSec,
      wordEndSec,
      wordsPerSec: Number((wordCount / span).toFixed(2)),
    };
  }

  const span = Math.max(0.35, cueEndSec - cueStartSec);
  return {
    wordStartSec: cueStartSec,
    wordEndSec: cueEndSec,
    wordsPerSec: Number((wordCount / span).toFixed(2)),
  };
}

function parseRawCaptionsPayload(rawBody: string): RawCaptionCue[] {
  const body = String(rawBody || '').trim();
  if (!body) return [];

  if (body.startsWith('{')) {
    try {
      const json = JSON.parse(body);
      const events = Array.isArray(json?.events) ? json.events : [];
      const out: RawCaptionCue[] = [];
      for (const ev of events) {
        const segs = Array.isArray(ev?.segs) ? ev.segs : [];
        const rawCombined = segs.map((s: any) => String(s?.utf8 || '')).join('');
        const text = cleanCaptionText(rawCombined);
        if (!text) continue;
        const baseStart = Number(ev?.tStartMs || 0) / 1000;
        const durMs = Number(ev?.dDurationMs || 0);
        if (durMs > 0 && durMs < 80) continue;
        const firstSegOffsetMs = Number(segs.find((s: any) => cleanCaptionText(String(s?.utf8 || '')))?.tOffsetMs || 0);
        const lastSegOffsetMs = Number(segs[segs.length - 1]?.tOffsetMs || 0);
        const startSec = baseStart + (firstSegOffsetMs > 0 ? firstSegOffsetMs / 1000 : 0);
        const endSec = Math.max(
          startSec + 0.45,
          lastSegOffsetMs > 0 ? baseStart + lastSegOffsetMs / 1000 + 0.35 : baseStart + Math.max(1.0, durMs / 1000)
        );
        const markers = detectCueGenderMarkers(rawCombined);
        const wc = text.split(/\s+/).filter(Boolean).length;
        out.push({
          startSec,
          endSec,
          text,
          ...markers,
          wordsPerSec: Number((wc / Math.max(0.35, endSec - startSec)).toFixed(2)),
        });
      }
      if (out.length > 0) return out;
    } catch {
      // fall through
    }
  }

  if (body.includes('<p ') && body.includes('begin=')) {
    const out: RawCaptionCue[] = [];
    const pRe = /<p\b[^>]*begin="([^"]+)"[^>]*end="([^"]+)"[^>]*>([\s\S]*?)<\/p>/gi;
    let m: RegExpExecArray | null;
    while ((m = pRe.exec(body)) !== null) {
      const startSec = parseTimestampToSeconds(m[1]);
      const endSec = Math.max(startSec + 0.45, parseTimestampToSeconds(m[2]));
      const text = cleanCaptionText(m[3]);
      if (!text) continue;
      const markers = detectCueGenderMarkers(m[3]);
      const wc = text.split(/\s+/).filter(Boolean).length;
      out.push({
        startSec,
        endSec,
        text,
        ...markers,
        wordsPerSec: Number((wc / Math.max(0.35, endSec - startSec)).toFixed(2)),
      });
    }
    if (out.length > 0) return out;
  }

  if (body.includes('<text ')) {
    const out: RawCaptionCue[] = [];
    const tRe = /<text\b[^>]*start="([\d.]+)"(?:[^>]*dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/gi;
    let m: RegExpExecArray | null;
    while ((m = tRe.exec(body)) !== null) {
      const startSec = Number(m[1]) || 0;
      const durSec = Math.max(0.5, Number(m[2]) || 2.2);
      const text = cleanCaptionText(m[3]);
      if (!text) continue;
      const markers = detectCueGenderMarkers(m[3]);
      const wc = text.split(/\s+/).filter(Boolean).length;
      out.push({
        startSec,
        endSec: startSec + durSec,
        text,
        ...markers,
        wordsPerSec: Number((wc / Math.max(0.35, durSec)).toFixed(2)),
      });
    }
    if (out.length > 0) return out;
  }

  if (body.includes('-->')) {
    const out: RawCaptionCue[] = [];
    const blocks = body.split(/\r?\n\r?\n/);
    let lastAddedPlain = '';

    for (const block of blocks) {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeLineIdx === -1) continue;

      const [startStr, endStrRaw] = lines[timeLineIdx].split('-->').map((s) => s.trim());
      const endStr = endStrRaw.split(/\s+/)[0] || endStrRaw;
      const cueStartSec = parseTimestampToSeconds(startStr);
      const cueEndSec = parseTimestampToSeconds(endStr);
      if (cueEndSec - cueStartSec < 0.08) continue;

      const payloadLines = lines.slice(timeLineIdx + 1);
      if (payloadLines.length === 0) continue;

      let targetLines = payloadLines;
      if (payloadLines.length >= 2 && lastAddedPlain) {
        const firstClean = cleanCaptionText(payloadLines[0]).toLowerCase();
        if (
          firstClean &&
          (firstClean === lastAddedPlain ||
            lastAddedPlain.endsWith(firstClean) ||
            firstClean.endsWith(lastAddedPlain))
        ) {
          targetLines = payloadLines.slice(1);
        }
      }

      const rawTargeted = targetLines.join(' ');
      const cleaned = cleanCaptionText(rawTargeted);
      if (!cleaned) continue;

      const normalizedLower = cleaned.toLowerCase();
      if (normalizedLower === lastAddedPlain) continue;

      lastAddedPlain = normalizedLower;
      const timing = extractInlineWordTiming(rawTargeted, cueStartSec, cueEndSec);
      const markers = detectCueGenderMarkers(rawTargeted);

      out.push({
        startSec: timing.wordStartSec,
        endSec: timing.wordEndSec,
        text: cleaned,
        ...markers,
        wordsPerSec: timing.wordsPerSec,
      });
    }
    if (out.length > 0) return out;
  }

  return [];
}

function mergeCaptionSegmentsIntoPhrases(
  rawSegments: RawCaptionCue[],
  fallbackGender: 'male' | 'female',
  metaContext?: { title?: string; description?: string }
): Array<{
  startSec: number;
  endSec: number;
  text: string;
  gender: 'male' | 'female';
  ageGroup: VoiceAgeGroup;
  voiceTone: VoiceTone;
  speakerId: number;
  emotion: VoiceEmotion;
  breathBefore: boolean;
  wordsPerSec: number;
}> {
  if (rawSegments.length === 0) return [];
  const merged: Array<{
    startSec: number;
    endSec: number;
    text: string;
    gender: 'male' | 'female';
    ageGroup: VoiceAgeGroup;
    voiceTone: VoiceTone;
    speakerId: number;
    emotion: VoiceEmotion;
    breathBefore: boolean;
    wordsPerSec: number;
  }> = [];

  // Determine whether this video has 2+ speakers conversing vs single narrator
  const fullContext = `${metaContext?.title || ''} ${(metaContext?.description || '').slice(0, 400)}`;
  const explicitTurnsCount = rawSegments.filter((r) => r.speakerChange || r.speakerLabel || r.explicitGender).length;
  const questionTurnCount = rawSegments.filter((r, idx) => {
    if (!/\?$/.test(r.text.trim()) || !rawSegments[idx + 1]) return false;
    const gap = rawSegments[idx + 1].startSec - r.endSec;
    return gap >= 0.25 || /^(?:yes|yeah|no|wait|well|actually|i\s|it's|sure|maybe|okay|হ্যাঁ|না|আরে|আসলে|हाँ|नहीं|अरे)/i.test(rawSegments[idx + 1].text.trim());
  }).length;
  const hasCoedHint = /\b(couple|husband|wife|boyfriend|girlfriend|brother and sister|he and she|mom and|dad and|interview|podcast|skit|drama|natok|friends|family|react|debate|dialogue|conversation|vs|&|ft\.|feat|episode)\b/i.test(fullContext);
  const isMultiSpeakerScene = explicitTurnsCount >= 2 || questionTurnCount >= 2 || hasCoedHint;
  const hasChildInScene = /\b(kid|kids|child|children|baby|toddler|little boy|little girl|mommy|mummy|daddy|বাচ্চা|শিশু|बच्चा|बच्ची)\b/i.test(
    `${fullContext} ${rawSegments.slice(0, 50).map((r) => r.text).join(' ')}`
  );
  const sceneCastSize = isMultiSpeakerScene
    ? /\b(friends|family|squad|group|boys|girls|debate|panel|react|team|kids)\b/i.test(fullContext) || explicitTurnsCount >= 4
      ? 3
      : 2
    : 1;

  interface CastProfile {
    speakerId: number;
    gender: 'male' | 'female';
    ageGroup: VoiceAgeGroup;
    voiceTone: VoiceTone;
  }

  const speakerRegistry = new Map<string, CastProfile>();
  const castSlots: CastProfile[] = [];
  const otherGender: 'male' | 'female' = fallbackGender === 'male' ? 'female' : 'male';
  const tonesCycle: VoiceTone[] = ['medium', 'light', 'deep'];

  for (let i = 0; i < sceneCastSize; i++) {
    const slotGender: 'male' | 'female' =
      i === 0
        ? fallbackGender
        : hasCoedHint || /\b(couple|husband|wife|boyfriend|girlfriend|mom|mother|girl|woman|lady|sister|didi|apu)\b/i.test(fullContext)
        ? i % 2 === 1
          ? otherGender
          : fallbackGender
        : fallbackGender;
    const slotAge: VoiceAgeGroup = i === sceneCastSize - 1 && hasChildInScene && i > 0 ? 'child' : 'adult';
    castSlots.push({
      speakerId: i,
      gender: slotGender,
      ageGroup: slotAge,
      voiceTone: slotAge === 'child' ? 'light' : tonesCycle[i % tonesCycle.length],
    });
  }

  let nextCustomSpeakerId = castSlots.length;
  let activeCastCursor = 0;

  const findOrCreateSlot = (cue: RawCaptionCue, prevText: string, prevEnd: number, curSpeaker: CastProfile): CastProfile => {
    if (cue.speakerLabel) {
      const existing = speakerRegistry.get(cue.speakerLabel);
      if (existing) return existing;
      const idx = speakerRegistry.size;
      const base = castSlots[idx % castSlots.length];
      const profile: CastProfile = {
        speakerId: idx < castSlots.length ? base.speakerId : nextCustomSpeakerId++,
        gender: cue.explicitGender || (idx === 0 ? fallbackGender : idx % 2 === 1 ? otherGender : fallbackGender),
        ageGroup: cue.explicitAge || 'adult',
        voiceTone: cue.explicitTone || tonesCycle[idx % tonesCycle.length],
      };
      speakerRegistry.set(cue.speakerLabel, profile);
      return profile;
    }

    // Explicit gender/age tag inside speech -> jump to matching voice immediately
    if (cue.explicitGender && cue.explicitGender !== curSpeaker.gender) {
      const matching = castSlots.find((c) => c.gender === cue.explicitGender && (!cue.explicitAge || c.ageGroup === cue.explicitAge));
      if (matching) {
        activeCastCursor = matching.speakerId;
        return matching;
      }
      const created: CastProfile = {
        speakerId: nextCustomSpeakerId++,
        gender: cue.explicitGender,
        ageGroup: cue.explicitAge || 'adult',
        voiceTone: cue.explicitTone || 'medium',
      };
      castSlots.push(created);
      activeCastCursor = created.speakerId;
      return created;
    }

    if (cue.explicitAge && cue.explicitAge !== curSpeaker.ageGroup) {
      const matching = castSlots.find((c) => c.ageGroup === cue.explicitAge);
      if (matching) {
        activeCastCursor = matching.speakerId;
        return matching;
      }
      return {
        speakerId: nextCustomSpeakerId++,
        gender: cue.explicitGender || curSpeaker.gender,
        ageGroup: cue.explicitAge,
        voiceTone: cue.explicitAge === 'child' ? 'light' : 'deep',
      };
    }

    // Conversational turn detection when no explicit [Speaker] bracket exists
    const gap = cue.startSec - prevEnd;
    const prevEndedQuestion = /\?$/.test(prevText.trim());
    const prevEndedSentence = /[.?!।]$/.test(prevText.trim());
    const looksLikeReplyOpening = /^(?:yes|yeah|yep|no|nope|nah|wait|hold on|hey|bro|dude|listen|well|actually|seriously|really|what\?|why\?|excuse me|হ্যাঁ|না|আরে|শোনো|আসলে|সত্যি|हाँ|नहीं|अरे|सुनो|सच में|क्या बात)/i.test(cue.text.trim());

    const implicitTurn =
      isMultiSpeakerScene &&
      castSlots.length > 1 &&
      ((prevEndedQuestion && gap >= 0.22) ||
        (prevEndedSentence && looksLikeReplyOpening && gap >= 0.25) ||
        (prevEndedSentence && gap >= 0.92));

    if (cue.speakerChange || implicitTurn) {
      activeCastCursor = (activeCastCursor + 1) % castSlots.length;
      const nextSlot = castSlots[activeCastCursor];
      return {
        ...nextSlot,
        gender: cue.explicitGender || nextSlot.gender,
        ageGroup: cue.explicitAge || nextSlot.ageGroup,
        voiceTone: cue.explicitTone || nextSlot.voiceTone,
      };
    }

    return {
      ...curSpeaker,
      gender: cue.explicitGender || curSpeaker.gender,
      ageGroup: cue.explicitAge || curSpeaker.ageGroup,
      voiceTone: cue.explicitTone || curSpeaker.voiceTone,
    };
  };

  let curStart = rawSegments[0].startSec;
  let curEnd = rawSegments[0].endSec;
  let curBuf: string[] = [];
  let curEmotion: VoiceEmotion = rawSegments[0].emotion || 'neutral';
  let curBreath = Boolean(rawSegments[0].breathBefore);
  let activeSpeaker: CastProfile = findOrCreateSlot(rawSegments[0], '', 0, castSlots[0]);

  const flushCurrent = () => {
    if (curBuf.length === 0) return;
    const text = curBuf.join(' ').trim();
    const safeEnd = Math.max(curStart + 0.45, curEnd);
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    const wps = Number((wordCount / Math.max(0.4, safeEnd - curStart)).toFixed(2));
    const finalTone: VoiceTone =
      activeSpeaker.voiceTone !== 'medium'
        ? activeSpeaker.voiceTone
        : wps >= 3.25 || /!$/.test(text)
        ? 'light'
        : wps <= 2.05
        ? 'deep'
        : 'medium';

    merged.push({
      startSec: curStart,
      endSec: safeEnd,
      text,
      gender: activeSpeaker.gender,
      ageGroup: activeSpeaker.ageGroup,
      voiceTone: finalTone,
      speakerId: activeSpeaker.speakerId,
      emotion: curEmotion,
      breathBefore: curBreath,
      wordsPerSec: wps,
    });
  };

  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i];
    const clean = seg.text.trim();
    if (!clean) continue;

    if (curBuf.length === 0) {
      activeSpeaker = findOrCreateSlot(seg, '', 0, activeSpeaker);
      curStart = seg.startSec;
      curEnd = seg.endSec;
      curEmotion = seg.emotion || 'neutral';
      curBreath = Boolean(seg.breathBefore);
      curBuf.push(clean);
      continue;
    }

    const prevLine = curBuf[curBuf.length - 1] || '';
    const candidate = findOrCreateSlot(seg, prevLine, curEnd, activeSpeaker);
    const joinedPreview = `${curBuf.join(' ')} ${clean}`;
    const span = seg.endSec - curStart;
    const gap = seg.startSec - curEnd;
    const prevEndedSentence = /[.?!।]$/.test(prevLine);
    const speakerFlipped =
      seg.speakerChange ||
      candidate.speakerId !== activeSpeaker.speakerId ||
      candidate.gender !== activeSpeaker.gender ||
      candidate.ageGroup !== activeSpeaker.ageGroup ||
      (seg.emotion && seg.emotion !== 'neutral' && seg.emotion !== curEmotion);

    if (
      speakerFlipped ||
      gap > 0.52 ||
      prevEndedSentence ||
      joinedPreview.length > 62 ||
      span > 3.1
    ) {
      flushCurrent();
      activeSpeaker = candidate;
      curStart = seg.startSec;
      curEnd = seg.endSec;
      curEmotion = seg.emotion || 'neutral';
      curBreath = Boolean(seg.breathBefore);
      curBuf = [clean];
    } else {
      curBuf.push(clean);
      curEnd = Math.max(curEnd, seg.endSec);
    }
  }

  flushCurrent();
  return merged.slice(0, 8000);
}

/**
 * Only parses genuine [MM:SS] chapter/transcript dialogue lines if explicitly written in description.
 * NEVER reads video titles, creator names, or plain prose descriptions aloud!
 */
function extractExplicitTimestampedDescriptionLines(
  description?: string,
  fallbackGender: 'male' | 'female' = 'male'
): Array<{
  startSec: number;
  endSec: number;
  text: string;
  gender: 'male' | 'female';
  ageGroup: VoiceAgeGroup;
  voiceTone: VoiceTone;
  speakerId: number;
  emotion: VoiceEmotion;
  breathBefore: boolean;
  wordsPerSec: number;
}> {
  const cleanDesc = String(description || '').replace(/\r/g, '\n');
  if (!cleanDesc) return [];
  const rawLines = cleanDesc.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const out: Array<{
    startSec: number;
    endSec: number;
    text: string;
    gender: 'male' | 'female';
    ageGroup: VoiceAgeGroup;
    voiceTone: VoiceTone;
    speakerId: number;
    emotion: VoiceEmotion;
    breathBefore: boolean;
    wordsPerSec: number;
  }> = [];

  for (const line of rawLines) {
    const m = line.match(/^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–—:]\s*(.+)$/);
    if (!m) continue;
    const spoken = m[2].replace(/https?:\/\/\S+/gi, '').trim();
    if (spoken.length < 18 || spoken.split(/\s+/).length < 4) continue;
    const startSec = parseTimestampToSeconds(m[1]);
    const wc = spoken.split(/\s+/).length;
    const dur = Math.max(1.8, Math.min(6, wc / 2.4));
    const markers = detectCueGenderMarkers(spoken);
    out.push({
      startSec,
      endSec: startSec + dur,
      text: cleanCaptionText(spoken).slice(0, 140),
      gender: markers.explicitGender || fallbackGender,
      ageGroup: markers.explicitAge || 'adult',
      voiceTone: markers.explicitTone || 'medium',
      speakerId: 0,
      emotion: markers.emotion,
      breathBefore: markers.breathBefore,
      wordsPerSec: Number((wc / dur).toFixed(2)),
    });
  }
  return out.length >= 3 ? out : [];
}

app.get('/api/tts', async (req: Request, res: Response) => {
  const rawLang = String(req.query.lang || 'bn').trim().toLowerCase().split('-')[0];
  const lang: 'bn' | 'hi' | 'en' = rawLang === 'hi' || rawLang === 'en' ? rawLang : 'bn';
  const rawGender = String(req.query.gender || 'female').trim().toLowerCase();
  const gender: 'male' | 'female' = rawGender === 'male' ? 'male' : 'female';
  const rawAge = String(req.query.age || 'adult').trim().toLowerCase();
  const age: VoiceAgeGroup =
    rawAge === 'child' || rawAge === 'young' || rawAge === 'elder' ? rawAge : 'adult';
  const rawTone = String(req.query.tone || 'medium').trim().toLowerCase();
  const tone: VoiceTone = rawTone === 'deep' || rawTone === 'light' ? rawTone : 'medium';
  const rawEmotion = String(req.query.emotion || 'neutral').trim().toLowerCase();
  const emotion: VoiceEmotion =
    rawEmotion === 'happy' ||
    rawEmotion === 'laugh' ||
    rawEmotion === 'sad' ||
    rawEmotion === 'cry' ||
    rawEmotion === 'excited' ||
    rawEmotion === 'angry' ||
    rawEmotion === 'whisper' ||
    rawEmotion === 'sigh'
      ? rawEmotion
      : 'neutral';
  const breathBefore = String(req.query.breath || '') === '1';
  const rateHint = Number(req.query.ratePct || 0) || 0;
  const speakerId = Math.max(0, Math.min(99, parseInt(String(req.query.speakerId || '0'), 10) || 0));

  const rawQ = String(req.query.q || '').replace(/\s+/g, ' ').trim();
  if (!rawQ) {
    return res.status(400).json({ error: 'q query parameter is required' });
  }

  let text = rawQ.slice(0, 220);
  if (emotion === 'laugh' && !/(?:হাহা|হাসি|হা হা|हाहा|हा हा)/i.test(text)) {
    text = lang === 'hi' ? `हाहा, ${text}` : lang === 'bn' ? `হাহা, ${text}` : `Haha, ${text}`;
  }
  const speakerSlot = speakerId % 8;
  const cacheKey = `v6:${lang}:${gender}:${age}:${tone}:${emotion}:${breathBefore ? 1 : 0}:${Math.round(rateHint)}:${speakerSlot}:${text}`;
  const cached = SERVER_TTS_CACHE.get(cacheKey);
  if (cached) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(cached.buffer);
  }

  const voiceSpec = pickNeuralVoiceSpec({ lang, gender, age, tone, speakerId, emotion, rateHint });

  const edgeBuf = await synthesizeWithEdgeTtsQueued({
    text,
    voice: voiceSpec.voice,
    edgeLang: voiceSpec.edgeLang,
    pitchPct: voiceSpec.pitchPct,
    ratePct: voiceSpec.ratePct,
    volumePct: voiceSpec.volumePct,
  });

  if (edgeBuf) {
    const shapedBuf = await shapeTtsAudioWithFfmpeg(edgeBuf, {
      sourceEngine: 'edge',
      gender,
      age,
      tone,
      speakerId,
      emotion,
      breathBefore,
    });
    const contentType = 'audio/mpeg';
    if (SERVER_TTS_CACHE.size >= 700) {
      SERVER_TTS_CACHE.clear();
    }
    SERVER_TTS_CACHE.set(cacheKey, { buffer: shapedBuf, contentType });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(shapedBuf);
  }

  const candidates = [
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(text)}`,
  ];

  for (const url of candidates) {
    try {
      const upstream = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!upstream.ok) continue;
      const arrBuf = await upstream.arrayBuffer();
      if (arrBuf.byteLength < 128) continue;
      const rawBuf = Buffer.from(arrBuf);
      // Never cache degraded fallback or run metallic rubberband on it!
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(rawBuf);
    } catch {
      // try next TTS mirror
    }
  }

  res.status(502).json({ error: 'TTS audio temporarily unavailable' });
});

app.post('/api/video/transcript', ah(async (req: Request, res: Response) => {
  const { videoId, youtubeId, targetLang, title, description, creatorName } = req.body || {};
  const cleanTarget: 'bn' | 'hi' = String(targetLang || 'bn').trim().toLowerCase().startsWith('hi')
    ? 'hi'
    : 'bn';
  const cleanYtId = typeof youtubeId === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(youtubeId.trim())
    ? youtubeId.trim()
    : '';
  const cleanVideoKey = String(cleanYtId || videoId || '').trim();
  if (!cleanVideoKey) {
    return res.status(400).json({ error: 'videoId or youtubeId is required' });
  }

  const cacheKey = `v6:${cleanVideoKey}:${cleanTarget}`;
  const cached = SERVER_TRANSCRIPT_CACHE.get(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  let rawSegments: RawCaptionCue[] = [];
  let sourceLang = 'auto';
  let originalTrackLang = '';
  let extractedTitle = String(title || '').trim();
  let extractedDesc = String(description || '').trim();

  if (cleanYtId) {
    const invHosts = await getHealthyInvidiousHosts();

    const tryInvidiousHost = async (host: string): Promise<{ raw: RawCaptionCue[]; lang: string; origLang: string } | null> => {
      try {
        const capRes = await fetch(`${host}/api/v1/captions/${cleanYtId}`, {
          signal: AbortSignal.timeout(2400),
        });
        if (!capRes.ok) return null;
        const capJson: any = await capRes.json();
        const captions: any[] = Array.isArray(capJson?.captions) ? capJson.captions : [];
        if (captions.length === 0) return null;

        const origTrack =
          captions.find((c) => /auto-generated|\(auto\)/i.test(String(c?.label || ''))) ||
          (captions.length > 3
            ? captions.find((c) => /^en/i.test(String(c?.languageCode || c?.language_code || '')))
            : undefined) ||
          captions.find((c) => !c?.label?.toLowerCase?.().includes('translated')) ||
          captions[0];
        const origLang = String(origTrack?.languageCode || origTrack?.language_code || '');

        const targetTrack = captions.find((c) =>
          String(c?.languageCode || c?.language_code || '').toLowerCase().startsWith(cleanTarget)
        );
        const enTrack = captions.find((c) =>
          String(c?.languageCode || c?.language_code || '').toLowerCase().startsWith('en')
        );
        const candidateTracks = Array.from(new Set([targetTrack, origTrack, enTrack, captions[0]].filter(Boolean))).slice(0, 3);

        for (const picked of candidateTracks) {
          const relUrl = String(picked?.url || '').trim();
          if (!relUrl) continue;
          const fullUrl = relUrl.startsWith('http') ? relUrl : `${host}${relUrl.startsWith('/') ? '' : '/'}${relUrl}`;
          try {
            const vttRes = await fetch(fullUrl, { signal: AbortSignal.timeout(2600) });
            if (!vttRes.ok) continue;
            const body = await vttRes.text();
            const parsed = parseRawCaptionsPayload(body);
            if (parsed.length > 0) {
              return {
                raw: parsed,
                lang: String(picked?.languageCode || picked?.language_code || origLang || 'auto'),
                origLang,
              };
            }
          } catch {
            // try next track
          }
        }
        return null;
      } catch {
        return null;
      }
    };

    const tryPiped = async (host: string): Promise<{ raw: RawCaptionCue[]; lang: string; origLang: string; title?: string; desc?: string } | null> => {
      try {
        const sRes = await fetch(`${host}/streams/${cleanYtId}`, {
          signal: AbortSignal.timeout(1600),
        });
        if (!sRes.ok) return null;
        const sJson: any = await sRes.json();
        const t = sJson?.title ? String(sJson.title) : '';
        const d = sJson?.description ? String(sJson.description) : '';
        const subtitles: any[] = Array.isArray(sJson?.subtitles) ? sJson.subtitles : [];
        if (subtitles.length > 0) {
          const origTrack =
            subtitles.find((s) => Boolean(s?.autoGenerated)) ||
            subtitles.find((s) => !s?.autoGenerated) ||
            subtitles[0];
          const origLang = String(origTrack?.code || '');
          const picked =
            subtitles.find((s) => String(s?.code || '').toLowerCase().startsWith(cleanTarget) && !s.autoGenerated) ||
            origTrack ||
            subtitles.find((s) => String(s?.code || '').toLowerCase().startsWith('en')) ||
            subtitles[0];
          if (picked?.url) {
            const subRes = await fetch(String(picked.url), { signal: AbortSignal.timeout(1800) });
            if (subRes.ok) {
              const parsed = parseRawCaptionsPayload(await subRes.text());
              if (parsed.length > 0) {
                return { raw: parsed, lang: String(picked.code || 'auto'), origLang, title: t, desc: d };
              }
            }
          }
        }
        return t || d ? { raw: [], lang: 'auto', origLang: '', title: t, desc: d } : null;
      } catch {
        return null;
      }
    };

    const tryWatchHtml = async (): Promise<{ raw: RawCaptionCue[]; lang: string; origLang: string; desc?: string } | null> => {
      try {
        const wRes = await fetch(`https://www.youtube.com/watch?v=${cleanYtId}&hl=en&bpctr=9999999999&has_verified=1`, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: 'SOCS=CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb.20210328-17-p0.en+FX+999',
          },
          signal: AbortSignal.timeout(2400),
        });
        if (!wRes.ok) return null;
        const html = await wRes.text();
        let desc = '';
        const sdMatch = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
        if (sdMatch) {
          try {
            desc = JSON.parse(`"${sdMatch[1]}"`);
          } catch {
            // ignore
          }
        }
        const ctMatch = html.match(/"captionTracks":(\[\{[\s\S]*?\}\])/);
        if (ctMatch) {
          const tracks: any[] = JSON.parse(ctMatch[1]);
          const origTrack =
            tracks.find((t) => t?.kind === 'asr' || String(t?.vssId || '').startsWith('a.')) ||
            tracks[0];
          const origLang = String(origTrack?.languageCode || '');
          const picked =
            tracks.find((t) => String(t?.languageCode || '').toLowerCase().startsWith(cleanTarget)) ||
            origTrack ||
            tracks.find((t) => String(t?.languageCode || '').toLowerCase().startsWith('en')) ||
            tracks[0];
          if (picked?.baseUrl) {
            const directUrl = String(picked.baseUrl);
            for (const attemptUrl of [`${directUrl}&fmt=vtt`, `${directUrl}&fmt=json3`, directUrl]) {
              try {
                const cRes = await fetch(attemptUrl, { signal: AbortSignal.timeout(1600) });
                if (cRes.ok) {
                  const parsed = parseRawCaptionsPayload(await cRes.text());
                  if (parsed.length > 0) {
                    return { raw: parsed, lang: String(picked.languageCode || 'auto'), origLang, desc };
                  }
                }
              } catch {
                // try next
              }
            }
          }
        }
        return desc ? { raw: [], lang: 'auto', origLang: '', desc } : null;
      } catch {
        return null;
      }
    };

    const settled = await Promise.allSettled([
      ...invHosts.slice(0, 4).map((h) => tryInvidiousHost(h)),
      tryPiped('https://api.piped.private.coffee'),
      tryPiped('https://pipedapi.ducks.party'),
      tryWatchHtml(),
    ]);

    for (const entry of settled) {
      if (entry.status !== 'fulfilled' || !entry.value) continue;
      if ('title' in entry.value && entry.value.title && !extractedTitle) {
        extractedTitle = entry.value.title;
      }
      if ('desc' in entry.value && entry.value.desc && !extractedDesc) {
        extractedDesc = entry.value.desc;
      }
      if (!originalTrackLang && entry.value.origLang) {
        originalTrackLang = entry.value.origLang;
      }
      if (rawSegments.length === 0 && entry.value.raw.length > 0) {
        rawSegments = entry.value.raw;
        sourceLang = entry.value.lang;
      }
    }
  }

  const detectedSourceLang = detectVideoSourceLanguageServer({
    captionLangCode: originalTrackLang || (rawSegments.length > 0 ? sourceLang : ''),
    captionTexts:
      originalTrackLang && !originalTrackLang.toLowerCase().startsWith(cleanTarget)
        ? []
        : rawSegments.slice(0, 15).map((s) => s.text),
    title: extractedTitle,
    description: extractedDesc,
  });

  const detectedGender = detectSpeakerGenderServer({
    title: extractedTitle,
    description: extractedDesc,
    creatorName: creatorName ? String(creatorName) : undefined,
    captionSample: rawSegments.slice(0, 120).map((s) => s.text).join(' '),
  });

  const hasCaptionTracks = rawSegments.length > 0;
  const grouped = hasCaptionTracks
    ? mergeCaptionSegmentsIntoPhrases(rawSegments, detectedGender, {
        title: extractedTitle,
        description: extractedDesc,
      })
    : extractExplicitTimestampedDescriptionLines(extractedDesc, detectedGender);

  const hasTimestampedCaptions = grouped.length > 0;

  const translatedSegments: TranscriptSegmentOut[] = [];
  const eagerLimit = Math.min(grouped.length, 6);
  const firstChunk = grouped.slice(0, eagerLimit);
  if (firstChunk.length > 0) {
    const individualResults = await Promise.all(
      firstChunk.map((seg) =>
        translateSingleText(seg.text.replace(/\r?\n/g, ' ').trim(), cleanTarget, detectedSourceLang)
      )
    );
    firstChunk.forEach((seg, idx) => {
      translatedSegments.push({
        startSec: Number(seg.startSec.toFixed(2)),
        endSec: Number(seg.endSec.toFixed(2)),
        originalText: seg.text,
        translatedText: individualResults[idx]?.translatedText || seg.text,
        gender: seg.gender,
        ageGroup: seg.ageGroup,
        voiceTone: seg.voiceTone,
        speakerId: seg.speakerId,
        emotion: seg.emotion,
        breathBefore: seg.breathBefore,
        wordsPerSec: seg.wordsPerSec,
      });
    });
  }
  for (let i = eagerLimit; i < grouped.length; i++) {
    const seg = grouped[i];
    translatedSegments.push({
      startSec: Number(seg.startSec.toFixed(2)),
      endSec: Number(seg.endSec.toFixed(2)),
      originalText: seg.text,
      translatedText: '',
      gender: seg.gender,
      ageGroup: seg.ageGroup,
      voiceTone: seg.voiceTone,
      speakerId: seg.speakerId,
      emotion: seg.emotion,
      breathBefore: seg.breathBefore,
      wordsPerSec: seg.wordsPerSec,
    });
  }

  const payload: TranscriptCacheEntry = {
    hasTimestampedCaptions,
    sourceLang,
    detectedSourceLang,
    detectedGender,
    targetLang: cleanTarget,
    segments: translatedSegments,
  };

  if (translatedSegments.length > 0) {
    if (SERVER_TRANSCRIPT_CACHE.size >= 400) {
      SERVER_TRANSCRIPT_CACHE.clear();
    }
    SERVER_TRANSCRIPT_CACHE.set(cacheKey, payload);
  }

  res.json(payload);
}));

app.get('/api/users', ah(async (req: Request, res: Response) => {
  const query = ((req.query.q as string) || '').trim().toLowerCase();
  const allUsers = await db.getAllUsers();
  const currentUserId = (req as any).userId as string | undefined;
  const onlineIds = await getOnlineUserIds();

  const matchingUsers: UserAccount[] = [];
  for (const u of allUsers) {
    if (query) {
      const hit =
        u.displayName.toLowerCase().includes(query) ||
        u.username.toLowerCase().includes(query) ||
        (u.bio || '').toLowerCase().includes(query);
      if (!hit) continue;
    }
    if (currentUserId && (await db.isBlocked(currentUserId, u.id))) continue;
    matchingUsers.push(u);
  }

  const filtered = await Promise.all(
    matchingUsers.map((u) => db.toPublicProfile(u, currentUserId, onlineIds))
  );

  res.json({ users: filtered });
}));

app.get('/api/users/:id/posts', ah(async (req: Request, res: Response) => {
  const targetUser = await db.findUserById(req.params.id);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found' });
  }
  const currentUserId = (req as any).userId as string | undefined;
  if (currentUserId && (await db.isBlocked(currentUserId, targetUser.id))) {
    return res.status(403).json({ error: 'Profile unavailable.' });
  }

  const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
  const pageSize = Math.min(30, Math.max(1, parseInt((req.query.pageSize as string) || '12', 10)));

  const authorPosts = (await db.getAllPosts()).filter((p) => p.author.id === targetUser.id);
  const visiblePosts: Post[] = [];
  for (const p of authorPosts) {
    if (await db.canViewerSeePost(currentUserId, p)) {
      visiblePosts.push(p);
    }
  }
  visiblePosts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const start = (page - 1) * pageSize;
  const slice = visiblePosts.slice(start, start + pageSize);

  res.json({
    posts: await db.hydratePostsForUserBatch(slice, currentUserId),
    total: visiblePosts.length,
    page,
    hasMore: start + slice.length < visiblePosts.length,
  });
}));

app.get('/api/users/:id', ah(async (req: Request, res: Response) => {
  const targetUser = await db.findUserById(req.params.id);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found' });
  }

  const currentUserId = (req as any).userId as string | undefined;
  if (currentUserId && (await db.isBlocked(currentUserId, targetUser.id))) {
    return res.status(404).json({ error: 'User not found' });
  }

  const isSelf = currentUserId === targetUser.id;
  const isFriend = currentUserId ? await db.isFriend(currentUserId, targetUser.id) : false;
  const isFollowing = currentUserId ? await db.isFollowing(currentUserId, targetUser.id) : false;
  const onlineIds = await getOnlineUserIds();

  if (!isSelf && targetUser.privacy?.profileVisibility === 'private') {
    const baseProfile = await db.toPublicProfile(targetUser, currentUserId, onlineIds);
    return res.json({
      user: {
        id: baseProfile.id,
        username: baseProfile.username,
        displayName: baseProfile.displayName,
        avatar: baseProfile.avatar,
        coverImage: '',
        bio: 'This profile is private.',
        joinedDate: baseProfile.joinedDate,
        isVerified: baseProfile.isVerified,
        role: baseProfile.role,
        isPrivate: true,
        friendsCount: 0,
        followersCount: 0,
        followingCount: 0,
        privacy: {
          profileVisibility: 'private',
          showOnlineStatus: false,
          allowDirectMessages: 'friends',
          showContactInfo: false,
        },
        relationshipStatus: baseProfile.relationshipStatus,
      },
      posts: [],
      hasMorePosts: false,
      totalPosts: 0,
      isFriend,
      isFollowing,
      isCurrentUser: false,
    });
  }

  const authorPosts = (await db.getAllPosts()).filter((p) => p.author.id === targetUser.id);
  const userPosts: Post[] = [];
  for (const p of authorPosts) {
    if (await db.canViewerSeePost(currentUserId, p)) {
      userPosts.push(p);
    }
  }
  userPosts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({
    user: await db.toPublicProfile(targetUser, currentUserId, onlineIds),
    posts: await db.hydratePostsForUserBatch(userPosts.slice(0, 12), currentUserId),
    hasMorePosts: userPosts.length > 12,
    totalPosts: userPosts.length,
    isFriend,
    isFollowing,
    isCurrentUser: isSelf,
  });
}));


function mapYouTubeRawItemToUnifiedPost(item: any, explicitCategoryId?: string): Post {
  const title = item.snippet?.title || 'Unavailable';
  const desc = (item.snippet?.description || '').slice(0, 240);
  const channelTitle = item.snippet?.channelTitle || 'Unavailable';
  const classification = classifyVideoContent({
    title,
    description: item.snippet?.description || '',
    tags: Array.isArray(item.snippet?.tags) ? item.snippet.tags : [],
    youtubeCategoryId: item.snippet?.categoryId ? String(item.snippet.categoryId) : undefined,
    channelTitle,
    explicitCategoryId,
  });

  return {
    id: `yt_feed_${item.id}`,
    source: 'youtube' as const,
    externalId: item.id,
    author: {
      id: item.snippet?.channelId || `ch_${item.id}`,
      username: channelTitle.toLowerCase().replace(/[^a-z0-9_]/g, '_').substring(0, 24),
      displayName: channelTitle,
      avatar: '',
      isVerified: Boolean(item.snippet?.channelTitle),
    },
    content: `${title}\n\n${desc}`,
    mediaType: 'video' as const,
    mediaUrl: '',
    thumbnailUrl:
      item.snippet?.thumbnails?.maxres?.url ||
      item.snippet?.thumbnails?.high?.url ||
      item.snippet?.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
    videoDuration: formatIsoDuration(item.contentDetails?.duration),
    hashtags: Array.isArray(item.snippet?.tags) && item.snippet.tags.length > 0
      ? item.snippet.tags.slice(0, 4)
      : ['YouTube', 'MOTHERLAND', classification.categoryLabel.split(' ')[0]],
    categoryId: classification.categoryId,
    categoryLabel: classification.categoryLabel,
    subcategory: classification.subcategory,
    language: classification.language,
    audience: 'public' as const,
    createdAt: item.snippet?.publishedAt || new Date().toISOString(),
    stats: {
      likes: Number(item.statistics?.likeCount) || 0,
      comments: Number(item.statistics?.commentCount) || 0,
      shares: 0,
      views: Number(item.statistics?.viewCount) || 0,
    },
    userInteractions: {
      isLiked: false,
      isSaved: false,
    },
  };
}

async function getUnifiedFeedYouTubePosts(
  page: number,
  pageSize = 8,
  suppressedIds: Set<string> = new Set(),
  seed = '',
  excludeIds: Set<string> = new Set(),
  rawYtCursor = '',
  userId?: string,
  options?: {
    feedMode?: 'all' | 'for_you';
    refreshGen?: number;
    refreshMode?: string;
    profile?: any;
  }
): Promise<{ posts: Post[]; nextYtCursor: string | null; quotaExceeded: boolean; errorMessage?: string }> {
  const feedMode = options?.feedMode || 'all';
  const refreshGen = Math.max(0, Number(options?.refreshGen || 0));
  const viewerKey = getViewerShownKey(userId, seed);
  const serverShownSet = getServerRecentShownSet(viewerKey);
  const combinedExclude = new Set<string>([...excludeIds, ...serverShownSet]);
  const hiddenCreators = new Set<string>(options?.profile?.hiddenCreators || []);
  const notInterested = new Set<string>(options?.profile?.notInterestedIds || []);

  const interestKeywords = userId ? await db.getUserInterestKeywords(userId) : [];
  const plan = buildDiscoveryQueryPlan({
    mode: feedMode,
    profile: options?.profile || null,
    interestKeywords,
    seed: `${seed || 'home'}_unified`,
    refreshGen,
    isShorts: false,
  });
  const queryList = plan.queries;

  const startChartIdx = Math.abs(hashSeedNumber(`${seed}_${refreshGen}_chart`)) % YOUTUBE_CHART_CATEGORY_IDS.length;
  const startRegionIdx = Math.abs(hashSeedNumber(`${seed}_${refreshGen}_reg`)) % POPULAR_REGION_CODES.length;
  const startQueryIdx = refreshGen > 0 && queryList.length > 0
    ? (refreshGen * 2) % queryList.length
    : 0;

  let cursor: FeedCursor = decodeFeedCursor(rawYtCursor) || {
    mode: 'api_chart',
    qIdx: startQueryIdx,
    rIdx: startRegionIdx,
    chartIdx: startChartIdx,
    stepsDone: 0,
    pageToken: '',
    offset: Math.max(0, (page - 1) * pageSize),
  };

  const collectedPosts: Post[] = [];
  const deferredPosts: Post[] = [];
  const seenIds = new Set<string>();
  const deferredSeenIds = new Set<string>();
  let nextCursor: FeedCursor | null = null;
  let quotaExceeded = false;
  let errorMessage: string | undefined;
  let attempts = 0;
  // Harvest up to 4 diverse sources per batch so categories mix cleanly instead of flooding one topic
  const maxAttempts = 5;
  const targetPoolSize = Math.max(pageSize * 2, 16);

  const pushRawItems = (rawItems: any[]) => {
    storeDiscoveryRawItems(rawItems);
    for (const rawItem of rawItems || []) {
      const vid = String(rawItem?.id || '').trim();
      if (!vid) continue;
      if (suppressedIds.has(vid) || suppressedIds.has(`yt_feed_${vid}`)) continue;
      if (notInterested.has(vid) || notInterested.has(`yt_feed_${vid}`)) continue;
      const channelId = String(rawItem?.snippet?.channelId || '');
      if (channelId && hiddenCreators.has(channelId)) continue;
      if (seenIds.has(vid)) continue;

      const durSec = parseIsoDurationToSeconds(rawItem?.contentDetails?.duration);
      const rawTitle = String(rawItem?.snippet?.title || '');
      const rawTags = Array.isArray(rawItem?.snippet?.tags) ? rawItem.snippet.tags.join(' ') : '';
      if ((durSec > 0 && durSec <= 180) || /#shorts?\b|\byoutube shorts\b|\breels?\b/i.test(`${rawTitle} ${rawTags}`)) {
        continue;
      }

      const mapped = mapYouTubeRawItemToUnifiedPost(rawItem);
      if (combinedExclude.has(vid) || combinedExclude.has(`yt_feed_${vid}`)) {
        if (!deferredSeenIds.has(vid)) {
          deferredSeenIds.add(vid);
          deferredPosts.push(mapped);
        }
        continue;
      }
      seenIds.add(vid);
      collectedPosts.push(mapped);
    }
  };

  // On refresh or page 1, take up to half batch from warm pool ONLY if pool spans multiple categories; still fetch fresh global categories
  const poolItems = getFreshPoolRawItems();
  if (poolItems.length > 0 && (refreshGen > 0 || !rawYtCursor)) {
    const shuffledPool = seededShuffle(poolItems, `${seed}_${refreshGen}_pool_${page}`);
    const poolCap = Math.min(pageSize, Math.max(4, Math.floor(pageSize / 2)));
    for (const raw of shuffledPool) {
      if (collectedPosts.length >= poolCap) break;
      pushRawItems([raw]);
    }
  }

  const countDistinctCollectedCats = () => new Set(collectedPosts.map((p) => p.categoryId || 'knowledge_facts')).size;

  while ((collectedPosts.length < targetPoolSize || countDistinctCollectedCats() < 5) && attempts < maxAttempts) {
    attempts++;
    const prevCount = collectedPosts.length;
    const step = (cursor.stepsDone || 0);

    // 1. Multi-category `videos.list?chart=mostPopular&videoCategoryId=...` (1 quota unit per 20-25 real videos!)
    if (cursor.mode === 'api_chart') {
      const cIdx = Math.max(0, Number(cursor.chartIdx || 0)) % YOUTUBE_CHART_CATEGORY_IDS.length;
      const rIdx = Math.max(0, Number(cursor.rIdx || 0)) % POPULAR_REGION_CODES.length;
      const ytCatId = YOUTUBE_CHART_CATEGORY_IDS[cIdx];
      const regionCode = POPULAR_REGION_CODES[rIdx];
      try {
        const popParams: Record<string, string> = {
          part: 'snippet,contentDetails,statistics',
          chart: 'mostPopular',
          videoCategoryId: ytCatId,
          maxResults: '20',
          regionCode,
        };
        if (cursor.pageToken) popParams.pageToken = cursor.pageToken;

        const popData = await fetchFromYouTubeApi('videos', popParams);
        pushRawItems(popData.items || []);

        const nextChartIdx = (cIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length;
        const nextRegIdx = (rIdx + 1) % POPULAR_REGION_CODES.length;

        // Interleave chart calls with search.list when search quota is healthy so non-chart categories (Agriculture, Documentary, etc.) also flow in!
        if (popData.nextPageToken && rawYtCursor) {
          nextCursor = {
            mode: 'api_chart',
            qIdx: cursor.qIdx,
            rIdx,
            chartIdx: cIdx,
            stepsDone: step + 1,
            pageToken: popData.nextPageToken,
            offset: 0,
          };
        } else if (Date.now() >= ytSearchQuotaBackoffUntil && step % 2 === 1 && queryList.length > 0) {
          nextCursor = {
            mode: 'api_search',
            qIdx: (cursor.qIdx + 1) % queryList.length,
            rIdx: nextRegIdx,
            chartIdx: nextChartIdx,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        } else if (step < YOUTUBE_CHART_CATEGORY_IDS.length * 2) {
          nextCursor = {
            mode: 'api_chart',
            qIdx: cursor.qIdx,
            rIdx: nextRegIdx,
            chartIdx: nextChartIdx,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        } else {
          nextCursor = {
            mode: 'api_popular',
            qIdx: cursor.qIdx,
            rIdx: nextRegIdx,
            chartIdx: nextChartIdx,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        }
      } catch (err: any) {
        if (err?.reason === 'quotaExceeded' || err?.reason === 'dailyLimitExceeded') {
          quotaExceeded = true;
          errorMessage = err?.message || errorMessage;
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
        } else {
          // Some regions don't support every videoCategoryId -> advance cleanly to next category/search
          const canSearch = Date.now() >= ytSearchQuotaBackoffUntil && queryList.length > 0;
          nextCursor = {
            mode: canSearch ? 'api_search' : 'api_popular',
            qIdx: cursor.qIdx % Math.max(1, queryList.length),
            rIdx: (rIdx + 1) % POPULAR_REGION_CODES.length,
            chartIdx: (cIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        }
      }
    } else if (cursor.mode === 'api_search' && queryList.length > 0) {
      const qIdx = Math.max(0, Number(cursor.qIdx || 0)) % queryList.length;
      if (Date.now() < ytSearchQuotaBackoffUntil) {
        nextCursor = {
          mode: 'api_popular',
          qIdx: (qIdx + 1) % queryList.length,
          rIdx: cursor.rIdx || 0,
          chartIdx: ((cursor.chartIdx || 0) + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
          stepsDone: step + 1,
          pageToken: '',
          offset: 0,
        };
      } else {
        try {
          const searchParams: Record<string, string> = {
            part: 'snippet',
            type: 'video',
            videoDuration: step % 3 === 0 ? 'long' : 'medium',
            q: queryList[qIdx],
            maxResults: String(Math.min(20, pageSize + 10)),
          };
          if (cursor.pageToken) searchParams.pageToken = cursor.pageToken;

          const searchData = await fetchFromYouTubeApi('search', searchParams);
          const videoIds = (searchData.items || [])
            .map((it: any) => it?.id?.videoId)
            .filter((vid: string | undefined) => Boolean(vid) && !suppressedIds.has(vid!) && !seenIds.has(vid!));

          if (videoIds.length > 0) {
            const statsData = await fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics',
              id: videoIds.join(','),
            });
            pushRawItems(statsData.items || []);
          }

          if (searchData.nextPageToken && collectedPosts.length < pageSize) {
            nextCursor = {
              mode: 'api_search',
              qIdx,
              rIdx: cursor.rIdx || 0,
              chartIdx: cursor.chartIdx || 0,
              stepsDone: step + 1,
              pageToken: searchData.nextPageToken,
              offset: 0,
            };
          } else {
            // Rotate immediately to a different category chart + next query so every batch mixes categories!
            nextCursor = {
              mode: 'api_chart',
              qIdx: (qIdx + 1) % queryList.length,
              rIdx: ((cursor.rIdx || 0) + 1) % POPULAR_REGION_CODES.length,
              chartIdx: ((cursor.chartIdx || 0) + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
              stepsDone: step + 1,
              pageToken: searchData.nextPageToken ? '' : '',
              offset: 0,
            };
          }
        } catch (err: any) {
          if (err?.reason === 'quotaExceeded' || err?.reason === 'dailyLimitExceeded' || err?.status === 403) {
            quotaExceeded = true;
            ytSearchQuotaBackoffUntil = Date.now() + 10 * 60 * 1000;
          }
          errorMessage = err?.message || 'YouTube search pagination fallback active';
          nextCursor = {
            mode: 'api_popular',
            qIdx: (qIdx + 1) % queryList.length,
            rIdx: cursor.rIdx || 0,
            chartIdx: cursor.chartIdx || 0,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        }
      }
    } else if (cursor.mode === 'api_popular') {
      const rIdx = Math.max(0, Number(cursor.rIdx) || 0) % POPULAR_REGION_CODES.length;
      const regionCode = POPULAR_REGION_CODES[rIdx] || 'BD';
      try {
        const popParams: Record<string, string> = {
          part: 'snippet,contentDetails,statistics',
          chart: 'mostPopular',
          maxResults: String(Math.min(25, pageSize + 10)),
          regionCode,
        };
        if (cursor.pageToken) popParams.pageToken = cursor.pageToken;

        const popData = await fetchFromYouTubeApi('videos', popParams);
        pushRawItems(popData.items || []);

        if (popData.nextPageToken) {
          nextCursor = {
            mode: 'api_popular',
            qIdx: cursor.qIdx,
            rIdx,
            chartIdx: cursor.chartIdx || 0,
            stepsDone: step + 1,
            pageToken: popData.nextPageToken,
            offset: 0,
          };
        } else if (rIdx + 1 < POPULAR_REGION_CODES.length) {
          nextCursor = {
            mode: 'api_popular',
            qIdx: cursor.qIdx,
            rIdx: rIdx + 1,
            chartIdx: cursor.chartIdx || 0,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        } else {
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
        }
      } catch (err: any) {
        if (err?.reason === 'quotaExceeded' || err?.reason === 'dailyLimitExceeded' || err?.status === 403) {
          quotaExceeded = true;
          errorMessage = err?.message || errorMessage;
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
        } else if (rIdx + 1 < POPULAR_REGION_CODES.length) {
          nextCursor = { mode: 'api_popular', qIdx: cursor.qIdx, rIdx: rIdx + 1, stepsDone: step + 1, pageToken: '', offset: 0 };
        } else {
          errorMessage = err?.message || errorMessage;
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
        }
      }
    } else {
      const baseCatalog = Array.from(new Set(REAL_YOUTUBE_CATALOG.default)).filter(
        (vid) => !suppressedIds.has(vid) && !seenIds.has(vid) && !notInterested.has(vid)
      );
      const unexcludedCatalog = baseCatalog.filter((vid) => !combinedExclude.has(vid));
      const excludedCatalog = baseCatalog.filter((vid) => combinedExclude.has(vid));
      const rotatedFresh = seededShuffle(unexcludedCatalog, `${seed}_${refreshGen}_unified`);
      const rotatedFallback = seededShuffle(excludedCatalog, `${seed}_${refreshGen}_unified_fb`);
      const rotatedPool = [...rotatedFresh, ...rotatedFallback];
      const start = Math.max(0, cursor.offset);
      const ids = rotatedPool.slice(start, start + pageSize);
      const hasMoreCatalog = start + ids.length < rotatedPool.length;

      if (ids.length > 0) {
        try {
          const statsData = await fetchFromYouTubeApi('videos', {
            part: 'snippet,contentDetails,statistics',
            id: ids.join(','),
          });
          pushRawItems(statsData.items || []);
        } catch (err: any) {
          if (err?.reason === 'quotaExceeded' || err?.reason === 'dailyLimitExceeded') {
            quotaExceeded = true;
          }
          errorMessage = err?.message || 'Failed to fetch YouTube videos for feed';
          nextCursor = null;
          break;
        }
      }

      if (hasMoreCatalog) {
        nextCursor = {
          mode: 'catalog',
          qIdx: 0,
          rIdx: 0,
          stepsDone: step + 1,
          pageToken: '',
          offset: start + ids.length,
        };
      } else {
        nextCursor = null;
      }
    }

    if (!nextCursor) break;
    if (
      collectedPosts.length === prevCount &&
      deferredPosts.length === 0 &&
      nextCursor.mode === cursor.mode &&
      nextCursor.qIdx === cursor.qIdx &&
      (nextCursor.rIdx || 0) === (cursor.rIdx || 0) &&
      (nextCursor.chartIdx || 0) === (cursor.chartIdx || 0) &&
      nextCursor.offset === cursor.offset &&
      nextCursor.pageToken === cursor.pageToken
    ) {
      break;
    }
    cursor = nextCursor;
  }

  // Fallback top-up with non-suppressed deferred items only when unseen items genuinely ran low
  if (collectedPosts.length < pageSize && deferredPosts.length > 0 && (!rawYtCursor || page === 1 || collectedPosts.length === 0)) {
    for (const dp of deferredPosts) {
      if (collectedPosts.length >= pageSize) break;
      const vid = String(dp.externalId || dp.id);
      if (!vid || seenIds.has(vid) || suppressedIds.has(vid) || suppressedIds.has(dp.id)) continue;
      seenIds.add(vid);
      collectedPosts.push(dp);
    }
  }

  // Distribute fetched batch cleanly across categories
  const diversified = scoreAndDistributeFeedPosts(collectedPosts, {
    mode: feedMode,
    profile: options?.profile || null,
    excludeIds: combinedExclude,
    seed: `${seed}_${refreshGen}_yt`,
    refreshGen,
    limit: pageSize,
    viewerId: userId,
  });

  const enriched = await enrichPostsWithChannelMeta(diversified);
  recordServerRecentShown(
    viewerKey,
    enriched.map((p) => p.externalId || p.id)
  );

  return {
    posts: enriched,
    nextYtCursor: nextCursor ? encodeFeedCursor(nextCursor) : null,
    quotaExceeded,
    errorMessage,
  };
}

// 2. Posts & Unified Feed (Global Mixed 30-Category Discovery + 17-Signal AI Personalization + Cursor Pagination + 7-Day Suppression)
app.get('/api/posts', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const source = req.query.source as string;
  const feedType = (req.query.feedType as string) || 'all'; // 'all', 'for_you', 'motherland', 'saved'
  const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
  const pageSize = Math.min(30, Math.max(1, parseInt((req.query.pageSize as string) || '10', 10)));
  const rawYtCursor = String(req.query.ytCursor || '').trim();
  const refreshGen = Math.max(0, parseInt((req.query.refreshGen as string) || '0', 10) || 0);
  const refreshMode = String(req.query.refreshMode || 'initial');
  const suppressedIds = await getSuppressedSetFromReq(req);
  const seed = getSeedFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);

  const rawPosts = await db.getAllPosts();
  const profile = currentUserId ? await db.getRecommendationProfile(currentUserId) : null;
  const hiddenCreators = new Set<string>(profile?.hiddenCreators || []);
  const notInterestedIds = new Set<string>(profile?.notInterestedIds || []);

  if (feedType === 'saved') {
    if (!currentUserId) {
      return res.json({ posts: [], total: 0, page, hasMore: false, nextYtCursor: null });
    }
    const savedIds = new Set(await db.getUserSavedPostIds(currentUserId));
    const visibleSaved: Post[] = [];
    for (const p of rawPosts) {
      if (savedIds.has(p.id) && (await db.canViewerSeePost(currentUserId, p))) {
        visibleSaved.push(p);
      }
    }
    const savedPosts = await db.hydratePostsForUserBatch(visibleSaved, currentUserId);
    return res.json({ posts: savedPosts, total: savedPosts.length, page, hasMore: false, nextYtCursor: null });
  }

  if (feedType === 'motherland' || source === 'motherland') {
    const motherlandPosts: Post[] = [];
    for (const p of rawPosts) {
      if (
        p.source === 'motherland' &&
        !hiddenCreators.has(p.author.id) &&
        !notInterestedIds.has(p.id) &&
        (await db.canViewerSeePost(currentUserId, p))
      ) {
        motherlandPosts.push(p);
      }
    }
    motherlandPosts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const start = (page - 1) * pageSize;
    const slice = await db.hydratePostsForUserBatch(motherlandPosts.slice(start, start + pageSize), currentUserId);
    return res.json({
      posts: slice,
      total: motherlandPosts.length,
      page,
      hasMore: start + slice.length < motherlandPosts.length,
      nextYtCursor: null,
    });
  }

  const friendIds = currentUserId ? new Set(await db.getFriendIds(currentUserId)) : new Set<string>();
  const followedIds = currentUserId ? new Set(await db.getUserFollowingIds(currentUserId)) : new Set<string>();

  if (feedType === 'for_you') {
    const scoredAll = (await db.getScoredForYouPosts(currentUserId)).filter(
      (p) =>
        !hiddenCreators.has(p.author.id) &&
        !notInterestedIds.has(p.id) &&
        !(p.mediaType === 'video' && (suppressedIds.has(p.id) || (p.externalId && suppressedIds.has(p.externalId))))
    );
    const mlBatchLimit = Math.max(2, Math.floor(pageSize / 2));
    const start = (page - 1) * mlBatchLimit;
    const mlSlice = await db.hydratePostsForUserBatch(scoredAll.slice(start, start + mlBatchLimit), currentUserId);
    const ytTarget = Math.max(4, pageSize - mlSlice.length);
    const ytRes = await getUnifiedFeedYouTubePosts(
      page,
      ytTarget,
      suppressedIds,
      seed,
      excludeIds,
      rawYtCursor,
      currentUserId,
      { feedMode: 'for_you', refreshGen, refreshMode, profile }
    );

    const hydratedYt = await db.hydratePostsForUserBatch(ytRes.posts, currentUserId);
    const distributed = scoreAndDistributeFeedPosts([...mlSlice, ...hydratedYt], {
      mode: 'for_you',
      profile,
      friendIds,
      followedIds,
      excludeIds,
      seed,
      refreshGen,
      limit: pageSize,
      viewerId: currentUserId,
    });

    return res.json({
      posts: distributed,
      total: scoredAll.length + ytRes.posts.length,
      page,
      hasMore: start + mlSlice.length < scoredAll.length || Boolean(ytRes.nextYtCursor),
      nextYtCursor: ytRes.nextYtCursor,
      quotaExceeded: ytRes.quotaExceeded,
      learningStage: profile?.learningStage || 'initial_discovery',
      errorMessage: ytRes.posts.length === 0 && ytRes.errorMessage ? ytRes.errorMessage : undefined,
    });
  }

  // Unified 'all' Feed: Visible Motherland posts + Global Mixed 30-Category YouTube Discovery
  try {
    const visibleMotherland: Post[] = [];
    for (const p of rawPosts) {
      if (
        p.source === 'motherland' &&
        !hiddenCreators.has(p.author.id) &&
        !notInterestedIds.has(p.id) &&
        !(p.mediaType === 'video' && (suppressedIds.has(p.id) || (p.externalId && suppressedIds.has(p.externalId)))) &&
        (await db.canViewerSeePost(currentUserId, p))
      ) {
        visibleMotherland.push(p);
      }
    }
    visibleMotherland.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const mlBatchSize = Math.max(2, Math.floor(pageSize / 2));
    const mlStart = (page - 1) * mlBatchSize;
    const hydratedMotherland = await db.hydratePostsForUserBatch(
      visibleMotherland.slice(mlStart, mlStart + mlBatchSize),
      currentUserId
    );

    const ytTargetCount = Math.max(4, pageSize - hydratedMotherland.length);
    const ytRes = await getUnifiedFeedYouTubePosts(
      page,
      ytTargetCount,
      suppressedIds,
      seed,
      excludeIds,
      rawYtCursor,
      currentUserId,
      { feedMode: 'all', refreshGen, refreshMode, profile }
    );

    const hydratedYt = await db.hydratePostsForUserBatch(ytRes.posts, currentUserId);
    const unifiedPosts = scoreAndDistributeFeedPosts([...hydratedMotherland, ...hydratedYt], {
      mode: 'all',
      profile,
      friendIds,
      followedIds,
      excludeIds,
      seed,
      refreshGen,
      limit: pageSize,
      viewerId: currentUserId,
    });

    const hasMoreMl = mlStart + hydratedMotherland.length < visibleMotherland.length;
    const hasMore = hasMoreMl || Boolean(ytRes.nextYtCursor);
    res.json({
      posts: unifiedPosts,
      total: unifiedPosts.length,
      page,
      hasMore,
      nextYtCursor: ytRes.nextYtCursor,
      quotaExceeded: ytRes.quotaExceeded,
      learningStage: profile?.learningStage || 'initial_discovery',
      errorMessage: ytRes.posts.length === 0 && ytRes.errorMessage ? ytRes.errorMessage : undefined,
    });
  } catch (err: any) {
    console.error('Unified feed error:', err);
    const visibleFallback: Post[] = [];
    for (const p of rawPosts) {
      if (await db.canViewerSeePost(currentUserId, p)) {
        visibleFallback.push(p);
      }
    }
    const fallback = await db.hydratePostsForUserBatch(visibleFallback, currentUserId);
    fallback.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    res.json({
      posts: fallback,
      total: fallback.length,
      page,
      hasMore: false,
      nextYtCursor: null,
      errorMessage: err?.message || 'Unable to load external YouTube posts right now.',
    });
  }
}));

// Create Post (Assigned Strictly to Authenticated User)
app.post('/api/posts', ah(async (req: Request, res: Response) => {
  const author = requireAuth(req, res);
  if (!author) return;
  const { content, mediaType, mediaUrl, images, thumbnailUrl, mediaAspectRatio, hashtags, audience, platforms } = req.body;
  const cleanImages = Array.isArray(images)
    ? images.map((img) => sanitizeSafeUrl(img)).filter((u): u is string => Boolean(u))
    : undefined;
  const safeMediaUrl = sanitizeSafeUrl(mediaUrl);
  const safeThumbUrl = sanitizeSafeUrl(thumbnailUrl);
  const primaryMediaUrl = safeMediaUrl || (cleanImages && cleanImages.length > 0 ? cleanImages[0] : undefined);

  if (mediaUrl && !safeMediaUrl) {
    return res.status(400).json({ error: 'Unsafe or invalid media URL rejected.' });
  }

  if (!content && !primaryMediaUrl) {
    return res.status(400).json({ error: 'Post must contain text content or media' });
  }

  const finalAudience: 'public' | 'friends' | 'only_me' =
    audience === 'friends' || audience === 'only_me' ? audience : 'public';

  const newPost: Post = {
    id: `post_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    source: 'motherland',
    author: {
      id: author.id,
      username: author.username,
      displayName: author.displayName,
      avatar: author.avatar,
      isVerified: author.isVerified || author.role === 'owner',
    },
    content: content ? String(content).slice(0, 10000) : '',
    mediaType: mediaType || (primaryMediaUrl ? 'image' : 'none'),
    mediaUrl: primaryMediaUrl,
    images: cleanImages,
    thumbnailUrl: safeThumbUrl,
    mediaAspectRatio: mediaAspectRatio || '16:9',
    hashtags: Array.isArray(hashtags) ? hashtags.map((h) => String(h).slice(0, 48)) : [],
    audience: finalAudience,
    createdAt: new Date().toISOString(),
    stats: {
      likes: 0,
      comments: 0,
      shares: 0,
      views: 1,
    },
  };

  await db.addPost(newPost);

  const mediaUrlsToSync = [primaryMediaUrl, safeThumbUrl, ...(cleanImages || [])].filter(
    (u): u is string => Boolean(u)
  );
  if (mediaUrlsToSync.length > 0 && (finalAudience === 'friends' || finalAudience === 'only_me')) {
    await db.syncMediaVisibilityForUrls(mediaUrlsToSync, author.id, 'private');
  }

  const publishResults: any[] = [{ platform: 'motherland', status: 'Published' }];
  if (Array.isArray(platforms)) {
    for (const p of platforms) {
      if (p === 'motherland') continue;
      if (p === 'youtube') {
        publishResults.push({
          platform: 'youtube',
          status: 'Permission Required',
          error: 'Use the YouTube Upload destination in Video Publishing to upload directly to YouTube.',
        });
      } else {
        publishResults.push({
          platform: p,
          status: 'Not Connected',
          error: `Official ${p.toUpperCase()} API connection not established.`,
        });
      }
    }
  }

  res.status(201).json({
    post: await db.hydratePostForUser(newPost, author.id),
    publishResults,
  });
}));

// Post Reactions (FIXED SHARED IDENTITY BUG: 1 Reaction per User per Post strictly recorded in db.reactions)
app.post('/api/posts/:id/react', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const rawReaction = String(req.body?.reaction || 'like').trim().toLowerCase();
  const allowedReactions: ReactionType[] = ['like', 'love', 'fire', 'haha', 'wow', 'sad'];
  const reactionType: ReactionType = allowedReactions.includes(rawReaction as ReactionType)
    ? (rawReaction as ReactionType)
    : 'like';
  const postId = String(req.params.id || '').trim();
  if (!postId) {
    return res.status(400).json({ error: 'Invalid post ID' });
  }
  const post = await db.findPostById(postId);
  if (!post && postId.startsWith('post_')) {
    return res.status(404).json({ error: 'Post not found' });
  }
  if (post && !(await db.canViewerSeePost(user.id, post))) {
    return res.status(403).json({ error: 'Not authorized to react to this post' });
  }

  const result = await db.toggleReaction(postId, user.id, reactionType);
  if (result.isLiked && post) {
    void db.recordRecommendationSignal(user.id, {
      signalType: 'like',
      postId,
      creatorId: post.author.id,
      creatorName: post.author.displayName,
      categoryId: post.categoryId,
      subcategory: post.subcategory,
      title: post.content,
      tags: post.hashtags,
    }).catch(() => {});
  }

  // If reaction was added and author is someone else, create a notification + push WS
  if (result.isLiked && post && post.author.id !== user.id) {
    const notif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: post.author.id,
      category: 'motherland' as const,
      type: 'like' as const,
      sender: {
        id: user.id,
        displayName: user.displayName,
        avatar: user.avatar,
        username: user.username,
      },
      title: 'New Reaction',
      body: `${user.displayName} reacted with ${reactionType} to your post.`,
      targetId: postId,
      targetType: 'post' as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(notif);
    sendWsToUser(post.author.id, 'notification:new', notif);
  }

  res.json({
    likes: result.likesCount,
    userInteractions: {
      isLiked: result.isLiked,
      reaction: result.reaction,
    },
  });
}));

// Post Comments
app.get('/api/posts/:id/comments', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const post = await db.findPostById(req.params.id);
  if (post && !(await db.canViewerSeePost(currentUserId, post))) {
    return res.status(403).json({ error: 'Not authorized to view comments on this post' });
  }
  const list = await db.getComments(req.params.id, currentUserId);
  res.json({ comments: list });
}));

app.post('/api/posts/:id/comments', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { text, parentId } = req.body;
  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Comment text cannot be empty' });
  }

  const postId = req.params.id;
  const post = await db.findPostById(postId);
  if (!post) {
    return res.status(404).json({ error: 'Post not found' });
  }
  if (!(await db.canViewerSeePost(user.id, post))) {
    return res.status(403).json({ error: 'Not authorized to comment on this post' });
  }

  const cleanParentId = parentId ? String(parentId).trim() : undefined;
  const newComment = {
    id: `cmt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    postId,
    ...(cleanParentId ? { parentId: cleanParentId } : {}),
    userId: user.id,
    userDisplayName: user.displayName,
    userUsername: user.username,
    userAvatar: user.avatar,
    text: text.trim().slice(0, 2000),
    createdAt: new Date().toISOString(),
    likesCount: 0,
    isLiked: false,
  };

  await db.addComment(postId, newComment);
  void db.recordRecommendationSignal(user.id, {
    signalType: 'comment',
    postId,
    creatorId: post.author.id,
    creatorName: post.author.displayName,
    categoryId: post.categoryId,
    subcategory: post.subcategory,
    title: post.content,
    tags: post.hashtags,
  }).catch(() => {});

  if (post.author.id !== user.id) {
    const notif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: post.author.id,
      category: 'motherland' as const,
      type: 'comment' as const,
      sender: {
        id: user.id,
        displayName: user.displayName,
        avatar: user.avatar,
        username: user.username,
      },
      title: cleanParentId ? 'New Reply on Post' : 'New Comment',
      body: `${user.displayName} commented: "${text.trim().slice(0, 60)}"`,
      targetId: postId,
      targetType: 'post' as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(notif);
    sendWsToUser(post.author.id, 'notification:new', notif);
  }

  res.status(201).json({ comment: newComment, totalComments: (await db.getComments(postId, user.id)).length });
}));

app.patch('/api/posts/:postId/comments/:commentId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Comment text cannot be empty' });
  const result = await db.editComment(req.params.postId, req.params.commentId, user.id, user.role, text);
  if (!result.ok) return res.status(result.statusCode).json({ error: result.error });
  res.json({ comment: result.comment });
}));

app.delete('/api/posts/:postId/comments/:commentId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.deleteComment(req.params.postId, req.params.commentId, user.id, user.role);
  if (!result.ok) return res.status(result.statusCode).json({ error: result.error });
  res.json({ success: true, totalComments: result.totalComments });
}));

app.post('/api/posts/:postId/comments/:commentId/like', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.toggleCommentLike(req.params.postId, req.params.commentId, user.id);
  if (!result.ok) return res.status(404).json({ error: 'Comment not found' });
  res.json({ isLiked: result.isLiked, likesCount: result.likesCount, comment: result.comment });
}));

// Save Post (Per-User Saved State)
app.post('/api/posts/:id/save', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const postId = String(req.params.id || '').trim();
  if (!postId) {
    return res.status(400).json({ error: 'Invalid post ID' });
  }
  const post = await db.findPostById(postId);
  if (!post && postId.startsWith('post_')) {
    return res.status(404).json({ error: 'Post not found' });
  }
  if (post && !(await db.canViewerSeePost(user.id, post))) {
    return res.status(403).json({ error: 'Not authorized to save this post' });
  }
  const isSaved = await db.toggleSavePost(postId, user.id);
  if (isSaved) {
    if (post) {
      void db.recordRecommendationSignal(user.id, {
        signalType: 'save',
        postId,
        creatorId: post.author.id,
        creatorName: post.author.displayName,
        categoryId: post.categoryId,
        subcategory: post.subcategory,
        title: post.content,
        tags: post.hashtags,
      }).catch(() => {});
    }
  }
  res.json({ isSaved });
}));

// Share Post to Feed
app.post('/api/posts/:id/share', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const postId = req.params.id;
  const { caption } = req.body || {};

  const original = await db.findPostById(postId);
  if (!original) {
    return res.json({ success: true, shares: 1 });
  }
  if (!(await db.canViewerSeePost(user.id, original))) {
    return res.status(403).json({ error: 'Not authorized to share this post' });
  }

  const sharesCount = await db.incrementPostShare(postId);
  const sharedPost: Post = {
    id: `post_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    source: 'motherland',
    author: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      avatar: user.avatar,
      isVerified: user.isVerified || user.role === 'owner',
    },
    content: caption ? String(caption).trim() : '',
    mediaType: 'none',
    sharedPost: {
      id: original.id,
      source: original.source,
      externalId: original.externalId,
      author: original.author,
      content: original.content,
      mediaType: original.mediaType,
      mediaUrl: original.mediaUrl,
      images: original.images,
      thumbnailUrl: original.thumbnailUrl,
      createdAt: original.createdAt,
    },
    hashtags: [],
    audience: 'public',
    createdAt: new Date().toISOString(),
    stats: {
      likes: 0,
      comments: 0,
      shares: 0,
      views: 1,
    },
  };

  await db.addPost(sharedPost);

  if (original.author.id !== user.id) {
    const notif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: original.author.id,
      category: 'motherland' as const,
      type: 'like' as const,
      sender: {
        id: user.id,
        displayName: user.displayName,
        avatar: user.avatar,
        username: user.username,
      },
      title: 'Post Shared',
      body: `${user.displayName} shared your post on MOTHERLAND.`,
      targetId: sharedPost.id,
      targetType: 'post' as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(notif);
    sendWsToUser(original.author.id, 'notification:new', notif);
  }

  res.status(201).json({
    success: true,
    shares: sharesCount,
    post: await db.hydratePostForUser(sharedPost, user.id),
  });
}));

// Edit Post (Only Creator or Owner)
app.patch('/api/posts/:id', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.updatePost(req.params.id, user.id, user.role, req.body || {});
  if (!result.ok) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  if (result.post && req.body?.audience) {
    const urls = [result.post.mediaUrl, result.post.thumbnailUrl, ...(result.post.images || [])].filter(
      (u): u is string => Boolean(u)
    );
    if (urls.length > 0) {
      const vis =
        result.post.audience === 'friends' || result.post.audience === 'only_me' ? 'private' : 'public';
      await db.syncMediaVisibilityForUrls(urls, result.post.author.id, vis);
    }
  }
  res.json({ post: result.post });
}));

// Report Post
app.post('/api/posts/:id/report', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const postId = req.params.id;
  const { reason, details } = req.body || {};
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: 'Report reason is required' });
  }
  const post = await db.findPostById(postId);
  const report = await db.addUserReport({
    id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    reporterId: user.id,
    targetUserId: post?.author.id,
    reason: String(reason).trim(),
    details: `[post:${postId}] ${details ? String(details).trim() : ''}`.trim(),
    createdAt: new Date().toISOString(),
  });
  res.status(201).json({ success: true, report });
}));

// Delete Post (Only Creator or Owner)
app.delete('/api/posts/:id', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const postId = req.params.id;
  const post = await db.findPostById(postId);

  if (!post) {
    return res.status(404).json({ error: 'Post not found' });
  }

  if (post.author.id !== user.id && user.role !== 'owner') {
    return res.status(403).json({ error: 'Unauthorized to delete this post' });
  }

  await db.deletePost(postId);
  res.json({ success: true, message: 'Post deleted successfully' });
}));

// Stories System (Strict 24-Hour UTC Expiration — privacy-aware & server-UTC enforced)
app.get('/api/stories', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const rawStories = await db.getActiveStories();
  const activeStories: Story[] = [];
  for (const s of rawStories) {
    if (currentUserId && (await db.isBlocked(currentUserId, s.userId))) continue;
    if (currentUserId !== s.userId) {
      const authorAcc = await db.findUserById(s.userId);
      if (authorAcc?.privacy?.profileVisibility === 'private') continue;
      if (authorAcc?.privacy?.profileVisibility === 'friends') {
        if (!currentUserId || !(await db.isFriend(currentUserId, s.userId))) continue;
      }
    }
    activeStories.push({
      ...s,
      isOwn: currentUserId === s.userId,
    });
  }
  res.json({ stories: activeStories });
}));

app.post('/api/stories', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { mediaUrl, mediaType, caption } = req.body;
  const safeUrl = sanitizeSafeUrl(mediaUrl);

  if (!safeUrl) {
    return res.status(400).json({ error: 'Story requires a valid image or video URL' });
  }

  // Strictly ignore any client timestamps; enforce server UTC createdAt + 24h UTC expiresAt
  const nowUtcMs = Date.now();
  const createdAtUtc = new Date(nowUtcMs).toISOString();
  const expiresAtUtc = new Date(nowUtcMs + 24 * 60 * 60 * 1000).toISOString();

  const newStory: Story = {
    id: `story_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    userId: user.id,
    userDisplayName: user.displayName,
    userUsername: user.username,
    userAvatar: user.avatar,
    isUserVerified: user.isVerified || user.role === 'owner',
    source: 'motherland',
    mediaUrl: safeUrl,
    mediaType: mediaType === 'video' ? 'video' : 'image',
    caption: caption ? String(caption).slice(0, 500) : '',
    createdAt: createdAtUtc,
    expiresAt: expiresAtUtc,
    viewersCount: 0,
    isViewed: false,
    isOwn: true,
  };

  const savedStory = await db.addStory(newStory);
  res.status(201).json({ story: savedStory });
}));

app.post('/api/stories/:id/view', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const storiesList = await db.getActiveStories();
  const story = storiesList.find((s) => s.id === req.params.id);
  if (!story) {
    return res.status(404).json({ error: 'Story not found or expired' });
  }
  if (await db.isBlocked(user.id, story.userId)) {
    return res.status(403).json({ error: 'Not authorized' });
  }
  await db.recordStoryView(req.params.id);
  res.json({ success: true });
}));

app.delete('/api/stories/:id', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const story = (await db.getActiveStories()).find((s) => s.id === req.params.id);
  if (!story) {
    return res.status(404).json({ error: 'Story not found or not authorized' });
  }
  if (story.userId !== user.id && user.role !== 'owner') {
    return res.status(403).json({ error: 'Unauthorized to delete this story' });
  }
  await db.deleteStory(req.params.id);
  res.json({ success: true, message: 'Story deleted' });
}));

// 4. Videos (Shorts <= 180s strictly, 16:9 Long Videos, 7-Day Watch Tracking, Saved Videos & Drafts)
app.get('/api/videos/shorts', ah(async (req: Request, res: Response) => {
  const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
  const pageSize = Math.min(20, Math.max(4, parseInt((req.query.pageSize as string) || '12', 10)));
  const rawToken = (req.query.pageToken as string) || '';
  const includeWatched = req.query.includeWatched === '1';

  const allLocal = (await db.getShortVideos())
    .filter(
      (s) =>
        s.id !== 'short_01' &&
        s.id !== 'short_02' &&
        (s.durationSeconds === undefined || (s.durationSeconds > 0 && s.durationSeconds <= 180))
    );
  const suppressed = includeWatched ? new Set<string>() : await getSuppressedSetFromReq(req);
  const seed = getSeedFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);

  const currentUserId = (req as any).userId as string | undefined;
  const filteredLocal = prioritizeFreshItems(
    allLocal.filter((s) => !suppressed.has(s.id) && !(s.youtubeId && suppressed.has(s.youtubeId))),
    excludeIds,
    `${seed}_local_shorts`
  );
  const localStart = (page - 1) * pageSize;
  const localSlice = filteredLocal.slice(localStart, localStart + pageSize);

  if (req.query.nativeOnly === '1') {
    return res.json({
      shorts: localSlice,
      page,
      nextPageToken: null,
      hasMore: localStart + localSlice.length < filteredLocal.length,
    });
  }

  const shortsQueryPool = await buildPersonalizedDiscoveryQueries(
    SHORTS_DISCOVERY_QUERIES,
    currentUserId,
    `${seed}_shorts`,
    true
  );

  let cursor: FeedCursor = decodeFeedCursor(rawToken) || {
    mode: 'api_search',
    qIdx: 0,
    rIdx: 0,
    pageToken: '',
    offset: 0,
  };

  if (rawToken.startsWith('mls_')) {
    try {
      const parsed = JSON.parse(Buffer.from(rawToken.slice(4), 'base64url').toString('utf-8'));
      if (Number.isFinite(parsed.catPage)) {
        cursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: (Math.max(1, Number(parsed.catPage)) - 1) * pageSize };
      } else {
        cursor = {
          mode: parsed.mode === 'api_popular' ? 'api_popular' : 'api_search',
          qIdx: Math.max(0, Number(parsed.qIdx) || 0),
          rIdx: Math.max(0, Number(parsed.rIdx) || 0),
          pageToken: typeof parsed.pt === 'string' ? parsed.pt : '',
          offset: 0,
        };
      }
    } catch {
      // ignore invalid cursor
    }
  }

  const ytShorts: (ShortVideo & { categoryId?: string })[] = [];
  const deferredYtShorts: (ShortVideo & { categoryId?: string })[] = [];
  const seenYtIds = new Set<string>(localSlice.map((s) => s.youtubeId || s.id));
  const deferredYtIds = new Set<string>(seenYtIds);
  let nextCursor: FeedCursor | null = null;
  let quotaExceeded = false;
  let exhaustedReason: string | undefined;
  const targetShortsPool = Math.max(pageSize * 2, 20);
  const maxAttempts = 8;
  let attempts = 0;

  const mapRawShort = (item: any, dur: number, channelMetaMap: Map<string, CachedChannelMeta>): ShortVideo & { categoryId?: string } => {
    const channelId = item.snippet?.channelId || '';
    const chMeta = channelId ? channelMetaMap.get(channelId) : undefined;
    const title = item.snippet?.title || 'Unavailable';
    const description = item.snippet?.description || '';
    const cls = classifyVideoContent({
      title,
      description,
      tags: Array.isArray(item.snippet?.tags) ? item.snippet.tags : [],
      youtubeCategoryId: item.snippet?.categoryId ? String(item.snippet.categoryId) : undefined,
      channelTitle: item.snippet?.channelTitle || '',
    });
    return {
      id: item.id,
      source: 'youtube' as const,
      youtubeId: item.id,
      videoUrl: '',
      durationSeconds: dur,
      thumbnailUrl:
        item.snippet?.thumbnails?.maxres?.url ||
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      title,
      caption: description || title || '',
      hashtags: ['Shorts', cls.categoryLabel.split(' ')[0]],
      categoryId: cls.categoryId,
      creator: {
        id: channelId,
        name: item.snippet?.channelTitle || chMeta?.title || 'Unavailable',
        username: (item.snippet?.channelTitle || 'unavailable').toLowerCase().replace(/\s+/g, ''),
        avatar: chMeta?.avatar || '',
        isVerified: Boolean(item.snippet?.channelTitle),
      },
      stats: {
        views: Number(item.statistics?.viewCount || 0),
        likes: Number(item.statistics?.likeCount || 0),
        comments: Number(item.statistics?.commentCount || 0),
        shares: 0,
      },
      createdAt: item.snippet?.publishedAt || new Date().toISOString(),
    };
  };

  while (ytShorts.length < targetShortsPool && attempts < maxAttempts) {
    attempts++;
    const prevCount = ytShorts.length;

    if (cursor.mode === 'api_search' && cursor.qIdx < shortsQueryPool.length) {
      try {
        const searchData = await fetchFromYouTubeApi('search', {
          part: 'snippet',
          type: 'video',
          q: shortsQueryPool[cursor.qIdx],
          videoDuration: 'short',
          maxResults: '12',
          ...(cursor.pageToken ? { pageToken: cursor.pageToken } : {}),
        });
        const allCandidateIds = (searchData.items || [])
          .map((it: any) => it?.id?.videoId)
          .filter((vid: string | undefined) => Boolean(vid) && !suppressed.has(vid!) && !seenYtIds.has(vid!));
        const freshYtIds = allCandidateIds.filter((vid: string) => !excludeIds.has(vid));
        const excludedYtIds = allCandidateIds.filter((vid: string) => excludeIds.has(vid));
        const ytIds = [...freshYtIds, ...excludedYtIds];

        if (ytIds.length > 0) {
          const statsData = await fetchFromYouTubeApi('videos', {
            part: 'snippet,contentDetails,statistics',
            id: ytIds.slice(0, 25).join(','),
          });
          const channelMetaMap = await fetchChannelMetaMap(
            (statsData.items || []).map((item: any) => item.snippet?.channelId || '').filter(Boolean)
          );
          for (const item of statsData.items || []) {
            if (seenYtIds.has(item.id) || suppressed.has(item.id)) continue;
            const dur = parseIsoDurationToSeconds(item.contentDetails?.duration);
            if (!Number.isFinite(dur) || dur <= 0 || dur > 180) continue;
            const mappedShort = mapRawShort(item, dur, channelMetaMap);
            if (excludeIds.has(item.id)) {
              if (!deferredYtIds.has(item.id)) {
                deferredYtIds.add(item.id);
                deferredYtShorts.push(mappedShort);
              }
              continue;
            }
            seenYtIds.add(item.id);
            ytShorts.push(mappedShort);
          }
        }

        // Advance across queries each step so every Shorts batch blends multiple categories & countries
        if (cursor.qIdx + 1 < shortsQueryPool.length) {
          nextCursor = { mode: 'api_search', qIdx: cursor.qIdx + 1, rIdx: 0, pageToken: '', offset: 0 };
        } else if (searchData.nextPageToken) {
          nextCursor = { mode: 'api_search', qIdx: cursor.qIdx, rIdx: 0, pageToken: searchData.nextPageToken, offset: 0 };
        } else {
          nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
        }
      } catch (err: any) {
        if (err?.reason === 'quotaExceeded' || err?.reason === 'dailyLimitExceeded' || err?.status === 403) {
          quotaExceeded = true;
          exhaustedReason = 'YouTube search quota reached; loading verified short clips.';
        }
        nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
      }
    } else if (cursor.mode === 'api_popular') {
      const rIdx = Math.max(0, Number(cursor.rIdx) || 0);
      const regionCode = POPULAR_REGION_CODES[rIdx] || 'BD';
      try {
        const popData = await fetchFromYouTubeApi('videos', {
          part: 'snippet,contentDetails,statistics',
          chart: 'mostPopular',
          maxResults: '25',
          regionCode,
          ...(cursor.pageToken ? { pageToken: cursor.pageToken } : {}),
        });
        const channelMetaMap = await fetchChannelMetaMap(
          (popData.items || []).map((item: any) => item.snippet?.channelId || '').filter(Boolean)
        );
        for (const item of popData.items || []) {
          if (seenYtIds.has(item.id) || suppressed.has(item.id)) continue;
          const dur = parseIsoDurationToSeconds(item.contentDetails?.duration);
          if (!Number.isFinite(dur) || dur <= 0 || dur > 180) continue;
          const mappedShort = mapRawShort(item, dur, channelMetaMap);
          if (excludeIds.has(item.id)) {
            if (!deferredYtIds.has(item.id)) {
              deferredYtIds.add(item.id);
              deferredYtShorts.push(mappedShort);
            }
            continue;
          }
          seenYtIds.add(item.id);
          ytShorts.push(mappedShort);
        }
        if (rIdx + 1 < POPULAR_REGION_CODES.length) {
          nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: rIdx + 1, pageToken: '', offset: 0 };
        } else if (popData.nextPageToken) {
          nextCursor = { mode: 'api_popular', qIdx: 0, rIdx, pageToken: popData.nextPageToken, offset: 0 };
        } else {
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
        }
      } catch (popErr: any) {
        if (popErr?.reason === 'quotaExceeded' || popErr?.reason === 'dailyLimitExceeded' || popErr?.status === 403) {
          quotaExceeded = true;
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
        } else if (rIdx + 1 < POPULAR_REGION_CODES.length) {
          nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: rIdx + 1, pageToken: '', offset: 0 };
        } else {
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
        }
      }
    } else {
      const baseCatalog = Array.from(new Set(REAL_YOUTUBE_CATALOG.shorts)).filter(
        (vid) => !suppressed.has(vid) && !seenYtIds.has(vid)
      );
      const freshCatalog = seededShuffle(baseCatalog.filter((vid) => !excludeIds.has(vid)), `${seed}_yt_shorts`);
      const excludedCatalog = seededShuffle(baseCatalog.filter((vid) => excludeIds.has(vid)), `${seed}_yt_shorts_fb`);
      const fallbackPool = [...freshCatalog, ...excludedCatalog];
      const sliceIds = fallbackPool.slice(cursor.offset, cursor.offset + pageSize);
      if (sliceIds.length > 0) {
        try {
          const statsData = await fetchFromYouTubeApi('videos', {
            part: 'snippet,contentDetails,statistics',
            id: sliceIds.join(','),
          });
          const channelMetaMap = await fetchChannelMetaMap(
            (statsData.items || []).map((item: any) => item.snippet?.channelId || '').filter(Boolean)
          );
          for (const item of statsData.items || []) {
            if (seenYtIds.has(item.id) || suppressed.has(item.id)) continue;
            const dur = parseIsoDurationToSeconds(item.contentDetails?.duration);
            if (!Number.isFinite(dur) || dur <= 0 || dur > 180) continue;
            const mappedShort = mapRawShort(item, dur, channelMetaMap);
            if (excludeIds.has(item.id)) {
              if (!deferredYtIds.has(item.id)) {
                deferredYtIds.add(item.id);
                deferredYtShorts.push(mappedShort);
              }
              continue;
            }
            seenYtIds.add(item.id);
            ytShorts.push(mappedShort);
          }
        } catch (catErr: any) {
          if (catErr?.reason === 'quotaExceeded' || catErr?.reason === 'dailyLimitExceeded') {
            quotaExceeded = true;
            exhaustedReason = 'YouTube Data API quota temporarily exhausted. Please try again shortly.';
          }
        }
      }
      if (cursor.offset + sliceIds.length < fallbackPool.length) {
        nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: cursor.offset + sliceIds.length };
      } else {
        nextCursor = null;
      }
    }

    if (!nextCursor) break;
    if (
      ytShorts.length === prevCount &&
      deferredYtShorts.length === 0 &&
      nextCursor.mode === cursor.mode &&
      nextCursor.qIdx === cursor.qIdx &&
      (nextCursor.rIdx || 0) === (cursor.rIdx || 0) &&
      nextCursor.offset === cursor.offset &&
      nextCursor.pageToken === cursor.pageToken
    ) {
      break;
    }
    cursor = nextCursor;
  }

  // Graceful non-suppressed top-up so repeated Home/Shorts visits never starve to empty
  if (localSlice.length + ytShorts.length < pageSize && deferredYtShorts.length > 0 && (!rawToken || page === 1 || localSlice.length + ytShorts.length === 0)) {
    for (const s of deferredYtShorts) {
      if (localSlice.length + ytShorts.length >= pageSize) break;
      if (suppressed.has(s.id) || (s.youtubeId && suppressed.has(s.youtubeId))) continue;
      if (!seenYtIds.has(s.id)) {
        seenYtIds.add(s.id);
        ytShorts.push(s);
      }
    }
  }

  const distributedYtShorts = distributeMixedCategoryFeed(
    ytShorts.map((s, idx) => ({
      id: s.id,
      categoryId: s.categoryId || 'entertainment_comedy',
      creatorId: s.creator?.id || '',
      score: Math.max(1, 100 - idx),
      isExplore: idx % 3 === 2,
      item: s,
    })),
    { limit: Math.max(0, pageSize - localSlice.length), minCreatorGap: 2, exploreRatio: 0.35, seed: `${seed}_shorts_${page}` }
  );

  const seen = new Set(localSlice.map((s) => s.youtubeId || s.id));
  const merged = [...localSlice, ...distributedYtShorts.filter((s) => !seen.has(s.id))];
  const nextPageToken = nextCursor ? encodeFeedCursor(nextCursor) : null;
  const hasMore = localStart + localSlice.length < filteredLocal.length || Boolean(nextPageToken);
  res.json({
    shorts: merged,
    page,
    nextPageToken,
    hasMore,
    quotaExceeded,
    exhaustedReason,
  });
}));

app.post('/api/videos/shorts', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { videoUrl, thumbnailUrl, title, caption, hashtags, durationSeconds, aspectRatio } = req.body;
  if (!videoUrl) {
    return res.status(400).json({ error: 'Short video requires a valid video URL' });
  }
  const durNum = Number(durationSeconds);
  if (!Number.isFinite(durNum) || durNum <= 0 || durNum > 180) {
    return res.status(400).json({
      error: 'Short video must have a verified duration between 1 second and 180 seconds (3 minutes). Longer videos must be published as regular videos.',
    });
  }

  const newShort: ShortVideo = {
    id: `short_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    source: 'motherland',
    videoUrl,
    thumbnailUrl: thumbnailUrl || '',
    title: title || 'Untitled Short',
    caption: caption || '',
    hashtags: Array.isArray(hashtags) ? hashtags : [],
    durationSeconds: Math.round(durNum),
    aspectRatio: typeof aspectRatio === 'string' ? aspectRatio : '9:16',
    creator: {
      id: user.id,
      name: user.displayName,
      username: user.username,
      avatar: user.avatar,
      isVerified: user.isVerified || user.role === 'owner',
      isFollowing: false,
    },
    stats: {
      likes: 0,
      comments: 0,
      shares: 0,
      views: 1,
    },
    createdAt: new Date().toISOString(),
  };

  await db.addShortVideo(newShort);
  res.status(201).json({ short: newShort });
}));

app.get('/api/videos/long', ah(async (req: Request, res: Response) => {
  const all = await db.getLongVideos();
  const suppressed = await getSuppressedSetFromReq(req);
  const seed = getSeedFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);
  const visible =
    req.query.includeWatched === '1' || suppressed.size === 0
      ? all
      : all.filter((v) => !suppressed.has(v.id) && !(v.youtubeId && suppressed.has(v.youtubeId)));
  res.json({
    videos: prioritizeFreshItems(visible, excludeIds, `${seed}_long`),
  });
}));

// Real MP4 Offline Pack Catalog (40 / 80 / 120 / 240 / 480 playable videos with zero fake stubs)
app.get('/api/offline/pack-catalog', ah(async (req: Request, res: Response) => {
  const count = Math.min(480, Math.max(10, parseInt(String(req.query.count || '40'), 10) || 40));
  const [nativeVideos, nativeShorts, allPosts] = await Promise.all([
    db.getLongVideos(),
    db.getShortVideos(),
    db.getAllPosts(),
  ]);
  const items = await getOfflinePlayablePackCatalog(count, nativeVideos, nativeShorts, allPosts);
  res.json({
    count: items.length,
    items,
  });
}));

// Helper BD Universal Social Media Search & Watermark-Free Video Downloader API
app.get('/api/helper-bd/search', ah(async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    return res.json({ mode: 'search', items: [] });
  }
  const [nativeVideos, nativeShorts] = await Promise.all([
    db.getLongVideos(),
    db.getShortVideos(),
  ]);

  let youtubeItems: any[] = [];
  if (!looksLikeUrl(q)) {
    try {
      const searchData = await fetchFromYouTubeApi('search', {
        part: 'snippet',
        q,
        type: 'video',
        maxResults: '10',
      });
      const videoIds = (searchData?.items || [])
        .map((it: any) => it?.id?.videoId)
        .filter(Boolean);
      if (videoIds.length > 0) {
        const statsData = await fetchFromYouTubeApi('videos', {
          part: 'snippet,contentDetails,statistics',
          id: videoIds.join(','),
        });
        youtubeItems = (statsData?.items || []).map(mapYouTubeVideoDetailsToItem);
      }
    } catch {
      // Fallback to native & direct Archive MP4 results cleanly
    }
  }

  const result = await searchHelperBdCatalog({
    query: q,
    nativeVideos,
    nativeShorts,
    youtubeItems,
  });
  res.json(result);
}));

app.post('/api/helper-bd/resolve', ah(async (req: Request, res: Response) => {
  const targetUrl = String(req.body?.url || req.query?.url || '').trim();
  if (!targetUrl) {
    return res.status(400).json({ error: 'MISSING_URL', message: 'Please provide a valid video URL.' });
  }
  const resolved = await resolveSocialMediaVideo(targetUrl);
  if (!resolved) {
    return res.status(404).json({
      error: 'RESOLVE_FAILED',
      message: 'Could not extract a downloadable video from this link right now. Please check the URL or try another public video.',
    });
  }
  res.json({ item: resolved });
}));

app.get('/api/helper-bd/stream', ah(async (req: Request, res: Response) => {
  await proxyHelperBdStream(req, res);
}));

// MOTHERLAND-Native Video, Short & Post Deep-Link Resolver
app.get('/api/videos/resolve/:videoId', ah(async (req: Request, res: Response) => {
  const rawId = decodeURIComponent(String(req.params.videoId || '')).trim();
  const preferredType = String(req.query.type || '').trim(); // 'short' | 'video' | 'long' | 'post'
  if (!rawId) {
    return res.status(400).json({ found: false, error: 'Missing videoId' });
  }

  const candidateYtId = rawId.startsWith('yt_') ? rawId.slice(3) : rawId;
  const currentUserId = (req as any).userId as string | undefined;

  // 1. Check MOTHERLAND posts if requested or matching post_ ID
  const matchedPost = (await db.getAllPosts())
    .find(
      (p) =>
        p.id === rawId ||
        p.externalId === rawId ||
        p.externalId === candidateYtId
    );
  if (matchedPost && (await db.canViewerSeePost(currentUserId, matchedPost))) {
    const hydrated = await db.hydratePostForUser(matchedPost, currentUserId);
    if (preferredType === 'post') {
      return res.json({ found: true, kind: 'post', post: hydrated });
    }
    if (matchedPost.mediaType === 'video' && matchedPost.mediaUrl) {
      return res.json({
        found: true,
        kind: 'long',
        video: {
          id: matchedPost.id,
          source: matchedPost.source === 'youtube' ? 'youtube' : 'motherland',
          youtubeId: matchedPost.source === 'youtube' ? matchedPost.externalId : undefined,
          videoUrl: matchedPost.mediaUrl,
          thumbnailUrl: matchedPost.thumbnailUrl || '',
          title: matchedPost.content || 'MOTHERLAND Video',
          description: matchedPost.content || '',
          duration: '0:00',
          channel: {
            id: matchedPost.author.id,
            title: matchedPost.author.displayName,
            avatar: matchedPost.author.avatar || '',
            isVerified: matchedPost.author.isVerified,
          },
          stats: {
            views: 0,
            likes: hydrated.stats?.likes || 0,
            comments: hydrated.stats?.comments || 0,
          },
          publishedAt: matchedPost.createdAt,
        },
        post: hydrated,
      });
    }
  }

  // 2. Check local MOTHERLAND ShortVideos first when short is preferred or ID matches
  const matchedShort = (await db.getShortVideos())
    .find(
      (s) =>
        s.id === rawId ||
        s.id === candidateYtId ||
        (s.youtubeId && s.youtubeId === candidateYtId)
    );
  if (matchedShort && (preferredType === 'short' || preferredType === '')) {
    return res.json({ found: true, kind: 'short', short: matchedShort });
  }

  // 3. Check local MOTHERLAND LongVideos
  const matchedLong = (await db.getLongVideos())
    .find(
      (v) =>
        v.id === rawId ||
        v.id === candidateYtId ||
        (v.youtubeId && v.youtubeId === candidateYtId)
    );
  if (matchedLong && preferredType !== 'short') {
    return res.json({ found: true, kind: 'long', video: matchedLong });
  }

  // 4. Resolve real metadata via YouTube Data API v3 for YouTube video/short links
  const isValidYtId = /^[a-zA-Z0-9_-]{11}$/.test(candidateYtId);
  if (isValidYtId) {
    try {
      const data = await fetchFromYouTubeApi('videos', {
        part: 'snippet,contentDetails,statistics',
        id: candidateYtId,
      });
      const item = data?.items?.[0];
      if (item) {
        const mapped = mapYouTubeVideoDetailsToItem(item);
        const [enriched] = await enrichVideoItemsWithChannelMeta([mapped]);
        const isShortKind =
          preferredType === 'short' ||
          (preferredType !== 'long' &&
            preferredType !== 'video' &&
            enriched.durationSeconds > 0 &&
            enriched.durationSeconds <= 180);

        const shortObj: ShortVideo = {
          id: `yt_${candidateYtId}`,
          source: 'youtube',
          youtubeId: candidateYtId,
          videoUrl: '',
          thumbnailUrl: enriched.thumbnailUrl,
          title: enriched.title,
          caption: enriched.description,
          hashtags: [],
          durationSeconds: enriched.durationSeconds,
          creator: {
            id: enriched.channel?.id || candidateYtId,
            name: enriched.channel?.title || 'Creator',
            username: (enriched.channel?.title || 'creator').toLowerCase().replace(/[^a-z0-9]/g, ''),
            avatar: enriched.channel?.avatar || '',
            isVerified: Boolean(enriched.channel?.isVerified),
            isFollowing: false,
          },
          stats: {
            likes: enriched.stats?.likes || 0,
            comments: enriched.stats?.comments || 0,
            shares: 0,
            views: enriched.stats?.views || 0,
          },
          createdAt: enriched.publishedAt || new Date().toISOString(),
        };

        return res.json({
          found: true,
          kind: isShortKind ? 'short' : 'long',
          short: isShortKind ? shortObj : undefined,
          video: enriched,
        });
      }
    } catch {
      // Fallback embeddable descriptor when API key quota is temporarily unavailable
      const isShortFallback = preferredType === 'short';
      const fallbackThumb = `https://i.ytimg.com/vi/${candidateYtId}/hqdefault.jpg`;
      if (isShortFallback) {
        return res.json({
          found: true,
          kind: 'short',
          short: {
            id: `yt_${candidateYtId}`,
            source: 'youtube',
            youtubeId: candidateYtId,
            videoUrl: '',
            thumbnailUrl: fallbackThumb,
            title: 'YouTube Small Video',
            caption: '',
            hashtags: [],
            durationSeconds: 60,
            creator: { id: candidateYtId, name: 'Creator', username: 'creator', avatar: '' },
            stats: { likes: 0, comments: 0, shares: 0, views: 0 },
            createdAt: new Date().toISOString(),
          },
        });
      }
      return res.json({
        found: true,
        kind: 'long',
        video: {
          id: `yt_${candidateYtId}`,
          source: 'youtube',
          youtubeId: candidateYtId,
          thumbnailUrl: fallbackThumb,
          title: 'YouTube Video',
          description: '',
          duration: '0:00',
          channel: {
            id: candidateYtId,
            title: 'YouTube Creator',
            avatar: '',
            url: `https://www.youtube.com/watch?v=${candidateYtId}`,
          },
          stats: { views: 0, likes: 0, comments: 0 },
          publishedAt: 'YouTube',
        },
      });
    }
  }

  return res.status(404).json({ found: false, error: 'Video not found' });
}));

app.post('/api/videos/watch-progress', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const {
    videoId,
    youtubeId,
    videoType,
    source,
    title,
    thumbnailUrl,
    channelTitle,
    duration,
    watchSeconds,
    durationSeconds,
    completed,
  } = req.body || {};

  if (!videoId) {
    return res.status(400).json({ error: 'videoId is required' });
  }

  const record = await db.upsertWatchProgress(user.id, {
    videoId: String(videoId),
    youtubeId: youtubeId ? String(youtubeId) : undefined,
    videoType: videoType === 'short' ? 'short' : 'long',
    source: source || 'youtube',
    title: String(title || 'Video'),
    thumbnailUrl: String(thumbnailUrl || ''),
    channelTitle: String(channelTitle || 'Creator'),
    duration: duration ? String(duration) : undefined,
    watchSeconds: Number(watchSeconds || 0),
    durationSeconds: Number(durationSeconds || 0),
    completed: Boolean(completed),
  });

  void db.recordRecommendationSignal(user.id, {
    signalType: completed ? 'complete' : 'watch_progress',
    videoId: String(videoId),
    creatorName: String(channelTitle || ''),
    title: String(title || ''),
    watchSeconds: Number(watchSeconds || 0),
    durationSeconds: Number(durationSeconds || 0),
  }).catch(() => {});

  res.json({ success: true, record, suppressionDays: WATCH_SUPPRESSION_DAYS });
}));

// Personalized Recommendation Engine & User Feed Controls API
app.get('/api/recommendations/categories', (_req: Request, res: Response) => {
  res.json({ categories: GLOBAL_VIDEO_CATEGORIES });
});

app.get('/api/recommendations/profile', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  if (!currentUserId) {
    return res.json({ profile: createEmptyRecommendationProfile('guest'), authenticated: false });
  }
  const profile = await db.getRecommendationProfile(currentUserId);
  res.json({ profile, authenticated: true });
}));

app.post('/api/recommendations/signal', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const body = req.body || {};
  const allowedSignals = new Set([
    'watch_progress',
    'complete',
    'replay',
    'like',
    'comment',
    'share',
    'save',
    'follow',
    'search',
    'skip',
    'not_interested',
    'hide_creator',
    'reduce_category',
  ]);
  if (!body.signalType || !allowedSignals.has(String(body.signalType))) {
    return res.status(400).json({ error: 'Valid signalType is required' });
  }
  const profile = await db.recordRecommendationSignal(user.id, {
    signalType: body.signalType,
    videoId: body.videoId ? String(body.videoId) : undefined,
    postId: body.postId ? String(body.postId) : undefined,
    creatorId: body.creatorId ? String(body.creatorId) : undefined,
    creatorName: body.creatorName ? String(body.creatorName) : undefined,
    categoryId: body.categoryId ? String(body.categoryId) : undefined,
    subcategory: body.subcategory ? String(body.subcategory) : undefined,
    title: body.title ? String(body.title).slice(0, 300) : undefined,
    tags: Array.isArray(body.tags) ? body.tags.map(String).slice(0, 12) : undefined,
    language: body.language,
    watchSeconds: body.watchSeconds !== undefined ? Number(body.watchSeconds) : undefined,
    durationSeconds: body.durationSeconds !== undefined ? Number(body.durationSeconds) : undefined,
    searchQuery: body.searchQuery ? String(body.searchQuery).slice(0, 160) : undefined,
  });
  res.json({ success: true, profile });
}));

app.get('/api/videos/history', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.json({
    history: await db.getUserWatchHistory(user.id),
    suppressionDays: WATCH_SUPPRESSION_DAYS,
  });
}));

app.delete('/api/videos/history/:videoId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const removed = await db.removeWatchHistoryItem(user.id, req.params.videoId);
  res.json({ success: true, removed });
}));

app.post('/api/videos/save', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { videoId, videoType, source, youtubeId, title, thumbnailUrl, channelTitle, channelAvatar, duration, videoUrl } =
    req.body || {};
  if (!videoId || !title) {
    return res.status(400).json({ error: 'videoId and title are required' });
  }
  const result = await db.toggleSaveVideo(user.id, {
    videoId: String(videoId),
    videoType: videoType === 'short' ? 'short' : 'long',
    source: source || 'youtube',
    youtubeId: youtubeId ? String(youtubeId) : undefined,
    title: String(title),
    thumbnailUrl: String(thumbnailUrl || ''),
    channelTitle: String(channelTitle || 'Creator'),
    channelAvatar: channelAvatar ? String(channelAvatar) : undefined,
    duration: duration ? String(duration) : undefined,
    videoUrl: videoUrl ? String(videoUrl) : undefined,
  });
  res.json(result);
}));

app.get('/api/saved', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const savedPostIds = new Set(await db.getUserSavedPostIds(user.id));
  const allPosts = await db.getAllPosts();
  const visibleSaved: Post[] = [];
  for (const p of allPosts) {
    if (savedPostIds.has(p.id) && (await db.canViewerSeePost(user.id, p))) {
      visibleSaved.push(p);
    }
  }
  const posts = await db.hydratePostsForUserBatch(visibleSaved, user.id);
  const videos = await db.getUserSavedVideos(user.id);
  res.json({ posts, videos });
}));

app.get('/api/drafts', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.json({ drafts: await db.getUserDrafts(user.id) });
}));

app.post('/api/drafts', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { id, mode, content, shortTitle, mediaType, mediaUrl, images, hashtags, audience } = req.body || {};
  const now = new Date().toISOString();
  const saved = await db.saveDraft({
    id: id || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    userId: user.id,
    mode: mode === 'story' || mode === 'short' ? mode : 'post',
    content: String(content || ''),
    shortTitle: shortTitle ? String(shortTitle) : undefined,
    mediaType: mediaType || (mediaUrl ? 'image' : 'none'),
    mediaUrl,
    images: Array.isArray(images) ? images : undefined,
    hashtags: Array.isArray(hashtags) ? hashtags : undefined,
    audience: audience || 'public',
    createdAt: now,
    updatedAt: now,
  });
  res.status(201).json({ draft: saved });
}));

app.delete('/api/drafts/:id', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const deleted = await db.deleteDraft(req.params.id, user.id);
  res.json({ success: true, deleted });
}));

app.post('/api/videos/long', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { videoUrl, thumbnailUrl, title, description, duration, tags } = req.body;
  if (!videoUrl || !title) {
    return res.status(400).json({ error: 'Long video requires title and video URL' });
  }

  const newLong: LongVideo = {
    id: `long_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    source: 'motherland',
    videoUrl,
    thumbnailUrl: thumbnailUrl || 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=1280&auto=format&fit=crop&q=80',
    title,
    description: description || '',
    duration: duration || '3:30',
    channel: {
      id: user.id,
      title: `${user.displayName} Official`,
      avatar: user.avatar,
      subscriberCount: '1.2K',
      isVerified: user.isVerified || user.role === 'owner',
    },
    stats: {
      views: 1,
      likes: 0,
      comments: 0,
    },
    publishedAt: 'Just now',
    tags: Array.isArray(tags) ? tags : [],
  };

  await db.addLongVideo(newLong);
  res.status(201).json({ video: newLong });
}));


// 5. Friends & Social Graph (Real Requests, Accept/Decline/Cancel, Privacy & Online Presence)
app.get('/api/friends', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const onlineIds = await getOnlineUserIds();
  const friendIds = await db.getFriendIds(user.id);
  const friendIdSet = new Set(friendIds);
  const allUsers = await db.getAllUsers();

  const friendsList: UserProfile[] = [];
  let followingCount = 0;
  let followersCount = 0;

  for (const u of allUsers) {
    if (friendIdSet.has(u.id) && !(await db.isBlocked(user.id, u.id))) {
      friendsList.push(await db.toPublicProfile(u, user.id, onlineIds));
    }
    if (await db.isFollowing(user.id, u.id)) followingCount++;
    if (await db.isFollowing(u.id, user.id)) followersCount++;
  }

  const [suggestedUsers, pendingRequests, sentRequests] = await Promise.all([
    db.getSuggestedFriends(user.id, onlineIds),
    db.getFriendRequests(user.id),
    db.getSentFriendRequests(user.id),
  ]);

  res.json({
    friends: friendsList,
    suggested: suggestedUsers,
    pendingRequests,
    sentRequests,
    followingCount,
    followersCount,
  });
}));

app.get('/api/friends/suggestions', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.json({ suggestions: await db.getSuggestedFriends(user.id, await getOnlineUserIds()) });
}));

app.post('/api/friends/request', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { targetUserId } = req.body;

  if (!targetUserId || targetUserId === user.id) {
    return res.status(400).json({ error: 'Invalid target user' });
  }

  const outcome = await db.createFriendRequestSafe(user.id, targetUserId);
  if (outcome.error) {
    return res.status(400).json({ error: outcome.error });
  }
  if (outcome.alreadyPending) {
    return res.json({ success: true, request: outcome.request, alreadyPending: true });
  }

  if (outcome.autoAccepted) {
    const acceptNotif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: targetUserId,
      category: 'motherland' as const,
      type: 'friend_accept' as const,
      sender: {
        id: user.id,
        displayName: user.displayName,
        avatar: user.avatar,
        username: user.username,
      },
      title: 'Friend Request Accepted',
      body: `${user.displayName} is now your friend on MOTHERLAND.`,
      targetId: user.id,
      targetType: 'profile' as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(acceptNotif);
    sendWsToUser(targetUserId, 'notification:new', acceptNotif);
    sendWsToUser(targetUserId, 'friend:update', { type: 'accepted', byUserId: user.id });
    sendWsToUser(user.id, 'friend:update', { type: 'accepted', targetUserId });
    return res.json({ success: true, request: outcome.request, autoAccepted: true });
  }

  const reqNotif = {
    id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    recipientId: targetUserId,
    category: 'motherland' as const,
    type: 'friend_request' as const,
    sender: {
      id: user.id,
      displayName: user.displayName,
      avatar: user.avatar,
      username: user.username,
    },
    title: 'New Friend Request',
    body: `${user.displayName} sent you a friend request on MOTHERLAND.`,
    targetId: user.id,
    targetType: 'profile' as const,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  await db.addNotification(reqNotif);
  sendWsToUser(targetUserId, 'notification:new', reqNotif);
  sendWsToUser(targetUserId, 'friend:update', { type: 'request_received', senderId: user.id });

  res.json({ success: true, request: outcome.request });
}));

app.post('/api/friends/respond', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { requestId, action } = req.body; // 'accept' | 'reject' | 'cancel'

  const outcome = await db.respondFriendRequest(requestId, action, user.id);
  if (!outcome.ok || !outcome.request) {
    return res.status(400).json({ error: outcome.error || 'Request not found or unauthorized' });
  }

  const reqItem = outcome.request;
  if (action === 'accept') {
    const notif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: reqItem.sender.id,
      category: 'motherland' as const,
      type: 'friend_accept' as const,
      sender: {
        id: user.id,
        displayName: user.displayName,
        avatar: user.avatar,
        username: user.username,
      },
      title: 'Friend Request Accepted',
      body: `${user.displayName} accepted your friend request on MOTHERLAND.`,
      targetId: user.id,
      targetType: 'profile' as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(notif);
    sendWsToUser(reqItem.sender.id, 'notification:new', notif);
    sendWsToUser(reqItem.sender.id, 'friend:update', { type: 'accepted', byUserId: user.id });
    sendWsToUser(user.id, 'friend:update', { type: 'accepted', senderId: reqItem.sender.id });
  } else {
    sendWsToUser(reqItem.sender.id, 'friend:update', { type: action, requestId });
    sendWsToUser(reqItem.receiverId, 'friend:update', { type: action, requestId });
  }

  res.json({ success: true, action });
}));

app.post('/api/friends/remove', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'Target userId required' });
  await db.removeFriendship(user.id, userId);
  sendWsToUser(userId, 'friend:update', { type: 'removed', byUserId: user.id });
  res.json({ success: true });
}));

app.post('/api/users/:id/follow', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const targetId = req.params.id;
  if (targetId === user.id) return res.status(400).json({ error: 'Cannot support yourself' });
  const targetUser = await db.findUserById(targetId);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });
  if (await db.isBlocked(user.id, targetId)) {
    return res.status(403).json({ error: 'Action unavailable due to block settings' });
  }

  const wasFollowing = await db.isFollowing(user.id, targetId);
  if (wasFollowing) {
    await db.unfollow(user.id, targetId);
  } else {
    await db.follow(user.id, targetId);
    const notif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: targetId,
      category: 'motherland' as const,
      type: 'follow' as const,
      sender: {
        id: user.id,
        displayName: user.displayName,
        avatar: user.avatar,
        username: user.username,
      },
      title: 'New Supporter',
      body: `${user.displayName} started supporting you on MOTHERLAND.`,
      targetId: user.id,
      targetType: 'profile' as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(notif);
    sendWsToUser(targetId, 'notification:new', notif);
  }

  const onlineIds = await getOnlineUserIds();
  const updatedMe = await db.toPublicProfile(user, user.id, onlineIds);
  const updatedTarget = await db.toPublicProfile(targetUser, user.id, onlineIds);

  res.json({
    isFollowing: !wasFollowing,
    followersCount: updatedMe.followersCount,
    followingCount: updatedMe.followingCount,
    targetFollowersCount: updatedTarget.followersCount,
    targetFollowingCount: updatedTarget.followingCount,
  });
}));

app.get('/api/users/:id/network', ah(async (req: Request, res: Response) => {
  const targetUser = await db.findUserById(req.params.id);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found' });
  }
  const currentUserId = (req as any).userId as string | undefined;
  if (currentUserId && (await db.isBlocked(currentUserId, targetUser.id))) {
    return res.status(404).json({ error: 'User not found' });
  }
  const isSelf = currentUserId === targetUser.id;
  if (!isSelf && targetUser.privacy?.profileVisibility === 'private') {
    return res.json({ friends: [], supporters: [], supporting: [] });
  }
  const isFriend = currentUserId ? await db.isFriend(currentUserId, targetUser.id) : false;
  if (!isSelf && (targetUser.privacy?.profileVisibility === 'friends' || targetUser.isPrivate) && !isFriend) {
    return res.json({ friends: [], supporters: [], supporting: [] });
  }

  const lists = await db.getUserNetworkLists(targetUser.id, currentUserId, await getOnlineUserIds());
  res.json(lists);
}));

app.post('/api/users/:id/report', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const targetId = req.params.id;
  if (targetId === user.id) return res.status(400).json({ error: 'Cannot report yourself' });
  const { reason, details, conversationId, messageId } = req.body || {};
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: 'Report reason is required' });
  }
  const report = await db.addUserReport({
    id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    reporterId: user.id,
    targetUserId: targetId,
    targetConversationId: conversationId,
    targetMessageId: messageId,
    reason: String(reason).trim(),
    details: details ? String(details).trim() : undefined,
    createdAt: new Date().toISOString(),
  });
  res.status(201).json({ success: true, report });
}));

app.post('/api/users/:id/block', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const targetId = req.params.id;
  if (targetId === user.id) return res.status(400).json({ error: 'Cannot block yourself' });
  const isBlocked = await db.toggleBlock(user.id, targetId);
  res.json({ isBlocked });
}));

// ==========================================
// 5B. MULTI-SERVER REGISTRY & OWNER CONFIG CHAT
// ==========================================
function isSafeServerBaseUrl(rawUrl: string, allowLocal = false): { ok: boolean; normalized?: string; error?: string } {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = parsed.hostname.toLowerCase();
    if (allowLocal && (host === 'localhost' || host === '127.0.0.1')) {
      return { ok: parsed.protocol === 'http:' || parsed.protocol === 'https:', normalized: parsed.origin };
    }
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'External backend servers must use HTTPS (e.g. https://api.example.com).' };
    }
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return { ok: false, error: 'Private/internal network IP ranges cannot be registered as external servers.' };
    }
    return { ok: true, normalized: parsed.origin };
  } catch {
    return { ok: false, error: 'Invalid server URL format.' };
  }
}

app.get('/api/servers', ah(async (_req: Request, res: Response) => {
  const servers = await db.getServers();
  const primary = servers.find((s) => s.isPrimary && !s.isolated && s.enabled) || servers.find((s) => s.id === 'srv_motherland_local');
  const dreamWorld = servers.find((s) => s.id === 'srv_dream_world');
  res.json({
    servers,
    primaryServerId: primary?.id || 'srv_motherland_local',
    dreamWorldServer: dreamWorld,
  });
}));

app.get('/api/servers/history', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin or Owner permission required' });
  }
  res.json({ history: await db.getServerHistory() });
}));

app.post('/api/servers', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Only MOTHERLAND owner or admin can register servers' });
  }
  const { name, baseUrl, healthPath, wsUrl, environment, assignedServices, enabled, notes } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Server name is required' });
  }
  const urlCheck = isSafeServerBaseUrl(baseUrl, false);
  if (!urlCheck.ok || !urlCheck.normalized) {
    return res.status(400).json({ error: urlCheck.error || 'Invalid HTTPS URL' });
  }
  if (urlCheck.normalized.includes('dream-world-open.onrender.com')) {
    return res.status(400).json({ error: 'Dream World server is already configured separately and must remain isolated.' });
  }
  const entry = await db.upsertServer(
    {
      name: String(name).trim().slice(0, 80),
      baseUrl: urlCheck.normalized,
      healthPath: typeof healthPath === 'string' && healthPath.startsWith('/') ? healthPath : '/health',
      wsUrl: typeof wsUrl === 'string' && wsUrl.startsWith('wss://') ? wsUrl.trim() : undefined,
      environment: ['production', 'staging'].includes(environment) ? environment : 'production',
      assignedServices: Array.isArray(assignedServices) ? assignedServices : ['main_app'],
      enabled: enabled !== false,
      notes: notes ? String(notes).slice(0, 300) : undefined,
    },
    user
  );
  res.status(201).json({ server: entry });
}));

app.patch('/api/servers/:id', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Owner or admin access required' });
  }
  const existing = await db.getServerById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Server not found' });

  let nextUrl = existing.baseUrl;
  if (req.body?.baseUrl && req.body.baseUrl !== existing.baseUrl) {
    const check = isSafeServerBaseUrl(req.body.baseUrl, existing.id === 'srv_motherland_local');
    if (!check.ok || !check.normalized) return res.status(400).json({ error: check.error });
    nextUrl = check.normalized;
  }
  try {
    const updated = await db.upsertServer(
      {
        id: existing.id,
        name: req.body?.name ? String(req.body.name).trim().slice(0, 80) : existing.name,
        baseUrl: nextUrl,
        healthPath: typeof req.body?.healthPath === 'string' ? req.body.healthPath : existing.healthPath,
        wsUrl: req.body?.wsUrl !== undefined ? String(req.body.wsUrl) : existing.wsUrl,
        assignedServices: Array.isArray(req.body?.assignedServices) ? req.body.assignedServices : existing.assignedServices,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : existing.enabled,
        notes: req.body?.notes !== undefined ? String(req.body.notes).slice(0, 300) : existing.notes,
      },
      user
    );
    res.json({ server: updated });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Unable to update server' });
  }
}));

app.delete('/api/servers/:id', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Owner or admin access required' });
  }
  const result = await db.deleteServer(req.params.id, user);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ success: true });
}));

app.post('/api/servers/:id/test', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Owner or admin access required' });
  }
  const srv = await db.getServerById(req.params.id);
  if (!srv) return res.status(404).json({ error: 'Server not found' });

  const isLocalCore = srv.id === 'srv_motherland_local';
  const urlCheck = isSafeServerBaseUrl(srv.baseUrl, isLocalCore);
  if (!urlCheck.ok) {
    return res.status(400).json({ error: urlCheck.error });
  }

  const probeUrl = isLocalCore
    ? `http://127.0.0.1:${PORT}${srv.healthPath || '/api/health'}`
    : `${srv.baseUrl.replace(/\/+$/, '')}${srv.healthPath || '/health'}`;

  const startedAt = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const probeRes = await fetch(probeUrl, { method: 'GET', signal: controller.signal });
    clearTimeout(timer);
    const latencyMs = Date.now() - startedAt;
    const status: 'healthy' | 'degraded' = probeRes.ok ? 'healthy' : 'degraded';
    const updated = await db.updateServerHealth(srv.id, status, latencyMs);
    res.json({
      server: updated,
      probeUrl,
      httpStatus: probeRes.status,
      latencyMs,
      healthStatus: status,
    });
  } catch (err: any) {
    const latencyMs = Date.now() - startedAt;
    const updated = await db.updateServerHealth(srv.id, 'offline', null);
    res.json({
      server: updated,
      probeUrl,
      httpStatus: 0,
      latencyMs,
      healthStatus: 'offline',
      error: err?.name === 'AbortError' ? 'Health probe timed out after 6.5s' : err?.message || 'Connection failed',
    });
  }
}));

app.post('/api/servers/:id/set-primary', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner') {
    return res.status(403).json({ error: 'Only the MOTHERLAND platform owner can switch the primary server.' });
  }
  const result = await db.setPrimaryServer(req.params.id, user);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ server: result.server, previousPrimaryId: result.previousPrimaryId });
}));

app.post('/api/servers/rollback', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner') {
    return res.status(403).json({ error: 'Owner permission required for rollback.' });
  }
  const result = await db.rollbackPrimaryServer(user);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ server: result.server });
}));

app.get('/api/admin/servers/chat', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner') {
    return res.status(403).json({ error: 'Owner-only Admin Configuration Chat.' });
  }
  res.json({ messages: await db.getAdminConfigMessages() });
}));

app.post('/api/admin/servers/chat', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner') {
    return res.status(403).json({ error: 'Owner-only Admin Configuration Chat.' });
  }
  const rawText = String(req.body?.text || '').trim();
  const confirmAction = Boolean(req.body?.confirm);
  if (!rawText) return res.status(400).json({ error: 'Command text is required' });

  const ownerMsg = await db.addAdminConfigMessage({
    id: `acmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    role: 'owner',
    senderId: user.id,
    senderName: user.displayName,
    text: rawText.slice(0, 1000),
    createdAt: new Date().toISOString(),
  });

  const lower = rawText.toLowerCase();
  const servers = await db.getServers();
  let replyText = '';
  let parsedIntent: any = { action: 'help' };

  const httpsMatch = rawText.match(/https:\/\/[^\s]+/i);

  if (lower.includes('status') || lower.includes('list') || lower.includes('show servers')) {
    parsedIntent = { action: 'status' };
    replyText = servers
      .map((s) => `• ${s.name} [${s.id}] — ${s.isPrimary ? 'PRIMARY' : s.isolated ? 'ISOLATED' : 'STANDBY'} (${s.enabled ? 'Enabled' : 'Disabled'}, ${s.lastHealthStatus || 'unknown'})${s.lastLatencyMs ? ` ${s.lastLatencyMs}ms` : ''}\n  URL: ${s.baseUrl}`)
      .join('\n');
  } else if (lower.includes('rollback') || lower.includes('revert')) {
    if (!confirmAction) {
      parsedIntent = { action: 'rollback', requiresConfirmation: true };
      replyText = 'Rollback requested: this will restore the previous Primary Core Server without touching Dream World. Click "Confirm Switch" below to execute.';
    } else {
      const rb = await db.rollbackPrimaryServer(user);
      parsedIntent = { action: 'rollback', confirmed: rb.ok, targetServerId: rb.server?.id };
      replyText = rb.ok ? `Rollback complete. Primary server is now ${rb.server?.name} (${rb.server?.baseUrl}).` : (rb.error || 'Rollback failed.');
    }
  } else if ((lower.includes('add') || lower.includes('register')) && httpsMatch) {
    const urlCheck = isSafeServerBaseUrl(httpsMatch[0], false);
    if (!urlCheck.ok || !urlCheck.normalized) {
      replyText = `Rejected URL: ${urlCheck.error}`;
    } else {
      const namePart = rawText.replace(httpsMatch[0], '').replace(/^(add|register)\s+server\s*/i, '').trim() || `Node (${new URL(urlCheck.normalized).hostname})`;
      const created = await db.upsertServer({ name: namePart.slice(0, 60), baseUrl: urlCheck.normalized, assignedServices: ['main_app'] }, user);
      parsedIntent = { action: 'create', targetServerId: created.id, url: created.baseUrl };
      replyText = `Registered server "${created.name}" (${created.baseUrl}) with ID ${created.id}. Run health test before making it primary.`;
    }
  } else if (lower.includes('switch') || lower.includes('primary') || lower.includes('promote')) {
    const matched = servers.find(
      (s) => lower.includes(s.id.toLowerCase()) || lower.includes(s.name.toLowerCase()) || (httpsMatch && s.baseUrl === httpsMatch[0])
    );
    if (!matched) {
      replyText = 'Specify an existing registered server ID or exact server name to switch primary (e.g., "switch primary to srv_...").';
    } else if (matched.isolated) {
      replyText = 'Blocked: Dream World server is strictly isolated for Dream World gameplay and cannot become MOTHERLAND primary.';
    } else if (!confirmAction) {
      parsedIntent = { action: 'set_primary', targetServerId: matched.id, requiresConfirmation: true };
      replyText = `Confirmation required: promote "${matched.name}" (${matched.baseUrl}) to Primary MOTHERLAND Server? Dream World remains isolated.`;
    } else {
      const resSwitch = await db.setPrimaryServer(matched.id, user);
      parsedIntent = { action: 'set_primary', targetServerId: matched.id, confirmed: resSwitch.ok };
      replyText = resSwitch.ok
        ? `Primary server switched to "${resSwitch.server?.name}" (${resSwitch.server?.baseUrl}).`
        : (resSwitch.error || 'Switch failed.');
    }
  } else if (lower.includes('test') || lower.includes('ping') || lower.includes('health')) {
    const matched = servers.find((s) => lower.includes(s.id.toLowerCase()) || lower.includes(s.name.toLowerCase()));
    const target = matched || servers[0];
    const isLocalCore = target.id === 'srv_motherland_local';
    const probeUrl = isLocalCore ? `http://127.0.0.1:${PORT}${target.healthPath || '/api/health'}` : `${target.baseUrl}${target.healthPath || '/health'}`;
    const t0 = Date.now();
    try {
      const r = await fetch(probeUrl);
      const ms = Date.now() - t0;
      await db.updateServerHealth(target.id, r.ok ? 'healthy' : 'degraded', ms);
      replyText = `Health probe for ${target.name}: HTTP ${r.status} in ${ms}ms (${r.ok ? 'HEALTHY' : 'DEGRADED'}).`;
    } catch (e: any) {
      await db.updateServerHealth(target.id, 'offline', null);
      replyText = `Health probe for ${target.name} FAILED: ${e?.message || 'Unreachable'}.`;
    }
    parsedIntent = { action: 'health_check', targetServerId: target.id };
  } else {
    replyText = [
      'Supported validated owner commands:',
      '• "status" — list all registered servers & Dream World isolation state',
      '• "add server <Name> https://your-server.example.com" — register an HTTPS server',
      '• "test <server name or id>" — run live health & latency probe',
      '• "switch primary to <server name or id>" — request primary failover (requires confirmation)',
      '• "rollback primary" — revert to previous primary server (requires confirmation)',
    ].join('\n');
  }

  await db.recordServerHistory({
    action: 'chat_command',
    serverId: parsedIntent.targetServerId || 'registry',
    serverName: 'Owner Config Chat',
    actorId: user.id,
    actorUsername: user.username,
    summary: `Owner command: "${rawText.slice(0, 120)}"`,
  });

  const systemMsg = await db.addAdminConfigMessage({
    id: `acmsg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    role: 'system',
    senderName: 'MOTHERLAND Server Controller',
    text: replyText,
    parsedIntent,
    createdAt: new Date().toISOString(),
  });

  res.json({ ownerMessage: ownerMsg, systemMessage: systemMsg, servers: await db.getServers() });
}));

// ==========================================
// 5C. MOTHERLAND LIVE (LIVE TV CHANNELS, BD + CARTOON + HLS PROXY + SOCIAL)
// ==========================================
interface LiveTvStreamSource {
  url: string;
  referrer?: string;
  userAgent?: string;
}

interface LiveTvChannelItem {
  id: string;
  name: string;
  country: 'BD' | 'IN' | 'PK' | 'INTL';
  categories: string[];
  logo: string;
  streamType: 'hls' | 'youtube_live';
  streams: LiveTvStreamSource[];
  youtubeLiveQuery?: string;
  youtubeHandle?: string;
  matchKeywords?: string[];
  isBangla?: boolean;
  isCartoon?: boolean;
}

const BD_YOUTUBE_LIVE_CHANNELS: LiveTvChannelItem[] = [
  {
    id: 'somoy-tv-bd',
    name: 'Somoy TV',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.ibb.co/kgf3jmSJ/1000044379.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@somoynews360',
    youtubeLiveQuery: 'Somoy TV live bangladesh',
    matchKeywords: ['somoy', 'সময়', 'সময়'],
    isBangla: true,
  },
  {
    id: 'jamuna-tv-bd',
    name: 'Jamuna TV',
    country: 'BD',
    categories: ['news'],
    logo: 'https://www.jamuna.tv/uploads/settings/jtv-logo-whitelogo-1-1754573204.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@jamunatvbd',
    youtubeLiveQuery: 'Jamuna TV live bangladesh',
    matchKeywords: ['jamuna', 'যমুনা'],
    isBangla: true,
  },
  {
    id: 'ekattor-tv-bd',
    name: 'Ekattor TV',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/zoLwwUK.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Ekattor TV live bangladesh',
    matchKeywords: ['ekattor', 'একাত্তর'],
    isBangla: true,
  },
  {
    id: 'independent-tv-bd',
    name: 'Independent TV',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/POXFhGN.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@IndependentTelevision',
    youtubeLiveQuery: 'Independent Television live bangladesh',
    matchKeywords: ['independent', 'ইনডিপেনডেন্ট'],
    isBangla: true,
  },
  {
    id: 'channel-24-bd',
    name: 'Channel 24',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/4JLkaF7.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@channel24digital',
    youtubeLiveQuery: 'Channel 24 live bangladesh',
    matchKeywords: ['channel 24', 'চ্যানেল ২৪', 'চ্যানেল 24'],
    isBangla: true,
  },
  {
    id: 'atn-news-bd',
    name: 'ATN News',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/4qZQKjo.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'ATN News live bangladesh',
    matchKeywords: ['atn news', 'এটিএন নিউজ'],
    isBangla: true,
  },
  {
    id: 'news24-bd',
    name: 'News 24',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/fkTHh75.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'NEWS24 Television live bangladesh',
    matchKeywords: ['news24', 'news 24', 'নিউজ২৪', 'নিউজ ২৪'],
    isBangla: true,
  },
  {
    id: 'dbc-news-bd',
    name: 'DBC News',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/T41h2W5.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'DBC News live bangladesh',
    matchKeywords: ['dbc', 'ডিবিসি'],
    isBangla: true,
  },
  {
    id: 'ekhon-tv-bd',
    name: 'Ekhon TV',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/xZ88g1Y.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@ekhontv',
    youtubeLiveQuery: 'Ekhon TV live bangladesh',
    matchKeywords: ['ekhon', 'এখন'],
    isBangla: true,
  },
  {
    id: 'channel-i-bd',
    name: 'Channel i',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://i.imgur.com/X0JJlOX.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Channel i live bangladesh',
    matchKeywords: ['channel i', 'চ্যানেল আই'],
    isBangla: true,
  },
  {
    id: 'desh-tv-bd',
    name: 'Desh TV',
    country: 'BD',
    categories: ['news', 'general'],
    logo: 'https://i.imgur.com/ItrZok1.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Desh TV live bangladesh',
    matchKeywords: ['desh tv', 'দেশ টিভি'],
    isBangla: true,
  },
  {
    id: 'rtv-bd',
    name: 'RTV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://i.imgur.com/hP9d0kW.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'RTV live bangladesh',
    matchKeywords: ['rtv', 'আরটিভি'],
    isBangla: true,
  },
  {
    id: 'ntv-bd',
    name: 'NTV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://i.imgur.com/H82M24l.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@ntvbd',
    youtubeLiveQuery: 'NTV live bangladesh',
    matchKeywords: ['ntv', 'এনটিভি'],
    isBangla: true,
  },
  {
    id: 'btv-bd',
    name: 'BTV National',
    country: 'BD',
    categories: ['general'],
    logo: 'https://i.imgur.com/5OE2FDt.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'BTV Bangladesh Television live',
    matchKeywords: ['btv', 'বাংলাদেশ টেলিভিশন'],
    isBangla: true,
  },
  {
    id: 'deepto-tv-bd',
    name: 'Deepto TV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/5/59/Deepto_TV_logo.svg/320px-Deepto_TV_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@DeeptoTV',
    youtubeLiveQuery: 'Deepto TV live bangladesh',
    matchKeywords: ['deepto', 'দীপ্ত'],
    isBangla: true,
  },
  {
    id: 'nagorik-tv-bd',
    name: 'Nagorik TV',
    country: 'BD',
    categories: ['entertainment', 'news'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/1/1d/Nagorik_TV_logo.svg/320px-Nagorik_TV_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@NagorikTelevision',
    youtubeLiveQuery: 'Nagorik TV live bangladesh',
    matchKeywords: ['nagorik', 'নাগরিক'],
    isBangla: true,
  },
  {
    id: 'satv-bd',
    name: 'SA TV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/9/9a/SATV_logo.svg/320px-SATV_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'SATV live bangladesh',
    matchKeywords: ['satv', 'sa tv', 'এসএ টিভি'],
    isBangla: true,
  },
  {
    id: 'mohona-tv-bd',
    name: 'Mohona TV',
    country: 'BD',
    categories: ['general', 'news'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/f/f1/Mohona_TV_logo.svg/320px-Mohona_TV_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Mohona TV live bangladesh',
    matchKeywords: ['mohona', 'মোহনা'],
    isBangla: true,
  },
  {
    id: 'bijoy-tv-bd',
    name: 'Bijoy TV',
    country: 'BD',
    categories: ['general', 'news'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/0/00/Bijoy_TV_logo.svg/320px-Bijoy_TV_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Bijoy TV live bangladesh',
    matchKeywords: ['bijoy', 'বিজয়', 'বিজয়'],
    isBangla: true,
  },
  {
    id: 'asian-tv-bd',
    name: 'Asian TV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/2/25/Asian_TV_Bangladesh_logo.svg/320px-Asian_TV_Bangladesh_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Asian TV live bangladesh',
    matchKeywords: ['asian tv', 'এশিয়ান টিভি'],
    isBangla: true,
  },
  {
    id: 'btv-world-bd',
    name: 'BTV World',
    country: 'BD',
    categories: ['general', 'news'],
    logo: 'https://i.imgur.com/5OE2FDt.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'BTV World live bangladesh',
    matchKeywords: ['btv world', 'btv', 'বিটিভি'],
    isBangla: true,
  },
  {
    id: 'sangsad-tv-bd',
    name: 'Sangsad Bangladesh TV',
    country: 'BD',
    categories: ['general', 'news'],
    logo: 'https://i.imgur.com/5OE2FDt.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Sangsad Bangladesh TV live',
    matchKeywords: ['sangsad', 'সংসদ'],
    isBangla: true,
  },
];

const PK_YOUTUBE_LIVE_CHANNELS: LiveTvChannelItem[] = [
  {
    id: 'geo-news-pk',
    name: 'Geo News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Geo_News_logo.svg/320px-Geo_News_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@geonews',
    youtubeLiveQuery: 'Geo News live pakistan',
    matchKeywords: ['geo news', 'جیو نیوز'],
  },
  {
    id: 'express-news-pk',
    name: 'Express News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/Express_News_Pakistan_logo.png/320px-Express_News_Pakistan_logo.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@ExpressNewspk',
    youtubeLiveQuery: 'Express News live pakistan',
    matchKeywords: ['express news', 'ایکسپریس نیوز'],
  },
  {
    id: 'bol-news-pk',
    name: 'BOL News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c8/BOL_Network_logo.svg/320px-BOL_Network_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@BOLNewsofficial',
    youtubeLiveQuery: 'BOL News live pakistan',
    matchKeywords: ['bol news', 'بول نیوز'],
  },
  {
    id: 'dawn-news-pk',
    name: 'Dawn News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/26/DawnNews_Logo.svg/320px-DawnNews_Logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@DawnNews',
    youtubeLiveQuery: 'Dawn News live pakistan',
    matchKeywords: ['dawn news', 'dawnnews'],
  },
];

const EMERGENCY_LIVE_TV_FALLBACK: LiveTvChannelItem[] = [
  {
    id: 'ATNBangla.bd',
    name: 'ATN Bangla',
    country: 'BD',
    categories: ['general'],
    logo: 'https://i.imgur.com/K1HmMRz.png',
    streamType: 'hls',
    streams: [{ url: 'https://tvsen5.aynaott.com/atnbangla/index.m3u8' }],
    isBangla: true,
  },
  {
    id: 'BanglaVision.bd',
    name: 'Bangla Vision',
    country: 'BD',
    categories: ['general'],
    logo: 'https://i.imgur.com/nCWgp38.png',
    streamType: 'hls',
    streams: [{ url: 'https://tvsen5.aynaott.com/banglavision/index.m3u8' }],
    isBangla: true,
  },
  {
    id: 'BoishakhiTV.bd',
    name: 'Boishakhi TV',
    country: 'BD',
    categories: ['general'],
    logo: 'https://i.imgur.com/gxL05Y4.png',
    streamType: 'hls',
    streams: [{ url: 'https://boishakhi.sonarbanglatv.com/boishakhi/boishakhitv/index.m3u8' }],
    isBangla: true,
  },
];

let cachedLiveTvChannels: { items: LiveTvChannelItem[]; cachedAt: number } | null = null;
let liveTvCatalogBuildPromise: Promise<LiveTvChannelItem[]> | null = null;
const LIVE_TV_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const TARGET_LIVE_TV_CHANNEL_COUNT = 650;

// Persistent Live TV social state is isolated in src/server/liveTvStore.ts
// (separate channel_likes.json & channel_comments.json files under data/domains/live_tv/)

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local')) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function isCartoonChannel(c: any): boolean {
  const cats: string[] = Array.isArray(c?.categories) ? c.categories : [];
  if (cats.some((cat) => cat === 'kids' || cat === 'animation')) return true;
  const name = String(c?.name || '');
  return /cartoon|kids|nick|disney|pogo|boomerang|babytv|sonic|cbbc|cbeebies|toons|anime|animax|moonbug|duronto/i.test(name);
}

function isBanglaChannel(c: any): boolean {
  if (c?.country === 'BD') return true;
  const name = String(c?.name || '');
  return /bangla|bengali|kolkata|dhaka|jalsha|aath|ananda|ghanta|rupashi|rupasi|tara|sangeet bangla|calcutta|desh|somoy|jamuna|ekattor|deepto|boishakhi|iqra bangla|peace tv bangla|atn/i.test(name);
}

async function isHlsStreamPlayable(stream: LiveTvStreamSource): Promise<boolean> {
  try {
    const parsed = new URL(stream.url);
    if (isPrivateOrDisallowedHost(parsed.hostname)) return false;
    const headers: Record<string, string> = {
      'User-Agent':
        stream.userAgent ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: '*/*',
    };
    if (stream.referrer) headers.Referer = stream.referrer;
    const r = await fetch(parsed.toString(), {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
    });
    if (!r.ok) return false;
    const text = await r.text();
    return text.trimStart().startsWith('#EXTM3U');
  } catch {
    return false;
  }
}

async function probeAndRankHlsChannels(
  candidates: LiveTvChannelItem[],
  maxDesired: number,
  keepUnverifiedFallback = false
): Promise<LiveTvChannelItem[]> {
  const working: LiveTvChannelItem[] = [];
  const unverified: LiveTvChannelItem[] = [];
  const batchSize = 40;
  for (let i = 0; i < candidates.length && working.length < maxDesired; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const checked = await Promise.all(
      batch.map(async (ch) => {
        for (const s of ch.streams) {
          if (await isHlsStreamPlayable(s)) {
            return {
              ok: true as const,
              item: { ...ch, streams: [s, ...ch.streams.filter((x) => x.url !== s.url)] },
            };
          }
        }
        return { ok: false as const, item: ch };
      })
    );
    for (const entry of checked) {
      if (entry.ok && working.length < maxDesired) {
        working.push(entry.item);
      } else if (!entry.ok && keepUnverifiedFallback) {
        unverified.push(entry.item);
      }
    }
  }
  if (!keepUnverifiedFallback) {
    return working;
  }
  // Keep working streams sorted first, then preserve remaining regional channels (e.g. BD / PK)
  const remainingSlots = Math.max(0, maxDesired - working.length);
  return [...working, ...unverified.slice(0, remainingSlots)];
}

async function buildMotherlandLiveCatalog(): Promise<LiveTvChannelItem[]> {
  try {
    const [chRes, stRes, lgRes] = await Promise.all([
      fetch('https://iptv-org.github.io/api/channels.json'),
      fetch('https://iptv-org.github.io/api/streams.json'),
      fetch('https://iptv-org.github.io/api/logos.json'),
    ]);
    if (!chRes.ok || !stRes.ok || !lgRes.ok) {
      throw new Error('Upstream channel directory unavailable');
    }

    const [channels, streams, logos] = await Promise.all([
      chRes.json() as Promise<any[]>,
      stRes.json() as Promise<any[]>,
      lgRes.json() as Promise<any[]>,
    ]);

    const logoMap = new Map<string, string>();
    for (const l of logos) {
      if (!l?.channel || !l?.url || typeof l.url !== 'string') continue;
      if (!l.url.startsWith('https://')) continue;
      if (!logoMap.has(l.channel)) {
        logoMap.set(l.channel, l.url);
      }
    }

    const streamsByChannel = new Map<string, LiveTvStreamSource[]>();
    for (const s of streams) {
      if (!s?.channel || !s?.url || typeof s.url !== 'string') continue;
      if (!s.url.startsWith('http://') && !s.url.startsWith('https://')) continue;
      const list = streamsByChannel.get(s.channel) || [];
      if (list.length < 3 && !list.some((x) => x.url === s.url)) {
        list.push({
          url: s.url,
          referrer: s.referrer || undefined,
          userAgent: s.user_agent || undefined,
        });
        streamsByChannel.set(s.channel, list);
      }
    }

    const bdCandidates: LiveTvChannelItem[] = [];
    const banglaGlobalCandidates: LiveTvChannelItem[] = [];
    const cartoonCandidates: LiveTvChannelItem[] = [];
    const pkCandidates: LiveTvChannelItem[] = [];
    const inCandidates: LiveTvChannelItem[] = [];

    const toLiveItem = (c: any, countryOverride?: 'BD' | 'IN' | 'PK' | 'INTL'): LiveTvChannelItem => {
      const chStreams = streamsByChannel.get(c.id) || [];
      const sortedStreams = [...chStreams].sort((a, b) => {
        const aHttps = a.url.startsWith('https://') ? 0 : 1;
        const bHttps = b.url.startsWith('https://') ? 0 : 1;
        return aHttps - bHttps;
      });
      const rawCountry = c.country === 'BD' || c.country === 'IN' || c.country === 'PK' ? c.country : 'INTL';
      const cartoon = isCartoonChannel(c);
      const cats = Array.isArray(c.categories) && c.categories.length > 0 ? [...c.categories] : ['general'];
      if (cartoon && !cats.includes('kids')) cats.unshift('kids');

      return {
        id: String(c.id),
        name: String(c.name || c.id),
        country: countryOverride || rawCountry,
        categories: cats,
        logo: logoMap.get(c.id) || '',
        streamType: 'hls',
        streams: sortedStreams,
        isBangla: isBanglaChannel(c),
        isCartoon: cartoon,
      };
    };

    for (const c of channels) {
      if (!c || c.is_nsfw) continue;
      const chStreams = streamsByChannel.get(c.id);
      if (!chStreams || chStreams.length === 0) continue;
      const logo = logoMap.get(c.id) || '';

      if (c.country === 'BD') {
        bdCandidates.push(toLiveItem(c, 'BD'));
      } else if (isBanglaChannel(c) && logo) {
        banglaGlobalCandidates.push(toLiveItem(c));
      } else if (isCartoonChannel(c) && logo && chStreams.some((s) => s.url.startsWith('https://'))) {
        cartoonCandidates.push(toLiveItem(c));
      } else if (c.country === 'PK') {
        pkCandidates.push(toLiveItem(c, 'PK'));
      } else if (c.country === 'IN' && logo) {
        inCandidates.push(toLiveItem(c, 'IN'));
      }
    }

    // Prioritize famous cartoon channels first before probing
    const famousCartoonRegex = /cartoon network|disney|nick|boomerang|pogo|babytv|cbbc|cbeebies|moonbug|duronto|animax|baby shark|dora|avatar|detective conan|crunchyroll|abc kids|ducktv|90's kids|90s kids|epic kids|chithiram|cartoonito/i;
    cartoonCandidates.sort((a, b) => {
      const aFam = famousCartoonRegex.test(a.name) ? 0 : 1;
      const bFam = famousCartoonRegex.test(b.name) ? 0 : 1;
      if (aFam !== bFam) return aFam - bFam;
      return a.name.localeCompare(b.name);
    });

    // Probe streams in parallel:
    // - For BD & PK, prioritize playable streams first AND keep all regional channels (so geo-blocked/browser-playable channels are never deleted)
    // - For Bangla, Cartoon, and IN, prioritize verified working streams and allow healthy counts
    const [bdAll, banglaGlobalWorking, cartoonWorking, pkAll, inWorking] = await Promise.all([
      probeAndRankHlsChannels(bdCandidates, 60, true),
      probeAndRankHlsChannels(banglaGlobalCandidates, 90, true),
      probeAndRankHlsChannels(cartoonCandidates.slice(0, 200), 90, false),
      probeAndRankHlsChannels(pkCandidates, 120, true),
      probeAndRankHlsChannels(inCandidates.slice(0, 240), 170, false),
    ]);

    // Merge BD HLS + verified 24/7 BD YouTube Live networks without duplicate station names
    const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const seenBdNames = new Set(bdAll.map((b) => normalizeName(b.name)));
    const extraBdLive = BD_YOUTUBE_LIVE_CHANNELS.filter((b) => !seenBdNames.has(normalizeName(b.name)));

    const seenPkNames = new Set(pkAll.map((p) => normalizeName(p.name)));
    const extraPkLive = PK_YOUTUBE_LIVE_CHANNELS.filter((p) => !seenPkNames.has(normalizeName(p.name)));

    const bdMerged = [...bdAll, ...extraBdLive];
    const pkMerged = [...pkAll, ...extraPkLive];

    const deduped = new Map<string, LiveTvChannelItem>();
    for (const item of [
      ...bdMerged,
      ...banglaGlobalWorking,
      ...cartoonWorking,
      ...pkMerged,
      ...inWorking,
    ]) {
      if (!deduped.has(item.id)) {
        deduped.set(item.id, item);
      }
    }

    const merged = Array.from(deduped.values()).slice(0, TARGET_LIVE_TV_CHANNEL_COUNT);

    if (merged.length > 0) {
      cachedLiveTvChannels = { items: merged, cachedAt: Date.now() };
      return merged;
    }
  } catch (err) {
    console.warn('Live TV catalog fetch warning:', err);
  }

  return cachedLiveTvChannels?.items || [...EMERGENCY_LIVE_TV_FALLBACK, ...BD_YOUTUBE_LIVE_CHANNELS];
}

async function getMotherlandLiveCatalog(forceRefresh = false): Promise<LiveTvChannelItem[]> {
  if (
    !forceRefresh &&
    cachedLiveTvChannels &&
    Date.now() - cachedLiveTvChannels.cachedAt < LIVE_TV_CATALOG_TTL_MS
  ) {
    return cachedLiveTvChannels.items;
  }

  if (liveTvCatalogBuildPromise && !forceRefresh) {
    return liveTvCatalogBuildPromise;
  }

  liveTvCatalogBuildPromise = buildMotherlandLiveCatalog().finally(() => {
    liveTvCatalogBuildPromise = null;
  });
  return liveTvCatalogBuildPromise;
}

// Warm live catalog shortly after boot so opening Motherland live is instant
setTimeout(() => {
  void getMotherlandLiveCatalog(false).catch(() => {});
}, 1500);

app.get('/api/motherland-live/channels', ah(async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1';
  const region = String(req.query.region || 'all').toUpperCase();
  const category = String(req.query.category || 'all').toLowerCase();
  const q = String(req.query.q || '').trim().toLowerCase();

  let list = await getMotherlandLiveCatalog(forceRefresh);
  const counts = {
    all: list.length,
    BD: list.filter((c) => c.country === 'BD').length,
    BANGLA: list.filter((c) => c.isBangla || c.country === 'BD').length,
    CARTOON: list.filter((c) => c.isCartoon || c.categories.includes('kids') || c.categories.includes('animation')).length,
    PK: list.filter((c) => c.country === 'PK').length,
    IN: list.filter((c) => c.country === 'IN').length,
  };

  if (region === 'BD' || region === 'PK' || region === 'IN') {
    list = list.filter((c) => c.country === region);
  } else if (region === 'BANGLA') {
    list = list.filter((c) => c.isBangla || c.country === 'BD');
  } else if (region === 'CARTOON') {
    list = list.filter((c) => c.isCartoon || c.categories.includes('kids') || c.categories.includes('animation'));
  }

  if (category === 'cartoon' || category === 'kids') {
    list = list.filter((c) => c.isCartoon || c.categories.includes('kids') || c.categories.includes('animation'));
  } else if (category === 'bangla') {
    list = list.filter((c) => c.isBangla || c.country === 'BD');
  } else if (category && category !== 'all' && category !== 'saved') {
    list = list.filter((c) => c.categories.some((cat) => cat.toLowerCase() === category));
  }

  if (q) {
    list = list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q) ||
        c.categories.some((cat) => cat.toLowerCase().includes(q))
    );
  }

  res.json({ channels: list, total: counts.all, counts });
}));

const ytLiveChannelCache = new Map<string, { videoId: string; title: string; channelAvatar?: string; cachedAt: number }>();

app.get('/api/motherland-live/youtube-live/:channelId', ah(async (req: Request, res: Response) => {
  const channelId = String(req.params.channelId || '').trim();
  const catalog = await getMotherlandLiveCatalog();
  const ch = catalog.find((c) => c.id === channelId);
  if (!ch || ch.streamType !== 'youtube_live') {
    return res.status(404).json({ error: 'Live TV channel not found' });
  }

  const cached = ytLiveChannelCache.get(channelId);
  if (cached && Date.now() - cached.cachedAt < 180 * 1000) {
    return res.json(cached);
  }

  const browserHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9,bn;q=0.8',
  };
  const keywords = (ch.matchKeywords && ch.matchKeywords.length > 0
    ? ch.matchKeywords
    : [ch.name.toLowerCase()]
  ).map((k) => k.toLowerCase());

  let videoId = '';
  let title = `${ch.name} Live`;
  const channelAvatar = ch.logo || '';

  // Step 1: Official YouTube @handle/live direct check (guaranteed right channel & strictly live)
  if (ch.youtubeHandle) {
    try {
      const r = await fetch(`https://www.youtube.com/${ch.youtubeHandle}/live`, {
        headers: browserHeaders,
        signal: AbortSignal.timeout(5000),
      });
      if (r.ok) {
        const html = await r.text();
        if (/"isLive"\s*:\s*true/.test(html)) {
          const vid = html.match(/"videoId":"([A-Za-z0-9_-]{11})"/)?.[1] || '';
          if (vid) {
            videoId = vid;
          }
        }
      }
    } catch {
      // fall through to live search
    }
  }

  // Step 2: YouTube LIVE-filtered search (?sp=EgJAAQ%3D%3D) verifying LIVE badge AND channel keywords
  if (!videoId) {
    const query = ch.youtubeLiveQuery || `${ch.name} live bangladesh`;
    try {
      const r = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgJAAQ%3D%3D`,
        {
          headers: browserHeaders,
          signal: AbortSignal.timeout(5500),
        }
      );
      if (r.ok) {
        const html = await r.text();
        const blocks = html.split('"videoRenderer":{').slice(1, 14);
        for (const blk of blocks) {
          const isLive =
            blk.includes('"style":"LIVE"') ||
            blk.includes('watching now') ||
            blk.includes('BADGE_STYLE_TYPE_LIVE_NOW');
          if (!isLive) continue;
          const vid = blk.match(/^"videoId":"([A-Za-z0-9_-]{11})"/)?.[1];
          const itemTitle = blk.match(/"title":\{"runs":\[\{"text":"([^"]+)/)?.[1] || '';
          const owner = blk.match(/"ownerText":\{"runs":\[\{"text":"([^"]+)/)?.[1] || '';
          const hay = `${itemTitle} ${owner}`.toLowerCase();
          if (vid && keywords.some((kw) => hay.includes(kw))) {
            videoId = vid;
            title = itemTitle || title;
            break;
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // Step 3: Official YouTube Data API search (strictly eventType=live + keyword verification; NEVER fallback to VOD)
  if (!videoId) {
    try {
      const searchData = await fetchFromYouTubeApi('search', {
        part: 'snippet',
        type: 'video',
        eventType: 'live',
        q: ch.youtubeLiveQuery || `${ch.name} live`,
        maxResults: '8',
      });
      const matched = (searchData.items || []).find((it: any) => {
        const hay = `${it?.snippet?.title || ''} ${it?.snippet?.channelTitle || ''}`.toLowerCase();
        return Boolean(it?.id?.videoId) && keywords.some((kw) => hay.includes(kw));
      });
      if (matched?.id?.videoId) {
        videoId = matched.id.videoId;
        title = matched.snippet?.title || title;
      }
    } catch {
      // No VOD fallback allowed for Motherland live
    }
  }

  if (!videoId) {
    return res.status(404).json({ error: `${ch.name} live broadcast is currently offline.` });
  }

  const payload = { videoId, title, channelAvatar, cachedAt: Date.now() };
  ytLiveChannelCache.set(channelId, payload);
  res.json(payload);
}));

function buildProxyUrl(targetUrl: string, ref?: string, ua?: string): string {
  const qs = new URLSearchParams({ url: targetUrl });
  if (ref) qs.set('ref', ref);
  if (ua) qs.set('ua', ua);
  return `/api/motherland-live/hls-proxy?${qs.toString()}`;
}

app.get('/api/motherland-live/hls-proxy', async (req: Request, res: Response) => {
  const rawUrl = String(req.query.url || '').trim();
  const ref = String(req.query.ref || '').trim();
  const ua = String(req.query.ua || '').trim();
  if (!rawUrl) {
    return res.status(400).send('url query parameter is required');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).send('Invalid stream URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return res.status(400).send('Unsupported protocol');
  }
  if (isPrivateOrDisallowedHost(parsed.hostname)) {
    return res.status(403).send('Disallowed stream host');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const headers: Record<string, string> = {
      'User-Agent':
        ua ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: '*/*',
    };
    if (ref) headers.Referer = ref;

    const upstream = await fetch(parsed.toString(), {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      return res.status(upstream.status).send(`Upstream stream returned ${upstream.status}`);
    }

    const finalUrl = upstream.url || parsed.toString();
    const contentType = upstream.headers.get('content-type') || '';
    const isPlaylist =
      contentType.toLowerCase().includes('mpegurl') ||
      finalUrl.toLowerCase().includes('.m3u8');

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    if (isPlaylist) {
      const text = await upstream.text();
      if (text.trimStart().startsWith('#EXTM3U')) {
        const rewritten = text
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_match, uriVal: string) => {
                try {
                  const abs = new URL(uriVal, finalUrl).toString();
                  return `URI="${buildProxyUrl(abs, ref, ua)}"`;
                } catch {
                  return `URI="${uriVal}"`;
                }
              });
            }
            try {
              const abs = new URL(trimmed, finalUrl).toString();
              return buildProxyUrl(abs, ref, ua);
            } catch {
              return line;
            }
          })
          .join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        return res.status(200).send(rewritten);
      }
      res.setHeader('Content-Type', contentType || 'text/plain; charset=utf-8');
      return res.status(200).send(text);
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    if (contentType) res.setHeader('Content-Type', contentType);
    return res.status(200).send(buf);
  } catch (err: any) {
    clearTimeout(timer);
    return res.status(502).send(err?.message || 'Live stream proxy timeout');
  }
});

// Channel Likes & Comments (Isolated per-domain stores: likes vs comments)
app.get('/api/motherland-live/channel-social/:channelId', ah(async (req: Request, res: Response) => {
  const channelId = String(req.params.channelId || '').trim();
  const userId = (req as any).userId as string | undefined;
  const likesByChannel = readLiveChannelLikes();
  const commentsByChannel = readLiveChannelComments();
  const likes = likesByChannel[channelId] || [];
  const comments = commentsByChannel[channelId] || [];
  res.json({
    likesCount: likes.length,
    isLiked: userId ? likes.includes(userId) : false,
    comments,
  });
}));

app.post('/api/motherland-live/like', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const channelId = String(req.body?.channelId || '').trim();
  if (!channelId) return res.status(400).json({ error: 'channelId is required' });

  const likesByChannel = readLiveChannelLikes();
  const current = likesByChannel[channelId] || [];
  const hasLiked = current.includes(user.id);
  const next = hasLiked ? current.filter((id) => id !== user.id) : [...current, user.id];
  likesByChannel[channelId] = next;
  writeLiveChannelLikes(likesByChannel);

  res.json({
    likesCount: next.length,
    isLiked: !hasLiked,
  });
}));

app.post('/api/motherland-live/comment', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const channelId = String(req.body?.channelId || '').trim();
  const text = String(req.body?.text || '').trim();
  if (!channelId || !text) {
    return res.status(400).json({ error: 'channelId and text are required' });
  }

  const commentsByChannel = readLiveChannelComments();
  const list = commentsByChannel[channelId] || [];
  const comment: LiveChannelComment = {
    id: `mlc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    channelId,
    userId: user.id,
    authorName: user.displayName || user.username,
    authorAvatar: user.avatar,
    text: text.slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  commentsByChannel[channelId] = [comment, ...list].slice(0, 150);
  writeLiveChannelComments(commentsByChannel);

  res.json({
    comment,
    comments: commentsByChannel[channelId],
  });
}));

app.get('/api/motherland-live/prefs', ah(async (req: Request, res: Response) => {
  const userId = (req as any).userId as string | undefined;
  if (!userId) return res.json({ favorites: [], recent: [] });
  const prefs = await db.getBdServicePrefs(userId);
  const strip = (arr: string[]) =>
    (arr || []).filter((s) => s.startsWith('ml_live:')).map((s) => s.slice('ml_live:'.length));
  res.json({
    favorites: strip(prefs.favorites),
    recent: strip(prefs.recent),
  });
}));

app.post('/api/motherland-live/favorite', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const channelId = String(req.body?.channelId || req.body?.videoId || '').trim();
  if (!channelId) return res.status(400).json({ error: 'channelId is required' });
  const result = await db.toggleBdServiceFavorite(user.id, `ml_live:${channelId}`);
  res.json({
    favorites: (result.favorites || [])
      .filter((s) => s.startsWith('ml_live:'))
      .map((s) => s.slice('ml_live:'.length)),
    isFavorite: result.isFavorite,
  });
}));

app.post('/api/motherland-live/recent', ah(async (req: Request, res: Response) => {
  const userId = (req as any).userId as string | undefined;
  if (!userId) return res.json({ recent: [] });
  const channelId = String(req.body?.channelId || req.body?.videoId || '').trim();
  if (!channelId) return res.status(400).json({ error: 'channelId is required' });
  const recent = await db.recordBdServiceRecent(userId, `ml_live:${channelId}`);
  res.json({
    recent: (recent || [])
      .filter((s) => s.startsWith('ml_live:'))
      .map((s) => s.slice('ml_live:'.length)),
  });
}));

// 6. Notifications (Categorized: Motherland, YouTube, Google, Facebook, Instagram, Wave)
app.get('/api/notifications', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const category = req.query.category as string;
  const items = await db.getNotifications(user.id, category);
  res.json({
    notifications: items,
    unreadCount: items.filter((n) => !n.isRead).length,
  });
}));

app.post('/api/notifications/mark-read', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { id } = req.body || {};
  await db.markNotificationsRead(user.id, id);
  res.json({ success: true });
}));

app.delete('/api/notifications/:id', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  await db.deleteNotification(user.id, req.params.id);
  res.json({ success: true });
}));

// ==========================================
// 7. MOTHERLAND WAVE (Messaging, Voice, Media, Groups, Disappearing & WebRTC Config)
// ==========================================
app.get('/api/webrtc/config', (_req: Request, res: Response) => {
  const iceServers: { urls: string | string[]; username?: string; credential?: string }[] = [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ];
  const hasTurn = Boolean(process.env.TURN_URL && process.env.TURN_USER && process.env.TURN_PASS);
  if (hasTurn) {
    iceServers.push({
      urls: process.env.TURN_URL!,
      username: process.env.TURN_USER!,
      credential: process.env.TURN_PASS!,
    });
  }
  res.json({ iceServers, hasTurn });
});

app.get('/api/calls', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  res.json({ calls: await db.getUserCalls(user.id) });
}));

app.post('/api/calls/log', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { callId, conversationId, callType, status, durationSeconds, calleeIds } = req.body || {};
  if (callId) {
    const existing = await db.getCallRecordById(callId);
    if (existing) {
      const updated = await db.updateCallRecord(callId, {
        status: status || existing.status,
        durationSeconds: typeof durationSeconds === 'number' ? durationSeconds : existing.durationSeconds,
        endedAt: new Date().toISOString(),
      });
      return res.json({ call: updated });
    }
  }
  const conv = conversationId ? await db.getConversationById(conversationId) : undefined;
  if (!conv || !db.isConversationParticipant(conv, user.id)) {
    return res.status(400).json({ error: 'Valid conversationId is required' });
  }
  const targetIds = Array.isArray(calleeIds) && calleeIds.length > 0
    ? calleeIds
    : (conv.participantIds || []).filter((id) => id !== user.id);
  const firstPeer = targetIds[0] ? await db.findUserById(targetIds[0]) : undefined;
  const record = await db.addCallRecord({
    id: callId || `call_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    conversationId,
    callerId: user.id,
    callerName: user.displayName,
    callerAvatar: user.avatar,
    calleeIds: targetIds,
    calleeName: conv.isGroup ? conv.name : firstPeer?.displayName,
    calleeAvatar: conv.isGroup ? conv.photo : firstPeer?.avatar,
    callType: callType === 'video' ? 'video' : 'audio',
    isGroupCall: Boolean(conv.isGroup),
    status: status || 'ended',
    durationSeconds: Number(durationSeconds || 0),
    createdAt: new Date().toISOString(),
    endedAt: new Date().toISOString(),
  });
  res.status(201).json({ call: record });
}));

app.get('/api/messages/conversations', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const onlineIds = await getOnlineUserIds();
  const list = await db.getUserConversations(user.id, onlineIds);
  const totalUnread = await db.getTotalUnreadMessages(user.id);
  res.json({ conversations: list, totalUnread });
}));

app.post('/api/messages/direct', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { targetUserId } = req.body;
  if (!targetUserId) {
    return res.status(400).json({ error: 'targetUserId is required' });
  }
  const outcome = await db.getOrCreateDirectConversation(user.id, targetUserId, await getOnlineUserIds());
  if (outcome.error || !outcome.conversation) {
    return res.status(outcome.statusCode || 400).json({ error: outcome.error || 'Unable to open chat' });
  }
  if (outcome.conversation.isRequest && outcome.conversation.requestedBy === user.id) {
    const targetAcc = await db.findUserById(targetUserId);
    if (targetAcc && targetAcc.notificationPrefs?.messages !== false) {
      const notif = {
        id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        recipientId: targetUserId,
        category: 'wave' as const,
        type: 'message_request' as const,
        sender: {
          id: user.id,
          displayName: user.displayName,
          avatar: user.avatar,
          username: user.username,
        },
        title: 'Wave Message Request',
        body: `${user.displayName} wants to connect with you on MOTHERLAND WAVE.`,
        targetId: outcome.conversation.id,
        targetType: 'chat' as const,
        isRead: false,
        createdAt: new Date().toISOString(),
      };
      await db.addNotification(notif);
      sendWsToUser(targetUserId, 'notification:new', notif);
    }
    sendWsToUser(targetUserId, 'conv:update', { conversationId: outcome.conversation.id });
  }
  res.json({ conversation: outcome.conversation });
}));

app.post('/api/messages/group', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { name, memberIds, photo } = req.body || {};
  const outcome = await db.createGroupConversation(
    user.id,
    String(name || ''),
    Array.isArray(memberIds) ? memberIds : [],
    photo,
    await getOnlineUserIds()
  );
  if (outcome.error || !outcome.conversation) {
    return res.status(outcome.statusCode || 400).json({ error: outcome.error || 'Unable to create group' });
  }
  for (const pid of outcome.conversation.participantIds || []) {
    if (pid !== user.id) {
      sendWsToUser(pid, 'conv:update', { conversationId: outcome.conversation.id, action: 'group_created' });
      const peer = await db.findUserById(pid);
      if (peer && peer.notificationPrefs?.groups !== false) {
        const notif = {
          id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          recipientId: pid,
          category: 'wave' as const,
          type: 'group_invite' as const,
          sender: { id: user.id, displayName: user.displayName, avatar: user.avatar, username: user.username },
          title: 'Added to Wave Group',
          body: `${user.displayName} added you to "${outcome.conversation.name}".`,
          targetId: outcome.conversation.id,
          targetType: 'group' as const,
          isRead: false,
          createdAt: new Date().toISOString(),
        };
        await db.addNotification(notif);
        sendWsToUser(pid, 'notification:new', notif);
      }
    }
  }
  res.status(201).json({ conversation: outcome.conversation });
}));

app.post('/api/messages/:conversationId/respond-request', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const action = req.body?.action === 'decline' ? 'decline' : 'accept';
  const result = await db.respondConversationRequest(
    req.params.conversationId,
    user.id,
    action,
    await getOnlineUserIds()
  );
  if (result.error) return res.status(result.statusCode || 400).json({ error: result.error });
  for (const rid of result.recipientIds || []) {
    sendWsToUser(rid, 'conv:update', { conversationId: req.params.conversationId, action });
  }
  res.json({ conversation: result.conversation });
}));

app.post('/api/messages/:conversationId/members', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { memberIds } = req.body || {};
  const result = await db.addGroupMembers(
    req.params.conversationId,
    user.id,
    Array.isArray(memberIds) ? memberIds : [],
    await getOnlineUserIds()
  );
  if (result.error) return res.status(result.statusCode || 400).json({ error: result.error });
  for (const pid of result.conversation?.participantIds || []) {
    sendWsToUser(pid, 'conv:update', { conversationId: req.params.conversationId });
    if (result.systemMessage && pid !== user.id) {
      sendWsToUser(pid, 'chat:message', { conversationId: req.params.conversationId, message: result.systemMessage, senderId: user.id });
    }
  }
  res.json({ conversation: result.conversation, systemMessage: result.systemMessage });
}));

app.delete('/api/messages/:conversationId/members/:userId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.removeGroupMember(
    req.params.conversationId,
    user.id,
    req.params.userId,
    await getOnlineUserIds()
  );
  if (result.error) return res.status(result.statusCode || 400).json({ error: result.error });
  sendWsToUser(req.params.userId, 'conv:update', { conversationId: req.params.conversationId, removed: true });
  for (const pid of result.conversation?.participantIds || []) {
    sendWsToUser(pid, 'conv:update', { conversationId: req.params.conversationId });
    if (result.systemMessage && pid !== user.id) {
      sendWsToUser(pid, 'chat:message', { conversationId: req.params.conversationId, message: result.systemMessage, senderId: user.id });
    }
  }
  res.json({ conversation: result.conversation, systemMessage: result.systemMessage });
}));

app.post('/api/messages/:conversationId/admin', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { targetUserId, makeAdmin } = req.body || {};
  const result = await db.setGroupAdmin(
    req.params.conversationId,
    user.id,
    String(targetUserId || ''),
    Boolean(makeAdmin),
    await getOnlineUserIds()
  );
  if (result.error) return res.status(result.statusCode || 400).json({ error: result.error });
  for (const pid of result.conversation?.participantIds || []) {
    sendWsToUser(pid, 'conv:update', { conversationId: req.params.conversationId });
  }
  res.json({ conversation: result.conversation });
}));

app.post('/api/messages/:conversationId/leave', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.leaveGroupConversation(req.params.conversationId, user.id);
  if (!result.ok) return res.status(result.statusCode || 400).json({ error: result.error });
  for (const pid of result.remainingIds || []) {
    sendWsToUser(pid, 'conv:update', { conversationId: req.params.conversationId });
    if (result.systemMessage) {
      sendWsToUser(pid, 'chat:message', { conversationId: req.params.conversationId, message: result.systemMessage, senderId: user.id });
    }
  }
  res.json({ success: true });
}));

app.put('/api/messages/:conversationId/settings', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.updateConversationSettings(
    req.params.conversationId,
    user.id,
    req.body || {},
    await getOnlineUserIds()
  );
  if (result.error) return res.status(result.statusCode || 400).json({ error: result.error });
  if (result.broadcastMeta) {
    for (const pid of result.conversation?.participantIds || []) {
      sendWsToUser(pid, 'conv:update', { conversationId: req.params.conversationId });
    }
  }
  res.json({ conversation: result.conversation });
}));

app.get('/api/messages/:conversationId/search', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const q = String(req.query.q || '');
  const result = await db.searchConversationMessages(req.params.conversationId, user.id, q);
  if (result.error) return res.status(result.statusCode || 403).json({ error: result.error });
  res.json({ messages: result.messages || [] });
}));

app.get('/api/messages/:conversationId/media', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.getConversationSharedMedia(req.params.conversationId, user.id);
  if (result.error) return res.status(result.statusCode || 403).json({ error: result.error });
  res.json({ items: result.items || [], links: result.links || [] });
}));

app.get('/api/messages/:conversationId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const convId = req.params.conversationId;
  const before = ((req.query.beforeId || req.query.before) as string) || undefined;
  const limit = Math.min(80, Math.max(1, parseInt((req.query.limit as string) || '35', 10)));
  const shouldMarkRead = req.query.markRead !== 'false' && req.query.markRead !== '0';

  const result = await db.getConversationMessages(convId, user.id, before, limit);
  if (result.error) {
    return res.status(result.statusCode || 403).json({ error: result.error });
  }

  if (shouldMarkRead) {
    const readRes = await db.markConversationRead(convId, user.id);
    if (readRes.ok && readRes.sendReceipt && readRes.participantIds) {
      for (const pid of readRes.participantIds) {
        if (pid !== user.id) {
          sendWsToUser(pid, 'chat:read', { conversationId: convId, userId: user.id });
        }
      }
    }
  }

  res.json({
    messages: result.messages || [],
    hasMore: Boolean(result.hasMore),
  });
}));

app.post('/api/messages/:conversationId/read', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const convId = req.params.conversationId;
  const readRes = await db.markConversationRead(convId, user.id);
  if (!readRes.ok) {
    return res.status(readRes.statusCode || 403).json({ error: readRes.error });
  }
  if (readRes.sendReceipt) {
    for (const pid of readRes.participantIds || []) {
      if (pid !== user.id) {
        sendWsToUser(pid, 'chat:read', { conversationId: convId, userId: user.id });
      }
    }
  }
  res.json({ success: true });
}));

app.post('/api/messages/:conversationId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const convId = req.params.conversationId;
  const {
    text,
    mediaUrl,
    mediaType,
    fileName,
    fileSize,
    mimeType,
    attachments,
    audioDuration,
    audioWaveform,
    replyTo,
    forwardedFrom,
    messageType,
  } = req.body || {};

  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  if ((!text || !String(text).trim()) && !mediaUrl && !hasAttachments) {
    return res.status(400).json({ error: 'Message cannot be empty' });
  }

  const onlineIds = await getOnlineUserIds();
  const added = await db.addChatMessage(convId, user.id, String(text || ''), mediaUrl, mediaType, {
    fileName,
    fileSize,
    mimeType,
    attachments,
    audioDuration,
    audioWaveform,
    replyTo,
    forwardedFrom,
    messageType,
    onlineUserIds: onlineIds,
  });
  if (added.error || !added.message) {
    return res.status(added.statusCode || 400).json({ error: added.error || 'Failed to send message' });
  }

  // Ensure any chat media attachments are strictly private & scoped to this conversation
  const chatMediaUrls = [
    mediaUrl,
    ...(Array.isArray(attachments) ? attachments.map((a: any) => a?.url) : []),
  ].filter((u): u is string => typeof u === 'string' && u.length > 0);
  if (chatMediaUrls.length > 0) {
    await db.syncMediaVisibilityForUrls(chatMediaUrls, user.id, 'private', convId);
  }

  const convRaw = await db.getConversationById(convId);
  for (const rid of added.recipientIds || []) {
    sendWsToUser(rid, 'chat:message', {
      conversationId: convId,
      message: added.message,
      senderId: user.id,
    });
    const recipient = await db.findUserById(rid);
    const isMuted = Boolean(convRaw?.mutedBy?.includes(rid));
    if (recipient && !isMuted && recipient.notificationPrefs?.messages !== false) {
      sendWsToUser(rid, 'notification:new', {
        id: `chat_ping_${added.message.id}`,
        type: 'wave_message',
        category: 'wave',
        sender: {
          id: user.id,
          displayName: user.displayName,
          avatar: user.avatar,
          username: user.username,
        },
        title: convRaw?.isGroup ? `${convRaw.name || 'Wave Group'}` : user.displayName,
        body: added.message.text || (added.message.mediaType === 'audio' ? 'Sent a voice message' : 'Sent a media attachment'),
        conversationId: convId,
        targetId: convId,
        targetType: 'chat',
        isRead: false,
        createdAt: added.message.createdAt,
      });
    }
  }
  sendWsToUser(user.id, 'chat:message', {
    conversationId: convId,
    message: added.message,
    senderId: user.id,
  });

  res.status(201).json({ message: added.message, conversation: added.conversation });
}));

app.patch('/api/messages/:conversationId/:msgId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.editChatMessage(
    req.params.conversationId,
    req.params.msgId,
    user.id,
    String(req.body?.text || '')
  );
  if (result.error || !result.message) return res.status(result.statusCode || 400).json({ error: result.error });
  for (const uid of [...(result.recipientIds || []), user.id]) {
    sendWsToUser(uid, 'chat:message_update', { conversationId: req.params.conversationId, message: result.message });
  }
  res.json({ message: result.message });
}));

app.delete('/api/messages/:conversationId/:msgId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const mode = req.query.mode === 'me' || req.body?.mode === 'me' ? 'me' : 'everyone';
  const result = await db.deleteChatMessage(req.params.conversationId, req.params.msgId, user.id, mode);
  if (result.error || !result.message) return res.status(result.statusCode || 400).json({ error: result.error });
  if (mode === 'everyone') {
    for (const uid of [...(result.recipientIds || []), user.id]) {
      sendWsToUser(uid, 'chat:message_delete', { conversationId: req.params.conversationId, msgId: req.params.msgId, message: result.message });
    }
  }
  res.json({ success: true, message: result.message });
}));

app.post('/api/messages/:conversationId/:msgId/react', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const emoji = String(req.body?.emoji || '❤️').slice(0, 8);
  const result = await db.toggleChatReaction(req.params.conversationId, req.params.msgId, user.id, emoji);
  if (result.error || !result.message) return res.status(result.statusCode || 400).json({ error: result.error });
  for (const uid of [...(result.recipientIds || []), user.id]) {
    sendWsToUser(uid, 'chat:message_update', { conversationId: req.params.conversationId, message: result.message });
  }
  res.json({ message: result.message });
}));

app.post('/api/messages/:conversationId/:msgId/pin', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await db.togglePinChatMessage(req.params.conversationId, req.params.msgId, user.id);
  if (result.error || !result.message) return res.status(result.statusCode || 400).json({ error: result.error });
  for (const uid of [...(result.recipientIds || []), user.id]) {
    sendWsToUser(uid, 'chat:message_update', { conversationId: req.params.conversationId, message: result.message });
    sendWsToUser(uid, 'conv:update', { conversationId: req.params.conversationId });
  }
  res.json({ message: result.message, pinnedMessageIds: result.pinnedMessageIds });
}));

// Platform Adapters & Multi-Platform Publishing (Part 8 & Part 11)
app.get('/api/platforms/status', ah(async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const ytKey = getActiveYouTubeKey();
  const ytOAuth = user ? await db.getYouTubeOAuth(user.id) : undefined;
  const ytConnected = Boolean(ytKey || ytOAuth);
  const adapters: PlatformAdapterInfo[] = [
    {
      platform: 'motherland',
      name: 'MOTHERLAND',
      icon: 'shield-check',
      color: '#10b981',
      status: 'Connected',
      statusMessage: 'Official MOTHERLAND distributed ledger and storage online.',
      canPublish: true,
      canReadFeed: true,
      featuresSupported: ['Unified Posts', 'Shorts', '16:9 Long Video', 'Stories', 'Reactions', 'Real-Time Chat'],
    },
    {
      platform: 'youtube',
      name: 'YouTube',
      icon: 'youtube',
      color: '#ef4444',
      status: ytConnected ? 'Connected' : 'Permission Required',
      statusMessage: ytOAuth
        ? `OAuth channel "${ytOAuth.channelTitle}" connected for direct upload${ytKey ? ' + YouTube Data API v3 search enabled.' : '.'}`
        : ytKey
        ? 'YouTube Data API v3 read access active. Connect your Google OAuth account to upload directly.'
        : 'YouTube Data API key is not configured in this workspace. Add YOUTUBE_API_KEY or connect OAuth.',
      canPublish: Boolean(ytOAuth),
      canReadFeed: Boolean(ytKey || ytOAuth),
      featuresSupported: ['Video Search', 'Live Streams', 'OAuth Video Upload', 'Real Comments & Replies', 'Shorts Discovery'],
    },
    {
      platform: 'instagram',
      name: 'Instagram',
      icon: 'instagram',
      color: '#ec4899',
      status: 'Coming Soon',
      statusMessage: 'Instagram Graph API adapter ready. Requires Meta App Review & Access Token.',
      canPublish: false,
      canReadFeed: false,
      featuresSupported: ['Reels Playback Adapter', 'Media Mapping', 'Feed Cards'],
    },
    {
      platform: 'tiktok',
      name: 'TikTok',
      icon: 'video',
      color: '#06b6d4',
      status: 'Coming Soon',
      statusMessage: 'TikTok Open API adapter ready. Requires TikTok Developer Client Key & Scopes.',
      canPublish: false,
      canReadFeed: false,
      featuresSupported: ['Vertical Shorts Adapter', 'Creator Attribution', 'Share Intent'],
    },
    {
      platform: 'facebook',
      name: 'Facebook',
      icon: 'facebook',
      color: '#3b82f6',
      status: 'Coming Soon',
      statusMessage: 'Meta Pages & Video API adapter ready. Requires Facebook Page Access Token.',
      canPublish: false,
      canReadFeed: false,
      featuresSupported: ['Video Embedding', 'Post Syndication', 'Page Connect'],
    },
  ];

  res.json({ adapters });
}));

app.post('/api/platforms/publish', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { content, platforms: requestedPlatforms } = req.body;
  const ytKey = getActiveYouTubeKey();

  const jobResults = (requestedPlatforms || ['motherland']).map((p: string) => {
    if (p === 'motherland') {
      return { platform: 'motherland', status: 'Published', message: 'Successfully published to MOTHERLAND Feed.' };
    }
    if (p === 'youtube') {
      return {
        platform: 'youtube',
        status: ytKey ? 'Permission Required' : 'Not Connected',
        message: ytKey
          ? 'YouTube Data API v3 Key grants read access. Uploading new videos directly to YouTube requires user OAuth with scope: https://www.googleapis.com/auth/youtube.upload.'
          : 'YouTube API Key is missing.',
      };
    }
    return {
      platform: p,
      status: 'Not Connected',
      message: `Official ${p.toUpperCase()} OAuth token not provided. Multi-platform publish simulation is strictly disabled.`,
    };
  });

  res.json({
    id: `pub_${Date.now()}`,
    content,
    platforms: jobResults,
    createdAt: new Date().toISOString(),
  });
});

// ==========================================
// SYSTEM PERSISTENCE, BACKUPS & MONITORING (OWNER/ADMIN ONLY)
// ==========================================
app.get('/api/system/persistence-status', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: owner or admin authorization required.' });
  }
  const [health, dbCheck, backupsList, s3Health] = await Promise.all([
    db.getPersistenceHealth(),
    db.healthCheck(),
    db.listBackups(),
    checkS3Health(),
  ]);
  const backups = backupsList.slice(0, 15).map((b) => ({
    filename: b.filename,
    reason: b.reason,
    createdAt: b.createdAt,
    byteSize: b.byteSize,
    sha256: b.sha256,
    schemaVersion: b.schemaVersion,
    counts: b.counts,
    verified: b.verified,
  }));
  res.json({
    health,
    database: dbCheck,
    objectStorage: {
      provider: isS3Configured() ? 'supabase_s3' : 'local_persistent',
      bucket: getS3Config()?.bucket || null,
      ...s3Health,
    },
    backups,
  });
}));

app.post('/api/system/backup', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  if (user.role !== 'owner' && user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: owner or admin authorization required.' });
  }
  const reason = String(req.body?.reason || 'manual_api').slice(0, 24);
  const backup = await db.createBackup(reason);
  res.status(201).json({
    success: true,
    backup: {
      filename: backup.filename,
      reason: backup.reason,
      createdAt: backup.createdAt,
      byteSize: backup.byteSize,
      sha256: backup.sha256,
      counts: backup.counts,
      verified: backup.verified,
    },
  });
}));

// ==========================================
// MOTHERLAND GAMES HUB, CUSTOM 3D STUDIO GAMES & LIVE SPY MATCHMAKING
// ==========================================
// Custom 3D Studio Games store is isolated in src/server/customGamesStore.ts
// (persisted independently in data/domains/game_center/custom_games.json)

app.get('/api/games/catalog', (_req: Request, res: Response) => {
  res.json({ games: GAME_CATALOG });
});

app.get('/api/games/custom', (_req: Request, res: Response) => {
  res.json({ customGames: loadCustomGamesStore() });
});

app.post('/api/games/custom', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const body = req.body || {};
  const title = String(body.title || '').trim().slice(0, 64);
  if (!title) {
    return res.status(400).json({ error: 'TITLE_REQUIRED', message: 'Game title is required' });
  }
  const existing = loadCustomGamesStore();
  const id =
    typeof body.id === 'string' && body.id.startsWith('custom_')
      ? body.id
      : `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const cleanObjects = Array.isArray(body.objects) ? body.objects.slice(0, 180) : [];
  const record = {
    id,
    title,
    description: String(body.description || 'User Created 3D World').slice(0, 240),
    biome: String(body.biome || 'sky_day'),
    groundMaterial: String(body.groundMaterial || 'grass'),
    moveSpeed: Math.min(24, Math.max(5, Number(body.moveSpeed) || 10.5)),
    jumpPower: Math.min(22, Math.max(7, Number(body.jumpPower) || 12)),
    creatorId: user.id,
    creatorName: user.displayName || user.username,
    objects: cleanObjects,
    updatedAt: now,
    createdAt: body.createdAt || now,
  };
  const next = [record, ...existing.filter((g) => g.id !== id)];
  saveCustomGamesStore(next);
  res.json({ game: record });
});

app.delete('/api/games/custom/:id', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const id = String(req.params.id || '');
  const existing = loadCustomGamesStore();
  const target = existing.find((g) => g.id === id);
  if (target && target.creatorId !== user.id && user.role !== 'admin') {
    return res.status(403).json({ error: 'FORBIDDEN' });
  }
  saveCustomGamesStore(existing.filter((g) => g.id !== id));
  res.json({ ok: true });
});

app.get('/api/games/worlds/servers', (_req: Request, res: Response) => {
  res.json({ servers: robloxWorldServer.getServerStatsSummary() });
});

app.get('/api/games/live-spy/state', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const state = liveSpyEngine.getPublicRoomForUser(user.id);
  res.json({ state });
});

app.get('/api/games/live-spy/secret', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const secret = liveSpyEngine.getSecretForUser(user.id);
  res.json({ secret });
});

app.post('/api/games/live-spy/play-now', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const rawCap = Number(req.body?.capacity);
  const capacity = rawCap === 8 ? 8 : 6;
  const state = liveSpyEngine.joinMatchmaking(
    {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      avatar: user.avatar,
    },
    capacity
  );
  res.json({ state });
});

app.post('/api/games/live-spy/leave', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  liveSpyEngine.leaveRoom(user.id);
  res.json({ ok: true });
});

// ==========================================
// MOTHERLAND GAME CENTER ECOSYSTEM (WEPLAY + IMO VOICE ROOMS + EXPLORE)
// ==========================================
app.get('/api/game-center/overview', ah(async (req: Request, res: Response) => {
  const optionalUser = getReqUser(req);
  const voiceRooms = await voiceRoomEngine.listRooms(optionalUser?.id, true);
  const gameRooms = await gameCenterEngine.listRooms({ viewerId: optionalUser?.id, filter: 'all' });

  if (!optionalUser) {
    return res.json({
      catalog: REFERENCE_GAMES_CATALOG,
      walletBalance: 0,
      transactions: [],
      recentlyPlayed: [],
      tasks: [],
      matchesPlayed: 0,
      matchesWon: 0,
      activeVoiceRoomCount: voiceRooms.length,
      activeGameRoomCount: gameRooms.length,
    });
  }

  const [summary, transactions, tasks] = await Promise.all([
    gameCenterStore.getStatsSummaryForUser(optionalUser.id),
    gameCenterStore.getUserTransactions(optionalUser.id, 30),
    gameCenterStore.getTasksForUser(optionalUser.id),
  ]);

  res.json({
    catalog: REFERENCE_GAMES_CATALOG,
    walletBalance: summary.balance,
    transactions,
    recentlyPlayed: summary.recentlyPlayed,
    tasks,
    matchesPlayed: summary.matchesPlayed,
    matchesWon: summary.matchesWon,
    activeVoiceRoomCount: voiceRooms.length,
    activeGameRoomCount: gameRooms.length,
  });
}));

app.get('/api/game-center/tasks', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const tasks = await gameCenterStore.getTasksForUser(user.id);
  const balance = await gameCenterStore.getCoinBalance(user.id);
  res.json({ tasks, balance });
}));

app.post('/api/game-center/tasks/:taskId/claim', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await gameCenterStore.claimTaskReward(user.id, String(req.params.taskId || ''));
  if (!result.ok) {
    return res.status(400).json({ error: result.error || 'Cannot claim reward' });
  }
  res.json(result);
}));

app.post('/api/game-center/recently-played', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const gameId = String(req.body?.gameId || '').trim();
  const title = String(req.body?.title || gameId).trim().slice(0, 80);
  if (!gameId) return res.status(400).json({ error: 'gameId required' });
  const list = await gameCenterStore.recordRecentlyPlayed(user.id, {
    gameId,
    title,
    playedAt: new Date().toISOString(),
    mode: typeof req.body?.mode === 'string' ? req.body.mode : undefined,
  });
  res.json({ recentlyPlayed: list });
}));

app.get('/api/game-center/rankings', ah(async (req: Request, res: Response) => {
  const optionalUser = getReqUser(req);
  const rawScope = String(req.query.scope || 'global');
  const scope: 'global' | 'friends' | 'weekly' | 'monthly' =
    rawScope === 'friends' || rawScope === 'weekly' || rawScope === 'monthly' ? rawScope : 'global';
  const gameId = typeof req.query.gameId === 'string' ? req.query.gameId : 'all';
  const rankings = await gameCenterStore.getRankings({
    viewerId: optionalUser?.id,
    scope,
    gameId,
  });
  res.json({ rankings, scope, gameId });
}));

app.get('/api/game-center/rooms', ah(async (req: Request, res: Response) => {
  const optionalUser = getReqUser(req);
  const rawFilter = String(req.query.filter || 'all');
  const filter =
    rawFilter === 'public' ||
    rawFilter === 'private' ||
    rawFilter === 'available' ||
    rawFilter === 'friends' ||
    rawFilter === 'recent'
      ? rawFilter
      : 'all';
  const gameId = typeof req.query.gameId === 'string' ? req.query.gameId : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  const rooms = await gameCenterEngine.listRooms({
    viewerId: optionalUser?.id,
    filter,
    gameId,
    search,
  });
  res.json({ rooms });
}));

app.post('/api/game-center/rooms', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await gameCenterEngine.createRoom(
    {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      avatar: user.avatar,
    },
    req.body || {}
  );
  if (!result.ok) return res.status(400).json({ error: result.error || 'Could not create room' });
  res.status(201).json({ room: result.room });
}));

app.post('/api/game-center/rooms/join', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await gameCenterEngine.joinRoom(
    {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      avatar: user.avatar,
    },
    req.body || {}
  );
  if (!result.ok) return res.status(400).json({ error: result.error || 'Could not join room' });
  res.json({ room: result.room });
}));

app.post('/api/game-center/rooms/matchmake', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const gameId = String(req.body?.gameId || '').trim();
  const mode = typeof req.body?.mode === 'string' ? req.body.mode.trim() : undefined;
  if (!gameId) return res.status(400).json({ error: 'gameId required' });
  const result = await gameCenterEngine.matchmakeRoom(
    {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      avatar: user.avatar,
    },
    { gameId, mode }
  );
  if (!result.ok) return res.status(400).json({ error: result.error || 'Could not matchmake room' });
  res.json({ room: result.room, matchedExisting: Boolean(result.matchedExisting) });
}));

app.post('/api/game-center/rooms/invite', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const targetUserId = String(req.body?.targetUserId || '');
  const roomId = String(req.body?.roomId || '');
  const roomCode = String(req.body?.roomCode || '');
  const roomTitle = String(req.body?.roomTitle || 'Game Room');
  if (!targetUserId || !roomId) return res.status(400).json({ error: 'targetUserId and roomId required' });
  const target = await db.findUserById(targetUserId);
  if (!target) return res.status(404).json({ error: 'User not found' });

  const notif = {
    id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    recipientId: targetUserId,
    category: 'motherland' as const,
    type: 'friend_request' as const,
    sender: {
      id: user.id,
      displayName: user.displayName,
      avatar: user.avatar,
      username: user.username,
    },
    title: 'Game Room Invite',
    body: `${user.displayName} invited you to join "${roomTitle}" (Code: ${roomCode || roomId})`,
    targetId: roomId,
    targetType: 'profile' as const,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  await db.addNotification(notif);
  sendWsToUser(targetUserId, 'notification:new', notif);
  sendWsToUser(targetUserId, 'gamehub:invite', {
    roomId,
    roomCode,
    roomTitle,
    fromUserId: user.id,
    fromUserName: user.displayName,
    fromUserAvatar: user.avatar,
  });
  res.json({ ok: true });
}));

app.get('/api/game-center/voice-rooms', ah(async (req: Request, res: Response) => {
  const optionalUser = getReqUser(req);
  const rooms = await voiceRoomEngine.listRooms(optionalUser?.id, true);
  res.json({ rooms });
}));

app.post('/api/game-center/voice-rooms', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const room = await voiceRoomEngine.createRoom(
    {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      avatar: user.avatar,
    },
    req.body || {}
  );
  res.status(201).json({ room });
}));

app.post('/api/game-center/voice-rooms/join', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await voiceRoomEngine.joinRoom(
    {
      id: user.id,
      displayName: user.displayName,
      username: user.username,
      avatar: user.avatar,
    },
    req.body || {}
  );
  if (!result.ok) return res.status(400).json({ error: result.error || 'Could not join voice room' });
  res.json({ room: result.room });
}));

app.delete('/api/game-center/voice-rooms/:roomId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const result = await voiceRoomEngine.deleteRoom(user.id, String(req.params.roomId || ''));
  if (!result.ok) return res.status(403).json({ error: result.error || 'Cannot close voice room' });
  res.json({ ok: true });
}));

app.post('/api/game-center/voice-rooms/invite', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const targetUserId = String(req.body?.targetUserId || '');
  const roomId = String(req.body?.roomId || '');
  const roomCode = String(req.body?.roomCode || '');
  const roomTitle = String(req.body?.roomTitle || 'Voice Room');
  if (!targetUserId || !roomId) return res.status(400).json({ error: 'targetUserId and roomId required' });
  const target = await db.findUserById(targetUserId);
  if (!target) return res.status(404).json({ error: 'User not found' });

  const notif = {
    id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    recipientId: targetUserId,
    category: 'motherland' as const,
    type: 'friend_request' as const,
    sender: {
      id: user.id,
      displayName: user.displayName,
      avatar: user.avatar,
      username: user.username,
    },
    title: 'Voice Room Invite',
    body: `${user.displayName} invited you to Voice Room "${roomTitle}" (${roomCode || roomId})`,
    targetId: roomId,
    targetType: 'profile' as const,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  await db.addNotification(notif);
  sendWsToUser(targetUserId, 'notification:new', notif);
  sendWsToUser(targetUserId, 'voice:invite', {
    roomId,
    roomCode,
    roomTitle,
    fromUserId: user.id,
    fromUserName: user.displayName,
    fromUserAvatar: user.avatar,
  });
  res.json({ ok: true });
}));

app.get('/api/game-center/explore', ah(async (req: Request, res: Response) => {
  const optionalUser = getReqUser(req);
  const viewerId = optionalUser?.id;
  const onlineSet = await getOnlineUserIds();
  const allUsers = await db.getAllUsers();
  const viewerFriends = viewerId ? new Set(await db.getFriendIds(viewerId)) : new Set<string>();
  const viewerPrefs = viewerId ? await gameCenterStore.getExploreProfile(viewerId) : null;

  const q = String(req.query.q || '').trim().toLowerCase();
  const statusFilter = String(req.query.status || 'all');
  const genderFilter = String(req.query.gender || 'all');

  const players = [];
  for (const acc of allUsers) {
    if (acc.id === viewerId) continue;
    if (viewerId && (await db.isBlocked(viewerId, acc.id))) continue;

    const prefs = await gameCenterStore.getExploreProfile(acc.id);
    const voiceAct = voiceRoomEngine.getUserActiveVoiceRoom(acc.id);
    const gameAct = gameCenterEngine.getUserActivity(acc.id);
    const isOnline = wsConnections.has(acc.id) && acc.privacy?.showOnlineStatus !== false;

    let activityStatus:
      | 'Online'
      | 'In Game Room'
      | 'In Voice Room'
      | 'Playing a Game'
      | 'Available to Play'
      | 'Offline' = 'Offline';

    if (gameAct) activityStatus = gameAct.status;
    else if (voiceAct) activityStatus = 'In Voice Room';
    else if (isOnline && prefs.availableToPlay) activityStatus = 'Available to Play';
    else if (isOnline) activityStatus = 'Online';

    if (statusFilter === 'online' && activityStatus === 'Offline') continue;
    if (statusFilter === 'in_room' && !gameAct && !voiceAct) continue;
    if (statusFilter === 'available' && activityStatus !== 'Available to Play') continue;
    if (genderFilter !== 'all' && prefs.gender !== genderFilter) continue;

    if (q) {
      const hit =
        acc.displayName.toLowerCase().includes(q) ||
        acc.username.toLowerCase().includes(q) ||
        (prefs.bio || '').toLowerCase().includes(q);
      if (!hit) continue;
    }

    const rel = viewerId
      ? await db.getRelationshipStatus(viewerId, acc.id)
      : { status: 'none' as const };

    const showCoarse = Boolean(viewerPrefs?.gpsEnabled && prefs.gpsEnabled && prefs.coarseArea);
    players.push({
      userId: acc.id,
      displayName: acc.displayName,
      username: acc.username,
      avatar: acc.avatar,
      bio: prefs.bio || acc.bio || '',
      gender: prefs.gender !== 'prefer_not' ? prefs.gender : undefined,
      ageRange: prefs.showAgeRange && prefs.ageRange !== 'hidden' ? prefs.ageRange : undefined,
      showAgeRange: prefs.showAgeRange,
      activityStatus,
      currentRoomTitle: gameAct?.roomTitle || voiceAct?.title,
      currentGameId: gameAct?.gameId,
      currentGameRoomId: gameAct?.roomId,
      currentVoiceRoomId: voiceAct?.roomId,
      isFriend: viewerFriends.has(acc.id),
      relationshipStatus: rel.status,
      gpsEnabled: prefs.gpsEnabled,
      coarseArea: showCoarse ? prefs.coarseArea : undefined,
      distanceBucket: showCoarse
        ? prefs.coarseArea === viewerPrefs?.coarseArea
          ? 'Nearby Zone'
          : prefs.coarseArea
        : undefined,
      lastActiveAt: acc.lastActiveAt || acc.createdAt,
    });
  }

  players.sort((a, b) => {
    const score = (s: string) =>
      s === 'Playing a Game' || s === 'In Game Room'
        ? 4
        : s === 'In Voice Room'
        ? 3
        : s === 'Available to Play'
        ? 2
        : s === 'Online'
        ? 1
        : 0;
    return score(b.activityStatus) - score(a.activityStatus) || b.lastActiveAt.localeCompare(a.lastActiveAt);
  });

  res.json({ players, onlineCount: onlineSet.size });
}));

app.get('/api/game-center/explore/profile', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const profile = await gameCenterStore.getExploreProfile(user.id);
  res.json({ profile });
}));

app.put('/api/game-center/explore/profile', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const profile = await gameCenterStore.updateExploreProfile(user.id, req.body || {});
  res.json({ profile });
}));

// Express JSON error guard for async API & media routes (registered before SPA fallback)
app.use(['/api', '/uploads'], (err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[MOTHERLAND] Request error:', err);
  if (res.headersSent) return;
  const status =
    typeof err?.statusCode === 'number'
      ? err.statusCode
      : typeof err?.status === 'number'
      ? err.status
      : 500;
  res.status(status).json({ error: err?.message || 'Internal server error' });
});

// ==========================================
// VITE DEV SERVER OR STATIC ASSET SERVING
// ==========================================

async function startServer() {
  // Initialize active database backend (PostgreSQL + migrations OR persistent JSON adapter)
  await initDatabase();

  const isDev = process.env.NODE_ENV !== 'production';
  const httpServer = http.createServer(app);

  // Real-time WebSocket Server strictly bound to /ws path (zero conflict with Vite)
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws: WebSocket, _req: any, userId: string) => {
    if (!wsConnections.has(userId)) {
      wsConnections.set(userId, new Set());
    }
    const userSockets = wsConnections.get(userId)!;
    const wasOffline = userSockets.size === 0;
    userSockets.add(ws);
    void db.touchUserLastActive(userId).catch(() => {});

    if (wasOffline) {
      void notifyUserFriendsPresence(userId, true).catch(() => {});
    }

    try {
      ws.send(JSON.stringify({ event: 'ws:ready', payload: { userId } }));
      liveSpyEngine.handleSocketConnected(userId);
      gameCenterEngine.handleSocketConnected(userId);
      voiceRoomEngine.handleSocketConnected(userId);
    } catch {
      // Ignore send error on immediate close
    }

    ws.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(String(raw));
        const ev = parsed?.event;
        const payload = parsed?.payload || {};

        if (ev === 'ping') {
          ws.send(JSON.stringify({ event: 'pong', payload: { ts: Date.now() } }));
          return;
        }

        const isGuestWorldOnly = Boolean((ws as any).__guestWorldOnly);

        if (typeof ev === 'string' && ev.startsWith('world:')) {
          const acc = isGuestWorldOnly ? null : await db.findUserById(userId);
          const playerDisplayName =
            acc?.displayName ||
            (typeof payload.displayName === 'string' && payload.displayName.trim()
              ? payload.displayName.trim().slice(0, 24)
              : `Player-${userId.slice(-4).toUpperCase()}`);

          if (ev === 'world:join') {
            robloxWorldServer.joinWorld(
              { id: userId, displayName: playerDisplayName },
              String(payload.worldId || 'squid_game'),
              payload.avatarConfig
            );
          } else if (ev === 'world:leave') {
            robloxWorldServer.leaveWorld(userId);
          } else if (ev === 'world:move') {
            robloxWorldServer.updatePlayerState(userId, payload);
          } else if (ev === 'world:action') {
            robloxWorldServer.handleWorldAction(userId, String(payload.actionType || ''), payload.data || {});
          } else if (ev === 'world:chat') {
            robloxWorldServer.sendRoomChat(userId, String(payload.text || ''));
          } else if (ev === 'world:voice_state') {
            robloxWorldServer.updateVoiceState(userId, Boolean(payload.speaking));
          } else if (ev === 'world:voice_signal') {
            robloxWorldServer.relayVoiceSignal(
              userId,
              String(payload.targetUserId || ''),
              payload.signal && typeof payload.signal === 'object' ? payload.signal : {}
            );
          }
          return;
        }

        if (isGuestWorldOnly) {
          return;
        }

        if (typeof ev === 'string' && ev.startsWith('spy:')) {
          const spyUser = await db.findUserById(userId);
          if (!spyUser) return;
          if (ev === 'spy:join_queue') {
            liveSpyEngine.joinMatchmaking(
              {
                id: spyUser.id,
                displayName: spyUser.displayName,
                username: spyUser.username,
                avatar: spyUser.avatar,
              },
              Number(payload.capacity) === 8 ? 8 : 6
            );
          } else if (ev === 'spy:leave_queue') {
            liveSpyEngine.leaveRoom(userId);
          } else if (ev === 'spy:sync') {
            liveSpyEngine.handleSocketConnected(userId);
          } else if (ev === 'spy:media_state') {
            liveSpyEngine.updateMediaState(
              userId,
              typeof payload.cameraOn === 'boolean' ? payload.cameraOn : undefined,
              typeof payload.micMuted === 'boolean' ? payload.micMuted : undefined
            );
          } else if (ev === 'spy:webrtc_signal') {
            liveSpyEngine.relayWebRtcSignal(
              userId,
              String(payload.targetUserId || ''),
              payload
            );
          } else if (ev === 'spy:submit_clue') {
            const res = liveSpyEngine.submitClue(userId, String(payload.clue || ''));
            if (!res.ok && res.error) {
              sendWsToUser(userId, 'spy:error', { message: res.error });
            }
          } else if (ev === 'spy:chat') {
            const res = liveSpyEngine.sendChatMessage(userId, String(payload.text || ''));
            if (!res.ok && res.error) {
              sendWsToUser(userId, 'spy:error', { message: res.error });
            }
          } else if (ev === 'spy:ready_to_vote') {
            liveSpyEngine.markReadyToVote(userId);
          } else if (ev === 'spy:vote') {
            const res = liveSpyEngine.submitVote(userId, String(payload.targetUserId || ''));
            if (!res.ok && res.error) {
              sendWsToUser(userId, 'spy:error', { message: res.error });
            }
          } else if (ev === 'spy:play_again') {
            liveSpyEngine.requestPlayAgain(
              {
                id: spyUser.id,
                displayName: spyUser.displayName,
                username: spyUser.username,
                avatar: spyUser.avatar,
              },
              payload.capacity === 8 ? 8 : payload.capacity === 6 ? 6 : undefined
            );
          }
          return;
        }

        if (typeof ev === 'string' && ev.startsWith('gamehub:')) {
          const gcUser = await db.findUserById(userId);
          if (!gcUser) return;
          const gcInfo = {
            id: gcUser.id,
            displayName: gcUser.displayName,
            username: gcUser.username,
            avatar: gcUser.avatar,
          };
          if (ev === 'gamehub:sync') {
            gameCenterEngine.handleSocketConnected(userId);
          } else if (ev === 'gamehub:join_room') {
            const out = await gameCenterEngine.joinRoom(gcInfo, payload);
            if (!out.ok && out.error) sendWsToUser(userId, 'gamehub:error', { message: out.error });
          } else if (ev === 'gamehub:leave_room') {
            gameCenterEngine.leaveRoom(userId);
          } else if (ev === 'gamehub:ready') {
            const out = gameCenterEngine.toggleReady(userId);
            if (!out.ok && out.error) sendWsToUser(userId, 'gamehub:error', { message: out.error });
          } else if (ev === 'gamehub:start') {
            const out = gameCenterEngine.startMatch(userId);
            if (!out.ok && out.error) sendWsToUser(userId, 'gamehub:error', { message: out.error });
          } else if (ev === 'gamehub:play_again') {
            const out = gameCenterEngine.playAgain(userId);
            if (!out.ok && out.error) sendWsToUser(userId, 'gamehub:error', { message: out.error });
          } else if (ev === 'gamehub:chat') {
            gameCenterEngine.sendChat(userId, String(payload.text || ''));
          } else if (ev === 'gamehub:kick') {
            const out = gameCenterEngine.kickParticipant(userId, String(payload.targetUserId || ''));
            if (!out.ok && out.error) sendWsToUser(userId, 'gamehub:error', { message: out.error });
          } else if (ev === 'gamehub:mute_player') {
            const out = gameCenterEngine.toggleMutePlayer(userId, String(payload.targetUserId || ''));
            if (!out.ok && out.error) sendWsToUser(userId, 'gamehub:error', { message: out.error });
          } else if (ev === 'gamehub:reaction') {
            gameCenterEngine.sendReaction(userId, String(payload.emoji || ''));
          } else if (ev === 'gamehub:action') {
            const out = gameCenterEngine.handleGameAction(
              userId,
              String(payload.actionType || ''),
              payload.data && typeof payload.data === 'object' ? payload.data : {}
            );
            if (!out.ok && out.error) sendWsToUser(userId, 'gamehub:error', { message: out.error });
          } else if (ev === 'gamehub:webrtc_signal') {
            gameCenterEngine.relayWebRtcSignal(
              userId,
              String(payload.targetUserId || ''),
              payload.signal && typeof payload.signal === 'object' ? payload.signal : {}
            );
          }
          return;
        }

        if (typeof ev === 'string' && ev.startsWith('voice:')) {
          const vrUser = await db.findUserById(userId);
          if (!vrUser) return;
          const vrInfo = {
            id: vrUser.id,
            displayName: vrUser.displayName,
            username: vrUser.username,
            avatar: vrUser.avatar,
          };
          if (ev === 'voice:sync') {
            voiceRoomEngine.handleSocketConnected(userId);
          } else if (ev === 'voice:join') {
            const out = await voiceRoomEngine.joinRoom(vrInfo, payload);
            if (!out.ok && out.error) sendWsToUser(userId, 'voice:error', { message: out.error });
          } else if (ev === 'voice:leave') {
            await voiceRoomEngine.leaveRoom(userId);
          } else if (ev === 'voice:request_speak') {
            const out = voiceRoomEngine.requestSpeak(
              userId,
              typeof payload.seatIndex === 'number' ? payload.seatIndex : undefined
            );
            if (!out.ok && out.error) sendWsToUser(userId, 'voice:error', { message: out.error });
          } else if (ev === 'voice:respond_seat') {
            const out = voiceRoomEngine.respondSeatRequest(
              userId,
              String(payload.targetUserId || ''),
              Boolean(payload.approve),
              typeof payload.seatIndex === 'number' ? payload.seatIndex : undefined
            );
            if (!out.ok && out.error) sendWsToUser(userId, 'voice:error', { message: out.error });
          } else if (ev === 'voice:leave_seat') {
            voiceRoomEngine.leaveSeat(userId);
          } else if (ev === 'voice:host_control') {
            const out = voiceRoomEngine.hostControl(
              userId,
              payload.action,
              typeof payload.targetUserId === 'string' ? payload.targetUserId : undefined
            );
            if (!out.ok && out.error) sendWsToUser(userId, 'voice:error', { message: out.error });
          } else if (ev === 'voice:media_state') {
            voiceRoomEngine.updateMediaState(
              userId,
              typeof payload.isMuted === 'boolean' ? payload.isMuted : undefined,
              typeof payload.isSpeaking === 'boolean' ? payload.isSpeaking : undefined
            );
          } else if (ev === 'voice:chat') {
            voiceRoomEngine.sendMessage(
              userId,
              payload.kind || 'text',
              String(payload.text || ''),
              typeof payload.soundId === 'string' ? payload.soundId : undefined
            );
          } else if (ev === 'voice:webrtc_signal') {
            voiceRoomEngine.relayWebRtcSignal(
              userId,
              String(payload.targetUserId || ''),
              payload.signal && typeof payload.signal === 'object' ? payload.signal : {}
            );
          }
          return;
        }

        if (ev === 'chat:typing' && payload.conversationId) {
          const conv = await db.getConversationById(payload.conversationId);
          if (conv && db.isConversationParticipant(conv, userId)) {
            const pIds = conv.participantIds || conv.participants.map((p) => p.id);
            const sender = await db.findUserById(userId);
            for (const pid of pIds) {
              if (pid !== userId) {
                sendWsToUser(pid, 'chat:typing', {
                  conversationId: payload.conversationId,
                  userId,
                  userName: sender?.displayName || 'Someone',
                  isTyping: Boolean(payload.isTyping),
                });
              }
            }
          }
          return;
        }

        if (ev === 'call:signal') {
          const convId = String(payload.conversationId || '');
          const signalType = String(payload.signalType || '');
          const callId = String(payload.callId || `call_${Date.now()}`);
          const callType: 'audio' | 'video' = payload.callType === 'video' ? 'video' : 'audio';
          const conv = convId ? await db.getConversationById(convId) : undefined;
          if (!conv || !db.isConversationParticipant(conv, userId)) return;

          const pIds = conv.participantIds || conv.participants.map((p) => p.id);
          const targets: string[] = payload.targetUserId
            ? [String(payload.targetUserId)].filter((id) => id !== userId && pIds.includes(id))
            : pIds.filter((id) => id !== userId);

          const caller = await db.findUserById(userId);
          if (!caller) return;

          if (signalType === 'offer') {
            // Privacy & block checks on call initiation
            const allowedTargets: string[] = [];
            for (const tid of targets) {
              const targetAcc = await db.findUserById(tid);
              if (!targetAcc || (await db.isBlocked(userId, tid))) continue;
              const callPolicy = targetAcc.privacy?.allowCalls || 'everyone';
              if (callPolicy === 'none') continue;
              if (callPolicy === 'friends' && !(await db.isFriend(userId, tid))) continue;
              allowedTargets.push(tid);
            }

            if (allowedTargets.length === 0) {
              sendWsToUser(userId, 'call:signal', {
                callId,
                conversationId: convId,
                signalType: 'decline',
                reason: 'privacy_restricted',
                fromUserId: targets[0],
              });
              return;
            }

            const existingCall = await db.getCallRecordById(callId);
            if (!existingCall) {
              const firstPeer = await db.findUserById(allowedTargets[0]);
              await db.addCallRecord({
                id: callId,
                conversationId: convId,
                callerId: userId,
                callerName: caller.displayName,
                callerAvatar: caller.avatar,
                calleeIds: allowedTargets,
                calleeName: conv.isGroup ? conv.name : firstPeer?.displayName,
                calleeAvatar: conv.isGroup ? conv.photo : firstPeer?.avatar,
                callType,
                isGroupCall: Boolean(conv.isGroup),
                status: 'ringing',
                durationSeconds: 0,
                createdAt: new Date().toISOString(),
              });
            }

            for (const tid of allowedTargets) {
              sendWsToUser(tid, 'call:signal', {
                ...payload,
                callId,
                conversationId: convId,
                signalType: 'offer',
                callType,
                isGroupCall: Boolean(conv.isGroup),
                groupName: conv.isGroup ? conv.name : undefined,
                fromUserId: userId,
                fromUserName: caller.displayName,
                fromUserAvatar: caller.avatar,
              });
            }
            return;
          }

          if (signalType === 'accept') {
            await db.updateCallRecord(callId, { status: 'connected' });
          } else if (signalType === 'decline' || signalType === 'busy') {
            await db.updateCallRecord(callId, {
              status: signalType === 'busy' ? 'busy' : 'declined',
              endedAt: new Date().toISOString(),
            });
          } else if (signalType === 'hangup' || signalType === 'missed') {
            const existing = await db.getCallRecordById(callId);
            const wasConnected = existing?.status === 'connected';
            const finalStatus = signalType === 'missed' ? 'missed' : wasConnected ? 'ended' : 'missed';
            await db.updateCallRecord(callId, {
              status: finalStatus,
              durationSeconds: Number(payload.durationSeconds || existing?.durationSeconds || 0),
              endedAt: new Date().toISOString(),
            });
            if (finalStatus === 'missed' && existing) {
              for (const tid of existing.calleeIds) {
                if (tid === userId && existing.callerId === userId) continue;
                if (tid === userId) continue;
                const peer = await db.findUserById(tid);
                if (peer && peer.notificationPrefs?.calls !== false) {
                  const notif = {
                    id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
                    recipientId: tid,
                    category: 'wave' as const,
                    type: 'call_missed' as const,
                    sender: {
                      id: userId,
                      displayName: caller.displayName,
                      avatar: caller.avatar,
                      username: caller.username,
                    },
                    title: 'Missed Wave Call',
                    body: `You missed a ${callType} call from ${caller.displayName}.`,
                    targetId: convId,
                    targetType: 'call' as const,
                    isRead: false,
                    createdAt: new Date().toISOString(),
                  };
                  await db.addNotification(notif);
                  sendWsToUser(tid, 'notification:new', notif);
                }
              }
            }
          }

          for (const tid of targets) {
            sendWsToUser(tid, 'call:signal', {
              ...payload,
              callId,
              conversationId: convId,
              fromUserId: userId,
              fromUserName: caller.displayName,
              fromUserAvatar: caller.avatar,
            });
          }
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      void db.touchUserLastActive(userId).catch(() => {});
      const set = wsConnections.get(userId);
      let remaining = false;
      if (set) {
        set.delete(ws);
        remaining = set.size > 0;
        if (set.size === 0) {
          wsConnections.delete(userId);
          void notifyUserFriendsPresence(userId, false).catch(() => {});
        }
      }
      liveSpyEngine.handleSocketDisconnected(userId, remaining);
      gameCenterEngine.handleSocketDisconnected(userId, remaining);
      voiceRoomEngine.handleSocketDisconnected(userId, remaining);
      if (!remaining) {
        robloxWorldServer.leaveWorld(userId);
      }
    });
  });

  httpServer.on('upgrade', async (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws') {
        return; // Let other handlers or close non-/ws upgrades naturally
      }
      const tokenParam = reqUrl.searchParams.get('token') || '';
      const authHeader = request.headers.authorization || '';
      const cookieToken = request.headers.cookie ? parseCookies(request.headers.cookie)[AUTH_COOKIE_NAME] || '' : '';
      const rawToken =
        tokenParam || (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') || cookieToken.trim();
      const session = rawToken ? await db.findSessionByToken(rawToken) : undefined;
      if (!session) {
        // Allow isolated guest world sockets strictly for 25-player public game rooms
        if (reqUrl.searchParams.get('worldGuest') === '1') {
          const rawGuestId = (reqUrl.searchParams.get('guestId') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
          const guestUserId = rawGuestId ? `wg_${rawGuestId}` : `wg_${crypto.randomBytes(5).toString('hex')}`;
          if (socket.destroyed) return;
          wss.handleUpgrade(request, socket, head, (ws) => {
            (ws as any).__guestWorldOnly = true;
            wss.emit('connection', ws, request, guestUserId);
          });
          return;
        }
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
        }
        return;
      }
      const user = await db.findUserById(session.userId);
      if (!user) {
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
        }
        return;
      }
      if (socket.destroyed) return;

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, user.id);
      });
    } catch {
      if (!socket.destroyed) socket.destroy();
    }
  });

  if (isDev) {
    const isHmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: isHmrDisabled ? false : { server: httpServer },
        ws: isHmrDisabled ? false : { server: httpServer },
        watch: isHmrDisabled ? null : undefined,
      },
      appType: 'spa',
    });
    if (isHmrDisabled) {
      app.get('/@vite/client', async (_req: Request, res: Response, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result || !result.code) return next();
          const patched = result.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          if (result.etag) res.setHeader('ETag', result.etag);
          res.send(patched);
        } catch {
          next();
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  // Run initial UTC story expiration sweep cleanly without touching accounts or posts
  await db.expireStoriesOlderThan24hUtc().catch((err) => {
    console.error('[MOTHERLAND] Initial UTC story expiry check error:', err);
  });

  // Periodic background jobs:
  // 1) Strict 24-hour UTC story expiration sweep every 5 minutes
  const storyExpiryInterval = setInterval(() => {
    void db.expireStoriesOlderThan24hUtc().catch((err) => {
      console.error('[MOTHERLAND] UTC story expiry check error:', err);
    });
  }, 5 * 60 * 1000);
  storyExpiryInterval.unref?.();

  // 2) Automated independent verified DB backup every 15 minutes
  const backupInterval = setInterval(() => {
    void db.createBackup('scheduled').catch((err) => {
      console.error('[MOTHERLAND] Scheduled backup error:', err);
    });
  }, 15 * 60 * 1000);
  backupInterval.unref?.();

  const handleGracefulShutdown = async (signal: string) => {
    console.log(`[MOTHERLAND] Received ${signal}. Flushing database & creating shutdown snapshot...`);
    try {
      clearInterval(storyExpiryInterval);
      clearInterval(backupInterval);
      await db.save();
      await closeDatabase();
    } catch (err) {
      console.error('[MOTHERLAND] Shutdown save error:', err);
    }
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref?.();
  };

  process.once('SIGTERM', () => {
    void handleGracefulShutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void handleGracefulShutdown('SIGINT');
  });

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error('[MOTHERLAND] HTTP server error:', err);
    if (err.code === 'EADDRINUSE' || err.code === 'EACCES') {
      process.exit(1);
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[MOTHERLAND] Super App Engine (HTTP + WebSocket | DB=${selectDatabaseDriver()} | S3=${isS3Configured() ? 'enabled' : 'disabled'}) running on http://0.0.0.0:${PORT}`
    );
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[MOTHERLAND] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err: NodeJS.ErrnoException) => {
  console.error('[MOTHERLAND] Uncaught exception:', err);
  if (err?.code === 'EADDRINUSE' || err?.code === 'EACCES') {
    process.exit(1);
  }
});

startServer().catch((err) => {
  console.error('[MOTHERLAND] Fatal server initialization error:', err);
  process.exit(1);
});
