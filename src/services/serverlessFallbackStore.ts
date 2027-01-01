/**
 * MOTHERLAND Domain-Isolated Serverless Fallback Store
 *
 * Each domain persists in its own independent storage key so domains never overwrite
 * or interfere with one another, and features keep running cleanly whenever the
 * Express backend server is offline or out of monthly quota.
 */

import type {
  DraftPost,
  GameCatalogEntry,
  Post,
  PostComment,
  ReactionType,
  SavedVideoItem,
  Story,
  UserProfile,
  WatchHistoryRecord,
  CallRecord,
} from '../types';
import type {
  CoinTransaction,
  ExploreProfileSettings,
  GameCenterCatalogItem,
  GameRoomFullState,
  GameRoomSummary,
  GameTaskItem,
  RankingEntry,
  RecentlyPlayedEntry,
  VoiceRoomFullState,
  VoiceRoomSummary,
} from '../types/gameCenter';

export const DOMAIN_STORAGE_KEYS = {
  watchHistory: 'ml_domain_watch_history_v1',
  savedItems: 'ml_domain_saved_items_v1',
  drafts: 'ml_domain_drafts_v1',
  liveTvSocial: 'ml_domain_live_tv_social_v1',
  gameCenter: 'ml_domain_game_center_v1',
  localPosts: 'ml_domain_local_posts_v1',
  localStories: 'ml_domain_local_stories_v1',
  movieInteractions: 'ml_domain_movie_interactions_v1',
  localCalls: 'ml_domain_local_calls_v1',
  localRooms: 'ml_domain_local_rooms_v1',
  exploreProfile: 'ml_domain_explore_profile_v1',
} as const;

const memoryStorageFallback = new Map<string, string>();

function readDomainJson<T>(key: string, fallback: T): T {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(key)
        : memoryStorageFallback.get(key) ?? null;
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeDomainJson(key: string, value: unknown): void {
  try {
    const serialized = JSON.stringify(value);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, serialized);
    } else {
      memoryStorageFallback.set(key, serialized);
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function isBackendUnavailableStatus(status: number): boolean {
  return status >= 500 || status === 429 || status === 402 || status === 0;
}

export function isBackendUnavailableError(err: any): boolean {
  if (!err) return false;
  if (typeof err.status === 'number' && isBackendUnavailableStatus(err.status)) return true;
  if (err instanceof TypeError) return true;
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('server returned 5') ||
    msg.includes('status 50') ||
    msg.includes('request failed (5')
  );
}

// ============================================================================
// 1. WATCH HISTORY & PROGRESS DOMAIN (ml_domain_watch_history_v1)
// ============================================================================

const WATCH_SUPPRESSION_DAYS = 7;

export function recordLocalWatchProgress(payload: {
  videoId: string;
  youtubeId?: string;
  videoType: 'long' | 'short';
  source?: string;
  title: string;
  thumbnailUrl?: string;
  channelTitle?: string;
  duration?: string;
  watchSeconds: number;
  durationSeconds?: number;
  completed?: boolean;
}): WatchHistoryRecord {
  const list = readDomainJson<WatchHistoryRecord[]>(DOMAIN_STORAGE_KEYS.watchHistory, []);
  const nowIso = new Date().toISOString();
  const idx = list.findIndex(
    (item) =>
      item.videoId === payload.videoId ||
      (payload.youtubeId && item.youtubeId === payload.youtubeId)
  );
  const existing = idx >= 0 ? list[idx] : null;
  const durationSec = Math.max(1, Number(payload.durationSeconds || existing?.durationSeconds || 30));
  const watchSec = Math.max(Number(payload.watchSeconds || 0), existing?.watchSeconds || 0);
  const completed = Boolean(payload.completed || existing?.completed || watchSec / durationSec >= 0.85);
  const meaningfulView = Boolean(
    existing?.meaningfulView ||
      (payload.videoType === 'short' ? watchSec >= 4 : watchSec >= 8 || watchSec / durationSec >= 0.25)
  );

  const record: WatchHistoryRecord = {
    userId: existing?.userId || 'local',
    videoId: payload.videoId,
    youtubeId: payload.youtubeId || existing?.youtubeId,
    videoType: payload.videoType,
    source: (payload.source as WatchHistoryRecord['source']) || existing?.source || 'youtube',
    title: payload.title || existing?.title || 'Untitled Video',
    thumbnailUrl: payload.thumbnailUrl || existing?.thumbnailUrl || '',
    channelTitle: payload.channelTitle || existing?.channelTitle || 'Creator',
    duration: payload.duration || existing?.duration,
    watchSeconds: watchSec,
    durationSeconds: durationSec,
    completed,
    meaningfulView,
    firstViewedAt: existing?.firstViewedAt || nowIso,
    lastViewedAt: nowIso,
  };

  const filtered = list.filter(
    (item) =>
      item.videoId !== payload.videoId &&
      !(payload.youtubeId && item.youtubeId === payload.youtubeId)
  );
  filtered.unshift(record);
  writeDomainJson(DOMAIN_STORAGE_KEYS.watchHistory, filtered.slice(0, 200));
  return record;
}

export function getLocalWatchHistory(): { history: WatchHistoryRecord[]; suppressionDays: number } {
  const history = readDomainJson<WatchHistoryRecord[]>(DOMAIN_STORAGE_KEYS.watchHistory, []);
  return {
    history: [...history].sort(
      (a, b) => new Date(b.lastViewedAt).getTime() - new Date(a.lastViewedAt).getTime()
    ),
    suppressionDays: WATCH_SUPPRESSION_DAYS,
  };
}

export function deleteLocalWatchHistoryItem(videoId: string): boolean {
  const list = readDomainJson<WatchHistoryRecord[]>(DOMAIN_STORAGE_KEYS.watchHistory, []);
  const next = list.filter((item) => item.videoId !== videoId && item.youtubeId !== videoId);
  const removed = next.length !== list.length;
  if (removed) {
    writeDomainJson(DOMAIN_STORAGE_KEYS.watchHistory, next);
  }
  return removed;
}

// ============================================================================
// 2. SAVED VIDEOS & POSTS DOMAIN (ml_domain_saved_items_v1)
// ============================================================================

interface LocalSavedStoreState {
  videos: SavedVideoItem[];
  posts: Post[];
}

function readSavedState(): LocalSavedStoreState {
  return readDomainJson<LocalSavedStoreState>(DOMAIN_STORAGE_KEYS.savedItems, {
    videos: [],
    posts: [],
  });
}

export function toggleLocalSaveVideo(payload: {
  videoId: string;
  videoType: 'long' | 'short';
  source?: string;
  youtubeId?: string;
  title: string;
  thumbnailUrl?: string;
  channelTitle?: string;
  channelAvatar?: string;
  duration?: string;
  videoUrl?: string;
}): { isSaved: boolean; savedVideos: SavedVideoItem[] } {
  const state = readSavedState();
  const existsIdx = state.videos.findIndex(
    (v) =>
      v.videoId === payload.videoId ||
      (payload.youtubeId && v.youtubeId === payload.youtubeId)
  );
  let isSaved = false;
  if (existsIdx >= 0) {
    state.videos.splice(existsIdx, 1);
    isSaved = false;
  } else {
    state.videos.unshift({
      id: `saved_${payload.videoId}`,
      userId: 'local',
      videoId: payload.videoId,
      videoType: payload.videoType,
      source: (payload.source as SavedVideoItem['source']) || 'youtube',
      youtubeId: payload.youtubeId,
      title: payload.title,
      thumbnailUrl: payload.thumbnailUrl || '',
      channelTitle: payload.channelTitle || 'Creator',
      channelAvatar: payload.channelAvatar,
      duration: payload.duration,
      videoUrl: payload.videoUrl,
      savedAt: new Date().toISOString(),
    });
    isSaved = true;
  }
  state.videos = state.videos.slice(0, 200);
  writeDomainJson(DOMAIN_STORAGE_KEYS.savedItems, state);
  return { isSaved, savedVideos: state.videos };
}

export function toggleLocalSavePost(postId: string, snapshot?: Post): { isSaved: boolean } {
  const state = readSavedState();
  const idx = state.posts.findIndex((p) => p.id === postId);
  let isSaved = false;
  if (idx >= 0) {
    state.posts.splice(idx, 1);
    isSaved = false;
  } else {
    const fallbackPost: Post = snapshot || {
      id: postId,
      source: 'motherland',
      author: {
        id: 'local',
        username: 'saved',
        displayName: 'Saved Post',
        avatar: '',
      },
      content: 'Saved post',
      hashtags: [],
      audience: 'public',
      createdAt: new Date().toISOString(),
      stats: { likes: 0, comments: 0, shares: 0 },
      userInteractions: { isSaved: true },
    };
    state.posts.unshift({
      ...fallbackPost,
      userInteractions: { ...fallbackPost.userInteractions, isSaved: true },
    });
    isSaved = true;
  }
  state.posts = state.posts.slice(0, 120);
  writeDomainJson(DOMAIN_STORAGE_KEYS.savedItems, state);
  return { isSaved };
}

export function getLocalSavedCollection(): { posts: Post[]; videos: SavedVideoItem[] } {
  const state = readSavedState();
  return {
    posts: state.posts || [],
    videos: state.videos || [],
  };
}

// ============================================================================
// 3. DRAFTS DOMAIN (ml_domain_drafts_v1)
// ============================================================================

export function getLocalDrafts(): { drafts: DraftPost[] } {
  const drafts = readDomainJson<DraftPost[]>(DOMAIN_STORAGE_KEYS.drafts, []);
  return { drafts };
}

export function saveLocalDraft(draft: {
  id?: string;
  mode: 'post' | 'story' | 'short';
  content: string;
  shortTitle?: string;
  mediaType?: 'image' | 'video' | 'none';
  mediaUrl?: string;
  images?: string[];
  hashtags?: string[];
  audience?: 'public' | 'friends' | 'only_me';
}): { draft: DraftPost } {
  const drafts = readDomainJson<DraftPost[]>(DOMAIN_STORAGE_KEYS.drafts, []);
  const nowIso = new Date().toISOString();
  const id = draft.id || `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const existing = drafts.find((d) => d.id === id);
  const saved: DraftPost = {
    id,
    userId: existing?.userId || 'local',
    mode: draft.mode,
    content: draft.content,
    shortTitle: draft.shortTitle,
    mediaType: draft.mediaType,
    mediaUrl: draft.mediaUrl,
    images: draft.images,
    hashtags: draft.hashtags,
    audience: draft.audience,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };
  const next = [saved, ...drafts.filter((d) => d.id !== id)].slice(0, 60);
  writeDomainJson(DOMAIN_STORAGE_KEYS.drafts, next);
  return { draft: saved };
}

export function deleteLocalDraft(id: string): { success: boolean } {
  const drafts = readDomainJson<DraftPost[]>(DOMAIN_STORAGE_KEYS.drafts, []);
  const next = drafts.filter((d) => d.id !== id);
  writeDomainJson(DOMAIN_STORAGE_KEYS.drafts, next);
  return { success: true };
}

// ============================================================================
// 4. LIVE TV SOCIAL & PREFERENCES DOMAIN (ml_domain_live_tv_social_v1)
// ============================================================================

export interface LocalLiveComment {
  id: string;
  channelId: string;
  userId: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAt: string;
}

interface LocalLiveSocialState {
  likedIds: Record<string, boolean>;
  likeCounts: Record<string, number>;
  commentsByChannel: Record<string, LocalLiveComment[]>;
  favorites: string[];
  recent: string[];
}

function readLiveSocialState(): LocalLiveSocialState {
  return readDomainJson<LocalLiveSocialState>(DOMAIN_STORAGE_KEYS.liveTvSocial, {
    likedIds: {},
    likeCounts: {},
    commentsByChannel: {},
    favorites: [],
    recent: [],
  });
}

export function getLocalLiveChannelSocial(channelId: string) {
  const st = readLiveSocialState();
  return {
    likesCount: Number(st.likeCounts[channelId] || 0),
    isLiked: Boolean(st.likedIds[channelId]),
    comments: st.commentsByChannel[channelId] || [],
  };
}

export function toggleLocalLiveLike(channelId: string): { likesCount: number; isLiked: boolean } {
  const st = readLiveSocialState();
  const nextLiked = !st.likedIds[channelId];
  const prevCount = Number(st.likeCounts[channelId] || 0);
  const nextCount = nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1);
  st.likedIds[channelId] = nextLiked;
  st.likeCounts[channelId] = nextCount;
  writeDomainJson(DOMAIN_STORAGE_KEYS.liveTvSocial, st);
  return { likesCount: nextCount, isLiked: nextLiked };
}

export function addLocalLiveComment(
  channelId: string,
  text: string,
  author?: { id?: string; displayName?: string; avatar?: string } | null
): { comment: LocalLiveComment; comments: LocalLiveComment[] } {
  const st = readLiveSocialState();
  const comment: LocalLiveComment = {
    id: `live_c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    channelId,
    userId: author?.id || 'guest',
    authorName: author?.displayName || 'Viewer',
    authorAvatar: author?.avatar || '',
    text: text.trim(),
    createdAt: new Date().toISOString(),
  };
  const existing = st.commentsByChannel[channelId] || [];
  const next = [comment, ...existing].slice(0, 100);
  st.commentsByChannel[channelId] = next;
  writeDomainJson(DOMAIN_STORAGE_KEYS.liveTvSocial, st);
  return { comment, comments: next };
}

export function getLocalLivePrefs(): { favorites: string[]; recent: string[] } {
  const st = readLiveSocialState();
  return {
    favorites: st.favorites || [],
    recent: st.recent || [],
  };
}

export function toggleLocalLiveFavorite(channelId: string): { favorites: string[]; isFavorite: boolean } {
  const st = readLiveSocialState();
  const exists = st.favorites.includes(channelId);
  st.favorites = exists
    ? st.favorites.filter((id) => id !== channelId)
    : [channelId, ...st.favorites].slice(0, 80);
  writeDomainJson(DOMAIN_STORAGE_KEYS.liveTvSocial, st);
  return { favorites: st.favorites, isFavorite: !exists };
}

export function recordLocalLiveRecent(channelId: string): { recent: string[] } {
  const st = readLiveSocialState();
  st.recent = [channelId, ...st.recent.filter((id) => id !== channelId)].slice(0, 30);
  writeDomainJson(DOMAIN_STORAGE_KEYS.liveTvSocial, st);
  return { recent: st.recent };
}

// ============================================================================
// 5. GAME CENTER DOMAIN (ml_domain_game_center_v1)
// ============================================================================

interface LocalGameCenterState {
  walletBalance: number;
  transactions: CoinTransaction[];
  recentlyPlayed: RecentlyPlayedEntry[];
  claimedTaskIds: string[];
  matchesPlayed: number;
  matchesWon: number;
  lastCheckInDate?: string;
}

function getDefaultTasks(state: LocalGameCenterState): GameTaskItem[] {
  const todayKey = new Date().toISOString().slice(0, 10);
  const dailyDone = state.lastCheckInDate === todayKey || state.claimedTaskIds.includes(`daily_${todayKey}`);
  const playedDone = state.recentlyPlayed.length >= 1;
  const explorerDone = state.recentlyPlayed.length >= 3;

  const isClaimed = (id: string) => state.claimedTaskIds.includes(id);
  return [
    {
      id: `daily_${todayKey}`,
      title: 'Daily Check-In Bonus',
      description: 'Open MOTHERLAND Game Center today',
      rewardCoins: 100,
      type: 'daily',
      progress: 1,
      target: 1,
      completed: true,
      claimed: dailyDone && isClaimed(`daily_${todayKey}`),
      canClaim: !isClaimed(`daily_${todayKey}`),
    },
    {
      id: 'first_3d_session',
      title: '3D World Explorer',
      description: 'Play any 3D world or custom creator game',
      rewardCoins: 250,
      type: 'achievement',
      progress: Math.min(1, state.recentlyPlayed.length),
      target: 1,
      completed: playedDone,
      claimed: isClaimed('first_3d_session'),
      canClaim: playedDone && !isClaimed('first_3d_session'),
    },
    {
      id: 'three_worlds_run',
      title: 'Arcade Marathon',
      description: 'Launch 3 game sessions in solo or 3D mode',
      rewardCoins: 500,
      type: 'weekly',
      progress: Math.min(3, state.recentlyPlayed.length),
      target: 3,
      completed: explorerDone,
      claimed: isClaimed('three_worlds_run'),
      canClaim: explorerDone && !isClaimed('three_worlds_run'),
    },
  ];
}

function readGameCenterState(): LocalGameCenterState {
  return readDomainJson<LocalGameCenterState>(DOMAIN_STORAGE_KEYS.gameCenter, {
    walletBalance: 500,
    transactions: [
      {
        id: 'welcome_bonus',
        userId: 'local',
        amount: 500,
        type: 'daily_checkin',
        description: 'Welcome Starter Coins',
        createdAt: new Date().toISOString(),
      },
    ],
    recentlyPlayed: [],
    claimedTaskIds: [],
    matchesPlayed: 0,
    matchesWon: 0,
  });
}

export function getLocalGameCenterOverview(catalog: GameCenterCatalogItem[] = []): {
  catalog: GameCenterCatalogItem[];
  walletBalance: number;
  transactions: CoinTransaction[];
  recentlyPlayed: RecentlyPlayedEntry[];
  tasks: GameTaskItem[];
  matchesPlayed: number;
  matchesWon: number;
  activeVoiceRoomCount: number;
  activeGameRoomCount: number;
} {
  const st = readGameCenterState();
  return {
    catalog,
    walletBalance: st.walletBalance,
    transactions: st.transactions,
    recentlyPlayed: st.recentlyPlayed,
    tasks: getDefaultTasks(st),
    matchesPlayed: st.matchesPlayed,
    matchesWon: st.matchesWon,
    activeVoiceRoomCount: 0,
    activeGameRoomCount: 0,
  };
}

export function claimLocalGameCenterTask(taskId: string) {
  const st = readGameCenterState();
  const tasks = getDefaultTasks(st);
  const target = tasks.find((t) => t.id === taskId);
  if (!target || !target.canClaim) {
    return {
      ok: false,
      error: 'Task already claimed or incomplete',
      balance: st.walletBalance,
      awarded: 0,
      tasks,
    };
  }
  st.claimedTaskIds.push(taskId);
  st.walletBalance += target.rewardCoins;
  st.transactions.unshift({
    id: `tx_${Date.now()}`,
    userId: 'local',
    amount: target.rewardCoins,
    type: 'task_reward',
    description: target.title,
    referenceId: taskId,
    createdAt: new Date().toISOString(),
  });
  st.transactions = st.transactions.slice(0, 60);
  writeDomainJson(DOMAIN_STORAGE_KEYS.gameCenter, st);
  return {
    ok: true,
    balance: st.walletBalance,
    awarded: target.rewardCoins,
    tasks: getDefaultTasks(st),
  };
}

export function recordLocalGameCenterPlayed(
  gameId: string,
  title: string,
  mode?: string
): { recentlyPlayed: RecentlyPlayedEntry[] } {
  const st = readGameCenterState();
  const entry: RecentlyPlayedEntry = {
    gameId,
    title,
    mode,
    playedAt: new Date().toISOString(),
    result: 'played',
  };
  st.recentlyPlayed = [entry, ...st.recentlyPlayed.filter((r) => r.gameId !== gameId)].slice(0, 20);
  st.matchesPlayed += 1;
  writeDomainJson(DOMAIN_STORAGE_KEYS.gameCenter, st);
  return { recentlyPlayed: st.recentlyPlayed };
}

export function getLocalGameCenterRankings(user?: {
  id?: string;
  displayName?: string;
  username?: string;
  avatar?: string;
} | null): { rankings: RankingEntry[] } {
  const st = readGameCenterState();
  if (!user && st.matchesPlayed === 0) {
    return { rankings: [] };
  }
  return {
    rankings: [
      {
        rank: 1,
        userId: user?.id || 'local',
        displayName: user?.displayName || 'You',
        username: user?.username || 'player',
        avatar: user?.avatar || '',
        wins: st.matchesWon,
        matchesPlayed: st.matchesPlayed,
        points: st.walletBalance,
        coinsEarned: st.walletBalance,
        winRate: st.matchesPlayed > 0 ? Math.round((st.matchesWon / st.matchesPlayed) * 100) : 0,
      },
    ],
  };
}

export function convertRobloxToGameCenterCatalog(games: GameCatalogEntry[]): GameCenterCatalogItem[] {
  return games.map((g) => ({
    id: g.id,
    title: g.name,
    bnTitle: g.name,
    subtitle: g.description,
    category: 'action3d',
    minPlayers: 1,
    maxPlayers: g.maxPlayersPerRoom || 25,
    accentGradient: 'from-emerald-600 to-teal-500',
    cardBg: '#0f172a',
    badge: '3D Solo + World',
    modes: [{ id: 'solo', label: 'Play Solo / 3D', description: g.description }],
    rules: ['Runs 100% locally in 3D even without server'],
    supportsSoloPractice: true,
    is3DWorld: true,
  }));
}

export const SERVERLESS_GAMES_CATALOG: GameCatalogEntry[] = [
  {
    id: 'horror_hospital',
    name: 'BLACKWOOD HOSPITAL: PROP HUNT 3D',
    subtitle: '৩ তলা ভৌতিক হাসপাতাল, ৮ প্লেয়ার (৪v৪ + স্মার্ট AI) ও যেকোনো রূপ ধারণ!',
    tagline: '8 Players (4 Hiders vs 4 Seekers) · 30s Hide · 3-Floor Hospital · Morph Any Prop',
    description:
      'ভয়ংকর অন্ধকার ৩ তলা হাসপাতালে ৮ জন প্লেয়ার (রিয়েল প্লেয়ার + স্মার্ট AI) একসাথে নামবেন!',
    category: 'horror',
    badge: '8P PROP HUNT',
    status: 'playable',
    maxPlayersPerRoom: 8,
  },
  {
    id: 'squid_game',
    name: 'SQUID GAME: SEASON 1 ARENA',
    subtitle: 'স্কুইড গেম সিজন ১ — ২৫ প্লেয়ার সারভাইভাল কমপ্লেক্স',
    tagline: 'Red Light · Dalgona · Tug of War · Marbles · 18-Step Glass Bridge · Squid Court',
    description:
      'সিজন ১-এর ৬টি পূর্ণাঙ্গ খেলার বিশাল ৩ডি কমপ্লেক্স—রেড লাইট গ্রিন লাইট, ডালগোনা, টাগ-অফ-ওয়ার, মার্বেল, গ্লাস ব্রিজ ও ফাইনাল স্কুইড কোর্ট!',
    category: 'survival',
    badge: '25-Player · Season 1',
    status: 'playable',
    maxPlayersPerRoom: 25,
  },
  {
    id: 'cyber_velocity',
    name: 'CYBER VELOCITY 2099: NEON CIRCUIT',
    subtitle: 'ফিউচারিস্টিক হোভার সুপারকার, নিয়ন হাইওয়ে ও ২৫ প্লেয়ার রেস',
    tagline: 'Hover Supercar · Rain-Slick Asphalt · Rooftop Checkpoints · 25/Server',
    description:
      'সাইবার অ্যাসফল্ট হাইওয়েতে নিজের নিয়ন হোভার সুপারকার চালান বা স্প্রিন্ট করুন!',
    category: 'action',
    badge: 'ULTRA PRO MAX · CAR 3D',
    status: 'playable',
    maxPlayersPerRoom: 25,
  },
  {
    id: 'sky_citadel',
    name: 'AETHER SKY CITADEL: ULTRA 3D',
    subtitle: 'শ্বেতপাথর ও সোনালি ভাসমান প্রাসাদ, ক্রিস্টাল ও ২৫ প্লেয়ার',
    tagline: 'Marble Sky Sanctums · Sculpted Stone Arches · Bounce Pads · 25/Server',
    description:
      'ভেইনড শ্বেতপাথর ও খোদাই করা প্রাচীন আর্চওয়ে দিয়ে তৈরি আকাশচুম্বী ভাসমান প্রাসাদ!',
    category: 'obby',
    badge: 'ULTRA PRO MAX · 3D',
    status: 'playable',
    maxPlayersPerRoom: 25,
  },
  {
    id: 'tower_obby',
    name: 'MEGA TOWER OF OBBY: 40 STAGES',
    subtitle: '৪০ স্টেজের আকাশচুম্বী ৩ডি পার্কোর ও ২৫ প্লেয়ার রেস',
    tagline: '40 Sky Stages · Spinning Windmills · Laser Mazes · Space Summit',
    description:
      '৪০ স্টেজের বিশাল স্কাই-টু-স্পেস মেগা অব্বি! কনভেয়র ব্রিজ ও বাউন্স টাওয়ার পেরিয়ে শীর্ষে উঠুন।',
    category: 'obby',
    badge: '25-Player 40-Stage',
    status: 'playable',
    maxPlayersPerRoom: 25,
  },
];

const CUSTOM_GAMES_LOCAL_KEY = 'motherland_custom_games_v1';

export function getLocalCustomGamesList(): any[] {
  return readDomainJson<any[]>(CUSTOM_GAMES_LOCAL_KEY, []);
}

export function saveLocalCustomGameItem(definition: any): { game: any } {
  const existing = getLocalCustomGamesList();
  const id = definition?.id || `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const saved = {
    ...definition,
    id,
    updatedAt: new Date().toISOString(),
  };
  const next = [saved, ...existing.filter((g) => g?.id !== id)];
  writeDomainJson(CUSTOM_GAMES_LOCAL_KEY, next);
  return { game: saved };
}

export function deleteLocalCustomGameItem(id: string): { ok: boolean } {
  const existing = getLocalCustomGamesList();
  const next = existing.filter((g) => g?.id !== id);
  writeDomainJson(CUSTOM_GAMES_LOCAL_KEY, next);
  return { ok: true };
}

// ============================================================================
// 6. LOCAL POSTS & STORIES FALLBACK DOMAIN
// ============================================================================

interface LocalPostsState {
  posts: Post[];
  commentsByPost: Record<string, PostComment[]>;
}

export function getLocalPosts(): Post[] {
  return readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  }).posts;
}

export function saveLocalPost(post: Post): Post {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  state.posts = [post, ...state.posts.filter((p) => p.id !== post.id)].slice(0, 100);
  writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
  return post;
}

export function deleteLocalPost(postId: string): void {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  state.posts = state.posts.filter((p) => p.id !== postId);
  writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
}

export function toggleLocalPostReaction(
  postId: string,
  reaction: string
): { likes: number; userInteractions: any } {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  const target = state.posts.find((p) => p.id === postId);
  if (target) {
    const wasLiked = Boolean(target.userInteractions?.isLiked);
    const nextLiked = !wasLiked;
    target.stats.likes = Math.max(0, (target.stats.likes || 0) + (nextLiked ? 1 : -1));
    target.userInteractions = {
      ...target.userInteractions,
      isLiked: nextLiked,
      reaction: nextLiked ? (reaction as ReactionType) : undefined,
    };
    writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
    return { likes: target.stats.likes, userInteractions: target.userInteractions };
  }
  return {
    likes: 1,
    userInteractions: { isLiked: true, reaction },
  };
}

export function getLocalPostComments(postId: string): { comments: PostComment[] } {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  return { comments: state.commentsByPost[postId] || [] };
}

export function updateLocalPost(
  postId: string,
  updates: Partial<Post>
): { post: Post | null } {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  const idx = state.posts.findIndex((p) => p.id === postId);
  if (idx < 0) return { post: null };
  state.posts[idx] = {
    ...state.posts[idx],
    ...updates,
    isEdited: true,
    editedAt: new Date().toISOString(),
  };
  writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
  return { post: state.posts[idx] };
}

export function addLocalPostComment(
  postId: string,
  text: string,
  author?: { id?: string; displayName?: string; username?: string; avatar?: string } | null,
  parentId?: string
): { comment: PostComment; commentsCount: number } {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  const comment: PostComment = {
    id: `lc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    postId,
    parentId,
    userId: author?.id || 'local',
    userDisplayName: author?.displayName || 'You',
    userUsername: author?.username || 'you',
    userAvatar: author?.avatar || '',
    text,
    createdAt: new Date().toISOString(),
    likesCount: 0,
    isLiked: false,
    replies: [],
  };
  const prev = state.commentsByPost[postId] || [];
  if (parentId) {
    let attached = false;
    const updated = prev.map((c) => {
      if (c.id === parentId) {
        attached = true;
        return { ...c, replies: [...(c.replies || []), comment] };
      }
      if (c.replies?.some((r) => r.id === parentId)) {
        attached = true;
        return { ...c, replies: [...(c.replies || []), comment] };
      }
      return c;
    });
    state.commentsByPost[postId] = attached ? updated : [...prev, comment];
  } else {
    state.commentsByPost[postId] = [...prev, comment];
  }
  const totalCount = state.commentsByPost[postId].reduce(
    (sum, c) => sum + 1 + (c.replies?.length || 0),
    0
  );
  const post = state.posts.find((p) => p.id === postId);
  if (post) {
    post.stats.comments = totalCount;
  }
  writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
  return { comment, commentsCount: totalCount };
}

export function editLocalPostComment(
  postId: string,
  commentId: string,
  text: string
): { comment: PostComment | null } {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  const list = state.commentsByPost[postId] || [];
  let edited: PostComment | null = null;
  const next = list.map((c) => {
    if (c.id === commentId) {
      edited = { ...c, text, isEdited: true, editedAt: new Date().toISOString() };
      return edited;
    }
    if (c.replies?.some((r) => r.id === commentId)) {
      return {
        ...c,
        replies: c.replies.map((r) => {
          if (r.id === commentId) {
            edited = { ...r, text, isEdited: true, editedAt: new Date().toISOString() };
            return edited;
          }
          return r;
        }),
      };
    }
    return c;
  });
  state.commentsByPost[postId] = next;
  writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
  return { comment: edited };
}

export function deleteLocalPostComment(
  postId: string,
  commentId: string
): { success: boolean; commentsCount: number } {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  const list = state.commentsByPost[postId] || [];
  const next = list
    .filter((c) => c.id !== commentId)
    .map((c) => ({
      ...c,
      replies: (c.replies || []).filter((r) => r.id !== commentId),
    }));
  state.commentsByPost[postId] = next;
  const totalCount = next.reduce((sum, c) => sum + 1 + (c.replies?.length || 0), 0);
  const post = state.posts.find((p) => p.id === postId);
  if (post) {
    post.stats.comments = totalCount;
  }
  writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
  return { success: true, commentsCount: totalCount };
}

export function toggleLocalPostCommentLike(
  postId: string,
  commentId: string
): { likesCount: number; isLiked: boolean } {
  const state = readDomainJson<LocalPostsState>(DOMAIN_STORAGE_KEYS.localPosts, {
    posts: [],
    commentsByPost: {},
  });
  const list = state.commentsByPost[postId] || [];
  let result = { likesCount: 1, isLiked: true };
  const next = list.map((c) => {
    if (c.id === commentId) {
      const nextLiked = !c.isLiked;
      const nextCount = Math.max(0, (c.likesCount || 0) + (nextLiked ? 1 : -1));
      result = { likesCount: nextCount, isLiked: nextLiked };
      return { ...c, isLiked: nextLiked, likesCount: nextCount };
    }
    if (c.replies?.some((r) => r.id === commentId)) {
      return {
        ...c,
        replies: c.replies.map((r) => {
          if (r.id === commentId) {
            const nextLiked = !r.isLiked;
            const nextCount = Math.max(0, (r.likesCount || 0) + (nextLiked ? 1 : -1));
            result = { likesCount: nextCount, isLiked: nextLiked };
            return { ...r, isLiked: nextLiked, likesCount: nextCount };
          }
          return r;
        }),
      };
    }
    return c;
  });
  state.commentsByPost[postId] = next;
  writeDomainJson(DOMAIN_STORAGE_KEYS.localPosts, state);
  return result;
}

interface LocalStoriesState {
  stories: Story[];
  viewedIds: string[];
}

export function getLocalStories(): Story[] {
  const state = readDomainJson<LocalStoriesState>(DOMAIN_STORAGE_KEYS.localStories, {
    stories: [],
    viewedIds: [],
  });
  const now = Date.now();
  const valid = state.stories.filter((s) => !s.expiresAt || new Date(s.expiresAt).getTime() > now);
  return valid.map((s) => ({
    ...s,
    isViewed: s.isViewed || state.viewedIds.includes(s.id),
  }));
}

export function saveLocalStory(story: Story): Story {
  const state = readDomainJson<LocalStoriesState>(DOMAIN_STORAGE_KEYS.localStories, {
    stories: [],
    viewedIds: [],
  });
  state.stories = [story, ...state.stories.filter((s) => s.id !== story.id)].slice(0, 40);
  writeDomainJson(DOMAIN_STORAGE_KEYS.localStories, state);
  return story;
}

export function markLocalStoryViewed(storyId: string): { success: boolean } {
  const state = readDomainJson<LocalStoriesState>(DOMAIN_STORAGE_KEYS.localStories, {
    stories: [],
    viewedIds: [],
  });
  if (!state.viewedIds.includes(storyId)) {
    state.viewedIds.push(storyId);
    state.viewedIds = state.viewedIds.slice(-200);
    writeDomainJson(DOMAIN_STORAGE_KEYS.localStories, state);
  }
  return { success: true };
}

// ============================================================================
// 8. MOVIE HOUSE SOCIAL INTERACTIONS (ml_domain_movie_interactions_v1)
// ============================================================================

interface LocalMovieSocialEntry {
  likes: number;
  reaction: ReactionType | null;
  isLiked: boolean;
  isSaved: boolean;
  comments: PostComment[];
}

type LocalMovieSocialMap = Record<string, LocalMovieSocialEntry>;

function getMovieSocialMap(): LocalMovieSocialMap {
  return readDomainJson<LocalMovieSocialMap>(DOMAIN_STORAGE_KEYS.movieInteractions, {});
}

function ensureMovieSocialEntry(map: LocalMovieSocialMap, movieId: string): LocalMovieSocialEntry {
  if (!map[movieId]) {
    map[movieId] = { likes: 0, reaction: null, isLiked: false, isSaved: false, comments: [] };
  }
  return map[movieId];
}

export function getLocalMovieInteractions(movieId: string): {
  likes: number;
  reaction: ReactionType | null;
  isLiked: boolean;
  isSaved: boolean;
  commentsCount: number;
  comments: PostComment[];
} {
  const map = getMovieSocialMap();
  const entry = map[movieId] || { likes: 0, reaction: null, isLiked: false, isSaved: false, comments: [] };
  return {
    likes: entry.likes,
    reaction: entry.reaction,
    isLiked: entry.isLiked,
    isSaved: entry.isSaved,
    commentsCount: entry.comments.length,
    comments: entry.comments,
  };
}

export function reactToLocalMovie(
  movieId: string,
  reaction: ReactionType = 'like'
): { likes: number; isLiked: boolean; reaction: ReactionType | null } {
  const map = getMovieSocialMap();
  const entry = ensureMovieSocialEntry(map, movieId);
  if (entry.isLiked && entry.reaction === reaction) {
    entry.isLiked = false;
    entry.reaction = null;
    entry.likes = Math.max(0, entry.likes - 1);
  } else {
    if (!entry.isLiked) entry.likes += 1;
    entry.isLiked = true;
    entry.reaction = reaction;
  }
  writeDomainJson(DOMAIN_STORAGE_KEYS.movieInteractions, map);
  return { likes: entry.likes, isLiked: entry.isLiked, reaction: entry.reaction };
}

export function toggleSaveLocalMovie(movieId: string): { isSaved: boolean } {
  const map = getMovieSocialMap();
  const entry = ensureMovieSocialEntry(map, movieId);
  entry.isSaved = !entry.isSaved;
  writeDomainJson(DOMAIN_STORAGE_KEYS.movieInteractions, map);
  return { isSaved: entry.isSaved };
}

export function addLocalMovieComment(
  movieId: string,
  text: string,
  user: UserProfile | null,
  parentId?: string
): { comment: PostComment; totalComments: number } {
  const map = getMovieSocialMap();
  const entry = ensureMovieSocialEntry(map, movieId);
  const newComment: PostComment = {
    id: `mcmt_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    postId: `movie_${movieId}`,
    userId: user?.id || 'local_guest',
    userDisplayName: user?.displayName || 'Guest Member',
    userUsername: user?.username || 'guest',
    userAvatar: user?.avatar || '',
    text: String(text || '').trim().slice(0, 600),
    createdAt: new Date().toISOString(),
    likesCount: 0,
    isLiked: false,
    parentId,
    replies: [],
  };
  if (parentId) {
    entry.comments = entry.comments.map((c) =>
      c.id === parentId ? { ...c, replies: [...(c.replies || []), newComment] } : c
    );
  } else {
    entry.comments = [newComment, ...entry.comments].slice(0, 120);
  }
  writeDomainJson(DOMAIN_STORAGE_KEYS.movieInteractions, map);
  return { comment: newComment, totalComments: entry.comments.length };
}

export function likeLocalMovieComment(
  movieId: string,
  commentId: string
): { isLiked: boolean; likesCount: number; comment: PostComment } {
  const map = getMovieSocialMap();
  const entry = ensureMovieSocialEntry(map, movieId);
  let found: PostComment | undefined;
  entry.comments = entry.comments.map((c) => {
    if (c.id === commentId) {
      const nextLiked = !c.isLiked;
      found = { ...c, isLiked: nextLiked, likesCount: Math.max(0, (c.likesCount || 0) + (nextLiked ? 1 : -1)) };
      return found;
    }
    return c;
  });
  writeDomainJson(DOMAIN_STORAGE_KEYS.movieInteractions, map);
  return {
    isLiked: found?.isLiked || false,
    likesCount: found?.likesCount || 0,
    comment: found || {
      id: commentId,
      postId: `movie_${movieId}`,
      userId: 'local_guest',
      userDisplayName: 'Member',
      userUsername: 'member',
      userAvatar: '',
      text: '',
      createdAt: new Date().toISOString(),
      likesCount: 0,
      isLiked: false,
      replies: [],
    },
  };
}

export function deleteLocalMovieComment(
  movieId: string,
  commentId: string
): { success: boolean; totalComments: number } {
  const map = getMovieSocialMap();
  const entry = ensureMovieSocialEntry(map, movieId);
  entry.comments = entry.comments.filter((c) => c.id !== commentId);
  writeDomainJson(DOMAIN_STORAGE_KEYS.movieInteractions, map);
  return { success: true, totalComments: entry.comments.length };
}

// ============================================================================
// 9. LOCAL CALL LOGS, VOICE/GAME ROOMS & EXPLORE PROFILE
// ============================================================================

export function getLocalCalls(): { calls: CallRecord[] } {
  return { calls: readDomainJson<CallRecord[]>(DOMAIN_STORAGE_KEYS.localCalls, []) };
}

export function logLocalCall(payload: {
  calleeId: string;
  callType: 'audio' | 'video';
  status?: CallRecord['status'];
  durationSeconds?: number;
  conversationId?: string;
}): { call: CallRecord } {
  const calls = readDomainJson<CallRecord[]>(DOMAIN_STORAGE_KEYS.localCalls, []);
  const call: CallRecord = {
    id: `call_local_${Date.now()}`,
    conversationId: payload.conversationId || `conv_local_${payload.calleeId}`,
    callerId: 'me',
    callerName: 'Me',
    callerAvatar: '',
    calleeIds: [payload.calleeId],
    calleeName: 'Member',
    calleeAvatar: '',
    callType: payload.callType,
    isGroupCall: false,
    status: payload.status || 'ended',
    durationSeconds: payload.durationSeconds || 0,
    createdAt: new Date().toISOString(),
  };
  writeDomainJson(DOMAIN_STORAGE_KEYS.localCalls, [call, ...calls].slice(0, 50));
  return { call };
}

interface LocalRoomsStore {
  gameRooms: GameRoomFullState[];
  voiceRooms: VoiceRoomFullState[];
}

function readLocalRoomsStore(): LocalRoomsStore {
  return readDomainJson<LocalRoomsStore>(DOMAIN_STORAGE_KEYS.localRooms, {
    gameRooms: [],
    voiceRooms: [],
  });
}

export function getLocalGameRoomsSummary(): { rooms: GameRoomSummary[] } {
  const store = readLocalRoomsStore();
  return {
    rooms: store.gameRooms.map((r) => ({
      roomId: r.roomId,
      roomCode: r.roomCode,
      gameId: r.gameId,
      title: r.title,
      mode: r.mode,
      hostId: r.hostId,
      hostName: r.players[0]?.displayName || 'Player',
      isPrivate: r.isPrivate,
      hasPassword: r.hasPassword,
      maxPlayers: r.maxPlayers,
      playerCount: r.players.length,
      status: r.status,
      createdAt: new Date().toISOString(),
      playersPreview: r.players.slice(0, 3).map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        avatar: p.avatar,
      })),
    })),
  };
}

export function createLocalGameRoom(
  payload: { gameId: string; title?: string; mode?: string; isPrivate?: boolean; password?: string; maxPlayers?: number },
  user: UserProfile | null
): { room: GameRoomFullState } {
  const store = readLocalRoomsStore();
  const code = `ML-${Math.floor(100000 + Math.random() * 900000)}`;
  const room: GameRoomFullState = {
    roomId: `gr_local_${Date.now()}`,
    roomCode: code,
    gameId: payload.gameId,
    title: payload.title || `${payload.gameId} Solo/Local Arena`,
    mode: payload.mode || 'solo',
    hostId: user?.id || 'local_player',
    isPrivate: Boolean(payload.isPrivate),
    hasPassword: Boolean(payload.password),
    maxPlayers: payload.maxPlayers || 4,
    status: 'waiting',
    players: [
      {
        userId: user?.id || 'local_player',
        displayName: user?.displayName || 'MOTHERLAND Player',
        username: user?.username || 'player',
        avatar: user?.avatar || '',
        seatIndex: 0,
        isHost: true,
        isReady: true,
        isConnected: true,
        score: 0,
      },
    ],
    chat: [],
    phase: 'lobby',
    phaseEndsAt: null,
    serverTime: Date.now(),
    round: 1,
    winnerIds: [],
    publicGameState: {},
    privateGameState: null,
  };
  store.gameRooms = [room, ...store.gameRooms].slice(0, 20);
  writeDomainJson(DOMAIN_STORAGE_KEYS.localRooms, store);
  return { room };
}

export function joinLocalGameRoom(
  payload: { roomId?: string; roomCode?: string },
  user: UserProfile | null
): { room: GameRoomFullState } {
  const store = readLocalRoomsStore();
  const existing = store.gameRooms.find(
    (r) => (payload.roomId && r.roomId === payload.roomId) || (payload.roomCode && r.roomCode === payload.roomCode)
  );
  if (existing) return { room: existing };
  return createLocalGameRoom({ gameId: 'ludo', title: payload.roomCode || 'Offline Practice Room' }, user);
}

export function getLocalVoiceRoomsSummary(): { rooms: VoiceRoomSummary[] } {
  const store = readLocalRoomsStore();
  return {
    rooms: store.voiceRooms.map((r) => ({
      roomId: r.roomId,
      roomCode: r.roomCode,
      title: r.title,
      topic: r.topic,
      coverTheme: r.coverTheme,
      ownerId: r.ownerId,
      ownerName: r.ownerName,
      ownerAvatar: r.ownerAvatar,
      isPrivate: r.isPrivate,
      hasPassword: r.hasPassword,
      locked: r.locked,
      participantCount: r.participantCount,
      speakerCount: r.speakerCount,
      maxSpeakers: r.maxSpeakers,
      createdAt: r.createdAt,
    })),
  };
}

export function createLocalVoiceRoom(
  payload: { title: string; topic?: string; coverTheme?: VoiceRoomSummary['coverTheme']; isPrivate?: boolean; password?: string },
  user: UserProfile | null
): { room: VoiceRoomFullState } {
  const store = readLocalRoomsStore();
  const room: VoiceRoomFullState = {
    roomId: `vr_local_${Date.now()}`,
    roomCode: `VR-${Math.floor(100000 + Math.random() * 900000)}`,
    title: payload.title,
    topic: payload.topic || 'Squad Chat',
    coverTheme: payload.coverTheme || 'midnight',
    ownerId: user?.id || 'local_player',
    ownerName: user?.displayName || 'MOTHERLAND Player',
    ownerAvatar: user?.avatar || '',
    isPrivate: Boolean(payload.isPrivate),
    hasPassword: Boolean(payload.password),
    locked: false,
    participantCount: 1,
    speakerCount: 1,
    maxSpeakers: 8,
    createdAt: new Date().toISOString(),
    seats: Array.from({ length: 8 }, (_, idx) => ({
      seatIndex: idx,
      userId: idx === 0 ? user?.id || 'local_player' : null,
      displayName: idx === 0 ? user?.displayName || 'MOTHERLAND Player' : undefined,
      username: idx === 0 ? user?.username || 'player' : undefined,
      avatar: idx === 0 ? user?.avatar || '' : undefined,
      isHost: idx === 0,
      isMuted: false,
      isSpeaking: false,
      isLocked: false,
    })),
    participants: [
      {
        userId: user?.id || 'local_player',
        displayName: user?.displayName || 'MOTHERLAND Player',
        username: user?.username || 'player',
        avatar: user?.avatar || '',
        isHost: true,
        seatIndex: 0,
        isMuted: false,
        isSpeaking: false,
        requestedSeat: false,
      },
    ],
    speakerRequests: [],
    messages: [],
  };
  store.voiceRooms = [room, ...store.voiceRooms].slice(0, 15);
  writeDomainJson(DOMAIN_STORAGE_KEYS.localRooms, store);
  return { room };
}

export function joinLocalVoiceRoom(
  payload: { roomId?: string; roomCode?: string },
  user: UserProfile | null
): { room: VoiceRoomFullState } {
  const store = readLocalRoomsStore();
  const existing = store.voiceRooms.find(
    (r) => (payload.roomId && r.roomId === payload.roomId) || (payload.roomCode && r.roomCode === payload.roomCode)
  );
  if (existing) return { room: existing };
  return createLocalVoiceRoom({ title: payload.roomCode || 'Squad Voice Room' }, user);
}

export function getLocalExploreProfile(): { profile: ExploreProfileSettings } {
  return {
    profile: readDomainJson<ExploreProfileSettings>(DOMAIN_STORAGE_KEYS.exploreProfile, {
      gender: 'prefer_not',
      ageRange: 'hidden',
      showAgeRange: false,
      bio: 'Ready to play on MOTHERLAND!',
      gpsEnabled: false,
      coarseArea: '',
      availableToPlay: true,
    }),
  };
}

export function updateLocalExploreProfile(
  updates: Partial<ExploreProfileSettings>
): { profile: ExploreProfileSettings } {
  const current = getLocalExploreProfile().profile;
  const next = { ...current, ...updates };
  writeDomainJson(DOMAIN_STORAGE_KEYS.exploreProfile, next);
  return { profile: next };
}

