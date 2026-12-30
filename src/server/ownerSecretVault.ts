import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  atomicWriteBufferSync,
  ensureDirExists,
  getPersistentAuthSecret,
  resolvePersistencePaths,
} from './persistence.ts';

export type VaultSecretCategory = 'api_key' | 'oauth' | 'database' | 'storage' | 'credential' | 'note';

export interface VaultSecretRecord {
  keyName: string;
  label: string;
  category: VaultSecretCategory;
  value: string;
  updatedAt: string;
  updatedBy: string;
}

export interface VaultSecretMaskedEntry {
  keyName: string;
  label: string;
  category: VaultSecretCategory;
  maskedPreview: string;
  length: number;
  updatedAt: string;
  updatedBy: string;
}

export interface VaultLockStatus {
  lockedFileName: string;
  algorithm: 'AES-256-GCM';
  encryptedOnDisk: boolean;
  initialized: boolean;
  secretCount: number;
  lastUpdatedAt: string | null;
}

interface EncryptedVaultEnvelope {
  format: 'MOTHERLAND_LOCK_VAULT_V1';
  alg: 'aes-256-gcm';
  kdf: 'scrypt';
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  secretCount: number;
  updatedAt: string;
}

interface VaultPlainPayload {
  version: 1;
  updatedAt: string;
  secrets: Record<string, VaultSecretRecord>;
}

const VAULT_FILENAME = '.motherland_owner.lock.vault';
const VAULT_DOMAIN_TAG = 'motherland-owner-lock-vault-v1';

let inMemoryPayloadCache: VaultPlainPayload | null = null;

function getVaultFilePath(): string {
  const paths = resolvePersistencePaths();
  ensureDirExists(paths.dataDir);
  return path.join(paths.dataDir, VAULT_FILENAME);
}

function getMasterSecretMaterial(): string {
  const paths = resolvePersistencePaths();
  const explicitMaster = (
    process.env.VAULT_MASTER_KEY ||
    process.env.OWNER_SECRET ||
    ''
  ).trim();
  const authSecret = getPersistentAuthSecret(paths);
  // Combine server auth secret and optional explicit VAULT_MASTER_KEY so ciphertext
  // cannot be decrypted from disk alone without server-side key material.
  return `${explicitMaster}|${authSecret}|${VAULT_DOMAIN_TAG}`;
}

function deriveAesKey(saltHex: string): Buffer {
  const salt = Buffer.from(saltHex, 'hex');
  return crypto.scryptSync(getMasterSecretMaterial(), salt, 32, { N: 16384, r: 8, p: 1 });
}

function encryptVaultPayload(payload: VaultPlainPayload): EncryptedVaultEnvelope {
  const salt = crypto.randomBytes(16).toString('hex');
  const iv = crypto.randomBytes(12);
  const key = deriveAesKey(salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(VAULT_DOMAIN_TAG, 'utf-8'));

  const plaintext = Buffer.from(JSON.stringify(payload), 'utf-8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    format: 'MOTHERLAND_LOCK_VAULT_V1',
    alg: 'aes-256-gcm',
    kdf: 'scrypt',
    salt,
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
    secretCount: Object.keys(payload.secrets).length,
    updatedAt: payload.updatedAt,
  };
}

function decryptVaultEnvelope(envelope: EncryptedVaultEnvelope): VaultPlainPayload {
  if (
    !envelope ||
    envelope.format !== 'MOTHERLAND_LOCK_VAULT_V1' ||
    envelope.alg !== 'aes-256-gcm' ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.authTag ||
    !envelope.ciphertext
  ) {
    throw new Error('Invalid encrypted vault format');
  }

  const key = deriveAesKey(envelope.salt);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(envelope.iv, 'hex'),
  );
  decipher.setAAD(Buffer.from(VAULT_DOMAIN_TAG, 'utf-8'));
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'hex')),
    decipher.final(),
  ]);

  const parsed = JSON.parse(decrypted.toString('utf-8')) as VaultPlainPayload;
  if (!parsed || typeof parsed !== 'object' || typeof parsed.secrets !== 'object') {
    throw new Error('Corrupt decrypted vault structure');
  }
  return parsed;
}

function writeVaultToDisk(payload: VaultPlainPayload): void {
  const vaultPath = getVaultFilePath();
  const envelope = encryptVaultPayload(payload);
  atomicWriteBufferSync(vaultPath, Buffer.from(JSON.stringify(envelope, null, 2), 'utf-8'));
  inMemoryPayloadCache = payload;
}

function loadOrCreateVaultPayload(): VaultPlainPayload {
  if (inMemoryPayloadCache) return inMemoryPayloadCache;
  const vaultPath = getVaultFilePath();

  if (fs.existsSync(vaultPath)) {
    try {
      const raw = fs.readFileSync(vaultPath, 'utf-8');
      const envelope = JSON.parse(raw) as EncryptedVaultEnvelope;
      const decoded = decryptVaultEnvelope(envelope);
      inMemoryPayloadCache = decoded;
      return decoded;
    } catch (err: any) {
      // Preserve unreadable vault file for recovery instead of silent data loss
      try {
        fs.copyFileSync(vaultPath, `${vaultPath}.bak.${Date.now()}`);
      } catch {
        // ignore backup failure
      }
      console.warn('[OWNER VAULT] Failed to decrypt existing vault; initializing clean vault:', err?.message);
    }
  }

  const fresh: VaultPlainPayload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    secrets: {},
  };
  writeVaultToDisk(fresh);
  return fresh;
}

export function normalizeVaultKeyName(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_.-]/g, '_')
    .slice(0, 64);
}

export function maskSecretValue(value: string): string {
  const s = String(value || '');
  if (!s) return '';
  if (s.length <= 6) return '••••••';
  if (s.length <= 12) return `••••••${s.slice(-2)}`;
  return `••••••••••••${s.slice(-4)}`;
}

export function initOwnerSecretVault(): void {
  loadOrCreateVaultPayload();
}

export function getVaultLockStatus(): VaultLockStatus {
  const vaultPath = getVaultFilePath();
  const payload = loadOrCreateVaultPayload();
  return {
    lockedFileName: VAULT_FILENAME,
    algorithm: 'AES-256-GCM',
    encryptedOnDisk: fs.existsSync(vaultPath),
    initialized: true,
    secretCount: Object.keys(payload.secrets).length,
    lastUpdatedAt: payload.updatedAt || null,
  };
}

export function getVaultSecretValue(keyName: string): string {
  const normalized = normalizeVaultKeyName(keyName);
  if (!normalized) return '';
  const payload = loadOrCreateVaultPayload();
  return payload.secrets[normalized]?.value || '';
}

export function listVaultSecretsMasked(): VaultSecretMaskedEntry[] {
  const payload = loadOrCreateVaultPayload();
  return Object.values(payload.secrets)
    .sort((a, b) => a.keyName.localeCompare(b.keyName))
    .map((entry) => ({
      keyName: entry.keyName,
      label: entry.label,
      category: entry.category,
      maskedPreview: maskSecretValue(entry.value),
      length: entry.value.length,
      updatedAt: entry.updatedAt,
      updatedBy: entry.updatedBy,
    }));
}

export function revealVaultSecret(keyName: string): VaultSecretRecord | null {
  const normalized = normalizeVaultKeyName(keyName);
  if (!normalized) return null;
  const payload = loadOrCreateVaultPayload();
  const found = payload.secrets[normalized];
  if (!found) return null;
  return { ...found };
}

export function setVaultSecret(params: {
  keyName: string;
  value: string;
  label?: string;
  category?: VaultSecretCategory;
  updatedBy: string;
}): VaultSecretMaskedEntry {
  const keyName = normalizeVaultKeyName(params.keyName);
  if (!keyName || keyName.length < 2) {
    throw new Error('Secret key name must be at least 2 characters.');
  }
  const value = String(params.value || '').trim();
  if (!value) {
    throw new Error('Secret value cannot be empty.');
  }
  if (value.length > 8192) {
    throw new Error('Secret value exceeds maximum allowed length (8192 chars).');
  }

  const allowedCats: VaultSecretCategory[] = [
    'api_key',
    'oauth',
    'database',
    'storage',
    'credential',
    'note',
  ];
  const category: VaultSecretCategory = allowedCats.includes(params.category as VaultSecretCategory)
    ? (params.category as VaultSecretCategory)
    : 'api_key';

  const payload = loadOrCreateVaultPayload();
  const nowIso = new Date().toISOString();
  const existing = payload.secrets[keyName];

  const record: VaultSecretRecord = {
    keyName,
    label: String(params.label || existing?.label || keyName).trim().slice(0, 80) || keyName,
    category,
    value,
    updatedAt: nowIso,
    updatedBy: String(params.updatedBy || 'owner').slice(0, 64),
  };

  const nextPayload: VaultPlainPayload = {
    version: 1,
    updatedAt: nowIso,
    secrets: {
      ...payload.secrets,
      [keyName]: record,
    },
  };

  writeVaultToDisk(nextPayload);

  return {
    keyName: record.keyName,
    label: record.label,
    category: record.category,
    maskedPreview: maskSecretValue(record.value),
    length: record.value.length,
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
  };
}

export function deleteVaultSecret(keyName: string): boolean {
  const normalized = normalizeVaultKeyName(keyName);
  if (!normalized) return false;
  const payload = loadOrCreateVaultPayload();
  if (!payload.secrets[normalized]) return false;

  const nextSecrets = { ...payload.secrets };
  delete nextSecrets[normalized];
  const nextPayload: VaultPlainPayload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    secrets: nextSecrets,
  };
  writeVaultToDisk(nextPayload);
  return true;
}
