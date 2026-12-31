/**
 * Isolated Serverless Instagram Platform Engine
 * Keeps Instagram videos, creators, and search cached in its own isolated IndexedDB pool
 * while migrating/reading legacy shared entries cleanly, ensuring zero breakage when the
 * backend server is offline or restarting.
 */

import type { PlatformSource, Post } from '../../types';
import { getSessionSeed } from '../watchSuppression';
import { filterPlayableVideos } from '../brokenVideoGuard';

export interface InstagramCreatorSummary {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: 'instagram';
  bio?: string;
  followersCount?: number;
}

const IDB_NAME = 'motherland_direct_social_v1';
const IDB_STORE = 'social_cache';
const IG_POOL_KEY = 'instagram_isolated_pool_v2';
const LEGACY_META_KEY = 'meta_ig_fb_pool_v1';
const MAX_CACHED_POSTS = 200;
const MAX_CACHED_CREATORS = 80;

let memoryPosts: Post[] = [];
let memoryCreators: InstagramCreatorSummary[] = [];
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

import { isVideoPlayableCandidate } from '../brokenVideoGuard';

export function isAuthenticInstagramPost(p?: Post | null): boolean {
  if (!p || p.source !== 'instagram') return false;
  if (isSyntheticHandle(p.author?.username)) return false;
  if (p.mediaType === 'none') return false;
  const orig = String(p.originalUrl || '').toLowerCase();
  const media = String(p.mediaUrl || '').toLowerCase();
  if (orig.includes('tiktok.com') || media.includes('tiktokcdn') || media.includes('tikwm.com')) {
    return false;
  }
  if (p.mediaType === 'image') {
    const hasImg = Boolean(p.mediaUrl) && !String(p.mediaUrl).startsWith('blob:');
    const hasCarousel = Array.isArray(p.images) && p.images.length > 0;
    return hasImg || hasCarousel;
  }
  return Boolean(p.mediaUrl) && isVideoPlayableCandidate(p);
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

    const [igVal, legacyVal] = await Promise.all([readKey(IG_POOL_KEY), readKey(LEGACY_META_KEY)]);
    const seenP = new Set(memoryPosts.map((p) => p.id));
    const seenC = new Set(memoryCreators.map((c) => (c.username || c.id).toLowerCase()));

    for (const val of [igVal, legacyVal]) {
      if (val && Array.isArray(val.posts)) {
        for (const p of val.posts) {
          if (p?.id && !seenP.has(p.id) && isAuthenticInstagramPost(p)) {
            seenP.add(p.id);
            memoryPosts.push(p);
          }
        }
      }
      if (val && Array.isArray(val.creators)) {
        for (const c of val.creators) {
          if (c?.source === 'instagram' && c.displayName && !isSyntheticHandle(c.username)) {
            const k = (c.username || c.id).toLowerCase();
            if (!seenC.has(k)) {
              seenC.add(k);
              memoryCreators.push(c);
            }
          }
        }
      }
    }
    memoryPosts = memoryPosts.filter(isAuthenticInstagramPost);
  } catch {
    // ignore
  }
}

async function persistPool(): Promise<void> {
  try {
    const db = await openSocialIdb();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put({
      key: IG_POOL_KEY,
      updatedAt: Date.now(),
      posts: memoryPosts.slice(0, MAX_CACHED_POSTS),
      creators: memoryCreators.slice(0, MAX_CACHED_CREATORS),
    });
  } catch {
    // ignore
  }
}

export function mirrorInstagramData(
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
  const igPosts = posts.filter((p) => isAuthenticInstagramPost(p));
  const igCreators = creators.filter(
    (c): c is InstagramCreatorSummary =>
      c?.source === 'instagram' && Boolean(c.displayName) && !isSyntheticHandle(c.username)
  );
  if (igPosts.length === 0 && igCreators.length === 0) return;

  const pMap = new Map<string, Post>();
  for (const p of igPosts) pMap.set(p.id, p);
  for (const p of memoryPosts.filter(isAuthenticInstagramPost)) {
    if (!pMap.has(p.id)) pMap.set(p.id, p);
  }
  memoryPosts = Array.from(pMap.values()).slice(0, MAX_CACHED_POSTS);

  const cMap = new Map<string, InstagramCreatorSummary>();
  for (const c of igCreators) cMap.set((c.username || c.id).toLowerCase(), c);
  for (const c of memoryCreators) {
    const k = (c.username || c.id).toLowerCase();
    if (!cMap.has(k)) cMap.set(k, c);
  }
  memoryCreators = Array.from(cMap.values()).slice(0, MAX_CACHED_CREATORS);
  void persistPool();
}

export const instagramEngine = {
  async getCachedMixedFeed(options: {
    page?: number;
    pageSize?: number;
    excludeIds?: Set<string>;
    minDurationSec?: number;
    maxDurationSec?: number;
    mediaOnly?: 'video';
  } = {}): Promise<{
    posts: Post[];
    creators: InstagramCreatorSummary[];
    hasMore: boolean;
  }> {
    await hydrateOnce();
    memoryPosts = memoryPosts.filter(isAuthenticInstagramPost);
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.max(4, options.pageSize || 10);
    const eligible = memoryPosts.filter((p) => {
      if (options.mediaOnly === 'video' && p.mediaType !== 'video') {
        return false;
      }
      const ext = String(p.externalId || '');
      if (options.excludeIds && (options.excludeIds.has(p.id) || (ext && options.excludeIds.has(ext)))) {
        return false;
      }
      if (p.mediaType === 'video') {
        const dur = parseDurationSec(p.videoDuration);
        if (options.minDurationSec && dur < options.minDurationSec) return false;
        if (options.maxDurationSec && dur > options.maxDurationSec) return false;
      } else if (options.minDurationSec && options.minDurationSec > 0) {
        return false;
      }
      return true;
    });
    if (eligible.length === 0) {
      return { posts: [], creators: memoryCreators.slice(0, 8), hasMore: false };
    }
    const seed = `${getSessionSeed()}_ig_${page}`;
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

  async searchCached(query: string) {
    await hydrateOnce();
    memoryPosts = memoryPosts.filter(isAuthenticInstagramPost);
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
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
  }) {
    await hydrateOnce();
    memoryPosts = memoryPosts.filter(isAuthenticInstagramPost);
    const targetHandle = String(params.username || '').replace(/^@/, '').trim().toLowerCase();
    const targetName = String(params.displayName || '').trim().toLowerCase();
    const matchedPosts = memoryPosts.filter(
      (p) =>
        (targetHandle && p.author.username.toLowerCase() === targetHandle) ||
        (targetName && p.author.displayName.toLowerCase() === targetName) ||
        (params.userId && p.author.id === params.userId)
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
    return {
      creator: {
        id: matchedCreator?.id || firstAuthor?.id || params.userId || `instagram_${handle}`,
        source: 'instagram' as const,
        displayName,
        username: handle,
        avatar: matchedCreator?.avatar || firstAuthor?.avatar || params.avatar || '',
        bio: matchedCreator?.bio || '',
        isVerified: Boolean(firstAuthor?.isVerified),
        followerCount: matchedCreator?.followersCount || 0,
        followingCount: 0,
        heartCount: matchedPosts.reduce((sum, p) => sum + (p.stats?.likes || 0), 0),
        videoCount: matchedPosts.length,
        profileUrl: `https://www.instagram.com/${encodeURIComponent(handle)}/`,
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
          aspectRatio: '9:16' as const,
          views: p.stats?.views || 0,
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
          shares: p.stats?.shares || 0,
          createdAt: p.createdAt,
          source: 'instagram' as const,
        };
      }),
      nextCursor: null,
      hasMore: false,
    };
  },
};

export const INSTAGRAM_ENGINE_META = {
  id: 'instagram',
  label: 'Instagram',
  serverless: true,
  isolatedStorageKey: IG_POOL_KEY,
} as const;
