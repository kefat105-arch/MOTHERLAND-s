import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Crown,
  Gift,
  History,
  Info,
  Loader2,
  Medal,
  Trophy,
  X,
} from 'lucide-react';
import { api } from '../../../api';
import { ROBLOX_DEFAULT_GAMES } from '../roblox3d/gameCatalog';
import type {
  CoinTransaction,
  GameTaskItem,
  RankingEntry,
} from '../../../types/gameCenter';
import type { PlayerPopupSeed } from './PlayerProfileModal';

interface RankingsModalProps {
  onClose: () => void;
  currentUserId?: string;
  onSelectPlayer?: (seed: PlayerPopupSeed) => void;
}

export const RankingsModal: React.FC<RankingsModalProps> = ({
  onClose,
  currentUserId,
  onSelectPlayer,
}) => {
  const [scope, setScope] = useState<'global' | 'friends' | 'weekly' | 'monthly'>('global');
  const [gameId, setGameId] = useState<string>('all');
  const [entries, setEntries] = useState<RankingEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getGameCenterRankings(scope, gameId)
      .then((res) => {
        if (!cancelled) setEntries(res.rankings || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope, gameId]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-2xl bg-white text-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-amber-50 to-orange-50">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">Real Player Rankings</h2>
              <p className="text-xs font-medium text-slate-500">
                Live scores from verified completed matches
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600"
            aria-label="Close rankings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-100 space-y-3 bg-slate-50/70">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'global', label: 'Global' },
                { id: 'friends', label: 'Friends' },
                { id: 'weekly', label: 'Weekly' },
                { id: 'monthly', label: 'Monthly' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScope(tab.id)}
                className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all ${
                  scope === tab.id
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={gameId}
            onChange={(e) => setGameId(e.target.value)}
            className="w-full min-h-[42px] rounded-xl bg-white border border-slate-200 px-3 text-xs font-bold text-slate-800 focus:outline-none focus:border-amber-500"
          >
            <option value="all">All Games Combined</option>
            {ROBLOX_DEFAULT_GAMES.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
            <option value="live_spy">WHO&apos;S THE SPY: 3D LOUNGE</option>
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
              <span className="text-xs font-semibold">Loading leaderboard...</span>
            </div>
          ) : entries.length === 0 ? (
            <div className="py-12 px-4 text-center rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
              <Medal className="w-10 h-10 text-amber-400 mx-auto" />
              <h3 className="text-sm font-black text-slate-800">No Real Match Results Yet</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Play and complete any real match in the Game Center to climb the {scope} leaderboard. Zero fake bots are shown here.
              </p>
            </div>
          ) : (
            entries.map((item) => {
              const isMe = item.userId === currentUserId;
              return (
                <button
                  key={item.userId}
                  type="button"
                  onClick={() =>
                    onSelectPlayer?.({
                      userId: item.userId,
                      displayName: item.displayName,
                      avatar: item.avatar,
                    })
                  }
                  className={`w-full text-left flex items-center justify-between gap-3 p-3 rounded-2xl border transition-all ${
                    isMe
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-white border-slate-200/80 hover:border-amber-300'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black shrink-0 ${
                        item.rank === 1
                          ? 'bg-amber-400 text-slate-950'
                          : item.rank === 2
                          ? 'bg-slate-300 text-slate-900'
                          : item.rank === 3
                          ? 'bg-orange-300 text-slate-950'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {item.rank === 1 ? <Crown className="w-4 h-4" /> : `#${item.rank}`}
                    </div>
                    <img
                      src={item.avatar}
                      alt={item.displayName}
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-black text-slate-900 truncate">
                        {item.displayName} {isMe ? '(You)' : ''}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-500">
                        {item.wins}W / {item.matchesPlayed}M · {item.winRate}% Win
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-black text-amber-600 tabular-nums">
                      {item.points} pts
                    </p>
                    <p className="text-[11px] font-bold text-slate-500 tabular-nums">
                      +{item.coinsEarned} coins
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

interface TasksWalletModalProps {
  initialTab: 'tasks' | 'wallet';
  balance: number;
  tasks: GameTaskItem[];
  transactions: CoinTransaction[];
  isSignedIn: boolean;
  onRequireAuth: () => void;
  onUpdated: (nextBalance: number, nextTasks: GameTaskItem[], nextTx?: CoinTransaction[]) => void;
  onClose: () => void;
}

export const TasksWalletModal: React.FC<TasksWalletModalProps> = ({
  initialTab,
  balance,
  tasks,
  transactions,
  isSignedIn,
  onRequireAuth,
  onUpdated,
  onClose,
}) => {
  const [tab, setTab] = useState<'tasks' | 'wallet'>(initialTab);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');

  const handleClaim = async (taskId: string) => {
    if (!isSignedIn) {
      onRequireAuth();
      return;
    }
    setClaimingId(taskId);
    setStatusMsg('');
    try {
      const res = await api.claimGameCenterTask(taskId);
      if (res.ok) {
        setStatusMsg(`Claimed +${res.awarded} real Coins!`);
        const fresh = await api.getGameCenterOverview();
        onUpdated(
          fresh.walletBalance,
          fresh.tasks,
          fresh.transactions
        );
      }
    } catch (err: any) {
      setStatusMsg(err?.message || 'Unable to claim reward');
    } finally {
      setClaimingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-xl bg-white text-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-amber-50 via-yellow-50 to-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow">
              {tab === 'tasks' ? <Gift className="w-5 h-5" /> : <Coins className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">
                {tab === 'tasks' ? 'Tasks & Real Rewards' : 'Coin Wallet & Top-Up'}
              </h2>
              <p className="text-xs font-bold text-amber-700 tabular-nums">
                Current Real Balance: {balance.toLocaleString()} Coins
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 pt-3 flex gap-2 border-b border-slate-100 bg-slate-50/50">
          <button
            type="button"
            onClick={() => setTab('tasks')}
            className={`min-h-[42px] px-4 py-2 rounded-t-xl text-xs font-black border-b-2 transition-colors ${
              tab === 'tasks'
                ? 'border-amber-500 text-amber-700 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Daily & Game Tasks ({tasks.filter((t) => t.canClaim).length} ready)
          </button>
          <button
            type="button"
            onClick={() => setTab('wallet')}
            className={`min-h-[42px] px-4 py-2 rounded-t-xl text-xs font-black border-b-2 transition-colors ${
              tab === 'wallet'
                ? 'border-amber-500 text-amber-700 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Wallet & Ledger
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {statusMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700">
              {statusMsg}
            </div>
          )}

          {tab === 'tasks' ? (
            !isSignedIn ? (
              <div className="p-6 text-center rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-sm font-bold text-slate-700">
                  Sign in to track your real tasks and claim Coins!
                </p>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-white text-xs font-black"
                >
                  Sign In Now
                </button>
              </div>
            ) : (
              tasks.map((t) => (
                <div
                  key={t.id}
                  className="p-3.5 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                        {t.type}
                      </span>
                      <h3 className="text-sm font-black text-slate-900 truncate">{t.title}</h3>
                    </div>
                    <p className="text-xs text-slate-500">{t.description}</p>
                    <p className="text-[11px] font-bold text-slate-600 tabular-nums">
                      Progress: {t.progress}/{t.target} · Reward: +{t.rewardCoins} Coins
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!t.canClaim || claimingId === t.id}
                    onClick={() => void handleClaim(t.id)}
                    className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-black shrink-0 flex items-center gap-1.5 transition-all ${
                      t.claimed
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : t.canClaim
                        ? 'bg-amber-500 hover:bg-amber-400 text-white shadow'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {claimingId === t.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : t.claimed ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Claimed</span>
                      </>
                    ) : (
                      <span>{t.canClaim ? `Claim +${t.rewardCoins}` : 'Locked'}</span>
                    )}
                  </button>
                </div>
              ))
            )
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white space-y-2 shadow-md">
                <p className="text-xs font-bold text-amber-100">MOTHERLAND GAME WALLET</p>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-3xl font-black tabular-nums">{balance.toLocaleString()}</p>
                  <span className="text-xs font-extrabold uppercase tracking-wider">Coins</span>
                </div>
                <p className="text-[11px] text-amber-50">
                  Earned strictly from real daily check-ins, completed tasks, and verified multiplayer matches.
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-600 space-y-1">
                  <p className="font-black text-slate-800">Online Paid Top-Up Not Enabled Yet</p>
                  <p>
                    Real billing / payment gateway (bKash, Nagad, or Card checkout) is not configured on this server. To keep the economy 100% honest, fake coin purchases are disabled—earn real Coins via Daily Tasks & Matches!
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab('tasks')}
                    className="text-amber-600 font-black hover:underline"
                  >
                    Go to Earn Free Coins via Tasks →
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  <span>Real Transaction History</span>
                </h3>
                {transactions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-2xl border border-slate-200/70">
                    No coin transactions recorded yet. Claim your Daily Check-In or play a match!
                  </p>
                ) : (
                  transactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{tx.description}</p>
                        <p className="text-[10px] text-slate-400">
                          {new Date(tx.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-black tabular-nums shrink-0 ${
                          tx.amount >= 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
