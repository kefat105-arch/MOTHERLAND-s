import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { clampOptionalUrl, clampString, sanitizeId, timestampToMs } from './firebaseShared';
import type { FirestoreSocialPost } from './firebasePostsService';

export interface FirestorePostComment {
  id: string;
  postId: string;
  postAuthorUid: string;
  postAudience: 'public' | 'only_me';
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAtMs: number;
}

export async function addFirestorePostComment(
  firebaseUser: FirebaseUser,
  post: FirestoreSocialPost,
  rawText: string
): Promise<string> {
  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const postId = sanitizeId(post.id, 'post');
  const commentId = sanitizeId(`cmt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, 'cmt');
  const text = clampString(rawText, 1000);
  if (!text) {
    throw new Error('Comment text cannot be empty.');
  }

  const authorName = clampString(firebaseUser.displayName, 80, 'MOTHERLAND User');
  const authorAvatar = clampOptionalUrl(firebaseUser.photoURL);

  const postRef = doc(db, 'social_posts', postId);
  const commentRef = doc(db, 'social_posts', postId, 'comments', commentId);
  const batch = writeBatch(db);

  const commentPayload: Record<string, unknown> = {
    id: commentId,
    postId,
    postAuthorUid: post.authorUid,
    postAudience: post.audience,
    authorUid: uid,
    authorName,
    text,
    createdAt: serverTimestamp(),
  };
  if (authorAvatar) commentPayload.authorAvatar = authorAvatar;

  batch.set(commentRef, commentPayload);
  batch.update(postRef, {
    commentsCount: increment(1),
    lastCommentId: commentId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return commentId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `social_posts/${postId}/comments/${commentId}`);
  }
}

export function subscribeFirestorePostComments(
  postIdRaw: string,
  onComments: (comments: FirestorePostComment[]) => void,
  onError: (err: Error) => void
): () => void {
  const postId = sanitizeId(postIdRaw, 'post');
  const path = `social_posts/${postId}/comments`;
  const q = query(collection(db, 'social_posts', postId, 'comments'), where('postId', '==', postId), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: FirestorePostComment[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          postId: String(data.postId || postId),
          postAuthorUid: String(data.postAuthorUid || ''),
          postAudience: data.postAudience === 'only_me' ? 'only_me' : 'public',
          authorUid: String(data.authorUid || ''),
          authorName: String(data.authorName || 'Member'),
          authorAvatar: typeof data.authorAvatar === 'string' ? data.authorAvatar : undefined,
          text: String(data.text || ''),
          createdAtMs: timestampToMs(data.createdAt),
        };
      });
      list.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onComments(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
