import { Timestamp } from 'firebase/firestore';

export function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

export function sanitizeUsername(raw: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '_')
    .slice(0, 40);
  if (cleaned.length >= 2) return cleaned;
  return `user_${cleaned || 'ml'}`.slice(0, 40);
}

export function clampString(raw: unknown, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

export function clampOptionalUrl(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s || s.startsWith('data:') || s.length > 512) return undefined;
  return s;
}

export function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof (val as any).toMillis === 'function') return (val as any).toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}
