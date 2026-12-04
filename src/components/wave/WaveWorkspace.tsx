import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Send,
  Search,
  ArrowLeft,
  UserPlus,
  UserCheck,
  UserX,
  Users,
  Phone,
  Video,
  Info,
  Mic,
  Paperclip,
  Pin,
  BellOff,
  Reply,
  Forward,
  Edit3,
  Trash2,
  Copy,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Download,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  ChevronUp,
  ChevronDown,
  RotateCcw,
  LogIn,
  Shield,
  ShieldCheck,
  MoreHorizontal,
  MessageSquare,
  MessageCircle,
  Ban,
  MapPin,
  Briefcase,
  Loader2,
  Sparkles,
  ExternalLink,
  Globe,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../api';
import type {
  CallRecord,
  ChatAttachment,
  ChatMessage,
  Conversation,
  FriendRequest,
  UserProfile,
} from '../../types';
import { WaveLogo } from './WaveLogo';
import { AudioBubblePlayer } from './AudioBubblePlayer';
import { VoiceRecorderBar } from './VoiceRecorderBar';
import { CreateGroupModal } from './CreateGroupModal';
import { GroupInfoDrawer } from './GroupInfoDrawer';
import { ForwardModal } from './ForwardModal';
import { FireRichText } from '../fire/FireRichText';
import { FireEmojiPicker } from '../fire/FireEmojiPicker';
import { FireDraftPreview, FirePickerTrigger } from '../fire/FireComposerBar';
import { FIRE_REACTIONS } from '../../data/fireEmojiCatalog';

const QUICK_EMOJIS = FIRE_REACTIONS.slice(0, 6);

interface PendingAttachment {
  id: string;
  file: File;
  mediaType: 'image' | 'video' | 'audio' | 'file';
  previewUrl?: string;
  uploadedUrl?: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  progress: number;
  status: 'uploading' | 'ready' | 'error';
  error?: string;
}

export interface WaveWorkspaceProps {
  onClose: () => void;
  currentUser: UserProfile | null;
  targetUserId?: string | null;
  initialTab?: 'chats' | 'groups' | 'friends' | 'calls' | 'fb_messenger';
  friendsRefreshSignal?: number;
  onRefreshUser?: () => void;
  onClearTargetUser?: () => void;
  onUnreadCountChange?: (totalUnread: number) => void;
  realtimeSignal?: number;
  incomingRealtimeMessage?: { conversationId: string; message: ChatMessage } | null;
  onlineUsersMap?: Record<string, boolean>;
  typingMap?: Record<string, { userId: string; userName: string; expiresAt: number }>;
  onOpenAuth?: () => void;
  sendWsEvent?: (event: string, payload: Record<string, any>) => boolean;
  onStartCall?: (conv: Conversation, callType: 'audio' | 'video') => void;
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 60_000) return 'now';
    if (diffMs < 3600_000) return `${Math.floor(diffMs / 60_000)}m`;
    if (diffMs < 86_400_000) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCallDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function inferMediaType(mime: string): 'image' | 'video' | 'audio' | 'file' {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

export const WaveWorkspace: React.FC<WaveWorkspaceProps> = ({
  onClose,
  currentUser,
  targetUserId = null,
  initialTab = 'chats',
  friendsRefreshSignal = 0,
  onRefreshUser,
  onClearTargetUser,
  onUnreadCountChange,
  realtimeSignal = 0,
  incomingRealtimeMessage = null,
  onlineUsersMap = {},
  typingMap = {},
  onOpenAuth,
  sendWsEvent,
  onStartCall,
}) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Unified MOTHERLAND Messenger Tabs
  const [mainTab, setMainTab] = useState<'chats' | 'groups' | 'friends' | 'calls' | 'fb_messenger'>(initialTab);
  const [subFilter, setSubFilter] = useState<'all' | 'unread' | 'pinned' | 'requests' | 'archived'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchedPeople, setSearchedPeople] = useState<UserProfile[]>([]);
  const [isSearchingPeople, setIsSearchingPeople] = useState(false);
  const [callsHistory, setCallsHistory] = useState<CallRecord[]>([]);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  // Meta Facebook Page Messenger Official OAuth Bridge State
  const [metaStatus, setMetaStatus] = useState<{
    oauthConfigured: boolean;
    webhookConfigured: boolean;
    missingEnvVars?: string[];
    callbackUrl: string;
    webhookUrl: string;
    connected: boolean;
    pageId: string | null;
    pageName: string | null;
    pageAvatar?: string | null;
    fbProfile?: {
      facebookInput: string;
      username: string;
      displayName: string;
      avatar?: string;
      profileUrl: string;
      mMeUrl: string;
      linkedAt: string;
    } | null;
    fbFriends?: Array<{
      id: string;
      name: string;
      username: string;
      avatar?: string;
      profileUrl: string;
      mMeUrl: string;
      addedAt: string;
    }>;
    matchedMotherlandUsers?: Array<{
      userId: string;
      displayName: string;
      username: string;
      avatar: string;
      fbUsername: string;
      fbDisplayName: string;
      mMeUrl: string;
    }>;
  } | null>(null);
  const [fbIdInput, setFbIdInput] = useState('');
  const [fbFriendInput, setFbFriendInput] = useState('');
  const [fbFriendNameInput, setFbFriendNameInput] = useState('');
  const [fbSavingProfile, setFbSavingProfile] = useState(false);
  const [fbAddingFriend, setFbAddingFriend] = useState(false);
  const [showMetaPagePanel, setShowMetaPagePanel] = useState(false);
  const [selectedFbFriend, setSelectedFbFriend] = useState<{
    id: string;
    name: string;
    username: string;
    avatar?: string;
    profileUrl: string;
    mMeUrl: string;
    motherlandUserId?: string;
  } | null>(null);
  const [metaConvs, setMetaConvs] = useState<
    Array<{
      id: string;
      participantId: string;
      participantName: string;
      participantAvatar?: string;
      updatedAt: string;
      lastMessageText: string;
      unreadCount: number;
    }>
  >([]);
  const [activeMetaConvId, setActiveMetaConvId] = useState<string | null>(null);
  const [metaMessages, setMetaMessages] = useState<
    Array<{
      id: string;
      senderId: string;
      senderName: string;
      isFromPage: boolean;
      text: string;
      timestamp: string;
    }>
  >([]);
  const [metaInput, setMetaInput] = useState('');
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaSending, setMetaSending] = useState(false);
  const [metaConnecting, setMetaConnecting] = useState(false);
  const [metaNotice, setMetaNotice] = useState('');
  const [followedFbCreators, setFollowedFbCreators] = useState<
    Array<{ creatorId: string; displayName: string; username?: string; avatar?: string }>
  >([]);
  const metaMessagesEndRef = useRef<HTMLDivElement | null>(null);

  // Friends Social Hub State (Inside Messenger)
  const [friendsSubTab, setFriendsSubTab] = useState<'friends' | 'requests' | 'suggested' | 'sent'>('friends');
  const [friendsList, setFriendsList] = useState<UserProfile[]>([]);
  const [suggestedList, setSuggestedList] = useState<UserProfile[]>([]);
  const [pendingFriendRequests, setPendingFriendRequests] = useState<FriendRequest[]>([]);
  const [sentFriendRequests, setSentFriendRequests] = useState<FriendRequest[]>([]);
  const [isLoadingFriends, setIsLoadingFriends] = useState(false);
  const [friendsFlash, setFriendsFlash] = useState<{ text: string; isError?: boolean } | null>(null);
  const [viewingPerson, setViewingPerson] = useState<UserProfile | null>(null);
  const [confirmPersonAction, setConfirmPersonAction] = useState<{
    type: 'remove' | 'block';
    userId: string;
    name: string;
  } | null>(null);

  // Composer & Rich Interactions
  const [inputText, setInputText] = useState('');
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [firePickerOpen, setFirePickerOpen] = useState(false);

  // Message menu, Forward, Group, Info, In-Chat Search
  const [openMenuMsgId, setOpenMenuMsgId] = useState<string | null>(null);
  const [deleteConfirmMsg, setDeleteConfirmMsg] = useState<ChatMessage | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [inChatResults, setInChatResults] = useState<ChatMessage[]>([]);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);

  activeConvIdRef.current = activeConversation?.id || null;

  useEffect(() => {
    if (initialTab) {
      setMainTab(initialTab);
      if (initialTab === 'friends') {
        setMobileShowThread(false);
      }
    }
  }, [initialTab]);

  const showFriendToast = useCallback((text: string, isError = false) => {
    setFriendsFlash({ text, isError });
    window.setTimeout(() => setFriendsFlash(null), 3200);
  }, []);

  const getConvTitle = useCallback(
    (c: Conversation) => {
      if (c.isGroup) return c.name || 'Group Chat';
      const peer = c.participants.find((p) => p.id !== currentUser?.id) || c.participants[0];
      return peer?.displayName || 'MOTHERLAND User';
    },
    [currentUser?.id]
  );

  const getConvAvatar = useCallback(
    (c: Conversation) => {
      if (c.isGroup) return c.photo || c.participants[0]?.avatar || '';
      const peer = c.participants.find((p) => p.id !== currentUser?.id) || c.participants[0];
      return peer?.avatar || '';
    },
    [currentUser?.id]
  );

  const getPeer = useCallback(
    (c: Conversation): UserProfile | undefined => {
      if (c.isGroup) return undefined;
      return c.participants.find((p) => p.id !== currentUser?.id) || c.participants[0];
    },
    [currentUser?.id]
  );

  const isPeerOnline = useCallback(
    (peer?: UserProfile) => {
      if (!peer) return false;
      if (peer.privacy?.showOnlineStatus === false) return false;
      if (typeof onlineUsersMap[peer.id] === 'boolean') return onlineUsersMap[peer.id];
      return Boolean(peer.isOnline);
    },
    [onlineUsersMap]
  );

  const computeTotalUnread = useCallback(
    (list: Conversation[]) => {
      const total = list.reduce((acc, c) => acc + (c.isMuted ? 0 : c.unreadCount || 0), 0);
      onUnreadCountChange?.(total);
    },
    [onUnreadCountChange]
  );

  const loadConversations = useCallback(async () => {
    if (!currentUser) return;
    setIsLoading(true);
    try {
      const data = await api.getConversations();
      const list = data.conversations || [];
      setConversations(list);
      computeTotalUnread(list);
      if (activeConvIdRef.current) {
        const refreshed = list.find((c) => c.id === activeConvIdRef.current);
        if (refreshed) setActiveConversation(refreshed);
      }
    } catch {
      // ignore transient fetch failure
    } finally {
      setIsLoading(false);
    }
  }, [computeTotalUnread, currentUser]);

  const loadFriendsHubData = useCallback(async () => {
    if (!currentUser) return;
    setIsLoadingFriends(true);
    try {
      const data = await api.getFriendsData();
      setFriendsList(data.friends || []);
      setSuggestedList(data.suggested || []);
      setPendingFriendRequests(data.pendingRequests || []);
      setSentFriendRequests(data.sentRequests || []);
    } catch {
      // ignore transient fetch error
    } finally {
      setIsLoadingFriends(false);
    }
  }, [currentUser]);

  const openThread = useCallback(
    async (conv: Conversation) => {
      setActiveConversation(conv);
      setViewingPerson(null);
      setMobileShowThread(true);
      setShowInChatSearch(false);
      setInChatQuery('');
      setInChatResults([]);
      setReplyingTo(null);
      setEditingMsg(null);
      setOpenMenuMsgId(null);
      setSendError('');
      try {
        const res = await api.getMessages(conv.id, undefined, 40, true);
        setMessages(res.messages || []);
        setHasMoreOlder(Boolean(res.hasMore));
        setConversations((prev) => {
          const next = prev.map((c) => (c.id === conv.id ? { ...c, unreadCount: 0 } : c));
          computeTotalUnread(next);
          return next;
        });
        window.setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
        }, 60);
      } catch {
        setMessages([]);
      }
    },
    [computeTotalUnread]
  );

  const loadMetaMessengerBridge = useCallback(async () => {
    if (!currentUser) return;
    setMetaLoading(true);
    try {
      const [status, followedRes] = await Promise.all([
        api.getMetaMessengerStatus(),
        api.getFollowedCreators().catch(() => ({ creators: [] })),
      ]);
      setMetaStatus(status);
      setFollowedFbCreators(
        (followedRes.creators || [])
          .filter((c) => c.source === 'facebook')
          .map((c) => ({
            creatorId: c.creatorId,
            displayName: c.displayName,
            username: c.username,
            avatar: c.avatar,
          }))
      );
      if (status.connected) {
        const convRes = await api.getMetaMessengerConversations().catch(() => ({ conversations: [] }));
        setMetaConvs(convRes.conversations || []);
      } else {
        setMetaConvs([]);
      }
    } catch {
      // keep state cleanly
    } finally {
      setMetaLoading(false);
    }
  }, [currentUser]);

  const openMetaThread = useCallback(async (convId: string) => {
    setActiveMetaConvId(convId);
    setActiveConversation(null);
    setViewingPerson(null);
    setMobileShowThread(true);
    setMetaNotice('');
    try {
      const res = await api.getMetaMessengerMessages(convId);
      setMetaMessages(res.messages || []);
      setMetaConvs((prev) => prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c)));
      window.setTimeout(() => {
        metaMessagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      }, 60);
    } catch (err: any) {
      setMetaNotice(err?.message || 'Unable to load Facebook Messenger messages.');
    }
  }, []);

  const handleConnectMetaOAuth = useCallback(async () => {
    setMetaNotice('');
    setMetaConnecting(true);
    try {
      const res = await api.getMetaMessengerOAuthUrl();
      if (!res.authUrl) {
        setMetaConnecting(false);
        setMetaNotice(
          res.message ||
            'Meta App credentials (META_APP_ID, META_APP_SECRET) are not set on this server yet.'
        );
        return;
      }
      const width = 520;
      const height = 680;
      const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
      const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
      const popup = window.open(
        res.authUrl,
        'motherland_meta_messenger_oauth',
        `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
      );
      if (!popup) {
        setMetaConnecting(false);
        setMetaNotice('Popup blocked by browser. Please allow popups for Facebook Page login.');
        return;
      }
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setMetaConnecting(false);
          void loadMetaMessengerBridge();
        }
      }, 700);
    } catch (err: any) {
      setMetaConnecting(false);
      setMetaNotice(err?.message || 'Failed to launch Facebook OAuth.');
    }
  }, [loadMetaMessengerBridge]);

  const handleDisconnectMeta = useCallback(async () => {
    try {
      await api.disconnectMetaMessenger();
      setActiveMetaConvId(null);
      setMetaMessages([]);
      setMetaConvs([]);
      await loadMetaMessengerBridge();
    } catch (err: any) {
      setMetaNotice(err?.message || 'Unable to disconnect Facebook Page.');
    }
  }, [loadMetaMessengerBridge]);

  const handleSendMetaMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeConv = metaConvs.find((c) => c.id === activeMetaConvId);
    const cleanText = metaInput.trim();
    if (!activeConv || !cleanText || metaSending) return;
    setMetaSending(true);
    setMetaNotice('');
    try {
      const res = await api.sendMetaMessengerMessage({
        recipientId: activeConv.participantId,
        conversationId: activeConv.id,
        text: cleanText,
      });
      setMetaInput('');
      setMetaMessages((prev) => [...prev, res.message]);
      setMetaConvs((prev) =>
        prev.map((c) =>
          c.id === activeConv.id
            ? { ...c, lastMessageText: cleanText, updatedAt: res.message.timestamp }
            : c
        )
      );
      window.setTimeout(() => {
        metaMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 40);
    } catch (err: any) {
      setMetaNotice(err?.message || 'Failed to send message via Facebook Messenger API.');
    } finally {
      setMetaSending(false);
    }
  };

  const handleSaveFbProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = fbIdInput.trim();
    if (!clean || fbSavingProfile) return;
    setFbSavingProfile(true);
    setMetaNotice('');
    try {
      await api.linkFbProfile(clean);
      setFbIdInput('');
      await loadMetaMessengerBridge();
    } catch (err: any) {
      setMetaNotice(err?.message || 'Unable to link Facebook ID.');
    } finally {
      setFbSavingProfile(false);
    }
  };

  const handleUnlinkFbProfile = async () => {
    setMetaNotice('');
    try {
      await api.unlinkFbProfile();
      await loadMetaMessengerBridge();
    } catch (err: any) {
      setMetaNotice(err?.message || 'Unable to unlink Facebook ID.');
    }
  };

  const handleAddFbFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = fbFriendInput.trim();
    if (!clean || fbAddingFriend) return;
    setFbAddingFriend(true);
    setMetaNotice('');
    try {
      const res = await api.addFbFriend(clean, fbFriendNameInput.trim() || undefined);
      setFbFriendInput('');
      setFbFriendNameInput('');
      await loadMetaMessengerBridge();
      if (res.friend) {
        setSelectedFbFriend(res.friend);
        setActiveMetaConvId(null);
        setActiveConversation(null);
        setMobileShowThread(true);
      }
    } catch (err: any) {
      setMetaNotice(err?.message || 'Unable to add Facebook friend.');
    } finally {
      setFbAddingFriend(false);
    }
  };

  const handleRemoveFbFriend = async (friendId: string) => {
    setMetaNotice('');
    try {
      await api.removeFbFriend(friendId);
      if (selectedFbFriend?.id === friendId) {
        setSelectedFbFriend(null);
      }
      await loadMetaMessengerBridge();
    } catch (err: any) {
      setMetaNotice(err?.message || 'Unable to remove friend.');
    }
  };

  useEffect(() => {
    const onOAuthMessage = (evt: MessageEvent) => {
      if (evt.data?.type === 'META_MESSENGER_CONNECTED') {
        setMetaConnecting(false);
        setMetaNotice('');
        void loadMetaMessengerBridge();
      } else if (evt.data?.type === 'META_MESSENGER_ERROR') {
        setMetaConnecting(false);
        setMetaNotice(String(evt.data?.message || 'Facebook connection cancelled.'));
      }
    };
    window.addEventListener('message', onOAuthMessage);
    return () => window.removeEventListener('message', onOAuthMessage);
  }, [loadMetaMessengerBridge]);

  // Initial load + friends hub sync
  useEffect(() => {
    if (!currentUser) return;
    void loadConversations();
    void loadFriendsHubData();
    void loadMetaMessengerBridge();
    api
      .getCallHistory()
      .then((res) => setCallsHistory(res.calls || []))
      .catch(() => {});
  }, [currentUser, loadConversations, loadFriendsHubData, loadMetaMessengerBridge, friendsRefreshSignal]);

  // Open specific user chat when triggered externally
  useEffect(() => {
    if (!currentUser || !targetUserId) return;
    api
      .createDirectConversation(targetUserId)
      .then((res) => {
        if (res.conversation) {
          setConversations((prev) => {
            const exists = prev.some((c) => c.id === res.conversation.id);
            return exists ? prev : [res.conversation, ...prev];
          });
          setMainTab('chats');
          void openThread(res.conversation);
        }
      })
      .catch((err: any) => {
        setSendError(err?.message || 'Unable to start conversation.');
      })
      .finally(() => {
        onClearTargetUser?.();
      });
  }, [currentUser, targetUserId, openThread, onClearTargetUser]);

  // Realtime refreshes (messages, read receipts, call history, Meta webhook)
  useEffect(() => {
    if (!currentUser || realtimeSignal === 0) return;
    void loadConversations();
    if (mainTab === 'fb_messenger') {
      void loadMetaMessengerBridge();
      if (activeMetaConvId) {
        void api.getMetaMessengerMessages(activeMetaConvId).then((r) => setMetaMessages(r.messages || [])).catch(() => {});
      }
    }
    if (mainTab === 'calls') {
      api
        .getCallHistory()
        .then((res) => setCallsHistory(res.calls || []))
        .catch(() => {});
    }
    if (activeConvIdRef.current) {
      api
        .getMessages(activeConvIdRef.current, undefined, 40, false)
        .then((res) => {
          setMessages(res.messages || []);
          setHasMoreOlder(Boolean(res.hasMore));
        })
        .catch(() => {});
    }
  }, [realtimeSignal, currentUser, loadConversations, loadMetaMessengerBridge, mainTab, activeMetaConvId]);

  // Incoming realtime message fast append
  useEffect(() => {
    if (!incomingRealtimeMessage) return;
    const { conversationId, message } = incomingRealtimeMessage;
    if (activeConvIdRef.current === conversationId) {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
      if (message.senderId !== currentUser?.id) {
        api.markConversationRead(conversationId).catch(() => {});
      }
      window.setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 40);
    }
  }, [incomingRealtimeMessage, currentUser?.id]);

  // Search directory users when typing in Messenger search bar
  const runUserSearch = useCallback(
    async (query: string) => {
      if (!currentUser) return;
      const q = query.trim();
      if (!q) {
        setSearchedPeople([]);
        return;
      }
      setIsSearchingPeople(true);
      try {
        const res = await api.searchUsers(q);
        const list = (res.users || []).filter((u) => u.id !== currentUser.id);
        setSearchedPeople(list);
        if (viewingPerson) {
          const updated = list.find((u) => u.id === viewingPerson.id);
          if (updated) setViewingPerson(updated);
        }
      } catch {
        // ignore transient search errors
      } finally {
        setIsSearchingPeople(false);
      }
    },
    [currentUser, viewingPerson]
  );

  useEffect(() => {
    if (!currentUser) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchedPeople([]);
      return;
    }
    let cancelled = false;
    setIsSearchingPeople(true);
    const t = window.setTimeout(() => {
      api
        .searchUsers(q)
        .then((res) => {
          if (!cancelled) {
            setSearchedPeople((res.users || []).filter((u) => u.id !== currentUser.id));
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setIsSearchingPeople(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [searchQuery, currentUser]);

  // In-chat search debounced
  useEffect(() => {
    if (!showInChatSearch || !activeConversation) return;
    const q = inChatQuery.trim();
    if (!q) {
      setInChatResults([]);
      return;
    }
    const t = window.setTimeout(() => {
      api
        .searchChatMessages(activeConversation.id, q)
        .then((res) => setInChatResults(res.messages || []))
        .catch(() => {});
    }, 240);
    return () => window.clearTimeout(t);
  }, [showInChatSearch, inChatQuery, activeConversation]);

  const scrollToMessage = useCallback((messageId: string) => {
    const el = document.getElementById(`wave-msg-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMsgId(messageId);
      window.setTimeout(() => {
        setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
      }, 1800);
    }
  }, []);

  const loadOlderMessages = async () => {
    if (!activeConversation || !messages.length || isLoadingOlder) return;
    setIsLoadingOlder(true);
    const scroller = messagesScrollRef.current;
    const prevScrollHeight = scroller ? scroller.scrollHeight : 0;
    try {
      const res = await api.getMessages(activeConversation.id, messages[0].id, 35, false);
      const older = res.messages || [];
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        return [...older.filter((m) => !seen.has(m.id)), ...prev];
      });
      setHasMoreOlder(Boolean(res.hasMore));
      window.requestAnimationFrame(() => {
        if (scroller) {
          scroller.scrollTop = scroller.scrollHeight - prevScrollHeight;
        }
      });
    } finally {
      setIsLoadingOlder(false);
    }
  };

  // Friend Social Mutations (Inside Messenger)
  const handleSendFriendRequest = async (userId: string, name: string) => {
    try {
      const res = await api.sendFriendRequest(userId);
      if (res.status === 'accepted') {
        showFriendToast(`You and ${name} are now friends!`);
      } else {
        showFriendToast(`Friend request sent to ${name}.`);
      }
      await loadFriendsHubData();
      if (searchQuery.trim()) await runUserSearch(searchQuery);
      onRefreshUser?.();
    } catch (err: any) {
      showFriendToast(err?.message || 'Could not send friend request.', true);
    }
  };

  const handleRespondFriendRequest = async (
    requestId: string,
    action: 'accept' | 'reject' | 'cancel'
  ) => {
    try {
      await api.respondFriendRequest(requestId, action);
      showFriendToast(
        action === 'accept'
          ? 'Friend request accepted!'
          : action === 'cancel'
          ? 'Friend request canceled.'
          : 'Friend request declined.'
      );
      await loadFriendsHubData();
      if (searchQuery.trim()) await runUserSearch(searchQuery);
      onRefreshUser?.();
    } catch (err: any) {
      showFriendToast(err?.message || 'Unable to process request.', true);
    }
  };

  const handleConfirmFriendMutation = async () => {
    if (!confirmPersonAction) return;
    const { type, userId, name } = confirmPersonAction;
    setConfirmPersonAction(null);
    try {
      if (type === 'remove') {
        await api.removeFriend(userId);
        showFriendToast(`${name} removed from friends.`);
      } else {
        await api.toggleBlock(userId);
        showFriendToast(`${name} has been blocked.`);
        if (activeConversation && getPeer(activeConversation)?.id === userId) {
          setActiveConversation(null);
          setMobileShowThread(false);
        }
        await loadConversations();
      }
      setViewingPerson(null);
      await loadFriendsHubData();
      if (searchQuery.trim()) await runUserSearch(searchQuery);
      onRefreshUser?.();
    } catch (err: any) {
      showFriendToast(err?.message || 'Unable to update connection.', true);
    }
  };

  const handleToggleSupport = async (userId: string) => {
    try {
      const res = await api.toggleFollow(userId);
      setViewingPerson((prev) =>
        prev && prev.id === userId
          ? {
              ...prev,
              isFollowing: res.isFollowing,
              followersCount: Math.max(0, prev.followersCount + (res.isFollowing ? 1 : -1)),
            }
          : prev
      );
      showFriendToast(res.isFollowing ? 'Supporting creator!' : 'Stopped supporting.');
      await loadFriendsHubData();
      if (searchQuery.trim()) await runUserSearch(searchQuery);
      onRefreshUser?.();
    } catch (err: any) {
      showFriendToast(err?.message || 'Action failed.', true);
    }
  };

  const handleDirectCallUser = async (userId: string, callType: 'audio' | 'video') => {
    if (!onStartCall) return;
    try {
      const res = await api.createDirectConversation(userId);
      if (res.conversation) {
        setConversations((prev) => {
          const exists = prev.some((c) => c.id === res.conversation.id);
          return exists ? prev : [res.conversation, ...prev];
        });
        onStartCall(res.conversation, callType);
      }
    } catch (err: any) {
      showFriendToast(err?.message || 'Unable to start call.', true);
    }
  };

  // File / Media Picker & Upload with Retry
  const startUploadForPending = async (item: PendingAttachment) => {
    setPendingAttachments((prev) =>
      prev.map((p) => (p.id === item.id ? { ...p, status: 'uploading', progress: 5, error: undefined } : p))
    );
    try {
      const uploaded = await api.uploadMediaFile(
        item.file,
        (pct) => {
          setPendingAttachments((prev) => prev.map((p) => (p.id === item.id ? { ...p, progress: pct } : p)));
        },
        activeConversation?.id
          ? { visibility: 'private', conversationId: activeConversation.id }
          : { visibility: 'private' }
      );
      setPendingAttachments((prev) =>
        prev.map((p) =>
          p.id === item.id
            ? {
                ...p,
                status: 'ready',
                progress: 100,
                uploadedUrl: uploaded.url,
                fileName: uploaded.filename,
                fileSize: uploaded.size,
                mimeType: uploaded.mimeType,
              }
            : p
        )
      );
    } catch (err: any) {
      setPendingAttachments((prev) =>
        prev.map((p) =>
          p.id === item.id ? { ...p, status: 'error', error: err?.message || 'Upload failed' } : p
        )
      );
    }
  };

  const handleFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: PendingAttachment[] = Array.from(files)
      .slice(0, 6 - pendingAttachments.length)
      .map((file) => {
        const mediaType = inferMediaType(file.type || '');
        const previewUrl =
          mediaType === 'image' || mediaType === 'video' ? URL.createObjectURL(file) : undefined;
        return {
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          file,
          mediaType,
          previewUrl,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
          progress: 0,
          status: 'uploading',
        };
      });
    if (added.length === 0) return;
    setPendingAttachments((prev) => [...prev, ...added]);
    added.forEach((item) => startUploadForPending(item));
  };

  const emitTyping = (typing: boolean) => {
    if (!activeConversation || !sendWsEvent) return;
    const now = Date.now();
    if (typing && now - lastTypingSentAtRef.current < 1800) return;
    lastTypingSentAtRef.current = now;
    sendWsEvent('chat:typing', { conversationId: activeConversation.id, isTyping: typing });
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeConversation || !currentUser || isSending) return;

    if (editingMsg) {
      const trimmed = inputText.trim();
      if (!trimmed) return;
      setIsSending(true);
      setSendError('');
      try {
        const res = await api.editMessage(activeConversation.id, editingMsg.id, trimmed);
        setMessages((prev) => prev.map((m) => (m.id === editingMsg.id ? res.message : m)));
        setEditingMsg(null);
        setInputText('');
      } catch (err: any) {
        setSendError(err?.message || 'Unable to update message.');
      } finally {
        setIsSending(false);
      }
      return;
    }

    if (pendingAttachments.some((a) => a.status === 'uploading')) {
      setSendError('Please wait for attachments to finish uploading.');
      return;
    }
    if (pendingAttachments.some((a) => a.status === 'error')) {
      setSendError('Please retry or remove failed attachments.');
      return;
    }

    const readyAttachments: ChatAttachment[] = pendingAttachments
      .filter((a) => a.status === 'ready' && a.uploadedUrl)
      .map((a) => ({
        url: a.uploadedUrl!,
        mediaType: a.mediaType,
        fileName: a.fileName,
        fileSize: a.fileSize,
        mimeType: a.mimeType,
      }));

    const text = inputText.trim();
    if (!text && readyAttachments.length === 0) return;

    setIsSending(true);
    setSendError('');
    emitTyping(false);

    try {
      const primary = readyAttachments[0];
      const res = await api.sendMessage(activeConversation.id, text, primary?.url, {
        mediaType: primary?.mediaType,
        fileName: primary?.fileName,
        fileSize: primary?.fileSize,
        mimeType: primary?.mimeType,
        attachments: readyAttachments.length > 0 ? readyAttachments : undefined,
        replyTo: replyingTo
          ? {
              messageId: replyingTo.id,
              senderId: replyingTo.senderId,
              senderName: replyingTo.senderName,
              text: replyingTo.text || (replyingTo.mediaType ? `[${replyingTo.mediaType}]` : 'Message'),
              mediaType: replyingTo.mediaType,
            }
          : undefined,
      });

      setInputText('');
      setReplyingTo(null);
      pendingAttachments.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
      setPendingAttachments([]);

      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      if (res.conversation) {
        setActiveConversation(res.conversation);
        setConversations((prev) => [
          res.conversation!,
          ...prev.filter((c) => c.id !== res.conversation!.id),
        ]);
      }
      window.setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
    } catch (err: any) {
      setSendError(err?.message || 'Message failed to send.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendVoiceNote = async (voice: {
    url: string;
    mimeType: string;
    fileName: string;
    fileSize: number;
    durationSeconds: number;
    waveform: number[];
  }) => {
    if (!activeConversation) return;
    const res = await api.sendMessage(activeConversation.id, '', voice.url, {
      mediaType: 'audio',
      fileName: voice.fileName,
      fileSize: voice.fileSize,
      mimeType: voice.mimeType,
      audioDuration: voice.durationSeconds,
      audioWaveform: voice.waveform,
      replyTo: replyingTo
        ? {
            messageId: replyingTo.id,
            senderId: replyingTo.senderId,
            senderName: replyingTo.senderName,
            text: replyingTo.text || 'Message',
            mediaType: replyingTo.mediaType,
          }
        : undefined,
    });
    setIsRecordingVoice(false);
    setReplyingTo(null);
    setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
    window.setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
  };

  const handleReact = async (msgId: string, emoji: string) => {
    if (!activeConversation) return;
    setOpenMenuMsgId(null);
    try {
      const res = await api.reactToMessage(activeConversation.id, msgId, emoji);
      setMessages((prev) => prev.map((m) => (m.id === msgId ? res.message : m)));
    } catch {
      // ignore
    }
  };

  const handlePin = async (msgId: string) => {
    if (!activeConversation) return;
    setOpenMenuMsgId(null);
    try {
      const res = await api.pinMessage(activeConversation.id, msgId);
      setMessages((prev) => prev.map((m) => (m.id === msgId ? res.message : m)));
      setActiveConversation((prev) => (prev ? { ...prev, pinnedMessageIds: res.pinnedMessageIds } : prev));
    } catch {
      // ignore
    }
  };

  const handleDeleteMsg = async (msg: ChatMessage, mode: 'me' | 'everyone') => {
    if (!activeConversation) return;
    setDeleteConfirmMsg(null);
    setOpenMenuMsgId(null);
    try {
      const res = await api.deleteMessage(activeConversation.id, msg.id, mode);
      if (mode === 'me') {
        setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      } else {
        setMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
      }
    } catch (err: any) {
      setSendError(err?.message || 'Unable to delete message.');
    }
  };

  const handleForwardToConversation = async (targetConvId: string, msg: ChatMessage) => {
    await api.sendMessage(targetConvId, msg.text || '', msg.mediaUrl, {
      mediaType: msg.mediaType,
      fileName: msg.fileName,
      fileSize: msg.fileSize,
      mimeType: msg.mimeType,
      attachments: msg.attachments,
      audioDuration: msg.audioDuration,
      audioWaveform: msg.audioWaveform,
      forwardedFrom: { messageId: msg.id, senderName: msg.senderName },
    });
    void loadConversations();
  };

  const handleRespondMessageRequest = async (action: 'accept' | 'decline') => {
    if (!activeConversation) return;
    try {
      const res = await api.respondMessageRequest(activeConversation.id, action);
      setActiveConversation(res.conversation);
      void loadConversations();
    } catch (err: any) {
      setSendError(err?.message || 'Unable to update message request');
    }
  };

  const handleStartDirectChat = async (userId: string) => {
    try {
      const res = await api.createDirectConversation(userId);
      setSearchQuery('');
      setSearchedPeople([]);
      setMainTab('chats');
      setConversations((prev) => [
        res.conversation,
        ...prev.filter((c) => c.id !== res.conversation.id),
      ]);
      void openThread(res.conversation);
    } catch (err: any) {
      setSendError(err?.message || 'Unable to start conversation.');
    }
  };

  // Counts & Filtered Lists
  const msgRequestCount = useMemo(
    () =>
      conversations.filter(
        (c) => c.isRequest && c.requestStatus === 'pending' && c.requestedBy !== currentUser?.id
      ).length,
    [conversations, currentUser?.id]
  );

  const visibleConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (subFilter === 'requests') {
        return Boolean(c.isRequest && c.requestStatus === 'pending');
      }
      if (c.isRequest && c.requestStatus === 'declined') return false;
      if (c.isRequest && c.requestStatus === 'pending' && c.requestedBy !== currentUser?.id) return false;
      if (mainTab === 'groups' && !c.isGroup) return false;

      if (subFilter === 'archived') {
        if (!c.isArchived) return false;
      } else {
        if (c.isArchived) return false;
        if (subFilter === 'unread' && (!c.unreadCount || c.unreadCount <= 0)) return false;
        if (subFilter === 'pinned' && !c.isPinned) return false;
      }

      if (!q) return true;
      const title = getConvTitle(c).toLowerCase();
      const preview = (c.lastMessage?.text || '').toLowerCase();
      return title.includes(q) || preview.includes(q);
    });
  }, [conversations, mainTab, subFilter, searchQuery, currentUser?.id, getConvTitle]);

  const filteredFriends = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return friendsList;
    return friendsList.filter(
      (f) => f.displayName.toLowerCase().includes(q) || f.username.toLowerCase().includes(q)
    );
  }, [friendsList, searchQuery]);

  const onlineContacts = useMemo(() => {
    const map = new Map<string, UserProfile>();
    friendsList.forEach((f) => {
      if (isPeerOnline(f)) map.set(f.id, f);
    });
    conversations.forEach((c) => {
      if (c.isGroup) return;
      const peer = getPeer(c);
      if (peer && isPeerOnline(peer)) map.set(peer.id, peer);
    });
    return Array.from(map.values());
  }, [friendsList, conversations, getPeer, isPeerOnline]);

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.isPinned && !m.isDeleted),
    [messages]
  );

  // Reusable compact friend action buttons for user cards
  const renderUserFriendAction = (user: UserProfile, compact = false) => {
    if (user.relationshipStatus === 'friend') {
      return (
        <div className="flex items-center gap-1 shrink-0">
          {!compact && onStartCall && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDirectCallUser(user.id, 'audio');
                }}
                title="Audio Call"
                aria-label={`Audio call ${user.displayName}`}
                className="w-9 h-9 rounded-xl bg-[var(--ml-surface-soft)] hover:bg-[var(--ml-accent-teal)] text-[var(--ml-accent-teal)] hover:text-white border border-[var(--ml-border)] flex items-center justify-center transition cursor-pointer"
              >
                <Phone className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDirectCallUser(user.id, 'video');
                }}
                title="Video Call"
                aria-label={`Video call ${user.displayName}`}
                className="w-9 h-9 rounded-xl bg-[var(--ml-surface-soft)] hover:bg-[var(--ml-accent-teal)] text-[var(--ml-accent-teal)] hover:text-white border border-[var(--ml-border)] flex items-center justify-center transition cursor-pointer"
              >
                <Video className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleStartDirectChat(user.id);
            }}
            title={`Message ${user.displayName}`}
            className="min-h-[36px] px-2.5 rounded-xl bg-[var(--ml-accent-teal)] text-white text-[11px] font-semibold inline-flex items-center gap-1 hover:opacity-90 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Message</span>
          </button>
        </div>
      );
    }

    if (user.relationshipStatus === 'pending_sent' && user.pendingRequestId) {
      return (
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleRespondFriendRequest(user.pendingRequestId!, 'cancel');
            }}
            className="min-h-[36px] px-2.5 rounded-xl bg-[var(--ml-accent-gold)]/15 text-[var(--ml-accent-gold)] border border-[var(--ml-accent-gold)]/35 text-[11px] font-bold inline-flex items-center gap-1 hover:opacity-90 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Requested</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleStartDirectChat(user.id);
            }}
            title="Message"
            aria-label={`Message ${user.displayName}`}
            className="w-9 h-9 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-[var(--ml-text-secondary)] hover:text-[var(--ml-accent-teal)] flex items-center justify-center cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    if (user.relationshipStatus === 'pending_received' && user.pendingRequestId) {
      return (
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleRespondFriendRequest(user.pendingRequestId!, 'accept');
            }}
            className="min-h-[36px] px-2.5 rounded-xl bg-[var(--ml-accent-teal)] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Accept</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleRespondFriendRequest(user.pendingRequestId!, 'reject');
            }}
            title="Decline"
            aria-label="Decline friend request"
            className="w-9 h-9 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-[var(--ml-text-secondary)] hover:text-red-400 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleSendFriendRequest(user.id, user.displayName);
          }}
          className="min-h-[36px] px-2.5 rounded-xl bg-[var(--ml-accent-teal)]/15 text-[var(--ml-accent-teal)] border border-[var(--ml-accent-teal)]/35 hover:bg-[var(--ml-accent-teal)] hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleStartDirectChat(user.id);
          }}
          title="Message"
          aria-label={`Message ${user.displayName}`}
          className="w-9 h-9 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-[var(--ml-text-secondary)] hover:text-[var(--ml-accent-teal)] flex items-center justify-center cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  if (!currentUser) {
    return (
      <div className="w-full h-full flex flex-col bg-[var(--ml-surface)] text-[var(--ml-text-primary)]">
        <div className="px-4 py-3.5 border-b border-[var(--ml-border)] flex items-center justify-between">
          <WaveLogo size={30} showWordmark />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close MOTHERLAND Messenger"
            className="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-[var(--ml-surface-soft)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
          <WaveLogo size={58} className="mb-4" />
          <h2 className="font-display font-bold text-xl mb-2">Welcome to MOTHERLAND Messenger</h2>
          <p className="text-sm text-[var(--ml-text-secondary)] mb-5">
            Sign in with your MOTHERLAND account to find friends, send friend requests, chat, share voice notes, and start audio or video calls.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAuth?.();
            }}
            className="px-6 py-3 rounded-xl bg-[var(--ml-accent-teal)] text-white font-semibold text-sm inline-flex items-center gap-2 hover:opacity-90 cursor-pointer"
          >
            <LogIn className="w-4 h-4" /> Sign In to Messenger
          </button>
        </div>
      </div>
    );
  }

  const activePeer = activeConversation ? getPeer(activeConversation) : undefined;
  const activePeerOnline = activePeer ? isPeerOnline(activePeer) : false;
  const typingEntry = activeConversation ? typingMap[activeConversation.id] : undefined;
  const isPeerTyping = Boolean(
    typingEntry && typingEntry.userId !== currentUser.id && typingEntry.expiresAt > Date.now()
  );

  const showPendingAcceptBanner = Boolean(
    activeConversation?.isRequest &&
      activeConversation.requestStatus === 'pending' &&
      activeConversation.requestedBy !== currentUser.id
  );

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      if (mobileShowThread && messagesEndRef.current) {
        messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, [mobileShowThread]);

  return (
    <div
      data-testid="wave-workspace"
      className="w-full h-full max-w-full flex flex-col md:flex-row bg-[var(--ml-surface)] text-[var(--ml-text-primary)] overflow-hidden overflow-x-hidden relative"
    >
      {/* LEFT SIDEBAR: MOTHERLAND MESSENGER + FRIENDS HUB */}
      <aside
        className={`${
          mobileShowThread ? 'hidden md:flex' : 'flex'
        } w-full md:w-[360px] lg:w-[390px] border-r border-[var(--ml-border)] flex-col h-full shrink-0 bg-[var(--ml-surface)] overflow-x-hidden`}
      >
        {/* Top Messenger Brand Bar */}
        <div className="px-4 py-3 border-b border-[var(--ml-border)] flex items-center justify-between gap-2">
          <WaveLogo size={32} showWordmark />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMainTab('friends');
                setFriendsSubTab(pendingFriendRequests.length > 0 ? 'requests' : 'suggested');
              }}
              title="Find Friends & Requests"
              aria-label="Find Friends"
              className="w-10 h-10 rounded-xl bg-[var(--ml-surface-soft)] hover:border-[var(--ml-accent-teal)] border border-[var(--ml-border)] flex items-center justify-center text-[var(--ml-text-primary)] transition cursor-pointer relative"
            >
              <UserPlus className="w-4 h-4" />
              {pendingFriendRequests.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--ml-accent-gold)] text-[#13161C] text-[9px] font-bold flex items-center justify-center">
                  {pendingFriendRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowCreateGroup(true)}
              title="New Group Chat"
              aria-label="Create new group"
              className="w-10 h-10 rounded-xl bg-[var(--ml-surface-soft)] hover:border-[var(--ml-accent-teal)] border border-[var(--ml-border)] flex items-center justify-center text-[var(--ml-text-primary)] transition cursor-pointer"
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close MOTHERLAND Messenger"
              aria-label="Close MOTHERLAND Messenger"
              className="w-10 h-10 rounded-xl bg-[var(--ml-surface-soft)] hover:bg-red-500/15 hover:text-red-400 border border-[var(--ml-border)] flex items-center justify-center text-[var(--ml-text-secondary)] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Primary Navigation */}
        <div className="px-3.5 pt-3 pb-2 space-y-2.5 border-b border-[var(--ml-border)]/60">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--ml-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                mainTab === 'friends'
                  ? 'Search MOTHERLAND users to add...'
                  : 'Search chats or find real users...'
              }
              className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-sm text-[var(--ml-text-primary)] focus:outline-none focus:border-[var(--ml-accent-teal)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ml-text-muted)] hover:text-[var(--ml-text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Primary MOTHERLAND Messenger Tabs + Official Meta Page Messenger Bridge */}
          <div className="grid grid-cols-5 gap-1 bg-[var(--ml-surface-soft)] p-1 rounded-xl border border-[var(--ml-border)]">
            {[
              { id: 'chats', label: 'Chats', count: 0 },
              { id: 'groups', label: 'Groups', count: 0 },
              { id: 'friends', label: 'Friends', count: pendingFriendRequests.length },
              { id: 'calls', label: 'Calls', count: 0 },
              {
                id: 'fb_messenger',
                label: 'FB Bridge',
                count: metaConvs.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
              },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`messenger-tab-${t.id}`}
                onClick={() => {
                  setMainTab(t.id as any);
                  if (t.id !== 'fb_messenger') {
                    setActiveMetaConvId(null);
                  } else {
                    void loadMetaMessengerBridge();
                  }
                  if (t.id === 'calls') {
                    api
                      .getCallHistory()
                      .then((res) => setCallsHistory(res.calls || []))
                      .catch(() => {});
                  } else if (t.id === 'friends') {
                    void loadFriendsHubData();
                  }
                }}
                className={`py-2 rounded-lg text-[11px] sm:text-xs font-semibold transition whitespace-nowrap cursor-pointer flex items-center justify-center gap-1 ${
                  mainTab === t.id
                    ? 'bg-[var(--ml-accent-teal)] text-white shadow-sm'
                    : 'text-[var(--ml-text-secondary)] hover:text-[var(--ml-text-primary)]'
                }`}
              >
                <span>{t.label}</span>
                {t.count > 0 && (
                  <span
                    className={`min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums ${
                      mainTab === t.id
                        ? 'bg-white/25 text-white'
                        : 'bg-[var(--ml-accent-gold)] text-[#13161C]'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Sub-Filters for Chats / Groups */}
          {(mainTab === 'chats' || mainTab === 'groups') && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unread', label: 'Unread' },
                  { id: 'pinned', label: 'Pinned' },
                  {
                    id: 'requests',
                    label: msgRequestCount > 0 ? `Msg Req (${msgRequestCount})` : 'Msg Req',
                  },
                  { id: 'archived', label: 'Archived' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSubFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition whitespace-nowrap cursor-pointer ${
                    subFilter === f.id
                      ? 'bg-[var(--ml-accent-gold)]/20 text-[var(--ml-accent-gold)] border border-[var(--ml-accent-gold)]/40'
                      : 'text-[var(--ml-text-muted)] hover:bg-[var(--ml-surface-soft)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {/* Sub-Tabs for Friends & People Social Hub */}
          {mainTab === 'friends' && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: 'friends', label: `Friends (${friendsList.length})` },
                { id: 'requests', label: `Requests (${pendingFriendRequests.length})` },
                { id: 'suggested', label: `Suggested (${suggestedList.length})` },
                { id: 'sent', label: `Sent (${sentFriendRequests.length})` },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  data-testid={`messenger-friends-subtab-${st.id}`}
                  onClick={() => setFriendsSubTab(st.id as any)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition whitespace-nowrap cursor-pointer ${
                    friendsSubTab === st.id
                      ? 'bg-[var(--ml-accent-gold)]/20 text-[var(--ml-accent-gold)] border border-[var(--ml-accent-gold)]/40'
                      : 'text-[var(--ml-text-muted)] hover:bg-[var(--ml-surface-soft)]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Inline Friends Toast & Confirmation Banner */}
        {friendsFlash && (
          <div
            className={`mx-3 mt-2 px-3 py-2 rounded-xl text-xs flex items-center gap-2 ${
              friendsFlash.isError
                ? 'bg-red-500/15 border border-red-500/30 text-red-400'
                : 'bg-[var(--ml-accent-teal)]/15 border border-[var(--ml-accent-teal)]/35 text-[var(--ml-accent-teal)]'
            }`}
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{friendsFlash.text}</span>
          </div>
        )}

        {confirmPersonAction && (
          <div className="mx-3 mt-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs space-y-2">
            <p className="text-[var(--ml-text-primary)] font-medium">
              {confirmPersonAction.type === 'remove'
                ? `Remove ${confirmPersonAction.name} from your friends?`
                : `Block ${confirmPersonAction.name}? They will no longer be able to message or view you.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPersonAction(null)}
                className="px-2.5 py-1 rounded-lg bg-[var(--ml-surface)] border border-[var(--ml-border)] text-[var(--ml-text-secondary)] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmFriendMutation()}
                className="px-2.5 py-1 rounded-lg bg-red-500 text-white font-bold cursor-pointer"
              >
                {confirmPersonAction.type === 'remove' ? 'Remove' : 'Block'}
              </button>
            </div>
          </div>
        )}

        {/* Active Online Strip on Chats Tab */}
        {mainTab === 'chats' && !searchQuery && onlineContacts.length > 0 && (
          <div className="px-3.5 py-2 border-b border-[var(--ml-border)] flex items-center gap-3 overflow-x-auto no-scrollbar">
            {onlineContacts.map((peer) => (
              <button
                key={peer.id}
                type="button"
                onClick={() => void handleStartDirectChat(peer.id)}
                className="flex flex-col items-center gap-1 shrink-0 w-14 group cursor-pointer"
              >
                <div className="relative">
                  {peer.avatar ? (
                    <img
                      src={peer.avatar}
                      alt={peer.displayName}
                      className="w-11 h-11 rounded-full object-cover ring-2 ring-[var(--ml-accent-teal)]/50 group-hover:ring-[var(--ml-accent-teal)] transition"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-sm ring-2 ring-[var(--ml-accent-teal)]/50">
                      {(peer.displayName || 'M').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[var(--ml-surface)]" />
                </div>
                <span className="text-[11px] font-medium text-[var(--ml-text-secondary)] truncate w-full text-center">
                  {peer.displayName.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Sidebar Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {/* Real MOTHERLAND Users Search Results (Always surfaces real users with Add Friend + Message) */}
          {searchQuery.trim() && (
            <div className="mb-2 pb-2 border-b border-[var(--ml-border)] space-y-1">
              <div className="px-2.5 py-1 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--ml-text-muted)]">
                  {isSearchingPeople ? 'Searching real users...' : `People on MOTHERLAND (${searchedPeople.length})`}
                </p>
                {isSearchingPeople && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ml-accent-teal)]" />}
              </div>

              {!isSearchingPeople && searchedPeople.length === 0 ? (
                <p className="px-3 py-3 text-xs text-[var(--ml-text-muted)]">
                  No registered users found matching &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
              ) : (
                searchedPeople.map((person) => (
                  <div
                    key={person.id}
                    onClick={() => setViewingPerson(person)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && setViewingPerson(person)}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-[var(--ml-surface-soft)] transition text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        {person.avatar ? (
                          <img src={person.avatar} alt={person.displayName} className="w-9 h-9 rounded-full object-cover" />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-xs">
                            {(person.displayName || 'M').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        {isPeerOnline(person) && (
                          <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[var(--ml-surface)]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--ml-text-primary)] truncate">{person.displayName}</p>
                        <p className="text-[11px] text-[var(--ml-text-muted)] truncate">@{person.username}</p>
                      </div>
                    </div>
                    {renderUserFriendAction(person, true)}
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB: FRIENDS & PEOPLE HUB */}
          {mainTab === 'friends' ? (
            isLoadingFriends && friendsList.length === 0 && pendingFriendRequests.length === 0 && suggestedList.length === 0 ? (
              <div className="py-12 flex justify-center text-[var(--ml-accent-teal)]">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : friendsSubTab === 'friends' ? (
              filteredFriends.length === 0 ? (
                <div className="text-center py-10 px-4 text-xs text-[var(--ml-text-muted)] space-y-2.5">
                  <Users className="w-8 h-8 mx-auto opacity-35" />
                  <p>
                    {searchQuery
                      ? 'No matching friends found.'
                      : 'No confirmed friends yet. Check Suggested or search a MOTHERLAND user above!'}
                  </p>
                </div>
              ) : (
                filteredFriends.map((friend) => (
                  <div
                    key={friend.id}
                    onClick={() => setViewingPerson(friend)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && setViewingPerson(friend)}
                    className="flex items-center justify-between gap-2 px-2.5 py-2.5 rounded-2xl hover:bg-[var(--ml-surface-soft)] transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        {friend.avatar ? (
                          <img src={friend.avatar} alt={friend.displayName} className="w-11 h-11 rounded-full object-cover" />
                        ) : (
                          <div className="w-11 h-11 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-sm">
                            {(friend.displayName || 'M').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        {isPeerOnline(friend) && (
                          <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[var(--ml-surface)]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--ml-text-primary)] truncate">{friend.displayName}</p>
                        <p className="text-[11px] text-[var(--ml-text-muted)] truncate">
                          @{friend.username}
                          {friend.mutualFriendsCount ? ` · ${friend.mutualFriendsCount} mutual` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {onStartCall && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDirectCallUser(friend.id, 'audio')}
                            title="Audio Call"
                            aria-label={`Audio call ${friend.displayName}`}
                            className="w-8 h-8 rounded-xl bg-[var(--ml-surface-soft)] hover:bg-[var(--ml-accent-teal)] text-[var(--ml-accent-teal)] hover:text-white border border-[var(--ml-border)] flex items-center justify-center transition cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDirectCallUser(friend.id, 'video')}
                            title="Video Call"
                            aria-label={`Video call ${friend.displayName}`}
                            className="w-8 h-8 rounded-xl bg-[var(--ml-surface-soft)] hover:bg-[var(--ml-accent-teal)] text-[var(--ml-accent-teal)] hover:text-white border border-[var(--ml-border)] flex items-center justify-center transition cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleStartDirectChat(friend.id)}
                        title={`Message ${friend.displayName}`}
                        aria-label={`Message ${friend.displayName}`}
                        className="w-8 h-8 rounded-xl bg-[var(--ml-accent-teal)] text-white flex items-center justify-center hover:opacity-90 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmPersonAction({ type: 'remove', userId: friend.id, name: friend.displayName })
                        }
                        title="Remove Friend"
                        aria-label={`Remove ${friend.displayName}`}
                        className="w-8 h-8 rounded-xl bg-[var(--ml-surface-soft)] hover:bg-red-500/15 text-[var(--ml-text-muted)] hover:text-red-400 border border-[var(--ml-border)] flex items-center justify-center transition cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )
            ) : friendsSubTab === 'requests' ? (
              pendingFriendRequests.length === 0 ? (
                <div className="text-center py-10 px-4 text-xs text-[var(--ml-text-muted)]">
                  No incoming friend requests right now.
                </div>
              ) : (
                pendingFriendRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-2.5 px-2.5 py-2.5 rounded-2xl bg-[var(--ml-surface-soft)]/55 border border-[var(--ml-border)]"
                  >
                    <button
                      type="button"
                      onClick={() => setViewingPerson(req.sender)}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      {req.sender.avatar ? (
                        <img src={req.sender.avatar} alt={req.sender.displayName} className="w-10 h-10 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-sm shrink-0">
                          {(req.sender.displayName || 'M').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--ml-text-primary)] truncate">{req.sender.displayName}</p>
                        <p className="text-[11px] text-[var(--ml-text-muted)] truncate">@{req.sender.username}</p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleRespondFriendRequest(req.id, 'accept')}
                        className="min-h-[34px] px-2.5 rounded-xl bg-[var(--ml-accent-teal)] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRespondFriendRequest(req.id, 'reject')}
                        title="Decline"
                        aria-label="Decline friend request"
                        className="w-8 h-8 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)] text-[var(--ml-text-secondary)] hover:text-red-400 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )
            ) : friendsSubTab === 'suggested' ? (
              suggestedList.length === 0 ? (
                <div
                  data-testid="empty-suggested-friends"
                  className="text-center py-10 px-4 text-xs text-[var(--ml-text-muted)] space-y-2"
                >
                  <Sparkles className="w-7 h-7 mx-auto opacity-35" />
                  <p className="font-medium text-[var(--ml-text-secondary)]">No suggested users right now.</p>
                  <p>Only real MOTHERLAND accounts appear here. Search by name or @username above to find someone.</p>
                </div>
              ) : (
                suggestedList.map((user) => (
                  <div
                    key={user.id}
                    onClick={() => setViewingPerson(user)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && setViewingPerson(user)}
                    className="flex items-center justify-between gap-2.5 px-2.5 py-2.5 rounded-2xl hover:bg-[var(--ml-surface-soft)] transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        {user.avatar ? (
                          <img src={user.avatar} alt={user.displayName} className="w-10 h-10 rounded-full object-cover" />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-sm">
                            {(user.displayName || 'M').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        {isPeerOnline(user) && (
                          <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[var(--ml-surface)]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--ml-text-primary)] truncate">{user.displayName}</p>
                        <p className="text-[11px] text-[var(--ml-text-muted)] truncate">
                          @{user.username}
                          {user.mutualFriendsCount ? ` · ${user.mutualFriendsCount} mutual` : ''}
                        </p>
                      </div>
                    </div>

                    {renderUserFriendAction(user, true)}
                  </div>
                ))
              )
            ) : sentFriendRequests.length === 0 ? (
              <div className="text-center py-10 px-4 text-xs text-[var(--ml-text-muted)]">
                No outgoing pending friend requests.
              </div>
            ) : (
              sentFriendRequests.map((req) => {
                const target = req.recipient || req.sender;
                return (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-2.5 px-2.5 py-2.5 rounded-2xl hover:bg-[var(--ml-surface-soft)] transition"
                  >
                    <button
                      type="button"
                      onClick={() => target && setViewingPerson(target)}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      {target?.avatar ? (
                        <img src={target.avatar} alt={target.displayName} className="w-10 h-10 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-sm shrink-0">
                          {(target?.displayName || 'M').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--ml-text-primary)] truncate">{target?.displayName || 'User'}</p>
                        <p className="text-[11px] text-[var(--ml-text-muted)] truncate">@{target?.username || 'user'}</p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleRespondFriendRequest(req.id, 'cancel')}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[var(--ml-surface-soft)] hover:bg-red-500/15 border border-[var(--ml-border)] text-[11px] font-bold text-[var(--ml-text-secondary)] hover:text-red-400 flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  </div>
                );
              })
            )
          ) : mainTab === 'calls' ? (
            callsHistory.length === 0 ? (
              <div className="text-center py-12 px-4 text-sm text-[var(--ml-text-muted)]">
                <Phone className="w-8 h-8 mx-auto mb-2 opacity-35" />
                No audio or video calls recorded yet.
              </div>
            ) : (
              callsHistory.map((rec) => {
                const isCaller = rec.callerId === currentUser.id;
                const peerTitle = isCaller ? rec.calleeName || 'MOTHERLAND User' : rec.callerName;
                const peerAvatar = isCaller ? rec.calleeAvatar || rec.callerAvatar : rec.callerAvatar;
                const matchingConv = conversations.find((c) => c.id === rec.conversationId);
                return (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--ml-surface-soft)] transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {peerAvatar ? (
                        <img src={peerAvatar} alt={peerTitle} className="w-10 h-10 rounded-full object-cover shrink-0" />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-sm shrink-0">
                          {(peerTitle || 'M').slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--ml-text-primary)] truncate">{peerTitle}</p>
                        <div className="flex items-center gap-1.5 text-xs text-[var(--ml-text-muted)] tabular-nums">
                          {rec.status === 'missed' ? (
                            <PhoneMissed className="w-3.5 h-3.5 text-red-400" />
                          ) : isCaller ? (
                            <PhoneOutgoing className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <PhoneIncoming className="w-3.5 h-3.5 text-[var(--ml-accent-teal)]" />
                          )}
                          <span className="capitalize">{rec.status}</span>
                          {rec.durationSeconds > 0 && <span>· {formatCallDuration(rec.durationSeconds)}</span>}
                          <span>· {formatShortTime(rec.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                    {matchingConv && onStartCall && (
                      <button
                        type="button"
                        onClick={() => onStartCall(matchingConv, rec.callType)}
                        title={`Call again (${rec.callType})`}
                        aria-label={`Redial ${peerTitle}`}
                        className="w-9 h-9 rounded-xl bg-[var(--ml-accent-teal)]/15 text-[var(--ml-accent-teal)] hover:bg-[var(--ml-accent-teal)] hover:text-white flex items-center justify-center transition shrink-0 cursor-pointer"
                      >
                        {rec.callType === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                );
              })
            )
          ) : mainTab === 'fb_messenger' ? (
            <div className="space-y-3 p-1">
              {/* 1. Personal Facebook ID Link & Friends Directory (Works Immediately Without Meta App Keys) */}
              <div className="p-3 rounded-2xl bg-[#1877F2]/10 border border-[#1877F2]/30 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#1877F2] text-white flex items-center justify-center shrink-0">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--ml-text-primary)] truncate">
                        {metaStatus?.fbProfile
                          ? metaStatus.fbProfile.displayName
                          : 'Facebook ID & Friends'}
                      </p>
                      <p className="text-[10px] text-[var(--ml-text-secondary)] truncate">
                        {metaStatus?.fbProfile
                          ? `@${metaStatus.fbProfile.username} · Linked`
                          : 'আপনার Facebook আইডি ও বন্ধুদের তালিকা'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadMetaMessengerBridge()}
                    disabled={metaLoading}
                    aria-label="Refresh Facebook Messenger"
                    className="w-8 h-8 rounded-lg bg-[var(--ml-surface)] border border-[var(--ml-border)] flex items-center justify-center text-[var(--ml-text-secondary)] hover:text-[var(--ml-text-primary)] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${metaLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {metaNotice && (
                  <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-xl px-2.5 py-2">
                    {metaNotice}
                  </p>
                )}

                {metaStatus?.fbProfile ? (
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)]">
                    <div className="flex items-center gap-2 min-w-0">
                      {metaStatus.fbProfile.avatar ? (
                        <img
                          src={metaStatus.fbProfile.avatar}
                          alt={metaStatus.fbProfile.displayName}
                          className="w-9 h-9 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[#1877F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                          {metaStatus.fbProfile.displayName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--ml-text-primary)] truncate">
                          {metaStatus.fbProfile.displayName}
                        </p>
                        <a
                          href={metaStatus.fbProfile.profileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] text-[#1877F2] hover:underline truncate inline-flex items-center gap-1"
                        >
                          <span>facebook.com/{metaStatus.fbProfile.username}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleUnlinkFbProfile()}
                      className="px-2.5 py-1 rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20 text-[10px] font-bold shrink-0 cursor-pointer"
                    >
                      Unlink
                    </button>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleSaveFbProfile(e)} className="space-y-2">
                    <p className="text-[11px] text-[var(--ml-text-secondary)] leading-relaxed">
                      নিরাপত্তার জন্য Facebook পাসওয়ার্ড দেওয়ার প্রয়োজন নেই (Meta বাইরের অ্যাপে ব্যক্তিগত ফ্রেন্ড লিস্ট অটো-সিঙ্ক বন্ধ রেখেছে)। আপনার Facebook প্রোফাইল লিংক বা ইউজারনেম দিলে বন্ধুরা আপনাকে খুঁজে সরাসরি চ্যাট করতে পারবে।
                    </p>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={fbIdInput}
                        onChange={(e) => setFbIdInput(e.target.value)}
                        placeholder="facebook.com/username বা @id"
                        className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)] text-base sm:text-xs text-[var(--ml-text-primary)] focus:outline-none focus:border-[#1877F2]"
                      />
                      <button
                        type="submit"
                        disabled={fbSavingProfile || !fbIdInput.trim()}
                        className="px-3 py-2 rounded-xl bg-[#1877F2] text-white text-xs font-bold shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        {fbSavingProfile ? '...' : 'Link ID'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Add a Facebook friend quickly by profile link / m.me / username */}
                <form onSubmit={(e) => void handleAddFbFriend(e)} className="pt-2 border-t border-[#1877F2]/20 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--ml-text-muted)]">
                    Add Facebook Friend to Chat
                  </p>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={fbFriendInput}
                      onChange={(e) => setFbFriendInput(e.target.value)}
                      placeholder="বন্ধুর FB লিংক / m.me / ইউজারনেম"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)] text-base sm:text-xs text-[var(--ml-text-primary)] focus:outline-none focus:border-[#1877F2]"
                    />
                    <button
                      type="submit"
                      disabled={fbAddingFriend || !fbFriendInput.trim()}
                      className="px-3 py-1.5 rounded-xl bg-[var(--ml-surface)] border border-[#1877F2]/40 text-[#1877F2] hover:bg-[#1877F2] hover:text-white text-xs font-bold shrink-0 disabled:opacity-50 cursor-pointer transition"
                    >
                      {fbAddingFriend ? '...' : '+ Add'}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={fbFriendNameInput}
                    onChange={(e) => setFbFriendNameInput(e.target.value)}
                    placeholder="নাম (ঐচ্ছিক)"
                    className="w-full px-2.5 py-1 rounded-lg bg-[var(--ml-surface)]/70 border border-[var(--ml-border)] text-base sm:text-[11px] text-[var(--ml-text-primary)] focus:outline-none"
                  />
                </form>
              </div>

              {/* Synced MOTHERLAND Users who also linked their Facebook ID -> Real 2-way chat inside MOTHERLAND */}
              {(metaStatus?.matchedMotherlandUsers?.length || 0) > 0 && (
                <div className="space-y-1">
                  <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                    Facebook Friends on MOTHERLAND ({metaStatus?.matchedMotherlandUsers?.length})
                  </p>
                  {metaStatus!.matchedMotherlandUsers!
                    .filter((mu) => {
                      const q = searchQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        mu.displayName.toLowerCase().includes(q) ||
                        mu.fbDisplayName.toLowerCase().includes(q) ||
                        mu.fbUsername.toLowerCase().includes(q)
                      );
                    })
                    .map((mu) => (
                      <div
                        key={mu.userId}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-2xl bg-[var(--ml-surface)]/60 border border-[var(--ml-border)]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {mu.avatar ? (
                            <img src={mu.avatar} alt={mu.displayName} className="w-9 h-9 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs font-bold shrink-0">
                              {mu.displayName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[var(--ml-text-primary)] truncate">
                              {mu.fbDisplayName || mu.displayName}
                            </p>
                            <p className="text-[10px] text-[var(--ml-text-muted)] truncate">
                              FB: @{mu.fbUsername}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setMainTab('chats');
                            void handleStartDirectChat(mu.userId);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--ml-accent-teal)] text-white text-[10px] font-bold shrink-0 cursor-pointer"
                        >
                          Message
                        </button>
                      </div>
                    ))}
                </div>
              )}

              {/* Saved Personal Facebook Friends List */}
              {(metaStatus?.fbFriends?.length || 0) > 0 && (
                <div className="space-y-1">
                  <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--ml-text-muted)]">
                    Saved Facebook Friends ({metaStatus?.fbFriends?.length})
                  </p>
                  {metaStatus!.fbFriends!
                    .filter((ff) => {
                      const q = searchQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        ff.name.toLowerCase().includes(q) ||
                        ff.username.toLowerCase().includes(q)
                      );
                    })
                    .map((ff) => (
                      <div
                        key={ff.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-2xl transition ${
                          selectedFbFriend?.id === ff.id
                            ? 'bg-[#1877F2]/15 border border-[#1877F2]/40'
                            : 'hover:bg-[var(--ml-surface-soft)] border border-transparent'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFbFriend(ff);
                            setActiveMetaConvId(null);
                            setActiveConversation(null);
                            setMobileShowThread(true);
                          }}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {ff.avatar ? (
                            <img src={ff.avatar} alt={ff.name} className="w-9 h-9 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center text-xs font-bold shrink-0">
                              {ff.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[var(--ml-text-primary)] truncate">
                              {ff.name}
                            </p>
                            <p className="text-[10px] text-[var(--ml-text-muted)] truncate">
                              m.me/{ff.username}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={ff.mMeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-lg bg-[#1877F2] text-white text-[10px] font-bold inline-flex items-center gap-1 hover:opacity-90"
                          >
                            <span>Chat</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleRemoveFbFriend(ff.id)}
                            aria-label="Remove Facebook friend"
                            className="p-1.5 rounded-lg text-[var(--ml-text-muted)] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {/* Followed Facebook Creators from Video Feed */}
              {followedFbCreators.length > 0 && (
                <div className="space-y-1 pt-2 border-t border-[var(--ml-border)]">
                  <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--ml-text-muted)]">
                    Followed Facebook Creators ({followedFbCreators.length})
                  </p>
                  {followedFbCreators.map((fc) => {
                    const handle = (fc.username || fc.displayName || '').replace(/^@/, '').replace(/\s+/g, '');
                    const mMeUrl = `https://m.me/${encodeURIComponent(handle)}`;
                    return (
                      <div
                        key={fc.creatorId}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-[var(--ml-surface-soft)]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {fc.avatar ? (
                            <img src={fc.avatar} alt={fc.displayName} className="w-8 h-8 rounded-full object-cover shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center text-xs font-bold shrink-0">
                              {fc.displayName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <span className="text-xs font-semibold text-[var(--ml-text-primary)] truncate">
                            {fc.displayName}
                          </span>
                        </div>
                        <a
                          href={mMeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-[#1877F2]/15 text-[#1877F2] text-[10px] font-bold inline-flex items-center gap-1 shrink-0 hover:bg-[#1877F2] hover:text-white transition"
                        >
                          <span>m.me</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 2. Collapsible Official Meta Page 2-Way Messenger OAuth */}
              <div className="pt-2 border-t border-[var(--ml-border)] space-y-2">
                <button
                  type="button"
                  onClick={() => setShowMetaPagePanel((v) => !v)}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl bg-[var(--ml-surface-soft)] text-[11px] font-bold text-[var(--ml-text-secondary)] hover:text-[var(--ml-text-primary)] cursor-pointer"
                >
                  <span>
                    {metaStatus?.connected
                      ? `Connected Page: ${metaStatus.pageName}`
                      : 'Facebook Page 2-Way Inbox (Meta App OAuth)'}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMetaPagePanel || metaStatus?.connected ? 'rotate-180' : ''}`} />
                </button>

                {(showMetaPagePanel || metaStatus?.connected) && (
                  <div className="p-2.5 rounded-2xl bg-[var(--ml-surface)] border border-[var(--ml-border)] space-y-2">
                    {metaStatus?.connected ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDisconnectMeta()}
                          className="w-full py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-bold cursor-pointer"
                        >
                          Disconnect Facebook Page
                        </button>
                        {metaConvs.length === 0 ? (
                          <p className="py-2 text-xs text-[var(--ml-text-muted)] text-center">
                            No incoming Page messages yet.
                          </p>
                        ) : (
                          metaConvs.map((mc) => (
                            <button
                              key={mc.id}
                              type="button"
                              onClick={() => {
                                setSelectedFbFriend(null);
                                void openMetaThread(mc.id);
                              }}
                              className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition cursor-pointer ${
                                activeMetaConvId === mc.id
                                  ? 'bg-[#1877F2]/15 border border-[#1877F2]/40'
                                  : 'hover:bg-[var(--ml-surface-soft)]'
                              }`}
                            >
                              <div className="w-8 h-8 rounded-full bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center font-bold text-xs shrink-0">
                                {(mc.participantName || 'F').slice(0, 1).toUpperCase()}
                              </div>
                              <div className="flex-1 min-w-0">
                                <span className="text-xs font-bold text-[var(--ml-text-primary)] truncate block">
                                  {mc.participantName}
                                </span>
                                <span className="text-[10px] text-[var(--ml-text-secondary)] truncate block">
                                  {mc.lastMessageText || 'Open thread'}
                                </span>
                              </div>
                            </button>
                          ))
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleConnectMetaOAuth()}
                        disabled={metaConnecting}
                        className="w-full py-2 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {metaConnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                        <span>Connect Facebook Page (OAuth)</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : isLoading && conversations.length === 0 ? (
            <p className="text-center py-10 text-sm text-[var(--ml-text-muted)]">Loading conversations...</p>
          ) : visibleConversations.length === 0 ? (
            <div className="text-center py-12 px-4 text-sm text-[var(--ml-text-muted)] space-y-2.5">
              <WaveLogo size={40} className="mx-auto opacity-75" />
              <p>
                {subFilter === 'requests'
                  ? 'No pending message requests.'
                  : 'No conversations yet. Search a MOTHERLAND user above or check Friends to start chatting!'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setMainTab('friends');
                  setFriendsSubTab(pendingFriendRequests.length > 0 ? 'requests' : 'suggested');
                }}
                className="px-3.5 py-2 rounded-xl bg-[var(--ml-accent-teal)]/15 text-[var(--ml-accent-teal)] border border-[var(--ml-accent-teal)]/35 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Browse Friends &amp; People</span>
              </button>
            </div>
          ) : (
            visibleConversations.map((conv) => {
              const title = getConvTitle(conv);
              const avatar = getConvAvatar(conv);
              const peer = getPeer(conv);
              const online = peer ? isPeerOnline(peer) : false;
              const isSelected = activeConversation?.id === conv.id;
              const typing = typingMap[conv.id];
              const someoneTyping = Boolean(
                typing && typing.userId !== currentUser.id && typing.expiresAt > Date.now()
              );

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => void openThread(conv)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--ml-accent-teal)]/15 border border-[var(--ml-accent-teal)]/35'
                      : 'hover:bg-[var(--ml-surface-soft)] border border-transparent'
                  }`}
                >
                  <div className="relative shrink-0">
                    {avatar ? (
                      <img src={avatar} alt={title} className="w-12 h-12 rounded-full object-cover" />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold">
                        {title.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    {online && (
                      <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[var(--ml-surface)]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-[var(--ml-text-primary)] truncate flex items-center gap-1">
                        {title}
                        {conv.isPinned && <Pin className="w-3 h-3 text-[var(--ml-accent-gold)] shrink-0" />}
                        {conv.isMuted && <BellOff className="w-3 h-3 text-[var(--ml-text-muted)] shrink-0" />}
                        {Boolean(conv.disappearingSeconds) && (
                          <Clock className="w-3 h-3 text-[var(--ml-accent-teal)] shrink-0" />
                        )}
                      </span>
                      <span className="text-[11px] text-[var(--ml-text-muted)] tabular-nums shrink-0">
                        {conv.lastMessage ? formatShortTime(conv.lastMessage.createdAt) : ''}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p
                        className={`text-xs truncate ${
                          someoneTyping
                            ? 'text-[var(--ml-accent-teal)] font-medium'
                            : conv.unreadCount > 0
                            ? 'text-[var(--ml-text-primary)] font-semibold'
                            : 'text-[var(--ml-text-secondary)]'
                        }`}
                      >
                        {someoneTyping
                          ? `${typing.userName.split(' ')[0]} is typing...`
                          : conv.lastMessage?.isDeleted
                          ? 'Message deleted'
                          : conv.lastMessage?.text
                          ? conv.lastMessage.text
                          : conv.lastMessage?.mediaType === 'audio'
                          ? 'Voice message'
                          : conv.lastMessage?.mediaType
                          ? `Sent ${conv.lastMessage.mediaType}`
                          : conv.isGroup
                          ? `${conv.participants.length} members`
                          : 'Start conversation'}
                      </p>

                      {conv.unreadCount > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--ml-accent-teal)] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                          {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT PANE: ACTIVE CONVERSATION OR PERSON PROFILE INSPECTOR */}
      <main
        className={`${
          mobileShowThread ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 w-full flex-col h-full bg-[var(--ml-bg)] relative overflow-x-hidden`}
      >
        {viewingPerson && !mobileShowThread ? (
          <div className="flex-1 overflow-y-auto p-6 flex items-center justify-center">
            <div className="w-full max-w-md rounded-3xl bg-[var(--ml-surface)] border border-[var(--ml-border)] overflow-hidden shadow-xl">
              <div className="h-28 bg-[var(--ml-surface-soft)] relative">
                {viewingPerson.coverImage ? (
                  <img src={viewingPerson.coverImage} alt={viewingPerson.displayName} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0F2942] via-[#1B5164] to-[#1D6A68]" />
                )}
                <button
                  type="button"
                  onClick={() => setViewingPerson(null)}
                  aria-label="Close profile preview"
                  className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/50 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 -mt-10 relative space-y-4">
                <div className="flex items-end justify-between gap-3">
                  {viewingPerson.avatar ? (
                    <img
                      src={viewingPerson.avatar}
                      alt={viewingPerson.displayName}
                      className="w-20 h-20 rounded-2xl object-cover border-2 border-[var(--ml-accent-gold)] shadow-lg bg-[var(--ml-surface)]"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-2xl border-2 border-[var(--ml-accent-gold)] shadow-lg bg-[var(--ml-surface)] flex items-center justify-center text-2xl font-bold text-[var(--ml-accent-teal)]">
                      {viewingPerson.displayName?.[0] || 'U'}
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    {renderUserFriendAction(viewingPerson, false)}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-lg font-bold text-[var(--ml-text-primary)]">{viewingPerson.displayName}</h3>
                    {viewingPerson.isVerified && <Shield className="w-4 h-4 text-[var(--ml-accent-teal)]" />}
                  </div>
                  <p className="text-xs text-[var(--ml-text-secondary)]">@{viewingPerson.username}</p>
                </div>

                {viewingPerson.bio && (
                  <p className="text-xs text-[var(--ml-text-primary)] leading-relaxed">{viewingPerson.bio}</p>
                )}

                <div className="flex flex-wrap gap-3 text-[11px] text-[var(--ml-text-secondary)]">
                  {viewingPerson.location && (
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[var(--ml-accent-teal)]" />
                      {viewingPerson.location}
                    </span>
                  )}
                  {viewingPerson.work && (
                    <span className="flex items-center gap-1">
                      <Briefcase className="w-3.5 h-3.5 text-[var(--ml-accent-gold)]" />
                      {viewingPerson.work}
                    </span>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--ml-border)] flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-4">
                    <span>
                      <strong className="text-[var(--ml-text-primary)]">{viewingPerson.friendsCount}</strong>{' '}
                      <span className="text-[var(--ml-text-secondary)]">Friends</span>
                    </span>
                    <span>
                      <strong className="text-[var(--ml-text-primary)]">{viewingPerson.followersCount}</strong>{' '}
                      <span className="text-[var(--ml-text-secondary)]">Supporters</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleSupport(viewingPerson.id)}
                      className="px-2.5 py-1.5 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-[11px] font-semibold flex items-center gap-1 hover:border-[var(--ml-accent-gold)] cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-[var(--ml-accent-gold)]" />
                      <span>{viewingPerson.isFollowing ? 'Supporting' : 'Support'}</span>
                    </button>
                    {viewingPerson.relationshipStatus === 'friend' && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmPersonAction({
                            type: 'remove',
                            userId: viewingPerson.id,
                            name: viewingPerson.displayName,
                          })
                        }
                        title="Remove friend"
                        className="p-2 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-[var(--ml-text-secondary)] hover:text-red-400 cursor-pointer"
                      >
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmPersonAction({
                          type: 'block',
                          userId: viewingPerson.id,
                          name: viewingPerson.displayName,
                        })
                      }
                      title="Block user"
                      className="p-2 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-[var(--ml-text-secondary)] hover:text-red-400 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : mainTab === 'fb_messenger' && selectedFbFriend ? (
          <div className="flex-1 flex flex-col h-full">
            <header className="px-3 sm:px-4 py-2.5 border-b border-[var(--ml-border)] bg-[var(--ml-surface)]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  aria-label="Back to Facebook friends"
                  className="md:hidden w-9 h-9 rounded-xl hover:bg-[var(--ml-surface-soft)] flex items-center justify-center cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                {selectedFbFriend.avatar ? (
                  <img
                    src={selectedFbFriend.avatar}
                    alt={selectedFbFriend.name}
                    className="w-10 h-10 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center font-bold shrink-0">
                    {selectedFbFriend.name.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--ml-text-primary)] truncate">
                    {selectedFbFriend.name}
                  </p>
                  <p className="text-[11px] text-[#1877F2] truncate">
                    @{selectedFbFriend.username} · Facebook Messenger
                  </p>
                </div>
              </div>
            </header>
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
              {selectedFbFriend.avatar ? (
                <img
                  src={selectedFbFriend.avatar}
                  alt={selectedFbFriend.name}
                  className="w-20 h-20 rounded-full object-cover border-2 border-[#1877F2]"
                />
              ) : (
                <div className="w-20 h-20 rounded-full bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center text-2xl font-bold border-2 border-[#1877F2]">
                  {selectedFbFriend.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="max-w-sm space-y-1.5">
                <h4 className="text-base font-bold text-[var(--ml-text-primary)]">{selectedFbFriend.name}</h4>
                <p className="text-xs text-[var(--ml-text-secondary)] leading-relaxed">
                  নিচের বাটনে ট্যাপ করলে সরাসরি আপনার আসল Facebook Messenger (`m.me/{selectedFbFriend.username}`)-এ {selectedFbFriend.name}-এর চ্যাট ওপেন হবে এবং সেখানে মেসেজ ও রিপ্লাই চলবে।
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <a
                  href={selectedFbFriend.mMeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-bold inline-flex items-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Open in Real Messenger</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={selectedFbFriend.profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)] text-xs font-bold text-[var(--ml-text-primary)] inline-flex items-center gap-1.5"
                >
                  <span>Facebook Profile</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        ) : mainTab === 'fb_messenger' && activeMetaConvId ? (
          (() => {
            const activeMetaConv = metaConvs.find((c) => c.id === activeMetaConvId);
            return (
              <>
                <header className="px-3 sm:px-4 py-2.5 border-b border-[var(--ml-border)] bg-[var(--ml-surface)]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMobileShowThread(false)}
                      aria-label="Back to Facebook conversations"
                      className="md:hidden w-9 h-9 rounded-xl hover:bg-[var(--ml-surface-soft)] flex items-center justify-center cursor-pointer"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="w-10 h-10 rounded-full bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center font-bold shrink-0">
                      {(activeMetaConv?.participantName || 'F').slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--ml-text-primary)] truncate">
                        {activeMetaConv?.participantName || 'Facebook Contact'}
                      </p>
                      <p className="text-[11px] text-[#1877F2] truncate">
                        Facebook Page Messenger · {metaStatus?.pageName || 'Connected'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openMetaThread(activeMetaConvId)}
                    className="w-9 h-9 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] flex items-center justify-center text-[var(--ml-text-secondary)] hover:text-[var(--ml-text-primary)] cursor-pointer"
                    title="Sync messages"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                </header>

                <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
                  {metaMessages.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[var(--ml-text-muted)]">
                      No messages loaded in this thread yet. Send a message below to reply directly on Facebook Messenger.
                    </div>
                  ) : (
                    metaMessages.map((mm) => (
                      <div
                        key={mm.id}
                        className={`flex ${mm.isFromPage ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[78%] px-3.5 py-2 rounded-2xl text-sm ${
                            mm.isFromPage
                              ? 'bg-[#1877F2] text-white rounded-br-sm'
                              : 'bg-[var(--ml-surface)] border border-[var(--ml-border)] text-[var(--ml-text-primary)] rounded-bl-sm'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{mm.text}</p>
                          <p
                            className={`text-[10px] mt-1 ${
                              mm.isFromPage ? 'text-white/75' : 'text-[var(--ml-text-muted)]'
                            }`}
                          >
                            {formatShortTime(mm.timestamp)}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={metaMessagesEndRef} />
                </div>

                <footer className="p-2.5 sm:p-3 border-t border-[var(--ml-border)] bg-[var(--ml-surface)] shrink-0">
                  {metaNotice && (
                    <p className="text-xs text-red-400 mb-1.5 px-1">{metaNotice}</p>
                  )}
                  <form onSubmit={(e) => void handleSendMetaMessage(e)} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={metaInput}
                      onChange={(e) => setMetaInput(e.target.value)}
                      placeholder="Reply to real Facebook Messenger..."
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-base sm:text-sm text-[var(--ml-text-primary)] focus:outline-none focus:border-[#1877F2]"
                    />
                    <button
                      type="submit"
                      disabled={metaSending || !metaInput.trim()}
                      className="w-10 h-10 rounded-xl bg-[#1877F2] text-white flex items-center justify-center disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {metaSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    </button>
                  </form>
                </footer>
              </>
            );
          })()
        ) : !activeConversation ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <WaveLogo size={68} className="mb-4" />
            <h3 className="font-display font-bold text-xl text-[var(--ml-text-primary)] mb-2">
              MOTHERLAND Messenger
            </h3>
            <p className="text-sm text-[var(--ml-text-secondary)] max-w-md mb-5">
              Connect with real friends, manage friend requests, chat with voice notes and files, create group circles, or start crisp audio &amp; video calls.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setMainTab('friends')}
                className="px-4 py-2.5 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)] text-[var(--ml-text-primary)] text-xs font-semibold inline-flex items-center gap-2 hover:border-[var(--ml-accent-teal)] cursor-pointer"
              >
                <Users className="w-4 h-4 text-[var(--ml-accent-teal)]" /> Friends &amp; Requests
              </button>
              <button
                type="button"
                onClick={() => setShowCreateGroup(true)}
                className="px-4 py-2.5 rounded-xl bg-[var(--ml-accent-teal)] text-white text-xs font-semibold inline-flex items-center gap-2 hover:opacity-90 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" /> New Group Chat
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <header className="px-3 sm:px-4 py-2.5 border-b border-[var(--ml-border)] bg-[var(--ml-surface)]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobileShowThread(false);
                    setShowInfoDrawer(false);
                  }}
                  aria-label="Back to Messenger list"
                  className="md:hidden w-10 h-10 rounded-xl flex items-center justify-center hover:bg-[var(--ml-surface-soft)] cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => activePeer && setViewingPerson(activePeer)}
                  className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                >
                  <div className="relative shrink-0">
                    {getConvAvatar(activeConversation) ? (
                      <img
                        src={getConvAvatar(activeConversation)}
                        alt={getConvTitle(activeConversation)}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-sm">
                        {(getConvTitle(activeConversation) || 'M').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    {activePeerOnline && (
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[var(--ml-surface)]" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <h4 className="font-display font-bold text-sm text-[var(--ml-text-primary)] truncate">
                      {getConvTitle(activeConversation)}
                    </h4>
                    <p className="text-[11px] text-[var(--ml-text-secondary)] truncate">
                      {isPeerTyping
                        ? `${typingEntry?.userName.split(' ')[0]} is typing...`
                        : activeConversation.isGroup
                        ? `${activeConversation.participants.length} members`
                        : activePeerOnline
                        ? 'Active now'
                        : activePeer?.lastActiveAt && activePeer.privacy?.showLastSeen !== false
                        ? `Last seen ${formatShortTime(activePeer.lastActiveAt)}`
                        : `@${activePeer?.username || 'member'}`}
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                {onStartCall && !showPendingAcceptBanner && (
                  <>
                    <button
                      type="button"
                      onClick={() => onStartCall(activeConversation, 'audio')}
                      title="Start Audio Call"
                      aria-label="Start Audio Call"
                      className="w-10 h-10 rounded-xl hover:bg-[var(--ml-surface-soft)] text-[var(--ml-accent-teal)] flex items-center justify-center transition cursor-pointer"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(activeConversation, 'video')}
                      title="Start Video Call"
                      aria-label="Start Video Call"
                      className="w-10 h-10 rounded-xl hover:bg-[var(--ml-surface-soft)] text-[var(--ml-accent-teal)] flex items-center justify-center transition cursor-pointer"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowInChatSearch((v) => !v)}
                  title="Search inside chat"
                  aria-label="Search inside chat"
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer ${
                    showInChatSearch
                      ? 'bg-[var(--ml-accent-teal)]/15 text-[var(--ml-accent-teal)]'
                      : 'hover:bg-[var(--ml-surface-soft)] text-[var(--ml-text-secondary)]'
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowInfoDrawer((v) => !v)}
                  title="Conversation & Safety Info"
                  aria-label="Conversation info"
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer ${
                    showInfoDrawer
                      ? 'bg-[var(--ml-accent-teal)]/15 text-[var(--ml-accent-teal)]'
                      : 'hover:bg-[var(--ml-surface-soft)] text-[var(--ml-text-secondary)]'
                  }`}
                >
                  <Info className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* In-Chat Search Bar */}
            {showInChatSearch && (
              <div className="px-4 py-2 border-b border-[var(--ml-border)] bg-[var(--ml-surface)] space-y-2">
                <div className="flex items-center gap-2">
                  <Search className="w-4 h-4 text-[var(--ml-text-muted)]" />
                  <input
                    type="text"
                    value={inChatQuery}
                    onChange={(e) => setInChatQuery(e.target.value)}
                    placeholder="Search messages in this thread..."
                    className="flex-1 bg-transparent text-sm text-[var(--ml-text-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setShowInChatSearch(false);
                      setInChatQuery('');
                    }}
                    className="text-xs font-semibold text-[var(--ml-text-secondary)] cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {inChatResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto space-y-1 pt-1 border-t border-[var(--ml-border)]">
                    {inChatResults.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onClick={() => scrollToMessage(hit.id)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--ml-surface-soft)] text-xs cursor-pointer"
                      >
                        <span className="font-semibold text-[var(--ml-accent-teal)]">{hit.senderName}: </span>
                        <span className="text-[var(--ml-text-primary)]">{hit.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Disappearing Timer Strip */}
            {Boolean(activeConversation.disappearingSeconds) && (
              <div className="px-4 py-1.5 bg-[var(--ml-accent-teal)]/10 border-b border-[var(--ml-accent-teal)]/25 flex items-center justify-center gap-2 text-[11px] font-medium text-[var(--ml-accent-teal)]">
                <Clock className="w-3.5 h-3.5" />
                <span>
                  Disappearing messages active: new messages expire in{' '}
                  {activeConversation.disappearingSeconds === 86400 ? '24 hours' : '7 days'}.
                </span>
              </div>
            )}

            {/* Pinned Message Banner */}
            {pinnedMessages.length > 0 && (
              <button
                type="button"
                onClick={() => scrollToMessage(pinnedMessages[pinnedMessages.length - 1].id)}
                className="px-4 py-2 bg-[var(--ml-surface)] border-b border-[var(--ml-border)] flex items-center justify-between gap-2 text-left hover:bg-[var(--ml-surface-soft)] transition cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-3.5 h-3.5 text-[var(--ml-accent-gold)] shrink-0" />
                  <p className="text-xs text-[var(--ml-text-primary)] truncate">
                    <span className="font-semibold">Pinned: </span>
                    {pinnedMessages[pinnedMessages.length - 1].text || 'Media attachment'}
                  </p>
                </div>
                <span className="text-[10px] font-semibold text-[var(--ml-accent-teal)] shrink-0">Jump</span>
              </button>
            )}

            {/* Message Request Pending Prompt */}
            {showPendingAcceptBanner && (
              <div className="p-3.5 bg-[var(--ml-surface)] border-b border-[var(--ml-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-[var(--ml-accent-gold)] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-[var(--ml-text-primary)]">
                      Message Request
                    </p>
                    <p className="text-xs text-[var(--ml-text-secondary)]">
                      {activePeer?.displayName || 'This user'} isn&apos;t in your friends list yet. Accept to reply or start calls.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRespondMessageRequest('decline')}
                    className="px-3.5 py-2 rounded-xl border border-red-500/35 text-red-400 text-xs font-semibold hover:bg-red-500/10 cursor-pointer"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRespondMessageRequest('accept')}
                    className="px-4 py-2 rounded-xl bg-[var(--ml-accent-teal)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Accept
                  </button>
                </div>
              </div>
            )}

            {/* Messages Scroll Feed */}
            <div
              ref={messagesScrollRef}
              onScroll={(e) => {
                if (e.currentTarget.scrollTop < 60 && hasMoreOlder && !isLoadingOlder) {
                  void loadOlderMessages();
                }
              }}
              className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-3"
            >
              {hasMoreOlder && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    onClick={() => void loadOlderMessages()}
                    disabled={isLoadingOlder}
                    className="px-3.5 py-1.5 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)] text-xs font-semibold text-[var(--ml-text-secondary)] inline-flex items-center gap-1 hover:border-[var(--ml-accent-teal)] cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    {isLoadingOlder ? 'Loading earlier messages...' : 'Load older messages'}
                  </button>
                </div>
              )}

              {messages.map((msg) => {
                if (msg.messageType === 'system') {
                  return (
                    <div key={msg.id} id={`wave-msg-${msg.id}`} className="flex justify-center py-1">
                      <span className="px-3 py-1 rounded-xl bg-[var(--ml-surface)] border border-[var(--ml-border)] text-[11px] text-[var(--ml-text-muted)]">
                        {msg.text}
                      </span>
                    </div>
                  );
                }

                const isOwn = msg.senderId === currentUser.id;
                const attachments: ChatAttachment[] =
                  msg.attachments && msg.attachments.length > 0
                    ? msg.attachments
                    : msg.mediaUrl
                    ? [
                        {
                          url: msg.mediaUrl,
                          mediaType: msg.mediaType || 'image',
                          fileName: msg.fileName,
                          fileSize: msg.fileSize,
                          mimeType: msg.mimeType,
                          audioDuration: msg.audioDuration,
                          audioWaveform: msg.audioWaveform,
                        },
                      ]
                    : [];

                const reactionEntries = Object.entries(msg.reactions || {}).filter(
                  ([, users]) => Array.isArray(users) && users.length > 0
                );

                const isHighlighted = highlightedMsgId === msg.id;

                return (
                  <div
                    key={msg.id}
                    id={`wave-msg-${msg.id}`}
                    className={`group flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                  >
                    <div className={`flex items-end gap-2 max-w-[88%] sm:max-w-[74%] ${isOwn ? 'flex-row-reverse' : ''}`}>
                      {!isOwn && (
                        msg.senderAvatar ? (
                          <img
                            src={msg.senderAvatar}
                            alt={msg.senderName}
                            className="w-7 h-7 rounded-full object-cover shrink-0 mb-1"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center font-bold text-[10px] shrink-0 mb-1">
                            {(msg.senderName || 'M').slice(0, 1).toUpperCase()}
                          </div>
                        )
                      )}

                      <div
                        className={`relative rounded-2xl px-3.5 py-2.5 shadow-sm transition-all break-words ${
                          isHighlighted ? 'ring-2 ring-orange-400 scale-[1.01]' : ''
                        } ${
                          isOwn
                            ? 'bg-gradient-to-br from-[#122B46] via-[#1B5E5E] to-[#26847D] text-white rounded-br-sm border border-[#C9A25B]/35'
                            : 'bg-[var(--ml-surface)] text-[var(--ml-text-primary)] rounded-bl-sm border border-[var(--ml-border)]'
                        }`}
                      >
                        {activeConversation.isGroup && !isOwn && (
                          <p className="text-[11px] font-bold text-[var(--ml-accent-teal)] mb-1">
                            {msg.senderName}
                          </p>
                        )}

                        {msg.forwardedFrom && (
                          <p className={`text-[10px] italic mb-1 flex items-center gap-1 ${isOwn ? 'text-white/70' : 'text-[var(--ml-text-muted)]'}`}>
                            <Forward className="w-3 h-3" /> Forwarded from {msg.forwardedFrom.senderName}
                          </p>
                        )}

                        {/* Quoted Reply Block */}
                        {msg.replyTo && !msg.isDeleted && (
                          <button
                            type="button"
                            onClick={() => scrollToMessage(msg.replyTo!.messageId)}
                            className={`w-full text-left mb-2 px-2.5 py-1.5 rounded-xl border-l-2 transition cursor-pointer ${
                              isOwn
                                ? 'bg-black/20 border-[#E6C987] text-white/90 hover:bg-black/30'
                                : 'bg-[var(--ml-surface-soft)] border-[var(--ml-accent-teal)] text-[var(--ml-text-primary)] hover:opacity-90'
                            }`}
                          >
                            <p className="text-[10px] font-bold truncate">{msg.replyTo.senderName}</p>
                            <div className="text-[11px] opacity-80 truncate">
                              <FireRichText text={msg.replyTo.text} emojiSize="xs" />
                            </div>
                          </button>
                        )}

                        {/* Media / Audio / Files */}
                        {!msg.isDeleted && attachments.length > 0 && (
                          <div className={`space-y-2 ${msg.text ? 'mb-2' : ''}`}>
                            {attachments.map((att, idx) => {
                              if (att.mediaType === 'audio') {
                                return (
                                  <AudioBubblePlayer
                                    key={idx}
                                    src={att.url}
                                    durationHint={att.audioDuration || msg.audioDuration}
                                    waveform={att.audioWaveform || msg.audioWaveform}
                                    isOwn={isOwn}
                                  />
                                );
                              }
                              if (att.mediaType === 'image' && att.url) {
                                return (
                                  <a
                                    key={idx}
                                    href={att.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block rounded-xl overflow-hidden max-h-72 border border-black/15"
                                  >
                                    <img
                                      src={att.url}
                                      alt={att.fileName || 'Attachment'}
                                      className="max-w-full max-h-72 object-cover"
                                    />
                                  </a>
                                );
                              }
                              if (att.mediaType === 'video' && att.url) {
                                return (
                                  <video
                                    key={idx}
                                    src={att.url}
                                    controls
                                    playsInline
                                    className="rounded-xl max-w-full max-h-64 bg-black"
                                  />
                                );
                              }
                              return (
                                <a
                                  key={idx}
                                  href={att.url}
                                  download={att.fileName}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                                    isOwn
                                      ? 'bg-white/10 border-white/20 text-white hover:bg-white/15'
                                      : 'bg-[var(--ml-surface-soft)] border-[var(--ml-border)] text-[var(--ml-text-primary)] hover:border-[var(--ml-accent-teal)]'
                                  }`}
                                >
                                  <FileText className="w-5 h-5 shrink-0" />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-semibold truncate">{att.fileName || 'Document'}</p>
                                    {att.fileSize && (
                                      <p className="text-[10px] opacity-75">{formatFileSize(att.fileSize)}</p>
                                    )}
                                  </div>
                                  <Download className="w-4 h-4 shrink-0" />
                                </a>
                              );
                            })}
                          </div>
                        )}

                        {/* Message Body */}
                        {msg.isDeleted ? (
                          <p className="text-xs italic opacity-70">This message was deleted</p>
                        ) : msg.text ? (
                          <div className="text-sm leading-relaxed">
                            <FireRichText text={msg.text} emojiSize="sm" />
                          </div>
                        ) : null}

                        {/* Timestamp & Receipts */}
                        <div
                          className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] tabular-nums ${
                            isOwn ? 'text-white/75' : 'text-[var(--ml-text-muted)]'
                          }`}
                        >
                          {msg.isPinned && <Pin className="w-2.5 h-2.5 text-[#E6C987]" />}
                          {msg.isEdited && <span>Edited</span>}
                          <span>{formatShortTime(msg.createdAt)}</span>
                          {isOwn && !msg.isDeleted && (
                            msg.isRead ? (
                              <CheckCheck className="w-3.5 h-3.5 text-[#7AD3CE]" aria-label="Read" />
                            ) : msg.deliveredTo && msg.deliveredTo.length > 0 ? (
                              <CheckCheck className="w-3.5 h-3.5 opacity-75" aria-label="Delivered" />
                            ) : (
                              <Check className="w-3.5 h-3.5 opacity-70" aria-label="Sent" />
                            )
                          )}
                        </div>
                      </div>

                      {/* Quick Actions Trigger */}
                      {!msg.isDeleted && (
                        <div className="relative flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition shrink-0">
                          <button
                            type="button"
                            onClick={() => setReplyingTo(msg)}
                            title="Reply"
                            aria-label="Reply to message"
                            className="w-7 h-7 rounded-lg hover:bg-[var(--ml-surface)] flex items-center justify-center text-[var(--ml-text-muted)] hover:text-[var(--ml-accent-teal)] cursor-pointer"
                          >
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpenMenuMsgId(openMenuMsgId === msg.id ? null : msg.id)}
                            title="More actions"
                            aria-label="Message actions"
                            className="w-7 h-7 rounded-lg hover:bg-[var(--ml-surface)] flex items-center justify-center text-[var(--ml-text-muted)] hover:text-[var(--ml-text-primary)] cursor-pointer"
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>

                          {openMenuMsgId === msg.id && (
                            <div
                              className={`absolute bottom-8 z-40 w-48 rounded-2xl bg-[var(--ml-surface)] border border-[var(--ml-border)] shadow-xl p-1.5 space-y-1 ${
                                isOwn ? 'right-0' : 'left-0'
                              }`}
                            >
                              <div className="flex items-center justify-between px-1 py-1 border-b border-[var(--ml-border)]">
                                {QUICK_EMOJIS.map((em) => {
                                  const token = `[[fire:${em.id}]]`;
                                  return (
                                    <button
                                      key={em.id}
                                      type="button"
                                      title={em.label}
                                      onClick={() => void handleReact(msg.id, token)}
                                      className="w-7 h-7 rounded-lg hover:bg-[var(--ml-surface-soft)] flex items-center justify-center cursor-pointer"
                                    >
                                      <img src={em.assetUrl} alt={em.label} className="w-5 h-5 object-contain" />
                                    </button>
                                  );
                                })}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingTo(msg);
                                  setOpenMenuMsgId(null);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ml-surface-soft)] text-xs text-left cursor-pointer"
                              >
                                <Reply className="w-3.5 h-3.5" /> Reply
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setForwardMsg(msg);
                                  setOpenMenuMsgId(null);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ml-surface-soft)] text-xs text-left cursor-pointer"
                              >
                                <Forward className="w-3.5 h-3.5" /> Forward
                              </button>
                              {msg.text && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(msg.text).catch(() => {});
                                    setCopiedId(msg.id);
                                    setOpenMenuMsgId(null);
                                    window.setTimeout(() => setCopiedId(null), 1500);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ml-surface-soft)] text-xs text-left cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" /> {copiedId === msg.id ? 'Copied!' : 'Copy text'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handlePin(msg.id)}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ml-surface-soft)] text-xs text-left cursor-pointer"
                              >
                                <Pin className="w-3.5 h-3.5" /> {msg.isPinned ? 'Unpin' : 'Pin message'}
                              </button>
                              {isOwn && msg.text && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsg(msg);
                                    setInputText(msg.text);
                                    setOpenMenuMsgId(null);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--ml-surface-soft)] text-xs text-left cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" /> Edit
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteConfirmMsg(msg);
                                  setOpenMenuMsgId(null);
                                }}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-red-500/10 text-red-400 text-xs text-left cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Reaction Chips */}
                    {reactionEntries.length > 0 && !msg.isDeleted && (
                      <div className={`flex flex-wrap gap-1 mt-1 ${isOwn ? 'pr-1' : 'pl-9'}`}>
                        {reactionEntries.map(([emoji, userIds]) => {
                          const iReacted = userIds.includes(currentUser.id);
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => void handleReact(msg.id, emoji)}
                              className={`px-2 py-0.5 rounded-full text-[11px] inline-flex items-center gap-1 border transition cursor-pointer ${
                                iReacted
                                  ? 'bg-[var(--ml-accent-teal)]/20 border-[var(--ml-accent-teal)]/45 text-[var(--ml-text-primary)]'
                                  : 'bg-[var(--ml-surface)] border-[var(--ml-border)] text-[var(--ml-text-secondary)]'
                              }`}
                            >
                              <span className="inline-flex items-center">
                                <FireRichText text={emoji} emojiSize="xs" />
                              </span>
                              <span className="tabular-nums font-semibold">{userIds.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              <div ref={messagesEndRef} />
            </div>

            {/* Delete Mode Confirmation Bar */}
            {deleteConfirmMsg && (
              <div className="px-4 py-2.5 bg-[var(--ml-surface)] border-t border-[var(--ml-border)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--ml-text-primary)]">Delete message?</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDeleteMsg(deleteConfirmMsg, 'me')}
                    className="px-3 py-1.5 rounded-xl bg-[var(--ml-surface-soft)] text-xs font-semibold cursor-pointer"
                  >
                    Delete for me
                  </button>
                  {deleteConfirmMsg.senderId === currentUser.id && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteMsg(deleteConfirmMsg, 'everyone')}
                      className="px-3 py-1.5 rounded-xl bg-red-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Delete for everyone
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmMsg(null)}
                    className="px-2.5 py-1.5 text-xs text-[var(--ml-text-muted)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* COMPOSER FOOTER */}
            <footer
              data-testid="wave-composer-footer"
              className="p-2 sm:p-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] border-t border-[var(--ml-border)] bg-[var(--ml-surface)] space-y-2 shrink-0 w-full max-w-full"
            >
              {sendError && (
                <div className="px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400 flex items-center justify-between">
                  <span>{sendError}</span>
                  <button type="button" onClick={() => setSendError('')} className="ml-2 font-bold cursor-pointer">
                    ×
                  </button>
                </div>
              )}

              {(replyingTo || editingMsg) && (
                <div className="px-3 py-2 rounded-xl bg-[var(--ml-surface-soft)] border-l-2 border-[var(--ml-accent-gold)] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[var(--ml-accent-gold)]">
                      {editingMsg ? 'Editing message' : `Replying to ${replyingTo?.senderName}`}
                    </p>
                    <p className="text-xs text-[var(--ml-text-secondary)] truncate">
                      {(editingMsg || replyingTo)?.text || 'Media attachment'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyingTo(null);
                      if (editingMsg) {
                        setEditingMsg(null);
                        setInputText('');
                      }
                    }}
                    aria-label="Cancel reply or edit"
                    className="w-7 h-7 rounded-lg hover:bg-[var(--ml-surface)] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {pendingAttachments.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {pendingAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="relative flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] min-w-[165px] max-w-[210px] shrink-0"
                    >
                      {att.previewUrl && att.mediaType === 'image' ? (
                        <img src={att.previewUrl} alt={att.fileName} className="w-9 h-9 rounded-lg object-cover shrink-0" />
                      ) : (
                        <FileText className="w-6 h-6 text-[var(--ml-accent-teal)] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold truncate">{att.fileName}</p>
                        <p className="text-[10px] tabular-nums text-[var(--ml-text-muted)]">
                          {att.status === 'uploading'
                            ? `Uploading ${att.progress}%`
                            : att.status === 'error'
                            ? 'Failed'
                            : formatFileSize(att.fileSize)}
                        </p>
                      </div>
                      {att.status === 'error' && (
                        <button
                          type="button"
                          onClick={() => void startUploadForPending(att)}
                          title="Retry upload"
                          className="w-6 h-6 rounded-md bg-[var(--ml-accent-teal)]/20 text-[var(--ml-accent-teal)] flex items-center justify-center cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (att.previewUrl) URL.revokeObjectURL(att.previewUrl);
                          setPendingAttachments((prev) => prev.filter((p) => p.id !== att.id));
                        }}
                        aria-label="Remove attachment"
                        className="w-6 h-6 rounded-md hover:bg-red-500/15 text-red-400 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {!showPendingAcceptBanner && <FireDraftPreview value={inputText} />}

              {isRecordingVoice ? (
                <VoiceRecorderBar
                  conversationId={activeConversation?.id}
                  onCancel={() => setIsRecordingVoice(false)}
                  onSendVoice={handleSendVoiceNote}
                />
              ) : (
                <form onSubmit={(e) => void handleSend(e)} className="flex items-end gap-1.5 sm:gap-2 w-full min-w-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.zip"
                    className="hidden"
                    onChange={(e) => {
                      handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={showPendingAcceptBanner}
                    title="Attach photos, videos, audio, or documents"
                    aria-label="Attach files"
                    className="w-10 h-10 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] hover:border-[var(--ml-accent-teal)] text-[var(--ml-text-primary)] flex items-center justify-center shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <div className="flex-1 min-w-0 flex items-end gap-1 rounded-2xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] focus-within:border-[var(--ml-accent-teal)] px-2.5 sm:px-3 py-1">
                    <textarea
                      rows={1}
                      value={inputText}
                      disabled={showPendingAcceptBanner}
                      onFocus={() => {
                        window.setTimeout(() => {
                          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                        }, 180);
                      }}
                      onChange={(e) => {
                        setInputText(e.target.value);
                        emitTyping(e.target.value.trim().length > 0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      placeholder={
                        showPendingAcceptBanner
                          ? 'Accept request above to reply...'
                          : editingMsg
                          ? 'Edit your message...'
                          : 'Message...'
                      }
                      className="w-full min-w-0 bg-transparent text-sm text-[var(--ml-text-primary)] placeholder:text-[var(--ml-text-muted)] resize-none max-h-28 py-1.5 focus:outline-none"
                    />
                    <FirePickerTrigger
                      size="sm"
                      active={firePickerOpen}
                      onClick={() => setFirePickerOpen(true)}
                      title="Insert Fire Emoji"
                    />
                  </div>

                  {!inputText.trim() && pendingAttachments.length === 0 && !editingMsg ? (
                    <button
                      type="button"
                      disabled={showPendingAcceptBanner}
                      onClick={() => setIsRecordingVoice(true)}
                      title="Record Voice Note"
                      aria-label="Record voice message"
                      className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[var(--ml-accent-teal)] text-white flex items-center justify-center hover:opacity-95 disabled:opacity-50 transition shrink-0 cursor-pointer shadow-sm"
                    >
                      <Mic className="w-4 h-4 sm:w-5 sm:h-5" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={isSending || showPendingAcceptBanner}
                      aria-label="Send message"
                      className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[var(--ml-accent-teal)] text-white flex items-center justify-center hover:opacity-95 disabled:opacity-50 transition shrink-0 cursor-pointer shadow-sm"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  )}
                </form>
              )}
            </footer>
          </>
        )}
      </main>

      {/* Mobile Profile Preview Modal (when viewing a person on small screens or over an active thread) */}
      {viewingPerson && (mobileShowThread || (typeof window !== 'undefined' && window.innerWidth < 768)) && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 md:hidden"
          onClick={() => setViewingPerson(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[var(--ml-surface)] border border-[var(--ml-border)] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-24 bg-[var(--ml-surface-soft)] relative">
              {viewingPerson.coverImage ? (
                <img src={viewingPerson.coverImage} alt={viewingPerson.displayName} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0F2942] via-[#1B5164] to-[#1D6A68]" />
              )}
              <button
                type="button"
                onClick={() => setViewingPerson(null)}
                aria-label="Close profile preview"
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 -mt-9 relative space-y-3">
              <div className="flex items-end justify-between gap-2">
                {viewingPerson.avatar ? (
                  <img
                    src={viewingPerson.avatar}
                    alt={viewingPerson.displayName}
                    className="w-18 h-18 rounded-2xl object-cover border-2 border-[var(--ml-accent-gold)] shadow-lg bg-[var(--ml-surface)]"
                  />
                ) : (
                  <div className="w-18 h-18 rounded-2xl border-2 border-[var(--ml-accent-gold)] shadow-lg bg-[var(--ml-surface)] flex items-center justify-center text-2xl font-bold text-[var(--ml-accent-teal)]">
                    {viewingPerson.displayName?.[0] || 'U'}
                  </div>
                )}
                {renderUserFriendAction(viewingPerson, false)}
              </div>

              <div>
                <h3 className="text-base font-bold text-[var(--ml-text-primary)]">{viewingPerson.displayName}</h3>
                <p className="text-xs text-[var(--ml-text-secondary)]">@{viewingPerson.username}</p>
              </div>
              {viewingPerson.bio && <p className="text-xs text-[var(--ml-text-primary)]">{viewingPerson.bio}</p>}

              <div className="pt-2 border-t border-[var(--ml-border)] flex items-center justify-between text-xs">
                <div className="flex items-center gap-4">
                  <span>
                    <strong>{viewingPerson.friendsCount}</strong>{' '}
                    <span className="text-[var(--ml-text-secondary)]">Friends</span>
                  </span>
                  <span>
                    <strong>{viewingPerson.followersCount}</strong>{' '}
                    <span className="text-[var(--ml-text-secondary)]">Supporters</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleToggleSupport(viewingPerson.id)}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--ml-surface-soft)] border border-[var(--ml-border)] text-[11px] font-semibold"
                >
                  {viewingPerson.isFollowing ? 'Supporting' : 'Support'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RIGHT DRAWER: GROUP INFO & SAFETY */}
      {activeConversation && showInfoDrawer && (
        <GroupInfoDrawer
          isOpen={showInfoDrawer}
          conversation={activeConversation}
          currentUser={currentUser}
          onClose={() => setShowInfoDrawer(false)}
          onConversationUpdated={(updated) => {
            setActiveConversation(updated);
            setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
          onLeftGroup={(convId) => {
            setConversations((prev) => prev.filter((c) => c.id !== convId));
            setActiveConversation(null);
            setMobileShowThread(false);
          }}
          onBlockedPeer={() => {
            void loadConversations();
            void loadFriendsHubData();
            setActiveConversation(null);
            setMobileShowThread(false);
          }}
        />
      )}

      {/* MODALS */}
      <CreateGroupModal
        isOpen={showCreateGroup}
        currentUser={currentUser}
        onClose={() => setShowCreateGroup(false)}
        onCreated={(conv) => {
          setConversations((prev) => [conv, ...prev]);
          setMainTab('groups');
          void openThread(conv);
        }}
      />

      <ForwardModal
        isOpen={Boolean(forwardMsg)}
        message={forwardMsg}
        conversations={conversations}
        currentUserId={currentUser.id}
        onClose={() => setForwardMsg(null)}
        onForwardToConversation={handleForwardToConversation}
      />

      <FireEmojiPicker
        isOpen={firePickerOpen}
        onClose={() => setFirePickerOpen(false)}
        onSelect={(emoji) => {
          setInputText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${emoji.token} `);
        }}
      />
    </div>
  );
};
