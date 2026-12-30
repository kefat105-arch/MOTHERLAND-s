import type {
  BoardAnimationMode,
  BoardSide,
  BoardStepType,
  SmartBoardPayload,
} from '../types';
import { drawBuiltInIllustration } from './SmartBoardIllustrations';
import { SmartBoardSvgRenderer } from './SmartBoardSvgRenderer';

export interface InkCursor {
  xNorm: number; // -1 (left) .. +1 (right)
  yNorm: number; // -1 (bottom) .. +1 (top)
  active: boolean;
}

interface StoredStep {
  id: string;
  type: BoardStepType;
  text: string;
  color: string;
  column: 'left' | 'right';
  revealProgress: number; // 0..1 animated typewriter ink
}

export class SmartBoardCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private title = 'Madam SmartClass 3D';
  private steps: StoredStep[] = [];
  private boardSide: BoardSide = 'auto';
  private diagramType = '';
  private animationMode: BoardAnimationMode = 'none';
  private svgRenderer = new SmartBoardSvgRenderer();
  private cursor: InkCursor = { xNorm: 0, yNorm: 0.25, active: false };
  private animTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas unavailable for SmartBoardCanvas');
    this.ctx = context;
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720);
  }

  public resize(cssW: number, cssH: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(640, Math.round(cssW * dpr));
    const h = Math.max(360, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  public applyBoardCommand(payload: SmartBoardPayload): void {
    if (payload.action === 'clear') {
      this.steps = [];
      this.title = payload.title || '';
      this.diagramType = '';
      this.animationMode = 'none';
      this.svgRenderer.reset();
      this.cursor.active = false;
      return;
    }

    if (payload.action === 'replace') {
      this.steps = [];
      this.svgRenderer.reset();
    }

    if (payload.title) {
      this.title = payload.title;
    }
    if (payload.boardSide) {
      this.boardSide = payload.boardSide;
    }
    if (payload.diagramType !== undefined) {
      this.diagramType = payload.diagramType;
    }
    if (payload.animationMode) {
      this.animationMode = payload.animationMode;
    }

    if (Array.isArray(payload.steps) && payload.steps.length > 0) {
      const targetCol: 'left' | 'right' =
        payload.boardSide === 'right'
          ? 'right'
          : payload.boardSide === 'left'
            ? 'left'
            : this.steps.length >= 6
              ? 'right'
              : 'left';

      for (const st of payload.steps) {
        this.steps.push({
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: st.type || 'text',
          text: String(st.text || ''),
          color: st.color || this.defaultColorForType(st.type),
          column: targetCol,
          revealProgress: 0,
        });
      }
      if (this.steps.length > 22) {
        this.steps = this.steps.slice(-22);
      }
    }
  }

  public appendSvgPatch(chunk: string, isFinal = false): void {
    this.svgRenderer.appendChunk(chunk, isFinal);
  }

  public editSvgPart(targetPart: string, fragment: string): void {
    this.svgRenderer.editPart(targetPart, fragment);
  }

  public getInkCursor(): InkCursor {
    return this.cursor;
  }

  private defaultColorForType(type?: BoardStepType): string {
    switch (type) {
      case 'heading':
        return '#fde047';
      case 'formula':
        return '#38bdf8';
      case 'code':
        return '#34d399';
      case 'note':
        return '#fda4af';
      case 'diagram':
        return '#5eead4';
      default:
        return '#f8fafc';
    }
  }

  public updateAndDraw(dt: number, isDarkStageBackdrop = true): void {
    this.animTime += dt;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    // Glare-free matte dark chalkboard surface
    if (isDarkStageBackdrop) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, w * 0.08, w * 0.5, h * 0.5, w * 0.72);
      grad.addColorStop(0, '#12151a');
      grad.addColorStop(1, '#090b0e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    const padX = Math.round(w * 0.055);
    const topY = Math.round(h * 0.09);

    const hasRightVisual =
      this.animationMode !== 'none' || Boolean(this.diagramType && this.diagramType !== 'none') || this.svgRenderer.hasArtwork();
    const isSimpleGreeting = !hasRightVisual && this.steps.length <= 3 && !this.steps.some((s) => s.type === 'formula' || s.type === 'code' || s.column === 'right');

    // Chalkboard Title (centered chalk yellow + curved sage-green underline)
    let titleBottomY = topY;
    if (this.title) {
      const titleSize = Math.max(22, Math.round(w * 0.032));
      ctx.font = `700 ${titleSize}px "Noto Sans Bengali", "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = '#ebe37a';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'center';
      const titleY = Math.round(h * 0.08);
      ctx.fillText(this.title, w * 0.5, titleY);

      const metrics = ctx.measureText(this.title);
      const lineHalf = Math.min(w * 0.32, Math.max(90, metrics.width * 0.62));
      const ulY = titleY + titleSize + 10;

      ctx.strokeStyle = '#8cc464';
      ctx.lineWidth = Math.max(2.5, Math.round(w * 0.0024));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - lineHalf, ulY + 3);
      ctx.quadraticCurveTo(w * 0.5, ulY - 4, w * 0.5 + lineHalf, ulY + 2);
      ctx.stroke();

      ctx.textAlign = 'left';
      titleBottomY = ulY + Math.round(h * 0.06);
    }

    const contentTop = Math.max(topY + Math.round(h * 0.06), titleBottomY);
    const contentBottom = h - Math.round(h * 0.14);
    const colGap = Math.round(w * 0.035);
    const leftW = hasRightVisual || this.boardSide === 'left' || this.steps.some((s) => s.column === 'right')
      ? Math.round((w - padX * 2 - colGap) * 0.5)
      : w - padX * 2;
    const rightX = padX + leftW + colGap;
    const rightW = w - padX - rightX;

    // Advance ink typewriter progress and draw steps
    let writingFound = false;
    let cursorDrawX = 0;
    let cursorDrawY = 0;

    const drawColumn = (col: 'left' | 'right', colX: number, colW: number) => {
      let curY = contentTop;
      const colSteps = this.steps.filter((s) => (hasRightVisual ? true : s.column === col));
      if (hasRightVisual && col === 'right') return;

      for (const st of colSteps) {
        if (st.revealProgress < 1 && !writingFound) {
          // Pace stroke reveal smoothly (~1.2s..2.6s per step) so Madam visibly walks & traces with stylus
          const revealSpeed = Math.max(0.45, Math.min(1.15, 22 / Math.max(14, st.text.length)));
          st.revealProgress = Math.min(1, st.revealProgress + dt * revealSpeed);
          writingFound = true;
        }
        const chars = Math.max(1, Math.floor(st.text.length * st.revealProgress));
        const visibleText = st.text.slice(0, chars);

        const baseSize = isSimpleGreeting
          ? Math.max(18, Math.round(w * 0.023))
          : st.type === 'heading'
            ? Math.max(20, Math.round(w * 0.02))
            : st.type === 'formula'
              ? Math.max(19, Math.round(w * 0.0185))
              : Math.max(16, Math.round(w * 0.0155));

        const fontFamily =
          st.type === 'code'
            ? '"JetBrains Mono", monospace'
            : '"Noto Sans Bengali", "Plus Jakarta Sans", sans-serif';
        ctx.font = `${st.type === 'heading' || st.type === 'formula' ? '700' : '500'} ${baseSize}px ${fontFamily}`;

        const prefix = st.type === 'bullet' ? '• ' : st.type === 'note' ? '★ ' : '';
        const wrapped = this.wrapText(ctx, prefix + visibleText, colW - 24);

        if (st.type === 'formula' || st.type === 'code') {
          const boxH = wrapped.length * baseSize * 1.38 + 16;
          ctx.fillStyle = st.type === 'code' ? 'rgba(6, 78, 59, 0.35)' : 'rgba(14, 116, 144, 0.25)';
          ctx.strokeStyle = st.type === 'code' ? 'rgba(52, 211, 153, 0.35)' : 'rgba(56, 189, 248, 0.38)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(colX, curY - 4, colW - 8, boxH, 10);
          ctx.fill();
          ctx.stroke();
          curY += 8;
        }

        ctx.fillStyle = isSimpleGreeting ? '#e8e07c' : st.color;
        ctx.textBaseline = 'top';
        ctx.textAlign = isSimpleGreeting ? 'center' : 'left';
        const isCurrentWritingStep = writingFound && st.revealProgress < 1 && !cursorDrawY;
        for (let li = 0; li < wrapped.length; li++) {
          const line = wrapped[li];
          if (curY > contentBottom) break;
          const drawX = isSimpleGreeting
            ? w * 0.5
            : colX + (st.type === 'formula' || st.type === 'code' ? 14 : 4);
          if (isSimpleGreeting) {
            ctx.fillText(line, w * 0.5, curY);
          } else {
            ctx.fillText(line, drawX, curY);
          }
          if (isCurrentWritingStep && li === wrapped.length - 1) {
            const lineW = ctx.measureText(line).width;
            cursorDrawX = isSimpleGreeting ? w * 0.5 + lineW * 0.5 : drawX + lineW;
            cursorDrawY = curY + baseSize * 0.52;
            this.cursor.xNorm = Math.max(-0.92, Math.min(0.92, (cursorDrawX / w) * 2 - 1));
            this.cursor.yNorm = Math.max(-0.85, Math.min(0.85, 1 - (cursorDrawY / h) * 2));
            this.cursor.active = true;
          }
          curY += baseSize * 1.44;
        }
        ctx.textAlign = 'left';
        curY += st.type === 'heading' ? 12 : 8;
      }
    };

    drawColumn('left', padX, leftW);
    if (!hasRightVisual && this.steps.some((s) => s.column === 'right')) {
      drawColumn('right', rightX, rightW);
    }

    if (writingFound && cursorDrawY > 0) {
      // Glowing cyan stylus contact nib on board canvas
      ctx.save();
      const pulseR = Math.max(8, Math.round(w * 0.009)) + Math.sin(this.animTime * 14) * 2;
      const glow = ctx.createRadialGradient(cursorDrawX, cursorDrawY, 1, cursorDrawX, cursorDrawY, pulseR * 2.2);
      glow.addColorStop(0, 'rgba(103, 232, 249, 0.95)');
      glow.addColorStop(0.45, 'rgba(34, 211, 238, 0.45)');
      glow.addColorStop(1, 'rgba(34, 211, 238, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cursorDrawX, cursorDrawY, pulseR * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ecfeff';
      ctx.beginPath();
      ctx.arc(cursorDrawX, cursorDrawY, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      this.cursor.active = false;
    }

    // Draw Right Visual Zone (SVG Art / Built-in Illustration / Live Physics-Math Animation)
    if (hasRightVisual && rightW > 140) {
      const boxY = contentTop;
      const boxH = Math.max(200, contentBottom - contentTop - 16);
      const svgImg = this.svgRenderer.getImageForDraw();
      if (svgImg && svgImg.complete && svgImg.naturalWidth > 0) {
        const s = Math.min((rightW - 24) / svgImg.naturalWidth, (boxH - 24) / svgImg.naturalHeight);
        const dw = svgImg.naturalWidth * s;
        const dh = svgImg.naturalHeight * s;
        ctx.drawImage(svgImg, rightX + (rightW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
      } else if (this.animationMode !== 'none') {
        this.drawAnimationMode(ctx, this.animationMode, rightX, boxY, rightW, boxH);
      } else if (this.diagramType) {
        drawBuiltInIllustration(ctx, this.diagramType, rightX, boxY, rightW, boxH);
      }
    }

    // Empty idle board hint
    if (this.steps.length === 0 && !hasRightVisual) {
      const hintFont = Math.max(16, Math.round(w * 0.015));
      ctx.font = `500 ${hintFont}px "Noto Sans Bengali", "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
      ctx.textAlign = 'center';
      ctx.fillText('ম্যাডামের সাথে কথা বলুন — স্মার্টবোর্ডে সাথে সাথে লেখা ও চিত্র তৈরি হবে', w / 2, h * 0.52);
      ctx.textAlign = 'left';
    }
  }

  private drawAnimationMode(
    ctx: CanvasRenderingContext2D,
    mode: BoardAnimationMode,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, w - 8, h - 8, 18);
    ctx.fill();
    ctx.stroke();

    const cx = x + w / 2;
    const cy = y + h / 2;
    const t = this.animTime;

    if (mode === 'projectile') {
      const ox = x + 48;
      const oy = y + h - 55;
      const span = w - 96;
      const peak = h * 0.52;
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + span, oy);
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox, y + 40);
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const u = i / 40;
        const px = ox + span * u;
        const py = oy - 4 * peak * u * (1 - u);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      const u = (t * 0.42) % 1;
      const bx = ox + span * u;
      const by = oy - 4 * peak * u * (1 - u);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, Math.PI * 2);
      ctx.fill();
    } else if (mode === 'pendulum') {
      const pivotY = y + 46;
      const len = Math.min(w, h) * 0.52;
      const theta = Math.sin(t * 2.4) * 0.55;
      const bobX = cx + Math.sin(theta) * len;
      const bobY = pivotY + Math.cos(theta) * len;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, pivotY);
      ctx.lineTo(bobX, bobY);
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(bobX, bobY, 18, 0, Math.PI * 2);
      ctx.fill();
    } else if (mode === 'wave') {
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 4;
      ctx.beginPath();
      const span = w - 80;
      for (let i = 0; i <= 80; i++) {
        const u = i / 80;
        const px = x + 40 + u * span;
        const py = cy + Math.sin(u * Math.PI * 4 - t * 3.8) * (h * 0.22);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else if (mode === 'atom' || mode === 'solar') {
      const radii = mode === 'solar' ? [0.16, 0.28, 0.4] : [0.22, 0.34, 0.42];
      ctx.fillStyle = mode === 'solar' ? '#facc15' : '#f43f5e';
      ctx.beginPath();
      ctx.arc(cx, cy, mode === 'solar' ? 22 : 14, 0, Math.PI * 2);
      ctx.fill();
      radii.forEach((rf, idx) => {
        const rad = Math.min(w, h) * rf;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
        const ang = t * (1.8 - idx * 0.45) + idx * 2;
        ctx.fillStyle = idx === 0 ? '#38bdf8' : idx === 1 ? '#34d399' : '#f472b6';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, 8, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (mode === 'fraction_visual') {
      const rad = Math.min(w, h) * 0.3;
      const slices = 6;
      const lit = (Math.floor(t) % slices) + 1;
      for (let i = 0; i < slices; i++) {
        const a0 = (i / slices) * Math.PI * 2 - Math.PI / 2;
        const a1 = ((i + 1) / slices) * Math.PI * 2 - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, a0, a1);
        ctx.closePath();
        ctx.fillStyle = i < lit ? 'rgba(56, 189, 248, 0.65)' : 'rgba(51, 65, 85, 0.5)';
        ctx.fill();
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else {
      drawBuiltInIllustration(ctx, mode, x, y, w, h);
    }
    ctx.restore();
  }

  private wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
    if (!text) return [''];
    const paragraphs = text.split('\n');
    const out: string[] = [];
    for (const para of paragraphs) {
      const words = para.split(/\s+/);
      let line = '';
      for (const word of words) {
        const cand = line ? `${line} ${word}` : word;
        if (ctx.measureText(cand).width <= maxW || !line) {
          line = cand;
        } else {
          out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out;
  }
}
