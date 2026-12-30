import React, { useEffect, useState } from 'react';
import {
  X,
  Shield,
  Users,
  UserPlus,
  UserCheck,
  MessageSquare,
  Loader2,
  ExternalLink,
  Youtube,
  Play,
  Film,
  Flame,
  AlertCircle,
  Music2,
  Camera,
  Globe,
  Tv,
  BookOpen,
} from 'lucide-react';
import { api } from '../api';
import type { LongVideo, PlatformSource, Post, ShortVideo, UserProfile } from '../types';
import { useBackHandler } from '../hooks/useBackNavigation';
import { warmVideoStreamFast } from '../utils/instantVideoPreloader';
import { SupportButton } from './common/SupportButton';
import { setCreatorSupportedLocal } from '../services/supportState';

export interface CreatorProfileTarget {
  userId?: string;
  displayName?: string;
  username?: string;
  avatar?: string;
  source: PlatformSource;
  channelId?: string;
  subscriberCount?: string;
}

interface CreatorProfileModalProps {
  target: CreatorProfileTarget | null;
  currentUser: UserProfile | null;
  onClose: () => void;
  onOpenAuth: () => void;
  onOpenChatWithUser?: (userId: string) => void;
  onPlayVideo?: (video: LongVideo) => void;
  onPlayShort?: (shorts: ShortVideo[], index: number) => void;
  onSupportChanged?: () => void;
}

interface YouTubeChannelDetails {
  id: string;
  source: 'youtube';
  title: string;
  description: string;
  customUrl?: string;
  avatar: string;
  bannerUrl?: string;
  subscriberCount: string;
  rawSubscriberCount: number | null;
  videoCount: number;
  viewCount: number;
  country?: string;
  publishedAt?: string;
  url: string;
}

export const CreatorProfileModal: React.FC<CreatorProfileModalProps> = ({
  target,
  currentUser,
  onClose,
  onOpenAuth,
  onOpenChatWithUser,
  onPlayVideo,
  onPlayShort,
  onSupportChanged,
}) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [isFollowing, setIsFollowing] = useState(false);

  const [ytChannel, setYtChannel] = useState<YouTubeChannelDetails | null>(null);
  const [ytVideos, setYtVideos] = useState<(LongVideo & { isShort?: boolean })[]>([]);
  const [ytSmallVideos, setYtSmallVideos] = useState<(LongVideo & { isShort?: boolean })[]>([]);
  const [ytNextPageToken, setYtNextPageToken] = useState<string | null>(null);
  const [ytLoadingMore, setYtLoadingMore] = useState(false);
  const [ytSubscribed, setYtSubscribed] = useState(false);
  const [ytActiveTab, setYtActiveTab] = useState<'videos' | 'small'>('videos');
  const [ytNotice, setYtNotice] = useState('');
  const [mlLoadingMore, setMlLoadingMore] = useState(false);

  const [socialCreator, setSocialCreator] = useState<{
    id: string;
    source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
    displayName: string;
    username: string;
    avatar: string;
    bio: string;
    isVerified: boolean;
    followerCount: number;
    followingCount: number;
    heartCount: number;
    videoCount: number;
    profileUrl: string;
  } | null>(null);
  const [socialVideos, setSocialVideos] = useState<
    Array<{
      id: string;
      title: string;
      thumbnailUrl: string;
      videoUrl: string;
      duration: string;
      durationSeconds: number;
      aspectRatio?: '9:16' | '16:9';
      views: number;
      likes: number;
      comments: number;
      shares: number;
      createdAt: string;
      source: 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin';
    }>
  >([]);

  const [socialNextCursor, setSocialNextCursor] = useState<string | null>(null);
  const [socialLoadingMore, setSocialLoadingMore] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [togglingSupport, setTogglingSupport] = useState(false);
  const [socialFollowing, setSocialFollowing] = useState(false);

  useBackHandler('creator-profile-modal', Boolean(target), onClose, 64);

  useEffect(() => {
    if (!target) {
      setProfile(null);
      setPosts([]);
      setIsFollowing(false);
      setYtChannel(null);
      setYtVideos([]);
      setYtSmallVideos([]);
      setYtSubscribed(false);
      setYtNotice('');
      setSocialCreator(null);
      setSocialVideos([]);
      setSocialNextCursor(null);
      setSocialLoadingMore(false);
      setLoadError('');
      return;
    }

    let active = true;
    setLoading(true);
    setLoadError('');
    setYtNotice('');

    if (target.source === 'youtube') {
      const channelId = target.channelId || target.userId || '';
      if (!channelId) {
        setLoading(false);
        setLoadError('YouTube channel ID is unavailable.');
        return;
      }
      setProfile(null);
      setPosts([]);
      setSocialCreator(null);
      setSocialVideos([]);
      setYtActiveTab('videos');

      setYtNextPageToken(null);
      setYtLoadingMore(false);
      setMlLoadingMore(false);

      Promise.all([
        api.getYouTubeChannel(channelId),
        api.getFollowedCreators().catch(() => ({ creators: [] })),
        api.getYouTubeSubscriptionStatus(channelId).catch(() => ({
          connected: false,
          hasScope: false,
          subscribed: false,
          subscriptionId: null,
        })),
      ])
        .then(async ([channelRes, followedRes, subStatus]) => {
          if (!active) return;
          const initialVideos = channelRes.videos || [];
          const initialSmalls = channelRes.smallVideos || [];
          setYtChannel(channelRes.channel);
          setYtVideos(initialVideos);
          setYtSmallVideos(initialSmalls);
          const isFollowedInMl = (followedRes.creators || []).some(
            (c) =>
              c.source === 'youtube' &&
              (c.creatorId === channelId ||
                c.channelId === channelId ||
                (channelRes.channel?.title &&
                  c.displayName.toLowerCase() === channelRes.channel.title.toLowerCase()))
          );
          setYtSubscribed(Boolean(isFollowedInMl || subStatus.subscribed));
          setLoading(false);

          // Automatically paginate ALL remaining uploads sequentially so full creator library loads without caps
          let nextToken: string | null = channelRes.nextPageToken || null;
          setYtNextPageToken(nextToken);
          const seenIds = new Set<string>([
            ...initialVideos.map((v) => v.id),
            ...initialSmalls.map((v) => v.id),
          ]);

          if (nextToken) {
            setYtLoadingMore(true);
            try {
              let emptyStreak = 0;
              while (active && nextToken) {
                const pageRes = await api.getYouTubeChannel(channelId, nextToken);
                if (!active) break;
                const newLongs = (pageRes.videos || []).filter((v) => {
                  if (seenIds.has(v.id)) return false;
                  seenIds.add(v.id);
                  return true;
                });
                const newSmalls = (pageRes.smallVideos || []).filter((v) => {
                  if (seenIds.has(v.id)) return false;
                  seenIds.add(v.id);
                  return true;
                });
                if (newLongs.length > 0) {
                  setYtVideos((prev) => [...prev, ...newLongs]);
                }
                if (newSmalls.length > 0) {
                  setYtSmallVideos((prev) => [...prev, ...newSmalls]);
                }
                if (newLongs.length === 0 && newSmalls.length === 0) {
                  emptyStreak++;
                } else {
                  emptyStreak = 0;
                }
                const prevToken: string = nextToken;
                nextToken = pageRes.nextPageToken || null;
                setYtNextPageToken(nextToken);
                if (!nextToken || nextToken === prevToken || emptyStreak >= 5) {
                  if (!nextToken) setYtNextPageToken(null);
                  break;
                }
              }
            } catch {
              // Keep already loaded videos cleanly on transient quota/network stop
            } finally {
              if (active) setYtLoadingMore(false);
            }
          }
        })
        .catch((err: any) => {
          if (!active) return;
          setYtChannel(null);
          setLoadError(err?.message || 'Unable to load YouTube channel details.');
          setLoading(false);
        });
    } else if (
      target.source === 'tiktok' ||
      target.source === 'instagram' ||
      target.source === 'facebook' ||
      target.source === 'rednote' ||
      target.source === 'bilibili' ||
      target.source === 'douyin'
    ) {
      setYtChannel(null);
      setYtVideos([]);
      setYtSmallVideos([]);
      setProfile(null);
      setPosts([]);
      setSocialCreator(null);
      setSocialVideos([]);
      setSocialNextCursor(null);
      setSocialLoadingMore(false);
      setSocialFollowing(false);

      Promise.all([
        api.getSocialCreatorProfile({
          source: target.source,
          username: target.username,
          userId: target.userId,
          displayName: target.displayName,
          avatar: target.avatar,
        }),
        api.getFollowedCreators().catch(() => ({ creators: [] })),
      ])
        .then(async ([res, followedRes]) => {
          if (!active) return;
          setSocialCreator(res.creator || null);
          const list = Array.isArray(res.videos) ? res.videos : [];
          setSocialVideos(list);
          list.slice(0, 4).forEach((v) => {
            if (v.videoUrl) warmVideoStreamFast(v.videoUrl);
          });
          const targetUsername = (res.creator?.username || target.username || '').toLowerCase().replace(/^@+/, '');
          const targetId = (res.creator?.id || target.userId || '').toLowerCase();
          const targetName = (res.creator?.displayName || target.displayName || '').toLowerCase();
          const matchedFollow = (followedRes.creators || []).some(
            (c) =>
              c.source === target.source &&
              ((targetId && c.creatorId.toLowerCase() === targetId) ||
                (targetUsername && (c.username || '').toLowerCase().replace(/^@+/, '') === targetUsername) ||
                (targetName && c.displayName.toLowerCase() === targetName))
          );
          setSocialFollowing(matchedFollow);
          setLoading(false);

          // Automatically paginate all remaining creator videos cleanly
          let nextCur: string | null = res.hasMore && res.nextCursor ? String(res.nextCursor) : null;
          setSocialNextCursor(nextCur);
          if (nextCur) {
            setSocialLoadingMore(true);
            const seenSocialIds = new Set(list.map((v) => v.id));
            try {
              let emptyStreak = 0;
              while (active && nextCur) {
                const pageRes = await api.getSocialCreatorProfile({
                  source: target.source as 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin',
                  username: res.creator?.username || target.username,
                  userId: res.creator?.id || target.userId,
                  displayName: res.creator?.displayName || target.displayName,
                  avatar: res.creator?.avatar || target.avatar,
                  cursor: nextCur,
                });
                if (!active) break;
                const incoming = (Array.isArray(pageRes.videos) ? pageRes.videos : []).filter((v) => {
                  if (!v?.id || seenSocialIds.has(v.id)) return false;
                  seenSocialIds.add(v.id);
                  return true;
                });
                if (incoming.length > 0) {
                  setSocialVideos((prev) => [...prev, ...incoming]);
                  emptyStreak = 0;
                } else {
                  emptyStreak++;
                }
                const prevCur: string = nextCur;
                nextCur = pageRes.hasMore && pageRes.nextCursor ? String(pageRes.nextCursor) : null;
                setSocialNextCursor(nextCur);
                if (!nextCur || nextCur === prevCur || emptyStreak >= 5) {
                  if (!nextCur) setSocialNextCursor(null);
                  break;
                }
              }
            } catch {
              // keep loaded videos gracefully
            } finally {
              if (active) setSocialLoadingMore(false);
            }
          }
        })
        .catch((err: any) => {
          if (!active) return;
          setLoadError(err?.message || 'Unable to load creator videos right now.');
          setLoading(false);
        });
    } else if (target.userId) {
      setYtChannel(null);
      setYtVideos([]);
      setYtSmallVideos([]);
      setSocialCreator(null);
      setSocialVideos([]);
      api
        .getUserById(target.userId)
        .then(async (res) => {
          if (!active) return;
          const initialPosts = res.posts || [];
          setProfile(res.user);
          setPosts(initialPosts);
          setIsFollowing(Boolean(res.isFollowing));
          setLoading(false);

          // Automatically fetch ALL uploaded creator posts/videos sequentially across pages without caps
          const targetUid = res.user?.id || target.userId!;
          const seenPostIds = new Set(initialPosts.map((p) => p.id));
          let pageNum = 1;
          let hasMore = true;
          setMlLoadingMore(true);
          try {
            while (active && hasMore) {
              const pageRes = await api.getUserPosts(targetUid, pageNum, 30);
              if (!active) break;
              const freshPosts = (pageRes.posts || []).filter((p) => {
                if (seenPostIds.has(p.id)) return false;
                seenPostIds.add(p.id);
                return true;
              });
              if (freshPosts.length > 0) {
                setPosts((prev) => [...prev, ...freshPosts]);
              }
              hasMore = Boolean(pageRes.hasMore);
              pageNum += 1;
              if (!pageRes.posts || pageRes.posts.length === 0) break;
            }
          } catch {
            // Keep loaded posts cleanly
          } finally {
            if (active) setMlLoadingMore(false);
          }
        })
        .catch((err: any) => {
          if (active) {
            setProfile(null);
            setLoadError(err?.message || 'Unable to load MOTHERLAND profile.');
            setLoading(false);
          }
        });
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [target?.userId, target?.channelId, target?.username, target?.displayName, target?.source]);

  if (!target) return null;

  const isMotherland = target.source === 'motherland';
  const isYouTube = target.source === 'youtube';
  const isExternalSocial = !isMotherland && !isYouTube;
  const displayName = isMotherland
    ? profile?.displayName || target.displayName || 'Creator'
    : isYouTube
      ? ytChannel?.title || target.displayName || 'YouTube Channel'
      : socialCreator?.displayName || target.displayName || target.username || 'Social Creator';
  const avatar = isMotherland
    ? profile?.avatar || target.avatar || ''
    : isYouTube
      ? ytChannel?.avatar || target.avatar || ''
      : socialCreator?.avatar || target.avatar || '';
  const username = isMotherland
    ? profile?.username || target.username || ''
    : isYouTube
      ? ytChannel?.customUrl || ''
      : socialCreator?.username || target.username || '';
  const isSelf = Boolean(currentUser && profile && currentUser.id === profile.id);

  const handleToggleSocialSupport = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (togglingSupport) return;
    const creatorId =
      socialCreator?.id || target.userId || target.username || target.displayName || '';
    if (!creatorId) return;
    setTogglingSupport(true);
    try {
      const res = await api.toggleFollowCreator({
        creatorId,
        source: target.source,
        displayName,
        username: username || undefined,
        avatar: avatar || undefined,
      });
      setSocialFollowing(Boolean(res.isFollowing));
      setCreatorSupportedLocal(
        {
          creatorId,
          source: target.source,
          displayName,
          username: username || undefined,
          avatar: avatar || undefined,
        },
        Boolean(res.isFollowing)
      );
      onSupportChanged?.();
    } catch {
      // ignore transient errors
    } finally {
      setTogglingSupport(false);
    }
  };

  const handleToggleMotherlandSupport = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (!isMotherland || !target.userId || togglingSupport) return;
    setTogglingSupport(true);
    try {
      const res = await api.toggleFollow(target.userId);
      setIsFollowing(Boolean(res.isFollowing));
      setCreatorSupportedLocal(
        {
          creatorId: target.userId,
          source: 'motherland',
          displayName,
          username: username || undefined,
          avatar: avatar || undefined,
        },
        Boolean(res.isFollowing)
      );
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              followersCount:
                typeof res.targetFollowersCount === 'number'
                  ? res.targetFollowersCount
                  : Math.max(0, prev.followersCount + (res.isFollowing ? 1 : -1)),
            }
          : prev
      );
      onSupportChanged?.();
    } catch {
      // ignore
    } finally {
      setTogglingSupport(false);
    }
  };

  const handleToggleYouTubeSupport = async () => {
    const channelId = ytChannel?.id || target.channelId || target.userId;
    if (!channelId || togglingSupport) return;
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setTogglingSupport(true);
    setYtNotice('');
    try {
      const res = await api.toggleFollowCreator({
        creatorId: channelId,
        source: 'youtube',
        displayName: ytChannel?.title || target.displayName || 'YouTube Creator',
        username: (ytChannel?.customUrl || target.username || '').replace(/^@+/, ''),
        avatar: ytChannel?.avatar || target.avatar || '',
        channelId,
      });
      setYtSubscribed(Boolean(res.isFollowing));
      setCreatorSupportedLocal(
        {
          creatorId: channelId,
          source: 'youtube',
          displayName: ytChannel?.title || target.displayName || 'YouTube Creator',
          username: (ytChannel?.customUrl || target.username || '').replace(/^@+/, ''),
          avatar: ytChannel?.avatar || target.avatar || '',
          channelId,
        },
        Boolean(res.isFollowing)
      );
      onSupportChanged?.();
      // Optional best-effort silent YouTube sync if user happens to have YouTube OAuth active
      api
        .subscribeYouTubeChannel(channelId, res.isFollowing ? 'subscribe' : 'unsubscribe')
        .catch(() => {});
    } catch (err: any) {
      setYtNotice(err?.message || 'Unable to update Support status right now.');
    } finally {
      setTogglingSupport(false);
    }
  };

  const toShortVideo = (v: LongVideo & { durationSeconds?: number }): ShortVideo => ({
    id: v.id,
    source: 'youtube',
    youtubeId: v.youtubeId,
    videoUrl: '',
    thumbnailUrl: v.thumbnailUrl,
    title: v.title,
    caption: v.description,
    durationSeconds: v.durationSeconds || 60,
    aspectRatio: '9:16',
    hashtags: ['SmallVideo'],
    creator: {
      id: ytChannel?.id || target.channelId || v.channel.id,
      name: ytChannel?.title || v.channel.title,
      username: (ytChannel?.customUrl || v.channel.title || 'creator').replace(/^@/, ''),
      avatar: ytChannel?.avatar || v.channel.avatar,
      isVerified: true,
      isFollowing: ytSubscribed,
    },
    stats: {
      likes: v.stats?.likes || 0,
      comments: v.stats?.comments || 0,
      shares: 0,
      views: v.stats?.views || 0,
    },
    createdAt: v.publishedAt || 'Recently',
  });

  const activeYouTubeList = ytActiveTab === 'small' ? ytSmallVideos : ytVideos;

  return (
    <div
      data-testid="creator-profile-modal"
      className="fixed inset-0 z-[92] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88dvh] rounded-t-3xl sm:rounded-3xl ml-glass-elevated border border-amber-400/25 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-amber-400/25 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {isMotherland ? (
              <Shield className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
            ) : target.source === 'tiktok' ? (
              <Music2 className="w-4 h-4 text-pink-400 shrink-0" />
            ) : target.source === 'instagram' ? (
              <Camera className="w-4 h-4 text-amber-400 shrink-0" />
            ) : target.source === 'facebook' ? (
              <Globe className="w-4 h-4 text-blue-400 shrink-0" />
            ) : target.source === 'rednote' ? (
              <BookOpen className="w-4 h-4 text-rose-400 shrink-0" />
            ) : target.source === 'bilibili' ? (
              <Tv className="w-4 h-4 text-sky-400 shrink-0" />
            ) : target.source === 'douyin' ? (
              <Flame className="w-4 h-4 text-cyan-300 shrink-0" />
            ) : (
              <Youtube className="w-4 h-4 text-red-500 shrink-0" />
            )}
            <span className="text-sm font-extrabold text-[var(--text-primary)] truncate">
              {isMotherland
                ? 'MOTHERLAND Creator'
                : target.source === 'tiktok'
                  ? 'TikTok Creator'
                  : target.source === 'instagram'
                    ? 'Instagram Creator'
                    : target.source === 'facebook'
                      ? 'Facebook Creator'
                      : target.source === 'rednote'
                        ? 'RedNote Creator'
                        : target.source === 'bilibili'
                          ? 'Bilibili UP Creator'
                          : target.source === 'douyin'
                            ? 'Douyin Creator'
                            : 'YouTube Channel'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close creator profile"
            className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
              <span className="text-xs text-[var(--text-secondary)]">
                {isMotherland
                  ? 'Loading MOTHERLAND profile...'
                  : isYouTube
                    ? 'Loading live YouTube channel...'
                    : 'Loading creator profile & videos...'}
              </span>
            </div>
          ) : (
            <>
              {/* Channel Banner for YouTube or Cover Banner for Facebook */}
              {!isMotherland && ytChannel?.bannerUrl && (
                <div className="h-24 sm:h-28 w-full rounded-2xl overflow-hidden bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)]">
                  <img src={ytChannel.bannerUrl} alt={displayName} className="w-full h-full object-cover" />
                </div>
              )}

              {target.source === 'facebook' && (
                <div className="relative mb-7">
                  <div className="h-28 sm:h-32 w-full rounded-2xl overflow-hidden bg-gradient-to-r from-blue-600/35 via-sky-500/25 to-indigo-700/35 border border-blue-500/25 relative">
                    {avatar && (
                      <img
                        src={avatar}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover blur-md scale-110 opacity-45"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                    <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-blue-600/90 text-white text-[10px] font-bold">
                      Facebook Profile
                    </span>
                  </div>
                  <div className="absolute -bottom-6 left-4 flex items-end gap-3">
                    {avatar ? (
                      <img
                        src={avatar}
                        alt={displayName}
                        referrerPolicy="no-referrer"
                        className="w-20 h-20 rounded-full object-cover border-4 border-[var(--bg-surface)] shadow-lg bg-[var(--bg-surface-alt)]"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-full bg-blue-600 border-4 border-[var(--bg-surface)] flex items-center justify-center text-2xl font-extrabold text-white shadow-lg">
                        {displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Platform-Authentic Creator Profile Headers */}
              {target.source === 'tiktok' ? (
                <div className="flex flex-col items-center text-center pt-1 pb-2 space-y-3">
                  <div className="relative">
                    {avatar ? (
                      <img
                        src={avatar}
                        alt={displayName}
                        referrerPolicy="no-referrer"
                        className="w-24 h-24 rounded-full object-cover border-2 border-pink-500/60 shadow-lg"
                      />
                    ) : (
                      <div className="w-24 h-24 rounded-full bg-gradient-to-br from-pink-500/30 to-cyan-500/30 border-2 border-pink-500/50 flex items-center justify-center text-2xl font-extrabold text-[var(--text-primary)]">
                        {displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    {socialCreator?.isVerified && (
                      <span className="absolute bottom-0.5 right-0.5 w-6 h-6 rounded-full bg-sky-500 text-white border-2 border-[var(--bg-surface)] flex items-center justify-center text-[11px] font-bold">
                        ✓
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <h3 className="font-extrabold text-lg text-[var(--text-primary)]">{displayName}</h3>
                      <SupportButton
                        creatorId={socialCreator?.id || target.userId || target.username || displayName}
                        source={target.source}
                        displayName={displayName}
                        username={username}
                        avatar={avatar}
                        externalSupported={socialFollowing}
                        onAfterToggle={(next) => {
                          setSocialFollowing(next);
                          onSupportChanged?.();
                        }}
                        size="sm"
                      />
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] font-semibold mt-0.5">
                      {username ? (username.startsWith('@') ? username : `@${username}`) : displayName}
                    </p>
                  </div>

                  <div className="flex items-center justify-center gap-6 py-1 tabular-nums">
                    <div>
                      <span className="block text-sm font-extrabold text-[var(--text-primary)]">
                        {(socialCreator?.followingCount || 0).toLocaleString()}
                      </span>
                      <span className="text-[11px] text-[var(--text-secondary)]">Following</span>
                    </div>
                    <div className="w-px h-6 bg-[var(--border-subtle)]" />
                    <div>
                      <span className="block text-sm font-extrabold text-[var(--text-primary)]">
                        {(socialCreator?.followerCount || 0).toLocaleString()}
                      </span>
                      <span className="text-[11px] text-[var(--text-secondary)]">Followers</span>
                    </div>
                    <div className="w-px h-6 bg-[var(--border-subtle)]" />
                    <div>
                      <span className="block text-sm font-extrabold text-[var(--text-primary)]">
                        {(socialCreator?.heartCount || 0).toLocaleString()}
                      </span>
                      <span className="text-[11px] text-[var(--text-secondary)]">Likes</span>
                    </div>
                  </div>
                </div>
              ) : target.source === 'instagram' ? (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center gap-4">
                    <div className="p-[2.5px] rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 shrink-0">
                      <div className="p-0.5 rounded-full bg-[var(--bg-surface)]">
                        {avatar ? (
                          <img
                            src={avatar}
                            alt={displayName}
                            referrerPolicy="no-referrer"
                            className="w-20 h-20 rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-20 h-20 rounded-full bg-[var(--bg-surface-alt)] flex items-center justify-center text-xl font-extrabold text-[var(--text-primary)]">
                            {displayName.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex-1 grid grid-cols-3 gap-2 text-center tabular-nums">
                      <div>
                        <span className="block text-sm font-extrabold text-[var(--text-primary)]">
                          {(socialCreator?.videoCount ?? socialVideos.length).toLocaleString()}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">Reels</span>
                      </div>
                      <div>
                        <span className="block text-sm font-extrabold text-[var(--text-primary)]">
                          {(socialCreator?.followerCount || 0).toLocaleString()}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">Followers</span>
                      </div>
                      <div>
                        <span className="block text-sm font-extrabold text-[var(--text-primary)]">
                          {(socialCreator?.followingCount || 0).toLocaleString()}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">Following</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="font-extrabold text-base text-[var(--text-primary)]">{displayName}</h3>
                      {socialCreator?.isVerified && (
                        <span className="w-4 h-4 rounded-full bg-sky-500 text-white flex items-center justify-center text-[9px] font-bold">
                          ✓
                        </span>
                      )}
                      <SupportButton
                        creatorId={socialCreator?.id || target.userId || target.username || displayName}
                        source={target.source}
                        displayName={displayName}
                        username={username}
                        avatar={avatar}
                        externalSupported={socialFollowing}
                        onAfterToggle={(next) => {
                          setSocialFollowing(next);
                          onSupportChanged?.();
                        }}
                        size="sm"
                      />
                    </div>
                    {username && (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {username.startsWith('@') ? username : `@${username}`}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                /* Standard / Facebook / YouTube / MOTHERLAND Identity Header */
                <div className="flex items-center gap-3.5">
                  {target.source !== 'facebook' &&
                    (avatar ? (
                      <img
                        src={avatar}
                        alt={displayName}
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 rounded-2xl object-cover border border-[var(--border-subtle)] flex-shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] flex items-center justify-center text-lg font-extrabold text-[var(--text-primary)] flex-shrink-0">
                        {displayName.slice(0, 1).toUpperCase()}
                      </div>
                    ))}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="font-extrabold text-base text-[var(--text-primary)] truncate">
                        {displayName}
                      </h3>
                      {(profile?.isVerified || socialCreator?.isVerified) && (
                        <span className="w-4 h-4 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] flex items-center justify-center text-[9px] font-bold">
                          ✓
                        </span>
                      )}
                      {!isSelf && (
                        <SupportButton
                          creatorId={
                            isYouTube
                              ? ytChannel?.id || target.channelId || target.userId || displayName
                              : target.userId || socialCreator?.id || target.username || displayName
                          }
                          source={target.source}
                          displayName={displayName}
                          username={username}
                          avatar={avatar}
                          channelId={isYouTube ? ytChannel?.id || target.channelId : undefined}
                          externalSupported={
                            isMotherland
                              ? isFollowing
                              : isYouTube
                                ? ytSubscribed
                                : socialFollowing
                          }
                          onAfterToggle={(next) => {
                            if (isMotherland) setIsFollowing(next);
                            else if (isYouTube) setYtSubscribed(next);
                            else setSocialFollowing(next);
                            onSupportChanged?.();
                          }}
                          size="sm"
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap mt-0.5">
                      {username && (
                        <span className="text-xs text-[var(--text-secondary)] truncate">
                          {username.startsWith('@') ? username : `@${username}`}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          isMotherland
                            ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary-border)]'
                            : target.source === 'facebook'
                              ? 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                              : target.source === 'rednote'
                                ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                                : target.source === 'bilibili'
                                  ? 'bg-sky-500/10 text-sky-400 border-sky-500/30'
                                  : target.source === 'douyin'
                                    ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                                    : 'bg-red-500/10 text-red-400 border-red-500/30'
                        }`}
                      >
                        {isMotherland
                          ? 'MOTHERLAND Creator'
                          : target.source === 'facebook'
                            ? 'Facebook Creator'
                            : target.source === 'rednote'
                              ? 'RedNote Creator'
                              : target.source === 'bilibili'
                                ? 'Bilibili Creator'
                                : target.source === 'douyin'
                                  ? 'Douyin Creator'
                                  : 'YouTube Channel'}
                      </span>
                    </div>

                    {isMotherland && profile ? (
                      <p className="text-xs text-[var(--text-muted)] mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                          {profile.followersCount.toLocaleString()} Supporters
                        </span>
                        <span>·</span>
                        <span>{profile.followingCount.toLocaleString()} Supporting</span>
                        <span>·</span>
                        <span>{profile.friendsCount.toLocaleString()} Friends</span>
                      </p>
                    ) : isExternalSocial ? (
                      <p className="text-xs text-[var(--text-muted)] mt-1.5 tabular-nums">
                        {socialCreator?.followerCount
                          ? `${socialCreator.followerCount.toLocaleString()} Followers`
                          : target.subscriberCount || 'Social Creator'}
                        {(socialCreator?.videoCount || socialVideos.length) > 0
                          ? ` · ${(socialCreator?.videoCount || socialVideos.length).toLocaleString()} videos`
                          : ''}
                      </p>
                    ) : (
                      <p className="text-xs text-[var(--text-muted)] mt-1.5 tabular-nums">
                        {ytChannel?.subscriberCount || target.subscriberCount || 'YouTube Creator'}
                        {ytChannel?.videoCount ? ` · ${ytChannel.videoCount.toLocaleString()} videos` : ''}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {loadError && (
                <div className="p-3 rounded-2xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 text-xs text-[var(--danger)] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{loadError}</span>
                </div>
              )}

              {(isMotherland ? profile?.bio : isYouTube ? ytChannel?.description : socialCreator?.bio) && (
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed p-3 rounded-2xl ml-floating-tile whitespace-pre-wrap line-clamp-4">
                  {isMotherland ? profile?.bio : isYouTube ? ytChannel?.description : socialCreator?.bio}
                </p>
              )}

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {isMotherland && !isSelf && target.userId && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleMotherlandSupport}
                      disabled={togglingSupport}
                      className={`flex-1 min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        isFollowing
                          ? 'ml-flame-box-active'
                          : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)]'
                      }`}
                    >
                      {isFollowing ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                      <span>{isFollowing ? 'Supporting ✓' : 'Support'}</span>
                    </button>

                    {onOpenChatWithUser && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenChatWithUser(target.userId!);
                        }}
                        className="min-h-[42px] px-4 rounded-xl ml-glass text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                        <span>Message</span>
                      </button>
                    )}
                  </>
                )}

                {isYouTube && (ytChannel?.id || target.channelId) && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleYouTubeSupport}
                      disabled={togglingSupport}
                      className={`flex-1 min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        ytSubscribed
                          ? 'ml-flame-box-active'
                          : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)]'
                      }`}
                    >
                      {togglingSupport ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : ytSubscribed ? (
                        <UserCheck className="w-4 h-4" />
                      ) : (
                        <UserPlus className="w-4 h-4" />
                      )}
                      <span>{ytSubscribed ? 'Supporting ✓' : 'Support'}</span>
                    </button>

                    <a
                      href={
                        ytChannel?.url ||
                        `https://www.youtube.com/channel/${encodeURIComponent(ytChannel?.id || target.channelId || '')}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>YouTube</span>
                    </a>
                  </>
                )}

                {isExternalSocial && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleSocialSupport}
                      className={`flex-1 min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                        socialFollowing
                          ? 'ml-flame-box-active'
                          : target.source === 'facebook'
                            ? 'bg-blue-600 hover:bg-blue-500 text-white'
                            : target.source === 'tiktok'
                              ? 'bg-pink-600 hover:bg-pink-500 text-white'
                              : target.source === 'bilibili'
                                ? 'bg-sky-600 hover:bg-sky-500 text-white'
                                : target.source === 'rednote'
                                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                  : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)]'
                      }`}
                    >
                      {socialFollowing ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                      <span>{socialFollowing ? 'Supporting ✓' : 'Support'}</span>
                    </button>

                    {socialCreator?.profileUrl && (
                      <a
                        href={socialCreator.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] px-3.5 rounded-xl ml-glass-chip text-xs font-bold text-[var(--text-primary)] flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>
                          {target.source === 'tiktok'
                            ? 'TikTok'
                            : target.source === 'instagram'
                              ? 'Instagram'
                              : target.source === 'facebook'
                                ? 'Facebook'
                                : target.source === 'rednote'
                                  ? 'RedNote'
                                  : target.source === 'bilibili'
                                    ? 'Bilibili'
                                    : 'Douyin'}
                        </span>
                      </a>
                    )}
                  </>
                )}
              </div>

              {ytNotice && (
                <div className="p-3 rounded-2xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-xs text-[var(--accent-gold)] space-y-1.5">
                  <p>{ytNotice}</p>
                </div>
              )}

              {/* External Social Creator Stats & Clickable Video Library (TikTok, Instagram, Facebook, RedNote, Bilibili, Douyin) */}
              {isExternalSocial && (
                <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                  {(target.source === 'facebook' ||
                    target.source === 'bilibili' ||
                    target.source === 'rednote' ||
                    target.source === 'douyin') && (
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2.5 rounded-xl ml-floating-tile">
                        <span className="text-sm font-extrabold text-[var(--text-primary)] block tabular-nums">
                          {(socialCreator?.videoCount ?? socialVideos.length).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-[var(--text-secondary)]">Videos</span>
                      </div>
                      <div className="p-2.5 rounded-xl ml-floating-tile">
                        <span className="text-sm font-extrabold text-[var(--text-primary)] block tabular-nums">
                          {(socialCreator?.followerCount || 0).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-[var(--text-secondary)]">Followers</span>
                      </div>
                      <div className="p-2.5 rounded-xl ml-floating-tile">
                        <span className="text-sm font-extrabold text-[var(--text-primary)] block tabular-nums">
                          {(socialCreator?.heartCount || 0).toLocaleString()}
                        </span>
                        <span className="text-[10px] text-[var(--text-secondary)]">Likes</span>
                      </div>
                    </div>
                  )}

                  {socialVideos.length > 0 && (
                    <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                      <h4 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                        <Film className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                        <span>
                          {target.source === 'instagram' ? 'Reels & Videos' : 'Videos'} ({socialVideos.length}
                          {socialCreator?.videoCount && socialCreator.videoCount > socialVideos.length
                            ? ` of ${socialCreator.videoCount.toLocaleString()}`
                            : ''}
                          )
                        </span>
                      </h4>
                    </div>
                  )}

                  {socialVideos.length === 0 ? (
                    socialCreator?.profileUrl ? (
                      <a
                        href={socialCreator.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl ml-floating-tile hover:border-amber-400/50 text-xs font-bold text-[var(--text-primary)] flex items-center justify-center gap-2 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4 text-[var(--accent-primary)]" />
                        <span>
                          View full library on{' '}
                          {target.source === 'tiktok'
                            ? 'TikTok'
                            : target.source === 'instagram'
                              ? 'Instagram'
                              : target.source === 'facebook'
                                ? 'Facebook'
                                : target.source === 'rednote'
                                  ? 'RedNote'
                                  : target.source === 'bilibili'
                                    ? 'Bilibili'
                                    : 'Douyin'}
                        </span>
                      </a>
                    ) : null
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {socialVideos.map((vid, idx) => (
                        <button
                          key={vid.id}
                          type="button"
                          onMouseEnter={() => {
                            if (vid.videoUrl) warmVideoStreamFast(vid.videoUrl);
                          }}
                          onTouchStart={() => {
                            if (vid.videoUrl) warmVideoStreamFast(vid.videoUrl);
                          }}
                          onClick={() => {
                            if (vid.videoUrl) warmVideoStreamFast(vid.videoUrl);
                            const shortsList: ShortVideo[] = socialVideos.map((item) => ({
                              id: item.id,
                              source: item.source,
                              videoUrl: item.videoUrl,
                              thumbnailUrl: item.thumbnailUrl,
                              title: item.title,
                              caption: item.title,
                              durationSeconds: item.durationSeconds || 24,
                              aspectRatio: item.aspectRatio === '16:9' ? '16:9' : '9:16',
                              hashtags: [item.source],
                              creator: {
                                id: socialCreator?.id || target.userId || displayName,
                                name: displayName,
                                username: (username || displayName).replace(/^@/, ''),
                                avatar,
                                isVerified: Boolean(socialCreator?.isVerified),
                                isFollowing: socialFollowing,
                              },
                              stats: {
                                likes: item.likes || 0,
                                comments: item.comments || 0,
                                shares: item.shares || 0,
                                views: item.views || 0,
                              },
                              createdAt: item.createdAt,
                            }));
                            if ((vid.durationSeconds || 0) > 120 && onPlayVideo) {
                              onClose();
                              onPlayVideo({
                                id: vid.id,
                                source: vid.source,
                                videoUrl: vid.videoUrl,
                                thumbnailUrl: vid.thumbnailUrl,
                                title: vid.title,
                                description: vid.title,
                                duration: vid.duration,
                                channel: {
                                  id: socialCreator?.id || target.userId || displayName,
                                  title: displayName,
                                  avatar,
                                  isVerified: Boolean(socialCreator?.isVerified),
                                },
                                stats: {
                                  views: vid.views || 0,
                                  likes: vid.likes || 0,
                                  comments: vid.comments || 0,
                                },
                                publishedAt: 'Recently',
                              });
                            } else if (onPlayShort) {
                              onClose();
                              onPlayShort(shortsList, idx);
                            } else if (onPlayVideo) {
                              onClose();
                              onPlayVideo({
                                id: vid.id,
                                source: vid.source,
                                videoUrl: vid.videoUrl,
                                thumbnailUrl: vid.thumbnailUrl,
                                title: vid.title,
                                description: vid.title,
                                duration: vid.duration,
                                channel: {
                                  id: socialCreator?.id || target.userId || displayName,
                                  title: displayName,
                                  avatar,
                                  isVerified: Boolean(socialCreator?.isVerified),
                                },
                                stats: {
                                  views: vid.views || 0,
                                  likes: vid.likes || 0,
                                  comments: vid.comments || 0,
                                },
                                publishedAt: 'Recently',
                              });
                            }
                          }}
                          className={`group relative ${
                            vid.aspectRatio === '16:9' ? 'aspect-video' : 'aspect-[9/14]'
                          } rounded-2xl overflow-hidden bg-black ml-floating-tile hover:border-amber-400/50 text-left cursor-pointer`}
                        >
                          {vid.thumbnailUrl ? (
                            <img
                              src={vid.thumbnailUrl}
                              alt={vid.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center">
                              <Film className="w-7 h-7 text-white/40" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-transparent" />
                          <span className="absolute top-2 right-2 w-7 h-7 rounded-full ml-glass-icon-dark flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                          </span>
                          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-white font-mono tabular-nums">
                            {vid.duration}
                          </span>
                          <div className="absolute inset-x-0 bottom-0 p-2 space-y-0.5">
                            <p className="text-[11px] font-bold text-white line-clamp-2 leading-tight">
                              {vid.title}
                            </p>
                            {vid.views > 0 && (
                              <p className="text-[10px] text-white/75 tabular-nums">
                                {vid.views.toLocaleString()} views
                              </p>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {(socialLoadingMore || socialNextCursor) && (
                    <div className="pt-2 flex justify-center">
                      {socialLoadingMore ? (
                        <div className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] py-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                          <span>Loading full creator video library...</span>
                        </div>
                      ) : socialNextCursor ? (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!socialNextCursor || socialLoadingMore) return;
                            setSocialLoadingMore(true);
                            try {
                              const pageRes = await api.getSocialCreatorProfile({
                                source: target.source as 'tiktok' | 'instagram' | 'facebook' | 'rednote' | 'bilibili' | 'douyin',
                                username: socialCreator?.username || target.username,
                                userId: socialCreator?.id || target.userId,
                                displayName: socialCreator?.displayName || target.displayName,
                                avatar: socialCreator?.avatar || target.avatar,
                                cursor: socialNextCursor,
                              });
                              const seen = new Set(socialVideos.map((v) => v.id));
                              const incoming = (Array.isArray(pageRes.videos) ? pageRes.videos : []).filter(
                                (v) => v?.id && !seen.has(v.id)
                              );
                              if (incoming.length > 0) setSocialVideos((prev) => [...prev, ...incoming]);
                              setSocialNextCursor(pageRes.hasMore && pageRes.nextCursor ? String(pageRes.nextCursor) : null);
                            } catch {
                              // keep loaded videos cleanly
                            } finally {
                              setSocialLoadingMore(false);
                            }
                          }}
                          className="w-full min-h-[38px] rounded-xl ml-glass-chip text-xs font-bold text-[var(--text-primary)] hover:border-amber-400/50"
                        >
                          Load More Videos
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              )}

              {/* MOTHERLAND Creator Stats & Clickable Video / Media Posts */}
              {isMotherland && profile && (
                <>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-xl ml-floating-tile">
                      <span className="text-sm font-extrabold text-[var(--text-primary)] block tabular-nums">
                        {(profile.postsCount ?? posts.length).toLocaleString()}
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">Posts</span>
                    </div>
                    <div className="p-2.5 rounded-xl ml-floating-tile">
                      <span className="text-sm font-extrabold text-[var(--text-primary)] block tabular-nums">
                        {(profile.videosCount ?? 0).toLocaleString()}
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">Videos</span>
                    </div>
                    <div className="p-2.5 rounded-xl ml-floating-tile">
                      <span className="text-sm font-extrabold text-[var(--text-primary)] block tabular-nums">
                        {(profile.smallVideosCount ?? 0).toLocaleString()}
                      </span>
                      <span className="text-[10px] text-[var(--text-secondary)]">Small Videos</span>
                    </div>
                  </div>

                  {posts.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                          Posts & Videos ({posts.length})
                        </h4>
                        {mlLoadingMore && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                        )}
                      </div>
                      <div className="space-y-2">
                        {posts.map((p) => {
                          const isPlayable = p.mediaType === 'video' && Boolean(p.mediaUrl);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={!isPlayable}
                              onClick={() => {
                                if (!isPlayable) return;
                                const videoPosts = posts.filter((x) => x.mediaType === 'video' && Boolean(x.mediaUrl));
                                const idx = Math.max(0, videoPosts.findIndex((x) => x.id === p.id));
                                if (onPlayShort && videoPosts.length > 0) {
                                  const shortsList: ShortVideo[] = videoPosts.map((vp) => ({
                                    id: vp.id,
                                    source: 'motherland',
                                    videoUrl: vp.mediaUrl || '',
                                    thumbnailUrl: vp.thumbnailUrl || '',
                                    title: vp.content || 'Video',
                                    caption: vp.content || '',
                                    durationSeconds: 30,
                                    aspectRatio: vp.mediaAspectRatio === '9:16' ? '9:16' : '16:9',
                                    hashtags: vp.hashtags || [],
                                    creator: {
                                      id: profile.id,
                                      name: profile.displayName,
                                      username: profile.username,
                                      avatar: profile.avatar,
                                      isVerified: profile.isVerified,
                                      isFollowing,
                                    },
                                    stats: {
                                      likes: vp.stats.likes,
                                      comments: vp.stats.comments,
                                      shares: vp.stats.shares,
                                      views: vp.stats.views || 0,
                                    },
                                    createdAt: vp.createdAt,
                                  }));
                                  onClose();
                                  onPlayShort(shortsList, idx);
                                } else if (onPlayVideo && p.mediaUrl) {
                                  onClose();
                                  onPlayVideo({
                                    id: p.id,
                                    source: 'motherland',
                                    videoUrl: p.mediaUrl,
                                    thumbnailUrl: p.thumbnailUrl || '',
                                    title: p.content || 'Video',
                                    description: p.content || '',
                                    duration: p.videoDuration || '0:30',
                                    channel: {
                                      id: profile.id,
                                      title: profile.displayName,
                                      avatar: profile.avatar,
                                      isVerified: profile.isVerified,
                                    },
                                    stats: {
                                      views: p.stats.views || 0,
                                      likes: p.stats.likes,
                                      comments: p.stats.comments,
                                    },
                                    publishedAt: new Date(p.createdAt).toLocaleDateString(),
                                  });
                                }
                              }}
                              className={`w-full text-left p-3 rounded-2xl ml-floating-tile flex gap-3 items-center ${
                                isPlayable ? 'hover:border-amber-400/50 cursor-pointer' : 'cursor-default'
                              }`}
                            >
                              {isPlayable && (
                                <div className="relative w-20 aspect-video rounded-xl overflow-hidden bg-black shrink-0 flex items-center justify-center">
                                  {p.thumbnailUrl ? (
                                    <img src={p.thumbnailUrl} alt={p.content} className="w-full h-full object-cover" />
                                  ) : null}
                                  <span className="absolute inset-0 bg-black/35 flex items-center justify-center text-white">
                                    <Play className="w-4 h-4 fill-current" />
                                  </span>
                                </div>
                              )}
                              <div className="flex-1 min-w-0 space-y-1">
                                <p className="text-xs text-[var(--text-primary)] line-clamp-2">
                                  {p.content || 'Media post'}
                                </p>
                                <p className="text-[10px] text-[var(--text-muted)]">
                                  {new Date(p.createdAt).toLocaleDateString()} · {p.stats.likes} reactions
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* YouTube Channel Videos & Small Video Tabs */}
              {!isMotherland && ytChannel && (
                <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setYtActiveTab('videos')}
                      className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                        ytActiveTab === 'videos'
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border-amber-400/50'
                          : 'ml-glass-chip text-[var(--text-secondary)]'
                      }`}
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Videos ({ytVideos.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setYtActiveTab('small')}
                      className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                        ytActiveTab === 'small'
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border-amber-400/50'
                          : 'ml-glass-chip text-[var(--text-secondary)]'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>Small Video ({ytSmallVideos.length})</span>
                    </button>
                  </div>

                  {activeYouTubeList.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[var(--text-secondary)] rounded-2xl ml-floating-tile">
                      No public {ytActiveTab === 'small' ? 'Small Videos' : 'videos'} returned for this channel.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {activeYouTubeList.map((vid, idx) => (
                        <button
                          key={vid.id}
                          type="button"
                          onClick={() => {
                            if (ytActiveTab === 'small' && onPlayShort) {
                              const shortsList = ytSmallVideos.map(toShortVideo);
                              onClose();
                              onPlayShort(shortsList, idx);
                            } else if (onPlayVideo) {
                              onClose();
                              onPlayVideo(vid);
                            }
                          }}
                          className="w-full text-left flex gap-3 p-2 rounded-2xl ml-floating-tile hover:border-amber-400/50 transition-colors cursor-pointer group"
                        >
                          <div className="relative w-32 aspect-video rounded-xl overflow-hidden bg-black shrink-0">
                            {vid.thumbnailUrl ? (
                              <img
                                src={vid.thumbnailUrl}
                                alt={vid.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                            ) : null}
                            <div className="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                              <Play className="w-5 h-5 text-white fill-current" />
                            </div>
                            <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] text-white font-mono tabular-nums">
                              {vid.duration}
                            </span>
                          </div>
                          <div className="flex-1 min-w-0 py-0.5">
                            <h5 className="text-xs font-bold text-[var(--text-primary)] line-clamp-2 leading-snug group-hover:text-[var(--accent-primary)]">
                              {vid.title}
                            </h5>
                            <p className="text-[11px] text-[var(--text-muted)] mt-1 tabular-nums">
                              {(vid.stats?.views || 0).toLocaleString()} views · {vid.publishedAt}
                            </p>
                          </div>
                        </button>
                      ))}

                      {(ytLoadingMore || ytNextPageToken) && (
                        <div className="pt-1 flex justify-center">
                          {ytLoadingMore ? (
                            <div className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] py-2">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)]" />
                              <span>Loading full video library...</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                const cid = ytChannel?.id || target.channelId || target.userId || '';
                                if (!cid || !ytNextPageToken) return;
                                setYtLoadingMore(true);
                                try {
                                  const pageRes = await api.getYouTubeChannel(cid, ytNextPageToken);
                                  const existingIds = new Set([
                                    ...ytVideos.map((v) => v.id),
                                    ...ytSmallVideos.map((v) => v.id),
                                  ]);
                                  const moreLong = (pageRes.videos || []).filter((v) => !existingIds.has(v.id));
                                  const moreSmall = (pageRes.smallVideos || []).filter((v) => !existingIds.has(v.id));
                                  if (moreLong.length > 0) setYtVideos((prev) => [...prev, ...moreLong]);
                                  if (moreSmall.length > 0) setYtSmallVideos((prev) => [...prev, ...moreSmall]);
                                  setYtNextPageToken(pageRes.nextPageToken || null);
                                } catch {
                                  // ignore transient error
                                } finally {
                                  setYtLoadingMore(false);
                                }
                              }}
                              className="w-full min-h-[38px] rounded-xl ml-glass-chip text-xs font-bold text-[var(--text-primary)] hover:border-amber-400/50"
                            >
                              Load More Videos
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
