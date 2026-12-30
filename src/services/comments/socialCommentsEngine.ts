export interface ExternalNestedReply {
  id: string;
  parentId: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorUsername?: string;
  authorAvatar?: string;
  text: string;
  likesCount: number;
  isLiked?: boolean;
  isEdited?: boolean;
  isAutoCreatorReply?: boolean;
  createdAt: string;
}

interface SocialCommentsStoreState {
  /** key: `${userId || 'guest'}::${commentId}` -> boolean */
  likedComments: Record<string, boolean>;
  /** key: commentId -> net delta */
  likeDeltas: Record<string, number>;
  /** key: `${postId}::${parentId}` -> nested replies added locally or via auto-reply */
  repliesByParent: Record<string, ExternalNestedReply[]>;
  /** key: `${postId}::${rootCommentId}` -> true if creator manually replied/seen */
  creatorSeenThreads: Record<string, boolean>;
}

const STORAGE_KEY = 'ml_domain_social_comments_state_v1';

function readStore(): SocialCommentsStoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        likedComments: parsed?.likedComments || {},
        likeDeltas: parsed?.likeDeltas || {},
        repliesByParent: parsed?.repliesByParent || {},
        creatorSeenThreads: parsed?.creatorSeenThreads || {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    likedComments: {},
    likeDeltas: {},
    repliesByParent: {},
    creatorSeenThreads: {},
  };
}

function writeStore(state: SocialCommentsStoreState): void {
  try {
    const keys = Object.keys(state.repliesByParent);
    if (keys.length > 300) {
      for (const k of keys.slice(0, keys.length - 300)) {
        delete state.repliesByParent[k];
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export const socialCommentsEngine = {
  isCommentLiked(commentId: string, userId?: string): boolean {
    const state = readStore();
    return Boolean(state.likedComments[`${userId || 'guest'}::${commentId}`]);
  },

  getDisplayLikeCount(commentId: string, baseCount: number): number {
    const state = readStore();
    const delta = Number(state.likeDeltas[commentId] || 0);
    return Math.max(0, Number(baseCount || 0) + delta);
  },

  toggleExternalCommentLike(
    commentId: string,
    baseCount: number,
    userId?: string
  ): { isLiked: boolean; likesCount: number } {
    const state = readStore();
    const userKey = `${userId || 'guest'}::${commentId}`;
    const wasLiked = Boolean(state.likedComments[userKey]);
    const nextLiked = !wasLiked;
    state.likedComments[userKey] = nextLiked;
    const prevDelta = Number(state.likeDeltas[commentId] || 0);
    const nextDelta = nextLiked ? prevDelta + 1 : Math.max(-Number(baseCount || 0), prevDelta - 1);
    state.likeDeltas[commentId] = nextDelta;
    writeStore(state);
    return {
      isLiked: nextLiked,
      likesCount: Math.max(0, Number(baseCount || 0) + nextDelta),
    };
  },

  getRepliesForParent(postId: string, parentId: string): ExternalNestedReply[] {
    const state = readStore();
    return state.repliesByParent[`${postId}::${parentId}`] || [];
  },

  getAllRepliesForPost(postId: string): Record<string, ExternalNestedReply[]> {
    const state = readStore();
    const out: Record<string, ExternalNestedReply[]> = {};
    const prefix = `${postId}::`;
    for (const [k, list] of Object.entries(state.repliesByParent)) {
      if (k.startsWith(prefix)) {
        const parentId = k.slice(prefix.length);
        out[parentId] = list;
      }
    }
    return out;
  },

  addExternalReply(params: {
    postId: string;
    parentId: string;
    authorId: string;
    authorName: string;
    authorUsername?: string;
    authorAvatar?: string;
    text: string;
    isAutoCreatorReply?: boolean;
  }): ExternalNestedReply {
    const state = readStore();
    const key = `${params.postId}::${params.parentId}`;
    const existing = state.repliesByParent[key] || [];
    const reply: ExternalNestedReply = {
      id: `ext_rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      parentId: params.parentId,
      postId: params.postId,
      authorId: params.authorId,
      authorName: params.authorName,
      authorUsername: params.authorUsername,
      authorAvatar: params.authorAvatar,
      text: params.text.trim(),
      likesCount: 0,
      isLiked: false,
      isAutoCreatorReply: params.isAutoCreatorReply,
      createdAt: new Date().toISOString(),
    };
    state.repliesByParent[key] = [...existing, reply];
    writeStore(state);
    return reply;
  },

  editExternalReply(postId: string, parentId: string, replyId: string, text: string): ExternalNestedReply | null {
    const state = readStore();
    const key = `${postId}::${parentId}`;
    const list = state.repliesByParent[key];
    if (!list) return null;
    let updated: ExternalNestedReply | null = null;
    state.repliesByParent[key] = list.map((r) => {
      if (r.id === replyId) {
        updated = { ...r, text: text.trim(), isEdited: true };
        return updated;
      }
      return r;
    });
    writeStore(state);
    return updated;
  },

  deleteExternalReply(postId: string, parentId: string, replyId: string): void {
    const state = readStore();
    const key = `${postId}::${parentId}`;
    const list = state.repliesByParent[key];
    if (!list) return;
    state.repliesByParent[key] = list.filter((r) => r.id !== replyId);
    writeStore(state);
  },

  toggleExternalReplyLike(postId: string, parentId: string, replyId: string): { isLiked: boolean; likesCount: number } {
    const state = readStore();
    const key = `${postId}::${parentId}`;
    const list = state.repliesByParent[key] || [];
    let result = { isLiked: false, likesCount: 0 };
    state.repliesByParent[key] = list.map((r) => {
      if (r.id !== replyId) return r;
      const nextLiked = !r.isLiked;
      const nextCount = Math.max(0, Number(r.likesCount || 0) + (nextLiked ? 1 : -1));
      result = { isLiked: nextLiked, likesCount: nextCount };
      return { ...r, isLiked: nextLiked, likesCount: nextCount };
    });
    writeStore(state);
    return result;
  },

  markCreatorSeenThread(postId: string, rootCommentId: string): void {
    const state = readStore();
    state.creatorSeenThreads[`${postId}::${rootCommentId}`] = true;
    writeStore(state);
  },

  isCreatorSeenThread(postId: string, rootCommentId: string): boolean {
    const state = readStore();
    return Boolean(state.creatorSeenThreads[`${postId}::${rootCommentId}`]);
  },
};
