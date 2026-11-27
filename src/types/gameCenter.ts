export type ReferenceGameId =
  | 'whos_the_spy'
  | 'tricksters_cafe'
  | 'space_werewolf'
  | 'mic_grab'
  | 'hide_and_seek'
  | 'oh_my_card'
  | 'jackaroo'
  | 'guess_my_drawing'
  | 'carrom';

export type AnyGameId =
  | ReferenceGameId
  | 'horror_hospital'
  | 'squid_game'
  | 'cyber_velocity'
  | 'sky_citadel'
  | 'tower_obby'
  | string;

export interface GameCenterCatalogItem {
  id: AnyGameId;
  title: string;
  bnTitle: string;
  subtitle: string;
  category: 'party' | 'deduction' | 'cards' | 'board' | 'music' | 'drawing' | 'action3d';
  minPlayers: number;
  maxPlayers: number;
  accentGradient: string;
  cardBg: string;
  badge?: string;
  modes: Array<{ id: string; label: string; description: string }>;
  rules: string[];
  supportsSoloPractice?: boolean;
  is3DWorld?: boolean;
}

export interface CoinTransaction {
  id: string;
  userId: string;
  amount: number; // positive earn, negative spend
  type: 'daily_checkin' | 'task_reward' | 'match_reward' | 'room_gift' | 'adjustment';
  description: string;
  referenceId?: string;
  createdAt: string;
}

export interface GameTaskItem {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  type: 'daily' | 'weekly' | 'achievement';
  progress: number;
  target: number;
  completed: boolean;
  claimed: boolean;
  canClaim: boolean;
}

export interface RecentlyPlayedEntry {
  gameId: string;
  title: string;
  playedAt: string;
  mode?: string;
  result?: 'win' | 'loss' | 'played';
}

export interface RankingEntry {
  rank: number;
  userId: string;
  displayName: string;
  username: string;
  avatar: string;
  wins: number;
  matchesPlayed: number;
  points: number;
  coinsEarned: number;
  winRate: number;
}

export type PlayerActivityStatus =
  | 'Online'
  | 'In Game Room'
  | 'In Voice Room'
  | 'Playing a Game'
  | 'Available to Play'
  | 'Offline';

export interface ExplorePlayerCard {
  userId: string;
  displayName: string;
  username: string;
  avatar: string;
  bio: string;
  gender?: 'male' | 'female' | 'other' | 'prefer_not';
  ageRange?: '18-24' | '25-34' | '35+' | 'hidden';
  showAgeRange?: boolean;
  activityStatus: PlayerActivityStatus;
  currentRoomTitle?: string;
  currentGameId?: string;
  currentVoiceRoomId?: string;
  currentGameRoomId?: string;
  isFriend: boolean;
  relationshipStatus: string;
  gpsEnabled: boolean;
  coarseArea?: string;
  distanceBucket?: string;
  lastActiveAt: string;
}

export interface ExploreProfileSettings {
  gender: 'male' | 'female' | 'other' | 'prefer_not';
  ageRange: '18-24' | '25-34' | '35+' | 'hidden';
  showAgeRange: boolean;
  bio: string;
  gpsEnabled: boolean;
  coarseArea: string;
  availableToPlay: boolean;
}

export interface GameRoomPlayer {
  userId: string;
  displayName: string;
  username: string;
  avatar: string;
  seatIndex: number;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  score: number;
  team?: 'A' | 'B';
}

export interface GameRoomChatMessage {
  id: string;
  userId: string;
  displayName: string;
  avatar: string;
  text: string;
  isSystem?: boolean;
  createdAt: string;
}

export interface GameRoomSummary {
  roomId: string;
  roomCode: string;
  gameId: string;
  title: string;
  mode: string;
  hostId: string;
  hostName: string;
  isPrivate: boolean;
  hasPassword: boolean;
  maxPlayers: number;
  playerCount: number;
  status: 'waiting' | 'playing' | 'finished';
  createdAt: string;
  isFriendHost?: boolean;
  playersPreview: Array<{ userId: string; displayName: string; avatar: string }>;
}

export interface GameRoomFullState {
  roomId: string;
  roomCode: string;
  gameId: string;
  title: string;
  mode: string;
  hostId: string;
  isPrivate: boolean;
  hasPassword: boolean;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  players: GameRoomPlayer[];
  chat: GameRoomChatMessage[];
  phase: string;
  phaseEndsAt: number | null;
  serverTime: number;
  round: number;
  winnerIds: string[];
  winnerLabel?: string;
  mutedUserIds?: string[];
  publicGameState: Record<string, any>;
  privateGameState: Record<string, any> | null;
}

export interface VoiceRoomSeat {
  seatIndex: number;
  userId: string | null;
  displayName?: string;
  username?: string;
  avatar?: string;
  isHost?: boolean;
  isMuted: boolean;
  isSpeaking: boolean;
  isLocked: boolean;
}

export interface VoiceRoomParticipant {
  userId: string;
  displayName: string;
  username: string;
  avatar: string;
  isHost: boolean;
  seatIndex: number | null;
  isMuted: boolean;
  isSpeaking: boolean;
  requestedSeat: boolean;
}

export interface VoiceRoomMessage {
  id: string;
  userId: string;
  displayName: string;
  avatar: string;
  kind: 'text' | 'emoji' | 'sound' | 'system';
  text: string;
  soundId?: string;
  createdAt: string;
}

export interface VoiceRoomSummary {
  roomId: string;
  roomCode: string;
  title: string;
  topic: string;
  coverTheme: 'midnight' | 'emerald' | 'crimson' | 'aurora' | 'royal';
  ownerId: string;
  ownerName: string;
  ownerAvatar: string;
  isPrivate: boolean;
  hasPassword: boolean;
  locked: boolean;
  participantCount: number;
  speakerCount: number;
  maxSpeakers: number;
  createdAt: string;
}

export interface VoiceRoomFullState extends VoiceRoomSummary {
  seats: VoiceRoomSeat[];
  participants: VoiceRoomParticipant[];
  speakerRequests: Array<{ userId: string; displayName: string; avatar: string; requestedAt: string }>;
  messages: VoiceRoomMessage[];
}
