import type { User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import type { UserProfile } from '../../types';
import {
  clampOptionalUrl,
  clampString,
  sanitizeId,
  sanitizeUsername,
} from './firebaseShared';

export async function syncUserProfileToFirestore(
  firebaseUser: FirebaseUser,
  motherlandUser: UserProfile
): Promise<void> {
  if (!firebaseUser.emailVerified) return;

  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const motherlandUserId = sanitizeId(motherlandUser.id, 'usr');
  const username = sanitizeUsername(
    motherlandUser.username || firebaseUser.email?.split('@')[0] || 'member'
  );
  const displayName = clampString(
    motherlandUser.displayName || firebaseUser.displayName,
    80,
    username
  );
  const avatar = clampOptionalUrl(motherlandUser.avatar || firebaseUser.photoURL);
  const bio = clampString(motherlandUser.bio, 300);

  const publicRef = doc(db, 'public_profiles', uid);
  const publicPath = `public_profiles/${uid}`;
  const publicPayload: Record<string, unknown> = {
    uid,
    motherlandUserId,
    username,
    displayName,
    updatedAt: serverTimestamp(),
  };
  if (avatar) publicPayload.avatar = avatar;
  if (bio) publicPayload.bio = bio;

  try {
    const existingPublic = await getDoc(publicRef);
    if (existingPublic.exists()) {
      await updateDoc(publicRef, {
        motherlandUserId,
        username,
        displayName,
        ...(avatar ? { avatar } : {}),
        ...(bio ? { bio } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(publicRef, publicPayload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, publicPath);
  }

  const email = clampString(firebaseUser.email || motherlandUser.email, 160);
  if (!email || email.length < 3) return;

  const privateRef = doc(db, 'users', uid, 'private', 'account');
  const privatePath = `users/${uid}/private/account`;

  try {
    const existingPrivate = await getDoc(privateRef);
    if (existingPrivate.exists()) {
      await updateDoc(privateRef, {
        motherlandUserId,
        email,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(privateRef, {
        uid,
        motherlandUserId,
        email,
        provider: 'google',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, privatePath);
  }
}
