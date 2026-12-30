import {
  GLOBAL_VIDEO_CATEGORIES,
  CATEGORY_BY_ID,
  classifyVideoContent,
  distributeMixedCategoryFeed,
  type MixedFeedCandidate,
} from '../shared/videoCategories.ts';
import type {
  Post,
  RecommendationLearningStage,
  RecommendationSignalPayload,
  UserRecommendationProfile,
} from '../types.ts';
import {
  computeCountryAndHubScore,
  distributeFeedByCountryRule,
  getCountryDiasporaQueries,
  getCountryFeedProfile,
  getCountryFeedQuotaProfile,
  getCountryPriorityOrder,
  normalizeCountryCode,
} from '../services/countryCatalog.ts';

export function computeLearningStage(totalSignals: number): RecommendationLearningStage {
  if (totalSignals < 5) return 'initial_discovery';
  if (totalSignals < 20) return 'early_learning';
  if (totalSignals < 60) return 'personalization';
  return 'continuous_adaptation';
}

export function createEmptyRecommendationProfile(userId: string): UserRecommendationProfile {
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

/**
 * Applies gentle time decay on continuous_adaptation stage so preferences evolve dynamically
 * instead of locking the user into historical categories forever.
 */
function applyGentleDecay(map: Record<string, number>, factor = 0.96) {
  for (const k of Object.keys(map)) {
    map[k] = Math.round(map[k] * factor * 100) / 100;
    if (Math.abs(map[k]) < 0.05) delete map[k];
  }
}

export function applySignalToRecommendationProfile(
  profile: UserRecommendationProfile,
  payload: RecommendationSignalPayload
): UserRecommendationProfile {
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
    applyGentleDecay(next.categoryScores, 0.95);
    applyGentleDecay(next.subcategoryScores, 0.95);
    applyGentleDecay(next.keywordScores, 0.94);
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
  const itemId = String(payload.videoId || payload.postId || '').trim();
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
      if (watchSec >= 8 || ratio >= 0.25) {
        const boost = 2 + Math.min(5, watchSec / 30) + ratio * 4;
        catDelta = boost;
        creatorDelta = boost * 0.8;
        kwDelta = 1.5;
        langDelta = 1.2;
      }
      break;
    }
    case 'complete':
      catDelta = 7;
      creatorDelta = 6;
      kwDelta = 3;
      langDelta = 2;
      break;
    case 'replay':
      catDelta = 9;
      creatorDelta = 8;
      kwDelta = 4;
      langDelta = 2;
      if (itemId && !next.replayedIds.includes(itemId)) {
        next.replayedIds = [itemId, ...next.replayedIds].slice(0, 100);
      }
      break;
    case 'like':
      catDelta = 5;
      creatorDelta = 4.5;
      kwDelta = 2.5;
      langDelta = 1.5;
      break;
    case 'comment':
      catDelta = 6.5;
      creatorDelta = 6;
      kwDelta = 3;
      langDelta = 1.5;
      break;
    case 'share':
      catDelta = 7.5;
      creatorDelta = 6.5;
      kwDelta = 3.5;
      langDelta = 1.5;
      break;
    case 'save':
      catDelta = 7;
      creatorDelta = 5.5;
      kwDelta = 3;
      langDelta = 1.5;
      break;
    case 'follow':
      catDelta = 6;
      creatorDelta = 10;
      kwDelta = 2;
      break;
    case 'search': {
      const q = String(payload.searchQuery || '').trim();
      if (q) {
        next.searchInterests = [q, ...next.searchInterests.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 25);
        catDelta = 4;
        kwDelta = 3;
        langDelta = 1;
      }
      break;
    }
    case 'skip':
      catDelta = -2.2;
      creatorDelta = -1.5;
      kwDelta = -1;
      if (itemId && !next.skippedIds.includes(itemId)) {
        next.skippedIds = [itemId, ...next.skippedIds].slice(0, 200);
      }
      break;
    case 'not_interested':
      catDelta = -7;
      creatorDelta = -5;
      kwDelta = -3;
      if (itemId && !next.notInterestedIds.includes(itemId)) {
        next.notInterestedIds = [itemId, ...next.notInterestedIds].slice(0, 300);
      }
      break;
    case 'reduce_category':
      catDelta = -18;
      if (catId && !next.reducedCategories.includes(catId)) {
        next.reducedCategories = [catId, ...next.reducedCategories].slice(0, 20);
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
    addWeight(next.categoryScores, catId, catDelta, 40);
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
  return next;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildDiscoveryQueryPlan(options: {
  mode: 'all' | 'for_you';
  profile?: UserRecommendationProfile | null;
  interestKeywords?: string[];
  seed?: string;
  refreshGen?: number;
  isShorts?: boolean;
  userCountry?: string;
}): { queries: string[]; categoryOrder: string[] } {
  const { mode, profile, interestKeywords = [], seed = '', refreshGen = 0, isShorts = false, userCountry } = options;
  const activeCountry = normalizeCountryCode(userCountry || 'BD');
  const countryProfile = getCountryFeedProfile(activeCountry);
  const reducedSet = new Set(profile?.reducedCategories || []);
  const stage = profile?.learningStage || 'initial_discovery';

  // Weight each global category (40+) by learned viewer preferences + novelty rotation across refreshes
  const weightedCats = GLOBAL_VIDEO_CATEGORIES.map((cat) => {
    const rawPref = profile?.categoryScores?.[cat.id] || 0;
    const isReduced = reducedSet.has(cat.id);
    const jitter = ((hashString(`${seed}_${refreshGen}_${cat.id}`) % 1000) / 1000) * 16;
    // Slight exploration lift for unseen categories so new topics continually appear
    const unseenBoost = rawPref === 0 && !isReduced ? 5.5 : 0;
    let priority = jitter + unseenBoost;
    if (mode === 'for_you') {
      const prefWeight =
        stage === 'initial_discovery'
          ? 0.48
          : stage === 'early_learning'
          ? 0.85
          : 1.15;
      priority += rawPref * prefWeight;
    } else {
      // 'all' feed stays globally diverse while clearly surfacing viewer's favorite categories
      priority += Math.max(-10, Math.min(22, rawPref * 0.36));
    }
    if (isReduced) priority -= 35;
    return { cat, priority };
  }).sort((a, b) => b.priority - a.priority);

  // Interleave top personalized categories with broad rotating exploration across all global categories
  const topCount = mode === 'for_you' ? 7 : 5;
  const topCats = weightedCats.slice(0, topCount);
  const exploreCats = weightedCats
    .slice(topCount)
    .sort(
      (a, b) =>
        (hashString(`exp_${seed}_${refreshGen}_${a.cat.id}`) % 997) -
        (hashString(`exp_${seed}_${refreshGen}_${b.cat.id}`) % 997)
    );

  const orderedCats: typeof weightedCats = [];
  let ti = 0;
  let ei = 0;
  while (ti < topCats.length || ei < exploreCats.length) {
    if (ti < topCats.length) orderedCats.push(topCats[ti++]);
    if (ei < exploreCats.length) orderedCats.push(exploreCats[ei++]);
    if (mode === 'all' && ei < exploreCats.length) orderedCats.push(exploreCats[ei++]);
  }

  const queries: string[] = [];
  const seenQ = new Set<string>();

  // Inject learned top viewer keywords, search interests & Country Waterfall
  const quota = getCountryFeedQuotaProfile(activeCountry);
  const waterfallRegions = getCountryPriorityOrder(activeCountry);
  const selectedQueries = isShorts ? countryProfile.shortsQueries : countryProfile.queries;
  const ownQueryCap = quota.ownShare >= 0.90 ? selectedQueries.length : quota.ownShare >= 0.70 ? 4 : 3;
  const secondaryCountryQueries = waterfallRegions
    .slice(1)
    .flatMap((code) => {
      const p = getCountryFeedProfile(code);
      return (isShorts ? p.shortsQueries : p.queries).slice(0, 1);
    });
  const topAffinityKeywords = Object.entries(profile?.keywordScores || {})
    .filter(([, score]) => score >= 4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([kw]) => `${kw} video`);

  // Rotate country seeds on refreshGen so each refresh starts from fresh topics rather than repeating index 0
  const rotatedOwnQueries =
    selectedQueries.length > 0
      ? selectedQueries.map((_, idx) => selectedQueries[(idx + refreshGen) % selectedQueries.length])
      : [];

  const diasporaList = getCountryDiasporaQueries(activeCountry, isShorts);
  const rotatedDiaspora =
    diasporaList.length > 0
      ? [
          diasporaList[refreshGen % diasporaList.length],
          ...(diasporaList.length > 1 ? [diasporaList[(refreshGen + 1) % diasporaList.length]] : []),
        ]
      : [];

  const searchSeeds = [
    ...(profile?.searchInterests || []).slice(0, 2),
    ...topAffinityKeywords.slice(0, 2),
    ...rotatedOwnQueries.slice(0, ownQueryCap),
    ...rotatedDiaspora,
    ...secondaryCountryQueries,
    ...interestKeywords.slice(0, 2),
  ];
  for (const kw of searchSeeds) {
    const q = isShorts && !kw.includes('#shorts') ? `${kw} #shorts` : `${kw}`;
    if (q && !seenQ.has(q.toLowerCase())) {
      seenQ.add(q.toLowerCase());
      queries.push(q);
    }
  }

  const discoveryModifiers = ['', 'new trending', '4K highlights', 'hidden gems', 'latest stories'];

  // Rotate query index within each category based on refreshGen + seed so refreshes discover fresh videos & categories
  for (let round = 0; round < 3; round++) {
    for (const { cat } of orderedCats) {
      if (cat.discoveryQueries.length === 0) continue;
      const qOffset = (hashString(`${seed}_${cat.id}`) + refreshGen + round) % cat.discoveryQueries.length;
      const baseQ = cat.discoveryQueries[qOffset];
      const mod = round > 0 ? discoveryModifiers[(refreshGen + round + cat.id.length) % discoveryModifiers.length] : '';
      const modQ = mod && !baseQ.toLowerCase().includes(mod.toLowerCase()) ? `${baseQ} ${mod}` : baseQ;
      // For high-loyalty / 95%-90%-75% non-English markets, anchor category discovery queries toward activeCountry first
      const countryAnchor =
        quota.englishDeprioritized && round === 0 && !modQ.toLowerCase().includes(countryProfile.name.toLowerCase())
          ? `${modQ} ${countryProfile.name}`
          : modQ;
      const finalQ = isShorts && !countryAnchor.includes('#shorts') ? `${countryAnchor} #shorts` : countryAnchor;
      if (!seenQ.has(finalQ.toLowerCase())) {
        seenQ.add(finalQ.toLowerCase());
        queries.push(finalQ);
      }
    }
  }

  return {
    queries,
    categoryOrder: orderedCats.map((c) => c.cat.id),
  };
}

export function scoreAndDistributeFeedPosts(
  candidates: Post[],
  options: {
    mode: 'all' | 'for_you';
    profile?: UserRecommendationProfile | null;
    friendIds?: Set<string>;
    followedIds?: Set<string>;
    excludeIds?: Set<string>;
    seed?: string;
    refreshGen?: number;
    limit?: number;
    page?: number;
    viewerId?: string;
    userCountry?: string;
  }
): Post[] {
  const {
    mode,
    profile,
    friendIds = new Set(),
    followedIds = new Set(),
    excludeIds = new Set(),
    seed = '',
    refreshGen = 0,
    limit = candidates.length,
    page = 1,
    viewerId,
    userCountry,
  } = options;
  const activeCountry = normalizeCountryCode(userCountry || 'BD');
  const countryProfile = getCountryFeedProfile(activeCountry);

  const hiddenCreators = new Set(profile?.hiddenCreators || []);
  const notInterested = new Set(profile?.notInterestedIds || []);
  const reducedCategories = new Set(profile?.reducedCategories || []);
  const skippedIds = new Set(profile?.skippedIds || []);
  const replayedIds = new Set(profile?.replayedIds || []);
  const stage = profile?.learningStage || 'initial_discovery';
  const now = Date.now();

  const mixedInputs: MixedFeedCandidate<Post>[] = [];
  const seenBatchCats = new Set<string>();

  for (const post of candidates) {
    const extId = String(post.externalId || post.id);
    const creatorId = String(post.author?.id || '');
    if (hiddenCreators.has(creatorId)) continue;
    if (notInterested.has(post.id) || notInterested.has(extId)) continue;

    const classification = post.categoryId && CATEGORY_BY_ID[post.categoryId]
      ? {
          categoryId: post.categoryId,
          categoryLabel: post.categoryLabel || CATEGORY_BY_ID[post.categoryId].label,
          subcategory: post.subcategory || CATEGORY_BY_ID[post.categoryId].subcategories[0],
          language: post.language || 'global',
        }
      : classifyVideoContent({
          title: post.content,
          hashtags: post.hashtags,
          channelTitle: post.author?.displayName,
        });

    const enrichedPost: Post = {
      ...post,
      categoryId: classification.categoryId,
      categoryLabel: classification.categoryLabel,
      subcategory: classification.subcategory,
      language: classification.language,
    };

    let score = 0;

    // 1. Social graph & native community boost
    if (friendIds.has(creatorId)) score += 18;
    if (followedIds.has(creatorId)) score += 14;
    if (viewerId && creatorId === viewerId) score += 5;
    if (enrichedPost.source === 'motherland') score += 6;

    // 2. Category, Subcategory & Creator affinity (deepening as viewer preference signals accumulate)
    const catAffinity = profile?.categoryScores?.[classification.categoryId] || 0;
    const subAffinity = profile?.subcategoryScores?.[`${classification.categoryId}::${classification.subcategory}`] || 0;
    const creatorAffinity = profile?.creatorScores?.[creatorId] || 0;
    const stageMult =
      mode === 'for_you'
        ? stage === 'initial_discovery'
          ? 0.5
          : stage === 'early_learning'
          ? 0.9
          : 1.25
        : stage === 'continuous_adaptation'
        ? 0.58
        : 0.45;

    score += Math.max(-25, Math.min(40, catAffinity * 0.72 * stageMult));
    score += Math.max(-14, Math.min(20, subAffinity * 0.62 * stageMult));
    score += Math.max(-20, Math.min(30, creatorAffinity * 0.75 * stageMult));

    // Fresh category discovery lift: first item in an unseen, non-reduced category gets a healthy discovery spark
    const isFreshCatDiscovery = catAffinity === 0 && !reducedCategories.has(classification.categoryId) && !seenBatchCats.has(classification.categoryId);
    if (isFreshCatDiscovery) {
      seenBatchCats.add(classification.categoryId);
      score += 9.5;
    }

    // 3. Selected Country (Rank 1) -> India (Rank 2) -> Bangladesh (Rank 3) -> Pakistan (Rank 4) -> English/Global (Rule preserved strictly)
    const hayLower = `${enrichedPost.content || ''} ${(enrichedPost.hashtags || []).join(' ')} ${enrichedPost.author?.displayName || ''} ${enrichedPost.author?.username || ''}`.toLowerCase();
    score += computeCountryAndHubScore({
      selectedCountry: activeCountry,
      itemCountryCode: enrichedPost.countryCode,
      language: classification.language,
      text: hayLower,
      source: enrichedPost.source,
      scale: 'standard',
    });

    const langAffinity = profile?.languageScores?.[classification.language] || 0;
    score += Math.max(-6, Math.min(14, langAffinity * 0.6));

    // 4. Keyword / Search interest match
    const lowerText = `${enrichedPost.content || ''} ${(enrichedPost.hashtags || []).join(' ')}`.toLowerCase();
    for (const [kw, kwScore] of Object.entries(profile?.keywordScores || {})) {
      if (kw && lowerText.includes(kw.toLowerCase())) {
        score += Math.max(-6, Math.min(12, kwScore * 0.55));
      }
    }
    for (const q of profile?.searchInterests || []) {
      if (q && lowerText.includes(q.toLowerCase())) {
        score += 8;
      }
    }

    // 5. Explicit penalties & skips
    if (reducedCategories.has(classification.categoryId)) score -= 24;
    if (skippedIds.has(enrichedPost.id) || skippedIds.has(extId)) score -= 14;
    if (replayedIds.has(enrichedPost.id) || replayedIds.has(extId)) score -= 4; // already replayed recently, discover fresh siblings
    if (excludeIds.has(enrichedPost.id) || excludeIds.has(extId)) score -= 30;

    // 6. Popular + Emerging creator balance (log engagement + emerging discovery lift)
    const views = Number(enrichedPost.stats?.views || 0);
    const likes = Number(enrichedPost.stats?.likes || 0);
    const comments = Number(enrichedPost.stats?.comments || 0);
    const shares = Number(enrichedPost.stats?.shares || 0);
    const engagement = likes * 1.5 + comments * 2.5 + shares * 2 + views * 0.002;
    score += Math.log10(engagement + 1) * 4.5;
    const isPopular = views >= 250_000 || likes >= 10_000;
    if (!isPopular && enrichedPost.mediaType === 'video') {
      // Emerging creator discovery boost so smaller creators surface too
      score += 4.5;
    }

    // 6b. Dampen repetitive TV drama serial episodes so Home mixes diverse creators, music, food, comedy, and vlogs
    const postHead = `${enrichedPost.content || ''} ${enrichedPost.author?.displayName || ''}`;
    const isSoapDramaSerial =
      /\b(ep(?:isode)?\s*\d+|mega\s*ep|ost|teaser|promo|drama\s*serial|har pal geo|hum tv|ary digital|green tv|natok)\b/i.test(
        postHead
      ) && !profile?.searchInterests?.some((q) => postHead.toLowerCase().includes(q.toLowerCase()));
    if (isSoapDramaSerial) {
      score -= 22;
    }

    // 7. Freshness preference (soft recency curve + refresh jitter for novelty)
    const ageHours = Math.max(0, (now - new Date(enrichedPost.createdAt).getTime()) / (1000 * 60 * 60));
    score += 12 / (1 + ageHours / 48);
    score += ((hashString(`${seed}_${refreshGen}_${extId}`) % 100) / 100) * 6;

    const isExplore = catAffinity <= 0 && !friendIds.has(creatorId) && !followedIds.has(creatorId);

    mixedInputs.push({
      item: enrichedPost,
      id: extId,
      creatorId,
      categoryId: classification.categoryId,
      score,
      isExplore,
      isPopular,
    });
  }

  return distributeFeedByCountryRule(
    mixedInputs.map((m) => ({
      item: m.item,
      id: m.id,
      categoryId: m.categoryId,
      creatorId: m.creatorId,
      score: m.score,
      countryCode: m.item.countryCode,
      language: m.item.language,
      text: `${m.item.content || ''} ${(m.item.hashtags || []).join(' ')} ${m.item.author?.displayName || ''} ${m.item.author?.username || ''}`,
      source: m.item.source,
    })),
    {
      selectedCountry: activeCountry,
      limit,
      page,
      minCreatorGap: 2,
    }
  );
}
