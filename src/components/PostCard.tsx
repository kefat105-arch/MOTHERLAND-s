import React, { useState, useRef, useEffect } from 'react';
import {
  Share2,
  Bookmark,
  Shield,
  Youtube,
  MoreHorizontal,
  Volume2,
  VolumeX,
  Trash2,
  Check,
  ChevronLeft,
  ChevronRight,
  X,
  Repeat2,
  Pencil,
  Flag,
  Ban,
  Download,
  CheckCircle2,
  Play,
  Camera,
  Music2,
  Globe,
  Tv,
  BookOpen,
  Flame,
} from 'lucide-react';
import {
  savePostVideoOffline,
  removeOfflineVideo,
  useOfflineVaultState,
  resolveOfflineMediaUrl,
  useOfflineMediaSrc,
} from '../services/offlineVideoEngine';
import type { PlatformSource, Post, ReactionType, UserProfile } from '../types';
import { useBackHandler } from '../hooks/useBackNavigation';
import { FIRE_REACTIONS } from '../data/fireEmojiCatalog';
import {
  FireLikeIcon,
  TalkIcon,
  BoostIcon,
  VaultIcon,
  FIRE_ACTION_BOX_CLASS,
} from './fire/MotherlandIcons';
import { FireRichText } from './fire/FireRichText';
import {
  CollapsibleDescription,
  TranslatableText,
} from './common/ExpandableTranslatableText';
import { VideoBrandOverlay } from './common/VideoBrandOverlay';
import { SupportButton } from './common/SupportButton';
import { buildMotherlandPostShareUrl } from '../utils/videoShareLinks';
import {
  buildYouTubeEmbedUrl,
  sendYTCommand,
  registerYTListeningHandshake,
  parseYTInfoMessage,
  markInlineVideoActive,
  markInlineVideoInactive,
} from '../utils/youtubePlayerBridge';
import {
  claimManualFeedPlayback,
  getHomeFeedMuted,
  registerAutoplayCandidate,
  setHomeFeedMuted,
  subscribeHomeFeedMuted,
} from '../utils/feedAutoplayCoordinator';
import { recordWatchedSuppression } from '../services/watchSuppression';
import { api } from '../api';
import {
  canUseNativeVocalCanceler,
  prefetchVideoDubbing,
  unlockVideoDubbingAudio,
  useVideoVoiceDubbing,
} from '../services/videoVoiceDubbingService';
import {
  VideoVoiceLanguageMenuItem,
  VideoDubbingSubtitleBar,
} from './video/VideoVoiceMenuSection';
import { warmVideoStreamFast, yieldPrewarmForActivePlayback } from '../utils/instantVideoPreloader';
import { markBrokenVideo } from '../services/brokenVideoGuard';
import { prefetchCommentsForMedia } from '../services/comments/commentCacheEngine';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../utils/videoStallRecovery';
import {
  getCommentsMediaLocked,
  setCommentsMediaLock,
  subscribeCommentsMediaLock,
} from '../utils/commentsMediaLock';
import { unwrapDirectMediaUrl } from '../services/standaloneSocialFeedService';

interface PostCardProps {
  post: Post;
  currentUser: UserProfile | null;
  onReact: (postId: string, reaction: ReactionType) => void;
  onOpenComments: (
    postId: string,
    youtubeVideoId?: string,
    meta?: {
      source?: PlatformSource;
      externalUrl?: string;
      originalUrl?: string;
      creatorId?: string;
      creatorName?: string;
      creatorUsername?: string;
      creatorAvatar?: string;
      mediaType?: 'image' | 'video' | 'none' | 'text';
      videoUrl?: string;
      thumbnailUrl?: string;
      startTime?: number;
    }
  ) => void;
  onToggleSave: (postId: string) => void;
  onSharePost?: (postId: string) => Promise<void> | void;
  onDeletePost?: (postId: string) => void;
  onEditPost?: (postId: string, content: string, audience?: Post['audience']) => Promise<void> | void;
  onReportPost?: (postId: string, reason: string) => Promise<void> | void;
  onBlockUser?: (userId: string) => Promise<void> | void;
  onOpenCreator?: (creator: { id: string; name: string; username?: string; avatar?: string; source?: PlatformSource }) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUser,
  onReact,
  onOpenComments,
  onToggleSave,
  onSharePost,
  onDeletePost,
  onEditPost,
  onReportPost,
  onBlockUser,
  onOpenCreator,
}) => {
  const [showReactionsPicker, setShowReactionsPicker] = useState(false);
  const [isMuted, setIsMuted] = useState(() => getHomeFeedMuted());
  const [copiedLink, setCopiedLink] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(post.content || '');
  const [savingEdit, setSavingEdit] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or misleading');
  const [reportFeedback, setReportFeedback] = useState('');
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [sharedFeedback, setSharedFeedback] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxDragY, setLightboxDragY] = useState(0);
  const [hasVideoStarted, setHasVideoStarted] = useState(false);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVideoBuffering, setIsVideoBuffering] = useState(false);
  const [isFeedActive, setIsFeedActive] = useState(false);
  const [isNearViewport, setIsNearViewport] = useState(false);
  const [ytFrameReady, setYtFrameReady] = useState(false);
  const [isYtPaused, setIsYtPaused] = useState(false);
  const [ytEmbedSrc, setYtEmbedSrc] = useState<string>('');
  const [fallbackVideoUrl, setFallbackVideoUrl] = useState<string>('');
  const [playbackTime, setPlaybackTime] = useState(0);
  const resolvedVideoUrl = useOfflineMediaSrc(
    post.mediaType === 'video' ? post.mediaUrl : undefined,
    Boolean(post.mediaUrl)
  );
  const resolvedThumbUrl = useOfflineMediaSrc(post.thumbnailUrl, false);
  const offlineVault = useOfflineVaultState();
  const isVideoPost = post.mediaType === 'video' || post.source === 'youtube';
  const dubKey = post.externalId || post.id;
  const isSavedOffline =
    offlineVault.downloadedIds.has(post.id) ||
    (post.externalId ? offlineVault.downloadedIds.has(post.externalId) : false);

  const mediaContainerRef = useRef<HTMLDivElement | null>(null);
  const inlineVideoRef = useRef<HTMLVideoElement | null>(null);
  const inlineYtIframeRef = useRef<HTMLIFrameElement | null>(null);
  const inlineYtPlayingRef = useRef(false);
  const ytRevealTimerRef = useRef<number | null>(null);
  const isFeedActiveRef = useRef(false);
  const isNearViewportRef = useRef(false);
  const ytEmbedSrcRef = useRef('');
  ytEmbedSrcRef.current = ytEmbedSrc;
  const lockedVideoSrcRef = useRef<string>('');
  const releaseDecoderTimerRef = useRef<number | null>(null);
  const nearViewportTimerRef = useRef<number | null>(null);
  const userPausedRef = useRef(false);
  const ytUserPausedRef = useRef(false);
  const lastYtAutoResumeAtRef = useRef(0);
  const lastNativePointerAtRef = useRef(0);
  const programmaticPauseRef = useRef(false);
  const ytCurrentTimeRef = useRef(0);
  const commentsLockedRef = useRef(getCommentsMediaLocked());
  const [isCommentsLocked, setIsCommentsLocked] = useState(() => getCommentsMediaLocked());
  const wasPlayingBeforeCommentsRef = useRef(false);
  const inlineWatchedSecRef = useRef(0);
  const inlineSuppressedRef = useRef(false);
  const carouselStartXRef = useRef<number | null>(null);
  const lightboxStartYRef = useRef<number | null>(null);
  const silenceOriginalRef = useRef(false);
  const hardMuteOriginalRef = useRef(false);
  const duckVolumeRef = useRef(100);
  const voiceLangRef = useRef<string>('original');
  const lastPlaybackTimeUiAtRef = useRef(0);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const autoplayCandidateId = `post_media_${post.id}`;
  const postSnapshotRef = useRef({
    id: post.id,
    source: post.source,
    externalId: post.externalId,
    mediaType: post.mediaType,
    mediaUrl: post.mediaUrl,
    originalUrl: post.originalUrl,
    content: post.content,
    authorName: post.author.displayName,
    dubKey,
  });
  postSnapshotRef.current = {
    id: post.id,
    source: post.source,
    externalId: post.externalId,
    mediaType: post.mediaType,
    mediaUrl: post.mediaUrl,
    originalUrl: post.originalUrl,
    content: post.content,
    authorName: post.author.displayName,
    dubKey,
  };

  useBackHandler(
    `post-lightbox-${post.id}`,
    lightboxIndex !== null,
    () => setLightboxIndex(null),
    75
  );

  // Pause & mute Home feed inline videos whenever CommentsDrawer top video stage is active
  useEffect(() => {
    return subscribeCommentsMediaLock((lockState) => {
      commentsLockedRef.current = lockState.locked;
      setIsCommentsLocked(lockState.locked);
      if (lockState.locked) {
        const wasPlaying =
          postSnapshotRef.current.source === 'youtube'
            ? isFeedActiveRef.current && !ytUserPausedRef.current
            : Boolean(inlineVideoRef.current && !inlineVideoRef.current.paused);
        wasPlayingBeforeCommentsRef.current = wasPlaying;
        if (inlineYtIframeRef.current) {
          inlineYtPlayingRef.current = false;
          sendYTCommand(inlineYtIframeRef.current, 'pauseVideo');
          sendYTCommand(inlineYtIframeRef.current, 'mute');
        }
        if (inlineVideoRef.current) {
          clearVideoStallRecovery(inlineVideoRef.current);
          programmaticPauseRef.current = true;
          inlineVideoRef.current.muted = true;
          if (!inlineVideoRef.current.paused) {
            inlineVideoRef.current.pause();
          }
        }
        return;
      }

      const cur = postSnapshotRef.current;
      const isTargetCard =
        lockState.postId === cur.id ||
        (cur.externalId && lockState.postId === `yt_${cur.externalId}`);
      if (
        isTargetCard &&
        wasPlayingBeforeCommentsRef.current &&
        typeof lockState.resumeTime === 'number' &&
        Number.isFinite(lockState.resumeTime) &&
        lockState.resumeTime > 0.5
      ) {
        if (cur.source === 'youtube' && inlineYtIframeRef.current) {
          ytCurrentTimeRef.current = lockState.resumeTime;
          sendYTCommand(inlineYtIframeRef.current, 'seekTo', [lockState.resumeTime, true]);
        } else if (inlineVideoRef.current) {
          try {
            inlineVideoRef.current.currentTime = lockState.resumeTime;
          } catch {
            // ignore seek error before ready
          }
        }
      }
      wasPlayingBeforeCommentsRef.current = false;

      // Restore mute state if user didn't mute feed globally
      const currentMuted = getHomeFeedMuted();
      if (inlineVideoRef.current) {
        inlineVideoRef.current.muted = currentMuted || hardMuteOriginalRef.current;
      }
      if (isTargetCard && isFeedActiveRef.current) {
        if (cur.source === 'youtube' && inlineYtIframeRef.current && !ytUserPausedRef.current) {
          if (currentMuted || silenceOriginalRef.current) {
            sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
            sendYTCommand(inlineYtIframeRef.current, 'mute');
          } else {
            sendYTCommand(inlineYtIframeRef.current, 'setVolume', [duckVolumeRef.current]);
            sendYTCommand(inlineYtIframeRef.current, 'unMute');
          }
          sendYTCommand(inlineYtIframeRef.current, 'playVideo');
        } else if (inlineVideoRef.current && !userPausedRef.current && inlineVideoRef.current.getAttribute('src')) {
          inlineVideoRef.current.play().catch(() => {});
        }
      }
    });
  }, []);

  // Sync mute state across Home feed cards without reloading YouTube iframes
  useEffect(() => {
    return subscribeHomeFeedMuted((muted) => {
      setIsMuted(muted);
      if (inlineVideoRef.current) {
        inlineVideoRef.current.muted = muted || hardMuteOriginalRef.current;
        inlineVideoRef.current.volume = canUseNativeVocalCanceler(inlineVideoRef.current)
          ? 1
          : hardMuteOriginalRef.current
          ? 0
          : duckVolumeRef.current / 100;
      }
      if (inlineYtIframeRef.current && isFeedActiveRef.current) {
        if (muted || silenceOriginalRef.current) {
          sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
          sendYTCommand(inlineYtIframeRef.current, 'mute');
        } else {
          sendYTCommand(inlineYtIframeRef.current, 'setVolume', [duckVolumeRef.current]);
          sendYTCommand(inlineYtIframeRef.current, 'unMute');
        }
      }
    });
  }, []);

  // Register video container with global viewport-center autoplay & offscreen auto-pause coordinator
  useEffect(() => {
    const el = mediaContainerRef.current;
    const snap = postSnapshotRef.current;
    const canPlayYouTube = snap.source === 'youtube' && Boolean(snap.externalId);
    const canPlayNative = snap.mediaType === 'video' && snap.source !== 'youtube' && Boolean(snap.mediaUrl);
    if (!el || (!canPlayYouTube && !canPlayNative)) {
      isFeedActiveRef.current = false;
      setIsFeedActive(false);
      setYtEmbedSrc('');
      return;
    }

    return registerAutoplayCandidate({
      id: autoplayCandidateId,
      element: el,
      onActivate: () => {
        if (commentsLockedRef.current || getCommentsMediaLocked()) return;
        const cur = postSnapshotRef.current;
        prefetchVideoDubbing({
          dubKey: cur.dubKey,
          videoId: cur.id,
          youtubeId: cur.externalId,
          mediaUrl: cur.source !== 'youtube' ? cur.mediaUrl : undefined,
          title: cur.content || cur.authorName,
          description: cur.content,
          creatorName: cur.authorName,
        });
        isFeedActiveRef.current = true;
        setIsFeedActive(true);
        ytUserPausedRef.current = false;
        const currentMuted = getHomeFeedMuted();
        setIsMuted(currentMuted);
        if (cur.source === 'youtube' && cur.externalId) {
          if (ytRevealTimerRef.current !== null) {
            window.clearTimeout(ytRevealTimerRef.current);
            ytRevealTimerRef.current = null;
          }
          setIsYtPaused(false);
          if (ytEmbedSrcRef.current && inlineYtIframeRef.current) {
            // Already pre-cued near viewport -> play & reveal instantaneously without iframe reload!
            setYtFrameReady(true);
            if (currentMuted || silenceOriginalRef.current) {
              sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
              sendYTCommand(inlineYtIframeRef.current, 'mute');
            } else {
              sendYTCommand(inlineYtIframeRef.current, 'setVolume', [duckVolumeRef.current]);
              sendYTCommand(inlineYtIframeRef.current, 'unMute');
            }
            sendYTCommand(inlineYtIframeRef.current, 'playVideo');
          } else {
            setYtFrameReady(false);
            setYtEmbedSrc(
              buildYouTubeEmbedUrl(cur.externalId, {
                autoplay: true,
                controls: false,
                loop: false,
                mute: currentMuted || silenceOriginalRef.current,
                nocookie: false,
              })
            );
          }
          markInlineVideoActive(cur.id, cur.externalId);
        } else if (inlineVideoRef.current) {
          const vid = inlineVideoRef.current;
          vid.muted = currentMuted || hardMuteOriginalRef.current;
          vid.volume = canUseNativeVocalCanceler(vid)
            ? 1
            : hardMuteOriginalRef.current
            ? 0
            : duckVolumeRef.current / 100;
          if (vid.getAttribute('src') && !userPausedRef.current) {
            vid.play().catch((err) => {
              if (err?.name === 'NotAllowedError' && inlineVideoRef.current && isFeedActiveRef.current) {
                inlineVideoRef.current.muted = true;
                setIsMuted(true);
                inlineVideoRef.current.play().catch(() => {});
              }
            });
          }
          markInlineVideoActive(cur.id, cur.id);
        }
      },
      onDeactivate: () => {
        const cur = postSnapshotRef.current;
        if (ytRevealTimerRef.current !== null) {
          window.clearTimeout(ytRevealTimerRef.current);
          ytRevealTimerRef.current = null;
        }
        isFeedActiveRef.current = false;
        setIsFeedActive(false);
        setIsYtPaused(false);
        ytUserPausedRef.current = false;
        inlineYtPlayingRef.current = false;
        if (inlineYtIframeRef.current) {
          sendYTCommand(inlineYtIframeRef.current, 'pauseVideo');
          sendYTCommand(inlineYtIframeRef.current, 'mute');
        }
        if (!isNearViewportRef.current) {
          setYtFrameReady(false);
          setYtEmbedSrc('');
        }
        if (inlineVideoRef.current && !inlineVideoRef.current.paused) {
          programmaticPauseRef.current = true;
          inlineVideoRef.current.pause();
        }
        markInlineVideoInactive(cur.id);
      },
    });
  }, [autoplayCandidateId, isVideoPost, post.source, post.externalId, post.mediaType]);

  // Ensure native HTML5 video initiates playback after React commits src when feed card activates
  useEffect(() => {
    if (!isFeedActive || post.source === 'youtube' || post.mediaType !== 'video') return;
    if (commentsLockedRef.current || getCommentsMediaLocked()) return;
    const vid = inlineVideoRef.current;
    if (!vid || userPausedRef.current) return;
    const currentMuted = getHomeFeedMuted();
    vid.muted = currentMuted || hardMuteOriginalRef.current;
    if (vid.paused && vid.getAttribute('src')) {
      vid.play().catch((err) => {
        if (err?.name === 'NotAllowedError' && inlineVideoRef.current && isFeedActiveRef.current) {
          inlineVideoRef.current.muted = true;
          setIsMuted(true);
          inlineVideoRef.current.play().catch(() => {});
        }
      });
    }
  }, [isFeedActive, post.source, post.mediaType]);

  // Near-viewport pre-warming & tight decoder lifecycle so fast scroll skips transient cards and holds minimal resources
  useEffect(() => {
    const el = mediaContainerRef.current;
    if (!el || !isVideoPost || typeof IntersectionObserver === 'undefined') return;
    let warmed = false;

    const engageNearViewport = () => {
      isNearViewportRef.current = true;
      setIsNearViewport(true);
      const cur = postSnapshotRef.current;
      if (!warmed) {
        warmed = true;
        if (cur.source !== 'youtube' && cur.mediaUrl) {
          warmVideoStreamFast(cur.mediaUrl, 'home');
        }
        prefetchVideoDubbing({
          dubKey: cur.dubKey,
          videoId: cur.id,
          youtubeId: cur.externalId,
          mediaUrl: cur.source !== 'youtube' ? cur.mediaUrl : undefined,
          title: cur.content || cur.authorName,
          description: cur.content,
          creatorName: cur.authorName,
        });
        prefetchCommentsForMedia({
          postId: cur.source === 'youtube' ? undefined : cur.id,
          youtubeVideoId: cur.source === 'youtube' ? cur.externalId : undefined,
          source: cur.source,
          externalUrl: cur.mediaUrl,
          originalUrl: cur.originalUrl,
          delayMs: 220,
        });
      }
      if (cur.source === 'youtube' && cur.externalId && !ytEmbedSrcRef.current) {
        setYtEmbedSrc(
          buildYouTubeEmbedUrl(cur.externalId, {
            autoplay: false,
            controls: false,
            loop: false,
            mute: true,
            nocookie: false,
          })
        );
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const near = entry.isIntersecting;

        if (near) {
          if (releaseDecoderTimerRef.current !== null) {
            window.clearTimeout(releaseDecoderTimerRef.current);
            releaseDecoderTimerRef.current = null;
          }
          if (isFeedActiveRef.current) {
            if (nearViewportTimerRef.current !== null) {
              window.clearTimeout(nearViewportTimerRef.current);
              nearViewportTimerRef.current = null;
            }
            engageNearViewport();
          } else if (!isNearViewportRef.current && nearViewportTimerRef.current === null) {
            // Brief dwell check skips decoder/iframe mounting on cards scrolled past quickly
            nearViewportTimerRef.current = window.setTimeout(() => {
              nearViewportTimerRef.current = null;
              engageNearViewport();
            }, 95);
          }
        } else {
          if (nearViewportTimerRef.current !== null) {
            window.clearTimeout(nearViewportTimerRef.current);
            nearViewportTimerRef.current = null;
          }
          isNearViewportRef.current = false;
          setIsNearViewport(false);
          if (!isFeedActiveRef.current) {
            if (releaseDecoderTimerRef.current !== null) {
              window.clearTimeout(releaseDecoderTimerRef.current);
            }
            releaseDecoderTimerRef.current = window.setTimeout(() => {
              releaseDecoderTimerRef.current = null;
              if (isNearViewportRef.current || isFeedActiveRef.current) return;
              const vidEl = inlineVideoRef.current;
              if (vidEl && !vidEl.paused) return;
              setYtFrameReady(false);
              setYtEmbedSrc('');
              if (vidEl && vidEl.paused && vidEl.getAttribute('src')) {
                try {
                  lockedVideoSrcRef.current = '';
                  clearVideoStallRecovery(vidEl);
                  programmaticPauseRef.current = true;
                  vidEl.pause();
                  vidEl.removeAttribute('src');
                  vidEl.load();
                } catch {
                  // ignore
                }
              }
            }, 12000);
          }
        }
      },
      { rootMargin: '500px 0px' }
    );
    observer.observe(el);
    return () => {
      if (nearViewportTimerRef.current !== null) {
        window.clearTimeout(nearViewportTimerRef.current);
        nearViewportTimerRef.current = null;
      }
      if (releaseDecoderTimerRef.current !== null) {
        window.clearTimeout(releaseDecoderTimerRef.current);
        releaseDecoderTimerRef.current = null;
      }
      observer.disconnect();
    };
  }, [isVideoPost, post.id, post.source, post.externalId]);

  // Reset fallback Blob URL and clean up inline video decoder & tracking on unmount
  useEffect(() => {
    setFallbackVideoUrl('');
    lockedVideoSrcRef.current = '';
    userPausedRef.current = false;
    return () => {
      if (ytRevealTimerRef.current !== null) {
        window.clearTimeout(ytRevealTimerRef.current);
        ytRevealTimerRef.current = null;
      }
      if (nearViewportTimerRef.current !== null) {
        window.clearTimeout(nearViewportTimerRef.current);
        nearViewportTimerRef.current = null;
      }
      if (releaseDecoderTimerRef.current !== null) {
        window.clearTimeout(releaseDecoderTimerRef.current);
        releaseDecoderTimerRef.current = null;
      }
      isFeedActiveRef.current = false;
      markInlineVideoInactive(post.id);
      const vidEl = inlineVideoRef.current;
      if (vidEl && vidEl.getAttribute('src')) {
        try {
          vidEl.pause();
          vidEl.removeAttribute('src');
          vidEl.load();
        } catch {
          // ignore
        }
      }
    };
  }, [post.id]);

  // Listen to YouTube inline iframe playback state for active-video protection & permanent watch suppression
  useEffect(() => {
    if (post.source !== 'youtube' || !post.externalId) return;
    const ytId = post.externalId;

    const onMessage = (event: MessageEvent) => {
      const parsed = parseYTInfoMessage(event, inlineYtIframeRef.current);
      if (!parsed) return;
      if (typeof parsed.errorCode === 'number') {
        inlineYtPlayingRef.current = false;
        markInlineVideoInactive(post.id);
        markBrokenVideo({
          id: post.id,
          youtubeId: ytId,
          externalId: post.externalId,
          source: post.source,
          reason: `yt_error_${parsed.errorCode}`,
        });
        return;
      }
      if (typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime)) {
        ytCurrentTimeRef.current = parsed.currentTime;
        if (voiceLangRef.current !== 'original') {
          const now = performance.now();
          if (now - lastPlaybackTimeUiAtRef.current >= 250) {
            lastPlaybackTimeUiAtRef.current = now;
            setPlaybackTime(parsed.currentTime);
          }
        }
      }
      if (typeof parsed.playerState === 'number') {
        if (parsed.playerState === 1 || parsed.playerState === 3) {
          // Safety guard: enforce pause while offscreen OR while CommentsDrawer stage owns audio
          if (!isFeedActiveRef.current || commentsLockedRef.current || getCommentsMediaLocked()) {
            if (parsed.playerState === 1) {
              sendYTCommand(inlineYtIframeRef.current, 'pauseVideo');
              sendYTCommand(inlineYtIframeRef.current, 'mute');
              inlineYtPlayingRef.current = false;
              markInlineVideoInactive(post.id);
            }
            return;
          }
          if (parsed.playerState === 1) {
            setYtFrameReady(true);
            setIsYtPaused(false);
            inlineYtPlayingRef.current = true;
            if (silenceOriginalRef.current || isMutedRef.current) {
              sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
              sendYTCommand(inlineYtIframeRef.current, 'mute');
            } else if (duckVolumeRef.current < 100) {
              sendYTCommand(inlineYtIframeRef.current, 'setVolume', [duckVolumeRef.current]);
              sendYTCommand(inlineYtIframeRef.current, 'unMute');
            }
          }
          markInlineVideoActive(post.id, ytId);
        } else if (parsed.playerState === 2) {
          inlineYtPlayingRef.current = false;
          if (ytUserPausedRef.current || commentsLockedRef.current || getCommentsMediaLocked()) {
            setIsYtPaused(true);
            if (isFeedActiveRef.current) {
              markInlineVideoActive(post.id, ytId);
            }
          } else if (isFeedActiveRef.current) {
            const now = Date.now();
            if (now - lastYtAutoResumeAtRef.current > 800) {
              lastYtAutoResumeAtRef.current = now;
              sendYTCommand(inlineYtIframeRef.current, 'playVideo');
            }
          }
        } else if (parsed.playerState === 0) {
          inlineYtPlayingRef.current = false;
          markInlineVideoInactive(post.id);
        }
      }
    };

    const tick = window.setInterval(() => {
      if (inlineYtPlayingRef.current && !inlineSuppressedRef.current) {
        inlineWatchedSecRef.current += 1;
        if (inlineWatchedSecRef.current >= 5) {
          inlineSuppressedRef.current = true;
          recordWatchedSuppression(post.id, ytId);
          api
            .recordWatchProgress({
              videoId: post.id,
              youtubeId: ytId,
              videoType: 'long',
              source: 'youtube',
              title: post.content || 'YouTube Video',
              thumbnailUrl: post.thumbnailUrl,
              channelTitle: post.author.displayName,
              watchSeconds: inlineWatchedSecRef.current,
              durationSeconds: 60,
              completed: false,
            })
            .catch(() => {});
        }
      }
    }, 1000);

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(tick);
    };
  }, [post.id, post.source, post.externalId, post.content, post.thumbnailUrl, post.author.displayName]);

  // Track native inline video watch progress for permanent suppression
  useEffect(() => {
    if (post.source === 'youtube' || post.mediaType !== 'video' || !post.mediaUrl) return;
    const tick = window.setInterval(() => {
      if (isVideoPlaying && !inlineSuppressedRef.current) {
        inlineWatchedSecRef.current += 1;
        const vid = inlineVideoRef.current;
        const dur = vid?.duration && Number.isFinite(vid.duration) ? vid.duration : 0;
        const pos = vid?.currentTime && Number.isFinite(vid.currentTime) ? vid.currentTime : 0;
        if (inlineWatchedSecRef.current >= 5 || (dur > 0 && pos / dur >= 0.25)) {
          inlineSuppressedRef.current = true;
          recordWatchedSuppression(post.id);
          api
            .recordWatchProgress({
              videoId: post.id,
              videoType: 'long',
              source: 'motherland',
              title: post.content || 'MOTHERLAND Video',
              thumbnailUrl: post.thumbnailUrl,
              channelTitle: post.author.displayName,
              watchSeconds: Math.round(Math.max(inlineWatchedSecRef.current, pos)),
              durationSeconds: Math.round(dur),
              completed: dur > 0 ? pos / dur >= 0.85 : false,
            })
            .catch(() => {});
        }
      }
    }, 1000);
    return () => window.clearInterval(tick);
  }, [isVideoPlaying, post.id, post.source, post.mediaType, post.mediaUrl, post.content, post.thumbnailUrl, post.author.displayName]);

  const isInlineDubPlaying =
    post.source === 'youtube'
      ? isFeedActive && !isYtPaused
      : isVideoPlaying;

  const { language: voiceLang, silenceOriginalAudio, hardMuteOriginalVideo, activeSubtitle } = useVideoVoiceDubbing({
    dubKey: isVideoPost ? dubKey : null,
    videoId: post.id,
    youtubeId: post.externalId,
    mediaUrl: post.source !== 'youtube' ? post.mediaUrl : undefined,
    title: post.content || post.author.displayName,
    description: post.content,
    creatorName: post.author.displayName,
    isPlaying: isVideoPost && isInlineDubPlaying && !isCommentsLocked,
    isMuted,
    currentTime: playbackTime,
    nativeVideoEl: post.source !== 'youtube' ? inlineVideoRef.current : null,
    onDuckVideoAudio: (silence, volumeLevel) => {
      silenceOriginalRef.current = silence;
      const vol = silence ? 0 : volumeLevel ?? 100;
      duckVolumeRef.current = vol;
      if (post.source === 'youtube' && inlineYtIframeRef.current) {
        if (silence || isMutedRef.current) {
          sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
          sendYTCommand(inlineYtIframeRef.current, 'mute');
        } else {
          sendYTCommand(inlineYtIframeRef.current, 'setVolume', [vol]);
          sendYTCommand(inlineYtIframeRef.current, 'unMute');
        }
      }
      if (inlineVideoRef.current && !canUseNativeVocalCanceler(inlineVideoRef.current)) {
        inlineVideoRef.current.volume = vol / 100;
        inlineVideoRef.current.muted = isMutedRef.current || silence;
      }
    },
  });
  voiceLangRef.current = voiceLang;
  useEffect(() => {
    silenceOriginalRef.current = silenceOriginalAudio;
    hardMuteOriginalRef.current = hardMuteOriginalVideo;
  }, [silenceOriginalAudio, hardMuteOriginalVideo]);

  const isLiked = post.userInteractions?.isLiked;
  const currentReaction = post.userInteractions?.reaction || 'like';
  const activeReactionOption =
    FIRE_REACTIONS.find((r) => r.type === currentReaction) || FIRE_REACTIONS[0];
  const isSaved = post.userInteractions?.isSaved;
  const isAuthor = Boolean(currentUser?.id && post.author.id === currentUser.id);

  const postImages =
    post.images && post.images.length > 0
      ? post.images
      : post.mediaType !== 'video' && post.mediaUrl && post.source !== 'youtube'
      ? [post.mediaUrl]
      : [];
  const resolvedPostImageUrl = useOfflineMediaSrc(
    postImages[activeImageIndex] || postImages[0],
    false
  );

  const handleCopyLink = () => {
    const url = buildMotherlandPostShareUrl(post);
    navigator.clipboard?.writeText(url);
    setCopiedLink(true);
    setShareMenuOpen(false);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleRepost = async () => {
    setShareMenuOpen(false);
    if (onSharePost) {
      await onSharePost(post.id);
      setSharedFeedback(true);
      setTimeout(() => setSharedFeedback(false), 2000);
    }
  };

  const handleCarouselTouchStart = (e: React.TouchEvent) => {
    carouselStartXRef.current = e.touches[0].clientX;
  };

  const handleCarouselTouchEnd = (e: React.TouchEvent, total: number) => {
    if (carouselStartXRef.current === null || total <= 1) return;
    const dx = e.changedTouches[0].clientX - carouselStartXRef.current;
    carouselStartXRef.current = null;
    if (Math.abs(dx) > 40) {
      if (dx < 0 && activeImageIndex < total - 1) setActiveImageIndex((i) => i + 1);
      else if (dx > 0 && activeImageIndex > 0) setActiveImageIndex((i) => i - 1);
    }
  };

  return (
    <>
      <article className="ml-glass ml-perf-card rounded-2xl overflow-hidden transition-colors mb-4">
        {/* Post Header */}
        <div className="p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() =>
                onOpenCreator?.({
                  id: post.author.id,
                  name: post.author.displayName,
                  username: post.author.username,
                  avatar: post.author.avatar,
                  source: post.source || 'motherland',
                })
              }
              className="flex-shrink-0 hover:opacity-90 cursor-pointer"
              aria-label={`View ${post.author.displayName} profile`}
            >
              {post.author.avatar ? (
                <img
                  src={post.author.avatar}
                  alt={post.author.displayName}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  className="w-10 h-10 rounded-xl object-cover ml-glass-icon flex-shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-xs font-bold text-[var(--accent-primary)] flex-shrink-0">
                  {post.author.displayName?.[0] || 'U'}
                </div>
              )}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    onOpenCreator?.({
                      id: post.author.id,
                      name: post.author.displayName,
                      username: post.author.username,
                      avatar: post.author.avatar,
                      source: post.source || 'motherland',
                    })
                  }
                  className="font-bold text-sm text-[var(--text-primary)] truncate hover:underline text-left cursor-pointer"
                >
                  {post.author.displayName}
                </button>
                {post.author.isVerified && (
                  <span className="w-3.5 h-3.5 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] flex items-center justify-center text-[8px] font-bold flex-shrink-0">
                    ✓
                  </span>
                )}
                {(!currentUser?.id || currentUser.id !== post.author.id) && (
                  <SupportButton
                    creatorId={post.author.id}
                    source={post.source || 'motherland'}
                    displayName={post.author.displayName}
                    username={post.author.username}
                    avatar={post.author.avatar}
                    size="xs"
                  />
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                <span>@{post.author.username}</span>
                <span>·</span>
                <span>{new Date(post.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                {post.isEdited && <span className="text-[10px] italic text-[var(--text-muted)]">(Edited)</span>}
                <span>·</span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  {post.source === 'youtube' ? (
                    <>
                      <Youtube className="w-3 h-3 text-red-500" /> YouTube
                    </>
                  ) : post.source === 'tiktok' ? (
                    <>
                      <Music2 className="w-3 h-3 text-pink-400" /> TikTok
                    </>
                  ) : post.source === 'instagram' ? (
                    <>
                      <Camera className="w-3 h-3 text-amber-400" /> Instagram
                    </>
                  ) : post.source === 'facebook' ? (
                    <>
                      <Globe className="w-3 h-3 text-blue-400" /> Facebook
                    </>
                  ) : post.source === 'rednote' ? (
                    <>
                      <BookOpen className="w-3 h-3 text-rose-400" /> RedNote
                    </>
                  ) : post.source === 'bilibili' ? (
                    <>
                      <Tv className="w-3 h-3 text-sky-400" /> Bilibili
                    </>
                  ) : post.source === 'douyin' ? (
                    <>
                      <Flame className="w-3 h-3 text-cyan-300" /> Douyin
                    </>
                  ) : (
                    <>
                      <Shield className="w-3 h-3 text-[var(--accent-primary)]" /> MOTHERLAND
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Options Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setMenuOpen((o) => !o);
                setConfirmDeleteOpen(false);
              }}
              className="w-9 h-9 rounded-xl ml-glass-icon text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
              aria-label="Post options"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-10 z-30 w-48 ml-glass-elevated rounded-xl shadow-xl py-1 text-xs text-[var(--text-primary)]">
                <button
                  type="button"
                  onClick={() => {
                    onToggleSave(post.id);
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2"
                >
                  <Bookmark className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  <span>{isSaved ? 'Unsave Post' : 'Save Post'}</span>
                </button>

                {isVideoPost && (
                  <>
                    <VideoVoiceLanguageMenuItem
                      dubKey={dubKey}
                      title={post.content || post.author.displayName}
                      description={post.content}
                      creatorName={post.author.displayName}
                      variant="glass"
                      onAfterSelect={(lang) => {
                        unlockVideoDubbingAudio();
                        if (lang !== 'original') {
                          if (isMuted) {
                            setHomeFeedMuted(false);
                            setIsMuted(false);
                          }
                        } else {
                          if (inlineVideoRef.current) {
                            inlineVideoRef.current.volume = 1;
                            inlineVideoRef.current.muted = isMutedRef.current;
                          }
                          if (inlineYtIframeRef.current && isFeedActiveRef.current) {
                            sendYTCommand(inlineYtIframeRef.current, 'setVolume', [100]);
                            if (!isMutedRef.current) {
                              sendYTCommand(inlineYtIframeRef.current, 'unMute');
                            }
                          }
                        }
                      }}
                      onDone={() => setMenuOpen(false)}
                    />
                    <button
                      type="button"
                      data-testid={`post-offline-save-${post.id}`}
                      onClick={async () => {
                        if (isSavedOffline) {
                          await removeOfflineVideo(post.id);
                        } else {
                          await savePostVideoOffline(post);
                        }
                        setMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2 font-semibold text-[var(--accent-primary)]"
                    >
                      {isSavedOffline ? (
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
                  </>
                )}

                {isAuthor && onEditPost && post.source === 'motherland' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditText(post.content || '');
                      setIsEditing(true);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>Edit Post</span>
                  </button>
                )}

                {!isAuthor && currentUser && onReportPost && (
                  <button
                    type="button"
                    onClick={() => {
                      setReportOpen(true);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2 text-amber-400"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Report Post</span>
                  </button>
                )}

                {!isAuthor && currentUser && onBlockUser && post.source === 'motherland' && (
                  <button
                    type="button"
                    onClick={() => {
                      onBlockUser(post.author.id);
                      setMenuOpen(false);
                    }}
                    className="w-full text-left px-3 py-2.5 hover:bg-[var(--danger-soft)] text-[var(--danger)] flex items-center gap-2"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Block @{post.author.username}</span>
                  </button>
                )}

                {isAuthor && onDeletePost && !confirmDeleteOpen && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="w-full text-left px-3 py-2.5 text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center gap-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Post</span>
                  </button>
                )}
                {isAuthor && onDeletePost && confirmDeleteOpen && (
                  <div className="px-3 py-2 bg-[var(--danger-soft)] space-y-1.5">
                    <p className="text-[11px] font-bold text-[var(--danger)]">Delete permanently?</p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDeletePost(post.id);
                          setMenuOpen(false);
                          setConfirmDeleteOpen(false);
                        }}
                        className="flex-1 py-1 rounded-lg bg-[var(--danger)] text-white font-bold text-[11px]"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(false)}
                        className="flex-1 py-1 rounded-lg bg-[var(--bg-surface)] text-[var(--text-secondary)] font-semibold text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Inline Edit Post Composer */}
        {isEditing ? (
          <div className="px-4 pb-3 space-y-2">
            <textarea
              rows={3}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              className="w-full rounded-xl p-2.5 text-sm bg-[var(--bg-surface-alt)] border border-[var(--accent-primary)] text-[var(--text-primary)] focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEdit || !editText.trim()}
                onClick={async () => {
                  if (!onEditPost) return;
                  setSavingEdit(true);
                  try {
                    await onEditPost(post.id, editText.trim());
                    setIsEditing(false);
                  } finally {
                    setSavingEdit(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        ) : post.content ? (
          <div className="px-4 pb-3">
            <div className="text-[var(--text-primary)] text-sm leading-relaxed">
              {post.mediaType === 'video' || post.content.length > 160 || post.content.includes('\n') ? (
                <CollapsibleDescription
                  text={post.content}
                  minLengthToCollapse={post.mediaType === 'video' ? 70 : 160}
                  renderText={(val) => <FireRichText text={val} emojiSize="sm" />}
                />
              ) : (
                <TranslatableText
                  text={post.content}
                  renderText={(val) => <FireRichText text={val} emojiSize="sm" />}
                />
              )}
            </div>
            {post.hashtags && post.hashtags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {post.hashtags.map((tag, idx) => (
                  <span key={idx} className="text-xs text-[var(--accent-primary)] font-semibold">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {reportOpen && (
          <div className="mx-4 mb-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-2 text-xs">
            <p className="font-bold text-[var(--text-primary)]">Report this post</p>
            <div className="flex flex-wrap gap-1.5">
              {['Spam or misleading', 'Harassment', 'Harmful content', 'Fraud / Scam'].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReportReason(r)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                    reportReason === r
                      ? 'bg-amber-500 text-black border-amber-500'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="px-2.5 py-1 rounded-lg text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!onReportPost) return;
                  await onReportPost(post.id, reportReason);
                  setReportOpen(false);
                  setReportFeedback('Report submitted. Thank you.');
                  setTimeout(() => setReportFeedback(''), 3000);
                }}
                className="px-3 py-1 rounded-lg bg-amber-500 text-black font-bold"
              >
                Submit Report
              </button>
            </div>
          </div>
        )}

        {reportFeedback && (
          <div className="mx-4 mb-2 px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-semibold">
            {reportFeedback}
          </div>
        )}

        {/* Shared Post Card */}
        {post.sharedPost && (
          <div className="mx-3.5 mb-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] overflow-hidden">
            <div className="p-3 flex items-center gap-2.5">
              {post.sharedPost.author.avatar ? (
                <img
                  src={post.sharedPost.author.avatar}
                  alt={post.sharedPost.author.displayName}
                  className="w-8 h-8 rounded-lg object-cover"
                />
              ) : (
                <div className="w-8 h-8 rounded-lg bg-[var(--accent-primary-soft)] flex items-center justify-center text-xs font-bold text-[var(--accent-primary)]">
                  {post.sharedPost.author.displayName?.[0] || 'U'}
                </div>
              )}
              <div>
                <span className="text-xs font-bold text-[var(--text-primary)] block">
                  {post.sharedPost.author.displayName}
                </span>
                <span className="text-[10px] text-[var(--text-secondary)]">
                  @{post.sharedPost.author.username} · {new Date(post.sharedPost.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>
            {post.sharedPost.content && (
              <div className="px-3 pb-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                <CollapsibleDescription
                  text={post.sharedPost.content}
                  minLengthToCollapse={90}
                  renderText={(val) => <FireRichText text={val} emojiSize="xs" />}
                />
              </div>
            )}
            {post.sharedPost.mediaUrl && post.sharedPost.mediaType !== 'video' && (
              <img src={post.sharedPost.mediaUrl} alt="Shared media" className="w-full max-h-72 object-cover" />
            )}
          </div>
        )}

        {/* Media Display: YouTube / Video / Multi-Image Swipe Carousel */}
        {post.source === 'youtube' && post.externalId ? (
          <div
            ref={mediaContainerRef}
            className="relative aspect-video w-full bg-black overflow-hidden group touch-pan-y"
            onClick={() => claimManualFeedPlayback(autoplayCandidateId)}
          >
              {/* Crisp thumbnail poster shown when offscreen, buffering, or paused (keeps screen clean of YT title/avatar overlays) */}
              {(resolvedThumbUrl || post.thumbnailUrl || post.externalId) && (
                <img
                  src={
                    resolvedThumbUrl ||
                    post.thumbnailUrl ||
                    `https://i.ytimg.com/vi/${post.externalId}/hqdefault.jpg`
                  }
                  alt={post.content || 'YouTube Video'}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className={`absolute inset-0 z-[5] w-full h-full object-cover pointer-events-none transition-opacity duration-200 ${
                    isFeedActive && ytEmbedSrc && ytFrameReady && !isYtPaused ? 'opacity-0' : 'opacity-100'
                  }`}
                />
              )}

              {(isFeedActive || isNearViewport) && ytEmbedSrc && (
                <iframe
                  ref={inlineYtIframeRef}
                  src={ytEmbedSrc}
                  loading="eager"
                  onLoad={() => {
                    registerYTListeningHandshake(inlineYtIframeRef.current, 101);
                    if (isFeedActiveRef.current) {
                      sendYTCommand(inlineYtIframeRef.current, 'playVideo');
                      if (silenceOriginalRef.current || getHomeFeedMuted()) {
                        sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
                        sendYTCommand(inlineYtIframeRef.current, 'mute');
                      } else {
                        sendYTCommand(inlineYtIframeRef.current, 'setVolume', [duckVolumeRef.current]);
                        sendYTCommand(inlineYtIframeRef.current, 'unMute');
                      }
                      if (ytRevealTimerRef.current !== null) {
                        window.clearTimeout(ytRevealTimerRef.current);
                      }
                      ytRevealTimerRef.current = window.setTimeout(() => {
                        ytRevealTimerRef.current = null;
                        if (isFeedActiveRef.current) setYtFrameReady(true);
                      }, 2400);
                    } else if (post.externalId) {
                      sendYTCommand(inlineYtIframeRef.current, 'mute');
                      sendYTCommand(inlineYtIframeRef.current, 'cueVideoById', [
                        { videoId: post.externalId, startSeconds: 0 },
                      ]);
                    }
                  }}
                  title={post.content || 'YouTube Video'}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="absolute left-0 -top-[68px] z-[2] w-full h-[calc(100%+136px)] border-0 pointer-events-none"
                />
              )}

              {isFeedActive && ytEmbedSrc ? (
                <>
                  {/* Scroll-friendly tap shield: allows vertical finger scrolling anywhere over the playing video; tap toggles pause/play */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      claimManualFeedPlayback(autoplayCandidateId);
                      const nextPaused = !isYtPaused;
                      ytUserPausedRef.current = nextPaused;
                      setIsYtPaused(nextPaused);
                      if (nextPaused) {
                        sendYTCommand(inlineYtIframeRef.current, 'pauseVideo');
                      } else {
                        sendYTCommand(inlineYtIframeRef.current, 'playVideo');
                        if (silenceOriginalRef.current || getHomeFeedMuted()) {
                          sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
                          sendYTCommand(inlineYtIframeRef.current, 'mute');
                        } else {
                          sendYTCommand(inlineYtIframeRef.current, 'setVolume', [duckVolumeRef.current]);
                          sendYTCommand(inlineYtIframeRef.current, 'unMute');
                        }
                      }
                    }}
                    aria-label={isYtPaused ? 'Resume video' : 'Pause video'}
                    className="absolute inset-0 z-10 touch-pan-y bg-transparent flex items-center justify-center cursor-pointer"
                  >
                    {isYtPaused && (
                      <span className="w-14 h-14 rounded-full ml-glass-icon-dark flex items-center justify-center text-white shadow-xl">
                        <Play className="w-6 h-6 fill-white ml-0.5" />
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      unlockVideoDubbingAudio();
                      const next = !isMuted;
                      setHomeFeedMuted(next);
                      setIsMuted(next);
                      if (next || silenceOriginalRef.current) {
                        sendYTCommand(inlineYtIframeRef.current, 'setVolume', [0]);
                        sendYTCommand(inlineYtIframeRef.current, 'mute');
                      } else {
                        sendYTCommand(inlineYtIframeRef.current, 'setVolume', [duckVolumeRef.current]);
                        sendYTCommand(inlineYtIframeRef.current, 'unMute');
                      }
                    }}
                    className="absolute top-3 right-3 z-20 p-2 rounded-xl ml-glass-icon-dark text-white transition-transform cursor-pointer"
                    aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                    title={isMuted ? 'Unmute' : 'Mute'}
                  >
                    {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <VideoDubbingSubtitleBar
                    text={activeSubtitle}
                    language={voiceLang}
                    className="bottom-2 inset-x-3"
                  />
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    unlockVideoDubbingAudio();
                    setHomeFeedMuted(false);
                    setIsMuted(false);
                    ytUserPausedRef.current = false;
                    claimManualFeedPlayback(autoplayCandidateId);
                  }}
                  aria-label="Play video with sound"
                  className="absolute inset-0 z-10 touch-pan-y flex items-center justify-center bg-black/20 hover:bg-black/30 transition-colors cursor-pointer"
                >
                  <span className="w-14 h-14 rounded-full ml-glass-icon-dark flex items-center justify-center text-white shadow-xl group-hover:scale-105 transition-transform">
                    <Play className="w-6 h-6 fill-white ml-0.5" />
                  </span>
                </button>
              )}
            </div>
        ) : post.mediaType === 'video' && post.mediaUrl ? (
          <div className="w-full bg-black overflow-hidden">
            <div
              ref={mediaContainerRef}
              className={`relative bg-black overflow-hidden touch-pan-y ${
                post.mediaAspectRatio === '9:16'
                  ? 'aspect-[9/16] max-h-[470px] w-full max-w-[340px] mx-auto'
                  : 'aspect-video w-full'
              }`}
            >
              {(resolvedThumbUrl || post.thumbnailUrl) && (
                <img
                  src={resolvedThumbUrl || post.thumbnailUrl}
                  alt={post.content || 'Video thumbnail'}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  className={`absolute inset-0 z-[4] w-full h-full object-contain bg-black pointer-events-none transition-opacity duration-200 ${
                    hasVideoStarted ? 'opacity-0' : 'opacity-100'
                  }`}
                />
              )}
              <video
                ref={inlineVideoRef}
                src={(() => {
                  if (fallbackVideoUrl) {
                    lockedVideoSrcRef.current = fallbackVideoUrl;
                    return fallbackVideoUrl;
                  }
                  if (lockedVideoSrcRef.current) {
                    return lockedVideoSrcRef.current;
                  }
                  if (!(isFeedActive || isNearViewport)) return undefined;
                  const rawSrc = resolvedVideoUrl || post.mediaUrl || '';
                  const nextSrc = unwrapDirectMediaUrl(rawSrc) || rawSrc;
                  if (nextSrc) lockedVideoSrcRef.current = nextSrc;
                  return nextSrc || undefined;
                })()}
                poster={resolvedThumbUrl || post.thumbnailUrl || undefined}
                preload={isFeedActive || isNearViewport ? 'auto' : 'metadata'}
              playsInline
              loop
              muted={isMuted || hardMuteOriginalVideo}
              controls
              onError={() => {
                const activeSrc = fallbackVideoUrl || resolvedVideoUrl || post.mediaUrl || '';
                const unwrapped = unwrapDirectMediaUrl(activeSrc);
                if (unwrapped && unwrapped !== activeSrc && unwrapped !== fallbackVideoUrl) {
                  lockedVideoSrcRef.current = unwrapped;
                  setFallbackVideoUrl(unwrapped);
                  return;
                }
                if (post.mediaUrl && !fallbackVideoUrl) {
                  void resolveOfflineMediaUrl(post.mediaUrl, true)
                    .then((u) => {
                      const resolvedDirect = unwrapDirectMediaUrl(u) || u;
                      if (resolvedDirect && resolvedDirect !== activeSrc) {
                        lockedVideoSrcRef.current = resolvedDirect;
                        setFallbackVideoUrl(resolvedDirect);
                      } else {
                        markInlineVideoInactive(post.id);
                        markBrokenVideo({
                          id: post.id,
                          externalId: post.externalId,
                          mediaUrl: post.mediaUrl,
                          source: post.source,
                          reason: 'post_video_error',
                        });
                      }
                    })
                    .catch(() => {
                      markInlineVideoInactive(post.id);
                      markBrokenVideo({
                        id: post.id,
                        externalId: post.externalId,
                        mediaUrl: post.mediaUrl,
                        source: post.source,
                        reason: 'post_video_error',
                      });
                    });
                } else {
                  markInlineVideoInactive(post.id);
                  markBrokenVideo({
                    id: post.id,
                    externalId: post.externalId,
                    mediaUrl: post.mediaUrl,
                    source: post.source,
                    reason: 'post_video_error',
                  });
                }
              }}
              onLoadedMetadata={() => {}}
              onPlay={() => {
                userPausedRef.current = false;
                programmaticPauseRef.current = false;
                clearVideoStallRecovery(inlineVideoRef.current);
                setHasVideoStarted(true);
                setIsVideoPlaying(true);
                markInlineVideoActive(post.id, post.id);
              }}
              onPlaying={() => {
                userPausedRef.current = false;
                programmaticPauseRef.current = false;
                clearVideoStallRecovery(inlineVideoRef.current);
                setHasVideoStarted(true);
                setIsVideoPlaying(true);
                setIsVideoBuffering(false);
                markInlineVideoActive(post.id, post.id);
              }}
              onWaiting={() => {
                if (commentsLockedRef.current || getCommentsMediaLocked()) return;
                if (isFeedActiveRef.current && !userPausedRef.current) {
                  yieldPrewarmForActivePlayback(2500);
                  setIsVideoBuffering(true);
                  handleVideoStallOrWait(inlineVideoRef.current, {
                    isExpectedPlaying: () => isFeedActiveRef.current && !userPausedRef.current && !commentsLockedRef.current,
                  });
                }
              }}
              onStalled={() => {
                if (commentsLockedRef.current || getCommentsMediaLocked()) return;
                if (isFeedActiveRef.current && !userPausedRef.current) {
                  yieldPrewarmForActivePlayback(2500);
                }
                handleVideoStallOrWait(inlineVideoRef.current, {
                  isExpectedPlaying: () => isFeedActiveRef.current && !userPausedRef.current && !commentsLockedRef.current,
                });
              }}
              onPointerDown={() => {
                lastNativePointerAtRef.current = Date.now();
              }}
              onPause={(e) => {
                if (isVideoRecoveringStall(e.currentTarget)) return;
                clearVideoStallRecovery(inlineVideoRef.current);
                const wasProgrammatic = programmaticPauseRef.current;
                programmaticPauseRef.current = false;
                if (commentsLockedRef.current || getCommentsMediaLocked()) {
                  setIsVideoPlaying(false);
                  setIsVideoBuffering(false);
                  return;
                }
                const recentUserTap = Date.now() - lastNativePointerAtRef.current < 1200;
                if (
                  !wasProgrammatic &&
                  recentUserTap &&
                  isFeedActiveRef.current &&
                  !e.currentTarget.ended &&
                  e.currentTarget.readyState >= 2
                ) {
                  userPausedRef.current = true;
                  setIsVideoPlaying(false);
                  setIsVideoBuffering(false);
                  markInlineVideoInactive(post.id);
                  return;
                }
                if (!wasProgrammatic && isFeedActiveRef.current && !e.currentTarget.ended && !userPausedRef.current) {
                  // Browser/decode glitch paused an active feed video -> keep playing continuously
                  handleVideoStallOrWait(e.currentTarget, {
                    isExpectedPlaying: () => isFeedActiveRef.current && !userPausedRef.current && !commentsLockedRef.current,
                  });
                  return;
                }
                setIsVideoPlaying(false);
                setIsVideoBuffering(false);
                markInlineVideoInactive(post.id);
              }}
              onEnded={() => {
                clearVideoStallRecovery(inlineVideoRef.current);
                setIsVideoPlaying(false);
                markInlineVideoInactive(post.id);
              }}
              onLoadedData={(e) => {
                setHasVideoStarted(true);
                setIsVideoBuffering(false);
                if (e.currentTarget.videoWidth === 0 && e.currentTarget.videoHeight === 0) {
                  markInlineVideoInactive(post.id);
                  markBrokenVideo({
                    id: post.id,
                    externalId: post.externalId,
                    mediaUrl: post.mediaUrl,
                    source: post.source,
                    reason: 'post_audio_only_video',
                  });
                }
              }}
              onCanPlay={() => {
                setIsVideoBuffering(false);
                if (commentsLockedRef.current || getCommentsMediaLocked()) return;
                const vid = inlineVideoRef.current;
                if (vid && isFeedActiveRef.current && !userPausedRef.current && vid.paused) {
                  vid.play().catch((err) => {
                    if (err?.name === 'NotAllowedError' && inlineVideoRef.current && isFeedActiveRef.current) {
                      inlineVideoRef.current.muted = true;
                      setIsMuted(true);
                      inlineVideoRef.current.play().catch(() => {});
                    }
                  });
                }
              }}
              onTimeUpdate={(e) => {
                clearVideoStallRecovery(e.currentTarget);
                if (voiceLangRef.current !== 'original') {
                  const now = performance.now();
                  if (now - lastPlaybackTimeUiAtRef.current >= 250) {
                    lastPlaybackTimeUiAtRef.current = now;
                    setPlaybackTime(e.currentTarget.currentTime);
                  }
                }
              }}
              className="w-full h-full object-contain"
            />
            <VideoBrandOverlay
              compact
              mode="paused"
              visible={hasVideoStarted && userPausedRef.current && !isVideoPlaying && !isVideoBuffering}
              interactive={!isVideoPlaying && !isVideoBuffering}
              onResume={() => {
                userPausedRef.current = false;
                claimManualFeedPlayback(autoplayCandidateId);
                inlineVideoRef.current?.play().catch(() => {});
              }}
            />
            <VideoDubbingSubtitleBar
              text={activeSubtitle}
              language={voiceLang}
              className="bottom-12 inset-x-3"
            />
            <button
              type="button"
              onClick={() => {
                const next = !isMuted;
                setHomeFeedMuted(next);
                setIsMuted(next);
                if (inlineVideoRef.current) {
                  inlineVideoRef.current.muted = next || hardMuteOriginalRef.current;
                  inlineVideoRef.current.volume = hardMuteOriginalRef.current ? 0 : 1;
                }
              }}
              className="absolute top-3 right-3 z-20 p-2 rounded-xl ml-glass-icon-dark text-white cursor-pointer"
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            </div>
          </div>
        ) : postImages.length > 0 ? (
          <div
            className="relative w-full bg-black/90 overflow-hidden select-none"
            data-no-edge-back={postImages.length > 1 ? 'true' : undefined}
            onTouchStart={handleCarouselTouchStart}
            onTouchEnd={(e) => handleCarouselTouchEnd(e, postImages.length)}
          >
            {(resolvedPostImageUrl || postImages[activeImageIndex] || postImages[0]) && (
              <img
                src={resolvedPostImageUrl || postImages[activeImageIndex] || postImages[0]}
                alt="Post attachment"
                referrerPolicy="no-referrer"
                onClick={() => setLightboxIndex(activeImageIndex)}
                className="w-full max-h-[520px] object-cover cursor-zoom-in"
                loading="lazy"
              />
            )}

            {postImages.length > 1 && (
              <>
                <span className="absolute top-3 right-3 px-2 py-0.5 rounded-lg ml-glass-icon-dark text-white text-[11px] font-mono tabular-nums">
                  {activeImageIndex + 1}/{postImages.length}
                </span>
                {activeImageIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveImageIndex((i) => i - 1)}
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full ml-glass-icon-dark text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                {activeImageIndex < postImages.length - 1 && (
                  <button
                    type="button"
                    onClick={() => setActiveImageIndex((i) => i + 1)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full ml-glass-icon-dark text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
                <div className="absolute bottom-2.5 inset-x-0 flex justify-center gap-1.5">
                  {postImages.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveImageIndex(idx)}
                      className={`h-1.5 rounded-full transition-all ${
                        idx === activeImageIndex ? 'w-4 bg-[var(--accent-gold)]' : 'w-1.5 bg-white/50'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* Metrics Summary */}
        <div className="px-4 py-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)] tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            {post.stats.likes > 0 && (
              <img
                src={activeReactionOption.assetUrl}
                alt={activeReactionOption.label}
                className="w-4 h-4 object-contain"
              />
            )}
            <span>{post.stats.likes.toLocaleString()} {post.stats.likes === 1 ? 'Fire Like' : 'Fire Likes'}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="hover:underline"
              onClick={() => {
                const startSec =
                  post.source === 'youtube'
                    ? ytCurrentTimeRef.current
                    : inlineVideoRef.current
                    ? inlineVideoRef.current.currentTime
                    : undefined;
                if (isVideoPost) {
                  wasPlayingBeforeCommentsRef.current =
                    post.source === 'youtube'
                      ? isFeedActiveRef.current && !ytUserPausedRef.current
                      : Boolean(inlineVideoRef.current && !inlineVideoRef.current.paused);
                  setCommentsMediaLock(true, post.id);
                  if (inlineYtIframeRef.current) {
                    sendYTCommand(inlineYtIframeRef.current, 'pauseVideo');
                    sendYTCommand(inlineYtIframeRef.current, 'mute');
                  }
                  if (inlineVideoRef.current) {
                    clearVideoStallRecovery(inlineVideoRef.current);
                    programmaticPauseRef.current = true;
                    inlineVideoRef.current.muted = true;
                    if (!inlineVideoRef.current.paused) inlineVideoRef.current.pause();
                  }
                }
                onOpenComments(post.id, post.source === 'youtube' ? post.externalId : undefined, {
                  source: post.source,
                  externalUrl: post.originalUrl || post.mediaUrl,
                  originalUrl: post.originalUrl,
                  creatorId: post.author?.id,
                  creatorName: post.author?.displayName,
                  creatorUsername: post.author?.username,
                  creatorAvatar: post.author?.avatar,
                  mediaType: post.mediaType,
                  videoUrl: fallbackVideoUrl || resolvedVideoUrl || post.mediaUrl,
                  thumbnailUrl: resolvedThumbUrl || post.thumbnailUrl,
                  startTime: startSec,
                });
              }}
            >
              {post.stats.comments.toLocaleString()} comments
            </button>
            <span>·</span>
            <span>{post.stats.shares.toLocaleString()} shares</span>
          </div>
        </div>

        {/* Action Buttons — Consistent Flame-Inspired Action Boxes */}
        <div className="px-1.5 sm:px-2.5 py-1.5 border-t border-[var(--border-subtle)] grid grid-cols-4 gap-1 sm:gap-1.5 relative">
          {/* Fire Like & 8 Fire Reactions */}
          <div className="relative flex items-center min-w-0">
            <button
              type="button"
              onClick={() => onReact(post.id, isLiked ? currentReaction : 'like')}
              onMouseEnter={() => setShowReactionsPicker(true)}
              onContextMenu={(e) => {
                e.preventDefault();
                setShowReactionsPicker((s) => !s);
              }}
              className={`min-h-[38px] w-full flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs min-w-0 ${
                isLiked ? 'ml-flame-box-active font-bold' : 'ml-flame-box font-semibold'
              }`}
            >
              {isLiked ? (
                <img
                  src={activeReactionOption.assetUrl}
                  alt={activeReactionOption.label}
                  className="w-4 h-4 object-contain shrink-0 drop-shadow-[0_0_6px_rgba(255,140,0,0.65)]"
                />
              ) : (
                <FireLikeIcon size={16} active={false} className="shrink-0" />
              )}
              <span className="truncate">{isLiked ? activeReactionOption.label : 'Like'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowReactionsPicker((s) => !s)}
              aria-label="Choose fire reaction"
              title="Choose Fire Reaction"
              className="min-h-[38px] px-1.5 ml-1 rounded-xl ml-glass-icon text-[var(--text-muted)] hover:text-orange-400 text-[10px] font-bold shrink-0 cursor-pointer"
            >
              ▾
            </button>

            {showReactionsPicker && (
              <div
                onMouseLeave={() => setShowReactionsPicker(false)}
                className="absolute bottom-11 left-0 z-30 flex items-center gap-1 p-1.5 ml-glass-elevated rounded-2xl shadow-xl max-w-[90vw] overflow-x-auto no-scrollbar"
              >
                {FIRE_REACTIONS.map((r) => (
                  <button
                    key={r.type}
                    type="button"
                    title={r.label}
                    onClick={() => {
                      onReact(post.id, r.type);
                      setShowReactionsPicker(false);
                    }}
                    className={`p-1 rounded-xl hover:scale-125 transition-transform flex flex-col items-center shrink-0 ${
                      isLiked && currentReaction === r.type ? 'bg-orange-500/20 ring-1 ring-orange-400/50' : ''
                    }`}
                  >
                    <img src={r.assetUrl} alt={r.label} className="w-7 h-7 object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Comment / Talk */}
          <button
            type="button"
            onClick={() => {
              const startSec =
                post.source === 'youtube'
                  ? ytCurrentTimeRef.current
                  : inlineVideoRef.current
                  ? inlineVideoRef.current.currentTime
                  : undefined;
              if (isVideoPost) {
                wasPlayingBeforeCommentsRef.current =
                  post.source === 'youtube'
                    ? isFeedActiveRef.current && !ytUserPausedRef.current
                    : Boolean(inlineVideoRef.current && !inlineVideoRef.current.paused);
                setCommentsMediaLock(true, post.id);
                if (inlineYtIframeRef.current) {
                  sendYTCommand(inlineYtIframeRef.current, 'pauseVideo');
                  sendYTCommand(inlineYtIframeRef.current, 'mute');
                }
                if (inlineVideoRef.current) {
                  clearVideoStallRecovery(inlineVideoRef.current);
                  programmaticPauseRef.current = true;
                  inlineVideoRef.current.muted = true;
                  if (!inlineVideoRef.current.paused) inlineVideoRef.current.pause();
                }
              }
              onOpenComments(post.id, post.source === 'youtube' ? post.externalId : undefined, {
                source: post.source,
                externalUrl: post.originalUrl || post.mediaUrl,
                originalUrl: post.originalUrl,
                creatorId: post.author?.id,
                creatorName: post.author?.displayName,
                creatorUsername: post.author?.username,
                creatorAvatar: post.author?.avatar,
                mediaType: post.mediaType,
                videoUrl: fallbackVideoUrl || resolvedVideoUrl || post.mediaUrl,
                thumbnailUrl: resolvedThumbUrl || post.thumbnailUrl,
                startTime: startSec,
              });
            }}
            className="ml-flame-box min-h-[38px] w-full flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold min-w-0"
          >
            <TalkIcon size={16} className="shrink-0" />
            <span className="truncate">Comment</span>
          </button>

          {/* Share / Boost */}
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setShareMenuOpen((s) => !s)}
              className={`min-h-[38px] w-full flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold min-w-0 ${
                copiedLink || sharedFeedback ? 'ml-flame-box-active' : 'ml-flame-box'
              }`}
            >
              {copiedLink || sharedFeedback ? (
                <Check className="w-4 h-4 text-orange-400 shrink-0" />
              ) : (
                <BoostIcon size={16} className="shrink-0" />
              )}
              <span className="truncate">{sharedFeedback ? 'Shared' : copiedLink ? 'Copied' : 'Share'}</span>
            </button>

            {shareMenuOpen && (
              <div className="absolute right-0 bottom-11 z-30 w-44 ml-glass-elevated rounded-xl shadow-xl py-1 text-xs text-[var(--text-primary)]">
                {onSharePost && (
                  <button
                    type="button"
                    onClick={handleRepost}
                    className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2 font-semibold"
                  >
                    <Repeat2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>Share to Feed</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full text-left px-3 py-2.5 hover:bg-[var(--bg-surface-alt)] flex items-center gap-2"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </button>
              </div>
            )}
          </div>

          {/* Save / Vault */}
          <button
            type="button"
            onClick={() => onToggleSave(post.id)}
            className={`min-h-[38px] w-full flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold min-w-0 ${
              isSaved ? 'ml-flame-box-active font-bold' : 'ml-flame-box'
            }`}
          >
            <VaultIcon size={16} active={Boolean(isSaved)} className="shrink-0" />
            <span className="truncate">{isSaved ? 'Saved' : 'Save'}</span>
          </button>
        </div>
      </article>

      {/* Full-Screen Multi-Image Lightbox with Swipe Down & Edge Back */}
      {lightboxIndex !== null && postImages.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-[#050A14]/95 flex items-center justify-center p-4"
          onClick={() => setLightboxIndex(null)}
          onTouchStart={(e) => {
            lightboxStartYRef.current = e.touches[0].clientY;
          }}
          onTouchMove={(e) => {
            if (lightboxStartYRef.current === null) return;
            const dy = e.touches[0].clientY - lightboxStartYRef.current;
            if (dy > 0) setLightboxDragY(Math.min(200, dy * 0.7));
          }}
          onTouchEnd={(e) => {
            const dy = lightboxStartYRef.current !== null ? e.changedTouches[0].clientY - lightboxStartYRef.current : 0;
            lightboxStartYRef.current = null;
            setLightboxDragY(0);
            if (dy > 85) setLightboxIndex(null);
          }}
        >
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full ml-glass-icon-dark text-white flex items-center justify-center cursor-pointer"
            aria-label="Close image"
          >
            <X className="w-5 h-5" />
          </button>
          {postImages[lightboxIndex] && (
            <img
              src={postImages[lightboxIndex]}
              alt="Full screen view"
              style={{ transform: lightboxDragY ? `translateY(${lightboxDragY}px)` : undefined }}
              className="max-w-full max-h-[88dvh] object-contain rounded-xl transition-transform"
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      )}
    </>
  );
};
