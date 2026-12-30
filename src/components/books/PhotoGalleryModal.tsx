import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderSync,
  Heart,
  Image as ImageIcon,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useBackHandler } from '../../hooks/useBackNavigation';
import {
  connectDeviceCameraFolder,
  createGalleryItemFromBlob,
  deleteGalleryMedia,
  disconnectDeviceCameraFolder,
  getConnectedFolderStatus,
  isFolderSyncSupported,
  listGalleryMedia,
  saveGalleryMedia,
  syncConnectedDeviceFolder,
  toggleGalleryFavorite,
  type GalleryMediaItem,
} from '../../services/galleryStorage';

interface PhotoGalleryModalProps {
  onClose: () => void;
  onOpenCamera: () => void;
}

type GalleryFilter = 'all' | 'app_camera' | 'phone_camera' | 'video' | 'favorite';

function formatDayLabel(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const todayStr = now.toDateString();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.toDateString() === todayStr) return 'আজ';
  if (d.toDateString() === yest.toDateString()) return 'গতকাল';
  try {
    return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return d.toLocaleDateString();
  }
}

function formatDuration(sec?: number): string {
  if (!sec || sec <= 0) return '0:01';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const PhotoGalleryModal: React.FC<PhotoGalleryModalProps> = ({
  onClose,
  onOpenCamera,
}) => {
  useBackHandler('photo_gallery_modal', true, onClose, 85);

  const [items, setItems] = useState<GalleryMediaItem[]>([]);
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState<boolean>(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [folderStatus, setFolderStatus] = useState<{
    name: string | null;
    needsPermission: boolean;
  }>({ name: null, needsPermission: false });
  const [notice, setNotice] = useState<string | null>(null);

  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const phoneFilesInputRef = useRef<HTMLInputElement | null>(null);

  const reloadMedia = useCallback(async () => {
    const list = await listGalleryMedia();
    setItems(list);
  }, []);

  const refreshSyncAndMedia = useCallback(
    async (requestPermission = false) => {
      setIsSyncing(true);
      try {
        const added = await syncConnectedDeviceFolder(requestPermission);
        const st = await getConnectedFolderStatus();
        setFolderStatus(st);
        await reloadMedia();
        if (added > 0) {
          setNotice(`ফোনের ক্যামেরা থেকে ${added}টি নতুন ছবি/ভিডিও যুক্ত হয়েছে`);
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [reloadMedia]
  );

  // Initial load + auto-sync whenever returning from Phone's real Camera app!
  useEffect(() => {
    void refreshSyncAndMedia(false);
    const onVisibleOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshSyncAndMedia(false);
      }
    };
    window.addEventListener('focus', onVisibleOrFocus);
    document.addEventListener('visibilitychange', onVisibleOrFocus);
    return () => {
      window.removeEventListener('focus', onVisibleOrFocus);
      document.removeEventListener('visibilitychange', onVisibleOrFocus);
    };
  }, [refreshSyncAndMedia]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const handleConnectDeviceFolder = async () => {
    setIsSyncing(true);
    try {
      const res = await connectDeviceCameraFolder();
      const st = await getConnectedFolderStatus();
      setFolderStatus(st);
      await reloadMedia();
      setNotice(`"${res.name}" ফোল্ডার কানেক্ট হয়েছে (${res.importedCount}টি ছবি সিঙ্ক)`);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setNotice(err?.message || 'ফোল্ডার সংযোগ বাতিল হয়েছে');
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDisconnectFolder = async () => {
    await disconnectDeviceCameraFolder();
    setFolderStatus({ name: null, needsPermission: false });
    setNotice('ফোল্ডার সংযোগ বিচ্ছিন্ন হয়েছে');
  };

  const handleImportFiles = async (
    fileList: FileList | null,
    source: GalleryMediaItem['source']
  ) => {
    if (!fileList || fileList.length === 0) return;
    setIsSyncing(true);
    try {
      let count = 0;
      for (const file of Array.from(fileList)) {
        const item = await createGalleryItemFromBlob(file, {
          source,
          name: file.name,
          createdAt: file.lastModified || Date.now(),
        });
        await saveGalleryMedia(item);
        count++;
      }
      await reloadMedia();
      if (count > 0) {
        setNotice(`${count}টি ফাইল গ্যালারিতে যুক্ত হয়েছে`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'app_camera') return items.filter((i) => i.source === 'app_camera');
    if (filter === 'phone_camera') return items.filter((i) => i.source !== 'app_camera');
    if (filter === 'video') return items.filter((i) => i.kind === 'video');
    if (filter === 'favorite') return items.filter((i) => Boolean(i.favorite));
    return items;
  }, [filter, items]);

  const groupedByDay = useMemo(() => {
    const groups: Array<{ label: string; items: Array<{ item: GalleryMediaItem; flatIdx: number }> }> = [];
    const indexMap = new Map<string, number>();
    filteredItems.forEach((item, flatIdx) => {
      const label = formatDayLabel(item.createdAt);
      if (!indexMap.has(label)) {
        indexMap.set(label, groups.length);
        groups.push({ label, items: [] });
      }
      groups[indexMap.get(label)!].items.push({ item, flatIdx });
    });
    return groups;
  }, [filteredItems]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    await deleteGalleryMedia(Array.from(selectedIds));
    setSelectedIds(new Set());
    setSelectMode(false);
    await reloadMedia();
    setNotice('নির্বাচিত ছবি মুছে ফেলা হয়েছে');
  };

  const handleDownloadItem = (item: GalleryMediaItem) => {
    const a = document.createElement('a');
    a.href = item.dataUrl;
    a.download = item.name || `${item.id}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDeleteSingle = async (item: GalleryMediaItem) => {
    await deleteGalleryMedia([item.id]);
    await reloadMedia();
    setViewerIndex((idx) => {
      if (idx === null) return null;
      const nextLen = filteredItems.length - 1;
      if (nextLen <= 0) return null;
      return Math.min(idx, nextLen - 1);
    });
  };

  const currentViewerItem =
    viewerIndex !== null && filteredItems[viewerIndex] ? filteredItems[viewerIndex] : null;

  return (
    <div
      data-testid="photo-gallery-modal"
      className="fixed inset-0 z-[125] bg-[#0B0E14] text-slate-100 flex flex-col overflow-hidden"
    >
      {/* Hidden Bridge Inputs for Phone's Native Camera & Phone Gallery Picker */}
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleImportFiles(e.target.files, 'phone_camera');
          e.target.value = '';
        }}
      />
      <input
        ref={phoneFilesInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => {
          void handleImportFiles(e.target.files, 'phone_gallery');
          e.target.value = '';
        }}
      />

      {/* TOP GALLERY HEADER */}
      <header className="h-14 px-3 sm:px-5 bg-[#111622] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center shrink-0"
            aria-label="Close Gallery"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white truncate flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-sky-400 shrink-0" />
              <span className="tabular-nums">গ্যালারি ({items.length})</span>
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCamera();
            }}
            className="min-h-[38px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Camera className="w-4 h-4" />
            <span className="hidden sm:inline">ডিজিটাল ক্যামেরা</span>
          </button>
          <button
            type="button"
            onClick={() => nativeCameraInputRef.current?.click()}
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-emerald-300" />
            <span className="hidden md:inline">ফোনের ক্যামেরা</span>
          </button>
          <button
            type="button"
            onClick={() => phoneFilesInputRef.current?.click()}
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-sky-200 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>ছবি আনুন</span>
          </button>
        </div>
      </header>

      {/* DEVICE CAMERA FOLDER AUTO-SYNC STRIP */}
      <div className="px-3 sm:px-5 py-2 bg-[#141A26] border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <FolderSync className="w-4 h-4 text-emerald-400 shrink-0" />
          {folderStatus.name ? (
            <span className="text-slate-200 truncate">
              ফোন ফোল্ডার: <strong className="text-white">{folderStatus.name}</strong>
              {folderStatus.needsPermission ? ' (সিঙ্ক অনুমোদন দিন)' : ' · অটো-সিঙ্ক চালু'}
            </span>
          ) : (
            <span className="text-slate-300 truncate">
              ফোনের আসল ক্যামেরার ছবি সরাসরি পেতে DCIM/Camera ফোল্ডার কানেক্ট করুন
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isSyncing && <Loader2 className="w-4 h-4 animate-spin text-sky-400" />}
          {isFolderSyncSupported() && !folderStatus.name && (
            <button
              type="button"
              onClick={() => void handleConnectDeviceFolder()}
              className="min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap"
            >
              ক্যামেরা ফোল্ডার কানেক্ট
            </button>
          )}
          {folderStatus.name && (
            <>
              <button
                type="button"
                onClick={() => void refreshSyncAndMedia(true)}
                className="min-h-[32px] px-2.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 text-sky-200 text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>সিঙ্ক করুন</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDisconnectFolder()}
                className="min-h-[32px] px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 text-[11px]"
              >
                বিচ্ছিন্ন
              </button>
            </>
          )}
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setSelectMode((v) => !v);
                setSelectedIds(new Set());
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium ${
                selectMode ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-200'
              }`}
            >
              {selectMode ? 'বাতিল' : 'সিলেক্ট'}
            </button>
          )}
        </div>
      </div>

      {/* FILTER TABS */}
      <div className="px-3 sm:px-5 py-2 bg-[#0F131D] border-b border-white/10 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'সব ছবি ও ভিডিও' },
              { key: 'app_camera', label: 'অ্যাপ ক্যামেরা' },
              { key: 'phone_camera', label: 'ফোনের ক্যামেরা' },
              { key: 'video', label: 'ভিডিও' },
              { key: 'favorite', label: 'পছন্দের' },
            ] as Array<{ key: GalleryFilter; label: string }>
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key)}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-medium whitespace-nowrap ${
                filter === t.key ? 'bg-sky-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {selectMode && selectedIds.size > 0 && (
          <button
            type="button"
            onClick={() => void handleDeleteSelected()}
            className="min-h-[34px] px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 tabular-nums"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>মুছুন ({selectedIds.size})</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="px-4 py-2 bg-emerald-950/90 border-b border-emerald-500/30 text-xs text-emerald-200 text-center shrink-0">
          {notice}
        </div>
      )}

      {/* TIMELINE PHOTO & VIDEO GRID */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-5">
        {groupedByDay.length === 0 ? (
          <div className="max-w-md mx-auto mt-12 bg-[#141925] border border-white/10 rounded-2xl p-8 text-center space-y-4">
            <ImageIcon className="w-11 h-11 text-sky-400 mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">গ্যালারি এখনো খালি</p>
              <p className="text-xs text-slate-400 leading-relaxed">
                অ্যাপের ডিজিটাল ক্যামেরা বা ফোনের আসল ক্যামেরায় ছবি তুললে সব ছবি ও ভিডিও এখানে জমা হবে।
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCamera();
                }}
                className="min-h-[42px] px-4 rounded-xl bg-amber-500 text-black text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                <span>ডিজিটাল ক্যামেরা খুলুন</span>
              </button>
              <button
                type="button"
                onClick={() => nativeCameraInputRef.current?.click()}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4 text-emerald-300" />
                <span>ফোনের ক্যামেরা</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="max-w-6xl mx-auto space-y-6">
            {groupedByDay.map((grp) => (
              <section key={grp.label} className="space-y-2.5">
                <h3 className="text-xs font-bold text-slate-300 px-1">{grp.label}</h3>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-1.5 sm:gap-2.5">
                  {grp.items.map(({ item, flatIdx }) => {
                    const isChecked = selectedIds.has(item.id);
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (selectMode) toggleSelect(item.id);
                          else setViewerIndex(flatIdx);
                        }}
                        className={`group relative aspect-square rounded-xl overflow-hidden bg-slate-900 cursor-pointer border ${
                          isChecked ? 'border-rose-500 ring-2 ring-rose-500' : 'border-white/10'
                        }`}
                      >
                        {item.thumbnailUrl ? (
                          <img
                            src={item.thumbnailUrl}
                            alt={item.name}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-slate-800">
                            <Play className="w-7 h-7 text-white/80" />
                          </div>
                        )}

                        {item.kind === 'video' && (
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-white inline-flex items-center gap-1 tabular-nums">
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>{formatDuration(item.durationSec)}</span>
                          </span>
                        )}

                        {item.favorite && (
                          <Heart className="absolute top-1.5 left-1.5 w-3.5 h-3.5 text-rose-400 fill-current drop-shadow" />
                        )}

                        {selectMode && (
                          <span
                            className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full border flex items-center justify-center ${
                              isChecked
                                ? 'bg-rose-600 border-rose-400 text-white'
                                : 'bg-black/60 border-white/70'
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3" />}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {/* FULL-SCREEN LIGHTBOX VIEWER */}
      {currentViewerItem && viewerIndex !== null && (
        <div className="fixed inset-0 z-[135] bg-black flex flex-col">
          <header className="h-14 px-3 sm:px-5 bg-black/80 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setViewerIndex(null)}
              className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs font-medium text-white inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>গ্যালারি</span>
            </button>

            <div className="text-center min-w-0">
              <p className="text-xs font-semibold text-white truncate">{currentViewerItem.name}</p>
              <p className="text-[10px] text-slate-400 tabular-nums">
                {currentViewerItem.width}×{currentViewerItem.height} ·{' '}
                {currentViewerItem.source === 'app_camera' ? 'অ্যাপ ক্যামেরা' : 'ফোনের ক্যামেরা'}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  void toggleGalleryFavorite(currentViewerItem.id).then(reloadMedia);
                }}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 flex items-center justify-center"
                aria-label="Favorite"
              >
                <Heart
                  className={`w-4 h-4 ${
                    currentViewerItem.favorite ? 'text-rose-400 fill-current' : 'text-white'
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() => handleDownloadItem(currentViewerItem)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 flex items-center justify-center text-emerald-300"
                aria-label="Download"
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteSingle(currentViewerItem)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-rose-600/25 flex items-center justify-center text-rose-300"
                aria-label="Delete"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </header>

          <div className="relative flex-1 min-h-0 flex items-center justify-center p-2 sm:p-6">
            {currentViewerItem.kind === 'video' ? (
              <video
                src={currentViewerItem.dataUrl}
                controls
                autoPlay
                playsInline
                className="max-w-full max-h-full rounded-xl"
              />
            ) : (
              <img
                src={currentViewerItem.dataUrl}
                alt={currentViewerItem.name}
                className="max-w-full max-h-full object-contain rounded-lg"
              />
            )}

            {viewerIndex > 0 && (
              <button
                type="button"
                onClick={() => setViewerIndex(viewerIndex - 1)}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 border border-white/20 flex items-center justify-center text-white"
                aria-label="Previous photo"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {viewerIndex < filteredItems.length - 1 && (
              <button
                type="button"
                onClick={() => setViewerIndex(viewerIndex + 1)}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/65 border border-white/20 flex items-center justify-center text-white"
                aria-label="Next photo"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
