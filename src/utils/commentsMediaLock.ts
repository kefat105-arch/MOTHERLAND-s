export interface CommentsMediaLockState {
  locked: boolean;
  postId?: string;
  resumeTime?: number;
}

let currentLockState: CommentsMediaLockState = { locked: false };
const listeners = new Set<(state: CommentsMediaLockState) => void>();

export function getCommentsMediaLocked(): boolean {
  return currentLockState.locked;
}

export function setCommentsMediaLock(
  locked: boolean,
  postId?: string,
  resumeTime?: number
): void {
  currentLockState = { locked, postId, resumeTime };
  listeners.forEach((cb) => {
    try {
      cb(currentLockState);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeCommentsMediaLock(
  cb: (state: CommentsMediaLockState) => void
): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
