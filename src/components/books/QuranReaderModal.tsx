import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  List,
  Loader2,
  Pause,
  Play,
  Volume2,
  X,
} from 'lucide-react';
import { api, type QuranAyah, type QuranSurahData, type QuranSurahMeta } from '../../api';
import { useBackHandler } from '../../hooks/useBackNavigation';

export type QuranDisplayMode = 'arabic_bengali' | 'bengali_only' | 'arabic_only';

interface SavedQuranBookmark {
  surahNumber: number;
  ayahNumber: number;
  updatedAt: number;
}

interface QuranPageData {
  ayahs: QuranAyah[];
  pageNumber: number;
  isSurahCover?: boolean;
}

interface TurningQuranSheet {
  dir: 'next' | 'prev';
  front: QuranPageData;
  back: QuranPageData;
  flipped: boolean;
}

interface QuranReaderModalProps {
  onClose: () => void;
}

const QURAN_BOOKMARK_KEY = 'motherland_quran_progress_v1';

function loadQuranBookmark(): SavedQuranBookmark | null {
  try {
    const raw = localStorage.getItem(QURAN_BOOKMARK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Number(parsed.surahNumber) >= 1) {
      return {
        surahNumber: Math.min(114, Math.max(1, Number(parsed.surahNumber))),
        ayahNumber: Math.max(1, Number(parsed.ayahNumber || 1)),
        updatedAt: Number(parsed.updatedAt || Date.now()),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function paginateSurahAyahs(ayahs: QuranAyah[], mode: QuranDisplayMode): QuranPageData[] {
  const maxUnitsPerPage =
    mode === 'arabic_only' ? 7 : mode === 'bengali_only' ? 4 : 3;

  const pages: QuranPageData[] = [];
  let bucket: QuranAyah[] = [];
  let weight = 0;

  const flush = () => {
    if (bucket.length > 0) {
      pages.push({ ayahs: bucket, pageNumber: pages.length + 1 });
      bucket = [];
      weight = 0;
    }
  };

  for (const ayah of ayahs) {
    const totalChars =
      (mode !== 'bengali_only' ? ayah.arabic.length : 0) +
      (mode !== 'arabic_only' ? ayah.bengaliPronunciation.length + ayah.bengaliMeaning.length : 0);
    const ayahUnits = Math.max(1, Math.ceil(totalChars / 185));

    if (bucket.length > 0 && (weight + ayahUnits > maxUnitsPerPage || bucket.length >= (mode === 'arabic_only' ? 6 : 4))) {
      flush();
    }
    bucket.push(ayah);
    weight += ayahUnits;
  }
  flush();

  if (pages.length === 0) {
    pages.push({ ayahs: [], pageNumber: 1 });
  }
  if (pages.length % 2 === 1) {
    pages.push({ ayahs: [], pageNumber: pages.length + 1 });
  }
  return pages;
}

function toBengaliDigits(n: number | string): string {
  const map = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return String(n).replace(/\d/g, (d) => map[Number(d)] || d);
}

export const QuranReaderModal: React.FC<QuranReaderModalProps> = ({ onClose }) => {
  const savedBookmarkInitial = useMemo(() => loadQuranBookmark(), []);
  const [savedBookmark, setSavedBookmark] = useState<SavedQuranBookmark | null>(savedBookmarkInitial);

  const [surahs, setSurahs] = useState<QuranSurahMeta[]>([]);
  const [activeSurahNumber, setActiveSurahNumber] = useState<number>(savedBookmarkInitial?.surahNumber || 1);
  const [surahData, setSurahData] = useState<QuranSurahData | null>(null);
  const [isLoadingSurah, setIsLoadingSurah] = useState(true);
  const [surahLoadError, setSurahLoadError] = useState(false);

  const [bookPhase, setBookPhase] = useState<'closed' | 'opening' | 'open'>('closed');
  const [spreadIndex, setSpreadIndex] = useState<number>(0);
  const [turningSheet, setTurningSheet] = useState<TurningQuranSheet | null>(null);
  const [showSurahDrawer, setShowSurahDrawer] = useState(false);
  const [surahSearch, setSurahSearch] = useState('');

  // Bottom-right clean text mode: 'শুধু বাংলা' | 'আরবি ও বাংলা' | 'শুধু আরবি'
  const [displayMode, setDisplayMode] = useState<QuranDisplayMode>('arabic_bengali');

  // Interactive Ayah tap & continuous Qirat + Bengali narration playback
  const [selectedAyahNum, setSelectedAyahNum] = useState<number | null>(savedBookmarkInitial?.ayahNumber || null);
  const [playingAyahNum, setPlayingAyahNum] = useState<number | null>(null);
  const [playbackStage, setPlaybackStage] = useState<'idle' | 'arabic' | 'bengali'>('idle');
  const playbackAbortRef = useRef<AbortController | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsBlobUrlCacheRef = useRef<Map<string, string>>(new Map());

  // Long-press bookmark icon-only popover
  const [longPressBookmark, setLongPressBookmark] = useState<{
    x: number;
    y: number;
    ayahNumber: number;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const spreadStageRef = useRef<HTMLDivElement | null>(null);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [isViewportPortrait, setIsViewportPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  const stopAllPlayback = useCallback(() => {
    if (playbackAbortRef.current) {
      playbackAbortRef.current.abort();
      playbackAbortRef.current = null;
    }
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // Ignore cleanup errors
      }
      activeAudioRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // Ignore speechSynthesis absence
    }
    setPlayingAyahNum(null);
    setPlaybackStage('idle');
  }, []);

  const exitLandscape = useCallback(() => {
    try {
      const ori = (screen as any)?.orientation;
      if (ori && typeof ori.unlock === 'function') ori.unlock();
    } catch {
      // Ignore unsupported orientation lock
    }
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore fullscreen exit failure
    }
  }, []);

  const enterLandscape = useCallback(() => {
    try {
      const docEl = document.documentElement;
      if (!document.fullscreenElement && typeof docEl.requestFullscreen === 'function') {
        void docEl.requestFullscreen().catch(() => {});
      }
    } catch {
      // Ignore iframe fullscreen errors
    }
    try {
      const ori = (screen as any)?.orientation;
      if (ori && typeof ori.lock === 'function') {
        void ori.lock('landscape').catch(() => {});
      }
    } catch {
      // Portrait CSS fallback handles layout seamlessly
    }
  }, []);

  const handleClose = useCallback(() => {
    stopAllPlayback();
    exitLandscape();
    onClose();
  }, [stopAllPlayback, exitLandscape, onClose]);

  useBackHandler(
    'quran-reader-modal',
    true,
    () => {
      if (showSurahDrawer) {
        setShowSurahDrawer(false);
      } else {
        handleClose();
      }
    },
    45
  );

  useEffect(() => {
    enterLandscape();
    const updateOri = () => setIsViewportPortrait(window.innerHeight > window.innerWidth);
    updateOri();
    window.addEventListener('resize', updateOri);
    window.addEventListener('orientationchange', updateOri);
    return () => {
      window.removeEventListener('resize', updateOri);
      window.removeEventListener('orientationchange', updateOri);
      stopAllPlayback();
      exitLandscape();
      // Cleanup cached blob URLs
      for (const url of ttsBlobUrlCacheRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      ttsBlobUrlCacheRef.current.clear();
    };
  }, [enterLandscape, exitLandscape, stopAllPlayback]);

  // Fetch complete 114 Surahs list once
  useEffect(() => {
    let cancelled = false;
    api.getQuranSurahs().then((res) => {
      if (!cancelled && Array.isArray(res?.surahs)) {
        setSurahs(res.surahs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load selected Surah verified Arabic + Bengali transliteration + Bengali translation + Qirat audio
  useEffect(() => {
    let cancelled = false;
    setIsLoadingSurah(true);
    setSurahLoadError(false);
    api
      .getQuranSurah(activeSurahNumber)
      .then((data) => {
        if (!cancelled) {
          if (data && data.ayahs?.length > 0) {
            setSurahData(data);
          } else {
            setSurahLoadError(true);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setSurahLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSurah(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSurahNumber]);

  const pages = useMemo(() => {
    if (!surahData?.ayahs?.length) return [];
    return paginateSurahAyahs(surahData.ayahs, displayMode);
  }, [surahData, displayMode]);

  // Jump cleanly to saved bookmark spread when Surah loads
  useEffect(() => {
    if (!pages.length || !savedBookmark || savedBookmark.surahNumber !== activeSurahNumber) {
      setSpreadIndex(0);
      return;
    }
    const targetPageIdx = pages.findIndex((p) =>
      p.ayahs.some((a) => a.numberInSurah === savedBookmark.ayahNumber)
    );
    if (targetPageIdx >= 0) {
      setSpreadIndex(targetPageIdx - (targetPageIdx % 2));
    } else {
      setSpreadIndex(0);
    }
  }, [pages, savedBookmark, activeSurahNumber]);

  const handleOpenCover = useCallback(() => {
    if (bookPhase !== 'closed') return;
    setBookPhase('opening');
    window.setTimeout(() => {
      setBookPhase('open');
    }, 520);
  }, [bookPhase]);

  const turnPageNext = useCallback(() => {
    if (turningSheet || bookPhase !== 'open') return;
    setLongPressBookmark(null);
    if (spreadIndex + 2 < pages.length) {
      const front = pages[spreadIndex + 1] || { ayahs: [], pageNumber: spreadIndex + 2 };
      const back = pages[spreadIndex + 2] || { ayahs: [], pageNumber: spreadIndex + 3 };
      setTurningSheet({ dir: 'next', front, back, flipped: false });
      window.setTimeout(() => {
        setTurningSheet((prev) => (prev ? { ...prev, flipped: true } : null));
      }, 20);
      window.setTimeout(() => {
        setSpreadIndex((idx) => idx + 2);
        setTurningSheet(null);
      }, 480);
    } else if (activeSurahNumber < 114) {
      stopAllPlayback();
      setActiveSurahNumber((n) => Math.min(114, n + 1));
      setSpreadIndex(0);
    }
  }, [turningSheet, bookPhase, spreadIndex, pages, activeSurahNumber, stopAllPlayback]);

  const turnPagePrev = useCallback(() => {
    if (turningSheet || bookPhase !== 'open') return;
    setLongPressBookmark(null);
    if (spreadIndex >= 2) {
      const front = pages[spreadIndex] || { ayahs: [], pageNumber: spreadIndex + 1 };
      const back = pages[spreadIndex - 1] || { ayahs: [], pageNumber: spreadIndex };
      setTurningSheet({ dir: 'prev', front, back, flipped: false });
      window.setTimeout(() => {
        setTurningSheet((prev) => (prev ? { ...prev, flipped: true } : null));
      }, 20);
      window.setTimeout(() => {
        setSpreadIndex((idx) => Math.max(0, idx - 2));
        setTurningSheet(null);
      }, 480);
    } else if (activeSurahNumber > 1) {
      stopAllPlayback();
      setActiveSurahNumber((n) => Math.max(1, n - 1));
      setSpreadIndex(0);
    } else {
      setBookPhase('closed');
    }
  }, [turningSheet, bookPhase, spreadIndex, pages, activeSurahNumber, stopAllPlayback]);

  // Helper to pre-fetch & play consistent Bangladeshi male voice for Quran Bengali meaning
  const getBengaliTtsUrl = useCallback(async (text: string, signal: AbortSignal): Promise<string | null> => {
    const clean = text.trim();
    if (!clean) return null;
    const cacheKey = `quran-male-bn:${clean}`;
    const cached = ttsBlobUrlCacheRef.current.get(cacheKey);
    if (cached) return cached;
    const url = await api.fetchPleasantTtsAudioUrl(clean, {
      lang: 'bn',
      mode: 'quran-male-bn',
      style: 'Dignified, calm, fixed Bangladeshi male Quran translator voice',
      signal,
    });
    if (url) {
      ttsBlobUrlCacheRef.current.set(cacheKey, url);
    }
    return url;
  }, []);

  const playAudioUrlAsync = useCallback((url: string, signal: AbortSignal): Promise<void> => {
    return new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      const cleanup = () => {
        audio.onended = null;
        audio.onerror = null;
        signal.removeEventListener('abort', onAbort);
        if (activeAudioRef.current === audio) activeAudioRef.current = null;
      };
      const onAbort = () => {
        try {
          audio.pause();
        } catch {
          // Ignore
        }
        cleanup();
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      audio.onended = () => {
        cleanup();
        resolve();
      };
      audio.onerror = () => {
        cleanup();
        resolve();
      };
      void audio.play().catch(() => {
        cleanup();
        resolve();
      });
    });
  }, []);

  const speakBrowserFallbackAsync = useCallback((text: string, signal: AbortSignal): Promise<void> => {
    return new Promise((resolve) => {
      if (signal.aborted || typeof window === 'undefined' || !window.speechSynthesis) {
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const voices = window.speechSynthesis.getVoices?.() || [];
        // Never switch to an English or female voice for Quran Bengali recitation
        const maleBn =
          voices.find(
            (v) =>
              /^bn/i.test(v.lang) &&
              /pradeep|bashkar|male|man|rishi/i.test(`${v.name} ${v.voiceURI}`)
          ) ||
          voices.find(
            (v) => /^bn/i.test(v.lang) && !/tanishaa|nabanita|female|woman/i.test(`${v.name} ${v.voiceURI}`)
          );
        if (!maleBn) {
          resolve();
          return;
        }
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'bn-BD';
        utter.voice = maleBn;
        utter.rate = 0.93;
        utter.pitch = 0.86;
        const onAbort = () => {
          window.speechSynthesis.cancel();
          resolve();
        };
        signal.addEventListener('abort', onAbort, { once: true });
        utter.onend = () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        };
        utter.onerror = () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        };
        window.speechSynthesis.speak(utter);
      } catch {
        resolve();
      }
    });
  }, []);

  // Continuous Ayah-by-Ayah Recitation Engine obeying displayMode ('arabic_only' | 'bengali_only' | 'arabic_bengali')
  const startAyahPlayback = useCallback(
    async (startAyahNumber: number) => {
      if (!surahData?.ayahs?.length) return;
      stopAllPlayback();

      const ac = new AbortController();
      playbackAbortRef.current = ac;
      const startIndex = Math.max(
        0,
        surahData.ayahs.findIndex((a) => a.numberInSurah === startAyahNumber)
      );

      for (let i = startIndex; i < surahData.ayahs.length; i++) {
        if (ac.signal.aborted) break;
        const ayah = surahData.ayahs[i];
        setSelectedAyahNum(ayah.numberInSurah);
        setPlayingAyahNum(ayah.numberInSurah);

        // Ensure page containing this Ayah is visible in the 2-page spread!
        const pageIdx = pages.findIndex((p) => p.ayahs.some((a) => a.numberInSurah === ayah.numberInSurah));
        if (pageIdx >= 0) {
          const targetSpread = pageIdx - (pageIdx % 2);
          setSpreadIndex((prev) => (prev !== targetSpread ? targetSpread : prev));
        }

        // Pre-warm next 2 Ayahs' male Bengali narration so voice never drops or switches
        if (displayMode !== 'arabic_only') {
          for (const offset of [1, 2]) {
            const upcoming = surahData.ayahs[i + offset];
            if (upcoming?.bengaliMeaning) {
              void getBengaliTtsUrl(upcoming.bengaliMeaning, ac.signal);
            }
          }
        }

        // Step A: Arabic Qirat recitation (in 'arabic_bengali' or 'arabic_only')
        if (displayMode !== 'bengali_only' && ayah.audioUrl) {
          setPlaybackStage('arabic');
          // Preload Bengali voice in parallel while Arabic Qirat plays!
          const bnPrePromise =
            displayMode === 'arabic_bengali' && ayah.bengaliMeaning
              ? getBengaliTtsUrl(ayah.bengaliMeaning, ac.signal)
              : Promise.resolve(null);
          await playAudioUrlAsync(ayah.audioUrl, ac.signal);
          if (ac.signal.aborted) break;

          // Step B: Bengali Meaning in warm pleasant voice
          if (displayMode === 'arabic_bengali' && ayah.bengaliMeaning) {
            setPlaybackStage('bengali');
            const bnUrl = await bnPrePromise;
            if (ac.signal.aborted) break;
            if (bnUrl) {
              await playAudioUrlAsync(bnUrl, ac.signal);
            } else {
              await speakBrowserFallbackAsync(ayah.bengaliMeaning, ac.signal);
            }
          }
        } else if (displayMode === 'bengali_only' && ayah.bengaliMeaning) {
          setPlaybackStage('bengali');
          const bnUrl = await getBengaliTtsUrl(ayah.bengaliMeaning, ac.signal);
          if (ac.signal.aborted) break;
          if (bnUrl) {
            await playAudioUrlAsync(bnUrl, ac.signal);
          } else {
            await speakBrowserFallbackAsync(ayah.bengaliMeaning, ac.signal);
          }
        }
      }

      if (!ac.signal.aborted) {
        setPlayingAyahNum(null);
        setPlaybackStage('idle');
      }
    },
    [surahData, pages, displayMode, stopAllPlayback, getBengaliTtsUrl, playAudioUrlAsync, speakBrowserFallbackAsync]
  );

  // Save Quran bookmark at chosen Ayah
  const saveBookmarkAt = useCallback(
    (ayahNumber: number) => {
      const next: SavedQuranBookmark = {
        surahNumber: activeSurahNumber,
        ayahNumber,
        updatedAt: Date.now(),
      };
      setSavedBookmark(next);
      setLongPressBookmark(null);
      try {
        localStorage.setItem(QURAN_BOOKMARK_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage limits
      }
    },
    [activeSurahNumber]
  );

  // Pointer Long-Press Detection inside spread pages (shows Bookmark ICON ONLY popup!)
  const handlePointerDownPage = useCallback((e: React.PointerEvent, defaultAyahNum: number) => {
    if (bookPhase !== 'open') return;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    pressOriginRef.current = { x: e.clientX, y: e.clientY };
    const rect = spreadStageRef.current?.getBoundingClientRect();
    const relX = rect ? e.clientX - rect.left : 140;
    const relY = rect ? e.clientY - rect.top : 120;

    longPressTimerRef.current = window.setTimeout(() => {
      setLongPressBookmark({
        x: Math.max(24, Math.min(relX, (rect?.width || 420) - 48)),
        y: Math.max(24, Math.min(relY, (rect?.height || 260) - 48)),
        ayahNumber: defaultAyahNum,
      });
    }, 430);
  }, [bookPhase]);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  }, []);

  const handlePointerMovePage = useCallback((e: React.PointerEvent) => {
    if (!pressOriginRef.current || !longPressTimerRef.current) return;
    const dx = Math.abs(e.clientX - pressOriginRef.current.x);
    const dy = Math.abs(e.clientY - pressOriginRef.current.y);
    if (dx > 10 || dy > 10) cancelLongPress();
  }, [cancelLongPress]);

  const handleSpreadTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleSpreadTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const deltaHorizontal = isViewportPortrait ? t.clientY - start.y : t.clientX - start.x;
    if (Math.abs(deltaHorizontal) < 48) return;
    if (bookPhase === 'closed') {
      if (deltaHorizontal < 0) handleOpenCover();
      return;
    }
    if (deltaHorizontal < 0) turnPageNext();
    else turnPagePrev();
  };

  const filteredSurahs = useMemo(() => {
    const q = surahSearch.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      (s) =>
        String(s.number).includes(q) ||
        s.englishName.toLowerCase().includes(q) ||
        s.bengaliName.toLowerCase().includes(q) ||
        s.meaningBengali.toLowerCase().includes(q) ||
        s.arabicName.includes(q)
    );
  }, [surahs, surahSearch]);

  const renderQuranPageSheet = (pageData: QuranPageData | undefined, side: 'left' | 'right') => {
    const firstAyahNum = pageData?.ayahs?.[0]?.numberInSurah || 1;
    const isPageBookmarked =
      savedBookmark &&
      savedBookmark.surahNumber === activeSurahNumber &&
      pageData?.ayahs?.some((a) => a.numberInSurah === savedBookmark.ayahNumber);

    return (
      <div
        onPointerDown={(e) => handlePointerDownPage(e, firstAyahNum)}
        onPointerUp={cancelLongPress}
        onPointerCancel={cancelLongPress}
        onPointerMove={handlePointerMovePage}
        className="relative w-full h-full bg-[#F8F1DE] text-[#1D1B17] px-4 sm:px-6 py-3 sm:py-4 flex flex-col justify-between overflow-hidden select-none"
      >
        {/* Spine crease shadow */}
        <div
          className={`pointer-events-none absolute inset-y-0 ${side === 'left' ? 'right-0' : 'left-0'} w-6 ${
            side === 'left'
              ? 'bg-gradient-to-l from-[#7B6540]/20 to-transparent'
              : 'bg-gradient-to-r from-[#7B6540]/20 to-transparent'
          }`}
        />

        {/* Top Mushaf Header */}
        <div className="flex items-center justify-between text-[10px] border-b border-[#B7995B]/30 pb-1 shrink-0 text-[#5C492A]">
          <span className="font-medium truncate">
            {side === 'left'
              ? `${toBengaliDigits(activeSurahNumber)}. ${surahData?.surah.bengaliName || ''}${surahData?.surah.meaningBengali ? ` (${surahData.surah.meaningBengali})` : ''}`
              : surahData?.surah.arabicName || ''}
          </span>
          <div className="flex items-center gap-1.5">
            {isPageBookmarked && <Bookmark className="w-3 h-3 fill-amber-600 text-amber-600" />}
            <span>পৃষ্ঠা {toBengaliDigits(pageData?.pageNumber || 1)}</span>
          </div>
        </div>

        {/* Bismillah Banner on First Page of Surah */}
        {pageData?.pageNumber === 1 && surahData?.bismillahPre && (
          <div className="text-center py-1 border-b border-[#B7995B]/20 shrink-0 space-y-0.5">
            {displayMode !== 'bengali_only' && (
              <p
                className="text-base sm:text-lg font-normal tracking-wide text-[#0F4C3A] font-['Amiri','Noto_Naskh_Arabic',serif]"
                dir="rtl"
              >
                بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
              </p>
            )}
            {displayMode !== 'arabic_only' && (
              <p className="text-[11px] font-light text-[#5C492A]">
                পরম করুণাময় অতি দয়ালু আল্লাহর নামে।
              </p>
            )}
          </div>
        )}

        {/* Ayahs List */}
        <div className="flex-1 overflow-y-auto no-scrollbar py-1.5 space-y-2.5">
          {!pageData || pageData.ayahs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-[#6B5D47] font-light">
              {activeSurahNumber < 114 ? 'পরবর্তী সূরা দেখতে ডান পাশে ট্যাপ করুন →' : 'খতমে কুরআন সমাপ্ত।'}
            </div>
          ) : (
            pageData.ayahs.map((ayah) => {
              const isSelected = selectedAyahNum === ayah.numberInSurah;
              const isPlaying = playingAyahNum === ayah.numberInSurah;
              const isBookmarkedHere =
                savedBookmark?.surahNumber === activeSurahNumber &&
                savedBookmark?.ayahNumber === ayah.numberInSurah;

              return (
                <div
                  key={ayah.globalNumber}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLongPressBookmark(null);
                    setSelectedAyahNum(ayah.numberInSurah);
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    handlePointerDownPage(e, ayah.numberInSurah);
                  }}
                  onPointerUp={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  onPointerMove={handlePointerMovePage}
                  className={`rounded-xl px-2.5 py-2 transition-colors cursor-pointer border ${
                    isPlaying
                      ? 'bg-[#0F4C3A]/12 border-[#0F4C3A]/55'
                      : isSelected
                        ? 'bg-[#E9DBB9]/75 border-[#B7995B]/60'
                        : 'border-transparent hover:bg-[#EFE4C7]/60'
                  }`}
                >
                  {/* Ayah Number Badge + Interactive Play Button on Tap */}
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-[#0F4C3A]/10 text-[#0F4C3A] text-[10px] font-medium">
                        আয়াত {toBengaliDigits(ayah.numberInSurah)}
                      </span>
                      {isBookmarkedHere && <Bookmark className="w-3 h-3 fill-amber-600 text-amber-600" />}
                    </div>

                    {(isSelected || isPlaying) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isPlaying) {
                            stopAllPlayback();
                          } else {
                            void startAyahPlayback(ayah.numberInSurah);
                          }
                        }}
                        className={`min-h-[26px] px-2 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 shadow-sm transition-colors ${
                          isPlaying
                            ? 'bg-emerald-700 text-white'
                            : 'bg-[#0F4C3A] text-amber-100 hover:bg-[#136049]'
                        }`}
                        aria-label={isPlaying ? 'Pause recitation' : 'Play Ayah'}
                      >
                        {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                        <span>
                          {isPlaying
                            ? playbackStage === 'arabic'
                              ? 'তেলাওয়াত'
                              : 'বাংলা'
                            : 'শুনুন'}
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Layer 1: Original Uthmani Arabic */}
                  {displayMode !== 'bengali_only' && (
                    <p
                      dir="rtl"
                      className="text-right text-lg sm:text-xl leading-[1.95] font-normal text-[#10251D] pb-1 font-['Amiri','Noto_Naskh_Arabic',serif]"
                    >
                      {ayah.arabic}
                    </p>
                  )}

                  {/* Layer 2: Bengali Pronunciation (উচ্চারণ) */}
                  {displayMode !== 'arabic_only' && ayah.bengaliPronunciation && (
                    <p className="text-[11px] sm:text-xs font-light text-[#6B4A1E] leading-relaxed">
                      {ayah.bengaliPronunciation}
                    </p>
                  )}

                  {/* Layer 3: Bengali Translation / Meaning (অর্থ) */}
                  {displayMode !== 'arabic_only' && (
                    <p className="text-xs sm:text-[13px] font-light text-[#1F1C17] leading-relaxed mt-0.5">
                      {ayah.bengaliMeaning}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Cue */}
        <div className="flex items-center justify-between text-[9.5px] text-[#6B5D47] border-t border-[#B7995B]/25 pt-1 shrink-0">
          <span>{side === 'left' ? '← পূর্ববর্তী' : ''}</span>
          <span>সূরা {toBengaliDigits(activeSurahNumber)} / ১১৪</span>
          <span>{side === 'right' ? 'পরবর্তী →' : ''}</span>
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="quran-reader-modal"
      onTouchStart={handleSpreadTouchStart}
      onTouchEnd={handleSpreadTouchEnd}
      className={
        isViewportPortrait
          ? 'fixed top-1/2 left-1/2 w-[100dvh] h-[100dvw] -translate-x-1/2 -translate-y-1/2 rotate-90 z-[90] bg-[#0B1712] text-amber-50 flex flex-col overflow-hidden select-none'
          : 'fixed inset-0 z-[90] bg-[#0B1712] text-amber-50 flex flex-col overflow-hidden select-none'
      }
    >
      {/* Top Quran Header */}
      <header className="px-3 sm:px-5 py-1.5 bg-[#08120E]/95 border-b border-amber-300/15 flex items-center justify-between gap-2 shrink-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            className="min-w-[38px] min-h-[38px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
            aria-label="Close Quran reader"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-semibold text-amber-100 truncate">
              আল-কুরআনুল কারীম · {toBengaliDigits(activeSurahNumber)}. {surahData?.surah.bengaliName || 'Al-Fatihah'}
            </h2>
            <p className="text-[10px] text-amber-200/70 truncate">
              {surahData?.surah.meaningBengali ? `${surahData.surah.meaningBengali} · ` : ''}
              {surahData?.surah.revelationType || 'মক্কী'} · আয়াত {toBengaliDigits(surahData?.surah.ayahCount || 7)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {playingAyahNum && (
            <button
              type="button"
              onClick={stopAllPlayback}
              className="min-h-[34px] px-2.5 rounded-lg bg-rose-700/90 hover:bg-rose-600 text-[11px] font-medium text-white inline-flex items-center gap-1"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>থামান ({toBengaliDigits(playingAyahNum)})</span>
            </button>
          )}

          {!playingAyahNum && bookPhase === 'open' && surahData?.ayahs?.length && (
            <button
              type="button"
              onClick={() => void startAyahPlayback(selectedAyahNum || pages[spreadIndex]?.ayahs?.[0]?.numberInSurah || 1)}
              className="min-h-[34px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-[11px] font-medium text-white inline-flex items-center gap-1"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>তেলাওয়াত শুনুন</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSurahDrawer((v) => !v)}
            className="min-h-[34px] px-2.5 rounded-lg border border-amber-300/25 bg-white/5 hover:bg-white/10 text-[11px] font-medium text-amber-100 inline-flex items-center gap-1"
          >
            <List className="w-3.5 h-3.5" />
            <span>১১৪ সূরা</span>
          </button>
        </div>
      </header>

      {/* Optional 114-Surah Quick Drawer */}
      {showSurahDrawer && (
        <div className="bg-[#0F2019] border-b border-amber-300/20 max-h-52 overflow-y-auto px-4 py-2.5 space-y-2 shrink-0 z-30">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={surahSearch}
              onChange={(e) => setSurahSearch(e.target.value)}
              placeholder="সূরার নাম বা নম্বর লিখুন (১–১১৪)..."
              className="flex-1 min-h-[34px] px-3 rounded-lg bg-black/30 border border-amber-300/25 text-xs text-white placeholder:text-amber-200/45 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowSurahDrawer(false)}
              className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white"
              aria-label="Close surah list"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-1.5">
            {filteredSurahs.map((s) => (
              <button
                key={s.number}
                type="button"
                onClick={() => {
                  stopAllPlayback();
                  setActiveSurahNumber(s.number);
                  setShowSurahDrawer(false);
                  setSpreadIndex(0);
                  if (bookPhase === 'closed') handleOpenCover();
                }}
                className={`px-2.5 py-1.5 rounded-lg text-left text-[11px] border transition-colors ${
                  s.number === activeSurahNumber
                    ? 'bg-emerald-700 border-amber-300/50 text-white font-semibold'
                    : 'bg-black/25 border-white/10 text-amber-100/90 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate">{toBengaliDigits(s.number)}. {s.bengaliName}</span>
                  <span className="text-[11px] opacity-80 shrink-0">{s.arabicName}</span>
                </div>
                <div className="text-[9.5px] opacity-65 truncate">
                  {s.meaningBengali} · {toBengaliDigits(s.ayahCount)} আয়াত
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Stage Area */}
      <div className="flex-1 relative flex items-center justify-center p-2 sm:p-4 bg-[radial-gradient(ellipse_at_center,_#183629_0%,_#08110D_100%)] overflow-hidden">
        {bookPhase === 'closed' || bookPhase === 'opening' ? (
          /* CLOSED 3D ORNATE QURAN HARDCOVER */
          <div className="flex flex-col items-center justify-center w-full h-full [perspective:1600px]">
            <button
              type="button"
              onClick={handleOpenCover}
              className="group relative h-[78%] max-h-[410px] aspect-[5/8] [transform-style:preserve-3d] focus:outline-none"
            >
              <div className="absolute inset-0 rounded-r-xl bg-[#EFE5CA] border-y-4 border-r-4 border-[#0E2F23] shadow-2xl flex items-center justify-center p-4">
                <span className="text-xs text-[#2B2418]">কুরআন খুলছে...</span>
              </div>
              <div className="absolute top-1 -right-2.5 bottom-1 w-3 rounded-r-md bg-gradient-to-r from-[#D5C9A8] via-[#F4EBD3] to-[#C8B994] border-y border-r border-amber-700/30" />

              <div
                className={`relative w-full h-full rounded-l-sm rounded-r-xl overflow-hidden shadow-[14px_18px_36px_rgba(0,0,0,0.8)] flex origin-left transition-transform duration-500 ease-in-out [transform-style:preserve-3d] ${
                  bookPhase === 'opening'
                    ? '[transform:rotateY(-155deg)]'
                    : '[transform:rotateY(-6deg)] group-hover:[transform:rotateY(-14deg)]'
                }`}
              >
                <div className="w-5 h-full shrink-0 bg-gradient-to-r from-[#062016] to-[#134B36] border-r border-amber-300/35" />
                <div className="flex-1 h-full bg-gradient-to-br from-[#0F4632] via-[#0B3324] to-[#061D14] p-4 flex flex-col justify-between">
                  <div className="border-2 border-amber-300/50 rounded-lg p-3 h-full flex flex-col justify-between text-center">
                    <span className="text-[10px] tracking-[0.2em] text-amber-200/80 uppercase">
                      القرآن الكريم
                    </span>
                    <div className="space-y-2">
                      <div className="w-16 h-16 mx-auto rounded-full border-2 border-amber-300/55 bg-amber-400/10 flex items-center justify-center text-xl text-amber-200">
                        ﷽
                      </div>
                      <h2 className="text-lg sm:text-xl font-bold text-amber-100">আল-কুরআন</h2>
                      <p className="text-[11px] text-amber-200/80 font-light">
                        বাংলা উচ্চারণ, অর্থ ও তেলাওয়াতসহ
                      </p>
                    </div>
                    <span className="text-[10px] text-amber-200/75">
                      {savedBookmark ? `সূরা ${toBengaliDigits(savedBookmark.surahNumber)} থেকে পড়া চালু করুন →` : 'খুলতে ট্যাপ করুন →'}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          </div>
        ) : isLoadingSurah ? (
          <div className="w-full max-w-4xl h-[90%] rounded-xl bg-[#0D3324] p-2.5 shadow-2xl flex items-center justify-center">
            <div className="w-full h-full rounded-lg bg-[#F8F1DE] text-[#1D1B17] flex flex-col items-center justify-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-[#0F4C3A]" />
              <p className="text-xs font-light">পবিত্র কুরআনের পৃষ্ঠা সাজানো হচ্ছে...</p>
            </div>
          </div>
        ) : surahLoadError || !surahData ? (
          <div className="w-full max-w-md rounded-2xl bg-[#112A20] border border-amber-300/25 p-6 text-center space-y-3">
            <p className="text-sm font-medium text-amber-100">সূরাটি লোড করতে সমস্যা হয়েছে</p>
            <button
              type="button"
              onClick={() => setActiveSurahNumber((n) => n)}
              className="px-4 py-2 rounded-xl bg-emerald-700 text-xs font-medium text-white"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : (
          /* OPEN 2-PAGE MUSHAF SPREAD WITH 3D FLIP + BOTTOM-RIGHT TEXT MODE CONTROLS */
          <div className="w-full max-w-5xl h-[94%] max-h-[590px] flex items-center gap-2 sm:gap-3 relative">
            <button
              type="button"
              onClick={turnPagePrev}
              className="w-8 sm:w-10 h-14 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
              aria-label="Previous Quran page"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div
              ref={spreadStageRef}
              className="flex-1 h-full relative rounded-xl p-[6px] sm:p-[9px] bg-gradient-to-b from-[#0E3F2C] via-[#0A2D1F] to-[#061D14] shadow-[0_24px_60px_rgba(0,0,0,0.88)] border border-amber-300/30 [perspective:2000px]"
            >
              <div className="relative w-full h-full flex rounded-md overflow-hidden border-x-[6px] border-[#DFD2B0]">
                <div className="w-1/2 h-full border-r border-[#A68F5E]/35 overflow-hidden relative">
                  {renderQuranPageSheet(pages[spreadIndex], 'left')}
                </div>
                <div className="w-1/2 h-full overflow-hidden relative">
                  {renderQuranPageSheet(pages[spreadIndex + 1], 'right')}
                </div>

                {/* 3D Animated Turning Sheet */}
                {turningSheet && (
                  <div
                    className={`pointer-events-none absolute top-0 bottom-0 w-1/2 [transform-style:preserve-3d] transition-transform duration-500 ease-in-out ${
                      turningSheet.dir === 'next'
                        ? `right-0 origin-left ${turningSheet.flipped ? '[transform:rotateY(-180deg)]' : '[transform:rotateY(0deg)]'}`
                        : `left-0 origin-right ${turningSheet.flipped ? '[transform:rotateY(180deg)]' : '[transform:rotateY(0deg)]'}`
                    }`}
                  >
                    <div className="absolute inset-0 [backface-visibility:hidden] shadow-2xl overflow-hidden">
                      {renderQuranPageSheet(turningSheet.front, turningSheet.dir === 'next' ? 'right' : 'left')}
                    </div>
                    <div className="absolute inset-0 [transform:rotateY(180deg)] [backface-visibility:hidden] shadow-2xl overflow-hidden">
                      {renderQuranPageSheet(turningSheet.back, turningSheet.dir === 'next' ? 'left' : 'right')}
                    </div>
                  </div>
                )}
              </div>

              {/* Long-Press Bookmark ICON-ONLY Button (Zero Text!) */}
              {longPressBookmark && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    saveBookmarkAt(longPressBookmark.ayahNumber);
                  }}
                  style={{
                    left: `${longPressBookmark.x}px`,
                    top: `${longPressBookmark.y}px`,
                  }}
                  aria-label="Bookmark Quran page"
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-[#0F4C3A] text-amber-300 border border-amber-300/60 shadow-xl flex items-center justify-center hover:scale-105 transition-transform"
                >
                  <Bookmark className="w-4 h-4 fill-current" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={turnPageNext}
              className="w-8 sm:w-10 h-14 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
              aria-label="Next Quran page"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {/* Bottom-Right Light Subtle Mode Controls: 'শুধু বাংলা' | 'আরবি ও বাংলা' | 'শুধু আরবি' */}
            <div className="absolute bottom-1.5 right-11 sm:right-14 z-30 flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#081510]/65 backdrop-blur-sm border border-amber-200/15 text-[10px]">
              {(
                [
                  { key: 'bengali_only', label: 'শুধু বাংলা' },
                  { key: 'arabic_bengali', label: 'আরবি ও বাংলা' },
                  { key: 'arabic_only', label: 'শুধু আরবি' },
                ] as Array<{ key: QuranDisplayMode; label: string }>
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => {
                    setDisplayMode(m.key);
                    if (playingAyahNum) stopAllPlayback();
                  }}
                  className={`px-1.5 py-0.5 rounded transition-colors font-light ${
                    displayMode === m.key
                      ? 'text-amber-300 underline underline-offset-4'
                      : 'text-amber-100/65 hover:text-amber-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
