/**
 * Chinese Social Video Cache & Standalone Bridge Service (Bilibili / RedNote / Douyin)
 * Mirrors authentic discovered Chinese-platform video streams and real creator profiles into
 * IndexedDB so feeds, creator pages, and offline fallback work seamlessly at 0ms even when
 * the MOTHERLAND server is restarting or asleep.
 */

import type { PlatformSource, Post } from '../types';
import { getSessionSeed } from './watchSuppression';
import { filterPlayableVideos } from './brokenVideoGuard';
import { bilibiliEngine, mirrorBilibiliData } from './platforms/bilibiliEngine';

export interface ChineseSocialCreatorSummary {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: 'rednote' | 'bilibili' | 'douyin';
  bio?: string;
  followersCount?: number;
}

const IDB_NAME = 'motherland_direct_social_v1';
const IDB_STORE = 'social_cache';
const CHINESE_POOL_KEY = 'chinese_bilibili_pool_v1';
const MAX_CACHED_POSTS = 140;
const MAX_CACHED_CREATORS = 60;

let memoryPosts: Post[] = [];
let memoryCreators: ChineseSocialCreatorSummary[] = [];
let hydratedOnce = false;

function isChinesePlatformSource(src?: string): src is 'rednote' | 'bilibili' | 'douyin' {
  return src === 'rednote' || src === 'bilibili' || src === 'douyin';
}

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

export function isAuthenticChinesePost(p?: Post | null): boolean {
  if (!p) return false;
  if (!isChinesePlatformSource(p.source)) return false;
  if (!p.author?.username && !p.author?.displayName) return false;
  return Boolean(p.mediaUrl);
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(CHINESE_POOL_KEY);
        req.onsuccess = () => {
          const val = req.result;
          if (val && Array.isArray(val.posts)) {
            const seenP = new Set(memoryPosts.map((p) => p.id));
            for (const p of val.posts) {
              if (p?.id && !seenP.has(p.id) && isAuthenticChinesePost(p)) {
                seenP.add(p.id);
                memoryPosts.push(p);
              }
            }
          }
          if (val && Array.isArray(val.creators)) {
            const seenC = new Set(memoryCreators.map((c) => `${c.source}:${c.username || c.id}`));
            for (const c of val.creators) {
              const k = `${c?.source}:${c?.username || c?.id}`;
              if (isChinesePlatformSource(c?.source) && !seenC.has(k)) {
                seenC.add(k);
                memoryCreators.push(c);
              }
            }
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticChinesePost);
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
      key: CHINESE_POOL_KEY,
      updatedAt: Date.now(),
      posts: memoryPosts.slice(0, MAX_CACHED_POSTS),
      creators: memoryCreators.slice(0, MAX_CACHED_CREATORS),
    });
  } catch {
    // ignore IndexedDB errors
  }
}

export function mirrorChineseSocialData(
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
  mirrorBilibiliData(posts, creators);

  const cnPosts = filterPlayableVideos(posts.filter((p) => isAuthenticChinesePost(p)));
  const cnCreators = creators.filter(
    (c): c is ChineseSocialCreatorSummary =>
      isChinesePlatformSource(c?.source) && Boolean(c.displayName)
  );
  if (cnPosts.length === 0 && cnCreators.length === 0) return;

  const pMap = new Map<string, Post>();
  for (const p of cnPosts) pMap.set(p.id, p);
  for (const p of filterPlayableVideos(memoryPosts).filter(isAuthenticChinesePost)) {
    if (!pMap.has(p.id)) pMap.set(p.id, p);
  }
  memoryPosts = Array.from(pMap.values()).slice(0, MAX_CACHED_POSTS);

  const cMap = new Map<string, ChineseSocialCreatorSummary>();
  for (const c of cnCreators) cMap.set(`${c.source}:${(c.username || c.id).toLowerCase()}`, c);
  for (const c of memoryCreators) {
    const k = `${c.source}:${(c.username || c.id).toLowerCase()}`;
    if (!cMap.has(k)) cMap.set(k, c);
  }
  memoryCreators = Array.from(cMap.values()).slice(0, MAX_CACHED_CREATORS);
  void persistPool();
}

export const directChineseSocialService = {
  async getCachedMixedFeed(
    options: {
      page?: number;
      pageSize?: number;
      excludeIds?: Set<string>;
      minDurationSec?: number;
      maxDurationSec?: number;
    } = {}
  ): Promise<{
    posts: Post[];
    creators: ChineseSocialCreatorSummary[];
    hasMore: boolean;
  }> {
    await hydrateOnce();
    const biliFeed = await bilibiliEngine.getCachedMixedFeed(options);
    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticChinesePost);
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.max(4, options.pageSize || 12);
    const combined = [...biliFeed.posts, ...memoryPosts].filter(
      (p, i, arr) => arr.findIndex((x) => x.id === p.id) === i
    );
    const eligible = combined.filter((p) => {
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
    const seed = `${getSessionSeed()}_cn_${page}`;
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
    creators: ChineseSocialCreatorSummary[];
  }> {
    await hydrateOnce();
    const biliSearch = await bilibiliEngine.searchCached(query);
    memoryPosts = filterPlayableVideos(memoryPosts);
    const q = query.trim().toLowerCase();
    if (!q) return { posts: [], creators: [] };
    const matchedPosts = [
      ...biliSearch.posts,
      ...memoryPosts.filter(
        (p) =>
          p.content.toLowerCase().includes(q) ||
          p.author.displayName.toLowerCase().includes(q) ||
          p.author.username.toLowerCase().includes(q)
      ),
    ]
      .filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i)
      .slice(0, 16);
    const matchedCreators = [
      ...biliSearch.creators,
      ...memoryCreators.filter(
        (c) =>
          c.displayName.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)
      ),
    ]
      .filter((c, i, arr) => arr.findIndex((x) => `${x.source}:${x.username}` === `${c.source}:${c.username}`) === i)
      .slice(0, 10);
    return {
      posts: matchedPosts,
      creators: matchedCreators,
    };
  },

  async getCachedCreatorProfile(params: {
    source: 'rednote' | 'bilibili' | 'douyin';
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
  }) {
    if (params.source === 'bilibili') {
      const biliRes = await bilibiliEngine.getCachedCreatorProfile(params);
      if (biliRes) return biliRes;
    }
    await hydrateOnce();
    memoryPosts = filterPlayableVideos(memoryPosts);
    const targetHandle = String(params.username || '').trim().toLowerCase();
    const targetName = String(params.displayName || '').trim().toLowerCase();
    const matchedPosts = memoryPosts.filter(
      (p) =>
        p.source === params.source &&
        ((targetHandle && p.author.username.toLowerCase() === targetHandle) ||
          (targetName && p.author.displayName.toLowerCase() === targetName) ||
          (params.userId && p.author.id === params.userId))
    );
    const matchedCreator = memoryCreators.find(
      (c) =>
        c.source === params.source &&
        ((targetHandle && c.username.toLowerCase() === targetHandle) ||
          (targetName && c.displayName.toLowerCase() === targetName) ||
          (params.userId && c.id === params.userId))
    );
    if (matchedPosts.length === 0 && !matchedCreator) return null;

    const firstAuthor = matchedPosts[0]?.author;
    const handle = matchedCreator?.username || firstAuthor?.username || params.username || '';
    const displayName = matchedCreator?.displayName || firstAuthor?.displayName || params.displayName || handle;
    const mid = (params.userId || handle || '').replace(/^bili_/, '');
    return {
      creator: {
        id: matchedCreator?.id || firstAuthor?.id || params.userId || `${params.source}_${handle}`,
        source: params.source,
        displayName,
        username: handle,
        avatar: matchedCreator?.avatar || firstAuthor?.avatar || params.avatar || '',
        bio: matchedCreator?.bio || '',
        isVerified: Boolean(firstAuthor?.isVerified),
        followerCount: matchedCreator?.followersCount || 0,
        followingCount: 0,
        heartCount: matchedPosts.reduce((sum, p) => sum + (p.stats?.likes || 0), 0),
        videoCount: matchedPosts.length,
        profileUrl:
          params.source === 'bilibili'
            ? `https://space.bilibili.com/${encodeURIComponent(mid)}`
            : params.source === 'rednote'
            ? `https://www.xiaohongshu.com/user/profile/${encodeURIComponent(handle)}`
            : `https://www.douyin.com/user/${encodeURIComponent(handle)}`,
      },
      videos: matchedPosts.map((p) => {
        const durSec = parseDurationSec(p.videoDuration || '0:24') || 24;
        return {
          id: p.id,
          title: p.content,
          thumbnailUrl: p.thumbnailUrl || '',
          videoUrl: p.mediaUrl || '',
          duration: p.videoDuration || '0:24',
          durationSeconds: Math.max(5, durSec),
          aspectRatio: durSec > 120 ? ('16:9' as const) : ('9:16' as const),
          views: p.stats?.views || 0,
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
          shares: p.stats?.shares || 0,
          createdAt: p.createdAt,
          source: params.source,
        };
      }),
    };
  },
};
