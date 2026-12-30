import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfScanFilter = 'original' | 'magic' | 'bw' | 'contrast' | 'grayscale';

export interface PdfTextRegion {
  id: string;
  text: string;
  originalText: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  fontSizePct: number;
  fontFamily?: 'sans' | 'serif' | 'mono';
  align?: 'left' | 'center' | 'right';
  color: string;
  bgColor: string;
  bold?: boolean;
  italic?: boolean;
  deleted?: boolean;
  modified?: boolean;
  source: 'pdf' | 'ocr' | 'detected' | 'manual';
}

export interface PdfWhiteoutRect {
  id: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  color: string;
}

export interface PdfBrushStroke {
  id: string;
  mode: 'pen' | 'highlighter' | 'eraser';
  color: string;
  widthPct: number;
  points: Array<{ xPct: number; yPct: number }>;
}

export interface PdfShapeAnnotation {
  id: string;
  kind: 'rect' | 'circle' | 'arrow' | 'check' | 'cross';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  color: string;
  strokeWidthPct?: number;
}

export interface PdfSignatureStamp {
  id: string;
  dataUrl: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface PdfPageItem {
  id: string;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  filter: PdfScanFilter;
  brightness: number; // -40 to 40
  contrast: number; // -40 to 60
  rawDataUrl: string;
  filteredDataUrl: string;
  textRegions: PdfTextRegion[];
  whiteouts: PdfWhiteoutRect[];
  strokes: PdfBrushStroke[];
  shapes?: PdfShapeAnnotation[];
  signatures: PdfSignatureStamp[];
}

export interface SavedPdfDocument {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pageCount: number;
  thumbnailUrl: string;
  pages: PdfPageItem[];
}

export interface CropPctRect {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface PdfExportOptions {
  watermarkText?: string;
  showPageNumbers?: boolean;
}

function makeUid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export async function renderFilteredPageImage(params: {
  rawDataUrl: string;
  filter: PdfScanFilter;
  rotation: 0 | 90 | 180 | 270;
  brightness: number;
  contrast: number;
  crop?: CropPctRect;
  maxSide?: number;
}): Promise<{ dataUrl: string; width: number; height: number; croppedRawDataUrl?: string }> {
  const img = await loadImageElement(params.rawDataUrl);
  const srcW = img.naturalWidth || img.width || 1240;
  const srcH = img.naturalHeight || img.height || 1754;

  const rotRad = (params.rotation * Math.PI) / 180;
  const rotW = params.rotation === 90 || params.rotation === 270 ? srcH : srcW;
  const rotH = params.rotation === 90 || params.rotation === 270 ? srcW : srcH;

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = rotW;
  baseCanvas.height = rotH;
  const baseCtx = baseCanvas.getContext('2d');
  if (!baseCtx) throw new Error('Canvas unavailable');

  baseCtx.save();
  baseCtx.translate(rotW / 2, rotH / 2);
  baseCtx.rotate(rotRad);
  baseCtx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  baseCtx.restore();

  let cropX = 0;
  let cropY = 0;
  let cropW = rotW;
  let cropH = rotH;
  if (params.crop) {
    cropX = Math.max(0, Math.round((params.crop.xPct / 100) * rotW));
    cropY = Math.max(0, Math.round((params.crop.yPct / 100) * rotH));
    cropW = Math.max(40, Math.round((params.crop.wPct / 100) * rotW));
    cropH = Math.max(40, Math.round((params.crop.hPct / 100) * rotH));
    if (cropX + cropW > rotW) cropW = rotW - cropX;
    if (cropY + cropH > rotH) cropH = rotH - cropY;
  }

  const maxSide = params.maxSide || 1650;
  const scale = Math.min(1, maxSide / Math.max(cropW, cropH));
  const outW = Math.max(120, Math.round(cropW * scale));
  const outH = Math.max(120, Math.round(cropH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(baseCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

  let croppedRawDataUrl: string | undefined;
  if (params.crop) {
    croppedRawDataUrl = outCanvas.toDataURL('image/jpeg', 0.92);
  }

  const needsPixelPass =
    params.filter !== 'original' || params.brightness !== 0 || params.contrast !== 0;

  if (needsPixelPass) {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const d = imgData.data;

    let effContrast = params.contrast;
    let effBrightness = params.brightness;
    if (params.filter === 'magic') {
      effContrast += 32;
      effBrightness += 16;
    } else if (params.filter === 'contrast') {
      effContrast += 44;
      effBrightness += 8;
    } else if (params.filter === 'bw') {
      effContrast += 52;
      effBrightness += 18;
    }

    const factor = (259 * (effContrast + 255)) / (255 * (259 - Math.min(250, effContrast)));

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      if (params.filter === 'grayscale' || params.filter === 'bw') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = lum;
        g = lum;
        b = lum;
      }

      if (effContrast !== 0 || effBrightness !== 0) {
        r = factor * (r - 128) + 128 + effBrightness;
        g = factor * (g - 128) + 128 + effBrightness;
        b = factor * (b - 128) + 128 + effBrightness;
      }

      if (params.filter === 'magic') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 188) {
          r = Math.min(255, r + (255 - r) * 0.65);
          g = Math.min(255, g + (255 - g) * 0.65);
          b = Math.min(255, b + (255 - b) * 0.65);
        } else if (lum < 95) {
          r *= 0.78;
          g *= 0.78;
          b *= 0.78;
        }
      } else if (params.filter === 'bw') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const bin = lum > 152 ? 255 : lum < 96 ? 18 : Math.round((lum - 96) * 4.2);
        r = bin;
        g = bin;
        b = bin;
      }

      d[i] = Math.max(0, Math.min(255, r));
      d[i + 1] = Math.max(0, Math.min(255, g));
      d[i + 2] = Math.max(0, Math.min(255, b));
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return {
    dataUrl: outCanvas.toDataURL('image/jpeg', 0.9),
    width: outW,
    height: outH,
    croppedRawDataUrl,
  };
}

export async function samplePaperColorAtRegion(
  dataUrl: string,
  xPct: number,
  yPct: number,
  wPct: number,
  hPct: number
): Promise<string> {
  try {
    const img = await loadImageElement(dataUrl);
    const canvas = document.createElement('canvas');
    const cw = Math.min(600, img.naturalWidth || 600);
    const ch = Math.min(850, img.naturalHeight || 850);
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '#FFFFFF';
    ctx.drawImage(img, 0, 0, cw, ch);

    const pxX = Math.max(1, Math.min(cw - 2, Math.round((xPct / 100) * cw)));
    const pxY = Math.max(1, Math.min(ch - 2, Math.round((yPct / 100) * ch)));
    const pxW = Math.max(2, Math.round((wPct / 100) * cw));
    const pxH = Math.max(2, Math.round((hPct / 100) * ch));

    const probePoints = [
      [Math.max(0, pxX - 2), pxY],
      [Math.min(cw - 1, pxX + pxW + 2), pxY],
      [pxX + Math.floor(pxW / 2), Math.max(0, pxY - 2)],
      [pxX + Math.floor(pxW / 2), Math.min(ch - 1, pxY + pxH + 2)],
    ];

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let bestScore = -1;
    let bestRgb: [number, number, number] = [255, 255, 255];

    for (const [sx, sy] of probePoints) {
      const p = ctx.getImageData(sx, sy, 1, 1).data;
      const lum = 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
      rSum += p[0];
      gSum += p[1];
      bSum += p[2];
      if (lum > bestScore) {
        bestScore = lum;
        bestRgb = [p[0], p[1], p[2]];
      }
    }

    const avgLum = 0.299 * (rSum / 4) + 0.587 * (gSum / 4) + 0.114 * (bSum / 4);
    const chosen =
      avgLum > 195 ? [Math.round(rSum / 4), Math.round(gSum / 4), Math.round(bSum / 4)] : bestRgb;
    return `#${chosen.map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return '#FFFFFF';
  }
}

/**
 * Fast 100% offline canvas line-block detector for photographed pages / screenshots.
 * Finds horizontal text bands using local ink-contrast projection so any line can be
 * clicked immediately to cut or overwrite—even without server OCR.
 */
export async function detectImageTextLinesClient(dataUrl: string): Promise<PdfTextRegion[]> {
  try {
    const img = await loadImageElement(dataUrl);
    const cw = 420;
    const ch = Math.max(240, Math.round(((img.naturalHeight || 1600) / (img.naturalWidth || 1200)) * cw));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, cw, ch);

    const imgData = ctx.getImageData(0, 0, cw, ch).data;
    // Compute horizontal ink row counts relative to local paper brightness
    const rowInkCounts = new Int32Array(ch);
    const lumGrid = new Uint8Array(cw * ch);
    let totalLum = 0;

    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const idx = (y * cw + x) * 4;
        const lum = Math.round(0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2]);
        lumGrid[y * cw + x] = lum;
        totalLum += lum;
      }
    }

    const avgLum = totalLum / (cw * ch);
    const darkThreshold = Math.max(45, Math.min(185, avgLum - 38));

    for (let y = 4; y < ch - 4; y++) {
      let ink = 0;
      for (let x = 6; x < cw - 6; x++) {
        if (lumGrid[y * cw + x] < darkThreshold) {
          ink++;
        }
      }
      rowInkCounts[y] = ink;
    }

    // Group consecutive ink rows into line bands
    const bands: Array<{ y1: number; y2: number }> = [];
    let startY = -1;
    let gapRows = 0;
    for (let y = 4; y < ch - 4; y++) {
      if (rowInkCounts[y] >= 4) {
        if (startY === -1) startY = y;
        gapRows = 0;
      } else if (startY !== -1) {
        gapRows++;
        if (gapRows > 2) {
          const endY = y - gapRows;
          const bandH = endY - startY;
          if (bandH >= 4 && bandH <= ch * 0.11) {
            bands.push({ y1: startY, y2: endY });
          }
          startY = -1;
          gapRows = 0;
        }
      }
    }

    const detected: PdfTextRegion[] = [];
    for (const band of bands.slice(0, 48)) {
      let minX = cw;
      let maxX = 0;
      for (let x = 6; x < cw - 6; x++) {
        let colInk = 0;
        for (let y = band.y1; y <= band.y2; y++) {
          if (lumGrid[y * cw + x] < darkThreshold) colInk++;
        }
        if (colInk >= 1) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
      const boxW = maxX - minX;
      if (boxW < 10 || boxW > cw * 0.95) continue;

      const xPct = Math.max(0.5, ((minX - 2) / cw) * 100);
      const yPct = Math.max(0.5, ((band.y1 - 1) / ch) * 100);
      const wPct = Math.min(99 - xPct, ((boxW + 5) / cw) * 100);
      const hPct = Math.max(1.8, Math.min(12, ((band.y2 - band.y1 + 3) / ch) * 100));

      // Estimate local background paper color right beside band
      const sampleX = Math.max(1, minX - 4);
      const sampleY = Math.min(ch - 1, Math.round((band.y1 + band.y2) / 2));
      const sIdx = (sampleY * cw + sampleX) * 4;
      const bgColor = `#${[imgData[sIdx], imgData[sIdx + 1], imgData[sIdx + 2]]
        .map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0'))
        .join('')}`;

      detected.push({
        id: makeUid('det'),
        text: '',
        originalText: '__image_line__',
        xPct,
        yPct,
        wPct,
        hPct,
        fontSizePct: Math.max(1.4, Math.min(4.8, hPct * 0.82)),
        fontFamily: 'sans',
        align: 'left',
        color: '#111827',
        bgColor,
        bold: false,
        deleted: false,
        modified: false,
        source: 'detected',
      });
    }

    return detected;
  } catch {
    return [];
  }
}

export async function createBlankPdfPage(lined = false): Promise<PdfPageItem> {
  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    if (lined) {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      for (let y = 140; y < height - 100; y += 54) {
        ctx.beginPath();
        ctx.moveTo(85, y);
        ctx.lineTo(width - 85, y);
        ctx.stroke();
      }
      ctx.strokeStyle = '#FCA5A5';
      ctx.beginPath();
      ctx.moveTo(130, 80);
      ctx.lineTo(130, height - 80);
      ctx.stroke();
    }
  }
  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  return {
    id: makeUid('pg'),
    width,
    height,
    rotation: 0,
    filter: 'original',
    brightness: 0,
    contrast: 0,
    rawDataUrl: dataUrl,
    filteredDataUrl: dataUrl,
    textRegions: [],
    whiteouts: [],
    strokes: [],
    shapes: [],
    signatures: [],
  };
}

export async function importImageToStudioPage(
  source: File | Blob | string,
  defaultFilter: PdfScanFilter = 'original'
): Promise<PdfPageItem> {
  const rawSrc = typeof source === 'string' ? source : await readFileAsDataUrl(source);

  const img = await loadImageElement(rawSrc);
  const srcW = img.naturalWidth || img.width || 1240;
  const srcH = img.naturalHeight || img.height || 1754;
  const maxSide = 1650;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(200, Math.round(srcW * scale));
  const h = Math.max(200, Math.round(srcH * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const rawDataUrl = c.toDataURL('image/jpeg', 0.92);

  const filtered =
    defaultFilter === 'original'
      ? { dataUrl: rawDataUrl, width: w, height: h }
      : await renderFilteredPageImage({
          rawDataUrl,
          filter: defaultFilter,
          rotation: 0,
          brightness: 0,
          contrast: 0,
        });

  const autoLines = await detectImageTextLinesClient(filtered.dataUrl);

  return {
    id: makeUid('pg'),
    width: filtered.width,
    height: filtered.height,
    rotation: 0,
    filter: defaultFilter,
    brightness: 0,
    contrast: 0,
    rawDataUrl,
    filteredDataUrl: filtered.dataUrl,
    textRegions: autoLines,
    whiteouts: [],
    strokes: [],
    shapes: [],
    signatures: [],
  };
}

let cachedWhiteA4Url: string | null = null;

export function getSolidWhiteA4DataUrl(): string {
  if (cachedWhiteA4Url) return cachedWhiteA4Url;
  const c = document.createElement('canvas');
  c.width = 1240;
  c.height = 1754;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 1240, 1754);
  }
  cachedWhiteA4Url = c.toDataURL('image/jpeg', 0.88);
  return cachedWhiteA4Url;
}

async function buildCleanDocumentA4Sheet(img: HTMLImageElement): Promise<{
  dataUrl: string;
  ocrDataUrl: string;
  width: number;
  height: number;
  regions: PdfTextRegion[];
}> {
  const iw = img.naturalWidth || img.width || 960;
  const ih = img.naturalHeight || img.height || 1280;
  const isLandscape = iw / Math.max(1, ih) > 1.22;
  const OUT_W = isLandscape ? 1358 : 960;
  const OUT_H = isLandscape ? 960 : 1358;

  try {
    const c = document.createElement('canvas');
    c.width = OUT_W;
    c.height = OUT_H;
    const ctx = c.getContext('2d');
    if (!ctx) {
      return {
        dataUrl: getSolidWhiteA4DataUrl(),
        ocrDataUrl: getSolidWhiteA4DataUrl(),
        width: OUT_W,
        height: OUT_H,
        regions: [],
      };
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, OUT_W, OUT_H);

    const padX = 32;
    const padY = 38;
    const availW = OUT_W - padX * 2;
    const availH = OUT_H - padY * 2;
    const scale = Math.min(availW / iw, availH / ih);
    const dw = Math.max(120, Math.round(iw * scale));
    const dh = Math.max(120, Math.round(ih * scale));
    const dx = Math.round((OUT_W - dw) / 2);
    const dy = Math.round((OUT_H - dh) / 2);

    ctx.drawImage(img, dx, dy, dw, dh);
    const imgData = ctx.getImageData(dx, dy, dw, dh);
    const d = imgData.data;

    // Preserve a backup copy of original drawn pixels in case of ultra-high-key image safety fallback
    const origCopy = new Uint8ClampedArray(d);

    // 1. Estimate global paper brightness (85th percentile luminance across drawn area)
    const globalHist = new Uint32Array(64);
    let globalTotal = 0;
    for (let y = 0; y < dh; y += 3) {
      const rowOff = y * dw * 4;
      for (let x = 0; x < dw; x += 3) {
        const i = rowOff + x * 4;
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        globalHist[Math.min(63, lum >> 2)]++;
        globalTotal++;
      }
    }
    let gAcc = 0;
    let gBin = 58;
    const gTarget = Math.floor(globalTotal * 0.85);
    for (let b = 0; b < 64; b++) {
      gAcc += globalHist[b];
      if (gAcc >= gTarget) {
        gBin = b;
        break;
      }
    }
    const globalBgFloor = Math.max(115, gBin * 4 + 2);

    // 2. Estimate local illumination over a smooth tile grid (24 x 32)
    const cols = 24;
    const rows = 32;
    const gridCount = cols * rows;
    const rawBgR = new Float32Array(gridCount);
    const rawBgG = new Float32Array(gridCount);
    const rawBgB = new Float32Array(gridCount);
    const tileW = dw / cols;
    const tileH = dh / rows;
    const hist = new Uint16Array(64);

    for (let ty = 0; ty < rows; ty++) {
      const y0 = Math.floor(ty * tileH);
      const y1 = Math.min(dh, Math.ceil((ty + 1) * tileH));
      for (let tx = 0; tx < cols; tx++) {
        const x0 = Math.floor(tx * tileW);
        const x1 = Math.min(dw, Math.ceil((tx + 1) * tileW));
        hist.fill(0);
        let sampleCount = 0;
        for (let y = y0; y < y1; y += 2) {
          const rowOff = y * dw * 4;
          for (let x = x0; x < x1; x += 2) {
            const i = rowOff + x * 4;
            const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            hist[Math.min(63, lum >> 2)]++;
            sampleCount++;
          }
        }
        let acc = 0;
        let p82Bin = 50;
        const pTarget = Math.max(1, Math.floor(sampleCount * 0.82));
        for (let b = 0; b < 64; b++) {
          acc += hist[b];
          if (acc >= pTarget) {
            p82Bin = b;
            break;
          }
        }
        const minLumCut = Math.max(0, p82Bin * 4 - 4);
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let brightCount = 0;
        for (let y = y0; y < y1; y += 2) {
          const rowOff = y * dw * 4;
          for (let x = x0; x < x1; x += 2) {
            const i = rowOff + x * 4;
            const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            if (lum >= minLumCut) {
              sumR += d[i];
              sumG += d[i + 1];
              sumB += d[i + 2];
              brightCount++;
            }
          }
        }
        let br = brightCount > 0 ? sumR / brightCount : globalBgFloor;
        let bg = brightCount > 0 ? sumG / brightCount : globalBgFloor;
        let bb = brightCount > 0 ? sumB / brightCount : globalBgFloor;
        const tileLum = 0.299 * br + 0.587 * bg + 0.114 * bb;
        // If an entire tile falls inside a dark photo/banner, pull bg up toward global paper brightness
        // so dark headers/photos remain rich instead of bleaching to gray
        if (tileLum < Math.max(92, globalBgFloor * 0.62)) {
          br = br * 0.35 + globalBgFloor * 0.65;
          bg = bg * 0.35 + globalBgFloor * 0.65;
          bb = bb * 0.35 + globalBgFloor * 0.65;
        }
        const tIdx = ty * cols + tx;
        rawBgR[tIdx] = Math.max(80, br);
        rawBgG[tIdx] = Math.max(80, bg);
        rawBgB[tIdx] = Math.max(80, bb);
      }
    }

    // 3. Smooth 3x3 pass across tile grid to eliminate shadow seam artifacts
    const bgR = new Float32Array(gridCount);
    const bgG = new Float32Array(gridCount);
    const bgB = new Float32Array(gridCount);
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let wSum = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = Math.max(0, Math.min(rows - 1, ty + oy));
          for (let ox = -1; ox <= 1; ox++) {
            const nx = Math.max(0, Math.min(cols - 1, tx + ox));
            const weight = ox === 0 && oy === 0 ? 4 : ox === 0 || oy === 0 ? 2 : 1;
            const nIdx = ny * cols + nx;
            sr += rawBgR[nIdx] * weight;
            sg += rawBgG[nIdx] * weight;
            sb += rawBgB[nIdx] * weight;
            wSum += weight;
          }
        }
        const idx = ty * cols + tx;
        bgR[idx] = sr / wSum;
        bgG[idx] = sg / wSum;
        bgB[idx] = sb / wSum;
      }
    }

    // 4. Per-pixel bilinear illumination normalization + crisp white-paper snap
    let visibleInkPixels = 0;
    for (let y = 0; y < dh; y++) {
      const fy = Math.max(0, Math.min(rows - 1.0001, (y + 0.5) / tileH - 0.5));
      const ty0 = Math.floor(fy);
      const ty1 = Math.min(rows - 1, ty0 + 1);
      const wy = fy - ty0;
      const rowOff = y * dw * 4;

      for (let x = 0; x < dw; x++) {
        const fx = Math.max(0, Math.min(cols - 1.0001, (x + 0.5) / tileW - 0.5));
        const tx0 = Math.floor(fx);
        const tx1 = Math.min(cols - 1, tx0 + 1);
        const wx = fx - tx0;

        const i00 = ty0 * cols + tx0;
        const i10 = ty0 * cols + tx1;
        const i01 = ty1 * cols + tx0;
        const i11 = ty1 * cols + tx1;

        const w00 = (1 - wx) * (1 - wy);
        const w10 = wx * (1 - wy);
        const w01 = (1 - wx) * wy;
        const w11 = wx * wy;

        const lBgR = bgR[i00] * w00 + bgR[i10] * w10 + bgR[i01] * w01 + bgR[i11] * w11;
        const lBgG = bgG[i00] * w00 + bgG[i10] * w10 + bgG[i01] * w01 + bgG[i11] * w11;
        const lBgB = bgB[i00] * w00 + bgB[i10] * w10 + bgB[i01] * w01 + bgB[i11] * w11;

        const p = rowOff + x * 4;
        const nr = Math.min(255, (d[p] / lBgR) * 248);
        const ng = Math.min(255, (d[p + 1] / lBgG) * 248);
        const nb = Math.min(255, (d[p + 2] / lBgB) * 248);

        const maxC = Math.max(nr, ng, nb);
        const minC = Math.min(nr, ng, nb);
        const chroma = maxC - minC;
        const nlum = 0.299 * nr + 0.587 * ng + 0.114 * nb;

        let outR: number;
        let outG: number;
        let outB: number;

        if (nlum >= 216 && chroma < 26) {
          // Crisp pure white paper background
          outR = 255;
          outG = 255;
          outB = 255;
        } else if (nlum >= 178 && chroma < 30) {
          // Smooth shoulder into clean white paper
          const t = (nlum - 178) / 38;
          const pull = t * t * 0.88;
          outR = Math.round(nr + (255 - nr) * pull);
          outG = Math.round(ng + (255 - ng) * pull);
          outB = Math.round(nb + (255 - nb) * pull);
        } else {
          // True ink, stamps, handwriting, diagrams, seals: crisp readable contrast + preserved colors
          const gain = chroma > 24 ? 1.18 : 1.28;
          const darkPull = chroma < 20 && nlum < 142 ? 0.88 : 1.0;
          outR = Math.max(0, Math.min(255, Math.round((152 + (nr - 152) * gain) * darkPull)));
          outG = Math.max(0, Math.min(255, Math.round((152 + (ng - 152) * gain) * darkPull)));
          outB = Math.max(0, Math.min(255, Math.round((152 + (nb - 152) * gain) * darkPull)));
        }

        d[p] = outR;
        d[p + 1] = outG;
        d[p + 2] = outB;
        d[p + 3] = 255;

        if (0.299 * outR + 0.587 * outG + 0.114 * outB < 238) {
          visibleInkPixels++;
        }
      }
    }

    // Never allow a valid input image to collapse into an empty blank page
    const minExpectedInk = Math.max(200, Math.round(dw * dh * 0.0012));
    if (visibleInkPixels < minExpectedInk) {
      for (let i = 0; i < origCopy.length; i += 4) {
        d[i] = Math.max(0, Math.min(255, Math.round(135 + (origCopy[i] - 135) * 1.24)));
        d[i + 1] = Math.max(0, Math.min(255, Math.round(135 + (origCopy[i + 1] - 135) * 1.24)));
        d[i + 2] = Math.max(0, Math.min(255, Math.round(135 + (origCopy[i + 2] - 135) * 1.24)));
        d[i + 3] = 255;
      }
    }

    ctx.putImageData(imgData, dx, dy);
    const cleanUrl = c.toDataURL('image/jpeg', 0.88);
    // Compact 760px sheet keeps background OCR payload small (~45KB) and fast
    const ocrScale = Math.min(1, 760 / Math.max(OUT_W, OUT_H));
    const oc = document.createElement('canvas');
    oc.width = Math.round(OUT_W * ocrScale);
    oc.height = Math.round(OUT_H * ocrScale);
    const octx = oc.getContext('2d');
    if (octx) {
      octx.drawImage(c, 0, 0, oc.width, oc.height);
    }
    const ocrDataUrl = (octx ? oc : c).toDataURL('image/jpeg', 0.68);
    const regions = await detectImageTextLinesClient(cleanUrl);
    return {
      dataUrl: cleanUrl,
      ocrDataUrl,
      width: OUT_W,
      height: OUT_H,
      regions,
    };
  } catch {
    const fallbackUrl = getSolidWhiteA4DataUrl();
    return {
      dataUrl: fallbackUrl,
      ocrDataUrl: fallbackUrl,
      width: OUT_W,
      height: OUT_H,
      regions: [],
    };
  }
}

/**
 * Instant (<100ms) local Photo/Image -> Clean White A4 PDF sheet conversion.
 * Never blocks on slow network roundtrips; returns a clean white-paper sheet + matching OCR image.
 */
export async function convertImageToCleanPdfPageFast(
  source: File | Blob | string
): Promise<{ page: PdfPageItem; ocrImageDataUrl: string }> {
  const rawSrc = typeof source === 'string' ? source : await readFileAsDataUrl(source);
  const img = await loadImageElement(rawSrc);
  const cleanSheet = await buildCleanDocumentA4Sheet(img);

  const page: PdfPageItem = {
    id: makeUid('pg'),
    width: cleanSheet.width,
    height: cleanSheet.height,
    rotation: 0,
    filter: 'original',
    brightness: 0,
    contrast: 0,
    rawDataUrl: cleanSheet.dataUrl,
    filteredDataUrl: cleanSheet.dataUrl,
    textRegions: cleanSheet.regions,
    whiteouts: [],
    strokes: [],
    shapes: [],
    signatures: [],
  };

  return { page, ocrImageDataUrl: cleanSheet.ocrDataUrl };
}

/**
 * Background OCR enrichment: adds accurate clickable Bengali/English line overlays
 * with extracted text on top of the clean Magic-Scanned PDF sheet without blanking diagrams,
 * seals, signatures, tables, or logos.
 */
export async function enrichPdfPageWithOcr(ocrImageDataUrl: string): Promise<PdfTextRegion[]> {
  const rawOcr = await extractOcrLinesFromPage(ocrImageDataUrl, {
    skipBgSample: true,
    timeoutMs: 15000,
  });
  return rawOcr.map((line) => ({
    ...line,
    bgColor: '#FFFFFF',
    color: '#111827',
    modified: false,
    source: 'ocr',
    fontSizePct: Math.max(1.3, Math.min(4.6, line.hPct * 0.78)),
  }));
}

export async function convertImageToCleanPdfPage(source: File | Blob | string): Promise<PdfPageItem> {
  const { page, ocrImageDataUrl } = await convertImageToCleanPdfPageFast(source);
  try {
    const ocrLines = await enrichPdfPageWithOcr(ocrImageDataUrl);
    if (ocrLines.length > 0) {
      return {
        ...page,
        textRegions: ocrLines,
      };
    }
  } catch {
    // keep instant clean fallback page
  }
  return page;
}

interface RawPdfGlyph {
  str: string;
  x: number;
  yTop: number;
  w: number;
  h: number;
  bold: boolean;
}

export async function importPdfFileToStudioPages(
  fileOrBytes: File | ArrayBuffer | Uint8Array
): Promise<PdfPageItem[]> {
  const rawBuffer =
    fileOrBytes instanceof Uint8Array
      ? fileOrBytes
      : fileOrBytes instanceof ArrayBuffer
        ? new Uint8Array(fileOrBytes)
        : new Uint8Array(await fileOrBytes.arrayBuffer());

  const loadingTask = pdfjsLib.getDocument({ data: rawBuffer });
  const pdf = await loadingTask.promise;
  const pages: PdfPageItem[] = [];

  const totalPages = Math.min(pdf.numPages, 40);
  for (let pNum = 1; pNum <= totalPages; pNum++) {
    const pdfPage = await pdf.getPage(pNum);
    const baseViewport = pdfPage.getViewport({ scale: 1 });
    const renderScale = Math.min(2.1, Math.max(1.2, 1450 / Math.max(baseViewport.width, baseViewport.height)));
    const viewport = pdfPage.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await pdfPage.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const rawDataUrl = canvas.toDataURL('image/jpeg', 0.92);

    const textRegions: PdfTextRegion[] = [];
    try {
      const content = await pdfPage.getTextContent();
      const glyphs: RawPdfGlyph[] = [];
      for (const item of content.items as any[]) {
        const str = typeof item?.str === 'string' ? item.str : '';
        if (!str.trim()) continue;
        const tx = item.transform || [1, 0, 0, 1, 0, 0];
        const ptX = Number(tx[4]) || 0;
        const ptY = Number(tx[5]) || 0;
        const fontHeightPt = Math.max(
          6,
          Math.hypot(Number(tx[2]) || 0, Number(tx[3]) || 0) || Number(item.height) || 12
        );
        const vpPoint = viewport.convertToViewportPoint(ptX, ptY);
        const hPx = fontHeightPt * renderScale;
        const wPx = Math.max(4, (Number(item.width) || str.length * fontHeightPt * 0.52) * renderScale);
        const yTopPx = vpPoint[1] - hPx * 0.85;
        const fontName = String(item.fontName || '').toLowerCase();
        glyphs.push({
          str,
          x: vpPoint[0],
          yTop: yTopPx,
          w: wPx,
          h: hPx,
          bold: fontName.includes('bold') || fontName.includes('black') || fontName.includes('heavy'),
        });
      }

      glyphs.sort((a, b) => a.yTop - b.yTop || a.x - b.x);
      const lineGroups: RawPdfGlyph[][] = [];
      for (const g of glyphs) {
        const target = lineGroups.find((grp) => {
          const avgY = grp.reduce((s, it) => s + it.yTop, 0) / grp.length;
          const avgH = grp.reduce((s, it) => s + it.h, 0) / grp.length;
          return Math.abs(g.yTop - avgY) <= Math.max(6, avgH * 0.6);
        });
        if (target) {
          target.push(g);
        } else {
          lineGroups.push([g]);
        }
      }

      for (const grp of lineGroups) {
        grp.sort((a, b) => a.x - b.x);
        const segments: RawPdfGlyph[][] = [];
        for (const g of grp) {
          const lastSeg = segments[segments.length - 1];
          if (!lastSeg) {
            segments.push([g]);
          } else {
            const prev = lastSeg[lastSeg.length - 1];
            const gap = g.x - (prev.x + prev.w);
            if (gap > canvas.width * 0.08) {
              segments.push([g]);
            } else {
              lastSeg.push(g);
            }
          }
        }

        for (const seg of segments) {
          let lineText = '';
          for (let i = 0; i < seg.length; i++) {
            const cur = seg[i];
            if (i > 0) {
              const prev = seg[i - 1];
              const gap = cur.x - (prev.x + prev.w);
              if (gap > Math.max(2, cur.h * 0.22) && !lineText.endsWith(' ') && !cur.str.startsWith(' ')) {
                lineText += ' ';
              }
            }
            lineText += cur.str;
          }
          const cleanLine = lineText.replace(/\s+/g, ' ').trim();
          if (!cleanLine) continue;

          const minX = Math.min(...seg.map((s) => s.x));
          const minY = Math.min(...seg.map((s) => s.yTop));
          const maxX = Math.max(...seg.map((s) => s.x + s.w));
          const maxY = Math.max(...seg.map((s) => s.yTop + s.h));

          const xPct = Math.max(0, Math.min(97, (minX / canvas.width) * 100));
          const yPct = Math.max(0, Math.min(97, (minY / canvas.height) * 100));
          const wPct = Math.max(2.5, Math.min(100 - xPct, ((maxX - minX) / canvas.width) * 100 + 0.8));
          const hPct = Math.max(1.5, Math.min(25, ((maxY - minY) / canvas.height) * 100 + 0.35));

          textRegions.push({
            id: makeUid('txt'),
            text: cleanLine,
            originalText: cleanLine,
            xPct,
            yPct,
            wPct,
            hPct,
            fontSizePct: Math.max(1.1, Math.min(6, hPct * 0.86)),
            fontFamily: 'sans',
            align: 'left',
            color: '#111827',
            bgColor: '#FFFFFF',
            bold: seg.some((s) => s.bold),
            deleted: false,
            modified: false,
            source: 'pdf',
          });
        }
      }
    } catch {
      // ignore text layer read error
    }

    // If this PDF page is scanned image (0 native vector text), auto-run fast offline line detector!
    const finalRegions =
      textRegions.length > 0 ? textRegions : await detectImageTextLinesClient(rawDataUrl);

    pages.push({
      id: makeUid('pg'),
      width: canvas.width,
      height: canvas.height,
      rotation: 0,
      filter: 'original',
      brightness: 0,
      contrast: 0,
      rawDataUrl,
      filteredDataUrl: rawDataUrl,
      textRegions: finalRegions,
      whiteouts: [],
      strokes: [],
      shapes: [],
      signatures: [],
    });
  }

  return pages;
}

export async function extractOcrLinesFromPage(
  dataUrl: string,
  opts?: { skipBgSample?: boolean; timeoutMs?: number }
): Promise<PdfTextRegion[]> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), opts?.timeoutMs || 8000);
  try {
    const res = await fetch('/api/pdf/ocr-lines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        imageBase64: dataUrl,
        mimeType: dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.message || 'OCR extraction failed');
    }
    const lines = Array.isArray(payload?.lines) ? payload.lines : [];
    const results: PdfTextRegion[] = [];
    for (const l of lines) {
      const bgColor = opts?.skipBgSample
        ? '#FFFFFF'
        : await samplePaperColorAtRegion(dataUrl, l.xPct, l.yPct, l.wPct, l.hPct);
      results.push({
        id: makeUid('ocr'),
        text: String(l.text || ''),
        originalText: String(l.text || ''),
        xPct: Number(l.xPct) || 0,
        yPct: Number(l.yPct) || 0,
        wPct: Number(l.wPct) || 25,
        hPct: Number(l.hPct) || 2.8,
        fontSizePct: Math.max(1.2, Math.min(5.5, (Number(l.hPct) || 2.8) * 0.86)),
        fontFamily: 'sans',
        align: 'left',
        color: '#111827',
        bgColor,
        bold: Boolean(l.isBold),
        deleted: false,
        modified: false,
        source: 'ocr',
      });
    }
    return results;
  } finally {
    window.clearTimeout(timer);
  }
}

function wrapTextToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidthPx: number): string[] {
  if (!maxWidthPx || maxWidthPx <= 20) return [text];
  const paragraphs = text.split('\n');
  const out: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidthPx || !line) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export async function renderComposedPageToCanvas(
  page: PdfPageItem,
  targetMaxSide = 1650,
  pageNumberMeta?: { index: number; total: number; options?: PdfExportOptions }
): Promise<HTMLCanvasElement> {
  const img = await loadImageElement(page.filteredDataUrl || page.rawDataUrl);
  const baseW = page.width || img.naturalWidth || 1240;
  const baseH = page.height || img.naturalHeight || 1754;
  const scale = Math.min(1, targetMaxSide / Math.max(baseW, baseH));
  const cw = Math.max(100, Math.round(baseW * scale));
  const ch = Math.max(100, Math.round(baseH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(img, 0, 0, cw, ch);

  // 1. Cut / whiteout rectangles
  for (const wo of page.whiteouts) {
    const x = (wo.xPct / 100) * cw;
    const y = (wo.yPct / 100) * ch;
    const w = (wo.wPct / 100) * cw;
    const h = (wo.hPct / 100) * ch;
    ctx.fillStyle = wo.color || '#FFFFFF';
    ctx.fillRect(x, y, w, h);
  }

  // 2. Deleted or modified text regions
  for (const reg of page.textRegions) {
    const x = (reg.xPct / 100) * cw;
    const y = (reg.yPct / 100) * ch;
    const w = (reg.wPct / 100) * cw;
    const h = (reg.hPct / 100) * ch;

    if (reg.deleted) {
      ctx.fillStyle = reg.bgColor || '#FFFFFF';
      ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
      continue;
    }

    if (reg.modified || reg.source === 'manual') {
      if (reg.source !== 'manual') {
        ctx.fillStyle = reg.bgColor || '#FFFFFF';
        ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
      }
      const fontPx = Math.max(10, Math.round((reg.fontSizePct / 100) * ch));
      const family =
        reg.fontFamily === 'serif'
          ? '"Lora", "Noto Serif Bengali", Georgia, serif'
          : reg.fontFamily === 'mono'
            ? 'ui-monospace, SFMono-Regular, monospace'
            : '"Noto Sans Bengali", "Plus Jakarta Sans", sans-serif';
      ctx.font = `${reg.italic ? 'italic ' : ''}${reg.bold ? '700' : '500'} ${fontPx}px ${family}`;
      ctx.fillStyle = reg.color || '#111827';
      ctx.textBaseline = 'top';
      ctx.textAlign = reg.align || 'left';
      const maxTextWidth =
        reg.source === 'manual' ? Math.max(cw * 0.25, w) : Math.max(w * 1.15, cw - x - 12);
      const lines = wrapTextToWidth(ctx, reg.text, maxTextWidth);
      const drawX =
        reg.align === 'center' ? x + maxTextWidth / 2 : reg.align === 'right' ? x + maxTextWidth : x;
      lines.forEach((line, idx) => {
        ctx.fillText(line, drawX, y + idx * fontPx * 1.24);
      });
      ctx.textAlign = 'left';
    }
  }

  // 3. Shapes & Stamps (rect, circle, arrow, check, cross)
  for (const sh of page.shapes || []) {
    const x = (sh.xPct / 100) * cw;
    const y = (sh.yPct / 100) * ch;
    const w = (sh.wPct / 100) * cw;
    const h = (sh.hPct / 100) * ch;
    ctx.save();
    ctx.strokeStyle = sh.color || '#DC2626';
    ctx.fillStyle = sh.color || '#DC2626';
    ctx.lineWidth = Math.max(2.5, ((sh.strokeWidthPct || 0.35) / 100) * cw);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (sh.kind === 'rect') {
      ctx.strokeRect(x, y, w, h);
    } else if (sh.kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (sh.kind === 'check') {
      ctx.beginPath();
      ctx.moveTo(x + w * 0.15, y + h * 0.55);
      ctx.lineTo(x + w * 0.42, y + h * 0.85);
      ctx.lineTo(x + w * 0.88, y + h * 0.18);
      ctx.stroke();
    } else if (sh.kind === 'cross') {
      ctx.beginPath();
      ctx.moveTo(x + w * 0.18, y + h * 0.18);
      ctx.lineTo(x + w * 0.82, y + h * 0.82);
      ctx.moveTo(x + w * 0.82, y + h * 0.18);
      ctx.lineTo(x + w * 0.18, y + h * 0.82);
      ctx.stroke();
    } else if (sh.kind === 'arrow') {
      const endX = x + w;
      const endY = y + h;
      const angle = Math.atan2(h, w);
      const headLen = Math.max(10, Math.min(24, cw * 0.022));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(endX, endY);
      ctx.lineTo(endX - headLen * Math.cos(angle - Math.PI / 6), endY - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - headLen * Math.cos(angle + Math.PI / 6), endY - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Freehand pen, highlighter, eraser strokes
  for (const st of page.strokes) {
    if (!st.points.length) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, (st.widthPct / 100) * cw);
    if (st.mode === 'highlighter') {
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = st.color || '#FACC15';
    } else if (st.mode === 'eraser') {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#FFFFFF';
    } else {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = st.color || '#111827';
    }
    ctx.beginPath();
    st.points.forEach((pt, idx) => {
      const px = (pt.xPct / 100) * cw;
      const py = (pt.yPct / 100) * ch;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (st.points.length === 1) {
      const p0 = st.points[0];
      ctx.lineTo((p0.xPct / 100) * cw + 0.5, (p0.yPct / 100) * ch + 0.5);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 5. Placed signatures
  for (const sig of page.signatures) {
    try {
      const sigImg = await loadImageElement(sig.dataUrl);
      const sx = (sig.xPct / 100) * cw;
      const sy = (sig.yPct / 100) * ch;
      const sw = (sig.wPct / 100) * cw;
      const sh = (sig.hPct / 100) * ch;
      ctx.drawImage(sigImg, sx, sy, sw, sh);
    } catch {
      // skip invalid signature image
    }
  }

  // 6. Optional Watermark & Page Number Footer
  if (pageNumberMeta?.options?.watermarkText?.trim()) {
    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate(-Math.PI / 5);
    const wmFont = Math.max(24, Math.round(cw * 0.065));
    ctx.font = `700 ${wmFont}px "Noto Sans Bengali", "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = 'rgba(100, 116, 139, 0.16)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pageNumberMeta.options.watermarkText.trim().slice(0, 40), 0, 0);
    ctx.restore();
  }

  if (pageNumberMeta?.options?.showPageNumbers) {
    ctx.save();
    const numFont = Math.max(11, Math.round(ch * 0.015));
    ctx.font = `600 ${numFont}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${pageNumberMeta.index + 1} / ${pageNumberMeta.total}`, cw / 2, ch - Math.max(14, ch * 0.018));
    ctx.restore();
  }

  return canvas;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function exportStudioPagesToPdfBlob(params: {
  pages: PdfPageItem[];
  title: string;
  quality?: 'high' | 'balanced' | 'compact';
  options?: PdfExportOptions;
}): Promise<{ blob: Blob; bytes: Uint8Array; filename: string; sizeKb: number }> {
  const quality = params.quality || 'balanced';
  const maxSide = quality === 'high' ? 1450 : quality === 'balanced' ? 1180 : 920;
  const jpegQuality = quality === 'high' ? 0.88 : quality === 'balanced' ? 0.82 : 0.65;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(params.title || 'MOTHERLAND Document');
  pdfDoc.setCreator('MOTHERLAND PDF Studio');

  for (let idx = 0; idx < params.pages.length; idx++) {
    const pg = params.pages[idx];
    const composedCanvas = await renderComposedPageToCanvas(pg, maxSide, {
      index: idx,
      total: params.pages.length,
      options: params.options,
    });
    const jpegUrl = composedCanvas.toDataURL('image/jpeg', jpegQuality);
    const jpgBytes = dataUrlToUint8Array(jpegUrl);
    const embedded = await pdfDoc.embedJpg(jpgBytes);

    const pdfWidth = 595.28;
    const pdfHeight = Math.max(
      200,
      Math.round((composedCanvas.height / composedCanvas.width) * pdfWidth * 100) / 100
    );
    const pdfPage = pdfDoc.addPage([pdfWidth, pdfHeight]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: pdfWidth,
      height: pdfHeight,
    });
  }

  const outBytes = await pdfDoc.save();
  const safeBytes = new Uint8Array(outBytes);
  const blob = new Blob([safeBytes], { type: 'application/pdf' });
  const slug =
    (params.title || 'document')
      .trim()
      .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_')
      .replace(/^_+|_+$/g, '') || 'motherland_document';

  return {
    blob,
    bytes: safeBytes,
    filename: `${slug}.pdf`,
    sizeKb: Math.max(1, Math.round(safeBytes.byteLength / 1024)),
  };
}

export async function printStudioPagesViaIframe(params: {
  pages: PdfPageItem[];
  options?: PdfExportOptions;
}): Promise<void> {
  const dataUrls: string[] = [];
  for (let idx = 0; idx < params.pages.length; idx++) {
    const canvas = await renderComposedPageToCanvas(params.pages[idx], 1300, {
      index: idx,
      total: params.pages.length,
      options: params.options,
    });
    dataUrls.push(canvas.toDataURL('image/jpeg', 0.9));
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(
    `<!DOCTYPE html><html><head><style>
      @page { margin: 0; }
      body { margin: 0; background: #fff; }
      img { display: block; width: 100%; height: auto; page-break-after: always; }
    </style></head><body></body></html>`
  );
  doc.close();

  for (const src of dataUrls) {
    const imgEl = doc.createElement('img');
    imgEl.src = src;
    doc.body.appendChild(imgEl);
  }

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => iframe.remove(), 3000);
    }
  }, 350);
}

// ==========================================
// INDEXEDDB & SIGNATURE PERSISTENCE
// ==========================================
const PDF_DB_NAME = 'motherland_pdf_studio_db_v1';
const PDF_STORE = 'pdf_docs';
const SAVED_SIGNATURE_KEY = 'motherland_pdf_saved_signature_v1';

export function loadSavedSignature(): string | null {
  try {
    return localStorage.getItem(SAVED_SIGNATURE_KEY);
  } catch {
    return null;
  }
}

export function saveRecentSignature(dataUrl: string): void {
  try {
    localStorage.setItem(SAVED_SIGNATURE_KEY, dataUrl);
  } catch {
    // ignore quota error
  }
}

function openPdfDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(PDF_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PDF_STORE)) {
        db.createObjectStore(PDF_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open PDF DB'));
  });
}

export async function listSavedPdfDocs(): Promise<SavedPdfDocument[]> {
  try {
    const db = await openPdfDb();
    return await new Promise<SavedPdfDocument[]>((resolve) => {
      const tx = db.transaction(PDF_STORE, 'readonly');
      const req = tx.objectStore(PDF_STORE).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as SavedPdfDocument[]) : [];
        list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function savePdfDocToLibrary(doc: SavedPdfDocument): Promise<void> {
  const db = await openPdfDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readwrite');
    tx.objectStore(PDF_STORE).put(doc);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePdfDocFromLibrary(id: string): Promise<void> {
  const db = await openPdfDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readwrite');
    tx.objectStore(PDF_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
