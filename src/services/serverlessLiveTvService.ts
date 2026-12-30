/**
 * MOTHERLAND Serverless Worldwide Live TV Directory & Resolver
 *
 * Loads ALL clean live TV channels from around the entire world (~8,900+ live channels
 * across 180+ countries) directly from iptv-org.github.io API JSON + IndexedDB cache.
 * Supports country priority ordering:
 *   - Selected country X -> India (IN) -> Bangladesh (BD) -> Rest of World
 *   - Bangladesh (BD)    -> India (IN) -> Rest of World
 *   - India (IN)         -> Bangladesh (BD) -> Rest of World
 */

export interface ServerlessLiveStreamSource {
  url: string;
  referrer?: string;
  userAgent?: string;
  quality?: string;
}

export interface ServerlessLiveCountryMeta {
  code: string;
  name: string;
  flag: string;
  count: number;
}

export interface ServerlessLiveChannelItem {
  id: string;
  name: string;
  country: string;
  countryName?: string;
  countryFlag?: string;
  categories: string[];
  logo: string;
  streamType?: 'hls' | 'youtube_live';
  streams: ServerlessLiveStreamSource[];
  youtubeChannelId?: string;
  youtubeHandle?: string;
  youtubeLiveQuery?: string;
  fallbackLiveVideoId?: string;
  matchKeywords?: string[];
  isBangla?: boolean;
  isWestBengal?: boolean;
  isCartoon?: boolean;
}

const LIVE_CATALOG_IDB_NAME = 'motherland_world_livetv_db_v3';
const LIVE_CATALOG_IDB_STORE = 'catalog';
const LIVE_CATALOG_IDB_KEY = 'world_live_tv_v3';
const LIVE_RESOLVED_YT_CACHE_KEY = 'ml_domain_live_tv_resolved_v1';
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const YT_RESOLVE_TTL_MS = 15 * 60 * 1000;

interface CachedWorldCatalogPayload {
  cachedAt: number;
  channels: ServerlessLiveChannelItem[];
  countries: ServerlessLiveCountryMeta[];
}

let memoryCatalogCache: CachedWorldCatalogPayload | null = null;
let inflightCatalogFetch: Promise<CachedWorldCatalogPayload> | null = null;

// Preserved export for directYouTubeService Live news search compatibility
export const BD_YOUTUBE_LIVE_CHANNELS: ServerlessLiveChannelItem[] = [
  {
    id: 'jamuna-tv-bd',
    name: 'Jamuna TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: 'https://www.jamuna.tv/uploads/settings/jtv-logo-whitelogo-1-1754573204.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCN6sm8iHiPd0cnoUardDAnw',
    youtubeHandle: '@jamunatvbd',
    youtubeLiveQuery: 'Jamuna TV live bangladesh',
    fallbackLiveVideoId: 'P9j_bo_dg44',
    matchKeywords: ['jamuna', 'যমুনা'],
    isBangla: true,
  },
  {
    id: 'channel-24-bd',
    name: 'Channel 24',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: 'https://i.imgur.com/4JLkaF7.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCHLqIOMPk20w-6cFgkA90jw',
    youtubeHandle: '@channel24digital',
    youtubeLiveQuery: 'Channel 24 live bangladesh',
    fallbackLiveVideoId: 'WMlDSbd6uB0',
    matchKeywords: ['channel 24', 'চ্যানেল ২৪', 'চ্যানেল 24'],
    isBangla: true,
  },
  {
    id: 'independent-tv-bd',
    name: 'Independent TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: 'https://i.imgur.com/POXFhGN.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCATUkaOHwO9EP_W87zCiPbA',
    youtubeHandle: '@IndependentTelevision',
    youtubeLiveQuery: 'Independent Television live bangladesh',
    fallbackLiveVideoId: 'iWq2kH0iq2Q',
    matchKeywords: ['independent', 'ইনডিপেনডেন্ট'],
    isBangla: true,
  },
  {
    id: 'somoy-tv-bd',
    name: 'Somoy TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['news'],
    logo: 'https://i.ibb.co/kgf3jmSJ/1000044379.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@somoynews360',
    youtubeLiveQuery: 'Somoy TV live bangladesh',
    fallbackLiveVideoId: 'P9j_bo_dg44',
    matchKeywords: ['somoy', 'সময়', 'সময়'],
    isBangla: true,
  },
];

export const EMERGENCY_LIVE_TV_FALLBACK: ServerlessLiveChannelItem[] = [
  {
    id: 'ATNBangla.bd',
    name: 'ATN Bangla',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general'],
    logo: 'https://i.imgur.com/K1HmMRz.png',
    streamType: 'hls',
    streams: [{ url: 'https://tvsen5.aynaott.com/atnbangla/index.m3u8' }],
    isBangla: true,
  },
  {
    id: 'BanglaVision.bd',
    name: 'Bangla Vision',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general'],
    logo: 'https://i.imgur.com/nCWgp38.png',
    streamType: 'hls',
    streams: [{ url: 'https://tvsen5.aynaott.com/banglavision/index.m3u8' }],
    isBangla: true,
  },
  {
    id: 'BoishakhiTV.bd',
    name: 'Boishakhi TV',
    country: 'BD',
    countryName: 'Bangladesh',
    countryFlag: '🇧🇩',
    categories: ['general'],
    logo: 'https://i.imgur.com/gxL05Y4.png',
    streamType: 'hls',
    streams: [{ url: 'https://boishakhi.sonarbanglatv.com/boishakhi/boishakhitv/index.m3u8' }],
    isBangla: true,
  },
];

export function normalizeLiveCountryCode(raw?: string | null): string {
  const code = String(raw || '').trim().toUpperCase();
  if (!code) return 'INTL';
  if (code === 'UK') return 'GB';
  return code;
}

function readLocalJson<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocalJson(key: string, val: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(val));
    }
  } catch {
    // ignore
  }
}

function openLiveTvDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(LIVE_CATALOG_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LIVE_CATALOG_IDB_STORE)) {
          db.createObjectStore(LIVE_CATALOG_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbCatalog(): Promise<CachedWorldCatalogPayload | null> {
  const db = await openLiveTvDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LIVE_CATALOG_IDB_STORE, 'readonly');
      const store = tx.objectStore(LIVE_CATALOG_IDB_STORE);
      const req = store.get(LIVE_CATALOG_IDB_KEY);
      req.onsuccess = () => resolve((req.result as CachedWorldCatalogPayload) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeIdbCatalog(payload: CachedWorldCatalogPayload): Promise<void> {
  const db = await openLiveTvDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LIVE_CATALOG_IDB_STORE, 'readwrite');
      const store = tx.objectStore(LIVE_CATALOG_IDB_STORE);
      store.put(payload, LIVE_CATALOG_IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function isCartoonChannel(c: any): boolean {
  const cats: string[] = Array.isArray(c?.categories) ? c.categories : [];
  if (cats.some((cat) => cat === 'kids' || cat === 'animation')) return true;
  const name = String(c?.name || '');
  return /cartoon|kids|nick|disney|pogo|boomerang|babytv|sonic|cbbc|cbeebies|toons|anime|animax|moonbug|duronto/i.test(
    name
  );
}

function isBanglaChannel(c: any): boolean {
  const country = normalizeLiveCountryCode(c?.country);
  if (country === 'BD') return true;
  const name = `${String(c?.name || '')} ${Array.isArray(c?.alt_names) ? c.alt_names.join(' ') : ''}`;
  return /\b(bangla|bengali|kolkata|calcutta|dhaka|jalsha|aath|ananda|ghanta|rupashi|rupasi|tara tv|sangeet bangla|somoy|jamuna|ekattor|deepto|boishakhi|iqra bangla|peace tv bangla)\b/i.test(
    name
  );
}

function isWestBengalChannel(
  c: any,
  wbFeedMatchMap: Map<string, { isSubdivisionWB: boolean; isDedicatedBen: boolean }>
): boolean {
  if (normalizeLiveCountryCode(c?.country) !== 'IN') return false;
  const feedInfo = wbFeedMatchMap.get(String(c?.id || ''));
  if (feedInfo?.isSubdivisionWB) return true;

  const fullText = `${String(c?.name || '')} ${
    Array.isArray(c?.alt_names) ? c.alt_names.join(' ') : ''
  } ${String(c?.id || '')}`;

  // Exclude explicit non-West-Bengal regional Indian stations (e.g., Tripura, Odisha, Assam)
  if (/\b(tripura|odisha|odia|assam|gujarat|marathi|uttarakhand|kalak|taas)\b/i.test(fullText)) {
    return false;
  }

  if (feedInfo?.isDedicatedBen) return true;

  return /\b(bangla|bengali|kolkata|calcutta|star\s*jalsha|jalsha|sony\s*aath|aakaash\s*aath|akaash\s*aath|abp\s*ananda|24\s*ghanta|rupashi|rupasi|tara\s*tv|sangeet\s*bangla|dhoom\s*music|rongeen|r\s*plus|ctvn|akd|zillar\s*barta|jomjomat|sristi\s*tv|ananda\s*barta)\b/i.test(
    fullText
  );
}

export function computeLiveChannelCounts(list: ServerlessLiveChannelItem[]) {
  return {
    all: list.length,
    BD: list.filter((c) => c.country === 'BD').length,
    BANGLA: list.filter((c) => c.isBangla || c.country === 'BD').length,
    CARTOON: list.filter(
      (c) =>
        c.isCartoon ||
        c.categories.includes('kids') ||
        c.categories.includes('animation')
    ).length,
    PK: list.filter((c) => c.country === 'PK').length,
    IN: list.filter((c) => c.country === 'IN').length,
  };
}

/**
 * Exact Priority Sorter requested by the user:
 *  - If Bangladesh ('BD') selected: 1. BD -> 2. IN -> 3. Rest of World
 *  - If India ('IN') selected:      1. IN -> 2. BD -> 3. Rest of World
 *  - If any country X selected:     1. X  -> 2. IN -> 3. BD -> 4. Rest of World
 */
export function sortChannelsByCountryPriority(
  list: ServerlessLiveChannelItem[],
  selectedCountry: string = 'BD'
): ServerlessLiveChannelItem[] {
  const sel = normalizeLiveCountryCode(selectedCountry || 'BD');
  const getTier = (countryCode: string): number => {
    const code = normalizeLiveCountryCode(countryCode);
    if (sel === 'BD') {
      if (code === 'BD') return 0;
      if (code === 'IN') return 1;
      return 2;
    }
    if (sel === 'IN') {
      if (code === 'IN') return 0;
      if (code === 'BD') return 1;
      return 2;
    }
    if (code === sel) return 0;
    if (code === 'IN') return 1;
    if (code === 'BD') return 2;
    return 3;
  };

  return [...list].sort((a, b) => {
    const ta = getTier(a.country);
    const tb = getTier(b.country);
    if (ta !== tb) return ta - tb;
    if (a.country !== b.country) {
      return (a.countryName || a.country).localeCompare(b.countryName || b.country);
    }
    return a.name.localeCompare(b.name);
  });
}

export function filterLiveChannels(
  list: ServerlessLiveChannelItem[],
  params?: { region?: string; category?: string; q?: string }
): ServerlessLiveChannelItem[] {
  let out = list;
  if (params?.region && params.region !== 'all') {
    if (params.region === 'BANGLA') {
      out = out.filter((c) => c.isBangla || c.country === 'BD');
    } else if (params.region === 'CARTOON') {
      out = out.filter(
        (c) =>
          c.isCartoon ||
          c.categories.includes('kids') ||
          c.categories.includes('animation')
      );
    } else {
      const target = normalizeLiveCountryCode(params.region);
      out = out.filter((c) => normalizeLiveCountryCode(c.country) === target);
    }
  }
  if (params?.category && params.category !== 'all' && params.category !== 'saved') {
    const cat = params.category.toLowerCase();
    out = out.filter((c) =>
      cat === 'cartoon'
        ? c.isCartoon || c.categories.includes('kids') || c.categories.includes('animation')
        : c.categories.some((x) => x.toLowerCase() === cat)
    );
  }
  if (params?.q && params.q.trim()) {
    const q = params.q.trim().toLowerCase();
    out = out.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q) ||
        (c.countryName || '').toLowerCase().includes(q) ||
        c.categories.some((x) => x.toLowerCase().includes(q))
    );
  }
  return out;
}

export function getCuratedFallbackCatalog(): ServerlessLiveChannelItem[] {
  return [...EMERGENCY_LIVE_TV_FALLBACK];
}

async function fetchFreshWorldwideLiveCatalog(): Promise<CachedWorldCatalogPayload> {
  const [chRes, stRes, lgRes, coRes, rawFeeds] = await Promise.all([
    fetch('https://iptv-org.github.io/api/channels.json'),
    fetch('https://iptv-org.github.io/api/streams.json'),
    fetch('https://iptv-org.github.io/api/logos.json'),
    fetch('https://iptv-org.github.io/api/countries.json'),
    fetch('https://iptv-org.github.io/api/feeds.json')
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []),
  ]);

  if (!chRes.ok || !stRes.ok || !lgRes.ok || !coRes.ok) {
    throw new Error('Failed to load worldwide live TV directory');
  }

  const [rawChannels, rawStreams, rawLogos, rawCountries] = (await Promise.all([
    chRes.json(),
    stRes.json(),
    lgRes.json(),
    coRes.json(),
  ])) as [any[], any[], any[], any[]];

  const wbFeedMatchMap = new Map<string, { isSubdivisionWB: boolean; isDedicatedBen: boolean }>();
  if (Array.isArray(rawFeeds)) {
    for (const f of rawFeeds) {
      if (!f?.channel) continue;
      const chId = String(f.channel);
      const area: string[] = Array.isArray(f.broadcast_area) ? f.broadcast_area : [];
      const langs: string[] = Array.isArray(f.languages) ? f.languages : [];
      const isSubdivisionWB = area.some((a) => String(a) === 's/IN-WB' || String(a).endsWith('/IN-WB'));
      const isDedicatedBen = langs.includes('ben') && langs.length <= 2;
      if (isSubdivisionWB || isDedicatedBen) {
        const prev = wbFeedMatchMap.get(chId);
        wbFeedMatchMap.set(chId, {
          isSubdivisionWB: Boolean(prev?.isSubdivisionWB || isSubdivisionWB),
          isDedicatedBen: Boolean(prev?.isDedicatedBen || isDedicatedBen),
        });
      }
    }
  }

  const countryInfoMap = new Map<string, { name: string; flag: string }>();
  for (const co of rawCountries) {
    if (!co?.code) continue;
    const code = normalizeLiveCountryCode(co.code);
    if (!countryInfoMap.has(code)) {
      countryInfoMap.set(code, {
        name: String(co.name || code),
        flag: String(co.flag || '🌍'),
      });
    }
  }
  if (!countryInfoMap.has('GB')) {
    countryInfoMap.set('GB', { name: 'United Kingdom', flag: '🇬🇧' });
  }

  const logoMap = new Map<string, string>();
  for (const l of rawLogos) {
    if (l?.channel && typeof l?.url === 'string' && l.url.startsWith('https://') && !logoMap.has(l.channel)) {
      logoMap.set(l.channel, l.url);
    }
  }

  const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const streamsByChannel = new Map<string, ServerlessLiveStreamSource[]>();
  for (const s of rawStreams) {
    if (!s?.channel || typeof s?.url !== 'string') continue;
    const url = s.url.trim();
    const isHttps = url.startsWith('https://');
    const isHttp = url.startsWith('http://');
    if (!isHttps && !isHttp) continue;
    // Direct browser HLS playback on HTTPS requires HTTPS streams (prevents Mixed Content errors)
    if (isHttpsPage && !isHttps) continue;

    const list = streamsByChannel.get(s.channel) || [];
    if (list.length < 3 && !list.some((x) => x.url === url)) {
      list.push({
        url,
        referrer: s.referrer || undefined,
        userAgent: s.user_agent || undefined,
        quality: typeof s.quality === 'string' ? s.quality : undefined,
      });
      streamsByChannel.set(s.channel, list);
    }
  }

  const deduped = new Map<string, ServerlessLiveChannelItem>();
  const countryCounts = new Map<string, number>();

  for (const c of rawChannels) {
    if (!c || c.is_nsfw || c.closed) continue;
    const catsRaw: string[] = Array.isArray(c.categories) ? c.categories : [];
    if (catsRaw.some((cat) => String(cat).toLowerCase() === 'xxx')) continue;

    const chStreams = streamsByChannel.get(c.id);
    if (!chStreams || chStreams.length === 0) continue;

    // Prioritize HTTPS + higher quality streams first
    const sortedStreams = [...chStreams].sort((a, b) => {
      const httpsDiff = Number(b.url.startsWith('https://')) - Number(a.url.startsWith('https://'));
      if (httpsDiff !== 0) return httpsDiff;
      const qa = parseInt(String(a.quality || '0'), 10) || 0;
      const qb = parseInt(String(b.quality || '0'), 10) || 0;
      return qb - qa;
    });

    const countryCode = normalizeLiveCountryCode(c.country);
    const coMeta = countryInfoMap.get(countryCode) || { name: countryCode, flag: '🌍' };
    const cartoon = isCartoonChannel(c);
    const cats = catsRaw.length > 0 ? [...catsRaw] : ['general'];
    if (cartoon && !cats.includes('kids')) cats.unshift('kids');

    const westBengal = isWestBengalChannel(c, wbFeedMatchMap);
    const item: ServerlessLiveChannelItem = {
      id: String(c.id),
      name: String(c.name || c.id),
      country: countryCode,
      countryName: coMeta.name,
      countryFlag: coMeta.flag,
      categories: cats,
      logo: logoMap.get(c.id) || '',
      streamType: 'hls',
      streams: sortedStreams,
      isBangla: isBanglaChannel(c) || westBengal,
      isWestBengal: westBengal,
      isCartoon: cartoon,
    };

    if (!deduped.has(item.id)) {
      deduped.set(item.id, item);
      countryCounts.set(countryCode, (countryCounts.get(countryCode) || 0) + 1);
    }
  }

  // Ensure essential BD fallback HLS channels exist if missing
  for (const fallback of EMERGENCY_LIVE_TV_FALLBACK) {
    if (!deduped.has(fallback.id)) {
      deduped.set(fallback.id, fallback);
      countryCounts.set(fallback.country, (countryCounts.get(fallback.country) || 0) + 1);
    }
  }

  const allChannels = sortChannelsByCountryPriority(Array.from(deduped.values()), 'BD');

  const countries: ServerlessLiveCountryMeta[] = Array.from(countryCounts.entries())
    .map(([code, count]) => {
      const meta = countryInfoMap.get(code) || { name: code, flag: '🌍' };
      return {
        code,
        name: meta.name,
        flag: meta.flag,
        count,
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const payload: CachedWorldCatalogPayload = {
    cachedAt: Date.now(),
    channels: allChannels,
    countries,
  };
  memoryCatalogCache = payload;
  void writeIdbCatalog(payload);
  return payload;
}

export async function getServerlessLiveCatalog(params?: {
  region?: string;
  category?: string;
  q?: string;
  refresh?: string;
}): Promise<{
  channels: ServerlessLiveChannelItem[];
  countries: ServerlessLiveCountryMeta[];
  total: number;
  counts: { all: number; BD: number; BANGLA: number; CARTOON: number; PK: number; IN: number };
}> {
  const forceRefresh = params?.refresh === '1';

  let payload: CachedWorldCatalogPayload | null = null;
  if (!forceRefresh && memoryCatalogCache && Date.now() - memoryCatalogCache.cachedAt < CATALOG_TTL_MS) {
    payload = memoryCatalogCache;
  } else if (!forceRefresh) {
    const idb = await readIdbCatalog();
    if (idb?.channels?.length && Date.now() - idb.cachedAt < CATALOG_TTL_MS) {
      payload = idb;
      memoryCatalogCache = idb;
    }
  }

  if (!payload) {
    try {
      if (!inflightCatalogFetch || forceRefresh) {
        inflightCatalogFetch = fetchFreshWorldwideLiveCatalog().finally(() => {
          inflightCatalogFetch = null;
        });
      }
      payload = await inflightCatalogFetch;
    } catch {
      const stale = await readIdbCatalog();
      if (stale?.channels?.length) {
        payload = stale;
      } else {
        const fb = getCuratedFallbackCatalog();
        payload = {
          cachedAt: Date.now(),
          channels: fb,
          countries: [{ code: 'BD', name: 'Bangladesh', flag: '🇧🇩', count: fb.length }],
        };
      }
    }
  }

  const counts = computeLiveChannelCounts(payload.channels);
  const filtered = filterLiveChannels(payload.channels, params);
  return {
    channels: filtered,
    countries: payload.countries,
    total: filtered.length,
    counts,
  };
}

export async function resolveServerlessYoutubeLive(
  channelId: string,
  liveSearchFn?: (query: string, channelId?: string) => Promise<{ videoId: string; title: string; channelAvatar?: string } | null>
): Promise<{ videoId: string; title: string; channelAvatar?: string }> {
  const cacheMap =
    readLocalJson<Record<string, { videoId: string; title: string; channelAvatar?: string; cachedAt: number }>>(
      LIVE_RESOLVED_YT_CACHE_KEY
    ) || {};
  const hit = cacheMap[channelId];
  if (hit && hit.videoId && Date.now() - hit.cachedAt < YT_RESOLVE_TTL_MS) {
    return {
      videoId: hit.videoId,
      title: hit.title,
      channelAvatar: hit.channelAvatar,
    };
  }

  const station = BD_YOUTUBE_LIVE_CHANNELS.find((c) => c.id === channelId);
  if (liveSearchFn && station) {
    try {
      const query = station.youtubeLiveQuery || `${station.name} live`;
      const found = await liveSearchFn(query, station.youtubeChannelId);
      if (found?.videoId) {
        cacheMap[channelId] = { ...found, cachedAt: Date.now() };
        writeLocalJson(LIVE_RESOLVED_YT_CACHE_KEY, cacheMap);
        return found;
      }
    } catch {
      // ignore
    }
  }

  if (station?.fallbackLiveVideoId) {
    return {
      videoId: station.fallbackLiveVideoId,
      title: `${station.name} — Live Broadcast`,
      channelAvatar: station.logo,
    };
  }

  throw new Error('Live stream broadcast unavailable');
}
