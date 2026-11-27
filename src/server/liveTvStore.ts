import fs from 'fs';
import path from 'path';
import { atomicWriteJsonSync, ensureDirExists, resolvePersistencePaths } from './persistence.ts';

export interface LiveChannelComment {
  id: string;
  channelId: string;
  userId: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAt: string;
}

export interface LiveSocialStore {
  likesByChannel: Record<string, string[]>;
  commentsByChannel: Record<string, LiveChannelComment[]>;
}

let likesCache: Record<string, string[]> | null = null;
let commentsCache: Record<string, LiveChannelComment[]> | null = null;
let migratedLegacy = false;

function getLiveTvDomainDir(): string {
  const dir = path.join(resolvePersistencePaths().domainsDir, 'live_tv');
  ensureDirExists(dir);
  return dir;
}

function getLikesPath(): string {
  return path.join(getLiveTvDomainDir(), 'channel_likes.json');
}

function getCommentsPath(): string {
  return path.join(getLiveTvDomainDir(), 'channel_comments.json');
}

function migrateLegacyIfNeeded(): void {
  if (migratedLegacy) return;
  migratedLegacy = true;

  const likesPath = getLikesPath();
  const commentsPath = getCommentsPath();
  if (fs.existsSync(likesPath) || fs.existsSync(commentsPath)) return;

  const legacyPath = path.join(resolvePersistencePaths().dataDir, 'motherland_live_social.json');
  if (!fs.existsSync(legacyPath)) return;

  try {
    const parsed = JSON.parse(fs.readFileSync(legacyPath, 'utf-8'));
    const likes =
      parsed?.likesByChannel && typeof parsed.likesByChannel === 'object' ? parsed.likesByChannel : {};
    const comments =
      parsed?.commentsByChannel && typeof parsed.commentsByChannel === 'object'
        ? parsed.commentsByChannel
        : {};
    atomicWriteJsonSync(likesPath, likes, true);
    atomicWriteJsonSync(commentsPath, comments, true);
    likesCache = likes;
    commentsCache = comments;
  } catch {
    // Ignore corrupt legacy live social file
  }
}

export function readLiveChannelLikes(): Record<string, string[]> {
  migrateLegacyIfNeeded();
  if (likesCache) return likesCache;
  try {
    const likesPath = getLikesPath();
    if (fs.existsSync(likesPath)) {
      const parsed = JSON.parse(fs.readFileSync(likesPath, 'utf-8'));
      const valid: Record<string, string[]> =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      likesCache = valid;
      return valid;
    }
  } catch {
    // Ignore read failure
  }
  const empty: Record<string, string[]> = {};
  likesCache = empty;
  return empty;
}

export function writeLiveChannelLikes(likesByChannel: Record<string, string[]>): void {
  likesCache = likesByChannel;
  try {
    atomicWriteJsonSync(getLikesPath(), likesByChannel, true);
  } catch (err) {
    console.warn('[LiveTvStore] Failed writing channel_likes.json:', err);
  }
}

export function readLiveChannelComments(): Record<string, LiveChannelComment[]> {
  migrateLegacyIfNeeded();
  if (commentsCache) return commentsCache;
  try {
    const commentsPath = getCommentsPath();
    if (fs.existsSync(commentsPath)) {
      const parsed = JSON.parse(fs.readFileSync(commentsPath, 'utf-8'));
      const valid: Record<string, LiveChannelComment[]> =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      commentsCache = valid;
      return valid;
    }
  } catch {
    // Ignore read failure
  }
  const empty: Record<string, LiveChannelComment[]> = {};
  commentsCache = empty;
  return empty;
}

export function writeLiveChannelComments(commentsByChannel: Record<string, LiveChannelComment[]>): void {
  commentsCache = commentsByChannel;
  try {
    atomicWriteJsonSync(getCommentsPath(), commentsByChannel, true);
  } catch (err) {
    console.warn('[LiveTvStore] Failed writing channel_comments.json:', err);
  }
}
