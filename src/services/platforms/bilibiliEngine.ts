/**
 * Isolated Serverless Bilibili Platform Engine
 * Stores and serves Bilibili videos, creator profiles, search, and cached comments
 * inside its own dedicated IndexedDB partition so Bilibili never interferes with
 * YouTube, TikTok, Instagram, Facebook, or MOTHERLAND, and continues running
 * smoothly whenever the backend server is offline or sleeping.
 */

import type { PlatformSource, Post } from '../../types';
import { getSessionSeed } from '../watchSuppression';
import { filterPlayableVideos } from '../brokenVideoGuard';

export interface BilibiliCreatorSummary {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: 'bilibili';
  bio?: string;
  followersCount?: number;
}

export interface BilibiliCommentItem {
  id: string;
  authorName: string;
  authorUsername?: string;
  authorAvatar: string;
  text: string;
  likes: number;
  createdAt: string;
  replies?: BilibiliCommentItem[];
}

const IDB_NAME = 'motherland_direct_social_v1';
const IDB_STORE = 'social_cache';
const BILI_POOL_KEY = 'bilibili_isolated_pool_v2';
const LEGACY_CN_POOL_KEY = 'chinese_bilibili_pool_v1';
const BILI_COMMENTS_CACHE_KEY = 'bilibili_comments_cache_v1';
const MAX_CACHED_POSTS = 220;
const MAX_CACHED_CREATORS = 80;

let memoryPosts: Post[] = [];
let memoryCreators: BilibiliCreatorSummary[] = [];
let memoryCommentsCache = new Map<string, BilibiliCommentItem[]>();
let hydratedOnce = false;

function parseDurationSec(raw?: string): number {
  const parts = String(raw || '')
    .trim()
    .split(':')
    .map((x) => Number(x));
  if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    return Math.max(0, parts[0] * 60 + parts[1]);
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  return Number.isFinite(parts[0]) ? Math.max(0, parts[0]) : 0;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function isAuthenticBilibiliPost(p?: Post | null): boolean {
  if (!p) return false;
  if (p.source !== 'bilibili') return false;
  if (!p.author?.username && !p.author?.displayName) return false;
  return Boolean(p.mediaUrl);
}

function openSocialIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function hydrateOnce(): Promise<void> {
  if (hydratedOnce) return;
  hydratedOnce = true;
  try {
    const db = await openSocialIdb();
    if (!db) return;

    const readKey = (key: string) =>
      new Promise<any>((resolve) => {
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });

    const [v2Val, legacyVal, commentsVal] = await Promise.all([
      readKey(BILI_POOL_KEY),
      readKey(LEGACY_CN_POOL_KEY),
      readKey(BILI_COMMENTS_CACHE_KEY),
    ]);

    const seenP = new Set(memoryPosts.map((p) => p.id));
    const seenC = new Set(memoryCreators.map((c) => (c.username || c.id).toLowerCase()));

    for (const sourceVal of [v2Val, legacyVal]) {
      if (sourceVal && Array.isArray(sourceVal.posts)) {
        for (const p of sourceVal.posts) {
          if (p?.id && !seenP.has(p.id) && isAuthenticBilibiliPost(p)) {
            seenP.add(p.id);
            memoryPosts.push(p);
          }
        }
      }
      if (sourceVal && Array.isArray(sourceVal.creators)) {
        for (const c of sourceVal.creators) {
          if (c?.source === 'bilibili' && c.displayName) {
            const k = (c.username || c.id).toLowerCase();
            if (!seenC.has(k)) {
              seenC.add(k);
              memoryCreators.push(c);
            }
          }
        }
      }
    }

    if (commentsVal?.byPost && typeof commentsVal.byPost === 'object') {
      for (const [postId, items] of Object.entries(commentsVal.byPost)) {
        if (Array.isArray(items)) {
          memoryCommentsCache.set(postId, items as BilibiliCommentItem[]);
        }
      }
    }

    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticBilibiliPost);
  } catch {
    // ignore IndexedDB errors
  }
}

async function persistPool(): Promise<void> {
  try {
    const db = await openSocialIdb();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put({
      key: BILI_POOL_KEY,
      updatedAt: Date.now(),
      posts: memoryPosts.slice(0, MAX_CACHED_POSTS),
      creators: memoryCreators.slice(0, MAX_CACHED_CREATORS),
    });
  } catch {
    // ignore
  }
}

async function persistCommentsCache(): Promise<void> {
  try {
    const db = await openSocialIdb();
    if (!db) return;
    const entries = Array.from(memoryCommentsCache.entries()).slice(-120);
    const byPost: Record<string, BilibiliCommentItem[]> = {};
    for (const [k, v] of entries) {
      byPost[k] = v.slice(0, 120);
    }
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put({
      key: BILI_COMMENTS_CACHE_KEY,
      updatedAt: Date.now(),
      byPost,
    });
  } catch {
    // ignore
  }
}

export function mirrorBilibiliData(
  posts: Post[] = [],
  creators: Array<{
    id: string;
    displayName: string;
    username: string;
    avatar: string;
    source: PlatformSource;
    bio?: string;
    followersCount?: number;
  }> = []
): void {
  const biliPosts = filterPlayableVideos(posts.filter((p) => isAuthenticBilibiliPost(p)));
  const biliCreators = creators.filter(
    (c): c is BilibiliCreatorSummary => c?.source === 'bilibili' && Boolean(c.displayName)
  );
  if (biliPosts.length === 0 && biliCreators.length === 0) return;

  const pMap = new Map<string, Post>();
  for (const p of biliPosts) pMap.set(p.id, p);
  for (const p of filterPlayableVideos(memoryPosts).filter(isAuthenticBilibiliPost)) {
    if (!pMap.has(p.id)) pMap.set(p.id, p);
  }
  memoryPosts = Array.from(pMap.values()).slice(0, MAX_CACHED_POSTS);

  const cMap = new Map<string, BilibiliCreatorSummary>();
  for (const c of biliCreators) cMap.set((c.username || c.id).toLowerCase(), c);
  for (const c of memoryCreators) {
    const k = (c.username || c.id).toLowerCase();
    if (!cMap.has(k)) cMap.set(k, c);
  }
  memoryCreators = Array.from(cMap.values()).slice(0, MAX_CACHED_CREATORS);
  void persistPool();
}

export function mirrorBilibiliComments(postId: string, items: BilibiliCommentItem[]): void {
  if (!postId || !Array.isArray(items) || items.length === 0) return;
  const existing = memoryCommentsCache.get(postId) || [];
  const merged = new Map<string, BilibiliCommentItem>();
  for (const item of items) merged.set(item.id, item);
  for (const item of existing) {
    if (!merged.has(item.id)) merged.set(item.id, item);
  }
  memoryCommentsCache.set(postId, Array.from(merged.values()).slice(0, 200));
  void persistCommentsCache();
}

export function extractBvidFromPostId(postId?: string, originalUrl?: string): string {
  const matchId = String(postId || '').match(/(BV[0-9A-Za-z]+)/i);
  if (matchId) return matchId[1];
  const matchUrl = String(originalUrl || '').match(/(BV[0-9A-Za-z]+)/i);
  return matchUrl ? matchUrl[1] : '';
}

export const bilibiliEngine = {
  async getCachedMixedFeed(options: {
    page?: number;
    pageSize?: number;
    excludeIds?: Set<string>;
    minDurationSec?: number;
    maxDurationSec?: number;
  } = {}): Promise<{
    posts: Post[];
    creators: BilibiliCreatorSummary[];
    hasMore: boolean;
  }> {
    await hydrateOnce();
    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticBilibiliPost);
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.max(4, options.pageSize || 12);
    const eligible = memoryPosts.filter((p) => {
      const ext = String(p.externalId || '');
      if (options.excludeIds && (options.excludeIds.has(p.id) || (ext && options.excludeIds.has(ext)))) {
        return false;
      }
      const dur = parseDurationSec(p.videoDuration);
      if (options.minDurationSec && dur < options.minDurationSec) return false;
      if (options.maxDurationSec && dur > options.maxDurationSec) return false;
      return true;
    });
    if (eligible.length === 0) {
      return { posts: [], creators: memoryCreators.slice(0, 8), hasMore: false };
    }
    const seed = `${getSessionSeed()}_bili_${page}`;
    const ordered = [...eligible].sort(
      (a, b) => (hashSeed(`${seed}_${a.id}`) % 1000) - (hashSeed(`${seed}_${b.id}`) % 1000)
    );
    const start = ((page - 1) * pageSize) % Math.max(1, ordered.length);
    return {
      posts: ordered.slice(start, start + pageSize),
      creators: memoryCreators.slice(0, 10),
      hasMore: ordered.length > page * pageSize,
    };
  },

  async searchCached(query: string): Promise<{
    posts: Post[];
    creators: BilibiliCreatorSummary[];
  }> {
    await hydrateOnce();
    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticBilibiliPost);
    const q = query.trim().toLowerCase();
    if (!q) return { posts: [], creators: [] };
    return {
      posts: memoryPosts
        .filter(
          (p) =>
            p.content.toLowerCase().includes(q) ||
            p.author.displayName.toLowerCase().includes(q) ||
            p.author.username.toLowerCase().includes(q)
        )
        .slice(0, 16),
      creators: memoryCreators
        .filter(
          (c) =>
            c.displayName.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)
        )
        .slice(0, 10),
    };
  },

  async getCachedCreatorProfile(params: {
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
  }) {
    await hydrateOnce();
    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticBilibiliPost);
    const targetHandle = String(params.username || '').trim().toLowerCase();
    const targetName = String(params.displayName || '').trim().toLowerCase();
    const matchedPosts = memoryPosts.filter(
      (p) =>
        p.source === 'bilibili' &&
        ((targetHandle && p.author.username.toLowerCase() === targetHandle) ||
          (targetName && p.author.displayName.toLowerCase() === targetName) ||
          (params.userId && p.author.id === params.userId))
    );
    const matchedCreator = memoryCreators.find(
      (c) =>
        (targetHandle && c.username.toLowerCase() === targetHandle) ||
        (targetName && c.displayName.toLowerCase() === targetName) ||
        (params.userId && c.id === params.userId)
    );
    if (matchedPosts.length === 0 && !matchedCreator) return null;

    const firstAuthor = matchedPosts[0]?.author;
    const handle = matchedCreator?.username || firstAuthor?.username || params.username || '';
    const displayName =
      matchedCreator?.displayName || firstAuthor?.displayName || params.displayName || handle;
    const mid = (params.userId || handle || '').replace(/^bili_/, '');
    return {
      creator: {
        id: matchedCreator?.id || firstAuthor?.id || params.userId || `bili_${handle}`,
        source: 'bilibili' as const,
        displayName,
        username: handle,
        avatar: matchedCreator?.avatar || firstAuthor?.avatar || params.avatar || '',
        bio: matchedCreator?.bio || '',
        isVerified: Boolean(firstAuthor?.isVerified),
        followerCount: matchedCreator?.followersCount || 0,
        followingCount: 0,
        heartCount: matchedPosts.reduce((sum, p) => sum + (p.stats?.likes || 0), 0),
        videoCount: matchedPosts.length,
        profileUrl: `https://space.bilibili.com/${encodeURIComponent(mid)}`,
      },
      videos: matchedPosts.map((p) => {
        const durSec = Math.max(5, parseDurationSec(p.videoDuration) || 24);
        return {
          id: p.id,
          title: p.content,
          thumbnailUrl: p.thumbnailUrl || '',
          videoUrl: p.mediaUrl || '',
          duration: p.videoDuration || '0:24',
          durationSeconds: durSec,
          aspectRatio: durSec > 120 ? ('16:9' as const) : ('9:16' as const),
          views: p.stats?.views || 0,
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
          shares: p.stats?.shares || 0,
          createdAt: p.createdAt,
          source: 'bilibili' as const,
        };
      }),
      nextCursor: null,
      hasMore: false,
    };
  },

  async getCachedComments(postId: string): Promise<BilibiliCommentItem[]> {
    await hydrateOnce();
    return memoryCommentsCache.get(postId) || [];
  },
};

export const BILIBILI_ENGINE_META = {
  id: 'bilibili',
  label: 'Bilibili',
  serverless: true,
  isolatedStorageKey: BILI_POOL_KEY,
} as const;
