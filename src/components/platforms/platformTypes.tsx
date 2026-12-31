import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type {
  PlatformSource,
  Post,
  ReactionType,
  ShortVideo,
  Story,
  UserProfile,
} from '../../types';
import type { PlatformAppId } from './PlatformBrandIcons';
import {
  PLATFORM_LAUNCH_ORDER,
  PlatformBrandIcon,
  UnifiedPlatformLauncherIcon,
} from './PlatformBrandIcons';

export interface PlatformWorkspaceProps {
  currentUser: UserProfile | null;
  stories?: Story[];
  shorts?: ShortVideo[];
  isCommentsOpen?: boolean;
  onBackToSuperApp: () => void;
  onSelectPlatform: (platform: PlatformAppId) => void;
  onOpenAuth: () => void;
  onOpenCreate: (mode?: 'menu' | 'post' | 'story' | 'short') => void;
  onOpenVideoPublish?: () => void;
  onOpenMessages?: () => void;
  onOpenComments: (meta: {
    postId?: string;
    youtubeVideoId?: string;
    source?: PlatformSource;
    externalUrl?: string;
    originalUrl?: string;
    title?: string;
    creatorId?: string;
    creatorName?: string;
    creatorUsername?: string;
    creatorAvatar?: string;
    mediaType?: 'image' | 'video' | 'none' | 'text';
    videoUrl?: string;
    thumbnailUrl?: string;
    startTime?: number;
    hasLiveTopStage?: boolean;
  }) => void;
  onOpenCreator: (creator: {
    id: string;
    name: string;
    username?: string;
    avatar?: string;
    source?: PlatformSource;
    channelId?: string;
  }) => void;
  onOpenShortsPlayer?: (list: ShortVideo[], initialIndex: number) => void;
  onReact?: (postId: string, reaction: ReactionType) => void;
  onToggleSave?: (postId: string) => void;
  onSharePost?: (postId: string) => Promise<void> | void;
  onDeletePost?: (postId: string) => void;
  onEditPost?: (postId: string, content: string, audience?: Post['audience']) => Promise<void> | void;
  onReportPost?: (postId: string, reason: string) => Promise<void> | void;
  onBlockUser?: (userId: string) => Promise<void> | void;
}

export function formatCompactCount(val?: number | null): string {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(Math.floor(n));
}

export function formatDurationLabel(raw?: number | string | null): string {
  if (!raw) return '';
  if (typeof raw === 'string' && raw.includes(':')) return raw;
  const sec = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const SafeAvatarImg: React.FC<{
  src?: string;
  name?: string;
  className?: string;
  fallbackBg?: string;
}> = ({ src, name = 'U', className = 'w-9 h-9 rounded-full', fallbackBg = 'bg-zinc-700 text-white' }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const letter = (name || 'U').trim().slice(0, 1).toUpperCase();
  if (!src || failed) {
    return (
      <div
        className={`${className} ${fallbackBg} flex items-center justify-center font-bold select-none shrink-0`}
      >
        {letter}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`${className} object-cover shrink-0`}
    />
  );
};

export const SafeThumbImg: React.FC<{
  src?: string;
  alt?: string;
  className?: string;
  fallbackClassName?: string;
  fallbackLabel?: string;
}> = ({
  src,
  alt = '',
  className = 'w-full h-full object-cover',
  fallbackClassName = 'w-full h-full bg-zinc-900 flex items-center justify-center text-white/60 text-xs font-semibold',
  fallbackLabel = 'Video',
}) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  if (!src || failed) {
    return <div className={fallbackClassName}>{fallbackLabel}</div>;
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

export const PlatformQuickSwitcher: React.FC<{
  activePlatform: PlatformAppId;
  onSelectPlatform: (p: PlatformAppId) => void;
  onBackToSuperApp: () => void;
  dark?: boolean;
}> = ({ activePlatform, onSelectPlatform, onBackToSuperApp, dark = false }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-1.5 relative">
      <button
        type="button"
        onClick={onBackToSuperApp}
        data-testid={`${activePlatform}-back-btn`}
        className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
          dark ? 'ml-glass-icon-dark text-white' : 'ml-glass-icon text-current'
        }`}
        aria-label="Back to MOTHERLAND"
        title="Back to MOTHERLAND"
      >
        <ArrowLeft className="w-5 h-5" />
      </button>
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-testid={`${activePlatform}-rail-toggle`}
          className={`w-10 h-10 p-1 rounded-xl flex items-center justify-center transition-transform active:scale-95 cursor-pointer ${
            dark ? 'ml-glass-icon-dark' : 'ml-glass-icon'
          }`}
          title="Switch platform"
          aria-label="Switch platform"
          aria-expanded={open}
        >
          <UnifiedPlatformLauncherIcon className="w-full h-full" />
        </button>
        {open && (
          <div className="absolute top-full left-0 mt-2 w-[54px] py-2 px-1.5 rounded-2xl ml-glass-elevated shadow-2xl flex flex-col items-center gap-1.5 z-[80]">
            {PLATFORM_LAUNCH_ORDER.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSelectPlatform(item.id);
                }}
                title={item.label}
                aria-label={item.label}
                className={`w-11 h-11 rounded-xl p-1.5 flex items-center justify-center transition-all cursor-pointer ${
                  item.id === activePlatform
                    ? 'ml-glass-icon ring-2 ring-[var(--accent-primary)]'
                    : 'hover:bg-[var(--bg-surface-alt)]'
                }`}
              >
                <PlatformBrandIcon platform={item.id} className="w-8 h-8 rounded-lg" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
