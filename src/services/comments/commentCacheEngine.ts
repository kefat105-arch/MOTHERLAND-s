import { api } from '../../api';
import type { PlatformSource, PostComment, YouTubeCommentThread } from '../../types';

export interface SocialNativeCommentCached {
  id: string;
  authorName: string;
  authorUsername?: string;
  authorAvatar?: string;
  text: string;
  likesCount: number;
  createdAt: string;
  replyCount?: number;
  source?: string;
  replies?: SocialNativeCommentCached[];
}

interface MotherlandCacheEntry {
  at: number;
  comments: PostComment[];
}

interface YouTubeCacheEntry {
  at: number;
  commentsDisabled: boolean;
  message?: string;
  items: YouTubeCommentThread[];
  nextPageToken: string | null;
}

interface SocialCacheEntry {
  at: number;
  items: SocialNativeCommentCached[];
  nextCursor: string | null;
  hasMore: boolean;
  total: number;
}

const CACHE_TTL_MS = 4 * 60 * 1000;
const SOFT_REVALIDATE_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

const mlCache = new Map<string, MotherlandCacheEntry>();
const ytCache = new Map<string, YouTubeCacheEntry>();
const socialCache = new Map<string, SocialCacheEntry>();

const mlInflight = new Map<string, Promise<PostComment[]>>();
const ytInflight = new Map<string, Promise<YouTubeCacheEntry>>();
const socialInflight = new Map<string, Promise<SocialCacheEntry>>();
const prefetchTimers = new Map<string, number>();

function trimLru<T>(map: Map<string, T>) {
  while (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
}

function getSocialKey(postId: string, source?: string): string {
  return `${postId}::${source || 'social'}`;
}

export function getInstantCommentsSnapshot(params: {
  canonicalId: string;
  isYouTube: boolean;
  youtubeVideoId?: string;
  isExternalSocialVideo: boolean;
  source?: PlatformSource;
}): {
  motherland?: MotherlandCacheEntry;
  youtube?: YouTubeCacheEntry;
  social?: SocialCacheEntry;
} {
  const now = Date.now();
  const out: {
    motherland?: MotherlandCacheEntry;
    youtube?: YouTubeCacheEntry;
    social?: SocialCacheEntry;
  } = {};

  if (params.canonicalId) {
    const ml = mlCache.get(params.canonicalId);
    if (ml && now - ml.at < CACHE_TTL_MS) out.motherland = ml;
  }
  if (params.isYouTube && params.youtubeVideoId) {
    const yt = ytCache.get(params.youtubeVideoId);
    if (yt && now - yt.at < CACHE_TTL_MS) out.youtube = yt;
  }
  if (params.isExternalSocialVideo && params.canonicalId) {
    const sc = socialCache.get(getSocialKey(params.canonicalId, params.source));
    if (sc && now - sc.at < CACHE_TTL_MS) out.social = sc;
  }
  return out;
}

export function setMotherlandCommentsCached(postId: string, comments: PostComment[]): void {
  if (!postId) return;
  trimLru(mlCache);
  mlCache.set(postId, { at: Date.now(), comments });
}

export function setYouTubeCommentsCached(
  videoId: string,
  entry: Omit<YouTubeCacheEntry, 'at'>
): void {
  if (!videoId) return;
  trimLru(ytCache);
  ytCache.set(videoId, { ...entry, at: Date.now() });
}

export function setSocialCommentsCached(
  postId: string,
  source: string | undefined,
  entry: Omit<SocialCacheEntry, 'at'>
): void {
  if (!postId) return;
  const key = getSocialKey(postId, source);
  trimLru(socialCache);
  socialCache.set(key, { ...entry, at: Date.now() });
}

export async function fetchMotherlandCommentsFast(
  postId: string,
  forceRefresh = false
): Promise<PostComment[]> {
  if (!postId) return [];
  const cached = mlCache.get(postId);
  const now = Date.now();
  if (!forceRefresh && cached && now - cached.at < SOFT_REVALIDATE_MS) {
    return cached.comments;
  }
  const existing = mlInflight.get(postId);
  if (existing) return existing;

  const job = api
    .getPostComments(postId)
    .then((res) => {
      const list = Array.isArray(res.comments) ? res.comments : [];
      setMotherlandCommentsCached(postId, list);
      return list;
    })
    .finally(() => {
      mlInflight.delete(postId);
    });
  mlInflight.set(postId, job);
  return job;
}

export async function fetchYouTubeCommentsFast(
  videoId: string,
  pageToken = '',
  forceRefresh = false
): Promise<YouTubeCacheEntry> {
  if (!videoId) {
    return { at: Date.now(), commentsDisabled: false, items: [], nextPageToken: null };
  }
  if (!pageToken) {
    const cached = ytCache.get(videoId);
    const now = Date.now();
    if (!forceRefresh && cached && now - cached.at < SOFT_REVALIDATE_MS) {
      return cached;
    }
    const existing = ytInflight.get(videoId);
    if (existing) return existing;
  }

  const job = api
    .getYouTubeComments(videoId, pageToken)
    .then((res) => {
      const entry: YouTubeCacheEntry = {
        at: Date.now(),
        commentsDisabled: Boolean(res.commentsDisabled),
        message: res.message,
        items: Array.isArray(res.items) ? res.items : [],
        nextPageToken: res.nextPageToken || null,
      };
      if (!pageToken) {
        trimLru(ytCache);
        ytCache.set(videoId, entry);
      }
      return entry;
    })
    .finally(() => {
      if (!pageToken) ytInflight.delete(videoId);
    });

  if (!pageToken) ytInflight.set(videoId, job);
  return job;
}

export async function fetchSocialCommentsFast(params: {
  postId: string;
  source?: PlatformSource;
  videoUrl?: string;
  originalUrl?: string;
  cursor?: string;
  count?: number;
  forceRefresh?: boolean;
}): Promise<SocialCacheEntry> {
  const key = getSocialKey(params.postId, params.source);
  if (!params.cursor) {
    const cached = socialCache.get(key);
    const now = Date.now();
    if (!params.forceRefresh && cached && now - cached.at < SOFT_REVALIDATE_MS) {
      return cached;
    }
    const existing = socialInflight.get(key);
    if (existing) return existing;
  }

  const job = api
    .getSocialComments({
      postId: params.postId,
      source: params.source,
      videoUrl: params.videoUrl,
      originalUrl: params.originalUrl,
      cursor: params.cursor,
      count: params.count || 35,
    })
    .then((res) => {
      const items = Array.isArray(res.items) ? res.items : [];
      const entry: SocialCacheEntry = {
        at: Date.now(),
        items,
        nextCursor: res.nextCursor || null,
        hasMore: Boolean(res.hasMore && res.nextCursor),
        total: Number(res.total || items.length),
      };
      if (!params.cursor) {
        trimLru(socialCache);
        socialCache.set(key, entry);
      }
      return entry;
    })
    .finally(() => {
      if (!params.cursor) socialInflight.delete(key);
    });

  if (!params.cursor) socialInflight.set(key, job);
  return job;
}

/**
 * Quietly warms comment threads in background while user views/scrolls video or post,
 * so clicking Comment opens immediately with cached results ready.
 */
export function prefetchCommentsForMedia(params: {
  postId?: string;
  youtubeVideoId?: string;
  source?: PlatformSource;
  externalUrl?: string;
  originalUrl?: string;
  delayMs?: number;
}): void {
  if (typeof window === 'undefined') return;
  const canonicalId = params.youtubeVideoId ? `yt_${params.youtubeVideoId}` : params.postId || '';
  if (!canonicalId && !params.youtubeVideoId) return;

  const prefetchKey = `${canonicalId}::${params.source || ''}`;
  const isYt = Boolean(params.youtubeVideoId);
  const isExternalSocial =
    !isYt &&
    (Boolean(params.externalUrl) ||
      Boolean(params.originalUrl) ||
      /^(tk|ig|fb|bili|rn|dy)_/i.test(canonicalId) ||
      Boolean(params.source && params.source !== 'motherland'));

  const now = Date.now();
  const mlFresh = canonicalId && (mlCache.get(canonicalId)?.at || 0) > now - SOFT_REVALIDATE_MS;
  const ytFresh = !isYt || (ytCache.get(params.youtubeVideoId!)?.at || 0) > now - SOFT_REVALIDATE_MS;
  const socialFresh =
    !isExternalSocial ||
    (socialCache.get(getSocialKey(canonicalId, params.source))?.at || 0) > now - SOFT_REVALIDATE_MS;

  if (mlFresh && ytFresh && socialFresh) return;
  if (prefetchTimers.has(prefetchKey)) return;

  const timer = window.setTimeout(() => {
    prefetchTimers.delete(prefetchKey);
    if (canonicalId && !mlFresh) {
      void fetchMotherlandCommentsFast(canonicalId).catch(() => {});
    }
    if (isYt && params.youtubeVideoId && !ytFresh) {
      void fetchYouTubeCommentsFast(params.youtubeVideoId).catch(() => {});
    }
    if (isExternalSocial && canonicalId && !socialFresh) {
      void fetchSocialCommentsFast({
        postId: canonicalId,
        source: params.source,
        videoUrl: params.externalUrl,
        originalUrl: params.originalUrl || params.externalUrl,
        count: 35,
      }).catch(() => {});
    }
  }, params.delayMs ?? 180);

  prefetchTimers.set(prefetchKey, timer);
}
