import {
  EXTERNAL_GAMES_CATALOG,
  type ExternalGameCategory,
  type ExternalGameEntry,
} from '../components/games/externalGamesCatalog.ts';

interface CachedCatalogState {
  items: ExternalGameEntry[];
  expiresAt: number;
}

const GAMEPIX_CACHE_TTL_MS = 45 * 60 * 1000;
let cachedCatalog: CachedCatalogState | null = null;
let inFlightFetch: Promise<ExternalGameEntry[]> | null = null;

const NON_ASCII_QUERY_RX = /[^\x00-\x7F]/;
const translatedQueryCache = new Map<string, string>();

const STATIC_GAME_KEYWORD_MAP: Array<[RegExp, string]> = [
  [/মাইনক্রাফট|ব্লক|ক্রাফট/i, 'minecraft block craft'],
  [/লুডু|লুডো/i, 'ludo'],
  [/১৬\s*গুটি|ষোল\s*গুটি/i, '16 guti checkers'],
  [/ক্যারম/i, 'carrom'],
  [/দাবা/i, 'chess'],
  [/ফুটবল|সকার/i, 'soccer football'],
  [/ক্রিকেট/i, 'cricket'],
  [/গাড়ি|রেসিং|বাইক/i, 'racing car drift'],
  [/শুটিং|বন্দুক|স্নাইপার|যুদ্ধ/i, 'shooter sniper gun'],
  [/ব্যাটেল\s*রয়েল|ফ্রি\s*ফায়ার|পাবজি/i, 'battle royale survival'],
  [/রোবলক্স|রবলক্স/i, 'roblox obby'],
  [/ট্যাংক/i, 'tank battle'],
  [/বাস্কেটবল/i, 'basketball'],
  [/বক্সিং|ফাইটিং/i, 'boxing fighting'],
  [/সাপ|স্নেক/i, 'snake'],
];

async function expandMultilingualGameQuery(rawQuery: string): Promise<string[]> {
  const clean = String(rawQuery || '').trim();
  if (!clean) return [];
  const terms = new Set<string>([clean.toLowerCase()]);

  for (const [rx, en] of STATIC_GAME_KEYWORD_MAP) {
    if (rx.test(clean)) {
      terms.add(en);
    }
  }

  if (NON_ASCII_QUERY_RX.test(clean)) {
    const cached = translatedQueryCache.get(clean);
    if (cached) {
      terms.add(cached);
    } else {
      try {
        const res = await fetch(
          `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(
            clean
          )}`,
          { signal: AbortSignal.timeout(2500) }
        );
        if (res.ok) {
          const json: any = await res.json().catch(() => null);
          const translated = Array.isArray(json?.[0])
            ? json[0].map((part: any) => String(part?.[0] || '')).join('').trim().toLowerCase()
            : '';
          if (translated && translated.length > 1) {
            translatedQueryCache.set(clean, translated);
            terms.add(translated);
          }
        }
      } catch {
        // Use original + static map cleanly
      }
    }
  }

  return Array.from(terms).filter(Boolean);
}

function mapGamePixCategory(catRaw: string, haystack: string): ExternalGameCategory {
  if (/royale|battleground/.test(haystack)) return 'battle_royale';
  if (/multiplayer/.test(catRaw)) return 'multiplayer';
  if (/board|card|chess|ludo|carrom|domino/.test(haystack)) return 'ludo_board';
  if (/racing|car|drift|moto|bike|truck/.test(haystack)) return 'racing';
  if (/sport|soccer|football|cricket|basketball|tennis|boxing/.test(haystack)) return 'sports';
  if (/shooter|fps|sniper|gun|tank|combat|war/.test(haystack)) return 'shooter_battle';
  return 'action_3d';
}

function normalizeGamePixItem(item: any): ExternalGameEntry | null {
  const playUrl = String(item?.url || '').trim();
  const thumb = String(item?.banner_image || item?.image || '').trim();
  const title = String(item?.title || '').trim();
  if (!playUrl || !thumb || !title) return null;
  if (!/^https:\/\//i.test(playUrl) || !/^https:\/\//i.test(thumb)) return null;

  const desc = String(item?.description || '').replace(/\s+/g, ' ').trim();
  const catRaw = String(item?.category || '').toLowerCase();
  const hay = `${title} ${catRaw} ${desc}`.toLowerCase();
  const qScore = Math.max(0.55, Math.min(0.99, Number(item?.quality_score || 0.78)));
  const ratingPct = Math.min(98, Math.max(76, Math.round(qScore * 99)));
  const rankScore = Math.round(qScore * 96);
  const players = Math.max(1200, Math.round(qScore * 6800));

  return {
    id: `ext_global_${String(item?.id || title.replace(/\W+/g, '_'))}`,
    title,
    creator: 'GamePix Global',
    category: mapGamePixCategory(catRaw, hay),
    genreLabel: `${catRaw ? catRaw.charAt(0).toUpperCase() + catRaw.slice(1) : 'Global'} · Online`,
    description: desc || `Play ${title} directly inside MOTHERLAND Games.`,
    playUrl,
    thumbnail: thumb,
    isMultiplayer: /multiplayer|2 player|online|battle|pvp/i.test(hay),
    ratingPct,
    activePlayersLabel: `${(players / 1000).toFixed(1)}K`,
    activePlayersSort: players,
    rankScore,
    tags: [catRaw, 'global', 'online'].filter(Boolean),
    orientation: item?.orientation === 'portrait' ? 'portrait' : 'landscape',
  };
}

async function loadCombinedQualityCatalog(): Promise<ExternalGameEntry[]> {
  if (cachedCatalog && cachedCatalog.expiresAt > Date.now()) {
    return cachedCatalog.items;
  }
  if (inFlightFetch) {
    return inFlightFetch;
  }

  inFlightFetch = (async () => {
    const pages = [1, 2, 3, 4, 5];
    const settled = await Promise.allSettled(
      pages.map(async (page) => {
        const res = await fetch(
          `https://feeds.gamepix.com/v2/json?sid=1&pagination=96&page=${page}&order=quality`,
          { signal: AbortSignal.timeout(5500) }
        );
        if (!res.ok) return [];
        const json: any = await res.json().catch(() => null);
        return Array.isArray(json?.items) ? json.items : [];
      })
    );

    const byUrl = new Map<string, ExternalGameEntry>();
    for (const g of EXTERNAL_GAMES_CATALOG) {
      byUrl.set(g.playUrl, g);
    }

    for (const s of settled) {
      if (s.status !== 'fulfilled') continue;
      for (const raw of s.value) {
        const normalized = normalizeGamePixItem(raw);
        if (!normalized) continue;
        if (!byUrl.has(normalized.playUrl)) {
          byUrl.set(normalized.playUrl, normalized);
        }
      }
    }

    const items = Array.from(byUrl.values()).sort(
      (a, b) =>
        b.rankScore - a.rankScore ||
        b.ratingPct - a.ratingPct ||
        b.activePlayersSort - a.activePlayersSort
    );

    cachedCatalog = {
      items,
      expiresAt: Date.now() + GAMEPIX_CACHE_TTL_MS,
    };
    return items;
  })().finally(() => {
    inFlightFetch = null;
  });

  return inFlightFetch;
}

export async function searchGlobalGamesCatalog(
  rawQuery = '',
  category = 'all',
  limit = 80
): Promise<ExternalGameEntry[]> {
  const pool = await loadCombinedQualityCatalog();
  const terms = await expandMultilingualGameQuery(rawQuery);
  const cleanCat = String(category || 'all').trim();

  const catFiltered = pool.filter((g) => {
    if (!cleanCat || cleanCat === 'all' || cleanCat === 'originals' || cleanCat === 'favorites') {
      return true;
    }
    return g.category === cleanCat;
  });

  if (terms.length === 0) {
    return catFiltered.slice(0, limit);
  }

  const scored: Array<{ game: ExternalGameEntry; score: number }> = [];
  for (const g of catFiltered) {
    const titleLower = g.title.toLowerCase();
    const hay = `${titleLower} ${g.genreLabel} ${g.description} ${g.tags.join(' ')} ${g.creator}`.toLowerCase();
    let bestRelevance = 0;

    for (const term of terms) {
      if (titleLower === term) {
        bestRelevance = Math.max(bestRelevance, 1000);
      } else if (titleLower.includes(term)) {
        bestRelevance = Math.max(bestRelevance, 650);
      } else if (hay.includes(term)) {
        bestRelevance = Math.max(bestRelevance, 420);
      } else {
        const toks = term.split(/\s+/).filter(Boolean);
        if (toks.length > 1 && toks.every((t) => hay.includes(t))) {
          bestRelevance = Math.max(bestRelevance, 340);
        }
      }
    }

    if (bestRelevance > 0) {
      const qualityBonus = g.rankScore * 2 + g.ratingPct;
      scored.push({ game: g, score: bestRelevance + qualityBonus });
    }
  }

  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.game.rankScore - a.game.rankScore ||
        b.game.ratingPct - a.game.ratingPct ||
        b.game.activePlayersSort - a.game.activePlayersSort
    )
    .slice(0, limit)
    .map((entry) => entry.game);
}
