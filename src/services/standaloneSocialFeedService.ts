/**
 * Standalone Browser-Direct Multi-Platform Social Service (TikTok / Instagram / Facebook / RedNote / Bilibili / Douyin)
 * Runs completely independently of the MOTHERLAND backend server so Reels, Videos,
 * Stories, and Multi-Platform Search appear immediately at 0ms while any backend
 * wakes up silently in the background.
 */

import type { PlatformSource, Post, SearchAccountResult, Story } from '../types';
import { directMetaSocialService } from './directMetaSocialService';
import { directTikTokService } from './directTikTokService';
import { directChineseSocialService } from './directChineseSocialService';
import { isAppOnline } from './offlineVideoEngine';
import {
  computeCountryAndHubScore,
  distributeFeedByCountryRule,
  getStoredUserCountry,
} from './countryCatalog';
import {
  filterPlayableVideos,
  isNonPlayableMediaUrl,
  isVideoPlayableCandidate,
} from './brokenVideoGuard';

export interface StandaloneSocialCreator {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: PlatformSource;
  bio?: string;
  followersCount?: number;
}

export function unwrapDirectMediaUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  if (rawUrl.startsWith('/api/helper-bd/stream?') || rawUrl.startsWith('/api/helper-bd/image?')) {
    // Bilibili CDNs strictly require server-side Referer header; keep those wrapped
    if (/(bilivideo|hdslb|bilibili)/i.test(rawUrl)) {
      return rawUrl;
    }
    try {
      const qs = rawUrl.split('?')[1] || '';
      const target = new URLSearchParams(qs).get('url');
      if (target && /^https?:\/\//i.test(target)) {
        if (/(bilivideo|hdslb|bilibili)/i.test(target)) {
          return rawUrl;
        }
        return target;
      }
    } catch {
      // fall through
    }
  }
  return rawUrl;
}

function normalizePostForBrowser(p: Post): Post {
  const unwrappedMedia = unwrapDirectMediaUrl(p.mediaUrl);
  const unwrappedThumb = unwrapDirectMediaUrl(p.thumbnailUrl);
  const unwrappedImages = Array.isArray(p.images)
    ? p.images.map((u) => unwrapDirectMediaUrl(u) || u).filter(Boolean)
    : p.images;
  return {
    ...p,
    mediaUrl: unwrappedMedia || p.mediaUrl,
    thumbnailUrl: unwrappedThumb || p.thumbnailUrl,
    ...(unwrappedImages ? { images: unwrappedImages } : {}),
  };
}

function interleaveSocialBuckets(
  tkList: Post[],
  igList: Post[],
  fbList: Post[],
  _rnList: Post[],
  bbList: Post[],
  _dyList: Post[],
  limit: number
): Post[] {
  const merged: Post[] = [];
  const seen = new Set<string>();
  const pushUnique = (post: Post | undefined) => {
    if (!post || seen.has(post.id)) return;
    seen.add(post.id);
    merged.push(post);
  };

  // Exact platform sequence after YouTube: Bilibili -> TikTok -> Instagram -> Facebook
  const maxLen = Math.max(bbList.length, tkList.length, igList.length, fbList.length);
  for (let i = 0; i < maxLen && merged.length < limit; i++) {
    if (i < bbList.length && merged.length < limit) pushUnique(bbList[i]);
    if (i < tkList.length && merged.length < limit) pushUnique(tkList[i]);
    if (i < igList.length && merged.length < limit) pushUnique(igList[i]);
    if (i < fbList.length && merged.length < limit) pushUnique(fbList[i]);
  }
  return merged;
}

export const standaloneSocialFeedService = {
  async getMixedFeed(
    page = 1,
    pageSize = 15,
    signal?: AbortSignal,
    options?: {
      bucket?: 'home' | 'shorts' | 'video' | 'facebook' | 'instagram' | 'tiktok' | 'bilibili';
      excludeIds?: Set<string>;
      minDurationSec?: number;
      maxDurationSec?: number;
      sourceFilter?: 'bilibili' | 'tiktok' | 'instagram' | 'facebook';
      mediaOnly?: 'video';
      query?: string;
    }
  ): Promise<{
    posts: Post[];
    creators: StandaloneSocialCreator[];
    hasMore: boolean;
  }> {
    if (!isAppOnline()) {
      return { posts: [], creators: [], hasMore: false };
    }

    const bucket = options?.bucket;
    const sourceFilter = options?.sourceFilter;
    const wantsMixedFormats =
      (sourceFilter === 'instagram' || sourceFilter === 'facebook') &&
      options?.mediaOnly !== 'video' &&
      bucket !== 'shorts' &&
      !(options?.minDurationSec && options.minDurationSec > 0);
    const queryLower = String(options?.query || '').trim().toLowerCase();
    const maxDurOpt = options?.maxDurationSec ?? (!sourceFilter && (bucket === 'home' || bucket === 'shorts') ? 120 : undefined);
    const [tkRes, metaRes, cnRes] = await Promise.all([
      !sourceFilter || sourceFilter === 'tiktok'
        ? directTikTokService
            .getDirectTikTokMixedFeed({
              page,
              pageSize: sourceFilter ? Math.max(12, pageSize) : Math.max(8, Math.ceil(pageSize * 0.75)),
              signal,
              excludeIds: options?.excludeIds,
              minDurationSec: options?.minDurationSec,
              maxDurationSec: maxDurOpt,
            })
            .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false }))
        : Promise.resolve({ posts: [] as Post[], creators: [], hasMore: false }),
      !sourceFilter || sourceFilter === 'instagram' || sourceFilter === 'facebook'
        ? directMetaSocialService
            .getCachedMixedFeed({
              page,
              pageSize: sourceFilter ? Math.max(14, pageSize) : Math.max(10, Math.ceil(pageSize * 0.85)),
              excludeIds: options?.excludeIds,
              minDurationSec: options?.minDurationSec,
              maxDurationSec: maxDurOpt,
              mediaOnly: wantsMixedFormats ? undefined : 'video',
            })
            .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false }))
        : Promise.resolve({ posts: [] as Post[], creators: [], hasMore: false }),
      !sourceFilter || sourceFilter === 'bilibili'
        ? directChineseSocialService
            .getCachedMixedFeed({
              page,
              pageSize: sourceFilter ? Math.max(12, pageSize) : Math.max(8, Math.ceil(pageSize * 0.75)),
              excludeIds: options?.excludeIds,
              minDurationSec: options?.minDurationSec,
              maxDurationSec: maxDurOpt,
            })
            .catch(() => ({ posts: [] as Post[], creators: [], hasMore: false }))
        : Promise.resolve({ posts: [] as Post[], creators: [], hasMore: false }),
    ]);

    const queryTokens = queryLower
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);

    const filterLane = (list: Post[]) => {
      const qFiltered = queryLower
        ? list.filter((p) => {
            const hay = `${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''} ${(p.hashtags || []).join(' ')} ${p.categoryLabel || ''}`.toLowerCase();
            if (hay.includes(queryLower)) return true;
            return queryTokens.length > 0 && queryTokens.every((t) => hay.includes(t));
          })
        : list;
      if (sourceFilter || (bucket !== 'home' && bucket !== 'shorts')) return qFiltered;
      const want = bucket === 'home' ? 0 : 1;
      return qFiltered.filter((p) => {
        const s = String(p.externalId || p.id);
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) {
          h ^= s.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return (h >>> 0) % 2 === want;
      });
    };

    const rankPlatform98 = (list: Post[], src: 'tiktok' | 'instagram' | 'facebook' | 'bilibili') => {
      if (list.length <= 1) return list;
      const country = getStoredUserCountry();
      if (src === 'bilibili' && country !== 'CN') return list;
      return distributeFeedByCountryRule(
        list.map((item, idx) => ({
          item,
          id: String(item.externalId || item.id),
          categoryId: item.categoryId,
          creatorId: item.author?.id,
          countryCode: item.countryCode,
          language: item.language,
          text: `${item.content || ''} ${(item.hashtags || []).join(' ')} ${item.author?.displayName || ''} ${item.author?.username || ''}`,
          source: item.source,
          score:
            computeCountryAndHubScore({
              selectedCountry: country,
              itemCountryCode: item.countryCode,
              language: item.language,
              text: `${item.content || ''} ${(item.hashtags || []).join(' ')} ${item.author?.displayName || ''}`,
              source: item.source,
              scale: 'social',
            }) +
            Math.max(0, list.length - idx) * 0.05,
        })),
        { selectedCountry: country, limit: list.length, page, minCreatorGap: 1 }
      );
    };

    const strictVideoFilter = (list: Post[]): Post[] =>
      filterPlayableVideos(list).filter(
        (p) => p.mediaType !== 'image' && p.mediaType !== 'none'
      );

    const filterMetaFormat = (list: Post[], src: 'instagram' | 'facebook'): Post[] => {
      if (!wantsMixedFormats) return strictVideoFilter(list);
      return filterPlayableVideos(list).filter((p) => {
        if (src === 'instagram' && p.mediaType === 'none') return false;
        if (p.mediaType === 'none') return String(p.content || '').trim().length >= 8;
        if (p.mediaType === 'image') {
          return Boolean(p.mediaUrl || (Array.isArray(p.images) && p.images.length > 0));
        }
        return true;
      });
    };

    const tkList = rankPlatform98(
      filterLane(strictVideoFilter((tkRes.posts || []).map(normalizePostForBrowser))),
      'tiktok'
    );
    const igList = rankPlatform98(
      filterLane(
        filterMetaFormat(
          (metaRes.posts || []).filter((p) => p.source === 'instagram').map(normalizePostForBrowser),
          'instagram'
        )
      ),
      'instagram'
    );
    const fbList = rankPlatform98(
      filterLane(
        filterMetaFormat(
          (metaRes.posts || []).filter((p) => p.source === 'facebook').map(normalizePostForBrowser),
          'facebook'
        )
      ),
      'facebook'
    );
    const rnList = filterLane(
      strictVideoFilter(
        (cnRes.posts || []).filter((p) => p.source === 'rednote').map(normalizePostForBrowser)
      )
    );
    const bbList = filterLane(
      strictVideoFilter(
        (cnRes.posts || []).filter((p) => p.source === 'bilibili').map(normalizePostForBrowser)
      )
    );
    const dyList = filterLane(
      strictVideoFilter(
        (cnRes.posts || []).filter((p) => p.source === 'douyin').map(normalizePostForBrowser)
      )
    );

    const posts = sourceFilter
      ? (sourceFilter === 'bilibili'
          ? bbList
          : sourceFilter === 'tiktok'
            ? tkList
            : sourceFilter === 'instagram'
              ? igList
              : fbList
        ).slice(0, pageSize)
      : strictVideoFilter(
          interleaveSocialBuckets(tkList, igList, fbList, rnList, bbList, dyList, pageSize)
        );

    const creatorMap = new Map<string, StandaloneSocialCreator>();
    for (const c of [...(tkRes.creators || []), ...(metaRes.creators || []), ...(cnRes.creators || [])]) {
      const k = `${c.source}:${(c.username || c.id).toLowerCase()}`;
      if (!creatorMap.has(k)) creatorMap.set(k, c);
    }
    for (const p of posts) {
      const handle = p.author?.username || p.author?.id;
      if (!handle) continue;
      const k = `${p.source}:${handle.toLowerCase()}`;
      if (!creatorMap.has(k)) {
        creatorMap.set(k, {
          id: p.author.id,
          displayName: p.author.displayName,
          username: p.author.username,
          avatar: p.author.avatar,
          source: p.source,
        });
      }
    }

    return {
      posts,
      creators: Array.from(creatorMap.values()).slice(0, 24),
      hasMore: Boolean(tkRes.hasMore || metaRes.hasMore || cnRes.hasMore || posts.length > 0),
    };
  },

  async getStandaloneStories(limit = 15, signal?: AbortSignal): Promise<Story[]> {
    const feed = await this.getMixedFeed(1, limit, signal);
    const now = Date.now();
    const expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
    const seenAuthors = new Set<string>();
    const stories: Story[] = [];

    for (const p of feed.posts) {
      if (!isVideoPlayableCandidate(p)) continue;
      const cleanMedia = unwrapDirectMediaUrl(p.mediaUrl) || unwrapDirectMediaUrl(p.thumbnailUrl);
      if (!cleanMedia) continue;
      if (p.mediaType === 'video' && isNonPlayableMediaUrl(cleanMedia)) continue;
      const authorKey = `${p.source}:${(p.author?.username || p.author?.displayName || p.id).toLowerCase()}`;
      if (seenAuthors.has(authorKey)) continue;
      seenAuthors.add(authorKey);

      stories.push({
        id: `story_${p.id}`,
        userId: p.author?.id || `${p.source}_creator`,
        userDisplayName: p.author?.displayName || p.source,
        userUsername: p.author?.username || p.source,
        userAvatar: unwrapDirectMediaUrl(p.author?.avatar) || unwrapDirectMediaUrl(p.thumbnailUrl) || '',
        source: p.source,
        originalUrl: p.originalUrl,
        mediaUrl: cleanMedia,
        mediaType: p.mediaType === 'video' ? 'video' : 'image',
        caption: p.content,
        createdAt: p.createdAt || new Date(now).toISOString(),
        expiresAt,
        viewersCount: Math.max(120, Math.round((p.stats?.views || 4000) / 80)),
        isViewed: false,
        isOwn: false,
      });

      if (stories.length >= limit) break;
    }

    return stories;
  },

  async searchDirect(
    query: string,
    signal?: AbortSignal
  ): Promise<{
    posts: Post[];
    accounts: SearchAccountResult[];
  }> {
    const clean = query.trim();
    if (!clean) return { posts: [], accounts: [] };

    const [tkCached, metaCached, cnCached] = await Promise.all([
      directTikTokService.searchCached(clean).catch(() => ({ posts: [] as Post[], creators: [] })),
      directMetaSocialService.searchCached(clean).catch(() => ({ posts: [] as Post[], creators: [] })),
      directChineseSocialService.searchCached(clean).catch(() => ({ posts: [] as Post[], creators: [] })),
    ]);

    let tkPosts = filterPlayableVideos((tkCached.posts || []).map(normalizePostForBrowser));
    let igPosts = filterPlayableVideos(
      (metaCached.posts || []).filter((p) => p.source === 'instagram').map(normalizePostForBrowser)
    );
    let fbPosts = filterPlayableVideos(
      (metaCached.posts || []).filter((p) => p.source === 'facebook').map(normalizePostForBrowser)
    );
    let rnPosts = filterPlayableVideos(
      (cnCached.posts || []).filter((p) => p.source === 'rednote').map(normalizePostForBrowser)
    );
    let bbPosts = filterPlayableVideos(
      (cnCached.posts || []).filter((p) => p.source === 'bilibili').map(normalizePostForBrowser)
    );
    let dyPosts = filterPlayableVideos(
      (cnCached.posts || []).filter((p) => p.source === 'douyin').map(normalizePostForBrowser)
    );

    // If local pools don't have cached matches yet, supplement from live browser-direct discovery
    if (
      tkPosts.length === 0 &&
      igPosts.length === 0 &&
      fbPosts.length === 0 &&
      rnPosts.length === 0 &&
      bbPosts.length === 0 &&
      dyPosts.length === 0
    ) {
      const liveFeed = await this.getMixedFeed(1, 18, signal).catch(() => ({
        posts: [] as Post[],
        creators: [] as StandaloneSocialCreator[],
      }));
      const qLower = clean.toLowerCase();
      const directMatches = liveFeed.posts.filter(
        (p) =>
          p.content.toLowerCase().includes(qLower) ||
          p.author.displayName.toLowerCase().includes(qLower) ||
          p.author.username.toLowerCase().includes(qLower)
      );
      const pool = directMatches.length > 0 ? directMatches : liveFeed.posts;
      tkPosts = pool.filter((p) => p.source === 'tiktok');
      igPosts = pool.filter((p) => p.source === 'instagram');
      fbPosts = pool.filter((p) => p.source === 'facebook');
      rnPosts = pool.filter((p) => p.source === 'rednote');
      bbPosts = pool.filter((p) => p.source === 'bilibili');
      dyPosts = pool.filter((p) => p.source === 'douyin');
    }

    const posts = filterPlayableVideos(
      interleaveSocialBuckets(tkPosts, igPosts, fbPosts, rnPosts, bbPosts, dyPosts, 18)
    );
    const accountMap = new Map<string, SearchAccountResult>();
    const pushCreator = (c: {
      id: string;
      source: PlatformSource;
      displayName: string;
      username: string;
      avatar: string;
      followersCount?: number;
    }) => {
      const key = `${c.source}:${(c.username || c.id).toLowerCase()}`;
      if (accountMap.has(key)) return;
      accountMap.set(key, {
        id: c.id,
        source: c.source,
        displayName: c.displayName,
        username: c.username,
        avatar: unwrapDirectMediaUrl(c.avatar) || c.avatar,
        followerCount: c.followersCount,
      });
    };

    for (const c of tkCached.creators || []) pushCreator(c);
    for (const c of metaCached.creators || []) pushCreator(c);
    for (const c of cnCached.creators || []) pushCreator(c);
    for (const p of posts) {
      if (p.author?.displayName) {
        pushCreator({
          id: p.author.id,
          source: p.source,
          displayName: p.author.displayName,
          username: p.author.username,
          avatar: p.author.avatar,
        });
      }
    }

    return {
      posts,
      accounts: Array.from(accountMap.values()),
    };
  },
};
