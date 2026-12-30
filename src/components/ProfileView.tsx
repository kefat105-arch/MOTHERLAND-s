import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  Edit3,
  MapPin,
  Briefcase,
  Globe,
  Calendar,
  Grid,
  Film,
  Flame,
  Bookmark,
  Users,
  Activity,
  SlidersHorizontal,
  MoreVertical,
  Loader2,
  Crown,
  LogOut,
  LogIn,
  UserPlus,
  X,
  Camera,
  Bell,
  Play,
  Smartphone,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Volume2,
  VolumeX,
  ChevronDown,
  Link2,
  Plus,
  ExternalLink,
} from 'lucide-react';
import { api } from '../api';
import { serverlessInteractionsEngine } from '../services/motherland/serverlessInteractionsEngine';
import {
  COUNTRY_OPTIONS,
  normalizeCountryCode,
  setStoredUserCountry,
} from '../services/countryCatalog';
import { syncTranslationLangWithCountry } from '../services/translationService';
import { TranslatableText } from './common/ExpandableTranslatableText';
import {
  SUPPORT_CHANGED_EVENT,
  syncFollowedCreatorsIntoSupportState,
} from '../services/supportState';
import {
  isGlobalSoundMuted,
  setGlobalSoundMuted,
  previewMotherlandRingtone,
  playNotificationChime,
  subscribeSoundState,
} from '../utils/motherlandSoundEngine';
import type {
  UserProfile,
  PlatformSource,
  Post,
  ShortVideo,
  LongVideo,
  SavedVideoItem,
  UserPrivacySettings,
  NotificationPreferences,
  DeviceSessionInfo,
  FollowedCreatorRecord,
} from '../types';
import { PostCard } from './PostCard';
import { useBackHandler } from '../hooks/useBackNavigation';

interface ProfileViewProps {
  currentUser: UserProfile | null;
  userPosts: Post[];
  userShorts: ShortVideo[];
  userLongVideos: LongVideo[];
  onProfileUpdated: (updatedUser: UserProfile) => void;
  onOpenPlatformHub: () => void;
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
  onReact: (postId: string, reaction: any) => void;
  onToggleSave: (postId: string) => void;
  onSharePost?: (postId: string) => Promise<void> | void;
  onDeletePost: (postId: string) => void;
  onEditPost?: (postId: string, content: string, audience?: Post['audience']) => Promise<void> | void;
  onReportPost?: (postId: string, reason: string) => Promise<void> | void;
  onBlockUser?: (userId: string) => Promise<void> | void;
  onOpenCreator?: (creator: {
    id: string;
    name: string;
    username?: string;
    avatar?: string;
    source?: PlatformSource;
    channelId?: string;
  }) => void;
  onOpenAuthModal?: () => void;
  onLogout?: () => void;
  onAccountDeleted?: () => void;
  onSwitchAccount?: (account: UserProfile) => void;
  onPlaySavedVideo?: (video: SavedVideoItem) => void;
}

type ProfileTab =
  | 'posts'
  | 'about'
  | 'photos'
  | 'videos'
  | 'shorts'
  | 'friends'
  | 'followers'
  | 'following'
  | 'saved'
  | 'activity'
  | 'settings';

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  userPosts,
  userShorts,
  userLongVideos,
  onProfileUpdated,
  onOpenPlatformHub,
  onOpenComments,
  onReact,
  onToggleSave,
  onSharePost,
  onDeletePost,
  onEditPost,
  onReportPost,
  onBlockUser,
  onOpenCreator,
  onOpenAuthModal,
  onLogout,
  onAccountDeleted,
  onSwitchAccount,
  onPlaySavedVideo,
}) => {
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [isEditing, setIsEditing] = useState(false);
  const [accountNotice, setAccountNotice] = useState('');
  const [activeSessions, setActiveSessions] = useState<DeviceSessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [loggingOutDevices, setLoggingOutDevices] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmUsername, setDeleteConfirmUsername] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [soundMuted, setSoundMuted] = useState<boolean>(() => isGlobalSoundMuted());

  useEffect(() => {
    return subscribeSoundState(() => setSoundMuted(isGlobalSoundMuted()));
  }, []);

  // Paginated profile posts backed directly by /api/users/:id/posts
  const [profilePosts, setProfilePosts] = useState<Post[]>([]);
  const [profilePostsTotal, setProfilePostsTotal] = useState<number | null>(null);
  const [profilePostsPage, setProfilePostsPage] = useState(1);
  const [hasMoreProfilePosts, setHasMoreProfilePosts] = useState(false);
  const [isLoadingProfilePosts, setIsLoadingProfilePosts] = useState(false);
  const [networkLists, setNetworkLists] = useState<{
    friends: UserProfile[];
    supporters: UserProfile[];
    supporting: UserProfile[];
  }>({ friends: [], supporters: [], supporting: [] });
  const [loadingNetwork, setLoadingNetwork] = useState(false);

  // Creator Support Dashboard state
  const [supportedCreators, setSupportedCreators] = useState<FollowedCreatorRecord[]>([]);
  const [loadingSupportedCreators, setLoadingSupportedCreators] = useState(false);
  const [creatorLinkInput, setCreatorLinkInput] = useState('');
  const [isAddingCreatorLink, setIsAddingCreatorLink] = useState(false);
  const [removingCreatorId, setRemovingCreatorId] = useState<string | null>(null);
  const [creatorDashNotice, setCreatorDashNotice] = useState('');
  const [creatorDashError, setCreatorDashError] = useState('');
  const [isDashboardExpanded, setIsDashboardExpanded] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [moreMenuOpen]);

  useBackHandler('profile-more-menu', moreMenuOpen, () => setMoreMenuOpen(false), 65);
  useBackHandler('profile-edit-modal', isEditing, () => setIsEditing(false), 60);

  // Edit Profile Form State
  const [editDisplayName, setEditDisplayName] = useState(currentUser?.displayName || '');
  const [editBio, setEditBio] = useState(currentUser?.bio || '');
  const [editLocation, setEditLocation] = useState(currentUser?.location || '');
  const [editWebsite, setEditWebsite] = useState(currentUser?.website || '');
  const [editWork, setEditWork] = useState(currentUser?.work || '');
  const [editEducation, setEditEducation] = useState(currentUser?.education || '');
  const [editAvatar, setEditAvatar] = useState(currentUser?.avatar || '');
  const [editCover, setEditCover] = useState(currentUser?.coverImage || '');
  const [editCountry, setEditCountry] = useState<string>(() =>
    normalizeCountryCode(currentUser?.country || 'BD')
  );
  const [editVisibility, setEditVisibility] = useState<'public' | 'friends' | 'private'>(
    currentUser?.privacy?.profileVisibility || 'public'
  );
  const [editError, setEditError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [savedVideos, setSavedVideos] = useState<SavedVideoItem[]>([]);
  const [savedPostsList, setSavedPostsList] = useState<Post[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [prefsNotice, setPrefsNotice] = useState('');

  // Sync edit fields when currentUser changes
  useEffect(() => {
    if (!currentUser) return;
    setEditDisplayName(currentUser.displayName);
    setEditBio(currentUser.bio);
    setEditLocation(currentUser.location || '');
    setEditWebsite(currentUser.website || '');
    setEditWork(currentUser.work || '');
    setEditEducation(currentUser.education || '');
    setEditAvatar(currentUser.avatar);
    setEditCover(currentUser.coverImage);
    setEditCountry(normalizeCountryCode(currentUser.country || 'BD'));
    setEditVisibility(currentUser.privacy.profileVisibility);
  }, [currentUser?.id, currentUser?.country]);

  // Load ALL paginated own profile posts + videos sequentially so profile always shows full library
  useEffect(() => {
    if (!currentUser) return;
    let mounted = true;
    setIsLoadingProfilePosts(true);
    (async () => {
      try {
        const allCollected: Post[] = [];
        const seenIds = new Set<string>();
        let pageNum = 1;
        let hasMore = true;
        let knownTotal = 0;

        while (mounted && hasMore) {
          const res = await api.getUserPosts(currentUser.id, pageNum, 30);
          if (!mounted) break;
          if (typeof res.total === 'number') knownTotal = res.total;
          const batch = Array.isArray(res.posts) ? res.posts : [];
          for (const p of batch) {
            if (!seenIds.has(p.id)) {
              seenIds.add(p.id);
              allCollected.push(p);
            }
          }
          setProfilePosts([...allCollected]);
          setProfilePostsTotal(knownTotal || allCollected.length);
          setProfilePostsPage(pageNum);
          hasMore = Boolean(res.hasMore) && batch.length > 0;
          setHasMoreProfilePosts(hasMore);
          pageNum += 1;
        }
      } catch {
        if (!mounted) return;
        const own = userPosts.filter((p) => p.author.id === currentUser.id);
        setProfilePosts(own);
        setProfilePostsTotal(own.length);
      } finally {
        if (mounted) setIsLoadingProfilePosts(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [currentUser?.id, userPosts.length]);

  useEffect(() => {
    if (!currentUser) return;
    if (activeTab !== 'friends' && activeTab !== 'followers' && activeTab !== 'following') return;
    let mounted = true;
    setLoadingNetwork(true);
    api
      .getUserNetwork(currentUser.id)
      .then((res) => {
        if (!mounted) return;
        setNetworkLists({
          friends: res.friends || [],
          supporters: res.supporters || [],
          supporting: res.supporting || [],
        });
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingNetwork(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentUser?.id, activeTab, currentUser?.followersCount, currentUser?.followingCount, currentUser?.friendsCount]);

  useEffect(() => {
    if (!currentUser) {
      setSupportedCreators([]);
      return;
    }
    let mounted = true;
    const refreshSupported = () => {
      setLoadingSupportedCreators(true);
      api
        .getFollowedCreators()
        .then((res) => {
          if (!mounted) return;
          setSupportedCreators(res.creators || []);
        })
        .catch(() => {})
        .finally(() => {
          if (mounted) setLoadingSupportedCreators(false);
        });
    };
    refreshSupported();
    const onSupportChanged = () => refreshSupported();
    window.addEventListener(SUPPORT_CHANGED_EVENT, onSupportChanged);
    return () => {
      mounted = false;
      window.removeEventListener(SUPPORT_CHANGED_EVENT, onSupportChanged);
    };
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser || activeTab !== 'saved') return;
    let mounted = true;
    setLoadingSaved(true);
    api
      .getSavedCollection()
      .then((res) => {
        if (!mounted) return;
        setSavedVideos(res.videos || []);
        setSavedPostsList(res.posts || []);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingSaved(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentUser?.id, activeTab]);

  useEffect(() => {
    if (!currentUser || activeTab !== 'settings') return;
    let mounted = true;
    setLoadingSessions(true);
    setSessionNotice('');
    api
      .getActiveSessions()
      .then((res) => {
        if (!mounted) return;
        setActiveSessions(res.sessions || []);
      })
      .catch(() => {
        if (!mounted) return;
        setActiveSessions([]);
      })
      .finally(() => {
        if (mounted) setLoadingSessions(false);
      });
    return () => {
      mounted = false;
    };
  }, [currentUser?.id, activeTab]);

  const loadOlderProfilePosts = async () => {
    if (!currentUser || isLoadingProfilePosts || !hasMoreProfilePosts) return;
    setIsLoadingProfilePosts(true);
    try {
      const nextPage = profilePostsPage + 1;
      const res = await api.getUserPosts(currentUser.id, nextPage, 12);
      setProfilePosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...(res.posts || []).filter((p) => !seen.has(p.id))];
      });
      setProfilePostsPage(nextPage);
      setHasMoreProfilePosts(Boolean(res.hasMore));
    } catch (err) {
      console.error('Failed to load older profile posts:', err);
    } finally {
      setIsLoadingProfilePosts(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="w-full max-w-2xl mx-auto p-4 mt-4">
        <div className="ml-glass rounded-3xl p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] text-[var(--accent-primary)] flex items-center justify-center mx-auto">
            <Shield className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
            Your MOTHERLAND Profile
          </h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto leading-relaxed">
            Sign in with your account or register in seconds to publish posts, save videos, manage your friends, and customize your profile.
          </p>
          {onOpenAuthModal && (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-xs font-bold inline-flex items-center gap-2 shadow-sm"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In or Create Account</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setEditError('');
    try {
      const countryChanged = normalizeCountryCode(editCountry) !== normalizeCountryCode(currentUser.country);
      const syncedPrefs = countryChanged ? syncTranslationLangWithCountry(editCountry, true) : undefined;
      const res = await api.updateProfile({
        displayName: editDisplayName,
        bio: editBio,
        location: editLocation,
        website: editWebsite,
        work: editWork,
        education: editEducation,
        avatar: editAvatar,
        coverImage: editCover,
        country: editCountry,
        ...(syncedPrefs ? { translationPrefs: syncedPrefs } : {}),
        privacy: {
          ...currentUser.privacy,
          profileVisibility: editVisibility,
        },
      });
      if (res.success && res.user) {
        const savedCode = setStoredUserCountry(res.user.country || editCountry);
        if (countryChanged) syncTranslationLangWithCountry(savedCode, true);
        onProfileUpdated(res.user);
        setIsEditing(false);
      }
    } catch (err: any) {
      setEditError(err?.message || 'Profile update failed.');
    } finally {
      setIsSaving(false);
    }
  };

  const getCreatorSourceLabel = (source?: PlatformSource) => {
    if (source === 'youtube') return 'YouTube';
    if (source === 'tiktok') return 'TikTok';
    if (source === 'instagram') return 'Instagram';
    if (source === 'facebook') return 'Facebook';
    if (source === 'bilibili') return 'Bilibili';
    if (source === 'rednote') return 'RedNote';
    if (source === 'douyin') return 'Douyin';
    return 'MOTHERLAND';
  };

  const handleAddCreatorByLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = creatorLinkInput.trim();
    if (!trimmed) {
      setCreatorDashError('Please paste a creator profile or video link.');
      return;
    }
    setCreatorDashError('');
    setCreatorDashNotice('');
    setIsAddingCreatorLink(true);
    try {
      const res = await api.followCreatorByLink(trimmed);
      if (Array.isArray(res.creators)) {
        setSupportedCreators(res.creators);
        syncFollowedCreatorsIntoSupportState(res.creators, true);
      }
      setCreatorLinkInput('');
      setIsDashboardExpanded(true);
      const addedName = res.creator?.displayName || 'Creator';
      setCreatorDashNotice(
        res.alreadyFollowing
          ? `${addedName} (${getCreatorSourceLabel(res.creator?.source)}) is already in your dashboard.`
          : `Added ${addedName} (${getCreatorSourceLabel(res.creator?.source)})! New videos will appear cleanly in your feed.`
      );
      if (currentUser) {
        api
          .getUserNetwork(currentUser.id)
          .then((net) =>
            setNetworkLists({
              friends: net.friends || [],
              supporters: net.supporters || [],
              supporting: net.supporting || [],
            })
          )
          .catch(() => {});
      }
    } catch (err: any) {
      setCreatorDashError(
        err?.message || 'Could not detect a valid YouTube, Facebook, Instagram, TikTok, or Bilibili creator.'
      );
    } finally {
      setIsAddingCreatorLink(false);
    }
  };

  const handleRemoveSupportedCreator = async (creator: FollowedCreatorRecord) => {
    const key = `${creator.source}:${creator.creatorId}`;
    setRemovingCreatorId(key);
    setCreatorDashError('');
    setCreatorDashNotice('');
    try {
      const res = await api.toggleFollowCreator({
        creatorId: creator.creatorId,
        source: creator.source,
        displayName: creator.displayName,
        username: creator.username,
        avatar: creator.avatar,
        channelId: creator.channelId || creator.creatorId,
      });
      if (Array.isArray(res.creators)) {
        setSupportedCreators(res.creators);
        syncFollowedCreatorsIntoSupportState(res.creators, true);
      }
      setCreatorDashNotice(`Removed ${creator.displayName} from supported creators.`);
      if (currentUser) {
        api
          .getUserNetwork(currentUser.id)
          .then((net) =>
            setNetworkLists({
              friends: net.friends || [],
              supporters: net.supporters || [],
              supporting: net.supporting || [],
            })
          )
          .catch(() => {});
      }
    } catch (err: any) {
      setCreatorDashError(err?.message || 'Failed to remove creator.');
    } finally {
      setRemovingCreatorId(null);
    }
  };

  const tabs: { key: ProfileTab; label: string; icon: any }[] = [
    { key: 'posts', label: 'Posts', icon: Grid },
    { key: 'about', label: 'About', icon: Shield },
    { key: 'photos', label: 'Photos', icon: Grid },
    { key: 'videos', label: 'Videos', icon: Film },
    { key: 'shorts', label: 'Small Videos', icon: Flame },
    { key: 'friends', label: 'Friends', icon: Users },
    { key: 'followers', label: 'Supporters', icon: Users },
    { key: 'following', label: 'Supporting', icon: Users },
    { key: 'saved', label: 'Saved', icon: Bookmark },
    { key: 'activity', label: 'Activity', icon: Activity },
    { key: 'settings', label: 'Settings', icon: SlidersHorizontal },
  ];

  const localCreatedShorts = serverlessInteractionsEngine
    .getLocalCreatedShorts()
    .filter((s) => s.creator?.id === currentUser.id);
  const localCreatedLongVideos = serverlessInteractionsEngine
    .getLocalCreatedLongVideos()
    .filter((v) => v.channel?.id === currentUser.id);

  const myOwnShortsMap = new Map<string, ShortVideo>();
  for (const s of [...localCreatedShorts, ...userShorts.filter((s) => s.source === 'motherland' && s.creator.id === currentUser.id)]) {
    if (!myOwnShortsMap.has(s.id)) myOwnShortsMap.set(s.id, s);
  }
  const myOwnShorts = Array.from(myOwnShortsMap.values());

  const myOwnLongVideosMap = new Map<string, LongVideo>();
  for (const v of [...localCreatedLongVideos, ...userLongVideos.filter((v) => v.source === 'motherland' && v.channel.id === currentUser.id)]) {
    if (!myOwnLongVideosMap.has(v.id)) myOwnLongVideosMap.set(v.id, v);
  }
  const myOwnLongVideos = Array.from(myOwnLongVideosMap.values());

  const myVideoPosts = profilePosts.filter((p) => p.mediaType === 'video' && p.mediaAspectRatio !== '9:16');
  const myShortPosts = profilePosts.filter((p) => p.mediaType === 'video' && p.mediaAspectRatio === '9:16');
  const displayPostsCount =
    typeof profilePostsTotal === 'number'
      ? profilePostsTotal
      : currentUser.postsCount ?? profilePosts.length;
  const displayVideosCount = Math.max(
    typeof currentUser.videosCount === 'number' ? currentUser.videosCount : 0,
    myOwnLongVideos.length + myVideoPosts.length
  );
  const displaySmallVideosCount = Math.max(
    typeof currentUser.smallVideosCount === 'number' ? currentUser.smallVideosCount : 0,
    myOwnShorts.length + myShortPosts.length
  );

  return (
    <div className="w-full max-w-4xl mx-auto pb-12">
      {/* Cover Image & Avatar Header */}
      <div className="relative">
        <div className="h-44 sm:h-64 w-full bg-[var(--bg-surface-alt)] overflow-hidden rounded-b-3xl relative">
          {currentUser.coverImage ? (
            <img
              src={currentUser.coverImage}
              alt="Cover"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0A1324] via-[#132A46] to-[#1F6E6C]/40" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)] via-transparent to-black/25" />
        </div>

        {/* Profile Card Overlay */}
        <div className="px-4 sm:px-6 relative -mt-16 sm:-mt-20 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex items-end gap-3.5">
            <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-3xl p-1 bg-gradient-to-tr from-[var(--accent-primary)] via-[var(--accent-royal)] to-[var(--accent-gold)] shadow-xl flex-shrink-0">
              {currentUser.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.displayName}
                  className="w-full h-full object-cover rounded-[22px] bg-[var(--bg-surface-solid)]"
                />
              ) : (
                <div className="w-full h-full rounded-[22px] bg-[var(--bg-surface-solid)] flex items-center justify-center text-2xl font-extrabold text-[var(--accent-primary)]">
                  {currentUser.displayName?.[0] || 'U'}
                </div>
              )}
            </div>
            <div className="mb-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)]">
                  {currentUser.displayName}
                </h1>
                {currentUser.isVerified && (
                  <span className="w-4 h-4 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] flex items-center justify-center text-[10px] font-bold">
                    ✓
                  </span>
                )}
                {currentUser.role === 'owner' ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[10px] font-black uppercase tracking-wider border border-[var(--accent-gold-border)]">
                    <Crown className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    Founder &amp; Owner
                  </span>
                ) : (
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-mono font-bold border border-[var(--accent-primary-border)]">
                    MOTHERLAND
                  </span>
                )}
              </div>
              <span className="text-xs text-[var(--text-secondary)] font-medium">
                @{currentUser.username}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="min-h-[44px] px-4 py-2 rounded-xl ml-glass-chip hover:opacity-90 text-[var(--text-primary)] text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit Profile</span>
            </button>
            {currentUser.role === 'owner' && (
              <button
                type="button"
                onClick={onOpenPlatformHub}
                className="w-11 h-11 rounded-xl ml-glass-icon hover:opacity-90 text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors"
                title="Platform Settings"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              data-testid="profile-more-menu-btn"
              aria-label="More options"
              aria-expanded={moreMenuOpen}
              className="w-11 h-11 rounded-xl ml-glass-icon hover:opacity-90 text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer"
              title="Add Friend or Support"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {moreMenuOpen && (
              <div
                data-testid="creator-support-dashboard"
                className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(92vw,390px)] ml-glass-strong rounded-2xl p-4 space-y-3 border border-amber-400/30 shadow-2xl"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Link2 className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                      <span>Add Friend or Support</span>
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                      Paste a MOTHERLAND, Facebook, YouTube, Instagram, TikTok, or Bilibili profile/video link.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen(false)}
                    className="w-8 h-8 rounded-lg ml-glass-icon text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="Close menu"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleAddCreatorByLink} className="flex flex-col gap-2">
                  <input
                    type="text"
                    value={creatorLinkInput}
                    onChange={(e) => {
                      setCreatorLinkInput(e.target.value);
                      if (creatorDashError) setCreatorDashError('');
                    }}
                    placeholder="Paste link or @username"
                    data-testid="creator-support-link-input"
                    className="w-full min-h-[42px] bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={isAddingCreatorLink}
                      data-testid="creator-support-add-btn"
                      className="flex-1 min-h-[40px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isAddingCreatorLink ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>Add Friend / Support</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDashboardExpanded((prev) => !prev)}
                      className="min-h-[40px] px-3 py-1 rounded-xl ml-glass-chip text-[11px] font-bold text-[var(--text-primary)] shrink-0 cursor-pointer"
                    >
                      {isDashboardExpanded
                        ? `Hide (${supportedCreators.length})`
                        : `Saved (${supportedCreators.length})`}
                    </button>
                  </div>
                </form>

                {creatorDashError && (
                  <div className="p-2.5 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/35 text-[var(--danger)] text-[11px]">
                    {creatorDashError}
                  </div>
                )}

                {creatorDashNotice && (
                  <div className="p-2.5 rounded-xl bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] text-[var(--accent-primary)] text-[11px] font-semibold">
                    {creatorDashNotice}
                  </div>
                )}

                {isDashboardExpanded && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                    {loadingSupportedCreators && supportedCreators.length === 0 ? (
                      <div className="py-4 flex justify-center text-[var(--accent-primary)]">
                        <Loader2 className="w-5 h-5 animate-spin" />
                      </div>
                    ) : supportedCreators.length === 0 ? (
                      <p className="text-[11px] text-[var(--text-secondary)] text-center py-2">
                        No creators or friends added via link yet.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 max-h-56 overflow-y-auto pr-1">
                        {supportedCreators.map((cr) => {
                          const key = `${cr.source}:${cr.creatorId}`;
                          const isRemoving = removingCreatorId === key;
                          return (
                            <div
                              key={key}
                              className="flex items-center gap-2 p-2 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)]"
                            >
                              {cr.avatar ? (
                                <img
                                  src={cr.avatar}
                                  alt={cr.displayName}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-lg object-cover shrink-0 border border-[var(--border-subtle)]"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-lg bg-[var(--bg-surface-solid)] border border-[var(--border-subtle)] flex items-center justify-center text-xs font-bold text-[var(--text-primary)] shrink-0">
                                  {(cr.displayName || 'C').slice(0, 1).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                    {cr.displayName}
                                  </p>
                                  <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-solid)] border border-[var(--border-subtle)] text-[9px] font-bold text-[var(--text-secondary)] shrink-0">
                                    {getCreatorSourceLabel(cr.source)}
                                  </span>
                                </div>
                                {cr.username && (
                                  <p className="text-[10px] text-[var(--text-secondary)] truncate">
                                    @{cr.username.replace(/^@+/, '')}
                                  </p>
                                )}
                              </div>
                                <button
                                type="button"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  onOpenCreator?.({
                                    id: cr.channelId || cr.creatorId,
                                    name: cr.displayName,
                                    username: cr.username,
                                    avatar: cr.avatar,
                                    source: cr.source,
                                    channelId: cr.channelId || cr.creatorId,
                                  });
                                }}
                                title="Open Profile"
                                className="w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--text-primary)] shrink-0 cursor-pointer"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveSupportedCreator(cr)}
                                disabled={isRemoving}
                                title="Remove"
                                className="w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--danger)] shrink-0 cursor-pointer disabled:opacity-50"
                              >
                                {isRemoving ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Profile Bio & Metadata */}
      <div className="px-4 sm:px-6 mt-4 space-y-3">
        <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed max-w-2xl">
          {currentUser.bio}
        </p>

        <div className="flex flex-wrap items-center gap-y-2 gap-x-4 text-xs text-[var(--text-secondary)]">
          {currentUser.location && (
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>{currentUser.location}</span>
            </div>
          )}
          {currentUser.work && (
            <div className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              <span>{currentUser.work}</span>
            </div>
          )}
          {currentUser.website && (
            <a
              href={currentUser.website}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-[var(--accent-primary)] hover:underline"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{currentUser.website.replace('https://', '')}</span>
            </a>
          )}
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>Joined {currentUser.joinedDate}</span>
          </div>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-3 border-t border-[var(--border-subtle)] text-xs">
          <button type="button" onClick={() => setActiveTab('posts')} className="text-left p-2 rounded-xl hover:bg-[var(--bg-surface-alt)] transition cursor-pointer">
            <span data-testid="profile-count-posts" className="font-extrabold text-sm text-[var(--text-primary)] block tabular-nums">
              {displayPostsCount.toLocaleString()}
            </span>
            <span className="text-[var(--text-secondary)]">Posts</span>
          </button>
          <button type="button" onClick={() => setActiveTab('videos')} className="text-left p-2 rounded-xl hover:bg-[var(--bg-surface-alt)] transition cursor-pointer">
            <span data-testid="profile-count-videos" className="font-extrabold text-sm text-[var(--text-primary)] block tabular-nums">
              {displayVideosCount.toLocaleString()}
            </span>
            <span className="text-[var(--text-secondary)]">Videos</span>
          </button>
          <button type="button" onClick={() => setActiveTab('shorts')} className="text-left p-2 rounded-xl hover:bg-[var(--bg-surface-alt)] transition cursor-pointer">
            <span data-testid="profile-count-small-videos" className="font-extrabold text-sm text-[var(--text-primary)] block tabular-nums">
              {displaySmallVideosCount.toLocaleString()}
            </span>
            <span className="text-[var(--text-secondary)]">Small Videos</span>
          </button>
          <button type="button" onClick={() => setActiveTab('friends')} className="text-left p-2 rounded-xl hover:bg-[var(--bg-surface-alt)] transition cursor-pointer">
            <span data-testid="profile-count-friends" className="font-extrabold text-sm text-[var(--text-primary)] block tabular-nums">
              {currentUser.friendsCount.toLocaleString()}
            </span>
            <span className="text-[var(--text-secondary)]">Friends</span>
          </button>
          <button type="button" onClick={() => setActiveTab('followers')} className="text-left p-2 rounded-xl hover:bg-[var(--bg-surface-alt)] transition cursor-pointer">
            <span data-testid="profile-count-supporters" className="font-extrabold text-sm text-[var(--text-primary)] block tabular-nums">
              {currentUser.followersCount.toLocaleString()}
            </span>
            <span className="text-[var(--text-secondary)]">Supporters</span>
          </button>
          <button type="button" onClick={() => setActiveTab('following')} className="text-left p-2 rounded-xl hover:bg-[var(--bg-surface-alt)] transition cursor-pointer">
            <span data-testid="profile-count-supporting" className="font-extrabold text-sm text-[var(--text-primary)] block tabular-nums">
              {currentUser.followingCount.toLocaleString()}
            </span>
            <span className="text-[var(--text-secondary)]">Supporting</span>
          </button>
        </div>
      </div>

      {/* Profile Tabs Bar */}
      <div className="mt-6 border-b border-[var(--border-subtle)] px-4 sm:px-6 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 min-w-max">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-1.5 py-3 px-3 text-xs font-bold border-b-2 transition-all ${
                  isActive
                    ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Contents */}
      <div className="px-4 sm:px-6 mt-4">
        {/* Tab 1: Paginated User Posts */}
        {activeTab === 'posts' && (
          <div className="space-y-4">
            {isLoadingProfilePosts && profilePosts.length === 0 ? (
              <div className="py-10 flex justify-center text-[var(--accent-primary)]">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : profilePosts.length === 0 ? (
              <div className="p-12 text-center text-xs text-[var(--text-secondary)] ml-glass rounded-2xl">
                No posts published yet. Use the Create (+) button to share your first post!
              </div>
            ) : (
              <>
                {profilePosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={currentUser}
                    onReact={onReact}
                    onOpenComments={onOpenComments}
                    onToggleSave={onToggleSave}
                    onSharePost={onSharePost}
                    onDeletePost={(id) => {
                      onDeletePost(id);
                      setProfilePosts((prev) => prev.filter((p) => p.id !== id));
                    }}
                    onEditPost={async (id, content, audience) => {
                      await onEditPost?.(id, content, audience);
                      setProfilePosts((prev) =>
                        prev.map((p) => (p.id === id ? { ...p, content, ...(audience ? { audience } : {}), isEdited: true } : p))
                      );
                    }}
                    onReportPost={onReportPost}
                    onBlockUser={onBlockUser}
                    onOpenCreator={onOpenCreator}
                  />
                ))}
                {hasMoreProfilePosts && (
                  <div className="text-center pt-2">
                    <button
                      type="button"
                      onClick={loadOlderProfilePosts}
                      disabled={isLoadingProfilePosts}
                      className="min-h-[42px] px-5 py-2 rounded-xl ml-glass-chip text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-2"
                    >
                      {isLoadingProfilePosts && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Load Older Posts</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Tab 2: About */}
        {activeTab === 'about' && (
          <div className="ml-glass rounded-2xl p-5 space-y-4 text-xs text-[var(--text-primary)]">
            <h3 className="text-sm font-bold text-[var(--text-primary)] mb-2">
              About {currentUser.displayName}
            </h3>
            <div>
              <span className="font-semibold text-[var(--text-secondary)] block mb-1">Introduction</span>
              <p className="leading-relaxed">{currentUser.bio}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[var(--border-subtle)]">
              <div>
                <span className="font-semibold text-[var(--text-secondary)] block mb-1">Work &amp; Occupation</span>
                <p>{currentUser.work || 'Independent Creator'}</p>
              </div>
              <div>
                <span className="font-semibold text-[var(--text-secondary)] block mb-1">Education</span>
                <p>{currentUser.education || 'Not specified'}</p>
              </div>
              <div>
                <span className="font-semibold text-[var(--text-secondary)] block mb-1">Location</span>
                <p>{currentUser.location || 'Dhaka, Bangladesh'}</p>
              </div>
              <div>
                <span className="font-semibold text-[var(--text-secondary)] block mb-1">Privacy Level</span>
                <p className="capitalize text-[var(--accent-primary)] font-semibold">
                  {currentUser.privacy.profileVisibility}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Photos */}
        {activeTab === 'photos' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {profilePosts
              .filter((p) => p.mediaUrl && p.mediaType !== 'video')
              .map((p) => (
                <div
                  key={p.id}
                  className="aspect-square rounded-2xl overflow-hidden ml-floating-tile bg-[var(--bg-surface-alt)]"
                >
                  <img
                    src={p.mediaUrl}
                    alt="Upload"
                    className="w-full h-full object-cover hover:scale-105 transition-transform"
                  />
                </div>
              ))}
          </div>
        )}

        {/* Tab 4: Own Videos Only */}
        {activeTab === 'videos' && (
          myOwnLongVideos.length === 0 && myVideoPosts.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-secondary)] ml-glass rounded-2xl">
              You have not published any long videos yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {myOwnLongVideos.map((video) => (
                <div key={video.id} className="rounded-2xl overflow-hidden ml-glass">
                  <div className="aspect-video w-full relative bg-black">
                    {video.thumbnailUrl ? (
                      <img src={video.thumbnailUrl} alt={video.title} className="w-full h-full object-cover" />
                    ) : null}
                    <span className="absolute bottom-2 right-2 bg-black/80 px-1.5 py-0.5 rounded text-[10px] text-white font-mono">
                      {video.duration}
                    </span>
                  </div>
                  <div className="p-3">
                    <h4 className="font-bold text-xs text-[var(--text-primary)] line-clamp-1">
                      <TranslatableText text={video.title} showToggle={false} />
                    </h4>
                    <span className="text-[10px] text-[var(--text-secondary)]">
                      {video.stats.views.toLocaleString()} views
                    </span>
                  </div>
                </div>
              ))}
              {myVideoPosts.map((vp) => (
                <div key={vp.id} className="rounded-2xl overflow-hidden ml-glass">
                  <div className="aspect-video w-full relative bg-black">
                    {vp.mediaUrl ? (
                      <video src={vp.mediaUrl} poster={vp.thumbnailUrl || undefined} controls playsInline className="w-full h-full object-cover" />
                    ) : null}
                  </div>
                  <div className="p-3">
                    <h4 className="font-bold text-xs text-[var(--text-primary)] line-clamp-1">
                      <TranslatableText text={vp.content || 'Video post'} showToggle={false} />
                    </h4>
                    <span className="text-[10px] text-[var(--text-secondary)]">
                      {new Date(vp.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {/* Tab 5: Own Small Videos Only */}
        {activeTab === 'shorts' && (
          myOwnShorts.length === 0 && myShortPosts.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-secondary)] ml-glass rounded-2xl">
              You have not published any Small Videos yet.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {myOwnShorts.map((short) => (
                <div
                  key={short.id}
                  className="aspect-[9/16] rounded-2xl overflow-hidden bg-black ml-floating-tile relative"
                >
                  {short.thumbnailUrl ? (
                    <img src={short.thumbnailUrl} alt={short.title} className="w-full h-full object-cover" />
                  ) : null}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent flex items-end p-2.5">
                    <span className="text-[11px] font-bold text-white line-clamp-2">
                      <TranslatableText text={short.title} showToggle={false} />
                    </span>
                  </div>
                </div>
              ))}
              {myShortPosts.map((sp) => (
                <div
                  key={sp.id}
                  className="aspect-[9/16] rounded-2xl overflow-hidden bg-black ml-floating-tile relative"
                >
                  {sp.mediaUrl && (
                    <video src={sp.mediaUrl} poster={sp.thumbnailUrl || undefined} controls playsInline className="w-full h-full object-cover" />
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-transparent to-transparent p-2.5 pointer-events-none">
                    <span className="text-[11px] font-bold text-white line-clamp-2">
                      <TranslatableText text={sp.content || 'Small Video'} showToggle={false} />
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {/* Tab 6-8: Real Network Lists (Friends, Supporters, Supporting) */}
        {(activeTab === 'friends' || activeTab === 'followers' || activeTab === 'following') && (() => {
          const list =
            activeTab === 'friends'
              ? networkLists.friends
              : activeTab === 'followers'
              ? networkLists.supporters
              : networkLists.supporting;
          const emptyMsg =
            activeTab === 'friends'
              ? 'No confirmed friends yet.'
              : activeTab === 'followers'
              ? 'No supporters yet.'
              : 'You are not supporting any creators yet.';
          if (loadingNetwork) {
            return (
              <div className="py-10 flex justify-center text-[var(--accent-primary)]">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            );
          }
          if (list.length === 0) {
            return (
              <div className="p-8 text-center text-xs text-[var(--text-secondary)] ml-glass rounded-2xl">
                {emptyMsg}
              </div>
            );
          }
          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {list.map((person) => {
                const personSource: PlatformSource = person.followedSource || 'motherland';
                const sourceLabel = getCreatorSourceLabel(personSource);
                return (
                  <button
                    key={`${personSource}:${person.id}`}
                    type="button"
                    onClick={() =>
                      onOpenCreator?.({
                        id: person.followedChannelId || person.id,
                        name: person.displayName,
                        username: person.username,
                        avatar: person.avatar,
                        source: personSource,
                        channelId: person.followedChannelId || person.id,
                      })
                    }
                    className="ml-glass rounded-2xl p-3 flex items-center gap-3 text-left hover:border-[var(--accent-primary-border)] transition-colors cursor-pointer"
                  >
                    {person.avatar ? (
                      <img
                        src={person.avatar}
                        alt={person.displayName}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-xl object-cover border border-[var(--border-subtle)] shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] shrink-0 flex items-center justify-center text-xs font-bold text-[var(--text-primary)]">
                        {(person.displayName || 'M').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">{person.displayName}</p>
                        {personSource !== 'motherland' && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-[9px] font-bold text-[var(--text-secondary)] shrink-0">
                            {sourceLabel}
                          </span>
                        )}
                      </div>
                      {person.username && (
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          @{person.username.replace(/^@+/, '')}
                        </p>
                      )}
                      <p className="text-[10px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                        {personSource === 'motherland'
                          ? `${person.followersCount.toLocaleString()} Supporters`
                          : `${sourceLabel} Creator`}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          );
        })()}

        {/* Tab 9: Saved (Posts + Videos) */}
        {activeTab === 'saved' && (
          <div className="space-y-5">
            {loadingSaved ? (
              <div className="py-10 flex justify-center text-[var(--accent-primary)]">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : (
              <>
                {savedVideos.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                      Saved Videos &amp; Shorts ({savedVideos.length})
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {savedVideos.map((vid) => (
                        <div
                          key={vid.id}
                          className="ml-glass rounded-2xl overflow-hidden flex items-center gap-3 p-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => onPlaySavedVideo?.(vid)}
                            className="relative w-28 aspect-video rounded-xl overflow-hidden bg-black shrink-0 group cursor-pointer"
                          >
                            {vid.thumbnailUrl ? (
                              <img src={vid.thumbnailUrl} alt={vid.title} className="w-full h-full object-cover" />
                            ) : null}
                            <div className="absolute inset-0 bg-black/35 flex items-center justify-center group-hover:bg-black/50 transition">
                              <Play className="w-5 h-5 text-white fill-current" />
                            </div>
                          </button>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-[var(--text-primary)] line-clamp-2">{vid.title}</p>
                            <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{vid.channelTitle}</p>
                            <div className="flex items-center gap-2 mt-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await api.toggleSaveVideo({
                                    videoId: vid.videoId,
                                    videoType: vid.videoType,
                                    source: vid.source,
                                    title: vid.title,
                                  });
                                  if (!res.isSaved) {
                                    setSavedVideos((prev) => prev.filter((item) => item.videoId !== vid.videoId));
                                  }
                                }}
                                className="text-[11px] font-semibold text-[var(--danger)] hover:underline cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(() => {
                  const postsToShow =
                    savedPostsList.length > 0
                      ? savedPostsList
                      : userPosts.filter((p) => p.userInteractions?.isSaved);
                  if (postsToShow.length === 0 && savedVideos.length === 0) {
                    return (
                      <div className="p-12 text-center text-xs text-[var(--text-secondary)] ml-glass rounded-2xl">
                        No saved posts or videos yet. Tap the bookmark icon on any post or video to save it here.
                      </div>
                    );
                  }
                  return postsToShow.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentUser={currentUser}
                      onReact={onReact}
                      onOpenComments={onOpenComments}
                      onToggleSave={(id) => {
                        onToggleSave(id);
                        setSavedPostsList((prev) => prev.filter((p) => p.id !== id));
                      }}
                      onDeletePost={onDeletePost}
                      onEditPost={onEditPost}
                      onReportPost={onReportPost}
                      onBlockUser={onBlockUser}
                      onOpenCreator={onOpenCreator}
                    />
                  ));
                })()}
              </>
            )}
          </div>
        )}

        {/* Tab 10: Activity */}
        {activeTab === 'activity' && (
          <div className="ml-glass rounded-2xl p-4 space-y-3 text-xs">
            <h3 className="font-bold text-[var(--text-primary)] mb-2">Recent Timeline Activity</h3>
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--bg-surface-alt)]">
              <span className="text-[var(--accent-primary)] font-bold">●</span>
              <span className="text-[var(--text-primary)]">Signed in to MOTHERLAND personal profile</span>
              <span className="text-[10px] text-[var(--text-muted)] ml-auto">Active</span>
            </div>
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--bg-surface-alt)]">
              <span className="text-[var(--accent-gold)] font-bold">●</span>
              <span className="text-[var(--text-primary)]">
                Your Posts loaded: {profilePosts.length}
              </span>
              <span className="text-[10px] text-[var(--text-muted)] ml-auto">History</span>
            </div>
          </div>
        )}

        {/* Tab 11: Settings */}
        {activeTab === 'settings' && (
          <div className="space-y-4">
            <div className="ml-glass rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[var(--accent-primary)]" />
                Account Identity
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-[var(--bg-surface-alt)] rounded-xl border border-[var(--border-subtle)]">
                  <span className="text-[var(--text-secondary)] block text-[10px] uppercase font-bold">Unique User ID</span>
                  <span className="font-mono text-[var(--accent-primary)] break-all">{currentUser.id}</span>
                </div>
                <div className="p-3 bg-[var(--bg-surface-alt)] rounded-xl border border-[var(--border-subtle)]">
                  <span className="text-[var(--text-secondary)] block text-[10px] uppercase font-bold">Account Role</span>
                  <span className="font-bold capitalize text-[var(--text-primary)] flex items-center gap-1.5 mt-0.5">
                    {currentUser.role === 'owner' ? (
                      <span className="text-[var(--accent-gold)] flex items-center gap-1">
                        <Crown className="w-3.5 h-3.5" /> Official Owner
                      </span>
                    ) : (
                      'Citizen / Creator'
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Wave, Privacy, Notification & Data Saver Controls */}
            <div className="ml-glass rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[var(--accent-primary)]" />
                  Wave Privacy, Notifications &amp; Data Saver
                </h3>
                {prefsNotice && (
                  <span className="text-[11px] font-semibold text-[var(--accent-primary)]">{prefsNotice}</span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                    Who can message you on Wave
                  </label>
                  <select
                    value={currentUser.privacy.allowDirectMessages || 'everyone'}
                    onChange={async (e) => {
                      const res = await api.updatePreferences({
                        privacy: { allowDirectMessages: e.target.value as UserPrivacySettings['allowDirectMessages'] },
                      });
                      onProfileUpdated(res.user);
                      setPrefsNotice('Saved');
                    }}
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
                  >
                    <option value="everyone">Everyone (Requests for non-friends)</option>
                    <option value="friends">Friends Only</option>
                    <option value="none">No One</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[var(--text-secondary)] block mb-1">
                    Who can call you on Wave
                  </label>
                  <select
                    value={currentUser.privacy.allowCalls || 'everyone'}
                    onChange={async (e) => {
                      const res = await api.updatePreferences({
                        privacy: { allowCalls: e.target.value as UserPrivacySettings['allowCalls'] },
                      });
                      onProfileUpdated(res.user);
                      setPrefsNotice('Saved');
                    }}
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="friends">Friends Only</option>
                    <option value="none">No One</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-1">
                {[
                  {
                    label: 'Show Online Status',
                    value: currentUser.privacy.showOnlineStatus !== false,
                    toggle: () =>
                      api.updatePreferences({
                        privacy: { showOnlineStatus: currentUser.privacy.showOnlineStatus === false },
                      }),
                  },
                  {
                    label: 'Show Last Seen',
                    value: currentUser.privacy.showLastSeen !== false,
                    toggle: () =>
                      api.updatePreferences({
                        privacy: { showLastSeen: currentUser.privacy.showLastSeen === false },
                      }),
                  },
                  {
                    label: 'Send Read Receipts',
                    value: currentUser.privacy.showReadReceipts !== false,
                    toggle: () =>
                      api.updatePreferences({
                        privacy: { showReadReceipts: currentUser.privacy.showReadReceipts === false },
                      }),
                  },
                  {
                    label: 'Data Saver Mode',
                    value: Boolean(currentUser.dataSaver),
                    toggle: () => api.updatePreferences({ dataSaver: !currentUser.dataSaver }),
                  },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={async () => {
                      const res = await item.toggle();
                      onProfileUpdated(res.user);
                      setPrefsNotice('Saved');
                    }}
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] cursor-pointer"
                  >
                    <span className="font-semibold text-[var(--text-primary)]">{item.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        item.value
                          ? 'bg-[var(--accent-primary)] text-white'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      {item.value ? 'ON' : 'OFF'}
                    </span>
                  </button>
                ))}
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)]">
                <p className="text-[11px] font-bold text-[var(--text-secondary)] mb-2">Notification Controls</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['messages', 'Wave Messages'],
                      ['calls', 'Calls'],
                      ['friends', 'Friends'],
                      ['posts', 'Posts'],
                      ['videos', 'Videos'],
                      ['groups', 'Groups'],
                    ] as [keyof NotificationPreferences, string][]
                  ).map(([key, label]) => {
                    const enabled = currentUser.notificationPrefs?.[key] !== false;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={async () => {
                          const res = await api.updatePreferences({
                            notificationPrefs: { [key]: !enabled },
                          });
                          onProfileUpdated(res.user);
                          setPrefsNotice('Saved');
                        }}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                          enabled
                            ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary-border)] text-[var(--accent-primary)]'
                            : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {label}: {enabled ? 'On' : 'Off'}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      MOTHERLAND Shonar Dhwani Audio
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Original call ringtone &amp; notification chime synthesized cleanly in-app
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void previewMotherlandRingtone()}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl ml-glass-chip text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                      Preview Ringtone
                    </button>
                    <button
                      type="button"
                      onClick={() => void playNotificationChime(true)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl ml-glass-chip text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Bell className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                      Preview Notification
                    </button>
                    <button
                      type="button"
                      onClick={() => setGlobalSoundMuted(!soundMuted)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                        soundMuted
                          ? 'ml-glass-chip text-[var(--text-muted)]'
                          : 'bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] text-[var(--accent-primary)]'
                      }`}
                    >
                      {soundMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {soundMuted ? 'Sound Muted' : 'Sound On'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="ml-glass rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[var(--accent-primary)]" />
                  Account Switching &amp; Sessions
                </h3>
                {onOpenAuthModal && (
                  <button
                    type="button"
                    onClick={onOpenAuthModal}
                    className="px-3 py-1.5 rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] text-xs font-bold hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-contrast)] transition-colors flex items-center gap-1.5"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add / Switch Account
                  </button>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Signed in as <strong className="text-[var(--text-primary)]">{currentUser.displayName}</strong>. All reactions, comments, friends, and messages are isolated to your account.
              </p>

              {accountNotice && (
                <p className="text-xs text-[var(--danger)] font-medium">{accountNotice}</p>
              )}

              {api.getSavedAccounts().length > 0 && (
                <div className="space-y-2 pt-2">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)] block">
                    Saved Accounts on Device:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {api.getSavedAccounts().map((acc) => (
                      <div
                        key={acc.id}
                        className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                          acc.id === currentUser.id
                            ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary-border)] text-[var(--accent-primary)]'
                            : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 overflow-hidden">
                          {acc.avatar ? (
                            <img src={acc.avatar} alt="" className="w-7 h-7 rounded-lg object-cover" />
                          ) : (
                            <div className="w-7 h-7 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[10px] font-bold text-[var(--text-primary)] shrink-0">
                              {(acc.displayName || 'M').slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="overflow-hidden">
                            <p className="text-xs font-bold text-[var(--text-primary)] truncate">{acc.displayName}</p>
                            <p className="text-[10px] text-[var(--text-secondary)]">@{acc.username}</p>
                          </div>
                        </div>
                        {acc.id === currentUser.id ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]">
                            Active
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              setAccountNotice('');
                              api.setToken(acc.token);
                              const res = await api.getCurrentUser();
                              if (res.user && onSwitchAccount) {
                                onSwitchAccount(res.user);
                              } else {
                                api.removeSavedAccount(acc.id);
                                setAccountNotice('Session expired for that saved account. Please sign in again.');
                                onOpenAuthModal?.();
                              }
                            }}
                            className="text-[10px] font-bold px-2.5 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary-border)]"
                          >
                            Switch
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Active Device Sessions Management */}
            <div className="ml-glass rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-[var(--accent-primary)]" />
                    Active Device Sessions
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Your account stays signed in across reloads and updates. Review or revoke individual devices here.
                  </p>
                </div>
                {activeSessions.length > 1 && (
                  <button
                    type="button"
                    disabled={loggingOutDevices}
                    onClick={async () => {
                      setLoggingOutDevices(true);
                      setSessionNotice('');
                      try {
                        const res = await api.logoutAllDevices(true);
                        const refreshed = await api.getActiveSessions();
                        setActiveSessions(refreshed.sessions || []);
                        setSessionNotice(`Logged out ${res.removedCount} other device${res.removedCount === 1 ? '' : 's'}.`);
                      } catch (err: any) {
                        setSessionNotice(err?.message || 'Unable to log out other devices.');
                      } finally {
                        setLoggingOutDevices(false);
                      }
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-xs font-bold text-[var(--text-primary)] hover:border-[var(--accent-primary-border)] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {loggingOutDevices ? 'Signing out...' : 'Log Out Other Devices'}
                  </button>
                )}
              </div>

              {sessionNotice && (
                <p className="text-xs font-medium text-[var(--accent-primary)] flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{sessionNotice}</span>
                </p>
              )}

              {loadingSessions ? (
                <div className="py-4 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
                  <span>Loading active sessions...</span>
                </div>
              ) : activeSessions.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)] py-2">
                  No additional session records found for this account.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {activeSessions.map((sess) => (
                    <div
                      key={sess.id}
                      className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {sess.deviceName || 'Web Browser'}
                          {sess.isCurrent ? ' · This device' : ''}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
                          {sess.authMethod === 'google' ? 'Google Sign-In' : 'Password Login'} · Last active{' '}
                          {new Date(sess.lastUsedAt || sess.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={revokingSessionId === sess.id}
                        onClick={async () => {
                          setRevokingSessionId(sess.id);
                          setSessionNotice('');
                          try {
                            const res = await api.revokeSession(sess.id);
                            if (res.revokedCurrent) {
                              onLogout?.();
                              return;
                            }
                            setActiveSessions((prev) => prev.filter((item) => item.id !== sess.id));
                            setSessionNotice('Device session revoked.');
                          } catch (err: any) {
                            setSessionNotice(err?.message || 'Failed to revoke session.');
                          } finally {
                            setRevokingSessionId(null);
                          }
                        }}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--danger)] hover:border-[var(--danger)]/40 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {revokingSessionId === sess.id ? 'Revoking...' : sess.isCurrent ? 'Sign Out' : 'Log Out'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  End every active session on all devices immediately.
                </span>
                <button
                  type="button"
                  disabled={loggingOutDevices}
                  onClick={async () => {
                    setLoggingOutDevices(true);
                    try {
                      await api.logoutAllDevices(false);
                      onLogout?.();
                    } catch (err: any) {
                      setSessionNotice(err?.message || 'Unable to log out all devices.');
                      setLoggingOutDevices(false);
                    }
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/30 text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                >
                  Log Out All Devices
                </button>
              </div>
            </div>

            <div className="ml-glass rounded-2xl p-5 flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-[var(--text-primary)]">Log Out of MOTHERLAND</h4>
                <p className="text-xs text-[var(--text-secondary)]">Safely end this device session without affecting your account data</p>
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[44px] px-4 py-2 bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/30 hover:opacity-90 font-bold rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              )}
            </div>

            {/* Permanent Account Ownership & Explicit Self-Deletion */}
            <div className="ml-glass rounded-2xl p-5 space-y-3 border border-[var(--danger)]/20">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                    <Trash2 className="w-4 h-4 text-[var(--danger)]" />
                    Delete Account Permanently
                  </h4>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Your account, media, and posts are preserved permanently unless you explicitly delete your account here.
                  </p>
                </div>
                {!showDeleteConfirm && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteConfirm(true);
                      setDeleteError('');
                      setDeletePassword('');
                      setDeleteConfirmUsername('');
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--danger)]/40 text-[var(--danger)] bg-transparent hover:bg-[var(--danger-soft)] text-xs font-bold transition-colors cursor-pointer shrink-0"
                  >
                    Delete Account
                  </button>
                )}
              </div>

              {showDeleteConfirm && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setDeleteError('');
                    if (deleteConfirmUsername.trim().replace(/^@/, '').toLowerCase() !== currentUser.username.toLowerCase()) {
                      setDeleteError(`Please type @${currentUser.username} to confirm permanent account deletion.`);
                      return;
                    }
                    setIsDeletingAccount(true);
                    try {
                      await api.deleteMyAccount({
                        password: deletePassword || undefined,
                        confirmUsername: deleteConfirmUsername.trim(),
                      });
                      setShowDeleteConfirm(false);
                      if (onAccountDeleted) {
                        onAccountDeleted();
                      } else {
                        onLogout?.();
                      }
                    } catch (err: any) {
                      setDeleteError(err?.message || 'Could not delete account. Please verify your credentials.');
                    } finally {
                      setIsDeletingAccount(false);
                    }
                  }}
                  className="pt-3 border-t border-[var(--border-subtle)] space-y-3"
                >
                  <div className="flex items-start gap-2 text-xs text-[var(--danger)]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      This action permanently removes your MOTHERLAND profile, sessions, uploaded media assets, and posts. Type{' '}
                      <strong className="font-bold">@{currentUser.username}</strong> below to confirm.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={deleteConfirmUsername}
                      onChange={(e) => setDeleteConfirmUsername(e.target.value)}
                      placeholder={`Confirm @${currentUser.username}`}
                      className="min-h-[44px] bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--danger)]"
                    />
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Current password (if set)"
                      className="min-h-[44px] bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--danger)]"
                    />
                  </div>
                  {deleteError && (
                    <p className="text-xs font-semibold text-[var(--danger)]">{deleteError}</p>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={isDeletingAccount}
                      onClick={() => {
                        setShowDeleteConfirm(false);
                        setDeleteError('');
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isDeletingAccount}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--danger)] text-white text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                    >
                      {isDeletingAccount ? 'Deleting Account...' : 'Confirm Permanent Deletion'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {isEditing && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setIsEditing(false)}
        >
          <div
            className="w-full max-w-lg ml-glass-elevated rounded-3xl shadow-2xl p-5 my-auto animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
              <h3 className="font-bold text-[var(--text-primary)] text-base">Edit MOTHERLAND Profile</h3>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Display Name</label>
                <input
                  type="text"
                  required
                  value={editDisplayName}
                  onChange={(e) => setEditDisplayName(e.target.value)}
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Bio</label>
                <textarea
                  rows={3}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl p-3 text-[var(--text-primary)] resize-none focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Location</label>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Website</label>
                  <input
                    type="url"
                    value={editWebsite}
                    onChange={(e) => setEditWebsite(e.target.value)}
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Work / Role</label>
                  <input
                    type="text"
                    value={editWork}
                    onChange={(e) => setEditWork(e.target.value)}
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
                <div>
                  <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Education</label>
                  <input
                    type="text"
                    value={editEducation}
                    onChange={(e) => setEditEducation(e.target.value)}
                    className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>
              </div>

              <div>
                <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Avatar Image (Upload from Device or Paste URL)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editAvatar}
                    onChange={(e) => setEditAvatar(e.target.value)}
                    placeholder="https://... or upload from device"
                    className="flex-1 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                  <label className="px-3 py-2 rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingAvatar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                    <span>{uploadingAvatar ? 'Uploading' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingAvatar(true);
                        setEditError('');
                        try {
                          const up = await api.uploadMediaFile(file);
                          setEditAvatar(up.url);
                        } catch (err: any) {
                          setEditError(err?.message || 'Avatar upload failed');
                        } finally {
                          setUploadingAvatar(false);
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Cover Image (Upload from Device or Paste URL)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editCover}
                    onChange={(e) => setEditCover(e.target.value)}
                    placeholder="https://... or upload from device"
                    className="flex-1 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                  <label className="px-3 py-2 rounded-xl bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border border-[var(--accent-primary-border)] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                    <span>{uploadingCover ? 'Uploading' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingCover(true);
                        setEditError('');
                        try {
                          const up = await api.uploadMediaFile(file);
                          setEditCover(up.url);
                        } catch (err: any) {
                          setEditError(err?.message || 'Cover upload failed');
                        } finally {
                          setUploadingCover(false);
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Country</label>
                <div className="relative">
                  <select
                    aria-label="Country"
                    value={editCountry}
                    onChange={(e) => setEditCountry(e.target.value)}
                    className="w-full appearance-none bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 pr-9 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  >
                    {COUNTRY_OPTIONS.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="text-[var(--text-secondary)] block mb-1 font-semibold">Profile Privacy</label>
                <div className="relative">
                  <select
                    value={editVisibility}
                    onChange={(e: any) => setEditVisibility(e.target.value)}
                    className="w-full appearance-none bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 pr-9 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  >
                    <option value="public">Public (Visible to everyone)</option>
                    <option value="friends">Friends Only</option>
                    <option value="private">Private (Only you)</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-[var(--text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {editError && (
                <p className="text-xs text-[var(--danger)] font-semibold">{editError}</p>
              )}

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="min-h-[42px] px-6 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] font-extrabold flex items-center gap-2"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
