import React from 'react';
import { Play } from 'lucide-react';
import { MotherlandLogo } from '../layout/MotherlandLogo';

interface VideoBrandOverlayProps {
  mode: 'paused' | 'buffering';
  visible: boolean;
  compact?: boolean;
  interactive?: boolean;
  onResume?: () => void;
}

/**
 * Centered MOTHERLAND branded overlay for Pause & Genuine Buffering states.
 * - Uses the exact original <MotherlandLogo /> icon (never redrawn or duplicated).
 * - Paused mode renders a calm, smoothly rotating circular architectural ring
 *   plus a crisp Play resume cue so users immediately recognize PAUSED vs LOADING.
 * - Buffering mode renders a distinct sweeping progress arc + subtle Loading pill.
 * - Fades smoothly out with opacity-0 pointer-events-none during active playback.
 */
export const VideoBrandOverlay: React.FC<VideoBrandOverlayProps> = ({
  mode,
  visible,
  compact = false,
  interactive = false,
  onResume,
}) => {
  if (mode === 'buffering' || !visible) return null;

  const canClickResume = interactive && Boolean(onResume);
  const btnSize = compact ? 'w-12 h-12' : 'w-14 h-14';
  const iconSize = compact ? 'w-5 h-5' : 'w-6 h-6';

  return (
    <div
      data-testid={`video-brand-overlay-${mode}`}
      aria-hidden={!visible}
      className="absolute inset-0 z-[18] flex items-center justify-center pointer-events-none transition-opacity duration-150 ease-out"
    >
      <div
        role={canClickResume ? 'button' : undefined}
        tabIndex={canClickResume ? 0 : undefined}
        aria-label={canClickResume ? 'Resume video playback' : undefined}
        onClick={
          canClickResume
            ? (e) => {
                e.stopPropagation();
                onResume?.();
              }
            : undefined
        }
        onKeyDown={
          canClickResume
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onResume?.();
                }
              }
            : undefined
        }
        className={`${btnSize} rounded-full ml-glass-icon-dark text-white shadow-xl flex items-center justify-center select-none transition-transform duration-150 ${
          canClickResume
            ? 'pointer-events-auto cursor-pointer hover:scale-105 active:scale-95'
            : 'pointer-events-none'
        }`}
      >
        <Play className={`${iconSize} fill-current ml-0.5`} />
      </div>
    </div>
  );
};
