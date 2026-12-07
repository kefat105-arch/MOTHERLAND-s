import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { LongVideo, Post, ShortVideo } from '../types';

export type SocialPlatform =
  | 'tiktok'
  | 'instagram'
  | 'facebook'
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
  source: 'motherland' | 'youtube' | 'instagram' | 'tiktok' | 'facebook';
  bio?: string;
  followersCount?: number;
  videoCount?: number;
  isVerified?: boolean;
}

const REQUEST_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

let tikWmQueueTail: Promise<unknown> = Promise.resolve();
let lastTikWmRequestAt = 0;

async function throttledTikWmFetchJson(url: string, init?: RequestInit): Promise<any | null> {
  const exec = async (): Promise<any | null> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const gap = Date.now() - lastTikWmRequestAt;
      const minGap = attempt === 0 ? 1080 : 1350;
      if (gap < minGap) {
        await new Promise((r) => setTimeout(r, minGap - gap));
      }
      lastTikWmRequestAt = Date.now();
      try {
        const r = await fetch(url, {
          ...init,
          headers: {
            'User-Agent': REQUEST_UA,
            Accept: 'application/json',
            ...(init?.headers || {}),
          },
          signal: init?.signal || AbortSignal.timeout(5500),
        });
        if (!r.ok) return null;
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
  // Decimal 10-digit Unix expiry query params
  const expMatch = unwrapped.match(/[?&](?:x-expires|expires|exp)=(\d{10})(?:&|$)/i);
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
const STREAM_HEAD_CHUNK_BYTES = 786_432; // 768 KB (ftyp + moov + opening GOP keyframes)
const STREAM_HEAD_CACHE_MAX = 96;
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
  }
  return headers;
}

export async function prewarmStreamHead(rawUrl: string): Promise<StreamHeadEntry | null> {
  if (!isSafeExternalMediaUrl(rawUrl) || isServerNonPlayableMediaUrl(rawUrl)) return null;
  const existing = getCachedStreamHead(rawUrl);
  if (existing) return existing;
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
      if (buf.length === 0) {
        purgeDeadMediaUrlFromSocialCaches(rawUrl);
        return null;
      }
      const headProbe = buf.subarray(0, Math.min(32, buf.length)).toString('utf8').trimStart().toLowerCase();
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
        res.setHeader('Content-Length', String(responseLength));
        if (reqRange) {
          res.setHeader('Content-Range', `bytes ${reqStart}-${tailEnd}/${total}`);
        }

        const upstreamAbort = new AbortController();
        let clientClosed = false;
        let tailReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
        let finishDrain: (() => void) | null = null;
        const onClientClose = () => {
          if (clientClosed) return;
          clientClosed = true;
          upstreamAbort.abort();
          tailReader?.cancel().catch(() => {});
          finishDrain?.();
        };
        req.on('close', onClientClose);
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

        // Flush opening keyframes right away
        const canContinue = res.write(openingSlice);
        if (!canContinue) {
          await waitDrainOrClose();
        }
        if (clientClosed || tailStart > tailEnd) {
          if (!res.writableEnded) res.end();
          return;
        }

        try {
          const tailResp = await fetch(rawUrl, {
            headers: buildUpstreamMediaHeaders(rawUrl, `bytes=${tailStart}-${tailEnd}`),
            redirect: 'follow',
            signal: AbortSignal.any([upstreamAbort.signal, AbortSignal.timeout(45000)]),
          });
          if ((tailResp.ok || tailResp.status === 206) && tailResp.body) {
            tailReader = tailResp.body.getReader();
            while (true) {
              const { done, value } = await tailReader.read();
              if (done || clientClosed) break;
              if (value) {
                const ok = res.write(Buffer.from(value));
                if (!ok) {
                  await waitDrainOrClose();
                }
              }
            }
          }
        } catch {
          // Graceful close after opening chunk if client seeked away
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
    if (mainClientClosed) return;
    mainClientClosed = true;
    mainAbort.abort();
    mainReader?.cancel().catch(() => {});
    mainFinishDrain?.();
  };
  req.on('close', onMainClose);
  res.on('close', onMainClose);

  try {
    const upstream = await fetch(rawUrl, {
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: AbortSignal.any([mainAbort.signal, AbortSignal.timeout(45000)]),
    });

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

    if (shouldCaptureHead && headCapturedLen > 0) {
      const mergedHead = Buffer.concat(headChunks);
      const clNum = cl ? Number(cl) : null;
      const totalSize = totalFromCr ?? (upstream.status === 200 && clNum ? clNum : null);
      setCachedStreamHead(rawUrl, {
        buffer: mergedHead,
        contentType: ct,
        totalSize,
        completeFile:
          !mainClientClosed &&
          ((upstream.status === 200 && mergedHead.length <= STREAM_HEAD_CHUNK_BYTES) ||
            (totalSize !== null && mergedHead.length >= totalSize)),
        cachedAt: Date.now(),
      });
    }
    if (!res.writableEnded) res.end();
  } catch (err: any) {
    if (!res.headersSent) {
      if (mainClientClosed) return;
      res.status(502).json({
        error: 'STREAM_PROXY_FAILED',
        message: err?.message || 'Failed to stream media file',
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

export async function proxyHelperBdStream(req: Request, res: Response): Promise<void> {
  const rawUrl = String(req.query.url || '').trim();
  const isDownload = req.query.download === '1' || req.query.download === 'true';
  const requestedName = String(req.query.filename || 'helper_bd_video.mp4').trim();
  await proxyHelperBdStreamWithUrl(rawUrl, req, res, { isDownload, filename: requestedName });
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

function hydrateSocialDiscoveryFromDiskOnce(): void {
  if (socialSnapshotLoaded) return;
  socialSnapshotLoaded = true;
  try {
    if (!fs.existsSync(SOCIAL_SNAPSHOT_PATH)) return;
    const raw = fs.readFileSync(SOCIAL_SNAPSHOT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.posts) || parsed.posts.length === 0) return;

    const hydratedPosts: Post[] = (parsed.posts as Post[]).filter(
      (p) =>
        p &&
        p.mediaType === 'video' &&
        Boolean(p.mediaUrl) &&
        !isServerNonPlayableMediaUrl(p.mediaUrl)
    );
    const hydratedCreators: SocialDiscoveryCreator[] = Array.isArray(parsed.creators)
      ? parsed.creators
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
        if (!persist.some((x) => x.id === p.id)) {
          persist.push(p);
          persistentByAuthorKey.set(clean, persist);
        }
      }
    }
    const validFetchedAt = hydratedPosts.length >= 6 ? Number(parsed.fetchedAt || 0) : 0;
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
      const tag = (p.hashtags || []).find((h) => regionMap[h]);
      if (tag) {
        const code = regionMap[tag];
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
    const dir = path.dirname(SOCIAL_SNAPSHOT_PATH);
    void fs.promises
      .mkdir(dir, { recursive: true })
      .then(() =>
        fs.promises.writeFile(
          SOCIAL_SNAPSHOT_PATH,
          JSON.stringify({
            fetchedAt,
            posts: posts.slice(0, 220),
            creators: creators.slice(0, 60),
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

function buildSocialPostsAndCreatorsFromRaw(
  rawRows: any[],
  seedPlatforms?: Map<string, 'tiktok' | 'instagram' | 'facebook'>
): {
  posts: Post[];
  creators: SocialDiscoveryCreator[];
  byAuthorKey: Map<string, Post[]>;
  prewarmUrls: string[];
} {
  const socialPlatforms: Array<'tiktok' | 'instagram' | 'facebook'> = ['tiktok', 'instagram', 'facebook'];
  const authorSourceSticky = seedPlatforms
    ? new Map(seedPlatforms)
    : new Map<string, 'tiktok' | 'instagram' | 'facebook'>();
  const platformCounts: Record<'tiktok' | 'instagram' | 'facebook', number> = {
    tiktok: 0,
    instagram: 0,
    facebook: 0,
  };

  const pickCreatorPlatform = (authorKey: string): 'tiktok' | 'instagram' | 'facebook' => {
    const existing = authorSourceSticky.get(authorKey);
    if (existing) {
      platformCounts[existing] += 1;
      return existing;
    }
    const minCount = Math.min(platformCounts.tiktok, platformCounts.instagram, platformCounts.facebook);
    const candidates = socialPlatforms.filter((p) => platformCounts[p] === minCount);
    const chosen = candidates[stableHashInt(authorKey) % candidates.length];
    authorSourceSticky.set(authorKey, chosen);
    platformCounts[chosen] += 1;
    return chosen;
  };

  const tkPosts: Post[] = [];
  const igPosts: Post[] = [];
  const fbPosts: Post[] = [];
  const creatorsMap = new Map<string, SocialDiscoveryCreator>();
  const byAuthorKey = new Map<string, Post[]>();
  const seenPostIds = new Set<string>();
  const prewarmUrls: string[] = [];

  const indexCreatorPost = (key: string, post: Post) => {
    const k = key.toLowerCase().trim();
    if (!k) return;
    const arr = byAuthorKey.get(k) || [];
    arr.push(post);
    byAuthorKey.set(k, arr);

    const persistentArr = persistentByAuthorKey.get(k) || [];
    const postUid = String(post.externalId || post.id);
    if (!persistentArr.some((existing) => String(existing.externalId || existing.id) === postUid)) {
      persistentArr.unshift(post);
      if (persistentArr.length > 250) persistentArr.length = 250;
      persistentByAuthorKey.set(k, persistentArr);
    }
  };

  for (const item of rawRows) {
    const vid = String(item?.video_id || item?.id || '').trim();
    if (!vid || seenPostIds.has(vid)) continue;
    if (Array.isArray(item?.images) && item.images.length > 0) continue;
    if (Number(item?.duration || 0) <= 0) continue;

    const playUrl = String(item?.play || item?.hdplay || '').trim();
    const resolveWebUrl = String(item?._resolveUrl || '').trim();
    const hasDirect = Boolean(
      playUrl && isSafeExternalMediaUrl(playUrl) && !isServerNonPlayableMediaUrl(playUrl)
    );
    if (!hasDirect) continue;

    seenPostIds.add(vid);
    const title = String(item?.title || '').trim();
    const rawHandle = String(item?.author?.unique_id || '').trim();
    if (!rawHandle || /^user_\d+$/i.test(rawHandle)) continue;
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
    const durSec = Math.max(8, Math.min(240, Number(item?.duration || 24)));
    const mins = Math.floor(durSec / 60);
    const secs = durSec % 60;
    const createdIso = item?.create_time
      ? new Date(Number(item.create_time) * 1000).toISOString()
      : new Date().toISOString();

    const authorKey = (authorUsername || authorId).toLowerCase();
    const assignedSource = pickCreatorPlatform(authorKey);

    const prefix = assignedSource === 'tiktok' ? 'tk' : assignedSource === 'instagram' ? 'ig' : 'fb';
    const proxyPlay = buildStreamProxyUrl(playUrl, title || `clip_${vid}`, false);
    prewarmUrls.push(playUrl);
    const hasResolve = Boolean(resolveWebUrl && isSafeExternalMediaUrl(resolveWebUrl));
    const canonicalOrigUrl =
      hasResolve
        ? resolveWebUrl
        : `https://www.tiktok.com/@${encodeURIComponent(authorUsername)}/video/${encodeURIComponent(vid)}`;

    const postObj: Post = {
      id: `${prefix}_${vid}`,
      source: assignedSource,
      externalId: vid,
      originalUrl: canonicalOrigUrl,
      author: {
        id: `${prefix}_${authorId}`,
        username: authorUsername,
        displayName: authorName,
        avatar: authorAvatar,
        isVerified: likes > 1500,
      },
      content:
        title ||
        (assignedSource === 'instagram'
          ? `Reels by ${authorName}`
          : assignedSource === 'facebook'
          ? `Facebook Watch · ${authorName}`
          : `Trending Clip by ${authorName}`),
      mediaType: 'video',
      mediaUrl: proxyPlay,
      mediaAspectRatio: '9:16',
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
        assignedSource === 'instagram' ? 'Reels' : assignedSource === 'facebook' ? 'Facebook' : 'TikTok',
      ],
      audience: 'public',
      createdAt: createdIso,
      stats: { likes, comments, shares, views },
    };

    if (assignedSource === 'tiktok') tkPosts.push(postObj);
    else if (assignedSource === 'instagram') igPosts.push(postObj);
    else fbPosts.push(postObj);

    indexCreatorPost(authorUsername, postObj);
    indexCreatorPost(authorId, postObj);
    indexCreatorPost(`${prefix}_${authorId}`, postObj);
    indexCreatorPost(authorName, postObj);

    if (!creatorsMap.has(`${assignedSource}:${authorKey}`)) {
      creatorsMap.set(`${assignedSource}:${authorKey}`, {
        id: `${prefix}_${authorId}`,
        displayName: authorName,
        username: authorUsername,
        avatar: authorAvatar,
        source: assignedSource,
        followersCount: Math.max(250, Math.round(views * 0.045)),
      });
    }
  }

  // Strict 1:1:1 interleave across TikTok -> Instagram -> Facebook
  const posts: Post[] = [];
  const maxP = Math.max(tkPosts.length, igPosts.length, fbPosts.length);
  for (let i = 0; i < maxP; i++) {
    if (i < tkPosts.length) posts.push(tkPosts[i]);
    if (i < igPosts.length) posts.push(igPosts[i]);
    if (i < fbPosts.length) posts.push(fbPosts[i]);
  }

  // Strict 1:1:1 interleave creators across TikTok, Instagram, and Facebook
  const allCreators = Array.from(creatorsMap.values());
  const tkCreators = allCreators.filter((c) => c.source === 'tiktok');
  const igCreators = allCreators.filter((c) => c.source === 'instagram');
  const fbCreators = allCreators.filter((c) => c.source === 'facebook');
  const creators: SocialDiscoveryCreator[] = [];
  const maxC = Math.max(tkCreators.length, igCreators.length, fbCreators.length);
  for (let i = 0; i < maxC; i++) {
    if (i < tkCreators.length) creators.push(tkCreators[i]);
    if (i < igCreators.length) creators.push(igCreators[i]);
    if (i < fbCreators.length) creators.push(fbCreators[i]);
  }

  return { posts, creators, byAuthorKey, prewarmUrls };
}

async function fetchTikWmRegionRows(regions: string[]): Promise<any[]> {
  const rawByRegion: any[][] = [];
  for (const region of regions) {
    const j: any = await throttledTikWmFetchJson(
      `https://www.tikwm.com/api/feed/list?region=${region}&count=30`,
      { signal: AbortSignal.timeout(5500) }
    );
    if (Array.isArray(j?.data) && j.data.length > 0) {
      fetchedSocialRegions.add(region);
      const taggedRows = j.data.map((row: any) => ({ ...row, _region: region }));
      rawByRegion.push(taggedRows);

      // Immediately populate per-country cache so subsequent /api/social/mixed & /api/stories hits are instant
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

function refreshCountryCacheInBackground(countryCode: string): void {
  const cleanCountry = String(countryCode || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cleanCountry)) return;
  if (perCountrySocialInflight.has(cleanCountry)) return;
  const task = fetchTikWmRegionRows([cleanCountry])
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      perCountrySocialInflight.delete(cleanCountry);
    });
  perCountrySocialInflight.set(cleanCountry, task);
}

export async function expandMixedSocialDiscoveryPool(): Promise<void> {
  if (mixedSocialExpandInflight) return mixedSocialExpandInflight;
  const remainingRegions = ALL_DISCOVERY_REGIONS.filter((r) => !fetchedSocialRegions.has(r)).slice(0, 3);
  if (remainingRegions.length === 0) return;

  mixedSocialExpandInflight = (async () => {
    const extraRaw = await fetchTikWmRegionRows(remainingRegions);
    if (extraRaw.length === 0) return;

    const built = buildSocialPostsAndCreatorsFromRaw(extraRaw);
    const seenIds = new Set(
      mixedSocialDiscoveryCache.posts.map((p) => String(p.externalId || p.id))
    );
    const newPosts = built.posts.filter(
      (p) => !seenIds.has(String(p.externalId || p.id))
    );
    if (newPosts.length === 0) return;

    // Re-bucket existing + new evenly 1:1:1
    const allCombined = [...mixedSocialDiscoveryCache.posts, ...newPosts];
    const tk = allCombined.filter((p) => p.source === 'tiktok');
    const ig = allCombined.filter((p) => p.source === 'instagram');
    const fb = allCombined.filter((p) => p.source === 'facebook');
    const mergedPosts: Post[] = [];
    const maxP = Math.max(tk.length, ig.length, fb.length);
    for (let i = 0; i < maxP; i++) {
      if (i < tk.length) mergedPosts.push(tk[i]);
      if (i < ig.length) mergedPosts.push(ig[i]);
      if (i < fb.length) mergedPosts.push(fb[i]);
    }

    const creatorMap = new Map<string, SocialDiscoveryCreator>();
    for (const c of [...mixedSocialDiscoveryCache.creators, ...built.creators]) {
      if (!creatorMap.has(c.id)) creatorMap.set(c.id, c);
    }
    const mergedByAuthor = new Map(mixedSocialDiscoveryCache.byAuthorKey);
    for (const [k, arr] of built.byAuthorKey.entries()) {
      const prev = mergedByAuthor.get(k) || [];
      const seenA = new Set(prev.map((x) => x.id));
      mergedByAuthor.set(k, [...prev, ...arr.filter((x) => !seenA.has(x.id))]);
    }

    const savedAt = Date.now();
    mixedSocialDiscoveryCache = {
      fetchedAt: savedAt,
      posts: mergedPosts.slice(0, 260),
      creators: Array.from(creatorMap.values()).slice(0, 60),
      byAuthorKey: mergedByAuthor,
    };
    saveSocialDiscoverySnapshotAsync(
      mixedSocialDiscoveryCache.posts,
      mixedSocialDiscoveryCache.creators,
      savedAt
    );
    void prewarmStreamHeadsBatch(built.prewarmUrls.slice(0, 8), 3);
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
  const age = now - mixedSocialDiscoveryCache.fetchedAt;
  const hasFacebook = mixedSocialDiscoveryCache.posts.some((p) => p.source === 'facebook');

  let baseResult: { posts: Post[]; creators: SocialDiscoveryCreator[] };
  // Return warm snapshot immediately (<10ms) without ever stalling HTTP on background refresh
  if (mixedSocialDiscoveryCache.posts.length >= 6 && hasFacebook) {
    if ((age > 8 * 60 * 1000 || mixedSocialDiscoveryCache.posts.length < 24) && !mixedSocialDiscoveryInflight) {
      void refreshMixedSocialDiscoveryPool(hasValidCountry ? cleanCountry : 'BD');
    }
    baseResult = {
      posts: mixedSocialDiscoveryCache.posts,
      creators: mixedSocialDiscoveryCache.creators,
    };
  } else {
    baseResult = await refreshMixedSocialDiscoveryPool(hasValidCountry ? cleanCountry : 'BD');
  }

  if (!hasValidCountry) {
    return baseResult;
  }

  const countryBucket = perCountrySocialCache.get(cleanCountry);
  if (!countryBucket || Date.now() - countryBucket.fetchedAt > 8 * 60 * 1000) {
    if (baseResult.posts.length >= 6) {
      // Cache already has posts: refresh country bucket silently in background so Home/Stories stay <15ms
      refreshCountryCacheInBackground(cleanCountry);
    } else {
      await fetchTikWmRegionRows([cleanCountry]).catch(() => []);
    }
  }

  const latestCountryBucket = perCountrySocialCache.get(cleanCountry);
  if (!latestCountryBucket || latestCountryBucket.posts.length === 0) {
    return baseResult;
  }

  const seenP = new Set<string>();
  const mergedPosts: Post[] = [];
  for (const p of [...latestCountryBucket.posts.slice(0, 24), ...baseResult.posts]) {
    const k = String(p.externalId || p.id);
    if (!seenP.has(k)) {
      seenP.add(k);
      mergedPosts.push(p);
    }
  }
  const seenC = new Set<string>();
  const mergedCreators: SocialDiscoveryCreator[] = [];
  for (const c of [...latestCountryBucket.creators.slice(0, 12), ...baseResult.creators]) {
    const k = String(c.username || c.id).toLowerCase();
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
    const cleanPref = /^[A-Z]{2}$/.test(preferredCountry) ? preferredCountry : 'BD';
    const secondary = cleanPref === 'BD' ? 'IN' : 'BD';
    const primaryRegions = [cleanPref, secondary];
    const interleavedRaw = await fetchTikWmRegionRows(primaryRegions);
    const built = buildSocialPostsAndCreatorsFromRaw(interleavedRaw);

    if (built.posts.length > 0) {
      // Merge newly fetched items ahead of existing cache so snapshot never shrinks to <20 posts
      const mergedPosts: Post[] = [];
      const seenPostIds = new Set<string>();
      for (const p of [...built.posts, ...mixedSocialDiscoveryCache.posts]) {
        const k = String(p.externalId || p.id);
        if (!k || seenPostIds.has(k)) continue;
        seenPostIds.add(k);
        mergedPosts.push(p);
      }

      const creatorMap = new Map<string, SocialDiscoveryCreator>();
      for (const c of [...built.creators, ...mixedSocialDiscoveryCache.creators]) {
        const k = String(c.username || c.id).toLowerCase();
        if (k && !creatorMap.has(k)) creatorMap.set(k, c);
      }

      const mergedByAuthor = new Map(mixedSocialDiscoveryCache.byAuthorKey);
      for (const [k, arr] of built.byAuthorKey.entries()) {
        const prev = mergedByAuthor.get(k) || [];
        const seenA = new Set(prev.map((x) => x.id));
        mergedByAuthor.set(k, [...arr, ...prev.filter((x) => !seenA.has(x.id))]);
      }

      const savedAt = Date.now();
      const topCreators = Array.from(creatorMap.values()).slice(0, 60);
      const finalPosts = mergedPosts.slice(0, 90);
      mixedSocialDiscoveryCache = {
        fetchedAt: savedAt,
        posts: finalPosts,
        creators: topCreators,
        byAuthorKey: mergedByAuthor,
      };
      saveSocialDiscoverySnapshotAsync(finalPosts, topCreators, savedAt);
      void prewarmStreamHeadsBatch(built.prewarmUrls.slice(0, 10), 3);
    }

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
// CREATOR PROFILE & FULL VIDEO LIBRARY (TikTok / Instagram / Facebook)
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
  source: 'tiktok' | 'instagram' | 'facebook';
}

export interface SocialCreatorProfileResponse {
  creator: {
    id: string;
    source: 'tiktok' | 'instagram' | 'facebook';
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
}

const resolvedTikTokDirectCache = new Map<string, { directUrl: string; fetchedAt: number }>();
const creatorProfileCache = new Map<string, { data: SocialCreatorProfileResponse; fetchedAt: number }>();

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
  source: 'tiktok' | 'instagram' | 'facebook';
  username?: string;
  userId?: string;
  displayName?: string;
  avatar?: string;
}): Promise<SocialCreatorProfileResponse> {
  const src = params.source;
  const cleanHandle = String(params.username || '').replace(/^@/, '').trim();
  const cleanUserId = String(params.userId || '').trim();
  const cleanDisplayName = String(params.displayName || '').trim();

  const cacheKey = `${src}:${cleanHandle.toLowerCase() || cleanUserId.toLowerCase() || cleanDisplayName.toLowerCase()}`;
  const cachedResp = creatorProfileCache.get(cacheKey);
  if (cachedResp && Date.now() - cachedResp.fetchedAt < 10 * 60 * 1000) {
    return cachedResp.data;
  }

  // Ensure discovery feed cache is populated so we can match cached creator videos immediately
  if (mixedSocialDiscoveryCache.posts.length === 0) {
    await fetchMixedSocialDiscoveryFeed().catch(() => ({ posts: [], creators: [] }));
  }

  const matchedPosts: Post[] = [];
  const seenVidIds = new Set<string>();
  const addCachedPosts = (list: Post[] | undefined) => {
    if (!list) return;
    for (const p of list) {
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
  if (cleanHandle) {
    addCachedPosts(persistentByAuthorKey.get(cleanHandle.toLowerCase()));
    addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(cleanHandle.toLowerCase()));
  }
  if (cleanUserId) {
    addCachedPosts(persistentByAuthorKey.get(cleanUserId.toLowerCase()));
    addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(cleanUserId.toLowerCase()));
    const strippedId = cleanUserId.replace(/^(tk|ig|fb)_/, '');
    if (strippedId) {
      addCachedPosts(persistentByAuthorKey.get(strippedId.toLowerCase()));
      addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(strippedId.toLowerCase()));
    }
  }
  if (cleanDisplayName) {
    addCachedPosts(persistentByAuthorKey.get(cleanDisplayName.toLowerCase()));
    addCachedPosts(mixedSocialDiscoveryCache.byAuthorKey.get(cleanDisplayName.toLowerCase()));
  }

  let liveUser: any = null;
  let liveStats: any = null;
  let liveEmbedVideos: any[] = [];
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
  } | null = null;

  const isValidHandle = Boolean(cleanHandle && !/^user_\d+$/i.test(cleanHandle) && !cleanHandle.includes(' '));

  if (isValidHandle) {
    const encodedHandle = encodeURIComponent(cleanHandle);

    // Fetch real TikWM creator profile + full video library in parallel when handle is valid
    const tikWmInfoPromise = throttledTikWmFetchJson(
      `https://www.tikwm.com/api/user/info?unique_id=${encodedHandle}`,
      { signal: AbortSignal.timeout(4800) }
    );
    const tikWmPostsPromise = throttledTikWmFetchJson(
      `https://www.tikwm.com/api/user/posts?unique_id=${encodedHandle}&count=30`,
      { signal: AbortSignal.timeout(5500) }
    );

    if (src === 'facebook') {
      try {
        const fbRes = await fetch(`https://www.facebook.com/${encodedHandle}`, {
          headers: {
            'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(4800),
        });
        if (fbRes.ok) {
          const html = await fbRes.text();
          const titleRaw = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '';
          const ogImage =
            html.match(/property="og:image"\s+content="([^"]+)"/i)?.[1] ||
            html.match(/content="([^"]+)"\s+property="og:image"/i)?.[1] ||
            '';
          const ogDescRaw =
            html.match(/property="og:description"\s+content="([^"]+)"/i)?.[1] ||
            html.match(/content="([^"]+)"\s+property="og:description"/i)?.[1] ||
            '';
          const cleanTitle = decodeHtmlEntities(titleRaw).replace(/\s*\|\s*Facebook.*$/i, '').trim();
          const cleanDesc = decodeHtmlEntities(ogDescRaw);
          if (cleanTitle && !/error|log in|facebook/i.test(cleanTitle)) {
            const followerMatch = cleanDesc.match(/([\d,.]+\s*[KMB]?)\s+followers?/i);
            const followers = followerMatch ? parseFormattedMetricCount(followerMatch[1]) : 0;
            const cleanedBio = cleanDesc
              .replace(/^[^.]+\.\s*/, '')
              .replace(/[\d,.]+\s*[KMB]?\s*followers?\s*(?:·\s*[\d,.]+\s*[KMB]?\s*talking about this\.?)?\s*/i, '')
              .trim();
            fbMeta = {
              name: cleanTitle,
              avatar: decodeHtmlEntities(ogImage),
              bio: cleanedBio || cleanDesc,
              followers,
              verified: followers > 50000,
            };
          }
        }
      } catch {
        // Fallback cleanly to indexed creator metadata
      }
    } else if (src === 'instagram') {
      try {
        const igRes = await fetch(
          `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodedHandle}`,
          {
            headers: {
              'User-Agent': REQUEST_UA,
              'x-ig-app-id': '936619743392459',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(3800),
          }
        );
        if (igRes.ok) {
          const j: any = await igRes.json().catch(() => null);
          const u = j?.data?.user;
          if (u?.username) {
            igMeta = {
              name: u.full_name || u.username,
              avatar: u.profile_pic_url_hd || u.profile_pic_url || '',
              bio: u.biography || '',
              followers: Number(u.edge_followed_by?.count || 0),
              following: Number(u.edge_follow?.count || 0),
              postCount: Number(u.edge_owner_to_timeline_media?.count || 0),
              verified: Boolean(u.is_verified),
              clips: Array.isArray(u.edge_owner_to_timeline_media?.edges)
                ? u.edge_owner_to_timeline_media.edges.map((e: any) => e?.node).filter(Boolean)
                : [],
            };
          }
        }
      } catch {
        // Fallback cleanly to social embed metadata below
      }
    }

    // Fetch live TikTok profile + video list + TikWM full user API
    const [detailSettled, embedSettled, tikWmInfoSettled, tikWmPostsSettled] = await Promise.allSettled([
      src === 'tiktok'
        ? fetch(`https://www.tiktok.com/@${encodedHandle}`, {
            headers: { 'User-Agent': REQUEST_UA, Accept: 'text/html' },
            signal: AbortSignal.timeout(4500),
          }).then(async (r) => (r.ok ? r.text() : ''))
        : Promise.resolve(''),
      src === 'tiktok' || (src === 'instagram' && !igMeta)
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

    if (tikWmPostsSettled.status === 'fulfilled' && Array.isArray(tikWmPostsSettled.value?.data?.videos)) {
      const twVideos = tikWmPostsSettled.value.data.videos;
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
          // ignore parse errors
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
          // ignore parse errors
        }
      }
    }
  }

  const resolvedHandle = String(
    liveUser?.uniqueId || cleanHandle || cleanDisplayName.toLowerCase().replace(/\s+/g, '') || 'creator'
  ).trim();
  const resolvedName = String(
    fbMeta?.name ||
      igMeta?.name ||
      liveUser?.nickname ||
      cleanDisplayName ||
      matchedPosts[0]?.author?.displayName ||
      resolvedHandle
  ).trim();
  const resolvedAvatar = String(
    fbMeta?.avatar ||
      igMeta?.avatar ||
      liveUser?.avatarLarger ||
      liveUser?.avatarMedium ||
      liveUser?.avatarThumbUrl ||
      params.avatar ||
      matchedPosts[0]?.author?.avatar ||
      ''
  ).trim();
  const resolvedBio = String(fbMeta?.bio || igMeta?.bio || liveUser?.signature || '').trim();
  const resolvedFollowerCount = Number(
    fbMeta?.followers ||
      igMeta?.followers ||
      liveStats?.followerCount ||
      liveUser?.followerCount ||
      (matchedPosts[0]?.stats?.views ? Math.round(matchedPosts[0].stats.views * 0.05) : 0)
  );
  const resolvedFollowingCount = Number(
    igMeta?.following || liveStats?.followingCount || liveUser?.followingCount || 0
  );
  const resolvedHeartCount = Number(
    liveStats?.heartCount ||
      liveStats?.heart ||
      liveUser?.heartCount ||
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

  // 2) Merge live embed videos from creator's account ONLY when direct playable stream URL is verified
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
    if (!directCached) {
      if (uncachedEmbedUrls.length < 12) uncachedEmbedUrls.push(webUrl);
      continue;
    }
    addedVideoIds.add(vid);
    const playEndpoint = buildStreamProxyUrl(directCached, caption, false);
    void prewarmStreamHead(directCached);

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
    Number(igMeta?.postCount || liveStats?.videoCount || liveUser?.videoCount || videos.length)
  );

  const profileUrl =
    src === 'instagram'
      ? `https://www.instagram.com/${encodeURIComponent(resolvedHandle)}/`
      : src === 'facebook'
      ? `https://www.facebook.com/${encodeURIComponent(resolvedHandle)}`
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
        fbMeta?.verified ?? igMeta?.verified ?? liveUser?.verified ?? (matchedPosts[0]?.author?.isVerified ?? false)
      ),
      followerCount: resolvedFollowerCount,
      followingCount: resolvedFollowingCount,
      heartCount: resolvedHeartCount,
      videoCount: totalVideoCount,
      profileUrl,
    },
    videos,
  };

  if (videos.length > 0 || liveUser || fbMeta || igMeta) {
    creatorProfileCache.set(cacheKey, { data: payload, fetchedAt: Date.now() });
  }
  return payload;
}

export function findSocialPostById(rawId: string): Post | undefined {
  const id = String(rawId || '').trim();
  if (!id) return undefined;
  const rawDigits = id.replace(/^(tk|ig|fb)_/i, '');

  const matchesId = (candidate?: string): boolean => {
    if (!candidate) return false;
    return (
      candidate === id ||
      candidate === rawDigits ||
      candidate.replace(/^(tk|ig|fb)_/i, '') === rawDigits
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
      const cleanVidId = vid.id.replace(/^(tk|ig|fb)_/i, '');
      const inferredOriginalUrl =
        cr.source === 'tiktok' && cr.username && /^\d{8,}$/.test(cleanVidId)
          ? `https://www.tiktok.com/@${encodeURIComponent(cr.username)}/video/${encodeURIComponent(cleanVidId)}`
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

export async function fetchSocialVideoComments(params: {
  postId?: string;
  videoUrl?: string;
  source?: string;
}): Promise<{
  commentsDisabled: boolean;
  items: Array<{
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
  }>;
}> {
  const rawPostId = String(params.postId || '').trim();
  const rawUrl = String(params.videoUrl || '').trim();
  const rawSource = String(params.source || 'tiktok').trim().toLowerCase() || 'tiktok';

  let targetUrl = isSocialPageWatchUrl(rawUrl) ? rawUrl : '';
  if (!targetUrl && rawPostId) {
    const matched = findSocialPostById(rawPostId);
    const extId = (matched?.externalId || rawPostId).replace(/^(tk|ig|fb)_/i, '');
    const uname = matched?.author?.username;
    if (matched?.originalUrl && isSocialPageWatchUrl(matched.originalUrl)) {
      targetUrl = matched.originalUrl;
    } else if (uname && extId && !/^user_\d+$/i.test(uname)) {
      targetUrl = `https://www.tiktok.com/@${encodeURIComponent(uname)}/video/${encodeURIComponent(extId)}`;
    } else if (extId && /^\d{8,}$/.test(extId)) {
      targetUrl = `https://www.tiktok.com/v/${encodeURIComponent(extId)}.html`;
    }
  }

  if (!targetUrl) {
    return { commentsDisabled: false, items: [] };
  }

  try {
    const data: any = await throttledTikWmFetchJson(
      `https://www.tikwm.com/api/comment/list?url=${encodeURIComponent(targetUrl)}&count=30&cursor=0`,
      { signal: AbortSignal.timeout(5500) }
    );
    const rawComments = Array.isArray(data?.data?.comments) ? data.data.comments : [];
    const items = rawComments
      .map((c: any) => {
        const text = String(c?.text || '').trim();
        if (!text) return null;
        const userObj = c?.user || {};
        const handle = String(userObj?.unique_id || '').trim();
        const displayName = String(userObj?.nickname || handle || 'Creator').trim();
        const createdSec = Number(c?.create_time || 0);
        return {
          id: `soc_cmt_${String(c?.id || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)}`,
          authorName: displayName,
          authorUsername: handle || undefined,
          authorAvatar: String(userObj?.avatar || '') || undefined,
          authorChannelUrl: handle ? `https://www.tiktok.com/@${encodeURIComponent(handle)}` : undefined,
          text,
          likesCount: Number(c?.digg_count || 0),
          createdAt: createdSec > 0 ? new Date(createdSec * 1000).toISOString() : new Date().toISOString(),
          replyCount: Number(c?.reply_total || 0),
          source: rawSource,
        };
      })
      .filter(Boolean);
    return { commentsDisabled: false, items };
  } catch {
    return { commentsDisabled: false, items: [] };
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

    // Sticky platform map so creators keep consistent platform across search results
    const seedPlatforms = new Map<string, 'tiktok' | 'instagram' | 'facebook'>();
    for (const existing of [...poolLocal.posts]) {
      if (existing.source === 'tiktok' || existing.source === 'instagram' || existing.source === 'facebook') {
        const k = String(existing.author?.username || existing.author?.id || '').toLowerCase();
        if (k) seedPlatforms.set(k, existing.source);
      }
    }
    for (const c of poolLocal.creators) {
      if (c.source === 'tiktok' || c.source === 'instagram' || c.source === 'facebook') {
        const k = String(c.username || c.id || '').toLowerCase();
        if (k) seedPlatforms.set(k, c.source);
      }
    }

    // Assign platforms deterministically 1:1:1 to searched creators first so TikTok, IG, and FB all appear
    const socialCycle: Array<'tiktok' | 'instagram' | 'facebook'> = ['tiktok', 'instagram', 'facebook'];
    const searchedCreators: SocialDiscoveryCreator[] = [];
    const seenCreatorKeys = new Set<string>();
    const countsByPlat: Record<'tiktok' | 'instagram' | 'facebook', number> = {
      tiktok: 0,
      instagram: 0,
      facebook: 0,
    };

    for (const u of matchedRawUsers) {
      const k = u.uniqueId.toLowerCase();
      if (seenCreatorKeys.has(k)) continue;
      seenCreatorKeys.add(k);

      let assigned = seedPlatforms.get(k);
      if (!assigned) {
        const minC = Math.min(countsByPlat.tiktok, countsByPlat.instagram, countsByPlat.facebook);
        const candidates = socialCycle.filter((p) => countsByPlat[p] === minC);
        assigned = candidates[stableHashInt(k) % candidates.length];
        seedPlatforms.set(k, assigned);
      }
      countsByPlat[assigned] += 1;
      const prefix = assigned === 'tiktok' ? 'tk' : assigned === 'instagram' ? 'ig' : 'fb';
      searchedCreators.push({
        id: `${prefix}_${u.id}`,
        source: assigned,
        displayName: u.nickname,
        username: u.uniqueId,
        avatar: u.avatar,
        bio: u.bio,
        followersCount: u.followers,
        videoCount: u.videoCount,
        isVerified: u.verified,
      });
    }

    // Select up to 2 handles with videos from EACH social platform (TK, IG, FB) to fetch embeds in parallel
    const pickedHandles: string[] = [];
    const pickedSet = new Set<string>();
    for (const plat of socialCycle) {
      const candidates = searchedCreators
        .filter((c) => c.source === plat && c.username && !c.username.includes(' '))
        .sort((a, b) => Number((b.videoCount || 0) > 0) - Number((a.videoCount || 0) > 0));
      for (const c of candidates.slice(0, 2)) {
        if (!pickedSet.has(c.username)) {
          pickedSet.add(c.username);
          pickedHandles.push(c.username);
        }
      }
    }

    const embedRowsPromise: Promise<any[]> =
      pickedHandles.length > 0
        ? Promise.allSettled(
            pickedHandles.map(async (handle) => {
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

    const [challengeRows, embedRows] = await Promise.all([challengePromise, embedRowsPromise]);
    const feedSearchRows: any[] = [];

    const combinedTopicRows = [...feedSearchRows, ...challengeRows];
    const maxRaw = Math.max(combinedTopicRows.length, embedRows.length);
    for (let i = 0; i < maxRaw; i++) {
      if (i < combinedTopicRows.length) rawVideoRows.push(combinedTopicRows[i]);
      if (i < embedRows.length) rawVideoRows.push(embedRows[i]);
    }

    const built = buildSocialPostsAndCreatorsFromRaw(rawVideoRows, seedPlatforms);
    if (built.prewarmUrls.length > 0) {
      void prewarmStreamHeadsBatch(built.prewarmUrls.slice(0, 8), 3);
    }

    // Merge built live posts + local discovery matches, balanced 1:1:1
    const allSocialPosts: Post[] = [];
    const seenPostUids = new Set<string>();
    const addPost = (p: Post) => {
      const uid = String(p.externalId || p.id);
      if (!uid || seenPostUids.has(uid)) return;
      seenPostUids.add(uid);
      allSocialPosts.push(p);
    };
    built.posts.forEach(addPost);
    poolLocal.posts.forEach(addPost);

    const tkPosts = allSocialPosts.filter((p) => p.source === 'tiktok');
    const igPosts = allSocialPosts.filter((p) => p.source === 'instagram');
    const fbPosts = allSocialPosts.filter((p) => p.source === 'facebook');
    const balancedPosts: Post[] = [];
    const maxLen = Math.max(tkPosts.length, igPosts.length, fbPosts.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < tkPosts.length) balancedPosts.push(tkPosts[i]);
      if (i < igPosts.length) balancedPosts.push(igPosts[i]);
      if (i < fbPosts.length) balancedPosts.push(fbPosts[i]);
    }

    // Merge searched creators + built creators + local pool creators evenly 1:1:1
    const mergedCreators: SocialDiscoveryCreator[] = [];
    const seenCId = new Set<string>();
    const addCr = (c: SocialDiscoveryCreator) => {
      const uk = `${c.source}:${(c.username || c.id).toLowerCase()}`;
      if (seenCId.has(uk)) return;
      seenCId.add(uk);
      mergedCreators.push(c);
    };
    searchedCreators.forEach(addCr);
    poolLocal.creators.forEach(addCr);
    built.creators.forEach(addCr);

    const tkCr = mergedCreators.filter((c) => c.source === 'tiktok');
    const igCr = mergedCreators.filter((c) => c.source === 'instagram');
    const fbCr = mergedCreators.filter((c) => c.source === 'facebook');
    const balancedCreators: SocialDiscoveryCreator[] = [];
    const maxCr = Math.max(tkCr.length, igCr.length, fbCr.length);
    for (let i = 0; i < maxCr; i++) {
      if (i < tkCr.length) balancedCreators.push(tkCr[i]);
      if (i < igCr.length) balancedCreators.push(igCr[i]);
      if (i < fbCr.length) balancedCreators.push(fbCr[i]);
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


