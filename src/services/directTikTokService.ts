/**
 * Direct Browser <-> TikTok Discovery, Creator & Comments Service
 * Runs independently from the MOTHERLAND backend server using direct CORS-enabled
 * endpoints when allowed and a lightweight persistent IndexedDB/memory pool.
 */

import type { PlatformSource, Post } from '../types';
import { getStoredUserCountry } from './countryCatalog';
import { getSessionSeed } from './watchSuppression';
import {
  filterPlayableVideos,
  isNonPlayableMediaUrl,
  isVideoPlayableCandidate,
} from './brokenVideoGuard';

export interface DirectTikTokCreatorSummary {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: 'tiktok';
  bio?: string;
  followersCount?: number;
}

export interface DirectTikTokCreatorProfile {
  creator: {
    id: string;
    source: 'tiktok';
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
    source: 'tiktok';
  }>;
}

const IDB_NAME = 'motherland_direct_social_v1';
const IDB_STORE = 'social_cache';
const TIKTOK_POOL_KEY = 'tiktok_pool_v1';
const MAX_CACHED_POSTS = 140;
const MAX_CACHED_CREATORS = 60;

const REGION_FEED_ROTATION: Record<string, string[]> = {
  BD: ['BD', 'IN', 'PK', 'NP'],
  IN: ['IN', 'BD', 'PK', 'NP'],
  PK: ['PK', 'BD', 'IN', 'NP'],
  NP: ['NP', 'IN', 'BD', 'PK'],
};

let memoryPosts: Post[] = [];
let memoryCreators: DirectTikTokCreatorSummary[] = [];
let hydratedOnce = false;
let lastDirectAttemptAt = 0;
let directCooldownUntil = 0;

function formatDuration(sec: number): string {
  const clean = Math.max(1, Math.round(sec || 18));
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function isSyntheticHandle(handle?: string): boolean {
  if (!handle) return true;
  return /^user_\d+$/i.test(handle.trim()) || /^creator_?\d*$/i.test(handle.trim());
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

async function hydratePoolOnce(): Promise<void> {
  if (hydratedOnce) return;
  hydratedOnce = true;
  try {
    const db = await openSocialIdb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(TIKTOK_POOL_KEY);
        req.onsuccess = () => {
          const val = req.result;
          if (val && Array.isArray(val.posts)) {
            const seenP = new Set(memoryPosts.map((p) => p.id));
            for (const p of val.posts) {
              if (p?.id && !seenP.has(p.id)) {
                seenP.add(p.id);
                memoryPosts.push(p);
              }
            }
          }
          if (val && Array.isArray(val.creators)) {
            const seenC = new Set(memoryCreators.map((c) => c.username || c.id));
            for (const c of val.creators) {
              const key = c?.username || c?.id;
              if (key && !seenC.has(key)) {
                seenC.add(key);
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
    memoryPosts = filterPlayableVideos(memoryPosts);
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
      key: TIKTOK_POOL_KEY,
      updatedAt: Date.now(),
      posts: memoryPosts.slice(0, MAX_CACHED_POSTS),
      creators: memoryCreators.slice(0, MAX_CACHED_CREATORS),
    });
  } catch {
    // ignore IndexedDB errors
  }
}

export function mirrorTikTokData(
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
  const tkPosts = filterPlayableVideos(
    posts.filter((p) => p?.source === 'tiktok' && p.mediaUrl && !isSyntheticHandle(p.author?.username))
  );
  const tkCreators = creators.filter(
    (c): c is DirectTikTokCreatorSummary =>
      c?.source === 'tiktok' && Boolean(c.displayName) && !isSyntheticHandle(c.username)
  );
  if (tkPosts.length === 0 && tkCreators.length === 0) return;

  const postMap = new Map<string, Post>();
  for (const p of tkPosts) postMap.set(p.id, p);
  for (const p of filterPlayableVideos(memoryPosts)) if (!postMap.has(p.id)) postMap.set(p.id, p);
  memoryPosts = Array.from(postMap.values()).slice(0, MAX_CACHED_POSTS);

  const creatorMap = new Map<string, DirectTikTokCreatorSummary>();
  for (const c of tkCreators) {
    const k = (c.username || c.id).toLowerCase();
    creatorMap.set(k, c);
  }
  for (const c of memoryCreators) {
    const k = (c.username || c.id).toLowerCase();
    if (!creatorMap.has(k)) creatorMap.set(k, c);
  }
  memoryCreators = Array.from(creatorMap.values()).slice(0, MAX_CACHED_CREATORS);
  void persistPool();
}

function mapTikWmVideoToPost(item: any): Post | null {
  // Reject TikTok photo-mode slideshows (often return .mp3 audio in `play` and images[])
  if (Array.isArray(item?.images) && item.images.length > 0) return null;
  const durationSec = Number(item?.duration || 0);
  if (!Number.isFinite(durationSec) || durationSec <= 0) return null;

  const rawId = String(item?.video_id || item?.id || '').trim();
  const candidates = [item?.play, item?.hdplay, item?.wmplay]
    .map((u) => String(u || '').trim())
    .filter((u) => Boolean(u) && !isNonPlayableMediaUrl(u, { allowResolveStream: false }));
  const playUrl = candidates[0] || '';
  const handle = String(item?.author?.unique_id || '').trim();
  const displayName = String(item?.author?.nickname || handle || '').trim();
  if (!rawId || !playUrl || !handle || isSyntheticHandle(handle)) return null;

  const createdSec = Number(item?.create_time || 0);
  const mapped: Post = {
    id: `tk_${rawId}`,
    source: 'tiktok',
    externalId: rawId,
    originalUrl: `https://www.tiktok.com/@${encodeURIComponent(handle)}/video/${encodeURIComponent(rawId)}`,
    author: {
      id: `tk_user_${String(item?.author?.id || handle)}`,
      displayName: displayName || handle,
      username: handle,
      avatar: String(item?.author?.avatar || ''),
      isVerified: Boolean(item?.author?.verified),
    },
    content: String(item?.title || `${displayName} on TikTok`).trim(),
    mediaType: 'video',
    mediaUrl: playUrl,
    thumbnailUrl: String(item?.cover || item?.origin_cover || ''),
    mediaAspectRatio: '9:16',
    videoDuration: formatDuration(durationSec),
    hashtags: ['tiktok'],
    audience: 'public',
    stats: {
      likes: Number(item?.digg_count || 0),
      comments: Number(item?.comment_count || 0),
      shares: Number(item?.share_count || 0),
      views: Number(item?.play_count || 0),
    },
    createdAt: createdSec > 0 ? new Date(createdSec * 1000).toISOString() : new Date().toISOString(),
  };
  return isVideoPlayableCandidate(mapped) ? mapped : null;
}

async function fetchDirectTikWmFeed(region: string, count = 14, signal?: AbortSignal): Promise<{
  posts: Post[];
  creators: DirectTikTokCreatorSummary[];
}> {
  if (Date.now() < directCooldownUntil) {
    return { posts: [], creators: [] };
  }
  try {
    lastDirectAttemptAt = Date.now();
    const res = await fetch(
      `https://www.tikwm.com/api/feed/list?region=${encodeURIComponent(region)}&count=${count}`,
      { signal }
    );
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) {
        directCooldownUntil = Date.now() + 3 * 60 * 1000;
      }
      return { posts: [], creators: [] };
    }
    const data: any = await res.json();
    const rawList = Array.isArray(data?.data) ? data.data : [];
    const posts: Post[] = [];
    const creators: DirectTikTokCreatorSummary[] = [];
    const seenC = new Set<string>();
    for (const item of rawList) {
      const mapped = mapTikWmVideoToPost(item);
      if (!mapped) continue;
      posts.push(mapped);
      if (!seenC.has(mapped.author.username)) {
        seenC.add(mapped.author.username);
        creators.push({
          id: mapped.author.id,
          displayName: mapped.author.displayName,
          username: mapped.author.username,
          avatar: mapped.author.avatar,
          source: 'tiktok',
          followersCount: Number(item?.author?.follower_count || 0) || undefined,
        });
      }
    }
    if (posts.length > 0) {
      mirrorTikTokData(posts, creators);
    }
    return { posts, creators };
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    directCooldownUntil = Date.now() + 2 * 60 * 1000;
    return { posts: [], creators: [] };
  }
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

export const directTikTokService = {
  async getDirectTikTokMixedFeed(options: {
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
    excludeIds?: Set<string>;
    minDurationSec?: number;
    maxDurationSec?: number;
  } = {}): Promise<{
    posts: Post[];
    creators: DirectTikTokCreatorSummary[];
    hasMore: boolean;
  }> {
    await hydratePoolOnce();
    memoryPosts = filterPlayableVideos(memoryPosts);
    const page = Math.max(1, options.page || 1);
    const pageSize = Math.max(4, options.pageSize || 10);
    const country = getStoredUserCountry() || 'BD';
    const regions = REGION_FEED_ROTATION[country] || ['BD', 'IN', 'PK', 'NP'];
    const targetRegion = regions[(page - 1) % regions.length];

    let livePosts: Post[] = [];
    let liveCreators: DirectTikTokCreatorSummary[] = [];
    const filterEligible = (list: Post[]) =>
      list.filter((p) => {
        const ext = String(p.externalId || '');
        if (options.excludeIds && (options.excludeIds.has(p.id) || (ext && options.excludeIds.has(ext)))) {
          return false;
        }
        const dur = parseDurationSec(p.videoDuration);
        if (options.minDurationSec && dur < options.minDurationSec) return false;
        if (options.maxDurationSec && dur > options.maxDurationSec) return false;
        return true;
      });

    const cachedEligibleCount = filterEligible(memoryPosts).length;
    if (Date.now() - lastDirectAttemptAt > 1200 || cachedEligibleCount < pageSize) {
      const fetchCount = options.minDurationSec ? 28 : Math.min(22, pageSize + 6);
      const directRes = await fetchDirectTikWmFeed(targetRegion, fetchCount, options.signal);
      livePosts = directRes.posts;
      liveCreators = directRes.creators;
      // When looking specifically for >2min long TikTok videos, also sample GB/US if needed
      if (options.minDurationSec && filterEligible([...livePosts, ...memoryPosts]).length < 3) {
        const extraRes = await fetchDirectTikWmFeed(page % 2 === 0 ? 'US' : 'GB', 28, options.signal);
        livePosts = [...livePosts, ...extraRes.posts];
        liveCreators = [...liveCreators, ...extraRes.creators];
      }
    }

    const combinedPool = filterEligible(filterPlayableVideos([...livePosts, ...memoryPosts])).filter(
      (p, i, arr) => arr.findIndex((x) => x.id === p.id) === i
    );
    const seed = `${getSessionSeed()}_tk_${page}`;
    const ordered = [...combinedPool].sort(
      (a, b) => (hashSeed(`${seed}_${a.id}`) % 1000) - (hashSeed(`${seed}_${b.id}`) % 1000)
    );
    const start = ((page - 1) * pageSize) % Math.max(1, ordered.length);
    const slice = ordered.slice(start, start + pageSize);

    const creatorPool = [...liveCreators, ...memoryCreators].filter(
      (c, i, arr) => arr.findIndex((x) => x.username === c.username) === i
    );

    return {
      posts: slice,
      creators: creatorPool.slice(0, 12),
      hasMore: combinedPool.length > pageSize || Date.now() >= directCooldownUntil,
    };
  },

  async searchCached(query: string): Promise<{
    posts: Post[];
    creators: DirectTikTokCreatorSummary[];
  }> {
    await hydratePoolOnce();
    memoryPosts = filterPlayableVideos(memoryPosts);
    const q = query.trim().toLowerCase();
    if (!q) return { posts: [], creators: [] };
    const matchedPosts = memoryPosts
      .filter(
        (p) =>
          p.content.toLowerCase().includes(q) ||
          p.author.displayName.toLowerCase().includes(q) ||
          p.author.username.toLowerCase().includes(q)
      )
      .slice(0, 12);
    const matchedCreators = memoryCreators
      .filter(
        (c) =>
          c.displayName.toLowerCase().includes(q) || c.username.toLowerCase().includes(q)
      )
      .slice(0, 8);
    return { posts: matchedPosts, creators: matchedCreators };
  },

  async getCachedCreatorProfile(params: {
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
  }): Promise<DirectTikTokCreatorProfile | null> {
    await hydratePoolOnce();
    memoryPosts = filterPlayableVideos(memoryPosts);
    const targetHandle = String(params.username || '').trim().toLowerCase();
    const targetName = String(params.displayName || '').trim().toLowerCase();
    const matchedPosts = memoryPosts.filter((p) => {
      const h = (p.author.username || '').toLowerCase();
      const d = (p.author.displayName || '').toLowerCase();
      return (
        isVideoPlayableCandidate(p) &&
        ((targetHandle && h === targetHandle) ||
          (targetName && d === targetName) ||
          (params.userId && p.author.id === params.userId))
      );
    });
    const matchedCreator = memoryCreators.find(
      (c) =>
        (targetHandle && c.username.toLowerCase() === targetHandle) ||
        (targetName && c.displayName.toLowerCase() === targetName) ||
        (params.userId && c.id === params.userId)
    );
    if (matchedPosts.length === 0 && !matchedCreator) return null;

    const firstAuthor = matchedPosts[0]?.author;
    const handle = matchedCreator?.username || firstAuthor?.username || params.username || '';
    const displayName = matchedCreator?.displayName || firstAuthor?.displayName || params.displayName || handle;
    return {
      creator: {
        id: matchedCreator?.id || firstAuthor?.id || params.userId || `tiktok_${handle}`,
        source: 'tiktok',
        displayName,
        username: handle,
        avatar: matchedCreator?.avatar || firstAuthor?.avatar || params.avatar || '',
        bio: matchedCreator?.bio || '',
        isVerified: Boolean(firstAuthor?.isVerified),
        followerCount: matchedCreator?.followersCount || 0,
        followingCount: 0,
        heartCount: matchedPosts.reduce((sum, p) => sum + (p.stats?.likes || 0), 0),
        videoCount: matchedPosts.length,
        profileUrl: handle ? `https://www.tiktok.com/@${encodeURIComponent(handle)}` : 'https://www.tiktok.com/',
      },
      videos: matchedPosts.map((p) => {
        const parts = String(p.videoDuration || '0:22').split(':');
        const durSec =
          parts.length === 2 ? Number(parts[0]) * 60 + Number(parts[1]) : Number(parts[0]) || 22;
        return {
          id: p.id,
          title: p.content,
          thumbnailUrl: p.thumbnailUrl || '',
          videoUrl: p.mediaUrl || '',
          duration: p.videoDuration || '0:22',
          durationSeconds: Math.max(5, durSec),
          aspectRatio: '9:16',
          views: p.stats?.views || 0,
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
          shares: p.stats?.shares || 0,
          createdAt: p.createdAt,
          source: 'tiktok',
        };
      }),
    };
  },
};
