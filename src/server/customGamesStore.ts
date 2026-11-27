import fs from 'fs';
import path from 'path';
import { atomicWriteJsonSync, ensureDirExists, resolvePersistencePaths } from './persistence.ts';

let legacyChecked = false;

function getCustomGamesFilePath(): string {
  const dir = path.join(resolvePersistencePaths().domainsDir, 'game_center');
  ensureDirExists(dir);
  return path.join(dir, 'custom_games.json');
}

function migrateLegacyCustomGamesIfNeeded(): void {
  if (legacyChecked) return;
  legacyChecked = true;
  const target = getCustomGamesFilePath();
  if (fs.existsSync(target)) return;

  const legacyPath = path.join(resolvePersistencePaths().dataDir, 'custom_games.json');
  if (!fs.existsSync(legacyPath)) return;

  try {
    const parsed = JSON.parse(fs.readFileSync(legacyPath, 'utf-8'));
    const list = Array.isArray(parsed) ? parsed : [];
    atomicWriteJsonSync(target, list.slice(0, 120), true);
  } catch {
    // Ignore legacy read failure
  }
}

export function loadCustomGamesStore(): any[] {
  migrateLegacyCustomGamesIfNeeded();
  try {
    const filePath = getCustomGamesFilePath();
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomGamesStore(list: any[]): void {
  try {
    atomicWriteJsonSync(getCustomGamesFilePath(), list.slice(0, 120), true);
  } catch (err) {
    console.warn('[CustomGamesStore] Failed saving isolated custom_games.json:', err);
  }
}
