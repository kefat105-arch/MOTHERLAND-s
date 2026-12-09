/**
 * Global Playable Video Validator & Instant Broken-Video Quarantine Engine
 * Prevents dead/expired/non-embeddable/audio-only/HTML-page videos across
 * YouTube, TikTok, Instagram, Facebook, and MOTHERLAND from entering or staying in any feed.
 */

import { isMotherlandServerAvailable } from './offlineVideoEngine';

export const BROKEN_VIDEO_DETECTED_EVENT = 'motherland:broken-video-detected';
const BROKEN_STORAGE_KEY = 'motherland_broken_videos_v1';
const MAX_QUARANTINE_ENTRIES = 350;
const QUARANTINE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

interface QuarantineEntry {
  key: string;
  ts: number;
}

const brokenKeysMap = new Map<string, number>();
let hydrated = false;

export interface BrokenVideoDetail {
  id?: string;
  youtubeId?: string;
  externalId?: string;
  mediaUrl?: string;
  videoUrl?: string;
  source?: string;
  reason?: string;
}

function normalizeUrlForCheck(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  return rawUrl.trim();
}

export function unwrapProxyMediaUrl(rawUrl?: string): string {
  const clean = normalizeUrlForCheck(rawUrl);
  if (!clean) return '';
  if (clean.startsWith('/api/helper-bd/stream?') || clean.startsWith('/api/helper-bd/resolve-stream?')) {
    try {
      const qs = clean.split('?')[1] || '';
      const inner = new URLSearchParams(qs).get('url');
      if (inner) return inner.trim();
    } catch {
      // ignore
    }
  }
  return clean;
}

function hydrateOnce(): void {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  try {
    const raw = localStorage.getItem(BROKEN_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as QuarantineEntry[];
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const item of parsed) {
      if (item?.key && typeof item.ts === 'number' && now - item.ts < QUARANTINE_TTL_MS) {
        brokenKeysMap.set(item.key, item.ts);
      }
    }
  } catch {
    // ignore corrupt storage
  }
}

function persistQuarantine(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const entries: QuarantineEntry[] = [];
    for (const [key, ts] of brokenKeysMap.entries()) {
      if (now - ts < QUARANTINE_TTL_MS) {
        entries.push({ key, ts });
      } else {
        brokenKeysMap.delete(key);
      }
    }
    entries.sort((a, b) => b.ts - a.ts);
    const trimmed = entries.slice(0, MAX_QUARANTINE_ENTRIES);
    if (trimmed.length < brokenKeysMap.size) {
      brokenKeysMap.clear();
      for (const e of trimmed) brokenKeysMap.set(e.key, e.ts);
    }
    localStorage.setItem(BROKEN_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota limits
  }
}

export function isExpiredMediaUrl(rawUrl?: string): boolean {
  const target = unwrapProxyMediaUrl(rawUrl);
  if (!target) return false;
  const nowSec = Math.floor(Date.now() / 1000);

  // 1. TikTok / Akamai CDN URLs carry `/{32-hex}/{8-hex-unix-expiry}/`
  const tkMatch = target.match(/\/[0-9a-f]{32}\/([0-9a-f]{8})\//i);
  if (tkMatch?.[1]) {
    const expSec = parseInt(tkMatch[1], 16);
    if (Number.isFinite(expSec) && expSec > 1_700_000_000 && expSec < 2_200_000_000) {
      if (expSec <= nowSec + 120) return true;
    }
  }

  // 2. Meta (Facebook/Instagram) CDN URLs use `oe={8-hex-unix-expiry}`
  const oeMatch = target.match(/[?&]oe=([0-9a-f]{8})\b/i);
  if (oeMatch?.[1]) {
    const expSec = parseInt(oeMatch[1], 16);
    if (Number.isFinite(expSec) && expSec > 1_700_000_000 && expSec < 2_200_000_000) {
      if (expSec <= nowSec + 120) return true;
    }
  }

  // 3. Signed CDN URLs with 10-digit Unix timestamp (`x-expires=`, `expires=`, or Bilibili `deadline=`)
  const unixMatch = target.match(/[?&](?:x-expires|expires|deadline)=(\d{10})\b/i);
  if (unixMatch?.[1]) {
    const expSec = parseInt(unixMatch[1], 10);
    if (Number.isFinite(expSec) && expSec > 1_700_000_000 && expSec < 2_200_000_000) {
      if (expSec <= nowSec + 120) return true;
    }
  }

  return false;
}

export function isNonPlayableMediaUrl(
  rawUrl?: string,
  options?: { allowResolveStream?: boolean }
): boolean {
  const raw = normalizeUrlForCheck(rawUrl);
  if (!raw) return true;

  // Cross-session stale Blob URLs are never valid feed entries
  if (raw.startsWith('blob:')) return true;

  // Reject resolve-stream endpoints unless explicitly allowed & server is active
  if (raw.startsWith('/api/helper-bd/resolve-stream')) {
    if (!options?.allowResolveStream || !isMotherlandServerAvailable()) {
      return true;
    }
  }

  const target = unwrapProxyMediaUrl(raw);
  if (!target) return true;

  // Must be relative server path or public HTTP(S) URL or inline video data URI
  if (
    !target.startsWith('/') &&
    !/^https?:\/\//i.test(target) &&
    !target.startsWith('data:video/')
  ) {
    return true;
  }

  // Reject audio-only files (e.g., TikTok photo slideshow .mp3 audio) & images in video fields
  if (/\.(mp3|m4a|aac|ogg|wav|opus|jpg|jpeg|png|webp|gif|svg|avif|bmp|ico)(\?|#|$)/i.test(target)) {
    return true;
  }

  // Reject raw HTML social web page links when placed inside <video src>
  if (
    /^https?:\/\/(?:www\.|m\.|vt\.|vm\.)?(tiktok\.com\/@|tiktok\.com\/t\/|vt\.tiktok\.com|vm\.tiktok\.com|instagram\.com\/(?:p|reel|reels|tv|stories)\/|facebook\.com\/(?:watch|.*\/videos\/)|fb\.watch\/|bilibili\.com\/video\/|xiaohongshu\.com\/(?:explore|discovery)|rednote\.com\/|douyin\.com\/video\/)/i.test(
      target
    )
  ) {
    return true;
  }

  // Reject expired CDN signatures
  if (isExpiredMediaUrl(target)) {
    return true;
  }

  return false;
}

function collectCandidateKeys(item: any): string[] {
  if (!item || typeof item !== 'object') return [];
  const keys: string[] = [];
  const addId = (v: unknown) => {
    if (typeof v === 'string' && v.trim()) {
      const s = v.trim();
      keys.push(`id:${s}`);
      // Strip yt_ / yt_feed_ prefix alias too
      if (s.startsWith('yt_feed_')) keys.push(`id:${s.slice(8)}`);
      else if (s.startsWith('yt_')) keys.push(`id:${s.slice(3)}`);
    }
  };
  const addUrl = (v: unknown) => {
    if (typeof v === 'string' && v.trim()) {
      const raw = v.trim();
      keys.push(`url:${raw}`);
      const unwrapped = unwrapProxyMediaUrl(raw);
      if (unwrapped && unwrapped !== raw) {
        keys.push(`url:${unwrapped}`);
      }
    }
  };

  addId(item.id);
  addId(item.youtubeId);
  addId(item.externalId);
  addId(item.videoId);
  addUrl(item.mediaUrl);
  addUrl(item.videoUrl);
  return keys;
}

export function isBrokenVideoItem(item: any): boolean {
  hydrateOnce();
  if (brokenKeysMap.size === 0 || !item) return false;
  const now = Date.now();
  const keys = collectCandidateKeys(item);
  for (const k of keys) {
    const ts = brokenKeysMap.get(k);
    if (ts !== undefined && now - ts < QUARANTINE_TTL_MS) {
      return true;
    }
  }
  return false;
}

export function isValidYouTubeVideoId(id?: unknown): boolean {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id.trim());
}

export function isVideoPlayableCandidate(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  if (isBrokenVideoItem(item)) return false;

  const source = String(item.source || '').toLowerCase();
  const ytId = item.youtubeId || (source === 'youtube' ? item.externalId || item.id : undefined);

  // Non-video posts/stories (text-only or photo posts) are always valid
  const hasExplicitMediaType = typeof item.mediaType === 'string';
  if (hasExplicitMediaType && item.mediaType !== 'video' && source !== 'youtube') {
    if (typeof item.mediaUrl === 'string' && item.mediaUrl.startsWith('blob:')) return false;
    return true;
  }

  // YouTube item checks (Post, ShortVideo, LongVideo, UnifiedVideo)
  if (source === 'youtube' || ytId) {
    const cleanYtId = String(ytId || '').replace(/^yt_(?:feed_)?/, '');
    if (!isValidYouTubeVideoId(cleanYtId)) return false;
    if (item.embeddable === false || item.playable === false) return false;
    if (item.privacyStatus && String(item.privacyStatus).toLowerCase() !== 'public') return false;

    const rawTitle = String(item.title || item.content || '').trim();
    if (/^(?:\[?(?:private|deleted|unavailable)\s+video\]?|unavailable)$/i.test(rawTitle)) {
      return false;
    }
    const chTitle = String(item.channel?.title || item.author?.displayName || '').trim();
    if (/^unavailable$/i.test(chTitle) && !rawTitle) {
      return false;
    }
    return true;
  }

  // Native / TikTok / Instagram / Facebook / MOTHERLAND video checks
  const videoSrc = String(item.videoUrl || item.mediaUrl || '').trim();
  if (!videoSrc) return false;
  if (isNonPlayableMediaUrl(videoSrc, { allowResolveStream: false })) {
    return false;
  }

  return true;
}

export function filterPlayableVideos<T>(items: T[]): T[] {
  if (!Array.isArray(items)) return [];
  return items.filter((item) => isVideoPlayableCandidate(item));
}

export function markBrokenVideo(detail: BrokenVideoDetail): void {
  hydrateOnce();
  const now = Date.now();
  const keys = collectCandidateKeys(detail);
  if (keys.length === 0) return;

  let added = false;
  for (const k of keys) {
    if (!brokenKeysMap.has(k)) added = true;
    brokenKeysMap.set(k, now);
  }
  if (added) {
    persistQuarantine();
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BROKEN_VIDEO_DETECTED_EVENT, { detail }));
  }

  // Silently notify backend when awake so dead/expired items are purged from server cache too
  if (typeof window !== 'undefined' && isMotherlandServerAvailable()) {
    const payload = JSON.stringify({
      id: detail.id,
      youtubeId: detail.youtubeId,
      externalId: detail.externalId,
      mediaUrl: detail.mediaUrl || detail.videoUrl,
      source: detail.source,
      reason: detail.reason,
    });
    try {
      void fetch('/api/videos/report-broken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    } catch {
      // ignore reporting errors
    }
  }
}

export function matchesBrokenVideoDetail(item: any, detail?: BrokenVideoDetail | null): boolean {
  if (!item || !detail) return false;
  const itemKeys = new Set(collectCandidateKeys(item));
  const detailKeys = collectCandidateKeys(detail);
  return detailKeys.some((k) => itemKeys.has(k));
}
