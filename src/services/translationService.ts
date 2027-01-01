import { useEffect, useState } from 'react';
import type { TranslationPreferences } from '../types';
import { getCountryTranslationLang, getStoredUserCountry } from './countryCatalog';

export const TRANSLATION_PREFS_STORAGE_KEY = 'motherland_translation_prefs_v1';
export const TRANSLATION_PREFS_EVENT = 'motherland:translation-prefs';
export const MENU_LANG_EXPLICIT_KEY = 'motherland_menu_lang_explicit_v1';

export function hasExplicitMenuLanguagePreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(MENU_LANG_EXPLICIT_KEY) === '1';
  } catch {
    return false;
  }
}

export function markExplicitMenuLanguagePreference(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(MENU_LANG_EXPLICIT_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export const DEFAULT_TRANSLATION_PREFS: TranslationPreferences = {
  enabled: true,
  targetLang: 'bn',
};

export interface SupportedLanguageOption {
  code: string;
  label: string;
  shortLabel: string;
}

export const SUPPORTED_TRANSLATION_LANGUAGES: SupportedLanguageOption[] = [
  { code: 'bn', label: 'বাংলা (Bengali)', shortLabel: 'বাংলা' },
  { code: 'hi', label: 'हिन्दी (Hindi)', shortLabel: 'हिन्दी' },
  { code: 'ur', label: 'اردو (Urdu)', shortLabel: 'اردو' },
  { code: 'en', label: 'English', shortLabel: 'English' },
  { code: 'ar', label: 'العربية (Arabic)', shortLabel: 'العربية' },
  { code: 'ne', label: 'नेपाली (Nepali)', shortLabel: 'नेपाली' },
  { code: 'si', label: 'සිංහල (Sinhala)', shortLabel: 'සිංහල' },
  { code: 'ms', label: 'Bahasa Melayu', shortLabel: 'Melayu' },
  { code: 'id', label: 'Bahasa Indonesia', shortLabel: 'Indonesia' },
  { code: 'tl', label: 'Filipino (Tagalog)', shortLabel: 'Filipino' },
  { code: 'th', label: 'ไทย (Thai)', shortLabel: 'ไทย' },
  { code: 'vi', label: 'Tiếng Việt (Vietnamese)', shortLabel: 'Tiếng Việt' },
  { code: 'ja', label: '日本語 (Japanese)', shortLabel: '日本語' },
  { code: 'ko', label: '한국어 (Korean)', shortLabel: '한국어' },
  { code: 'de', label: 'Deutsch (German)', shortLabel: 'Deutsch' },
  { code: 'fr', label: 'Français (French)', shortLabel: 'Français' },
  { code: 'it', label: 'Italiano (Italian)', shortLabel: 'Italiano' },
  { code: 'es', label: 'Español (Spanish)', shortLabel: 'Español' },
  { code: 'pt', label: 'Português (Portuguese)', shortLabel: 'Português' },
  { code: 'nl', label: 'Nederlands (Dutch)', shortLabel: 'Nederlands' },
  { code: 'sv', label: 'Svenska (Swedish)', shortLabel: 'Svenska' },
  { code: 'tr', label: 'Türkçe (Turkish)', shortLabel: 'Türkçe' },
  { code: 'zh-cn', label: '中文 (Chinese)', shortLabel: '中文' },
  { code: 'dv', label: 'ދިވެހި (Dhivehi)', shortLabel: 'ދިވެހި' },
  { code: 'dz', label: 'རྫོང་ཁ (Dzongkha)', shortLabel: 'རྫོང་ཁ' },
];

export function getLanguageShortLabel(code: string): string {
  const clean = String(code || 'bn').toLowerCase();
  return (
    SUPPORTED_TRANSLATION_LANGUAGES.find((l) => l.code === clean)?.shortLabel ||
    clean.toUpperCase()
  );
}

export function getTranslationPrefs(): TranslationPreferences {
  const fallbackLang =
    typeof window !== 'undefined' ? getCountryTranslationLang(getStoredUserCountry()) : 'bn';
  if (typeof window === 'undefined') return { enabled: true, targetLang: fallbackLang };
  try {
    const raw = localStorage.getItem(TRANSLATION_PREFS_STORAGE_KEY);
    if (!raw) return { enabled: true, targetLang: fallbackLang };
    const parsed = JSON.parse(raw);
    return {
      enabled: parsed?.enabled !== false,
      targetLang:
        typeof parsed?.targetLang === 'string' && parsed.targetLang.trim()
          ? parsed.targetLang.trim().toLowerCase()
          : fallbackLang,
    };
  } catch {
    return { enabled: true, targetLang: fallbackLang };
  }
}

export function setTranslationPrefs(next: Partial<TranslationPreferences>): TranslationPreferences {
  const current = getTranslationPrefs();
  const merged: TranslationPreferences = {
    enabled: typeof next.enabled === 'boolean' ? next.enabled : current.enabled,
    targetLang:
      typeof next.targetLang === 'string' && next.targetLang.trim()
        ? next.targetLang.trim().toLowerCase()
        : current.targetLang,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(TRANSLATION_PREFS_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore storage quota errors
    }
    window.dispatchEvent(new CustomEvent(TRANSLATION_PREFS_EVENT, { detail: merged }));
  }
  return merged;
}

export function syncTranslationLangWithCountry(
  countryCode?: string | null,
  forceEnable?: boolean
): TranslationPreferences {
  const targetLang = getCountryTranslationLang(countryCode);
  return setTranslationPrefs({
    ...(typeof forceEnable === 'boolean' ? { enabled: forceEnable } : { enabled: true }),
    targetLang,
  });
}

export function useTranslationPrefs(): TranslationPreferences {
  const [prefs, setPrefs] = useState<TranslationPreferences>(() => getTranslationPrefs());

  useEffect(() => {
    const onCustom = (evt: Event) => {
      const detail = (evt as CustomEvent<TranslationPreferences>).detail;
      if (detail) {
        setPrefs({
          enabled: detail.enabled !== false,
          targetLang: detail.targetLang || 'bn',
        });
      } else {
        setPrefs(getTranslationPrefs());
      }
    };
    const onStorage = (evt: StorageEvent) => {
      if (evt.key === TRANSLATION_PREFS_STORAGE_KEY) {
        setPrefs(getTranslationPrefs());
      }
    };
    window.addEventListener(TRANSLATION_PREFS_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(TRANSLATION_PREFS_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return prefs;
}

const FIRE_TOKEN_RE = /\[\[fire:[^\]]+\]\]/g;
const URL_RE = /https?:\/\/\S+/gi;

export function isAlreadyTargetScript(text: string, targetLang: string): boolean {
  const tl = String(targetLang || 'bn').toLowerCase();
  const stripped = String(text || '')
    .replace(FIRE_TOKEN_RE, ' ')
    .replace(URL_RE, ' ')
    .replace(/[#@][A-Za-z0-9_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped || stripped.length < 2) return true;

  // Must contain at least some alphabetic characters to translate
  const hasLetters = /\p{L}/u.test(stripped);
  if (!hasLetters) return true;

  const bnCount = (stripped.match(/[\u0980-\u09FF]/g) || []).length;
  const devCount = (stripped.match(/[\u0900-\u097F]/g) || []).length;
  const arCount = (stripped.match(/[\u0600-\u06FF]/g) || []).length;
  const urduSpecific = /[ٹڈڑںےھگپچژ]/.test(stripped);
  const jaKanaCount = (stripped.match(/[\u3040-\u30FF]/g) || []).length;
  const koCount = (stripped.match(/[\uAC00-\uD7AF]/g) || []).length;
  const thCount = (stripped.match(/[\u0E00-\u0E7F]/g) || []).length;
  const siCount = (stripped.match(/[\u0D80-\u0DFF]/g) || []).length;
  const dvCount = (stripped.match(/[\u0780-\u07BF]/g) || []).length;
  const dzCount = (stripped.match(/[\u0F00-\u0FFF]/g) || []).length;
  const zhCount = (stripped.match(/[\u4E00-\u9FFF]/g) || []).length;
  const latinCount = (stripped.match(/[A-Za-zÀ-ÿ]/g) || []).length;

  if (tl === 'bn' && bnCount >= 2 && bnCount >= latinCount) return true;
  if (tl === 'hi' && devCount >= 2 && devCount >= latinCount) return true;
  if (tl === 'ur' && arCount >= 2 && arCount >= latinCount) return true;
  if (tl === 'ar' && arCount >= 2 && !urduSpecific && arCount >= latinCount) return true;
  if (tl === 'ja' && jaKanaCount >= 2) return true;
  if (tl === 'ko' && koCount >= 2) return true;
  if ((tl === 'zh-cn' || tl === 'zh-tw' || tl === 'zh') && zhCount >= 2 && jaKanaCount === 0 && koCount === 0) return true;
  if (tl === 'th' && thCount >= 2) return true;
  if (tl === 'si' && siCount >= 2) return true;
  if (tl === 'dv' && dvCount >= 2) return true;
  if (tl === 'dz' && dzCount >= 2) return true;
  if (tl === 'en' && latinCount > 0 && bnCount === 0 && devCount === 0 && arCount === 0) {
    const nonAsciiLetters = (stripped.match(/[^\x00-\x7F]/g) || []).filter((ch) => /\p{L}/u.test(ch)).length;
    const foreignLatinHint =
      /[¿¡ñáéíóúüçğşıİö]/i.test(stripped) ||
      /\b(?:hola|gracias|por favor|bonjour|merci|avec|obrigado|você|merhaba|teşekkür|adalah|untuk|dengan|apa|yang|selamat|makan|jalan|wisata|berita)\b/i.test(stripped);
    if (nonAsciiLetters === 0 && !foreignLatinHint) return true;
    return false;
  }
  return false;
}

export interface TranslationOutcome {
  translatedText: string;
  unchanged: boolean;
  detectedSourceLanguage?: string;
}

const CLIENT_TRANSLATION_CACHE = new Map<string, TranslationOutcome>();
const MAX_CLIENT_CACHE = 2000;

interface PendingTranslationItem {
  text: string;
  maskedText: string;
  tokens: string[];
  targetLang: string;
  cacheKey: string;
  resolve: (outcome: TranslationOutcome) => void;
}

const pendingQueuesByLang = new Map<string, PendingTranslationItem[]>();
const flushTimersByLang = new Map<string, number>();

function maskFireTokens(input: string): { maskedText: string; tokens: string[] } {
  const tokens: string[] = [];
  const maskedText = input.replace(FIRE_TOKEN_RE, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `__MLF${idx}__`;
  });
  return { maskedText, tokens };
}

function restoreFireTokens(translated: string, tokens: string[]): string {
  if (tokens.length === 0) return translated;
  let result = translated.replace(/__\s*MLF\s*(\d+)\s*__/gi, (_, idxStr) => {
    const idx = Number(idxStr);
    return tokens[idx] ?? '';
  });
  // Ensure any token dropped by translator is preserved
  for (const tok of tokens) {
    if (!result.includes(tok)) {
      result = `${result} ${tok}`.trim();
    }
  }
  return result;
}

let translateEndpointBackoffUntil = 0;
const TRANSLATE_ENDPOINT_BACKOFF_MS = 60_000;

async function translateClientDirectGoogle(maskedText: string, targetLang: string): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
        targetLang
      )}&dt=t&q=${encodeURIComponent(maskedText.slice(0, 1500))}`,
      {
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(4500) : undefined,
      }
    );
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    if (!Array.isArray(json?.[0])) return null;
    const out = json[0].map((seg: any) => String(seg?.[0] || '')).join('').trim();
    return out || null;
  } catch {
    return null;
  }
}

export async function translateSingleDirect(maskedText: string, targetLang: string): Promise<string | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (Date.now() < translateEndpointBackoffUntil) {
    return translateClientDirectGoogle(maskedText, targetLang);
  }
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(5000) : undefined,
      body: JSON.stringify({
        text: maskedText.slice(0, 1500),
        targetLang,
      }),
    });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      if (res.status === 404 || res.status >= 500 || ct.includes('text/html')) {
        translateEndpointBackoffUntil = Date.now() + TRANSLATE_ENDPOINT_BACKOFF_MS;
      }
      return translateClientDirectGoogle(maskedText, targetLang);
    }
    const data = await res.json();
    const out = typeof data?.translatedText === 'string' ? data.translatedText.trim() : '';
    return out || translateClientDirectGoogle(maskedText, targetLang);
  } catch {
    translateEndpointBackoffUntil = Date.now() + TRANSLATE_ENDPOINT_BACKOFF_MS;
    return translateClientDirectGoogle(maskedText, targetLang);
  }
}

async function resolveQueueClientFallback(chunk: PendingTranslationItem[], targetLang: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    for (const item of chunk) {
      item.resolve({ translatedText: item.text, unchanged: true });
    }
    return;
  }
  await Promise.all(
    chunk.map(async (item) => {
      const direct = await translateClientDirectGoogle(item.maskedText, targetLang).catch(() => null);
      if (!direct) {
        item.resolve({ translatedText: item.text, unchanged: true });
        return;
      }
      const restored = restoreFireTokens(direct, item.tokens);
      const isSame = restored.trim() === item.text.trim();
      const outcome: TranslationOutcome = {
        translatedText: isSame ? item.text : restored,
        unchanged: isSame,
        detectedSourceLanguage: isSame ? targetLang : undefined,
      };
      if (CLIENT_TRANSLATION_CACHE.size >= MAX_CLIENT_CACHE) {
        CLIENT_TRANSLATION_CACHE.clear();
      }
      CLIENT_TRANSLATION_CACHE.set(item.cacheKey, outcome);
      item.resolve(outcome);
    })
  );
}

async function flushLangQueue(targetLang: string): Promise<void> {
  flushTimersByLang.delete(targetLang);
  const queue = pendingQueuesByLang.get(targetLang) || [];
  pendingQueuesByLang.delete(targetLang);
  if (queue.length === 0) return;

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  // Process in chunks of 20
  for (let i = 0; i < queue.length; i += 20) {
    const chunk = queue.slice(i, i + 20);
    if (isOffline || Date.now() < translateEndpointBackoffUntil) {
      await resolveQueueClientFallback(chunk, targetLang);
      continue;
    }
    try {
      const res = await fetch('/api/translate/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(6000) : undefined,
        body: JSON.stringify({
          targetLang,
          items: chunk.map((item, idx) => ({
            id: String(idx),
            text: item.maskedText.slice(0, 1800),
          })),
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const resultsMap = new Map<string, any>();
      for (const r of data?.results || []) {
        resultsMap.set(String(r.id), r);
      }

      chunk.forEach((item, idx) => {
        const match = resultsMap.get(String(idx));
        if (!match || match.unchanged || !match.translatedText) {
          const fallback: TranslationOutcome = {
            translatedText: item.text,
            unchanged: true,
            detectedSourceLanguage: match?.detectedSourceLanguage || targetLang,
          };
          item.resolve(fallback);
          return;
        }
        const restored = restoreFireTokens(String(match.translatedText), item.tokens);
        const isSame = restored.trim() === item.text.trim();
        const outcome: TranslationOutcome = {
          translatedText: isSame ? item.text : restored,
          unchanged: isSame,
          detectedSourceLanguage: match.detectedSourceLanguage,
        };
        if (CLIENT_TRANSLATION_CACHE.size >= MAX_CLIENT_CACHE) {
          CLIENT_TRANSLATION_CACHE.clear();
        }
        CLIENT_TRANSLATION_CACHE.set(item.cacheKey, outcome);
        item.resolve(outcome);
      });
    } catch {
      translateEndpointBackoffUntil = Date.now() + TRANSLATE_ENDPOINT_BACKOFF_MS;
      await resolveQueueClientFallback(chunk, targetLang);
    }
  }
}

export function queueTranslation(
  text: string,
  targetLang: string,
  signal?: AbortSignal
): Promise<TranslationOutcome> {
  const clean = String(text || '');
  const tl = String(targetLang || 'bn').toLowerCase();

  if (!clean.trim() || isAlreadyTargetScript(clean, tl)) {
    return Promise.resolve({ translatedText: clean, unchanged: true, detectedSourceLanguage: tl });
  }

  const cacheKey = `${tl}:${clean}`;
  const cached = CLIENT_TRANSLATION_CACHE.get(cacheKey);
  if (cached) {
    return Promise.resolve(cached);
  }

  if (signal?.aborted) {
    return Promise.resolve({ translatedText: clean, unchanged: true });
  }

  const { maskedText, tokens } = maskFireTokens(clean);
  if (!maskedText.replace(/__MLF\d+__/g, '').trim()) {
    return Promise.resolve({ translatedText: clean, unchanged: true, detectedSourceLanguage: tl });
  }

  return new Promise<TranslationOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: TranslationOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    if (signal) {
      signal.addEventListener(
        'abort',
        () => finish({ translatedText: clean, unchanged: true }),
        { once: true }
      );
    }

    const q = pendingQueuesByLang.get(tl) || [];
    q.push({
      text: clean,
      maskedText,
      tokens,
      targetLang: tl,
      cacheKey,
      resolve: finish,
    });
    pendingQueuesByLang.set(tl, q);

    if (!flushTimersByLang.has(tl)) {
      const timerId = window.setTimeout(() => {
        void flushLangQueue(tl);
      }, 40);
      flushTimersByLang.set(tl, timerId);
    }
  });
}
