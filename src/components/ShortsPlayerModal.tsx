import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  ArrowLeft,
  MoreVertical,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Youtube,
  Shield,
  UserPlus,
  UserCheck,
  Check,
  Loader2,
  ChevronUp,
  ChevronDown,
  ExternalLink,
  Copy,
  Gauge,
  Download,
  CheckCircle2,
  Music2,
  Camera,
  Globe,
  Tv,
  BookOpen,
  Flame,
} from 'lucide-react';
import {
  saveShortOffline,
  removeOfflineVideo,
  useOfflineVaultState,
  useOfflineMediaSrc,
  resolveOfflineMediaUrl,
} from '../services/offlineVideoEngine';
import type { PlatformSource, ShortVideo } from '../types';
import { api } from '../api';
import {
  buildYouTubeEmbedUrl,
  sendYTCommand,
  registerYTListeningHandshake,
  parseYTInfoMessage,
  recordVideoSwitchMetric,
} from '../utils/youtubePlayerBridge';
import { buildMotherlandVideoShareUrl, warmVideoThumbnail } from '../utils/videoShareLinks';
import { warmVideoStreamFast, yieldPrewarmForActivePlayback } from '../utils/instantVideoPreloader';
import { useBackHandler } from '../hooks/useBackNavigation';
import { markShortsConsumed, recordWatchedSuppression } from '../services/watchSuppression';
import { recordFeedSignal } from '../services/feedIntelligence';
import { prefetchCommentsForMedia } from '../services/comments/commentCacheEngine';
import { FireLikeIcon, FireDislikeIcon, TalkIcon, VaultIcon, BoostIcon } from './fire/MotherlandIcons';
import { FireRichText } from './fire/FireRichText';
import type { CreatorProfileTarget } from './CreatorProfileModal';
import { CollapsibleDescription } from './common/ExpandableTranslatableText';
import { VideoBrandOverlay } from './common/VideoBrandOverlay';
import { SupportButton } from './common/SupportButton';
import {
  canUseNativeVocalCanceler,
  prefetchVideoDubbing,
  useVideoVoiceDubbing,
} from '../services/videoVoiceDubbingService';
import {
  VideoVoiceLanguageMenuItem,
  VideoDubbingSubtitleBar,
} from './video/VideoVoiceMenuSection';
import {
  BROKEN_VIDEO_DETECTED_EVENT,
  BrokenVideoDetail,
  filterPlayableVideos,
  markBrokenVideo,
  matchesBrokenVideoDetail,
} from '../services/brokenVideoGuard';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../utils/videoStallRecovery';
import { unwrapDirectMediaUrl } from '../services/standaloneSocialFeedService';

interface ShortsPlayerModalProps {
  isOpen: boolean;
  isCommentsOpen?: boolean;
  shorts: ShortVideo[];
  initialIndex?: number;
  onClose: () => void;
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
  hasMoreShorts?: boolean;
  exhaustedNotice?: string;
  onOpenComments: (info: {
    postId?: string;
    youtubeVideoId?: string;
    title?: string;
    source?: PlatformSource;
    externalUrl?: string;
    creatorId?: string;
    creatorName?: string;
    creatorUsername?: string;
    creatorAvatar?: string;
    hasLiveTopStage?: boolean;
  }) => void;
  onOpenCreator?: (target: CreatorProfileTarget) => void;
  onSupportChanged?: () => void;
  onHorizontalSwipe?: (direction: 'next' | 'prev') => void;
}

function formatShortTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const ShortsPlayerModal: React.FC<ShortsPlayerModalProps> = ({
  isOpen,
  isCommentsOpen = false,
  shorts,
  initialIndex = 0,
  onClose,
  onLoadMore,
  isLoadingMore = false,
  hasMoreShorts = true,
  exhaustedNotice = '',
  onOpenComments,
  onOpenCreator,
  onSupportChanged,
  onHorizontalSwipe,
}) => {
  const filterStrictShorts = (list: ShortVideo[]) =>
    filterPlayableVideos(list).filter((s) =>
      Boolean(s.isLive) ||
      (Array.isArray(s.hashtags) && s.hashtags.includes('LIVE')) ||
      (typeof s.durationSeconds === 'number'
        ? s.durationSeconds > 0 && s.durationSeconds <= 180
        : s.source !== 'youtube')
    );

  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [items, setItems] = useState<ShortVideo[]>(() => filterStrictShorts(shorts));
  const itemsRef = useRef<ShortVideo[]>(items);
  itemsRef.current = items;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const [isPlaying, setIsPlaying] = useState(true);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const [isMuted, setIsMuted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [fireBursts, setFireBursts] = useState<Array<{ id: number; x: number; y: number; tilt: number }>>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Per-short local interaction state
  const [dislikedMap, setDislikedMap] = useState<Record<string, boolean>>({});
  const [savedMap, setSavedMap] = useState<Record<string, boolean>>({});
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [actionNotice, setActionNotice] = useState<{ text: string; url?: string } | null>(null);
  const offlineVault = useOfflineVaultState();
  const [slotNativeSrcs, setSlotNativeSrcs] = useState<
    [{ id: string; url: string } | null, { id: string; url: string } | null]
  >([null, null]);

  // Playback progress & instant-switch zero-black-screen state
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const lastTimeUiAtRef = useRef(0);
  currentTimeRef.current = currentTime;
  durationRef.current = duration;
  const [isBuffering, setIsBuffering] = useState(true);
  const [frameReady, setFrameReady] = useState(false);

  // Live swipe / drag gesture state
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [dragHint, setDragHint] = useState<'next' | 'prev' | 'close' | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);

  // 2-Slot Pooled Players (alternating active & preloaded next slot for near-instant swipes)
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoSlotRefs = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const ytSlotRefs = useRef<[HTMLIFrameElement | null, HTMLIFrameElement | null]>([null, null]);
  const ytSlotInitialSrcRef = useRef<[string, string]>(['', '']);
  const ytSlotBoundVideoIdRef = useRef<[string, string]>(['', '']);
  const ytSlotReadyIdRef = useRef<[string, string]>(['', '']);
  const nativeSlotReadyIdRef = useRef<[string, string]>(['', '']);
  const switchStartMsRef = useRef<number>(performance.now());
  const metricLoggedKeyRef = useRef<string>('');
  const [ytSlotUrls, setYtSlotUrls] = useState<[string, string]>(['', '']);

  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartTimeRef = useRef<number>(0);
  const headerDragStartYRef = useRef<number | null>(null);
  const touchMovedRef = useRef(false);
  const lastTouchHandledAtRef = useRef<number>(0);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const lastBurstTimeRef = useRef<number>(0);
  const burstIdRef = useRef<number>(0);
  const hideControlsTimerRef = useRef<number | null>(null);

  // Register global edge-swipe / Android back handler
  useBackHandler('shorts-player-modal', isOpen, onClose, 70);

  const wasOpenRef = useRef(false);
  const userPausedRef = useRef(false);
  const [userPaused, setUserPaused] = useState(false);
  const lastYtAutoResumeAtRef = useRef(0);
  const silenceOriginalRef = useRef(false);
  const hardMuteOriginalRef = useRef(false);
  const duckVolumeRef = useRef(100);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  useEffect(() => {
    const strictIncoming = filterStrictShorts(shorts);
    if (!isOpen) {
      setItems(strictIncoming);
      return;
    }
    // While modal is open, NEVER remove or shift currently active / earlier items (prevents mid-watch skipping on suppression)
    setItems((prev) => {
      if (prev.length === 0) return strictIncoming;
      const existingIds = new Set(prev.map((s) => s.youtubeId || s.id));
      const appended = strictIncoming.filter((s) => !existingIds.has(s.youtubeId || s.id));
      return appended.length > 0 ? [...prev, ...appended] : prev;
    });
  }, [shorts, isOpen]);

  useEffect(() => {
    const onBroken = (event: Event) => {
      const detail = (event as CustomEvent<BrokenVideoDetail>).detail;
      if (!detail) return;
      setItems((prev) => {
        const idx = currentIndexRef.current;
        const next = prev.filter((item, i) => {
          if (isOpen && i === idx) return true;
          return !matchesBrokenVideoDetail(item, detail);
        });
        return next.length === prev.length ? prev : next;
      });
    };
    window.addEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    return () => window.removeEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
  }, [isOpen]);

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (justOpened) {
      const initialList = filterStrictShorts(shorts);
      setItems(initialList);
      const clamped = Math.max(0, Math.min(initialIndex, Math.max(0, initialList.length - 1)));
      setCurrentIndex(clamped);
      userPausedRef.current = false;
      setUserPaused(false);
      setIsPlaying(true);
      setDragOffsetY(0);
      setDragHint(null);
      setControlsVisible(true);
      setCurrentTime(0);
      setDuration(0);
      setMoreMenuOpen(false);
    } else if (!isOpen) {
      // Release iframe slots cleanly on modal close so background audio never lingers
      ytSlotInitialSrcRef.current = ['', ''];
      ytSlotBoundVideoIdRef.current = ['', ''];
      ytSlotReadyIdRef.current = ['', ''];
      nativeSlotReadyIdRef.current = ['', ''];
      setYtSlotUrls(['', '']);
      setFrameReady(false);
      setIsBuffering(false);
    }
  }, [isOpen, initialIndex]);

  // Pre-fetch next batch seamlessly well before reaching the end
  useEffect(() => {
    if (!isOpen || !hasMoreShorts || !onLoadMore || isLoadingMore) return;
    if (currentIndex >= Math.max(0, items.length - 5)) {
      onLoadMore();
    }
  }, [isOpen, currentIndex, items.length, onLoadMore, isLoadingMore, hasMoreShorts]);

  const watchedSecondsRef = useRef(0);
  const reportedShortRef = useRef(false);

  // Reset per-video counters & prepare instant frame readiness on index switch
  useEffect(() => {
    switchStartMsRef.current = performance.now();
    metricLoggedKeyRef.current = '';
    setCurrentTime(0);
    setDuration(0);
    userPausedRef.current = false;
    setUserPaused(false);
    setIsPlaying(true);
    setMoreMenuOpen(false);
    setActionNotice(null);
    watchedSecondsRef.current = 0;
    reportedShortRef.current = false;
  }, [currentIndex]);

  // Hydrate persistent MOTHERLAND likes, saves, comment counts, and creator support status on active Shorts
  useEffect(() => {
    if (!isOpen || items.length === 0) return;
    let active = true;
    const windowItems = items.slice(Math.max(0, currentIndex - 1), currentIndex + 5);
    const canonicalIds = windowItems.map((s) => (s.youtubeId ? `yt_${s.youtubeId}` : s.id));

    Promise.all([
      api.getVideoInteractions(canonicalIds),
      api.getToken() ? api.getFollowedCreators() : Promise.resolve({ creators: [] }),
    ])
      .then(([interRes, followedRes]) => {
        if (!active) return;
        const interMap = interRes.interactions || {};
        const followedList = followedRes.creators || [];

        setSavedMap((prev) => {
          const next = { ...prev };
          for (const s of windowItems) {
            const cid = s.youtubeId ? `yt_${s.youtubeId}` : s.id;
            const entry = interMap[cid] || interMap[s.id];
            if (entry?.saved) next[s.id] = true;
          }
          return next;
        });

        setItems((prev) =>
          prev.map((item) => {
            const cid = item.youtubeId ? `yt_${item.youtubeId}` : item.id;
            const entry = interMap[cid] || interMap[item.id];
            const isCreatorFollowed = followedList.some(
              (f) =>
                (f.creatorId && item.creator?.id && f.creatorId.toLowerCase() === item.creator.id.toLowerCase()) ||
                (f.displayName && item.creator?.name && f.displayName.toLowerCase() === item.creator.name.toLowerCase())
            );
            if (!entry && !isCreatorFollowed) return item;
            return {
              ...item,
              creator: {
                ...item.creator,
                isFollowing: isCreatorFollowed ? true : item.creator.isFollowing,
              },
              stats: {
                ...item.stats,
                likes: entry ? Math.max(item.stats.likes, entry.likes || 0) : item.stats.likes,
                comments: entry ? Math.max(item.stats.comments, entry.comments || 0) : item.stats.comments,
              },
              userInteractions: {
                ...item.userInteractions,
                isLiked: entry ? Boolean(entry.liked || item.userInteractions?.isLiked) : item.userInteractions?.isLiked,
              },
            };
          })
        );
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [isOpen, currentIndex, items.length]);

  // Track genuine Shorts watch (>=4s) for Watch History & immediate Shorts consumption suppression
  useEffect(() => {
    const activeShort = items[currentIndex];
    if (!isOpen || !activeShort) return;
    markShortsConsumed([activeShort.youtubeId || activeShort.id]);
    const flushShort = (isUnmounting = false) => {
      const w = watchedSecondsRef.current;
      const dur = durationRef.current;
      const cur = currentTimeRef.current;
      if (reportedShortRef.current) return;
      if (w < 4) {
        if (isUnmounting && w > 0 && w < 3) {
          reportedShortRef.current = true;
          recordFeedSignal({
            signalType: 'skip',
            videoId: activeShort.youtubeId || activeShort.id,
            creatorId: activeShort.creator.id,
            creatorName: activeShort.creator.name,
            title: activeShort.title,
            tags: activeShort.hashtags,
            watchSeconds: w,
            durationSeconds: Math.round(dur || 30),
          });
        }
        return;
      }
      reportedShortRef.current = true;
      recordWatchedSuppression(activeShort.id, activeShort.youtubeId);
      api
        .recordWatchProgress({
          videoId: activeShort.id,
          youtubeId: activeShort.youtubeId,
          videoType: 'short',
          source: activeShort.source,
          title: activeShort.title,
          thumbnailUrl: activeShort.thumbnailUrl,
          channelTitle: activeShort.creator.name,
          watchSeconds: Math.round(w),
          durationSeconds: Math.round(dur || 30),
          completed: dur > 0 ? cur / dur >= 0.85 : w >= 12,
        })
        .catch(() => {});
    };
    const tick = window.setInterval(() => {
      if (isPlayingRef.current) {
        watchedSecondsRef.current += 1;
        if (watchedSecondsRef.current >= 4) flushShort(false);
      }
    }, 1000);
    return () => {
      window.clearInterval(tick);
      flushShort(true);
    };
  }, [isOpen, currentIndex, items[currentIndex]?.id]);

  // Preload active + next 2 thumbnails, streams, and prefetch active comments for instant drawer open
  useEffect(() => {
    if (!isOpen) return;
    [items[currentIndex], items[currentIndex + 1], items[currentIndex + 2]].forEach((item, idx) => {
      if (!item) return;
      if (item.thumbnailUrl) warmVideoThumbnail(item.thumbnailUrl);
      if (idx <= 1 && item.source !== 'youtube' && item.videoUrl) warmVideoStreamFast(item.videoUrl, 'shorts');
      if (idx <= 1) {
        prefetchCommentsForMedia({
          postId: item.source === 'youtube' ? undefined : item.id,
          youtubeVideoId: item.youtubeId,
          source: item.source,
          externalUrl: item.videoUrl,
          originalUrl: item.videoUrl,
          delayMs: idx === 0 ? 120 : 650,
        });
      }
    });
  }, [isOpen, currentIndex, items.length]);

  const currentShort = items[currentIndex] || items[0];
  const nextShortItem = items[currentIndex + 1] || null;
  const currentShortRef = useRef<ShortVideo | undefined>(currentShort);
  const nextShortRef = useRef<ShortVideo | null>(nextShortItem);
  currentShortRef.current = currentShort;
  nextShortRef.current = nextShortItem;
  const activeSlot = (currentIndex % 2) as 0 | 1;
  const preloadSlot = ((currentIndex + 1) % 2) as 0 | 1;
  const isYouTube = Boolean(currentShort?.source === 'youtube' && currentShort?.youtubeId);
  const resolvedCurrentThumb = useOfflineMediaSrc(currentShort?.thumbnailUrl, false);

  // Resolve cached IndexedDB Blob URLs for native MOTHERLAND Shorts slots (scoped per item.id so slots never swap mid-playback!)
  useEffect(() => {
    if (!isOpen) {
      setSlotNativeSrcs([null, null]);
      ([0, 1] as const).forEach((s) => {
        const el = videoSlotRefs.current[s];
        if (el) {
          clearVideoStallRecovery(el);
          try {
            el.pause();
            if (el.getAttribute('src')) {
              el.removeAttribute('src');
              el.load();
            }
          } catch {
            // ignore
          }
        }
      });
      return;
    }
    let cancelled = false;
    const resolveSlot = async (slotIdx: 0 | 1, item: ShortVideo | null | undefined) => {
      if (!item || !item.videoUrl || (item.source === 'youtube' && !item.videoUrl)) {
        if (!cancelled) {
          setSlotNativeSrcs((prev) => {
            if (prev[slotIdx] === null) return prev;
            const next: [{ id: string; url: string } | null, { id: string; url: string } | null] = [...prev] as any;
            next[slotIdx] = null;
            return next;
          });
        }
        return;
      }
      const cachedUrl = await resolveOfflineMediaUrl(item.videoUrl, true);
      const rawNext = cachedUrl.startsWith('blob:') ? cachedUrl : item.videoUrl;
      const nextUrl = unwrapDirectMediaUrl(rawNext) || rawNext;
      if (!cancelled) {
        const vidEl = videoSlotRefs.current[slotIdx];
        // Never swap src mid-playback if the slot has already started loading/playing this video (unless switching to local blob)
        if (
          vidEl &&
          (nativeSlotReadyIdRef.current[slotIdx] === item.id || vidEl.currentTime > 0 || !vidEl.paused) &&
          !nextUrl.startsWith('blob:')
        ) {
          return;
        }
        if (
          vidEl &&
          nativeSlotReadyIdRef.current[slotIdx] === item.id &&
          vidEl.currentTime > 0.25 &&
          !vidEl.paused
        ) {
          return;
        }
        setSlotNativeSrcs((prev) => {
          const fallbackDirect = unwrapDirectMediaUrl(item.videoUrl) || item.videoUrl || '';
          const val = nextUrl || fallbackDirect;
          const existing = prev[slotIdx];
          if (existing?.id === item.id && existing?.url === val) return prev;
          const copy: [{ id: string; url: string } | null, { id: string; url: string } | null] = [...prev] as any;
          copy[slotIdx] = val ? { id: item.id, url: val } : null;
          return copy;
        });
      }
    };
    void resolveSlot(activeSlot, currentShort);
    void resolveSlot(preloadSlot, nextShortItem);
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    activeSlot,
    preloadSlot,
    currentShort?.id,
    currentShort?.videoUrl,
    currentShort?.source,
    nextShortItem?.id,
    nextShortItem?.videoUrl,
    nextShortItem?.source,
  ]);

  // Manage 2-Slot Pooled Playback & Background Pre-Cueing (Eliminates ~2-3s IFrame tear-down delay!)
  useEffect(() => {
    if (!isOpen || !currentShort) return;

    const alreadyCued = isYouTube
      ? Boolean(currentShort.youtubeId && ytSlotReadyIdRef.current[activeSlot] === currentShort.youtubeId)
      : nativeSlotReadyIdRef.current[activeSlot] === currentShort.id;

    setFrameReady(alreadyCued);
    setIsBuffering(false);

    // 1) Activate current Short on activeSlot
    if (isYouTube && currentShort.youtubeId) {
      const targetYtId = currentShort.youtubeId;
      const existingSrc = ytSlotInitialSrcRef.current[activeSlot];
      if (!existingSrc) {
        const url = buildYouTubeEmbedUrl(targetYtId, {
          autoplay: true,
          controls: false,
          loop: !currentShort.isLive,
          mute: isMutedRef.current || silenceOriginalRef.current,
        });
        ytSlotInitialSrcRef.current[activeSlot] = url;
        ytSlotBoundVideoIdRef.current[activeSlot] = targetYtId;
        setYtSlotUrls((prev) => {
          const copy: [string, string] = [...prev] as [string, string];
          copy[activeSlot] = url;
          return copy;
        });
      } else {
        const iframe = ytSlotRefs.current[activeSlot];
        if (ytSlotBoundVideoIdRef.current[activeSlot] === targetYtId) {
          // Pre-cued slot! Instant unmute/play/restart without network re-bootstrap
          sendYTCommand(iframe, 'seekTo', [0, true]);
          if (isMutedRef.current || silenceOriginalRef.current) {
            sendYTCommand(iframe, 'setVolume', [0]);
            sendYTCommand(iframe, 'mute');
          } else {
            sendYTCommand(iframe, 'setVolume', [duckVolumeRef.current]);
            sendYTCommand(iframe, 'unMute');
          }
          sendYTCommand(iframe, 'playVideo');
        } else {
          ytSlotBoundVideoIdRef.current[activeSlot] = targetYtId;
          ytSlotReadyIdRef.current[activeSlot] = '';
          sendYTCommand(iframe, 'loadVideoById', [{ videoId: targetYtId, startSeconds: 0 }]);
          if (isMutedRef.current || silenceOriginalRef.current) {
            sendYTCommand(iframe, 'setVolume', [0]);
            sendYTCommand(iframe, 'mute');
          } else {
            sendYTCommand(iframe, 'setVolume', [duckVolumeRef.current]);
            sendYTCommand(iframe, 'unMute');
          }
        }
      }
    } else if (!isYouTube && videoSlotRefs.current[activeSlot]) {
      const vid = videoSlotRefs.current[activeSlot];
      if (vid) {
        vid.playbackRate = playbackRate;
        vid.muted = isMutedRef.current || hardMuteOriginalRef.current;
        vid.volume = canUseNativeVocalCanceler(vid)
          ? 1
          : hardMuteOriginalRef.current
          ? 0
          : duckVolumeRef.current / 100;
        if (vid.currentTime > 0.25) vid.currentTime = 0;
        vid.play().catch((err) => {
          if (err?.name === 'NotAllowedError') {
            vid.muted = true;
            setIsMuted(true);
            vid.play().catch(() => {});
          }
        });
      }
    }

    // Ensure non-active slot stays paused immediately on switch
    if (ytSlotRefs.current[preloadSlot]) {
      sendYTCommand(ytSlotRefs.current[preloadSlot], 'pauseVideo');
      sendYTCommand(ytSlotRefs.current[preloadSlot], 'mute');
    }
    if (videoSlotRefs.current[preloadSlot]) {
      videoSlotRefs.current[preloadSlot]!.pause();
    }

    // Safety fallback only if player message lags; real frameReady comes from onLoadedData/onPlaying/YT playerState=1
    const revealTimer = window.setTimeout(() => {
      setFrameReady(true);
      setIsBuffering(false);
    }, 2400);

    return () => {
      window.clearTimeout(revealTimer);
    };
  }, [isOpen, currentIndex, currentShort?.id, currentShort?.youtubeId]);

  // Isolated background pre-cueing for nextShortItem so list updates never reset the currently playing Short!
  useEffect(() => {
    if (!isOpen || !nextShortItem) return;
    const preloadTimer = window.setTimeout(() => {
      prefetchVideoDubbing({
        dubKey: nextShortItem.youtubeId || nextShortItem.id,
        videoId: nextShortItem.id,
        youtubeId: nextShortItem.youtubeId,
        mediaUrl: nextShortItem.source !== 'youtube' ? nextShortItem.videoUrl : undefined,
        title: nextShortItem.title,
        description: nextShortItem.caption,
        creatorName: nextShortItem.creator.name,
      });
      if (nextShortItem.source === 'youtube' && nextShortItem.youtubeId) {
        const nextYtId = nextShortItem.youtubeId;
        if (!ytSlotInitialSrcRef.current[preloadSlot]) {
          const url = buildYouTubeEmbedUrl(nextYtId, {
            autoplay: false,
            controls: false,
            loop: !nextShortItem.isLive,
            mute: true,
          });
          ytSlotInitialSrcRef.current[preloadSlot] = url;
          ytSlotBoundVideoIdRef.current[preloadSlot] = nextYtId;
          setYtSlotUrls((prev) => {
            const copy: [string, string] = [...prev] as [string, string];
            copy[preloadSlot] = url;
            return copy;
          });
        } else if (ytSlotBoundVideoIdRef.current[preloadSlot] !== nextYtId) {
          ytSlotBoundVideoIdRef.current[preloadSlot] = nextYtId;
          ytSlotReadyIdRef.current[preloadSlot] = '';
          sendYTCommand(ytSlotRefs.current[preloadSlot], 'mute');
          sendYTCommand(ytSlotRefs.current[preloadSlot], 'cueVideoById', [{ videoId: nextYtId, startSeconds: 0 }]);
        }
      } else if (nextShortItem.source !== 'youtube' && nextShortItem.videoUrl && videoSlotRefs.current[preloadSlot]) {
        warmVideoStreamFast(nextShortItem.videoUrl, 'shorts');
      }
    }, 120);

    return () => {
      window.clearTimeout(preloadTimer);
    };
  }, [isOpen, preloadSlot, nextShortItem?.id, nextShortItem?.youtubeId]);

  // Sync play/pause & speed ONLY on activeSlot
  useEffect(() => {
    if (!isOpen || !currentShort) return;
    if (isYouTube) {
      sendYTCommand(ytSlotRefs.current[activeSlot], isPlaying ? 'playVideo' : 'pauseVideo');
      if (!isPlaying) setIsBuffering(false);
    } else if (videoSlotRefs.current[activeSlot]) {
      const vid = videoSlotRefs.current[activeSlot]!;
      vid.playbackRate = playbackRate;
      if (isPlaying) {
        vid.play().catch(() => {});
      } else {
        vid.pause();
        setIsBuffering(false);
      }
    }
  }, [isOpen, isPlaying, activeSlot, isYouTube, playbackRate, currentShort?.id]);

  // Sync mute state ONLY on activeSlot (preloadSlot stays muted!)
  useEffect(() => {
    if (!isOpen || !currentShort) return;
    if (isYouTube) {
      if (isMuted || silenceOriginalRef.current) {
        sendYTCommand(ytSlotRefs.current[activeSlot], 'setVolume', [0]);
        sendYTCommand(ytSlotRefs.current[activeSlot], 'mute');
      } else {
        sendYTCommand(ytSlotRefs.current[activeSlot], 'setVolume', [duckVolumeRef.current]);
        sendYTCommand(ytSlotRefs.current[activeSlot], 'unMute');
      }
    } else if (videoSlotRefs.current[activeSlot]) {
      const vid = videoSlotRefs.current[activeSlot]!;
      vid.muted = isMuted || hardMuteOriginalRef.current;
      vid.volume = canUseNativeVocalCanceler(vid)
        ? 1
        : hardMuteOriginalRef.current
        ? 0
        : duckVolumeRef.current / 100;
    }
  }, [isOpen, isMuted, activeSlot, isYouTube, currentShort?.id]);

  // Listen to YouTube IFrame player state & time updates per slot cleanly isolated by window source
  useEffect(() => {
    if (!isOpen) return;
    const onMessage = (event: MessageEvent) => {
      const curShort = currentShortRef.current;
      const nextItem = nextShortRef.current;
      // Check active slot first
      const activeFrame = ytSlotRefs.current[activeSlot];
      const activeParsed = activeFrame ? parseYTInfoMessage(event, activeFrame) : null;
      if (activeParsed) {
        const targetYtId = curShort?.youtubeId;
        if (typeof activeParsed.errorCode === 'number' && curShort) {
          if (!activeParsed.videoId || !targetYtId || activeParsed.videoId === targetYtId) {
            if ([100, 101, 150, 153].includes(activeParsed.errorCode)) {
              skipAndQuarantineShort(curShort, `shorts_yt_error_${activeParsed.errorCode}`);
            }
            return;
          }
        }
        if (!activeParsed.videoId || !targetYtId || activeParsed.videoId === targetYtId) {
          if (typeof activeParsed.currentTime === 'number') {
            const now = performance.now();
            if (now - lastTimeUiAtRef.current >= 250 || Math.abs(activeParsed.currentTime - currentTimeRef.current) >= 0.75) {
              lastTimeUiAtRef.current = now;
              setCurrentTime(activeParsed.currentTime);
            }
          }
          if (typeof activeParsed.duration === 'number' && activeParsed.duration > 0) setDuration(activeParsed.duration);
          if (typeof activeParsed.playerState === 'number') {
            if (activeParsed.playerState === 1) {
              setIsPlaying(true);
              setIsBuffering(false);
              setFrameReady(true);
              if (silenceOriginalRef.current || isMutedRef.current) {
                sendYTCommand(ytSlotRefs.current[activeSlot], 'setVolume', [0]);
                sendYTCommand(ytSlotRefs.current[activeSlot], 'mute');
              } else if (duckVolumeRef.current < 100) {
                sendYTCommand(ytSlotRefs.current[activeSlot], 'setVolume', [duckVolumeRef.current]);
                sendYTCommand(ytSlotRefs.current[activeSlot], 'unMute');
              }
              if (targetYtId) ytSlotReadyIdRef.current[activeSlot] = targetYtId;
              if (curShort && metricLoggedKeyRef.current !== curShort.id) {
                metricLoggedKeyRef.current = curShort.id;
                recordVideoSwitchMetric({
                  player: 'shorts',
                  videoId: targetYtId || curShort.id,
                  reusedPlayer: currentIndex > 0,
                  startupMs: Math.round(performance.now() - switchStartMsRef.current),
                });
              }
            } else if (activeParsed.playerState === 2) {
              if (userPausedRef.current) {
                setIsPlaying(false);
                setIsBuffering(false);
                setFrameReady(true);
              } else {
                const now = Date.now();
                if (now - lastYtAutoResumeAtRef.current > 800) {
                  lastYtAutoResumeAtRef.current = now;
                  sendYTCommand(ytSlotRefs.current[activeSlot], 'playVideo');
                }
              }
            } else if (activeParsed.playerState === 3) {
              setIsBuffering(true);
            } else if (activeParsed.playerState === 5 && targetYtId) {
              ytSlotReadyIdRef.current[activeSlot] = targetYtId;
            }
          }
          if (typeof activeParsed.muted === 'boolean' && !silenceOriginalRef.current) {
            setIsMuted(activeParsed.muted);
          }
        }
        return;
      }

      // Check preload slot so we know when nextShort finishes cuing silently in background
      const preloadFrame = ytSlotRefs.current[preloadSlot];
      const preloadParsed = preloadFrame ? parseYTInfoMessage(event, preloadFrame) : null;
      if (preloadParsed && typeof preloadParsed.errorCode === 'number' && nextItem?.youtubeId) {
        if (!preloadParsed.videoId || preloadParsed.videoId === nextItem.youtubeId) {
          markBrokenVideo({
            id: nextItem.id,
            youtubeId: nextItem.youtubeId,
            mediaUrl: nextItem.videoUrl,
            source: nextItem.source,
            reason: `shorts_preload_yt_error_${preloadParsed.errorCode}`,
          });
          setItems((prev) => prev.filter((item) => item.id !== nextItem.id));
        }
        return;
      }
      if (preloadParsed && preloadParsed.playerState === 5 && nextItem?.youtubeId) {
        if (!preloadParsed.videoId || preloadParsed.videoId === nextItem.youtubeId) {
          ytSlotReadyIdRef.current[preloadSlot] = nextItem.youtubeId;
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isOpen, activeSlot, preloadSlot, currentIndex, currentShort?.id, currentShort?.youtubeId, nextShortItem?.id, nextShortItem?.youtubeId]);

  const shortDubKey = currentShort ? currentShort.youtubeId || currentShort.id : null;
  const { language: shortVoiceLang, silenceOriginalAudio, hardMuteOriginalVideo, activeSubtitle: shortActiveSubtitle } = useVideoVoiceDubbing({
    dubKey: isOpen ? shortDubKey : null,
    videoId: currentShort?.id,
    youtubeId: currentShort?.youtubeId,
    mediaUrl: currentShort && !isYouTube ? currentShort.videoUrl : undefined,
    title: currentShort?.title,
    description: currentShort?.caption,
    creatorName: currentShort?.creator.name,
    isPlaying: Boolean(isOpen && currentShort && isPlaying),
    isMuted,
    currentTime,
    nativeVideoEl: isOpen && !isYouTube ? videoSlotRefs.current[activeSlot] : null,
    onDuckVideoAudio: (silence, volumeLevel) => {
      silenceOriginalRef.current = silence;
      const vol = silence ? 0 : volumeLevel ?? 100;
      duckVolumeRef.current = vol;
      const ytFrame = ytSlotRefs.current[activeSlot];
      if (isYouTube && ytFrame) {
        if (silence || isMutedRef.current) {
          sendYTCommand(ytFrame, 'setVolume', [0]);
          sendYTCommand(ytFrame, 'mute');
        } else {
          sendYTCommand(ytFrame, 'setVolume', [vol]);
          sendYTCommand(ytFrame, 'unMute');
        }
      }
      const vidEl = videoSlotRefs.current[activeSlot];
      if (vidEl && !canUseNativeVocalCanceler(vidEl)) {
        vidEl.volume = vol / 100;
        vidEl.muted = isMutedRef.current || silence;
      }
    },
  });
  useEffect(() => {
    silenceOriginalRef.current = silenceOriginalAudio;
    hardMuteOriginalRef.current = hardMuteOriginalVideo;
  }, [silenceOriginalAudio, hardMuteOriginalVideo]);

  const skipAndQuarantineShort = useCallback(
    (badShort: ShortVideo, reason: string) => {
      markBrokenVideo({
        id: badShort.id,
        youtubeId: badShort.youtubeId,
        mediaUrl: badShort.videoUrl,
        source: badShort.source,
        reason,
      });
      const currentList = itemsRef.current;
      const idx = currentIndexRef.current;
      const remaining = currentList.filter(
        (s) => s.id !== badShort.id && (!badShort.youtubeId || s.youtubeId !== badShort.youtubeId)
      );
      setItems(remaining);
      setDragOffsetY(0);
      setIsTransitioning(false);
      setFrameReady(false);
      setIsBuffering(true);
      if (remaining.length === 0) {
        if (hasMoreShorts && onLoadMore && !isLoadingMore) {
          onLoadMore();
        } else {
          onClose();
        }
        return;
      }
      setCurrentIndex(Math.min(idx, remaining.length - 1));
    },
    [hasMoreShorts, onLoadMore, isLoadingMore, onClose]
  );

  const goNext = useCallback(() => {
    if (currentIndex < items.length - 1) {
      setCurrentIndex((i) => Math.min(items.length - 1, i + 1));
      setDragOffsetY(0);
      setIsTransitioning(false);
    } else if (hasMoreShorts && onLoadMore && !isLoadingMore) {
      onLoadMore();
    }
  }, [currentIndex, items.length, hasMoreShorts, onLoadMore, isLoadingMore]);

  const goPrev = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((i) => Math.max(0, i - 1));
      setDragOffsetY(0);
      setIsTransitioning(false);
    }
  }, [currentIndex]);

  // Keyboard support
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest('input, textarea, select, [contenteditable="true"]')))
      ) {
        return;
      }
      if (e.key === 'Escape') {
        if (moreMenuOpen) setMoreMenuOpen(false);
        else onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => {
          const next = !p;
          userPausedRef.current = !next;
          setUserPaused(!next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, moreMenuOpen, onClose, goNext, goPrev]);

  const togglePlayPause = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      userPausedRef.current = !next;
      setUserPaused(!next);
      if (!next) {
        setControlsVisible(true);
        if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
      } else {
        setControlsVisible(true);
        if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = window.setTimeout(() => {
          setControlsVisible(false);
        }, 2800);
      }
      return next;
    });
  }, []);

  const toggleLike = async (forceLike = false) => {
    if (!currentShort) return;
    const targetIdx = currentIndex;
    const canonicalId = currentShort.youtubeId ? `yt_${currentShort.youtubeId}` : currentShort.id;
    const alreadyLiked = Boolean(currentShort.userInteractions?.isLiked);
    if (forceLike && alreadyLiked) return;
    const nextLiked = forceLike ? true : !alreadyLiked;

    if (!api.getToken()) {
      setActionNotice({
        text: 'Sign in on MOTHERLAND to save your reactions permanently.',
      });
      return;
    }

    if (nextLiked && dislikedMap[currentShort.id]) {
      setDislikedMap((d) => ({ ...d, [currentShort.id]: false }));
    }

    setItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== targetIdx) return item;
        return {
          ...item,
          stats: {
            ...item.stats,
            likes: Math.max(0, item.stats.likes + (nextLiked ? 1 : -1)),
          },
          userInteractions: {
            ...item.userInteractions,
            isLiked: nextLiked,
          },
        };
      })
    );

    try {
      const res = await api.reactToPost(canonicalId, 'like', {
        creatorId: currentShort.creator.id,
        creatorName: currentShort.creator.name,
        title: currentShort.title,
      });
      setActionNotice(null);
      setItems((prev) =>
        prev.map((item, idx) => {
          if (idx !== targetIdx) return item;
          return {
            ...item,
            stats: {
              ...item.stats,
              likes: Math.max(item.stats.likes, res.likes || 0),
            },
            userInteractions: {
              ...item.userInteractions,
              isLiked: Boolean(res.userInteractions?.isLiked ?? nextLiked),
            },
          };
        })
      );
      if (isYouTube && currentShort.youtubeId) {
        api.rateYouTubeVideo(currentShort.youtubeId, nextLiked ? 'like' : 'none').catch(() => {});
      }
    } catch {
      // Keep UI responsive cleanly
    }
  };

  const toggleDislike = () => {
    if (!currentShort || isYouTube) return;
    const nextDisliked = !dislikedMap[currentShort.id];
    setDislikedMap((prev) => ({ ...prev, [currentShort.id]: nextDisliked }));
    if (nextDisliked && currentShort.userInteractions?.isLiked) {
      void toggleLike(false);
    }
  };

  const handleSurfaceTap = (clientX: number, clientY: number) => {
    if (moreMenuOpen) {
      setMoreMenuOpen(false);
      return;
    }

    const now = Date.now();
    const isMultiTapBurst = now - lastTapTimeRef.current < 280 || now - lastBurstTimeRef.current < 380;
    if (isMultiTapBurst) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapTimeRef.current = 0;
      lastBurstTimeRef.current = now;
      void toggleLike(true);

      const rect = stageRef.current?.getBoundingClientRect();
      const burstId = ++burstIdRef.current;
      const burst = {
        id: burstId,
        x: rect ? clientX - rect.left : 180,
        y: rect ? clientY - rect.top : 300,
        tilt: ((burstId % 3) - 1) * 12,
      };
      setFireBursts((prev) => [...prev.slice(-5), burst]);
      window.setTimeout(() => {
        setFireBursts((prev) => prev.filter((item) => item.id !== burstId));
      }, 750);
      return;
    }

    lastTapTimeRef.current = now;
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      togglePlayPause();
    }, 260);
  };

  // Native non-passive touch handling on the middle interactive capture zone
  const handleStageTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartTimeRef.current = Date.now();
    touchMovedRef.current = false;
    setDragOffsetX(0);
    setDragHint(null);
  };

  const handleStageTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null || touchStartXRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    const dx = e.touches[0].clientX - touchStartXRef.current;

    if (Math.abs(dy) > 8 || Math.abs(dx) > 8) {
      touchMovedRef.current = true;
    }

    if (!isCommentsOpen && Math.abs(dx) > Math.abs(dy) * 1.25 && Math.abs(dx) > 12) {
      setDragOffsetX(Math.max(-220, Math.min(220, dx * 0.65)));
      setDragOffsetY(0);
      setDragHint(null);
      return;
    }

    if (!isCommentsOpen && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
      setDragOffsetX(0);
      const damped = dy * 0.65;
      setDragOffsetY(Math.max(-220, Math.min(240, damped)));
      if (dy < -42 && (currentIndex < items.length - 1 || hasMoreShorts)) setDragHint('next');
      else if (dy > 42 && currentIndex > 0) setDragHint('prev');
      else if (dy > 85 && currentIndex === 0) setDragHint('close');
      else setDragHint(null);
    }
  };

  const handleStageTouchEnd = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null || touchStartXRef.current === null) return;
    const endY = e.changedTouches[0].clientY;
    const endX = e.changedTouches[0].clientX;
    const dy = endY - touchStartYRef.current;
    const dx = endX - touchStartXRef.current;
    const elapsed = Date.now() - touchStartTimeRef.current;

    touchStartYRef.current = null;
    touchStartXRef.current = null;
    setDragHint(null);
    setDragOffsetX(0);

    // 1. Bidirectional horizontal swipe (left-to-right OR right-to-left anywhere) dismisses or steps Shorts section
    if (
      !isCommentsOpen &&
      (Math.abs(dx) >= 68 || (Math.abs(dx) >= 36 && elapsed <= 260)) &&
      Math.abs(dy) < 65 &&
      Math.abs(dx) > Math.abs(dy) * 1.3
    ) {
      setDragOffsetY(0);
      if (onHorizontalSwipe) {
        onHorizontalSwipe(dx < 0 ? 'next' : 'prev');
      } else {
        onClose();
      }
      return;
    }

    // 2. Vertical swipe navigation
    if (!isCommentsOpen && Math.abs(dy) >= 48 && Math.abs(dy) > Math.abs(dx)) {
      if (dy < 0) {
        if (currentIndex < items.length - 1) {
          goNext();
        } else if (hasMoreShorts) {
          setDragOffsetY(0);
          onLoadMore?.();
        } else {
          setDragOffsetY(0);
        }
      } else if (currentIndex > 0) {
        goPrev();
      } else if (dy > 105) {
        setDragOffsetY(0);
        onClose();
      } else {
        setDragOffsetY(0);
      }
      return;
    }

    setDragOffsetY(0);

    // 3. Clean Tap (no drag)
    if (!touchMovedRef.current && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      lastTouchHandledAtRef.current = Date.now();
      handleSurfaceTap(endX, endY);
    }
  };

  // Top Header Swipe-Down Dismiss from ANY index
  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    headerDragStartYRef.current = e.touches[0].clientY;
  };
  const handleHeaderTouchMove = (e: React.TouchEvent) => {
    if (headerDragStartYRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - headerDragStartYRef.current;
    if (dy > 0) {
      setDragOffsetY(Math.min(260, dy * 0.75));
      if (dy > 80) setDragHint('close');
    }
  };
  const handleHeaderTouchEnd = (e: React.TouchEvent) => {
    if (headerDragStartYRef.current === null) return;
    const dy = e.changedTouches[0].clientY - headerDragStartYRef.current;
    headerDragStartYRef.current = null;
    setDragHint(null);
    setDragOffsetY(0);
    if (dy > 85) {
      onClose();
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaY) < 42) return;
    if (e.deltaY > 0) goNext();
    else goPrev();
  };

  const handleSeek = (val: number) => {
    setCurrentTime(val);
    if (isYouTube) {
      sendYTCommand(ytSlotRefs.current[activeSlot], 'seekTo', [val, true]);
    } else if (videoSlotRefs.current[activeSlot]) {
      videoSlotRefs.current[activeSlot]!.currentTime = val;
    }
  };

  const handleShare = async () => {
    if (!currentShort) return;
    const shareUrl = buildMotherlandVideoShareUrl({
      id: currentShort.id,
      youtubeId: currentShort.youtubeId,
      source: currentShort.source,
      isShort: true,
    });
    if (navigator.share) {
      try {
        await navigator.share({ title: currentShort.title, url: shareUrl });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    navigator.clipboard?.writeText(shareUrl);
    setCopiedId(currentShort.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (!isOpen) return null;

  if (items.length === 0 || !currentShort) {
    return (
      <div
        data-testid="shorts-player-modal"
        className="fixed inset-0 z-50 bg-[#101319] flex items-center justify-center select-none overflow-hidden"
      >
        <div className="relative w-full max-w-[440px] h-full sm:h-[94dvh] sm:rounded-3xl overflow-hidden bg-[#13161C] sm:border sm:border-white/15 flex flex-col justify-between p-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 rounded-full ml-glass-icon-dark text-white flex items-center justify-center"
              aria-label="Back from Small Video"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div
              data-testid="shorts-header-badge"
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full ml-glass-icon-dark text-xs text-white font-semibold"
            >
              <span className="w-2 h-2 rounded-full bg-[#D0AF72]" />
              <span>Small Video</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 rounded-full ml-glass-icon-dark text-white flex items-center justify-center"
              aria-label="Close Small Video"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 space-y-4">
            {isLoadingMore ? (
              <>
                <Loader2 className="w-8 h-8 animate-spin text-[#2B8A86]" />
                <p className="text-sm font-semibold text-white">Loading Small Videos...</p>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-white">No Small Videos available right now</p>
                <p className="text-xs text-white/70 max-w-xs">
                  {exhaustedNotice || 'Upload a vertical video or check back when creators share Small Videos.'}
                </p>
                <div className="flex items-center gap-2.5">
                  {onLoadMore && (
                    <button
                      type="button"
                      onClick={onLoadMore}
                      className="min-h-[42px] px-4 py-2 rounded-xl ml-glass-icon-dark text-amber-300 text-xs font-bold"
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[42px] px-4 py-2 rounded-xl ml-glass-icon-dark text-white text-xs font-bold"
                  >
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
          <div className="h-4" />
        </div>
      </div>
    );
  }

  const isLiked = Boolean(currentShort.userInteractions?.isLiked);
  const isDisliked = Boolean(dislikedMap[currentShort.id]);
  const isSaved = Boolean(savedMap[currentShort.id]);
  const nextShort = items[currentIndex + 1];
  const prevShort = currentIndex > 0 ? items[currentIndex - 1] : null;
  const atFeedBoundary = currentIndex >= items.length - 1;

  return (
    <div
      data-testid="shorts-player-modal"
      className={`fixed select-none overflow-hidden flex justify-center ${
        isCommentsOpen
          ? 'top-0 inset-x-0 h-[38dvh] z-[57] bg-black items-start'
          : 'inset-0 z-50 bg-[#101319] items-center'
      }`}
      onWheel={handleWheel}
    >
      {/* Centered 9:16 Stage (smoothly docks into top 38dvh when comments drawer is open) */}
      <div
        ref={stageRef}
        data-no-edge-back={!isCommentsOpen && items.length > 0 ? 'true' : undefined}
        className={`relative overflow-hidden bg-black flex items-center justify-center shadow-2xl ${
          isCommentsOpen
            ? 'w-full max-w-lg sm:max-w-2xl h-full rounded-none border-0'
            : 'w-full max-w-[440px] h-full sm:h-[94dvh] sm:rounded-3xl bg-[#13161C] sm:border sm:border-white/15'
        }`}
        style={{
          transform:
            dragOffsetX !== 0
              ? `translateX(${dragOffsetX}px)`
              : dragOffsetY !== 0
              ? `translateY(${dragOffsetY}px)`
              : 'translateY(0px)',
          opacity: dragOffsetX !== 0 ? Math.max(0.4, 1 - Math.abs(dragOffsetX) / 340) : 1,
          transition:
            (dragOffsetY === 0 && dragOffsetX === 0) || isTransitioning
              ? 'transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease'
              : 'none',
        }}
      >
        {/* Top Overlay Bar (Supports swipe-down dismiss on any video; ZERO total/index counters!) */}
        <div
          onTouchStart={handleHeaderTouchStart}
          onTouchMove={handleHeaderTouchMove}
          onTouchEnd={handleHeaderTouchEnd}
          className={`absolute top-0 left-0 right-0 z-30 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] bg-gradient-to-b from-black/80 via-black/30 to-transparent flex items-center justify-between touch-none transition-opacity duration-200 ${
            isCommentsOpen ? 'opacity-0 pointer-events-none' : controlsVisible ? 'opacity-100' : 'opacity-80'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-full ml-glass-icon-dark text-white flex items-center justify-center"
            title="Back"
            aria-label="Back from Small Video"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div
            data-testid="shorts-header-badge"
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full ml-glass-icon-dark text-xs text-white font-semibold"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                currentShort.isLive ? 'bg-red-500 animate-pulse' : 'bg-[#D0AF72]'
              }`}
            />
            <span>{currentShort.isLive ? 'LIVE Video' : 'Small Video'}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              className="w-11 h-11 rounded-full ml-glass-icon-dark text-white flex items-center justify-center"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <VolumeX className="w-5 h-5 text-[#D0AF72]" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-11 h-11 rounded-full ml-glass-icon-dark text-white flex items-center justify-center"
              aria-label="Close Small Video"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2-Slot Pooled Video Playback Layer (Instant Swap · Zero Black-Screen · Pre-Warmed Next Slot) */}
        <div className="relative w-full h-full flex items-center justify-center bg-black overflow-hidden">
          {([0, 1] as const).map((slot) => {
            const slotShort = slot === activeSlot ? currentShort : nextShortItem;
            const isActive = slot === activeSlot;
            const slotIsYt = Boolean(
              slotShort?.source === 'youtube' && slotShort?.youtubeId && !slotShort?.videoUrl
            );
            const hasYtSlotUrl = Boolean(ytSlotUrls[slot]);

            return (
              <div
                key={`shorts-slot-${slot}`}
                className={`absolute inset-0 w-full h-full ${
                  isActive ? 'z-[2] opacity-100' : 'z-0 opacity-0 pointer-events-none'
                }`}
              >
                {hasYtSlotUrl && ytSlotUrls[slot] && (slotIsYt || ytSlotUrls[slot]) && (
                  <iframe
                    ref={(el) => {
                      ytSlotRefs.current[slot] = el;
                    }}
                    src={ytSlotUrls[slot]}
                    loading="eager"
                    onLoad={() => {
                      registerYTListeningHandshake(ytSlotRefs.current[slot], slot + 1);
                      if (
                        slotShort?.youtubeId &&
                        ytSlotBoundVideoIdRef.current[slot] &&
                        ytSlotBoundVideoIdRef.current[slot] !== slotShort.youtubeId
                      ) {
                        ytSlotBoundVideoIdRef.current[slot] = slotShort.youtubeId;
                        sendYTCommand(
                          ytSlotRefs.current[slot],
                          isActive ? 'loadVideoById' : 'cueVideoById',
                          [{ videoId: slotShort.youtubeId, startSeconds: 0 }]
                        );
                      }
                      if (isActive) {
                        setFrameReady(true);
                        setIsBuffering(false);
                      }
                      if (isActive && (silenceOriginalRef.current || isMutedRef.current)) {
                        sendYTCommand(ytSlotRefs.current[slot], 'setVolume', [0]);
                        sendYTCommand(ytSlotRefs.current[slot], 'mute');
                      } else if (isActive && duckVolumeRef.current < 100) {
                        sendYTCommand(ytSlotRefs.current[slot], 'setVolume', [duckVolumeRef.current]);
                        sendYTCommand(ytSlotRefs.current[slot], 'unMute');
                      }
                    }}
                    title={slotShort?.title || 'Small Video'}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className={`w-full h-full border-0 pointer-events-none ${
                      slotShort && !slotIsYt ? 'hidden' : ''
                    }`}
                  />
                )}
                {isOpen && slotShort && !slotIsYt && slotShort.videoUrl && (
                  <video
                    ref={(el) => {
                      videoSlotRefs.current[slot] = el;
                    }}
                    src={
                      (slotNativeSrcs[slot]?.id === slotShort.id ? slotNativeSrcs[slot]?.url : undefined) ||
                      unwrapDirectMediaUrl(slotShort.videoUrl) ||
                      slotShort.videoUrl
                    }
                    poster={(isActive ? resolvedCurrentThumb : slotShort.thumbnailUrl) || undefined}
                    preload="auto"
                    loop
                    playsInline
                    muted={!isActive || isMuted || hardMuteOriginalVideo}
                    onError={() => {
                      const handleBrokenNativeShort = () => {
                        const activeItem = itemsRef.current[currentIndexRef.current];
                        if (isActive || activeItem?.id === slotShort.id) {
                          skipAndQuarantineShort(slotShort, 'shorts_video_error');
                        } else {
                          markBrokenVideo({
                            id: slotShort.id,
                            youtubeId: slotShort.youtubeId,
                            mediaUrl: slotShort.videoUrl,
                            source: slotShort.source,
                            reason: 'shorts_preload_video_error',
                          });
                          setItems((prev) => prev.filter((item) => item.id !== slotShort.id));
                        }
                      };
                      const activeSrc =
                        (slotNativeSrcs[slot]?.id === slotShort.id ? slotNativeSrcs[slot]?.url : undefined) ||
                        slotShort.videoUrl;
                      const unwrapped = unwrapDirectMediaUrl(activeSrc);
                      if (unwrapped && unwrapped !== activeSrc) {
                        setSlotNativeSrcs((prev) => {
                          const next: [{ id: string; url: string } | null, { id: string; url: string } | null] =
                            [...prev] as any;
                          next[slot] = { id: slotShort.id, url: unwrapped };
                          return next;
                        });
                        return;
                      }
                      if (slotShort.videoUrl) {
                        void resolveOfflineMediaUrl(slotShort.videoUrl, true)
                          .then((blobUrl) => {
                            const directBlob = unwrapDirectMediaUrl(blobUrl) || blobUrl;
                            if (directBlob && directBlob !== activeSrc) {
                              setSlotNativeSrcs((prev) => {
                                const next: [{ id: string; url: string } | null, { id: string; url: string } | null] =
                                  [...prev] as any;
                                next[slot] = { id: slotShort.id, url: directBlob };
                                return next;
                              });
                            } else {
                              handleBrokenNativeShort();
                            }
                          })
                          .catch(() => {
                            handleBrokenNativeShort();
                          });
                      } else {
                        handleBrokenNativeShort();
                      }
                    }}
                    onLoadedData={(e) => {
                      nativeSlotReadyIdRef.current[slot] = slotShort.id;
                      const vid = e.currentTarget;
                      if (vid.videoWidth === 0 && vid.videoHeight === 0) {
                        const activeItem = itemsRef.current[currentIndexRef.current];
                        if (isActive || activeItem?.id === slotShort.id) {
                          skipAndQuarantineShort(slotShort, 'shorts_audio_only_stream');
                        } else {
                          markBrokenVideo({
                            id: slotShort.id,
                            youtubeId: slotShort.youtubeId,
                            mediaUrl: slotShort.videoUrl,
                            source: slotShort.source,
                            reason: 'shorts_preload_audio_only_stream',
                          });
                          setItems((prev) => prev.filter((item) => item.id !== slotShort.id));
                        }
                        return;
                      }
                      if (isActive) {
                        setFrameReady(true);
                        setIsBuffering(false);
                      }
                    }}
                    onCanPlay={(e) => {
                      nativeSlotReadyIdRef.current[slot] = slotShort.id;
                      const vid = e.currentTarget;
                      if (isActive) {
                        setFrameReady(true);
                        setIsBuffering(false);
                        if (isPlayingRef.current && vid.paused) {
                          vid.play().catch((err) => {
                            if (err?.name === 'NotAllowedError') {
                              vid.muted = true;
                              setIsMuted(true);
                              vid.play().catch(() => {});
                            }
                          });
                        }
                      }
                    }}
                    onWaiting={(e) => {
                      if (isActive && isPlayingRef.current) {
                        yieldPrewarmForActivePlayback(2500);
                        setIsBuffering(true);
                        handleVideoStallOrWait(e.currentTarget, {
                          isExpectedPlaying: () => isActive && isPlayingRef.current,
                        });
                      }
                    }}
                    onStalled={(e) => {
                      if (isActive && isPlayingRef.current) {
                        yieldPrewarmForActivePlayback(2500);
                        handleVideoStallOrWait(e.currentTarget, {
                          isExpectedPlaying: () => isActive && isPlayingRef.current,
                        });
                      }
                    }}
                    onPlaying={(e) => {
                      clearVideoStallRecovery(e.currentTarget);
                      nativeSlotReadyIdRef.current[slot] = slotShort.id;
                      if (isActive) {
                        setIsPlaying(true);
                        setFrameReady(true);
                        setIsBuffering(false);
                        if (metricLoggedKeyRef.current !== slotShort.id) {
                          metricLoggedKeyRef.current = slotShort.id;
                          recordVideoSwitchMetric({
                            player: 'shorts',
                            videoId: slotShort.id,
                            reusedPlayer: currentIndex > 0,
                            startupMs: Math.round(performance.now() - switchStartMsRef.current),
                          });
                        }
                      }
                    }}
                    onPause={(e) => {
                      if (isVideoRecoveringStall(e.currentTarget)) return;
                      clearVideoStallRecovery(e.currentTarget);
                      if (isActive && !userPausedRef.current && !e.currentTarget.ended) {
                        handleVideoStallOrWait(e.currentTarget, {
                          isExpectedPlaying: () => isActive && !userPausedRef.current,
                        });
                      }
                    }}
                    onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                    onTimeUpdate={(e) => {
                      clearVideoStallRecovery(e.currentTarget);
                      if (isActive) {
                        const t = e.currentTarget.currentTime;
                        const now = performance.now();
                        if (now - lastTimeUiAtRef.current >= 250 || Math.abs(t - currentTimeRef.current) >= 0.75) {
                          lastTimeUiAtRef.current = now;
                          setCurrentTime(t);
                        }
                      }
                    }}
                    onLoadedMetadata={(e) => {
                      if (isActive) setDuration(e.currentTarget.duration);
                    }}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            );
          })}

          {/* Instant Thumbnail Backdrop until Active Video Confirms Ready First Frame */}
          {(resolvedCurrentThumb || currentShort.thumbnailUrl) && (
            <img
              src={resolvedCurrentThumb || currentShort.thumbnailUrl}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className={`absolute inset-0 z-[5] w-full h-full object-cover pointer-events-none transition-opacity duration-200 ${
                frameReady ? 'opacity-0' : 'opacity-95'
              }`}
            />
          )}

          {/* Full-Stage Transparent Touch & Tap Capture Layer */}
          <div
            data-testid="shorts-gesture-surface"
            data-no-edge-back="true"
            className="absolute inset-0 z-20 touch-none cursor-pointer"
            onTouchStart={handleStageTouchStart}
            onTouchMove={handleStageTouchMove}
            onTouchEnd={handleStageTouchEnd}
            onClick={(e) => {
              if (Date.now() - lastTouchHandledAtRef.current < 450) return;
              if (e.detail >= 0 && !touchMovedRef.current) {
                handleSurfaceTap(e.clientX, e.clientY);
              }
            }}
          />

          {/* Minimal Clean Paused Play Indicator ONLY when explicitly user-paused */}
          <VideoBrandOverlay
            mode="paused"
            visible={userPaused && !isPlaying && !isBuffering}
          />

          {/* Double / Multi-Tap MOTHERLAND Fire Emoji Burst */}
          {fireBursts.map((burst) => (
            <div
              key={burst.id}
              className="absolute pointer-events-none z-30 select-none"
              style={{ left: burst.x, top: burst.y, transform: `translate(-50%, -50%) rotate(${burst.tilt}deg)` }}
            >
              <img
                src="/assets/fire-emojis/reactions/like.png"
                alt=""
                aria-hidden="true"
                className="w-24 h-24 object-contain opacity-60 animate-ping drop-shadow-[0_0_24px_rgba(249,115,22,0.95)]"
                draggable={false}
              />
              <img
                src="/assets/fire-emojis/reactions/like.png"
                alt="Fire Like"
                className="absolute inset-0 m-auto w-20 h-20 object-contain animate-bounce drop-shadow-[0_6px_20px_rgba(249,115,22,0.9)]"
                draggable={false}
              />
            </div>
          ))}

          <VideoDubbingSubtitleBar
            text={shortActiveSubtitle}
            language={shortVoiceLang}
            className="bottom-28 inset-x-4 z-30"
          />

          {/* Honest Quota / Feed Exhaustion Notice ONLY when genuine */}
          {atFeedBoundary && exhaustedNotice && (
            <div className="absolute top-20 inset-x-6 z-30 flex justify-center pointer-events-none">
              <div className="px-4 py-2 rounded-2xl bg-black/75 backdrop-blur-md border border-white/15 text-white text-xs text-center shadow-xl">
                {exhaustedNotice}
              </div>
            </div>
          )}

          {/* Honest OAuth / Action Notice */}
          {actionNotice && (
            <div className="absolute top-20 inset-x-4 z-40 flex justify-center">
              <div className="px-3.5 py-2.5 rounded-2xl bg-[#161B26]/95 backdrop-blur-md border border-orange-500/40 text-white text-xs shadow-2xl flex items-center gap-2.5 max-w-sm">
                <span className="flex-1 leading-snug">{actionNotice.text}</span>
                {actionNotice.url && (
                  <a
                    href={actionNotice.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold shrink-0"
                  >
                    YouTube
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  className="text-white/70 hover:text-white font-bold px-1"
                  aria-label="Dismiss notice"
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {dragHint === 'close' && (
            <div className="absolute top-20 inset-x-6 z-30 flex justify-center pointer-events-none">
              <div className="px-4 py-2 rounded-full bg-black/80 backdrop-blur-md border border-white/20 text-white text-xs font-semibold">
                Release to exit Small Video
              </div>
            </div>
          )}
        </div>

        {/* Bottom Metadata + Scrubber Bar */}
        <div
          className={`absolute left-0 right-0 bottom-0 z-30 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/95 via-black/60 to-transparent transition-opacity duration-200 ${
            isCommentsOpen ? 'opacity-0 pointer-events-none' : controlsVisible ? 'opacity-100' : 'opacity-90'
          }`}
        >
          <div className="pr-16 space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenCreator?.({
                    userId: currentShort.creator.id,
                    displayName: currentShort.creator.name,
                    username: currentShort.creator.username,
                    avatar: currentShort.creator.avatar,
                    source: currentShort.source,
                    channelId: currentShort.creator.id,
                  })
                }
                className="flex items-center gap-2 min-w-0 text-left hover:opacity-90 cursor-pointer"
              >
                {currentShort.creator.avatar ? (
                  <img
                    src={currentShort.creator.avatar}
                    alt={currentShort.creator.name}
                    className="w-9 h-9 rounded-full object-cover border border-[#D0AF72]/50"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-white/15 border border-[#D0AF72]/40 flex items-center justify-center text-xs font-bold text-white">
                    {currentShort.creator.name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <span className="font-bold text-sm text-white truncate max-w-[155px]">
                  {currentShort.creator.name}
                </span>
              </button>
              <SupportButton
                creatorId={currentShort.creator.id}
                source={currentShort.source}
                displayName={currentShort.creator.name}
                username={currentShort.creator.username}
                avatar={currentShort.creator.avatar}
                channelId={currentShort.source === 'youtube' ? currentShort.creator.id : undefined}
                externalSupported={Boolean(currentShort.creator.isFollowing)}
                onAfterToggle={(next) => {
                  setActionNotice(null);
                  setItems((prev) =>
                    prev.map((s) =>
                      s.creator.id === currentShort.creator.id
                        ? { ...s, creator: { ...s.creator, isFollowing: next } }
                        : s
                    )
                  );
                  onSupportChanged?.();
                }}
                size="sm"
                variant="overlay"
              />
            </div>

            <div className="text-xs sm:text-sm text-white font-medium leading-snug">
              <CollapsibleDescription
                text={currentShort.caption || currentShort.title}
                minLengthToCollapse={65}
                className="text-xs sm:text-sm text-white font-medium leading-snug"
                buttonClassName="!text-[#D0AF72]"
                renderText={(val) => <FireRichText text={val} emojiSize="sm" />}
              />
            </div>

            <div className="flex items-center gap-2 text-[11px] text-white/75">
              {currentShort.isLive ? (
                <span className="inline-flex items-center gap-1.5 text-red-400 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                  {isYouTube ? 'YouTube Live' : 'MOTHERLAND Live'}
                </span>
              ) : currentShort.source === 'youtube' ? (
                <span className="inline-flex items-center gap-1 text-red-400 font-semibold">
                  <Youtube className="w-3.5 h-3.5" /> YouTube Small Video
                </span>
              ) : currentShort.source === 'tiktok' ? (
                <span className="inline-flex items-center gap-1 text-pink-400 font-semibold">
                  <Music2 className="w-3.5 h-3.5" /> TikTok Small Video
                </span>
              ) : currentShort.source === 'instagram' ? (
                <span className="inline-flex items-center gap-1 text-amber-400 font-semibold">
                  <Camera className="w-3.5 h-3.5" /> Instagram Small Video
                </span>
              ) : currentShort.source === 'facebook' ? (
                <span className="inline-flex items-center gap-1 text-blue-400 font-semibold">
                  <Globe className="w-3.5 h-3.5" /> Facebook Small Video
                </span>
              ) : currentShort.source === 'rednote' ? (
                <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                  <BookOpen className="w-3.5 h-3.5" /> RedNote Small Video
                </span>
              ) : currentShort.source === 'bilibili' ? (
                <span className="inline-flex items-center gap-1 text-sky-400 font-semibold">
                  <Tv className="w-3.5 h-3.5" /> Bilibili Small Video
                </span>
              ) : currentShort.source === 'douyin' ? (
                <span className="inline-flex items-center gap-1 text-cyan-300 font-semibold">
                  <Flame className="w-3.5 h-3.5" /> Douyin Small Video
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[#2B8A86] font-semibold">
                  <Shield className="w-3.5 h-3.5" /> MOTHERLAND Small Video
                </span>
              )}
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2.5">
            <button
              type="button"
              onClick={togglePlayPause}
              className="w-9 h-9 rounded-xl ml-glass-icon-dark text-white flex items-center justify-center flex-shrink-0"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
            </button>

            {currentShort.isLive ? (
              <div className="flex-1 flex items-center justify-between px-3 py-1.5 rounded-xl bg-red-600/20 border border-red-500/35">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-red-400">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                  LIVE NOW
                </span>
                {typeof currentShort.liveViewers === 'number' && currentShort.liveViewers > 0 && (
                  <span className="text-[11px] font-mono text-white/85 tabular-nums">
                    {currentShort.liveViewers.toLocaleString()} watching
                  </span>
                )}
              </div>
            ) : (
              <>
                <input
                  type="range"
                  data-no-edge-back="true"
                  min={0}
                  max={duration > 0 ? duration : 60}
                  step={0.25}
                  value={Math.min(currentTime, duration > 0 ? duration : 60)}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  aria-label="Seek short"
                  className="flex-1 h-1.5 accent-[#2B8A86] cursor-pointer rounded-full"
                />

                <span className="text-[10px] font-mono text-white/80 tabular-nums flex-shrink-0">
                  {formatShortTime(currentTime)}
                  {duration > 0 ? ` / ${formatShortTime(duration)}` : ''}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Right Side Action Stack (Flame-inspired Action Boxes, inside mobile viewport bounds) */}
        <div
          className={`absolute right-2 sm:right-2.5 bottom-24 z-30 flex flex-col items-center gap-2.5 text-white transition-opacity duration-200 ${
            isCommentsOpen ? 'opacity-0 pointer-events-none' : controlsVisible ? 'opacity-100' : 'opacity-80'
          }`}
        >
          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={() => void toggleLike(false)}
              className={`w-11 h-11 rounded-2xl flex items-center justify-center active:scale-90 transition-all ${
                isLiked
                  ? 'border border-orange-400/75 bg-orange-500/25 shadow-[0_0_12px_rgba(249,115,22,0.35)]'
                  : 'ml-glass-icon-dark text-white'
              }`}
              aria-label="Fire Like small video"
            >
              <FireLikeIcon size={22} active={isLiked} />
            </button>
            <span className="text-[10px] font-semibold mt-0.5 tabular-nums drop-shadow">
              {currentShort.stats.likes.toLocaleString()}
            </span>
          </div>

          {!isYouTube && (
            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={toggleDislike}
                className={`w-11 h-11 rounded-2xl flex items-center justify-center active:scale-90 transition-all ${
                  isDisliked
                    ? 'border border-orange-400/75 bg-orange-500/25 shadow-[0_0_12px_rgba(249,115,22,0.35)]'
                    : 'ml-glass-icon-dark text-white'
                }`}
                aria-label="Dislike small video"
              >
                <FireDislikeIcon size={20} active={isDisliked} />
              </button>
              <span className="text-[10px] font-semibold mt-0.5 drop-shadow">
                {isDisliked ? 'Disliked' : 'Dislike'}
              </span>
            </div>
          )}

          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={() =>
                onOpenComments({
                  postId: currentShort.id,
                  youtubeVideoId: currentShort.youtubeId,
                  title: currentShort.title,
                  source: currentShort.source,
                  externalUrl: currentShort.videoUrl,
                  creatorId: currentShort.creator?.id,
                  creatorName: currentShort.creator?.name,
                  creatorUsername: currentShort.creator?.username,
                  creatorAvatar: currentShort.creator?.avatar,
                  hasLiveTopStage: true,
                })
              }
              className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center active:scale-90 transition-all"
              aria-label="Talk"
            >
              <TalkIcon size={20} />
            </button>
            <span className="text-[10px] font-semibold mt-0.5 tabular-nums drop-shadow">
              {currentShort.stats.comments.toLocaleString()}
            </span>
          </div>

          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={() => {
                const next = !savedMap[currentShort.id];
                setSavedMap((prev) => ({ ...prev, [currentShort.id]: next }));
                api
                  .toggleSaveVideo({
                    videoId: currentShort.id,
                    videoType: 'short',
                    source: currentShort.source,
                    youtubeId: currentShort.youtubeId,
                    title: currentShort.title,
                    thumbnailUrl: currentShort.thumbnailUrl,
                    channelTitle: currentShort.creator.name,
                    channelAvatar: currentShort.creator.avatar,
                    videoUrl: currentShort.videoUrl,
                  })
                  .catch(() => {});
              }}
              className={`w-11 h-11 rounded-2xl flex items-center justify-center active:scale-90 transition-all ${
                isSaved
                  ? 'border border-orange-400/75 bg-orange-500/25 shadow-[0_0_12px_rgba(249,115,22,0.35)]'
                  : 'ml-glass-icon-dark text-white'
              }`}
              aria-label="Vault small video"
            >
              <VaultIcon size={20} active={isSaved} />
            </button>
            <span className="text-[10px] font-semibold mt-0.5 drop-shadow">
              {isSaved ? 'Vaulted' : 'Vault'}
            </span>
          </div>

          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={handleShare}
              className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center active:scale-90 transition-all"
              aria-label="Boost small video"
            >
              {copiedId === currentShort.id ? (
                <Check className="w-5 h-5 text-orange-400" />
              ) : (
                <BoostIcon size={20} />
              )}
            </button>
            <span className="text-[10px] font-semibold mt-0.5 drop-shadow">
              {copiedId === currentShort.id ? 'Copied' : 'Boost'}
            </span>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((o) => !o)}
              className="w-11 h-11 rounded-2xl ml-glass-icon-dark flex items-center justify-center active:scale-90 transition-all"
              aria-label="More options"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {moreMenuOpen && (
              <div className="absolute right-12 bottom-0 w-48 rounded-2xl ml-glass-elevated py-1.5 text-xs text-[var(--text-primary)] z-40">
                <VideoVoiceLanguageMenuItem
                  dubKey={shortDubKey}
                  title={currentShort.title}
                  description={currentShort.caption}
                  creatorName={currentShort.creator.name}
                  variant="glass"
                  onAfterSelect={(lang) => {
                    if (lang !== 'original') {
                      if (isMuted) setIsMuted(false);
                    } else {
                      const ytFrame = ytSlotRefs.current[activeSlot];
                      if (isYouTube && ytFrame) {
                        sendYTCommand(ytFrame, 'setVolume', [100]);
                        if (!isMutedRef.current) sendYTCommand(ytFrame, 'unMute');
                      }
                      const vidEl = videoSlotRefs.current[activeSlot];
                      if (vidEl) {
                        vidEl.volume = 1;
                        vidEl.muted = isMutedRef.current;
                      }
                    }
                  }}
                  onDone={() => setMoreMenuOpen(false)}
                />
                <button
                  type="button"
                  data-testid={`short-offline-save-${currentShort.id}`}
                  onClick={async () => {
                    const saved =
                      offlineVault.downloadedIds.has(currentShort.id) ||
                      (currentShort.youtubeId
                        ? offlineVault.downloadedIds.has(currentShort.youtubeId)
                        : false);
                    if (saved) {
                      await removeOfflineVideo(currentShort.id);
                    } else {
                      await saveShortOffline(currentShort);
                    }
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-surface-alt)] flex items-center gap-2.5 font-semibold text-[var(--accent-primary)]"
                >
                  {offlineVault.downloadedIds.has(currentShort.id) ||
                  (currentShort.youtubeId &&
                    offlineVault.downloadedIds.has(currentShort.youtubeId)) ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>অফলাইনে সেভ ✓</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>অফলাইনে ডাউনলোড</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const shareUrl = buildMotherlandVideoShareUrl({
                      id: currentShort.id,
                      youtubeId: currentShort.youtubeId,
                      source: currentShort.source,
                      isShort: true,
                    });
                    navigator.clipboard?.writeText(shareUrl);
                    setCopiedId(currentShort.id);
                    setMoreMenuOpen(false);
                    setTimeout(() => setCopiedId(null), 1800);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-surface-alt)] flex items-center gap-2.5"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span>Copy Link</span>
                </button>

                {!isYouTube && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextRate = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
                      setPlaybackRate(nextRate);
                      setMoreMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-surface-alt)] flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2.5">
                      <Gauge className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                      <span>Speed</span>
                    </span>
                    <span className="font-mono text-[var(--accent-gold)]">{playbackRate}x</span>
                  </button>
                )}

                {isYouTube && currentShort.youtubeId && (
                  <a
                    href={`https://youtube.com/shorts/${currentShort.youtubeId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMoreMenuOpen(false)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-surface-alt)] flex items-center gap-2.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-red-500" />
                    <span>Open on YouTube</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {isLoadingMore && <Loader2 className="w-4 h-4 animate-spin text-[#2B8A86]" />}
        </div>
      </div>
    </div>
  );
};
