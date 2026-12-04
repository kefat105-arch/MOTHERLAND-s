import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Radio, ChevronRight, Loader2, RefreshCw, VolumeX, Eye } from 'lucide-react';
import type { LongVideo, ShortVideo } from '../types';
import { TranslatableText } from './common/ExpandableTranslatableText';
import { useOfflineConnectivity, useOfflineMediaSrc } from '../services/offlineVideoEngine';
import { buildYouTubeEmbedUrl } from '../utils/youtubePlayerBridge';
import {
  claimManualFeedPlayback,
  pauseAllFeedAutoplay,
  registerAutoplayCandidate,
} from '../utils/feedAutoplayCoordinator';

interface HomeLiveCarouselProps {
  offset: number;
  liveStreams: LongVideo[];
  isLoading: boolean;
  onRetry: () => void;
  onOpenLiveAsShorts: (list: ShortVideo[], startIndex: number) => void;
  onOpenLiveHub?: () => void;
}

export function mapLiveVideoToShort(live: LongVideo): ShortVideo {
  const ytId =
    live.youtubeId ||
    (live.id && !live.id.startsWith('http') && live.id.length === 11 ? live.id : undefined);
  return {
    id: live.id || ytId || `live_${Date.now()}`,
    source: live.source === 'youtube' || ytId ? 'youtube' : live.source || 'youtube',
    youtubeId: ytId,
    videoUrl: ytId ? '' : live.videoUrl || '',
    thumbnailUrl:
      live.thumbnailUrl ||
      (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : ''),
    title: live.title || 'Live Broadcast',
    caption: live.description || live.title || '',
    hashtags: Array.from(new Set(['LIVE', ...(live.tags || [])])),
    durationSeconds: 0,
    aspectRatio: '9:16',
    isLive: true,
    liveViewers: live.liveViewers,
    creator: {
      id: live.channel?.id || `live_ch_${live.id}`,
      name: live.channel?.title || 'Live Channel',
      username: (live.channel?.title || 'live').toLowerCase().replace(/\s+/g, ''),
      avatar: live.channel?.avatar || '',
      isVerified: Boolean(live.channel?.isVerified),
    },
    stats: {
      views: live.liveViewers || live.stats?.views || 0,
      likes: live.stats?.likes || 0,
      comments: live.stats?.comments || 0,
      shares: 0,
    },
    createdAt: live.publishedAt || new Date().toISOString(),
  };
}

interface LivePreviewCardProps {
  live: LongVideo;
  isActivePreview: boolean;
  isOnline: boolean;
  cardRef: (el: HTMLButtonElement | null) => void;
  onClick: () => void;
}

const LivePreviewCard: React.FC<LivePreviewCardProps> = ({
  live,
  isActivePreview,
  isOnline,
  cardRef,
  onClick,
}) => {
  const [previewReady, setPreviewReady] = useState(false);
  const resolvedThumb = useOfflineMediaSrc(live.thumbnailUrl, false);
  const ytId =
    live.youtubeId ||
    (live.id && live.id.length === 11 && !live.id.includes('/') ? live.id : '');

  useEffect(() => {
    setPreviewReady(false);
  }, [isActivePreview, live.id]);

  const ytPreviewUrl =
    isActivePreview && ytId && isOnline
      ? buildYouTubeEmbedUrl(ytId, {
          autoplay: true,
          controls: false,
          loop: false,
          mute: true,
          nocookie: true,
        })
      : '';

  const viewerCount = live.liveViewers || live.stats?.views || 0;

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={onClick}
      className={`flex-shrink-0 w-[132px] sm:w-[148px] aspect-[9/16] rounded-2xl overflow-hidden bg-black border snap-start relative group text-left shadow-sm transition-all ${
        isActivePreview
          ? 'border-red-500/80 ring-1 ring-red-500/40'
          : 'border-[var(--border-subtle)]'
      }`}
    >
      {resolvedThumb || live.thumbnailUrl ? (
        <img
          src={resolvedThumb || live.thumbnailUrl}
          alt={live.title}
          loading="lazy"
          className={`w-full h-full object-cover group-hover:scale-105 transition-all duration-300 ${
            isActivePreview && previewReady ? 'opacity-0' : 'opacity-100'
          }`}
        />
      ) : (
        <div className="w-full h-full bg-slate-900" />
      )}

      {isActivePreview && ytPreviewUrl && (
        <iframe
          src={ytPreviewUrl}
          title={live.title || 'Live preview'}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          onLoad={() => window.setTimeout(() => setPreviewReady(true), 240)}
          className={`absolute inset-0 w-full h-full border-0 pointer-events-none scale-[1.78] transition-opacity duration-300 ${
            previewReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Pulsing Red LIVE + Source Platform Badge */}
      <div className="absolute top-2 left-2 z-10 flex items-center gap-1 pointer-events-none">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-600/95 text-white text-[9px] font-extrabold tracking-wide shadow">
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
          LIVE
        </span>
        {live.source && (
          <span className="px-1.5 py-0.5 rounded-md bg-black/65 backdrop-blur-sm text-white/90 text-[8px] font-bold uppercase tracking-wider border border-white/15">
            {live.source === 'motherland' ? 'ML' : live.source === 'youtube' ? 'YT' : live.source.slice(0, 2)}
          </span>
        )}
      </div>

      {/* Muted preview badge while scrolling horizontally */}
      {isActivePreview && (
        <span
          aria-label="Muted preview"
          className="absolute top-2 right-2 z-10 w-6 h-6 rounded-full bg-black/60 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white/90 pointer-events-none"
        >
          <VolumeX className="w-3 h-3" />
        </span>
      )}

      <div className="absolute inset-0 bg-gradient-to-t from-[#13161C]/95 via-[#13161C]/15 to-transparent pointer-events-none" />
      <div className="absolute bottom-2.5 left-2.5 right-2.5 pointer-events-none">
        <p className="text-[11px] font-bold text-white line-clamp-2 leading-snug drop-shadow">
          <TranslatableText text={live.title} showToggle={false} />
        </p>
        <div className="flex items-center justify-between gap-1.5 mt-1.5 text-[10px] text-white/85 tabular-nums">
          <div className="flex items-center gap-1 min-w-0">
            {live.channel?.avatar && (
              <img
                src={live.channel.avatar}
                alt={live.channel.title}
                className="w-4 h-4 rounded-full object-cover border border-white/30 shrink-0"
              />
            )}
            <span className="truncate font-semibold">{live.channel?.title || 'Creator Live'}</span>
          </div>
          {viewerCount > 0 && (
            <span className="inline-flex items-center gap-0.5 shrink-0 text-red-300 font-bold">
              <Eye className="w-2.5 h-2.5" />
              {viewerCount >= 1000
                ? `${(viewerCount / 1000).toFixed(1).replace(/\.0$/, '')}K`
                : viewerCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
};

export const HomeLiveCarousel: React.FC<HomeLiveCarouselProps> = ({
  offset,
  liveStreams,
  isLoading,
  onRetry,
  onOpenLiveAsShorts,
  onOpenLiveHub,
}) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [isStripActiveInViewport, setIsStripActiveInViewport] = useState(false);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const { isOnline } = useOfflineConnectivity();
  const hRafRef = useRef(false);
  const hSettleTimerRef = useRef<number | null>(null);
  const stripCandidateId = `home_live_strip_${offset}`;

  const rotated =
    liveStreams.length > 0 && offset > 0 && liveStreams.length > 3
      ? [
          ...liveStreams.slice(offset % liveStreams.length),
          ...liveStreams.slice(0, offset % liveStreams.length),
        ]
      : liveStreams;
  const visibleSlice = rotated.slice(0, 10);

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

  const handleOpenLiveCard = (targetLiveId: string) => {
    pauseAllFeedAutoplay();
    const mappedList = rotated.map(mapLiveVideoToShort);
    const targetIdx = mappedList.findIndex((s) => s.id === targetLiveId);
    onOpenLiveAsShorts(mappedList, targetIdx >= 0 ? targetIdx : 0);
  };

  if (!isLoading && visibleSlice.length === 0) {
    return null;
  }

  return (
    <section
      ref={sectionRef}
      data-testid="home-live-video-strip"
      data-horizontal-strip="true"
      data-no-pull-refresh="true"
      className="ml-glass rounded-2xl p-3.5 w-full min-w-0"
    >
      <div className="flex items-center justify-between mb-3 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-red-500/15 border border-red-500/35 flex items-center justify-center text-red-500 shrink-0">
            <Radio className="w-4 h-4 animate-pulse" />
          </div>
          <h3 className="font-bold text-sm text-[var(--text-primary)] truncate">
            Live Video
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            if (visibleSlice.length > 0) {
              handleOpenLiveCard(visibleSlice[0].id);
            } else {
              onOpenLiveHub?.();
            }
          }}
          className="text-xs font-bold text-red-500 hover:underline flex items-center gap-0.5 min-h-[36px] px-1 shrink-0"
        >
          <span>Watch live</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {visibleSlice.length === 0 ? (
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
            <p className="text-xs font-bold text-[var(--text-primary)]">
              No live broadcasts available right now
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="ml-flame-box px-3 py-2 rounded-xl text-xs font-bold text-[var(--text-primary)] shrink-0 inline-flex items-center gap-1.5"
            >
              {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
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
          {visibleSlice.map((live, idx) => {
            const isActivePreview = isStripActiveInViewport && idx === activeCardIndex;
            return (
              <LivePreviewCard
                key={`${live.id}-${offset}`}
                live={live}
                isActivePreview={isActivePreview}
                isOnline={isOnline}
                cardRef={(el) => {
                  cardRefs.current[idx] = el;
                }}
                onClick={() => handleOpenLiveCard(live.id)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
};
