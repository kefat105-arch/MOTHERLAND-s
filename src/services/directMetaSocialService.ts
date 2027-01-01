/**
 * Instagram & Facebook Compatibility Bridge
 * Delegates to completely isolated `instagramEngine` and `facebookEngine` modules
 * so Instagram and Facebook keep independent caches and zero server dependence.
 */

import type { PlatformSource, Post } from '../types';
import { instagramEngine, mirrorInstagramData } from './platforms/instagramEngine';
import { facebookEngine, mirrorFacebookData } from './platforms/facebookEngine';

export interface MetaSocialCreatorSummary {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: 'instagram' | 'facebook';
  bio?: string;
  followersCount?: number;
}

export function isAuthenticMetaPost(p?: Post | null): boolean {
  if (!p) return false;
  return p.source === 'instagram' || p.source === 'facebook';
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
  mirrorInstagramData(posts, creators);
  mirrorFacebookData(posts, creators);
}

export const directMetaSocialService = {
  async getCachedMixedFeed(options: {
    page?: number;
    pageSize?: number;
    excludeIds?: Set<string>;
    minDurationSec?: number;
    maxDurationSec?: number;
    mediaOnly?: 'video';
  } = {}) {
    const [ig, fb] = await Promise.all([
      instagramEngine.getCachedMixedFeed(options),
      facebookEngine.getCachedMixedFeed(options),
    ]);
    const posts: Post[] = [];
    const maxLen = Math.max(ig.posts.length, fb.posts.length);
    for (let i = 0; i < maxLen; i++) {
      if (ig.posts[i]) posts.push(ig.posts[i]);
      if (fb.posts[i]) posts.push(fb.posts[i]);
    }
    return {
      posts: posts.slice(0, options.pageSize || 12),
      creators: [...ig.creators, ...fb.creators].slice(0, 12) as MetaSocialCreatorSummary[],
      hasMore: ig.hasMore || fb.hasMore,
    };
  },

  async searchCached(query: string) {
    const [ig, fb] = await Promise.all([
      instagramEngine.searchCached(query),
      facebookEngine.searchCached(query),
    ]);
    return {
      posts: [...ig.posts, ...fb.posts].slice(0, 16),
      creators: [...ig.creators, ...fb.creators].slice(0, 10) as MetaSocialCreatorSummary[],
    };
  },

  async getCachedCreatorProfile(params: {
    source: 'instagram' | 'facebook';
    username?: string;
    userId?: string;
    displayName?: string;
    avatar?: string;
  }) {
    if (params.source === 'instagram') {
      return instagramEngine.getCachedCreatorProfile(params);
    }
    return facebookEngine.getCachedCreatorProfile(params);
  },
};

