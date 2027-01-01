import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import http from 'http';
import https from 'https';
import { Readable } from 'node:stream';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { WebSocketServer, WebSocket } from 'ws';
import { EdgeTTS } from 'node-edge-tts';
import { createRequire } from 'module';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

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
  PlatformSource,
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
import { registerSmartClassRoutes } from './src/server/smartClassServer.ts';
import {
  GLOBAL_VIDEO_CATEGORIES,
  CATEGORY_BY_ID,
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
  prewarmOfflinePackCatalog,
  searchHelperBdCatalog,
  resolveSocialMediaVideo,
  proxyHelperBdStream,
  proxyHelperBdImage,
  streamResolvedSocialVideo,
  looksLikeUrl,
  isSafeExternalMediaUrl,
  searchSocialDiscoveryPool,
  searchLiveSocialByQuery,
  searchSocialByPlatform,
  fetchMixedSocialDiscoveryFeed,
  expandMixedSocialDiscoveryPool,
  expandPlatformDiscoveryPool,
  prewarmSocialDiscoveryAtBoot,
  fetchSocialCreatorProfileAndVideos,
  fetchSocialVideoComments,
  findSocialPostById,
  isServerNonPlayableMediaUrl,
  purgeDeadMediaUrlFromSocialCaches,
  isAuthenticSocialPost,
  getSocialPostDurationSeconds,
  resolveSocialCreatorByLink,
  prewarmSocialSliceHeads,
  enrichFbPostsStatsFast,
  type SocialDiscoveryCreator,
} from './src/server/helperBdEngine.ts';
import {
  classifyFeedItemCountryBucket,
  computeCountryAndHubScore,
  distributeFeedByCountryRule,
  formatPhoneWithDialCode,
  getCountryDiasporaQueries,
  getCountryFeedProfile,
  getCountryFeedQuotaProfile,
  getCountryOption,
  getCountryPriorityOrder,
  getCountryTranslationLang,
  getYouTubePopularRegionCode,
  inferCountryFromAudioLanguage,
  normalizeCountryCode,
} from './src/services/countryCatalog.ts';
import { searchGlobalGamesCatalog } from './src/server/gamesDiscoveryEngine.ts';
import {
  getQuranSurahs,
  getQuranSurah,
} from './src/server/quranEngine.ts';
import {
  getBooksCatalog,
  getBookReaderContent,
  getMoviesCatalog,
  getMovieDetailWithEpisodes,
  resolveMovieDirectStream,
  signMovieProxyUrl,
  verifyMovieProxyTarget,
  isSafePublicHttpsUrl,
  type BookCatalogItem,
  type BookCategory,
  type EducationCountry,
  type EducationClassLevel,
  type MovieRegion,
  type MovieGenre,
  type MovieFormatType,
  type MovieHouseMode,
} from './src/server/booksAndMoviesEngine.ts';
import { filterMpegTsAudioTrack } from './src/server/mpegTsAudioFilter.ts';
import {
  initOwnerSecretVault,
  getVaultLockStatus,
  getVaultSecretValue,
  listVaultSecretsMasked,
  revealVaultSecret,
  setVaultSecret,
  deleteVaultSecret,
  type VaultSecretCategory,
} from './src/server/ownerSecretVault.ts';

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
app.disable('x-powered-by');
app.set('trust proxy', 1);

const SENSITIVE_PATH_BLOCK_PATTERNS: RegExp[] = [
  /\/\.(?:env|git|auth_secret|motherland|aws|ssh|htaccess|htpasswd|npmrc|docker)/i,
  /\.(?:lock\.vault|sha256|meta\.json|sqlite|db|bak|pem|key|crt)$/i,
  /^\/(?:data|backups|domains|migrations|scripts|src\/server)\b/i,
  /^\/(?:server\.ts|package(?:-lock)?\.json|tsconfig\.json|bun\.lock|firestore\.rules|firebase-blueprint\.json|security_spec\.md)$/i,
  /^\/(?:wp-admin|wp-login|wp-content|xmlrpc\.php|phpinfo|phpmyadmin|pma|cgi-bin|actuator|swagger|api-docs|server-status)\b/i,
];

const SCANNER_OR_CRAWLER_UA_REGEX =
  /googlebot|bingbot|yandexbot|baiduspider|duckduckbot|slurp|ahrefsbot|semrushbot|mj12bot|dotbot|scrapy|sqlmap|nikto|nmap|nuclei|masscan|gobuster|dirbuster|wpscan|acunetix|nessus|zaproxy/i;

const ACTIVE_ATTACK_TOOL_UA_REGEX =
  /sqlmap|nikto|nmap|nuclei|masscan|gobuster|dirbuster|wpscan|acunetix|nessus|zaproxy/i;

// Global Security Headers, Bot/Scanner Probe Shield & Private File Isolation
app.use((req: Request, res: Response, next: NextFunction) => {
  const reqPath = req.path || '/';
  const decodedPath = (() => {
    try {
      return decodeURIComponent(reqPath);
    } catch {
      return reqPath;
    }
  })();

  if (
    SENSITIVE_PATH_BLOCK_PATTERNS.some((rx) => rx.test(decodedPath) || rx.test(reqPath)) ||
    (decodedPath.toLowerCase().startsWith('/assets/aistudio/') &&
      !/\.(?:png|jpe?g|webp|gif|svg)$/i.test(decodedPath))
  ) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.status(404).json({ error: 'Not found' });
  }

  const ua = String(req.headers['user-agent'] || '');
  if (
    (ACTIVE_ATTACK_TOOL_UA_REGEX.test(ua) && reqPath.startsWith('/api/')) ||
    (SCANNER_OR_CRAWLER_UA_REGEX.test(ua) &&
      /^\/api\/(?:owner|admin|servers|auth\/founder-status|vault)/i.test(decodedPath))
  ) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Origin-Agent-Cluster', '?1');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self)');
  if (reqPath.startsWith('/api/')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet');
  }
  next();
});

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
function createRateLimiter(options: {
  windowMs: number;
  maxAttempts: number;
  keyPrefix: string;
  ignoreBodyIdentifier?: boolean;
}) {
  return (req: Request, res: Response, next: () => void) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const identifier = options.ignoreBodyIdentifier
      ? '_'
      : String(req.body?.identifier || req.body?.email || '').trim().toLowerCase().slice(0, 64);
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
const apiFloodLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 260, keyPrefix: 'api_flood', ignoreBodyIdentifier: true });
const writeMutationLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 110, keyPrefix: 'api_write', ignoreBodyIdentifier: true });

function sanitizeDangerousKeysInPlace(value: unknown, depth = 0): void {
  if (!value || typeof value !== 'object' || depth > 12) return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      sanitizeDangerousKeysInPlace(value[i], depth + 1);
    }
    return;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype' || key.startsWith('$')) {
      delete record[key];
    } else {
      sanitizeDangerousKeysInPlace(record[key], depth + 1);
    }
  }
}

app.use(
  express.json({
    limit: '50mb',
    verify: (req: any, _res, buf) => {
      if (buf && buf.length > 0) {
        req.rawBody = buf;
      }
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Neutralize prototype pollution & operator injection payloads and protect API routes against floods
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  sanitizeDangerousKeysInPlace(req.body);
  sanitizeDangerousKeysInPlace(req.query);

  const reqPath = req.path || '';
  if (
    reqPath === '/health' ||
    reqPath.startsWith('/helper-bd/stream') ||
    reqPath.startsWith('/movies/proxy') ||
    reqPath.startsWith('/media/')
  ) {
    return next();
  }

  return apiFloodLimiter(req, res, () => {
    const method = (req.method || 'GET').toUpperCase();
    if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
      return writeMutationLimiter(req, res, next);
    }
    return next();
  });
});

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

function addTokenVariantsToSet(set: Set<string>, raw: string): void {
  const clean = raw.trim();
  if (!clean) return;
  set.add(clean);
  const norm = normalizeSuppressToken(clean);
  if (norm) set.add(norm);
  const stripped = clean.replace(/^(?:yt_feed_|yt_|tk_|ig_|fb_)/i, '');
  if (stripped) set.add(stripped);
}

function getExcludeSetFromReq(req: Request): Set<string> {
  const set = new Set<string>();
  const raw = [req.query.excludeIds, req.headers['x-exclude-ids']]
    .filter(Boolean)
    .map(String)
    .join(',');
  if (!raw) return set;
  for (const part of raw.split(',')) {
    addTokenVariantsToSet(set, part);
  }
  return set;
}

function getCrossExcludeSetFromReq(req: Request): Set<string> {
  const set = new Set<string>();
  const raw = [req.query.crossExcludeIds, req.headers['x-cross-exclude-ids']]
    .filter(Boolean)
    .map(String)
    .join(',');
  if (!raw) return set;
  for (const part of raw.split(',')) {
    addTokenVariantsToSet(set, part);
  }
  return set;
}

function matchesIdSet(set: Set<string>, id?: string | null, secondaryId?: string | null): boolean {
  if (!set || set.size === 0) return false;
  const checkOne = (raw?: string | null): boolean => {
    const clean = String(raw || '').trim();
    if (!clean) return false;
    if (set.has(clean)) return true;
    const norm = normalizeSuppressToken(clean);
    if (norm && set.has(norm)) return true;
    const stripped = clean.replace(/^(?:yt_feed_|yt_|tk_|ig_|fb_)/i, '');
    return Boolean(stripped && set.has(stripped));
  };
  return checkOne(id) || checkOne(secondaryId);
}

function parseServerDurationSeconds(rawDuration?: string | number | null): number {
  if (typeof rawDuration === 'number') {
    return Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;
  }
  const clean = String(rawDuration || '').trim();
  if (!clean) return 0;
  if (/^\d+$/.test(clean)) return parseInt(clean, 10);
  const parts = clean.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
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

const requireOwner = (req: Request, res: Response): UserAccount | null => {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.role !== 'owner') {
    res.status(403).json({
      error: 'OWNER_ONLY',
      message: 'Access restricted strictly to the verified Founder & Owner account.',
    });
    return null;
  }
  return user;
};

// Dynamic Runtime & Encrypted Vault API Key resolution (never hardcoded in source or exposed to clients)
let runtimeYouTubeApiKey = '';

const getActiveYouTubeKey = (): string => {
  return (
    runtimeYouTubeApiKey ||
    getVaultSecretValue('YOUTUBE_API_KEY') ||
    (process.env.YOUTUBE_API_KEY || '').trim()
  ).trim();
};

const getActiveGeminiKey = (): string => {
  return (
    getVaultSecretValue('GEMINI_API_KEY') ||
    (process.env.GEMINI_API_KEY || '').trim()
  ).trim();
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

let lastGeminiStatus = 'untested';
let geminiPermissionCooldownUntil = 0;
const GEMINI_PERMISSION_COOLDOWN_MS = 10 * 60 * 1000;

function isGeminiAuthOrPermissionError(err: any): boolean {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || err || '');
  return (
    status === 401 ||
    status === 403 ||
    /permission_denied|does not have permission|api_key_invalid|api key expired|unauthorized|forbidden/i.test(msg)
  );
}

// Health & System Information (Sanitized for public; full internals strictly for Owner)
app.get('/api/health', ah(async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const isOwner = user?.role === 'owner';
  const dbHealth = await db.healthCheck();
  const s3Probe = isOwner && req.query.deep === '1' ? await checkS3Health() : null;
  const healthy = dbHealth.ok && (s3Probe ? s3Probe.ok || !s3Probe.configured : true);

  if (!isOwner) {
    return res.status(healthy ? 200 : 503).json({
      status: healthy ? 'healthy' : 'degraded',
      app: 'MOTHERLAND',
      timestamp: new Date().toISOString(),
    });
  }

  const s3Cfg = getS3Config();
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
    vault: getVaultLockStatus(),
    dreamWorldStatus: 'INDEPENDENT (Dream World Render server inspected and verified as separate unlinked service)',
  });
}));

app.get('/api/status', ah(async (req: Request, res: Response) => {
  const apiKey = getActiveYouTubeKey();
  const geminiKey = getActiveGeminiKey();
  const user = getReqUser(req);
  const isOwner = user?.role === 'owner';

  if (!isOwner) {
    return res.json({
      appName: 'MOTHERLAND',
      version: '1.0.0',
      currentUser: user ? user.username : null,
      youtubeIntegration: {
        configured: Boolean(apiKey),
      },
      platformAdapters: [
        { platform: 'motherland', status: 'Connected' },
        { platform: 'youtube', status: apiKey ? 'Connected' : 'Permission Required' },
        { platform: 'instagram', status: 'Coming Soon' },
        { platform: 'tiktok', status: 'Coming Soon' },
        { platform: 'facebook', status: 'Coming Soon' },
      ],
    });
  }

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
    currentUser: user.username,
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
      maskedKey: apiKey ? `••••••••${apiKey.slice(-4)}` : null,
      source: getVaultSecretValue('YOUTUBE_API_KEY')
        ? 'Encrypted Owner Vault'
        : runtimeYouTubeApiKey
          ? 'Runtime Session'
          : (process.env.YOUTUBE_API_KEY ? 'Server ENV' : 'Not configured'),
    },
    aiFeatures: {
      geminiConfigured: Boolean(geminiKey),
      geminiStatus: lastGeminiStatus,
    },
    vault: getVaultLockStatus(),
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

// YouTube API Configuration & Status (5-min cached; detailed diagnostics strictly Owner-only)
app.get('/api/youtube/status', async (req: Request, res: Response) => {
  const user = getReqUser(req);
  const isOwner = user?.role === 'owner';
  const apiKey = getActiveYouTubeKey();

  if (!apiKey) {
    return res.json({
      configured: false,
      valid: false,
      testSuccess: false,
      message: isOwner
        ? 'YouTube Data API v3 key is not yet locked in the Owner Vault or Server ENV.'
        : 'YouTube web discovery mode active.',
    });
  }

  if (ytStatusCache && ytStatusCache.key === apiKey && ytStatusCache.expiresAt > Date.now() && req.query.refresh !== '1') {
    const cached = ytStatusCache.payload;
    return res.json(
      isOwner
        ? cached
        : {
            configured: Boolean(cached.configured),
            valid: Boolean(cached.valid),
            testSuccess: Boolean(cached.testSuccess),
            message: cached.valid ? 'YouTube integration connected.' : 'YouTube web discovery fallback active.',
          }
    );
  }

  try {
    const testData = await fetchFromYouTubeApi('videos', {
      part: 'snippet,statistics',
      id: 'dQw4w9WgXcQ',
    });

    const item = testData?.items?.[0];
    const ownerPayload = {
      configured: true,
      valid: true,
      testSuccess: true,
      channelTitle: item?.snippet?.channelTitle || 'YouTube Verified',
      title: item?.snippet?.title,
      viewCount: item?.statistics?.viewCount,
      likeCount: item?.statistics?.likeCount,
      message: 'YouTube Data API v3 is CONNECTED and verified successfully!',
    };
    ytStatusCache = { key: apiKey, payload: ownerPayload, expiresAt: Date.now() + 5 * 60 * 1000 };
    res.json(
      isOwner
        ? ownerPayload
        : {
            configured: true,
            valid: true,
            testSuccess: true,
            message: 'YouTube integration connected.',
          }
    );
  } catch (err: any) {
    if (!isOwner) {
      return res.json({
        configured: true,
        valid: false,
        testSuccess: false,
        message: 'YouTube web discovery fallback active.',
      });
    }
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

// Same-Origin Safe Read-Only YouTube Data API v3 Proxy (prevents API keys from ever leaving the server)
const ALLOWED_YT_V3_PROXY_ENDPOINTS = new Set([
  'videos',
  'search',
  'channels',
  'commentThreads',
  'playlistItems',
  'videoCategories',
]);

app.get('/api/youtube/v3/:endpoint', async (req: Request, res: Response) => {
  const endpoint = String(req.params.endpoint || '').trim();
  if (!ALLOWED_YT_V3_PROXY_ENDPOINTS.has(endpoint)) {
    return res.status(404).json({ error: 'Unsupported YouTube endpoint' });
  }
  const safeParams: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.query || {})) {
    if (k.toLowerCase() === 'key' || k.toLowerCase() === 'access_token') continue;
    if (typeof v === 'string' && v.length <= 512) {
      safeParams[k] = v;
    }
  }
  try {
    const data = await fetchFromYouTubeApi(endpoint, safeParams);
    return res.json(data);
  } catch (err: any) {
    if (err?.message === 'NO_API_KEY') {
      return res.status(503).json({
        error: {
          code: 503,
          message: 'Server YouTube integration unavailable',
          errors: [{ reason: 'noApiKey' }],
        },
      });
    }
    const status = Number(err?.status || 502);
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      error: err?.youtubeError || {
        code: status,
        message: err?.message || 'Upstream YouTube request failed',
        errors: err?.reason ? [{ reason: err.reason }] : [],
      },
    });
  }
});

// Set or update YouTube API Key dynamically (Strictly Verified Founder & Owner ONLY -> stored in AES-256-GCM Lock Vault)
app.post('/api/youtube/set-key', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;
  const { apiKey } = req.body;
  if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 10) {
    return res.status(400).json({ error: 'Invalid API key provided' });
  }

  const cleanKey = apiKey.trim();

  // Verify the new key immediately with a real API call before locking into vault
  try {
    const testData = await fetchFromYouTubeApiWithKey(cleanKey, 'videos', {
      part: 'snippet,statistics',
      id: 'dQw4w9WgXcQ',
    });

    const item = testData?.items?.[0];
    setVaultSecret({
      keyName: 'YOUTUBE_API_KEY',
      value: cleanKey,
      label: 'YouTube Data API v3',
      category: 'api_key',
      updatedBy: user.username,
    });
    runtimeYouTubeApiKey = cleanKey;
    ytApiCache.clear();
    ytStatusCache = null;

    res.json({
      success: true,
      message: 'YouTube Data API v3 key verified and encrypted inside the Owner Lock Vault!',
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
}));

// ==========================================
// OWNER-ONLY ENCRYPTED LOCK VAULT API
// ==========================================
app.get('/api/owner/vault', ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;

  const s3Cfg = getS3Config();
  const envStatus = [
    {
      name: 'GEMINI_API_KEY',
      label: 'Gemini AI Engine Key',
      configured: Boolean(getActiveGeminiKey()),
      source: getVaultSecretValue('GEMINI_API_KEY')
        ? 'Encrypted Lock Vault'
        : process.env.GEMINI_API_KEY
          ? 'Server ENV'
          : 'Unconfigured',
    },
    {
      name: 'YOUTUBE_API_KEY',
      label: 'YouTube Data API v3 Key',
      configured: Boolean(getActiveYouTubeKey()),
      source: getVaultSecretValue('YOUTUBE_API_KEY')
        ? 'Encrypted Lock Vault'
        : process.env.YOUTUBE_API_KEY
          ? 'Server ENV'
          : 'Unconfigured',
    },
    {
      name: 'GOOGLE_OAUTH',
      label: 'Google OAuth Client',
      configured: Boolean(
        (getVaultSecretValue('GOOGLE_CLIENT_ID') || process.env.GOOGLE_CLIENT_ID) &&
          (getVaultSecretValue('GOOGLE_CLIENT_SECRET') || process.env.GOOGLE_CLIENT_SECRET),
      ),
      source: getVaultSecretValue('GOOGLE_CLIENT_SECRET')
        ? 'Encrypted Lock Vault'
        : process.env.GOOGLE_CLIENT_SECRET
          ? 'Server ENV'
          : 'Unconfigured',
    },
    {
      name: 'OBJECT_STORAGE',
      label: 'Private S3 Media Vault',
      configured: Boolean(s3Cfg),
      source: s3Cfg ? 'Supabase Private S3' : 'Local Private Storage',
    },
  ];

  res.json({
    lockStatus: getVaultLockStatus(),
    secrets: listVaultSecretsMasked(),
    systemIntegrations: envStatus,
    databaseDriver: db.driverName,
  });
}));

app.post('/api/owner/vault/secret', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;

  const { keyName, value, label, category } = req.body || {};
  if (!keyName || !value) {
    return res.status(400).json({ error: 'Both keyName and secret value are required.' });
  }

  try {
    const saved = setVaultSecret({
      keyName: String(keyName),
      value: String(value),
      label: label ? String(label) : undefined,
      category: category as VaultSecretCategory | undefined,
      updatedBy: user.username,
    });
    if (saved.keyName === 'YOUTUBE_API_KEY') {
      runtimeYouTubeApiKey = String(value).trim();
      ytApiCache.clear();
      ytStatusCache = null;
    }
    res.json({
      success: true,
      secret: saved,
      lockStatus: getVaultLockStatus(),
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to save encrypted secret' });
  }
}));

app.post('/api/owner/vault/reveal', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;

  const keyName = String(req.body?.keyName || '').trim();
  if (!keyName) {
    return res.status(400).json({ error: 'keyName is required.' });
  }
  const found = revealVaultSecret(keyName);
  if (!found) {
    return res.status(404).json({ error: 'Secret not found in vault.' });
  }
  res.json({
    keyName: found.keyName,
    label: found.label,
    value: found.value,
    updatedAt: found.updatedAt,
  });
}));

app.delete('/api/owner/vault/secret/:keyName', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;

  const removed = deleteVaultSecret(req.params.keyName);
  if (!removed) {
    return res.status(404).json({ error: 'Secret not found in vault.' });
  }
  if (req.params.keyName.trim().toUpperCase() === 'YOUTUBE_API_KEY') {
    runtimeYouTubeApiKey = '';
    ytApiCache.clear();
    ytStatusCache = null;
  }
  res.json({
    success: true,
    lockStatus: getVaultLockStatus(),
  });
}));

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
  mode: 'api_chart' | 'api_search' | 'api_popular' | 'catalog' | 'web_search';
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

const PRIMARY_SOUTH_ASIA_REGIONS = ['IN', 'BD', 'PK', 'NP'];
const POPULAR_REGION_CODES = ['IN', 'BD', 'PK', 'NP', 'US', 'GB', 'AE', 'MY', 'SG', 'ID', 'CA', 'AU'];

function normalizeUserCountry(raw: unknown): string {
  const clean = String(raw || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(clean) ? clean : 'BD';
}

function getUserCountryFromReq(req: Request): string {
  const fromQuery = typeof req.query.country === 'string' ? req.query.country : '';
  const fromHeader = typeof req.headers['x-user-country'] === 'string' ? req.headers['x-user-country'] : '';
  return normalizeUserCountry(fromQuery || fromHeader || 'BD');
}

const SHORTS_DISCOVERY_QUERIES = [
  'Bangladesh travel nature #shorts',
  'Bangla song status Bangladesh #shorts',
  'Kolkata Bengali vlog comedy #shorts',
  'Pakistan cricket viral moments #shorts',
  'Hindi trending Bollywood song India #shorts',
  'Pakistani street food Karachi Lahore #shorts',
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
    'Pakistan Coke Studio Pasoori acoustic song',
    'Kolkata Bengali music travel vlog',
    'Hindi trending song Bollywood acoustic India',
    'Pakistan Northern Areas Hunza Skardu 4K',
    'Nepal Himalayas Kathmandu travel documentary 4K',
    '4K nature documentary',
    'Dhaka city life street food vlog',
    'Karachi Lahore street food documentary 4K',
    'technology engineering explained',
    'Bangladesh Pakistan India cricket highlights',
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

function inferOriginRegionForSearchQuery(query: string, userCountry: string): string | undefined {
  const qLow = String(query || '').trim().toLowerCase();
  if (!qLow) return undefined;
  const activeProf = getCountryFeedProfile(userCountry);
  if (
    activeProf.queries.some((pq) => pq.toLowerCase() === qLow) ||
    activeProf.shortsQueries.some((sq) => sq.toLowerCase() === qLow) ||
    qLow.includes(activeProf.name.toLowerCase())
  ) {
    return activeProf.code;
  }
  for (const hub of ['IN', 'BD', 'PK', 'NP']) {
    const p = getCountryFeedProfile(hub);
    if (
      p.queries.some((pq) => pq.toLowerCase() === qLow) ||
      p.shortsQueries.some((sq) => sq.toLowerCase() === qLow) ||
      qLow.includes(p.name.toLowerCase())
    ) {
      return hub;
    }
  }
  return undefined;
}

async function buildPersonalizedDiscoveryQueries(
  baseQueries: string[],
  userId?: string,
  seed = '',
  isShorts = false,
  userCountry?: string
): Promise<string[]> {
  const activeCountry = normalizeUserCountry(userCountry || 'BD');
  const quota = getCountryFeedQuotaProfile(activeCountry);
  const countryOrder = getCountryPriorityOrder(activeCountry);
  const countryProfile = getCountryFeedProfile(activeCountry);
  const countryQueries = isShorts ? countryProfile.shortsQueries : countryProfile.queries;
  const ownHeadCap = quota.ownShare >= 0.90 ? countryQueries.length : quota.ownShare >= 0.70 ? 4 : 3;
  const secondaryQueries = countryOrder
    .slice(1)
    .flatMap((code) => {
      const prof = getCountryFeedProfile(code);
      return (isShorts ? prof.shortsQueries : prof.queries).slice(0, 1);
    });
  const localizedBaseQueries = quota.englishDeprioritized
    ? baseQueries.map((bq, idx) =>
        idx % 2 === 0 && !bq.toLowerCase().includes(countryProfile.name.toLowerCase())
          ? `${bq} ${countryProfile.name}`
          : bq
      )
    : baseQueries;
  const interestKeywords = userId ? await db.getUserInterestKeywords(userId) : [];
  const recProfile = userId ? await db.getRecommendationProfile(userId).catch(() => null) : null;
  const topCatQueries: string[] = [];
  if (recProfile?.categoryScores) {
    const sortedCats = Object.entries(recProfile.categoryScores as Record<string, number>)
      .filter(([, sc]) => Number(sc) >= 4)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 3);
    for (const [catId] of sortedCats) {
      const catDef = CATEGORY_BY_ID[catId];
      if (catDef && catDef.discoveryQueries.length > 0) {
        const qIdx = Math.abs(hashSeedNumber(`${seed}_${catId}`)) % catDef.discoveryQueries.length;
        const dq = catDef.discoveryQueries[qIdx];
        topCatQueries.push(isShorts && !dq.includes('#shorts') ? `${dq} #shorts` : dq);
      }
    }
  }
  // Inject 2 unseen/exploration categories rotating with seed so new topics always appear
  const freshExploreQueries: string[] = [];
  const reducedCats = new Set<string>(recProfile?.reducedCategories || []);
  const unseenCats = GLOBAL_VIDEO_CATEGORIES.filter(
    (c) => c.id !== 'other' && !reducedCats.has(c.id) && !(recProfile?.categoryScores?.[c.id])
  );
  if (unseenCats.length > 0) {
    const startU = Math.abs(hashSeedNumber(`${seed}_unseen`)) % unseenCats.length;
    for (let u = 0; u < Math.min(2, unseenCats.length); u++) {
      const uc = unseenCats[(startU + u * 5) % unseenCats.length];
      if (uc.discoveryQueries.length > 0) {
        const dq = uc.discoveryQueries[Math.abs(hashSeedNumber(`${seed}_${uc.id}`)) % uc.discoveryQueries.length];
        freshExploreQueries.push(isShorts && !dq.includes('#shorts') ? `${dq} #shorts` : dq);
      }
    }
  }

  const personalQueries = interestKeywords.slice(0, 3).map((kw) =>
    isShorts ? `${kw} #shorts` : `${kw} video`
  );
  const diasporaQueries = getCountryDiasporaQueries(activeCountry, isShorts);
  const diasporaOffset = Math.abs(hashSeedNumber(`${seed || 'ml'}_diaspora`)) % Math.max(1, diasporaQueries.length);
  const rotatedDiasporaQueries =
    diasporaQueries.length > 0
      ? [
          diasporaQueries[diasporaOffset],
          ...(diasporaQueries.length > 1 ? [diasporaQueries[(diasporaOffset + 1) % diasporaQueries.length]] : []),
        ]
      : [];
  const deduped = Array.from(
    new Set([
      ...personalQueries,
      ...topCatQueries,
      ...countryQueries.slice(0, ownHeadCap),
      ...rotatedDiasporaQueries,
      ...freshExploreQueries,
      ...secondaryQueries,
      ...localizedBaseQueries,
    ])
  );
  if (!seed || deduped.length <= 1) return deduped;
  const startOffset = hashSeedNumber(`${seed}_qrot`) % deduped.length;
  // Keep active-country head queries anchored first; rotate tail
  const fixedHeadCount = Math.min(deduped.length, personalQueries.length + topCatQueries.length + ownHeadCap);
  const head = deduped.slice(0, fixedHeadCount);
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

const serverBrokenVideoIds = new Set<string>();
function rememberServerBrokenId(rawId?: string): void {
  const clean = String(rawId || '').trim();
  if (!clean) return;
  if (serverBrokenVideoIds.size >= 1000) {
    const oldest = serverBrokenVideoIds.values().next().value;
    if (oldest) serverBrokenVideoIds.delete(oldest);
  }
  serverBrokenVideoIds.add(clean);
}

function isServerYouTubeRawPlayable(item: any, userCountry = 'BD'): boolean {
  const vid = String(item?.id || item?.youtubeId || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) return false;
  if (serverBrokenVideoIds.has(vid) || serverBrokenVideoIds.has(`yt_${vid}`) || serverBrokenVideoIds.has(`yt_feed_${vid}`)) {
    return false;
  }

  const title = String(item?.snippet?.title || '').trim();
  if (!title || /^(private video|deleted video|unavailable video|unavailable)$/i.test(title)) {
    return false;
  }

  const status = item?.status;
  if (status) {
    if (status.embeddable === false) return false;
    if (status.privacyStatus && status.privacyStatus !== 'public') return false;
    if (status.uploadStatus && status.uploadStatus !== 'processed' && status.uploadStatus !== 'uploaded') {
      return false;
    }
  }

  const restriction = item?.contentDetails?.regionRestriction;
  if (restriction && typeof restriction === 'object') {
    const blocked: string[] = Array.isArray(restriction.blocked) ? restriction.blocked : [];
    const allowed: string[] | null = Array.isArray(restriction.allowed) ? restriction.allowed : null;
    const country = String(userCountry || 'BD').toUpperCase();
    if (blocked.includes(country) || blocked.includes('BD')) return false;
    if (allowed && allowed.length > 0 && !allowed.includes(country) && !allowed.includes('BD')) {
      return false;
    }
  }
  return true;
}

function isServerMediaPostPlayable(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const idStr = String(item.id || '').trim();
  const extStr = String(item.externalId || '').trim();
  const ytStr = String(item.youtubeId || '').trim();

  if (
    (idStr && serverBrokenVideoIds.has(idStr)) ||
    (extStr && serverBrokenVideoIds.has(extStr)) ||
    (ytStr && serverBrokenVideoIds.has(ytStr))
  ) {
    return false;
  }

  if (item.source === 'youtube' || Boolean(ytStr)) {
    const cleanYt = ytStr || extStr || idStr.replace(/^(yt_feed_|yt_|live_)/, '');
    if (!/^[a-zA-Z0-9_-]{11}$/.test(cleanYt)) return false;
    if (serverBrokenVideoIds.has(cleanYt)) return false;
    const text = String(item.title || item.content || '').trim();
    if (/^(private video|deleted video|unavailable video|unavailable)$/i.test(text)) return false;
    return true;
  }

  const srcUrl = String(item.videoUrl || item.mediaUrl || '').trim();
  const isVideo =
    item.mediaType === 'video' ||
    item.videoUrl !== undefined ||
    item.durationSeconds !== undefined;
  if (!isVideo) return true;
  if (!srcUrl) return false;
  if (serverBrokenVideoIds.has(srcUrl) || isServerNonPlayableMediaUrl(srcUrl)) return false;

  if (srcUrl.startsWith('/uploads/') && !isS3Configured()) {
    const filename = path.basename(srcUrl.split('?')[0]);
    const localPath = resolveUploadedMediaPath(UPLOADS_DIR, filename);
    if (!localPath || !fs.existsSync(localPath)) return false;
  }
  return true;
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
    countryCode:
      String(
        item?._originRegion ||
          inferCountryFromAudioLanguage(
            item?.snippet?.defaultAudioLanguage || item?.snippet?.defaultLanguage
          ) ||
          ''
      )
        .trim()
        .toUpperCase() || undefined,
  };
}

function parseShortHumanCount(raw?: string): number {
  if (!raw) return 0;
  const s = String(raw).toUpperCase().replace(/,/g, '');
  const m = s.match(/([\d.]+)\s*([KMB])?/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return 0;
  if (m[2] === 'B') return Math.round(n * 1_000_000_000);
  if (m[2] === 'M') return Math.round(n * 1_000_000);
  if (m[2] === 'K') return Math.round(n * 1_000);
  return Math.round(n);
}

function parseDurationTextSeconds(durText?: string): number {
  if (!durText) return 0;
  const parts = String(durText)
    .trim()
    .split(':')
    .map((p) => parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

const ytWebSearchCache = new Map<string, { items: any[]; channels: any[]; expiresAt: number }>();

async function searchYouTubeWebRich(
  query: string,
  pageNum = 1,
  pageSize = 15,
  videoDuration = ''
): Promise<{ items: any[]; channels: any[]; videoIds: string[]; nextPageToken: string | null }> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return { items: [], channels: [], videoIds: [], nextPageToken: null };

  const directId = extractYouTubeVideoId(cleanQuery);
  if (directId) {
    return {
      items: [
        {
          id: directId,
          source: 'youtube',
          youtubeId: directId,
          title: `YouTube Video (${directId})`,
          description: '',
          duration: '0:00',
          durationSeconds: 0,
          thumbnailUrl: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`,
          channel: { id: '', title: 'YouTube', avatar: '', url: '' },
          stats: { views: 0, likes: 0, comments: 0 },
        },
      ],
      channels: [],
      videoIds: [directId],
      nextPageToken: null,
    };
  }

  const cacheKey = `${cleanQuery.toLowerCase()}__${videoDuration}`;
  const cached = ytWebSearchCache.get(cacheKey);
  let allItems: any[] = cached && cached.expiresAt > Date.now() ? cached.items : [];
  let allChannels: any[] = cached && cached.expiresAt > Date.now() ? cached.channels : [];

  if (allItems.length === 0) {
    try {
      const spSuffix = videoDuration === 'short' ? '&sp=EgIYAQ%253D%253D' : videoDuration === 'long' ? '&sp=EgIYAg%253D%253D' : '';
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}${spSuffix}`;
      const response = await fetch(searchUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9,bn;q=0.8',
        },
        signal: AbortSignal.timeout(9000),
      });

      if (response.ok) {
        const html = await response.text();
        const match = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
        const found: any[] = [];
        const foundChannels: any[] = [];
        const seenIds = new Set<string>();
        const seenChannelIds = new Set<string>();

        if (match && match[1]) {
          try {
            const initialData = JSON.parse(match[1]);
            const walk = (node: any) => {
              if (!node || typeof node !== 'object') return;
              if (Array.isArray(node)) {
                for (const el of node) walk(el);
                return;
              }
              if (node.videoRenderer && node.videoRenderer.videoId) {
                const vr = node.videoRenderer;
                const vId = String(vr.videoId);
                if (!seenIds.has(vId)) {
                  seenIds.add(vId);
                  const title =
                    vr.title?.runs?.map((r: any) => r.text).join('') ||
                    vr.title?.simpleText ||
                    'YouTube Video';
                  const channelTitle =
                    vr.ownerText?.runs?.[0]?.text ||
                    vr.longBylineText?.runs?.[0]?.text ||
                    'YouTube';
                  const channelId =
                    vr.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
                    vr.longBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
                    '';
                  const channelAvatar =
                    vr.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails?.[0]?.url ||
                    '';
                  const thumbs = vr.thumbnail?.thumbnails || [];
                  const thumbUrl =
                    thumbs[thumbs.length - 1]?.url ||
                    `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;
                  const duration =
                    vr.lengthText?.simpleText ||
                    vr.lengthText?.runs?.[0]?.text ||
                    '0:00';
                  const viewText =
                    vr.viewCountText?.simpleText ||
                    vr.viewCountText?.runs?.map((r: any) => r.text).join('') ||
                    '0';
                  const publishedText = vr.publishedTimeText?.simpleText || '';
                  const descText =
                    vr.detailedMetadataSnippets?.[0]?.snippetText?.runs
                      ?.map((r: any) => r.text)
                      .join('') || '';

                  found.push({
                    id: vId,
                    source: 'youtube',
                    youtubeId: vId,
                    title: title.trim(),
                    description: descText.trim(),
                    publishedAt: publishedText || undefined,
                    thumbnailUrl: thumbUrl,
                    duration,
                    durationSeconds: parseDurationTextSeconds(duration),
                    channel: {
                      id: channelId,
                      title: channelTitle.trim(),
                      avatar: channelAvatar,
                      url: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
                      isVerified: Boolean(vr.ownerBadges?.length),
                    },
                    stats: {
                      views: parseShortHumanCount(viewText),
                      likes: 0,
                      comments: 0,
                    },
                  });
                }
              }
              if (node.shortsLockupViewModel && node.shortsLockupViewModel.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId) {
                const sl = node.shortsLockupViewModel;
                const vId = String(sl.onTap.innertubeCommand.reelWatchEndpoint.videoId);
                if (!seenIds.has(vId)) {
                  seenIds.add(vId);
                  const title =
                    sl.overlayMetadata?.primaryText?.content ||
                    sl.accessibilityText ||
                    'YouTube Short';
                  const thumbs = sl.thumbnail?.sources || [];
                  const thumbUrl =
                    thumbs[thumbs.length - 1]?.url ||
                    `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;
                  found.push({
                    id: vId,
                    source: 'youtube',
                    youtubeId: vId,
                    title: String(title).trim(),
                    description: '',
                    thumbnailUrl: thumbUrl,
                    duration: '0:45',
                    durationSeconds: 45,
                    channel: { id: '', title: 'YouTube Shorts', avatar: '' },
                    stats: {
                      views: parseShortHumanCount(sl.overlayMetadata?.secondaryText?.content),
                      likes: 0,
                      comments: 0,
                    },
                  });
                }
              }
              if (node.channelRenderer && node.channelRenderer.channelId) {
                const cr = node.channelRenderer;
                const chId = String(cr.channelId);
                if (!seenChannelIds.has(chId)) {
                  seenChannelIds.add(chId);
                  const chTitle =
                    cr.title?.simpleText ||
                    cr.title?.runs?.map((r: any) => r.text).join('') ||
                    'YouTube Channel';
                  const canonUrl = String(
                    cr.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl || ''
                  ).trim();
                  const subText =
                    cr.subscriberCountText?.simpleText ||
                    cr.subscriberCountText?.runs?.map((r: any) => r.text).join('') ||
                    '';
                  const thumbs = cr.thumbnail?.thumbnails || [];
                  const rawAvatar = String(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '');
                  const avatar = rawAvatar.startsWith('//') ? `https:${rawAvatar}` : rawAvatar;
                  const desc =
                    cr.descriptionSnippet?.runs?.map((r: any) => r.text).join('') || '';
                  const cleanHandle = canonUrl
                    ? canonUrl.replace(/^\/+@?/, '').replace(/^c\//, '')
                    : chTitle.toLowerCase().replace(/[^a-z0-9._]+/g, '');
                  const subLabel =
                    subText && !subText.startsWith('@')
                      ? subText
                      : cr.videoCountText?.simpleText || 'YouTube Channel';
                  foundChannels.push({
                    id: chId,
                    channelId: chId,
                    source: 'youtube' as const,
                    displayName: String(chTitle).trim(),
                    username: cleanHandle || chId,
                    avatar,
                    bio: String(desc).trim(),
                    subscriberCount: subLabel,
                    isVerified: Boolean(cr.ownerBadges?.length),
                  });
                }
              }
              for (const key of Object.keys(node)) {
                walk(node[key]);
              }
            };
            walk(initialData);
          } catch {
            // Fall through to regex extraction below
          }
        }

        if (found.length === 0) {
          const matchedIds = Array.from(new Set(Array.from(html.matchAll(/\/watch\?v=([a-zA-Z0-9_-]{11})/g), (m) => m[1])));
          for (const vId of matchedIds.slice(0, 30)) {
            found.push({
              id: vId,
              source: 'youtube',
              youtubeId: vId,
              title: `${cleanQuery}`,
              description: '',
              thumbnailUrl: `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`,
              duration: '0:00',
              durationSeconds: 0,
              channel: { id: '', title: 'YouTube', avatar: '' },
              stats: { views: 0, likes: 0, comments: 0 },
            });
          }
        }

        if (found.length > 0 || foundChannels.length > 0) {
          allItems = found;
          allChannels = foundChannels;
          if (ytWebSearchCache.size > 150) {
            const firstKey = ytWebSearchCache.keys().next().value;
            if (firstKey) ytWebSearchCache.delete(firstKey);
          }
          ytWebSearchCache.set(cacheKey, { items: allItems, channels: allChannels, expiresAt: Date.now() + 5 * 60 * 1000 });
        }
      }
    } catch (err) {
      console.warn('YouTube web search notice:', err);
    }
  }

  const start = Math.max(0, (pageNum - 1) * pageSize);
  const sliced = allItems.slice(start, start + pageSize);
  const hasMore = start + sliced.length < allItems.length;
  return {
    items: sliced,
    channels: allChannels.slice(0, 8),
    videoIds: sliced.map((it) => it.youtubeId).filter(Boolean),
    nextPageToken: hasMore ? `dyn_${pageNum + 1}` : null,
  };
}

async function searchYouTubeDynamic(query: string, pageNum = 1, pageSize = 15): Promise<{ videoIds: string[]; nextPageToken: string | null }> {
  const rich = await searchYouTubeWebRich(query, pageNum, pageSize);
  return {
    videoIds: rich.videoIds,
    nextPageToken: rich.nextPageToken,
  };
}

// YouTube Video & Channel Search (Quota-Safe Exact Query Match + Continuous Pagination)
app.get('/api/youtube/search', async (req: Request, res: Response) => {
  const query = String(req.query.q || '').trim();
  const rawPageToken = (req.query.pageToken as string) || '';
  const maxResults = Math.min(25, Math.max(5, parseInt((req.query.maxResults as string) || '15', 10) || 15));
  const videoDuration = (req.query.videoDuration as string) || ''; // 'short', 'medium', 'long'
  const continuous = req.query.continuous === '1';
  const excludeIds = getExcludeSetFromReq(req);

  if (!query) {
    return res.json({ items: [], nextPageToken: null, prevPageToken: null });
  }

  try {
    const directId = extractYouTubeVideoId(query);
    if (directId) {
      try {
        const statsData = await fetchFromYouTubeApi('videos', {
          part: 'snippet,contentDetails,statistics,status',
          id: directId,
        });
        const playableRaw = (statsData.items || []).filter((it: any) =>
          isServerYouTubeRawPlayable(it, getUserCountryFromReq(req))
        );
        const directItems = await enrichVideoItemsWithChannelMeta(playableRaw.map(mapYouTubeVideoDetailsToItem));
        if (directItems.length > 0) {
          return res.json({
            items: directItems,
            nextPageToken: null,
            prevPageToken: null,
            directMatch: true,
          });
        }
      } catch {
        // Fallback to web rich card for single video
      }
      const webSingle = await searchYouTubeWebRich(query, 1, 1);
      return res.json({
        items: webSingle.items,
        nextPageToken: null,
        prevPageToken: null,
        directMatch: true,
      });
    }

    const buildSearchChain = (baseQ: string): string[] => {
      const clean = baseQ.trim();
      return Array.from(new Set([clean, `${clean} full video`, `${clean} 2025`, `${clean} latest`]));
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
    const maxAttempts = continuous ? 2 : 1;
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
              part: 'snippet,contentDetails,statistics,status',
              id: videoIds.slice(0, 25).join(','),
            });
            for (const item of statsData.items || []) {
              if (isServerYouTubeRawPlayable(item, getUserCountryFromReq(req))) {
                videoStatsMap[item.id] = item;
              }
            }
          } catch (statsErr) {
            console.warn('Failed to fetch detailed statistics for videos batch:', statsErr);
          }
        }

        const statsFetchSucceeded = Object.keys(videoStatsMap).length > 0;
        for (const item of searchData.items || []) {
          const vId = item?.id?.videoId;
          if (!vId || seenSearchIds.has(vId) || excludeIds.has(vId)) continue;
          seenSearchIds.add(vId);
          const details = videoStatsMap[vId];
          if (details) {
            items.push(mapYouTubeVideoDetailsToItem(details));
          } else if (!statsFetchSucceeded) {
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
      } catch {
        quotaFallback = true;
        const pageMatch = (ytToken || '').match(/(?:page_|dyn_)(\d+)/);
        const pageNum = pageMatch ? parseInt(pageMatch[1], 10) : 1;
        const webRich = await searchYouTubeWebRich(query, pageNum, maxResults, videoDuration);
        nextPageToken = webRich.nextPageToken;

        const webMap = new Map<string, any>();
        for (const it of webRich.items) {
          if (it?.youtubeId && !excludeIds.has(it.youtubeId)) {
            webMap.set(it.youtubeId, it);
          }
        }

        const enrichedById = new Map<string, any>();
        if (webRich.videoIds.length > 0) {
          try {
            const statsData = await fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics,status',
              id: webRich.videoIds.join(','),
            });
            for (const rawItem of statsData.items || []) {
              if (isServerYouTubeRawPlayable(rawItem, getUserCountryFromReq(req))) {
                enrichedById.set(rawItem.id, mapYouTubeVideoDetailsToItem(rawItem));
              }
            }
          } catch {
            // Keep rich web parsed items directly when YouTube Data API key quota is depleted
          }
        }

        for (const vId of webRich.videoIds) {
          if (seenSearchIds.has(vId) || excludeIds.has(vId)) continue;
          seenSearchIds.add(vId);
          const candidate = enrichedById.get(vId) || (enrichedById.size === 0 ? webMap.get(vId) : null);
          if (candidate && isServerMediaPostPlayable(candidate)) items.push(candidate);
        }
        break;
      }
    }

    items = (await enrichVideoItemsWithChannelMeta(items)).filter((it) => isServerMediaPostPlayable(it));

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
    });
  } catch (err: any) {
    const fallbackRich = await searchYouTubeWebRich(query, 1, maxResults, videoDuration).catch(() => ({
      items: [],
      nextPageToken: null,
    }));
    res.json({
      items: fallbackRich.items,
      nextPageToken: fallbackRich.nextPageToken,
      prevPageToken: null,
      quotaFallback: true,
    });
  }
});

// Unified Cross-Platform MOTHERLAND Search (Exact Query Match across YouTube, TikTok, Instagram, Facebook & MOTHERLAND — Videos + Multi-Platform Accounts)
const unifiedSearchCache = new Map<string, { at: number; body: any }>();

function withSearchTimeout<T>(promise: Promise<T>, fallback: T, ms = 4200): Promise<T> {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

app.get('/api/search/all', ah(async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim();
  const emptyCounts = { motherland: 0, youtube: 0, tiktok: 0, instagram: 0, facebook: 0 };
  if (!q) {
    return res.json({
      videos: [],
      shorts: [],
      posts: [],
      people: [],
      accounts: [],
      accountPlatformCounts: emptyCounts,
      videoPlatformCounts: emptyCounts,
      queryLooksLikeName: false,
    });
  }

  const lower = q.toLowerCase();
  const cachedHit = unifiedSearchCache.get(lower);
  if (cachedHit && Date.now() - cachedHit.at < 90 * 1000) {
    return res.json(cachedHit.body);
  }

  const cleanHandleQuery = lower.replace(/^@/, '');
  const tokens = lower.split(/\s+/).filter((t) => t.length >= 2);
  const scoreText = (haystack: string): number => {
    const h = haystack.toLowerCase();
    if (h.includes(lower)) return 100;
    if (cleanHandleQuery && h.includes(cleanHandleQuery)) return 95;
    if (tokens.length === 0) return 0;
    let hits = 0;
    for (const t of tokens) {
      if (h.includes(t)) hits++;
    }
    if (hits === tokens.length) return 70;
    if (tokens.length > 1 && hits >= Math.ceil(tokens.length * 0.6)) return hits * 15;
    return 0;
  };

  const currentUserId = (req as any).userId as string | undefined;
  const reqUserId = currentUserId;
  if (reqUserId) {
    void db.recordRecommendationSignal(reqUserId, { signalType: 'search', searchQuery: q }).catch(() => {});
  }

  const [ytWeb, liveSocial, longVideos, shortVideos, allPosts, allUsers, onlineIds] = await Promise.all([
    withSearchTimeout(
      searchYouTubeWebRich(q, 1, 14),
      { items: [], channels: [], videoIds: [], nextPageToken: null },
      4200
    ),
    withSearchTimeout(
      searchSocialByPlatform(q, undefined, 24, getUserCountryFromReq(req)),
      { posts: [] as Post[], creators: [] as SocialDiscoveryCreator[] },
      7500
    ),
    db.getLongVideos(),
    db.getShortVideos(),
    db.getAllPosts(),
    db.getAllUsers(),
    getOnlineUserIds().catch(() => new Set<string>()),
  ]);

  let ytVideos: LongVideo[] = (ytWeb.items as LongVideo[]).filter((v) => isServerMediaPostPlayable(v));
  if (ytWeb.videoIds.length > 0 && ytVideos.length < 8) {
    try {
      const statsData = await withSearchTimeout(
        fetchFromYouTubeApi('videos', {
          part: 'snippet,contentDetails,statistics,status',
          id: ytWeb.videoIds.join(','),
        }),
        null as any,
        2500
      );
      if (statsData?.items?.length) {
        const playableYtRaw = statsData.items.filter((raw: any) =>
          isServerYouTubeRawPlayable(raw, getUserCountryFromReq(req))
        );
        const enriched = await withSearchTimeout(
          enrichVideoItemsWithChannelMeta(playableYtRaw.map(mapYouTubeVideoDetailsToItem)),
          [] as any[],
          2500
        );
        if (enriched.length > 0) ytVideos = enriched as unknown as LongVideo[];
      }
    } catch {
      // Keep ytWeb.items directly without failing
    }
  }

  const matchedNativeLong = longVideos
    .filter((v) => isServerMediaPostPlayable(v))
    .map((v) => ({
      v,
      score: scoreText(`${v.title} ${v.description || ''} ${v.channel?.title || ''}`),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.v);

  const matchedNativeShorts = shortVideos
    .filter((s) => isServerMediaPostPlayable(s))
    .map((s) => ({
      s,
      score: scoreText(`${s.title} ${s.caption || ''} ${s.creator?.name || ''} ${(s.hashtags || []).join(' ')}`),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.s);

  const socialShortMatches: ShortVideo[] = [];
  const socialLongMatches: LongVideo[] = [];
  for (const p of liveSocial.posts) {
    if (p.mediaType === 'video' && p.mediaUrl && isServerMediaPostPlayable(p)) {
      socialShortMatches.push({
        id: p.id,
        source: p.source,
        videoUrl: p.mediaUrl,
        thumbnailUrl: p.thumbnailUrl || '',
        title: p.content,
        caption: p.content,
        durationSeconds: parseDurationTextSeconds(p.videoDuration) || 25,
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
      });

      // Also expose every matched TikTok/Instagram/Facebook video inside Videos & All tabs so search results are never YouTube-only
      socialLongMatches.push({
        id: p.id,
        source: p.source,
        videoUrl: p.mediaUrl,
        thumbnailUrl: p.thumbnailUrl || '',
        title: p.content,
        description: p.content,
        duration: p.videoDuration || '0:30',
        channel: {
          id: p.author.id,
          title: p.author.displayName,
          avatar: p.author.avatar,
          isVerified: p.author.isVerified,
        },
        stats: {
          views: p.stats?.views || 0,
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
        },
        publishedAt: p.createdAt,
      });
    }
  }

  // Also include native MOTHERLAND video posts matching the query inside Videos
  const matchedNativePosts: Post[] = [];
  for (const p of allPosts) {
    if (!isServerMediaPostPlayable(p)) continue;
    if (!(await db.canViewerSeePost(currentUserId, p))) continue;
    const sc = scoreText(`${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''}`);
    if (sc > 0) {
      const hydrated = await db.hydratePostForUser(p, currentUserId);
      matchedNativePosts.push(hydrated);
      if (hydrated.mediaType === 'video' && hydrated.mediaUrl && isServerMediaPostPlayable(hydrated)) {
        matchedNativeLong.push({
          id: hydrated.id,
          source: hydrated.source || 'motherland',
          videoUrl: hydrated.mediaUrl,
          thumbnailUrl: hydrated.thumbnailUrl || '',
          title: hydrated.content || `${hydrated.author.displayName} Video`,
          description: hydrated.content || '',
          duration: hydrated.videoDuration || '0:30',
          channel: {
            id: hydrated.author.id,
            title: hydrated.author.displayName,
            avatar: hydrated.author.avatar,
            isVerified: hydrated.author.isVerified,
          },
          stats: {
            views: hydrated.stats?.views || 0,
            likes: hydrated.stats?.likes || 0,
            comments: hydrated.stats?.comments || 0,
          },
          publishedAt: hydrated.createdAt,
        });
      }
    }
    if (matchedNativePosts.length >= 16) break;
  }

  // Interleave ALL platforms cleanly in exact sequence: YouTube -> Bilibili -> TikTok -> Instagram -> Facebook (+ intermittent MOTHERLAND)
  const ytBucket = ytVideos.slice(0, 12);
  const bbVideoBucket = socialLongMatches.filter((v) => v.source === 'bilibili');
  const tkVideoBucket = socialLongMatches.filter((v) => v.source === 'tiktok');
  const igVideoBucket = socialLongMatches.filter((v) => v.source === 'instagram');
  const fbVideoBucket = socialLongMatches.filter((v) => v.source === 'facebook');
  const mlVideoBucket = matchedNativeLong;

  const mixedVideos: LongVideo[] = [];
  const seenVidKey = new Set<string>();
  const pushVid = (v: LongVideo | undefined) => {
    if (!v || !v.id || seenVidKey.has(v.id)) return;
    seenVidKey.add(v.id);
    mixedVideos.push(v);
  };
  const maxVideoRounds = Math.max(
    ytBucket.length,
    bbVideoBucket.length,
    tkVideoBucket.length,
    igVideoBucket.length,
    fbVideoBucket.length,
    mlVideoBucket.length
  );
  let mlVidIdx = 0;
  for (let i = 0; i < maxVideoRounds && mixedVideos.length < 36; i++) {
    if (i < ytBucket.length) pushVid(ytBucket[i]);
    if (i < bbVideoBucket.length) pushVid(bbVideoBucket[i]);
    if (i < tkVideoBucket.length) pushVid(tkVideoBucket[i]);
    if (i < igVideoBucket.length) pushVid(igVideoBucket[i]);
    if (i < fbVideoBucket.length) pushVid(fbVideoBucket[i]);
    if ((i % 2 === 1 || i === maxVideoRounds - 1) && mlVidIdx < mlVideoBucket.length) {
      pushVid(mlVideoBucket[mlVidIdx++]);
    }
  }
  while (mlVidIdx < mlVideoBucket.length && mixedVideos.length < 36) {
    pushVid(mlVideoBucket[mlVidIdx++]);
  }

  // Also include YouTube Shorts inside Shorts alongside Bilibili / TikTok / Instagram / Facebook / MOTHERLAND
  const ytShortItems: ShortVideo[] = ytVideos
    .filter((v: any) => {
      const dur = Number(v.durationSeconds || parseDurationTextSeconds(v.duration) || 0);
      return dur > 0 && dur <= 65;
    })
    .slice(0, 6)
    .map((v: any) => ({
      id: v.id,
      source: 'youtube' as const,
      youtubeId: v.youtubeId || v.id,
      videoUrl: '',
      thumbnailUrl: v.thumbnailUrl || '',
      title: v.title,
      caption: v.title,
      hashtags: ['Shorts'],
      durationSeconds: Number(v.durationSeconds || 45),
      aspectRatio: '9:16',
      creator: {
        id: v.channel?.id || 'yt',
        name: v.channel?.title || 'YouTube',
        username: (v.channel?.title || 'youtube').toLowerCase().replace(/\s+/g, ''),
        avatar: v.channel?.avatar || '',
        isVerified: v.channel?.isVerified,
      },
      stats: {
        likes: v.stats?.likes || 0,
        comments: v.stats?.comments || 0,
        shares: 0,
        views: v.stats?.views || 0,
      },
      createdAt: v.publishedAt || new Date().toISOString(),
    }));

  const bbShorts = socialShortMatches.filter((s) => s.source === 'bilibili');
  const tkShorts = socialShortMatches.filter((s) => s.source === 'tiktok');
  const igShorts = socialShortMatches.filter((s) => s.source === 'instagram');
  const fbShorts = socialShortMatches.filter((s) => s.source === 'facebook');
  const mixedShorts: ShortVideo[] = [];
  const seenShortId = new Set<string>();
  const pushShort = (s: ShortVideo | undefined) => {
    if (!s || !s.id || seenShortId.has(s.id)) return;
    seenShortId.add(s.id);
    mixedShorts.push(s);
  };
  const maxShortRounds = Math.max(
    ytShortItems.length,
    bbShorts.length,
    tkShorts.length,
    igShorts.length,
    fbShorts.length,
    matchedNativeShorts.length
  );
  let mlShortIdx = 0;
  for (let i = 0; i < maxShortRounds && mixedShorts.length < 30; i++) {
    if (i < ytShortItems.length) pushShort(ytShortItems[i]);
    if (i < bbShorts.length) pushShort(bbShorts[i]);
    if (i < tkShorts.length) pushShort(tkShorts[i]);
    if (i < igShorts.length) pushShort(igShorts[i]);
    if (i < fbShorts.length) pushShort(fbShorts[i]);
    if ((i % 2 === 1 || i === maxShortRounds - 1) && mlShortIdx < matchedNativeShorts.length) {
      pushShort(matchedNativeShorts[mlShortIdx++]);
    }
  }
  while (mlShortIdx < matchedNativeShorts.length && mixedShorts.length < 30) {
    pushShort(matchedNativeShorts[mlShortIdx++]);
  }

  // Unified Multi-Platform Account Results (MOTHERLAND + YouTube + TikTok + Instagram + Facebook + RedNote + Bilibili + Douyin)
  const matchingUsers: UserAccount[] = [];
  for (const u of allUsers) {
    const sc = scoreText(`${u.displayName} ${u.username} ${u.bio || ''}`);
    if (sc <= 0) continue;
    if (currentUserId && (await db.isBlocked(currentUserId, u.id))) continue;
    matchingUsers.push(u);
  }
  const people = await Promise.all(
    matchingUsers.slice(0, 15).map((u) => db.toPublicProfile(u, currentUserId, onlineIds))
  );

  const mlAccountBucket = people.map((u) => ({
    id: u.id,
    userId: u.id,
    source: 'motherland' as const,
    displayName: u.displayName,
    username: u.username,
    avatar: u.avatar || '',
    bio: u.bio || '',
    isVerified: Boolean(u.isVerified),
    followerCount: u.followersCount || 0,
  }));

  const ytChannelSeen = new Set<string>();
  const ytAccountBucket: any[] = [];
  for (const ch of ytWeb.channels || []) {
    if (!ch?.id || ytChannelSeen.has(ch.id)) continue;
    ytChannelSeen.add(ch.id);
    ytAccountBucket.push(ch);
  }
  if (ytAccountBucket.length < 3) {
    for (const v of ytVideos) {
      const cid = String(v.channel?.id || '').trim();
      const cTitle = String(v.channel?.title || '').trim();
      if (!cid || !cTitle || cTitle === 'YouTube' || ytChannelSeen.has(cid)) continue;
      ytChannelSeen.add(cid);
      ytAccountBucket.push({
        id: cid,
        channelId: cid,
        source: 'youtube' as const,
        displayName: cTitle,
        username: cTitle.toLowerCase().replace(/[^a-z0-9._]+/g, ''),
        avatar: v.channel?.avatar || '',
        subscriberCount: v.channel?.subscriberCount || 'YouTube Channel',
        isVerified: Boolean(v.channel?.isVerified),
      });
      if (ytAccountBucket.length >= 6) break;
    }
  }

  const tkAccountBucket = liveSocial.creators.filter((c) => c.source === 'tiktok');
  const igAccountBucket = liveSocial.creators.filter((c) => c.source === 'instagram');
  const fbAccountBucket = liveSocial.creators.filter((c) => c.source === 'facebook');
  const rnAccountBucket = liveSocial.creators.filter((c) => c.source === 'rednote');
  const bbAccountBucket = liveSocial.creators.filter((c) => c.source === 'bilibili');
  const dyAccountBucket = liveSocial.creators.filter((c) => c.source === 'douyin');

  const accounts: any[] = [];
  const seenAccKey = new Set<string>();
  const pushAccount = (a: any) => {
    if (!a) return;
    const key = `${a.source}:${String(a.username || a.id || '').toLowerCase()}`;
    if (seenAccKey.has(key)) return;
    seenAccKey.add(key);
    accounts.push(a);
  };
  const maxAccRounds = Math.max(
    mlAccountBucket.length,
    ytAccountBucket.length,
    tkAccountBucket.length,
    igAccountBucket.length,
    fbAccountBucket.length,
    rnAccountBucket.length,
    bbAccountBucket.length,
    dyAccountBucket.length
  );
  for (let i = 0; i < maxAccRounds && accounts.length < 36; i++) {
    if (i < ytAccountBucket.length) pushAccount(ytAccountBucket[i]);
    if (i < tkAccountBucket.length) pushAccount(tkAccountBucket[i]);
    if (i < igAccountBucket.length) pushAccount(igAccountBucket[i]);
    if (i < fbAccountBucket.length) pushAccount(fbAccountBucket[i]);
    if (i < rnAccountBucket.length) pushAccount(rnAccountBucket[i]);
    if (i < bbAccountBucket.length) pushAccount(bbAccountBucket[i]);
    if (i < dyAccountBucket.length) pushAccount(dyAccountBucket[i]);
    if (i < mlAccountBucket.length) pushAccount(mlAccountBucket[i]);
  }

  const countBySource = <T extends { source?: string }>(arr: T[]) => ({
    motherland: arr.filter((x) => !x.source || x.source === 'motherland').length,
    youtube: arr.filter((x) => x.source === 'youtube').length,
    tiktok: arr.filter((x) => x.source === 'tiktok').length,
    instagram: arr.filter((x) => x.source === 'instagram').length,
    facebook: arr.filter((x) => x.source === 'facebook').length,
    rednote: arr.filter((x) => x.source === 'rednote').length,
    bilibili: arr.filter((x) => x.source === 'bilibili').length,
    douyin: arr.filter((x) => x.source === 'douyin').length,
  });

  const hasExactAccountMatch = accounts.some((a) => {
    const dn = String(a.displayName || '').toLowerCase();
    const un = String(a.username || '').toLowerCase();
    return dn === lower || un === cleanHandleQuery || dn.startsWith(lower) || un.startsWith(cleanHandleQuery);
  });
  const queryLooksLikeName = Boolean(
    accounts.length > 0 &&
      (hasExactAccountMatch || (tokens.length <= 3 && accounts.length >= 2))
  );

  const responseBody = {
    videos: mixedVideos,
    shorts: mixedShorts,
    posts: [...matchedNativePosts, ...liveSocial.posts].slice(0, 24),
    people,
    accounts,
    accountPlatformCounts: countBySource(accounts),
    videoPlatformCounts: countBySource(mixedVideos),
    queryLooksLikeName,
  };
  if (
    responseBody.videos.length > 0 ||
    responseBody.shorts.length > 0 ||
    responseBody.accounts.length > 0
  ) {
    if (unifiedSearchCache.size >= 60) {
      const oldestKey = unifiedSearchCache.keys().next().value;
      if (oldestKey) unifiedSearchCache.delete(oldestKey);
    }
    unifiedSearchCache.set(lower, { at: Date.now(), body: responseBody });
  }
  res.json(responseBody);
}));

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
  const refreshGen = Math.max(0, parseInt((req.query.refreshGen as string) || '0', 10));
  const suppressedIds = await getSuppressedSetFromReq(req);
  const seed = getSeedFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);
  const crossExcludeIds = getCrossExcludeSetFromReq(req);
  const strictExclude = req.query.strictExclude === '1' || type === 'shorts';
  const fetchSize = suppressedIds.size > 0 || excludeIds.size > 0 || crossExcludeIds.size > 0 ? Math.min(25, pageSize + 12) : pageSize;

  const userCountry = getUserCountryFromReq(req);
  const waterfallRegions = getCountryPriorityOrder(userCountry);
  const baseQueryList =
    type === 'shorts'
      ? SHORTS_DISCOVERY_QUERIES
      : CATEGORY_DISCOVERY_QUERIES[category] || [`${category} 4K video`, `${category} documentary`, `${category} trending`];
  const queryList = await buildPersonalizedDiscoveryQueries(
    baseQueryList,
    currentUserId,
    `${seed}_rg${refreshGen}_p${page}_${category}_${type}`,
    type === 'shorts',
    userCountry
  );

  try {
    const startChartIdx = Math.abs(hashSeedNumber(`${seed}_rg${refreshGen}_${category}_${type}_chart`)) % YOUTUBE_CHART_CATEGORY_IDS.length;
    const startQIdx = queryList.length > 0 ? (refreshGen * 2 + Math.max(0, page - 1)) % queryList.length : 0;
    let cursor: FeedCursor = decodeFeedCursor(rawToken) || {
      mode: category === 'all' && type !== 'shorts' ? 'api_chart' : 'api_search',
      qIdx: startQIdx,
      rIdx: 0,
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
    const targetPoolSize = shouldMixGlobalCategories ? Math.max(pageSize * 2, 22) : pageSize;
    const maxAttempts = type === 'shorts' ? 8 : 6;
    let attempts = 0;

    const regionOrder =
      category === 'bangla'
        ? ['BD', 'IN', 'PK', 'GB', 'US', 'SG']
        : Array.from(new Set([...waterfallRegions, ...POPULAR_REGION_CODES]));

    const pushEligibleItem = (rawItem: any) => {
      if (!isServerYouTubeRawPlayable(rawItem, userCountry)) return;
      const mapped = mapYouTubeVideoDetailsToItem(rawItem);
      if (suppressedIds.has(mapped.id) || suppressedIds.has(mapped.youtubeId)) return;
      if (matchesIdSet(crossExcludeIds, mapped.id, mapped.youtubeId)) return;
      if (seenVideoIds.has(mapped.id)) return;
      const dur = Number(mapped.durationSeconds || 0);
      // Strict <= 180s (3 min) verification for Shorts feed
      if (type === 'shorts') {
        if (!Number.isFinite(dur) || dur <= 0 || dur > 180) return;
      } else if (type === 'long' && rawItem?.snippet?.liveBroadcastContent !== 'live') {
        // Strict > 120s (2 min+) for Long Video Section
        if (!Number.isFinite(dur) || dur <= 120) return;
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
      if (matchesIdSet(excludeIds, mapped.id, mapped.youtubeId)) {
        if (!strictExclude && !deferredVideoIds.has(mapped.id)) {
          deferredVideoIds.add(mapped.id);
          deferredItems.push(enrichedItem);
        }
        return;
      }
      seenVideoIds.add(mapped.id);
      items.push(enrichedItem);
    };

    const pushMappedWebItem = (webItem: any) => {
      const vid = String(webItem?.youtubeId || webItem?.id || '').trim();
      if (!vid || suppressedIds.has(vid) || seenVideoIds.has(vid)) return;
      if (matchesIdSet(crossExcludeIds, vid, vid)) return;
      const dur = Number(webItem?.durationSeconds || 0);
      if (type === 'shorts') {
        if (!Number.isFinite(dur) || dur <= 0 || dur > 180) return;
      } else if (type === 'long') {
        if (dur > 0 && dur <= 120) return;
      }
      const cls = classifyVideoContent({
        title: webItem.title,
        description: webItem.description,
        channelTitle: webItem.channel?.title,
      });
      const enriched = {
        ...webItem,
        id: vid,
        youtubeId: vid,
        source: 'youtube',
        categoryId: cls.categoryId,
        categoryLabel: cls.categoryLabel,
      };
      if (matchesIdSet(excludeIds, vid, vid)) {
        if (!strictExclude && !deferredVideoIds.has(vid)) {
          deferredVideoIds.add(vid);
          deferredItems.push(enriched);
        }
        return;
      }
      seenVideoIds.add(vid);
      items.push(enriched);
    };

    const countDistinctFeedCats = () => new Set(items.map((it) => String(it.categoryId || 'knowledge_facts'))).size;
    const quotaProf = getCountryFeedQuotaProfile(userCountry);
    const minOwnNeeded = Math.ceil(pageSize * quotaProf.ownShare);
    const countOwnItems = () =>
      items.filter(
        (it) =>
          classifyFeedItemCountryBucket({
            selectedCountry: userCountry,
            itemCountryCode: it.countryCode,
            language: it.language,
            text: `${it.title || ''} ${it.description || ''} ${it.channel?.title || ''}`,
            source: 'youtube',
          }) === 'own'
      ).length;

    while (
      (items.length < targetPoolSize || countOwnItems() < minOwnNeeded || (shouldMixGlobalCategories && countDistinctFeedCats() < 5)) &&
      attempts < maxAttempts
    ) {
      attempts++;
      const prevCount = items.length;
      const step = cursor.stepsDone || 0;

      // 0. Multi-region + Multi-category YouTube mostPopular charts weighted by Selected Country quota tier (95/90/75/50)
      if (cursor.mode === 'api_chart') {
        const cIdx = Math.max(0, Number(cursor.chartIdx || 0)) % YOUTUBE_CHART_CATEGORY_IDS.length;
        const rIdx = Math.max(0, Number(cursor.rIdx || 0)) % regionOrder.length;
        const secondaryHub = waterfallRegions[1 + (rIdx % Math.max(1, waterfallRegions.length - 1))] || 'IN';
        const batchPairs = shouldMixGlobalCategories
          ? quotaProf.ownShare >= 0.70
            ? [
                { reg: waterfallRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[cIdx], maxRes: '20' },
                { reg: waterfallRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 2) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
                { reg: waterfallRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 5) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
                { reg: secondaryHub, cat: '0', maxRes: '12' },
              ]
            : [
                { reg: waterfallRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[cIdx], maxRes: '20' },
                { reg: waterfallRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 2) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
                { reg: waterfallRegions[1] || 'IN', cat: '0', maxRes: '15' },
                { reg: waterfallRegions[2] || 'BD', cat: '0', maxRes: '15' },
              ]
          : [{ reg: regionOrder[rIdx] || userCountry, cat: YOUTUBE_CHART_CATEGORY_IDS[cIdx], maxRes: '20' }];
        try {
          const settled = await Promise.allSettled(
            batchPairs.map((pair, idx) =>
              fetchFromYouTubeApi('videos', {
                part: 'snippet,contentDetails,statistics,status',
                chart: 'mostPopular',
                ...(pair.cat !== '0' ? { videoCategoryId: pair.cat } : {}),
                maxResults: shouldMixGlobalCategories ? pair.maxRes : '20',
                regionCode: getYouTubePopularRegionCode(pair.reg),
                ...(idx === 0 && cursor.pageToken ? { pageToken: cursor.pageToken } : {}),
              })
            )
          );
          let anySuccess = false;
          let firstQuotaErr: any = null;
          // Interleave results while keeping origin region tags intact
          const lists: any[][] = [];
          settled.forEach((resItem, idx) => {
            if (resItem.status === 'fulfilled') {
              anySuccess = true;
              const reg = batchPairs[idx]?.reg || userCountry;
              lists.push((resItem.value?.items || []).map((raw: any) => ({ ...raw, _originRegion: reg })));
            } else if (!firstQuotaErr && (resItem.reason?.reason === 'quotaExceeded' || resItem.reason?.reason === 'dailyLimitExceeded')) {
              firstQuotaErr = resItem.reason;
            }
          });
          const maxLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
          for (let li = 0; li < maxLen; li++) {
            for (const list of lists) {
              if (li < list.length) pushEligibleItem(list[li]);
            }
          }
          if (!anySuccess && firstQuotaErr) throw firstQuotaErr;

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
              part: 'snippet,contentDetails,statistics,status',
              id: videoIds.join(','),
            });
            const inferredReg = inferOriginRegionForSearchQuery(queryList[cursor.qIdx], userCountry);
            for (const rawItem of statsData.items || []) {
              pushEligibleItem(inferredReg ? { ...rawItem, _originRegion: inferredReg } : rawItem);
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
          const webRes = await searchYouTubeWebRich(
            queryList[cursor.qIdx],
            1,
            20,
            type === 'shorts' ? 'short' : ''
          ).catch(() => ({ items: [] as any[] }));
          for (const wi of webRes.items || []) pushMappedWebItem(wi);
          nextCursor =
            type === 'shorts'
              ? {
                  mode: 'web_search',
                  qIdx: (cursor.qIdx + 1) % Math.max(1, queryList.length),
                  rIdx: 0,
                  stepsDone: step + 1,
                  pageToken: '',
                  offset: 0,
                }
              : { mode: 'api_popular', qIdx: (cursor.qIdx + 1) % Math.max(1, queryList.length), rIdx: 0, stepsDone: step + 1, pageToken: '', offset: 0 };
        }
      } else if (cursor.mode === 'api_popular') {
        // 2. Multi-region chart=mostPopular blending Selected Country > India > Bangladesh > Pakistan
        const rIdx = Math.max(0, Number(cursor.rIdx) || 0) % regionOrder.length;
        const activeRegion = regionOrder[rIdx] || userCountry;
        const batchRegions = shouldMixGlobalCategories
          ? quotaProf.ownShare >= 0.70
            ? [waterfallRegions[0], waterfallRegions[0], waterfallRegions[1] || 'IN']
            : Array.from(new Set([...waterfallRegions, activeRegion])).slice(0, 4)
          : [activeRegion];
        try {
          const popSettled = await Promise.allSettled(
            batchRegions.map((reg, idx) =>
              fetchFromYouTubeApi('videos', {
                part: 'snippet,contentDetails,statistics,status',
                chart: 'mostPopular',
                ...(idx === 1 && reg === waterfallRegions[0] ? { videoCategoryId: '24' } : {}),
                maxResults: shouldMixGlobalCategories ? (reg === waterfallRegions[0] ? '20' : '9') : String(Math.min(25, fetchSize + (type === 'shorts' ? 10 : 0))),
                regionCode: getYouTubePopularRegionCode(reg),
                ...(idx === 0 && cursor.pageToken ? { pageToken: cursor.pageToken } : {}),
              })
            )
          );
          let firstNextToken = '';
          const lists: any[][] = [];
          popSettled.forEach((r, idx) => {
            if (r.status === 'fulfilled') {
              if (!firstNextToken && r.value?.nextPageToken) firstNextToken = r.value.nextPageToken;
              const reg = batchRegions[idx] || userCountry;
              lists.push((r.value?.items || []).map((raw: any) => ({ ...raw, _originRegion: reg })));
            }
          });
          const maxL = lists.reduce((m, l) => Math.max(m, l.length), 0);
          for (let li = 0; li < maxL; li++) {
            for (const l of lists) {
              if (li < l.length) pushEligibleItem(l[li]);
            }
          }
          if (firstNextToken && !shouldMixGlobalCategories) {
            nextCursor = {
              mode: 'api_popular',
              qIdx: 0,
              rIdx,
              stepsDone: step + 1,
              pageToken: firstNextToken,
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
          )).filter((vid) => !suppressedIds.has(vid) && !seenVideoIds.has(vid) && !matchesIdSet(crossExcludeIds, vid)),
          `${seed}_${poolKey}`
        );
        const deprioritized = strictExclude
          ? basePool.filter((vid) => !matchesIdSet(excludeIds, vid))
          : [
              ...basePool.filter((vid) => !excludeIds.has(vid)),
              ...basePool.filter((vid) => excludeIds.has(vid)),
            ];
        const startIdx = (poolPageNum - 1) * fetchSize;
        const unseenIds = deprioritized.slice(startIdx, startIdx + fetchSize);
        const hasMoreCatalog = startIdx + unseenIds.length < deprioritized.length;

        if (unseenIds.length > 0) {
          try {
            const statsData = await fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics,status',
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

        if (hasMoreCatalog && !quotaExceeded) {
          nextCursor = {
            mode: 'catalog',
            qIdx: 0,
            rIdx: 0,
            stepsDone: step + 1,
            pageToken: '',
            offset: cursor.offset + pageSize,
          };
        } else if (queryList.length > 0) {
          nextCursor = {
            mode: 'web_search',
            qIdx: cursor.qIdx % queryList.length,
            rIdx: 0,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        } else {
          nextCursor = null;
          exhaustedReason = quotaExceeded
            ? 'YouTube Data API quota temporarily reached and all currently available backup videos have been loaded.'
            : 'You have reached the end of currently available videos.';
        }
      } else if (cursor.mode === 'web_search' && queryList.length > 0) {
        const qIdx = Math.max(0, cursor.qIdx) % queryList.length;
        const pageNum = Math.max(1, (cursor.rIdx || 0) + 1);
        const webRes = await searchYouTubeWebRich(
          queryList[qIdx],
          pageNum,
          20,
          type === 'shorts' ? 'short' : ''
        ).catch(() => ({ items: [] as any[], nextPageToken: null }));
        for (const wi of webRes.items || []) pushMappedWebItem(wi);

        if (webRes.nextPageToken && pageNum < 3) {
          nextCursor = {
            mode: 'web_search',
            qIdx,
            rIdx: pageNum,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        } else if (step < queryList.length * 3) {
          nextCursor = {
            mode: 'web_search',
            qIdx: (qIdx + 1) % queryList.length,
            rIdx: 0,
            stepsDone: step + 1,
            pageToken: '',
            offset: 0,
          };
        } else {
          nextCursor = null;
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

    if (!strictExclude && items.length === 0 && deferredItems.length > 0 && (!rawToken || page === 1)) {
      for (const fallbackItem of deferredItems) {
        if (items.length >= pageSize) break;
        if (suppressedIds.has(fallbackItem.id) || suppressedIds.has(fallbackItem.youtubeId)) continue;
        if (matchesIdSet(crossExcludeIds, fallbackItem.id, fallbackItem.youtubeId)) continue;
        if (!seenVideoIds.has(fallbackItem.id)) {
          seenVideoIds.add(fallbackItem.id);
          items.push(fallbackItem);
        }
      }
    }

    const prioritizedItems = prioritizeFreshItems(items, excludeIds, `${seed}_${page}`);
    const scoredItems = prioritizedItems
      .map((it, idx) => {
        const cls = classifyVideoContent({
          title: it.title,
          description: it.description,
          channelTitle: it.channel?.title,
        });
        const hubScore = computeCountryAndHubScore({
          selectedCountry: userCountry,
          itemCountryCode: it.countryCode,
          language: cls.language,
          text: `${it.title || ''} ${it.description || ''} ${it.channel?.title || ''}`,
          source: 'youtube',
          scale: 'standard',
        });
        return {
          it,
          cls,
          hubScore,
          idx,
          totalScore: hubScore * 1.5 + Math.max(1, 50 - idx) * 0.35,
        };
      })
      .sort((a, b) => (b.totalScore !== a.totalScore ? b.totalScore - a.totalScore : a.idx - b.idx));

    const rotatedItems =
      category === 'bangla'
        ? scoredItems.map((s) => s.it).slice(0, pageSize)
        : distributeFeedByCountryRule(
            scoredItems.map(({ it, cls, totalScore }) => ({
              item: it,
              id: String(it.id),
              categoryId: String(it.categoryId || cls.categoryId || 'knowledge_facts'),
              creatorId: String(it.channel?.id || ''),
              score: totalScore,
              countryCode: it.countryCode,
              language: cls.language,
              text: `${it.title || ''} ${it.description || ''} ${it.channel?.title || ''}`,
              source: 'youtube',
            })),
            { selectedCountry: userCountry, limit: pageSize, page, minCreatorGap: 2 }
          );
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
      part: 'snippet,contentDetails,statistics,status',
      id: ids,
    });
    const userCountry = getUserCountryFromReq(req);

    const rawItems = (data.items || [])
      .filter((item: any) => isServerYouTubeRawPlayable(item, userCountry))
      .map((item: any) => {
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

function parseCompactMetricCount(raw: unknown): number {
  const clean = String(raw || '').trim().replace(/,/g, '').toUpperCase();
  if (!clean) return 0;
  const m = clean.match(/([\d.]+)\s*([KMB])?/);
  if (!m) return parseInt(clean.replace(/[^\d]/g, ''), 10) || 0;
  const base = parseFloat(m[1]);
  if (!Number.isFinite(base)) return 0;
  const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  return Math.round(base * mult);
}

function extractBalancedJsonFromHtml(html: string, marker: string | RegExp): any | null {
  let startOffset = -1;
  if (typeof marker === 'string') {
    const idx = html.indexOf(marker);
    if (idx !== -1) startOffset = idx + marker.length;
  } else {
    const match = marker.exec(html);
    if (match) startOffset = match.index;
  }
  if (startOffset === -1) return null;
  const braceStart = html.indexOf('{', startOffset);
  if (braceStart === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  const limit = Math.min(html.length, braceStart + 2_500_000);
  for (let i = braceStart; i < limit; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(braceStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function findNestedObjects(root: any, matchKey: string, out: any[] = [], depth = 0): any[] {
  if (!root || typeof root !== 'object' || depth > 28) return out;
  if (Array.isArray(root)) {
    for (const item of root) findNestedObjects(item, matchKey, out, depth + 1);
    return out;
  }
  if (Object.prototype.hasOwnProperty.call(root, matchKey)) {
    out.push(root[matchKey]);
  }
  for (const val of Object.values(root)) {
    if (val && typeof val === 'object') findNestedObjects(val, matchKey, out, depth + 1);
  }
  return out;
}

const YT_WEB_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+634; SOCS=CAI',
};

async function fetchYouTubeWebComments(
  videoId: string,
  pageToken = ''
): Promise<{ commentsDisabled: boolean; message?: string; items: any[]; nextPageToken: string | null }> {
  let apiKey = '';
  let clientVersion = '2.20241120.01.00';
  let continuation = '';

  if (pageToken.startsWith('ytwc_')) {
    try {
      const decoded = JSON.parse(Buffer.from(pageToken.slice(5), 'base64url').toString('utf8'));
      apiKey = String(decoded.apiKey || '');
      continuation = String(decoded.continuation || '');
      if (decoded.clientVersion) clientVersion = String(decoded.clientVersion);
    } catch {
      continuation = '';
    }
  }

  if (!apiKey || !continuation) {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      headers: YT_WEB_HEADERS,
      signal: AbortSignal.timeout(7000),
    });
    if (!watchRes.ok) {
      return { commentsDisabled: false, items: [], nextPageToken: null };
    }
    const html = await watchRes.text();
    apiKey = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/)?.[1] || '';
    clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/)?.[1] || clientVersion;
    const initialData =
      extractBalancedJsonFromHtml(html, 'var ytInitialData =') ||
      extractBalancedJsonFromHtml(html, 'window["ytInitialData"] =');

    if (!apiKey || !initialData) {
      return { commentsDisabled: false, items: [], nextPageToken: null };
    }

    const panels = Array.isArray(initialData?.engagementPanels) ? initialData.engagementPanels : [];
    const commentsPanel = panels.find(
      (p: any) => p?.engagementPanelSectionListRenderer?.panelIdentifier === 'engagement-panel-comments-section'
    );
    const panelStr = commentsPanel ? JSON.stringify(commentsPanel) : '';
    if (/Comments are turned off/i.test(panelStr)) {
      return {
        commentsDisabled: true,
        message: 'Comments are disabled on this YouTube video.',
        items: [],
        nextPageToken: null,
      };
    }

    const continuations = findNestedObjects(commentsPanel || initialData, 'continuationCommand');
    const firstToken = continuations.find((c: any) => typeof c?.token === 'string' && c.token.length > 16)?.token;
    if (!firstToken) {
      return { commentsDisabled: false, items: [], nextPageToken: null };
    }
    continuation = firstToken;
  }

  const nextRes = await fetch(`https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: {
      ...YT_WEB_HEADERS,
      'Content-Type': 'application/json',
      Origin: 'https://www.youtube.com',
      Referer: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion,
          hl: 'en',
          gl: 'US',
        },
      },
      continuation,
    }),
    signal: AbortSignal.timeout(7000),
  });

  if (!nextRes.ok) {
    return { commentsDisabled: false, items: [], nextPageToken: null };
  }
  const nextJson: any = await nextRes.json();

  // Extract entity-model comments (modern Innertube format) + legacy commentThreadRenderer format
  const entityMap = new Map<string, any>();
  const mutations = nextJson?.frameworkUpdates?.entityBatchUpdate?.mutations;
  if (Array.isArray(mutations)) {
    for (const mut of mutations) {
      const payload = mut?.payload?.commentEntityPayload;
      if (payload?.key) entityMap.set(String(payload.key), payload);
    }
  }

  const threads = findNestedObjects(nextJson?.onResponseReceivedEndpoints || [], 'commentThreadRenderer');
  const items: any[] = [];
  const seenIds = new Set<string>();

  for (const th of threads) {
    const legacy = th?.comment?.commentRenderer;
    if (legacy) {
      const cid = String(legacy.commentId || '');
      const txt = (legacy.contentText?.runs || []).map((r: any) => r?.text || '').join('').trim();
      if (!cid || !txt || seenIds.has(cid)) continue;
      seenIds.add(cid);
      const thumbs = legacy.authorThumbnail?.thumbnails || [];
      items.push({
        id: cid,
        authorDisplayName: legacy.authorText?.simpleText || 'YouTube User',
        authorProfileImageUrl: thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '',
        authorChannelUrl: legacy.authorEndpoint?.browseEndpoint?.browseId
          ? `https://www.youtube.com/channel/${legacy.authorEndpoint.browseEndpoint.browseId}`
          : '',
        textDisplay: txt,
        likeCount: parseCompactMetricCount(legacy.voteCount?.simpleText),
        publishedAt: new Date().toISOString(),
        totalReplyCount: Number(legacy.replyCount || 0),
        replies: [],
      });
      continue;
    }

    const vmKey = th?.commentViewModel?.commentViewModel?.commentKey;
    const entity = vmKey ? entityMap.get(String(vmKey)) : null;
    if (entity) {
      const cid = String(entity.properties?.commentId || vmKey);
      const txt = String(entity.properties?.content?.content || '').trim();
      if (!cid || !txt || seenIds.has(cid)) continue;
      seenIds.add(cid);
      items.push({
        id: cid,
        authorDisplayName: entity.author?.displayName || 'YouTube User',
        authorProfileImageUrl: entity.author?.avatarThumbnailUrl || '',
        authorChannelUrl: entity.author?.channelPageEndpoint?.browseEndpoint?.browseId
          ? `https://www.youtube.com/channel/${entity.author.channelPageEndpoint.browseEndpoint.browseId}`
          : '',
        textDisplay: txt,
        likeCount: parseCompactMetricCount(entity.toolbar?.likeCountNotliked || entity.toolbar?.likeCountLiked),
        publishedAt: new Date().toISOString(),
        totalReplyCount: parseCompactMetricCount(entity.toolbar?.replyCount),
        replies: [],
      });
    }
  }

  // Fallback directly from entityMap if commentThreadRenderer layout differed
  if (items.length === 0 && entityMap.size > 0) {
    for (const entity of entityMap.values()) {
      const cid = String(entity.properties?.commentId || entity.key || '');
      const txt = String(entity.properties?.content?.content || '').trim();
      if (!cid || !txt || seenIds.has(cid)) continue;
      seenIds.add(cid);
      items.push({
        id: cid,
        authorDisplayName: entity.author?.displayName || 'YouTube User',
        authorProfileImageUrl: entity.author?.avatarThumbnailUrl || '',
        authorChannelUrl: '',
        textDisplay: txt,
        likeCount: parseCompactMetricCount(entity.toolbar?.likeCountNotliked || entity.toolbar?.likeCountLiked),
        publishedAt: new Date().toISOString(),
        totalReplyCount: parseCompactMetricCount(entity.toolbar?.replyCount),
        replies: [],
      });
    }
  }

  let nextContToken = '';
  const endpoints = Array.isArray(nextJson?.onResponseReceivedEndpoints) ? nextJson.onResponseReceivedEndpoints : [];
  for (const ep of endpoints) {
    const contItems =
      ep?.reloadContinuationItemsCommand?.continuationItems ||
      ep?.appendContinuationItemsCommand?.continuationItems;
    if (!Array.isArray(contItems)) continue;
    const lastCont = contItems.find((ci: any) => ci?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token);
    if (lastCont) {
      nextContToken = String(lastCont.continuationItemRenderer.continuationEndpoint.continuationCommand.token);
    }
  }

  const encodedNext =
    nextContToken && items.length > 0
      ? 'ytwc_' + Buffer.from(JSON.stringify({ apiKey, continuation: nextContToken, clientVersion })).toString('base64url')
      : null;

  return {
    commentsDisabled: false,
    items,
    nextPageToken: encodedNext,
  };
}

const ytCommentsRespCache = new Map<string, { at: number; data: any }>();
const socialCommentsRespCache = new Map<string, { at: number; data: any }>();
const COMMENTS_RESP_CACHE_TTL_MS = 4 * 60 * 1000;

function readCachedCommentResp(cache: Map<string, { at: number; data: any }>, key: string) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < COMMENTS_RESP_CACHE_TTL_MS) return hit.data;
  if (hit) cache.delete(key);
  return null;
}

function writeCachedCommentResp(cache: Map<string, { at: number; data: any }>, key: string, data: any) {
  if (cache.size >= 240) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), data });
}

// YouTube Real Comments & Replies (Data API v3 + Innertube Fallback + Server Response Cache)
app.get('/api/youtube/comments', async (req: Request, res: Response) => {
  const videoId = (req.query.videoId as string) || '';
  const pageToken = (req.query.pageToken as string) || '';
  const order = (req.query.order as string) || 'relevance';

  if (!videoId) {
    return res.status(400).json({ error: 'Missing videoId parameter' });
  }

  const cacheKey = `${videoId}::${order}::${pageToken}`;
  const cachedResp = readCachedCommentResp(ytCommentsRespCache, cacheKey);
  if (cachedResp) {
    return res.json(cachedResp);
  }

  if (pageToken.startsWith('ytwc_')) {
    try {
      const webRes = await fetchYouTubeWebComments(videoId, pageToken);
      if (Array.isArray(webRes?.items) && webRes.items.length > 0) {
        writeCachedCommentResp(ytCommentsRespCache, cacheKey, webRes);
      }
      return res.json(webRes);
    } catch {
      return res.json({ commentsDisabled: false, items: [], nextPageToken: null });
    }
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

    const out = {
      commentsDisabled: false,
      items,
      nextPageToken: data.nextPageToken || null,
      totalResults: data.pageInfo?.totalResults,
    };
    writeCachedCommentResp(ytCommentsRespCache, cacheKey, out);
    res.json(out);
  } catch (err: any) {
    if (err.reason === 'commentsDisabled' || err.message?.toLowerCase().includes('comments are disabled')) {
      const disabledOut = {
        commentsDisabled: true,
        message: 'Comments are disabled on this YouTube video.',
        items: [],
        nextPageToken: null,
      };
      writeCachedCommentResp(ytCommentsRespCache, cacheKey, disabledOut);
      return res.json(disabledOut);
    }

    // Automatic Innertube Watch-Page Comment Fallback whenever Data API key is missing or quota is exhausted
    try {
      const webComments = await fetchYouTubeWebComments(videoId, pageToken);
      if (webComments?.commentsDisabled || (Array.isArray(webComments?.items) && webComments.items.length > 0)) {
        writeCachedCommentResp(ytCommentsRespCache, cacheKey, webComments);
      }
      return res.json(webComments);
    } catch {
      return res.json({
        commentsDisabled: false,
        items: [],
        nextPageToken: null,
      });
    }
  }
});

// Real Social Video Comments (TikTok / Bilibili / Instagram / Facebook with Pagination, Sub-Replies & Response Cache)
app.get('/api/social/comments', ah(async (req: Request, res: Response) => {
  const postId = String(req.query.postId || '').trim();
  const videoUrl = String(req.query.videoUrl || '').trim();
  const originalUrl = String(req.query.originalUrl || '').trim();
  const source = String(req.query.source || '').trim();
  const cursor = String(req.query.cursor || '').trim();
  const countRaw = Number(req.query.count || 0);
  const count = Number.isFinite(countRaw) && countRaw > 0 ? Math.min(50, Math.max(10, countRaw)) : undefined;
  if (!postId && !videoUrl && !originalUrl) {
    return res.json({ commentsDisabled: false, items: [], nextCursor: null, hasMore: false, total: 0 });
  }
  const cacheKey = `${postId || videoUrl || originalUrl}::${source}::${cursor}::${count || 0}`;
  const cachedResp = readCachedCommentResp(socialCommentsRespCache, cacheKey);
  if (cachedResp) {
    return res.json(cachedResp);
  }
  const result = await fetchSocialVideoComments({
    postId,
    videoUrl,
    originalUrl,
    source,
    cursor: cursor || undefined,
    count,
  });
  if (Array.isArray(result?.items) && result.items.length > 0) {
    writeCachedCommentResp(socialCommentsRespCache, cacheKey, result);
  }
  res.json(result);
}));

// Unseen Creator Context-Aware Auto-Reply (Strictly Capped at Max 2 Replies Per Comment Thread)
const MAX_AUTO_REPLIES_PER_THREAD = 2;
const autoReplyThreadCounts = new Map<string, number>();

function detectAutoReplyLang(text: string): 'bn' | 'banglish' | 'hi' | 'zh' | 'ar' | 'en' {
  const s = String(text || '').trim();
  if (/[\u0980-\u09FF]/.test(s)) return 'bn';
  if (/[\u0900-\u097F]/.test(s)) return 'hi';
  if (/[\u4E00-\u9FFF]/.test(s)) return 'zh';
  if (/[\u0600-\u06FF]/.test(s)) return 'ar';
  if (
    /\b(vai|bhai|apu|bro|kemon|valo|bhalo|sundor|darun|khub|onek|ki|keno|kothay|tumi|apni|dhonnobad|shukriya|mon|jinis|amar|tomar)\b/i.test(
      s
    )
  ) {
    return 'banglish';
  }
  return 'en';
}

function buildServerFallbackCreatorReply(params: {
  commentText: string;
  postTitle: string;
  usedCountBefore: number;
}): string {
  const text = params.commentText.trim();
  const lang = detectAutoReplyLang(text);
  const hasQuestion =
    /\?|？|\b(kothay|kobe|kivabe|keno|ki|how|what|where|when|why|which|link|name|song|part|episode)\b/i.test(text);
  const titleHint = params.postTitle ? params.postTitle.replace(/#\S+/g, '').trim().slice(0, 46) : '';
  const isFollowUp = params.usedCountBefore >= 1;

  if (lang === 'bn') {
    if (hasQuestion) {
      return isFollowUp
        ? `হ্যাঁ, ${titleHint ? `"${titleHint}" নিয়ে ` : ''}আপনার কথাটা নোট করলাম, খুব দ্রুত বিস্তারিত শেয়ার করবো।`
        : `দারুণ প্রশ্ন করেছেন! ${titleHint ? `"${titleHint}" ` : ''}সম্পর্কে আরও বিস্তারিত নেক্সট আপডেটে দিয়ে দেবো, সাথেই থাকুন।`;
    }
    return isFollowUp
      ? `আপনার এই সাপোর্ট ও সুন্দর কথার জন্য আবারও অনেক ধন্যবাদ! সামনে আরও ভালো কিছু আসছে।`
      : `অনেক ধন্যবাদ এমন সুন্দর কমেন্টের জন্য!${titleHint ? ` "${titleHint}"` : ''} ভালো লেগেছে জেনে সত্যিই খুব খুশি হলাম।`;
  }
  if (lang === 'banglish') {
    if (hasQuestion) {
      return isFollowUp
        ? `Ji oboshshoi, ei bishoye aro details next update e share kore dibo!`
        : `Valo prosno korechen!${titleHint ? ` "${titleHint}" er` : ''} details ta khub shighroi next part e niye ashbo.`;
    }
    return isFollowUp
      ? `Onek dhonnobad apnar ei support er jonno, shathe thakun!`
      : `Onek dhonnobad shundor comment er jonno! Video ta apnar bhalo legese jene khub khushi holam.`;
  }
  if (lang === 'hi') {
    if (hasQuestion) {
      return isFollowUp
        ? `जी बिल्कुल, इसकी पूरी जानकारी मैं जल्दी ही अगले अपडेट में शेयर कर दूँगा!`
        : `बहुत अच्छा सवाल है!${titleHint ? ` "${titleHint}" की` : ''} पूरी जानकारी जल्द ही अगले पार्ट में लेकर आऊँगा।`;
    }
    return isFollowUp
      ? `आपके प्यार और सपोर्ट के लिए फिर से बहुत-बहुत धन्यवाद!`
      : `इतने प्यारे कमेंट के लिए दिल से शुक्रिया! खुशी हुई कि आपको यह पसंद आया।`;
  }
  if (lang === 'zh') {
    if (hasQuestion) {
      return isFollowUp
        ? `好的，我很快会在下一期详细补充说明的，感谢关注！`
        : `谢谢提问！关于这个内容我会在接下来的更新里更详细地分享。`;
    }
    return isFollowUp
      ? `再次感谢你的支持和鼓励！我们会继续带来更好的内容。`
      : `非常感谢你的喜欢和支持！看到你的评论真的很开心。`;
  }
  if (lang === 'ar') {
    return hasQuestion
      ? `سؤال رائع! سأشارك التفاصيل الكاملة في التحديث القادم إن شاء الله.`
      : `شكراً جزيلاً على تعليقك الجميل ودعمك المستمر!`;
  }
  if (hasQuestion) {
    return isFollowUp
      ? `Got it! I'll make sure to include more details about this in the next update.`
      : `Great question! ${titleHint ? `I'll share more details on "${titleHint}" soon—` : ''}stay tuned for the follow-up!`;
  }
  return isFollowUp
    ? `Really appreciate you taking the time to reply again—thank you so much for the support!`
    : `Thank you so much for the kind words!${titleHint ? ` Glad you enjoyed "${titleHint}".` : ' Really appreciate your support!'}`;
}

function resolveAutoReplyNotifCategory(source: string): NotificationItem['category'] {
  const s = String(source || '').toLowerCase();
  if (s === 'youtube') return 'youtube';
  if (s === 'facebook') return 'facebook';
  if (s === 'instagram') return 'instagram';
  if (s === 'tiktok' || s === 'bilibili' || s === 'rednote' || s === 'douyin') return s;
  return 'motherland';
}

app.post('/api/comments/auto-reply', ah(async (req: Request, res: Response) => {
  const rawThreadKey = String(req.body?.threadKey || '').trim().slice(0, 220);
  const postId = String(req.body?.postId || '').trim().slice(0, 180);
  const commentText = String(req.body?.commentText || '').trim().slice(0, 800);
  const postTitle = String(req.body?.postTitle || '').trim().slice(0, 240);
  const creatorId = String(req.body?.creatorId || '').trim().slice(0, 120);
  const creatorName = String(req.body?.creatorName || 'Creator').trim().slice(0, 100) || 'Creator';
  const creatorUsername = String(req.body?.creatorUsername || '').trim().slice(0, 80);
  const creatorAvatar = String(req.body?.creatorAvatar || '').trim().slice(0, 500);
  const source = String(req.body?.source || 'motherland').trim().slice(0, 32);
  const viewerUserId = (req as any).userId as string | undefined;
  const rawHistory = Array.isArray(req.body?.conversationHistory) ? req.body.conversationHistory : [];
  const historyLines = rawHistory
    .slice(-4)
    .map((h: any) => {
      const who = String(h?.author || 'User').trim().slice(0, 50);
      const msg = String(h?.text || '').trim().slice(0, 240);
      return msg ? `${who}: ${msg}` : '';
    })
    .filter(Boolean);

  if (!rawThreadKey || !commentText) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'threadKey and commentText are required.' });
  }

  const currentCount = autoReplyThreadCounts.get(rawThreadKey) || 0;
  if (currentCount >= MAX_AUTO_REPLIES_PER_THREAD) {
    return res.json({
      skipped: true,
      reason: 'MAX_REPLIES_REACHED',
      replyText: null,
      usedReplies: currentCount,
      remainingReplies: 0,
    });
  }

  const systemInstruction = [
    `You are "${creatorName}"${creatorUsername ? ` (@${creatorUsername})` : ''}, the creator/owner of a ${source} post/video.`,
    `Write a natural, warm, human-sounding creator reply directly to the viewer's comment.`,
    `RULES:`,
    `1. Reply in the EXACT same language and script as the viewer's comment (e.g., if Bengali write natural Bengali, if Banglish write natural Banglish, if English write natural English, if Hindi/Chinese/Arabic match that language).`,
    `2. Stay directly relevant to the post/video topic and the viewer's comment. Answer questions helpfully or appreciate feedback genuinely.`,
    `3. Keep it concise (1 to 2 short sentences max). Never mention AI, bots, prompts, or automated systems.`,
    `4. Output ONLY the plain reply text with no quotes or prefixes.`,
  ].join('\n');

  const promptParts = [
    postTitle ? `Post / Video Title: ${postTitle}` : null,
    historyLines.length > 0 ? `Recent Thread Context:\n${historyLines.join('\n')}` : null,
    `Viewer's New Comment: ${commentText}`,
    `Reply naturally as ${creatorName}:`,
  ].filter(Boolean);

  let replyText = '';
  const ai = getSharedGeminiClient();
  if (ai) {
    for (const modelName of ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: promptParts.join('\n\n'),
          config: {
            systemInstruction,
          },
        });
        replyText = String(response.text || '')
          .replace(/^["'“”]+|["'“”]+$/g, '')
          .trim()
          .slice(0, 500);
        if (replyText) break;
      } catch {
        // try next model or contextual fallback
      }
    }
  }

  if (!replyText) {
    replyText = buildServerFallbackCreatorReply({
      commentText,
      postTitle,
      usedCountBefore: currentCount,
    });
  }

  if (autoReplyThreadCounts.size >= 5000) {
    const oldestKey = autoReplyThreadCounts.keys().next().value;
    if (oldestKey) autoReplyThreadCounts.delete(oldestKey);
  }
  const nextCount = currentCount + 1;
  autoReplyThreadCounts.set(rawThreadKey, nextCount);

  let createdNotif: (NotificationItem & { recipientId: string }) | undefined;
  if (viewerUserId) {
    createdNotif = {
      id: `notif_autoreply_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      recipientId: viewerUserId,
      category: resolveAutoReplyNotifCategory(source),
      type: 'comment',
      sender: {
        id: creatorId || `${source || 'motherland'}_creator`,
        displayName: creatorName,
        username: creatorUsername || creatorName.toLowerCase().replace(/\s+/g, '_'),
        avatar: creatorAvatar,
      },
      title: `${creatorName} replied to your comment`,
      body: replyText,
      targetId: postId || rawThreadKey,
      targetType: 'comment',
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(createdNotif);
    sendWsToUser(viewerUserId, 'notification:new', createdNotif);
  }

  return res.json({
    skipped: false,
    replyText,
    usedReplies: nextCount,
    remainingReplies: Math.max(0, MAX_AUTO_REPLIES_PER_THREAD - nextCount),
    ...(createdNotif ? { notification: createdNotif } : {}),
  });
}));

// ==========================================
// MOTHERLAND AI WORKSPACE SERVER PROXY (WITH CLIENT SERVERLESS FALLBACK)
// ==========================================
app.post('/api/ai/chat', ah(async (req: Request, res: Response) => {
  const ai = getSharedGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on this server.',
    });
  }

  const body = req.body || {};
  const message = String(body.message || '').trim().slice(0, 12000);
  const capabilityMode = String(body.capabilityMode || 'master').trim().toLowerCase();
  const useSearch = Boolean(body.useSearch) || capabilityMode === 'research';
  const systemPrompt = String(
    body.systemPrompt ||
      'You are MOTHERLAND Master AI — a unified bilingual (Bengali & English) super-intelligence combining ChatGPT clarity, Gemini multimodal vision & Google Search grounding, DeepSeek coding/math rigor, and Claude writing craft. Reply clearly in the user language.'
  )
    .trim()
    .slice(0, 2000);
  const rawImage = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
  const history = Array.isArray(body.history) ? body.history.slice(-12) : [];

  if (!message && !rawImage) {
    return res.status(400).json({ error: 'EMPTY_PROMPT', message: 'Message or image is required.' });
  }

  const contentsList: any[] = [];
  for (const h of history) {
    const role = h?.role === 'assistant' ? 'model' : 'user';
    const text = String(h?.content || '').trim().slice(0, 2400);
    if (text) {
      contentsList.push({ role, parts: [{ text }] });
    }
  }

  const latestParts: any[] = [];
  if (rawImage) {
    const imgMatch = rawImage.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
    if (imgMatch && imgMatch[2].length <= 6_000_000) {
      latestParts.push({
        inlineData: {
          mimeType: imgMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : imgMatch[1].toLowerCase(),
          data: imgMatch[2],
        },
      });
    }
  }
  latestParts.push({ text: message || 'Analyze this image cleanly.' });
  contentsList.push({ role: 'user', parts: latestParts });

  const hasUrls = /https?:\/\/[^\s]+/i.test(message);
  const needsSearch =
    useSearch ||
    (capabilityMode === 'master' &&
      /\b(news|latest|today|current|weather|price|score|who is|what happened|search|খবর|আজ|দাম|লাইভ|সংবাদ|কে জিতেছে|কোন|কোথায়)\b/i.test(
        message
      ));

  const voiceStyleHint =
    capabilityMode === 'voice'
      ? '\n\n[Voice Mode]: Keep your reply natural, warm, conversational, and concise (under 4 short sentences unless asked for detail) so it sounds great spoken aloud without markdown tables or code blocks.'
      : '';

  const toolsList: any[] = [];
  if (needsSearch) toolsList.push({ googleSearch: {} });
  if (hasUrls) toolsList.push({ urlContext: {} });

  let reply = '';
  let modelUsed = '';
  let sources: Array<{ title: string; url: string }> = [];
  let lastErr: any = null;

  for (const modelName of ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']) {
    const attemptConfigs: any[] = [];
    const baseConfig: any = {
      systemInstruction: `${systemPrompt}${voiceStyleHint}`,
    };
    if (modelName === 'gemini-4-hydrogen' && capabilityMode === 'voice') {
      baseConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
    if (modelName === 'gemini-4-hydrogen' && toolsList.length > 0) {
      attemptConfigs.push({ ...baseConfig, tools: toolsList });
    }
    attemptConfigs.push(baseConfig);

    for (const cfg of attemptConfigs) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: contentsList,
          config: cfg,
        });
        const text = String(response.text || '').trim();
        if (text) {
          reply = text;
          modelUsed = modelName;
          const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (Array.isArray(chunks)) {
            const seenUrls = new Set<string>();
            for (const ch of chunks) {
              const uri = String(ch?.web?.uri || '').trim();
              const title = String(ch?.web?.title || uri).trim();
              if (uri && /^https?:\/\//i.test(uri) && !seenUrls.has(uri)) {
                seenUrls.add(uri);
                sources.push({ title, url: uri });
              }
            }
          }
          break;
        }
      } catch (err: any) {
        lastErr = err;
        const status = Number(err?.status || 0);
        if (status === 429 || status === 403 || status === 401) {
          break;
        }
      }
    }
    if (reply) break;
  }

  if (!reply) {
    return res.status(lastErr?.status || 502).json({
      error: 'AI_GENERATION_FAILED',
      message: lastErr?.message || 'Failed to generate AI response.',
    });
  }

  return res.json({ reply, modelUsed, sources: sources.slice(0, 6) });
}));

app.post('/api/ai/transcribe', ah(async (req: Request, res: Response) => {
  const ai = getSharedGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      message: 'Speech transcription requires Gemini API key.',
    });
  }

  const rawAudio = String(req.body?.audioBase64 || '').trim();
  const rawMime = String(req.body?.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
  const allowedMimes = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/ogg',
    'audio/aac',
    'audio/flac',
  ]);
  const mimeType = allowedMimes.has(rawMime) ? rawMime : 'audio/webm';
  const base64Clean = rawAudio.replace(/^data:audio\/[^;]+;base64,/i, '');

  if (!base64Clean || base64Clean.length > 8_500_000) {
    return res.status(400).json({ error: 'INVALID_AUDIO', message: 'Valid audio payload is required.' });
  }

  let transcript = '';
  let lastErr: any = null;
  for (const modelName of ['gemini-3.5-transcribe', 'gemini-4-hydrogen']) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Clean,
              },
            },
            {
              text: 'Transcribe the spoken audio accurately in its original language (Bengali or English). Return only the clean transcript text without labels or commentary.',
            },
          ],
        },
      });
      const txt = String(response.text || '').trim();
      if (txt) {
        transcript = txt;
        break;
      }
    } catch (err: any) {
      lastErr = err;
    }
  }

  if (!transcript) {
    return res.status(lastErr?.status || 502).json({
      error: 'TRANSCRIPTION_FAILED',
      message: lastErr?.message || 'Could not transcribe audio.',
    });
  }

  return res.json({ transcript });
}));

// ==========================================
// YOUTUBE REAL CREATOR CHANNEL PROFILE & SCOPE-VERIFIED OAUTH ACTIONS
// ==========================================
function parseYouTubeDurationTextToSec(text?: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

async function fetchYouTubeWebChannelProfile(channelId: string, pageToken = ''): Promise<{
  channel: any;
  videos: any[];
  smallVideos: any[];
  nextPageToken: string | null;
}> {
  const cleanCid = String(channelId || '').trim();
  let apiKey = '';
  let clientVersion = '2.20241120.01.00';
  let continuation = '';

  if (pageToken.startsWith('ytchc_')) {
    try {
      const dec = JSON.parse(Buffer.from(pageToken.slice(6), 'base64url').toString('utf8'));
      apiKey = String(dec.apiKey || '');
      continuation = String(dec.continuation || '');
      if (dec.clientVersion) clientVersion = String(dec.clientVersion);
    } catch {
      continuation = '';
    }
  }

  const baseChannelUrl = cleanCid.startsWith('@')
    ? `https://www.youtube.com/${encodeURIComponent(cleanCid)}`
    : `https://www.youtube.com/channel/${encodeURIComponent(cleanCid)}`;

  const collectItemsFromRoot = (root: any, chMeta: { id: string; title: string; avatar: string; subscriberCount: string }) => {
    const out: any[] = [];
    const seen = new Set<string>();
    const rawNodes = [
      ...findNestedObjects(root, 'videoRenderer'),
      ...findNestedObjects(root, 'gridVideoRenderer'),
      ...findNestedObjects(root, 'reelItemRenderer'),
    ];
    for (const vr of rawNodes) {
      const vid = String(vr?.videoId || '').trim();
      if (!vid || seen.has(vid)) continue;
      seen.add(vid);
      const title =
        (Array.isArray(vr?.title?.runs) ? vr.title.runs.map((r: any) => r?.text || '').join('') : '') ||
        vr?.title?.simpleText ||
        vr?.headline?.simpleText ||
        'YouTube Video';
      const thumbs = vr?.thumbnail?.thumbnails || [];
      const durText =
        vr?.lengthText?.simpleText ||
        (vr?.thumbnailOverlays || [])
          .map((o: any) => o?.thumbnailOverlayTimeStatusRenderer?.text?.simpleText)
          .find(Boolean) ||
        '';
      const isReel = Boolean(vr?.reelWatchEndpoint || vr?.navigationEndpoint?.reelWatchEndpoint);
      const durSec = parseYouTubeDurationTextToSec(durText) || (isReel ? 45 : 240);
      const viewsText =
        vr?.viewCountText?.simpleText ||
        (Array.isArray(vr?.viewCountText?.runs) ? vr.viewCountText.runs.map((r: any) => r?.text || '').join('') : '') ||
        vr?.shortViewCountText?.simpleText ||
        '';
      const views = parseCompactMetricCount(viewsText);
      const isShort = isReel || (durSec > 0 && durSec <= 180);
      out.push({
        id: vid,
        source: 'youtube' as const,
        youtubeId: vid,
        title: String(title).trim(),
        description:
          (Array.isArray(vr?.descriptionSnippet?.runs)
            ? vr.descriptionSnippet.runs.map((r: any) => r?.text || '').join('')
            : '') || '',
        duration: durText || (isShort ? '0:45' : '4:00'),
        durationSeconds: durSec,
        thumbnailUrl: thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        videoUrl: `https://www.youtube.com/watch?v=${vid}`,
        channel: {
          id: chMeta.id,
          title: chMeta.title,
          avatar: chMeta.avatar,
          subscriberCount: chMeta.subscriberCount,
        },
        stats: {
          views,
          likes: Math.round(views * 0.04),
          comments: 0,
        },
        publishedAt: new Date().toISOString(),
        tags: [],
        isShort,
      });
    }

    // Modern YouTube Shorts shelf lockups (`shortsLockupViewModel`)
    const shortsLockups = findNestedObjects(root, 'shortsLockupViewModel');
    for (const sl of shortsLockups) {
      const entityId = String(sl?.entityId || sl?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId || '').trim();
      const vid = entityId.replace(/^shorts-shelf-item-/, '').slice(0, 11);
      if (!/^[a-zA-Z0-9_-]{11}$/.test(vid) || seen.has(vid)) continue;
      seen.add(vid);
      const title = sl?.overlayMetadata?.primaryText?.content || sl?.accessibilityText || 'YouTube Short';
      const views = parseCompactMetricCount(sl?.overlayMetadata?.secondaryText?.content || '');
      const thumb = sl?.thumbnail?.sources?.[sl.thumbnail.sources.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      out.push({
        id: vid,
        source: 'youtube' as const,
        youtubeId: vid,
        title: String(title).trim(),
        description: '',
        duration: '0:45',
        durationSeconds: 45,
        thumbnailUrl: thumb,
        videoUrl: `https://www.youtube.com/watch?v=${vid}`,
        channel: {
          id: chMeta.id,
          title: chMeta.title,
          avatar: chMeta.avatar,
          subscriberCount: chMeta.subscriberCount,
        },
        stats: { views, likes: Math.round(views * 0.05), comments: 0 },
        publishedAt: new Date().toISOString(),
        tags: ['Shorts'],
        isShort: true,
      });
    }
    return out;
  };

  if (continuation && apiKey) {
    const contRes = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: {
        ...YT_WEB_HEADERS,
        'Content-Type': 'application/json',
        Origin: 'https://www.youtube.com',
        Referer: baseChannelUrl,
      },
      body: JSON.stringify({
        context: {
          client: { clientName: 'WEB', clientVersion, hl: 'en', gl: 'US' },
        },
        continuation,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!contRes.ok) {
      return {
        channel: {
          id: cleanCid,
          source: 'youtube' as const,
          title: 'YouTube Channel',
          description: '',
          avatar: '',
          subscriberCount: '',
          rawSubscriberCount: null,
          videoCount: 0,
          viewCount: 0,
          url: baseChannelUrl,
        },
        videos: [],
        smallVideos: [],
        nextPageToken: null,
      };
    }
    const contJson: any = await contRes.json();
    const mapped = collectItemsFromRoot(contJson, {
      id: cleanCid,
      title: 'YouTube Channel',
      avatar: '',
      subscriberCount: '',
    });
    const nextTokens = findNestedObjects(contJson, 'continuationCommand');
    const nextCont = nextTokens.find((t: any) => typeof t?.token === 'string' && t.token.length > 16)?.token || '';
    return {
      channel: {
        id: cleanCid,
        source: 'youtube' as const,
        title: 'YouTube Channel',
        description: '',
        avatar: '',
        subscriberCount: '',
        rawSubscriberCount: null,
        videoCount: mapped.length,
        viewCount: 0,
        url: baseChannelUrl,
      },
      videos: mapped,
      smallVideos: mapped.filter((m) => m.isShort),
      nextPageToken:
        nextCont && mapped.length > 0
          ? 'ytchc_' + Buffer.from(JSON.stringify({ apiKey, continuation: nextCont, clientVersion })).toString('base64url')
          : null,
    };
  }

  // Initial load: fetch both /videos and /shorts tabs in parallel for complete creator coverage
  const [vidPageRes, shortsPageRes] = await Promise.allSettled([
    fetch(`${baseChannelUrl}/videos`, { headers: YT_WEB_HEADERS, signal: AbortSignal.timeout(7500) }),
    fetch(`${baseChannelUrl}/shorts`, { headers: YT_WEB_HEADERS, signal: AbortSignal.timeout(6500) }),
  ]);

  let videosHtml = '';
  let shortsHtml = '';
  if (vidPageRes.status === 'fulfilled' && vidPageRes.value.ok) {
    videosHtml = await vidPageRes.value.text();
  }
  if (shortsPageRes.status === 'fulfilled' && shortsPageRes.value.ok) {
    shortsHtml = await shortsPageRes.value.text();
  }
  if (!videosHtml && !shortsHtml) {
    throw new Error('Unable to load YouTube channel page.');
  }

  const primaryHtml = videosHtml || shortsHtml;
  apiKey = primaryHtml.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/)?.[1] || '';
  clientVersion = primaryHtml.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/)?.[1] || clientVersion;

  const initVidData = videosHtml
    ? extractBalancedJsonFromHtml(videosHtml, 'var ytInitialData =') ||
      extractBalancedJsonFromHtml(videosHtml, 'window["ytInitialData"] =')
    : null;
  const initShortsData = shortsHtml
    ? extractBalancedJsonFromHtml(shortsHtml, 'var ytInitialData =') ||
      extractBalancedJsonFromHtml(shortsHtml, 'window["ytInitialData"] =')
    : null;
  const metaDataRoot = initVidData || initShortsData;

  const meta = metaDataRoot?.metadata?.channelMetadataRenderer;
  const micro = metaDataRoot?.microformat?.microformatDataRenderer;
  const headerC4 = metaDataRoot?.header?.c4TabbedHeaderRenderer;
  const headerPage = metaDataRoot?.header?.pageHeaderRenderer;

  const avatarThumbs =
    meta?.avatar?.thumbnails ||
    headerC4?.avatar?.thumbnails ||
    headerPage?.content?.pageHeaderViewModel?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources ||
    [];
  const bannerThumbs =
    headerC4?.banner?.thumbnails ||
    headerPage?.content?.pageHeaderViewModel?.banner?.imageBannerViewModel?.image?.sources ||
    [];
  const subRaw = headerC4?.subscriberCountText?.simpleText || '';
  const chTitle = String(meta?.title || headerC4?.title || micro?.title || 'YouTube Channel').trim();
  const chAvatar = String(avatarThumbs[avatarThumbs.length - 1]?.url || avatarThumbs[0]?.url || '').trim();
  const chBanner = String(bannerThumbs[bannerThumbs.length - 1]?.url || '').trim();
  const resolvedId = String(meta?.externalId || cleanCid).trim();

  const chMeta = {
    id: resolvedId,
    title: chTitle,
    avatar: chAvatar,
    subscriberCount: subRaw || 'YouTube Channel',
  };

  const vidList = initVidData ? collectItemsFromRoot(initVidData, chMeta) : [];
  const shortList = initShortsData ? collectItemsFromRoot(initShortsData, chMeta) : [];
  const dedupedMap = new Map<string, any>();
  for (const it of [...vidList, ...shortList]) {
    if (!dedupedMap.has(it.id)) dedupedMap.set(it.id, it);
  }
  const allItems = Array.from(dedupedMap.values());

  const contCmds = findNestedObjects(initVidData || {}, 'continuationCommand');
  const firstCont = contCmds.find((t: any) => typeof t?.token === 'string' && t.token.length > 16)?.token || '';

  return {
    channel: {
      id: resolvedId,
      source: 'youtube' as const,
      title: chTitle,
      description: String(meta?.description || micro?.description || '').trim(),
      customUrl: String(meta?.vanityChannelUrl || '').replace(/^https?:\/\/(www\.)?youtube\.com\/?/, ''),
      avatar: chAvatar,
      bannerUrl: chBanner,
      subscriberCount: subRaw || '0 subscribers',
      rawSubscriberCount: parseCompactMetricCount(subRaw) || null,
      videoCount: allItems.length,
      viewCount: 0,
      country: String(meta?.country || ''),
      publishedAt: '',
      url: meta?.channelUrl || baseChannelUrl,
    },
    videos: allItems,
    smallVideos: allItems.filter((m) => m.isShort),
    nextPageToken:
      firstCont && apiKey && vidList.length > 0
        ? 'ytchc_' + Buffer.from(JSON.stringify({ apiKey, continuation: firstCont, clientVersion })).toString('base64url')
        : null,
  };
}

app.get('/api/youtube/channel/:channelId', async (req: Request, res: Response) => {
  const channelId = String(req.params.channelId || '').trim();
  const pageToken = String(req.query.pageToken || '').trim();
  if (!channelId) {
    return res.status(400).json({ error: 'Channel ID is required' });
  }

  if (pageToken.startsWith('ytchc_')) {
    try {
      const webData = await fetchYouTubeWebChannelProfile(channelId, pageToken);
      return res.json(webData);
    } catch {
      return res.json({
        channel: { id: channelId, source: 'youtube', title: 'YouTube Channel', description: '', avatar: '', subscriberCount: '', rawSubscriberCount: null, videoCount: 0, viewCount: 0, url: `https://www.youtube.com/channel/${channelId}` },
        videos: [],
        smallVideos: [],
        nextPageToken: null,
      });
    }
  }

  try {
    const chData = await fetchFromYouTubeApi('channels', {
      part: 'snippet,statistics,contentDetails,brandingSettings',
      id: channelId,
    });
    const chItem = chData?.items?.[0];
    if (!chItem) {
      const webFallback = await fetchYouTubeWebChannelProfile(channelId, pageToken).catch(() => null);
      if (webFallback && webFallback.videos.length > 0) return res.json(webFallback);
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
        maxResults: '50',
      };
      if (pageToken) plParams.pageToken = pageToken;
      const plData = await fetchFromYouTubeApi('playlistItems', plParams);
      nextPageToken = plData.nextPageToken || null;

      const videoIds = (plData.items || [])
        .map((it: any) => it?.contentDetails?.videoId || it?.snippet?.resourceId?.videoId)
        .filter(Boolean);

      if (videoIds.length > 0) {
        const vidData = await fetchFromYouTubeApi('videos', {
          part: 'snippet,contentDetails,statistics,status',
          id: videoIds.join(','),
        });
        const mapped = (vidData.items || [])
          .filter((v: any) => isServerYouTubeRawPlayable(v, getUserCountryFromReq(req)))
          .map((v: any) => {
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
    try {
      const webFallback = await fetchYouTubeWebChannelProfile(channelId, pageToken);
      return res.json(webFallback);
    } catch {
      if (err.message === 'NO_API_KEY') {
        return res.status(401).json({ error: 'NO_API_KEY', message: 'YouTube API key is not configured.' });
      }
      res.status(err.status || 500).json({
        error: 'YOUTUBE_CHANNEL_FETCH_FAILED',
        message: err.message || 'Unable to load YouTube channel details.',
      });
    }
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
// YOUTUBE LIVE STREAMS (Real Data API v3 + Web Scraper Fallback + Endless Human-Creator Cursor)
// ==========================================
const LIVE_NEWS_BOT_PATTERN =
  /\b(news|tv|television|telecast|bulletin|headlines?|breaking|live tv|24\/7|24x7|lo-fi|lofi|chill beats|study beats|relaxing music|sleep music|ambient|live cam|webcam|cctv|traffic cam|bird cam|aquarium|fireplace|rain sounds|white noise|radio|fm|nonstop|playlist|highlights|reruns?|rebroadcast|dashcam|weather cam|scanner|somoy|jamuna|ekattor|independent tv|channel 24|channel i|atn|desh tv|dbc|gtv|nagorik|maasranga|boishakhi|rtv|ntv|etv|bbc|cnn|al jazeera|reuters|fox news|sky news|msnbc|cnbc|ndtv|aaj tak|abp|zee news|republic|india today|news18|times now|wion|24 ghanta|kolkata tv|ananda|banglavision|mohona|mytv|bijoy|satv|asian tv|deepto|dhaka post|prothom alo|jugantor|kaler kantho|press conference|parliament|stock market|forex|crypto chart)\b|সংবাদ|খবর|নিউজ|টিভি|শিরোনাম|ব্রেকিং|লাইভ টিভি|সমাচার|समाचार|न्यूज़|लाइव टीवी|ताज़ा/i;

const HUMAN_LIVE_TOPICS_BY_REGION: Record<string, string[]> = {
  BD: ['bangla live adda vlog', 'dhaka live chat stream', 'bangla gaming live stream', 'sylhet chittagong live vlog', 'bangladeshi creator live q&a'],
  IN: ['hindi live adda chat', 'kolkata bengali live stream', 'indian vlogger live q&a', 'mumbai delhi live hangout', 'indian gaming live chat'],
  PK: ['urdu live chat vlog', 'karachi lahore live stream', 'pakistan cricket live reaction', 'pakistani creator live hangout'],
  NP: ['nepali live chat vlog', 'kathmandu live stream', 'nepali creator live q&a', 'nepal travel live stream'],
  GLOBAL: ['live chat vlog hangout', 'just chatting live stream', 'live q&a creator hangout', 'acoustic music live chat', 'street food live vlog', 'indie gaming live stream'],
};

interface LivePaginationCursor {
  tIdx: number;
  rIdx: number;
  apiToken: string;
  useWeb?: boolean;
}

function encodeLiveCursor(c: LivePaginationCursor): string {
  return `mllv_${Buffer.from(JSON.stringify(c), 'utf-8').toString('base64url')}`;
}

function decodeLiveCursor(raw: string): LivePaginationCursor | null {
  if (!raw || !raw.startsWith('mllv_')) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw.slice(5), 'base64url').toString('utf-8'));
    if (typeof parsed === 'object' && parsed) {
      return {
        tIdx: Math.max(0, Number(parsed.tIdx || 0)),
        rIdx: Math.max(0, Number(parsed.rIdx || 0)),
        apiToken: typeof parsed.apiToken === 'string' ? parsed.apiToken : '',
        useWeb: Boolean(parsed.useWeb),
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function searchYouTubeWebLive(query: string): Promise<any[]> {
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgJAAQ%253D%253D&hl=en`;
    const resp = await fetch(searchUrl, {
      headers: YT_WEB_HEADERS,
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    const initialData = extractBalancedJsonFromHtml(html, /var ytInitialData\s*=\s*\{/);
    if (!initialData) return [];

    const renderers = findNestedObjects(initialData, 'videoRenderer');
    const items: any[] = [];
    const seen = new Set<string>();
    for (const vr of renderers) {
      const vid = String(vr?.videoId || '').trim();
      if (!vid || seen.has(vid)) continue;
      const title =
        vr?.title?.runs?.map((r: any) => r?.text || '').join('') ||
        vr?.title?.simpleText ||
        '';
      const channelTitle =
        vr?.ownerText?.runs?.[0]?.text ||
        vr?.longBylineText?.runs?.[0]?.text ||
        '';
      if (!title || !channelTitle) continue;

      const badges = JSON.stringify(vr?.badges || []) + JSON.stringify(vr?.thumbnailOverlays || []);
      const viewText =
        vr?.viewCountText?.runs?.map((r: any) => r?.text || '').join('') ||
        vr?.viewCountText?.simpleText ||
        '';
      const isLiveNow = /LIVE|watching/i.test(badges) || /watching/i.test(viewText);
      if (!isLiveNow) continue;
      if (LIVE_NEWS_BOT_PATTERN.test(`${channelTitle} ${title}`)) continue;

      const channelBrowse =
        vr?.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint ||
        vr?.longBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint;
      const channelId = String(channelBrowse?.browseId || '');
      const canonical = String(channelBrowse?.canonicalBaseUrl || '');
      const avatar =
        vr?.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails?.[0]?.url ||
        '';
      const concurrent = parseCompactMetricCount(viewText) || 1;
      const thumb =
        vr?.thumbnail?.thumbnails?.[vr.thumbnail.thumbnails.length - 1]?.url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

      seen.add(vid);
      items.push({
        id: `live_${vid}`,
        source: 'youtube',
        youtubeId: vid,
        isLive: true,
        liveViewers: concurrent,
        thumbnailUrl: thumb,
        title,
        description: '',
        duration: 'LIVE',
        channel: {
          id: channelId,
          title: channelTitle,
          avatar: avatar.startsWith('//') ? `https:${avatar}` : avatar,
          url: canonical
            ? `https://www.youtube.com${canonical}`
            : channelId
              ? `https://www.youtube.com/channel/${channelId}`
              : undefined,
          isVerified: /VERIFIED/i.test(JSON.stringify(vr?.ownerBadges || [])),
        },
        stats: {
          views: concurrent,
          likes: 0,
          comments: 0,
        },
        publishedAt: 'Live Now',
      });
      if (items.length >= 16) break;
    }
    return items;
  } catch {
    return [];
  }
}

const ytLiveTopicCache = new Map<string, { items: any[]; cachedAt: number }>();

app.get('/api/youtube/live', async (req: Request, res: Response) => {
  const apiKey = getActiveYouTubeKey();
  const userCountry = getUserCountryFromReq(req);
  const rawPageToken = String(req.query.pageToken || '').trim();
  const query = ((req.query.q as string) || '').trim();
  const creatorOnly = req.query.creatorOnly === '1' || req.query.creatorOnly === 'true' || !query;

  const regionOrder = Array.from(new Set([userCountry, 'BD', 'IN', 'PK', 'NP', 'GLOBAL']));
  const topicBank: string[] = [];
  const maxTopicsPerReg = 5;
  for (let i = 0; i < maxTopicsPerReg; i++) {
    for (const reg of regionOrder) {
      const list = HUMAN_LIVE_TOPICS_BY_REGION[reg] || HUMAN_LIVE_TOPICS_BY_REGION.GLOBAL;
      if (list[i] && !topicBank.includes(list[i])) topicBank.push(list[i]);
    }
  }

  const parsedCursor = decodeLiveCursor(rawPageToken);
  const baseIdx = rawPageToken ? (parsedCursor?.tIdx ?? 0) : Math.floor(Date.now() / 180000) % topicBank.length;
  const currentTopic = query || topicBank[baseIdx % topicBank.length] || 'live chat vlog hangout';
  const nextCursorObj: LivePaginationCursor = {
    tIdx: (baseIdx + 1) % topicBank.length,
    rIdx: ((parsedCursor?.rIdx ?? 0) + 1) % regionOrder.length,
    apiToken: '',
  };

  const cacheKey = `${userCountry}:${query || currentTopic}`;
  const cached = ytLiveTopicCache.get(cacheKey);
  if (!rawPageToken && cached && Date.now() - cached.cachedAt < 3 * 60 * 1000 && cached.items.length > 0) {
    return res.json({
      items: cached.items,
      nextPageToken: encodeLiveCursor(nextCursorObj),
      requiresApiKey: false,
    });
  }

  let items: any[] = [];
  let apiNextToken = '';

  if (apiKey && !parsedCursor?.useWeb) {
    try {
      const searchParams: Record<string, string> = {
        part: 'snippet',
        type: 'video',
        eventType: 'live',
        maxResults: '20',
        order: creatorOnly ? 'date' : 'viewCount',
        safeSearch: 'moderate',
        q: query ? query : `${currentTopic} -news -tv`,
      };
      if (parsedCursor?.apiToken) {
        searchParams.pageToken = parsedCursor.apiToken;
      } else if (rawPageToken && !parsedCursor) {
        searchParams.pageToken = rawPageToken;
      }

      const searchData = await fetchFromYouTubeApi('search', searchParams);
      apiNextToken = String(searchData.nextPageToken || '');
      const candidateList: any[] = Array.isArray(searchData.items) ? searchData.items : [];
      const videoIds = Array.from(
        new Set(candidateList.map((item: any) => item?.id?.videoId).filter(Boolean))
      )
        .slice(0, 25)
        .join(',');

      if (videoIds) {
        const detailsData = await fetchFromYouTubeApi('videos', {
          part: 'snippet,liveStreamingDetails,statistics,contentDetails,status',
          id: videoIds,
        });
        const activeStreams = (detailsData.items || []).filter((item: any) => {
          if (!isServerYouTubeRawPlayable(item, userCountry)) return false;
          const broadcastState = item.snippet?.liveBroadcastContent;
          const hasEnded = Boolean(item.liveStreamingDetails?.actualEndTime);
          if (broadcastState !== 'live' || hasEnded) return false;
          if (!item.liveStreamingDetails?.activeLiveChatId) return false;
          if (creatorOnly && !query) {
            const catId = String(item.snippet?.categoryId || '');
            if (catId === '25' || catId === '10') return false;
            const startIso = item.liveStreamingDetails?.actualStartTime || item.snippet?.publishedAt;
            if (startIso) {
              const ageHours = (Date.now() - new Date(startIso).getTime()) / (1000 * 60 * 60);
              if (ageHours > 36) return false;
            }
            const concurrent = Number(item.liveStreamingDetails?.concurrentViewers || 0);
            if (item.liveStreamingDetails?.concurrentViewers !== undefined && concurrent < 1) return false;
            const text = `${item.snippet?.channelTitle || ''} ${item.snippet?.title || ''} ${(item.snippet?.description || '').slice(0, 200)}`;
            if (LIVE_NEWS_BOT_PATTERN.test(text)) return false;
          }
          return true;
        });

        const rawItems = activeStreams.map((item: any) => {
          const channelId = item.snippet?.channelId || '';
          const concurrent = Number(item.liveStreamingDetails?.concurrentViewers || 0);
          return {
            id: `live_${item.id}`,
            source: 'youtube',
            youtubeId: item.id,
            isLive: true,
            liveViewers: concurrent > 0 ? concurrent : 1,
            thumbnailUrl:
              item.snippet?.thumbnails?.maxres?.url ||
              item.snippet?.thumbnails?.high?.url ||
              item.snippet?.thumbnails?.medium?.url ||
              `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
            title: item.snippet?.title || 'Live Broadcast',
            description: item.snippet?.description || '',
            duration: 'LIVE',
            channel: {
              id: channelId,
              title: item.snippet?.channelTitle || 'Creator',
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
        items = await enrichVideoItemsWithChannelMeta(rawItems);
      }
    } catch {
      // Fall through cleanly to YouTube web scraper
    }
  }

  // Always fill/fallback via live web search scraper so Live view never hits quota walls or empty dead-ends
  if (items.length < 4) {
    const primaryWeb = await searchYouTubeWebLive(query || currentTopic);
    const seenIds = new Set(items.map((it) => it.youtubeId));
    for (const w of primaryWeb) {
      if (!seenIds.has(w.youtubeId)) {
        seenIds.add(w.youtubeId);
        items.push(w);
      }
    }
    if (items.length < 4 && !query) {
      const backupTopic = topicBank[(baseIdx + 1) % topicBank.length];
      const secondaryWeb = await searchYouTubeWebLive(backupTopic);
      for (const w of secondaryWeb) {
        if (!seenIds.has(w.youtubeId)) {
          seenIds.add(w.youtubeId);
          items.push(w);
        }
      }
    }
  }

  if (items.length > 0 && !rawPageToken) {
    ytLiveTopicCache.set(cacheKey, { items, cachedAt: Date.now() });
  }

  const nextPageToken = encodeLiveCursor({
    tIdx: apiNextToken ? baseIdx : (baseIdx + 1) % topicBank.length,
    rIdx: nextCursorObj.rIdx,
    apiToken: apiNextToken,
    useWeb: !apiKey || items.length < 4,
  });

  return res.json({
    items,
    nextPageToken,
    requiresApiKey: false,
  });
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

// Founder & Owner account creation is currently deferred until the user explicitly requests it later
app.get('/api/auth/founder-status', ah(async (_req: Request, res: Response) => {
  const allUsers = await db.getAllUsers();
  const nonOwnerActive = allUsers.filter((u) => u.role !== 'owner' && !u.deactivated);
  res.json({
    hasOwner: false,
    needsBootstrap: false,
    ownerDeferred: true,
    totalUsers: nonOwnerActive.length,
  });
}));

// Strictly locked until owner setup is requested later
app.post('/api/auth/bootstrap-founder', sensitiveAuthRateLimiter, ah(async (_req: Request, res: Response) => {
  return res.status(403).json({
    error: 'OWNER_CREATION_DEFERRED',
    message: 'Founder & Owner account setup is currently paused until you choose to activate it later.',
  });
}));

app.post('/api/auth/bootstrap-founder-legacy-disabled', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const existingUsers = await db.getAllUsers();
  if (existingUsers.length > 0) {
    return res.status(403).json({
      error: 'FOUNDER_ALREADY_INITIALIZED',
      message: 'Founder & Owner account is already initialized and permanently locked.',
    });
  }

  const body = req.body || {};
  const rawLoginNumber = String(body.loginNumber || body.identifier || body.phoneNumber || '').trim();
  const rawPassword = String(body.password || '');
  const rawDisplayName = String(body.displayName || 'Founder & Owner').trim() || 'Founder & Owner';
  const requestedUsername = String(body.username || 'founder')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');

  const digitsOnly = rawLoginNumber.replace(/[\s\-()+]/g, '');
  if (!rawLoginNumber || rawLoginNumber.includes('@') || /[a-zA-Z]/.test(rawLoginNumber) || digitsOnly.length < 6 || digitsOnly.length > 20) {
    return res.status(400).json({
      error: 'Please provide a valid non-mobile numeric Login Number (6 to 20 digits).',
    });
  }
  if (!rawPassword || rawPassword.length < 4 || rawPassword.length > 128) {
    return res.status(400).json({
      error: 'Please enter a valid Founder password (minimum 4 characters).',
    });
  }

  const cleanUsername =
    requestedUsername && requestedUsername !== 'motherland' && requestedUsername.length >= 3
      ? requestedUsername
      : 'founder';
  const cleanDisplayName =
    rawDisplayName.toLowerCase() === 'motherland' ? 'Founder & Owner' : rawDisplayName.slice(0, 60);

  const { hash, salt, iterations } = hashPassword(rawPassword);
  const nowIso = new Date().toISOString();
  const founderId = `usr_founder_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const founderAccount: UserAccount = {
    id: founderId,
    username: cleanUsername,
    email: '',
    phoneNumber: digitsOnly,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    hasPassword: true,
    authProvider: 'password',
    authProviders: ['password'],
    displayName: cleanDisplayName,
    avatar: `https://api.dicebear.com/7.x/identicon/svg?seed=${cleanUsername}`,
    coverImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80',
    bio: 'Official Founder & Owner',
    joinedDate: 'December 2026',
    isVerified: true,
    role: 'owner',
    isEmailVerified: false,
    isPhoneVerified: true,
    twoFactorEnabled: false,
    isPrivate: false,
    privacy: {
      profileVisibility: 'public',
      showOnlineStatus: true,
      allowDirectMessages: 'everyone',
      showContactInfo: false,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await db.createUser(founderAccount);
  const session = await db.createSession(founderId, req.headers['user-agent'], {
    ipAddress: req.ip,
    authMethod: 'password',
  });
  setAuthCookie(res, req, session.token);
  setRefreshCookie(res, req, session.refreshToken);
  const publicProfile = await db.toPublicProfile(founderAccount, founderId, await getOnlineUserIds());

  res.status(201).json({
    token: session.token,
    refreshToken: session.refreshToken,
    sessionId: session.id,
    user: publicProfile,
    message: 'Founder & Owner account initialized with full security.',
  });
}));

// Current User & Auth Endpoints
app.post('/api/auth/register', registerRateLimiter, ah(async (req: Request, res: Response) => {
  const body = req.body || {};
  const rawFullName = String(body.fullName || body.displayName || '').trim();
  const rawIdentifier = String(body.identifier || body.email || body.phoneNumber || body.phone || '').trim();
  const rawPassword = String(body.password || '');
  const {
    username,
    dateOfBirth,
    gender,
    address,
    country,
    bio,
    website,
    avatar,
    coverImage,
  } = body;

  if (!rawIdentifier) {
    return res.status(400).json({ error: 'Phone number or Gmail/email is required' });
  }
  if (!rawPassword || rawPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  let cleanEmail = '';
  let cleanPhone: string | undefined;
  let digitsOnly = '';

  if (rawIdentifier.includes('@')) {
    const candidateEmail = rawIdentifier.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail)) {
      return res.status(400).json({ error: 'Please enter a valid Gmail or email address' });
    }
    cleanEmail = candidateEmail;
    const resolvedCountry = normalizeUserCountry(country || req.headers['x-user-country']);
    if (body.phoneNumber && String(body.phoneNumber).trim()) {
      cleanPhone = formatPhoneWithDialCode(String(body.phoneNumber).trim(), resolvedCountry);
      digitsOnly = cleanPhone.replace(/\D/g, '');
    }
  } else {
    const resolvedCountry = normalizeUserCountry(country || req.headers['x-user-country']);
    digitsOnly = rawIdentifier.replace(/\D/g, '');
    if (/[a-zA-Z]/.test(rawIdentifier) || digitsOnly.length < 6 || digitsOnly.length > 20) {
      return res.status(400).json({ error: 'Please enter a valid phone number or Gmail/email address' });
    }
    cleanPhone = formatPhoneWithDialCode(rawIdentifier, resolvedCountry);
    digitsOnly = cleanPhone.replace(/\D/g, '');
    if (body.email && String(body.email).includes('@')) {
      cleanEmail = String(body.email).trim().toLowerCase();
    }
  }

  // Check if contact already belongs to an existing account
  const existingByEmail = cleanEmail ? await db.findUserByEmailOrUsername(cleanEmail) : undefined;
  const existingByPhone = cleanPhone
    ? (await db.findUserByPhone(cleanPhone)) ||
      (await db.findUserByPhone(rawIdentifier)) ||
      (await db.findUserByEmailOrUsername(cleanPhone))
    : undefined;
  const existingUser = existingByPhone || existingByEmail;

  if (existingUser) {
    if (existingUser.deactivated) {
      return res.status(403).json({ error: 'This account has been deactivated.' });
    }
    return res.status(400).json({ error: 'An account with this phone number or email already exists' });
  }

  let cleanUsername = '';
  if (username && String(username).trim()) {
    cleanUsername = String(username).trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (cleanUsername.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 alphanumeric characters' });
    }
    if (await db.findUserByEmailOrUsername(cleanUsername)) {
      return res.status(400).json({ error: 'This username is already taken' });
    }
  } else {
    const rawBase = cleanEmail
      ? cleanEmail.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '_')
      : `user_${digitsOnly.slice(-6) || crypto.randomBytes(3).toString('hex')}`;
    const baseHandle = (rawBase.length >= 3 ? rawBase : `u_${rawBase}`).slice(0, 18);
    cleanUsername = baseHandle;
    let suffix = 1;
    while (await db.findUserByEmailOrUsername(cleanUsername)) {
      cleanUsername = `${baseHandle.slice(0, 14)}_${suffix++}`;
    }
  }

  const resolvedDisplayName =
    rawFullName ||
    (cleanEmail
      ? cleanEmail.split('@')[0].replace(/[._-]+/g, ' ').trim() || cleanUsername
      : `Member ${digitsOnly.slice(-4) || cleanUsername.slice(-4)}`);

  const { hash, salt, iterations } = hashPassword(rawPassword);
  const newId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

  const newUserAccount: UserAccount = {
    id: newId,
    username: cleanUsername,
    email: cleanEmail,
    passwordHash: hash,
    passwordSalt: salt,
    passwordIterations: iterations,
    hasPassword: true,
    authProvider: 'password',
    authProviders: [cleanEmail ? 'email' : 'phone', 'password'],
    displayName: resolvedDisplayName,
    avatar: sanitizeSafeUrl(avatar) || `https://api.dicebear.com/7.x/identicon/svg?seed=${cleanUsername}`,
    coverImage:
      sanitizeSafeUrl(coverImage) ||
      'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80',
    bio: bio || 'Member of MOTHERLAND.',
    website: sanitizeSafeUrl(website),
    phoneNumber: cleanPhone || undefined,
    dateOfBirth: dateOfBirth || undefined,
    gender: gender || undefined,
    address: address || undefined,
    country: normalizeUserCountry(country || req.headers['x-user-country']),
    translationPrefs: {
      enabled: true,
      targetLang: getCountryTranslationLang(normalizeUserCountry(country || req.headers['x-user-country'])),
    },
    joinedDate: 'November 2026',
    isVerified: false,
    role: 'user',
    isEmailVerified: Boolean(cleanEmail),
    isPhoneVerified: Boolean(cleanPhone && body.phoneOtpVerified !== false),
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
    if (!verifiedEmail || gInfo.email_verified !== true) {
      return res.status(401).json({ error: 'Google account must provide a verified email address' });
    }

    let user = await db.findUserByEmailOrUsername(verifiedEmail);
    const nowIso = new Date().toISOString();
    if (user) {
      if (user.deactivated) {
        return res.status(403).json({ error: 'This account has been deactivated.' });
      }
      if (user.role === 'owner' && user.googleEmail?.toLowerCase() !== verifiedEmail) {
        return res.status(403).json({ error: 'Founder & Owner account does not allow unlinked Google sign-in.' });
      }
      const nextProviders = Array.from(
        new Set([...(user.authProviders || ['password']), 'google'])
      ) as NonNullable<UserAccount['authProviders']>;
      const googleSub = gInfo.sub ? String(gInfo.sub) : user.googleId;
      if (!user.googleEmail || !user.googleId || !nextProviders.includes('google')) {
        user = (await db.updateUser(user.id, {
          googleEmail: user.googleEmail || verifiedEmail,
          googleId: googleSub,
          isEmailVerified: true,
          authProviders: nextProviders,
        })) || user;
      }
    } else {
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
      user = {
        id: newId,
        username: uniqueUsername,
        email: verifiedEmail,
        googleEmail: verifiedEmail,
        googleId: gInfo.sub ? String(gInfo.sub) : undefined,
        passwordHash: hash,
        passwordSalt: salt,
        passwordIterations: iterations,
        hasPassword: false,
        authProvider: 'google',
        authProviders: ['google'],
        displayName: String(gInfo.name || uniqueUsername),
        avatar: String(gInfo.picture || `https://api.dicebear.com/7.x/identicon/svg?seed=${uniqueUsername}`),
        coverImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80',
        bio: 'Verified Google & YouTube creator on MOTHERLAND.',
        country: normalizeUserCountry(req.body?.country || req.headers['x-user-country']),
        joinedDate: 'November 2026',
        isVerified: false,
        role: 'user',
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
    if (user) {
      if (user.deactivated) {
        return res.status(403).json({ error: 'This account has been deactivated.' });
      }
      if (user.role === 'owner' && user.googleEmail?.toLowerCase() !== verifiedEmail) {
        return res.status(403).json({ error: 'Founder & Owner account does not allow unlinked Google sign-in.' });
      }
      const nextProviders = Array.from(
        new Set([...(user.authProviders || ['password']), 'google'])
      ) as NonNullable<UserAccount['authProviders']>;
      user = (await db.updateUser(user.id, {
        googleEmail: user.googleEmail || verifiedEmail,
        googleId: user.googleId || String(fbUser.localId),
        isEmailVerified: true,
        authProviders: nextProviders,
      })) || user;
    } else {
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
      user = {
        id: newId,
        username: uniqueUsername,
        email: verifiedEmail,
        googleEmail: verifiedEmail,
        googleId: String(fbUser.localId),
        passwordHash: hash,
        passwordSalt: salt,
        passwordIterations: iterations,
        hasPassword: false,
        authProvider: 'google',
        authProviders: ['google'],
        displayName: String(fbUser.displayName || uniqueUsername),
        avatar: String(fbUser.photoUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${uniqueUsername}`),
        coverImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1600&auto=format&fit=crop&q=80',
        bio: 'Verified Google member on MOTHERLAND.',
        country: normalizeUserCountry(req.body?.country || req.headers['x-user-country']),
        joinedDate: 'November 2026',
        isVerified: false,
        role: 'user',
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

const normalizeOtpIdentifier = (rawId: unknown, country?: unknown): string => {
  const s = String(rawId || '').trim();
  if (!s) return '';
  if (s.includes('@')) return s.toLowerCase();
  const code = normalizeUserCountry(country || 'BD');
  return formatPhoneWithDialCode(s, code) || s;
};

app.post('/api/auth/send-otp', otpRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier, type, country } = req.body || {};
  if (!identifier) {
    return res.status(400).json({ error: 'Identifier (phone or email) is required' });
  }
  const normalizedId = normalizeOtpIdentifier(identifier, country || req.headers['x-user-country']);
  const otpType = (type === 'phone_verify' || type === 'forgot_password' ? type : 'register') as
    | 'register'
    | 'phone_verify'
    | 'forgot_password';
  const code = String(crypto.randomInt(100000, 1000000));
  await db.setOtp(normalizedId, code, otpType);

  const allowPreview = otpType !== 'forgot_password' && !process.env.SMS_API_KEY;
  res.json({
    success: true,
    normalizedIdentifier: normalizedId,
    ...(allowPreview ? { previewCode: code } : {}),
    message: `6-digit verification code dispatched for ${normalizedId}.`,
  });
}));

app.post('/api/auth/verify-otp', otpRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier, code, type, country } = req.body || {};
  if (!identifier || !code) {
    return res.status(400).json({ error: 'Identifier and OTP code are required' });
  }
  const otpType = (type === 'phone_verify' || type === 'forgot_password' ? type : 'register') as
    | 'register'
    | 'phone_verify'
    | 'forgot_password';
  const normalizedId = normalizeOtpIdentifier(identifier, country || req.headers['x-user-country']);
  const rawTrimmed = String(identifier).trim();
  const cleanCode = String(code).trim();
  const isValid =
    (await db.verifyOtp(normalizedId, cleanCode, otpType)) ||
    (rawTrimmed !== normalizedId ? await db.verifyOtp(rawTrimmed, cleanCode, otpType) : false);
  if (!isValid) {
    return res.status(400).json({ error: 'Invalid or expired OTP code' });
  }
  res.json({
    success: true,
    verifiedIdentifier: normalizedId,
    verificationStep: 'step_1_phone_otp',
    message: 'OTP verified successfully',
  });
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
  if (user.role === 'owner') {
    return res.status(403).json({
      error: 'Founder & Owner account is protected and cannot be reset via unverified OTP.',
    });
  }
  const code = String(crypto.randomInt(100000, 1000000));
  await db.setOtp(identifier, code, 'forgot_password');

  res.json({
    success: true,
    message: 'Password reset verification requested for registered contact.',
  });
}));

app.post('/api/auth/reset-password', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const { identifier, code, newPassword } = req.body;
  if (!identifier || !code || !newPassword) {
    return res.status(400).json({ error: 'Identifier, code, and new password are required' });
  }
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }
  const targetUser = await db.findUserByEmailOrUsername(identifier);
  if (targetUser?.role === 'owner') {
    return res.status(403).json({
      error: 'Founder & Owner account is protected and cannot be reset via OTP.',
    });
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

app.post('/api/auth/claim-owner', sensitiveAuthRateLimiter, ah(async (_req: Request, res: Response) => {
  return res.status(403).json({
    error: 'OWNER_CREATION_DEFERRED',
    message: 'Founder & Owner claiming is currently disabled until you choose to activate it later.',
  });
}));

app.post('/api/auth/claim-owner-legacy-disabled', sensitiveAuthRateLimiter, ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const secret = String(req.body.secret || req.body.ownerSecret || '');
  const OWNER_SECRET = (process.env.OWNER_SECRET || '').trim();
  if (!OWNER_SECRET) {
    return res.status(503).json({ error: 'OWNER_SECRET is not configured on this server.' });
  }

  const secretDigest = crypto.createHash('sha256').update(secret).digest();
  const expectedDigest = crypto.createHash('sha256').update(OWNER_SECRET).digest();
  if (!secret || !crypto.timingSafeEqual(secretDigest, expectedDigest)) {
    return res.status(403).json({ error: 'Invalid Owner Authorization Secret' });
  }

  const existingOwner = (await db.getAllUsers()).find((u) => u.role === 'owner' && u.id !== user.id);
  if (existingOwner) {
    return res.status(403).json({ error: 'The platform owner account is already reserved.' });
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

  if (user.role === 'owner' && String(confirmUsername || '').trim().toLowerCase() !== user.username.toLowerCase()) {
    return res.status(403).json({
      error: 'Founder & Owner deletion also requires exact username confirmation.',
    });
  }

  const deleted = await db.deleteUserAccount(user.id);
  if (!deleted.ok) {
    return res.status(404).json({ error: deleted.error || 'Account not found.' });
  }
  clearAuthCookie(res, req);
  res.json({ success: true, deletedUserId: user.id, message: 'Your MOTHERLAND account has been permanently deleted.' });
}));

app.put('/api/users/profile', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const {
    displayName,
    bio,
    location,
    country,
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
  if (country !== undefined) {
    updates.country = normalizeUserCountry(country);
    if (!(req.body.translationPrefs && typeof req.body.translationPrefs === 'object')) {
      updates.translationPrefs = {
        enabled: user.translationPrefs?.enabled !== false,
        targetLang: getCountryTranslationLang(updates.country),
      };
    }
  }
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
      targetLang: String(req.body.translationPrefs.targetLang || getCountryTranslationLang(updates.country || user.country)).trim().toLowerCase() || 'bn',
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
    const devChars = (clean.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;
    const latinChars = (clean.match(/[A-Za-z]/g) || []).length;
    return bengaliChars >= 2 && devChars === 0 && bengaliChars >= latinChars * 0.85;
  }
  if (targetLang === 'ur') {
    const arabicChars = (clean.match(/[\u0600-\u06FF]/g) || []).length;
    const latinChars = (clean.match(/[A-Za-z]/g) || []).length;
    return arabicChars >= 2 && arabicChars >= latinChars * 0.85;
  }
  if (targetLang === 'ar') {
    const arabicChars = (clean.match(/[\u0600-\u06FF]/g) || []).length;
    const urduSpecific = /[ٹڈڑںےھگپچژ]/.test(clean);
    const latinChars = (clean.match(/[A-Za-z]/g) || []).length;
    return arabicChars >= 2 && !urduSpecific && arabicChars >= latinChars * 0.85;
  }
  if (targetLang === 'hi') {
    const devChars = (clean.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;
    const bengaliChars = (clean.match(/[\u0980-\u09FF]/g) || []).length;
    const latinChars = (clean.match(/[A-Za-z]/g) || []).length;
    return devChars >= 2 && bengaliChars === 0 && devChars >= latinChars * 0.85;
  }
  if (targetLang === 'ja') {
    return (clean.match(/[\u3040-\u30FF]/g) || []).length >= 2;
  }
  if (targetLang === 'ko') {
    return (clean.match(/[\uAC00-\uD7AF]/g) || []).length >= 2;
  }
  if (targetLang === 'zh-cn' || targetLang === 'zh-tw' || targetLang === 'zh') {
    const zhChars = (clean.match(/[\u4E00-\u9FFF]/g) || []).length;
    const kanaOrHangul = (clean.match(/[\u3040-\u30FF\uAC00-\uD7AF]/g) || []).length;
    return zhChars >= 2 && kanaOrHangul === 0;
  }
  if (targetLang === 'th') {
    return (clean.match(/[\u0E00-\u0E7F]/g) || []).length >= 2;
  }
  if (targetLang === 'si') {
    return (clean.match(/[\u0D80-\u0DFF]/g) || []).length >= 2;
  }
  if (targetLang === 'dv') {
    return (clean.match(/[\u0780-\u07BF]/g) || []).length >= 2;
  }
  if (targetLang === 'dz') {
    return (clean.match(/[\u0F00-\u0FFF]/g) || []).length >= 2;
  }
  if (targetLang === 'en') {
    const nonAsciiLetters = (clean.match(/[^\x00-\x7F]/g) || []).filter((ch) => /[\p{L}]/u.test(ch)).length;
    const foreignLatinHint =
      /[¿¡ñáéíóúüçğşıİö]/i.test(clean) ||
      /\b(?:hola|gracias|por favor|bonjour|merci|avec|obrigado|você|merhaba|teşekkür|adalah|untuk|dengan|apa|yang|selamat|makan|jalan|wisata|berita)\b/i.test(clean);
    return nonAsciiLetters === 0 && !foreignLatinHint;
  }
  return false;
}

function inferTranslationSourceLang(text: string, hint?: string): string {
  const cleanHint = String(hint || '').trim().toLowerCase().split(/[-_]/)[0];
  if (/[\u0980-\u09FF]{2,}/.test(text)) return 'bn';
  if (/[\u0900-\u0963\u0966-\u097F]{2,}/.test(text)) return 'hi';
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

  // 1. Google Translate public client=at endpoint FIRST (fast, unlimited, preserves Gemini quota for multimodal voice dubbing)
  const srcCandidates = inferredSrc && inferredSrc !== 'auto' ? ['auto', inferredSrc] : ['auto'];
  for (const slParam of srcCandidates) {
    try {
      const gtUrl = `https://translate.googleapis.com/translate_a/single?client=at&sl=${encodeURIComponent(slParam)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(bounded)}`;
      const gtRes = await fetch(gtUrl, {
        headers: {
          'User-Agent': 'AndroidTranslate/5.3.0.RC02.130475354-53000263 5.1 phone TRANSLATE_OPM5_TEST_1',
        },
        signal: AbortSignal.timeout(3000),
      });
      if (gtRes.ok) {
        const payload: any = await gtRes.json();
        const chunks = Array.isArray(payload?.[0]) ? payload[0] : [];
        const joined = chunks.map((c: any) => (Array.isArray(c) ? String(c[0] || '') : '')).join('').trim();
        const detected = String(payload?.[2] || inferredSrc || 'auto').toLowerCase();
        if (joined) {
          const sameText = joined.toLowerCase() === clean.toLowerCase();
          if (sameText && slParam === 'auto' && inferredSrc !== tl && /\p{L}{2,}/u.test(clean)) {
            continue;
          }
          const unchanged = sameText || (detected === tl && detectLikelySameTargetScript(joined, tl));
          const result = {
            translatedText: unchanged ? text : joined,
            detectedSourceLanguage: detected,
            unchanged,
            provider: slParam === 'auto' ? 'google_at' : `google_at_${slParam}`,
          };
          if (SERVER_TRANSLATION_CACHE.size > 2000) SERVER_TRANSLATION_CACHE.clear();
          SERVER_TRANSLATION_CACHE.set(cacheKey, result);
          return result;
        }
      }
    } catch {
      // Try explicit source or fall through to Gemini / MinT
    }
  }

  // 2. Gemini translation fallback if Google Translate was unavailable
  const geminiKey = getActiveGeminiKey();
  if (geminiKey && Date.now() >= geminiPermissionCooldownUntil) {
    try {
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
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
        lastGeminiStatus = 'ok';
        const result = { translatedText: outText, detectedSourceLanguage: inferredSrc, unchanged: outText === clean, provider: 'gemini' };
        if (SERVER_TRANSLATION_CACHE.size > 2000) SERVER_TRANSLATION_CACHE.clear();
        SERVER_TRANSLATION_CACHE.set(cacheKey, result);
        return result;
      }
    } catch (err: any) {
      if (isGeminiAuthOrPermissionError(err)) {
        geminiPermissionCooldownUntil = Date.now() + GEMINI_PERMISSION_COOLDOWN_MS;
        lastGeminiStatus = 'fallback_active';
      } else {
        lastGeminiStatus = `unavailable:${String(err?.status || '')}`;
      }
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

async function translateBatchTexts(
  entries: Array<{ id: string; text: string }>,
  targetLang = 'bn',
  sourceLangHint?: string
): Promise<Array<{ id: string; translatedText: string; detectedSourceLanguage: string; unchanged: boolean; provider?: string }>> {
  const tl = String(targetLang || 'bn').toLowerCase().split('-')[0] || 'bn';
  const out = new Array<{ id: string; translatedText: string; detectedSourceLanguage: string; unchanged: boolean; provider?: string }>(entries.length);
  const needsTranslateIdx: number[] = [];

  for (let i = 0; i < entries.length; i++) {
    const id = String(entries[i]?.id || i);
    const rawText = String(entries[i]?.text || '');
    const clean = rawText.replace(/\r?\n/g, ' ').trim();
    if (!clean || clean.length < 2 || detectLikelySameTargetScript(clean, tl)) {
      out[i] = { id, translatedText: rawText, detectedSourceLanguage: tl, unchanged: true };
      continue;
    }
    const inferredSrc = inferTranslationSourceLang(clean, sourceLangHint);
    const cacheKey = `${inferredSrc}:${tl}:${clean}`;
    const cached = SERVER_TRANSLATION_CACHE.get(cacheKey);
    if (cached && (detectLikelySameTargetScript(cached.translatedText, tl) || !cached.unchanged)) {
      out[i] = { id, ...cached };
      continue;
    }
    needsTranslateIdx.push(i);
  }

  // Phase 1: Chunk 8-10 items (up to 13 if trailing single) into ONE HTTP request using sourceSegment c[1] marker tracking (immune to SOV reordering!)
  const fallbackIndices: number[] = [];
  for (let offset = 0; offset < needsTranslateIdx.length; ) {
    const remaining = needsTranslateIdx.length - offset;
    const takeCount = remaining <= 13 ? remaining : 10;
    const chunk = needsTranslateIdx.slice(offset, offset + takeCount);
    offset += takeCount;
    if (chunk.length === 1) {
      fallbackIndices.push(chunk[0]);
      continue;
    }
    const markerLines = chunk.map((origIdx, k) => {
      const cleanLine = String(entries[origIdx]?.text || '').replace(/[\r\n]+/g, ' ').replace(/\[\s*\d+\s*\]/g, '').trim();
      return `[${k}] ${cleanLine}`;
    });
    const combinedQuery = markerLines.join('\n');
    let chunkParsedOk = false;

    if (combinedQuery.length <= 1650) {
      const chunkInferredSrc = inferTranslationSourceLang(
        chunk.map((idx) => String(entries[idx]?.text || '')).join(' '),
        sourceLangHint
      );
      const batchSlList = chunkInferredSrc && chunkInferredSrc !== 'auto' ? ['auto', chunkInferredSrc] : ['auto'];
      for (const slParam of batchSlList) {
        try {
          const gtUrl = `https://translate.googleapis.com/translate_a/single?client=at&sl=${encodeURIComponent(slParam)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(combinedQuery)}`;
          const gtRes = await fetch(gtUrl, {
            headers: {
              'User-Agent': 'AndroidTranslate/5.3.0.RC02.130475354-53000263 5.1 phone TRANSLATE_OPM5_TEST_1',
            },
            signal: AbortSignal.timeout(3500),
          });
          if (!gtRes.ok) {
            await new Promise((r) => setTimeout(r, 120));
            continue;
          }
          const payload: any = await gtRes.json();
          const rawChunks: any[] = Array.isArray(payload?.[0]) ? payload[0] : [];
          const detected = String(payload?.[2] || sourceLangHint || 'auto').toLowerCase();
          if (rawChunks.length === 0) continue;

          // Normalize localized digits inside [k] markers and parse exact [k]..[k+1] slices
          const normalizeMarkerDigits = (s: string) =>
            s
              .replace(/[\u09E6-\u09EF]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
              .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966))
              .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
              .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
              .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10));

          const combinedTrRaw = normalizeMarkerDigits(
            rawChunks.map((pair) => (Array.isArray(pair) ? String(pair[0] || '') : '')).join('')
          );
          const markerMatches = Array.from(combinedTrRaw.matchAll(/\[\s*(\d+)\s*\]/g));
          const parsedMap = new Map<number, string>();
          const seenMarkers = new Set(
            markerMatches.map((m) => Number(m[1])).filter((n) => n >= 0 && n < chunk.length)
          );

          if (seenMarkers.size === chunk.length) {
            for (let mi = 0; mi < markerMatches.length; mi++) {
              const m = markerMatches[mi];
              const k = Number(m[1]);
              if (k < 0 || k >= chunk.length) continue;
              const startIdx = (m.index ?? 0) + m[0].length;
              const endIdx = mi + 1 < markerMatches.length ? (markerMatches[mi + 1].index ?? combinedTrRaw.length) : combinedTrRaw.length;
              const sliceText = combinedTrRaw
                .slice(startIdx, endIdx)
                .replace(/[\r\n]+/g, ' ')
                .trim();
              if (sliceText && !parsedMap.has(k)) {
                parsedMap.set(k, sliceText);
              }
            }
          }

          let filledInChunk = 0;
          chunk.forEach((origIdx, k) => {
            if (out[origIdx]) {
              filledInChunk++;
              return;
            }
            const trText = (parsedMap.get(k) || '').trim();
            const rawOrig = String(entries[origIdx]?.text || '').trim();
            const isLatinOrNepaliTarget = !['bn', 'hi', 'ur', 'ar', 'ja', 'ko', 'th', 'si', 'dv', 'dz', 'en'].includes(tl);
            if (
              trText &&
              trText.toLowerCase() !== rawOrig.toLowerCase() &&
              (detectLikelySameTargetScript(trText, tl) ||
                (isLatinOrNepaliTarget && /[\p{L}]/u.test(trText)) ||
                !/[A-Za-z\p{L}]/u.test(trText))
            ) {
              const inferredSrc = inferTranslationSourceLang(rawOrig, detected);
              const resObj = {
                translatedText: trText,
                detectedSourceLanguage: inferredSrc,
                unchanged: false,
                provider: 'google_batch_at',
              };
              if (SERVER_TRANSLATION_CACHE.size > 2000) SERVER_TRANSLATION_CACHE.clear();
              SERVER_TRANSLATION_CACHE.set(`${inferredSrc}:${tl}:${rawOrig}`, resObj);
              out[origIdx] = { id: String(entries[origIdx]?.id || origIdx), ...resObj };
              filledInChunk++;
            }
          });
          if (filledInChunk >= chunk.length) {
            chunkParsedOk = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 100));
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    }

    for (const origIdx of chunk) {
      if (!out[origIdx]) fallbackIndices.push(origIdx);
    }
    if (!chunkParsedOk && offset < needsTranslateIdx.length) {
      await new Promise((r) => setTimeout(r, 90));
    }
  }

  // Phase 2: Concurrency-capped (2 at a time) single rescue for any unmatched entries
  for (let i = 0; i < fallbackIndices.length; i += 2) {
    const slice = fallbackIndices.slice(i, i + 2);
    await Promise.all(
      slice.map(async (origIdx) => {
        const id = String(entries[origIdx]?.id || origIdx);
        const text = String(entries[origIdx]?.text || '');
        const tr = await translateSingleText(text, tl, sourceLangHint);
        out[origIdx] = { id, ...tr };
      })
    );
    if (i + 2 < fallbackIndices.length) {
      await new Promise((r) => setTimeout(r, 70));
    }
  }

  return out.map((item, idx) =>
    item || {
      id: String(entries[idx]?.id || idx),
      translatedText: String(entries[idx]?.text || ''),
      detectedSourceLanguage: sourceLangHint || 'auto',
      unchanged: true,
    }
  );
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
  const boundedItems = items.slice(0, 25).map((entry: any, idx: number) => ({
    id: String(entry?.id ?? idx),
    text: String(entry?.text || ''),
  }));
  const batchRes = await translateBatchTexts(boundedItems, tl);
  const results = batchRes.map((r) => ({ ...r, targetLang: tl }));
  res.json({ results, targetLang: tl });
});

app.post('/api/pdf/ocr-lines', async (req: Request, res: Response) => {
  const rawImage = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : '';
  const requestedMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'image/jpeg';
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const mimeType = allowedMimes.has(requestedMime) ? requestedMime : 'image/jpeg';
  const cleanBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();

  if (!cleanBase64 || cleanBase64.length < 32) {
    return res.status(400).json({ error: 'INVALID_IMAGE', message: 'Valid image data is required.' });
  }
  if (cleanBase64.length > 16_000_000) {
    return res.status(413).json({ error: 'IMAGE_TOO_LARGE', message: 'Image exceeds 12MB size limit.' });
  }

  const geminiKey = getActiveGeminiKey();
  if (!geminiKey) {
    return res.status(503).json({
      error: 'OCR_UNAVAILABLE',
      message: 'AI OCR service is not configured on this server.',
    });
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        store: false,
        generation_config: {
          thinking_level: 'minimal',
        },
        system_instruction:
          'You are an accurate document OCR engine supporting Bengali, English, Arabic, Hindi, and mixed scripts. ' +
          'Extract each visible line of text cleanly with 0-1000 normalized bounding box coordinates (ymin, xmin, ymax, xmax).',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: cleanBase64,
          },
          {
            type: 'text',
            text:
              'Detect all readable horizontal text lines in reading order. For each line return: ' +
              'text (exact text on the line), ymin (top 0-1000), xmin (left 0-1000), ymax (bottom 0-1000), xmax (right 0-1000), and isBold (boolean).',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              lines: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    text: { type: 'string' },
                    ymin: { type: 'number' },
                    xmin: { type: 'number' },
                    ymax: { type: 'number' },
                    xmax: { type: 'number' },
                    isBold: { type: 'boolean' },
                  },
                  required: ['text', 'ymin', 'xmin', 'ymax', 'xmax'],
                },
              },
            },
            required: ['lines'],
          },
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(Object.assign(new Error('OCR timeout'), { status: 504 })), 14000)
      ),
    ]);

    const rawOut = (interaction.output_text || '{"lines":[]}').trim();
    const parsed = JSON.parse(rawOut);
    const rawLines = Array.isArray(parsed?.lines) ? parsed.lines : [];
    const lines = rawLines
      .filter((l: any) => typeof l?.text === 'string' && l.text.trim().length > 0)
      .slice(0, 120)
      .map((l: any) => {
        const ymin = Number(l.ymin);
        const xmin = Number(l.xmin);
        const ymax = Number(l.ymax);
        const xmax = Number(l.xmax);
        const hasBox = Number.isFinite(ymin) && Number.isFinite(xmin) && Number.isFinite(ymax) && Number.isFinite(xmax);
        const isThousandScale = hasBox && (ymax > 100 || xmax > 100 || ymin > 100 || xmin > 100);
        const div = isThousandScale || hasBox ? 10 : 1;

        const xPct = hasBox
          ? Math.max(0, Math.min(97, xmin / div))
          : Math.max(0, Math.min(97, Number(l.xPct) || 0));
        const yPct = hasBox
          ? Math.max(0, Math.min(97, ymin / div))
          : Math.max(0, Math.min(97, Number(l.yPct) || 0));
        const wPct = hasBox
          ? Math.max(2, Math.min(100 - xPct, (xmax - xmin) / div))
          : Math.max(2, Math.min(100 - xPct, Number(l.wPct) || 20));
        const hPct = hasBox
          ? Math.max(1.4, Math.min(18, (ymax - ymin) / div))
          : Math.max(1.4, Math.min(18, Number(l.hPct) || 2.8));

        return {
          text: String(l.text).trim(),
          xPct: Number(xPct.toFixed(2)),
          yPct: Number(yPct.toFixed(2)),
          wPct: Number(wPct.toFixed(2)),
          hPct: Number(hPct.toFixed(2)),
          isBold: Boolean(l.isBold),
        };
      });

    return res.json({ lines });
  } catch (err: any) {
    const status = Number(err?.status) || 500;
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      error: 'OCR_FAILED',
      message: err?.message || 'Could not extract text lines from document image.',
    });
  }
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
  audioVerifiedGender?: boolean;
}

interface TranscriptCacheEntry {
  hasTimestampedCaptions: boolean;
  hasSpeech?: boolean;
  isMusicVideo?: boolean;
  sourceLang: string;
  spokenLanguage?: string;
  detectedSourceLang: 'bn' | 'hi' | 'other';
  detectedGender: 'male' | 'female';
  targetLang: 'bn' | 'hi';
  chunkStartSec?: number;
  chunkEndSec?: number;
  hasMoreChunks?: boolean;
  durationSec?: number;
  segments: TranscriptSegmentOut[];
}

const SERVER_CHUNK_CACHE = new Map<string, {
  chunkStartSec: number;
  chunkEndSec: number;
  hasMoreChunks: boolean;
  durationSec?: number;
  spokenLanguage?: string;
  segments: TranscriptSegmentOut[];
}>();
const SERVER_TRANSCRIPT_INFLIGHT = new Map<string, Promise<TranscriptCacheEntry>>();
const SERVER_CHUNK_INFLIGHT = new Map<string, Promise<any>>();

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
const SERVER_TTS_INFLIGHT = new Map<string, Promise<TtsCacheEntry | null>>();
const SERVER_TRANSCRIPT_CACHE = new Map<string, TranscriptCacheEntry>();
const PREWARM_SEEN_KEYS = new Set<string>();
let activeBgPrewarms = 0;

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
  captionLangIsAsr?: boolean;
  captionTexts?: string[];
  title?: string;
  description?: string;
}): 'bn' | 'hi' | 'other' {
  const code = String(opts.captionLangCode || '').trim().toLowerCase();
  const titleText = String(opts.title || '');
  const titleBn = (titleText.match(/[\u0980-\u09FF]/g) || []).length;
  const titleHi = (titleText.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;

  // Never let a fan-added manual bn/hi subtitle on a foreign video override source language unless ASR or confirmed by title/captions!
  const spokenSample = (opts.captionTexts || []).slice(0, 24).join(' ');
  const sample = spokenSample.trim().length >= 20 ? spokenSample : titleText;
  const bnCount = (sample.match(/[\u0980-\u09FF]/g) || []).length;
  const hiCount = (sample.match(/[\u0900-\u0963\u0966-\u097F]/g) || []).length;
  const latinCount = (sample.match(/[A-Za-z]/g) || []).length;
  const totalLetters = bnCount + hiCount + latinCount;

  if (code.startsWith('bn') && (opts.captionLangIsAsr || titleBn >= 3 || (bnCount >= 6 && bnCount >= totalLetters * 0.35))) {
    return 'bn';
  }
  if (code.startsWith('hi') && (opts.captionLangIsAsr || titleHi >= 3 || (hiCount >= 6 && hiCount >= totalLetters * 0.35))) {
    return 'hi';
  }

  if (totalLetters >= 6) {
    if (bnCount >= 4 && bnCount >= totalLetters * 0.45 && bnCount >= hiCount) return 'bn';
    if (hiCount >= 4 && hiCount >= totalLetters * 0.45 && hiCount > bnCount) return 'hi';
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

  const femWordsRe = /\b(?:apu|didi|boudi|bhabhi|mrs|miss|ms|sister|sis|mom|mummy|mommy|mother|actress|queen|girl|girls|girly|woman|women|lady|ladies|bride|bridal|makeup|skincare|lipstick|mehendi|mehndi|saree|lehenga|kurti|hijab|abaya|beauty|princess|diva|wifey|bestie|kitchen with|rasoi|ranna|rannaghor)\b/gi;
  const maleWordsRe = /\b(?:bhai|dada|sir|mr|brother|father|dad|actor|king|boy|boys|man|men|gentleman|guy|guys|uncle|prince|mrbeast|lamborghini|supercar|bodybuilder)\b/gi;
  const bnFemRe = /(?<![\u0980-\u09FF])(?:আপু|দিদি|মেয়ে|মেয়ে|বোন|মা|ম্যাডাম|অভিনেত্রী|বউ|ভাবী|বৌদি|স্বামী|বর|শাড়ি|শাড়ি|সাজ|সাজগোজ|রান্নাঘর|লিপস্টিক|মেহেন্দি)(?![\u0980-\u09FF])/g;
  const bnMaleRe = /(?<![\u0980-\u09FF])(?:ভাই|দাদা|স্যার|ছেলে|অভিনতা|অভিনেতা|মামা|চাচা|বউকে|স্ত্রী)(?![\u0980-\u09FF])/g;

  femaleScore += (lower.match(femWordsRe) || []).length * 2.2;
  maleScore += (lower.match(maleWordsRe) || []).length * 2;
  femaleScore += (combined.match(bnFemRe) || []).length * 2.4;
  maleScore += (combined.match(bnMaleRe) || []).length * 2;

  const femNames = /\b(nusrat|tanjin|mehazabien|tasnim|sadia|ayesha|fatema|faria|sabina|mithila|porimoni|bidya|puja|pooja|srabanti|subhashree|mimi|koel|alia|deepika|priyanka|katrina|kareena|anushka|shraddha|ananya|sara|janhvi|kriti|shreya|neha|sunidhi|riya|priya|nisha|tanvi|aditi|radhika|sneha|divya|anjali|megha|kiran|swati|pallavi|rashmi|aishwarya|jannat|tisha|moushumi|purnima|keya|sumaiya|mahira|hania|iqra|zara|nadia|farhana|samira|sharmin|nasrin|tania|sonia|kiara|palak|shilpa|madhuri|kajol|rani|vidya|kangana|taapsee|rashmika|samantha|tamanna|mouni|shehnaaz|taylor|selena|ariana|billie|emma|sophia|olivia|sarah|jessica|emily|rachel|maria|lisa|jennie|jisoo|sabrina|dua|zendaya|jennifer|charlotte|amelia|isabella|mia|harper|evelyn|abigail|ella|chloe|grace|lily|hannah|natalie|zoey|ava|bella|maya|naomi|elena|claire|lucy|anna|alice|julia|kate|laura|megan|ashley|nicole|kylie|kendall|hailey|gigi|adele|shakira|rihanna|beyonce|katy|diana|nastya)\b/i;
  const maleNames = /\b(sakib|shakib|tamim|arafat|rafi|tanvir|farhan|tahsan|afran|nisho|mosharraf|chancal|salman|shahrukh|amir|aamir|hrithik|ranbir|ranveer|akshay|ajay|virat|rohit|dhoni|arijit|atif|sonu|jubin|dhruv|carryminati|ashish|bhuvan|harsh|mrbeast|pewdiepie|markiplier|linus|mkbhd|john|david|alex|michael|james|robert|daniel|chris|karl|stefanovic|whistlindiesel|rahul|aman|arjun|varun|kartik|vicky|sidharth|ayushmann|rajkummar|pankaj|nawaz|manoj|kapil|elvish|fukra|triggered|techno|vlad|niki|jawed)\b/i;

  // Give higher weight when the creator name itself matches a clear female/male name
  const creatorLower = String(opts.creatorName || '').toLowerCase();
  if (femNames.test(creatorLower)) femaleScore += 7;
  if (maleNames.test(creatorLower)) maleScore += 7;
  if (femNames.test(lower)) femaleScore += 4;
  if (maleNames.test(lower)) maleScore += 4;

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
    // Strictly match male vs female voice models regardless of age so boys/young males never get female voices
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
    if (age === 'elder') {
      voice = gender === 'female' ? 'bn-BD-NabanitaNeural' : 'bn-BD-PradeepNeural';
    } else {
      voice = gender === 'female' ? bnFemales[spSlot % bnFemales.length] : bnMales[spSlot % bnMales.length];
    }
    edgeLang = voice.startsWith('bn-IN') ? 'bn-IN' : 'bn-BD';
  }

  // Distinct real-human pitch offsets in % keeping male strictly masculine & female strictly feminine!
  const femaleSlotPitches = [0, +5, -3, +7, +2, -4, +4, -1];
  const maleSlotPitches = [-8, 0, -12, +3, -5, +1, -10, -3];
  let pitchPct = gender === 'female' ? femaleSlotPitches[spSlot] : maleSlotPitches[spSlot];
  const baseFlowBoost = 4; // Crisp, natural fluent human pace matching rapid dialogue
  let ratePct =
    baseFlowBoost +
    (typeof rateHint === 'number' && Number.isFinite(rateHint) ? Math.max(-10, Math.min(40, Math.round(rateHint))) : 0);
  let volumePct = 0;

  if (age === 'child') {
    pitchPct = gender === 'female' ? 19 + (spSlot % 2) * 3 : 10 + (spSlot % 2) * 2;
    ratePct += 6;
  } else if (age === 'young') {
    pitchPct = gender === 'female' ? femaleSlotPitches[spSlot] + 3 : Math.min(5, maleSlotPitches[spSlot] + 4);
    ratePct += 4;
  } else if (age === 'elder') {
    pitchPct = gender === 'male' ? -14 : -6;
    ratePct -= 6;
  } else if (tone === 'deep') {
    pitchPct = Math.min(pitchPct, gender === 'male' ? -12 : -5);
    ratePct -= 2;
  } else if (tone === 'light') {
    pitchPct = Math.max(pitchPct, gender === 'male' ? +3 : +7);
    ratePct += 3;
  }

  switch (emotion) {
    case 'cry':
      pitchPct -= 3;
      ratePct -= 10;
      volumePct = -10;
      break;
    case 'sad':
      pitchPct -= 3;
      ratePct -= 7;
      volumePct = -6;
      break;
    case 'sigh':
      pitchPct -= 2;
      ratePct -= 5;
      volumePct = -5;
      break;
    case 'whisper':
      pitchPct += 1;
      ratePct -= 6;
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

  ratePct = Math.max(-12, Math.min(46, ratePct));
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

interface EdgePoolLane {
  ws: WebSocket | null;
  lastUsedAt: number;
  queue: Promise<void>;
}

const EDGE_POOL_SIZE = 4;
const EDGE_IDLE_TTL_MS = 15000;
const edgePoolLanes: EdgePoolLane[] = Array.from({ length: EDGE_POOL_SIZE }, () => ({
  ws: null,
  lastUsedAt: 0,
  queue: Promise.resolve(),
}));
let edgeLaneCursor = 0;

function resetEdgeLane(lane: EdgePoolLane): void {
  if (lane.ws) {
    try {
      lane.ws.terminate();
    } catch {
      // ignore
    }
  }
  lane.ws = null;
  lane.lastUsedAt = 0;
}

async function openFreshEdgeWebSocket(lane: EdgePoolLane): Promise<WebSocket> {
  const now = Date.now();
  if (
    lane.ws &&
    lane.ws.readyState === WebSocket.OPEN &&
    now - lane.lastUsedAt < EDGE_IDLE_TTL_MS
  ) {
    return lane.ws;
  }
  resetEdgeLane(lane);

  const majorVer = String(edgeDrm.CHROMIUM_FULL_VERSION || '130.0.0.0').split('.')[0];
  const wsUrl = `wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1?Ocp-Apim-Subscription-Key=${edgeDrm.TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${edgeDrm.generateSecMsGecToken_V2()}&Sec-MS-GEC-Version=${edgeDrm.SEC_MS_GEC_VERSION_V2}`;
  const ws = new WebSocket(wsUrl, {
    family: 4,
    handshakeTimeout: 2600,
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
    }, 2800);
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
    if (lane.ws === ws) {
      lane.ws = null;
      lane.lastUsedAt = 0;
    }
  });
  ws.on('error', () => {
    if (lane.ws === ws) {
      lane.ws = null;
      lane.lastUsedAt = 0;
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

  lane.ws = ws;
  lane.lastUsedAt = Date.now();
  return ws;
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
    }, 3200);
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
  const lane = edgePoolLanes[edgeLaneCursor % EDGE_POOL_SIZE];
  edgeLaneCursor = (edgeLaneCursor + 1) % EDGE_POOL_SIZE;

  const runJob = async (): Promise<Buffer | null> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const ws = await openFreshEdgeWebSocket(lane);
        const buf = await synthesizeEdgeViaSocket({ ...opts, ws });
        if (buf.byteLength > 256) {
          lane.lastUsedAt = Date.now();
          return buf;
        }
      } catch {
        resetEdgeLane(lane);
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 90));
      }
    }
    // Fast one-shot library fallback only if persistent pooled lane failed twice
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
        timeout: 3200,
      });
      await tts.ttsPromise(opts.text, tmpOut);
      const buf = await fs.promises.readFile(tmpOut);
      if (buf.byteLength > 256) return buf;
    } catch {
      // fall through cleanly to Google mirror
    } finally {
      void fs.promises.unlink(tmpOut).catch(() => {});
    }
    return null;
  };

  let result: Buffer | null = null;
  lane.queue = lane.queue.then(async () => {
    result = await runJob();
  });
  await lane.queue;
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
      eqWarmth =
        opts.gender === 'male'
          ? ',highpass=f=135,equalizer=f=280:t=q:w=1.1:g=3.6,equalizer=f=3200:t=q:w=1.5:g=-3.0,equalizer=f=6600:t=q:w=2.0:g=-1.6'
          : ',highpass=f=165,equalizer=f=2600:t=q:w=1.3:g=2.8,equalizer=f=6800:t=q:w=2.0:g=-1.4';
    } else if (opts.age === 'elder' || opts.tone === 'deep') {
      eqWarmth =
        opts.gender === 'female'
          ? ',highpass=f=80,equalizer=f=200:t=q:w=1.1:g=3.2,equalizer=f=5600:t=q:w=1.8:g=-2.4'
          : ',highpass=f=62,equalizer=f=135:t=q:w=1.1:g=4.0,equalizer=f=4800:t=q:w=1.8:g=-2.0';
    } else if (opts.age === 'young' || opts.tone === 'light' || slot === 1) {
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

function isMusicOrSongOrRemixVideoServer(opts: {
  title?: string;
  description?: string;
  creatorName?: string;
  youtubeCategoryId?: string;
}): boolean {
  const title = String(opts.title || '').trim();
  const creator = String(opts.creatorName || '').trim();
  const desc = String(opts.description || '').slice(0, 600);
  const full = `${title} ${creator} ${desc}`.toLowerCase();

  // Never block actual spoken dialogue shows, dramas, vlogs, podcasts, reviews, or comedy skits that merely contain BGM/meme clips
  const spokenShowSignal = /\b(natok|drama|episode|ep\s*\d+|full movie|movie scene|dialogue|vlog|podcast|interview|review|explained|story|short film|comedy|roast|prank|reaction|documentary|tutorial|recipe|news|match|highlights|speech|lecture|sermon|waz|নাটক|পর্ব|ভ্লগ|সাক্ষাৎকার|কমেডি|গল্প|রিভিউ|পডকাস্ট)\b/i.test(title);

  if (String(opts.youtubeCategoryId || '') === '10' && !spokenShowSignal) {
    return true;
  }

  const strongMusicTitleRe =
    /\b(official\s*(?:hd\s*)?(?:music\s*)?video\s*song|official\s*music\s*video|official\s*video\s*song|full\s*(?:video\s*|audio\s*)?song|lyrical\s*(?:video|song)?|lyric\s*video|audio\s*song|video\s*song|music\s*video|cover\s*song|unplugged\s*song|jukebox|audio\s*jukebox|mashup|dj\s*remix|remix\s*song|karaoke|instrumental(?:\s*(?:music|mix|track|version))?|slowed\s*(?:\+|and|&)\s*reverb|bass\s*boosted|title\s*track|theme\s*song|item\s*song|bhojpuri\s*song|hindi\s*song|bangla\s*song|punjabi\s*song|english\s*song|new\s*song|latest\s*song|hit\s*song|sad\s*song|romantic\s*song|love\s*song|music\s*only|bgm\s*only|only\s*music|no\s*dialogue)\b|(?:মিউজিক\s*ভিডিও|গানের\s*ভিডিও|অফিশিয়াল\s*গান|ফুল\s*গান|অডিও\s*গান|লিরিক্যাল|রিমিক্স\s*গান|ডিজে\s*গান|নতুন\s*গান|ফিউশন\s*গান|नया\s*गाना|फुल\s*सॉन्ग|वीडियो\s*सॉन्ग|ऑफिशियल\s*सॉन्ग|लिरिकल|रीमिक्स\s*सॉन्ग)/i;
  if (strongMusicTitleRe.test(title) && !/\b(natok|drama|episode|vlog|podcast|interview|review)\b/i.test(title)) {
    return true;
  }

  if (/[♪♫♬🎵🎶]/.test(title) && !spokenShowSignal) {
    return true;
  }

  if (!spokenShowSignal) {
    const labelChannel = /(?:\s-\s*topic$|vevo\b|t-series\b|zee\s*music|saregama|sony\s*music|tips\s*official|yrf\b|coke\s*studio|eagle\s*music|g\s*series|cd\s*choice|sangeeta\s*music|svf\s*music)/i.test(creator);
    const hasSongWord = /\b(song|songs|music|remix|lofi|lo-fi|ft\.|feat\.|singer|album|melody|গান|সঙ্গীত|সংগীত|गाना|सॉन्ग)\b/i.test(full);
    if (labelChannel && hasSongWord) return true;
  }

  return false;
}

const NON_SPEECH_STAGE_TOKEN_RE = /^(?:(?:music|background\s*music|bgm|song|singing|music\s*playing|music\s*plays|remix|dj\s*remix|meme|meme\s*sound|sound|sound\s*effect|sfx|audio|instrumental|applause|clapping|laughter|laughing|cheering|inaudible|silence|groans?|sighs?|gasps?|crying|sobbing|whispering|মিউজিক|ব্যাকগ্রাউন্ড\s*মিউজিক|গান|সংগীত|সঙ্গীত|রিমিক্স|মিম|মিম\s*সাউন্ড|সাউন্ড|শব্দ|হাততালি|হাসি|হাহা|म्यूजिक|म्यूज़िक|पार्श्व\s*संगीत|संगीत|गाना|रीमिक्स|मीम|ताली|हंसी|ध्वनि)[\s.।!?,:;~-]*)+$/i;

const TRANSLATION_FAILURE_TEXT_RE = /(?:ট্রান্সলেট\s*করতে\s*পারছি\s*না|অনুবাদ\s*করতে\s*পারছি\s*না|অনুবাদ\s*করা\s*(?:যাচ্ছে|সম্ভব)\s*না|unable\s*to\s*translate|cannot\s*translate|can't\s*translate|could\s*not\s*translate|translation\s*(?:failed|unavailable)|ट्रांसलेट\s*नहीं\s*कर\s*पा\s*रहा|अनुवाद\s*नहीं\s*(?:हो\s*सकता|कर\s*पा))/i;

function sanitizeDubSpeechTextServer(raw: string): string {
  let s = decodeXmlEntities(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[♪♫♬🎵🎶]+/g, ' ')
    .replace(/^>>+\s*/g, '')
    .replace(/(?:\[|\(|【|\*)\s*[^\]\)】\*]{0,50}?(?:music|bgm|song|singing|remix|meme|sfx|sound|applause|laughter|laughing|cheering|inaudible|instrumental|woman|man|female|male|girl|boy|child|kid|speaker|মিউজিক|গান|সংগীত|সঙ্গীত|রিমিক্স|মিম|শব্দ|হাততালি|হাসি|म्यूजिक|म्यूज़िक|संगीत|गाना|रीमिक्स|मीम|ताली|हंसी)[^\]\)】\*]{0,50}?(?:\]|\)|】|\*)/gi, ' ')
    .replace(/^[A-Z\u0980-\u09FF\u0900-\u097F][A-Za-z0-9\u0980-\u09FF\u0900-\u097F .-]{1,22}:\s+/g, '')
    .replace(/\[\s*\]|\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s || !/[\p{L}\p{N}]/u.test(s)) return '';
  if (NON_SPEECH_STAGE_TOKEN_RE.test(s)) return '';
  if (TRANSLATION_FAILURE_TEXT_RE.test(s)) return '';
  return s;
}

function cleanCaptionText(raw: string): string {
  return sanitizeDubSpeechTextServer(raw);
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

function normalizeCaptionDedupeKey(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimRollingPrefixWords(prevRaw: string, nextRaw: string): string {
  const prevNorm = normalizeCaptionDedupeKey(prevRaw);
  const nextNorm = normalizeCaptionDedupeKey(nextRaw);
  if (!prevNorm || !nextNorm) return nextRaw.trim();
  if (nextNorm === prevNorm || prevNorm.includes(nextNorm)) return '';
  if (nextNorm.startsWith(prevNorm + ' ')) {
    const prevWordCount = prevNorm.split(' ').length;
    const rawWords = nextRaw.trim().split(/\s+/);
    if (rawWords.length > prevWordCount) {
      return rawWords.slice(prevWordCount).join(' ').trim();
    }
  }
  return nextRaw.trim();
}

function parseRawCaptionsPayload(rawBody: string): RawCaptionCue[] {
  const body = String(rawBody || '').trim();
  if (!body) return [];

  if (body.startsWith('{')) {
    try {
      const json = JSON.parse(body);
      const events = Array.isArray(json?.events) ? json.events : [];
      const out: RawCaptionCue[] = [];
      let lastAddedNorm = '';
      let lastAddedEnd = -10;
      for (const ev of events) {
        const segs = Array.isArray(ev?.segs) ? ev.segs : [];
        const rawCombined = segs.map((s: any) => String(s?.utf8 || '')).join('');
        let text = cleanCaptionText(rawCombined);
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
        if (lastAddedNorm && startSec - lastAddedEnd <= 2.5) {
          text = trimRollingPrefixWords(lastAddedNorm, text);
          if (!text) continue;
        }
        const normKey = normalizeCaptionDedupeKey(text);
        if (!normKey || (normKey === lastAddedNorm && startSec - lastAddedEnd <= 3.0)) continue;
        lastAddedNorm = normKey;
        lastAddedEnd = endSec;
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
    let lastNorm = '';
    while ((m = pRe.exec(body)) !== null) {
      const startSec = parseTimestampToSeconds(m[1]);
      const endSec = Math.max(startSec + 0.45, parseTimestampToSeconds(m[2]));
      const text = cleanCaptionText(m[3]);
      if (!text) continue;
      const norm = normalizeCaptionDedupeKey(text);
      if (!norm || norm === lastNorm) continue;
      lastNorm = norm;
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
    let lastNorm = '';
    while ((m = tRe.exec(body)) !== null) {
      const startSec = Number(m[1]) || 0;
      const durSec = Math.max(0.5, Number(m[2]) || 2.2);
      const text = cleanCaptionText(m[3]);
      if (!text) continue;
      const norm = normalizeCaptionDedupeKey(text);
      if (!norm || norm === lastNorm) continue;
      lastNorm = norm;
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
    let lastAddedNorm = '';
    let lastAddedEnd = -10;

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
        const firstCleanNorm = normalizeCaptionDedupeKey(cleanCaptionText(payloadLines[0]));
        if (
          firstCleanNorm &&
          (firstCleanNorm === lastAddedNorm ||
            lastAddedNorm.endsWith(firstCleanNorm) ||
            firstCleanNorm.endsWith(lastAddedNorm))
        ) {
          targetLines = payloadLines.slice(1);
        }
      }

      const rawTargeted = targetLines.join(' ');
      let cleaned = cleanCaptionText(rawTargeted);
      if (!cleaned) continue;

      if (lastAddedNorm && cueStartSec - lastAddedEnd <= 2.5) {
        cleaned = trimRollingPrefixWords(lastAddedNorm, cleaned);
        if (!cleaned) continue;
      }

      const normalizedLower = cleaned.toLowerCase();
      const normKey = normalizeCaptionDedupeKey(cleaned);
      if (!normKey || (normKey === lastAddedNorm && cueStartSec - lastAddedEnd <= 3.0)) continue;

      lastAddedPlain = normalizedLower;
      lastAddedNorm = normKey;
      lastAddedEnd = cueEndSec;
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
  hasExplicitGender?: boolean;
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
    hasExplicitGender?: boolean;
  }> = [];

  // Determine whether this video genuinely has 2+ distinct speakers vs a single narrator (1 person = 1 consistent voice!)
  const fullContext = `${metaContext?.title || ''} ${(metaContext?.description || '').slice(0, 400)}`;
  const explicitSpeakerLabels = new Set(rawSegments.map((r) => r.speakerLabel).filter(Boolean));
  const explicitGenderSet = new Set(rawSegments.map((r) => r.explicitGender).filter(Boolean));
  const explicitTurnsCount = rawSegments.filter((r) => r.speakerChange || r.speakerLabel || r.explicitGender).length;
  const questionTurnCount = rawSegments.filter((r, idx) => {
    if (!/\?$/.test(r.text.trim()) || !rawSegments[idx + 1]) return false;
    const gap = rawSegments[idx + 1].startSec - r.endSec;
    return gap >= 0.35 && /^(?:yes|yeah|no|wait|well|actually|i\s|it's|sure|maybe|okay|হ্যাঁ|না|আরে|আসলে|हाँ|नहीं|अरे)/i.test(rawSegments[idx + 1].text.trim());
  }).length;
  const hasTrueCoedHint = /\b(couple|husband|wife|boyfriend|girlfriend|brother and sister|he and she|mom and dad|boy and girl|ছেলে মেয়ে|স্বামী স্ত্রী|पति पत्नी)\b/i.test(fullContext);
  const hasTwoGendersInCaptions = explicitGenderSet.has('male') && explicitGenderSet.has('female');
  const isMultiSpeakerScene =
    explicitSpeakerLabels.size >= 2 ||
    hasTwoGendersInCaptions ||
    explicitTurnsCount >= 3 ||
    questionTurnCount >= 3 ||
    hasTrueCoedHint;
  const hasChildInScene = /\b(little boy|little girl|toddler|baby|kindergarten|বাচ্চা|শিশু|बच्चा|बच्ची)\b/i.test(
    `${fullContext} ${rawSegments.slice(0, 50).map((r) => r.text).join(' ')}`
  );
  const sceneCastSize = isMultiSpeakerScene
    ? explicitSpeakerLabels.size >= 3 || /\b(friends|family|squad|group|panel)\b/i.test(fullContext)
      ? 3
      : 2
    : 1;

  interface CastProfile {
    speakerId: number;
    gender: 'male' | 'female';
    ageGroup: VoiceAgeGroup;
    voiceTone: VoiceTone;
    hasExplicitGender?: boolean;
  }

  const speakerRegistry = new Map<string, CastProfile>();
  const castSlots: CastProfile[] = [];
  const otherGender: 'male' | 'female' = fallbackGender === 'male' ? 'female' : 'male';
  const tonesCycle: VoiceTone[] = ['medium', 'light', 'deep'];

  for (let i = 0; i < sceneCastSize; i++) {
    // Only assign opposite gender to slot 1+ when video genuinely has both male & female evidence!
    const allowOppositeGender = hasTrueCoedHint || hasTwoGendersInCaptions;
    const slotGender: 'male' | 'female' =
      i === 0 ? fallbackGender : allowOppositeGender && i % 2 === 1 ? otherGender : fallbackGender;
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
        hasExplicitGender: Boolean(cue.explicitGender),
      };
      speakerRegistry.set(cue.speakerLabel, profile);
      return profile;
    }

    // Explicit gender/age tag inside speech -> jump to matching voice immediately
    if (cue.explicitGender && cue.explicitGender !== curSpeaker.gender) {
      const matching = castSlots.find((c) => c.gender === cue.explicitGender && (!cue.explicitAge || c.ageGroup === cue.explicitAge));
      if (matching) {
        activeCastCursor = matching.speakerId;
        return { ...matching, hasExplicitGender: true };
      }
      const created: CastProfile = {
        speakerId: nextCustomSpeakerId++,
        gender: cue.explicitGender,
        ageGroup: cue.explicitAge || 'adult',
        voiceTone: cue.explicitTone || 'medium',
        hasExplicitGender: true,
      };
      castSlots.push(created);
      activeCastCursor = created.speakerId;
      return created;
    }

    if (cue.explicitAge && cue.explicitAge !== curSpeaker.ageGroup) {
      const matching = castSlots.find((c) => c.ageGroup === cue.explicitAge);
      if (matching) {
        activeCastCursor = matching.speakerId;
        return { ...matching, hasExplicitGender: Boolean(cue.explicitGender || matching.hasExplicitGender) };
      }
      return {
        speakerId: nextCustomSpeakerId++,
        gender: cue.explicitGender || curSpeaker.gender,
        ageGroup: cue.explicitAge,
        voiceTone: cue.explicitAge === 'child' ? 'light' : 'deep',
        hasExplicitGender: Boolean(cue.explicitGender),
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
        hasExplicitGender: Boolean(cue.explicitGender),
      };
    }

    return {
      ...curSpeaker,
      gender: cue.explicitGender || curSpeaker.gender,
      ageGroup: cue.explicitAge || curSpeaker.ageGroup,
      voiceTone: cue.explicitTone || curSpeaker.voiceTone,
      hasExplicitGender: Boolean(cue.explicitGender || curSpeaker.hasExplicitGender),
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
    let text = curBuf.join(' ').trim();
    const prevSeg = merged[merged.length - 1];
    if (prevSeg && curStart - prevSeg.endSec <= 3.0) {
      text = trimRollingPrefixWords(prevSeg.text, text);
      if (!text) return;
      const prevNorm = normalizeCaptionDedupeKey(prevSeg.text);
      const curNorm = normalizeCaptionDedupeKey(text);
      if (!curNorm || curNorm === prevNorm || prevNorm.endsWith(curNorm)) return;
    }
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
      hasExplicitGender: Boolean(activeSpeaker.hasExplicitGender),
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
  hasExplicitGender?: boolean;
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
    hasExplicitGender?: boolean;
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
      hasExplicitGender: Boolean(markers.explicitGender),
    });
  }
  return out.length >= 3 ? out : [];
}

async function synthesizeAndShapeTtsCached(opts: {
  text: string;
  lang: 'bn' | 'hi' | 'en';
  gender: 'male' | 'female';
  age: VoiceAgeGroup;
  tone: VoiceTone;
  speakerId: number;
  emotion: VoiceEmotion;
  breathBefore: boolean;
  rateHint: number;
}): Promise<{ buffer: Buffer; contentType: string; isFallback?: boolean } | null> {
  const { gender, age, tone, speakerId, emotion, breathBefore, rateHint } = opts;
  let text = String(opts.text || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  if (!text) return null;
  const lang = opts.lang;
  if (emotion === 'laugh' && !/(?:হাহা|হাসি|হা হা|हाहा|हा हा)/i.test(text)) {
    text = lang === 'hi' ? `हाहा, ${text}` : lang === 'bn' ? `হাহা, ${text}` : `Haha, ${text}`;
  }
  const speakerSlot = speakerId % 8;
  const cacheKey = `v7:${lang}:${gender}:${age}:${tone}:${emotion}:${breathBefore ? 1 : 0}:${Math.round(rateHint)}:${speakerSlot}:${text}`;
  const cached = SERVER_TTS_CACHE.get(cacheKey);
  if (cached) return { ...cached, isFallback: false };

  const inflight = SERVER_TTS_INFLIGHT.get(cacheKey);
  if (inflight) {
    const res = await inflight;
    return res ? { ...res, isFallback: false } : null;
  }

  const job = (async (): Promise<TtsCacheEntry | null> => {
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
      if (SERVER_TTS_CACHE.size >= 900) {
        SERVER_TTS_CACHE.clear();
      }
      const entry = { buffer: shapedBuf, contentType };
      SERVER_TTS_CACHE.set(cacheKey, entry);
      return entry;
    }
    return null;
  })().finally(() => {
    SERVER_TTS_INFLIGHT.delete(cacheKey);
  });

  SERVER_TTS_INFLIGHT.set(cacheKey, job);
  const edgeEntry = await job;
  if (edgeEntry) return { ...edgeEntry, isFallback: false };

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
        signal: AbortSignal.timeout(2500),
      });
      if (!upstream.ok) continue;
      const arrBuf = await upstream.arrayBuffer();
      if (arrBuf.byteLength < 128) continue;
      return { buffer: Buffer.from(arrBuf), contentType: 'audio/mpeg', isFallback: true };
    } catch {
      // try next TTS mirror
    }
  }
  return null;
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

  const rawQ = sanitizeDubSpeechTextServer(String(req.query.q || ''));
  if (!rawQ) {
    return res.status(204).end();
  }

  const result = await synthesizeAndShapeTtsCached({
    text: rawQ,
    lang,
    gender,
    age,
    tone,
    speakerId,
    emotion,
    breathBefore,
    rateHint,
  });

  if (result) {
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', result.isFallback ? 'no-store' : 'public, max-age=86400');
    return res.send(result.buffer);
  }

  res.status(502).json({ error: 'TTS audio temporarily unavailable' });
});

function extractJsonArrayAfterKey(source: string, keyMarker: string): any[] | null {
  const idx = source.indexOf(keyMarker);
  if (idx === -1) return null;
  const arrStart = source.indexOf('[', idx + keyMarker.length);
  if (arrStart === -1) return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = arrStart; i < source.length && i < arrStart + 120000; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(arrStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const YT_AUDIO_URL_CACHE = new Map<string, { url: string; expiresAt: number }>();

async function resolveYoutubeAudioStreamUrl(youtubeId: string): Promise<string | null> {
  const cached = YT_AUDIO_URL_CACHE.get(youtubeId);
  if (cached && cached.expiresAt > Date.now()) return cached.url;

  const pipedHosts = [
    'https://api.piped.private.coffee',
    'https://pipedapi.ducks.party',
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
  ];
  const invHosts = await getHealthyInvidiousHosts();

  const tryHost = async (fn: () => Promise<string | null>): Promise<string> => {
    const u = await fn();
    if (!u) throw new Error('no stream');
    return u;
  };

  try {
    const url = await Promise.any([
      ...pipedHosts.map((h) =>
        tryHost(async () => {
          const r = await fetch(`${h}/streams/${youtubeId}`, { signal: AbortSignal.timeout(4000) });
          if (!r.ok) return null;
          const j: any = await r.json();
          const auds: any[] = Array.isArray(j?.audioStreams) ? j.audioStreams : [];
          auds.sort((a, b) => Number(b?.bitrate || 0) - Number(a?.bitrate || 0));
          return auds[0]?.url ? String(auds[0].url) : null;
        })
      ),
      ...invHosts.slice(0, 3).map((h) =>
        tryHost(async () => {
          const r = await fetch(`${h}/api/v1/videos/${youtubeId}`, { signal: AbortSignal.timeout(3500) });
          if (!r.ok) return null;
          const j: any = await r.json();
          const auds: any[] = (Array.isArray(j?.adaptiveFormats) ? j.adaptiveFormats : []).filter((f: any) =>
            String(f?.type || '').startsWith('audio/')
          );
          auds.sort((a, b) => Number(b?.bitrate || 0) - Number(a?.bitrate || 0));
          return auds[0]?.url ? String(auds[0].url) : null;
        })
      ),
    ]);
    YT_AUDIO_URL_CACHE.set(youtubeId, { url, expiresAt: Date.now() + 20 * 60 * 1000 });
    return url;
  } catch {
    return null;
  }
}

app.get('/api/video/audio-stream/:youtubeId', ah(async (req: Request, res: Response) => {
  const youtubeId = String(req.params.youtubeId || '').trim();
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) {
    return res.status(400).json({ error: 'Invalid youtubeId' });
  }
  const streamUrl = await resolveYoutubeAudioStreamUrl(youtubeId);
  if (!streamUrl) {
    return res.status(404).json({ error: 'Audio stream unavailable' });
  }
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  };
  if (req.headers.range) {
    headers.Range = String(req.headers.range);
  }
  const upstreamAbort = new AbortController();
  const onDisconnect = () => upstreamAbort.abort();
  req.on('close', onDisconnect);
  const connectTimer = setTimeout(() => upstreamAbort.abort(), 10000);
  let upstream: globalThis.Response;
  try {
    upstream = await fetch(streamUrl, {
      headers,
      signal: upstreamAbort.signal,
    });
  } finally {
    clearTimeout(connectTimer);
  }
  if (!upstream.ok && upstream.status !== 206) {
    YT_AUDIO_URL_CACHE.delete(youtubeId);
    return res.status(502).json({ error: 'Upstream stream error' });
  }
  res.status(upstream.status);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const val = upstream.headers.get(h);
    if (val) res.setHeader(h, val);
  }
  res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  if (upstream.body) {
    const nodeStream = Readable.fromWeb(upstream.body as any);
    req.on('close', () => {
      try {
        nodeStream.destroy();
      } catch {
        // ignore
      }
    });
    nodeStream.pipe(res);
  } else {
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  }
}));

function getSharedGeminiClient(): GoogleGenAI | null {
  if (Date.now() < geminiPermissionCooldownUntil) return null;
  const key = getActiveGeminiKey();
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// speechMetadata and speechConfig require v1beta (@google/genai >= 3.0 defaults to v1).
function getTtsGeminiClient(): GoogleGenAI | null {
  if (Date.now() < geminiPermissionCooldownUntil) return null;
  const key = getActiveGeminiKey();
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ttsAudioMemoryCache = new Map<string, { buf: Buffer; mime: string }>();

function cacheTtsAudio(key: string, entry: { buf: Buffer; mime: string }): void {
  if (ttsAudioMemoryCache.size > 200) {
    const oldest = ttsAudioMemoryCache.keys().next().value;
    if (oldest) ttsAudioMemoryCache.delete(oldest);
  }
  ttsAudioMemoryCache.set(key, entry);
}

function normalizeBengaliDigitsAndSpeechText(input: string): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(input || '')
    .replace(/\((?:\d+|[০-৯]+)\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\d/g, (d) => bnDigits[Number(d)] || d)
    .replace(/[A-Za-z<>&]+/g, ' ')
    .replace(/[—–]+/g, ', ')
    .replace(/[(){}\[\]«»""''‘’“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitLongBengaliSpeechChunks(text: string, maxLen = 360): string[] {
  if (text.length <= maxLen) return [text];
  const parts = text
    .split(/(?<=[।,;!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const part of parts) {
    if (cur && cur.length + part.length + 1 > maxLen) {
      chunks.push(cur);
      cur = part;
    } else {
      cur = cur ? `${cur} ${part}` : part;
    }
  }
  if (cur) chunks.push(cur);
  return chunks.length > 0 ? chunks : [text];
}

async function streamEdgeTtsMp3(params: {
  text: string;
  voice: string;
  lang: string;
  rate?: string;
  pitch?: string;
  volume?: string;
  timeout?: number;
  retries?: number;
}): Promise<Buffer | null> {
  const txt = params.text.trim();
  if (!txt) return null;
  const maxAttempts = Math.max(2, params.retries || 2);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const tts = new EdgeTTS({
        voice: params.voice,
        lang: params.lang,
        outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
        rate: params.rate || 'default',
        pitch: params.pitch || 'default',
        volume: params.volume || 'default',
        timeout: params.timeout || 14000,
      });
      const chunks: Buffer[] = [];
      for await (const chunk of tts.streamAudio(txt)) {
        if (Buffer.isBuffer(chunk)) chunks.push(chunk);
      }
      const buf = Buffer.concat(chunks);
      if (buf.length > 128) return buf;
    } catch {
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 180));
      }
    }
  }
  return null;
}

function splitExpressiveSentences(text: string): string[] {
  const rawParts = text
    .split(/(?<=[।!?\n]|(?<!\d)\.(?!\d))\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawParts.length === 0) return [text];

  // Merge tiny fragments so each utterance has strong prosodic rhythm
  const grouped: string[] = [];
  for (const part of rawParts) {
    if (grouped.length > 0 && grouped[grouped.length - 1].length < 48 && !/[!?]$/.test(grouped[grouped.length - 1])) {
      grouped[grouped.length - 1] = `${grouped[grouped.length - 1]} ${part}`;
    } else {
      grouped.push(part);
    }
  }
  return grouped.slice(0, 12);
}

async function synthesizePleasantVoice(
  rawText: string,
  options: { lang?: string; style?: string; mode?: string; gender?: 'male' | 'female' } = {}
): Promise<{ buf: Buffer; mime: string } | null> {
  const mode = String(options.mode || 'default');
  const maxSlice = mode === 'quran-male-bn' ? 2800 : 1300;
  const rawClean = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, maxSlice);
  if (!rawClean) return null;

  // MODE 1: HOLY QURAN BENGALI — strictly locked to consistent Bangladeshi Male Neural Voice (never swaps speaker/gender/language)
  if (mode === 'quran-male-bn') {
    const pureBengali = normalizeBengaliDigitsAndSpeechText(rawClean) || rawClean;
    const cacheKey = `v3:quran-male-bn:${pureBengali}`;
    const hit = ttsAudioMemoryCache.get(cacheKey);
    if (hit) return hit;

    const speechChunks = splitLongBengaliSpeechChunks(pureBengali, 360);
    const buffers: Buffer[] = [];
    for (const chunkText of speechChunks) {
      let chunkBuf = await streamEdgeTtsMp3({
        text: chunkText,
        voice: 'bn-BD-PradeepNeural',
        lang: 'bn-BD',
        rate: '-4%',
        pitch: '-3Hz',
        volume: '+8%',
        timeout: 14000,
        retries: 3,
      });
      if (!chunkBuf) {
        chunkBuf = await streamEdgeTtsMp3({
          text: chunkText,
          voice: 'bn-IN-BashkarNeural',
          lang: 'bn-IN',
          rate: '-4%',
          pitch: '-3Hz',
          volume: '+8%',
          timeout: 14000,
          retries: 2,
        });
      }
      if (chunkBuf) buffers.push(chunkBuf);
    }

    if (buffers.length > 0) {
      const merged = Buffer.concat(buffers);
      const entry = { buf: merged, mime: 'audio/mpeg' };
      cacheTtsAudio(cacheKey, entry);
      return entry;
    }
    return null;
  }

  const isBangla = options.lang === 'bn' || /[\u0980-\u09FF]/.test(rawClean);
  const voiceGender: 'male' | 'female' = options.gender === 'female' ? 'female' : 'male';
  const voiceKey = `v3:${mode}:${voiceGender}:${isBangla ? 'bn' : 'en'}:${options.style || 'default'}:${rawClean}`;
  const hit = ttsAudioMemoryCache.get(voiceKey);
  if (hit) return hit;

  const isExpressiveBook = mode === 'book-expressive';

  // MODE 2: EXPRESSIVE BOOKS — primary flagship Gemini 3.8 Flash TTS (with Voice Design & emotional emphasis)
  const ttsAi = getTtsGeminiClient();
  if (ttsAi && Date.now() >= geminiPermissionCooldownUntil) {
    const modelsToTry = isExpressiveBook
      ? ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
      : ['gemini-3.8-flash-lite-tts'];

    const stylePrompt = isExpressiveBook
      ? isBangla
        ? 'Expressive, passionate, deeply evocative Bangladeshi audiobook narrator speaking with real human feelings, dramatic vocal emphasis on strong words, natural conviction, rich weight, rising and falling emotion, and vivid dramatic pauses'
        : 'Expressive, passionate, deeply engaging literary audiobook narrator speaking with real emotion, natural vocal emphasis on key words, strong conviction, dramatic inflection, and vivid pauses'
      : options.style ||
        (isBangla
          ? 'Clear, natural Bengali narrator voice with expressive pauses'
          : 'Clear, articulate natural narrator voice');

    // Add natural breath pause cues on dramatic dashes/exclamations for flagship Gemini Flash TTS
    const geminiText = isExpressiveBook
      ? rawClean.replace(/!\s+/g, '! <breath> ').replace(/—\s*/g, ' — <breath> ')
      : rawClean;

    for (const modelName of modelsToTry) {
      try {
        const response = await ttsAi.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: geminiText,
                  speechMetadata: {
                    style: stylePrompt,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: isExpressiveBook ? 'Charon' : voiceGender === 'female' ? 'Kore' : 'Puck',
                },
              },
            },
          },
        });
        const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio) {
          const wavBuf = Buffer.from(base64Audio, 'base64');
          if (wavBuf.length > 256) {
            const entry = { buf: wavBuf, mime: 'audio/wav' };
            cacheTtsAudio(voiceKey, entry);
            return entry;
          }
        }
      } catch (err: any) {
        if (isGeminiAuthOrPermissionError(err)) {
          geminiPermissionCooldownUntil = Date.now() + GEMINI_PERMISSION_COOLDOWN_MS;
          break;
        }
      }
    }
  }

  // Neural EdgeTTS Fallback: for Books, dynamically modulate pitch, rate & volume per sentence so it reads with emphasis & feeling!
  const edgeVoice = isBangla
    ? voiceGender === 'female'
      ? 'bn-BD-NabanitaNeural'
      : 'bn-BD-PradeepNeural'
    : voiceGender === 'female'
    ? 'en-US-AvaMultilingualNeural'
    : 'en-US-AndrewMultilingualNeural';
  const edgeLang = isBangla ? 'bn-BD' : 'en-US';

  if (isExpressiveBook) {
    const sentences = splitExpressiveSentences(rawClean);
    const segmentBuffers = await Promise.all(
      sentences.map(async (sentence, idx) => {
        const isExclaim = /[!！]/.test(sentence);
        const isQuestion = /[?？]/.test(sentence);
        const isQuoteOrDialogue = /[“”"'‘’—:]/.test(sentence);

        let rate = '+2%';
        let pitch = '+1Hz';
        let volume = '+14%';
        if (isExclaim) {
          rate = '+6%';
          pitch = '+5Hz';
          volume = '+22%';
        } else if (isQuestion) {
          rate = '+1%';
          pitch = '+6Hz';
          volume = '+15%';
        } else if (isQuoteOrDialogue) {
          rate = '-3%';
          pitch = idx % 2 === 0 ? '+3Hz' : '-2Hz';
          volume = '+18%';
        } else if (sentence.length > 120) {
          rate = '+4%';
          pitch = '+0Hz';
          volume = '+14%';
        }

        return streamEdgeTtsMp3({
          text: sentence,
          voice: edgeVoice,
          lang: edgeLang,
          rate,
          pitch,
          volume,
          timeout: 11000,
        });
      })
    );
    const validSegs = segmentBuffers.filter((b): b is Buffer => Boolean(b && b.length > 64));
    if (validSegs.length > 0) {
      const merged = Buffer.concat(validSegs);
      const entry = { buf: merged, mime: 'audio/mpeg' };
      cacheTtsAudio(voiceKey, entry);
      return entry;
    }
  }

  const singleBuf = await streamEdgeTtsMp3({
    text: rawClean,
    voice: edgeVoice,
    lang: edgeLang,
    rate: '0%',
    pitch: '0Hz',
    volume: '+10%',
    timeout: 11000,
  });
  if (singleBuf) {
    const entry = { buf: singleBuf, mime: 'audio/mpeg' };
    cacheTtsAudio(voiceKey, entry);
    return entry;
  }

  return null;
}

function httpsGetTextWithLargeHeaders(url: string, headers: Record<string, string> = {}, timeoutMs = 4200): Promise<{ ok: boolean; status: number; text: string }> {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);
      const req = https.get(
        {
          hostname: u.hostname,
          path: u.pathname + u.search,
          headers,
          maxHeaderSize: 131072,
          timeout: timeoutMs,
        },
        (resp) => {
          const chunks: Buffer[] = [];
          resp.on('data', (c: Buffer) => chunks.push(c));
          resp.on('end', () => {
            const st = resp.statusCode || 0;
            resolve({ ok: st >= 200 && st < 300, status: st, text: Buffer.concat(chunks).toString('utf8') });
          });
        }
      );
      req.on('error', () => resolve({ ok: false, status: 0, text: '' }));
      req.on('timeout', () => {
        try { req.destroy(); } catch { /* ignore */ }
        resolve({ ok: false, status: 0, text: '' });
      });
    } catch {
      resolve({ ok: false, status: 0, text: '' });
    }
  });
}

async function resolveNativeVideoSourceForAnalysis(opts: {
  videoId?: string;
  mediaUrl?: string;
}): Promise<{ inputArg: string; cleanupPath?: string; durationHintSec?: number } | null> {
  let rawUrl = String(opts.mediaUrl || '').trim();
  let durationHintSec: number | undefined;

  if (!rawUrl && opts.videoId) {
    const cleanId = String(opts.videoId).trim();
    try {
      const [posts, shorts, longs] = await Promise.all([
        db.getAllPosts(),
        db.getShortVideos(),
        db.getLongVideos(),
      ]);
      const p = posts.find((x) => x.id === cleanId);
      if (p?.mediaUrl) rawUrl = p.mediaUrl;
      if (!rawUrl) {
        const s = shorts.find((x) => x.id === cleanId);
        if (s?.videoUrl) rawUrl = s.videoUrl;
      }
      if (!rawUrl) {
        const l = longs.find((x) => x.id === cleanId);
        if (l?.videoUrl) rawUrl = l.videoUrl;
      }
      if (!rawUrl) {
        const packList = await getOfflinePlayablePackCatalog(480, longs, shorts, posts);
        const offlinePack = packList.find((e) => e.id === cleanId || e.payload?.id === cleanId);
        if (offlinePack) {
          rawUrl = offlinePack.videoUrl;
          durationHintSec = offlinePack.durationSeconds;
        }
      }
    } catch {
      // ignore DB lookup miss
    }
  }

  if (!rawUrl) return null;

  // Unwrap helper-bd proxy if pointing to external media URL
  if (rawUrl.startsWith('/api/helper-bd/stream')) {
    try {
      const parsed = new URL(`http://127.0.0.1:${PORT}${rawUrl}`);
      const inner = parsed.searchParams.get('url');
      if (inner && /^https?:\/\//i.test(inner)) {
        return { inputArg: inner, durationHintSec };
      }
    } catch {
      // use local proxy URL fallback
    }
    return { inputArg: `http://127.0.0.1:${PORT}${rawUrl}`, durationHintSec };
  }

  // Direct local /uploads/<filename>
  if (rawUrl.startsWith('/uploads/')) {
    const filename = path.basename(rawUrl.split('?')[0]);
    const localPath = resolveUploadedMediaPath(UPLOADS_DIR, filename);
    if (localPath && fs.existsSync(localPath)) {
      return { inputArg: localPath, durationHintSec };
    }
  }

  // /api/media/<key> or /api/media/file/<id> -> local file OR S3 signed URL
  if (rawUrl.startsWith('/api/media/')) {
    const keyPart = decodeURIComponent(rawUrl.slice('/api/media/'.length).split('?')[0]);
    const filename = path.basename(keyPart);
    const localPath = resolveUploadedMediaPath(UPLOADS_DIR, filename);
    if (localPath && fs.existsSync(localPath)) {
      return { inputArg: localPath, durationHintSec };
    }
    if (isS3Configured()) {
      try {
        const signed = await createSignedReadUrl(keyPart, 300);
        if (signed) return { inputArg: signed, durationHintSec };
      } catch {
        // fall through to local HTTP proxy
      }
    }
    return { inputArg: `http://127.0.0.1:${PORT}${rawUrl}`, durationHintSec };
  }

  if (rawUrl.startsWith('/')) {
    return { inputArg: `http://127.0.0.1:${PORT}${rawUrl}`, durationHintSec };
  }

  if (/^https?:\/\//i.test(rawUrl)) {
    return { inputArg: rawUrl, durationHintSec };
  }

  return null;
}

async function probeMediaDurationSec(inputArg: string): Promise<number | undefined> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', inputArg],
      { timeout: 6000 }
    );
    const val = parseFloat(String(stdout || '').trim());
    return Number.isFinite(val) && val > 0 ? val : undefined;
  } catch {
    return undefined;
  }
}

async function extractFfmpegAudioSlice(opts: {
  inputArg: string;
  startSec: number;
  durSec: number;
}): Promise<{ mp3Buffer: Buffer; hasAudibleSignal: boolean } | null> {
  const id = crypto.randomBytes(6).toString('hex');
  const outMp3 = path.join(os.tmpdir(), `ml_asr_${id}.mp3`);
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-ss',
        String(Math.max(0, opts.startSec)),
        '-t',
        String(Math.max(2, opts.durSec)),
        '-i',
        opts.inputArg,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-b:a',
        '32k',
        '-f',
        'mp3',
        outMp3,
      ],
      { timeout: 14000 }
    );
    const buf = await fs.promises.readFile(outMp3);
    if (buf.byteLength < 600) return { mp3Buffer: Buffer.alloc(0), hasAudibleSignal: false };

    // Quick volume check so completely silent videos are detected immediately without wasting AI quota
    let hasAudibleSignal = true;
    try {
      const { stderr } = await execFileAsync(
        'ffmpeg',
        ['-i', outMp3, '-af', 'volumedetect', '-f', 'null', '-'],
        { timeout: 4000 }
      );
      const maxVolMatch = String(stderr || '').match(/max_volume:\s*([-\d.]+)\s*dB/i);
      if (maxVolMatch && Number(maxVolMatch[1]) < -58) {
        hasAudibleSignal = false;
      }
    } catch {
      // assume audible if volumedetect fails
    }
    return { mp3Buffer: buf, hasAudibleSignal };
  } catch {
    return null;
  } finally {
    void fs.promises.unlink(outMp3).catch(() => {});
  }
}

const GEMINI_SPEECH_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    hasSpeech: {
      type: Type.BOOLEAN,
      description: 'True ONLY if regular spoken human speech/dialogue/narration exists. Must be FALSE for music videos, songs, lyrical singing, pure remixes, instrumental music, silence, or SFX only.',
    },
    isMusicOrSingingOnly: {
      type: Type.BOOLEAN,
      description: 'True if the clip is a music video, song performance, singing with melody, lyrical track, jukebox, or remix/BGM-only audio without conversational spoken dialogue.',
    },
    spokenLanguage: {
      type: Type.STRING,
      description: 'ISO 639-1 code of the primary spoken audio (e.g. hi, bn, en, ta, te, ur, ar, es, ja, ko, zh, other).',
    },
    videoEnded: {
      type: Type.BOOLEAN,
      description: 'True if the video or audio stream ends before the requested chunk end time.',
    },
    segments: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          startSec: { type: Type.NUMBER, description: 'Exact start timestamp in seconds within this window/video.' },
          endSec: { type: Type.NUMBER, description: 'Exact end timestamp in seconds.' },
          speakerId: { type: Type.INTEGER, description: 'Consistent integer ID per distinct speaker (0, 1, 2...).' },
          gender: { type: Type.STRING, description: 'male or female (strictly match the speaker voice).' },
          ageGroup: { type: Type.STRING, description: 'child, young, adult, or elder.' },
          voiceTone: { type: Type.STRING, description: 'deep, medium, or light.' },
          emotion: { type: Type.STRING, description: 'neutral, happy, laugh, sad, cry, excited, angry, whisper, or sigh.' },
          originalText: { type: Type.STRING, description: 'Spoken phrase in original language (NO stage tags or music/remix labels).' },
          translatedText: { type: Type.STRING, description: 'Natural fluent conversational translation in requested target language (NO stage tags, NO music/remix labels, NO error messages).' },
        },
        required: ['startSec', 'endSec', 'speakerId', 'gender', 'ageGroup', 'voiceTone', 'emotion', 'originalText', 'translatedText'],
      },
    },
  },
  required: ['hasSpeech', 'isMusicOrSingingOnly', 'spokenLanguage', 'segments'],
};

async function normalizeAndEnsureGeminiSegments(
  rawList: any[],
  chunkStartSec: number,
  chunkEndSec: number,
  targetLang: 'bn' | 'hi',
  spokenLanguageHint: string
): Promise<TranscriptSegmentOut[]> {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const chunkSpan = Math.max(1, chunkEndSec - chunkStartSec);

  // Detect whether model returned clip-relative offsets (0..chunkSpan) or absolute timestamps (chunkStartSec..chunkEndSec)
  const starts = rawList.map((s) => Number(s?.startSec || 0)).filter((n) => Number.isFinite(n));
  const maxStart = starts.length ? Math.max(...starts) : 0;
  const looksClipRelative = chunkStartSec > 2 && maxStart < Math.min(chunkStartSec, chunkSpan + 1.5);

  const normalized: TranscriptSegmentOut[] = [];
  let prevEnd = chunkStartSec;

  for (const item of rawList) {
    const rawOrig = String(item?.originalText || '');
    const rawTr = String(item?.translatedText || '');
    if (/[♪♫♬🎵🎶]/.test(rawOrig) || /[♪♫♬🎵🎶]/.test(rawTr)) continue;
    const orig = sanitizeDubSpeechTextServer(rawOrig);
    const tr = sanitizeDubSpeechTextServer(rawTr);
    if (!orig && !tr) continue;

    let s = Number(item?.startSec);
    let e = Number(item?.endSec);
    if (!Number.isFinite(s) || s < 0) s = prevEnd;
    if (!Number.isFinite(e) || e <= s) e = s + 1.8;

    if (looksClipRelative) {
      s += chunkStartSec;
      e += chunkStartSec;
    }
    if (s < chunkStartSec - 0.5) continue;
    s = Math.max(chunkStartSec, s);
    e = Math.min(chunkEndSec + 1.5, Math.max(s + 0.45, e));
    if (s < prevEnd - 0.15) s = prevEnd;
    e = Math.max(s + 0.45, e);
    prevEnd = e;

    const rawG = String(item?.gender || 'male').toLowerCase();
    const gender: 'male' | 'female' = rawG.includes('female') || rawG.includes('woman') || rawG.includes('girl') ? 'female' : 'male';
    const rawAge = String(item?.ageGroup || 'adult').toLowerCase();
    const ageGroup: VoiceAgeGroup =
      rawAge === 'child' || rawAge === 'young' || rawAge === 'elder' ? (rawAge as VoiceAgeGroup) : 'adult';
    const rawTone = String(item?.voiceTone || 'medium').toLowerCase();
    const voiceTone: VoiceTone = rawTone === 'deep' || rawTone === 'light' ? (rawTone as VoiceTone) : 'medium';
    const rawEmo = String(item?.emotion || 'neutral').toLowerCase();
    const emotion: VoiceEmotion =
      rawEmo === 'happy' ||
      rawEmo === 'laugh' ||
      rawEmo === 'sad' ||
      rawEmo === 'cry' ||
      rawEmo === 'excited' ||
      rawEmo === 'angry' ||
      rawEmo === 'whisper' ||
      rawEmo === 'sigh'
        ? (rawEmo as VoiceEmotion)
        : 'neutral';
    const speakerId = Math.max(0, Math.min(15, parseInt(String(item?.speakerId ?? 0), 10) || 0));
    const wc = (tr || orig).split(/\s+/).filter(Boolean).length;
    const wordsPerSec = Number((wc / Math.max(0.4, e - s)).toFixed(2));

    normalized.push({
      startSec: Number(s.toFixed(2)),
      endSec: Number(e.toFixed(2)),
      originalText: orig || tr,
      translatedText: tr,
      gender,
      ageGroup,
      voiceTone,
      speakerId,
      emotion,
      breathBefore: emotion === 'cry' || emotion === 'sigh' || emotion === 'whisper',
      wordsPerSec,
      audioVerifiedGender: true,
    });
  }

  // Verify every segment has valid target script; repair any untranslated lines via fast batch translate
  const needsFixIdx: number[] = [];
  normalized.forEach((seg, idx) => {
    if (!seg.translatedText || !detectLikelySameTargetScript(seg.translatedText, targetLang)) {
      needsFixIdx.push(idx);
    }
  });
  if (needsFixIdx.length > 0) {
    const fixed = await translateBatchTexts(
      needsFixIdx.map((idx) => ({ id: String(idx), text: normalized[idx].originalText })),
      targetLang,
      spokenLanguageHint
    );
    fixed.forEach((f, fIdx) => {
      const segIdx = needsFixIdx[fIdx];
      const cleaned = sanitizeDubSpeechTextServer(f?.translatedText || '');
      if (cleaned && detectLikelySameTargetScript(cleaned, targetLang)) {
        normalized[segIdx].translatedText = cleaned;
      }
    });
  }

  return normalized.filter((seg) => Boolean(sanitizeDubSpeechTextServer(seg.translatedText || seg.originalText)));
}

async function analyzeVideoChunkWithGemini(opts: {
  youtubeId?: string;
  mp3Buffer?: Buffer;
  startSec: number;
  endSec: number;
  targetLang: 'bn' | 'hi';
  speakerHint?: string;
}): Promise<{
  hasSpeech: boolean;
  isMusicOrSingingOnly: boolean;
  spokenLanguage: string;
  videoEnded: boolean;
  segments: TranscriptSegmentOut[];
} | null> {
  const ai = getSharedGeminiClient();
  if (!ai) return null;

  const langLabel = opts.targetLang === 'hi' ? 'natural fluent conversational Hindi (हिन्दी in Devanagari script)' : 'natural fluent conversational Bengali (বাংলা in Bengali script)';
  const chunkDur = Math.max(1, opts.endSec - opts.startSec);
  const prompt = [
    `Analyze ONLY the audio speech inside this media clip from ${opts.startSec}s to ${opts.endSec}s (window length ${chunkDur}s).`,
    `STRICT RULES:`,
    `1. If this clip is a music video, song, lyrical singing with melody, DJ remix track, or pure instrumental/BGM/SFX/animal sounds without regular spoken human conversation/narration, set hasSpeech=false, isMusicOrSingingOnly=true, and segments=[]. Never transcribe or translate sung song lyrics. Never invent dialogue.`,
    `2. If this IS a spoken video (drama, vlog, comedy, movie scene, meme, tutorial) that has spoken dialogue mixed with background music, meme clips, or remix SFX: transcribe and translate ONLY the spoken human dialogue, skip all pure-music/meme-only gaps completely, and NEVER write words or labels like "[music]", "(Music)", "BGM", "Remix", "Meme", "মিউজিক", "গান", "সংগীত", "রিমিক্স", "মিম", or "संगीत" inside originalText or translatedText.`,
    `3. NEVER output failure/refusal notices like "ট্রান্সলেট করতে পারছি না", "Unable to translate", or placeholders — simply omit non-speech moments.`,
    `4. Cover all genuine spoken sentences across the full ${chunkDur}s window with exact lip-synced startSec/endSec (0.0 to ${chunkDur}.0).`,
    `5. Set spokenLanguage to the true ISO-639-1 code of the spoken dialogue (e.g. "hi", "bn", "en", "ta", "te", "ur", "ar", "es", "ja", "ko", "zh", "other").`,
    `6. Match gender ("male" / "female"), ageGroup ("child", "young", "adult", "elder"), voiceTone ("deep", "medium", "light"), emotion, and speakerId strictly to the real speaker's voice.`,
    opts.speakerHint ? `7. Keep these speakers consistent: ${opts.speakerHint}` : `7. Keep speakerId consistent across turns.`,
    `8. Translate each spoken phrase into ${langLabel} cleanly using ONLY ${opts.targetLang === 'hi' ? 'Devanagari' : 'Bengali'} script.`,
  ].join('\n');

  const modelCandidates = opts.youtubeId
    ? ['gemini-4-hydrogen']
    : ['gemini-3.5-transcribe', 'gemini-4-hydrogen'];

  for (const modelName of modelCandidates) {
    if (Date.now() < geminiPermissionCooldownUntil) return null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const parts: any[] = opts.youtubeId
          ? [
              {
                fileData: {
                  fileUri: `https://www.youtube.com/watch?v=${opts.youtubeId}`,
                  mimeType: 'video/mp4',
                },
                videoMetadata: {
                  startOffset: `${Math.max(0, Math.floor(opts.startSec))}s`,
                  endOffset: `${Math.max(5, Math.ceil(opts.endSec))}s`,
                },
              },
              { text: prompt },
            ]
          : [
              {
                inlineData: {
                  mimeType: 'audio/mp3',
                  data: (opts.mp3Buffer || Buffer.alloc(0)).toString('base64'),
                },
              },
              { text: prompt },
            ];

        const resp = await ai.models.generateContent({
          model: modelName,
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: GEMINI_SPEECH_RESPONSE_SCHEMA,
          },
        });

        const rawJsonText = String(resp?.text || '').trim();
        if (!rawJsonText) {
          if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        const parsed = JSON.parse(rawJsonText);
        const hasSpeech = Boolean(parsed?.hasSpeech);
        const isMusicOrSingingOnly = Boolean(parsed?.isMusicOrSingingOnly);
        const spokenLanguage = String(parsed?.spokenLanguage || 'other').trim().toLowerCase().slice(0, 8) || 'other';
        const videoEnded = Boolean(parsed?.videoEnded);
        const rawSegs = Array.isArray(parsed?.segments) ? parsed.segments : [];

        if (isMusicOrSingingOnly || !hasSpeech || rawSegs.length === 0) {
          lastGeminiStatus = 'ok';
          return { hasSpeech: false, isMusicOrSingingOnly, spokenLanguage, videoEnded, segments: [] };
        }

        const segments = await normalizeAndEnsureGeminiSegments(
          rawSegs,
          opts.startSec,
          opts.endSec,
          opts.targetLang,
          spokenLanguage
        );
        lastGeminiStatus = 'ok';
        return {
          hasSpeech: segments.length > 0,
          isMusicOrSingingOnly: false,
          spokenLanguage,
          videoEnded,
          segments,
        };
      } catch (err: any) {
        if (isGeminiAuthOrPermissionError(err)) {
          geminiPermissionCooldownUntil = Date.now() + GEMINI_PERMISSION_COOLDOWN_MS;
          lastGeminiStatus = 'fallback_active';
          return null;
        }
        lastGeminiStatus = `unavailable:${String(err?.status || '')}`;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  return null;
}

function buildSpeakerHintString(segments: TranscriptSegmentOut[]): string {
  const seen = new Map<number, TranscriptSegmentOut>();
  for (const s of segments) {
    if (!seen.has(s.speakerId)) seen.set(s.speakerId, s);
  }
  return Array.from(seen.values())
    .slice(0, 6)
    .map((s) => `Speaker ${s.speakerId}: ${s.gender} ${s.ageGroup} (${s.voiceTone})`)
    .join('; ');
}

async function computeTranscriptForVideo(params: {
  videoId?: string;
  youtubeId?: string;
  mediaUrl?: string;
  targetLang?: string;
  title?: string;
  description?: string;
  creatorName?: string;
}): Promise<TranscriptCacheEntry> {
  const { videoId, youtubeId, mediaUrl, targetLang, title, description, creatorName } = params;
  const cleanTarget: 'bn' | 'hi' = String(targetLang || 'bn').trim().toLowerCase().startsWith('hi')
    ? 'hi'
    : 'bn';
  const cleanYtId = typeof youtubeId === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(youtubeId.trim())
    ? youtubeId.trim()
    : '';
  const cleanVideoKey = String(cleanYtId || videoId || mediaUrl || '').trim();

  const cacheKey = `v12:${cleanVideoKey}:${cleanTarget}`;
  const cached = SERVER_TRANSCRIPT_CACHE.get(cacheKey);
  if (cached) return cached;

  const existingInflight = SERVER_TRANSCRIPT_INFLIGHT.get(cacheKey);
  if (existingInflight) return existingInflight;

  const job = (async (): Promise<TranscriptCacheEntry> => {
    let rawSegments: RawCaptionCue[] = [];
    let sourceLang = 'auto';
    let originalTrackLang = '';
    let originalTrackIsAsr = false;
    let extractedTitle = String(title || '').trim();
    let extractedDesc = String(description || '').trim();
    let extractedCreator = String(creatorName || '').trim();
    let durationSec: number | undefined;

    if (isMusicOrSongOrRemixVideoServer({
      title: extractedTitle,
      description: extractedDesc,
      creatorName: extractedCreator,
    })) {
      const musicPayload: TranscriptCacheEntry = {
        hasTimestampedCaptions: false,
        hasSpeech: false,
        isMusicVideo: true,
        sourceLang: 'other',
        spokenLanguage: 'other',
        detectedSourceLang: 'other',
        detectedGender: detectSpeakerGenderServer({ title: extractedTitle, description: extractedDesc, creatorName: extractedCreator }),
        targetLang: cleanTarget,
        hasMoreChunks: false,
        segments: [],
      };
      SERVER_TRANSCRIPT_CACHE.set(cacheKey, musicPayload);
      return musicPayload;
    }

    if (cleanYtId) {
      const invHosts = await getHealthyInvidiousHosts();

      const fetchYoutubeOEmbed = async (): Promise<{ title?: string; creator?: string } | null> => {
        try {
          const oe = await fetch(
            `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${cleanYtId}&format=json`,
            { signal: AbortSignal.timeout(900) }
          );
          if (!oe.ok) return null;
          const j: any = await oe.json();
          return {
            title: j?.title ? String(j.title) : undefined,
            creator: j?.author_name ? String(j.author_name) : undefined,
          };
        } catch {
          return null;
        }
      };

      const tryInvidiousHost = async (host: string): Promise<{ raw: RawCaptionCue[]; lang: string; origLang: string; origIsAsr: boolean } | null> => {
        try {
          const capRes = await fetch(`${host}/api/v1/captions/${cleanYtId}`, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(1100),
          });
          if (!capRes.ok) return null;
          const capJson: any = await capRes.json();
          const captions: any[] = Array.isArray(capJson?.captions) ? capJson.captions : [];
          if (captions.length === 0) return null;

          const asrTrack = captions.find((c) => /auto-generated|\(auto\)/i.test(String(c?.label || '')));
          const origTrack =
            asrTrack ||
            (captions.length > 3
              ? captions.find((c) => /^en/i.test(String(c?.languageCode || c?.language_code || '')))
              : undefined) ||
            captions.find((c) => !/translated/i.test(String(c?.label || ''))) ||
            captions[0];
          const origLang = String(origTrack?.languageCode || origTrack?.language_code || '');
          const origIsAsr = Boolean(asrTrack);
          const targetTrack = captions.find((c) =>
            String(c?.languageCode || c?.language_code || '').toLowerCase().startsWith(cleanTarget)
          );
          const enTrack = captions.find((c) =>
            String(c?.languageCode || c?.language_code || '').toLowerCase().startsWith('en')
          );
          const candidateTracks = Array.from(new Set([origTrack, enTrack, targetTrack, captions[0]].filter(Boolean))).slice(0, 2);

          for (const picked of candidateTracks) {
            const relUrl = String(picked?.url || '').trim();
            if (!relUrl) continue;
            const fullUrl = relUrl.startsWith('http') ? relUrl : `${host}${relUrl.startsWith('/') ? '' : '/'}${relUrl}`;
            try {
              const vttRes = await fetch(fullUrl, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(1100) });
              if (!vttRes.ok) continue;
              const parsed = parseRawCaptionsPayload(await vttRes.text());
              if (parsed.length > 0) {
                return {
                  raw: parsed,
                  lang: String(picked?.languageCode || picked?.language_code || origLang || 'auto'),
                  origLang,
                  origIsAsr,
                };
              }
            } catch {
              // try next
            }
          }
          return null;
        } catch {
          return null;
        }
      };

      const tryWatchHtml = async (): Promise<{ raw: RawCaptionCue[]; lang: string; origLang: string; origIsAsr: boolean; desc?: string; title?: string; creator?: string; durationSec?: number } | null> => {
        try {
          const wRes = await httpsGetTextWithLargeHeaders(
            `https://www.youtube.com/watch?v=${cleanYtId}&hl=en&bpctr=9999999999&has_verified=1`,
            {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9',
              Cookie: 'SOCS=CAESHAgBEhJnd3NfMjAyMzA4MTAtMF9SQzIaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb.20210328-17-p0.en+FX+999',
            },
            1200
          );
          if (!wRes.ok || !wRes.text) return null;
          const html = wRes.text;
          let desc = '';
          const sdMatch = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
          if (sdMatch) {
            try { desc = JSON.parse(`"${sdMatch[1]}"`); } catch { /* ignore */ }
          }
          let author = '';
          const auMatch = html.match(/"author":"((?:[^"\\]|\\.)*)"/);
          if (auMatch) {
            try { author = JSON.parse(`"${auMatch[1]}"`); } catch { /* ignore */ }
          }
          let durVal: number | undefined;
          const durMatch = html.match(/"lengthSeconds":"(\d+)"/);
          if (durMatch) durVal = Number(durMatch[1]) || undefined;

          const tracks = extractJsonArrayAfterKey(html, '"captionTracks":');
          if (tracks && tracks.length > 0) {
            const asrTrack = tracks.find((t) => t?.kind === 'asr' || String(t?.vssId || '').startsWith('a.'));
            const origTrack = asrTrack || tracks[0];
            const origLang = String(origTrack?.languageCode || '');
            const origIsAsr = Boolean(asrTrack);
            const picked =
              origTrack ||
              tracks.find((t) => String(t?.languageCode || '').toLowerCase().startsWith('en')) ||
              tracks.find((t) => String(t?.languageCode || '').toLowerCase().startsWith(cleanTarget)) ||
              tracks[0];
            if (picked?.baseUrl) {
              const directUrl = String(picked.baseUrl);
              for (const attemptUrl of [`${directUrl}&fmt=vtt`, `${directUrl}&fmt=json3`]) {
                try {
                  const cRes = await fetch(attemptUrl, { signal: AbortSignal.timeout(900) });
                  if (cRes.ok) {
                    const parsed = parseRawCaptionsPayload(await cRes.text());
                    if (parsed.length > 0) {
                      return { raw: parsed, lang: String(picked.languageCode || 'auto'), origLang, origIsAsr, desc, creator: author, durationSec: durVal };
                    }
                  }
                } catch {
                  // try next
                }
              }
            }
          }
          return desc || author || durVal ? { raw: [], lang: 'auto', origLang: '', origIsAsr: false, desc, creator: author, durationSec: durVal } : null;
        } catch {
          return null;
        }
      };

      type CaptionCandidate = {
        raw: RawCaptionCue[];
        lang: string;
        origLang: string;
        origIsAsr: boolean;
        title?: string;
        desc?: string;
        creator?: string;
        durationSec?: number;
      };
      const oembedPromise = extractedTitle ? Promise.resolve(null) : fetchYoutubeOEmbed();
      const hasGeminiNow = Boolean(getSharedGeminiClient());
      // Start Gemini video analysis IMMEDIATELY in parallel with captions/metadata so YouTube playback & dubbing start faster!
      const parallelAiPromise = hasGeminiNow
        ? analyzeVideoChunkWithGemini({
            youtubeId: cleanYtId,
            startSec: 0,
            endSec: durationSec && durationSec > 3 && durationSec < 13 ? Math.ceil(durationSec) : 10,
            targetLang: cleanTarget,
          })
        : Promise.resolve(null);

      const captionTasks: Array<Promise<CaptionCandidate | null>> = [
        tryWatchHtml(),
        ...invHosts.slice(0, 2).map((h) => tryInvidiousHost(h)),
      ];

      const fastWinner = await new Promise<CaptionCandidate | null>((resolve) => {
        let done = 0;
        let resolved = false;
        let bestMeta: CaptionCandidate | null = null;
        const deadline = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            resolve(bestMeta);
          }
        }, 1400);
        const finishNow = (val: CaptionCandidate | null) => {
          clearTimeout(deadline);
          resolved = true;
          resolve(val);
        };
        for (const p of captionTasks) {
          p.then((val) => {
            if (val) {
              if (val.title && !extractedTitle) extractedTitle = val.title;
              if (val.desc && !extractedDesc) extractedDesc = val.desc;
              if (val.creator && !extractedCreator) extractedCreator = val.creator;
              if (val.durationSec && !durationSec) durationSec = val.durationSec;
              if (!bestMeta) bestMeta = val;
              if (!resolved && val.raw.length > 0) {
                finishNow(val);
                return;
              }
            }
            done += 1;
            if (!resolved && done >= captionTasks.length) {
              finishNow(bestMeta);
            }
          }).catch(() => {
            done += 1;
            if (!resolved && done >= captionTasks.length) {
              finishNow(bestMeta);
            }
          });
        }
      });

      if (fastWinner && fastWinner.raw.length > 0) {
        rawSegments = fastWinner.raw;
        sourceLang = fastWinner.lang;
        if (fastWinner.origLang) originalTrackLang = fastWinner.origLang;
        originalTrackIsAsr = Boolean(fastWinner.origIsAsr);
      }

      const oeMeta = await Promise.race([
        oembedPromise,
        new Promise<null>((r) => setTimeout(() => r(null), 150)),
      ]);
      if (oeMeta?.title && !extractedTitle) extractedTitle = oeMeta.title;
      if (oeMeta?.creator && !extractedCreator) extractedCreator = oeMeta.creator;

      if (isMusicOrSongOrRemixVideoServer({
        title: extractedTitle,
        description: extractedDesc,
        creatorName: extractedCreator,
      })) {
        const musicPayload: TranscriptCacheEntry = {
          hasTimestampedCaptions: false,
          hasSpeech: false,
          isMusicVideo: true,
          sourceLang: 'other',
          spokenLanguage: 'other',
          detectedSourceLang: 'other',
          detectedGender: detectSpeakerGenderServer({ title: extractedTitle, description: extractedDesc, creatorName: extractedCreator }),
          targetLang: cleanTarget,
          hasMoreChunks: false,
          durationSec,
          segments: [],
        };
        SERVER_TRANSCRIPT_CACHE.set(cacheKey, musicPayload);
        return musicPayload;
      }

      const aiChunkFromParallel = await parallelAiPromise;
      if (aiChunkFromParallel) {
        const initialChunkEnd = durationSec && durationSec > 3 && durationSec < 13 ? Math.ceil(durationSec) : 10;
        const spokenCode = aiChunkFromParallel.spokenLanguage.toLowerCase();
        const detectedSourceLang: 'bn' | 'hi' | 'other' =
          spokenCode.startsWith('bn') ? 'bn' : spokenCode.startsWith('hi') || spokenCode.startsWith('ur') ? 'hi' : 'other';
        const primaryGender = aiChunkFromParallel.segments[0]?.gender || detectSpeakerGenderServer({
          title: extractedTitle,
          description: extractedDesc,
          creatorName: extractedCreator || undefined,
        });
        const isMusicOnly = Boolean(aiChunkFromParallel.isMusicOrSingingOnly);
        const hasMore = !isMusicOnly && !aiChunkFromParallel.videoEnded && (!durationSec || initialChunkEnd < durationSec - 1);

        const payload: TranscriptCacheEntry = {
          hasTimestampedCaptions: !isMusicOnly && aiChunkFromParallel.hasSpeech && aiChunkFromParallel.segments.length > 0,
          hasSpeech: !isMusicOnly && aiChunkFromParallel.hasSpeech,
          isMusicVideo: isMusicOnly,
          sourceLang: spokenCode,
          spokenLanguage: spokenCode,
          detectedSourceLang,
          detectedGender: primaryGender,
          targetLang: cleanTarget,
          chunkStartSec: 0,
          chunkEndSec: initialChunkEnd,
          hasMoreChunks: isMusicOnly ? false : hasMore,
          durationSec,
          segments: isMusicOnly ? [] : aiChunkFromParallel.segments,
        };
        if (SERVER_TRANSCRIPT_CACHE.size >= 400) SERVER_TRANSCRIPT_CACHE.clear();
        SERVER_TRANSCRIPT_CACHE.set(cacheKey, payload);
        if (payload.hasSpeech && spokenCode.split('-')[0] !== cleanTarget) {
          for (const seg of payload.segments.slice(0, 3)) {
            if (seg.translatedText) {
              void synthesizeAndShapeTtsCached({
                text: seg.translatedText,
                lang: cleanTarget,
                gender: seg.gender || primaryGender,
                age: seg.ageGroup || 'adult',
                tone: seg.voiceTone || 'medium',
                speakerId: seg.speakerId ?? 0,
                emotion: seg.emotion || 'neutral',
                breathBefore: Boolean(seg.breathBefore),
                rateHint: 0,
              }).catch(() => {});
            }
          }
        }
        return payload;
      }
    }

    const hasGemini = Boolean(getSharedGeminiClient());
    const hasReliableCaptionTrack =
      rawSegments.length >= 3 &&
      !(rawSegments.length <= 2 && (durationSec || 60) > 20);

    // Non-YouTube audio extraction + Gemini analysis (or YouTube retry when no caption track)
    if (!cleanYtId && (hasGemini || !hasReliableCaptionTrack)) {
        // Native / Uploaded / HelperBD / S3 video!
        const resolved = await resolveNativeVideoSourceForAnalysis({
          videoId: typeof videoId === 'string' ? videoId : undefined,
          mediaUrl: typeof mediaUrl === 'string' ? mediaUrl : undefined,
        });
        if (resolved) {
          const probedDur = resolved.durationHintSec || (await probeMediaDurationSec(resolved.inputArg));
          durationSec = probedDur;
          const initialChunkEnd = probedDur && probedDur > 2 && probedDur < 13 ? Math.ceil(probedDur) : 10;
          const slice = await extractFfmpegAudioSlice({
            inputArg: resolved.inputArg,
            startSec: 0,
            durSec: initialChunkEnd,
          });

          if (slice && !slice.hasAudibleSignal) {
            const silentPayload: TranscriptCacheEntry = {
              hasTimestampedCaptions: false,
              hasSpeech: false,
              sourceLang: 'other',
              spokenLanguage: 'other',
              detectedSourceLang: 'other',
              detectedGender: detectSpeakerGenderServer({ title: extractedTitle, description: extractedDesc, creatorName: extractedCreator }),
              targetLang: cleanTarget,
              chunkStartSec: 0,
              chunkEndSec: initialChunkEnd,
              hasMoreChunks: Boolean(probedDur && initialChunkEnd < probedDur - 1),
              durationSec: probedDur,
              segments: [],
            };
            SERVER_TRANSCRIPT_CACHE.set(cacheKey, silentPayload);
            return silentPayload;
          }

          if (slice && slice.hasAudibleSignal && slice.mp3Buffer.byteLength > 600) {
            const aiChunk = await analyzeVideoChunkWithGemini({
              mp3Buffer: slice.mp3Buffer,
              startSec: 0,
              endSec: initialChunkEnd,
              targetLang: cleanTarget,
            });
            if (aiChunk) {
              const spokenCode = aiChunk.spokenLanguage.toLowerCase();
              const detectedSourceLang: 'bn' | 'hi' | 'other' =
                spokenCode.startsWith('bn') ? 'bn' : spokenCode.startsWith('hi') || spokenCode.startsWith('ur') ? 'hi' : 'other';
              const primaryGender = aiChunk.segments[0]?.gender || detectSpeakerGenderServer({
                title: extractedTitle,
                description: extractedDesc,
                creatorName: extractedCreator || undefined,
              });
              const isMusicOnly = Boolean(aiChunk.isMusicOrSingingOnly);
              const hasMore = !isMusicOnly && Boolean(probedDur ? initialChunkEnd < probedDur - 1 : !aiChunk.videoEnded);
              const payload: TranscriptCacheEntry = {
                hasTimestampedCaptions: !isMusicOnly && aiChunk.hasSpeech && aiChunk.segments.length > 0,
                hasSpeech: !isMusicOnly && aiChunk.hasSpeech,
                isMusicVideo: isMusicOnly,
                sourceLang: spokenCode,
                spokenLanguage: spokenCode,
                detectedSourceLang,
                detectedGender: primaryGender,
                targetLang: cleanTarget,
                chunkStartSec: 0,
                chunkEndSec: initialChunkEnd,
                hasMoreChunks: isMusicOnly ? false : hasMore,
                durationSec: probedDur,
                segments: isMusicOnly ? [] : aiChunk.segments,
              };
              if (SERVER_TRANSCRIPT_CACHE.size >= 400) SERVER_TRANSCRIPT_CACHE.clear();
              SERVER_TRANSCRIPT_CACHE.set(cacheKey, payload);
              if (payload.hasSpeech && spokenCode.split('-')[0] !== cleanTarget) {
                for (const seg of payload.segments.slice(0, 3)) {
                  if (seg.translatedText) {
                    void synthesizeAndShapeTtsCached({
                      text: seg.translatedText,
                      lang: cleanTarget,
                      gender: seg.gender || primaryGender,
                      age: seg.ageGroup || 'adult',
                      tone: seg.voiceTone || 'medium',
                      speakerId: seg.speakerId ?? 0,
                      emotion: seg.emotion || 'neutral',
                      breathBefore: Boolean(seg.breathBefore),
                      rateHint: 0,
                    }).catch(() => {});
                  }
                }
              }
              return payload;
            }
          }
        }
    }

    // Legacy caption track path (when YouTube/Invidious returned full real captions)
    const detectedSourceLang = detectVideoSourceLanguageServer({
      captionLangCode: originalTrackLang || (rawSegments.length > 0 ? sourceLang : ''),
      captionLangIsAsr: originalTrackIsAsr,
      captionTexts:
        originalTrackLang && !originalTrackLang.toLowerCase().startsWith(cleanTarget)
          ? []
          : rawSegments.slice(0, 24).map((s) => s.text),
      title: extractedTitle,
      description: extractedDesc,
    });

    const detectedGender = detectSpeakerGenderServer({
      title: extractedTitle,
      description: extractedDesc,
      creatorName: extractedCreator || undefined,
      captionSample: rawSegments.slice(0, 120).map((s) => s.text).join(' '),
    });

    const grouped = hasReliableCaptionTrack
      ? mergeCaptionSegmentsIntoPhrases(rawSegments, detectedGender, {
          title: extractedTitle,
          description: extractedDesc,
        })
      : extractExplicitTimestampedDescriptionLines(extractedDesc, detectedGender);

    const hasTimestampedCaptions = grouped.length > 0;
    const translatedSegments: TranscriptSegmentOut[] = [];
    const eagerLimit = Math.min(grouped.length, 25);
    const firstChunk = grouped.slice(0, eagerLimit);
    if (firstChunk.length > 0) {
      const batchResults = await translateBatchTexts(
        firstChunk.map((seg, idx) => ({ id: String(idx), text: seg.text.replace(/\r?\n/g, ' ').trim() })),
        cleanTarget,
        detectedSourceLang
      );
      const missedIndices: number[] = [];
      firstChunk.forEach((seg, idx) => {
        const cleanOrig = sanitizeDubSpeechTextServer(seg.text);
        const trOut = sanitizeDubSpeechTextServer(batchResults[idx]?.translatedText || '');
        const validTarget = Boolean(trOut && (detectLikelySameTargetScript(trOut, cleanTarget) || !/[A-Za-z\p{L}]/u.test(trOut)));
        if (!validTarget && cleanOrig) missedIndices.push(idx);
        if (!cleanOrig && !trOut) return;
        translatedSegments.push({
          startSec: Number(seg.startSec.toFixed(2)),
          endSec: Number(seg.endSec.toFixed(2)),
          originalText: cleanOrig || trOut,
          translatedText: validTarget ? trOut : '',
          gender: seg.gender,
          ageGroup: seg.ageGroup,
          voiceTone: seg.voiceTone,
          speakerId: seg.speakerId,
          emotion: seg.emotion,
          breathBefore: seg.breathBefore,
          wordsPerSec: seg.wordsPerSec,
          audioVerifiedGender: Boolean(seg.hasExplicitGender),
        });
      });
      if (missedIndices.length > 0 && missedIndices.length <= 12) {
        await new Promise((r) => setTimeout(r, 100));
        const rescueResults = await translateBatchTexts(
          missedIndices.map((idx) => ({ id: String(idx), text: firstChunk[idx].text.replace(/\r?\n/g, ' ').trim() })),
          cleanTarget,
          detectedSourceLang
        );
        rescueResults.forEach((resItem, rIdx) => {
          const targetIdx = missedIndices[rIdx];
          const trOut = sanitizeDubSpeechTextServer(resItem?.translatedText || '');
          const validTarget = Boolean(trOut && (detectLikelySameTargetScript(trOut, cleanTarget) || !/[A-Za-z\p{L}]/u.test(trOut)));
          if (validTarget && translatedSegments[targetIdx]) {
            translatedSegments[targetIdx].translatedText = trOut;
          }
        });
      }
    }
    for (let i = eagerLimit; i < grouped.length; i++) {
      const seg = grouped[i];
      const cleanOrig = sanitizeDubSpeechTextServer(seg.text);
      if (!cleanOrig) continue;
      translatedSegments.push({
        startSec: Number(seg.startSec.toFixed(2)),
        endSec: Number(seg.endSec.toFixed(2)),
        originalText: cleanOrig,
        translatedText: '',
        gender: seg.gender,
        ageGroup: seg.ageGroup,
        voiceTone: seg.voiceTone,
        speakerId: seg.speakerId,
        emotion: seg.emotion,
        breathBefore: seg.breathBefore,
        wordsPerSec: seg.wordsPerSec,
        audioVerifiedGender: Boolean(seg.hasExplicitGender),
      });
    }

    const payload: TranscriptCacheEntry = {
      hasTimestampedCaptions,
      hasSpeech: hasTimestampedCaptions,
      sourceLang: originalTrackLang || sourceLang,
      spokenLanguage: originalTrackLang ? originalTrackLang.toLowerCase().split('-')[0] : detectedSourceLang,
      detectedSourceLang,
      detectedGender,
      targetLang: cleanTarget,
      hasMoreChunks: false,
      durationSec,
      segments: translatedSegments,
    };

    if (translatedSegments.length > 0) {
      if (SERVER_TRANSCRIPT_CACHE.size >= 400) SERVER_TRANSCRIPT_CACHE.clear();
      SERVER_TRANSCRIPT_CACHE.set(cacheKey, payload);
    }
    return payload;
  })().finally(() => {
    SERVER_TRANSCRIPT_INFLIGHT.delete(cacheKey);
  });

  SERVER_TRANSCRIPT_INFLIGHT.set(cacheKey, job);
  return job;
}

function prewarmFeedVideosBackground(
  candidates: Array<{
    videoId?: string;
    youtubeId?: string;
    mediaUrl?: string;
    title?: string;
    description?: string;
    creatorName?: string;
  }>
): void {
  if (!candidates.length || activeBgPrewarms >= 2) return;
  const fresh: typeof candidates = [];
  for (const item of candidates) {
    const key = String(item.youtubeId || item.videoId || item.mediaUrl || '').trim();
    if (!key || PREWARM_SEEN_KEYS.has(key)) continue;
    if (SERVER_TRANSCRIPT_CACHE.has(`v12:${key}:bn`)) continue;
    PREWARM_SEEN_KEYS.add(key);
    fresh.push(item);
    if (fresh.length >= 2) break;
  }
  if (!fresh.length) return;
  if (PREWARM_SEEN_KEYS.size > 400) PREWARM_SEEN_KEYS.clear();

  activeBgPrewarms += 1;
  setImmediate(async () => {
    try {
      for (const item of fresh) {
        await computeTranscriptForVideo({ ...item, targetLang: 'bn' }).catch(() => null);
      }
    } finally {
      activeBgPrewarms = Math.max(0, activeBgPrewarms - 1);
    }
  });
}

app.post('/api/video/transcript', ah(async (req: Request, res: Response) => {
  const { videoId, youtubeId, mediaUrl, targetLang, title, description, creatorName } = req.body || {};
  const cleanYtId = typeof youtubeId === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(youtubeId.trim())
    ? youtubeId.trim()
    : '';
  const cleanVideoKey = String(cleanYtId || videoId || mediaUrl || '').trim();
  if (!cleanVideoKey) {
    return res.status(400).json({ error: 'videoId, youtubeId, or mediaUrl is required' });
  }
  const payload = await computeTranscriptForVideo({
    videoId,
    youtubeId,
    mediaUrl,
    targetLang,
    title,
    description,
    creatorName,
  });
  res.json(payload);
}));

app.post('/api/video/transcript-chunk', ah(async (req: Request, res: Response) => {
  const { videoId, youtubeId, mediaUrl, targetLang, startSec, endSec, speakerHint, durationSec } = req.body || {};
  const cleanTarget: 'bn' | 'hi' = String(targetLang || 'bn').trim().toLowerCase().startsWith('hi') ? 'hi' : 'bn';
  const cleanYtId = typeof youtubeId === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(youtubeId.trim()) ? youtubeId.trim() : '';
  const cleanVideoKey = String(cleanYtId || videoId || mediaUrl || '').trim();
  const sSec = Math.max(0, Math.floor(Number(startSec) || 0));
  const eSec = Math.max(sSec + 8, Math.min(sSec + 40, Math.ceil(Number(endSec) || sSec + 24)));

  if (!cleanVideoKey) {
    return res.status(400).json({ error: 'videoId, youtubeId, or mediaUrl is required' });
  }

  const chunkKey = `v12:${cleanVideoKey}:${cleanTarget}:${sSec}-${eSec}`;
  const cached = SERVER_CHUNK_CACHE.get(chunkKey);
  if (cached) {
    return res.json(cached);
  }

  const existing = SERVER_CHUNK_INFLIGHT.get(chunkKey);
  if (existing) {
    return res.json(await existing);
  }

  const job = (async () => {
    const knownDuration = Number(durationSec) > 0 ? Number(durationSec) : undefined;
    if (cleanYtId) {
      if (knownDuration && sSec >= knownDuration - 0.5) {
        return { chunkStartSec: sSec, chunkEndSec: eSec, hasMoreChunks: false, durationSec: knownDuration, segments: [] };
      }
      const clampedEnd = knownDuration ? Math.min(eSec, Math.ceil(knownDuration)) : eSec;
      const aiChunk = await analyzeVideoChunkWithGemini({
        youtubeId: cleanYtId,
        startSec: sSec,
        endSec: clampedEnd,
        targetLang: cleanTarget,
        speakerHint: typeof speakerHint === 'string' ? speakerHint.slice(0, 400) : undefined,
      });
      if (!aiChunk) {
        // Never kill remainder of video on a single transient Gemini failure; don't cache error response
        const mightHaveMore = !knownDuration || clampedEnd < knownDuration - 1;
        return { chunkStartSec: sSec, chunkEndSec: clampedEnd, chunkFailed: true, hasMoreChunks: mightHaveMore, durationSec: knownDuration, segments: [] };
      }
      const isMusicOnly = Boolean(aiChunk.isMusicOrSingingOnly);
      const hasMore = !isMusicOnly && !aiChunk.videoEnded && (!knownDuration || clampedEnd < knownDuration - 1);
      const out = {
        chunkStartSec: sSec,
        chunkEndSec: clampedEnd,
        hasMoreChunks: hasMore,
        isMusicVideo: isMusicOnly,
        durationSec: knownDuration,
        spokenLanguage: aiChunk.spokenLanguage,
        segments: isMusicOnly ? [] : aiChunk.segments,
      };
      if (SERVER_CHUNK_CACHE.size >= 600) SERVER_CHUNK_CACHE.clear();
      SERVER_CHUNK_CACHE.set(chunkKey, out);
      return out;
    }

    const resolved = await resolveNativeVideoSourceForAnalysis({
      videoId: typeof videoId === 'string' ? videoId : undefined,
      mediaUrl: typeof mediaUrl === 'string' ? mediaUrl : undefined,
    });
    if (!resolved) {
      return { chunkStartSec: sSec, chunkEndSec: eSec, hasMoreChunks: false, segments: [] };
    }

    const probedDur = knownDuration || resolved.durationHintSec || (await probeMediaDurationSec(resolved.inputArg));
    if (probedDur && sSec >= probedDur - 0.5) {
      return { chunkStartSec: sSec, chunkEndSec: eSec, hasMoreChunks: false, durationSec: probedDur, segments: [] };
    }
    const clampedEnd = probedDur ? Math.min(eSec, Math.ceil(probedDur)) : eSec;
    const slice = await extractFfmpegAudioSlice({
      inputArg: resolved.inputArg,
      startSec: sSec,
      durSec: clampedEnd - sSec,
    });
    if (!slice || !slice.hasAudibleSignal || slice.mp3Buffer.byteLength < 600) {
      const hasMore = Boolean(probedDur && clampedEnd < probedDur - 1);
      return { chunkStartSec: sSec, chunkEndSec: clampedEnd, hasMoreChunks: hasMore, durationSec: probedDur, segments: [] };
    }

    const aiChunk = await analyzeVideoChunkWithGemini({
      mp3Buffer: slice.mp3Buffer,
      startSec: sSec,
      endSec: clampedEnd,
      targetLang: cleanTarget,
      speakerHint: typeof speakerHint === 'string' ? speakerHint.slice(0, 400) : undefined,
    });
    if (!aiChunk) {
      const mightHaveMore = Boolean(probedDur ? clampedEnd < probedDur - 1 : true);
      return { chunkStartSec: sSec, chunkEndSec: clampedEnd, chunkFailed: true, hasMoreChunks: mightHaveMore, durationSec: probedDur, segments: [] };
    }
    const isMusicOnly = Boolean(aiChunk.isMusicOrSingingOnly);
    const hasMore = !isMusicOnly && Boolean(probedDur ? clampedEnd < probedDur - 1 : !aiChunk.videoEnded);
    const out = {
      chunkStartSec: sSec,
      chunkEndSec: clampedEnd,
      hasMoreChunks: hasMore,
      isMusicVideo: isMusicOnly,
      durationSec: probedDur,
      spokenLanguage: aiChunk.spokenLanguage,
      segments: isMusicOnly ? [] : aiChunk.segments,
    };
    if (SERVER_CHUNK_CACHE.size >= 600) SERVER_CHUNK_CACHE.clear();
    SERVER_CHUNK_CACHE.set(chunkKey, out);
    return out;
  })().finally(() => {
    SERVER_CHUNK_INFLIGHT.delete(chunkKey);
  });

  SERVER_CHUNK_INFLIGHT.set(chunkKey, job);
  res.json(await job);
}));

app.get('/api/users', apiFloodLimiter, ah(async (req: Request, res: Response) => {
  const ua = String(req.headers['user-agent'] || '');
  if (SCANNER_OR_CRAWLER_UA_REGEX.test(ua)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const query = ((req.query.q as string) || '').trim().toLowerCase();
  const currentUserId = (req as any).userId as string | undefined;
  if (!currentUserId && query.length < 2) {
    return res.json({ users: [] });
  }
  const limit = Math.min(20, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
  const allUsers = await db.getAllUsers();
  const onlineIds = await getOnlineUserIds();

  const matchingUsers: UserAccount[] = [];
  for (const u of allUsers) {
    if (u.deactivated || u.role === 'owner') continue;
    if (query) {
      const hit =
        u.displayName.toLowerCase().includes(query) ||
        u.username.toLowerCase().includes(query) ||
        (u.bio || '').toLowerCase().includes(query);
      if (!hit) continue;
    }
    if (currentUserId && (await db.isBlocked(currentUserId, u.id))) continue;
    matchingUsers.push(u);
    if (matchingUsers.length >= limit) break;
  }

  const filtered = await Promise.all(
    matchingUsers.map((u) => db.toPublicProfile(u, currentUserId, onlineIds))
  );

  res.json({ users: filtered });
}));

app.get('/api/stats/users-summary', apiFloodLimiter, ah(async (req: Request, res: Response) => {
  const ua = String(req.headers['user-agent'] || '');
  if (SCANNER_OR_CRAWLER_UA_REGEX.test(ua)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const allUsers = await db.getAllUsers();
  const countryCounts = new Map<string, number>();
  let totalUsers = 0;

  for (const u of allUsers) {
    if (u.deactivated || u.role === 'owner') continue;
    totalUsers += 1;
    const code = normalizeCountryCode(u.country, 'BD');
    countryCounts.set(code, (countryCounts.get(code) || 0) + 1);
  }

  const rawGeo =
    req.headers['cf-ipcountry'] ||
    req.headers['x-vercel-ip-country'] ||
    req.headers['x-appengine-country'] ||
    req.headers['x-country-code'];
  let detectedCountry = rawGeo && rawGeo !== 'XX' ? normalizeCountryCode(String(rawGeo), 'BD') : '';
  if (!detectedCountry) {
    const acceptLang = String(req.headers['accept-language'] || '').split(',')[0] || '';
    const regionMatch = acceptLang.match(/[-_]([a-zA-Z]{2})\b/);
    if (regionMatch) {
      detectedCountry = normalizeCountryCode(regionMatch[1], 'BD');
    } else if (/^bn\b/i.test(acceptLang)) {
      detectedCountry = 'BD';
    } else if (/^hi\b/i.test(acceptLang)) {
      detectedCountry = 'IN';
    } else if (/^ur\b/i.test(acceptLang)) {
      detectedCountry = 'PK';
    } else if (/^ne\b/i.test(acceptLang)) {
      detectedCountry = 'NP';
    } else if (/^ar\b/i.test(acceptLang)) {
      detectedCountry = 'SA';
    } else {
      detectedCountry = 'BD';
    }
  }

  const countries = Array.from(countryCounts.entries())
    .map(([code, count]) => {
      const opt = getCountryOption(code);
      return {
        code: opt.code,
        name: opt.name,
        flag: opt.flag,
        count,
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  res.json({
    totalUsers,
    detectedCountry,
    countries,
  });
}));

app.get('/api/games/search', apiFloodLimiter, ah(async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  const category = String(req.query.category || 'all').trim().slice(0, 40);
  const items = await searchGlobalGamesCatalog(q, category, 80);
  res.json({ items });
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

app.get('/api/users/:id', apiFloodLimiter, ah(async (req: Request, res: Response) => {
  const ua = String(req.headers['user-agent'] || '');
  if (SCANNER_OR_CRAWLER_UA_REGEX.test(ua)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const targetUser = await db.findUserById(req.params.id);
  if (!targetUser || targetUser.deactivated || targetUser.role === 'owner') {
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
    countryCode:
      String(
        item?._originRegion ||
          inferCountryFromAudioLanguage(
            item?.snippet?.defaultAudioLanguage || item?.snippet?.defaultLanguage
          ) ||
          ''
      )
        .trim()
        .toUpperCase() || undefined,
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
    userCountry?: string;
  }
): Promise<{ posts: Post[]; nextYtCursor: string | null; quotaExceeded: boolean; errorMessage?: string }> {
  const feedMode = options?.feedMode || 'all';
  const refreshGen = Math.max(0, Number(options?.refreshGen || 0));
  const userCountry = normalizeUserCountry(options?.userCountry || 'BD');
  const hubRegions = getCountryPriorityOrder(userCountry);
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
    userCountry,
  });
  const queryList = plan.queries;

  const startChartIdx = Math.abs(hashSeedNumber(`${seed}_${refreshGen}_chart`)) % YOUTUBE_CHART_CATEGORY_IDS.length;
  const startRegionIdx = 0;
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
    const validRawItems = (rawItems || []).filter((rawItem: any) =>
      isServerYouTubeRawPlayable(rawItem, userCountry)
    );
    storeDiscoveryRawItems(validRawItems);
    for (const rawItem of validRawItems) {
      const vid = String(rawItem?.id || '').trim();
      if (!vid) continue;
      if (suppressedIds.has(vid) || suppressedIds.has(`yt_feed_${vid}`)) continue;
      if (matchesIdSet(excludeIds, vid, `yt_feed_${vid}`)) continue;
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

  // On refresh or page 1, only seed warm pool items that belong to Selected Country first so switching countries feels instant
  const poolItems = getFreshPoolRawItems();
  if (poolItems.length > 0 && (refreshGen > 0 || !rawYtCursor)) {
    const selectedPool = poolItems.filter(
      (raw: any) =>
        String(
          raw?._originRegion ||
            inferCountryFromAudioLanguage(
              raw?.snippet?.defaultAudioLanguage || raw?.snippet?.defaultLanguage
            ) ||
            ''
        ).toUpperCase() === userCountry
    );
    if (selectedPool.length > 0) {
      const shuffledPool = seededShuffle(selectedPool, `${seed}_${refreshGen}_pool_${page}`);
      const poolCap = Math.min(pageSize, Math.max(3, Math.floor(pageSize / 3)));
      for (const raw of shuffledPool) {
        if (collectedPosts.length >= poolCap) break;
        pushRawItems([raw]);
      }
    }
  }

  const countDistinctCollectedCats = () => new Set(collectedPosts.map((p) => p.categoryId || 'knowledge_facts')).size;
  const quotaProf = getCountryFeedQuotaProfile(userCountry);
  const minOwnNeeded = Math.ceil(pageSize * quotaProf.ownShare);
  const countOwnCollected = () =>
    collectedPosts.filter(
      (p) =>
        classifyFeedItemCountryBucket({
          selectedCountry: userCountry,
          itemCountryCode: p.countryCode,
          language: p.language,
          text: `${p.content || ''} ${p.author?.displayName || ''}`,
          source: 'youtube',
        }) === 'own'
    ).length;

  while (
    (collectedPosts.length < targetPoolSize || countOwnCollected() < minOwnNeeded || countDistinctCollectedCats() < 5) &&
    attempts < maxAttempts
  ) {
    attempts++;
    const prevCount = collectedPosts.length;
    const step = (cursor.stepsDone || 0);

    // 1. Multi-region + multi-category `videos.list?chart=mostPopular` weighted by country tier (95/90/75/50)
    if (cursor.mode === 'api_chart') {
      const cIdx = Math.max(0, Number(cursor.chartIdx || 0)) % YOUTUBE_CHART_CATEGORY_IDS.length;
      const rIdx = Math.max(0, Number(cursor.rIdx || 0)) % POPULAR_REGION_CODES.length;
      const secondaryHub = hubRegions[1 + (rIdx % Math.max(1, hubRegions.length - 1))] || 'IN';
      const tertiaryHub = hubRegions[2] || (secondaryHub === 'IN' ? 'BD' : 'IN');
      const batchPairs =
        quotaProf.ownShare >= 0.85
          ? [
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[cIdx], maxRes: '20' },
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 2) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 5) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
              { reg: secondaryHub, cat: '0', maxRes: '15' },
            ]
          : quotaProf.ownShare >= 0.70
          ? [
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[cIdx], maxRes: '20' },
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 2) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 5) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
              { reg: secondaryHub, cat: '0', maxRes: '25' },
              { reg: tertiaryHub, cat: '0', maxRes: '15' },
            ]
          : [
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[cIdx], maxRes: '20' },
              { reg: hubRegions[0], cat: YOUTUBE_CHART_CATEGORY_IDS[(cIdx + 2) % YOUTUBE_CHART_CATEGORY_IDS.length], maxRes: '20' },
              { reg: hubRegions[1] || 'IN', cat: '0', maxRes: '25' },
              { reg: hubRegions[2] || 'BD', cat: '0', maxRes: '25' },
              { reg: hubRegions[3] || 'PK', cat: '0', maxRes: '20' },
            ];
      try {
        const settled = await Promise.allSettled(
          batchPairs.map((pair, idx) =>
            fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics,status',
              chart: 'mostPopular',
              ...(pair.cat !== '0' ? { videoCategoryId: pair.cat } : {}),
              maxResults: pair.maxRes,
              regionCode: getYouTubePopularRegionCode(pair.reg),
              ...(idx === 0 && cursor.pageToken ? { pageToken: cursor.pageToken } : {}),
            })
          )
        );
        let anySuccess = false;
        let firstQuotaErr: any = null;
        const lists: any[][] = [];
        settled.forEach((r, idx) => {
          if (r.status === 'fulfilled') {
            anySuccess = true;
            const reg = batchPairs[idx]?.reg || userCountry;
            lists.push((r.value?.items || []).map((raw: any) => ({ ...raw, _originRegion: reg })));
          } else if (!firstQuotaErr && (r.reason?.reason === 'quotaExceeded' || r.reason?.reason === 'dailyLimitExceeded')) {
            firstQuotaErr = r.reason;
          }
        });
        const maxLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
        const interleaved: any[] = [];
        for (let li = 0; li < maxLen; li++) {
          for (const l of lists) {
            if (li < l.length) interleaved.push(l[li]);
          }
        }
        pushRawItems(interleaved);
        if (!anySuccess && firstQuotaErr) throw firstQuotaErr;

        const nextChartIdx = (cIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length;
        const nextRegIdx = (rIdx + 1) % POPULAR_REGION_CODES.length;

        if (Date.now() >= ytSearchQuotaBackoffUntil && step % 2 === 1 && queryList.length > 0) {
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
              part: 'snippet,contentDetails,statistics,status',
              id: videoIds.join(','),
            });
            const inferredReg = inferOriginRegionForSearchQuery(queryList[qIdx], userCountry);
            pushRawItems(
              inferredReg
                ? (statsData.items || []).map((raw: any) => ({ ...raw, _originRegion: inferredReg }))
                : statsData.items || []
            );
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
      const regionCode = POPULAR_REGION_CODES[rIdx] || userCountry;
      const batchRegions =
        quotaProf.ownShare >= 0.70
          ? [hubRegions[0], hubRegions[0], hubRegions[1] || 'IN']
          : Array.from(new Set([...hubRegions, regionCode])).slice(0, 4);
      try {
        const popSettled = await Promise.allSettled(
          batchRegions.map((reg, idx) =>
            fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics,status',
              chart: 'mostPopular',
              ...(idx === 1 && reg === hubRegions[0] ? { videoCategoryId: '24' } : {}),
              maxResults: reg === hubRegions[0] ? '20' : '10',
              regionCode: getYouTubePopularRegionCode(reg),
              ...(idx === 0 && cursor.pageToken ? { pageToken: cursor.pageToken } : {}),
            })
          )
        );
        const lists: any[][] = [];
        popSettled.forEach((r, idx) => {
          if (r.status === 'fulfilled') {
            const reg = batchRegions[idx] || userCountry;
            lists.push((r.value?.items || []).map((raw: any) => ({ ...raw, _originRegion: reg })));
          }
        });
        const maxL = lists.reduce((m, l) => Math.max(m, l.length), 0);
        const interleaved: any[] = [];
        for (let li = 0; li < maxL; li++) {
          for (const l of lists) {
            if (li < l.length) interleaved.push(l[li]);
          }
        }
        pushRawItems(interleaved);

        if (rIdx + 1 < POPULAR_REGION_CODES.length) {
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
            part: 'snippet,contentDetails,statistics,status',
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

  // Fallback top-up with non-suppressed deferred items when unseen items OR own-country quota candidates ran low
  if (
    (collectedPosts.length < pageSize || countOwnCollected() < minOwnNeeded) &&
    deferredPosts.length > 0 &&
    (!rawYtCursor || page === 1 || collectedPosts.length === 0)
  ) {
    for (const dp of deferredPosts) {
      if (collectedPosts.length >= pageSize && countOwnCollected() >= minOwnNeeded) break;
      const vid = String(dp.externalId || dp.id);
      if (!vid || seenIds.has(vid) || suppressedIds.has(vid) || suppressedIds.has(dp.id)) continue;
      if (
        collectedPosts.length >= pageSize &&
        classifyFeedItemCountryBucket({
          selectedCountry: userCountry,
          itemCountryCode: dp.countryCode,
          language: dp.language,
          text: `${dp.content || ''} ${dp.author?.displayName || ''}`,
          source: 'youtube',
        }) !== 'own'
      ) {
        continue;
      }
      seenIds.add(vid);
      collectedPosts.push(dp);
    }
  }

  // Distribute fetched batch enforcing exact 95/90/75/50 quota + IN -> BD -> PK -> NP -> English-last
  const diversified = scoreAndDistributeFeedPosts(collectedPosts, {
    mode: feedMode,
    profile: options?.profile || null,
    excludeIds: combinedExclude,
    seed: `${seed}_${refreshGen}_yt`,
    refreshGen,
    limit: pageSize,
    page,
    viewerId: userId,
    userCountry,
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

// ==========================================
// BOOKS & EDUCATION HUB + MOVIES & DRAMA HUB
// ==========================================

app.get('/api/books/catalog', ah(async (req: Request, res: Response) => {
  const category = String(req.query.category || 'all').trim() as BookCategory;
  const country = String(req.query.country || 'all').trim() as EducationCountry;
  const classLevel = String(req.query.classLevel || 'all').trim() as EducationClassLevel;
  const q = String(req.query.q || '').trim();
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const suggestSeed = Math.max(0, parseInt(String(req.query.suggestSeed || '0'), 10) || 0);

  const result = await getBooksCatalog({
    category,
    country,
    classLevel,
    q,
    page,
    suggestSeed,
  });
  res.json(result);
}));

app.get('/api/books/read', ah(async (req: Request, res: Response) => {
  const id = String(req.query.id || '').trim();
  const source = String(req.query.source || 'wikisource').trim() as BookCatalogItem['source'];
  const title = String(req.query.title || '').trim();
  const pageTitle = String(req.query.pageTitle || '').trim() || undefined;
  const chapterTitle = String(req.query.chapterTitle || '').trim() || undefined;
  const chapterOffset = Math.max(0, parseInt(String(req.query.chapterOffset || '0'), 10) || 0);
  const workKey = String(req.query.workKey || '').trim() || undefined;
  const archiveId = String(req.query.archiveId || '').trim() || undefined;
  const textUrl = String(req.query.textUrl || '').trim() || undefined;
  const author = String(req.query.author || '').trim() || undefined;
  const externalUrl = String(req.query.externalUrl || '').trim() || undefined;

  if (!id && !title && !pageTitle && !archiveId) {
    return res.status(400).json({ error: 'MISSING_BOOK', message: 'Book identifier or title is required.' });
  }

  const content = await getBookReaderContent({
    id,
    source,
    title,
    pageTitle,
    chapterTitle,
    chapterOffset,
    workKey,
    archiveId,
    textUrl,
    author,
    externalUrl,
  });
  res.json(content);
}));

app.get('/api/quran/surahs', ah(async (_req: Request, res: Response) => {
  const surahs = await getQuranSurahs();
  res.json({ surahs });
}));

app.get('/api/quran/surah/:number', ah(async (req: Request, res: Response) => {
  const num = Math.min(114, Math.max(1, parseInt(String(req.params.number || '1'), 10) || 1));
  const data = await getQuranSurah(num);
  if (!data) {
    return res.status(502).json({ error: 'QURAN_FETCH_FAILED', message: 'Could not load Surah from verified Quran source.' });
  }
  res.json(data);
}));

app.post('/api/tts/speak', ah(async (req: Request, res: Response) => {
  const text = String(req.body?.text || '').trim();
  const lang = req.body?.lang ? String(req.body.lang) : undefined;
  const style = req.body?.style ? String(req.body.style) : undefined;
  const mode = req.body?.mode ? String(req.body.mode) : undefined;
  const gender = req.body?.gender === 'female' ? 'female' : 'male';
  if (!text) {
    return res.status(400).json({ error: 'MISSING_TEXT' });
  }
  const result = await synthesizePleasantVoice(text, { lang, style, mode, gender });
  if (!result) {
    return res.status(503).json({ error: 'TTS_UNAVAILABLE' });
  }
  res.setHeader('Content-Type', result.mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(result.buf);
}));

app.get('/api/tts/speak', ah(async (req: Request, res: Response) => {
  const text = String(req.query.text || '').trim();
  const lang = req.query.lang ? String(req.query.lang) : undefined;
  const style = req.query.style ? String(req.query.style) : undefined;
  const mode = req.query.mode ? String(req.query.mode) : undefined;
  if (!text) {
    return res.status(400).json({ error: 'MISSING_TEXT' });
  }
  const result = await synthesizePleasantVoice(text, { lang, style, mode });
  if (!result) {
    return res.status(503).json({ error: 'TTS_UNAVAILABLE' });
  }
  res.setHeader('Content-Type', result.mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(result.buf);
}));

app.get('/api/movies/catalog', ah(async (req: Request, res: Response) => {
  const region = String(req.query.region || 'all').trim() as MovieRegion;
  const type = String(req.query.type || 'all').trim() as MovieFormatType;
  const genre = String(req.query.genre || 'all').trim() as MovieGenre;
  const q = String(req.query.q || '').trim();
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const mode: MovieHouseMode = 'cinema';

  const result = await getMoviesCatalog(
    { region, type, genre, q, page, mode },
    { searchYouTubeWebRich, fetchFromYouTubeApi }
  );
  res.json(result);
}));

app.get('/api/movies/detail', ah(async (req: Request, res: Response) => {
  const id = String(req.query.id || '').trim();
  const title = String(req.query.title || '').trim();
  const rawSource = String(req.query.source || 'cinema').trim();
  const source = (
    rawSource === 'archive' ||
    rawSource === 'dailymotion' ||
    rawSource === 'bilibili' ||
    rawSource === 'rutube' ||
    rawSource === 'peertube' ||
    rawSource === 'odysee' ||
    rawSource === 'cinema'
      ? rawSource
      : 'cinema'
  ) as 'dailymotion' | 'archive' | 'bilibili' | 'rutube' | 'peertube' | 'odysee' | 'cinema';
  const mode: MovieHouseMode = 'cinema';
  const region = (String(req.query.region || 'hollywood').trim() || 'hollywood') as Exclude<
    MovieRegion,
    'all' | 'kolkata_bn' | 'hindi_dub'
  >;
  const genre = (String(req.query.genre || 'drama').trim() || 'drama') as Exclude<MovieGenre, 'all'>;
  const contentType = String(req.query.contentType || 'movie').trim() as 'movie' | 'drama' | 'series' | 'anime';
  const channelTitle = String(req.query.channelTitle || '').trim() || undefined;
  const thumbnailUrl = String(req.query.thumbnailUrl || '').trim() || undefined;
  const embedUrl = String(req.query.embedUrl || '').trim() || undefined;
  const videoUrl = String(req.query.videoUrl || '').trim() || undefined;
  const imdbId = String(req.query.imdbId || '').trim() || undefined;
  const tmdbRaw = Number(req.query.tmdbId || 0);
  const tmdbId = Number.isFinite(tmdbRaw) && tmdbRaw > 0 ? tmdbRaw : undefined;

  if (!title && !id) {
    return res.status(400).json({ error: 'MISSING_MOVIE', message: 'Movie id or title is required.' });
  }

  const result = await getMovieDetailWithEpisodes(
    { id, title, source, region, genre, contentType, channelTitle, thumbnailUrl, embedUrl, videoUrl, imdbId, tmdbId, mode },
    { searchYouTubeWebRich }
  );
  res.json(result);
}));

app.get('/api/movies/resolve-stream', ah(async (req: Request, res: Response) => {
  const source = String(req.query.source || 'cinema').trim();
  const id = String(req.query.id || '').trim();
  const embedUrl = String(req.query.embedUrl || '').trim() || undefined;
  const title = String(req.query.title || '').trim() || undefined;
  const year = String(req.query.year || '').trim() || undefined;
  const region = String(req.query.region || '').trim() || undefined;
  const contentType = String(req.query.contentType || '').trim() || undefined;
  const lang = String(req.query.lang || '').trim() || undefined;
  const sNum = Number(req.query.season || 0);
  const eNum = Number(req.query.episode || 0);
  if (!id && !title) {
    return res.status(400).json({ error: 'MISSING_PARAMS' });
  }
  const resolved = await resolveMovieDirectStream(source, id || `title_${title}`, embedUrl, {
    title,
    year,
    region,
    contentType,
    season: Number.isFinite(sNum) && sNum > 0 ? sNum : undefined,
    episode: Number.isFinite(eNum) && eNum > 0 ? eNum : undefined,
    lang,
  });
  if (!resolved) {
    return res.json({ hlsUrl: null, videoUrl: null, streams: [], subtitles: [], availableLanguages: [] });
  }
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.json(resolved);
}));

app.post('/api/movies/sign-proxy', ah(async (req: Request, res: Response) => {
  const rawItems: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
  const signedUrls: Record<string, string> = {};
  for (const item of rawItems.slice(0, 40)) {
    const key = String(item?.key || '').trim();
    const rawUrl = String(item?.url || '').trim();
    if (!key || !rawUrl) continue;
    const parsed = isSafePublicHttpsUrl(rawUrl);
    if (!parsed) continue;
    signedUrls[key] = signMovieProxyUrl(parsed.toString(), {
      seg: Boolean(item?.seg),
      sub: Boolean(item?.sub),
      audioIdx:
        typeof item?.audioIdx === 'number' && Number.isFinite(item.audioIdx) && item.audioIdx >= 0
          ? Math.floor(item.audioIdx)
          : undefined,
      audioLang: typeof item?.audioLang === 'string' ? item.audioLang : undefined,
    });
  }
  return res.json({ signedUrls });
}));

app.get('/api/movies/hls-proxy', ah(async (req: Request, res: Response) => {
  const targetRaw = String(req.query.url || '').trim();
  const sig = String(req.query.sig || '').trim() || undefined;
  const isSeg = String(req.query.seg || '') === '1';
  const isSub = String(req.query.sub || '') === '1';
  const rawAudioIdx = req.query.audioIdx;
  const parsedAudioIdx =
    rawAudioIdx !== undefined && String(rawAudioIdx).trim() !== ''
      ? Number(rawAudioIdx)
      : undefined;
  const audioIdx =
    typeof parsedAudioIdx === 'number' && Number.isFinite(parsedAudioIdx) && parsedAudioIdx >= 0
      ? Math.floor(parsedAudioIdx)
      : undefined;
  const audioLang = String(req.query.audioLang || '').trim() || undefined;

  const initialParsed = verifyMovieProxyTarget(targetRaw, sig);
  if (!initialParsed) {
    return res.status(400).send('INVALID_HLS_TARGET');
  }

  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
    Accept: '*/*',
  };
  if (initialParsed.hostname.endsWith('rutube.ru') || initialParsed.hostname.endsWith('rtbcdn.ru')) {
    headers.Referer = 'https://rutube.ru/';
  } else if (initialParsed.hostname.endsWith('dailymotion.com') || initialParsed.hostname.endsWith('dmcdn.net')) {
    headers.Referer = 'https://www.dailymotion.com/';
  } else if (initialParsed.hostname.endsWith('bilivideo.com') || initialParsed.hostname.endsWith('bilivideo.cn')) {
    headers.Referer = 'https://www.bilibili.com/';
  }
  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && rangeHeader.trim() && !(isSeg && (audioIdx !== undefined || audioLang))) {
    headers.Range = rangeHeader;
  }

  const upstream = await fetch(initialParsed.toString(), {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(12000),
  });
  const finalParsed = isSafePublicHttpsUrl(upstream.url || initialParsed.toString());
  if (!finalParsed) {
    return res.status(403).send('DISALLOWED_REDIRECT_TARGET');
  }

  const contentType = String(upstream.headers.get('content-type') || '').toLowerCase();
  const isPlaylist =
    !isSeg &&
    !isSub &&
    (contentType.includes('mpegurl') ||
      finalParsed.pathname.toLowerCase().endsWith('.m3u8'));

  if (isPlaylist) {
    if (!upstream.ok) {
      return res.status(upstream.status).send('PLAYLIST_UPSTREAM_ERROR');
    }
    const rawPlaylist = await upstream.text();
    const baseUrl = finalParsed.toString();
    const rewriteAbs = (ref: string, asSegment = false): string => {
      const cleaned = ref.trim();
      if (!cleaned) return ref;
      try {
        const abs = new URL(cleaned, baseUrl).toString();
        if (!isSafePublicHttpsUrl(abs)) return ref;
        const looksPlaylist = abs.toLowerCase().includes('.m3u8');
        return signMovieProxyUrl(abs, {
          seg: asSegment && !looksPlaylist,
          audioIdx,
          audioLang,
        });
      } catch {
        return ref;
      }
    };

    const rewritten = rawPlaylist
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith('#')) {
          return line.replace(/URI="([^"]+)"/gi, (_m, uri) => `URI="${rewriteAbs(uri, false)}"`);
        }
        return rewriteAbs(trimmed, true);
      })
      .join('\n');

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'private, max-age=120');
    return res.status(200).send(rewritten);
  }

  if (isSeg && upstream.ok && (audioIdx !== undefined || audioLang)) {
    const rawBuf = Buffer.from(await upstream.arrayBuffer());
    const filtered = filterMpegTsAudioTrack(rawBuf, { audioIdx, audioLang });
    res.status(200);
    res.setHeader('Content-Type', 'video/mp2t');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Length', String(filtered.length));
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(filtered);
  }

  res.status(upstream.status);
  if (isSub || finalParsed.pathname.toLowerCase().endsWith('.vtt')) {
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
  } else if (
    isSeg &&
    (!contentType || contentType.startsWith('image/') || contentType === 'application/octet-stream')
  ) {
    res.setHeader('Content-Type', 'video/mp2t');
  } else if (contentType) {
    res.setHeader('Content-Type', contentType);
  }
  res.setHeader('Access-Control-Allow-Origin', '*');
  const contentLen = upstream.headers.get('content-length');
  if (contentLen) res.setHeader('Content-Length', contentLen);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);
  const acceptRanges = upstream.headers.get('accept-ranges');
  if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
  res.setHeader('Cache-Control', 'public, max-age=600');

  if (upstream.body) {
    const { Readable } = await import('node:stream');
    Readable.fromWeb(upstream.body as any).pipe(res);
    return;
  }
  const buf = Buffer.from(await upstream.arrayBuffer());
  return res.send(buf);
}));

// Persistent Movie House Social Interactions (Likes, Saves, & Comments)
function getMovieSocialKey(rawMovieId: string): string {
  const clean = String(rawMovieId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.\-:]/g, '')
    .slice(0, 120);
  return clean ? `movie_social_${clean}` : '';
}

app.get('/api/movies/:movieId/interactions', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const key = getMovieSocialKey(req.params.movieId);
  if (!key) {
    return res.status(400).json({ error: 'INVALID_MOVIE_ID' });
  }
  const reactions = await db.getPostReactions(key);
  const userReaction = currentUserId ? await db.getUserReaction(key, currentUserId) : undefined;
  const isSaved = currentUserId ? await db.isPostSaved(key, currentUserId) : false;
  const comments = await db.getComments(key, currentUserId);
  return res.json({
    likes: reactions.length,
    reaction: userReaction?.type || null,
    isLiked: Boolean(userReaction),
    isSaved,
    commentsCount: comments.length,
    comments,
  });
}));

app.post('/api/movies/:movieId/react', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const key = getMovieSocialKey(req.params.movieId);
  if (!key) return res.status(400).json({ error: 'INVALID_MOVIE_ID' });

  const rawReaction = String(req.body?.reaction || 'like').trim().toLowerCase();
  const allowedReactions: ReactionType[] = ['like', 'love', 'fire', 'haha', 'wow', 'sad'];
  const reactionType: ReactionType = allowedReactions.includes(rawReaction as ReactionType)
    ? (rawReaction as ReactionType)
    : 'like';

  const result = await db.toggleReaction(key, user.id, reactionType);
  return res.json({
    likes: result.likesCount,
    isLiked: result.isLiked,
    reaction: result.reaction || null,
  });
}));

app.post('/api/movies/:movieId/save', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const key = getMovieSocialKey(req.params.movieId);
  if (!key) return res.status(400).json({ error: 'INVALID_MOVIE_ID' });
  const isSaved = await db.toggleSavePost(key, user.id);
  return res.json({ isSaved });
}));

app.get('/api/movies/:movieId/comments', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const key = getMovieSocialKey(req.params.movieId);
  if (!key) return res.json({ comments: [] });
  const comments = await db.getComments(key, currentUserId);
  return res.json({ comments });
}));

app.post('/api/movies/:movieId/comments', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const key = getMovieSocialKey(req.params.movieId);
  if (!key) return res.status(400).json({ error: 'INVALID_MOVIE_ID' });
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Comment text cannot be empty' });
  const parentId = req.body?.parentId ? String(req.body.parentId).trim() : undefined;

  const newComment = {
    id: `mcmt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    postId: key,
    ...(parentId ? { parentId } : {}),
    userId: user.id,
    userDisplayName: user.displayName,
    userUsername: user.username,
    userAvatar: user.avatar,
    text: text.slice(0, 2000),
    createdAt: new Date().toISOString(),
    likesCount: 0,
    isLiked: false,
  };
  await db.addComment(key, newComment);
  const all = await db.getComments(key, user.id);
  return res.status(201).json({ comment: newComment, totalComments: all.length });
}));

app.post('/api/movies/:movieId/comments/:commentId/like', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const key = getMovieSocialKey(req.params.movieId);
  if (!key) return res.status(400).json({ error: 'INVALID_MOVIE_ID' });
  const result = await db.toggleCommentLike(key, req.params.commentId, user.id);
  if (!result.ok) return res.status(404).json({ error: 'Comment not found' });
  return res.json({ isLiked: result.isLiked, likesCount: result.likesCount, comment: result.comment });
}));

app.delete('/api/movies/:movieId/comments/:commentId', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const key = getMovieSocialKey(req.params.movieId);
  if (!key) return res.status(400).json({ error: 'INVALID_MOVIE_ID' });
  const result = await db.deleteComment(key, req.params.commentId, user.id, user.role);
  if (!result.ok) return res.status(result.statusCode).json({ error: result.error });
  return res.json({ success: true, totalComments: result.totalComments });
}));

// Mixed Social Discovery Feed (Real Multi-Region TikTok, Instagram Reels, Facebook Watch & Creators)
app.get('/api/social/mixed', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const page = Math.max(1, parseInt((req.query.page as string) || '1', 10) || 1);
  const pageSize = Math.min(36, Math.max(3, parseInt((req.query.pageSize as string) || '12', 10) || 12));
  const rawSourceFilter = String(req.query.sourceFilter || '').trim().toLowerCase();
  const sourceFilter: 'bilibili' | 'tiktok' | 'instagram' | 'facebook' | null =
    rawSourceFilter === 'bilibili' ||
    rawSourceFilter === 'tiktok' ||
    rawSourceFilter === 'instagram' ||
    rawSourceFilter === 'facebook'
      ? rawSourceFilter
      : null;
  const searchQ = String(req.query.q || '').trim().toLowerCase();
  const suppressedIds = await getSuppressedSetFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);
  const crossExcludeIds = getCrossExcludeSetFromReq(req);
  const strictExclude = req.query.strictExclude === '1';
  const mediaOnly = String(req.query.mediaOnly || '').trim().toLowerCase();
  const minDurationSec = Math.max(0, parseInt(String(req.query.minDuration || '0'), 10) || 0);
  const maxDurationSec = Math.max(0, parseInt(String(req.query.maxDuration || '0'), 10) || 0);
  const bucket = String(req.query.bucket || '').trim().toLowerCase();
  const wantsMixedFormats =
    (sourceFilter === 'facebook' || sourceFilter === 'instagram') &&
    mediaOnly !== 'video' &&
    bucket !== 'shorts' &&
    minDurationSec === 0;
  const seed = getSeedFromReq(req);
  const userCountry = getUserCountryFromReq(req);
  const profile = currentUserId ? await db.getRecommendationProfile(currentUserId) : null;
  const hiddenCreators = new Set<string>(profile?.hiddenCreators || []);
  const notInterestedIds = new Set<string>(profile?.notInterestedIds || []);

  if (page >= 2) {
    // Expand active platform or global discovery pool asynchronously so deep scroll keeps adding new videos
    if (sourceFilter) {
      void expandPlatformDiscoveryPool(sourceFilter, userCountry).catch(() => undefined);
    } else {
      void expandMixedSocialDiscoveryPool().catch(() => undefined);
    }
  }

  let [{ posts: rawSocialPosts, creators: socialCreators }, allUsers] = await Promise.all([
    fetchMixedSocialDiscoveryFeed(userCountry),
    db.getAllUsers().catch(() => []),
  ]);

  const searchTokens = searchQ
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const matchesSearchTokens = (p: Post) => {
    if (!searchQ) return true;
    const hay = `${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''} ${(p.hashtags || []).join(' ')} ${p.categoryLabel || ''}`.toLowerCase();
    if (hay.includes(searchQ)) return true;
    return searchTokens.length > 0 && searchTokens.every((t) => hay.includes(t));
  };

  const liveMatchedIds = new Set<string>();
  const liveSearchedCreatorKeys = new Set<string>();
  if (searchQ) {
    const cachedSearchCount = rawSocialPosts.filter(
      (p) =>
        isAuthenticSocialPost(p) &&
        isServerMediaPostPlayable(p) &&
        (wantsMixedFormats || (p.mediaType || 'video') === 'video') &&
        (!sourceFilter || p.source === sourceFilter) &&
        matchesSearchTokens(p)
    ).length;
    const cachedMatchingCreatorsCount = socialCreators.filter((c) => {
      if (sourceFilter && c.source !== sourceFilter) return false;
      const hay = `${c.displayName} ${c.username} ${c.bio || ''}`.toLowerCase();
      if (hay.includes(searchQ)) return true;
      return searchTokens.length > 0 && searchTokens.every((t) => hay.includes(t));
    }).length;

    if (cachedSearchCount < Math.max(12, page * pageSize) || cachedMatchingCreatorsCount < 3) {
      const liveSearched = await Promise.race([
        searchSocialByPlatform(
          searchQ,
          sourceFilter || undefined,
          Math.max(24, pageSize * 2),
          userCountry
        ).catch(() => ({ posts: [] as Post[], creators: [] as SocialDiscoveryCreator[] })),
        new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }>((resolve) =>
          setTimeout(() => resolve({ posts: [], creators: [] }), 5600)
        ),
      ]);
      if (liveSearched.posts.length > 0) {
        for (const lp of liveSearched.posts) {
          liveMatchedIds.add(lp.id);
          if (lp.externalId) liveMatchedIds.add(lp.externalId);
        }
        const seenLive = new Set(rawSocialPosts.map((x) => x.externalId || x.id));
        const mergedLive: Post[] = [];
        for (const lp of liveSearched.posts) {
          const key = lp.externalId || lp.id;
          if (!seenLive.has(key)) {
            seenLive.add(key);
            mergedLive.push(lp);
          }
        }
        rawSocialPosts = [...mergedLive, ...rawSocialPosts];
      }
      if (liveSearched.creators.length > 0) {
        for (const lc of liveSearched.creators) {
          liveSearchedCreatorKeys.add(`${lc.source}:${(lc.username || lc.id).toLowerCase()}`);
        }
        const seenCr = new Set(socialCreators.map((c) => `${c.source}:${(c.username || c.id).toLowerCase()}`));
        const extraCreators = liveSearched.creators.filter(
          (c) => !seenCr.has(`${c.source}:${(c.username || c.id).toLowerCase()}`)
        );
        socialCreators = [...extraCreators, ...socialCreators];
      }
    }
  }

  if (minDurationSec > 120) {
    const longSocialCount = rawSocialPosts.filter(
      (p) => isAuthenticSocialPost(p) && getSocialPostDurationSeconds(p) >= minDurationSec
    ).length;
    if (longSocialCount < 4) {
      // Expand asynchronously so /api/social/mixed stays <20ms and never triggers client 4500ms timeout
      void expandMixedSocialDiscoveryPool().catch(() => undefined);
    }
  }

  const buildSocialBuckets = (rawList: Post[]) => {
    const filterSocial = (list: Post[], useExclude: boolean) =>
      list.filter((p) => {
        if (!isAuthenticSocialPost(p)) return false;
        if (!isServerMediaPostPlayable(p)) return false;
        const postMediaType = p.mediaType || 'video';
        // Strict format isolation: ONLY Facebook & Instagram (non-Reels/Watch feeds) receive photo/text posts
        if (!wantsMixedFormats && postMediaType !== 'video') return false;
        if (sourceFilter === 'instagram' && postMediaType === 'none') return false;
        if (sourceFilter && p.source !== sourceFilter) return false;
        const isLiveMatch = liveMatchedIds.has(p.id) || Boolean(p.externalId && liveMatchedIds.has(p.externalId));
        if (searchQ && !isLiveMatch && !matchesSearchTokens(p)) return false;
        // Strip Chinese/CJK content from Facebook ONLY while keeping Bilibili completely untouched
        if (p.source === 'facebook') {
          const fbHead = `${p.content || ''} ${p.author?.displayName || ''}`;
          if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(fbHead) && !/[\u3040-\u30ff\uac00-\ud7af]/.test(fbHead)) {
            return false;
          }
        }
        const ext = p.externalId || '';
        if (suppressedIds.has(p.id) || (ext && suppressedIds.has(ext))) return false;
        if (matchesIdSet(crossExcludeIds, p.id, ext)) return false;
        if (useExclude && matchesIdSet(excludeIds, p.id, ext)) return false;
        if (notInterestedIds.has(p.id) || (ext && notInterestedIds.has(ext))) return false;
        if (hiddenCreators.has(p.author.id)) return false;
        if (postMediaType === 'video') {
          const durSec = getSocialPostDurationSeconds(p);
          if (minDurationSec > 0 && durSec < minDurationSec) return false;
          if (maxDurationSec > 0 && durSec > maxDurationSec) return false;
          // Reserve >120s social videos strictly for the large Video Section bucket (skip when single platform mode is active)
          if (!sourceFilter && (bucket === 'home' || bucket === 'shorts') && durSec > 120) return false;
        }
        return true;
      });

    const unseenPool = filterSocial(rawList, true);
    const fullPool = strictExclude ? unseenPool : filterSocial(rawList, false);
    const relaxedPool = filterSocial(rawList, false);

    const seedHash = Array.from(seed || 'ml').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const rotateList = <T,>(arr: T[], step: number) =>
      arr.length > 1 ? arr.map((_, i) => arr[(i + (step % arr.length)) % arr.length]) : arr;

    const partitionByLane = (arr: Post[]) => {
      if (bucket !== 'home' && bucket !== 'shorts') return arr;
      const wantParity = bucket === 'home' ? 0 : 1;
      return arr.filter((p) => {
        const s = String(p.externalId || p.id);
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) {
          h ^= s.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return (h >>> 0) % 2 === wantParity;
      });
    };

    const scoreSocialPriority = (p: Post): number => {
      // Leave Bilibili untouched so its native discovery flow stays natural
      if (p.source === 'bilibili') return 0;
      const hay = `${p.content || ''} ${(p.hashtags || []).join(' ')} ${p.author?.username || ''} ${p.author?.displayName || ''}`;
      const cls = classifyVideoContent({
        title: p.content,
        hashtags: p.hashtags,
        channelTitle: p.author?.displayName,
      });
      return computeCountryAndHubScore({
        selectedCountry: userCountry,
        itemCountryCode: p.countryCode,
        language: cls.language,
        text: hay,
        source: p.source,
        scale: 'social',
      });
    };

    const prioritizeCountryAndLangInBucket = (arr: Post[]) => {
      if (arr.length <= 1) return arr;
      if (arr[0]?.source === 'bilibili' && userCountry !== 'CN') return arr;
      const scored = arr.map((item, idx) => {
        const hay = `${item.content || ''} ${(item.hashtags || []).join(' ')} ${item.author?.username || ''} ${item.author?.displayName || ''}`;
        const cls = classifyVideoContent({
          title: item.content,
          hashtags: item.hashtags,
          channelTitle: item.author?.displayName,
        });
        return {
          item,
          idx,
          cls,
          hay,
          priority: scoreSocialPriority(item),
        };
      });
      return distributeFeedByCountryRule(
        scored.map(({ item, idx, cls, hay, priority }) => ({
          item,
          id: String(item.externalId || item.id),
          categoryId: String(item.categoryId || cls.categoryId || 'entertainment_comedy'),
          creatorId: String(item.author?.id || ''),
          score: priority + Math.max(0, arr.length - idx) * 0.05,
          countryCode: item.countryCode,
          language: cls.language,
          text: hay,
          source: item.source,
        })),
        { selectedCountry: userCountry, limit: arr.length, page: 1, minCreatorGap: 1 }
      );
    };

    const rotatePreferCountry = (arr: Post[], step: number) =>
      prioritizeCountryAndLangInBucket(rotateList(arr, step));

    // Authentic Facebook EdgeRank (Affinity × MSI Weight ÷ Time Decay) + Format Interleaving
    const rankFacebookEdgeRank = (arr: Post[], step: number): Post[] => {
      if (arr.length <= 1) return arr;
      const nowMs = Date.now();
      const kwMap = profile?.keywordScores || {};
      const interestTokens = new Set((profile?.searchInterests || []).map((t) => String(t).toLowerCase()));
      const scored = arr.map((p) => {
        const hay = `${p.content || ''} ${(p.hashtags || []).join(' ')} ${p.author?.displayName || ''}`.toLowerCase();
        const creatorAff = Number(profile?.creatorScores?.[p.author.id] || 0) * 18;
        let topicAff = 0;
        for (const tok of interestTokens) {
          if (tok.length >= 2 && hay.includes(tok)) topicAff += 12;
        }
        for (const [kw, sc] of Object.entries(kwMap)) {
          if (kw.length >= 3 && hay.includes(kw.toLowerCase())) {
            topicAff += Math.min(20, Number(sc) * 2);
          }
        }
        const countryAff =
          p.countryCode && userCountry && p.countryCode.toUpperCase() === userCountry.toUpperCase() ? 22 : 0;
        const verifiedAff = p.author?.isVerified ? 14 : 0;
        const affinity = 10 + creatorAff + topicAff + countryAff + verifiedAff;

        const likes = Number(p.stats?.likes || 0);
        const comments = Number(p.stats?.comments || 0);
        const shares = Number(p.stats?.shares || 0);
        const views = Number(p.stats?.views || 0);
        // MSI favors comments (5x) & reshares (6.5x) over passive views
        const msiWeight = Math.log1p(comments * 5 + shares * 6.5 + likes * 1.4 + views * 0.025) * 14;
        const fmt: 'collage' | 'photo' | 'text' | 'video' =
          p.mediaType === 'image' && p.images && p.images.length >= 2
            ? 'collage'
            : p.mediaType === 'image'
            ? 'photo'
            : p.mediaType === 'none'
            ? 'text'
            : 'video';
        const fmtBoost = fmt === 'collage' ? 9 : fmt === 'text' ? 8 : fmt === 'photo' ? 7 : 6;
        const ageHours = Math.max(0.5, (nowMs - (Date.parse(p.createdAt || '') || nowMs)) / 3600000);
        const timeDecay = Math.pow(ageHours + 2, 0.34);

        let idJitter = 0;
        const keyStr = `${p.id}_${step}`;
        for (let i = 0; i < keyStr.length; i++) idJitter = (idJitter * 31 + keyStr.charCodeAt(i)) % 97;

        const edgeRankScore = ((affinity + msiWeight + fmtBoost) / timeDecay) + (idJitter / 97) * 4;
        return { p, fmt, edgeRankScore };
      });
      scored.sort((a, b) => b.edgeRankScore - a.edgeRankScore);

      // Format interleaving (text / photo / collage / video) & creator spacing like genuine Facebook News Feed
      const byFmt: Record<'collage' | 'photo' | 'text' | 'video', Post[]> = {
        collage: [],
        photo: [],
        text: [],
        video: [],
      };
      for (const s of scored) byFmt[s.fmt].push(s.p);
      const result: Post[] = [];
      const orderCycle: Array<'photo' | 'video' | 'text' | 'collage'> = ['photo', 'video', 'text', 'collage', 'video', 'photo'];
      let safety = scored.length * 4;
      while (result.length < scored.length && safety-- > 0) {
        for (const fmt of orderCycle) {
          const bucketArr = byFmt[fmt];
          if (bucketArr.length > 0) {
            const lastCreator = result[result.length - 1]?.author?.id;
            const pickIdx = bucketArr.findIndex((c) => c.author?.id !== lastCreator);
            const idx = pickIdx >= 0 ? pickIdx : 0;
            result.push(bucketArr.splice(idx, 1)[0]);
          }
        }
      }
      return result;
    };

    // Authentic Instagram Ranking Algorithm (Engagement Velocity + Interest Affinity + Visual Interleaving)
    const rankInstagramDiscovery = (arr: Post[], step: number): Post[] => {
      if (arr.length <= 1) return arr;
      const nowMs = Date.now();
      const kwMap = profile?.keywordScores || {};
      const interestTokens = new Set((profile?.searchInterests || []).map((t) => String(t).toLowerCase()));
      const scored = arr.map((p) => {
        const hay = `${p.content || ''} ${(p.hashtags || []).join(' ')} ${p.author?.displayName || ''}`.toLowerCase();
        const creatorAff = Number(profile?.creatorScores?.[p.author.id] || 0) * 20;
        let topicAff = 0;
        for (const tok of interestTokens) {
          if (tok.length >= 2 && hay.includes(tok)) topicAff += 14;
        }
        for (const [kw, sc] of Object.entries(kwMap)) {
          if (kw.length >= 3 && hay.includes(kw.toLowerCase())) {
            topicAff += Math.min(22, Number(sc) * 2.2);
          }
        }
        const verifiedAff = p.author?.isVerified ? 12 : 0;
        const likes = Number(p.stats?.likes || 0);
        const comments = Number(p.stats?.comments || 0);
        const shares = Number(p.stats?.shares || 0);
        const views = Number(p.stats?.views || 0);
        const ageHours = Math.max(0.5, (nowMs - (Date.parse(p.createdAt || '') || nowMs)) / 3600000);
        const engVelocity = (Math.log1p(likes * 1.6 + comments * 4.5 + shares * 5.2 + views * 0.025) * 16) / Math.pow(ageHours + 1.5, 0.28);
        const fmt: 'carousel' | 'photo' | 'reel' =
          p.mediaType === 'image' && p.images && p.images.length >= 2
            ? 'carousel'
            : p.mediaType === 'image'
            ? 'photo'
            : 'reel';
        const fmtBoost = fmt === 'carousel' ? 9 : fmt === 'photo' ? 7 : 7;

        let idJitter = 0;
        const keyStr = `${p.id}_${step}`;
        for (let i = 0; i < keyStr.length; i++) idJitter = (idJitter * 31 + keyStr.charCodeAt(i)) % 97;

        return { p, fmt, score: creatorAff + topicAff + verifiedAff + engVelocity + fmtBoost + (idJitter / 97) * 4 };
      });
      scored.sort((a, b) => b.score - a.score);

      const byFmt: Record<'carousel' | 'photo' | 'reel', Post[]> = {
        carousel: [],
        photo: [],
        reel: [],
      };
      for (const s of scored) byFmt[s.fmt].push(s.p);
      const result: Post[] = [];
      const orderCycle: Array<'carousel' | 'photo' | 'reel'> = ['carousel', 'reel', 'photo', 'carousel', 'photo', 'reel'];
      let safety = scored.length * 4;
      while (result.length < scored.length && safety-- > 0) {
        for (const fmt of orderCycle) {
          const bucketArr = byFmt[fmt];
          if (bucketArr.length > 0) {
            const lastCreator = result[result.length - 1]?.author?.id;
            const pickIdx = bucketArr.findIndex((c) => c.author?.id !== lastCreator);
            const idx = pickIdx >= 0 ? pickIdx : 0;
            result.push(bucketArr.splice(idx, 1)[0]);
          }
        }
      }
      return result;
    };

    const rankIgBucket = (arr: Post[], step: number) =>
      sourceFilter === 'instagram' ? rankInstagramDiscovery(arr, step) : rotatePreferCountry(arr, step);
    const rankFbBucket = (arr: Post[], step: number) =>
      sourceFilter === 'facebook' ? rankFacebookEdgeRank(arr, step) : rotatePreferCountry(arr, step);

    const unseenBb = rotatePreferCountry(partitionByLane(unseenPool.filter((p) => p.source === 'bilibili')), seedHash);
    const unseenTk = rotatePreferCountry(partitionByLane(unseenPool.filter((p) => p.source === 'tiktok')), seedHash);
    const unseenIg = rankIgBucket(partitionByLane(unseenPool.filter((p) => p.source === 'instagram')), seedHash);
    const unseenFb = rankFbBucket(partitionByLane(unseenPool.filter((p) => p.source === 'facebook')), seedHash);

    const pickFallbackForPlatform = (
      src: 'bilibili' | 'tiktok' | 'instagram' | 'facebook',
      primary: Post[]
    ): Post[] => {
      if (primary.length > 0) return primary;
      const rankFn =
        src === 'instagram' ? rankIgBucket : src === 'facebook' ? rankFbBucket : rotatePreferCountry;
      const sameLane = rankFn(
        partitionByLane(relaxedPool.filter((p) => p.source === src)),
        seedHash
      );
      if (sameLane.length > 0) return sameLane;
      return rankFn(
        relaxedPool.filter((p) => p.source === src),
        seedHash
      );
    };

    const allBb = pickFallbackForPlatform(
      'bilibili',
      rotatePreferCountry(partitionByLane(fullPool.filter((p) => p.source === 'bilibili')), seedHash)
    );
    const allTk = pickFallbackForPlatform(
      'tiktok',
      rotatePreferCountry(partitionByLane(fullPool.filter((p) => p.source === 'tiktok')), seedHash)
    );
    const allIg = pickFallbackForPlatform(
      'instagram',
      rankIgBucket(partitionByLane(fullPool.filter((p) => p.source === 'instagram')), seedHash)
    );
    const allFb = pickFallbackForPlatform(
      'facebook',
      rankFbBucket(partitionByLane(fullPool.filter((p) => p.source === 'facebook')), seedHash)
    );

    return { seedHash, rotateList, unseenBb, unseenTk, unseenIg, unseenFb, allBb, allTk, allIg, allFb };
  };

  let bucketsState = buildSocialBuckets(rawSocialPosts);

  const countRemainingUnseen = (arr: Post[], offset: number) =>
    excludeIds.size > 0 ? arr.length : Math.max(0, arr.length - offset);

  const activeGuessCount = sourceFilter ? 1 : 4;
  const perPlatGuess = Math.max(1, Math.ceil(pageSize / activeGuessCount));
  const offsetGuess = (page - 1) * perPlatGuess;

  const targetRemaining = sourceFilter
    ? countRemainingUnseen(
        sourceFilter === 'bilibili'
          ? bucketsState.unseenBb
          : sourceFilter === 'tiktok'
            ? bucketsState.unseenTk
            : sourceFilter === 'instagram'
              ? bucketsState.unseenIg
              : bucketsState.unseenFb,
        offsetGuess
      )
    : Math.min(
        countRemainingUnseen(bucketsState.unseenBb, offsetGuess),
        countRemainingUnseen(bucketsState.unseenTk, offsetGuess),
        countRemainingUnseen(bucketsState.unseenIg, offsetGuess),
        countRemainingUnseen(bucketsState.unseenFb, offsetGuess)
      );

  const needsFastTopUp = sourceFilter
    ? targetRemaining < pageSize
    : countRemainingUnseen(bucketsState.unseenBb, offsetGuess) < Math.max(3, perPlatGuess) ||
      countRemainingUnseen(bucketsState.unseenFb, offsetGuess) < Math.max(3, perPlatGuess) ||
      countRemainingUnseen(bucketsState.unseenIg, offsetGuess) < Math.max(3, perPlatGuess) ||
      countRemainingUnseen(bucketsState.unseenTk, offsetGuess) < Math.max(3, perPlatGuess);

  if (!searchQ && needsFastTopUp && (page >= 2 || (sourceFilter && targetRemaining < 8))) {
    // Wait briefly for targeted platform or mixed expansion so deep scrolling gets real new items without hitting empty pages
    await Promise.race([
      (sourceFilter
        ? expandPlatformDiscoveryPool(sourceFilter, userCountry)
        : expandMixedSocialDiscoveryPool()
      ).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, sourceFilter ? 3600 : 2400)),
    ]);
    const refreshed = await fetchMixedSocialDiscoveryFeed(userCountry);
    rawSocialPosts = refreshed.posts;
    socialCreators = refreshed.creators;
    bucketsState = buildSocialBuckets(rawSocialPosts);
  } else if (sourceFilter && targetRemaining < pageSize * 2) {
    void expandPlatformDiscoveryPool(sourceFilter, userCountry).catch(() => undefined);
  } else if (
    !sourceFilter &&
    (countRemainingUnseen(bucketsState.unseenBb, offsetGuess) < pageSize ||
      countRemainingUnseen(bucketsState.unseenTk, offsetGuess) < pageSize ||
      countRemainingUnseen(bucketsState.unseenIg, offsetGuess) < pageSize ||
      countRemainingUnseen(bucketsState.unseenFb, offsetGuess) < pageSize)
  ) {
    void expandMixedSocialDiscoveryPool().catch(() => undefined);
  }

  const { seedHash, rotateList, unseenBb, unseenTk, unseenIg, unseenFb, allBb, allTk, allIg, allFb } = bucketsState;

  const activePlatformCount = Math.max(
    1,
    [allBb, allTk, allIg, allFb].filter((arr) => arr.length > 0).length
  );
  const perPlatform = Math.max(1, Math.ceil(pageSize / activePlatformCount));
  const platformOffset = (page - 1) * perPlatform;

  const takePlatformItems = (unseen: Post[], all: Post[]): Post[] => {
    const picked: Post[] = [];
    const seenIds = new Set<string>();
    const startIdx = excludeIds.size > 0 ? 0 : platformOffset;
    if (startIdx < unseen.length) {
      for (let i = startIdx; i < unseen.length && picked.length < perPlatform; i++) {
        const candidate = unseen[i];
        if (candidate && !seenIds.has(candidate.id)) {
          seenIds.add(candidate.id);
          picked.push(candidate);
        }
      }
    }
    // Always preserve equal 4-platform rhythm across endless scroll when unseen for a bucket depletes
    if (!strictExclude && picked.length < perPlatform && all.length > 0) {
      const start = platformOffset % all.length;
      for (let step = 0; step < all.length && picked.length < perPlatform; step++) {
        const candidate = all[(start + step) % all.length];
        if (candidate && !seenIds.has(candidate.id)) {
          seenIds.add(candidate.id);
          picked.push(candidate);
        }
      }
    }
    return picked;
  };

  const pBb = takePlatformItems(unseenBb, allBb);
  const pTk = takePlatformItems(unseenTk, allTk);
  const pIg = takePlatformItems(unseenIg, allIg);
  const pFb = takePlatformItems(unseenFb, allFb);

  const slice: Post[] = [];
  const seenPageIds = new Set<string>();
  const pushUniquePage = (p: Post | undefined) => {
    if (!p || seenPageIds.has(p.id)) return;
    seenPageIds.add(p.id);
    slice.push(p);
  };

  // Exact platform rotation: Bilibili -> TikTok -> Instagram -> Facebook (keep tuples complete when all 4 are active)
  const nonEmptyPickLens = [pBb.length, pTk.length, pIg.length, pFb.length].filter((n) => n > 0);
  const allFourPicked = nonEmptyPickLens.length === 4;
  const minPickLen = nonEmptyPickLens.length > 0 ? Math.min(...nonEmptyPickLens) : 0;
  const maxPickLen =
    allFourPicked && minPickLen >= 2
      ? minPickLen
      : Math.max(pBb.length, pTk.length, pIg.length, pFb.length, 1);
  for (let i = 0; i < maxPickLen && slice.length < pageSize; i++) {
    if (i < pBb.length && slice.length < pageSize) pushUniquePage(pBb[i]);
    if (i < pTk.length && slice.length < pageSize) pushUniquePage(pTk[i]);
    if (i < pIg.length && slice.length < pageSize) pushUniquePage(pIg[i]);
    if (i < pFb.length && slice.length < pageSize) pushUniquePage(pFb[i]);
  }

  // Only fill deficit gently if we still have very few total items
  if (slice.length < Math.min(8, pageSize)) {
    const buckets = [allBb, allTk, allIg, allFb];
    const maxRem = Math.max(...buckets.map((b) => b.length), 0);
    for (let i = 0; i < maxRem && slice.length < Math.min(8, pageSize); i++) {
      for (const b of buckets) {
        if (i < b.length && slice.length < Math.min(8, pageSize)) pushUniquePage(b[i]);
      }
    }
  }

  const hasMore =
    allBb.length + allTk.length + allIg.length + allFb.length > 0 ||
    unseenBb.length + unseenTk.length + unseenIg.length + unseenFb.length > 0;

  const creators: SocialDiscoveryCreator[] = [];
  const seenCreators = new Set<string>();
  const mlCreators: SocialDiscoveryCreator[] = [];
  for (const u of allUsers) {
    if (u.deactivated || u.id === currentUserId) continue;
    if (seenCreators.has(u.id)) continue;
    seenCreators.add(u.id);
    mlCreators.push({
      id: u.id,
      displayName: u.displayName,
      username: u.username,
      avatar: u.avatar || '',
      source: 'motherland',
      bio: u.bio,
      followersCount: 0,
    });
  }

  // Also synthesize unique creators present in returned search/feed slice so every author is discoverable
  const scopedPoolCreators = new Map<string, SocialDiscoveryCreator>();
  for (const c of socialCreators) {
    if (sourceFilter && c.source !== sourceFilter) continue;
    const ck = `${c.source}:${(c.username || c.id).toLowerCase()}`;
    if (!seenCreators.has(c.id) && !scopedPoolCreators.has(ck)) {
      scopedPoolCreators.set(ck, c);
    }
  }
  for (const p of slice) {
    if (sourceFilter && p.source !== sourceFilter) continue;
    if (!p.author?.username && !p.author?.displayName) continue;
    const ck = `${p.source}:${(p.author.username || p.author.id).toLowerCase()}`;
    if (!scopedPoolCreators.has(ck)) {
      scopedPoolCreators.set(ck, {
        id: p.author.id,
        displayName: p.author.displayName,
        username: p.author.username || p.author.displayName,
        avatar: p.author.avatar || '',
        source: (p.source as SocialDiscoveryCreator['source']) || 'tiktok',
        isVerified: p.author.isVerified,
      });
    }
  }

  if (searchQ) {
    const scoreCreatorMatch = (c: SocialDiscoveryCreator): number => {
      const dn = (c.displayName || '').toLowerCase();
      const un = (c.username || '').toLowerCase();
      const bio = (c.bio || '').toLowerCase();
      const ck = `${c.source}:${(c.username || c.id).toLowerCase()}`;
      let score = liveSearchedCreatorKeys.has(ck) ? 40 : 0;
      if (dn === searchQ || un === searchQ) score += 200;
      else if (dn.startsWith(searchQ) || un.startsWith(searchQ)) score += 150;
      else if (dn.includes(searchQ) || un.includes(searchQ)) score += 110;
      else if (searchTokens.length > 0) {
        const hay = `${dn} ${un} ${bio}`;
        const hits = searchTokens.filter((t) => hay.includes(t)).length;
        if (hits === searchTokens.length) score += 80;
        else if (hits > 0) score += hits * 25;
      }
      if (score > 0 && c.isVerified) score += 10;
      return score;
    };

    const candidateCreators = sourceFilter
      ? Array.from(scopedPoolCreators.values())
      : [...Array.from(scopedPoolCreators.values()), ...mlCreators];
    const rankedCreators = candidateCreators
      .map((c) => ({ c, s: scoreCreatorMatch(c) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || (b.c.followersCount || 0) - (a.c.followersCount || 0))
      .map((x) => x.c);
    creators.push(...rankedCreators.slice(0, 24));
  } else {
    const socialOnly = rotateList(Array.from(scopedPoolCreators.values()), seedHash + page * 3);
    if (sourceFilter) {
      creators.push(...socialOnly.slice(0, 36));
    } else {
      const rotatedMlCreators = rotateList(mlCreators, seedHash + page);
      let mi = 0;
      let sci = 0;
      while (creators.length < 36 && (mi < rotatedMlCreators.length || sci < socialOnly.length)) {
        if (mi < rotatedMlCreators.length) creators.push(rotatedMlCreators[mi++]);
        for (let k = 0; k < 3 && sci < socialOnly.length && creators.length < 36; k++) {
          creators.push(socialOnly[sci++]);
        }
      }
    }
  }

  const fbNeedsEnrich = slice.some(
    (p) => p.source === 'facebook' && (p.stats?.likes || 0) === 0 && (p.stats?.comments || 0) === 0
  );
  if (fbNeedsEnrich) {
    await Promise.race([
      enrichFbPostsStatsFast(slice).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 2600)),
    ]);
  }

  const hydratedSlice = await Promise.all(
    slice.map((p) => db.hydratePostForUser(p, currentUserId))
  );

  res.json({
    posts: hydratedSlice,
    creators,
    page,
    hasMore,
    total: allBb.length + allTk.length + allIg.length + allFb.length,
  });
  prewarmSocialSliceHeads(hydratedSlice, 12);
}));

// Creator Profile & Full Video List (TikTok, Instagram, Facebook, RedNote, Bilibili, Douyin)
app.get('/api/social/creator', ah(async (req: Request, res: Response) => {
  const rawSource = String(req.query.source || 'tiktok').toLowerCase().trim();
  const source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin' =
    rawSource === 'instagram'
      ? 'instagram'
      : rawSource === 'facebook'
        ? 'facebook'
        : rawSource === 'rednote'
          ? 'rednote'
          : rawSource === 'bilibili'
            ? 'bilibili'
            : rawSource === 'douyin'
              ? 'douyin'
              : 'tiktok';
  const username = String(req.query.username || '').trim();
  const userId = String(req.query.userId || '').trim();
  const displayName = String(req.query.displayName || '').trim();
  const avatar = String(req.query.avatar || '').trim();
  const cursor = String(req.query.cursor || '').trim();

  if (!username && !userId && !displayName) {
    return res.status(400).json({ error: 'MISSING_CREATOR', message: 'Creator handle or ID is required.' });
  }

  const data = await fetchSocialCreatorProfileAndVideos({
    source,
    username,
    userId,
    displayName,
    avatar,
    cursor: cursor || undefined,
  });
  res.json(data);
  if (Array.isArray((data as any)?.videos)) {
    prewarmSocialSliceHeads((data as any).videos, 8);
  }
}));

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
  const crossExcludeIds = getCrossExcludeSetFromReq(req);
  const allForbiddenIds = new Set<string>([...excludeIds, ...crossExcludeIds]);

  const rawPosts = await db.getAllPosts();
  const profile = currentUserId ? await db.getRecommendationProfile(currentUserId) : null;
  const hiddenCreators = new Set<string>(profile?.hiddenCreators || []);
  const notInterestedIds = new Set<string>(profile?.notInterestedIds || []);

  const postSearchQ = String(req.query.q || '').trim().toLowerCase();
  const postSearchTokens = postSearchQ
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const matchesPostQuery = (p: Post) => {
    if (!postSearchQ) return true;
    const hay = `${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''} ${(p.hashtags || []).join(' ')}`.toLowerCase();
    if (hay.includes(postSearchQ)) return true;
    return postSearchTokens.length > 0 && postSearchTokens.every((t) => hay.includes(t));
  };

  if (feedType === 'saved') {
    if (!currentUserId) {
      return res.json({ posts: [], total: 0, page, hasMore: false, nextYtCursor: null });
    }
    const savedIds = await db.getUserSavedPostIds(currentUserId);
    const savedSet = new Set(savedIds);
    const visibleSaved: Post[] = [];
    const seenSavedIds = new Set<string>();
    for (const p of rawPosts) {
      if (
        savedSet.has(p.id) &&
        isServerMediaPostPlayable(p) &&
        matchesPostQuery(p) &&
        (await db.canViewerSeePost(currentUserId, p))
      ) {
        visibleSaved.push(p);
        seenSavedIds.add(p.id);
      }
    }
    for (const sid of savedIds) {
      if (seenSavedIds.has(sid)) continue;
      const socialPost = findSocialPostById(sid);
      if (socialPost && isServerMediaPostPlayable(socialPost) && matchesPostQuery(socialPost)) {
        visibleSaved.push(socialPost);
        seenSavedIds.add(sid);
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
        isServerMediaPostPlayable(p) &&
        !hiddenCreators.has(p.author.id) &&
        !notInterestedIds.has(p.id) &&
        !matchesIdSet(crossExcludeIds, p.id, p.externalId) &&
        !matchesIdSet(excludeIds, p.id, p.externalId) &&
        matchesPostQuery(p) &&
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
        isServerMediaPostPlayable(p) &&
        !hiddenCreators.has(p.author.id) &&
        !notInterestedIds.has(p.id) &&
        !matchesIdSet(crossExcludeIds, p.id, p.externalId) &&
        !matchesIdSet(excludeIds, p.id, p.externalId) &&
        !(p.mediaType === 'video' && (suppressedIds.has(p.id) || (p.externalId && suppressedIds.has(p.externalId))))
    );
    const mlBatchLimit = Math.max(1, Math.min(3, Math.floor(pageSize / 4)));
    const start = (page - 1) * mlBatchLimit;
    const mlSlice = await db.hydratePostsForUserBatch(scoredAll.slice(start, start + mlBatchLimit), currentUserId);
    const ytTarget = pageSize;
    const ytRes = await getUnifiedFeedYouTubePosts(
      page,
      ytTarget,
      suppressedIds,
      seed,
      allForbiddenIds,
      rawYtCursor,
      currentUserId,
      { feedMode: 'for_you', refreshGen, refreshMode, profile, userCountry: getUserCountryFromReq(req) }
    );

    const hydratedYt = (await db.hydratePostsForUserBatch(ytRes.posts, currentUserId)).filter(
      (p) => !matchesIdSet(allForbiddenIds, p.id, p.externalId)
    );
    const distributed = scoreAndDistributeFeedPosts([...mlSlice, ...hydratedYt], {
      mode: 'for_you',
      profile,
      friendIds,
      followedIds,
      excludeIds: allForbiddenIds,
      seed,
      refreshGen,
      limit: pageSize,
      page,
      viewerId: currentUserId,
      userCountry: getUserCountryFromReq(req),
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
        isServerMediaPostPlayable(p) &&
        !hiddenCreators.has(p.author.id) &&
        !notInterestedIds.has(p.id) &&
        !matchesIdSet(crossExcludeIds, p.id, p.externalId) &&
        !matchesIdSet(excludeIds, p.id, p.externalId) &&
        !(p.mediaType === 'video' && (suppressedIds.has(p.id) || (p.externalId && suppressedIds.has(p.externalId)))) &&
        (await db.canViewerSeePost(currentUserId, p))
      ) {
        visibleMotherland.push(p);
      }
    }
    visibleMotherland.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const mlBatchSize = Math.max(1, Math.min(3, Math.floor(pageSize / 4)));
    const mlStart = (page - 1) * mlBatchSize;
    const hydratedMotherland = await db.hydratePostsForUserBatch(
      visibleMotherland.slice(mlStart, mlStart + mlBatchSize),
      currentUserId
    );

    const ytTargetCount = pageSize;
    const ytRes = await getUnifiedFeedYouTubePosts(
      page,
      ytTargetCount,
      suppressedIds,
      seed,
      allForbiddenIds,
      rawYtCursor,
      currentUserId,
      { feedMode: 'all', refreshGen, refreshMode, profile, userCountry: getUserCountryFromReq(req) }
    );

    const hydratedYt = (await db.hydratePostsForUserBatch(ytRes.posts, currentUserId)).filter(
      (p) => !matchesIdSet(allForbiddenIds, p.id, p.externalId)
    );
    const unifiedPosts = scoreAndDistributeFeedPosts([...hydratedMotherland, ...hydratedYt], {
      mode: 'all',
      profile,
      friendIds,
      followedIds,
      excludeIds: allForbiddenIds,
      seed,
      refreshGen,
      limit: pageSize,
      page,
      viewerId: currentUserId,
      userCountry: getUserCountryFromReq(req),
    });

    const hasMoreMl = mlStart + hydratedMotherland.length < visibleMotherland.length;
    const hasMore = hasMoreMl || Boolean(ytRes.nextYtCursor);
    if (page === 1) {
      const topVideos = unifiedPosts
        .filter((p) => (p.source === 'youtube' && p.externalId) || (p.mediaType === 'video' && p.mediaUrl))
        .slice(0, 2)
        .map((p) => ({
          videoId: p.id,
          youtubeId: p.externalId,
          mediaUrl: p.source !== 'youtube' ? p.mediaUrl : undefined,
          title: p.content,
          creatorName: p.author?.displayName,
        }));
      prewarmFeedVideosBackground(topVideos);
    }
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
  if (result.isLiked) {
    const snap = req.body || {};
    void db.recordRecommendationSignal(user.id, {
      signalType: 'like',
      postId,
      creatorId: post?.author?.id || (snap.creatorId ? String(snap.creatorId) : undefined),
      creatorName: post?.author?.displayName || (snap.creatorName ? String(snap.creatorName) : undefined),
      categoryId: post?.categoryId,
      subcategory: post?.subcategory,
      title: post?.content || (snap.title ? String(snap.title).slice(0, 300) : undefined),
      tags: post?.hashtags,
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
const handleGetPostComments = ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const rawId = req.params.id ?? req.query.postId;
  const postId = String(rawId || '').trim();
  if (!postId) {
    return res.json({ comments: [] });
  }
  const post = await db.findPostById(postId);
  if (post && !(await db.canViewerSeePost(currentUserId, post))) {
    return res.status(403).json({ error: 'Not authorized to view comments on this post' });
  }
  const list = await db.getComments(postId, currentUserId);
  res.json({ comments: list });
});

app.get('/api/post-comments', handleGetPostComments);
app.get('/api/posts/:id/comments', handleGetPostComments);

const handleCreatePostComment = ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { postId: bodyPostId, text, parentId, creatorId, creatorName, title } = req.body || {};
  if (!text || !String(text).trim()) {
    return res.status(400).json({ error: 'Comment text cannot be empty' });
  }

  const postId = String(req.params.id ?? bodyPostId ?? req.query.postId ?? '').trim();
  if (!postId) {
    return res.status(400).json({ error: 'Invalid post ID' });
  }
  const post = await db.findPostById(postId);
  if (!post && postId.startsWith('post_')) {
    return res.status(404).json({ error: 'Post not found' });
  }
  if (post && !(await db.canViewerSeePost(user.id, post))) {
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
    text: String(text).trim().slice(0, 2000),
    createdAt: new Date().toISOString(),
    likesCount: 0,
    isLiked: false,
  };

  await db.addComment(postId, newComment);
  void db.recordRecommendationSignal(user.id, {
    signalType: 'comment',
    postId,
    creatorId: post?.author?.id || (creatorId ? String(creatorId) : undefined),
    creatorName: post?.author?.displayName || (creatorName ? String(creatorName) : undefined),
    categoryId: post?.categoryId,
    subcategory: post?.subcategory,
    title: post?.content || (title ? String(title).slice(0, 300) : String(text).trim().slice(0, 200)),
    tags: post?.hashtags,
  }).catch(() => {});

  if (post && post.author.id !== user.id) {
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
      body: `${user.displayName} commented: "${String(text).trim().slice(0, 60)}"`,
      targetId: postId,
      targetType: 'post' as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    await db.addNotification(notif);
    sendWsToUser(post.author.id, 'notification:new', notif);
  }

  res.status(201).json({ comment: newComment, totalComments: (await db.getComments(postId, user.id)).length });
});

app.post('/api/post-comments', handleCreatePostComment);
app.post('/api/posts/:id/comments', handleCreatePostComment);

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

// Share Post to Feed (supports both native MOTHERLAND posts and external TikTok/Instagram/YouTube items)
app.post('/api/posts/:id/share', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const postId = String(req.params.id || '').trim();
  const { caption, postSnapshot } = req.body || {};

  const nativeOriginal = await db.findPostById(postId);
  if (nativeOriginal && !(await db.canViewerSeePost(user.id, nativeOriginal))) {
    return res.status(403).json({ error: 'Not authorized to share this post' });
  }

  const resolvedSourcePost: Post | undefined =
    nativeOriginal ||
    findSocialPostById(postId) ||
    (postSnapshot && typeof postSnapshot === 'object'
      ? ({
          id: String(postSnapshot.id || postId),
          source: (postSnapshot.source || 'youtube') as PlatformSource,
          externalId: postSnapshot.externalId ? String(postSnapshot.externalId) : undefined,
          author: {
            id: String(postSnapshot.author?.id || postId),
            displayName: String(postSnapshot.author?.displayName || 'Creator'),
            username: String(postSnapshot.author?.username || 'creator'),
            avatar: String(postSnapshot.author?.avatar || ''),
            isVerified: Boolean(postSnapshot.author?.isVerified),
          },
          content: String(postSnapshot.content || ''),
          mediaType: (postSnapshot.mediaType === 'video' || postSnapshot.mediaType === 'image'
            ? postSnapshot.mediaType
            : 'none') as Post['mediaType'],
          mediaUrl: postSnapshot.mediaUrl ? String(postSnapshot.mediaUrl) : undefined,
          images: Array.isArray(postSnapshot.images) ? postSnapshot.images.map(String) : undefined,
          thumbnailUrl: postSnapshot.thumbnailUrl ? String(postSnapshot.thumbnailUrl) : undefined,
          createdAt: String(postSnapshot.createdAt || new Date().toISOString()),
          hashtags: [],
          audience: 'public',
          stats: { likes: 0, comments: 0, shares: 0, views: 0 },
        } as Post)
      : undefined);

  if (!resolvedSourcePost) {
    return res.json({ success: true, shares: 1 });
  }

  const sharesCount = nativeOriginal ? await db.incrementPostShare(postId) : (resolvedSourcePost.stats?.shares || 0) + 1;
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
      id: resolvedSourcePost.id,
      source: resolvedSourcePost.source,
      externalId: resolvedSourcePost.externalId,
      author: resolvedSourcePost.author,
      content: resolvedSourcePost.content,
      mediaType: resolvedSourcePost.mediaType,
      mediaUrl: resolvedSourcePost.mediaUrl,
      images: resolvedSourcePost.images,
      thumbnailUrl: resolvedSourcePost.thumbnailUrl,
      createdAt: resolvedSourcePost.createdAt,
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
  void db.recordRecommendationSignal(user.id, {
    signalType: 'share',
    postId,
    creatorId: resolvedSourcePost.author?.id,
    creatorName: resolvedSourcePost.author?.displayName,
    title: resolvedSourcePost.content,
  }).catch(() => {});

  if (nativeOriginal && nativeOriginal.author.id !== user.id) {
    const notif = {
      id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      recipientId: nativeOriginal.author.id,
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
    sendWsToUser(nativeOriginal.author.id, 'notification:new', notif);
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

// Stories System (Real MOTHERLAND User Stories when posted + Active Instagram, TikTok, Facebook Stories)
app.get('/api/stories', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const userCountry = getUserCountryFromReq(req);
  const [rawStories, socialDiscovery] = await Promise.all([
    db.getActiveStories(),
    fetchMixedSocialDiscoveryFeed(userCountry).catch(() => ({ posts: [] as Post[], creators: [] })),
  ]);

  const activeStories: Story[] = [];
  for (const s of rawStories) {
    if (!isServerMediaPostPlayable(s)) continue;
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

  // Append active stories from Instagram, TikTok, and Facebook creators (interleaved evenly)
  const socialPosts = socialDiscovery.posts || [];
  const pickStoriesForPlatform = (src: 'instagram' | 'tiktok' | 'facebook', limit = 6): Story[] => {
    const out: Story[] = [];
    const seenAuthors = new Set<string>();
    const nowMs = Date.now();
    for (const p of socialPosts) {
      if (p.source !== src || !p.mediaUrl || !isServerMediaPostPlayable(p)) continue;
      const authorKey = String(p.author?.username || p.author?.id || p.id).toLowerCase();
      if (seenAuthors.has(authorKey)) continue;
      seenAuthors.add(authorKey);
      const handle = String(p.author?.username || '').replace(/^@+/, '');
      const profileUrl =
        src === 'tiktok' && handle
          ? `https://www.tiktok.com/@${handle}`
          : src === 'instagram' && handle
            ? `https://www.instagram.com/${handle}/`
            : src === 'facebook' && handle
              ? `https://www.facebook.com/${handle}`
              : undefined;
      out.push({
        id: `story_ext_${p.id}`,
        userId: p.author?.id || `${src}_${p.id}`,
        userDisplayName: p.author?.displayName || p.author?.username || 'Creator',
        userUsername: handle || p.author?.username || 'creator',
        userAvatar: p.author?.avatar || p.thumbnailUrl || '',
        isUserVerified: Boolean(p.author?.isVerified),
        source: src,
        mediaUrl: p.mediaUrl,
        thumbnailUrl: p.thumbnailUrl || '',
        originalUrl: p.originalUrl,
        profileUrl,
        mediaType: 'video',
        caption: p.content || '',
        createdAt: p.createdAt || new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + 24 * 60 * 60 * 1000).toISOString(),
        viewersCount: Number(p.stats?.views || p.stats?.likes || 0),
        isViewed: false,
        isOwn: false,
      });
      if (out.length >= limit) break;
    }
    return out;
  };

  const igStories = pickStoriesForPlatform('instagram', 6);
  const tkStories = pickStoriesForPlatform('tiktok', 6);
  const fbStories = pickStoriesForPlatform('facebook', 6);
  const maxS = Math.max(igStories.length, tkStories.length, fbStories.length);
  for (let i = 0; i < maxS; i++) {
    if (i < igStories.length) activeStories.push(igStories[i]);
    if (i < tkStories.length) activeStories.push(tkStories[i]);
    if (i < fbStories.length) activeStories.push(fbStories[i]);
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
  if (String(req.params.id || '').startsWith('story_ext_')) {
    return res.json({ success: true });
  }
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
        isServerMediaPostPlayable(s) &&
        (s.durationSeconds === undefined || (s.durationSeconds > 0 && s.durationSeconds <= 180))
    );
  const suppressed = includeWatched ? new Set<string>() : await getSuppressedSetFromReq(req);
  const seed = getSeedFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);
  const crossExcludeIds = getCrossExcludeSetFromReq(req);
  const strictExclude = req.query.strictExclude !== '0';

  const currentUserId = (req as any).userId as string | undefined;
  const filteredLocal = prioritizeFreshItems(
    allLocal.filter(
      (s) =>
        !suppressed.has(s.id) &&
        !(s.youtubeId && suppressed.has(s.youtubeId)) &&
        !matchesIdSet(crossExcludeIds, s.id, s.youtubeId) &&
        (!strictExclude || !matchesIdSet(excludeIds, s.id, s.youtubeId))
    ),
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
    true,
    getUserCountryFromReq(req)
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
      countryCode:
        String(
          item?._originRegion ||
            inferCountryFromAudioLanguage(
              item?.snippet?.defaultAudioLanguage || item?.snippet?.defaultLanguage
            ) ||
            ''
        )
          .trim()
          .toUpperCase() || undefined,
    };
  };

  const shortsCountryReq = getUserCountryFromReq(req);
  const shortsQuotaProf = getCountryFeedQuotaProfile(shortsCountryReq);
  const minOwnShortsNeeded = Math.ceil(pageSize * shortsQuotaProf.ownShare);
  const countOwnShorts = () =>
    ytShorts.filter(
      (s) =>
        classifyFeedItemCountryBucket({
          selectedCountry: shortsCountryReq,
          itemCountryCode: s.countryCode,
          text: `${s.title || ''} ${s.caption || ''} ${s.creator?.name || ''}`,
          source: 'youtube',
        }) === 'own'
    ).length;

  while ((ytShorts.length < targetShortsPool || countOwnShorts() < minOwnShortsNeeded) && attempts < maxAttempts) {
    attempts++;
    const prevCount = ytShorts.length;

    if (cursor.mode === 'api_search' && cursor.qIdx < shortsQueryPool.length && Date.now() >= ytSearchQuotaBackoffUntil) {
      try {
        const searchData = await fetchFromYouTubeApi('search', {
          part: 'snippet',
          type: 'video',
          q: shortsQueryPool[cursor.qIdx],
          videoDuration: 'short',
          maxResults: '25',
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
            part: 'snippet,contentDetails,statistics,status',
            id: ytIds.slice(0, 25).join(','),
          });
          const userCountry = shortsCountryReq;
          const inferredReg = inferOriginRegionForSearchQuery(shortsQueryPool[cursor.qIdx], userCountry);
          const channelMetaMap = await fetchChannelMetaMap(
            (statsData.items || []).map((item: any) => item.snippet?.channelId || '').filter(Boolean)
          );
          for (const rawItem of statsData.items || []) {
            const item = inferredReg ? { ...rawItem, _originRegion: inferredReg } : rawItem;
            if (seenYtIds.has(item.id) || suppressed.has(item.id)) continue;
            if (matchesIdSet(crossExcludeIds, item.id)) continue;
            if (!isServerYouTubeRawPlayable(item, userCountry)) continue;
            const dur = parseIsoDurationToSeconds(item.contentDetails?.duration);
            if (!Number.isFinite(dur) || dur <= 0 || dur > 180) continue;
            const mappedShort = mapRawShort(item, dur, channelMetaMap);
            if (matchesIdSet(excludeIds, item.id)) {
              if (!strictExclude && !deferredYtIds.has(item.id)) {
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
          ytSearchQuotaBackoffUntil = Date.now() + 10 * 60 * 1000;
          exhaustedReason = 'YouTube search quota reached; loading trending short clips.';
        }
        nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
      }
    } else if (cursor.mode === 'api_popular' || (cursor.mode === 'api_search' && Date.now() < ytSearchQuotaBackoffUntil)) {
      const rIdx = Math.max(0, Number(cursor.rIdx) || 0);
      const userCountry = shortsCountryReq;
      const waterfall = getCountryPriorityOrder(userCountry);
      const secondaryHub = waterfall[1 + (rIdx % Math.max(1, waterfall.length - 1))] || 'IN';
      const shortPopCats = ['0', '23', '24', '10', '17', '20', '22', '1'];
      const catOffset = (rIdx * 3) % shortPopCats.length;
      const batchSpecs =
        shortsQuotaProf.ownShare >= 0.70
          ? [
              { reg: userCountry, cat: shortPopCats[catOffset], maxRes: '50' },
              { reg: userCountry, cat: shortPopCats[(catOffset + 1) % shortPopCats.length], maxRes: '50' },
              { reg: userCountry, cat: shortPopCats[(catOffset + 2) % shortPopCats.length], maxRes: '50' },
              { reg: secondaryHub, cat: '0', maxRes: '25' },
            ]
          : [
              { reg: userCountry, cat: shortPopCats[catOffset], maxRes: '50' },
              { reg: userCountry, cat: shortPopCats[(catOffset + 1) % shortPopCats.length], maxRes: '50' },
              { reg: waterfall[1] || 'IN', cat: '0', maxRes: '25' },
              { reg: waterfall[2] || 'BD', cat: '0', maxRes: '25' },
            ];
      try {
        const popSettled = await Promise.allSettled(
          batchSpecs.map((spec, idx) =>
            fetchFromYouTubeApi('videos', {
              part: 'snippet,contentDetails,statistics,status',
              chart: 'mostPopular',
              ...(spec.cat !== '0' ? { videoCategoryId: spec.cat } : {}),
              maxResults: spec.maxRes,
              regionCode: getYouTubePopularRegionCode(spec.reg),
              ...(idx === 0 && cursor.pageToken ? { pageToken: cursor.pageToken } : {}),
            })
          )
        );
        const lists: any[][] = [];
        popSettled.forEach((r, idx) => {
          if (r.status === 'fulfilled') {
            const reg = batchSpecs[idx]?.reg || userCountry;
            lists.push((r.value?.items || []).map((raw: any) => ({ ...raw, _originRegion: reg })));
          }
        });
        const rawCombined: any[] = [];
        const maxL = lists.reduce((m, l) => Math.max(m, l.length), 0);
        for (let li = 0; li < maxL; li++) {
          for (const l of lists) {
            if (li < l.length) rawCombined.push(l[li]);
          }
        }
        const channelMetaMap = await fetchChannelMetaMap(
          rawCombined.map((item: any) => item.snippet?.channelId || '').filter(Boolean)
        );
        for (const item of rawCombined) {
          if (seenYtIds.has(item.id) || suppressed.has(item.id)) continue;
          if (matchesIdSet(crossExcludeIds, item.id)) continue;
          if (!isServerYouTubeRawPlayable(item, userCountry)) continue;
          const dur = parseIsoDurationToSeconds(item.contentDetails?.duration);
          if (!Number.isFinite(dur) || dur <= 0 || dur > 180) continue;
          const mappedShort = mapRawShort(item, dur, channelMetaMap);
          if (matchesIdSet(excludeIds, item.id)) {
            if (!strictExclude && !deferredYtIds.has(item.id)) {
              deferredYtIds.add(item.id);
              deferredYtShorts.push(mappedShort);
            }
            continue;
          }
          seenYtIds.add(item.id);
          ytShorts.push(mappedShort);
        }
        if (rIdx + 1 < 4) {
          nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: rIdx + 1, pageToken: '', offset: 0 };
        } else {
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
        }
      } catch (popErr: any) {
        if (popErr?.reason === 'quotaExceeded' || popErr?.reason === 'dailyLimitExceeded' || popErr?.status === 403) {
          quotaExceeded = true;
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
        } else if (rIdx + 1 < 4) {
          nextCursor = { mode: 'api_popular', qIdx: 0, rIdx: rIdx + 1, pageToken: '', offset: 0 };
        } else {
          nextCursor = { mode: 'catalog', qIdx: 0, rIdx: 0, pageToken: '', offset: 0 };
        }
      }
    } else {
      const baseCatalog = Array.from(new Set(REAL_YOUTUBE_CATALOG.shorts)).filter(
        (vid) => !suppressed.has(vid) && !seenYtIds.has(vid) && !matchesIdSet(crossExcludeIds, vid)
      );
      const freshCatalog = seededShuffle(baseCatalog.filter((vid) => !matchesIdSet(excludeIds, vid)), `${seed}_yt_shorts`);
      const excludedCatalog = strictExclude ? [] : seededShuffle(baseCatalog.filter((vid) => excludeIds.has(vid)), `${seed}_yt_shorts_fb`);
      const fallbackPool = [...freshCatalog, ...excludedCatalog];
      const sliceIds = fallbackPool.slice(cursor.offset, cursor.offset + pageSize);
      if (sliceIds.length > 0) {
        try {
          const statsData = await fetchFromYouTubeApi('videos', {
            part: 'snippet,contentDetails,statistics,status',
            id: sliceIds.join(','),
          });
          const userCountry = getUserCountryFromReq(req);
          const channelMetaMap = await fetchChannelMetaMap(
            (statsData.items || []).map((item: any) => item.snippet?.channelId || '').filter(Boolean)
          );
          for (const item of statsData.items || []) {
            if (seenYtIds.has(item.id) || suppressed.has(item.id)) continue;
            if (matchesIdSet(crossExcludeIds, item.id)) continue;
            if (!isServerYouTubeRawPlayable(item, userCountry)) continue;
            const dur = parseIsoDurationToSeconds(item.contentDetails?.duration);
            if (!Number.isFinite(dur) || dur <= 0 || dur > 180) continue;
            const mappedShort = mapRawShort(item, dur, channelMetaMap);
            if (matchesIdSet(excludeIds, item.id)) {
              if (!strictExclude && !deferredYtIds.has(item.id)) {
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

  // Graceful top-up only when strictExclude is off (NEVER repeat exited/consumed Shorts!)
  if (!strictExclude && localSlice.length + ytShorts.length < pageSize && deferredYtShorts.length > 0 && (!rawToken || page === 1 || localSlice.length + ytShorts.length === 0)) {
    for (const s of deferredYtShorts) {
      if (localSlice.length + ytShorts.length >= pageSize) break;
      if (suppressed.has(s.id) || (s.youtubeId && suppressed.has(s.youtubeId))) continue;
      if (matchesIdSet(crossExcludeIds, s.id, s.youtubeId)) continue;
      if (!seenYtIds.has(s.id)) {
        seenYtIds.add(s.id);
        ytShorts.push(s);
      }
    }
  }

  const shortsCountry = getUserCountryFromReq(req);
  const scoredYtShorts = ytShorts
    .map((s, idx) => {
      const cls = classifyVideoContent({
        title: s.title,
        description: s.caption,
        channelTitle: s.creator?.name,
      });
      const hubScore = computeCountryAndHubScore({
        selectedCountry: shortsCountry,
        itemCountryCode: s.countryCode,
        language: cls.language,
        text: `${s.title || ''} ${s.caption || ''} ${s.creator?.name || ''}`,
        source: 'youtube',
        scale: 'standard',
      });
      return {
        s,
        cls,
        hubScore,
        idx,
        totalScore: hubScore * 1.5 + Math.max(1, 50 - idx) * 0.35,
      };
    })
    .sort((a, b) => (b.totalScore !== a.totalScore ? b.totalScore - a.totalScore : a.idx - b.idx));

  const distributedYtShorts = distributeFeedByCountryRule(
    scoredYtShorts.map(({ s, cls, totalScore }) => ({
      item: s,
      id: s.id,
      categoryId: s.categoryId || cls.categoryId || 'entertainment_comedy',
      creatorId: s.creator?.id || '',
      score: totalScore,
      countryCode: s.countryCode,
      language: cls.language,
      text: `${s.title || ''} ${s.caption || ''} ${s.creator?.name || ''}`,
      source: 'youtube',
    })),
    {
      selectedCountry: shortsCountry,
      limit: Math.max(0, pageSize - localSlice.length),
      page,
      minCreatorGap: 2,
    }
  );

  const seen = new Set(localSlice.map((s) => s.youtubeId || s.id));
  const merged = [...localSlice, ...distributedYtShorts.filter((s) => !seen.has(s.id))];
  const nextPageToken = nextCursor ? encodeFeedCursor(nextCursor) : null;
  const hasMore = localStart + localSlice.length < filteredLocal.length || Boolean(nextPageToken);
  if (page === 1) {
    prewarmFeedVideosBackground(
      merged.slice(0, 2).map((s) => ({
        videoId: s.id,
        youtubeId: s.youtubeId,
        mediaUrl: s.source !== 'youtube' ? s.videoUrl : undefined,
        title: s.title,
        creatorName: s.creator?.name,
      }))
    );
  }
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
  const all = (await db.getLongVideos()).filter(
    (v) =>
      isServerMediaPostPlayable(v) &&
      (Boolean(v.isLive) || parseServerDurationSeconds(v.duration) > 120)
  );
  const suppressed = await getSuppressedSetFromReq(req);
  const seed = getSeedFromReq(req);
  const excludeIds = getExcludeSetFromReq(req);
  const crossExcludeIds = getCrossExcludeSetFromReq(req);
  const visible = all.filter((v) => {
    if (req.query.includeWatched !== '1' && suppressed.size > 0) {
      if (suppressed.has(v.id) || (v.youtubeId && suppressed.has(v.youtubeId))) return false;
    }
    if (matchesIdSet(crossExcludeIds, v.id, v.youtubeId)) return false;
    return true;
  });
  res.json({
    videos: prioritizeFreshItems(visible, excludeIds, `${seed}_long`),
  });
}));

// Report Broken/Unplayable Video from Client Player & Quarantine Immediately
app.post('/api/videos/report-broken', ah(async (req: Request, res: Response) => {
  const rawId = String(req.body?.id || '').trim();
  const rawYt = String(req.body?.youtubeId || '').trim();
  const rawExt = String(req.body?.externalId || '').trim();
  const rawUrl = String(req.body?.mediaUrl || '').trim();

  if (rawId) rememberServerBrokenId(rawId);
  if (rawYt) rememberServerBrokenId(rawYt);
  if (rawExt) rememberServerBrokenId(rawExt);
  if (rawUrl) {
    rememberServerBrokenId(rawUrl);
    purgeDeadMediaUrlFromSocialCaches(rawUrl);
  }
  if (rawExt) purgeDeadMediaUrlFromSocialCaches(rawExt);
  if (rawId) purgeDeadMediaUrlFromSocialCaches(rawId);

  unifiedSearchCache.clear();
  res.json({ success: true });
}));

// Real MP4 Offline Pack Catalog (40 / 80 / 180 / 240 / 400 / 500 playable videos with zero fake stubs)
app.get('/api/offline/pack-catalog', ah(async (req: Request, res: Response) => {
  const count = Math.min(500, Math.max(10, parseInt(String(req.query.count || '40'), 10) || 40));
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
  const [nativeVideos, nativeShorts, nativePosts] = await Promise.all([
    db.getLongVideos(),
    db.getShortVideos(),
    db.getAllPosts(),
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
          part: 'snippet,contentDetails,statistics,status',
          id: videoIds.join(','),
        });
        youtubeItems = (statsData?.items || [])
          .filter((item: any) => isServerYouTubeRawPlayable(item, getUserCountryFromReq(req)))
          .map(mapYouTubeVideoDetailsToItem);
      }
    } catch {
      const rich = await searchYouTubeWebRich(q, 1, 10).catch(() => ({ items: [] }));
      youtubeItems = rich.items || [];
    }
    if (youtubeItems.length === 0) {
      const rich = await searchYouTubeWebRich(q, 1, 10).catch(() => ({ items: [] }));
      youtubeItems = rich.items || [];
    }
  }

  const result = await searchHelperBdCatalog({
    query: q,
    nativeVideos,
    nativeShorts,
    nativePosts,
    youtubeItems,
  });
  res.json(result);
}));

app.post('/api/helper-bd/resolve', ah(async (req: Request, res: Response) => {
  const targetUrl = String(req.body?.url || req.query?.url || '').trim();
  if (!targetUrl) {
    return res.status(400).json({ error: 'MISSING_URL', message: 'Please provide a valid video URL.' });
  }
  const [longVideos, shortVideos, posts] = await Promise.all([
    db.getLongVideos(),
    db.getShortVideos(),
    db.getAllPosts(),
  ]);
  const resolved = await resolveSocialMediaVideo(targetUrl, {
    longVideos,
    shortVideos,
    posts,
  });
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

app.get('/api/helper-bd/image', ah(async (req: Request, res: Response) => {
  await proxyHelperBdImage(req, res);
}));

app.get('/api/helper-bd/resolve-stream', ah(async (req: Request, res: Response) => {
  await streamResolvedSocialVideo(req, res);
}));

app.get('/api/helper-bd/local-download', ah(async (req: Request, res: Response) => {
  const rawPath = String(req.query.path || '').trim();
  const requestedName = String(req.query.filename || 'motherland_video.mp4').replace(/["\r\n/\\]+/g, '_');
  if (!rawPath) {
    return res.status(400).json({ error: 'MISSING_PATH', message: 'Media path is required.' });
  }

  if (rawPath.startsWith('/uploads/')) {
    const filename = path.basename(rawPath.split('?')[0]);
    const localPath = resolveUploadedMediaPath(UPLOADS_DIR, filename);
    if (!localPath || !fs.existsSync(localPath)) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Local video file was not found.' });
    }
    const stat = fs.statSync(localPath);
    res.setHeader('Content-Type', inferMimeFromFilename(filename) || 'video/mp4');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', `attachment; filename="${requestedName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(localPath).pipe(res);
    return;
  }

  if (rawPath.startsWith('/api/media/')) {
    const keyPart = decodeURIComponent(rawPath.slice('/api/media/'.length).split('?')[0]);
    const filename = path.basename(keyPart);
    const viewer = getReqUser(req);
    const asset = (await db.getMediaAsset(keyPart)) || (keyPart !== filename ? await db.getMediaAsset(filename) : undefined);
    if (asset) {
      const access = await db.canUserAccessMediaAsset(asset, viewer?.id, viewer?.role);
      if (!access.allowed) {
        return res.status(access.statusCode).json({ error: access.reason || 'Forbidden' });
      }
    }
    const localPath = resolveUploadedMediaPath(UPLOADS_DIR, filename);
    if (localPath && fs.existsSync(localPath)) {
      const stat = fs.statSync(localPath);
      res.setHeader('Content-Type', asset?.mimeType || inferMimeFromFilename(filename) || 'video/mp4');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Content-Disposition', `attachment; filename="${requestedName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      fs.createReadStream(localPath).pipe(res);
      return;
    }
    if (isS3Configured()) {
      try {
        const s3Res = await getObjectStreamFromS3({
          key: asset?.storageKey || keyPart,
          bucketOverride: asset?.bucket,
        });
        if (s3Res?.stream) {
          res.setHeader('Content-Type', asset?.mimeType || s3Res.contentType || inferMimeFromFilename(filename) || 'video/mp4');
          if (s3Res.contentLength !== undefined) res.setHeader('Content-Length', String(s3Res.contentLength));
          res.setHeader('Content-Disposition', `attachment; filename="${requestedName}"`);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.on('close', () => {
            if (!res.writableEnded) s3Res.stream.destroy();
          });
          s3Res.stream.pipe(res);
          return;
        }
      } catch {
        // Fall through to not found / invalid path
      }
    }
  }

  return res.status(400).json({ error: 'INVALID_LOCAL_PATH', message: 'Only MOTHERLAND hosted media paths are allowed.' });
}));

app.get('/api/helper-bd/mux-download', ah(async (req: Request, res: Response) => {
  const videoUrl = String(req.query.v || '').trim();
  const audioUrl = String(req.query.a || '').trim();
  const requestedName = String(req.query.filename || 'helper_bd_video.mp4').replace(/["\r\n/\\]+/g, '_');

  if (!isSafeExternalMediaUrl(videoUrl) || !isSafeExternalMediaUrl(audioUrl)) {
    return res.status(400).json({
      error: 'INVALID_MUX_URLS',
      message: 'Valid public http/https video and audio URLs are required for audio-muxed download.',
    });
  }

  const MAX_MUX_BYTES = 140 * 1024 * 1024;
  const uid = crypto.randomBytes(6).toString('hex');
  const tmpDir = os.tmpdir();
  const vTmp = path.join(tmpDir, `hbd_v_${uid}.bin`);
  const aTmp = path.join(tmpDir, `hbd_a_${uid}.bin`);
  const outTmp = path.join(tmpDir, `hbd_out_${uid}.mp4`);

  const abortCtrl = new AbortController();
  const onReqClose = () => abortCtrl.abort();
  req.on('close', onReqClose);

  const cleanupFiles = () => {
    for (const f of [vTmp, aTmp, outTmp]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore temp cleanup error
      }
    }
  };

  const fetchStreamToFile = async (targetUrl: string, destPath: string) => {
    const hdrs: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      Accept: '*/*',
    };
    if (targetUrl.includes('tiktok')) hdrs.Referer = 'https://www.tiktok.com/';
    else if (targetUrl.includes('fbcdn') || targetUrl.includes('facebook')) hdrs.Referer = 'https://www.facebook.com/';
    else if (targetUrl.includes('instagram') || targetUrl.includes('cdninstagram')) hdrs.Referer = 'https://www.instagram.com/';

    const r = await fetch(targetUrl, {
      headers: hdrs,
      redirect: 'follow',
      signal: AbortSignal.any([abortCtrl.signal, AbortSignal.timeout(45000)]),
    });
    if (!r.ok || !r.body) {
      throw new Error(`Upstream media fetch failed (${r.status})`);
    }
    const ws = fs.createWriteStream(destPath);
    let received = 0;
    const reader = r.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          if (received > MAX_MUX_BYTES) {
            throw new Error('Media stream exceeds maximum size limit for server muxing.');
          }
          if (!ws.write(Buffer.from(value))) {
            await new Promise<void>((resolve, reject) => {
              ws.once('drain', resolve);
              ws.once('error', reject);
            });
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        ws.end(resolve);
        ws.once('error', reject);
      });
    } catch (err) {
      ws.destroy();
      throw err;
    }
  };

  try {
    await Promise.all([fetchStreamToFile(videoUrl, vTmp), fetchStreamToFile(audioUrl, aTmp)]);

    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-loglevel',
          'error',
          '-i',
          vTmp,
          '-i',
          aTmp,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-shortest',
          '-movflags',
          '+faststart',
          outTmp,
        ],
        { timeout: 90000 }
      );
    } catch {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-loglevel',
          'error',
          '-i',
          vTmp,
          '-i',
          aTmp,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-shortest',
          '-movflags',
          '+faststart',
          outTmp,
        ],
        { timeout: 120000 }
      );
    }

    if (!fs.existsSync(outTmp)) {
      throw new Error('Muxed MP4 output was not generated.');
    }

    const stat = fs.statSync(outTmp);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', `attachment; filename="${requestedName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    await new Promise<void>((resolve) => {
      const rs = fs.createReadStream(outTmp);
      rs.on('end', resolve);
      rs.on('error', () => resolve());
      res.on('close', () => {
        rs.destroy();
        resolve();
      });
      rs.pipe(res);
    });
  } catch (err: any) {
    if (!res.headersSent && !abortCtrl.signal.aborted) {
      res.status(502).json({
        error: 'MUX_DOWNLOAD_FAILED',
        message: err?.message || 'Unable to merge audio and video stream right now.',
      });
    }
  } finally {
    req.off('close', onReqClose);
    cleanupFiles();
  }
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

  // 3b. Check cached TikTok / Instagram / Social videos & posts
  const matchedSocial = findSocialPostById(rawId);
  if (matchedSocial) {
    const hydratedSocial = await db.hydratePostForUser(matchedSocial, currentUserId);
    if (preferredType === 'post') {
      return res.json({ found: true, kind: 'post', post: hydratedSocial });
    }
    const durParts = String(matchedSocial.videoDuration || '0:24').split(':');
    const durSec = durParts.length === 2 ? Number(durParts[0]) * 60 + Number(durParts[1]) : Number(durParts[0]) || 24;
    const isShortKind = preferredType === 'short' || (preferredType !== 'long' && preferredType !== 'video');
    const shortObj: ShortVideo = {
      id: matchedSocial.id,
      source: matchedSocial.source,
      videoUrl: matchedSocial.mediaUrl || '',
      thumbnailUrl: matchedSocial.thumbnailUrl || '',
      title: matchedSocial.content || `${matchedSocial.author.displayName} Video`,
      caption: matchedSocial.content || '',
      hashtags: matchedSocial.hashtags || [],
      durationSeconds: Math.max(5, durSec),
      aspectRatio: matchedSocial.mediaAspectRatio === '16:9' ? '16:9' : '9:16',
      creator: {
        id: matchedSocial.author.id,
        name: matchedSocial.author.displayName,
        username: matchedSocial.author.username,
        avatar: matchedSocial.author.avatar,
        isVerified: matchedSocial.author.isVerified,
      },
      stats: {
        likes: hydratedSocial.stats.likes || 0,
        comments: hydratedSocial.stats.comments || 0,
        shares: hydratedSocial.stats.shares || 0,
        views: hydratedSocial.stats.views || 0,
      },
      createdAt: matchedSocial.createdAt,
    };
    const longObj: LongVideo = {
      id: matchedSocial.id,
      source: matchedSocial.source,
      videoUrl: matchedSocial.mediaUrl || '',
      thumbnailUrl: matchedSocial.thumbnailUrl || '',
      title: matchedSocial.content || `${matchedSocial.author.displayName} Video`,
      description: matchedSocial.content || '',
      duration: matchedSocial.videoDuration || '0:24',
      channel: {
        id: matchedSocial.author.id,
        title: matchedSocial.author.displayName,
        avatar: matchedSocial.author.avatar,
        isVerified: matchedSocial.author.isVerified,
      },
      stats: {
        views: hydratedSocial.stats.views || 0,
        likes: hydratedSocial.stats.likes || 0,
        comments: hydratedSocial.stats.comments || 0,
      },
      publishedAt: matchedSocial.createdAt,
    };
    return res.json({
      found: true,
      kind: isShortKind ? 'short' : 'long',
      short: isShortKind ? shortObj : undefined,
      video: longObj,
      post: hydratedSocial,
    });
  }

  // 4. Resolve real metadata via YouTube Data API v3 for YouTube video/short links
  const isValidYtId = /^[a-zA-Z0-9_-]{11}$/.test(candidateYtId);
  if (isValidYtId) {
    try {
      const data = await fetchFromYouTubeApi('videos', {
        part: 'snippet,contentDetails,statistics,status',
        id: candidateYtId,
      });
      const item = data?.items?.[0];
      if (item && isServerYouTubeRawPlayable(item, getUserCountryFromReq(req))) {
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

app.get('/api/videos/interactions', ah(async (req: Request, res: Response) => {
  const currentUserId = (req as any).userId as string | undefined;
  const rawIds = String(req.query.ids || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 80);
  const state = await db.getBatchInteractionState(rawIds, currentUserId);
  const likedSet = new Set(state.likedIds || []);
  const savedSet = new Set(state.savedIds || []);
  const interactions: Record<string, { liked: boolean; likes: number; saved: boolean; comments: number }> = {};
  for (const id of rawIds) {
    interactions[id] = {
      liked: likedSet.has(id),
      likes: Number(state.likeCounts?.[id] ?? 0),
      saved: savedSet.has(id),
      comments: Number(state.commentCounts?.[id] ?? 0),
    };
  }
  res.json({ ...state, interactions });
}));

app.get('/api/saved', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const savedIds = await db.getUserSavedPostIds(user.id);
  const savedPostIdSet = new Set(savedIds);
  const allPosts = await db.getAllPosts();
  const visibleSaved: Post[] = [];
  const seenSaved = new Set<string>();
  for (const p of allPosts) {
    if (savedPostIdSet.has(p.id) && (await db.canViewerSeePost(user.id, p))) {
      visibleSaved.push(p);
      seenSaved.add(p.id);
    }
  }
  for (const sid of savedIds) {
    if (seenSaved.has(sid)) continue;
    const socialPost = findSocialPostById(sid);
    if (socialPost) {
      visibleSaved.push(socialPost);
      seenSaved.add(sid);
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

  const seed = getSeedFromReq(req);
  const [suggestedUsers, pendingRequests, sentRequests] = await Promise.all([
    db.getSuggestedFriends(user.id, onlineIds, seed),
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
  const seed = getSeedFromReq(req);
  res.json({ suggestions: await db.getSuggestedFriends(user.id, await getOnlineUserIds(), seed) });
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

// Universal Creator Support / Follow (MOTHERLAND, YouTube, TikTok, Instagram, Facebook)
app.get('/api/creators/following', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const creators = await db.getFollowedCreators(user.id);
  res.json({ creators });
}));

app.post('/api/creators/follow', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const { creatorId, source, displayName, username, avatar, channelId } = req.body || {};
  const cleanId = String(creatorId || channelId || username || '').trim();
  const cleanName = String(displayName || username || '').trim();
  if (!cleanId && !cleanName) {
    return res.status(400).json({ error: 'creatorId or displayName is required' });
  }
  const validSources: PlatformSource[] = ['motherland', 'youtube', 'tiktok', 'instagram', 'facebook', 'bilibili', 'rednote', 'douyin'];
  const resolvedSource: PlatformSource = validSources.includes(source) ? source : 'motherland';

  const result = await db.toggleFollowCreator(user.id, {
    creatorId: cleanId || cleanName,
    source: resolvedSource,
    displayName: cleanName || cleanId,
    username: username ? String(username) : undefined,
    avatar: avatar ? String(avatar) : undefined,
    channelId: channelId ? String(channelId) : undefined,
  });

  if (result.isFollowing) {
    void db.recordRecommendationSignal(user.id, {
      signalType: 'follow',
      creatorId: channelId || cleanId,
      creatorName: cleanName || cleanId,
    }).catch(() => {});

    if (resolvedSource === 'motherland' && cleanId && cleanId !== user.id) {
      const targetUser = await db.findUserById(cleanId);
      if (targetUser) {
        const notif = {
          id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          recipientId: targetUser.id,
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
        sendWsToUser(targetUser.id, 'notification:new', notif);
      }
    }
  }

  const creators = await db.getFollowedCreators(user.id);
  res.json({ ...result, creators });
}));

async function resolveYouTubeCreatorByLink(rawInput: string): Promise<{
  source: 'youtube';
  creatorId: string;
  displayName: string;
  username: string;
  avatar: string;
  channelId: string;
  channelUrl: string;
} | null> {
  const input = String(rawInput || '').trim();
  if (!input) return null;
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.includes('youtube.com') && !host.includes('youtu.be')) return null;

  let videoId = '';
  let channelId = '';
  let handle = '';

  if (host.includes('youtu.be')) {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
  } else {
    const vParam = parsed.searchParams.get('v');
    if (vParam) videoId = vParam;
    const segs = parsed.pathname.split('/').filter(Boolean);
    if (!videoId && (segs[0] === 'shorts' || segs[0] === 'live' || segs[0] === 'embed') && segs[1]) {
      videoId = segs[1];
    }
    if (!videoId && segs[0] === 'channel' && segs[1]?.startsWith('UC')) {
      channelId = segs[1];
    } else if (!videoId && segs[0]?.startsWith('@')) {
      handle = segs[0].slice(1);
    }
  }

  // Resolve video -> channelId
  if (videoId && !channelId) {
    try {
      const vData = await fetchFromYouTubeApi('videos', {
        part: 'snippet',
        id: videoId,
      });
      const snip = vData?.items?.[0]?.snippet;
      if (snip?.channelId) {
        channelId = snip.channelId;
      }
    } catch {
      // fallback via watch HTML
    }
    if (!channelId) {
      const html = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36' },
        signal: AbortSignal.timeout(4500),
      })
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => '');
      channelId = html.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]+)"/)?.[1] || '';
    }
  }

  // Fetch channel card via API
  try {
    const chData = channelId
      ? await fetchFromYouTubeApi('channels', { part: 'snippet', id: channelId })
      : handle
      ? await fetchFromYouTubeApi('channels', { part: 'snippet', forHandle: handle })
      : null;
    const ch = chData?.items?.[0];
    if (ch?.id) {
      const chName = String(ch.snippet?.title || handle || ch.id).trim();
      const chHandle = String(ch.snippet?.customUrl || handle || chName.toLowerCase().replace(/[^a-z0-9_]/g, ''))
        .replace(/^@/, '')
        .trim();
      const avatar =
        ch.snippet?.thumbnails?.medium?.url ||
        ch.snippet?.thumbnails?.high?.url ||
        ch.snippet?.thumbnails?.default?.url ||
        '';
      return {
        source: 'youtube',
        creatorId: ch.id,
        channelId: ch.id,
        displayName: chName,
        username: chHandle || ch.id,
        avatar,
        channelUrl: ch.snippet?.customUrl
          ? `https://www.youtube.com/${ch.snippet.customUrl}`
          : `https://www.youtube.com/channel/${ch.id}`,
      };
    }
  } catch {
    // fallback HTML scrape below if quota is exhausted or URL is custom /c/ slug
  }

  // HTML fallback when quota limited or custom URL
  const targetPage = channelId
    ? `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`
    : input;
  const html = await fetch(targetPage, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36' },
    signal: AbortSignal.timeout(4500),
  })
    .then((r) => (r.ok ? r.text() : ''))
    .catch(() => '');
  const resolvedCid = channelId || html.match(/"externalId"\s*:\s*"(UC[A-Za-z0-9_-]+)"/)?.[1] || html.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]+)"/)?.[1] || '';
  const ogTitle = html.match(/property="og:title"\s+content="([^"]+)"/i)?.[1] || '';
  const ogImage = html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] || '';
  if (resolvedCid || handle) {
    const chName = ogTitle || handle || resolvedCid;
    const chHandle = (handle || chName.toLowerCase().replace(/[^a-z0-9_]/g, '') || resolvedCid).replace(/^@/, '');
    return {
      source: 'youtube',
      creatorId: resolvedCid || chHandle,
      channelId: resolvedCid || undefined || chHandle,
      displayName: chName,
      username: chHandle,
      avatar: ogImage,
      channelUrl: resolvedCid
        ? `https://www.youtube.com/channel/${resolvedCid}`
        : `https://www.youtube.com/@${encodeURIComponent(chHandle)}`,
    };
  }
  return null;
}

app.post('/api/creators/follow-by-link', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const rawInput = String(req.body?.url || req.body?.link || '').trim();
  if (!rawInput) {
    return res.status(400).json({ error: 'Creator or video URL is required' });
  }

  // Support MOTHERLAND @username handle OR /profile/:id OR /u/:username links cleanly
  let normalizedUrl = rawInput;
  const mlHandleOrId = (() => {
    if (normalizedUrl.startsWith('@')) return normalizedUrl.slice(1).trim();
    const profMatch = normalizedUrl.match(/\/(?:profile|u)\/([^/?#]+)/i);
    if (profMatch?.[1]) return decodeURIComponent(profMatch[1]).trim();
    return '';
  })();

  if (mlHandleOrId && (!/^https?:\/\//i.test(normalizedUrl) || !/(youtube|youtu\.be|facebook|fb\.|instagram|tiktok|bilibili|xiaohongshu|douyin)/i.test(normalizedUrl))) {
    const mUser =
      (await db.findUserById(mlHandleOrId).catch(() => null)) ||
      (await db.findUserByEmailOrUsername(mlHandleOrId).catch(() => null));
    if (mUser) {
      if (mUser.id === user.id) {
        return res.status(400).json({ error: 'You cannot add your own profile here' });
      }
      const existingList = await db.getFollowedCreators(user.id);
      const already = existingList.find((c) => c.source === 'motherland' && c.creatorId === mUser.id);
      if (already) {
        return res.json({ alreadyFollowing: true, creator: already, creators: existingList });
      }
      const toggled = await db.toggleFollowCreator(user.id, {
        creatorId: mUser.id,
        source: 'motherland',
        displayName: mUser.displayName,
        username: mUser.username,
        avatar: mUser.avatar,
        channelId: mUser.id,
      });
      const creators = await db.getFollowedCreators(user.id);
      return res.json({ alreadyFollowing: false, isFollowing: toggled.isFollowing, creator: toggled.creator, creators });
    }
  }

  if (!/^https?:\/\//i.test(normalizedUrl) && /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(normalizedUrl)) {
    normalizedUrl = `https://${normalizedUrl}`;
  }

  let resolvedCreator: {
    source: PlatformSource;
    creatorId: string;
    displayName: string;
    username: string;
    avatar: string;
    channelId?: string;
    channelUrl?: string;
  } | null = null;

  if (/(youtube\.com|youtu\.be)/i.test(normalizedUrl)) {
    resolvedCreator = await resolveYouTubeCreatorByLink(normalizedUrl);
  } else if (looksLikeUrl(normalizedUrl)) {
    const socialMeta = await resolveSocialCreatorByLink(normalizedUrl);
    if (socialMeta) {
      resolvedCreator = {
        ...socialMeta,
        channelId: socialMeta.creatorId,
      };
    }
  }

  if (!resolvedCreator) {
    return res.status(400).json({
      error: 'Could not detect a supported creator, profile, or video from that link.',
    });
  }

  const existingCreators = await db.getFollowedCreators(user.id);
  const targetKeyToken = String(resolvedCreator.channelId || resolvedCreator.creatorId || resolvedCreator.username || '').toLowerCase();
  const already = existingCreators.find(
    (c) =>
      c.source === resolvedCreator!.source &&
      (String(c.channelId || '').toLowerCase() === targetKeyToken ||
        String(c.creatorId || '').toLowerCase() === targetKeyToken ||
        (resolvedCreator!.username && String(c.username || '').toLowerCase() === resolvedCreator!.username.toLowerCase()))
  );

  if (already) {
    return res.json({
      alreadyFollowing: true,
      isFollowing: true,
      creator: { ...already, channelUrl: resolvedCreator.channelUrl },
      creators: existingCreators,
    });
  }

  const result = await db.toggleFollowCreator(user.id, {
    creatorId: resolvedCreator.creatorId,
    source: resolvedCreator.source,
    displayName: resolvedCreator.displayName,
    username: resolvedCreator.username,
    avatar: resolvedCreator.avatar,
    channelId: resolvedCreator.channelId,
  });

  if (result.isFollowing) {
    void db.recordRecommendationSignal(user.id, {
      signalType: 'follow',
      creatorId: resolvedCreator.channelId || resolvedCreator.creatorId,
      creatorName: resolvedCreator.displayName,
    }).catch(() => {});
  }

  const creators = await db.getFollowedCreators(user.id);
  res.json({
    alreadyFollowing: false,
    isFollowing: result.isFollowing,
    creator: { ...(result.creator || resolvedCreator), channelUrl: resolvedCreator.channelUrl },
    creators,
  });
}));

const creatorNewVideosCache = new Map<string, { fetchedAt: number; posts: Post[] }>();

app.get('/api/creators/new-videos', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const excludeIds = getExcludeSetFromReq(req);
  const suppressedIds = await getSuppressedSetFromReq(req);
  const followed = await db.getFollowedCreators(user.id);
  if (!followed.length) {
    return res.json({ posts: [] });
  }

  const now = Date.now();
  const externalFollowed = followed.filter((c) => c.source !== 'motherland').slice(0, 8);
  const ytToFetch: typeof externalFollowed = [];
  const socialToFetch: typeof externalFollowed = [];
  const collected: Post[] = [];

  for (const cr of externalFollowed) {
    const cKey = `${cr.source}:${String(cr.channelId || cr.creatorId || cr.username).toLowerCase()}`;
    const cached = creatorNewVideosCache.get(cKey);
    if (cached && now - cached.fetchedAt < 10 * 60 * 1000) {
      collected.push(...cached.posts);
    } else if (cr.source === 'youtube') {
      ytToFetch.push(cr);
    } else if (
      cr.source === 'tiktok' ||
      cr.source === 'instagram' ||
      cr.source === 'facebook' ||
      cr.source === 'bilibili'
    ) {
      socialToFetch.push(cr);
    }
  }

  const fetchYtUploads = async () => {
    if (ytToFetch.length === 0) return;
    const ytIds: string[] = [];
    await Promise.allSettled(
      ytToFetch.slice(0, 4).map(async (cr) => {
        const chId = String(cr.channelId || cr.creatorId || '').trim();
        if (!chId.startsWith('UC')) return;
        const uploadsPlaylistId = `UU${chId.slice(2)}`;
        const plData = await fetchFromYouTubeApi('playlistItems', {
          part: 'contentDetails',
          playlistId: uploadsPlaylistId,
          maxResults: '4',
        }).catch(() => null);
        for (const it of plData?.items || []) {
          const vid = String(it?.contentDetails?.videoId || '').trim();
          if (vid && !ytIds.includes(vid)) ytIds.push(vid);
        }
      })
    );
    if (ytIds.length > 0) {
      const vData = await fetchFromYouTubeApi('videos', {
        part: 'snippet,contentDetails,statistics,status',
        id: ytIds.slice(0, 16).join(','),
      }).catch(() => null);
      const byChannel = new Map<string, Post[]>();
      for (const rawItem of vData?.items || []) {
        if (!isServerYouTubeRawPlayable(rawItem, getUserCountryFromReq(req))) continue;
        const mapped = mapYouTubeRawItemToUnifiedPost(rawItem);
        const chId = String(rawItem?.snippet?.channelId || '');
        if (!chId) continue;
        const arr = byChannel.get(chId) || [];
        arr.push(mapped);
        byChannel.set(chId, arr);
      }
      for (const cr of ytToFetch) {
        const chId = String(cr.channelId || cr.creatorId || '').trim();
        const cKey = `${cr.source}:${chId.toLowerCase()}`;
        const list = (byChannel.get(chId) || []).slice(0, 3);
        creatorNewVideosCache.set(cKey, { fetchedAt: Date.now(), posts: list });
        collected.push(...list);
      }
    }
  };

  const fetchSocialUploads = async () => {
    if (socialToFetch.length === 0) return;
    await Promise.allSettled(
      socialToFetch.slice(0, 4).map(async (cr) => {
        const prof = await fetchSocialCreatorProfileAndVideos({
          source: cr.source as 'tiktok' | 'instagram' | 'facebook' | 'bilibili',
          username: cr.username || undefined,
          userId: cr.creatorId || undefined,
          displayName: cr.displayName || undefined,
          avatar: cr.avatar || undefined,
        }).catch(() => null);
        if (!prof?.videos?.length) return;
        const mappedList: Post[] = prof.videos.slice(0, 3).map((v) => ({
          id: v.id,
          source: v.source,
          externalId: v.id,
          originalUrl:
            v.source === 'bilibili'
              ? `https://www.bilibili.com/video/${encodeURIComponent(v.id.replace(/^bili_/, ''))}`
              : prof.creator.profileUrl,
          author: {
            id: prof.creator.id || cr.creatorId,
            displayName: prof.creator.displayName || cr.displayName,
            username: prof.creator.username || cr.username,
            avatar: prof.creator.avatar || cr.avatar || '',
            isVerified: prof.creator.isVerified,
          },
          content: v.title || `${prof.creator.displayName} New Video`,
          mediaType: 'video',
          mediaUrl: v.videoUrl,
          thumbnailUrl: v.thumbnailUrl,
          mediaAspectRatio: v.aspectRatio || '9:16',
          videoDuration: v.duration,
          hashtags: [v.source],
          audience: 'public',
          createdAt: v.createdAt || new Date().toISOString(),
          stats: {
            likes: v.likes || 0,
            comments: v.comments || 0,
            shares: v.shares || 0,
            views: v.views || 0,
          },
        }));
        const cKey = `${cr.source}:${String(cr.channelId || cr.creatorId || cr.username).toLowerCase()}`;
        creatorNewVideosCache.set(cKey, { fetchedAt: Date.now(), posts: mappedList });
        collected.push(...mappedList);
      })
    );
  };

  await Promise.race([
    Promise.allSettled([fetchYtUploads(), fetchSocialUploads()]),
    new Promise<void>((resolve) => setTimeout(resolve, 3500)),
  ]);

  const seenOut = new Set<string>();
  const perCreatorCount = new Map<string, number>();
  const unseenDrops = collected
    .filter((p) => {
      const ext = String(p.externalId || p.id);
      if (suppressedIds.has(p.id) || suppressedIds.has(ext)) return false;
      if (matchesIdSet(excludeIds, p.id, ext)) return false;
      if (!isServerMediaPostPlayable(p)) return false;
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .filter((p) => {
      const uid = `${p.source}:${p.externalId || p.id}`;
      if (seenOut.has(uid)) return false;
      const cid = `${p.source}:${p.author?.id || p.author?.username || ''}`;
      const cCount = perCreatorCount.get(cid) || 0;
      if (cCount >= 1) return false; // 1 newest unseen drop per supported creator per feed check
      seenOut.add(uid);
      perCreatorCount.set(cid, cCount + 1);
      return true;
    })
    .slice(0, 6);

  const hydratedDrops = await db.hydratePostsForUserBatch(unseenDrops, user.id);
  res.json({ posts: hydratedDrops });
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

app.get('/api/servers', ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;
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
  const user = requireOwner(req, res);
  if (!user) return;
  res.json({ history: await db.getServerHistory() });
}));

app.post('/api/servers', ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;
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
  const user = requireOwner(req, res);
  if (!user) return;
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
  const user = requireOwner(req, res);
  if (!user) return;
  const result = await db.deleteServer(req.params.id, user);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ success: true });
}));

app.post('/api/servers/:id/test', ah(async (req: Request, res: Response) => {
  const user = requireOwner(req, res);
  if (!user) return;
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

async function syncOwnerCredentialsFromEnv(): Promise<void> {
  const ownerNumber = (process.env.OWNER_LOGIN_NUMBER || '').trim();
  const ownerPassword = (process.env.OWNER_PASSWORD || '').trim();
  const ownerEmail = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  if (!ownerNumber && !ownerPassword && !ownerEmail) return;

  const allUsers = await db.getAllUsers();
  const existingOwner = allUsers.find((u) => u.role === 'owner');
  if (existingOwner) {
    const updates: Partial<UserAccount> = { isVerified: true };
    if (ownerNumber) {
      updates.phoneNumber = ownerNumber;
      updates.isPhoneVerified = true;
    }
    if (ownerEmail) {
      updates.googleEmail = ownerEmail;
      if (!existingOwner.email) updates.email = ownerEmail;
      updates.isEmailVerified = true;
    }
    if (ownerPassword && ownerPassword.length >= 6) {
      const { hash, salt, iterations } = hashPassword(ownerPassword);
      updates.passwordHash = hash;
      updates.passwordSalt = salt;
      updates.passwordIterations = iterations;
      updates.hasPassword = true;
    }
    await db.updateUser(existingOwner.id, updates);
  } else if (ownerPassword && ownerPassword.length >= 6) {
    const { hash, salt, iterations } = hashPassword(ownerPassword);
    const nowIso = new Date().toISOString();
    await db.createUser({
      id: `usr_founder_${Date.now()}`,
      username: 'founder',
      email: ownerEmail || '',
      googleEmail: ownerEmail || undefined,
      phoneNumber: ownerNumber || undefined,
      passwordHash: hash,
      passwordSalt: salt,
      passwordIterations: iterations,
      hasPassword: true,
      authProvider: 'password',
      authProviders: ownerEmail ? ['password', 'google'] : ['password'],
      displayName: 'Founder & Owner',
      avatar: '',
      coverImage: '',
      bio: 'Official Founder & Owner',
      joinedDate: 'December 2026',
      isVerified: true,
      role: 'owner',
      isEmailVerified: Boolean(ownerEmail),
      isPhoneVerified: Boolean(ownerNumber),
      twoFactorEnabled: false,
      isPrivate: false,
      privacy: {
        profileVisibility: 'public',
        showOnlineStatus: true,
        allowDirectMessages: 'everyone',
        showContactInfo: false,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
}

// ==========================================
// OFFICIAL META FACEBOOK PAGE MESSENGER BRIDGE (OAUTH v21.0 + WEBHOOK)
// ==========================================
interface MetaMessengerStoredMessage {
  id: string;
  senderId: string;
  senderName: string;
  isFromPage: boolean;
  text: string;
  timestamp: string;
}

interface MetaMessengerStoredConversation {
  id: string;
  participantId: string;
  participantName: string;
  participantAvatar?: string;
  updatedAt: string;
  lastMessageText: string;
  unreadCount: number;
  messages: MetaMessengerStoredMessage[];
}

interface MetaFbLinkedProfile {
  facebookInput: string;
  username: string;
  displayName: string;
  avatar?: string;
  profileUrl: string;
  mMeUrl: string;
  linkedAt: string;
}

interface MetaFbFriendEntry {
  id: string;
  name: string;
  username: string;
  avatar?: string;
  profileUrl: string;
  mMeUrl: string;
  addedAt: string;
}

interface MetaMessengerUserConnection {
  userId: string;
  pageId?: string;
  pageName?: string;
  pageAvatar?: string;
  pageAccessToken?: string;
  connectedAt?: string;
  conversations: Record<string, MetaMessengerStoredConversation>;
  fbProfile?: MetaFbLinkedProfile;
  fbFriends?: MetaFbFriendEntry[];
}

const META_STORE_FILE = path.join(resolvePersistencePaths().dataDir, 'meta_messenger_store.json');
const metaOAuthStates = new Map<string, { userId: string; callbackUrl: string; createdAt: number }>();

function readMetaMessengerStore(): Record<string, MetaMessengerUserConnection> {
  try {
    if (!fs.existsSync(META_STORE_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(META_STORE_FILE, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMetaMessengerStore(store: Record<string, MetaMessengerUserConnection>): void {
  try {
    ensureDirExists(path.dirname(META_STORE_FILE));
    atomicWriteBufferSync(META_STORE_FILE, Buffer.from(JSON.stringify(store, null, 2), 'utf-8'));
  } catch (err) {
    console.warn('[META] Failed to persist messenger store:', err);
  }
}

function parseFacebookHandleOrId(rawInput: string): {
  username: string;
  isNumericId: boolean;
  profileUrl: string;
  mMeUrl: string;
} | null {
  let clean = String(rawInput || '').trim();
  if (!clean) return null;
  clean = clean.replace(/^@/, '');
  if (/^https?:\/\//i.test(clean)) {
    try {
      const u = new URL(clean);
      const host = u.hostname.toLowerCase();
      if (!host.endsWith('facebook.com') && !host.endsWith('fb.com') && !host.endsWith('m.me')) {
        return null;
      }
      if (host.endsWith('m.me')) {
        const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
        clean = seg || '';
      } else if (u.pathname.includes('profile.php')) {
        clean = u.searchParams.get('id') || '';
      } else {
        const seg = u.pathname.replace(/^\/+/, '').split('/')[0];
        clean = seg || '';
      }
    } catch {
      return null;
    }
  }
  clean = clean.replace(/[^a-zA-Z0-9._-]/g, '').trim();
  if (!clean) return null;
  const isNumericId = /^\d{6,22}$/.test(clean);
  const profileUrl = isNumericId
    ? `https://www.facebook.com/profile.php?id=${encodeURIComponent(clean)}`
    : `https://www.facebook.com/${encodeURIComponent(clean)}`;
  const mMeUrl = `https://m.me/${encodeURIComponent(clean)}`;
  return { username: clean, isNumericId, profileUrl, mMeUrl };
}

async function resolvePublicFacebookMeta(rawInput: string, fallbackName?: string): Promise<{
  username: string;
  displayName: string;
  avatar: string;
  profileUrl: string;
  mMeUrl: string;
} | null> {
  const parsed = parseFacebookHandleOrId(rawInput);
  if (!parsed) return null;
  let displayName = String(fallbackName || '').trim() || parsed.username;
  let avatar = '';
  try {
    const resp = await fetch(parsed.profileUrl, {
      headers: {
        'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
    });
    if (resp.ok) {
      const html = await resp.text();
      const titleRaw = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '';
      const ogImage =
        html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] ||
        html.match(/content="([^"]+)"\s+property="og:image"/i)?.[1] ||
        '';
      const cleanTitle = titleRaw
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/\s*\|\s*Facebook.*$/i, '')
        .trim();
      if (cleanTitle && !/^(error|log in|facebook|sign up)/i.test(cleanTitle)) {
        displayName = cleanTitle;
      }
      if (ogImage && /^https?:\/\//i.test(ogImage)) {
        avatar = ogImage.replace(/&amp;/g, '&');
      }
    }
  } catch {
    // fallback cleanly to parsed username
  }
  return {
    username: parsed.username,
    displayName,
    avatar,
    profileUrl: parsed.profileUrl,
    mMeUrl: parsed.mMeUrl,
  };
}

function getMetaMessengerOAuthConfig(req?: Request) {
  const appId = (process.env.META_APP_ID || '').trim();
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  const verifyToken = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim();
  const baseUrl = resolveAppBaseUrl(req);
  const callbackUrl = `${baseUrl}/api/meta/messenger/callback`;
  const webhookUrl = `${baseUrl}/api/meta/messenger/webhook`;
  const missingEnvVars: string[] = [];
  if (!appId) missingEnvVars.push('META_APP_ID');
  if (!appSecret) missingEnvVars.push('META_APP_SECRET');
  return {
    appId,
    appSecret,
    verifyToken,
    baseUrl,
    callbackUrl,
    webhookUrl,
    oauthConfigured: Boolean(appId && appSecret),
    webhookConfigured: Boolean(verifyToken),
    missingEnvVars,
  };
}

app.get('/api/meta/messenger/status', ah(async (req: Request, res: Response) => {
  const cfg = getMetaMessengerOAuthConfig(req);
  const user = getReqUser(req);
  const store = readMetaMessengerStore();
  const conn = user ? store[user.id] : undefined;

  // Match MOTHERLAND friends/users who also linked a Facebook ID so they can chat 2-way inside MOTHERLAND!
  const matchedMotherlandUsers: Array<{
    userId: string;
    displayName: string;
    username: string;
    avatar: string;
    fbUsername: string;
    fbDisplayName: string;
    mMeUrl: string;
  }> = [];

  if (user) {
    const allUsers = await db.getAllUsers().catch(() => []);
    const byId = new Map(allUsers.map((u) => [u.id, u]));
    for (const [uid, entry] of Object.entries(store)) {
      if (uid === user.id || !entry?.fbProfile?.username) continue;
      const u = byId.get(uid);
      if (!u || u.deactivated) continue;
      matchedMotherlandUsers.push({
        userId: u.id,
        displayName: u.displayName,
        username: u.username,
        avatar: u.avatar || entry.fbProfile.avatar || '',
        fbUsername: entry.fbProfile.username,
        fbDisplayName: entry.fbProfile.displayName,
        mMeUrl: entry.fbProfile.mMeUrl,
      });
    }
  }

  res.json({
    oauthConfigured: cfg.oauthConfigured,
    webhookConfigured: cfg.webhookConfigured,
    missingEnvVars: cfg.missingEnvVars,
    appUrl: cfg.baseUrl,
    callbackUrl: cfg.callbackUrl,
    webhookUrl: cfg.webhookUrl,
    connected: Boolean(conn && conn.pageAccessToken),
    pageId: conn?.pageId || null,
    pageName: conn?.pageName || null,
    pageAvatar: conn?.pageAvatar || null,
    fbProfile: conn?.fbProfile || null,
    fbFriends: conn?.fbFriends || [],
    matchedMotherlandUsers,
  });
}));

app.post('/api/meta/messenger/fb-profile', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const rawInput = String(req.body?.facebookUrlOrId || '').trim();
  const resolved = await resolvePublicFacebookMeta(rawInput, req.body?.displayName);
  if (!resolved) {
    return res.status(400).json({
      error: 'INVALID_FACEBOOK_ID',
      message: 'Please enter a valid Facebook profile link, m.me link, or Facebook username.',
    });
  }
  const store = readMetaMessengerStore();
  const prev = store[user.id] || { userId: user.id, conversations: {} };
  const fbProfile: MetaFbLinkedProfile = {
    facebookInput: rawInput,
    username: resolved.username,
    displayName: resolved.displayName,
    avatar: resolved.avatar,
    profileUrl: resolved.profileUrl,
    mMeUrl: resolved.mMeUrl,
    linkedAt: new Date().toISOString(),
  };
  store[user.id] = {
    ...prev,
    userId: user.id,
    fbProfile,
  };
  writeMetaMessengerStore(store);
  res.json({ success: true, fbProfile });
}));

app.delete('/api/meta/messenger/fb-profile', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const store = readMetaMessengerStore();
  if (store[user.id]) {
    delete store[user.id].fbProfile;
    writeMetaMessengerStore(store);
  }
  res.json({ success: true });
});

app.post('/api/meta/messenger/fb-friends', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const rawInput = String(req.body?.friendUrlOrId || '').trim();
  const customName = String(req.body?.displayName || '').trim();
  const resolved = await resolvePublicFacebookMeta(rawInput, customName);
  if (!resolved) {
    return res.status(400).json({
      error: 'INVALID_FRIEND_ID',
      message: 'Please enter a valid friend Facebook link, m.me link, or username.',
    });
  }
  const store = readMetaMessengerStore();
  const prev = store[user.id] || { userId: user.id, conversations: {} };
  const friends = Array.isArray(prev.fbFriends) ? [...prev.fbFriends] : [];
  const existingIdx = friends.findIndex((f) => f.username.toLowerCase() === resolved.username.toLowerCase());
  const nextEntry: MetaFbFriendEntry = {
    id: `fbf_${resolved.username.toLowerCase()}`,
    name: customName || resolved.displayName,
    username: resolved.username,
    avatar: resolved.avatar,
    profileUrl: resolved.profileUrl,
    mMeUrl: resolved.mMeUrl,
    addedAt: new Date().toISOString(),
  };
  if (existingIdx >= 0) friends[existingIdx] = nextEntry;
  else friends.unshift(nextEntry);

  store[user.id] = {
    ...prev,
    userId: user.id,
    fbFriends: friends,
  };
  writeMetaMessengerStore(store);
  res.json({ success: true, friend: nextEntry, fbFriends: friends });
}));

app.delete('/api/meta/messenger/fb-friends/:friendId', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const friendId = String(req.params.friendId || '').trim();
  const store = readMetaMessengerStore();
  const prev = store[user.id];
  if (prev?.fbFriends) {
    prev.fbFriends = prev.fbFriends.filter((f) => f.id !== friendId);
    writeMetaMessengerStore(store);
  }
  res.json({ success: true, fbFriends: prev?.fbFriends || [] });
});

app.get('/api/meta/messenger/oauth/url', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const cfg = getMetaMessengerOAuthConfig(req);
  if (!cfg.oauthConfigured) {
    return res.status(400).json({
      error: 'OAUTH_NOT_CONFIGURED',
      message: 'Meta Messenger OAuth credentials are not configured on this server yet.',
      missingEnvVars: cfg.missingEnvVars,
      callbackUrl: cfg.callbackUrl,
      webhookUrl: cfg.webhookUrl,
    });
  }
  const state = crypto.randomBytes(16).toString('hex');
  metaOAuthStates.set(state, { userId: user.id, callbackUrl: cfg.callbackUrl, createdAt: Date.now() });
  const now = Date.now();
  for (const [k, v] of metaOAuthStates.entries()) {
    if (now - v.createdAt > 15 * 60 * 1000) metaOAuthStates.delete(k);
  }
  const oauthUrl = new URL('https://www.facebook.com/v21.0/dialog/oauth');
  oauthUrl.searchParams.set('client_id', cfg.appId);
  oauthUrl.searchParams.set('redirect_uri', cfg.callbackUrl);
  oauthUrl.searchParams.set('state', state);
  oauthUrl.searchParams.set('scope', 'pages_show_list,pages_messaging,pages_read_engagement');
  oauthUrl.searchParams.set('response_type', 'code');
  res.json({
    authUrl: oauthUrl.toString(),
    callbackUrl: cfg.callbackUrl,
    webhookUrl: cfg.webhookUrl,
  });
});

app.get(['/api/meta/messenger/callback', '/api/meta/messenger/callback/'], ah(async (req: Request, res: Response) => {
  const code = String(req.query.code || '').trim();
  const state = String(req.query.state || '').trim();
  const oauthError = String(req.query.error_description || req.query.error || '').trim();

  const renderPopupHtml = (ok: boolean, message: string, pageName = '') => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Facebook Messenger</title></head><body style="font-family:system-ui,sans-serif;background:#0d1117;color:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center;max-width:340px;padding:24px"><p style="font-weight:700">${message.replace(/</g, '&lt;')}</p><script>try{if(window.opener){window.opener.postMessage(${JSON.stringify({ type: ok ? 'META_MESSENGER_CONNECTED' : 'META_MESSENGER_ERROR', message, pageName })},'*');}setTimeout(function(){window.close();},600);}catch(e){}</script></div></body></html>`;

  if (oauthError || !code || !state) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send(renderPopupHtml(false, oauthError || 'Authorization cancelled.'));
  }

  const pending = metaOAuthStates.get(state);
  metaOAuthStates.delete(state);
  if (!pending) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send(renderPopupHtml(false, 'Expired or invalid OAuth state.'));
  }

  const cfg = getMetaMessengerOAuthConfig(req);
  if (!cfg.oauthConfigured) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send(renderPopupHtml(false, 'Meta app credentials missing on server.'));
  }

  const tokenUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
  tokenUrl.searchParams.set('client_id', cfg.appId);
  tokenUrl.searchParams.set('client_secret', cfg.appSecret);
  tokenUrl.searchParams.set('redirect_uri', pending.callbackUrl);
  tokenUrl.searchParams.set('code', code);

  const tokenResp = await fetch(tokenUrl.toString(), { signal: AbortSignal.timeout(10000) });
  const tokenJson: any = await tokenResp.json().catch(() => ({}));
  if (!tokenResp.ok || !tokenJson?.access_token) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send(renderPopupHtml(false, tokenJson?.error?.message || 'Failed to exchange Facebook token.'));
  }

  const pagesResp = await fetch(
    `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,picture{url}&access_token=${encodeURIComponent(tokenJson.access_token)}`,
    { signal: AbortSignal.timeout(10000) }
  );
  const pagesJson: any = await pagesResp.json().catch(() => ({}));
  const firstPage = Array.isArray(pagesJson?.data) ? pagesJson.data[0] : null;
  if (!firstPage?.id || !firstPage?.access_token) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(400).send(renderPopupHtml(false, 'No managed Facebook Page with Messenger access found on this account.'));
  }

  // Subscribe Page to app webhook events automatically (best effort)
  void fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(firstPage.id)}/subscribed_apps?subscribed_fields=messages,messaging_postbacks&access_token=${encodeURIComponent(firstPage.access_token)}`,
    { method: 'POST' }
  ).catch(() => {});

  const store = readMetaMessengerStore();
  const prevEntry = store[pending.userId];
  const prevConvs = prevEntry?.conversations || {};
  store[pending.userId] = {
    ...prevEntry,
    userId: pending.userId,
    pageId: String(firstPage.id),
    pageName: String(firstPage.name || 'Facebook Page'),
    pageAvatar: String(firstPage.picture?.data?.url || ''),
    pageAccessToken: String(firstPage.access_token),
    connectedAt: new Date().toISOString(),
    conversations: prevConvs,
  };
  writeMetaMessengerStore(store);

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(renderPopupHtml(true, `Connected Facebook Page: ${firstPage.name}`, String(firstPage.name || '')));
}));

app.post('/api/meta/messenger/disconnect', (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const store = readMetaMessengerStore();
  if (store[user.id]) {
    delete store[user.id].pageId;
    delete store[user.id].pageName;
    delete store[user.id].pageAvatar;
    delete store[user.id].pageAccessToken;
    delete store[user.id].connectedAt;
    writeMetaMessengerStore(store);
  }
  res.json({ success: true, connected: false });
});

app.get('/api/meta/messenger/conversations', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const store = readMetaMessengerStore();
  const conn = store[user.id];
  if (!conn?.pageAccessToken || !conn?.pageId) {
    return res.status(404).json({ error: 'NOT_CONNECTED', conversations: [] });
  }

  try {
    const graphResp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(conn.pageId)}/conversations?fields=id,updated_time,snippet,participants&limit=25&access_token=${encodeURIComponent(conn.pageAccessToken)}`,
      { signal: AbortSignal.timeout(10000) }
    );
    const graphJson: any = await graphResp.json().catch(() => ({}));
    if (graphResp.ok && Array.isArray(graphJson?.data)) {
      for (const c of graphJson.data) {
        const parts: any[] = Array.isArray(c?.participants?.data) ? c.participants.data : [];
        const peer = parts.find((p) => String(p.id) !== conn.pageId) || parts[0];
        if (!peer?.id) continue;
        const convId = String(c.id || `psid_${peer.id}`);
        const existing = conn.conversations[convId] || conn.conversations[`psid_${peer.id}`];
        conn.conversations[convId] = {
          id: convId,
          participantId: String(peer.id),
          participantName: String(peer.name || existing?.participantName || 'Facebook User'),
          participantAvatar: existing?.participantAvatar || '',
          updatedAt: String(c.updated_time || existing?.updatedAt || new Date().toISOString()),
          lastMessageText: String(c.snippet || existing?.lastMessageText || ''),
          unreadCount: existing?.unreadCount || 0,
          messages: existing?.messages || [],
        };
      }
      writeMetaMessengerStore(store);
    }
  } catch {
    // Return stored synced threads gracefully
  }

  const list = Object.values(conn.conversations).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  res.json({ conversations: list, pageName: conn.pageName || 'Facebook Page', pageId: conn.pageId });
}));

app.get('/api/meta/messenger/conversations/:convId/messages', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const convId = String(req.params.convId || '').trim();
  const store = readMetaMessengerStore();
  const conn = store[user.id];
  if (!conn?.pageAccessToken || !conn?.pageId) {
    return res.status(404).json({ error: 'NOT_CONNECTED', messages: [] });
  }

  const existing = conn.conversations[convId];
  const merged = new Map<string, MetaMessengerStoredMessage>();
  for (const m of existing?.messages || []) {
    merged.set(m.id, m);
  }

  if (!convId.startsWith('psid_')) {
    try {
      const mResp = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(convId)}/messages?fields=id,message,from,created_time&limit=35&access_token=${encodeURIComponent(conn.pageAccessToken)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const mJson: any = await mResp.json().catch(() => ({}));
      if (mResp.ok && Array.isArray(mJson?.data)) {
        for (const item of mJson.data) {
          const mid = String(item.id || '');
          if (!mid) continue;
          const fromId = String(item.from?.id || '');
          merged.set(mid, {
            id: mid,
            senderId: fromId,
            senderName: String(item.from?.name || 'User'),
            isFromPage: fromId === conn.pageId,
            text: String(item.message || ''),
            timestamp: String(item.created_time || new Date().toISOString()),
          });
        }
      }
    } catch {
      // Keep locally stored webhook messages
    }
  }

  const sorted = Array.from(merged.values()).sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  if (existing) {
    existing.messages = sorted;
    existing.unreadCount = 0;
    writeMetaMessengerStore(store);
  }
  res.json({ messages: sorted });
}));

app.post('/api/meta/messenger/send', ah(async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;
  const recipientId = String(req.body?.recipientId || '').trim();
  const convIdParam = String(req.body?.conversationId || '').trim();
  const text = String(req.body?.text || '').trim();
  if (!recipientId || !text) {
    return res.status(400).json({ error: 'MISSING_FIELDS', message: 'recipientId and text are required.' });
  }

  const store = readMetaMessengerStore();
  const conn = store[user.id];
  if (!conn?.pageAccessToken || !conn?.pageId) {
    return res.status(404).json({ error: 'NOT_CONNECTED', message: 'Connect a Facebook Page first.' });
  }

  const graphResp = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(conn.pageId)}/messages?access_token=${encodeURIComponent(conn.pageAccessToken)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_type: 'RESPONSE',
        recipient: { id: recipientId },
        message: { text },
      }),
      signal: AbortSignal.timeout(10000),
    }
  );
  const graphJson: any = await graphResp.json().catch(() => ({}));
  if (!graphResp.ok) {
    return res.status(graphResp.status || 502).json({
      error: 'META_SEND_FAILED',
      message: graphJson?.error?.message || 'Facebook Messenger API rejected this message.',
    });
  }

  const nowIso = new Date().toISOString();
  const sentMsg: MetaMessengerStoredMessage = {
    id: String(graphJson?.message_id || `fbm_${Date.now()}`),
    senderId: conn.pageId,
    senderName: conn.pageName || 'Facebook Page',
    isFromPage: true,
    text,
    timestamp: nowIso,
  };
  const convKey = convIdParam || Object.keys(conn.conversations).find((k) => conn.conversations[k].participantId === recipientId) || `psid_${recipientId}`;
  if (!conn.conversations[convKey]) {
    conn.conversations[convKey] = {
      id: convKey,
      participantId: recipientId,
      participantName: 'Facebook Contact',
      updatedAt: nowIso,
      lastMessageText: text,
      unreadCount: 0,
      messages: [],
    };
  }
  conn.conversations[convKey].messages.push(sentMsg);
  conn.conversations[convKey].updatedAt = nowIso;
  conn.conversations[convKey].lastMessageText = text;
  writeMetaMessengerStore(store);

  res.json({ success: true, message: sentMsg, conversationId: convKey });
}));

app.get('/api/meta/messenger/webhook', (req: Request, res: Response) => {
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');
  const expected = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim();
  if (mode === 'subscribe' && expected && token === expected) {
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Forbidden');
});

app.post('/api/meta/messenger/webhook', (req: Request, res: Response) => {
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  const sigHeader = String(req.headers['x-hub-signature-256'] || '').trim();
  const rawBody: Buffer | undefined = (req as any).rawBody;

  if (!appSecret || !sigHeader || !rawBody) {
    return res.status(401).json({ error: 'INVALID_WEBHOOK_SIGNATURE' });
  }
  const expectedSig = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const aBuf = Buffer.from(sigHeader, 'utf-8');
  const bBuf = Buffer.from(expectedSig, 'utf-8');
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
    return res.status(401).json({ error: 'SIGNATURE_MISMATCH' });
  }

  const body = req.body;
  if (body?.object === 'page' && Array.isArray(body.entry)) {
    const store = readMetaMessengerStore();
    let changed = false;

    for (const entry of body.entry) {
      const pageId = String(entry?.id || '');
      const messagingEvents: any[] = Array.isArray(entry?.messaging) ? entry.messaging : [];
      if (!pageId || messagingEvents.length === 0) continue;

      for (const conn of Object.values(store)) {
        if (conn.pageId !== pageId) continue;
        for (const ev of messagingEvents) {
          const text = ev?.message?.text ? String(ev.message.text) : '';
          const senderId = String(ev?.sender?.id || '');
          const recipientId = String(ev?.recipient?.id || '');
          if (!text || !senderId) continue;
          const isFromPage = senderId === pageId || Boolean(ev?.message?.is_echo);
          const peerPsid = isFromPage ? recipientId : senderId;
          if (!peerPsid) continue;

          const existingKey =
            Object.keys(conn.conversations).find((k) => conn.conversations[k].participantId === peerPsid) ||
            `psid_${peerPsid}`;
          const tsIso = ev.timestamp ? new Date(Number(ev.timestamp)).toISOString() : new Date().toISOString();
          const msgObj: MetaMessengerStoredMessage = {
            id: String(ev?.message?.mid || `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
            senderId,
            senderName: isFromPage ? (conn.pageName || 'Facebook Page') : (conn.conversations[existingKey]?.participantName || 'Facebook User'),
            isFromPage,
            text,
            timestamp: tsIso,
          };

          if (!conn.conversations[existingKey]) {
            conn.conversations[existingKey] = {
              id: existingKey,
              participantId: peerPsid,
              participantName: `Facebook User (${peerPsid.slice(-4)})`,
              updatedAt: tsIso,
              lastMessageText: text,
              unreadCount: isFromPage ? 0 : 1,
              messages: [],
            };
          }
          if (!conn.conversations[existingKey].messages.some((m) => m.id === msgObj.id)) {
            conn.conversations[existingKey].messages.push(msgObj);
            conn.conversations[existingKey].updatedAt = tsIso;
            conn.conversations[existingKey].lastMessageText = text;
            if (!isFromPage) conn.conversations[existingKey].unreadCount += 1;
            changed = true;
            sendWsToUser(conn.userId, 'meta:messenger:message', {
              pageId,
              conversationId: existingKey,
              message: msgObj,
            });
          }
        }
      }
    }

    if (changed) writeMetaMessengerStore(store);
  }

  res.status(200).send('EVENT_RECEIVED');
});

// ============================================================================
// PER-GAME LIVE MESSENGER RELAY (STRICTLY FOR ACTIVE PLAYERS OF EACH GAME)
// ============================================================================
interface LiveGameChatPlayerEntry {
  userId: string;
  displayName: string;
  avatar?: string;
  joinedAt: number;
  lastActiveAt: number;
}

interface LiveGameChatMsgEntry {
  id: string;
  gameId: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  createdAtMs: number;
}

interface LiveGameChatRoom {
  gameId: string;
  gameTitle: string;
  players: Map<string, LiveGameChatPlayerEntry>;
  messages: LiveGameChatMsgEntry[];
}

const liveGameChatRooms = new Map<string, LiveGameChatRoom>();
const userActiveGameChatMap = new Map<string, string>();

function cleanGameRoomId(raw: unknown): string {
  const s = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return s || 'global_game';
}

function getOrCreateGameChatRoom(gameId: string, gameTitle?: string): LiveGameChatRoom {
  const gid = cleanGameRoomId(gameId);
  let room = liveGameChatRooms.get(gid);
  if (!room) {
    room = {
      gameId: gid,
      gameTitle: String(gameTitle || gid).slice(0, 120),
      players: new Map(),
      messages: [],
    };
    liveGameChatRooms.set(gid, room);
  } else if (gameTitle) {
    room.gameTitle = String(gameTitle).slice(0, 120);
  }
  // Prune stale HTTP-only players inactive for >3 minutes
  const now = Date.now();
  for (const [uid, pl] of room.players.entries()) {
    if (now - pl.lastActiveAt > 3 * 60 * 1000) {
      room.players.delete(uid);
      if (userActiveGameChatMap.get(uid) === gid) {
        userActiveGameChatMap.delete(uid);
      }
    }
  }
  return room;
}

function broadcastGameChatEvent(room: LiveGameChatRoom, event: string, payload: Record<string, any>) {
  for (const uid of room.players.keys()) {
    sendWsToUser(uid, event, payload);
  }
}

function serializeGameChatPlayers(room: LiveGameChatRoom) {
  return Array.from(room.players.values()).map((p) => ({
    uid: p.userId,
    displayName: p.displayName,
    avatar: p.avatar,
    lastSeenMs: p.lastActiveAt,
  }));
}

function leaveLiveGameChatRoom(userId: string, targetGameId?: string) {
  const gid = targetGameId ? cleanGameRoomId(targetGameId) : userActiveGameChatMap.get(userId);
  if (!gid) return;
  const room = liveGameChatRooms.get(gid);
  if (room && room.players.delete(userId)) {
    if (userActiveGameChatMap.get(userId) === gid) {
      userActiveGameChatMap.delete(userId);
    }
    broadcastGameChatEvent(room, 'gamechat:state', {
      gameId: gid,
      activePlayers: serializeGameChatPlayers(room),
      messages: room.messages.slice(-60),
    });
  }
}

app.get('/api/games/live-chat/:gameId', (req: Request, res: Response) => {
  const gid = cleanGameRoomId(req.params.gameId);
  const room = getOrCreateGameChatRoom(gid);
  res.json({
    gameId: gid,
    activePlayers: serializeGameChatPlayers(room),
    messages: room.messages.slice(-60),
  });
});

app.post('/api/games/live-chat/:gameId/join', ah(async (req: Request, res: Response) => {
  const gid = cleanGameRoomId(req.params.gameId);
  const guestUid = String(req.body?.guestId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const authUser = getReqUser(req);
  const uid = authUser?.id || (guestUid ? `g_${guestUid}` : `g_${crypto.randomBytes(4).toString('hex')}`);
  const displayName =
    authUser?.displayName ||
    String(req.body?.displayName || 'Player').trim().slice(0, 60) ||
    `Player-${uid.slice(-4).toUpperCase()}`;
  const avatar = authUser?.avatar || (typeof req.body?.avatar === 'string' ? req.body.avatar.slice(0, 512) : undefined);

  const prevGid = userActiveGameChatMap.get(uid);
  if (prevGid && prevGid !== gid) {
    leaveLiveGameChatRoom(uid, prevGid);
  }
  const room = getOrCreateGameChatRoom(gid, typeof req.body?.gameTitle === 'string' ? req.body.gameTitle : undefined);
  room.players.set(uid, {
    userId: uid,
    displayName,
    avatar,
    joinedAt: Date.now(),
    lastActiveAt: Date.now(),
  });
  userActiveGameChatMap.set(uid, gid);

  broadcastGameChatEvent(room, 'gamechat:state', {
    gameId: gid,
    activePlayers: serializeGameChatPlayers(room),
    messages: room.messages.slice(-60),
  });

  res.json({
    gameId: gid,
    selfUid: uid,
    activePlayers: serializeGameChatPlayers(room),
    messages: room.messages.slice(-60),
  });
}));

app.post('/api/games/live-chat/:gameId/send', ah(async (req: Request, res: Response) => {
  const gid = cleanGameRoomId(req.params.gameId);
  const text = String(req.body?.text || '').trim().slice(0, 500);
  if (!text) {
    return res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'Message cannot be empty.' });
  }
  const guestUid = String(req.body?.guestId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const authUser = getReqUser(req);
  const uid = authUser?.id || (guestUid ? `g_${guestUid}` : '');
  const room = getOrCreateGameChatRoom(gid);

  if (!uid || !room.players.has(uid)) {
    return res.status(403).json({
      error: 'NOT_IN_GAME',
      message: 'Only active players currently playing this game can send messages.',
    });
  }

  const player = room.players.get(uid)!;
  player.lastActiveAt = Date.now();
  const msg: LiveGameChatMsgEntry = {
    id: `gm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    gameId: gid,
    senderUid: uid,
    senderName: player.displayName,
    senderAvatar: player.avatar,
    text,
    createdAtMs: Date.now(),
  };
  room.messages = [...room.messages.slice(-79), msg];
  broadcastGameChatEvent(room, 'gamechat:message', { gameId: gid, message: msg });
  res.json({ message: msg, activePlayers: serializeGameChatPlayers(room) });
}));

async function startServer() {
  // Founder & Owner vault initialization and auto-seeding are intentionally disabled until requested later.
  // Remove any legacy owner vault files if present on disk.
  try {
    const { dataDir } = resolvePersistencePaths();
    for (const fname of fs.readdirSync(dataDir)) {
      if (fname.startsWith('.motherland_owner.lock.vault')) {
        fs.unlinkSync(path.join(dataDir, fname));
      }
    }
  } catch {
    // ignore cleanup errors
  }

  // Initialize active database backend (PostgreSQL + migrations OR persistent JSON adapter)
  await initDatabase();
  await Promise.resolve(db.purgeOwnerAccounts()).catch((err) => {
    console.warn('[MOTHERLAND] Owner purge check skipped:', err?.message || err);
  });

  const isDev = process.env.NODE_ENV !== 'production';
  const httpServer = http.createServer(app);
  const { handleSmartClassUpgrade } = registerSmartClassRoutes(app, {
    searchYouTubeWebRich,
    getYouTubeApiKey: getActiveYouTubeKey,
    getGeminiApiKey: getActiveGeminiKey,
  });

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

        if (typeof ev === 'string' && ev.startsWith('gamechat:')) {
          const acc = isGuestWorldOnly ? null : await db.findUserById(userId);
          const displayName =
            acc?.displayName ||
            (typeof payload.displayName === 'string' && payload.displayName.trim()
              ? payload.displayName.trim().slice(0, 60)
              : `Player-${userId.slice(-4).toUpperCase()}`);
          const avatar = acc?.avatar || (typeof payload.avatar === 'string' ? payload.avatar.slice(0, 512) : undefined);

          if (ev === 'gamechat:join') {
            const gid = cleanGameRoomId(payload.gameId);
            const prevGid = userActiveGameChatMap.get(userId);
            if (prevGid && prevGid !== gid) {
              leaveLiveGameChatRoom(userId, prevGid);
            }
            const room = getOrCreateGameChatRoom(gid, typeof payload.gameTitle === 'string' ? payload.gameTitle : undefined);
            room.players.set(userId, {
              userId,
              displayName,
              avatar,
              joinedAt: Date.now(),
              lastActiveAt: Date.now(),
            });
            userActiveGameChatMap.set(userId, gid);
            broadcastGameChatEvent(room, 'gamechat:state', {
              gameId: gid,
              activePlayers: serializeGameChatPlayers(room),
              messages: room.messages.slice(-60),
            });
          } else if (ev === 'gamechat:leave') {
            leaveLiveGameChatRoom(userId, payload.gameId ? cleanGameRoomId(payload.gameId) : undefined);
          } else if (ev === 'gamechat:send') {
            const gid = cleanGameRoomId(payload.gameId);
            const text = String(payload.text || '').trim().slice(0, 500);
            const room = getOrCreateGameChatRoom(gid);
            if (!text) return;
            if (!room.players.has(userId)) {
              sendWsToUser(userId, 'gamechat:error', {
                gameId: gid,
                message: 'Only players currently playing this game can chat.',
              });
              return;
            }
            const pl = room.players.get(userId)!;
            pl.lastActiveAt = Date.now();
            const msg: LiveGameChatMsgEntry = {
              id: typeof payload.clientMsgId === 'string' && payload.clientMsgId ? payload.clientMsgId.slice(0, 96) : `gm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
              gameId: gid,
              senderUid: userId,
              senderName: pl.displayName,
              senderAvatar: pl.avatar,
              text,
              createdAtMs: Date.now(),
            };
            room.messages = [...room.messages.slice(-79), msg];
            broadcastGameChatEvent(room, 'gamechat:message', { gameId: gid, message: msg });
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
        leaveLiveGameChatRoom(userId);
      }
    });
  });

  httpServer.on('upgrade', async (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (handleSmartClassUpgrade(request, socket, head, reqUrl.pathname)) {
        return;
      }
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
        hmr: isHmrDisabled ? false : true,
        ws: isHmrDisabled ? false : { server: httpServer },
        watch: isHmrDisabled
          ? null
          : { ignored: ['**/data/**', '**/backups/**', '**/uploads/**', '**/.aistudio/**'] },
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

  // Final global error boundary so unexpected errors never leak internal stack traces
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[MOTHERLAND] Route error:', err?.message || err);
    if (res.headersSent) return;
    const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 400 || err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'BAD_REQUEST', message: 'Invalid request payload.' });
    }
    return res.status(status).json({
      error: status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_FAILED',
      message: status >= 500 ? 'An unexpected error occurred.' : String(err?.message || 'Request failed.'),
    });
  });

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

  const warmPoolInterval = setInterval(() => {
    void fetchMixedSocialDiscoveryFeed().catch(() => {});
  }, 10 * 60 * 1000);
  warmPoolInterval.unref?.();

  const handleGracefulShutdown = async (signal: string) => {
    console.log(`[MOTHERLAND] Received ${signal}. Flushing database & creating shutdown snapshot...`);
    try {
      clearInterval(storyExpiryInterval);
      clearInterval(backupInterval);
      clearInterval(warmPoolInterval);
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
    // Defer heavy upstream social discovery & stream prewarm so initial HTTP + Vite pre-warming stays fast & low-memory
    setTimeout(() => {
      prewarmSocialDiscoveryAtBoot('BD');
      void expandMixedSocialDiscoveryPool().catch(() => {});
    }, 12000).unref?.();
    setTimeout(() => {
      void Promise.all([db.getLongVideos(), db.getShortVideos(), db.getAllPosts()])
        .then(([lv, sv, ps]) => prewarmOfflinePackCatalog(lv, sv, ps))
        .catch(() => {});
    }, 24000).unref?.();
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
