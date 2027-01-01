/**
 * MOTHERLAND Global Country Catalog & Feed Region Helpers
 * Pins the 4 interconnected South Asia core hub nations (Bangladesh, India, Pakistan, Nepal)
 * at the top alongside major world countries for account registration and feed personalization.
 */

export interface CountryOption {
  code: string;
  name: string;
  flag: string;
  dialCode: string;
  coreHub?: boolean;
}

export const CORE_HUB_COUNTRIES = ['BD', 'IN', 'PK', 'NP'] as const;

export const COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'BD', name: 'Bangladesh', flag: '🇧🇩', dialCode: '+880', coreHub: true },
  { code: 'IN', name: 'India', flag: '🇮🇳', dialCode: '+91', coreHub: true },
  { code: 'PK', name: 'Pakistan', flag: '🇵🇰', dialCode: '+92', coreHub: true },
  { code: 'NP', name: 'Nepal', flag: '🇳🇵', dialCode: '+977', coreHub: true },
  { code: 'US', name: 'United States', flag: '🇺🇸', dialCode: '+1' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', dialCode: '+44' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪', dialCode: '+971' },
  { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦', dialCode: '+966' },
  { code: 'MY', name: 'Malaysia', flag: '🇲🇾', dialCode: '+60' },
  { code: 'SG', name: 'Singapore', flag: '🇸🇬', dialCode: '+65' },
  { code: 'ID', name: 'Indonesia', flag: '🇮🇩', dialCode: '+62' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦', dialCode: '+1' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺', dialCode: '+61' },
  { code: 'QA', name: 'Qatar', flag: '🇶🇦', dialCode: '+974' },
  { code: 'KW', name: 'Kuwait', flag: '🇰🇼', dialCode: '+965' },
  { code: 'OM', name: 'Oman', flag: '🇴🇲', dialCode: '+968' },
  { code: 'BH', name: 'Bahrain', flag: '🇧🇭', dialCode: '+973' },
  { code: 'LK', name: 'Sri Lanka', flag: '🇱🇰', dialCode: '+94' },
  { code: 'MV', name: 'Maldives', flag: '🇲🇻', dialCode: '+960' },
  { code: 'BT', name: 'Bhutan', flag: '🇧🇹', dialCode: '+975' },
  { code: 'PH', name: 'Philippines', flag: '🇵🇭', dialCode: '+63' },
  { code: 'TH', name: 'Thailand', flag: '🇹🇭', dialCode: '+66' },
  { code: 'VN', name: 'Vietnam', flag: '🇻🇳', dialCode: '+84' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵', dialCode: '+81' },
  { code: 'KR', name: 'South Korea', flag: '🇰🇷', dialCode: '+82' },
  { code: 'CN', name: 'China', flag: '🇨🇳', dialCode: '+86' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪', dialCode: '+49' },
  { code: 'FR', name: 'France', flag: '🇫🇷', dialCode: '+33' },
  { code: 'IT', name: 'Italy', flag: '🇮🇹', dialCode: '+39' },
  { code: 'ES', name: 'Spain', flag: '🇪🇸', dialCode: '+34' },
  { code: 'PT', name: 'Portugal', flag: '🇵🇹', dialCode: '+351' },
  { code: 'NL', name: 'Netherlands', flag: '🇳🇱', dialCode: '+31' },
  { code: 'SE', name: 'Sweden', flag: '🇸🇪', dialCode: '+46' },
  { code: 'TR', name: 'Turkey', flag: '🇹🇷', dialCode: '+90' },
  { code: 'EG', name: 'Egypt', flag: '🇪🇬', dialCode: '+20' },
  { code: 'BR', name: 'Brazil', flag: '🇧🇷', dialCode: '+55' },
  { code: 'MX', name: 'Mexico', flag: '🇲🇽', dialCode: '+52' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬', dialCode: '+234' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦', dialCode: '+27' },
  { code: 'NZ', name: 'New Zealand', flag: '🇳🇿', dialCode: '+64' },
];

const VALID_COUNTRY_CODES = new Set(COUNTRY_OPTIONS.map((c) => c.code));
const USER_COUNTRY_STORAGE_KEY = 'motherland_user_country_v1';
const USER_COUNTRY_MANUAL_KEY = 'motherland_user_country_manual_v1';
export const USER_COUNTRY_CHANGED_EVENT = 'motherland:country-changed';

export function normalizeCountryCode(raw?: string | null, fallback = 'BD'): string {
  const clean = String(raw || '')
    .trim()
    .toUpperCase();
  if (clean && VALID_COUNTRY_CODES.has(clean)) {
    return clean;
  }
  if (/^[A-Z]{2}$/.test(clean)) {
    return clean;
  }
  return fallback;
}

export function getCountryOption(code?: string | null): CountryOption {
  const normalized = normalizeCountryCode(code, 'BD');
  return (
    COUNTRY_OPTIONS.find((c) => c.code === normalized) || {
      code: normalized,
      name: normalized,
      flag: '🌍',
      dialCode: '+1',
    }
  );
}

export function formatPhoneWithDialCode(rawInput: string, countryCode?: string | null): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed || trimmed.includes('@')) return trimmed;
  const opt = getCountryOption(countryCode);
  const dialDigits = opt.dialCode.replace(/\D/g, '');
  let cleaned = trimmed.replace(/[^\d+]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }
  if (cleaned.startsWith('+')) {
    return cleaned;
  }
  if (dialDigits && cleaned.startsWith(dialDigits) && cleaned.length >= dialDigits.length + 7) {
    return `+${cleaned}`;
  }
  // Strip local national trunk '0' when prepending international dial code (e.g. 017... -> +88017...)
  const national = cleaned.replace(/^0+/, '');
  return `${opt.dialCode}${national}`;
}

export function getStoredUserCountry(): string {
  if (typeof window === 'undefined') return 'BD';
  try {
    const direct = localStorage.getItem(USER_COUNTRY_STORAGE_KEY);
    if (direct) return normalizeCountryCode(direct, 'BD');
    const cachedUserRaw = localStorage.getItem('motherland_cached_user_v1');
    if (cachedUserRaw) {
      const parsed = JSON.parse(cachedUserRaw);
      if (parsed?.country) return normalizeCountryCode(parsed.country, 'BD');
    }
  } catch {
    // ignore
  }
  return 'BD';
}

export function hasManualCountrySelection(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(USER_COUNTRY_MANUAL_KEY) === '1';
  } catch {
    return false;
  }
}

export function setStoredUserCountry(code?: string | null, isManual = true): string {
  const normalized = normalizeCountryCode(code, 'BD');
  if (typeof window !== 'undefined') {
    try {
      const prev = localStorage.getItem(USER_COUNTRY_STORAGE_KEY);
      localStorage.setItem(USER_COUNTRY_STORAGE_KEY, normalized);
      if (isManual) {
        localStorage.setItem(USER_COUNTRY_MANUAL_KEY, '1');
      }
      if (prev !== normalized) {
        window.dispatchEvent(
          new CustomEvent(USER_COUNTRY_CHANGED_EVENT, { detail: { country: normalized } })
        );
      }
    } catch {
      // ignore
    }
  }
  return normalized;
}

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Asia/Dhaka': 'BD',
  'Asia/Dacca': 'BD',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Karachi': 'PK',
  'Asia/Kathmandu': 'NP',
  'Asia/Katmandu': 'NP',
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Kuching': 'MY',
  'Asia/Singapore': 'SG',
  'Asia/Jakarta': 'ID',
  'Asia/Makassar': 'ID',
  'Asia/Jayapura': 'ID',
  'Asia/Qatar': 'QA',
  'Asia/Kuwait': 'KW',
  'Asia/Muscat': 'OM',
  'Asia/Bahrain': 'BH',
  'Asia/Colombo': 'LK',
  'Indian/Maldives': 'MV',
  'Asia/Thimphu': 'BT',
  'Asia/Manila': 'PH',
  'Asia/Bangkok': 'TH',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Shanghai': 'CN',
  'Asia/Urumqi': 'CN',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Rome': 'IT',
  'Europe/Madrid': 'ES',
  'Europe/Lisbon': 'PT',
  'Europe/Amsterdam': 'NL',
  'Europe/Stockholm': 'SE',
  'Europe/Istanbul': 'TR',
  'Africa/Cairo': 'EG',
  'Africa/Lagos': 'NG',
  'Africa/Johannesburg': 'ZA',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Sao_Paulo': 'BR',
  'America/Mexico_City': 'MX',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Perth': 'AU',
  'Pacific/Auckland': 'NZ',
};

const LANG_SUBTAG_TO_COUNTRY: Record<string, string> = {
  bn: 'BD',
  hi: 'IN',
  ur: 'PK',
  ne: 'NP',
  si: 'LK',
  dv: 'MV',
  dz: 'BT',
  ms: 'MY',
  id: 'ID',
  tl: 'PH',
  th: 'TH',
  vi: 'VN',
  ja: 'JP',
  ko: 'KR',
  zh: 'CN',
  de: 'DE',
  fr: 'FR',
  it: 'IT',
  es: 'ES',
  pt: 'BR',
  nl: 'NL',
  sv: 'SE',
  tr: 'TR',
  ar: 'SA',
};

export function detectClientCountryCode(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && TIMEZONE_TO_COUNTRY[tz]) {
      return TIMEZONE_TO_COUNTRY[tz];
    }
  } catch {
    // ignore Intl error
  }
  if (typeof navigator !== 'undefined') {
    const langs = Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
    for (const raw of langs) {
      const tag = String(raw || '').trim();
      if (!tag) continue;
      const parts = tag.split(/[-_]/);
      if (parts.length >= 2) {
        const region = parts[parts.length - 1].toUpperCase();
        if (VALID_COUNTRY_CODES.has(region)) return region;
      }
      const primary = parts[0].toLowerCase();
      if (LANG_SUBTAG_TO_COUNTRY[primary]) return LANG_SUBTAG_TO_COUNTRY[primary];
    }
  }
  return getStoredUserCountry();
}

export function syncDetectedCountryIfUnset(detectedCode?: string | null): string {
  if (hasManualCountrySelection()) {
    return getStoredUserCountry();
  }
  const candidate = normalizeCountryCode(detectedCode || detectClientCountryCode(), 'BD');
  return setStoredUserCountry(candidate, false);
}

const LOCALIZED_TOTAL_USERS_LABELS: Record<string, string> = {
  en: 'Total Users',
  bn: 'মোট ব্যবহারকারী',
  hi: 'कुल उपयोगकर्ता',
  ur: 'کل صارفین',
  ne: 'कुल प्रयोगकर्ताहरू',
  ar: 'إجمالي المستخدمين',
  id: 'Total Pengguna',
  ms: 'Jumlah Pengguna',
  ja: '総ユーザー数',
  ko: '전체 사용자',
  'zh-CN': '总用户数',
  'zh-TW': '總用戶數',
  es: 'Total de usuarios',
  fr: 'Utilisateurs totaux',
  de: 'Nutzer gesamt',
  pt: 'Total de usuários',
  tr: 'Toplam Kullanıcı',
  vi: 'Tổng người dùng',
  th: 'ผู้ใช้ทั้งหมด',
};

export function getLocalizedTotalUsersLabel(lang?: string | null): string {
  const clean = String(lang || 'en').trim();
  if (LOCALIZED_TOTAL_USERS_LABELS[clean]) return LOCALIZED_TOTAL_USERS_LABELS[clean];
  const base = clean.split('-')[0].toLowerCase();
  return LOCALIZED_TOTAL_USERS_LABELS[base] || LOCALIZED_TOTAL_USERS_LABELS.en;
}

export function subscribeUserCountryChange(callback: (country: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{ country?: string }>;
    callback(normalizeCountryCode(custom.detail?.country || getStoredUserCountry()));
  };
  window.addEventListener(USER_COUNTRY_CHANGED_EVENT, handler);
  return () => window.removeEventListener(USER_COUNTRY_CHANGED_EVENT, handler);
}

export type CountryFeedTier = 'cjk_98' | 'en_98' | 'global_98';

export interface CountryFeedQuotaProfile {
  code: string;
  tier: CountryFeedTier;
  ownShare: number;
  ruleShare: number;
  isEnglishNation: boolean;
  isCjkNation: boolean;
  englishDeprioritized: boolean;
}

const CJK_95_COUNTRIES = new Set(['CN', 'TW', 'HK', 'JP', 'KR']);
const EN_95_COUNTRIES = new Set(['US', 'GB', 'CA', 'AU', 'NZ']);

export function getCountryFeedQuotaProfile(countryCode?: string | null): CountryFeedQuotaProfile {
  const code = normalizeCountryCode(countryCode, 'BD');
  if (CJK_95_COUNTRIES.has(code)) {
    return {
      code,
      tier: 'cjk_98',
      ownShare: 0.98,
      ruleShare: 0.02,
      isEnglishNation: false,
      isCjkNation: true,
      englishDeprioritized: true,
    };
  }
  if (EN_95_COUNTRIES.has(code)) {
    return {
      code,
      tier: 'en_98',
      ownShare: 0.98,
      ruleShare: 0.02,
      isEnglishNation: true,
      isCjkNation: false,
      englishDeprioritized: false,
    };
  }
  return {
    code,
    tier: 'global_98',
    ownShare: 0.98,
    ruleShare: 0.02,
    isEnglishNation: false,
    isCjkNation: false,
    englishDeprioritized: true,
  };
}

export function getYouTubePopularRegionCode(countryCode?: string | null): string {
  const code = normalizeCountryCode(countryCode, 'BD');
  if (code === 'CN') return 'TW';
  return code;
}

export interface CountryFeedProfile {
  code: string;
  name: string;
  primaryLanguages: string[];
  keywords: string[];
  queries: string[];
  shortsQueries: string[];
}

const COUNTRY_FEED_PROFILES: Record<string, Omit<CountryFeedProfile, 'code' | 'name'>> = {
  BD: {
    primaryLanguages: ['bn'],
    keywords: ['bangladesh', 'bangla', 'bengali', 'dhaka', 'sylhet', 'chattogram', 'chittagong', 'rajshahi', 'khulna', 'coxs bazar', 'sajek', 'tigers', 'natok', 'padma bridge'],
    queries: [
      'Bangladesh trending music coke studio bangla',
      'Bangla natok comedy latest Bangladesh',
      'Dhaka Sylhet Sajek Bandarban travel 4K',
      'Bangladesh cricket Tigers highlights',
      'Bangla street food Dhaka village cooking',
      'Bangladesh tech vlog travel documentary',
    ],
    shortsQueries: [
      'Bangla trending song Bangladesh #shorts',
      'Bangladesh viral comedy natok #shorts',
      'Dhaka street food Bangladesh #shorts',
      'Bangladesh cricket highlights #shorts',
    ],
  },
  IN: {
    primaryLanguages: ['hi', 'bn'],
    keywords: ['india', 'indian', 'hindi', 'bollywood', 'mumbai', 'delhi', 'kolkata', 'bengaluru', 'chennai', 'hyderabad', 'isro', 'ipl', 'tollywood', 'bharat', 'punjab'],
    queries: [
      'India trending Hindi Bollywood song latest',
      'India street food travel Mumbai Delhi 4K',
      'Kolkata Bengali vlog music food India',
      'India cricket highlights ISRO science',
      'Hindi comedy vlog entertainment India',
      'Indian Himalayas travel music 4K',
    ],
    shortsQueries: [
      'Hindi Bollywood trending reel India #shorts',
      'Indian street food viral #shorts',
      'Kolkata Bengali viral clip #shorts',
      'India cricket moments #shorts',
    ],
  },
  PK: {
    primaryLanguages: ['ur'],
    keywords: ['pakistan', 'pakistani', 'urdu', 'lahore', 'karachi', 'islamabad', 'rawalpindi', 'peshawar', 'hunza', 'skardu', 'pasoori', 'coke studio', 'babar azam', 'qawwali', 'lollywood'],
    queries: [
      'Pakistan trending Coke Studio Urdu song',
      'Pakistani street food Lahore Karachi 4K',
      'Pakistan Northern Areas Hunza Skardu 4K',
      'Pakistan cricket highlights thriller',
      'Urdu vlog Pakistani travel food music',
    ],
    shortsQueries: [
      'Pakistan trending Urdu song #shorts',
      'Lahore Karachi street food #shorts',
      'Pakistan cricket moments #shorts',
      'Urdu comedy viral Pakistan #shorts',
    ],
  },
  NP: {
    primaryLanguages: ['ne'],
    keywords: ['nepal', 'nepali', 'nepalese', 'kathmandu', 'pokhara', 'himalayas', 'everest', 'annapurna', 'lumbini', 'chitwan'],
    queries: [
      'Nepal trending Nepali song Kathmandu Pokhara 4K',
      'Nepal Himalayas trekking travel vlog Nepali',
      'Nepali street food culture music',
      'Nepali comedy vlog lifestyle Kathmandu',
    ],
    shortsQueries: [
      'Nepal Himalayas scenic vlog #shorts',
      'Nepali trending song #shorts',
      'Kathmandu Pokhara Nepal #shorts',
    ],
  },
  CN: {
    primaryLanguages: ['zh'],
    keywords: ['china', 'chinese', 'mandarin', 'beijing', 'shanghai', 'guangzhou', 'chengdu', 'shenzhen', 'chongqing', '中文', '中国', '华语', '美食', '音乐'],
    queries: [
      '中文 热门 音乐 旅行 美食 4K',
      '中国 风景 纪录片 街头美食',
      '华语 流行 歌曲 现场 4K',
      '中国 城市 建筑 科技 vlog',
      '中文 搞笑 创意 生活 日常',
    ],
    shortsQueries: [
      '中文 热门 短视频 #shorts',
      '中国 美食 风景 #shorts',
      '华语 音乐 片段 #shorts',
    ],
  },
  JP: {
    primaryLanguages: ['ja'],
    keywords: ['japan', 'japanese', 'tokyo', 'osaka', 'kyoto', 'hokkaido', 'nippon', 'shinkansen', '日本', '東京', '大阪', '京都'],
    queries: [
      '日本 トレンド 音楽 ライブ 4K',
      '東京 京都 大阪 グルメ 旅行 vlog',
      '日本の風景 自然 ドキュメンタリー 4K',
      '日本 テクノロジー エンタメ 人気動画',
      '和食 ラーメン ストリートフード 日本',
    ],
    shortsQueries: [
      '日本 トレンド ショート #shorts',
      '東京 グルメ 旅行 #shorts',
      '日本語 人気 切り抜き #shorts',
    ],
  },
  KR: {
    primaryLanguages: ['ko'],
    keywords: ['korea', 'korean', 'seoul', 'busan', 'kpop', 'k-pop', 'kdrama', '한국', '서울', '부산', '케이팝'],
    queries: [
      '한국 인기 음악 K-POP 라이브 4K',
      '서울 부산 한국 맛집 여행 브이로그',
      '한국 예능 코미디 인기 동영상',
      '한국 길거리 음식 요리 레시피 4K',
      '대한민국 자연 풍경 다큐 4K',
    ],
    shortsQueries: [
      '한국 인기 쇼츠 #shorts',
      '서울 맛집 브이로그 #shorts',
      '케이팝 댄스 쇼츠 #shorts',
    ],
  },
  US: {
    primaryLanguages: ['en'],
    keywords: ['usa', 'united states', 'america', 'american', 'new york', 'los angeles', 'california', 'miami', 'nba', 'nfl', 'silicon valley'],
    queries: [
      'United States trending music tech vlog 4K',
      'New York California travel street food 4K',
      'America science space documentary NBA NFL',
      'USA comedy entertainment podcast highlights',
    ],
    shortsQueries: ['USA viral comedy tech #shorts', 'New York California street food #shorts'],
  },
  GB: {
    primaryLanguages: ['en'],
    keywords: ['uk', 'united kingdom', 'london', 'britain', 'british', 'manchester', 'premier league', 'england', 'scotland'],
    queries: [
      'United Kingdom London travel music premier league',
      'British comedy documentary BBC Earth science 4K',
      'London UK street food scenic tour',
    ],
    shortsQueries: ['London UK viral highlights #shorts', 'British comedy football #shorts'],
  },
  CA: {
    primaryLanguages: ['en', 'fr'],
    keywords: ['canada', 'canadian', 'toronto', 'vancouver', 'montreal', 'banff', 'ottawa'],
    queries: ['Canada Toronto Vancouver Banff travel music 4K', 'Canadian street food nature hockey vlog'],
    shortsQueries: ['Canada viral scenic food #shorts'],
  },
  AU: {
    primaryLanguages: ['en'],
    keywords: ['australia', 'australian', 'sydney', 'melbourne', 'brisbane', 'perth'],
    queries: ['Australia Sydney Melbourne travel wildlife surf 4K', 'Australian comedy food vlog'],
    shortsQueries: ['Australia Sydney wildlife surf #shorts'],
  },
  NZ: {
    primaryLanguages: ['en'],
    keywords: ['new zealand', 'auckland', 'wellington', 'queenstown', 'kiwi'],
    queries: ['New Zealand Queenstown Auckland scenic travel 4K', 'New Zealand culture food vlog'],
    shortsQueries: ['New Zealand scenic nature #shorts'],
  },
  DE: {
    primaryLanguages: ['de'],
    keywords: ['germany', 'german', 'berlin', 'munich', 'hamburg', 'deutsch', 'deutschland'],
    queries: [
      'Deutschland Trends Musik Dokumentation 4K',
      'Berlin München Reisen Essen Deutsch vlog',
      'Deutsche Technik Wissenschaft Comedy',
    ],
    shortsQueries: ['Deutschland viral Deutsch #shorts', 'Berlin München #shorts'],
  },
  FR: {
    primaryLanguages: ['fr'],
    keywords: ['france', 'french', 'paris', 'lyon', 'marseille', 'français'],
    queries: [
      'France tendances musique voyage Paris 4K',
      'Cuisine française gastronomie documentaire',
      'Humour français divertissement vlog',
    ],
    shortsQueries: ['France humour Paris #shorts', 'Musique française #shorts'],
  },
  IT: {
    primaryLanguages: ['it'],
    keywords: ['italy', 'italian', 'rome', 'milan', 'venice', 'naples', 'italia', 'italiano'],
    queries: [
      'Italia tendenze musica cucina italiana 4K',
      'Roma Milano Venezia viaggio documentario',
    ],
    shortsQueries: ['Italia cucina viaggio #shorts'],
  },
  ES: {
    primaryLanguages: ['es'],
    keywords: ['spain', 'spanish', 'madrid', 'barcelona', 'españa', 'español'],
    queries: [
      'España tendencias música viajes cocina 4K',
      'Madrid Barcelona gastronomía cultura español',
    ],
    shortsQueries: ['España viral español #shorts'],
  },
  PT: {
    primaryLanguages: ['pt'],
    keywords: ['portugal', 'portuguese', 'lisbon', 'porto', 'português'],
    queries: ['Portugal Lisboa Porto música viagens gastronomia 4K'],
    shortsQueries: ['Portugal viagem música #shorts'],
  },
  BR: {
    primaryLanguages: ['pt'],
    keywords: ['brazil', 'brazilian', 'brasil', 'rio', 'sao paulo', 'português', 'futebol'],
    queries: [
      'Brasil música sertanejo futebol viagem 4K',
      'Rio de Janeiro São Paulo comida de rua vlog',
    ],
    shortsQueries: ['Brasil viral comédia música #shorts'],
  },
  MX: {
    primaryLanguages: ['es'],
    keywords: ['mexico', 'mexican', 'méxico', 'cdmx', 'guadalajara', 'tacos'],
    queries: ['México música comida callejera viajes 4K', 'Ciudad de México cultura español vlog'],
    shortsQueries: ['México comida música #shorts'],
  },
  NL: {
    primaryLanguages: ['nl'],
    keywords: ['netherlands', 'dutch', 'amsterdam', 'rotterdam', 'nederland', 'nederlands'],
    queries: ['Nederland Amsterdam reizen muziek technologie 4K'],
    shortsQueries: ['Nederland Amsterdam #shorts'],
  },
  SE: {
    primaryLanguages: ['sv'],
    keywords: ['sweden', 'swedish', 'stockholm', 'sverige', 'svenska'],
    queries: ['Sverige Stockholm natur musik teknik vlog 4K'],
    shortsQueries: ['Sverige Stockholm #shorts'],
  },
  TR: {
    primaryLanguages: ['tr'],
    keywords: ['turkey', 'turkish', 'istanbul', 'ankara', 'türkiye', 'türkçe'],
    queries: [
      'Türkiye trend müzik İstanbul yemek turu 4K',
      'Türkçe belgesel seyahat kültür vlog',
    ],
    shortsQueries: ['Türkiye İstanbul yemek #shorts', 'Türkçe trend #shorts'],
  },
  SA: {
    primaryLanguages: ['ar'],
    keywords: ['saudi', 'riyadh', 'jeddah', 'makkah', 'madinah', 'السعودية', 'الرياض'],
    queries: [
      'السعودية الرياض جدة سياحة ثقافة 4K',
      'أغاني عربية وثائقي طبخ عربي',
    ],
    shortsQueries: ['السعودية الرياض ترند #shorts'],
  },
  EG: {
    primaryLanguages: ['ar'],
    keywords: ['egypt', 'egyptian', 'cairo', 'alexandria', 'مصر', 'القاهرة'],
    queries: [
      'مصر القاهرة ترند موسيقى أكل شارع 4K',
      'تاريخ مصر سياحة وثائقي عربي',
    ],
    shortsQueries: ['مصر القاهرة ترند #shorts'],
  },
  AE: {
    primaryLanguages: ['ar'],
    keywords: ['dubai', 'uae', 'abu dhabi', 'emirates', 'sharjah', 'دبي', 'الإمارات'],
    queries: ['Dubai UAE دبي الإمارات skyline travel street food 4K'],
    shortsQueries: ['Dubai UAE دبي #shorts'],
  },
  QA: {
    primaryLanguages: ['ar'],
    keywords: ['qatar', 'doha', 'قطر', 'الدوحة'],
    queries: ['Qatar Doha قطر الدوحة travel culture food 4K'],
    shortsQueries: ['Qatar Doha قطر #shorts'],
  },
  KW: {
    primaryLanguages: ['ar'],
    keywords: ['kuwait', 'الكويت'],
    queries: ['Kuwait الكويت food city culture vlog 4K'],
    shortsQueries: ['Kuwait الكويت #shorts'],
  },
  OM: {
    primaryLanguages: ['ar'],
    keywords: ['oman', 'muscat', 'عمان', 'مسقط'],
    queries: ['Oman Muscat عمان مسقط nature mountains travel 4K'],
    shortsQueries: ['Oman Muscat عمان #shorts'],
  },
  BH: {
    primaryLanguages: ['ar'],
    keywords: ['bahrain', 'manama', 'البحرين'],
    queries: ['Bahrain Manama البحرين food culture travel 4K'],
    shortsQueries: ['Bahrain البحرين #shorts'],
  },
  TH: {
    primaryLanguages: ['th'],
    keywords: ['thailand', 'thai', 'bangkok', 'phuket', 'chiang mai', 'ไทย', 'กรุงเทพ'],
    queries: [
      'ประเทศไทย กรุงเทพ อาหารริมทาง ท่องเที่ยว 4K',
      'เพลงไทย ยอดนิยม ท่องเที่ยว 4K',
    ],
    shortsQueries: ['ประเทศไทย อาหาร ท่องเที่ยว #shorts'],
  },
  VN: {
    primaryLanguages: ['vi'],
    keywords: ['vietnam', 'vietnamese', 'hanoi', 'saigon', 'ho chi minh', 'việt nam', 'tiếng việt'],
    queries: [
      'Việt Nam âm nhạc ẩm thực đường phố du lịch 4K',
      'Hà Nội Sài Gòn du lịch văn hóa Việt',
    ],
    shortsQueries: ['Việt Nam ẩm thực du lịch #shorts'],
  },
  ID: {
    primaryLanguages: ['id'],
    keywords: ['indonesia', 'indonesian', 'jakarta', 'bali', 'surabaya', 'bandung', 'musik indonesia'],
    queries: [
      'Indonesia trending musik kuliner jalanan Jakarta Bali 4K',
      'Indonesia wisata alam budaya vlog',
    ],
    shortsQueries: ['Indonesia Bali kuliner #shorts', 'Indonesia viral #shorts'],
  },
  MY: {
    primaryLanguages: ['ms'],
    keywords: ['malaysia', 'kuala lumpur', 'penang', 'malaysian', 'melayu'],
    queries: ['Malaysia Kuala Lumpur Penang street food travel Melayu 4K'],
    shortsQueries: ['Malaysia Kuala Lumpur viral #shorts'],
  },
  SG: {
    primaryLanguages: ['en', 'zh', 'ms'],
    keywords: ['singapore', 'marina bay', 'hawker'],
    queries: ['Singapore Marina Bay hawker food travel tech 4K'],
    shortsQueries: ['Singapore food travel #shorts'],
  },
  PH: {
    primaryLanguages: ['tl', 'en'],
    keywords: ['philippines', 'filipino', 'tagalog', 'manila', 'cebu', 'pinoy'],
    queries: ['Philippines Manila Cebu OPM music street food Tagalog vlog 4K'],
    shortsQueries: ['Philippines Pinoy food music #shorts'],
  },
  LK: {
    primaryLanguages: ['si'],
    keywords: ['sri lanka', 'sinhala', 'colombo', 'kandy', 'galle'],
    queries: ['Sri Lanka Colombo Kandy scenic travel Sinhala music food 4K'],
    shortsQueries: ['Sri Lanka scenic food #shorts'],
  },
  MV: {
    primaryLanguages: ['dv', 'en'],
    keywords: ['maldives', 'male', 'maldivian'],
    queries: ['Maldives islands ocean coral resort culture 4K'],
    shortsQueries: ['Maldives ocean island #shorts'],
  },
  BT: {
    primaryLanguages: ['dz', 'en'],
    keywords: ['bhutan', 'thimphu', 'paro'],
    queries: ['Bhutan Himalayas Thimphu Paro monasteries travel 4K'],
    shortsQueries: ['Bhutan Himalayas scenic #shorts'],
  },
  NG: {
    primaryLanguages: ['en'],
    keywords: ['nigeria', 'nigerian', 'lagos', 'abuja', 'afrobeats', 'naija'],
    queries: ['Nigeria Lagos Afrobeats music comedy street food 4K'],
    shortsQueries: ['Nigeria Lagos Afrobeats #shorts'],
  },
  ZA: {
    primaryLanguages: ['en'],
    keywords: ['south africa', 'cape town', 'johannesburg', 'safari', 'amapiano'],
    queries: ['South Africa Cape Town wildlife safari amapiano music 4K'],
    shortsQueries: ['South Africa Cape Town #shorts'],
  },
};

export function getCountryFeedProfile(countryCode?: string | null): CountryFeedProfile {
  const opt = getCountryOption(countryCode);
  const preset = COUNTRY_FEED_PROFILES[opt.code];
  if (preset) {
    return {
      code: opt.code,
      name: opt.name,
      ...preset,
    };
  }
  const lowerName = opt.name.toLowerCase();
  return {
    code: opt.code,
    name: opt.name,
    primaryLanguages: ['global'],
    keywords: [lowerName, opt.code.toLowerCase()],
    queries: [`${opt.name} trending music travel culture 4K`, `${opt.name} street food vlog`],
    shortsQueries: [`${opt.name} trending viral #shorts`],
  };
}

/**
 * Exact Priority Waterfall (98% Own Country + 2% Regional Rule):
 * 1st (98%): User's Selected Country (including diaspora abroad)
 * 2nd: India (IN)
 * 3rd: Pakistan (PK)
 * 4th: Bangladesh (BD)
 * 5th: Nepal (NP)
 */
export function getCountryPriorityOrder(selectedCountry?: string | null): string[] {
  const selected = normalizeCountryCode(selectedCountry, 'BD');
  return Array.from(new Set([selected, 'IN', 'PK', 'BD', 'NP']));
}

export function inferCountryFromAudioLanguage(rawLang?: string | null): string | undefined {
  const clean = String(rawLang || '').trim().toLowerCase();
  if (!clean) return undefined;
  const parts = clean.split(/[-_]/);
  const lang = parts[0];
  const region = parts[1]?.toUpperCase();
  if (region && /^[A-Z]{2}$/.test(region)) {
    return region;
  }
  if (lang === 'bn') return 'BD';
  if (lang === 'hi') return 'IN';
  if (lang === 'ur') return 'PK';
  if (lang === 'ne') return 'NP';
  if (lang === 'si') return 'LK';
  if (lang === 'dv') return 'MV';
  if (lang === 'dz') return 'BT';
  if (lang === 'ms') return 'MY';
  if (lang === 'id') return 'ID';
  if (lang === 'tl' || lang === 'fil') return 'PH';
  if (lang === 'ja') return 'JP';
  if (lang === 'ko') return 'KR';
  if (lang === 'zh') return 'CN';
  if (lang === 'vi') return 'VN';
  if (lang === 'th') return 'TH';
  if (lang === 'ar') return 'SA';
  if (lang === 'tr') return 'TR';
  if (lang === 'fr') return 'FR';
  if (lang === 'de') return 'DE';
  if (lang === 'es') return 'ES';
  if (lang === 'pt') return 'BR';
  if (lang === 'it') return 'IT';
  if (lang === 'nl') return 'NL';
  if (lang === 'sv') return 'SE';
  return undefined;
}

const INDIA_TEXT_KEYWORDS = [
  'india', 'indian', 'hindi', 'bollywood', 'mumbai', 'delhi', 'kolkata',
  'bengaluru', 'bangalore', 'chennai', 'hyderabad', 'punjab', 'isro', 'ipl', 'tollywood', 'bharat',
];
const BANGLADESH_TEXT_KEYWORDS = [
  'bangladesh', 'bangla', 'bengali', 'dhaka', 'sylhet', 'chattogram',
  'chittagong', 'rajshahi', 'khulna', 'coxs bazar', 'sajek', 'tigers', 'natok', 'padma bridge',
  'প্রবাসী', 'probashi', 'বাংলাদেশি', 'বিদেশ',
];
const PAKISTAN_TEXT_KEYWORDS = [
  'pakistan', 'pakistani', 'urdu', 'lahore', 'karachi', 'islamabad',
  'rawalpindi', 'peshawar', 'hunza', 'skardu', 'pasoori', 'qawwali', 'lollywood', 'ary digital', 'hum tv', 'har pal geo',
  'overseas pakistani',
];
const NEPAL_TEXT_KEYWORDS = [
  'nepal', 'nepali', 'nepalese', 'kathmandu', 'pokhara', 'himalayas', 'everest', 'annapurna', 'lumbini', 'chitwan',
  'nepali abroad', 'bidesh',
];

const COUNTRY_DIASPORA_QUERIES: Record<string, string[]> = {
  BD: [
    'প্রবাসী বাংলাদেশি ব্লগ সৌদি দুবাই মালয়েশিয়া বাংলা',
    'bangladeshi probashi life dubai saudi italy uk usa bangla vlog',
    'বাংলাদেশি প্রবাসী শ্রমিক গল্প জীবন বাংলা ব্লগ',
    'bangladeshi expat food travel work abroad bangla',
  ],
  IN: [
    'indian expat nri life dubai usa uk canada hindi vlog',
    'indians working abroad lifestyle travel hindi vlog',
  ],
  PK: [
    'overseas pakistani life dubai saudi uk usa urdu vlog',
    'pakistani expat workers travel abroad urdu',
  ],
  NP: [
    'nepali abroad life dubai japan korea australia nepali vlog',
    'nepali bidesh worker story travel vlog nepali',
  ],
  PH: [
    'ofw filipino abroad dubai singapore europe vlog tagalog',
    'pinoy expat life working abroad vlog',
  ],
  ID: [
    'tki pekerja indonesia luar negeri hongkong taiwan saudi vlog',
    'orang indonesia tinggal di luar negeri vlog',
  ],
  VN: ['nguoi viet o nuoc ngoai cuoc song nhat han my vlog'],
  TH: ['คนไทยในต่างแดน ชีวิตในต่างประเทศ vlog'],
  JP: ['海外在住 日本人 vlog 生活 ルーティン'],
  KR: ['해외살이 한국인 브이로그 일상'],
  CN: ['海外华人 留学生 国外生活 vlog 中文'],
  LK: ['sri lankan abroad dubai uk australia sinhala vlog'],
};

const DIASPORA_KEYWORDS_BY_COUNTRY: Record<string, string[]> = {
  BD: ['প্রবাসী', 'probashi', 'bangladeshi abroad', 'বাংলাদেশি', 'bidesh bangla', 'dubai bangla', 'saudi bangla', 'malaysia bangla', 'italy bangla', 'singapore bangla', 'uk bangla', 'usa bangla'],
  IN: ['nri', 'indian abroad', 'indians abroad', 'indian expat', 'desi in dubai', 'desi in uk', 'desi in usa', 'desi in canada'],
  PK: ['overseas pakistani', 'pakistani abroad', 'pakistani in dubai', 'pakistani in saudi', 'pakistani in uk'],
  NP: ['nepali abroad', 'bidesh nepali', 'nepali in dubai', 'nepali in japan', 'nepali in korea'],
  PH: ['ofw', 'pinoy abroad', 'filipino abroad'],
  ID: ['tki', 'bmi', 'indonesia di luar negeri'],
  CN: ['海外华人', '留学生', '国外生活'],
  JP: ['海外在住', '日本人'],
  KR: ['해외살이', '해외생활'],
};

const DISTINCTIVE_HOME_LANGS = new Set([
  'bn', 'hi', 'ur', 'ne', 'ja', 'ko', 'th', 'vi', 'si', 'dv', 'dz', 'tl', 'id', 'ms', 'zh', 'tr', 'nl', 'sv', 'it',
]);

export function getCountryDiasporaQueries(countryCode?: string | null, isShorts = false): string[] {
  const code = normalizeCountryCode(countryCode, 'BD');
  const prof = getCountryFeedProfile(code);
  const preset = COUNTRY_DIASPORA_QUERIES[code] || [
    `${prof.name} expat living working abroad vlog`,
    `${prof.name} diaspora community abroad life vlog`,
  ];
  return preset.map((q) => (isShorts && !q.includes('#shorts') ? `${q} #shorts` : q));
}

function matchesKeywordList(hayLower: string, keywords: string[]): boolean {
  for (const kw of keywords) {
    if (!kw) continue;
    if (kw.length <= 3 && /^[a-z0-9]+$/i.test(kw)) {
      if (new RegExp(`\\b${kw}\\b`, 'i').test(hayLower)) return true;
    } else if (hayLower.includes(kw.toLowerCase())) {
      return true;
    }
  }
  return false;
}

export type FeedCountryRuleBucket = 'own' | 'in' | 'bd' | 'pk' | 'np' | 'other_non_en' | 'en_global';

export function classifyFeedItemCountryBucket(options: {
  selectedCountry?: string | null;
  itemCountryCode?: string | null;
  language?: string;
  text?: string;
  source?: string;
}): FeedCountryRuleBucket {
  const activeCountry = normalizeCountryCode(options.selectedCountry, 'BD');
  const activeProfile = getCountryFeedProfile(activeCountry);
  const quota = getCountryFeedQuotaProfile(activeCountry);
  const itemCountry = options.itemCountryCode
    ? normalizeCountryCode(options.itemCountryCode, '')
    : '';
  const lang = String(options.language || 'global').toLowerCase();
  const hayLower = String(options.text || '').toLowerCase();

  // Helper to check explicit regional matches (including diaspora abroad)
  const isNepalMatch =
    itemCountry === 'NP' ||
    lang === 'ne' ||
    ((!itemCountry || itemCountry === 'NP') && matchesKeywordList(hayLower, NEPAL_TEXT_KEYWORDS)) ||
    matchesKeywordList(hayLower, DIASPORA_KEYWORDS_BY_COUNTRY.NP);
  const isBangladeshMatch =
    itemCountry === 'BD' ||
    (lang === 'bn' && itemCountry !== 'IN') ||
    ((!itemCountry || itemCountry === 'BD') && matchesKeywordList(hayLower, BANGLADESH_TEXT_KEYWORDS)) ||
    matchesKeywordList(hayLower, DIASPORA_KEYWORDS_BY_COUNTRY.BD);
  const isIndiaMatch =
    itemCountry === 'IN' ||
    lang === 'hi' ||
    ((!itemCountry || itemCountry === 'IN') && matchesKeywordList(hayLower, INDIA_TEXT_KEYWORDS)) ||
    matchesKeywordList(hayLower, DIASPORA_KEYWORDS_BY_COUNTRY.IN);
  const isPakistanMatch =
    itemCountry === 'PK' ||
    lang === 'ur' ||
    ((!itemCountry || itemCountry === 'PK') && matchesKeywordList(hayLower, PAKISTAN_TEXT_KEYWORDS)) ||
    matchesKeywordList(hayLower, DIASPORA_KEYWORDS_BY_COUNTRY.PK);

  // Selected Country check (including diaspora/expat creators filming abroad in their home language)
  const matchesSelectedLang = activeProfile.primaryLanguages.includes(lang);
  const diasporaKeywords = DIASPORA_KEYWORDS_BY_COUNTRY[activeCountry] || [];
  const matchesDiaspora =
    (diasporaKeywords.length > 0 && matchesKeywordList(hayLower, diasporaKeywords)) ||
    (DISTINCTIVE_HOME_LANGS.has(lang) &&
      matchesSelectedLang &&
      !(activeCountry === 'BD' && itemCountry === 'IN') &&
      !(activeCountry === 'IN' && itemCountry === 'BD'));
  const isChinaOrTwHkForCn =
    activeCountry === 'CN' && (itemCountry === 'CN' || itemCountry === 'TW' || itemCountry === 'HK' || lang === 'zh');

  if (
    itemCountry === activeCountry ||
    isChinaOrTwHkForCn ||
    matchesDiaspora ||
    ((!itemCountry || itemCountry === activeCountry) &&
      (matchesSelectedLang || matchesKeywordList(hayLower, activeProfile.keywords)))
  ) {
    // If active country is English nation, keep explicit IN/BD/PK/NP stories in their respective buckets unless origin is activeCountry
    if (quota.isEnglishNation && itemCountry !== activeCountry && !matchesDiaspora) {
      if (isIndiaMatch) return 'in';
      if (isBangladeshMatch) return 'bd';
      if (isPakistanMatch) return 'pk';
      if (isNepalMatch) return 'np';
    }
    return 'own';
  }

  // English-nation rule: generic English content counts toward 'own' (98%)
  if (quota.isEnglishNation && lang === 'en' && !isIndiaMatch && !isBangladeshMatch && !isPakistanMatch && !isNepalMatch && (!itemCountry || EN_95_COUNTRIES.has(itemCountry))) {
    return 'own';
  }

  // Rule Waterfall (2%): India -> Pakistan -> Bangladesh -> Nepal
  if (activeCountry !== 'IN' && isIndiaMatch) return 'in';
  if (activeCountry !== 'PK' && isPakistanMatch) return 'pk';
  if (activeCountry !== 'BD' && isBangladeshMatch) return 'bd';
  if (activeCountry !== 'NP' && isNepalMatch) return 'np';

  if (lang === 'en') {
    return 'en_global';
  }
  return 'other_non_en';
}

export function computeCountryAndHubScore(options: {
  selectedCountry?: string | null;
  itemCountryCode?: string | null;
  language?: string;
  text?: string;
  source?: string;
  scale?: 'standard' | 'social';
}): number {
  const source = String(options.source || '').toLowerCase();
  const isSocial = options.scale === 'social';
  const activeCountry = normalizeCountryCode(options.selectedCountry, 'BD');
  const quota = getCountryFeedQuotaProfile(activeCountry);

  // Keep Bilibili untouched so its native discovery stays natural (except if user specifically selected CN)
  if (source === 'bilibili' && isSocial && activeCountry !== 'CN') {
    return 0;
  }

  const lang = String(options.language || 'global').toLowerCase();
  const bucket = classifyFeedItemCountryBucket(options);

  // Selected Country (incl. diaspora abroad) strictly owns 98% tier priority
  if (bucket === 'own') {
    if (quota.ownShare >= 0.98) return isSocial ? 220 : 120;
    if (quota.ownShare >= 0.90) return isSocial ? 180 : 96;
    return isSocial ? 145 : 70;
  }

  // 2% Regional Waterfall: India -> Pakistan -> Bangladesh -> Nepal
  if (bucket === 'in') return isSocial ? 88 : 40;
  if (bucket === 'pk') return isSocial ? 64 : 28;
  if (bucket === 'bd') return isSocial ? 42 : 18;
  if (bucket === 'np') return isSocial ? 28 : 12;

  // Suppress non-Bilibili Chinese when user did NOT pick CN/TW/HK
  if (lang === 'zh' && source !== 'bilibili' && !CJK_95_COUNTRIES.has(activeCountry)) {
    return isSocial ? -35 : -45;
  }

  // English videos get lower importance when a non-English country is selected
  if (bucket === 'en_global') {
    if (quota.englishDeprioritized) {
      return isSocial ? -12 : -18;
    }
    return isSocial ? 10 : 4;
  }

  return isSocial ? 8 : 4;
}

export interface CountryQuotaCandidate<T> {
  item: T;
  id: string;
  categoryId?: string;
  creatorId?: string;
  score: number;
  countryCode?: string;
  language?: string;
  text?: string;
  source?: string;
}

/**
 * Enforces the universal 98% / 2% Country Feed Quota Rule across the entire app (except Bilibili):
 * - 98% Selected Country (including creators living abroad filming in their home language/identity)
 * - 2% Regional Waterfall: India -> Pakistan -> Bangladesh -> Nepal -> non-English global -> English (lowest priority)
 */
export function distributeFeedByCountryRule<T>(
  candidates: CountryQuotaCandidate<T>[],
  options: {
    selectedCountry?: string | null;
    limit?: number;
    page?: number;
    minCreatorGap?: number;
  } = {}
): T[] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const activeCountry = normalizeCountryCode(options.selectedCountry, 'BD');
  const quota = getCountryFeedQuotaProfile(activeCountry);
  const limit = Math.min(options.limit ?? candidates.length, candidates.length);
  if (limit <= 0) return [];
  const page = Math.max(1, options.page || 1);
  const minCreatorGap = options.minCreatorGap ?? 2;

  // Dedupe keeping highest score
  const byId = new Map<string, CountryQuotaCandidate<T>>();
  for (const c of candidates) {
    const prev = byId.get(c.id);
    if (!prev || c.score > prev.score) {
      byId.set(c.id, c);
    }
  }

  const sortedAll = Array.from(byId.values()).sort((a, b) => b.score - a.score);

  const buckets: Record<FeedCountryRuleBucket, CountryQuotaCandidate<T>[]> = {
    own: [],
    in: [],
    bd: [],
    pk: [],
    np: [],
    other_non_en: [],
    en_global: [],
  };

  for (const cand of sortedAll) {
    const bucket = classifyFeedItemCountryBucket({
      selectedCountry: activeCountry,
      itemCountryCode: cand.countryCode,
      language: cand.language,
      text: cand.text,
      source: cand.source,
    });
    buckets[bucket].push(cand);
  }

  // Exact Bresenham quota across pages so 98% own / 2% regional holds accurately across scroll
  const ownCumulativeQuota =
    Math.round(page * limit * quota.ownShare) - Math.round((page - 1) * limit * quota.ownShare);
  const ownTarget = Math.min(limit, Math.max(1, ownCumulativeQuota), buckets.own.length);
  const restTarget = Math.max(0, limit - ownTarget);

  const pickWithDiversity = (
    pool: CountryQuotaCandidate<T>[],
    count: number,
    recentCats: string[],
    recentCreators: string[]
  ): CountryQuotaCandidate<T>[] => {
    const taken: CountryQuotaCandidate<T>[] = [];
    const localPool = [...pool];
    while (taken.length < count && localPool.length > 0) {
      let pickIdx = -1;
      const scanLimit = Math.min(localPool.length, 24);
      for (let i = 0; i < scanLimit; i++) {
        const c = localPool[i];
        const catRepeat = c.categoryId && recentCats.slice(-1).includes(c.categoryId);
        const creatorRepeat = c.creatorId && recentCreators.slice(-minCreatorGap).includes(c.creatorId);
        if (!catRepeat && !creatorRepeat) {
          pickIdx = i;
          break;
        }
      }
      if (pickIdx === -1) {
        for (let i = 0; i < scanLimit; i++) {
          const c = localPool[i];
          if (!c.categoryId || !recentCats.slice(-1).includes(c.categoryId)) {
            pickIdx = i;
            break;
          }
        }
      }
      if (pickIdx === -1) pickIdx = 0;
      const [picked] = localPool.splice(pickIdx, 1);
      taken.push(picked);
      if (picked.categoryId) recentCats.push(picked.categoryId);
      if (picked.creatorId) recentCreators.push(picked.creatorId);
    }
    return taken;
  };

  const recentCats: string[] = [];
  const recentCreators: string[] = [];
  const chosenOwn = pickWithDiversity(buckets.own, ownTarget, recentCats, recentCreators);
  const chosenOwnIds = new Set(chosenOwn.map((c) => c.id));
  const remainingOwn = buckets.own.filter((c) => !chosenOwnIds.has(c.id));

  // Allocate 2% `restTarget` across the rule waterfall: India -> Pakistan -> Bangladesh -> Nepal -> Non-English -> English
  const ruleOrder: Array<{ key: Exclude<FeedCountryRuleBucket, 'own'>; weight: number }> = (
    [
      { key: 'in', weight: 0.44 },
      { key: 'pk', weight: 0.26 },
      { key: 'bd', weight: 0.18 },
      { key: 'np', weight: 0.08 },
      { key: 'other_non_en', weight: 0.04 },
      { key: 'en_global', weight: 0.0 },
    ] as Array<{ key: Exclude<FeedCountryRuleBucket, 'own'>; weight: number }>
  ).filter((entry) => entry.key.toUpperCase() !== activeCountry);

  const chosenRest: CountryQuotaCandidate<T>[] = [];
  const takenIds = new Set<string>(chosenOwnIds);

  if (restTarget > 0) {
    // Rotate head preference gently by page so small rest slots (e.g. 1 slot on 95%/90%) still visit IN -> BD -> PK -> NP
    const nonEmptyHubs = ruleOrder.filter((r) => buckets[r.key].length > 0 && r.key !== 'en_global');
    const ruleCursors = new Map<string, number>();
    ruleOrder.forEach((r) => ruleCursors.set(r.key, 0));

    // Step 1: Weighted slots prioritizing IN -> BD -> PK -> NP -> other_non_en
    const targetCounts = new Map<string, number>();
    let assigned = 0;
    for (const r of ruleOrder) {
      if (r.weight <= 0 || buckets[r.key].length === 0) continue;
      const want = Math.min(buckets[r.key].length, Math.floor(restTarget * r.weight));
      if (want > 0) {
        targetCounts.set(r.key, want);
        assigned += want;
      }
    }

    // Step 2: Assign remaining rest slots strictly in IN -> BD -> PK -> NP -> other_non_en priority order (rotated by page-1 when restTarget===1)
    let rotOffset = restTarget === 1 && nonEmptyHubs.length > 0 ? (page - 1) % Math.min(nonEmptyHubs.length, 4) : 0;
    let safety = 0;
    while (assigned < restTarget && safety < 60) {
      safety++;
      let progressed = false;
      for (let i = 0; i < ruleOrder.length && assigned < restTarget; i++) {
        const idx = restTarget === 1 && nonEmptyHubs.length > 0 && safety === 1
          ? (i + rotOffset) % ruleOrder.length
          : i;
        const r = ruleOrder[idx];
        // Never pick English while non-English rule buckets still have candidates
        if (r.key === 'en_global') {
          const anyNonEnLeft = ruleOrder.some(
            (x) => x.key !== 'en_global' && (targetCounts.get(x.key) || 0) < buckets[x.key].length
          );
          if (anyNonEnLeft) continue;
        }
        const cur = targetCounts.get(r.key) || 0;
        if (cur < buckets[r.key].length) {
          targetCounts.set(r.key, cur + 1);
          assigned++;
          progressed = true;
          if (restTarget === 1) break;
        }
      }
      if (!progressed) break;
    }

    // Pull in deterministic priority order: IN -> BD -> PK -> NP -> other_non_en -> en_global
    for (const r of ruleOrder) {
      const want = targetCounts.get(r.key) || 0;
      if (want <= 0) continue;
      const picked = pickWithDiversity(
        buckets[r.key].filter((c) => !takenIds.has(c.id)),
        want,
        recentCats,
        recentCreators
      );
      for (const p of picked) {
        takenIds.add(p.id);
        chosenRest.push(p);
      }
    }
  }

  // If total is still < limit (because rest pool couldn't fill remaining slots), top up from remainingOwn then any remaining
  if (chosenOwn.length + chosenRest.length < limit && remainingOwn.length > 0) {
    const need = limit - (chosenOwn.length + chosenRest.length);
    const extraOwn = pickWithDiversity(
      remainingOwn.filter((c) => !takenIds.has(c.id)),
      need,
      recentCats,
      recentCreators
    );
    for (const e of extraOwn) {
      takenIds.add(e.id);
      chosenOwn.push(e);
    }
  }
  if (chosenOwn.length + chosenRest.length < limit) {
    const leftover = sortedAll.filter((c) => !takenIds.has(c.id));
    for (const c of leftover) {
      if (chosenOwn.length + chosenRest.length >= limit) break;
      takenIds.add(c.id);
      chosenRest.push(c);
    }
  }

  // Proportionally interleave chosenOwn & chosenRest so own-country opens the feed cleanly and rest appears evenly spaced
  if (chosenRest.length === 0) return chosenOwn.map((c) => c.item);
  if (chosenOwn.length === 0) return chosenRest.map((c) => c.item);

  const combined: CountryQuotaCandidate<T>[] = [];
  const total = chosenOwn.length + chosenRest.length;
  let oi = 0;
  let ri = 0;
  for (let slot = 0; slot < total; slot++) {
    const idealRestPlaced = Math.floor(((slot + 1) * chosenRest.length) / total);
    if (ri < chosenRest.length && ri < idealRestPlaced && oi > 0) {
      combined.push(chosenRest[ri++]);
    } else if (oi < chosenOwn.length) {
      combined.push(chosenOwn[oi++]);
    } else if (ri < chosenRest.length) {
      combined.push(chosenRest[ri++]);
    }
  }
  while (oi < chosenOwn.length) combined.push(chosenOwn[oi++]);
  while (ri < chosenRest.length) combined.push(chosenRest[ri++]);

  return combined.slice(0, limit).map((c) => c.item);
}

const COUNTRY_PRIMARY_TRANSLATION_LANG: Record<string, string> = {
  BD: 'bn',
  IN: 'hi',
  PK: 'ur',
  NP: 'ne',
  LK: 'si',
  MV: 'dv',
  BT: 'dz',
  CN: 'zh-CN',
  TW: 'zh-TW',
  HK: 'zh-TW',
  US: 'en',
  GB: 'en',
  CA: 'en',
  AU: 'en',
  SG: 'en',
  NZ: 'en',
  NG: 'en',
  ZA: 'en',
  AE: 'ar',
  SA: 'ar',
  QA: 'ar',
  KW: 'ar',
  OM: 'ar',
  BH: 'ar',
  EG: 'ar',
  MY: 'ms',
  ID: 'id',
  PH: 'tl',
  TH: 'th',
  VN: 'vi',
  JP: 'ja',
  KR: 'ko',
  DE: 'de',
  FR: 'fr',
  IT: 'it',
  ES: 'es',
  MX: 'es',
  PT: 'pt',
  BR: 'pt',
  NL: 'nl',
  SE: 'sv',
  TR: 'tr',
};

export function getCountryTranslationLang(countryCode?: string | null): string {
  const clean = normalizeCountryCode(countryCode, 'BD');
  return COUNTRY_PRIMARY_TRANSLATION_LANG[clean] || 'en';
}
