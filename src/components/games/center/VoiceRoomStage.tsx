import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Hand,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  Radio,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Unlock,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../../../api';
import type { RealtimeEvent } from '../../../hooks/useRealtime';
import type { UserProfile } from '../../../types';
import type { VoiceRoomFullState } from '../../../types/gameCenter';
import type { PlayerPopupSeed } from './PlayerProfileModal';
import { ensureOneTimeMicrophone, releaseMicrophoneStream } from '../../../utils/permissionManager';

interface VoiceRoomStageProps {
  initialRoom: VoiceRoomFullState;
  currentUser: UserProfile;
  unreadMessagesCount?: number;
  sendWsEvent: (event: string, payload: Record<string, any>) => boolean;
  subscribeSpyEvents: (listener: (evt: RealtimeEvent) => void) => () => void;
  onOpenMessenger?: (tab?: 'chats' | 'friends') => void;
  onSelectPlayer?: (seed: PlayerPopupSeed) => void;
  onExit: () => void;
}

const COVER_THEMES: Record<string, string> = {
  midnight: 'from-[#0B0F23] via-[#131A38] to-[#0A0E1C]',
  emerald: 'from-[#071D1A] via-[#0D2E29] to-[#081316]',
  crimson: 'from-[#230B18] via-[#311125] to-[#110913]',
  aurora: 'from-[#0C192C] via-[#142947] to-[#0C1022]',
  royal: 'from-[#19102E] via-[#27184A] to-[#0E0B1D]',
};

const QUICK_EMOJIS = ['👏', '🔥', '❤️', '😂', '🎤', '✨'];
const SOUND_EFFECTS = [
  { id: 'cheer', label: 'Cheer', freq: 523.25 },
  { id: 'ding', label: 'Ding', freq: 880 },
  { id: 'clap', label: 'Pop', freq: 392 },
];

function playLocalSoundCue(freq: number): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // ignore audio block
  }
}

export const VoiceRoomStage: React.FC<VoiceRoomStageProps> = ({
  initialRoom,
  currentUser,
  unreadMessagesCount = 0,
  sendWsEvent,
  subscribeSpyEvents,
  onOpenMessenger,
  onSelectPlayer,
  onExit,
}) => {
  const [room, setRoom] = useState<VoiceRoomFullState>(initialRoom);
  const [chatText, setChatText] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [micStatusNote, setMicStatusNote] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [showHostMenuUserId, setShowHostMenuUserId] = useState<string | null>(null);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [friendsList, setFriendsList] = useState<UserProfile[]>([]);
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const [messengerInvitedIds, setMessengerInvitedIds] = useState<Record<string, boolean>>({});
  const [errorBanner, setErrorBanner] = useState('');

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const iceConfigRef = useRef<RTCIceServer[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ]);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const speakerEnabledRef = useRef(speakerEnabled);
  speakerEnabledRef.current = speakerEnabled;

  const myParticipant = room.participants.find((p) => p.userId === currentUser.id);
  const amHost = room.ownerId === currentUser.id;
  const amOnSeat = myParticipant?.seatIndex !== null && myParticipant?.seatIndex !== undefined;

  useEffect(() => {
    api
      .getWebRtcConfig()
      .then((cfg) => {
        if (Array.isArray(cfg?.iceServers) && cfg.iceServers.length > 0) {
          iceConfigRef.current = cfg.iceServers;
        }
      })
      .catch(() => {});
  }, []);

  // Scroll chat on new messages
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [room.messages.length]);

  const stopLocalMic = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      localStreamRef.current = null;
    }
  }, []);

  // Acquire mic ONLY when user sits in a speaker seat, and attach audio level meter
  useEffect(() => {
    if (!amOnSeat) {
      stopLocalMic();
      return;
    }
    let cancelled = false;
    let meterTimer: number | null = null;
    let audioCtx: AudioContext | null = null;
    let lastSpeaking = false;

    const startMic = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicStatusNote('Microphone unsupported in this browser.');
        return;
      }
      try {
        const stream = await ensureOneTimeMicrophone({
          explicit: false,
          constraints: { echoCancellation: true, noiseSuppression: true },
        });
        if (!stream) {
          setMicStatusNote('মাইক্রোফোনের অনুমতি দিলে ভয়েস রুম চালু হবে (একবার Allow করলেই হবে)।');
          return;
        }
        if (cancelled) {
          releaseMicrophoneStream(stream);
          return;
        }
        localStreamRef.current = stream;
        stream.getAudioTracks().forEach((t) => {
          t.enabled = !micMuted;
        });
        setMicStatusNote('');

        // Attach tracks to active peer connections
        const track = stream.getAudioTracks()[0];
        if (track) {
          for (const pc of peersRef.current.values()) {
            const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
            if (sender) {
              void sender.replaceTrack(track).catch(() => {});
            } else {
              pc.addTrack(track, stream);
            }
          }
        }

        // Real WebAudio volume meter so speaking glow reflects actual mic input
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        if (Ctx) {
          audioCtx = new Ctx();
          const src = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          meterTimer = window.setInterval(() => {
            if (cancelled) return;
            analyser.getByteFrequencyData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) sum += buf[i];
            const avg = sum / buf.length;
            const speakingNow = !micMuted && avg > 16;
            if (speakingNow !== lastSpeaking) {
              lastSpeaking = speakingNow;
              sendWsEvent('voice:media_state', { isMuted: micMuted, isSpeaking: speakingNow });
            }
          }, 280);
        }
      } catch {
        setMicStatusNote('Microphone access denied or unavailable — listening only.');
      }
    };

    void startMic();
    return () => {
      cancelled = true;
      if (meterTimer) window.clearInterval(meterTimer);
      if (audioCtx) void audioCtx.close().catch(() => {});
    };
  }, [amOnSeat, micMuted, sendWsEvent, stopLocalMic]);

  // Update mute track toggle without restarting mic
  useEffect(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !micMuted;
      });
    }
    sendWsEvent('voice:media_state', { isMuted: micMuted });
  }, [micMuted, sendWsEvent]);

  // Update speaker mute on remote <audio> elements
  useEffect(() => {
    for (const audio of remoteAudioElsRef.current.values()) {
      audio.muted = !speakerEnabled;
    }
  }, [speakerEnabled]);

  const getOrCreatePeer = useCallback(
    (peerUserId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerUserId);
      if (existing) return existing;
      const pc = new RTCPeerConnection({ iceServers: iceConfigRef.current });

      if (localStreamRef.current) {
        const t = localStreamRef.current.getAudioTracks()[0];
        if (t) pc.addTrack(t, localStreamRef.current);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWsEvent('voice:webrtc_signal', {
            targetUserId: peerUserId,
            signal: { type: 'ice', candidate: ev.candidate },
          });
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0];
        if (!stream) return;
        let audio = remoteAudioElsRef.current.get(peerUserId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          remoteAudioElsRef.current.set(peerUserId, audio);
        }
        audio.srcObject = stream;
        audio.muted = !speakerEnabledRef.current;
        void audio.play().catch(() => {});
      };

      peersRef.current.set(peerUserId, pc);
      return pc;
    },
    [sendWsEvent]
  );

  // Initiate WebRTC audio mesh with speakers when needed
  useEffect(() => {
    const otherSpeakers = room.participants.filter(
      (p) => p.userId !== currentUser.id && p.seatIndex !== null
    );
    for (const sp of otherSpeakers) {
      if (!peersRef.current.has(sp.userId) && currentUser.id < sp.userId) {
        const pc = getOrCreatePeer(sp.userId);
        void pc
          .createOffer({ offerToReceiveAudio: true })
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => {
            sendWsEvent('voice:webrtc_signal', {
              targetUserId: sp.userId,
              signal: { type: 'offer', sdp: offer },
            });
          })
          .catch(() => {});
      }
    }
  }, [room.participants, currentUser.id, getOrCreatePeer, sendWsEvent]);

  // Subscribe to real-time voice room WS events
  useEffect(() => {
    const unsub = subscribeSpyEvents((evt) => {
      if (evt.type === 'voice:state' && evt.room) {
        setRoom(evt.room);
      } else if (evt.type === 'voice:chat' && evt.message && evt.roomId === roomRef.current.roomId) {
        if (evt.message.kind === 'sound') {
          const sfx = SOUND_EFFECTS.find((s) => s.id === evt.message.soundId);
          if (sfx) playLocalSoundCue(sfx.freq);
        }
        setRoom((prev) => {
          if (prev.messages.some((m) => m.id === evt.message.id)) return prev;
          return { ...prev, messages: [...prev.messages, evt.message].slice(-100) };
        });
      } else if (evt.type === 'voice:error' && evt.message) {
        setErrorBanner(String(evt.message));
      } else if (evt.type === 'voice:left' && evt.closed) {
        onExit();
      } else if (
        evt.type === 'voice:webrtc_signal' &&
        evt.fromUserId &&
        evt.signal &&
        evt.roomId === roomRef.current.roomId
      ) {
        const pc = getOrCreatePeer(String(evt.fromUserId));
        const sig = evt.signal;
        if (sig.type === 'offer' && sig.sdp) {
          void pc
            .setRemoteDescription(new RTCSessionDescription(sig.sdp))
            .then(() => pc.createAnswer())
            .then((ans) => pc.setLocalDescription(ans).then(() => ans))
            .then((ans) => {
              sendWsEvent('voice:webrtc_signal', {
                targetUserId: evt.fromUserId,
                signal: { type: 'answer', sdp: ans },
              });
            })
            .catch(() => {});
        } else if (sig.type === 'answer' && sig.sdp) {
          void pc.setRemoteDescription(new RTCSessionDescription(sig.sdp)).catch(() => {});
        } else if (sig.type === 'ice' && sig.candidate) {
          void pc.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
        }
      }
    });
    return unsub;
  }, [getOrCreatePeer, onExit, sendWsEvent, subscribeSpyEvents]);

  // Cleanup WebRTC & mic on unmount
  useEffect(() => {
    return () => {
      stopLocalMic();
      for (const pc of peersRef.current.values()) {
        try {
          pc.close();
        } catch {
          // ignore
        }
      }
      peersRef.current.clear();
      for (const a of remoteAudioElsRef.current.values()) {
        a.srcObject = null;
      }
      remoteAudioElsRef.current.clear();
    };
  }, [stopLocalMic]);

  const handleLeave = () => {
    sendWsEvent('voice:leave', {});
    onExit();
  };

  const handleDeleteRoom = async () => {
    try {
      await api.deleteVoiceRoom(room.roomId);
      onExit();
    } catch (err: any) {
      setErrorBanner(err?.message || 'Unable to close room');
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    sendWsEvent('voice:chat', { kind: 'text', text: chatText.trim() });
    setChatText('');
  };

  const openInviteFriends = async () => {
    setShowInviteModal(true);
    try {
      const res = await api.getFriendsData();
      setFriendsList(res.friends || []);
    } catch {
      setFriendsList([]);
    }
  };

  const themeClass = COVER_THEMES[room.coverTheme] || COVER_THEMES.midnight;
  const audience = room.participants.filter((p) => p.seatIndex === null);

  return (
    <div
      data-testid="voice-room-stage"
      className={`rounded-3xl overflow-hidden bg-gradient-to-b ${themeClass} text-slate-100 border border-white/10 shadow-2xl flex flex-col min-h-[78vh]`}
    >
      {/* Top Room Header */}
      <div className="px-4 py-3.5 bg-black/30 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={handleLeave}
            className="min-w-[42px] min-h-[42px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
            aria-label="Leave Voice Room"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <img
            src={room.ownerAvatar}
            alt={room.ownerName}
            className="w-10 h-10 rounded-2xl object-cover border border-amber-400/50 shrink-0"
          />

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm sm:text-base font-black text-white truncate">{room.title}</h2>
              {room.locked && <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-300">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(room.roomCode);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1500);
                }}
                className="inline-flex items-center gap-1 font-bold text-teal-300 hover:underline"
              >
                <span>ID: {room.roomCode}</span>
                {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Users className="w-3 h-3" />
                {room.participants.length}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenMessenger && (
            <button
              type="button"
              onClick={() => onOpenMessenger('chats')}
              className="relative min-h-[40px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-black flex items-center gap-1"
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
            onClick={() => void openInviteFriends()}
            className="min-h-[40px] px-3 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-400/40 text-teal-200 text-xs font-black flex items-center gap-1"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Invite</span>
          </button>

          {amHost && (
            <>
              <button
                type="button"
                onClick={() => sendWsEvent('voice:host_control', { action: 'toggle_lock' })}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
                title={room.locked ? 'Unlock Room' : 'Lock Room'}
              >
                {room.locked ? <Lock className="w-4 h-4 text-amber-400" /> : <Unlock className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteRoom()}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 flex items-center justify-center"
                title="Close Voice Room"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {errorBanner && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs font-bold text-rose-200 flex items-center justify-between">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {micStatusNote && (
        <div className="mx-4 mt-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-[11px] font-semibold text-amber-200">
          {micStatusNote}
        </div>
      )}

      {/* Main Responsive Stage: Left/Top Speaker Seats + Right/Bottom Live Chat */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        <div className="lg:col-span-7 space-y-4">
          {/* 8 Speaker Seats */}
          <div className="grid grid-cols-4 gap-3 sm:gap-4">
            {room.seats.map((seat) => {
              const occupied = Boolean(seat.userId);
              return (
                <div key={seat.seatIndex} className="relative flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!occupied && !amOnSeat) {
                        sendWsEvent('voice:request_speak', { seatIndex: seat.seatIndex });
                      } else if (occupied && amHost && seat.userId !== currentUser.id) {
                        setShowHostMenuUserId(
                          showHostMenuUserId === seat.userId ? null : seat.userId
                        );
                      } else if (occupied && seat.userId) {
                        onSelectPlayer?.({
                          userId: seat.userId,
                          displayName: seat.displayName,
                          username: seat.username,
                          avatar: seat.avatar,
                          activityStatus: 'In Voice Room',
                          currentRoomTitle: room.title,
                        });
                      }
                    }}
                    className={`relative w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center transition-all ${
                      occupied
                        ? seat.isSpeaking && !seat.isMuted
                          ? 'ring-4 ring-teal-400 shadow-[0_0_24px_rgba(45,212,191,0.55)] bg-slate-800'
                          : 'ring-2 ring-white/25 bg-slate-800'
                        : 'border-2 border-dashed border-white/20 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    {occupied ? (
                      <>
                        <img
                          src={seat.avatar}
                          alt={seat.displayName}
                          className="w-full h-full rounded-full object-cover"
                        />
                        {seat.isHost && (
                          <span className="absolute -top-1.5 -right-1 w-6 h-6 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow">
                            <Crown className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <span
                          className={`absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center shadow ${
                            seat.isMuted ? 'bg-rose-600 text-white' : 'bg-teal-500 text-slate-950'
                          }`}
                        >
                          {seat.isMuted ? (
                            <MicOff className="w-3 h-3" />
                          ) : (
                            <Mic className="w-3 h-3" />
                          )}
                        </span>
                      </>
                    ) : (
                      <div className="flex flex-col items-center text-slate-400">
                        <Mic className="w-5 h-5" />
                        <span className="text-[9px] font-bold mt-0.5">#{seat.seatIndex + 1}</span>
                      </div>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!occupied}
                    onClick={() => {
                      if (occupied && seat.userId) {
                        onSelectPlayer?.({
                          userId: seat.userId,
                          displayName: seat.displayName,
                          username: seat.username,
                          avatar: seat.avatar,
                          activityStatus: 'In Voice Room',
                          currentRoomTitle: room.title,
                        });
                      }
                    }}
                    className="text-[11px] font-bold text-slate-200 truncate max-w-[76px] text-center hover:underline disabled:no-underline"
                  >
                    {occupied ? seat.displayName : 'Open Seat'}
                  </button>

                  {/* Host Context Menu for Speaker Seat */}
                  {amHost && occupied && showHostMenuUserId === seat.userId && (
                    <div className="absolute top-20 z-20 w-40 rounded-2xl bg-slate-950 border border-white/20 p-1.5 shadow-2xl space-y-1 text-left">
                      <button
                        type="button"
                        onClick={() => {
                          sendWsEvent('voice:host_control', {
                            action: seat.isMuted ? 'unmute' : 'mute',
                            targetUserId: seat.userId,
                          });
                          setShowHostMenuUserId(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-[11px] font-bold flex items-center gap-1.5"
                      >
                        {seat.isMuted ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                        <span>{seat.isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sendWsEvent('voice:host_control', {
                            action: 'kick_seat',
                            targetUserId: seat.userId,
                          });
                          setShowHostMenuUserId(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-[11px] font-bold flex items-center gap-1.5"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>Move to Audience</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sendWsEvent('voice:host_control', {
                            action: 'transfer_host',
                            targetUserId: seat.userId,
                          });
                          setShowHostMenuUserId(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-[11px] font-bold text-amber-300 flex items-center gap-1.5"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>Make Host</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sendWsEvent('voice:host_control', {
                            action: 'kick_user',
                            targetUserId: seat.userId,
                          });
                          setShowHostMenuUserId(null);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/20 text-[11px] font-bold text-rose-400 flex items-center gap-1.5"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Kick from Room</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Host Speaker Requests Queue */}
          {amHost && room.speakerRequests.length > 0 && (
            <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 p-3 space-y-2">
              <p className="text-xs font-black text-amber-200 flex items-center gap-1.5">
                <Hand className="w-4 h-4" />
                <span>Speaker Requests ({room.speakerRequests.length})</span>
              </p>
              <div className="space-y-1.5">
                {room.speakerRequests.map((req) => (
                  <div
                    key={req.userId}
                    className="flex items-center justify-between gap-2 bg-black/30 rounded-xl px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <img src={req.avatar} alt={req.displayName} className="w-7 h-7 rounded-full" />
                      <span className="text-xs font-bold truncate">{req.displayName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          sendWsEvent('voice:respond_seat', {
                            targetUserId: req.userId,
                            approve: true,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-black"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sendWsEvent('voice:respond_seat', {
                            targetUserId: req.userId,
                            approve: false,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-200 text-[11px] font-bold"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Audience Area */}
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-300">
              <span className="flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-teal-400" />
                Audience Listeners ({audience.length})
              </span>
              <span className="text-[11px] text-slate-400">{room.topic}</span>
            </div>
            {audience.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                All current members are seated on speaker mics.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {audience.map((p) => (
                  <div
                    key={p.userId}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-xs font-semibold"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onSelectPlayer?.({
                          userId: p.userId,
                          displayName: p.displayName,
                          username: p.username,
                          avatar: p.avatar,
                          activityStatus: 'In Voice Room',
                          currentRoomTitle: room.title,
                        })
                      }
                      className="flex items-center gap-1.5 hover:underline"
                    >
                      <img src={p.avatar} alt={p.displayName} className="w-5 h-5 rounded-full" />
                      <span>{p.displayName}</span>
                    </button>
                    {amHost && p.userId !== currentUser.id && (
                      <button
                        type="button"
                        onClick={() =>
                          sendWsEvent('voice:host_control', {
                            action: 'kick_user',
                            targetUserId: p.userId,
                          })
                        }
                        className="text-rose-300 hover:text-rose-200 ml-1"
                        title="Remove user"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Room Chat + Sound Reactions */}
        <div className="lg:col-span-5 flex flex-col rounded-2xl bg-black/35 border border-white/10 overflow-hidden min-h-[280px] max-h-[420px]">
          <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between">
            <span className="text-xs font-black text-slate-200">Live Room Chat</span>
            <div className="flex items-center gap-1">
              {SOUND_EFFECTS.map((sfx) => (
                <button
                  key={sfx.id}
                  type="button"
                  onClick={() => {
                    playLocalSoundCue(sfx.freq);
                    sendWsEvent('voice:chat', {
                      kind: 'sound',
                      text: `played ${sfx.label} sound!`,
                      soundId: sfx.id,
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-amber-300 flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{sfx.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-3 space-y-2">
            {room.messages.map((m) => (
              <div
                key={m.id}
                className={`text-xs ${
                  m.kind === 'system'
                    ? 'text-teal-300/80 italic text-center text-[11px]'
                    : 'flex items-start gap-2'
                }`}
              >
                {m.kind !== 'system' && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectPlayer?.({
                        userId: m.userId,
                        displayName: m.displayName,
                        avatar: m.avatar,
                        activityStatus: 'In Voice Room',
                        currentRoomTitle: room.title,
                      })
                    }
                    className="shrink-0 mt-0.5"
                  >
                    <img
                      src={m.avatar}
                      alt={m.displayName}
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  </button>
                )}
                <div className="min-w-0">
                  {m.kind !== 'system' && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectPlayer?.({
                          userId: m.userId,
                          displayName: m.displayName,
                          avatar: m.avatar,
                          activityStatus: 'In Voice Room',
                          currentRoomTitle: room.title,
                        })
                      }
                      className="font-black text-amber-300 hover:underline mr-1.5"
                    >
                      {m.displayName}:
                    </button>
                  )}
                  <span className="text-slate-100 break-words">{m.text}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Emoji Bar + Text Input */}
          <div className="p-2.5 border-t border-white/10 space-y-2 bg-black/25">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => sendWsEvent('voice:chat', { kind: 'emoji', text: em })}
                  className="min-w-[34px] h-8 rounded-lg bg-white/10 hover:bg-white/20 text-sm"
                >
                  {em}
                </button>
              ))}
            </div>
            <form onSubmit={handleSendChat} className="flex gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Say hi in Voice Room..."
                className="flex-1 min-h-[40px] rounded-xl bg-white/10 border border-white/10 px-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-teal-400"
              />
              <button
                type="submit"
                className="min-w-[42px] min-h-[40px] rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 flex items-center justify-center"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Bottom Audio Controls Bar */}
      <div className="px-4 py-3 bg-black/45 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSpeakerEnabled((v) => !v)}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-black flex items-center gap-1.5 ${
              speakerEnabled
                ? 'bg-white/15 text-white'
                : 'bg-rose-500/25 text-rose-200 border border-rose-400/30'
            }`}
          >
            {speakerEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{speakerEnabled ? 'Speaker On' : 'Speaker Off'}</span>
          </button>

          {amOnSeat ? (
            <>
              <button
                type="button"
                onClick={() => setMicMuted((m) => !m)}
                className={`min-h-[44px] px-4 rounded-xl text-xs font-black flex items-center gap-1.5 ${
                  micMuted
                    ? 'bg-rose-600 text-white'
                    : 'bg-teal-500 text-slate-950'
                }`}
              >
                {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{micMuted ? 'Muted' : 'Mic Live'}</span>
              </button>
              <button
                type="button"
                onClick={() => sendWsEvent('voice:leave_seat', {})}
                className="min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200"
              >
                Step Down
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => sendWsEvent('voice:request_speak', {})}
              disabled={Boolean(myParticipant?.requestedSeat)}
              className={`min-h-[44px] px-4 rounded-xl text-xs font-black flex items-center gap-1.5 ${
                myParticipant?.requestedSeat
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                  : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
              }`}
            >
              <Hand className="w-4 h-4" />
              <span>
                {myParticipant?.requestedSeat
                  ? 'Waiting for Host Approval...'
                  : amHost
                  ? 'Take Speaker Seat'
                  : 'Request to Speak'}
              </span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleLeave}
          className="min-h-[44px] px-4 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-black"
        >
          Leave Room
        </button>
      </div>

      {/* Invite Friends Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 text-white border border-white/15 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black">Invite Friends to Voice Room</h3>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {friendsList.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                No friends added yet. Add friends via MOTHERLAND Messenger or Explore tab!
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2">
                {friendsList.map((fr) => (
                  <div
                    key={fr.id}
                    className="p-2.5 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={fr.avatar} alt={fr.displayName} className="w-9 h-9 rounded-full" />
                      <div className="min-w-0">
                        <p className="text-xs font-black truncate">{fr.displayName}</p>
                        <p className="text-[10px] text-slate-400 truncate">@{fr.username}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={messengerInvitedIds[fr.id]}
                        onClick={async () => {
                          setMessengerInvitedIds((p) => ({ ...p, [fr.id]: true }));
                          try {
                            const conv = await api.createDirectConversation(fr.id);
                            if (conv?.conversation?.id) {
                              await api.sendMessage(
                                conv.conversation.id,
                                `Come join my Voice Room "${room.title}"! Room ID: ${room.roomCode}`
                              );
                            }
                          } catch {
                            setMessengerInvitedIds((p) => ({ ...p, [fr.id]: false }));
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1 ${
                          messengerInvitedIds[fr.id]
                            ? 'bg-sky-500/20 text-sky-300'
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
                          void api.inviteToVoiceRoom({
                            targetUserId: fr.id,
                            roomId: room.roomId,
                            roomCode: room.roomCode,
                            roomTitle: room.title,
                          });
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black ${
                          invitedIds[fr.id]
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-teal-500 text-slate-950'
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
