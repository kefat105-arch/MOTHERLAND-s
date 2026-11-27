import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crown,
  Info,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  MoreVertical,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Trophy,
  UserPlus,
  Users,
  UserX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../../../api';
import type { RealtimeEvent } from '../../../hooks/useRealtime';
import { getReferenceGameById } from '../../../shared/gameCenterCatalog';
import type { UserProfile } from '../../../types';
import type { GameRoomFullState } from '../../../types/gameCenter';
import { REFERENCE_GAME_ARTWORK } from './gameArtwork';
import type { PlayerPopupSeed } from './PlayerProfileModal';
import { CarromBoardStage } from './stages/CarromBoardStage';
import { DrawingStage } from './stages/DrawingStage';
import {
  HideAndSeekStage,
  JackarooStage,
  MicGrabStage,
  OhMyCardStage,
  SoloPracticeBanner,
  SpaceWerewolfStage,
  TrickstersCafeStage,
  WhosTheSpyStage,
} from './stages/CardAndBoardStages';

interface GameRoomShellProps {
  initialRoom?: GameRoomFullState | null;
  soloGameId?: string | null;
  currentUser: UserProfile;
  unreadMessagesCount?: number;
  sendWsEvent: (event: string, payload: Record<string, any>) => boolean;
  subscribeSpyEvents: (listener: (evt: RealtimeEvent) => void) => () => void;
  onOpenMessenger?: (tab?: 'chats' | 'friends') => void;
  onSelectPlayer?: (
    seed: PlayerPopupSeed,
    roomModeration?: {
      isHost: boolean;
      isMuted?: boolean;
      onToggleRoomMute?: () => void;
      onKickFromRoom?: () => void;
    }
  ) => void;
  onLaunch3DHorrorHospital?: () => void;
  onMatchFinishedRefresh?: () => void;
  onExit: () => void;
}

const QUICK_ROOM_EMOJIS = ['👏', '🔥', '❤️', '😂', '🎉', '🎤'];

export const GameRoomShell: React.FC<GameRoomShellProps> = ({
  initialRoom,
  soloGameId,
  currentUser,
  unreadMessagesCount = 0,
  sendWsEvent,
  subscribeSpyEvents,
  onOpenMessenger,
  onSelectPlayer,
  onLaunch3DHorrorHospital,
  onMatchFinishedRefresh,
  onExit,
}) => {
  const [room, setRoom] = useState<GameRoomFullState | null>(initialRoom || null);
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const [messengerInvitedIds, setMessengerInvitedIds] = useState<Record<string, boolean>>({});
  const [hostMenuUserId, setHostMenuUserId] = useState<string | null>(null);
  const [lobbySpeakerOn, setLobbySpeakerOn] = useState(true);
  const [lobbyMicOn, setLobbyMicOn] = useState(false);
  const [lobbyMicNote, setLobbyMicNote] = useState('');
  const [floatingReaction, setFloatingReaction] = useState<{
    id: string;
    displayName: string;
    emoji: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lobbyMicStreamRef = useRef<MediaStream | null>(null);

  const activeGameId = soloGameId || room?.gameId || 'whos_the_spy';
  const catalog = getReferenceGameById(activeGameId);

  useEffect(() => {
    setRoom(initialRoom || null);
  }, [initialRoom]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  // Optional Waiting Lobby Mic check for Singing / Voice Party rooms
  useEffect(() => {
    if (!lobbyMicOn || room?.status === 'playing') {
      lobbyMicStreamRef.current?.getTracks().forEach((t) => t.stop());
      lobbyMicStreamRef.current = null;
      return;
    }
    let cancelled = false;
    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((s) => {
          if (cancelled) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          lobbyMicStreamRef.current = s;
          setLobbyMicNote('Mic check active');
        })
        .catch(() => {
          setLobbyMicNote('Microphone unavailable or permission denied');
          setLobbyMicOn(false);
        });
    }
    return () => {
      cancelled = true;
      lobbyMicStreamRef.current?.getTracks().forEach((t) => t.stop());
      lobbyMicStreamRef.current = null;
    };
  }, [lobbyMicOn, room?.status]);

  useEffect(() => {
    if (soloGameId || !room) return;
    return subscribeSpyEvents((evt) => {
      if (evt.type === 'gamehub:state' && evt.room && evt.room.roomId === room.roomId) {
        const prevStatus = room.status;
        setRoom(evt.room);
        if (prevStatus !== 'finished' && evt.room.status === 'finished') {
          onMatchFinishedRefresh?.();
        }
      } else if (evt.type === 'gamehub:chat' && evt.message && evt.roomId === room.roomId) {
        setRoom((prev) => {
          if (!prev) return prev;
          if (prev.chat.some((c) => c.id === evt.message.id)) return prev;
          return { ...prev, chat: [...prev.chat, evt.message].slice(-100) };
        });
      } else if (evt.type === 'gamehub:reaction' && evt.roomId === room.roomId && evt.emoji) {
        const key = `${Date.now()}_${Math.random()}`;
        setFloatingReaction({
          id: key,
          displayName: String(evt.displayName || 'Player'),
          emoji: String(evt.emoji),
        });
        window.setTimeout(() => {
          setFloatingReaction((cur) => (cur?.id === key ? null : cur));
        }, 2600);
      } else if (evt.type === 'gamehub:error' && evt.message) {
        setErrorMsg(String(evt.message));
      } else if (evt.type === 'gamehub:left' && evt.roomId === room.roomId) {
        onExit();
      }
    });
  }, [soloGameId, room?.roomId, room?.status, subscribeSpyEvents, onExit, onMatchFinishedRefresh]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room?.chat.length]);

  const handleLeave = () => {
    lobbyMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    if (!soloGameId && room) {
      sendWsEvent('gamehub:leave_room', {});
    }
    onExit();
  };

  const handleAction = (actionType: string, data: Record<string, any>) => {
    setErrorMsg('');
    sendWsEvent('gamehub:action', { actionType, data });
  };

  const handleSendReaction = (emoji: string) => {
    sendWsEvent('gamehub:reaction', { emoji });
  };

  const openInviteModal = async () => {
    setShowInviteModal(true);
    try {
      const res = await api.getFriendsData();
      setFriends(res.friends || []);
    } catch {
      setFriends([]);
    }
  };

  const handleSendMessengerInvite = async (friend: UserProfile) => {
    if (!room) return;
    setMessengerInvitedIds((p) => ({ ...p, [friend.id]: true }));
    try {
      const convRes = await api.createDirectConversation(friend.id);
      const convId = convRes?.conversation?.id;
      if (convId) {
        await api.sendMessage(
          convId,
          `Come join my MOTHERLAND Game Room "${room.title}"! Enter Room Code: ${room.roomCode}`
        );
      }
    } catch {
      setMessengerInvitedIds((p) => ({ ...p, [friend.id]: false }));
    }
  };

  const openPlayerPopup = (player: {
    userId: string;
    displayName: string;
    username?: string;
    avatar?: string;
  }) => {
    if (!room || !onSelectPlayer) return;
    const isHost = room.hostId === currentUser.id;
    const isMuted = (room.mutedUserIds || []).includes(player.userId);
    onSelectPlayer(
      {
        userId: player.userId,
        displayName: player.displayName,
        username: player.username,
        avatar: player.avatar,
        activityStatus: room.status === 'playing' ? 'Playing a Game' : 'In Game Room',
        currentRoomTitle: room.title,
      },
      player.userId !== currentUser.id
        ? {
            isHost,
            isMuted,
            onToggleRoomMute: () =>
              sendWsEvent('gamehub:mute_player', { targetUserId: player.userId }),
            onKickFromRoom: () =>
              sendWsEvent('gamehub:kick', { targetUserId: player.userId }),
          }
        : undefined
    );
  };

  // SOLO / LOCAL PRACTICE RENDER
  if (soloGameId && catalog) {
    return (
      <div
        data-testid="game-room-solo-stage"
        className="rounded-3xl bg-white border border-slate-200 shadow-lg overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleLeave}
              className="min-w-[42px] min-h-[42px] rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900">
                {catalog.title} · Solo / Local Play
              </h2>
              <p className="text-[11px] font-semibold text-slate-500">
                Real multiplayer waiting rooms are also available via Quick Play
              </p>
            </div>
          </div>
          {onOpenMessenger && (
            <button
              type="button"
              onClick={() => onOpenMessenger('chats')}
              className="min-h-[40px] px-3 rounded-xl bg-sky-600 text-white text-xs font-black flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Messenger</span>
            </button>
          )}
        </div>

        <div className="p-4">
          {soloGameId === 'carrom' ? (
            <CarromBoardStage
              soloMode
              currentUserId={currentUser.id}
              onSoloFinish={(score) => {
                void api.recordGameCenterRecentlyPlayed('carrom', 'Carrom (Local 2P)', 'pass_and_play');
                setErrorMsg(`Saved score: ${score} pts!`);
              }}
            />
          ) : soloGameId === 'guess_my_drawing' ? (
            <DrawingStage
              soloMode
              currentUserId={currentUser.id}
              onSoloFinish={(score) => {
                void api.recordGameCenterRecentlyPlayed(
                  'guess_my_drawing',
                  'Guess My Drawing (Solo)',
                  'free_sketch'
                );
                setErrorMsg(`Sketch completed! Score: ${score} pts`);
              }}
            />
          ) : (
            <SoloPracticeBanner
              gameId={soloGameId}
              onSaveScore={(score) => {
                void api.recordGameCenterRecentlyPlayed(soloGameId, catalog.title, 'solo');
                setErrorMsg(`Recorded ${score} practice pts!`);
              }}
            />
          )}
          {errorMsg && (
            <p className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700">
              {errorMsg}
            </p>
          )}
        </div>
      </div>
    );
  }

  if (!room) return null;

  const amHost = room.hostId === currentUser.id;
  const me = room.players.find((p) => p.userId === currentUser.id);
  const secsLeft = room.phaseEndsAt ? Math.max(0, Math.ceil((room.phaseEndsAt - nowMs) / 1000)) : null;
  const minPlayersNeeded = catalog?.minPlayers || 2;
  const unreadyCount = room.players.filter((p) => !p.isHost && !p.isReady).length;
  const canHostStart = room.players.length >= minPlayersNeeded && unreadyCount === 0;
  const mutedSet = new Set(room.mutedUserIds || []);
  const activeModeLabel = catalog?.modes.find((m) => m.id === room.mode)?.label || room.mode;

  return (
    <div
      data-testid={`game-room-shell-${room.gameId}`}
      className="relative rounded-3xl bg-white text-slate-900 border border-slate-200 shadow-xl overflow-hidden flex flex-col"
    >
      {/* Floating Emoji Reaction Cue */}
      {floatingReaction && (
        <div className="pointer-events-none fixed top-20 right-6 z-[65] px-4 py-2 rounded-2xl bg-slate-900/90 text-white shadow-xl flex items-center gap-2 animate-bounce">
          <span className="text-xl">{floatingReaction.emoji}</span>
          <span className="text-xs font-black">{floatingReaction.displayName}</span>
        </div>
      )}

      {/* Room Top Bar */}
      <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleLeave}
            className="min-w-[42px] min-h-[42px] rounded-xl bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0"
            aria-label="Leave Room"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {REFERENCE_GAME_ARTWORK[room.gameId] && (
            <img
              src={REFERENCE_GAME_ARTWORK[room.gameId]}
              alt={room.title}
              className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200"
            />
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">{room.title}</h2>
              <span className="px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-[10px] font-black text-teal-700">
                {activeModeLabel}
              </span>
              {room.isPrivate && <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
            </div>
            <div className="flex items-center gap-2 text-[11px] font-bold text-slate-500">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(room.roomCode);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="inline-flex items-center gap-1 text-sky-600 hover:underline"
              >
                <span>Code: {room.roomCode}</span>
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Users className="w-3 h-3" />
                {room.players.length}/{room.maxPlayers} Seated
              </span>
              {secsLeft !== null && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-rose-600 tabular-nums">
                    <Clock className="w-3 h-3" />
                    {secsLeft}s
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenMessenger && (
            <button
              type="button"
              onClick={() => onOpenMessenger('chats')}
              className="relative min-h-[40px] px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Messenger</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
                  {unreadMessagesCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void openInviteModal()}
            className="min-h-[40px] px-3.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-black flex items-center gap-1.5"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content Split: Game Stage + Room Chat */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        <div className="lg:col-span-8 space-y-4">
          {/* UNIFIED MULTIPLAYER WAITING LOBBY */}
          {room.status === 'waiting' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      Waiting Lobby ({room.players.length}/{room.maxPlayers} Occupied ·{' '}
                      {Math.max(0, room.maxPlayers - room.players.length)} Open Seats)
                    </h3>
                    <p className="text-[11px] font-semibold text-slate-500">
                      Tap any player avatar to view profile, add friend, message, or manage room safety
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-black text-slate-700">
                    Min {minPlayersNeeded} Players Required
                  </span>
                </div>

                {/* Seat Grid: Real Joined Players + Actual Open Waiting Seats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {Array.from({ length: room.maxPlayers }, (_, seatIdx) => {
                    const p = room.players[seatIdx];
                    if (!p) {
                      return (
                        <div
                          key={`open_${seatIdx}`}
                          className="p-2.5 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-100/60 flex items-center gap-2 text-slate-400"
                        >
                          <div className="w-9 h-9 rounded-full bg-white border border-slate-200 flex items-center justify-center text-xs font-black shrink-0">
                            #{seatIdx + 1}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] font-black truncate">Open Seat</p>
                            <p className="text-[10px] font-semibold truncate">Waiting...</p>
                          </div>
                        </div>
                      );
                    }

                    const isMutedInRoom = mutedSet.has(p.userId);
                    return (
                      <div
                        key={p.userId}
                        className="relative p-2.5 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-1.5 shadow-sm"
                      >
                        <button
                          type="button"
                          onClick={() => openPlayerPopup(p)}
                          className="flex items-center gap-2 min-w-0 text-left hover:underline"
                        >
                          <img
                            src={p.avatar}
                            alt={p.displayName}
                            className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-black text-slate-900 truncate flex items-center gap-1">
                              {p.displayName}
                              {p.isHost && <Crown className="w-3 h-3 text-amber-500 shrink-0" />}
                              {isMutedInRoom && <MicOff className="w-3 h-3 text-rose-500 shrink-0" />}
                            </p>
                            <p
                              className={`text-[10px] font-extrabold ${
                                p.isReady ? 'text-emerald-600' : 'text-amber-600'
                              }`}
                            >
                              {p.isHost ? 'Host' : p.isReady ? 'Ready' : 'Not Ready'}
                            </p>
                          </div>
                        </button>

                        {p.userId !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() =>
                              setHostMenuUserId(hostMenuUserId === p.userId ? null : p.userId)
                            }
                            className="w-7 h-7 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
                            aria-label={`Player options for ${p.displayName}`}
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {hostMenuUserId === p.userId && (
                          <div className="absolute right-1 top-12 z-30 w-40 rounded-2xl bg-white border border-slate-200 shadow-xl p-1.5 space-y-1">
                            <button
                              type="button"
                              onClick={() => {
                                setHostMenuUserId(null);
                                openPlayerPopup(p);
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 text-[11px] font-bold text-left flex items-center gap-1.5"
                            >
                              <ShieldAlert className="w-3.5 h-3.5 text-teal-600" />
                              <span>Profile & Safety</span>
                            </button>
                            {amHost && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    sendWsEvent('gamehub:mute_player', { targetUserId: p.userId });
                                    setHostMenuUserId(null);
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg hover:bg-amber-50 text-[11px] font-bold text-amber-700 text-left flex items-center gap-1.5"
                                >
                                  <MicOff className="w-3.5 h-3.5" />
                                  <span>{isMutedInRoom ? 'Unmute Player' : 'Mute Player'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    sendWsEvent('gamehub:kick', { targetUserId: p.userId });
                                    setHostMenuUserId(null);
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-50 text-[11px] font-bold text-rose-600 text-left flex items-center gap-1.5"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>Remove / Kick</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Audio Check Bar + Ready / Start Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                  <div className="flex flex-wrap items-center gap-2">
                    {!amHost ? (
                      <button
                        type="button"
                        onClick={() => sendWsEvent('gamehub:ready', {})}
                        className={`min-h-[44px] px-6 rounded-xl text-xs font-black ${
                          me?.isReady
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-sky-600 hover:bg-sky-500 text-white'
                        }`}
                      >
                        {me?.isReady ? 'Ready (Tap to Unready)' : 'Mark Ready'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canHostStart}
                        onClick={() => sendWsEvent('gamehub:start', {})}
                        className="min-h-[46px] px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 disabled:text-slate-600 text-white text-xs font-black flex items-center gap-2 shadow transition-colors"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>
                          {room.players.length < minPlayersNeeded
                            ? `Waiting (${room.players.length}/${minPlayersNeeded})`
                            : unreadyCount > 0
                            ? `Waiting Ready (${unreadyCount})`
                            : 'Start Match'}
                        </span>
                      </button>
                    )}

                    {/* Mic & Speaker Check for Singing / Party Lobbies */}
                    <button
                      type="button"
                      onClick={() => setLobbySpeakerOn((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border flex items-center gap-1 ${
                        lobbySpeakerOn
                          ? 'bg-white border-slate-200 text-slate-700'
                          : 'bg-rose-50 border-rose-200 text-rose-700'
                      }`}
                    >
                      {lobbySpeakerOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                      <span>{lobbySpeakerOn ? 'Speaker On' : 'Speaker Off'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setLobbyMicOn((v) => !v)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border flex items-center gap-1 ${
                        lobbyMicOn
                          ? 'bg-teal-50 border-teal-300 text-teal-800'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {lobbyMicOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                      <span>{lobbyMicOn ? 'Mic Test ON' : 'Test Mic'}</span>
                    </button>
                  </div>

                  {lobbyMicNote && (
                    <span className="text-[11px] font-bold text-teal-700">{lobbyMicNote}</span>
                  )}
                </div>
              </div>

              {catalog && (
                <div className="p-4 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-1.5">
                  <p className="text-xs font-black text-sky-900 flex items-center gap-1.5">
                    <Info className="w-4 h-4" /> How to Play {catalog.title}
                  </p>
                  {catalog.rules.map((r, i) => (
                    <p key={i} className="text-xs text-slate-700">
                      {i + 1}. {r}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ACTIVE GAME STAGE */}
          {room.status === 'playing' && (
            <div>
              {room.gameId === 'whos_the_spy' && (
                <WhosTheSpyStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                  onSendReaction={handleSendReaction}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'tricksters_cafe' && (
                <TrickstersCafeStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'space_werewolf' && (
                <SpaceWerewolfStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'mic_grab' && (
                <MicGrabStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                  onSendReaction={handleSendReaction}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'hide_and_seek' && (
                <HideAndSeekStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                  onLaunch3DHorrorHospital={onLaunch3DHorrorHospital}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'oh_my_card' && (
                <OhMyCardStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'jackaroo' && (
                <JackarooStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'guess_my_drawing' && (
                <DrawingStage
                  room={room}
                  currentUserId={currentUser.id}
                  subscribeSpyEvents={subscribeSpyEvents}
                  onAction={handleAction}
                  onSendReaction={handleSendReaction}
                  onSelectPlayer={openPlayerPopup}
                />
              )}
              {room.gameId === 'carrom' && (
                <CarromBoardStage
                  room={room}
                  currentUserId={currentUser.id}
                  onAction={handleAction}
                />
              )}
            </div>
          )}

          {/* MATCH RESULT PODIUM */}
          {room.status === 'finished' && (
            <div className="p-6 rounded-3xl bg-gradient-to-br from-amber-50 via-yellow-50 to-white border border-amber-200 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center mx-auto shadow-lg">
                <Trophy className="w-8 h-8" />
              </div>
              <div>
                <p className="text-xs font-black text-amber-700 uppercase tracking-wider">Match Complete</p>
                <h3 className="text-xl font-black text-slate-900 mt-0.5">{room.winnerLabel}</h3>
                <p className="text-xs font-semibold text-emerald-700 mt-1">
                  Real Coin rewards (+35 Winner / +10 Participant) & Ranking stats updated!
                </p>
              </div>

              <div className="max-w-sm mx-auto space-y-1.5 text-left">
                {[...room.players]
                  .sort((a, b) => b.score - a.score)
                  .map((p, idx) => (
                    <button
                      key={p.userId}
                      type="button"
                      onClick={() => openPlayerPopup(p)}
                      className="w-full px-3 py-2 rounded-xl bg-white hover:border-amber-300 border border-slate-200 flex items-center justify-between text-xs font-bold"
                    >
                      <span className="flex items-center gap-2">
                        <img src={p.avatar} alt={p.displayName} className="w-6 h-6 rounded-full" />
                        <span>
                          #{idx + 1} {p.displayName}
                        </span>
                      </span>
                      <span className="font-black text-amber-600">{p.score} pts</span>
                    </button>
                  ))}
              </div>

              {amHost && (
                <button
                  type="button"
                  onClick={() => sendWsEvent('gamehub:play_again', {})}
                  className="min-h-[46px] px-6 rounded-2xl bg-slate-900 text-white text-xs font-black inline-flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Play Again</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live Room Chat Sidebar + Reactions */}
        <div className="lg:col-span-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col overflow-hidden min-h-[280px] max-h-[480px]">
          <div className="px-3.5 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between text-xs font-black text-slate-800">
            <span>Room Chat ({room.players.length} Players)</span>
            <span className="text-[10px] font-bold text-slate-400">Public Room</span>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {room.chat.map((c) => (
              <div
                key={c.id}
                className={`text-xs ${
                  c.isSystem ? 'text-center text-slate-500 italic text-[11px]' : 'flex items-start gap-2'
                }`}
              >
                {!c.isSystem && (
                  <button
                    type="button"
                    onClick={() =>
                      openPlayerPopup({
                        userId: c.userId,
                        displayName: c.displayName,
                        avatar: c.avatar,
                      })
                    }
                    className="shrink-0 mt-0.5"
                  >
                    <img src={c.avatar} alt={c.displayName} className="w-6 h-6 rounded-full object-cover" />
                  </button>
                )}
                <div className="min-w-0">
                  {!c.isSystem && (
                    <button
                      type="button"
                      onClick={() =>
                        openPlayerPopup({
                          userId: c.userId,
                          displayName: c.displayName,
                          avatar: c.avatar,
                        })
                      }
                      className="font-black text-slate-900 hover:underline mr-1.5"
                    >
                      {c.displayName}:
                    </button>
                  )}
                  <span className="text-slate-700 break-words">{c.text}</span>
                </div>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Reaction Strip + Input */}
          <div className="p-2.5 border-t border-slate-200 bg-white space-y-2">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {QUICK_ROOM_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => handleSendReaction(em)}
                  className="min-w-[34px] h-8 rounded-lg bg-slate-100 hover:bg-amber-100 text-sm"
                >
                  {em}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                sendWsEvent('gamehub:chat', { text: chatText.trim() });
                setChatText('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder={mutedSet.has(currentUser.id) ? 'You are muted by host' : 'Message room...'}
                disabled={mutedSet.has(currentUser.id)}
                className="flex-1 min-h-[40px] rounded-xl bg-slate-100 px-3 text-xs text-slate-900 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={mutedSet.has(currentUser.id)}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-900 text-white flex items-center justify-center disabled:opacity-50"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Invite Friends Modal (App Alert + MOTHERLAND Messenger Conversation Invite) */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white text-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">Invite Friends ({room.roomCode})</h3>
                <p className="text-[11px] font-semibold text-slate-500">
                  Send a live room alert or drop the code into MOTHERLAND Messenger
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {friends.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-xs text-slate-500">
                  No friends added yet. Tap any player or open MOTHERLAND Messenger to add friends!
                </p>
                {onOpenMessenger && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowInviteModal(false);
                      onOpenMessenger('friends');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-sky-600 text-white text-xs font-black"
                  >
                    Open MOTHERLAND Messenger
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2">
                {friends.map((fr) => (
                  <div
                    key={fr.id}
                    className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={fr.avatar} alt={fr.displayName} className="w-9 h-9 rounded-full" />
                      <div className="min-w-0">
                        <p className="text-xs font-black truncate">{fr.displayName}</p>
                        <p className="text-[10px] text-slate-500 truncate">@{fr.username}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={messengerInvitedIds[fr.id]}
                        onClick={() => void handleSendMessengerInvite(fr)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1 ${
                          messengerInvitedIds[fr.id]
                            ? 'bg-sky-100 text-sky-700'
                            : 'bg-sky-600 text-white'
                        }`}
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>{messengerInvitedIds[fr.id] ? 'Sent' : 'Chat'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={invitedIds[fr.id]}
                        onClick={() => {
                          setInvitedIds((p) => ({ ...p, [fr.id]: true }));
                          void api.inviteToGameCenterRoom({
                            targetUserId: fr.id,
                            roomId: room.roomId,
                            roomCode: room.roomCode,
                            roomTitle: room.title,
                          });
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black ${
                          invitedIds[fr.id]
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-teal-600 text-white'
                        }`}
                      >
                        {invitedIds[fr.id] ? 'Invited' : 'Ring'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
