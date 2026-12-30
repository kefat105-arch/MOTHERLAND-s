import React, { useEffect, useState } from 'react';
import {
  isCreatorSupported,
  SUPPORT_CHANGED_EVENT,
  toggleCreatorSupport,
  type SupportTarget,
} from '../../services/supportState';
import type { PlatformSource } from '../../types';

export interface SupportButtonProps {
  creatorId: string;
  source?: PlatformSource;
  displayName: string;
  username?: string;
  avatar?: string;
  channelId?: string;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'default' | 'overlay' | 'youtube';
  externalSupported?: boolean;
  onAfterToggle?: (supported: boolean) => void;
  className?: string;
}

export const SupportButton: React.FC<SupportButtonProps> = ({
  creatorId,
  source = 'motherland',
  displayName,
  username,
  avatar,
  channelId,
  size = 'xs',
  variant = 'default',
  externalSupported,
  onAfterToggle,
  className = '',
}) => {
  const target: SupportTarget = {
    creatorId: String(creatorId || username || displayName || 'creator'),
    source,
    displayName: displayName || username || 'Creator',
    username,
    avatar,
    channelId,
  };

  const [supported, setSupported] = useState<boolean>(() =>
    externalSupported !== undefined ? externalSupported : isCreatorSupported(target)
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sync = () => {
      const localVal = isCreatorSupported(target);
      setSupported(externalSupported !== undefined ? externalSupported || localVal : localVal);
    };
    sync();
    window.addEventListener(SUPPORT_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SUPPORT_CHANGED_EVENT, sync);
  }, [creatorId, source, displayName, username, channelId, externalSupported]);

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const next = await toggleCreatorSupport(target);
      setSupported(next);
      onAfterToggle?.(next);
    } finally {
      setBusy(false);
    }
  };

  const sizeClass =
    size === 'md'
      ? 'px-3.5 py-1.5 text-xs font-bold'
      : size === 'sm'
      ? 'px-2.5 py-1 text-[11px] font-bold'
      : 'px-2 py-0.5 text-[10px] font-bold';

  let stateClass = '';
  if (variant === 'overlay') {
    stateClass = supported
      ? 'bg-emerald-500/30 text-emerald-100 border border-emerald-300/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-emerald-500/40'
      : 'bg-rose-600/90 text-white border border-amber-300/50 shadow-[0_3px_10px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.32)] hover:bg-rose-500';
  } else if (variant === 'youtube') {
    stateClass = supported
      ? 'bg-neutral-200/80 dark:bg-neutral-800/80 text-neutral-800 dark:text-neutral-200 border border-amber-400/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-neutral-300 dark:hover:bg-neutral-700'
      : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border border-amber-400/35 shadow-[0_3px_8px_rgba(0,0,0,0.2),inset_0_1px_0_rgba(255,255,255,0.28)] hover:opacity-90';
  } else {
    stateClass = supported
      ? 'ml-glass-chip text-emerald-700 dark:text-emerald-300 border-emerald-400/45'
      : 'bg-rose-600 text-white border border-amber-300/50 border-b-2 border-b-rose-800/60 shadow-[0_3px_10px_-3px_rgba(225,29,72,0.45),0_0_8px_-3px_rgba(250,204,21,0.28),inset_0_1px_0_rgba(255,255,255,0.3)] hover:bg-rose-500';
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      aria-pressed={supported}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg whitespace-nowrap transition-all active:scale-95 cursor-pointer ${sizeClass} ${stateClass} ${
        busy ? 'opacity-70' : ''
      } ${className}`}
    >
      {supported ? 'Supporting ✓' : 'Support'}
    </button>
  );
};
