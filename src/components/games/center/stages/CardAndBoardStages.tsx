import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft as ArrowL,
  ArrowRight,
  ArrowUp,
  Award,
  Coffee,
  Eye,
  EyeOff,
  HelpCircle,
  Mic,
  MicOff,
  Music,
  Rocket,
  Send,
  Shield,
  Sparkles,
  Star,
  TreePine,
  Volume2,
  VolumeX,
  Vote,
} from 'lucide-react';
import type { GameRoomFullState } from '../../../../types/gameCenter';

interface StageProps {
  room: GameRoomFullState;
  currentUserId: string;
  onAction: (actionType: string, data: Record<string, any>) => void;
  onLaunch3DHorrorHospital?: () => void;
  onSendReaction?: (emoji: string) => void;
  onSelectPlayer?: (player: {
    userId: string;
    displayName: string;
    username?: string;
    avatar?: string;
  }) => void;
}

// ==========================================
// 1. WHO'S THE SPY STAGE (MODE A + MODE B WORDLESS SPY)
// ==========================================
export const WhosTheSpyStage: React.FC<StageProps> = ({
  room,
  currentUserId,
  onAction,
  onSelectPlayer,
}) => {
  const [peekWord, setPeekWord] = useState(true);
  const [clue, setClue] = useState('');
  const [finalGuessInput, setFinalGuessInput] = useState('');
  const pub = room.publicGameState || {};
  const priv = room.privateGameState || {};
  const aliveIds: string[] = pub.aliveIds || [];
  const amAlive = aliveIds.includes(currentUserId);
  const clues: Array<{ round: number; userId: string; displayName: string; clue: string }> =
    pub.clues || [];
  const votedIds: string[] = pub.votedUserIds || [];
  const isWordlessSpy = Boolean(priv.isWordlessSpy);
  const isMyClueTurn = !pub.currentTurnUserId || pub.currentTurnUserId === currentUserId;
  const currentTurnPlayer = room.players.find((p) => p.userId === pub.currentTurnUserId);
  const isCaughtSpy = room.phase === 'spy_last_guess' && pub.caughtSpyId === currentUserId;
  const candidateWords: string[] = Array.isArray(priv.candidateWords) ? priv.candidateWords : [];

  return (
    <div className="space-y-4">
      {/* Secret Role & Word Card */}
      <div
        className={`p-4 rounded-2xl text-white shadow-lg flex items-center justify-between gap-3 ${
          isWordlessSpy
            ? 'bg-gradient-to-br from-purple-700 via-fuchsia-700 to-rose-700'
            : 'bg-gradient-to-br from-rose-600 to-amber-600'
        }`}
      >
        <div className="space-y-1">
          <p className="text-[11px] font-black uppercase tracking-wider text-rose-100">
            {pub.mode === 'wordless_spy' ? 'Mode B: Wordless Spy' : "Mode A: Who's The Spy"} · Category:{' '}
            {priv.category || pub.category || 'Secret'} · Round {room.round}
          </p>
          {isWordlessSpy ? (
            <p className="text-xl font-black tracking-wide flex items-center gap-2">
              <HelpCircle className="w-5 h-5" />
              <span>{peekWord ? 'NO WORD ASSIGNED (WORDLESS SPY)' : '•••••• (Hidden)'}</span>
            </p>
          ) : (
            <p className="text-xl font-black tracking-wide">
              {peekWord ? priv.word || 'Secret Assigned' : '•••••• (Hidden)'}
            </p>
          )}
          <p className="text-xs text-rose-50">{priv.instruction}</p>
        </div>
        <button
          type="button"
          onClick={() => setPeekWord((v) => !v)}
          className="min-w-[44px] min-h-[44px] rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center shrink-0"
          aria-label="Toggle secret word visibility"
        >
          {peekWord ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
        </button>
      </div>

      {pub.lastVoteSummary && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-black text-amber-900">
          {pub.lastVoteSummary}
        </div>
      )}

      {/* Caught Spy Final Word Guess / Candidate Word Selection Phase */}
      {room.phase === 'spy_last_guess' && (
        <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-950 text-white border border-amber-400/50 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-black text-amber-300">
              {isCaughtSpy
                ? 'You Were Caught! Final Chance to Guess the Secret Word!'
                : `${pub.caughtSpyName || 'The Spy'} Was Caught — Final Word Guess Active!`}
            </p>
            <span className="px-2.5 py-0.5 rounded-lg bg-amber-400 text-slate-950 text-[10px] font-black uppercase">
              {pub.spyGuessMode === 'candidates' ? 'Candidate Select' : 'Final Guess'}
            </span>
          </div>

          {isCaughtSpy ? (
            pub.spyGuessMode === 'candidates' && candidateWords.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-300">
                  Select the exact secret word Villagers shared — a correct pick wins the match for you!
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {candidateWords.map((wordOpt) => (
                    <button
                      key={wordOpt}
                      type="button"
                      onClick={() => onAction('spy_final_guess', { guess: wordOpt })}
                      className="min-h-[44px] px-3 py-2 rounded-xl bg-white/10 hover:bg-amber-400 hover:text-slate-950 border border-white/20 text-xs font-black transition-all"
                    >
                      {wordOpt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!finalGuessInput.trim()) return;
                  onAction('spy_final_guess', { guess: finalGuessInput.trim() });
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={finalGuessInput}
                  onChange={(e) => setFinalGuessInput(e.target.value)}
                  placeholder={`Type the Villagers' ${priv.category || ''} word...`}
                  className="flex-1 min-h-[44px] rounded-xl bg-white/15 border border-white/20 px-3 text-xs font-bold text-white placeholder-slate-300"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black"
                >
                  Submit Guess
                </button>
              </form>
            )
          ) : (
            <p className="text-xs text-slate-300">
              Waiting for {pub.caughtSpyName || 'the Spy'} to submit their final secret-word guess...
            </p>
          )}
        </div>
      )}

      {/* Turn-Based Clue Submission Area */}
      {room.phase === 'clue' && (
        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-black text-slate-800">
              {currentTurnPlayer
                ? isMyClueTurn
                  ? 'Your Turn to Submit a Clue!'
                  : `Current Clue Turn: ${currentTurnPlayer.displayName}`
                : 'Submitting clues...'}
            </span>
            <span className="text-[11px] font-bold text-slate-500">
              Do not say the secret word!
            </span>
          </div>

          {amAlive && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!clue.trim()) return;
                onAction('submit_clue', { clue: clue.trim() });
                setClue('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                disabled={!isMyClueTurn}
                value={clue}
                onChange={(e) => setClue(e.target.value)}
                placeholder={
                  isMyClueTurn
                    ? isWordlessSpy
                      ? 'Blend in! Give a smart vague clue...'
                      : 'Describe your secret word in 1 short clue...'
                    : `Wait for ${currentTurnPlayer?.displayName || 'next player'}...`
                }
                className="flex-1 min-h-[44px] rounded-xl bg-white border border-slate-200 px-3 text-xs font-bold text-slate-900 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={!isMyClueTurn}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-1 disabled:opacity-50"
              >
                <Send className="w-4 h-4" /> Clue
              </button>
            </form>
          )}
        </div>
      )}

      {/* Clues Feed (Clickable Speakers) */}
      <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-2">
        <p className="text-xs font-black text-slate-700">Submitted Clues</p>
        {clues.length === 0 ? (
          <p className="text-xs text-slate-400">Waiting for first player&apos;s clue...</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {clues.map((c, idx) => {
              const speaker = room.players.find((p) => p.userId === c.userId);
              return (
                <button
                  key={`${c.userId}_${idx}`}
                  type="button"
                  onClick={() =>
                    onSelectPlayer?.({
                      userId: c.userId,
                      displayName: c.displayName,
                      username: speaker?.username,
                      avatar: speaker?.avatar,
                    })
                  }
                  className="p-2.5 rounded-xl bg-white hover:border-rose-300 border border-slate-200 text-xs text-left flex items-center gap-2 transition-all"
                >
                  {speaker?.avatar && (
                    <img
                      src={speaker.avatar}
                      alt={c.displayName}
                      className="w-7 h-7 rounded-full object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <span className="font-black text-rose-600 mr-1.5">
                      R{c.round} · {c.displayName}:
                    </span>
                    <span className="font-semibold text-slate-800 break-words">{c.clue}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Suspect Voting Grid */}
      {room.phase === 'voting' && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-black text-rose-900 flex items-center gap-1.5">
              <Vote className="w-4 h-4" /> Vote to Eliminate Suspect ({votedIds.length}/{aliveIds.length})
            </p>
            {amAlive && !votedIds.includes(currentUserId) && (
              <button
                type="button"
                onClick={() => onAction('vote', { targetUserId: 'skip' })}
                className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-[11px] font-black text-slate-700"
              >
                Skip Vote
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {room.players
              .filter((p) => aliveIds.includes(p.userId))
              .map((p) => (
                <div
                  key={p.userId}
                  className="p-2 rounded-xl bg-white border border-rose-200 flex items-center justify-between gap-1.5"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onSelectPlayer?.({
                        userId: p.userId,
                        displayName: p.displayName,
                        username: p.username,
                        avatar: p.avatar,
                      })
                    }
                    className="flex items-center gap-2 min-w-0 text-left hover:underline"
                  >
                    <img src={p.avatar} alt={p.displayName} className="w-8 h-8 rounded-full shrink-0" />
                    <span className="text-xs font-black text-slate-900 truncate">{p.displayName}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!amAlive || votedIds.includes(currentUserId)}
                    onClick={() => onAction('vote', { targetUserId: p.userId })}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black disabled:opacity-45 shrink-0"
                  >
                    Vote
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 2. TRICKSTER'S CAFE STAGE
// ==========================================
export const TrickstersCafeStage: React.FC<StageProps> = ({ room, currentUserId, onAction }) => {
  const [targetId, setTargetId] = useState<string>(
    () => room.players.find((p) => p.userId !== currentUserId)?.userId || ''
  );
  const pub = room.publicGameState || {};
  const priv = room.privateGameState || {};
  const hand: Array<{ id: string; name: string; desc: string; kind: string; value: number }> =
    priv.hand || [];
  const submitted = (pub.submittedUserIds || []).includes(currentUserId);

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-600 to-orange-500 text-white flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Coffee className="w-5 h-5" />
          <div>
            <p className="text-xs font-black">
              Round {room.round}/{pub.maxRounds || 4}
            </p>
            <p className="text-[11px] text-amber-100">
              {submitted ? 'Waiting for other baristas...' : 'Play 1 secret Cafe Card!'}
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-lg bg-black/25 text-xs font-black">
          Submitted: {(pub.submittedUserIds || []).length}/{room.players.length}
        </span>
      </div>

      {/* Opponent Target Selector for Traps/Steals */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-black text-slate-600">Target Rival:</span>
        {room.players
          .filter((p) => p.userId !== currentUserId)
          .map((p) => (
            <button
              key={p.userId}
              type="button"
              onClick={() => setTargetId(p.userId)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-bold border ${
                targetId === p.userId
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              {p.displayName} ({p.score}★)
            </button>
          ))}
      </div>

      {/* Private Hand */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {hand.map((card, idx) => (
          <button
            key={`${card.id}_${idx}`}
            type="button"
            disabled={submitted}
            onClick={() => onAction('play_cafe_card', { cardIndex: idx, targetUserId: targetId })}
            className={`p-3 rounded-2xl border-2 text-left transition-all ${
              submitted
                ? 'bg-slate-100 border-slate-200 opacity-60'
                : 'bg-amber-50 hover:bg-amber-100 border-amber-300 shadow-sm active:scale-95'
            }`}
          >
            <p className="text-xs font-black text-amber-900">{card.name}</p>
            <p className="text-[11px] text-slate-600 mt-1">{card.desc}</p>
          </button>
        ))}
      </div>

      {Array.isArray(pub.roundLog) && pub.roundLog.length > 0 && (
        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
          <p className="text-xs font-black text-slate-700">Last Round Events</p>
          {pub.roundLog.map((line: string, i: number) => (
            <p key={i} className="text-xs text-slate-600">
              • {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

// ==========================================
// 3. SPACE WEREWOLF STAGE
// ==========================================
export const SpaceWerewolfStage: React.FC<StageProps> = ({
  room,
  currentUserId,
  onAction,
  onSelectPlayer,
}) => {
  const pub = room.publicGameState || {};
  const priv = room.privateGameState || {};
  const role: string = priv.role || 'crewmate';
  const aliveIds: string[] = pub.aliveIds || [];
  const amAlive = aliveIds.includes(currentUserId);
  const canNightAct =
    room.phase === 'night_action' &&
    amAlive &&
    ['werewolf', 'medic', 'scanner'].includes(role) &&
    !(pub.nightDoneIds || []).includes(currentUserId);

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-900 via-violet-900 to-slate-900 text-white space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-black uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <Rocket className="w-4 h-4" /> Role: {role.toUpperCase()}
          </span>
          <span className="px-2.5 py-0.5 rounded-lg bg-white/10 text-xs font-bold">
            Phase: {room.phase === 'night_action' ? 'Night Sabotage' : 'Airlock Vote'}
          </span>
        </div>
        <p className="text-xs text-indigo-100">{pub.eventBanner}</p>
        {priv.scanResult && (
          <p className="text-xs font-black text-amber-300 bg-black/30 px-3 py-1.5 rounded-xl">
            Scanner Result: {priv.scanResult}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {room.players.map((p) => {
          const alive = aliveIds.includes(p.userId);
          return (
            <div
              key={p.userId}
              className={`p-3 rounded-2xl border flex flex-col justify-between gap-2 ${
                alive ? 'bg-white border-slate-200' : 'bg-slate-100 border-slate-200 opacity-55'
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  onSelectPlayer?.({
                    userId: p.userId,
                    displayName: p.displayName,
                    username: p.username,
                    avatar: p.avatar,
                  })
                }
                className="flex items-center gap-2 text-left hover:underline"
              >
                <img src={p.avatar} alt={p.displayName} className="w-9 h-9 rounded-full shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-black text-slate-900 truncate">{p.displayName}</p>
                  <p className="text-[10px] font-bold text-slate-500">
                    {alive ? 'Alive' : 'Ejected'}
                  </p>
                </div>
              </button>

              {canNightAct && alive && (p.userId !== currentUserId || role === 'medic') && (
                <button
                  type="button"
                  onClick={() => onAction('night_target', { targetUserId: p.userId })}
                  className="min-h-[38px] rounded-xl bg-indigo-600 text-white text-[11px] font-black"
                >
                  {role === 'werewolf' ? 'Target' : role === 'medic' ? 'Shield' : 'Scan'}
                </button>
              )}

              {room.phase === 'voting' &&
                amAlive &&
                alive &&
                !(pub.votedUserIds || []).includes(currentUserId) && (
                  <button
                    type="button"
                    onClick={() => onAction('vote_eject', { targetUserId: p.userId })}
                    className="min-h-[38px] rounded-xl bg-rose-600 text-white text-[11px] font-black"
                  >
                    Vote Eject
                  </button>
                )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 4. MIC GRAB STAGE (BANGLA / ENGLISH / QUICK PLAY + WEBAUDIO BACKING + MIC METER)
// ==========================================
const MIC_REACTION_EMOJIS = ['👏', '🎤', '🔥', '❤️', '🌟'];

export const MicGrabStage: React.FC<StageProps> = ({
  room,
  currentUserId,
  onAction,
  onSendReaction,
  onSelectPlayer,
}) => {
  const pub = room.publicGameState || {};
  const song = pub.song || {
    title: 'Spotlight Stage',
    category: 'quick_play',
    lyric: 'Grab the mic and sing!',
    bpm: 110,
    melodyNotes: [261.63, 329.63, 392.0, 440.0],
  };
  const activeSinger = room.players.find((p) => p.userId === pub.activeSingerId);
  const amSinging = pub.activeSingerId === currentUserId;
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [micReady, setMicReady] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const stepIdxRef = useRef(0);

  // WebAudio synthesized melodic backing track synced to song BPM when someone is singing & speaker is enabled
  useEffect(() => {
    if (!speakerEnabled || room.phase !== 'singing') {
      return;
    }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    let timer: number | undefined;
    try {
      const ctx: AudioContext = audioCtxRef.current || new Ctx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const notes: number[] =
        Array.isArray(song.melodyNotes) && song.melodyNotes.length > 0
          ? song.melodyNotes
          : [261.63, 329.63, 392.0, 440.0];
      const beatMs = Math.max(250, Math.round(60000 / (Number(song.bpm) || 100)));

      const playBeat = () => {
        if (!ctx || ctx.state === 'closed') return;
        const noteHz = notes[stepIdxRef.current % notes.length];
        stepIdxRef.current += 1;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = noteHz;
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + beatMs / 1050);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + beatMs / 1000);
      };
      playBeat();
      timer = window.setInterval(playBeat, beatMs);
    } catch {
      // Ignore AudioContext restriction if autoplay blocked before user click
    }
    return () => {
      if (timer) window.clearInterval(timer);
    };
  }, [speakerEnabled, room.phase, song.title, song.bpm, song.melodyNotes]);

  // Real microphone capture + AnalyserNode live volume indicator
  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId = 0;
    let analyserCtx: AudioContext | null = null;

    if (amSinging && micEnabled && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((s) => {
          stream = s;
          setMicReady(true);
          try {
            const Ctx = window.AudioContext || (window as any).webkitAudioContext;
            if (Ctx) {
              analyserCtx = new Ctx();
              const src = analyserCtx.createMediaStreamSource(s);
              const analyser = analyserCtx.createAnalyser();
              analyser.fftSize = 256;
              src.connect(analyser);
              const dataArr = new Uint8Array(analyser.frequencyBinCount);
              const tick = () => {
                analyser.getByteFrequencyData(dataArr);
                let sum = 0;
                for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
                const avg = Math.min(100, Math.round((sum / dataArr.length) * 1.4));
                setMicLevel(avg);
                rafId = window.requestAnimationFrame(tick);
              };
              rafId = window.requestAnimationFrame(tick);
            }
          } catch {
            // Meter optional
          }
        })
        .catch(() => {
          setMicReady(false);
          setMicLevel(0);
        });
    } else {
      setMicReady(false);
      setMicLevel(0);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
      if (analyserCtx && analyserCtx.state !== 'closed') {
        void analyserCtx.close().catch(() => {});
      }
    };
  }, [amSinging, micEnabled]);

  const catLabel =
    pub.songCategory === 'bangla' || song.category === 'bangla'
      ? 'Bangla Songs'
      : pub.songCategory === 'english' || song.category === 'english'
      ? 'English Songs'
      : 'Quick Play Mix';

  return (
    <div className="space-y-4">
      <div className="p-5 rounded-3xl bg-gradient-to-br from-fuchsia-700 via-purple-700 to-indigo-900 text-white text-center space-y-3 shadow-xl">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="px-3 py-1 rounded-full bg-white/15 text-[11px] font-black uppercase flex items-center gap-1">
            <Music className="w-3.5 h-3.5" />
            {catLabel}
          </span>
          <span className="px-3 py-1 rounded-full bg-black/25 text-[11px] font-black uppercase">
            Round {room.round}/{pub.maxRounds || 3} · {song.bpm} BPM
          </span>
        </div>

        <h3 className="text-xl font-black">{song.title}</h3>
        <p className="text-sm font-bold text-fuchsia-100 italic bg-black/20 rounded-2xl px-4 py-2.5">
          &ldquo;{song.lyric}&rdquo;
        </p>

        {/* Speaker & Mic Controls */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setSpeakerEnabled((v) => !v)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-black flex items-center gap-1.5 ${
              speakerEnabled ? 'bg-white/20 text-white' : 'bg-rose-500/40 text-rose-100'
            }`}
          >
            {speakerEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{speakerEnabled ? 'Speaker On (Backing Music)' : 'Speaker Muted'}</span>
          </button>

          {amSinging && (
            <button
              type="button"
              onClick={() => setMicEnabled((v) => !v)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-black flex items-center gap-1.5 ${
                micEnabled && micReady
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-rose-500/80 text-white'
              }`}
            >
              {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              <span>{micEnabled ? (micReady ? 'Mic Live' : 'Requesting Mic...') : 'Mic Muted'}</span>
            </button>
          )}
        </div>

        {pub.activeSingerId ? (
          <div className="pt-2 space-y-3">
            {activeSinger && (
              <button
                type="button"
                onClick={() =>
                  onSelectPlayer?.({
                    userId: activeSinger.userId,
                    displayName: activeSinger.displayName,
                    username: activeSinger.username,
                    avatar: activeSinger.avatar,
                  })
                }
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-black text-amber-300"
              >
                <img
                  src={activeSinger.avatar}
                  alt={activeSinger.displayName}
                  className="w-6 h-6 rounded-full object-cover"
                />
                <span>On Stage: {activeSinger.displayName}</span>
              </button>
            )}

            {amSinging && (
              <div className="max-w-xs mx-auto space-y-1">
                <div className="h-2 rounded-full bg-black/30 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-100"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
                <p className="text-[10px] font-bold text-fuchsia-100">
                  {micReady ? 'Microphone audio active' : 'Microphone permission off / unavailable'}
                </p>
              </div>
            )}

            {amSinging ? (
              <button
                type="button"
                onClick={() => onAction('finish_singing', { micActive: micReady })}
                className="min-h-[44px] px-6 rounded-2xl bg-white text-fuchsia-700 text-xs font-black"
              >
                Finish Turn
              </button>
            ) : (
              <div className="flex items-center justify-center gap-1.5">
                {[1, 2, 3, 4, 5].map((st) => {
                  const myRate = pub.ratings?.[currentUserId];
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onAction('rate_singer', { stars: st })}
                      className={`min-w-[42px] min-h-[42px] rounded-xl text-xs font-black flex items-center justify-center gap-0.5 transition-all ${
                        myRate === st
                          ? 'bg-amber-400 text-slate-950 scale-105'
                          : 'bg-white/15 hover:bg-amber-400 hover:text-slate-950'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5 fill-current" />
                      <span>{st}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onAction('grab_mic', {})}
            className="min-h-[52px] px-8 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-black shadow-lg active:scale-95 transition-transform"
          >
            GRAB MIC NOW!
          </button>
        )}

        {/* Emoji Reactions */}
        {onSendReaction && (
          <div className="flex items-center justify-center gap-1.5 pt-1">
            {MIC_REACTION_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onSendReaction(em)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/25 text-base"
              >
                {em}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Stage Performers Scoreboard */}
      <div className="flex flex-wrap gap-2">
        {room.players.map((p) => (
          <button
            key={p.userId}
            type="button"
            onClick={() =>
              onSelectPlayer?.({
                userId: p.userId,
                displayName: p.displayName,
                username: p.username,
                avatar: p.avatar,
              })
            }
            className="px-3 py-2 rounded-2xl bg-white border border-slate-200 hover:border-fuchsia-300 flex items-center gap-2 text-left"
          >
            <img src={p.avatar} alt={p.displayName} className="w-7 h-7 rounded-full object-cover" />
            <div>
              <p className="text-xs font-black text-slate-900">{p.displayName}</p>
              <p className="text-[10px] font-bold text-fuchsia-600">{p.score} pts</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 5. HIDE AND SEEK (2D STEALTH GRID + 3D LINK)
// ==========================================
export const HideAndSeekStage: React.FC<StageProps> = ({
  room,
  currentUserId,
  onAction,
  onLaunch3DHorrorHospital,
}) => {
  const pub = room.publicGameState || {};
  const gridW = pub.gridW || 12;
  const gridH = pub.gridH || 10;
  const positions: Record<string, { x: number; y: number; hidden: boolean; caught: boolean }> =
    pub.positions || {};
  const obstacles: Array<{ x: number; y: number; kind: string }> = pub.obstacles || [];
  const isSeeker = pub.seekerId === currentUserId;
  const myPos = positions[currentUserId];

  return (
    <div className="space-y-3">
      <div className="p-3 rounded-2xl bg-emerald-950 text-white flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-black text-emerald-300">
            Role: {isSeeker ? 'SEEKER (Hunt & Tag!)' : 'HIDER (Camouflage & Survive!)'}
          </p>
          <p className="text-[11px] text-slate-300">
            Phase: {room.phase === 'hiding' ? 'Hiders Moving (Seeker Locked)' : 'Seeking Active!'}
          </p>
        </div>
        {onLaunch3DHorrorHospital && (
          <button
            type="button"
            onClick={onLaunch3DHorrorHospital}
            className="min-h-[38px] px-3 rounded-xl bg-rose-600 text-white text-[11px] font-black"
          >
            Open 3D Horror Hospital Prop Hunt
          </button>
        )}
      </div>

      {/* Interactive 12x10 Arena Grid */}
      <div
        className="w-full max-w-[480px] mx-auto grid gap-1 p-2 rounded-2xl bg-emerald-950 border-2 border-emerald-700"
        style={{ gridTemplateColumns: `repeat(${gridW}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: gridW * gridH }, (_, idx) => {
          const x = idx % gridW;
          const y = Math.floor(idx / gridW);
          const obs = obstacles.find((o) => o.x === x && o.y === y);
          const playerHere = room.players.find((p) => {
            const pos = positions[p.userId];
            if (!pos || pos.caught) return false;
            if (pos.x !== x || pos.y !== y) return false;
            if (isSeeker && pos.hidden && p.userId !== currentUserId) return false;
            return true;
          });
          const isMeHere = myPos && !myPos.caught && myPos.x === x && myPos.y === y;
          return (
            <div
              key={idx}
              className={`aspect-square rounded-md flex items-center justify-center text-[10px] font-black ${
                isMeHere
                  ? 'bg-amber-400 text-slate-950 ring-2 ring-white'
                  : playerHere
                  ? playerHere.userId === pub.seekerId
                    ? 'bg-rose-500 text-white'
                    : 'bg-sky-400 text-slate-950'
                  : obs
                  ? 'bg-emerald-800 text-emerald-300'
                  : 'bg-emerald-900/60'
              }`}
            >
              {obs ? <TreePine className="w-3 h-3" /> : playerHere ? playerHere.displayName[0] : ''}
            </div>
          );
        })}
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => onAction('move_step', { dx: -1, dy: 0 })}
          className="min-w-[46px] min-h-[46px] rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-center"
        >
          <ArrowL className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => onAction('move_step', { dx: 0, dy: -1 })}
          className="min-w-[46px] min-h-[46px] rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-center"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => onAction('move_step', { dx: 0, dy: 1 })}
          className="min-w-[46px] min-h-[46px] rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-center"
        >
          <ArrowDown className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => onAction('move_step', { dx: 1, dy: 0 })}
          className="min-w-[46px] min-h-[46px] rounded-xl bg-slate-100 border border-slate-300 flex items-center justify-center"
        >
          <ArrowRight className="w-5 h-5" />
        </button>

        {isSeeker ? (
          <button
            type="button"
            onClick={() => onAction('seeker_tag', {})}
            className="min-h-[46px] px-5 rounded-xl bg-rose-600 text-white text-xs font-black"
          >
            Tag Nearby!
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onAction('toggle_camouflage', {})}
            className="min-h-[46px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-black"
          >
            {myPos?.hidden ? 'Reveal Self' : 'Camouflage'}
          </button>
        )}
      </div>
    </div>
  );
};

// ==========================================
// 6. OH MY CARD STAGE
// ==========================================
const CARD_COLOR_CLASSES: Record<string, string> = {
  red: 'bg-rose-600 text-white border-rose-300',
  teal: 'bg-teal-600 text-white border-teal-300',
  gold: 'bg-amber-500 text-slate-950 border-amber-200',
  violet: 'bg-violet-600 text-white border-violet-300',
  wild: 'bg-slate-900 text-white border-amber-400',
};

export const OhMyCardStage: React.FC<StageProps> = ({ room, currentUserId, onAction }) => {
  const pub = room.publicGameState || {};
  const priv = room.privateGameState || {};
  const hand: Array<{ id: string; color: string; value: string }> = priv.hand || [];
  const topCard = pub.topCard || { color: 'red', value: '1' };
  const activeColor = pub.activeColor || topCard.color;
  const isMyTurn = pub.currentTurnUserId === currentUserId;
  const [wildPendingCardId, setWildPendingCardId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-3xl bg-gradient-to-br from-sky-900 to-indigo-950 text-white flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="space-y-1 text-center sm:text-left">
          <p className="text-xs font-black text-sky-300">
            {isMyTurn ? 'YOUR TURN!' : 'Waiting for turn...'}
          </p>
          <p className="text-sm font-bold">{pub.lastActionText}</p>
          <div className="flex flex-wrap gap-1.5 pt-1 justify-center sm:justify-start">
            {room.players.map((p) => (
              <span
                key={p.userId}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${
                  p.userId === pub.currentTurnUserId
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white/10 text-slate-200'
                }`}
              >
                {p.displayName}: {pub.handCounts?.[p.userId] ?? '?'} cards
              </span>
            ))}
          </div>
        </div>

        {/* Center Discard & Draw */}
        <div className="flex items-center gap-3">
          <div
            className={`w-20 h-28 rounded-2xl border-4 flex flex-col items-center justify-center shadow-xl ${
              CARD_COLOR_CLASSES[activeColor] || CARD_COLOR_CLASSES.red
            }`}
          >
            <span className="text-[10px] font-black uppercase">{activeColor}</span>
            <span className="text-2xl font-black uppercase">{topCard.value}</span>
          </div>

          <button
            type="button"
            disabled={!isMyTurn}
            onClick={() => onAction('draw_card', {})}
            className="w-20 h-28 rounded-2xl bg-white/15 hover:bg-white/25 border-2 border-dashed border-white/40 flex flex-col items-center justify-center text-xs font-black disabled:opacity-50"
          >
            <span>DRAW</span>
            <span className="text-[10px] text-sky-200">+1 Card</span>
          </button>
        </div>
      </div>

      {wildPendingCardId && (
        <div className="p-3 rounded-2xl bg-slate-900 text-white flex items-center justify-between gap-2">
          <span className="text-xs font-black">Pick Wild Color:</span>
          <div className="flex gap-2">
            {(['red', 'teal', 'gold', 'violet'] as const).map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => {
                  onAction('play_card', { cardId: wildPendingCardId, chosenColor: col });
                  setWildPendingCardId(null);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-black capitalize ${CARD_COLOR_CLASSES[col]}`}
              >
                {col}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Player Hand */}
      <div className="flex flex-wrap gap-2 justify-center">
        {hand.map((c) => {
          const playable =
            isMyTurn && (c.color === 'wild' || c.color === activeColor || c.value === topCard.value);
          return (
            <button
              key={c.id}
              type="button"
              disabled={!playable}
              onClick={() => {
                if (c.color === 'wild') setWildPendingCardId(c.id);
                else onAction('play_card', { cardId: c.id });
              }}
              className={`w-16 h-24 rounded-2xl border-2 flex flex-col items-center justify-center shadow transition-transform ${
                CARD_COLOR_CLASSES[c.color] || CARD_COLOR_CLASSES.wild
              } ${playable ? 'hover:-translate-y-1.5 cursor-pointer' : 'opacity-45 cursor-not-allowed'}`}
            >
              <span className="text-[9px] font-black uppercase">{c.color}</span>
              <span className="text-lg font-black uppercase">{c.value}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 7. JACKAROO STAGE
// ==========================================
const SEAT_COLORS = ['#EF4444', '#0EA5E9', '#10B981', '#F59E0B'];

export const JackarooStage: React.FC<StageProps> = ({ room, currentUserId, onAction }) => {
  const pub = room.publicGameState || {};
  const priv = room.privateGameState || {};
  const hand: Array<{ id: string; rank: string; suit: string }> = priv.hand || [];
  const marblesMap: Record<string, Array<{ id: number; pos: number }>> = pub.marbles || {};
  const isMyTurn = pub.currentTurnUserId === currentUserId;
  const [selectedCardId, setSelectedCardId] = useState<string>('');

  useEffect(() => {
    if (hand.length > 0 && !hand.some((c) => c.id === selectedCardId)) {
      setSelectedCardId(hand[0].id);
    }
  }, [hand, selectedCardId]);

  const myMarbles = marblesMap[currentUserId] || [];

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-2xl bg-amber-950 text-amber-50 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-black text-amber-300">
            {isMyTurn ? 'YOUR TURN — Select a Card & Click a Marble!' : 'Opponent Thinking...'}
          </p>
          <p className="text-[11px]">{pub.lastMoveText}</p>
        </div>
        {isMyTurn && selectedCardId && (
          <button
            type="button"
            onClick={() => onAction('discard_pass', { cardId: selectedCardId })}
            className="min-h-[38px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-black"
          >
            Discard & Pass
          </button>
        )}
      </div>

      {/* Circular 48-Space SVG Track Board */}
      <div className="w-full max-w-[360px] mx-auto bg-amber-100 rounded-3xl p-3 border-4 border-amber-800 shadow-lg">
        <svg viewBox="0 0 320 320" className="w-full h-auto">
          <circle cx="160" cy="160" r="126" fill="none" stroke="#92400E" strokeWidth="14" opacity="0.2" />
          {Array.from({ length: 48 }, (_, i) => {
            const ang = (i / 48) * Math.PI * 2 - Math.PI / 2;
            const cx = 160 + Math.cos(ang) * 126;
            const cy = 160 + Math.sin(ang) * 126;
            const occupantIdx = room.players.findIndex((p) =>
              (marblesMap[p.userId] || []).some((m) => m.pos === i)
            );
            return (
              <circle
                key={i}
                cx={cx}
                cy={cy}
                r={occupantIdx >= 0 ? 7.5 : 4.5}
                fill={occupantIdx >= 0 ? SEAT_COLORS[occupantIdx % 4] : '#FDE68A'}
                stroke="#78350F"
                strokeWidth="1.2"
              />
            );
          })}
          {/* Center Team Status */}
          <text x="160" y="155" textAnchor="middle" fill="#78350F" fontSize="13" fontWeight="900">
            JACKAROO
          </text>
          <text x="160" y="173" textAnchor="middle" fill="#92400E" fontSize="10" fontWeight="700">
            {room.players.length} Players
          </text>
        </svg>
      </div>

      {/* My Marbles Selector */}
      <div className="grid grid-cols-4 gap-2 max-w-[440px] mx-auto">
        {myMarbles.map((m) => (
          <button
            key={m.id}
            type="button"
            disabled={!isMyTurn || !selectedCardId}
            onClick={() =>
              onAction('play_jackaroo_move', { cardId: selectedCardId, marbleId: m.id })
            }
            className="min-h-[48px] p-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-center disabled:opacity-50"
          >
            <p className="text-xs font-black text-amber-950">Marble #{m.id + 1}</p>
            <p className="text-[10px] font-bold text-amber-700">
              {m.pos === -1 ? 'In Base' : m.pos >= 100 ? 'Safe Home!' : `Tile ${m.pos + 1}`}
            </p>
          </button>
        ))}
      </div>

      {/* Private Hand Cards */}
      <div className="flex flex-wrap justify-center gap-2">
        {hand.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setSelectedCardId(c.id)}
            className={`w-14 h-20 rounded-xl border-2 flex flex-col items-center justify-center font-black transition-all ${
              selectedCardId === c.id
                ? 'bg-amber-600 text-white border-slate-900 -translate-y-1 shadow-md'
                : 'bg-white text-slate-900 border-slate-300'
            }`}
          >
            <span className="text-base">{c.rank}</span>
            <span className="text-sm">{c.suit}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// SOLO PRACTICE HELPER (FOR GAMES SUPPORTING SOLO PRACTICE)
// ==========================================
export const SoloPracticeBanner: React.FC<{
  gameId: string;
  onSaveScore: (score: number) => void;
}> = ({ gameId, onSaveScore }) => {
  const [practiceScore, setPracticeScore] = useState(0);
  const [stepMsg, setStepMsg] = useState('Solo Practice Mode — Real Friends Multiplayer is available in Rooms!');
  return (
    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-black text-slate-700 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-amber-500" /> Solo Practice ({gameId.replace(/_/g, ' ')})
        </span>
        <span className="text-sm font-black text-emerald-600">{practiceScore} pts</span>
      </div>
      <p className="text-xs text-slate-600">{stepMsg}</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            const next = practiceScore + 20;
            setPracticeScore(next);
            setStepMsg(`Practice round completed! Score: ${next} pts`);
          }}
          className="min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-black flex items-center gap-1.5"
        >
          <Shield className="w-4 h-4" /> Play Practice Turn (+20 pts)
        </button>
        <button
          type="button"
          onClick={() => onSaveScore(practiceScore)}
          className="min-h-[42px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center gap-1.5"
        >
          <Award className="w-4 h-4" /> Finish & Record
        </button>
      </div>
    </div>
  );
};
