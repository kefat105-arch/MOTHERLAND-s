/**
 * Protected Isolated Live TV Platform Engine
 * Wraps the standalone serverless Live TV IPTV & EPG service so Live TV logic
 * stays completely isolated from other platforms and backend servers.
 */

export * from '../serverlessLiveTvService';
export const LIVE_TV_ENGINE_META = {
  id: 'live_tv',
  label: 'Live TV',
  serverless: true,
  isolatedStorageKey: 'ml_domain_live_tv_social_v1',
} as const;
