import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, firebaseProjectInfo, googleProvider } from '../firebase';
import { api } from '../api';
import type { Post, UserProfile } from '../types';
import {
  subscribeFirestoreSocialPosts,
  syncPostToFirestore,
  syncUserProfileToFirestore,
  type FirestoreSocialPost,
} from '../services/firebaseSocialService';
import { serverlessAuthProcessor } from '../services/motherland/serverlessAuthProcessor';
import { setCachedUserProfile, setStoredAuthToken, setStoredRefreshToken, saveAccount } from '../api';
import { isMotherlandServerAvailable } from '../services/offlineVideoEngine';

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

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [firestorePosts, setFirestorePosts] = useState<FirestoreSocialPost[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [firebaseError, setFirebaseError] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setIsAuthReady(true);
    });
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
      const result = await signInWithPopup(auth, googleProvider);
      const idToken = await result.user.getIdToken();
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const googleAccessToken = credential?.accessToken;

      let authRes: any = null;
      if (isMotherlandServerAvailable()) {
        try {
          authRes = await api.loginWithFirebase(idToken, googleAccessToken);
        } catch {
          authRes = null;
        }
      }
      if (!authRes) {
        authRes = await serverlessAuthProcessor.loginWithFirebaseUserServerless(result.user);
        if (authRes?.token) {
          setStoredAuthToken(authRes.token);
          if (authRes.refreshToken) setStoredRefreshToken(authRes.refreshToken);
          if (authRes.user) {
            setCachedUserProfile(authRes.user);
            saveAccount(authRes.user, authRes.token, authRes.refreshToken);
          }
        }
      }
      if (!authRes?.user) {
        throw new Error(authRes?.message || 'Could not establish MOTHERLAND session');
      }

      // Sync verified profile into Firestore (non-blocking if Firestore write succeeds/errors safely)
      await syncUserProfileToFirestore(result.user, authRes.user).catch(() => {});
      return authRes.user;
    } catch (err: any) {
      const msg = err?.message || 'Firebase Google sign-in failed';
      setFirebaseError(msg);
      throw err;
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const connectFirebaseOnly = useCallback(
    async (motherlandUser: UserProfile | null): Promise<FirebaseUser> => {
      setFirebaseError('');
      setIsSyncing(true);
      try {
        const result = await signInWithPopup(auth, googleProvider);
        if (motherlandUser) {
          await syncUserProfileToFirestore(result.user, motherlandUser);
        }
        return result.user;
      } catch (err: any) {
        const msg = err?.message || 'Could not connect Google account to Firebase';
        setFirebaseError(msg);
        throw err;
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
