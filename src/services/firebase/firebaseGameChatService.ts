import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { clampOptionalUrl, clampString, sanitizeId, timestampToMs } from './firebaseShared';

export interface GameChatPlayer {
  uid: string;
  displayName: string;
  avatar?: string;
  lastSeenMs: number;
}

export interface GameChatMessageItem {
  id: string;
  gameId: string;
  senderUid: string;
  senderName: string;
  senderAvatar?: string;
  text: string;
  createdAtMs: number;
  source: 'firestore' | 'ws';
}

export async function joinFirestoreGameChatRoom(
  firebaseUser: FirebaseUser,
  gameId: string,
  gameTitle: string,
  profile: { displayName: string; avatar?: string }
): Promise<void> {
  if (!firebaseUser?.emailVerified) return;
  const cleanGameId = sanitizeId(gameId, 'game');
  const cleanUid = sanitizeId(firebaseUser.uid, 'user');
  const roomPath = `game_chats/${cleanGameId}`;
  const presencePath = `game_chats/${cleanGameId}/presence/${cleanUid}`;

  try {
    await setDoc(
      doc(db, 'game_chats', cleanGameId),
      {
        gameId: cleanGameId,
        gameTitle: clampString(gameTitle, 120, 'MOTHERLAND Game'),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, roomPath);
  }

  try {
    const cleanAvatar = clampOptionalUrl(profile.avatar || firebaseUser.photoURL);
    await setDoc(
      doc(db, 'game_chats', cleanGameId, 'presence', cleanUid),
      {
        uid: cleanUid,
        gameId: cleanGameId,
        displayName: clampString(
          profile.displayName || firebaseUser.displayName,
          80,
          'Player'
        ),
        ...(cleanAvatar ? { avatar: cleanAvatar } : {}),
        active: true,
        lastSeenAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, presencePath);
  }
}

export async function leaveFirestoreGameChatRoom(
  firebaseUser: FirebaseUser | null,
  gameId: string
): Promise<void> {
  if (!firebaseUser?.emailVerified) return;
  const cleanGameId = sanitizeId(gameId, 'game');
  const cleanUid = sanitizeId(firebaseUser.uid, 'user');
  const presencePath = `game_chats/${cleanGameId}/presence/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'game_chats', cleanGameId, 'presence', cleanUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, presencePath);
  }
}

export async function sendFirestoreGameChatMessage(
  firebaseUser: FirebaseUser,
  gameId: string,
  text: string,
  profile: { displayName: string; avatar?: string }
): Promise<string> {
  if (!firebaseUser?.emailVerified) {
    throw new Error('Verified Google/Firebase session required.');
  }
  const cleanGameId = sanitizeId(gameId, 'game');
  const cleanUid = sanitizeId(firebaseUser.uid, 'user');
  const cleanText = clampString(text, 500, '');
  if (!cleanText) {
    throw new Error('Message cannot be empty.');
  }

  const msgId = `gm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const msgPath = `game_chats/${cleanGameId}/messages/${msgId}`;
  const cleanAvatar = clampOptionalUrl(profile.avatar || firebaseUser.photoURL);

  try {
    await setDoc(doc(db, 'game_chats', cleanGameId, 'messages', msgId), {
      id: msgId,
      gameId: cleanGameId,
      senderUid: cleanUid,
      senderName: clampString(
        profile.displayName || firebaseUser.displayName,
        80,
        'Player'
      ),
      ...(cleanAvatar ? { senderAvatar: cleanAvatar } : {}),
      text: cleanText,
      createdAt: serverTimestamp(),
    });
    return msgId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, msgPath);
  }
}

export function subscribeFirestoreGameChat(
  firebaseUser: FirebaseUser | null,
  gameId: string,
  onMessages: (msgs: GameChatMessageItem[]) => void,
  onPlayers: (players: GameChatPlayer[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!firebaseUser) {
    return () => {};
  }
  const cleanGameId = sanitizeId(gameId, 'game');
  const msgsPath = `game_chats/${cleanGameId}/messages`;
  const presencePath = `game_chats/${cleanGameId}/presence`;

  const msgsQuery = query(
    collection(db, 'game_chats', cleanGameId, 'messages'),
    where('gameId', '==', cleanGameId),
    orderBy('createdAt', 'desc'),
    limit(60)
  );

  const presenceQuery = query(
    collection(db, 'game_chats', cleanGameId, 'presence'),
    where('gameId', '==', cleanGameId),
    where('active', '==', true),
    limit(50)
  );

  const unsubMsgs = onSnapshot(
    msgsQuery,
    (snap) => {
      const list: GameChatMessageItem[] = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, any>;
          return {
            id: String(data.id || d.id),
            gameId: String(data.gameId || cleanGameId),
            senderUid: String(data.senderUid || ''),
            senderName: String(data.senderName || 'Player'),
            senderAvatar: typeof data.senderAvatar === 'string' ? data.senderAvatar : undefined,
            text: String(data.text || ''),
            createdAtMs: timestampToMs(data.createdAt),
            source: 'firestore' as const,
          };
        })
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
      onMessages(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, msgsPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  const unsubPresence = onSnapshot(
    presenceQuery,
    (snap) => {
      const players: GameChatPlayer[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, any>;
        return {
          uid: String(data.uid || d.id),
          displayName: String(data.displayName || 'Player'),
          avatar: typeof data.avatar === 'string' ? data.avatar : undefined,
          lastSeenMs: timestampToMs(data.lastSeenAt),
        };
      });
      onPlayers(players);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, presencePath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );

  return () => {
    unsubMsgs();
    unsubPresence();
  };
}
