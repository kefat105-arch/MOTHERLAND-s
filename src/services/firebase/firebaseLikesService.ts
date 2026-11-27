import type { User as FirebaseUser } from 'firebase/auth';
import { doc, getDoc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { sanitizeId } from './firebaseShared';

export async function toggleFirestorePostLike(
  firebaseUser: FirebaseUser,
  postIdRaw: string,
  currentlyLiked: boolean
): Promise<void> {
  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const postId = sanitizeId(postIdRaw, 'post');
  const postRef = doc(db, 'social_posts', postId);
  const likeRef = doc(db, 'social_posts', postId, 'likes', uid);
  const batch = writeBatch(db);

  if (currentlyLiked) {
    batch.delete(likeRef);
    batch.update(postRef, {
      likesCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(likeRef, {
      userId: uid,
      postId,
      createdAt: serverTimestamp(),
    });
    batch.update(postRef, {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `social_posts/${postId}/likes/${uid}`);
  }
}

export async function hasUserLikedFirestorePost(
  firebaseUser: FirebaseUser,
  postIdRaw: string
): Promise<boolean> {
  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const postId = sanitizeId(postIdRaw, 'post');
  const likePath = `social_posts/${postId}/likes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'social_posts', postId, 'likes', uid));
    return snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, likePath);
  }
}
