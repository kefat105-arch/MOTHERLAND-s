/**
 * MOTHERLAND Global Country Catalog & Feed Region Helpers
 * Pins the 4 interconnected South Asia core hub nations (Bangladesh, India, Pakistan, Nepal)
 * at the top alongside major world countries for account registration and feed personalization.
 */

export interface CountryOption {
  code: string;
  name: string;
  flag: string;
  coreHub?: boolean;
}

export const CORE_HUB_COUNTRIES = ['BD', 'IN', 'PK', 'NP'] as const;

export const COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'BD', name: 'Bangladesh', flag: '🇧🇩', coreHub: true },
  { code: 'IN', name: 'India', flag: '🇮🇳', coreHub: true },
  { code: 'PK', name: 'Pakistan', flag: '🇵🇰', coreHub: true },
  { code: 'NP', name: 'Nepal', flag: '🇳🇵', coreHub: true },
  { code: 'US', name: 'United States', flag: '🇺🇸' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' },
  { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' },
  { code: 'MY', name: 'Malaysia', flag: '🇲🇾' },
  { code: 'SG', name: 'Singapore', flag: '🇸🇬' },
  { code: 'ID', name: 'Indonesia', flag: '🇮🇩' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺' },
  { code: 'QA', name: 'Qatar', flag: '🇶🇦' },
  { code: 'KW', name: 'Kuwait', flag: '🇰🇼' },
  { code: 'OM', name: 'Oman', flag: '🇴🇲' },
  { code: 'BH', name: 'Bahrain', flag: '🇧🇭' },
  { code: 'LK', name: 'Sri Lanka', flag: '🇱🇰' },
  { code: 'MV', name: 'Maldives', flag: '🇲🇻' },
  { code: 'BT', name: 'Bhutan', flag: '🇧🇹' },
  { code: 'PH', name: 'Philippines', flag: '🇵🇭' },
  { code: 'TH', name: 'Thailand', flag: '🇹🇭' },
  { code: 'VN', name: 'Vietnam', flag: '🇻🇳' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵' },
  { code: 'KR', name: 'South Korea', flag: '🇰🇷' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪' },
  { code: 'FR', name: 'France', flag: '🇫🇷' },
  { code: 'IT', name: 'Italy', flag: '🇮🇹' },
  { code: 'ES', name: 'Spain', flag: '🇪🇸' },
  { code: 'PT', name: 'Portugal', flag: '🇵🇹' },
  { code: 'NL', name: 'Netherlands', flag: '🇳🇱' },
  { code: 'SE', name: 'Sweden', flag: '🇸🇪' },
  { code: 'TR', name: 'Turkey', flag: '🇹🇷' },
  { code: 'EG', name: 'Egypt', flag: '🇪🇬' },
  { code: 'BR', name: 'Brazil', flag: '🇧🇷' },
  { code: 'MX', name: 'Mexico', flag: '🇲🇽' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦' },
  { code: 'NZ', name: 'New Zealand', flag: '🇳🇿' },
];

const VALID_COUNTRY_CODES = new Set(COUNTRY_OPTIONS.map((c) => c.code));
const USER_COUNTRY_STORAGE_KEY = 'motherland_user_country_v1';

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
    }
  );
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

export function setStoredUserCountry(code?: string | null): string {
  const normalized = normalizeCountryCode(code, 'BD');
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(USER_COUNTRY_STORAGE_KEY, normalized);
    } catch {
      // ignore
    }
  }
  return normalized;
}
