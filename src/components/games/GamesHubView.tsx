import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Car,
  ChevronRight,
  Coins,
  Compass,
  Crosshair,
  Dices,
  Edit3,
  Flame,
  Gamepad2,
  Gift,
  Globe,
  Hammer,
  Heart,
  Home,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Menu,
  MessageCircle,
  Mic,
  Minimize2,
  Play,
  Plus,
  RotateCw,
  Search,
  Share2,
  Sparkles,
  ThumbsUp,
  Trash2,
  Trophy,
  User,
  UserCog,
  Users,
  Video,
  X,
} from 'lucide-react';
import { api } from '../../api';
import {
  getLocalCustomGamesList,
  getLocalGameCenterOverview,
  recordLocalGameCenterPlayed,
} from '../../services/serverlessFallbackStore';
import type { MessengerTab } from '../MessagesDrawer';
import type { RealtimeEvent } from '../../hooks/useRealtime';
import type {
  GameCatalogEntry,
  LiveSpyCapacity,
  RobloxAvatarConfig,
  UserProfile,
} from '../../types';
import type {
  CoinTransaction,
  GameTaskItem,
  RecentlyPlayedEntry,
  VoiceRoomFullState,
  VoiceRoomSummary,
} from '../../types/gameCenter';
import { MotherlandLogo } from '../layout/MotherlandLogo';
import { GameMessengerOverlay } from './GameMessengerOverlay';
import { LiveSpyEmblem } from './LiveSpyEmblem';
import {
  EXTERNAL_GAMES_CATALOG,
  GAME_SECTORS,
  fetchServerlessFreshExternalGames,
  getGameNativeChatZone,
  getGameOrientation,
  type ExternalGameCategory,
  type ExternalGameEntry,
} from './externalGamesCatalog';
import { AvatarCustomizerModal } from './roblox3d/AvatarCustomizerModal';
import {
  loadLocalCustomGames,
  removeLocalCustomGame,
  upsertLocalCustomGame,
} from './roblox3d/customGamesStorage';
import { ROBLOX_DEFAULT_GAMES, ROBLOX_GAME_THUMBNAILS } from './roblox3d/gameCatalog';
import {
  CUSTOM_GAME_THUMBNAIL,
  ROBLOX_WORLD_ID_SET,
} from './roblox3d/gameRegistry';
import { loadSavedRobloxAvatar, saveRobloxAvatar } from './roblox3d/robloxCharacter';
import type { CustomGameDefinition, RobloxWorldId, SquidStageId } from './roblox3d/types';
import { ExplorePlayersTab } from './center/ExplorePlayersTab';
import { PlayerProfileModal, type PlayerPopupSeed } from './center/PlayerProfileModal';
import { RankingsModal, TasksWalletModal } from './center/RankingsTasksModals';
import { VoiceRoomStage } from './center/VoiceRoomStage';

const LazyRobloxGameStage = lazy(() =>
  import('./roblox3d/RobloxGameStage').then((mod) => ({ default: mod.RobloxGameStage }))
);

const LazyGameCreatorStudio = lazy(() =>
  import('./roblox3d/GameCreatorStudio').then((mod) => ({ default: mod.GameCreatorStudio }))
);

const LazyLiveSpyGame = lazy(() =>
  import('./LiveSpyGame').then((mod) => ({ default: mod.LiveSpyGame }))
);

interface GamesHubViewProps {
  currentUser: UserProfile | null;
  sendWsEvent: (event: string, payload: Record<string, any>) => boolean;
  subscribeSpyEvents: (listener: (evt: RealtimeEvent) => void) => () => void;
  unreadMessagesCount?: number;
  onlineUsersMap?: Record<string, boolean>;
  onOpenMessenger?: (tab?: MessengerTab) => void;
  onOpenChatWithUser?: (userId: string) => void;
  onViewUserProfile?: (user: {
    userId: string;
    displayName: string;
    username?: string;
    avatar?: string;
  }) => void;
  onBack: () => void;
  onRequireAuth: () => void;
}

type RobloxTab = 'home' | 'charts' | 'connect' | 'avatar' | 'more';
type GenreFilter =
  | 'all'
  | ExternalGameCategory
  | 'originals'
  | 'favorites';

const FAVORITES_STORAGE_KEY = 'motherland_roblox_favorites_v1';

function loadFavoriteGameIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function persistFavoriteGameIds(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(ids.slice(0, 120)));
  } catch {
    // ignore storage quota errors
  }
}

export const GamesHubView: React.FC<GamesHubViewProps> = ({
  currentUser,
  sendWsEvent,
  subscribeSpyEvents,
  unreadMessagesCount = 0,
  onlineUsersMap = {},
  onOpenMessenger,
  onOpenChatWithUser,
  onViewUserProfile,
  onBack,
  onRequireAuth,
}) => {
  // Navigation & Filtering State
  const [activeTab, setActiveTab] = useState<RobloxTab>('home');
  const [genreFilter, setGenreFilter] = useState<GenreFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [heroIndex, setHeroIndex] = useState(0);

  // Serverless External Games Catalog (70+ Verified Playable Games + Global Live Search)
  const [externalGames, setExternalGames] = useState<ExternalGameEntry[]>(() =>
    [...EXTERNAL_GAMES_CATALOG].sort(
      (a, b) =>
        b.rankScore - a.rankScore ||
        b.ratingPct - a.ratingPct ||
        b.activePlayersSort - a.activePlayersSort
    )
  );
  const [remoteSearchGames, setRemoteSearchGames] = useState<ExternalGameEntry[]>([]);
  const [isSearchingGlobal, setIsSearchingGlobal] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteGameIds());
  const [selectedExternalGame, setSelectedExternalGame] = useState<ExternalGameEntry | null>(null);
  const [activeExternalGame, setActiveExternalGame] = useState<ExternalGameEntry | null>(null);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [iframeReloadKey, setIframeReloadKey] = useState(0);
  const [isFullscreenStage, setIsFullscreenStage] = useState(false);
  const [stagePreferLandscape, setStagePreferLandscape] = useState(false);
  const [isViewportPortrait, setIsViewportPortrait] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth
  );
  const [copiedGameNotice, setCopiedGameNotice] = useState<string | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});
  const [gameMessengerOpen, setGameMessengerOpen] = useState(false);
  const [gameMessengerUnread, setGameMessengerUnread] = useState(0);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncOrientation = () => {
      setIsViewportPortrait(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    return () => {
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
    };
  }, []);

  // Serverless Local Economy / Tasks / History (Zero custom game server)
  const [walletBalance, setWalletBalance] = useState(0);
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<RecentlyPlayedEntry[]>([]);
  const [tasks, setTasks] = useState<GameTaskItem[]>([]);
  const [matchesPlayed, setMatchesPlayed] = useState(0);
  const [matchesWon, setMatchesWon] = useState(0);

  // Optional Friends Strip (reuses existing MOTHERLAND Friends if logged in)
  const [friendsList, setFriendsList] = useState<
    Array<{ id: string; displayName: string; username: string; avatar: string }>
  >([]);

  // Modals
  const [showRankings, setShowRankings] = useState(false);
  const [walletModalTab, setWalletModalTab] = useState<'tasks' | 'wallet' | null>(null);
  const [playerPopupState, setPlayerPopupState] = useState<{
    seed: PlayerPopupSeed;
    roomModeration?: {
      isHost: boolean;
      isMuted?: boolean;
      isLocalAudioMuted?: boolean;
      onToggleRoomMute?: () => void;
      onKickFromRoom?: () => void;
      onToggleLocalAudioMute?: () => void;
    };
  } | null>(null);

  // Voice Rooms (Connect Tab)
  const [voiceRooms, setVoiceRooms] = useState<VoiceRoomSummary[]>([]);
  const [activeVoiceRoom, setActiveVoiceRoom] = useState<VoiceRoomFullState | null>(null);
  const [showCreateVoiceModal, setShowCreateVoiceModal] = useState(false);
  const [newVoiceTitle, setNewVoiceTitle] = useState('');
  const [newVoiceTopic, setNewVoiceTopic] = useState('Gaming · Ludo · Squad Chat');
  const [newVoiceTheme, setNewVoiceTheme] = useState<VoiceRoomSummary['coverTheme']>('midnight');
  const [newVoicePrivate, setNewVoicePrivate] = useState(false);
  const [newVoicePassword, setNewVoicePassword] = useState('');
  const [voiceJoinCode, setVoiceJoinCode] = useState('');
  const [joinPasswordPrompt, setJoinPasswordPrompt] = useState<{
    kind: 'voice';
    roomId?: string;
    roomCode?: string;
    title: string;
  } | null>(null);
  const [joinPassText, setJoinPassText] = useState('');
  const [roomActionError, setRoomActionError] = useState('');
  const [inviteToast, setInviteToast] = useState<{
    kind: 'voice';
    roomId: string;
    roomCode: string;
    roomTitle: string;
    fromUserName: string;
  } | null>(null);

  // Preserved Serverless 3D Worlds + Avatar + Studio + Live Spy
  const [studioMode, setStudioMode] = useState(false);
  const [editingCustomGame, setEditingCustomGame] = useState<CustomGameDefinition | null>(null);
  const [robloxOriginals] = useState<GameCatalogEntry[]>(ROBLOX_DEFAULT_GAMES);
  const [customGames, setCustomGames] = useState<CustomGameDefinition[]>(() => {
    const localA = loadLocalCustomGames();
    const localB = getLocalCustomGamesList() as CustomGameDefinition[];
    const merged = new Map<string, CustomGameDefinition>();
    for (const g of [...localA, ...localB]) {
      if (g?.id) merged.set(g.id, g);
    }
    return Array.from(merged.values());
  });
  const [avatarConfig, setAvatarConfig] = useState<RobloxAvatarConfig>(() => loadSavedRobloxAvatar());
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [activeRobloxLaunch, setActiveRobloxLaunch] = useState<{
    worldId: string;
    squidStage?: SquidStageId;
    customGameDef?: CustomGameDefinition;
  } | null>(null);
  const [activeLiveSpyCap, setActiveLiveSpyCap] = useState<LiveSpyCapacity | null>(null);

  // 100% Serverless Overview Refresh (localStorage only — never hits a custom game server)
  const loadServerlessOverview = useCallback(() => {
    const local = getLocalGameCenterOverview([]);
    setWalletBalance(local.walletBalance);
    setTransactions(local.transactions);
    setRecentlyPlayed(local.recentlyPlayed);
    setTasks(local.tasks);
    setMatchesPlayed(local.matchesPlayed);
    setMatchesWon(local.matchesWon);
  }, []);

  useEffect(() => {
    loadServerlessOverview();
  }, [loadServerlessOverview, currentUser?.id]);

  // Browser-direct serverless catalog top-up from GamePix public JSON feed (zero backend)
  useEffect(() => {
    let active = true;
    void fetchServerlessFreshExternalGames(EXTERNAL_GAMES_CATALOG).then((merged) => {
      if (!active) return;
      setExternalGames(
        [...merged].sort(
          (a, b) =>
            b.rankScore - a.rankScore ||
            b.ratingPct - a.ratingPct ||
            b.activePlayersSort - a.activePlayersSort
        )
      );
    });
    return () => {
      active = false;
    };
  }, []);

  // Live Global HTML5/WebGL Game Search (Worldwide catalog + works server-on and server-off)
  useEffect(() => {
    const cleanQ = searchQuery.trim();
    if (cleanQ.length < 2) {
      setRemoteSearchGames([]);
      setIsSearchingGlobal(false);
      return;
    }
    let cancelled = false;
    setIsSearchingGlobal(true);
    const timer = window.setTimeout(() => {
      void api
        .searchGlobalGames(cleanQ, genreFilter)
        .then((items) => {
          if (!cancelled) {
            setRemoteSearchGames(Array.isArray(items) ? items : []);
          }
        })
        .catch(() => {
          if (!cancelled) setRemoteSearchGames([]);
        })
        .finally(() => {
          if (!cancelled) setIsSearchingGlobal(false);
        });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, genreFilter]);

  // Load MOTHERLAND friends strip softly if signed in
  useEffect(() => {
    if (!currentUser) {
      setFriendsList([]);
      return;
    }
    api
      .getFriendsData()
      .then((res) => {
        const list = Array.isArray(res?.friends) ? res.friends : [];
        setFriendsList(
          list.slice(0, 14).map((f: any) => ({
            id: String(f.id),
            displayName: String(f.displayName || f.username || 'Friend'),
            username: String(f.username || ''),
            avatar: String(f.avatar || ''),
          }))
        );
      })
      .catch(() => {});
  }, [currentUser]);

  const loadVoiceRooms = useCallback(async () => {
    if (activeTab !== 'connect') return;
    try {
      const res = await api.getVoiceRooms();
      setVoiceRooms(res.rooms || []);
    } catch {
      // ignore offline
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'connect') {
      void loadVoiceRooms();
    }
  }, [activeTab, loadVoiceRooms]);

  useEffect(() => {
    return subscribeSpyEvents((evt) => {
      if (evt.type === 'voice:invite' && evt.roomId) {
        setInviteToast({
          kind: 'voice',
          roomId: String(evt.roomId),
          roomCode: String(evt.roomCode || ''),
          roomTitle: String(evt.roomTitle || 'Voice Room'),
          fromUserName: String(evt.fromUserName || 'Friend'),
        });
      }
    });
  }, [subscribeSpyEvents]);

  // Hero Spotlight Carousel List
  const heroExperiences = useMemo(
    () => externalGames.filter((g) => g.featuredHero).slice(0, 5),
    [externalGames]
  );

  useEffect(() => {
    if (heroExperiences.length <= 1 || activeExternalGame || activeRobloxLaunch) return;
    const id = window.setInterval(() => {
      setHeroIndex((i) => (i + 1) % heroExperiences.length);
    }, 6500);
    return () => window.clearInterval(id);
  }, [heroExperiences.length, activeExternalGame, activeRobloxLaunch]);

  const toggleFavorite = useCallback((gameId: string) => {
    setFavoriteIds((prev) => {
      const exists = prev.includes(gameId);
      const next = exists ? prev.filter((id) => id !== gameId) : [gameId, ...prev];
      persistFavoriteGameIds(next);
      return next;
    });
  }, []);

  const enterLandscapeGameMode = useCallback(() => {
    try {
      const rootEl = document.documentElement as any;
      if (!document.fullscreenElement) {
        const req = rootEl.requestFullscreen?.() || rootEl.webkitRequestFullscreen?.();
        if (req && typeof req.then === 'function') {
          void req
            .then(() => {
              setIsFullscreenStage(true);
              const orient = screen.orientation as any;
              void orient?.lock?.('landscape').catch(() => {});
            })
            .catch(() => {
              const orient = screen.orientation as any;
              void orient?.lock?.('landscape').catch(() => {});
            });
          return;
        }
      }
      const orient = screen.orientation as any;
      void orient?.lock?.('landscape').catch(() => {});
    } catch {
      // CSS 90deg fallback still handles rotation cleanly
    }
  }, []);

  const exitLandscapeGameMode = useCallback(() => {
    try {
      const orient = screen.orientation as any;
      orient?.unlock?.();
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // ignore
    }
    setIsFullscreenStage(false);
  }, []);

  const handlePlayExternalGame = useCallback(
    (game: ExternalGameEntry) => {
      const wantsLandscape = getGameOrientation(game) === 'landscape';
      setStagePreferLandscape(wantsLandscape);
      if (wantsLandscape) {
        enterLandscapeGameMode();
      }
      recordLocalGameCenterPlayed(game.id, game.title, game.genreLabel);
      loadServerlessOverview();
      setSelectedExternalGame(null);
      setIframeLoaded(false);
      setIframeReloadKey((k) => k + 1);
      setGameMessengerOpen(false);
      setGameMessengerUnread(0);
      setActiveExternalGame(game);
    },
    [enterLandscapeGameMode, loadServerlessOverview]
  );

  const handleLaunchRobloxWorld = useCallback(
    (worldId: RobloxWorldId, squidStage?: SquidStageId) => {
      enterLandscapeGameMode();
      const meta = robloxOriginals.find((g) => g.id === worldId);
      if (meta) {
        recordLocalGameCenterPlayed(worldId, meta.name, squidStage || 'serverless_3d');
        loadServerlessOverview();
      }
      setActiveRobloxLaunch({ worldId, squidStage });
    },
    [robloxOriginals, enterLandscapeGameMode, loadServerlessOverview]
  );

  const handleLaunchCustomGame = useCallback(
    (def: CustomGameDefinition) => {
      enterLandscapeGameMode();
      recordLocalGameCenterPlayed(def.id, def.title, 'custom_3d');
      loadServerlessOverview();
      setActiveRobloxLaunch({ worldId: def.id, customGameDef: def });
    },
    [enterLandscapeGameMode, loadServerlessOverview]
  );

  const handleLaunchLiveSpy = useCallback(
    (cap: LiveSpyCapacity) => {
      if (!currentUser) {
        onRequireAuth();
        return;
      }
      recordLocalGameCenterPlayed('live_spy', "Who's The Spy 3D", `${cap}p_lounge`);
      loadServerlessOverview();
      setActiveLiveSpyCap(cap);
    },
    [currentUser, onRequireAuth, loadServerlessOverview]
  );

  const handleShareGame = useCallback(async (game: ExternalGameEntry) => {
    const shareText = `Play ${game.title} with me on MOTHERLAND Games! ${game.playUrl}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: game.title, text: shareText });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
      }
      setCopiedGameNotice(`Copied invite for ${game.title}`);
      window.setTimeout(() => setCopiedGameNotice(null), 2200);
    } catch {
      // cancelled share
    }
  }, []);

  const handleCreateVoiceRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setRoomActionError('');
    try {
      const res = await api.createVoiceRoom({
        title: newVoiceTitle.trim() || `${currentUser.displayName}'s Squad Lounge`,
        topic: newVoiceTopic.trim(),
        coverTheme: newVoiceTheme,
        isPrivate: newVoicePrivate,
        password: newVoicePassword.trim() || undefined,
      });
      setShowCreateVoiceModal(false);
      setNewVoiceTitle('');
      setNewVoicePassword('');
      setActiveVoiceRoom(res.room);
      void loadVoiceRooms();
    } catch (err: any) {
      setRoomActionError(err?.message || 'Unable to create Voice Room');
    }
  };

  const handleJoinVoiceRoom = async (opts: {
    roomId?: string;
    roomCode?: string;
    password?: string;
  }) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setRoomActionError('');
    try {
      const res = await api.joinVoiceRoom(opts);
      setJoinPasswordPrompt(null);
      setJoinPassText('');
      setActiveVoiceRoom(res.room);
      setActiveTab('connect');
    } catch (err: any) {
      const msg = String(err?.message || 'Unable to join voice room');
      if (msg.toLowerCase().includes('password') && !opts.password) {
        setJoinPasswordPrompt({
          kind: 'voice',
          roomId: opts.roomId,
          roomCode: opts.roomCode,
          title: opts.roomCode || 'Locked Voice Room',
        });
      } else {
        setRoomActionError(msg);
      }
    }
  };

  // Filtered External Games (Global Search + Genre + Highest-Quality First Order)
  const filteredExternalGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const localMatches = externalGames.filter((g) => {
      if (genreFilter === 'favorites' && !favoriteIds.includes(g.id)) return false;
      if (
        genreFilter !== 'all' &&
        genreFilter !== 'originals' &&
        genreFilter !== 'favorites' &&
        g.category !== genreFilter
      ) {
        return false;
      }
      if (!q) return true;
      const hay = `${g.title} ${g.creator} ${g.genreLabel} ${g.description} ${g.tags.join(' ')}`.toLowerCase();
      return q.split(/\s+/).every((tok) => hay.includes(tok));
    });

    const sortByQuality = (list: ExternalGameEntry[]) =>
      [...list].sort(
        (a, b) =>
          b.rankScore - a.rankScore ||
          b.ratingPct - a.ratingPct ||
          b.activePlayersSort - a.activePlayersSort
      );

    if (!q || remoteSearchGames.length === 0) {
      return sortByQuality(localMatches);
    }

    const byUrl = new Map<string, ExternalGameEntry>();
    for (const g of localMatches) {
      byUrl.set(g.playUrl, g);
    }
    for (const g of remoteSearchGames) {
      if (
        genreFilter !== 'all' &&
        genreFilter !== 'originals' &&
        genreFilter !== 'favorites' &&
        g.category !== genreFilter
      ) {
        continue;
      }
      if (genreFilter === 'favorites' && !favoriteIds.includes(g.id)) continue;
      if (!byUrl.has(g.playUrl)) {
        byUrl.set(g.playUrl, g);
      }
    }
    return sortByQuality(Array.from(byUrl.values()));
  }, [externalGames, remoteSearchGames, genreFilter, favoriteIds, searchQuery]);

  // Sequential Genre Sector Buckets (01. Battle Royale -> 02..07), always sorted by highest quality first
  const sectorBuckets = useMemo(() => {
    return GAME_SECTORS.map((sector) => ({
      sector,
      games: externalGames
        .filter((g) => g.category === sector.id)
        .sort(
          (a, b) =>
            b.rankScore - a.rankScore ||
            b.ratingPct - a.ratingPct ||
            b.activePlayersSort - a.activePlayersSort
        ),
    }));
  }, [externalGames]);

  const activeSectorMeta = useMemo(
    () => GAME_SECTORS.find((s) => s.id === genreFilter) || null,
    [genreFilter]
  );

  const sectorIconMap: Record<ExternalGameCategory, React.ComponentType<{ className?: string }>> = {
    battle_royale: Flame,
    shooter_battle: Crosshair,
    multiplayer: Globe,
    ludo_board: Dices,
    racing: Car,
    sports: Trophy,
    action_3d: Gamepad2,
  };

  const readyTasksCount = tasks.filter((t) => t.canClaim).length;

  const markThumbFailed = useCallback((id: string) => {
    setFailedThumbIds((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  }, []);

  // =========================================================================
  // SUB-LAUNCH 1: FULL-SCREEN IN-APP ROBLOX GAME STAGE FOR EXTERNAL GAMES
  // =========================================================================
  if (activeExternalGame) {
    const isFav = favoriteIds.includes(activeExternalGame.id);
    const applyCssRotate90 = stagePreferLandscape && isViewportPortrait;
    return (
      <div
        ref={stageContainerRef}
        className="fixed inset-0 z-[70] bg-black overflow-hidden"
      >
        <div
          data-testid="external-game-stage"
          className={
            applyCssRotate90
              ? 'absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[100dvh] h-[100dvw] rotate-90 bg-[#0B0D10] text-white flex flex-col select-none overflow-hidden'
              : 'absolute inset-0 w-full h-full bg-[#0B0D10] text-white flex flex-col select-none overflow-hidden'
          }
        >
        {/* Roblox-Style Minimal Floating Top Overlay Controls (Replaces Roblox square with MOTHERLAND icon) */}
        <div className="h-11 px-2.5 sm:px-4 bg-[#14161A]/95 border-b border-amber-400/25 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              data-testid="external-game-exit-btn"
              onClick={() => {
                exitLandscapeGameMode();
                setGameMessengerOpen(false);
                setGameMessengerUnread(0);
                setActiveExternalGame(null);
              }}
              className="h-8 px-2.5 rounded-xl ml-glass-icon-dark flex items-center gap-2 shrink-0 transition-colors"
              title="Back to MOTHERLAND Games"
            >
              <MotherlandLogo size={18} showText={false} />
              <ArrowLeft className="w-4 h-4 text-slate-200" />
              <span className="text-xs font-bold text-slate-100 hidden sm:inline">Leave</span>
            </button>

            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-white truncate">
                {activeExternalGame.title}
              </p>
              <p className="text-[10px] text-slate-400 truncate hidden sm:block">
                {activeExternalGame.genreLabel} · {activeExternalGame.creator}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="external-game-rotate-btn"
              onClick={() => {
                setStagePreferLandscape((prev) => {
                  const next = !prev;
                  const orient = screen.orientation as any;
                  if (next) {
                    void orient?.lock?.('landscape').catch(() => {});
                  } else {
                    orient?.unlock?.();
                  }
                  return next;
                });
              }}
              className={`h-8 px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-bold transition-colors ${
                stagePreferLandscape
                  ? 'bg-[#00B06F]/25 border border-[#00B06F]/60 text-[#00E58F]'
                  : 'ml-glass-icon-dark text-slate-200 hover:text-white'
              }`}
              title="Rotate Landscape / Portrait"
              aria-label="Toggle Landscape Rotation"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {stagePreferLandscape ? 'Landscape' : 'Rotate'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => toggleFavorite(activeExternalGame.id)}
              className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                isFav ? 'bg-rose-600/25 border border-rose-400/50 text-rose-400' : 'ml-glass-icon-dark text-slate-200 hover:text-white'
              }`}
              title="Favorite Game"
              aria-label="Favorite Game"
            >
              <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              data-testid="external-game-messenger-btn"
              onClick={() => {
                setGameMessengerOpen((prev) => !prev);
                setGameMessengerUnread(0);
              }}
              className={`relative w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                gameMessengerOpen
                  ? 'bg-[#00B06F] border border-[#00E58F]/60 text-white'
                  : 'ml-glass-icon-dark text-slate-200 hover:text-white'
              }`}
              title="Game Messenger"
              aria-label="Toggle Game Messenger"
            >
              <MessageCircle className="w-4 h-4" />
              {!gameMessengerOpen && gameMessengerUnread > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-[9px] font-black text-white flex items-center justify-center tabular-nums">
                  {gameMessengerUnread > 9 ? '9+' : gameMessengerUnread}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIframeLoaded(false);
                setIframeReloadKey((k) => k + 1);
              }}
              className="w-8 h-8 rounded-xl ml-glass-icon-dark text-slate-200 flex items-center justify-center"
              title="Reload Game"
              aria-label="Reload Game"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                const el = stageContainerRef.current;
                if (!el) return;
                if (!document.fullscreenElement) {
                  void el
                    .requestFullscreen()
                    .then(() => setIsFullscreenStage(true))
                    .catch(() => {});
                } else {
                  void document
                    .exitFullscreen()
                    .then(() => setIsFullscreenStage(false))
                    .catch(() => {});
                }
              }}
              className="w-8 h-8 rounded-xl ml-glass-icon-dark text-slate-200 flex items-center justify-center"
              title="Toggle Fullscreen"
              aria-label="Toggle Fullscreen"
            >
              {isFullscreenStage ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Playable Live Iframe Container */}
        <div className="relative flex-1 w-full bg-[#07090C] overflow-hidden">
          {!iframeLoaded && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#111216]">
              <MotherlandLogo size={52} showText={false} className="animate-pulse" />
              <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
                <Loader2 className="w-4 h-4 text-[#00B06F] animate-spin" />
                <span>Launching {activeExternalGame.title}...</span>
              </div>
              <p className="text-xs text-slate-400">
                {activeExternalGame.isMultiplayer
                  ? 'Connecting directly to global multiplayer match'
                  : 'Loading serverless HTML5 game engine'}
              </p>
            </div>
          )}

          <iframe
            key={`${activeExternalGame.id}_${iframeReloadKey}`}
            src={activeExternalGame.playUrl}
            title={activeExternalGame.title}
            onLoad={() => setIframeLoaded(true)}
            allow="autoplay; fullscreen *; gamepad *; clipboard-write; microphone; accelerometer; gyroscope"
            allowFullScreen
            referrerPolicy="no-referrer"
            className="w-full h-full border-0 block"
          />

          {/* In-Game MOTHERLAND Game Messenger (toggled from top-bar Messenger icon next to Heart) */}
          <GameMessengerOverlay
            gameId={activeExternalGame.id}
            gameTitle={activeExternalGame.title}
            nativeChatZone={getGameNativeChatZone(activeExternalGame)}
            defaultCorner="top-right"
            expanded={gameMessengerOpen}
            onExpandedChange={(open) => {
              setGameMessengerOpen(open);
              if (open) setGameMessengerUnread(0);
            }}
            hideCollapsedDock={true}
            onUnreadCountChange={setGameMessengerUnread}
            currentUser={currentUser}
            sendWsEvent={sendWsEvent}
            subscribeSpyEvents={subscribeSpyEvents}
          />
        </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SUB-LAUNCH 2: PRESERVED SERVERLESS 3D WORLDS, CREATOR STUDIO & LIVE SPY
  // =========================================================================
  if (activeRobloxLaunch) {
    return (
      <Suspense
        fallback={
          <div className="fixed inset-0 z-50 bg-[#111216] text-slate-100 flex flex-col items-center justify-center gap-3">
            <MotherlandLogo size={48} showText={false} className="animate-pulse" />
            <Loader2 className="w-6 h-6 text-[#00B06F] animate-spin" />
            <p className="text-sm font-bold">Launching 3D Experience...</p>
          </div>
        }
      >
        <LazyRobloxGameStage
          worldId={activeRobloxLaunch.worldId}
          customGameDef={activeRobloxLaunch.customGameDef}
          initialSquidStage={activeRobloxLaunch.squidStage}
          currentUser={currentUser}
          sendWsEvent={sendWsEvent}
          subscribeSpyEvents={subscribeSpyEvents}
          onExit={() => {
            exitLandscapeGameMode();
            setActiveRobloxLaunch(null);
            loadServerlessOverview();
          }}
        />
      </Suspense>
    );
  }

  if (studioMode) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#111216] text-white flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 text-[#00B06F] animate-spin" />
            <p className="text-sm font-bold">Opening 3D Creator Studio...</p>
          </div>
        }
      >
        <LazyGameCreatorStudio
          initialDefinition={editingCustomGame}
          currentUser={currentUser}
          onBack={() => {
            setEditingCustomGame(null);
            setStudioMode(false);
          }}
          onRunAndPlay={(def) => handleLaunchCustomGame(def)}
          onPublished={(def) => {
            setCustomGames((prev) => {
              const idx = prev.findIndex((g) => g.id === def.id);
              return idx >= 0 ? prev.map((g, i) => (i === idx ? def : g)) : [def, ...prev];
            });
          }}
        />
      </Suspense>
    );
  }

  if (activeLiveSpyCap && currentUser) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#111216] flex items-center justify-center">
            <Loader2 className="w-8 h-8 text-rose-500 animate-spin" />
          </div>
        }
      >
        <LazyLiveSpyGame
          currentUser={currentUser}
          capacity={activeLiveSpyCap}
          sendWsEvent={sendWsEvent}
          subscribeSpyEvents={subscribeSpyEvents}
          onExit={() => {
            setActiveLiveSpyCap(null);
            loadServerlessOverview();
          }}
        />
      </Suspense>
    );
  }

  // Reusable Roblox Experience Card — clicking immediately launches & auto-rotates landscape games like Free Fire
  const renderRobloxGameCard = (game: ExternalGameEntry, rankNum?: number) => {
    const thumbBroken = failedThumbIds[game.id];
    const isFav = favoriteIds.includes(game.id);
    return (
      <div
        key={game.id}
        data-testid={`roblox-ext-card-${game.id}`}
        onClick={() => handlePlayExternalGame(game)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handlePlayExternalGame(game);
          }
        }}
        className="group cursor-pointer rounded-xl ml-floating-tile bg-[#191B1F]/95 hover:brightness-110 overflow-hidden transition-all flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00B06F]"
      >
        <div className="relative aspect-[16/10] w-full bg-[#232527] overflow-hidden">
          {!thumbBroken && game.thumbnail ? (
            <img
              src={game.thumbnail}
              alt={game.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => markThumbFailed(game.id)}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#1F2430] via-[#17212B] to-[#11151C] flex flex-col items-center justify-center p-2 text-center">
              <Gamepad2 className="w-7 h-7 text-[#00B06F] mb-1" />
              <span className="text-[11px] font-bold text-slate-200 line-clamp-1">
                {game.title}
              </span>
            </div>
          )}

          {typeof rankNum === 'number' && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold text-white tabular-nums">
              #{rankNum}
            </span>
          )}

          <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedExternalGame(game);
              }}
              aria-label={`Details for ${game.title}`}
              title="Details"
              className="w-7 h-7 rounded-lg ml-glass-icon-dark text-slate-200 flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFavorite(game.id);
              }}
              aria-label={isFav ? 'Remove Favorite' : 'Add Favorite'}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-opacity ${
                isFav
                  ? 'bg-rose-600 border border-rose-300/60 text-white opacity-100'
                  : 'ml-glass-icon-dark text-slate-200 opacity-70 sm:opacity-0 group-hover:opacity-100'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>

        <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
          <div>
            <h3 className="text-[13px] font-bold text-[#F2F4F8] leading-snug line-clamp-1">
              {game.title}
            </h3>
            <p className="text-[11px] text-[#9AA1AC] truncate">{game.genreLabel}</p>
          </div>

          <div className="flex items-center justify-between pt-1 text-[11px] text-[#ADB5BD] tabular-nums">
            <span className="inline-flex items-center gap-1">
              <ThumbsUp className="w-3 h-3 text-[#00B06F]" />
              {game.ratingPct}%
            </span>
            <span>{game.activePlayersLabel} Playing</span>
          </div>
        </div>
      </div>
    );
  };

  const renderOriginalsGrid = (rankOffset = 0) => (
    <div
      data-testid="existing-games-grid-3col"
      className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3"
    >
      {robloxOriginals.map((game, idx) => {
        const wid = game.id as RobloxWorldId;
        const isSquid = wid === 'squid_game';
        return (
          <div
            key={game.id}
            data-testid={`roblox-card-${game.id}`}
            className="rounded-xl ml-floating-tile bg-[#191B1F]/95 overflow-hidden flex flex-col justify-between"
          >
            <div>
              <div className="relative aspect-[16/10] w-full bg-[#232527]">
                <img
                  src={ROBLOX_GAME_THUMBNAILS[wid]}
                  alt={game.name}
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold text-white tabular-nums">
                  #{rankOffset + idx + 1}
                </span>
              </div>
              <div className="p-2.5 space-y-1">
                <h3 className="text-xs font-bold text-white line-clamp-1">{game.name}</h3>
                <p className="text-[11px] text-[#9AA1AC] line-clamp-1">Serverless P2P · 3D</p>
              </div>
            </div>
            <div className="px-2.5 pb-2.5">
              <button
                type="button"
                data-testid={`play-roblox-${game.id}`}
                onClick={() =>
                  handleLaunchRobloxWorld(wid, isSquid ? 's1_red_light' : undefined)
                }
                className="w-full h-9 rounded-lg bg-[#00B06F] hover:bg-[#00C87D] text-white text-xs font-bold flex items-center justify-center gap-1"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play</span>
              </button>
            </div>
          </div>
        );
      })}

      {/* Preserved Live Spy 3D Lounge */}
      <div
        data-testid="live-spy-preserved-card"
        className="rounded-xl ml-floating-tile bg-[#191B1F]/95 overflow-hidden flex flex-col justify-between"
      >
        <div>
          <div className="relative aspect-[16/10] w-full bg-[#151822] flex items-center justify-center">
            <LiveSpyEmblem className="w-12 h-12" />
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold text-white tabular-nums">
              #{rankOffset + robloxOriginals.length + 1}
            </span>
          </div>
          <div className="p-2.5 space-y-1">
            <h3 className="text-xs font-bold text-white line-clamp-1">Who&apos;s The Spy 3D</h3>
            <p className="text-[11px] text-[#9AA1AC] line-clamp-1">6P / 8P Live Cam Lounge</p>
          </div>
        </div>
        <div className="px-2.5 pb-2.5 flex gap-1.5">
          <button
            type="button"
            data-testid="play-live-spy-6p"
            onClick={() => handleLaunchLiveSpy(6)}
            className="flex-1 h-9 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1"
          >
            <Video className="w-3.5 h-3.5" />
            <span>6P</span>
          </button>
          <button
            type="button"
            data-testid="play-live-spy-8p"
            onClick={() => handleLaunchLiveSpy(8)}
            className="h-9 px-3 rounded-lg bg-[#23252A] hover:bg-[#2F3239] text-white text-xs font-bold"
          >
            8P
          </button>
        </div>
      </div>
    </div>
  );

  const activeHero = heroExperiences[heroIndex] || externalGames[0];

  // =========================================================================
  // AUTHENTIC ROBLOX APP SHELL (DARK CHARCOAL #111216 + MOTHERLAND ICON)
  // =========================================================================
  return (
    <div
      data-testid="games-hub-view"
      className="min-h-screen bg-[#111216] text-[#F2F4F8] pb-24"
    >
      {showAvatarModal && (
        <AvatarCustomizerModal
          config={avatarConfig}
          onChange={(next) => {
            setAvatarConfig(next);
            saveRobloxAvatar(next);
          }}
          onClose={() => setShowAvatarModal(false)}
        />
      )}

      {showRankings && (
        <RankingsModal
          onClose={() => setShowRankings(false)}
          currentUserId={currentUser?.id}
          onSelectPlayer={(seed) => setPlayerPopupState({ seed })}
        />
      )}

      {walletModalTab && (
        <TasksWalletModal
          initialTab={walletModalTab}
          balance={walletBalance}
          tasks={tasks}
          transactions={transactions}
          isSignedIn={Boolean(currentUser)}
          onRequireAuth={onRequireAuth}
          onUpdated={(nextBal, nextTasks, nextTx) => {
            setWalletBalance(nextBal);
            setTasks(nextTasks);
            if (nextTx) setTransactions(nextTx);
          }}
          onClose={() => setWalletModalTab(null)}
        />
      )}

      {copiedGameNotice && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#00B06F] text-white text-xs font-bold shadow-lg">
          {copiedGameNotice}
        </div>
      )}

      {inviteToast && (
        <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 rounded-2xl bg-[#191B1F] text-white p-3.5 shadow-2xl border border-[#00B06F]/40 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#00B06F]">
              {inviteToast.fromUserName} invited you
            </p>
            <p className="text-xs text-slate-200 truncate">
              Squad Voice Room: {inviteToast.roomTitle}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const t = inviteToast;
                setInviteToast(null);
                void handleJoinVoiceRoom({ roomId: t.roomId });
              }}
              className="px-3 py-1.5 rounded-lg bg-[#00B06F] text-white text-xs font-bold"
            >
              Join
            </button>
            <button
              type="button"
              onClick={() => setInviteToast(null)}
              className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* ROBLOX APP TOP HEADER (WITH MOTHERLAND LOGO REPLACING ROBLOX MARK)  */}
      {/* =================================================================== */}
      <header className="sticky top-0 z-40 bg-[#191B1F]/95 backdrop-blur-md border-b border-amber-400/25 shadow-lg">
        <div className="max-w-[1360px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          {/* Left: Back + MOTHERLAND Gaming Emblem */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="games-hub-back-btn"
              onClick={onBack}
              className="w-10 h-10 rounded-xl ml-glass-icon-dark text-slate-100 flex items-center justify-center transition-colors"
              aria-label="Back to MOTHERLAND Home"
              title="Back to MOTHERLAND"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('home');
                setGenreFilter('all');
                setSearchQuery('');
              }}
              className="flex items-center gap-2 pr-1 text-left"
            >
              <MotherlandLogo size={32} showText={false} />
              <div className="hidden sm:block leading-tight">
                <span className="text-sm font-extrabold tracking-tight text-white block whitespace-nowrap">
                  MOTHERLAND
                </span>
                <span className="text-[10px] font-semibold text-[#9AA1AC] block">
                  {externalGames.length + robloxOriginals.length + 1} Experiences
                </span>
              </div>
            </button>
          </div>

          {/* Desktop Center Nav Links (Roblox Style) */}
          <nav className="hidden lg:flex items-center gap-1 ml-glass-icon-dark p-1 rounded-xl">
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'charts', label: 'Charts' },
                { id: 'connect', label: 'Connect' },
                { id: 'avatar', label: 'Avatar' },
                { id: 'more', label: 'More' },
              ] as Array<{ id: RobloxTab; label: string }>
            ).map((navItem) => (
              <button
                key={navItem.id}
                type="button"
                onClick={() => setActiveTab(navItem.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  activeTab === navItem.id
                    ? 'bg-[#2B2E35] text-white border border-amber-400/35'
                    : 'text-[#9AA1AC] hover:text-white'
                }`}
              >
                {navItem.label}
              </button>
            ))}
          </nav>

          {/* Search Bar (Searches 70+ Games Live) */}
          <div className="flex-1 max-w-md relative">
            <Search className="w-4 h-4 text-[#9AA1AC] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="games-search-input"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value.trim() && activeTab !== 'home' && activeTab !== 'charts') {
                  setActiveTab('home');
                }
              }}
              placeholder="Search 210+ games: Bloxd, Krunker, Ludo, 16 Guti..."
              className="w-full h-9 pl-9 pr-8 rounded-xl bg-[#111216] border border-amber-400/20 focus:border-[#00B06F] text-xs text-white placeholder:text-[#7D8490] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full ml-glass-icon-dark text-slate-300 flex items-center justify-center"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Right: Coins + Avatar / Profile */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setWalletModalTab('wallet')}
              className="h-9 px-2.5 rounded-xl ml-glass-icon-dark flex items-center gap-1.5 text-xs font-bold text-amber-300 tabular-nums"
              title="Coins & Tasks"
            >
              <Coins className="w-4 h-4 text-amber-400" />
              <span>{walletBalance.toLocaleString()}</span>
              {readyTasksCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-[#00B06F] text-white text-[10px] font-bold flex items-center justify-center">
                  {readyTasksCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('more')}
              className="w-9 h-9 rounded-full overflow-hidden ml-glass-icon-dark flex items-center justify-center shrink-0"
              title={currentUser ? currentUser.displayName : 'Player Profile'}
            >
              {currentUser?.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-4 h-4 text-slate-300" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* ACTIVE VOICE ROOM OVERRIDE */}
      {activeTab === 'connect' && activeVoiceRoom && currentUser ? (
        <div className="max-w-[1200px] mx-auto px-3 sm:px-5 pt-4">
          <VoiceRoomStage
            initialRoom={activeVoiceRoom}
            currentUser={currentUser}
            unreadMessagesCount={unreadMessagesCount}
            sendWsEvent={sendWsEvent}
            subscribeSpyEvents={subscribeSpyEvents}
            onOpenMessenger={(tab) => onOpenMessenger?.(tab || 'chats')}
            onSelectPlayer={(seed) => setPlayerPopupState({ seed })}
            onExit={() => {
              setActiveVoiceRoom(null);
              void loadVoiceRooms();
            }}
          />
        </div>
      ) : (
        <main className="max-w-[1360px] mx-auto px-3 sm:px-5 pt-4 space-y-6">
          {/* =============================================================== */}
          {/* TAB 1: ROBLOX HOME FEED                                         */}
          {/* =============================================================== */}
          {activeTab === 'home' && (
            <div className="space-y-6">
              {/* Friends Strip (Roblox "Friends" Row) */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm sm:text-base font-bold text-white">
                    Friends {friendsList.length > 0 ? `(${friendsList.length})` : ''}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onOpenMessenger?.('friends')}
                    className="text-xs font-semibold text-[#ADB5BD] hover:text-white inline-flex items-center gap-0.5"
                  >
                    <span>Find Friends</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1">
                  <button
                    type="button"
                    onClick={() => onOpenMessenger?.('friends')}
                    className="shrink-0 w-16 flex flex-col items-center gap-1 text-center group"
                  >
                    <div className="w-13 h-13 rounded-full ml-glass-icon-dark flex items-center justify-center">
                      <Plus className="w-5 h-5 text-white" />
                    </div>
                    <span className="text-[11px] font-medium text-[#ADB5BD] truncate w-full">
                      Add
                    </span>
                  </button>

                  {friendsList.map((friend) => {
                    const isOnline = Boolean(onlineUsersMap[friend.id]);
                    return (
                      <button
                        key={friend.id}
                        type="button"
                        onClick={() =>
                          setPlayerPopupState({
                            seed: {
                              userId: friend.id,
                              displayName: friend.displayName,
                              username: friend.username,
                              avatar: friend.avatar,
                            },
                          })
                        }
                        className="shrink-0 w-16 flex flex-col items-center gap-1 text-center"
                      >
                        <div className="relative w-13 h-13 rounded-full p-0.5 bg-[#23252A] border border-[#363A42]">
                          <img
                            src={friend.avatar}
                            alt={friend.displayName}
                            className="w-full h-full rounded-full object-cover"
                          />
                          {isOnline && (
                            <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-[#00B06F] border-2 border-[#111216]" />
                          )}
                        </div>
                        <span className="text-[11px] font-medium text-slate-200 truncate w-full">
                          {friend.displayName.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}

                  {friendsList.length === 0 && (
                    <div className="flex items-center gap-3 px-3 py-2 rounded-xl bg-[#191B1F] border border-[#2B2D31]">
                      <Users className="w-4 h-4 text-[#00B06F] shrink-0" />
                      <p className="text-xs text-[#ADB5BD]">
                        {currentUser
                          ? 'Add friends in MOTHERLAND Messenger to invite them to multiplayer matches.'
                          : 'Sign in or jump straight into any global multiplayer arena below.'}
                      </p>
                    </div>
                  )}
                </div>
              </section>

              {/* Two-Column Sector Hub: Persistent Left Sector List + Right Sequential Sectors */}
              <div className="flex items-start gap-2.5 sm:gap-5">
                {/* LEFT SECTOR LIST (Battle Royale First + Separate Genre Sectors) */}
                <aside
                  data-testid="games-sector-sidebar"
                  aria-label="Game Sectors List"
                  className="w-[104px] sm:w-52 lg:w-60 shrink-0 sticky top-16 ml-floating-tile bg-[#191B1F]/95 rounded-2xl p-1.5 sm:p-2.5 space-y-1 max-h-[calc(100dvh-8.5rem)] overflow-y-auto no-scrollbar"
                >
                  <div className="px-2 py-1.5 border-b border-[#2B2D31] mb-1">
                    <p className="text-[11px] sm:text-xs font-extrabold text-white tracking-tight truncate">
                      Sectors · সেক্টর
                    </p>
                  </div>

                  {/* All Sectors */}
                  <button
                    type="button"
                    data-testid="sector-nav-all"
                    onClick={() => {
                      setGenreFilter('all');
                      setSearchQuery('');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`w-full text-left px-2 sm:px-2.5 py-2 rounded-xl flex items-center justify-between gap-1.5 transition-colors ${
                      genreFilter === 'all' && !searchQuery.trim()
                        ? 'bg-[#00B06F] text-white'
                        : 'text-[#C4C9D2] hover:bg-[#23252A] hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <div className="min-w-0">
                        <span className="block text-[11px] sm:text-xs font-bold truncate">
                          <span className="sm:hidden">All</span>
                          <span className="hidden sm:inline">All Sectors</span>
                        </span>
                        <span className="block text-[9px] sm:text-[10px] opacity-80 truncate">
                          সব গেম
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold tabular-nums shrink-0 opacity-90">
                      {externalGames.length + robloxOriginals.length + 1}
                    </span>
                  </button>

                  {/* Numbered Genre Sectors (01. Battle Royale -> 07. Action 3D) */}
                  {sectorBuckets.map(({ sector, games }) => {
                    const Icon = sectorIconMap[sector.id];
                    const active = genreFilter === sector.id;
                    return (
                      <button
                        key={sector.id}
                        type="button"
                        data-testid={`sector-nav-${sector.id}`}
                        onClick={() => {
                          setGenreFilter(sector.id);
                          setSearchQuery('');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={`w-full text-left px-2 sm:px-2.5 py-2 rounded-xl flex items-center justify-between gap-1.5 transition-colors ${
                          active
                            ? 'bg-[#00B06F] text-white'
                            : 'text-[#C4C9D2] hover:bg-[#23252A] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              !active && sector.id === 'battle_royale' ? 'text-amber-400' : ''
                            }`}
                          />
                          <div className="min-w-0">
                            <span className="block text-[11px] sm:text-xs font-bold truncate">
                              <span className="sm:hidden">
                                {sector.order}. {sector.shortLabel}
                              </span>
                              <span className="hidden sm:inline">
                                0{sector.order}. {sector.label}
                              </span>
                            </span>
                            <span className="block text-[9px] sm:text-[10px] opacity-80 truncate">
                              {sector.bnLabel}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold tabular-nums shrink-0 opacity-90">
                          {games.length}
                        </span>
                      </button>
                    );
                  })}

                  {/* 08. MOTHERLAND 3D Originals */}
                  <button
                    type="button"
                    data-testid="sector-nav-originals"
                    onClick={() => {
                      setGenreFilter('originals');
                      setSearchQuery('');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`w-full text-left px-2 sm:px-2.5 py-2 rounded-xl flex items-center justify-between gap-1.5 transition-colors ${
                      genreFilter === 'originals'
                        ? 'bg-[#00B06F] text-white'
                        : 'text-[#C4C9D2] hover:bg-[#23252A] hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <div className="min-w-0">
                        <span className="block text-[11px] sm:text-xs font-bold truncate">
                          <span className="sm:hidden">8. 3D Worlds</span>
                          <span className="hidden sm:inline">08. MOTHERLAND 3D</span>
                        </span>
                        <span className="block text-[9px] sm:text-[10px] opacity-80 truncate">
                          মাদারল্যান্ড ৩ডি
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold tabular-nums shrink-0 opacity-90">
                      {robloxOriginals.length + 1}
                    </span>
                  </button>

                  {/* Favorites */}
                  <button
                    type="button"
                    data-testid="sector-nav-favorites"
                    onClick={() => {
                      setGenreFilter('favorites');
                      setSearchQuery('');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`w-full text-left px-2 sm:px-2.5 py-2 rounded-xl flex items-center justify-between gap-1.5 transition-colors ${
                      genreFilter === 'favorites'
                        ? 'bg-[#00B06F] text-white'
                        : 'text-[#C4C9D2] hover:bg-[#23252A] hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      <Heart className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                      <div className="min-w-0">
                        <span className="block text-[11px] sm:text-xs font-bold truncate">
                          Favorites
                        </span>
                        <span className="block text-[9px] sm:text-[10px] opacity-80 truncate">
                          পছন্দের গেম
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold tabular-nums shrink-0 opacity-90">
                      {favoriteIds.length}
                    </span>
                  </button>
                </aside>

                {/* RIGHT MAIN COLUMN: SEQUENTIAL SECTOR CONTENT */}
                <div className="flex-1 min-w-0 space-y-6">
                  {searchQuery.trim() ? (
                    <section className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h2 className="text-base sm:text-lg font-bold text-white">
                            Results for &quot;{searchQuery.trim()}&quot; ({filteredExternalGames.length})
                          </h2>
                          {isSearchingGlobal && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00B06F]">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Global search...
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setGenreFilter('all');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#23252A] hover:bg-[#2F3239] text-xs font-semibold text-white"
                        >
                          Clear Search
                        </button>
                      </div>

                      {filteredExternalGames.length === 0 ? (
                        isSearchingGlobal ? (
                          <div className="rounded-2xl bg-[#191B1F] border border-[#2B2D31] py-12 px-4 text-center space-y-2">
                            <Loader2 className="w-8 h-8 text-[#00B06F] animate-spin mx-auto" />
                            <p className="text-sm font-bold text-white">Searching worldwide games...</p>
                          </div>
                        ) : (
                          <div className="rounded-2xl bg-[#191B1F] border border-[#2B2D31] py-12 px-4 text-center space-y-2">
                            <Gamepad2 className="w-9 h-9 text-[#9AA1AC] mx-auto" />
                            <p className="text-sm font-bold text-white">No matching games found</p>
                            <p className="text-xs text-[#9AA1AC]">
                              Try searching ZombsRoyale, Bloxd, Krunker, Smash Karts, Ludo, or 16 Guti.
                            </p>
                          </div>
                        )
                      ) : (
                        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3">
                          {filteredExternalGames.map((game, idx) => renderRobloxGameCard(game, idx + 1))}
                        </div>
                      )}
                    </section>
                  ) : genreFilter === 'originals' ? (
                    <section data-testid="home-sector-originals" className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2B2D31]">
                        <div>
                          <h2 className="text-base sm:text-lg font-bold text-white">
                            08. MOTHERLAND 3D Originals · মাদারল্যান্ড ৩ডি ({robloxOriginals.length + 1})
                          </h2>
                          <p className="text-xs text-[#9AA1AC]">
                            Serverless P2P 3D arenas, Squid Survival &amp; creator worlds
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomGame(null);
                              setStudioMode(true);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#23252A] hover:bg-[#2F3239] border border-[#32363E] text-xs font-bold text-white inline-flex items-center gap-1.5"
                          >
                            <Hammer className="w-3.5 h-3.5 text-[#00B06F]" />
                            <span>3D Studio</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setGenreFilter('all')}
                            className="px-3 py-1.5 rounded-lg bg-[#23252A] hover:bg-[#2F3239] text-xs font-semibold text-white"
                          >
                            All Sectors
                          </button>
                        </div>
                      </div>
                      {renderOriginalsGrid(0)}
                    </section>
                  ) : genreFilter !== 'all' ? (
                    <section
                      data-testid={`home-sector-${genreFilter}`}
                      className="space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2B2D31]">
                        <div>
                          <h2 className="text-base sm:text-lg font-bold text-white">
                            {activeSectorMeta
                              ? `0${activeSectorMeta.order}. ${activeSectorMeta.label} · ${activeSectorMeta.bnLabel}`
                              : 'Favorites · পছন্দের গেম'}{' '}
                            ({filteredExternalGames.length})
                          </h2>
                          <p className="text-xs text-[#9AA1AC]">
                            {activeSectorMeta
                              ? activeSectorMeta.subtitle
                              : 'Your saved favorite games ready to launch'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setGenreFilter('all')}
                          className="px-3 py-1.5 rounded-lg bg-[#23252A] hover:bg-[#2F3239] text-xs font-semibold text-white"
                        >
                          All Sectors
                        </button>
                      </div>

                      {filteredExternalGames.length === 0 ? (
                        <div className="rounded-2xl bg-[#191B1F] border border-[#2B2D31] py-12 px-4 text-center space-y-2">
                          <Heart className="w-9 h-9 text-[#9AA1AC] mx-auto" />
                          <p className="text-sm font-bold text-white">No games in this sector yet</p>
                          <p className="text-xs text-[#9AA1AC]">
                            Tap the heart icon on any game to save it to Favorites.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3">
                          {filteredExternalGames.map((game, idx) => renderRobloxGameCard(game, idx + 1))}
                        </div>
                      )}
                    </section>
                  ) : (
                    <>
                      {/* Featured Roblox-Style Hero Banner */}
                      {activeHero && (
                        <section className="relative rounded-2xl overflow-hidden ml-floating-tile bg-[#191B1F]/95">
                          <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                            <div className="lg:col-span-7 relative aspect-[16/9] lg:aspect-auto lg:min-h-[240px] bg-[#232527]">
                              <img
                                src={activeHero.thumbnail}
                                alt={activeHero.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-[#191B1F] via-[#191B1F]/35 to-transparent" />
                            </div>

                            <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-between gap-4">
                              <div className="space-y-2">
                                <p className="text-xs font-semibold text-[#00B06F]">
                                  Featured Experience · {activeHero.genreLabel}
                                </p>
                                <h1 className="text-lg sm:text-2xl font-extrabold text-white tracking-tight">
                                  {activeHero.title}
                                </h1>
                                <p className="text-xs sm:text-sm text-[#ADB5BD] line-clamp-3">
                                  {activeHero.description}
                                </p>
                                <div className="flex items-center gap-3 text-xs text-[#ADB5BD] tabular-nums pt-1">
                                  <span className="inline-flex items-center gap-1 text-white font-semibold">
                                    <ThumbsUp className="w-3.5 h-3.5 text-[#00B06F]" />
                                    {activeHero.ratingPct}% Upvoted
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{activeHero.activePlayersLabel} Playing Now</span>
                                </div>
                              </div>

                              <div className="space-y-3">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    data-testid="hero-play-btn"
                                    onClick={() => handlePlayExternalGame(activeHero)}
                                    className="flex-1 h-10 rounded-xl bg-[#00B06F] hover:bg-[#00C87D] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                                  >
                                    <Play className="w-4 h-4 fill-current" />
                                    <span>Play Now</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedExternalGame(activeHero)}
                                    className="h-10 px-4 rounded-xl bg-[#23252A] hover:bg-[#2F3239] border border-[#32363E] text-xs font-bold text-white"
                                  >
                                    Details
                                  </button>
                                </div>

                                {/* Hero Dots Switcher */}
                                <div className="flex items-center gap-1.5">
                                  {heroExperiences.map((h, idx) => (
                                    <button
                                      key={h.id}
                                      type="button"
                                      onClick={() => setHeroIndex(idx)}
                                      aria-label={`Preview ${h.title}`}
                                      className={`h-1.5 rounded-full transition-all ${
                                        idx === heroIndex
                                          ? 'w-7 bg-[#00B06F]'
                                          : 'w-2 bg-[#32363E] hover:bg-[#494E58]'
                                      }`}
                                    />
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        </section>
                      )}

                      {/* Continue Playing */}
                      {recentlyPlayed.length > 0 && (
                        <section className="space-y-2.5">
                          <h2 className="text-base sm:text-lg font-bold text-white">Continue</h2>
                          <div className="grid grid-flow-col auto-cols-[158px] sm:auto-cols-[188px] gap-3 overflow-x-auto no-scrollbar pb-1">
                            {recentlyPlayed.slice(0, 12).map((rp) => {
                              const ext = externalGames.find((e) => e.id === rp.gameId);
                              if (ext) return renderRobloxGameCard(ext);
                              const art = ROBLOX_GAME_THUMBNAILS[rp.gameId as RobloxWorldId];
                              return (
                                <button
                                  key={rp.gameId}
                                  type="button"
                                  onClick={() => {
                                    if (rp.gameId === 'live_spy') handleLaunchLiveSpy(6);
                                    else if (ROBLOX_WORLD_ID_SET.has(rp.gameId))
                                      handleLaunchRobloxWorld(rp.gameId as RobloxWorldId);
                                    else {
                                      const cg = customGames.find((g) => g.id === rp.gameId);
                                      if (cg) handleLaunchCustomGame(cg);
                                    }
                                  }}
                                  className="rounded-xl bg-[#191B1F] hover:bg-[#23252A] border border-[#2B2D31] overflow-hidden text-left"
                                >
                                  <div className="aspect-[16/10] w-full bg-[#232527]">
                                    {art ? (
                                      <img
                                        src={art}
                                        alt={rp.title}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : rp.gameId === 'live_spy' ? (
                                      <div className="w-full h-full flex items-center justify-center">
                                        <LiveSpyEmblem className="w-12 h-12" />
                                      </div>
                                    ) : (
                                      <img
                                        src={CUSTOM_GAME_THUMBNAIL}
                                        alt={rp.title}
                                        className="w-full h-full object-cover"
                                      />
                                    )}
                                  </div>
                                  <div className="p-2.5">
                                    <p className="text-xs font-bold text-white truncate">
                                      {rp.title}
                                    </p>
                                    <p className="text-[11px] text-[#9AA1AC] truncate">Resume</p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </section>
                      )}

                      {/* DEDICATED SEQUENTIAL SECTORS (01. Battle Royale -> 07. 3D Action) */}
                      {sectorBuckets.map(({ sector, games }) => {
                        if (games.length === 0) return null;
                        const Icon = sectorIconMap[sector.id];
                        return (
                          <section
                            key={sector.id}
                            data-testid={`home-sector-${sector.id}`}
                            className="space-y-3 pt-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2B2D31]">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-8 h-8 rounded-xl ml-glass-icon-dark flex items-center justify-center shrink-0">
                                  <Icon
                                    className={`w-4 h-4 ${
                                      sector.id === 'battle_royale'
                                        ? 'text-amber-400'
                                        : 'text-[#00B06F]'
                                    }`}
                                  />
                                </div>
                                <div className="min-w-0">
                                  <h2 className="text-sm sm:text-lg font-extrabold text-white tracking-tight truncate">
                                    0{sector.order}. {sector.label} · {sector.bnLabel} ({games.length})
                                  </h2>
                                  <p className="text-[11px] sm:text-xs text-[#9AA1AC] truncate">
                                    {sector.subtitle}
                                  </p>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setGenreFilter(sector.id);
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="px-2.5 py-1 rounded-lg ml-glass-icon-dark text-xs font-semibold text-[#ADB5BD] hover:text-white inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap"
                              >
                                <span>Focus Sector</span>
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3">
                              {games.map((game, idx) => renderRobloxGameCard(game, idx + 1))}
                            </div>
                          </section>
                        );
                      })}

                      {/* 08. MOTHERLAND 3D Originals */}
                      <section data-testid="home-sector-originals" className="space-y-3 pt-1">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2B2D31]">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-8 h-8 rounded-xl ml-glass-icon-dark flex items-center justify-center shrink-0">
                              <Sparkles className="w-4 h-4 text-[#00B06F]" />
                            </div>
                            <div className="min-w-0">
                              <h2 className="text-sm sm:text-lg font-extrabold text-white truncate">
                                08. MOTHERLAND 3D Originals · মাদারল্যান্ড ৩ডি ({robloxOriginals.length + 1})
                              </h2>
                              <p className="text-[11px] sm:text-xs text-[#9AA1AC] truncate">
                                Serverless P2P 3D arenas &amp; creator worlds
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomGame(null);
                              setStudioMode(true);
                            }}
                            className="px-3 py-1.5 rounded-lg ml-glass-icon-dark text-xs font-bold text-white inline-flex items-center gap-1.5 shrink-0"
                          >
                            <Hammer className="w-3.5 h-3.5 text-[#00B06F]" />
                            <span>3D Studio</span>
                          </button>
                        </div>

                        {renderOriginalsGrid(0)}
                      </section>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: CHARTS (TOP RANKED #1..#211+ LEADERBOARD)                */}
          {/* =============================================================== */}
          {activeTab === 'charts' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h1 className="text-xl font-extrabold text-white">
                    Top Charts ({filteredExternalGames.length} Games)
                  </h1>
                  <p className="text-xs text-[#9AA1AC]">
                    Ranked sequentially by sector — Battle Royale, FPS, Multiplayer, Ludo, 16 Guti &amp; Racing
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRankings(true)}
                  className="h-9 px-3.5 rounded-xl ml-glass-icon-dark text-xs font-bold text-amber-300 inline-flex items-center gap-1.5 self-start"
                >
                  <Trophy className="w-4 h-4" />
                  <span>Player Leaderboard</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {(
                  [
                    { id: 'all', label: `All (${externalGames.length})` },
                    ...GAME_SECTORS.map((s) => ({
                      id: s.id as GenreFilter,
                      label: `${s.order}. ${s.label}`,
                    })),
                    { id: 'favorites', label: `Favorites (${favoriteIds.length})` },
                  ] as Array<{ id: GenreFilter; label: string }>
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setGenreFilter(chip.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                      genreFilter === chip.id
                        ? 'bg-white text-[#111216]'
                        : 'ml-glass-icon-dark text-[#ADB5BD] hover:text-white'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {filteredExternalGames.map((game, idx) => renderRobloxGameCard(game, idx + 1))}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: CONNECT (FRIENDS + SQUAD VOICE ROOMS + MESSENGER)        */}
          {/* =============================================================== */}
          {activeTab === 'connect' && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#191B1F] border border-[#2B2D31] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-1 text-center sm:text-left">
                  <h1 className="text-xl font-extrabold text-white">Squad Connect & Voice</h1>
                  <p className="text-xs text-[#ADB5BD]">
                    Talk with friends on voice rooms or jump into MOTHERLAND Messenger while gaming.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="create-voice-room-btn"
                    onClick={() => {
                      if (!currentUser) onRequireAuth();
                      else setShowCreateVoiceModal(true);
                    }}
                    className="h-10 px-4 rounded-xl bg-[#00B06F] hover:bg-[#00C87D] text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Create Voice Room</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenMessenger?.('chats')}
                    className="h-10 px-4 rounded-xl bg-[#23252A] hover:bg-[#2F3239] border border-[#32363E] text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Chats ({unreadMessagesCount})</span>
                  </button>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!voiceJoinCode.trim()) return;
                  void handleJoinVoiceRoom({ roomCode: voiceJoinCode.trim() });
                }}
                className="flex gap-2 bg-[#191B1F] p-3 rounded-2xl border border-[#2B2D31]"
              >
                <input
                  type="text"
                  value={voiceJoinCode}
                  onChange={(e) => setVoiceJoinCode(e.target.value.toUpperCase())}
                  placeholder="Enter Squad Voice Code (e.g. VR-123456)..."
                  className="flex-1 h-10 rounded-xl bg-[#111216] border border-[#2E3138] px-3 text-xs font-bold text-white uppercase focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-white text-[#111216] text-xs font-bold"
                >
                  Join
                </button>
              </form>

              {roomActionError && (
                <p className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs font-semibold text-rose-200">
                  {roomActionError}
                </p>
              )}

              {voiceRooms.length === 0 ? (
                <div className="py-12 px-4 text-center rounded-2xl bg-[#191B1F] border border-[#2B2D31] space-y-2">
                  <Mic className="w-9 h-9 text-[#00B06F] mx-auto" />
                  <h3 className="text-sm font-bold text-white">No Active Squad Voice Rooms</h3>
                  <p className="text-xs text-[#9AA1AC] max-w-sm mx-auto">
                    Create a room above to voice-chat with friends while playing Ludo, 16 Guti, or Bloxd.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {voiceRooms.map((vr) => (
                    <div
                      key={vr.roomId}
                      className="rounded-2xl bg-[#191B1F] border border-[#2B2D31] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={vr.ownerAvatar}
                            alt={vr.ownerName}
                            className="w-11 h-11 rounded-xl object-cover shrink-0"
                          />
                          <div className="min-w-0">
                            <h3 className="text-sm font-bold text-white truncate">{vr.title}</h3>
                            <p className="text-xs text-[#9AA1AC] truncate">{vr.topic}</p>
                            <p className="text-[11px] font-semibold text-[#00B06F] mt-0.5">
                              {vr.ownerName} · {vr.roomCode}
                            </p>
                          </div>
                        </div>
                        {vr.hasPassword && <Lock className="w-4 h-4 text-amber-400 shrink-0" />}
                      </div>

                      <div className="pt-2 border-t border-[#2B2D31] flex items-center justify-between">
                        <span className="text-xs text-[#ADB5BD] tabular-nums">
                          {vr.speakerCount}/{vr.maxSpeakers} Mics · {vr.participantCount} Online
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleJoinVoiceRoom({ roomId: vr.roomId })}
                          className="h-9 px-4 rounded-lg bg-[#00B06F] hover:bg-[#00C87D] text-white text-xs font-bold"
                        >
                          Enter
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 4: AVATAR & CUSTOM 3D STUDIO                                */}
          {/* =============================================================== */}
          {activeTab === 'avatar' && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#191B1F] border border-[#2B2D31] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="space-y-1 text-center sm:text-left">
                  <h1 className="text-xl font-extrabold text-white">3D Avatar & Studio</h1>
                  <p className="text-xs text-[#ADB5BD]">
                    Customize your blocky 3D character or build custom worlds locally (serverless).
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAvatarModal(true)}
                    className="h-10 px-4 rounded-xl bg-[#00B06F] hover:bg-[#00C87D] text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <UserCog className="w-4 h-4" />
                    <span>Customize 3D Avatar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCustomGame(null);
                      setStudioMode(true);
                    }}
                    className="h-10 px-4 rounded-xl bg-[#23252A] hover:bg-[#2F3239] border border-[#32363E] text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Hammer className="w-4 h-4 text-amber-400" />
                    <span>Open 3D Builder</span>
                  </button>
                </div>
              </div>

              {customGames.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="text-base font-bold text-white">
                    My Custom 3D Creations ({customGames.length})
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {customGames.map((cg) => (
                      <div
                        key={cg.id}
                        className="rounded-xl bg-[#191B1F] border border-[#2B2D31] overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          <div className="relative aspect-[16/10] w-full bg-[#232527]">
                            <img
                              src={CUSTOM_GAME_THUMBNAIL}
                              alt={cg.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="p-2.5">
                            <h3 className="text-xs font-bold text-white truncate">{cg.title}</h3>
                            <p className="text-[11px] text-[#9AA1AC] truncate">
                              {cg.objects.length} Objects · Local Save
                            </p>
                          </div>
                        </div>
                        <div className="px-2.5 pb-2.5 flex items-center justify-between gap-1.5">
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCustomGame(cg);
                                setStudioMode(true);
                              }}
                              className="p-2 rounded-lg bg-[#23252A] text-slate-200"
                              aria-label="Edit custom world"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCustomGames(removeLocalCustomGame(cg.id));
                              }}
                              className="p-2 rounded-lg bg-rose-950/60 text-rose-300"
                              aria-label="Delete custom world"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleLaunchCustomGame(cg)}
                            className="h-8 px-3.5 rounded-lg bg-[#00B06F] text-white text-xs font-bold"
                          >
                            Play
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 5: MORE (PROFILE, EXPLORE PLAYERS, WALLET, TASKS)           */}
          {/* =============================================================== */}
          {activeTab === 'more' && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#191B1F] border border-[#2B2D31] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  {currentUser?.avatar ? (
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.displayName}
                      className="w-16 h-16 rounded-2xl object-cover border-2 border-[#00B06F]"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-[#23252A] flex items-center justify-center">
                      <MotherlandLogo size={38} showText={false} />
                    </div>
                  )}
                  <div>
                    <h2 className="text-lg font-extrabold text-white">
                      {currentUser ? currentUser.displayName : 'MOTHERLAND Player'}
                    </h2>
                    <p className="text-xs text-[#9AA1AC]">
                      {currentUser ? `@${currentUser.username}` : 'Serverless Local Profile'}
                    </p>
                    <div className="flex items-center gap-3 mt-1.5 text-xs font-bold tabular-nums">
                      <span className="text-amber-300">{walletBalance.toLocaleString()} Coins</span>
                      <span className="text-[#00B06F]">{matchesWon} Wins</span>
                      <span className="text-[#ADB5BD]">{matchesPlayed} Played</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setWalletModalTab('tasks')}
                    className="h-10 px-4 rounded-xl bg-[#00B06F] text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Gift className="w-4 h-4" />
                    <span>Daily Quests ({readyTasksCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalletModalTab('wallet')}
                    className="h-10 px-4 rounded-xl bg-[#23252A] text-amber-300 border border-[#32363E] text-xs font-bold flex items-center gap-1.5"
                  >
                    <Coins className="w-4 h-4" />
                    <span>Wallet</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRankings(true)}
                    className="h-10 px-4 rounded-xl bg-[#23252A] text-white border border-[#32363E] text-xs font-bold flex items-center gap-1.5"
                  >
                    <Award className="w-4 h-4" />
                    <span>Rankings</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-white text-slate-900 p-3 sm:p-4">
                <ExplorePlayersTab
                  currentUser={currentUser}
                  onRequireAuth={onRequireAuth}
                  onOpenChatWithUser={(uid) => onOpenChatWithUser?.(uid)}
                  onJoinVoiceRoomId={(rid) => void handleJoinVoiceRoom({ roomId: rid })}
                  onJoinGameRoomId={() => setActiveTab('home')}
                  onSelectPlayer={(seed) => setPlayerPopupState({ seed })}
                />
              </div>
            </div>
          )}
        </main>
      )}

      {/* =================================================================== */}
      {/* ROBLOX EXPERIENCE DETAIL MODAL SHEET                                */}
      {/* =================================================================== */}
      {selectedExternalGame && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setSelectedExternalGame(null)}
        >
          <div
            data-testid="roblox-detail-modal"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#191B1F] border border-[#2E3138] text-white shadow-2xl"
          >
            <div className="relative aspect-[16/9] w-full bg-[#232527]">
              {!failedThumbIds[selectedExternalGame.id] ? (
                <img
                  src={selectedExternalGame.thumbnail}
                  alt={selectedExternalGame.title}
                  referrerPolicy="no-referrer"
                  onError={() => markThumbFailed(selectedExternalGame.id)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-[#1F2430]">
                  <Gamepad2 className="w-12 h-12 text-[#00B06F]" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#191B1F] via-transparent to-black/30" />
              <button
                type="button"
                onClick={() => setSelectedExternalGame(null)}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center"
                aria-label="Close Details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                  {selectedExternalGame.title}
                </h2>
                <p className="text-xs text-[#ADB5BD]">
                  By {selectedExternalGame.creator} · {selectedExternalGame.genreLabel}
                </p>
              </div>

              {/* Signature Roblox Full-Width Green Play CTA */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  data-testid="detail-modal-play-btn"
                  onClick={() => handlePlayExternalGame(selectedExternalGame)}
                  className="flex-1 h-12 rounded-xl bg-[#00B06F] hover:bg-[#00C87D] text-white text-base font-extrabold flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  <Play className="w-5 h-5 fill-current" />
                  <span>Play</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleFavorite(selectedExternalGame.id)}
                  className={`h-12 px-4 rounded-xl border border-[#32363E] flex items-center justify-center gap-1.5 text-xs font-bold ${
                    favoriteIds.includes(selectedExternalGame.id)
                      ? 'bg-rose-600/20 text-rose-400 border-rose-500/40'
                      : 'bg-[#23252A] text-white hover:bg-[#2F3239]'
                  }`}
                  aria-label="Favorite"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      favoriteIds.includes(selectedExternalGame.id) ? 'fill-current' : ''
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareGame(selectedExternalGame)}
                  className="h-12 px-4 rounded-xl bg-[#23252A] hover:bg-[#2F3239] border border-[#32363E] text-white flex items-center justify-center"
                  aria-label="Share"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              </div>

              {/* Clean Tabular Metrics */}
              <div className="grid grid-cols-3 gap-3 py-3 border-y border-[#2B2D31] text-center tabular-nums">
                <div>
                  <p className="text-[11px] text-[#9AA1AC]">Active</p>
                  <p className="text-sm font-bold text-white">
                    {selectedExternalGame.activePlayersLabel}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#9AA1AC]">Rating</p>
                  <p className="text-sm font-bold text-[#00B06F]">
                    {selectedExternalGame.ratingPct}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#9AA1AC]">Mode</p>
                  <p className="text-sm font-bold text-white">
                    {selectedExternalGame.isMultiplayer ? 'Multiplayer' : 'Arcade'}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xs font-bold text-white">About Experience</h3>
                <p className="text-xs sm:text-sm text-[#ADB5BD] leading-relaxed">
                  {selectedExternalGame.description}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE VOICE ROOM MODAL */}
      {showCreateVoiceModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVoiceRoom}
            className="w-full max-w-md bg-[#191B1F] text-white border border-[#2E3138] rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Create Squad Voice Room</h3>
              <button
                type="button"
                onClick={() => setShowCreateVoiceModal(false)}
                className="w-8 h-8 rounded-lg bg-[#23252A] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[#ADB5BD]">Room Title</label>
                <input
                  type="text"
                  required
                  value={newVoiceTitle}
                  onChange={(e) => setNewVoiceTitle(e.target.value)}
                  placeholder="e.g. Ludo & 16 Guti Squad"
                  className="mt-1 w-full h-10 rounded-xl bg-[#111216] border border-[#2E3138] px-3 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#ADB5BD]">Topic</label>
                <input
                  type="text"
                  value={newVoiceTopic}
                  onChange={(e) => setNewVoiceTopic(e.target.value)}
                  className="mt-1 w-full h-10 rounded-xl bg-[#111216] border border-[#2E3138] px-3 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#ADB5BD]">Theme</label>
                <select
                  value={newVoiceTheme}
                  onChange={(e) => setNewVoiceTheme(e.target.value as any)}
                  className="mt-1 w-full h-10 rounded-xl bg-[#111216] border border-[#2E3138] px-3 text-xs font-bold text-white"
                >
                  <option value="midnight">Midnight</option>
                  <option value="emerald">Emerald</option>
                  <option value="crimson">Crimson</option>
                  <option value="aurora">Aurora</option>
                  <option value="royal">Royal</option>
                </select>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-[#111216] border border-[#2E3138] text-xs font-bold cursor-pointer">
                <span>Private Room</span>
                <input
                  type="checkbox"
                  checked={newVoicePrivate}
                  onChange={(e) => setNewVoicePrivate(e.target.checked)}
                  className="w-4 h-4 accent-[#00B06F]"
                />
              </label>

              <div>
                <label className="text-xs font-semibold text-[#ADB5BD]">Optional Password</label>
                <input
                  type="password"
                  value={newVoicePassword}
                  onChange={(e) => setNewVoicePassword(e.target.value)}
                  placeholder="Leave empty for public room"
                  className="mt-1 w-full h-10 rounded-xl bg-[#111216] border border-[#2E3138] px-3 text-xs text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-[#00B06F] hover:bg-[#00C87D] text-white text-xs font-bold"
            >
              Launch Voice Room
            </button>
          </form>
        </div>
      )}

      {/* PASSWORD MODAL FOR LOCKED VOICE ROOMS */}
      {joinPasswordPrompt && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleJoinVoiceRoom({
                roomId: joinPasswordPrompt.roomId,
                roomCode: joinPasswordPrompt.roomCode,
                password: joinPassText,
              });
            }}
            className="w-full max-w-sm bg-[#191B1F] text-white border border-[#2E3138] rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-amber-400" />
                <span>Password for {joinPasswordPrompt.title}</span>
              </h3>
              <button
                type="button"
                onClick={() => setJoinPasswordPrompt(null)}
                className="w-8 h-8 rounded-lg bg-[#23252A] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="password"
              autoFocus
              required
              value={joinPassText}
              onChange={(e) => setJoinPassText(e.target.value)}
              placeholder="Room password..."
              className="w-full h-11 rounded-xl bg-[#111216] border border-[#2E3138] px-3 text-xs font-bold text-white"
            />
            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-[#00B06F] text-white text-xs font-bold"
            >
              Unlock & Join
            </button>
          </form>
        </div>
      )}

      {/* SHARED PLAYER PROFILE MODAL */}
      {playerPopupState && (
        <PlayerProfileModal
          target={playerPopupState.seed}
          currentUser={currentUser}
          roomModeration={playerPopupState.roomModeration}
          onClose={() => setPlayerPopupState(null)}
          onRequireAuth={onRequireAuth}
          onOpenChatWithUser={(uid) => onOpenChatWithUser?.(uid)}
          onViewFullProfile={onViewUserProfile}
          onJoinGameRoomId={() => {
            setPlayerPopupState(null);
            setActiveTab('home');
          }}
          onJoinVoiceRoomId={(rid) => {
            setPlayerPopupState(null);
            void handleJoinVoiceRoom({ roomId: rid });
          }}
          onRelationshipChanged={() => {
            loadServerlessOverview();
          }}
        />
      )}

      {/* =================================================================== */}
      {/* ROBLOX APP BOTTOM NAVIGATION BAR (HOME | CHARTS | CONNECT | AVATAR | MORE) */}
      {/* =================================================================== */}
      <nav
        aria-label="MOTHERLAND Roblox Navigation"
        className="fixed bottom-0 left-0 right-0 z-[45] bg-[#191B1F]/95 backdrop-blur-md border-t border-amber-400/25"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-5 h-16 items-center px-1">
          {(
            [
              { id: 'home', label: 'Home', icon: Home },
              { id: 'charts', label: 'Charts', icon: Compass },
              { id: 'connect', label: 'Connect', icon: MessageCircle, badge: unreadMessagesCount },
              { id: 'avatar', label: 'Avatar', icon: UserCog },
              { id: 'more', label: 'More', icon: Menu },
            ] as Array<{
              id: RobloxTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              badge?: number;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`gc-nav-${item.id}`}
                onClick={() => setActiveTab(item.id)}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                  active ? 'text-white' : 'text-[#8C939E] hover:text-slate-200'
                }`}
              >
                <div className="relative w-8 h-7 rounded-xl ml-glass-icon-dark flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] tracking-tight ${active ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
