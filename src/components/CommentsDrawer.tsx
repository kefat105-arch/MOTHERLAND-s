import React, { useState, useEffect, useRef } from 'react';
import { X, Send, ThumbsUp, MessageSquare, AlertCircle, Loader2, CornerDownRight, Pencil, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { PlatformSource, PostComment, YouTubeCommentThread, UserProfile } from '../types';
import { useBackHandler } from '../hooks/useBackNavigation';
import { FireRichText } from './fire/FireRichText';
import { FireEmojiPicker } from './fire/FireEmojiPicker';
import { FireDraftPreview, FirePickerTrigger } from './fire/FireComposerBar';
import { FireLikeIcon } from './fire/MotherlandIcons';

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
}

function formatSafeCommentDate(raw?: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isNaN(ts)) {
    return new Date(ts).toLocaleDateString();
  }
  return raw;
}

interface CommentsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  postId?: string;
  youtubeVideoId?: string;
  source?: PlatformSource;
  externalUrl?: string;
  title?: string;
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

export const CommentsDrawer: React.FC<CommentsDrawerProps> = ({
  isOpen,
  onClose,
  postId,
  youtubeVideoId,
  source,
  externalUrl,
  title,
  currentUser,
  onOpenAuth,
  onOpenCreator,
}) => {
  const [motherlandComments, setMotherlandComments] = useState<PostComment[]>([]);
  const [youtubeComments, setYoutubeComments] = useState<YouTubeCommentThread[]>([]);
  const [socialComments, setSocialComments] = useState<SocialNativeCommentItem[]>([]);
  const [commentsDisabled, setCommentsDisabled] = useState(false);
  const [disabledMessage, setDisabledMessage] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [inputComment, setInputComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<PostComment | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [dragY, setDragY] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [firePickerOpen, setFirePickerOpen] = useState(false);
  const dragXRef = useRef(0);
  const dragYRef = useRef(0);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const touchSessionRef = useRef<{
    x: number;
    y: number;
    time: number;
    fromHeader: boolean;
    axis: 'x' | 'y' | 'scroll' | null;
  } | null>(null);

  const isYouTube = Boolean(youtubeVideoId);
  const canonicalId = youtubeVideoId ? `yt_${youtubeVideoId}` : (postId || '');
  const isExternalSocialVideo =
    !isYouTube &&
    (Boolean(externalUrl) ||
      /^(tk|ig|fb)_/i.test(canonicalId) ||
      Boolean(source && source !== 'motherland'));

  useBackHandler('comments-drawer', isOpen, onClose, 65);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setNoticeMsg('');
    setCommentsDisabled(false);
    setDisabledMessage('');
    setDragY(0);
    setDragX(0);
    setIsDragging(false);
    dragXRef.current = 0;
    dragYRef.current = 0;
    touchSessionRef.current = null;

    if (canonicalId) {
      loadMotherlandComments(canonicalId);
    }
    if (isYouTube && youtubeVideoId) {
      setSocialComments([]);
      loadYouTubeComments(youtubeVideoId);
    } else if (isExternalSocialVideo) {
      setYoutubeComments([]);
      setNextPageToken(null);
      api
        .getSocialComments({
          postId: canonicalId,
          source: source || undefined,
          videoUrl: externalUrl || undefined,
        })
        .then((res) => {
          if (active) setSocialComments(res.items || []);
        })
        .catch(() => {
          if (active) setSocialComments([]);
        });
    } else {
      setYoutubeComments([]);
      setSocialComments([]);
      setNextPageToken(null);
    }

    return () => {
      active = false;
    };
  }, [isOpen, canonicalId, isYouTube, youtubeVideoId, isExternalSocialVideo, source, externalUrl]);

  const loadMotherlandComments = async (id: string) => {
    if (!id) return;
    setIsLoading(true);
    try {
      const data = await api.getPostComments(id);
      setMotherlandComments(data.comments || []);
    } catch (err) {
      console.error('Failed to load post comments:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const loadYouTubeComments = async (videoId: string, pageToken = '') => {
    setIsLoading(true);
    try {
      const res = await api.getYouTubeComments(videoId, pageToken);
      if (res.commentsDisabled) {
        setCommentsDisabled(true);
        setDisabledMessage(res.message || 'Comments are turned off on the original app.');
        setYoutubeComments([]);
      } else {
        setCommentsDisabled(false);
        if (pageToken) {
          setYoutubeComments((prev) => [...prev, ...(res.items || [])]);
        } else {
          setYoutubeComments(res.items || []);
        }
        setNextPageToken(res.nextPageToken || null);
      }
    } catch (err: any) {
      console.error('Failed to load YouTube comments:', err);
    } finally {
      setIsLoading(false);
    }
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
      if (isYouTube && youtubeVideoId && !commentsDisabled && !replyingTo) {
        try {
          const ytRes = await api.postYouTubeComment(youtubeVideoId, cleanText);
          if (ytRes.success && ytRes.comment) {
            setYoutubeComments((prev) => [ytRes.comment, ...prev]);
            setInputComment('');
            return;
          }
        } catch {
          // Automatically fall back to MOTHERLAND-only comment thread
        }
      }

      const res = await api.addPostComment(canonicalId, cleanText, replyingTo?.id, {
        title,
      });
      if (res.comment) {
        setMotherlandComments((prev) => [...prev, res.comment]);
        setInputComment('');
        setReplyingTo(null);
        if (isYouTube || !canonicalId.startsWith('post_')) {
          setNoticeMsg('Comment saved on MOTHERLAND (visible to MOTHERLAND users only).');
        }
      }
    } catch (err: any) {
      setNoticeMsg(err?.message || 'Failed to post comment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLikeComment = async (commentId: string) => {
    if (!canonicalId || !currentUser) return;
    try {
      const res = await api.togglePostCommentLike(canonicalId, commentId);
      setMotherlandComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, likesCount: res.likesCount, isLiked: res.isLiked } : c
        )
      );
    } catch {
      // ignore
    }
  };

  const handleSaveEditComment = async (commentId: string) => {
    if (!canonicalId || !editingText.trim()) return;
    try {
      const res = await api.editPostComment(canonicalId, commentId, editingText.trim());
      if (res.comment) {
        setMotherlandComments((prev) => prev.map((c) => (c.id === commentId ? res.comment : c)));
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
      setMotherlandComments((prev) => prev.filter((c) => c.id !== commentId && c.parentId !== commentId));
    } catch {
      // ignore
    }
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
      (Math.abs(latestX) >= 72 || (Math.abs(latestX) >= 36 && elapsed <= 260));
    const shouldCloseByPullDown =
      session.axis === 'y' && (latestY >= 85 || (latestY >= 45 && elapsed <= 260));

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
                      <FireRichText text={item.text} emojiSize="sm" />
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
                      onClick={() => setReplyingTo(item)}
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
          </div>
        );
      });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      <div
        data-no-edge-back="true"
        onTouchStart={(e) => startDrawerTouch(e, false)}
        onTouchMove={moveDrawerTouch}
        onTouchEnd={endDrawerTouch}
        onTouchCancel={endDrawerTouch}
        className={`w-full max-w-lg ml-glass-elevated rounded-t-3xl sm:rounded-3xl max-h-[85dvh] h-[85dvh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200 ${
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
          className="pt-2 px-4 pb-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] touch-none"
          onTouchStart={(e) => {
            e.stopPropagation();
            startDrawerTouch(e, true);
          }}
        >
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto mb-2.5 sm:hidden" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquare className="w-4 h-4 text-[var(--accent-primary)] flex-shrink-0" />
              <h3 className="font-bold text-sm text-[var(--text-primary)] whitespace-nowrap">
                {isYouTube ? 'Comments' : 'MOTHERLAND Comments'}
              </h3>
              {title && (
                <span className="text-xs text-[var(--text-secondary)] truncate max-w-[200px]">
                  • {title}
                </span>
              )}
            </div>
            <button
              onClick={onClose}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-alt)] transition-colors flex-shrink-0"
              aria-label="Close comments"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Comments List */}
        <div ref={listScrollRef} className="flex-1 overflow-y-auto touch-pan-y p-4 space-y-4">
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

          {isLoading && motherlandComments.length === 0 && youtubeComments.length === 0 && socialComments.length === 0 ? (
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
                      {youtubeComments.map((cmt) => (
                        <div key={cmt.id} className="flex gap-3">
                          <img
                            src={cmt.authorProfileImageUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${cmt.authorDisplayName}`}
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
                            <div
                              className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed break-words"
                              dangerouslySetInnerHTML={{ __html: cmt.textDisplay }}
                            />
                            <div className="flex items-center gap-4 mt-2 text-[11px] text-[var(--text-muted)]">
                              <span className="flex items-center gap-1">
                                <ThumbsUp className="w-3 h-3" />
                                {cmt.likeCount.toLocaleString()}
                              </span>
                              {cmt.totalReplyCount > 0 && (
                                <span className="text-[var(--accent-primary)] font-medium">
                                  {cmt.totalReplyCount} {cmt.totalReplyCount === 1 ? 'reply' : 'replies'}
                                </span>
                              )}
                            </div>

                            {cmt.replies && cmt.replies.length > 0 && (
                              <div className="mt-3 pl-3 border-l border-[var(--border-subtle)] space-y-2.5">
                                {cmt.replies.map((reply) => (
                                  <div key={reply.id} className="flex gap-2">
                                    <img
                                      src={reply.authorProfileImageUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${reply.authorDisplayName}`}
                                      alt={reply.authorDisplayName}
                                      className="w-6 h-6 rounded-full object-cover flex-shrink-0"
                                    />
                                    <div>
                                      <span className="text-[11px] font-bold text-[var(--text-primary)]">
                                        {reply.authorDisplayName}
                                      </span>
                                      <div
                                        className="text-[11px] text-[var(--text-secondary)] mt-0.5"
                                        dangerouslySetInnerHTML={{ __html: reply.textDisplay }}
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}

                      {nextPageToken && (
                        <div className="text-center pt-2">
                          <button
                            onClick={() => youtubeVideoId && loadYouTubeComments(youtubeVideoId, nextPageToken)}
                            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[var(--accent-primary-soft)] hover:bg-[var(--accent-primary)] text-[var(--accent-primary)] hover:text-[var(--accent-primary-contrast)] text-xs font-semibold border border-[var(--accent-primary-border)] transition-colors"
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
                    Creator Platform Comments ({socialComments.length})
                  </div>
                  {socialComments.map((sc) => (
                    <div key={sc.id} className="flex gap-3">
                      {sc.authorAvatar ? (
                        <img
                          src={sc.authorAvatar}
                          alt={sc.authorName}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-full object-cover flex-shrink-0 border border-[var(--border-subtle)]"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center justify-center text-xs font-bold text-[var(--text-primary)] flex-shrink-0">
                          {(sc.authorName || 'U').slice(0, 1).toUpperCase()}
                        </div>
                      )}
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
                        <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed break-words">
                          {sc.text}
                        </p>
                        {sc.likesCount > 0 && (
                          <div className="flex items-center gap-1 mt-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                            <ThumbsUp className="w-3 h-3" />
                            <span>{sc.likesCount.toLocaleString()}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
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

        {/* Universal Comment Input Footer (Never hidden) */}
        <div className="p-3 bg-[var(--bg-elevated)] border-t border-[var(--border-subtle)] space-y-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {replyingTo && (
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-[var(--accent-primary-soft)] text-xs text-[var(--accent-primary)]">
              <span>Replying to <strong>{replyingTo.userDisplayName}</strong></span>
              <button type="button" onClick={() => setReplyingTo(null)} className="cursor-pointer">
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
                  type="text"
                  placeholder={
                    replyingTo
                      ? `Write a reply to ${replyingTo.userDisplayName}...`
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
