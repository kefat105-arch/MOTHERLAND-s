/**
 * Isolated Serverless In-App Browser Engine (MOTHERLAND Web Browser)
 *
 * Manages multi-tab browsing state, pre-pinned social & video slots
 * (YouTube, Facebook, Instagram, TikTok, Bilibili), URL/Search omnibox parsing,
 * navigation Back/Forward history, bookmarks, browsing history,
 * Speed Dial portals, and 100% client-direct fallback web search
 * even when the Express server is offline.
 */

import { safeStorageSetItem } from '../../utils/safeStorage';
import type { AIProviderId } from '../ai/aiProvidersRegistry';

const BROWSER_STATE_KEY = 'ml_domain_browser_state_v1';
const PINNED_SEED_FLAG_KEY = 'ml_browser_social_pins_seeded_v2';

export type PinnedSocialId = 'youtube' | 'facebook' | 'instagram' | 'tiktok' | 'bilibili';

export interface BrowserTab {
  id: string;
  title: string;
  url: string; // '' means Speed Dial homepage
  history: string[];
  historyIndex: number;
  providerHint?: AIProviderId;
  pinned?: boolean;
  socialIcon?: PinnedSocialId;
}

export interface PinnedSlotItem {
  id: string;
  name: string;
  url: string;
  socialIcon?: PinnedSocialId;
  badgeText: string;
  badgeBg: string;
  isPreset?: boolean;
}

export interface BrowserBookmark {
  id: string;
  title: string;
  url: string;
  createdAt: string;
}

export interface BrowserHistoryEntry {
  url: string;
  title: string;
  visitedAt: string;
}

export interface BrowserSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export interface SpeedDialPortal {
  id: string;
  name: string;
  url: string;
  badgeText: string;
  badgeBg: string;
  providerId?: AIProviderId;
}

export const DEFAULT_PINNED_SOCIAL_SLOTS: PinnedSlotItem[] = [
  {
    id: 'pin_youtube',
    name: 'YouTube',
    url: 'https://www.youtube.com/',
    socialIcon: 'youtube',
    badgeText: 'YT',
    badgeBg: 'from-red-600 to-rose-700',
    isPreset: true,
  },
  {
    id: 'pin_facebook',
    name: 'Facebook',
    url: 'https://www.facebook.com/',
    socialIcon: 'facebook',
    badgeText: 'FB',
    badgeBg: 'from-blue-600 to-blue-800',
    isPreset: true,
  },
  {
    id: 'pin_instagram',
    name: 'Instagram',
    url: 'https://www.instagram.com/',
    socialIcon: 'instagram',
    badgeText: 'IG',
    badgeBg: 'from-pink-600 via-rose-500 to-amber-500',
    isPreset: true,
  },
  {
    id: 'pin_tiktok',
    name: 'TikTok',
    url: 'https://www.tiktok.com/',
    socialIcon: 'tiktok',
    badgeText: 'TT',
    badgeBg: 'from-zinc-900 via-cyan-600 to-rose-600',
    isPreset: true,
  },
  {
    id: 'pin_bilibili',
    name: 'Bilibili',
    url: 'https://www.bilibili.com/',
    socialIcon: 'bilibili',
    badgeText: 'BL',
    badgeBg: 'from-sky-500 to-pink-500',
    isPreset: true,
  },
];

export const BROWSER_SPEED_DIAL_PORTALS: SpeedDialPortal[] = [
  { id: 'google', name: 'Google', url: 'https://www.google.com/', badgeText: 'G', badgeBg: 'from-blue-600 to-emerald-500' },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://lite.duckduckgo.com/lite/', badgeText: 'DDG', badgeBg: 'from-orange-500 to-red-600' },
  { id: 'wikipedia', name: 'Wikipedia', url: 'https://bn.wikipedia.org/', badgeText: 'W', badgeBg: 'from-slate-600 to-slate-800' },
  { id: 'archive', name: 'Archive', url: 'https://archive.org/', badgeText: 'AR', badgeBg: 'from-zinc-700 to-stone-900' },
];

export interface PersistedBrowserData {
  tabs: BrowserTab[];
  activeTabId: string;
  pinnedSlots: PinnedSlotItem[];
  bookmarks: BrowserBookmark[];
  recentHistory: BrowserHistoryEntry[];
}

function makeDefaultTab(
  url = '',
  title = 'নতুন ট্যাব',
  providerHint?: AIProviderId,
  pinned?: boolean,
  socialIcon?: PinnedSocialId
): BrowserTab {
  return {
    id: `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    url,
    history: [url],
    historyIndex: 0,
    providerHint,
    pinned,
    socialIcon,
  };
}

function buildDefaultPinnedTabs(): BrowserTab[] {
  return DEFAULT_PINNED_SOCIAL_SLOTS.map((slot) => ({
    id: `tab_${slot.id}`,
    title: slot.name,
    url: slot.url,
    history: [slot.url],
    historyIndex: 0,
    pinned: true,
    socialIcon: slot.socialIcon,
  }));
}

function mergeDefaultPinnedSlots(existing?: PinnedSlotItem[]): PinnedSlotItem[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  const existingUrls = new Set(list.map((s) => s.url.replace(/\/+$/, '').toLowerCase()));
  const missingPresets = DEFAULT_PINNED_SOCIAL_SLOTS.filter(
    (p) => !existingUrls.has(p.url.replace(/\/+$/, '').toLowerCase())
  );
  return [...missingPresets, ...list].slice(0, 20);
}

function readBrowserData(): PersistedBrowserData {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(BROWSER_STATE_KEY) : null;
    const alreadySeeded =
      typeof localStorage !== 'undefined' && localStorage.getItem(PINNED_SEED_FLAG_KEY) === '1';

    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedBrowserData>;
      if (Array.isArray(parsed?.tabs) && parsed.tabs.length > 0) {
        let tabs = parsed.tabs.slice(0, 16);
        let pinnedSlots = Array.isArray(parsed.pinnedSlots)
          ? parsed.pinnedSlots
          : [...DEFAULT_PINNED_SOCIAL_SLOTS];

        if (!alreadySeeded) {
          pinnedSlots = mergeDefaultPinnedSlots(pinnedSlots);
          const existingTabUrls = new Set(tabs.map((t) => t.url.replace(/\/+$/, '').toLowerCase()));
          const newPinnedTabs = buildDefaultPinnedTabs().filter(
            (pt) => !existingTabUrls.has(pt.url.replace(/\/+$/, '').toLowerCase())
          );
          const homeTab = tabs.find((t) => t.url === '') || tabs[0];
          const restTabs = tabs.filter((t) => t.id !== homeTab.id);
          tabs = [homeTab, ...newPinnedTabs, ...restTabs].slice(0, 16);
          safeStorageSetItem(PINNED_SEED_FLAG_KEY, '1');
        }

        return {
          tabs,
          activeTabId: parsed.activeTabId || tabs[0].id,
          pinnedSlots,
          bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
          recentHistory: Array.isArray(parsed.recentHistory) ? parsed.recentHistory : [],
        };
      }
    }
  } catch {
    // ignore corrupted cache
  }

  const home = makeDefaultTab('', 'হোমপেজ');
  const pinnedTabs = buildDefaultPinnedTabs();
  safeStorageSetItem(PINNED_SEED_FLAG_KEY, '1');

  return {
    tabs: [home, ...pinnedTabs],
    activeTabId: home.id,
    pinnedSlots: [...DEFAULT_PINNED_SOCIAL_SLOTS],
    bookmarks: [
      { id: 'bm_youtube', title: 'YouTube', url: 'https://www.youtube.com/', createdAt: new Date().toISOString() },
      { id: 'bm_facebook', title: 'Facebook', url: 'https://www.facebook.com/', createdAt: new Date().toISOString() },
      { id: 'bm_instagram', title: 'Instagram', url: 'https://www.instagram.com/', createdAt: new Date().toISOString() },
      { id: 'bm_tiktok', title: 'TikTok', url: 'https://www.tiktok.com/', createdAt: new Date().toISOString() },
      { id: 'bm_bilibili', title: 'Bilibili', url: 'https://www.bilibili.com/', createdAt: new Date().toISOString() },
      { id: 'bm_chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com/', createdAt: new Date().toISOString() },
      { id: 'bm_gemini', title: 'Gemini', url: 'https://gemini.google.com/', createdAt: new Date().toISOString() },
      { id: 'bm_perplexity', title: 'Perplexity', url: 'https://www.perplexity.ai/', createdAt: new Date().toISOString() },
    ],
    recentHistory: [],
  };
}

function saveBrowserData(data: PersistedBrowserData): void {
  try {
    safeStorageSetItem(
      BROWSER_STATE_KEY,
      JSON.stringify({
        tabs: data.tabs.slice(0, 16),
        activeTabId: data.activeTabId,
        pinnedSlots: data.pinnedSlots.slice(0, 20),
        bookmarks: data.bookmarks.slice(0, 40),
        recentHistory: data.recentHistory.slice(0, 50),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function resolveOmniboxInput(rawInput: string): { type: 'home' | 'url' | 'search'; value: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) return { type: 'home', value: '' };

  if (/^(?:javascript|data|vbscript|file):/i.test(trimmed)) {
    return { type: 'search', value: trimmed };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      return { type: 'url', value: u.toString() };
    } catch {
      return { type: 'search', value: trimmed };
    }
  }

  if (!/\s/.test(trimmed) && /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:\/.*)?$/.test(trimmed)) {
    return { type: 'url', value: `https://${trimmed}` };
  }

  return { type: 'search', value: trimmed };
}

export const serverlessBrowserEngine = {
  loadState(): PersistedBrowserData {
    return readBrowserData();
  },

  saveState(data: PersistedBrowserData): void {
    saveBrowserData(data);
  },

  createTab(
    url = '',
    title = 'নতুন ট্যাব',
    providerHint?: AIProviderId,
    pinned?: boolean,
    socialIcon?: PinnedSocialId
  ): BrowserTab {
    return makeDefaultTab(url, title, providerHint, pinned, socialIcon);
  },

  buildProxyFrameUrl(targetUrl: string): string {
    return `/api/browser/view?url=${encodeURIComponent(targetUrl)}`;
  },

  async searchWebServerless(query: string): Promise<BrowserSearchResult[]> {
    const q = query.trim();
    if (!q) return [];

    try {
      const res = await fetch(`/api/browser/search?q=${encodeURIComponent(q)}`, {
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.items) && json.items.length > 0) {
          return json.items;
        }
      }
    } catch {
      // Fallback straight to browser CORS APIs
    }

    const items: BrowserSearchResult[] = [];
    const isBn = /[\u0980-\u09FF]/.test(q);
    const wikiHost = isBn ? 'bn.wikipedia.org' : 'en.wikipedia.org';

    await Promise.allSettled([
      (async () => {
        const res = await fetch(
          `https://${wikiHost}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            q
          )}&srlimit=6&format=json&origin=*`
        );
        if (!res.ok) return;
        const json = await res.json();
        for (const h of json?.query?.search || []) {
          const title = String(h?.title || '').trim();
          if (!title) continue;
          items.push({
            title,
            url: `https://${wikiHost}/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
            snippet: String(h?.snippet || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
            source: 'Wikipedia',
          });
        }
      })(),
      (async () => {
        const res = await fetch(
          `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`
        );
        if (!res.ok) return;
        const d = await res.json();
        if (d?.AbstractText && d?.AbstractURL) {
          items.unshift({
            title: String(d.Heading || q),
            url: String(d.AbstractURL),
            snippet: String(d.AbstractText),
            source: 'DuckDuckGo',
          });
        }
      })(),
    ]);

    return items;
  },
};
