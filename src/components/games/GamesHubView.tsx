import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Coins,
  Compass,
  Edit3,
  Gamepad2,
  Gift,
  Hammer,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  Play,
  Plus,
  Server,
  Sparkles,
  Trash2,
  Trophy,
  User,
  UserCog,
  Users,
  Video,
  X,
} from 'lucide-react';
import { api } from '../../api';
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
import { BmGamesIcon } from './BmGamesIcon';
import { LiveSpyEmblem } from './LiveSpyEmblem';
import { AvatarCustomizerModal } from './roblox3d/AvatarCustomizerModal';
import {
  loadLocalCustomGames,
  removeLocalCustomGame,
  upsertLocalCustomGame,
} from './roblox3d/GameCreatorStudio';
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

type CenterTab = 'games' | 'voice' | 'chats' | 'explore' | 'me';

type ServerStatsMap = Record<
  string,
  {
    activeServers: number;
    totalPlayers: number;
    maxPerRoom: number;
    rooms: Array<{ serverNumber: number; players: number }>;
  }
>;

export const GamesHubView: React.FC<GamesHubViewProps> = ({
  currentUser,
  sendWsEvent,
  subscribeSpyEvents,
  unreadMessagesCount = 0,
  onOpenMessenger,
  onOpenChatWithUser,
  onViewUserProfile,
  onBack,
  onRequireAuth,
}) => {
  // Primary Game Center Tab (Direct entry, no old 2-box portal barrier)
  const [centerTab, setCenterTab] = useState<CenterTab>('games');

  // Overview / Economy / Tasks / History state (100% real backend)
  const [walletBalance, setWalletBalance] = useState(0);
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<RecentlyPlayedEntry[]>([]);
  const [tasks, setTasks] = useState<GameTaskItem[]>([]);
  const [matchesPlayed, setMatchesPlayed] = useState(0);
  const [matchesWon, setMatchesWon] = useState(0);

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

  const [joinPasswordPrompt, setJoinPasswordPrompt] = useState<{
    kind: 'voice';
    roomId?: string;
    roomCode?: string;
    title: string;
  } | null>(null);
  const [joinPassText, setJoinPassText] = useState('');
  const [roomActionError, setRoomActionError] = useState('');

  // Voice Rooms Browser & Active Room
  const [voiceRooms, setVoiceRooms] = useState<VoiceRoomSummary[]>([]);
  const [activeVoiceRoom, setActiveVoiceRoom] = useState<VoiceRoomFullState | null>(null);
  const [showCreateVoiceModal, setShowCreateVoiceModal] = useState(false);
  const [newVoiceTitle, setNewVoiceTitle] = useState('');
  const [newVoiceTopic, setNewVoiceTopic] = useState('Chill Chat · Music · Games');
  const [newVoiceTheme, setNewVoiceTheme] = useState<VoiceRoomSummary['coverTheme']>('midnight');
  const [newVoicePrivate, setNewVoicePrivate] = useState(false);
  const [newVoicePassword, setNewVoicePassword] = useState('');
  const [voiceJoinCode, setVoiceJoinCode] = useState('');

  // Preserved 3D Worlds + Studio + LiveSpy 3D Lounge
  const [studioMode, setStudioMode] = useState(false);
  const [editingCustomGame, setEditingCustomGame] = useState<CustomGameDefinition | null>(null);
  const [robloxGames, setRobloxGames] = useState<GameCatalogEntry[]>(ROBLOX_DEFAULT_GAMES);
  const [customGames, setCustomGames] = useState<CustomGameDefinition[]>(() => loadLocalCustomGames());
  const [serverStats, setServerStats] = useState<ServerStatsMap>({});
  const [avatarConfig, setAvatarConfig] = useState<RobloxAvatarConfig>(() => loadSavedRobloxAvatar());
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [activeRobloxLaunch, setActiveRobloxLaunch] = useState<{
    worldId: string;
    squidStage?: SquidStageId;
    customGameDef?: CustomGameDefinition;
  } | null>(null);
  const [activeLiveSpyCap, setActiveLiveSpyCap] = useState<LiveSpyCapacity | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Invite Banner Notification Toast
  const [inviteToast, setInviteToast] = useState<{
    kind: 'voice';
    roomId: string;
    roomCode: string;
    roomTitle: string;
    fromUserName: string;
  } | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.getGameCenterOverview();
      setWalletBalance(res.walletBalance || 0);
      setTransactions(res.transactions || []);
      setRecentlyPlayed(res.recentlyPlayed || []);
      setTasks(res.tasks || []);
      setMatchesPlayed(res.matchesPlayed || 0);
      setMatchesWon(res.matchesWon || 0);
    } catch {
      // keep existing overview state on transient fetch error
    }
  }, []);

  const loadVoiceRooms = useCallback(async () => {
    try {
      const res = await api.getVoiceRooms();
      setVoiceRooms(res.rooms || []);
    } catch {
      // keep existing rooms list on transient fetch error
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    void loadVoiceRooms();
  }, [loadOverview, loadVoiceRooms, currentUser?.id]);

  // Listen to real-time voice room invites inside Game Center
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

  // Preserved 3D catalog + custom games + live server counts
  useEffect(() => {
    api
      .getGamesCatalog()
      .then((res) => {
        if (Array.isArray(res.games) && res.games.length > 0) {
          const byId = new Map<string, GameCatalogEntry>();
          for (const g of ROBLOX_DEFAULT_GAMES) byId.set(g.id, g);
          for (const srv of res.games) {
            if (!ROBLOX_WORLD_ID_SET.has(srv.id)) continue;
            const existing = byId.get(srv.id);
            byId.set(srv.id, existing ? { ...srv, ...existing } : srv);
          }
          setRobloxGames(Array.from(byId.values()));
        }
      })
      .catch(() => {});

    api
      .getCustomGames()
      .then((res) => {
        if (Array.isArray(res?.customGames) && res.customGames.length > 0) {
          setCustomGames((prev) => {
            const merged = new Map<string, CustomGameDefinition>();
            for (const g of prev) merged.set(g.id, g);
            for (const g of res.customGames as CustomGameDefinition[]) {
              merged.set(g.id, g);
              upsertLocalCustomGame(g);
            }
            return Array.from(merged.values());
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (activeRobloxLaunch || centerTab !== 'games') return;
    let cancelled = false;
    const refreshStats = () => {
      api
        .getWorldServersSummary()
        .then((res) => {
          if (!cancelled && res?.servers) setServerStats(res.servers);
        })
        .catch(() => {});
    };
    refreshStats();
    const t = window.setInterval(refreshStats, 14000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [activeRobloxLaunch, centerTab]);

  const formatServerLabel = (worldId: string, fallbackMax = 25) => {
    const stat = serverStats[worldId];
    const maxCap = stat?.maxPerRoom || fallbackMax;
    if (!stat || stat.activeServers === 0 || !stat.rooms || stat.rooms.length === 0) {
      return `Server #1 · 0/${maxCap} Open`;
    }
    const openRoom = stat.rooms.find((r) => r.players < maxCap) || stat.rooms[stat.rooms.length - 1];
    return `${stat.activeServers} Server${stat.activeServers > 1 ? 's' : ''} · S#${openRoom.serverNumber} (${openRoom.players}/${maxCap})`;
  };

  const handleLaunchRobloxWorld = (worldId: RobloxWorldId, squidStage?: SquidStageId) => {
    const meta = robloxGames.find((g) => g.id === worldId);
    if (meta) {
      void api.recordGameCenterRecentlyPlayed(worldId, meta.name, squidStage || '3d_world');
    }
    setActiveRobloxLaunch({ worldId, squidStage });
  };

  const handleLaunchCustomGame = (def: CustomGameDefinition) => {
    void api.recordGameCenterRecentlyPlayed(def.id, def.title, 'custom_3d');
    setActiveRobloxLaunch({ worldId: def.id, customGameDef: def });
  };

  const handleLaunchLiveSpy = (cap: LiveSpyCapacity) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    void api.recordGameCenterRecentlyPlayed('live_spy', "Who's The Spy 3D", `${cap}p_lounge`);
    setActiveLiveSpyCap(cap);
  };

  const handleCreateVoiceRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setRoomActionError('');
    try {
      const res = await api.createVoiceRoom({
        title: newVoiceTitle.trim() || `${currentUser.displayName}'s Voice Lounge`,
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

  const handleJoinVoiceRoom = async (opts: { roomId?: string; roomCode?: string; password?: string }) => {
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
      setCenterTab('voice');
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

  const readyTasksCount = tasks.filter((t) => t.canClaim).length;
  const visibleRecentlyPlayed = useMemo(
    () =>
      recentlyPlayed.filter(
        (rp) =>
          ROBLOX_WORLD_ID_SET.has(rp.gameId) ||
          rp.gameId === 'live_spy' ||
          customGames.some((cg) => cg.id === rp.gameId)
      ),
    [recentlyPlayed, customGames]
  );

  // =========================================================================
  // FULL-SCREEN SUB-LAUNCHES (PRESERVED 3D STAGE, CREATOR STUDIO, LIVE SPY, ACTIVE ROOMS)
  // =========================================================================
  if (activeRobloxLaunch) {
    return (
      <Suspense
        fallback={
          <div className="fixed inset-0 z-50 bg-[#070a12] text-slate-100 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 text-[#00b06f] animate-spin" />
            <p className="text-sm font-black">Joining 3D World Server...</p>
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
            setActiveRobloxLaunch(null);
            void loadOverview();
          }}
        />
      </Suspense>
    );
  }

  if (studioMode) {
    return (
      <Suspense
        fallback={
          <div className="w-full max-w-6xl mx-auto px-4 py-16 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 text-amber-500 animate-spin" />
            <p className="text-sm font-bold text-slate-600">Loading 3D Game Studio...</p>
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
          <div className="w-full max-w-4xl mx-auto py-16 flex justify-center">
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
            void loadOverview();
          }}
        />
      </Suspense>
    );
  }

  // =========================================================================
  // MAIN GAME CENTER SHELL (WEPLAY-INSPIRED LIGHT HOME + IMO VOICE ROOMS + EXPLORE)
  // =========================================================================
  return (
    <div
      data-testid="games-hub-view"
      className="min-h-screen bg-[#F4F7FC] text-slate-900 pb-28"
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

      {/* Room Invite Toast */}
      {inviteToast && (
        <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 rounded-2xl bg-slate-900 text-white p-3.5 shadow-2xl border border-teal-400/40 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-black text-teal-300">
              {inviteToast.fromUserName} invited you!
            </p>
            <p className="text-xs text-slate-200 truncate">
              {inviteToast.kind === 'voice' ? 'Voice Room' : 'Game Room'}: {inviteToast.roomTitle}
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
              className="px-3 py-1.5 rounded-xl bg-teal-500 text-slate-950 text-xs font-black"
            >
              Join
            </button>
            <button
              type="button"
              onClick={() => setInviteToast(null)}
              className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div className="max-w-6xl mx-auto px-3 sm:px-5 pt-3 sm:pt-4 space-y-5">
        {/* TOP PROFILE & ECONOMY HEADER */}
        <header className="rounded-3xl bg-white border border-slate-200/80 px-3.5 py-3 shadow-sm flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              data-testid="games-hub-back-btn"
              onClick={onBack}
              className="min-w-[44px] min-h-[44px] rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 flex items-center justify-center shrink-0 transition-colors"
              aria-label="Back to MOTHERLAND Home"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setCenterTab('me')}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              {currentUser ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.displayName}
                  className="w-10 h-10 rounded-2xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                  <BmGamesIcon className="w-6 h-6" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-black text-slate-900 truncate">
                  {currentUser ? currentUser.displayName : 'MOTHERLAND Game Center'}
                </p>
                <p className="text-[11px] font-bold text-slate-500 truncate">
                  {currentUser ? `${matchesWon} Wins · ${matchesPlayed} Matches` : 'Tap to Sign In'}
                </p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Real Coin Balance + Add Coin */}
            <div className="flex items-center rounded-2xl bg-amber-50 border border-amber-200 p-1 pl-2.5 gap-2">
              <button
                type="button"
                onClick={() => setWalletModalTab('wallet')}
                className="flex items-center gap-1.5 text-xs font-black text-amber-800 tabular-nums"
              >
                <Coins className="w-4 h-4 text-amber-500" />
                <span>{walletBalance.toLocaleString()}</span>
              </button>
              <button
                type="button"
                onClick={() => setWalletModalTab('wallet')}
                className="w-7 h-7 rounded-xl bg-amber-500 hover:bg-amber-400 text-white flex items-center justify-center shadow-sm"
                title="Add / Earn Coins"
                aria-label="Wallet & Coins"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Events / Tasks */}
            <button
              type="button"
              onClick={() => setWalletModalTab('tasks')}
              className="relative min-w-[44px] min-h-[44px] px-3 rounded-2xl bg-gradient-to-r from-rose-500 to-orange-500 text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
            >
              <Gift className="w-4 h-4" />
              <span className="hidden sm:inline">Events</span>
              {readyTasksCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-white text-rose-600 text-[10px] font-black leading-none">
                  {readyTasksCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* ACTIVE VOICE ROOM OVERRIDE */}
        {centerTab === 'voice' && activeVoiceRoom && currentUser ? (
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
        ) : (
          <>
            {/* ========================================================= */}
            {/* TAB 1: GAMES HOME (WEPLAY-INSPIRED GRID + ROOMS + 3D)     */}
            {/* ========================================================= */}
            {centerTab === 'games' && (
              <div className="space-y-6">
                {/* 3 Large Quick Access Cards: Ranking | Tasks | Friends */}
                <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                  <button
                    type="button"
                    data-testid="quick-tile-ranking"
                    onClick={() => setShowRankings(true)}
                    className="rounded-3xl bg-gradient-to-br from-amber-400 to-orange-500 text-white p-3.5 sm:p-4 text-left shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[88px]"
                  >
                    <Trophy className="w-6 h-6" />
                    <div>
                      <p className="text-xs sm:text-sm font-black">Ranking</p>
                      <p className="text-[10px] text-amber-50 font-semibold hidden sm:block">
                        Global & Friends
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="quick-tile-tasks"
                    onClick={() => setWalletModalTab('tasks')}
                    className="rounded-3xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white p-3.5 sm:p-4 text-left shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[88px]"
                  >
                    <div className="flex items-center justify-between w-full">
                      <Gift className="w-6 h-6" />
                      {readyTasksCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-white text-indigo-700 text-[10px] font-black">
                          {readyTasksCount} Ready
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-black">Tasks</p>
                      <p className="text-[10px] text-sky-100 font-semibold hidden sm:block">
                        Earn Free Coins
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="quick-tile-friends"
                    onClick={() => onOpenMessenger?.('friends')}
                    className="rounded-3xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white p-3.5 sm:p-4 text-left shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[88px]"
                  >
                    <Users className="w-6 h-6" />
                    <div>
                      <p className="text-xs sm:text-sm font-black">Friends</p>
                      <p className="text-[10px] text-emerald-50 font-semibold hidden sm:block">
                        Invite & Chat
                      </p>
                    </div>
                  </button>
                </div>

                {/* RECENTLY PLAYED (REAL DB HISTORY ONLY) */}
                {visibleRecentlyPlayed.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-1.5">
                        <Gamepad2 className="w-4 h-4 text-sky-600" />
                        <span>Recently Played</span>
                      </h2>
                      <span className="text-[11px] font-bold text-slate-400">
                        {visibleRecentlyPlayed.length} Recent
                      </span>
                    </div>

                    <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                      {visibleRecentlyPlayed.map((rp) => {
                        const art = ROBLOX_GAME_THUMBNAILS[rp.gameId as RobloxWorldId];
                        return (
                          <button
                            key={rp.gameId}
                            type="button"
                            onClick={() => {
                              if (rp.gameId === 'live_spy') {
                                handleLaunchLiveSpy(6);
                              } else if (ROBLOX_WORLD_ID_SET.has(rp.gameId)) {
                                handleLaunchRobloxWorld(rp.gameId as RobloxWorldId);
                              } else {
                                const cg = customGames.find((g) => g.id === rp.gameId);
                                if (cg) handleLaunchCustomGame(cg);
                              }
                            }}
                            className="shrink-0 w-32 sm:w-36 rounded-2xl bg-white border border-slate-200 p-2 text-left shadow-sm hover:border-teal-400 transition-all"
                          >
                            <div className="h-16 sm:h-20 rounded-xl overflow-hidden bg-slate-900 mb-1.5 flex items-center justify-center">
                              {art ? (
                                <img src={art} alt={rp.title} className="w-full h-full object-cover" />
                              ) : rp.gameId === 'live_spy' ? (
                                <LiveSpyEmblem className="w-10 h-10" />
                              ) : (
                                <img
                                  src={CUSTOM_GAME_THUMBNAIL}
                                  alt={rp.title}
                                  className="w-full h-full object-cover"
                                />
                              )}
                            </div>
                            <p className="text-[11px] font-black text-slate-900 truncate">{rp.title}</p>
                            <p className="text-[10px] font-semibold text-slate-400 truncate">
                              {new Date(rp.playedAt).toLocaleDateString()}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* FEATURED 3D ARENA & VOICE LOUNGE BANNER */}
                <section className="rounded-3xl overflow-hidden bg-gradient-to-r from-[#1A1438] via-[#2B1D52] to-[#132A4A] text-white p-4 sm:p-5 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-3.5">
                  <div className="space-y-1.5 text-center sm:text-left">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-400 text-slate-950 text-[10px] font-black uppercase">
                      <Sparkles className="w-3 h-3" /> MOTHERLAND 3D ARENA & VOICE
                    </span>
                    <h2 className="text-lg sm:text-2xl font-black tracking-tight">
                      3D Worlds · Live Spy Lounge · Voice Rooms
                    </h2>
                    <p className="text-xs text-slate-200 max-w-xl">
                      Play Horror Hospital, Squid Game, Cyber Velocity, Sky Citadel, 40-Stage Obby, or jump into imo-style Voice Rooms & 3D Game Studio!
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setCenterTab('voice')}
                      className="min-h-[42px] px-4 rounded-2xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow"
                    >
                      <Mic className="w-4 h-4" />
                      <span>Voice Rooms</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCustomGame(null);
                        setStudioMode(true);
                      }}
                      className="min-h-[42px] px-4 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow"
                    >
                      <Hammer className="w-4 h-4" />
                      <span>3D Game Studio</span>
                    </button>
                  </div>
                </section>

                {/* EXISTING GAMES — STRICT 3-PER-ROW (LEFT-TO-RIGHT) GRID */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
                      <Layers className="w-5 h-5 text-emerald-600" />
                      <span>MOTHERLAND Games ({robloxGames.length + 1})</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowAvatarModal(true)}
                      className="min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 text-xs font-black text-slate-700 flex items-center gap-1.5 shrink-0"
                    >
                      <UserCog className="w-4 h-4 text-teal-600" />
                      <span>3D Avatar</span>
                    </button>
                  </div>

                  <div
                    data-testid="existing-games-grid-3col"
                    className="grid grid-cols-3 gap-2 sm:gap-3.5"
                  >
                    {robloxGames.map((game) => {
                      const wid = game.id as RobloxWorldId;
                      const isHospital = wid === 'horror_hospital';
                      const isSquid = wid === 'squid_game';
                      const serverTxt = formatServerLabel(wid, isHospital ? 8 : 25);

                      return (
                        <div
                          key={game.id}
                          data-testid={`roblox-card-${game.id}`}
                          className="rounded-2xl sm:rounded-3xl overflow-hidden bg-white border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                        >
                          <div>
                            <div className="relative aspect-[4/3] w-full bg-slate-900 overflow-hidden">
                              <img
                                src={ROBLOX_GAME_THUMBNAILS[wid]}
                                alt={game.name}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20" />
                              <span
                                className={`absolute top-1.5 left-1.5 sm:top-2.5 sm:left-2.5 px-1.5 sm:px-2 py-0.5 rounded-md sm:rounded-lg text-[8px] sm:text-[10px] font-black leading-tight ${
                                  isHospital || isSquid
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-slate-900/90 text-amber-300'
                                }`}
                              >
                                {isSquid ? 'S1 · 6 STAGES' : game.badge}
                              </span>
                              <span className="hidden sm:inline-flex items-center gap-1 absolute bottom-2 right-2 px-2 py-0.5 rounded-lg bg-slate-900/85 text-teal-300 text-[9px] font-black">
                                <Server className="w-2.5 h-2.5" /> {serverTxt}
                              </span>
                            </div>

                            <div className="p-2 sm:p-3.5 space-y-0.5 sm:space-y-1">
                              <h3 className="text-[11px] sm:text-sm font-black text-slate-900 leading-snug line-clamp-2">
                                {game.name}
                              </h3>
                              <p className="hidden sm:line-clamp-2 text-[11px] text-slate-500">
                                {game.description}
                              </p>
                              <p className="sm:hidden text-[9px] font-bold text-slate-500 truncate">
                                {game.playersLabel}
                              </p>
                            </div>
                          </div>

                          <div className="px-2 pb-2 sm:px-3.5 sm:pb-3.5">
                            <button
                              type="button"
                              data-testid={`play-roblox-${game.id}`}
                              onClick={() =>
                                handleLaunchRobloxWorld(
                                  wid,
                                  isSquid ? 's1_red_light' : undefined
                                )
                              }
                              className={`w-full min-h-[34px] sm:min-h-[42px] rounded-xl text-white text-[10px] sm:text-xs font-black flex items-center justify-center gap-1 transition-colors ${
                                isSquid
                                  ? 'bg-rose-600 hover:bg-rose-500'
                                  : 'bg-[#00b06f] hover:bg-[#00c47c]'
                              }`}
                            >
                              <Play className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-current shrink-0" />
                              <span className="truncate">PLAY</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {/* Preserved Live Spy 3D Video Lounge Card (6th Card -> completes 3x2 grid) */}
                    <div
                      data-testid="live-spy-preserved-card"
                      className="rounded-2xl sm:rounded-3xl overflow-hidden bg-white border border-slate-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                    >
                      <div>
                        <div className="relative aspect-[4/3] w-full bg-gradient-to-br from-[#0F172A] via-[#132234] to-[#090D16] flex items-center justify-center overflow-hidden">
                          <LiveSpyEmblem className="w-12 h-12 sm:w-20 sm:h-20 drop-shadow-lg" />
                          <span className="absolute top-1.5 left-1.5 sm:top-2.5 sm:left-2.5 px-1.5 sm:px-2 py-0.5 rounded-md sm:rounded-lg bg-rose-600 text-white text-[8px] sm:text-[10px] font-black leading-tight">
                            LIVE CAM 3D
                          </span>
                        </div>

                        <div className="p-2 sm:p-3.5 space-y-0.5 sm:space-y-1">
                          <h3 className="text-[11px] sm:text-sm font-black text-slate-900 leading-snug line-clamp-2">
                            WHO&apos;S THE SPY: 3D LOUNGE
                          </h3>
                          <p className="hidden sm:line-clamp-2 text-[11px] text-slate-500">
                            Original 6P / 8P Live Camera & Voice 3D Teddy Social Deduction Lounge.
                          </p>
                          <p className="sm:hidden text-[9px] font-bold text-slate-500 truncate">
                            6–8 Players · Cam/Mic
                          </p>
                        </div>
                      </div>

                      <div className="px-2 pb-2 sm:px-3.5 sm:pb-3.5 flex gap-1 sm:gap-1.5">
                        <button
                          type="button"
                          data-testid="play-live-spy-6p"
                          onClick={() => handleLaunchLiveSpy(6)}
                          className="flex-1 min-h-[34px] sm:min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[10px] sm:text-xs font-black flex items-center justify-center gap-1"
                        >
                          <Video className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span>6P</span>
                        </button>
                        <button
                          type="button"
                          data-testid="play-live-spy-8p"
                          onClick={() => handleLaunchLiveSpy(8)}
                          className="min-h-[34px] sm:min-h-[42px] px-2 sm:px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[10px] sm:text-xs font-black"
                        >
                          8P
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* User-Created Custom 3D Games (Also 3-per-row left-to-right) */}
                  {customGames.length > 0 && (
                    <div className="space-y-2.5 pt-2">
                      <h3 className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <Hammer className="w-4 h-4 text-amber-500" />
                        <span>My Custom 3D Worlds ({customGames.length})</span>
                      </h3>
                      <div className="grid grid-cols-3 gap-2 sm:gap-3.5">
                        {customGames.map((cg) => (
                          <div
                            key={cg.id}
                            className="rounded-2xl sm:rounded-3xl overflow-hidden bg-white border border-amber-300 shadow-sm flex flex-col justify-between"
                          >
                            <div>
                              <div className="relative aspect-[4/3] w-full bg-slate-900">
                                <img
                                  src={CUSTOM_GAME_THUMBNAIL}
                                  alt={cg.title}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[8px] sm:text-[10px] font-black">
                                  {cg.objects.length} OBJ
                                </span>
                              </div>
                              <div className="p-2 sm:p-3">
                                <h4 className="text-[11px] sm:text-sm font-black text-slate-900 truncate">
                                  {cg.title}
                                </h4>
                                <p className="text-[9px] sm:text-[11px] text-slate-500 truncate">
                                  by {cg.creatorName}
                                </p>
                              </div>
                            </div>
                            <div className="px-2 pb-2 sm:px-3 sm:pb-3 flex items-center justify-between gap-1">
                              <div className="flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCustomGame(cg);
                                    setStudioMode(true);
                                  }}
                                  className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-slate-100 text-slate-700"
                                  aria-label="Edit custom game"
                                >
                                  <Edit3 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomGames(removeLocalCustomGame(cg.id));
                                    if (currentUser) api.deleteCustomGame(cg.id).catch(() => {});
                                  }}
                                  className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-rose-50 text-rose-600"
                                  aria-label="Delete custom game"
                                >
                                  <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleLaunchCustomGame(cg)}
                                className="min-h-[30px] sm:min-h-[38px] px-2.5 sm:px-4 rounded-lg sm:rounded-xl bg-[#00b06f] text-white text-[10px] sm:text-xs font-black"
                              >
                                Play
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ========================================================= */}
            {/* TAB 2: IMO-STYLE SOCIAL VOICE ROOMS BROWSER               */}
            {/* ========================================================= */}
            {centerTab === 'voice' && (
              <div className="space-y-4">
                <div className="rounded-3xl bg-gradient-to-br from-[#0F132A] via-[#171E3E] to-[#111834] text-white p-5 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="space-y-1 text-center sm:text-left">
                    <span className="px-2.5 py-0.5 rounded-lg bg-teal-500/20 text-teal-300 text-[10px] font-black uppercase">
                      SOCIAL VOICE LOUNGES
                    </span>
                    <h2 className="text-xl font-black">Live Voice Rooms</h2>
                    <p className="text-xs text-slate-300">
                      8 Speaker Seats, Request-to-Speak queue, real WebRTC audio, host controls & sound reactions
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="create-voice-room-btn"
                    onClick={() => {
                      if (!currentUser) onRequireAuth();
                      else setShowCreateVoiceModal(true);
                    }}
                    className="min-h-[46px] px-5 rounded-2xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-black flex items-center gap-2 shrink-0"
                  >
                    <Mic className="w-4 h-4" />
                    <span>Create Voice Room</span>
                  </button>
                </div>

                {/* Join Voice Room by ID */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!voiceJoinCode.trim()) return;
                    void handleJoinVoiceRoom({ roomCode: voiceJoinCode.trim() });
                  }}
                  className="flex gap-2 bg-white p-3 rounded-2xl border border-slate-200"
                >
                  <input
                    type="text"
                    value={voiceJoinCode}
                    onChange={(e) => setVoiceJoinCode(e.target.value.toUpperCase())}
                    placeholder="Enter Voice Room ID (e.g. VR-123456)..."
                    className="flex-1 min-h-[42px] rounded-xl bg-slate-100 px-3 text-xs font-bold uppercase focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] px-5 rounded-xl bg-slate-900 text-white text-xs font-black"
                  >
                    Join Room
                  </button>
                </form>

                {roomActionError && (
                  <p className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                    {roomActionError}
                  </p>
                )}

                {voiceRooms.length === 0 ? (
                  <div className="py-12 px-4 text-center rounded-3xl bg-white border border-slate-200 space-y-3">
                    <Mic className="w-10 h-10 text-teal-500 mx-auto" />
                    <h3 className="text-sm font-black text-slate-900">No Active Voice Rooms Yet</h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      Create the first MOTHERLAND Social Voice Room and invite friends to talk live! Zero fake rooms or bots are listed.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {voiceRooms.map((vr) => (
                      <div
                        key={vr.roomId}
                        className="rounded-3xl bg-[#12172E] text-white p-4 border border-white/10 shadow-md flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={vr.ownerAvatar}
                              alt={vr.ownerName}
                              className="w-12 h-12 rounded-2xl object-cover border border-amber-400/50 shrink-0"
                            />
                            <div className="min-w-0">
                              <h3 className="text-sm font-black truncate">{vr.title}</h3>
                              <p className="text-[11px] text-slate-300 truncate">{vr.topic}</p>
                              <p className="text-[10px] font-bold text-teal-300 mt-0.5">
                                Host: {vr.ownerName} · {vr.roomCode}
                              </p>
                            </div>
                          </div>
                          {vr.hasPassword && <Lock className="w-4 h-4 text-amber-400 shrink-0" />}
                        </div>

                        <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-300">
                            {vr.speakerCount}/{vr.maxSpeakers} Mics · {vr.participantCount} Online
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleJoinVoiceRoom({ roomId: vr.roomId })}
                            className="min-h-[40px] px-4 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-black"
                          >
                            Enter Room
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ========================================================= */}
            {/* TAB 3: CHATS (BRIDGE TO EXISTING MOTHERLAND MESSENGER)    */}
            {/* ========================================================= */}
            {centerTab === 'chats' && (
              <div className="rounded-3xl bg-white border border-slate-200 p-6 text-center space-y-4 shadow-sm">
                <div className="w-14 h-14 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center mx-auto">
                  <MessageCircle className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-lg font-black text-slate-900">MOTHERLAND Chats & Friends</h2>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Your Game Center Chats connect directly to MOTHERLAND Messenger with real-time messages, friend requests, and voice/video calls.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenMessenger?.('chats')}
                    className="min-h-[46px] px-6 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black"
                  >
                    Open Messenger Chats ({unreadMessagesCount} Unread)
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenMessenger?.('friends')}
                    className="min-h-[46px] px-6 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black"
                  >
                    Manage Friends & Requests
                  </button>
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/* TAB 4: EXPLORE PLAYERS + ACTIVITY + SAFE GPS              */}
            {/* ========================================================= */}
            {centerTab === 'explore' && (
              <ExplorePlayersTab
                currentUser={currentUser}
                onRequireAuth={onRequireAuth}
                onOpenChatWithUser={(uid) => onOpenChatWithUser?.(uid)}
                onJoinVoiceRoomId={(rid) => void handleJoinVoiceRoom({ roomId: rid })}
                onJoinGameRoomId={() => setCenterTab('games')}
                onSelectPlayer={(seed) => setPlayerPopupState({ seed })}
              />
            )}

            {/* ========================================================= */}
            {/* TAB 5: ME / PROFILE                                       */}
            {/* ========================================================= */}
            {centerTab === 'me' && (
              <div className="space-y-4">
                <div className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    {currentUser ? (
                      <img
                        src={currentUser.avatar}
                        alt={currentUser.displayName}
                        className="w-16 h-16 rounded-3xl object-cover border-2 border-teal-400"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-3xl bg-slate-100 flex items-center justify-center">
                        <User className="w-8 h-8 text-slate-400" />
                      </div>
                    )}
                    <div>
                      <h2 className="text-lg font-black text-slate-900">
                        {currentUser ? currentUser.displayName : 'Guest Player'}
                      </h2>
                      <p className="text-xs font-semibold text-slate-500">
                        {currentUser ? `@${currentUser.username}` : 'Sign in to save stats & coins'}
                      </p>
                      <div className="flex items-center gap-3 mt-1.5 text-xs font-black">
                        <span className="text-amber-600">{walletBalance} Coins</span>
                        <span className="text-emerald-600">{matchesWon} Wins</span>
                        <span className="text-slate-600">{matchesPlayed} Matches</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAvatarModal(true)}
                      className="min-h-[42px] px-4 rounded-xl bg-teal-600 text-white text-xs font-black flex items-center gap-1.5"
                    >
                      <UserCog className="w-4 h-4" /> Edit 3D Avatar
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalletModalTab('wallet')}
                      className="min-h-[42px] px-4 rounded-xl bg-amber-500 text-white text-xs font-black flex items-center gap-1.5"
                    >
                      <Coins className="w-4 h-4" /> Coin Wallet
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRankings(true)}
                      className="min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-black flex items-center gap-1.5"
                    >
                      <Award className="w-4 h-4" /> Rankings
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>



      {/* CREATE VOICE ROOM MODAL */}
      {showCreateVoiceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateVoiceRoom}
            className="w-full max-w-md bg-[#131832] text-white border border-white/15 rounded-3xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black">Create Social Voice Room</h3>
              <button
                type="button"
                onClick={() => setShowCreateVoiceModal(false)}
                className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-300">Room Title</label>
                <input
                  type="text"
                  required
                  value={newVoiceTitle}
                  onChange={(e) => setNewVoiceTitle(e.target.value)}
                  placeholder="e.g. Late Night Adda & Music"
                  className="mt-1 w-full min-h-[42px] rounded-xl bg-white/10 border border-white/10 px-3 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300">Topic</label>
                <input
                  type="text"
                  value={newVoiceTopic}
                  onChange={(e) => setNewVoiceTopic(e.target.value)}
                  className="mt-1 w-full min-h-[42px] rounded-xl bg-white/10 border border-white/10 px-3 text-xs text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300">Cover Theme</label>
                <select
                  value={newVoiceTheme}
                  onChange={(e) => setNewVoiceTheme(e.target.value as any)}
                  className="mt-1 w-full min-h-[42px] rounded-xl bg-slate-900 border border-white/15 px-3 text-xs font-bold text-white"
                >
                  <option value="midnight">Midnight Indigo</option>
                  <option value="emerald">Emerald Lounge</option>
                  <option value="crimson">Crimson Stage</option>
                  <option value="aurora">Aurora Sky</option>
                  <option value="royal">Royal Violet</option>
                </select>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10 text-xs font-bold cursor-pointer">
                <span>Private Voice Room</span>
                <input
                  type="checkbox"
                  checked={newVoicePrivate}
                  onChange={(e) => setNewVoicePrivate(e.target.checked)}
                  className="w-4 h-4 accent-teal-400"
                />
              </label>

              <div>
                <label className="text-xs font-bold text-slate-300">Optional Room Password</label>
                <input
                  type="password"
                  value={newVoicePassword}
                  onChange={(e) => setNewVoicePassword(e.target.value)}
                  placeholder="Leave empty for public mic room"
                  className="mt-1 w-full min-h-[42px] rounded-xl bg-white/10 border border-white/10 px-3 text-xs text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[46px] rounded-2xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-black"
            >
              Launch Voice Room
            </button>
          </form>
        </div>
      )}

      {/* PASSWORD ENTRY MODAL FOR LOCKED ROOMS */}
      {joinPasswordPrompt && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleJoinVoiceRoom({
                roomId: joinPasswordPrompt.roomId,
                roomCode: joinPasswordPrompt.roomCode,
                password: joinPassText,
              });
            }}
            className="w-full max-w-sm bg-white text-slate-900 rounded-3xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-amber-500" />
                <span>Enter Password for {joinPasswordPrompt.title}</span>
              </h3>
              <button
                type="button"
                onClick={() => setJoinPasswordPrompt(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center"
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
              className="w-full min-h-[44px] rounded-xl bg-slate-100 px-3 text-xs font-bold"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-teal-600 text-white text-xs font-black"
            >
              Unlock & Join
            </button>
          </form>
        </div>
      )}

      {/* Shared Clickable Player Profile & Friendship / Moderation Modal */}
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
            setCenterTab('games');
          }}
          onJoinVoiceRoomId={(rid) => {
            setPlayerPopupState(null);
            void handleJoinVoiceRoom({ roomId: rid });
          }}
          onRelationshipChanged={() => {
            void loadOverview();
          }}
        />
      )}

      {/* =================================================================== */}
      {/* GAME CENTER BOTTOM NAVIGATION BAR                                   */}
      {/* Games | Voice Rooms | Chats | Explore | Me                          */}
      {/* =================================================================== */}
      <nav
        aria-label="Game Center Navigation"
        className="fixed bottom-0 left-0 right-0 z-[45] bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-5 h-16 items-center px-1">
          {(
            [
              { id: 'games', label: 'Games', icon: Gamepad2 },
              { id: 'voice', label: 'Voice Rooms', icon: Mic },
              { id: 'chats', label: 'Chats', icon: MessageCircle, badge: unreadMessagesCount },
              { id: 'explore', label: 'Explore', icon: Compass },
              { id: 'me', label: 'Me', icon: User },
            ] as Array<{
              id: CenterTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              badge?: number;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = centerTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`gc-nav-${item.id}`}
                onClick={() => {
                  setCenterTab(item.id);
                }}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors ${
                  active ? 'text-teal-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-extrabold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
