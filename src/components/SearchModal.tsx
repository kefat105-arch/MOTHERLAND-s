import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  X,
  Play,
  Flame,
  Users,
  Loader2,
  Film,
  Shield,
  Youtube,
  Music2,
  Camera,
  Globe,
  CheckCircle2,
  ChevronRight,
  Tv,
  BookOpen,
} from 'lucide-react';
import { api } from '../api';
import type {
  LongVideo,
  PlatformSource,
  Post,
  SearchAccountResult,
  ShortVideo,
  UserProfile,
} from '../types';
import { useBackHandler } from '../hooks/useBackNavigation';
import {
  getOfflineLongVideos,
  getOfflinePosts,
  getOfflineShorts,
  isAppOnline,
} from '../services/offlineVideoEngine';
import {
  BROKEN_VIDEO_DETECTED_EVENT,
  BrokenVideoDetail,
  filterPlayableVideos,
  matchesBrokenVideoDetail,
} from '../services/brokenVideoGuard';
import { SupportButton } from './common/SupportButton';

interface CachedSearchCreator {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  source: PlatformSource;
  followersCount?: number;
}

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onWatchVideo: (video: LongVideo) => void;
  onOpenShortsPlayer: (list: ShortVideo[], startIndex: number) => void;
  onOpenCreator: (user: UserProfile) => void;
  onOpenSocialCreator?: (account: SearchAccountResult) => void;
  cachedPosts?: Post[];
  cachedShorts?: ShortVideo[];
  cachedLongVideos?: LongVideo[];
  cachedCreators?: CachedSearchCreator[];
}

type SearchTabId = 'all' | 'videos' | 'accounts' | 'shorts' | 'posts';
type PlatformFilterId = 'all' | PlatformSource;

const PLATFORM_META: Record<
  PlatformSource,
  { label: string; shortLabel: string; chipBg: string; chipText: string; badgeBg: string }
> = {
  youtube: {
    label: 'YouTube',
    shortLabel: 'YT',
    chipBg: 'bg-red-500/15 border-red-500/35',
    chipText: 'text-red-400',
    badgeBg: 'bg-red-600 text-white',
  },
  tiktok: {
    label: 'TikTok',
    shortLabel: 'TikTok',
    chipBg: 'bg-cyan-500/15 border-cyan-400/35',
    chipText: 'text-cyan-300',
    badgeBg: 'bg-zinc-900 border border-cyan-400/50 text-cyan-300',
  },
  instagram: {
    label: 'Instagram',
    shortLabel: 'IG',
    chipBg: 'bg-pink-500/15 border-pink-500/35',
    chipText: 'text-pink-400',
    badgeBg: 'bg-gradient-to-r from-pink-600 to-purple-600 text-white',
  },
  facebook: {
    label: 'Facebook',
    shortLabel: 'FB',
    chipBg: 'bg-blue-500/15 border-blue-500/35',
    chipText: 'text-blue-400',
    badgeBg: 'bg-blue-600 text-white',
  },
  rednote: {
    label: 'RedNote',
    shortLabel: 'RedNote',
    chipBg: 'bg-rose-500/15 border-rose-500/35',
    chipText: 'text-rose-400',
    badgeBg: 'bg-rose-600 text-white',
  },
  bilibili: {
    label: 'Bilibili',
    shortLabel: 'Bilibili',
    chipBg: 'bg-sky-500/15 border-sky-500/35',
    chipText: 'text-sky-400',
    badgeBg: 'bg-sky-600 text-white',
  },
  douyin: {
    label: 'Douyin',
    shortLabel: 'Douyin',
    chipBg: 'bg-cyan-500/15 border-cyan-400/35',
    chipText: 'text-cyan-300',
    badgeBg: 'bg-zinc-900 border border-cyan-400/50 text-cyan-300',
  },
  motherland: {
    label: 'MOTHERLAND',
    shortLabel: 'ML',
    chipBg: 'bg-emerald-500/15 border-emerald-500/35',
    chipText: 'text-emerald-400',
    badgeBg: 'bg-emerald-600 text-white',
  },
};

function renderPlatformIcon(source: PlatformSource, size = 'w-3 h-3') {
  if (source === 'youtube') return <Youtube className={`${size} text-red-500 flex-shrink-0`} />;
  if (source === 'tiktok') return <Music2 className={`${size} text-cyan-400 flex-shrink-0`} />;
  if (source === 'instagram') return <Camera className={`${size} text-pink-400 flex-shrink-0`} />;
  if (source === 'facebook') return <Globe className={`${size} text-blue-400 flex-shrink-0`} />;
  if (source === 'rednote') return <BookOpen className={`${size} text-rose-400 flex-shrink-0`} />;
  if (source === 'bilibili') return <Tv className={`${size} text-sky-400 flex-shrink-0`} />;
  if (source === 'douyin') return <Flame className={`${size} text-cyan-300 flex-shrink-0`} />;
  return <Shield className={`${size} text-emerald-400 flex-shrink-0`} />;
}

function formatCompactCount(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  onWatchVideo,
  onOpenShortsPlayer,
  onOpenCreator,
  onOpenSocialCreator,
  cachedPosts = [],
  cachedShorts = [],
  cachedLongVideos = [],
  cachedCreators = [],
}) => {
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SearchTabId>('all');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilterId>('all');
  const [loading, setLoading] = useState(false);

  const [videos, setVideos] = useState<LongVideo[]>([]);
  const [shorts, setShorts] = useState<ShortVideo[]>([]);
  const [people, setPeople] = useState<UserProfile[]>([]);
  const [accounts, setAccounts] = useState<SearchAccountResult[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [queryLooksLikeName, setQueryLooksLikeName] = useState(false);

  const offlinePoolRef = React.useRef<{
    videos: LongVideo[];
    shorts: ShortVideo[];
    posts: Post[];
  }>({ videos: [], shorts: [], posts: [] });

  const isComposingRef = React.useRef(false);
  const abortRef = React.useRef<AbortController | null>(null);

  useBackHandler('universal-search-modal', isOpen, onClose, 66);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void Promise.all([
      getOfflineLongVideos().catch(() => [] as LongVideo[]),
      getOfflineShorts().catch(() => [] as ShortVideo[]),
      getOfflinePosts().catch(() => [] as Post[]),
    ]).then(([offVideos, offShorts, offPosts]) => {
      if (active) {
        offlinePoolRef.current = { videos: offVideos, shorts: offShorts, posts: offPosts };
      }
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  const computeLocalInstantMatches = React.useCallback(
    (rawQuery: string) => {
      const clean = rawQuery.trim().toLowerCase();
      if (!clean) {
        return {
          videos: [] as LongVideo[],
          shorts: [] as ShortVideo[],
          posts: [] as Post[],
          accounts: [] as SearchAccountResult[],
        };
      }
      const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);
      const isMatch = (text: string) => {
        const lower = text.toLowerCase();
        if (lower.includes(clean)) return true;
        return tokens.length > 0 && tokens.every((t) => lower.includes(t));
      };

      const vPool = [...cachedLongVideos, ...offlinePoolRef.current.videos];
      const matchedVideos: LongVideo[] = [];
      const seenV = new Set<string>();
      for (const v of vPool) {
        if (!v?.id || seenV.has(v.id)) continue;
        if (isMatch(`${v.title} ${v.description || ''} ${v.channel?.title || ''}`)) {
          seenV.add(v.id);
          matchedVideos.push(v);
        }
      }

      const sPool = [...cachedShorts, ...offlinePoolRef.current.shorts];
      const matchedShorts: ShortVideo[] = [];
      const seenS = new Set<string>();
      for (const s of sPool) {
        if (!s?.id || seenS.has(s.id)) continue;
        if (isMatch(`${s.title} ${s.caption || ''} ${s.creator?.name || ''} ${(s.hashtags || []).join(' ')}`)) {
          seenS.add(s.id);
          matchedShorts.push(s);
        }
      }

      const pPool = [...cachedPosts, ...offlinePoolRef.current.posts];
      const matchedPosts: Post[] = [];
      const seenP = new Set<string>();
      for (const p of pPool) {
        if (!p?.id || seenP.has(p.id)) continue;
        if (isMatch(`${p.content || ''} ${p.author?.displayName || ''} ${p.author?.username || ''}`)) {
          seenP.add(p.id);
          matchedPosts.push(p);
          if (p.mediaType === 'video' && p.mediaUrl && !seenV.has(p.id)) {
            seenV.add(p.id);
            matchedVideos.push({
              id: p.id,
              source: p.source || 'motherland',
              youtubeId: p.source === 'youtube' ? p.externalId : undefined,
              videoUrl: p.mediaUrl,
              thumbnailUrl: p.thumbnailUrl || '',
              title: p.content || `${p.author?.displayName || 'Creator'} Video`,
              description: p.content || '',
              duration: p.videoDuration || '0:30',
              channel: {
                id: p.author?.id || 'motherland',
                title: p.author?.displayName || 'Creator',
                avatar: p.author?.avatar || '',
                isVerified: p.author?.isVerified,
              },
              stats: {
                views: p.stats?.views || 0,
                likes: p.stats?.likes || 0,
                comments: p.stats?.comments || 0,
              },
              publishedAt: p.createdAt,
            });
          }
        }
      }

      const matchedAccounts: SearchAccountResult[] = [];
      const seenA = new Set<string>();
      for (const c of cachedCreators) {
        if (!c?.id) continue;
        const k = `${c.source}:${c.id}`;
        if (seenA.has(k)) continue;
        if (isMatch(`${c.displayName} ${c.username}`)) {
          seenA.add(k);
          matchedAccounts.push({
            id: c.id,
            source: c.source,
            displayName: c.displayName,
            username: c.username,
            avatar: c.avatar,
            followerCount: c.followersCount,
          });
        }
      }

      return {
        videos: filterPlayableVideos(matchedVideos).slice(0, 24),
        shorts: filterPlayableVideos(matchedShorts).slice(0, 24),
        posts: filterPlayableVideos(matchedPosts).slice(0, 20),
        accounts: matchedAccounts.slice(0, 16),
      };
    },
    [cachedLongVideos, cachedShorts, cachedPosts, cachedCreators]
  );

  const resetResults = React.useCallback(() => {
    setVideos([]);
    setShorts([]);
    setPeople([]);
    setAccounts([]);
    setPosts([]);
    setQueryLooksLikeName(false);
  }, []);

  const runSearch = React.useCallback(
    async (rawQuery: string) => {
      const clean = rawQuery.trim();
      if (!clean) {
        abortRef.current?.abort();
        resetResults();
        setLoading(false);
        return;
      }

      const local = computeLocalInstantMatches(clean);
      setVideos(local.videos);
      setShorts(local.shorts);
      setPosts(local.posts);
      setAccounts(local.accounts);

      if (!isAppOnline()) {
        setLoading(false);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      try {
        const res = await api.searchAll(clean, controller.signal);
        if (controller.signal.aborted) return;

        const mergeById = <T extends { id: string }>(primary: T[], extra: T[]): T[] => {
          const seen = new Set<string>();
          const out: T[] = [];
          for (const item of [...primary, ...extra]) {
            if (!item?.id || seen.has(item.id)) continue;
            seen.add(item.id);
            out.push(item);
          }
          return out;
        };

        setVideos(filterPlayableVideos(mergeById(res.videos || [], local.videos)));
        setShorts(filterPlayableVideos(mergeById(res.shorts || [], local.shorts)));
        setPeople(res.people || []);
        const serverAccounts =
          res.accounts && res.accounts.length > 0
            ? res.accounts
            : (res.people || []).map((u) => ({
                id: u.id,
                userId: u.id,
                source: 'motherland' as const,
                displayName: u.displayName,
                username: u.username,
                avatar: u.avatar || '',
                bio: u.bio,
                isVerified: u.isVerified,
                followerCount: u.followersCount,
              }));
        setAccounts(mergeById(serverAccounts, local.accounts));
        setPosts(filterPlayableVideos(mergeById(res.posts || [], local.posts)));
        setQueryLooksLikeName(Boolean(res.queryLooksLikeName));
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.warn('Universal search notice:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [resetResults, computeLocalInstantMatches]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (isComposingRef.current) return;
    const clean = query.trim();
    if (!clean) {
      abortRef.current?.abort();
      resetResults();
      setLoading(false);
      return;
    }

    // Immediate instant local/cached match paint on every keystroke (<5ms)
    const instant = computeLocalInstantMatches(clean);
    if (
      instant.videos.length > 0 ||
      instant.shorts.length > 0 ||
      instant.accounts.length > 0 ||
      instant.posts.length > 0
    ) {
      setVideos(instant.videos);
      setShorts(instant.shorts);
      setAccounts(instant.accounts);
      setPosts(instant.posts);
    }

    const timer = window.setTimeout(() => {
      void runSearch(clean);
    }, 220);

    return () => window.clearTimeout(timer);
  }, [query, isOpen, runSearch, resetResults, computeLocalInstantMatches]);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
    }
  }, [isOpen]);

  useEffect(() => {
    const onBroken = (e: Event) => {
      const detail = (e as CustomEvent<BrokenVideoDetail>).detail;
      if (!detail) return;
      setVideos((prev) => prev.filter((v) => !matchesBrokenVideoDetail(v, detail)));
      setShorts((prev) => prev.filter((s) => !matchesBrokenVideoDetail(s, detail)));
      setPosts((prev) => prev.filter((p) => !matchesBrokenVideoDetail(p, detail)));
    };
    window.addEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
    return () => window.removeEventListener(BROKEN_VIDEO_DETECTED_EVENT, onBroken);
  }, []);

  const filteredVideos = useMemo(
    () =>
      platformFilter === 'all'
        ? videos
        : videos.filter((v) => (v.source || 'motherland') === platformFilter),
    [videos, platformFilter]
  );

  const filteredShorts = useMemo(
    () =>
      platformFilter === 'all'
        ? shorts
        : shorts.filter((s) => (s.source || 'motherland') === platformFilter),
    [shorts, platformFilter]
  );

  const filteredAccounts = useMemo(
    () =>
      platformFilter === 'all'
        ? accounts
        : accounts.filter((a) => (a.source || 'motherland') === platformFilter),
    [accounts, platformFilter]
  );

  const filteredPosts = useMemo(
    () =>
      platformFilter === 'all'
        ? posts
        : posts.filter((p) => (p.source || 'motherland') === platformFilter),
    [posts, platformFilter]
  );

  const platformCountsSummary = useMemo(() => {
    const map: Record<PlatformSource, { accounts: number; videos: number }> = {
      youtube: { accounts: 0, videos: 0 },
      tiktok: { accounts: 0, videos: 0 },
      instagram: { accounts: 0, videos: 0 },
      facebook: { accounts: 0, videos: 0 },
      rednote: { accounts: 0, videos: 0 },
      bilibili: { accounts: 0, videos: 0 },
      douyin: { accounts: 0, videos: 0 },
      motherland: { accounts: 0, videos: 0 },
    };
    for (const a of accounts) {
      const s = a.source || 'motherland';
      if (map[s]) map[s].accounts += 1;
    }
    for (const v of videos) {
      const s = v.source || 'motherland';
      if (map[s]) map[s].videos += 1;
    }
    return map;
  }, [accounts, videos]);

  if (!isOpen) return null;

  const showAccounts = activeTab === 'all' || activeTab === 'accounts';
  const showVideos = activeTab === 'all' || activeTab === 'videos';
  const showShorts = activeTab === 'all' || activeTab === 'shorts';
  const showPosts = activeTab === 'all' || activeTab === 'posts';

  const hasAnyResults =
    videos.length > 0 || shorts.length > 0 || accounts.length > 0 || posts.length > 0;
  const hasFilteredResults =
    filteredVideos.length > 0 ||
    filteredShorts.length > 0 ||
    filteredAccounts.length > 0 ||
    filteredPosts.length > 0;

  const handleAccountClick = (acc: SearchAccountResult) => {
    onClose();
    if (onOpenSocialCreator) {
      onOpenSocialCreator(acc);
      return;
    }
    const fallback = people.find((u) => u.id === acc.id || u.id === acc.userId);
    if (fallback) {
      onOpenCreator(fallback);
    } else {
      onOpenCreator({
        id: acc.userId || acc.id,
        username: acc.username,
        displayName: acc.displayName,
        avatar: acc.avatar,
        coverImage: '',
        bio: acc.bio || '',
        joinedDate: new Date().toISOString(),
        isVerified: Boolean(acc.isVerified),
        friendsCount: 0,
        followersCount: acc.followerCount || 0,
        followingCount: 0,
        postsCount: acc.videoCount || 0,
        createdAt: new Date().toISOString(),
        privacy: {
          profileVisibility: 'public',
          showOnlineStatus: true,
          allowDirectMessages: 'everyone',
          showContactInfo: false,
        },
      });
    }
  };

  return (
    <div
      data-testid="universal-search-modal"
      className="fixed inset-0 z-[95] bg-black/70 backdrop-blur-sm flex items-start justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-[92vh] sm:h-[84vh] sm:rounded-3xl ml-glass-elevated border border-amber-400/25 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header: Search Bar + Horizontal Filter Strip (Right-to-Left / Left-to-Right Scrollable) */}
        <div className="p-3 sm:p-4 border-b border-amber-400/25 space-y-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              isComposingRef.current = false;
              void runSearch(query);
            }}
            className="flex items-center gap-2"
          >
            <div className="flex-1 flex items-center gap-2 px-3 h-11 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] focus-within:border-[var(--accent-primary)]">
              <Search className="w-4 h-4 text-[var(--text-muted)] flex-shrink-0" />
              <input
                type="text"
                autoFocus
                data-testid="universal-search-input"
                value={query}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  setQuery((e.target as HTMLInputElement).value);
                }}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    onClose();
                  }
                }}
                placeholder="ভিডিও, শর্টস, নাম বা অ্যাকাউন্ট খুঁজুন..."
                className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
              />
              {loading && (
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)] flex-shrink-0" />
              )}
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setPlatformFilter('all');
                  }}
                  className="w-7 h-7 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="px-3 py-1 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-xs font-bold shrink-0"
              >
                Search
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 rounded-xl ml-glass-chip text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Close
            </button>
          </form>

          {/* Horizontal Category Tabs: সব · ভিডিও · অ্যাকাউন্ট · শর্টস · পোস্ট */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {(
              [
                { id: 'all', label: 'সব (All)', count: videos.length + accounts.length + shorts.length },
                { id: 'videos', label: 'ভিডিও (Videos)', count: videos.length },
                { id: 'accounts', label: 'অ্যাকাউন্ট (Accounts)', count: accounts.length },
                { id: 'shorts', label: 'শর্টস (Shorts)', count: shorts.length },
                { id: 'posts', label: 'পোস্ট (Posts)', count: posts.length },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  activeTab === t.id
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border border-amber-400/50'
                    : 'ml-glass-chip text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{t.label}</span>
                {query.trim() && t.count > 0 && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${
                      activeTab === t.id
                        ? 'bg-black/20 text-current'
                        : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Horizontal Platform Switcher Strip: সব প্ল্যাটফর্ম · YouTube · TikTok · Instagram · Facebook · MOTHERLAND */}
          {query.trim() && hasAnyResults && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setPlatformFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap border transition-colors ${
                  platformFilter === 'all'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-primary)] border-amber-400/40'
                    : 'ml-glass-chip text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                সব প্ল্যাটফর্ম
              </button>
              {(['youtube', 'bilibili', 'tiktok', 'instagram', 'facebook', 'motherland'] as PlatformSource[]).map(
                (src) => {
                  const meta = PLATFORM_META[src];
                  const stats = platformCountsSummary[src];
                  const totalForSrc =
                    activeTab === 'accounts'
                      ? stats.accounts
                      : activeTab === 'videos'
                      ? stats.videos
                      : stats.accounts + stats.videos;
                  const isActive = platformFilter === src;
                  return (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setPlatformFilter(isActive ? 'all' : src)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap border flex items-center gap-1 transition-colors ${
                        isActive
                          ? `${meta.chipBg} ${meta.chipText}`
                          : 'ml-glass-chip text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {renderPlatformIcon(src, 'w-3 h-3')}
                      <span>{meta.label}</span>
                      {totalForSrc > 0 && (
                        <span className="text-[10px] opacity-80">({totalForSrc})</span>
                      )}
                    </button>
                  );
                }
              )}
            </div>
          )}
        </div>

        {/* Results Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-5">
          {!query.trim() ? (
            <div className="py-16 text-center space-y-2 text-xs text-[var(--text-secondary)]">
              <Search className="w-8 h-8 mx-auto text-[var(--text-muted)] opacity-50" />
              <p className="font-semibold text-[var(--text-primary)]">
                সব প্ল্যাটফর্মে একসাথে সার্চ করুন
              </p>
              <p className="max-w-xs mx-auto">
                YouTube, TikTok, Instagram, Facebook, RedNote, Bilibili, Douyin ও MOTHERLAND — যেকোনো নাম বা বিষয় লিখে ভিডিও এবং অ্যাকাউন্ট খুঁজুন।
              </p>
            </div>
          ) : loading && !hasAnyResults ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-primary)]" />
              <span>সব প্ল্যাটফর্ম থেকে খোঁজা হচ্ছে...</span>
            </div>
          ) : !hasAnyResults ? (
            <div className="py-14 text-center text-xs text-[var(--text-secondary)]">
              &ldquo;{query.trim()}&rdquo; এর জন্য কোনো ফলাফল পাওয়া যায়নি।
            </div>
          ) : !hasFilteredResults ? (
            <div className="py-14 text-center space-y-2 text-xs text-[var(--text-secondary)]">
              <p>
                এই প্ল্যাটফর্মে কোনো ফলাফল নেই।
              </p>
              <button
                type="button"
                onClick={() => setPlatformFilter('all')}
                className="px-3 py-1.5 rounded-xl bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] font-bold"
              >
                সব প্ল্যাটফর্ম দেখুন
              </button>
            </div>
          ) : (
            <>
              {/* Multi-Platform Accounts Section (Always prioritized cleanly when searching names or on Accounts tab) */}
              {showAccounts && filteredAccounts.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                      <span>
                        {queryLooksLikeName
                          ? `সব প্ল্যাটফর্মে অ্যাকাউন্ট (${filteredAccounts.length}টি)`
                          : `অ্যাকাউন্ট / চ্যানেল (${filteredAccounts.length}টি)`}
                      </span>
                    </h4>

                    {platformFilter === 'all' && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {(['youtube', 'tiktok', 'instagram', 'facebook', 'rednote', 'bilibili', 'douyin', 'motherland'] as PlatformSource[])
                          .filter((s) => platformCountsSummary[s].accounts > 0)
                          .map((s) => (
                            <span
                              key={s}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${PLATFORM_META[s].chipBg} ${PLATFORM_META[s].chipText}`}
                            >
                              {PLATFORM_META[s].shortLabel}: {platformCountsSummary[s].accounts}
                            </span>
                          ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {(activeTab === 'all' && !queryLooksLikeName
                      ? filteredAccounts.slice(0, 8)
                      : filteredAccounts
                    ).map((acc) => {
                      const src = acc.source || 'motherland';
                      const meta = PLATFORM_META[src];
                      const followers = acc.subscriberCount || formatCompactCount(acc.followerCount);
                      return (
                        <div
                          key={`${src}:${acc.id}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => handleAccountClick(acc)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleAccountClick(acc);
                            }
                          }}
                          className="w-full p-2.5 rounded-2xl ml-floating-tile hover:border-amber-400/50 flex items-center gap-3 text-left transition-colors cursor-pointer"
                        >
                          <div className="relative flex-shrink-0">
                            {acc.avatar ? (
                              <img
                                src={acc.avatar}
                                alt={acc.displayName}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-xl object-cover bg-black/20"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-xl bg-[var(--bg-surface)] flex items-center justify-center text-sm font-bold text-[var(--text-primary)]">
                                {(acc.displayName || 'A').slice(0, 1).toUpperCase()}
                              </div>
                            )}
                            <span
                              className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-lg flex items-center justify-center shadow ${meta.badgeBg}`}
                              title={meta.label}
                            >
                              {renderPlatformIcon(src, 'w-3 h-3')}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {acc.displayName}
                              </p>
                              {acc.isVerified && (
                                <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />
                              )}
                              <SupportButton
                                creatorId={acc.id}
                                source={src}
                                displayName={acc.displayName}
                                username={acc.username}
                                avatar={acc.avatar}
                                channelId={src === 'youtube' ? acc.channelId || acc.id : acc.channelId}
                                size="xs"
                              />
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${meta.badgeBg}`}
                              >
                                {meta.label}
                              </span>
                            </div>

                            <p className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                              @{acc.username}
                              {followers ? ` · ${followers}` : ''}
                              {acc.videoCount ? ` · ${acc.videoCount} videos` : ''}
                            </p>

                            {acc.bio && (
                              <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                                {acc.bio}
                              </p>
                            )}
                          </div>

                          <ChevronRight className="w-4 h-4 text-[var(--text-muted)] flex-shrink-0" />
                        </div>
                      );
                    })}
                  </div>

                  {activeTab === 'all' && !queryLooksLikeName && filteredAccounts.length > 8 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('accounts')}
                      className="w-full py-2 rounded-xl ml-glass-chip text-xs font-bold text-[var(--accent-primary)] transition-colors"
                    >
                      সবগুলো অ্যাকাউন্ট দেখুন ({filteredAccounts.length}টি)
                    </button>
                  )}
                </section>
              )}

              {/* Multi-Platform Videos Section */}
              {showVideos && filteredVideos.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                      <span>ভিডিও ({filteredVideos.length}টি)</span>
                    </h4>

                    {platformFilter === 'all' && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {(['youtube', 'tiktok', 'instagram', 'facebook', 'rednote', 'bilibili', 'douyin', 'motherland'] as PlatformSource[])
                          .filter((s) => platformCountsSummary[s].videos > 0)
                          .map((s) => (
                            <span
                              key={s}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${PLATFORM_META[s].chipBg} ${PLATFORM_META[s].chipText}`}
                            >
                              {PLATFORM_META[s].shortLabel}: {platformCountsSummary[s].videos}
                            </span>
                          ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    {filteredVideos.map((v) => {
                      const src = (v.source || 'motherland') as PlatformSource;
                      const meta = PLATFORM_META[src] || PLATFORM_META.motherland;
                      const viewsStr = formatCompactCount(v.stats?.views);
                      return (
                        <div
                          key={`${src}:${v.id}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            onClose();
                            onWatchVideo(v);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onClose();
                              onWatchVideo(v);
                            }
                          }}
                          className="w-full p-2 rounded-2xl ml-floating-tile hover:border-amber-400/50 flex items-center gap-3 text-left transition-colors cursor-pointer"
                        >
                          <div className="relative w-32 aspect-video rounded-xl overflow-hidden bg-black flex-shrink-0">
                            {v.thumbnailUrl ? (
                              <img
                                src={v.thumbnailUrl}
                                alt={v.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : null}
                            <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                              <Play className="w-4 h-4 text-white fill-current" />
                            </div>
                            <span
                              className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${meta.badgeBg}`}
                            >
                              {meta.shortLabel}
                            </span>
                            {v.duration && v.duration !== '0:00' && (
                              <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-semibold">
                                {v.duration}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-[var(--text-primary)] line-clamp-2">
                              {v.title}
                            </p>
                            <div className="text-[11px] text-[var(--text-secondary)] mt-1 flex items-center gap-1.5 flex-wrap">
                              {renderPlatformIcon(src, 'w-3 h-3')}
                              <span className="truncate max-w-[140px]">{v.channel?.title || meta.label}</span>
                              <SupportButton
                                creatorId={v.channel?.id || `${src}_${v.id}`}
                                source={src}
                                displayName={v.channel?.title || meta.label}
                                avatar={v.channel?.avatar}
                                channelId={src === 'youtube' ? v.channel?.id : undefined}
                                size="xs"
                              />
                              {viewsStr && <span className="text-[var(--text-muted)]">· {viewsStr} views</span>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Multi-Platform Shorts / Small Video Section */}
              {showShorts && filteredShorts.length > 0 && (
                <section className="space-y-2.5">
                  <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    <span>শর্টস ({filteredShorts.length}টি)</span>
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {filteredShorts.map((s, idx) => {
                      const src = (s.source || 'motherland') as PlatformSource;
                      const meta = PLATFORM_META[src] || PLATFORM_META.motherland;
                      return (
                        <div
                          key={`${src}:${s.id}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            onClose();
                            onOpenShortsPlayer(filteredShorts, idx);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onClose();
                              onOpenShortsPlayer(filteredShorts, idx);
                            }
                          }}
                          className="rounded-2xl overflow-hidden bg-black ml-floating-tile aspect-[9/16] relative text-left group cursor-pointer"
                        >
                          {s.thumbnailUrl ? (
                            <img
                              src={s.thumbnailUrl}
                              alt={s.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : null}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                          <span
                            className={`absolute top-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-1 ${meta.badgeBg}`}
                          >
                            {meta.shortLabel}
                          </span>
                          <div className="absolute bottom-2 left-2 right-2">
                            <p className="text-[11px] font-bold text-white line-clamp-2">{s.title}</p>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <p className="text-[10px] text-white/80 truncate max-w-[92px]">{s.creator.name}</p>
                              <SupportButton
                                creatorId={s.creator.id}
                                source={src}
                                displayName={s.creator.name}
                                username={s.creator.username}
                                avatar={s.creator.avatar}
                                channelId={src === 'youtube' ? s.creator.id : undefined}
                                size="xs"
                                variant="overlay"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Posts Section */}
              {showPosts && filteredPosts.length > 0 && (
                <section className="space-y-2">
                  <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                    পোস্ট ({filteredPosts.length}টি)
                  </h4>
                  <div className="space-y-2">
                    {filteredPosts.slice(0, activeTab === 'posts' ? 20 : 6).map((p) => {
                      const src = (p.source || 'motherland') as PlatformSource;
                      const meta = PLATFORM_META[src] || PLATFORM_META.motherland;
                      return (
                        <div
                          key={`${src}:${p.id}`}
                          className="p-3 rounded-2xl ml-floating-tile text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <p className="font-bold text-[var(--text-primary)] truncate">
                                {p.author.displayName}
                              </p>
                              <SupportButton
                                creatorId={p.author.id}
                                source={src}
                                displayName={p.author.displayName}
                                username={p.author.username}
                                avatar={p.author.avatar}
                                size="xs"
                              />
                            </div>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${meta.badgeBg}`}
                            >
                              {meta.shortLabel}
                            </span>
                          </div>
                          <p className="text-[var(--text-secondary)] line-clamp-2 mt-0.5">
                            {p.content}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
