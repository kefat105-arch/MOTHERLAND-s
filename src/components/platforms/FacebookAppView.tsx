import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Film,
  Globe,
  Grid,
  Home,
  Image as ImageIcon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Smile,
  Tv,
  Users,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import { api } from '../../api';
import type { PlatformSource, Post, ReactionType, UserProfile } from '../../types';
import { FIRE_REACTIONS } from '../../data/fireEmojiCatalog';
import { BoostIcon, FireLikeIcon, TalkIcon, VaultIcon } from '../fire/MotherlandIcons';
import { SupportButton } from '../common/SupportButton';
import { TranslatableText } from '../common/ExpandableTranslatableText';
import { WaveLogo } from '../wave/WaveLogo';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../../utils/videoStallRecovery';
import { yieldPrewarmForActivePlayback } from '../../utils/instantVideoPreloader';
import { unwrapDirectMediaUrl } from '../../services/standaloneSocialFeedService';
import { getSectionExcludeIdsSet, recordShownFeedIds } from '../../services/watchSuppression';
import {
  formatCompactCount,
  PlatformQuickSwitcher,
  SafeAvatarImg,
  SafeThumbImg,
  type PlatformWorkspaceProps,
} from './platformTypes';

type FbTab = 'home' | 'watch' | 'friends' | 'saved' | 'menu';
type WatchCategory = 'foryou' | 'live' | 'sports' | 'news' | 'music' | 'comedy';

const WATCH_FILTER_LABELS: Array<{ id: WatchCategory; label: string; query?: string }> = [
  { id: 'foryou', label: 'For You' },
  { id: 'live', label: 'Live', query: 'live' },
  { id: 'sports', label: 'Sports', query: 'sports' },
  { id: 'news', label: 'News', query: 'news' },
  { id: 'music', label: 'Music', query: 'music' },
  { id: 'comedy', label: 'Comedy', query: 'comedy' },
];

const FB_STATUS_GRADIENTS = [
  'bg-gradient-to-br from-[#1877F2] via-[#1B57D6] to-[#3730A3]',
  'bg-gradient-to-br from-[#FF512F] via-[#F03E65] to-[#C81D77]',
  'bg-gradient-to-br from-[#0F766E] via-[#059669] to-[#10B981]',
  'bg-gradient-to-br from-[#6D28D9] via-[#9333EA] to-[#DB2777]',
  'bg-gradient-to-br from-[#1E293B] via-[#0F172A] to-[#334155]',
  'bg-gradient-to-br from-[#EA580C] via-[#F59E0B] to-[#D97706]',
];

function getStatusGradientClass(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return FB_STATUS_GRADIENTS[hash % FB_STATUS_GRADIENTS.length];
}

function getFbPhotoList(post: Post): string[] {
  const urls: string[] = [];
  const pushUnique = (raw?: string | null) => {
    const clean = unwrapDirectMediaUrl(raw || undefined) || String(raw || '').trim();
    if (!clean || clean.startsWith('blob:') || clean.startsWith('data:text')) return;
    if (!urls.includes(clean)) urls.push(clean);
  };
  if (Array.isArray(post.images)) {
    for (const img of post.images) pushUnique(img);
  }
  if (post.mediaType === 'image') {
    pushUnique(post.mediaUrl);
    pushUnique(post.thumbnailUrl);
  }
  return urls;
}

function formatFbRelativeTime(iso?: string): string {
  if (!iso) return 'Just now';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'Recently';
  const diffMin = Math.max(1, Math.floor((Date.now() - t) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return `${Math.floor(diffDay / 7)}w`;
}

export const FacebookAppView: React.FC<PlatformWorkspaceProps> = ({
  currentUser,
  onBackToSuperApp,
  onSelectPlatform,
  onOpenAuth,
  onOpenCreate,
  onOpenMessages,
  onOpenComments,
  onOpenCreator,
  onReact,
  onToggleSave,
  onSharePost,
}) => {
  const [tab, setTab] = useState<FbTab>('home');
  const [watchCategory, setWatchCategory] = useState<WatchCategory>('foryou');
  const [posts, setPosts] = useState<Post[]>([]);
  const [searchCreators, setSearchCreators] = useState<
    Array<{
      id: string;
      displayName: string;
      username: string;
      avatar: string;
      source: PlatformSource;
    }>
  >([]);
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [userReactions, setUserReactions] = useState<Record<string, ReactionType | null>>({});
  const [pickerPostId, setPickerPostId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [expandedTextIds, setExpandedTextIds] = useState<Record<string, boolean>>({});
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [storyViewerIdx, setStoryViewerIdx] = useState<number | null>(null);
  const [storyPaused, setStoryPaused] = useState(false);
  const [storyLiked, setStoryLiked] = useState<Record<string, boolean>>({});
  const [photoLightbox, setPhotoLightbox] = useState<{ post: Post; photos: string[]; index: number } | null>(null);
  const [toast, setToast] = useState('');
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const hydratedRef = useRef(false);
  const postsRef = useRef<Post[]>([]);
  const loadedIdsRef = useRef<Set<string>>(new Set());
  const pageRef = useRef(1);
  const loadingMoreRef = useRef(false);
  const playingIdRef = useRef<string | null>(null);
  const watchBootstrappedRef = useRef(false);
  playingIdRef.current = playingId;

  useEffect(() => {
    postsRef.current = posts;
    const nextSet = new Set<string>();
    for (const p of posts) {
      if (p.id) nextSet.add(p.id);
      if (p.externalId) nextSet.add(p.externalId);
    }
    loadedIdsRef.current = nextSet;
  }, [posts]);

  const fetchFacebook = useCallback(
    async (
      targetPage = 1,
      append = false,
      query?: string,
      mediaOnly?: 'video'
    ) => {
      if (append) {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else if (postsRef.current.length === 0 || query !== undefined) {
        setLoading(true);
      }
      try {
        let attemptPage = targetPage;
        let finalFetched: Post[] = [];
        let fetchedCreators: Array<{
          id: string;
          displayName: string;
          username: string;
          avatar: string;
          source: PlatformSource;
        }> = [];
        let serverHasMore = true;
        const maxTries = append && !query ? 2 : 1;

        for (let attempt = 0; attempt < maxTries; attempt++) {
          const excludeSet =
            append && !query
              ? new Set([...getSectionExcludeIdsSet('facebook', true), ...loadedIdsRef.current])
              : getSectionExcludeIdsSet('facebook', true);
          let res = await api.getSocialMixedFeed(attemptPage, 20, undefined, {
            bucket: 'facebook',
            sourceFilter: 'facebook',
            mediaOnly,
            query: query || undefined,
            excludeIds: !query ? excludeSet : undefined,
            strictExclude: !query && attempt === 0,
          });
          // Graceful fallback if strict exclusion exhausted unseen batch on page 1
          if ((!res.posts || res.posts.length === 0) && !query && attempt === 0) {
            res = await api.getSocialMixedFeed(attemptPage, 20, undefined, {
              bucket: 'facebook',
              sourceFilter: 'facebook',
              mediaOnly,
              excludeIds: append ? new Set(loadedIdsRef.current) : undefined,
              strictExclude: false,
            });
          }

          const fetched = (res.posts || []).filter((p: Post) => p.source === 'facebook');
          if (Array.isArray(res.creators) && res.creators.length > 0 && attempt === 0) {
            fetchedCreators = res.creators.filter(
              (c) => c.source === 'facebook' || !c.source
            );
          }
          serverHasMore = res.hasMore !== false;
          const netNew = fetched.filter(
            (p) => !loadedIdsRef.current.has(p.id) && (!p.externalId || !loadedIdsRef.current.has(p.externalId))
          );
          finalFetched = fetched;
          if (!append || netNew.length > 0 || !serverHasMore) break;
          attemptPage += 1;
        }

        if (finalFetched.length > 0 && !query) {
          recordShownFeedIds(
            'facebook',
            finalFetched.flatMap((p) => [p.id, p.externalId])
          );
        }

        if (!append) {
          setSearchCreators(query ? fetchedCreators : []);
        } else if (query && fetchedCreators.length > 0) {
          setSearchCreators((prev) => {
            const seen = new Set(prev.map((c) => `${c.source}:${c.id}`));
            const merged = [...prev];
            for (const c of fetchedCreators) {
              const key = `${c.source}:${c.id}`;
              if (!seen.has(key)) {
                seen.add(key);
                merged.push(c);
              }
            }
            return merged;
          });
        }

        setPosts((prev) => {
          if (!append) {
            if (query) return finalFetched;
            if (finalFetched.length === 0) return prev;
            if (mediaOnly === 'video') {
              const seen = new Set(finalFetched.map((x) => x.externalId || x.id));
              const nonVideoPrev = prev.filter((x) => !seen.has(x.externalId || x.id) && x.mediaType !== 'video');
              return [...finalFetched, ...nonVideoPrev];
            }
            const activePost = playingIdRef.current ? prev.find((p) => p.id === playingIdRef.current) : null;
            if (activePost && !finalFetched.some((p) => p.id === activePost.id)) {
              return [activePost, ...finalFetched];
            }
            return finalFetched;
          }
          const seen = new Set(prev.map((x) => x.externalId || x.id));
          const seenId = new Set(prev.map((x) => x.id));
          const next = [...prev];
          for (const it of finalFetched) {
            const k = it.externalId || it.id;
            if (!seen.has(k) && !seenId.has(it.id)) {
              seen.add(k);
              seenId.add(it.id);
              next.push(it);
            }
          }
          return next;
        });
        pageRef.current = attemptPage;
        setPage(attemptPage);
        setHasMore(!query ? serverHasMore : Boolean(serverHasMore) && finalFetched.length > 0);
      } catch {
        if (query) setHasMore(false);
      } finally {
        loadingMoreRef.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  // Instant 0ms SWR hydration from cached browser pool + live server sync
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    void api.getCachedSocialPlatformInstant('facebook', 24).then((cached) => {
      if (cached.posts.length > 0) {
        setPosts((prev) => (prev.length > 0 ? prev : cached.posts));
        setLoading(false);
      }
    });
  }, []);

  useEffect(() => {
    void fetchFacebook(1, false, submittedSearch, tab === 'watch' ? 'video' : undefined);
  }, [fetchFacebook, submittedSearch, tab]);

  // Ensure Watch tab has rich video-only supply when user opens Video/Watch
  useEffect(() => {
    if (tab !== 'watch' || watchBootstrappedRef.current) return;
    const videoCount = posts.filter((p) => p.mediaType === 'video').length;
    if (videoCount < 6) {
      watchBootstrappedRef.current = true;
      void fetchFacebook(1, true, submittedSearch || undefined, 'video');
    }
  }, [tab, posts, submittedSearch, fetchFacebook]);

  // Debounced live search when typing inside FB search box
  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (trimmed === submittedSearch) return;
    const timer = window.setTimeout(() => {
      setSubmittedSearch(trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [searchQuery, searchOpen, submittedSearch]);

  // Load MOTHERLAND friends when opening Friends tab
  useEffect(() => {
    if (tab !== 'friends' || !currentUser) return;
    void api
      .getFriendsData()
      .then((data) => {
        if (Array.isArray(data?.friends)) setFriends(data.friends);
      })
      .catch(() => {});
  }, [tab, currentUser]);

  // Infinite scroll sentinel
  useEffect(() => {
    if (!hasMore || loadingMore || loading || tab === 'saved' || tab === 'friends' || tab === 'menu') {
      return;
    }
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasMore && !loadingMoreRef.current) {
          void fetchFacebook(
            pageRef.current + 1,
            true,
            submittedSearch,
            tab === 'watch' ? 'video' : undefined
          );
        }
      },
      { rootMargin: '2000px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loadingMore, loading, page, tab, submittedSearch, posts.length, fetchFacebook]);

  // Lightbox keyboard navigation
  useEffect(() => {
    if (!photoLightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPhotoLightbox(null);
      } else if (e.key === 'ArrowRight') {
        setPhotoLightbox((cur) =>
          cur ? { ...cur, index: Math.min(cur.photos.length - 1, cur.index + 1) } : null
        );
      } else if (e.key === 'ArrowLeft') {
        setPhotoLightbox((cur) =>
          cur ? { ...cur, index: Math.max(0, cur.index - 1) } : null
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [photoLightbox]);

  const creatorsList = useMemo(() => {
    const map = new Map<string, Post['author']>();
    for (const p of posts) {
      const k = (p.author.username || p.author.id || p.author.displayName).toLowerCase();
      if (!map.has(k)) map.set(k, p.author);
    }
    return Array.from(map.values());
  }, [posts]);

  const matchingSearchCreators = useMemo(() => {
    const q = submittedSearch.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set<string>();
    const combined: Array<{
      id: string;
      displayName: string;
      username: string;
      avatar: string;
      source: PlatformSource;
    }> = [];
    for (const c of searchCreators) {
      const key = `${c.source}:${c.id}:${(c.username || '').toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(c);
      }
    }
    for (const p of posts) {
      const hay = `${p.author.displayName} ${p.author.username}`.toLowerCase();
      if (hay.includes(q)) {
        const key = `facebook:${p.author.id}:${(p.author.username || '').toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          combined.push({
            id: p.author.id,
            displayName: p.author.displayName,
            username: p.author.username,
            avatar: p.author.avatar,
            source: 'facebook',
          });
        }
      }
    }
    return combined.slice(0, 14);
  }, [submittedSearch, searchCreators, posts]);

  const storyItems = useMemo(() => {
    const genericNames = new Set([
      'facebook',
      'facebook watch',
      'facebook video',
      'watch',
      'reels',
      'unknown',
    ]);
    const scored = posts
      .map((p) => {
        const nameLow = (p.author.displayName || '').trim().toLowerCase();
        const isGeneric = !nameLow || genericNames.has(nameLow) || /^facebook\s+watch/i.test(nameLow);
        let score = 0;
        if (!isGeneric) score += 10;
        if (p.author.isVerified) score += 4;
        if (p.author.avatar && !p.author.avatar.startsWith('data:')) score += 4;
        if (p.thumbnailUrl && !p.thumbnailUrl.startsWith('data:')) score += 3;
        if (p.mediaType === 'image') score += 2;
        if (/cricket|icc|shakib|tamim|virat|bcb|ipl|mushfiq|mustafiz/i.test(`${p.author.displayName} ${p.content || ''}`)) {
          score += 5;
        }
        return { post: p, score, nameLow };
      })
      .sort((a, b) => b.score - a.score);

    const seenCreators = new Set<string>();
    const picked: Post[] = [];
    for (const item of scored) {
      const creatorKey = (item.post.author.username || item.nameLow || item.post.author.id).toLowerCase();
      if (seenCreators.has(creatorKey)) continue;
      seenCreators.add(creatorKey);
      picked.push(item.post);
      if (picked.length >= 14) break;
    }
    return picked;
  }, [posts]);

  // Story lightbox auto-advance
  useEffect(() => {
    if (storyViewerIdx === null || storyPaused || storyItems.length === 0) return;
    const timer = window.setTimeout(() => {
      if (storyViewerIdx < storyItems.length - 1) {
        setStoryViewerIdx(storyViewerIdx + 1);
      } else {
        setStoryViewerIdx(null);
      }
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [storyViewerIdx, storyPaused, storyItems.length]);

  const visiblePosts = useMemo(() => {
    if (tab === 'saved') {
      return posts.filter((p) => savedIds[p.id] || p.userInteractions?.isSaved);
    }
    if (tab === 'watch') {
      // Facebook Watch tab strictly shows playable videos
      let base = posts.filter((p) => p.mediaType === 'video' && Boolean(p.mediaUrl));
      if (watchCategory !== 'foryou') {
        const kw = watchCategory.toLowerCase();
        const filtered = base.filter((p) => {
          const hay = `${p.content || ''} ${p.categoryLabel || ''} ${(p.hashtags || []).join(' ')} ${p.author.displayName}`.toLowerCase();
          return hay.includes(kw);
        });
        if (filtered.length > 0) base = filtered;
      }
      return [...base].sort((a, b) => (b.stats?.likes || 0) - (a.stats?.likes || 0));
    }
    return posts;
  }, [posts, tab, savedIds, watchCategory]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 1800);
  };

  const handleShare = async (post: Post) => {
    await onSharePost?.(post.id);
    const url = post.originalUrl || window.location.href;
    if (navigator.share) {
      await navigator.share({ title: post.content || 'Facebook', url }).catch(() => {});
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(url).catch(() => {});
      showToast('Link copied to clipboard');
    }
  };

  const handleSelectWatchCategory = (cat: WatchCategory, q?: string) => {
    setWatchCategory(cat);
    const nextQ = q || '';
    setSearchQuery(nextQ);
    setSubmittedSearch(nextQ);
  };

  const openPostComments = (post: Post) => {
    onOpenComments({
      postId: post.id,
      source: 'facebook',
      externalUrl: post.originalUrl || post.mediaUrl,
      originalUrl: post.originalUrl,
      title: post.content?.slice(0, 45),
      creatorId: post.author.id,
      creatorName: post.author.displayName,
      creatorUsername: post.author.username,
      creatorAvatar: post.author.avatar,
      mediaType: post.mediaType,
      videoUrl: post.mediaType === 'video' ? post.mediaUrl : undefined,
      thumbnailUrl: post.thumbnailUrl || getFbPhotoList(post)[0],
    });
  };

  const renderPhotoCollage = (post: Post, photos: string[]) => {
    if (photos.length === 0) return null;
    if (photos.length === 1) {
      return (
        <button
          type="button"
          onClick={() => setPhotoLightbox({ post, photos, index: 0 })}
          className="w-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden block cursor-pointer"
          aria-label="Open photo"
        >
          <SafeThumbImg
            src={photos[0]}
            alt={post.content}
            className="w-full max-h-[540px] object-cover"
            fallbackLabel="Photo"
          />
        </button>
      );
    }

    if (photos.length === 2) {
      return (
        <div className="grid grid-cols-2 gap-0.5 bg-zinc-200 dark:bg-zinc-800 aspect-[4/3] overflow-hidden">
          {photos.map((src, i) => (
            <button
              key={`${post.id}_ph_${i}`}
              type="button"
              onClick={() => setPhotoLightbox({ post, photos, index: i })}
              className="relative w-full h-full overflow-hidden cursor-pointer"
              aria-label={`Open photo ${i + 1}`}
            >
              <SafeThumbImg src={src} alt={post.content} className="w-full h-full object-cover" fallbackLabel="Photo" />
            </button>
          ))}
        </div>
      );
    }

    if (photos.length === 3) {
      return (
        <div className="grid grid-cols-2 grid-rows-2 gap-0.5 bg-zinc-200 dark:bg-zinc-800 aspect-[4/3] overflow-hidden">
          <button
            type="button"
            onClick={() => setPhotoLightbox({ post, photos, index: 0 })}
            className="row-span-2 relative w-full h-full overflow-hidden cursor-pointer"
            aria-label="Open photo 1"
          >
            <SafeThumbImg src={photos[0]} alt={post.content} className="w-full h-full object-cover" fallbackLabel="Photo" />
          </button>
          {photos.slice(1, 3).map((src, i) => (
            <button
              key={`${post.id}_ph3_${i}`}
              type="button"
              onClick={() => setPhotoLightbox({ post, photos, index: i + 1 })}
              className="relative w-full h-full overflow-hidden cursor-pointer"
              aria-label={`Open photo ${i + 2}`}
            >
              <SafeThumbImg src={src} alt={post.content} className="w-full h-full object-cover" fallbackLabel="Photo" />
            </button>
          ))}
        </div>
      );
    }

    const extraCount = photos.length - 4;
    return (
      <div className="grid grid-cols-2 grid-rows-2 gap-0.5 bg-zinc-200 dark:bg-zinc-800 aspect-square max-h-[520px] overflow-hidden">
        {photos.slice(0, 4).map((src, i) => (
          <button
            key={`${post.id}_ph4_${i}`}
            type="button"
            onClick={() => setPhotoLightbox({ post, photos, index: i })}
            className="relative w-full h-full overflow-hidden cursor-pointer"
            aria-label={`Open photo ${i + 1}`}
          >
            <SafeThumbImg src={src} alt={post.content} className="w-full h-full object-cover" fallbackLabel="Photo" />
            {i === 3 && extraCount > 0 && (
              <div className="absolute inset-0 bg-black/55 flex items-center justify-center text-white text-2xl font-extrabold">
                +{extraCount}
              </div>
            )}
          </button>
        ))}
      </div>
    );
  };

  const renderFeedCard = (post: Post, idx: number) => {
    const serverReaction = post.userInteractions?.reaction || null;
    const reactionId = post.id in userReactions ? userReactions[post.id] : serverReaction;
    const reactionDef = FIRE_REACTIONS.find((r) => r.type === reactionId) || null;
    const reactionDelta = (reactionId ? 1 : 0) - (serverReaction ? 1 : 0);
    const displayLikesCount = Math.max(0, (post.stats?.likes || 0) + reactionDelta);
    const saved = Boolean(savedIds[post.id] ?? post.userInteractions?.isSaved);
    const isPlaying = playingId === post.id;
    const showPeopleStripAfter = tab === 'home' && idx === 1 && creatorsList.length >= 2;

    const cleanText = String(post.content || '').trim();
    const photos = post.mediaType === 'image' ? getFbPhotoList(post) : [];
    const isTextPost = post.mediaType === 'none' || (!post.mediaUrl && photos.length === 0);
    const isColoredGradientStatus = isTextPost && cleanText.length > 0 && cleanText.length <= 140;
    const isLongCaption = cleanText.length > 190;
    const isExpanded = Boolean(expandedTextIds[post.id]);
    const displayText =
      isLongCaption && !isExpanded ? `${cleanText.slice(0, 185).trimEnd()}...` : cleanText;

    return (
      <React.Fragment key={post.id}>
        <article className="ml-glass ml-perf-card rounded-2xl overflow-hidden transition-transform">
          {/* Authentic Facebook Card Header */}
          <div className="px-3.5 pt-3 pb-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenCreator({
                  id: post.author.id,
                  name: post.author.displayName,
                  username: post.author.username,
                  avatar: post.author.avatar,
                  source: 'facebook',
                })
              }
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
            >
              <SafeAvatarImg
                src={post.author.avatar}
                name={post.author.displayName}
                className="w-10 h-10 rounded-full ring-1 ring-black/5 dark:ring-white/10"
                fallbackBg="bg-[#1877F2] text-white"
              />
              <div className="min-w-0">
                <p className="text-[14px] font-bold truncate flex items-center gap-1 leading-tight">
                  <span className="truncate">{post.author.displayName}</span>
                  {post.author.isVerified && (
                    <span className="w-3.5 h-3.5 rounded-full bg-[#1877F2] text-white inline-flex items-center justify-center text-[9px] shrink-0">
                      ✓
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1 mt-0.5">
                  <span>{formatFbRelativeTime(post.createdAt)}</span>
                  <span>·</span>
                  <span>{post.mediaType === 'video' ? 'Watch' : 'Public'}</span>
                  <span>·</span>
                  <Globe className="w-3 h-3" />
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1">
              <SupportButton
                creatorId={post.author.id}
                source="facebook"
                displayName={post.author.displayName}
                username={post.author.username}
                avatar={post.author.avatar}
                size="xs"
              />
              <button
                type="button"
                onClick={() => {
                  const nextSaved = !saved;
                  setSavedIds((p) => ({ ...p, [post.id]: nextSaved }));
                  onToggleSave?.(post.id);
                  showToast(nextSaved ? 'Saved to MOTHERLAND Vault' : 'Removed from Saved');
                }}
                className="w-10 h-10 rounded-full ml-glass-icon flex items-center justify-center cursor-pointer"
                aria-label="Save post"
              >
                <VaultIcon className="w-4 h-4" active={saved} />
              </button>
            </div>
          </div>

          {/* Card Body: Colored Gradient Short Status | Long Expandable Text | Single/Collage Photo | Watch Video */}
          {isColoredGradientStatus ? (
            <div
              className={`${getStatusGradientClass(
                post.id
              )} min-h-[235px] px-6 py-10 flex flex-col items-center justify-center text-center text-white select-text`}
            >
              <p className="text-xl sm:text-2xl font-extrabold leading-snug drop-shadow-sm max-w-lg">
                <TranslatableText text={cleanText} showToggle={false} />
              </p>
            </div>
          ) : (
            <>
              {cleanText && (
                <div className="px-3.5 pb-2.5 text-[14px] sm:text-[15px] leading-relaxed">
                  <TranslatableText text={displayText} showToggle={false} />
                  {isLongCaption && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTextIds((prev) => ({ ...prev, [post.id]: !isExpanded }))
                      }
                      className="ml-1.5 font-bold text-[#65676B] dark:text-[#B0B3B8] hover:underline cursor-pointer"
                    >
                      {isExpanded ? 'See less' : 'See more'}
                    </button>
                  )}
                </div>
              )}

              {photos.length > 0 ? (
                renderPhotoCollage(post, photos)
              ) : post.mediaType === 'video' && (post.mediaUrl || post.thumbnailUrl) ? (
                <div className="relative aspect-video w-full bg-black overflow-hidden">
                  {isPlaying && post.mediaUrl ? (
                    <video
                      key={post.id}
                      src={unwrapDirectMediaUrl(post.mediaUrl) || post.mediaUrl}
                      poster={post.thumbnailUrl}
                      autoPlay
                      controls
                      playsInline
                      preload="auto"
                      onCanPlay={(e) => {
                        const v = e.currentTarget;
                        if (v.paused) {
                          v.play().catch((err) => {
                            if (err?.name === 'NotAllowedError') {
                              v.muted = true;
                              v.play().catch(() => {});
                            }
                          });
                        }
                      }}
                      onWaiting={(e) => {
                        yieldPrewarmForActivePlayback(2500);
                        handleVideoStallOrWait(e.currentTarget);
                      }}
                      onStalled={(e) => {
                        yieldPrewarmForActivePlayback(2500);
                        handleVideoStallOrWait(e.currentTarget);
                      }}
                      onPlaying={(e) => clearVideoStallRecovery(e.currentTarget)}
                      onPause={(e) => {
                        if (isVideoRecoveringStall(e.currentTarget)) return;
                        clearVideoStallRecovery(e.currentTarget);
                      }}
                      onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                      onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => post.mediaUrl && setPlayingId(post.id)}
                      className="relative w-full h-full block text-left cursor-pointer"
                      aria-label="Play Facebook video"
                    >
                      <SafeThumbImg
                        src={post.thumbnailUrl}
                        alt={post.content}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <span className="w-14 h-14 rounded-full ml-glass-icon-dark text-white flex items-center justify-center shadow-lg">
                          <Play className="w-6 h-6 fill-white ml-0.5" />
                        </span>
                      </div>
                      {post.videoDuration && (
                        <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-black/75 text-white text-[11px] font-bold tabular-nums">
                          {post.videoDuration}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              ) : null}
            </>
          )}

          {/* Authentic Facebook Reaction Summary Row */}
          <div className="px-3.5 py-2 flex items-center justify-between text-xs text-[#65676B] dark:text-[#B0B3B8] border-b border-zinc-100 dark:border-[#3A3B3C] tabular-nums">
            <span className="flex items-center gap-1.5">
              {reactionDef ? (
                <img src={reactionDef.assetUrl} alt={reactionDef.label} className="w-4 h-4 object-contain" />
              ) : (
                <span className="inline-flex items-center -space-x-1">
                  <span className="w-4 h-4 rounded-full bg-[#1877F2] text-white text-[9px] flex items-center justify-center ring-1 ring-white dark:ring-zinc-900">
                    👍
                  </span>
                  <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] flex items-center justify-center ring-1 ring-white dark:ring-zinc-900">
                    ❤️
                  </span>
                </span>
              )}
              <span>
                {formatCompactCount(displayLikesCount)}
                {reactionDef ? ` · ${reactionDef.label}` : ''}
              </span>
            </span>
            <button
              type="button"
              onClick={() => openPostComments(post)}
              className="hover:underline cursor-pointer"
            >
              {formatCompactCount(post.stats?.comments)} comments · {formatCompactCount(post.stats?.shares)} shares
            </button>
          </div>

          {/* Authentic Facebook Action Bar with MOTHERLAND Fire Reaction Picker */}
          <div className="relative px-2 py-1.5 grid grid-cols-3 gap-1.5 text-xs font-bold text-[#65676B] dark:text-[#B0B3B8]">
            {pickerPostId === post.id && (
              <div className="absolute -top-14 left-2 z-20 flex items-center gap-1 px-2.5 py-1.5 rounded-full ml-glass-elevated shadow-xl">
                {FIRE_REACTIONS.map((rx) => (
                  <button
                    key={rx.type}
                    type="button"
                    onClick={() => {
                      setUserReactions((prev) => ({ ...prev, [post.id]: rx.type }));
                      onReact?.(post.id, rx.type);
                      setPickerPostId(null);
                    }}
                    className="w-10 h-10 rounded-full hover:scale-125 transition-transform flex items-center justify-center cursor-pointer"
                    aria-label={rx.label}
                    title={rx.label}
                  >
                    <img src={rx.assetUrl} alt={rx.label} className="w-6 h-6 object-contain" />
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (reactionId) {
                  setUserReactions((prev) => ({ ...prev, [post.id]: null }));
                } else {
                  setUserReactions((prev) => ({ ...prev, [post.id]: 'like' }));
                }
                onReact?.(post.id, reactionId || 'like');
                setPickerPostId(null);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setPickerPostId((cur) => (cur === post.id ? null : post.id));
              }}
              className={`min-h-[44px] rounded-xl flex items-center justify-center gap-1.5 cursor-pointer ${
                reactionDef ? `ml-flame-box-active ${reactionDef.color}` : 'ml-flame-box'
              }`}
            >
              {reactionDef ? (
                <img src={reactionDef.assetUrl} alt={reactionDef.label} className="w-5 h-5 object-contain" />
              ) : (
                <FireLikeIcon size={20} active={false} />
              )}
              <span>{reactionDef ? reactionDef.label : 'Like'}</span>
              <span
                role="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  setPickerPostId((cur) => (cur === post.id ? null : post.id));
                }}
                className="ml-0.5 text-[10px] opacity-60 hover:opacity-100"
                title="Fire reactions"
              >
                ▾
              </span>
            </button>

            <button
              type="button"
              onClick={() => openPostComments(post)}
              className="min-h-[44px] rounded-xl ml-flame-box flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <TalkIcon className="w-5 h-5" />
              <span>Comment</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShare(post)}
              className="min-h-[44px] rounded-xl ml-flame-box flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <BoostIcon className="w-5 h-5" />
              <span>Share</span>
            </button>
          </div>
        </article>

        {/* Authentic Facebook "People You May Know / Suggested Pages" Carousel */}
        {showPeopleStripAfter && (
          <section className="ml-glass rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">People &amp; Pages you may know</h3>
              <button
                type="button"
                onClick={() => setTab('friends')}
                className="text-xs font-bold text-[#1877F2] hover:underline cursor-pointer"
              >
                See all
              </button>
            </div>
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1.5 touch-pan-xy">
              {creatorsList.slice(0, 10).map((c) => (
                <div
                  key={c.id}
                  className="w-40 shrink-0 rounded-2xl ml-glass ml-floating-tile overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCreator({
                        id: c.id,
                        name: c.displayName,
                        username: c.username,
                        avatar: c.avatar,
                        source: 'facebook',
                      })
                    }
                    className="h-32 w-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden cursor-pointer"
                  >
                    <SafeAvatarImg
                      src={c.avatar}
                      name={c.displayName}
                      className="w-full h-full rounded-none"
                      fallbackBg="bg-[#1877F2] text-white text-2xl"
                    />
                  </button>
                  <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreator({
                          id: c.id,
                          name: c.displayName,
                          username: c.username,
                          avatar: c.avatar,
                          source: 'facebook',
                        })
                      }
                      className="text-left text-xs font-bold truncate cursor-pointer hover:underline"
                    >
                      {c.displayName}
                    </button>
                    <div className="flex items-center gap-1.5">
                      <SupportButton
                        creatorId={c.id}
                        source="facebook"
                        displayName={c.displayName}
                        username={c.username}
                        avatar={c.avatar}
                        size="xs"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </React.Fragment>
    );
  };

  return (
    <div
      data-testid="facebook-app-view"
      className="min-h-screen ml-canvas-bg text-[#050505] dark:text-[#E4E6EB] flex flex-col"
    >
      {/* Authentic Facebook Header */}
      <header className="sticky top-0 z-40 bg-white/85 dark:bg-[#242526]/90 backdrop-blur-md border-b border-zinc-200/70 dark:border-[#3A3B3C] shadow-[0_2px_12px_rgba(15,23,42,0.06)]">
        <div className="max-w-3xl mx-auto px-3 sm:px-4 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PlatformQuickSwitcher
              activePlatform="facebook"
              onSelectPlatform={onSelectPlatform}
              onBackToSuperApp={onBackToSuperApp}
            />
            <span className="text-[22px] sm:text-2xl font-extrabold tracking-tight text-[#1877F2] select-none">
              facebook
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => (currentUser ? onOpenCreate('post') : onOpenAuth())}
              className="w-11 h-11 rounded-full ml-glass-icon flex items-center justify-center cursor-pointer"
              aria-label="Create Facebook Post"
            >
              <Plus className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              className="w-11 h-11 rounded-full ml-glass-icon flex items-center justify-center cursor-pointer"
              aria-label="Search Facebook"
            >
              {searchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => (currentUser ? onOpenMessages?.() : onOpenAuth())}
              className="w-11 h-11 rounded-full ml-glass-icon flex items-center justify-center cursor-pointer"
              aria-label="Messenger"
            >
              <WaveLogo size={18} />
            </button>
          </div>
        </div>

        {searchOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSubmittedSearch(searchQuery.trim());
            }}
            className="max-w-3xl mx-auto px-3 sm:px-4 pb-2.5 flex gap-2"
          >
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim() && submittedSearch) setSubmittedSearch('');
              }}
              placeholder="Search Facebook posts, photos, videos & pages..."
              className="flex-1 h-11 px-4 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm focus:outline-none focus:ring-2 focus:ring-[#1877F2]"
            />
            <button
              type="submit"
              className="h-11 px-4 rounded-full bg-[#1877F2] text-white text-xs font-bold cursor-pointer"
            >
              Search
            </button>
          </form>
        )}

        {/* Authentic 5-Tab FB Bar: Home · Watch · Friends · Saved · Menu */}
        <div className="max-w-3xl mx-auto grid grid-cols-5 border-t border-zinc-200/70 dark:border-[#3A3B3C]">
          {(
            [
              { id: 'home', label: 'Home', Icon: Home },
              { id: 'watch', label: 'Video', Icon: Tv },
              { id: 'friends', label: 'Friends', Icon: Users },
              { id: 'saved', label: 'Saved', Icon: Bookmark },
              { id: 'menu', label: 'Menu', Icon: Grid },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-label={label}
                className={`relative min-h-[46px] flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  active
                    ? 'text-[#1877F2]'
                    : 'text-[#65676B] dark:text-[#B0B3B8] hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="hidden sm:inline">{label}</span>
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-[3px] rounded-t bg-[#1877F2]" />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Column */}
      <main className="flex-1 max-w-2xl w-full mx-auto py-3 px-2.5 sm:px-3 space-y-3.5 pb-16">
        {tab === 'home' && (
          <>
            {/* Authentic Facebook Composer Card */}
            <div className="ml-glass rounded-2xl p-3 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <SafeAvatarImg
                  src={currentUser?.avatar}
                  name={currentUser?.displayName || 'F'}
                  className="w-10 h-10 rounded-full"
                  fallbackBg="bg-[#1877F2] text-white"
                />
                <button
                  type="button"
                  onClick={() => (currentUser ? onOpenCreate('post') : onOpenAuth())}
                  className="flex-1 h-11 px-4 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-left text-sm text-[#65676B] dark:text-[#B0B3B8] cursor-pointer hover:brightness-95"
                >
                  What&apos;s on your mind?
                </button>
              </div>
              <div className="pt-2 border-t border-zinc-200/60 dark:border-white/10 grid grid-cols-3 gap-1.5 text-xs font-bold text-[#65676B] dark:text-[#B0B3B8]">
                <button
                  type="button"
                  onClick={() => (currentUser ? onOpenCreate('short') : onOpenAuth())}
                  className="min-h-[44px] rounded-xl ml-glass-chip flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <VideoIcon className="w-4 h-4 text-rose-500" />
                  <span>Live video</span>
                </button>
                <button
                  type="button"
                  onClick={() => (currentUser ? onOpenCreate('post') : onOpenAuth())}
                  className="min-h-[44px] rounded-xl ml-glass-chip flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-500" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('watch')}
                  className="min-h-[44px] rounded-xl ml-glass-chip flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Film className="w-4 h-4 text-[#1877F2]" />
                  <span>Reels</span>
                </button>
              </div>
            </div>

            {/* Authentic Horizontal Facebook Stories Tray */}
            <div className="ml-glass rounded-2xl p-3 flex gap-2.5 overflow-x-auto no-scrollbar touch-pan-xy">
              <button
                type="button"
                onClick={() => (currentUser ? onOpenCreate('story') : onOpenAuth())}
                className="relative w-28 h-44 rounded-2xl overflow-hidden bg-[#F0F2F5] dark:bg-[#3A3B3C] shrink-0 flex flex-col ml-floating-tile cursor-pointer group"
              >
                <div className="h-[68%] w-full overflow-hidden bg-zinc-200 dark:bg-zinc-700">
                  <SafeAvatarImg
                    src={currentUser?.avatar}
                    name={currentUser?.displayName || 'You'}
                    className="w-full h-full rounded-none group-hover:scale-105 transition-transform duration-300"
                    fallbackBg="bg-[#1877F2] text-white text-2xl"
                  />
                </div>
                <div className="flex-1 bg-white dark:bg-[#242526] relative flex flex-col items-center justify-end pb-2 px-1">
                  <span className="w-8 h-8 rounded-full bg-[#1877F2] text-white border-4 border-white dark:border-[#242526] flex items-center justify-center -mt-6">
                    <Plus className="w-4 h-4 stroke-[3]" />
                  </span>
                  <span className="text-[11px] font-bold leading-tight mt-0.5">Create story</span>
                </div>
              </button>

              {storyItems.map((p, idx) => {
                const storyCover = p.thumbnailUrl || (p.mediaType === 'image' ? getFbPhotoList(p)[0] : '');
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setStoryPaused(false);
                      setStoryViewerIdx(idx);
                    }}
                    className="relative w-28 h-44 rounded-2xl overflow-hidden bg-zinc-900 shrink-0 text-left group ml-floating-tile cursor-pointer"
                  >
                    {storyCover ? (
                      <SafeThumbImg
                        src={storyCover}
                        alt={p.author.displayName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div
                        className={`w-full h-full ${getStatusGradientClass(
                          p.id
                        )} p-2.5 flex items-center justify-center text-white text-[10px] font-bold text-center`}
                      >
                        <span className="line-clamp-4">{p.content}</span>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/25" />
                    <div className="absolute top-2 left-2 p-0.5 rounded-full bg-[#1877F2]">
                      <SafeAvatarImg
                        src={p.author.avatar}
                        name={p.author.displayName}
                        className="w-7 h-7 rounded-full border-2 border-white"
                      />
                    </div>
                    <p className="absolute bottom-2 left-2 right-2 text-[11px] font-bold text-white line-clamp-2 leading-tight">
                      {p.author.displayName}
                    </p>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Matching People & Pages on Search */}
        {submittedSearch.trim().length > 0 &&
          matchingSearchCreators.length > 0 &&
          tab !== 'friends' &&
          tab !== 'saved' &&
          tab !== 'menu' && (
            <section className="ml-glass rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#1877F2]">
                  People &amp; Pages ({matchingSearchCreators.length})
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {matchingSearchCreators.map((c) => (
                  <div
                    key={`${c.source}:${c.id}:${c.username}`}
                    className="rounded-xl p-2.5 ml-glass-chip flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreator({
                          id: c.id,
                          name: c.displayName,
                          username: c.username,
                          avatar: c.avatar,
                          source: c.source || 'facebook',
                        })
                      }
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <SafeAvatarImg
                        src={c.avatar}
                        name={c.displayName}
                        className="w-10 h-10 rounded-full"
                        fallbackBg="bg-[#1877F2] text-white"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{c.displayName}</p>
                        <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] truncate">
                          @{c.username || 'fb_page'}
                        </p>
                      </div>
                    </button>
                    <SupportButton
                      creatorId={c.id}
                      source={c.source || 'facebook'}
                      displayName={c.displayName}
                      username={c.username}
                      avatar={c.avatar}
                      size="xs"
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

        {/* Watch Tab Category Bar */}
        {tab === 'watch' && (
          <div className="ml-glass rounded-2xl p-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {WATCH_FILTER_LABELS.map((item) => {
              const active = watchCategory === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectWatchCategory(item.id, item.query)}
                  className={`h-10 px-3.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#1877F2]/15 text-[#1877F2] ring-1 ring-[#1877F2]/40'
                      : 'ml-glass-chip hover:brightness-95'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Friends & Menu Tabs vs Feed */}
        {tab === 'friends' ? (
          <div className="space-y-3 px-2 sm:px-0">
            {friends.length > 0 && (
              <div className="ml-glass rounded-2xl p-3.5 space-y-2.5">
                <h2 className="text-sm font-extrabold">Your Friends ({friends.length})</h2>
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
                          className="w-11 h-11 rounded-full"
                          fallbackBg="bg-[#1877F2] text-white"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold truncate">{fr.displayName}</p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                            @{fr.username}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenMessages?.()}
                        className="h-10 px-3 rounded-lg bg-[#1877F2] text-white text-xs font-bold cursor-pointer"
                      >
                        Message
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="ml-glass rounded-2xl p-3.5 space-y-2.5">
              <h2 className="text-sm font-extrabold">Creators &amp; Pages</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {creatorsList.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl p-3 ml-glass-chip flex items-center justify-between gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreator({
                          id: c.id,
                          name: c.displayName,
                          username: c.username,
                          avatar: c.avatar,
                          source: 'facebook',
                        })
                      }
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <SafeAvatarImg
                        src={c.avatar}
                        name={c.displayName}
                        className="w-11 h-11 rounded-full"
                        fallbackBg="bg-[#1877F2] text-white"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{c.displayName}</p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                          @{c.username || 'fb_page'}
                        </p>
                      </div>
                    </button>
                    <SupportButton
                      creatorId={c.id}
                      source="facebook"
                      displayName={c.displayName}
                      username={c.username}
                      avatar={c.avatar}
                      size="xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : tab === 'menu' ? (
          <div className="px-2 sm:px-0 space-y-3">
            <div className="ml-glass rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <SafeAvatarImg
                  src={currentUser?.avatar}
                  name={currentUser?.displayName || 'FB'}
                  className="w-12 h-12 rounded-full"
                  fallbackBg="bg-[#1877F2] text-white"
                />
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">
                    {currentUser?.displayName || 'Facebook Guest'}
                  </p>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    {Object.values(savedIds).filter(Boolean).length} Saved Posts
                  </p>
                </div>
              </div>
              {!currentUser && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="h-10 px-4 rounded-lg bg-[#1877F2] text-white text-xs font-bold cursor-pointer"
                >
                  Log In
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTab('watch')}
                className="p-4 rounded-2xl ml-glass ml-floating-tile text-left space-y-1.5 hover:brightness-95 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center">
                  <Tv className="w-5 h-5 text-[#1877F2]" />
                </span>
                <p className="text-sm font-bold">Video on Watch</p>
              </button>
              <button
                type="button"
                onClick={() => setTab('friends')}
                className="p-4 rounded-2xl ml-glass ml-floating-tile text-left space-y-1.5 hover:brightness-95 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center">
                  <Users className="w-5 h-5 text-emerald-500" />
                </span>
                <p className="text-sm font-bold">Friends &amp; Pages</p>
              </button>
              <button
                type="button"
                onClick={() => setTab('saved')}
                className="p-4 rounded-2xl ml-glass ml-floating-tile text-left space-y-1.5 hover:brightness-95 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center">
                  <Bookmark className="w-5 h-5 text-purple-500" />
                </span>
                <p className="text-sm font-bold">Saved Items</p>
              </button>
              <button
                type="button"
                onClick={() => (currentUser ? onOpenMessages?.() : onOpenAuth())}
                className="p-4 rounded-2xl ml-glass ml-floating-tile text-left space-y-1.5 hover:brightness-95 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center">
                  <Send className="w-5 h-5 text-[#1877F2]" />
                </span>
                <p className="text-sm font-bold">Messages</p>
              </button>
            </div>

            <button
              type="button"
              onClick={onBackToSuperApp}
              className="w-full h-11 rounded-xl ml-glass-chip font-bold text-sm cursor-pointer"
            >
              Return to MOTHERLAND Super-App
            </button>
          </div>
        ) : loading && visiblePosts.length === 0 ? (
          <div className="space-y-3">
            {[1, 2, 3].map((sk) => (
              <div
                key={sk}
                className="ml-glass rounded-2xl p-4 space-y-3 animate-pulse"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-zinc-200 dark:bg-zinc-700" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-3 w-32 rounded bg-zinc-200 dark:bg-zinc-700" />
                    <div className="h-2.5 w-20 rounded bg-zinc-200 dark:bg-zinc-700" />
                  </div>
                </div>
                <div className="aspect-video w-full rounded-lg bg-zinc-200 dark:bg-zinc-700" />
              </div>
            ))}
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="ml-glass rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm font-bold">
              {tab === 'saved'
                ? 'No saved Facebook posts yet'
                : tab === 'watch'
                  ? 'No Facebook Watch videos matched right now'
                  : 'No Facebook posts matched right now'}
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmittedSearch('');
                setSearchQuery('');
                setTab('home');
                void fetchFacebook(1, false);
              }}
              className="h-10 px-4 rounded-lg bg-[#1877F2] text-white text-xs font-bold cursor-pointer"
            >
              Browse Facebook Feed
            </button>
          </div>
        ) : (
          <div className="space-y-3">{visiblePosts.map((post, idx) => renderFeedCard(post, idx))}</div>
        )}

        {(tab === 'home' || tab === 'watch') && (
          <div ref={sentinelRef} className="h-6" aria-hidden="true" />
        )}
      </main>

      {/* Authentic Full-Screen Facebook Photo Collage Lightbox Modal */}
      {photoLightbox && (
        <div
          className="fixed inset-0 z-[75] bg-black/95 text-white flex flex-col"
          onClick={() => setPhotoLightbox(null)}
        >
          <div
            className="px-3 sm:px-5 py-3 flex items-center justify-between border-b border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                const p = photoLightbox.post;
                setPhotoLightbox(null);
                onOpenCreator({
                  id: p.author.id,
                  name: p.author.displayName,
                  username: p.author.username,
                  avatar: p.author.avatar,
                  source: 'facebook',
                });
              }}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            >
              <SafeAvatarImg
                src={photoLightbox.post.author.avatar}
                name={photoLightbox.post.author.displayName}
                className="w-9 h-9 rounded-full"
              />
              <div className="text-left min-w-0">
                <p className="text-xs font-bold truncate">{photoLightbox.post.author.displayName}</p>
                {photoLightbox.photos.length > 1 && (
                  <p className="text-[11px] text-white/60 tabular-nums">
                    Photo {photoLightbox.index + 1} of {photoLightbox.photos.length}
                  </p>
                )}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setPhotoLightbox(null)}
              className="w-11 h-11 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
              aria-label="Close photo lightbox"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="flex-1 relative flex items-center justify-center p-2 sm:p-6 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <SafeThumbImg
              src={photoLightbox.photos[photoLightbox.index]}
              alt={photoLightbox.post.content}
              className="max-w-full max-h-full object-contain rounded-lg"
              fallbackLabel="Photo"
            />
            {photoLightbox.photos.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={photoLightbox.index === 0}
                  onClick={() =>
                    setPhotoLightbox((cur) =>
                      cur ? { ...cur, index: Math.max(0, cur.index - 1) } : null
                    )
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full ml-glass-icon-dark flex items-center justify-center disabled:opacity-30 cursor-pointer"
                  aria-label="Previous photo"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={photoLightbox.index >= photoLightbox.photos.length - 1}
                  onClick={() =>
                    setPhotoLightbox((cur) =>
                      cur
                        ? { ...cur, index: Math.min(cur.photos.length - 1, cur.index + 1) }
                        : null
                    )
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full ml-glass-icon-dark flex items-center justify-center disabled:opacity-30 cursor-pointer"
                  aria-label="Next photo"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          <div
            className="px-4 py-3 border-t border-white/10 bg-black/80 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            {photoLightbox.post.content && (
              <p className="text-xs sm:text-sm text-white/90 line-clamp-2">
                {photoLightbox.post.content}
              </p>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  const p = photoLightbox.post;
                  setUserReactions((prev) => ({
                    ...prev,
                    [p.id]: prev[p.id] ? null : 'like',
                  }));
                  onReact?.(p.id, 'like');
                }}
                className="min-h-[44px] rounded-xl ml-glass-icon-dark flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
              >
                <FireLikeIcon size={18} active={Boolean(userReactions[photoLightbox.post.id])} />
                <span>Like</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const p = photoLightbox.post;
                  setPhotoLightbox(null);
                  openPostComments(p);
                }}
                className="min-h-[44px] rounded-xl ml-glass-icon-dark flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
              >
                <TalkIcon className="w-4 h-4" />
                <span>Comment</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShare(photoLightbox.post)}
                className="min-h-[44px] rounded-xl ml-glass-icon-dark flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer"
              >
                <BoostIcon className="w-4 h-4" />
                <span>Share</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Authentic Full-Screen Facebook Story Lightbox Viewer */}
      {storyViewerIdx !== null && storyItems[storyViewerIdx] && (
        <div
          className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center p-0 sm:p-4"
          onClick={() => setStoryViewerIdx(null)}
        >
          <div
            className="relative w-full h-full sm:max-w-md sm:h-[88dvh] sm:rounded-2xl overflow-hidden bg-zinc-950 text-white flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Segmented Story Progress Bars */}
            <div className="absolute top-2.5 inset-x-3 z-20 flex gap-1">
              {storyItems.map((st, idx) => (
                <div key={st.id} className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden">
                  <div
                    className={`h-full bg-white ${
                      idx < storyViewerIdx
                        ? 'w-full'
                        : idx === storyViewerIdx
                          ? 'w-full transition-all duration-[5500ms]'
                          : 'w-0'
                    }`}
                  />
                </div>
              ))}
            </div>

            {/* Top Story Header */}
            <div className="absolute top-6 inset-x-3 z-20 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const st = storyItems[storyViewerIdx];
                  setStoryViewerIdx(null);
                  onOpenCreator({
                    id: st.author.id,
                    name: st.author.displayName,
                    username: st.author.username,
                    avatar: st.author.avatar,
                    source: 'facebook',
                  });
                }}
                className="flex items-center gap-2 min-w-0 cursor-pointer"
              >
                <SafeAvatarImg
                  src={storyItems[storyViewerIdx].author.avatar}
                  name={storyItems[storyViewerIdx].author.displayName}
                  className="w-9 h-9 rounded-full border border-white"
                />
                <span className="text-xs font-bold truncate drop-shadow">
                  {storyItems[storyViewerIdx].author.displayName}
                </span>
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStoryPaused((p) => !p)}
                  className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                  aria-label={storyPaused ? 'Resume story' : 'Pause story'}
                >
                  {storyPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => setStoryViewerIdx(null)}
                  className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                  aria-label="Close story"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Story Video, Photo, or Text Card */}
            <div className="flex-1 relative bg-black flex items-center justify-center">
              {storyItems[storyViewerIdx].mediaType === 'video' && storyItems[storyViewerIdx].mediaUrl ? (
                <video
                  key={storyItems[storyViewerIdx].id}
                  src={unwrapDirectMediaUrl(storyItems[storyViewerIdx].mediaUrl) || storyItems[storyViewerIdx].mediaUrl}
                  poster={storyItems[storyViewerIdx].thumbnailUrl}
                  autoPlay={!storyPaused}
                  playsInline
                  loop
                  onWaiting={(e) => handleVideoStallOrWait(e.currentTarget, { isExpectedPlaying: () => !storyPaused })}
                  onStalled={(e) => handleVideoStallOrWait(e.currentTarget, { isExpectedPlaying: () => !storyPaused })}
                  onPlaying={(e) => clearVideoStallRecovery(e.currentTarget)}
                  onPause={(e) => {
                    if (isVideoRecoveringStall(e.currentTarget)) return;
                    clearVideoStallRecovery(e.currentTarget);
                  }}
                  onEnded={(e) => clearVideoStallRecovery(e.currentTarget)}
                  onTimeUpdate={(e) => clearVideoStallRecovery(e.currentTarget)}
                  className="w-full h-full object-cover"
                />
              ) : storyItems[storyViewerIdx].mediaType === 'image' ? (
                <SafeThumbImg
                  src={getFbPhotoList(storyItems[storyViewerIdx])[0] || storyItems[storyViewerIdx].thumbnailUrl}
                  alt={storyItems[storyViewerIdx].content}
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <div
                  className={`w-full h-full ${getStatusGradientClass(
                    storyItems[storyViewerIdx].id
                  )} p-8 flex items-center justify-center text-center`}
                >
                  <p className="text-xl font-extrabold text-white leading-relaxed">
                    {storyItems[storyViewerIdx].content}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => setStoryViewerIdx((i) => (i !== null && i > 0 ? i - 1 : 0))}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Previous story"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setStoryViewerIdx((i) =>
                    i !== null && i < storyItems.length - 1 ? i + 1 : null
                  )
                }
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Next story"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* Story Footer Actions */}
            <div className="p-3 bg-gradient-to-t from-black via-black/80 to-transparent flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const st = storyItems[storyViewerIdx];
                  setStoryViewerIdx(null);
                  if (st.mediaType === 'video') setPlayingId(st.id);
                  else if (st.mediaType === 'image') {
                    const ph = getFbPhotoList(st);
                    if (ph.length > 0) setPhotoLightbox({ post: st, photos: ph, index: 0 });
                  }
                }}
                className="flex-1 h-10 px-4 rounded-full ml-glass-icon-dark text-xs font-bold text-left truncate cursor-pointer"
              >
                {storyItems[storyViewerIdx].mediaType === 'video' ? 'Watch full video: ' : 'View post: '}
                {storyItems[storyViewerIdx].content || storyItems[storyViewerIdx].author.displayName}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = storyItems[storyViewerIdx].id;
                  const next = !storyLiked[id];
                  setStoryLiked((p) => ({ ...p, [id]: next }));
                  onReact?.(id, 'like');
                }}
                className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Like story"
              >
                <FireLikeIcon
                  size={20}
                  active={Boolean(storyLiked[storyItems[storyViewerIdx].id])}
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  const st = storyItems[storyViewerIdx];
                  setStoryViewerIdx(null);
                  openPostComments(st);
                }}
                className="w-10 h-10 rounded-full ml-glass-icon-dark flex items-center justify-center cursor-pointer"
                aria-label="Comment on story"
              >
                <TalkIcon className="w-5 h-5 text-white" />
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
};
