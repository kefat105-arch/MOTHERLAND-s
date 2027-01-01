import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { LongVideo, Post, ShortVideo } from '../types';
import {
  getCountryFeedQuotaProfile,
  getCountryPriorityOrder,
} from '../services/countryCatalog.ts';

export type SocialPlatform =
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'rednote'
  | 'bilibili'
  | 'douyin'
  | 'youtube'
  | 'x'
  | 'reddit'
  | 'archive'
  | 'motherland'
  | 'direct';

export interface HelperBdFormat {
  id: string;
  label: string;
  quality: string;
  ext: 'mp4' | 'mp3' | 'webm';
  mimeType: string;
  hasAudio: boolean;
  watermarkFree: boolean;
  directUrl: string;
  proxyStreamUrl: string;
  proxyDownloadUrl: string;
  proxyVerified?: boolean;
  sizeBytes?: number;
}

export interface HelperBdVideoItem {
  id: string;
  platform: SocialPlatform;
  platformLabel: string;
  sourceUrl: string;
  title: string;
  author: string;
  authorAvatar?: string;
  thumbnailUrl: string;
  duration?: string;
  durationSeconds?: number;
  kind: 'video' | 'short';
  playUrl?: string;
  downloadUrl?: string;
  watermarkFree: boolean;
  requiresResolve?: boolean;
  formats: HelperBdFormat[];
}

export interface OfflinePackCatalogEntry {
  id: string;
  kind: 'long' | 'short';
  title: string;
  author: string;
  authorAvatar?: string;
  thumbnailUrl: string;
  videoUrl: string;
  duration: string;
  durationSeconds: number;
  source: 'motherland' | 'tiktok' | 'archive';
  payload: LongVideo | ShortVideo;
}

export interface SocialDiscoveryCreator {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: 'motherland' | 'youtube' | 'instagram' | 'tiktok' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
  bio?: string;
  followersCount?: number;
  videoCount?: number;
  isVerified?: boolean;
}

const REQUEST_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

let tikWmQueueTail: Promise<unknown> = Promise.resolve();
let lastTikWmRequestAt = 0;

async function throttledTikWmFetchJson(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<any | null> {
  const perAttemptTimeout = Math.max(4000, Number(init?.timeoutMs || 9500));
  const exec = async (): Promise<any | null> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const gap = Date.now() - lastTikWmRequestAt;
      const minGap = attempt === 0 ? 450 : 900;
      if (gap < minGap) {
        await new Promise((r) => setTimeout(r, minGap - gap));
      }
      lastTikWmRequestAt = Date.now();
      const targetUrl =
        attempt === 1
          ? url
          : url.includes('://www.tikwm.com/')
          ? url.replace('://www.tikwm.com/', '://tikwm.com/')
          : url;
      try {
        const signal = init?.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(perAttemptTimeout)])
          : AbortSignal.timeout(perAttemptTimeout);
        const r = await fetch(targetUrl, {
          ...init,
          headers: {
            'User-Agent': REQUEST_UA,
            Accept: 'application/json',
            ...(init?.headers || {}),
          },
          signal,
        });
        if (!r.ok) continue;
        const j: any = await r.json().catch(() => null);
        if (j && j.code === -1 && String(j.msg || '').toLowerCase().includes('limit')) {
          continue;
        }
        return j;
      } catch {
        if (attempt === 2) return null;
      }
    }
    return null;
  };

  const next = tikWmQueueTail.then(exec, exec);
  tikWmQueueTail = next.catch(() => undefined);
  return next;
}

async function fastSearchTikWmJson(url: string, timeoutMs = 2800): Promise<any | null> {
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': REQUEST_UA,
        Accept: 'application/json, text/plain, */*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return null;
    const j: any = await r.json().catch(() => null);
    if (j && j.code === -1 && String(j.msg || '').toLowerCase().includes('limit')) {
      return null;
    }
    return j;
  } catch {
    return null;
  }
}

export function isSafeExternalMediaUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const serverDeadSocialKeys = new Set<string>();
function rememberServerDeadKey(key: string): void {
  const k = key.trim();
  if (!k) return;
  if (serverDeadSocialKeys.size >= 1000) {
    const oldest = serverDeadSocialKeys.values().next().value;
    if (oldest) serverDeadSocialKeys.delete(oldest);
  }
  serverDeadSocialKeys.add(k);
}

export function unwrapServerProxyMediaUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.includes('/api/helper-bd/stream') || s.includes('/api/helper-bd/resolve-stream')) {
    try {
      const u = s.startsWith('http') ? new URL(s) : new URL(`https://motherland.local${s}`);
      const inner = u.searchParams.get('url');
      if (inner) return inner.trim();
    } catch {
      // ignore
    }
  }
  return s;
}

export function isServerExpiredMediaUrl(raw?: string): boolean {
  const unwrapped = unwrapServerProxyMediaUrl(raw);
  if (!unwrapped) return false;
  if (serverDeadSocialKeys.has(unwrapped)) return true;

  const nowSec = Math.floor(Date.now() / 1000);
  // TikTok CDN path hex timestamp: /{32-hex}/{8-hex}/
  const tkMatch = unwrapped.match(/\/[a-f0-9]{32}\/([a-f0-9]{8})\//i);
  if (tkMatch?.[1]) {
    const ts = parseInt(tkMatch[1], 16);
    if (Number.isFinite(ts) && ts > 1_600_000_000 && ts < nowSec + 30) {
      return true;
    }
  }
  // Meta CDN ?oe={8-hex}
  const oeMatch = unwrapped.match(/[?&]oe=([a-f0-9]{8})(?:&|$)/i);
  if (oeMatch?.[1]) {
    const ts = parseInt(oeMatch[1], 16);
    if (Number.isFinite(ts) && ts > 1_600_000_000 && ts < nowSec + 30) {
      return true;
    }
  }
  // Decimal 10-digit Unix expiry query params (including Bilibili deadline=)
  const expMatch = unwrapped.match(/[?&](?:x-expires|expires|exp|deadline)=(\d{10})(?:&|$)/i);
  if (expMatch?.[1]) {
    const ts = parseInt(expMatch[1], 10);
    if (Number.isFinite(ts) && ts > 1_600_000_000 && ts < nowSec + 30) {
      return true;
    }
  }
  return false;
}

export function isServerNonPlayableMediaUrl(raw?: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (serverDeadSocialKeys.has(s)) return true;
  if (s.startsWith('blob:') || s.startsWith('data:')) return true;
  if (s.includes('/api/helper-bd/resolve-stream')) return true;

  const unwrapped = unwrapServerProxyMediaUrl(s);
  if (!unwrapped) return true;
  if (serverDeadSocialKeys.has(unwrapped)) return true;

  const noQuery = unwrapped.split('?')[0].split('#')[0].toLowerCase();
  if (/\.(mp3|m4a|aac|ogg|wav|opus|flac|weba)$/.test(noQuery)) return true;
  if (/\.(jpe?g|png|webp|gif|bmp|avif|svg)$/.test(noQuery)) return true;

  if (/^https?:\/\/(www\.)?tiktok\.com\/@[^/]+\/video\//i.test(unwrapped)) return true;
  if (/^https?:\/\/(www\.)?instagram\.com\/(p|reel|reels|tv)\//i.test(unwrapped)) return true;
  if (/^https?:\/\/(www\.|m\.)?facebook\.com\/(watch|reel|[^/]+\/videos)\b/i.test(unwrapped)) return true;
  if (/^https?:\/\/(www\.|m\.)?(bilibili\.com\/video\/|xiaohongshu\.com\/(explore|discovery)|rednote\.com\/|douyin\.com\/video\/)/i.test(unwrapped)) return true;

  if (isServerExpiredMediaUrl(unwrapped)) return true;
  return false;
}

export interface MotherlandResolveContext {
  longVideos?: LongVideo[];
  shortVideos?: ShortVideo[];
  posts?: Post[];
}

export function extractMotherlandInternalTarget(rawInput: string): {
  kind: 'video' | 'short' | 'post' | 'stream' | 'local';
  value: string;
} | null {
  const s = (rawInput || '').trim();
  if (!s || /\s/.test(s)) return null;

  if (s.startsWith('/api/helper-bd/stream')) {
    try {
      const u = new URL(`https://motherland.local${s}`);
      const inner = u.searchParams.get('url');
      if (inner && isSafeExternalMediaUrl(inner)) {
        return { kind: 'stream', value: inner };
      }
    } catch {
      // ignore
    }
  }

  if (s.startsWith('/uploads/') || s.startsWith('/api/media/')) {
    return { kind: 'local', value: s.split('?')[0] };
  }

  const checkPathAndSearch = (pathname: string, search: string) => {
    const cleanPath = (pathname || '').replace(/\/+$/, '');
    const vMatch = cleanPath.match(/\/video\/([^/?#]+)$/i);
    if (vMatch?.[1]) return { kind: 'video' as const, value: decodeURIComponent(vMatch[1]) };
    const sMatch = cleanPath.match(/\/shorts?\/([^/?#]+)$/i);
    if (sMatch?.[1]) return { kind: 'short' as const, value: decodeURIComponent(sMatch[1]) };
    const pMatch = cleanPath.match(/\/post\/([^/?#]+)$/i);
    if (pMatch?.[1]) return { kind: 'post' as const, value: decodeURIComponent(pMatch[1]) };
    if (cleanPath.startsWith('/uploads/') || cleanPath.startsWith('/api/media/')) {
      return { kind: 'local' as const, value: cleanPath };
    }
    if (search) {
      const sp = new URLSearchParams(search);
      const sv = sp.get('short');
      if (sv) return { kind: 'short' as const, value: sv };
      const vv = sp.get('video') || sp.get('v');
      if (vv) return { kind: 'video' as const, value: vv };
      const pv = sp.get('post');
      if (pv) return { kind: 'post' as const, value: pv };
    }
    return null;
  };

  if (/^https?:\/\//i.test(s)) {
    try {
      const parsed = new URL(s);
      if (parsed.pathname.startsWith('/api/helper-bd/stream')) {
        const inner = parsed.searchParams.get('url');
        if (inner && isSafeExternalMediaUrl(inner)) {
          return { kind: 'stream', value: inner };
        }
      }
      const isExternalKnown =
        parsed.hostname.includes('tiktok.com') ||
        parsed.hostname.includes('instagram.com') ||
        parsed.hostname.includes('facebook.com') ||
        parsed.hostname.includes('fb.watch') ||
        parsed.hostname.includes('youtube.com') ||
        parsed.hostname.includes('youtu.be') ||
        parsed.hostname.includes('x.com') ||
        parsed.hostname.includes('twitter.com') ||
        parsed.hostname.includes('reddit.com') ||
        parsed.hostname.includes('archive.org');
      if (!isExternalKnown) {
        return checkPathAndSearch(parsed.pathname, parsed.search);
      }
    } catch {
      return null;
    }
    return null;
  }

  if (/^(video|shorts?|post)\/[^\s]+$/i.test(s) || /^\/(video|shorts?|post)\/[^\s]+$/i.test(s) || /^\?(video|short|post)=/i.test(s)) {
    const asPath = s.startsWith('/') || s.startsWith('?') ? s : `/${s}`;
    const qIdx = asPath.indexOf('?');
    return checkPathAndSearch(qIdx >= 0 ? asPath.slice(0, qIdx) : asPath, qIdx >= 0 ? asPath.slice(qIdx) : '');
  }

  return null;
}

export function looksLikeUrl(input: string): boolean {
  const s = input.trim();
  if (!s || /\s/.test(s)) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (extractMotherlandInternalTarget(s)) return true;
  return /^(www\.)?(tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com|instagram\.com|facebook\.com|fb\.watch|fb\.com|youtube\.com|youtu\.be|m\.youtube\.com|x\.com|twitter\.com|reddit\.com|v\.redd\.it|motherland\.app)\//i.test(
    s
  ) || /^[a-z0-9.-]+\.run\.app\//i.test(s);
}

export function normalizeInputUrl(input: string): string {
  const s = input.trim();
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

export function detectSocialPlatform(rawUrl: string): SocialPlatform {
  const lower = rawUrl.toLowerCase();
  if (lower.includes('tiktok.com')) return 'tiktok';
  if (lower.includes('instagram.com')) return 'instagram';
  if (lower.includes('facebook.com') || lower.includes('fb.watch') || lower.includes('fb.com')) {
    return 'facebook';
  }
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  if (lower.includes('x.com/') || lower.includes('twitter.com/')) return 'x';
  if (lower.includes('reddit.com') || lower.includes('v.redd.it')) return 'reddit';
  if (lower.includes('archive.org')) return 'archive';
  return 'direct';
}

export function getPlatformLabel(platform: SocialPlatform): string {
  switch (platform) {
    case 'tiktok':
      return 'TikTok';
    case 'instagram':
      return 'Instagram';
    case 'facebook':
      return 'Facebook';
    case 'youtube':
      return 'YouTube';
    case 'x':
      return 'X / Twitter';
    case 'reddit':
      return 'Reddit';
    case 'archive':
      return 'Archive HD';
    case 'motherland':
      return 'MOTHERLAND';
    default:
      return 'Social Video';
  }
}

function buildSafeFilename(title: string, ext: string): string {
  const base = (title || 'helper-bd-video')
    .replace(/[^\w\u0980-\u09FF\s-]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return `${base || 'helper_bd_video'}.${ext}`;
}

export function buildStreamProxyUrl(targetUrl: string, title = 'helper_bd_video', download = false): string {
  if (!targetUrl) return '';
  if (targetUrl.startsWith('/uploads/') || targetUrl.startsWith('/api/media/')) {
    return targetUrl;
  }
  const params = new URLSearchParams({ url: targetUrl });
  if (download) {
    params.set('download', '1');
    params.set('filename', buildSafeFilename(title, 'mp4'));
  }
  return `/api/helper-bd/stream?${params.toString()}`;
}

function buildFormatObject(
  opts: {
    id: string;
    label: string;
    quality: string;
    ext?: 'mp4' | 'mp3' | 'webm';
    mimeType?: string;
    hasAudio?: boolean;
    watermarkFree?: boolean;
    directUrl: string;
    title: string;
    proxyVerified?: boolean;
    sizeBytes?: number;
  }
): HelperBdFormat {
  const ext = opts.ext || 'mp4';
  const proxyBase =
    opts.directUrl.startsWith('/uploads/') || opts.directUrl.startsWith('/api/media/')
      ? opts.directUrl
      : `/api/helper-bd/stream?${new URLSearchParams({ url: opts.directUrl }).toString()}`;
  const proxyDownload =
    opts.directUrl.startsWith('/uploads/') || opts.directUrl.startsWith('/api/media/')
      ? opts.directUrl
      : `/api/helper-bd/stream?${new URLSearchParams({
          url: opts.directUrl,
          download: '1',
          filename: buildSafeFilename(opts.title, ext),
        }).toString()}`;

  return {
    id: opts.id,
    label: opts.label,
    quality: opts.quality,
    ext,
    mimeType: opts.mimeType || (ext === 'mp3' ? 'audio/mpeg' : 'video/mp4'),
    hasAudio: opts.hasAudio !== false,
    watermarkFree: opts.watermarkFree !== false,
    directUrl: opts.directUrl,
    proxyStreamUrl: proxyBase,
    proxyDownloadUrl: proxyDownload,
    proxyVerified: opts.proxyVerified,
    sizeBytes: opts.sizeBytes,
  };
}

async function probeStreamableFromServer(url: string): Promise<boolean> {
  if (!isSafeExternalMediaUrl(url)) return false;
  try {
    const referer = url.includes('tiktok') ? 'https://www.tiktok.com/' : undefined;
    const headers: Record<string, string> = {
      'User-Agent': REQUEST_UA,
      Range: 'bytes=0-511',
    };
    if (referer) headers.Referer = referer;
    const res = await fetch(url, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return (
      ct.includes('video') ||
      ct.includes('audio') ||
      ct.includes('octet-stream') ||
      res.status === 206
    );
  } catch {
    return false;
  }
}

export function buildMuxDownloadUrl(videoUrl: string, audioUrl: string, title: string): string {
  const params = new URLSearchParams({
    v: videoUrl,
    a: audioUrl,
    filename: buildSafeFilename(title, 'mp4'),
  });
  return `/api/helper-bd/mux-download?${params.toString()}`;
}

export function buildLocalDownloadUrl(localPath: string, title: string): string {
  const params = new URLSearchParams({
    path: localPath,
    filename: buildSafeFilename(title, 'mp4'),
  });
  return `/api/helper-bd/local-download?${params.toString()}`;
}

async function resolveMotherlandItemByMedia(params: {
  id: string;
  title: string;
  author: string;
  authorAvatar?: string;
  thumbnailUrl?: string;
  mediaUrl: string;
  duration?: string;
  durationSeconds?: number;
  kind: 'video' | 'short';
  sourceUrl: string;
}): Promise<HelperBdVideoItem | null> {
  let rawUrl = String(params.mediaUrl || '').trim();
  if (!rawUrl) return null;

  if (rawUrl.startsWith('/api/helper-bd/stream')) {
    try {
      const parsed = new URL(`https://motherland.local${rawUrl}`);
      const inner = parsed.searchParams.get('url');
      if (inner && isSafeExternalMediaUrl(inner)) {
        rawUrl = inner;
      }
    } catch {
      // ignore
    }
  }

  if (rawUrl.startsWith('/uploads/') || rawUrl.startsWith('/api/media/')) {
    const cleanPath = rawUrl.split('?')[0];
    const dlUrl = buildLocalDownloadUrl(cleanPath, params.title);
    const fmt: HelperBdFormat = {
      id: `ml_local_${params.id}`,
      label: 'HD MP4 (With Sound · No Watermark)',
      quality: 'Original HD',
      ext: 'mp4',
      mimeType: 'video/mp4',
      hasAudio: true,
      watermarkFree: true,
      directUrl: dlUrl,
      proxyStreamUrl: cleanPath,
      proxyDownloadUrl: dlUrl,
      proxyVerified: true,
    };
    return {
      id: `hbd_ml_${params.id}`,
      platform: 'motherland',
      platformLabel: 'MOTHERLAND',
      sourceUrl: params.sourceUrl,
      title: params.title,
      author: params.author || 'MOTHERLAND',
      authorAvatar: params.authorAvatar,
      thumbnailUrl: params.thumbnailUrl || '',
      duration: params.duration,
      durationSeconds: params.durationSeconds,
      kind: params.kind,
      playUrl: cleanPath,
      downloadUrl: dlUrl,
      watermarkFree: true,
      formats: [fmt],
    };
  }

  if (rawUrl.startsWith('/api/helper-bd/resolve-stream')) {
    try {
      const parsed = new URL(`https://motherland.local${rawUrl}`);
      const webUrl = parsed.searchParams.get('url');
      if (webUrl && isSafeExternalMediaUrl(webUrl)) {
        return await resolveSocialMediaVideo(webUrl);
      }
    } catch {
      // ignore
    }
  }

  if (isSafeExternalMediaUrl(rawUrl)) {
    const verified = await probeStreamableFromServer(rawUrl);
    if (verified || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(rawUrl) || rawUrl.includes('tiktokcdn') || rawUrl.includes('fbcdn') || rawUrl.includes('cdninstagram')) {
      const fmt = buildFormatObject({
        id: `ml_ext_${params.id}`,
        label: 'HD MP4 (With Sound · No Watermark)',
        quality: 'HD MP4',
        directUrl: rawUrl,
        title: params.title,
        hasAudio: true,
        watermarkFree: true,
        proxyVerified: true,
      });
      return {
        id: `hbd_ml_${params.id}`,
        platform: 'motherland',
        platformLabel: 'MOTHERLAND',
        sourceUrl: params.sourceUrl,
        title: params.title,
        author: params.author || 'MOTHERLAND',
        authorAvatar: params.authorAvatar,
        thumbnailUrl: params.thumbnailUrl || '',
        duration: params.duration,
        durationSeconds: params.durationSeconds,
        kind: params.kind,
        playUrl: fmt.proxyStreamUrl,
        downloadUrl: fmt.proxyDownloadUrl,
        watermarkFree: true,
        formats: [fmt],
      };
    }
    return await resolveSocialMediaVideo(rawUrl);
  }

  return null;
}

export async function resolveSocialMediaVideo(
  rawInputUrl: string,
  ctx?: MotherlandResolveContext
): Promise<HelperBdVideoItem | null> {
  const internalTarget = extractMotherlandInternalTarget(rawInputUrl);
  if (internalTarget) {
    if (internalTarget.kind === 'stream') {
      const fmt = buildFormatObject({
        id: `ml_stream_${Date.now()}`,
        label: 'HD MP4 (With Sound · No Watermark)',
        quality: 'HD MP4',
        directUrl: internalTarget.value,
        title: 'MOTHERLAND Video',
        hasAudio: true,
        watermarkFree: true,
        proxyVerified: true,
      });
      return {
        id: `hbd_str_${Buffer.from(internalTarget.value).toString('base64url').slice(0, 14)}`,
        platform: 'motherland',
        platformLabel: 'MOTHERLAND',
        sourceUrl: rawInputUrl,
        title: 'MOTHERLAND Video',
        author: 'MOTHERLAND',
        thumbnailUrl: '',
        kind: 'video',
        playUrl: fmt.proxyStreamUrl,
        downloadUrl: fmt.proxyDownloadUrl,
        watermarkFree: true,
        formats: [fmt],
      };
    }

    if (internalTarget.kind === 'local') {
      const dlUrl = buildLocalDownloadUrl(internalTarget.value, 'MOTHERLAND Video');
      const fmt: HelperBdFormat = {
        id: `ml_local_${Date.now()}`,
        label: 'HD MP4 (With Sound · No Watermark)',
        quality: 'Original HD',
        ext: 'mp4',
        mimeType: 'video/mp4',
        hasAudio: true,
        watermarkFree: true,
        directUrl: dlUrl,
        proxyStreamUrl: internalTarget.value,
        proxyDownloadUrl: dlUrl,
        proxyVerified: true,
      };
      return {
        id: `hbd_loc_${Date.now()}`,
        platform: 'motherland',
        platformLabel: 'MOTHERLAND',
        sourceUrl: rawInputUrl,
        title: 'MOTHERLAND Video',
        author: 'MOTHERLAND',
        thumbnailUrl: '',
        kind: 'video',
        playUrl: internalTarget.value,
        downloadUrl: dlUrl,
        watermarkFree: true,
        formats: [fmt],
      };
    }

    const rawId = internalTarget.value;
    const ytCand = rawId.startsWith('yt_') ? rawId.slice(3) : rawId;
    if (/^[a-zA-Z0-9_-]{11}$/.test(ytCand)) {
      return resolveSocialMediaVideo(`https://www.youtube.com/watch?v=${encodeURIComponent(ytCand)}`);
    }

    const socialMatch = findSocialPostById(rawId);
    if (socialMatch?.mediaUrl) {
      const res = await resolveMotherlandItemByMedia({
        id: socialMatch.id,
        title: socialMatch.content || `${socialMatch.author.displayName} Video`,
        author: socialMatch.author.displayName,
        authorAvatar: socialMatch.author.avatar,
        thumbnailUrl: socialMatch.thumbnailUrl,
        mediaUrl: socialMatch.mediaUrl,
        duration: socialMatch.videoDuration,
        kind: internalTarget.kind === 'short' ? 'short' : 'video',
        sourceUrl: rawInputUrl,
      });
      if (res) return res;
    }

    const shortMatch = ctx?.shortVideos?.find(
      (s) => s.id === rawId || s.id === ytCand || (s.youtubeId && s.youtubeId === ytCand)
    );
    if (shortMatch) {
      if (shortMatch.youtubeId) {
        return resolveSocialMediaVideo(`https://www.youtube.com/watch?v=${encodeURIComponent(shortMatch.youtubeId)}`);
      }
      if (shortMatch.videoUrl) {
        const res = await resolveMotherlandItemByMedia({
          id: shortMatch.id,
          title: shortMatch.title || 'MOTHERLAND Short',
          author: shortMatch.creator?.name || 'Creator',
          authorAvatar: shortMatch.creator?.avatar,
          thumbnailUrl: shortMatch.thumbnailUrl,
          mediaUrl: shortMatch.videoUrl,
          durationSeconds: shortMatch.durationSeconds,
          kind: 'short',
          sourceUrl: rawInputUrl,
        });
        if (res) return res;
      }
    }

    const longMatch = ctx?.longVideos?.find(
      (v) => v.id === rawId || v.id === ytCand || (v.youtubeId && v.youtubeId === ytCand)
    );
    if (longMatch) {
      if (longMatch.youtubeId) {
        return resolveSocialMediaVideo(`https://www.youtube.com/watch?v=${encodeURIComponent(longMatch.youtubeId)}`);
      }
      if (longMatch.videoUrl) {
        const res = await resolveMotherlandItemByMedia({
          id: longMatch.id,
          title: longMatch.title || 'MOTHERLAND Video',
          author: longMatch.channel?.title || 'Creator',
          authorAvatar: longMatch.channel?.avatar,
          thumbnailUrl: longMatch.thumbnailUrl,
          mediaUrl: longMatch.videoUrl,
          duration: longMatch.duration,
          kind: 'video',
          sourceUrl: rawInputUrl,
        });
        if (res) return res;
      }
    }

    const postMatch = ctx?.posts?.find(
      (p) => p.id === rawId || p.externalId === rawId || p.externalId === ytCand
    );
    if (postMatch) {
      if (postMatch.source === 'youtube' && postMatch.externalId) {
        return resolveSocialMediaVideo(`https://www.youtube.com/watch?v=${encodeURIComponent(postMatch.externalId)}`);
      }
      if (postMatch.mediaUrl) {
        const res = await resolveMotherlandItemByMedia({
          id: postMatch.id,
          title: postMatch.content || `${postMatch.author?.displayName || 'Creator'} Video`,
          author: postMatch.author?.displayName || 'Creator',
          authorAvatar: postMatch.author?.avatar,
          thumbnailUrl: postMatch.thumbnailUrl,
          mediaUrl: postMatch.mediaUrl,
          duration: postMatch.videoDuration,
          kind: 'video',
          sourceUrl: rawInputUrl,
        });
        if (res) return res;
      }
    }

    return null;
  }

  const normalizedUrl = normalizeInputUrl(rawInputUrl);
  if (!isSafeExternalMediaUrl(normalizedUrl)) return null;

  const platform = detectSocialPlatform(normalizedUrl);

  // Direct MP4/WebM link
  if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(normalizedUrl)) {
    const title = decodeURIComponent(normalizedUrl.split('/').pop()?.split('?')[0] || 'Direct Video');
    const fmt = buildFormatObject({
      id: 'direct_mp4',
      label: 'MP4 Original (With Sound · No Watermark)',
      quality: 'HD',
      directUrl: normalizedUrl,
      title,
      hasAudio: true,
      proxyVerified: true,
    });
    return {
      id: `hbd_${Buffer.from(normalizedUrl).toString('base64url').slice(0, 18)}`,
      platform,
      platformLabel: getPlatformLabel(platform),
      sourceUrl: normalizedUrl,
      title,
      author: getPlatformLabel(platform),
      thumbnailUrl: '',
      kind: 'video',
      playUrl: fmt.proxyStreamUrl,
      downloadUrl: fmt.proxyDownloadUrl,
      watermarkFree: true,
      formats: [fmt],
    };
  }

  // 1. TikTok via TikWM (fastest & cleanest watermark-free MP4 API)
  if (platform === 'tiktok') {
    try {
      const form = new URLSearchParams({ url: normalizedUrl, hd: '1' });
      const j: any = await throttledTikWmFetchJson('https://www.tikwm.com/api/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': REQUEST_UA,
        },
        body: form.toString(),
        signal: AbortSignal.timeout(9000),
      });
      if (j) {
        const d = j?.data;
        if (j?.code === 0 && d && (d.hdplay || d.play)) {
          const title = String(d.title || 'TikTok Video').trim() || 'TikTok Video';
          const formats: HelperBdFormat[] = [];
          if (d.hdplay) {
            formats.push(
              buildFormatObject({
                id: 'tk_hd',
                label: 'HD MP4 (Without Watermark)',
                quality: 'HD 1080p',
                directUrl: d.hdplay,
                title,
                watermarkFree: true,
                proxyVerified: true,
                sizeBytes: Number(d.hd_size || 0) || undefined,
              })
            );
          }
          if (d.play) {
            formats.push(
              buildFormatObject({
                id: 'tk_sd',
                label: 'MP4 (Without Watermark)',
                quality: 'Standard',
                directUrl: d.play,
                title,
                watermarkFree: true,
                proxyVerified: true,
                sizeBytes: Number(d.size || 0) || undefined,
              })
            );
          }
          if (d.music) {
            formats.push(
              buildFormatObject({
                id: 'tk_mp3',
                label: 'Original Sound (MP3 Audio)',
                quality: 'Audio',
                ext: 'mp3',
                mimeType: 'audio/mpeg',
                directUrl: d.music,
                title,
                watermarkFree: true,
                proxyVerified: true,
              })
            );
          }
          return {
            id: `hbd_tk_${d.id || Date.now()}`,
            platform: 'tiktok',
            platformLabel: 'TikTok',
            sourceUrl: normalizedUrl,
            title,
            author: d.author?.nickname || d.author?.unique_id || 'TikTok Creator',
            authorAvatar: d.author?.avatar,
            thumbnailUrl: d.cover || d.origin_cover || '',
            durationSeconds: Number(d.duration || 0) || undefined,
            kind: 'short',
            playUrl: formats[0]?.proxyStreamUrl,
            downloadUrl: formats[0]?.proxyDownloadUrl,
            watermarkFree: true,
            formats,
          };
        }
      }
    } catch {
      // fall through to Clipto
    }
  }

  // 2. Clipto Multi-Platform Extractor (supports TikTok, Facebook, YouTube, Instagram, etc.)
  try {
    const r = await fetch('https://www.clipto.com/api/youtube', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://www.clipto.com',
        Referer: 'https://www.clipto.com/',
        'User-Agent': REQUEST_UA,
      },
      body: JSON.stringify({ url: normalizedUrl }),
      signal: AbortSignal.timeout(10000),
    });

    if (r.ok) {
      const j: any = await r.json();
      if (j?.success && Array.isArray(j?.medias) && j.medias.length > 0) {
        const title = String(j.title || `${getPlatformLabel(platform)} Video`).trim();
        const rawMedias = j.medias as any[];
        const safeMedias = rawMedias.filter((m) => m && m.url && isSafeExternalMediaUrl(m.url));

        // Pick best standalone audio track (M4A/MP4 preferred over OPUS for clean MP4 muxing)
        const audioCandidates = safeMedias
          .filter((m) => m.type === 'audio' || m.isAudioOnly === true)
          .sort((a, b) => {
            const scoreAudio = (m: any) => {
              const extA = String(m.extension || '').toLowerCase();
              const kbps = parseInt(String(m.quality || '0').replace(/\D+/g, ''), 10) || 0;
              return (extA === 'm4a' || extA === 'mp4' || extA === 'mp3' ? 1000 : 0) + kbps;
            };
            return scoreAudio(b) - scoreAudio(a);
          });
        const bestAudioMedia = audioCandidates[0];

        const parseResRank = (q: string): number => {
          if (q.includes('1080')) return 1080;
          if (q.includes('720')) return 720;
          if (q.includes('480')) return 480;
          if (q.includes('360')) return 360;
          if (q.includes('240')) return 240;
          return 300;
        };

        const videoCandidates = safeMedias
          .filter((m) => m.type === 'video' || (m.type !== 'audio' && !m.isAudioOnly))
          .sort((a, b) => {
            const qa = String(a.quality || '').toLowerCase();
            const qb = String(b.quality || '').toLowerCase();
            const aMuxed = a.is_audio === true || a.audioAvailable === true || a.hasAudio === true;
            const bMuxed = b.is_audio === true || b.audioAvailable === true || b.hasAudio === true;
            const score = (m: any, q: string, muxed: boolean) =>
              (q.includes('hd_no_watermark') ? 2000 : 0) +
              (q.includes('no_watermark') ? 1500 : 0) +
              (muxed ? 900 : bestAudioMedia ? 450 : 0) +
              (String(m.extension || '').toLowerCase() === 'mp4' || String(m.extension || '').toLowerCase() === 'm4a' ? 200 : 0) +
              parseResRank(q);
            return score(b, qb, bMuxed) - score(a, qa, aMuxed);
          });

        // Deduplicate by quality label preferring muxed / mp4
        const dedupedVideos: any[] = [];
        const seenQualities = new Set<string>();
        for (const m of videoCandidates) {
          const qKey = `${String(m.quality || 'sd').toLowerCase()}_${m.is_audio ? 'mux' : 'vid'}`;
          if (seenQualities.has(qKey)) continue;
          seenQualities.add(qKey);
          dedupedVideos.push(m);
          if (dedupedVideos.length >= 6) break;
        }

        const topCheck = dedupedVideos.slice(0, 3);
        const verifyResults = await Promise.all(
          topCheck.map(async (m) => probeStreamableFromServer(m.url))
        );

        const progressiveCandidate = dedupedVideos.find(
          (m) => m.is_audio === true || m.audioAvailable === true || m.hasAudio === true || (platform !== 'youtube' && m.audioAvailable !== false)
        );
        const progressiveStreamUrl = progressiveCandidate?.url
          ? buildStreamProxyUrl(progressiveCandidate.url, title, false)
          : undefined;

        const formats: HelperBdFormat[] = [];
        dedupedVideos.forEach((m, idx) => {
          const extRaw = String(m.extension || '').toLowerCase();
          const q = String(m.quality || 'MP4').trim();
          const isNoWm = !q.includes('watermark') || q.includes('no_watermark') || platform !== 'tiktok';
          const isNativeMuxed =
            m.is_audio === true ||
            m.audioAvailable === true ||
            m.hasAudio === true ||
            platform === 'tiktok' ||
            (platform !== 'youtube' && !bestAudioMedia && m.audioAvailable !== false && m.hasAudio !== false);
          const verifiedDirect = idx < topCheck.length ? verifyResults[idx] : Boolean(verifyResults[0]);

          // If this is a video-only stream on YouTube/IG/FB and we have an audio track, ALWAYS mux video + audio via server ffmpeg!
          if (!isNativeMuxed && bestAudioMedia?.url) {
            if (extRaw === 'webm' && dedupedVideos.some((x) => String(x.quality) === q && String(x.extension).toLowerCase() === 'mp4')) {
              return;
            }
            const muxDlUrl = buildMuxDownloadUrl(m.url, bestAudioMedia.url, title);
            formats.push({
              id: `cl_mux_${idx}_${m.itag || q}`,
              label: `${q.replace(/_/g, ' ').toUpperCase()} HD MP4 (With Sound · No Watermark)`,
              quality: `${q.replace(/_/g, ' ')} HD`,
              ext: 'mp4',
              mimeType: 'video/mp4',
              hasAudio: true,
              watermarkFree: isNoWm,
              directUrl: muxDlUrl,
              proxyStreamUrl: progressiveStreamUrl || muxDlUrl,
              proxyDownloadUrl: muxDlUrl,
              proxyVerified: verifiedDirect,
            });
            return;
          }

          formats.push(
            buildFormatObject({
              id: `cl_${idx}_${m.itag || q}`,
              label: isNativeMuxed
                ? `${q.replace(/_/g, ' ').toUpperCase()} MP4 (With Sound · No Watermark)`
                : `${q.replace(/_/g, ' ').toUpperCase()} Video`,
              quality: q.replace(/_/g, ' '),
              ext: extRaw === 'webm' ? 'webm' : 'mp4',
              hasAudio: isNativeMuxed,
              watermarkFree: isNoWm,
              directUrl: m.url,
              title,
              proxyVerified: verifiedDirect || (platform !== 'youtube' && isNativeMuxed),
            })
          );
        });

        if (bestAudioMedia?.url) {
          formats.push(
            buildFormatObject({
              id: `cl_audio_${bestAudioMedia.itag || 'best'}`,
              label: `Audio Only (${String(bestAudioMedia.quality || 'MP3/M4A')})`,
              quality: String(bestAudioMedia.quality || 'Audio'),
              ext: 'mp3',
              mimeType: 'audio/mp4',
              hasAudio: true,
              watermarkFree: true,
              directUrl: bestAudioMedia.url,
              title,
              proxyVerified: true,
            })
          );
        }

        // Prioritize progressive or muxed MP4 with sound FIRST so downloads NEVER arrive silent!
        formats.sort((a, b) => {
          const scoreFmt = (f: HelperBdFormat) =>
            (f.ext === 'mp4' ? 1000 : 0) +
            (f.hasAudio ? 500 : 0) +
            (f.proxyVerified ? 200 : 0) +
            (f.proxyDownloadUrl.startsWith('/api/helper-bd/stream') ? 80 : 40);
          return scoreFmt(b) - scoreFmt(a);
        });

        const preferred =
          formats.find((f) => f.ext === 'mp4' && f.hasAudio && f.proxyVerified) ||
          formats.find((f) => f.ext === 'mp4' && f.hasAudio) ||
          formats[0];

        if (preferred) {
          return {
            id: `hbd_cl_${Buffer.from(normalizedUrl).toString('base64url').slice(0, 14)}`,
            platform,
            platformLabel: getPlatformLabel(platform),
            sourceUrl: normalizedUrl,
            title,
            author: String(j.author || getPlatformLabel(platform)),
            thumbnailUrl: String(j.thumbnail || ''),
            durationSeconds: Number(j.duration || 0) || undefined,
            kind: platform === 'tiktok' ? 'short' : 'video',
            playUrl: preferred.proxyStreamUrl || progressiveStreamUrl || preferred.directUrl,
            downloadUrl: preferred.proxyDownloadUrl || preferred.directUrl,
            watermarkFree: true,
            formats,
          };
        }
      }
    }
  } catch {
    // fall through
  }

  // 3. Secondary YouTube / TikTok extractor fallback
  if (platform === 'youtube') {
    try {
      const r = await fetch(
        `https://apis.davidcyriltech.my.id/download/ytmp4?url=${encodeURIComponent(normalizedUrl)}`,
        { signal: AbortSignal.timeout(9000) }
      );
      if (r.ok) {
        const j: any = await r.json();
        const resObj = j?.result;
        if (j?.success && resObj?.download_url && isSafeExternalMediaUrl(resObj.download_url)) {
          const title = String(resObj.title || 'YouTube Video').trim();
          const verified = await probeStreamableFromServer(resObj.download_url);
          const fmt = buildFormatObject({
            id: 'dc_ytmp4',
            label: `${resObj.quality || '360p'} MP4`,
            quality: resObj.quality || '360p',
            directUrl: resObj.download_url,
            title,
            proxyVerified: verified,
          });
          return {
            id: `hbd_yt_${Date.now()}`,
            platform: 'youtube',
            platformLabel: 'YouTube',
            sourceUrl: normalizedUrl,
            title,
            author: 'YouTube',
            thumbnailUrl: resObj.thumbnail || '',
            kind: 'video',
            playUrl: verified ? fmt.proxyStreamUrl : fmt.directUrl,
            downloadUrl: verified ? fmt.proxyDownloadUrl : fmt.directUrl,
            watermarkFree: true,
            formats: [fmt],
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

// =========================================================================
// OFFLINE PACK MP4 CATALOG CACHE (Real Playable MP4s up to 480 Items)
// =========================================================================
interface CatalogCache {
  fetchedAt: number;
  items: OfflinePackCatalogEntry[];
}

const OFFLINE_CATALOG_SNAPSHOT_PATH = path.resolve(process.cwd(), 'data', 'offline_pack_catalog_snapshot.json');
let catalogCache: CatalogCache = { fetchedAt: 0, items: [] };
let catalogHydratedFromDisk = false;
let inFlightCatalogPromise: Promise<OfflinePackCatalogEntry[]> | null = null;

function hydrateOfflineCatalogFromDiskOnce(): void {
  if (catalogHydratedFromDisk) return;
  catalogHydratedFromDisk = true;
  try {
    if (!fs.existsSync(OFFLINE_CATALOG_SNAPSHOT_PATH)) return;
    const raw = fs.readFileSync(OFFLINE_CATALOG_SNAPSHOT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.items) && parsed.items.length > 0 && catalogCache.items.length === 0) {
      catalogCache = {
        fetchedAt: Number(parsed.fetchedAt || Date.now()),
        items: parsed.items.slice(0, 520),
      };
    }
  } catch {
    // ignore corrupt snapshot
  }
}

function saveOfflineCatalogSnapshotAsync(items: OfflinePackCatalogEntry[]): void {
  try {
    const dir = path.dirname(OFFLINE_CATALOG_SNAPSHOT_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${OFFLINE_CATALOG_SNAPSHOT_PATH}.tmp`;
    fs.promises
      .writeFile(
        tmp,
        JSON.stringify({ fetchedAt: Date.now(), items: items.slice(0, 520) }),
        'utf8'
      )
      .then(() => fs.promises.rename(tmp, OFFLINE_CATALOG_SNAPSHOT_PATH))
      .catch(() => {});
  } catch {
    // non-fatal
  }
}

function mergeCatalogCache(incoming: OfflinePackCatalogEntry[]): OfflinePackCatalogEntry[] {
  const uniq = new Map<string, OfflinePackCatalogEntry>();
  for (const e of catalogCache.items) {
    if (e?.id) uniq.set(e.id, e);
  }
  for (const e of incoming) {
    if (e?.id) uniq.set(e.id, e);
  }
  const merged = Array.from(uniq.values()).slice(0, 540);
  if (merged.length > 0) {
    catalogCache = { fetchedAt: Date.now(), items: merged };
    saveOfflineCatalogSnapshotAsync(merged);
  }
  return merged;
}

function formatSec(sec: number): string {
  const s = Math.max(1, Math.round(sec || 30));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

async function fetchTikWmFeedBatch(targetNeeded = 120, deadlineMs = Date.now() + 8000): Promise<OfflinePackCatalogEntry[]> {
  const out: OfflinePackCatalogEntry[] = [];
  const seen = new Set<string>();
  const regions = [
    'BD', 'PK', 'IN', 'ID', 'MY', 'US', 'GB', 'AE',
    'TR', 'TH', 'VN', 'BR', 'FR', 'DE', 'JP', 'KR', 'ES', 'EG',
  ];

  let consecutiveRateLimits = 0;
  for (let idx = 0; idx < regions.length; idx++) {
    if (out.length >= targetNeeded || Date.now() >= deadlineMs || consecutiveRateLimits >= 3) break;
    const region = regions[idx];
    if (idx > 0) {
      const waitMs = Math.min(1120, Math.max(0, deadlineMs - Date.now() - 1200));
      if (waitMs <= 0) break;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    try {
      const remaining = deadlineMs - Date.now();
      if (remaining < 1000) break;
      const j: any = await fastSearchTikWmJson(
        `https://www.tikwm.com/api/feed/list?region=${region}&count=35`,
        Math.min(2400, remaining)
      );
      const rows: any[] = Array.isArray(j?.data) ? j.data : [];
      if (rows.length === 0) {
        consecutiveRateLimits += 1;
        continue;
      }
      consecutiveRateLimits = 0;
      for (const item of rows) {
        const vid = String(item?.video_id || item?.id || '');
        const play = item?.play || item?.hdplay;
        if (!vid || !play || !isSafeExternalMediaUrl(play) || seen.has(vid)) continue;
        if (Array.isArray(item?.images) && item.images.length > 0) continue;
        if (Number(item?.duration || 0) <= 0) continue;
        if (isServerNonPlayableMediaUrl(String(play))) continue;
        seen.add(vid);
        const title = String(item?.title || `Trending Clip #${vid.slice(-4)}`).trim();
        const authorName = item?.author?.nickname || item?.author?.unique_id || 'Creator';
        const authorAvatar = item?.author?.avatar || '';
        const thumb = item?.cover || item?.origin_cover || '';
        const durSec = Math.max(8, Math.min(180, Number(item?.duration || 22)));
        const proxyPlayUrl = buildStreamProxyUrl(play, title, false);

        const shortPayload: ShortVideo = {
          id: `ml_tk_${vid}`,
          source: 'motherland',
          videoUrl: proxyPlayUrl,
          thumbnailUrl: thumb,
          title,
          caption: title,
          durationSeconds: durSec,
          aspectRatio: '9:16',
          hashtags: ['Offline', 'Trending'],
          creator: {
            id: `tk_creator_${item?.author?.id || vid}`,
            name: authorName,
            username: String(item?.author?.unique_id || 'creator'),
            avatar: authorAvatar,
            isVerified: true,
          },
          stats: {
            likes: Number(item?.digg_count || 0),
            comments: Number(item?.comment_count || 0),
            shares: Number(item?.share_count || 0),
            views: Number(item?.play_count || 0),
          },
          createdAt: 'অফলাইন রেডি',
        };

        out.push({
          id: shortPayload.id,
          kind: 'short',
          title,
          author: authorName,
          authorAvatar,
          thumbnailUrl: thumb,
          videoUrl: proxyPlayUrl,
          duration: formatSec(durSec),
          durationSeconds: durSec,
          source: 'tiktok',
          payload: shortPayload,
        });
        if (out.length >= targetNeeded) break;
      }
    } catch {
      consecutiveRateLimits += 1;
    }
  }
  return out;
}

async function fetchArchiveMp4Batch(
  neededCount: number,
  queryFilter?: string,
  deadlineMs = Date.now() + 9000,
  startPage = 1
): Promise<OfflinePackCatalogEntry[]> {
  const results: OfflinePackCatalogEntry[] = [];
  const seen = new Set<string>();

  const baseQ = queryFilter
    ? `(${queryFilter}) AND mediatype:movies AND format:"MPEG4" AND item_size:[350000 TO 15000000]`
    : `mediatype:movies AND format:"MPEG4" AND item_size:[350000 TO 14000000] AND NOT subject:"test"`;

  const numPages = neededCount > 220 ? 4 : neededCount > 100 ? 2 : 1;
  const pageNums = Array.from({ length: numPages }, (_, idx) => startPage + idx);

  const searchSettled = await Promise.allSettled(
    pageNums.map(async (page) => {
      const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
        baseQ
      )}&fl[]=identifier,title,creator,downloads,item_size&sort[]=downloads+desc&rows=120&page=${page}&output=json`;
      const sr = await fetch(searchUrl, {
        signal: AbortSignal.timeout(Math.max(1500, Math.min(4500, deadlineMs - Date.now()))),
      });
      if (!sr.ok) return [] as any[];
      const sj: any = await sr.json();
      return Array.isArray(sj?.response?.docs) ? sj.response.docs : [];
    })
  );

  const allDocs: any[] = [];
  for (const s of searchSettled) {
    if (s.status === 'fulfilled' && Array.isArray(s.value)) {
      for (const doc of s.value) {
        const identifier = String(doc?.identifier || '').trim();
        if (!identifier || seen.has(identifier)) continue;
        seen.add(identifier);
        allDocs.push(doc);
      }
    }
  }

  for (let i = 0; i < allDocs.length && results.length < neededCount; i += 18) {
    if (Date.now() >= deadlineMs) break;
    const chunk = allDocs.slice(i, i + 18);
    const timeoutLeft = Math.max(1000, Math.min(3000, deadlineMs - Date.now()));
    const resolvedChunk = await Promise.all(
      chunk.map(async (doc): Promise<OfflinePackCatalogEntry | null> => {
        const identifier = String(doc?.identifier || '').trim();
        if (!identifier) return null;
        try {
          const mr = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
            signal: AbortSignal.timeout(timeoutLeft),
          });
          if (!mr.ok) return null;
          const mj: any = await mr.json();
          const files: any[] = Array.isArray(mj?.files) ? mj.files : [];
          const mp4File =
            files.find(
              (f) =>
                typeof f?.name === 'string' &&
                f.name.toLowerCase().endsWith('.mp4') &&
                Number(f.size || 0) >= 200_000 &&
                Number(f.size || 0) <= 15_000_000
            ) ||
            files.find(
              (f) => typeof f?.name === 'string' && f.name.toLowerCase().endsWith('.mp4')
            );
          if (!mp4File?.name) return null;

          const rawMp4Url = `https://archive.org/download/${encodeURIComponent(
            identifier
          )}/${mp4File.name
            .split('/')
            .map((seg: string) => encodeURIComponent(seg))
            .join('/')}`;
          const thumbUrl = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
          const title = String(doc?.title || mj?.metadata?.title || identifier).trim();
          const creator = String(
            Array.isArray(doc?.creator) ? doc.creator[0] : doc?.creator || mj?.metadata?.creator || 'Archive Creator'
          ).trim();
          const durSec = Math.max(15, Math.min(900, Number(mp4File.length || 95)));
          const proxyVideoUrl = buildStreamProxyUrl(rawMp4Url, title, false);

          const longPayload: LongVideo = {
            id: `ml_ar_${identifier}`,
            source: 'motherland',
            videoUrl: proxyVideoUrl,
            thumbnailUrl: thumbUrl,
            title,
            description: typeof mj?.metadata?.description === 'string' ? mj.metadata.description.slice(0, 260) : title,
            duration: formatSec(durSec),
            channel: {
              id: `ar_ch_${creator.toLowerCase().replace(/\W+/g, '_').slice(0, 18) || 'archive'}`,
              title: creator || 'Archive Video',
              avatar: '',
              isVerified: true,
            },
            stats: {
              views: Number(doc?.downloads || 1200),
              likes: Math.round(Number(doc?.downloads || 500) / 45),
              comments: 0,
            },
            publishedAt: 'অফলাইন HD ✓',
          };

          return {
            id: longPayload.id,
            kind: 'long',
            title,
            author: creator || 'Archive Video',
            thumbnailUrl: thumbUrl,
            videoUrl: proxyVideoUrl,
            duration: longPayload.duration,
            durationSeconds: durSec,
            source: 'archive',
            payload: longPayload,
          };
        } catch {
          return null;
        }
      })
    );
    for (const item of resolvedChunk) {
      if (item && results.length < neededCount) results.push(item);
    }
  }

  return results;
}

export async function getOfflinePlayablePackCatalog(
  targetCount: number,
  nativeVideos: LongVideo[],
  nativeShorts: ShortVideo[],
  nativePosts: Post[],
  options?: { budgetMs?: number }
): Promise<OfflinePackCatalogEntry[]> {
  hydrateSocialDiscoveryFromDiskOnce();
  hydrateOfflineCatalogFromDiskOnce();
  const safeTarget = Math.min(500, Math.max(1, targetCount));
  const combined: OfflinePackCatalogEntry[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (entry: OfflinePackCatalogEntry) => {
    if (seenIds.has(entry.id)) return;
    seenIds.add(entry.id);
    combined.push(entry);
  };

  // 1. Native MOTHERLAND Long Videos FIRST
  for (const v of nativeVideos) {
    if (v.videoUrl) {
      pushUnique({
        id: v.id,
        kind: 'long',
        title: v.title,
        author: v.channel?.title || 'MOTHERLAND',
        authorAvatar: v.channel?.avatar,
        thumbnailUrl: v.thumbnailUrl || '',
        videoUrl: v.videoUrl,
        duration: v.duration || '1:00',
        durationSeconds: 60,
        source: 'motherland',
        payload: { ...v, source: 'motherland' },
      });
    }
  }

  // 2. Native MOTHERLAND Video Posts
  for (const p of nativePosts) {
    if (p.source === 'motherland' && p.mediaType === 'video' && p.mediaUrl) {
      const vid: LongVideo = {
        id: p.id,
        source: 'motherland',
        videoUrl: p.mediaUrl,
        thumbnailUrl: p.thumbnailUrl || '',
        title: p.content || `${p.author?.displayName || 'Creator'} Video`,
        description: p.content || '',
        duration: 'Video',
        channel: {
          id: p.author?.id || 'motherland',
          title: p.author?.displayName || 'MOTHERLAND',
          avatar: p.author?.avatar || '',
          isVerified: p.author?.isVerified,
        },
        stats: { views: 0, likes: p.stats?.likes || 0, comments: p.stats?.comments || 0 },
        publishedAt: 'MOTHERLAND',
      };
      pushUnique({
        id: vid.id,
        kind: 'long',
        title: vid.title,
        author: vid.channel.title,
        authorAvatar: vid.channel.avatar,
        thumbnailUrl: vid.thumbnailUrl,
        videoUrl: p.mediaUrl,
        duration: 'Video',
        durationSeconds: 45,
        source: 'motherland',
        payload: vid,
      });
    }
  }

  // 3. Native MOTHERLAND Shorts
  for (const s of nativeShorts) {
    if (s.videoUrl) {
      pushUnique({
        id: s.id,
        kind: 'short',
        title: s.title,
        author: s.creator?.name || 'Creator',
        authorAvatar: s.creator?.avatar,
        thumbnailUrl: s.thumbnailUrl || '',
        videoUrl: s.videoUrl,
        duration: formatSec(s.durationSeconds || 25),
        durationSeconds: s.durationSeconds || 25,
        source: 'motherland',
        payload: { ...s, source: 'motherland' },
      });
    }
  }

  // 3b. Previously cached discovery pool stream videos (already directly playable MP4 streams)
  for (const p of mixedSocialDiscoveryCache.posts) {
    if (
      p.mediaType === 'video' &&
      p.mediaUrl &&
      (p.mediaUrl.startsWith('/api/helper-bd/stream') ||
        p.mediaUrl.startsWith('/uploads/') ||
        p.mediaUrl.startsWith('/api/media/'))
    ) {
      const durSec = 26;
      const shortPayload: ShortVideo = {
        id: p.id,
        source: 'motherland',
        videoUrl: p.mediaUrl,
        thumbnailUrl: p.thumbnailUrl || '',
        title: p.content || `${p.author?.displayName || 'Creator'} Clip`,
        caption: p.content || '',
        durationSeconds: durSec,
        aspectRatio: '9:16',
        hashtags: p.hashtags || ['Offline'],
        creator: {
          id: p.author?.id || p.id,
          name: p.author?.displayName || 'Creator',
          username: p.author?.username || 'creator',
          avatar: p.author?.avatar || '',
          isVerified: Boolean(p.author?.isVerified),
        },
        stats: {
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
          shares: p.stats?.shares || 0,
          views: p.stats?.views || 0,
        },
        createdAt: 'অফলাইন রেডি',
      };
      pushUnique({
        id: shortPayload.id,
        kind: 'short',
        title: shortPayload.title,
        author: shortPayload.creator.name,
        authorAvatar: shortPayload.creator.avatar,
        thumbnailUrl: shortPayload.thumbnailUrl,
        videoUrl: p.mediaUrl,
        duration: formatSec(durSec),
        durationSeconds: durSec,
        source: 'tiktok',
        payload: shortPayload,
      });
    }
    if (combined.length >= safeTarget) break;
  }

  if (combined.length >= safeTarget) {
    return combined.slice(0, safeTarget);
  }

  // 4. Cached / freshly fetched real TikTok + compact Archive MP4 catalog up to 500 (monotonically growing)
  const remainingNeeded = Math.max(0, safeTarget - combined.length);
  const cacheAge = Date.now() - catalogCache.fetchedAt;
  const isCacheEnough =
    catalogCache.items.length >= remainingNeeded && cacheAge < 35 * 60 * 1000;
  const recentlyAttempted = catalogCache.items.length > 0 && cacheAge < 12 * 1000 && !options?.budgetMs;

  let externalItems: OfflinePackCatalogEntry[] = catalogCache.items;
  if (!isCacheEnough && !recentlyAttempted) {
    if (!inFlightCatalogPromise) {
      inFlightCatalogPromise = (async () => {
        const budget = Math.max(9000, options?.budgetMs || 11000);
        const deadlineMs = Date.now() + budget;
        const missingCount = Math.max(40, remainingNeeded - catalogCache.items.length + 40);
        const tikTarget = Math.min(260, Math.ceil(missingCount * 0.55));
        const archTarget = Math.max(60, missingCount);
        const startArchPage = 1 + Math.floor(catalogCache.items.filter((i) => i.source === 'archive').length / 60);

        const [tikItems, archItems] = await Promise.all([
          fetchTikWmFeedBatch(tikTarget, Math.min(deadlineMs, Date.now() + Math.floor(budget * 0.75))),
          fetchArchiveMp4Batch(archTarget, undefined, Math.min(deadlineMs, Date.now() + Math.floor(budget * 0.9)), startArchPage),
        ]);

        const interleaved: OfflinePackCatalogEntry[] = [];
        const maxLen = Math.max(tikItems.length, archItems.length);
        for (let i = 0; i < maxLen; i++) {
          if (i < tikItems.length) interleaved.push(tikItems[i]);
          if (i < archItems.length) interleaved.push(archItems[i]);
        }

        let merged = mergeCatalogCache(interleaved);
        if (merged.length < safeTarget && Date.now() + 2000 < deadlineMs) {
          const extraArch = await fetchArchiveMp4Batch(
            safeTarget - merged.length + 30,
            undefined,
            deadlineMs,
            startArchPage + 4
          );
          if (extraArch.length > 0) {
            merged = mergeCatalogCache(extraArch);
          }
        }
        return merged;
      })().finally(() => {
        inFlightCatalogPromise = null;
      });
    }
    externalItems = await inFlightCatalogPromise;
  }

  for (const item of externalItems) {
    pushUnique(item);
    if (combined.length >= safeTarget) break;
  }

  return combined.slice(0, safeTarget);
}

export async function prewarmOfflinePackCatalog(
  nativeVideos: LongVideo[],
  nativeShorts: ShortVideo[],
  nativePosts: Post[]
): Promise<void> {
  try {
    hydrateOfflineCatalogFromDiskOnce();
    if (catalogCache.items.length >= 470 && Date.now() - catalogCache.fetchedAt < 25 * 60 * 1000) {
      return;
    }
    await getOfflinePlayablePackCatalog(500, nativeVideos, nativeShorts, nativePosts, {
      budgetMs: 28000,
    });
  } catch {
    // non-fatal warm-up
  }
}

export async function searchHelperBdCatalog(params: {
  query: string;
  nativeVideos: LongVideo[];
  nativeShorts: ShortVideo[];
  nativePosts?: Post[];
  youtubeItems?: any[];
}): Promise<{ mode: 'url' | 'search'; items: HelperBdVideoItem[] }> {
  const q = params.query.trim();
  if (!q) return { mode: 'search', items: [] };

  // 1. Direct URL Mode (External Social Apps OR MOTHERLAND App Links) -> resolve watermark-free download with sound
  if (looksLikeUrl(q)) {
    const resolved = await resolveSocialMediaVideo(q, {
      longVideos: params.nativeVideos,
      shortVideos: params.nativeShorts,
      posts: params.nativePosts,
    });
    return {
      mode: 'url',
      items: resolved ? [resolved] : [],
    };
  }

  // 2. Keyword / Voice Search Mode -> MOTHERLAND matches + Social Video matches + Archive MP4s + YouTube search matches
  const lower = q.toLowerCase();
  const qTokens = lower.split(/\s+/).filter((t: string) => t.length >= 2);
  const matchesTokens = (haystack: string): boolean => {
    const h = haystack.toLowerCase();
    if (h.includes(lower)) return true;
    return qTokens.length > 0 && qTokens.every((t: string) => h.includes(t));
  };

  const out: HelperBdVideoItem[] = [];
  const seen = new Set<string>();

  for (const v of params.nativeVideos) {
    if (v.videoUrl && matchesTokens(`${v.title} ${v.description} ${v.channel?.title}`)) {
      const fmt = buildFormatObject({
        id: `ml_fmt_${v.id}`,
        label: 'HD MP4 (With Sound · No Watermark)',
        quality: 'HD',
        directUrl: v.videoUrl,
        title: v.title,
        hasAudio: true,
        proxyVerified: true,
      });
      seen.add(v.id);
      out.push({
        id: v.id,
        platform: 'motherland',
        platformLabel: 'MOTHERLAND',
        sourceUrl: v.videoUrl,
        title: v.title,
        author: v.channel?.title || 'MOTHERLAND',
        authorAvatar: v.channel?.avatar,
        thumbnailUrl: v.thumbnailUrl || '',
        duration: v.duration,
        kind: 'video',
        playUrl: fmt.proxyStreamUrl,
        downloadUrl: fmt.proxyDownloadUrl,
        watermarkFree: true,
        formats: [fmt],
      });
    }
  }

  for (const s of params.nativeShorts) {
    if (s.videoUrl && matchesTokens(`${s.title} ${s.caption} ${s.creator?.name}`)) {
      const fmt = buildFormatObject({
        id: `ml_sfmt_${s.id}`,
        label: 'HD MP4 (With Sound · No Watermark)',
        quality: 'HD',
        directUrl: s.videoUrl,
        title: s.title,
        hasAudio: true,
        proxyVerified: true,
      });
      seen.add(s.id);
      out.push({
        id: s.id,
        platform: 'motherland',
        platformLabel: 'MOTHERLAND',
        sourceUrl: s.videoUrl,
        title: s.title,
        author: s.creator?.name || 'Creator',
        authorAvatar: s.creator?.avatar,
        thumbnailUrl: s.thumbnailUrl || '',
        duration: formatSec(s.durationSeconds || 25),
        durationSeconds: s.durationSeconds,
        kind: 'short',
        playUrl: fmt.proxyStreamUrl,
        downloadUrl: fmt.proxyDownloadUrl,
        watermarkFree: true,
        formats: [fmt],
      });
    }
  }

  for (const p of params.nativePosts || []) {
    if (p.mediaType === 'video' && p.mediaUrl && !seen.has(p.id) && matchesTokens(`${p.content} ${p.author?.displayName} ${p.author?.username}`)) {
      const innerRaw = p.mediaUrl.startsWith('/api/helper-bd/stream')
        ? new URLSearchParams(p.mediaUrl.split('?')[1] || '').get('url') || p.mediaUrl
        : p.mediaUrl;
      const fmt = buildFormatObject({
        id: `ml_pfmt_${p.id}`,
        label: 'HD MP4 (With Sound · No Watermark)',
        quality: 'HD',
        directUrl: innerRaw,
        title: p.content || `${p.author?.displayName || 'Creator'} Video`,
        hasAudio: true,
        proxyVerified: true,
      });
      seen.add(p.id);
      out.push({
        id: p.id,
        platform: (p.source as SocialPlatform) || 'motherland',
        platformLabel: getPlatformLabel((p.source as SocialPlatform) || 'motherland'),
        sourceUrl: p.mediaUrl,
        title: p.content || `${p.author?.displayName || 'Creator'} Video`,
        author: p.author?.displayName || 'Creator',
        authorAvatar: p.author?.avatar,
        thumbnailUrl: p.thumbnailUrl || '',
        duration: p.videoDuration || '0:30',
        kind: p.mediaAspectRatio === '9:16' ? 'short' : 'video',
        playUrl: fmt.proxyStreamUrl,
        downloadUrl: fmt.proxyDownloadUrl,
        watermarkFree: true,
        formats: [fmt],
      });
    }
  }

  // Real Archive.org keyword MP4 search (instant watermark-free MP4 downloads!)
  const archPromise = fetchArchiveMp4Batch(8, q).catch(() => []);
  const archHits = await archPromise;
  for (const a of archHits) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const rawUrl = new URLSearchParams(a.videoUrl.split('?')[1] || '').get('url') || a.videoUrl;
    const fmt = buildFormatObject({
      id: `ar_fmt_${a.id}`,
      label: 'MP4 Direct (Without Watermark)',
      quality: 'HD MP4',
      directUrl: rawUrl,
      title: a.title,
      proxyVerified: true,
    });
    out.push({
      id: a.id,
      platform: 'archive',
      platformLabel: 'Direct MP4',
      sourceUrl: rawUrl,
      title: a.title,
      author: a.author,
      thumbnailUrl: a.thumbnailUrl,
      duration: a.duration,
      durationSeconds: a.durationSeconds,
      kind: 'video',
      playUrl: fmt.proxyStreamUrl,
      downloadUrl: fmt.proxyDownloadUrl,
      watermarkFree: true,
      formats: [fmt],
    });
  }

  // Append YouTube search hits with on-demand link resolution support
  for (const yt of params.youtubeItems || []) {
    const ytId = String(yt?.youtubeId || yt?.id || '').replace(/^yt_/, '');
    if (!ytId || seen.has(ytId)) continue;
    seen.add(ytId);
    const ytUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(ytId)}`;
    out.push({
      id: `yt_${ytId}`,
      platform: 'youtube',
      platformLabel: 'YouTube',
      sourceUrl: ytUrl,
      title: String(yt?.title || 'YouTube Video'),
      author: String(yt?.channel?.title || 'YouTube'),
      authorAvatar: yt?.channel?.avatar,
      thumbnailUrl: String(yt?.thumbnailUrl || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`),
      duration: yt?.duration,
      durationSeconds: yt?.durationSeconds,
      kind: 'video',
      watermarkFree: true,
      requiresResolve: true,
      formats: [],
    });
  }

  return { mode: 'search', items: out };
}

// =========================================================================
// ZERO-LAG OPENING-SEGMENT RAM CACHE (Instant 206 Range Start < 3ms)
// =========================================================================
const STREAM_HEAD_CHUNK_BYTES = 524_288; // 512 KB (ftyp + moov + opening GOP keyframes)
const STREAM_HEAD_CACHE_MAX = 220;
const STREAM_HEAD_TTL_MS = 25 * 60 * 1000;

interface StreamHeadEntry {
  buffer: Buffer;
  contentType: string;
  totalSize: number | null;
  completeFile: boolean;
  cachedAt: number;
}

const streamHeadCache = new Map<string, StreamHeadEntry>();
const streamHeadInflight = new Map<string, Promise<StreamHeadEntry | null>>();

function getCachedStreamHead(rawUrl: string): StreamHeadEntry | null {
  const entry = streamHeadCache.get(rawUrl);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > STREAM_HEAD_TTL_MS) {
    streamHeadCache.delete(rawUrl);
    return null;
  }
  // Refresh LRU recency
  streamHeadCache.delete(rawUrl);
  streamHeadCache.set(rawUrl, entry);
  return entry;
}

function setCachedStreamHead(rawUrl: string, entry: StreamHeadEntry): void {
  if (streamHeadCache.size >= STREAM_HEAD_CACHE_MAX) {
    const oldestKey = streamHeadCache.keys().next().value;
    if (oldestKey) streamHeadCache.delete(oldestKey);
  }
  streamHeadCache.set(rawUrl, entry);
}

function parseContentRangeTotal(cr: string | null): number | null {
  if (!cr) return null;
  const m = cr.match(/\/(\d+)\s*$/);
  if (m && m[1]) {
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

function buildUpstreamMediaHeaders(rawUrl: string, rangeHeader?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': REQUEST_UA,
    Accept: '*/*',
  };
  if (rangeHeader) headers.Range = rangeHeader;
  if (rawUrl.includes('tiktok')) {
    headers.Referer = 'https://www.tiktok.com/';
  } else if (rawUrl.includes('fbcdn') || rawUrl.includes('facebook')) {
    headers.Referer = 'https://www.facebook.com/';
  } else if (rawUrl.includes('instagram') || rawUrl.includes('cdninstagram')) {
    headers.Referer = 'https://www.instagram.com/';
  } else if (rawUrl.includes('bilivideo') || rawUrl.includes('hdslb') || rawUrl.includes('bilibili')) {
    headers['User-Agent'] = DESKTOP_CHROME_UA;
    headers.Referer = 'https://www.bilibili.com/';
  }
  return headers;
}

function isConfirmedSilentVideoOnlyMp4(buf: Buffer): boolean {
  const moovIdx = buf.indexOf(Buffer.from('moov'));
  if (moovIdx < 4) return false;
  const moovSize = buf.readUInt32BE(moovIdx - 4);
  if (moovSize < 16 || moovIdx - 4 + moovSize > buf.length) return false;
  const moovSlice = buf.subarray(moovIdx - 4, moovIdx - 4 + moovSize);
  const hasVideoTrack = moovSlice.includes(Buffer.from('vide'));
  const hasAudioTrack = moovSlice.includes(Buffer.from('soun'));
  return hasVideoTrack && !hasAudioTrack;
}

export async function prewarmStreamHead(rawUrl: string): Promise<StreamHeadEntry | null> {
  if (!isSafeExternalMediaUrl(rawUrl) || isServerNonPlayableMediaUrl(rawUrl)) return null;
  const existing = getCachedStreamHead(rawUrl);
  if (existing && (existing.completeFile || existing.buffer.length >= STREAM_HEAD_CHUNK_BYTES)) {
    return existing;
  }
  const inflight = streamHeadInflight.get(rawUrl);
  if (inflight) return inflight;

  const task = (async (): Promise<StreamHeadEntry | null> => {
    try {
      const r = await fetch(rawUrl, {
        headers: buildUpstreamMediaHeaders(rawUrl, `bytes=0-${STREAM_HEAD_CHUNK_BYTES - 1}`),
        redirect: 'follow',
        signal: AbortSignal.timeout(9000),
      });
      if (!r.ok && r.status !== 206) {
        purgeDeadMediaUrlFromSocialCaches(rawUrl);
        return null;
      }
      const contentTypeRaw = (r.headers.get('content-type') || 'video/mp4').toLowerCase();
      if (
        contentTypeRaw.startsWith('text/html') ||
        contentTypeRaw.startsWith('application/json') ||
        contentTypeRaw.startsWith('audio/') ||
        contentTypeRaw.startsWith('image/')
      ) {
        purgeDeadMediaUrlFromSocialCaches(rawUrl);
        return null;
      }
      const ab = await r.arrayBuffer();
      const buf = Buffer.from(ab);
      if (buf.length < 1024) {
        purgeDeadMediaUrlFromSocialCaches(rawUrl);
        return null;
      }
      const headProbe = buf.subarray(0, Math.min(48, buf.length)).toString('utf8').trimStart().toLowerCase();
      if (headProbe.startsWith('<!doctype') || headProbe.startsWith('<html') || headProbe.startsWith('<head')) {
        purgeDeadMediaUrlFromSocialCaches(rawUrl);
        return null;
      }
      const contentType = r.headers.get('content-type') || 'video/mp4';
      const crTotal = parseContentRangeTotal(r.headers.get('content-range'));
      const cl = Number(r.headers.get('content-length') || 0) || null;
      const totalSize = crTotal ?? (r.status === 200 ? buf.length : cl);
      const completeFile =
        r.status === 200 || (totalSize !== null && buf.length >= totalSize);
      if ((completeFile && buf.length < 24 * 1024) || isConfirmedSilentVideoOnlyMp4(buf)) {
        purgeDeadMediaUrlFromSocialCaches(rawUrl);
        return null;
      }
      const entry: StreamHeadEntry = {
        buffer: buf.subarray(0, STREAM_HEAD_CHUNK_BYTES),
        contentType,
        totalSize,
        completeFile,
        cachedAt: Date.now(),
      };
      setCachedStreamHead(rawUrl, entry);
      return entry;
    } catch {
      return null;
    } finally {
      streamHeadInflight.delete(rawUrl);
    }
  })();

  streamHeadInflight.set(rawUrl, task);
  return task;
}

async function prewarmStreamHeadsBatch(urls: string[], concurrency = 4): Promise<void> {
  const queue = urls.filter((u) => isSafeExternalMediaUrl(u) && !isServerNonPlayableMediaUrl(u));
  if (queue.length === 0) return;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (cursor < queue.length) {
      const nextUrl = queue[cursor++];
      if (nextUrl) {
        await prewarmStreamHead(nextUrl).catch(() => null);
      }
    }
  });
  await Promise.allSettled(workers);
}

function extractRawStreamTargetUrl(candidate?: string | null): string | null {
  if (!candidate || typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/helper-bd/stream')) {
    try {
      const qs = trimmed.split('?')[1] || '';
      const raw = new URLSearchParams(qs).get('url');
      return raw ? raw.trim() : null;
    } catch {
      return null;
    }
  }
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

export function prewarmSocialSliceHeads(
  items: Array<{ source?: string; mediaUrl?: string | null; videoUrl?: string | null }>,
  limit = 12
): void {
  if (!Array.isArray(items) || items.length === 0) return;
  const biliUrls: string[] = [];
  const otherUrls: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || item.source === 'youtube') continue;
    const raw = extractRawStreamTargetUrl(item.mediaUrl || item.videoUrl);
    if (!raw || seen.has(raw) || !isSafeExternalMediaUrl(raw) || isServerNonPlayableMediaUrl(raw)) {
      continue;
    }
    seen.add(raw);
    if (item.source === 'bilibili' || /(bilivideo|hdslb|bilibili)/i.test(raw)) {
      biliUrls.push(raw);
    } else {
      otherUrls.push(raw);
    }
  }
  const ordered = [...biliUrls, ...otherUrls].slice(0, Math.max(1, limit));
  if (ordered.length > 0) {
    void prewarmStreamHeadsBatch(ordered, 5);
  }
}

function parseRangeHeader(rangeHeader: string | undefined): { start: number; end: number | null } | null {
  if (!rangeHeader) return null;
  const m = String(rangeHeader).match(/^bytes=(\d+)-(\d*)/i);
  if (!m) return null;
  const start = parseInt(m[1], 10);
  const end = m[2] ? parseInt(m[2], 10) : null;
  if (!Number.isFinite(start) || start < 0) return null;
  if (end !== null && (!Number.isFinite(end) || end < start)) return null;
  return { start, end };
}

export async function proxyHelperBdStreamWithUrl(
  rawUrl: string,
  req: Request,
  res: Response,
  opts?: { isDownload?: boolean; filename?: string }
): Promise<void> {
  const isDownload = Boolean(opts?.isDownload);
  const requestedName = opts?.filename || 'helper_bd_video.mp4';

  if (!isSafeExternalMediaUrl(rawUrl) || isServerNonPlayableMediaUrl(rawUrl)) {
    purgeDeadMediaUrlFromSocialCaches(rawUrl);
    res.status(410).json({ error: 'UNPLAYABLE_OR_EXPIRED_URL', message: 'Video URL is expired or unplayable.' });
    return;
  }

  const reqRange = parseRangeHeader(typeof req.headers.range === 'string' ? req.headers.range : undefined);
  const cachedHead = !isDownload ? getCachedStreamHead(rawUrl) : null;

  // Fast RAM path (< 2ms): serve cached opening chunk immediately for range probes & opening GOPs
  if (cachedHead && cachedHead.buffer.length > 0) {
    const cacheEnd = cachedHead.buffer.length - 1;
    const reqStart = reqRange ? reqRange.start : 0;

    if (reqStart <= cacheEnd) {
      const reqEnd = reqRange?.end ?? null;
      const total = cachedHead.totalSize;

      // Case 1: Client requested a sub-range entirely inside cached RAM buffer OR entire file is cached
      if (cachedHead.completeFile || (reqEnd !== null && reqEnd <= cacheEnd)) {
        if (!cachedHead.completeFile && cachedHead.buffer.length < STREAM_HEAD_CHUNK_BYTES) {
          void prewarmStreamHead(rawUrl);
        }
        const sliceEnd = Math.min(cacheEnd, reqEnd ?? cacheEnd);
        const slice = cachedHead.buffer.subarray(reqStart, sliceEnd + 1);
        res.status(reqRange ? 206 : 200);
        res.setHeader('Content-Type', cachedHead.contentType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Length', String(slice.length));
        if (reqRange) {
          res.setHeader(
            'Content-Range',
            `bytes ${reqStart}-${sliceEnd}/${total ?? cachedHead.buffer.length}`
          );
        }
        res.end(slice);
        return;
      }

      // Case 2: Open-ended range (e.g. bytes=0-) OR crosses cached boundary with known totalSize:
      // Write opening 768KB immediately (< 2ms) so <video> decodes Frame 1 instantaneously, then pipe tail!
      if (total && total > cachedHead.buffer.length) {
        const tailStart = cacheEnd + 1;
        const tailEnd = reqEnd !== null ? Math.min(reqEnd, total - 1) : total - 1;
        const responseLength = tailEnd - reqStart + 1;
        const openingSlice = cachedHead.buffer.subarray(reqStart, cacheEnd + 1);

        res.status(reqRange ? 206 : 200);
        res.setHeader('Content-Type', cachedHead.contentType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
        res.setHeader('Content-Length', String(responseLength));
        if (reqRange) {
          res.setHeader('Content-Range', `bytes ${reqStart}-${tailEnd}/${total}`);
        }

        const upstreamAbort = new AbortController();
        let clientClosed = false;
        let tailReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
        let finishDrain: (() => void) | null = null;
        const onClientClose = () => {
          if (clientClosed || res.writableFinished) return;
          clientClosed = true;
          upstreamAbort.abort();
          tailReader?.cancel().catch(() => {});
          finishDrain?.();
        };
        res.on('close', onClientClose);

        const waitDrainOrClose = (): Promise<void> =>
          new Promise<void>((resolve) => {
            if (clientClosed || res.destroyed || res.writableEnded) {
              resolve();
              return;
            }
            const done = () => {
              finishDrain = null;
              res.off('drain', done);
              res.off('close', done);
              res.off('error', done);
              resolve();
            };
            finishDrain = done;
            res.once('drain', done);
            res.once('close', done);
            res.once('error', done);
          });

        let tailConnectTimer: NodeJS.Timeout | null = null;
        let tailReadFailed = false;
        const tailFetchPromise =
          tailStart <= tailEnd
            ? (() => {
                tailConnectTimer = setTimeout(() => upstreamAbort.abort(), 25000);
                return fetch(rawUrl, {
                  headers: buildUpstreamMediaHeaders(rawUrl, `bytes=${tailStart}-${tailEnd}`),
                  redirect: 'follow',
                  signal: upstreamAbort.signal,
                });
              })()
            : null;

        // Flush opening keyframes right away while tail fetch connects concurrently
        let bytesWritten = openingSlice.length;
        const canContinue = res.write(openingSlice);
        if (!canContinue) {
          await waitDrainOrClose();
        }
        if (clientClosed || tailStart > tailEnd || !tailFetchPromise) {
          if (tailConnectTimer) clearTimeout(tailConnectTimer);
          upstreamAbort.abort();
          tailFetchPromise?.catch(() => {});
          if (!res.writableEnded) res.end();
          return;
        }

        try {
          const tailResp = await tailFetchPromise;
          if (tailConnectTimer) {
            clearTimeout(tailConnectTimer);
            tailConnectTimer = null;
          }
          if ((tailResp.status === 206 || tailResp.status === 200) && tailResp.body) {
            tailReader = tailResp.body.getReader();
            // If upstream ignored Range and returned 200 from byte 0, skip opening bytes cleanly to prevent MP4 corruption
            let bytesToSkip = tailResp.status === 200 ? tailStart : 0;
            while (true) {
              const { done, value } = await tailReader.read();
              if (done || clientClosed) break;
              if (value && value.byteLength > 0) {
                let chunk = Buffer.from(value);
                if (bytesToSkip > 0) {
                  if (chunk.length <= bytesToSkip) {
                    bytesToSkip -= chunk.length;
                    continue;
                  }
                  chunk = chunk.subarray(bytesToSkip);
                  bytesToSkip = 0;
                }
                if (chunk.length > 0) {
                  bytesWritten += chunk.length;
                  const ok = res.write(chunk);
                  if (!ok) {
                    await waitDrainOrClose();
                  }
                }
              }
            }
          } else {
            tailReadFailed = true;
          }
        } catch {
          tailReadFailed = true;
        } finally {
          if (tailConnectTimer) clearTimeout(tailConnectTimer);
        }
        if (!clientClosed && (tailReadFailed || bytesWritten < responseLength)) {
          // Signal incomplete response so <video> immediately resumes via Range from the exact byte offset
          if (!res.destroyed) res.destroy();
          return;
        }
        if (!res.writableEnded) res.end();
        return;
      }
    }
  }

  const upstreamHeaders = buildUpstreamMediaHeaders(
    rawUrl,
    typeof req.headers.range === 'string' ? req.headers.range : undefined
  );

  const mainAbort = new AbortController();
  let mainClientClosed = false;
  let mainReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let mainFinishDrain: (() => void) | null = null;
  const onMainClose = () => {
    if (mainClientClosed || res.writableFinished) return;
    mainClientClosed = true;
    mainAbort.abort();
    mainReader?.cancel().catch(() => {});
    mainFinishDrain?.();
  };
  res.on('close', onMainClose);

  let mainConnectTimer: NodeJS.Timeout | null = null;
  try {
    mainConnectTimer = setTimeout(() => mainAbort.abort(), 25000);
    const upstream = await fetch(rawUrl, {
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: mainAbort.signal,
    });
    if (mainConnectTimer) {
      clearTimeout(mainConnectTimer);
      mainConnectTimer = null;
    }

    if (!upstream.ok && upstream.status !== 206) {
      purgeDeadMediaUrlFromSocialCaches(rawUrl);
      res.status(upstream.status === 403 ? 502 : upstream.status).json({
        error: 'UPSTREAM_BLOCKED',
        status: upstream.status,
        message: 'This video host rejected direct server streaming. Use direct link instead.',
      });
      return;
    }

    const ct = upstream.headers.get('content-type') || 'video/mp4';
    const ctLower = ct.toLowerCase();
    if (
      ctLower.startsWith('text/html') ||
      ctLower.startsWith('application/json') ||
      ctLower.startsWith('audio/') ||
      ctLower.startsWith('image/')
    ) {
      purgeDeadMediaUrlFromSocialCaches(rawUrl);
      res.status(422).json({
        error: 'NON_VIDEO_UPSTREAM',
        contentType: ct,
        message: 'Upstream returned non-video media.',
      });
      return;
    }
    const cl = upstream.headers.get('content-length');
    const cr = upstream.headers.get('content-range');
    const totalFromCr = parseContentRangeTotal(cr);

    res.status(upstream.status);
    res.setHeader('Content-Type', ct);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    if (cl) res.setHeader('Content-Length', cl);
    if (cr) res.setHeader('Content-Range', cr);

    if (isDownload) {
      const safeName = requestedName.replace(/["\\\r\n;]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    if (!upstream.body) {
      res.end();
      return;
    }

    const shouldCaptureHead =
      !isDownload && !cachedHead && (!reqRange || reqRange.start === 0);
    const headChunks: Buffer[] = [];
    let headCapturedLen = 0;
    let mainBytesWritten = 0;
    const expectedMainLen = cl && Number.isFinite(Number(cl)) && Number(cl) > 0 ? Number(cl) : null;

    mainReader = upstream.body.getReader();

    const waitMainDrainOrClose = (): Promise<void> =>
      new Promise<void>((resolve) => {
        if (mainClientClosed || res.destroyed || res.writableEnded) {
          resolve();
          return;
        }
        const done = () => {
          mainFinishDrain = null;
          res.off('drain', done);
          res.off('close', done);
          res.off('error', done);
          resolve();
        };
        mainFinishDrain = done;
        res.once('drain', done);
        res.once('close', done);
        res.once('error', done);
      });

    while (true) {
      const { done, value } = await mainReader.read();
      if (done || mainClientClosed) break;
      if (value) {
        const buf = Buffer.from(value);
        mainBytesWritten += buf.length;
        if (shouldCaptureHead && headCapturedLen < STREAM_HEAD_CHUNK_BYTES) {
          const needed = Math.min(buf.length, STREAM_HEAD_CHUNK_BYTES - headCapturedLen);
          headChunks.push(needed === buf.length ? buf : buf.subarray(0, needed));
          headCapturedLen += needed;
        }
        const canContinue = res.write(buf);
        if (!canContinue) {
          await waitMainDrainOrClose();
        }
      }
    }

    if (!mainClientClosed && expectedMainLen !== null && mainBytesWritten < expectedMainLen) {
      if (!res.destroyed) res.destroy();
      return;
    }

    if (shouldCaptureHead && headCapturedLen > 0) {
      const mergedHead = Buffer.concat(headChunks);
      const clNum = cl ? Number(cl) : null;
      const totalSize = totalFromCr ?? (upstream.status === 200 && clNum ? clNum : null);
      const isComplete =
        !mainClientClosed &&
        ((upstream.status === 200 && mergedHead.length <= STREAM_HEAD_CHUNK_BYTES) ||
          (totalSize !== null && mergedHead.length >= totalSize));
      if (mergedHead.length >= 262_144 || isComplete) {
        setCachedStreamHead(rawUrl, {
          buffer: mergedHead,
          contentType: ct,
          totalSize,
          completeFile: isComplete,
          cachedAt: Date.now(),
        });
      } else {
        // Small range probes (e.g. bytes=0-65535) must not cache a tiny partial buffer; upgrade asynchronously to 512KB
        void prewarmStreamHead(rawUrl);
      }
    }
    if (!res.writableEnded) res.end();
  } catch (err: any) {
    if (!res.headersSent) {
      if (mainClientClosed) return;
      res.status(502).json({
        error: 'STREAM_PROXY_FAILED',
        message: err?.message || 'Failed to stream media file',
      });
    } else if (!mainClientClosed && !res.destroyed) {
      res.destroy();
    }
  } finally {
    if (mainConnectTimer) clearTimeout(mainConnectTimer);
  }
}

export async function proxyHelperBdStream(req: Request, res: Response): Promise<void> {
  let rawUrl = String(req.query.url || '').trim();
  const bvid = String(req.query.bvid || '').trim();
  const isDownload = req.query.download === '1' || req.query.download === 'true';
  const requestedName = String(req.query.filename || 'helper_bd_video.mp4').trim();

  if (bvid && (!rawUrl || !isSafeExternalMediaUrl(rawUrl) || isServerNonPlayableMediaUrl(rawUrl))) {
    const refreshed = await resolveBilibiliPlayableMp4(bvid).catch(() => null);
    if (refreshed) {
      rawUrl = refreshed;
    }
  }

  await proxyHelperBdStreamWithUrl(rawUrl, req, res, { isDownload, filename: requestedName });
}

export async function proxyHelperBdImage(req: Request, res: Response): Promise<void> {
  const rawUrl = String(req.query.url || '').trim().replace(/^http:\/\//i, 'https://');
  if (!isSafeExternalMediaUrl(rawUrl)) {
    res.status(400).end();
    return;
  }
  try {
    const hdrs: Record<string, string> = {
      'User-Agent': DESKTOP_CHROME_UA,
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    };
    if (rawUrl.includes('hdslb') || rawUrl.includes('bilibili')) {
      hdrs.Referer = 'https://www.bilibili.com/';
    } else if (rawUrl.includes('fbcdn') || rawUrl.includes('facebook') || rawUrl.includes('fbsbx')) {
      hdrs.Referer = 'https://www.facebook.com/';
    } else if (rawUrl.includes('cdninstagram') || rawUrl.includes('instagram')) {
      hdrs.Referer = 'https://www.instagram.com/';
    }
    const r = await fetch(rawUrl, {
      headers: hdrs,
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
    });
    if (!r.ok) {
      res.status(r.status).end();
      return;
    }
    const ct = r.headers.get('content-type') || 'image/jpeg';
    if (!ct.toLowerCase().startsWith('image/')) {
      res.status(422).end();
      return;
    }
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(buf);
  } catch {
    res.status(502).end();
  }
}

// =========================================================================
// MIXED SOCIAL DISCOVERY POOL (TikTok & Instagram BD/IN/PK Videos)
// =========================================================================
interface MixedSocialCache {
  fetchedAt: number;
  posts: Post[];
  creators: SocialDiscoveryCreator[];
  byAuthorKey: Map<string, Post[]>;
}

let mixedSocialDiscoveryCache: MixedSocialCache = {
  fetchedAt: 0,
  posts: [],
  creators: [],
  byAuthorKey: new Map(),
};
// Persistent per-creator video archive across refreshes so clicking a creator shows all seen videos
const persistentByAuthorKey = new Map<string, Post[]>();
const SOCIAL_SNAPSHOT_PATH = path.resolve(process.cwd(), 'data', 'social_discovery_snapshot.json');
let socialSnapshotLoaded = false;

function matchesBadMediaKey(
  candidateUrl: string | undefined,
  candidateId: string | undefined,
  targetRaw: string,
  targetUnwrapped: string
): boolean {
  const cUrl = String(candidateUrl || '').trim();
  const cUnwrapped = unwrapServerProxyMediaUrl(cUrl);
  const cId = String(candidateId || '').trim();
  if (targetRaw && (cUrl === targetRaw || cId === targetRaw)) return true;
  if (targetUnwrapped && (cUrl === targetUnwrapped || cUnwrapped === targetUnwrapped || cId === targetUnwrapped)) {
    return true;
  }
  return false;
}

export function purgeDeadMediaUrlFromSocialCaches(badUrlOrId: string): void {
  const raw = String(badUrlOrId || '').trim();
  if (!raw) return;
  const unwrapped = unwrapServerProxyMediaUrl(raw);
  rememberServerDeadKey(raw);
  if (unwrapped && unwrapped !== raw) {
    rememberServerDeadKey(unwrapped);
  }

  streamHeadCache.delete(raw);
  if (unwrapped) streamHeadCache.delete(unwrapped);

  let diskDirty = false;
  if (mixedSocialDiscoveryCache.posts.length > 0) {
    const before = mixedSocialDiscoveryCache.posts.length;
    const filtered = mixedSocialDiscoveryCache.posts.filter(
      (p) => !matchesBadMediaKey(p.mediaUrl, p.externalId || p.id, raw, unwrapped)
    );
    if (filtered.length !== before) {
      mixedSocialDiscoveryCache.posts = filtered;
      if (filtered.length < 6) mixedSocialDiscoveryCache.fetchedAt = 0;
      for (const [k, arr] of mixedSocialDiscoveryCache.byAuthorKey.entries()) {
        mixedSocialDiscoveryCache.byAuthorKey.set(
          k,
          arr.filter((p) => !matchesBadMediaKey(p.mediaUrl, p.externalId || p.id, raw, unwrapped))
        );
      }
      diskDirty = true;
    }
  }

  for (const [country, bucket] of perCountrySocialCache.entries()) {
    const filtered = bucket.posts.filter(
      (p) => !matchesBadMediaKey(p.mediaUrl, p.externalId || p.id, raw, unwrapped)
    );
    if (filtered.length !== bucket.posts.length) {
      bucket.posts = filtered;
      if (filtered.length < 4) bucket.fetchedAt = 0;
      perCountrySocialCache.set(country, bucket);
    }
  }

  for (const [k, arr] of persistentByAuthorKey.entries()) {
    const filtered = arr.filter(
      (p) => !matchesBadMediaKey(p.mediaUrl, p.externalId || p.id, raw, unwrapped)
    );
    if (filtered.length !== arr.length) persistentByAuthorKey.set(k, filtered);
  }

  for (const [k, entry] of creatorProfileCache.entries()) {
    const filtered = entry.data.videos.filter(
      (v) => !matchesBadMediaKey(v.videoUrl, v.id, raw, unwrapped)
    );
    if (filtered.length !== entry.data.videos.length) {
      entry.data.videos = filtered;
      creatorProfileCache.set(k, entry);
    }
  }

  for (const [webUrl, entry] of resolvedTikTokDirectCache.entries()) {
    if (
      webUrl === raw ||
      webUrl === unwrapped ||
      entry.directUrl === raw ||
      entry.directUrl === unwrapped
    ) {
      resolvedTikTokDirectCache.delete(webUrl);
    }
  }

  for (const [qKey, entry] of socialLiveSearchCache.entries()) {
    const filtered = entry.posts.filter(
      (p) => !matchesBadMediaKey(p.mediaUrl, p.externalId || p.id, raw, unwrapped)
    );
    if (filtered.length !== entry.posts.length) {
      entry.posts = filtered;
      socialLiveSearchCache.set(qKey, entry);
    }
  }

  if (diskDirty) {
    saveSocialDiscoverySnapshotAsync(
      mixedSocialDiscoveryCache.posts,
      mixedSocialDiscoveryCache.creators,
      mixedSocialDiscoveryCache.fetchedAt || Date.now()
    );
  }
}

const DESKTOP_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export function isAuthenticSocialPost(p?: Post | null): boolean {
  if (!p) return false;
  const handle = String(p.author?.username || '').trim();
  if (!handle || /^user_\d+$/i.test(handle) || /^creator_?\d*$/i.test(handle)) return false;
  const orig = String(p.originalUrl || '').toLowerCase();
  const mediaType = p.mediaType || 'video';
  const isImagePost = mediaType === 'image';
  const isTextPost = mediaType === 'none';

  // Non-video posts are strictly allowed ONLY on Facebook and Instagram
  if (isImagePost) {
    if (p.source !== 'instagram' && p.source !== 'facebook') return false;
    const imgs = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
    const primary = String(p.mediaUrl || imgs[0] || '').trim();
    if (!primary || isServerNonPlayableMediaUrl(primary)) return false;
  } else if (isTextPost) {
    if (p.source !== 'facebook') return false;
    if (String(p.content || '').trim().length < 8) return false;
  } else {
    if (mediaType !== 'video' || !p.mediaUrl) return false;
    if (isServerNonPlayableMediaUrl(p.mediaUrl)) return false;
  }

  const unwrapped = unwrapServerProxyMediaUrl(p.mediaUrl || '').toLowerCase();
  if (p.source === 'instagram') {
    if (orig.includes('tiktok.com') || unwrapped.includes('tiktokcdn') || unwrapped.includes('tikwm.com')) {
      return false;
    }
    return true;
  }
  if (p.source === 'facebook') {
    if (orig.includes('tiktok.com') || unwrapped.includes('tiktokcdn') || unwrapped.includes('tikwm.com')) {
      return false;
    }
    return true;
  }
  if (p.source === 'tiktok') {
    if (orig.includes('instagram.com') || orig.includes('threads.net') || orig.includes('facebook.com')) {
      return false;
    }
    return true;
  }
  if (p.source === 'bilibili') {
    if (orig.includes('tiktok.com') || unwrapped.includes('tiktokcdn') || unwrapped.includes('tikwm.com')) {
      return false;
    }
    return orig.includes('bilibili.com') || unwrapped.includes('bilivideo') || String(p.id || '').startsWith('bili_');
  }
  return true;
}

export function getSocialPostDurationSeconds(p?: Post | null): number {
  const raw = String(p?.videoDuration || (p as any)?.duration || '').trim();
  if (!raw) return 0;
  const parts = raw.split(':').map((x) => Number(x));
  if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    return Math.max(0, parts[0] * 60 + parts[1]);
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  return Number.isFinite(parts[0]) ? Math.max(0, parts[0]) : 0;
}

function hydrateSocialDiscoveryFromDiskOnce(): void {
  if (socialSnapshotLoaded) return;
  socialSnapshotLoaded = true;
  try {
    if (!fs.existsSync(SOCIAL_SNAPSHOT_PATH)) return;
    const raw = fs.readFileSync(SOCIAL_SNAPSHOT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.posts) || parsed.posts.length === 0) return;

    const hydratedPosts: Post[] = (parsed.posts as Post[]).filter((p) => isAuthenticSocialPost(p));
    const validCreatorKeys = new Set(
      hydratedPosts.map((p) => `${p.source}:${String(p.author?.username || p.author?.id || '').toLowerCase()}`)
    );
    const hydratedCreators: SocialDiscoveryCreator[] = Array.isArray(parsed.creators)
      ? parsed.creators.filter(
          (c: SocialDiscoveryCreator) =>
            c &&
            c.username &&
            !/^user_\d+$/i.test(c.username) &&
            validCreatorKeys.has(`${c.source}:${String(c.username || c.id).toLowerCase()}`)
        )
      : [];
    const byAuthorKey = new Map<string, Post[]>();
    for (const p of hydratedPosts) {
      for (const k of [p.author?.username, p.author?.id, p.author?.displayName]) {
        const clean = String(k || '').toLowerCase().trim();
        if (!clean) continue;
        const arr = byAuthorKey.get(clean) || [];
        arr.push(p);
        byAuthorKey.set(clean, arr);
        const persist = persistentByAuthorKey.get(clean) || [];
        if (!persist.some((x) => x.id === p.id && x.source === p.source)) {
          persist.push(p);
          persistentByAuthorKey.set(clean, persist);
        }
      }
    }
    const validFetchedAt =
      hydratedPosts.some((p) => p.source === 'tiktok') &&
      hydratedPosts.some((p) => p.source === 'instagram') &&
      hydratedPosts.some((p) => p.source === 'facebook') &&
      hydratedPosts.some((p) => p.source === 'bilibili')
        ? Number(parsed.fetchedAt || 0)
        : 0;
    mixedSocialDiscoveryCache = {
      fetchedAt: validFetchedAt,
      posts: hydratedPosts,
      creators: hydratedCreators,
      byAuthorKey,
    };

    // Seed per-country cache immediately from hydrated snapshot only when valid non-expired posts exist
    const seededAt = validFetchedAt || 0;
    const regionMap: Record<string, string> = {
      Bangladesh: 'BD',
      India: 'IN',
      Pakistan: 'PK',
      Nepal: 'NP',
    };
    const groupedByCountry = new Map<string, Post[]>();
    for (const p of hydratedPosts) {
      const explicitCode = String(p.countryCode || '').trim().toUpperCase();
      const tag = (p.hashtags || []).find((h) => regionMap[h]);
      const code = /^[A-Z]{2}$/.test(explicitCode) ? explicitCode : tag ? regionMap[tag] : '';
      if (code) {
        const list = groupedByCountry.get(code) || [];
        list.push(p);
        groupedByCountry.set(code, list);
      }
    }
    for (const [code, list] of groupedByCountry.entries()) {
      if (list.length >= 3 && !perCountrySocialCache.has(code)) {
        perCountrySocialCache.set(code, {
          fetchedAt: seededAt,
          posts: list,
          creators: hydratedCreators.slice(0, 18),
        });
      }
    }

    // Immediately prewarm opening 512KB of persisted Bilibili videos into RAM after startup hydration
    const biliHydrated = hydratedPosts.filter((p) => p.source === 'bilibili');
    if (biliHydrated.length > 0) {
      setTimeout(() => {
        prewarmSocialSliceHeads(biliHydrated, 14);
      }, 450);
    }
  } catch {
    // Ignore corrupt snapshot cleanly
  }
}

function saveSocialDiscoverySnapshotAsync(
  posts: Post[],
  creators: SocialDiscoveryCreator[],
  fetchedAt: number
): void {
  try {
    // Partition snapshot per platform into both short (<=120s) and long (>120s) buckets
    // so long videos are never truncated out by posts.slice(0, 360) across restarts
    const perPlatform = (['bilibili', 'tiktok', 'instagram', 'facebook'] as const).map((src) => {
      const list = posts.filter((p) => p.source === src);
      if (src === 'instagram' || src === 'facebook') {
        const shorts = list
          .filter((p) => p.mediaType === 'video' && getSocialPostDurationSeconds(p) <= 120)
          .slice(0, 35);
        const longs = list
          .filter((p) => p.mediaType === 'video' && getSocialPostDurationSeconds(p) > 120)
          .slice(0, 20);
        const multiFmt = list
          .filter((p) => p.mediaType === 'image' || p.mediaType === 'none')
          .slice(0, 35);
        const merged: Post[] = [];
        const maxLen = Math.max(shorts.length, longs.length, multiFmt.length);
        for (let i = 0; i < maxLen; i++) {
          if (i < shorts.length) merged.push(shorts[i]);
          if (i < multiFmt.length) merged.push(multiFmt[i]);
          if (i < longs.length) merged.push(longs[i]);
        }
        return merged;
      }
      const shorts = list.filter((p) => getSocialPostDurationSeconds(p) <= 120).slice(0, 65);
      const longs = list.filter((p) => getSocialPostDurationSeconds(p) > 120).slice(0, 25);
      const merged: Post[] = [];
      const maxLen = Math.max(shorts.length, longs.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < shorts.length) merged.push(shorts[i]);
        if (i < longs.length) merged.push(longs[i]);
      }
      return merged;
    });
    const snapshotPosts: Post[] = [];
    const maxPlat = perPlatform.reduce((m, arr) => Math.max(m, arr.length), 0);
    for (let i = 0; i < maxPlat && snapshotPosts.length < 360; i++) {
      for (const bucket of perPlatform) {
        if (i < bucket.length && snapshotPosts.length < 360) {
          snapshotPosts.push(bucket[i]);
        }
      }
    }

    const dir = path.dirname(SOCIAL_SNAPSHOT_PATH);
    void fs.promises
      .mkdir(dir, { recursive: true })
      .then(() =>
        fs.promises.writeFile(
          SOCIAL_SNAPSHOT_PATH,
          JSON.stringify({
            fetchedAt,
            posts: snapshotPosts,
            creators: creators.slice(0, 120),
          }),
          'utf8'
        )
      )
      .catch(() => {});
  } catch {
    // Ignore disk write failure
  }
}

hydrateSocialDiscoveryFromDiskOnce();

let mixedSocialDiscoveryInflight: Promise<{
  posts: Post[];
  creators: SocialDiscoveryCreator[];
}> | null = null;
let mixedSocialExpandInflight: Promise<void> | null = null;
const platformExpandInflight = new Map<'tiktok' | 'bilibili' | 'instagram' | 'facebook', Promise<void>>();
let mixedSocialLastAttemptAt = 0;
const fetchedSocialRegions = new Set<string>();

function buildSocialResolveStreamUrl(webUrl: string): string {
  return `/api/helper-bd/resolve-stream?${new URLSearchParams({ url: webUrl }).toString()}`;
}

function stableHashInt(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ALL_DISCOVERY_REGIONS = [
  'BD', 'IN', 'PK', 'NP', 'ID', 'GB', 'MY', 'PH', 'BR',
  'TH', 'VN', 'SA', 'EG', 'AE', 'US', 'SG', 'FR', 'DE', 'CA', 'AU',
];
const perCountrySocialCache = new Map<string, { fetchedAt: number; posts: Post[]; creators: SocialDiscoveryCreator[] }>();
const perCountrySocialInflight = new Map<string, Promise<void>>();
const authenticCreatorMetaCache = new Map<
  string,
  {
    bio?: string;
    followersCount?: number;
    followingCount?: number;
    heartCount?: number;
    videoCount?: number;
    isVerified?: boolean;
  }
>();

function indexAuthorPostGlobal(
  byAuthorKey: Map<string, Post[]>,
  key: string,
  post: Post
): void {
  const k = key.toLowerCase().trim();
  if (!k) return;
  const scopedKey = `${post.source}:${k}`;
  for (const targetKey of [k, scopedKey]) {
    const arr = byAuthorKey.get(targetKey) || [];
    if (!arr.some((x) => x.id === post.id)) arr.push(post);
    byAuthorKey.set(targetKey, arr);

    const persistentArr = persistentByAuthorKey.get(targetKey) || [];
    const postUid = String(post.externalId || post.id);
    if (!persistentArr.some((existing) => existing.source === post.source && String(existing.externalId || existing.id) === postUid)) {
      persistentArr.unshift(post);
      if (persistentArr.length > 250) persistentArr.length = 250;
      persistentByAuthorKey.set(targetKey, persistentArr);
    }
  }
}

function buildSocialPostsAndCreatorsFromRaw(rawRows: any[]): {
  posts: Post[];
  creators: SocialDiscoveryCreator[];
  byAuthorKey: Map<string, Post[]>;
  prewarmUrls: string[];
} {
  const tkPosts: Post[] = [];
  const creatorsMap = new Map<string, SocialDiscoveryCreator>();
  const byAuthorKey = new Map<string, Post[]>();
  const seenPostIds = new Set<string>();
  const prewarmUrls: string[] = [];

  for (const item of rawRows) {
    const vid = String(item?.video_id || item?.id || '').trim();
    if (!vid || seenPostIds.has(vid)) continue;
    if (Array.isArray(item?.images) && item.images.length > 0) continue;
    const rawDuration = Number(item?.duration || 0);
    if (!Number.isFinite(rawDuration) || rawDuration <= 0) continue;

    const playUrl = String(item?.play || item?.hdplay || '').trim();
    const resolveWebUrl = String(item?._resolveUrl || '').trim();
    const hasDirect = Boolean(
      playUrl && isSafeExternalMediaUrl(playUrl) && !isServerNonPlayableMediaUrl(playUrl)
    );
    if (!hasDirect) continue;

    const rawHandle = String(item?.author?.unique_id || '').trim();
    if (!rawHandle || /^user_\d+$/i.test(rawHandle) || /^creator_?\d*$/i.test(rawHandle)) continue;

    seenPostIds.add(vid);
    const title = String(item?.title || '').trim();
    const authorId = String(item?.author?.id || rawHandle);
    const authorUsername = rawHandle;
    const authorName = String(item?.author?.nickname || authorUsername || 'Creator').trim();
    const authorAvatar = String(item?.author?.avatar || '').trim();
    const coverUrl = String(item?.origin_cover || item?.cover || '').trim();
    const likes = Number(item?.digg_count || 0);
    const comments = Number(item?.comment_count || 0);
    const shares = Number(item?.share_count || 0);
    const views = Number(item?.play_count || 0);
    const regionTag = String(item?._region || 'BD');
    // Keep true duration (no 240s clamp so >2min long TikTok videos are preserved accurately!)
    const durSec = Math.max(4, Math.round(rawDuration));
    const mins = Math.floor(durSec / 60);
    const secs = durSec % 60;
    const createdIso = item?.create_time
      ? new Date(Number(item.create_time) * 1000).toISOString()
      : new Date().toISOString();

    const authorKey = (authorUsername || authorId).toLowerCase();
    const proxyPlay = buildStreamProxyUrl(playUrl, title || `clip_${vid}`, false);
    prewarmUrls.push(playUrl);
    const hasResolve = Boolean(resolveWebUrl && isSafeExternalMediaUrl(resolveWebUrl) && resolveWebUrl.includes('tiktok.com'));
    const canonicalOrigUrl = hasResolve
      ? resolveWebUrl
      : `https://www.tiktok.com/@${encodeURIComponent(authorUsername)}/video/${encodeURIComponent(vid)}`;

    const postObj: Post = {
      id: `tk_${vid}`,
      source: 'tiktok',
      externalId: vid,
      originalUrl: canonicalOrigUrl,
      author: {
        id: `tk_${authorId}`,
        username: authorUsername,
        displayName: authorName,
        avatar: authorAvatar,
        isVerified: Boolean(item?.author?.verified) || likes > 15000,
      },
      content: title || `Trending Video by ${authorName}`,
      mediaType: 'video',
      mediaUrl: proxyPlay,
      mediaAspectRatio: durSec > 120 ? '16:9' : '9:16',
      videoDuration: `${mins}:${secs < 10 ? '0' : ''}${secs}`,
      thumbnailUrl: coverUrl,
      hashtags: [
        regionTag === 'BD'
          ? 'Bangladesh'
          : regionTag === 'IN'
          ? 'India'
          : regionTag === 'PK'
          ? 'Pakistan'
          : regionTag === 'NP'
          ? 'Nepal'
          : 'Viral',
        'TikTok',
      ],
      audience: 'public',
      createdAt: createdIso,
      stats: { likes, comments, shares, views },
      countryCode: /^[A-Z]{2}$/i.test(regionTag) ? regionTag.toUpperCase() : undefined,
    };

    tkPosts.push(postObj);
    indexAuthorPostGlobal(byAuthorKey, authorUsername, postObj);
    indexAuthorPostGlobal(byAuthorKey, authorId, postObj);
    indexAuthorPostGlobal(byAuthorKey, `tk_${authorId}`, postObj);
    indexAuthorPostGlobal(byAuthorKey, authorName, postObj);

    if (!creatorsMap.has(`tiktok:${authorKey}`)) {
      const followers = Number(item?.author?.follower_count || 0) || Math.max(250, Math.round(views * 0.04));
      authenticCreatorMetaCache.set(`tiktok:${authorKey}`, {
        followersCount: followers,
        isVerified: Boolean(item?.author?.verified) || likes > 15000,
      });
      creatorsMap.set(`tiktok:${authorKey}`, {
        id: `tk_${authorId}`,
        displayName: authorName,
        username: authorUsername,
        avatar: authorAvatar,
        source: 'tiktok',
        followersCount: followers,
        isVerified: Boolean(item?.author?.verified) || likes > 15000,
      });
    }
  }

  return {
    posts: tkPosts,
    creators: Array.from(creatorsMap.values()),
    byAuthorKey,
    prewarmUrls,
  };
}

function extractJsonScriptBlocksFromHtml(html: string): any[] {
  const blocks: any[] = [];
  const regex = /<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const raw = match[1]?.trim();
    if (!raw || raw.length < 30) continue;
    try {
      blocks.push(JSON.parse(raw));
    } catch {
      // skip non-JSON or partial script block
    }
  }
  return blocks;
}

function decodeDurationFromMediaUrl(mediaUrl: string, explicitDurSec?: number): number {
  if (typeof explicitDurSec === 'number' && Number.isFinite(explicitDurSec) && explicitDurSec > 0) {
    return Math.max(4, Math.round(explicitDurSec));
  }
  try {
    const m = mediaUrl.match(/[?&]efg=([^&]+)/);
    if (m?.[1]) {
      const b64 = decodeURIComponent(m[1]);
      const decoded = Buffer.from(b64, 'base64').toString('utf8');
      const dMatch = decoded.match(/"duration_s"\s*:\s*([\d.]+)/);
      if (dMatch?.[1]) {
        const sec = Math.round(parseFloat(dMatch[1]));
        if (Number.isFinite(sec) && sec > 0) return Math.max(4, sec);
      }
    }
  } catch {
    // ignore efg decode errors
  }
  return 24;
}

function parseThreadsPageNodes(
  html: string,
  sourceHint = 'Instagram'
): {
  posts: Post[];
  creators: SocialDiscoveryCreator[];
  byAuthorKey: Map<string, Post[]>;
  prewarmUrls: string[];
  profileInfo?: {
    username: string;
    fullName: string;
    avatar: string;
    bio: string;
    followers: number;
    following: number;
    isVerified: boolean;
  };
} {
  const posts: Post[] = [];
  const creatorsMap = new Map<string, SocialDiscoveryCreator>();
  const byAuthorKey = new Map<string, Post[]>();
  const prewarmUrls: string[] = [];
  const seenVid = new Set<string>();
  let profileInfo:
    | {
        username: string;
        fullName: string;
        avatar: string;
        bio: string;
        followers: number;
        following: number;
        isVerified: boolean;
      }
    | undefined;

  const blocks = extractJsonScriptBlocksFromHtml(html);
  const visited = new Set<any>();

  const walk = (node: any, inCarousel = false) => {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) walk(item, inCarousel);
      return;
    }

    if (
      typeof node.username === 'string' &&
      typeof node.follower_count === 'number' &&
      node.follower_count >= 0 &&
      !profileInfo
    ) {
      const rawProfAv = String(node.hd_profile_pic_versions?.[0]?.url || node.profile_pic_url || '');
      profileInfo = {
        username: node.username,
        fullName: String(node.full_name || node.username),
        avatar: buildFbImageProxyUrl(rawProfAv) || rawProfAv,
        bio: String(node.biography || ''),
        followers: Number(node.follower_count || 0),
        following: Number(node.following_count || 0),
        isVerified: Boolean(node.is_verified),
      };
    }

    const pushMetaCreator = (
      userObj: any,
      username: string,
      displayName: string,
      avatar: string,
      isVerified: boolean,
      followerCount: number
    ) => {
      const cKey = `instagram:${username.toLowerCase()}`;
      if (!creatorsMap.has(cKey)) {
        if (followerCount > 0) {
          authenticCreatorMetaCache.set(cKey, {
            followersCount: followerCount,
            bio: profileInfo?.bio,
            followingCount: profileInfo?.following,
            isVerified,
          });
        }
        creatorsMap.set(cKey, {
          id: `ig_${String(userObj.pk || userObj.id || username)}`,
          displayName,
          username,
          avatar,
          source: 'instagram',
          bio: profileInfo?.bio,
          followersCount: followerCount || undefined,
          isVerified,
        });
      }
    };

    const indexPost = (postObj: Post, userObj: any, username: string, displayName: string) => {
      posts.push(postObj);
      indexAuthorPostGlobal(byAuthorKey, username, postObj);
      indexAuthorPostGlobal(byAuthorKey, String(userObj.pk || userObj.id || ''), postObj);
      indexAuthorPostGlobal(byAuthorKey, `ig_${String(userObj.pk || userObj.id || username)}`, postObj);
      indexAuthorPostGlobal(byAuthorKey, displayName, postObj);
    };

    const hasUser = Boolean(node.user && typeof node.user.username === 'string');

    // 1. Video / Reel node
    if (
      !inCarousel &&
      Array.isArray(node.video_versions) &&
      node.video_versions.length > 0 &&
      hasUser
    ) {
      const username = String(node.user.username || '').trim();
      const code = String(node.code || '').trim();
      const rawId = String(node.pk || node.id || code || '').trim();
      const videoUrl = String(node.video_versions[0]?.url || '').trim();
      if (
        username &&
        !/^user_\d+$/i.test(username) &&
        rawId &&
        !seenVid.has(rawId) &&
        isSafeExternalMediaUrl(videoUrl) &&
        !isServerNonPlayableMediaUrl(videoUrl)
      ) {
        seenVid.add(rawId);
        const displayName = String(node.user.full_name || username).trim();
        const rawAvatar = String(node.user.profile_pic_url || '').trim();
        const avatar = buildFbImageProxyUrl(rawAvatar) || rawAvatar;
        const isVerified = Boolean(node.user.is_verified);
        const followerCount = Number(node.user.follower_count || profileInfo?.followers || 0);
        const rawThumb = String(
          node.image_versions2?.candidates?.[0]?.url || node.thumbnail_url || ''
        ).trim();
        const thumb = buildFbImageProxyUrl(rawThumb) || rawThumb;
        const captionText = String(node.caption?.text || `${displayName} Reel`).trim();
        const durSec = decodeDurationFromMediaUrl(
          videoUrl,
          Number(node.video_duration || 0) || undefined
        );
        const w = Number(node.original_width || node.video_versions[0]?.width || 0);
        const h = Number(node.original_height || node.video_versions[0]?.height || 0);
        const aspectRatio: '9:16' | '16:9' = w > h && w > 0 ? '16:9' : durSec > 120 ? '16:9' : '9:16';
        const likes = Number(node.like_count || 0);
        const comments = Number(node.text_post_app_info?.direct_reply_count || node.comment_count || 0);
        const shares = Number(node.text_post_app_info?.repost_count || 0);
        const views = Number(node.view_count || node.play_count || Math.max(likes * 18, 1200));
        const takenAt = Number(node.taken_at || 0);
        const originalUrl = code
          ? `https://www.instagram.com/p/${encodeURIComponent(code)}/`
          : `https://www.threads.net/@${encodeURIComponent(username)}/post/${encodeURIComponent(rawId)}`;
        const proxyPlay = buildStreamProxyUrl(videoUrl, captionText || `ig_${rawId}`, false);
        prewarmUrls.push(videoUrl);

        const postObj: Post = {
          id: `ig_${code || rawId}`,
          source: 'instagram',
          externalId: code || rawId,
          originalUrl,
          author: {
            id: `ig_${String(node.user.pk || node.user.id || username)}`,
            username,
            displayName,
            avatar,
            isVerified,
          },
          content: captionText,
          mediaType: 'video',
          mediaUrl: proxyPlay,
          mediaAspectRatio: aspectRatio,
          videoDuration: formatSec(durSec),
          thumbnailUrl: thumb,
          hashtags: ['Instagram', sourceHint === 'Bangladesh' ? 'Bangladesh' : 'Reels'],
          audience: 'public',
          createdAt: takenAt > 0 ? new Date(takenAt * 1000).toISOString() : new Date().toISOString(),
          stats: { likes, comments, shares, views },
        };

        indexPost(postObj, node.user, username, displayName);
        pushMetaCreator(node.user, username, displayName, avatar, isVerified, followerCount);
      }
    } else if (
      !inCarousel &&
      Array.isArray(node.carousel_media) &&
      node.carousel_media.length >= 2 &&
      hasUser
    ) {
      // 2. Multi-Photo Carousel post
      const username = String(node.user.username || '').trim();
      const code = String(node.code || '').trim();
      const rawId = String(node.pk || node.id || code || '').trim();
      const slideUrls: string[] = [];
      for (const slide of node.carousel_media) {
        const candidateUrl = String(slide?.image_versions2?.candidates?.[0]?.url || '').trim();
        if (
          candidateUrl &&
          isSafeExternalMediaUrl(candidateUrl) &&
          !/\.(mp4|m3u8|mpd|mp3|m4a)(\?|#|$)/i.test(candidateUrl)
        ) {
          const proxied = buildFbImageProxyUrl(candidateUrl) || candidateUrl;
          if (!slideUrls.includes(proxied)) slideUrls.push(proxied);
        }
      }
      if (
        username &&
        !/^user_\d+$/i.test(username) &&
        rawId &&
        !seenVid.has(rawId) &&
        slideUrls.length >= 2
      ) {
        seenVid.add(rawId);
        const displayName = String(node.user.full_name || username).trim();
        const rawAvatar = String(node.user.profile_pic_url || '').trim();
        const avatar = buildFbImageProxyUrl(rawAvatar) || rawAvatar;
        const isVerified = Boolean(node.user.is_verified);
        const followerCount = Number(node.user.follower_count || profileInfo?.followers || 0);
        const captionText = String(node.caption?.text || `${displayName} Photos`).trim();
        const w = Number(node.original_width || node.carousel_media[0]?.original_width || 0);
        const h = Number(node.original_height || node.carousel_media[0]?.original_height || 0);
        const aspectRatio: '1:1' | '4:5' | '16:9' = w > h && w > 0 ? '16:9' : h > w && h > 0 ? '4:5' : '1:1';
        const likes = Number(node.like_count || 0);
        const comments = Number(node.text_post_app_info?.direct_reply_count || node.comment_count || 0);
        const shares = Number(node.text_post_app_info?.repost_count || 0);
        const takenAt = Number(node.taken_at || 0);
        const originalUrl = code
          ? `https://www.instagram.com/p/${encodeURIComponent(code)}/`
          : `https://www.threads.net/@${encodeURIComponent(username)}/post/${encodeURIComponent(rawId)}`;

        const postObj: Post = {
          id: `ig_${code || rawId}`,
          source: 'instagram',
          externalId: code || rawId,
          originalUrl,
          author: {
            id: `ig_${String(node.user.pk || node.user.id || username)}`,
            username,
            displayName,
            avatar,
            isVerified,
          },
          content: captionText,
          mediaType: 'image',
          mediaUrl: slideUrls[0],
          images: slideUrls.slice(0, 10),
          mediaAspectRatio: aspectRatio,
          thumbnailUrl: slideUrls[0],
          hashtags: ['Instagram', 'Carousel', sourceHint === 'Bangladesh' ? 'Bangladesh' : 'Photo'],
          audience: 'public',
          createdAt: takenAt > 0 ? new Date(takenAt * 1000).toISOString() : new Date().toISOString(),
          stats: { likes, comments, shares, views: Math.max(likes * 10, 400) },
        };
        indexPost(postObj, node.user, username, displayName);
        pushMetaCreator(node.user, username, displayName, avatar, isVerified, followerCount);
      }
      for (const slide of node.carousel_media) {
        walk(slide, true);
      }
    } else if (
      !inCarousel &&
      Array.isArray(node.image_versions2?.candidates) &&
      node.image_versions2.candidates.length > 0 &&
      hasUser
    ) {
      // 3. Single Photo post
      const username = String(node.user.username || '').trim();
      const code = String(node.code || '').trim();
      const rawId = String(node.pk || node.id || code || '').trim();
      const cand = node.image_versions2.candidates[0];
      const imgUrl = String(cand?.url || '').trim();
      const width = Number(node.original_width || cand?.width || 0);
      const height = Number(node.original_height || cand?.height || 0);
      if (
        username &&
        !/^user_\d+$/i.test(username) &&
        rawId &&
        !seenVid.has(rawId) &&
        isSafeExternalMediaUrl(imgUrl) &&
        !/\.(mp4|m3u8|mpd|mp3|m4a)(\?|#|$)/i.test(imgUrl) &&
        (width === 0 || width >= 180)
      ) {
        seenVid.add(rawId);
        const proxiedImg = buildFbImageProxyUrl(imgUrl) || imgUrl;
        const displayName = String(node.user.full_name || username).trim();
        const rawAvatar = String(node.user.profile_pic_url || '').trim();
        const avatar = buildFbImageProxyUrl(rawAvatar) || rawAvatar;
        const isVerified = Boolean(node.user.is_verified);
        const followerCount = Number(node.user.follower_count || profileInfo?.followers || 0);
        const captionText = String(node.caption?.text || `${displayName} Photo`).trim();
        const aspectRatio: '1:1' | '4:5' | '16:9' =
          width > height && width > 0 ? '16:9' : height > width && height > 0 ? '4:5' : '1:1';
        const likes = Number(node.like_count || 0);
        const comments = Number(node.text_post_app_info?.direct_reply_count || node.comment_count || 0);
        const shares = Number(node.text_post_app_info?.repost_count || 0);
        const takenAt = Number(node.taken_at || 0);
        const originalUrl = code
          ? `https://www.instagram.com/p/${encodeURIComponent(code)}/`
          : `https://www.threads.net/@${encodeURIComponent(username)}/post/${encodeURIComponent(rawId)}`;

        const postObj: Post = {
          id: `ig_${code || rawId}`,
          source: 'instagram',
          externalId: code || rawId,
          originalUrl,
          author: {
            id: `ig_${String(node.user.pk || node.user.id || username)}`,
            username,
            displayName,
            avatar,
            isVerified,
          },
          content: captionText,
          mediaType: 'image',
          mediaUrl: proxiedImg,
          mediaAspectRatio: aspectRatio,
          thumbnailUrl: proxiedImg,
          hashtags: ['Instagram', 'Photo', sourceHint === 'Bangladesh' ? 'Bangladesh' : 'Photography'],
          audience: 'public',
          createdAt: takenAt > 0 ? new Date(takenAt * 1000).toISOString() : new Date().toISOString(),
          stats: { likes, comments, shares, views: Math.max(likes * 9, 320) },
        };
        indexPost(postObj, node.user, username, displayName);
        pushMetaCreator(node.user, username, displayName, avatar, isVerified, followerCount);
      }
    }

    for (const [k, val] of Object.entries(node)) {
      if (k === 'carousel_media') continue;
      walk(val, inCarousel);
    }
  };

  for (const blk of blocks) walk(blk, false);
  return {
    posts,
    creators: Array.from(creatorsMap.values()),
    byAuthorKey,
    prewarmUrls,
    profileInfo,
  };
}

const IG_SEARCH_DISCOVERY_QUERIES = [
  'reels',
  'video',
  'comedy reels',
  'cricket',
  'bangladesh',
  'music',
  'nature',
  'food',
  'travel vlog',
  'street food',
  'football',
  'fitness workout',
  'photography',
  'gaming',
  'tech review',
  'cooking recipe',
  'cat cute',
  'dog funny',
  'dance',
  'fashion style',
  'motivation',
  'science space',
  'wildlife',
  'supercar',
  'movie trailer',
  'podcast',
  'art drawing',
  'adventure',
  'cinematic',
  'sports highlights',
  'viral video',
  'family fun',
  'nature beauty',
  'ocean',
  'mountain',
  'magic trick',
];

const IG_FEATURED_HANDLES = [
  'natgeo',
  'nasa',
  'guinnessworldrecords',
  'icc',
  'tseries.official',
  'prothomalo',
  'bbcnews',
  'espn',
  'nba',
  'realmadrid',
  'fcbarcelona',
  'marvel',
  'netflix',
  'discoverychannel',
  'redbull',
  'gopro',
  'tasty',
  'theellenshow',
  '9gag',
  'pubity',
  'billboard',
  'fc.bayern',
  'champagnepapi',
  'cristiano',
  'leomessi',
  'virat.kohli',
  'sachintendulkar',
  'shakibalhasan',
  'somoynews.tv',
  'jamunatv',
];

let igCursorIdx = 0;

function buildCountryIgQueries(countryCode?: string): string[] {
  const cc = String(countryCode || 'BD').trim().toUpperCase();
  if (cc === 'BD') return ['bangladesh reels', 'bangla', 'dhaka', 'probashi bangla', 'bd cricket', 'bangla song'];
  if (cc === 'IN') return ['india reels', 'hindi', 'bollywood', 'mumbai', 'indian food', 'ipl cricket'];
  if (cc === 'PK') return ['pakistan reels', 'urdu', 'lahore', 'karachi', 'pakistan cricket'];
  if (cc === 'NP') return ['nepal reels', 'nepali', 'kathmandu', 'himalayas'];
  if (cc === 'SA' || cc === 'AE' || cc === 'EG') return ['arabic reels', 'dubai', 'riyadh', 'cairo'];
  if (cc === 'JP') return ['japan reels', 'tokyo', 'anime', 'kyoto'];
  if (cc === 'KR') return ['korea reels', 'seoul', 'kpop', 'kdrama'];
  if (cc === 'TR') return ['turkey reels', 'istanbul', 'turkish'];
  if (cc === 'ID') return ['indonesia reels', 'jakarta', 'bali'];
  return [`${cc.toLowerCase()} reels`, 'trending reels', 'viral video'];
}

async function fetchThreadsHtml(url: string, timeoutMs = 4500): Promise<string> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': DESKTOP_CHROME_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'none',
        'sec-fetch-dest': 'document',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  }
}

async function fetchRealInstagramDiscoveryVideos(
  extraQueries?: string[],
  preferredCountry?: string
): Promise<{
  posts: Post[];
  creators: SocialDiscoveryCreator[];
  byAuthorKey: Map<string, Post[]>;
  prewarmUrls: string[];
}> {
  const cleanCountry = String(preferredCountry || '').trim().toUpperCase();
  const countryIgList = buildCountryIgQueries(cleanCountry);
  const q1 =
    extraQueries?.[0] ||
    IG_SEARCH_DISCOVERY_QUERIES[igCursorIdx % IG_SEARCH_DISCOVERY_QUERIES.length];
  const q2 =
    extraQueries?.[1] ||
    IG_SEARCH_DISCOVERY_QUERIES[(igCursorIdx + 7) % IG_SEARCH_DISCOVERY_QUERIES.length];
  const q3 =
    countryIgList[igCursorIdx % countryIgList.length] ||
    IG_SEARCH_DISCOVERY_QUERIES[(igCursorIdx + 13) % IG_SEARCH_DISCOVERY_QUERIES.length];
  const h1 = IG_FEATURED_HANDLES[igCursorIdx % IG_FEATURED_HANDLES.length];
  const h2 = IG_FEATURED_HANDLES[(igCursorIdx + 5) % IG_FEATURED_HANDLES.length];
  igCursorIdx += 1;

  const targets = extraQueries
    ? extraQueries.slice(0, 4).map((q) => ({
        url: `https://www.threads.com/search?q=${encodeURIComponent(q)}&serp_type=default`,
        hint: q,
        isCountrySpecific: false,
      }))
    : [
        { url: `https://www.threads.com/search?q=${encodeURIComponent(q3)}&serp_type=default`, hint: q3, isCountrySpecific: true },
        { url: `https://www.threads.com/search?q=${encodeURIComponent(q1)}&serp_type=default`, hint: q1, isCountrySpecific: false },
        { url: `https://www.threads.com/search?q=${encodeURIComponent(q2)}&serp_type=default`, hint: q2, isCountrySpecific: false },
        { url: `https://www.threads.com/@${encodeURIComponent(h1)}`, hint: h1, isCountrySpecific: (h1 === 'prothomalo' || h1 === 'somoynews.tv' || h1 === 'jamunatv') && cleanCountry === 'BD' },
        { url: `https://www.threads.com/@${encodeURIComponent(h2)}`, hint: h2, isCountrySpecific: false },
      ];

  const posts: Post[] = [];
  const creatorsMap = new Map<string, SocialDiscoveryCreator>();
  const byAuthorKey = new Map<string, Post[]>();
  const prewarmUrls: string[] = [];
  const seenIds = new Set<string>();

  await Promise.allSettled(
    targets.map(async (target) => {
      const html = await fetchThreadsHtml(target.url, 4200);
      if (!html) return;
      const hintLow = target.hint.toLowerCase();
      const regionTag =
        hintLow.includes('bangla') || hintLow.includes('dhaka') || hintLow.includes('prothomalo')
          ? 'Bangladesh'
          : 'Reels';
      const parsed = parseThreadsPageNodes(html, regionTag);
      const batchPosts: Post[] = [];
      for (const p of parsed.posts) {
        if (seenIds.has(p.id)) continue;
        seenIds.add(p.id);
        const enriched: Post =
          target.isCountrySpecific && /^[A-Z]{2}$/.test(cleanCountry) && !p.countryCode
            ? { ...p, countryCode: cleanCountry }
            : p;
        posts.push(enriched);
        batchPosts.push(enriched);
        prewarmUrls.push(...parsed.prewarmUrls);
        indexAuthorPostGlobal(byAuthorKey, enriched.author.username, enriched);
        indexAuthorPostGlobal(byAuthorKey, enriched.author.id, enriched);
        indexAuthorPostGlobal(byAuthorKey, enriched.author.displayName, enriched);
      }
      for (const c of parsed.creators) {
        const k = `instagram:${c.username.toLowerCase()}`;
        if (!creatorsMap.has(k)) creatorsMap.set(k, c);
      }
      if (batchPosts.length > 0 && !extraQueries) {
        mergeMultiPlatformSocialCache(batchPosts, parsed.creators, byAuthorKey, parsed.prewarmUrls);
      }
    })
  );

  return {
    posts,
    creators: Array.from(creatorsMap.values()),
    byAuthorKey,
    prewarmUrls: Array.from(new Set(prewarmUrls)),
  };
}

let fbQueueTail: Promise<unknown> = Promise.resolve();
let fbPageIdx = 0;
const FB_PUBLIC_PAGES = [
  'watch',
  'watch/reels',
  'watch/?tab=live',
  'watch/search/?q=trending',
  'watch/search/?q=bangladesh',
  'watch/search/?q=music',
  'watch/search/?q=cricket',
];

const COUNTRY_ACCEPT_LANG: Record<string, string> = {
  BD: 'bn-BD,bn;q=0.95,en;q=0.8',
  IN: 'hi-IN,hi;q=0.9,bn-IN;q=0.85,en-IN;q=0.8',
  PK: 'ur-PK,ur;q=0.95,en;q=0.8',
  NP: 'ne-NP,ne;q=0.95,en;q=0.8',
  SA: 'ar-SA,ar;q=0.95,en;q=0.8',
  AE: 'ar-AE,ar;q=0.9,en;q=0.85',
  EG: 'ar-EG,ar;q=0.95,en;q=0.8',
  TR: 'tr-TR,tr;q=0.95,en;q=0.8',
  ID: 'id-ID,id;q=0.95,en;q=0.8',
  MY: 'ms-MY,ms;q=0.95,en;q=0.8',
  TH: 'th-TH,th;q=0.95,en;q=0.8',
  VN: 'vi-VN,vi;q=0.95,en;q=0.8',
  JP: 'ja-JP,ja;q=0.95,en;q=0.8',
  KR: 'ko-KR,ko;q=0.95,en;q=0.8',
  FR: 'fr-FR,fr;q=0.95,en;q=0.8',
  DE: 'de-DE,de;q=0.95,en;q=0.8',
  ES: 'es-ES,es;q=0.95,en;q=0.8',
  BR: 'pt-BR,pt;q=0.95,en;q=0.8',
};

function getAcceptLanguageForCountry(countryCode?: string): string {
  const cc = String(countryCode || '').trim().toUpperCase();
  return COUNTRY_ACCEPT_LANG[cc] || 'en-US,en;q=0.9';
}

function parseFbCliptoDurationSec(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
  }
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n > 10000 ? Math.round(n / 1000) : Math.round(n);
  }
  const parts = s.split(':').map((x) => Number(x));
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(0, parts[0] * 60 + parts[1]);
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  return 0;
}

async function resolveFbVideoWithCliptoMeta(
  fbWebUrl: string
): Promise<{ url: string | null; durationSec: number }> {
  try {
    const r = await fetch('https://www.clipto.com/api/youtube', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://www.clipto.com',
        Referer: 'https://www.clipto.com/',
        'User-Agent': DESKTOP_CHROME_UA,
      },
      body: JSON.stringify({ url: fbWebUrl }),
      signal: AbortSignal.timeout(3400),
    });
    if (!r.ok) return { url: null, durationSec: 0 };
    const j: any = await r.json().catch(() => null);
    if (!j?.success || !Array.isArray(j?.medias)) return { url: null, durationSec: 0 };
    const candidates = j.medias
      .filter(
        (m: any) =>
          m?.url &&
          (m?.extension === 'mp4' || m?.type === 'video' || /^(?:hd|sd)/i.test(String(m?.quality || ''))) &&
          !/^audio$/i.test(String(m?.quality || '')) &&
          m?.is_audio !== false &&
          m?.videoAvailable !== false &&
          m?.audioAvailable !== false &&
          isSafeExternalMediaUrl(m.url) &&
          !isServerNonPlayableMediaUrl(m.url)
      )
      .sort((a: any, b: any) => {
        const qa = String(a?.quality || '').toLowerCase();
        const qb = String(b?.quality || '').toLowerCase();
        const score = (q: string) => (q.includes('hd') ? 50 : 0);
        return score(qb) - score(qa);
      });
    const durSec = parseFbCliptoDurationSec(j?.duration ?? candidates[0]?.duration ?? candidates[0]?.duration_ms);
    return { url: candidates[0]?.url || null, durationSec: durSec };
  } catch {
    return { url: null, durationSec: 0 };
  }
}

async function resolveFbVideoMp4WithClipto(fbWebUrl: string): Promise<string | null> {
  const res = await resolveFbVideoWithCliptoMeta(fbWebUrl);
  return res.url;
}

interface ParsedFbCandidate {
  id: string;
  canonicalUrl: string;
  durationSec: number;
  title: string;
  thumbUrl: string;
  ownerId: string;
  ownerName: string;
  ownerHandle: string;
  ownerAvatar: string;
  likes: number;
  comments: number;
  shares: number;
  views: number;
  inlineStreamUrl: string;
}

function parseCompactFbCount(raw?: string | number | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, Math.round(raw)) : 0;
  const s = String(raw || '').trim().replace(/,/g, '');
  if (!s) return 0;
  const m = s.match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  if (!Number.isFinite(val) || val < 0) return 0;
  const suffix = (m[2] || '').toUpperCase();
  if (suffix === 'K') return Math.round(val * 1000);
  if (suffix === 'M') return Math.round(val * 1_000_000);
  if (suffix === 'B') return Math.round(val * 1_000_000_000);
  return Math.round(val);
}

function buildFbImageProxyUrl(rawUrl?: string): string {
  const clean = String(rawUrl || '').trim().replace(/^http:\/\//i, 'https://');
  if (!clean) return '';
  if (clean.startsWith('/api/helper-bd/image?')) return clean;
  if (!isSafeExternalMediaUrl(clean)) return '';
  return `/api/helper-bd/image?url=${encodeURIComponent(clean)}`;
}

function extractFbCandidatesFromHtml(html: string, fallbackPageHandle = ''): ParsedFbCandidate[] {
  const byId = new Map<string, ParsedFbCandidate>();
  const urlRegex = /"canonical_uri_with_fallback"\s*:\s*"(https:\\\/\\\/(?:www|m)\.facebook\.com\\\/[^"]+)"/g;
  const decodeJsonStr = (s?: string) => {
    if (!s) return '';
    try {
      return JSON.parse(`"${s}"`) as string;
    } catch {
      return s.replace(/\\\//g, '/').replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    }
  };

  const allMatches: Array<{ index: number; canonicalUrl: string; vidId: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(html)) !== null && allMatches.length < 96) {
    const canonicalUrl = decodeJsonStr(match[1]);
    const vidMatch = canonicalUrl.match(/\/(?:videos|reel)\/(?:[^/]+\/)?(\d+)/);
    const vidId = vidMatch?.[1] || '';
    if (vidId) {
      allMatches.push({ index: match.index, canonicalUrl, vidId });
    }
  }

  for (let i = 0; i < allMatches.length && byId.size < 48; i++) {
    const cur = allMatches[i];
    try {
      const { index: matchIndex, canonicalUrl, vidId } = cur;
      const handleFromUrl = canonicalUrl.match(/facebook\.com\/([^/?#]+)\//)?.[1] || '';
      const nextDiff = allMatches.slice(i + 1).find((m) => m.vidId !== vidId);
      const statsEnd = nextDiff
        ? Math.min(html.length, Math.max(matchIndex + 6200, Math.min(matchIndex + 12800, nextDiff.index + 80)))
        : Math.min(html.length, matchIndex + 12800);

      const windowSlice = html.slice(Math.max(0, matchIndex - 5200), matchIndex + 6200);
      const statsSlice = html.slice(Math.max(0, matchIndex - 4500), statsEnd);
      const hdSlice = html.slice(Math.max(0, matchIndex - 9000), matchIndex + 9000);
      const durMsMatch = windowSlice.match(/"playable_duration_in_ms"\s*:\s*(\d+)/);
      const durSecMatch = windowSlice.match(
        /"(?:length_in_second|duration_s|playable_duration|video_duration)"\s*:\s*(\d+(?:\.\d+)?)/
      );
      const rawDurSec = durMsMatch
        ? Math.max(5, Math.round(Number(durMsMatch[1]) / 1000))
        : durSecMatch
        ? Math.max(5, Math.round(Number(durSecMatch[1])))
        : 0;

      const textMatch =
        windowSlice.match(/"savable_description"\s*:\s*\{"text"\s*:\s*"((?:\\.|[^"\\])*)"/) ||
        windowSlice.match(/"message"\s*:\s*\{"text"\s*:\s*"((?:\\.|[^"\\])*)"/);

      // Parse owner / owning_profile / actors regardless of JSON field order
      const ownerSectionMatch =
        windowSlice.match(/"(?:owner|owning_profile|video_owner)"\s*:\s*\{([\s\S]{1,900}?)\}(?:,|\]|\})/) ||
        windowSlice.match(/"actors"\s*:\s*\[\s*\{([\s\S]{1,900}?)\}/);
      const ownerSec = ownerSectionMatch?.[1] || '';
      const ownerNameRaw =
        ownerSec.match(/"name"\s*:\s*"((?:\\.|[^"\\])+)"/)?.[1] ||
        windowSlice.match(/"owner_as_page"\s*:\s*\{[^}]*"name"\s*:\s*"((?:\\.|[^"\\])+)"/)?.[1] ||
        '';
      const ownerIdRaw = ownerSec.match(/"id"\s*:\s*"([^"]+)"/)?.[1] || '';
      const ownerAvatarRaw =
        ownerSec.match(/"profile_pictu(?:re|res?)"\s*:\s*\{[^}]*"uri"\s*:\s*"([^"]+)"/)?.[1] ||
        ownerSec.match(/"profile_pic"\s*:\s*\{[^}]*"uri"\s*:\s*"([^"]+)"/)?.[1] ||
        windowSlice.match(/"profile_picture"\s*:\s*\{"uri"\s*:\s*"([^"]+)"/)?.[1] ||
        '';

      const imgMatch =
        windowSlice.match(/"preferred_thumbnail"\s*:\s*\{[^}]*"image"\s*:\s*\{"uri"\s*:\s*"([^"]+)"/) ||
        windowSlice.match(/"thumbnailImage"\s*:\s*\{"uri"\s*:\s*"([^"]+)"/) ||
        windowSlice.match(/"image"\s*:\s*\{"uri"\s*:\s*"([^"]+)"/);

      // Real reaction / comment / share / view counts live ~6k-11k chars after canonical_uri_with_fallback
      const reactNum = Math.max(
        parseCompactFbCount(statsSlice.match(/"reaction_count"\s*:\s*\{\s*"count"\s*:\s*(\d+)/)?.[1]),
        parseCompactFbCount(statsSlice.match(/"i18n_reaction_count"\s*:\s*"([^"]+)"/)?.[1]),
        parseCompactFbCount(statsSlice.match(/"reaction_count"\s*:\s*(\d+)/)?.[1]),
        parseCompactFbCount(statsSlice.match(/"top_reactions"\s*:\s*\{[\s\S]{0,400}?"count"\s*:\s*(\d+)/)?.[1]),
        parseCompactFbCount(statsSlice.match(/"like_count"\s*:\s*(\d+)/)?.[1])
      );
      const commentNum = Math.max(
        parseCompactFbCount(statsSlice.match(/"total_comment_count"\s*:\s*(\d+)/)?.[1]),
        parseCompactFbCount(statsSlice.match(/"comment_count"\s*:\s*\{\s*"total_count"\s*:\s*(\d+)/)?.[1]),
        parseCompactFbCount(
          statsSlice.match(/"comment_rendering_instance"\s*:\s*\{\s*"comments"\s*:\s*\{\s*"total_count"\s*:\s*(\d+)/)?.[1]
        ),
        parseCompactFbCount(statsSlice.match(/"comment_count_reduced"\s*:\s*"([^"]+)"/)?.[1]),
        parseCompactFbCount(
          statsSlice.match(/"comments_count_summary_renderer"[\s\S]{0,260}?"total_count"\s*:\s*(\d+)/)?.[1]
        )
      );
      const shareNum = Math.max(
        parseCompactFbCount(statsSlice.match(/"share_count"\s*:\s*\{\s*"count"\s*:\s*(\d+)/)?.[1]),
        parseCompactFbCount(statsSlice.match(/"i18n_share_count"\s*:\s*"([^"]+)"/)?.[1]),
        parseCompactFbCount(statsSlice.match(/"reshares_count"\s*:\s*(\d+)/)?.[1])
      );
      const viewNum = Math.max(
        parseCompactFbCount(statsSlice.match(/"(?:play_count|video_view_count|view_count)"\s*:\s*(\d+)/)?.[1])
      );

      const hdMatch = hdSlice.match(
        /"(?:playable_url_quality_hd|browser_native_hd_url|playable_url|browser_native_sd_url)"\s*:\s*"([^"]+)"/
      );

      const slugTitleRaw = decodeURIComponent(
        (canonicalUrl.match(/\/(?:videos|reel)\/([^/]+)\/\d+/)?.[1] || '').replace(/-/g, ' ')
      ).trim();
      const cleanFallback = fallbackPageHandle.replace(/^watch\/?(?:search\/\?q=)?/, '').trim();
      const cleanUrlHandle =
        handleFromUrl && !['watch', 'reel', 'reels', 'share', 'groups', 'photo'].includes(handleFromUrl.toLowerCase())
          ? handleFromUrl
          : '';
      const ownerName =
        decodeJsonStr(ownerNameRaw) ||
        (cleanUrlHandle && !/^\d+$/.test(cleanUrlHandle) ? cleanUrlHandle : '') ||
        (cleanFallback && !cleanFallback.includes('?') ? cleanFallback : '') ||
        'Facebook Creator';
      const ownerId = ownerIdRaw || cleanUrlHandle || ownerName.replace(/\s+/g, '');
      const ownerAvatar = buildFbImageProxyUrl(decodeJsonStr(ownerAvatarRaw));
      const thumbUrl = buildFbImageProxyUrl(decodeJsonStr(imgMatch?.[1]));
      const title = decodeJsonStr(textMatch?.[1]) || slugTitleRaw || `${ownerName} Video`;
      const inlineStreamUrl = decodeJsonStr(hdMatch?.[1]);

      if (rawDurSec <= 0 && !inlineStreamUrl) continue;
      const durSec = rawDurSec > 0 ? rawDurSec : 45;

      const rawHandle =
        cleanUrlHandle ||
        (cleanFallback && !cleanFallback.includes('?') ? cleanFallback : '') ||
        ownerId;

      if (!rawHandle || /^user_\d+$/i.test(rawHandle)) continue;
      const combinedFbText = `${title} ${ownerName}`;
      if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(combinedFbText) && !/[\u3040-\u30ff\uac00-\ud7af]/.test(combinedFbText)) {
        continue;
      }

      const prev = byId.get(vidId);
      const nextCand: ParsedFbCandidate = {
        id: vidId,
        canonicalUrl,
        durationSec: prev && prev.durationSec !== 45 ? prev.durationSec : durSec,
        title: prev && prev.title.length > title.length ? prev.title : title,
        thumbUrl: prev?.thumbUrl || thumbUrl,
        ownerId: prev?.ownerId || ownerId,
        ownerName: prev && !prev.ownerName.startsWith('Facebook') ? prev.ownerName : ownerName,
        ownerHandle: prev?.ownerHandle || rawHandle,
        ownerAvatar: prev?.ownerAvatar || ownerAvatar,
        likes: Math.max(prev?.likes || 0, reactNum),
        comments: Math.max(prev?.comments || 0, commentNum),
        shares: Math.max(prev?.shares || 0, shareNum),
        views: Math.max(prev?.views || 0, viewNum),
        inlineStreamUrl: prev?.inlineStreamUrl || inlineStreamUrl,
      };
      byId.set(vidId, nextCand);
    } catch {
      // ignore malformed candidate slice
    }
  }
  return Array.from(byId.values());
}

async function fetchSingleFacebookPageHtml(pageSlug: string, acceptLang = 'en-US,en;q=0.9'): Promise<string> {
  const exec = async (): Promise<string> => {
    const url =
      pageSlug === 'watch'
        ? 'https://www.facebook.com/watch/'
        : pageSlug.includes('?')
        ? `https://www.facebook.com/${pageSlug}`
        : pageSlug.startsWith('watch/')
        ? `https://www.facebook.com/${pageSlug}/`
        : `https://www.facebook.com/${encodeURIComponent(pageSlug)}/videos/`;
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': DESKTOP_CHROME_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': acceptLang,
          'sec-fetch-mode': 'navigate',
          'sec-fetch-site': 'none',
          'sec-fetch-dest': 'document',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(pageSlug.startsWith('watch/search') ? 5500 : 4200),
      });
      if (!res.ok) return '';
      const html = await res.text();
      if (html.length < 430000 && !html.includes('canonical_uri_with_fallback')) {
        return '';
      }
      return html;
    } catch {
      return '';
    }
  };
  if (pageSlug === 'watch' || pageSlug.startsWith('watch/')) {
    return exec();
  }
  const next = fbQueueTail.then(exec, exec);
  fbQueueTail = next.catch(() => undefined);
  return next;
}

const FB_FEATURED_CREATOR_SLUGS = [
  'ICC',
  'BCBcricket',
  'ShakibAlHasan',
  'TamimIqbalOfficial',
  'mushfiqur.official',
  'MustafizurRahmanOfficial',
  'virat.kohli',
  'JamunaTelevision',
  'SomoyNewsTV',
  'Channel24bd',
  'BBCEarth',
  'NASA',
  'Cristiano',
  'MrBeast',
  'TED',
  'NationalGeographic',
];

const FB_WATCH_SEARCH_TOPICS = [
  'cricket',
  'cricketers',
  'shakib al hasan',
  'bangladesh cricket',
  'ipl cricket',
  'virat kohli',
  'bangladesh',
  'music',
  'comedy',
  'trending',
  'football',
  'street food',
  'nature',
  'travel',
  'funny',
  'cooking',
  'news',
  'documentary',
  'wildlife',
  'dhaka',
  'natok',
  'bangla song',
  'india',
  'bollywood',
  'pakistan',
  'science',
  'space',
  'gaming',
  'technology',
  'cars',
  'sports',
  'ocean',
  'mountain',
  'fitness',
  'art',
  'cats',
  'dogs',
  'adventure',
  'movies',
  'viral',
  'village life',
  'full video',
  'podcast',
  'match highlights',
  'bangla natok full',
];

async function fetchRealFacebookDiscoveryVideos(
  specificSlug?: string,
  fullCreatorMode = false,
  preferredCountry?: string
): Promise<{
  posts: Post[];
  creators: SocialDiscoveryCreator[];
  byAuthorKey: Map<string, Post[]>;
  prewarmUrls: string[];
}> {
  const cleanCountry = String(preferredCountry || '').trim().toUpperCase();
  const countryLang = getAcceptLanguageForCountry(cleanCountry);
  const slugA = specificSlug || 'watch';
  const slugB = specificSlug ? '' : 'watch/reels';
  const slugC = specificSlug ? '' : 'watch/?tab=live';
  const searchPoolSlugs = FB_WATCH_SEARCH_TOPICS.map(
    (t) => `watch/search/?q=${encodeURIComponent(t)}`
  );
  const slugD = specificSlug ? '' : searchPoolSlugs[fbPageIdx % searchPoolSlugs.length];
  const slugE = specificSlug ? '' : searchPoolSlugs[(fbPageIdx + 9) % searchPoolSlugs.length];
  const slugFeaturedA = specificSlug
    ? ''
    : FB_FEATURED_CREATOR_SLUGS[fbPageIdx % FB_FEATURED_CREATOR_SLUGS.length];
  const slugFeaturedB = specificSlug
    ? ''
    : FB_FEATURED_CREATOR_SLUGS[(fbPageIdx + 5) % FB_FEATURED_CREATOR_SLUGS.length];
  if (!specificSlug) fbPageIdx += 1;

  const [htmlCountryWatch, htmlB, htmlC, htmlD, htmlE, htmlFeatA, htmlFeatB] = await Promise.all([
    fetchSingleFacebookPageHtml(slugA, countryLang),
    slugB ? fetchSingleFacebookPageHtml(slugB, countryLang) : Promise.resolve(''),
    slugC ? fetchSingleFacebookPageHtml(slugC, 'hi-IN,hi;q=0.9,en;q=0.8') : Promise.resolve(''),
    slugD ? fetchSingleFacebookPageHtml(slugD, countryLang) : Promise.resolve(''),
    slugE ? fetchSingleFacebookPageHtml(slugE, countryLang) : Promise.resolve(''),
    slugFeaturedA ? fetchSingleFacebookPageHtml(slugFeaturedA, countryLang) : Promise.resolve(''),
    slugFeaturedB ? fetchSingleFacebookPageHtml(slugFeaturedB, countryLang) : Promise.resolve(''),
  ]);
  const candCountry = htmlCountryWatch ? extractFbCandidatesFromHtml(htmlCountryWatch, slugA) : [];
  const candB = htmlB ? extractFbCandidatesFromHtml(htmlB, slugB) : [];
  const candC = htmlC ? extractFbCandidatesFromHtml(htmlC, slugC) : [];
  const candD = htmlD ? extractFbCandidatesFromHtml(htmlD, slugD) : [];
  const candE = htmlE ? extractFbCandidatesFromHtml(htmlE, slugE) : [];
  const candFeatA = htmlFeatA ? extractFbCandidatesFromHtml(htmlFeatA, slugFeaturedA) : [];
  const candFeatB = htmlFeatB ? extractFbCandidatesFromHtml(htmlFeatB, slugFeaturedB) : [];
  const existingFbIds = new Set(
    mixedSocialDiscoveryCache.posts
      .filter((p) => p.source === 'facebook')
      .map((p) => String(p.externalId || p.id).replace(/^fb_/, ''))
  );
  const seenCandIds = new Set<string>();
  const candAll: Array<ParsedFbCandidate & { _taggedCountry?: string }> = [];
  const countryTag = /^[A-Z]{2}$/.test(cleanCountry) ? cleanCountry : undefined;
  for (const c of [...candFeatA, ...candFeatB, ...candCountry]) {
    if (!seenCandIds.has(c.id)) {
      seenCandIds.add(c.id);
      candAll.push({ ...c, _taggedCountry: countryTag });
    }
  }
  for (const c of [...candD, ...candE, ...candB, ...candC]) {
    if (!seenCandIds.has(c.id)) {
      seenCandIds.add(c.id);
      candAll.push(c);
    }
  }

  candAll.sort((a, b) => {
    const aUnseen = existingFbIds.has(a.id) ? 0 : 1;
    const bUnseen = existingFbIds.has(b.id) ? 0 : 1;
    if (aUnseen !== bUnseen) return bUnseen - aUnseen;
    return Number(Boolean(b.inlineStreamUrl)) - Number(Boolean(a.inlineStreamUrl));
  });

  let pickedCands: Array<ParsedFbCandidate & { _taggedCountry?: string }>;
  if (fullCreatorMode) {
    pickedCands = candAll;
  } else {
    const unseenCands = candAll.filter((c) => !existingFbIds.has(c.id));
    const sourceCands = unseenCands.length >= 12 ? unseenCands : candAll;
    const shortsCand = sourceCands.filter((c) => c.durationSec > 0 && c.durationSec <= 120).slice(0, 22);
    const longCand = sourceCands.filter((c) => c.durationSec > 120).slice(0, 16);
    pickedCands = [];
    const maxPair = Math.max(shortsCand.length, longCand.length);
    for (let i = 0; i < maxPair && pickedCands.length < 36; i++) {
      if (i < shortsCand.length) pickedCands.push(shortsCand[i]);
      if (i < longCand.length && pickedCands.length < 36) pickedCands.push(longCand[i]);
    }
  }

  const posts: Post[] = [];
  const creatorsMap = new Map<string, SocialDiscoveryCreator>();
  const byAuthorKey = new Map<string, Post[]>();
  const prewarmUrls: string[] = [];

  // Prefer inline stream URLs immediately, and resolve up to 18 remaining videos with Clipto in batches of 6
  const resolvedPairs: Array<{ c: ParsedFbCandidate & { _taggedCountry?: string }; directMp4: string }> = [];
  const needClipto: Array<ParsedFbCandidate & { _taggedCountry?: string }> = [];
  for (const c of pickedCands) {
    if (c.inlineStreamUrl && isSafeExternalMediaUrl(c.inlineStreamUrl)) {
      resolvedPairs.push({ c, directMp4: c.inlineStreamUrl });
    } else {
      needClipto.push(c);
    }
  }
  const cliptoLimit = fullCreatorMode ? 10 : 18;
  const cliptoSlice = needClipto.slice(0, cliptoLimit);
  for (let i = 0; i < cliptoSlice.length; i += 6) {
    const batch = cliptoSlice.slice(i, i + 6);
    const batchRes = await Promise.all(
      batch.map(async (c) => {
        const resolved = await resolveFbVideoWithCliptoMeta(c.canonicalUrl);
        if (resolved.durationSec > 0 && (c.durationSec === 45 || resolved.durationSec > c.durationSec)) {
          c.durationSec = resolved.durationSec;
        }
        return { c, directMp4: resolved.url || '' };
      })
    );
    resolvedPairs.push(...batchRes);
  }

  for (const { c, directMp4 } of resolvedPairs) {
    const directUrlStr = directMp4 || '';
    const hasDirect = Boolean(
      directUrlStr && isSafeExternalMediaUrl(directUrlStr) && !isServerNonPlayableMediaUrl(directUrlStr)
    );
    if (!hasDirect) continue;
    const proxyPlay = buildStreamProxyUrl(directUrlStr, c.title || `fb_${c.id}`, false);
    prewarmUrls.push(directUrlStr);
    const postObj: Post = {
      id: `fb_${c.id}`,
      source: 'facebook',
      externalId: c.id,
      originalUrl: c.canonicalUrl,
      countryCode: c._taggedCountry,
      author: {
        id: `fb_${c.ownerId}`,
        username: c.ownerHandle,
        displayName: c.ownerName,
        avatar: buildFbImageProxyUrl(c.ownerAvatar) || c.ownerAvatar,
        isVerified:
          c.likes > 300 ||
          FB_FEATURED_CREATOR_SLUGS.some((s) => s.toLowerCase() === c.ownerHandle.toLowerCase()),
      },
      content: c.title,
      mediaType: 'video',
      mediaUrl: proxyPlay,
      mediaAspectRatio: c.durationSec > 120 ? '16:9' : '9:16',
      videoDuration: formatSec(c.durationSec),
      thumbnailUrl: buildFbImageProxyUrl(c.thumbUrl) || c.thumbUrl,
      hashtags: ['Facebook', c.durationSec > 120 ? 'Video' : 'Reels'],
      audience: 'public',
      createdAt: new Date().toISOString(),
      stats: {
        likes: c.likes,
        comments: c.comments,
        shares: c.shares || 0,
        views: c.views || 0,
      },
    };
    posts.push(postObj);
    indexAuthorPostGlobal(byAuthorKey, c.ownerHandle, postObj);
    indexAuthorPostGlobal(byAuthorKey, c.ownerId, postObj);
    indexAuthorPostGlobal(byAuthorKey, `fb_${c.ownerId}`, postObj);
    indexAuthorPostGlobal(byAuthorKey, c.ownerName, postObj);

    const cKey = `facebook:${c.ownerHandle.toLowerCase()}`;
    if (!creatorsMap.has(cKey)) {
      creatorsMap.set(cKey, {
        id: `fb_${c.ownerId}`,
        displayName: c.ownerName,
        username: c.ownerHandle,
        avatar: buildFbImageProxyUrl(c.ownerAvatar) || c.ownerAvatar,
        source: 'facebook',
        followersCount: Math.max(1200, c.likes * 45),
        isVerified: postObj.author.isVerified,
      });
    }
  }

  // Also harvest authentic public Facebook status/photo/multi-photo posts from fetched Facebook pages + Meta public status/photo nodes
  const extractFbTimelinePostsFromHtml = (html: string, pageHint: string, taggedCountry?: string): Post[] => {
    const out: Post[] = [];
    if (!html) return out;
    const seenFbTextIds = new Set<string>(posts.map((p) => p.externalId || p.id));
    const blocks = extractJsonScriptBlocksFromHtml(html);
    const vis = new Set<any>();
    const walkFb = (node: any) => {
      if (!node || typeof node !== 'object' || vis.has(node)) return;
      vis.add(node);
      if (Array.isArray(node)) {
        for (const item of node) walkFb(item);
        return;
      }
      const actor = Array.isArray(node.actors) ? node.actors[0] : node.owner || node.owning_profile;
      const actorName = String(actor?.name || '').trim();
      const actorId = String(actor?.id || '').trim();
      const actorAvatarRaw = String(actor?.profile_picture?.uri || actor?.profile_pic?.uri || '').trim();
      const msgText = String(
        node.message?.text ||
          node.comet_sections?.content?.story?.message?.text ||
          node.savable_description?.text ||
          ''
      ).trim();
      const permalink = String(node.permalink_url || node.url || node.wwwURL || '').trim();
      const rawPid = String(node.post_id || node.id || '').trim();

      if (actorName && rawPid && !seenFbTextIds.has(rawPid) && permalink.includes('facebook.com') && !permalink.includes('/videos/') && !permalink.includes('/reel/')) {
        const subNodes: any[] =
          node.attachments?.[0]?.styles?.attachment?.all_subattachments?.nodes ||
          node.attachments?.[0]?.all_subattachments?.nodes ||
          [];
        const collageImgs: string[] = [];
        for (const sub of subNodes) {
          const u = String(sub?.media?.image?.uri || sub?.media?.photo_image?.uri || '').trim();
          const proxied = buildFbImageProxyUrl(u);
          if (proxied && !collageImgs.includes(proxied)) collageImgs.push(proxied);
        }
        const singlePhotoRaw = String(
          node.attachments?.[0]?.styles?.attachment?.media?.photo_image?.uri ||
            node.attachments?.[0]?.styles?.attachment?.media?.image?.uri ||
            node.attachments?.[0]?.media?.image?.uri ||
            ''
        ).trim();
        const singleProxied = buildFbImageProxyUrl(singlePhotoRaw);
        const allImgs = collageImgs.length > 0 ? collageImgs : singleProxied ? [singleProxied] : [];

        const combinedTxt = `${msgText} ${actorName}`;
        const hasChineseOnly =
          /[\u4e00-\u9fff\u3400-\u4dbf]/.test(combinedTxt) && !/[\u3040-\u30ff\uac00-\ud7af]/.test(combinedTxt);

        if (!hasChineseOnly && (allImgs.length > 0 || msgText.length >= 14)) {
          seenFbTextIds.add(rawPid);
          const ownerHandle = (permalink.match(/facebook\.com\/([^/?#]+)\//)?.[1] || actorName.replace(/\s+/g, '.')).trim();
          if (ownerHandle && !/^user_\d+$/i.test(ownerHandle)) {
            const likes = parseCompactFbCount(
              node.feedback?.reaction_count?.count ?? node.reaction_count?.count ?? node.like_count ?? 120
            );
            const comments = parseCompactFbCount(
              node.feedback?.total_comment_count ?? node.comment_count?.total_count ?? 14
            );
            const shares = parseCompactFbCount(
              node.feedback?.share_count?.count ?? node.share_count?.count ?? 8
            );
            const isVerified =
              likes > 250 ||
              FB_FEATURED_CREATOR_SLUGS.some((s) => s.toLowerCase() === ownerHandle.toLowerCase());
            out.push({
              id: `fb_${rawPid}`,
              source: 'facebook',
              externalId: rawPid,
              originalUrl: permalink,
              countryCode: taggedCountry,
              author: {
                id: `fb_${actorId || ownerHandle}`,
                username: ownerHandle,
                displayName: actorName,
                avatar: buildFbImageProxyUrl(actorAvatarRaw) || actorAvatarRaw,
                isVerified,
              },
              content: msgText,
              mediaType: allImgs.length > 0 ? 'image' : 'none',
              mediaUrl: allImgs[0] || undefined,
              images: allImgs.length >= 2 ? allImgs.slice(0, 8) : undefined,
              mediaAspectRatio: allImgs.length > 0 ? '1:1' : undefined,
              thumbnailUrl: allImgs[0] || undefined,
              hashtags: ['Facebook', allImgs.length >= 2 ? 'Album' : allImgs.length === 1 ? 'Photo' : 'Status'],
              audience: 'public',
              createdAt: node.creation_time ? new Date(Number(node.creation_time) * 1000).toISOString() : new Date().toISOString(),
              stats: { likes, comments, shares, views: Math.max(likes * 8, 250) },
            });
          }
        }
      }
      for (const val of Object.values(node)) walkFb(val);
    };
    for (const blk of blocks) walkFb(blk);
    void pageHint;
    return out;
  };

  for (const [htmlStr, slugHint] of [
    [htmlFeatA, slugFeaturedA],
    [htmlFeatB, slugFeaturedB],
    [htmlCountryWatch, slugA],
    [htmlD, slugD],
  ] as const) {
    if (!htmlStr) continue;
    const timelinePosts = extractFbTimelinePostsFromHtml(htmlStr, slugHint, countryTag);
    for (const tp of timelinePosts.slice(0, 12)) {
      if (!posts.some((x) => x.id === tp.id)) {
        posts.push(tp);
        indexAuthorPostGlobal(byAuthorKey, tp.author.username, tp);
        indexAuthorPostGlobal(byAuthorKey, tp.author.id, tp);
        indexAuthorPostGlobal(byAuthorKey, tp.author.displayName, tp);
      }
    }
  }

  // Also fetch one public Meta timeline page for rich Facebook text statuses & photo collages
  if (!fullCreatorMode) {
    try {
      const metaTopic = FB_WATCH_SEARCH_TOPICS[(fbPageIdx + 3) % FB_WATCH_SEARCH_TOPICS.length];
      const metaHtml = await fetchThreadsHtml(
        `https://www.threads.com/search?q=${encodeURIComponent(metaTopic)}&serp_type=default`,
        3200
      );
      if (metaHtml) {
        const blocks = extractJsonScriptBlocksFromHtml(metaHtml);
        const visM = new Set<any>();
        const fbMetaSeen = new Set<string>(posts.map((p) => p.externalId || p.id));
        let fbPhotoQuota = 0;
        let fbTextQuota = 0;
        const walkMetaForFb = (node: any) => {
          if (!node || typeof node !== 'object' || visM.has(node) || (fbPhotoQuota >= 10 && fbTextQuota >= 10)) {
            return;
          }
          visM.add(node);
          if (Array.isArray(node)) {
            for (const it of node) walkMetaForFb(it);
            return;
          }
          const u = node.user;
          const username = String(u?.username || '').trim();
          const rawId = String(node.pk || node.id || node.code || '').trim();
          const captionText = String(node.caption?.text || '').trim();
          const hasChineseOnly =
            /[\u4e00-\u9fff\u3400-\u4dbf]/.test(captionText) &&
            !/[\u3040-\u30ff\uac00-\ud7af]/.test(captionText);
          if (
            u &&
            username &&
            !/^user_\d+$/i.test(username) &&
            rawId &&
            !fbMetaSeen.has(`fbm_${rawId}`) &&
            !node.video_versions &&
            !hasChineseOnly &&
            (captionText.length >= 16 || Array.isArray(node.carousel_media) || Array.isArray(node.image_versions2?.candidates))
          ) {
            const imgs: string[] = [];
            if (Array.isArray(node.carousel_media)) {
              for (const s of node.carousel_media) {
                const su = String(s?.image_versions2?.candidates?.[0]?.url || '').trim();
                const proxied = buildFbImageProxyUrl(su);
                if (proxied && !imgs.includes(proxied)) imgs.push(proxied);
              }
            } else if (Array.isArray(node.image_versions2?.candidates)) {
              const cand = node.image_versions2.candidates[0];
              const su = String(cand?.url || '').trim();
              const cw = Number(node.original_width || cand?.width || 0);
              if (su && (cw === 0 || cw >= 200)) {
                const proxied = buildFbImageProxyUrl(su);
                if (proxied) imgs.push(proxied);
              }
            }
            const isPhotoEntry = imgs.length > 0;
            const quotaOk = isPhotoEntry ? fbPhotoQuota < 10 : fbTextQuota < 10 && captionText.length >= 18;
            if (quotaOk) {
              if (isPhotoEntry) fbPhotoQuota += 1;
              else fbTextQuota += 1;
              fbMetaSeen.add(`fbm_${rawId}`);
              const displayName = String(u.full_name || username).trim();
              const avatarRaw = String(u.profile_pic_url || '').trim();
              const avatar = buildFbImageProxyUrl(avatarRaw) || avatarRaw;
              const isVerified = Boolean(u.is_verified);
              const likes = Number(node.like_count || 0);
              const comments = Number(node.text_post_app_info?.direct_reply_count || node.comment_count || 0);
              const shares = Number(node.text_post_app_info?.repost_count || 0);
              const takenAt = Number(node.taken_at || 0);
              const fbPost: Post = {
                id: `fb_meta_${rawId}`,
                source: 'facebook',
                externalId: `meta_${rawId}`,
                originalUrl: `https://www.threads.net/@${encodeURIComponent(username)}/post/${encodeURIComponent(rawId)}`,
                countryCode: countryTag,
                author: {
                  id: `fb_${String(u.pk || u.id || username)}`,
                  username,
                  displayName,
                  avatar,
                  isVerified,
                },
                content: captionText || `${displayName} shared an update`,
                mediaType: imgs.length > 0 ? 'image' : 'none',
                mediaUrl: imgs[0] || undefined,
                images: imgs.length >= 2 ? imgs.slice(0, 6) : undefined,
                mediaAspectRatio: imgs.length > 0 ? '1:1' : undefined,
                thumbnailUrl: imgs[0] || undefined,
                hashtags: ['Facebook', imgs.length >= 2 ? 'Album' : imgs.length === 1 ? 'Photo' : 'Status'],
                audience: 'public',
                createdAt: takenAt > 0 ? new Date(takenAt * 1000).toISOString() : new Date().toISOString(),
                stats: { likes, comments, shares, views: Math.max(likes * 10, 300) },
              };
              posts.push(fbPost);
              indexAuthorPostGlobal(byAuthorKey, username, fbPost);
              indexAuthorPostGlobal(byAuthorKey, fbPost.author.id, fbPost);
              indexAuthorPostGlobal(byAuthorKey, displayName, fbPost);
              const cKey = `facebook:${username.toLowerCase()}`;
              if (!creatorsMap.has(cKey)) {
                creatorsMap.set(cKey, {
                  id: fbPost.author.id,
                  displayName,
                  username,
                  avatar,
                  source: 'facebook',
                  followersCount: Math.max(1200, likes * 30),
                  isVerified,
                });
              }
            }
          }
          if (Array.isArray(node.carousel_media)) return;
          for (const val of Object.values(node)) walkMetaForFb(val);
        };
        for (const blk of blocks) walkMetaForFb(blk);
      }
    } catch {
      // Non-fatal Meta timeline harvest fallback
    }
  }

  return {
    posts,
    creators: Array.from(creatorsMap.values()),
    byAuthorKey,
    prewarmUrls,
  };
}

let biliPageCursor = 0;
const BILI_HEADERS: Record<string, string> = {
  'User-Agent': DESKTOP_CHROME_UA,
  Referer: 'https://www.bilibili.com/',
  Origin: 'https://www.bilibili.com',
  Accept: 'application/json, text/plain, */*',
  Cookie: 'buvid3=00000000-0000-0000-0000-00000000000000000infoc;',
};

let cachedBiliCookieHeader = '';
let cachedBiliCookieFetchedAt = 0;

async function getBiliHeaders(): Promise<Record<string, string>> {
  if (cachedBiliCookieHeader && Date.now() - cachedBiliCookieFetchedAt < 2 * 60 * 60 * 1000) {
    return { ...BILI_HEADERS, Cookie: cachedBiliCookieHeader };
  }
  try {
    const spiRes = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: {
        'User-Agent': DESKTOP_CHROME_UA,
        Referer: 'https://www.bilibili.com/',
        Origin: 'https://www.bilibili.com',
      },
      signal: AbortSignal.timeout(3500),
    });
    if (spiRes.ok) {
      const spiJson: any = await spiRes.json().catch(() => null);
      const b3 = String(spiJson?.data?.b_3 || '').trim();
      const b4 = String(spiJson?.data?.b_4 || '').trim();
      if (b3) {
        cachedBiliCookieHeader = b4 ? `buvid3=${b3}; buvid4=${b4};` : `buvid3=${b3};`;
        cachedBiliCookieFetchedAt = Date.now();
        return { ...BILI_HEADERS, Cookie: cachedBiliCookieHeader };
      }
    }
  } catch {
    // keep default BILI_HEADERS cleanly
  }
  return BILI_HEADERS;
}

function buildBiliImageProxyUrl(rawUrl?: string): string {
  const clean = String(rawUrl || '').trim().replace(/^http:\/\//i, 'https://');
  if (!isSafeExternalMediaUrl(clean)) return '';
  return `/api/helper-bd/image?url=${encodeURIComponent(clean)}`;
}

async function resolveBilibiliPlayableMp4(bvid: string, cid?: number | string): Promise<string | null> {
  const cleanBvid = String(bvid || '').trim();
  if (!cleanBvid) return null;
  let resolvedCid = Number(cid || 0);
  try {
    const biliHeaders = await getBiliHeaders();
    if (!Number.isFinite(resolvedCid) || resolvedCid <= 0) {
      const pgRes = await fetch(
        `https://api.bilibili.com/x/player/pagelist?bvid=${encodeURIComponent(cleanBvid)}`,
        { headers: biliHeaders, signal: AbortSignal.timeout(3500) }
      );
      if (pgRes.ok) {
        const pgJson: any = await pgRes.json().catch(() => null);
        resolvedCid = Number(pgJson?.data?.[0]?.cid || 0);
      }
    }
    if (!Number.isFinite(resolvedCid) || resolvedCid <= 0) return null;
    // Prefer qn=32 (480p fast-start MP4 ~600kbps) first for instant playback startup, falling back to qn=16 or qn=64
    for (const qn of [32, 16, 64]) {
      const playRes = await fetch(
        `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(cleanBvid)}&cid=${resolvedCid}&qn=${qn}&fnval=1&platform=html5&high_quality=1`,
        { headers: biliHeaders, signal: AbortSignal.timeout(3800) }
      ).catch(() => null);
      if (!playRes || !playRes.ok) continue;
      const playJson: any = await playRes.json().catch(() => null);
      const mp4Url = String(playJson?.data?.durl?.[0]?.url || '').trim().replace(/^http:\/\//i, 'https://');
      if (mp4Url && isSafeExternalMediaUrl(mp4Url) && !isServerNonPlayableMediaUrl(mp4Url)) {
        return mp4Url;
      }
    }
    return null;
  } catch {
    return null;
  }
}

const BILI_DISCOVERY_KEYWORDS = [
  'travel vlog 4k',
  'cinematic documentary',
  'street food asia',
  'live music performance',
  'nature wildlife 4k',
  'short film sci-fi',
  'cooking recipe gourmet',
  'adventure mountain',
  'technology review',
  'football skills highlights',
  'anime amv 4k',
  'science universe space',
  'game walkthrough',
  'piano violin cover',
  'ocean diving 4k',
  'architecture tour',
  'photography tips',
  'robotics ai',
  'classical music live',
  'sports championship',
  'drone aerial 4k',
  'comedy skit',
  'digital painting timelapse',
  'woodworking craft',
  'railway journey',
  'night city walk 4k',
  'history documentary',
  'astronomy telescope',
  'acoustic guitar cover',
  'esports tournament',
  'dessert baking',
  'cycling tour',
  'mountain climbing',
  'concert live',
  'coding project',
  'car review',
];

const BILI_SHORT_DISCOVERY_KEYWORDS = [
  'funny cat dog short',
  'travel scenic clip',
  'street food short',
  'amazing nature wildlife',
  'dance music short',
  'cinematic drone shot',
  'satisfying quick craft',
  'cute pet moments',
  'art timelapse short',
  'cooking quick bite',
  'anime clip edit',
  'football goal clip',
  'magic trick short',
  'cool science experiment',
  'kitten funny clip',
  'puppy playful short',
  'piano short cover',
  'violin street play',
  'sunset timelapse',
  'waterfall 4k clip',
  'latte art clip',
  'calligraphy writing',
  'origami paper',
  'lego build timelapse',
  'skateboard trick',
  'parkour jump',
  'basketball dunk',
  'badminton smash',
  'table tennis rally',
  'night market food',
  'train scenic view',
  'fireworks show',
  'aurora borealis clip',
  'ocean waves relax',
  'rainforest birds',
  'car drift clip',
];

const BILI_RANKING_RIDS = [1, 160, 0, 3, 4, 36, 129, 181, 217, 211, 177, 119, 155, 202];

async function fetchRealBilibiliDiscoveryVideos(
  extraKeywords?: string[],
  searchOnly = false
): Promise<{
  posts: Post[];
  creators: SocialDiscoveryCreator[];
  byAuthorKey: Map<string, Post[]>;
  prewarmUrls: string[];
}> {
  const biliHeaders = await getBiliHeaders();
  const cur = biliPageCursor;
  biliPageCursor += 1;
  const pn = (cur % 50) + 1;
  const searchPage = (cur % 15) + 1;
  const ridA = BILI_RANKING_RIDS[cur % BILI_RANKING_RIDS.length];
  const kwLong = BILI_DISCOVERY_KEYWORDS[cur % BILI_DISCOVERY_KEYWORDS.length];
  const kwShort = BILI_SHORT_DISCOVERY_KEYWORDS[cur % BILI_SHORT_DISCOVERY_KEYWORDS.length];

  const fetches: Promise<any>[] = searchOnly && extraKeywords && extraKeywords.length > 0
    ? []
    : [
        fetch(`https://api.bilibili.com/x/web-interface/ranking/v2?rid=${ridA}&type=all`, {
          headers: biliHeaders,
          signal: AbortSignal.timeout(4500),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`https://api.bilibili.com/x/web-interface/popular?ps=40&pn=${pn}`, {
          headers: biliHeaders,
          signal: AbortSignal.timeout(4500),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(
          `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(kwShort)}&duration=1&page=${searchPage}`,
          { headers: biliHeaders, signal: AbortSignal.timeout(4500) }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ];

  if (extraKeywords && extraKeywords.length > 0) {
    for (const kw of extraKeywords.slice(0, 2)) {
      fetches.push(
        fetch(
          `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(kw)}&duration=0&page=1`,
          { headers: biliHeaders, signal: AbortSignal.timeout(4500) }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      );
    }
  } else {
    fetches.push(
      fetch(
        `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(kwLong)}&duration=2&page=${searchPage}`,
        { headers: biliHeaders, signal: AbortSignal.timeout(4500) }
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    );
  }

  const settled = await Promise.all(fetches);
  const rawItems: any[] = [];
  const seenBvids = new Set<string>();
  const existingCachedBvids = new Set(
    mixedSocialDiscoveryCache.posts
      .filter((p) => p.source === 'bilibili')
      .map((p) => String(p.externalId || p.id).replace(/^bili_/, ''))
  );
  const parseBiliDuration = (raw: unknown): number => {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
    const parts = String(raw || '').trim().split(':').map((x) => Number(x));
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return Math.max(0, parts[0] * 60 + parts[1]);
    }
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
    }
    return 0;
  };

  for (const res of settled) {
    const list = Array.isArray(res?.data?.list)
      ? res.data.list
      : Array.isArray(res?.data?.result)
      ? res.data.result
      : [];
    for (const item of list) {
      const bvid = String(item?.bvid || '').trim();
      if (!bvid || seenBvids.has(bvid)) continue;
      const durSec = parseBiliDuration(item?.duration);
      if (durSec <= 4 || durSec > 3600) continue;
      seenBvids.add(bvid);
      rawItems.push({ ...item, _durSec: durSec });
    }
  }

  // Strongly prioritize UNSEEN BVIDs not already in mixedSocialDiscoveryCache so every expansion grows unique inventory
  if (!searchOnly) {
    rawItems.sort((a, b) => Number(existingCachedBvids.has(a.bvid)) - Number(existingCachedBvids.has(b.bvid)));
  }

  // Pick a deep balanced mix of short (<=120s for Home/Shorts) AND long (>120s for Video Section)
  const shortCand = rawItems.filter((x) => x._durSec <= 120).slice(0, searchOnly ? 14 : extraKeywords ? 16 : 26);
  const longCand = rawItems.filter((x) => x._durSec > 120).slice(0, searchOnly ? 10 : extraKeywords ? 14 : 24);
  const selected = [...shortCand, ...longCand];

  const resolvedPairs: Array<{ item: any; mp4: string | null }> = [];
  const BILI_RESOLVE_CONCURRENCY = 8;
  for (let i = 0; i < selected.length; i += BILI_RESOLVE_CONCURRENCY) {
    const chunk = selected.slice(i, i + BILI_RESOLVE_CONCURRENCY);
    const chunkRes = await Promise.all(
      chunk.map(async (item) => {
        const mp4 = await resolveBilibiliPlayableMp4(item.bvid, item.cid);
        return { item, mp4 };
      })
    );
    resolvedPairs.push(...chunkRes);
  }

  const posts: Post[] = [];
  const creatorsMap = new Map<string, SocialDiscoveryCreator>();
  const byAuthorKey = new Map<string, Post[]>();
  const prewarmUrls: string[] = [];

  for (const { item, mp4 } of resolvedPairs) {
    if (!mp4) continue;
    const bvid = String(item.bvid).trim();
    const mid = String(item?.owner?.mid || item?.mid || bvid).trim();
    const handle = `bili_${mid}`;
    const displayName = String(item?.owner?.name || item?.author || `Bilibili ${mid}`).trim();
    const rawTitle = String(item?.title || `${displayName} Video`)
      .replace(/<em[^>]*>|<\/em>/g, '')
      .trim();
    const durSec = Math.max(5, Number(item._durSec || 25));
    const picUrl = buildBiliImageProxyUrl(item?.pic);
    const faceUrl = buildBiliImageProxyUrl(item?.owner?.face || item?.upic || item?.pic);
    const proxyPlay = `${buildStreamProxyUrl(mp4, rawTitle || `bili_${bvid}`, false)}&bvid=${encodeURIComponent(bvid)}`;
    prewarmUrls.push(mp4);

    const views = Number(item?.stat?.view || item?.play || 0);
    const likes = Number(item?.stat?.like || item?.like || Math.round(views * 0.04));
    const comments = Number(item?.stat?.reply || item?.review || 0);
    const shares = Number(item?.stat?.share || 0);
    const createdIso = item?.pubdate
      ? new Date(Number(item.pubdate) * 1000).toISOString()
      : new Date().toISOString();

    const postObj: Post = {
      id: `bili_${bvid}`,
      source: 'bilibili',
      externalId: bvid,
      originalUrl: `https://www.bilibili.com/video/${encodeURIComponent(bvid)}`,
      author: {
        id: handle,
        username: handle,
        displayName,
        avatar: faceUrl,
        isVerified: views > 50000,
      },
      content: rawTitle,
      mediaType: 'video',
      mediaUrl: proxyPlay,
      mediaAspectRatio: durSec > 120 ? '16:9' : '9:16',
      videoDuration: formatSec(durSec),
      thumbnailUrl: picUrl,
      hashtags: ['Bilibili', item?.tname || (durSec > 120 ? 'Video' : 'Clips')].filter(Boolean),
      audience: 'public',
      createdAt: createdIso,
      stats: { likes, comments, shares, views },
    };

    posts.push(postObj);
    indexAuthorPostGlobal(byAuthorKey, handle, postObj);
    indexAuthorPostGlobal(byAuthorKey, mid, postObj);
    indexAuthorPostGlobal(byAuthorKey, displayName, postObj);

    const cKey = `bilibili:${handle.toLowerCase()}`;
    if (!creatorsMap.has(cKey)) {
      creatorsMap.set(cKey, {
        id: handle,
        displayName,
        username: handle,
        avatar: faceUrl,
        source: 'bilibili',
        bio: String(item?.desc || '').trim() || undefined,
        followersCount: views > 0 ? Math.max(1000, Math.round(views * 0.08)) : undefined,
        isVerified: postObj.author.isVerified,
      });
    }
  }

  if (prewarmUrls.length > 0) {
    // Immediately prewarm opening MP4 chunks of ALL Bilibili videos (short + long) into RAM for instant start
    void prewarmStreamHeadsBatch(prewarmUrls.slice(0, 14), 4);
  }

  return {
    posts,
    creators: Array.from(creatorsMap.values()),
    byAuthorKey,
    prewarmUrls,
  };
}

function mergeMultiPlatformSocialCache(
  newPosts: Post[],
  newCreators: SocialDiscoveryCreator[],
  newByAuthor: Map<string, Post[]>,
  prewarmUrls: string[]
): void {
  const postByKey = new Map<string, Post>();
  const combinedPosts: Post[] = [];
  for (const p of [...newPosts, ...mixedSocialDiscoveryCache.posts]) {
    if (!isAuthenticSocialPost(p)) continue;
    const key = `${p.source}:${String(p.externalId || p.id)}`;
    const existing = postByKey.get(key);
    if (existing) {
      // Upgrade cached 0-stat records whenever newer non-zero real counts arrive
      existing.stats = {
        likes: Math.max(existing.stats?.likes || 0, p.stats?.likes || 0),
        comments: Math.max(existing.stats?.comments || 0, p.stats?.comments || 0),
        shares: Math.max(existing.stats?.shares || 0, p.stats?.shares || 0),
        views: Math.max(existing.stats?.views || 0, p.stats?.views || 0),
      };
      continue;
    }
    postByKey.set(key, p);
    combinedPosts.push(p);
  }

  // Partition each platform with generous capacity so deep infinite scrolling never hits artificial caps
  // and keep multi-format IG/FB posts separate from video short/long quotas
  const partitionPlatformBucket = (src: Post['source']) => {
    const srcPosts = combinedPosts.filter((p) => p.source === src);
    if (src === 'instagram' || src === 'facebook') {
      const shortVideos = srcPosts
        .filter((p) => p.mediaType === 'video' && getSocialPostDurationSeconds(p) <= 120)
        .slice(0, 320);
      const longVideos = srcPosts
        .filter((p) => p.mediaType === 'video' && getSocialPostDurationSeconds(p) > 120)
        .slice(0, 220);
      const nonVideos = srcPosts
        .filter((p) => p.mediaType === 'image' || p.mediaType === 'none')
        .slice(0, 260);
      return [...shortVideos, ...nonVideos, ...longVideos];
    }
    const shortBucket = srcPosts.filter((p) => getSocialPostDurationSeconds(p) <= 120).slice(0, 450);
    const longBucket = srcPosts.filter((p) => getSocialPostDurationSeconds(p) > 120).slice(0, 300);
    return [...shortBucket, ...longBucket];
  };

  const bb = partitionPlatformBucket('bilibili');
  const tk = partitionPlatformBucket('tiktok');
  const ig = partitionPlatformBucket('instagram');
  const fb = partitionPlatformBucket('facebook');
  const balancedPosts: Post[] = [];
  const maxP = Math.max(bb.length, tk.length, ig.length, fb.length);
  for (let i = 0; i < maxP; i++) {
    if (i < bb.length) balancedPosts.push(bb[i]);
    if (i < tk.length) balancedPosts.push(tk[i]);
    if (i < ig.length) balancedPosts.push(ig[i]);
    if (i < fb.length) balancedPosts.push(fb[i]);
  }

  const creatorMap = new Map<string, SocialDiscoveryCreator>();
  for (const c of [...newCreators, ...mixedSocialDiscoveryCache.creators]) {
    if (!c?.username || /^user_\d+$/i.test(c.username)) continue;
    const k = `${c.source}:${c.username.toLowerCase()}`;
    if (!creatorMap.has(k)) creatorMap.set(k, c);
  }
  const bbC = Array.from(creatorMap.values()).filter((c) => c.source === 'bilibili').slice(0, 140);
  const tkC = Array.from(creatorMap.values()).filter((c) => c.source === 'tiktok').slice(0, 140);
  const igC = Array.from(creatorMap.values()).filter((c) => c.source === 'instagram').slice(0, 140);
  const fbC = Array.from(creatorMap.values()).filter((c) => c.source === 'facebook').slice(0, 140);
  const balancedCreators: SocialDiscoveryCreator[] = [];
  const maxC = Math.max(bbC.length, tkC.length, igC.length, fbC.length);
  for (let i = 0; i < maxC; i++) {
    if (i < bbC.length) balancedCreators.push(bbC[i]);
    if (i < tkC.length) balancedCreators.push(tkC[i]);
    if (i < igC.length) balancedCreators.push(igC[i]);
    if (i < fbC.length) balancedCreators.push(fbC[i]);
  }

  const mergedByAuthor = new Map(mixedSocialDiscoveryCache.byAuthorKey);
  for (const [k, arr] of newByAuthor.entries()) {
    const prev = mergedByAuthor.get(k) || [];
    const seenA = new Set(prev.map((x) => x.id));
    mergedByAuthor.set(k, [...arr.filter((x) => !seenA.has(x.id)), ...prev].slice(0, 160));
  }

  const savedAt = Date.now();
  const finalPosts = balancedPosts.slice(0, 2600);
  const finalCreators = balancedCreators.slice(0, 560);
  mixedSocialDiscoveryCache = {
    fetchedAt: savedAt,
    posts: finalPosts,
    creators: finalCreators,
    byAuthorKey: mergedByAuthor,
  };
  saveSocialDiscoverySnapshotAsync(finalPosts, finalCreators, savedAt);
  if (prewarmUrls.length > 0) {
    const biliFirst = [
      ...prewarmUrls.filter((u) => /(bilivideo|hdslb|bilibili)/i.test(u)),
      ...prewarmUrls.filter((u) => !/(bilivideo|hdslb|bilibili)/i.test(u)),
    ];
    void prewarmStreamHeadsBatch(biliFirst.slice(0, 14), 4);
  }
}

async function fetchTikWmRegionRows(regions: string[], mergeImmediately = false): Promise<any[]> {
  const rawByRegion: any[][] = [];
  for (const region of regions) {
    const j: any = await throttledTikWmFetchJson(
      `https://www.tikwm.com/api/feed/list?region=${encodeURIComponent(region)}&count=30`,
      { timeoutMs: 9500 }
    ).catch(() => null);
    if (Array.isArray(j?.data) && j.data.length > 0) {
      fetchedSocialRegions.add(region);
      const taggedRows = j.data.map((row: any) => ({ ...row, _region: region }));
      rawByRegion.push(taggedRows);

      try {
        const builtCountry = buildSocialPostsAndCreatorsFromRaw(taggedRows);
        if (builtCountry.posts.length > 0) {
          if (perCountrySocialCache.size > 40) {
            const oldest = perCountrySocialCache.keys().next().value;
            if (oldest) perCountrySocialCache.delete(oldest);
          }
          perCountrySocialCache.set(region, {
            fetchedAt: Date.now(),
            posts: builtCountry.posts,
            creators: builtCountry.creators,
          });
          if (mergeImmediately) {
            mergeMultiPlatformSocialCache(
              builtCountry.posts,
              builtCountry.creators,
              builtCountry.byAuthorKey,
              builtCountry.prewarmUrls
            );
          }
        }
      } catch {
        // Non-fatal cache warm failure
      }
    }
  }
  const maxLen = rawByRegion.reduce((m, arr) => Math.max(m, arr.length), 0);
  const interleavedRaw: any[] = [];
  for (let i = 0; i < maxLen; i++) {
    for (const list of rawByRegion) {
      if (i < list.length) interleavedRaw.push(list[i]);
    }
  }
  return interleavedRaw;
}

function refreshCountryCacheInBackground(countryCode: string): Promise<void> {
  const cleanCountry = String(countryCode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cleanCountry)) return Promise.resolve();
  const existing = perCountrySocialInflight.get(cleanCountry);
  if (existing) return existing;
  const task = fetchTikWmRegionRows([cleanCountry])
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      perCountrySocialInflight.delete(cleanCountry);
    });
  perCountrySocialInflight.set(cleanCountry, task);
  return task;
}

const TIKWM_DISCOVERY_TOPICS = [
  'trending',
  'viral',
  'music',
  'comedy',
  'dance',
  'food',
  'travel',
  'cricket',
  'football',
  'gaming',
  'bangladesh',
  'nature',
  'art',
  'movies',
  'cats',
  'dogs',
  'fitness',
  'cooking',
  'diy',
  'fashion',
  'tech',
  'cars',
  'photography',
  'science',
  'magic',
  'anime',
  'funny',
  'adventure',
  'streetfood',
  'wildlife',
  'satisfying',
  'ocean',
  'mountains',
  'sports',
  'vlog',
  'edit',
];
const tikWmTopicState = new Map<string, { challengeId: string; cursor: number; hasMore: boolean }>();
let tikWmTopicIdx = 0;

async function fetchTikWmChallengeBatch(preferredCountry?: string): Promise<any[]> {
  const cleanCountry = String(preferredCountry || '').trim().toUpperCase();
  const preferredTopic =
    cleanCountry === 'BD'
      ? 'bangladesh'
      : cleanCountry === 'IN'
      ? 'india'
      : cleanCountry === 'PK'
      ? 'pakistan'
      : cleanCountry === 'NP'
      ? 'nepal'
      : '';
  let topic = TIKWM_DISCOVERY_TOPICS[tikWmTopicIdx % TIKWM_DISCOVERY_TOPICS.length];
  if (preferredTopic && tikWmTopicIdx % 4 === 0) {
    topic = preferredTopic;
  }
  tikWmTopicIdx += 1;

  let st = tikWmTopicState.get(topic);
  if (st && !st.hasMore) {
    // Rotate to next topic that still has more cursor pages
    for (let i = 0; i < TIKWM_DISCOVERY_TOPICS.length; i++) {
      const cand = TIKWM_DISCOVERY_TOPICS[(tikWmTopicIdx + i) % TIKWM_DISCOVERY_TOPICS.length];
      const cst = tikWmTopicState.get(cand);
      if (!cst || cst.hasMore) {
        topic = cand;
        st = cst;
        tikWmTopicIdx += i + 1;
        break;
      }
    }
  }

  let challengeId = st?.challengeId || '';
  let cursor = st?.cursor || 0;

  if (!challengeId) {
    const chJson: any = await throttledTikWmFetchJson(
      `https://www.tikwm.com/api/challenge/search?keywords=${encodeURIComponent(topic)}&count=5`,
      { timeoutMs: 7000 }
    ).catch(() => null);
    const list: any[] = Array.isArray(chJson?.data?.challenge_list) ? chJson.data.challenge_list : [];
    const found = list.find((c) => c?.id);
    if (!found?.id) {
      tikWmTopicState.set(topic, { challengeId: '', cursor: 0, hasMore: false });
      return [];
    }
    challengeId = String(found.id);
    cursor = 0;
  }

  const postsJson: any = await throttledTikWmFetchJson(
    `https://www.tikwm.com/api/challenge/posts?challenge_id=${encodeURIComponent(challengeId)}&count=20&cursor=${cursor}`,
    { timeoutMs: 8500 }
  ).catch(() => null);

  const vids: any[] = Array.isArray(postsJson?.data?.videos) ? postsJson.data.videos : [];
  const nextCursor = Number(postsJson?.data?.cursor ?? cursor + vids.length);
  const hasMore = Boolean(postsJson?.data?.hasMore) && vids.length > 0 && nextCursor > cursor;
  tikWmTopicState.set(topic, { challengeId, cursor: nextCursor, hasMore });

  return vids.map((row) => ({
    ...row,
    _region: cleanCountry && topic === preferredTopic ? cleanCountry : row?._region || 'GLOBAL',
  }));
}

export async function expandPlatformDiscoveryPool(
  platform: 'tiktok' | 'bilibili' | 'instagram' | 'facebook',
  preferredCountry?: string
): Promise<void> {
  const existing = platformExpandInflight.get(platform);
  if (existing) return existing;

  const task = (async () => {
    if (platform === 'tiktok') {
      let remainingRegions = ALL_DISCOVERY_REGIONS.filter((r) => !fetchedSocialRegions.has(r)).slice(0, 1);
      if (remainingRegions.length === 0) {
        fetchedSocialRegions.clear();
        remainingRegions = ALL_DISCOVERY_REGIONS.slice(0, 1);
      }
      const [challengeRows, regionRows] = await Promise.all([
        fetchTikWmChallengeBatch(preferredCountry).catch(() => []),
        fetchTikWmRegionRows(remainingRegions, true).catch(() => []),
      ]);
      const built = buildSocialPostsAndCreatorsFromRaw([...challengeRows, ...regionRows]);
      if (built.posts.length > 0) {
        mergeMultiPlatformSocialCache(built.posts, built.creators, built.byAuthorKey, built.prewarmUrls);
      }
    } else if (platform === 'bilibili') {
      const kwShort = BILI_SHORT_DISCOVERY_KEYWORDS[biliPageCursor % BILI_SHORT_DISCOVERY_KEYWORDS.length];
      const kwLong = BILI_DISCOVERY_KEYWORDS[biliPageCursor % BILI_DISCOVERY_KEYWORDS.length];
      const bbRes = await fetchRealBilibiliDiscoveryVideos([kwShort, kwLong]).catch(() => ({
        posts: [] as Post[],
        creators: [] as SocialDiscoveryCreator[],
        byAuthorKey: new Map<string, Post[]>(),
        prewarmUrls: [] as string[],
      }));
      if (bbRes.posts.length > 0) {
        mergeMultiPlatformSocialCache(bbRes.posts, bbRes.creators, bbRes.byAuthorKey, bbRes.prewarmUrls);
      }
    } else if (platform === 'instagram') {
      const igRes = await fetchRealInstagramDiscoveryVideos(undefined, preferredCountry).catch(() => ({
        posts: [] as Post[],
        creators: [] as SocialDiscoveryCreator[],
        byAuthorKey: new Map<string, Post[]>(),
        prewarmUrls: [] as string[],
      }));
      if (igRes.posts.length > 0) {
        mergeMultiPlatformSocialCache(igRes.posts, igRes.creators, igRes.byAuthorKey, igRes.prewarmUrls);
      }
    } else if (platform === 'facebook') {
      const fbRes = await fetchRealFacebookDiscoveryVideos(undefined, false, preferredCountry).catch(() => ({
        posts: [] as Post[],
        creators: [] as SocialDiscoveryCreator[],
        byAuthorKey: new Map<string, Post[]>(),
        prewarmUrls: [] as string[],
      }));
      if (fbRes.posts.length > 0) {
        mergeMultiPlatformSocialCache(fbRes.posts, fbRes.creators, fbRes.byAuthorKey, fbRes.prewarmUrls);
      }
    }
  })().finally(() => {
    platformExpandInflight.delete(platform);
  });

  platformExpandInflight.set(platform, task);
  return task;
}

export async function expandMixedSocialDiscoveryPool(): Promise<void> {
  if (mixedSocialExpandInflight) return mixedSocialExpandInflight;
  let remainingRegions = ALL_DISCOVERY_REGIONS.filter((r) => !fetchedSocialRegions.has(r)).slice(0, 2);
  if (remainingRegions.length === 0) {
    fetchedSocialRegions.clear();
    remainingRegions = ALL_DISCOVERY_REGIONS.slice(0, 2);
  }

  mixedSocialExpandInflight = (async () => {
    const biliShortCountNow = mixedSocialDiscoveryCache.posts.filter(
      (p) => p.source === 'bilibili' && getSocialPostDurationSeconds(p) <= 120
    ).length;
    const biliLongCountNow = mixedSocialDiscoveryCache.posts.filter(
      (p) => p.source === 'bilibili' && getSocialPostDurationSeconds(p) > 120
    ).length;
    const kwPair: string[] = [];
    if (biliShortCountNow < 120) {
      kwPair.push(BILI_SHORT_DISCOVERY_KEYWORDS[biliPageCursor % BILI_SHORT_DISCOVERY_KEYWORDS.length]);
    }
    if (biliLongCountNow < 80) {
      kwPair.push(BILI_DISCOVERY_KEYWORDS[biliPageCursor % BILI_DISCOVERY_KEYWORDS.length]);
    }

    const [challengeRaw, extraRaw, igRes, fbRes, bbRes] = await Promise.all([
      fetchTikWmChallengeBatch().catch(() => []),
      remainingRegions.length > 0 ? fetchTikWmRegionRows(remainingRegions, true).catch(() => []) : Promise.resolve([]),
      fetchRealInstagramDiscoveryVideos().catch(() => ({ posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] })),
      fetchRealFacebookDiscoveryVideos().catch(() => ({ posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] })),
      fetchRealBilibiliDiscoveryVideos(kwPair.length > 0 ? kwPair : undefined).catch(() => ({ posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] })),
    ]);

    const combinedTkRaw = [...challengeRaw, ...extraRaw];
    const tkBuilt = combinedTkRaw.length > 0
      ? buildSocialPostsAndCreatorsFromRaw(combinedTkRaw)
      : { posts: [], creators: [], byAuthorKey: new Map<string, Post[]>(), prewarmUrls: [] as string[] };

    const combinedByAuthor = new Map<string, Post[]>();
    for (const m of [tkBuilt.byAuthorKey, igRes.byAuthorKey, fbRes.byAuthorKey, bbRes.byAuthorKey]) {
      for (const [k, arr] of m.entries()) {
        const prev = combinedByAuthor.get(k) || [];
        combinedByAuthor.set(k, [...prev, ...arr]);
      }
    }
    const addedPosts = [...bbRes.posts, ...tkBuilt.posts, ...igRes.posts, ...fbRes.posts];
    if (addedPosts.length > 0) {
      mergeMultiPlatformSocialCache(
        addedPosts,
        [...bbRes.creators, ...tkBuilt.creators, ...igRes.creators, ...fbRes.creators],
        combinedByAuthor,
        [...bbRes.prewarmUrls, ...tkBuilt.prewarmUrls, ...igRes.prewarmUrls, ...fbRes.prewarmUrls]
      );
    }
  })().finally(() => {
    mixedSocialExpandInflight = null;
  });

  return mixedSocialExpandInflight;
}

export async function fetchMixedSocialDiscoveryFeed(preferredCountry?: string): Promise<{
  posts: Post[];
  creators: SocialDiscoveryCreator[];
}> {
  hydrateSocialDiscoveryFromDiskOnce();
  const cleanCountry = String(preferredCountry || '').trim().toUpperCase();
  const hasValidCountry = /^[A-Z]{2}$/.test(cleanCountry);
  const now = Date.now();
  // Prune any newly expired CDN signatures (Bilibili deadline=, Meta oe=, TikTok hex ts) and strip Chinese CJK items from Facebook only
  if (mixedSocialDiscoveryCache.posts.length > 0) {
    const freshPosts = mixedSocialDiscoveryCache.posts.filter((p) => {
      if (!isAuthenticSocialPost(p)) return false;
      if (p.source === 'facebook') {
        const fbTxt = `${p.content || ''} ${p.author?.displayName || ''}`;
        if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(fbTxt) && !/[\u3040-\u30ff\uac00-\ud7af]/.test(fbTxt)) {
          return false;
        }
      }
      return true;
    });
    if (freshPosts.length !== mixedSocialDiscoveryCache.posts.length) {
      mixedSocialDiscoveryCache.posts = freshPosts;
    }
  }
  const age = now - mixedSocialDiscoveryCache.fetchedAt;
  const tikPosts = mixedSocialDiscoveryCache.posts.filter((p) => p.source === 'tiktok');
  const igPosts = mixedSocialDiscoveryCache.posts.filter((p) => p.source === 'instagram');
  const fbPosts = mixedSocialDiscoveryCache.posts.filter((p) => p.source === 'facebook');
  const biliPosts = mixedSocialDiscoveryCache.posts.filter((p) => p.source === 'bilibili');
  const biliShortCount = biliPosts.filter((p) => getSocialPostDurationSeconds(p) <= 120).length;
  const biliLongCount = biliPosts.filter((p) => getSocialPostDurationSeconds(p) > 120).length;
  const tkLongCount = tikPosts.filter((p) => getSocialPostDurationSeconds(p) > 120).length;
  const igLongCount = igPosts.filter((p) => p.mediaType === 'video' && getSocialPostDurationSeconds(p) > 120).length;
  const igNonVideoCount = igPosts.filter((p) => p.mediaType === 'image').length;
  const fbShortCount = fbPosts.filter((p) => p.mediaType === 'video' && getSocialPostDurationSeconds(p) <= 120).length;
  const fbLongCount = fbPosts.filter((p) => p.mediaType === 'video' && getSocialPostDurationSeconds(p) > 120).length;
  const fbNonVideoCount = fbPosts.filter((p) => p.mediaType === 'image' || p.mediaType === 'none').length;
  const allFourPresent =
    biliPosts.length >= 2 &&
    tikPosts.length >= 2 &&
    igPosts.length >= 2 &&
    fbPosts.length >= 2;
  const missingAnyPlatform =
    tikPosts.length < 10 ||
    igPosts.length < 10 ||
    igNonVideoCount < 6 ||
    fbShortCount < 8 ||
    fbNonVideoCount < 6 ||
    biliShortCount < 16 ||
    biliLongCount < 14 ||
    tkLongCount < 1 ||
    igLongCount < 2 ||
    fbLongCount < 4;

  let baseResult: { posts: Post[]; creators: SocialDiscoveryCreator[] };
  if (allFourPresent) {
    if (
      (age > 8 * 60 * 1000 ||
        mixedSocialDiscoveryCache.posts.length < 72 ||
        (missingAnyPlatform && now - mixedSocialLastAttemptAt > 12 * 1000)) &&
      !mixedSocialDiscoveryInflight
    ) {
      mixedSocialLastAttemptAt = now;
      void refreshMixedSocialDiscoveryPool(hasValidCountry ? cleanCountry : 'BD');
    }
    baseResult = {
      posts: mixedSocialDiscoveryCache.posts,
      creators: mixedSocialDiscoveryCache.creators,
    };
  } else {
    // Cold cache or any of the 4 platforms missing: wait up to 6500ms OR return immediately once TikTok + Bilibili + Instagram + Facebook all arrive
    mixedSocialLastAttemptAt = now;
    const refreshTask = refreshMixedSocialDiscoveryPool(hasValidCountry ? cleanCountry : 'BD');
    baseResult = await Promise.race([
      refreshTask,
      new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }>((resolve) => {
        const startAt = Date.now();
        const poll = setInterval(() => {
          const postsNow = mixedSocialDiscoveryCache.posts;
          const tkReady = postsNow.filter((p) => p.source === 'tiktok').length >= 2;
          const bbReady = postsNow.filter((p) => p.source === 'bilibili').length >= 2;
          const igReady = postsNow.filter((p) => p.source === 'instagram').length >= 2;
          const fbReady = postsNow.filter((p) => p.source === 'facebook').length >= 2;
          if ((tkReady && bbReady && igReady && fbReady) || Date.now() - startAt >= 6500) {
            clearInterval(poll);
            resolve({
              posts: mixedSocialDiscoveryCache.posts,
              creators: mixedSocialDiscoveryCache.creators,
            });
          }
        }, 200);
      }),
    ]);
  }

  if (!hasValidCountry) {
    return baseResult;
  }

  const countryBucket = perCountrySocialCache.get(cleanCountry);
  let pendingCountryRefresh: Promise<void> | null = null;
  if (!countryBucket || Date.now() - countryBucket.fetchedAt > 8 * 60 * 1000) {
    pendingCountryRefresh = refreshCountryCacheInBackground(cleanCountry);
  }
  if ((!countryBucket || countryBucket.posts.length === 0) && pendingCountryRefresh) {
    await Promise.race([
      pendingCountryRefresh,
      new Promise<void>((resolve) => setTimeout(resolve, 2600)),
    ]);
  }

  const priorityWaterfall = getCountryPriorityOrder(cleanCountry);
  for (const hubReg of priorityWaterfall.slice(1)) {
    const hubBucket = perCountrySocialCache.get(hubReg);
    if (!hubBucket || Date.now() - hubBucket.fetchedAt > 12 * 60 * 1000) {
      void refreshCountryCacheInBackground(hubReg);
    }
  }

  const quotaProfile = getCountryFeedQuotaProfile(cleanCountry);
  const secondaryPerHub =
    quotaProfile.ownShare >= 0.98 ? 3 : quotaProfile.ownShare >= 0.90 ? 5 : 8;
  const primaryLimit =
    quotaProfile.ownShare >= 0.98 ? 110 : quotaProfile.ownShare >= 0.90 ? 72 : 40;

  const latestCountryBucket = perCountrySocialCache.get(cleanCountry);
  const secondaryHubPosts: Post[] = [];
  const secondaryHubCreators: SocialDiscoveryCreator[] = [];
  for (const hubReg of priorityWaterfall.slice(1)) {
    const b = perCountrySocialCache.get(hubReg);
    if (b?.posts?.length) secondaryHubPosts.push(...b.posts.slice(0, secondaryPerHub));
    if (b?.creators?.length) secondaryHubCreators.push(...b.creators.slice(0, 4));
  }

  if ((!latestCountryBucket || latestCountryBucket.posts.length === 0) && secondaryHubPosts.length === 0) {
    return baseResult;
  }

  const seenP = new Set<string>();
  const mergedPosts: Post[] = [];
  const primaryPosts = latestCountryBucket?.posts?.slice(0, primaryLimit) || [];
  for (const p of [...primaryPosts, ...secondaryHubPosts, ...baseResult.posts]) {
    if (!isAuthenticSocialPost(p)) continue;
    const k = `${p.source}:${String(p.externalId || p.id)}`;
    if (!seenP.has(k)) {
      seenP.add(k);
      mergedPosts.push(p);
    }
  }
  const seenC = new Set<string>();
  const mergedCreators: SocialDiscoveryCreator[] = [];
  const primaryCreators = latestCountryBucket?.creators?.slice(0, 12) || [];
  for (const c of [...primaryCreators, ...secondaryHubCreators, ...baseResult.creators]) {
    const k = `${c.source}:${String(c.username || c.id).toLowerCase()}`;
    if (!seenC.has(k)) {
      seenC.add(k);
      mergedCreators.push(c);
    }
  }
  return { posts: mergedPosts, creators: mergedCreators };
}

async function refreshMixedSocialDiscoveryPool(preferredCountry = 'BD'): Promise<{
  posts: Post[];
  creators: SocialDiscoveryCreator[];
}> {
  if (mixedSocialDiscoveryInflight) return mixedSocialDiscoveryInflight;

  mixedSocialDiscoveryInflight = (async () => {
    fetchedSocialRegions.clear();
    mixedSocialLastAttemptAt = Date.now();
    const cleanPref = /^[A-Z]{2}$/.test(preferredCountry) ? preferredCountry : 'BD';
    const regionPriority = getCountryPriorityOrder(cleanPref);
    const emptyRes = {
      posts: [] as Post[],
      creators: [] as SocialDiscoveryCreator[],
      byAuthorKey: new Map<string, Post[]>(),
      prewarmUrls: [] as string[],
    };

    const mergeResult = (part: typeof emptyRes) => {
      if (part.posts.length > 0) {
        mergeMultiPlatformSocialCache(part.posts, part.creators, part.byAuthorKey, part.prewarmUrls);
      }
      return part;
    };

    await Promise.all([
      fetchTikWmRegionRows(regionPriority, true)
        .then(() => emptyRes)
        .catch(() => emptyRes),
      fetchRealBilibiliDiscoveryVideos()
        .then(mergeResult)
        .catch(() => emptyRes),
      fetchRealInstagramDiscoveryVideos(undefined, cleanPref)
        .then(mergeResult)
        .catch(() => emptyRes),
      fetchRealFacebookDiscoveryVideos(undefined, false, cleanPref)
        .then(mergeResult)
        .catch(() => emptyRes),
    ]);

    return {
      posts: mixedSocialDiscoveryCache.posts,
      creators: mixedSocialDiscoveryCache.creators,
    };
  })().finally(() => {
    mixedSocialDiscoveryInflight = null;
  });

  return mixedSocialDiscoveryInflight;
}

// =========================================================================
// CREATOR PROFILE & FULL VIDEO LIBRARY (TikTok / Instagram / Facebook / Bilibili / RedNote / Douyin)
// =========================================================================
export interface SocialCreatorProfileVideo {
  id: string;
  title: string;
  thumbnailUrl: string;
  videoUrl: string;
  duration: string;
  durationSeconds: number;
  aspectRatio?: '9:16' | '16:9';
  views: number;
  likes: number;
  comments: number;
  shares: number;
  createdAt: string;
  source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
}

export interface SocialCreatorProfileResponse {
  creator: {
    id: string;
    source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
    displayName: string;
    username: string;
    avatar: string;
    bio: string;
    isVerified: boolean;
    followerCount: number;
    followingCount: number;
    heartCount: number;
    videoCount: number;
    profileUrl: string;
  };
  videos: SocialCreatorProfileVideo[];
  nextCursor?: string | null;
  hasMore?: boolean;
}

const resolvedTikTokDirectCache = new Map<string, { directUrl: string; fetchedAt: number }>();
const creatorProfileCache = new Map<string, { data: SocialCreatorProfileResponse; fetchedAt: number }>();
const biliAidCache = new Map<string, { aid: string; fetchedAt: number }>();

async function resolveTikTokWebUrlDirect(webUrl: string): Promise<string | null> {
  const cached = resolvedTikTokDirectCache.get(webUrl);
  if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000) {
    return cached.directUrl;
  }
  try {
    const form = new URLSearchParams({ url: webUrl, hd: '1' });
    const j: any = await throttledTikWmFetchJson('https://www.tikwm.com/api/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': REQUEST_UA,
      },
      body: form.toString(),
      signal: AbortSignal.timeout(7500),
    });
    const direct = String(j?.data?.play || j?.data?.hdplay || '').trim();
    if (j?.code === 0 && isSafeExternalMediaUrl(direct)) {
      resolvedTikTokDirectCache.set(webUrl, { directUrl: direct, fetchedAt: Date.now() });
      void prewarmStreamHead(direct);
      return direct;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function streamResolvedSocialVideo(req: Request, res: Response): Promise<void> {
  const rawWebUrl = String(req.query.url || '').trim();
  if (!isSafeExternalMediaUrl(rawWebUrl)) {
    res.status(400).json({ error: 'INVALID_URL', message: 'Valid video URL required' });
    return;
  }
  // If direct MP4 was passed, stream straight through
  let directUrl: string | null = /\.(mp4|webm|mov)(\?|$)/i.test(rawWebUrl) ? rawWebUrl : null;
  if (!directUrl && rawWebUrl.includes('tiktok.com')) {
    directUrl = await resolveTikTokWebUrlDirect(rawWebUrl);
  }
  if (!directUrl && /bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i.test(rawWebUrl)) {
    const bvid = rawWebUrl.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i)?.[1];
    if (bvid) {
      directUrl = await resolveBilibiliPlayableMp4(bvid);
    }
  }
  if (!directUrl) {
    const resolved = await resolveSocialMediaVideo(rawWebUrl).catch(() => null);
    const fmt = resolved?.formats?.find((f) => f.ext === 'mp4');
    directUrl = fmt?.directUrl || null;
  }
  if (!directUrl || !isSafeExternalMediaUrl(directUrl)) {
    res.status(404).json({ error: 'VIDEO_UNAVAILABLE', message: 'Unable to resolve video stream' });
    return;
  }
  await proxyHelperBdStreamWithUrl(directUrl, req, res);
}

function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#xb7;|&#183;/gi, '·')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    });
}

function parseFormattedMetricCount(raw?: string | number | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const clean = String(raw || '').replace(/,/g, '').trim().toUpperCase();
  if (!clean) return 0;
  const m = clean.match(/^([\d.]+)\s*([KMB])?$/);
  if (!m) return parseInt(clean.replace(/[^\d]/g, ''), 10) || 0;
  const base = parseFloat(m[1]);
  if (!Number.isFinite(base)) return 0;
  const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  return Math.round(base * mult);
}

export async function fetchSocialCreatorProfileAndVideos(params: {
  source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
  username?: string;
  userId?: string;
  displayName?: string;
  avatar?: string;
  cursor?: string;
}): Promise<SocialCreatorProfileResponse> {
  const src = params.source;
  const cleanHandle = String(params.username || '').replace(/^@/, '').trim();
  const cleanUserId = String(params.userId || '').trim();
  const cleanDisplayName = String(params.displayName || '').trim();
  const rawCursor = String(params.cursor || '').trim();
  const isPaginatedFollowUp = Boolean(rawCursor && rawCursor !== '0' && rawCursor !== '1');

  const cacheKey = `${src}:${cleanHandle.toLowerCase() || cleanUserId.toLowerCase() || cleanDisplayName.toLowerCase()}:${rawCursor || 'initial'}`;
  const cachedResp = creatorProfileCache.get(cacheKey);
  if (cachedResp && Date.now() - cachedResp.fetchedAt < 10 * 60 * 1000) {
    return cachedResp.data;
  }

  // Ensure discovery feed cache is populated so we can match cached creator videos immediately
  if (!isPaginatedFollowUp && mixedSocialDiscoveryCache.posts.length === 0) {
    await fetchMixedSocialDiscoveryFeed().catch(() => ({ posts: [], creators: [] }));
  }

  const matchedPosts: Post[] = [];
  const seenVidIds = new Set<string>();
  const addCachedPosts = (list: Post[] | undefined) => {
    if (!list) return;
    for (const p of list) {
      if (p.source !== src || !isAuthenticSocialPost(p)) continue;
      const k = p.externalId || p.id;
      if (
        k &&
        !seenVidIds.has(k) &&
        p.mediaType === 'video' &&
        p.mediaUrl &&
        !isServerNonPlayableMediaUrl(p.mediaUrl)
      ) {
        seenVidIds.add(k);
        matchedPosts.push(p);
      }
    }
  };
  if (!isPaginatedFollowUp) {
    if (cleanHandle) {
      addCachedPosts(persistentByAuthorKey.get(`${src}:${cleanHandle.toLowerCase()}`));
      addCachedPosts(persistentByAuthorKey.get(cleanHandle.toLowerCase()));
      addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(`${src}:${cleanHandle.toLowerCase()}`));
      addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(cleanHandle.toLowerCase()));
    }
    if (cleanUserId) {
      addCachedPosts(persistentByAuthorKey.get(`${src}:${cleanUserId.toLowerCase()}`));
      addCachedPosts(persistentByAuthorKey.get(cleanUserId.toLowerCase()));
      addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(cleanUserId.toLowerCase()));
      const strippedId = cleanUserId.replace(/^(tk|ig|fb|bili)_/, '');
      if (strippedId) {
        addCachedPosts(persistentByAuthorKey.get(`${src}:${strippedId.toLowerCase()}`));
        addCachedPosts(persistentByAuthorKey.get(strippedId.toLowerCase()));
        addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(strippedId.toLowerCase()));
      }
    }
    if (cleanDisplayName) {
      addCachedPosts(persistentByAuthorKey.get(`${src}:${cleanDisplayName.toLowerCase()}`));
      addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(`${src}:${cleanDisplayName.toLowerCase()}`));
    }
  }

  let liveUser: any = null;
  let liveStats: any = null;
  let liveEmbedVideos: any[] = [];
  let paginationNextCursor: string | null = null;
  let paginationHasMore = false;
  let fbMeta: {
    name?: string;
    avatar?: string;
    bio?: string;
    followers?: number;
    verified?: boolean;
  } | null = null;
  let igMeta: {
    name?: string;
    avatar?: string;
    bio?: string;
    followers?: number;
    following?: number;
    postCount?: number;
    verified?: boolean;
    clips?: any[];
    hasNextPage?: boolean;
    endCursor?: string | null;
  } | null = null;
  let biliMeta: {
    mid?: string;
    name?: string;
    avatar?: string;
    bio?: string;
    followers?: number;
    following?: number;
    likes?: number;
    videoCount?: number;
    verified?: boolean;
  } | null = null;

  const biliRawMid =
    src === 'bilibili'
      ? (cleanUserId || cleanHandle || matchedPosts[0]?.author?.id || '').replace(/^bili_/, '')
      : '';
  const isValidHandle = Boolean(
    (cleanHandle && !/^user_\d+$/i.test(cleanHandle) && !cleanHandle.includes(' ')) ||
      (src === 'bilibili' && /^\d+$/.test(biliRawMid))
  );

  if (isValidHandle) {
    const encodedHandle = encodeURIComponent(cleanHandle);

    if (src === 'tiktok') {
      const tkCursor = rawCursor || '0';
      const tikWmInfoPromise = !isPaginatedFollowUp
        ? throttledTikWmFetchJson(
            `https://www.tikwm.com/api/user/info?unique_id=${encodedHandle}`,
            { signal: AbortSignal.timeout(4800) }
          )
        : Promise.resolve(null);
      const tikWmPostsPromise = throttledTikWmFetchJson(
        `https://www.tikwm.com/api/user/posts?unique_id=${encodedHandle}&count=50&cursor=${encodeURIComponent(tkCursor)}`,
        { signal: AbortSignal.timeout(6500) }
      );

      const [detailSettled, embedSettled, tikWmInfoSettled, tikWmPostsSettled] = await Promise.allSettled([
        !isPaginatedFollowUp
          ? fetch(`https://www.tiktok.com/@${encodedHandle}`, {
              headers: { 'User-Agent': REQUEST_UA, Accept: 'text/html' },
              signal: AbortSignal.timeout(4500),
            }).then(async (r) => (r.ok ? r.text() : ''))
          : Promise.resolve(''),
        !isPaginatedFollowUp
          ? fetch(`https://www.tiktok.com/embed/@${encodedHandle}`, {
              headers: { 'User-Agent': REQUEST_UA, Accept: 'text/html' },
              signal: AbortSignal.timeout(5000),
            }).then(async (r) => (r.ok ? r.text() : ''))
          : Promise.resolve(''),
        tikWmInfoPromise,
        tikWmPostsPromise,
      ]);

      if (tikWmInfoSettled.status === 'fulfilled' && tikWmInfoSettled.value?.data?.user) {
        const twData = tikWmInfoSettled.value.data;
        if (!liveUser) liveUser = twData.user;
        if (!liveStats && twData.stats) liveStats = twData.stats;
      }

      if (tikWmPostsSettled.status === 'fulfilled' && tikWmPostsSettled.value?.data) {
        const twPostsData = tikWmPostsSettled.value.data;
        const twVideos = Array.isArray(twPostsData.videos) ? twPostsData.videos : [];
        if (twPostsData.hasMore && twPostsData.cursor && String(twPostsData.cursor) !== tkCursor) {
          paginationHasMore = true;
          paginationNextCursor = String(twPostsData.cursor);
        }
        for (const tv of twVideos) {
          if (Array.isArray(tv?.images) && tv.images.length > 0) continue;
          if (Number(tv?.duration || 0) <= 0) continue;
          const vid = String(tv?.video_id || tv?.id || '').trim();
          const directPlay = String(tv?.hdplay || tv?.play || '').trim();
          if (!vid || !isSafeExternalMediaUrl(directPlay) || isServerNonPlayableMediaUrl(directPlay)) continue;
          liveEmbedVideos.push({
            id: vid,
            desc: tv?.title || '',
            playAddr: directPlay,
            originCoverUrl: tv?.origin_cover || tv?.cover || '',
            coverUrl: tv?.cover || tv?.origin_cover || '',
            duration: Number(tv?.duration || 22),
            playCount: Number(tv?.play_count || 0),
            diggCount: Number(tv?.digg_count || 0),
            commentCount: Number(tv?.comment_count || 0),
            shareCount: Number(tv?.share_count || 0),
            createTime: tv?.create_time,
          });
        }
      }

      if (detailSettled.status === 'fulfilled' && detailSettled.value) {
        const m = detailSettled.value.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
        if (m?.[1]) {
          try {
            const parsed = JSON.parse(m[1]);
            const ud = parsed?.['__DEFAULT_SCOPE__']?.['webapp.user-detail']?.userInfo;
            if (ud?.user) liveUser = ud.user;
            if (ud?.stats) liveStats = ud.stats;
          } catch {
            // ignore
          }
        }
      }

      if (embedSettled.status === 'fulfilled' && embedSettled.value) {
        const m = embedSettled.value.match(/<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
        if (m?.[1]) {
          try {
            const parsed = JSON.parse(m[1]);
            const dataMap = parsed?.source?.data || {};
            const entry: any = Object.values(dataMap).find((v: any) => v && (v.userInfo || Array.isArray(v.videoList)));
            if (entry?.userInfo && !liveUser) liveUser = entry.userInfo;
            if (Array.isArray(entry?.videoList)) liveEmbedVideos.push(...entry.videoList);
          } catch {
            // ignore
          }
        }
      }
    } else if (src === 'instagram') {
      // Strictly fetch real Instagram / Meta Threads creator profile & videos (NEVER fall back to TikTok)
      const [threadsHtml, igRes] = await Promise.all([
        fetchThreadsHtml(`https://www.threads.net/@${encodedHandle}`, 5800),
        fetch(`https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodedHandle}`, {
          headers: {
            'User-Agent': REQUEST_UA,
            'x-ig-app-id': '936619743392459',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(3500),
        }).catch(() => null),
      ]);

      if (threadsHtml) {
        const parsed = parseThreadsPageNodes(threadsHtml, 'Reels');
        if (parsed.profileInfo) {
          igMeta = {
            name: parsed.profileInfo.fullName,
            avatar: parsed.profileInfo.avatar,
            bio: parsed.profileInfo.bio,
            followers: parsed.profileInfo.followers,
            following: parsed.profileInfo.following,
            verified: parsed.profileInfo.isVerified,
          };
        }
        addCachedPosts(parsed.posts);
      }

      if (igRes && igRes.ok) {
        const j: any = await igRes.json().catch(() => null);
        const u = j?.data?.user;
        if (u?.username) {
          const timelineEdges = Array.isArray(u.edge_owner_to_timeline_media?.edges)
            ? u.edge_owner_to_timeline_media.edges.map((e: any) => e?.node).filter(Boolean)
            : [];
          const felixEdges = Array.isArray(u.edge_felix_video_timeline?.edges)
            ? u.edge_felix_video_timeline.edges.map((e: any) => e?.node).filter(Boolean)
            : [];
          const combinedClips = [...timelineEdges, ...felixEdges];
          const igPageInfo = u.edge_owner_to_timeline_media?.page_info;
          if (igPageInfo?.has_next_page && igPageInfo?.end_cursor && u.id) {
            paginationHasMore = true;
            paginationNextCursor = `ig_${u.id}::${igPageInfo.end_cursor}`;
          }
          igMeta = {
            name: u.full_name || igMeta?.name || u.username,
            avatar: u.profile_pic_url_hd || u.profile_pic_url || igMeta?.avatar || '',
            bio: u.biography || igMeta?.bio || '',
            followers: Number(u.edge_followed_by?.count || igMeta?.followers || 0),
            following: Number(u.edge_follow?.count || igMeta?.following || 0),
            postCount: Math.max(
              Number(u.edge_owner_to_timeline_media?.count || 0),
              Number(u.edge_felix_video_timeline?.count || 0)
            ),
            verified: Boolean(u.is_verified || igMeta?.verified),
            clips: combinedClips,
          };
        }
      } else if (rawCursor.startsWith('ig_') && rawCursor.includes('::')) {
        const [igUid, endCursor] = rawCursor.slice(3).split('::');
        if (igUid && endCursor) {
          const vars = encodeURIComponent(JSON.stringify({ id: igUid, first: 24, after: endCursor }));
          const gqlRes = await fetch(
            `https://www.instagram.com/graphql/query/?query_hash=e769aa130647d2354c40ea6a439bfc08&variables=${vars}`,
            {
              headers: { 'User-Agent': REQUEST_UA, 'x-ig-app-id': '936619743392459', Accept: 'application/json' },
              signal: AbortSignal.timeout(4500),
            }
          ).catch(() => null);
          if (gqlRes && gqlRes.ok) {
            const gj: any = await gqlRes.json().catch(() => null);
            const mediaConn = gj?.data?.user?.edge_owner_to_timeline_media;
            const moreClips = Array.isArray(mediaConn?.edges)
              ? mediaConn.edges.map((e: any) => e?.node).filter(Boolean)
              : [];
            igMeta = { ...(igMeta || {}), clips: moreClips };
            if (mediaConn?.page_info?.has_next_page && mediaConn?.page_info?.end_cursor) {
              paginationHasMore = true;
              paginationNextCursor = `ig_${igUid}::${mediaConn.page_info.end_cursor}`;
            }
          }
        }
      }
    } else if (src === 'facebook') {
      // Strictly fetch real Facebook Page metadata & FULL video catalog (always fetch creator page on first call)
      try {
        const [fbMetaRes, fbVideosRes] = await Promise.all([
          !isPaginatedFollowUp
            ? fetch(`https://www.facebook.com/${encodedHandle}`, {
                headers: {
                  'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
                  'Accept-Language': 'en-US,en;q=0.9',
                },
                redirect: 'follow',
                signal: AbortSignal.timeout(5500),
              }).catch(() => null)
            : Promise.resolve(null),
          !isPaginatedFollowUp
            ? fetchRealFacebookDiscoveryVideos(cleanHandle, true).catch(() => null)
            : Promise.resolve(null),
        ]);

        if (fbMetaRes && fbMetaRes.ok) {
          const html = await fbMetaRes.text();
          const titleRaw = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '';
          const ogImage =
            html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] ||
            html.match(/content="([^"]+)"\s+property="og:image"/i)?.[1] ||
            '';
          const ogDescRaw =
            html.match(/property="og:description"\s+content="([^"]+)"/i)?.[1] ||
            html.match(/content="([^"]+)"\s+property="og:description"/i)?.[1] ||
            '';
          const cleanTitle = decodeHtmlEntities(titleRaw)
            .replace(/\s*\|\s*Facebook.*$/i, '')
            .replace(/\s*-\s*Facebook.*$/i, '')
            .trim();
          const cleanDesc = decodeHtmlEntities(ogDescRaw);
          const isFbGenericWall =
            !cleanTitle ||
            /log\s*in|sign\s*up|create\s+an\s+account|page\s+isn'?t\s+available|content\s+isn'?t\s+available/i.test(cleanTitle) ||
            /^(?:error|facebook(?:\s+watch)?|watch|reels|page\s+not\s+found)$/i.test(cleanTitle);
          if (!isFbGenericWall) {
            const followerMatch = cleanDesc.match(/([\d,.]+\s*[KMB]?)\s+followers?/i);
            const followers = followerMatch ? parseFormattedMetricCount(followerMatch[1]) : 0;
            const cleanedBio = cleanDesc
              .replace(/^[^.]+\.\s*/, '')
              .replace(/[\d,.]+\s*[KMB]?\s*followers?\s*(?:·\s*[\d,.]+\s*[KMB]?\s*talking about this\.?)?\s*/i, '')
              .trim();
            const rawImg = decodeHtmlEntities(ogImage);
            fbMeta = {
              name: cleanTitle,
              avatar: buildFbImageProxyUrl(rawImg) || rawImg,
              bio: cleanedBio || cleanDesc,
              followers,
              verified: followers > 50000,
            };
          }
        }
        if (fbVideosRes?.posts?.length) {
          addCachedPosts(fbVideosRes.posts);
        }
      } catch {
        // Fallback cleanly to indexed Facebook creator metadata
      }
    } else if (src === 'bilibili') {
      // Strictly fetch real Bilibili UP profile card & FULL paginated uploaded video archives (50 per page, no 8-item cap)
      const rawMid = biliRawMid || matchedPosts[0]?.author?.id?.replace(/^bili_/, '') || '';
      const biliPn = Math.max(1, parseInt(rawCursor || '1', 10) || 1);
      if (/^\d+$/.test(rawMid)) {
        try {
          const liveBiliHeaders = await getBiliHeaders();
          const fetchRecArchives = async () =>
            fetch(
              `https://api.bilibili.com/x/series/recArchivesByKeywords?mid=${encodeURIComponent(rawMid)}&keywords=&ps=50&pn=${biliPn}`,
              { headers: liveBiliHeaders, signal: AbortSignal.timeout(5500) }
            )
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null);

          const [cardJson, firstArchJson] = await Promise.all([
            !isPaginatedFollowUp
              ? fetch(`https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(rawMid)}&photo=true`, {
                  headers: liveBiliHeaders,
                  signal: AbortSignal.timeout(4500),
                })
                  .then((r) => (r.ok ? r.json() : null))
                  .catch(() => null)
              : Promise.resolve(null),
            fetchRecArchives(),
          ]);

          let archJson = firstArchJson;
          if (!Array.isArray(archJson?.data?.archives) || archJson.data.archives.length === 0) {
            await new Promise((r) => setTimeout(r, 250));
            const retryArchJson = await fetchRecArchives();
            if (Array.isArray(retryArchJson?.data?.archives) && retryArchJson.data.archives.length > 0) {
              archJson = retryArchJson;
            }
          }

          const c = cardJson?.data?.card;
          if (c) {
            biliMeta = {
              mid: rawMid,
              name: String(c.name || cleanDisplayName || `bili_${rawMid}`).trim(),
              avatar: buildBiliImageProxyUrl(c.face),
              bio: String(c.sign || '').trim(),
              followers: Number(c.fans || cardJson?.data?.follower || 0),
              following: Number(c.attention || 0),
              likes: Number(cardJson?.data?.like_num || 0),
              videoCount: Number(cardJson?.data?.archive_count || 0),
              verified: Number(c?.official_verify?.type ?? -1) >= 0,
            };
          }
          const recArchives: any[] = Array.isArray(archJson?.data?.archives) ? archJson.data.archives : [];
          const archTotal = Number(archJson?.data?.page?.total || 0);
          if (archTotal > 0) {
            biliMeta = {
              ...(biliMeta || { mid: rawMid }),
              videoCount: Math.max(Number(biliMeta?.videoCount || 0), archTotal),
            };
          }

          // Fallback: if recArchives was empty/blocked, search by creator's exact name & filter by mid
          let searchByAuthorRows: any[] = [];
          const authorSearchName = biliMeta?.name || cleanDisplayName || matchedPosts[0]?.author?.displayName || '';
          if (recArchives.length === 0 && authorSearchName && !/^bili_\d+$/i.test(authorSearchName)) {
            const srJson: any = await fetch(
              `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(authorSearchName)}&page=${biliPn}&page_size=50`,
              { headers: liveBiliHeaders, signal: AbortSignal.timeout(5000) }
            )
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null);
            const rawSr: any[] = Array.isArray(srJson?.data?.result) ? srJson.data.result : [];
            searchByAuthorRows = rawSr.filter((item) => String(item?.mid || '') === rawMid && item?.bvid);
          }

          const combinedArchives = [...recArchives, ...searchByAuthorRows].filter(
            (a, i, arr) => a?.bvid && arr.findIndex((x) => x?.bvid === a.bvid) === i
          );
          const uncachedArchives = combinedArchives.filter((a) => a?.bvid && !seenVidIds.has(String(a.bvid)));

          const archivePosts = await Promise.all(
            uncachedArchives.map(async (a, idx) => {
              const titleStr = String(a.title || `Bilibili ${a.bvid}`).replace(/<[^>]+>/g, '').trim();
              let playUrl = '';
              // Eagerly pre-resolve first 6 on initial page for instant start; items 7..50 resolve seamlessly on click via resolve-stream
              if (idx < 6) {
                const mp4 = await resolveBilibiliPlayableMp4(a.bvid).catch(() => null);
                if (mp4) playUrl = buildStreamProxyUrl(mp4, titleStr, false);
              }
              if (!playUrl) {
                playUrl = `/api/helper-bd/resolve-stream?url=${encodeURIComponent(
                  `https://www.bilibili.com/video/${encodeURIComponent(String(a.bvid))}`
                )}`;
              }
              const durNum = typeof a.duration === 'number'
                ? a.duration
                : typeof a.duration === 'string' && a.duration.includes(':')
                ? (() => {
                    const parts = a.duration.split(':').map(Number);
                    return parts.length === 2 ? parts[0] * 60 + parts[1] : 60;
                  })()
                : typeof a.length === 'string' && a.length.includes(':')
                ? (() => {
                    const parts = a.length.split(':').map(Number);
                    return parts.length === 2 ? parts[0] * 60 + parts[1] : 60;
                  })()
                : Number(a.duration || 60);
              const durSec = Math.max(5, Number.isFinite(durNum) ? durNum : 60);
              const views = Number(a?.stat?.view ?? a?.play ?? 0);
              return {
                id: `bili_${a.bvid}`,
                source: 'bilibili' as const,
                externalId: String(a.bvid),
                originalUrl: `https://www.bilibili.com/video/${encodeURIComponent(String(a.bvid))}`,
                author: {
                  id: `bili_${rawMid}`,
                  username: `bili_${rawMid}`,
                  displayName: biliMeta?.name || cleanDisplayName || `bili_${rawMid}`,
                  avatar: biliMeta?.avatar || params.avatar || '',
                  isVerified: Boolean(biliMeta?.verified),
                },
                content: titleStr,
                mediaType: 'video' as const,
                mediaUrl: playUrl,
                mediaAspectRatio: (durSec > 120 ? '16:9' : '9:16') as '16:9' | '9:16',
                videoDuration: formatSec(durSec),
                thumbnailUrl: buildBiliImageProxyUrl(a.pic),
                hashtags: ['Bilibili'],
                audience: 'public' as const,
                createdAt: a.pubdate
                  ? new Date(Number(a.pubdate) * 1000).toISOString()
                  : a.created
                  ? new Date(Number(a.created) * 1000).toISOString()
                  : new Date().toISOString(),
                stats: {
                  likes: Math.round(views * 0.04),
                  comments: Number(a?.comment || 0),
                  shares: 0,
                  views,
                },
              } as Post;
            })
          );

          for (const p of archivePosts) {
            if (!p) continue;
            const k = p.externalId || p.id;
            if (!seenVidIds.has(k)) {
              seenVidIds.add(k);
              matchedPosts.push(p);
            }
          }

          const knownTotal = Number(biliMeta?.videoCount || 0);
          if (
            archivePosts.length > 0 &&
            (recArchives.length >= 20 || (knownTotal > biliPn * 50))
          ) {
            paginationHasMore = true;
            paginationNextCursor = String(biliPn + 1);
          }
        } catch {
          // keep cached bili posts gracefully
        }
      }
    }
  }

  const cachedAuthorMeta = authenticCreatorMetaCache.get(`${src}:${cleanHandle.toLowerCase()}`);
  const resolvedHandle = String(
    (src === 'tiktok' ? liveUser?.uniqueId : '') ||
      (src === 'bilibili' && biliMeta?.mid ? `bili_${biliMeta.mid}` : '') ||
      cleanHandle ||
      cleanDisplayName.toLowerCase().replace(/\s+/g, '') ||
      'creator'
  ).trim();
  const resolvedName = String(
    biliMeta?.name ||
      fbMeta?.name ||
      igMeta?.name ||
      liveUser?.nickname ||
      cleanDisplayName ||
      matchedPosts[0]?.author?.displayName ||
      resolvedHandle
  ).trim();
  const resolvedAvatar = String(
    biliMeta?.avatar ||
      fbMeta?.avatar ||
      igMeta?.avatar ||
      liveUser?.avatarLarger ||
      liveUser?.avatarMedium ||
      liveUser?.avatarThumbUrl ||
      params.avatar ||
      matchedPosts[0]?.author?.avatar ||
      ''
  ).trim();
  const resolvedBio = String(
    biliMeta?.bio || fbMeta?.bio || igMeta?.bio || liveUser?.signature || cachedAuthorMeta?.bio || ''
  ).trim();
  const resolvedFollowerCount = Number(
    biliMeta?.followers ||
      fbMeta?.followers ||
      igMeta?.followers ||
      liveStats?.followerCount ||
      liveUser?.followerCount ||
      cachedAuthorMeta?.followersCount ||
      (matchedPosts[0]?.stats?.views ? Math.round(matchedPosts[0].stats.views * 0.05) : 0)
  );
  const resolvedFollowingCount = Number(
    biliMeta?.following || igMeta?.following || liveStats?.followingCount || liveUser?.followingCount || cachedAuthorMeta?.followingCount || 0
  );
  const resolvedHeartCount = Number(
    biliMeta?.likes ||
      liveStats?.heartCount ||
      liveStats?.heart ||
      liveUser?.heartCount ||
      cachedAuthorMeta?.heartCount ||
      matchedPosts.reduce((s, p) => s + (p.stats?.likes || 0), 0)
  );

  const videos: SocialCreatorProfileVideo[] = [];
  const addedVideoIds = new Set<string>();

  // 1) Add cached instant-play videos from our discovery feed first (0ms playback)
  for (const p of matchedPosts) {
    const vid = String(p.externalId || p.id);
    if (addedVideoIds.has(vid)) continue;
    addedVideoIds.add(vid);
    const parts = String(p.videoDuration || '0:24').split(':');
    const durSec =
      parts.length === 2 ? Number(parts[0]) * 60 + Number(parts[1]) : Number(parts[0]) || 24;
    videos.push({
      id: p.id,
      title: p.content || `${resolvedName} Video`,
      thumbnailUrl: p.thumbnailUrl || '',
      videoUrl: p.mediaUrl || '',
      duration: p.videoDuration || '0:24',
      durationSeconds: durSec,
      aspectRatio: p.mediaAspectRatio === '16:9' ? '16:9' : '9:16',
      views: Number(p.stats?.views || 0),
      likes: Number(p.stats?.likes || 0),
      comments: Number(p.stats?.comments || 0),
      shares: Number(p.stats?.shares || 0),
      createdAt: p.createdAt,
      source: src,
    });
  }

  // Merge Instagram timeline video clips when returned from web_profile_info
  if (igMeta?.clips?.length) {
    for (const node of igMeta.clips) {
      if (
        !node?.is_video ||
        !node?.video_url ||
        !isSafeExternalMediaUrl(node.video_url) ||
        isServerNonPlayableMediaUrl(String(node.video_url))
      ) {
        continue;
      }
      const vid = String(node.id || node.shortcode || '').trim();
      if (!vid || addedVideoIds.has(vid)) continue;
      addedVideoIds.add(vid);
      const caption = String(node.edge_media_to_caption?.edges?.[0]?.node?.text || `${resolvedName} Reel`).trim();
      const durSec = Math.max(5, Number(node.video_duration || 22));
      videos.push({
        id: `ig_${vid}`,
        title: caption,
        thumbnailUrl: String(node.thumbnail_src || node.display_url || ''),
        videoUrl: buildStreamProxyUrl(node.video_url, caption, false),
        duration: formatSec(durSec),
        durationSeconds: durSec,
        aspectRatio: Number(node.dimensions?.width || 0) > Number(node.dimensions?.height || 0) ? '16:9' : '9:16',
        views: Number(node.video_view_count || 0),
        likes: Number(node.edge_liked_by?.count || node.edge_media_preview_like?.count || 0),
        comments: Number(node.edge_media_to_comment?.count || 0),
        shares: 0,
        createdAt: node.taken_at_timestamp
          ? new Date(Number(node.taken_at_timestamp) * 1000).toISOString()
          : new Date().toISOString(),
        source: 'instagram',
      });
    }
  }

  // Pre-resolve ONLY items that lack a direct playAddr in liveEmbedVideos (fast < 1.2s)
  const previewTargets: string[] = [];
  for (const item of liveEmbedVideos) {
    const vid = String(item?.id || '').trim();
    if (!vid || addedVideoIds.has(vid)) continue;
    const directPlayAddr = String(item?.playAddr || item?.video?.playAddr || '').trim();
    if (isSafeExternalMediaUrl(directPlayAddr)) continue;
    const webUrl = `https://www.tiktok.com/@${encodeURIComponent(resolvedHandle)}/video/${encodeURIComponent(vid)}`;
    if (!resolvedTikTokDirectCache.get(webUrl)?.directUrl && previewTargets.length < 4) {
      previewTargets.push(webUrl);
    }
  }
  if (previewTargets.length > 0) {
    await Promise.race([
      Promise.allSettled(previewTargets.map((u) => resolveTikTokWebUrlDirect(u))),
      new Promise<void>((r) => setTimeout(r, 1200)),
    ]);
  }

  // 2) Merge ALL live embed videos from creator's account (use verified direct stream or lazy resolver proxy so full library shows)
  const uncachedEmbedUrls: string[] = [];
  for (const item of liveEmbedVideos) {
    const vid = String(item?.id || '').trim();
    if (!vid || addedVideoIds.has(vid)) continue;

    const webUrl = `https://www.tiktok.com/@${encodeURIComponent(resolvedHandle)}/video/${encodeURIComponent(vid)}`;
    const durSec = Math.max(5, Number(item?.duration || item?.video?.duration || 22));
    const cover = String(item?.originCoverUrl || item?.coverUrl || item?.cover || item?.originCover || '').trim();
    const caption = String(item?.desc || item?.title || `${resolvedName} Video`).trim();
    const directPlayAddr = String(item?.playAddr || item?.video?.playAddr || '').trim();
    const resolvedCached = resolvedTikTokDirectCache.get(webUrl)?.directUrl || '';
    const directCached =
      (isSafeExternalMediaUrl(directPlayAddr) && !isServerNonPlayableMediaUrl(directPlayAddr)
        ? directPlayAddr
        : '') ||
      (isSafeExternalMediaUrl(resolvedCached) && !isServerNonPlayableMediaUrl(resolvedCached)
        ? resolvedCached
        : '');
    if (!directCached && uncachedEmbedUrls.length < 8) {
      uncachedEmbedUrls.push(webUrl);
    }
    addedVideoIds.add(vid);
    const playEndpoint = directCached
      ? buildStreamProxyUrl(directCached, caption, false)
      : `/api/helper-bd/resolve-stream?url=${encodeURIComponent(webUrl)}`;
    if (directCached) void prewarmStreamHead(directCached);

    videos.push({
      id: `${src}_${vid}`,
      title: caption,
      thumbnailUrl: cover,
      videoUrl: playEndpoint,
      duration: formatSec(durSec),
      durationSeconds: durSec,
      aspectRatio: Number(item?.width || 0) > Number(item?.height || 0) ? '16:9' : '9:16',
      views: Number(item?.playCount || item?.stats?.playCount || 0),
      likes: Number(item?.diggCount || item?.stats?.diggCount || 0),
      comments: Number(item?.commentCount || item?.stats?.commentCount || 0),
      shares: Number(item?.shareCount || item?.stats?.shareCount || 0),
      createdAt: item?.createTime
        ? new Date(Number(item.createTime) * 1000).toISOString()
        : new Date().toISOString(),
      source: src,
    });
  }

  if (uncachedEmbedUrls.length > 0) {
    void (async () => {
      for (let i = 0; i < uncachedEmbedUrls.length; i += 3) {
        await Promise.allSettled(uncachedEmbedUrls.slice(i, i + 3).map((u) => resolveTikTokWebUrlDirect(u)));
      }
    })();
  }

  const totalVideoCount = Math.max(
    videos.length,
    Number(biliMeta?.videoCount || igMeta?.postCount || liveStats?.videoCount || liveUser?.videoCount || videos.length)
  );

  const biliMidNum = (biliMeta?.mid || resolvedHandle || cleanUserId).replace(/^bili_/, '');
  const profileUrl =
    src === 'instagram'
      ? `https://www.instagram.com/${encodeURIComponent(resolvedHandle)}/`
      : src === 'facebook'
      ? `https://www.facebook.com/${encodeURIComponent(resolvedHandle)}`
      : src === 'bilibili'
      ? `https://space.bilibili.com/${encodeURIComponent(biliMidNum)}`
      : src === 'rednote'
      ? `https://www.xiaohongshu.com/user/profile/${encodeURIComponent(resolvedHandle)}`
      : src === 'douyin'
      ? `https://www.douyin.com/user/${encodeURIComponent(resolvedHandle)}`
      : `https://www.tiktok.com/@${encodeURIComponent(resolvedHandle)}`;

  const payload: SocialCreatorProfileResponse = {
    creator: {
      id: cleanUserId || `${src}_${resolvedHandle}`,
      source: src,
      displayName: resolvedName,
      username: resolvedHandle,
      avatar: resolvedAvatar,
      bio: resolvedBio,
      isVerified: Boolean(
        biliMeta?.verified ?? fbMeta?.verified ?? igMeta?.verified ?? liveUser?.verified ?? (matchedPosts[0]?.author?.isVerified ?? false)
      ),
      followerCount: resolvedFollowerCount,
      followingCount: resolvedFollowingCount,
      heartCount: resolvedHeartCount,
      videoCount: totalVideoCount,
      profileUrl,
    },
    videos,
    nextCursor: paginationNextCursor,
    hasMore: paginationHasMore,
  };

  if (videos.length > 0 || liveUser || fbMeta || igMeta || biliMeta) {
    creatorProfileCache.set(cacheKey, { data: payload, fetchedAt: Date.now() });
  }
  return payload;
}

export function findSocialPostById(rawId: string): Post | undefined {
  const id = String(rawId || '').trim();
  if (!id) return undefined;
  const rawDigits = id.replace(/^(tk|ig|fb|bili|rn|dy)_/i, '');

  const matchesId = (candidate?: string): boolean => {
    if (!candidate) return false;
    return (
      candidate === id ||
      candidate === rawDigits ||
      candidate.replace(/^(tk|ig|fb|bili|rn|dy)_/i, '') === rawDigits
    );
  };

  const fromMixed = mixedSocialDiscoveryCache.posts.find(
    (p) => matchesId(p.id) || matchesId(p.externalId)
  );
  if (fromMixed) return fromMixed;

  for (const list of persistentByAuthorKey.values()) {
    const match = list.find((p) => matchesId(p.id) || matchesId(p.externalId));
    if (match) return match;
  }

  for (const cached of creatorProfileCache.values()) {
    const vid = cached.data.videos.find((v) => matchesId(v.id));
    if (vid) {
      const cr = cached.data.creator;
      const cleanVidId = vid.id.replace(/^(tk|ig|fb|bili|rn|dy)_/i, '');
      const inferredOriginalUrl =
        cr.source === 'tiktok' && cr.username && /^\d{8,}$/.test(cleanVidId)
          ? `https://www.tiktok.com/@${encodeURIComponent(cr.username)}/video/${encodeURIComponent(cleanVidId)}`
          : cr.source === 'bilibili' && cleanVidId
            ? `https://www.bilibili.com/video/${encodeURIComponent(cleanVidId)}`
            : undefined;
      return {
        id: vid.id,
        source: vid.source,
        externalId: vid.id,
        originalUrl: inferredOriginalUrl,
        author: {
          id: cr.id,
          displayName: cr.displayName,
          username: cr.username,
          avatar: cr.avatar,
          isVerified: cr.isVerified,
        },
        content: vid.title,
        mediaType: 'video',
        mediaUrl: vid.videoUrl,
        thumbnailUrl: vid.thumbnailUrl,
        mediaAspectRatio: vid.aspectRatio || '9:16',
        videoDuration: vid.duration,
        hashtags: [vid.source],
        audience: 'public',
        stats: {
          likes: vid.likes || 0,
          comments: vid.comments || 0,
          shares: vid.shares || 0,
          views: vid.views || 0,
        },
        createdAt: vid.createdAt || new Date().toISOString(),
      };
    }
  }
  return undefined;
}

function isSocialPageWatchUrl(urlStr: string): boolean {
  if (!isSafeExternalMediaUrl(urlStr)) return false;
  if (urlStr.includes('/api/')) return false;
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (path.endsWith('.mp4') || path.endsWith('.m3u8') || host.includes('cdn')) {
      return false;
    }
    return (
      host.includes('tiktok.com') ||
      host.includes('instagram.com') ||
      host.includes('facebook.com') ||
      host.includes('fb.watch')
    );
  } catch {
    return false;
  }
}

export interface SocialVideoCommentReply {
  id: string;
  authorName: string;
  authorUsername?: string;
  authorAvatar?: string;
  authorChannelUrl?: string;
  text: string;
  likesCount: number;
  createdAt: string;
  replyCount?: number;
  source?: string;
  replies?: SocialVideoCommentReply[];
}

function extractBvidFromAny(...inputs: Array<string | undefined>): string {
  for (const s of inputs) {
    const m = String(s || '').match(/(BV[0-9A-Za-z]+)/i);
    if (m?.[1]) return m[1];
  }
  return '';
}

async function resolveBilibiliAidFromBvid(bvid: string): Promise<string | null> {
  const cached = biliAidCache.get(bvid);
  if (cached && Date.now() - cached.fetchedAt < 60 * 60 * 1000) {
    return cached.aid;
  }
  try {
    const viewRes = await fetch(
      `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`,
      { headers: BILI_HEADERS, signal: AbortSignal.timeout(4500) }
    );
    if (viewRes.ok) {
      const vj: any = await viewRes.json().catch(() => null);
      const aid = String(vj?.data?.aid || '').trim();
      if (aid && /^\d+$/.test(aid)) {
        biliAidCache.set(bvid, { aid, fetchedAt: Date.now() });
        return aid;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

const fbCommentsHtmlCache = new Map<
  string,
  {
    fetchedAt: number;
    items: SocialVideoCommentReply[];
    stats: { likes: number; comments: number; shares: number; views: number };
  }
>();
const fbStatsEnrichAttemptCache = new Map<string, number>();

function decodeFbJsonText(s?: string): string {
  if (!s) return '';
  try {
    return JSON.parse(`"${s}"`) as string;
  } catch {
    return s
      .replace(/\\\//g, '/')
      .replace(/\\n/g, '\n')
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
}

function extractFbCommentsFromHtml(
  html: string,
  targetVideoId?: string
): {
  items: SocialVideoCommentReply[];
  stats: { likes: number; comments: number; shares: number; views: number };
} {
  // 1) Extract authoritative video-level reaction / comment / share / view stats from this watch/reel HTML
  let stats = { likes: 0, comments: 0, shares: 0, views: 0 };
  const parsedCands = extractFbCandidatesFromHtml(html);
  const matchedCand =
    (targetVideoId && parsedCands.find((c) => c.id === targetVideoId)) || parsedCands[0];
  if (matchedCand) {
    stats = {
      likes: matchedCand.likes,
      comments: matchedCand.comments,
      shares: matchedCand.shares,
      views: matchedCand.views,
    };
  }
  if (stats.likes === 0 || stats.comments === 0) {
    stats.likes = Math.max(
      stats.likes,
      parseCompactFbCount(html.match(/"reaction_count"\s*:\s*\{\s*"count"\s*:\s*(\d+)/)?.[1]),
      parseCompactFbCount(html.match(/"i18n_reaction_count"\s*:\s*"([^"]+)"/)?.[1])
    );
    stats.comments = Math.max(
      stats.comments,
      parseCompactFbCount(html.match(/"total_comment_count"\s*:\s*(\d+)/)?.[1]),
      parseCompactFbCount(html.match(/"comment_count_reduced"\s*:\s*"([^"]+)"/)?.[1]),
      parseCompactFbCount(
        html.match(/"comment_rendering_instance"\s*:\s*\{\s*"comments"\s*:\s*\{\s*"total_count"\s*:\s*(\d+)/)?.[1]
      )
    );
    stats.shares = Math.max(
      stats.shares,
      parseCompactFbCount(html.match(/"share_count"\s*:\s*\{\s*"count"\s*:\s*(\d+)/)?.[1]),
      parseCompactFbCount(html.match(/"i18n_share_count"\s*:\s*"([^"]+)"/)?.[1])
    );
    stats.views = Math.max(
      stats.views,
      parseCompactFbCount(html.match(/"(?:play_count|video_view_count|view_count)"\s*:\s*(\d+)/)?.[1])
    );
  }

  // 2) Extract real Facebook comments & nested replies embedded in Relay JSON payloads
  const bodyRegex = /"preferred_body"\s*:\s*\{[\s\S]{0,240}?"text"\s*:\s*"((?:\\.|[^"\\])*)"/g;
  const topItems: SocialVideoCommentReply[] = [];
  const seenKeys = new Set<string>();
  let lastTopLevel: SocialVideoCommentReply | null = null;
  let match: RegExpExecArray | null;

  while ((match = bodyRegex.exec(html)) !== null && topItems.length < 160) {
    const text = decodeFbJsonText(match[1]).trim();
    if (!text) continue;

    const pre = html.slice(Math.max(0, match.index - 3400), match.index);
    const post = html.slice(match.index, Math.min(html.length, match.index + 2800));

    // Only accept Relay comment nodes that include author metadata
    const authorIdx = pre.lastIndexOf('"author"');
    if (authorIdx === -1) continue;
    const authorChunk = pre.slice(authorIdx, Math.min(pre.length, authorIdx + 950));
    const authorName = decodeFbJsonText(
      authorChunk.match(/"name"\s*:\s*"((?:\\.|[^"\\])+)"/)?.[1] || ''
    ).trim();
    if (!authorName) continue;

    const authorId = authorChunk.match(/"id"\s*:\s*"([^"]+)"/)?.[1] || '';
    const avatarRaw = decodeFbJsonText(
      authorChunk.match(/"profile_picture_depth_\d+"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/)?.[1] ||
        authorChunk.match(/"profile_picture"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/)?.[1] ||
        authorChunk.match(/"uri"\s*:\s*"(https:\\\/\\\/[^"]+)"/)?.[1] ||
        ''
    );
    const authorUrl = decodeFbJsonText(authorChunk.match(/"url"\s*:\s*"([^"]+)"/)?.[1] || '');

    const depthMatch = pre.slice(Math.max(0, authorIdx - 700)).match(/"depth"\s*:\s*(\d+)/);
    const depth = Number(depthMatch?.[1] || 0);

    const legacyFbid =
      pre.slice(Math.max(0, authorIdx - 700)).match(/"legacy_fbid"\s*:\s*"([^"]+)"/)?.[1] ||
      post.match(/comment_id=(\d+)/)?.[1] ||
      pre.slice(Math.max(0, authorIdx - 900)).match(/"id"\s*:\s*"(Y29tbWVud[^"]+)"/)?.[1] ||
      '';

    const createdMatch =
      pre.match(/"created_time"\s*:\s*(\d{9,12})/) || post.match(/"created_time"\s*:\s*(\d{9,12})/);
    const createdSec = Number(createdMatch?.[1] || 0);

    const feedbackZone = pre.slice(Math.max(0, authorIdx - 2200), authorIdx);
    const likesCount = Math.max(
      parseCompactFbCount(feedbackZone.match(/"reactors"\s*:\s*\{\s*"count_reduced"\s*:\s*"([^"]+)"/)?.[1]),
      parseCompactFbCount(feedbackZone.match(/"reactors"\s*:\s*\{\s*"count"\s*:\s*(\d+)/)?.[1]),
      parseCompactFbCount(feedbackZone.match(/"reaction_count"\s*:\s*\{\s*"count"\s*:\s*(\d+)/)?.[1]),
      parseCompactFbCount(post.match(/"reactors"\s*:\s*\{\s*"count"\s*:\s*(\d+)/)?.[1])
    );

    const replyCount = Math.max(
      parseCompactFbCount(post.match(/"replies_connection"[\s\S]{0,180}?"total_count"\s*:\s*(\d+)/)?.[1]),
      parseCompactFbCount(pre.slice(Math.max(0, authorIdx - 1400)).match(/"replies_connection"[\s\S]{0,180}?"total_count"\s*:\s*(\d+)/)?.[1])
    );

    const commentId = `fb_cmt_${legacyFbid || `${topItems.length}_${Buffer.from(authorName).toString('hex').slice(0, 8)}`}`;
    const dedupKey = legacyFbid ? `id:${legacyFbid}` : `txt:${authorName.toLowerCase()}::${text}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const item: SocialVideoCommentReply = {
      id: commentId,
      authorName,
      authorUsername: authorId && !authorId.startsWith('pfbid') ? authorId : undefined,
      authorAvatar: buildFbImageProxyUrl(avatarRaw) || undefined,
      authorChannelUrl: authorUrl || undefined,
      text,
      likesCount,
      createdAt: createdSec > 0 ? new Date(createdSec * 1000).toISOString() : new Date().toISOString(),
      replyCount,
      source: 'facebook',
      replies: [],
    };

    if (depth >= 1 && lastTopLevel) {
      lastTopLevel.replies = lastTopLevel.replies || [];
      lastTopLevel.replies.push(item);
      lastTopLevel.replyCount = Math.max(lastTopLevel.replyCount || 0, lastTopLevel.replies.length);
    } else {
      topItems.push(item);
      lastTopLevel = item;
    }
  }

  return { items: topItems, stats };
}

function applyStatsUpdateToCachedFbPost(
  fbId: string,
  nextStats: { likes: number; comments: number; shares: number; views: number }
): void {
  if (!fbId) return;
  const normalizedTarget = fbId.replace(/^fb_/i, '');
  let touchedSnapshot = false;
  for (const p of mixedSocialDiscoveryCache.posts) {
    if (p.source !== 'facebook') continue;
    const pid = String(p.externalId || p.id).replace(/^fb_/i, '');
    if (pid === normalizedTarget) {
      const prevLikes = p.stats?.likes || 0;
      const prevCmts = p.stats?.comments || 0;
      p.stats = {
        likes: Math.max(prevLikes, nextStats.likes),
        comments: Math.max(prevCmts, nextStats.comments),
        shares: Math.max(p.stats?.shares || 0, nextStats.shares),
        views: Math.max(p.stats?.views || 0, nextStats.views),
      };
      if (p.stats.likes !== prevLikes || p.stats.comments !== prevCmts) {
        touchedSnapshot = true;
      }
    }
  }
  if (touchedSnapshot) {
    saveSocialDiscoverySnapshotAsync(
      mixedSocialDiscoveryCache.posts,
      mixedSocialDiscoveryCache.creators,
      mixedSocialDiscoveryCache.fetchedAt || Date.now()
    );
  }
}

async function fetchFacebookVideoHtmlDirect(targetUrl: string): Promise<string> {
  try {
    const res = await fetch(targetUrl, {
      headers: {
        'User-Agent': DESKTOP_CHROME_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'none',
        'sec-fetch-dest': 'document',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  }
}

async function fetchFacebookVideoCommentsAndStats(
  fbTargetUrl: string,
  extId: string,
  cursor?: string,
  count = 35
): Promise<{
  commentsDisabled: boolean;
  items: SocialVideoCommentReply[];
  nextCursor?: string | null;
  hasMore?: boolean;
  total?: number;
}> {
  const cacheKey = extId || fbTargetUrl;
  const cached = fbCommentsHtmlCache.get(cacheKey);
  let items: SocialVideoCommentReply[] = [];
  let stats = { likes: 0, comments: 0, shares: 0, views: 0 };

  if (cached && Date.now() - cached.fetchedAt < 3 * 60 * 1000) {
    items = cached.items;
    stats = cached.stats;
  } else {
    let html = await fetchFacebookVideoHtmlDirect(fbTargetUrl);
    if ((!html || html.length < 20000) && extId && !fbTargetUrl.includes('/watch/')) {
      html = await fetchFacebookVideoHtmlDirect(`https://www.facebook.com/watch/?v=${encodeURIComponent(extId)}`);
    }
    if (html) {
      const parsed = extractFbCommentsFromHtml(html, extId);
      items = parsed.items;
      stats = parsed.stats;
      if (extId && (stats.likes > 0 || stats.comments > 0 || items.length > 0)) {
        applyStatsUpdateToCachedFbPost(extId, {
          ...stats,
          comments: Math.max(stats.comments, items.length),
        });
      }
      fbCommentsHtmlCache.set(cacheKey, {
        fetchedAt: Date.now(),
        items,
        stats,
      });
    }
  }

  const offset = Math.max(0, parseInt(String(cursor || '0'), 10) || 0);
  const pageItems = items.slice(offset, offset + count);
  const nextOffset = offset + pageItems.length;
  const hasMore = nextOffset < items.length;
  return {
    commentsDisabled: false,
    items: pageItems,
    nextCursor: hasMore ? String(nextOffset) : null,
    hasMore,
    total: Math.max(stats.comments || 0, items.length),
  };
}

export async function enrichFbPostsStatsFast(posts: Post[]): Promise<void> {
  const now = Date.now();
  const candidates: Array<{ post: Post; fbId: string; url: string }> = [];

  for (const p of posts) {
    if (p.source !== 'facebook') continue;
    const fbId = String(p.externalId || p.id).replace(/^fb_/i, '').trim();
    if (!fbId) continue;

    // First apply any cached stats immediately
    const cached = fbCommentsHtmlCache.get(fbId);
    if (cached && now - cached.fetchedAt < 20 * 60 * 1000) {
      p.stats = {
        likes: Math.max(p.stats?.likes || 0, cached.stats.likes),
        comments: Math.max(p.stats?.comments || 0, cached.stats.comments, cached.items.length),
        shares: Math.max(p.stats?.shares || 0, cached.stats.shares),
        views: Math.max(p.stats?.views || 0, cached.stats.views),
      };
      continue;
    }

    if ((p.stats?.likes || 0) === 0 && (p.stats?.comments || 0) === 0) {
      const lastTried = fbStatsEnrichAttemptCache.get(fbId) || 0;
      if (now - lastTried > 4 * 60 * 1000) {
        fbStatsEnrichAttemptCache.set(fbId, now);
        const url =
          p.originalUrl && /facebook\.com|fb\.watch/i.test(p.originalUrl)
            ? p.originalUrl
            : `https://www.facebook.com/watch/?v=${encodeURIComponent(fbId)}`;
        candidates.push({ post: p, fbId, url });
      }
    }
  }

  const sliceToFetch = candidates.slice(0, 6);
  if (sliceToFetch.length === 0) return;

  await Promise.allSettled(
    sliceToFetch.map(async ({ post, fbId, url }) => {
      const html = await fetchFacebookVideoHtmlDirect(url);
      if (!html) return;
      const parsed = extractFbCommentsFromHtml(html, fbId);
      const mergedStats = {
        likes: Math.max(post.stats?.likes || 0, parsed.stats.likes),
        comments: Math.max(post.stats?.comments || 0, parsed.stats.comments, parsed.items.length),
        shares: Math.max(post.stats?.shares || 0, parsed.stats.shares),
        views: Math.max(post.stats?.views || 0, parsed.stats.views),
      };
      post.stats = mergedStats;
      fbCommentsHtmlCache.set(fbId, {
        fetchedAt: Date.now(),
        items: parsed.items,
        stats: mergedStats,
      });
      applyStatsUpdateToCachedFbPost(fbId, mergedStats);
    })
  );
}

export async function fetchSocialVideoComments(params: {
  postId?: string;
  videoUrl?: string;
  originalUrl?: string;
  source?: string;
  cursor?: string;
  count?: number;
}): Promise<{
  commentsDisabled: boolean;
  items: SocialVideoCommentReply[];
  nextCursor?: string | null;
  hasMore?: boolean;
  total?: number;
}> {
  const rawPostId = String(params.postId || '').trim();
  const rawUrl = String(params.videoUrl || '').trim();
  const rawOrigUrl = String(params.originalUrl || '').trim();
  const rawSource = String(params.source || 'tiktok').trim().toLowerCase() || 'tiktok';
  const count = Math.min(50, Math.max(15, Number(params.count || 35)));

  // 1) Bilibili real comments & sub-replies via x/web-interface/view -> aid -> x/v2/reply
  const matchedPost = rawPostId ? findSocialPostById(rawPostId) : undefined;
  const bvid = extractBvidFromAny(rawPostId, rawOrigUrl, rawUrl, matchedPost?.externalId, matchedPost?.originalUrl);
  if (rawSource === 'bilibili' || bvid) {
    if (!bvid) {
      return { commentsDisabled: false, items: [], nextCursor: null, hasMore: false, total: 0 };
    }
    const pn = Math.max(1, parseInt(String(params.cursor || '1'), 10) || 1);
    const aid = await resolveBilibiliAidFromBvid(bvid);
    if (!aid) {
      return { commentsDisabled: false, items: [], nextCursor: null, hasMore: false, total: 0 };
    }

    try {
      const liveBiliHeaders = await getBiliHeaders();
      const v2Ps = Math.min(20, count);
      const [replyRes, mainRes] = await Promise.all([
        fetch(
          `https://api.bilibili.com/x/v2/reply?type=1&oid=${encodeURIComponent(aid)}&pn=${pn}&ps=${v2Ps}&sort=2`,
          { headers: liveBiliHeaders, signal: AbortSignal.timeout(5500) }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        pn === 1
          ? fetch(
              `https://api.bilibili.com/x/v2/reply/main?type=1&oid=${encodeURIComponent(aid)}&mode=3&ps=30`,
              { headers: liveBiliHeaders, signal: AbortSignal.timeout(5500) }
            )
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const d1 = replyRes?.data || {};
      const d2 = mainRes?.data || {};
      const mapBiliReply = (r: any): SocialVideoCommentReply | null => {
        const msg = String(r?.content?.message || '').trim();
        if (!msg) return null;
        const mid = String(r?.member?.mid || '').trim();
        const uname = String(r?.member?.uname || 'Bilibili User').trim();
        const subReplies = Array.isArray(r?.replies)
          ? r.replies.map(mapBiliReply).filter((x: any): x is SocialVideoCommentReply => Boolean(x))
          : [];
        return {
          id: `bili_cmt_${String(r?.rpid || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)}`,
          authorName: uname,
          authorUsername: mid ? `bili_${mid}` : undefined,
          authorAvatar: buildBiliImageProxyUrl(r?.member?.avatar),
          authorChannelUrl: mid ? `https://space.bilibili.com/${encodeURIComponent(mid)}` : undefined,
          text: msg,
          likesCount: Number(r?.like || 0),
          createdAt: r?.ctime ? new Date(Number(r.ctime) * 1000).toISOString() : new Date().toISOString(),
          replyCount: Number(r?.rcount || subReplies.length || 0),
          source: 'bilibili',
          replies: subReplies,
        };
      };

      const rawCombined: any[] = [];
      if (pn === 1 && d1?.upper?.top) rawCombined.push(d1.upper.top);
      if (pn === 1 && Array.isArray(d1?.hots)) rawCombined.push(...d1.hots);
      if (Array.isArray(d1?.replies)) rawCombined.push(...d1.replies);
      if (Array.isArray(d2?.replies)) rawCombined.push(...d2.replies);

      const seenIds = new Set<string>();
      const items: SocialVideoCommentReply[] = [];
      for (const raw of rawCombined) {
        const mapped = mapBiliReply(raw);
        if (mapped && !seenIds.has(mapped.id)) {
          seenIds.add(mapped.id);
          items.push(mapped);
        }
      }

      const totalCount = Number(d1?.page?.count || d2?.cursor?.all_count || items.length);
      const rawPageCount = Array.isArray(d1?.replies) ? d1.replies.length : items.length;
      const hasMore = (rawPageCount > 0 || items.length > 0) && pn * v2Ps < totalCount;
      return {
        commentsDisabled: false,
        items,
        nextCursor: hasMore ? String(pn + 1) : null,
        hasMore,
        total: totalCount,
      };
    } catch {
      return { commentsDisabled: false, items: [], nextCursor: null, hasMore: false, total: 0 };
    }
  }

  // 1b) Real Facebook Video Comments & Nested Sub-Replies via Facebook Watch/Reel Relay HTML
  const looksLikeFacebook =
    rawSource === 'facebook' ||
    /^fb_/i.test(rawPostId) ||
    matchedPost?.source === 'facebook' ||
    /facebook\.com|fb\.watch/i.test(rawOrigUrl) ||
    /facebook\.com|fb\.watch/i.test(rawUrl);

  if (looksLikeFacebook) {
    const extId = String(matchedPost?.externalId || rawPostId || '').replace(/^fb_/i, '').trim();
    const matchedOrigUrl = String(matchedPost?.originalUrl || '').trim();
    const fbTargetUrl = isSocialPageWatchUrl(matchedOrigUrl)
      ? matchedOrigUrl
      : isSocialPageWatchUrl(rawOrigUrl) && /facebook\.com|fb\.watch/i.test(rawOrigUrl)
      ? rawOrigUrl
      : isSocialPageWatchUrl(rawUrl) && /facebook\.com|fb\.watch/i.test(rawUrl)
      ? rawUrl
      : extId && /^\d{6,}$/.test(extId)
      ? `https://www.facebook.com/watch/?v=${encodeURIComponent(extId)}`
      : '';

    if (!fbTargetUrl) {
      return { commentsDisabled: false, items: [], nextCursor: null, hasMore: false, total: 0 };
    }

    const fbResult = await fetchFacebookVideoCommentsAndStats(fbTargetUrl, extId, params.cursor, count);
    return fbResult;
  }

  // 2) TikTok & Supported Social Page Comments (Paginated + Nested Replies)
  let targetUrl = isSocialPageWatchUrl(rawOrigUrl)
    ? rawOrigUrl
    : isSocialPageWatchUrl(rawUrl)
    ? rawUrl
    : '';
  if (!targetUrl && rawPostId) {
    const extId = (matchedPost?.externalId || rawPostId).replace(/^(tk|ig|fb|bili|rn|dy)_/i, '');
    const uname = matchedPost?.author?.username;
    if (matchedPost?.originalUrl && isSocialPageWatchUrl(matchedPost.originalUrl)) {
      targetUrl = matchedPost.originalUrl;
    } else if (uname && extId && !/^user_\d+$/i.test(uname) && rawSource === 'tiktok') {
      targetUrl = `https://www.tiktok.com/@${encodeURIComponent(uname)}/video/${encodeURIComponent(extId)}`;
    } else if (extId && /^\d{8,}$/.test(extId) && rawSource === 'tiktok') {
      targetUrl = `https://www.tiktok.com/v/${encodeURIComponent(extId)}.html`;
    }
  }

  if (!targetUrl) {
    return { commentsDisabled: false, items: [], nextCursor: null, hasMore: false, total: 0 };
  }

  try {
    const cursorVal = params.cursor ? String(params.cursor).trim() : '0';
    const data: any = await throttledTikWmFetchJson(
      `https://www.tikwm.com/api/comment/list?url=${encodeURIComponent(
        targetUrl
      )}&count=${count}&cursor=${encodeURIComponent(cursorVal)}`,
      { signal: AbortSignal.timeout(6500) }
    );
    const rawComments = Array.isArray(data?.data?.comments) ? data.data.comments : [];
    const mapTikComment = (c: any): SocialVideoCommentReply | null => {
      const text = String(c?.text || '').trim();
      if (!text) return null;
      const userObj = c?.user || {};
      const handle = String(userObj?.unique_id || '').trim();
      const displayName = String(userObj?.nickname || handle || 'Creator').trim();
      const createdSec = Number(c?.create_time || 0);
      const rawReplies = Array.isArray(c?.reply_comment) ? c.reply_comment : [];
      const replies = rawReplies
        .map(mapTikComment)
        .filter((x: any): x is SocialVideoCommentReply => Boolean(x));
      return {
        id: `soc_cmt_${String(c?.id || c?.cid || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)}`,
        authorName: displayName,
        authorUsername: handle || undefined,
        authorAvatar: String(userObj?.avatar || '') || undefined,
        authorChannelUrl: handle ? `https://www.tiktok.com/@${encodeURIComponent(handle)}` : undefined,
        text,
        likesCount: Number(c?.digg_count || 0),
        createdAt: createdSec > 0 ? new Date(createdSec * 1000).toISOString() : new Date().toISOString(),
        replyCount: Number(c?.reply_total || replies.length || 0),
        source: rawSource,
        replies,
      };
    };
    const items = rawComments
      .map(mapTikComment)
      .filter((x: any): x is SocialVideoCommentReply => Boolean(x));
    const hasMore = Boolean(data?.data?.hasMore && data?.data?.cursor && String(data.data.cursor) !== cursorVal);
    const nextCursor = hasMore ? String(data.data.cursor) : null;
    const total = Number(data?.data?.total || items.length);
    return { commentsDisabled: false, items, nextCursor, hasMore, total };
  } catch {
    return { commentsDisabled: false, items: [], nextCursor: null, hasMore: false, total: 0 };
  }
}

export function searchSocialDiscoveryPool(
  rawQuery: string,
  limit = 16
): { posts: Post[]; creators: SocialDiscoveryCreator[] } {
  hydrateSocialDiscoveryFromDiskOnce();
  const clean = String(rawQuery || '').trim().toLowerCase();
  if (!clean) return { posts: [], creators: [] };
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);

  const scoreText = (haystack: string): number => {
    const h = haystack.toLowerCase();
    if (h.includes(clean)) return 100;
    if (tokens.length === 0) return 0;
    let hits = 0;
    for (const t of tokens) {
      if (h.includes(t)) hits++;
    }
    return hits === tokens.length ? 60 : hits > 0 && tokens.length > 1 && hits >= Math.ceil(tokens.length * 0.6) ? hits * 15 : 0;
  };

  const scoredPosts: Array<{ post: Post; score: number }> = [];
  const seenPostIds = new Set<string>();
  const considerPost = (p: Post) => {
    if (!p?.id || seenPostIds.has(p.id)) return;
    if (p.mediaType === 'video' && (!p.mediaUrl || isServerNonPlayableMediaUrl(p.mediaUrl))) return;
    const text = `${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''} ${(p.hashtags || []).join(' ')}`;
    const sc = scoreText(text);
    if (sc > 0) {
      seenPostIds.add(p.id);
      scoredPosts.push({ post: p, score: sc });
    }
  };

  mixedSocialDiscoveryCache.posts.forEach(considerPost);
  for (const arr of persistentByAuthorKey.values()) {
    arr.forEach(considerPost);
  }
  scoredPosts.sort((a, b) => b.score - a.score);

  const scoredCreators: Array<{ creator: SocialDiscoveryCreator; score: number }> = [];
  const seenCr = new Set<string>();
  for (const c of mixedSocialDiscoveryCache.creators) {
    if (!c?.id || seenCr.has(c.id)) continue;
    const sc = scoreText(`${c.displayName} ${c.username} ${c.bio || ''}`);
    if (sc > 0) {
      seenCr.add(c.id);
      scoredCreators.push({ creator: c, score: sc });
    }
  }
  scoredCreators.sort((a, b) => b.score - a.score);

  return {
    posts: scoredPosts.slice(0, limit).map((x) => x.post),
    creators: scoredCreators.slice(0, limit).map((x) => x.creator),
  };
}

const socialLiveSearchCache = new Map<
  string,
  { fetchedAt: number; posts: Post[]; creators: SocialDiscoveryCreator[] }
>();
const socialLiveSearchInflight = new Map<
  string,
  Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }>
>();

export async function searchLiveSocialByQuery(
  rawQuery: string,
  limit = 21
): Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }> {
  const clean = String(rawQuery || '').trim();
  if (!clean) return { posts: [], creators: [] };
  const cacheKey = clean.toLowerCase();

  const cached = socialLiveSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) {
    return {
      posts: cached.posts.slice(0, limit),
      creators: cached.creators.slice(0, limit),
    };
  }

  const inflight = socialLiveSearchInflight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }> => {
    const poolLocal = searchSocialDiscoveryPool(clean, limit);
    const rawVideoRows: any[] = [];
    const matchedRawUsers: Array<{
      id: string;
      uniqueId: string;
      nickname: string;
      avatar: string;
      bio: string;
      followers: number;
      videoCount: number;
      verified: boolean;
    }> = [];

    // Call ONLY open TikWM endpoints independently so challenge latency never cancels user/search or embeds
    const tagCand = clean.replace(/\s+/g, '');
    const delayMs = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const raceCap = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

    const userPromise = raceCap(
      fastSearchTikWmJson(
        `https://www.tikwm.com/api/user/search?keywords=${encodeURIComponent(clean)}&count=14`,
        3800
      ),
      4000,
      null
    );

    const challengePromise = raceCap(
      (async () => {
        await delayMs(900);
        const chJson: any = await fastSearchTikWmJson(
          `https://www.tikwm.com/api/challenge/search?keywords=${encodeURIComponent(tagCand || clean)}&count=4`,
          1600
        );
        const list: any[] = Array.isArray(chJson?.data?.challenge_list) ? chJson.data.challenge_list : [];
        const topCh = list.find((c) => c?.id);
        if (!topCh?.id) return [] as any[];
        await delayMs(950);
        const postsJson: any = await fastSearchTikWmJson(
          `https://www.tikwm.com/api/challenge/posts?challenge_id=${encodeURIComponent(String(topCh.id))}&count=20`,
          1800
        );
        return Array.isArray(postsJson?.data?.videos) ? postsJson.data.videos : [];
      })(),
      4200,
      [] as any[]
    );

    // Wait for user/search (~1.5-3.5s) first, then assign 1:1:1 platforms and fetch embeds per platform in parallel!
    const userJson: any = await userPromise;
    const userList: any[] = Array.isArray(userJson?.data?.user_list) ? userJson.data.user_list : [];
    for (const entry of userList) {
      const u = entry?.user;
      const st = entry?.stats;
      const uniqueId = String(u?.uniqueId || '').trim();
      if (!uniqueId) continue;
      matchedRawUsers.push({
        id: String(u?.id || `sr_${uniqueId}`),
        uniqueId,
        nickname: String(u?.nickname || uniqueId).trim(),
        avatar: String(u?.avatarLarger || u?.avatarMedium || u?.avatarThumb || '').trim(),
        bio: String(u?.signature || '').trim(),
        followers: Number(st?.followerCount || u?.followerCount || 0),
        videoCount: Number(st?.videoCount || u?.videoCount || 0),
        verified: Boolean(u?.verified),
      });
    }

    // Search ONLY authentic creators per platform:
    // - TikWM user/search + challenge -> TikTok ONLY
    // - Threads/IG search -> Instagram ONLY
    // - Local Facebook pool -> Facebook ONLY
    const tkSearchedCreators: SocialDiscoveryCreator[] = [];
    const seenTkKeys = new Set<string>();
    for (const u of matchedRawUsers) {
      const k = u.uniqueId.toLowerCase();
      if (seenTkKeys.has(k) || /^user_\d+$/i.test(k)) continue;
      seenTkKeys.add(k);
      tkSearchedCreators.push({
        id: `tk_${u.id}`,
        source: 'tiktok',
        displayName: u.nickname,
        username: u.uniqueId,
        avatar: u.avatar,
        bio: u.bio,
        followersCount: u.followers,
        videoCount: u.videoCount,
        isVerified: u.verified,
      });
    }

    const pickedTikTokHandles = tkSearchedCreators
      .filter((c) => c.username && !c.username.includes(' '))
      .sort((a, b) => Number((b.videoCount || 0) > 0) - Number((a.videoCount || 0) > 0))
      .slice(0, 3)
      .map((c) => c.username);

    const embedRowsPromise: Promise<any[]> =
      pickedTikTokHandles.length > 0
        ? Promise.allSettled(
            pickedTikTokHandles.map(async (handle) => {
              const uMeta = matchedRawUsers.find((u) => u.uniqueId === handle);
              const r = await fetch(`https://www.tiktok.com/embed/@${encodeURIComponent(handle)}`, {
                headers: { 'User-Agent': REQUEST_UA, Accept: 'text/html' },
                signal: AbortSignal.timeout(2400),
              });
              if (!r.ok) return [] as any[];
              const html = await r.text();
              const m = html.match(/<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
              if (!m?.[1]) return [] as any[];
              const parsed = JSON.parse(m[1]);
              const dataMap = parsed?.source?.data || {};
              const entry: any = Object.values(dataMap).find(
                (v: any) => v && Array.isArray(v.videoList) && v.videoList.length > 0
              );
              const vList: any[] = Array.isArray(entry?.videoList) ? entry.videoList : [];
              return vList.slice(0, 4).map((v: any) => ({
                video_id: String(v?.id || ''),
                title: String(v?.desc || v?.title || `${uMeta?.nickname || handle} Video`),
                play: String(v?.playAddr || v?.video?.playAddr || ''),
                _resolveUrl: `https://www.tiktok.com/@${encodeURIComponent(handle)}/video/${encodeURIComponent(
                  String(v?.id || '')
                )}`,
                cover: String(v?.originCoverUrl || v?.coverUrl || v?.cover || ''),
                duration: Number(v?.duration || v?.video?.duration || 24),
                digg_count: Number(v?.diggCount || v?.stats?.diggCount || 0),
                comment_count: Number(v?.commentCount || v?.stats?.commentCount || 0),
                share_count: Number(v?.shareCount || v?.stats?.shareCount || 0),
                play_count: Number(v?.playCount || v?.stats?.playCount || 0),
                create_time: v?.createTime,
                author: {
                  id: uMeta?.id || handle,
                  unique_id: handle,
                  nickname: uMeta?.nickname || handle,
                  avatar: uMeta?.avatar || '',
                },
              }));
            })
          ).then((settled) => {
            const rows: any[] = [];
            for (const s of settled) {
              if (s.status === 'fulfilled' && Array.isArray(s.value)) rows.push(...s.value);
            }
            return rows;
          })
        : Promise.resolve([] as any[]);

    const igSearchPromise = raceCap(
      fetchThreadsHtml(`https://www.threads.net/search?q=${encodeURIComponent(clean)}&serp_type=default`, 4000).then(
        (html) =>
          html
            ? parseThreadsPageNodes(html, clean)
            : {
                posts: [] as Post[],
                creators: [] as SocialDiscoveryCreator[],
                byAuthorKey: new Map<string, Post[]>(),
                prewarmUrls: [] as string[],
              }
      ),
      4200,
      {
        posts: [] as Post[],
        creators: [] as SocialDiscoveryCreator[],
        byAuthorKey: new Map<string, Post[]>(),
        prewarmUrls: [] as string[],
      }
    );

    const biliSearchPromise = raceCap(
      fetchRealBilibiliDiscoveryVideos([clean]).catch(() => ({
        posts: [] as Post[],
        creators: [] as SocialDiscoveryCreator[],
        byAuthorKey: new Map<string, Post[]>(),
        prewarmUrls: [] as string[],
      })),
      4200,
      {
        posts: [] as Post[],
        creators: [] as SocialDiscoveryCreator[],
        byAuthorKey: new Map<string, Post[]>(),
        prewarmUrls: [] as string[],
      }
    );

    const [challengeRows, embedRows, igLiveRes, biliLiveRes] = await Promise.all([
      challengePromise,
      embedRowsPromise,
      igSearchPromise,
      biliSearchPromise,
    ]);

    const maxRaw = Math.max(challengeRows.length, embedRows.length);
    for (let i = 0; i < maxRaw; i++) {
      if (i < challengeRows.length) rawVideoRows.push(challengeRows[i]);
      if (i < embedRows.length) rawVideoRows.push(embedRows[i]);
    }

    const built = buildSocialPostsAndCreatorsFromRaw(rawVideoRows);
    const prewarmAll = [
      ...built.prewarmUrls,
      ...(igLiveRes.prewarmUrls || []),
      ...(biliLiveRes.prewarmUrls || []),
    ];
    if (prewarmAll.length > 0) {
      void prewarmStreamHeadsBatch(prewarmAll.slice(0, 8), 3);
    }

    // Merge built authentic TikTok + live authentic Instagram + Bilibili + local discovery matches
    const allSocialPosts: Post[] = [];
    const seenPostUids = new Set<string>();
    const addPost = (p: Post) => {
      if (!isAuthenticSocialPost(p)) return;
      const uid = `${p.source}:${String(p.externalId || p.id)}`;
      if (!uid || seenPostUids.has(uid)) return;
      seenPostUids.add(uid);
      allSocialPosts.push(p);
    };
    built.posts.forEach(addPost);
    igLiveRes.posts.forEach(addPost);
    biliLiveRes.posts.forEach(addPost);
    poolLocal.posts.forEach(addPost);

    const tkPosts = allSocialPosts.filter((p) => p.source === 'tiktok');
    const igPosts = allSocialPosts.filter((p) => p.source === 'instagram');
    const fbPosts = allSocialPosts.filter((p) => p.source === 'facebook');
    const rnPosts = allSocialPosts.filter((p) => p.source === 'rednote');
    const bbPosts = allSocialPosts.filter((p) => p.source === 'bilibili');
    const dyPosts = allSocialPosts.filter((p) => p.source === 'douyin');
    const balancedPosts: Post[] = [];
    const maxLen = Math.max(tkPosts.length, igPosts.length, fbPosts.length, rnPosts.length, bbPosts.length, dyPosts.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < tkPosts.length) balancedPosts.push(tkPosts[i]);
      if (i < igPosts.length) balancedPosts.push(igPosts[i]);
      if (i < fbPosts.length) balancedPosts.push(fbPosts[i]);
      if (i < rnPosts.length) balancedPosts.push(rnPosts[i]);
      if (i < bbPosts.length) balancedPosts.push(bbPosts[i]);
      if (i < dyPosts.length) balancedPosts.push(dyPosts[i]);
    }

    const mergedCreators: SocialDiscoveryCreator[] = [];
    const seenCId = new Set<string>();
    const addCr = (c: SocialDiscoveryCreator) => {
      if (!c?.username || /^user_\d+$/i.test(c.username)) return;
      const uk = `${c.source}:${(c.username || c.id).toLowerCase()}`;
      if (seenCId.has(uk)) return;
      seenCId.add(uk);
      mergedCreators.push(c);
    };
    tkSearchedCreators.forEach(addCr);
    igLiveRes.creators.forEach(addCr);
    biliLiveRes.creators.forEach(addCr);
    poolLocal.creators.forEach(addCr);
    built.creators.forEach(addCr);

    const tkCr = mergedCreators.filter((c) => c.source === 'tiktok');
    const igCr = mergedCreators.filter((c) => c.source === 'instagram');
    const fbCr = mergedCreators.filter((c) => c.source === 'facebook');
    const rnCr = mergedCreators.filter((c) => c.source === 'rednote');
    const bbCr = mergedCreators.filter((c) => c.source === 'bilibili');
    const dyCr = mergedCreators.filter((c) => c.source === 'douyin');
    const balancedCreators: SocialDiscoveryCreator[] = [];
    const maxCr = Math.max(tkCr.length, igCr.length, fbCr.length, rnCr.length, bbCr.length, dyCr.length);
    for (let i = 0; i < maxCr; i++) {
      if (i < tkCr.length) balancedCreators.push(tkCr[i]);
      if (i < igCr.length) balancedCreators.push(igCr[i]);
      if (i < fbCr.length) balancedCreators.push(fbCr[i]);
      if (i < rnCr.length) balancedCreators.push(rnCr[i]);
      if (i < bbCr.length) balancedCreators.push(bbCr[i]);
      if (i < dyCr.length) balancedCreators.push(dyCr[i]);
    }

    if (balancedPosts.length > 0 || balancedCreators.length > 0) {
      if (socialLiveSearchCache.size >= 80) {
        const oldest = socialLiveSearchCache.keys().next().value;
        if (oldest) socialLiveSearchCache.delete(oldest);
      }
      socialLiveSearchCache.set(cacheKey, {
        fetchedAt: Date.now(),
        posts: balancedPosts,
        creators: balancedCreators,
      });
    }

    return {
      posts: balancedPosts.slice(0, limit),
      creators: balancedCreators.slice(0, limit),
    };
  })().finally(() => {
    socialLiveSearchInflight.delete(cacheKey);
  });

  socialLiveSearchInflight.set(cacheKey, task);
  return task;
}

export async function searchSocialByPlatform(
  query: string,
  sourceFilter?: 'bilibili' | 'tiktok' | 'instagram' | 'facebook',
  limit = 24,
  preferredCountry?: string
): Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }> {
  hydrateSocialDiscoveryFromDiskOnce();
  const clean = String(query || '').trim();
  if (!clean) return { posts: [], creators: [] };
  const cleanLow = clean.toLowerCase();
  const tokens = cleanLow.split(/\s+/).filter((t) => t.length >= 2);
  const matchesQueryText = (hayRaw: string): boolean => {
    const hay = hayRaw.toLowerCase();
    if (hay.includes(cleanLow)) return true;
    return tokens.length > 0 && tokens.every((t) => hay.includes(t));
  };
  const matchesQuery = (p: Post): boolean =>
    matchesQueryText(`${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''} ${(p.hashtags || []).join(' ')}`);

  const outPosts: Post[] = [];
  const seenP = new Set<string>();
  const addPost = (p: Post) => {
    if (!isAuthenticSocialPost(p)) return;
    if (sourceFilter && p.source !== sourceFilter) return;
    const key = `${p.source}:${String(p.externalId || p.id)}`;
    if (seenP.has(key)) return;
    seenP.add(key);
    outPosts.push(p);
  };

  // 1. Check all existing caches with flexible token matching first
  for (const p of mixedSocialDiscoveryCache.posts) {
    if (matchesQuery(p)) addPost(p);
  }
  for (const bucket of perCountrySocialCache.values()) {
    for (const p of bucket.posts) {
      if (matchesQuery(p)) addPost(p);
    }
  }
  for (const arr of persistentByAuthorKey.values()) {
    for (const p of arr) {
      if (matchesQuery(p)) addPost(p);
    }
  }

  const outCreators: SocialDiscoveryCreator[] = [];
  const seenC = new Set<string>();
  const addCreator = (c: SocialDiscoveryCreator) => {
    if (!c?.username || /^user_\d+$/i.test(c.username)) return;
    if (sourceFilter && c.source !== sourceFilter) return;
    const k = `${c.source}:${c.username.toLowerCase()}`;
    if (seenC.has(k)) return;
    seenC.add(k);
    outCreators.push(c);
  };

  for (const c of mixedSocialDiscoveryCache.creators) {
    if (matchesQueryText(`${c.displayName} ${c.username} ${c.bio || ''}`)) {
      addCreator(c);
    }
  }
  for (const p of outPosts) {
    if (p.author?.username || p.author?.displayName) {
      addCreator({
        id: p.author.id,
        displayName: p.author.displayName,
        username: p.author.username || p.author.displayName,
        avatar: p.author.avatar || '',
        source: (p.source as SocialDiscoveryCreator['source']) || sourceFilter || 'tiktok',
        isVerified: p.author.isVerified,
      });
    }
  }

  // 2. Always run live platform search when either videos OR matching creators are scarce
  if (outPosts.length < 10 || outCreators.length < 5) {
    if (sourceFilter === 'bilibili') {
      const liveHdrs = await getBiliHeaders().catch(() => BILI_HEADERS);
      const [bbRes, biliUserJson] = await Promise.all([
        Promise.race([
          fetchRealBilibiliDiscoveryVideos([clean], true).catch(() => ({
            posts: [] as Post[],
            creators: [] as SocialDiscoveryCreator[],
            byAuthorKey: new Map<string, Post[]>(),
            prewarmUrls: [] as string[],
          })),
          new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[]; byAuthorKey: Map<string, Post[]>; prewarmUrls: string[] }>(
            (r) => setTimeout(() => r({ posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] }), 5000)
          ),
        ]),
        fetch(
          `https://api.bilibili.com/x/web-interface/search/type?search_type=bili_user&keyword=${encodeURIComponent(clean)}&page=1&page_size=12`,
          { headers: liveHdrs, signal: AbortSignal.timeout(3800) }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      const rawUsers: any[] = Array.isArray((biliUserJson as any)?.data?.result)
        ? (biliUserJson as any).data.result
        : [];
      for (const u of rawUsers) {
        const mid = String(u?.mid || '').trim();
        const uname = String(u?.uname || '').trim();
        if (!mid || !uname) continue;
        addCreator({
          id: `bili_${mid}`,
          displayName: uname,
          username: `bili_${mid}`,
          avatar: buildBiliImageProxyUrl(u?.upic ? (String(u.upic).startsWith('//') ? `https:${u.upic}` : u.upic) : ''),
          source: 'bilibili',
          bio: String(u?.usign || '').trim(),
          followersCount: Number(u?.fans || 0),
          videoCount: Number(u?.videos || 0),
          isVerified: Number(u?.official_verify?.type ?? -1) >= 0,
        });
      }
      if (bbRes.posts.length > 0) {
        mergeMultiPlatformSocialCache(bbRes.posts, bbRes.creators, bbRes.byAuthorKey, bbRes.prewarmUrls);
        bbRes.posts.forEach(addPost);
        bbRes.creators.forEach(addCreator);
      }
    } else if (sourceFilter === 'tiktok') {
      const tagCand = clean.replace(/\s+/g, '');
      const searchTikWmDirect = async (url: string, timeoutMs = 4500): Promise<any | null> => {
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, 1150));
          }
          try {
            const target = attempt % 2 === 0 ? url : url.replace('://www.tikwm.com/', '://tikwm.com/');
            const r = await fetch(target, {
              headers: { 'User-Agent': REQUEST_UA, Accept: 'application/json, text/plain, */*' },
              signal: AbortSignal.timeout(timeoutMs),
            });
            if (!r.ok) continue;
            const j: any = await r.json().catch(() => null);
            if (j && j.code === -1 && String(j.msg || '').toLowerCase().includes('limit')) {
              continue;
            }
            return j;
          } catch {
            // retry
          }
        }
        return null;
      };
      const tkTask = (async () => {
        const userJson = await searchTikWmDirect(
          `https://www.tikwm.com/api/user/search?keywords=${encodeURIComponent(clean)}&count=12`,
          4500
        );

        const searchedCreators: SocialDiscoveryCreator[] = [];
        const userList: any[] = Array.isArray((userJson as any)?.data?.user_list) ? (userJson as any).data.user_list : [];
        for (const entry of userList) {
          const u = entry?.user;
          const st = entry?.stats;
          const uniqueId = String(u?.uniqueId || '').trim();
          if (!uniqueId || /^user_\d+$/i.test(uniqueId)) continue;
          searchedCreators.push({
            id: `tk_${String(u?.id || uniqueId)}`,
            source: 'tiktok',
            displayName: String(u?.nickname || uniqueId).trim(),
            username: uniqueId,
            avatar: String(u?.avatarLarger || u?.avatarMedium || u?.avatarThumb || '').trim(),
            bio: String(u?.signature || '').trim(),
            followersCount: Number(st?.followerCount || u?.followerCount || 0),
            videoCount: Number(st?.videoCount || u?.videoCount || 0),
            isVerified: Boolean(u?.verified),
          });
        }

        const topHandles = searchedCreators.slice(0, 3).map((c) => c.username);
        if (topHandles.length === 0 && /^[a-z0-9._]{2,28}$/i.test(tagCand)) {
          topHandles.push(tagCand.toLowerCase());
        }

        const [embedLists, chPostsJson] = await Promise.all([
          Promise.all(
            topHandles.map(async (handle) => {
              const uMeta = searchedCreators.find((c) => c.username.toLowerCase() === handle.toLowerCase());
              const r = await fetch(`https://www.tiktok.com/embed/@${encodeURIComponent(handle)}`, {
                headers: { 'User-Agent': REQUEST_UA, Accept: 'text/html' },
                signal: AbortSignal.timeout(3500),
              }).catch(() => null);
              if (!r?.ok) return [] as any[];
              const html = await r.text().catch(() => '');
              const m = html.match(/<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
              if (!m?.[1]) return [] as any[];
              const parsed = JSON.parse(m[1]);
              const entry: any = Object.values(parsed?.source?.data || {}).find(
                (v: any) => v && Array.isArray(v.videoList) && v.videoList.length > 0
              );
              const vList: any[] = Array.isArray(entry?.videoList) ? entry.videoList : [];
              return vList.slice(0, 5).map((v: any) => ({
                video_id: String(v?.id || ''),
                title: String(v?.desc || v?.title || `${uMeta?.displayName || handle} Video`),
                play: String(v?.playAddr || v?.video?.playAddr || ''),
                _resolveUrl: `https://www.tiktok.com/@${encodeURIComponent(handle)}/video/${encodeURIComponent(String(v?.id || ''))}`,
                cover: String(v?.originCoverUrl || v?.coverUrl || v?.cover || ''),
                duration: Number(v?.duration || v?.video?.duration || 24),
                digg_count: Number(v?.diggCount || v?.stats?.diggCount || 0),
                comment_count: Number(v?.commentCount || v?.stats?.commentCount || 0),
                share_count: Number(v?.shareCount || v?.stats?.shareCount || 0),
                play_count: Number(v?.playCount || v?.stats?.playCount || 0),
                create_time: v?.createTime,
                author: {
                  id: uMeta?.id.replace(/^tk_/, '') || handle,
                  unique_id: handle,
                  nickname: uMeta?.displayName || handle,
                  avatar: uMeta?.avatar || '',
                },
              }));
            })
          ),
          (async () => {
            await new Promise((r) => setTimeout(r, 1100));
            const chJson = await searchTikWmDirect(
              `https://www.tikwm.com/api/challenge/search?keywords=${encodeURIComponent(tagCand || clean)}&count=4`,
              3800
            );
            const list: any[] = Array.isArray((chJson as any)?.data?.challenge_list) ? (chJson as any).data.challenge_list : [];
            const topCh = list.find((c) => c?.id);
            if (!topCh?.id) return null;
            await new Promise((r) => setTimeout(r, 1100));
            return searchTikWmDirect(
              `https://www.tikwm.com/api/challenge/posts?challenge_id=${encodeURIComponent(String(topCh.id))}&count=20`,
              3800
            );
          })(),
        ]);

        const chRows: any[] = Array.isArray((chPostsJson as any)?.data?.videos) ? (chPostsJson as any).data.videos : [];
        const combinedRows: any[] = [];
        for (const el of embedLists) combinedRows.push(...el);
        combinedRows.push(...chRows);
        const built = combinedRows.length > 0 ? buildSocialPostsAndCreatorsFromRaw(combinedRows) : { posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] };
        return {
          posts: built.posts,
          creators: [...searchedCreators, ...built.creators],
        };
      })();
      const tkRes = await Promise.race([
        tkTask.catch(() => ({ posts: [] as Post[], creators: [] as SocialDiscoveryCreator[] })),
        new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }>((r) =>
          setTimeout(() => r({ posts: [], creators: [] }), 11500)
        ),
      ]);
      const tkPostsOnly = tkRes.posts.filter((p) => p.source === 'tiktok');
      tkRes.creators.forEach(addCreator);
      if (tkPostsOnly.length > 0) {
        mergeMultiPlatformSocialCache(tkPostsOnly, tkRes.creators, new Map(), []);
        tkPostsOnly.forEach(addPost);
      }
    } else if (sourceFilter === 'instagram') {
      const igRes = await Promise.race([
        fetchRealInstagramDiscoveryVideos([clean, `${clean} reels`], preferredCountry).catch(() => ({
          posts: [] as Post[],
          creators: [] as SocialDiscoveryCreator[],
          byAuthorKey: new Map<string, Post[]>(),
          prewarmUrls: [] as string[],
        })),
        new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[]; byAuthorKey: Map<string, Post[]>; prewarmUrls: string[] }>(
          (r) => setTimeout(() => r({ posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] }), 5000)
        ),
      ]);
      if (igRes.posts.length > 0) {
        mergeMultiPlatformSocialCache(igRes.posts, igRes.creators, igRes.byAuthorKey, igRes.prewarmUrls);
        igRes.posts.forEach(addPost);
        igRes.creators.forEach(addCreator);
      }
    } else if (sourceFilter === 'facebook') {
      const targetSlug = `watch/search/?q=${encodeURIComponent(clean)}`;
      // Also resolve direct Facebook page if query matches a slug or featured cricketer/creator
      const directSlugCand = clean.replace(/^@/, '').replace(/\s+/g, '');
      const matchedFeaturedSlug =
        FB_FEATURED_CREATOR_SLUGS.find((s) => s.toLowerCase().includes(cleanLow.replace(/\s+/g, ''))) ||
        (/^[a-zA-Z0-9.]{3,36}$/.test(directSlugCand) ? directSlugCand : '');

      const [fbRes, fbPageRes] = await Promise.all([
        Promise.race([
          fetchRealFacebookDiscoveryVideos(targetSlug, false, preferredCountry).catch(() => ({
            posts: [] as Post[],
            creators: [] as SocialDiscoveryCreator[],
            byAuthorKey: new Map<string, Post[]>(),
            prewarmUrls: [] as string[],
          })),
          new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[]; byAuthorKey: Map<string, Post[]>; prewarmUrls: string[] }>(
            (r) => setTimeout(() => r({ posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] }), 5200)
          ),
        ]),
        matchedFeaturedSlug
          ? Promise.race([
              fetchRealFacebookDiscoveryVideos(matchedFeaturedSlug, false, preferredCountry).catch(() => ({
                posts: [] as Post[],
                creators: [] as SocialDiscoveryCreator[],
                byAuthorKey: new Map<string, Post[]>(),
                prewarmUrls: [] as string[],
              })),
              new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[]; byAuthorKey: Map<string, Post[]>; prewarmUrls: string[] }>(
                (r) => setTimeout(() => r({ posts: [], creators: [], byAuthorKey: new Map(), prewarmUrls: [] }), 4500)
              ),
            ])
          : Promise.resolve({ posts: [] as Post[], creators: [] as SocialDiscoveryCreator[], byAuthorKey: new Map<string, Post[]>(), prewarmUrls: [] as string[] }),
      ]);

      const mergedFbPosts = [...fbPageRes.posts, ...fbRes.posts];
      const mergedFbCreators = [...fbPageRes.creators, ...fbRes.creators];
      if (mergedFbPosts.length > 0) {
        mergeMultiPlatformSocialCache(mergedFbPosts, mergedFbCreators, new Map(), [...fbPageRes.prewarmUrls, ...fbRes.prewarmUrls]);
        const strictFb = mergedFbPosts.filter(matchesQuery);
        strictFb.forEach(addPost);
        if (outPosts.length < 14) {
          mergedFbPosts.forEach(addPost);
        }
      }
      mergedFbCreators.forEach(addCreator);
    } else {
      const liveRes = await Promise.race([
        searchLiveSocialByQuery(clean, limit).catch(() => ({
          posts: [] as Post[],
          creators: [] as SocialDiscoveryCreator[],
        })),
        new Promise<{ posts: Post[]; creators: SocialDiscoveryCreator[] }>((r) =>
          setTimeout(() => r({ posts: [], creators: [] }), 5200)
        ),
      ]);
      if (liveRes.posts.length > 0) {
        mergeMultiPlatformSocialCache(liveRes.posts, liveRes.creators, new Map(), []);
        liveRes.posts.forEach(addPost);
        liveRes.creators.forEach(addCreator);
      }
    }
  }

  return {
    posts: outPosts.slice(0, limit),
    creators: outCreators.slice(0, limit),
  };
}

export function prewarmSocialDiscoveryAtBoot(defaultCountry = 'BD'): void {
  hydrateSocialDiscoveryFromDiskOnce();
  void fetchMixedSocialDiscoveryFeed(defaultCountry)
    .then(() => expandMixedSocialDiscoveryPool())
    .catch(() => undefined);
}

export interface ResolvedCreatorLinkMeta {
  source: 'tiktok' | 'instagram' | 'facebook' | 'bilibili' | 'rednote' | 'douyin';
  creatorId: string;
  displayName: string;
  username: string;
  avatar: string;
  channelUrl: string;
}

export async function resolveSocialCreatorByLink(rawInput: string): Promise<ResolvedCreatorLinkMeta | null> {
  const input = String(rawInput || '').trim();
  if (!input || !looksLikeUrl(input)) return null;
  let finalUrl = input;

  // Follow short redirect URLs (vt.tiktok.com, vm.tiktok.com, b23.tv, fb.watch, fb.com, l.facebook.com, facebook.com/share, instagr.am)
  try {
    const preParsed = new URL(input);
    const host = preParsed.hostname.toLowerCase();
    if (host === 'l.facebook.com' || host === 'lm.facebook.com') {
      const uTarget = preParsed.searchParams.get('u');
      if (uTarget && looksLikeUrl(uTarget)) finalUrl = uTarget;
    } else if (
      host.includes('vt.tiktok.com') ||
      host.includes('vm.tiktok.com') ||
      host === 'b23.tv' ||
      host === 'fb.watch' ||
      host === 'fb.com' ||
      host === 'instagr.am' ||
      host === 'xhslink.com' ||
      ((host.includes('facebook.com') || host.includes('fb.com')) && preParsed.pathname.startsWith('/share/'))
    ) {
      const r = await fetch(input, {
        headers: { 'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' },
        redirect: 'follow',
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (r?.url && looksLikeUrl(r.url) && !r.url.includes('/login')) finalUrl = r.url;
    }
  } catch {
    // keep input
  }

  let parsed: URL;
  try {
    parsed = new URL(finalUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // 1. Bilibili creator space OR video URL
  if (host.includes('bilibili.com')) {
    const spaceMatch = finalUrl.match(/space\.bilibili\.com\/(\d+)/i);
    if (spaceMatch?.[1]) {
      const mid = spaceMatch[1];
      const profile = await fetchSocialCreatorProfileAndVideos({
        source: 'bilibili',
        userId: `bili_${mid}`,
        username: `bili_${mid}`,
      });
      return {
        source: 'bilibili',
        creatorId: profile.creator.id || `bili_${mid}`,
        displayName: profile.creator.displayName || `Bilibili ${mid}`,
        username: profile.creator.username || `bili_${mid}`,
        avatar: profile.creator.avatar || '',
        channelUrl: `https://space.bilibili.com/${mid}`,
      };
    }
    const bvMatch = finalUrl.match(/(BV[0-9A-Za-z]+)/i);
    if (bvMatch?.[1]) {
      try {
        const liveHeaders = await getBiliHeaders();
        const r = await fetch(
          `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvMatch[1])}`,
          { headers: liveHeaders, signal: AbortSignal.timeout(4500) }
        );
        if (r.ok) {
          const j: any = await r.json().catch(() => null);
          const owner = j?.data?.owner;
          const mid = String(owner?.mid || '').trim();
          if (mid) {
            return {
              source: 'bilibili',
              creatorId: `bili_${mid}`,
              displayName: String(owner?.name || `Bilibili ${mid}`).trim(),
              username: `bili_${mid}`,
              avatar: buildBiliImageProxyUrl(owner?.face || ''),
              channelUrl: `https://space.bilibili.com/${mid}`,
            };
          }
        }
      } catch {
        // fallback below
      }
    }
    return null;
  }

  // 2. TikTok profile OR video URL
  if (host.includes('tiktok.com')) {
    const handleMatch = pathname.match(/\/@([A-Za-z0-9._-]+)/);
    let username = handleMatch?.[1] || '';
    if (!username) {
      const resolved = await resolveSocialMediaVideo(finalUrl).catch(() => null);
      if (resolved?.author) {
        username = resolved.author.replace(/^@/, '').replace(/\s+/g, '');
        return {
          source: 'tiktok',
          creatorId: `tk_${username}`,
          displayName: resolved.author,
          username,
          avatar: resolved.authorAvatar || '',
          channelUrl: `https://www.tiktok.com/@${encodeURIComponent(username)}`,
        };
      }
      return null;
    }
    const profile = await fetchSocialCreatorProfileAndVideos({
      source: 'tiktok',
      username,
    });
    return {
      source: 'tiktok',
      creatorId: profile.creator.id || `tk_${username}`,
      displayName: profile.creator.displayName || `@${username}`,
      username: profile.creator.username || username,
      avatar: profile.creator.avatar || '',
      channelUrl: `https://www.tiktok.com/@${encodeURIComponent(profile.creator.username || username)}`,
    };
  }

  // 3. Instagram profile, Reel, or Post URL
  if (host.includes('instagram.com') || host.includes('threads.net')) {
    const reserved = new Set(['reel', 'reels', 'p', 'tv', 'stories', 'explore', 'accounts', 'direct']);
    const firstSeg = pathname.split('/').filter(Boolean)[0]?.replace(/^@/, '') || '';
    let username = firstSeg && !reserved.has(firstSeg.toLowerCase()) ? firstSeg : '';
    let avatar = '';
    let displayName = '';

    if (!username) {
      const html = await fetch(finalUrl, {
        headers: { 'User-Agent': DESKTOP_CHROME_UA, Accept: 'text/html' },
        signal: AbortSignal.timeout(4500),
      })
        .then((r) => (r.ok ? r.text() : ''))
        .catch(() => '');
      const ownerM =
        html.match(/"owner"\s*:\s*\{[^}]*"username"\s*:\s*"([^"]+)"/) ||
        html.match(/instagram\.com\/([A-Za-z0-9._]+)\/(?:reel|p)\//) ||
        html.match(/on Instagram:\s*"[^"]*"/i);
      const titleHandle = html.match(/<title[^>]*>([^<(]+)\(@([A-Za-z0-9._]+)\)/i);
      username = ownerM?.[1] || titleHandle?.[2] || '';
      displayName = titleHandle?.[1]?.trim() || '';
      if (!username) {
        const resolved = await resolveSocialMediaVideo(finalUrl).catch(() => null);
        if (resolved?.author) {
          username = resolved.author.replace(/^@/, '').replace(/\s+/g, '');
          displayName = resolved.author;
          avatar = resolved.authorAvatar || '';
        }
      }
    }
    if (!username) return null;
    const profile = await fetchSocialCreatorProfileAndVideos({
      source: 'instagram',
      username,
      displayName: displayName || undefined,
      avatar: avatar || undefined,
    });
    return {
      source: 'instagram',
      creatorId: profile.creator.id || `ig_${username}`,
      displayName: profile.creator.displayName || displayName || `@${username}`,
      username: profile.creator.username || username,
      avatar: profile.creator.avatar || avatar || '',
      channelUrl: `https://www.instagram.com/${encodeURIComponent(profile.creator.username || username)}/`,
    };
  }

  // 4. Facebook Page, Profile, Share, Reel, or Video URL
  if (host.includes('facebook.com') || host.includes('fb.com') || host.includes('fb.watch')) {
    const reserved = new Set([
      'watch',
      'reel',
      'reels',
      'videos',
      'share',
      'story.php',
      'permalink.php',
      'photo',
      'photo.php',
      'groups',
      'events',
      'marketplace',
      'gaming',
      'live',
      'people',
      'pages',
      'hashtag',
      'search',
      'login',
    ]);
    const segs = pathname.split('/').filter(Boolean);
    let pageSlug = '';
    let fallbackDisplayName = '';
    let fallbackAvatar = '';

    if (segs[0] === 'profile.php') {
      pageSlug = parsed.searchParams.get('id') || '';
    } else if ((segs[0] === 'people' || segs[0] === 'pages') && segs[2]) {
      pageSlug = segs[2];
      fallbackDisplayName = decodeURIComponent(segs[1] || '').replace(/[-_]+/g, ' ').trim();
    } else if (segs[0] === 'groups' && segs[1]) {
      pageSlug = segs[1];
    } else if (segs[0] && !reserved.has(segs[0].toLowerCase())) {
      pageSlug = decodeURIComponent(segs[0]);
    }

    // Check desktop + externalhit metadata when URL is /reel/..., /watch/?v=..., /share/..., or we want display name/avatar
    if (!pageSlug || /^\d+$/.test(pageSlug) || segs[0] === 'share') {
      const targetMetaUrl = finalUrl.replace(/^(https?:\/\/)(?:m|mbasic)\.(facebook\.com)/i, '$1www.$2');
      const [extHtml, deskHtml] = await Promise.all([
        fetch(targetMetaUrl, {
          headers: { 'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', Accept: 'text/html' },
          redirect: 'follow',
          signal: AbortSignal.timeout(4500),
        })
          .then((r) => (r.ok ? r.text() : ''))
          .catch(() => ''),
        !pageSlug
          ? fetch(targetMetaUrl, {
              headers: { 'User-Agent': DESKTOP_CHROME_UA, Accept: 'text/html' },
              redirect: 'follow',
              signal: AbortSignal.timeout(4500),
            })
              .then((r) => (r.ok ? r.text() : ''))
              .catch(() => '')
          : Promise.resolve(''),
      ]);

      const combinedHtml = `${extHtml}\n${deskHtml}`;
      const ogUrl =
        combinedHtml.match(/property="og:url"\s+content="([^"]+)"/i)?.[1] ||
        combinedHtml.match(/content="([^"]+)"\s+property="og:url"/i)?.[1] ||
        '';
      const ogTitleRaw =
        combinedHtml.match(/property="og:title"\s+content="([^"]+)"/i)?.[1] ||
        combinedHtml.match(/content="([^"]+)"\s+property="og:title"/i)?.[1] ||
        combinedHtml.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
        '';
      const ogImgRaw =
        combinedHtml.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] ||
        combinedHtml.match(/content="([^"]+)"\s+property="og:image"/i)?.[1] ||
        '';
      const cleanOgTitle = decodeHtmlEntities(ogTitleRaw)
        .replace(/\s*\|\s*Facebook.*$/i, '')
        .replace(/\s*-\s*Facebook.*$/i, '')
        .trim();
      const isGenericFbWall =
        !cleanOgTitle ||
        /log\s*in|sign\s*up|create\s+an\s+account|page\s+isn'?t\s+available|content\s+isn'?t\s+available/i.test(cleanOgTitle) ||
        /^(?:error|facebook(?:\s+watch)?|watch|reels|page\s+not\s+found)$/i.test(cleanOgTitle);
      if (!isGenericFbWall) {
        fallbackDisplayName = cleanOgTitle;
      }
      if (ogImgRaw) {
        const decImg = decodeHtmlEntities(ogImgRaw);
        fallbackAvatar = buildFbImageProxyUrl(decImg) || decImg;
      }

      if (ogUrl && ogUrl.includes('facebook.com')) {
        try {
          const ogParsed = new URL(decodeHtmlEntities(ogUrl));
          const ogSegs = ogParsed.pathname.split('/').filter(Boolean);
          if (ogSegs[0] === 'profile.php' && ogParsed.searchParams.get('id')) {
            pageSlug = ogParsed.searchParams.get('id') || pageSlug;
          } else if (ogSegs[0] && !reserved.has(ogSegs[0].toLowerCase())) {
            pageSlug = decodeURIComponent(ogSegs[0]);
          }
        } catch {
          // ignore
        }
      }

      if (!pageSlug) {
        const canonicalM = combinedHtml.match(
          /https?:\\?\/\\?\/(?:www|m)\.facebook\.com\\?\/([^/?#"\\]+)\\?\/(?:videos|reel|posts|photos)/i
        );
        const slugCand = canonicalM?.[1] ? decodeURIComponent(canonicalM[1]) : '';
        if (slugCand && !reserved.has(slugCand.toLowerCase())) {
          pageSlug = slugCand;
        }
      }

      if (!pageSlug) {
        const ownerSec =
          combinedHtml.match(/"(?:owner|owning_profile|video_owner)"\s*:\s*\{([\s\S]{1,800}?)\}/)?.[1] ||
          combinedHtml.match(/"actors"\s*:\s*\[\s*\{([\s\S]{1,800}?)\}/)?.[1] ||
          '';
        const oName = ownerSec.match(/"name"\s*:\s*"([^"]+)"/)?.[1] || '';
        const oId = ownerSec.match(/"id"\s*:\s*"([^"]+)"/)?.[1] || '';
        const oAv = ownerSec.match(/"profile_pictu(?:re|res?)"\s*:\s*\{[^}]*"uri"\s*:\s*"([^"]+)"/)?.[1] || '';
        if (oId || oName) {
          pageSlug = oId || oName.replace(/\s+/g, '');
          if (oName) fallbackDisplayName = oName;
          if (oAv) {
            const dec = oAv.replace(/\\\//g, '/');
            fallbackAvatar = buildFbImageProxyUrl(dec) || dec;
          }
        }
      }

      if (!pageSlug && (parsed.searchParams.get('v') || segs[1])) {
        const vidKey = parsed.searchParams.get('v') || segs[1];
        const fbDirect = await resolveFbVideoMp4WithClipto(finalUrl).catch(() => null);
        if (fallbackDisplayName || fbDirect) {
          pageSlug = `fb_vid_${vidKey}`;
        }
      }
    }

    if (!pageSlug) return null;
    const isGenericFbName = (n?: string) =>
      !n ||
      /log\s*in|sign\s*up|create\s+an\s+account|page\s+isn'?t\s+available|content\s+isn'?t\s+available/i.test(n) ||
      /^(?:facebook(?:\s+watch)?|watch|reels|error)$/i.test(n.trim());
    const formattedSlugName = /^\d+$/.test(pageSlug)
      ? `Facebook User ${pageSlug}`
      : pageSlug.replace(/[._-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    const safeFallbackName = !isGenericFbName(fallbackDisplayName)
      ? fallbackDisplayName
      : formattedSlugName || pageSlug;
    try {
      const profile = await fetchSocialCreatorProfileAndVideos({
        source: 'facebook',
        username: pageSlug,
        displayName: safeFallbackName || undefined,
        avatar: fallbackAvatar || undefined,
      });
      return {
        source: 'facebook',
        creatorId: profile.creator.id || `fb_${pageSlug}`,
        displayName: !isGenericFbName(profile.creator.displayName)
          ? profile.creator.displayName
          : safeFallbackName,
        username: profile.creator.username || pageSlug,
        avatar: profile.creator.avatar || fallbackAvatar || '',
        channelUrl: /^\d+$/.test(pageSlug)
          ? `https://www.facebook.com/profile.php?id=${pageSlug}`
          : `https://www.facebook.com/${encodeURIComponent(profile.creator.username || pageSlug)}`,
      };
    } catch {
      return {
        source: 'facebook',
        creatorId: `fb_${pageSlug}`,
        displayName: safeFallbackName,
        username: pageSlug,
        avatar: fallbackAvatar || '',
        channelUrl: /^\d+$/.test(pageSlug)
          ? `https://www.facebook.com/profile.php?id=${pageSlug}`
          : `https://www.facebook.com/${encodeURIComponent(pageSlug)}`,
      };
    }
  }

  // 5. RedNote / XiaoHongShu profile or post URL
  if (host.includes('xiaohongshu.com') || host.includes('xhslink.com')) {
    const segs = pathname.split('/').filter(Boolean);
    const uid = segs[0] === 'user' && segs[1] === 'profile' && segs[2] ? segs[2] : segs[segs.length - 1] || '';
    if (uid) {
      return {
        source: 'rednote',
        creatorId: `rn_${uid}`,
        displayName: `RedNote ${uid.slice(0, 8)}`,
        username: uid,
        avatar: '',
        channelUrl: `https://www.xiaohongshu.com/user/profile/${encodeURIComponent(uid)}`,
      };
    }
  }

  // 6. Douyin profile or video URL
  if (host.includes('douyin.com')) {
    const segs = pathname.split('/').filter(Boolean);
    const uid = segs[0] === 'user' && segs[1] ? segs[1] : segs[segs.length - 1] || '';
    if (uid) {
      return {
        source: 'douyin',
        creatorId: `dy_${uid}`,
        displayName: `Douyin ${uid.slice(0, 10)}`,
        username: uid,
        avatar: '',
        channelUrl: `https://www.douyin.com/user/${encodeURIComponent(uid)}`,
      };
    }
  }

  return null;
}



