/**
 * Protected Isolated YouTube Platform Engine
 * Wraps the standalone browser-direct YouTube service so YouTube logic
 * stays completely isolated from other platforms and server outages.
 */

export { directYouTubeService as youtubeEngine } from '../directYouTubeService';
export const YOUTUBE_ENGINE_META = {
  id: 'youtube',
  label: 'YouTube',
  serverless: true,
  isolatedStorageKey: 'motherland_direct_yt_v1',
} as const;
