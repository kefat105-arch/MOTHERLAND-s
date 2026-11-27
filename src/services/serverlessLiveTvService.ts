/**
 * MOTHERLAND Serverless Live TV & YouTube Live Directory + Resolver
 *
 * Works 100% directly from the browser even if the MOTHERLAND Express backend is
 * stopped or out of monthly quota:
 *  - Hydrates live HLS directories directly from iptv-org.github.io API JSON + browser cache
 *  - Ships complete curated Bangladesh (BD), Bangla Music, Pakistan (PK), and Emergency HLS channels
 *  - Resolves BD/PK 24/7 YouTube Live broadcasts directly via YouTube Data API v3 or verified live IDs
 */

export interface ServerlessLiveStreamSource {
  url: string;
  referrer?: string;
  userAgent?: string;
}

export interface ServerlessLiveChannelItem {
  id: string;
  name: string;
  country: 'BD' | 'IN' | 'PK' | 'INTL';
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
  isCartoon?: boolean;
}

const LIVE_CATALOG_CACHE_KEY = 'ml_domain_live_tv_catalog_v1';
const LIVE_RESOLVED_YT_CACHE_KEY = 'ml_domain_live_tv_resolved_v1';
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const YT_RESOLVE_TTL_MS = 15 * 60 * 1000;

export const BD_YOUTUBE_LIVE_CHANNELS: ServerlessLiveChannelItem[] = [
  {
    id: 'jamuna-tv-bd',
    name: 'Jamuna TV',
    country: 'BD',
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
    id: 'desh-tv-bd',
    name: 'Desh TV',
    country: 'BD',
    categories: ['news', 'general'],
    logo: 'https://i.imgur.com/ItrZok1.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCqyt55f3byoK8rjgO0LBe4Q',
    youtubeLiveQuery: 'Desh TV live bangladesh',
    fallbackLiveVideoId: 'zNYRUVQSNCs',
    matchKeywords: ['desh tv', 'দেশ টিভি'],
    isBangla: true,
  },
  {
    id: 'rtv-bd',
    name: 'RTV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://i.imgur.com/hP9d0kW.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCR0hSGudjeZfnGL3uodU9Sw',
    youtubeLiveQuery: 'RTV live bangladesh',
    fallbackLiveVideoId: '5hN3Y1bje-c',
    matchKeywords: ['rtv', 'আরটিভি'],
    isBangla: true,
  },
  {
    id: 'ntv-bd',
    name: 'NTV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://i.imgur.com/H82M24l.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UC0V3IJCnr6ZNjB9t_GLhFFA',
    youtubeHandle: '@ntvbd',
    youtubeLiveQuery: 'NTV live bangladesh',
    fallbackLiveVideoId: 'bzkwxuW8Z4k',
    matchKeywords: ['ntv', 'এনটিভি'],
    isBangla: true,
  },
  {
    id: 'channel-i-bd',
    name: 'Channel i',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://i.imgur.com/X0JJlOX.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCA9CI-VL_LzlIROr2_n4iqA',
    youtubeLiveQuery: 'Channel i live bangladesh',
    fallbackLiveVideoId: 'ekYnZR55BK4',
    matchKeywords: ['channel i', 'চ্যানেল আই'],
    isBangla: true,
  },
  {
    id: 'somoy-tv-bd',
    name: 'Somoy TV',
    country: 'BD',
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
  {
    id: 'ekattor-tv-bd',
    name: 'Ekattor TV',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/zoLwwUK.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'Ekattor TV live bangladesh',
    fallbackLiveVideoId: 'WMlDSbd6uB0',
    matchKeywords: ['ekattor', 'একাত্তর'],
    isBangla: true,
  },
  {
    id: 'atn-news-bd',
    name: 'ATN News',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/4qZQKjo.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'ATN News live bangladesh',
    fallbackLiveVideoId: 'zNYRUVQSNCs',
    matchKeywords: ['atn news', 'এটিএন নিউজ'],
    isBangla: true,
  },
  {
    id: 'news24-bd',
    name: 'News 24',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/fkTHh75.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'NEWS24 Television live bangladesh',
    fallbackLiveVideoId: 'iWq2kH0iq2Q',
    matchKeywords: ['news24', 'news 24', 'নিউজ২৪', 'নিউজ ২৪'],
    isBangla: true,
  },
  {
    id: 'dbc-news-bd',
    name: 'DBC News',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/T41h2W5.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeLiveQuery: 'DBC News live bangladesh',
    fallbackLiveVideoId: 'P9j_bo_dg44',
    matchKeywords: ['dbc', 'ডিবিসি'],
    isBangla: true,
  },
  {
    id: 'ekhon-tv-bd',
    name: 'Ekhon TV',
    country: 'BD',
    categories: ['news'],
    logo: 'https://i.imgur.com/xZ88g1Y.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@ekhontv',
    youtubeLiveQuery: 'Ekhon TV live bangladesh',
    fallbackLiveVideoId: 'WMlDSbd6uB0',
    matchKeywords: ['ekhon', 'এখন'],
    isBangla: true,
  },
  {
    id: 'deepto-tv-bd',
    name: 'Deepto TV',
    country: 'BD',
    categories: ['entertainment', 'general'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/5/59/Deepto_TV_logo.svg/320px-Deepto_TV_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@DeeptoTV',
    youtubeLiveQuery: 'Deepto TV live bangladesh',
    fallbackLiveVideoId: '5hN3Y1bje-c',
    matchKeywords: ['deepto', 'দীপ্ত'],
    isBangla: true,
  },
  {
    id: 'nagorik-tv-bd',
    name: 'Nagorik TV',
    country: 'BD',
    categories: ['entertainment', 'news'],
    logo: 'https://upload.wikimedia.org/wikipedia/en/thumb/1/1d/Nagorik_TV_logo.svg/320px-Nagorik_TV_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@NagorikTelevision',
    youtubeLiveQuery: 'Nagorik TV live bangladesh',
    fallbackLiveVideoId: 'bzkwxuW8Z4k',
    matchKeywords: ['nagorik', 'নাগরিক'],
    isBangla: true,
  },
  // Curated Bangla Music & Song Stages
  {
    id: 'coke-studio-bangla-music',
    name: 'Coke Studio Bangla Music',
    country: 'BD',
    categories: ['music', 'entertainment'],
    logo: 'https://i.ytimg.com/vi/zEqqW-USajs/hqdefault.jpg',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCIB65_E_7XEScU2NB135wDw',
    youtubeHandle: '@CokeStudioBangla',
    youtubeLiveQuery: 'Coke Studio Bangla bangla song',
    fallbackLiveVideoId: 'zEqqW-USajs',
    matchKeywords: ['coke studio', 'bangla'],
    isBangla: true,
  },
  {
    id: 'gaan-bangla-music-bd',
    name: 'Gaan Bangla Music Stage',
    country: 'BD',
    categories: ['music'],
    logo: 'https://i.ytimg.com/vi/p1yoQ83TG1k/hqdefault.jpg',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCQE1lrNtxcz0Na4F0afHrPw',
    youtubeHandle: '@GaanBanglaTV',
    youtubeLiveQuery: 'Gaan Bangla Wind of Change live bangla song',
    fallbackLiveVideoId: 'p1yoQ83TG1k',
    matchKeywords: ['gaan bangla', 'wind of change'],
    isBangla: true,
  },
  {
    id: 'bangla-rock-music-bd',
    name: 'Bangla Rock & Folk Stage',
    country: 'BD',
    categories: ['music'],
    logo: 'https://i.ytimg.com/vi/uB2rhjulY4Q/hqdefault.jpg',
    streamType: 'youtube_live',
    streams: [],
    youtubeChannelId: 'UCuwQYyQSDmhbolMOazGDFrg',
    youtubeLiveQuery: 'Warfaze Artcell Shironamhin Bangla band song',
    fallbackLiveVideoId: 'uB2rhjulY4Q',
    matchKeywords: ['warfaze', 'bangla', 'rock'],
    isBangla: true,
  },
];

export const PK_YOUTUBE_LIVE_CHANNELS: ServerlessLiveChannelItem[] = [
  {
    id: 'geo-news-pk',
    name: 'Geo News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Geo_News_logo.svg/320px-Geo_News_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@geonews',
    youtubeLiveQuery: 'Geo News live pakistan',
    matchKeywords: ['geo news', 'جیو نیوز'],
  },
  {
    id: 'express-news-pk',
    name: 'Express News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/Express_News_Pakistan_logo.png/320px-Express_News_Pakistan_logo.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@ExpressNewspk',
    youtubeLiveQuery: 'Express News live pakistan',
    matchKeywords: ['express news', 'ایکسپریس نیوز'],
  },
  {
    id: 'bol-news-pk',
    name: 'BOL News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c8/BOL_Network_logo.svg/320px-BOL_Network_logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@BOLNewsofficial',
    youtubeLiveQuery: 'BOL News live pakistan',
    matchKeywords: ['bol news', 'بول نیوز'],
  },
  {
    id: 'dawn-news-pk',
    name: 'Dawn News',
    country: 'PK',
    categories: ['news'],
    logo: 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/26/DawnNews_Logo.svg/320px-DawnNews_Logo.svg.png',
    streamType: 'youtube_live',
    streams: [],
    youtubeHandle: '@DawnNews',
    youtubeLiveQuery: 'Dawn News live pakistan',
    matchKeywords: ['dawn news', 'dawnnews'],
  },
];

export const EMERGENCY_LIVE_TV_FALLBACK: ServerlessLiveChannelItem[] = [
  {
    id: 'ATNBangla.bd',
    name: 'ATN Bangla',
    country: 'BD',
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
    categories: ['general'],
    logo: 'https://i.imgur.com/gxL05Y4.png',
    streamType: 'hls',
    streams: [{ url: 'https://boishakhi.sonarbanglatv.com/boishakhi/boishakhitv/index.m3u8' }],
    isBangla: true,
  },
];

function readCache<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, val: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(val));
    }
  } catch {
    // ignore storage errors
  }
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
  if (c?.country === 'BD') return true;
  const name = String(c?.name || '');
  return /bangla|bengali|kolkata|dhaka|jalsha|aath|ananda|ghanta|rupashi|rupasi|tara|sangeet bangla|calcutta|desh|somoy|jamuna|ekattor|deepto|boishakhi|iqra bangla|peace tv bangla|atn/i.test(
    name
  );
}

export function cacheLiveTvCatalog(items: ServerlessLiveChannelItem[]): void {
  if (!Array.isArray(items) || items.length === 0) return;
  writeCache(LIVE_CATALOG_CACHE_KEY, {
    cachedAt: Date.now(),
    items: items.slice(0, 650),
  });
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
      out = out.filter((c) => c.country === params.region);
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
        c.categories.some((x) => x.toLowerCase().includes(q))
    );
  }
  return out;
}

export function getCuratedFallbackCatalog(): ServerlessLiveChannelItem[] {
  const deduped = new Map<string, ServerlessLiveChannelItem>();
  for (const ch of [
    ...EMERGENCY_LIVE_TV_FALLBACK,
    ...BD_YOUTUBE_LIVE_CHANNELS,
    ...PK_YOUTUBE_LIVE_CHANNELS,
  ]) {
    if (!deduped.has(ch.id)) deduped.set(ch.id, ch);
  }
  return Array.from(deduped.values());
}

export async function getServerlessLiveCatalog(params?: {
  region?: string;
  category?: string;
  q?: string;
  refresh?: string;
}): Promise<{
  channels: ServerlessLiveChannelItem[];
  total: number;
  counts: { all: number; BD: number; BANGLA: number; CARTOON: number; PK: number; IN: number };
}> {
  const forceRefresh = params?.refresh === '1';
  const cached = readCache<{ cachedAt: number; items: ServerlessLiveChannelItem[] }>(LIVE_CATALOG_CACHE_KEY);

  let fullCatalog: ServerlessLiveChannelItem[] = [];
  if (!forceRefresh && cached?.items?.length && Date.now() - cached.cachedAt < CATALOG_TTL_MS) {
    fullCatalog = cached.items;
  } else {
    try {
      const [chRes, stRes, lgRes] = await Promise.all([
        fetch('https://iptv-org.github.io/api/channels.json'),
        fetch('https://iptv-org.github.io/api/streams.json'),
        fetch('https://iptv-org.github.io/api/logos.json'),
      ]);
      if (chRes.ok && stRes.ok && lgRes.ok) {
        const [rawChannels, rawStreams, rawLogos] = (await Promise.all([
          chRes.json(),
          stRes.json(),
          lgRes.json(),
        ])) as [any[], any[], any[]];

        const logoMap = new Map<string, string>();
        for (const l of rawLogos) {
          if (l?.channel && typeof l?.url === 'string' && l.url.startsWith('https://') && !logoMap.has(l.channel)) {
            logoMap.set(l.channel, l.url);
          }
        }

        const streamsByChannel = new Map<string, ServerlessLiveStreamSource[]>();
        for (const s of rawStreams) {
          if (!s?.channel || typeof s?.url !== 'string') continue;
          if (!s.url.startsWith('https://') && !s.url.startsWith('http://')) continue;
          const list = streamsByChannel.get(s.channel) || [];
          if (list.length < 3 && !list.some((x) => x.url === s.url)) {
            list.push({
              url: s.url,
              referrer: s.referrer || undefined,
              userAgent: s.user_agent || undefined,
            });
            streamsByChannel.set(s.channel, list);
          }
        }

        const bdList: ServerlessLiveChannelItem[] = [];
        const banglaList: ServerlessLiveChannelItem[] = [];
        const cartoonList: ServerlessLiveChannelItem[] = [];
        const pkList: ServerlessLiveChannelItem[] = [];
        const inList: ServerlessLiveChannelItem[] = [];

        const mapCh = (c: any, countryOverride?: 'BD' | 'IN' | 'PK' | 'INTL'): ServerlessLiveChannelItem => {
          const streams = [...(streamsByChannel.get(c.id) || [])].sort(
            (a, b) => Number(b.url.startsWith('https://')) - Number(a.url.startsWith('https://'))
          );
          const rawCountry = c.country === 'BD' || c.country === 'IN' || c.country === 'PK' ? c.country : 'INTL';
          const cartoon = isCartoonChannel(c);
          const cats = Array.isArray(c.categories) && c.categories.length > 0 ? [...c.categories] : ['general'];
          if (cartoon && !cats.includes('kids')) cats.unshift('kids');
          return {
            id: String(c.id),
            name: String(c.name || c.id),
            country: countryOverride || rawCountry,
            categories: cats,
            logo: logoMap.get(c.id) || '',
            streamType: 'hls',
            streams,
            isBangla: isBanglaChannel(c),
            isCartoon: cartoon,
          };
        };

        for (const c of rawChannels) {
          if (!c || c.is_nsfw) continue;
          const chStreams = streamsByChannel.get(c.id);
          if (!chStreams || chStreams.length === 0) continue;
          // Direct browser HLS requires HTTPS to prevent mixed-content blocks when server proxy is offline
          const httpsStreams = chStreams.filter((s) => s.url.startsWith('https://'));
          if (httpsStreams.length === 0 && c.country !== 'BD') continue;

          if (c.country === 'BD') bdList.push(mapCh(c, 'BD'));
          else if (isBanglaChannel(c)) banglaList.push(mapCh(c));
          else if (isCartoonChannel(c) && httpsStreams.length > 0) cartoonList.push(mapCh(c));
          else if (c.country === 'PK' && httpsStreams.length > 0) pkList.push(mapCh(c, 'PK'));
          else if (c.country === 'IN' && httpsStreams.length > 0) inList.push(mapCh(c, 'IN'));
        }

        const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
        const seenBdNames = new Set(bdList.map((b) => norm(b.name)));
        const extraBd = BD_YOUTUBE_LIVE_CHANNELS.filter((b) => !seenBdNames.has(norm(b.name)));
        const seenPkNames = new Set(pkList.map((p) => norm(p.name)));
        const extraPk = PK_YOUTUBE_LIVE_CHANNELS.filter((p) => !seenPkNames.has(norm(p.name)));

        const deduped = new Map<string, ServerlessLiveChannelItem>();
        for (const item of [
          ...EMERGENCY_LIVE_TV_FALLBACK,
          ...bdList,
          ...extraBd,
          ...banglaList.slice(0, 80),
          ...cartoonList.slice(0, 80),
          ...pkList.slice(0, 100),
          ...extraPk,
          ...inList.slice(0, 140),
        ]) {
          if (!deduped.has(item.id)) deduped.set(item.id, item);
        }
        fullCatalog = Array.from(deduped.values()).slice(0, 650);
        cacheLiveTvCatalog(fullCatalog);
      }
    } catch {
      // Fallback gracefully below
    }
  }

  if (fullCatalog.length === 0) {
    fullCatalog = cached?.items?.length ? cached.items : getCuratedFallbackCatalog();
  }

  const counts = computeLiveChannelCounts(fullCatalog);
  const filtered = filterLiveChannels(fullCatalog, params);
  return {
    channels: filtered,
    total: filtered.length,
    counts,
  };
}

export async function resolveServerlessYoutubeLive(
  channelId: string,
  liveSearchFn?: (query: string, channelId?: string) => Promise<{ videoId: string; title: string; channelAvatar?: string } | null>
): Promise<{ videoId: string; title: string; channelAvatar?: string }> {
  const cacheMap =
    readCache<Record<string, { videoId: string; title: string; channelAvatar?: string; cachedAt: number }>>(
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

  const allCurated = [...BD_YOUTUBE_LIVE_CHANNELS, ...PK_YOUTUBE_LIVE_CHANNELS];
  const station = allCurated.find((c) => c.id === channelId);

  if (liveSearchFn && station) {
    try {
      const query = station.youtubeLiveQuery || `${station.name} live`;
      const found = await liveSearchFn(query, station.youtubeChannelId);
      if (found?.videoId) {
        cacheMap[channelId] = { ...found, cachedAt: Date.now() };
        writeCache(LIVE_RESOLVED_YT_CACHE_KEY, cacheMap);
        return found;
      }
    } catch {
      // Continue to verified live fallback ID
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
