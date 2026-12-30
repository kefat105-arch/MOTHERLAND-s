import type { PlatformSource } from '../types';

export const STRICT_FIVE_PLATFORMS = [
  'youtube',
  'bilibili',
  'tiktok',
  'instagram',
  'facebook',
] as const;

export type FivePlatformKey = (typeof STRICT_FIVE_PLATFORMS)[number];

export interface StrictFivePlatformBuckets<T> {
  youtube: T[];
  bilibili: T[];
  tiktok: T[];
  instagram: T[];
  facebook: T[];
  motherland?: T[];
  limit?: number;
  getKey?: (item: T) => string;
  motherlandInterval?: number;
}

/**
 * Enforces the exact repeating platform order:
 * YouTube -> Bilibili -> TikTok -> Instagram -> Facebook
 * with native MOTHERLAND items woven in intermittently ("মাঝে মাঝে").
 */
export function interleaveStrictFivePlatforms<T>(opts: StrictFivePlatformBuckets<T>): T[] {
  const {
    youtube,
    bilibili,
    tiktok,
    instagram,
    facebook,
    motherland = [],
    limit,
    getKey,
    motherlandInterval = 5,
  } = opts;

  const result: T[] = [];
  const seen = new Set<string>();
  const pushUnique = (item: T | undefined): boolean => {
    if (!item) return false;
    if (limit && result.length >= limit) return false;
    if (getKey) {
      const k = getKey(item);
      if (!k || seen.has(k)) return false;
      seen.add(k);
    }
    result.push(item);
    return true;
  };

  const pointers = {
    youtube: 0,
    bilibili: 0,
    tiktok: 0,
    instagram: 0,
    facebook: 0,
    motherland: 0,
  };

  const buckets: Record<FivePlatformKey, T[]> = {
    youtube,
    bilibili,
    tiktok,
    instagram,
    facebook,
  };

  const activeFive = STRICT_FIVE_PLATFORMS.map((k) => buckets[k]).filter((arr) => arr.length > 0);
  const minActive = activeFive.length > 0 ? Math.min(...activeFive.map((arr) => arr.length)) : 0;
  const socialMax = Math.max(bilibili.length, tiktok.length, instagram.length, facebook.length, 0);
  const maxRounds =
    activeFive.length === 5 && minActive >= 2
      ? minActive
      : socialMax > 0
      ? Math.max(socialMax, Math.min(youtube.length, socialMax + 1))
      : Math.max(youtube.length, motherland.length, 1);

  let itemsSinceMotherland = 0;

  for (let r = 0; r < maxRounds; r++) {
    if (limit && result.length >= limit) break;

    for (const platform of STRICT_FIVE_PLATFORMS) {
      if (limit && result.length >= limit) break;
      const list = buckets[platform];
      const idx = pointers[platform];
      if (idx < list.length) {
        pointers[platform] = idx + 1;
        if (pushUnique(list[idx])) {
          itemsSinceMotherland += 1;
        }
      }
    }

    // Insert native MOTHERLAND post/video intermittently ("মাঝে মাঝে") — roughly once per 5-item cycle
    if (
      pointers.motherland < motherland.length &&
      (!limit || result.length < limit) &&
      (itemsSinceMotherland >= motherlandInterval ||
        (maxRounds === 1 && r === 0) ||
        (r > 0 && r % 2 === 1 && itemsSinceMotherland >= 3))
    ) {
      if (pushUnique(motherland[pointers.motherland++])) {
        itemsSinceMotherland = 0;
      }
    }
  }

  // Only flush surplus motherland items when total output is still short of limit or social pools were empty
  while (
    pointers.motherland < motherland.length &&
    (!limit || result.length < limit) &&
    (socialMax === 0 || result.length < 6)
  ) {
    pushUnique(motherland[pointers.motherland++]);
  }

  return result;
}

export function normalizeSocialSourceKey(src?: PlatformSource | string): FivePlatformKey | 'motherland' {
  const s = String(src || 'motherland').toLowerCase().trim();
  if (s === 'youtube' || s === 'bilibili' || s === 'tiktok' || s === 'instagram' || s === 'facebook') {
    return s;
  }
  return 'motherland';
}
