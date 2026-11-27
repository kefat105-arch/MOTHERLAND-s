import type { GameCatalogEntry } from '../../../types';
import { ROBLOX_WORLD_REGISTRY } from './gameRegistry';
import type { RobloxWorldId } from './types';

export const ROBLOX_GAME_THUMBNAILS: Record<RobloxWorldId, string> = ROBLOX_WORLD_REGISTRY.reduce(
  (acc, item) => {
    acc[item.id] = item.thumbnail;
    return acc;
  },
  {} as Record<RobloxWorldId, string>
);

export const ROBLOX_DEFAULT_GAMES: GameCatalogEntry[] = ROBLOX_WORLD_REGISTRY.map(
  (item) => item.entry
);
