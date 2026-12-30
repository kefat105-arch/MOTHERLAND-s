import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Flame, ChevronRight, Loader2, RefreshCw, VolumeX, Youtube, Music2, Camera, Globe, Shield, Tv, BookOpen } from 'lucide-react';
import type { ShortVideo } from '../types';
import { TranslatableText } from './common/ExpandableTranslatableText';
import {
  useOfflineMediaSrc,
} from '../services/offlineVideoEngine';
import { buildYouTubeEmbedUrl } from '../utils/youtubePlayerBridge';
import {
  claimManualFeedPlayback,
  pauseAllFeedAutoplay,
  registerAutoplayCandidate,
} from '../utils/feedAutoplayCoordinator';
import { warmVideoStreamFast, yieldPrewarmForActivePlayback } from '../utils/instantVideoPreloader';
import { markBrokenVideo } from '../services/brokenVideoGuard';
import { unwrapDirectMediaUrl } from '../services/standaloneSocialFeedService';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../utils/videoStallRecovery';

interface HomeShortsCarouselProps {
  offset: number;
  shorts: ShortVideo[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenShorts: (list: ShortVideo[], startIndex: number) => void;
}

interface ShortPreviewCardProps {
  short: ShortVideo;
  isActivePreview: boolean;
  cardRef: (el: HTMLButtonElement | null) => void;
  onClick: () => void;
}

const ShortPreviewCard: React.FC<ShortPreviewCardProps> = ({
  short,
  isActivePreview,
  cardRef,
  onClick,
}) => {
  const [previewReady, setPreviewReady] = useState(false);
  const resolvedThumb = useOfflineMediaSrc(short.thumbnailUrl, false);
  const resolvedVideo = useOfflineMediaSrc(
    short.videoUrl ? short.videoUrl : undefined,
    Boolean(short.videoUrl)
  );

  const isYouTube = Boolean(short.youtubeId && (short.source === 'youtube' || !short.videoUrl) && !resolvedVideo.startsWith('blob:'));
  const lockedSrcRef = useRef<{ id: string; url: string } | null>(null);
  const nativeVideoSrc = (() => {
    if (isYouTube) return '';
    if (lockedSrcRef.current && lockedSrcRef.current.id === short.id) {
      return lockedSrcRef.current.url;
    }
    const rawCandidate = resolvedVideo || short.videoUrl || '';
    const candidate = unwrapDirectMediaUrl(rawCandidate) || rawCandidate;
    if (candidate) lockedSrcRef.current = { id: short.id, url: candidate };
    return candidate;
  })();

  useEffect(() => {
    setPreviewReady(false);
    if (!isActivePreview) lockedSrcRef.current = null;
  }, [isActivePreview, short.id]);

  const ytPreviewUrl =
    isActivePreview && isYouTube && short.youtubeId
      ? buildYouTubeEmbedUrl(short.youtubeId, {
          autoplay: true,
          controls: false,
          loop: true,
          mute: true,
          nocookie: true,
        })
      : '';

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={onClick}
      className={`flex-shrink-0 w-[132px] sm:w-[148px] aspect-[9/16] rounded-2xl overflow-hidden bg-black ml-floating-tile snap-start relative group text-left transition-all ${
        isActivePreview ? 'ring-2 ring-amber-400/70' : ''
      }`}
    >
      {/* Thumbnail poster (remains visible until muted video preview starts playing) */}
      {(resolvedThumb || short.thumbnailUrl) ? (
        <img
          src={resolvedThumb || short.thumbnailUrl}
          alt={short.title}
          referrerPolicy="no-referrer"
          loading="lazy"
          className={`w-full h-full object-cover group-hover:scale-105 transition-all duration-300 ${
            isActivePreview && previewReady ? 'opacity-0' : 'opacity-100'
          }`}
        />
      ) : (
        <div className="w-full h-full bg-slate-900" />
      )}

      {/* Muted Live Preview Player (plays ONLY on the centered active card while strip is in viewport) */}
      {isActivePreview && nativeVideoSrc ? (
        <video
          src={nativeVideoSrc}
          poster={resolvedThumb || short.thumbnailUrl || undefined}
          autoPlay
          muted
          playsInline
          loop
          preload="auto"
          onError={() => {
            markBrokenVideo({
              id: short.id,
              videoUrl: short.videoUrl,
              source: short.source,
              reason: 'short_preview_video_error',
            });
          }}
          onLoadedMetadata={() => {}}
          onLoadedData={(e) => {
            setPreviewReady(true);
            if (e.currentTarget.videoWidth === 0 && e.currentTarget.videoHeight === 0) {
              markBrokenVideo({
                id: short.id,
                videoUrl: short.videoUrl,
                source: short.source,
                reason: 'short_preview_audio_only',
              });
            }
          }}
          onWaiting={(e) => {
            yieldPrewarmForActivePlayback(2000);
            handleVideoStallOrWait(e.currentTarget, { isExpectedPlaying: () => isActivePreview });
          }}
          onStalled={(e) => {
            yieldPrewarmForActivePlayback(2000);
            handleVideoStallOrWait(e.currentTarget, { isExpectedPlaying: () => isActivePreview });
          }}
          onPlaying={(e) => {
            clearVideoStallRecovery(e.currentTarget);
            setPreviewReady(true);
          }}
          onPause={(e) => {
            if (isVideoRecoveringStall(e.currentTarget)) return;
            clearVideoStallRecovery(e.currentTarget);
          }}
          onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
          onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
          onCanPlay={(e) => {
            setPreviewReady(true);
            if (isActivePreview && e.currentTarget.paused) {
              e.currentTarget.play().catch(() => {});
            }
          }}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />
      ) : isActivePreview && ytPreviewUrl ? (
        <iframe
          src={ytPreviewUrl}
          loading="eager"
          title={short.title || 'Short preview'}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          onLoad={() => setPreviewReady(true)}
          className={`absolute inset-0 w-full h-full border-0 pointer-events-none scale-[1.28] transition-opacity duration-150 ${
            previewReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : null}

      <span className="absolute top-2 left-2 z-10 px-1.5 py-0.5 rounded-md ml-glass-icon-dark text-white text-[9px] font-semibold inline-flex items-center gap-1 pointer-events-none">
        {short.source === 'youtube' ? (
          <>
            <Youtube className="w-2.5 h-2.5 text-red-400" /> YouTube
          </>
        ) : short.source === 'tiktok' ? (
          <>
            <Music2 className="w-2.5 h-2.5 text-pink-400" /> TikTok
          </>
        ) : short.source === 'instagram' ? (
          <>
            <Camera className="w-2.5 h-2.5 text-amber-400" /> Instagram
          </>
        ) : short.source === 'facebook' ? (
          <>
            <Globe className="w-2.5 h-2.5 text-blue-400" /> Facebook
          </>
        ) : short.source === 'rednote' ? (
          <>
            <BookOpen className="w-2.5 h-2.5 text-rose-400" /> RedNote
          </>
        ) : short.source === 'bilibili' ? (
          <>
            <Tv className="w-2.5 h-2.5 text-sky-400" /> Bilibili
          </>
        ) : short.source === 'douyin' ? (
          <>
            <Flame className="w-2.5 h-2.5 text-cyan-300" /> Douyin
          </>
        ) : (
          <>
            <Shield className="w-2.5 h-2.5 text-[#D0AF72]" /> MOTHERLAND
          </>
        )}
      </span>

      {/* Muted reel preview badge (Facebook style: silent scroll preview, tap for sound) */}
      {isActivePreview && (
        <span
          aria-label="Muted preview"
          className="absolute top-2 right-2 z-10 w-6 h-6 rounded-full ml-glass-icon-dark flex items-center justify-center text-white/90 pointer-events-none"
        >
          <VolumeX className="w-3 h-3" />
        </span>
      )}

      <div className="absolute inset-0 bg-gradient-to-t from-[#13161C]/90 via-[#13161C]/10 to-transparent pointer-events-none" />
      <div className="absolute bottom-2.5 left-2.5 right-2.5 pointer-events-none">
        <p className="text-[11px] font-bold text-white line-clamp-2 leading-snug drop-shadow">
          <TranslatableText text={short.title} showToggle={false} />
        </p>
        <p className="text-[10px] text-white/75 mt-1 tabular-nums">
          {short.stats.views.toLocaleString()} views
        </p>
      </div>
    </button>
  );
};

export const HomeShortsCarousel: React.FC<HomeShortsCarouselProps> = ({
  offset,
  shorts,
  isLoading,
  error,
  onRetry,
  onOpenShorts,
}) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [isStripActiveInViewport, setIsStripActiveInViewport] = useState(false);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const hRafRef = useRef(false);
  const hSettleTimerRef = useRef<number | null>(null);
  const stripCandidateId = `home_shorts_strip_${offset}`;

  const cycleShift = offset > 0 ? Math.floor(offset / 5) * 5 + 5 : 0;
  const rotated =
    shorts.length > 5 && cycleShift > 0
      ? [...shorts.slice(cycleShift % shorts.length), ...shorts.slice(0, cycleShift % shorts.length)]
      : shorts;
  const visibleSlice = rotated.slice(0, 10);

  useEffect(() => {
    visibleSlice.slice(0, 3).forEach((s) => {
      if (s.source !== 'youtube' && s.videoUrl) {
        warmVideoStreamFast(s.videoUrl, 'home');
      }
    });
  }, [visibleSlice.length, visibleSlice[0]?.id, visibleSlice[1]?.id, visibleSlice[2]?.id]);

  // Register this carousel strip with the global single-active-media coordinator
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || visibleSlice.length === 0) {
      setIsStripActiveInViewport(false);
      return;
    }
    return registerAutoplayCandidate({
      id: stripCandidateId,
      element: el,
      onActivate: () => setIsStripActiveInViewport(true),
      onDeactivate: () => setIsStripActiveInViewport(false),
    });
  }, [stripCandidateId, visibleSlice.length]);

  useEffect(() => {
    return () => {
      if (hSettleTimerRef.current !== null) {
        window.clearTimeout(hSettleTimerRef.current);
      }
    };
  }, []);

  const recomputeHorizontalActive = useCallback(() => {
    const scroller = scrollContainerRef.current;
    if (!scroller || visibleSlice.length === 0) return;

    const scrollerRect = scroller.getBoundingClientRect();
    if (scrollerRect.width <= 0) return;

    // Pick the card closest to the left-center sweet spot (Facebook Reels feel: card 0 starts immediately, swiping left-to-right smoothly switches active card)
    const targetX =
      scroller.scrollLeft <= 12
        ? scrollerRect.left + 80
        : scrollerRect.left + scrollerRect.width * 0.45;

    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < visibleSlice.length; i++) {
      const card = cardRefs.current[i];
      if (!card) continue;
      const rect = card.getBoundingClientRect();
      const visibleW = Math.max(
        0,
        Math.min(rect.right, scrollerRect.right) - Math.max(rect.left, scrollerRect.left)
      );
      const ratio = rect.width > 0 ? visibleW / rect.width : 0;
      if (ratio < 0.45) continue;
      const cardCenter = (rect.left + rect.right) / 2;
      const dist = Math.abs(cardCenter - targetX);
      const score = ratio * 150 - dist * 0.6;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    setActiveCardIndex((prev) => (prev === bestIdx ? prev : bestIdx));
  }, [visibleSlice.length]);

  useEffect(() => {
    if (!isStripActiveInViewport) return;
    recomputeHorizontalActive();
  }, [isStripActiveInViewport, recomputeHorizontalActive]);

  const handleHorizontalScroll = () => {
    if (!isStripActiveInViewport) {
      claimManualFeedPlayback(stripCandidateId);
    }
    if (!hRafRef.current) {
      hRafRef.current = true;
      window.requestAnimationFrame(() => {
        hRafRef.current = false;
        recomputeHorizontalActive();
      });
    }
    if (hSettleTimerRef.current !== null) {
      window.clearTimeout(hSettleTimerRef.current);
    }
    hSettleTimerRef.current = window.setTimeout(() => {
      hSettleTimerRef.current = null;
      recomputeHorizontalActive();
    }, 95);
  };

  const handleOpenCard = (targetIndex: number) => {
    pauseAllFeedAutoplay();
    onOpenShorts(shorts, targetIndex);
  };

  return (
    <section
      ref={sectionRef}
      data-testid="home-small-video-strip"
      data-horizontal-strip="true"
      data-no-pull-refresh="true"
      className="ml-glass rounded-2xl p-3.5 w-full min-w-0"
    >
      <div className="flex items-center justify-between mb-3 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--accent-gold)] shrink-0">
            <Flame className="w-4 h-4" />
          </div>
          <h3 className="font-bold text-sm text-[var(--text-primary)] truncate">Small Video</h3>
        </div>
        <button
          type="button"
          onClick={() => handleOpenCard(0)}
          className="text-xs font-bold text-[var(--accent-primary)] ml-glass-chip flex items-center gap-0.5 h-8 px-2.5 rounded-xl shrink-0 cursor-pointer"
        >
          <span>Watch all</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {rotated.length === 0 ? (
        isLoading ? (
          <div className="flex items-stretch gap-2.5 overflow-hidden pb-1">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="flex-shrink-0 w-[132px] sm:w-[148px] aspect-[9/16] rounded-2xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] px-3.5 py-4">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                {error || 'No Small Videos available right now'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Tap Retry to fetch the latest vertical videos.
              </p>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="ml-flame-box px-3 py-2 rounded-xl text-xs font-bold text-[var(--text-primary)] shrink-0 inline-flex items-center gap-1.5"
            >
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Retry</span>
            </button>
          </div>
        )
      ) : (
        <div
          ref={scrollContainerRef}
          onScroll={handleHorizontalScroll}
          data-horizontal-strip="true"
          className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1 touch-pan-xy"
        >
          {visibleSlice.map((short, idx) => {
            const actualIndex = shorts.findIndex((s) => s.id === short.id);
            const isActivePreview = isStripActiveInViewport && idx === activeCardIndex;
            return (
              <ShortPreviewCard
                key={`${short.id}-${offset}`}
                short={short}
                isActivePreview={isActivePreview}
                cardRef={(el) => {
                  cardRefs.current[idx] = el;
                }}
                onClick={() => handleOpenCard(actualIndex >= 0 ? actualIndex : 0)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
};
