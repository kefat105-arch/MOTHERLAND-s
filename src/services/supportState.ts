import { api } from '../api';
import { setFollowedCreatorsForFeed } from './feedIntelligence';
import type { FollowedCreatorRecord, PlatformSource } from '../types';

export interface SupportTarget {
  creatorId: string;
  source: PlatformSource;
  displayName: string;
  username?: string;
  avatar?: string;
  channelId?: string;
}

const SUPPORT_STORAGE_KEY = 'motherland_supported_creators_v1';
export const SUPPORT_CHANGED_EVENT = 'motherland:support-changed';

interface StoredSupportEntry {
  creatorId: string;
  source: PlatformSource;
  displayName: string;
  username?: string;
  avatar?: string;
  channelId?: string;
}

const supportedMap = new Map<string, StoredSupportEntry>();
let storageLoaded = false;
let serverHydrated = false;
let hydratePromise: Promise<void> | null = null;

function norm(val?: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
}

function buildTargetKeys(target: Partial<SupportTarget>): string[] {
  const src = String(target.source || 'motherland').toLowerCase();
  const keys = new Set<string>();
  const cid = norm(target.creatorId);
  const chId = norm(target.channelId);
  const uname = norm(target.username);
  const dname = norm(target.displayName);

  if (cid) {
    keys.add(`${src}:${cid}`);
    keys.add(cid);
  }
  if (chId) {
    keys.add(`${src}:${chId}`);
    keys.add(chId);
  }
  if (uname) {
    keys.add(`${src}:@${uname}`);
    keys.add(`${src}:${uname}`);
  }
  if (dname && !cid && !uname && !chId) {
    keys.add(`${src}:name:${dname}`);
  }
  return Array.from(keys);
}

function ensureStorageLoaded(): void {
  if (storageLoaded || typeof window === 'undefined') return;
  storageLoaded = true;
  try {
    const raw = localStorage.getItem(SUPPORT_STORAGE_KEY);
    if (!raw) return;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      for (const k of buildTargetKeys(item)) {
        supportedMap.set(k, item);
      }
    }
    syncFeedIntelligenceFromMap();
  } catch {
    // ignore corrupt storage
  }
}

function persistSupportMap(): void {
  if (typeof window === 'undefined') return;
  try {
    const unique: StoredSupportEntry[] = [];
    const seen = new Set<string>();
    for (const entry of supportedMap.values()) {
      const idKey = `${entry.source}:${norm(entry.creatorId || entry.channelId || entry.username || entry.displayName)}`;
      if (!seen.has(idKey)) {
        seen.add(idKey);
        unique.push(entry);
      }
    }
    localStorage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    // ignore quota errors
  }
}

function syncFeedIntelligenceFromMap(): void {
  const unique = new Map<string, StoredSupportEntry>();
  for (const entry of supportedMap.values()) {
    const idKey = `${entry.source}:${norm(entry.creatorId || entry.channelId || entry.username || entry.displayName)}`;
    if (!unique.has(idKey)) unique.set(idKey, entry);
  }
  setFollowedCreatorsForFeed(
    Array.from(unique.values()).map((e) => ({
      creatorId: e.creatorId,
      channelId: e.channelId,
      displayName: e.displayName,
      username: e.username,
    }))
  );
}

function emitSupportChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SUPPORT_CHANGED_EVENT));
}

export interface SupportedCreatorSnapshot {
  creatorId: string;
  source: PlatformSource;
  displayName: string;
  username?: string;
  avatar?: string;
  channelId?: string;
}

export function getSupportedCreatorsList(source?: PlatformSource): SupportedCreatorSnapshot[] {
  ensureStorageLoaded();
  const unique = new Map<string, SupportedCreatorSnapshot>();
  for (const entry of supportedMap.values()) {
    if (source && entry.source !== source) continue;
    const idKey = `${entry.source}:${norm(entry.creatorId || entry.channelId || entry.username || entry.displayName)}`;
    if (!unique.has(idKey)) {
      unique.set(idKey, { ...entry });
    }
  }
  return Array.from(unique.values());
}

export function isCreatorSupported(target: Partial<SupportTarget>): boolean {
  ensureStorageLoaded();
  const keys = buildTargetKeys(target);
  return keys.some((k) => supportedMap.has(k));
}

export function setCreatorSupportedLocal(target: SupportTarget, supported: boolean): void {
  ensureStorageLoaded();
  const keys = buildTargetKeys(target);
  if (supported) {
    const entry: StoredSupportEntry = {
      creatorId: target.creatorId,
      source: target.source,
      displayName: target.displayName,
      username: target.username,
      avatar: target.avatar,
      channelId: target.channelId,
    };
    for (const k of keys) {
      supportedMap.set(k, entry);
    }
  } else {
    for (const k of keys) {
      supportedMap.delete(k);
    }
  }
  persistSupportMap();
  syncFeedIntelligenceFromMap();
  emitSupportChanged();
}

export function syncFollowedCreatorsIntoSupportState(
  creators: FollowedCreatorRecord[],
  replaceExternal = false
): void {
  ensureStorageLoaded();
  if (replaceExternal) {
    for (const [k, v] of Array.from(supportedMap.entries())) {
      if (v.source !== 'motherland') {
        supportedMap.delete(k);
      }
    }
  }
  for (const c of creators || []) {
    const entry: StoredSupportEntry = {
      creatorId: c.creatorId,
      source: c.source,
      displayName: c.displayName,
      username: c.username,
      avatar: c.avatar,
      channelId: c.channelId,
    };
    for (const k of buildTargetKeys(entry)) {
      supportedMap.set(k, entry);
    }
  }
  persistSupportMap();
  syncFeedIntelligenceFromMap();
  emitSupportChanged();
}

export async function hydrateSupportState(force = false): Promise<void> {
  ensureStorageLoaded();
  if (serverHydrated && !force) return;
  if (hydratePromise && !force) return hydratePromise;
  if (!api.getToken()) return;

  hydratePromise = api
    .getFollowedCreators()
    .then(({ creators }) => {
      serverHydrated = true;
      if (Array.isArray(creators)) {
        syncFollowedCreatorsIntoSupportState(creators);
      }
    })
    .catch(() => {})
    .finally(() => {
      hydratePromise = null;
    });

  return hydratePromise;
}

export async function toggleCreatorSupport(target: SupportTarget): Promise<boolean> {
  ensureStorageLoaded();
  const prevSupported = isCreatorSupported(target);
  const optimisticNext = !prevSupported;
  setCreatorSupportedLocal(target, optimisticNext);

  if (!api.getToken()) {
    return optimisticNext;
  }

  try {
    if (target.source === 'motherland') {
      const res = await api.toggleFollow(target.creatorId);
      const actual = Boolean(res.isFollowing);
      setCreatorSupportedLocal(target, actual);
      return actual;
    }

    const res = await api.toggleFollowCreator({
      creatorId: target.creatorId || target.channelId || target.username || target.displayName,
      source: target.source,
      displayName: target.displayName,
      username: target.username,
      avatar: target.avatar,
      channelId: target.source === 'youtube' ? target.channelId || target.creatorId : target.channelId,
    });
    if (Array.isArray(res?.creators)) {
      // Rebuild external entries from authoritative server list
      for (const [k, v] of Array.from(supportedMap.entries())) {
        if (v.source !== 'motherland') supportedMap.delete(k);
      }
      syncFollowedCreatorsIntoSupportState(res.creators);
    }
    const actual = Boolean(res.isFollowing);
    setCreatorSupportedLocal(target, actual);
    if (target.source === 'youtube' && (target.channelId || target.creatorId)) {
      api
        .subscribeYouTubeChannel(
          target.channelId || target.creatorId,
          actual ? 'subscribe' : 'unsubscribe'
        )
        .catch(() => {});
    }
    return actual;
  } catch {
    // Keep optimistic local toggle when server is unreachable; otherwise state persists seamlessly
    return optimisticNext;
  }
}
