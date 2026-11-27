import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Compass,
  Gamepad2,
  Loader2,
  MapPin,
  MapPinOff,
  MessageSquare,
  Mic,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../../api';
import type { UserProfile } from '../../../types';
import type { ExplorePlayerCard, ExploreProfileSettings } from '../../../types/gameCenter';
import type { PlayerPopupSeed } from './PlayerProfileModal';

interface ExplorePlayersTabProps {
  currentUser: UserProfile | null;
  onRequireAuth: () => void;
  onOpenChatWithUser: (userId: string) => void;
  onJoinVoiceRoomId: (roomId: string) => void;
  onJoinGameRoomId: (roomId: string) => void;
  onSelectPlayer?: (seed: PlayerPopupSeed) => void;
}

const STATUS_BADGE_MAP: Record<string, string> = {
  'Playing a Game': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'In Game Room': 'bg-sky-50 text-sky-700 border-sky-200',
  'In Voice Room': 'bg-violet-50 text-violet-700 border-violet-200',
  'Available to Play': 'bg-teal-50 text-teal-700 border-teal-200',
  Online: 'bg-green-50 text-green-700 border-green-200',
  Offline: 'bg-slate-100 text-slate-500 border-slate-200',
};

function genderLabel(g?: string): string {
  if (g === 'male') return '♂';
  if (g === 'female') return '♀';
  if (g === 'other') return '⚧';
  return '';
}

export const ExplorePlayersTab: React.FC<ExplorePlayersTabProps> = ({
  currentUser,
  onRequireAuth,
  onOpenChatWithUser,
  onJoinVoiceRoomId,
  onJoinGameRoomId,
  onSelectPlayer,
}) => {
  const [players, setPlayers] = useState<ExplorePlayerCard[]>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'in_room' | 'available'>('all');
  const [genderFilter, setGenderFilter] = useState<'all' | 'male' | 'female' | 'other'>('all');

  const [myPrefs, setMyPrefs] = useState<ExploreProfileSettings>({
    gender: 'prefer_not',
    ageRange: 'hidden',
    showAgeRange: false,
    bio: '',
    gpsEnabled: false,
    coarseArea: '',
    availableToPlay: true,
  });
  const [showPrivacyEditor, setShowPrivacyEditor] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');
  const [selectedPlayer, setSelectedPlayer] = useState<ExplorePlayerCard | null>(null);
  const [pendingFriendSent, setPendingFriendSent] = useState<Record<string, boolean>>({});

  const loadPlayers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getExplorePlayers({
        q: search.trim(),
        status: statusFilter,
        gender: genderFilter,
      });
      setPlayers(res.players || []);
      setOnlineCount(res.onlineCount || 0);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, genderFilter]);

  useEffect(() => {
    void loadPlayers();
  }, [loadPlayers]);

  useEffect(() => {
    if (!currentUser) return;
    api
      .getExploreProfile()
      .then((res) => {
        if (res.profile) setMyPrefs(res.profile);
      })
      .catch(() => {});
  }, [currentUser]);

  const handleToggleGps = () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (myPrefs.gpsEnabled) {
      setSavingPrefs(true);
      setGpsStatusMsg('');
      api
        .updateExploreProfile({ gpsEnabled: false, coarseArea: '' })
        .then((res) => {
          setMyPrefs(res.profile);
          setGpsStatusMsg('Nearby GPS sharing turned OFF.');
          void loadPlayers();
        })
        .finally(() => setSavingPrefs(false));
      return;
    }

    if (!navigator.geolocation) {
      setGpsStatusMsg('Location API unavailable in this browser.');
      return;
    }

    setSavingPrefs(true);
    setGpsStatusMsg('Requesting permission (only coarse grid zone is stored)...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Quantize to ~20km coarse grid zone — NEVER store exact lat/lng coordinates
        const latBucket = (Math.round(pos.coords.latitude * 5) / 5).toFixed(1);
        const lonBucket = (Math.round(pos.coords.longitude * 5) / 5).toFixed(1);
        const zoneLabel = `Zone ${latBucket}°/${lonBucket}°`;
        api
          .updateExploreProfile({ gpsEnabled: true, coarseArea: zoneLabel })
          .then((res) => {
            setMyPrefs(res.profile);
            setGpsStatusMsg(`Coarse proximity enabled (${zoneLabel}). Exact coordinates are never shared.`);
            void loadPlayers();
          })
          .finally(() => setSavingPrefs(false));
      },
      () => {
        setSavingPrefs(false);
        setGpsStatusMsg('Location permission denied — GPS remains OFF.');
      },
      { timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setSavingPrefs(true);
    try {
      const res = await api.updateExploreProfile(myPrefs);
      setMyPrefs(res.profile);
      setShowPrivacyEditor(false);
      void loadPlayers();
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleAddFriend = async (userId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.sendFriendRequest(userId);
      setPendingFriendSent((p) => ({ ...p, [userId]: true }));
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Safe GPS Bar */}
      <div className="rounded-3xl bg-white border border-slate-200/80 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900">Explore Players</h2>
              <p className="text-xs font-medium text-slate-500">
                Real registered users · {onlineCount} active online now
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleGps}
              disabled={savingPrefs}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-extrabold border flex items-center gap-1.5 transition-all ${
                myPrefs.gpsEnabled
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {myPrefs.gpsEnabled ? <MapPin className="w-4 h-4" /> : <MapPinOff className="w-4 h-4" />}
              <span>{myPrefs.gpsEnabled ? 'Nearby ON' : 'GPS Off (Safe)'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!currentUser) onRequireAuth();
                else setShowPrivacyEditor((v) => !v);
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-black flex items-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>My Card</span>
            </button>

            <button
              type="button"
              onClick={() => void loadPlayers()}
              className="min-w-[42px] min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center"
              aria-label="Refresh players"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {gpsStatusMsg && (
          <p className="text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded-xl px-3 py-2">
            {gpsStatusMsg}
          </p>
        )}

        {/* Privacy & Profile Settings Drawer */}
        {showPrivacyEditor && currentUser && (
          <form
            onSubmit={handleSavePrefs}
            className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-500">Gender Display</label>
                <select
                  value={myPrefs.gender}
                  onChange={(e) => setMyPrefs((p) => ({ ...p, gender: e.target.value as any }))}
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-white border border-slate-200 px-2.5 text-xs font-bold text-slate-800"
                >
                  <option value="prefer_not">Hidden</option>
                  <option value="male">Male (♂)</option>
                  <option value="female">Female (♀)</option>
                  <option value="other">Other (⚧)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500">Age Range</label>
                <select
                  value={myPrefs.ageRange}
                  onChange={(e) =>
                    setMyPrefs((p) => ({
                      ...p,
                      ageRange: e.target.value as any,
                      showAgeRange: e.target.value !== 'hidden',
                    }))
                  }
                  className="mt-1 w-full min-h-[40px] rounded-xl bg-white border border-slate-200 px-2.5 text-xs font-bold text-slate-800"
                >
                  <option value="hidden">Hidden (Private)</option>
                  <option value="18-24">18–24</option>
                  <option value="25-34">25–34</option>
                  <option value="35+">35+</option>
                </select>
              </div>
              <div className="flex items-end">
                <label className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer">
                  <span>Available to Play</span>
                  <input
                    type="checkbox"
                    checked={myPrefs.availableToPlay}
                    onChange={(e) => setMyPrefs((p) => ({ ...p, availableToPlay: e.target.checked }))}
                    className="w-4 h-4 accent-teal-600"
                  />
                </label>
              </div>
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-500">Short Game Bio</label>
              <input
                type="text"
                maxLength={120}
                value={myPrefs.bio}
                onChange={(e) => setMyPrefs((p) => ({ ...p, bio: e.target.value }))}
                placeholder="e.g. Looking for Who's The Spy & Carrom buddies!"
                className="mt-1 w-full min-h-[40px] rounded-xl bg-white border border-slate-200 px-3 text-xs text-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPrivacyEditor(false)}
                className="min-h-[40px] px-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPrefs}
                className="min-h-[40px] px-4 rounded-xl bg-teal-600 text-white text-xs font-black"
              >
                {savingPrefs ? 'Saving...' : 'Save Explore Card'}
              </button>
            </div>
          </form>
        )}

        {/* Search & Filters */}
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1 min-h-[42px] rounded-xl bg-slate-100 px-3 flex items-center gap-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search players by name, username, or bio..."
              className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 focus:outline-none"
            />
          </div>
          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value as any)}
            className="min-h-[42px] rounded-xl bg-slate-100 px-3 text-xs font-bold text-slate-700 focus:outline-none"
          >
            <option value="all">All Genders</option>
            <option value="male">Male (♂)</option>
            <option value="female">Female (♀)</option>
            <option value="other">Other (⚧)</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'All Players' },
              { id: 'online', label: 'Online Now' },
              { id: 'in_room', label: 'In Game / Voice Room' },
              { id: 'available', label: 'Available to Play' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all ${
                statusFilter === f.id
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Players List */}
      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
          <span className="text-xs font-bold">Loading real players...</span>
        </div>
      ) : players.length === 0 ? (
        <div className="py-12 px-4 text-center rounded-3xl bg-white border border-slate-200 space-y-2">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-black text-slate-800">No Matching Players Found</h3>
          <p className="text-xs text-slate-500">
            Try clearing your filters or invite friends on MOTHERLAND to join Game Center.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {players.map((player) => {
            const badgeStyle = STATUS_BADGE_MAP[player.activityStatus] || STATUS_BADGE_MAP.Offline;
            const sent = pendingFriendSent[player.userId] || player.relationshipStatus === 'pending_sent';
            return (
              <div
                key={player.userId}
                className="rounded-3xl bg-white border border-slate-200/90 p-4 shadow-sm flex flex-col justify-between gap-3 hover:border-teal-300 transition-all"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectPlayer) {
                          onSelectPlayer({
                            userId: player.userId,
                            displayName: player.displayName,
                            username: player.username,
                            avatar: player.avatar,
                            bio: player.bio,
                            activityStatus: player.activityStatus,
                            currentRoomTitle: player.currentRoomTitle,
                            currentGameRoomId: player.currentGameRoomId,
                            currentVoiceRoomId: player.currentVoiceRoomId,
                          });
                        } else {
                          setSelectedPlayer(player);
                        }
                      }}
                      className="flex items-center gap-3 min-w-0 text-left hover:opacity-85 transition-opacity"
                    >
                      <img
                        src={player.avatar}
                        alt={player.displayName}
                        className="w-12 h-12 rounded-2xl object-cover border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-black text-slate-900 truncate">
                            {player.displayName}
                          </h3>
                          {player.gender && (
                            <span className="text-xs font-black text-indigo-600">
                              {genderLabel(player.gender)}
                            </span>
                          )}
                          {player.ageRange && (
                            <span className="text-[11px] font-bold text-slate-400">
                              {player.ageRange}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-medium text-slate-400 truncate">
                          @{player.username}
                          {player.distanceBucket ? ` · ${player.distanceBucket}` : ''}
                        </p>
                      </div>
                    </button>

                    <span
                      className={`px-2 py-1 rounded-lg border text-[10px] font-extrabold shrink-0 ${badgeStyle}`}
                    >
                      {player.activityStatus}
                    </span>
                  </div>

                  {player.bio && (
                    <p className="text-xs text-slate-600 line-clamp-2">{player.bio}</p>
                  )}

                  {player.currentRoomTitle && (
                    <div className="p-2 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 truncate flex items-center gap-1.5">
                        {player.currentVoiceRoomId ? (
                          <Mic className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                        ) : (
                          <Gamepad2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        )}
                        <span className="truncate">{player.currentRoomTitle}</span>
                      </span>
                      {(player.currentVoiceRoomId || player.currentGameRoomId) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (player.currentVoiceRoomId) onJoinVoiceRoomId(player.currentVoiceRoomId);
                            else if (player.currentGameRoomId) onJoinGameRoomId(player.currentGameRoomId);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-black shrink-0"
                        >
                          Join
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenChatWithUser(player.userId)}
                    className="flex-1 min-h-[40px] rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-black flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                  </button>

                  {!player.isFriend && player.relationshipStatus === 'pending_received' ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectPlayer?.({
                          userId: player.userId,
                          displayName: player.displayName,
                          username: player.username,
                          avatar: player.avatar,
                          bio: player.bio,
                          activityStatus: player.activityStatus,
                          currentRoomTitle: player.currentRoomTitle,
                          currentGameRoomId: player.currentGameRoomId,
                          currentVoiceRoomId: player.currentVoiceRoomId,
                        })
                      }
                      className="flex-1 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-white text-xs font-black flex items-center justify-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Respond</span>
                    </button>
                  ) : !player.isFriend ? (
                    <button
                      type="button"
                      disabled={sent}
                      onClick={() => void handleAddFriend(player.userId)}
                      className={`flex-1 min-h-[40px] rounded-xl text-xs font-black flex items-center justify-center gap-1.5 ${
                        sent
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-teal-600 hover:bg-teal-500 text-white'
                      }`}
                    >
                      {sent ? <Check className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{sent ? 'Requested' : 'Add Friend'}</span>
                    </button>
                  ) : (
                    <span className="px-3 min-h-[40px] rounded-xl bg-emerald-50 text-emerald-700 text-xs font-black flex items-center justify-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Friend
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Player Quick Profile Modal */}
      {selectedPlayer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white text-slate-900 rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={selectedPlayer.avatar}
                  alt={selectedPlayer.displayName}
                  className="w-16 h-16 rounded-2xl object-cover border border-slate-200"
                />
                <div>
                  <h3 className="text-lg font-black text-slate-900">{selectedPlayer.displayName}</h3>
                  <p className="text-xs text-slate-500">@{selectedPlayer.username}</p>
                  <span
                    className={`inline-block mt-1 px-2 py-0.5 rounded-md border text-[10px] font-black ${
                      STATUS_BADGE_MAP[selectedPlayer.activityStatus] || STATUS_BADGE_MAP.Offline
                    }`}
                  >
                    {selectedPlayer.activityStatus}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlayer(null)}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 bg-slate-50 rounded-2xl p-3 border border-slate-200/70">
              {selectedPlayer.bio || 'No Game Center bio set yet.'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const id = selectedPlayer.userId;
                  setSelectedPlayer(null);
                  onOpenChatWithUser(id);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-sky-600 text-white text-xs font-black"
              >
                Send Message
              </button>
              {!selectedPlayer.isFriend && (
                <button
                  type="button"
                  onClick={() => {
                    void handleAddFriend(selectedPlayer.userId);
                    setSelectedPlayer(null);
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-teal-600 text-white text-xs font-black"
                >
                  Add Friend
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
