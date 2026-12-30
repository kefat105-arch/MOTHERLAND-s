import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Film,
  Flame,
  Home,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../api';
import type { Post, ShortVideo, UserProfile } from '../../types';
import { PostCard } from '../PostCard';
import { StoriesBar } from '../StoriesBar';
import { MotherlandLogo } from '../layout/MotherlandLogo';
import { SupportButton } from '../common/SupportButton';
import {
  PlatformQuickSwitcher,
  SafeAvatarImg,
  type PlatformWorkspaceProps,
} from './platformTypes';

type MotherlandTab = 'feed' | 'friends' | 'reels' | 'saved';

export const MotherlandNativeAppView: React.FC<PlatformWorkspaceProps> = ({
  currentUser,
  stories = [],
  shorts = [],
  onBackToSuperApp,
  onSelectPlatform,
  onOpenAuth,
  onOpenCreate,
  onOpenMessages,
  onOpenComments,
  onOpenCreator,
  onOpenShortsPlayer,
  onReact,
  onToggleSave,
  onSharePost,
  onDeletePost,
  onEditPost,
  onReportPost,
  onBlockUser,
}) => {
  const [activeTab, setActiveTab] = useState<MotherlandTab>('feed');
  const [posts, setPosts] = useState<Post[]>([]);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [mlShorts, setMlShorts] = useState<ShortVideo[]>(() =>
    shorts.filter((s) => !s.source || s.source === 'motherland')
  );
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const loadMotherlandPosts = useCallback(
    async (targetPage = 1, reset = false, query?: string) => {
      if (reset) setLoading(true);
      else setLoadingMore(true);
      try {
        const res = await api.getPosts(
          'motherland',
          'motherland',
          targetPage,
          12,
          '',
          undefined,
          query || undefined
        );
        const onlyMl = (res.posts || []).filter((p) => !p.source || p.source === 'motherland');
        setPosts((prev) => {
          if (reset) return onlyMl;
          const seen = new Set(prev.map((x) => x.id));
          const next = [...prev];
          for (const item of onlyMl) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              next.push(item);
            }
          }
          return next;
        });
        setPage(targetPage);
        setHasMore(Boolean(res.hasMore) && onlyMl.length > 0);
      } catch {
        setHasMore(false);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  const loadSavedMotherlandPosts = useCallback(async (query?: string) => {
    try {
      const res = await api.getPosts('saved', 'motherland', 1, 20, '', undefined, query || undefined);
      setSavedPosts(res.posts || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadMotherlandPosts(1, true, submittedSearch || undefined);
  }, [loadMotherlandPosts, submittedSearch]);

  useEffect(() => {
    void api
      .getShorts(false, 1, 20)
      .then((r) => {
        const onlyMl = (r.shorts || []).filter((s) => !s.source || s.source === 'motherland');
        if (onlyMl.length > 0) setMlShorts(onlyMl);
      })
      .catch(() => {});
  }, []);

  // Debounced server DB search
  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (trimmed === submittedSearch) return;
    const timer = window.setTimeout(() => {
      setSubmittedSearch(trimmed);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchQuery, searchOpen, submittedSearch]);

  useEffect(() => {
    if (activeTab === 'saved') {
      void loadSavedMotherlandPosts(submittedSearch || undefined);
    }
    if (activeTab === 'friends' && currentUser) {
      void api
        .getFriendsData()
        .then((data) => {
          if (Array.isArray(data?.friends)) setFriends(data.friends);
        })
        .catch(() => {});
    }
  }, [activeTab, submittedSearch, currentUser, loadSavedMotherlandPosts]);

  useEffect(() => {
    if (activeTab !== 'feed' || !hasMore || loadingMore || loading) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingMore) {
          void loadMotherlandPosts(page + 1, false, submittedSearch || undefined);
        }
      },
      { rootMargin: '2000px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [activeTab, hasMore, loadingMore, loading, page, submittedSearch, loadMotherlandPosts]);

  const mlStories = useMemo(
    () => stories.filter((s) => !s.source || s.source === 'motherland'),
    [stories]
  );

  const creatorsList = useMemo(() => {
    const map = new Map<string, Post['author']>();
    for (const p of posts) {
      if (!map.has(p.author.id)) map.set(p.author.id, p.author);
    }
    return Array.from(map.values());
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeTab === 'saved' ? savedPosts : posts;
    if (!q) return list;
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    return list.filter((p) => {
      const hay = `${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''} ${(p.hashtags || []).join(' ')}`.toLowerCase();
      return hay.includes(q) || (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
    });
  }, [activeTab, posts, savedPosts, searchQuery]);

  const mlVideoShorts = useMemo(() => {
    const fromPosts: ShortVideo[] = posts
      .filter((p) => p.mediaType === 'video' && p.mediaUrl)
      .map((p) => ({
        id: p.id,
        source: 'motherland',
        videoUrl: p.mediaUrl || '',
        thumbnailUrl: p.thumbnailUrl || '',
        title: p.content || p.author.displayName,
        caption: p.content || '',
        hashtags: p.hashtags || [],
        durationSeconds:
          typeof p.videoDuration === 'number'
            ? p.videoDuration
            : parseInt(String(p.videoDuration || '30'), 10) || 30,
        creator: {
          id: p.author.id,
          name: p.author.displayName,
          username: p.author.username,
          avatar: p.author.avatar,
        },
        stats: {
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
          shares: p.stats?.shares || 0,
          views: p.stats?.views || (p.stats?.likes || 1) * 12,
        },
        createdAt: p.createdAt || new Date().toISOString(),
      }));
    const map = new Map<string, ShortVideo>();
    for (const s of [...mlShorts, ...fromPosts]) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values());
  }, [mlShorts, posts]);

  return (
    <div
      data-testid="motherland-native-view"
      className="min-h-screen ml-canvas-bg text-[var(--text-primary)] flex flex-col"
    >
      {/* Pure MOTHERLAND Header */}
      <header className="sticky top-0 z-40 bg-[#004E3A]/88 dark:bg-[#052F24]/86 backdrop-blur-md text-white border-b border-amber-400/25 px-3 sm:px-5 py-2 shadow-lg">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PlatformQuickSwitcher
              activePlatform="motherland_app"
              onSelectPlatform={onSelectPlatform}
              onBackToSuperApp={onBackToSuperApp}
              dark
            />
            <div className="flex items-center gap-2 min-w-0">
              <MotherlandLogo size={34} showText={false} />
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-extrabold tracking-wide text-white truncate">
                  MOTHERLAND
                </h1>
                <p className="text-[10px] text-emerald-200/85 truncate">
                  বাংলাদেশের নিজস্ব প্ল্যাটফর্ম
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className="w-10 h-10 rounded-xl ml-glass-icon-dark flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Search MOTHERLAND"
            >
              {searchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void loadMotherlandPosts(1, true, submittedSearch || undefined)}
              className="w-10 h-10 rounded-xl ml-glass-icon-dark flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Refresh MOTHERLAND feed"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                if (currentUser) {
                  onOpenCreator({
                    id: currentUser.id,
                    name: currentUser.displayName,
                    username: currentUser.username,
                    avatar: currentUser.avatar,
                    source: 'motherland',
                  });
                } else {
                  onOpenAuth();
                }
              }}
              className="w-10 h-10 rounded-xl ml-glass-icon-dark flex items-center justify-center transition-colors cursor-pointer"
              aria-label="My Profile"
            >
              {currentUser?.avatar ? (
                <SafeAvatarImg
                  src={currentUser.avatar}
                  name={currentUser.displayName}
                  className="w-7 h-7 rounded-full"
                />
              ) : (
                <User className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!currentUser) onOpenAuth();
                else onOpenCreate('post');
              }}
              className="h-10 px-3 rounded-xl bg-[#F42A41] hover:bg-[#dc263b] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Post</span>
            </button>
          </div>
        </div>

        {searchOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSubmittedSearch(searchQuery.trim());
            }}
            className="max-w-5xl mx-auto mt-2 flex gap-2"
          >
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim() && submittedSearch) setSubmittedSearch('');
              }}
              placeholder="Search MOTHERLAND posts & creators..."
              className="flex-1 h-10 px-3.5 rounded-xl bg-black/25 border border-emerald-300/30 text-sm text-white placeholder:text-emerald-100/60 focus:outline-none focus:border-emerald-300"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-[#F42A41] text-white text-xs font-bold cursor-pointer"
            >
              Search
            </button>
          </form>
        )}
      </header>

      {/* Main Column */}
      <div className="flex-1 max-w-3xl w-full mx-auto px-2.5 sm:px-4 py-4 pb-24 space-y-4">
        {/* Composer Card */}
        <div className="rounded-2xl ml-glass p-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (!currentUser) onOpenAuth();
                else onOpenCreate('post');
              }}
              className="flex-1 h-10 px-4 rounded-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-left text-xs sm:text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {currentUser
                ? `Share something with MOTHERLAND, ${currentUser.displayName.split(' ')[0]}...`
                : 'Sign in to publish posts, photos & videos on MOTHERLAND'}
            </button>
            <button
              type="button"
              onClick={() => (currentUser ? onOpenCreate('post') : onOpenAuth())}
              className="w-10 h-10 rounded-xl ml-glass-icon text-emerald-500 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Share Photo"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => (currentUser ? onOpenCreate('short') : onOpenAuth())}
              className="w-10 h-10 rounded-xl ml-glass-icon text-rose-500 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Share Video"
            >
              <Film className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Stories */}
        {activeTab === 'feed' && mlStories.length > 0 && (
          <StoriesBar
            stories={mlStories}
            currentUser={currentUser}
            onCreateStory={() => (currentUser ? onOpenCreate('story') : onOpenAuth())}
            onStoryViewed={(id) => {
              void id;
            }}
            onDeleteStory={(id) => void api.deleteStory(id).catch(() => {})}
          />
        )}

        {activeTab === 'friends' ? (
          <div className="space-y-4">
            {friends.length > 0 && (
              <section className="rounded-2xl ml-glass p-4 space-y-3">
                <h2 className="text-sm font-extrabold">Your MOTHERLAND Friends ({friends.length})</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {friends.map((fr) => (
                    <div
                      key={fr.id}
                      className="p-2.5 rounded-xl ml-glass-chip flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCreator({
                            id: fr.id,
                            name: fr.displayName,
                            username: fr.username,
                            avatar: fr.avatar,
                            source: 'motherland',
                          })
                        }
                        className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                      >
                        <SafeAvatarImg
                          src={fr.avatar}
                          name={fr.displayName}
                          className="w-10 h-10 rounded-full"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{fr.displayName}</p>
                          <p className="text-xs text-[var(--text-secondary)] truncate">@{fr.username}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenMessages?.()}
                        className="h-9 px-3 rounded-lg bg-[#006A4E] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Chat</span>
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="rounded-2xl ml-glass p-4 space-y-3">
              <h2 className="text-sm font-extrabold">Community Creators</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {creatorsList.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-xl ml-glass-chip flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreator({
                          id: c.id,
                          name: c.displayName,
                          username: c.username,
                          avatar: c.avatar,
                          source: 'motherland',
                        })
                      }
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <SafeAvatarImg
                        src={c.avatar}
                        name={c.displayName}
                        className="w-10 h-10 rounded-full"
                        fallbackBg="bg-[#006A4E] text-white"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{c.displayName}</p>
                        <p className="text-xs text-[var(--text-secondary)] truncate">@{c.username}</p>
                      </div>
                    </button>
                    <SupportButton
                      creatorId={c.id}
                      source="motherland"
                      displayName={c.displayName}
                      username={c.username}
                      avatar={c.avatar}
                      size="xs"
                    />
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : activeTab === 'reels' ? (
          mlVideoShorts.length === 0 ? (
            <div className="py-14 text-center rounded-2xl ml-glass">
              <Sparkles className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
              <p className="text-sm font-bold">No MOTHERLAND Reels yet</p>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Upload a vertical video or short clip to feature it first.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {mlVideoShorts.map((sh, idx) => (
                <button
                  key={sh.id}
                  type="button"
                  onClick={() => onOpenShortsPlayer?.(mlVideoShorts, idx)}
                  className="relative aspect-[9/16] rounded-2xl ml-floating-tile overflow-hidden bg-black group text-left cursor-pointer"
                >
                  {sh.thumbnailUrl ? (
                    <img
                      src={sh.thumbnailUrl}
                      alt={sh.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <video
                      src={sh.videoUrl}
                      muted
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 text-white">
                    <p className="text-xs font-bold line-clamp-2 leading-snug">{sh.title}</p>
                    <p className="text-[11px] text-white/75 truncate mt-0.5">{sh.creator.name}</p>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : loading && filteredPosts.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-[var(--text-secondary)]">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
            <span className="text-xs">Loading MOTHERLAND community feed...</span>
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="py-14 px-6 text-center rounded-2xl ml-glass space-y-3">
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {activeTab === 'saved'
                ? 'No saved MOTHERLAND posts yet'
                : 'No MOTHERLAND posts match right now'}
            </p>
            <button
              type="button"
              onClick={() => (currentUser ? onOpenCreate('post') : onOpenAuth())}
              className="px-4 py-2 rounded-xl bg-[#006A4E] text-white text-xs font-bold cursor-pointer"
            >
              Create First Post
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUser={currentUser}
                onReact={(id, reaction) => onReact?.(id, reaction)}
                onToggleSave={(id) => onToggleSave?.(id)}
                onSharePost={onSharePost}
                onDeletePost={onDeletePost}
                onEditPost={onEditPost}
                onReportPost={onReportPost}
                onBlockUser={onBlockUser}
                onOpenComments={(id, ytId, meta) =>
                  onOpenComments({
                    postId: id,
                    youtubeVideoId: ytId,
                    source: meta?.source || 'motherland',
                    externalUrl: meta?.externalUrl || post.originalUrl || post.mediaUrl,
                    originalUrl: meta?.originalUrl || post.originalUrl,
                    title: post.content?.slice(0, 50),
                    creatorId: meta?.creatorId || post.author?.id,
                    creatorName: meta?.creatorName || post.author?.displayName,
                    creatorUsername: meta?.creatorUsername || post.author?.username,
                    creatorAvatar: meta?.creatorAvatar || post.author?.avatar,
                    mediaType: meta?.mediaType || post.mediaType,
                    videoUrl: meta?.videoUrl || post.mediaUrl,
                    thumbnailUrl: meta?.thumbnailUrl || post.thumbnailUrl,
                    startTime: meta?.startTime,
                  })
                }
                onOpenCreator={(c) =>
                  onOpenCreator({
                    id: c.id,
                    name: c.name,
                    username: c.username,
                    avatar: c.avatar,
                    source: c.source || 'motherland',
                    channelId: c.id,
                  })
                }
              />
            ))}
            <div ref={sentinelRef} className="h-6" aria-hidden="true" />
          </div>
        )}
      </div>

      {/* Authentic MOTHERLAND Bottom Navigation Bar */}
      <nav
        aria-label="MOTHERLAND Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/80 dark:bg-[#0D1422]/85 backdrop-blur-md border-t border-amber-500/20 px-2 pt-1 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
      >
        <div className="max-w-xl mx-auto grid grid-cols-5 items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            className={`min-h-[46px] flex flex-col items-center justify-center rounded-xl text-[10px] font-semibold cursor-pointer ${
              activeTab === 'feed'
                ? 'text-[#006A4E] dark:text-emerald-400 font-bold'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${activeTab === 'feed' ? 'ml-glass-icon' : ''}`}>
              <Home className="w-4 h-4" />
            </span>
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('friends')}
            className={`min-h-[46px] flex flex-col items-center justify-center rounded-xl text-[10px] font-semibold cursor-pointer ${
              activeTab === 'friends'
                ? 'text-[#006A4E] dark:text-emerald-400 font-bold'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${activeTab === 'friends' ? 'ml-glass-icon' : ''}`}>
              <Users className="w-4 h-4" />
            </span>
            <span>Friends</span>
          </button>
          <button
            type="button"
            onClick={() => (currentUser ? onOpenCreate('menu') : onOpenAuth())}
            className="min-h-[46px] flex items-center justify-center cursor-pointer"
            aria-label="Create on MOTHERLAND"
          >
            <span className="w-11 h-9 rounded-xl bg-gradient-to-r from-[#006A4E] to-[#F42A41] border border-amber-300/60 text-white flex items-center justify-center shadow-md">
              <Plus className="w-5 h-5" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reels')}
            className={`min-h-[46px] flex flex-col items-center justify-center rounded-xl text-[10px] font-semibold cursor-pointer ${
              activeTab === 'reels'
                ? 'text-[#006A4E] dark:text-emerald-400 font-bold'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${activeTab === 'reels' ? 'ml-glass-icon' : ''}`}>
              <Flame className="w-4 h-4" />
            </span>
            <span>Reels</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`min-h-[46px] flex flex-col items-center justify-center rounded-xl text-[10px] font-semibold cursor-pointer ${
              activeTab === 'saved'
                ? 'text-[#006A4E] dark:text-emerald-400 font-bold'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <span className={`w-8 h-7 rounded-xl flex items-center justify-center mb-0.5 ${activeTab === 'saved' ? 'ml-glass-icon' : ''}`}>
              <Bookmark className="w-4 h-4" />
            </span>
            <span>Saved</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
