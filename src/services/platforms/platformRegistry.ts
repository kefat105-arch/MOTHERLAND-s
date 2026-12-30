/**
 * Central Protected Platform & Module Registry
 * Ensures every platform and core subsystem runs in its own isolated domain file
 * and operates serverlessly when the backend server is unavailable.
 */

import { YOUTUBE_ENGINE_META } from './youtubeEngine';
import { LIVE_TV_ENGINE_META } from './liveTvEngine';
import { TIKTOK_ENGINE_META } from './tiktokEngine';
import { BILIBILI_ENGINE_META } from './bilibiliEngine';
import { INSTAGRAM_ENGINE_META } from './instagramEngine';
import { FACEBOOK_ENGINE_META } from './facebookEngine';

export const PROTECTED_PLATFORM_ENGINES = {
  youtube: YOUTUBE_ENGINE_META,
  live_tv: LIVE_TV_ENGINE_META,
  tiktok: TIKTOK_ENGINE_META,
  bilibili: BILIBILI_ENGINE_META,
  instagram: INSTAGRAM_ENGINE_META,
  facebook: FACEBOOK_ENGINE_META,
} as const;

export type ProtectedPlatformId = keyof typeof PROTECTED_PLATFORM_ENGINES;
