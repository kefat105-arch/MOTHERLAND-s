import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Copy,
  Flag,
  Gamepad2,
  Loader2,
  MessageSquare,
  MicOff,
  Shield,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../../../api';
import type { FriendRequest, UserProfile } from '../../../types';

export interface PlayerPopupSeed {
  userId: string;
  displayName?: string;
  username?: string;
  avatar?: string;
  bio?: string;
  activityStatus?: string;
  currentRoomTitle?: string;
  currentGameRoomId?: string;
  currentVoiceRoomId?: string;
}

interface PlayerProfileModalProps {
  target: PlayerPopupSeed | null;
  currentUser: UserProfile | null;
  roomModeration?: {
    isHost: boolean;
    isMuted?: boolean;
    isLocalAudioMuted?: boolean;
    onToggleRoomMute?: () => void;
    onKickFromRoom?: () => void;
    onToggleLocalAudioMute?: () => void;
  };
  onClose: () => void;
  onRequireAuth: () => void;
  onOpenChatWithUser?: (userId: string) => void;
  onViewFullProfile?: (user: {
    userId: string;
    displayName: string;
    username?: string;
    avatar?: string;
  }) => void;
  onJoinGameRoomId?: (roomId: string) => void;
  onJoinVoiceRoomId?: (roomId: string) => void;
  onRelationshipChanged?: () => void;
}

type RelState = 'self' | 'friends' | 'pending_sent' | 'pending_received' | 'none';

export const PlayerProfileModal: React.FC<PlayerProfileModalProps> = ({
  target,
  currentUser,
  roomModeration,
  onClose,
  onRequireAuth,
  onOpenChatWithUser,
  onViewFullProfile,
  onJoinGameRoomId,
  onJoinVoiceRoomId,
  onRelationshipChanged,
}) => {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [relState, setRelState] = useState<RelState>('none');
  const [pendingRequest, setPendingRequest] = useState<FriendRequest | null>(null);
  const [isBlocked, setIsBlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('Harassment or abusive language');
  const [reportDetails, setReportDetails] = useState('');

  const loadDetails = useCallback(async () => {
    if (!target?.userId) return;
    setLoading(true);
    setStatusMsg('');
    try {
      const userRes = await api.getUserById(target.userId).catch(() => null);
      if (userRes?.user) {
        setProfile(userRes.user);
      }

      if (!currentUser) {
        setRelState('none');
        return;
      }
      if (currentUser.id === target.userId) {
        setRelState('self');
        return;
      }

      const fData = await api.getFriendsData().catch(() => null);
      if (fData) {
        const alreadyFriend = fData.friends.some((f) => f.id === target.userId);
        const incoming = fData.pendingRequests.find(
          (r) => r.sender.id === target.userId || r.receiverId === target.userId
        );
        const outgoing = fData.sentRequests.find(
          (r) => r.receiverId === target.userId || r.sender.id === target.userId
        );
        const blocked = fData.blockedUsers.some((b) => b.id === target.userId);
        setIsBlocked(blocked);

        if (alreadyFriend) {
          setRelState('friends');
          setPendingRequest(null);
        } else if (incoming) {
          setRelState('pending_received');
          setPendingRequest(incoming);
        } else if (outgoing) {
          setRelState('pending_sent');
          setPendingRequest(outgoing);
        } else {
          setRelState('none');
          setPendingRequest(null);
        }
      } else if (userRes?.isFriend) {
        setRelState('friends');
      }
    } finally {
      setLoading(false);
    }
  }, [target?.userId, currentUser]);

  useEffect(() => {
    setProfile(null);
    setShowReportForm(false);
    setStatusMsg('');
    if (target?.userId) {
      void loadDetails();
    }
  }, [target?.userId, loadDetails]);

  if (!target) return null;

  const displayName = profile?.displayName || target.displayName || 'Player';
  const username = profile?.username || target.username || 'player';
  const avatar = profile?.avatar || target.avatar || '';
  const bio = profile?.bio || target.bio || '';
  const isOnline = profile?.isOnline || (target.activityStatus && target.activityStatus !== 'Offline');
  const isSelf = currentUser?.id === target.userId;

  const handleSendFriendRequest = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setBusyAction(true);
    setStatusMsg('');
    try {
      const res = await api.sendFriendRequest(target.userId);
      setStatusMsg(res.status === 'accepted' ? 'Now Friends!' : 'Friend request sent!');
      await loadDetails();
      onRelationshipChanged?.();
    } catch (err: any) {
      setStatusMsg(err?.message || 'Could not send request');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRespondRequest = async (action: 'accept' | 'reject' | 'cancel') => {
    if (!pendingRequest) return;
    setBusyAction(true);
    setStatusMsg('');
    try {
      await api.respondFriendRequest(pendingRequest.id, action);
      setStatusMsg(
        action === 'accept'
          ? 'Friend request accepted!'
          : action === 'reject'
          ? 'Request declined.'
          : 'Friend request cancelled.'
      );
      await loadDetails();
      onRelationshipChanged?.();
    } catch (err: any) {
      setStatusMsg(err?.message || 'Could not update request');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemoveFriend = async () => {
    setBusyAction(true);
    setStatusMsg('');
    try {
      await api.removeFriend(target.userId);
      setStatusMsg('Removed from friends.');
      await loadDetails();
      onRelationshipChanged?.();
    } catch (err: any) {
      setStatusMsg(err?.message || 'Could not remove friend');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setBusyAction(true);
    setStatusMsg('');
    try {
      const res = await api.toggleBlock(target.userId);
      setIsBlocked(Boolean(res.isBlocked));
      setStatusMsg(res.isBlocked ? 'Player blocked.' : 'Player unblocked.');
      await loadDetails();
      onRelationshipChanged?.();
    } catch (err: any) {
      setStatusMsg(err?.message || 'Could not update block status');
    } finally {
      setBusyAction(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setBusyAction(true);
    setStatusMsg('');
    try {
      await api.reportUser(target.userId, {
        reason: reportReason,
        details: reportDetails.trim() || undefined,
      });
      setShowReportForm(false);
      setReportDetails('');
      setStatusMsg('Safety report submitted to MOTHERLAND moderation.');
    } catch (err: any) {
      setStatusMsg(err?.message || 'Could not submit report');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div
      data-testid="player-profile-popup"
      className="fixed inset-0 z-[70] bg-slate-900/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full max-w-md bg-white text-slate-900 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              {avatar ? (
                <img
                  src={avatar}
                  alt={displayName}
                  className="w-16 h-16 rounded-2xl object-cover border-2 border-teal-400"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center font-black text-xl text-slate-500">
                  {displayName[0]}
                </div>
              )}
              <span
                className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white ${
                  isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
            </div>

            <div className="min-w-0">
              <h3 className="text-base font-black text-slate-900 truncate">{displayName}</h3>
              <p className="text-xs font-semibold text-slate-500 truncate">@{username}</p>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(target.userId);
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 1500);
                }}
                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[10px] font-bold text-slate-600"
              >
                <span>ID: {target.userId.slice(0, 14)}{target.userId.length > 14 ? '…' : ''}</span>
                {copiedId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center shrink-0"
            aria-label="Close player profile"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status & Bio */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span
            className={`px-2.5 py-1 rounded-full border ${
              isOnline
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {target.activityStatus || (isOnline ? 'Online' : 'Offline')}
          </span>
          {target.currentRoomTitle && (
            <span className="px-2.5 py-1 rounded-full bg-teal-50 text-teal-700 border border-teal-200 flex items-center gap-1">
              <Gamepad2 className="w-3 h-3" />
              {target.currentRoomTitle}
            </span>
          )}
          {relState === 'friends' && (
            <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200 flex items-center gap-1">
              <UserCheck className="w-3 h-3" />
              Mutual Friends
            </span>
          )}
        </div>

        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
          {loading ? (
            <div className="flex items-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading player details...</span>
            </div>
          ) : (
            bio || 'Playing on MOTHERLAND Game Center.'
          )}
        </div>

        {statusMsg && (
          <div className="px-3 py-2 rounded-xl bg-teal-50 border border-teal-200 text-xs font-bold text-teal-800">
            {statusMsg}
          </div>
        )}

        {/* Primary Actions: Friend Request / Chat / View Profile */}
        {!isSelf && (
          <div className="space-y-2">
            {/* Friendship Action Row */}
            {relState === 'none' && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleSendFriendRequest()}
                className="w-full min-h-[44px] rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-black flex items-center justify-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>Add Friend</span>
              </button>
            )}

            {relState === 'pending_sent' && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleRespondRequest('cancel')}
                className="w-full min-h-[44px] rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-xs font-black flex items-center justify-center gap-2"
              >
                <UserX className="w-4 h-4" />
                <span>Request Sent · Cancel Request</span>
              </button>
            )}

            {relState === 'pending_received' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleRespondRequest('accept')}
                  className="min-h-[44px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Accept Request</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleRespondRequest('reject')}
                  className="min-h-[44px] rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <X className="w-4 h-4" />
                  <span>Reject</span>
                </button>
              </div>
            )}

            {relState === 'friends' && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleRemoveFriend()}
                className="w-full min-h-[40px] rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <UserMinus className="w-4 h-4" />
                <span>Remove Friend</span>
              </button>
            )}

            {/* Message + Full MOTHERLAND Profile */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    onRequireAuth();
                    return;
                  }
                  onClose();
                  onOpenChatWithUser?.(target.userId);
                }}
                className="min-h-[44px] rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black flex items-center justify-center gap-1.5"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Send Message</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewFullProfile?.({
                    userId: target.userId,
                    displayName,
                    username,
                    avatar,
                  });
                }}
                className="min-h-[44px] rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center justify-center gap-1.5"
              >
                <Shield className="w-4 h-4" />
                <span>View Profile</span>
              </button>
            </div>
          </div>
        )}

        {/* Join Current Room Action if Active */}
        {target.currentGameRoomId && onJoinGameRoomId && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onJoinGameRoomId(target.currentGameRoomId!);
            }}
            className="w-full min-h-[42px] rounded-2xl bg-emerald-600 text-white text-xs font-black"
          >
            Join Their Game Room
          </button>
        )}
        {target.currentVoiceRoomId && onJoinVoiceRoomId && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onJoinVoiceRoomId(target.currentVoiceRoomId!);
            }}
            className="w-full min-h-[42px] rounded-2xl bg-violet-600 text-white text-xs font-black"
          >
            Join Their Voice Room
          </button>
        )}

        {/* Room Moderation & Safety Controls */}
        {!isSelf && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
              Safety & Room Controls
            </p>
            <div className="flex flex-wrap gap-2">
              {roomModeration?.onToggleLocalAudioMute && (
                <button
                  type="button"
                  onClick={roomModeration.onToggleLocalAudioMute}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 flex items-center gap-1"
                >
                  {roomModeration.isLocalAudioMuted ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5" />
                  )}
                  <span>{roomModeration.isLocalAudioMuted ? 'Unmute Audio' : 'Mute Locally'}</span>
                </button>
              )}

              {roomModeration?.isHost && roomModeration.onToggleRoomMute && (
                <button
                  type="button"
                  onClick={() => {
                    roomModeration.onToggleRoomMute?.();
                    onClose();
                  }}
                  className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-black text-amber-800 flex items-center gap-1"
                >
                  <MicOff className="w-3.5 h-3.5" />
                  <span>{roomModeration.isMuted ? 'Host Unmute' : 'Host Mute'}</span>
                </button>
              )}

              {roomModeration?.isHost && roomModeration.onKickFromRoom && (
                <button
                  type="button"
                  onClick={() => {
                    roomModeration.onKickFromRoom?.();
                    onClose();
                  }}
                  className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-[11px] font-black text-rose-700 flex items-center gap-1"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>Kick from Room</span>
                </button>
              )}

              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleToggleBlock()}
                className={`px-3 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                  isBlocked
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-700'
                }`}
              >
                <Ban className="w-3.5 h-3.5" />
                <span>{isBlocked ? 'Unblock Player' : 'Block Player'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowReportForm((v) => !v)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-amber-50 hover:text-amber-700 text-[11px] font-bold text-slate-700 flex items-center gap-1"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>Report</span>
              </button>
            </div>

            {showReportForm && (
              <form
                onSubmit={handleReportSubmit}
                className="p-3 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-2.5"
              >
                <p className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  Report {displayName}
                </p>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full min-h-[38px] rounded-xl bg-white border border-rose-200 px-2.5 text-xs font-bold text-slate-800"
                >
                  <option value="Harassment or abusive language">Harassment or abusive language</option>
                  <option value="Spam or unwanted invites">Spam or unwanted invites</option>
                  <option value="Cheating or room disruption">Cheating or room disruption</option>
                  <option value="Inappropriate profile or chat">Inappropriate profile or chat</option>
                </select>
                <input
                  type="text"
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Optional details..."
                  className="w-full min-h-[38px] rounded-xl bg-white border border-rose-200 px-3 text-xs text-slate-800"
                />
                <button
                  type="submit"
                  disabled={busyAction}
                  className="w-full min-h-[38px] rounded-xl bg-rose-600 text-white text-xs font-black"
                >
                  Submit Safety Report
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
