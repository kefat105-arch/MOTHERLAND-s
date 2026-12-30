/**
 * Crisp built-in vector study diagrams rendered onto SmartBoardCanvas.
 */
export function drawBuiltInIllustration(
  ctx: CanvasRenderingContext2D,
  diagramType: string,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  const key = (diagramType || '').trim().toLowerCase();
  if (!key || key === 'none') return false;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Subtle dashed blueprint card behind diagram
  ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x + 6, y + 6, w - 12, h - 12, 16);
  ctx.fill();
  ctx.stroke();

  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = Math.min(w, h) * 0.34;

  if (key.includes('pythagoras') || key.includes('triangle') || key.includes('geometry')) {
    const ax = cx - r * 0.72;
    const ay = cy + r * 0.65;
    const bx = cx + r * 0.72;
    const by = ay;
    const tx = ax;
    const ty = cy - r * 0.68;

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(tx, ty);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.fill();
    ctx.stroke();

    // Right angle square
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(ax, ay - 22, 22, 22);

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('a (লম্ব)', ax - 76, (ay + ty) / 2);
    ctx.fillText('b (ভূমি)', (ax + bx) / 2 - 36, ay + 34);
    ctx.fillStyle = '#5eead4';
    ctx.fillText('c (অতিভুজ) : c² = a² + b²', cx - r * 0.25, cy - r * 0.15);
    ctx.restore();
    return true;
  }

  if (key.includes('atom') || key.includes('bohr')) {
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('+Nucleus', cx - 28, cy + 32);

    const angles = [0, Math.PI / 3, -Math.PI / 3];
    angles.forEach((ang, idx) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.strokeStyle = idx === 0 ? '#38bdf8' : idx === 1 ? '#34d399' : '#f472b6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.05, r * 0.36, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(r * 1.05, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    ctx.restore();
    return true;
  }

  if (key.includes('circuit') || key.includes('ohm')) {
    const lx = cx - r * 0.9;
    const rx = cx + r * 0.9;
    const ty = cy - r * 0.55;
    const by = cy + r * 0.55;
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 4;
    ctx.strokeRect(lx, ty, rx - lx, by - ty);

    // Battery on left
    ctx.fillStyle = '#0c1016';
    ctx.fillRect(lx - 14, cy - 22, 28, 44);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(lx - 18, cy - 10);
    ctx.lineTo(lx + 18, cy - 10);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(lx - 10, cy + 10);
    ctx.lineTo(lx + 10, cy + 10);
    ctx.stroke();

    // Resistor on top
    ctx.fillStyle = '#0c1016';
    ctx.fillRect(cx - 46, ty - 14, 92, 28);
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - 44, ty);
    for (let i = 0; i < 6; i++) {
      ctx.lineTo(cx - 36 + i * 14, ty + (i % 2 === 0 ? -12 : 12));
    }
    ctx.lineTo(cx + 44, ty);
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('R (রোধ)', cx - 32, ty - 24);
    ctx.fillText('V = I · R', cx - 34, cy + 8);
    ctx.restore();
    return true;
  }

  if (key.includes('cell') || key.includes('bio') || key.includes('photosynthesis')) {
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 6;
    ctx.fillStyle = 'rgba(34, 197, 94, 0.14)';
    ctx.beginPath();
    ctx.roundRect(cx - r * 0.95, cy - r * 0.72, r * 1.9, r * 1.44, 34);
    ctx.fill();
    ctx.stroke();

    // Nucleus
    ctx.fillStyle = 'rgba(168, 85, 247, 0.45)';
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx - r * 0.35, cy - r * 0.1, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Vacuole
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.strokeStyle = '#38bdf8';
    ctx.beginPath();
    ctx.ellipse(cx + r * 0.3, cy + r * 0.1, r * 0.36, r * 0.26, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#dcfce7';
    ctx.font = 'bold 18px "Noto Sans Bengali", sans-serif';
    ctx.fillText('নিউক্লিয়াস', cx - r * 0.6, cy + r * 0.35);
    ctx.fillText('কোষগহ্বর', cx + r * 0.1, cy - r * 0.25);
    ctx.restore();
    return true;
  }

  if (key.includes('optics') || key.includes('lens')) {
    ctx.strokeStyle = '#94a3b8';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(x + 28, cy);
    ctx.lineTo(x + w - 28, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Convex Lens
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 18, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rays
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.5;
    [-r * 0.5, r * 0.5].forEach((offset) => {
      ctx.beginPath();
      ctx.moveTo(x + 40, cy + offset);
      ctx.lineTo(cx, cy + offset);
      ctx.lineTo(cx + r * 0.85, cy);
      ctx.stroke();
    });
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('F (ফোকাস)', cx + r * 0.72, cy + 28);
    ctx.restore();
    return true;
  }

  // Generic coordinate grid / conceptual diagram
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 40, cy + r * 0.55);
  ctx.lineTo(x + w - 40, cy + r * 0.55);
  ctx.moveTo(x + 65, y + 36);
  ctx.lineTo(x + 65, y + h - 36);
  ctx.stroke();

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x + 65, cy + r * 0.55);
  ctx.quadraticCurveTo(cx, cy - r * 0.85, x + w - 55, cy + r * 0.45);
  ctx.stroke();

  ctx.restore();
  return true;
}
