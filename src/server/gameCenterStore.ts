import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  CoinTransaction,
  ExploreProfileSettings,
  GameTaskItem,
  RankingEntry,
  RecentlyPlayedEntry,
} from '../types/gameCenter';
import { atomicWriteJsonSync, ensureDirExists, resolvePersistencePaths } from './persistence.ts';
import { getPgPool, isPostgresConfigured } from './pgPool.ts';
import { db, selectDatabaseDriver } from './database.ts';

export interface StoredMatchRecord {
  id: string;
  gameId: string;
  mode: string;
  winnerIds: string[];
  participants: Array<{
    userId: string;
    score: number;
    won: boolean;
    coinsAwarded: number;
  }>;
  playedAt: string;
}

export interface StoredVoiceRoomMeta {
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
  passwordHash?: string;
  locked: boolean;
  maxSpeakers: number;
  createdAt: string;
}

export interface UserTaskCounters {
  matchesPlayed: number;
  matchesWon: number;
  voiceRoomsJoined: number;
  roomsCreated: number;
  drawRoundsPlayed: number;
  carromMatchesPlayed: number;
  lastDailyCheckinDate?: string; // YYYY-MM-DD UTC
  dailyClaimedDates: Record<string, string[]>; // taskId -> array of YYYY-MM-DD UTC
  claimedAchievements: string[];
}

interface GameCenterPersistedState {
  wallets: Record<string, number>; // userId -> coins
  transactions: CoinTransaction[];
  recentlyPlayed: Record<string, RecentlyPlayedEntry[]>; // userId -> entries
  matches: StoredMatchRecord[];
  taskCounters: Record<string, UserTaskCounters>;
  exploreProfiles: Record<string, ExploreProfileSettings>;
  voiceRooms: Record<string, StoredVoiceRoomMeta>;
}

type GameCenterDomainKey = keyof GameCenterPersistedState;

const GAME_CENTER_DOMAIN_FILES: Record<GameCenterDomainKey, string> = {
  wallets: 'wallets.json',
  transactions: 'transactions.json',
  recentlyPlayed: 'recently_played.json',
  matches: 'matches.json',
  taskCounters: 'task_counters.json',
  exploreProfiles: 'explore_profiles.json',
  voiceRooms: 'voice_rooms.json',
};

const ALL_GAME_CENTER_DOMAINS: GameCenterDomainKey[] = [
  'wallets',
  'transactions',
  'recentlyPlayed',
  'matches',
  'taskCounters',
  'exploreProfiles',
  'voiceRooms',
];

const DEFAULT_STATE: GameCenterPersistedState = {
  wallets: {},
  transactions: [],
  recentlyPlayed: {},
  matches: [],
  taskCounters: {},
  exploreProfiles: {},
  voiceRooms: {},
};

const TASK_DEFINITIONS: Array<{
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  type: 'daily' | 'weekly' | 'achievement';
  target: number;
  counterKey: keyof Omit<UserTaskCounters, 'lastDailyCheckinDate' | 'dailyClaimedDates' | 'claimedAchievements'> | 'daily_checkin';
}> = [
  {
    id: 'daily_checkin',
    title: 'Daily Game Center Check-In',
    description: 'Check in once per day to earn real starter Coins.',
    rewardCoins: 30,
    type: 'daily',
    target: 1,
    counterKey: 'daily_checkin',
  },
  {
    id: 'daily_play_match',
    title: 'Play Any Multiplayer Match',
    description: 'Complete at least 1 real match in any Game Center game.',
    rewardCoins: 50,
    type: 'daily',
    target: 1,
    counterKey: 'matchesPlayed',
  },
  {
    id: 'daily_voice_room',
    title: 'Join a Social Voice Room',
    description: 'Enter an imo-style Voice Room and hang out with players.',
    rewardCoins: 25,
    type: 'daily',
    target: 1,
    counterKey: 'voiceRoomsJoined',
  },
  {
    id: 'weekly_create_room',
    title: 'Host a Game or Voice Room',
    description: 'Create a real room and invite players.',
    rewardCoins: 40,
    type: 'weekly',
    target: 1,
    counterKey: 'roomsCreated',
  },
  {
    id: 'achievement_first_win',
    title: 'First Victory Trophy',
    description: 'Win your first real match on MOTHERLAND Game Center.',
    rewardCoins: 100,
    type: 'achievement',
    target: 1,
    counterKey: 'matchesWon',
  },
  {
    id: 'achievement_3_wins',
    title: 'Triple Crown Champion',
    description: 'Win 3 real matches across any Game Center modes.',
    rewardCoins: 200,
    type: 'achievement',
    target: 3,
    counterKey: 'matchesWon',
  },
];

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

class GameCenterStore {
  private state: GameCenterPersistedState = structuredClone(DEFAULT_STATE);
  private loaded = false;
  private saveTimer: NodeJS.Timeout | null = null;
  private pgReady = false;
  private dirtyDomains = new Set<GameCenterDomainKey>();

  private getLegacyJsonFilePath(): string {
    return path.join(resolvePersistencePaths().dataDir, 'game_center_store.json');
  }

  private getDomainDir(): string {
    const dir = path.join(resolvePersistencePaths().domainsDir, 'game_center');
    ensureDirExists(dir);
    return dir;
  }

  private getDomainFilePath(key: GameCenterDomainKey): string {
    return path.join(this.getDomainDir(), GAME_CENTER_DOMAIN_FILES[key]);
  }

  private normalizeDomainValue(key: GameCenterDomainKey, val: any): any {
    if (key === 'transactions' || key === 'matches') {
      return Array.isArray(val) ? val : [];
    }
    return val && typeof val === 'object' && !Array.isArray(val) ? val : {};
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;

    try {
      if (selectDatabaseDriver() === 'postgres' && isPostgresConfigured()) {
        const pool = getPgPool();
        await pool.query(`
          CREATE TABLE IF NOT EXISTS game_center_kv (
            key TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);
        this.pgReady = true;

        const res = await pool.query<{ key: string; payload: any }>(
          'SELECT key, payload FROM game_center_kv WHERE key = ANY($1::text[])',
          [['main', ...ALL_GAME_CENTER_DOMAINS]]
        );
        const byKey = new Map(res.rows.map((r) => [r.key, r.payload]));
        const hasSplitKeys = ALL_GAME_CENTER_DOMAINS.some((k) => byKey.has(k));

        if (hasSplitKeys) {
          for (const k of ALL_GAME_CENTER_DOMAINS) {
            if (byKey.has(k)) {
              (this.state as any)[k] = this.normalizeDomainValue(k, byKey.get(k));
            }
          }
          await this.pruneOrphanedUserData();
          return;
        }

        if (byKey.has('main') && byKey.get('main')) {
          this.mergeLoaded(byKey.get('main'));
          for (const k of ALL_GAME_CENTER_DOMAINS) this.dirtyDomains.add(k);
          await this.pruneOrphanedUserData();
          await this.persistNow();
          return;
        }
      }
    } catch (err) {
      console.warn('[GameCenterStore] Postgres load fallback to isolated JSON:', err);
    }

    // Load each domain independently from data/domains/game_center/<domain>.json
    let loadedAnySplit = false;
    for (const k of ALL_GAME_CENTER_DOMAINS) {
      const filePath = this.getDomainFilePath(k);
      if (fs.existsSync(filePath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
          (this.state as any)[k] = this.normalizeDomainValue(k, parsed);
          loadedAnySplit = true;
        } catch (err) {
          console.warn(`[GameCenterStore] Failed reading isolated file ${filePath}:`, err);
        }
      }
    }

    if (loadedAnySplit) {
      await this.pruneOrphanedUserData();
      return;
    }

    // Migrate legacy single game_center_store.json if present
    try {
      const legacyPath = this.getLegacyJsonFilePath();
      if (fs.existsSync(legacyPath)) {
        const parsed = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
        this.mergeLoaded(parsed);
        for (const k of ALL_GAME_CENTER_DOMAINS) this.dirtyDomains.add(k);
        await this.pruneOrphanedUserData();
        await this.persistNow();
      }
    } catch (err) {
      console.warn('[GameCenterStore] Legacy JSON migration error:', err);
    }
  }

  private async pruneOrphanedUserData(): Promise<void> {
    try {
      const allUsers = await db.getAllUsers();
      if (!Array.isArray(allUsers) || allUsers.length === 0) return;
      const validIds = new Set(allUsers.map((u) => u.id));
      let changed = false;

      for (const uid of Object.keys(this.state.wallets)) {
        if (!validIds.has(uid)) {
          delete this.state.wallets[uid];
          this.dirtyDomains.add('wallets');
          changed = true;
        }
      }
      for (const uid of Object.keys(this.state.recentlyPlayed)) {
        if (!validIds.has(uid)) {
          delete this.state.recentlyPlayed[uid];
          this.dirtyDomains.add('recentlyPlayed');
          changed = true;
        }
      }
      for (const uid of Object.keys(this.state.taskCounters)) {
        if (!validIds.has(uid)) {
          delete this.state.taskCounters[uid];
          this.dirtyDomains.add('taskCounters');
          changed = true;
        }
      }
      for (const uid of Object.keys(this.state.exploreProfiles)) {
        if (!validIds.has(uid)) {
          delete this.state.exploreProfiles[uid];
          this.dirtyDomains.add('exploreProfiles');
          changed = true;
        }
      }
      for (const [roomId, meta] of Object.entries(this.state.voiceRooms)) {
        if (!validIds.has(meta.ownerId)) {
          delete this.state.voiceRooms[roomId];
          this.dirtyDomains.add('voiceRooms');
          changed = true;
        }
      }

      const nextTx = this.state.transactions.filter((t) => validIds.has(t.userId));
      if (nextTx.length !== this.state.transactions.length) {
        this.state.transactions = nextTx;
        this.dirtyDomains.add('transactions');
        changed = true;
      }

      const nextMatches: StoredMatchRecord[] = [];
      for (const m of this.state.matches) {
        const validParticipants = m.participants.filter((p) => validIds.has(p.userId));
        if (validParticipants.length === 0) {
          changed = true;
          continue;
        }
        if (validParticipants.length !== m.participants.length) {
          changed = true;
        }
        nextMatches.push({
          ...m,
          winnerIds: m.winnerIds.filter((id) => validIds.has(id)),
          participants: validParticipants,
        });
      }
      if (changed) {
        this.state.matches = nextMatches;
        this.dirtyDomains.add('matches');
        await this.persistNow();
      }
    } catch (err) {
      console.warn('[GameCenterStore] pruneOrphanedUserData warning:', err);
    }
  }

  private mergeLoaded(parsed: Partial<GameCenterPersistedState>): void {
    this.state = {
      wallets: parsed.wallets && typeof parsed.wallets === 'object' ? parsed.wallets : {},
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      recentlyPlayed:
        parsed.recentlyPlayed && typeof parsed.recentlyPlayed === 'object' ? parsed.recentlyPlayed : {},
      matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      taskCounters:
        parsed.taskCounters && typeof parsed.taskCounters === 'object' ? parsed.taskCounters : {},
      exploreProfiles:
        parsed.exploreProfiles && typeof parsed.exploreProfiles === 'object'
          ? parsed.exploreProfiles
          : {},
      voiceRooms:
        parsed.voiceRooms && typeof parsed.voiceRooms === 'object' ? parsed.voiceRooms : {},
    };
  }

  private schedulePersist(domain?: GameCenterDomainKey): void {
    if (domain) {
      this.dirtyDomains.add(domain);
    } else {
      for (const k of ALL_GAME_CENTER_DOMAINS) this.dirtyDomains.add(k);
    }
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.persistNow();
    }, 350);
    this.saveTimer.unref?.();
  }

  async persistNow(): Promise<void> {
    const keysToFlush =
      this.dirtyDomains.size > 0 ? Array.from(this.dirtyDomains) : [...ALL_GAME_CENTER_DOMAINS];
    this.dirtyDomains.clear();

    try {
      if (this.pgReady && isPostgresConfigured()) {
        const pool = getPgPool();
        for (const k of keysToFlush) {
          await pool.query(
            `INSERT INTO game_center_kv (key, payload, updated_at)
             VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
            [k, JSON.stringify(this.state[k])]
          );
        }
      }
    } catch (err) {
      console.warn('[GameCenterStore] Postgres persist warning:', err);
    }

    try {
      for (const k of keysToFlush) {
        const filePath = this.getDomainFilePath(k);
        atomicWriteJsonSync(filePath, this.state[k], true);
      }
    } catch (err) {
      console.warn('[GameCenterStore] JSON persist warning:', err);
    }
  }

  private ensureCounters(userId: string): UserTaskCounters {
    if (!this.state.taskCounters[userId]) {
      this.state.taskCounters[userId] = {
        matchesPlayed: 0,
        matchesWon: 0,
        voiceRoomsJoined: 0,
        roomsCreated: 0,
        drawRoundsPlayed: 0,
        carromMatchesPlayed: 0,
        dailyClaimedDates: {},
        claimedAchievements: [],
      };
    }
    return this.state.taskCounters[userId];
  }

  async getCoinBalance(userId: string): Promise<number> {
    await this.ensureLoaded();
    return Number(this.state.wallets[userId] || 0);
  }

  async getUserTransactions(userId: string, limit = 40): Promise<CoinTransaction[]> {
    await this.ensureLoaded();
    return this.state.transactions.filter((t) => t.userId === userId).slice(0, limit);
  }

  async awardCoins(
    userId: string,
    amount: number,
    type: CoinTransaction['type'],
    description: string,
    referenceId?: string
  ): Promise<{ balance: number; transaction: CoinTransaction }> {
    await this.ensureLoaded();
    const safeAmount = Math.round(amount);
    const current = Number(this.state.wallets[userId] || 0);
    const nextBalance = Math.max(0, current + safeAmount);
    this.state.wallets[userId] = nextBalance;

    const tx: CoinTransaction = {
      id: `ctx_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      userId,
      amount: safeAmount,
      type,
      description,
      referenceId,
      createdAt: new Date().toISOString(),
    };
    this.state.transactions.unshift(tx);
    if (this.state.transactions.length > 2000) {
      this.state.transactions = this.state.transactions.slice(0, 2000);
    }
    this.schedulePersist('wallets');
    this.schedulePersist('transactions');
    return { balance: nextBalance, transaction: tx };
  }

  async getTasksForUser(userId: string): Promise<GameTaskItem[]> {
    await this.ensureLoaded();
    const counters = this.ensureCounters(userId);
    const today = todayUtc();

    return TASK_DEFINITIONS.map((def) => {
      let progress = 0;
      let claimed = false;

      if (def.counterKey === 'daily_checkin') {
        const checkedToday = counters.lastDailyCheckinDate === today;
        progress = checkedToday ? 1 : 0;
        claimed = checkedToday;
        return {
          id: def.id,
          title: def.title,
          description: def.description,
          rewardCoins: def.rewardCoins,
          type: def.type,
          progress: checkedToday ? 1 : 1,
          target: 1,
          completed: true,
          claimed,
          canClaim: !claimed,
        };
      }

      progress = Number(counters[def.counterKey] || 0);
      if (def.type === 'daily') {
        claimed = (counters.dailyClaimedDates[def.id] || []).includes(today);
      } else if (def.type === 'weekly') {
        claimed = (counters.dailyClaimedDates[def.id] || []).some((d) => {
          const diff = Date.now() - new Date(d).getTime();
          return diff < 7 * 86400_000;
        });
      } else {
        claimed = counters.claimedAchievements.includes(def.id);
      }

      const completed = progress >= def.target;
      return {
        id: def.id,
        title: def.title,
        description: def.description,
        rewardCoins: def.rewardCoins,
        type: def.type,
        progress: Math.min(progress, def.target),
        target: def.target,
        completed,
        claimed,
        canClaim: completed && !claimed,
      };
    });
  }

  async claimTaskReward(
    userId: string,
    taskId: string
  ): Promise<{ ok: boolean; error?: string; balance?: number; awarded?: number; tasks?: GameTaskItem[] }> {
    await this.ensureLoaded();
    const def = TASK_DEFINITIONS.find((t) => t.id === taskId);
    if (!def) return { ok: false, error: 'Task not found' };

    const counters = this.ensureCounters(userId);
    const today = todayUtc();

    if (def.id === 'daily_checkin') {
      if (counters.lastDailyCheckinDate === today) {
        return { ok: false, error: 'Daily check-in already claimed today' };
      }
      counters.lastDailyCheckinDate = today;
      this.schedulePersist('taskCounters');
      const res = await this.awardCoins(
        userId,
        def.rewardCoins,
        'daily_checkin',
        'Daily Game Center Check-In Bonus',
        `checkin_${today}`
      );
      const tasks = await this.getTasksForUser(userId);
      return { ok: true, balance: res.balance, awarded: def.rewardCoins, tasks };
    }

    const list = await this.getTasksForUser(userId);
    const currentTask = list.find((t) => t.id === taskId);
    if (!currentTask) return { ok: false, error: 'Task not found' };
    if (currentTask.claimed) return { ok: false, error: 'Reward already claimed' };
    if (!currentTask.completed) return { ok: false, error: 'Complete the task requirements first' };

    if (def.type === 'achievement') {
      if (!counters.claimedAchievements.includes(taskId)) {
        counters.claimedAchievements.push(taskId);
      }
    } else {
      const existingDates = counters.dailyClaimedDates[taskId] || [];
      existingDates.push(today);
      counters.dailyClaimedDates[taskId] = existingDates.slice(-14);
    }
    this.schedulePersist('taskCounters');

    const res = await this.awardCoins(
      userId,
      def.rewardCoins,
      'task_reward',
      `Task Completed: ${def.title}`,
      taskId
    );
    const tasks = await this.getTasksForUser(userId);
    return { ok: true, balance: res.balance, awarded: def.rewardCoins, tasks };
  }

  async incrementCounter(
    userId: string,
    key: 'voiceRoomsJoined' | 'roomsCreated' | 'drawRoundsPlayed' | 'carromMatchesPlayed'
  ): Promise<void> {
    await this.ensureLoaded();
    const counters = this.ensureCounters(userId);
    counters[key] = (counters[key] || 0) + 1;
    this.schedulePersist('taskCounters');
  }

  async recordRecentlyPlayed(
    userId: string,
    entry: RecentlyPlayedEntry
  ): Promise<RecentlyPlayedEntry[]> {
    await this.ensureLoaded();
    const prev = this.state.recentlyPlayed[userId] || [];
    const filtered = prev.filter((e) => e.gameId !== entry.gameId);
    const next = [entry, ...filtered].slice(0, 12);
    this.state.recentlyPlayed[userId] = next;
    this.schedulePersist('recentlyPlayed');
    return next;
  }

  async getRecentlyPlayed(userId: string): Promise<RecentlyPlayedEntry[]> {
    await this.ensureLoaded();
    return this.state.recentlyPlayed[userId] || [];
  }

  async recordMatchResult(params: {
    gameId: string;
    gameTitle: string;
    mode: string;
    winnerIds: string[];
    participants: Array<{ userId: string; score: number }>;
  }): Promise<void> {
    await this.ensureLoaded();
    const winnerSet = new Set(params.winnerIds);
    const matchId = `m_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const playedAt = new Date().toISOString();

    const recordParticipants: StoredMatchRecord['participants'] = [];

    for (const p of params.participants) {
      const won = winnerSet.has(p.userId);
      const coinsAwarded = won ? 35 : 10;
      recordParticipants.push({
        userId: p.userId,
        score: p.score,
        won,
        coinsAwarded,
      });

      const counters = this.ensureCounters(p.userId);
      counters.matchesPlayed += 1;
      if (won) counters.matchesWon += 1;
      if (params.gameId === 'carrom') counters.carromMatchesPlayed += 1;
      if (params.gameId === 'guess_my_drawing') counters.drawRoundsPlayed += 1;

      await this.awardCoins(
        p.userId,
        coinsAwarded,
        'match_reward',
        `${won ? 'Won' : 'Played'} ${params.gameTitle}`,
        matchId
      );
      await this.recordRecentlyPlayed(p.userId, {
        gameId: params.gameId,
        title: params.gameTitle,
        playedAt,
        mode: params.mode,
        result: won ? 'win' : 'played',
      });
    }

    this.state.matches.unshift({
      id: matchId,
      gameId: params.gameId,
      mode: params.mode,
      winnerIds: params.winnerIds,
      participants: recordParticipants,
      playedAt,
    });
    if (this.state.matches.length > 3000) {
      this.state.matches = this.state.matches.slice(0, 3000);
    }
    this.schedulePersist('taskCounters');
    this.schedulePersist('matches');
  }

  async getRankings(params: {
    viewerId?: string;
    scope: 'global' | 'friends' | 'weekly' | 'monthly';
    gameId?: string;
  }): Promise<RankingEntry[]> {
    await this.ensureLoaded();
    const now = Date.now();
    const cutoffMs =
      params.scope === 'weekly'
        ? now - 7 * 86400_000
        : params.scope === 'monthly'
        ? now - 30 * 86400_000
        : 0;

    let friendSet: Set<string> | null = null;
    if (params.scope === 'friends' && params.viewerId) {
      const ids = await db.getFriendIds(params.viewerId);
      friendSet = new Set([params.viewerId, ...ids]);
    }

    const agg = new Map<
      string,
      { wins: number; matchesPlayed: number; points: number; coinsEarned: number }
    >();

    for (const m of this.state.matches) {
      if (params.gameId && params.gameId !== 'all' && m.gameId !== params.gameId) continue;
      if (cutoffMs > 0 && new Date(m.playedAt).getTime() < cutoffMs) continue;

      for (const p of m.participants) {
        if (friendSet && !friendSet.has(p.userId)) continue;
        const cur = agg.get(p.userId) || {
          wins: 0,
          matchesPlayed: 0,
          points: 0,
          coinsEarned: 0,
        };
        cur.matchesPlayed += 1;
        if (p.won) cur.wins += 1;
        cur.points += Math.max(0, Number(p.score) || 0) + (p.won ? 50 : 10);
        cur.coinsEarned += p.coinsAwarded || 0;
        agg.set(p.userId, cur);
      }
    }

    const entries: RankingEntry[] = [];
    for (const [uid, stats] of agg.entries()) {
      const acc = await db.findUserById(uid);
      if (!acc) continue;
      entries.push({
        rank: 0,
        userId: uid,
        displayName: acc.displayName,
        username: acc.username,
        avatar: acc.avatar,
        wins: stats.wins,
        matchesPlayed: stats.matchesPlayed,
        points: stats.points,
        coinsEarned: stats.coinsEarned,
        winRate: stats.matchesPlayed > 0 ? Math.round((stats.wins / stats.matchesPlayed) * 100) : 0,
      });
    }

    entries.sort((a, b) => b.points - a.points || b.wins - a.wins || b.matchesPlayed - a.matchesPlayed);
    entries.forEach((e, idx) => {
      e.rank = idx + 1;
    });
    return entries.slice(0, 100);
  }

  async getExploreProfile(userId: string): Promise<ExploreProfileSettings> {
    await this.ensureLoaded();
    const existing = this.state.exploreProfiles[userId];
    if (existing) return existing;
    return {
      gender: 'prefer_not',
      ageRange: 'hidden',
      showAgeRange: false,
      bio: '',
      gpsEnabled: false, // STRICT PRIVACY DEFAULT: OFF
      coarseArea: '',
      availableToPlay: true,
    };
  }

  async updateExploreProfile(
    userId: string,
    updates: Partial<ExploreProfileSettings>
  ): Promise<ExploreProfileSettings> {
    await this.ensureLoaded();
    const current = await this.getExploreProfile(userId);
    const next: ExploreProfileSettings = {
      gender: updates.gender || current.gender,
      ageRange: updates.ageRange || current.ageRange,
      showAgeRange:
        typeof updates.showAgeRange === 'boolean' ? updates.showAgeRange : current.showAgeRange,
      bio: typeof updates.bio === 'string' ? updates.bio.trim().slice(0, 140) : current.bio,
      gpsEnabled:
        typeof updates.gpsEnabled === 'boolean' ? updates.gpsEnabled : current.gpsEnabled,
      coarseArea:
        updates.gpsEnabled === false
          ? ''
          : typeof updates.coarseArea === 'string'
          ? updates.coarseArea.trim().slice(0, 48)
          : current.coarseArea,
      availableToPlay:
        typeof updates.availableToPlay === 'boolean'
          ? updates.availableToPlay
          : current.availableToPlay,
    };
    this.state.exploreProfiles[userId] = next;
    this.schedulePersist('exploreProfiles');
    return next;
  }

  async saveVoiceRoomMeta(meta: StoredVoiceRoomMeta): Promise<void> {
    await this.ensureLoaded();
    this.state.voiceRooms[meta.roomId] = meta;
    this.schedulePersist('voiceRooms');
  }

  async deleteVoiceRoomMeta(roomId: string): Promise<void> {
    await this.ensureLoaded();
    if (this.state.voiceRooms[roomId]) {
      delete this.state.voiceRooms[roomId];
      this.schedulePersist('voiceRooms');
    }
  }

  async listVoiceRoomMetas(): Promise<StoredVoiceRoomMeta[]> {
    await this.ensureLoaded();
    return Object.values(this.state.voiceRooms);
  }

  async getStatsSummaryForUser(userId: string): Promise<{
    balance: number;
    matchesPlayed: number;
    matchesWon: number;
    recentlyPlayed: RecentlyPlayedEntry[];
  }> {
    await this.ensureLoaded();
    const counters = this.ensureCounters(userId);
    return {
      balance: await this.getCoinBalance(userId),
      matchesPlayed: counters.matchesPlayed,
      matchesWon: counters.matchesWon,
      recentlyPlayed: await this.getRecentlyPlayed(userId),
    };
  }
}

export const gameCenterStore = new GameCenterStore();
