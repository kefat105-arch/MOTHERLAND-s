import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Captions,
  ChevronLeft,
  Gauge,
  HelpCircle,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCw,
  Settings,
  SkipForward,
  Square,
  Sun,
  Tv,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MovieServerStream, MovieStoryboardData, MovieSubtitleTrack } from '../../api';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../../utils/videoStallRecovery';
import { yieldPrewarmForActivePlayback } from '../../utils/instantVideoPreloader';
import { unwrapDirectMediaUrl } from '../../services/standaloneSocialFeedService';
import { useBackHandler } from '../../hooks/useBackNavigation';

export interface CinemaLanguageOption {
  label: string;
  code?: string;
}

interface CinemaProPlayerProps {
  title: string;
  videoUrl: string;
  thumbnailUrl?: string;
  streams?: MovieServerStream[];
  activeStreamIdx?: number;
  onSelectStreamIdx?: (idx: number) => void;
  availableLanguages?: CinemaLanguageOption[];
  activeLanguageLabel?: string;
  onSelectLanguage?: (langLabel: string) => void;
  subtitles?: MovieSubtitleTrack[];
  storyboard?: MovieStoryboardData;
  resumeAtSeconds?: number;
  onProgressSeconds?: (seconds: number, durationSeconds: number) => void;
  hasNextEpisode?: boolean;
  onNextEpisode?: () => void;
  onFallbackStream?: () => void;
  onClose?: () => void;
  isTheaterWide?: boolean;
  onToggleTheaterWide?: () => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

type CropMode = 'contain' | 'cover' | 'fill';
type OverlayMenu = 'none' | 'settings' | 'language' | 'quality' | 'speed' | 'help';

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function formatCinemaSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

const Rewind10Icon: React.FC = () => (
  <svg width="34" height="34" viewBox="0 0 36 36" fill="none" className="drop-shadow">
    <path
      d="M11 10.5A11 11 0 1 1 7.2 21"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M11.5 6.5L10.3 11.2L15 10.8"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <text
      x="18"
      y="21.5"
      textAnchor="middle"
      fill="currentColor"
      fontSize="10"
      fontWeight="800"
      fontFamily="sans-serif"
    >
      10
    </text>
  </svg>
);

const Forward10Icon: React.FC = () => (
  <svg width="34" height="34" viewBox="0 0 36 36" fill="none" className="drop-shadow">
    <path
      d="M25 10.5A11 11 0 1 0 28.8 21"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M24.5 6.5L25.7 11.2L21 10.8"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <text
      x="18"
      y="21.5"
      textAnchor="middle"
      fill="currentColor"
      fontSize="10"
      fontWeight="800"
      fontFamily="sans-serif"
    >
      10
    </text>
  </svg>
);

export const CinemaProPlayer: React.FC<CinemaProPlayerProps> = ({
  title,
  videoUrl,
  thumbnailUrl,
  streams = [],
  activeStreamIdx = 0,
  onSelectStreamIdx,
  availableLanguages = [],
  activeLanguageLabel,
  onSelectLanguage,
  subtitles = [],
  storyboard,
  resumeAtSeconds = 0,
  onProgressSeconds,
  hasNextEpisode = false,
  onNextEpisode,
  onFallbackStream,
  onClose,
  isTheaterWide = false,
  onToggleTheaterWide,
  onFullscreenChange,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const bufferingTimerRef = useRef<number | null>(null);
  const userPausedRef = useRef<boolean>(false);
  const enteredNativeFsRef = useRef<boolean>(false);
  const didInitialResumeRef = useRef<boolean>(false);
  const onFallbackRef = useRef<(() => void) | undefined>(onFallbackStream);
  onFallbackRef.current = onFallbackStream;
  const onProgressRef = useRef(onProgressSeconds);
  onProgressRef.current = onProgressSeconds;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const [scrubPreviewTime, setScrubPreviewTime] = useState<number | null>(null);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [brightness, setBrightness] = useState(1);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isHoldSpeed2x, setIsHoldSpeed2x] = useState(false);
  const [cropMode, setCropMode] = useState<CropMode>('contain');
  const [showHud, setShowHud] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [isLandscapeFullscreen, setIsLandscapeFullscreen] = useState(false);
  const [isViewportPortrait, setIsViewportPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : true
  );
  const [activeMenu, setActiveMenu] = useState<OverlayMenu>('none');
  const [activeSubLang, setActiveSubLang] = useState<string>(() => {
    const def = subtitles.find((s) => s.isDefault);
    return def?.lang || 'off';
  });

  const applyCssRotate90 = isLandscapeFullscreen && isViewportPortrait;

  // Live visual gesture feedback HUDs
  const [gestureHud, setGestureHud] = useState<{
    type: 'volume' | 'brightness';
    value: number;
  } | null>(null);
  const [doubleTapFeedback, setDoubleTapFeedback] = useState<{
    side: 'left' | 'right';
    label: string;
    key: number;
  } | null>(null);
  const [cropToast, setCropToast] = useState<string>('');

  const gestureHudTimerRef = useRef<number | null>(null);
  const doubleTapFeedbackTimerRef = useRef<number | null>(null);
  const cropToastTimerRef = useRef<number | null>(null);
  const lastUiTickRef = useRef<number>(0);

  // Pointer gesture engine refs
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    side: 'left' | 'right';
    mode: 'pending' | 'drag' | 'hold';
    startVolume: number;
    startBrightness: number;
    holdTimer: number | null;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);

  const activeStream = streams[activeStreamIdx] || streams[0] || null;
  const activeBadgeLang =
    activeLanguageLabel || activeStream?.label || availableLanguages[0]?.label || 'HD';
  const activeQualityLabel = String(activeStream?.quality || '720P').toUpperCase();

  const clearBufferingSoon = useCallback(() => {
    if (bufferingTimerRef.current !== null) {
      window.clearTimeout(bufferingTimerRef.current);
      bufferingTimerRef.current = null;
    }
    setIsBuffering(false);
  }, []);

  const bumpHud = useCallback((ms = 3400) => {
    setShowHud(true);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => {
      setShowHud(false);
    }, ms);
  }, []);

  const flashGestureHud = useCallback((type: 'volume' | 'brightness', value: number) => {
    setGestureHud({ type, value });
    if (gestureHudTimerRef.current) window.clearTimeout(gestureHudTimerRef.current);
    gestureHudTimerRef.current = window.setTimeout(() => setGestureHud(null), 900);
  }, []);

  // Load media source (Direct MP4 or Proxied HLS)
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    const cleanUrl = unwrapDirectMediaUrl(videoUrl) || videoUrl;
    userPausedRef.current = false;
    didInitialResumeRef.current = false;
    setIsPlaying(false);
    setIsBuffering(true);
    setHasError(false);
    setCurrentTime(resumeAtSeconds > 1 ? resumeAtSeconds : 0);
    setDuration(0);
    setBufferedPercent(0);
    setScrubPreviewTime(null);
    setIsSeeking(false);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const startPlayback = () => {
      vid.volume = volume;
      vid.muted = isMuted;
      vid.playbackRate = playbackRate;
      void vid.play().catch((err) => {
        if (err?.name === 'NotAllowedError') {
          vid.muted = true;
          setIsMuted(true);
          bumpHud(3000);
          void vid.play().catch(() => setIsBuffering(false));
        }
      });
    };

    const isHls = cleanUrl.includes('.m3u8') || cleanUrl.includes('/api/movies/hls-proxy');
    if (isHls && Hls.isSupported()) {
      let recoveryTries = 0;
      const hls = new Hls({
        enableWorker: true,
        startFragPrefetch: true,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        manifestLoadingTimeOut: 9000,
        manifestLoadingMaxRetry: 3,
        levelLoadingMaxRetry: 3,
        fragLoadingTimeOut: 12000,
        fragLoadingMaxRetry: 4,
      });
      hlsRef.current = hls;
      hls.loadSource(cleanUrl);
      hls.attachMedia(vid);
      hls.on(Hls.Events.MANIFEST_PARSED, () => startPlayback());
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data?.fatal) return;
        if (recoveryTries < 2) {
          recoveryTries += 1;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
        }
        hls.destroy();
        hlsRef.current = null;
        if (onFallbackRef.current) {
          onFallbackRef.current();
        } else {
          setHasError(true);
          setIsBuffering(false);
        }
      });
    } else {
      vid.src = cleanUrl;
      startPlayback();
    }

    return () => {
      if (bufferingTimerRef.current !== null) {
        window.clearTimeout(bufferingTimerRef.current);
        bufferingTimerRef.current = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [videoUrl]);

  // Keep volume, mute, playbackRate synced to <video>
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.volume = Math.max(0, Math.min(1, volume));
    vid.muted = isMuted || volume === 0;
  }, [volume, isMuted]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.playbackRate = isHoldSpeed2x ? 2 : playbackRate;
  }, [playbackRate, isHoldSpeed2x]);

  // Keep active subtitle track synced
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !vid.textTracks) return;
    for (let i = 0; i < vid.textTracks.length; i++) {
      const tr = vid.textTracks[i];
      tr.mode = activeSubLang !== 'off' && tr.language === activeSubLang ? 'showing' : 'hidden';
    }
  }, [activeSubLang, subtitles]);

  useEffect(() => {
    const syncViewportOrientation = () => {
      setIsViewportPortrait(window.innerHeight > window.innerWidth);
    };
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      if (fs) {
        enteredNativeFsRef.current = true;
      } else if (enteredNativeFsRef.current) {
        enteredNativeFsRef.current = false;
        setIsLandscapeFullscreen(false);
        onFullscreenChange?.(false);
        try {
          (screen.orientation as any)?.unlock?.();
        } catch {
          // ignore
        }
      }
    };
    syncViewportOrientation();
    window.addEventListener('resize', syncViewportOrientation);
    window.addEventListener('orientationchange', syncViewportOrientation);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('resize', syncViewportOrientation);
      window.removeEventListener('orientationchange', syncViewportOrientation);
      document.removeEventListener('fullscreenchange', onFs);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (bufferingTimerRef.current !== null) window.clearTimeout(bufferingTimerRef.current);
      if (gestureHudTimerRef.current) window.clearTimeout(gestureHudTimerRef.current);
      if (doubleTapFeedbackTimerRef.current) window.clearTimeout(doubleTapFeedbackTimerRef.current);
      if (cropToastTimerRef.current) window.clearTimeout(cropToastTimerRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const togglePlayPause = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      const vid = videoRef.current;
      if (!vid) return;
      if (vid.paused) {
        userPausedRef.current = false;
        void vid.play().catch(() => {
          vid.muted = true;
          setIsMuted(true);
          void vid.play().catch(() => {});
        });
      } else {
        userPausedRef.current = true;
        vid.pause();
      }
      bumpHud();
    },
    [bumpHud]
  );

  const seekAbsolute = useCallback(
    (seconds: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      const maxDur = vid.duration && Number.isFinite(vid.duration) ? vid.duration : duration || 0;
      const next = Math.max(0, maxDur > 0 ? Math.min(maxDur, seconds) : seconds);
      vid.currentTime = next;
      setCurrentTime(next);
      bumpHud();
    },
    [duration, bumpHud]
  );

  const seekRelative = useCallback(
    (delta: number, e?: React.MouseEvent) => {
      e?.stopPropagation();
      const vid = videoRef.current;
      if (!vid) return;
      seekAbsolute((vid.currentTime || 0) + delta);
    },
    [seekAbsolute]
  );

  const cycleCropMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    const order: CropMode[] = ['contain', 'cover', 'fill'];
    const labels: Record<CropMode, string> = {
      contain: 'Fit (Original)',
      cover: 'Fill (Zoom)',
      fill: 'Stretch Full',
    };
    const next = order[(order.indexOf(cropMode) + 1) % order.length];
    setCropMode(next);
    setCropToast(labels[next]);
    if (cropToastTimerRef.current) window.clearTimeout(cropToastTimerRef.current);
    cropToastTimerRef.current = window.setTimeout(() => setCropToast(''), 1200);
    bumpHud();
  };

  const exitLandscapeFullscreen = useCallback(async () => {
    enteredNativeFsRef.current = false;
    setIsLandscapeFullscreen(false);
    onFullscreenChange?.(false);
    try {
      (screen.orientation as any)?.unlock?.();
    } catch {
      // ignore
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }
    bumpHud();
  }, [bumpHud, onFullscreenChange]);

  useBackHandler(
    'cinema-landscape-fullscreen',
    isLandscapeFullscreen,
    () => void exitLandscapeFullscreen(),
    60
  );

  const toggleFullscreenAndRotate = async (e: React.MouseEvent) => {
    e.stopPropagation();

    if (isLandscapeFullscreen) {
      await exitLandscapeFullscreen();
      return;
    }

    // Enter Free-Fire-style immediate 90deg landscape fullscreen right away;
    // portrait viewports rotate immediately via CSS even when iframe blocks native lock.
    setIsLandscapeFullscreen(true);
    onFullscreenChange?.(true);
    setIsViewportPortrait(window.innerHeight > window.innerWidth);
    bumpHud();

    try {
      const rootEl = document.documentElement as any;
      if (!document.fullscreenElement) {
        const req = rootEl.requestFullscreen?.() || rootEl.webkitRequestFullscreen?.();
        if (req && typeof req.then === 'function') {
          await req.catch(() => {});
        }
      }
    } catch {
      // CSS 90deg fallback already active
    }

    try {
      const orient = screen.orientation as any;
      if (orient?.lock) {
        await orient.lock('landscape').catch(() => {});
      }
    } catch {
      // CSS 90deg fallback handles orientation cleanly
    }
  };

  // Screen Touch & Pointer Gestures:
  // - Right vertical drag -> Volume
  // - Left vertical drag -> Brightness
  // - Double-tap Right -> +5s | Double-tap Left -> -5s
  // - Press & Hold >= 320ms -> 2x speed while held
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement)?.closest('[data-player-control="true"]')) return;

    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const side: 'left' | 'right' = applyCssRotate90
      ? e.clientY - rect.top >= rect.height / 2
        ? 'right'
        : 'left'
      : e.clientX - rect.left >= rect.width / 2
        ? 'right'
        : 'left';

    if (isLocked) {
      bumpHud(2200);
      return;
    }

    if (activeMenu !== 'none') {
      setActiveMenu('none');
      return;
    }

    const holdTimer = window.setTimeout(() => {
      const st = pointerStateRef.current;
      if (!st || !st.active || st.mode !== 'pending') return;
      st.mode = 'hold';
      setIsHoldSpeed2x(true);
    }, 320);

    pointerStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      side,
      mode: 'pending',
      startVolume: isMuted ? 0 : volume,
      startBrightness: brightness,
      holdTimer,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId || isLocked) return;

    const rawDx = e.clientX - st.startX;
    const rawDy = e.clientY - st.startY;
    // Under CSS rotate-90, visual top points along physical +X and visual right points along physical +Y
    const visualVertDelta = applyCssRotate90 ? rawDx : -rawDy;
    const visualHorizDelta = applyCssRotate90 ? rawDy : rawDx;

    if (st.mode === 'pending') {
      if (Math.abs(visualVertDelta) > 14 && Math.abs(visualVertDelta) > Math.abs(visualHorizDelta) * 1.15) {
        if (st.holdTimer !== null) {
          window.clearTimeout(st.holdTimer);
          st.holdTimer = null;
        }
        st.mode = 'drag';
      } else if (Math.abs(visualHorizDelta) > 18) {
        if (st.holdTimer !== null) {
          window.clearTimeout(st.holdTimer);
          st.holdTimer = null;
        }
      }
    }

    if (st.mode === 'drag') {
      const rect = stageRef.current?.getBoundingClientRect();
      const axisSpan = applyCssRotate90 ? rect?.width || 240 : rect?.height || 240;
      const dragSpan = Math.max(120, axisSpan * 0.72);
      const deltaFrac = visualVertDelta / dragSpan;
      if (st.side === 'right') {
        const nextVol = Math.max(0, Math.min(1, st.startVolume + deltaFrac));
        setVolume(nextVol);
        setIsMuted(nextVol <= 0.01);
        flashGestureHud('volume', Math.round(nextVol * 100));
      } else {
        const nextBright = Math.max(0.35, Math.min(1.55, st.startBrightness + deltaFrac * 1.2));
        setBrightness(nextBright);
        const pct = Math.round(((nextBright - 0.35) / 1.2) * 100);
        flashGestureHud('brightness', pct);
      }
    }
  };

  const endPointerInteraction = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    if (st.holdTimer !== null) {
      window.clearTimeout(st.holdTimer);
      st.holdTimer = null;
    }

    const wasHold = st.mode === 'hold';
    const wasPendingTap = st.mode === 'pending' && Math.hypot(e.clientX - st.startX, e.clientY - st.startY) < 14;
    const tapSide = st.side;

    pointerStateRef.current = null;
    if (wasHold) {
      setIsHoldSpeed2x(false);
      return;
    }
    if (!wasPendingTap || isLocked) return;

    const now = Date.now();
    const prevTap = lastTapRef.current;
    if (prevTap && prevTap.side === tapSide && now - prevTap.time < 270) {
      // Double Tap Detected! (+5s Right, -5s Left)
      lastTapRef.current = null;
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      const delta = tapSide === 'right' ? 5 : -5;
      seekRelative(delta);
      setDoubleTapFeedback({
        side: tapSide,
        label: delta > 0 ? '+5s ⏩' : '⏪ -5s',
        key: now,
      });
      if (doubleTapFeedbackTimerRef.current) window.clearTimeout(doubleTapFeedbackTimerRef.current);
      doubleTapFeedbackTimerRef.current = window.setTimeout(() => setDoubleTapFeedback(null), 650);
    } else {
      lastTapRef.current = { time: now, side: tapSide };
      if (singleTapTimerRef.current !== null) window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        setShowHud((prev) => {
          const next = !prev;
          if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
          if (next) {
            hudTimerRef.current = window.setTimeout(() => setShowHud(false), 3400);
          }
          return next;
        });
      }, 220);
    }
  };

  // Unique audio/language choices combining availableLanguages + stream labels
  const languageChoices = useMemo(() => {
    const out: Array<{ label: string; streamIdx: number }> = [];
    const seen = new Set<string>();
    streams.forEach((s, idx) => {
      const lbl = (s.label || s.name || `Audio ${idx + 1}`).trim();
      const key = lbl.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ label: lbl, streamIdx: idx });
      }
    });
    for (const lang of availableLanguages) {
      const lbl = lang.label.trim();
      const key = lbl.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ label: lbl, streamIdx: -1 });
      }
    }
    return out;
  }, [streams, availableLanguages]);

  const objectFitClass =
    cropMode === 'cover' ? 'object-cover' : cropMode === 'fill' ? 'object-fill' : 'object-contain';

  const calcSeekTimeFromPointer = (clientX: number, clientY: number): number => {
    const bar = seekBarRef.current;
    if (!bar || !duration || duration <= 0) return 0;
    const rect = bar.getBoundingClientRect();
    const frac = applyCssRotate90
      ? (clientY - rect.top) / Math.max(1, rect.height)
      : (clientX - rect.left) / Math.max(1, rect.width);
    return Math.max(0, Math.min(duration, Math.max(0, Math.min(1, frac)) * duration));
  };

  const displayTime = scrubPreviewTime !== null ? scrubPreviewTime : currentTime;
  const progressPercent =
    duration > 0 ? Math.max(0, Math.min(100, (displayTime / duration) * 100)) : 0;

  return (
    <div
      className={
        isLandscapeFullscreen
          ? 'fixed inset-0 z-[95] bg-black overflow-hidden'
          : isTheaterWide
          ? 'relative w-full h-[62vh] sm:h-[74vh] bg-black overflow-hidden'
          : 'relative w-full h-full bg-black overflow-hidden'
      }
    >
      <div
        ref={stageRef}
        data-testid="cinema-pro-player"
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={endPointerInteraction}
        onPointerCancel={endPointerInteraction}
        className={
          applyCssRotate90
            ? 'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[100dvh] h-[100dvw] rotate-90 select-none touch-none overflow-hidden bg-black group'
            : 'relative w-full h-full select-none touch-none overflow-hidden bg-black group'
        }
      >
      {/* Brightness-Controlled Video Layer */}
      <div
        className="w-full h-full bg-black"
        style={{ filter: `brightness(${brightness.toFixed(2)})` }}
      >
        <video
          ref={videoRef}
          crossOrigin="anonymous"
          poster={thumbnailUrl || undefined}
          playsInline
          preload="auto"
          onPlay={(e) => {
            userPausedRef.current = false;
            clearVideoStallRecovery(e.currentTarget);
            setIsPlaying(true);
            clearBufferingSoon();
          }}
          onPause={(e) => {
            if (isVideoRecoveringStall(e.currentTarget)) return;
            clearVideoStallRecovery(e.currentTarget);
            if (!userPausedRef.current && !e.currentTarget.ended) {
              handleVideoStallOrWait(e.currentTarget, {
                isExpectedPlaying: () => !userPausedRef.current,
              });
              return;
            }
            clearBufferingSoon();
            setIsPlaying(false);
          }}
          onWaiting={(e) => {
            yieldPrewarmForActivePlayback(2500);
            handleVideoStallOrWait(e.currentTarget, {
              isExpectedPlaying: () => !userPausedRef.current,
            });
          }}
          onStalled={(e) => {
            yieldPrewarmForActivePlayback(2500);
            handleVideoStallOrWait(e.currentTarget, {
              isExpectedPlaying: () => !userPausedRef.current,
            });
          }}
          onPlaying={(e) => {
            userPausedRef.current = false;
            clearVideoStallRecovery(e.currentTarget);
            setIsPlaying(true);
            clearBufferingSoon();
          }}
          onEnded={(e) => {
            clearVideoStallRecovery(e.currentTarget);
            clearBufferingSoon();
            setIsPlaying(false);
            setShowHud(true);
            if (hasNextEpisode && onNextEpisode) {
              onNextEpisode();
            }
          }}
          onCanPlay={(e) => {
            clearVideoStallRecovery(e.currentTarget);
            clearBufferingSoon();
            const v = e.currentTarget;
            if (!didInitialResumeRef.current && resumeAtSeconds > 1 && v.duration > resumeAtSeconds + 2) {
              didInitialResumeRef.current = true;
              v.currentTime = resumeAtSeconds;
              setCurrentTime(resumeAtSeconds);
            }
            if (!userPausedRef.current && v.paused) {
              void v.play().catch(() => {});
            }
          }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            const dur = v.duration || 0;
            setDuration(dur);
            if (!didInitialResumeRef.current && resumeAtSeconds > 1 && dur > resumeAtSeconds + 2) {
              didInitialResumeRef.current = true;
              v.currentTime = resumeAtSeconds;
              setCurrentTime(resumeAtSeconds);
            }
            if (dur > 0 && v.buffered?.length) {
              const end = v.buffered.end(v.buffered.length - 1);
              setBufferedPercent(Math.max(0, Math.min(100, (end / dur) * 100)));
            }
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            if (v.duration > 0 && v.buffered && v.buffered.length > 0) {
              const end = v.buffered.end(v.buffered.length - 1);
              setBufferedPercent(Math.max(0, Math.min(100, (end / v.duration) * 100)));
            }
          }}
          onTimeUpdate={(e) => {
            clearVideoStallRecovery(e.currentTarget);
            clearBufferingSoon();
            const now = performance.now();
            if (now - lastUiTickRef.current >= 220) {
              lastUiTickRef.current = now;
              const t = e.currentTarget.currentTime || 0;
              const dur = e.currentTarget.duration || 0;
              setCurrentTime(t);
              onProgressRef.current?.(t, dur);
              const v = e.currentTarget;
              if (v.duration > 0 && v.buffered && v.buffered.length > 0) {
                const end = v.buffered.end(v.buffered.length - 1);
                setBufferedPercent(Math.max(0, Math.min(100, (end / v.duration) * 100)));
              }
            }
          }}
          onError={() => {
            if (hlsRef.current) return;
            if (onFallbackRef.current) {
              onFallbackRef.current();
            } else {
              setHasError(true);
              setIsBuffering(false);
            }
          }}
          className={`w-full h-full ${objectFitClass} bg-black transition-all duration-150`}
        >
          {subtitles.map((sub, idx) => (
            <track
              key={`${sub.lang || idx}-${sub.url}`}
              kind="subtitles"
              label={sub.label}
              srcLang={sub.lang || 'en'}
              src={sub.url}
              default={Boolean(sub.isDefault)}
            />
          ))}
        </video>
      </div>

      {/* Hold 2x Speed Pill at Top Center */}
      {isHoldSpeed2x && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-40 rounded-full bg-black/75 border border-amber-400/50 px-3.5 py-1 text-xs font-extrabold text-amber-300 shadow-xl backdrop-blur-md">
          2x Speed &gt;&gt;
        </div>
      )}

      {/* Crop Toast Pill */}
      {cropToast && (
        <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-40 rounded-full bg-black/75 border border-white/20 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-md">
          {cropToast}
        </div>
      )}

      {/* Left Brightness / Right Volume Drag HUD */}
      {gestureHud && (
        <div
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-2 rounded-2xl bg-black/70 border border-white/15 px-3 py-3 text-white backdrop-blur-md shadow-2xl ${
            gestureHud.type === 'brightness' ? 'left-5' : 'right-5'
          }`}
        >
          {gestureHud.type === 'brightness' ? (
            <Sun className="w-5 h-5 text-amber-300" />
          ) : gestureHud.value === 0 ? (
            <VolumeX className="w-5 h-5 text-rose-400" />
          ) : (
            <Volume2 className="w-5 h-5 text-emerald-400" />
          )}
          <div className="h-20 w-1.5 rounded-full bg-white/20 overflow-hidden flex flex-col justify-end">
            <div
              className={`w-full rounded-full ${
                gestureHud.type === 'brightness' ? 'bg-amber-400' : 'bg-[#00D676]'
              }`}
              style={{ height: `${Math.max(0, Math.min(100, gestureHud.value))}%` }}
            />
          </div>
          <span className="text-[11px] font-bold tabular-nums">{gestureHud.value}%</span>
        </div>
      )}

      {/* Double-Tap +5s / -5s Ripple Pill */}
      {doubleTapFeedback && (
        <div
          key={doubleTapFeedback.key}
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-40 rounded-full bg-black/70 border border-white/20 px-4 py-2 text-sm font-extrabold text-white shadow-xl backdrop-blur-md ${
            doubleTapFeedback.side === 'left' ? 'left-8' : 'right-8'
          }`}
        >
          {doubleTapFeedback.label}
        </div>
      )}

      {/* Buffering / Playback Error States */}
      {isBuffering && !hasError ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 z-10">
          <Loader2 className="w-9 h-9 animate-spin text-[#00D676]" />
        </div>
      ) : null}

      {hasError ? (
        <div
          data-player-control="true"
          className="absolute inset-0 z-30 bg-black/90 flex flex-col items-center justify-center gap-2 text-xs text-zinc-300 px-4 text-center"
        >
          <p className="font-semibold">Unable to play this source. Please switch server or language.</p>
          {streams.length > 1 && onSelectStreamIdx && (
            <button
              type="button"
              onClick={() => onSelectStreamIdx((activeStreamIdx + 1) % streams.length)}
              className="rounded-lg bg-[#00D676] px-3.5 py-1.5 text-xs font-bold text-[#051B11] cursor-pointer"
            >
              Try Next Server
            </button>
          )}
        </div>
      ) : null}

      {/* Locked State Pill (Tap to Unlock) */}
      {isLocked && (
        <div
          data-player-control="true"
          className={`absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 z-30 transition-opacity duration-200 ${
            showHud ? 'opacity-100' : 'opacity-45'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsLocked(false);
              bumpHud();
            }}
            className="flex items-center gap-2 rounded-full bg-black/75 border border-white/25 px-3.5 py-2 text-xs font-bold text-white shadow-xl backdrop-blur-md cursor-pointer"
          >
            <Lock className="w-4 h-4 text-amber-300" />
            <span>Locked · Tap to Unlock</span>
          </button>
        </div>
      )}

      {/* Full HUD Overlay (Clean Cinema Seek Bar & Controls) */}
      {!isLocked && (
        <div
          className={`absolute inset-0 z-20 flex flex-col justify-between transition-opacity duration-200 ${
            showHud || !isPlaying
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Top Gradient Bar: < Title [Lang][Quality]   ...   TV | Help | Setting */}
          <div
            data-player-control="true"
            onClick={(e) => e.stopPropagation()}
            className="flex items-start justify-between gap-2 px-3 sm:px-5 pt-2.5 sm:pt-3.5 pb-6 bg-gradient-to-b from-black/80 via-black/40 to-transparent text-white"
          >
            <div className="flex items-center gap-2 min-w-0">
              {(onClose || isLandscapeFullscreen) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isLandscapeFullscreen) {
                      void exitLandscapeFullscreen();
                    } else {
                      onClose?.();
                    }
                  }}
                  aria-label="Back"
                  className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              <h3 className="text-xs sm:text-sm font-bold tracking-tight truncate drop-shadow">
                {title} [{activeBadgeLang}][{activeQualityLabel}]
              </h3>
            </div>

            <div className="flex items-center gap-3 sm:gap-4 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleTheaterWide?.();
                  bumpHud();
                }}
                className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                  isTheaterWide ? 'text-[#00D676]' : 'text-white/95 hover:text-white'
                }`}
              >
                <Tv className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                <span>TV</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenu((m) => (m === 'help' ? 'none' : 'help'));
                }}
                className="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-white/95 hover:text-white cursor-pointer"
              >
                <HelpCircle className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                <span>Help</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveMenu((m) => (m === 'settings' ? 'none' : 'settings'));
                }}
                className="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-white/95 hover:text-white cursor-pointer"
              >
                <Settings className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                <span>Setting</span>
              </button>
            </div>
          </div>

          {/* Center Controls Row: Left Tap to Lock | Center (10 Rewind · Play/Pause · 10 Forward) */}
          <div className="relative flex items-center justify-center px-3 sm:px-5">
            {/* Middle-Left Tap to Lock */}
            <button
              type="button"
              data-player-control="true"
              onClick={(e) => {
                e.stopPropagation();
                setIsLocked(true);
                setActiveMenu('none');
                bumpHud(1600);
              }}
              className="absolute left-3 sm:left-5 flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-white/95 hover:bg-black/50 transition-colors cursor-pointer drop-shadow"
            >
              <Unlock className="w-4 h-4" />
              <span className="hidden xs:inline sm:inline">Tap to Lock</span>
            </button>

            {/* Center 10s Rewind · Big Play/Pause · 10s Forward */}
            <div
              data-player-control="true"
              className="flex items-center gap-7 sm:gap-11 text-white"
            >
              <button
                type="button"
                onClick={(e) => seekRelative(-10, e)}
                aria-label="Rewind 10 seconds"
                className="p-1.5 rounded-full hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
              >
                <Rewind10Icon />
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full hover:bg-white/15 active:scale-95 flex items-center justify-center transition-transform cursor-pointer drop-shadow-lg"
              >
                {isPlaying ? (
                  <Pause className="w-8 h-8 sm:w-9 sm:h-9 fill-white" />
                ) : (
                  <Play className="w-8 h-8 sm:w-9 sm:h-9 fill-white ml-1" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => seekRelative(10, e)}
                aria-label="Forward 10 seconds"
                className="p-1.5 rounded-full hover:bg-white/15 active:scale-95 transition-transform cursor-pointer"
              >
                <Forward10Icon />
              </button>
            </div>
          </div>

          {/* Bottom Normal Clean Seek Bar + Toolbar */}
          <div
            data-player-control="true"
            onClick={(e) => e.stopPropagation()}
            className="px-3 sm:px-5 pb-2.5 pt-6 bg-gradient-to-t from-black/90 via-black/55 to-transparent text-white space-y-2"
          >
            {/* Current Time — Clean Interactive Cinema Progress Track — Total Duration */}
            <div className="flex items-center gap-2.5">
              <span className="text-[11px] font-bold text-white/95 tabular-nums w-11 shrink-0 drop-shadow">
                {formatCinemaSec(displayTime)}
              </span>

              <div
                ref={seekBarRef}
                role="slider"
                aria-label="Seek video"
                aria-valuemin={0}
                aria-valuemax={Math.floor(duration || 0)}
                aria-valuenow={Math.floor(displayTime)}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setIsSeeking(true);
                  const next = calcSeekTimeFromPointer(e.clientX, e.clientY);
                  setScrubPreviewTime(next);
                  bumpHud();
                }}
                onPointerMove={(e) => {
                  if (!isSeeking) return;
                  e.stopPropagation();
                  const next = calcSeekTimeFromPointer(e.clientX, e.clientY);
                  setScrubPreviewTime(next);
                  bumpHud();
                }}
                onPointerUp={(e) => {
                  if (!isSeeking) return;
                  e.stopPropagation();
                  const next = calcSeekTimeFromPointer(e.clientX, e.clientY);
                  setIsSeeking(false);
                  setScrubPreviewTime(null);
                  seekAbsolute(next);
                }}
                onPointerCancel={() => {
                  setIsSeeking(false);
                  setScrubPreviewTime(null);
                }}
                className="relative flex-1 h-7 flex items-center cursor-pointer touch-none select-none"
              >
                {isSeeking && scrubPreviewTime !== null && (() => {
                  const clampedLeft = Math.max(10, Math.min(90, progressPercent));
                  if (storyboard && storyboard.urls.length > 0) {
                    const thumbW = 144;
                    const scale = thumbW / Math.max(1, storyboard.thumbWidth);
                    const thumbH = Math.round(storyboard.thumbHeight * scale);
                    const idx = Math.max(
                      0,
                      Math.min(
                        Math.max(0, storyboard.totalCount - 1),
                        Math.floor(scrubPreviewTime / Math.max(1, storyboard.interval))
                      )
                    );
                    const perSheet = Math.max(1, storyboard.columns * storyboard.rows);
                    const sheetIdx = Math.min(
                      storyboard.urls.length - 1,
                      Math.floor(idx / perSheet)
                    );
                    const localIdx = idx % perSheet;
                    const col = localIdx % storyboard.columns;
                    const row = Math.floor(localIdx / storyboard.columns);
                    const sheetUrl = storyboard.urls[sheetIdx];
                    return (
                      <div
                        className="pointer-events-none absolute bottom-8 -translate-x-1/2 rounded-lg overflow-hidden border border-white/25 bg-black shadow-2xl"
                        style={{ left: `${clampedLeft}%`, width: `${thumbW}px` }}
                      >
                        <div
                          style={{
                            width: `${thumbW}px`,
                            height: `${thumbH}px`,
                            backgroundImage: `url("${sheetUrl}")`,
                            backgroundRepeat: 'no-repeat',
                            backgroundSize: `${Math.round(storyboard.columns * storyboard.thumbWidth * scale)}px ${Math.round(storyboard.rows * storyboard.thumbHeight * scale)}px`,
                            backgroundPosition: `-${Math.round(col * thumbW)}px -${Math.round(row * thumbH)}px`,
                          }}
                        />
                        <div className="bg-black/90 py-0.5 text-center text-[11px] font-bold text-white tabular-nums">
                          {formatCinemaSec(scrubPreviewTime)}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div
                      className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-black/90 border border-white/20 px-2 py-0.5 text-[11px] font-bold text-white shadow-lg tabular-nums whitespace-nowrap"
                      style={{ left: `${clampedLeft}%` }}
                    >
                      {formatCinemaSec(scrubPreviewTime)}
                    </div>
                  );
                })()}

                <div className="relative w-full h-[3.5px] rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 bg-white/35"
                    style={{ width: `${bufferedPercent}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-white"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <div
                  className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)] transition-transform ${
                    isSeeking ? 'w-4 h-4 scale-110' : 'w-3 h-3'
                  }`}
                  style={{ left: `${progressPercent}%` }}
                />
              </div>

              <span className="text-[11px] font-bold text-zinc-300 tabular-nums w-11 text-right shrink-0 drop-shadow">
                {duration > 0 ? formatCinemaSec(duration) : '--:--'}
              </span>
            </div>

            {/* Bottom Toolbar: Play | Next | ... | Crop · Language · 1x · 720P · Bottom-Right Free-Fire Rotate Fullscreen */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-white" />
                  ) : (
                    <Play className="w-4 h-4 fill-white" />
                  )}
                </button>
                {hasNextEpisode && onNextEpisode && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNextEpisode();
                    }}
                    aria-label="Next Episode"
                    title="Next Episode"
                    className="h-8 px-2 rounded-lg hover:bg-white/15 flex items-center gap-1 text-[11px] font-bold text-white cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4 fill-white" />
                    <span className="hidden sm:inline">Next</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:gap-3 text-xs font-semibold">
                <button
                  type="button"
                  onClick={cycleCropMode}
                  className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-white/15 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Crop</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveMenu((m) => (m === 'language' ? 'none' : 'language'))}
                  className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-white/15 cursor-pointer"
                >
                  <Captions className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Language</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveMenu((m) => (m === 'speed' ? 'none' : 'speed'))}
                  className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-white/15 cursor-pointer tabular-nums"
                >
                  <Gauge className="w-3.5 h-3.5" />
                  <span>{playbackRate}x</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveMenu((m) => (m === 'quality' ? 'none' : 'quality'))}
                  className="rounded-md px-2 py-1 hover:bg-white/15 font-bold cursor-pointer tabular-nums"
                >
                  {activeQualityLabel}
                </button>

                <button
                  type="button"
                  data-testid="cinema-rotate-fullscreen-btn"
                  onClick={(e) => void toggleFullscreenAndRotate(e)}
                  aria-label={isLandscapeFullscreen ? 'Exit Fullscreen' : 'Fullscreen Rotate'}
                  title={isLandscapeFullscreen ? 'Exit Fullscreen' : 'Fullscreen & Rotate'}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-bold transition-all cursor-pointer border ${
                    isLandscapeFullscreen
                      ? 'bg-[#00D676]/20 border-[#00D676]/60 text-[#00D676]'
                      : 'bg-white/15 border-white/25 text-white hover:bg-white/25'
                  }`}
                >
                  {isLandscapeFullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <>
                      <RotateCw className="w-3.5 h-3.5" />
                      <Maximize2 className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Player Overlay Sheets (Settings / Language / Quality / Speed / Help) */}
      {activeMenu !== 'none' && !isLocked && (
        <div
          data-player-control="true"
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111622]/95 p-4 text-white shadow-2xl space-y-3 max-h-[85%] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h4 className="text-sm font-extrabold">
                {activeMenu === 'help'
                  ? 'Touch Gestures & Controls'
                  : activeMenu === 'language'
                  ? 'Audio Language & Subtitles'
                  : activeMenu === 'quality'
                  ? 'Video Quality & Servers'
                  : activeMenu === 'speed'
                  ? 'Playback Speed'
                  : 'Player Settings'}
              </h4>
              <button
                type="button"
                onClick={() => setActiveMenu('none')}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeMenu === 'help' && (
              <div className="space-y-2 text-xs text-zinc-300">
                <p>
                  <strong className="text-white">Drag Up/Down (Right side):</strong> Volume control
                </p>
                <p>
                  <strong className="text-white">Drag Up/Down (Left side):</strong> Screen Brightness
                </p>
                <p>
                  <strong className="text-white">Double-Tap Right / Left:</strong> Forward +5s / Rewind -5s
                </p>
                <p>
                  <strong className="text-white">Press &amp; Hold Screen:</strong> Instant 2x Speed until release
                </p>
                <p>
                  <strong className="text-white">Rotate Icon:</strong> Enter Fullscreen Landscape Mode
                </p>
              </div>
            )}

            {(activeMenu === 'speed' || activeMenu === 'settings') && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Speed</p>
                <div className="flex flex-wrap gap-1.5">
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => {
                        setPlaybackRate(sp);
                        setActiveMenu('none');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        playbackRate === sp
                          ? 'bg-[#00D676] text-[#051B11]'
                          : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(activeMenu === 'language' || activeMenu === 'settings') && (
              <div className="space-y-2.5">
                {languageChoices.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                      Audio Language
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {languageChoices.map((ch) => {
                        const isAct = ch.label.toLowerCase() === activeBadgeLang.toLowerCase();
                        return (
                          <button
                            key={ch.label}
                            type="button"
                            onClick={() => {
                              if (onSelectLanguage) {
                                onSelectLanguage(ch.label);
                              } else if (ch.streamIdx >= 0 && onSelectStreamIdx) {
                                onSelectStreamIdx(ch.streamIdx);
                              }
                              setActiveMenu('none');
                            }}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                              isAct
                                ? 'bg-[#00D676] text-[#051B11]'
                                : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                            }`}
                          >
                            {ch.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {subtitles.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                      Subtitles
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSubLang('off');
                          setActiveMenu('none');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          activeSubLang === 'off'
                            ? 'bg-[#00D676] text-[#051B11]'
                            : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                        }`}
                      >
                        Off
                      </button>
                      {subtitles.map((sub, i) => (
                        <button
                          key={`${sub.lang}-${i}`}
                          type="button"
                          onClick={() => {
                            setActiveSubLang(sub.lang || 'off');
                            setActiveMenu('none');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                            activeSubLang === sub.lang
                              ? 'bg-[#00D676] text-[#051B11]'
                              : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                          }`}
                        >
                          {sub.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {(activeMenu === 'quality' || activeMenu === 'settings') && streams.length > 0 && (() => {
              const langNorm = activeBadgeLang.toLowerCase();
              const indexed = streams.map((s, idx) => ({ s, idx }));
              const matchingLang = indexed.filter(
                ({ s }) => (s.label || '').toLowerCase() === langNorm
              );
              const others = indexed.filter(
                ({ s }) => (s.label || '').toLowerCase() !== langNorm
              );
              const ordered = matchingLang.length > 0 ? [...matchingLang, ...others] : indexed;
              return (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    Quality &amp; Server
                  </p>
                  <div className="grid grid-cols-1 gap-1.5">
                    {ordered.map(({ s, idx }) => (
                      <button
                        key={`${s.url}-${idx}`}
                        type="button"
                        onClick={() => {
                          onSelectStreamIdx?.(idx);
                          setActiveMenu('none');
                        }}
                        className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-between cursor-pointer ${
                          idx === activeStreamIdx
                            ? 'bg-[#00D676] text-[#051B11]'
                            : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                        }`}
                      >
                        <span>
                          {s.label || s.name} ({s.quality || 'HD'})
                        </span>
                        <span className="text-[10px] opacity-75 uppercase">{s.type}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
