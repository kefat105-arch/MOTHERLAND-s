import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  MessageCircle,
  Move,
  Send,
  Users,
  X,
} from 'lucide-react';
import type { RealtimeEvent } from '../../hooks/useRealtime';
import type { UserProfile } from '../../types';
import { useFirebase } from '../../contexts/FirebaseContext';
import {
  joinFirestoreGameChatRoom,
  leaveFirestoreGameChatRoom,
  sendFirestoreGameChatMessage,
  subscribeFirestoreGameChat,
  type GameChatMessageItem,
  type GameChatPlayer,
} from '../../services/firebaseSocialService';
import { MotherlandLogo } from '../layout/MotherlandLogo';
import type { NativeChatZone } from './externalGamesCatalog';

export type MessengerCorner = 'bottom-left' | 'top-left' | 'bottom-right' | 'top-right';

interface GameMessengerOverlayProps {
  gameId: string;
  gameTitle: string;
  nativeChatZone?: NativeChatZone;
  defaultCorner?: MessengerCorner;
  currentUser: UserProfile | null;
  sendWsEvent?: (event: string, payload: Record<string, any>) => boolean;
  subscribeSpyEvents?: (listener: (evt: RealtimeEvent) => void) => () => void;
  /** Optional extra messages synced from local 3D world P2P channel */
  extraMessages?: GameChatMessageItem[];
  extraPlayers?: GameChatPlayer[];
  onMirrorLocalMessage?: (text: string) => void;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (next: boolean) => void;
  hideCollapsedDock?: boolean;
  onUnreadCountChange?: (count: number) => void;
  offsetTopClass?: string;
}

const GUEST_UID_KEY = 'motherland_game_messenger_guest_id_v1';

function getOrCreateGuestMessengerId(): string {
  try {
    const existing = sessionStorage.getItem(GUEST_UID_KEY);
    if (existing) return existing;
    const created = `gm_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(GUEST_UID_KEY, created);
    return created;
  } catch {
    return `gm_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export const GameMessengerOverlay: React.FC<GameMessengerOverlayProps> = ({
  gameId,
  gameTitle,
  nativeChatZone = 'none',
  defaultCorner,
  currentUser,
  sendWsEvent,
  subscribeSpyEvents,
  extraMessages = [],
  extraPlayers = [],
  onMirrorLocalMessage,
  defaultExpanded = false,
  expanded: controlledExpanded,
  onExpandedChange,
  hideCollapsedDock = false,
  onUnreadCountChange,
  offsetTopClass,
}) => {
  const { firebaseUser, isAuthReady } = useFirebase();
  const hasNativeChat = nativeChatZone !== 'none';

  const resolvedInitialCorner: MessengerCorner = useMemo(() => {
    if (defaultCorner) return defaultCorner;
    if (nativeChatZone === 'top-left') return 'top-left';
    return 'bottom-left';
  }, [defaultCorner, nativeChatZone]);

  const [corner, setCorner] = useState<MessengerCorner>(resolvedInitialCorner);
  const [internalExpanded, setInternalExpanded] = useState<boolean>(defaultExpanded);
  const expanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;
  const setExpanded = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(expanded) : next;
      if (controlledExpanded === undefined) {
        setInternalExpanded(resolved);
      }
      onExpandedChange?.(resolved);
    },
    [controlledExpanded, expanded, onExpandedChange]
  );
  const [blurNativeZone, setBlurNativeZone] = useState<boolean>(true);
  const [showPlayersList, setShowPlayersList] = useState<boolean>(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatError, setChatError] = useState('');

  // Transport states (Firestore + WS/HTTP relay)
  const [firestoreMessages, setFirestoreMessages] = useState<GameChatMessageItem[]>([]);
  const [firestorePlayers, setFirestorePlayers] = useState<GameChatPlayer[]>([]);
  const [wsMessages, setWsMessages] = useState<GameChatMessageItem[]>([]);
  const [wsPlayers, setWsPlayers] = useState<GameChatPlayer[]>([]);

  const guestIdRef = useRef<string>(getOrCreateGuestMessengerId());
  const guestWsRef = useRef<WebSocket | null>(null);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  const selfDisplayName = useMemo(
    () =>
      currentUser?.displayName ||
      firebaseUser?.displayName ||
      `Player-${guestIdRef.current.slice(-4).toUpperCase()}`,
    [currentUser?.displayName, firebaseUser?.displayName]
  );

  const selfAvatar = useMemo(
    () => currentUser?.avatar || firebaseUser?.photoURL || undefined,
    [currentUser?.avatar, firebaseUser?.photoURL]
  );

  // Reset corner when game switches
  useEffect(() => {
    setCorner(resolvedInitialCorner);
    setWsMessages([]);
    setWsPlayers([]);
    setFirestoreMessages([]);
    setFirestorePlayers([]);
    setUnreadCount(0);
    setChatError('');
  }, [gameId, resolvedInitialCorner]);

  // 1. Firebase Cloud Firestore per-game chat + active players presence
  useEffect(() => {
    if (!isAuthReady || !firebaseUser) {
      setFirestoreMessages([]);
      setFirestorePlayers([]);
      return;
    }

    let cancelled = false;

    if (firebaseUser.emailVerified) {
      void joinFirestoreGameChatRoom(firebaseUser, gameId, gameTitle, {
        displayName: selfDisplayName,
        avatar: selfAvatar,
      }).catch(() => {});
    }

    const unsub = subscribeFirestoreGameChat(
      firebaseUser,
      gameId,
      (msgs) => {
        if (!cancelled) setFirestoreMessages(msgs);
      },
      (players) => {
        if (!cancelled) setFirestorePlayers(players);
      },
      () => {
        // WS/HTTP fallback keeps chat working even if network/rules stall
      }
    );

    const heartbeat = window.setInterval(() => {
      if (firebaseUser.emailVerified) {
        void joinFirestoreGameChatRoom(firebaseUser, gameId, gameTitle, {
          displayName: selfDisplayName,
          avatar: selfAvatar,
        }).catch(() => {});
      }
    }, 60000);

    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      unsub();
      if (firebaseUser.emailVerified) {
        void leaveFirestoreGameChatRoom(firebaseUser, gameId).catch(() => {});
      }
    };
  }, [isAuthReady, firebaseUser, gameId, gameTitle, selfDisplayName, selfAvatar]);

  // 2. MOTHERLAND Real-Time WebSocket + REST Fallback (for ALL app users, logged-in or guest)
  useEffect(() => {
    let disposed = false;

    // Initial HTTP join + fetch snapshot immediately
    void fetch(`/api/games/live-chat/${encodeURIComponent(gameId)}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        gameTitle,
        guestId: guestIdRef.current,
        displayName: selfDisplayName,
        avatar: selfAvatar,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (disposed || !data) return;
        if (Array.isArray(data.activePlayers)) {
          setWsPlayers(data.activePlayers);
        }
        if (Array.isArray(data.messages)) {
          setWsMessages(
            data.messages.map((m: any) => ({
              ...m,
              source: 'ws' as const,
            }))
          );
        }
      })
      .catch(() => {});

    // Logged-in WS channel via App shell
    if (currentUser && sendWsEvent && subscribeSpyEvents) {
      sendWsEvent('gamechat:join', {
        gameId,
        gameTitle,
        displayName: selfDisplayName,
        avatar: selfAvatar,
      });

      const unsub = subscribeSpyEvents((evt) => {
        if (evt.gameId && evt.gameId !== gameId) return;
        if (evt.type === 'gamechat:state') {
          if (Array.isArray(evt.activePlayers)) setWsPlayers(evt.activePlayers);
          if (Array.isArray(evt.messages)) {
            setWsMessages(evt.messages.map((m: any) => ({ ...m, source: 'ws' as const })));
          }
        } else if (evt.type === 'gamechat:message' && evt.message) {
          const msg: GameChatMessageItem = { ...evt.message, source: 'ws' };
          setWsMessages((prev) => {
            if (prev.some((x) => x.id === msg.id)) return prev;
            return [...prev.slice(-79), msg];
          });
          if (!expandedRef.current) setUnreadCount((c) => c + 1);
        } else if (evt.type === 'gamechat:error' && evt.message) {
          setChatError(String(evt.message));
        }
      });

      return () => {
        disposed = true;
        unsub();
        sendWsEvent('gamechat:leave', { gameId });
      };
    }

    // Guest isolated WS channel (/ws?worldGuest=1) when not logged into MOTHERLAND session
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws?worldGuest=1&guestId=${encodeURIComponent(
      guestIdRef.current
    )}`;
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      guestWsRef.current = ws;
      ws.onopen = () => {
        ws?.send(
          JSON.stringify({
            event: 'gamechat:join',
            payload: {
              gameId,
              gameTitle,
              displayName: selfDisplayName,
              avatar: selfAvatar,
            },
          })
        );
      };
      ws.onmessage = (rawEvt) => {
        try {
          const parsed = JSON.parse(String(rawEvt.data || '{}'));
          const ev = parsed.event || parsed.type;
          const payload = parsed.payload || parsed;
          if (payload?.gameId && payload.gameId !== gameId) return;
          if (ev === 'gamechat:state') {
            if (Array.isArray(payload.activePlayers)) setWsPlayers(payload.activePlayers);
            if (Array.isArray(payload.messages)) {
              setWsMessages(payload.messages.map((m: any) => ({ ...m, source: 'ws' as const })));
            }
          } else if (ev === 'gamechat:message' && payload.message) {
            const msg: GameChatMessageItem = { ...payload.message, source: 'ws' };
            setWsMessages((prev) => {
              if (prev.some((x) => x.id === msg.id)) return prev;
              return [...prev.slice(-79), msg];
            });
            if (!expandedRef.current) setUnreadCount((c) => c + 1);
          }
        } catch {
          // ignore malformed frame
        }
      };
    } catch {
      // REST fallback remains active
    }

    return () => {
      disposed = true;
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'gamechat:leave', payload: { gameId } }));
          }
          ws.close();
        } catch {
          // ignore
        }
      }
      if (guestWsRef.current === ws) guestWsRef.current = null;
    };
  }, [gameId, gameTitle, currentUser, sendWsEvent, subscribeSpyEvents, selfDisplayName, selfAvatar]);

  // Merge active players across Firestore, WS, and optional local 3D world P2P
  const mergedPlayers = useMemo(() => {
    const byKey = new Map<string, GameChatPlayer>();
    const addPlayer = (p: GameChatPlayer) => {
      const key = p.uid || p.displayName.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, p);
    };
    wsPlayers.forEach(addPlayer);
    firestorePlayers.forEach(addPlayer);
    extraPlayers.forEach(addPlayer);

    const selfKey = currentUser?.id || firebaseUser?.uid || guestIdRef.current;
    if (!byKey.has(selfKey)) {
      byKey.set(selfKey, {
        uid: selfKey,
        displayName: selfDisplayName,
        avatar: selfAvatar,
        lastSeenMs: Date.now(),
      });
    }
    return Array.from(byKey.values());
  }, [
    wsPlayers,
    firestorePlayers,
    extraPlayers,
    currentUser?.id,
    firebaseUser?.uid,
    selfDisplayName,
    selfAvatar,
  ]);

  // Merge & deduplicate messages chronologically
  const mergedMessages = useMemo(() => {
    const map = new Map<string, GameChatMessageItem>();
    for (const m of [...wsMessages, ...firestoreMessages, ...extraMessages]) {
      const dedupeKey = m.id || `${m.senderName}_${m.text}_${Math.floor(m.createdAtMs / 2000)}`;
      if (!map.has(dedupeKey)) {
        map.set(dedupeKey, m);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => a.createdAtMs - b.createdAtMs)
      .slice(-60);
  }, [wsMessages, firestoreMessages, extraMessages]);

  useEffect(() => {
    if (expanded && listScrollRef.current) {
      listScrollRef.current.scrollTop = listScrollRef.current.scrollHeight;
      setUnreadCount(0);
    }
  }, [expanded, mergedMessages.length]);

  useEffect(() => {
    onUnreadCountChange?.(unreadCount);
  }, [unreadCount, onUnreadCountChange]);

  const handleCycleCorner = useCallback(() => {
    const order: MessengerCorner[] = ['bottom-left', 'top-left', 'top-right', 'bottom-right'];
    setCorner((prev) => order[(order.indexOf(prev) + 1) % order.length]);
  }, []);

  const handleSend = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const text = draft.trim().slice(0, 500);
      if (!text || sending) return;
      setSending(true);
      setChatError('');
      setDraft('');

      const clientMsgId = `gm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      // Mirror to 3D world P2P channel if inside 3D world
      onMirrorLocalMessage?.(text);

      // Optimistic local echo if offline/isolated
      const selfUid = currentUser?.id || firebaseUser?.uid || guestIdRef.current;

      // 1. Send via WS or Guest WS
      let sentViaWs = false;
      if (currentUser && sendWsEvent) {
        sentViaWs = sendWsEvent('gamechat:send', {
          gameId,
          text,
          clientMsgId,
        });
      } else if (guestWsRef.current && guestWsRef.current.readyState === WebSocket.OPEN) {
        try {
          guestWsRef.current.send(
            JSON.stringify({
              event: 'gamechat:send',
              payload: { gameId, text, clientMsgId },
            })
          );
          sentViaWs = true;
        } catch {
          sentViaWs = false;
        }
      }

      // 2. Fallback REST send if WS wasn't open
      if (!sentViaWs) {
        try {
          const resp = await fetch(`/api/games/live-chat/${encodeURIComponent(gameId)}/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              text,
              guestId: guestIdRef.current,
            }),
          });
          if (resp.ok) {
            const json = await resp.json().catch(() => null);
            if (json?.message) {
              setWsMessages((prev) =>
                prev.some((x) => x.id === json.message.id)
                  ? prev
                  : [...prev.slice(-79), { ...json.message, source: 'ws' }]
              );
            }
          }
        } catch {
          setWsMessages((prev) => [
            ...prev.slice(-79),
            {
              id: clientMsgId,
              gameId,
              senderUid: selfUid,
              senderName: selfDisplayName,
              senderAvatar: selfAvatar,
              text,
              createdAtMs: Date.now(),
              source: 'ws',
            },
          ]);
        }
      }

      // 3. Also persist to Cloud Firestore when verified Google/Firebase user is connected
      if (firebaseUser?.emailVerified) {
        void sendFirestoreGameChatMessage(firebaseUser, gameId, text, {
          displayName: selfDisplayName,
          avatar: selfAvatar,
        }).catch(() => {});
      }

      setSending(false);
    },
    [
      draft,
      sending,
      onMirrorLocalMessage,
      currentUser,
      firebaseUser,
      sendWsEvent,
      gameId,
      selfDisplayName,
      selfAvatar,
    ]
  );

  const cornerPositionClass = useMemo(() => {
    switch (corner) {
      case 'top-left':
        return `${offsetTopClass || 'top-2'} left-2`;
      case 'top-right':
        return `${offsetTopClass || 'top-2'} right-2`;
      case 'bottom-right':
        return 'bottom-2 right-2';
      case 'bottom-left':
      default:
        return 'bottom-2 left-2';
    }
  }, [corner, offsetTopClass]);

  const latestMessage = mergedMessages[mergedMessages.length - 1];

  return (
    <>
      {/* Native Chat Blur Shield: blurs the third-party game's built-in chat box corner underneath our Messenger */}
      {hasNativeChat && blurNativeZone && (
        <div
          data-testid="native-chat-blur-shield"
          aria-hidden="true"
          className={`pointer-events-none absolute z-20 ${
            nativeChatZone === 'top-left' ? 'top-1.5 left-1.5' : 'bottom-1.5 left-1.5'
          } w-[250px] sm:w-[310px] ${
            expanded ? 'h-[270px]' : 'h-[118px]'
          } rounded-2xl backdrop-blur-xl bg-[#090B10]/55 border border-white/10 transition-all duration-200`}
        />
      )}

      {/* MOTHERLAND In-Game Messenger Dock / Drawer */}
      {(!hideCollapsedDock || expanded) && (
      <div
        data-testid="game-messenger-overlay"
        onPointerDown={(e) => e.stopPropagation()}
        className={`absolute z-30 ${cornerPositionClass} max-w-[calc(100%-16px)] transition-all duration-200`}
      >
        {!expanded ? (
          <div className="w-[238px] sm:w-[292px] rounded-2xl bg-[#11151E]/90 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden text-white">
            <div className="px-2.5 py-2 flex items-center justify-between gap-2">
              <button
                type="button"
                data-testid="game-messenger-expand-btn"
                onClick={() => {
                  setExpanded(true);
                  setUnreadCount(0);
                }}
                className="flex-1 min-w-0 flex items-center gap-2 text-left"
              >
                <MotherlandLogo size={18} showText={false} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-extrabold text-white truncate">
                      MOTHERLAND Chat
                    </span>
                    <span className="text-[10px] font-bold text-[#00E58F] tabular-nums shrink-0">
                      {mergedPlayers.length} Playing
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-300 truncate">
                    {latestMessage
                      ? `${latestMessage.senderName}: ${latestMessage.text}`
                      : hasNativeChat
                      ? 'Native chat blurred · Tap to message'
                      : `Chat with ${gameTitle} players`}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#00B06F] text-white text-[10px] font-bold tabular-nums">
                    {unreadCount}
                  </span>
                )}
                {hasNativeChat && (
                  <button
                    type="button"
                    onClick={() => setBlurNativeZone((b) => !b)}
                    title={blurNativeZone ? 'Native Chat Blur ON' : 'Native Chat Blur OFF'}
                    aria-label="Toggle Native Chat Blur"
                    className={`w-7 h-7 rounded-lg flex items-center justify-center border text-xs ${
                      blurNativeZone
                        ? 'bg-[#00B06F]/25 border-[#00B06F]/50 text-[#00E58F]'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    {blurNativeZone ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(true);
                    setUnreadCount(0);
                  }}
                  aria-label="Open Game Messenger"
                  className="w-7 h-7 rounded-lg bg-[#00B06F] hover:bg-[#00C87D] text-white flex items-center justify-center"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            data-testid="game-messenger-panel"
            className="w-[265px] sm:w-[320px] rounded-2xl bg-[#10141D]/92 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden flex flex-col text-white"
          >
            {/* Header */}
            <div className="px-3 py-2 border-b border-white/10 bg-[#161B26]/90 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <MotherlandLogo size={18} showText={false} />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">
                    MOTHERLAND Messenger
                  </p>
                  <p className="text-[10px] text-[#00E58F] truncate tabular-nums">
                    {gameTitle} · {mergedPlayers.length} playing now
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowPlayersList((v) => !v)}
                  title="Active Players in This Game"
                  aria-label="Active Players in This Game"
                  className={`h-7 px-2 rounded-lg text-[10px] font-bold flex items-center gap-1 border ${
                    showPlayersList
                      ? 'bg-white text-[#111216] border-white'
                      : 'bg-white/10 text-slate-200 border-white/10 hover:bg-white/15'
                  }`}
                >
                  <Users className="w-3 h-3" />
                  <span className="tabular-nums">{mergedPlayers.length}</span>
                </button>

                {hasNativeChat && (
                  <button
                    type="button"
                    onClick={() => setBlurNativeZone((b) => !b)}
                    title={blurNativeZone ? 'Hide Blur Cover' : 'Blur Game Native Chat'}
                    aria-label="Toggle Native Chat Blur"
                    className={`w-7 h-7 rounded-lg flex items-center justify-center border ${
                      blurNativeZone
                        ? 'bg-[#00B06F]/25 border-[#00B06F]/50 text-[#00E58F]'
                        : 'bg-white/10 border-white/10 text-slate-300'
                    }`}
                  >
                    {blurNativeZone ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCycleCorner}
                  title="Move Messenger Corner"
                  aria-label="Move Messenger Corner"
                  className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 flex items-center justify-center"
                >
                  <Move className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  title="Minimize Messenger"
                  aria-label="Minimize Messenger"
                  className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 flex items-center justify-center"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Active Players Strip (Strictly players currently playing THIS game) */}
            {showPlayersList && (
              <div className="px-3 py-2 bg-[#0B0E14]/90 border-b border-white/10 max-h-24 overflow-y-auto space-y-1">
                <p className="text-[10px] font-bold text-slate-400">
                  এখন এই গেমে খেলছেন ({mergedPlayers.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {mergedPlayers.map((pl) => (
                    <span
                      key={pl.uid}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-semibold text-slate-100"
                    >
                      <MessageCircle className="w-2.5 h-2.5 text-[#00E58F]" />
                      <span className="truncate max-w-[110px]">{pl.displayName}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Live Per-Game Chat Messages */}
            <div
              ref={listScrollRef}
              className="h-36 sm:h-44 overflow-y-auto px-3 py-2 space-y-1.5 text-xs"
            >
              {mergedMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-2 text-[11px] text-slate-400 space-y-1">
                  <p className="font-semibold text-slate-200">
                    শুধু {gameTitle}-এর প্লেয়ারদের মেসেঞ্জার
                  </p>
                  <p>
                    যারা এখন আপনার অ্যাপ থেকে এই গেমটি খেলছেন, তারা এখানে সরাসরি চ্যাট করতে পারবেন।
                  </p>
                </div>
              ) : (
                mergedMessages.map((msg) => {
                  const isMine =
                    msg.senderUid === currentUser?.id ||
                    msg.senderUid === firebaseUser?.uid ||
                    msg.senderUid === guestIdRef.current;
                  return (
                    <div
                      key={msg.id}
                      className={`leading-snug break-words rounded-lg px-2 py-1 ${
                        isMine ? 'bg-[#00B06F]/20 border border-[#00B06F]/30' : 'bg-white/5'
                      }`}
                    >
                      <span
                        className={`font-bold ${
                          isMine ? 'text-[#00E58F]' : 'text-sky-300'
                        }`}
                      >
                        {msg.senderName}:{' '}
                      </span>
                      <span className="text-slate-100">{msg.text}</span>
                    </div>
                  );
                })
              )}
            </div>

            {chatError && (
              <div className="px-3 py-1 bg-rose-950/80 text-[10px] text-rose-200 flex items-center justify-between">
                <span className="truncate">{chatError}</span>
                <button type="button" onClick={() => setChatError('')}>
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Input Form */}
            <form
              onSubmit={handleSend}
              className="p-2 border-t border-white/10 bg-[#141923]/90 flex items-center gap-1.5"
            >
              <input
                type="text"
                data-testid="game-messenger-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="এই গেমের প্লেয়ারদের মেসেজ দিন..."
                maxLength={500}
                className="flex-1 h-8 rounded-xl bg-white/10 border border-white/10 focus:border-[#00B06F] px-2.5 text-xs text-white placeholder-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="game-messenger-send-btn"
                disabled={sending || !draft.trim()}
                aria-label="Send Game Message"
                className="w-8 h-8 rounded-xl bg-[#00B06F] hover:bg-[#00C87D] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
      )}
    </>
  );
};
