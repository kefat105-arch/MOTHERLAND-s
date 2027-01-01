import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Globe,
  Languages,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { GoogleOverlayPayload } from '../../smartclass/types';
import { serverlessBrowserEngine } from '../../services/browser/serverlessBrowserEngine';

interface OrganicResult {
  title: string;
  url: string;
  displayUrl: string;
  snippet: string;
}

interface SearchBundle {
  query: string;
  normalizedQuery: string;
  aiOverview: string;
  knowledgePanel?: { title: string; subtitle?: string; summary: string; url?: string };
  organicResults: OrganicResult[];
  peopleAlsoAsk: string[];
  relatedSearches: string[];
}

interface ReaderPageData {
  url: string;
  title: string;
  paragraphs: string[];
  links: Array<{ title: string; url: string }>;
}

interface SmartBoardGoogleDisplayProps {
  payload: GoogleOverlayPayload;
  onOpenYouTubeUrl: (videoIdOrQuery: string) => void;
  onOpenMapUrl: (query: string) => void;
  onClose: () => void;
}

export const SmartBoardGoogleDisplay: React.FC<SmartBoardGoogleDisplayProps> = ({
  payload,
  onOpenYouTubeUrl,
  onOpenMapUrl,
  onClose,
}) => {
  const [typedQuery, setTypedQuery] = useState<string>('');
  const [inputQuery, setInputQuery] = useState<string>(payload.query || '');
  const [lang, setLang] = useState<'en' | 'bn'>(payload.language || 'en');
  const [loading, setLoading] = useState<boolean>(false);
  const [bundle, setBundle] = useState<SearchBundle | null>(null);
  const [readerPage, setReaderPage] = useState<ReaderPageData | null>(null);
  const [readerUrlInput, setReaderUrlInput] = useState<string>('');
  const [siteQuery, setSiteQuery] = useState<string>('');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const performGoogleSearch = async (rawQ: string, targetLang: 'en' | 'bn' = lang) => {
    const cleanQ = rawQ.trim();
    if (!cleanQ) return;
    setReaderPage(null);
    setLoading(true);
    try {
      let parsed: SearchBundle | null = null;
      try {
        const res = await fetch('/api/google/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: cleanQ, language: targetLang }),
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('application/json')) {
          const json = await res.json();
          if (json && Array.isArray(json.organicResults)) {
            parsed = json;
          }
        }
      } catch {
        // fall through to browser-direct search
      }

      if (!parsed) {
        const directHits = await serverlessBrowserEngine.searchWebServerless(cleanQ);
        parsed = {
          query: cleanQ,
          normalizedQuery: cleanQ.toLowerCase(),
          aiOverview: directHits[0]?.snippet || '',
          knowledgePanel: directHits[0]
            ? {
                title: directHits[0].title,
                subtitle: directHits[0].source,
                summary: directHits[0].snippet,
                url: directHits[0].url,
              }
            : undefined,
          organicResults: directHits.map((h) => ({
            title: h.title,
            url: h.url,
            displayUrl: h.url,
            snippet: h.snippet,
          })),
          peopleAlsoAsk: [],
          relatedSearches: [],
        };
      }
      setBundle(parsed);
    } catch {
      // ignore error silently
    } finally {
      setLoading(false);
    }
  };

  const openUrlInsideBoard = async (targetUrl: string) => {
    const u = targetUrl.trim();
    if (!u) return;

    // Direct routing into SmartBoard YouTube / Maps when appropriate
    if (/youtube\.com|youtu\.be/i.test(u)) {
      const vMatch = u.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{6,15})/);
      onOpenYouTubeUrl(vMatch?.[1] || bundle?.query || 'YouTube');
      return;
    }
    if (/maps\.google\.|google\.com\/maps/i.test(u)) {
      onOpenMapUrl(bundle?.query || 'Dhaka');
      return;
    }

    setLoading(true);
    setReaderUrlInput(u);
    try {
      let pageData: ReaderPageData | null = null;
      try {
        const res = await fetch('/api/google/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: u, language: lang }),
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('application/json')) {
          pageData = await res.json();
        }
      } catch {
        // fallback below
      }

      if (!pageData) {
        const wikiMatch = u.match(/https?:\/\/([a-z-]+)\.wikipedia\.org\/wiki\/([^?#]+)/i);
        if (wikiMatch) {
          const summaryRes = await fetch(
            `https://${wikiMatch[1]}.wikipedia.org/api/rest_v1/page/summary/${wikiMatch[2]}`
          ).catch(() => null);
          if (summaryRes?.ok) {
            const sum = await summaryRes.json().catch(() => null);
            if (sum?.extract) {
              pageData = {
                url: u,
                title: String(sum.title || decodeURIComponent(wikiMatch[2]).replace(/_/g, ' ')),
                paragraphs: [String(sum.extract)],
                links: [],
              };
            }
          }
        }
      }

      setReaderPage(
        pageData || {
          url: u,
          title: u,
          paragraphs: [
            bundle?.organicResults.find((r) => r.url === u)?.snippet ||
              'Direct article preview loaded offline.',
          ],
          links: [],
        }
      );
    } catch {
      // fallback minimal card
    } finally {
      setLoading(false);
    }
  };

  const switchDisplayLanguage = async (nextLang: 'en' | 'bn') => {
    setLang(nextLang);
    if (bundle) {
      setLoading(true);
      try {
        const res = await fetch('/api/google/localize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bundle, language: nextLang }),
        });
        const localized = await res.json();
        if (localized?.organicResults) setBundle(localized);
      } catch {
        // keep current
      } finally {
        setLoading(false);
      }
    }
  };

  // Character-by-character typing animation on voice search commands
  useEffect(() => {
    if (payload.language && payload.language !== lang) {
      void switchDisplayLanguage(payload.language);
    }
    if (payload.action === 'back') {
      setReaderPage(null);
      return;
    }
    if (payload.action === 'scroll' && scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({
        top: payload.direction === 'up' ? -280 : 280,
        behavior: 'smooth',
      });
      return;
    }
    if (payload.action === 'open_result') {
      if (payload.url) {
        void openUrlInsideBoard(payload.url);
      } else if (bundle?.organicResults?.length) {
        const idx = Math.max(0, (payload.resultIndex || 1) - 1);
        const pick = bundle.organicResults[idx] || bundle.organicResults[0];
        if (pick) void openUrlInsideBoard(pick.url);
      }
      return;
    }
    if (payload.action === 'site_search' && payload.siteHost && payload.query) {
      const q = `site:${payload.siteHost} ${payload.query}`;
      setInputQuery(q);
      void performGoogleSearch(q, lang);
      return;
    }

    const q = (payload.query || '').trim();
    if (!q) return;
    setInputQuery(q);
    let i = 0;
    const timer = window.setInterval(() => {
      i += 2;
      setTypedQuery(q.slice(0, i));
      if (i >= q.length) {
        window.clearInterval(timer);
        void performGoogleSearch(q, payload.language || lang);
      }
    }, 28);
    return () => window.clearInterval(timer);
  }, [payload.query, payload.action, payload.url, payload.resultIndex, payload.siteHost, payload.language, payload.direction]);

  return (
    <div className="w-full h-full flex flex-col bg-white text-slate-900 rounded-2xl border border-slate-200 overflow-hidden shadow-2xl">
      {/* Authentic Google-Style Header Bar */}
      <div className="px-3 sm:px-4 py-2.5 bg-white border-b border-slate-200 flex items-center gap-2 shrink-0">
        {readerPage ? (
          <button
            type="button"
            onClick={() => setReaderPage(null)}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 shrink-0"
            aria-label="Back to search results"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
        ) : (
          <div className="text-base font-black tracking-tight shrink-0 select-none">
            <span className="text-[#4285F4]">G</span>
            <span className="text-[#EA4335]">o</span>
            <span className="text-[#FBBC05]">o</span>
            <span className="text-[#4285F4]">g</span>
            <span className="text-[#34A853]">l</span>
            <span className="text-[#EA4335]">e</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (readerPage && readerUrlInput.trim()) {
              void openUrlInsideBoard(readerUrlInput);
            } else {
              void performGoogleSearch(inputQuery, lang);
            }
          }}
          className="flex-1 flex items-center gap-1.5"
        >
          <div className="relative flex-1">
            {readerPage ? (
              <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            ) : (
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            )}
            <input
              type="text"
              value={readerPage ? readerUrlInput : inputQuery || typedQuery}
              onChange={(e) =>
                readerPage ? setReaderUrlInput(e.target.value) : setInputQuery(e.target.value)
              }
              placeholder={readerPage ? 'Enter URL...' : 'Search Google or type a URL...'}
              className="w-full h-9 pl-9 pr-3 rounded-full bg-slate-100 border border-slate-200 text-xs sm:text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-blue-500"
            />
          </div>
        </form>

        <button
          type="button"
          onClick={() => void switchDisplayLanguage(lang === 'en' ? 'bn' : 'en')}
          className="h-8 px-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1 shrink-0"
        >
          <Languages className="w-3.5 h-3.5 text-blue-600" />
          <span>{lang === 'en' ? 'EN' : 'বাংলা'}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-600 flex items-center justify-center shrink-0"
          aria-label="Close Google"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main Content Area */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
        {loading && (
          <div className="flex items-center gap-2 text-xs text-blue-600 font-semibold">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{lang === 'bn' ? 'তথ্য খোঁজা হচ্ছে...' : 'Loading live results...'}</span>
          </div>
        )}

        {/* Interactive In-Board Web Page Reader */}
        {readerPage ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">{readerPage.title}</h2>
                <p className="text-xs text-emerald-700 truncate">{readerPage.url}</p>
              </div>
              <div className="flex items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    try {
                      const host = new URL(readerPage.url).hostname;
                      void performGoogleSearch(`site:${host} ${siteQuery}`, lang);
                    } catch {
                      void performGoogleSearch(siteQuery, lang);
                    }
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="text"
                    value={siteQuery}
                    onChange={(e) => setSiteQuery(e.target.value)}
                    placeholder="Search this site..."
                    className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs"
                  />
                </form>
                <a
                  href={readerPage.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <span>Open Live Site</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="space-y-2.5 text-sm leading-relaxed text-slate-800">
              {readerPage.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>

            {readerPage.links.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Page Links</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {readerPage.links.slice(0, 10).map((lnk, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void openUrlInsideBoard(lnk.url)}
                      className="p-2 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 text-left text-xs font-medium text-blue-700 truncate"
                    >
                      {lnk.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : bundle ? (
          <div className="space-y-4">
            {/* AI Overview Card */}
            {bundle.aiOverview && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-blue-700">
                  <Sparkles className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'AI সংক্ষিপ্ত উত্তর' : 'AI Overview'}</span>
                </div>
                <p className="text-xs sm:text-sm leading-relaxed text-slate-800">{bundle.aiOverview}</p>
              </div>
            )}

            {/* Knowledge Panel */}
            {bundle.knowledgePanel && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <h3 className="text-sm font-bold text-slate-900">{bundle.knowledgePanel.title}</h3>
                {bundle.knowledgePanel.subtitle && (
                  <p className="text-xs text-slate-500">{bundle.knowledgePanel.subtitle}</p>
                )}
                <p className="text-xs text-slate-700 leading-relaxed">{bundle.knowledgePanel.summary}</p>
              </div>
            )}

            {/* Organic SERP Results */}
            <div className="space-y-3">
              {bundle.organicResults.map((res, rIdx) => (
                <div key={rIdx} className="space-y-0.5">
                  <div className="text-[11px] text-slate-500 truncate">{res.displayUrl || res.url}</div>
                  <button
                    type="button"
                    onClick={() => void openUrlInsideBoard(res.url)}
                    className="text-sm sm:text-base font-semibold text-blue-700 hover:underline text-left block"
                  >
                    {res.title}
                  </button>
                  <p className="text-xs text-slate-600 line-clamp-2">{res.snippet}</p>
                </div>
              ))}
            </div>

            {/* People Also Ask / Related */}
            {bundle.relatedSearches?.length > 0 && (
              <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-1.5">
                {bundle.relatedSearches.map((rq, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setInputQuery(rq);
                      void performGoogleSearch(rq, lang);
                    }}
                    className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                  >
                    {rq}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 py-10">
            <div className="text-3xl font-black tracking-tight select-none">
              <span className="text-[#4285F4]">G</span>
              <span className="text-[#EA4335]">o</span>
              <span className="text-[#FBBC05]">o</span>
              <span className="text-[#4285F4]">g</span>
              <span className="text-[#34A853]">l</span>
              <span className="text-[#EA4335]">e</span>
            </div>
            <p className="text-xs text-slate-500">
              {lang === 'bn'
                ? 'ম্যাডামকে যেকোনো ওয়েব রিসার্চ বা সাইট খোলার নির্দেশ দিন'
                : 'Search any topic, open any website, or ask Madam to research live'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
