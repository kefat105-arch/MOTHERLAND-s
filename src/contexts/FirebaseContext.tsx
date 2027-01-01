import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User as FirebaseUser,
  type UserCredential,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, firebaseProjectInfo, googleProvider } from '../firebase';
import {
  api,
  setCachedUserProfile,
  setStoredAuthToken,
  setStoredRefreshToken,
  saveAccount,
} from '../api';
import type { Post, UserProfile } from '../types';
import {
  subscribeFirestoreSocialPosts,
  syncPostToFirestore,
  syncUserProfileToFirestore,
  type FirestoreSocialPost,
} from '../services/firebaseSocialService';
import { serverlessAuthProcessor } from '../services/motherland/serverlessAuthProcessor';
import { isMotherlandServerAvailable } from '../services/offlineVideoEngine';
import { getStoredUserCountry, setStoredUserCountry } from '../services/countryCatalog';

export const FIREBASE_AUTH_SESSION_EVENT = 'motherland:firebase-auth-session';

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null;
  isAuthReady: boolean;
  firestorePosts: FirestoreSocialPost[];
  isSyncing: boolean;
  firebaseError: string;
  projectId: string;
  databaseId: string;
  clearFirebaseError: () => void;
  signInWithFirebaseGoogle: () => Promise<UserProfile>;
  connectFirebaseOnly: (motherlandUser: UserProfile | null) => Promise<FirebaseUser>;
  syncPostToCloud: (post: Post) => Promise<void>;
  syncPostsBatchToCloud: (posts: Post[]) => Promise<number>;
  signOutFirebase: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

let gsiScriptLoadingPromise: Promise<boolean> | null = null;

function loadGoogleIdentityScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as any).google?.accounts?.oauth2) return Promise.resolve(true);
  if (gsiScriptLoadingPromise) return gsiScriptLoadingPromise;
  gsiScriptLoadingPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-ml-gsi="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean((window as any).google?.accounts?.oauth2)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      window.setTimeout(() => resolve(Boolean((window as any).google?.accounts?.oauth2)), 3500);
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.dataset.mlGsi = '1';
    s.onload = () => resolve(Boolean((window as any).google?.accounts?.oauth2));
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return gsiScriptLoadingPromise;
}

async function requestGoogleAccessTokenViaGis(): Promise<string | null> {
  const clientId = String((firebaseConfig as any)?.oAuthClientId || '').trim();
  if (!clientId) return null;
  const loaded = await loadGoogleIdentityScript();
  const oauth2 = (window as any)?.google?.accounts?.oauth2;
  if (!loaded || !oauth2?.initTokenClient) return null;

  return new Promise<string | null>((resolve) => {
    let settled = false;
    const finish = (token: string | null) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };
    const timer = window.setTimeout(() => finish(null), 45000);
    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: 'openid email profile',
        callback: (resp: any) => {
          window.clearTimeout(timer);
          if (resp?.access_token) {
            finish(String(resp.access_token));
          } else {
            finish(null);
          }
        },
        error_callback: () => {
          window.clearTimeout(timer);
          finish(null);
        },
      });
      client.requestAccessToken({ prompt: 'select_account' });
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

async function establishSessionFromGoogleAccessToken(accessToken: string): Promise<UserProfile | null> {
  if (isMotherlandServerAvailable()) {
    try {
      const authRes = await api.loginWithGoogle(accessToken);
      if (authRes?.user) {
        return authRes.user;
      }
    } catch {
      // Fall back to direct browser Google UserInfo + serverless session
    }
  }
  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoRes.ok) return null;
    const gInfo: any = await infoRes.json();
    const email = String(gInfo?.email || '').trim().toLowerCase();
    if (!email) return null;
    const pseudoFbUser = {
      uid: String(gInfo.sub || email),
      email,
      displayName: String(gInfo.name || email.split('@')[0]),
      photoURL: String(gInfo.picture || ''),
      emailVerified: Boolean(gInfo.email_verified ?? true),
    } as FirebaseUser;
    const authRes = await serverlessAuthProcessor.loginWithFirebaseUserServerless(pseudoFbUser);
    if (authRes?.token) {
      setStoredAuthToken(authRes.token);
      if (authRes.refreshToken) setStoredRefreshToken(authRes.refreshToken);
      if (authRes.user) {
        if (!authRes.user.country) {
          authRes.user.country = getStoredUserCountry();
        } else {
          setStoredUserCountry(authRes.user.country);
        }
        setCachedUserProfile(authRes.user);
        saveAccount(authRes.user, authRes.token, authRes.refreshToken);
      }
    }
    return authRes?.user || null;
  } catch {
    return null;
  }
}

async function establishMotherlandSessionFromFirebaseUser(
  fbUser: FirebaseUser,
  googleAccessToken?: string
): Promise<UserProfile> {
  let idToken = '';
  try {
    idToken = await fbUser.getIdToken();
  } catch {
    idToken = '';
  }

  let authRes: any = null;
  if (idToken && isMotherlandServerAvailable()) {
    try {
      authRes = await api.loginWithFirebase(idToken, googleAccessToken);
    } catch {
      authRes = null;
    }
  }

  if (!authRes?.user) {
    authRes = await serverlessAuthProcessor.loginWithFirebaseUserServerless(fbUser);
    if (authRes?.token) {
      setStoredAuthToken(authRes.token);
      if (authRes.refreshToken) setStoredRefreshToken(authRes.refreshToken);
      if (authRes.user) {
        if (!authRes.user.country) {
          authRes.user.country = getStoredUserCountry();
        } else {
          setStoredUserCountry(authRes.user.country);
        }
        setCachedUserProfile(authRes.user);
        saveAccount(authRes.user, authRes.token, authRes.refreshToken);
      }
    }
  }

  if (!authRes?.user) {
    throw new Error(authRes?.message || 'Could not establish MOTHERLAND session');
  }

  // Non-blocking Firestore profile sync
  await syncUserProfileToFirestore(fbUser, authRes.user).catch(() => {});
  return authRes.user;
}

function isInsideIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function formatFriendlyGoogleError(err: any): string {
  const code = String(err?.code || '');
  const rawMsg = String(err?.message || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google সাইন-ইন বাতিল করা হয়েছে। আবার চেষ্টা করুন।';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `এই ডোমেইন (${host}) Firebase Authorized Domains-এ যুক্ত করা নেই।`;
  }
  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported' ||
    rawMsg.includes('POPUP_IFRAME_BLOCKED')
  ) {
    return isInsideIframe()
      ? 'প্রিভিউ ফ্রেম (iframe)-এর ভেতর ব্রাউজার Google পপ-আপ ব্লক করেছে। নিচের "Open in Full Tab" বাটনে ক্লিক করে নতুন ট্যাবে Google লগইন করুন।'
      : 'ব্রাউজার Google পপ-আপ ব্লক করেছে। ব্রাউজারে পপ-আপ চালু করুন বা আবার চেষ্টা করুন।';
  }
  if (code === 'auth/internal-error') {
    return isInsideIframe()
      ? 'Google সাইন-ইন পপ-আপ খুলতে পারেনি (iframe বা থার্ড-পার্টি কুকি ব্লক)। নিচের "Open in Full Tab" দিয়ে নতুন ট্যাবে খুলুন।'
      : 'Google সাইন-ইন সার্ভারে সাময়িক সমস্যা হয়েছে। একটু পর আবার চেষ্টা করুন।';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase প্রজেক্টে Google Sign-In চালু করা নেই।';
  }
  if (code === 'auth/network-request-failed') {
    return 'নেটওয়ার্ক সংযোগ বিচ্ছিন্ন রয়েছে। ইন্টারনেট চেক করে আবার চেষ্টা করুন।';
  }
  return rawMsg || 'Google sign-in failed';
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [firestorePosts, setFirestorePosts] = useState<FirestoreSocialPost[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [firebaseError, setFirebaseError] = useState('');

  useEffect(() => {
    void loadGoogleIdentityScript().catch(() => false);

    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setIsAuthReady(true);
    });

    // Complete pending redirect sign-in if the browser returned from Google OAuth redirect
    void getRedirectResult(auth)
      .then(async (result) => {
        if (!result?.user) return;
        const cred = GoogleAuthProvider.credentialFromResult(result);
        const userProfile = await establishMotherlandSessionFromFirebaseUser(
          result.user,
          cred?.accessToken
        ).catch(() => null);
        if (userProfile && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(FIREBASE_AUTH_SESSION_EVENT, { detail: { user: userProfile } })
          );
        }
      })
      .catch(() => {});

    return () => unsub();
  }, []);

  // Attach Firestore onSnapshot listener ONLY when auth is ready & user is signed in
  useEffect(() => {
    if (!isAuthReady || !firebaseUser) {
      setFirestorePosts([]);
      return;
    }

    const unsub = subscribeFirestoreSocialPosts(
      firebaseUser,
      (posts) => {
        setFirestorePosts(posts);
      },
      (err) => {
        setFirebaseError(err.message);
      }
    );
    return () => unsub();
  }, [isAuthReady, firebaseUser]);

  const signInWithFirebaseGoogle = useCallback(async (): Promise<UserProfile> => {
    setFirebaseError('');
    setIsSyncing(true);
    try {
      let result: UserCredential | null = null;
      let popupErr: any = null;

      try {
        result = await signInWithPopup(auth, googleProvider);
      } catch (err: any) {
        popupErr = err;
      }

      if (result?.user) {
        const credential = GoogleAuthProvider.credentialFromResult(result);
        return await establishMotherlandSessionFromFirebaseUser(
          result.user,
          credential?.accessToken
        );
      }

      const code = String(popupErr?.code || '');
      const isUserCancel =
        code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';

      if (!isUserCancel) {
        // Fallback 1: Google Identity Services token -> Firebase credential OR Google userinfo session
        const hasGisClient = Boolean(String((firebaseConfig as any)?.oAuthClientId || '').trim());
        const gisAccessToken = hasGisClient
          ? await requestGoogleAccessTokenViaGis().catch(() => null)
          : null;
        if (gisAccessToken) {
          try {
            const fbCred = GoogleAuthProvider.credential(null, gisAccessToken);
            const credRes = await signInWithCredential(auth, fbCred);
            return await establishMotherlandSessionFromFirebaseUser(credRes.user, gisAccessToken);
          } catch {
            const directUser = await establishSessionFromGoogleAccessToken(gisAccessToken);
            if (directUser) return directUser;
          }
        }

        // Fallback 2: Top-level Firebase Redirect flow ONLY outside iframes
        const blockedOrUnsupported =
          code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/web-storage-unsupported' ||
          code === 'auth/internal-error';
        if (blockedOrUnsupported) {
          if (!isInsideIframe()) {
            await signInWithRedirect(auth, googleProvider);
            return await new Promise<UserProfile>(() => {});
          }
          throw new Error('POPUP_IFRAME_BLOCKED');
        }
      }

      throw new Error(formatFriendlyGoogleError(popupErr));
    } catch (err: any) {
      const msg = formatFriendlyGoogleError(err);
      setFirebaseError(msg);
      throw new Error(msg);
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const connectFirebaseOnly = useCallback(
    async (motherlandUser: UserProfile | null): Promise<FirebaseUser> => {
      setFirebaseError('');
      setIsSyncing(true);
      try {
        let result: UserCredential | null = null;
        let popupErr: any = null;
        try {
          result = await signInWithPopup(auth, googleProvider);
        } catch (err: any) {
          popupErr = err;
        }

        if (!result?.user) {
          const code = String(popupErr?.code || '');
          const isCancel =
            code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
          if (!isCancel) {
            const hasGisClient = Boolean(String((firebaseConfig as any)?.oAuthClientId || '').trim());
            const gisToken = hasGisClient
              ? await requestGoogleAccessTokenViaGis().catch(() => null)
              : null;
            if (gisToken) {
              const fbCred = GoogleAuthProvider.credential(null, gisToken);
              result = await signInWithCredential(auth, fbCred);
            } else if (
              code === 'auth/popup-blocked' ||
              code === 'auth/operation-not-supported-in-this-environment' ||
              code === 'auth/web-storage-unsupported' ||
              code === 'auth/internal-error'
            ) {
              if (!isInsideIframe()) {
                await signInWithRedirect(auth, googleProvider);
                return await new Promise<FirebaseUser>(() => {});
              }
              throw new Error('POPUP_IFRAME_BLOCKED');
            }
          }
        }

        if (!result?.user) {
          throw new Error(formatFriendlyGoogleError(popupErr));
        }

        if (motherlandUser) {
          await syncUserProfileToFirestore(result.user, motherlandUser).catch(() => {});
        }
        return result.user;
      } catch (err: any) {
        const msg = formatFriendlyGoogleError(err);
        setFirebaseError(msg);
        throw new Error(msg);
      } finally {
        setIsSyncing(false);
      }
    },
    []
  );

  const syncPostToCloud = useCallback(
    async (post: Post) => {
      if (!firebaseUser || !firebaseUser.emailVerified) return;
      try {
        await syncPostToFirestore(firebaseUser, post);
      } catch (err: any) {
        setFirebaseError(err?.message || 'Failed to sync post to Firestore');
      }
    },
    [firebaseUser]
  );

  const syncPostsBatchToCloud = useCallback(
    async (posts: Post[]): Promise<number> => {
      if (!firebaseUser) {
        throw new Error('Connect Google / Firebase first to sync posts.');
      }
      setIsSyncing(true);
      setFirebaseError('');
      let count = 0;
      try {
        const targets = posts.filter((p) => p.source === 'motherland').slice(0, 15);
        for (const p of targets) {
          await syncPostToFirestore(firebaseUser, p);
          count += 1;
        }
        return count;
      } catch (err: any) {
        setFirebaseError(err?.message || 'Batch sync failed');
        throw err;
      } finally {
        setIsSyncing(false);
      }
    },
    [firebaseUser]
  );

  const signOutFirebase = useCallback(async () => {
    try {
      await signOut(auth);
      setFirestorePosts([]);
    } catch (err: any) {
      setFirebaseError(err?.message || 'Failed to disconnect Firebase session');
    }
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        isAuthReady,
        firestorePosts,
        isSyncing,
        firebaseError,
        projectId: firebaseProjectInfo.projectId,
        databaseId: firebaseProjectInfo.databaseId,
        clearFirebaseError: () => setFirebaseError(''),
        signInWithFirebaseGoogle,
        connectFirebaseOnly,
        syncPostToCloud,
        syncPostsBatchToCloud,
        signOutFirebase,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
