import React, { useState, useEffect, useRef } from 'react';
import { X, Send, ThumbsUp, MessageSquare, AlertCircle, Loader2, CornerDownRight, Pencil, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { PlatformSource, PostComment, YouTubeCommentThread, UserProfile } from '../types';
import { useBackHandler } from '../hooks/useBackNavigation';
import { FireRichText } from './fire/FireRichText';
import { FireEmojiPicker } from './fire/FireEmojiPicker';
import { FireDraftPreview, FirePickerTrigger } from './fire/FireComposerBar';
import { FireLikeIcon } from './fire/MotherlandIcons';
import { socialCommentsEngine, type ExternalNestedReply } from '../services/comments/socialCommentsEngine';
import { commentAutoReplyEngine, COMMENT_AUTO_REPLY_EVENT } from '../services/comments/commentAutoReplyEngine';
import {
  getInstantCommentsSnapshot,
  setMotherlandCommentsCached,
  setYouTubeCommentsCached,
  setSocialCommentsCached,
  fetchMotherlandCommentsFast,
  fetchYouTubeCommentsFast,
  fetchSocialCommentsFast,
} from '../services/comments/commentCacheEngine';
import {
  buildYouTubeEmbedUrl,
  parseYTInfoMessage,
  registerYTListeningHandshake,
  sendYTCommand,
} from '../utils/youtubePlayerBridge';
import { setCommentsMediaLock } from '../utils/commentsMediaLock';
import { unwrapDirectMediaUrl } from '../services/standaloneSocialFeedService';
import { queueTranslation, useTranslationPrefs } from '../services/translationService';
import { useKeyboardViewportInset } from '../hooks/useKeyboardViewportInset';

const SilentCommentText: React.FC<{
  text: string;
  renderText?: (value: string) => React.ReactNode;
}> = ({ text, renderText }) => {
  const prefs = useTranslationPrefs();
  const targetLang = prefs.targetLang || 'bn';
  const [translated, setTranslated] = useState<string | null>(null);

  useEffect(() => {
    setTranslated(null);
    if (!text || !text.trim()) return;
    const controller = new AbortController();
    queueTranslation(text, targetLang, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.unchanged && res.translatedText && res.translatedText !== text) {
        setTranslated(res.translatedText);
      }
    });
    return () => controller.abort();
  }, [text, targetLang]);

  const value = translated ?? text;
  return <>{renderText ? renderText(value) : value}</>;
};

interface SocialNativeCommentItem {
  id: string;
  authorName: string;
  authorUsername?: string;
  authorAvatar?: string;
  text: string;
  likesCount: number;
  createdAt: string;
  replyCount?: number;
  source?: string;
  replies?: SocialNativeCommentItem[];
}

function formatSafeCommentDate(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isNaN(ts)) {
    return new Date(ts).toLocaleDateString();
  }
  return raw;
}

function sanitizeDisplayHtmlToText(rawHtml?: string): string {
  const s = String(rawHtml || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

interface CommentsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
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
  currentUser: UserProfile | null;
  onOpenAuth?: () => void;
  onOpenCreator?: (creator: {
    id: string;
    name: string;
    username?: string;
    avatar?: string;
    source?: PlatformSource;
  }) => void;
}

function isLikelyDirectVideoStream(url?: string): boolean {
  if (!url) return false;
  return (
    /\.(mp4|m3u8|webm|mov|m4v)(\?|$)/i.test(url) ||
    /\/api\/.*?(proxy|stream|video|media)/i.test(url) ||
    /^blob:/i.test(url)
  );
}

export const CommentsDrawer: React.FC<CommentsDrawerProps> = ({
  isOpen,
  onClose,
  postId,
  youtubeVideoId,
  source,
  externalUrl,
  originalUrl,
  title,
  creatorId,
  creatorName,
  creatorUsername,
  creatorAvatar,
  mediaType,
  videoUrl,
  thumbnailUrl,
  startTime,
  hasLiveTopStage = false,
  currentUser,
  onOpenAuth,
  onOpenCreator,
}) => {
  const [motherlandComments, setMotherlandComments] = useState<PostComment[]>([]);
  const [youtubeComments, setYoutubeComments] = useState<YouTubeCommentThread[]>([]);
  const [socialComments, setSocialComments] = useState<SocialNativeCommentItem[]>([]);
  const [socialNextCursor, setSocialNextCursor] = useState<string | null>(null);
  const [socialHasMore, setSocialHasMore] = useState(false);
  const [socialTotal, setSocialTotal] = useState<number>(0);
  const [isLoadingSocial, setIsLoadingSocial] = useState(false);
  const [isLoadingMoreSocial, setIsLoadingMoreSocial] = useState(false);
  const [commentsDisabled, setCommentsDisabled] = useState(false);
  const [disabledMessage, setDisabledMessage] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [inputComment, setInputComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<PostComment | null>(null);
  const [replyingToExternal, setReplyingToExternal] = useState<{
    parentId: string;
    rootId: string;
    authorName: string;
  } | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingExternalMeta, setEditingExternalMeta] = useState<{ parentId: string; replyId: string } | null>(null);
  const [editingText, setEditingText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [extStateTick, setExtStateTick] = useState(0);
  const [dragY, setDragY] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [firePickerOpen, setFirePickerOpen] = useState(false);
  const [embeddedVideoError, setEmbeddedVideoError] = useState(false);
  const dragXRef = useRef(0);
  const dragYRef = useRef(0);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const embeddedVideoRef = useRef<HTMLVideoElement | null>(null);
  const embeddedYtIframeRef = useRef<HTMLIFrameElement | null>(null);
  const embeddedCurrentTimeRef = useRef<number>(0);
  const appliedStartSeekRef = useRef<boolean>(false);
  const touchSessionRef = useRef<{
    x: number;
    y: number;
    time: number;
    fromHeader: boolean;
    axis: 'x' | 'y' | 'scroll' | null;
  } | null>(null);

  const { bottomInsetPx, isAnyKeyboardOpen } = useKeyboardViewportInset(isOpen);

  const isYouTube = Boolean(youtubeVideoId);
  const canonicalId = youtubeVideoId ? `yt_${youtubeVideoId}` : (postId || '');
  const isExternalSocialVideo =
    !isYouTube &&
    (Boolean(externalUrl) ||
      Boolean(originalUrl) ||
      /^(tk|ig|fb|bili|rn|dy)_/i.test(canonicalId) ||
      Boolean(source && source !== 'motherland'));

  const resolvedEmbeddedVideoSrc = (() => {
    const raw = videoUrl || (isLikelyDirectVideoStream(externalUrl) ? externalUrl : '') || '';
    return unwrapDirectMediaUrl(raw) || raw;
  })();
  const hasEmbeddedTopVideo =
    !hasLiveTopStage &&
    Boolean(
      (isYouTube && youtubeVideoId) ||
        (resolvedEmbeddedVideoSrc && (mediaType === 'video' || isLikelyDirectVideoStream(resolvedEmbeddedVideoSrc)))
    );

  useBackHandler('comments-drawer', isOpen, onClose, 90);

  useEffect(() => {
    if (!isOpen || !hasEmbeddedTopVideo) return;
    const onMessage = (event: MessageEvent) => {
      const parsed = parseYTInfoMessage(event, embeddedYtIframeRef.current);
      if (parsed && typeof parsed.currentTime === 'number' && Number.isFinite(parsed.currentTime)) {
        embeddedCurrentTimeRef.current = parsed.currentTime;
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      const finalTime = embeddedVideoRef.current
        ? embeddedVideoRef.current.currentTime
        : embeddedCurrentTimeRef.current;
      setCommentsMediaLock(false, postId || canonicalId, finalTime);
    };
  }, [isOpen, hasEmbeddedTopVideo, postId, canonicalId]);

  useEffect(() => {
    const onAutoReplyAdded = (evt: Event) => {
      const detail = (evt as CustomEvent<{ postId?: string }>).detail;
      if (!detail?.postId || detail.postId === canonicalId) {
        setExtStateTick((t) => t + 1);
      }
    };
    window.addEventListener(COMMENT_AUTO_REPLY_EVENT, onAutoReplyAdded);
    return () => {
      window.removeEventListener(COMMENT_AUTO_REPLY_EVENT, onAutoReplyAdded);
    };
  }, [canonicalId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setNoticeMsg('');
    setDisabledMessage('');
    setReplyingTo(null);
    setReplyingToExternal(null);
    setEditingCommentId(null);
    setEditingExternalMeta(null);
    setEmbeddedVideoError(false);
    embeddedCurrentTimeRef.current = typeof startTime === 'number' && Number.isFinite(startTime) ? startTime : 0;
    appliedStartSeekRef.current = false;
    setDragY(0);
    setDragX(0);
    setIsDragging(false);
    dragXRef.current = 0;
    dragYRef.current = 0;
    touchSessionRef.current = null;

    // Lock and pause ALL background inline feed videos & YouTube iframes when an embedded top video stage takes over
    if (hasEmbeddedTopVideo && typeof document !== 'undefined') {
      setCommentsMediaLock(true, postId || canonicalId);
      document.querySelectorAll('video').forEach((vid) => {
        if (vid !== embeddedVideoRef.current) {
          try {
            vid.muted = true;
            if (!vid.paused) vid.pause();
          } catch {
            // ignore
          }
        }
      });
      document.querySelectorAll('iframe').forEach((frame) => {
        if (frame !== embeddedYtIframeRef.current && (frame.src.includes('youtube.com') || frame.src.includes('youtube-nocookie.com'))) {
          sendYTCommand(frame, 'pauseVideo');
          sendYTCommand(frame, 'mute');
        }
      });
    }

    // 1) Synchronous 0ms cache hydration so previously opened or prefetched comments render instantly
    const snapshot = getInstantCommentsSnapshot({
      canonicalId,
      isYouTube,
      youtubeVideoId,
      isExternalSocialVideo,
      source,
    });

    if (canonicalId) {
      if (snapshot.motherland) {
        setMotherlandComments(snapshot.motherland.comments);
        setIsLoading(false);
      } else {
        setMotherlandComments([]);
      }
      void loadMotherlandComments(canonicalId, Boolean(snapshot.motherland), () => active);
    } else {
      setMotherlandComments([]);
    }

    if (isYouTube && youtubeVideoId) {
      setSocialComments([]);
      setSocialNextCursor(null);
      setSocialHasMore(false);
      setSocialTotal(0);
      setIsLoadingSocial(false);

      if (snapshot.youtube) {
        setCommentsDisabled(snapshot.youtube.commentsDisabled);
        setDisabledMessage(snapshot.youtube.message || '');
        setYoutubeComments(snapshot.youtube.items);
        setNextPageToken(snapshot.youtube.nextPageToken);
        setIsLoading(false);
      } else {
        setCommentsDisabled(false);
        setYoutubeComments([]);
        setNextPageToken(null);
      }
      void loadYouTubeComments(youtubeVideoId, '', Boolean(snapshot.youtube), () => active);
    } else if (isExternalSocialVideo) {
      setCommentsDisabled(false);
      setYoutubeComments([]);
      setNextPageToken(null);

      if (snapshot.social) {
        setSocialComments(snapshot.social.items);
        setSocialNextCursor(snapshot.social.nextCursor);
        setSocialHasMore(snapshot.social.hasMore);
        setSocialTotal(snapshot.social.total);
        setIsLoadingSocial(false);
      } else {
        setSocialComments([]);
        setSocialNextCursor(null);
        setSocialHasMore(false);
        setSocialTotal(0);
        setIsLoadingSocial(true);
      }

      fetchSocialCommentsFast({
        postId: canonicalId,
        source: source || undefined,
        videoUrl: externalUrl || undefined,
        originalUrl: originalUrl || externalUrl || undefined,
        count: 35,
      })
        .then((res) => {
          if (!active) return;
          setSocialComments(res.items);
          setSocialNextCursor(res.nextCursor);
          setSocialHasMore(res.hasMore);
          setSocialTotal(res.total);
        })
        .catch(() => {
          if (active && !snapshot.social) setSocialComments([]);
        })
        .finally(() => {
          if (active) setIsLoadingSocial(false);
        });
    } else {
      setCommentsDisabled(false);
      setYoutubeComments([]);
      setSocialComments([]);
      setSocialNextCursor(null);
      setSocialHasMore(false);
      setSocialTotal(0);
      setNextPageToken(null);
      setIsLoadingSocial(false);
    }

    return () => {
      active = false;
    };
  }, [isOpen, canonicalId, isYouTube, youtubeVideoId, isExternalSocialVideo, source, externalUrl, originalUrl]);

  const loadMotherlandComments = async (id: string, silent = false, isActive: () => boolean = () => true) => {
    if (!id) return;
    if (!silent) setIsLoading(true);
    try {
      const list = await fetchMotherlandCommentsFast(id);
      if (!isActive()) return;
      setMotherlandComments(list);
    } catch (err: any) {
      if (!isActive()) return;
      if (!silent) setMotherlandComments([]);
      if (err?.status === 403) {
        setNoticeMsg('এই পোস্টের মন্তব্য দেখার অনুমতি নেই।');
      }
    } finally {
      if (isActive() && !silent) setIsLoading(false);
    }
  };

  const loadYouTubeComments = async (
    videoId: string,
    pageToken = '',
    silent = false,
    isActive: () => boolean = () => true
  ) => {
    if (!silent) setIsLoading(true);
    try {
      const res = await fetchYouTubeCommentsFast(videoId, pageToken);
      if (!isActive()) return;
      if (res.commentsDisabled) {
        setCommentsDisabled(true);
        setDisabledMessage(res.message || 'Comments are turned off on the original app.');
        setYoutubeComments([]);
        setNextPageToken(null);
      } else {
        setCommentsDisabled(false);
        if (pageToken) {
          setYoutubeComments((prev) => {
            const next = [...prev, ...(res.items || [])];
            setYouTubeCommentsCached(videoId, {
              commentsDisabled: false,
              items: next,
              nextPageToken: res.nextPageToken || null,
            });
            return next;
          });
        } else {
          setYoutubeComments(res.items || []);
        }
        setNextPageToken(res.nextPageToken || null);
      }
    } catch (err: any) {
      console.error('Failed to load YouTube comments:', err);
    } finally {
      if (isActive() && !silent) setIsLoading(false);
    }
  };

  const handleLoadMoreSocialComments = async () => {
    if (!isExternalSocialVideo || !socialNextCursor || isLoadingMoreSocial) return;
    setIsLoadingMoreSocial(true);
    try {
      const res = await api.getSocialComments({
        postId: canonicalId,
        source: source || undefined,
        videoUrl: externalUrl || undefined,
        originalUrl: originalUrl || externalUrl || undefined,
        cursor: socialNextCursor,
        count: 35,
      });
      const incoming = Array.isArray(res.items) ? res.items : [];
      const nextCursor = res.nextCursor || null;
      const nextHasMore = Boolean(res.hasMore && res.nextCursor);
      const nextTotal = typeof res.total === 'number' && res.total > 0 ? res.total : socialTotal;
      setSocialComments((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const merged = [...prev];
        for (const item of incoming) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        setSocialCommentsCached(canonicalId, source, {
          items: merged,
          nextCursor,
          hasMore: nextHasMore,
          total: nextTotal || merged.length,
        });
        return merged;
      });
      setSocialNextCursor(nextCursor);
      setSocialHasMore(nextHasMore);
      if (typeof res.total === 'number' && res.total > 0) {
        setSocialTotal(res.total);
      }
    } catch {
      setSocialHasMore(false);
    } finally {
      setIsLoadingMoreSocial(false);
    }
  };

  const scheduleUnseenCreatorAutoReply = (opts: {
    rootCommentId: string;
    commentText: string;
    history?: Array<{ author: string; text: string }>;
  }) => {
    if (!canonicalId || !currentUser) return;
    const creatorManuallyReplied = motherlandComments.some(
      (c) =>
        (c.id === opts.rootCommentId || c.parentId === opts.rootCommentId) &&
        Boolean(creatorId && c.userId === creatorId)
    );

    commentAutoReplyEngine.scheduleBackgroundCreatorAutoReply({
      postId: canonicalId,
      rootCommentId: opts.rootCommentId,
      commentText: opts.commentText,
      postTitle: title,
      source: source || 'motherland',
      currentUserId: currentUser.id,
      currentUsername: currentUser.username,
      creatorId,
      creatorName,
      creatorUsername,
      creatorAvatar,
      creatorHasManuallyReplied: creatorManuallyReplied,
      conversationHistory: opts.history,
    });
  };

  const handleSendComment = async () => {
    const cleanText = inputComment.trim();
    if (!cleanText || !canonicalId) return;
    if (!currentUser) {
      onClose();
      onOpenAuth?.();
      return;
    }
    setNoticeMsg('');
    setIsSubmitting(true);

    try {
      // 1) Replying directly to a YouTube or Social Platform comment (persisted locally/serverless)
      if (replyingToExternal) {
        const targetParent = replyingToExternal;
        const isCreatorCurrent = Boolean(
          (creatorId && currentUser.id === creatorId) ||
            (creatorUsername && currentUser.username?.toLowerCase() === creatorUsername.toLowerCase())
        );
        if (isCreatorCurrent) {
          socialCommentsEngine.markCreatorSeenThread(canonicalId, targetParent.rootId);
        }

        const existingThread = socialCommentsEngine.getRepliesForParent(canonicalId, targetParent.rootId);
        socialCommentsEngine.addExternalReply({
          postId: canonicalId,
          parentId: targetParent.rootId,
          authorId: currentUser.id,
          authorName: currentUser.displayName,
          authorUsername: currentUser.username,
          authorAvatar: currentUser.avatar,
          text: cleanText,
        });
        setExtStateTick((t) => t + 1);
        setInputComment('');
        setReplyingToExternal(null);

        if (!isCreatorCurrent) {
          scheduleUnseenCreatorAutoReply({
            rootCommentId: targetParent.rootId,
            commentText: cleanText,
            history: existingThread.slice(-3).map((r) => ({ author: r.authorName, text: r.text })),
          });
        }
        return;
      }

      // 2) Top-level YouTube live comment (via OAuth if connected)
      if (isYouTube && youtubeVideoId && !commentsDisabled && !replyingTo) {
        try {
          const ytRes = await api.postYouTubeComment(youtubeVideoId, cleanText);
          if (ytRes.success && ytRes.comment) {
            setYoutubeComments((prev) => {
              const next = [ytRes.comment, ...prev];
              setYouTubeCommentsCached(youtubeVideoId, {
                commentsDisabled: false,
                items: next,
                nextPageToken,
              });
              return next;
            });
            setInputComment('');
            scheduleUnseenCreatorAutoReply({
              rootCommentId: ytRes.comment.id,
              commentText: cleanText,
            });
            return;
          }
        } catch {
          // Automatically fall back to MOTHERLAND-only comment thread
        }
      }

      // 3) MOTHERLAND post comment / nested reply (server + serverless fallback)
      const parentId = replyingTo?.id;
      const rootId = replyingTo?.parentId || replyingTo?.id;
      const isCreatorCurrent = Boolean(
        (creatorId && currentUser.id === creatorId) ||
          (creatorUsername && currentUser.username?.toLowerCase() === creatorUsername.toLowerCase())
      );
      if (isCreatorCurrent && rootId) {
        socialCommentsEngine.markCreatorSeenThread(canonicalId, rootId);
      }

      const res = await api.addPostComment(canonicalId, cleanText, parentId, {
        title,
      });
      if (res.comment) {
        setMotherlandComments((prev) => {
          const next = [...prev, res.comment];
          setMotherlandCommentsCached(canonicalId, next);
          return next;
        });
        setInputComment('');
        setReplyingTo(null);
        if (isYouTube || !canonicalId.startsWith('post_')) {
          setNoticeMsg('Comment saved on MOTHERLAND.');
        }

        const effectiveRootId = rootId || res.comment.id;
        if (!isCreatorCurrent) {
          const threadHistory = motherlandComments
            .filter((c) => c.id === effectiveRootId || c.parentId === effectiveRootId)
            .slice(-3)
            .map((c) => ({ author: c.userDisplayName, text: c.text }));
          scheduleUnseenCreatorAutoReply({
            rootCommentId: effectiveRootId,
            commentText: cleanText,
            history: threadHistory,
          });
        }
      }
    } catch (err: any) {
      setNoticeMsg(err?.message || 'Failed to post comment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLikeComment = async (commentId: string) => {
    if (!canonicalId) return;
    if (!currentUser) {
      onClose();
      onOpenAuth?.();
      return;
    }
    try {
      const res = await api.togglePostCommentLike(canonicalId, commentId);
      setMotherlandComments((prev) => {
        const next = prev.map((c) =>
          c.id === commentId ? { ...c, likesCount: res.likesCount, isLiked: res.isLiked } : c
        );
        setMotherlandCommentsCached(canonicalId, next);
        return next;
      });
    } catch {
      // ignore
    }
  };

  const handleLikeExternalComment = (commentId: string, baseLikes: number) => {
    socialCommentsEngine.toggleExternalCommentLike(commentId, baseLikes, currentUser?.id);
    setExtStateTick((t) => t + 1);
  };

  const handleLikeExternalReply = (parentId: string, replyId: string) => {
    if (!canonicalId) return;
    socialCommentsEngine.toggleExternalReplyLike(canonicalId, parentId, replyId);
    setExtStateTick((t) => t + 1);
  };

  const handleSaveEditComment = async (commentId: string) => {
    if (!canonicalId || !editingText.trim()) return;
    if (editingExternalMeta) {
      socialCommentsEngine.editExternalReply(
        canonicalId,
        editingExternalMeta.parentId,
        editingExternalMeta.replyId,
        editingText.trim()
      );
      setEditingExternalMeta(null);
      setEditingCommentId(null);
      setEditingText('');
      setExtStateTick((t) => t + 1);
      return;
    }
    try {
      const res = await api.editPostComment(canonicalId, commentId, editingText.trim());
      if (res.comment) {
        setMotherlandComments((prev) => {
          const next = prev.map((c) => (c.id === commentId ? res.comment : c));
          setMotherlandCommentsCached(canonicalId, next);
          return next;
        });
      }
      setEditingCommentId(null);
      setEditingText('');
    } catch {
      // ignore
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!canonicalId) return;
    try {
      await api.deletePostComment(canonicalId, commentId);
      setMotherlandComments((prev) => {
        const next = prev.filter((c) => c.id !== commentId && c.parentId !== commentId);
        setMotherlandCommentsCached(canonicalId, next);
        return next;
      });
    } catch {
      // ignore
    }
  };

  const handleDeleteExternalReply = (parentId: string, replyId: string) => {
    if (!canonicalId) return;
    socialCommentsEngine.deleteExternalReply(canonicalId, parentId, replyId);
    setExtStateTick((t) => t + 1);
  };

  const renderLocalExtReplies = (rootId: string) => {
    if (!canonicalId) return null;
    // Reference extStateTick so React re-renders cleanly on mutation
    void extStateTick;
    const localReplies = socialCommentsEngine.getRepliesForParent(canonicalId, rootId);
    if (localReplies.length === 0) return null;

    return (
      <div className="mt-2.5 pl-3 border-l border-[var(--border-subtle)] space-y-2.5">
        {localReplies.map((r: ExternalNestedReply) => {
          const isMine = Boolean(currentUser && (currentUser.id === r.authorId || currentUser.role === 'owner'));
          return (
            <div key={r.id} className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenCreator?.({
                    id: r.authorId,
                    name: r.authorName,
                    username: r.authorUsername,
                    avatar: r.authorAvatar,
                    source: r.isAutoCreatorReply ? (source || 'motherland') : 'motherland',
                  })
                }
                className="shrink-0 cursor-pointer"
              >
                {r.authorAvatar ? (
                  <img
                    src={r.authorAvatar}
                    alt={r.authorName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-[var(--border-subtle)]"
                  />
                ) : (
                  <div className="w-6 h-6 rounded-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center justify-center text-[10px] font-bold text-[var(--text-primary)]">
                    {(r.authorName || 'C').slice(0, 1).toUpperCase()}
                  </div>
                )}
              </button>
              <div className="flex-1 min-w-0">
                <div className="bg-[var(--bg-surface-alt)] px-2.5 py-2 rounded-2xl border border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-bold text-[var(--text-primary)] truncate">
                        {r.authorName}
                      </span>
                      {r.isAutoCreatorReply && (
                        <span className="px-1.5 py-0.5 rounded-md bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] text-[9px] font-bold shrink-0">
                          Creator
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                      {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      {r.isEdited ? ' · edited' : ''}
                    </span>
                  </div>
                  {editingCommentId === r.id ? (
                    <div className="mt-1.5 space-y-1.5">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent-primary)] text-xs text-[var(--text-primary)]"
                      />
                      <div className="flex justify-end gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCommentId(null);
                            setEditingExternalMeta(null);
                          }}
                          className="text-[var(--text-secondary)]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEditComment(r.id)}
                          className="font-bold text-[var(--accent-primary)]"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed break-words">
                      <SilentCommentText
                        text={r.text}
                        renderText={(val) => <FireRichText text={val} emojiSize="sm" />}
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3 mt-1 px-1 text-[10px] text-[var(--text-muted)]">
                  <button
                    type="button"
                    onClick={() => handleLikeExternalReply(rootId, r.id)}
                    className={`inline-flex items-center gap-1 cursor-pointer ${
                      r.isLiked ? 'text-orange-400 font-bold' : 'hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FireLikeIcon size={12} active={Boolean(r.isLiked)} />
                    <span>{r.likesCount > 0 ? r.likesCount : 'Like'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyingTo(null);
                      setReplyingToExternal({ parentId: r.id, rootId, authorName: r.authorName });
                    }}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <CornerDownRight className="w-2.5 h-2.5" /> Reply
                  </button>
                  {isMine && !r.isAutoCreatorReply && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCommentId(r.id);
                          setEditingExternalMeta({ parentId: rootId, replyId: r.id });
                          setEditingText(r.text);
                        }}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Pencil className="w-2.5 h-2.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteExternalReply(rootId, r.id)}
                        className="inline-flex items-center gap-1 text-[var(--danger)] hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-2.5 h-2.5" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const startDrawerTouch = (e: React.TouchEvent, fromHeader: boolean) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (!fromHeader && target?.closest('input, textarea, select')) {
      return;
    }
    const t = e.touches[0];
    touchSessionRef.current = {
      x: t.clientX,
      y: t.clientY,
      time: Date.now(),
      fromHeader,
      axis: null,
    };
    dragXRef.current = 0;
    dragYRef.current = 0;
  };

  const moveDrawerTouch = (e: React.TouchEvent) => {
    const session = touchSessionRef.current;
    if (!session || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - session.x;
    const dy = t.clientY - session.y;

    if (session.axis === null) {
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (absX < 10 && absY < 10) return;

      if (absX > absY * 1.15) {
        session.axis = 'x';
        setIsDragging(true);
      } else if (
        dy > 10 &&
        (session.fromHeader || (listScrollRef.current ? listScrollRef.current.scrollTop <= 1 : false))
      ) {
        session.axis = 'y';
        setIsDragging(true);
      } else {
        session.axis = 'scroll';
        return;
      }
    }

    if (session.axis === 'x') {
      dragXRef.current = dx;
      setDragX(dx);
    } else if (session.axis === 'y') {
      const clampedY = Math.max(0, dy);
      dragYRef.current = clampedY;
      setDragY(clampedY);
    }
  };

  const endDrawerTouch = () => {
    const session = touchSessionRef.current;
    touchSessionRef.current = null;
    if (!session) return;

    const elapsed = Date.now() - session.time;
    const latestX = dragXRef.current;
    const latestY = dragYRef.current;

    const shouldCloseBySideSwipe =
      session.axis === 'x' &&
      (Math.abs(latestX) >= 64 || (Math.abs(latestX) >= 32 && elapsed <= 260));
    const shouldCloseByPullDown =
      session.axis === 'y' && (latestY >= 80 || (latestY >= 42 && elapsed <= 260));

    setIsDragging(false);
    dragXRef.current = 0;
    dragYRef.current = 0;
    setDragX(0);
    setDragY(0);

    if (shouldCloseBySideSwipe || shouldCloseByPullDown) {
      onClose();
    }
  };

  if (!isOpen) return null;

  const isExternalNonPost = isYouTube || (Boolean(canonicalId) && !canonicalId.startsWith('post_'));

  const renderMotherlandCommentsList = () => {
    if (motherlandComments.length === 0) {
      if ((isYouTube && !commentsDisabled) || socialComments.length > 0) return null;
      return (
        <div className="py-8 text-center text-xs text-[var(--text-secondary)]">
          Be the first on MOTHERLAND to share your thoughts!
        </div>
      );
    }

    return motherlandComments
      .filter((c) => !c.parentId)
      .map((cmt) => {
        const replies = motherlandComments.filter((r) => r.parentId === cmt.id);
        const renderCommentCard = (item: PostComment, isReply = false) => {
          const isMine = currentUser?.id === item.userId || currentUser?.role === 'owner';
          return (
            <div key={item.id} className={`flex gap-2.5 ${isReply ? 'mt-2.5 pl-3 border-l border-[var(--border-subtle)]' : ''}`}>
              <button
                type="button"
                onClick={() =>
                  onOpenCreator?.({
                    id: item.userId,
                    name: item.userDisplayName,
                    username: item.userUsername,
                    avatar: item.userAvatar,
                    source: 'motherland',
                  })
                }
                className="shrink-0 cursor-pointer"
              >
                {item.userAvatar ? (
                  <img
                    src={item.userAvatar}
                    alt={item.userDisplayName}
                    className={`${isReply ? 'w-6 h-6' : 'w-8 h-8'} rounded-xl object-cover border border-[var(--border-subtle)]`}
                  />
                ) : (
                  <div className={`${isReply ? 'w-6 h-6 text-[10px]' : 'w-8 h-8 text-xs'} rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center justify-center font-bold text-[var(--text-primary)]`}>
                    {(item.userDisplayName || 'M').slice(0, 1).toUpperCase()}
                  </div>
                )}
              </button>
              <div className="flex-1 min-w-0">
                <div className="bg-[var(--bg-surface-alt)] p-2.5 rounded-2xl border border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreator?.({
                          id: item.userId,
                          name: item.userDisplayName,
                          username: item.userUsername,
                          avatar: item.userAvatar,
                          source: 'motherland',
                        })
                      }
                      className="text-xs font-bold text-[var(--text-primary)] hover:underline cursor-pointer truncate"
                    >
                      {item.userDisplayName}
                    </button>
                    <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                      {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      {item.isEdited ? ' · edited' : ''}
                    </span>
                  </div>

                  {editingCommentId === item.id ? (
                    <div className="mt-1.5 space-y-1.5">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent-primary)] text-xs text-[var(--text-primary)]"
                      />
                      <div className="flex justify-end gap-1.5 text-[11px]">
                        <button type="button" onClick={() => setEditingCommentId(null)} className="text-[var(--text-secondary)]">
                          Cancel
                        </button>
                        <button type="button" onClick={() => handleSaveEditComment(item.id)} className="font-bold text-[var(--accent-primary)]">
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      <SilentCommentText
                        text={item.text}
                        renderText={(val) => <FireRichText text={val} emojiSize="sm" />}
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3 mt-1 px-1 text-[11px] text-[var(--text-muted)]">
                  <button
                    type="button"
                    onClick={() => handleLikeComment(item.id)}
                    className={`inline-flex items-center gap-1 cursor-pointer ${
                      item.isLiked ? 'text-orange-400 font-bold' : 'hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <FireLikeIcon size={13} active={Boolean(item.isLiked)} />
                    <span>{item.likesCount > 0 ? item.likesCount : 'Like'}</span>
                  </button>
                  {currentUser && !isReply && (
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingToExternal(null);
                        setReplyingTo(item);
                      }}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <CornerDownRight className="w-3 h-3" /> Reply
                    </button>
                  )}
                  {isMine && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingExternalMeta(null);
                          setEditingCommentId(item.id);
                          setEditingText(item.text);
                        }}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteComment(item.id)}
                        className="inline-flex items-center gap-1 text-[var(--danger)] hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        };

        return (
          <div key={cmt.id}>
            {renderCommentCard(cmt, false)}
            {replies.map((r) => renderCommentCard(r, true))}
            {renderLocalExtReplies(cmt.id)}
          </div>
        );
      });
  };

  const renderSocialNativeComment = (sc: SocialNativeCommentItem, depth = 0, rootParentId?: string) => {
    void extStateTick;
    const isLiked = socialCommentsEngine.isCommentLiked(sc.id, currentUser?.id);
    const displayLikes = socialCommentsEngine.getDisplayLikeCount(sc.id, sc.likesCount || 0);
    const effectiveRootId = rootParentId || sc.id;
    const nativeReplies = Array.isArray(sc.replies) ? sc.replies : [];

    return (
      <div key={sc.id} className={`flex gap-2.5 ${depth > 0 ? 'mt-2.5 pl-3 border-l border-[var(--border-subtle)]' : ''}`}>
        <button
          type="button"
          onClick={() => {
            if (sc.authorUsername && sc.source) {
              onOpenCreator?.({
                id: sc.authorUsername,
                name: sc.authorName,
                username: sc.authorUsername,
                avatar: sc.authorAvatar,
                source: sc.source as PlatformSource,
              });
            }
          }}
          className="shrink-0 cursor-pointer"
        >
          {sc.authorAvatar ? (
            <img
              src={sc.authorAvatar}
              alt={sc.authorName}
              referrerPolicy="no-referrer"
              className={`${depth > 0 ? 'w-6 h-6' : 'w-8 h-8'} rounded-full object-cover flex-shrink-0 border border-[var(--border-subtle)]`}
            />
          ) : (
            <div className={`${depth > 0 ? 'w-6 h-6 text-[10px]' : 'w-8 h-8 text-xs'} rounded-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center justify-center font-bold text-[var(--text-primary)] flex-shrink-0`}>
              {(sc.authorName || 'U').slice(0, 1).toUpperCase()}
            </div>
          )}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[var(--text-primary)] truncate">
              {sc.authorName}
            </span>
            {sc.createdAt && (
              <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                {formatSafeCommentDate(sc.createdAt)}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed break-words whitespace-pre-wrap">
            <SilentCommentText text={sc.text} />
          </p>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
            <button
              type="button"
              onClick={() => handleLikeExternalComment(sc.id, sc.likesCount || 0)}
              className={`inline-flex items-center gap-1 cursor-pointer ${
                isLiked ? 'text-orange-400 font-bold' : 'hover:text-[var(--text-primary)]'
              }`}
            >
              <FireLikeIcon size={13} active={isLiked} />
              <span>{displayLikes > 0 ? displayLikes.toLocaleString() : 'Like'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setReplyingTo(null);
                setReplyingToExternal({
                  parentId: sc.id,
                  rootId: effectiveRootId,
                  authorName: sc.authorName,
                });
              }}
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
            >
              <CornerDownRight className="w-3 h-3" /> Reply
            </button>
            {Number(sc.replyCount || 0) > 0 && depth === 0 && (
              <span className="text-[var(--accent-primary)] font-medium">
                {sc.replyCount} {sc.replyCount === 1 ? 'reply' : 'replies'}
              </span>
            )}
          </div>

          {nativeReplies.length > 0 && (
            <div className="mt-2 space-y-2">
              {nativeReplies.map((sub) => renderSocialNativeComment(sub, depth + 1, effectiveRootId))}
            </div>
          )}
          {depth === 0 && renderLocalExtReplies(sc.id)}
        </div>
      </div>
    );
  };

  return (
    <div
      data-no-edge-back="true"
      onTouchStart={(e) => startDrawerTouch(e, false)}
      onTouchMove={moveDrawerTouch}
      onTouchEnd={endDrawerTouch}
      onTouchCancel={endDrawerTouch}
      style={bottomInsetPx > 0 ? { paddingBottom: `${bottomInsetPx}px` } : undefined}
      className={`fixed inset-0 z-[55] flex flex-col items-center transition-[padding] duration-150 ${
        hasLiveTopStage
          ? 'bg-transparent justify-end'
          : hasEmbeddedTopVideo
          ? isAnyKeyboardOpen
            ? 'bg-black/95 justify-end'
            : 'bg-black/95 justify-end sm:justify-center'
          : isAnyKeyboardOpen
          ? 'bg-black/65 backdrop-blur-sm justify-end'
          : 'bg-black/65 backdrop-blur-sm justify-end sm:justify-center'
      }`}
      onClick={onClose}
    >
      {/* Keep underlying live video stage cleanly unobstructed at top (compacts when keyboard opens) */}
      {hasLiveTopStage && (
        <div
          className={`w-full shrink-0 bg-transparent transition-[height] duration-150 ${
            isAnyKeyboardOpen ? 'h-[125px] sm:h-[160px]' : 'h-[38dvh]'
          }`}
          onClick={onClose}
          aria-label="Close comments"
        />
      )}

      {/* Facebook-style Top Running Video Stage above Comments for Feed Video Posts */}
      {hasEmbeddedTopVideo && (
        <div
          data-player-control="true"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          className={`w-full max-w-lg sm:max-w-2xl shrink-0 bg-black relative flex items-center justify-center overflow-hidden sm:rounded-t-3xl border-b border-white/10 transition-[height] duration-150 ${
            isAnyKeyboardOpen ? 'h-[140px] sm:h-[175px]' : 'h-[38dvh]'
          }`}
        >
          {isYouTube && youtubeVideoId ? (
            <iframe
              ref={embeddedYtIframeRef}
              key={`cmt_yt_${youtubeVideoId}`}
              src={buildYouTubeEmbedUrl(youtubeVideoId, {
                autoplay: true,
                mute: false,
                controls: true,
                startSeconds: Math.floor(startTime || 0),
              })}
              onLoad={() => {
                registerYTListeningHandshake(embeddedYtIframeRef.current, 202);
              }}
              title={title || 'Video'}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          ) : resolvedEmbeddedVideoSrc && !embeddedVideoError ? (
            <video
              ref={embeddedVideoRef}
              key={`cmt_vid_${resolvedEmbeddedVideoSrc}`}
              src={resolvedEmbeddedVideoSrc}
              poster={thumbnailUrl || undefined}
              controls
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (!appliedStartSeekRef.current && startTime && startTime > 0.35) {
                  try {
                    v.currentTime = startTime;
                    appliedStartSeekRef.current = true;
                  } catch {
                    // ignore seek error before ready
                  }
                }
              }}
              onCanPlay={(e) => {
                const v = e.currentTarget;
                if (!appliedStartSeekRef.current && startTime && startTime > 0.35) {
                  try {
                    v.currentTime = startTime;
                    appliedStartSeekRef.current = true;
                  } catch {
                    // wait for seek
                  }
                }
                if (v.paused) {
                  v.play().catch((err) => {
                    if (err?.name === 'NotAllowedError') {
                      v.muted = true;
                      v.play().catch(() => {});
                    }
                  });
                }
              }}
              onTimeUpdate={(e) => {
                embeddedCurrentTimeRef.current = e.currentTarget.currentTime;
              }}
              onError={() => setEmbeddedVideoError(true)}
              className="w-full h-full object-contain bg-black"
            />
          ) : thumbnailUrl ? (
            <img
              src={thumbnailUrl}
              alt={title || 'Video thumbnail'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain bg-black"
            />
          ) : null}

          <button
            type="button"
            onClick={onClose}
            className="absolute top-2.5 right-2.5 z-20 w-9 h-9 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Close video comments"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div
        data-no-edge-back="true"
        onTouchStart={(e) => {
          e.stopPropagation();
          startDrawerTouch(e, false);
        }}
        onTouchMove={(e) => {
          e.stopPropagation();
          moveDrawerTouch(e);
        }}
        onTouchEnd={(e) => {
          e.stopPropagation();
          endDrawerTouch();
        }}
        onTouchCancel={(e) => {
          e.stopPropagation();
          endDrawerTouch();
        }}
        className={`w-full ${
          hasLiveTopStage || hasEmbeddedTopVideo
            ? isAnyKeyboardOpen
              ? 'max-w-lg sm:max-w-2xl flex-1 min-h-0 max-h-full'
              : 'max-w-lg sm:max-w-2xl h-[62dvh] max-h-[62dvh] sm:h-[52dvh] sm:max-h-[52dvh]'
            : isAnyKeyboardOpen
            ? 'max-w-lg flex-1 min-h-0 max-h-[calc(100%-8px)]'
            : 'max-w-lg h-[85dvh] max-h-[85dvh]'
        } ml-glass-elevated ${
          hasEmbeddedTopVideo ? 'rounded-t-2xl sm:rounded-t-none sm:rounded-b-3xl' : 'rounded-t-3xl sm:rounded-3xl'
        } flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200 ${
          isDragging ? '' : 'transition-[transform,opacity] duration-200'
        }`}
        style={{
          transform:
            dragX !== 0
              ? `translateX(${dragX}px)`
              : dragY > 0
              ? `translateY(${dragY}px)`
              : undefined,
          opacity: dragX !== 0 ? Math.max(0.35, 1 - Math.abs(dragX) / 360) : undefined,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle + Header */}
        <div
          className="pt-2 px-4 pb-3 border-b border-amber-400/25 bg-[var(--bg-elevated)] touch-none shrink-0"
          onTouchStart={(e) => {
            e.stopPropagation();
            startDrawerTouch(e, true);
          }}
        >
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg ml-glass-icon flex items-center justify-center flex-shrink-0">
                <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              </div>
              <h3 className="font-bold text-sm text-[var(--text-primary)] whitespace-nowrap">
                {isYouTube ? 'Comments' : isExternalSocialVideo ? 'Comments' : 'MOTHERLAND Comments'}
              </h3>
              {title && (
                <span className="text-xs text-[var(--text-secondary)] truncate max-w-[200px]">
                  • {title}
                </span>
              )}
            </div>
            <button
              onClick={onClose}
              className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex-shrink-0"
              aria-label="Close comments"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Comments List */}
        <div ref={listScrollRef} className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-4 space-y-4">
          {noticeMsg && (
            <div className="p-2.5 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-xs text-[var(--accent-gold)] flex items-center justify-between gap-2">
              <span className="flex-1">{noticeMsg}</span>
            </div>
          )}

          {isExternalNonPost && (
            <div className="px-3 py-2 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
              {isYouTube && !commentsDisabled
                ? 'Live YouTube comments & MOTHERLAND community discussion.'
                : socialComments.length > 0
                  ? 'Original creator comments & MOTHERLAND community discussion.'
                  : 'Comments posted here appear across MOTHERLAND for all viewers.'}
            </div>
          )}

          {(isLoading || isLoadingSocial) &&
          motherlandComments.length === 0 &&
          youtubeComments.length === 0 &&
          socialComments.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-[var(--text-secondary)] gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
              <span className="text-xs">Loading comments...</span>
            </div>
          ) : isYouTube ? (
            <>
              {/* MOTHERLAND Community Comments on YouTube Videos */}
              {(motherlandComments.length > 0 || commentsDisabled) && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                      MOTHERLAND Comments ({motherlandComments.length})
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)]">Only visible on MOTHERLAND</span>
                  </div>
                  {renderMotherlandCommentsList()}
                </div>
              )}

              {commentsDisabled ? (
                <div className="p-3.5 rounded-2xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[var(--accent-gold)] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {disabledMessage || 'Comments are disabled on the original YouTube video.'}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      You can still comment below — your comment will be visible to everyone on MOTHERLAND.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {motherlandComments.length > 0 && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                      YouTube Comments
                    </div>
                  )}
                  {youtubeComments.length === 0 && motherlandComments.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
                      No comments yet. Write the first MOTHERLAND comment below!
                    </div>
                  ) : (
                    <>
                      {youtubeComments.map((cmt) => {
                        void extStateTick;
                        const isYtLiked = socialCommentsEngine.isCommentLiked(cmt.id, currentUser?.id);
                        const displayYtLikes = socialCommentsEngine.getDisplayLikeCount(cmt.id, cmt.likeCount || 0);
                        return (
                          <div key={cmt.id} className="flex gap-3">
                            <img
                              src={
                                cmt.authorProfileImageUrl ||
                                `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(cmt.authorDisplayName)}`
                              }
                              alt={cmt.authorDisplayName}
                              className="w-8 h-8 rounded-full object-cover flex-shrink-0 border border-[var(--border-subtle)]"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-[var(--text-primary)]">{cmt.authorDisplayName}</span>
                                <span className="text-[10px] text-[var(--text-muted)]">
                                  {formatSafeCommentDate(cmt.publishedAt)}
                                </span>
                              </div>
                              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed break-words whitespace-pre-wrap">
                                <SilentCommentText text={sanitizeDisplayHtmlToText(cmt.textDisplay)} />
                              </p>
                              <div className="flex items-center gap-4 mt-2 text-[11px] text-[var(--text-muted)]">
                                <button
                                  type="button"
                                  onClick={() => handleLikeExternalComment(cmt.id, cmt.likeCount || 0)}
                                  className={`inline-flex items-center gap-1 cursor-pointer ${
                                    isYtLiked ? 'text-orange-400 font-bold' : 'hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  <FireLikeIcon size={13} active={isYtLiked} />
                                  <span>{displayYtLikes.toLocaleString()}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyingTo(null);
                                    setReplyingToExternal({
                                      parentId: cmt.id,
                                      rootId: cmt.id,
                                      authorName: cmt.authorDisplayName,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <CornerDownRight className="w-3 h-3" /> Reply
                                </button>
                                {cmt.totalReplyCount > 0 && (
                                  <span className="text-[var(--accent-primary)] font-medium">
                                    {cmt.totalReplyCount} {cmt.totalReplyCount === 1 ? 'reply' : 'replies'}
                                  </span>
                                )}
                              </div>

                              {cmt.replies && cmt.replies.length > 0 && (
                                <div className="mt-3 pl-3 border-l border-[var(--border-subtle)] space-y-2.5">
                                  {cmt.replies.map((reply) => {
                                    const isSubLiked = socialCommentsEngine.isCommentLiked(reply.id, currentUser?.id);
                                    const subLikes = socialCommentsEngine.getDisplayLikeCount(reply.id, reply.likeCount || 0);
                                    return (
                                      <div key={reply.id} className="flex gap-2">
                                        <img
                                          src={
                                            reply.authorProfileImageUrl ||
                                            `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(reply.authorDisplayName)}`
                                          }
                                          alt={reply.authorDisplayName}
                                          className="w-6 h-6 rounded-full object-cover flex-shrink-0"
                                        />
                                        <div className="flex-1 min-w-0">
                                          <span className="text-[11px] font-bold text-[var(--text-primary)]">
                                            {reply.authorDisplayName}
                                          </span>
                                          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 whitespace-pre-wrap break-words">
                                            <SilentCommentText text={sanitizeDisplayHtmlToText(reply.textDisplay)} />
                                          </p>
                                          <div className="flex items-center gap-3 mt-1 text-[10px] text-[var(--text-muted)]">
                                            <button
                                              type="button"
                                              onClick={() => handleLikeExternalComment(reply.id, reply.likeCount || 0)}
                                              className={`inline-flex items-center gap-1 cursor-pointer ${
                                                isSubLiked ? 'text-orange-400 font-bold' : 'hover:text-[var(--text-primary)]'
                                              }`}
                                            >
                                              <ThumbsUp className="w-2.5 h-2.5" />
                                              <span>{subLikes > 0 ? subLikes : 'Like'}</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setReplyingTo(null);
                                                setReplyingToExternal({
                                                  parentId: reply.id,
                                                  rootId: cmt.id,
                                                  authorName: reply.authorDisplayName,
                                                });
                                              }}
                                              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                                            >
                                              Reply
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              {renderLocalExtReplies(cmt.id)}
                            </div>
                          </div>
                        );
                      })}

                      {nextPageToken && (
                        <div className="text-center pt-2">
                          <button
                            onClick={() => youtubeVideoId && loadYouTubeComments(youtubeVideoId, nextPageToken)}
                            className="min-h-[40px] px-4 py-1.5 rounded-xl ml-glass-chip text-[var(--accent-primary)] hover:border-amber-400/50 text-xs font-semibold transition-colors"
                          >
                            Load More Comments
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {socialComments.length > 0 && (
                <div className="space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Creator Platform Comments ({socialTotal > socialComments.length ? `${socialComments.length} / ${socialTotal}` : socialComments.length})
                  </div>
                  {socialComments.map((sc) => renderSocialNativeComment(sc, 0))}
                  {socialHasMore && (
                    <div className="text-center pt-2">
                      <button
                        type="button"
                        onClick={handleLoadMoreSocialComments}
                        disabled={isLoadingMoreSocial}
                        className="min-h-[40px] px-4 py-1.5 rounded-xl ml-glass-chip text-[var(--accent-primary)] hover:border-amber-400/50 text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
                      >
                        {isLoadingMoreSocial && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{isLoadingMoreSocial ? 'Loading...' : 'Load More Comments'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-3">
                {socialComments.length > 0 && motherlandComments.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                    MOTHERLAND Comments ({motherlandComments.length})
                  </div>
                )}
                {renderMotherlandCommentsList()}
              </div>
            </div>
          )}
        </div>

        {/* Universal Comment Input Footer (Never hidden behind keyboard) */}
        <div
          data-keep-keyboard-open="true"
          className={`shrink-0 p-3 bg-[var(--bg-elevated)] border-t border-[var(--border-subtle)] space-y-2 ${
            isAnyKeyboardOpen ? 'pb-2.5' : 'pb-[calc(0.75rem+env(safe-area-inset-bottom))]'
          }`}
        >
          {(replyingTo || replyingToExternal) && (
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-[var(--accent-primary-soft)] text-xs text-[var(--accent-primary)]">
              <span>
                Replying to <strong>{replyingTo?.userDisplayName || replyingToExternal?.authorName}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setReplyingTo(null);
                  setReplyingToExternal(null);
                }}
                className="w-6 h-6 rounded-lg ml-glass-icon flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {currentUser && <FireDraftPreview value={inputComment} />}
          <div className="flex items-center gap-2">
            {currentUser ? (
              <>
                {currentUser.avatar ? (
                  <img
                    src={currentUser.avatar}
                    alt={currentUser.displayName}
                    className="w-8 h-8 rounded-xl object-cover border border-[var(--border-subtle)] flex-shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex-shrink-0 flex items-center justify-center text-xs font-bold text-[var(--text-primary)]">
                    {(currentUser.displayName || 'M').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <FirePickerTrigger
                  size="sm"
                  active={firePickerOpen}
                  onClick={() => setFirePickerOpen(true)}
                  title="Insert Fire Emoji"
                />
                <input
                  ref={commentInputRef}
                  type="text"
                  placeholder={
                    replyingTo || replyingToExternal
                      ? `Write a reply to ${replyingTo?.userDisplayName || replyingToExternal?.authorName}...`
                      : 'Write a comment on MOTHERLAND...'
                  }
                  value={inputComment}
                  onChange={(e) => setInputComment(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendComment()}
                  className="ml-flame-box flex-1 min-w-0 rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-orange-400"
                />
                <button
                  onClick={handleSendComment}
                  disabled={isSubmitting || !inputComment.trim()}
                  className="ml-flame-box-active w-10 h-10 rounded-xl disabled:opacity-40 transition-colors flex items-center justify-center flex-shrink-0"
                  aria-label="Send comment"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </>
            ) : (
              <div className="w-full flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-secondary)]">
                  Sign in to post a comment
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth?.();
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold"
                >
                  Sign In
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <FireEmojiPicker
        isOpen={firePickerOpen}
        onClose={() => setFirePickerOpen(false)}
        onSelect={(emoji) => {
          setInputComment((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${emoji.token} `);
        }}
      />
    </div>
  );
};
