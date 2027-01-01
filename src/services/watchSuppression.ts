/**
 * Client-side Permanent Watched Video & Short Suppression Registry (User-Scoped)
 * Ensures watched videos/shorts do not reappear in MOTHERLAND or YouTube feeds
 * permanently (unless explicitly cleared from watch history), and tracks
 * in-session recently shown IDs so Home / Video clicks & refreshes deliver fresh unseen videos.
 */

export const WATCH_SUPPRESSION_BASE_KEY = 'motherland_watched_suppress_v2';
export const WATCH_SUPPRESSION_LEGACY_KEY = 'motherland_watched_suppress_v1';
export const WATCH_SUPPRESSION_TTL_MS = 0; // 0 = permanent suppression
export const WATCH_SUPPRESSED_EVENT = 'motherland:watch-suppressed';

let activeWatchUserId: string | null = null;
let sessionSeed = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export function getSessionSeed(): string {
  return sessionSeed;
}

export function rotateSessionSeed(): string {
  sessionSeed = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return sessionSeed;
}

export const SEEN_IMPRESSIONS_BASE_KEY = 'motherland_seen_impressions_v1';
export const SEEN_IMPRESSIONS_TTL_MS = 72 * 60 * 60 * 1000; // Remember seen items for 72 hours across app restarts

export type FeedShownBucket =
  | 'home'
  | 'home_shorts'
  | 'video'
  | 'video_shorts'
  | 'shorts'
  | 'shorts_consumed'
  | 'live'
  | 'youtube'
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'bilibili';

// In-memory session-only tracker of recently displayed items (synced with persistent impression registry)
const sessionShownFeedIds: Record<FeedShownBucket, string[]> = {
  home: [],
  home_shorts: [],
  video: [],
  video_shorts: [],
  shorts: [],
  shorts_consumed: [],
  live: [],
  youtube: [],
  facebook: [],
  instagram: [],
  tiktok: [],
  bilibili: [],
};

export function setWatchSuppressionUserId(userId?: string | null): void {
  activeWatchUserId = userId ? String(userId).trim() : null;
}

function getStorageKey(): string {
  return activeWatchUserId
    ? `${WATCH_SUPPRESSION_BASE_KEY}_${activeWatchUserId}`
    : `${WATCH_SUPPRESSION_BASE_KEY}_guest`;
}

function getImpressionsStorageKey(): string {
  return activeWatchUserId
    ? `${SEEN_IMPRESSIONS_BASE_KEY}_${activeWatchUserId}`
    : `${SEEN_IMPRESSIONS_BASE_KEY}_guest`;
}

interface SuppressedMap {
  [videoId: string]: number; // watchedAt epoch ms
}

function readRawMap(): SuppressedMap {
  if (typeof window === 'undefined') return {};
  try {
    const key = getStorageKey();
    let raw = localStorage.getItem(key);
    // Migrate legacy entries safely once for seamless continuity
    if (!raw && activeWatchUserId) {
      const legacyRaw = localStorage.getItem(WATCH_SUPPRESSION_LEGACY_KEY);
      if (legacyRaw) {
        raw = legacyRaw;
      }
    }
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const cleaned: SuppressedMap = {};
    let changed = false;
    for (const [k, ts] of Object.entries(parsed)) {
      const n = Number(ts);
      if (k && Number.isFinite(n) && n > 0) {
        cleaned[k] = n;
      } else {
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(key, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeRawMap(map: SuppressedMap): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5000);
    const trimmed: SuppressedMap = {};
    for (const [k, v] of entries) {
      trimmed[k] = v;
    }
    localStorage.setItem(getStorageKey(), JSON.stringify(trimmed));
  } catch {
    // Ignore quota error
  }
}

export function normalizeSuppressId(id?: string | null): string {
  if (!id) return '';
  return String(id)
    .trim()
    .replace(/^yt_feed_/, '')
    .replace(/^yt_/, '');
}

export function recordWatchedSuppression(id?: string | null, youtubeId?: string | null): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const candidates = new Set<string>();
  if (id) {
    candidates.add(String(id).trim());
    const norm = normalizeSuppressId(id);
    if (norm) candidates.add(norm);
  }
  if (youtubeId) {
    candidates.add(String(youtubeId).trim());
    const norm = normalizeSuppressId(youtubeId);
    if (norm) candidates.add(norm);
  }
  if (candidates.size === 0) return;

  const map = readRawMap();
  let added = false;
  for (const key of candidates) {
    if (!map[key]) added = true;
    map[key] = now;
  }
  writeRawMap(map);

  window.dispatchEvent(
    new CustomEvent(WATCH_SUPPRESSED_EVENT, {
      detail: { ids: Array.from(candidates), isNew: added },
    })
  );
}

export function getSuppressedVideoIdsSet(): Set<string> {
  const map = readRawMap();
  const set = new Set<string>();
  for (const key of Object.keys(map)) {
    set.add(key);
    const norm = normalizeSuppressId(key);
    if (norm) set.add(norm);
  }
  return set;
}

export function getSuppressedIdsHeaderValue(limit = 500): string {
  const map = readRawMap();
  return Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => normalizeSuppressId(k) || k)
    .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
    .slice(0, limit)
    .join(',');
}

interface ImpressionEntry {
  t: number; // seenAt epoch ms
  b: string; // bucket
}

function readPersistentImpressions(): Record<string, ImpressionEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(getImpressionsStorageKey());
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const cutoff = Date.now() - SEEN_IMPRESSIONS_TTL_MS;
    const cleaned: Record<string, ImpressionEntry> = {};
    let changed = false;
    for (const [id, entry] of Object.entries(parsed)) {
      const e = entry as Partial<ImpressionEntry> | null;
      if (id && e && typeof e.t === 'number' && e.t > cutoff) {
        cleaned[id] = { t: e.t, b: typeof e.b === 'string' ? e.b : 'home' };
      } else {
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(getImpressionsStorageKey(), JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writePersistentImpressions(map: Record<string, ImpressionEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].t - a[1].t)
      .slice(0, 1500);
    const trimmed: Record<string, ImpressionEntry> = {};
    for (const [k, v] of entries) trimmed[k] = v;
    localStorage.setItem(getImpressionsStorageKey(), JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function parseMediaDurationSeconds(
  rawDuration?: string | number | null,
  fallback = 0
): number {
  if (typeof rawDuration === 'number') {
    return Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : fallback;
  }
  const s = String(rawDuration || '').trim();
  if (!s) return fallback;
  if (/^\d+$/.test(s)) return Math.max(0, parseInt(s, 10));
  const parts = s.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n))) return fallback;
  if (parts.length === 2) return Math.max(0, parts[0] * 60 + parts[1]);
  if (parts.length === 3) return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  return fallback;
}

export function isLongDurationSeconds(
  rawDuration?: string | number | null,
  isLive?: boolean
): boolean {
  if (isLive) return true;
  return parseMediaDurationSeconds(rawDuration, 0) > 120;
}

export function getNormalizedFeedIdKeys(
  id?: string | null,
  secondaryId?: string | null
): string[] {
  const keys = new Set<string>();
  const addVariants = (raw?: string | null) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    keys.add(clean);
    const norm = normalizeSuppressId(clean);
    if (norm) keys.add(norm);
    const stripped = clean.replace(/^(?:yt_feed_|yt_|tk_|ig_|fb_)/i, '');
    if (stripped) keys.add(stripped);
  };
  addVariants(id);
  addVariants(secondaryId);
  return Array.from(keys);
}

export function isIdInExclusionSet(
  excludeSet: Set<string> | undefined | null,
  id?: string | null,
  secondaryId?: string | null
): boolean {
  if (!excludeSet || excludeSet.size === 0) return false;
  const variants = getNormalizedFeedIdKeys(id, secondaryId);
  return variants.some((k) => excludeSet.has(k));
}

export function recordShownFeedIds(
  bucket: FeedShownBucket,
  ids: Array<string | undefined | null>
): void {
  const clean = Array.from(
    new Set(
      ids
        .map((id) => normalizeSuppressId(id))
        .filter((v): v is string => Boolean(v))
    )
  );
  if (clean.length === 0) return;

  const existing = sessionShownFeedIds[bucket] || [];
  const merged = [...clean, ...existing.filter((x) => !clean.includes(x))].slice(0, 700);
  sessionShownFeedIds[bucket] = merged;

  const persistent = readPersistentImpressions();
  const now = Date.now();
  for (const id of clean) {
    // Do not downgrade shorts_consumed back to home/shorts/video in persistent impressions
    if (persistent[id]?.b === 'shorts_consumed' && bucket !== 'shorts_consumed') continue;
    persistent[id] = { t: now, b: bucket };
  }
  writePersistentImpressions(persistent);
}

export function markShortsConsumed(ids: Array<string | undefined | null>): void {
  recordShownFeedIds('shorts_consumed', ids);
  const consumedSet = new Set(
    ids.flatMap((id) => getNormalizedFeedIdKeys(id))
  );
  if (consumedSet.size > 0 && Array.isArray(sessionShownFeedIds.shorts)) {
    sessionShownFeedIds.shorts = sessionShownFeedIds.shorts.filter(
      (id) => !isIdInExclusionSet(consumedSet, id)
    );
  }
}

export function getCrossSectionExcludeIds(targetBucket: FeedShownBucket): string[] {
  const crossBucketsMap: Record<FeedShownBucket, FeedShownBucket[]> = {
    home: ['shorts', 'shorts_consumed', 'home_shorts', 'video', 'video_shorts'],
    home_shorts: ['home', 'video', 'shorts_consumed'],
    shorts: ['home', 'video', 'shorts_consumed'],
    shorts_consumed: ['home', 'video'],
    video: ['home', 'home_shorts', 'shorts', 'shorts_consumed', 'video_shorts'],
    video_shorts: ['home', 'video', 'shorts_consumed'],
    live: ['shorts_consumed'],
    youtube: ['shorts_consumed'],
    facebook: ['shorts_consumed'],
    instagram: ['shorts_consumed'],
    tiktok: ['shorts_consumed'],
    bilibili: ['shorts_consumed'],
  };
  const crossBuckets = new Set<FeedShownBucket>(crossBucketsMap[targetBucket] || ['shorts_consumed']);
  const ordered = new Set<string>();

  for (const b of crossBuckets) {
    for (const id of sessionShownFeedIds[b] || []) {
      ordered.add(id);
    }
  }

  const persistent = readPersistentImpressions();
  const sortedPersistent = Object.entries(persistent)
    .filter(([, entry]) => crossBuckets.has(entry.b as FeedShownBucket))
    .sort((a, b) => b[1].t - a[1].t);
  for (const [id] of sortedPersistent) {
    ordered.add(id);
  }

  return Array.from(ordered).slice(0, 900);
}

export function getSectionExcludeIdsSet(
  targetBucket: FeedShownBucket,
  includeSameBucket = true
): Set<string> {
  const set = new Set<string>();
  const addIdVariants = (raw: string) => {
    for (const k of getNormalizedFeedIdKeys(raw)) set.add(k);
  };
  for (const id of getCrossSectionExcludeIds(targetBucket)) {
    addIdVariants(id);
  }
  if (includeSameBucket) {
    for (const id of getRecentlyShownIds(targetBucket, false)) {
      addIdVariants(id);
    }
  }
  return set;
}

export function getCrossExcludeHeaderValue(targetBucket: FeedShownBucket, limit = 160): string {
  return getCrossSectionExcludeIds(targetBucket).slice(0, limit).join(',');
}

export function getRecentlyShownIds(
  bucket: FeedShownBucket,
  includeCrossBucket = true
): string[] {
  const mem = sessionShownFeedIds[bucket] || [];
  const persistent = readPersistentImpressions();
  const ordered = new Set<string>(mem);

  if (includeCrossBucket) {
    for (const id of getCrossSectionExcludeIds(bucket)) {
      ordered.add(id);
    }
    for (const [bKey, bList] of Object.entries(sessionShownFeedIds)) {
      if (bKey === bucket) continue;
      for (const id of bList) ordered.add(id);
    }
  }

  const sortedPersistent = Object.entries(persistent)
    .filter(([, entry]) => {
      if (!includeCrossBucket) return entry.b === bucket;
      return true;
    })
    .sort((a, b) => b[1].t - a[1].t);

  for (const [id] of sortedPersistent) {
    ordered.add(id);
  }

  return Array.from(ordered).slice(0, 900);
}

export function clearRecentlyShownIds(bucket?: FeedShownBucket): void {
  if (bucket) {
    sessionShownFeedIds[bucket] = [];
    const persistent = readPersistentImpressions();
    for (const [id, entry] of Object.entries(persistent)) {
      if (entry.b === bucket) delete persistent[id];
    }
    writePersistentImpressions(persistent);
    return;
  }
  (Object.keys(sessionShownFeedIds) as FeedShownBucket[]).forEach((k) => {
    sessionShownFeedIds[k] = [];
  });
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(getImpressionsStorageKey());
    } catch {
      // ignore
    }
  }
}

export function isVideoSuppressed(
  id?: string | null,
  youtubeId?: string | null,
  suppressedSet?: Set<string>
): boolean {
  const set = suppressedSet || getSuppressedVideoIdsSet();
  if (set.size === 0) return false;
  if (id) {
    if (set.has(id)) return true;
    const norm = normalizeSuppressId(id);
    if (norm && set.has(norm)) return true;
  }
  if (youtubeId) {
    if (set.has(youtubeId)) return true;
    const norm = normalizeSuppressId(youtubeId);
    if (norm && set.has(norm)) return true;
  }
  return false;
}

export function filterUnsuppressed<
  T extends { id?: string; youtubeId?: string; externalId?: string; mediaType?: string }
>(items: T[], onlyVideoPosts = false): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const set = getSuppressedVideoIdsSet();
  if (set.size === 0) return items;
  return items.filter((item) => {
    if (onlyVideoPosts && item.mediaType !== 'video' && !item.youtubeId && !item.externalId) {
      return true;
    }
    return !isVideoSuppressed(item.id, item.youtubeId || item.externalId, set);
  });
}

export function clearSuppressionEntry(videoId: string): void {
  const map = readRawMap();
  delete map[videoId];
  const norm = normalizeSuppressId(videoId);
  if (norm) delete map[norm];
  writeRawMap(map);
}
