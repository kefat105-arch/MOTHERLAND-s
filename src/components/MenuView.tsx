import React, { useState, useEffect } from 'react';
import {
  User,
  Youtube,
  Sun,
  Moon,
  Bookmark,
  Bell,
  Users,
  Compass,
  SlidersHorizontal,
  Upload,
  LogOut,
  ChevronRight,
  Crown,
  CheckCircle2,
  Loader2,
  UserPlus,
  WifiOff,
  History,
  Server,
  Languages,
  Download,
  Trash2,
  Wifi,
  Play,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  OFFLINE_TIER_OPTIONS,
  prepareOfflinePack,
  clearAllOfflineCache,
  useOfflineConnectivity,
  useOfflineVaultState,
  useOfflineMediaSrc,
  type OfflinePlayableItem,
} from '../services/offlineVideoEngine';
import { api } from '../api';
import type { LongVideo, Post, ShortVideo, UserProfile, YouTubeOAuthStatus } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { WaveLogo } from './wave/WaveLogo';
import { MotherlandLiveIcon } from './live/MotherlandLiveIcon';
import { HelperBdDownloader } from './HelperBdDownloader';
import { FirebaseConsoleCard } from './FirebaseConsoleCard';
import {
  SUPPORTED_TRANSLATION_LANGUAGES,
  setTranslationPrefs,
  useTranslationPrefs,
  getLanguageShortLabel,
} from '../services/translationService';

interface MenuViewProps {
  currentUser: UserProfile | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  unreadNotifications: number;
  unreadMessages: number;
  youtubeKeyConnected: boolean;
  onOpenProfile: () => void;
  onOpenFriends: () => void;
  onOpenSavedPosts: () => void;
  onOpenNotifications: () => void;
  onOpenMessages: () => void;
  onOpenYouTubePublish: () => void;
  onOpenSocialApps: () => void;
  onOpenPlatformHub: () => void;
  onOpenWatchHistory?: () => void;
  onOpenMotherlandLive?: () => void;
  onOpenServerManagement?: () => void;
  onUserUpdated?: (user: UserProfile) => void;
  onPlayOfflineVideo?: (video: LongVideo) => void;
  onPlayOfflineShort?: (short: ShortVideo, list: ShortVideo[]) => void;
  posts?: Post[];
  onAuthSuccess?: (user: UserProfile) => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

const OfflineItemThumb: React.FC<{ src?: string; alt: string }> = ({ src, alt }) => {
  const resolved = useOfflineMediaSrc(src, false);
  if (!resolved) {
    return (
      <div className="w-16 h-10 rounded-lg bg-black/50 flex items-center justify-center shrink-0 text-white/60">
        <Play className="w-4 h-4" />
      </div>
    );
  }
  return (
    <img
      src={resolved}
      alt={alt}
      className="w-16 h-10 rounded-lg object-cover bg-black shrink-0"
    />
  );
};

export const MenuView: React.FC<MenuViewProps> = ({
  currentUser,
  theme,
  onToggleTheme,
  unreadNotifications,
  unreadMessages,
  youtubeKeyConnected,
  onOpenProfile,
  onOpenFriends,
  onOpenSavedPosts,
  onOpenNotifications,
  onOpenMessages,
  onOpenYouTubePublish,
  onOpenSocialApps,
  onOpenPlatformHub,
  onOpenWatchHistory,
  onOpenMotherlandLive,
  onOpenServerManagement,
  onUserUpdated,
  onPlayOfflineVideo,
  onPlayOfflineShort,
  posts = [],
  onAuthSuccess,
  onOpenAuth,
  onLogout,
}) => {
  const [ytOAuth, setYtOAuth] = useState<YouTubeOAuthStatus | null>(null);
  const [isLoadingOAuth, setIsLoadingOAuth] = useState(true);
  const [oauthMessage, setOauthMessage] = useState('');
  const translationPrefs = useTranslationPrefs();
  const { isOnline, isOfflineModeActive } = useOfflineConnectivity();
  const offlineVault = useOfflineVaultState();
  const [showOfflineList, setShowOfflineList] = useState(false);

  const handleOpenSavedOfflineItem = (item: OfflinePlayableItem) => {
    if (item.kind === 'short' && onPlayOfflineShort) {
      const shortList = offlineVault.playableItems
        .filter((x) => x.kind === 'short')
        .map((x) => x.payload as ShortVideo);
      onPlayOfflineShort(item.payload as ShortVideo, shortList);
      return;
    }
    if (!onPlayOfflineVideo) return;
    if (item.kind === 'post') {
      const p = item.payload as Post;
      const mapped: LongVideo = {
        id: p.id,
        source: p.source === 'youtube' ? 'youtube' : 'motherland',
        youtubeId: p.externalId,
        videoUrl: p.mediaUrl,
        thumbnailUrl: p.thumbnailUrl || '',
        title: p.content || `${p.author?.displayName || 'MOTHERLAND'} Video`,
        description: p.content || '',
        duration: 'Offline',
        channel: {
          id: p.author?.id || 'motherland',
          title: p.author?.displayName || 'MOTHERLAND',
          avatar: p.author?.avatar || '',
          isVerified: p.author?.isVerified,
        },
        stats: {
          views: 0,
          likes: p.stats?.likes || 0,
          comments: p.stats?.comments || 0,
        },
        publishedAt: 'অফলাইন ✓',
      };
      onPlayOfflineVideo(mapped);
      return;
    }
    onPlayOfflineVideo(item.payload as LongVideo);
  };

  const loadOAuthStatus = async () => {
    setIsLoadingOAuth(true);
    try {
      const status = await api.getYouTubeOAuthStatus();
      setYtOAuth(status);
    } catch {
      setYtOAuth(null);
    } finally {
      setIsLoadingOAuth(false);
    }
  };

  useEffect(() => {
    if (currentUser?.id) {
      loadOAuthStatus();
    } else {
      setYtOAuth(null);
      setIsLoadingOAuth(false);
    }
  }, [currentUser?.id]);

  const handleDisconnectYouTube = async () => {
    try {
      await api.disconnectYouTubeOAuth();
      setOauthMessage('YouTube account disconnected.');
      await loadOAuthStatus();
    } catch (err: any) {
      setOauthMessage(err?.message || 'Could not disconnect YouTube account.');
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto px-3 sm:px-4 py-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-extrabold text-[var(--text-primary)]">Menu</h2>
        <PWAInstallButton variant="menu" showAlways />
      </div>

      {/* 1. Profile Card or Guest Sign-In Card */}
      {currentUser ? (
        <button
          type="button"
          onClick={onOpenProfile}
          className="w-full text-left ml-glass rounded-2xl p-4 flex items-center justify-between gap-3 hover:border-[var(--accent-primary-border)] transition-all"
        >
          <div className="flex items-center gap-3 min-w-0">
            {currentUser.avatar ? (
              <img
                src={currentUser.avatar}
                alt={currentUser.displayName}
                className="w-12 h-12 rounded-2xl object-cover border border-[var(--border-subtle)] flex-shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-[var(--accent-primary-soft)] border border-[var(--border-subtle)] flex items-center justify-center text-base font-bold text-[var(--accent-primary)] flex-shrink-0">
                {currentUser.displayName?.[0] || 'U'}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-[var(--text-primary)] truncate">
                  {currentUser.displayName}
                </span>
                {currentUser.role === 'owner' && (
                  <Crown className="w-3.5 h-3.5 text-[var(--accent-gold)] flex-shrink-0" />
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                See your profile, posts, &amp; account details
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[var(--text-muted)] flex-shrink-0" />
        </button>
      ) : (
        <div className="ml-glass rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-primary-soft)] border border-[var(--accent-primary-border)] flex items-center justify-center text-[var(--accent-primary)] flex-shrink-0">
              <User className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <p className="font-bold text-sm text-[var(--text-primary)]">Guest Mode</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Sign in to create posts, chat with friends, and sync your profile
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-xs font-bold whitespace-nowrap"
          >
            Sign In
          </button>
        </div>
      )}

      {/* 2. Theme Appearance Switch */}
      <div className="ml-glass rounded-2xl p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-alt)] flex items-center justify-center text-[var(--accent-gold)]">
            {theme === 'dark' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </div>
          <div>
            <p className="text-sm font-bold text-[var(--text-primary)]">Appearance Theme</p>
            <p className="text-xs text-[var(--text-secondary)]">
              {theme === 'dark' ? 'Deep Charcoal Glass (Dark)' : 'Frosted Daylight Glass (Light)'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          data-testid="theme-toggle-btn"
          aria-label={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent-primary-soft)] hover:bg-[var(--accent-primary)] text-[var(--accent-primary)] hover:text-[var(--accent-primary-contrast)] border border-[var(--accent-primary-border)] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{theme === 'dark' ? 'Light (সাদা)' : 'Dark (কালো)'}</span>
        </button>
      </div>

      {/* 2b. Data Saver Switch */}
      {currentUser && (
        <div className="ml-glass rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-alt)] flex items-center justify-center text-[var(--accent-primary)] shrink-0">
              <WifiOff className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)]">Data Saver Mode</p>
              <p className="text-xs text-[var(--text-secondary)]">
                {currentUser.dataSaver
                  ? 'Active — pauses background feed checks & video preloading'
                  : 'Off — automatic smart feed updates active'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await api.updatePreferences({ dataSaver: !currentUser.dataSaver });
                onUserUpdated?.(res.user);
              } catch {
                // ignore
              }
            }}
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0 ${
              currentUser.dataSaver
                ? 'bg-[var(--accent-primary)] text-white border-transparent'
                : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            {currentUser.dataSaver ? 'On' : 'Off'}
          </button>
        </div>
      )}

      {/* 2c. Language & Automatic Translator Settings (Default: বাংলা) */}
      <div className="ml-glass rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-alt)] flex items-center justify-center text-[var(--accent-primary)] shrink-0">
              <Languages className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)]">Auto-Translate Content</p>
              <p className="text-xs text-[var(--text-secondary)]">
                {translationPrefs.enabled
                  ? `Active — translating posts, titles & descriptions to ${getLanguageShortLabel(translationPrefs.targetLang)}`
                  : 'Off — showing all content in original language'}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="auto-translate-toggle-btn"
            onClick={async () => {
              const next = setTranslationPrefs({ enabled: !translationPrefs.enabled });
              if (currentUser) {
                try {
                  const res = await api.updatePreferences({ translationPrefs: next });
                  onUserUpdated?.(res.user);
                } catch {
                  // Local pref already saved
                }
              }
            }}
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0 ${
              translationPrefs.enabled
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border-transparent'
                : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            {translationPrefs.enabled ? 'On' : 'Off'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <label
            htmlFor="translation-lang-select"
            className="text-xs font-semibold text-[var(--text-secondary)]"
          >
            Target Language
          </label>
          <select
            id="translation-lang-select"
            data-testid="translation-lang-select"
            value={translationPrefs.targetLang}
            onChange={async (e) => {
              const next = setTranslationPrefs({ targetLang: e.target.value });
              if (currentUser) {
                try {
                  const res = await api.updatePreferences({ translationPrefs: next });
                  onUserUpdated?.(res.user);
                } catch {
                  // Local pref already saved
                }
              }
            }}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            {SUPPORTED_TRANSLATION_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 3. Official YouTube Account Connection Card */}
      <div className="ml-glass rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FF0000] flex items-center justify-center text-white">
              <Youtube className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                YouTube Account Connection
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Official OAuth 2.0 channel upload access
              </p>
            </div>
          </div>

          {isLoadingOAuth ? (
            <Loader2 className="w-4 h-4 animate-spin text-[var(--text-muted)]" />
          ) : ytOAuth?.connected ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent-primary)]">
              <CheckCircle2 className="w-3.5 h-3.5" /> Connected
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              {ytOAuth?.oauthConfigured ? 'Not connected' : 'OAuth unconfigured'}
            </span>
          )}
        </div>

        {ytOAuth?.connected && ytOAuth.channel ? (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5 min-w-0">
              {ytOAuth.channel.avatar && (
                <img
                  src={ytOAuth.channel.avatar}
                  alt={ytOAuth.channel.title}
                  className="w-9 h-9 rounded-full object-cover flex-shrink-0"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                  {ytOAuth.channel.title}
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  {Number(ytOAuth.channel.subscriberCount || 0).toLocaleString()} subscribers
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={onOpenYouTubePublish}
                className="min-h-[42px] px-3 py-1.5 rounded-xl bg-[#FF0000] hover:bg-red-700 text-white text-xs font-bold"
              >
                Upload
              </button>
              <button
                type="button"
                onClick={handleDisconnectYouTube}
                className="min-h-[42px] px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs font-semibold hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
              >
                Disconnect
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-[var(--text-secondary)]">
              {ytOAuth?.oauthConfigured
                ? 'Connect your Google channel to upload directly to YouTube from MOTHERLAND.'
                : 'OAuth client credentials can be configured on the server to enable direct channel uploads.'}
            </p>
            <button
              type="button"
              onClick={currentUser ? onOpenYouTubePublish : onOpenAuth}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FF0000] hover:bg-red-700 text-white text-xs font-bold whitespace-nowrap flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{currentUser ? (ytOAuth?.oauthConfigured ? 'Connect Channel' : 'View Setup') : 'Sign In'}</span>
            </button>
          </div>
        )}

        {oauthMessage && (
          <p className="text-[11px] text-[var(--accent-primary)] font-medium">{oauthMessage}</p>
        )}
      </div>

      {/* 3b. অফলাইন (Offline Vault & 40/80/120/240/480 Pack Selector + Clear All) */}
      <div
        data-testid="menu-offline-section"
        className="ml-glass rounded-2xl p-4 space-y-3 border border-[var(--border-subtle)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isOfflineModeActive
                  ? 'bg-amber-500/20 text-amber-400'
                  : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
              }`}
            >
              {isOfflineModeActive ? <WifiOff className="w-5 h-5" /> : <Wifi className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">অফলাইন (Offline)</h3>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    isOfflineModeActive
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {isOfflineModeActive ? 'অফলাইন মোড চালু' : 'অনলাইনে অটো বন্ধ'}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {offlineVault.totalVideosCount > 0
                  ? `পূর্ণ ভিডিও অফলাইনে চলবে: ${offlineVault.playableFullCount}টি · মোট ক্যাশড: ${offlineVault.totalVideosCount}টি · ম্যানুয়াল: ${offlineVault.manualCount}টি`
                  : 'অনলাইনে থাকলে অফলাইন মোড বন্ধ থাকবে; নেট না থাকলে অটো চালু হবে'}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="offline-clear-all-btn"
            onClick={() => void clearAllOfflineCache()}
            disabled={offlineVault.isSyncing}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--danger-soft)] hover:opacity-90 border border-[var(--danger)]/30 text-[var(--danger)] text-xs font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear All</span>
          </button>
        </div>

        {offlineVault.isSyncing && offlineVault.syncProgress && (
          <div className="space-y-1.5 p-2.5 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)]">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-primary)]">
              <span className="flex items-center gap-1.5 min-w-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)] shrink-0" />
                <span className="truncate">{offlineVault.statusMessage || 'ডাউনলোড হচ্ছে...'}</span>
              </span>
              <span className="font-mono tabular-nums shrink-0">
                {offlineVault.syncProgress.done}/{offlineVault.syncProgress.total}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-black/20 overflow-hidden">
              <div
                className="h-full bg-[var(--accent-primary)] transition-all duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (offlineVault.syncProgress.done / Math.max(1, offlineVault.syncProgress.total)) *
                        100
                    )
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {offlineVault.statusMessage && !offlineVault.isSyncing && (
          <p className="text-[11px] font-semibold text-[var(--accent-primary)]">
            {offlineVault.statusMessage}
          </p>
        )}

        <div className="space-y-1.5">
          {OFFLINE_TIER_OPTIONS.map((tier) => {
            const isSelected = offlineVault.targetPackCount === tier;
            const tierBn =
              tier === 40
                ? '৪০টি ভিডিও'
                : tier === 80
                ? '৮০টি ভিডিও'
                : tier === 120
                ? '১২০টি ভিডিও'
                : tier === 240
                ? '২৪০টি ভিডিও'
                : '৪৮০টি ভিডিও';
            return (
              <button
                key={tier}
                type="button"
                data-testid={`offline-pack-${tier}`}
                disabled={offlineVault.isSyncing || !isOnline}
                onClick={() => void prepareOfflinePack(tier)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-left transition-all cursor-pointer disabled:opacity-55 ${
                  isSelected
                    ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary-border)]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Download
                    className={`w-4 h-4 shrink-0 ${
                      isSelected ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
                    }`}
                  />
                  <div>
                    <p className="text-xs font-bold">{tierBn} ({tier} Videos Offline Pack)</p>
                    <p className="text-[10px] text-[var(--text-secondary)]">
                      হোম ফিড, শর্টস ও {tier}টি ভিডিও অফলাইনের জন্য সেভ করুন
                    </p>
                  </div>
                </div>
                {isSelected ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent-primary)] shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>প্রস্তুত</span>
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)] shrink-0">
                    সেভ করুন
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Direct Saved Offline Playable Video List */}
        {offlineVault.playableItems.length > 0 && (
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
            <button
              type="button"
              data-testid="toggle-offline-library-btn"
              onClick={() => setShowOfflineList((v) => !v)}
              className="w-full py-2 px-3 rounded-xl bg-[var(--bg-surface-alt)] hover:border-[var(--accent-primary-border)] border border-[var(--border-subtle)] flex items-center justify-between text-xs font-bold text-[var(--text-primary)] cursor-pointer"
            >
              <span>
                সেভ করা অফলাইন ভিডিও দেখুন ({offlineVault.playableFullCount}টি প্লেযোগ্য ✓ / {offlineVault.playableItems.length}টি)
              </span>
              {showOfflineList || isOfflineModeActive ? (
                <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
              )}
            </button>

            {(showOfflineList || isOfflineModeActive) && (
              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
                {offlineVault.playableItems.slice(0, 40).map((item) => (
                  <button
                    key={`${item.kind}_${item.id}`}
                    type="button"
                    onClick={() => handleOpenSavedOfflineItem(item)}
                    className="w-full p-2 rounded-xl bg-[var(--bg-surface-alt)] hover:border-[var(--accent-primary)] border border-[var(--border-subtle)] flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <OfflineItemThumb src={item.thumbnailUrl} alt={item.title} />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {item.title}
                        </p>
                        <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
                          <span className="truncate max-w-[120px]">{item.subtitle}</span>
                          <span>·</span>
                          {item.hasFullVideoBlob ? (
                            <span className="font-bold text-emerald-400">অফলাইনে প্লেযোগ্য ✓</span>
                          ) : (
                            <span className="text-amber-400">প্রিভিউ (নেট লাগবে)</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 ${
                        item.hasFullVideoBlob
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>{item.hasFullVideoBlob ? 'প্লে করুন' : 'প্রিভিউ'}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3b. Firebase Console & Cloud Firestore Sync Card (Alongside PostgreSQL) */}
      <FirebaseConsoleCard
        currentUser={currentUser}
        posts={posts}
        onAuthSuccess={onAuthSuccess}
      />

      {/* 4. Quick Shortcuts Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={currentUser ? onOpenSavedPosts : onOpenAuth}
          className="ml-glass rounded-2xl p-3.5 text-left hover:border-[var(--accent-primary-border)] transition-all min-h-[78px]"
        >
          <Bookmark className="w-5 h-5 text-[var(--accent-primary)] mb-2" />
          <p className="text-xs font-bold text-[var(--text-primary)]">Saved Collection</p>
          <p className="text-[10px] text-[var(--text-secondary)]">Posts &amp; saved videos</p>
        </button>

        <button
          type="button"
          onClick={onOpenFriends}
          className="ml-glass rounded-2xl p-3.5 text-left hover:border-[var(--accent-primary-border)] transition-all min-h-[78px]"
        >
          <Users className="w-5 h-5 text-[var(--accent-primary)] mb-2" />
          <p className="text-xs font-bold text-[var(--text-primary)]">Friends &amp; Requests</p>
          <p className="text-[10px] text-[var(--text-secondary)]">
            {currentUser ? `${currentUser.friendsCount} friends · Inside Messenger` : 'Sign in to connect'}
          </p>
        </button>

        <button
          type="button"
          onClick={currentUser ? onOpenNotifications : onOpenAuth}
          className="ml-glass rounded-2xl p-3.5 text-left hover:border-[var(--accent-gold-border)] transition-all min-h-[78px] relative"
        >
          <Bell className="w-5 h-5 text-[var(--accent-gold)] mb-2" />
          <p className="text-xs font-bold text-[var(--text-primary)]">Notifications</p>
          <p className="text-[10px] text-[var(--text-secondary)]">
            {currentUser ? (unreadNotifications > 0 ? `${unreadNotifications} unread` : 'All caught up') : 'Sign in required'}
          </p>
        </button>

        <button
          type="button"
          onClick={currentUser ? onOpenMessages : onOpenAuth}
          className="ml-glass rounded-2xl p-3.5 text-left hover:border-[var(--accent-primary-border)] transition-all min-h-[78px]"
        >
          <div className="mb-2">
            <WaveLogo size={22} />
          </div>
          <p className="text-xs font-bold text-[var(--text-primary)]">MOTHERLAND Messenger</p>
          <p className="text-[10px] text-[var(--text-secondary)]">
            {currentUser ? (unreadMessages > 0 ? `${unreadMessages} unread` : 'Chats, Friends & Calls') : 'Sign in required'}
          </p>
        </button>

        {onOpenMotherlandLive && (
          <button
            type="button"
            onClick={onOpenMotherlandLive}
            data-testid="menu-motherland-live-btn"
            className="col-span-2 ml-glass rounded-2xl p-3.5 flex items-center justify-between text-left hover:border-rose-500/40 transition-all"
          >
            <div className="flex items-center gap-3">
              <MotherlandLiveIcon className="w-5 h-5" />
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Motherland live
                </p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  Live TV Channels across Bangladesh, Cartoon, India &amp; Pakistan
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          </button>
        )}

        {onOpenWatchHistory && (
          <button
            type="button"
            onClick={currentUser ? onOpenWatchHistory : onOpenAuth}
            className="col-span-2 ml-glass rounded-2xl p-3.5 flex items-center justify-between text-left hover:border-[var(--accent-primary-border)] transition-all"
          >
            <div className="flex items-center gap-3">
              <History className="w-5 h-5 text-[var(--accent-primary)]" />
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">Watch History</p>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  Revisit videos hidden from discovery for 7 days
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          </button>
        )}
      </div>

      {/* 5. Apps & API Settings List */}
      <div className="ml-glass rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
        <button
          type="button"
          onClick={onOpenSocialApps}
          data-testid="menu-marketplace-btn"
          className="w-full p-4 flex items-center justify-between text-left hover:bg-[var(--bg-surface-alt)] transition-colors min-h-[56px]"
        >
          <div className="flex items-center gap-3">
            <Compass className="w-5 h-5 text-[var(--accent-primary)]" />
            <div>
              <p className="text-sm font-bold text-[var(--text-primary)]">Marketplace · Social Apps</p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                YouTube, Facebook, TikTok, Instagram
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          onClick={onOpenPlatformHub}
          className="w-full p-4 flex items-center justify-between text-left hover:bg-[var(--bg-surface-alt)] transition-colors min-h-[56px]"
        >
          <div className="flex items-center gap-3">
            <SlidersHorizontal className="w-5 h-5 text-[var(--accent-gold)]" />
            <div>
              <p className="text-sm font-bold text-[var(--text-primary)]">YouTube API &amp; Platform Hub</p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {youtubeKeyConnected ? 'YouTube Data API connected' : 'Configure YouTube Data API key'}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
        </button>

        {onOpenServerManagement && (
          <button
            type="button"
            onClick={onOpenServerManagement}
            data-testid="menu-server-management-btn"
            className="w-full p-4 flex items-center justify-between text-left hover:bg-[var(--bg-surface-alt)] transition-colors min-h-[56px]"
          >
            <div className="flex items-center gap-3">
              <Server className="w-5 h-5 text-[var(--accent-primary)]" />
              <div>
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  {currentUser?.role === 'owner' ? 'Multi-Server Registry & Config Chat' : 'Server Infrastructure Status'}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {currentUser?.role === 'owner'
                    ? 'Primary server routing, health checks, Dream World & Owner chat'
                    : 'View active server health & Dream World status'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenAuth}
          className="w-full p-4 flex items-center justify-between text-left hover:bg-[var(--bg-surface-alt)] transition-colors min-h-[56px]"
        >
          <div className="flex items-center gap-3">
            <UserPlus className="w-5 h-5 text-[var(--accent-primary)]" />
            <div>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {currentUser ? 'Switch or Add Account' : 'Sign In / Create Account'}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {currentUser ? `Signed in as @${currentUser.username}` : 'Register with email or username'}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
        </button>
      </div>

      {/* 6. Sign Out */}
      {currentUser && (
        <button
          type="button"
          onClick={onLogout}
          className="w-full min-h-[48px] py-3 rounded-2xl bg-[var(--danger-soft)] hover:opacity-90 border border-[var(--danger)]/30 text-[var(--danger)] text-sm font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Log Out</span>
        </button>
      )}

      {/* 7. Helper BD — Universal Social Media Video Search & Watermark-Free Downloader (Very Bottom) */}
      <HelperBdDownloader />
    </div>
  );
};
