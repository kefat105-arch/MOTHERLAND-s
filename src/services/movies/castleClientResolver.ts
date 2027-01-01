import type {
  MovieLanguageOption,
  MovieServerStream,
  MovieStoryboardData,
  MovieSubtitleTrack,
} from '../../server/booksAndMoviesEngine';

const CASTLE_API_BASE = 'https://api.hlowb.com';
const CASTLE_PKG = 'com.external.castle';
const CASTLE_CHANNEL = 'IndiaA';
const CASTLE_CLIENT = '1';
const CASTLE_LANG = 'en-US';

let cachedSecurityKey: { key: string; expiresAt: number } | null = null;
const browserResolveCache = new Map<
  string,
  {
    value: {
      hlsUrl?: string;
      videoUrl?: string;
      streams: MovieServerStream[];
      subtitles: MovieSubtitleTrack[];
      availableLanguages: MovieLanguageOption[];
      storyboard?: MovieStoryboardData;
    };
    expiresAt: number;
  }
>();

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = String(b64 || '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function deriveCastleKeyBytes(securityKey: string): Uint8Array {
  const keyBytes = base64ToUint8Array(securityKey);
  const suffix = new TextEncoder().encode('T!BgJB');
  const out = new Uint8Array(16);
  let pos = 0;
  for (let i = 0; i < keyBytes.length && pos < 16; i++) {
    out[pos++] = keyBytes[i];
  }
  for (let i = 0; i < suffix.length && pos < 16; i++) {
    out[pos++] = suffix[i];
  }
  return out;
}

async function decryptCastlePayloadClient(rawText: string, securityKey: string): Promise<any> {
  let cipher = String(rawText || '').trim();
  if (!cipher) throw new Error('EMPTY_CASTLE_CIPHER');
  try {
    const parsed = JSON.parse(cipher);
    if (parsed && typeof parsed.data === 'string') {
      cipher = parsed.data.trim();
    } else if (parsed && typeof parsed === 'object' && parsed.code !== undefined && !parsed.data) {
      return parsed;
    }
  } catch {
    // Raw base64 ciphertext
  }

  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (!subtle) throw new Error('WEBCRYPTO_UNAVAILABLE');

  const keyBytes = deriveCastleKeyBytes(securityKey);
  const keyBuf = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer;
  const cryptoKey = await subtle.importKey('raw', keyBuf, { name: 'AES-CBC' }, false, ['decrypt']);
  const cipherBytes = base64ToUint8Array(cipher);
  const cipherBuf = cipherBytes.buffer.slice(
    cipherBytes.byteOffset,
    cipherBytes.byteOffset + cipherBytes.byteLength
  ) as ArrayBuffer;

  const decryptedBuf = await subtle.decrypt({ name: 'AES-CBC', iv: keyBuf }, cryptoKey, cipherBuf);
  const decStr = new TextDecoder('utf-8').decode(decryptedBuf);
  const safeJson = decStr.replace(/([:{[,]\s*)(\d{16,})/g, '$1"$2"');
  return JSON.parse(safeJson);
}

async function getCastleSecurityKeyClient(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedSecurityKey && Date.now() < cachedSecurityKey.expiresAt) {
    return cachedSecurityKey.key;
  }
  const res = await fetch(
    `${CASTLE_API_BASE}/v0.1/system/getSecurityKey/1?channel=${CASTLE_CHANNEL}&clientType=${CASTLE_CLIENT}&lang=${CASTLE_LANG}`,
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) throw new Error(`CASTLE_KEY_HTTP_${res.status}`);
  const j: any = await res.json();
  const key = String(j?.data || '').trim();
  if (!key) throw new Error('CASTLE_KEY_EMPTY');
  cachedSecurityKey = { key, expiresAt: Date.now() + 25 * 60 * 1000 };
  return key;
}

async function searchCastleCatalogClient(secKey: string, keyword: string): Promise<any[]> {
  const cleanKw = keyword.trim();
  if (!cleanKw) return [];
  const qs = new URLSearchParams({
    channel: CASTLE_CHANNEL,
    clientType: CASTLE_CLIENT,
    keyword: cleanKw,
    lang: CASTLE_LANG,
    mode: '1',
    packageName: CASTLE_PKG,
    page: '1',
    size: '18',
  });
  const res = await fetch(`${CASTLE_API_BASE}/film-api/v1.1.0/movie/searchByKeyword?${qs.toString()}`, {
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) return [];
  const payload = await decryptCastlePayloadClient(await res.text(), secKey);
  return payload?.data?.rows || payload?.rows || [];
}

async function fetchCastleDetailClient(secKey: string, movieId: string): Promise<any | null> {
  const qs = new URLSearchParams({
    channel: CASTLE_CHANNEL,
    clientType: CASTLE_CLIENT,
    lang: CASTLE_LANG,
    movieId: String(movieId),
    packageName: CASTLE_PKG,
  });
  const res = await fetch(`${CASTLE_API_BASE}/film-api/v1.9.9/movie?${qs.toString()}`, {
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) return null;
  const payload = await decryptCastlePayloadClient(await res.text(), secKey);
  return payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data
    : payload;
}

async function fetchCastleVideoClient(
  secKey: string,
  movieId: string,
  episodeId: string,
  resolution: number,
  languageId?: string
): Promise<any | null> {
  const body: Record<string, string> = {
    mode: '1',
    appMarket: 'GuanWang',
    clientType: CASTLE_CLIENT,
    woolUser: 'false',
    apkSignKey: 'ED0955EB04E67A1D9F3305B95454FED485261475',
    androidVersion: '13',
    movieId: String(movieId),
    episodeId: String(episodeId),
    isNewUser: 'true',
    resolution: String(resolution),
    packageName: CASTLE_PKG,
  };
  if (languageId) body.languageId = String(languageId);

  const res = await fetch(
    `${CASTLE_API_BASE}/film-api/v2.0.1/movie/getVideo2?clientType=${CASTLE_CLIENT}&packageName=${CASTLE_PKG}&channel=${CASTLE_CHANNEL}&lang=${CASTLE_LANG}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6500),
    }
  );
  if (!res.ok) return null;
  const payload = await decryptCastlePayloadClient(await res.text(), secKey);
  const data =
    payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
      ? payload.data
      : payload;
  if (data?.inBlacklist) return null;
  return data;
}

function isSafeClientHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(String(raw || '').trim());
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeTitleClient(t: string): string {
  return String(t || '')
    .toLowerCase()
    .replace(/[:\-–—_.,!?'’"()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCastleTitleClient(title: string): string {
  return String(title || '')
    .replace(/\s*—\s*S\d+\s*E\d+.*$/i, '')
    .replace(/\s*\(\d{4}\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreCandidateRowClient(
  row: any,
  targetTitle: string,
  targetYear?: string,
  isSeriesHint?: boolean
): number {
  const rowTitle = String(row?.title || row?.name || '').trim();
  if (!rowTitle) return -1000;
  const normRow = normalizeTitleClient(rowTitle);
  const normTarget = normalizeTitleClient(targetTitle);
  let score = 0;
  if (normRow === normTarget) score += 140;
  else if (normRow.startsWith(normTarget) || normTarget.startsWith(normRow)) score += 75;
  else if (normRow.includes(normTarget) || normTarget.includes(normRow)) score += 45;
  else {
    const tTokens = normTarget.split(' ').filter((w) => w.length >= 2);
    const hits = tTokens.filter((w) => normRow.includes(w)).length;
    if (tTokens.length > 0 && hits === tTokens.length) score += 40;
    else if (hits === 0) return -500;
    else score += hits * 12;
  }
  if (
    /\b(making of|leveling of|challenge|behind the scenes|recap|summary|parody|spoof|trailer)\b/i.test(rowTitle) &&
    !normTarget.includes('challenge')
  ) {
    score -= 70;
  }
  if (targetYear && /^\d{4}$/.test(targetYear) && row?.publishTime) {
    const rowYr = new Date(Number(row.publishTime)).getUTCFullYear();
    const tgtYr = Number(targetYear);
    if (Number.isFinite(rowYr) && Number.isFinite(tgtYr)) {
      const diff = Math.abs(rowYr - tgtYr);
      if (diff === 0) score += 65;
      else if (diff === 1) score += 35;
      else if (diff >= 3) score -= 35;
    }
  }
  const rowType = Number(row?.movieType || row?.type || 0);
  if (isSeriesHint && (rowType === 2 || row?.isSeries === true)) score += 20;
  if (!isSeriesHint && rowType === 1) score += 15;
  return score;
}

interface SignProxyItem {
  key: string;
  url: string;
  seg?: boolean;
  sub?: boolean;
  audioIdx?: number;
  audioLang?: string;
}

async function signProxyUrlsBatch(items: SignProxyItem[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (items.length === 0) return out;
  try {
    const res = await fetch('/api/movies/sign-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: items.slice(0, 40).map((it) => ({
          key: it.key,
          url: it.url,
          seg: it.seg,
          sub: it.sub,
          audioIdx: it.audioIdx,
          audioLang: it.audioLang,
        })),
      }),
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return out;
    const data: any = await res.json().catch(() => null);
    const map = data?.signedUrls;
    if (map && typeof map === 'object') {
      for (const [k, v] of Object.entries(map)) {
        if (typeof v === 'string' && v) out.set(k, v);
      }
    }
  } catch {
    // Offline or server unavailable -> gracefully use raw CDN URLs
  }
  return out;
}

export async function resolveCastleCinemaInBrowser(params: {
  title: string;
  year?: string;
  region?: string;
  contentType?: string;
  season?: number;
  episode?: number;
  lang?: string;
}): Promise<{
  hlsUrl?: string;
  videoUrl?: string;
  streams: MovieServerStream[];
  subtitles: MovieSubtitleTrack[];
  availableLanguages: MovieLanguageOption[];
  storyboard?: MovieStoryboardData;
} | null> {
  if (typeof window === 'undefined' || !crypto?.subtle) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const cleanTitle = cleanCastleTitleClient(params.title);
  if (!cleanTitle || cleanTitle.length < 2) return null;

  const isSeries =
    params.contentType === 'series' ||
    params.contentType === 'anime' ||
    params.contentType === 'drama';
  const targetSeason = Math.max(1, Number(params.season) || 1);
  const targetEpisode = Math.max(1, Number(params.episode) || 1);
  const requestedLangLow = String(params.lang || '').trim().toLowerCase();

  const cacheKey = `${cleanTitle.toLowerCase()}|${params.year || ''}|s${targetSeason}|e${targetEpisode}|${requestedLangLow}`;
  const cached = browserResolveCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  const runWithKey = async (secKey: string) => {
    let rows = await searchCastleCatalogClient(secKey, cleanTitle);
    if (rows.length === 0 && /[:\-–—]/.test(cleanTitle)) {
      const basePart = cleanTitle.split(/[:\-–—]/)[0].trim();
      if (basePart.length >= 3) rows = await searchCastleCatalogClient(secKey, basePart);
    }
    if (rows.length === 0) {
      const words = cleanTitle.split(/\s+/).filter(Boolean);
      if (words.length >= 4) rows = await searchCastleCatalogClient(secKey, words.slice(0, 3).join(' '));
    }
    if (rows.length === 0 && params.year) {
      rows = await searchCastleCatalogClient(secKey, `${cleanTitle} ${params.year}`);
    }
    if (rows.length === 0) return null;

    const scored = rows
      .map((r) => ({
        row: r,
        id: String(r?.id || r?.redirectId || r?.redirectIdStr || '').trim(),
        score: scoreCandidateRowClient(r, cleanTitle, params.year, isSeries),
      }))
      .filter((x) => x.id && x.score > 0)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) return null;

    let chosenDetail: any = null;
    let chosenId = scored[0].id;
    const inspectCount =
      scored.length >= 2 && Math.abs(scored[0].score - scored[1].score) <= 45
        ? Math.min(3, scored.length)
        : 1;

    const detailsList = await Promise.all(
      scored.slice(0, inspectCount).map(async (cand) => ({
        cand,
        detail: await fetchCastleDetailClient(secKey, cand.id).catch(() => null),
      }))
    );

    let bestScore = -9999;
    for (const entry of detailsList) {
      if (!entry.detail) continue;
      let bonus = entry.cand.score;
      const eps = Array.isArray(entry.detail?.episodes) ? entry.detail.episodes : [];
      const ep0Tracks: any[] = Array.isArray(eps[0]?.tracks) ? eps[0].tracks : [];
      const hasBn = ep0Tracks.some(
        (t) => t?.abbreviate === 'bn' || /bengali|bangla/i.test(String(t?.languageName || ''))
      );
      const hasHi = ep0Tracks.some(
        (t) => t?.abbreviate === 'hi' || /hindi/i.test(String(t?.languageName || ''))
      );
      const hasEn = ep0Tracks.some(
        (t) => t?.abbreviate === 'en' || /english/i.test(String(t?.languageName || ''))
      );
      if (params.region === 'bangla_bd') {
        if (hasBn) bonus += 160;
        else if (hasHi) bonus += 40;
      } else if (params.region === 'india') {
        if (hasHi) bonus += 60;
        if (hasBn) bonus += 30;
      } else if (hasEn) {
        bonus += 20;
      }
      if (isSeries && (Array.isArray(entry.detail?.seasons) || eps.length > 1)) bonus += 40;
      if (bonus > bestScore) {
        bestScore = bonus;
        chosenDetail = entry.detail;
        chosenId = entry.cand.id;
      }
    }

    if (!chosenDetail) return null;

    let activeId = chosenId;
    if (isSeries && Array.isArray(chosenDetail?.seasons) && chosenDetail.seasons.length > 0) {
      const seasonEntry = chosenDetail.seasons.find(
        (s: any) => Number(s?.number || 0) === targetSeason
      );
      if (seasonEntry?.movieId && String(seasonEntry.movieId) !== activeId) {
        const sDetail = await fetchCastleDetailClient(secKey, String(seasonEntry.movieId)).catch(() => null);
        if (sDetail) {
          chosenDetail = sDetail;
          activeId = String(seasonEntry.movieId);
        }
      }
    }

    const episodes: any[] = Array.isArray(chosenDetail?.episodes) ? chosenDetail.episodes : [];
    const targetEp = isSeries
      ? episodes.find((e) => Number(e?.number || 0) === targetEpisode) ||
        episodes[targetEpisode - 1] ||
        episodes[0]
      : episodes[0];

    const episodeId = targetEp?.id ? String(targetEp.id) : '';
    if (!episodeId) return null;

    const rawTracks: any[] = Array.isArray(targetEp?.tracks) ? targetEp.tracks : [];
    const matchesRequestedLang = (t: any): boolean => {
      if (!requestedLangLow) return false;
      const name = String(t?.languageName || '').trim().toLowerCase();
      const abbr = String(t?.abbreviate || '').trim().toLowerCase();
      return (
        name === requestedLangLow ||
        abbr === requestedLangLow ||
        name.includes(requestedLangLow) ||
        requestedLangLow.includes(name)
      );
    };

    const rankTrack = (t: any): number => {
      const name = String(t?.languageName || '').toLowerCase();
      const abbr = String(t?.abbreviate || '').toLowerCase();
      if (matchesRequestedLang(t)) return 500;
      if (params.region === 'bangla_bd') {
        if (abbr === 'bn' || name.includes('bengali')) return 240;
        if (abbr === 'hi' || name.includes('hindi')) return 190;
        if (abbr === 'en' || abbr === 'ost' || name.includes('english') || name === 'ost') return 160;
        if (t?.isDefault) return 150;
      } else if (params.region === 'india') {
        if (abbr === 'hi' || name.includes('hindi')) return 240;
        if (abbr === 'bn' || name.includes('bengali')) return 200;
        if (abbr === 'en' || abbr === 'ost' || name.includes('english') || name === 'ost') return 170;
        if (t?.isDefault) return 160;
      } else {
        if (t?.isDefault) return 240;
        if (abbr === 'en' || name.includes('english')) return 220;
        if (abbr === 'ost' || name === 'ost') return 200;
        if (abbr === 'bn' || name.includes('bengali')) return 180;
        if (abbr === 'hi' || name.includes('hindi')) return 170;
      }
      return 50;
    };

    const sortedAllTracks = [...rawTracks].sort((a, b) => rankTrack(b) - rankTrack(a));
    const availableLangsMap = new Map<string, MovieLanguageOption>();
    for (const tr of sortedAllTracks) {
      const lbl = String(tr?.languageName || tr?.abbreviate || '').trim();
      const code = String(tr?.abbreviate || '').trim() || undefined;
      if (!lbl) continue;
      if (!availableLangsMap.has(lbl.toLowerCase())) {
        availableLangsMap.set(lbl.toLowerCase(), { label: lbl, code });
      }
    }
    const availableLanguages = Array.from(availableLangsMap.values());

    const rawSubsMap = new Map<string, { label: string; lang: string; url: string; isDefault: boolean }>();
    let rawStoryboard: MovieStoryboardData | undefined;
    const rawStreams: Array<{
      label: string;
      quality: string;
      rawUrl: string;
      isM3u8: boolean;
      audioIdx?: number;
      audioLang?: string;
    }> = [];
    const seenKeys = new Set<string>();

    const captureMeta = (vdata: any) => {
      if (!vdata) return;
      const rawSubs: any[] = Array.isArray(vdata?.subtitles) ? vdata.subtitles : [];
      for (const sub of rawSubs) {
        const subUrl = String(sub?.url || '').trim();
        if (!subUrl || !isSafeClientHttpsUrl(subUrl)) continue;
        const lang = String(sub?.abbreviate || sub?.title || 'sub').toLowerCase();
        if (!rawSubsMap.has(lang) && rawSubsMap.size < 10) {
          rawSubsMap.set(lang, {
            label: String(sub?.title || sub?.abbreviate || 'Subtitle'),
            lang,
            url: subUrl,
            isDefault: Boolean(sub?.isDefault),
          });
        }
      }
      if (!rawStoryboard && vdata?.storyboard && Array.isArray(vdata.storyboard.urls) && vdata.storyboard.urls.length > 0) {
        const safeUrls = vdata.storyboard.urls
          .map((u: any) => String(u || '').trim())
          .filter((u: string) => isSafeClientHttpsUrl(u));
        if (safeUrls.length > 0) {
          rawStoryboard = {
            urls: safeUrls,
            interval: Math.max(1, Number(vdata.storyboard.interval || 5)),
            thumbWidth: Math.max(64, Number(vdata.storyboard.thumbWidth || 192)),
            thumbHeight: Math.max(36, Number(vdata.storyboard.thumbHeight || 108)),
            columns: Math.max(1, Number(vdata.storyboard.columns || 10)),
            rows: Math.max(1, Number(vdata.storyboard.rows || 10)),
            totalCount: Math.max(1, Number(vdata.storyboard.totalCount || safeUrls.length * 100)),
          };
        }
      }
    };

    const extractCandidates = (vdata: any, reqRes: number) => {
      const out: Array<{ url: string; quality: string; resOrder: number }> = [];
      const resRank = (r: number) => (r === 2 ? 0 : r === 3 ? 1 : 2);
      if (Array.isArray(vdata?.videos)) {
        for (const v of vdata.videos) {
          const u = String(v?.url || '').trim();
          if (!u || !isSafeClientHttpsUrl(u)) continue;
          const qDesc = String(v?.resolutionDescription || '').trim();
          const resNum = Number(v?.resolution || reqRes);
          out.push({
            url: u,
            quality: qDesc || (resNum === 3 ? '1080p' : resNum === 2 ? '720p' : '480p'),
            resOrder: resRank(resNum),
          });
        }
      }
      if (typeof vdata?.videoUrl === 'string' && vdata.videoUrl.trim()) {
        const u = vdata.videoUrl.trim();
        if (isSafeClientHttpsUrl(u)) {
          out.push({
            url: u,
            quality:
              String(vdata?.resolutionDescription || '').trim() ||
              (reqRes === 3 ? '1080p' : reqRes === 2 ? '720p' : '480p'),
            resOrder: resRank(reqRes),
          });
        }
      }
      return out.sort((a, b) => a.resOrder - b.resOrder);
    };

    const pushRawStream = (
      cand: { url: string; quality: string },
      langLabel: string,
      opts?: { audioIdx?: number; audioLang?: string }
    ) => {
      const cleanLang = langLabel ? langLabel.trim() : 'Original';
      const dedupeKey = `${cleanLang.toLowerCase()}|${cand.quality.toLowerCase()}|${opts?.audioIdx ?? -1}|${cand.url}`;
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);
      rawStreams.push({
        label: cleanLang,
        quality: cand.quality,
        rawUrl: cand.url,
        isM3u8: cand.url.toLowerCase().includes('.m3u8'),
        audioIdx: opts?.audioIdx,
        audioLang: opts?.audioLang,
      });
    };

    const sharedTracks = sortedAllTracks.filter((t) => t?.existIndividualVideo === false);
    const individualTracks = sortedAllTracks.filter((t) => t?.existIndividualVideo !== false);

    if (sharedTracks.length > 0) {
      const primaryShared = sharedTracks[0];
      const sharedSettled = await Promise.all(
        [2, 3, 1].map((resNum) =>
          fetchCastleVideoClient(secKey, activeId, episodeId, resNum, String(primaryShared.languageId))
            .then((vdata) => ({ vdata, resNum }))
            .catch(() => null)
        )
      );
      const sharedCandidates: Array<{ url: string; quality: string; resOrder: number }> = [];
      const seenSharedUrls = new Set<string>();
      for (const item of sharedSettled) {
        if (!item?.vdata) continue;
        captureMeta(item.vdata);
        for (const c of extractCandidates(item.vdata, item.resNum)) {
          if (!seenSharedUrls.has(c.url)) {
            seenSharedUrls.add(c.url);
            sharedCandidates.push(c);
          }
        }
      }
      sharedCandidates.sort((a, b) => a.resOrder - b.resOrder);
      for (let tPos = 0; tPos < sharedTracks.length; tPos++) {
        const tr = sharedTracks[tPos];
        const cleanLang = String(tr?.languageName || tr?.abbreviate || '').trim() || 'Original';
        const abbr = String(tr?.abbreviate || '').trim() || cleanLang;
        const pidIndex = typeof tr?.index === 'number' && Number.isFinite(tr.index) ? tr.index : tPos;
        for (const cand of sharedCandidates) {
          pushRawStream(cand, cleanLang, { audioIdx: pidIndex, audioLang: abbr });
        }
      }
    }

    if (individualTracks.length > 0) {
      const jobs = individualTracks.slice(0, 6).flatMap((t, idx) => {
        const resolutions = matchesRequestedLang(t) || idx < 2 ? [2, 3, 1] : [2, 1];
        return resolutions.map((resNum) =>
          fetchCastleVideoClient(secKey, activeId, episodeId, resNum, String(t.languageId))
            .then((vdata) => ({
              vdata,
              lang: String(t.languageName || t.abbreviate || ''),
              abbr: String(t.abbreviate || t.languageName || ''),
              resNum,
              idx,
            }))
            .catch(() => null)
        );
      });
      const settled = (await Promise.all(jobs)).filter(Boolean) as Array<{
        vdata: any;
        lang: string;
        abbr: string;
        resNum: number;
        idx: number;
      }>;
      const resRank = (r: number) => (r === 2 ? 0 : r === 3 ? 1 : 2);
      settled.sort((a, b) => a.idx - b.idx || resRank(a.resNum) - resRank(b.resNum));
      for (const item of settled) {
        captureMeta(item.vdata);
        for (const cand of extractCandidates(item.vdata, item.resNum)) {
          pushRawStream(cand, item.lang, { audioLang: item.abbr });
        }
      }
    }

    if (rawStreams.length === 0) {
      const fallbackSettled = await Promise.all(
        [2, 3, 1].map((resNum) =>
          fetchCastleVideoClient(secKey, activeId, episodeId, resNum)
            .then((vdata) => ({ vdata, resNum }))
            .catch(() => null)
        )
      );
      for (const item of fallbackSettled) {
        if (!item?.vdata) continue;
        captureMeta(item.vdata);
        for (const cand of extractCandidates(item.vdata, item.resNum)) {
          pushRawStream(cand, 'Original');
        }
      }
    }

    if (rawStreams.length === 0) return null;

    // Sign HLS / subtitle / storyboard URLs through local proxy when server is running
    const toSign: SignProxyItem[] = [];
    rawStreams.forEach((st, idx) => {
      if (st.isM3u8) {
        toSign.push({
          key: `s_${idx}`,
          url: st.rawUrl,
          audioIdx: st.audioIdx,
          audioLang: st.audioLang,
        });
      }
    });
    const rawSubsArr = Array.from(rawSubsMap.values());
    rawSubsArr.forEach((sub, idx) => {
      toSign.push({ key: `sub_${idx}`, url: sub.url, sub: true });
    });
    if (rawStoryboard) {
      rawStoryboard.urls.forEach((u, idx) => {
        toSign.push({ key: `sb_${idx}`, url: u });
      });
    }

    const signedMap = await signProxyUrlsBatch(toSign);
    const subtitles: MovieSubtitleTrack[] = rawSubsArr.map((sub, idx) => ({
      label: sub.label,
      lang: sub.lang,
      url: signedMap.get(`sub_${idx}`) || sub.url,
      isDefault: sub.isDefault,
    }));

    const storyboard: MovieStoryboardData | undefined = rawStoryboard
      ? {
          ...rawStoryboard,
          urls: rawStoryboard.urls.map((u, idx) => signedMap.get(`sb_${idx}`) || u),
        }
      : undefined;

    const streams: MovieServerStream[] = rawStreams.map((st, idx) => {
      const finalUrl = st.isM3u8 ? signedMap.get(`s_${idx}`) || st.rawUrl : st.rawUrl;
      return {
        name: `Direct HD ${idx + 1}`,
        label: st.label,
        quality: st.quality,
        type: st.isM3u8 ? 'hls' : 'direct',
        url: finalUrl,
        ...(subtitles.length > 0 ? { subtitles } : {}),
      };
    });

    const first = streams[0];
    const result = {
      hlsUrl: first.type === 'hls' ? first.url : undefined,
      videoUrl: first.type === 'direct' ? first.url : undefined,
      streams,
      subtitles,
      availableLanguages,
      storyboard,
    };
    if (browserResolveCache.size > 80) browserResolveCache.clear();
    browserResolveCache.set(cacheKey, { value: result, expiresAt: Date.now() + 10 * 60 * 1000 });
    return result;
  };

  try {
    const secKey = await getCastleSecurityKeyClient(false);
    return await runWithKey(secKey);
  } catch {
    try {
      const freshKey = await getCastleSecurityKeyClient(true);
      return await runWithKey(freshKey);
    } catch {
      return null;
    }
  }
}
