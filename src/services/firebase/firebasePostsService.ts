import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import type { Post } from '../../types';
import {
  clampOptionalUrl,
  clampString,
  sanitizeId,
  sanitizeUsername,
  timestampToMs,
} from './firebaseShared';

export interface FirestoreSocialPost {
  id: string;
  motherlandPostId: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  content: string;
  mediaType: 'none' | 'image' | 'video';
  mediaUrl?: string;
  audience: 'public' | 'only_me';
  likesCount: number;
  commentsCount: number;
  lastCommentId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export async function syncPostToFirestore(
  firebaseUser: FirebaseUser,
  post: Post
): Promise<string> {
  if (!firebaseUser.emailVerified) {
    throw new Error('Verified Google email is required for Firestore writes.');
  }

  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const postId = sanitizeId(post.id, 'post');
  const motherlandPostId = sanitizeId(post.id, 'post');
  const postPath = `social_posts/${postId}`;
  const postRef = doc(db, 'social_posts', postId);

  const authorName = clampString(
    post.author?.displayName || firebaseUser.displayName,
    80,
    'MOTHERLAND User'
  );
  const authorUsername = sanitizeUsername(
    post.author?.username || firebaseUser.email?.split('@')[0] || 'member'
  );
  const authorAvatar = clampOptionalUrl(post.author?.avatar || firebaseUser.photoURL);
  const content = clampString(post.content, 2000, 'Shared on MOTHERLAND');
  const mediaUrl = clampOptionalUrl(post.mediaUrl || post.images?.[0]);
  const mediaType: 'none' | 'image' | 'video' =
    mediaUrl && post.mediaType === 'video'
      ? 'video'
      : mediaUrl && post.mediaType === 'image'
      ? 'image'
      : 'none';
  const audience: 'public' | 'only_me' = post.audience === 'only_me' ? 'only_me' : 'public';

  try {
    const snap = await getDoc(postRef);
    if (snap.exists()) {
      const existingData = snap.data();
      if (existingData?.authorUid === uid) {
        await updateDoc(postRef, {
          content,
          mediaType,
          ...(mediaUrl ? { mediaUrl } : {}),
          authorName,
          ...(authorAvatar ? { authorAvatar } : {}),
          updatedAt: serverTimestamp(),
        });
      }
      return postId;
    }

    const createPayload: Record<string, unknown> = {
      id: postId,
      motherlandPostId,
      authorUid: uid,
      authorName,
      authorUsername,
      content,
      mediaType,
      audience,
      likesCount: 0,
      commentsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (authorAvatar) createPayload.authorAvatar = authorAvatar;
    if (mediaUrl) createPayload.mediaUrl = mediaUrl;

    await setDoc(postRef, createPayload);
    return postId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, postPath);
  }
}

export function subscribeFirestoreSocialPosts(
  firebaseUser: FirebaseUser,
  onPosts: (posts: FirestoreSocialPost[]) => void,
  onError: (err: Error) => void
): () => void {
  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const publicMap = new Map<string, FirestoreSocialPost>();
  const ownMap = new Map<string, FirestoreSocialPost>();

  const emitMerged = () => {
    const combined = new Map<string, FirestoreSocialPost>();
    publicMap.forEach((v, k) => combined.set(k, v));
    ownMap.forEach((v, k) => combined.set(k, v));
    const sorted = Array.from(combined.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
    onPosts(sorted);
  };

  const toPost = (docId: string, data: Record<string, any>): FirestoreSocialPost => ({
    id: String(data.id || docId),
    motherlandPostId: String(data.motherlandPostId || docId),
    authorUid: String(data.authorUid || ''),
    authorName: String(data.authorName || 'MOTHERLAND User'),
    authorUsername: String(data.authorUsername || 'member'),
    authorAvatar: typeof data.authorAvatar === 'string' ? data.authorAvatar : undefined,
    content: String(data.content || ''),
    mediaType:
      data.mediaType === 'image' || data.mediaType === 'video' ? data.mediaType : 'none',
    mediaUrl: typeof data.mediaUrl === 'string' ? data.mediaUrl : undefined,
    audience: data.audience === 'only_me' ? 'only_me' : 'public',
    likesCount: Number(data.likesCount || 0),
    commentsCount: Number(data.commentsCount || 0),
    lastCommentId: typeof data.lastCommentId === 'string' ? data.lastCommentId : undefined,
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  });

  const qPublic = query(
    collection(db, 'social_posts'),
    where('audience', '==', 'public'),
    limit(30)
  );
  const qOwn = query(
    collection(db, 'social_posts'),
    where('authorUid', '==', uid),
    limit(20)
  );

  const unsubPublic = onSnapshot(
    qPublic,
    (snapshot) => {
      publicMap.clear();
      snapshot.docs.forEach((d) => {
        publicMap.set(d.id, toPost(d.id, d.data()));
      });
      emitMerged();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'social_posts');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubOwn = onSnapshot(
    qOwn,
    (snapshot) => {
      ownMap.clear();
      snapshot.docs.forEach((d) => {
        ownMap.set(d.id, toPost(d.id, d.data()));
      });
      emitMerged();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'social_posts');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubPublic();
    unsubOwn();
  };
}
