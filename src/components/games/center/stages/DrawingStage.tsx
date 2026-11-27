import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eraser,
  Paintbrush,
  Redo2,
  Send,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { RealtimeEvent } from '../../../../hooks/useRealtime';
import type { GameRoomFullState } from '../../../../types/gameCenter';

interface Stroke {
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>;
}

interface DrawingStageProps {
  room?: GameRoomFullState | null;
  currentUserId: string;
  soloMode?: boolean;
  subscribeSpyEvents?: (listener: (evt: RealtimeEvent) => void) => () => void;
  onAction?: (actionType: string, data: Record<string, any>) => void;
  onSendReaction?: (emoji: string) => void;
  onSelectPlayer?: (player: {
    userId: string;
    displayName: string;
    username?: string;
    avatar?: string;
  }) => void;
  onSoloFinish?: (score: number) => void;
}

const COLORS = [
  '#0F172A',
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#10B981',
  '#0EA5E9',
  '#6366F1',
  '#A855F7',
  '#EC4899',
  '#FFFFFF',
];
const BRUSH_SIZES = [2, 5, 10, 16];
const SOLO_PROMPTS = ['Rocket Ship', 'Tropical Mango', 'Lighthouse', 'Electric Guitar', 'Mountain Sunrise'];
const QUICK_EMOJIS = ['👏', '🔥', '😂', '😍', '🎉'];

export const DrawingStage: React.FC<DrawingStageProps> = ({
  room,
  currentUserId,
  soloMode = false,
  subscribeSpyEvents,
  onAction,
  onSendReaction,
  onSelectPlayer,
  onSoloFinish,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [brushColor, setBrushColor] = useState('#0F172A');
  const [brushSize, setBrushSize] = useState(5);
  const [guessText, setGuessText] = useState('');
  const [soloIdx, setSoloIdx] = useState(0);
  const [soloScore, setSoloScore] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [localCanUndo, setLocalCanUndo] = useState(false);
  const [localCanRedo, setLocalCanRedo] = useState(false);

  const strokesRef = useRef<Stroke[]>([]);
  const redoRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);

  const isDrawer = soloMode || room?.publicGameState?.drawerId === currentUserId;
  const wordOptions: string[] | null = room?.privateGameState?.wordOptions || null;
  const secretWord: string | null = room?.privateGameState?.secretWord || null;
  const phase = room?.phase || 'drawing';
  const canDraw = soloMode || (isDrawer && phase === 'drawing');
  const guessedIds: string[] = room?.publicGameState?.guessedUserIds || [];
  const guessedDetails: Array<{ userId: string; displayName: string; points: number }> =
    room?.publicGameState?.guessedDetails || [];

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  const secsLeft = room?.phaseEndsAt ? Math.max(0, Math.ceil((room.phaseEndsAt - nowMs) / 1000)) : null;

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const drawOne = (s: Stroke) => {
      if (!s.points.length) return;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    };

    strokesRef.current.forEach(drawOne);
    if (activeStrokeRef.current) drawOne(activeStrokeRef.current);
  }, []);

  useEffect(() => {
    if (!soloMode && Array.isArray(room?.publicGameState?.strokes)) {
      strokesRef.current = [...room.publicGameState.strokes];
      setLocalCanUndo(strokesRef.current.length > 0);
      setLocalCanRedo(Boolean(room.publicGameState.canRedo));
      redrawAll();
    }
  }, [room?.publicGameState?.strokes, room?.publicGameState?.canRedo, soloMode, redrawAll]);

  useEffect(() => {
    if (!subscribeSpyEvents || soloMode) return;
    return subscribeSpyEvents((evt) => {
      if (evt.type === 'gamehub:draw_stroke' && evt.roomId === room?.roomId && evt.stroke) {
        strokesRef.current.push(evt.stroke);
        setLocalCanUndo(strokesRef.current.length > 0);
        redrawAll();
      } else if (evt.type === 'gamehub:draw_sync' && evt.roomId === room?.roomId && Array.isArray(evt.strokes)) {
        strokesRef.current = [...evt.strokes];
        setLocalCanUndo(Boolean(evt.canUndo));
        setLocalCanRedo(Boolean(evt.canRedo));
        redrawAll();
      } else if (evt.type === 'gamehub:draw_clear' && evt.roomId === room?.roomId) {
        strokesRef.current = [];
        redoRef.current = [];
        setLocalCanUndo(false);
        setLocalCanRedo(false);
        redrawAll();
      }
    });
  }, [subscribeSpyEvents, room?.roomId, soloMode, redrawAll]);

  const toPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const pt = toPt(e);
    activeStrokeRef.current = { color: brushColor, size: brushSize, points: [pt, pt] };
    redrawAll();
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current) return;
    activeStrokeRef.current.points.push(toPt(e));
    redrawAll();
  };

  const handleUp = () => {
    if (!activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    strokesRef.current.push(finished);
    redoRef.current = [];
    setLocalCanUndo(true);
    setLocalCanRedo(false);
    redrawAll();
    if (!soloMode && onAction) {
      onAction('draw_stroke', { stroke: finished });
    }
  };

  const handleUndo = () => {
    if (!canDraw || strokesRef.current.length === 0) return;
    if (soloMode) {
      const popped = strokesRef.current.pop();
      if (popped) redoRef.current.push(popped);
      setLocalCanUndo(strokesRef.current.length > 0);
      setLocalCanRedo(redoRef.current.length > 0);
      redrawAll();
    } else {
      const popped = strokesRef.current.pop();
      if (popped) redoRef.current.push(popped);
      setLocalCanUndo(strokesRef.current.length > 0);
      setLocalCanRedo(true);
      redrawAll();
      onAction?.('draw_undo', {});
    }
  };

  const handleRedo = () => {
    if (!canDraw) return;
    if (soloMode) {
      const restored = redoRef.current.pop();
      if (!restored) return;
      strokesRef.current.push(restored);
      setLocalCanUndo(strokesRef.current.length > 0);
      setLocalCanRedo(redoRef.current.length > 0);
      redrawAll();
    } else {
      onAction?.('draw_redo', {});
    }
  };

  const handleClear = () => {
    strokesRef.current = [];
    redoRef.current = [];
    setLocalCanUndo(false);
    setLocalCanRedo(false);
    redrawAll();
    if (!soloMode && onAction) {
      onAction('draw_clear', {});
    }
  };

  const alreadyGuessed = guessedIds.includes(currentUserId);

  return (
    <div className="space-y-3">
      {/* Top Word / Turn / Timer Header */}
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-500 text-white flex flex-wrap items-center justify-between gap-2 shadow">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-orange-100">
            {soloMode
              ? 'Solo Sketch Studio'
              : `Round ${room?.round || 1}/${room?.publicGameState?.maxRounds || 4} · ${
                  isDrawer
                    ? 'Your Turn to Draw!'
                    : `${room?.publicGameState?.drawerName || 'Artist'} is Drawing`
                }`}
          </p>
          <p className="text-base sm:text-lg font-black tracking-wide">
            {soloMode
              ? `Draw: ${SOLO_PROMPTS[soloIdx % SOLO_PROMPTS.length]}`
              : isDrawer
              ? secretWord || 'Pick a word below...'
              : `${room?.publicGameState?.wordHint || '_ _ _ _'} (${
                  room?.publicGameState?.wordLength || '?'
                } letters)`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!soloMode && secsLeft !== null && (
            <span className="px-3 py-1.5 rounded-xl bg-black/25 text-xs font-black flex items-center gap-1 tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              {secsLeft}s
            </span>
          )}
          {soloMode && (
            <button
              type="button"
              onClick={() => {
                const nextScore = soloScore + 25;
                setSoloScore(nextScore);
                setSoloIdx((i) => i + 1);
                handleClear();
                onSoloFinish?.(nextScore);
              }}
              className="min-h-[40px] px-4 rounded-xl bg-white text-orange-600 text-xs font-black flex items-center gap-1.5 shadow"
            >
              <Sparkles className="w-4 h-4" />
              <span>Finish Sketch (+25 pts)</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Players Scoreboard Strip */}
      {!soloMode && room && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {[...room.players]
            .sort((a, b) => b.score - a.score)
            .map((p) => {
              const isArt = p.userId === room.publicGameState?.drawerId;
              const hitDetail = guessedDetails.find((g) => g.userId === p.userId);
              return (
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
                  className={`shrink-0 px-2.5 py-1.5 rounded-2xl border flex items-center gap-2 text-left transition-all ${
                    hitDetail
                      ? 'bg-emerald-50 border-emerald-300'
                      : isArt
                      ? 'bg-orange-50 border-orange-300'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <img src={p.avatar} alt={p.displayName} className="w-7 h-7 rounded-full object-cover" />
                  <div className="leading-tight">
                    <p className="text-[11px] font-black text-slate-900 flex items-center gap-1">
                      <span>{p.displayName}</span>
                      {hitDetail && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                    </p>
                    <p className="text-[10px] font-bold text-slate-500">
                      {p.score} pts {isArt ? '· Artist' : hitDetail ? `(+${hitDetail.points})` : ''}
                    </p>
                  </div>
                </button>
              );
            })}
        </div>
      )}

      {/* Word Choice Overlay for Drawer */}
      {!soloMode && isDrawer && phase === 'choose_word' && wordOptions && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5 text-center">
          <p className="text-xs font-black text-amber-900">Choose a Secret Word to Draw:</p>
          <div className="flex flex-wrap justify-center gap-2">
            {wordOptions.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onAction?.('choose_word', { word: w })}
                className="min-h-[44px] px-5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-sm font-black shadow"
              >
                {w}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Real-Time Canvas */}
      <div className="w-full max-w-[560px] mx-auto">
        <canvas
          ref={canvasRef}
          width={640}
          height={420}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          className={`w-full aspect-[640/420] rounded-2xl border-2 border-slate-200 bg-white shadow-inner touch-none ${
            canDraw ? 'cursor-crosshair' : 'cursor-default'
          }`}
        />
      </div>

      {/* Drawing Tools for Artist OR Guess Input for Guessers */}
      {canDraw ? (
        <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBrushColor(c)}
                  className={`w-7 h-7 rounded-full border-2 transition-transform ${
                    brushColor === c ? 'border-slate-900 scale-110 shadow' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {BRUSH_SIZES.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setBrushSize(sz)}
                  className={`min-w-[34px] min-h-[34px] rounded-lg text-[11px] font-black border ${
                    brushSize === sz
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {sz}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setBrushColor('#FFFFFF')}
                title="Eraser"
                className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold flex items-center gap-1 ${
                  brushColor === '#FFFFFF'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Eraser</span>
              </button>
              <button
                type="button"
                disabled={!localCanUndo}
                onClick={handleUndo}
                title="Undo last stroke"
                className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1 disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                disabled={!localCanRedo}
                onClick={handleRedo}
                title="Redo stroke"
                className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1 disabled:opacity-40"
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span>Redo</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="min-h-[34px] px-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-bold text-rose-600 flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {alreadyGuessed ? (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-black text-emerald-700 flex items-center justify-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>Correct! You guessed the word and earned speed points!</span>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!guessText.trim()) return;
                onAction?.('guess_word', { guess: guessText.trim() });
                setGuessText('');
              }}
              className="flex gap-2"
            >
              <div className="flex-1 min-h-[44px] rounded-xl bg-slate-100 border border-slate-200 px-3 flex items-center gap-2">
                <Paintbrush className="w-4 h-4 text-orange-500 shrink-0" />
                <input
                  type="text"
                  value={guessText}
                  onChange={(e) => setGuessText(e.target.value)}
                  placeholder="Type your word guess fast for speed bonus..."
                  className="w-full bg-transparent text-xs font-bold text-slate-900 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-black flex items-center gap-1.5"
              >
                <Send className="w-4 h-4" />
                <span>Guess</span>
              </button>
            </form>
          )}
        </div>
      )}

      {/* Emoji Reactions Bar */}
      {!soloMode && onSendReaction && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] font-bold text-slate-500">React live to drawing:</span>
          <div className="flex items-center gap-1.5">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onSendReaction(em)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-amber-100 text-base transition-transform active:scale-90"
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
