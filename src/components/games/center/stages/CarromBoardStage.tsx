import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Award, RotateCcw, Target } from 'lucide-react';
import type { GameRoomFullState } from '../../../../types/gameCenter';

interface CarromPiece {
  id: string;
  type: 'white' | 'black' | 'queen';
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

interface CarromBoardStageProps {
  room?: GameRoomFullState | null;
  currentUserId: string;
  soloMode?: boolean;
  onAction?: (actionType: string, data: Record<string, any>) => void;
  onSoloFinish?: (score: number) => void;
}

const BOARD = 1000;
const MARGIN = 72;
const POCKET_R = 42;
const COIN_R = 21;
const STRIKER_R = 27;
const POCKETS = [
  { x: MARGIN + 26, y: MARGIN + 26 },
  { x: BOARD - MARGIN - 26, y: MARGIN + 26 },
  { x: MARGIN + 26, y: BOARD - MARGIN - 26 },
  { x: BOARD - MARGIN - 26, y: BOARD - MARGIN - 26 },
];

function createDefaultPieces(): CarromPiece[] {
  const list: CarromPiece[] = [
    { id: 'queen', type: 'queen', x: 500, y: 500, vx: 0, vy: 0, pocketed: false },
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    list.push({
      id: `p_in_${i}`,
      type: i % 2 === 0 ? 'white' : 'black',
      x: Math.round(500 + Math.cos(a) * 44),
      y: Math.round(500 + Math.sin(a) * 44),
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    list.push({
      id: `p_out_${i}`,
      type: i % 2 === 0 ? 'white' : 'black',
      x: Math.round(500 + Math.cos(a) * 88),
      y: Math.round(500 + Math.sin(a) * 88),
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }
  return list;
}

export const CarromBoardStage: React.FC<CarromBoardStageProps> = ({
  room,
  currentUserId,
  soloMode = false,
  onAction,
  onSoloFinish,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strikerX, setStrikerX] = useState(500);
  const [localPieces, setLocalPieces] = useState<CarromPiece[]>(() => createDefaultPieces());
  const [localTurn, setLocalTurn] = useState<'P1' | 'P2'>('P1');
  const [localScores, setLocalScores] = useState({ p1: 0, p2: 0 });
  const [localInfo, setLocalInfo] = useState('Slide striker & drag back to shoot!');
  const [isMoving, setIsMoving] = useState(false);

  const piecesRef = useRef<CarromPiece[]>(localPieces);
  const strikerRef = useRef({ x: 500, y: 810, vx: 0, vy: 0, pocketed: false });
  const dragRef = useRef<{ active: boolean; curX: number; curY: number }>({
    active: false,
    curX: 500,
    curY: 810,
  });

  const isMyTurn = soloMode
    ? !isMoving
    : !isMoving && room?.publicGameState?.currentTurnUserId === currentUserId;

  const amTopSeat = Boolean(!soloMode && room && room.publicGameState?.blackPlayerId === currentUserId);
  const baseLineY = soloMode
    ? localTurn === 'P1'
      ? 810
      : 190
    : amTopSeat
    ? 190
    : 810;

  // Sync pieces from authoritative server snapshot when online
  useEffect(() => {
    if (!soloMode && room?.publicGameState?.pieces && !isMoving) {
      const cloned = (room.publicGameState.pieces as CarromPiece[]).map((p) => ({
        ...p,
        vx: 0,
        vy: 0,
      }));
      piecesRef.current = cloned;
      setLocalPieces(cloned);
      strikerRef.current = { x: strikerX, y: baseLineY, vx: 0, vy: 0, pocketed: false };
    }
  }, [room?.publicGameState?.pieces, room?.publicGameState?.turnNumber, soloMode, isMoving, baseLineY, strikerX]);

  useEffect(() => {
    if (!isMoving) {
      strikerRef.current.x = strikerX;
      strikerRef.current.y = baseLineY;
    }
  }, [strikerX, baseLineY, isMoving]);

  // Draw Carrom Board
  const drawBoard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, BOARD, BOARD);

    // Outer wooden frame
    ctx.fillStyle = '#5C3A21';
    ctx.fillRect(0, 0, BOARD, BOARD);

    // Inner maple wood surface
    ctx.fillStyle = '#F3D9B1';
    ctx.beginPath();
    ctx.roundRect(MARGIN, MARGIN, BOARD - MARGIN * 2, BOARD - MARGIN * 2, 36);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#78350F';
    ctx.stroke();

    // Decorative center ring & star
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(500, 500, 110, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.arc(500, 500, 26, 0, Math.PI * 2);
    ctx.fill();

    // Baselines
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 3;
    [190, 810].forEach((by) => {
      ctx.beginPath();
      ctx.moveTo(220, by - 16);
      ctx.lineTo(780, by - 16);
      ctx.moveTo(220, by + 16);
      ctx.lineTo(780, by + 16);
      ctx.stroke();

      [220, 780].forEach((cx) => {
        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.arc(cx, by, 18, 0, Math.PI * 2);
        ctx.fill();
      });
    });

    // 4 Corner pockets
    for (const pk of POCKETS) {
      ctx.fillStyle = '#064E3B';
      ctx.beginPath();
      ctx.arc(pk.x, pk.y, POCKET_R + 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(pk.x, pk.y, POCKET_R, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pieces
    for (const p of piecesRef.current) {
      if (p.pocketed) continue;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, COIN_R, 0, Math.PI * 2);
      ctx.fillStyle =
        p.type === 'queen' ? '#E11D48' : p.type === 'white' ? '#FFFBEB' : '#1E293B';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle =
        p.type === 'queen' ? '#9F1239' : p.type === 'white' ? '#D97706' : '#0F172A';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(p.x, p.y, COIN_R * 0.55, 0, Math.PI * 2);
      ctx.strokeStyle = p.type === 'black' ? '#475569' : 'rgba(180,83,9,0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Striker
    const st = strikerRef.current;
    if (!st.pocketed) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(st.x, st.y, STRIKER_R, 0, Math.PI * 2);
      ctx.fillStyle = '#0EA5E9';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(st.x, st.y, STRIKER_R * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = '#F59E0B';
      ctx.fill();
      ctx.restore();
    }

    // Aim pull indicator
    if (dragRef.current.active) {
      const dx = st.x - dragRef.current.curX;
      const dy = st.y - dragRef.current.curY;
      const len = Math.hypot(dx, dy);
      if (len > 10) {
        const capped = Math.min(260, len);
        const ux = dx / len;
        const uy = dy / len;
        ctx.save();
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 6;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(st.x, st.y);
        ctx.lineTo(st.x + ux * capped * 1.4, st.y + uy * capped * 1.4);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, []);

  useEffect(() => {
    drawBoard();
  }, [drawBoard, localPieces, strikerX, localTurn, isMoving]);

  const runShotPhysics = (vx0: number, vy0: number) => {
    setIsMoving(true);
    strikerRef.current.vx = vx0;
    strikerRef.current.vy = vy0;
    strikerRef.current.pocketed = false;

    const beforePocketed = new Set(piecesRef.current.filter((p) => p.pocketed).map((p) => p.id));

    const step = () => {
      const bodies: Array<{
        id: string;
        r: number;
        mass: number;
        x: number;
        y: number;
        vx: number;
        vy: number;
        pocketed: boolean;
      }> = [
        {
          id: '__striker',
          r: STRIKER_R,
          mass: 1.6,
          x: strikerRef.current.x,
          y: strikerRef.current.y,
          vx: strikerRef.current.vx,
          vy: strikerRef.current.vy,
          pocketed: strikerRef.current.pocketed,
        },
        ...piecesRef.current
          .filter((p) => !p.pocketed)
          .map((p) => ({
            id: p.id,
            r: COIN_R,
            mass: 1.0,
            x: p.x,
            y: p.y,
            vx: p.vx,
            vy: p.vy,
            pocketed: false,
          })),
      ];

      let anyMoving = false;

      // Integrate positions + cushion wall bounce
      for (const b of bodies) {
        if (b.pocketed) continue;
        b.x += b.vx;
        b.y += b.vy;
        b.vx *= 0.982;
        b.vy *= 0.982;
        if (Math.hypot(b.vx, b.vy) < 0.25) {
          b.vx = 0;
          b.vy = 0;
        } else {
          anyMoving = true;
        }

        const minB = MARGIN + b.r;
        const maxB = BOARD - MARGIN - b.r;
        if (b.x < minB) {
          b.x = minB;
          b.vx = Math.abs(b.vx) * 0.85;
        } else if (b.x > maxB) {
          b.x = maxB;
          b.vx = -Math.abs(b.vx) * 0.85;
        }
        if (b.y < minB) {
          b.y = minB;
          b.vy = Math.abs(b.vy) * 0.85;
        } else if (b.y > maxB) {
          b.y = maxB;
          b.vy = -Math.abs(b.vy) * 0.85;
        }

        // Pocket check
        for (const pk of POCKETS) {
          if (Math.hypot(b.x - pk.x, b.y - pk.y) < POCKET_R - 4) {
            b.pocketed = true;
            b.vx = 0;
            b.vy = 0;
            break;
          }
        }
      }

      // Elastic collisions
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        if (a.pocketed) continue;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          if (b.pocketed) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const minDist = a.r + b.r;
          if (dist > 0 && dist < minDist) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;
            a.x -= nx * (overlap * 0.5);
            a.y -= ny * (overlap * 0.5);
            b.x += nx * (overlap * 0.5);
            b.y += ny * (overlap * 0.5);

            const dvx = a.vx - b.vx;
            const dvy = a.vy - b.vy;
            const rel = dvx * nx + dvy * ny;
            if (rel > 0) {
              const e = 0.88;
              const jImp = (-(1 + e) * rel) / (1 / a.mass + 1 / b.mass);
              a.vx += (jImp / a.mass) * nx;
              a.vy += (jImp / a.mass) * ny;
              b.vx -= (jImp / b.mass) * nx;
              b.vy -= (jImp / b.mass) * ny;
            }
          }
        }
      }

      // Write back
      const stBody = bodies[0];
      strikerRef.current = {
        x: stBody.x,
        y: stBody.y,
        vx: stBody.vx,
        vy: stBody.vy,
        pocketed: stBody.pocketed,
      };
      const updatedPieces = piecesRef.current.map((orig) => {
        const found = bodies.find((b) => b.id === orig.id);
        if (!found) return orig;
        return {
          ...orig,
          x: found.x,
          y: found.y,
          vx: found.vx,
          vy: found.vy,
          pocketed: found.pocketed,
        };
      });
      piecesRef.current = updatedPieces;
      drawBoard();

      if (anyMoving) {
        requestAnimationFrame(step);
        return;
      }

      // Shot settled! Compute deltas
      let pWhite = 0;
      let pBlack = 0;
      let pQueen = false;
      for (const p of updatedPieces) {
        if (p.pocketed && !beforePocketed.has(p.id)) {
          if (p.type === 'white') pWhite += 1;
          else if (p.type === 'black') pBlack += 1;
          else if (p.type === 'queen') pQueen = true;
        }
      }
      const foul = strikerRef.current.pocketed;
      strikerRef.current = { x: strikerX, y: baseLineY, vx: 0, vy: 0, pocketed: false };
      setLocalPieces(updatedPieces);
      setIsMoving(false);

      if (soloMode) {
        const pts = (pWhite + pBlack) * 10 + (pQueen ? 30 : 0);
        setLocalScores((prev) => {
          const next =
            localTurn === 'P1'
              ? { ...prev, p1: Math.max(0, prev.p1 + pts - (foul ? 10 : 0)) }
              : { ...prev, p2: Math.max(0, prev.p2 + pts - (foul ? 10 : 0)) };
          if (updatedPieces.every((p) => p.type !== 'white' || p.pocketed) && onSoloFinish) {
            onSoloFinish(next.p1 + next.p2);
          }
          return next;
        });
        if (foul) {
          setLocalInfo('Striker pocketed! Turn switches.');
          setLocalTurn((t) => (t === 'P1' ? 'P2' : 'P1'));
        } else if (pts > 0) {
          setLocalInfo(`Nice shot! +${pts} pts — Shoot again!`);
        } else {
          setLocalInfo('No coins pocketed — next player!');
          setLocalTurn((t) => (t === 'P1' ? 'P2' : 'P1'));
        }
      } else if (onAction) {
        onAction('carrom_shot_commit', {
          pieces: updatedPieces,
          pocketedWhiteNow: pWhite,
          pocketedBlackNow: pBlack,
          pocketedQueenNow: pQueen,
          strikerFoul: foul,
        });
      }
    };

    requestAnimationFrame(step);
  };

  const toBoardCoord = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 500, y: 500 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * BOARD,
      y: ((clientY - rect.top) / rect.height) * BOARD,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isMyTurn) return;
    const pt = toBoardCoord(e.clientX, e.clientY);
    if (Math.hypot(pt.x - strikerRef.current.x, pt.y - strikerRef.current.y) < 120) {
      dragRef.current = { active: true, curX: pt.x, curY: pt.y };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      drawBoard();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const pt = toBoardCoord(e.clientX, e.clientY);
    dragRef.current.curX = pt.x;
    dragRef.current.curY = pt.y;
    drawBoard();
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    const dx = strikerRef.current.x - dragRef.current.curX;
    const dy = strikerRef.current.y - dragRef.current.curY;
    const power = Math.hypot(dx, dy);
    if (power > 18) {
      const speed = Math.min(34, power * 0.19);
      const vx = (dx / power) * speed;
      const vy = (dy / power) * speed;
      runShotPhysics(vx, vy);
    } else {
      drawBoard();
    }
  };

  return (
    <div className="space-y-3">
      {/* Top Score Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-emerald-950 text-white">
        <div className="flex items-center gap-3 text-xs font-black">
          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-slate-900">
            White: {soloMode ? localScores.p1 : room?.publicGameState?.whiteScore || 0}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-600 text-white">
            Black: {soloMode ? localScores.p2 : room?.publicGameState?.blackScore || 0}
          </span>
        </div>
        <span className="text-xs font-bold text-emerald-300 flex items-center gap-1">
          <Target className="w-3.5 h-3.5" />
          {soloMode
            ? `${localTurn} · ${localInfo}`
            : room?.publicGameState?.lastShotSummary || 'Carrom Match'}
        </span>
        {soloMode && (
          <button
            type="button"
            onClick={() => {
              const fresh = createDefaultPieces();
              piecesRef.current = fresh;
              setLocalPieces(fresh);
              setLocalScores({ p1: 0, p2: 0 });
              setLocalTurn('P1');
              setLocalInfo('Board reset!');
            }}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        )}
      </div>

      {/* Interactive Square Canvas */}
      <div className="w-full max-w-[460px] mx-auto">
        <canvas
          ref={canvasRef}
          width={BOARD}
          height={BOARD}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full aspect-square rounded-3xl shadow-xl touch-none cursor-crosshair border-4 border-amber-900"
        />
      </div>

      {/* Striker Position Slider */}
      <div className="max-w-[460px] mx-auto p-3 rounded-2xl bg-slate-100 border border-slate-200 space-y-1.5">
        <div className="flex items-center justify-between text-xs font-black text-slate-700">
          <span>Slide Striker Position</span>
          <span className={isMyTurn ? 'text-emerald-600' : 'text-slate-400'}>
            {isMyTurn ? 'Your Turn — Drag striker back to shoot!' : 'Waiting for opponent...'}
          </span>
        </div>
        <input
          type="range"
          min={230}
          max={770}
          value={strikerX}
          disabled={!isMyTurn}
          onChange={(e) => setStrikerX(Number(e.target.value))}
          className="w-full accent-emerald-600 h-3 cursor-pointer"
        />
      </div>

      {soloMode && (
        <div className="max-w-[460px] mx-auto flex justify-end">
          <button
            type="button"
            onClick={() => onSoloFinish?.(localScores.p1 + localScores.p2)}
            className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center gap-1.5"
          >
            <Award className="w-4 h-4" />
            <span>Save Solo Practice Score</span>
          </button>
        </div>
      )}
    </div>
  );
};
