/**
 * Isolated Serverless Auth Processor
 * Ensures Founder setup, Login, Registration, Google/Firebase sign-in,
 * Session restoration, and Profile updates work 100% independently even when
 * the Express/PostgreSQL server is stopped or unavailable.
 * Uses Web Crypto PBKDF2 with per-user random salt (never stores plaintext passwords).
 */

import type { User as FirebaseUser } from 'firebase/auth';
import type { AuthResult, LoginPayload, RegisterPayload, UserProfile } from '../../types';
import { getStoredUserCountry, setStoredUserCountry } from '../countryCatalog';
import { compactStorageImage, safeStorageSetItem } from '../../utils/safeStorage';

const AUTH_VAULT_KEY = 'ml_domain_auth_vault_v1';

interface StoredVaultAccount {
  user: UserProfile;
  passwordSalt?: string;
  passwordHash?: string;
  updatedAt: string;
}

interface AuthVaultState {
  accounts: StoredVaultAccount[];
}

const memoryVaultFallback = new Map<string, string>();

function readVault(): AuthVaultState {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(AUTH_VAULT_KEY)
        : memoryVaultFallback.get(AUTH_VAULT_KEY) ?? null;
    if (!raw) return { accounts: [] };
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.accounts)) {
      return { accounts: parsed.accounts };
    }
    return { accounts: [] };
  } catch {
    return { accounts: [] };
  }
}

function writeVault(vault: AuthVaultState): void {
  try {
    const compacted: AuthVaultState = {
      accounts: vault.accounts.slice(0, 20).map((acc) => ({
        ...acc,
        user: {
          ...acc.user,
          avatar: compactStorageImage(acc.user.avatar),
          coverImage: compactStorageImage(acc.user.coverImage),
        },
      })),
    };
    const serialized = JSON.stringify(compacted);
    if (typeof localStorage !== 'undefined') {
      safeStorageSetItem(AUTH_VAULT_KEY, serialized);
    } else {
      memoryVaultFallback.set(AUTH_VAULT_KEY, serialized);
    }
  } catch {
    // ignore storage quota errors
  }
}

function bytesToHex(buf: Uint8Array): string {
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomSaltHex(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
}

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const input = `${saltHex}:${password}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const enc = new TextEncoder();
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        'PBKDF2',
        false,
        ['deriveBits']
      );
      const derived = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: enc.encode(saltHex),
          iterations: 10000,
          hash: 'SHA-256',
        },
        keyMaterial,
        256
      );
      return bytesToHex(new Uint8Array(derived));
    }
  } catch {
    // Fallback below in restricted non-secure contexts
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fb_${(h >>> 0).toString(16)}`;
}

function sanitizeUsername(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .replace(/^[_.]+|[_.]+$/g, '');
  return clean || `user${Math.floor(1000 + Math.random() * 9000)}`;
}

function makeDefaultUserProfile(partial: Partial<UserProfile> & { id: string; username: string }): UserProfile {
  const nowIso = new Date().toISOString();
  const country = partial.country || getStoredUserCountry() || 'BD';
  return {
    id: partial.id,
    username: partial.username,
    displayName: partial.displayName || partial.username,
    avatar: partial.avatar || '',
    coverImage: partial.coverImage || '',
    bio: partial.bio || '',
    website: partial.website || '',
    location: partial.location || '',
    work: partial.work || '',
    education: partial.education || '',
    country,
    joinedDate: partial.joinedDate || nowIso,
    createdAt: partial.createdAt || nowIso,
    isVerified: Boolean(partial.isVerified),
    role: partial.role || 'user',
    email: partial.email,
    phoneNumber: partial.phoneNumber,
    isEmailVerified: Boolean(partial.isEmailVerified),
    isPhoneVerified: Boolean(partial.isPhoneVerified),
    hasPassword: Boolean(partial.hasPassword ?? true),
    googleConnected: Boolean(partial.googleConnected),
    googleEmail: partial.googleEmail,
    authProvider: partial.authProvider || 'password',
    friendsCount: partial.friendsCount ?? 0,
    followersCount: partial.followersCount ?? 0,
    followingCount: partial.followingCount ?? 0,
    postsCount: partial.postsCount ?? 0,
    privacy: partial.privacy || {
      profileVisibility: 'public',
      showOnlineStatus: true,
      allowDirectMessages: 'everyone',
      showContactInfo: true,
    },
    isOnline: true,
  };
}

function issueLocalTokens(userId: string): { token: string; refreshToken: string } {
  const suffix = Math.random().toString(36).slice(2, 10);
  return {
    token: `ml_local_${userId}_${Date.now().toString(36)}_${suffix}`,
    refreshToken: `ml_local_ref_${userId}_${Date.now().toString(36)}_${suffix}`,
  };
}

function normalizeIdMatch(a?: string, b?: string): boolean {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}

function findAccountIndex(vault: AuthVaultState, identifier: string): number {
  const q = identifier.trim().toLowerCase();
  return vault.accounts.findIndex(
    (acc) =>
      normalizeIdMatch(acc.user.id, q) ||
      normalizeIdMatch(acc.user.username, q) ||
      normalizeIdMatch(acc.user.email, q) ||
      normalizeIdMatch(acc.user.phoneNumber, q) ||
      normalizeIdMatch(acc.user.googleEmail, q)
  );
}

export const serverlessAuthProcessor = {
  async mirrorAuthenticatedSession(user: UserProfile, plainPassword?: string): Promise<void> {
    if (!user?.id) return;
    const vault = readVault();
    const idx = vault.accounts.findIndex((a) => a.user.id === user.id);
    let salt = idx >= 0 ? vault.accounts[idx].passwordSalt : undefined;
    let hash = idx >= 0 ? vault.accounts[idx].passwordHash : undefined;
    if (plainPassword && plainPassword.length >= 1) {
      salt = randomSaltHex();
      hash = await hashPassword(plainPassword, salt);
    }
    const entry: StoredVaultAccount = {
      user,
      passwordSalt: salt,
      passwordHash: hash,
      updatedAt: new Date().toISOString(),
    };
    if (idx >= 0) {
      vault.accounts[idx] = entry;
    } else {
      vault.accounts.unshift(entry);
    }
    writeVault(vault);
  },

  getFounderStatusServerless(): {
    hasOwner: boolean;
    needsBootstrap: boolean;
    ownerDeferred: boolean;
    totalUsers: number;
  } {
    const vault = readVault();
    let savedLen = 0;
    try {
      const raw = localStorage.getItem('motherland_saved_accounts');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        savedLen = parsed.filter((x: any) => x?.role !== 'owner').length;
      }
    } catch {
      savedLen = 0;
    }
    const nonOwnerVault = vault.accounts.filter((a) => a.user.role !== 'owner');
    const total = Math.max(nonOwnerVault.length, savedLen);
    return {
      hasOwner: false,
      needsBootstrap: false,
      ownerDeferred: true,
      totalUsers: total,
    };
  },

  purgeOwnerAccountsFromBrowser(): void {
    try {
      const vault = readVault();
      const kept = vault.accounts.filter((a) => a.user.role !== 'owner');
      if (kept.length !== vault.accounts.length) {
        writeVault({ ...vault, accounts: kept });
      }
      if (typeof localStorage !== 'undefined') {
        const rawSaved = localStorage.getItem('motherland_saved_accounts');
        if (rawSaved) {
          const parsed = JSON.parse(rawSaved);
          if (Array.isArray(parsed)) {
            const nextSaved = parsed.filter((a: any) => a?.role !== 'owner');
            if (nextSaved.length !== parsed.length) {
              localStorage.setItem('motherland_saved_accounts', JSON.stringify(nextSaved));
            }
          }
        }
        const rawCached = localStorage.getItem('motherland_cached_user_profile');
        if (rawCached) {
          const cachedUser = JSON.parse(rawCached);
          if (cachedUser?.role === 'owner') {
            localStorage.removeItem('motherland_cached_user_profile');
            localStorage.removeItem('motherland_auth_token');
            localStorage.removeItem('motherland_refresh_token');
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  },

  getLocalNonOwnerUsersSummary(): { totalUsers: number; countries: Array<{ code: string; count: number }> } {
    const vault = readVault();
    const seen = new Map<string, string>();
    for (const acc of vault.accounts) {
      if (acc.user?.role === 'owner') continue;
      seen.set(acc.user.id, (acc.user.country || 'BD').toUpperCase());
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const rawSaved = localStorage.getItem('motherland_saved_accounts');
        const parsed = rawSaved ? JSON.parse(rawSaved) : [];
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (!item?.id || item?.role === 'owner') continue;
            if (!seen.has(item.id)) {
              seen.set(item.id, String(item.country || 'BD').toUpperCase());
            }
          }
        }
      }
    } catch {
      // ignore
    }
    const countryCounts = new Map<string, number>();
    for (const code of seen.values()) {
      countryCounts.set(code, (countryCounts.get(code) || 0) + 1);
    }
    const countries = Array.from(countryCounts.entries())
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
    return { totalUsers: seen.size, countries };
  },

  async bootstrapFounderServerless(_data: {
    loginNumber: string;
    password: string;
    displayName?: string;
    username?: string;
  }): Promise<AuthResult> {
    throw new Error('Founder & Owner account setup is currently paused. You can sign in as a member or set it up later.');
  },

  async registerServerless(data: RegisterPayload): Promise<AuthResult> {
    const rawId = String(
      data.identifier || data.email || data.phoneNumber || data.username || ''
    ).trim();
    if (!rawId || !data.password || data.password.length < 4) {
      throw new Error('Please enter phone/email and a password (at least 4 characters).');
    }
    const vault = readVault();
    if (findAccountIndex(vault, rawId) >= 0) {
      throw new Error('An account with this identifier already exists on this device. Please Sign In.');
    }

    const isEmail = rawId.includes('@');
    const isPhone = /^\+?\d[\d\s-]{5,}$/.test(rawId);
    const usernameBase = data.username || (isEmail ? rawId.split('@')[0] : rawId);
    let username = sanitizeUsername(usernameBase);
    if (vault.accounts.some((a) => normalizeIdMatch(a.user.username, username))) {
      username = `${username}_${Math.floor(100 + Math.random() * 899)}`;
    }

    const country = data.country || getStoredUserCountry() || 'BD';
    if (country) setStoredUserCountry(country);

    const user = makeDefaultUserProfile({
      id: `ml_u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      username,
      displayName: data.fullName?.trim() || username,
      email: data.email || (isEmail ? rawId : undefined),
      phoneNumber: data.phoneNumber || (isPhone ? rawId : undefined),
      dateOfBirth: data.dateOfBirth,
      gender: data.gender,
      address: data.address,
      bio: data.bio || '',
      website: data.website || '',
      avatar: data.avatar || '',
      coverImage: data.coverImage || '',
      country,
      role: 'user',
      hasPassword: true,
      authProvider: 'password',
    });

    const salt = randomSaltHex();
    const hash = await hashPassword(data.password, salt);
    vault.accounts.unshift({ user, passwordSalt: salt, passwordHash: hash, updatedAt: new Date().toISOString() });
    writeVault(vault);

    const tokens = issueLocalTokens(user.id);
    return {
      token: tokens.token,
      refreshToken: tokens.refreshToken,
      user,
      message: 'Account created in serverless mode.',
    };
  },

  async loginServerless(data: LoginPayload): Promise<AuthResult> {
    const identifier = String(data.identifier || '').trim();
    const password = String(data.password || '');
    if (!identifier || !password) {
      throw new Error('Please enter both identifier and password.');
    }
    const vault = readVault();
    const idx = findAccountIndex(vault, identifier);
    if (idx < 0) {
      throw new Error('Account not found in local vault yet. Please Register or sign in with Google.');
    }
    const record = vault.accounts[idx];
    if (record.passwordSalt && record.passwordHash) {
      const check = await hashPassword(password, record.passwordSalt);
      if (check !== record.passwordHash) {
        throw new Error('Incorrect password.');
      }
    }
    const tokens = issueLocalTokens(record.user.id);
    if (record.user.country) setStoredUserCountry(record.user.country);
    return {
      token: tokens.token,
      refreshToken: tokens.refreshToken,
      user: record.user,
      message: 'Signed in locally.',
    };
  },

  async loginWithFirebaseUserServerless(fbUser: FirebaseUser): Promise<AuthResult> {
    const vault = readVault();
    const email = String(fbUser.email || '').trim();
    const existingIdx = vault.accounts.findIndex(
      (a) =>
        a.user.id === `fb_${fbUser.uid}` ||
        (email && (normalizeIdMatch(a.user.email, email) || normalizeIdMatch(a.user.googleEmail, email)))
    );

    let user: UserProfile;
    if (existingIdx >= 0) {
      const existing = vault.accounts[existingIdx].user;
      user = {
        ...existing,
        displayName: existing.displayName || fbUser.displayName || existing.username,
        avatar: existing.avatar || fbUser.photoURL || '',
        googleConnected: true,
        googleEmail: email || existing.googleEmail,
        isEmailVerified: Boolean(fbUser.emailVerified || existing.isEmailVerified),
        authProvider: 'google',
      };
      vault.accounts[existingIdx].user = user;
      vault.accounts[existingIdx].updatedAt = new Date().toISOString();
    } else {
      const baseHandle = sanitizeUsername(
        email ? email.split('@')[0] : fbUser.displayName || `user_${fbUser.uid.slice(0, 6)}`
      );
      user = makeDefaultUserProfile({
        id: `fb_${fbUser.uid}`,
        username: baseHandle,
        displayName: fbUser.displayName || baseHandle,
        avatar: fbUser.photoURL || '',
        email: email || undefined,
        googleConnected: true,
        googleEmail: email || undefined,
        isEmailVerified: Boolean(fbUser.emailVerified),
        hasPassword: false,
        authProvider: 'google',
        role: 'user',
      });
      vault.accounts.unshift({ user, updatedAt: new Date().toISOString() });
    }
    writeVault(vault);
    const tokens = issueLocalTokens(user.id);
    return {
      token: tokens.token,
      refreshToken: tokens.refreshToken,
      user,
      message: 'Signed in via Google / Firebase.',
    };
  },

  async resetPasswordServerless(identifier: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    const vault = readVault();
    const idx = findAccountIndex(vault, identifier);
    if (idx < 0) {
      throw new Error('Account not found on this device.');
    }
    const salt = randomSaltHex();
    const hash = await hashPassword(newPassword, salt);
    vault.accounts[idx].passwordSalt = salt;
    vault.accounts[idx].passwordHash = hash;
    vault.accounts[idx].updatedAt = new Date().toISOString();
    writeVault(vault);
    return { success: true, message: 'Password updated locally.' };
  },

  updateProfileServerless(
    currentUser: UserProfile | null,
    updates: Partial<UserProfile>
  ): { success: boolean; user: UserProfile } {
    if (!currentUser?.id) {
      throw new Error('Please sign in first.');
    }
    const nextUser: UserProfile = {
      ...currentUser,
      ...updates,
      id: currentUser.id,
    };
    const vault = readVault();
    const idx = vault.accounts.findIndex((a) => a.user.id === nextUser.id);
    if (idx >= 0) {
      vault.accounts[idx] = {
        ...vault.accounts[idx],
        user: nextUser,
        updatedAt: new Date().toISOString(),
      };
    } else {
      vault.accounts.unshift({ user: nextUser, updatedAt: new Date().toISOString() });
    }
    writeVault(vault);
    if (nextUser.country) setStoredUserCountry(nextUser.country);
    return { success: true, user: nextUser };
  },

  findUserByIdServerless(userId: string, fallbackPosts: any[] = []): UserProfile | null {
    const vault = readVault();
    const matched = vault.accounts.find(
      (a) => normalizeIdMatch(a.user.id, userId) || normalizeIdMatch(a.user.username, userId)
    );
    if (matched) return matched.user;

    const fromPost = fallbackPosts.find(
      (p) => p?.author && (normalizeIdMatch(p.author.id, userId) || normalizeIdMatch(p.author.username, userId))
    );
    if (fromPost?.author) {
      return makeDefaultUserProfile({
        id: fromPost.author.id || userId,
        username: fromPost.author.username || 'creator',
        displayName: fromPost.author.displayName || fromPost.author.username || 'MOTHERLAND User',
        avatar: fromPost.author.avatar || '',
        isVerified: Boolean(fromPost.author.isVerified),
      });
    }
    return null;
  },
};

export const SERVERLESS_AUTH_META = {
  id: 'motherland_auth',
  label: 'MOTHERLAND Auth Processor',
  serverless: true,
  isolatedStorageKey: AUTH_VAULT_KEY,
} as const;
