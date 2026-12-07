/**
 * Dedicated YouTube Shorts Vertical Swipe Feed for MOTHERLAND YouTube
 * - True 9:16 vertical viewport
 * - Natural finger swipe navigation (Swipe UP -> Next Short, Swipe DOWN -> Previous Short)
 * - Touch action & gesture threshold handling (prevents accidental triggers during control interactions)
 * - Keyboard (ArrowUp / ArrowDown) and Wheel support
 * - Dynamic infinite pagination from YouTube Data API v3
 * - Official YouTube IFrame player with sound and like/comment/share interactions
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Volume2,
  VolumeX,
  Play,
  Pause,
  ExternalLink,
  ChevronUp,
  ChevronDown,
  Sparkles,
  Loader2,
  Music2,
  CheckCircle2,
  Disc3,
  X,
  Send,
  MoreVertical,
} from 'lucide-react';
import { UnifiedVideo } from '../../types/video';
import { api } from '../../api';
import {
  filterUnsuppressed,
  recordWatchedSuppression,
  recordShownFeedIds,
  rotateSessionSeed,
  WATCH_SUPPRESSED_EVENT,
} from '../../services/watchSuppression';
import { recordFeedSignal } from '../../services/feedIntelligence';
import { FireLikeIcon, FireDislikeIcon, TalkIcon, BoostIcon } from '../fire/MotherlandIcons';
import { FireEmojiPicker } from '../fire/FireEmojiPicker';
import { FireRichText } from '../fire/FireRichText';
import { FireDraftPreview, FirePickerTrigger } from '../fire/FireComposerBar';
import { CollapsibleDescription } from '../common/ExpandableTranslatableText';
import { VideoBrandOverlay } from '../common/VideoBrandOverlay';
import {
  buildYouTubeEmbedUrl,
  sendYTCommand,
  registerYTListeningHandshake,
  parseYTInfoMessage,
  recordVideoSwitchMetric,
} from '../../utils/youtubePlayerBridge';
import { buildMotherlandVideoShareUrl, warmVideoThumbnail } from '../../utils/videoShareLinks';
import { useBackHandler } from '../../hooks/useBackNavigation';
import { prefetchVideoDubbing, useVideoVoiceDubbing } from '../../services/videoVoiceDubbingService';
import {
  VideoVoiceLanguageMenuItem,
  VideoDubbingSubtitleBar,
} from './VideoVoiceMenuSection';
import {
  BROKEN_VIDEO_DETECTED_EVENT,
  BrokenVideoDetail,
  filterPlayableVideos,
  markBrokenVideo,
  matchesBrokenVideoDetail,
} from '../../services/brokenVideoGuard';

interface YouTubeShortsFeedProps {
  onBackToHome?: () => void;
  onOpenDetails?: (video: UnifiedVideo) => void;
  refreshSignal?: number;
}

export const YouTubeShortsFeed: React.FC<YouTubeShortsFeedProps> = ({
  onBackToHome,
  onOpenDetails,
  refreshSignal = 0,
}) => {
  const [shorts, setShorts] = useState<UnifiedVideo[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [ytCurrentTime, setYtCurrentTime] = useState(0);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [likeCountMap, setLikeCountMap] = useState<Record<string, number>>({});
  const [dislikedMap, setDislikedMap] = useState<Record<string, boolean>>({});
  const [subscribedMap, setSubscribedMap] = useState<Record<string, boolean>>({});
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentList, setCommentList] = useState<Array<{ id: string; user: string; text: string; time: string }>>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsNotice, setCommentsNotice] = useState('');
  const [newComment, setNewComment] = useState('');
  const [firePickerOpen, setFirePickerOpen] = useState(false);
  const [talkDragX, setTalkDragX] = useState(0);
  const [talkDragY, setTalkDragY] = useState(0);
  const [talkDragging, setTalkDragging] = useState(false);
  const talkDragXRef = useRef(0);
  const talkDragYRef = useRef(0);
  const talkScrollRef = useRef<HTMLDivElement | null>(null);
  const talkTouchRef = useRef<{
    x: number;
    y: number;
    time: number;
    axis: 'x' | 'y' | 'scroll' | null;
  } | null>(null);

  useBackHandler('yt-shorts-talk-drawer', commentsOpen, () => setCommentsOpen(false), 75);

  // Pagination
  const [page, setPage] = useState(1);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>(undefined);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  // Gesture handling refs
  const touchStartY = useRef<number>(0);
  const touchStartX = useRef<number>(0);
  const touchEndY = useRef<number>(0);
  const touchEndX = useRef<number>(0);
  const isSwipingRef = useRef<boolean>(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const shortsAbortRef = useRef<AbortController | null>(null);
  const [fireBursts, setFireBursts] = useState<Array<{ id: number; x: number; y: number; tilt: number }>>([]);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const lastBurstTimeRef = useRef<number>(0);
  const burstIdRef = useRef<number>(0);

  // 2-Slot Pooled YouTube IFrames for instant zero-black-screen swipe transitions
  const [ytFrameReady, setYtFrameReady] = useState(false);
  const [ytBuffering, setYtBuffering] = useState(true);
  const [ytSlotUrls, setYtSlotUrls] = useState<[string, string]>(['', '']);
  const ytSlotRefs = useRef<[HTMLIFrameElement | null, HTMLIFrameElement | null]>([null, null]);
  const ytSlotInitialSrcRef = useRef<[string, string]>(['', '']);
  const ytSlotBoundIdRef = useRef<[string, string]>(['', '']);
  const ytSlotReadyIdRef = useRef<[string, string]>(['', '']);
  const switchStartMsRef = useRef<number>(performance.now());
  const metricLoggedIdRef = useRef<string>('');
  const shortStartedAtRef = useRef<number>(Date.now());
  const shortSignalSentRef = useRef<string>('');
  const silenceOriginalRef = useRef(false);
  const duckVolumeRef = useRef(100);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const mapFeedItemToShort = (item: any): UnifiedVideo | null => {
    if (typeof item.durationSeconds !== 'number' || item.durationSeconds <= 0 || item.durationSeconds > 180) {
      return null;
    }
    const videoId = String(item.youtubeId || item.id || '').trim();
    if (!videoId) return null;
    return {
      id: item.id || `yt_${videoId}`,
      platform: 'youtube',
      videoId,
      title: item.title || 'YouTube Short',
      creatorName: item.channel?.title || 'Creator',
      creatorAvatar: item.channel?.avatar || '',
      originalVideoUrl: `https://youtube.com/shorts/${videoId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
      thumbnailUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration: item.duration || '',
      publishedAt: item.publishedAt,
      playbackAvailability: 'playable_embed',
      aspectRatio: '9:16',
      description: item.description,
      sourceMetadata: {
        isOfficialEmbed: true,
        likes: item.stats?.likes ?? 0,
        comments: item.stats?.comments ?? 0,
      },
    };
  };

  // Load YouTube Shorts fresh from backend strict-duration Shorts feed (chained multi-page retry if first batch is heavily suppressed)
  const loadInitialShorts = useCallback(async () => {
    shortsAbortRef.current?.abort();
    const controller = new AbortController();
    shortsAbortRef.current = controller;

    setInitialLoading(true);
    try {
      let curToken: string | undefined = undefined;
      let curPage = 1;
      let keepTrying = true;
      const accumulated: UnifiedVideo[] = [];
      const initialLikes: Record<string, number> = {};
      let attempts = 0;

      while (attempts < 3 && keepTrying && accumulated.length < 4 && !controller.signal.aborted) {
        attempts++;
        const res = await api.getYouTubeFeed({
          type: 'shorts',
          category: 'shorts',
          page: curPage,
          pageToken: curToken,
          pageSize: 16,
          signal: controller.signal,
        });

        for (const item of res.items || []) {
          const mapped = mapFeedItemToShort(item);
          if (!mapped) continue;
          if (!seenIdsRef.current.has(mapped.id) && !seenIdsRef.current.has(mapped.videoId)) {
            seenIdsRef.current.add(mapped.id);
            seenIdsRef.current.add(mapped.videoId);
            const playable = filterPlayableVideos([
              {
                id: mapped.id,
                source: 'youtube' as const,
                youtubeId: mapped.videoId,
                videoUrl: mapped.originalVideoUrl,
                thumbnailUrl: mapped.thumbnailUrl,
              },
            ]);
            const cleanBatch = playable.length > 0 ? filterUnsuppressed([mapped]) : [];
            if (cleanBatch.length > 0) {
              accumulated.push(mapped);
              initialLikes[mapped.videoId] = Number(item.stats?.likes ?? 0);
            }
          }
        }

        curToken = res.nextPageToken || undefined;
        keepTrying = Boolean(curToken) || (res as any).hasMore !== false;
        curPage++;
        if (!curToken) break;
      }

      if (controller.signal.aborted) return;

      setShorts(accumulated);
      setLikeCountMap(initialLikes);
      setCurrentIndex(0);
      setPage(Math.max(1, curPage - 1));
      setNextPageToken(curToken);
      setHasMore(keepTrying);
      recordShownFeedIds('shorts', accumulated.map((s) => s.videoId));
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Failed loading initial shorts:', err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setInitialLoading(false);
      }
    }
  }, []);

  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const shortsLengthRef = useRef(0);
  shortsLengthRef.current = shorts.length;
  const shortsRef = useRef<UnifiedVideo[]>(shorts);
  shortsRef.current = shorts;

  useEffect(() => {
    // Only run full reset on initial mount or when list is empty; never destroy active playing Short on background refreshSignal
    if (refreshSignal > 0 && shortsLengthRef.current > 0) {
      return;
    }
    if (refreshSignal > 0) {
      rotateSessionSeed();
    }
    seenIdsRef.current.clear();
    loadInitialShorts();
    return () => {
      shortsAbortRef.current?.abort();
    };
  }, [refreshSignal, loadInitialShorts]);

  // Listen for live watch suppression & broken video events without breaking active position
  useEffect(() => {
    const onSuppressed = () => {
      setShorts((prev) =>
        prev.filter((item, idx) => {
          if (idx <= currentIndexRef.current) return true;
          return filterUnsuppressed([item]).length > 0;
        })
      );
    };
    const onBroken = (event: Event) => {
      const detail = (event as CustomEvent<BrokenVideoDetail>).detail;
      if (!detail) return;
      setShorts((prev) => {
        const next = prev.filter(
          (item) =>
            !matchesBrokenVideoDetail(
              { id: item.id, youtubeId: item.videoId, source: 'youtube', mediaUrl: item.originalVideoUrl, thumbnailUrl: item.thumbnailUrl },
              detail
            )
        );
        if (next.length !== prev.length && next.length > 0) {
          setCurrentIndex((idx) => Math.min(idx, next.length - 1));
        }
        return next;
      });
    };
    window.addEventListener(WATCH_SUPPRESSED_EVENT, onSuppressed);
    window.addEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    return () => {
      window.removeEventListener(WATCH_SUPPRESSED_EVENT, onSuppressed);
      window.removeEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    };
  }, []);

  // Track 4s genuine Short watch for permanent suppression + preload next 3 Short thumbnails
  const activeShortForTrack = shorts[currentIndex];
  const nextShortForPreload = shorts[currentIndex + 1];
  const activeYtSlot = (currentIndex % 2) as 0 | 1;
  const preloadYtSlot = ((currentIndex + 1) % 2) as 0 | 1;

  useEffect(() => {
    if (!activeShortForTrack) return;
    shortStartedAtRef.current = Date.now();
    shortSignalSentRef.current = '';
    [shorts[currentIndex + 1], shorts[currentIndex + 2], shorts[currentIndex + 3]].forEach((upcoming) => {
      if (upcoming?.thumbnailUrl) warmVideoThumbnail(upcoming.thumbnailUrl);
    });
    const timer = window.setTimeout(() => {
      if (isPlaying) {
        recordWatchedSuppression(activeShortForTrack.id, activeShortForTrack.videoId);
        shortSignalSentRef.current = activeShortForTrack.videoId;
        recordFeedSignal({
          signalType: 'watch_progress',
          videoId: activeShortForTrack.videoId,
          creatorName: activeShortForTrack.creatorName,
          title: activeShortForTrack.title,
          watchSeconds: 5,
          durationSeconds: 30,
        });
      }
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [activeShortForTrack?.id, currentIndex, isPlaying, shorts]);

  // Manage 2-Slot Pooled YouTube Shorts switching & next-video cueing
  useEffect(() => {
    if (!activeShortForTrack?.videoId) return;
    switchStartMsRef.current = performance.now();
    metricLoggedIdRef.current = '';
    setYtCurrentTime(0);
    setMoreMenuOpen(false);

    const activeId = activeShortForTrack.videoId;
    const isPreCued = ytSlotReadyIdRef.current[activeYtSlot] === activeId;
    setYtFrameReady(isPreCued);
    setYtBuffering(false);

    if (!ytSlotInitialSrcRef.current[activeYtSlot]) {
      const url = buildYouTubeEmbedUrl(activeId, {
        autoplay: true,
        controls: false,
        loop: true,
        mute: isMutedRef.current || silenceOriginalRef.current,
        nocookie: true,
      });
      ytSlotInitialSrcRef.current[activeYtSlot] = url;
      ytSlotBoundIdRef.current[activeYtSlot] = activeId;
      setYtSlotUrls((prev) => {
        const copy: [string, string] = [...prev] as [string, string];
        copy[activeYtSlot] = url;
        return copy;
      });
    } else {
      const frame = ytSlotRefs.current[activeYtSlot];
      if (ytSlotBoundIdRef.current[activeYtSlot] === activeId) {
        sendYTCommand(frame, 'seekTo', [0, true]);
        if (isMutedRef.current || silenceOriginalRef.current) {
          sendYTCommand(frame, 'setVolume', [0]);
          sendYTCommand(frame, 'mute');
        } else {
          sendYTCommand(frame, 'setVolume', [duckVolumeRef.current]);
          sendYTCommand(frame, 'unMute');
        }
        sendYTCommand(frame, 'playVideo');
      } else {
        ytSlotBoundIdRef.current[activeYtSlot] = activeId;
        ytSlotReadyIdRef.current[activeYtSlot] = '';
        sendYTCommand(frame, 'loadVideoById', [{ videoId: activeId, startSeconds: 0 }]);
        if (isMutedRef.current || silenceOriginalRef.current) {
          sendYTCommand(frame, 'setVolume', [0]);
          sendYTCommand(frame, 'mute');
        } else {
          sendYTCommand(frame, 'setVolume', [duckVolumeRef.current]);
          sendYTCommand(frame, 'unMute');
        }
      }
    }

    // Pause inactive slot immediately
    if (ytSlotRefs.current[preloadYtSlot]) {
      sendYTCommand(ytSlotRefs.current[preloadYtSlot], 'pauseVideo');
      sendYTCommand(ytSlotRefs.current[preloadYtSlot], 'mute');
    }

    const cueTimer = window.setTimeout(() => {
      if (nextShortForPreload) {
        prefetchVideoDubbing({
          dubKey: nextShortForPreload.videoId,
          videoId: nextShortForPreload.id,
          youtubeId: nextShortForPreload.videoId,
          title: nextShortForPreload.title,
          description: nextShortForPreload.description,
          creatorName: nextShortForPreload.creatorName,
        });
      }
      const nextId = nextShortForPreload?.videoId;
      if (!nextId) return;
      if (!ytSlotInitialSrcRef.current[preloadYtSlot]) {
        const url = buildYouTubeEmbedUrl(nextId, {
          autoplay: false,
          controls: false,
          loop: true,
          mute: true,
          nocookie: true,
        });
        ytSlotInitialSrcRef.current[preloadYtSlot] = url;
        ytSlotBoundIdRef.current[preloadYtSlot] = nextId;
        setYtSlotUrls((prev) => {
          const copy: [string, string] = [...prev] as [string, string];
          copy[preloadYtSlot] = url;
          return copy;
        });
      } else if (ytSlotBoundIdRef.current[preloadYtSlot] !== nextId) {
        ytSlotBoundIdRef.current[preloadYtSlot] = nextId;
        ytSlotReadyIdRef.current[preloadYtSlot] = '';
        sendYTCommand(ytSlotRefs.current[preloadYtSlot], 'mute');
        sendYTCommand(ytSlotRefs.current[preloadYtSlot], 'cueVideoById', [{ videoId: nextId, startSeconds: 0 }]);
      }
    }, 0);

    const revealTimer = window.setTimeout(() => {
      setYtFrameReady(true);
      setYtBuffering(false);
    }, 90);

    return () => {
      window.clearTimeout(cueTimer);
      window.clearTimeout(revealTimer);
    };
  }, [activeShortForTrack?.videoId, nextShortForPreload?.videoId, activeYtSlot, preloadYtSlot]);

  // Sync play/pause & mute directly to active slot iframe via postMessage
  useEffect(() => {
    if (!activeShortForTrack?.videoId) return;
    sendYTCommand(ytSlotRefs.current[activeYtSlot], isPlaying ? 'playVideo' : 'pauseVideo');
    if (!isPlaying) setYtBuffering(false);
  }, [isPlaying, activeYtSlot, activeShortForTrack?.videoId]);

  useEffect(() => {
    if (!activeShortForTrack?.videoId) return;
    if (isMuted || silenceOriginalRef.current) {
      sendYTCommand(ytSlotRefs.current[activeYtSlot], 'setVolume', [0]);
      sendYTCommand(ytSlotRefs.current[activeYtSlot], 'mute');
    } else {
      sendYTCommand(ytSlotRefs.current[activeYtSlot], 'setVolume', [duckVolumeRef.current]);
      sendYTCommand(ytSlotRefs.current[activeYtSlot], 'unMute');
    }
  }, [isMuted, activeYtSlot, activeShortForTrack?.videoId]);

  // Listen to per-slot YouTube player messages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const activeFrame = ytSlotRefs.current[activeYtSlot];
      const activeParsed = activeFrame ? parseYTInfoMessage(event, activeFrame) : null;
      if (activeParsed) {
        const expectedId = activeShortForTrack?.videoId;
        if (typeof activeParsed.errorCode === 'number' && activeShortForTrack && expectedId) {
          if (!activeParsed.videoId || activeParsed.videoId === expectedId) {
            markBrokenVideo({
              id: activeShortForTrack.id,
              youtubeId: expectedId,
              source: 'youtube',
              reason: `yt_shorts_error_${activeParsed.errorCode}`,
            });
            const remaining = shortsRef.current.filter((s) => s.videoId !== expectedId);
            setShorts(remaining);
            setYtFrameReady(false);
            setYtBuffering(true);
            if (remaining.length > 0) {
              const nextIdx = Math.min(currentIndexRef.current, remaining.length - 1);
              setCurrentIndex(nextIdx);
              setIsPlaying(true);
              if (nextIdx >= remaining.length - 4) {
                void fetchMoreShorts();
              }
            } else {
              void fetchMoreShorts();
            }
            return;
          }
        }
        if (!activeParsed.videoId || !expectedId || activeParsed.videoId === expectedId) {
          if (typeof activeParsed.currentTime === 'number') {
            setYtCurrentTime(activeParsed.currentTime);
          }
          if (typeof activeParsed.playerState === 'number') {
            if (activeParsed.playerState === 1) {
              setIsPlaying(true);
              setYtBuffering(false);
              setYtFrameReady(true);
              if (silenceOriginalRef.current || isMutedRef.current) {
                sendYTCommand(ytSlotRefs.current[activeYtSlot], 'setVolume', [0]);
                sendYTCommand(ytSlotRefs.current[activeYtSlot], 'mute');
              } else if (duckVolumeRef.current < 100) {
                sendYTCommand(ytSlotRefs.current[activeYtSlot], 'setVolume', [duckVolumeRef.current]);
                sendYTCommand(ytSlotRefs.current[activeYtSlot], 'unMute');
              }
              if (expectedId) ytSlotReadyIdRef.current[activeYtSlot] = expectedId;
              if (expectedId && metricLoggedIdRef.current !== expectedId) {
                metricLoggedIdRef.current = expectedId;
                recordVideoSwitchMetric({
                  player: 'yt_shorts',
                  videoId: expectedId,
                  reusedPlayer: currentIndex > 0,
                  startupMs: Math.round(performance.now() - switchStartMsRef.current),
                });
              }
            } else if (activeParsed.playerState === 2) {
              setIsPlaying(false);
              setYtBuffering(false);
              setYtFrameReady(true);
            } else if (activeParsed.playerState === 3) {
              setYtBuffering(true);
            } else if (activeParsed.playerState === 5 && expectedId) {
              ytSlotReadyIdRef.current[activeYtSlot] = expectedId;
            }
          }
          if (typeof activeParsed.muted === 'boolean' && !silenceOriginalRef.current) {
            setIsMuted(activeParsed.muted);
          }
        }
        return;
      }

      const preloadFrame = ytSlotRefs.current[preloadYtSlot];
      const preloadParsed = preloadFrame ? parseYTInfoMessage(event, preloadFrame) : null;
      if (preloadParsed && typeof preloadParsed.errorCode === 'number' && nextShortForPreload?.videoId) {
        if (!preloadParsed.videoId || preloadParsed.videoId === nextShortForPreload.videoId) {
          markBrokenVideo({
            id: nextShortForPreload.id,
            youtubeId: nextShortForPreload.videoId,
            source: 'youtube',
            reason: `yt_shorts_preload_error_${preloadParsed.errorCode}`,
          });
          setShorts((prev) => prev.filter((s) => s.videoId !== nextShortForPreload.videoId));
        }
        return;
      }
      if (preloadParsed && preloadParsed.playerState === 5 && nextShortForPreload?.videoId) {
        if (!preloadParsed.videoId || preloadParsed.videoId === nextShortForPreload.videoId) {
          ytSlotReadyIdRef.current[preloadYtSlot] = nextShortForPreload.videoId;
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeYtSlot, preloadYtSlot, currentIndex, activeShortForTrack, nextShortForPreload]);

  const { language: voiceLang, silenceOriginalAudio, activeSubtitle } = useVideoVoiceDubbing({
    dubKey: activeShortForTrack?.videoId || null,
    videoId: activeShortForTrack?.id,
    youtubeId: activeShortForTrack?.videoId,
    title: activeShortForTrack?.title,
    description: activeShortForTrack?.description,
    creatorName: activeShortForTrack?.creatorName,
    isPlaying: Boolean(activeShortForTrack?.videoId && isPlaying),
    isMuted,
    currentTime: ytCurrentTime,
    onDuckVideoAudio: (silence, volumeLevel) => {
      silenceOriginalRef.current = silence;
      const vol = silence ? 0 : volumeLevel ?? 100;
      duckVolumeRef.current = vol;
      const frame = ytSlotRefs.current[activeYtSlot];
      if (frame) {
        if (silence || isMutedRef.current) {
          sendYTCommand(frame, 'setVolume', [0]);
          sendYTCommand(frame, 'mute');
        } else {
          sendYTCommand(frame, 'setVolume', [vol]);
          sendYTCommand(frame, 'unMute');
        }
      }
    },
  });
  useEffect(() => {
    silenceOriginalRef.current = silenceOriginalAudio;
  }, [silenceOriginalAudio]);

  // Fetch more shorts when approaching end of list
  const fetchMoreShorts = useCallback(async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    const controller = new AbortController();

    try {
      const nextPage = page + 1;
      const res = await api.getYouTubeFeed({
        type: 'shorts',
        category: 'shorts',
        pageToken: nextPageToken || undefined,
        page: nextPage,
        pageSize: 16,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      const newShorts: UnifiedVideo[] = [];
      const extraLikes: Record<string, number> = {};
      for (const item of res.items || []) {
        const mapped = mapFeedItemToShort(item);
        if (!mapped) continue;
        if (!seenIdsRef.current.has(mapped.id) && !seenIdsRef.current.has(mapped.videoId)) {
          seenIdsRef.current.add(mapped.id);
          seenIdsRef.current.add(mapped.videoId);
          newShorts.push(mapped);
          extraLikes[mapped.videoId] = Number(item.stats?.likes ?? 0);
        }
      }

      const playableIds = new Set(
        filterPlayableVideos(
          newShorts.map((s) => ({
            id: s.id,
            source: 'youtube' as const,
            youtubeId: s.videoId,
            videoUrl: s.originalVideoUrl,
            thumbnailUrl: s.thumbnailUrl,
          }))
        ).map((s) => s.id)
      );
      const unsuppressedNew = filterUnsuppressed(newShorts.filter((s) => playableIds.has(s.id)));
      if (unsuppressedNew.length > 0) {
        setShorts((prev) => [...prev, ...unsuppressedNew]);
        setLikeCountMap((prev) => ({ ...extraLikes, ...prev }));
        recordShownFeedIds('shorts', unsuppressedNew.map((s) => s.videoId));
      }
      setPage(nextPage);
      setNextPageToken(res.nextPageToken || undefined);
      if (!res.nextPageToken && (res as any).hasMore === false) {
        setHasMore(false);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Pagination load shorts error:', err);
      }
    } finally {
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, hasMore, nextPageToken, page]);

  // Navigate to next short
  const goToNextShort = useCallback(() => {
    const current = shorts[currentIndex];
    const elapsedSec = (Date.now() - shortStartedAtRef.current) / 1000;
    if (current && elapsedSec > 0.25 && elapsedSec < 3 && shortSignalSentRef.current !== current.videoId) {
      shortSignalSentRef.current = current.videoId;
      recordFeedSignal({
        signalType: 'skip',
        videoId: current.videoId,
        creatorName: current.creatorName,
        title: current.title,
        watchSeconds: Math.round(elapsedSec),
        durationSeconds: 30,
      });
    }
    if (currentIndex < shorts.length - 1) {
      setCurrentIndex((prev) => prev + 1);
      setIsPlaying(true);
      // Pre-fetch more when 4 items remain
      if (currentIndex >= shorts.length - 4) {
        fetchMoreShorts();
      }
    }
  }, [currentIndex, shorts, fetchMoreShorts]);

  // Navigate to previous short
  const goToPreviousShort = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
      setIsPlaying(true);
    }
  }, [currentIndex]);

  // Natural Touch Gestures (Swipe UP / DOWN)
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
    touchStartX.current = e.touches[0].clientX;
    touchEndY.current = e.touches[0].clientY;
    touchEndX.current = e.touches[0].clientX;
    isSwipingRef.current = true;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndY.current = e.touches[0].clientY;
    touchEndX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (!isSwipingRef.current) return;
    isSwipingRef.current = false;

    const deltaY = touchStartY.current - touchEndY.current;
    const deltaX = touchStartX.current - touchEndX.current;

    // Ensure vertical gesture dominates horizontal gesture
    if (Math.abs(deltaY) > 50 && Math.abs(deltaY) > Math.abs(deltaX) * 1.5) {
      if (deltaY > 0) {
        // Swiped UP -> Next Short
        goToNextShort();
      } else {
        // Swiped DOWN -> Previous Short
        goToPreviousShort();
      }
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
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
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        goToNextShort();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        goToPreviousShort();
      } else if (e.key === ' ' && !commentsOpen) {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goToNextShort, goToPreviousShort, commentsOpen]);

  // Wheel gesture for desktop
  const lastWheelTime = useRef<number>(0);
  const handleWheel = (e: React.WheelEvent) => {
    const now = Date.now();
    if (now - lastWheelTime.current < 400) return; // Debounce wheel
    if (Math.abs(e.deltaY) > 30) {
      lastWheelTime.current = now;
      if (e.deltaY > 0) {
        goToNextShort();
      } else {
        goToPreviousShort();
      }
    }
  };

  const activeShort = shorts[currentIndex];

  const openRealComments = async () => {
    setCommentsOpen(true);
    if (!activeShort?.videoId) return;
    setCommentsLoading(true);
    setCommentsNotice('');
    setCommentList([]);
    try {
      const res = await api.getYouTubeComments(activeShort.videoId);
      if (res.commentsDisabled) {
        setCommentsNotice(res.message || 'Comments are turned off for this video.');
      } else {
        setCommentList(
          (res.items || []).map((c) => ({
            id: c.id,
            user: c.authorDisplayName || 'YouTube User',
            text: c.textDisplay || '',
            time: c.publishedAt ? new Date(c.publishedAt).toLocaleDateString() : '',
          }))
        );
      }
    } catch {
      setCommentsNotice('Could not load YouTube comments.');
    } finally {
      setCommentsLoading(false);
    }
  };

  const toggleLike = (id: string, forceLike = false) => {
    const isLiked = !!likedMap[id];
    if (forceLike && isLiked) {
      if (dislikedMap[id]) {
        setDislikedMap((prev) => ({ ...prev, [id]: false }));
      }
      return;
    }
    const nextLiked = forceLike ? true : !isLiked;
    setLikedMap((prev) => ({ ...prev, [id]: nextLiked }));
    setLikeCountMap((prev) => ({
      ...prev,
      [id]: Math.max(0, (prev[id] ?? 0) + (nextLiked ? 1 : -1)),
    }));
    if (nextLiked && dislikedMap[id]) {
      setDislikedMap((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeShort) return;
    const now = Date.now();
    const isMultiTapBurst = now - lastTapTimeRef.current < 280 || now - lastBurstTimeRef.current < 380;
    if (isMultiTapBurst) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapTimeRef.current = 0;
      lastBurstTimeRef.current = now;
      toggleLike(activeShort.videoId, true);

      const rect = stageRef.current?.getBoundingClientRect();
      const burstId = ++burstIdRef.current;
      const burst = {
        id: burstId,
        x: rect ? e.clientX - rect.left : 180,
        y: rect ? e.clientY - rect.top : 300,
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
      setIsPlaying((p) => !p);
    }, 260);
  };

  const toggleDislike = (id: string) => {
    setDislikedMap((prev) => ({ ...prev, [id]: !prev[id] }));
    if (likedMap[id]) {
      setLikedMap((prev) => ({ ...prev, [id]: false }));
    }
  };

  const toggleSubscribe = (channel: string) => {
    setSubscribedMap((prev) => ({ ...prev, [channel]: !prev[channel] }));
  };

  const handleShare = async () => {
    if (!activeShort) return;
    const shareUrl = buildMotherlandVideoShareUrl({
      id: activeShort.id,
      youtubeId: activeShort.videoId,
      source: 'youtube',
      isShort: true,
    });
    if (navigator.share) {
      try {
        await navigator.share({ title: activeShort.title, url: shareUrl });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    navigator.clipboard.writeText(shareUrl);
    setShareNotice('MOTHERLAND link copied to clipboard!');
    setTimeout(() => setShareNotice(null), 2500);
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim()) return;
    setCommentsNotice('Posting public comments on YouTube videos requires Google OAuth channel authentication on YouTube.');
    setNewComment('');
  };

  if (initialLoading) {
    return (
      <div className="w-full h-[80vh] flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-8 h-8 text-red-500 animate-spin" />
        <span className="text-sm font-semibold">Loading YouTube Shorts feed...</span>
      </div>
    );
  }

  if (!activeShort) {
    return (
      <div className="w-full h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-400 px-4 text-center">
        <Sparkles className="w-8 h-8 text-red-500" />
        <p className="text-sm font-semibold text-white">No unseen Shorts available in this batch.</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              seenIdsRef.current.clear();
              void loadInitialShorts();
            }}
            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-xs"
          >
            Load Fresh Shorts
          </button>
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="px-4 py-2 rounded-xl bg-red-600 text-white font-bold text-xs"
            >
              Return to YouTube Home
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="relative w-full max-w-md mx-auto h-[calc(100dvh-130px)] sm:h-[800px] max-h-[860px] bg-black rounded-none sm:rounded-3xl overflow-hidden shadow-2xl select-none flex flex-col justify-between border-0 sm:border border-white/10"
      style={{ touchAction: 'pan-y' }}
    >
      {/* 2-Slot Pre-Warmed Short Video Player Stage (Instant Swipe · Zero Black-Screen) */}
      <div
        ref={stageRef}
        className="absolute inset-0 w-full h-full bg-black z-0 flex items-center justify-center overflow-hidden"
      >
        {([0, 1] as const).map((slot) => {
          const isActive = slot === activeYtSlot;
          const slotShort = isActive ? activeShort : nextShortForPreload;
          return (
            <div
              key={`yt-feed-slot-${slot}`}
              className={`absolute inset-0 w-full h-full ${
                isActive ? 'z-[2] opacity-100' : 'z-0 opacity-0 pointer-events-none'
              }`}
            >
              {ytSlotUrls[slot] && (
                <iframe
                  ref={(el) => {
                    ytSlotRefs.current[slot] = el;
                  }}
                  src={ytSlotUrls[slot]}
                  loading="eager"
                  onLoad={() => {
                    registerYTListeningHandshake(ytSlotRefs.current[slot], slot + 10);
                    if (
                      slotShort?.videoId &&
                      ytSlotBoundIdRef.current[slot] &&
                      ytSlotBoundIdRef.current[slot] !== slotShort.videoId
                    ) {
                      ytSlotBoundIdRef.current[slot] = slotShort.videoId;
                      sendYTCommand(
                        ytSlotRefs.current[slot],
                        isActive ? 'loadVideoById' : 'cueVideoById',
                        [{ videoId: slotShort.videoId, startSeconds: 0 }]
                      );
                    }
                    if (isActive) {
                      setYtFrameReady(true);
                      setYtBuffering(false);
                    }
                    if (isActive && (silenceOriginalRef.current || isMutedRef.current)) {
                      sendYTCommand(ytSlotRefs.current[slot], 'setVolume', [0]);
                      sendYTCommand(ytSlotRefs.current[slot], 'mute');
                    } else if (isActive && duckVolumeRef.current < 100) {
                      sendYTCommand(ytSlotRefs.current[slot], 'setVolume', [duckVolumeRef.current]);
                      sendYTCommand(ytSlotRefs.current[slot], 'unMute');
                    }
                  }}
                  title={slotShort?.title || 'YouTube Short'}
                  className="w-full h-full object-cover scale-[1.02] pointer-events-none border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              )}
            </div>
          );
        })}

        {/* Crisp Thumbnail Transition Layer until Active Video Confirms First Frame */}
        {activeShort.thumbnailUrl && (
          <img
            src={activeShort.thumbnailUrl}
            alt=""
            aria-hidden="true"
            className={`absolute inset-0 z-[5] w-full h-full object-cover pointer-events-none transition-opacity duration-200 ${
              ytFrameReady ? 'opacity-0' : 'opacity-95'
            }`}
          />
        )}

        {/* Click-to-Play/Pause + Multi-Tap Fire Emoji Overlay */}
        <div
          onClick={handleStageTap}
          className="absolute inset-0 z-10 cursor-pointer flex items-center justify-center bg-transparent"
        >
          <VideoBrandOverlay
            mode="paused"
            visible={!isPlaying}
          />
        </div>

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
          text={activeSubtitle}
          language={voiceLang}
          className="bottom-32 inset-x-3 z-30"
        />
      </div>

      {/* Top Overlay: Category / Volume / Counter */}
      <div className="relative z-20 p-3 sm:p-4 flex items-center justify-between bg-gradient-to-b from-black/70 via-black/30 to-transparent">
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-red-600/90 text-white text-[10px] font-black tracking-wider uppercase flex items-center gap-1 shadow-md">
            Shorts
          </span>
          <span className="text-[11px] font-mono text-slate-300 drop-shadow-md">
            {currentIndex + 1} / {shorts.length}
          </span>
        </div>

        <div className="flex items-center gap-2 relative">
          <button
            onClick={() => setIsMuted(!isMuted)}
            className="p-2 rounded-full bg-black/50 hover:bg-black/80 backdrop-blur-md text-white border border-white/20 transition-all shadow-md active:scale-95"
            title={isMuted ? 'Unmute Sound' : 'Mute Sound'}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>

          <a
            href={activeShort.originalVideoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="p-2 rounded-full bg-black/50 hover:bg-black/80 backdrop-blur-md text-slate-300 hover:text-white border border-white/20 transition-all shadow-md"
            title="Open on official YouTube"
          >
            <ExternalLink className="w-4 h-4" />
          </a>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMoreMenuOpen((o) => !o);
            }}
            className="p-2 rounded-full bg-black/50 hover:bg-black/80 backdrop-blur-md text-white border border-white/20 transition-all shadow-md active:scale-95"
            aria-label="More options"
            title="Language & options"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {moreMenuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-11 z-40 w-48 rounded-2xl bg-[#161d31]/95 backdrop-blur-xl border border-white/15 shadow-2xl py-1 text-xs text-slate-100"
            >
              <VideoVoiceLanguageMenuItem
                dubKey={activeShort.videoId}
                title={activeShort.title}
                description={activeShort.description}
                creatorName={activeShort.creatorName}
                variant="dark"
                defaultExpanded
                onAfterSelect={(lang) => {
                  const frame = ytSlotRefs.current[activeYtSlot];
                  if (lang !== 'original') {
                    if (isMuted) setIsMuted(false);
                  } else if (frame) {
                    sendYTCommand(frame, 'setVolume', [100]);
                    if (!isMutedRef.current) sendYTCommand(frame, 'unMute');
                  }
                }}
                onDone={() => setMoreMenuOpen(false)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Right Interaction Sidebar (Thumbnails, Fire Like, Dislikes, Talk, Boost) */}
      <div className="relative z-20 self-end pr-2.5 sm:pr-4 flex flex-col items-center gap-4 mb-20 sm:mb-24">
        {/* Fire Like Button */}
        <button
          onClick={() => toggleLike(activeShort.videoId)}
          className="flex flex-col items-center gap-1 group"
          title="Fire Like"
        >
          <div
            className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md transition-all shadow-lg active:scale-90 ${
              likedMap[activeShort.videoId]
                ? 'bg-orange-500/35 border border-orange-400 shadow-orange-900/60'
                : 'bg-black/50 hover:bg-black/70 text-white border border-white/20'
            }`}
          >
            <FireLikeIcon className="w-6 h-6" active={Boolean(likedMap[activeShort.videoId])} />
          </div>
          <span className="text-[11px] font-bold text-white drop-shadow-md tabular-nums">
            {(likeCountMap[activeShort.videoId] ?? 0).toLocaleString()}
          </span>
        </button>

        {/* Dislike Button */}
        <button
          onClick={() => toggleDislike(activeShort.videoId)}
          className="flex flex-col items-center gap-1 group"
        >
          <div
            className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md transition-all shadow-lg active:scale-90 ${
              dislikedMap[activeShort.videoId]
                ? 'bg-orange-500/35 border border-orange-400 text-white'
                : 'bg-black/50 hover:bg-black/70 text-white border border-white/20'
            }`}
          >
            <FireDislikeIcon className="w-5 h-5" active={Boolean(dislikedMap[activeShort.videoId])} />
          </div>
          <span className="text-[10px] font-semibold text-slate-300 drop-shadow-md">Dislike</span>
        </button>

        {/* Talk (Comments) Button */}
        <button
          onClick={openRealComments}
          className="flex flex-col items-center gap-1 group"
          title="Talk"
        >
          <div className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 text-white border border-white/20 flex items-center justify-center backdrop-blur-md transition-all shadow-lg active:scale-90">
            <TalkIcon className="w-6 h-6" />
          </div>
          <span className="text-[11px] font-bold text-white drop-shadow-md tabular-nums">
            {Number(activeShort.sourceMetadata?.comments ?? commentList.length).toLocaleString()}
          </span>
        </button>

        {/* Boost (Share) Button */}
        <button onClick={handleShare} className="flex flex-col items-center gap-1 group" title="Boost">
          <div className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 text-white border border-white/20 flex items-center justify-center backdrop-blur-md transition-all shadow-lg active:scale-90">
            <BoostIcon className="w-6 h-6" />
          </div>
          <span className="text-[10px] font-semibold text-white drop-shadow-md">Boost</span>
        </button>

        {/* Spinning Vinyl Disc / Music Track */}
        <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-slate-900 to-slate-800 border-2 border-white/40 flex items-center justify-center shadow-lg animate-spin" style={{ animationDuration: '4s' }}>
          <Disc3 className="w-6 h-6 text-red-500" />
        </div>
      </div>

      {/* Bottom Overlay: Creator info, Title, Audio tag, Up/Down helper controls */}
      <div className="relative z-20 p-3 sm:p-5 bg-gradient-to-t from-black/90 via-black/50 to-transparent space-y-2">
        {/* Creator Channel Strip & Support Button */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-red-600 to-amber-500 flex items-center justify-center text-white font-bold text-xs flex-shrink-0 shadow-md">
              {activeShort.creatorName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <span className="font-bold text-xs sm:text-sm text-white truncate block drop-shadow-md">
                @{activeShort.creatorName.replace(/\s+/g, '')}
              </span>
            </div>
          </div>

          <button
            onClick={() => toggleSubscribe(activeShort.creatorName)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shadow-md active:scale-95 flex-shrink-0 ${
              subscribedMap[activeShort.creatorName]
                ? 'bg-white/20 text-emerald-300 border border-emerald-400/30'
                : 'bg-white text-black hover:bg-slate-200'
            }`}
          >
            {subscribedMap[activeShort.creatorName] ? 'Supporting' : 'Support'}
          </button>
        </div>

        {/* Video Title / Description (1-line collapsed + See More + Auto-Translate) */}
        <CollapsibleDescription
          text={activeShort.description || activeShort.title}
          minLengthToCollapse={65}
          className="text-xs sm:text-sm text-white font-medium drop-shadow-md leading-snug"
          buttonClassName="!text-red-400"
        />

        {/* Audio Track Tag */}
        <div className="flex items-center gap-1.5 text-[11px] text-slate-300 overflow-hidden">
          <Music2 className="w-3.5 h-3.5 text-red-400 flex-shrink-0 animate-pulse" />
          <span className="truncate">Original Sound • {activeShort.creatorName}</span>
        </div>

        {/* Navigation Buttons */}
        <div className="pt-2 flex items-center justify-between text-slate-400 border-t border-white/10">
          <span className="text-[10px] font-mono flex items-center gap-1 text-slate-400">
            <span>YouTube Shorts</span>
          </span>

          <div className="flex items-center gap-1">
            <button
              onClick={goToPreviousShort}
              disabled={currentIndex === 0}
              className="p-1.5 rounded-lg bg-black/40 hover:bg-black/60 disabled:opacity-30 text-white"
              title="Previous Short"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              onClick={goToNextShort}
              disabled={currentIndex >= shorts.length - 1 && !hasMore}
              className="p-1.5 rounded-lg bg-black/40 hover:bg-black/60 disabled:opacity-30 text-white"
              title="Next Short"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Share Toast */}
      {shareNotice && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-black/85 backdrop-blur-md border border-white/20 text-white text-xs font-semibold shadow-2xl flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{shareNotice}</span>
        </div>
      )}

      {/* Talk Drawer / Bottom Sheet */}
      {commentsOpen && (
        <div
          data-no-edge-back="true"
          onClick={() => setCommentsOpen(false)}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className="absolute inset-0 z-40 bg-black/80 backdrop-blur-md flex flex-col justify-end animate-in slide-in-from-bottom duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              e.stopPropagation();
              if (e.touches.length !== 1) return;
              const target = e.target as HTMLElement | null;
              if (target?.closest('input, textarea, select')) return;
              const t = e.touches[0];
              talkTouchRef.current = { x: t.clientX, y: t.clientY, time: Date.now(), axis: null };
              talkDragXRef.current = 0;
              talkDragYRef.current = 0;
            }}
            onTouchMove={(e) => {
              e.stopPropagation();
              const session = talkTouchRef.current;
              if (!session || e.touches.length !== 1) return;
              const t = e.touches[0];
              const dx = t.clientX - session.x;
              const dy = t.clientY - session.y;
              if (session.axis === null) {
                if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
                if (Math.abs(dx) > Math.abs(dy) * 1.15) {
                  session.axis = 'x';
                  setTalkDragging(true);
                } else if (dy > 10 && (talkScrollRef.current ? talkScrollRef.current.scrollTop <= 1 : true)) {
                  session.axis = 'y';
                  setTalkDragging(true);
                } else {
                  session.axis = 'scroll';
                  return;
                }
              }
              if (session.axis === 'x') {
                talkDragXRef.current = dx;
                setTalkDragX(dx);
              } else if (session.axis === 'y') {
                const clamped = Math.max(0, dy);
                talkDragYRef.current = clamped;
                setTalkDragY(clamped);
              }
            }}
            onTouchEnd={(e) => {
              e.stopPropagation();
              const session = talkTouchRef.current;
              talkTouchRef.current = null;
              if (!session) return;
              const elapsed = Date.now() - session.time;
              const lx = talkDragXRef.current;
              const ly = talkDragYRef.current;
              const closeByX =
                session.axis === 'x' && (Math.abs(lx) >= 70 || (Math.abs(lx) >= 35 && elapsed <= 260));
              const closeByY =
                session.axis === 'y' && (ly >= 80 || (ly >= 45 && elapsed <= 260));
              setTalkDragging(false);
              talkDragXRef.current = 0;
              talkDragYRef.current = 0;
              setTalkDragX(0);
              setTalkDragY(0);
              if (closeByX || closeByY) setCommentsOpen(false);
            }}
            onTouchCancel={() => {
              talkTouchRef.current = null;
              setTalkDragging(false);
              talkDragXRef.current = 0;
              talkDragYRef.current = 0;
              setTalkDragX(0);
              setTalkDragY(0);
            }}
            style={{
              transform:
                talkDragX !== 0
                  ? `translateX(${talkDragX}px)`
                  : talkDragY > 0
                  ? `translateY(${talkDragY}px)`
                  : undefined,
              opacity: talkDragX !== 0 ? Math.max(0.35, 1 - Math.abs(talkDragX) / 340) : undefined,
            }}
            className={`w-full bg-[#111728] rounded-t-3xl border-t border-white/15 p-4 max-h-[70%] flex flex-col justify-between shadow-2xl ${
              talkDragging ? '' : 'transition-[transform,opacity] duration-200'
            }`}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <span className="font-bold text-sm text-white flex items-center gap-2">
                <TalkIcon className="w-4 h-4" active />
                <span>Talk ({commentList.length})</span>
              </span>
              <button
                onClick={() => setCommentsOpen(false)}
                className="p-1 rounded-full hover:bg-white/10 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Comments List */}
            <div ref={talkScrollRef} className="flex-1 overflow-y-auto touch-pan-y space-y-3 py-3 pr-1">
              {commentsNotice && (
                <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-400/25 rounded-xl p-2.5">
                  {commentsNotice}
                </p>
              )}
              {commentsLoading ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="w-5 h-5 text-red-500 animate-spin" />
                </div>
              ) : commentList.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">No comments loaded yet.</p>
              ) : (
                commentList.map((c) => (
                  <div key={c.id} className="text-xs space-y-0.5">
                    <div className="flex items-center justify-between text-slate-400 text-[10px]">
                      <span className="font-bold text-white">{c.user}</span>
                      <span>{c.time}</span>
                    </div>
                    <p className="text-slate-200">
                      <FireRichText text={c.text} emojiSize="sm" />
                    </p>
                  </div>
                ))
              )}
            </div>

            {/* Comment Composer */}
            <form onSubmit={handleAddComment} className="pt-2 border-t border-white/10 space-y-1.5">
              <FireDraftPreview value={newComment} />
              <div className="flex items-center gap-2">
                <FirePickerTrigger
                  size="sm"
                  onClick={() => setFirePickerOpen(true)}
                  active={firePickerOpen}
                  title="Insert Fire Emoji"
                />
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Add a talk on this Short..."
                  className="flex-1 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-red-500"
                />
                <button
                  type="submit"
                  disabled={!newComment.trim()}
                  className="p-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <FireEmojiPicker
        isOpen={firePickerOpen}
        onClose={() => setFirePickerOpen(false)}
        onSelect={(emoji) => {
          setNewComment((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${emoji.token} `);
        }}
      />
    </div>
  );
};
