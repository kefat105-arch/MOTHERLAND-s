import React, { useState, useEffect, useRef } from 'react';
import { Plus, X, Trash2, Send, Volume2, VolumeX, ExternalLink } from 'lucide-react';
import type { PlatformSource, Story, UserProfile } from '../types';
import { useBackHandler } from '../hooks/useBackNavigation';
import { FireLikeIcon } from './fire/MotherlandIcons';
import { filterPlayableVideos, markBrokenVideo } from '../services/brokenVideoGuard';
import { unwrapDirectMediaUrl } from '../services/standaloneSocialFeedService';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../utils/videoStallRecovery';

interface StoriesBarProps {
  currentUser: UserProfile | null;
  stories: Story[];
  onCreateStory: () => void;
  onStoryViewed: (storyId: string) => void;
  onDeleteStory: (storyId: string) => void;
  onOpenCreator?: (creator: {
    id: string;
    name: string;
    username?: string;
    avatar?: string;
    source?: PlatformSource;
    profileUrl?: string;
  }) => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  currentUser,
  stories,
  onCreateStory,
  onStoryViewed,
  onDeleteStory,
  onOpenCreator,
}) => {
  const [selectedStoryIndex, setSelectedStoryIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isStoryMuted, setIsStoryMuted] = useState(false);
  const [showUnmutePrompt, setShowUnmutePrompt] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replySentNotice, setReplySentNotice] = useState(false);
  const [likedStories, setLikedStories] = useState<Record<string, boolean>>({});
  const [fireBursts, setFireBursts] = useState<Array<{ id: number; x: number; y: number; tilt: number }>>([]);
  const [dragDownY, setDragDownY] = useState(0);

  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const storyStageRef = useRef<HTMLDivElement | null>(null);
  const storyVideoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapTimeRef = useRef<number>(0);
  const lastBurstTimeRef = useRef<number>(0);
  const burstIdRef = useRef<number>(0);

  useBackHandler(
    'stories-viewer',
    selectedStoryIndex !== null,
    () => setSelectedStoryIndex(null),
    68
  );

  const playableStories = filterPlayableVideos(stories);
  const ownStory = currentUser ? playableStories.find((s) => s.userId === currentUser.id) : undefined;
  const otherStories = currentUser ? playableStories.filter((s) => s.userId !== currentUser.id) : playableStories;
  const viewerStories = playableStories;
  const currentStory = selectedStoryIndex !== null ? viewerStories[selectedStoryIndex] : null;

  useEffect(() => {
    if (selectedStoryIndex === null || isPaused) return;
    const current = viewerStories[selectedStoryIndex];
    if (current && !current.isViewed) {
      onStoryViewed(current.id);
    }

    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          if (selectedStoryIndex < viewerStories.length - 1) {
            setSelectedStoryIndex(selectedStoryIndex + 1);
            return 0;
          } else {
            setSelectedStoryIndex(null);
            return 0;
          }
        }
        return prev + 2;
      });
    }, 100);

    return () => clearInterval(interval);
  }, [selectedStoryIndex, isPaused, viewerStories.length]);

  useEffect(() => {
    const vid = storyVideoRef.current;
    if (!vid || selectedStoryIndex === null || !currentStory || currentStory.mediaType !== 'video') {
      setShowUnmutePrompt(false);
      return;
    }
    vid.muted = isStoryMuted;
    vid.volume = 1;
    if (!isStoryMuted) {
      setShowUnmutePrompt(false);
    }
    const p = vid.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        vid.muted = true;
        setIsStoryMuted(true);
        setShowUnmutePrompt(true);
        vid.play().catch(() => {});
      });
    }
  }, [selectedStoryIndex, currentStory?.id, isStoryMuted]);

  const handleNext = () => {
    if (selectedStoryIndex !== null && selectedStoryIndex < viewerStories.length - 1) {
      setSelectedStoryIndex(selectedStoryIndex + 1);
      setProgress(0);
    } else {
      setSelectedStoryIndex(null);
    }
  };

  const handlePrev = () => {
    if (selectedStoryIndex !== null && selectedStoryIndex > 0) {
      setSelectedStoryIndex(selectedStoryIndex - 1);
      setProgress(0);
    }
  };

  const handleStoryStageTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!currentStory) return;
    const now = Date.now();
    const isMultiTapBurst = now - lastTapTimeRef.current < 280 || now - lastBurstTimeRef.current < 380;
    if (isMultiTapBurst) {
      lastTapTimeRef.current = 0;
      lastBurstTimeRef.current = now;
      setLikedStories((prev) => ({ ...prev, [currentStory.id]: true }));
      const rect = storyStageRef.current?.getBoundingClientRect();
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
  };

  const handleViewerTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    setIsPaused(true);
  };

  const handleViewerTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    if (dy > 12) setDragDownY(Math.min(200, dy * 0.65));
  };

  const handleViewerTouchEnd = (e: React.TouchEvent) => {
    setIsPaused(false);
    setDragDownY(0);
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    const dy = e.changedTouches[0].clientY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;

    if (dy > 85 && Math.abs(dy) > Math.abs(dx)) {
      setSelectedStoryIndex(null);
      return;
    }
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) handleNext();
      else handlePrev();
    }
  };

  return (
    <>
      {/* Horizontal Stories Tray (Facebook-style vertical 2:3 story cards) */}
      <div
        data-testid="stories-bar"
        data-horizontal-strip="true"
        data-no-pull-refresh="true"
        className="w-full overflow-x-auto py-2 px-1 no-scrollbar touch-pan-xy flex items-stretch gap-2.5"
      >
        {/* Add Story / Own Story Card */}
        <div className="flex-shrink-0 w-[94px] sm:w-[104px] h-[146px] sm:h-[160px] rounded-2xl overflow-hidden ml-glass ml-floating-tile flex flex-col relative group">
          {ownStory ? (
            <button
              type="button"
              onClick={() => {
                const idx = viewerStories.findIndex((s) => s.id === ownStory.id);
                setSelectedStoryIndex(idx !== -1 ? idx : 0);
                setProgress(0);
              }}
              className="relative w-full h-full block focus:outline-none text-left"
            >
              {ownStory.mediaType === 'video' ? (
                ownStory.mediaUrl ? (
                  <video
                    src={ownStory.mediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    onError={() => {
                      markBrokenVideo({
                        id: ownStory.id,
                        mediaUrl: ownStory.mediaUrl,
                        source: ownStory.source,
                        reason: 'own_story_thumb_video_error',
                      });
                    }}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-slate-900" />
                )
              ) : ownStory.mediaUrl || currentUser?.avatar ? (
                <img
                  src={ownStory.mediaUrl || currentUser?.avatar || undefined}
                  alt={currentUser?.displayName || 'Your story'}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[var(--accent-primary-soft)] to-slate-900" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25" />
              <div className="absolute top-2 left-2 w-8 h-8 rounded-full p-0.5 bg-gradient-to-tr from-[var(--accent-primary)] to-orange-500">
                {currentUser?.avatar ? (
                  <img
                    src={currentUser.avatar}
                    alt={currentUser.displayName}
                    className="w-full h-full rounded-full object-cover"
                  />
                ) : (
                  <span className="w-full h-full rounded-full bg-[var(--accent-primary)] text-white text-[10px] font-bold flex items-center justify-center">
                    {currentUser?.displayName?.[0] || 'U'}
                  </span>
                )}
              </div>
              <span className="absolute bottom-2 left-2 right-2 text-[11px] font-bold text-white truncate">
                Your Story
              </span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="add-story-card"
              onClick={onCreateStory}
              className="w-full h-full flex flex-col focus:outline-none text-left"
            >
              <div className="relative h-[68%] w-full bg-[var(--bg-surface-alt)] overflow-hidden flex items-center justify-center">
                {currentUser?.avatar ? (
                  <img
                    src={currentUser.avatar}
                    alt={currentUser.displayName}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[var(--accent-primary-soft)] via-[var(--bg-surface-alt)] to-orange-500/10 flex items-center justify-center">
                    <Plus className="w-6 h-6 text-[var(--accent-primary)] opacity-75" />
                  </div>
                )}
              </div>
              <div className="relative flex-1 bg-[var(--bg-surface)] flex flex-col items-center justify-end pb-2 px-1.5 border-t border-[var(--border-subtle)]">
                <span className="absolute -top-4 w-8 h-8 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] flex items-center justify-center shadow-md border-2 border-amber-300/70">
                  <Plus className="w-4 h-4 stroke-[3px]" />
                </span>
                <span className="text-[11px] font-bold text-[var(--text-primary)] truncate max-w-full text-center">
                  Add Story
                </span>
              </div>
            </button>
          )}

          {ownStory && (
            <button
              type="button"
              onClick={onCreateStory}
              aria-label="Create another story"
              title="Add Story"
              className="absolute top-2 right-2 w-7 h-7 rounded-full ml-glass-icon-dark text-white flex items-center justify-center shadow-md z-10 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3px]" />
            </button>
          )}
        </div>

        {/* Active Stories (MOTHERLAND when posted + Instagram, TikTok, Facebook) */}
        {otherStories.map((story) => {
          const badge =
            story.source === 'instagram'
              ? { label: 'IG', cls: 'bg-gradient-to-tr from-pink-500 to-amber-500 text-white' }
              : story.source === 'tiktok'
              ? { label: 'TikTok', cls: 'bg-black/85 text-white border border-white/25' }
              : story.source === 'facebook'
              ? { label: 'FB', cls: 'bg-[#1877F2] text-white' }
              : story.source === 'rednote'
              ? { label: 'RedNote', cls: 'bg-rose-600 text-white' }
              : story.source === 'bilibili'
              ? { label: 'Bilibili', cls: 'bg-sky-600 text-white' }
              : story.source === 'douyin'
              ? { label: 'Douyin', cls: 'bg-zinc-900 text-cyan-300 border border-cyan-400/40' }
              : { label: 'ML', cls: 'bg-[var(--accent-primary)] text-white' };

          return (
            <button
              key={story.id}
              type="button"
              onClick={() => {
                const idx = viewerStories.findIndex((s) => s.id === story.id);
                setSelectedStoryIndex(idx !== -1 ? idx : 0);
                setProgress(0);
              }}
              className="flex-shrink-0 w-[94px] sm:w-[104px] h-[146px] sm:h-[160px] rounded-2xl overflow-hidden relative group focus:outline-none ml-floating-tile text-left bg-black"
            >
              {story.thumbnailUrl || story.mediaType !== 'video' ? (
                story.thumbnailUrl || story.mediaUrl || story.userAvatar ? (
                  <img
                    src={story.thumbnailUrl || story.mediaUrl || story.userAvatar || undefined}
                    alt={story.userDisplayName}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[var(--accent-primary-soft)] to-slate-900" />
                )
              ) : story.mediaUrl ? (
                <video
                  src={story.mediaUrl}
                  muted
                  playsInline
                  preload="metadata"
                  onError={() => {
                    markBrokenVideo({
                      id: story.id,
                      mediaUrl: story.mediaUrl,
                      source: story.source,
                      reason: 'story_thumb_video_error',
                    });
                  }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-black" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-black/25" />
              <div
                className={`absolute top-2 left-2 w-8 h-8 rounded-full p-[2px] ${
                  story.isViewed
                    ? 'bg-white/40'
                    : 'bg-gradient-to-tr from-[var(--accent-primary)] to-orange-500'
                }`}
              >
                {story.userAvatar ? (
                  <img
                    src={story.userAvatar}
                    alt={story.userDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover border border-black/40"
                  />
                ) : (
                  <span className="w-full h-full rounded-full bg-[var(--accent-primary)] text-white text-[10px] font-bold flex items-center justify-center">
                    {story.userDisplayName?.[0] || 'U'}
                  </span>
                )}
              </div>
              <span
                className={`absolute top-2 right-2 px-1.5 py-0.5 rounded-md text-[9px] font-bold shadow ${badge.cls}`}
              >
                {badge.label}
              </span>
              <span className="absolute bottom-2 left-2 right-2 text-[11px] font-bold text-white leading-tight line-clamp-2 drop-shadow">
                {story.userDisplayName}
              </span>
            </button>
          );
        })}

        {/* Clean Empty State Card when no stories from others yet */}
        {otherStories.length === 0 && (
          <button
            type="button"
            onClick={onCreateStory}
            className="flex-shrink-0 w-[136px] sm:w-[152px] h-[146px] sm:h-[160px] rounded-2xl ml-glass ml-floating-tile p-3 flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--accent-primary)]">
              <Plus className="w-5 h-5" />
            </div>
            <p className="text-[11px] font-bold text-[var(--text-primary)] leading-tight">
              No active stories
            </p>
            <p className="text-[10px] text-[var(--text-muted)] leading-snug">
              Share a moment for 24h
            </p>
          </button>
        )}
      </div>

      {/* Full-Screen Stories Viewer */}
      {selectedStoryIndex !== null && currentStory && (
        <div className="fixed inset-0 z-50 bg-[#050A14] flex items-center justify-center">
          <div
            className="relative w-full max-w-md h-full md:h-[90dvh] md:max-h-[840px] md:rounded-3xl overflow-hidden bg-[#081020] flex flex-col"
            style={{
              transform: dragDownY > 0 ? `translateY(${dragDownY}px)` : undefined,
              transition: dragDownY === 0 ? 'transform 0.18s ease' : 'none',
            }}
            onTouchStart={handleViewerTouchStart}
            onTouchMove={handleViewerTouchMove}
            onTouchEnd={handleViewerTouchEnd}
          >
            {/* Progress Bars */}
            <div className="absolute top-3 left-3 right-3 z-30 flex items-center gap-1.5 pt-[env(safe-area-inset-top)]">
              {viewerStories.map((s, idx) => (
                <div key={s.id} className="flex-1 h-1 bg-white/25 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#D0AF72] transition-all duration-100 ease-linear"
                    style={{
                      width:
                        idx < selectedStoryIndex
                          ? '100%'
                          : idx === selectedStoryIndex
                          ? `${progress}%`
                          : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Header */}
            <div className="absolute top-7 left-3 right-3 z-30 flex items-center justify-between gap-2 text-white">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onOpenCreator) {
                    onOpenCreator({
                      id: currentStory.userId,
                      name: currentStory.userDisplayName,
                      username: currentStory.userUsername,
                      avatar: currentStory.userAvatar,
                      source: currentStory.source || 'motherland',
                      profileUrl: currentStory.profileUrl,
                    });
                    setSelectedStoryIndex(null);
                  }
                }}
                className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 cursor-pointer"
              >
                {currentStory.userAvatar ? (
                  <img
                    src={currentStory.userAvatar}
                    alt={currentStory.userDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-xl object-cover border border-[#D0AF72]/50 shrink-0"
                  />
                ) : (
                  <span className="w-9 h-9 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-bold flex items-center justify-center border border-[#D0AF72]/50 shrink-0">
                    {currentStory.userDisplayName?.[0] || 'U'}
                  </span>
                )}
                <div className="min-w-0">
                  <span className="font-bold text-sm block leading-tight truncate hover:underline">
                    {currentStory.userDisplayName}
                  </span>
                  <span className="text-[10px] text-[#9CB0CA] block truncate">
                    {currentStory.source === 'instagram'
                      ? 'Instagram Story'
                      : currentStory.source === 'tiktok'
                      ? 'TikTok Story'
                      : currentStory.source === 'facebook'
                      ? 'Facebook Story'
                      : currentStory.source === 'rednote'
                      ? 'RedNote Story'
                      : currentStory.source === 'bilibili'
                      ? 'Bilibili Story'
                      : currentStory.source === 'douyin'
                      ? 'Douyin Story'
                      : 'MOTHERLAND Story'}{' '}
                    · {new Date(currentStory.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {currentStory.mediaType === 'video' && currentStory.mediaUrl && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextMuted = !isStoryMuted;
                      setIsStoryMuted(nextMuted);
                      setShowUnmutePrompt(false);
                      const vid = storyVideoRef.current;
                      if (vid) {
                        vid.muted = nextMuted;
                        vid.volume = 1;
                        vid.play().catch(() => {});
                      }
                    }}
                    className="w-10 h-10 rounded-xl ml-glass-icon-dark text-white flex items-center justify-center cursor-pointer"
                    aria-label={isStoryMuted ? 'Unmute story sound' : 'Mute story sound'}
                    title={isStoryMuted ? 'Unmute sound' : 'Mute sound'}
                  >
                    {isStoryMuted ? <VolumeX className="w-4 h-4 text-amber-300" /> : <Volume2 className="w-4 h-4 text-white" />}
                  </button>
                )}
                {(currentStory.originalUrl || currentStory.profileUrl) && (
                  <a
                    href={currentStory.originalUrl || currentStory.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="w-10 h-10 rounded-xl ml-glass-icon-dark text-white flex items-center justify-center"
                    aria-label="Open on original platform"
                    title="Open original profile"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                {currentUser && currentStory.userId === currentUser.id && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteStory(currentStory.id);
                      setSelectedStoryIndex(null);
                    }}
                    className="w-10 h-10 rounded-xl ml-glass-icon-dark text-red-400 flex items-center justify-center cursor-pointer"
                    title="Delete Story"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedStoryIndex(null);
                  }}
                  aria-label="Close story viewer"
                  className="w-10 h-10 rounded-xl ml-glass-icon-dark text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Content */}
            <div
              ref={storyStageRef}
              className="relative flex-1 bg-black flex items-center justify-center overflow-hidden"
              onMouseDown={() => setIsPaused(true)}
              onMouseUp={() => setIsPaused(false)}
              onClick={handleStoryStageTap}
            >
              {currentStory.mediaType === 'video' ? (
                currentStory.mediaUrl ? (
                  <video
                    ref={storyVideoRef}
                    key={currentStory.id}
                    src={unwrapDirectMediaUrl(currentStory.mediaUrl) || currentStory.mediaUrl}
                    autoPlay
                    playsInline
                    loop
                    muted={isStoryMuted}
                    onError={() => {
                      markBrokenVideo({
                        id: currentStory.id,
                        mediaUrl: currentStory.mediaUrl,
                        source: currentStory.source,
                        reason: 'story_video_error',
                      });
                      handleNext();
                    }}
                    onLoadedData={(e) => {
                      if (e.currentTarget.videoWidth === 0 && e.currentTarget.videoHeight === 0) {
                        markBrokenVideo({
                          id: currentStory.id,
                          mediaUrl: currentStory.mediaUrl,
                          source: currentStory.source,
                          reason: 'story_audio_only_video',
                        });
                        handleNext();
                      }
                    }}
                    onWaiting={(e) => handleVideoStallOrWait(e.currentTarget, { isExpectedPlaying: () => !isPaused })}
                    onStalled={(e) => handleVideoStallOrWait(e.currentTarget, { isExpectedPlaying: () => !isPaused })}
                    onPlaying={(e) => clearVideoStallRecovery(e.currentTarget)}
                    onPause={(e) => {
                      if (isVideoRecoveringStall(e.currentTarget)) return;
                      clearVideoStallRecovery(e.currentTarget);
                    }}
                    onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                    onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
                    className="w-full h-full object-contain"
                  />
                ) : null
              ) : currentStory.mediaUrl ? (
                <img
                  src={currentStory.mediaUrl}
                  alt="Story"
                  className="w-full h-full object-cover select-none"
                />
              ) : null}

              {currentStory.mediaType === 'video' && isStoryMuted && showUnmutePrompt && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsStoryMuted(false);
                    setShowUnmutePrompt(false);
                    const vid = storyVideoRef.current;
                    if (vid) {
                      vid.muted = false;
                      vid.volume = 1;
                      vid.play().catch(() => {});
                    }
                  }}
                  className="absolute bottom-24 left-1/2 -translate-x-1/2 z-30 min-h-[40px] px-4 py-2 rounded-full bg-black/75 border border-white/25 text-white text-xs font-bold flex items-center gap-2 shadow-xl backdrop-blur-md"
                >
                  <VolumeX className="w-4 h-4 text-amber-300" />
                  <span>Tap for sound</span>
                </button>
              )}

              {/* Tap Navigation Zones */}
              <div className="absolute inset-y-0 left-0 w-1/3 z-20 cursor-pointer" onClick={handlePrev} />
              <div className="absolute inset-y-0 right-0 w-1/3 z-20 cursor-pointer" onClick={handleNext} />

              {/* Multi-Tap MOTHERLAND Fire Emoji Burst */}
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

              {currentStory.caption && (
                <div className="absolute bottom-6 left-4 right-4 z-25 bg-[#0A1324]/75 backdrop-blur-md border border-white/10 p-3 rounded-2xl text-white text-xs sm:text-sm">
                  {currentStory.caption}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#0A1324] border-t border-[#1E3354] flex items-center gap-2 z-30">
              <input
                type="text"
                placeholder={replySentNotice ? 'Reply sent!' : `Reply to ${currentStory.userDisplayName}...`}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                className="flex-1 bg-[#101E36] border border-[#1E3354] rounded-xl px-3 py-2 text-xs text-[#F6F2E9] placeholder-[#6E84A2] focus:outline-none focus:border-[#2B8A86]"
              />
              <button
                type="button"
                onClick={() => {
                  if (replyText.trim()) {
                    setReplyText('');
                    setReplySentNotice(true);
                    setTimeout(() => setReplySentNotice(false), 1800);
                  }
                }}
                className="w-9 h-9 rounded-xl ml-glass-icon-dark text-emerald-300 flex items-center justify-center cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setLikedStories((prev) => ({
                    ...prev,
                    [currentStory.id]: !prev[currentStory.id],
                  }))
                }
                aria-label="Fire Like Story"
                className={`w-9 h-9 rounded-xl ml-glass-icon-dark flex items-center justify-center transition-all cursor-pointer ${
                  likedStories[currentStory.id]
                    ? 'text-orange-400 ring-1 ring-orange-400/60'
                    : 'text-white/80'
                }`}
              >
                <FireLikeIcon size={18} active={Boolean(likedStories[currentStory.id])} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
