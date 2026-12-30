import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { clampOptionalUrl, clampString, sanitizeId, timestampToMs } from './firebaseShared';

export interface FirestoreMovieComment {
  id: string;
  movieId: string;
  authorUid: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAtMs: number;
}

export interface FirestoreMovieState {
  movieId: string;
  likesCount: number;
  commentsCount: number;
  isLiked: boolean;
}

export function normalizeFirestoreMovieId(rawMovieId: string): string {
  return sanitizeId(rawMovieId, 'mov');
}

export async function ensureFirestoreMovieDoc(
  movieIdRaw: string,
  title: string
): Promise<string> {
  const movieId = normalizeFirestoreMovieId(movieIdRaw);
  const movieRef = doc(db, 'movie_items', movieId);
  try {
    const snap = await getDoc(movieRef);
    if (!snap.exists()) {
      await setDoc(movieRef, {
        id: movieId,
        title: clampString(title, 180, 'Movie'),
        likesCount: 0,
        commentsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return movieId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `movie_items/${movieId}`);
  }
}

export async function fetchFirestoreMovieState(
  movieIdRaw: string,
  firebaseUser?: FirebaseUser | null
): Promise<FirestoreMovieState> {
  const movieId = normalizeFirestoreMovieId(movieIdRaw);
  try {
    const movieSnap = await getDoc(doc(db, 'movie_items', movieId));
    const data = movieSnap.exists() ? movieSnap.data() : null;
    let isLiked = false;
    if (firebaseUser && movieSnap.exists()) {
      const uid = sanitizeId(firebaseUser.uid, 'fb');
      const likeSnap = await getDoc(doc(db, 'movie_items', movieId, 'likes', uid));
      isLiked = likeSnap.exists();
    }
    return {
      movieId,
      likesCount: Number(data?.likesCount || 0),
      commentsCount: Number(data?.commentsCount || 0),
      isLiked,
    };
  } catch {
    return { movieId, likesCount: 0, commentsCount: 0, isLiked: false };
  }
}

export async function toggleFirestoreMovieLike(
  firebaseUser: FirebaseUser,
  movieIdRaw: string,
  movieTitle: string,
  currentlyLiked: boolean
): Promise<void> {
  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const movieId = await ensureFirestoreMovieDoc(movieIdRaw, movieTitle);
  const movieRef = doc(db, 'movie_items', movieId);
  const likeRef = doc(db, 'movie_items', movieId, 'likes', uid);
  const batch = writeBatch(db);

  if (currentlyLiked) {
    batch.delete(likeRef);
    batch.update(movieRef, {
      likesCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(likeRef, {
      userId: uid,
      movieId,
      createdAt: serverTimestamp(),
    });
    batch.update(movieRef, {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `movie_items/${movieId}/likes/${uid}`);
  }
}

export async function addFirestoreMovieComment(
  firebaseUser: FirebaseUser,
  movieIdRaw: string,
  movieTitle: string,
  rawText: string
): Promise<string> {
  const uid = sanitizeId(firebaseUser.uid, 'fb');
  const movieId = await ensureFirestoreMovieDoc(movieIdRaw, movieTitle);
  const commentId = sanitizeId(
    `mcmt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    'mcmt'
  );
  const text = clampString(rawText, 1000);
  if (!text) {
    throw new Error('Comment text cannot be empty.');
  }

  const authorName = clampString(firebaseUser.displayName, 80, 'MOTHERLAND User');
  const authorAvatar = clampOptionalUrl(firebaseUser.photoURL);

  const movieRef = doc(db, 'movie_items', movieId);
  const commentRef = doc(db, 'movie_items', movieId, 'comments', commentId);
  const batch = writeBatch(db);

  const payload: Record<string, unknown> = {
    id: commentId,
    movieId,
    authorUid: uid,
    authorName,
    text,
    createdAt: serverTimestamp(),
  };
  if (authorAvatar) payload.authorAvatar = authorAvatar;

  batch.set(commentRef, payload);
  batch.update(movieRef, {
    commentsCount: increment(1),
    lastCommentId: commentId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return commentId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `movie_items/${movieId}/comments/${commentId}`);
  }
}

export async function fetchFirestoreMovieCommentsOnce(
  movieIdRaw: string
): Promise<FirestoreMovieComment[]> {
  const movieId = normalizeFirestoreMovieId(movieIdRaw);
  try {
    const q = query(
      collection(db, 'movie_items', movieId, 'comments'),
      where('movieId', '==', movieId),
      limit(60)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        movieId: String(data.movieId || movieId),
        authorUid: String(data.authorUid || ''),
        authorName: String(data.authorName || 'Member'),
        authorAvatar: typeof data.authorAvatar === 'string' ? data.authorAvatar : undefined,
        text: String(data.text || ''),
        createdAtMs: timestampToMs(data.createdAt),
      };
    });
    list.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return list;
  } catch {
    return [];
  }
}

export function subscribeFirestoreMovieComments(
  movieIdRaw: string,
  onComments: (comments: FirestoreMovieComment[]) => void,
  onError?: (err: Error) => void
): () => void {
  const movieId = normalizeFirestoreMovieId(movieIdRaw);
  const path = `movie_items/${movieId}/comments`;
  const q = query(
    collection(db, 'movie_items', movieId, 'comments'),
    where('movieId', '==', movieId),
    limit(60)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: FirestoreMovieComment[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          movieId: String(data.movieId || movieId),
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
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
