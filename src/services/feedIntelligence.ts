/**
 * MOTHERLAND Hybrid Feed Intelligence Engine
 * Synthesizes discovery & personalization patterns from:
 * - TikTok (For You rapid micro-signal learning + skip/replay sensitivity + high exploration)
 * - Instagram (Reels/Explore strict impression deduplication + creator spacing + interest clustering)
 * - YouTube (45+ global category taxonomy + watch-time weighting + chart & search hybrid)
 * - Facebook (Social/regional relevance favoring Bangladesh, Kolkata/India, Nepal + top global creator nations)
 */

import {
  GLOBAL_VIDEO_CATEGORIES,
  CATEGORY_BY_ID,
  classifyVideoContent,
} from '../shared/videoCategories';
import type {
  RecommendationLearningStage,
  RecommendationSignalPayload,
  UserRecommendationProfile,
} from '../types';
import { getSessionSeed, normalizeSuppressId } from './watchSuppression';
import {
  computeCountryAndHubScore,
  distributeFeedByCountryRule,
  getCountryDiasporaQueries,
  getCountryFeedProfile,
  getCountryFeedQuotaProfile,
  getCountryPriorityOrder,
  getStoredUserCountry,
  normalizeCountryCode,
  type CountryQuotaCandidate,
} from './countryCatalog';

const FEED_INTEL_STORAGE_PREFIX = 'motherland_feed_intel_v1';

// Exact Country Hub Priority: Selected Country first -> India -> Bangladesh -> Pakistan -> Nepal
export const PRIORITY_SOUTH_ASIA_REGIONS = ['IN', 'BD', 'PK', 'NP'] as const;
export const TOP_GLOBAL_CREATOR_REGIONS = [
  'US',
  'GB',
  'AE',
  'ID',
  'SA',
  'MY',
  'SG',
  'CA',
  'AU',
  'BR',
] as const;

export const ALL_PRIORITY_REGIONS = [
  ...PRIORITY_SOUTH_ASIA_REGIONS,
  ...TOP_GLOBAL_CREATOR_REGIONS,
] as const;

// Regional & South Asian + Global balanced seed queries (Bangladesh, India/Kolkata, Pakistan, Nepal)
export const REGIONAL_BANGLA_HINDI_QUERIES: string[] = [
  'Bangladesh trending music coke studio bangla',
  'Bangla natok comedy drama latest Bangladesh',
  'Kolkata Bengali vlog travel food music',
  'Pakistan trending song Coke Studio Pasoori',
  'Bangladesh cricket highlights Tigers',
  'Old Dhaka street food Sylhet Sajek Bandarban 4K',
  'Pakistani street food Karachi Lahore 4K',
  'Hindi trending song Bollywood acoustic India',
  'India street food travel documentary 4K',
  'Pakistan Northern Areas Hunza Skardu travel 4K',
  'Pakistan cricket highlights thriller match',
  'Nepal Himalayas Kathmandu travel vlog 4K',
  'Bangla motivational podcast tech review',
  'Kolkata comedy standup Bengali cinema',
  'Bangladesh village life agriculture river fishing',
  'India science space ISRO technology documentary',
  'Bangla folk Baul Warfaze Artcell James song',
  'Hindi comedy sketch family entertainment India',
  'Bangladesh Padma bridge Dhaka metro rail 4K',
];

export const REGIONAL_SHORTS_QUERIES: string[] = [
  'Bangla song status Bangladesh #shorts',
  'Bangla funny comedy natok clip #shorts',
  'Kolkata Bengali street food vlog #shorts',
  'Pakistan cricket viral moments #shorts',
  'Bangladesh cricket amazing moments #shorts',
  'Hindi trending song Bollywood India #shorts',
  'Pakistani street food Karachi Lahore #shorts',
  'Nepal Himalayas mountains scenic #shorts',
  'Dhaka village nature river #shorts',
  'Indian street food cooking amazing #shorts',
];

let activeIntelUserId: string | null = null;
const FOLLOWED_CREATORS_FEED_PREFIX = 'motherland_followed_creators_feed_v1';

interface FollowedCreatorLookupEntry {
  creatorId: string;
  channelId: string;
  displayName: string;
  username: string;
}

let inMemoryFollowedCreators: FollowedCreatorLookupEntry[] = [];

function getFollowedFeedKey(): string {
  return activeIntelUserId
    ? `${FOLLOWED_CREATORS_FEED_PREFIX}_${activeIntelUserId}`
    : `${FOLLOWED_CREATORS_FEED_PREFIX}_guest`;
}

export function setFollowedCreatorsForFeed(
  creators: Array<{
    creatorId?: string;
    channelId?: string;
    displayName?: string;
    username?: string;
  }>
): void {
  const normalized = (Array.isArray(creators) ? creators : [])
    .map((c) => ({
      creatorId: String(c.creatorId || '').trim().toLowerCase(),
      channelId: String(c.channelId || '').trim().toLowerCase(),
      displayName: String(c.displayName || '').trim().toLowerCase(),
      username: String(c.username || '').trim().toLowerCase().replace(/^@+/, ''),
    }))
    .filter((c) => c.creatorId || c.channelId || c.displayName || c.username);
  inMemoryFollowedCreators = normalized;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(getFollowedFeedKey(), JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
  }
}

function getFollowedCreatorsLookup(): FollowedCreatorLookupEntry[] {
  if (inMemoryFollowedCreators.length > 0) return inMemoryFollowedCreators;
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getFollowedFeedKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      inMemoryFollowedCreators = parsed;
      return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export function isFollowedCreatorForFeed(
  creatorId?: string | null,
  creatorName?: string | null,
  username?: string | null
): boolean {
  const list = getFollowedCreatorsLookup();
  if (list.length === 0) return false;
  const cid = String(creatorId || '').trim().toLowerCase();
  const cname = String(creatorName || '').trim().toLowerCase();
  const uname = String(username || '').trim().toLowerCase().replace(/^@+/, '');
  return list.some(
    (f) =>
      (cid && (f.creatorId === cid || f.channelId === cid)) ||
      (cname && f.displayName === cname) ||
      (uname && f.username === uname)
  );
}

export function setFeedIntelUserId(userId?: string | null): void {
  activeIntelUserId = userId ? String(userId).trim() : null;
  inMemoryFollowedCreators = [];
}

function getIntelStorageKey(): string {
  return activeIntelUserId
    ? `${FEED_INTEL_STORAGE_PREFIX}_${activeIntelUserId}`
    : `${FEED_INTEL_STORAGE_PREFIX}_guest`;
}

function computeLearningStage(totalSignals: number): RecommendationLearningStage {
  if (totalSignals < 5) return 'initial_discovery';
  if (totalSignals < 20) return 'early_learning';
  if (totalSignals < 60) return 'personalization';
  return 'continuous_adaptation';
}

function createEmptyLocalProfile(userId: string): UserRecommendationProfile {
  return {
    userId,
    categoryScores: {},
    subcategoryScores: {},
    creatorScores: {},
    keywordScores: {},
    languageScores: {},
    searchInterests: [],
    hiddenCreators: [],
    reducedCategories: [],
    notInterestedIds: [],
    skippedIds: [],
    replayedIds: [],
    totalSignals: 0,
    learningStage: 'initial_discovery',
    updatedAt: new Date().toISOString(),
  };
}

export function getLocalFeedIntelProfile(): UserRecommendationProfile {
  const uid = activeIntelUserId || 'guest';
  if (typeof window === 'undefined') return createEmptyLocalProfile(uid);
  try {
    const raw = localStorage.getItem(getIntelStorageKey());
    if (!raw) return createEmptyLocalProfile(uid);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return createEmptyLocalProfile(uid);
    return {
      ...createEmptyLocalProfile(uid),
      ...parsed,
      userId: uid,
    };
  } catch {
    return createEmptyLocalProfile(uid);
  }
}

function saveLocalFeedIntelProfile(profile: UserRecommendationProfile): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getIntelStorageKey(), JSON.stringify(profile));
  } catch {
    // Ignore quota errors
  }
}

function clampScore(val: number, min = -60, max = 120): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(min, Math.min(max, Math.round(val * 100) / 100));
}

function addWeight(map: Record<string, number>, key: string | undefined, delta: number, maxEntries = 80) {
  const clean = String(key || '').trim();
  if (!clean || !delta) return;
  map[clean] = clampScore((map[clean] || 0) + delta);
  const keys = Object.keys(map);
  if (keys.length > maxEntries) {
    keys
      .sort((a, b) => Math.abs(map[a]) - Math.abs(map[b]))
      .slice(0, keys.length - maxEntries)
      .forEach((k) => delete map[k]);
  }
}

function extractTokens(text: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'this', 'that', 'your', 'into', 'video', 'youtube',
    'official', 'shorts', 'short', 'live', 'part', 'full', 'episode', 'new', 'best', 'top', '2025', '2026',
  ]);
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w))
    .slice(0, 8);
}

function applyDecay(map: Record<string, number>, factor = 0.95) {
  for (const k of Object.keys(map)) {
    map[k] = Math.round(map[k] * factor * 100) / 100;
    if (Math.abs(map[k]) < 0.05) delete map[k];
  }
}

export function recordFeedSignal(payload: RecommendationSignalPayload): UserRecommendationProfile {
  const profile = getLocalFeedIntelProfile();
  const next: UserRecommendationProfile = {
    ...profile,
    categoryScores: { ...(profile.categoryScores || {}) },
    subcategoryScores: { ...(profile.subcategoryScores || {}) },
    creatorScores: { ...(profile.creatorScores || {}) },
    keywordScores: { ...(profile.keywordScores || {}) },
    languageScores: { ...(profile.languageScores || {}) },
    searchInterests: [...(profile.searchInterests || [])],
    hiddenCreators: [...(profile.hiddenCreators || [])],
    reducedCategories: [...(profile.reducedCategories || [])],
    notInterestedIds: [...(profile.notInterestedIds || [])],
    skippedIds: [...(profile.skippedIds || [])],
    replayedIds: [...(profile.replayedIds || [])],
    totalSignals: Number(profile.totalSignals || 0) + 1,
    updatedAt: new Date().toISOString(),
  };

  if (next.totalSignals % 15 === 0) {
    applyDecay(next.categoryScores, 0.95);
    applyDecay(next.subcategoryScores, 0.95);
    applyDecay(next.keywordScores, 0.94);
    applyDecay(next.languageScores, 0.96);
  }

  const classified = classifyVideoContent({
    title: payload.title || payload.searchQuery || '',
    tags: payload.tags || [],
    channelTitle: payload.creatorName || '',
    explicitCategoryId: payload.categoryId,
  });

  const catId = payload.categoryId && CATEGORY_BY_ID[payload.categoryId] ? payload.categoryId : classified.categoryId;
  const sub = payload.subcategory || classified.subcategory;
  const lang = payload.language || classified.language;
  const itemId = normalizeSuppressId(payload.videoId || payload.postId || '');
  const creatorId = String(payload.creatorId || '').trim();

  let catDelta = 0;
  let creatorDelta = 0;
  let kwDelta = 0;
  let langDelta = 0;

  switch (payload.signalType) {
    case 'watch_progress': {
      const watchSec = Math.max(0, Number(payload.watchSeconds || 0));
      const durSec = Math.max(0, Number(payload.durationSeconds || 0));
      const ratio = durSec > 0 ? Math.min(1, watchSec / durSec) : 0;
      if (watchSec >= 6 || ratio >= 0.22) {
        const boost = 2 + Math.min(5, watchSec / 30) + ratio * 4;
        catDelta = boost;
        creatorDelta = boost * 0.8;
        kwDelta = 1.5;
        langDelta = 1.5;
      }
      break;
    }
    case 'complete':
      catDelta = 7;
      creatorDelta = 6;
      kwDelta = 3;
      langDelta = 2.5;
      break;
    case 'replay':
      catDelta = 9;
      creatorDelta = 8;
      kwDelta = 4;
      langDelta = 2.5;
      if (itemId && !next.replayedIds.includes(itemId)) {
        next.replayedIds = [itemId, ...next.replayedIds].slice(0, 100);
      }
      break;
    case 'like':
      catDelta = 5.5;
      creatorDelta = 5;
      kwDelta = 2.5;
      langDelta = 2;
      break;
    case 'comment':
      catDelta = 6.5;
      creatorDelta = 6;
      kwDelta = 3;
      langDelta = 2;
      break;
    case 'share':
      catDelta = 7.5;
      creatorDelta = 6.5;
      kwDelta = 3.5;
      langDelta = 2;
      break;
    case 'save':
      catDelta = 7;
      creatorDelta = 5.5;
      kwDelta = 3;
      langDelta = 2;
      break;
    case 'follow':
      catDelta = 6;
      creatorDelta = 10;
      kwDelta = 2;
      langDelta = 1.5;
      break;
    case 'search': {
      const q = String(payload.searchQuery || '').trim();
      if (q) {
        next.searchInterests = [q, ...next.searchInterests.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 25);
        catDelta = 4.5;
        kwDelta = 3.5;
        langDelta = 1.8;
      }
      break;
    }
    case 'skip':
      catDelta = -2.4;
      creatorDelta = -1.6;
      kwDelta = -1.2;
      langDelta = -0.5;
      if (itemId && !next.skippedIds.includes(itemId)) {
        next.skippedIds = [itemId, ...next.skippedIds].slice(0, 250);
      }
      break;
    case 'not_interested':
      catDelta = -8;
      creatorDelta = -6;
      kwDelta = -3.5;
      if (itemId && !next.notInterestedIds.includes(itemId)) {
        next.notInterestedIds = [itemId, ...next.notInterestedIds].slice(0, 350);
      }
      break;
    case 'reduce_category':
      catDelta = -18;
      if (catId && !next.reducedCategories.includes(catId)) {
        next.reducedCategories = [catId, ...next.reducedCategories].slice(0, 25);
      }
      break;
    case 'hide_creator':
      creatorDelta = -40;
      if (creatorId && !next.hiddenCreators.includes(creatorId)) {
        next.hiddenCreators = [creatorId, ...next.hiddenCreators].slice(0, 200);
      }
      break;
  }

  if (catDelta !== 0 && catId) {
    addWeight(next.categoryScores, catId, catDelta, 50);
    if (sub) addWeight(next.subcategoryScores, `${catId}::${sub}`, catDelta * 0.85, 80);
  }
  if (creatorDelta !== 0 && creatorId) {
    addWeight(next.creatorScores, creatorId, creatorDelta, 120);
  }
  if (kwDelta !== 0) {
    const tokens = [
      ...extractTokens(payload.title || ''),
      ...extractTokens(payload.searchQuery || ''),
      ...(payload.tags || []).map((t) => t.toLowerCase().trim()).filter((t) => t.length >= 2),
    ];
    for (const tk of Array.from(new Set(tokens)).slice(0, 8)) {
      addWeight(next.keywordScores, tk, kwDelta, 100);
    }
  }
  if (langDelta !== 0 && lang) {
    addWeight(next.languageScores, lang, langDelta, 10);
  }

  next.learningStage = computeLearningStage(next.totalSignals);
  saveLocalFeedIntelProfile(next);
  return next;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffleList<T>(arr: T[], seedStr: string): T[] {
  const copy = [...arr];
  let state = hashSeed(seedStr || 'motherland') || 1337;
  for (let i = copy.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Computes effective region order blending Bangladesh, Kolkata/India, Nepal + Top Global nations.
 * If the viewer builds strong English/international preference, English regions elevate organically
 * while keeping South Asia strong.
 */
export function getPreferredRegionOrder(
  seedStr: string,
  category = 'all',
  preferredCountry?: string
): string[] {
  const profile = getLocalFeedIntelProfile();
  const bnScore = profile.languageScores?.bn || 0;
  const hiScore = profile.languageScores?.hi || 0;
  const enScore = profile.languageScores?.en || 0;
  const activeCountry = normalizeCountryCode(preferredCountry || getStoredUserCountry());
  const quota = getCountryFeedQuotaProfile(activeCountry);

  if (category === 'bangla') {
    return Array.from(new Set([activeCountry, 'BD', 'IN', 'NP', 'PK', 'GB', 'US', 'AE', 'SG', 'MY']));
  }

  const coreWaterfall = Array.from(new Set([...getCountryPriorityOrder(activeCountry), 'NP']));
  const topGlobal = seededShuffleList([...TOP_GLOBAL_CREATOR_REGIONS], `${seedStr}_gl`);

  // For English nations or strongly English-skewed viewers, keep activeCountry first and weave topGlobal ahead of secondary hubs
  const southAsiaAffinity = bnScore + hiScore + 14;
  if (quota.isEnglishNation || enScore > southAsiaAffinity * 2.5) {
    const mixed: string[] = [activeCountry];
    const maxLen = Math.max(coreWaterfall.length, topGlobal.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < topGlobal.length && !mixed.includes(topGlobal[i])) mixed.push(topGlobal[i]);
      if (i < coreWaterfall.length && !mixed.includes(coreWaterfall[i])) mixed.push(coreWaterfall[i]);
    }
    return mixed;
  }

  // Exact deterministic hub order: Selected Country -> India -> Bangladesh -> Pakistan -> Nepal -> Top Global
  const result: string[] = [...coreWaterfall];
  for (const gl of topGlobal) {
    if (!result.includes(gl)) result.push(gl);
  }
  return result;
}

let directDiscoveryRotation = 0;

export function bumpDirectDiscoveryRotation(): number {
  directDiscoveryRotation += 1;
  return directDiscoveryRotation;
}

/**
 * Generates personalized + globally complete discovery queries across all 45+ world categories,
 * prioritized toward viewer interests & country quotas with continuous new-category rotation.
 */
export function getPersonalizedDirectQueries(options: {
  category?: string;
  isShorts?: boolean;
  seed?: string;
  country?: string;
  refreshGen?: number;
}): string[] {
  const category = String(options.category || 'all').toLowerCase();
  const isShorts = Boolean(options.isShorts);
  const rotation = typeof options.refreshGen === 'number' ? options.refreshGen : directDiscoveryRotation;
  const seed = `${options.seed || getSessionSeed()}_r${rotation}`;
  const activeCountry = normalizeCountryCode(options.country || getStoredUserCountry());
  const countryProfile = getCountryFeedProfile(activeCountry);
  const quota = getCountryFeedQuotaProfile(activeCountry);
  const profile = getLocalFeedIntelProfile();
  const stage = profile.learningStage;
  const reducedSet = new Set(profile.reducedCategories || []);

  // Score all 44+ world categories for this user + refresh rotation
  const rankedCats = GLOBAL_VIDEO_CATEGORIES.map((cat) => {
    const rawPref = profile.categoryScores?.[cat.id] || 0;
    const jitter = ((hashSeed(`${seed}_${cat.id}`) % 1000) / 1000) * 18;
    const unseenSpark = rawPref === 0 && !reducedSet.has(cat.id) ? 5 : 0;
    const mult =
      stage === 'initial_discovery'
        ? 0.45
        : stage === 'early_learning'
        ? 0.9
        : 1.2;
    let p = jitter + unseenSpark + rawPref * mult;
    if (reducedSet.has(cat.id)) p -= 35;
    return { cat, p };
  }).sort((a, b) => b.p - a.p);

  const topPersonal = rankedCats.slice(0, 6);
  const worldExplore = seededShuffleList(rankedCats.slice(6), `${seed}_world_exp`);

  // Interleave top personalized categories + fresh global categories (TikTok + YouTube style)
  const mixedCats: typeof rankedCats = [];
  let pi = 0;
  let ei = 0;
  while (pi < topPersonal.length || ei < worldExplore.length) {
    if (pi < topPersonal.length) mixedCats.push(topPersonal[pi++]);
    if (ei < worldExplore.length) mixedCats.push(worldExplore[ei++]);
    if (ei < worldExplore.length) mixedCats.push(worldExplore[ei++]);
  }

  const queries: string[] = [];
  const seen = new Set<string>();
  const pushQ = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    const finalQ = isShorts && !clean.includes('#shorts') ? `${clean} #shorts` : clean;
    const low = finalQ.toLowerCase();
    if (!seen.has(low)) {
      seen.add(low);
      queries.push(finalQ);
    }
  };

  // 1. User's explicit recent searches + learned top keywords
  for (const sq of (profile.searchInterests || []).slice(0, 2)) {
    pushQ(sq);
  }
  const topLikedTopics = Object.entries(profile.keywordScores || {})
    .filter(([, s]) => s >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([kw]) => kw);
  for (const kw of topLikedTopics) {
    pushQ(kw);
  }

  // 2. Selected country discovery queries scaled by tier quota, followed by India -> Bangladesh -> Pakistan -> Nepal
  const waterfallCountries = getCountryPriorityOrder(activeCountry);
  const countryQueries = seededShuffleList(
    isShorts ? countryProfile.shortsQueries : countryProfile.queries,
    `${seed}_cty_${activeCountry}`
  );
  const primaryQueryCount = quota.ownShare >= 0.90 ? Math.max(6, countryQueries.length) : quota.ownShare >= 0.70 ? 4 : 3;
  for (const cq of countryQueries.slice(0, primaryQueryCount)) {
    pushQ(cq);
  }
  const diasporaQueries = getCountryDiasporaQueries(activeCountry, isShorts);
  if (diasporaQueries.length > 0) {
    pushQ(diasporaQueries[rotation % diasporaQueries.length]);
    if (diasporaQueries.length > 1) {
      pushQ(diasporaQueries[(rotation + 1) % diasporaQueries.length]);
    }
  }
  for (const hubCode of waterfallCountries.slice(1)) {
    const hubProf = getCountryFeedProfile(hubCode);
    const hubList = isShorts ? hubProf.shortsQueries : hubProf.queries;
    if (hubList[rotation % Math.max(1, hubList.length)]) {
      pushQ(hubList[rotation % hubList.length]);
    } else if (hubList[0]) {
      pushQ(hubList[0]);
    }
  }

  // 3. Specific category mode vs Mixed global+regional mode
  if (category !== 'all' && category !== 'trending' && category !== 'shorts') {
    const matchedCat = GLOBAL_VIDEO_CATEGORIES.find(
      (c) =>
        c.id === category ||
        c.id.startsWith(category) ||
        c.label.toLowerCase().includes(category)
    );
    if (matchedCat) {
      for (const dq of seededShuffleList(matchedCat.discoveryQueries, `${seed}_cat_${category}`)) {
        pushQ(quota.englishDeprioritized ? `${countryProfile.name} ${dq}` : dq);
      }
    }
  }

  // 4. Interleave country & regional waterfall queries with rotating fresh categories
  const regQueries = seededShuffleList(
    [...countryQueries, ...(isShorts ? REGIONAL_SHORTS_QUERIES : REGIONAL_BANGLA_HINDI_QUERIES)],
    `${seed}_regq_${activeCountry}`
  );
  let ri = 0;
  for (let i = 0; i < mixedCats.length; i++) {
    const cat = mixedCats[i].cat;
    if (cat.discoveryQueries.length > 0) {
      const idx = (hashSeed(`${seed}_${cat.id}_dq`) + rotation) % cat.discoveryQueries.length;
      const baseCatQ = cat.discoveryQueries[idx];
      pushQ(quota.englishDeprioritized && i < 12 ? `${countryProfile.name} ${baseCatQ}` : baseCatQ);
    }
    if (i % 2 === 0 && ri < regQueries.length) {
      pushQ(regQueries[ri++]);
    }
  }
  while (ri < regQueries.length) {
    pushQ(regQueries[ri++]);
  }

  return queries;
}

/**
 * Instagram + TikTok + YouTube + Facebook Hybrid Scoring & Diversity Distributor
 * Works cleanly on browser-fetched items without needing backend round-trip.
 */
export function scoreAndRankDirectFeed<
  T extends {
    id?: string;
    youtubeId?: string;
    title?: string;
    description?: string;
    publishedAt?: string;
    categoryId?: string;
    categoryLabel?: string;
    channel?: { id?: string; title?: string };
    stats?: { views?: number; likes?: number; comments?: number };
    tags?: string[];
  }
>(
  candidates: T[],
  options: {
    limit?: number;
    page?: number;
    excludeIds?: Set<string>;
    seed?: string;
    exploreRatio?: number;
    country?: string;
  } = {}
): T[] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const profile = getLocalFeedIntelProfile();
  const limit = options.limit ?? candidates.length;
  const page = Math.max(1, options.page ?? 1);
  const excludeIds = options.excludeIds || new Set<string>();
  const seed = options.seed || getSessionSeed();
  const activeCountry = normalizeCountryCode(options.country || getStoredUserCountry());

  const hiddenCreators = new Set(profile.hiddenCreators || []);
  const notInterested = new Set(profile.notInterestedIds || []);
  const reducedCategories = new Set(profile.reducedCategories || []);
  const skippedIds = new Set(profile.skippedIds || []);
  const replayedIds = new Set(profile.replayedIds || []);
  const stage = profile.learningStage;
  const now = Date.now();

  const quotaCandidates: CountryQuotaCandidate<T>[] = [];
  const seenBatchCats = new Set<string>();

  for (const item of candidates) {
    const rawId = normalizeSuppressId(item.youtubeId || item.id || '');
    const creatorId = String(item.channel?.id || item.channel?.title || '').trim();
    if (!rawId) continue;
    if (hiddenCreators.has(creatorId)) continue;
    if (notInterested.has(rawId) || (item.id && notInterested.has(item.id))) continue;

    const cls = classifyVideoContent({
      title: item.title || '',
      description: item.description || '',
      tags: item.tags || [],
      channelTitle: item.channel?.title || '',
      explicitCategoryId: item.categoryId && CATEGORY_BY_ID[item.categoryId] ? item.categoryId : undefined,
    });

    const catAffinity = profile.categoryScores?.[cls.categoryId] || 0;
    const subAffinity = profile.subcategoryScores?.[`${cls.categoryId}::${cls.subcategory}`] || 0;
    const creatorAffinity = profile.creatorScores?.[creatorId] || 0;
    const stageMult =
      stage === 'initial_discovery'
        ? 0.55
        : stage === 'early_learning'
        ? 0.95
        : 1.3;

    let score = 0;

    // 1. User Interest Affinity (TikTok/YouTube)
    score += Math.max(-25, Math.min(42, catAffinity * 0.75 * stageMult));
    score += Math.max(-14, Math.min(20, subAffinity * 0.6 * stageMult));
    score += Math.max(-20, Math.min(30, creatorAffinity * 0.78 * stageMult));
    if (isFollowedCreatorForFeed(creatorId, item.channel?.title)) {
      score += 48;
    }

    // Novel category discovery boost: give 1st unseen non-reduced category a fresh spot
    if (catAffinity === 0 && !reducedCategories.has(cls.categoryId) && !seenBatchCats.has(cls.categoryId)) {
      seenBatchCats.add(cls.categoryId);
      score += 9;
    }

    // 2. Selected Country (95%/90%/75%/50%) -> India -> Bangladesh -> Pakistan -> Nepal -> Non-English -> English
    const lowerAll = `${item.title || ''} ${item.description || ''} ${item.channel?.title || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
    const itemCountryCode = (item as any).countryCode as string | undefined;
    score += computeCountryAndHubScore({
      selectedCountry: activeCountry,
      itemCountryCode,
      language: cls.language,
      text: lowerAll,
      source: 'youtube',
      scale: 'standard',
    });

    const learnedLang = profile.languageScores?.[cls.language] || 0;
    score += Math.max(-6, Math.min(14, learnedLang * 0.6));

    // 3. Keyword & Search Interest Affinity
    const lowerText = `${item.title || ''} ${item.description || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
    for (const [kw, kwScore] of Object.entries(profile.keywordScores || {})) {
      if (kw && lowerText.includes(kw.toLowerCase())) {
        score += Math.max(-6, Math.min(12, kwScore * 0.55));
      }
    }
    for (const q of profile.searchInterests || []) {
      if (q && lowerText.includes(q.toLowerCase())) {
        score += 8;
      }
    }

    // 4. Negative Signals & Impression Deduplication (Instagram/TikTok)
    if (reducedCategories.has(cls.categoryId)) score -= 24;
    if (skippedIds.has(rawId)) score -= 18;
    if (replayedIds.has(rawId)) score -= 5;
    if (excludeIds.has(rawId) || (item.id && excludeIds.has(item.id))) {
      score -= 65; // Strongly push already-seen items down so unseen videos always win
    }

    // 5. Viral Engagement + Emerging Creator Boost
    const views = Number(item.stats?.views || 0);
    const likes = Number(item.stats?.likes || 0);
    const comments = Number(item.stats?.comments || 0);
    const engagement = likes * 1.5 + comments * 2.5 + views * 0.002;
    score += Math.log10(engagement + 1) * 4.2;
    if (views > 0 && views < 250_000) score += 3.5;

    // 5b. Prevent repetitive daily TV soap drama serial episodes from flooding Home mix unless explicitly searched
    const titleAndChannel = `${item.title || ''} ${item.channel?.title || ''}`;
    const isSoapDramaSerial =
      /\b(ep(?:isode)?\s*\d+|mega\s*ep|ost|teaser|promo|drama\s*serial|har pal geo|hum tv|ary digital|green tv|natok)\b/i.test(
        titleAndChannel
      ) && !profile.searchInterests?.some((q) => titleAndChannel.toLowerCase().includes(q.toLowerCase()));
    if (isSoapDramaSerial) {
      score -= 22;
    }

    // 6. Freshness + Session Jitter so every refresh varies cleanly
    const pubMs = item.publishedAt ? new Date(item.publishedAt).getTime() : now;
    const ageHours = Number.isFinite(pubMs) ? Math.max(0, (now - pubMs) / (1000 * 60 * 60)) : 72;
    score += 10 / (1 + ageHours / 72);
    score += ((hashSeed(`${seed}_${rawId}`) % 100) / 100) * 8;

    const enrichedItem = {
      ...item,
      categoryId: cls.categoryId,
      categoryLabel: cls.categoryLabel,
    };

    quotaCandidates.push({
      item: enrichedItem,
      id: rawId,
      creatorId,
      categoryId: cls.categoryId,
      score,
      countryCode: itemCountryCode,
      language: cls.language,
      text: lowerAll,
      source: 'youtube',
    });
  }

  return distributeFeedByCountryRule(quotaCandidates, {
    selectedCountry: activeCountry,
    limit,
    page,
    minCreatorGap: 2,
  });
}
