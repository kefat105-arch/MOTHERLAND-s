import crypto from 'crypto';
import type {
  VoiceRoomFullState,
  VoiceRoomMessage,
  VoiceRoomParticipant,
  VoiceRoomSeat,
  VoiceRoomSummary,
} from '../types/gameCenter';
import { gameCenterStore, type StoredVoiceRoomMeta } from './gameCenterStore.ts';

export interface VoiceUserInfo {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
}

interface InternalVoiceRoom {
  meta: StoredVoiceRoomMeta;
  seats: VoiceRoomSeat[];
  participants: Map<string, VoiceRoomParticipant>;
  speakerRequests: Map<string, { userId: string; displayName: string; avatar: string; requestedAt: string }>;
  messages: VoiceRoomMessage[];
}

function hashPassword(raw: string): string {
  return crypto.createHash('sha256').update(`ml_vr_${raw}`).digest('hex');
}

function makeRoomCode(): string {
  const num = 100000 + Math.floor(Math.random() * 899999);
  return `VR-${num}`;
}

export class VoiceRoomEngine {
  private rooms = new Map<string, InternalVoiceRoom>();
  private userRoomMap = new Map<string, string>();
  private loaded = false;
  private emitToUser: (userId: string, event: string, payload: Record<string, any>) => void;

  constructor(emitToUser: (userId: string, event: string, payload: Record<string, any>) => void) {
    this.emitToUser = emitToUser;
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    const metas = await gameCenterStore.listVoiceRoomMetas();
    for (const meta of metas) {
      if (!this.rooms.has(meta.roomId)) {
        this.rooms.set(meta.roomId, this.createInternalFromMeta(meta));
      }
    }
  }

  private createInternalFromMeta(meta: StoredVoiceRoomMeta): InternalVoiceRoom {
    const seats: VoiceRoomSeat[] = Array.from({ length: meta.maxSpeakers || 8 }, (_, idx) => ({
      seatIndex: idx,
      userId: null,
      isMuted: false,
      isSpeaking: false,
      isLocked: false,
    }));
    return {
      meta,
      seats,
      participants: new Map(),
      speakerRequests: new Map(),
      messages: [],
    };
  }

  private broadcastRoom(room: InternalVoiceRoom): void {
    const full = this.toFullState(room);
    for (const uid of room.participants.keys()) {
      this.emitToUser(uid, 'voice:state', { room: full });
    }
  }

  private toSummary(room: InternalVoiceRoom): VoiceRoomSummary {
    const speakerCount = room.seats.filter((s) => Boolean(s.userId)).length;
    return {
      roomId: room.meta.roomId,
      roomCode: room.meta.roomCode,
      title: room.meta.title,
      topic: room.meta.topic,
      coverTheme: room.meta.coverTheme,
      ownerId: room.meta.ownerId,
      ownerName: room.meta.ownerName,
      ownerAvatar: room.meta.ownerAvatar,
      isPrivate: room.meta.isPrivate,
      hasPassword: room.meta.hasPassword,
      locked: room.meta.locked,
      participantCount: room.participants.size,
      speakerCount,
      maxSpeakers: room.meta.maxSpeakers,
      createdAt: room.meta.createdAt,
    };
  }

  private toFullState(room: InternalVoiceRoom): VoiceRoomFullState {
    return {
      ...this.toSummary(room),
      seats: room.seats.map((s) => ({ ...s })),
      participants: Array.from(room.participants.values()),
      speakerRequests: Array.from(room.speakerRequests.values()),
      messages: room.messages.slice(-80),
    };
  }

  async listRooms(viewerId?: string, includePrivateOwn = true): Promise<VoiceRoomSummary[]> {
    await this.ensureLoaded();
    const list: VoiceRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.meta.isPrivate) {
        const isMember = viewerId && (room.meta.ownerId === viewerId || room.participants.has(viewerId));
        if (!includePrivateOwn || !isMember) continue;
      }
      list.push(this.toSummary(room));
    }
    list.sort((a, b) => b.participantCount - a.participantCount || b.createdAt.localeCompare(a.createdAt));
    return list;
  }

  async createRoom(
    user: VoiceUserInfo,
    params: {
      title: string;
      topic?: string;
      coverTheme?: StoredVoiceRoomMeta['coverTheme'];
      isPrivate?: boolean;
      password?: string;
    }
  ): Promise<VoiceRoomFullState> {
    await this.ensureLoaded();
    const roomId = `vr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const rawPass = (params.password || '').trim();
    const meta: StoredVoiceRoomMeta = {
      roomId,
      roomCode: makeRoomCode(),
      title: (params.title || `${user.displayName}'s Voice Lounge`).trim().slice(0, 64),
      topic: (params.topic || 'Hangout · Music · Friends').trim().slice(0, 80),
      coverTheme: params.coverTheme || 'midnight',
      ownerId: Boolean(params.isPrivate) ? user.id : user.id,
      ownerName: user.displayName,
      ownerAvatar: user.avatar,
      isPrivate: Boolean(params.isPrivate),
      hasPassword: Boolean(rawPass),
      passwordHash: rawPass ? hashPassword(rawPass) : undefined,
      locked: false,
      maxSpeakers: 8,
      createdAt: new Date().toISOString(),
    };
    const room = this.createInternalFromMeta(meta);
    this.rooms.set(roomId, room);
    await gameCenterStore.saveVoiceRoomMeta(meta);
    await gameCenterStore.incrementCounter(user.id, 'roomsCreated');
    return this.joinRoom(user, { roomId, password: rawPass }).then((r) => r.room!);
  }

  async joinRoom(
    user: VoiceUserInfo,
    params: { roomId?: string; roomCode?: string; password?: string }
  ): Promise<{ ok: boolean; error?: string; room?: VoiceRoomFullState }> {
    await this.ensureLoaded();
    let targetRoom: InternalVoiceRoom | undefined;
    if (params.roomId) {
      targetRoom = this.rooms.get(params.roomId);
    } else if (params.roomCode) {
      const codeUpper = params.roomCode.trim().toUpperCase();
      for (const r of this.rooms.values()) {
        if (r.meta.roomCode.toUpperCase() === codeUpper) {
          targetRoom = r;
          break;
        }
      }
    }
    if (!targetRoom) return { ok: false, error: 'Voice room not found' };

    const isOwner = targetRoom.meta.ownerId === user.id;
    if (targetRoom.meta.locked && !isOwner && !targetRoom.participants.has(user.id)) {
      return { ok: false, error: 'This Voice Room is locked by the Host' };
    }
    if (targetRoom.meta.hasPassword && !isOwner && !targetRoom.participants.has(user.id)) {
      const provided = hashPassword((params.password || '').trim());
      if (provided !== targetRoom.meta.passwordHash) {
        return { ok: false, error: 'Incorrect room password' };
      }
    }

    const prevRoomId = this.userRoomMap.get(user.id);
    if (prevRoomId && prevRoomId !== targetRoom.meta.roomId) {
      await this.leaveRoom(user.id);
    }

    this.userRoomMap.set(user.id, targetRoom.meta.roomId);

    const existing = targetRoom.participants.get(user.id);
    if (!existing) {
      let assignedSeat: number | null = null;
      if (isOwner && !targetRoom.seats[0].userId) {
        assignedSeat = 0;
        targetRoom.seats[0] = {
          seatIndex: 0,
          userId: user.id,
          displayName: user.displayName,
          username: user.username,
          avatar: user.avatar,
          isHost: true,
          isMuted: false,
          isSpeaking: false,
          isLocked: false,
        };
      }

      targetRoom.participants.set(user.id, {
        userId: user.id,
        displayName: user.displayName,
        username: user.username,
        avatar: user.avatar,
        isHost: isOwner,
        seatIndex: assignedSeat,
        isMuted: false,
        isSpeaking: false,
        requestedSeat: false,
      });

      this.pushSystemMessage(targetRoom, `${user.displayName} joined the Voice Room`);
      await gameCenterStore.incrementCounter(user.id, 'voiceRoomsJoined');
    }

    this.broadcastRoom(targetRoom);
    return { ok: true, room: this.toFullState(targetRoom) };
  }

  async leaveRoom(userId: string): Promise<void> {
    const roomId = this.userRoomMap.get(userId);
    if (!roomId) return;
    this.userRoomMap.delete(userId);
    const room = this.rooms.get(roomId);
    if (!room) return;

    const leaving = room.participants.get(userId);
    room.participants.delete(userId);
    room.speakerRequests.delete(userId);

    for (let i = 0; i < room.seats.length; i++) {
      if (room.seats[i].userId === userId) {
        room.seats[i] = {
          seatIndex: i,
          userId: null,
          isMuted: false,
          isSpeaking: false,
          isLocked: room.seats[i].isLocked,
        };
      }
    }

    if (leaving && room.meta.ownerId === userId && room.participants.size > 0) {
      const nextHost = Array.from(room.participants.values())[0];
      room.meta.ownerId = nextHost.userId;
      room.meta.ownerName = nextHost.displayName;
      room.meta.ownerAvatar = nextHost.avatar;
      nextHost.isHost = true;
      for (const seat of room.seats) {
        if (seat.userId === nextHost.userId) seat.isHost = true;
      }
      await gameCenterStore.saveVoiceRoomMeta(room.meta);
      this.pushSystemMessage(room, `${nextHost.displayName} is now the Host`);
    } else if (leaving) {
      this.pushSystemMessage(room, `${leaving.displayName} left the room`);
    }

    this.emitToUser(userId, 'voice:left', { roomId });
    this.broadcastRoom(room);
  }

  async deleteRoom(userId: string, roomId: string): Promise<{ ok: boolean; error?: string }> {
    await this.ensureLoaded();
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'Room not found' };
    if (room.meta.ownerId !== userId) {
      return { ok: false, error: 'Only the room owner can close this room' };
    }
    for (const uid of Array.from(room.participants.keys())) {
      this.userRoomMap.delete(uid);
      this.emitToUser(uid, 'voice:left', { roomId, closed: true });
    }
    this.rooms.delete(roomId);
    await gameCenterStore.deleteVoiceRoomMeta(roomId);
    return { ok: true };
  }

  requestSpeak(userId: string, preferredSeatIndex?: number): { ok: boolean; error?: string } {
    const room = this.getUserRoom(userId);
    if (!room) return { ok: false, error: 'Join a voice room first' };
    const p = room.participants.get(userId);
    if (!p) return { ok: false, error: 'Not in room' };
    if (p.seatIndex !== null) return { ok: true };

    // Host can claim any open unlocked seat directly
    if (room.meta.ownerId === userId) {
      const targetIdx =
        typeof preferredSeatIndex === 'number' &&
        preferredSeatIndex >= 0 &&
        preferredSeatIndex < room.seats.length &&
        !room.seats[preferredSeatIndex].userId
          ? preferredSeatIndex
          : room.seats.findIndex((s) => !s.userId && !s.isLocked);
      if (targetIdx >= 0) {
        this.assignSeat(room, p, targetIdx);
        this.broadcastRoom(room);
        return { ok: true };
      }
    }

    p.requestedSeat = true;
    room.speakerRequests.set(userId, {
      userId,
      displayName: p.displayName,
      avatar: p.avatar,
      requestedAt: new Date().toISOString(),
    });
    this.broadcastRoom(room);
    return { ok: true };
  }

  respondSeatRequest(
    hostId: string,
    targetUserId: string,
    approve: boolean,
    seatIndex?: number
  ): { ok: boolean; error?: string } {
    const room = this.getUserRoom(hostId);
    if (!room) return { ok: false, error: 'Not in room' };
    if (room.meta.ownerId !== hostId) return { ok: false, error: 'Host privileges required' };

    const target = room.participants.get(targetUserId);
    room.speakerRequests.delete(targetUserId);
    if (!target) {
      this.broadcastRoom(room);
      return { ok: false, error: 'User left the room' };
    }
    target.requestedSeat = false;

    if (approve) {
      const idx =
        typeof seatIndex === 'number' &&
        seatIndex >= 0 &&
        seatIndex < room.seats.length &&
        !room.seats[seatIndex].userId
          ? seatIndex
          : room.seats.findIndex((s) => !s.userId && !s.isLocked);
      if (idx < 0) return { ok: false, error: 'No open speaker seats available' };
      this.assignSeat(room, target, idx);
      this.pushSystemMessage(room, `${target.displayName} joined Speaker Seat #${idx + 1}`);
    }
    this.broadcastRoom(room);
    return { ok: true };
  }

  leaveSeat(userId: string): void {
    const room = this.getUserRoom(userId);
    if (!room) return;
    const p = room.participants.get(userId);
    if (!p || p.seatIndex === null) return;
    const prevIdx = p.seatIndex;
    room.seats[prevIdx] = {
      seatIndex: prevIdx,
      userId: null,
      isMuted: false,
      isSpeaking: false,
      isLocked: room.seats[prevIdx].isLocked,
    };
    p.seatIndex = null;
    p.isSpeaking = false;
    this.broadcastRoom(room);
  }

  hostControl(
    hostId: string,
    action: 'mute' | 'unmute' | 'kick_seat' | 'kick_user' | 'transfer_host' | 'toggle_lock',
    targetUserId?: string
  ): { ok: boolean; error?: string } {
    const room = this.getUserRoom(hostId);
    if (!room) return { ok: false, error: 'Not in room' };
    if (room.meta.ownerId !== hostId) return { ok: false, error: 'Host only action' };

    if (action === 'toggle_lock') {
      room.meta.locked = !room.meta.locked;
      void gameCenterStore.saveVoiceRoomMeta(room.meta);
      this.pushSystemMessage(
        room,
        room.meta.locked ? 'Room locked by Host' : 'Room unlocked by Host'
      );
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (!targetUserId) return { ok: false, error: 'Target required' };
    const target = room.participants.get(targetUserId);
    if (!target) return { ok: false, error: 'Participant not found' };

    if (action === 'mute' || action === 'unmute') {
      target.isMuted = action === 'mute';
      if (target.isMuted) target.isSpeaking = false;
      if (target.seatIndex !== null) {
        room.seats[target.seatIndex].isMuted = target.isMuted;
        if (target.isMuted) room.seats[target.seatIndex].isSpeaking = false;
      }
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (action === 'kick_seat') {
      if (target.seatIndex !== null) {
        const idx = target.seatIndex;
        room.seats[idx] = {
          seatIndex: idx,
          userId: null,
          isMuted: false,
          isSpeaking: false,
          isLocked: room.seats[idx].isLocked,
        };
        target.seatIndex = null;
        target.isSpeaking = false;
        this.pushSystemMessage(room, `${target.displayName} moved to audience`);
        this.broadcastRoom(room);
      }
      return { ok: true };
    }

    if (action === 'kick_user') {
      void this.leaveRoom(targetUserId);
      this.emitToUser(targetUserId, 'voice:error', {
        message: 'You were removed from the Voice Room by the Host.',
      });
      return { ok: true };
    }

    if (action === 'transfer_host') {
      const oldHost = room.participants.get(hostId);
      if (oldHost) oldHost.isHost = false;
      target.isHost = true;
      room.meta.ownerId = target.userId;
      room.meta.ownerName = target.displayName;
      room.meta.ownerAvatar = target.avatar;
      for (const s of room.seats) {
        s.isHost = s.userId === target.userId;
      }
      void gameCenterStore.saveVoiceRoomMeta(room.meta);
      this.pushSystemMessage(room, `Host transferred to ${target.displayName}`);
      this.broadcastRoom(room);
      return { ok: true };
    }

    return { ok: false, error: 'Unsupported action' };
  }

  updateMediaState(userId: string, isMuted?: boolean, isSpeaking?: boolean): void {
    const room = this.getUserRoom(userId);
    if (!room) return;
    const p = room.participants.get(userId);
    if (!p) return;
    if (typeof isMuted === 'boolean') p.isMuted = isMuted;
    if (typeof isSpeaking === 'boolean') p.isSpeaking = !p.isMuted && isSpeaking;
    if (p.seatIndex !== null) {
      room.seats[p.seatIndex].isMuted = p.isMuted;
      room.seats[p.seatIndex].isSpeaking = p.isSpeaking;
    }
    this.broadcastRoom(room);
  }

  sendMessage(
    userId: string,
    kind: VoiceRoomMessage['kind'],
    text: string,
    soundId?: string
  ): void {
    const room = this.getUserRoom(userId);
    if (!room) return;
    const p = room.participants.get(userId);
    if (!p) return;
    const clean = text.trim().slice(0, 280);
    if (!clean) return;

    const msg: VoiceRoomMessage = {
      id: `vmsg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      userId: p.userId,
      displayName: p.displayName,
      avatar: p.avatar,
      kind: kind === 'emoji' || kind === 'sound' ? kind : 'text',
      text: clean,
      soundId,
      createdAt: new Date().toISOString(),
    };
    room.messages.push(msg);
    if (room.messages.length > 100) room.messages = room.messages.slice(-100);
    for (const uid of room.participants.keys()) {
      this.emitToUser(uid, 'voice:chat', { roomId: room.meta.roomId, message: msg });
    }
  }

  relayWebRtcSignal(fromUserId: string, targetUserId: string, signal: Record<string, any>): void {
    const room = this.getUserRoom(fromUserId);
    if (!room || !targetUserId || !room.participants.has(targetUserId)) return;
    this.emitToUser(targetUserId, 'voice:webrtc_signal', {
      roomId: room.meta.roomId,
      fromUserId,
      signal,
    });
  }

  handleSocketConnected(userId: string): void {
    const room = this.getUserRoom(userId);
    if (room) {
      this.emitToUser(userId, 'voice:state', { room: this.toFullState(room) });
    }
  }

  handleSocketDisconnected(userId: string, hasRemainingSockets: boolean): void {
    if (!hasRemainingSockets) {
      void this.leaveRoom(userId);
    }
  }

  getUserActiveVoiceRoom(userId: string): { roomId: string; title: string } | null {
    const room = this.getUserRoom(userId);
    if (!room) return null;
    return { roomId: room.meta.roomId, title: room.meta.title };
  }

  private getUserRoom(userId: string): InternalVoiceRoom | undefined {
    const roomId = this.userRoomMap.get(userId);
    return roomId ? this.rooms.get(roomId) : undefined;
  }

  private assignSeat(room: InternalVoiceRoom, p: VoiceRoomParticipant, seatIdx: number): void {
    if (p.seatIndex !== null && room.seats[p.seatIndex]) {
      room.seats[p.seatIndex] = {
        seatIndex: p.seatIndex,
        userId: null,
        isMuted: false,
        isSpeaking: false,
        isLocked: room.seats[p.seatIndex].isLocked,
      };
    }
    p.seatIndex = seatIdx;
    p.requestedSeat = false;
    room.speakerRequests.delete(p.userId);
    room.seats[seatIdx] = {
      seatIndex: seatIdx,
      userId: p.userId,
      displayName: p.displayName,
      username: p.username,
      avatar: p.avatar,
      isHost: p.isHost,
      isMuted: p.isMuted,
      isSpeaking: false,
      isLocked: room.seats[seatIdx].isLocked,
    };
  }

  private pushSystemMessage(room: InternalVoiceRoom, text: string): void {
    const msg: VoiceRoomMessage = {
      id: `vsys_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
      userId: 'system',
      displayName: 'Room System',
      avatar: '',
      kind: 'system',
      text,
      createdAt: new Date().toISOString(),
    };
    room.messages.push(msg);
    if (room.messages.length > 100) room.messages = room.messages.slice(-100);
  }
}
