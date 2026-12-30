/**
 * Isolated Serverless MOTHERLAND Social, Messenger, Creators & Video Publishing Engine
 *
 * Ensures EVERY remaining interactive user action across MOTHERLAND runs smoothly
 * even if the Express server shuts down completely:
 * - Creating & fetching local Shorts and Long Videos
 * - Video Likes / Saves / Followed Creators tracking
 * - Friends requests, accept/reject, follow/block, user search
 * - Notifications inbox & read state
 * - Full Messenger Conversations & Chat Messages (send, reply, edit, delete, react, pin)
 */

import type {
  ChatAttachment,
  ChatMessage,
  ChatReplySnapshot,
  Conversation,
  FollowedCreatorRecord,
  FriendRequest,
  LongVideo,
  NotificationItem,
  PlatformSource,
  ShortVideo,
  UserProfile,
} from '../../types';
import { setFollowedCreatorsForFeed } from '../feedIntelligence';
import { getLocalSavedCollection } from '../serverlessFallbackStore';
import { safeStorageSetItem } from '../../utils/safeStorage';

const INTERACTIONS_KEY = 'ml_domain_interactions_v1';
const FOLLOWED_CREATORS_KEY = 'ml_domain_followed_creators_v1';
const LOCAL_VIDEOS_KEY = 'ml_domain_local_videos_v1';
const SOCIAL_GRAPH_KEY = 'ml_domain_social_graph_v1';
const NOTIFICATIONS_KEY = 'ml_domain_notifications_v1';
const MESSENGER_KEY = 'ml_domain_messenger_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    safeStorageSetItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota issues cleanly
  }
}

function makeFallbackUser(id: string, displayName = 'MOTHERLAND Creator', avatar = ''): UserProfile {
  return {
    id,
    username: id.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase() || 'creator',
    displayName,
    avatar,
    coverImage: '',
    bio: '',
    joinedDate: new Date().toISOString(),
    friendsCount: 0,
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    privacy: {
      profileVisibility: 'public',
      showOnlineStatus: true,
      allowDirectMessages: 'everyone',
      showContactInfo: true,
    },
  };
}

export const serverlessInteractionsEngine = {
  // 1. LOCAL SHORTS & LONG VIDEOS UPLOAD
  getLocalCreatedShorts(): ShortVideo[] {
    const store = readJson<{ shorts: ShortVideo[]; longVideos: LongVideo[] }>(LOCAL_VIDEOS_KEY, {
      shorts: [],
      longVideos: [],
    });
    return Array.isArray(store.shorts) ? store.shorts : [];
  },

  getLocalCreatedLongVideos(): LongVideo[] {
    const store = readJson<{ shorts: ShortVideo[]; longVideos: LongVideo[] }>(LOCAL_VIDEOS_KEY, {
      shorts: [],
      longVideos: [],
    });
    return Array.isArray(store.longVideos) ? store.longVideos : [];
  },

  createShortServerless(
    data: {
      videoUrl: string;
      thumbnailUrl?: string;
      title: string;
      caption?: string;
      hashtags?: string[];
      durationSeconds: number;
      aspectRatio?: string;
    },
    currentUser: UserProfile | null
  ): { short: ShortVideo } {
    const store = readJson<{ shorts: ShortVideo[]; longVideos: LongVideo[] }>(LOCAL_VIDEOS_KEY, {
      shorts: [],
      longVideos: [],
    });
    const short: ShortVideo = {
      id: `ml_short_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      source: 'motherland',
      videoUrl: data.videoUrl,
      thumbnailUrl: data.thumbnailUrl || '',
      title: data.title,
      caption: data.caption || data.title,
      durationSeconds: data.durationSeconds || 30,
      aspectRatio: (data.aspectRatio as '9:16') || '9:16',
      hashtags: data.hashtags || [],
      creator: {
        id: currentUser?.id || 'ml_guest_local',
        name: currentUser?.displayName || 'Guest Creator',
        username: currentUser?.username || 'creator',
        avatar: currentUser?.avatar || '',
        isVerified: Boolean(currentUser?.isVerified),
      },
      stats: { likes: 0, comments: 0, shares: 0, views: 0 },
      createdAt: new Date().toISOString(),
    };
    store.shorts = [short, ...store.shorts].slice(0, 40);
    writeJson(LOCAL_VIDEOS_KEY, store);
    return { short };
  },

  createLongVideoServerless(
    data: {
      videoUrl: string;
      thumbnailUrl?: string;
      title: string;
      description?: string;
      duration?: string;
      tags?: string[];
    },
    currentUser: UserProfile | null
  ): { video: LongVideo } {
    const store = readJson<{ shorts: ShortVideo[]; longVideos: LongVideo[] }>(LOCAL_VIDEOS_KEY, {
      shorts: [],
      longVideos: [],
    });
    const video: LongVideo = {
      id: `ml_vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      source: 'motherland',
      videoUrl: data.videoUrl,
      thumbnailUrl: data.thumbnailUrl || '',
      title: data.title,
      description: data.description || '',
      duration: data.duration || '5:00',
      channel: {
        id: currentUser?.id || 'ml_guest_local',
        title: currentUser?.displayName || 'Guest Creator',
        avatar: currentUser?.avatar || '',
        isVerified: Boolean(currentUser?.isVerified),
      },
      stats: { views: 0, likes: 0, comments: 0 },
      publishedAt: new Date().toISOString(),
      tags: data.tags || [],
    };
    store.longVideos = [video, ...store.longVideos].slice(0, 40);
    writeJson(LOCAL_VIDEOS_KEY, store);
    return { video };
  },

  // 2. VIDEO INTERACTIONS & FOLLOWED CREATORS
  getVideoInteractionsServerless(ids: string[]): {
    interactions: Record<string, { liked: boolean; likes: number; saved: boolean; comments: number }>;
  } {
    const state = readJson<Record<string, { liked: boolean; likes: number; saved: boolean; comments: number }>>(
      INTERACTIONS_KEY,
      {}
    );
    const saved = getLocalSavedCollection();
    const savedIds = new Set(saved.videos.map((v) => v.youtubeId || v.videoId));
    const out: Record<string, { liked: boolean; likes: number; saved: boolean; comments: number }> = {};
    for (const rawId of ids) {
      const id = String(rawId || '').trim();
      if (!id) continue;
      const cur = state[id];
      out[id] = {
        liked: Boolean(cur?.liked),
        likes: Number(cur?.likes || 0),
        saved: Boolean(cur?.saved || savedIds.has(id)),
        comments: Number(cur?.comments || 0),
      };
    }
    return { interactions: out };
  },

  mirrorVideoInteractions(
    interactions: Record<string, { liked: boolean; likes: number; saved: boolean; comments: number }>
  ): void {
    const state = readJson<Record<string, { liked: boolean; likes: number; saved: boolean; comments: number }>>(
      INTERACTIONS_KEY,
      {}
    );
    const merged = { ...state, ...interactions };
    const keys = Object.keys(merged);
    if (keys.length > 200) {
      for (const k of keys.slice(0, keys.length - 200)) delete merged[k];
    }
    writeJson(INTERACTIONS_KEY, merged);
  },

  getFollowedCreatorsServerless(): { creators: FollowedCreatorRecord[] } {
    const creators = readJson<FollowedCreatorRecord[]>(FOLLOWED_CREATORS_KEY, []);
    setFollowedCreatorsForFeed(creators);
    return { creators };
  },

  mirrorFollowedCreators(creators: FollowedCreatorRecord[]): void {
    writeJson(FOLLOWED_CREATORS_KEY, creators.slice(0, 200));
  },

  toggleFollowCreatorServerless(creator: {
    creatorId: string;
    source: PlatformSource;
    displayName: string;
    username?: string;
    avatar?: string;
    channelId?: string;
  }): { isFollowing: boolean; creators: FollowedCreatorRecord[] } {
    const list = readJson<FollowedCreatorRecord[]>(FOLLOWED_CREATORS_KEY, []);
    const existsIdx = list.findIndex((c) => c.creatorId === creator.creatorId);
    let isFollowing = false;
    if (existsIdx >= 0) {
      list.splice(existsIdx, 1);
      isFollowing = false;
    } else {
      list.unshift({
        userId: 'local',
        creatorKey: `${creator.source}:${creator.creatorId}`,
        creatorId: creator.creatorId,
        source: creator.source,
        displayName: creator.displayName,
        username: creator.username || '',
        avatar: creator.avatar || '',
        channelId: creator.channelId,
        createdAt: new Date().toISOString(),
      });
      isFollowing = true;
    }
    writeJson(FOLLOWED_CREATORS_KEY, list);
    setFollowedCreatorsForFeed(list);
    return { isFollowing, creators: list };
  },

  // 3. SOCIAL GRAPH (FRIENDS, REQUESTS, FOLLOWS, BLOCKS)
  getFriendsDataServerless(): {
    friends: UserProfile[];
    suggested: UserProfile[];
    pendingRequests: FriendRequest[];
    sentRequests: FriendRequest[];
    blockedUsers: UserProfile[];
  } {
    return readJson(SOCIAL_GRAPH_KEY, {
      friends: [],
      suggested: [],
      pendingRequests: [],
      sentRequests: [],
      blockedUsers: [],
    });
  },

  mirrorFriendsData(data: {
    friends: UserProfile[];
    suggested: UserProfile[];
    pendingRequests: FriendRequest[];
    sentRequests: FriendRequest[];
    blockedUsers: UserProfile[];
  }): void {
    writeJson(SOCIAL_GRAPH_KEY, data);
  },

  sendFriendRequestServerless(targetUserId: string): { success: boolean; status: string } {
    const st = this.getFriendsDataServerless();
    if (!st.sentRequests.some((r) => r.receiverId === targetUserId)) {
      st.sentRequests.unshift({
        id: `fr_${Date.now()}`,
        sender: makeFallbackUser('local', 'You'),
        receiverId: targetUserId,
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
      writeJson(SOCIAL_GRAPH_KEY, st);
    }
    return { success: true, status: 'pending' };
  },

  respondFriendRequestServerless(requestId: string, action: 'accept' | 'reject' | 'cancel') {
    const st = this.getFriendsDataServerless();
    const req = st.pendingRequests.find((r) => r.id === requestId);
    st.pendingRequests = st.pendingRequests.filter((r) => r.id !== requestId);
    st.sentRequests = st.sentRequests.filter((r) => r.id !== requestId);
    if (action === 'accept' && req?.sender) {
      if (!st.friends.some((f) => f.id === req.sender.id)) {
        st.friends.unshift(req.sender);
      }
    }
    writeJson(SOCIAL_GRAPH_KEY, st);
    return { success: true };
  },

  removeFriendServerless(userId: string) {
    const st = this.getFriendsDataServerless();
    st.friends = st.friends.filter((f) => f.id !== userId);
    writeJson(SOCIAL_GRAPH_KEY, st);
    return { success: true };
  },

  toggleBlockServerless(userId: string) {
    const st = this.getFriendsDataServerless();
    const idx = st.blockedUsers.findIndex((u) => u.id === userId);
    if (idx >= 0) {
      st.blockedUsers.splice(idx, 1);
      writeJson(SOCIAL_GRAPH_KEY, st);
      return { blocked: false };
    }
    const existing = st.friends.find((u) => u.id === userId) || makeFallbackUser(userId);
    st.friends = st.friends.filter((u) => u.id !== userId);
    st.blockedUsers.unshift(existing);
    writeJson(SOCIAL_GRAPH_KEY, st);
    return { blocked: true };
  },

  // 4. NOTIFICATIONS
  getNotificationsServerless(category?: string): { notifications: NotificationItem[]; unreadCount: number } {
    const all = readJson<NotificationItem[]>(NOTIFICATIONS_KEY, []);
    const filtered =
      category && category !== 'all'
        ? all.filter((n) => n.category === category || n.type === category)
        : all;
    return {
      notifications: filtered,
      unreadCount: all.filter((n) => !n.isRead).length,
    };
  },

  addNotificationServerless(notif: NotificationItem): NotificationItem {
    const all = readJson<NotificationItem[]>(NOTIFICATIONS_KEY, []);
    const deduped = all.filter((n) => n.id !== notif.id);
    const next = [notif, ...deduped].slice(0, 80);
    writeJson(NOTIFICATIONS_KEY, next);
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('ml:notification-added', { detail: notif }));
      } catch {
        // ignore event dispatch errors
      }
    }
    return notif;
  },

  mirrorNotifications(items: NotificationItem[]): void {
    const localOnly = readJson<NotificationItem[]>(NOTIFICATIONS_KEY, []).filter((n) =>
      String(n.id || '').startsWith('notif_local_')
    );
    const seen = new Set(items.map((n) => n.id));
    const merged = [...items];
    for (const ln of localOnly) {
      if (!seen.has(ln.id)) {
        seen.add(ln.id);
        merged.push(ln);
      }
    }
    merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    writeJson(NOTIFICATIONS_KEY, merged.slice(0, 80));
  },

  markNotificationsReadServerless(id?: string): { success: boolean } {
    const all = readJson<NotificationItem[]>(NOTIFICATIONS_KEY, []);
    const next = all.map((n) => (!id || n.id === id ? { ...n, isRead: true } : n));
    writeJson(NOTIFICATIONS_KEY, next);
    return { success: true };
  },

  deleteNotificationServerless(id: string): { success: boolean } {
    const all = readJson<NotificationItem[]>(NOTIFICATIONS_KEY, []);
    writeJson(
      NOTIFICATIONS_KEY,
      all.filter((n) => n.id !== id)
    );
    return { success: true };
  },

  // 5. MESSENGER CONVERSATIONS & MESSAGES
  getMessengerStore(): {
    conversations: Conversation[];
    messagesByConv: Record<string, ChatMessage[]>;
  } {
    return readJson(MESSENGER_KEY, { conversations: [], messagesByConv: {} });
  },

  saveMessengerStore(store: { conversations: Conversation[]; messagesByConv: Record<string, ChatMessage[]> }): void {
    writeJson(MESSENGER_KEY, store);
  },

  mirrorConversations(conversations: Conversation[]): void {
    const st = this.getMessengerStore();
    const map = new Map<string, Conversation>();
    for (const c of [...conversations, ...st.conversations]) {
      if (c?.id && !map.has(c.id)) map.set(c.id, c);
    }
    st.conversations = Array.from(map.values()).slice(0, 60);
    this.saveMessengerStore(st);
  },

  getConversationsServerless(): { conversations: Conversation[]; totalUnread: number } {
    const st = this.getMessengerStore();
    const totalUnread = st.conversations.reduce((s, c) => s + (c.unreadCount || 0), 0);
    return { conversations: st.conversations, totalUnread };
  },

  createDirectConversationServerless(targetUserId: string, currentUser: UserProfile | null): { conversation: Conversation } {
    const st = this.getMessengerStore();
    const existing = st.conversations.find(
      (c) => !c.isGroup && c.participants?.some((p) => p.id === targetUserId)
    );
    if (existing) return { conversation: existing };
    const friend = this.getFriendsDataServerless().friends.find((f) => f.id === targetUserId);
    const conv: Conversation = {
      id: `conv_local_${targetUserId}_${Date.now()}`,
      isGroup: false,
      participants: [friend || makeFallbackUser(targetUserId)],
      unreadCount: 0,
      updatedAt: new Date().toISOString(),
    };
    st.conversations.unshift(conv);
    this.saveMessengerStore(st);
    void currentUser;
    return { conversation: conv };
  },

  createGroupConversationServerless(
    payload: { name: string; memberIds: string[]; photo?: string },
    currentUser: UserProfile | null
  ): { conversation: Conversation } {
    const st = this.getMessengerStore();
    const friends = this.getFriendsDataServerless().friends;
    const conv: Conversation = {
      id: `grp_local_${Date.now()}`,
      isGroup: true,
      name: payload.name,
      photo: payload.photo,
      adminIds: currentUser?.id ? [currentUser.id] : ['local'],
      participants: payload.memberIds.map((id) => friends.find((f) => f.id === id) || makeFallbackUser(id)),
      unreadCount: 0,
      updatedAt: new Date().toISOString(),
    };
    st.conversations.unshift(conv);
    this.saveMessengerStore(st);
    return { conversation: conv };
  },

  getMessagesServerless(conversationId: string): { messages: ChatMessage[]; hasMore: boolean } {
    const st = this.getMessengerStore();
    return {
      messages: st.messagesByConv[conversationId] || [],
      hasMore: false,
    };
  },

  sendMessageServerless(
    conversationId: string,
    text: string,
    currentUser: UserProfile | null,
    mediaUrl?: string,
    extra?: {
      mediaType?: 'image' | 'video' | 'audio' | 'file';
      fileName?: string;
      fileSize?: number;
      mimeType?: string;
      attachments?: ChatAttachment[];
      audioDuration?: number;
      audioWaveform?: number[];
      replyTo?: ChatReplySnapshot;
      forwardedFrom?: { messageId: string; senderName: string };
      messageType?: 'text' | 'system' | 'call';
    }
  ): { message: ChatMessage; conversation?: Conversation } {
    const st = this.getMessengerStore();
    const msg: ChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      conversationId,
      senderId: currentUser?.id || 'local',
      senderName: currentUser?.displayName || 'You',
      senderAvatar: currentUser?.avatar || '',
      text,
      mediaUrl,
      mediaType: extra?.mediaType,
      fileName: extra?.fileName,
      fileSize: extra?.fileSize,
      mimeType: extra?.mimeType,
      attachments: extra?.attachments,
      audioDuration: extra?.audioDuration,
      audioWaveform: extra?.audioWaveform,
      replyTo: extra?.replyTo,
      forwardedFrom: extra?.forwardedFrom,
      messageType: extra?.messageType || 'text',
      createdAt: new Date().toISOString(),
      isRead: true,
      reactions: {},
    };
    const list = st.messagesByConv[conversationId] || [];
    list.push(msg);
    st.messagesByConv[conversationId] = list.slice(-150);
    const conv = st.conversations.find((c) => c.id === conversationId);
    if (conv) {
      conv.lastMessage = msg;
      conv.updatedAt = msg.createdAt;
    }
    this.saveMessengerStore(st);
    return { message: msg, conversation: conv };
  },

  editMessageServerless(conversationId: string, msgId: string, text: string): { message: ChatMessage } {
    const st = this.getMessengerStore();
    const list = st.messagesByConv[conversationId] || [];
    const target = list.find((m) => m.id === msgId);
    if (!target) throw new Error('Message not found');
    target.text = text;
    target.isEdited = true;
    target.editedAt = new Date().toISOString();
    this.saveMessengerStore(st);
    return { message: target };
  },

  deleteMessageServerless(
    conversationId: string,
    msgId: string,
    mode: 'me' | 'everyone' = 'everyone'
  ): { success: boolean; message: ChatMessage } {
    const st = this.getMessengerStore();
    const list = st.messagesByConv[conversationId] || [];
    const idx = list.findIndex((m) => m.id === msgId);
    if (idx < 0) throw new Error('Message not found');
    const target = list[idx];
    if (mode === 'me') {
      st.messagesByConv[conversationId] = list.filter((m) => m.id !== msgId);
    } else {
      target.text = 'বার্তা মুছে ফেলা হয়েছে';
      target.isDeleted = true;
      target.mediaUrl = undefined;
      target.attachments = undefined;
    }
    this.saveMessengerStore(st);
    return { success: true, message: target };
  },

  reactToMessageServerless(
    conversationId: string,
    msgId: string,
    emoji: string,
    userId = 'local'
  ): { message: ChatMessage } {
    const st = this.getMessengerStore();
    const list = st.messagesByConv[conversationId] || [];
    const target = list.find((m) => m.id === msgId);
    if (!target) throw new Error('Message not found');
    const reactions = { ...(target.reactions || {}) };
    const users = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : [];
    const pos = users.indexOf(userId);
    if (pos >= 0) users.splice(pos, 1);
    else users.push(userId);
    if (users.length === 0) delete reactions[emoji];
    else reactions[emoji] = users;
    target.reactions = reactions;
    this.saveMessengerStore(st);
    return { message: target };
  },

  pinMessageServerless(conversationId: string, msgId: string): { message: ChatMessage; pinnedMessageIds: string[] } {
    const st = this.getMessengerStore();
    const list = st.messagesByConv[conversationId] || [];
    const target = list.find((m) => m.id === msgId);
    if (!target) throw new Error('Message not found');
    target.isPinned = !target.isPinned;
    const conv = st.conversations.find((c) => c.id === conversationId);
    let pinned = conv?.pinnedMessageIds ? [...conv.pinnedMessageIds] : [];
    if (target.isPinned) {
      if (!pinned.includes(msgId)) pinned.unshift(msgId);
    } else {
      pinned = pinned.filter((id) => id !== msgId);
    }
    if (conv) conv.pinnedMessageIds = pinned;
    this.saveMessengerStore(st);
    return { message: target, pinnedMessageIds: pinned };
  },
};
