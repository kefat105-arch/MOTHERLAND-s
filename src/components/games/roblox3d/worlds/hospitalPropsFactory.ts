import * as THREE from 'three';
import type { HospitalPropKind } from '../../../../shared/hospitalPropHuntLayout';

function makeCanvas(w = 256, h = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  rx: number,
  ry: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface HospitalMaterialSet {
  floorTile: THREE.MeshStandardMaterial;
  corridorTile: THREE.MeshStandardMaterial;
  wallPlaster: THREE.MeshStandardMaterial;
  wallWainscot: THREE.MeshStandardMaterial;
  ceilingAcoustic: THREE.MeshStandardMaterial;
  stainlessSteel: THREE.MeshStandardMaterial;
  paintedWhiteMetal: THREE.MeshStandardMaterial;
  rustedMetal: THREE.MeshStandardMaterial;
  darkRubber: THREE.MeshStandardMaterial;
  fabricMattress: THREE.MeshStandardMaterial;
  blanketTeal: THREE.MeshStandardMaterial;
  woodDesk: THREE.MeshStandardMaterial;
  cardboardMat: THREE.MeshStandardMaterial;
  leatherSeat: THREE.MeshStandardMaterial;
  frostedGlass: THREE.MeshPhysicalMaterial;
  securityGlass: THREE.MeshPhysicalMaterial;
  oxygenGreen: THREE.MeshStandardMaterial;
  biohazardRed: THREE.MeshStandardMaterial;
  hazardYellow: THREE.MeshStandardMaterial;
  boneMat: THREE.MeshStandardMaterial;
  deadFoliageMat: THREE.MeshStandardMaterial;
  ecgScreen: THREE.MeshStandardMaterial;
  xrayFilm: THREE.MeshStandardMaterial;
  salineLiquid: THREE.MeshStandardMaterial;
  cobwebMat: THREE.MeshStandardMaterial;
  posterMats: THREE.MeshStandardMaterial[];
  decalMats: THREE.MeshStandardMaterial[];
  dispose: () => void;
}

function buildPosterMaterial(
  anisotropy: number,
  bg: string,
  accent: string,
  title: string,
  subtitle: string,
  isXray = false
): THREE.MeshStandardMaterial {
  const { canvas, ctx } = makeCanvas(256, 320);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 320);

  for (let i = 0; i < 200; i++) {
    const x = (i * 59) % 256;
    const y = (i * 97) % 320;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(8,8,10,0.34)' : 'rgba(130,110,85,0.09)';
    ctx.fillRect(x, y, 4 + (i % 8), 4 + (i % 6));
  }

  ctx.strokeStyle = accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 236, 300);

  if (isXray) {
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(128, 128, 52, 68, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let r = 0; r < 5; r++) {
      ctx.beginPath();
      ctx.moveTo(86, 95 + r * 18);
      ctx.quadraticCurveTo(128, 110 + r * 18, 170, 95 + r * 18);
      ctx.stroke();
    }
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, 128, 252);
    ctx.font = 'bold 16px monospace';
    ctx.fillText(subtitle, 128, 282);
  } else {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(128, 44);
    ctx.lineTo(176, 122);
    ctx.lineTo(80, 122);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = bg;
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', 128, 114);

    ctx.fillStyle = '#e5e7eb';
    ctx.font = 'bold 25px sans-serif';
    ctx.fillText(title, 128, 186);

    ctx.fillStyle = accent;
    ctx.font = 'bold 17px monospace';
    ctx.fillText(subtitle, 128, 224);

    ctx.fillStyle = 'rgba(120, 14, 14, 0.52)';
    ctx.beginPath();
    ctx.arc(202, 266, 30, 0, Math.PI * 2);
    ctx.fill();
  }

  return new THREE.MeshStandardMaterial({
    map: finalizeTex(canvas, anisotropy, 1, 1, true),
    roughness: isXray ? 0.25 : 0.88,
    metalness: 0.04,
    emissive: isXray ? 0x0ea5e9 : 0x000000,
    emissiveIntensity: isXray ? 0.42 : 0,
  });
}

function buildCobwebTexture(anisotropy: number): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.clearRect(0, 0, 512, 512);

  // Corner anchor at (0, 0) spreading across (512, 0) and (0, 512)
  const spokes = 8;
  const rings = 9;
  const maxR = 490;

  ctx.lineCap = 'round';
  // Dust haze near corner anchor
  const glow = ctx.createRadialGradient(0, 0, 10, 0, 0, 320);
  glow.addColorStop(0, 'rgba(218, 226, 226, 0.34)');
  glow.addColorStop(0.55, 'rgba(185, 198, 200, 0.14)');
  glow.addColorStop(1, 'rgba(160, 175, 178, 0.0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 512);

  // Radial silk threads
  for (let i = 0; i <= spokes; i++) {
    const ang = (i / spokes) * (Math.PI / 2);
    ctx.strokeStyle = i === 0 || i === spokes ? 'rgba(235, 240, 240, 0.92)' : 'rgba(220, 228, 228, 0.82)';
    ctx.lineWidth = i === 0 || i === spokes ? 5.5 : 3.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * maxR, Math.sin(ang) * maxR);
    ctx.stroke();
  }

  // Sagging spiral silk rings
  for (let r = 1; r <= rings; r++) {
    const rad = (r / rings) * maxR;
    ctx.strokeStyle = r % 2 === 0 ? 'rgba(226, 234, 234, 0.82)' : 'rgba(205, 214, 215, 0.65)';
    ctx.lineWidth = r > 5 ? 3.2 : 2.5;
    for (let i = 0; i < spokes; i++) {
      // Leave occasional frayed gap on outer edges for abandoned look
      if (r >= 7 && (i + r) % 5 === 0) continue;
      const a1 = (i / spokes) * (Math.PI / 2);
      const a2 = ((i + 1) / spokes) * (Math.PI / 2);
      const x1 = Math.cos(a1) * rad;
      const y1 = Math.sin(a1) * rad;
      const x2 = Math.cos(a2) * rad;
      const y2 = Math.sin(a2) * rad;
      const mx = Math.cos((a1 + a2) / 2) * rad * 0.84;
      const my = Math.sin((a1 + a2) / 2) * rad * 0.84 + 14;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildWallDecalMaterial(
  anisotropy: number,
  kind: 'blood_warning' | 'scratch_marks' | 'mold_leak'
): THREE.MeshStandardMaterial {
  const { canvas, ctx } = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  if (kind === 'blood_warning') {
    ctx.fillStyle = 'rgba(115, 14, 14, 0.78)';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RUN', 128, 72);
    ctx.font = 'bold 22px monospace';
    ctx.fillText('WARD CLOSED', 128, 114);
    for (let d = 0; d < 9; d++) {
      const dx = 48 + d * 20;
      const len = 45 + ((d * 37) % 90);
      ctx.fillStyle = 'rgba(98, 10, 10, 0.72)';
      ctx.fillRect(dx, 74, 5, len);
    }
  } else if (kind === 'scratch_marks') {
    ctx.strokeStyle = 'rgba(18, 22, 20, 0.85)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (let g = 0; g < 3; g++) {
      const ox = 36 + g * 68;
      for (let s = 0; s < 4; s++) {
        ctx.beginPath();
        ctx.moveTo(ox + s * 10, 70);
        ctx.lineTo(ox + s * 10 - 6, 175);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(ox - 8, 155);
      ctx.lineTo(ox + 42, 85);
      ctx.stroke();
    }
  } else {
    // Vertical damp rust/mold water leak from ceiling
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(20, 26, 22, 0.82)');
    grad.addColorStop(0.5, 'rgba(34, 30, 22, 0.45)');
    grad.addColorStop(1, 'rgba(20, 26, 22, 0)');
    ctx.fillStyle = grad;
    for (let i = 0; i < 8; i++) {
      const x = 18 + i * 28;
      const w = 14 + (i % 3) * 8;
      const h = 150 + ((i * 41) % 95);
      ctx.fillRect(x, 0, w, h);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = Math.min(8, Math.max(1, anisotropy));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  return new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

export function createHospitalMaterialSet(maxAnisotropy: number): HospitalMaterialSet {
  // 1. Cracked, grime-stained abandoned hospital checkerboard floor
  const fCol = makeCanvas(256, 256);
  const fRough = makeCanvas(256, 256);
  fCol.ctx.fillStyle = '#4f5449';
  fCol.ctx.fillRect(0, 0, 256, 256);
  fRough.ctx.fillStyle = '#686868';
  fRough.ctx.fillRect(0, 0, 256, 256);

  const half = 128;
  fCol.ctx.fillStyle = '#333831';
  fCol.ctx.fillRect(0, 0, half, half);
  fCol.ctx.fillRect(half, half, half, half);

  for (let i = 0; i < 480; i++) {
    const x = (i * 67) % 256;
    const y = (i * 113) % 256;
    fCol.ctx.fillStyle =
      i % 6 === 0
        ? 'rgba(72, 16, 14, 0.22)'
        : i % 3 === 0
        ? 'rgba(14, 18, 15, 0.32)'
        : 'rgba(140, 148, 130, 0.08)';
    fCol.ctx.fillRect(x, y, 4 + (i % 8), 3 + (i % 6));
    fRough.ctx.fillStyle = i % 3 === 0 ? '#c0c0c0' : '#424242';
    fRough.ctx.fillRect(x, y, 4, 4);
  }
  fCol.ctx.strokeStyle = '#1b1f1a';
  fCol.ctx.lineWidth = 4;
  fCol.ctx.strokeRect(0, 0, half, half);
  fCol.ctx.strokeRect(half, 0, half, half);
  fCol.ctx.strokeRect(0, half, half, half);
  fCol.ctx.strokeRect(half, half, half, half);

  const floorTile = new THREE.MeshStandardMaterial({
    map: finalizeTex(fCol.canvas, maxAnisotropy, 18, 16, true),
    roughnessMap: finalizeTex(fRough.canvas, maxAnisotropy, 18, 16, false),
    roughness: 0.78,
    metalness: 0.06,
  });

  // 2. Dark concrete stairwell treads
  const cCol = makeCanvas(256, 256);
  cCol.ctx.fillStyle = '#2c312e';
  cCol.ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    cCol.ctx.fillStyle = 'rgba(8,10,9,0.44)';
    cCol.ctx.fillRect(0, y, 256, 4);
  }
  const corridorTile = new THREE.MeshStandardMaterial({
    map: finalizeTex(cCol.canvas, maxAnisotropy, 4, 8, true),
    roughness: 0.72,
    metalness: 0.1,
  });

  // 3. Authentic Decaying Asylum Plaster Walls (Aged sickly sage-beige plaster + damp leaks + dark teal-slate wainscot)
  const wCol = makeCanvas(256, 256);
  const wBump = makeCanvas(256, 256);
  wCol.ctx.fillStyle = '#5e6256';
  wCol.ctx.fillRect(0, 0, 256, 256);
  wBump.ctx.fillStyle = '#808080';
  wBump.ctx.fillRect(0, 0, 256, 256);

  // Damp ceiling water stains & rust streaks
  for (let s = 0; s < 14; s++) {
    const sx = (s * 43) % 256;
    const gr = wCol.ctx.createLinearGradient(0, 0, 0, 120);
    gr.addColorStop(0, 'rgba(20, 24, 18, 0.48)');
    gr.addColorStop(1, 'rgba(20, 24, 18, 0)');
    wCol.ctx.fillStyle = gr;
    wCol.ctx.fillRect(sx, 0, 14 + (s % 12), 90 + (s % 60));
  }

  // Peeling paint patches & cracks
  for (let i = 0; i < 420; i++) {
    const x = (i * 89) % 256;
    const y = (i * 151) % 256;
    wCol.ctx.fillStyle =
      i % 7 === 0
        ? 'rgba(22, 26, 22, 0.36)'
        : i % 5 === 0
        ? 'rgba(66, 36, 22, 0.22)'
        : 'rgba(165, 170, 152, 0.08)';
    wCol.ctx.fillRect(x, y, 5 + (i % 11), 4 + (i % 8));
    wBump.ctx.fillStyle = i % 2 === 0 ? '#adadad' : '#555555';
    wBump.ctx.fillRect(x, y, 4, 4);
  }
  // Chipped institutional wainscot & dark rust molding strip
  wCol.ctx.fillStyle = '#24322e';
  wCol.ctx.fillRect(0, 192, 256, 64);
  wCol.ctx.fillStyle = '#151c1a';
  wCol.ctx.fillRect(0, 186, 256, 7);

  const wallPlaster = new THREE.MeshStandardMaterial({
    map: finalizeTex(wCol.canvas, maxAnisotropy, 7, 1, true),
    bumpMap: finalizeTex(wBump.canvas, maxAnisotropy, 7, 1, false),
    bumpScale: 0.068,
    roughness: 0.9,
    metalness: 0.04,
  });

  const wallWainscot = new THREE.MeshStandardMaterial({
    color: 0x263330,
    roughness: 0.74,
    metalness: 0.18,
  });

  // 4. Stained dark acoustic ceiling panels
  const ceCol = makeCanvas(256, 256);
  ceCol.ctx.fillStyle = '#232829';
  ceCol.ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 110; i++) {
    ceCol.ctx.fillStyle = i % 3 === 0 ? 'rgba(8,10,9,0.34)' : 'rgba(55,48,36,0.16)';
    ceCol.ctx.fillRect((i * 43) % 256, (i * 71) % 256, 14, 10);
  }
  ceCol.ctx.strokeStyle = '#141819';
  ceCol.ctx.lineWidth = 4;
  for (let g = 0; g <= 256; g += 64) {
    ceCol.ctx.beginPath();
    ceCol.ctx.moveTo(g, 0);
    ceCol.ctx.lineTo(g, 256);
    ceCol.ctx.moveTo(0, g);
    ceCol.ctx.lineTo(256, g);
    ceCol.ctx.stroke();
  }
  const ceilingAcoustic = new THREE.MeshStandardMaterial({
    map: finalizeTex(ceCol.canvas, maxAnisotropy, 14, 14, true),
    roughness: 0.94,
    metalness: 0.04,
  });

  // 5. Tarnished Medical Stainless Steel
  const stCol = makeCanvas(128, 128);
  stCol.ctx.fillStyle = '#8e99a3';
  stCol.ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    stCol.ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(10,15,24,0.16)';
    stCol.ctx.fillRect(0, y, 128, 1);
  }
  const stainlessSteel = new THREE.MeshStandardMaterial({
    map: finalizeTex(stCol.canvas, maxAnisotropy, 1, 1, true),
    roughness: 0.34,
    metalness: 0.82,
  });

  const paintedWhiteMetal = new THREE.MeshStandardMaterial({
    color: 0xa2a9a4,
    roughness: 0.6,
    metalness: 0.22,
  });

  const rustedMetal = new THREE.MeshStandardMaterial({
    color: 0x4c342b,
    roughness: 0.84,
    metalness: 0.45,
  });

  const darkRubber = new THREE.MeshStandardMaterial({
    color: 0x16191d,
    roughness: 0.92,
    metalness: 0.06,
  });

  const fabricMattress = new THREE.MeshStandardMaterial({
    color: 0xa3a69c,
    roughness: 0.92,
    metalness: 0.0,
  });

  const blanketTeal = new THREE.MeshStandardMaterial({
    color: 0x244f4b,
    roughness: 0.9,
    metalness: 0.02,
  });

  // 6. Dark worn wood desk laminate
  const wdCol = makeCanvas(128, 128);
  wdCol.ctx.fillStyle = '#473122';
  wdCol.ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 24; i++) {
    wdCol.ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.22)' : 'rgba(190,145,105,0.08)';
    wdCol.ctx.fillRect(0, i * 5, 128, 2);
  }
  const woodDesk = new THREE.MeshStandardMaterial({
    map: finalizeTex(wdCol.canvas, maxAnisotropy, 2, 1, true),
    roughness: 0.68,
    metalness: 0.04,
  });

  const cardboardMat = new THREE.MeshStandardMaterial({
    color: 0x7c6244,
    roughness: 0.94,
    metalness: 0.0,
  });

  const leatherSeat = new THREE.MeshStandardMaterial({
    color: 0x24282e,
    roughness: 0.64,
    metalness: 0.08,
  });

  const frostedGlass = new THREE.MeshPhysicalMaterial({
    color: 0x7aa3a8,
    roughness: 0.26,
    metalness: 0.08,
    clearcoat: 0.7,
    transparent: true,
    opacity: 0.46,
  });

  const securityGlass = new THREE.MeshPhysicalMaterial({
    color: 0x628e94,
    roughness: 0.18,
    metalness: 0.12,
    clearcoat: 0.85,
    transparent: true,
    opacity: 0.36,
  });

  const oxygenGreen = new THREE.MeshStandardMaterial({
    color: 0x166534,
    roughness: 0.46,
    metalness: 0.48,
  });

  const biohazardRed = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    roughness: 0.52,
    metalness: 0.14,
  });

  const hazardYellow = new THREE.MeshStandardMaterial({
    color: 0xb48216,
    roughness: 0.56,
    metalness: 0.22,
  });

  const boneMat = new THREE.MeshStandardMaterial({
    color: 0xcbc4b2,
    roughness: 0.74,
    metalness: 0.02,
  });

  const deadFoliageMat = new THREE.MeshStandardMaterial({
    color: 0x453e29,
    roughness: 0.94,
    metalness: 0.0,
  });

  const ecgCol = makeCanvas(128, 128);
  ecgCol.ctx.fillStyle = '#041016';
  ecgCol.ctx.fillRect(0, 0, 128, 128);
  ecgCol.ctx.strokeStyle = '#22c55e';
  ecgCol.ctx.lineWidth = 3;
  ecgCol.ctx.beginPath();
  ecgCol.ctx.moveTo(0, 68);
  ecgCol.ctx.lineTo(30, 68);
  ecgCol.ctx.lineTo(42, 34);
  ecgCol.ctx.lineTo(52, 96);
  ecgCol.ctx.lineTo(64, 58);
  ecgCol.ctx.lineTo(74, 68);
  ecgCol.ctx.lineTo(128, 68);
  ecgCol.ctx.stroke();
  ecgCol.ctx.fillStyle = '#38bdf8';
  ecgCol.ctx.font = 'bold 18px monospace';
  ecgCol.ctx.fillText('00 BPM', 12, 26);

  const ecgScreen = new THREE.MeshStandardMaterial({
    map: finalizeTex(ecgCol.canvas, maxAnisotropy, 1, 1, true),
    emissive: 0x10b981,
    emissiveIntensity: 0.48,
    roughness: 0.25,
  });

  const xrayFilm = new THREE.MeshStandardMaterial({
    map: buildPosterMaterial(maxAnisotropy, '#091926', '#38bdf8', 'PATIENT #404', 'CHEST X-RAY', true).map,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.52,
    roughness: 0.22,
  });

  const salineLiquid = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.16,
    roughness: 0.2,
    transparent: true,
    opacity: 0.76,
  });

  const cobwebMat = new THREE.MeshStandardMaterial({
    map: buildCobwebTexture(maxAnisotropy),
    color: 0xd8e0df,
    transparent: true,
    opacity: 0.88,
    alphaTest: 0.04,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.95,
  });

  const posterMats = [
    buildPosterMaterial(maxAnisotropy, '#231f1e', '#b91c1c', 'QUARANTINE', 'NO ENTRY · WARD 04'),
    buildPosterMaterial(maxAnisotropy, '#1b2226', '#d97706', 'BIOHAZARD', 'CONTAMINATION ZONE'),
    buildPosterMaterial(maxAnisotropy, '#1f1c1d', '#dc2626', 'SILENCE', 'LOCKDOWN IN EFFECT'),
    buildPosterMaterial(maxAnisotropy, '#091926', '#38bdf8', 'PATIENT #404', 'CHEST X-RAY', true),
  ];

  const decalMats = [
    buildWallDecalMaterial(maxAnisotropy, 'blood_warning'),
    buildWallDecalMaterial(maxAnisotropy, 'scratch_marks'),
    buildWallDecalMaterial(maxAnisotropy, 'mold_leak'),
  ];

  const allMats: THREE.Material[] = [
    floorTile,
    corridorTile,
    wallPlaster,
    wallWainscot,
    ceilingAcoustic,
    stainlessSteel,
    paintedWhiteMetal,
    rustedMetal,
    darkRubber,
    fabricMattress,
    blanketTeal,
    woodDesk,
    cardboardMat,
    leatherSeat,
    frostedGlass,
    securityGlass,
    oxygenGreen,
    biohazardRed,
    hazardYellow,
    boneMat,
    deadFoliageMat,
    ecgScreen,
    xrayFilm,
    salineLiquid,
    cobwebMat,
    ...posterMats,
    ...decalMats,
  ];

  return {
    floorTile,
    corridorTile,
    wallPlaster,
    wallWainscot,
    ceilingAcoustic,
    stainlessSteel,
    paintedWhiteMetal,
    rustedMetal,
    darkRubber,
    fabricMattress,
    blanketTeal,
    woodDesk,
    cardboardMat,
    leatherSeat,
    frostedGlass,
    securityGlass,
    oxygenGreen,
    biohazardRed,
    hazardYellow,
    boneMat,
    deadFoliageMat,
    ecgScreen,
    xrayFilm,
    salineLiquid,
    cobwebMat,
    posterMats,
    decalMats,
    dispose: () => {
      for (const m of allMats) {
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.roughnessMap?.dispose();
        std.bumpMap?.dispose();
        m.dispose();
      }
    },
  };
}

function addPart(
  group: THREE.Group,
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  castShadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geom, mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

/**
 * Builds any of the 30 detailed multi-part 3D hospital props centered at (0, 0, 0) ground plane.
 * Uniformly scaled ~1.82x so every prop matches the ~3.1u tall Roblox character at real human proportions!
 */
export function buildHospitalPropMesh(
  kind: HospitalPropKind,
  mats: HospitalMaterialSet,
  enableShadows = true
): THREE.Group {
  const g = new THREE.Group();
  const cs = enableShadows;

  if (kind === 'hospital_bed') {
    const wheelG = new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10);
    for (const wx of [-0.55, 0.55]) {
      for (const wz of [-0.98, 0.98]) {
        addPart(g, wheelG, mats.darkRubber, wx, 0.08, wz, 0, 0, Math.PI / 2, cs);
      }
    }
    const legG = new THREE.CylinderGeometry(0.035, 0.035, 0.45, 8);
    for (const lx of [-0.55, 0.55]) {
      for (const lz of [-0.98, 0.98]) {
        addPart(g, legG, mats.stainlessSteel, lx, 0.3, lz, 0, 0, 0, cs);
      }
    }
    addPart(g, new THREE.BoxGeometry(1.22, 0.12, 2.15), mats.paintedWhiteMetal, 0, 0.52, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(1.12, 0.18, 1.98), mats.fabricMattress, 0, 0.67, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(1.16, 0.07, 1.15), mats.blanketTeal, 0, 0.74, 0.38, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.65, 0.12, 0.36), mats.fabricMattress, 0, 0.8, -0.72, 0.12, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(1.26, 0.65, 0.08), mats.paintedWhiteMetal, 0, 0.85, -1.04, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(1.26, 0.45, 0.07), mats.paintedWhiteMetal, 0, 0.72, 1.04, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.04, 0.24, 1.1), mats.stainlessSteel, -0.61, 0.86, -0.1, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.04, 0.24, 1.1), mats.stainlessSteel, 0.61, 0.86, -0.1, 0, 0, 0, false);
  } else if (kind === 'wheelchair') {
    const bigWheelG = new THREE.TorusGeometry(0.32, 0.035, 8, 18);
    addPart(g, bigWheelG, mats.darkRubber, -0.38, 0.34, -0.06, 0, Math.PI / 2, 0, cs);
    addPart(g, bigWheelG, mats.darkRubber, 0.38, 0.34, -0.06, 0, Math.PI / 2, 0, cs);
    const rimG = new THREE.TorusGeometry(0.24, 0.015, 6, 16);
    addPart(g, rimG, mats.stainlessSteel, -0.4, 0.34, -0.06, 0, Math.PI / 2, 0, false);
    addPart(g, rimG, mats.stainlessSteel, 0.4, 0.34, -0.06, 0, Math.PI / 2, 0, false);
    const frontWheelG = new THREE.CylinderGeometry(0.11, 0.11, 0.04, 10);
    addPart(g, frontWheelG, mats.darkRubber, -0.28, 0.11, 0.35, 0, 0, Math.PI / 2, false);
    addPart(g, frontWheelG, mats.darkRubber, 0.28, 0.11, 0.35, 0, 0, Math.PI / 2, false);
    addPart(g, new THREE.BoxGeometry(0.58, 0.08, 0.54), mats.leatherSeat, 0, 0.48, 0.02, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.58, 0.52, 0.07), mats.leatherSeat, 0, 0.78, -0.24, -0.12, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.05, 0.05, 0.5), mats.stainlessSteel, -0.31, 0.66, 0.02, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.05, 0.05, 0.5), mats.stainlessSteel, 0.31, 0.66, 0.02, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.42, 0.04, 0.18), mats.stainlessSteel, 0, 0.24, 0.42, 0.2, 0, 0, false);
  } else if (kind === 'iv_stand') {
    addPart(g, new THREE.BoxGeometry(0.54, 0.04, 0.05), mats.stainlessSteel, 0, 0.07, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.05, 0.04, 0.54), mats.stainlessSteel, 0, 0.07, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.024, 0.032, 1.95, 10), mats.stainlessSteel, 0, 1.05, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.38, 0.03, 0.03), mats.stainlessSteel, 0, 2.02, 0, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.14, 0.24, 0.07), mats.salineLiquid, -0.14, 1.82, 0, 0, 0, 0, false);
    addPart(g, new THREE.CylinderGeometry(0.04, 0.04, 0.16, 8), mats.paintedWhiteMetal, 0.14, 1.84, 0, 0, 0, 0, false);
  } else if (kind === 'medicine_cabinet') {
    addPart(g, new THREE.BoxGeometry(1.45, 2.25, 0.56), mats.paintedWhiteMetal, 0, 1.15, -0.05, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(1.32, 1.12, 0.04), mats.frostedGlass, 0, 1.56, 0.24, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(1.3, 0.04, 0.42), mats.stainlessSteel, 0, 1.25, 0, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(1.3, 0.04, 0.42), mats.stainlessSteel, 0, 1.65, 0, 0, 0, 0, false);
    const botG = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 8);
    addPart(g, botG, mats.salineLiquid, -0.35, 1.36, 0.08, 0, 0, 0, false);
    addPart(g, botG, mats.biohazardRed, -0.1, 1.36, 0.08, 0, 0, 0, false);
    addPart(g, botG, mats.oxygenGreen, 0.22, 1.76, 0.08, 0, 0, 0, false);
    addPart(g, botG, mats.salineLiquid, -0.24, 1.76, 0.08, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(1.32, 0.85, 0.05), mats.stainlessSteel, 0, 0.5, 0.23, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.04, 0.22, 0.04), mats.darkRubber, -0.1, 1.48, 0.28, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.04, 0.22, 0.04), mats.darkRubber, 0.1, 1.48, 0.28, 0, 0, 0, false);
  } else if (kind === 'ecg_monitor') {
    addPart(g, new THREE.BoxGeometry(0.62, 0.08, 0.58), mats.paintedWhiteMetal, 0, 0.12, 0, 0, 0, 0, cs);
    const caster = new THREE.CylinderGeometry(0.06, 0.06, 0.05, 8);
    for (const cx of [-0.24, 0.24]) {
      for (const cz of [-0.22, 0.22]) {
        addPart(g, caster, mats.darkRubber, cx, 0.06, cz, 0, 0, Math.PI / 2, false);
      }
    }
    addPart(g, new THREE.CylinderGeometry(0.04, 0.05, 0.92, 10), mats.stainlessSteel, 0, 0.6, -0.08, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.56, 0.08, 0.44), mats.paintedWhiteMetal, 0, 1.02, 0.02, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.54, 0.42, 0.26), mats.paintedWhiteMetal, 0, 1.32, -0.02, -0.15, 0, 0, cs);
    addPart(g, new THREE.PlaneGeometry(0.44, 0.32), mats.ecgScreen, 0, 1.32, 0.12, -0.15, 0, 0, false);
  } else if (kind === 'oxygen_tank') {
    addPart(g, new THREE.BoxGeometry(0.42, 0.05, 0.42), mats.darkRubber, 0, 0.06, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.16, 0.16, 1.15, 14), mats.oxygenGreen, 0, 0.66, 0, 0, 0, 0, cs);
    addPart(g, new THREE.SphereGeometry(0.16, 12, 8), mats.oxygenGreen, 0, 1.24, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.045, 0.045, 0.16, 8), mats.stainlessSteel, 0, 1.44, 0, 0, 0, 0, false);
    addPart(g, new THREE.CylinderGeometry(0.07, 0.07, 0.04, 10), mats.biohazardRed, 0.06, 1.46, 0.06, Math.PI / 2, 0, 0, false);
  } else if (kind === 'surgery_table') {
    addPart(g, new THREE.BoxGeometry(0.95, 0.12, 1.35), mats.stainlessSteel, 0, 0.06, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.24, 0.3, 0.68, 12), mats.stainlessSteel, 0, 0.44, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.84, 0.1, 2.05), mats.stainlessSteel, 0, 0.82, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.76, 0.12, 1.95), mats.darkRubber, 0, 0.93, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.45, 0.06, 0.2), mats.leatherSeat, -0.58, 0.88, -0.25, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.45, 0.06, 0.2), mats.leatherSeat, 0.58, 0.88, -0.25, 0, 0, 0, false);
  } else if (kind === 'office_chair') {
    addPart(g, new THREE.BoxGeometry(0.58, 0.04, 0.07), mats.darkRubber, 0, 0.07, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.07, 0.04, 0.58), mats.darkRubber, 0, 0.07, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.04, 0.045, 0.38, 8), mats.stainlessSteel, 0, 0.26, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.56, 0.09, 0.54), mats.leatherSeat, 0, 0.48, 0.02, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.52, 0.56, 0.08), mats.leatherSeat, 0, 0.8, -0.22, -0.08, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.06, 0.18, 0.34), mats.darkRubber, -0.29, 0.62, 0.02, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.06, 0.18, 0.34), mats.darkRubber, 0.29, 0.62, 0.02, 0, 0, 0, false);
  } else if (kind === 'reception_desk') {
    addPart(g, new THREE.BoxGeometry(2.3, 0.92, 0.92), mats.woodDesk, 0, 0.46, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(2.42, 0.08, 1.04), mats.paintedWhiteMetal, 0, 0.96, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(2.38, 0.22, 0.34), mats.paintedWhiteMetal, 0, 1.1, 0.32, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.48, 0.32, 0.04), mats.darkRubber, -0.45, 1.18, -0.08, 0, 0, 0, false);
    addPart(g, new THREE.PlaneGeometry(0.42, 0.26), mats.ecgScreen, -0.45, 1.18, -0.055, 0, 0, 0, false);
  } else if (kind === 'waiting_bench') {
    addPart(g, new THREE.BoxGeometry(1.95, 0.08, 0.54), mats.leatherSeat, 0, 0.44, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(1.95, 0.42, 0.07), mats.leatherSeat, 0, 0.72, -0.23, -0.1, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.08, 0.42, 0.48), mats.stainlessSteel, -0.82, 0.21, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.08, 0.42, 0.48), mats.stainlessSteel, 0.82, 0.21, 0, 0, 0, 0, cs);
  } else if (kind === 'stretcher') {
    const legG = new THREE.BoxGeometry(0.05, 0.62, 0.05);
    addPart(g, legG, mats.stainlessSteel, -0.38, 0.34, -0.7, 0.2, 0, 0, cs);
    addPart(g, legG, mats.stainlessSteel, 0.38, 0.34, -0.7, 0.2, 0, 0, cs);
    addPart(g, legG, mats.stainlessSteel, -0.38, 0.34, 0.7, -0.2, 0, 0, cs);
    addPart(g, legG, mats.stainlessSteel, 0.38, 0.34, 0.7, -0.2, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.86, 0.08, 1.95), mats.stainlessSteel, 0, 0.68, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.8, 0.14, 1.88), mats.blanketTeal, 0, 0.78, 0, 0, 0, 0, cs);
  } else if (kind === 'biohazard_bin') {
    addPart(g, new THREE.BoxGeometry(0.56, 0.85, 0.48), mats.biohazardRed, 0, 0.44, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.6, 0.1, 0.52), mats.darkRubber, 0, 0.9, -0.02, -0.08, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.32, 0.12, 0.03), mats.hazardYellow, 0, 0.52, 0.245, 0, 0, 0, false);
  } else if (kind === 'privacy_screen') {
    // 3-panel folding medical room divider on rolling feet
    for (const px of [-0.62, 0, 0.62]) {
      const ang = px < 0 ? 0.24 : px > 0 ? -0.24 : 0;
      const frame = addPart(g, new THREE.BoxGeometry(0.58, 1.72, 0.04), mats.stainlessSteel, px, 0.98, Math.abs(px) * 0.12, 0, ang, 0, cs);
      frame.castShadow = cs;
      addPart(g, new THREE.BoxGeometry(0.5, 1.48, 0.05), mats.blanketTeal, px, 1.0, Math.abs(px) * 0.12, 0, ang, 0, cs);
      addPart(g, new THREE.BoxGeometry(0.06, 0.05, 0.36), mats.darkRubber, px, 0.04, Math.abs(px) * 0.12, 0, ang, 0, false);
    }
  } else if (kind === 'xray_lightbox') {
    addPart(g, new THREE.BoxGeometry(0.76, 0.08, 0.62), mats.darkRubber, 0, 0.06, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.1, 1.72, 0.1), mats.stainlessSteel, -0.34, 0.92, -0.1, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.1, 1.72, 0.1), mats.stainlessSteel, 0.34, 0.92, -0.1, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.95, 1.08, 0.12), mats.paintedWhiteMetal, 0, 1.38, 0, 0, 0, 0, cs);
    addPart(g, new THREE.PlaneGeometry(0.8, 0.92), mats.xrayFilm, 0, 1.38, 0.068, 0, 0, 0, false);
  } else if (kind === 'morgue_fridge') {
    addPart(g, new THREE.BoxGeometry(1.55, 2.22, 1.02), mats.stainlessSteel, 0, 1.11, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(1.6, 0.12, 1.06), mats.rustedMetal, 0, 2.16, 0, 0, 0, 0, cs);
    for (const dx of [-0.37, 0.37]) {
      for (const dy of [0.68, 1.56]) {
        addPart(g, new THREE.BoxGeometry(0.64, 0.74, 0.05), mats.paintedWhiteMetal, dx, dy, 0.52, 0, 0, 0, cs);
        addPart(g, new THREE.BoxGeometry(0.24, 0.05, 0.06), mats.darkRubber, dx, dy + 0.08, 0.56, 0, 0, 0, false);
      }
    }
  } else if (kind === 'autopsy_table') {
    addPart(g, new THREE.CylinderGeometry(0.26, 0.34, 0.78, 12), mats.stainlessSteel, 0, 0.4, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.96, 0.14, 2.12), mats.stainlessSteel, 0, 0.85, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.84, 0.04, 1.92), mats.rustedMetal, 0, 0.92, 0, 0, 0, 0, false);
    addPart(g, new THREE.CylinderGeometry(0.03, 0.03, 0.44, 8), mats.stainlessSteel, 0, 1.12, -0.92, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.05, 0.05, 0.24), mats.stainlessSteel, 0, 1.32, -0.82, 0.35, 0, 0, false);
  } else if (kind === 'defibrillator_cart') {
    addPart(g, new THREE.BoxGeometry(0.84, 1.02, 0.58), mats.biohazardRed, 0, 0.56, 0, 0, 0, 0, cs);
    for (const dy of [0.28, 0.5, 0.72, 0.9]) {
      addPart(g, new THREE.BoxGeometry(0.74, 0.14, 0.04), mats.paintedWhiteMetal, 0, dy, 0.3, 0, 0, 0, false);
    }
    addPart(g, new THREE.BoxGeometry(0.48, 0.32, 0.28), mats.darkRubber, -0.1, 1.24, -0.04, 0, 0, 0, cs);
    addPart(g, new THREE.PlaneGeometry(0.36, 0.22), mats.ecgScreen, -0.1, 1.24, 0.11, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.16, 0.12, 0.22), mats.hazardYellow, 0.26, 1.14, 0.06, 0, 0, 0, false);
  } else if (kind === 'supply_crate') {
    addPart(g, new THREE.BoxGeometry(0.72, 0.56, 0.62), mats.cardboardMat, -0.06, 0.28, 0, 0, 0.08, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.56, 0.44, 0.5), mats.cardboardMat, 0.08, 0.78, 0.02, 0, -0.22, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.22, 0.06, 0.02), mats.biohazardRed, -0.06, 0.32, 0.32, 0, 0.08, 0, false);
    addPart(g, new THREE.BoxGeometry(0.06, 0.22, 0.02), mats.biohazardRed, -0.06, 0.32, 0.32, 0, 0.08, 0, false);
  } else if (kind === 'laundry_cart') {
    addPart(g, new THREE.BoxGeometry(0.86, 0.08, 0.64), mats.stainlessSteel, 0, 0.14, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.82, 0.92, 0.58), mats.fabricMattress, 0, 0.64, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.88, 0.06, 0.66), mats.stainlessSteel, 0, 1.12, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.72, 0.12, 0.48), mats.blanketTeal, 0.04, 1.13, 0, 0.1, 0.2, 0, false);
  } else if (kind === 'vending_machine') {
    addPart(g, new THREE.BoxGeometry(1.12, 2.16, 0.88), mats.rustedMetal, 0, 1.08, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.76, 1.25, 0.05), mats.frostedGlass, -0.1, 1.32, 0.43, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.22, 0.35, 0.05), mats.hazardYellow, 0.4, 1.2, 0.43, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.82, 0.28, 0.06), mats.darkRubber, -0.08, 0.34, 0.43, 0, 0, 0, false);
  } else if (kind === 'water_cooler') {
    addPart(g, new THREE.BoxGeometry(0.42, 0.95, 0.42), mats.paintedWhiteMetal, 0, 0.48, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.18, 0.18, 0.48, 12), mats.salineLiquid, 0, 1.2, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.18, 0.08, 0.08), mats.biohazardRed, -0.08, 0.8, 0.22, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.18, 0.08, 0.08), mats.salineLiquid, 0.08, 0.8, 0.22, 0, 0, 0, false);
  } else if (kind === 'filing_cabinet') {
    addPart(g, new THREE.BoxGeometry(0.58, 1.62, 0.64), mats.rustedMetal, 0, 0.81, 0, 0, 0, 0, cs);
    for (const dy of [0.24, 0.6, 0.96, 1.34]) {
      addPart(g, new THREE.BoxGeometry(0.5, 0.3, 0.04), mats.paintedWhiteMetal, 0, dy, 0.32, 0, 0, 0, false);
      addPart(g, new THREE.BoxGeometry(0.18, 0.04, 0.05), mats.darkRubber, 0, dy + 0.02, 0.35, 0, 0, 0, false);
    }
  } else if (kind === 'patient_locker') {
    addPart(g, new THREE.BoxGeometry(0.92, 2.08, 0.56), mats.wallWainscot, 0, 1.04, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.4, 1.92, 0.04), mats.paintedWhiteMetal, -0.22, 1.04, 0.28, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.4, 1.92, 0.04), mats.paintedWhiteMetal, 0.22, 1.04, 0.28, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.05, 0.2, 0.04), mats.darkRubber, -0.07, 1.05, 0.31, 0, 0, 0, false);
    addPart(g, new THREE.BoxGeometry(0.05, 0.2, 0.04), mats.darkRubber, 0.07, 1.05, 0.31, 0, 0, 0, false);
  } else if (kind === 'nightstand') {
    addPart(g, new THREE.BoxGeometry(0.56, 0.78, 0.52), mats.woodDesk, 0, 0.42, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.48, 0.2, 0.04), mats.paintedWhiteMetal, 0, 0.64, 0.26, 0, 0, 0, false);
    addPart(g, new THREE.CylinderGeometry(0.06, 0.09, 0.2, 8), mats.stainlessSteel, 0.1, 0.9, -0.05, 0, 0, 0, false);
    addPart(g, new THREE.ConeGeometry(0.14, 0.16, 10), mats.fabricMattress, 0.1, 1.02, -0.05, 0, 0, 0, false);
  } else if (kind === 'washbasin') {
    addPart(g, new THREE.BoxGeometry(0.76, 0.24, 0.54), mats.fabricMattress, 0, 0.86, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.1, 0.13, 0.76, 10), mats.fabricMattress, 0, 0.38, -0.06, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.74, 0.68, 0.06), mats.frostedGlass, 0, 1.38, -0.22, 0, 0, 0, false);
    addPart(g, new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), mats.stainlessSteel, 0, 1.06, -0.18, 0.4, 0, 0, false);
  } else if (kind === 'biohazard_barrel') {
    addPart(g, new THREE.CylinderGeometry(0.36, 0.36, 1.15, 16), mats.hazardYellow, 0, 0.58, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.38, 0.38, 0.12, 16), mats.biohazardRed, 0, 0.62, 0, 0, 0, 0, false);
    addPart(g, new THREE.CylinderGeometry(0.38, 0.38, 0.08, 16), mats.darkRubber, 0, 1.16, 0, 0, 0, 0, false);
  } else if (kind === 'fire_extinguisher') {
    addPart(g, new THREE.BoxGeometry(0.34, 0.06, 0.34), mats.darkRubber, 0, 0.03, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.13, 0.13, 0.76, 12), mats.biohazardRed, 0, 0.44, 0, 0, 0, 0, cs);
    addPart(g, new THREE.SphereGeometry(0.13, 10, 8), mats.biohazardRed, 0, 0.82, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.18, 0.08, 0.08), mats.darkRubber, 0, 0.96, 0, 0, 0, 0, false);
  } else if (kind === 'mop_bucket') {
    addPart(g, new THREE.BoxGeometry(0.46, 0.46, 0.42), mats.hazardYellow, 0, 0.27, 0, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.34, 0.24, 0.24), mats.darkRubber, 0, 0.56, -0.08, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.025, 0.025, 1.32, 8), mats.woodDesk, 0.06, 0.82, 0.08, -0.18, 0, 0.1, cs);
  } else if (kind === 'skeleton_stand') {
    addPart(g, new THREE.CylinderGeometry(0.28, 0.28, 0.06, 12), mats.darkRubber, 0, 0.04, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.028, 0.032, 1.48, 8), mats.stainlessSteel, 0, 0.78, -0.1, 0, 0, 0, cs);
    // Spine, ribcage, pelvis, arms, skull
    addPart(g, new THREE.BoxGeometry(0.32, 0.16, 0.2), mats.boneMat, 0, 0.86, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.045, 0.045, 0.62, 8), mats.boneMat, 0, 1.15, -0.02, 0, 0, 0, cs);
    addPart(g, new THREE.BoxGeometry(0.36, 0.34, 0.22), mats.boneMat, 0, 1.24, 0.02, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.035, 0.035, 0.54, 8), mats.boneMat, -0.24, 1.12, 0.02, 0, 0, 0.12, cs);
    addPart(g, new THREE.CylinderGeometry(0.035, 0.035, 0.54, 8), mats.boneMat, 0.24, 1.12, 0.02, 0, 0, -0.12, cs);
    addPart(g, new THREE.SphereGeometry(0.16, 12, 10), mats.boneMat, 0, 1.66, 0.04, 0, 0, 0, cs);
  } else {
    // dead_plant
    addPart(g, new THREE.CylinderGeometry(0.26, 0.18, 0.44, 12), mats.rustedMetal, 0, 0.22, 0, 0, 0, 0, cs);
    addPart(g, new THREE.CylinderGeometry(0.04, 0.06, 0.86, 8), mats.woodDesk, 0, 0.72, 0, 0, 0, 0.06, cs);
    for (let b = 0; b < 5; b++) {
      const ang = (b / 5) * Math.PI * 2;
      addPart(
        g,
        new THREE.ConeGeometry(0.22, 0.48, 6),
        mats.deadFoliageMat,
        Math.cos(ang) * 0.18,
        1.06 + (b % 2) * 0.14,
        Math.sin(ang) * 0.18,
        0.5,
        ang,
        0.4,
        cs
      );
    }
  }

  g.scale.setScalar(1.82);
  return g;
}

/**
 * Creates a clearly visible, dusty 3D corner/doorway cobweb (crossed alpha-textured planes).
 */
export function createCobwebMesh(mats: HospitalMaterialSet, size = 3.6): THREE.Group {
  const grp = new THREE.Group();
  const geom = new THREE.PlaneGeometry(size, size);
  // Shift geometry so top-left corner sits at origin (0, 0, 0), hanging down (+X, -Y)
  geom.translate(size / 2, -size / 2, 0);

  const webA = new THREE.Mesh(geom, mats.cobwebMat);
  webA.rotation.y = Math.PI / 4;
  grp.add(webA);

  const webB = new THREE.Mesh(geom, mats.cobwebMat);
  webB.rotation.y = Math.PI / 4;
  webB.rotation.x = 0.28;
  webB.position.z = 0.08;
  grp.add(webB);

  return grp;
}

/**
 * Creates a wall horror graffiti / blood stain / water leak decal plane.
 */
export function createDecayDecalMesh(
  mats: HospitalMaterialSet,
  variantIndex: number,
  w = 2.6,
  h = 2.4
): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    mats.decalMats[variantIndex % mats.decalMats.length]
  );
  return m;
}

/**
 * Creates a framed weathered horror hospital poster or X-ray board.
 */
export function createHorrorPosterMesh(
  mats: HospitalMaterialSet,
  variantIndex: number,
  w = 1.85,
  h = 2.35
): THREE.Group {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.14, 0.06), mats.darkRubber);
  g.add(frame);
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    mats.posterMats[variantIndex % mats.posterMats.length]
  );
  sheet.position.z = 0.038;
  g.add(sheet);
  return g;
}
