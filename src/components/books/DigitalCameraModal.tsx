import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Grid3x3,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Timer,
  Video,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { useBackHandler } from '../../hooks/useBackNavigation';
import { requestCameraOnce } from '../../utils/permissionManager';
import {
  createGalleryItemFromBlob,
  listGalleryMedia,
  saveGalleryMedia,
  writeMediaToConnectedFolder,
  type GalleryMediaItem,
} from '../../services/galleryStorage';

interface DigitalCameraModalProps {
  onClose: () => void;
  onOpenGallery: () => void;
}

type CameraMode = 'photo' | 'portrait' | 'night' | 'video' | 'pro';
type CameraFilter = 'natural' | 'vivid' | 'cinema' | 'bw' | 'warm' | 'cool';
type AspectRatioMode = '4:3' | '16:9' | '1:1';

const MODE_OPTIONS: Array<{ key: CameraMode; label: string }> = [
  { key: 'photo', label: 'ফটো' },
  { key: 'portrait', label: 'পোর্ট্রেট' },
  { key: 'night', label: 'নাইট' },
  { key: 'video', label: 'ভিডিও' },
  { key: 'pro', label: 'প্রো' },
];

const FILTER_PRESETS: Array<{ key: CameraFilter; label: string; css: string }> = [
  { key: 'natural', label: 'ন্যাচারাল', css: 'none' },
  { key: 'vivid', label: 'ভিভিড', css: 'saturate(1.38) contrast(1.08)' },
  { key: 'cinema', label: 'সিনেমা', css: 'contrast(1.16) saturate(0.92) sepia(0.14)' },
  { key: 'bw', label: 'মনোক্রম', css: 'grayscale(100%) contrast(1.18)' },
  { key: 'warm', label: 'ওয়ার্ম', css: 'sepia(0.24) saturate(1.18) brightness(1.03)' },
  { key: 'cool', label: 'কুল', css: 'hue-rotate(-10deg) saturate(1.12) contrast(1.05)' },
];

const ZOOM_LEVELS = [0.5, 1, 2, 5];

function formatRecTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const DigitalCameraModal: React.FC<DigitalCameraModalProps> = ({
  onClose,
  onOpenGallery,
}) => {
  useBackHandler('digital_camera_modal', true, onClose, 85);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [mode, setMode] = useState<CameraMode>('photo');
  const [activeFilter, setActiveFilter] = useState<CameraFilter>('natural');
  const [zoom, setZoom] = useState<number>(1);
  const [evBias, setEvBias] = useState<number>(0); // -30 to +30
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>('4:3');
  const [timerSec, setTimerSec] = useState<0 | 3 | 10>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showProDrawer, setShowProDrawer] = useState<boolean>(false);

  const [torchSupported, setTorchSupported] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [flashBurst, setFlashBurst] = useState<boolean>(false);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);

  // Video Recording State
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSec, setRecordingSec] = useState<number>(0);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  // Live Gallery Preview Thumbnail
  const [latestMedia, setLatestMedia] = useState<GalleryMediaItem | null>(null);

  const refreshLatestThumbnail = useCallback(async () => {
    const items = await listGalleryMedia();
    setLatestMedia(items[0] || null);
  }, []);

  useEffect(() => {
    void refreshLatestThumbnail();
  }, [refreshLatestThumbnail]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const stopCamera = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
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
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const startCamera = useCallback(
    async (desiredFacing: 'environment' | 'user') => {
      stopCamera();
      setCameraState('starting');
      setCameraError('');
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setCameraError('সরাসরি ক্যামেরা পাওয়া যায়নি—ফোনের ক্যামেরা বোতাম ব্যবহার করুন।');
        return;
      }

      try {
        const stream = await requestCameraOnce(
          {
            video: {
              facingMode: { ideal: desiredFacing },
              width: { ideal: 3840 },
              height: { ideal: 2160 },
            },
            audio: mode === 'video',
          },
          { video: true, audio: false }
        );

        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as any;
          setTorchSupported(Boolean(caps?.torch));
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraState('ready');
      } catch {
        setCameraState('error');
        setCameraError('ক্যামেরার অনুমতি পাওয়া যায়নি—নিচে থেকে ফোনের আসল ক্যামেরা খুলতে পারেন।');
      }
    },
    [mode, stopCamera]
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => stopCamera();
  }, [facingMode, startCamera, stopCamera]);

  useEffect(() => {
    if (videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraState]);

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => setRecordingSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      // ignore unsupported flash
    }
  };

  const composedCssFilter = useMemo(() => {
    const preset = FILTER_PRESETS.find((f) => f.key === activeFilter)?.css || 'none';
    const nightBoost = mode === 'night' ? 'brightness(1.22) contrast(1.08)' : '';
    const evVal = evBias !== 0 ? `brightness(${(1 + evBias / 100).toFixed(2)})` : '';
    return [preset === 'none' ? '' : preset, nightBoost, evVal].filter(Boolean).join(' ') || 'none';
  }, [activeFilter, mode, evBias]);

  const handleViewfinderTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setFocusPoint({ x, y });
    window.setTimeout(() => setFocusPoint(null), 1100);
  };

  const executePhotoCapture = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || cameraState !== 'ready' || vid.videoWidth === 0) {
      nativeCameraInputRef.current?.click();
      return;
    }

    setFlashBurst(true);
    window.setTimeout(() => setFlashBurst(false), 150);
    setIsSaving(true);

    try {
      const vw = vid.videoWidth;
      const vh = vid.videoHeight;

      // Apply aspect ratio crop
      let srcW = vw;
      let srcH = vh;
      if (aspectRatio === '1:1') {
        const side = Math.min(vw, vh);
        srcW = side;
        srcH = side;
      } else if (aspectRatio === '16:9') {
        if (vw / vh > 16 / 9) srcW = Math.round(vh * (16 / 9));
        else srcH = Math.round(vw * (9 / 16));
      } else {
        // 4:3
        if (vw / vh > 4 / 3) srcW = Math.round(vh * (4 / 3));
        else srcH = Math.round(vw * (3 / 4));
      }

      // Apply digital zoom crop
      const effZoom = Math.max(1, zoom);
      const cropW = Math.round(srcW / effZoom);
      const cropH = Math.round(srcH / effZoom);
      const cropX = Math.round((vw - cropW) / 2);
      const cropY = Math.round((vh - cropH) / 2);

      const canvas = document.createElement('canvas');
      canvas.width = cropW;
      canvas.height = cropH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      ctx.save();
      if (composedCssFilter !== 'none') {
        ctx.filter = composedCssFilter;
      }
      if (facingMode === 'user') {
        ctx.translate(cropW, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(vid, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
      ctx.restore();

      // Portrait mode subtle edge vignette
      if (mode === 'portrait') {
        const grad = ctx.createRadialGradient(
          cropW / 2,
          cropH / 2,
          Math.min(cropW, cropH) * 0.34,
          cropW / 2,
          cropH / 2,
          Math.max(cropW, cropH) * 0.65
        );
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,0.28)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, cropW, cropH);
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Capture failed'))),
          'image/jpeg',
          0.94
        );
      });

      const filename = `IMG_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.jpg`;
      const item = await createGalleryItemFromBlob(blob, {
        source: 'app_camera',
        kind: 'photo',
        name: filename,
      });
      await saveGalleryMedia(item);
      void writeMediaToConnectedFolder(blob, filename);
      await refreshLatestThumbnail();
      setToast('ছবি গ্যালারিতে সেভ হয়েছে');
    } catch {
      setToast('ছবি তোলা যায়নি');
    } finally {
      setIsSaving(false);
    }
  }, [aspectRatio, cameraState, composedCssFilter, facingMode, mode, refreshLatestThumbnail, zoom]);

  const stopVideoRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
    setIsRecording(false);
  }, []);

  const startVideoRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      nativeCameraInputRef.current?.click();
      return;
    }
    recordedChunksRef.current = [];
    setRecordingSec(0);

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    } catch {
      recorder = new MediaRecorder(stream);
    }

    const startedAt = Date.now();
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
    };
    recorder.onstop = async () => {
      setIsSaving(true);
      try {
        const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType || 'video/webm' });
        const dur = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const filename = `VID_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.webm`;
        const item = await createGalleryItemFromBlob(blob, {
          source: 'app_camera',
          kind: 'video',
          name: filename,
          durationSec: dur,
        });
        await saveGalleryMedia(item);
        void writeMediaToConnectedFolder(blob, filename);
        await refreshLatestThumbnail();
        setToast('ভিডিও গ্যালারিতে সেভ হয়েছে');
      } catch {
        setToast('ভিডিও সেভ করা যায়নি');
      } finally {
        setIsSaving(false);
      }
    };

    mediaRecorderRef.current = recorder;
    recorder.start(250);
    setIsRecording(true);
  }, [refreshLatestThumbnail]);

  const handleShutterClick = () => {
    if (countdown !== null) return;
    if (mode === 'video') {
      if (isRecording) stopVideoRecording();
      else startVideoRecording();
      return;
    }

    if (timerSec === 0) {
      void executePhotoCapture();
      return;
    }

    let left = timerSec;
    setCountdown(left);
    const interval = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        window.clearInterval(interval);
        setCountdown(null);
        void executePhotoCapture();
      } else {
        setCountdown(left);
      }
    }, 1000);
  };

  // Native Phone Camera Fallback/Bridge Input
  const handleNativeCameraFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsSaving(true);
    try {
      for (const file of Array.from(files)) {
        const item = await createGalleryItemFromBlob(file, {
          source: 'phone_camera',
          name: file.name,
        });
        await saveGalleryMedia(item);
      }
      await refreshLatestThumbnail();
      setToast('ফোনের ক্যামেরার ছবি গ্যালারিতে যুক্ত হয়েছে');
    } catch {
      setToast('ছবি সংরক্ষণ করা যায়নি');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      data-testid="digital-camera-modal"
      className="fixed inset-0 z-[125] bg-black text-white flex flex-col overflow-hidden select-none"
    >
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleNativeCameraFile(e.target.files);
          e.target.value = '';
        }}
      />

      {/* TOP FLAGSHIP CAMERA HUD */}
      <header className="h-14 px-3 sm:px-5 bg-black/85 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center"
            aria-label="Close Camera"
          >
            <X className="w-5 h-5" />
          </button>

          {torchSupported && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center ${
                torchOn ? 'bg-amber-400 text-black' : 'bg-white/10 text-white'
              }`}
              aria-label="Toggle flash"
            >
              {torchOn ? <Zap className="w-4 h-4" /> : <ZapOff className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => setTimerSec((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))}
            className={`min-h-[36px] px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 ${
              timerSec > 0 ? 'bg-amber-400 text-black' : 'bg-white/10 text-white'
            }`}
          >
            <Timer className="w-3.5 h-3.5" />
            <span>{timerSec === 0 ? 'অফ' : `${timerSec}s`}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setAspectRatio((r) => (r === '4:3' ? '16:9' : r === '16:9' ? '1:1' : '4:3'))
            }
            className="min-h-[36px] px-2.5 rounded-full bg-white/10 text-[11px] font-semibold text-white tabular-nums"
          >
            {aspectRatio}
          </button>
        </div>

        {/* Recording Live Timer Badge */}
        {isRecording && (
          <div className="px-3 py-1 rounded-full bg-rose-600 text-white text-xs font-bold tabular-nums flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            <span>{formatRecTime(recordingSec)}</span>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            className={`min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center ${
              showGrid ? 'bg-white/25 text-amber-300' : 'bg-white/10 text-slate-300'
            }`}
            aria-label="Grid toggle"
          >
            <Grid3x3 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowProDrawer((v) => !v)}
            className={`min-h-[36px] min-w-[36px] rounded-full flex items-center justify-center ${
              showProDrawer ? 'bg-amber-400 text-black' : 'bg-white/10 text-white'
            }`}
            aria-label="Filters & Exposure"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => nativeCameraInputRef.current?.click()}
            className="min-h-[36px] px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-medium text-sky-200 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ফোনের ক্যামেরা</span>
          </button>
        </div>
      </header>

      {/* VIEWFINDER CANVAS */}
      <div
        onClick={handleViewfinderTap}
        className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-black"
      >
        <div
          className={`relative w-full h-full flex items-center justify-center overflow-hidden ${
            aspectRatio === '1:1'
              ? 'max-w-[min(92vw,70vh)] aspect-square rounded-2xl'
              : aspectRatio === '16:9'
                ? 'max-w-5xl aspect-video'
                : 'max-w-4xl aspect-[4/3]'
          }`}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              filter: composedCssFilter,
              transform: `${facingMode === 'user' ? 'scaleX(-1) ' : ''}scale(${Math.max(1, zoom)})`,
            }}
            className="w-full h-full object-cover transition-transform duration-150"
          />

          {/* 3x3 Rule-of-Thirds Grid */}
          {showGrid && cameraState === 'ready' && (
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 border border-white/10">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/12" />
              ))}
            </div>
          )}

          {/* Portrait Vignette Ring */}
          {mode === 'portrait' && (
            <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_90px_rgba(0,0,0,0.65)]" />
          )}

          {/* Tap-to-Focus Reticle */}
          {focusPoint && (
            <div
              style={{ left: `${focusPoint.x}%`, top: `${focusPoint.y}%` }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-16 h-16 border-2 border-amber-400 rounded-lg animate-ping"
            />
          )}
        </div>

        {/* Countdown Overlay */}
        {countdown !== null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
            <span className="text-7xl font-bold text-amber-300 tabular-nums drop-shadow-2xl">
              {countdown}
            </span>
          </div>
        )}

        {flashBurst && <div className="pointer-events-none absolute inset-0 bg-white/85" />}

        {toast && (
          <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-emerald-600/95 text-xs font-semibold text-white shadow-xl flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{toast}</span>
          </div>
        )}

        {cameraState === 'starting' && (
          <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-2">
            <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
            <span className="text-xs text-slate-300">ডিজিটাল ক্যামেরা চালু হচ্ছে...</span>
          </div>
        )}

        {cameraState === 'error' && (
          <div className="absolute inset-0 bg-[#0D1017] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Camera className="w-11 h-11 text-amber-300" />
            <p className="text-xs sm:text-sm text-slate-300 max-w-sm leading-relaxed">{cameraError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void startCamera(facingMode)}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                <span>আবার চেষ্টা</span>
              </button>
              <button
                type="button"
                onClick={() => nativeCameraInputRef.current?.click()}
                className="min-h-[42px] px-4 rounded-xl bg-amber-500 text-black text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                <span>ফোনের ক্যামেরায় তুলুন</span>
              </button>
            </div>
          </div>
        )}

        {/* Zoom Lens Selector Pill (Bottom of Viewfinder) */}
        {cameraState === 'ready' && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15">
            {ZOOM_LEVELS.map((z) => (
              <button
                key={z}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoom(z);
                }}
                className={`min-w-[36px] h-7 px-2 rounded-full text-[11px] font-bold tabular-nums transition-colors ${
                  zoom === z ? 'bg-amber-400 text-black' : 'text-white/85 hover:text-white'
                }`}
              >
                {z}x
              </button>
            ))}
          </div>
        )}
      </div>

      {/* PRO FILTERS & EXPOSURE STRIP (WHEN OPEN OR IN PRO MODE) */}
      {(showProDrawer || mode === 'pro') && (
        <div className="bg-[#0B0D12] border-t border-white/10 px-3 py-2 space-y-2 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {FILTER_PRESETS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setActiveFilter(f.key)}
                className={`min-h-[30px] px-3 rounded-full text-[11px] font-medium whitespace-nowrap ${
                  activeFilter === f.key
                    ? 'bg-amber-400 text-black font-semibold'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 max-w-md mx-auto text-[11px] text-slate-300">
            <span className="whitespace-nowrap">আলো (EV): {evBias > 0 ? `+${evBias}` : evBias}</span>
            <input
              type="range"
              min={-30}
              max={30}
              value={evBias}
              onChange={(e) => setEvBias(Number(e.target.value))}
              className="flex-1"
              aria-label="Exposure"
            />
          </div>
        </div>
      )}

      {/* CAMERA MODE CAROUSEL (PHOTO / PORTRAIT / NIGHT / VIDEO / PRO) */}
      <div className="bg-black/95 border-t border-white/10 pt-2 pb-1 px-3 flex items-center justify-center gap-2 sm:gap-4 overflow-x-auto no-scrollbar shrink-0">
        {MODE_OPTIONS.map((m) => (
          <button
            key={m.key}
            type="button"
            disabled={isRecording}
            onClick={() => setMode(m.key)}
            className={`px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
              mode === m.key ? 'text-amber-400 bg-amber-400/15' : 'text-slate-400 hover:text-white'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* BOTTOM SHUTTER DOCK: LEFT = LIVE GALLERY | CENTER = SHUTTER | RIGHT = FLIP CAMERA */}
      <footer className="bg-black px-5 sm:px-10 py-3.5 flex items-center justify-between gap-4 shrink-0">
        {/* Live Gallery Preview Thumbnail */}
        <button
          type="button"
          data-testid="camera-open-gallery-btn"
          onClick={() => {
            stopCamera();
            onOpenGallery();
          }}
          className="w-12 h-12 rounded-xl bg-white/10 border border-white/25 overflow-hidden flex items-center justify-center hover:border-amber-400 transition-colors shrink-0"
          aria-label="গ্যালারি খুলুন"
        >
          {latestMedia?.thumbnailUrl ? (
            <img
              src={latestMedia.thumbnailUrl}
              alt={latestMedia.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <ImageIcon className="w-5 h-5 text-slate-300" />
          )}
        </button>

        {/* Big Pro Shutter Button */}
        <button
          type="button"
          data-testid="digital-camera-shutter-btn"
          onClick={handleShutterClick}
          disabled={isSaving}
          aria-label={mode === 'video' ? 'ভিডিও রেকর্ড' : 'ছবি তুলুন'}
          className="w-[72px] h-[72px] rounded-full border-[3.5px] border-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-50 shrink-0"
        >
          {mode === 'video' ? (
            isRecording ? (
              <span className="w-7 h-7 rounded-md bg-rose-600 flex items-center justify-center">
                <Square className="w-4 h-4 fill-current text-white" />
              </span>
            ) : (
              <span className="w-[56px] h-[56px] rounded-full bg-rose-600 flex items-center justify-center">
                <Video className="w-6 h-6 text-white" />
              </span>
            )
          ) : (
            <span className="w-[58px] h-[58px] rounded-full bg-white hover:bg-amber-50 flex items-center justify-center">
              {isSaving && <Loader2 className="w-6 h-6 animate-spin text-black" />}
            </span>
          )}
        </button>

        {/* Flip Camera */}
        <button
          type="button"
          disabled={isRecording}
          onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
          className="w-12 h-12 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white disabled:opacity-40 shrink-0"
          aria-label="সামনে/পিছনে ক্যামেরা ঘোরান"
        >
          <RefreshCw className="w-5 h-5" />
        </button>
      </footer>
    </div>
  );
};
