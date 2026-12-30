const EXPENDABLE_CACHE_KEYS = [
  'motherland_instant_cache_v1',
  'motherland_boot_snapshot_v2',
  'motherland_boot_snapshot_v3',
  'motherland_yt_direct_posts_cache_v1',
  'motherland_yt_direct_shorts_cache_v1',
  'motherland_yt_direct_live_cache_v1',
  'motherland_yt_creator_live_cache_v3',
  'ml_domain_live_tv_catalog_v1',
  'ml_domain_live_tv_resolved_v1',
  'motherland_yt_search_history',
  'motherland_last_user_hint',
  'motherland_cached_user_profile',
];

const PROTECTED_KEYS = new Set([
  'motherland_auth_token',
  'motherland_refresh_token',
  'motherland_saved_accounts',
  'motherland_google_youtube_auth_v3',
  'motherland_theme',
  'motherland_display_color_prefs_v1',
  'motherland_glass_keyboard_settings_v1',
  'motherland_user_country',
  'motherland_translation_prefs',
  'motherland_sound_muted',
]);

export function compactStorageImage(val?: string | null, maxLen = 8192): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') && trimmed.length > maxLen) {
    return '';
  }
  return trimmed;
}

export function evictExpendableStorageCaches(aggressive = false): void {
  if (typeof localStorage === 'undefined') return;
  try {
    for (const key of EXPENDABLE_CACHE_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore individual removal failures
      }
    }

    if (aggressive) {
      const oversizedKeys: Array<{ key: string; len: number }> = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || PROTECTED_KEYS.has(k)) continue;
        const v = localStorage.getItem(k);
        if (v && v.length > 32768) {
          oversizedKeys.push({ key: k, len: v.length });
        }
      }
      oversizedKeys.sort((a, b) => b.len - a.len);
      for (const item of oversizedKeys) {
        try {
          localStorage.removeItem(item.key);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore storage inspection errors
  }
}

export function safeStorageSetItem(key: string, value: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // First pass: clear expendable feed/boot/YouTube caches
    evictExpendableStorageCaches(false);
    try {
      localStorage.setItem(key, value);
      return true;
    } catch {
      // Second pass: remove any oversized >32KB non-protected keys
      evictExpendableStorageCaches(true);
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    }
  }
}
