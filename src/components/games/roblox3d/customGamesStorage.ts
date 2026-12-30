import type { CustomGameDefinition } from './types';

export const CUSTOM_GAMES_STORAGE_KEY = 'motherland_custom_games_v1';

export function loadLocalCustomGames(): CustomGameDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_GAMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomGameDefinition[]) : [];
  } catch {
    return [];
  }
}

export function upsertLocalCustomGame(def: CustomGameDefinition): CustomGameDefinition[] {
  const existing = loadLocalCustomGames();
  const idx = existing.findIndex((g) => g.id === def.id);
  const next = idx >= 0 ? existing.map((g, i) => (i === idx ? def : g)) : [def, ...existing];
  try {
    localStorage.setItem(CUSTOM_GAMES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota failure
  }
  return next;
}

export function removeLocalCustomGame(id: string): CustomGameDefinition[] {
  const next = loadLocalCustomGames().filter((g) => g.id !== id);
  try {
    localStorage.setItem(CUSTOM_GAMES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
