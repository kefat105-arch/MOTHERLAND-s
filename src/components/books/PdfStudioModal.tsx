import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bold,
  Camera,
  Check,
  Download,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Trash2,
  Type as TypeIcon,
  X,
} from 'lucide-react';
import { useBackHandler } from '../../hooks/useBackNavigation';
import { requestCameraOnce } from '../../utils/permissionManager';
import {
  convertImageToCleanPdfPageFast,
  createBlankPdfPage,
  deletePdfDocFromLibrary,
  enrichPdfPageWithOcr,
  exportStudioPagesToPdfBlob,
  importPdfFileToStudioPages,
  listSavedPdfDocs,
  renderComposedPageToCanvas,
  samplePaperColorAtRegion,
  savePdfDocToLibrary,
  type PdfPageItem,
  type PdfTextRegion,
  type SavedPdfDocument,
} from '../../services/pdfStudioEngine';

export type PdfStudioInitialView = 'camera' | 'editor' | 'library';

interface PdfStudioModalProps {
  onClose: () => void;
  initialView?: PdfStudioInitialView;
}

type StudioView = 'camera' | 'editor' | 'library';
type EditorTool = 'edit_line' | 'cut' | 'add_text';

function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatShortDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const PdfStudioModal: React.FC<PdfStudioModalProps> = ({
  onClose,
  initialView = 'camera',
}) => {
  useBackHandler('pdf_studio_modal', true, onClose, 85);

  const [view, setView] = useState<StudioView>(initialView);
  const [docId, setDocId] = useState<string>(() => uid('pdfdoc'));
  const [docTitle, setDocTitle] = useState<string>(() => {
    const d = new Date();
    return `ডকুমেন্ট_${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`;
  });
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [activePageIdx, setActivePageIdx] = useState<number>(0);

  // Saved PDFs Library (IndexedDB)
  const [savedDocs, setSavedDocs] = useState<SavedPdfDocument[]>([]);

  // Busy & Toast Notice
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [busyLabel, setBusyLabel] = useState<string>('');
  const [ocrPendingCount, setOcrPendingCount] = useState<number>(0);
  const [statusNotice, setStatusNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Camera
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string>('');
  const [flashEffect, setFlashEffect] = useState<boolean>(false);

  // Hidden File Inputs
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  // Simple Line-Edit / Cut State
  const [tool, setTool] = useState<EditorTool>('edit_line');
  const activeStageRef = useRef<HTMLDivElement | null>(null);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);

  const activePage = pages[activePageIdx] || null;

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setStatusNotice({ kind, text });
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [statusNotice]);

  const refreshLibrary = useCallback(async () => {
    const docs = await listSavedPdfDocs();
    setSavedDocs(docs);
  }, []);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  // Camera Lifecycle
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
  }, []);

  const startLiveCamera = useCallback(async () => {
    stopCamera();
    setCameraState('starting');
    setCameraError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraError('সরাসরি ক্যামেরা চালু করা যায়নি—ফাইল ম্যানেজার বা ফোনের ক্যামেরা ব্যবহার করুন।');
      return;
    }
    try {
      const stream = await requestCameraOnce(
        {
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        },
        { video: true, audio: false }
      );
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState('ready');
    } catch {
      setCameraState('error');
      setCameraError('ক্যামেরার অনুমতি বন্ধ আছে—নিচের ফাইল ম্যানেজার বা ফোনের ক্যামেরা ব্যবহার করুন।');
    }
  }, [stopCamera]);

  useEffect(() => {
    if (view === 'camera') {
      void startLiveCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [view, startLiveCamera, stopCamera]);

  useEffect(() => {
    if (
      view === 'camera' &&
      videoRef.current &&
      streamRef.current &&
      videoRef.current.srcObject !== streamRef.current
    ) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [view, cameraState]);

  // Non-blocking background OCR: adds accurate editable line overlays while keeping the crisp white A4 scanned document intact
  const enrichPageInBackground = useCallback((pageId: string, ocrImageDataUrl: string) => {
    setOcrPendingCount((c) => c + 1);
    void enrichPdfPageWithOcr(ocrImageDataUrl)
      .then((ocrLines) => {
        if (!ocrLines.length) return;
        setPages((prev) =>
          prev.map((pg) => {
            if (pg.id !== pageId) return pg;
            const userCustomRegions = pg.textRegions.filter(
              (r) => r.source === 'manual' || r.deleted || (r.modified && r.text.trim().length > 0)
            );
            return {
              ...pg,
              textRegions: [...ocrLines, ...userCustomRegions],
            };
          })
        );
      })
      .catch(() => {
        // Keep instant clean local PDF page silently if offline / OCR unavailable
      })
      .finally(() => {
        setOcrPendingCount((c) => Math.max(0, c - 1));
      });
  }, []);

  // Snap photo from live camera -> instant (<100ms) clean white PDF page
  const handleCameraShutter = async () => {
    const vid = videoRef.current;
    if (!vid || cameraState !== 'ready' || vid.videoWidth === 0) {
      nativeCameraInputRef.current?.click();
      return;
    }
    setFlashEffect(true);
    window.setTimeout(() => setFlashEffect(false), 140);

    try {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(vid.videoWidth, vid.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(320, Math.round(vid.videoWidth * scale));
      c.height = Math.max(320, Math.round(vid.videoHeight * scale));
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(vid, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', 0.85);

      const { page, ocrImageDataUrl } = await convertImageToCleanPdfPageFast(dataUrl);
      const nextCount = pages.length + 1;
      setPages((prev) => [...prev, page]);
      setActivePageIdx(pages.length);
      enrichPageInBackground(page.id, ocrImageDataUrl);
      showToast('ok', `পৃষ্ঠা ${nextCount} সাথে সাথে PDF হয়েছে — ডানপাশে "পিডিএফ" দেখুন`);
    } catch {
      showToast('err', 'ছবিটি PDF-এ রূপান্তর করা যায়নি');
    }
  };

  // Import from File Manager -> instant parallel conversion to PDF pages
  const handleImportFiles = async (fileList: FileList | File[] | null, openEditorAfter = true) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setIsBusy(true);
    setBusyLabel('দ্রুত PDF তৈরি হচ্ছে...');
    try {
      const added: PdfPageItem[] = [];
      const ocrJobs: Array<{ pageId: string; ocrImageDataUrl: string }> = [];
      let detectedTitle = '';

      for (const f of files) {
        const lower = f.name.toLowerCase();
        if (f.type === 'application/pdf' || lower.endsWith('.pdf')) {
          const pdfPages = await importPdfFileToStudioPages(f);
          added.push(...pdfPages);
          if (!detectedTitle) detectedTitle = f.name.replace(/\.pdf$/i, '');
        } else if (f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)) {
          const { page, ocrImageDataUrl } = await convertImageToCleanPdfPageFast(f);
          added.push(page);
          ocrJobs.push({ pageId: page.id, ocrImageDataUrl });
          if (!detectedTitle && files.length === 1) {
            detectedTitle = f.name.replace(/\.[^.]+$/, '');
          }
        }
      }

      if (added.length === 0) {
        showToast('err', 'অনুগ্রহ করে ছবি বা PDF ফাইল বেছে নিন');
        return;
      }

      if (pages.length === 0 && detectedTitle) {
        setDocTitle(detectedTitle);
      }
      const nextIdx = pages.length;
      setPages((prev) => [...prev, ...added]);
      setActivePageIdx(nextIdx);
      if (openEditorAfter) {
        setView('editor');
      }
      for (const job of ocrJobs) {
        enrichPageInBackground(job.pageId, job.ocrImageDataUrl);
      }
      showToast('ok', `${added.length}টি পৃষ্ঠা PDF-এ যুক্ত হয়েছে`);
    } catch {
      showToast('err', 'ফাইলটি প্রসেস করা যায়নি');
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleOpenPdfTab = async () => {
    if (pages.length === 0) {
      const blank = await createBlankPdfPage(false);
      setPages([blank]);
      setActivePageIdx(0);
      setTool('add_text');
    }
    setView('editor');
  };

  const updateActivePage = useCallback(
    (updater: (page: PdfPageItem) => PdfPageItem) => {
      setPages((prev) => prev.map((pg, idx) => (idx === activePageIdx ? updater(pg) : pg)));
    },
    [activePageIdx]
  );

  // Stage Click (only used for adding text line or simple click-cut)
  const handleStageClick = async (e: React.MouseEvent<HTMLDivElement>, pageIndex: number) => {
    if (pageIndex !== activePageIdx) {
      setActivePageIdx(pageIndex);
      setSelectedRegionId(null);
      return;
    }
    if ((e.target as HTMLElement).closest('[data-region-control]')) return;

    const rect = activeStageRef.current?.getBoundingClientRect();
    if (!rect || !activePage) return;
    const xPct = clamp(((e.clientX - rect.left) / rect.width) * 100, 3, 72);
    const yPct = clamp(((e.clientY - rect.top) / rect.height) * 100, 2, 92);

    if (tool === 'cut') {
      const bx = clamp(xPct - 4, 0, 90);
      const by = clamp(yPct - 1.5, 0, 95);
      const sampled = await samplePaperColorAtRegion(
        activePage.filteredDataUrl || activePage.rawDataUrl,
        bx,
        by,
        10,
        3.2
      );
      updateActivePage((pg) => ({
        ...pg,
        whiteouts: [...pg.whiteouts, { id: uid('wo'), xPct: bx, yPct: by, wPct: 10, hPct: 3.2, color: sampled }],
      }));
      return;
    }

    if (tool === 'add_text') {
      const newReg: PdfTextRegion = {
        id: uid('man'),
        text: '',
        originalText: '',
        xPct,
        yPct,
        wPct: 40,
        hPct: 3.2,
        fontSizePct: 2.0,
        fontFamily: 'sans',
        align: 'left',
        color: '#111827',
        bgColor: '#FFFFFF',
        bold: false,
        modified: true,
        source: 'manual',
      };
      updateActivePage((pg) => ({ ...pg, textRegions: [...pg.textRegions, newReg] }));
      setSelectedRegionId(newReg.id);
      return;
    }

    setSelectedRegionId(null);
  };

  const selectedRegion = useMemo(
    () => activePage?.textRegions.find((r) => r.id === selectedRegionId) || null,
    [activePage, selectedRegionId]
  );

  const updateRegion = (regionId: string, patch: Partial<PdfTextRegion>) => {
    updateActivePage((pg) => ({
      ...pg,
      textRegions: pg.textRegions.map((r) => {
        if (r.id !== regionId) return r;
        const nextText = patch.text !== undefined ? patch.text : r.text;
        return {
          ...r,
          ...patch,
          modified: patch.deleted ? r.modified : true,
          text: nextText,
        };
      }),
    }));
  };

  const cutSelectedRegion = async (region: PdfTextRegion) => {
    if (region.source === 'manual' && !region.originalText) {
      updateActivePage((pg) => ({
        ...pg,
        textRegions: pg.textRegions.filter((r) => r.id !== region.id),
      }));
      setSelectedRegionId(null);
      return;
    }
    const bgColor = activePage
      ? await samplePaperColorAtRegion(
          activePage.filteredDataUrl || activePage.rawDataUrl,
          region.xPct,
          region.yPct,
          region.wPct,
          region.hPct
        )
      : '#FFFFFF';
    updateRegion(region.id, { deleted: true, bgColor });
    setSelectedRegionId(null);
    showToast('ok', 'লাইনটি কেটে ফেলা হয়েছে');
  };

  const handleSaveToLibrary = async () => {
    if (pages.length === 0) return;
    setIsBusy(true);
    setBusyLabel('লাইব্রেরিতে PDF সেভ হচ্ছে...');
    try {
      const firstCanvas = await renderComposedPageToCanvas(pages[0], 420);
      const thumbnailUrl = firstCanvas.toDataURL('image/jpeg', 0.78);
      const now = Date.now();
      const doc: SavedPdfDocument = {
        id: docId,
        title: docTitle.trim() || 'MOTHERLAND Document',
        createdAt: savedDocs.find((d) => d.id === docId)?.createdAt || now,
        updatedAt: now,
        pageCount: pages.length,
        thumbnailUrl,
        pages,
      };
      await savePdfDocToLibrary(doc);
      await refreshLibrary();
      showToast('ok', 'লাইব্রেরিতে PDF জমা হয়েছে');
    } catch {
      showToast('err', 'সেভ করা যায়নি');
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleDownloadPdf = async (overrideDoc?: SavedPdfDocument) => {
    const targetPages = overrideDoc ? overrideDoc.pages : pages;
    if (targetPages.length === 0) return;
    setIsBusy(true);
    setBusyLabel('PDF তৈরি ও ডাউনলোড হচ্ছে...');
    try {
      const { blob, filename, sizeKb } = await exportStudioPagesToPdfBlob({
        pages: targetPages,
        title: overrideDoc ? overrideDoc.title : docTitle,
        quality: 'balanced',
      });
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      showToast('ok', `${filename} ডাউনলোড হয়েছে (${sizeKb} KB)`);
    } catch {
      showToast('err', 'PDF ডাউনলোড করা যায়নি');
    } finally {
      setIsBusy(false);
      setBusyLabel('');
    }
  };

  const handleOpenSavedDoc = (doc: SavedPdfDocument) => {
    setDocId(doc.id);
    setDocTitle(doc.title);
    setPages(doc.pages);
    setActivePageIdx(0);
    setSelectedRegionId(null);
    setView('editor');
  };

  const handleDeleteSavedDoc = async (id: string) => {
    await deletePdfDocFromLibrary(id);
    await refreshLibrary();
    showToast('ok', 'PDF মুছে ফেলা হয়েছে');
  };

  return (
    <div
      data-testid="pdf-studio-modal"
      className="fixed inset-0 z-[120] bg-[#0B0E14] text-slate-100 flex flex-col overflow-hidden select-none"
    >
      {/* Hidden File Manager & Native Phone Camera Inputs */}
      <input
        ref={filePickerRef}
        type="file"
        multiple
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          void handleImportFiles(e.target.files, true);
          e.target.value = '';
        }}
      />
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleImportFiles(e.target.files, true);
          e.target.value = '';
        }}
      />

      {/* Notification Strip */}
      {statusNotice && (
        <div
          className={`fixed top-14 left-1/2 -translate-x-1/2 z-[145] px-4 py-2 rounded-xl text-xs font-medium shadow-xl flex items-center gap-2 ${
            statusNotice.kind === 'ok'
              ? 'bg-emerald-900/95 text-emerald-100 border border-emerald-400/40'
              : 'bg-rose-900/95 text-rose-100 border border-rose-400/40'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button type="button" onClick={() => setStatusNotice(null)} aria-label="Close alert">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* VIEW 1: PURE MINIMAL CAMERA -> LEFT: FILE MANAGER | RIGHT: PDF      */}
      {/* TOP-LEFT: LIBRARY | NO CLUTTER                                      */}
      {/* =================================================================== */}
      {view === 'camera' && (
        <div className="flex-1 flex flex-col bg-black overflow-hidden">
          {/* Minimal Top Bar: Top-Left Library, Top-Right Close */}
          <header className="h-14 px-3 sm:px-5 bg-black/80 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              data-testid="pdf-tab-library"
              onClick={() => setView('library')}
              className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap"
            >
              <FolderOpen className="w-4 h-4 text-amber-300" />
              <span className="tabular-nums">লাইব্রেরী ({savedDocs.length})</span>
            </button>

            <span className="text-xs font-medium text-slate-300">ছবি তুললেই PDF হবে</span>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
              aria-label="Close PDF"
            >
              <X className="w-5 h-5" />
            </button>
          </header>

          {/* Pure Camera Frame */}
          <div className="relative flex-1 min-h-0 flex items-center justify-center bg-black overflow-hidden">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-contain"
            />

            {flashEffect && <div className="pointer-events-none absolute inset-0 bg-white/85" />}

            {cameraState === 'starting' && (
              <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-2 text-slate-200">
                <Loader2 className="w-7 h-7 animate-spin text-rose-400" />
                <span className="text-xs">ক্যামেরা চালু হচ্ছে...</span>
              </div>
            )}

            {cameraState === 'error' && (
              <div className="absolute inset-0 bg-[#0E121B] flex flex-col items-center justify-center gap-4 p-6 text-center">
                <Camera className="w-10 h-10 text-rose-300" />
                <p className="text-xs text-slate-300 max-w-xs leading-relaxed">{cameraError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void startLiveCamera()}
                    className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>আবার চেষ্টা</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => nativeCameraInputRef.current?.click()}
                    className="min-h-[42px] px-4 rounded-xl bg-rose-600 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4" />
                    <span>ফোনের ক্যামেরা</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Dock: Left = Small File Manager | Center = Shutter | Right = PDF */}
          <footer className="bg-[#0C1018] border-t border-white/10 px-4 sm:px-8 py-3 flex items-center justify-between gap-3 shrink-0">
            {/* Left: Compact File Manager */}
            <button
              type="button"
              data-testid="pdf-file-manager-btn"
              onClick={() => filePickerRef.current?.click()}
              className="min-h-[48px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 flex items-center gap-2 text-left transition-colors"
            >
              <FolderOpen className="w-4 h-4 text-sky-300 shrink-0" />
              <span className="text-xs font-semibold text-white whitespace-nowrap">ফাইল ম্যানেজার</span>
            </button>

            {/* Center: Shutter */}
            <button
              type="button"
              data-testid="pdf-shutter-btn"
              onClick={() => void handleCameraShutter()}
              disabled={isBusy}
              aria-label="ছবি তুলে PDF করুন"
              className="w-[66px] h-[66px] rounded-full border-[3px] border-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-50 shrink-0"
            >
              <span className="w-[52px] h-[52px] rounded-full bg-white hover:bg-rose-50 flex items-center justify-center">
                <Camera className="w-6 h-6 text-[#0C1018]" />
              </span>
            </button>

            {/* Right: Converted PDF */}
            <button
              type="button"
              data-testid="pdf-tab-editor"
              onClick={() => void handleOpenPdfTab()}
              className="min-h-[48px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center gap-2 transition-colors shrink-0"
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span className="text-xs font-semibold whitespace-nowrap tabular-nums">
                পিডিএফ ({pages.length})
              </span>
            </button>
          </footer>
        </div>
      )}

      {/* =================================================================== */}
      {/* VIEW 2: CLEAN WHITE PDF VIEWER & LINE-BY-LINE EDITOR                */}
      {/* =================================================================== */}
      {view === 'editor' && (
        <div className="flex-1 flex flex-col overflow-hidden bg-[#191E28]">
          {/* Clean Top Bar */}
          <header className="h-14 px-2.5 sm:px-4 bg-[#11151F] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                data-testid="pdf-tab-camera"
                onClick={() => setView('camera')}
                className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="hidden sm:inline">ক্যামেরা</span>
              </button>
              <button
                type="button"
                data-testid="pdf-tab-library"
                onClick={() => setView('library')}
                className="min-h-[38px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-amber-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <FolderOpen className="w-4 h-4" />
                <span className="hidden sm:inline tabular-nums">লাইব্রেরী ({savedDocs.length})</span>
              </button>
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                aria-label="PDF Title"
                className="w-28 sm:w-48 min-h-[36px] px-2.5 rounded-lg bg-white/5 border border-white/10 text-xs font-semibold text-white focus:outline-none focus:border-rose-400"
              />
              {ocrPendingCount > 0 && (
                <span className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 text-[11px] text-slate-300 whitespace-nowrap">
                  <Loader2 className="w-3 h-3 animate-spin text-amber-300" />
                  <span>লাইন সাজানো হচ্ছে</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="pdf-save-library-btn"
                onClick={() => void handleSaveToLibrary()}
                disabled={isBusy || pages.length === 0}
                className="min-h-[38px] px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>সেভ</span>
              </button>
              <button
                type="button"
                data-testid="pdf-download-btn"
                onClick={() => void handleDownloadPdf()}
                disabled={isBusy || pages.length === 0}
                className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">ডাউনলোড</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
                aria-label="Close PDF"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Clean Scrollable White PDF Document Sheets */}
          <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-6 flex flex-col items-center gap-5">
            {pages.map((page, pgIdx) => {
              const isActive = pgIdx === activePageIdx;
              return (
                <div
                  key={page.id}
                  ref={isActive ? activeStageRef : undefined}
                  data-testid={isActive ? 'pdf-page-stage' : `pdf-page-stage-${pgIdx}`}
                  onClick={(e) => void handleStageClick(e, pgIdx)}
                  style={{
                    width: 'min(100%, 720px)',
                    aspectRatio: `${page.width || 1240} / ${page.height || 1754}`,
                  }}
                  className={`relative bg-white shrink-0 rounded-sm overflow-hidden shadow-[0_14px_40px_rgba(0,0,0,0.55)] ${
                    isActive ? 'ring-2 ring-rose-500' : 'opacity-90 cursor-pointer'
                  }`}
                >
                  <img
                    src={page.filteredDataUrl || page.rawDataUrl}
                    alt={`PDF Page ${pgIdx + 1}`}
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />

                  <span className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded bg-slate-900/70 text-[10px] font-semibold text-white tabular-nums">
                    পৃষ্ঠা {pgIdx + 1} / {pages.length}
                  </span>

                  {/* Cut / Whiteout Rectangles */}
                  {page.whiteouts.map((wo) => (
                    <div
                      key={wo.id}
                      style={{
                        left: `${wo.xPct}%`,
                        top: `${wo.yPct}%`,
                        width: `${wo.wPct}%`,
                        height: `${wo.hPct}%`,
                        backgroundColor: wo.color || '#FFFFFF',
                      }}
                      className="absolute pointer-events-none"
                    />
                  ))}

                  {/* Every Extracted / Typed Line (Clickable to Edit or Cut) */}
                  {page.textRegions.map((reg) => {
                    if (reg.deleted) {
                      return (
                        <div
                          key={reg.id}
                          style={{
                            left: `${reg.xPct}%`,
                            top: `${reg.yPct}%`,
                            width: `${reg.wPct}%`,
                            height: `${reg.hPct}%`,
                            backgroundColor: reg.bgColor || '#FFFFFF',
                          }}
                          className="absolute pointer-events-none"
                        />
                      );
                    }

                    const isSelected = isActive && selectedRegionId === reg.id;
                    const showText = reg.modified || reg.source === 'manual';

                    return (
                      <div
                        key={reg.id}
                        data-region-control="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isActive) setActivePageIdx(pgIdx);
                          if (tool === 'cut') {
                            void cutSelectedRegion(reg);
                          } else {
                            setSelectedRegionId(reg.id);
                          }
                        }}
                        style={{
                          left: `${reg.xPct}%`,
                          top: `${reg.yPct}%`,
                          width: showText ? undefined : `${reg.wPct}%`,
                          height: showText ? undefined : `${reg.hPct}%`,
                          minWidth: `${reg.wPct}%`,
                          minHeight: `${reg.hPct}%`,
                          backgroundColor: showText ? reg.bgColor || '#FFFFFF' : 'transparent',
                        }}
                        className={`absolute flex items-center transition-colors cursor-pointer ${
                          isSelected
                            ? 'ring-2 ring-rose-500 bg-rose-50/80 z-20 rounded-[2px]'
                            : 'hover:ring-1 hover:ring-sky-500 hover:bg-sky-500/10 z-10 rounded-[2px]'
                        }`}
                      >
                        {showText && (
                          <span
                            style={{
                              color: reg.color || '#111827',
                              fontSize: 'clamp(10px, 1.45vw, 18px)',
                              lineHeight: 1.25,
                            }}
                            className={`w-full px-0.5 whitespace-pre-wrap break-words ${
                              reg.bold ? 'font-bold' : 'font-medium'
                            }`}
                          >
                            {reg.text || (isSelected ? 'এখানে লিখুন...' : '')}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Simple Inline Line Editor Bar (only when a line is clicked) */}
          {selectedRegion && (
            <div
              data-region-control="true"
              className="px-3 sm:px-5 py-2.5 bg-[#101521] border-t border-rose-500/40 shrink-0"
            >
              <div className="max-w-3xl mx-auto flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  autoFocus
                  value={selectedRegion.text}
                  onChange={(e) => updateRegion(selectedRegion.id, { text: e.target.value })}
                  placeholder="এই লাইনে যা লিখতে চান..."
                  className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-xl bg-black/45 border border-white/20 text-xs sm:text-sm text-white focus:outline-none focus:border-rose-400"
                />
                <button
                  type="button"
                  onClick={() => updateRegion(selectedRegion.id, { bold: !selectedRegion.bold })}
                  className={`min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center ${
                    selectedRegion.bold ? 'bg-sky-600 text-white' : 'bg-white/10 text-slate-200'
                  }`}
                  aria-label="Bold"
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="pdf-cut-selected-line-btn"
                  onClick={() => void cutSelectedRegion(selectedRegion)}
                  className="min-h-[38px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>কেটে দিন</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRegionId(null)}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>ঠিক আছে</span>
                </button>
              </div>
            </div>
          )}

          {/* Minimal Bottom Tool Dock */}
          <footer className="bg-[#0F131D] border-t border-white/10 px-3 py-2 flex items-center justify-center gap-2 overflow-x-auto no-scrollbar shrink-0">
            <button
              type="button"
              data-testid="pdf-tool-edit_line"
              onClick={() => setTool('edit_line')}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 ${
                tool === 'edit_line' ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-200'
              }`}
            >
              <TypeIcon className="w-4 h-4" />
              <span>লাইন এডিট</span>
            </button>
            <button
              type="button"
              data-testid="pdf-tool-cut"
              onClick={() => {
                setTool('cut');
                setSelectedRegionId(null);
              }}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 ${
                tool === 'cut' ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-200'
              }`}
            >
              <Scissors className="w-4 h-4" />
              <span>কেটে দিন</span>
            </button>
            <button
              type="button"
              data-testid="pdf-tool-add_text"
              onClick={() => {
                setTool('add_text');
                setSelectedRegionId(null);
              }}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap inline-flex items-center gap-1.5 ${
                tool === 'add_text' ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-200'
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>নতুন লেখা</span>
            </button>
            <button
              type="button"
              onClick={() => filePickerRef.current?.click()}
              className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-sky-200 whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <FolderOpen className="w-4 h-4" />
              <span>+ ফাইল</span>
            </button>
          </footer>
        </div>
      )}

      {/* =================================================================== */}
      {/* VIEW 3: SAVED PDF LIBRARY (OPEN OR DELETE SAVED PDFS)               */}
      {/* =================================================================== */}
      {view === 'library' && (
        <div className="flex-1 flex flex-col overflow-hidden bg-[#0E121B]">
          <header className="h-14 px-3 sm:px-5 bg-[#11151F] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              data-testid="pdf-tab-camera"
              onClick={() => setView('camera')}
              className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>ক্যামেরা</span>
            </button>
            <h2 className="text-sm font-bold text-white tabular-nums">
              সেভ করা PDF লাইব্রেরী ({savedDocs.length})
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
              aria-label="Close Library"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="max-w-4xl mx-auto">
              {savedDocs.length === 0 ? (
                <div className="bg-[#151A25] border border-white/10 rounded-2xl p-10 text-center space-y-2">
                  <FileText className="w-9 h-9 text-slate-500 mx-auto" />
                  <p className="text-sm font-medium text-slate-300">এখনো কোনো PDF সেভ করা হয়নি</p>
                  <p className="text-xs text-slate-500">
                    ছবি তুলে বা ফাইল থেকে PDF বানিয়ে &quot;সেভ&quot; করলে এখানে জমা থাকবে।
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {savedDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="bg-[#151A25] border border-white/10 rounded-2xl overflow-hidden flex flex-col"
                    >
                      <div
                        onClick={() => handleOpenSavedDoc(doc)}
                        className="aspect-[16/10] bg-white overflow-hidden relative cursor-pointer"
                      >
                        {doc.thumbnailUrl ? (
                          <img
                            src={doc.thumbnailUrl}
                            alt={doc.title}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-slate-100">
                            <FileText className="w-8 h-8 text-slate-400" />
                          </div>
                        )}
                        <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-[11px] font-medium text-white tabular-nums">
                          {doc.pageCount} পাতা
                        </span>
                      </div>
                      <div className="p-3.5 space-y-3">
                        <div>
                          <p className="text-sm font-semibold text-white truncate">{doc.title}</p>
                          <p className="text-[11px] text-slate-400">{formatShortDate(doc.updatedAt)}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenSavedDoc(doc)}
                            className="flex-1 min-h-[36px] rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
                          >
                            খুলুন ও এডিট
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadPdf(doc)}
                            className="min-h-[36px] min-w-[36px] rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 flex items-center justify-center"
                            aria-label="Download PDF"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteSavedDoc(doc.id)}
                            className="min-h-[36px] min-w-[36px] rounded-xl bg-rose-600/15 hover:bg-rose-600/30 text-rose-300 flex items-center justify-center"
                            aria-label="Delete PDF"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Busy Overlay */}
      {isBusy && (
        <div className="fixed inset-0 z-[150] bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-[#121824] border border-white/15 rounded-2xl px-6 py-4 flex items-center gap-3 shadow-2xl">
            <Loader2 className="w-5 h-5 animate-spin text-rose-400 shrink-0" />
            <span className="text-sm font-medium text-white">{busyLabel || 'অপেক্ষা করুন...'}</span>
          </div>
        </div>
      )}
    </div>
  );
};
