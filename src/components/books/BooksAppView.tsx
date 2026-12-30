import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  Camera,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Loader2,
  Moon,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import {
  api,
  type BookCatalogItem,
  type BookCategory,
  type BookReaderContent,
  type EducationClassLevel,
  type EducationCountry,
} from '../../api';
import { useBackHandler } from '../../hooks/useBackNavigation';
import { QuranReaderModal } from './QuranReaderModal';

const LazyPdfStudioModal = lazy(() =>
  import('./PdfStudioModal').then((mod) => ({ default: mod.PdfStudioModal }))
);
const LazyDigitalCameraModal = lazy(() =>
  import('./DigitalCameraModal').then((mod) => ({ default: mod.DigitalCameraModal }))
);
const LazyPhotoGalleryModal = lazy(() =>
  import('./PhotoGalleryModal').then((mod) => ({ default: mod.PhotoGalleryModal }))
);

interface BooksAppViewProps {
  onBack: () => void;
}

type ReaderTheme = 'paper' | 'sepia' | 'night';

interface PhysicalPageData {
  paragraphs: string[];
  pageNumber: number;
  isTitlePage?: boolean;
}

interface TurningSheetState {
  dir: 'next' | 'prev';
  front: PhysicalPageData;
  back: PhysicalPageData;
  flipped: boolean;
}

interface SavedBookProgress {
  bookId: string;
  spreadIndex: number;
  pageNumber: number;
  updatedAt: number;
}

const SAVED_BOOKS_STORAGE_KEY = 'motherland_saved_books_v1';
const BOOK_PROGRESS_STORAGE_KEY = 'motherland_book_reading_progress_v1';

const CATEGORY_TABS: Array<{ key: BookCategory; label: string }> = [
  { key: 'all', label: 'সব বই' },
  { key: 'literature', label: 'বাংলা সাহিত্য' },
  { key: 'novel', label: 'উপন্যাস' },
  { key: 'poetry', label: 'কবিতা' },
  { key: 'drama', label: 'নাটক' },
  { key: 'story', label: 'গল্প ও প্রবন্ধ' },
  { key: 'education', label: 'এডুকেশন' },
];

const CLASS_LEVEL_OPTIONS: Array<{ key: EducationClassLevel; label: string }> = [
  { key: 'all', label: 'সব শ্রেণি' },
  { key: '1-5', label: '১ম – ৫ম' },
  { key: '6-8', label: '৬ষ্ঠ – ৮ম' },
  { key: '9-10', label: '৯ম – ১০ম' },
  { key: '11-12', label: '১১শ – ১২শ' },
  { key: 'university', label: 'বিশ্ববিদ্যালয় ও বিসিএস' },
];

function getCoverTheme(seedText: string): {
  bg: string;
  spine: string;
  accent: string;
} {
  const palettes = [
    {
      bg: 'from-[#163A2E] via-[#102B22] to-[#091813]',
      spine: 'from-[#0C211A] to-[#1D4B3C]',
      accent: 'text-amber-300 border-amber-300/35',
    },
    {
      bg: 'from-[#4A2518] via-[#351A10] to-[#1E0E08]',
      spine: 'from-[#241008] to-[#5B2F1F]',
      accent: 'text-amber-200 border-amber-200/35',
    },
    {
      bg: 'from-[#19284C] via-[#121D37] to-[#0A101F]',
      spine: 'from-[#0B1224] to-[#233764]',
      accent: 'text-amber-300 border-amber-300/35',
    },
    {
      bg: 'from-[#4C1722] via-[#340F17] to-[#1B070B]',
      spine: 'from-[#22080E] to-[#5F1E2C]',
      accent: 'text-amber-200 border-amber-200/35',
    },
    {
      bg: 'from-[#173545] via-[#102430] to-[#08131A]',
      spine: 'from-[#0A1820] to-[#1F465B]',
      accent: 'text-amber-200 border-amber-200/35',
    },
  ];
  let hash = 0;
  for (let i = 0; i < seedText.length; i++) {
    hash = (hash * 31 + seedText.charCodeAt(i)) | 0;
  }
  return palettes[Math.abs(hash) % palettes.length];
}

function loadSavedBooks(): BookCatalogItem[] {
  try {
    const raw = localStorage.getItem(SAVED_BOOKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadProgressMap(): Record<string, SavedBookProgress> {
  try {
    const raw = localStorage.getItem(BOOK_PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function paginateBookParagraphs(paragraphs: string[], fontSizePx: number): PhysicalPageData[] {
  const charBudget =
    fontSizePx >= 22 ? 360 : fontSizePx >= 19 ? 470 : fontSizePx >= 16 ? 590 : 710;
  const maxLinesPerPage = fontSizePx >= 22 ? 9 : fontSizePx >= 19 ? 11 : 13;

  const pages: PhysicalPageData[] = [{ paragraphs: [], pageNumber: 1, isTitlePage: true }];
  let currentParas: string[] = [];
  let currentWeight = 0;

  const flushPage = () => {
    if (currentParas.length > 0) {
      pages.push({
        paragraphs: currentParas,
        pageNumber: pages.length + 1,
      });
      currentParas = [];
      currentWeight = 0;
    }
  };

  for (const rawPara of paragraphs) {
    const para = String(rawPara || '').trim();
    if (!para) continue;
    const words = para.split(/\s+/);
    let idx = 0;
    while (idx < words.length) {
      let chunk = '';
      while (idx < words.length && chunk.length + words[idx].length + 1 <= charBudget) {
        chunk = chunk ? `${chunk} ${words[idx]}` : words[idx];
        idx += 1;
      }
      if (!chunk && idx < words.length) {
        chunk = words[idx++];
      }
      const lineWeight = Math.max(1, Math.ceil(chunk.length / 46)) * 46;
      const estimatedLines = currentParas.length * 1.35 + Math.ceil((currentWeight + lineWeight) / 48);
      if (
        currentParas.length > 0 &&
        (currentWeight + chunk.length > charBudget || estimatedLines > maxLinesPerPage)
      ) {
        flushPage();
      }
      currentParas.push(chunk);
      currentWeight += chunk.length + 26;
    }
  }
  flushPage();

  if (pages.length < 2) {
    pages.push({ paragraphs: ['পাঠ সমাপ্ত।'], pageNumber: 2 });
  }
  return pages;
}

export const BooksAppView: React.FC<BooksAppViewProps> = ({ onBack }) => {
  const [category, setCategory] = useState<BookCategory>('all');
  const [eduCountry, setEduCountry] = useState<EducationCountry>('all');
  const [eduClassLevel, setEduClassLevel] = useState<EducationClassLevel>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [showSavedOnly, setShowSavedOnly] = useState(false);

  const [books, setBooks] = useState<BookCatalogItem[]>([]);
  const [suggestedBooks, setSuggestedBooks] = useState<BookCatalogItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMoreBooks, setHasMoreBooks] = useState(true);
  const [suggestSeed, setSuggestSeed] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});
  const [savedBooks, setSavedBooks] = useState<BookCatalogItem[]>(loadSavedBooks);
  const [progressMap, setProgressMap] = useState<Record<string, SavedBookProgress>>(loadProgressMap);

  // Quran 3D Reader, PDF Studio, Digital Camera & Photo Gallery Modals
  const [isQuranOpen, setIsQuranOpen] = useState(false);
  const [isPdfOpen, setIsPdfOpen] = useState(false);
  const [isDigitalCameraOpen, setIsDigitalCameraOpen] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);

  // 3D Landscape Book Reader State
  const [selectedBook, setSelectedBook] = useState<BookCatalogItem | null>(null);
  const [readerContent, setReaderContent] = useState<BookReaderContent | null>(null);
  const [isLoadingReader, setIsLoadingReader] = useState(false);
  const [isLoadingMoreChapters, setIsLoadingMoreChapters] = useState(false);
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>('sepia');
  const [fontSizePx, setFontSizePx] = useState<number>(17);
  const [readerViewMode, setReaderViewMode] = useState<'book' | 'embed'>('book');

  // Auto Read-Aloud Narration State
  const [isAutoReading, setIsAutoReading] = useState(false);
  const readAbortRef = useRef<AbortController | null>(null);
  const activeTtsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsBlobCacheRef = useRef<Map<string, string>>(new Map());

  // Long-Press Minimal Icon-Only Bookmark Popover
  const [longPressBookmark, setLongPressBookmark] = useState<{
    x: number;
    y: number;
    pageNumber: number;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const spreadContainerRef = useRef<HTMLDivElement | null>(null);

  // Book Cover & Real Page-Flip Animation States
  const [bookPhase, setBookPhase] = useState<'closed' | 'opening' | 'open'>('closed');
  const [spreadIndex, setSpreadIndex] = useState<number>(0);
  const [turningSheet, setTurningSheet] = useState<TurningSheetState | null>(null);
  const [isViewportPortrait, setIsViewportPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const stopAutoReading = useCallback(() => {
    setIsAutoReading(false);
    if (readAbortRef.current) {
      readAbortRef.current.abort();
      readAbortRef.current = null;
    }
    if (activeTtsAudioRef.current) {
      try {
        activeTtsAudioRef.current.pause();
        activeTtsAudioRef.current.src = '';
      } catch {
        // Ignore cleanup errors
      }
      activeTtsAudioRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // Ignore speechSynthesis absence
    }
  }, []);

  const exitLandscapeMode = useCallback(() => {
    try {
      const ori = (screen as any)?.orientation;
      if (ori && typeof ori.unlock === 'function') ori.unlock();
    } catch {
      // Ignore if orientation API unsupported
    }
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore fullscreen exit failures
    }
  }, []);

  const enterLandscapeMode = useCallback(() => {
    try {
      const docEl = document.documentElement;
      if (!document.fullscreenElement && typeof docEl.requestFullscreen === 'function') {
        void docEl.requestFullscreen().catch(() => {});
      }
    } catch {
      // Ignore fullscreen request errors in iframe
    }
    try {
      const ori = (screen as any)?.orientation;
      if (ori && typeof ori.lock === 'function') {
        void ori.lock('landscape').catch(() => {});
      }
    } catch {
      // Responsive CSS landscape fallback handles browsers without orientation.lock
    }
  }, []);

  const closeBookReader = useCallback(() => {
    stopAutoReading();
    setSelectedBook(null);
    setReaderContent(null);
    setBookPhase('closed');
    setTurningSheet(null);
    setLongPressBookmark(null);
    exitLandscapeMode();
  }, [stopAutoReading, exitLandscapeMode]);

  useBackHandler('books-reader-modal', Boolean(selectedBook) && !isQuranOpen, closeBookReader, 35);
  useBackHandler('books-hub-view', !selectedBook && !isQuranOpen, onBack, 12);

  useEffect(() => {
    if (!selectedBook) return;
    const updateOrientation = () => setIsViewportPortrait(window.innerHeight > window.innerWidth);
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, [selectedBook]);

  useEffect(() => {
    return () => {
      stopAutoReading();
      exitLandscapeMode();
      for (const u of ttsBlobCacheRef.current.values()) {
        URL.revokeObjectURL(u);
      }
      ttsBlobCacheRef.current.clear();
    };
  }, [stopAutoReading, exitLandscapeMode]);

  useEffect(() => {
    const timer = window.setTimeout(() => setActiveQuery(searchInput.trim()), 380);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (showSavedOnly) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setPage(1);
    api
      .getBooksCatalog({
        category,
        country: category === 'education' ? eduCountry : 'all',
        classLevel: category === 'education' ? eduClassLevel : 'all',
        q: activeQuery,
        page: 1,
        suggestSeed,
      })
      .then((res) => {
        if (!cancelled) {
          const list = Array.isArray(res?.items) ? res.items : [];
          setBooks(list);
          setSuggestedBooks(
            Array.isArray(res?.suggestions) && res.suggestions.length > 0 ? res.suggestions : list.slice(0, 10)
          );
          setHasMoreBooks(res?.hasMore !== false && list.length >= 4);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBooks([]);
          setHasMoreBooks(false);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, eduCountry, eduClassLevel, activeQuery, showSavedOnly, suggestSeed]);

  const handleLoadMoreBooks = async () => {
    if (isLoadingMore || showSavedOnly) return;
    setIsLoadingMore(true);
    const nextPage = page + 1;
    try {
      const res = await api.getBooksCatalog({
        category,
        country: category === 'education' ? eduCountry : 'all',
        classLevel: category === 'education' ? eduClassLevel : 'all',
        q: activeQuery,
        page: nextPage,
        suggestSeed,
      });
      const incoming = Array.isArray(res?.items) ? res.items : [];
      if (incoming.length > 0) {
        setBooks((prev) => {
          const seen = new Set(prev.map((b) => b.id));
          return [...prev, ...incoming.filter((b) => !seen.has(b.id))];
        });
        setPage(nextPage);
        setHasMoreBooks(res?.hasMore !== false);
      } else {
        setHasMoreBooks(false);
      }
    } finally {
      setIsLoadingMore(false);
    }
  };

  const savedIdSet = useMemo(() => new Set(savedBooks.map((b) => b.id)), [savedBooks]);

  const toggleSaveBook = useCallback((book: BookCatalogItem, forceSave = false) => {
    setSavedBooks((prev) => {
      const exists = prev.some((b) => b.id === book.id);
      if (forceSave && exists) return prev;
      const next = exists ? prev.filter((b) => b.id !== book.id) : [book, ...prev];
      try {
        localStorage.setItem(SAVED_BOOKS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota exceeded
      }
      return next;
    });
  }, []);

  const openBookReader = useCallback(
    async (book: BookCatalogItem) => {
      stopAutoReading();
      enterLandscapeMode();
      setSelectedBook(book);
      setBookPhase('closed');
      setTurningSheet(null);
      setLongPressBookmark(null);
      const savedProg = loadProgressMap()[book.id];
      setSpreadIndex(savedProg ? Math.max(0, savedProg.spreadIndex - (savedProg.spreadIndex % 2)) : 0);
      setIsLoadingReader(true);
      setReaderViewMode('book');
      try {
        const data = await api.getBookReaderContent({
          id: book.id,
          source: book.source,
          title: book.title,
          pageTitle: book.pageTitle,
          workKey: book.workKey,
          archiveId: book.archiveId,
          textUrl: book.textUrl,
          author: book.author,
          externalUrl: book.externalUrl,
        });
        setReaderContent(data);
      } finally {
        setIsLoadingReader(false);
      }
    },
    [enterLandscapeMode, stopAutoReading]
  );

  const handleOpenClosedBook = useCallback(() => {
    if (bookPhase !== 'closed') return;
    setBookPhase('opening');
    window.setTimeout(() => {
      setBookPhase('open');
    }, 520);
  }, [bookPhase]);

  const physicalPages = useMemo(() => {
    if (!readerContent) return [];
    return paginateBookParagraphs(readerContent.paragraphs || [], fontSizePx);
  }, [readerContent, fontSizePx]);

  // Seamlessly stitch next chapters behind the current spread so the user NEVER hits a chapter gate
  useEffect(() => {
    if (
      !selectedBook ||
      !readerContent?.hasMoreChapters ||
      readerContent.nextOffset === undefined ||
      isLoadingMoreChapters ||
      bookPhase !== 'open'
    ) {
      return;
    }
    if (spreadIndex < Math.max(0, physicalPages.length - 8)) return;

    let cancelled = false;
    setIsLoadingMoreChapters(true);
    api
      .getBookReaderContent({
        id: selectedBook.id,
        source: selectedBook.source,
        title: selectedBook.title,
        pageTitle: selectedBook.pageTitle,
        chapterOffset: readerContent.nextOffset,
        workKey: selectedBook.workKey,
        archiveId: selectedBook.archiveId,
        textUrl: selectedBook.textUrl,
        author: selectedBook.author,
        externalUrl: selectedBook.externalUrl,
      })
      .then((nextBatch) => {
        if (cancelled) return;
        setReaderContent((prev) => {
          if (!prev) return nextBatch;
          return {
            ...prev,
            paragraphs: [...prev.paragraphs, ...nextBatch.paragraphs],
            hasMoreChapters: nextBatch.hasMoreChapters,
            nextOffset: nextBatch.nextOffset,
            wordCount: prev.wordCount + nextBatch.wordCount,
            readMinutes: prev.readMinutes + nextBatch.readMinutes,
          };
        });
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMoreChapters(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedBook, readerContent, isLoadingMoreChapters, bookPhase, spreadIndex, physicalPages.length]);

  useEffect(() => {
    if (spreadIndex >= physicalPages.length && physicalPages.length > 0) {
      setSpreadIndex(Math.max(0, physicalPages.length - (physicalPages.length % 2 === 0 ? 2 : 1)));
    }
  }, [physicalPages.length, spreadIndex]);

  const turnPageNext = useCallback(() => {
    if (turningSheet || bookPhase !== 'open' || readerViewMode !== 'book') return;
    setLongPressBookmark(null);
    if (spreadIndex + 2 >= physicalPages.length) return;
    const front = physicalPages[spreadIndex + 1] || { paragraphs: [''], pageNumber: spreadIndex + 2 };
    const back = physicalPages[spreadIndex + 2] || { paragraphs: [''], pageNumber: spreadIndex + 3 };
    setTurningSheet({ dir: 'next', front, back, flipped: false });
    window.setTimeout(() => {
      setTurningSheet((prev) => (prev ? { ...prev, flipped: true } : null));
    }, 20);
    window.setTimeout(() => {
      setSpreadIndex((idx) => idx + 2);
      setTurningSheet(null);
    }, 500);
  }, [turningSheet, bookPhase, readerViewMode, spreadIndex, physicalPages]);

  const turnPagePrev = useCallback(() => {
    if (turningSheet || bookPhase !== 'open' || readerViewMode !== 'book') return;
    setLongPressBookmark(null);
    if (spreadIndex < 2) {
      setBookPhase('closed');
      return;
    }
    const front = physicalPages[spreadIndex] || { paragraphs: [''], pageNumber: spreadIndex + 1 };
    const back = physicalPages[spreadIndex - 1] || { paragraphs: [''], pageNumber: spreadIndex };
    setTurningSheet({ dir: 'prev', front, back, flipped: false });
    window.setTimeout(() => {
      setTurningSheet((prev) => (prev ? { ...prev, flipped: true } : null));
    }, 20);
    window.setTimeout(() => {
      setSpreadIndex((idx) => Math.max(0, idx - 2));
      setTurningSheet(null);
    }, 500);
  }, [turningSheet, bookPhase, readerViewMode, spreadIndex, physicalPages]);

  // Helper to get expressive, emotional audiobook narrator audio & read current spread automatically
  const getBookTtsUrl = useCallback(async (text: string, lang: 'bn' | 'en', signal: AbortSignal) => {
    const clean = text.trim();
    if (!clean) return null;
    const key = `book-expressive:${lang}:${clean}`;
    const hit = ttsBlobCacheRef.current.get(key);
    if (hit) return hit;
    const url = await api.fetchPleasantTtsAudioUrl(clean, {
      lang,
      mode: 'book-expressive',
      style:
        lang === 'bn'
          ? 'Expressive, passionate, deeply engaging Bangladeshi audiobook narrator with strong vocal weight, clear emotion, and dramatic emphasis'
          : 'Expressive, passionate literary audiobook narrator with real emotion, strong conviction, and vivid pauses',
      signal,
    });
    if (url) ttsBlobCacheRef.current.set(key, url);
    return url;
  }, []);

  const playAudioPromise = useCallback((url: string, signal: AbortSignal): Promise<void> => {
    return new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const audio = new Audio(url);
      activeTtsAudioRef.current = audio;
      const cleanup = () => {
        audio.onended = null;
        audio.onerror = null;
        signal.removeEventListener('abort', onAbort);
        if (activeTtsAudioRef.current === audio) activeTtsAudioRef.current = null;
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

  const speakBrowserFallback = useCallback((text: string, lang: 'bn' | 'en', signal: AbortSignal): Promise<void> => {
    return new Promise((resolve) => {
      if (signal.aborted || typeof window === 'undefined' || !window.speechSynthesis) {
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = lang === 'bn' ? 'bn-BD' : 'en-US';
        utter.rate = 1.0;
        utter.pitch = 0.96;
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

  // Auto Read-Aloud Engine: reads left & right visible pages sequentially with natural sentence boundaries & feeling, then flips page automatically!
  useEffect(() => {
    if (!isAutoReading || bookPhase !== 'open' || readerViewMode !== 'book' || !physicalPages.length) {
      return;
    }
    const ac = new AbortController();
    readAbortRef.current = ac;

    const getSpreadSpeechText = (idx: number): string => {
      const p = physicalPages[idx];
      if (!p) return '';
      if (p.isTitlePage && readerContent) {
        return `${readerContent.title}, লেখক ${readerContent.author}`;
      }
      return p.paragraphs.join(' ');
    };

    const splitIntoSentenceChunks = (pageText: string, maxChars = 780): string[] => {
      const clean = pageText.replace(/\s+/g, ' ').trim();
      if (!clean) return [];
      if (clean.length <= maxChars) return [clean];
      const sentences = clean.split(/(?<=[।!?]|(?<!\d)\.(?!\d))\s+/);
      const chunks: string[] = [];
      let buf = '';
      for (const s of sentences) {
        if (!s.trim()) continue;
        if (buf && buf.length + s.length + 1 > maxChars) {
          chunks.push(buf.trim());
          buf = s;
        } else {
          buf = buf ? `${buf} ${s}` : s;
        }
      }
      if (buf.trim()) chunks.push(buf.trim());
      return chunks.length > 0 ? chunks : [clean.slice(0, maxChars)];
    };

    const runSpreadRead = async () => {
      const leftText = getSpreadSpeechText(spreadIndex).trim();
      const rightText = getSpreadSpeechText(spreadIndex + 1).trim();
      const combinedText = [leftText, rightText].filter(Boolean).join('. ');
      if (!combinedText) {
        stopAutoReading();
        return;
      }
      const isBangla = /[\u0980-\u09FF]/.test(combinedText) ? 'bn' : 'en';

      // Split spread cleanly at natural sentence boundaries
      const chunks = [
        ...splitIntoSentenceChunks(leftText),
        ...splitIntoSentenceChunks(rightText),
      ];

      // Prefetch next spread's opening chunk in background
      const nextOpening = splitIntoSentenceChunks(getSpreadSpeechText(spreadIndex + 2))[0];
      if (nextOpening) {
        void getBookTtsUrl(nextOpening, isBangla, ac.signal);
      }

      for (let idx = 0; idx < chunks.length; idx++) {
        if (ac.signal.aborted) return;
        const ch = chunks[idx];
        // Pre-warm the immediate next chunk on current spread
        if (chunks[idx + 1]) {
          void getBookTtsUrl(chunks[idx + 1], isBangla, ac.signal);
        }
        const audioUrl = await getBookTtsUrl(ch, isBangla, ac.signal);
        if (ac.signal.aborted) return;
        if (audioUrl) {
          await playAudioPromise(audioUrl, ac.signal);
        } else {
          await speakBrowserFallback(ch, isBangla, ac.signal);
        }
      }

      if (ac.signal.aborted) return;
      if (spreadIndex + 2 < physicalPages.length) {
        turnPageNext();
      } else {
        setIsAutoReading(false);
      }
    };

    void runSpreadRead();
    return () => {
      ac.abort();
    };
  }, [
    isAutoReading,
    bookPhase,
    readerViewMode,
    spreadIndex,
    physicalPages,
    readerContent,
    stopAutoReading,
    getBookTtsUrl,
    playAudioPromise,
    speakBrowserFallback,
    turnPageNext,
  ]);

  // Save current page bookmark (icon-only long press trigger)
  const saveCurrentPageProgress = useCallback(
    (pageNumber: number) => {
      if (!selectedBook) return;
      const entry: SavedBookProgress = {
        bookId: selectedBook.id,
        spreadIndex,
        pageNumber,
        updatedAt: Date.now(),
      };
      setProgressMap((prev) => {
        const next = { ...prev, [selectedBook.id]: entry };
        try {
          localStorage.setItem(BOOK_PROGRESS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota
        }
        return next;
      });
      toggleSaveBook(selectedBook, true);
      setLongPressBookmark(null);
    },
    [selectedBook, spreadIndex, toggleSaveBook]
  );

  // Pointer Long-Press Detection inside spread pages (shows floating Bookmark ICON ONLY!)
  const handlePagePointerDown = useCallback(
    (e: React.PointerEvent, pageNumber: number) => {
      if (bookPhase !== 'open' || readerViewMode !== 'book') return;
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      pressOriginRef.current = { x: e.clientX, y: e.clientY };
      const rect = spreadContainerRef.current?.getBoundingClientRect();
      const relX = rect ? e.clientX - rect.left : 140;
      const relY = rect ? e.clientY - rect.top : 120;

      longPressTimerRef.current = window.setTimeout(() => {
        setLongPressBookmark({
          x: Math.max(24, Math.min(relX, (rect?.width || 420) - 48)),
          y: Math.max(24, Math.min(relY, (rect?.height || 260) - 48)),
          pageNumber,
        });
      }, 420);
    },
    [bookPhase, readerViewMode]
  );

  const cancelPageLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  }, []);

  const handlePagePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!pressOriginRef.current || !longPressTimerRef.current) return;
      const dx = Math.abs(e.clientX - pressOriginRef.current.x);
      const dy = Math.abs(e.clientY - pressOriginRef.current.y);
      if (dx > 10 || dy > 10) cancelPageLongPress();
    },
    [cancelPageLongPress]
  );

  useEffect(() => {
    if (!selectedBook) return;
    const onKey = (e: KeyboardEvent) => {
      if (bookPhase === 'closed' && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) {
        e.preventDefault();
        handleOpenClosedBook();
      } else if (bookPhase === 'open') {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          turnPageNext();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          turnPagePrev();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedBook, bookPhase, handleOpenClosedBook, turnPageNext, turnPagePrev]);

  const handleSpreadTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleSpreadTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const deltaHorizontal = isViewportPortrait ? t.clientY - start.y : t.clientX - start.x;
    if (Math.abs(deltaHorizontal) < 42) return;
    if (bookPhase === 'closed') {
      if (deltaHorizontal < 0) handleOpenClosedBook();
      return;
    }
    if (deltaHorizontal < 0) turnPageNext();
    else turnPagePrev();
  };

  const visibleBooks = showSavedOnly
    ? savedBooks.filter((b) => {
        if (!activeQuery) return true;
        return `${b.title} ${b.author} ${b.summary}`.toLowerCase().includes(activeQuery.toLowerCase());
      })
    : books;

  const paperSurfaceClass =
    readerTheme === 'paper'
      ? 'bg-[#FBF8F1] text-[#1D1B18]'
      : readerTheme === 'sepia'
        ? 'bg-[#F3E5C8] text-[#2F2215]'
        : 'bg-[#1D1F24] text-[#E4DFD3]';

  // Sleek & Taller 3D Hardcover Book Card (aspect-[5/8] vertically taller silhouette!)
  const render3DBookCard = (book: BookCatalogItem, shelfMode = false) => {
    const isSaved = savedIdSet.has(book.id);
    const hasImage = Boolean(book.coverUrl && !failedCovers[book.id]);
    const coverTheme = getCoverTheme(book.title + book.author);

    return (
      <article
        key={book.id}
        className={`group flex flex-col ${shelfMode ? 'w-[118px] sm:w-[134px] shrink-0' : 'w-full'}`}
      >
        <div className="relative pt-1 pr-2.5 pb-2">
          <div className="absolute inset-x-1 bottom-0.5 h-3 rounded-full bg-black/35 blur-md pointer-events-none" />
          <div className="absolute top-2 right-0.5 bottom-3 w-3 rounded-r-md bg-gradient-to-r from-[#D7CFB9] via-[#F2EAD7] to-[#D4CBB3] border-y border-r border-stone-400/50 shadow-sm pointer-events-none" />
          <div className="absolute left-3 right-1 bottom-1.5 h-2.5 rounded-b-md bg-gradient-to-b from-[#ECE3CE] to-[#C8BEA4] border-x border-b border-stone-400/50 pointer-events-none" />

          {/* Taller Sleek 3D Hardcover Volume */}
          <button
            type="button"
            onClick={() => void openBookReader(book)}
            className="relative w-full aspect-[5/8] rounded-l-sm rounded-r-lg overflow-hidden shadow-[4px_6px_14px_rgba(0,0,0,0.45)] group-hover:-translate-y-1 transition-transform duration-300 text-left focus:outline-none flex"
          >
            <div
              className={`w-3.5 h-full shrink-0 bg-gradient-to-r ${coverTheme.spine} border-r border-white/15 relative`}
            >
              <div className="absolute inset-y-0 right-0 w-[2px] bg-black/35" />
              <div className="absolute top-3 inset-x-0.5 h-[1px] bg-amber-300/45" />
              <div className="absolute bottom-3 inset-x-0.5 h-[1px] bg-amber-300/45" />
            </div>

            <div className="flex-1 h-full relative overflow-hidden bg-stone-900">
              {hasImage ? (
                <img
                  src={book.coverUrl}
                  alt={book.title}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  onError={() => setFailedCovers((prev) => ({ ...prev, [book.id]: true }))}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${coverTheme.bg} p-2.5 flex flex-col justify-between relative`}
                >
                  <div className={`border ${coverTheme.accent} rounded-sm p-2 h-full flex flex-col justify-between`}>
                    <span className="text-[9px] uppercase tracking-wider opacity-80 font-light truncate">
                      {book.board || book.categoryLabel}
                    </span>
                    <span className="font-serif text-xs sm:text-sm font-medium leading-snug line-clamp-5 text-amber-50">
                      {book.title}
                    </span>
                    <span className="text-[10px] font-light opacity-85 truncate border-t border-amber-200/20 pt-1 text-amber-100">
                      {book.author}
                    </span>
                  </div>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-white/15 pointer-events-none" />
            </div>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleSaveBook(book);
            }}
            aria-label={isSaved ? 'Remove bookmark' : 'Bookmark book'}
            className={`absolute -top-0.5 right-3 w-7 h-7 rounded-lg flex items-center justify-center shadow transition-opacity ${
              isSaved
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border border-amber-300/60 opacity-100'
                : 'ml-glass-icon-dark text-white opacity-0 group-hover:opacity-100'
            }`}
          >
            <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
          </button>
        </div>

        <div className="px-0.5 space-y-0.5">
          <button
            type="button"
            onClick={() => void openBookReader(book)}
            className="text-left focus:outline-none w-full"
          >
            <h3 className="text-xs sm:text-[13px] font-medium text-[var(--text-primary)] leading-snug line-clamp-2 group-hover:text-[var(--accent-primary)] transition-colors">
              {book.title}
            </h3>
          </button>
          <p className="text-[11px] font-light text-[var(--text-secondary)] truncate">{book.author}</p>
        </div>
      </article>
    );
  };

  // Render a single Paper Page inside open 2-Page Spread (with thinner font-light typography & long-press bookmark ribbon)
  const renderBookPageSheet = (pageData: PhysicalPageData | undefined, side: 'left' | 'right') => {
    if (!readerContent) return null;
    if (!pageData) return <div className="w-full h-full" />;

    const isNight = readerTheme === 'night';
    const innerEdgeShadow =
      side === 'left'
        ? isNight
          ? 'bg-gradient-to-l from-black/45 via-black/15 to-transparent'
          : 'bg-gradient-to-l from-[#8A7552]/25 via-[#8A7552]/8 to-transparent'
        : isNight
          ? 'bg-gradient-to-r from-black/45 via-black/15 to-transparent'
          : 'bg-gradient-to-r from-[#8A7552]/25 via-[#8A7552]/8 to-transparent';

    const savedPageMatch =
      selectedBook &&
      progressMap[selectedBook.id] &&
      progressMap[selectedBook.id].pageNumber === pageData.pageNumber;

    return (
      <div
        onPointerDown={(e) => handlePagePointerDown(e, pageData.pageNumber)}
        onPointerUp={cancelPageLongPress}
        onPointerCancel={cancelPageLongPress}
        onPointerMove={handlePagePointerMove}
        className={`relative w-full h-full px-5 sm:px-8 py-4 sm:py-6 flex flex-col justify-between overflow-hidden ${paperSurfaceClass}`}
      >
        <div
          className={`pointer-events-none absolute inset-y-0 ${
            side === 'left' ? 'right-0' : 'left-0'
          } w-7 ${innerEdgeShadow}`}
        />

        <div className="flex items-center justify-between text-[10px] font-serif font-light opacity-60 border-b border-current/10 pb-1.5 shrink-0">
          <span className="truncate max-w-[75%]">{readerContent.title}</span>
          <div className="flex items-center gap-1.5">
            {savedPageMatch && <Bookmark className="w-3 h-3 fill-amber-500 text-amber-500" />}
            <span>পৃষ্ঠা {pageData.pageNumber}</span>
          </div>
        </div>

        {pageData.isTitlePage ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-3 space-y-3 font-serif">
            <span className="text-[10px] uppercase tracking-[0.2em] font-light opacity-60">
              {selectedBook?.categoryLabel || 'গ্রন্থ'}
            </span>
            <h2 className="text-xl sm:text-2xl font-medium leading-snug">{readerContent.title}</h2>
            <div className="w-12 h-[1px] bg-current/30" />
            <p className="text-xs sm:text-sm font-light opacity-80">{readerContent.author}</p>
            <p className="text-[11px] font-light opacity-60 pt-2">
              {readerContent.chapterTitle} · ~{readerContent.readMinutes} মিনিট পাঠ
            </p>
            {!selectedBook?.readableInApp && (
              <a
                href={readerContent.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="mt-2 min-h-[38px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-sans font-medium inline-flex items-center gap-1.5"
              >
                <span>অফিসিয়াল পিডিএফ / পাঠ্যবই খুলুন</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        ) : (
          <div
            style={{ fontSize: `${fontSizePx}px`, lineHeight: 1.76 }}
            className="flex-1 py-2.5 font-serif font-light space-y-2.5 overflow-hidden"
          >
            {pageData.paragraphs.map((p, i) => (
              <p key={i} className="text-justify font-light leading-relaxed">
                {p}
              </p>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between text-[10px] font-light opacity-55 pt-1 border-t border-current/10 shrink-0">
          <span>{side === 'left' ? '← আগের পাতা' : ''}</span>
          <span className="font-mono">
            {pageData.pageNumber} / {Math.max(2, physicalPages.length)}
            {readerContent.hasMoreChapters ? '+' : ''}
          </span>
          <span>{side === 'right' ? 'পরের পাতা →' : ''}</span>
        </div>
      </div>
    );
  };

  return (
    <div data-testid="books-app-view" className="min-h-[82vh] pb-24 space-y-5 transition-colors">
      {/* Library Masthead + Prominent Large 3D Holy Quran Book Button beside Title */}
      <div className="sticky top-[56px] z-20 -mx-2 sm:mx-0 px-3 py-3 rounded-b-2xl sm:rounded-2xl ml-glass border-b sm:border border-amber-400/25 space-y-3">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] min-w-[44px] rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-primary)] shrink-0"
              aria-label="Back to feed"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg ml-glass-icon flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4 text-[var(--accent-primary)]" />
                </span>
                <h1 className="text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
                  গ্রন্থাগার ও পাঠ্যবই
                </h1>
              </div>
              <p className="text-[11px] font-light text-[var(--text-secondary)] truncate">
                ৩ডি বইয়ের শেলফ · ল্যান্ডস্কেপ পৃষ্ঠা-উল্টানো রিডার
              </p>
            </div>
          </div>

          {/* 3D HOLY QURAN + COMPACT STACKED DIGITAL CAMERA & GALLERY + SAVED BOOKS */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="open-quran-3d-btn"
              onClick={() => setIsQuranOpen(true)}
              className="group relative pr-1.5 pb-1 flex items-center focus:outline-none"
              aria-label="পবিত্র কুরআন পড়ুন"
            >
              {/* 3D Cream Paper Edge */}
              <div className="absolute top-1 right-0.5 bottom-1.5 w-2 rounded-r bg-gradient-to-r from-[#D5C9A8] via-[#F4EBD3] to-[#C8B994] border-y border-r border-amber-700/40 pointer-events-none" />
              <div className="relative h-[54px] w-[42px] sm:h-[62px] sm:w-[48px] rounded-l-sm rounded-r-md overflow-hidden shadow-[4px_5px_12px_rgba(0,0,0,0.45)] group-hover:-translate-y-0.5 transition-transform flex">
                {/* Spine */}
                <div className="w-2 h-full bg-gradient-to-r from-[#062016] to-[#14513B] border-r border-amber-300/40" />
                {/* Emerald & Gold 3D Cover */}
                <div className="flex-1 h-full bg-gradient-to-br from-[#0F4A34] via-[#0B3525] to-[#061D14] p-1 flex flex-col justify-between items-center text-center">
                  <div className="w-full h-full border border-amber-300/60 rounded-[2px] flex flex-col items-center justify-center gap-0.5 px-0.5">
                    <span className="text-[8px] leading-none text-amber-300">﷽</span>
                    <span className="text-[10px] sm:text-[11px] font-bold text-amber-100 leading-tight">
                      কুরআন
                    </span>
                  </div>
                </div>
              </div>
            </button>

            {/* SMALL MODERN DIGITAL CAMERA (TOP) + PHOTO GALLERY (BOTTOM) BESIDE QURAN */}
            <div className="flex flex-col gap-1 shrink-0">
              <button
                type="button"
                data-testid="open-digital-camera-btn"
                onClick={() => setIsDigitalCameraOpen(true)}
                className="w-8 h-7 sm:w-9 sm:h-[30px] rounded-lg bg-gradient-to-br from-slate-800 to-slate-950 border border-amber-400/45 shadow-sm flex items-center justify-center text-amber-300 hover:border-amber-300 transition-colors"
                aria-label="আধুনিক ডিজিটাল ক্যামেরা খুলুন"
                title="ডিজিটাল ক্যামেরা"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="open-photo-gallery-btn"
                onClick={() => setIsGalleryOpen(true)}
                className="w-8 h-7 sm:w-9 sm:h-[30px] rounded-lg bg-gradient-to-br from-sky-700 to-indigo-900 border border-sky-300/45 shadow-sm flex items-center justify-center text-sky-100 hover:border-sky-200 transition-colors"
                aria-label="গ্যালারি খুলুন"
                title="গ্যালারি"
              >
                <ImageIcon className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowSavedOnly((v) => !v)}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                showSavedOnly
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border border-amber-300/60 shadow-sm'
                  : 'ml-glass-chip text-[var(--text-primary)]'
              }`}
            >
              <Bookmark className="w-4 h-4" />
              <span className="hidden sm:inline">সংরক্ষিত ({savedBooks.length})</span>
              <span className="sm:hidden">{savedBooks.length}</span>
            </button>
          </div>
        </div>

        {/* Universal Live Book Search + Small Compact PDF Button on Right */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="যেকোনো বই, লেখক, উপন্যাস বা শ্রেণি লিখুন (বাংলা ও বিশ্বসাহিত্য)..."
              className="w-full min-h-[44px] pl-10 pr-10 py-2 rounded-xl bg-[var(--bg-surface)] border border-amber-400/20 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setActiveQuery('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg ml-glass-icon flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Clear book search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="open-pdf-studio-btn"
            onClick={() => setIsPdfOpen(true)}
            className="min-h-[44px] px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm shrink-0 transition-colors"
            aria-label="পিডিএফ ক্যামেরা ও এডিটর খুলুন"
          >
            <FileText className="w-4 h-4" />
            <span>PDF</span>
          </button>
        </div>

        {/* Category Tabs */}
        {!showSavedOnly && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setCategory(tab.key)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-all shrink-0 inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border border-amber-300/60 shadow-sm'
                      : 'ml-glass-chip text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.key === 'education' && <GraduationCap className="w-3.5 h-3.5" />}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Education Country & Class Selectors */}
        {!showSavedOnly && category === 'education' && (
          <div className="pt-1 border-t border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { key: 'all', label: 'সকল দেশ' },
                  { key: 'BD', label: 'বাংলাদেশ (NCTB)' },
                  { key: 'IN', label: 'ভারত ও পশ্চিমবঙ্গ (WBBSE · NCERT)' },
                ] as Array<{ key: EducationCountry; label: string }>
              ).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setEduCountry(c.key)}
                  className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors ${
                    eduCountry === c.key
                      ? 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold-border)] text-[var(--text-primary)]'
                      : 'ml-glass-chip text-[var(--text-secondary)]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {CLASS_LEVEL_OPTIONS.map((lvl) => (
                <button
                  key={lvl.key}
                  type="button"
                  onClick={() => setEduClassLevel(lvl.key)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap border transition-colors ${
                    eduClassLevel === lvl.key
                      ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--accent-primary)]'
                      : 'ml-glass-chip text-[var(--text-secondary)]'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Fresh Recommended Books Shelf */}
      {!showSavedOnly && !activeQuery && !isLoading && suggestedBooks.length > 0 && category !== 'education' && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)] flex items-center gap-1.5">
              <span className="w-6 h-6 rounded-lg ml-glass-icon flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              </span>
              <span>আপনার জন্য নতুন বইয়ের সাজেশন</span>
            </h2>
            <button
              type="button"
              onClick={() => setSuggestSeed((s) => s + 1)}
              className="min-h-[34px] px-2.5 rounded-lg ml-glass-chip text-[11px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>নতুন সাজেশন</span>
            </button>
          </div>
          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-3 px-1 border-b border-[var(--border-subtle)]">
            {suggestedBooks.map((book) => render3DBookCard(book, true))}
          </div>
        </section>
      )}

      {/* Main 3D Hardcover Bookshelf Grid */}
      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, n) => (
            <div key={n} className="space-y-2 animate-pulse">
              <div className="aspect-[5/8] rounded-xl bg-[var(--bg-surface-alt)]" />
              <div className="h-3.5 w-3/4 rounded bg-[var(--bg-surface-alt)]" />
              <div className="h-3 w-1/2 rounded bg-[var(--bg-surface-alt)]" />
            </div>
          ))}
        </div>
      ) : visibleBooks.length === 0 ? (
        <div className="ml-floating-tile rounded-2xl p-10 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-[var(--text-muted)] mx-auto" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {showSavedOnly ? 'এখনও কোনো বই সংরক্ষণ করা হয়নি' : 'এই অনুসন্ধানে কোনো বই পাওয়া যায়নি'}
          </p>
          <p className="text-xs font-light text-[var(--text-secondary)]">অন্য বিভাগ বা লেখকের নাম লিখে চেষ্টা করুন।</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-4 gap-y-6">
            {visibleBooks.map((book) => render3DBookCard(book, false))}
          </div>

          {!showSavedOnly && hasMoreBooks && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => void handleLoadMoreBooks()}
                disabled={isLoadingMore}
                className="min-h-[44px] px-6 py-2 rounded-xl ml-glass-chip text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2"
              >
                {isLoadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                <span>আরও বই লোড করুন</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* FREE-FIRE AUTO-LANDSCAPE WHOLE-BOOK 3D PAGE-FLIP & AUTO-READER */}
      {/* ================================================================ */}
      {selectedBook && (
        <div
          data-testid="book-reader-modal"
          onTouchStart={handleSpreadTouchStart}
          onTouchEnd={handleSpreadTouchEnd}
          className={
            isViewportPortrait
              ? 'fixed top-1/2 left-1/2 w-[100dvh] h-[100dvw] -translate-x-1/2 -translate-y-1/2 rotate-90 z-[80] bg-[#18130F] text-stone-100 flex flex-col overflow-hidden select-none'
              : 'fixed inset-0 z-[80] bg-[#18130F] text-stone-100 flex flex-col overflow-hidden select-none'
          }
        >
          <header className="px-3 sm:px-5 py-2 bg-[#110D0A]/90 border-b border-amber-400/25 flex items-center justify-between gap-2 shrink-0 z-30">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={closeBookReader}
                className="min-w-[40px] min-h-[40px] rounded-xl ml-glass-icon-dark flex items-center justify-center text-white"
                aria-label="Close book reader"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-medium text-amber-50 truncate">{selectedBook.title}</h2>
                <p className="text-[10px] font-light text-stone-400 truncate">
                  {selectedBook.author}
                  {readerContent?.readMinutes ? ` · ~${readerContent.readMinutes} মিনিট পাঠ` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Auto Read Aloud Toggle */}
              {bookPhase === 'open' && readerViewMode === 'book' && readerContent && (
                <button
                  type="button"
                  onClick={() => {
                    if (isAutoReading) stopAutoReading();
                    else setIsAutoReading(true);
                  }}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
                    isAutoReading
                      ? 'bg-emerald-600 text-white border border-emerald-400/60'
                      : 'ml-glass-icon-dark text-amber-100'
                  }`}
                >
                  {isAutoReading ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{isAutoReading ? 'থামান' : 'পড়ে শুনুন'}</span>
                </button>
              )}

              {readerContent?.embedUrl && bookPhase === 'open' && (
                <button
                  type="button"
                  onClick={() => {
                    stopAutoReading();
                    setReaderViewMode((m) => (m === 'book' ? 'embed' : 'book'));
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 border border-emerald-400/40 text-[11px] font-medium text-white inline-flex items-center gap-1"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{readerViewMode === 'book' ? 'মূল স্ক্যান পৃষ্ঠা' : '৩ডি পৃষ্ঠা-উল্টানো'}</span>
                </button>
              )}

              {/* Font Scale */}
              <div className="flex items-center rounded-lg overflow-hidden ml-glass-icon-dark">
                <button
                  type="button"
                  onClick={() => setFontSizePx((s) => Math.max(14, s - 2))}
                  className="w-8 h-[34px] text-[11px] font-medium hover:bg-white/10"
                  aria-label="Decrease font size"
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() => setFontSizePx((s) => Math.min(24, s + 2))}
                  className="w-8 h-[34px] text-xs font-medium hover:bg-white/10 border-l border-amber-400/20"
                  aria-label="Increase font size"
                >
                  A+
                </button>
              </div>

              {/* Paper / Sepia / Night Switcher */}
              <div className="flex items-center rounded-lg p-0.5 gap-0.5 ml-glass-icon-dark">
                <button
                  type="button"
                  onClick={() => setReaderTheme('paper')}
                  className={`w-7 h-7 rounded flex items-center justify-center ${
                    readerTheme === 'paper' ? 'bg-amber-400 text-stone-950' : ''
                  }`}
                  aria-label="Paper theme"
                >
                  <Sun className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setReaderTheme('sepia')}
                  className={`w-7 h-7 rounded flex items-center justify-center ${
                    readerTheme === 'sepia' ? 'bg-amber-600 text-white' : ''
                  }`}
                  aria-label="Sepia theme"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setReaderTheme('night')}
                  className={`w-7 h-7 rounded flex items-center justify-center ${
                    readerTheme === 'night' ? 'bg-stone-600 text-white' : ''
                  }`}
                  aria-label="Night theme"
                >
                  <Moon className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </header>

          {/* Wide Landscape Reading Desk Stage */}
          <div className="flex-1 relative flex items-center justify-center p-2 sm:p-4 bg-[radial-gradient(ellipse_at_center,_#2F251D_0%,_#140F0C_100%)] overflow-hidden">
            {bookPhase === 'closed' || bookPhase === 'opening' ? (
              <div className="flex flex-col items-center justify-center w-full h-full [perspective:1600px]">
                <button
                  type="button"
                  onClick={handleOpenClosedBook}
                  className="group relative h-[80%] max-h-[420px] aspect-[5/8] [transform-style:preserve-3d] focus:outline-none"
                >
                  <div className="absolute inset-0 rounded-r-xl bg-[#EAE0C8] border-y-4 border-r-4 border-[#3E2417] shadow-2xl flex items-center justify-center p-4">
                    <span className="font-serif font-light text-xs text-stone-600">বই খুলছে...</span>
                  </div>
                  <div className="absolute top-1 -right-2.5 bottom-1 w-3 rounded-r-md bg-gradient-to-r from-[#D5CCB6] via-[#F2EBD9] to-[#CFC4AA] border-y border-r border-stone-500/40" />

                  <div
                    className={`relative w-full h-full rounded-l-sm rounded-r-xl overflow-hidden shadow-[14px_18px_36px_rgba(0,0,0,0.75)] flex origin-left transition-transform duration-500 ease-in-out [transform-style:preserve-3d] ${
                      bookPhase === 'opening'
                        ? '[transform:rotateY(-155deg)]'
                        : '[transform:rotateY(-6deg)] group-hover:[transform:rotateY(-14deg)]'
                    }`}
                  >
                    <div
                      className={`w-5 h-full shrink-0 bg-gradient-to-r ${getCoverTheme(selectedBook.title).spine} border-r border-amber-200/20`}
                    />

                    <div className="flex-1 h-full relative bg-stone-900">
                      {selectedBook.coverUrl && !failedCovers[selectedBook.id] ? (
                        <img
                          src={selectedBook.coverUrl}
                          alt={selectedBook.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div
                          className={`w-full h-full bg-gradient-to-br ${getCoverTheme(selectedBook.title).bg} p-4 flex flex-col justify-between text-amber-50`}
                        >
                          <div className="border-2 border-amber-300/35 rounded-md p-3 h-full flex flex-col justify-between">
                            <span className="text-[10px] tracking-widest uppercase text-amber-200/80 font-light">
                              {selectedBook.categoryLabel}
                            </span>
                            <div className="space-y-1.5 text-center">
                              <h2 className="font-serif text-lg sm:text-xl font-medium leading-snug">
                                {selectedBook.title}
                              </h2>
                              <div className="w-10 h-[1px] bg-amber-300/50 mx-auto" />
                              <p className="text-xs font-light text-amber-100/85">{selectedBook.author}</p>
                            </div>
                            <span className="text-[10px] text-center font-light text-amber-200/75">
                              {progressMap[selectedBook.id]
                                ? `পৃষ্ঠা ${progressMap[selectedBook.id].pageNumber} থেকে পড়ুন →`
                                : 'ট্যাপ করে বইটি খুলুন →'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              </div>
            ) : readerViewMode === 'embed' && readerContent?.embedUrl ? (
              <div className="w-full h-full max-w-5xl rounded-2xl overflow-hidden border border-white/15 bg-black">
                <iframe
                  src={readerContent.embedUrl}
                  title={selectedBook.title}
                  className="w-full h-full border-0"
                  allowFullScreen
                />
              </div>
            ) : isLoadingReader || !readerContent ? (
              <div className="w-full max-w-4xl h-[92%] rounded-xl bg-[#2E1E14] p-2.5 shadow-2xl flex items-center justify-center">
                <div className={`w-full h-full rounded-lg flex flex-col items-center justify-center gap-3 ${paperSurfaceClass}`}>
                  <Loader2 className="w-7 h-7 animate-spin opacity-75" />
                  <p className="text-xs sm:text-sm font-serif font-light">পুরো বইয়ের পৃষ্ঠা সাজানো হচ্ছে...</p>
                </div>
              </div>
            ) : (
              /* WHOLE-BOOK OPEN 2-PAGE TALLER SPREAD + 3D ANIMATED FLIP */
              <div className="w-full max-w-5xl h-[95%] max-h-[600px] flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={turnPagePrev}
                  className="w-9 sm:w-11 h-16 rounded-xl ml-glass-icon-dark text-white flex items-center justify-center shrink-0 transition-colors"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <div
                  ref={spreadContainerRef}
                  className="flex-1 h-full relative rounded-xl p-[6px] sm:p-[9px] bg-gradient-to-b from-[#492A19] via-[#3A1F12] to-[#26140B] shadow-[0_24px_60px_rgba(0,0,0,0.85)] border border-amber-200/20 [perspective:2000px]"
                >
                  <div className="relative w-full h-full flex rounded-md overflow-hidden border-x-[6px] border-[#D9CEB4]">
                    <div
                      onClick={() => {
                        if (!longPressBookmark) turnPagePrev();
                        else setLongPressBookmark(null);
                      }}
                      className="w-1/2 h-full cursor-pointer border-r border-black/15 overflow-hidden relative"
                    >
                      {renderBookPageSheet(physicalPages[spreadIndex], 'left')}
                    </div>

                    <div
                      onClick={() => {
                        if (!longPressBookmark) turnPageNext();
                        else setLongPressBookmark(null);
                      }}
                      className="w-1/2 h-full cursor-pointer overflow-hidden relative"
                    >
                      {renderBookPageSheet(physicalPages[spreadIndex + 1], 'right')}
                    </div>

                    {/* REAL 3D ANIMATED FLIPPING SHEET */}
                    {turningSheet && (
                      <div
                        className={`pointer-events-none absolute top-0 bottom-0 w-1/2 [transform-style:preserve-3d] transition-transform duration-500 ease-in-out ${
                          turningSheet.dir === 'next'
                            ? `right-0 origin-left ${turningSheet.flipped ? '[transform:rotateY(-180deg)]' : '[transform:rotateY(0deg)]'}`
                            : `left-0 origin-right ${turningSheet.flipped ? '[transform:rotateY(180deg)]' : '[transform:rotateY(0deg)]'}`
                        }`}
                      >
                        <div className="absolute inset-0 [backface-visibility:hidden] shadow-2xl overflow-hidden">
                          {renderBookPageSheet(
                            turningSheet.front,
                            turningSheet.dir === 'next' ? 'right' : 'left'
                          )}
                        </div>
                        <div className="absolute inset-0 [transform:rotateY(180deg)] [backface-visibility:hidden] shadow-2xl overflow-hidden">
                          {renderBookPageSheet(
                            turningSheet.back,
                            turningSheet.dir === 'next' ? 'left' : 'right'
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Minimal Long-Press Bookmark ICON-ONLY Button (Zero Text!) */}
                  {longPressBookmark && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        saveCurrentPageProgress(longPressBookmark.pageNumber);
                      }}
                      style={{
                        left: `${longPressBookmark.x}px`,
                        top: `${longPressBookmark.y}px`,
                      }}
                      aria-label="Bookmark current page"
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-[#3A1F12] text-amber-300 border border-amber-300/60 shadow-xl flex items-center justify-center hover:scale-105 transition-transform"
                    >
                      <Bookmark className="w-4 h-4 fill-current" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={turnPageNext}
                  disabled={spreadIndex + 2 >= physicalPages.length}
                  className="w-9 sm:w-11 h-16 rounded-xl ml-glass-icon-dark disabled:opacity-25 text-white flex items-center justify-center shrink-0 transition-colors"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VERIFIED 3D HOLY QURAN LANDSCAPE READER MODAL */}
      {isQuranOpen && <QuranReaderModal onClose={() => setIsQuranOpen(false)} />}

      {/* CAMERA -> CLEAN PDF CONVERTER STUDIO */}
      {isPdfOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[120] bg-[#0B0E14] flex items-center justify-center text-white">
              <Loader2 className="w-7 h-7 animate-spin text-rose-400" />
            </div>
          }
        >
          <LazyPdfStudioModal onClose={() => setIsPdfOpen(false)} />
        </Suspense>
      )}

      {/* MODERN PRO DIGITAL SMARTPHONE CAMERA */}
      {isDigitalCameraOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[125] bg-black flex items-center justify-center text-white">
              <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
            </div>
          }
        >
          <LazyDigitalCameraModal
            onClose={() => setIsDigitalCameraOpen(false)}
            onOpenGallery={() => {
              setIsDigitalCameraOpen(false);
              setIsGalleryOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* PHOTO GALLERY APP (APP CAMERA + PHONE CAMERA SYNC) */}
      {isGalleryOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[125] bg-[#0B0E14] flex items-center justify-center text-white">
              <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
            </div>
          }
        >
          <LazyPhotoGalleryModal
            onClose={() => setIsGalleryOpen(false)}
            onOpenCamera={() => {
              setIsGalleryOpen(false);
              setIsDigitalCameraOpen(true);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
