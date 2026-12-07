/**
 * Instagram & Facebook Cache / Bridge Service
 * Note: Instagram and Facebook block cross-origin browser requests (CORS), so
 * live fetching runs through our background backend when available. This file
 * isolates IG/FB caching cleanly so previously discovered IG/FB posts and
 * creator profiles remain visible immediately while any cold server wakes up.
 */

import type { PlatformSource, Post } from '../types';
import { getSessionSeed } from './watchSuppression';
import { filterPlayableVideos } from './brokenVideoGuard';

export interface MetaSocialCreatorSummary {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: 'instagram' | 'facebook';
  bio?: string;
  followersCount?: number;
}

const IDB_NAME = 'motherland_direct_social_v1';
const IDB_STORE = 'social_cache';
const META_POOL_KEY = 'meta_ig_fb_pool_v1';
const MAX_CACHED_POSTS = 140;
const MAX_CACHED_CREATORS = 60;

let memoryPosts: Post[] = [];
let memoryCreators: MetaSocialCreatorSummary[] = [];
let hydratedOnce = false;

function isSyntheticHandle(handle?: string): boolean {
  if (!handle) return true;
  return /^user_\d+$/i.test(handle.trim()) || /^creator_?\d*$/i.test(handle.trim());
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

export function isAuthenticMetaPost(p?: Post | null): boolean {
  if (!p) return false;
  if (p.source !== 'instagram' && p.source !== 'facebook') return false;
  if (isSyntheticHandle(p.author?.username)) return false;
  const orig = String(p.originalUrl || '').toLowerCase();
  const media = String(p.mediaUrl || '').toLowerCase();
  if (orig.includes('tiktok.com') || media.includes('tiktokcdn') || media.includes('tikwm.com')) {
    return false;
  }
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
        const req = tx.objectStore(IDB_STORE).get(META_POOL_KEY);
        req.onsuccess = () => {
          const val = req.result;
          if (val && Array.isArray(val.posts)) {
            const seenP = new Set(memoryPosts.map((p) => p.id));
            for (const p of val.posts) {
              if (p?.id && !seenP.has(p.id) && isAuthenticMetaPost(p)) {
                seenP.add(p.id);
                memoryPosts.push(p);
              }
            }
          }
          if (val && Array.isArray(val.creators)) {
            const seenC = new Set(memoryCreators.map((c) => `${c.source}:${c.username || c.id}`));
            for (const c of val.creators) {
              const k = `${c?.source}:${c?.username || c?.id}`;
              if (c?.source && !seenC.has(k) && !isSyntheticHandle(c.username)) {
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
    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticMetaPost);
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
      key: META_POOL_KEY,
      updatedAt: Date.now(),
      posts: memoryPosts.slice(0, MAX_CACHED_POSTS),
      creators: memoryCreators.slice(0, MAX_CACHED_CREATORS),
    });
  } catch {
    // ignore IndexedDB errors
  }
}

export function mirrorMetaSocialData(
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
  const metaPosts = filterPlayableVideos(posts.filter((p) => isAuthenticMetaPost(p)));
  const metaCreators = creators.filter(
    (c): c is MetaSocialCreatorSummary =>
      (c?.source === 'instagram' || c?.source === 'facebook') &&
      Boolean(c.displayName) &&
      !isSyntheticHandle(c.username)
  );
  if (metaPosts.length === 0 && metaCreators.length === 0) return;

  const pMap = new Map<string, Post>();
  for (const p of metaPosts) pMap.set(p.id, p);
  for (const p of filterPlayableVideos(memoryPosts).filter(isAuthenticMetaPost)) {
    if (!pMap.has(p.id)) pMap.set(p.id, p);
  }
  memoryPosts = Array.from(pMap.values()).slice(0, MAX_CACHED_POSTS);

  const cMap = new Map<string, MetaSocialCreatorSummary>();
  for (const c of metaCreators) cMap.set(`${c.source}:${(c.username || c.id).toLowerCase()}`, c);
  for (const c of memoryCreators) {
    const k = `${c.source}:${(c.username || c.id).toLowerCase()}`;
    if (!cMap.has(k)) cMap.set(k, c);
  }
  memoryCreators = Array.from(cMap.values()).slice(0, MAX_CACHED_CREATORS);
  void persistPool();
}

export const directMetaSocialService = {
  async getCachedMixedFeed(options: {
    page?: number;
    pageSize?: number;
    excludeIds?: Set<string>;
    minDurationSec?: number;
    maxDurationSec?: number;
  } = {}): Promise<{
    posts: Post[];
    creators: MetaSocialCreatorSummary[];
    hasMore: boolean;
  }> {
    await hydrateOnce();
    memoryPosts = filterPlayableVideos(memoryPosts).filter(isAuthenticMetaPost);
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.max(4, options.pageSize || 10);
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
    const seed = `${getSessionSeed()}_meta_${page}`;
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
    creators: MetaSocialCreatorSummary[];
  }> {
    await hydrateOnce();
    memoryPosts = filterPlayableVideos(memoryPosts);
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
        .slice(0, 12),
      creators: memoryCreators
        .filter(
          (c) =>
            c.displayName.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)
        )
        .slice(0, 8),
    };
  },

  async getCachedCreatorProfile(params: {
    source: 'instagram' | 'facebook';
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
  }) {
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
          params.source === 'instagram'
            ? `https://www.instagram.com/${encodeURIComponent(handle)}/`
            : `https://www.facebook.com/${encodeURIComponent(handle)}`,
      },
      videos: matchedPosts.map((p) => {
        const parts = String(p.videoDuration || '0:24').split(':');
        const durSec =
          parts.length === 2 ? Number(parts[0]) * 60 + Number(parts[1]) : Number(parts[0]) || 24;
        return {
          id: p.id,
          title: p.content,
          thumbnailUrl: p.thumbnailUrl || '',
          videoUrl: p.mediaUrl || '',
          duration: p.videoDuration || '0:24',
          durationSeconds: Math.max(5, durSec),
          aspectRatio: '9:16' as const,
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
