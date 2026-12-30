/**
 * Direct Browser <-> YouTube Data API v3 Engine (Server-Independent)
 * Runs 100% independently from the MOTHERLAND backend server so even if MOTHERLAND's
 * server goes down or restarts, all YouTube discovery, search, feeds, Shorts, comments,
 * channels, and embeds keep playing uninterrupted whenever the user has internet.
 */

import type {
  LongVideo,
  Post,
  ShortVideo,
  YouTubeCommentThread,
} from '../types';
import {
  setActiveYouTubeApiKey,
  VERIFIED_YOUTUBE_VIDEOS,
} from './youtubeService';
import { BD_YOUTUBE_LIVE_CHANNELS } from './serverlessLiveTvService';
import {
  getSessionSeed,
  getSuppressedVideoIdsSet,
  isIdInExclusionSet,
  normalizeSuppressId,
} from './watchSuppression';
import {
  classifyVideoContent,
  YOUTUBE_CHART_CATEGORY_IDS,
} from '../shared/videoCategories';
import {
  bumpDirectDiscoveryRotation,
  getPreferredRegionOrder,
  getPersonalizedDirectQueries,
  scoreAndRankDirectFeed,
  recordFeedSignal,
} from './feedIntelligence';
import {
  getCountryFeedProfile,
  getCountryFeedQuotaProfile,
  getStoredUserCountry,
  getYouTubePopularRegionCode,
  inferCountryFromAudioLanguage,
} from './countryCatalog';
import { isMotherlandServerAvailable } from './offlineVideoEngine';
import {
  filterPlayableVideos,
  isBrokenVideoItem,
  isValidYouTubeVideoId,
  isVideoPlayableCandidate,
} from './brokenVideoGuard';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';
const GOOGLE_AUTH_STORAGE_KEY = 'motherland_google_youtube_auth_v3';
const YT_DIRECT_POST_CACHE_KEY = 'motherland_yt_direct_posts_cache_v1';
const YT_DIRECT_SHORTS_CACHE_KEY = 'motherland_yt_direct_shorts_cache_v1';
const YT_DIRECT_LIVE_CACHE_KEY = 'motherland_yt_direct_live_cache_v1';
const YT_CREATOR_LIVE_CACHE_KEY = 'motherland_yt_creator_live_cache_v3';
const YT_SEARCH_BACKOFF_KEY = 'motherland_yt_search_backoff_v1';

const NEWS_TV_BROADCAST_PATTERN =
  /\b(news|tv|television|telecast|bulletin|headlines?|breaking|live tv|24\/7 news|24x7 news|somoy|jamuna|ekattor|independent tv|channel 24|channel i|atn|desh tv|dbc|gtv|nagorik|maasranga|boishakhi|rtv|ntv|etv|bbc|cnn|al jazeera|reuters|fox news|sky news|msnbc|cnbc|ndtv|aaj tak|abp|zee news|republic|india today|news18|times now|wion|24 ghanta|kolkata tv|ananda|banglavision|mohona|mytv|bijoy|satv|asian tv|deepto|dhaka post|prothom alo|jugantor|kaler kantho|press conference|parliament)\b|সংবাদ|খবর|নিউজ|টিভি|শিরোনাম|ব্রেকিং|লাইভ টিভি|সমাচার|समाचार|न्यूज़|लाइव टीवी|ताज़ा/i;

const PASSIVE_OR_BOT_STREAM_PATTERN =
  /\b(24\/7|24x7|24\s*hours|lo-fi|lofi|chill beats|study beats|relaxing music|sleep music|ambient|live cam|webcam|cctv|traffic cam|bird cam|aquarium|fireplace|rain sounds|white noise|radio|fm|nonstop|playlist|highlights|reruns?|rebroadcast|dashcam|weather cam|scanner)\b/i;

function isNewsOrTvBroadcast(input: {
  categoryId?: string;
  title?: string;
  description?: string;
  channelTitle?: string;
}): boolean {
  const cat = String(input.categoryId || '');
  if (cat === '25' || cat === '10') return true;
  const combined = `${input.channelTitle || ''} ${input.title || ''} ${(input.description || '').slice(0, 220)}`;
  return NEWS_TV_BROADCAST_PATTERN.test(combined) || PASSIVE_OR_BOT_STREAM_PATTERN.test(combined);
}

function isSearchInQuotaBackoff(): boolean {
  try {
    const until = Number(localStorage.getItem(YT_SEARCH_BACKOFF_KEY) || '0');
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function markSearchQuotaBackoff(minutes = 12): void {
  searchProbeVerifiedOk = false;
  try {
    localStorage.setItem(YT_SEARCH_BACKOFF_KEY, String(Date.now() + minutes * 60 * 1000));
  } catch {
    // ignore
  }
}

let searchProbeVerifiedOk = false;
let activeSearchProbePromise: Promise<boolean> | null = null;

interface CachedChannelMeta {
  avatar: string;
  subscriberCount: string;
  title?: string;
  cachedAt: number;
}

const channelMetaCache = new Map<string, CachedChannelMeta>();
const CHANNEL_CACHE_TTL_MS = 30 * 60 * 1000;

function hashSeedStr(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normalizeCategoryKey(raw?: string): string {
  const cat = String(raw || 'all').trim().toLowerCase();
  if (!cat || cat === 'home' || cat === 'explore' || cat === 'for_you' || cat === 'mixed') {
    return 'all';
  }
  if (cat === 'bangladesh') return 'bangla';
  return cat;
}

function b64UrlEncode(str: string): string {
  try {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

function b64UrlDecode(str: string): string {
  try {
    const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

interface DirectCursor {
  mode: 'api_chart' | 'api_search' | 'catalog';
  qIdx: number;
  rIdx: number;
  chartIdx: number;
  pageToken: string;
  offset: number;
}

function encodeCursor(c: DirectCursor): string {
  return 'ytd_' + b64UrlEncode(JSON.stringify(c));
}

function decodeCursor(raw: string): DirectCursor | null {
  if (!raw || !raw.startsWith('ytd_')) return null;
  try {
    const parsed = JSON.parse(b64UrlDecode(raw.slice(4)));
    if (parsed && typeof parsed === 'object') {
      return {
        mode: parsed.mode === 'api_chart' || parsed.mode === 'catalog' ? parsed.mode : 'api_search',
        qIdx: Number(parsed.qIdx) || 0,
        rIdx: Number(parsed.rIdx) || 0,
        chartIdx: Number(parsed.chartIdx) || 0,
        pageToken: typeof parsed.pageToken === 'string' ? parsed.pageToken : '',
        offset: Number(parsed.offset) || 0,
      };
    }
  } catch {
    // ignore malformed cursor
  }
  return null;
}

export function getClientGoogleOAuthToken(): string {
  try {
    const raw = localStorage.getItem(GOOGLE_AUTH_STORAGE_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    if (parsed?.accessToken && (!parsed.expiresAt || Number(parsed.expiresAt) > Date.now())) {
      return String(parsed.accessToken);
    }
  } catch {
    // ignore
  }
  return '';
}

export function parseIsoDurationToSeconds(iso?: string): number {
  if (!iso) return 0;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  return (
    parseInt(match[1] || '0', 10) * 3600 +
    parseInt(match[2] || '0', 10) * 60 +
    parseInt(match[3] || '0', 10)
  );
}

export function formatIsoDuration(iso?: string): string {
  const totalSec = parseIsoDurationToSeconds(iso);
  if (totalSec <= 0) return '0:00';
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatSubscriberLabel(rawCount?: string | number | null): string {
  const n = Number(rawCount);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M subscribers`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K subscribers`;
  return `${n.toLocaleString()} subscribers`;
}

function classifyCategory(title: string, description: string, ytCatId?: string): { categoryId: string; categoryLabel: string } {
  const cls = classifyVideoContent({
    title,
    description,
    youtubeCategoryId: ytCatId,
  });
  return { categoryId: cls.categoryId, categoryLabel: cls.categoryLabel };
}

function isShortLikeVideo(item: {
  durationSeconds?: number;
  title?: string;
  description?: string;
  tags?: string[];
}): boolean {
  const dur = Number(item.durationSeconds || 0);
  if (dur > 0 && dur <= 180) return true;
  const text = `${item.title || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
  if (/#shorts?\b|\byoutube shorts\b|\breels?\b/.test(text)) return true;
  return false;
}

function isDirectYouTubeRawPlayable(rawItem: any, userCountry = 'BD'): boolean {
  const vid = String(rawItem?.id || '').trim();
  if (!isValidYouTubeVideoId(vid)) return false;
  const title = String(rawItem?.snippet?.title || '').trim();
  if (/^(?:\[?(?:private|deleted|unavailable)\s+video\]?|unavailable)$/i.test(title)) {
    return false;
  }
  if (isBrokenVideoItem({ id: vid, youtubeId: vid, title })) {
    return false;
  }
  const st = rawItem?.status;
  if (st) {
    if (st.embeddable === false) return false;
    if (st.privacyStatus && String(st.privacyStatus).toLowerCase() !== 'public') return false;
    if (st.uploadStatus && !['processed', 'uploaded'].includes(String(st.uploadStatus).toLowerCase())) {
      return false;
    }
  }
  const rr = rawItem?.contentDetails?.regionRestriction;
  if (rr) {
    const cc = (userCountry || 'BD').toUpperCase();
    const blocked: string[] = Array.isArray(rr.blocked) ? rr.blocked : [];
    if (blocked.includes(cc) || blocked.includes('BD')) return false;
    const allowed: string[] = Array.isArray(rr.allowed) ? rr.allowed : [];
    if (allowed.length > 0 && !allowed.includes(cc) && !allowed.includes('BD')) return false;
  }
  return true;
}

async function callYouTubeDirectApi(
  endpoint: string,
  params: Record<string, string>,
  signal?: AbortSignal,
  oauthToken?: string,
  timeoutMs = 5000
): Promise<any> {
  const isPublicSearch = endpoint === 'search' && !oauthToken;
  if (isPublicSearch && isSearchInQuotaBackoff()) {
    const bErr: any = new Error('YouTube search quota backoff active');
    bErr.status = 429;
    throw bErr;
  }

  let isProbeOwner = false;
  let resolveProbe: ((ok: boolean) => void) | null = null;
  if (isPublicSearch && !searchProbeVerifiedOk) {
    if (activeSearchProbePromise) {
      const ok = await activeSearchProbePromise;
      if (!ok || isSearchInQuotaBackoff()) {
        const bErr: any = new Error('YouTube search quota backoff active');
        bErr.status = 429;
        throw bErr;
      }
    } else {
      isProbeOwner = true;
      activeSearchProbePromise = new Promise<boolean>((resolve) => {
        resolveProbe = resolve;
      });
    }
  }

  const finishProbe = (ok: boolean) => {
    if (!isProbeOwner) return;
    if (ok) searchProbeVerifiedOk = true;
    resolveProbe?.(ok);
    activeSearchProbePromise = null;
  };

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, v);
    }
  }
  const headers: Record<string, string> = {};
  let requestUrl: string;
  let fetchOpts: RequestInit;
  if (oauthToken) {
    headers.Authorization = `Bearer ${oauthToken}`;
    requestUrl = `${YT_API_BASE}/${endpoint}?${qs.toString()}`;
    fetchOpts = { headers };
  } else {
    requestUrl = `/api/youtube/v3/${endpoint}?${qs.toString()}`;
    fetchOpts = { headers, credentials: 'include' };
  }

  let controller: AbortController | null = null;
  let timeoutId: number | null = null;
  let timedOut = false;
  let effectiveSignal = signal;
  if (timeoutMs > 0 && typeof AbortController !== 'undefined') {
    controller = new AbortController();
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener('abort', () => controller?.abort(), { once: true });
      }
    }
    if (typeof window !== 'undefined') {
      timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller?.abort();
      }, timeoutMs);
    }
    effectiveSignal = controller.signal;
  }

  let res: Response;
  try {
    res = await fetch(requestUrl, { ...fetchOpts, signal: effectiveSignal });
  } catch (err: any) {
    finishProbe(false);
    if (timedOut && !signal?.aborted) {
      const tErr: any = new Error('YouTube request timed out');
      tErr.name = 'TimeoutError';
      tErr.isTimeout = true;
      throw tErr;
    }
    throw err;
  } finally {
    if (timeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(timeoutId);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = String(data?.error?.errors?.[0]?.reason || '');
    const msg = String(data?.error?.message || `YouTube API error (${res.status})`);
    if (
      res.status === 429 ||
      (res.status === 403 && /quota|rateLimit|dailyLimit/i.test(`${reason} ${msg}`))
    ) {
      markSearchQuotaBackoff(15);
    }
    finishProbe(false);
    const err: any = new Error(msg);
    err.status = res.status;
    err.reason = reason;
    err.youtubeError = data?.error;
    throw err;
  }
  finishProbe(true);
  return data;
}

async function fetchChannelMetaMapDirect(channelIds: string[], signal?: AbortSignal): Promise<Map<string, CachedChannelMeta>> {
  const result = new Map<string, CachedChannelMeta>();
  const now = Date.now();
  const missing: string[] = [];

  for (const rawId of channelIds) {
    const cid = String(rawId || '').trim();
    if (!cid || cid === 'yt' || cid === 'yt_live') continue;
    const cached = channelMetaCache.get(cid);
    if (cached && now - cached.cachedAt < CHANNEL_CACHE_TTL_MS) {
      result.set(cid, cached);
    } else if (!missing.includes(cid)) {
      missing.push(cid);
    }
  }

  for (let i = 0; i < missing.length; i += 45) {
    const batch = missing.slice(i, i + 45);
    try {
      const chData = await callYouTubeDirectApi(
        'channels',
        { part: 'snippet,statistics', id: batch.join(',') },
        signal,
        undefined,
        2400
      );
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
        channelMetaCache.set(ch.id, entry);
        result.set(ch.id, entry);
      }
    } catch {
      // Non-fatal: continue even if channel enrichment hits quota
    }
  }
  return result;
}

function mapVideoItem(rawItem: any, channelMap?: Map<string, CachedChannelMeta>) {
  const channelId = rawItem?.snippet?.channelId || '';
  const chMeta = channelId ? channelMap?.get(channelId) : undefined;
  const title = rawItem?.snippet?.title || 'YouTube Video';
  const description = rawItem?.snippet?.description || '';
  const cls = classifyCategory(title, description, rawItem?.snippet?.categoryId);
  return {
    id: rawItem.id,
    source: 'youtube' as const,
    youtubeId: rawItem.id,
    title,
    description,
    publishedAt: rawItem?.snippet?.publishedAt || new Date().toISOString(),
    channel: {
      id: channelId,
      title: rawItem?.snippet?.channelTitle || chMeta?.title || 'YouTube Creator',
      avatar: chMeta?.avatar || '',
      subscriberCount: chMeta?.subscriberCount || '',
      url: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
      isVerified: Boolean(rawItem?.snippet?.channelTitle),
    },
    thumbnailUrl:
      rawItem?.snippet?.thumbnails?.maxres?.url ||
      rawItem?.snippet?.thumbnails?.high?.url ||
      rawItem?.snippet?.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${rawItem.id}/hqdefault.jpg`,
    duration: formatIsoDuration(rawItem?.contentDetails?.duration),
    durationSeconds: parseIsoDurationToSeconds(rawItem?.contentDetails?.duration),
    stats: {
      views: Number(rawItem?.statistics?.viewCount) || 0,
      likes: Number(rawItem?.statistics?.likeCount) || 0,
      comments: Number(rawItem?.statistics?.commentCount) || 0,
    },
    categoryId: cls.categoryId,
    categoryLabel: cls.categoryLabel,
    countryCode:
      String(
        rawItem?._originRegion ||
          inferCountryFromAudioLanguage(
            rawItem?.snippet?.defaultAudioLanguage || rawItem?.snippet?.defaultLanguage
          ) ||
          ''
      )
        .trim()
        .toUpperCase() || undefined,
  };
}

function mapItemToPost(item: ReturnType<typeof mapVideoItem>): Post {
  const tags = [item.categoryLabel, 'YouTube'].filter(Boolean);
  return {
    id: `yt_${item.youtubeId}`,
    source: 'youtube',
    externalId: item.youtubeId,
    author: {
      id: item.channel.id || `yt_ch_${item.youtubeId}`,
      username: (item.channel.title || 'youtube').toLowerCase().replace(/[^a-z0-9]/g, '') || 'youtube',
      displayName: item.channel.title || 'YouTube',
      avatar: item.channel.avatar || '',
      isVerified: true,
      url: item.channel.url,
    },
    content: item.title,
    mediaType: 'video',
    mediaUrl: `https://www.youtube.com/watch?v=${item.youtubeId}`,
    embedUrl: `https://www.youtube-nocookie.com/embed/${item.youtubeId}?enablejsapi=1`,
    thumbnailUrl: item.thumbnailUrl,
    duration: item.duration,
    videoDuration: item.duration,
    mediaAspectRatio: '16:9',
    hashtags: tags,
    audience: 'public',
    stats: {
      likes: item.stats.likes || 0,
      comments: item.stats.comments || 0,
      shares: Math.max(0, Math.floor((item.stats.likes || 0) * 0.08)),
      views: item.stats.views || 0,
    },
    createdAt: item.publishedAt || new Date().toISOString(),
    ...(item.countryCode ? { countryCode: item.countryCode } : {}),
  } as Post;
}

function mapItemToShort(item: ReturnType<typeof mapVideoItem>): ShortVideo {
  return {
    id: item.youtubeId,
    source: 'youtube',
    youtubeId: item.youtubeId,
    videoUrl: '',
    durationSeconds: item.durationSeconds || 45,
    thumbnailUrl: item.thumbnailUrl,
    title: item.title,
    caption: item.description || item.title,
    hashtags: ['Shorts', item.categoryLabel || 'Trending'],
    creator: {
      id: item.channel.id,
      name: item.channel.title,
      username: (item.channel.title || 'creator').toLowerCase().replace(/\s+/g, ''),
      avatar: item.channel.avatar || '',
      isVerified: true,
    },
    stats: {
      views: item.stats.views || 0,
      likes: item.stats.likes || 0,
      comments: item.stats.comments || 0,
      shares: 0,
    },
    createdAt: item.publishedAt || new Date().toISOString(),
    ...(item.countryCode ? { countryCode: item.countryCode } : {}),
  };
}

function readLocalCache<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalCache<T extends { id: string }>(key: string, items: T[]): void {
  try {
    if (!items.length) return;
    const prev = readLocalCache<T>(key);
    const map = new Map<string, T>();
    for (const it of items) map.set(it.id, it);
    for (const old of prev) if (!map.has(old.id)) map.set(old.id, old);
    localStorage.setItem(key, JSON.stringify(Array.from(map.values()).slice(0, 60)));
  } catch {
    // ignore quota errors
  }
}

function getFallbackLongPool(
  category = 'all',
  options?: {
    seed?: string;
    excludeIds?: Set<string>;
    hardExcludeIds?: Set<string>;
    isShorts?: boolean;
    strictExclude?: boolean;
    minDurationSec?: number;
  }
) {
  const suppressedSet = getSuppressedVideoIdsSet();
  const minDur = options?.minDurationSec ?? (options?.isShorts ? 0 : 121);
  const cachedLong = readLocalCache<ReturnType<typeof mapVideoItem>>(YT_DIRECT_POST_CACHE_KEY);
  const cachedShorts = options?.isShorts
    ? readLocalCache<ReturnType<typeof mapVideoItem>>(YT_DIRECT_SHORTS_CACHE_KEY)
    : [];
  const fromCatalog = VERIFIED_YOUTUBE_VIDEOS.map((v) => {
    const cls = classifyVideoContent({
      title: v.title,
      description: v.description || v.title,
      tags: v.tags || [],
      channelTitle: v.creatorName,
    });
    return {
      id: v.videoId,
      source: 'youtube' as const,
      youtubeId: v.videoId,
      title: v.title,
      description: v.description || v.title,
      publishedAt: v.publishedAt || new Date().toISOString(),
      channel: {
        id: v.sourceMetadata?.channelId || `ch_${v.videoId}`,
        title: v.creatorName,
        avatar: '',
        subscriberCount: '',
        url: v.creatorHandle ? `https://www.youtube.com/${v.creatorHandle}` : undefined,
        isVerified: true,
      },
      thumbnailUrl: v.thumbnailUrl,
      duration: v.duration || '4:15',
      durationSeconds: (() => {
        const parts = String(v.duration || '4:15').split(':').map(Number);
        if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
          return parts[0] * 60 + parts[1];
        }
        if (parts.length === 3 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && Number.isFinite(parts[2])) {
          return parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
        return 255;
      })(),
      stats: { views: 120000, likes: 4800, comments: 210 },
      categoryId: cls.categoryId,
      categoryLabel: cls.categoryLabel,
      countryCode: inferCountryFromAudioLanguage(cls.language),
      tags: v.tags || [],
    };
  });

  const mergedMap = new Map<string, ReturnType<typeof mapVideoItem> & { tags?: string[] }>();
  for (const c of cachedShorts) mergedMap.set(c.id, c);
  for (const c of cachedLong) if (!mergedMap.has(c.id)) mergedMap.set(c.id, c);
  for (const v of fromCatalog) if (!mergedMap.has(v.id)) mergedMap.set(v.id, v);

  const hardExcl = options?.hardExcludeIds;
  let pool = Array.from(mergedMap.values()).filter(
    (it) =>
      !suppressedSet.has(it.id) &&
      !suppressedSet.has(it.youtubeId) &&
      (!hardExcl || !isIdInExclusionSet(hardExcl, it.id, it.youtubeId)) &&
      !isBrokenVideoItem(it) &&
      isVideoPlayableCandidate(it) &&
      (options?.isShorts
        ? it.durationSeconds > 0 && it.durationSeconds <= 180
        : minDur >= 121
          ? it.durationSeconds >= minDur
          : !isShortLikeVideo(it) && (minDur <= 0 || it.durationSeconds >= minDur))
  );
  const normCat = normalizeCategoryKey(category);
  const isMixed = Boolean(options?.isShorts) || normCat === 'all' || normCat === 'trending' || normCat === 'shorts';

  if (!isMixed) {
    const filtered = pool.filter((it) => {
      const titleLower = it.title.toLowerCase();
      const descLower = (it.description || '').toLowerCase();
      const catLow = String(it.categoryId || '').toLowerCase();
      const tagsLower = Array.isArray((it as any).tags)
        ? (it as any).tags.map((t: string) => String(t).toLowerCase())
        : [];
      if (normCat === 'bangla') {
        return (
          catLow.includes('bangla') ||
          titleLower.includes('bangla') ||
          titleLower.includes('bangladesh') ||
          titleLower.includes('kolkata') ||
          /[\u0980-\u09FF]/.test(it.title) ||
          tagsLower.some((t: string) => t.includes('bangla') || t.includes('bangladesh'))
        );
      }
      if (normCat === 'hindi') {
        return (
          titleLower.includes('hindi') ||
          titleLower.includes('india') ||
          titleLower.includes('nepal') ||
          titleLower.includes('bollywood') ||
          /[\u0900-\u097F]/.test(it.title) ||
          tagsLower.some((t: string) => t.includes('hindi') || t.includes('india') || t.includes('nepal'))
        );
      }
      if (normCat === 'music') {
        return (
          catLow.includes('music') ||
          tagsLower.some((t: string) => t.includes('music') || t.includes('song')) ||
          titleLower.includes('song') ||
          descLower.includes('song')
        );
      }
      return (
        catLow === normCat ||
        catLow.includes(normCat) ||
        titleLower.includes(normCat) ||
        tagsLower.some((t: string) => t.includes(normCat))
      );
    });
    if (filtered.length >= 2) pool = filtered;
  }

  const seed = options?.seed || `${getSessionSeed()}_${normCat}_fb`;
  const excludeIds = options?.excludeIds;
  const freshPool = excludeIds && excludeIds.size > 0
    ? pool.filter((it) => !isIdInExclusionSet(excludeIds, it.id, it.youtubeId))
    : pool;
  if (options?.strictExclude) {
    return scoreAndRankDirectFeed(freshPool, {
      seed: `${seed}_fresh`,
      excludeIds,
    });
  }
  const seenPool = excludeIds && excludeIds.size > 0
    ? pool.filter((it) => isIdInExclusionSet(excludeIds, it.id, it.youtubeId))
    : [];

  const rankedFresh = scoreAndRankDirectFeed(freshPool, {
    seed: `${seed}_fresh`,
    excludeIds,
  });
  const rankedSeen = scoreAndRankDirectFeed(seenPool, {
    seed: `${seed}_seen`,
    excludeIds: new Set(),
  });
  return [...rankedFresh, ...rankedSeen];
}

function getFallbackLiveStreams(q = ''): LongVideo[] {
  const cleanQ = q.trim().toLowerCase();
  const cachedCreators = readLocalCache<LongVideo>(YT_CREATOR_LIVE_CACHE_KEY).filter(
    (v) =>
      !isBrokenVideoItem(v) &&
      isVideoPlayableCandidate(v) &&
      !isNewsOrTvBroadcast({
        title: v.title,
        description: v.description,
        channelTitle: v.channel?.title,
      })
  );

  // For Home / creator discovery (empty q), never inject corporate news/TV channels
  if (!cleanQ) {
    if (cachedCreators.length <= 1) return cachedCreators;
    const shift = hashSeedStr(getSessionSeed()) % cachedCreators.length;
    return [...cachedCreators.slice(shift), ...cachedCreators.slice(0, shift)];
  }

  // Only include BD_YOUTUBE_LIVE_CHANNELS if user explicitly typed a search query matching one
  const curatedFallback: LongVideo[] = BD_YOUTUBE_LIVE_CHANNELS.filter((c) => Boolean(c.fallbackLiveVideoId)).map(
    (c) => ({
      id: c.fallbackLiveVideoId!,
      source: 'youtube',
      youtubeId: c.fallbackLiveVideoId!,
      title: `${c.name} Live`,
      description: `${c.name} live stream.`,
      duration: 'LIVE',
      isLive: true,
      thumbnailUrl: `https://i.ytimg.com/vi/${c.fallbackLiveVideoId}/hqdefault.jpg`,
      videoUrl: `https://www.youtube.com/watch?v=${c.fallbackLiveVideoId}`,
      channel: {
        id: c.youtubeChannelId || c.id,
        title: c.name,
        avatar: c.logo || '',
        isVerified: true,
      },
      stats: { views: 25000, likes: 1200, comments: 85 },
      publishedAt: new Date().toISOString(),
      tags: ['LIVE', ...c.categories],
    })
  );
  const all = [...cachedCreators, ...curatedFallback];
  return all.filter(
    (v) =>
      v.title.toLowerCase().includes(cleanQ) ||
      v.channel.title.toLowerCase().includes(cleanQ) ||
      (v.tags || []).some((t) => t.toLowerCase().includes(cleanQ))
  );
}

export const directYouTubeService = {
  async getStatus(): Promise<{
    configured: boolean;
    quotaExceeded: boolean;
    connected: boolean;
    valid?: boolean;
    testSuccess?: boolean;
    message?: string;
    directYouTubeMode: boolean;
    keyPreview: string;
  }> {
    try {
      const res = await fetch('/api/youtube/status', { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      const configured = Boolean(data?.configured);
      const valid = Boolean(data?.valid !== false && data?.testSuccess !== false && configured);
      const quota = String(data?.errorReason || data?.message || '').toLowerCase().includes('quota');
      return {
        configured,
        quotaExceeded: quota,
        connected: valid,
        valid,
        testSuccess: Boolean(data?.testSuccess),
        message: data?.message,
        directYouTubeMode: false,
        keyPreview: '',
      };
    } catch {
      return {
        configured: false,
        quotaExceeded: false,
        connected: false,
        valid: false,
        testSuccess: false,
        directYouTubeMode: false,
        keyPreview: '',
      };
    }
  },

  async setApiKey(
    apiKey: string
  ): Promise<{ success: boolean; keyPreview: string; message?: string; error?: string }> {
    const clean = String(apiKey || '').trim();
    setActiveYouTubeApiKey('');
    if (!clean || clean.length < 10) {
      throw new Error('Please enter a valid YouTube Data API v3 Key');
    }
    const res = await fetch('/api/youtube/set-key', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: clean }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || data?.message || 'Only the verified Owner account can update the Vault YouTube API key.');
    }
    return {
      success: true,
      keyPreview: '',
      message: data?.message || 'YouTube API Key verified and locked inside the Owner Vault.',
    };
  },

  async searchVideos(
    query: string,
    pageToken = '',
    maxResults = 15,
    videoDuration = '',
    options?: { continuous?: boolean; signal?: AbortSignal }
  ): Promise<{
    items: any[];
    nextPageToken: string | null;
    prevPageToken?: string | null;
    quotaFallback?: boolean;
    message?: string;
  }> {
    const clean = String(query || '').trim() || 'Bangladesh trending 4K';
    if (!pageToken && clean.length >= 2) {
      recordFeedSignal({ signalType: 'search', searchQuery: clean });
    }
    const baseTokens = clean.split(/\s+/).filter(Boolean).slice(0, 4).join(' ');
    const queryChain = [clean, `${baseTokens} full video`, `${baseTokens} documentary`, `${baseTokens} 2025`];

    let qIdx = 0;
    let ytToken = pageToken || '';
    if (pageToken.startsWith('ytds_')) {
      try {
        const parsed = JSON.parse(b64UrlDecode(pageToken.slice(5)));
        qIdx = Number(parsed?.qIdx) || 0;
        ytToken = String(parsed?.pt || '');
      } catch {
        // ignore
      }
    }

    const activeQuery = queryChain[qIdx % queryChain.length] || clean;
    try {
      if (isSearchInQuotaBackoff()) {
        throw new Error('QUOTA_BACKOFF');
      }
      const searchParams: Record<string, string> = {
        part: 'snippet',
        q: activeQuery,
        type: 'video',
        maxResults: String(Math.min(25, Math.max(5, maxResults))),
        safeSearch: 'moderate',
      };
      if (ytToken) searchParams.pageToken = ytToken;
      if (videoDuration) searchParams.videoDuration = videoDuration;

      const searchData = await callYouTubeDirectApi('search', searchParams, options?.signal);
      const videoIds = (searchData.items || [])
        .map((it: any) => it?.id?.videoId)
        .filter(Boolean);

      let mapped: any[] = [];
      if (videoIds.length > 0) {
        const statsData = await callYouTubeDirectApi(
          'videos',
          { part: 'snippet,contentDetails,statistics,status', id: videoIds.slice(0, 25).join(',') },
          options?.signal
        );
        const cc = getStoredUserCountry() || 'BD';
        const playableRaw = (statsData.items || []).filter((v: any) => isDirectYouTubeRawPlayable(v, cc));
        const channelIds = playableRaw.map((v: any) => v.snippet?.channelId).filter(Boolean);
        const chMap = await fetchChannelMetaMapDirect(channelIds, options?.signal);
        mapped = filterPlayableVideos(playableRaw.map((v: any) => mapVideoItem(v, chMap)));
        writeLocalCache(YT_DIRECT_POST_CACHE_KEY, mapped);
      }

      let nextToken: string | null = null;
      if (searchData.nextPageToken) {
        nextToken = options?.continuous
          ? 'ytds_' + b64UrlEncode(JSON.stringify({ qIdx, pt: searchData.nextPageToken }))
          : searchData.nextPageToken;
      } else if (options?.continuous && qIdx + 1 < queryChain.length) {
        nextToken = 'ytds_' + b64UrlEncode(JSON.stringify({ qIdx: qIdx + 1, pt: '' }));
      }

      return {
        items: mapped,
        nextPageToken: nextToken,
        prevPageToken: searchData.prevPageToken || null,
        quotaFallback: false,
      };
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      const lower = clean.toLowerCase();
      const pool = getFallbackLongPool('all').filter(
        (v) =>
          v.title.toLowerCase().includes(lower) ||
          v.channel.title.toLowerCase().includes(lower) ||
          v.description.toLowerCase().includes(lower)
      );
      const resultPool = pool;
      return {
        items: resultPool.slice(0, maxResults),
        nextPageToken: null,
        quotaFallback: true,
      };
    }
  },

  async getVideosByIds(ids: string, signal?: AbortSignal): Promise<{ items: any[] }> {
    const cleanIds = String(ids || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => isValidYouTubeVideoId(s) && !isBrokenVideoItem({ id: s, youtubeId: s }))
      .slice(0, 50);
    if (!cleanIds.length) return { items: [] };
    try {
      const data = await callYouTubeDirectApi(
        'videos',
        { part: 'snippet,contentDetails,statistics,status', id: cleanIds.join(',') },
        signal
      );
      const cc = getStoredUserCountry() || 'BD';
      const playableRaw = (data.items || []).filter((it: any) => isDirectYouTubeRawPlayable(it, cc));
      const chIds = playableRaw.map((it: any) => it.snippet?.channelId).filter(Boolean);
      const chMap = await fetchChannelMetaMapDirect(chIds, signal);
      return {
        items: filterPlayableVideos(playableRaw.map((it: any) => mapVideoItem(it, chMap))),
      };
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      const pool = getFallbackLongPool('all');
      return {
        items: pool.filter((it) => cleanIds.includes(it.youtubeId)),
      };
    }
  },

  async getFeed(options: {
    type?: 'long' | 'shorts';
    bucket?: 'home' | 'video' | 'shorts';
    category?: string;
    pageToken?: string;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
    excludeIds?: Set<string>;
    hardExcludeIds?: Set<string>;
    strictExclude?: boolean;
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
    const type = options.type === 'shorts' ? 'shorts' : 'long';
    const bucket = options.bucket || (type === 'shorts' ? 'shorts' : 'video');
    const strictExclude = options.strictExclude ?? type === 'shorts';
    const minDurationSec = options.minDurationSec ?? (type === 'long' && bucket === 'video' ? 121 : 0);
    const rawCategory = options.category || 'all';
    const category = normalizeCategoryKey(rawCategory);
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.min(25, Math.max(4, options.pageSize || 12));
    const sessionSeed = getSessionSeed();
    const isMixedFeed = type === 'shorts' || category === 'all' || category === 'trending';
    const suppressedSet = getSuppressedVideoIdsSet();
    const userCountry = getStoredUserCountry() || 'BD';
    const matchesBucketParity = (vid?: string | null) => {
      if (type !== 'long' || (bucket !== 'home' && bucket !== 'video')) return true;
      const clean = String(vid || '').trim();
      if (!clean) return false;
      let h = 2166136261;
      for (let i = 0; i < clean.length; i++) {
        h ^= clean.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const want = bucket === 'home' ? 0 : 1;
      return (h >>> 0) % 2 === want;
    };
    const isHardExcluded = (vid?: string | null) => {
      const norm = normalizeSuppressId(vid);
      if (!norm) return true;
      return (
        !matchesBucketParity(norm) ||
        isBrokenVideoItem({ id: vid, youtubeId: vid }) ||
        suppressedSet.has(norm) ||
        isIdInExclusionSet(options.hardExcludeIds, norm, vid)
      );
    };
    const isFilteredOut = (vid?: string | null) => {
      const norm = normalizeSuppressId(vid);
      if (!norm) return true;
      return (
        isHardExcluded(vid) ||
        isIdInExclusionSet(options.excludeIds, norm, vid)
      );
    };
    const passesLongDurationRule = (mapped: { durationSeconds: number; title?: string; tags?: string[] }) => {
      if (minDurationSec >= 121) {
        return mapped.durationSeconds >= minDurationSec;
      }
      if (bucket === 'home') {
        return mapped.durationSeconds > 60 && !isShortLikeVideo({ ...mapped, durationSeconds: 9999 });
      }
      return !isShortLikeVideo(mapped) && (minDurationSec <= 0 || mapped.durationSeconds >= minDurationSec);
    };
    const safeFetchChannelMeta = async (channelIds: string[]): Promise<Map<string, CachedChannelMeta> | undefined> => {
      if (!channelIds.length) return undefined;
      return Promise.race([
        fetchChannelMetaMapDirect(channelIds, options.signal),
        new Promise<Map<string, CachedChannelMeta> | undefined>((resolve) =>
          setTimeout(() => resolve(undefined), 1600)
        ),
      ]).catch(() => undefined);
    };

    if (!options.pageToken && page === 1) {
      bumpDirectDiscoveryRotation();
    }

    const regionOrder = getPreferredRegionOrder(
      `${sessionSeed}_${bucket}_${category}_${type}`,
      category,
      userCountry
    );
    const queryList = getPersonalizedDirectQueries({
      category,
      isShorts: type === 'shorts',
      seed: `${sessionSeed}_${bucket}_${category}_${type}`,
      country: userCountry,
      refreshGen: page - 1,
    });
    const seedNum = hashSeedStr(`${sessionSeed}_${bucket}_${category}_${type}`);
    const bucketShift = bucket === 'video' ? 3 : bucket === 'home' ? 1 : 0;

    let cursor: DirectCursor = decodeCursor(options.pageToken || '') || {
      mode: type !== 'shorts' && isMixedFeed ? 'api_chart' : (isSearchInQuotaBackoff() ? 'api_chart' : 'api_search'),
      qIdx: (seedNum + bucketShift * 2) % Math.max(1, queryList.length),
      rIdx: 0,
      chartIdx: (seedNum + bucketShift * 3) % YOUTUBE_CHART_CATEGORY_IDS.length,
      pageToken: '',
      offset: 0,
    };

    const seen = new Set<string>();
    const items: any[] = [];
    let quotaExceeded = false;
    let attempts = 0;
    const maxAttempts = isMixedFeed ? 2 : 2;

    try {
      const inferOriginFromSearch = (q: string): string | undefined => {
        const lower = q.toLowerCase();
        const activeProf = getCountryFeedProfile(userCountry);
        if (
          lower.includes(activeProf.name.toLowerCase()) ||
          activeProf.queries.some((cq) => cq.toLowerCase() === lower) ||
          activeProf.shortsQueries.some((sq) => sq.toLowerCase() === lower) ||
          activeProf.keywords.some((kw) => lower.includes(kw.toLowerCase()))
        ) {
          return userCountry;
        }
        if (/[\u4E00-\u9FFF]/.test(q) || /\b(china|chinese|cpop|mandarin|douyin|bilibili)\b/.test(lower)) return 'CN';
        if (/[\u3040-\u30FF]/.test(q) || /\b(japan|japanese|jpop|tokyo|osaka|anime)\b/.test(lower)) return 'JP';
        if (/[\uAC00-\uD7AF]/.test(q) || /\b(korea|korean|kpop|seoul|kdrama)\b/.test(lower)) return 'KR';
        if (/[\u0980-\u09FF]/.test(q) || /\b(bangladesh|bangla|dhaka|sylhet)\b/.test(lower)) return 'BD';
        if (/\b(india|indian|hindi|bollywood|kolkata|mumbai|delhi|tamil|telugu)\b/.test(lower)) return 'IN';
        if (/\b(pakistan|pakistani|urdu|lahore|karachi|islamabad)\b/.test(lower)) return 'PK';
        if (/\b(nepal|nepali|kathmandu)\b/.test(lower)) return 'NP';
        return undefined;
      };

      if (isMixedFeed && type === 'long' && cursor.mode === 'api_chart') {
        const quotaProfile = getCountryFeedQuotaProfile(userCountry);
        const diverseChartCats = ['10', '23', '28', '24', '17', '20', '25', '1'];
        const primaryReg = regionOrder[0] || userCountry;
        const secondaryReg =
          regionOrder[1 + (cursor.rIdx % Math.max(1, regionOrder.length - 1))] ||
          regionOrder[1] ||
          'IN';
        const chartRegs =
          quotaProfile.ownShare >= 0.70
            ? [primaryReg, primaryReg, primaryReg, secondaryReg]
            : [primaryReg, primaryReg, secondaryReg];
        const chartPromises = chartRegs.map((reg, offset) => {
          const catCode = diverseChartCats[(cursor.chartIdx + offset * 2) % diverseChartCats.length] || '10';
          const apiRegionCode = getYouTubePopularRegionCode(reg);
          return callYouTubeDirectApi(
            'videos',
            {
              part: 'snippet,contentDetails,statistics,status',
              chart: 'mostPopular',
              regionCode: apiRegionCode,
              videoCategoryId: catCode,
              maxResults: '14',
            },
            options.signal,
            undefined,
            3200
          ).then((res) => ({
            ...res,
            items: (res?.items || []).map((it: any) => ({ ...it, _originRegion: reg })),
          }));
        });

        const searchQueries = [
          queryList[cursor.qIdx % Math.max(1, queryList.length)] || 'Dhaka Old Town street food tour',
        ];
        const searchPromise = isSearchInQuotaBackoff()
          ? Promise.resolve({ items: [] })
          : Promise.allSettled(
              searchQueries.map((sq) =>
                callYouTubeDirectApi(
                  'search',
                  {
                    part: 'snippet',
                    q: sq,
                    type: 'video',
                    videoDuration: minDurationSec >= 121 ? 'medium' : 'any',
                    maxResults: '14',
                    safeSearch: 'moderate',
                  },
                  options.signal,
                  undefined,
                  2800
                ).then((res) => ({ res, originRegion: inferOriginFromSearch(sq) }))
              )
            )
              .then(async (searchSettled) => {
                const ids: string[] = [];
                const originByVid = new Map<string, string>();
                for (const sr of searchSettled) {
                  if (sr.status === 'fulfilled') {
                    for (const it of sr.value?.res?.items || []) {
                      const vid = it?.id?.videoId;
                      if (vid && !isFilteredOut(vid) && !ids.includes(vid)) {
                        ids.push(vid);
                        if (sr.value.originRegion) originByVid.set(vid, sr.value.originRegion);
                      }
                    }
                  } else if (
                    sr.reason?.status === 429 ||
                    sr.reason?.status === 403 ||
                    /quota|rateLimit/i.test(String(sr.reason?.message || sr.reason?.reason || ''))
                  ) {
                    markSearchQuotaBackoff(15);
                  }
                }
                if (!ids.length) return { items: [] };
                const vidRes = await callYouTubeDirectApi(
                  'videos',
                  { part: 'snippet,contentDetails,statistics,status', id: ids.slice(0, 20).join(',') },
                  options.signal,
                  undefined,
                  2600
                );
                return {
                  ...vidRes,
                  items: (vidRes?.items || []).map((it: any) =>
                    originByVid.has(it.id) ? { ...it, _originRegion: originByVid.get(it.id) } : it
                  ),
                };
              })
              .catch((err: any) => {
                if (
                  err?.status === 429 ||
                  err?.status === 403 ||
                  /quota|rateLimit/i.test(String(err?.message || err?.reason || ''))
                ) {
                  markSearchQuotaBackoff(15);
                }
                return { items: [] };
              });

        const settled = await Promise.allSettled([...chartPromises, searchPromise]);
        const allRaw: any[] = [];
        for (const res of settled) {
          if (res.status === 'fulfilled') {
            for (const raw of res.value?.items || []) {
              if (isDirectYouTubeRawPlayable(raw, userCountry)) {
                allRaw.push(raw);
              }
            }
          } else {
            const err: any = res.reason;
            if (err?.name === 'AbortError') throw err;
            if (
              err?.status === 429 ||
              err?.status === 403 ||
              /quota|rateLimit/i.test(String(err?.message || err?.reason || ''))
            ) {
              quotaExceeded = true;
            }
          }
        }
        const chIds = allRaw.map((v: any) => v.snippet?.channelId).filter(Boolean);
        const chMap = await safeFetchChannelMeta(chIds);
        for (const raw of allRaw) {
          if (!raw?.id || seen.has(raw.id) || isFilteredOut(raw.id)) continue;
          const mapped = mapVideoItem(raw, chMap);
          if (!passesLongDurationRule(mapped)) continue;
          seen.add(raw.id);
          items.push(mapped);
        }
        // If unseen excludeIds filtered out every fetched video on Home/VideoSection, keep non-hard-excluded items as fallback
        if (items.length === 0 && bucket !== 'shorts') {
          for (const raw of allRaw) {
            if (!raw?.id || seen.has(raw.id) || isHardExcluded(raw.id)) continue;
            const mapped = mapVideoItem(raw, chMap);
            if (!passesLongDurationRule(mapped)) continue;
            seen.add(raw.id);
            items.push(mapped);
          }
        }
        cursor = {
          mode: 'api_chart',
          qIdx: (cursor.qIdx + 1) % Math.max(1, queryList.length),
          rIdx: (cursor.rIdx + 2) % regionOrder.length,
          chartIdx: (cursor.chartIdx + 3) % YOUTUBE_CHART_CATEGORY_IDS.length,
          pageToken: '',
          offset: 0,
        };
      } else if (type === 'shorts' && !isSearchInQuotaBackoff()) {
        // Pull 3 distinct personalized + regional Shorts categories per page in parallel
        const batchQueries = [0, 1, 2].map(
          (offset) => queryList[(cursor.qIdx + offset) % Math.max(1, queryList.length)]
        );
        const searchSettled = await Promise.allSettled(
          batchQueries.map((q) =>
            callYouTubeDirectApi(
              'search',
              {
                part: 'snippet',
                q,
                type: 'video',
                maxResults: '12',
                videoDuration: 'short',
                safeSearch: 'moderate',
              },
              options.signal,
              undefined,
              3200
            ).then((res) => ({ res, originRegion: inferOriginFromSearch(q) }))
          )
        );
        const candidateIds: string[] = [];
        const shortOriginByVid = new Map<string, string>();
        for (const res of searchSettled) {
          if (res.status === 'fulfilled') {
            for (const it of res.value?.res?.items || []) {
              const id = it?.id?.videoId;
              if (id && !seen.has(id) && !isFilteredOut(id) && !candidateIds.includes(id)) {
                candidateIds.push(id);
                if (res.value.originRegion) shortOriginByVid.set(id, res.value.originRegion);
              }
            }
          } else {
            const err: any = res.reason;
            if (err?.name === 'AbortError') throw err;
            if (
              err?.status === 429 ||
              err?.status === 403 ||
              /quota|rateLimit/i.test(String(err?.message || err?.reason || ''))
            ) {
              markSearchQuotaBackoff(15);
              quotaExceeded = true;
            }
          }
        }
        if (candidateIds.length > 0) {
          const vidData = await callYouTubeDirectApi(
            'videos',
            { part: 'snippet,contentDetails,statistics,status', id: candidateIds.slice(0, 32).join(',') },
            options.signal,
            undefined,
            3000
          );
          const playableRaw = (vidData.items || [])
            .filter((v: any) => isDirectYouTubeRawPlayable(v, userCountry))
            .map((v: any) =>
              shortOriginByVid.has(v.id) ? { ...v, _originRegion: shortOriginByVid.get(v.id) } : v
            );
          const chIds = playableRaw.map((v: any) => v.snippet?.channelId).filter(Boolean);
          const chMap = await safeFetchChannelMeta(chIds);
          for (const raw of playableRaw) {
            if (!raw?.id || seen.has(raw.id) || isFilteredOut(raw.id)) continue;
            const mapped = mapVideoItem(raw, chMap);
            if (mapped.durationSeconds <= 0 || mapped.durationSeconds > 180) continue;
            seen.add(raw.id);
            items.push(mapped);
          }
        }
        cursor = {
          mode: isSearchInQuotaBackoff() ? 'api_chart' : 'api_search',
          qIdx: (cursor.qIdx + batchQueries.length) % Math.max(1, queryList.length),
          rIdx: (cursor.rIdx + 1) % regionOrder.length,
          chartIdx: (cursor.chartIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
          pageToken: '',
          offset: 0,
        };
      }

      while (!quotaExceeded && items.length < pageSize && attempts < maxAttempts) {
        attempts++;
        if (cursor.mode === 'api_chart' || isSearchInQuotaBackoff()) {
          const region = regionOrder[cursor.rIdx % regionOrder.length] || userCountry;
          const catId = YOUTUBE_CHART_CATEGORY_IDS[cursor.chartIdx % YOUTUBE_CHART_CATEGORY_IDS.length] || '0';
          const data = await callYouTubeDirectApi(
            'videos',
            {
              part: 'snippet,contentDetails,statistics,status',
              chart: 'mostPopular',
              regionCode: getYouTubePopularRegionCode(region),
              videoCategoryId: catId,
              maxResults: String(Math.min(20, pageSize + 6)),
              pageToken: cursor.pageToken,
            },
            options.signal,
            undefined,
            3000
          );
          const playableRaw = (data.items || [])
            .filter((v: any) => isDirectYouTubeRawPlayable(v, userCountry))
            .map((v: any) => ({ ...v, _originRegion: region }));
          const chIds = playableRaw.map((v: any) => v.snippet?.channelId).filter(Boolean);
          const chMap = await safeFetchChannelMeta(chIds);
          for (const raw of playableRaw) {
            if (!raw?.id || seen.has(raw.id) || isFilteredOut(raw.id)) continue;
            const mapped = mapVideoItem(raw, chMap);
            if (type === 'shorts' && (mapped.durationSeconds <= 0 || mapped.durationSeconds > 180)) continue;
            if (type === 'long' && !passesLongDurationRule(mapped)) continue;
            seen.add(raw.id);
            items.push(mapped);
          }
          cursor = {
            mode: !isSearchInQuotaBackoff() && attempts % 2 === 1 ? 'api_search' : 'api_chart',
            qIdx: (cursor.qIdx + 1) % Math.max(1, queryList.length),
            rIdx: (cursor.rIdx + 1) % regionOrder.length,
            chartIdx: (cursor.chartIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
            pageToken: '',
            offset: 0,
          };
        } else {
          const q = queryList[cursor.qIdx % Math.max(1, queryList.length)] || 'Bangladesh trending 4K';
          const searchData = await callYouTubeDirectApi(
            'search',
            {
              part: 'snippet',
              q,
              type: 'video',
              maxResults: String(Math.min(20, pageSize + 6)),
              videoDuration: type === 'shorts' ? 'short' : (attempts % 2 === 0 ? 'long' : 'medium'),
              pageToken: cursor.pageToken,
              safeSearch: 'moderate',
            },
            options.signal,
            undefined,
            3000
          ).catch((err: any) => {
            if (
              err?.status === 429 ||
              err?.status === 403 ||
              /quota|rateLimit/i.test(String(err?.message || err?.reason || ''))
            ) {
              markSearchQuotaBackoff(15);
            }
            throw err;
          });
          const vids = (searchData.items || [])
            .map((it: any) => it?.id?.videoId as string | undefined)
            .filter(
              (id: string | undefined): id is string =>
                typeof id === 'string' && id.length > 0 && !seen.has(id) && !isFilteredOut(id)
            );

          if (vids.length > 0) {
            const vidData = await callYouTubeDirectApi(
              'videos',
              { part: 'snippet,contentDetails,statistics,status', id: vids.slice(0, 25).join(',') },
              options.signal,
              undefined,
              2800
            );
            const playableRaw = (vidData.items || []).filter((v: any) => isDirectYouTubeRawPlayable(v, userCountry));
            const chIds = playableRaw.map((v: any) => v.snippet?.channelId).filter(Boolean);
            const chMap = await safeFetchChannelMeta(chIds);
            for (const raw of playableRaw) {
              if (!raw?.id || seen.has(raw.id) || isFilteredOut(raw.id)) continue;
              const mapped = mapVideoItem(raw, chMap);
              if (type === 'shorts' && (mapped.durationSeconds <= 0 || mapped.durationSeconds > 180)) continue;
              if (type === 'long' && !passesLongDurationRule(mapped)) continue;
              seen.add(raw.id);
              items.push(mapped);
            }
          }

          cursor = {
            mode: isMixedFeed && type !== 'shorts' ? 'api_chart' : 'api_search',
            qIdx: (cursor.qIdx + 1) % Math.max(1, queryList.length),
            rIdx: (cursor.rIdx + 1) % regionOrder.length,
            chartIdx: (cursor.chartIdx + 1) % YOUTUBE_CHART_CATEGORY_IDS.length,
            pageToken: searchData.nextPageToken && !isMixedFeed ? searchData.nextPageToken : '',
            offset: 0,
          };
        }
      }
      if (items.length > 0) {
        writeLocalCache(type === 'shorts' ? YT_DIRECT_SHORTS_CACHE_KEY : YT_DIRECT_POST_CACHE_KEY, items);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      quotaExceeded = err?.status === 403 || /quota/i.test(String(err?.message || err?.reason || ''));
    }

    if (items.length === 0) {
      let pool = getFallbackLongPool(category, {
        seed: `${sessionSeed}_${bucket}_${category}_${type}_${page}`,
        excludeIds: options.excludeIds,
        hardExcludeIds: options.hardExcludeIds,
        isShorts: type === 'shorts',
        strictExclude,
        minDurationSec,
      }).filter((it) =>
        matchesBucketParity(it.youtubeId || it.id) &&
        (type === 'shorts'
          ? it.durationSeconds <= 180
          : minDurationSec > 0
            ? it.durationSeconds >= minDurationSec
            : true)
      );
      if (pool.length === 0) {
        // Relax same-bucket history while strictly preserving cross-section hardExcludeIds & watched suppression
        pool = getFallbackLongPool(category, {
          seed: `${sessionSeed}_${bucket}_${category}_${type}_${page}_relaxed`,
          excludeIds: options.excludeIds,
          hardExcludeIds: options.hardExcludeIds,
          isShorts: type === 'shorts',
          strictExclude: false,
          minDurationSec,
        }).filter((it) =>
          matchesBucketParity(it.youtubeId || it.id) &&
          (type === 'shorts'
            ? it.durationSeconds <= 180
            : minDurationSec > 0
              ? it.durationSeconds >= minDurationSec
              : true)
        );
      }
      const start = ((page - 1) * pageSize) % Math.max(1, pool.length);
      const slice = pool.slice(start, start + pageSize);
      const nextFallbackCursor = encodeCursor({
        mode: 'api_chart',
        qIdx: (cursor.qIdx + 2) % Math.max(1, queryList.length),
        rIdx: (cursor.rIdx + 1) % Math.max(1, regionOrder.length),
        chartIdx: (cursor.chartIdx + 2) % YOUTUBE_CHART_CATEGORY_IDS.length,
        pageToken: '',
        offset: start + pageSize,
      });
      return {
        items: slice,
        nextPageToken: nextFallbackCursor,
        page,
        hasMore: true,
        category,
        type,
        quotaExceeded,
      };
    }

    // Score & rank via exact Country Quota Tiers -> India -> Bangladesh -> Pakistan -> Nepal -> Non-English -> English
    const ranked = scoreAndRankDirectFeed(items, {
      limit: pageSize,
      page,
      excludeIds: options.excludeIds,
      seed: `${sessionSeed}_${category}_${type}_${page}`,
      country: userCountry,
    });

    const nextTok = encodeCursor(cursor);
    return {
      items: ranked,
      nextPageToken: nextTok,
      page,
      hasMore: true,
      category,
      type,
      quotaExceeded,
    };
  },

  async getDirectHomePosts(options: {
    page?: number;
    pageSize?: number;
    ytCursor?: string;
    signal?: AbortSignal;
    excludeIds?: Set<string>;
    hardExcludeIds?: Set<string>;
    strictExclude?: boolean;
  } = {}): Promise<{
    posts: Post[];
    nextYtCursor: string | null;
    quotaExceeded?: boolean;
  }> {
    const res = await this.getFeed({
      type: 'long',
      bucket: 'home',
      category: 'all',
      page: options.page || 1,
      pageSize: options.pageSize || 8,
      pageToken: options.ytCursor || '',
      signal: options.signal,
      excludeIds: options.excludeIds,
      hardExcludeIds: options.hardExcludeIds,
      strictExclude: options.strictExclude ?? true,
    });
    return {
      posts: res.items.map(mapItemToPost),
      nextYtCursor: res.nextPageToken,
      quotaExceeded: res.quotaExceeded,
    };
  },

  async getDirectShortsFeed(options: {
    page?: number;
    pageSize?: number;
    pageToken?: string;
    signal?: AbortSignal;
    excludeIds?: Set<string>;
  } = {}): Promise<{
    shorts: ShortVideo[];
    nextPageToken: string | null;
    hasMore: boolean;
    quotaExceeded?: boolean;
  }> {
    const res = await this.getFeed({
      type: 'shorts',
      bucket: 'shorts',
      category: 'shorts',
      page: options.page || 1,
      pageSize: options.pageSize || 12,
      pageToken: options.pageToken || '',
      signal: options.signal,
      excludeIds: options.excludeIds,
      strictExclude: true,
    });
    return {
      shorts: res.items.map(mapItemToShort),
      nextPageToken: res.nextPageToken,
      hasMore: res.hasMore,
      quotaExceeded: res.quotaExceeded,
    };
  },

  async getComments(
    videoId: string,
    pageToken = '',
    order = 'relevance'
  ): Promise<{
    commentsDisabled: boolean;
    message?: string;
    items: YouTubeCommentThread[];
    nextPageToken?: string | null;
  }> {
    try {
      const data = await callYouTubeDirectApi('commentThreads', {
        part: 'snippet,replies',
        videoId,
        maxResults: '20',
        order,
        pageToken,
      });
      const items: YouTubeCommentThread[] = (data.items || []).map((thread: any) => {
        const top = thread.snippet?.topLevelComment?.snippet;
        const repliesData = thread.replies?.comments || [];
        return {
          id: thread.id,
          authorDisplayName: top?.authorDisplayName || 'YouTube User',
          authorProfileImageUrl: top?.authorProfileImageUrl || '',
          authorChannelUrl: top?.authorChannelUrl || '',
          textDisplay: top?.textDisplay || top?.textOriginal || '',
          likeCount: Number(top?.likeCount) || 0,
          publishedAt: top?.publishedAt || new Date().toISOString(),
          totalReplyCount: Number(thread.snippet?.totalReplyCount) || 0,
          replies: repliesData.map((reply: any) => ({
            id: reply.id,
            authorDisplayName: reply.snippet?.authorDisplayName || 'User',
            authorProfileImageUrl: reply.snippet?.authorProfileImageUrl || '',
            textDisplay: reply.snippet?.textDisplay || '',
            likeCount: Number(reply.snippet?.likeCount) || 0,
            publishedAt: reply.snippet?.publishedAt || '',
          })),
        };
      });
      return {
        commentsDisabled: false,
        items,
        nextPageToken: data.nextPageToken || null,
      };
    } catch (err: any) {
      if (err?.reason === 'commentsDisabled' || /disabled/i.test(String(err?.message || ''))) {
        return {
          commentsDisabled: true,
          message: 'Comments are disabled on this YouTube video.',
          items: [],
        };
      }
      // Optional MOTHERLAND backend comment fallback ONLY when backend is already awake
      if (isMotherlandServerAvailable()) {
        try {
          const qs = new URLSearchParams({ videoId, order });
          if (pageToken) qs.set('pageToken', pageToken);
          const resp = await fetch(`/api/youtube/comments?${qs.toString()}`);
          if (resp.ok) {
            const fallback = await resp.json();
            if (fallback && (Array.isArray(fallback.items) || fallback.commentsDisabled)) {
              return {
                commentsDisabled: Boolean(fallback.commentsDisabled),
                message: fallback.message,
                items: Array.isArray(fallback.items) ? fallback.items : [],
                nextPageToken: fallback.nextPageToken || null,
              };
            }
          }
        } catch {
          // ignore network fallback error
        }
      }
      return {
        commentsDisabled: false,
        message: err?.message,
        items: [],
      };
    }
  },

  async searchLiveBroadcastDirect(query: string, youtubeChannelId?: string): Promise<{
    videoId: string;
    title: string;
    channelAvatar?: string;
  } | null> {
    if (!isSearchInQuotaBackoff()) {
      try {
        const params: Record<string, string> = {
          part: 'snippet',
          eventType: 'live',
          type: 'video',
          maxResults: '4',
        };
        if (youtubeChannelId && youtubeChannelId.startsWith('UC')) {
          params.channelId = youtubeChannelId;
        } else {
          params.q = query;
        }
        const res = await callYouTubeDirectApi('search', params);
        const first = (res.items || []).find((it: any) => Boolean(it?.id?.videoId));
        if (first?.id?.videoId) {
          return {
            videoId: first.id.videoId,
            title: first.snippet?.title || query,
            channelAvatar: first.snippet?.thumbnails?.medium?.url || '',
          };
        }
      } catch {
        // Fallback to channel uploads if live search quota limited
      }
    }
    if (youtubeChannelId && youtubeChannelId.startsWith('UC')) {
      try {
        const profile = await this.getChannelProfile(youtubeChannelId);
        const latest = profile.videos?.[0];
        if (latest) {
          return {
            videoId: latest.youtubeId || latest.id,
            title: latest.title,
            channelAvatar: profile.channel.avatar,
          };
        }
      } catch {
        // Ignore and let caller use verified fallback ID
      }
    }
    return null;
  },

  async getLiveStreams(pageToken = '', q = ''): Promise<{
    items: LongVideo[];
    nextPageToken?: string | null;
    requiresApiKey?: boolean;
    error?: string;
    message?: string;
  }> {
    const creatorLiveTopics: Array<{ q: string; order: 'date' | 'relevance'; regionCode?: string }> = [
      { q: 'live chat vlog -news -tv', order: 'date' },
      { q: 'bangla live adda -news -tv', order: 'date', regionCode: 'BD' },
      { q: 'hindi live chat -news -tv', order: 'date', regionCode: 'IN' },
      { q: 'just chatting live -news -tv', order: 'date' },
      { q: 'live q&a hangout -news -tv', order: 'relevance' },
      { q: 'gaming live stream -news -tv', order: 'date' },
    ];
    const cleanQ = q.trim();
    const suppressedSet = getSuppressedVideoIdsSet();
    const seedIdx = hashSeedStr(`${getSessionSeed()}_creator_live`) % creatorLiveTopics.length;

    const mapCreatorLiveItems = (rawItems: any[], chMap?: Map<string, CachedChannelMeta>): LongVideo[] => {
      const scored: Array<{ video: LongVideo; score: number }> = [];
      for (const v of rawItems) {
        if (!v?.id) continue;
        if (v?.snippet?.liveBroadcastContent !== 'live') continue;
        if (v?.liveStreamingDetails?.actualEndTime) continue;
        // Require active live chat so only interactive streamers talking & replying to viewers appear
        if (!v?.liveStreamingDetails?.activeLiveChatId) continue;
        if (suppressedSet.has(normalizeSuppressId(v.id))) continue;

        if (
          !cleanQ &&
          isNewsOrTvBroadcast({
            categoryId: v?.snippet?.categoryId,
            title: v?.snippet?.title,
            description: v?.snippet?.description,
            channelTitle: v?.snippet?.channelTitle,
          })
        ) {
          continue;
        }

        const mapped = mapVideoItem(v, chMap);
        const concurrent = Number(v?.liveStreamingDetails?.concurrentViewers) || 0;
        const startIso = v?.liveStreamingDetails?.actualStartTime || mapped.publishedAt;
        const ageHours = startIso
          ? Math.max(0, (Date.now() - new Date(startIso).getTime()) / (1000 * 60 * 60))
          : 12;

        // Skip multi-day automated 24/7 streams for default interactive feed
        if (!cleanQ && ageHours > 36) continue;
        if (!cleanQ && v?.liveStreamingDetails?.concurrentViewers !== undefined && concurrent < 1) continue;

        // Boost active human creators talking & answering chat (even intimate 1–200 viewer rooms!)
        const freshnessBoost = Math.max(0, 24 - Math.min(24, ageHours)) * 4;
        const viewerSweetSpot =
          concurrent >= 1 && concurrent <= 5000 ? 45 + Math.log10(concurrent + 1) * 14 : concurrent > 0 ? 15 : 10;
        const interactiveBias =
          /vlog|live|adda|chat|q&a|talk|answering|fans|friends|comment|podcast|hangout|stream|গল্প|আড্ডা|লাইভ/i.test(
            `${mapped.title} ${mapped.channel.title} ${(mapped.description || '').slice(0, 180)}`
          )
            ? 35
            : 0;

        scored.push({
          score: freshnessBoost + viewerSweetSpot + interactiveBias,
          video: {
            id: mapped.youtubeId,
            source: 'youtube',
            youtubeId: mapped.youtubeId,
            title: mapped.title,
            description: mapped.description,
            duration: 'LIVE',
            isLive: true,
            liveViewers: concurrent > 0 ? concurrent : 1,
            thumbnailUrl: mapped.thumbnailUrl,
            videoUrl: `https://www.youtube.com/watch?v=${mapped.youtubeId}`,
            channel: mapped.channel,
            stats: mapped.stats,
            publishedAt: startIso,
            tags: ['LIVE', 'Interactive'],
          },
        });
      }
      scored.sort((a, b) => b.score - a.score);
      return scored.map((s) => s.video);
    };

    const userCountry = getStoredUserCountry();
    if (!pageToken.startsWith('mllv_') && !isSearchInQuotaBackoff()) {
      try {
        const queriesToRun = cleanQ
          ? [{ q: cleanQ, order: 'date' as const }]
          : [
              creatorLiveTopics[seedIdx],
              creatorLiveTopics[(seedIdx + 2) % creatorLiveTopics.length],
              creatorLiveTopics[(seedIdx + 5) % creatorLiveTopics.length],
            ];

        const searchSettled = await Promise.allSettled(
          queriesToRun.map((topic) =>
            callYouTubeDirectApi('search', {
              part: 'snippet',
              eventType: 'live',
              type: 'video',
              order: topic.order,
              safeSearch: 'moderate',
              maxResults: cleanQ ? '18' : '12',
              q: topic.q,
              regionCode: topic.regionCode || userCountry,
              ...(cleanQ && pageToken ? { pageToken } : {}),
            })
          )
        );

        const candidateIds: string[] = [];
        let nextToken: string | null = null;
        for (const res of searchSettled) {
          if (res.status === 'fulfilled') {
            if (!nextToken && res.value?.nextPageToken) {
              nextToken = res.value.nextPageToken;
            }
            for (const it of res.value?.items || []) {
              const vidId = it?.id?.videoId;
              if (vidId && !candidateIds.includes(vidId) && !suppressedSet.has(normalizeSuppressId(vidId))) {
                candidateIds.push(vidId);
              }
            }
          }
        }

        if (candidateIds.length > 0) {
          const vidData = await callYouTubeDirectApi('videos', {
            part: 'snippet,contentDetails,statistics,liveStreamingDetails,status',
            id: candidateIds.slice(0, 30).join(','),
          });
          const playableRaw = (vidData.items || []).filter((v: any) =>
            isDirectYouTubeRawPlayable(v, userCountry)
          );
          const chIds = playableRaw.map((v: any) => v.snippet?.channelId).filter(Boolean);
          const chMap = chIds.length > 0 ? await fetchChannelMetaMapDirect(chIds) : undefined;
          const items = mapCreatorLiveItems(playableRaw, chMap);
          if (items.length > 0) {
            if (!cleanQ) writeLocalCache(YT_CREATOR_LIVE_CACHE_KEY, items);
            return {
              items,
              nextPageToken: nextToken || `mllv_${b64UrlEncode(JSON.stringify({ tIdx: (seedIdx + 1) % 6, rIdx: 1, apiToken: '' }))}`,
            };
          }
        }
      } catch {
        // Fall through seamlessly to backend web live discovery
      }
    }

    // Optional backend /api/youtube/live enrichment when server is reachable
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      try {
        const serverUrl = `/api/youtube/live?creatorOnly=1&country=${encodeURIComponent(userCountry)}${
          cleanQ ? `&q=${encodeURIComponent(cleanQ)}` : ''
        }${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
        const resp = await fetch(serverUrl, {
          headers: { 'x-user-country': userCountry },
          signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(4500) : undefined,
        });
        if (resp.ok) {
          const data = await resp.json();
          const serverItems: LongVideo[] = (Array.isArray(data?.items) ? data.items : []).filter(
            (v: LongVideo) =>
              cleanQ ||
              !isNewsOrTvBroadcast({
                title: v.title,
                description: v.description,
                channelTitle: v.channel?.title,
              })
          );
          if (serverItems.length > 0) {
            if (!cleanQ) writeLocalCache(YT_CREATOR_LIVE_CACHE_KEY, serverItems);
            return { items: serverItems, nextPageToken: data?.nextPageToken || null };
          }
        }
      } catch {
        // Ignore if backend unavailable
      }
    }

    const fallbackItems = getFallbackLiveStreams(q);
    return {
      items: fallbackItems,
      nextPageToken: fallbackItems.length > 0 ? `mllv_${b64UrlEncode(JSON.stringify({ tIdx: (seedIdx + 2) % 6, rIdx: 2, apiToken: '', useWeb: true }))}` : null,
    };
  },

  async getChannelProfile(channelId: string, pageToken = ''): Promise<{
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
    const chData = await callYouTubeDirectApi('channels', {
      part: 'snippet,statistics,contentDetails,brandingSettings',
      id: channelId,
    });
    const chItem = chData?.items?.[0];
    if (!chItem) throw new Error('YouTube channel not found.');
    const uploadsPlaylistId = chItem.contentDetails?.relatedPlaylists?.uploads || '';
    const avatar =
      chItem.snippet?.thumbnails?.high?.url ||
      chItem.snippet?.thumbnails?.medium?.url ||
      chItem.snippet?.thumbnails?.default?.url ||
      '';
    const subLabel = chItem.statistics?.hiddenSubscriberCount
      ? 'Hidden'
      : formatSubscriberLabel(chItem.statistics?.subscriberCount) || '0 subscribers';

    const channel = {
      id: chItem.id,
      source: 'youtube' as const,
      title: chItem.snippet?.title || 'YouTube Channel',
      description: chItem.snippet?.description || '',
      customUrl: chItem.snippet?.customUrl || '',
      avatar,
      bannerUrl: chItem.brandingSettings?.image?.bannerExternalUrl || '',
      subscriberCount: subLabel,
      rawSubscriberCount: chItem.statistics?.hiddenSubscriberCount ? null : Number(chItem.statistics?.subscriberCount || 0),
      videoCount: Number(chItem.statistics?.videoCount || 0),
      viewCount: Number(chItem.statistics?.viewCount || 0),
      country: chItem.snippet?.country || '',
      publishedAt: chItem.snippet?.publishedAt || '',
      url: `https://www.youtube.com/channel/${chItem.id}`,
    };

    let videos: (LongVideo & { isShort?: boolean })[] = [];
    let smallVideos: (LongVideo & { isShort?: boolean })[] = [];
    let nextPageToken: string | null = null;

    if (uploadsPlaylistId) {
      const plData = await callYouTubeDirectApi('playlistItems', {
        part: 'snippet,contentDetails',
        playlistId: uploadsPlaylistId,
        maxResults: '50',
        pageToken,
      });
      nextPageToken = plData.nextPageToken || null;
      const vidIds = (plData.items || [])
        .map((it: any) => it?.contentDetails?.videoId || it?.snippet?.resourceId?.videoId)
        .filter(Boolean);
      if (vidIds.length > 0) {
        const vidData = await callYouTubeDirectApi('videos', {
          part: 'snippet,contentDetails,statistics,status',
          id: vidIds.join(','),
        });
        const cc = getStoredUserCountry() || 'BD';
        const mapped = (vidData.items || [])
          .filter((v: any) => isDirectYouTubeRawPlayable(v, cc))
          .map((v: any) => {
            const m = mapVideoItem(v);
            const isShort = m.durationSeconds > 0 && m.durationSeconds <= 180;
            return {
              id: m.youtubeId,
              source: 'youtube' as const,
              youtubeId: m.youtubeId,
              title: m.title,
              description: m.description,
              duration: m.duration,
              thumbnailUrl: m.thumbnailUrl,
              videoUrl: `https://www.youtube.com/watch?v=${m.youtubeId}`,
              channel: { ...m.channel, avatar: avatar || m.channel.avatar, subscriberCount: subLabel },
              stats: m.stats,
              publishedAt: m.publishedAt,
              tags: [],
              isShort,
            };
          });
        videos = filterPlayableVideos(mapped);
        smallVideos = videos.filter((m: any) => m.isShort);
      }
    }
    return { channel, videos, smallVideos, nextPageToken };
  },

  async resolveDeepLinkYouTube(rawId: string, preferredType?: 'video' | 'short' | 'post') {
    const vid = rawId.startsWith('yt_') ? rawId.slice(3) : rawId;
    if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) return null;
    try {
      const res = await this.getVideosByIds(vid);
      const item = res.items?.[0];
      if (!item) return null;
      if (preferredType === 'post') {
        return { found: true, kind: 'post' as const, post: mapItemToPost(item) };
      }
      if (preferredType === 'short' || (item.durationSeconds > 0 && item.durationSeconds <= 180)) {
        return { found: true, kind: 'short' as const, short: mapItemToShort(item) };
      }
      const video: LongVideo = {
        id: item.youtubeId,
        source: 'youtube',
        youtubeId: item.youtubeId,
        title: item.title,
        description: item.description,
        duration: item.duration,
        thumbnailUrl: item.thumbnailUrl,
        videoUrl: `https://www.youtube.com/watch?v=${item.youtubeId}`,
        channel: item.channel,
        stats: item.stats,
        publishedAt: item.publishedAt,
        tags: [item.categoryLabel],
      };
      return { found: true, kind: 'long' as const, video };
    } catch {
      return null;
    }
  },

  // Direct Client OAuth YouTube Write / Account APIs
  async getSubscriptionStatus(channelId: string) {
    const token = getClientGoogleOAuthToken();
    if (!token) return { connected: false, hasScope: false, subscribed: false, subscriptionId: null };
    try {
      const data = await callYouTubeDirectApi(
        'subscriptions',
        { part: 'id', mine: 'true', forChannelId: channelId },
        undefined,
        token
      );
      const subId = data?.items?.[0]?.id || null;
      return { connected: true, hasScope: true, subscribed: Boolean(subId), subscriptionId: subId };
    } catch {
      return { connected: true, hasScope: false, subscribed: false, subscriptionId: null };
    }
  },

  async subscribeChannel(channelId: string, action: 'subscribe' | 'unsubscribe' = 'subscribe') {
    const token = getClientGoogleOAuthToken();
    if (!token) {
      throw new Error('Sign in with your Google/YouTube account to subscribe.');
    }
    const existing = await this.getSubscriptionStatus(channelId);
    if (action === 'unsubscribe') {
      if (existing.subscriptionId) {
        const res = await fetch(`${YT_API_BASE}/subscriptions?id=${encodeURIComponent(existing.subscriptionId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error('Failed to unsubscribe on YouTube');
      }
      return { success: true, subscribed: false, subscriptionId: null };
    }
    if (existing.subscribed) {
      return { success: true, subscribed: true, subscriptionId: existing.subscriptionId };
    }
    const res = await fetch(`${YT_API_BASE}/subscriptions?part=snippet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ snippet: { resourceId: { kind: 'youtube#channel', channelId } } }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || 'Failed to subscribe on YouTube');
    return { success: true, subscribed: true, subscriptionId: data.id || null };
  },

  async rateVideo(videoId: string, rating: 'like' | 'dislike' | 'none' = 'like') {
    const token = getClientGoogleOAuthToken();
    if (!token) {
      throw new Error('Sign in with your Google/YouTube account to rate YouTube videos.');
    }
    const res = await fetch(
      `${YT_API_BASE}/videos/rate?id=${encodeURIComponent(videoId)}&rating=${encodeURIComponent(rating)}`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error?.message || 'Failed to rate YouTube video');
    }
    return { success: true, videoId, rating };
  },

  async postComment(videoId: string, text: string): Promise<{ success: boolean; comment: YouTubeCommentThread }> {
    const token = getClientGoogleOAuthToken();
    if (!token) {
      throw new Error('Sign in with your Google/YouTube account to post a YouTube comment.');
    }
    const res = await fetch(`${YT_API_BASE}/commentThreads?part=snippet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          videoId,
          topLevelComment: { snippet: { textOriginal: text } },
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || 'Failed to post YouTube comment');
    }
    const top = data.snippet?.topLevelComment?.snippet;
    return {
      success: true,
      comment: {
        id: data.id || `ytc_${Date.now()}`,
        authorDisplayName: top?.authorDisplayName || 'You',
        authorProfileImageUrl: top?.authorProfileImageUrl || '',
        authorChannelUrl: top?.authorChannelUrl || '',
        textDisplay: top?.textDisplay || text,
        likeCount: 0,
        publishedAt: top?.publishedAt || new Date().toISOString(),
        totalReplyCount: 0,
        replies: [],
      },
    };
  },

  async getMyChannelVideos(tokenOverride?: string) {
    const token = tokenOverride || getClientGoogleOAuthToken();
    if (!token) {
      throw new Error('Please connect your Google/YouTube account first.');
    }
    const chData = await callYouTubeDirectApi(
      'channels',
      { part: 'snippet,statistics,contentDetails', mine: 'true' },
      undefined,
      token
    );
    const ch = chData?.items?.[0];
    if (!ch) {
      return { hasChannel: false, channel: null, videos: [] };
    }
    const uploadsId = ch.contentDetails?.relatedPlaylists?.uploads;
    let videos: any[] = [];
    if (uploadsId) {
      const pl = await callYouTubeDirectApi(
        'playlistItems',
        { part: 'snippet,contentDetails', playlistId: uploadsId, maxResults: '25' },
        undefined,
        token
      );
      const ids = (pl.items || []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
      if (ids.length > 0) {
        const vd = await callYouTubeDirectApi(
          'videos',
          { part: 'snippet,contentDetails,statistics,status', id: ids.join(',') },
          undefined,
          token
        );
        videos = (vd.items || []).map((v: any) => ({
          id: v.id,
          youtubeId: v.id,
          title: v.snippet?.title || '',
          description: v.snippet?.description || '',
          thumbnailUrl: v.snippet?.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
          publishedAt: v.snippet?.publishedAt || '',
          privacyStatus: v.status?.privacyStatus || 'public',
          madeForKids: v.status?.selfDeclaredMadeForKids,
          categoryId: v.snippet?.categoryId,
          tags: v.snippet?.tags || [],
          duration: formatIsoDuration(v.contentDetails?.duration),
          stats: {
            views: Number(v.statistics?.viewCount) || 0,
            likes: Number(v.statistics?.likeCount) || 0,
            comments: Number(v.statistics?.commentCount) || 0,
          },
        }));
      }
    }
    return {
      hasChannel: true,
      channel: {
        id: ch.id,
        title: ch.snippet?.title,
        avatar: ch.snippet?.thumbnails?.medium?.url || '',
        subscribers: ch.statistics?.subscriberCount || '0',
      },
      videos,
    };
  },

  async updateMyVideo(
    videoId: string,
    payload: { title?: string; description?: string; privacyStatus?: 'public' | 'unlisted' | 'private'; tags?: string[] },
    tokenOverride?: string
  ) {
    const token = tokenOverride || getClientGoogleOAuthToken();
    if (!token) throw new Error('Google OAuth token required');
    const current = await callYouTubeDirectApi('videos', { part: 'snippet,status', id: videoId }, undefined, token);
    const existing = current?.items?.[0];
    if (!existing) throw new Error('Video not found');
    const res = await fetch(`${YT_API_BASE}/videos?part=snippet,status`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: videoId,
        snippet: {
          ...existing.snippet,
          title: payload.title ?? existing.snippet?.title,
          description: payload.description ?? existing.snippet?.description,
          tags: payload.tags ?? existing.snippet?.tags,
          categoryId: existing.snippet?.categoryId || '22',
        },
        status: {
          ...existing.status,
          privacyStatus: payload.privacyStatus ?? existing.status?.privacyStatus ?? 'public',
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || 'Failed to update video');
    return { success: true, video: data };
  },

  async deleteMyVideo(videoId: string, tokenOverride?: string) {
    const token = tokenOverride || getClientGoogleOAuthToken();
    if (!token) throw new Error('Google OAuth token required');
    const res = await fetch(`${YT_API_BASE}/videos?id=${encodeURIComponent(videoId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data?.error?.message || 'Failed to delete YouTube video');
    }
    return { success: true, videoId };
  },
};
