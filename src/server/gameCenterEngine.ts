import crypto from 'crypto';
import type {
  GameRoomChatMessage,
  GameRoomFullState,
  GameRoomPlayer,
  GameRoomSummary,
} from '../types/gameCenter';
import { getReferenceGameById } from '../shared/gameCenterCatalog.ts';
import { gameCenterStore } from './gameCenterStore.ts';
import { db } from './database.ts';

export interface GameCenterUserInfo {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
}

interface InternalRoom {
  roomId: string;
  roomCode: string;
  gameId: string;
  title: string;
  mode: string;
  hostId: string;
  isPrivate: boolean;
  hasPassword: boolean;
  passwordHash?: string;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  players: GameRoomPlayer[];
  chat: GameRoomChatMessage[];
  phase: string;
  phaseEndsAt: number | null;
  round: number;
  winnerIds: string[];
  winnerLabel?: string;
  createdAt: string;
  publicState: Record<string, any>;
  privateByUser: Map<string, Record<string, any>>;
  serverSecrets: Record<string, any>;
  mutedUserIds: Set<string>;
  kickedUserIds: Set<string>;
  timer: NodeJS.Timeout | null;
}

function hashPassword(raw: string): string {
  return crypto.createHash('sha256').update(`ml_gc_${raw}`).digest('hex');
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'ML-';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

const SPY_WORD_PAIRS: Array<{
  category: string;
  citizen: string;
  spy: string;
  candidates: string[];
}> = [
  {
    category: 'Bangladeshi Food',
    citizen: 'Biryani',
    spy: 'Tehari',
    candidates: ['Biryani', 'Tehari', 'Khichuri', 'Polao', 'Morog Polao', 'Haleem'],
  },
  {
    category: 'Transport',
    citizen: 'Rickshaw',
    spy: 'CNG Auto',
    candidates: ['Rickshaw', 'CNG Auto', 'Bicycle', 'Bus', 'Motorbike', 'Launch Boat'],
  },
  {
    category: 'Nature',
    citizen: 'Sundarbans',
    spy: 'Bandarban',
    candidates: ['Sundarbans', 'Bandarban', 'Sajek Valley', 'Coxs Bazar', 'Sylhet Tea Garden', 'Saint Martin'],
  },
  {
    category: 'Drinks',
    citizen: 'Milk Tea',
    spy: 'Black Coffee',
    candidates: ['Milk Tea', 'Black Coffee', 'Lemon Tea', 'Lassi', 'Mango Juice', 'Hot Chocolate'],
  },
  {
    category: 'Sports',
    citizen: 'Cricket',
    spy: 'Football',
    candidates: ['Cricket', 'Football', 'Badminton', 'Tennis', 'Volleyball', 'Hockey'],
  },
  {
    category: 'Desserts',
    citizen: 'Roshogolla',
    spy: 'Gulab Jamun',
    candidates: ['Roshogolla', 'Gulab Jamun', 'Mishti Doi', 'Chomchom', 'Pitha', 'Payesh'],
  },
  {
    category: 'Music',
    citizen: 'Guitar',
    spy: 'Violin',
    candidates: ['Guitar', 'Violin', 'Piano', 'Harmonium', 'Flute', 'Tabla'],
  },
  {
    category: 'Places',
    citizen: 'Airport',
    spy: 'Train Station',
    candidates: ['Airport', 'Train Station', 'Bus Terminal', 'Ferry Ghat', 'Hospital', 'Shopping Mall'],
  },
  {
    category: 'Seasons',
    citizen: 'Monsoon',
    spy: 'Winter',
    candidates: ['Monsoon', 'Winter', 'Summer', 'Spring', 'Autumn', 'Late Autumn'],
  },
  {
    category: 'Devices',
    citizen: 'Smartphone',
    spy: 'Tablet',
    candidates: ['Smartphone', 'Tablet', 'Laptop', 'Smartwatch', 'Desktop PC', 'Headphones'],
  },
];

const CAFE_CARD_POOL = [
  { id: 'espresso', name: 'Espresso Boost', desc: '+30 Stars safely', kind: 'gain', value: 30 },
  { id: 'double_tip', name: 'VIP Tip Jar', desc: '+45 Stars (risk if trapped)', kind: 'tip', value: 45 },
  { id: 'shield', name: 'Barista Shield', desc: 'Blocks traps & steals +15★', kind: 'shield', value: 15 },
  { id: 'tart_trap', name: 'Poisoned Tart', desc: 'Target loses -25 Stars', kind: 'trap', value: 25 },
  { id: 'swap_order', name: 'Order Swap', desc: 'Steal 20 Stars from target', kind: 'steal', value: 20 },
];

interface MicGrabSong {
  id: string;
  category: 'bangla' | 'english';
  title: string;
  lyric: string;
  bpm: number;
  melodyNotes: number[];
}

const BANGLA_MIC_SONGS: MicGrabSong[] = [
  {
    id: 'bn_1',
    category: 'bangla',
    title: 'Padma Nodi Dheu (Folk Acoustic)',
    lyric: 'নদীর ঢেউয়ে ভাসে আমার গানের সুর, মেঘের ডানায় উড়ে যাই বহুদূর!',
    bpm: 94,
    melodyNotes: [261.63, 293.66, 329.63, 392.0, 329.63, 293.66, 261.63, 220.0],
  },
  {
    id: 'bn_2',
    category: 'bangla',
    title: 'Dhaka Raater Taray (Indie Night)',
    lyric: 'শহরের নীল আলোয় আজ গানের আসর, বন্ধুদের সাথে ভরে উঠুক এই প্রহর!',
    bpm: 108,
    melodyNotes: [293.66, 349.23, 392.0, 440.0, 392.0, 349.23, 329.63, 293.66],
  },
  {
    id: 'bn_3',
    category: 'bangla',
    title: 'Borsha Bikel Melody',
    lyric: 'ঝুম বৃষ্টি নামুক মনে প্রাণে আজ, সুরের তালে হারিয়ে যাক সব কাজ!',
    bpm: 88,
    melodyNotes: [246.94, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66],
  },
];

const ENGLISH_MIC_SONGS: MicGrabSong[] = [
  {
    id: 'en_1',
    category: 'english',
    title: 'Chasing Neon Rain (Pop Synth)',
    lyric: 'Under the city lights we sing tonight, let the rhythm fly high across the sky!',
    bpm: 112,
    melodyNotes: [261.63, 329.63, 392.0, 523.25, 493.88, 392.0, 329.63, 293.66],
  },
  {
    id: 'en_2',
    category: 'english',
    title: 'Midnight Starlight Stage',
    lyric: 'Hold the mic and own the stage tonight, every heartbeat glows in neon light!',
    bpm: 122,
    melodyNotes: [220.0, 261.63, 329.63, 440.0, 392.0, 329.63, 293.66, 261.63],
  },
  {
    id: 'en_3',
    category: 'english',
    title: 'Golden Horizon Acoustic',
    lyric: 'Sing it loud beneath the open stars, this moment on the stage is truly ours!',
    bpm: 96,
    melodyNotes: [196.0, 246.94, 293.66, 392.0, 329.66, 293.66, 246.94, 196.0],
  },
];

const ALL_MIC_GRAB_SONGS: MicGrabSong[] = [...BANGLA_MIC_SONGS, ...ENGLISH_MIC_SONGS];

const DRAWING_WORDS = [
  'Lighthouse',
  'Umbrella',
  'Spaceship',
  'Butterfly',
  'Volcano',
  'Submarine',
  'Guitar',
  'Snowman',
  'Telescope',
  'Waterfall',
  'Biryani Pot',
  'Rickshaw',
  'Windmill',
  'Crown',
  'Rainbow',
  'Compass',
  'Helicopter',
  'Campfire',
];

type CardColor = 'red' | 'teal' | 'gold' | 'violet' | 'wild';
interface OhMyCard {
  id: string;
  color: CardColor;
  value: string;
}

function buildOhMyDeck(): OhMyCard[] {
  const colors: Array<'red' | 'teal' | 'gold' | 'violet'> = ['red', 'teal', 'gold', 'violet'];
  const values = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', '+2'];
  const deck: OhMyCard[] = [];
  let seq = 0;
  for (const c of colors) {
    for (const v of values) {
      deck.push({ id: `c_${seq++}`, color: c, value: v });
      deck.push({ id: `c_${seq++}`, color: c, value: v });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ id: `c_${seq++}`, color: 'wild', value: 'wild' });
    deck.push({ id: `c_${seq++}`, color: 'wild', value: '+4' });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function buildJackarooDeck(): Array<{ id: string; rank: string; suit: string }> {
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const suits = ['♠', '♥', '♦', '♣'];
  const deck: Array<{ id: string; rank: string; suit: string }> = [];
  let seq = 0;
  for (const s of suits) {
    for (const r of ranks) {
      deck.push({ id: `jk_${seq++}`, rank: r, suit: s });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function createInitialCarromPieces(): Array<{
  id: string;
  type: 'white' | 'black' | 'queen';
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}> {
  // Normalized 0..1000 board coordinate space (center 500, 500)
  const pieces: Array<{
    id: string;
    type: 'white' | 'black' | 'queen';
    x: number;
    y: number;
    vx: number;
    vy: number;
    pocketed: boolean;
  }> = [{ id: 'queen', type: 'queen', x: 500, y: 500, vx: 0, vy: 0, pocketed: false }];

  // Inner ring: 6 alternating white/black around center
  const r1 = 36;
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3;
    pieces.push({
      id: `p_in_${i}`,
      type: i % 2 === 0 ? 'white' : 'black',
      x: Math.round(500 + Math.cos(ang) * r1),
      y: Math.round(500 + Math.sin(ang) * r1),
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }
  // Outer ring: 12 pieces (6 white, 6 black)
  const r2 = 72;
  for (let i = 0; i < 12; i++) {
    const ang = (i * Math.PI) / 6;
    pieces.push({
      id: `p_out_${i}`,
      type: i % 2 === 0 ? 'white' : 'black',
      x: Math.round(500 + Math.cos(ang) * r2),
      y: Math.round(500 + Math.sin(ang) * r2),
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }
  return pieces;
}

export class GameCenterEngine {
  private rooms = new Map<string, InternalRoom>();
  private userRoomMap = new Map<string, string>();
  private recentlyJoinedByUser = new Map<string, string[]>(); // userId -> roomIds
  private emitToUser: (userId: string, event: string, payload: Record<string, any>) => void;

  constructor(emitToUser: (userId: string, event: string, payload: Record<string, any>) => void) {
    this.emitToUser = emitToUser;
  }

  private clearTimer(room: InternalRoom): void {
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
  }

  private setPhaseTimer(room: InternalRoom, ms: number, fn: () => void): void {
    this.clearTimer(room);
    room.phaseEndsAt = Date.now() + ms;
    room.timer = setTimeout(() => {
      room.timer = null;
      fn();
    }, ms);
    room.timer.unref?.();
  }

  private broadcastRoom(room: InternalRoom): void {
    for (const p of room.players) {
      this.emitToUser(p.userId, 'gamehub:state', {
        room: this.toFullStateForUser(room, p.userId),
      });
    }
  }

  private pushSystemChat(room: InternalRoom, text: string): void {
    const msg: GameRoomChatMessage = {
      id: `gsys_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      userId: 'system',
      displayName: 'System',
      avatar: '',
      text,
      isSystem: true,
      createdAt: new Date().toISOString(),
    };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat = room.chat.slice(-100);
  }

  private toSummary(room: InternalRoom, friendIds?: Set<string>): GameRoomSummary {
    const host = room.players.find((p) => p.userId === room.hostId) || room.players[0];
    return {
      roomId: room.roomId,
      roomCode: room.roomCode,
      gameId: room.gameId,
      title: room.title,
      mode: room.mode,
      hostId: room.hostId,
      hostName: host?.displayName || 'Host',
      isPrivate: room.isPrivate,
      hasPassword: room.hasPassword,
      maxPlayers: room.maxPlayers,
      playerCount: room.players.length,
      status: room.status,
      createdAt: room.createdAt,
      isFriendHost: friendIds ? friendIds.has(room.hostId) : false,
      playersPreview: room.players.slice(0, 5).map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        avatar: p.avatar,
      })),
    };
  }

  private toFullStateForUser(room: InternalRoom, userId: string): GameRoomFullState {
    return {
      roomId: room.roomId,
      roomCode: room.roomCode,
      gameId: room.gameId,
      title: room.title,
      mode: room.mode,
      hostId: room.hostId,
      isPrivate: room.isPrivate,
      hasPassword: room.hasPassword,
      maxPlayers: room.maxPlayers,
      status: room.status,
      players: room.players.map((p) => ({ ...p })),
      chat: room.chat.slice(-80),
      phase: room.phase,
      phaseEndsAt: room.phaseEndsAt,
      serverTime: Date.now(),
      round: room.round,
      winnerIds: [...room.winnerIds],
      winnerLabel: room.winnerLabel,
      mutedUserIds: Array.from(room.mutedUserIds),
      publicGameState: room.publicState,
      privateGameState: room.privateByUser.get(userId) || null,
    };
  }

  async listRooms(params: {
    viewerId?: string;
    filter?: 'all' | 'public' | 'private' | 'available' | 'friends' | 'recent';
    gameId?: string;
    search?: string;
  }): Promise<GameRoomSummary[]> {
    const friendIds = params.viewerId
      ? new Set(await gameCenterStoreIds(params.viewerId))
      : undefined;
    const recentIds = params.viewerId
      ? new Set(this.recentlyJoinedByUser.get(params.viewerId) || [])
      : new Set<string>();

    const q = (params.search || '').trim().toLowerCase();
    const list: GameRoomSummary[] = [];

    for (const room of this.rooms.values()) {
      const isMember = params.viewerId && room.players.some((p) => p.userId === params.viewerId);
      const isFriendHost = friendIds ? friendIds.has(room.hostId) : false;

      if (params.gameId && params.gameId !== 'all' && room.gameId !== params.gameId) continue;

      if (params.filter === 'public' && room.isPrivate) continue;
      if (params.filter === 'private' && !room.isPrivate) continue;
      if (params.filter === 'available') {
        if (room.status !== 'waiting' || room.players.length >= room.maxPlayers || room.isPrivate) continue;
      }
      if (params.filter === 'friends' && !isFriendHost && !isMember) continue;
      if (params.filter === 'recent' && !recentIds.has(room.roomId)) continue;

      // Hide private rooms unless explicitly filtered to private/friends/member or exact code search
      if (
        room.isPrivate &&
        !isMember &&
        !isFriendHost &&
        params.filter !== 'private' &&
        (!q || room.roomCode.toLowerCase() !== q)
      ) {
        continue;
      }

      if (q) {
        const match =
          room.title.toLowerCase().includes(q) ||
          room.roomCode.toLowerCase().includes(q) ||
          room.gameId.toLowerCase().includes(q);
        if (!match) continue;
      }

      list.push(this.toSummary(room, friendIds));
    }

    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list;
  }

  async createRoom(
    user: GameCenterUserInfo,
    params: {
      gameId: string;
      title?: string;
      mode?: string;
      isPrivate?: boolean;
      password?: string;
      maxPlayers?: number;
    }
  ): Promise<{ ok: boolean; error?: string; room?: GameRoomFullState }> {
    const catalog = getReferenceGameById(params.gameId);
    if (!catalog) return { ok: false, error: 'Invalid game selected' };

    const rawPass = (params.password || '').trim();
    const cap = Math.min(
      catalog.maxPlayers,
      Math.max(catalog.minPlayers, Number(params.maxPlayers) || catalog.maxPlayers)
    );
    const mode =
      catalog.modes.find((m) => m.id === params.mode)?.id || catalog.modes[0]?.id || 'standard';

    const roomId = `gr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const room: InternalRoom = {
      roomId,
      roomCode: makeRoomCode(),
      gameId: catalog.id,
      title: (params.title || `${catalog.title} Room`).trim().slice(0, 60),
      mode,
      hostId: user.id,
      isPrivate: Boolean(params.isPrivate),
      hasPassword: Boolean(rawPass),
      passwordHash: rawPass ? hashPassword(rawPass) : undefined,
      maxPlayers: cap,
      status: 'waiting',
      players: [],
      chat: [],
      phase: 'lobby',
      phaseEndsAt: null,
      round: 0,
      winnerIds: [],
      createdAt: new Date().toISOString(),
      publicState: {},
      privateByUser: new Map(),
      serverSecrets: {},
      mutedUserIds: new Set(),
      kickedUserIds: new Set(),
      timer: null,
    };
    this.rooms.set(roomId, room);
    await gameCenterStore.incrementCounter(user.id, 'roomsCreated');
    return this.joinRoom(user, { roomId, password: rawPass });
  }

  async matchmakeRoom(
    user: GameCenterUserInfo,
    params: { gameId: string; mode?: string }
  ): Promise<{ ok: boolean; error?: string; room?: GameRoomFullState; matchedExisting?: boolean }> {
    const catalog = getReferenceGameById(params.gameId);
    if (!catalog) return { ok: false, error: 'Invalid game selected' };

    const reqMode = (params.mode || '').trim();
    const resolvedMode =
      catalog.modes.find((m) => m.id === reqMode)?.id || catalog.modes[0]?.id || 'standard';

    // Already inside a waiting room for same game/mode -> sync cleanly
    const current = this.getUserRoom(user.id);
    if (
      current &&
      current.gameId === catalog.id &&
      current.status === 'waiting' &&
      (!reqMode || reqMode === 'quick_play' || current.mode === resolvedMode)
    ) {
      return { ok: true, room: this.toFullStateForUser(current, user.id), matchedExisting: true };
    }

    // Look for an open public non-password waiting room matching gameId + mode
    const candidates: InternalRoom[] = [];
    for (const r of this.rooms.values()) {
      if (r.gameId !== catalog.id) continue;
      if (r.status !== 'waiting' || r.isPrivate || r.hasPassword) continue;
      if (r.players.length >= r.maxPlayers) continue;
      if (r.kickedUserIds.has(user.id)) continue;
      if (reqMode && reqMode !== 'quick_play' && r.mode !== resolvedMode) continue;

      let blockedConflict = false;
      for (const m of r.players) {
        if (await db.isBlocked(m.userId, user.id)) {
          blockedConflict = true;
          break;
        }
      }
      if (blockedConflict) continue;
      candidates.push(r);
    }

    // Prefer rooms closest to filling up (most real players waiting)
    candidates.sort((a, b) => b.players.length - a.players.length);
    if (candidates.length > 0) {
      const joined = await this.joinRoom(user, { roomId: candidates[0].roomId });
      return { ...joined, matchedExisting: true };
    }

    // Create a fresh public room ready for others to match into
    const modeObj = catalog.modes.find((m) => m.id === resolvedMode);
    const created = await this.createRoom(user, {
      gameId: catalog.id,
      title: modeObj ? `${catalog.title} · ${modeObj.label}` : `${catalog.title} Lobby`,
      mode: resolvedMode,
      isPrivate: false,
    });
    return { ...created, matchedExisting: false };
  }

  async joinRoom(
    user: GameCenterUserInfo,
    params: { roomId?: string; roomCode?: string; password?: string }
  ): Promise<{ ok: boolean; error?: string; room?: GameRoomFullState }> {
    let room: InternalRoom | undefined;
    if (params.roomId) {
      room = this.rooms.get(params.roomId);
    } else if (params.roomCode) {
      const codeUpper = params.roomCode.trim().toUpperCase();
      for (const r of this.rooms.values()) {
        if (r.roomCode.toUpperCase() === codeUpper) {
          room = r;
          break;
        }
      }
    }
    if (!room) return { ok: false, error: 'Game room not found' };

    if (room.kickedUserIds.has(user.id)) {
      return { ok: false, error: 'You were removed from this room by the host' };
    }
    for (const member of room.players) {
      if (member.userId !== user.id && (await db.isBlocked(member.userId, user.id))) {
        return { ok: false, error: 'Cannot join room due to a player block setting' };
      }
    }

    const already = room.players.find((p) => p.userId === user.id);
    if (!already) {
      if (room.players.length >= room.maxPlayers) {
        return { ok: false, error: 'Room is full' };
      }
      if (room.status === 'playing') {
        return { ok: false, error: 'Match already in progress' };
      }
      if (room.hasPassword && room.hostId !== user.id) {
        const provided = hashPassword((params.password || '').trim());
        if (provided !== room.passwordHash) {
          return { ok: false, error: 'Incorrect room password' };
        }
      }
    }

    const prevId = this.userRoomMap.get(user.id);
    if (prevId && prevId !== room.roomId) {
      this.leaveRoom(user.id);
    }

    this.userRoomMap.set(user.id, room.roomId);
    const recent = this.recentlyJoinedByUser.get(user.id) || [];
    this.recentlyJoinedByUser.set(user.id, [
      room.roomId,
      ...recent.filter((id) => id !== room.roomId),
    ].slice(0, 15));

    if (!already) {
      room.players.push({
        userId: user.id,
        displayName: user.displayName,
        username: user.username,
        avatar: user.avatar,
        seatIndex: room.players.length,
        isHost: room.hostId === user.id,
        isReady: room.hostId === user.id,
        isConnected: true,
        score: 0,
        team: room.players.length % 2 === 0 ? 'A' : 'B',
      });
      this.pushSystemChat(room, `${user.displayName} joined the room`);
    } else {
      already.isConnected = true;
    }

    await gameCenterStore.recordRecentlyPlayed(user.id, {
      gameId: room.gameId,
      title: getReferenceGameById(room.gameId)?.title || room.title,
      playedAt: new Date().toISOString(),
      mode: room.mode,
    });

    this.broadcastRoom(room);
    return { ok: true, room: this.toFullStateForUser(room, user.id) };
  }

  leaveRoom(userId: string): void {
    const roomId = this.userRoomMap.get(userId);
    if (!roomId) return;
    this.userRoomMap.delete(userId);
    const room = this.rooms.get(roomId);
    if (!room) return;

    const leaving = room.players.find((p) => p.userId === userId);
    room.players = room.players.filter((p) => p.userId !== userId);
    room.privateByUser.delete(userId);

    this.emitToUser(userId, 'gamehub:left', { roomId });

    if (room.players.length === 0) {
      this.clearTimer(room);
      this.rooms.delete(roomId);
      return;
    }

    room.players.forEach((p, idx) => {
      p.seatIndex = idx;
    });

    if (room.hostId === userId) {
      room.hostId = room.players[0].userId;
      room.players[0].isHost = true;
      room.players[0].isReady = true;
      this.pushSystemChat(room, `${room.players[0].displayName} is now the Room Host`);
    } else if (leaving) {
      this.pushSystemChat(room, `${leaving.displayName} left the room`);
    }

    if (room.gameId === 'whos_the_spy' && room.status === 'playing' && Array.isArray(room.publicState.aliveIds)) {
      room.publicState.aliveIds = room.publicState.aliveIds.filter((id: string) => id !== userId);
      if (room.phase === 'clue' && room.publicState.currentTurnUserId === userId) {
        const clues: Array<{ round: number; userId: string }> = room.publicState.clues || [];
        const submitted = new Set(clues.filter((c) => c.round === room.round).map((c) => c.userId));
        room.publicState.currentTurnUserId =
          room.publicState.aliveIds.find((id: string) => !submitted.has(id)) || null;
      }
    }

    this.broadcastRoom(room);
  }

  toggleReady(userId: string): { ok: boolean; error?: string } {
    const room = this.getUserRoom(userId);
    if (!room) return { ok: false, error: 'Not in a room' };
    if (room.status !== 'waiting') return { ok: false, error: 'Game already started' };
    const p = room.players.find((x) => x.userId === userId);
    if (!p) return { ok: false, error: 'Player missing' };
    p.isReady = !p.isReady;
    this.broadcastRoom(room);
    return { ok: true };
  }

  sendChat(userId: string, text: string): void {
    const room = this.getUserRoom(userId);
    if (!room) return;
    if (room.mutedUserIds.has(userId)) {
      this.emitToUser(userId, 'gamehub:error', {
        message: 'You are muted in this room by the host.',
      });
      return;
    }
    const p = room.players.find((x) => x.userId === userId);
    if (!p) return;
    const clean = text.trim().slice(0, 240);
    if (!clean) return;

    // Prevent leaking exact secret word in Guess My Drawing or Who's The Spy
    if (room.gameId === 'guess_my_drawing' && room.status === 'playing') {
      const secretWord = String(room.serverSecrets.secretWord || '').toLowerCase();
      if (secretWord && clean.toLowerCase() === secretWord && room.publicState.drawerId === userId) {
        return;
      }
      if (secretWord && clean.toLowerCase() === secretWord) {
        this.handleGameAction(userId, 'guess_word', { guess: clean });
        return;
      }
    }

    const msg: GameRoomChatMessage = {
      id: `gmsg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      userId: p.userId,
      displayName: p.displayName,
      avatar: p.avatar,
      text: clean,
      createdAt: new Date().toISOString(),
    };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat = room.chat.slice(-100);
    for (const member of room.players) {
      this.emitToUser(member.userId, 'gamehub:chat', { roomId: room.roomId, message: msg });
    }
  }

  kickParticipant(hostUserId: string, targetUserId: string): { ok: boolean; error?: string } {
    const room = this.getUserRoom(hostUserId);
    if (!room) return { ok: false, error: 'Not in a room' };
    if (room.hostId !== hostUserId) return { ok: false, error: 'Only host can remove participants' };
    if (targetUserId === hostUserId) return { ok: false, error: 'Cannot kick yourself' };
    const target = room.players.find((p) => p.userId === targetUserId);
    if (!target) return { ok: false, error: 'Player not in room' };

    room.kickedUserIds.add(targetUserId);
    this.emitToUser(targetUserId, 'gamehub:error', {
      message: 'You were removed from the room by the host.',
    });
    this.leaveRoom(targetUserId);
    this.pushSystemChat(room, `${target.displayName} was removed from the room by host.`);
    this.broadcastRoom(room);
    return { ok: true };
  }

  toggleMutePlayer(hostUserId: string, targetUserId: string): { ok: boolean; error?: string } {
    const room = this.getUserRoom(hostUserId);
    if (!room) return { ok: false, error: 'Not in a room' };
    if (room.hostId !== hostUserId) return { ok: false, error: 'Only host can mute participants' };
    if (targetUserId === hostUserId) return { ok: false, error: 'Cannot mute yourself' };
    const target = room.players.find((p) => p.userId === targetUserId);
    if (!target) return { ok: false, error: 'Player not in room' };

    if (room.mutedUserIds.has(targetUserId)) {
      room.mutedUserIds.delete(targetUserId);
      this.pushSystemChat(room, `${target.displayName} was unmuted by host.`);
    } else {
      room.mutedUserIds.add(targetUserId);
      this.pushSystemChat(room, `${target.displayName} was muted by host.`);
    }
    this.broadcastRoom(room);
    return { ok: true };
  }

  sendReaction(userId: string, emoji: string): void {
    const room = this.getUserRoom(userId);
    if (!room) return;
    const p = room.players.find((x) => x.userId === userId);
    if (!p) return;
    const cleanEmoji = String(emoji || '').trim().slice(0, 8);
    if (!cleanEmoji) return;
    for (const member of room.players) {
      this.emitToUser(member.userId, 'gamehub:reaction', {
        roomId: room.roomId,
        userId: p.userId,
        displayName: p.displayName,
        avatar: p.avatar,
        emoji: cleanEmoji,
      });
    }
  }

  relayWebRtcSignal(fromUserId: string, targetUserId: string, signal: Record<string, any>): void {
    const room = this.getUserRoom(fromUserId);
    if (!room || !room.players.some((p) => p.userId === targetUserId)) return;
    this.emitToUser(targetUserId, 'gamehub:webrtc_signal', {
      roomId: room.roomId,
      fromUserId,
      signal,
    });
  }

  startMatch(userId: string): { ok: boolean; error?: string } {
    const room = this.getUserRoom(userId);
    if (!room) return { ok: false, error: 'Join a room first' };
    if (room.hostId !== userId) return { ok: false, error: 'Only the host can start the game' };
    const catalog = getReferenceGameById(room.gameId);
    if (!catalog) return { ok: false, error: 'Unknown game' };

    const minNeeded = catalog.minPlayers;
    if (room.players.length < minNeeded) {
      return {
        ok: false,
        error: `Need at least ${minNeeded} real players to start ${catalog.title} (${room.players.length}/${minNeeded})`,
      };
    }

    const unready = room.players.filter((p) => !p.isHost && !p.isReady);
    if (unready.length > 0) {
      return {
        ok: false,
        error: `Waiting for ${unready.map((u) => u.displayName).join(', ')} to click Ready`,
      };
    }

    room.status = 'playing';
    room.round = 1;
    room.winnerIds = [];
    room.winnerLabel = undefined;
    room.privateByUser.clear();
    room.serverSecrets = {};
    room.players.forEach((p) => {
      p.score = 0;
    });

    this.initializeGameMatch(room);
    this.pushSystemChat(room, `${catalog.title} match started!`);
    this.broadcastRoom(room);
    return { ok: true };
  }

  playAgain(userId: string): { ok: boolean; error?: string } {
    const room = this.getUserRoom(userId);
    if (!room) return { ok: false, error: 'Not in room' };
    if (room.hostId !== userId) return { ok: false, error: 'Only host can reset to lobby' };
    this.clearTimer(room);
    room.status = 'waiting';
    room.phase = 'lobby';
    room.phaseEndsAt = null;
    room.round = 0;
    room.winnerIds = [];
    room.winnerLabel = undefined;
    room.publicState = {};
    room.privateByUser.clear();
    room.serverSecrets = {};
    room.players.forEach((p) => {
      p.score = 0;
      p.isReady = p.isHost;
    });
    this.pushSystemChat(room, 'Room reset to Waiting Lobby for next match.');
    this.broadcastRoom(room);
    return { ok: true };
  }

  private finishMatch(room: InternalRoom, winnerIds: string[], winnerLabel: string): void {
    this.clearTimer(room);
    room.status = 'finished';
    room.phase = 'result';
    room.phaseEndsAt = null;
    room.winnerIds = winnerIds;
    room.winnerLabel = winnerLabel;

    const catalog = getReferenceGameById(room.gameId);
    this.pushSystemChat(room, `Match Finished! Winner: ${winnerLabel}`);
    this.broadcastRoom(room);

    void gameCenterStore.recordMatchResult({
      gameId: room.gameId,
      gameTitle: catalog?.title || room.title,
      mode: room.mode,
      winnerIds,
      participants: room.players.map((p) => ({ userId: p.userId, score: p.score })),
    });
  }

  // =========================================================================
  // PER-GAME AUTHORITATIVE INITIALIZATION & ACTION ROUTER
  // =========================================================================
  private initializeGameMatch(room: InternalRoom): void {
    const ids = room.players.map((p) => p.userId);

    switch (room.gameId) {
      case 'whos_the_spy': {
        const pair = SPY_WORD_PAIRS[Math.floor(Math.random() * SPY_WORD_PAIRS.length)];
        const spyUserId = ids[Math.floor(Math.random() * ids.length)];
        const isWordlessMode = room.mode === 'wordless_spy' || room.mode === 'blank_card';

        room.serverSecrets = {
          spyUserId,
          category: pair.category,
          citizenWord: pair.citizen,
          spyWord: isWordlessMode ? null : pair.spy,
          candidates: pair.candidates,
          isWordlessMode,
        };
        room.publicState = {
          category: pair.category,
          mode: isWordlessMode ? 'wordless_spy' : 'classic_word',
          aliveIds: [...ids],
          currentTurnUserId: ids[0],
          clues: [] as Array<{ round: number; userId: string; displayName: string; clue: string }>,
          votedUserIds: [] as string[],
          eliminatedHistory: [] as Array<{ userId: string; displayName: string; role: string }>,
          lastVoteSummary: null,
          caughtSpyId: null as string | null,
          caughtSpyName: null as string | null,
          spyGuessMode: null as 'final_guess' | 'candidates' | null,
        };
        for (const p of room.players) {
          const isSpy = p.userId === spyUserId;
          room.privateByUser.set(p.userId, {
            role: isSpy ? 'spy' : 'citizen',
            isWordlessSpy: isSpy && isWordlessMode,
            category: pair.category,
            word: isSpy ? (isWordlessMode ? null : pair.spy) : pair.citizen,
            candidateWords: null,
            instruction: isSpy
              ? isWordlessMode
                ? 'WORDLESS SPY: You received NO word! Listen closely to others and blend in.'
                : 'WHO\'S THE SPY: Your secret word differs slightly from Villagers—bluff carefully!'
              : 'VILLAGER: Give turn-based clues without saying the secret word, then vote out the Spy!',
          });
        }
        room.phase = 'role_reveal';
        this.setPhaseTimer(room, 5000, () => {
          room.phase = 'clue';
          room.publicState.currentTurnUserId = (room.publicState.aliveIds || [])[0] || null;
          this.setPhaseTimer(room, 45000, () => this.advanceSpyToVoting(room));
          this.broadcastRoom(room);
        });
        break;
      }

      case 'tricksters_cafe': {
        room.publicState = {
          maxRounds: 4,
          submittedUserIds: [] as string[],
          roundLog: [] as string[],
        };
        this.dealTrickstersCafeRound(room);
        break;
      }

      case 'space_werewolf': {
        const shuffled = [...ids].sort(() => Math.random() - 0.5);
        const wolfId = shuffled[0];
        const medicId = shuffled[1] || '';
        const scannerId = shuffled[2] || '';
        const roleMap: Record<string, string> = {};
        for (const uid of ids) {
          roleMap[uid] =
            uid === wolfId
              ? 'werewolf'
              : uid === medicId
              ? 'medic'
              : uid === scannerId
              ? 'scanner'
              : 'crewmate';
        }
        room.serverSecrets = { roleMap, nightActions: {} as Record<string, string> };
        room.publicState = {
          aliveIds: [...ids],
          nightDoneIds: [] as string[],
          votedUserIds: [] as string[],
          eventBanner: 'Night falls on Orbital Station Alpha...',
        };
        for (const p of room.players) {
          room.privateByUser.set(p.userId, {
            role: roleMap[p.userId],
            scanResult: null,
          });
        }
        room.phase = 'night_action';
        this.setPhaseTimer(room, 25000, () => this.resolveSpaceNight(room));
        break;
      }

      case 'mic_grab': {
        const song = this.pickMicGrabSong(room.mode);
        room.publicState = {
          maxRounds: Math.min(5, Math.max(3, room.players.length)),
          songCategory: room.mode === 'bangla_songs' ? 'bangla' : room.mode === 'english_songs' ? 'english' : 'quick_play',
          song,
          activeSingerId: null as string | null,
          ratings: {} as Record<string, number>,
          cheers: 0,
        };
        room.phase = 'song_prompt';
        this.setPhaseTimer(room, 20000, () => this.advanceMicGrabRound(room));
        break;
      }

      case 'hide_and_seek': {
        const seekerId = ids[Math.floor(Math.random() * ids.length)];
        const positions: Record<string, { x: number; y: number; hidden: boolean; caught: boolean }> = {};
        room.players.forEach((p, idx) => {
          positions[p.userId] =
            p.userId === seekerId
              ? { x: 1, y: 1, hidden: false, caught: false }
              : { x: 8 + (idx % 3), y: 5 + (idx % 3), hidden: false, caught: false };
        });
        room.publicState = {
          gridW: 12,
          gridH: 10,
          seekerId,
          positions,
          obstacles: [
            { x: 3, y: 2, kind: 'crate' },
            { x: 7, y: 2, kind: 'bush' },
            { x: 5, y: 4, kind: 'crate' },
            { x: 2, y: 7, kind: 'bush' },
            { x: 9, y: 6, kind: 'crate' },
            { x: 6, y: 8, kind: 'bush' },
          ],
        };
        room.phase = 'hiding';
        this.setPhaseTimer(room, 15000, () => {
          room.phase = 'seeking';
          this.setPhaseTimer(room, 60000, () => {
            const aliveHiders = room.players.filter(
              (p) => p.userId !== seekerId && !room.publicState.positions[p.userId]?.caught
            );
            if (aliveHiders.length > 0) {
              aliveHiders.forEach((h) => {
                h.score += 100;
              });
              this.finishMatch(
                room,
                aliveHiders.map((h) => h.userId),
                `Hiders Survived (${aliveHiders.map((h) => h.displayName).join(', ')})`
              );
            } else {
              const seeker = room.players.find((p) => p.userId === seekerId);
              if (seeker) seeker.score += 120;
              this.finishMatch(room, [seekerId], `${seeker?.displayName || 'Seeker'} Caught Everyone!`);
            }
          });
          this.broadcastRoom(room);
        });
        break;
      }

      case 'oh_my_card': {
        const deck = buildOhMyDeck();
        const startCount = room.mode === 'turbo_deck' ? 5 : 7;
        const hands: Record<string, OhMyCard[]> = {};
        for (const p of room.players) {
          hands[p.userId] = deck.splice(0, startCount);
        }
        let topCard = deck.pop()!;
        while (topCard.color === 'wild') {
          deck.unshift(topCard);
          topCard = deck.pop()!;
        }
        room.serverSecrets = { deck, hands };
        room.publicState = {
          topCard,
          activeColor: topCard.color,
          direction: 1,
          turnIndex: 0,
          currentTurnUserId: room.players[0].userId,
          handCounts: Object.fromEntries(room.players.map((p) => [p.userId, hands[p.userId].length])),
          lastActionText: `${room.players[0].displayName}'s turn!`,
        };
        for (const p of room.players) {
          room.privateByUser.set(p.userId, { hand: hands[p.userId] });
        }
        room.phase = 'playing';
        break;
      }

      case 'jackaroo': {
        const deck = buildJackarooDeck();
        const hands: Record<string, Array<{ id: string; rank: string; suit: string }>> = {};
        const marbles: Record<string, Array<{ id: number; pos: number }>> = {};
        // pos: -1 = in base, 0..47 = global track, 100..103 = safe home lane
        const startOffsets = [0, 12, 24, 36];
        room.players.forEach((p, idx) => {
          hands[p.userId] = deck.splice(0, 4);
          marbles[p.userId] = [0, 1, 2, 3].map((mIdx) => ({ id: mIdx, pos: -1 }));
          p.team = idx % 2 === 0 ? 'A' : 'B';
        });
        room.serverSecrets = { deck, hands };
        room.publicState = {
          turnIndex: 0,
          currentTurnUserId: room.players[0].userId,
          startOffsets: Object.fromEntries(room.players.map((p, i) => [p.userId, startOffsets[i % 4]])),
          marbles,
          handCounts: Object.fromEntries(room.players.map((p) => [p.userId, hands[p.userId].length])),
          lastMoveText: `${room.players[0].displayName} goes first (Play A or K to deploy a marble!)`,
        };
        for (const p of room.players) {
          room.privateByUser.set(p.userId, { hand: hands[p.userId] });
        }
        room.phase = 'playing';
        break;
      }

      case 'guess_my_drawing': {
        this.startDrawingRound(room, 0);
        break;
      }

      case 'carrom': {
        const p1 = room.players[0];
        const p2 = room.players[1];
        room.publicState = {
          currentTurnUserId: p1.userId,
          turnNumber: 1,
          whitePlayerId: p1.userId,
          blackPlayerId: p2?.userId || p1.userId,
          whiteScore: 0,
          blackScore: 0,
          queenHolderId: null as string | null,
          queenCovered: false,
          pieces: createInitialCarromPieces(),
          lastShotSummary: `${p1.displayName} (White Coins) breaks first!`,
        };
        room.phase = 'playing';
        break;
      }
    }
  }

  handleGameAction(userId: string, actionType: string, data: Record<string, any>): { ok: boolean; error?: string } {
    const room = this.getUserRoom(userId);
    if (!room) return { ok: false, error: 'Not in a game room' };

    // Handle Solo Practice result logging cleanly (explicit solo mode)
    if (actionType === 'record_solo_practice') {
      const cat = getReferenceGameById(room.gameId);
      if (cat?.supportsSoloPractice) {
        void gameCenterStore.recordMatchResult({
          gameId: room.gameId,
          gameTitle: `${cat.title} (Solo Practice)`,
          mode: room.mode,
          winnerIds: Number(data.score) > 0 ? [userId] : [],
          participants: [{ userId, score: Math.max(0, Number(data.score) || 0) }],
        });
      }
      return { ok: true };
    }

    if (room.status !== 'playing') return { ok: false, error: 'Match is not active' };

    switch (room.gameId) {
      case 'whos_the_spy':
        return this.handleSpyAction(room, userId, actionType, data);
      case 'tricksters_cafe':
        return this.handleCafeAction(room, userId, actionType, data);
      case 'space_werewolf':
        return this.handleWerewolfAction(room, userId, actionType, data);
      case 'mic_grab':
        return this.handleMicGrabAction(room, userId, actionType, data);
      case 'hide_and_seek':
        return this.handleHideSeekAction(room, userId, actionType, data);
      case 'oh_my_card':
        return this.handleOhMyCardAction(room, userId, actionType, data);
      case 'jackaroo':
        return this.handleJackarooAction(room, userId, actionType, data);
      case 'guess_my_drawing':
        return this.handleDrawingAction(room, userId, actionType, data);
      case 'carrom':
        return this.handleCarromAction(room, userId, actionType, data);
      default:
        return { ok: false, error: 'Unsupported game action' };
    }
  }

  // --- GAME 1: WHO'S THE SPY (MODE A: SECRET WORD & MODE B: WORDLESS SPY) ---
  private handleSpyAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    const aliveIds: string[] = room.publicState.aliveIds || [];

    if (actionType === 'spy_final_guess' && room.phase === 'spy_last_guess') {
      if (userId !== room.serverSecrets.spyUserId) {
        return { ok: false, error: 'Only the caught Spy can make the final guess' };
      }
      const guess = String(data.guess || '').trim();
      if (!guess) return { ok: false, error: 'Select or enter a secret word guess' };
      this.resolveSpyFinalGuess(room, guess);
      return { ok: true };
    }

    if (!aliveIds.includes(userId)) return { ok: false, error: 'Eliminated players cannot act' };

    if (actionType === 'submit_clue' && room.phase === 'clue') {
      const clue = String(data.clue || '').trim().slice(0, 60);
      if (!clue) return { ok: false, error: 'Enter a clue first' };

      // Prevent directly leaking exact secret words
      const cWord = String(room.serverSecrets.citizenWord || '').toLowerCase();
      const sWord = String(room.serverSecrets.spyWord || '').toLowerCase();
      if ((cWord && clue.toLowerCase().includes(cWord)) || (sWord && clue.toLowerCase().includes(sWord))) {
        return { ok: false, error: 'Do not reveal the exact secret word in your clue!' };
      }

      const clues = room.publicState.clues as Array<{
        round: number;
        userId: string;
        displayName: string;
        clue: string;
      }>;
      if (clues.some((c) => c.round === room.round && c.userId === userId)) {
        return { ok: false, error: 'Clue already submitted this round' };
      }
      if (room.publicState.currentTurnUserId && room.publicState.currentTurnUserId !== userId) {
        const turnPlayer = room.players.find((x) => x.userId === room.publicState.currentTurnUserId);
        if (turnPlayer && aliveIds.includes(turnPlayer.userId)) {
          return { ok: false, error: `Wait for ${turnPlayer.displayName}'s clue turn` };
        }
      }
      const p = room.players.find((x) => x.userId === userId)!;
      clues.push({ round: room.round, userId, displayName: p.displayName, clue });

      const submittedSet = new Set(clues.filter((c) => c.round === room.round).map((c) => c.userId));
      const nextSpeaker = aliveIds.find((id) => !submittedSet.has(id)) || null;
      room.publicState.currentTurnUserId = nextSpeaker;

      if (!nextSpeaker) {
        this.advanceSpyToVoting(room);
      } else {
        this.broadcastRoom(room);
      }
      return { ok: true };
    }

    if (actionType === 'vote' && room.phase === 'voting') {
      const targetId = String(data.targetUserId || '');
      if (targetId !== 'skip' && !aliveIds.includes(targetId)) {
        return { ok: false, error: 'Invalid vote target' };
      }
      const votes: Record<string, string> = (room.serverSecrets.votes ||= {});
      votes[userId] = targetId;
      room.publicState.votedUserIds = Object.keys(votes);

      if (Object.keys(votes).length >= aliveIds.length) {
        this.resolveSpyVotes(room);
      } else {
        this.broadcastRoom(room);
      }
      return { ok: true };
    }
    return { ok: false, error: 'Invalid Spy action for current phase' };
  }

  private advanceSpyToVoting(room: InternalRoom): void {
    room.serverSecrets.votes = {};
    room.publicState.votedUserIds = [];
    room.publicState.currentTurnUserId = null;
    room.phase = 'voting';
    this.setPhaseTimer(room, 30000, () => this.resolveSpyVotes(room));
    this.broadcastRoom(room);
  }

  private resolveSpyVotes(room: InternalRoom): void {
    const votes: Record<string, string> = room.serverSecrets.votes || {};
    const counts = new Map<string, number>();
    for (const target of Object.values(votes)) {
      if (target === 'skip') continue;
      counts.set(target, (counts.get(target) || 0) + 1);
    }
    let topId: string | null = null;
    let topVotes = 0;
    let tie = false;
    for (const [uid, cnt] of counts.entries()) {
      if (cnt > topVotes) {
        topVotes = cnt;
        topId = uid;
        tie = false;
      } else if (cnt === topVotes) {
        tie = true;
      }
    }

    const aliveIds: string[] = room.publicState.aliveIds || [];
    if (topId && !tie && topVotes > 0) {
      room.publicState.aliveIds = aliveIds.filter((id) => id !== topId);
      const elimPlayer = room.players.find((p) => p.userId === topId);
      const isSpy = topId === room.serverSecrets.spyUserId;
      room.publicState.eliminatedHistory.push({
        userId: topId,
        displayName: elimPlayer?.displayName || 'Player',
        role: isSpy ? 'spy' : 'citizen',
      });
      room.publicState.lastVoteSummary = `${elimPlayer?.displayName} was voted out (${isSpy ? 'CAUGHT SPY!' : 'Villager'})`;

      if (isSpy) {
        // Both Mode A & Mode B grant the caught Spy a Final Guess to steal the win
        const isWordless = Boolean(room.serverSecrets.isWordlessMode);
        const rawCandidates: string[] = Array.isArray(room.serverSecrets.candidates)
          ? [...room.serverSecrets.candidates]
          : [room.serverSecrets.citizenWord];
        const shuffledCandidates = rawCandidates.sort(() => Math.random() - 0.5);
        const existingPriv = room.privateByUser.get(topId) || {};
        room.privateByUser.set(topId, {
          ...existingPriv,
          candidateWords: shuffledCandidates,
        });
        room.publicState.caughtSpyId = topId;
        room.publicState.caughtSpyName = elimPlayer?.displayName || 'Spy';
        room.publicState.spyGuessMode = isWordless ? 'candidates' : 'final_guess';
        room.phase = 'spy_last_guess';
        this.pushSystemChat(
          room,
          `${elimPlayer?.displayName || 'The Spy'} was caught! Final chance to guess the secret word...`
        );
        this.setPhaseTimer(room, 25000, () => this.resolveSpyFinalGuess(room, ''));
        this.broadcastRoom(room);
        return;
      }

      if (room.publicState.aliveIds.length <= 2) {
        const spy = room.players.find((p) => p.userId === room.serverSecrets.spyUserId);
        if (spy) spy.score += 150;
        this.finishMatch(
          room,
          [room.serverSecrets.spyUserId],
          `The Spy (${spy?.displayName}) Survived! (Word: ${room.serverSecrets.citizenWord})`
        );
        return;
      }
    } else {
      room.publicState.lastVoteSummary = 'Vote tied — nobody eliminated.';
    }

    room.round += 1;
    room.phase = 'clue';
    room.publicState.currentTurnUserId = (room.publicState.aliveIds || [])[0] || null;
    this.setPhaseTimer(room, 45000, () => this.advanceSpyToVoting(room));
    this.broadcastRoom(room);
  }

  private resolveSpyFinalGuess(room: InternalRoom, guess: string): void {
    const citizenWord = String(room.serverSecrets.citizenWord || '');
    const spyUserId = String(room.serverSecrets.spyUserId || '');
    const spy = room.players.find((p) => p.userId === spyUserId);
    const isCorrect =
      guess.trim().length > 0 &&
      citizenWord.trim().length > 0 &&
      guess.trim().toLowerCase() === citizenWord.trim().toLowerCase();

    if (isCorrect) {
      if (spy) spy.score += 150;
      this.finishMatch(
        room,
        [spyUserId],
        `Spy (${spy?.displayName}) Guessed "${citizenWord}" Correctly & Wins!`
      );
      return;
    }

    const citizens = room.players.filter((p) => p.userId !== spyUserId);
    citizens.forEach((c) => (c.score += 100));
    this.finishMatch(
      room,
      citizens.map((c) => c.userId),
      `Villagers Win! Spy Missed Final Guess (Secret Word: "${citizenWord}")`
    );
  }

  // --- GAME 2: TRICKSTER'S CAFE ---
  private dealTrickstersCafeRound(room: InternalRoom): void {
    const hands: Record<string, typeof CAFE_CARD_POOL> = {};
    for (const p of room.players) {
      const picked = Array.from({ length: 4 }, () => CAFE_CARD_POOL[Math.floor(Math.random() * CAFE_CARD_POOL.length)]);
      hands[p.userId] = picked;
      room.privateByUser.set(p.userId, { hand: picked, selectedCardId: null });
    }
    room.serverSecrets.hands = hands;
    room.serverSecrets.submissions = {};
    room.publicState.submittedUserIds = [];
    room.phase = 'select_card';
    this.setPhaseTimer(room, 25000, () => this.resolveTrickstersCafeRound(room));
  }

  private handleCafeAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    if (actionType !== 'play_cafe_card' || room.phase !== 'select_card') {
      return { ok: false, error: 'Cannot play card now' };
    }
    const cardIdx = Number(data.cardIndex);
    const hand: typeof CAFE_CARD_POOL = room.serverSecrets.hands?.[userId] || [];
    const chosen = hand[cardIdx];
    if (!chosen) return { ok: false, error: 'Invalid card index' };

    const targetId = String(data.targetUserId || '');
    room.serverSecrets.submissions[userId] = { chosen, targetId };
    room.privateByUser.set(userId, { hand, selectedCardId: chosen.id, selectedIndex: cardIdx });

    if (!room.publicState.submittedUserIds.includes(userId)) {
      room.publicState.submittedUserIds.push(userId);
    }

    if (room.publicState.submittedUserIds.length >= room.players.length) {
      this.resolveTrickstersCafeRound(room);
    } else {
      this.broadcastRoom(room);
    }
    return { ok: true };
  }

  private resolveTrickstersCafeRound(room: InternalRoom): void {
    const subs: Record<string, { chosen: (typeof CAFE_CARD_POOL)[number]; targetId: string }> =
      room.serverSecrets.submissions || {};
    const shielded = new Set<string>();
    const logs: string[] = [];

    for (const [uid, sub] of Object.entries(subs)) {
      if (sub.chosen.kind === 'shield') {
        shielded.add(uid);
        const p = room.players.find((x) => x.userId === uid);
        if (p) {
          p.score += sub.chosen.value;
          logs.push(`${p.displayName} put on Barista Shield (+${sub.chosen.value}★)`);
        }
      }
    }

    for (const [uid, sub] of Object.entries(subs)) {
      const p = room.players.find((x) => x.userId === uid);
      if (!p) continue;
      if (sub.chosen.kind === 'gain' || sub.chosen.kind === 'tip') {
        p.score += sub.chosen.value;
        logs.push(`${p.displayName} played ${sub.chosen.name} (+${sub.chosen.value}★)`);
      } else if (sub.chosen.kind === 'trap' || sub.chosen.kind === 'steal') {
        const target =
          room.players.find((x) => x.userId === sub.targetId && x.userId !== uid) ||
          room.players.find((x) => x.userId !== uid);
        if (!target) continue;
        if (shielded.has(target.userId)) {
          logs.push(`${p.displayName}'s ${sub.chosen.name} was BLOCKED by ${target.displayName}'s Shield!`);
        } else if (sub.chosen.kind === 'trap') {
          target.score = Math.max(0, target.score - sub.chosen.value);
          logs.push(`${p.displayName} hit ${target.displayName} with Poisoned Tart (-${sub.chosen.value}★)!`);
        } else {
          const stolen = Math.min(target.score, sub.chosen.value);
          target.score -= stolen;
          p.score += stolen;
          logs.push(`${p.displayName} swapped orders & took ${stolen}★ from ${target.displayName}!`);
        }
      }
    }

    room.publicState.roundLog = logs;
    if (room.round >= (room.publicState.maxRounds || 4)) {
      const sorted = [...room.players].sort((a, b) => b.score - a.score);
      const topScore = sorted[0]?.score || 0;
      const winners = sorted.filter((p) => p.score === topScore);
      this.finishMatch(
        room,
        winners.map((w) => w.userId),
        `${winners.map((w) => w.displayName).join(' & ')} (${topScore}★)`
      );
      return;
    }

    room.round += 1;
    this.dealTrickstersCafeRound(room);
    this.broadcastRoom(room);
  }

  // --- GAME 3: SPACE WEREWOLF ---
  private handleWerewolfAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    const aliveIds: string[] = room.publicState.aliveIds || [];
    if (!aliveIds.includes(userId)) return { ok: false, error: 'You are ejected' };
    const role = room.serverSecrets.roleMap?.[userId];

    if (actionType === 'night_target' && room.phase === 'night_action') {
      const targetId = String(data.targetUserId || '');
      if (!aliveIds.includes(targetId)) return { ok: false, error: 'Invalid target' };
      room.serverSecrets.nightActions[userId] = targetId;
      if (!room.publicState.nightDoneIds.includes(userId)) {
        room.publicState.nightDoneIds.push(userId);
      }
      if (role === 'scanner') {
        const inspectedRole = room.serverSecrets.roleMap?.[targetId];
        const targetPlayer = room.players.find((p) => p.userId === targetId);
        room.privateByUser.set(userId, {
          role,
          scanResult: `${targetPlayer?.displayName}: ${inspectedRole === 'werewolf' ? 'SPACE WEREWOLF!' : 'Crew Ally'}`,
        });
      }
      const activeSpecials = aliveIds.filter((id) =>
        ['werewolf', 'medic', 'scanner'].includes(room.serverSecrets.roleMap?.[id])
      );
      if (activeSpecials.every((id) => room.publicState.nightDoneIds.includes(id))) {
        this.resolveSpaceNight(room);
      } else {
        this.broadcastRoom(room);
      }
      return { ok: true };
    }

    if (actionType === 'vote_eject' && room.phase === 'voting') {
      const targetId = String(data.targetUserId || '');
      const votes: Record<string, string> = (room.serverSecrets.votes ||= {});
      votes[userId] = targetId;
      room.publicState.votedUserIds = Object.keys(votes);
      if (Object.keys(votes).length >= aliveIds.length) {
        this.resolveSpaceVotes(room);
      } else {
        this.broadcastRoom(room);
      }
      return { ok: true };
    }
    return { ok: false, error: 'Invalid Space Werewolf action' };
  }

  private resolveSpaceNight(room: InternalRoom): void {
    const actions: Record<string, string> = room.serverSecrets.nightActions || {};
    const roleMap: Record<string, string> = room.serverSecrets.roleMap || {};
    let wolfTarget: string | null = null;
    let medicTarget: string | null = null;
    for (const [uid, t] of Object.entries(actions)) {
      if (roleMap[uid] === 'werewolf') wolfTarget = t;
      if (roleMap[uid] === 'medic') medicTarget = t;
    }

    if (wolfTarget && wolfTarget !== medicTarget) {
      room.publicState.aliveIds = (room.publicState.aliveIds || []).filter((id: string) => id !== wolfTarget);
      const victim = room.players.find((p) => p.userId === wolfTarget);
      room.publicState.eventBanner = `${victim?.displayName || 'Crewmate'} was eliminated during the Night!`;
    } else {
      room.publicState.eventBanner = 'Everyone survived the Night safely!';
    }

    if (this.checkSpaceWerewolfWin(room)) return;

    room.serverSecrets.votes = {};
    room.publicState.votedUserIds = [];
    room.phase = 'voting';
    const voteMs = room.mode === 'blitz_station' ? 25000 : 38000;
    this.setPhaseTimer(room, voteMs, () => this.resolveSpaceVotes(room));
    this.broadcastRoom(room);
  }

  private resolveSpaceVotes(room: InternalRoom): void {
    const votes: Record<string, string> = room.serverSecrets.votes || {};
    const counts = new Map<string, number>();
    for (const t of Object.values(votes)) {
      if (t !== 'skip') counts.set(t, (counts.get(t) || 0) + 1);
    }
    let topId: string | null = null;
    let topVotes = 0;
    let tie = false;
    for (const [uid, cnt] of counts.entries()) {
      if (cnt > topVotes) {
        topVotes = cnt;
        topId = uid;
        tie = false;
      } else if (cnt === topVotes) tie = true;
    }

    if (topId && !tie && topVotes > 0) {
      room.publicState.aliveIds = (room.publicState.aliveIds || []).filter((id: string) => id !== topId);
      const ejected = room.players.find((p) => p.userId === topId);
      const wasWolf = room.serverSecrets.roleMap?.[topId] === 'werewolf';
      room.publicState.eventBanner = `${ejected?.displayName} ejected out the airlock (${wasWolf ? 'SPACE WEREWOLF!' : 'Crewmate'})`;
    } else {
      room.publicState.eventBanner = 'Airlock vote skipped.';
    }

    if (this.checkSpaceWerewolfWin(room)) return;

    room.round += 1;
    room.serverSecrets.nightActions = {};
    room.publicState.nightDoneIds = [];
    room.phase = 'night_action';
    this.setPhaseTimer(room, 25000, () => this.resolveSpaceNight(room));
    this.broadcastRoom(room);
  }

  private checkSpaceWerewolfWin(room: InternalRoom): boolean {
    const aliveIds: string[] = room.publicState.aliveIds || [];
    const roleMap: Record<string, string> = room.serverSecrets.roleMap || {};
    const aliveWolves = aliveIds.filter((id) => roleMap[id] === 'werewolf');
    const aliveCrew = aliveIds.filter((id) => roleMap[id] !== 'werewolf');

    if (aliveWolves.length === 0) {
      const crewAll = room.players.filter((p) => roleMap[p.userId] !== 'werewolf');
      crewAll.forEach((p) => (p.score += 100));
      this.finishMatch(
        room,
        crewAll.map((p) => p.userId),
        'Crewmates Saved Orbital Station!'
      );
      return true;
    }
    if (aliveWolves.length >= aliveCrew.length) {
      const wolvesAll = room.players.filter((p) => roleMap[p.userId] === 'werewolf');
      wolvesAll.forEach((p) => (p.score += 150));
      this.finishMatch(
        room,
        wolvesAll.map((p) => p.userId),
        'Space Werewolf Took Over the Station!'
      );
      return true;
    }
    return false;
  }

  // --- GAME 4: MIC GRAB ---
  private pickMicGrabSong(mode: string, excludeId?: string): MicGrabSong {
    const pool =
      mode === 'bangla_songs'
        ? BANGLA_MIC_SONGS
        : mode === 'english_songs'
        ? ENGLISH_MIC_SONGS
        : ALL_MIC_GRAB_SONGS;
    const filtered = pool.filter((s) => s.id !== excludeId);
    const activePool = filtered.length > 0 ? filtered : pool;
    return activePool[Math.floor(Math.random() * activePool.length)];
  }

  private handleMicGrabAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    if (actionType === 'grab_mic' && room.phase === 'song_prompt' && !room.publicState.activeSingerId) {
      room.publicState.activeSingerId = userId;
      room.publicState.ratings = {};
      room.phase = 'singing';
      const singer = room.players.find((p) => p.userId === userId);
      this.pushSystemChat(room, `${singer?.displayName} grabbed the mic!`);
      this.setPhaseTimer(room, 25000, () => this.advanceMicGrabRound(room));
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (actionType === 'rate_singer' && room.phase === 'singing') {
      const singerId = room.publicState.activeSingerId;
      if (!singerId || userId === singerId) return { ok: false, error: 'Cannot rate yourself' };
      const stars = Math.min(5, Math.max(1, Number(data.stars) || 5));
      const prevStars = Number(room.publicState.ratings[userId] || 0);
      room.publicState.ratings[userId] = stars;
      if (!prevStars) {
        room.publicState.cheers = (room.publicState.cheers || 0) + 1;
      }
      const singer = room.players.find((p) => p.userId === singerId);
      if (singer) singer.score += (stars - prevStars) * 10;
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (actionType === 'finish_singing' && room.phase === 'singing' && room.publicState.activeSingerId === userId) {
      const singer = room.players.find((p) => p.userId === userId);
      if (singer && Boolean(data.micActive)) {
        singer.score += 10;
      }
      this.advanceMicGrabRound(room);
      return { ok: true };
    }
    return { ok: false, error: 'Invalid Mic Grab action' };
  }

  private advanceMicGrabRound(room: InternalRoom): void {
    if (room.round >= (room.publicState.maxRounds || 3)) {
      const sorted = [...room.players].sort((a, b) => b.score - a.score);
      const top = sorted[0]?.score || 0;
      const winners = sorted.filter((p) => p.score === top);
      this.finishMatch(
        room,
        winners.map((w) => w.userId),
        `${winners.map((w) => w.displayName).join(' & ')} — Golden Mic Star!`
      );
      return;
    }
    room.round += 1;
    room.publicState.song = this.pickMicGrabSong(room.mode, room.publicState.song?.id);
    room.publicState.activeSingerId = null;
    room.publicState.ratings = {};
    room.phase = 'song_prompt';
    this.setPhaseTimer(room, 20000, () => this.advanceMicGrabRound(room));
    this.broadcastRoom(room);
  }

  // --- GAME 5: HIDE AND SEEK (2D STEALTH GRID) ---
  private handleHideSeekAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    const pos = room.publicState.positions?.[userId];
    if (!pos || pos.caught) return { ok: false, error: 'Already caught' };
    const isSeeker = room.publicState.seekerId === userId;

    if (actionType === 'move_step') {
      if (isSeeker && room.phase === 'hiding') {
        return { ok: false, error: 'Seeker must wait until hiding countdown finishes!' };
      }
      const dx = Math.max(-1, Math.min(1, Math.round(Number(data.dx) || 0)));
      const dy = Math.max(-1, Math.min(1, Math.round(Number(data.dy) || 0)));
      pos.x = Math.max(0, Math.min((room.publicState.gridW || 12) - 1, pos.x + dx));
      pos.y = Math.max(0, Math.min((room.publicState.gridH || 10) - 1, pos.y + dy));
      pos.hidden = false;
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (actionType === 'toggle_camouflage' && !isSeeker) {
      pos.hidden = !pos.hidden;
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (actionType === 'seeker_tag' && isSeeker && room.phase === 'seeking') {
      let tagged = 0;
      for (const p of room.players) {
        if (p.userId === userId) continue;
        const hp = room.publicState.positions[p.userId];
        if (!hp || hp.caught) continue;
        const dist = Math.abs(hp.x - pos.x) + Math.abs(hp.y - pos.y);
        if (dist <= 1) {
          hp.caught = true;
          hp.hidden = false;
          tagged += 1;
          const seeker = room.players.find((x) => x.userId === userId);
          if (seeker) seeker.score += 50;
          this.pushSystemChat(room, `${p.displayName} was caught!`);
        }
      }
      const remaining = room.players.filter(
        (p) => p.userId !== userId && !room.publicState.positions[p.userId]?.caught
      );
      if (remaining.length === 0) {
        const seeker = room.players.find((x) => x.userId === userId);
        this.finishMatch(room, [userId], `${seeker?.displayName || 'Seeker'} Found All Hiders!`);
      } else if (tagged > 0) {
        this.broadcastRoom(room);
      } else {
        this.broadcastRoom(room);
      }
      return { ok: true };
    }
    return { ok: false, error: 'Invalid Hide & Seek action' };
  }

  // --- GAME 6: OH MY CARD ---
  private handleOhMyCardAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    if (room.publicState.currentTurnUserId !== userId) {
      return { ok: false, error: 'Wait for your turn!' };
    }
    const hands: Record<string, OhMyCard[]> = room.serverSecrets.hands;
    const deck: OhMyCard[] = room.serverSecrets.deck;
    const myHand = hands[userId] || [];

    if (actionType === 'draw_card') {
      if (deck.length === 0) {
        const rebuilt = buildOhMyDeck();
        deck.push(...rebuilt);
      }
      const drawn = deck.pop()!;
      myHand.push(drawn);
      room.privateByUser.set(userId, { hand: myHand });
      room.publicState.handCounts[userId] = myHand.length;
      const p = room.players.find((x) => x.userId === userId)!;
      room.publicState.lastActionText = `${p.displayName} drew a card`;
      this.advanceOhMyTurn(room, 1);
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (actionType === 'play_card') {
      const cardId = String(data.cardId || '');
      const idx = myHand.findIndex((c) => c.id === cardId);
      if (idx < 0) return { ok: false, error: 'Card not in hand' };
      const card = myHand[idx];
      const top: OhMyCard = room.publicState.topCard;
      const activeColor: string = room.publicState.activeColor;

      const playable =
        card.color === 'wild' || card.color === activeColor || card.value === top.value;
      if (!playable) return { ok: false, error: 'Card does not match active color or value' };

      myHand.splice(idx, 1);
      room.privateByUser.set(userId, { hand: myHand });
      room.publicState.handCounts[userId] = myHand.length;
      room.publicState.topCard = card;

      const chosenColor =
        card.color === 'wild' && ['red', 'teal', 'gold', 'violet'].includes(String(data.chosenColor))
          ? String(data.chosenColor)
          : card.color === 'wild'
          ? 'red'
          : card.color;
      room.publicState.activeColor = chosenColor;

      const me = room.players.find((x) => x.userId === userId)!;
      me.score += 15;

      if (myHand.length === 0) {
        me.score += 100;
        this.finishMatch(room, [userId], `${me.displayName} Emptied Their Hand!`);
        return { ok: true };
      }

      let step = 1;
      if (card.value === 'reverse') {
        if (room.players.length === 2) step = 2;
        else room.publicState.direction *= -1;
        room.publicState.lastActionText = `${me.displayName} reversed turn direction!`;
      } else if (card.value === 'skip') {
        step = 2;
        room.publicState.lastActionText = `${me.displayName} played SKIP!`;
      } else if (card.value === '+2' || card.value === '+4') {
        const count = card.value === '+4' ? 4 : 2;
        const nextIdx = this.computeNextSeat(room, 1);
        const nextPlayer = room.players[nextIdx];
        for (let i = 0; i < count; i++) {
          if (deck.length === 0) deck.push(...buildOhMyDeck());
          hands[nextPlayer.userId].push(deck.pop()!);
        }
        room.privateByUser.set(nextPlayer.userId, { hand: hands[nextPlayer.userId] });
        room.publicState.handCounts[nextPlayer.userId] = hands[nextPlayer.userId].length;
        step = 2;
        room.publicState.lastActionText = `${me.displayName} hit ${nextPlayer.displayName} with ${card.value}!`;
      } else {
        room.publicState.lastActionText = `${me.displayName} played ${card.color.toUpperCase()} ${card.value}`;
      }

      this.advanceOhMyTurn(room, step);
      this.broadcastRoom(room);
      return { ok: true };
    }

    return { ok: false, error: 'Invalid Oh My Card action' };
  }

  private computeNextSeat(room: InternalRoom, steps: number): number {
    const n = room.players.length;
    const dir = room.publicState.direction || 1;
    const cur = room.publicState.turnIndex || 0;
    return (((cur + dir * steps) % n) + n) % n;
  }

  private advanceOhMyTurn(room: InternalRoom, steps: number): void {
    const nextIdx = this.computeNextSeat(room, steps);
    room.publicState.turnIndex = nextIdx;
    room.publicState.currentTurnUserId = room.players[nextIdx].userId;
  }

  // --- GAME 7: JACKAROO ---
  private handleJackarooAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    if (room.publicState.currentTurnUserId !== userId) {
      return { ok: false, error: 'Not your turn' };
    }
    const hands: Record<string, Array<{ id: string; rank: string; suit: string }>> =
      room.serverSecrets.hands;
    const deck: Array<{ id: string; rank: string; suit: string }> = room.serverSecrets.deck;
    const hand = hands[userId] || [];
    const marbles = room.publicState.marbles[userId] as Array<{ id: number; pos: number }>;
    const startOffset = Number(room.publicState.startOffsets[userId] || 0);

    if (actionType === 'discard_pass') {
      const cardId = String(data.cardId || hand[0]?.id || '');
      const idx = hand.findIndex((c) => c.id === cardId);
      if (idx >= 0) hand.splice(idx, 1);
      this.replenishJackarooHand(room, userId, hand, deck);
      room.publicState.lastMoveText = `${room.players.find((p) => p.userId === userId)?.displayName} discarded a card`;
      this.advanceJackarooTurn(room);
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (actionType === 'play_jackaroo_move') {
      const cardId = String(data.cardId || '');
      const marbleId = Number(data.marbleId);
      const cardIdx = hand.findIndex((c) => c.id === cardId);
      if (cardIdx < 0) return { ok: false, error: 'Card not found in hand' };
      const card = hand[cardIdx];
      const marble = marbles.find((m) => m.id === marbleId);
      if (!marble) return { ok: false, error: 'Marble not found' };

      const me = room.players.find((p) => p.userId === userId)!;

      // Base deployment with A or K
      if (marble.pos === -1) {
        if (card.rank !== 'A' && card.rank !== 'K') {
          return { ok: false, error: 'Use Ace (A) or King (K) to move a marble out of Base!' };
        }
        marble.pos = startOffset;
        me.score += 15;
        room.publicState.lastMoveText = `${me.displayName} deployed Marble #${marble.id + 1} with ${card.rank}!`;
      } else if (card.rank === 'J') {
        // Swap with first active opponent marble
        const opp = room.players.find(
          (p) =>
            p.userId !== userId &&
            (room.publicState.marbles[p.userId] as Array<{ id: number; pos: number }>).some(
              (m) => m.pos >= 0 && m.pos < 100
            )
        );
        if (!opp) return { ok: false, error: 'No active opponent marble on track to swap with' };
        const oppMarbles = room.publicState.marbles[opp.userId] as Array<{ id: number; pos: number }>;
        const targetMarble = oppMarbles.find((m) => m.pos >= 0 && m.pos < 100)!;
        const oldPos = marble.pos;
        marble.pos = targetMarble.pos;
        targetMarble.pos = oldPos;
        me.score += 25;
        room.publicState.lastMoveText = `${me.displayName} used JACK to swap marbles with ${opp.displayName}!`;
      } else if (marble.pos >= 0 && marble.pos < 100) {
        const steps =
          card.rank === 'A'
            ? 11
            : card.rank === 'K'
            ? 13
            : card.rank === 'Q'
            ? 12
            : card.rank === '4'
            ? -4
            : Number(card.rank) || 1;
        const rel = (((marble.pos - startOffset) % 48) + 48) % 48;
        const nextRel = rel + steps;
        if (nextRel >= 48) {
          // Enter Safe Home Lane (100..103)
          const takenHome = new Set(marbles.filter((m) => m.pos >= 100).map((m) => m.pos));
          const slot = [100, 101, 102, 103].find((s) => !takenHome.has(s));
          if (slot !== undefined) {
            marble.pos = slot;
            me.score += 40;
            room.publicState.lastMoveText = `${me.displayName} reached Safe Home Lane!`;
          } else {
            return { ok: false, error: 'Home lane full' };
          }
        } else {
          const newBoardPos = (((marble.pos + steps) % 48) + 48) % 48;
          marble.pos = newBoardPos;
          me.score += Math.abs(steps);
          // Capture opponent marble if landed on same square
          for (const other of room.players) {
            if (other.userId === userId) continue;
            const omList = room.publicState.marbles[other.userId] as Array<{ id: number; pos: number }>;
            for (const om of omList) {
              if (om.pos === newBoardPos) {
                om.pos = -1;
                me.score += 20;
              }
            }
          }
          room.publicState.lastMoveText = `${me.displayName} moved Marble #${marble.id + 1} (${steps > 0 ? `+${steps}` : steps})`;
        }
      } else {
        return { ok: false, error: 'This marble is already in Safe Home!' };
      }

      hand.splice(cardIdx, 1);
      this.replenishJackarooHand(room, userId, hand, deck);

      const allHome = marbles.every((m) => m.pos >= 100);
      if (allHome) {
        me.score += 120;
        this.finishMatch(room, [userId], `${me.displayName} Brought All Marbles Home!`);
        return { ok: true };
      }

      this.advanceJackarooTurn(room);
      this.broadcastRoom(room);
      return { ok: true };
    }
    return { ok: false, error: 'Invalid Jackaroo action' };
  }

  private replenishJackarooHand(
    room: InternalRoom,
    userId: string,
    hand: Array<{ id: string; rank: string; suit: string }>,
    deck: Array<{ id: string; rank: string; suit: string }>
  ): void {
    if (hand.length === 0) {
      for (let i = 0; i < 4; i++) {
        if (deck.length === 0) deck.push(...buildJackarooDeck());
        hand.push(deck.pop()!);
      }
    }
    room.privateByUser.set(userId, { hand });
    room.publicState.handCounts[userId] = hand.length;
  }

  private advanceJackarooTurn(room: InternalRoom): void {
    const nextIdx = (room.publicState.turnIndex + 1) % room.players.length;
    room.publicState.turnIndex = nextIdx;
    room.publicState.currentTurnUserId = room.players[nextIdx].userId;
  }

  // --- GAME 8: GUESS MY DRAWING ---
  private startDrawingRound(room: InternalRoom, drawerIdx: number): void {
    const drawer = room.players[drawerIdx % room.players.length];
    const shuffled = [...DRAWING_WORDS].sort(() => Math.random() - 0.5);
    const options = shuffled.slice(0, 3);
    room.serverSecrets = {
      drawerIdx: drawerIdx % room.players.length,
      wordOptions: options,
      secretWord: null as string | null,
      guessedIds: [] as string[],
      redoStrokes: [] as any[],
      roundStartedAt: Date.now(),
    };
    room.publicState = {
      maxRounds: Math.min(6, room.players.length * 2),
      drawerId: drawer.userId,
      drawerName: drawer.displayName,
      wordHint: 'Choosing a word...',
      wordLength: 0,
      strokes: [] as any[],
      canUndo: false,
      canRedo: false,
      guessedUserIds: [] as string[],
      guessedDetails: [] as Array<{ userId: string; displayName: string; points: number }>,
    };
    for (const p of room.players) {
      room.privateByUser.set(
        p.userId,
        p.userId === drawer.userId ? { wordOptions: options, secretWord: null } : { wordOptions: null }
      );
    }
    room.phase = 'choose_word';
    this.setPhaseTimer(room, 15000, () => {
      if (!room.serverSecrets.secretWord) {
        this.lockDrawingWord(room, options[0]);
      }
    });
  }

  private lockDrawingWord(room: InternalRoom, word: string): void {
    room.serverSecrets.secretWord = word;
    room.serverSecrets.roundStartedAt = Date.now();
    room.publicState.wordLength = word.length;
    room.publicState.wordHint = word.replace(/[a-zA-Z]/g, '_ ').trim();
    room.privateByUser.set(room.publicState.drawerId, { wordOptions: null, secretWord: word });
    room.phase = 'drawing';
    this.setPhaseTimer(room, 55000, () => this.advanceDrawingRound(room));
    this.broadcastRoom(room);
  }

  private advanceDrawingRound(room: InternalRoom): void {
    const revealedWord = room.serverSecrets.secretWord || '';
    if (revealedWord) {
      this.pushSystemChat(room, `Time's up! The secret word was "${revealedWord}".`);
    }
    if (room.round >= (room.publicState.maxRounds || 4)) {
      const sorted = [...room.players].sort((a, b) => b.score - a.score);
      const top = sorted[0]?.score || 0;
      const winners = sorted.filter((p) => p.score === top);
      this.finishMatch(
        room,
        winners.map((w) => w.userId),
        `${winners.map((w) => w.displayName).join(' & ')} (${top} pts)`
      );
      return;
    }
    room.round += 1;
    this.startDrawingRound(room, (room.serverSecrets.drawerIdx || 0) + 1);
    this.broadcastRoom(room);
  }

  private broadcastDrawSync(room: InternalRoom): void {
    room.publicState.canUndo = room.publicState.strokes.length > 0;
    room.publicState.canRedo = (room.serverSecrets.redoStrokes?.length || 0) > 0;
    for (const p of room.players) {
      this.emitToUser(p.userId, 'gamehub:draw_sync', {
        roomId: room.roomId,
        strokes: room.publicState.strokes,
        canUndo: room.publicState.canUndo,
        canRedo: room.publicState.canRedo,
      });
    }
  }

  private handleDrawingAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    const isDrawer = room.publicState.drawerId === userId;

    if (actionType === 'choose_word' && isDrawer && room.phase === 'choose_word') {
      const word = String(data.word || '');
      const opts: string[] = room.serverSecrets.wordOptions || [];
      if (!opts.includes(word)) return { ok: false, error: 'Invalid word option' };
      this.lockDrawingWord(room, word);
      return { ok: true };
    }

    if (actionType === 'draw_stroke' && isDrawer && room.phase === 'drawing') {
      const stroke = data.stroke;
      if (!stroke || !Array.isArray(stroke.points)) return { ok: false, error: 'Invalid stroke' };
      room.publicState.strokes.push(stroke);
      if (room.publicState.strokes.length > 400) {
        room.publicState.strokes = room.publicState.strokes.slice(-400);
      }
      room.serverSecrets.redoStrokes = [];
      room.publicState.canUndo = room.publicState.strokes.length > 0;
      room.publicState.canRedo = false;
      for (const p of room.players) {
        if (p.userId !== userId) {
          this.emitToUser(p.userId, 'gamehub:draw_stroke', { roomId: room.roomId, stroke });
        }
      }
      return { ok: true };
    }

    if (actionType === 'draw_undo' && isDrawer && room.phase === 'drawing') {
      if (room.publicState.strokes.length > 0) {
        const popped = room.publicState.strokes.pop();
        room.serverSecrets.redoStrokes = room.serverSecrets.redoStrokes || [];
        room.serverSecrets.redoStrokes.push(popped);
        this.broadcastDrawSync(room);
      }
      return { ok: true };
    }

    if (actionType === 'draw_redo' && isDrawer && room.phase === 'drawing') {
      const redoList: any[] = room.serverSecrets.redoStrokes || [];
      if (redoList.length > 0) {
        const restored = redoList.pop();
        room.publicState.strokes.push(restored);
        this.broadcastDrawSync(room);
      }
      return { ok: true };
    }

    if (actionType === 'draw_clear' && isDrawer && room.phase === 'drawing') {
      room.publicState.strokes = [];
      room.serverSecrets.redoStrokes = [];
      room.publicState.canUndo = false;
      room.publicState.canRedo = false;
      for (const p of room.players) {
        this.emitToUser(p.userId, 'gamehub:draw_clear', { roomId: room.roomId });
      }
      return { ok: true };
    }

    if (actionType === 'guess_word' && !isDrawer && room.phase === 'drawing') {
      const guess = String(data.guess || '').trim();
      if (!guess) return { ok: false, error: 'Enter a guess' };
      const guessedIds: string[] = room.serverSecrets.guessedIds || [];
      if (guessedIds.includes(userId)) return { ok: true };

      const secret = String(room.serverSecrets.secretWord || '');
      if (secret && guess.toLowerCase() === secret.toLowerCase()) {
        guessedIds.push(userId);
        room.publicState.guessedUserIds = [...guessedIds];
        const guesser = room.players.find((p) => p.userId === userId);
        const drawer = room.players.find((p) => p.userId === room.publicState.drawerId);
        const remainingMs = Math.max(0, (room.phaseEndsAt || Date.now()) - Date.now());
        const speedRatio = Math.min(1, remainingMs / 55000);
        const pts = Math.round(25 + speedRatio * 65);
        if (guesser) guesser.score += pts;
        if (drawer) drawer.score += 25;
        room.publicState.guessedDetails = [
          ...(room.publicState.guessedDetails || []),
          { userId, displayName: guesser?.displayName || 'Player', points: pts },
        ];
        this.pushSystemChat(room, `${guesser?.displayName} guessed the word! (+${pts} speed pts)`);

        if (guessedIds.length >= room.players.length - 1) {
          this.advanceDrawingRound(room);
        } else {
          this.broadcastRoom(room);
        }
        return { ok: true };
      } else {
        const p = room.players.find((x) => x.userId === userId);
        if (p) {
          room.chat.push({
            id: `gmsg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
            userId: p.userId,
            displayName: p.displayName,
            avatar: p.avatar,
            text: guess,
            createdAt: new Date().toISOString(),
          });
          for (const member of room.players) {
            this.emitToUser(member.userId, 'gamehub:chat', {
              roomId: room.roomId,
              message: room.chat[room.chat.length - 1],
            });
          }
        }
        return { ok: true };
      }
    }

    return { ok: false, error: 'Invalid Drawing action' };
  }

  // --- GAME 9: CARROM ---
  private handleCarromAction(
    room: InternalRoom,
    userId: string,
    actionType: string,
    data: Record<string, any>
  ): { ok: boolean; error?: string } {
    if (room.publicState.currentTurnUserId !== userId) {
      return { ok: false, error: 'Wait for opponent shot to finish!' };
    }
    if (actionType !== 'carrom_shot_commit') {
      return { ok: false, error: 'Unsupported Carrom action' };
    }

    const nextPieces = Array.isArray(data.pieces) ? data.pieces : null;
    if (!nextPieces || nextPieces.length !== 19) {
      return { ok: false, error: 'Invalid board state' };
    }

    const pocketedWhiteNow = Number(data.pocketedWhiteNow) || 0;
    const pocketedBlackNow = Number(data.pocketedBlackNow) || 0;
    const pocketedQueenNow = Boolean(data.pocketedQueenNow);
    const strikerFoul = Boolean(data.strikerFoul);

    const isWhiteTurn = userId === room.publicState.whitePlayerId;
    const p1 = room.players.find((p) => p.userId === room.publicState.whitePlayerId);
    const p2 = room.players.find((p) => p.userId === room.publicState.blackPlayerId);

    room.publicState.pieces = nextPieces.map((p: any) => ({
      id: String(p.id),
      type: p.type === 'queen' ? 'queen' : p.type === 'white' ? 'white' : 'black',
      x: Math.max(40, Math.min(960, Number(p.x) || 500)),
      y: Math.max(40, Math.min(960, Number(p.y) || 500)),
      vx: 0,
      vy: 0,
      pocketed: Boolean(p.pocketed),
    }));

    if (pocketedQueenNow) {
      room.publicState.queenHolderId = userId;
    }
    // Check queen cover if player held queen from previous shot & pocketed own coin
    if (
      room.publicState.queenHolderId === userId &&
      !room.publicState.queenCovered &&
      !strikerFoul &&
      ((isWhiteTurn && pocketedWhiteNow > 0) || (!isWhiteTurn && pocketedBlackNow > 0))
    ) {
      room.publicState.queenCovered = true;
    }

    // Recompute authoritative scores
    const whitesPocketed = room.publicState.pieces.filter(
      (p: any) => p.type === 'white' && p.pocketed
    ).length;
    const blacksPocketed = room.publicState.pieces.filter(
      (p: any) => p.type === 'black' && p.pocketed
    ).length;

    room.publicState.whiteScore =
      whitesPocketed * 10 +
      (room.publicState.queenCovered && room.publicState.queenHolderId === room.publicState.whitePlayerId
        ? 30
        : 0);
    room.publicState.blackScore =
      blacksPocketed * 10 +
      (room.publicState.queenCovered && room.publicState.queenHolderId === room.publicState.blackPlayerId
        ? 30
        : 0);

    if (p1) p1.score = room.publicState.whiteScore;
    if (p2 && p2.userId !== p1?.userId) p2.score = room.publicState.blackScore;

    if (whitesPocketed >= 9 || blacksPocketed >= 9) {
      const winnerId = whitesPocketed >= 9 ? room.publicState.whitePlayerId : room.publicState.blackPlayerId;
      const winPlayer = room.players.find((p) => p.userId === winnerId);
      this.finishMatch(room, [winnerId], `${winPlayer?.displayName || 'Player'} Cleared the Board!`);
      return { ok: true };
    }

    const keepTurn =
      !strikerFoul &&
      ((isWhiteTurn && pocketedWhiteNow > 0) || (!isWhiteTurn && pocketedBlackNow > 0) || pocketedQueenNow);

    if (!keepTurn && room.players.length > 1) {
      const nextIdx = (room.players.findIndex((p) => p.userId === userId) + 1) % room.players.length;
      room.publicState.currentTurnUserId = room.players[nextIdx].userId;
    }

    const activePlayer = room.players.find((p) => p.userId === room.publicState.currentTurnUserId);
    room.publicState.turnNumber = (room.publicState.turnNumber || 1) + 1;
    room.publicState.lastShotSummary = strikerFoul
      ? `Foul! Striker pocketed — ${activePlayer?.displayName}'s turn`
      : keepTurn
      ? `Great shot! ${activePlayer?.displayName} shoots again!`
      : `${activePlayer?.displayName}'s turn`;

    this.broadcastRoom(room);
    return { ok: true };
  }

  handleSocketConnected(userId: string): void {
    const room = this.getUserRoom(userId);
    if (room) {
      this.emitToUser(userId, 'gamehub:state', { room: this.toFullStateForUser(room, userId) });
    }
  }

  handleSocketDisconnected(userId: string, hasRemainingSockets: boolean): void {
    if (!hasRemainingSockets) {
      this.leaveRoom(userId);
    }
  }

  getUserActivity(userId: string): { status: 'In Game Room' | 'Playing a Game'; roomTitle: string; gameId: string; roomId: string } | null {
    const room = this.getUserRoom(userId);
    if (!room) return null;
    return {
      status: room.status === 'playing' ? 'Playing a Game' : 'In Game Room',
      roomTitle: room.title,
      gameId: room.gameId,
      roomId: room.roomId,
    };
  }

  private getUserRoom(userId: string): InternalRoom | undefined {
    const roomId = this.userRoomMap.get(userId);
    return roomId ? this.rooms.get(roomId) : undefined;
  }
}

async function gameCenterStoreIds(userId: string): Promise<string[]> {
  return db.getFriendIds(userId);
}
