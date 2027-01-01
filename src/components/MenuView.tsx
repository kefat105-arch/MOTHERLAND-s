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
  Globe,
  Keyboard,
  Palette,
  Sparkles,
  Clock,
  Check,
} from 'lucide-react';
import { useGlobalGlassKeyboard } from './keyboard/GlobalKeyboardProvider';
import { getKeyboardLanguageById } from '../services/keyboard/keyboardLanguages';
import {
  getAllUnifiedColorThemes,
  loadDisplayColorPrefs,
  resolveDisplayPaletteAtTime,
  saveDisplayColorPrefs,
  subscribeDisplayColorPrefs,
  UNIFIED_COLOR_PALETTES,
  type DisplayColorPreferences,
} from '../services/theme/unifiedColorSystem';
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
  syncTranslationLangWithCountry,
  useTranslationPrefs,
  getLanguageShortLabel,
  markExplicitMenuLanguagePreference,
} from '../services/translationService';
import {
  COUNTRY_OPTIONS,
  getCountryOption,
  getLocalizedTotalUsersLabel,
  getStoredUserCountry,
  normalizeCountryCode,
  setStoredUserCountry,
  subscribeUserCountryChange,
} from '../services/countryCatalog';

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
  const { openStudio, settings: keyboardSettings } = useGlobalGlassKeyboard();
  const activeKeyboardLang = getKeyboardLanguageById(keyboardSettings.activeLanguageId);
  const { isOnline, isOfflineModeActive } = useOfflineConnectivity();
  const offlineVault = useOfflineVaultState();
  const [showOfflineList, setShowOfflineList] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState<string>(() =>
    normalizeCountryCode(currentUser?.country || getStoredUserCountry())
  );
  const [countrySavedNotice, setCountrySavedNotice] = useState('');
  const [displayColorPrefs, setDisplayColorPrefs] = useState<DisplayColorPreferences>(() =>
    loadDisplayColorPrefs()
  );
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
  const [usersSummary, setUsersSummary] = useState<{
    totalUsers: number;
    countries: Array<{ code: string; name: string; flag: string; count: number }>;
  }>({ totalUsers: 0, countries: [] });
  const [showUsersDropdown, setShowUsersDropdown] = useState(false);

  useEffect(() => {
    setSelectedCountry(normalizeCountryCode(currentUser?.country || getStoredUserCountry()));
  }, [currentUser?.country]);

  useEffect(() => {
    let active = true;
    void api
      .getUsersSummary()
      .then((res) => {
        if (!active) return;
        setUsersSummary({
          totalUsers: Math.max(0, Number(res?.totalUsers || 0)),
          countries: Array.isArray(res?.countries) ? res.countries : [],
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  useEffect(() => {
    return subscribeUserCountryChange((code) => {
      setSelectedCountry(code);
    });
  }, []);

  useEffect(() => {
    return subscribeDisplayColorPrefs((prefs) => {
      setDisplayColorPrefs(prefs);
    });
  }, []);

  const allUnifiedColors = getAllUnifiedColorThemes();
  const activeManualPalette =
    UNIFIED_COLOR_PALETTES[displayColorPrefs.manualThemeId] ||
    UNIFIED_COLOR_PALETTES['smoked-obsidian'];
  const liveResolvedPalette = resolveDisplayPaletteAtTime(displayColorPrefs, Date.now());

  const handleOpenSavedOfflineItem = (item: OfflinePlayableItem) => {
    if (item.kind === 'short' && onPlayOfflineShort) {
      const shortList = offlineVault.playableItems
        .filter((x) => x.kind === 'short')
        .map((x) => ({
          ...(x.payload as ShortVideo),
          source: 'motherland' as const,
          youtubeId: undefined,
        }));
      const targetShort: ShortVideo = {
        ...(item.payload as ShortVideo),
        source: 'motherland',
        youtubeId: undefined,
      };
      onPlayOfflineShort(targetShort, shortList);
      return;
    }
    if (!onPlayOfflineVideo) return;
    if (item.kind === 'post') {
      const p = item.payload as Post;
      const mapped: LongVideo = {
        id: p.id,
        source: 'motherland',
        youtubeId: undefined,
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
    onPlayOfflineVideo({
      ...(item.payload as LongVideo),
      source: 'motherland',
      youtubeId: undefined,
    });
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
        <div className="flex items-center gap-2 relative">
          <button
            type="button"
            data-testid="menu-total-users-btn"
            onClick={() => setShowUsersDropdown((v) => !v)}
            className="h-9 px-2.5 rounded-xl ml-glass-icon border border-[var(--border-subtle)] flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--accent-primary-border)] transition-all whitespace-nowrap"
            title={getLocalizedTotalUsersLabel(translationPrefs.targetLang)}
          >
            <Users className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
            <span className="max-w-[110px] truncate">
              {getLocalizedTotalUsersLabel(translationPrefs.targetLang)}
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] tabular-nums text-[11px] font-extrabold">
              {usersSummary.totalUsers.toLocaleString()}
            </span>
            {showUsersDropdown ? (
              <ChevronUp className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
            )}
          </button>

          {showUsersDropdown && (
            <div
              data-testid="menu-total-users-dropdown"
              className="absolute right-0 top-11 z-40 w-64 max-h-72 overflow-y-auto rounded-2xl ml-glass border border-[var(--border-subtle)] shadow-2xl p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between px-1.5 pb-1.5 border-b border-[var(--border-subtle)]">
                <span className="text-[11px] font-extrabold text-[var(--text-primary)]">
                  {getLocalizedTotalUsersLabel(translationPrefs.targetLang)}
                </span>
                <span className="text-xs font-extrabold text-[var(--accent-primary)] tabular-nums">
                  {usersSummary.totalUsers.toLocaleString()}
                </span>
              </div>
              {usersSummary.countries.length === 0 ? (
                <p className="text-[11px] text-[var(--text-secondary)] px-1.5 py-2 text-center">
                  No country counts yet
                </p>
              ) : (
                usersSummary.countries.map((c) => (
                  <div
                    key={c.code}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-[var(--bg-elevated)]/60 text-xs"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 truncate font-semibold text-[var(--text-primary)]">
                      <span>{c.flag}</span>
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="font-bold text-[var(--text-secondary)] tabular-nums shrink-0">
                      {c.count.toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          <PWAInstallButton variant="menu" showAlways />
        </div>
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

      {/* 2. Unified Display Color & Keyboard Skin Switch (Manual All Colors + 5-min Gradual Auto) */}
      <div className="ml-glass rounded-2xl p-4 space-y-3">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setIsColorPickerOpen((open) => !open)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsColorPickerOpen((open) => !open);
            }
          }}
          className="flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center shrink-0 overflow-hidden border border-white/40"
              style={{
                background:
                  displayColorPrefs.mode === 'auto'
                    ? 'linear-gradient(135deg, rgba(255,255,255,0.9), rgba(56,189,248,0.65), rgba(16,185,129,0.7), rgba(245,158,11,0.75))'
                    : activeManualPalette.previewGradient,
              }}
            >
              {displayColorPrefs.mode === 'auto' ? (
                <Sparkles className="w-4 h-4 text-slate-900 drop-shadow" />
              ) : theme === 'dark' ? (
                <Moon className="w-4 h-4 text-white drop-shadow" />
              ) : (
                <Sun className="w-4 h-4 text-slate-900 drop-shadow" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                Display Color (ডিসপ্লে ও কিবোর্ড কালার)
              </p>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {displayColorPrefs.mode === 'auto'
                  ? `অটো মোড · প্রতি ${displayColorPrefs.autoIntervalMinutes} মিনিটে ধীরে ধীরে পরিবর্তন (${liveResolvedPalette.fromTheme.titleBn} → ${liveResolvedPalette.nextTheme.titleBn})`
                  : `${activeManualPalette.titleBn} · App + Keyboard`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsColorPickerOpen((open) => !open);
            }}
            data-testid="theme-toggle-btn"
            aria-expanded={isColorPickerOpen}
            aria-label="Open Display Color Selector"
            className="min-h-[42px] px-3.5 py-2 rounded-xl ml-glass-chip text-[var(--accent-primary)] text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Palette className="w-3.5 h-3.5" />
            <span>{isColorPickerOpen ? 'বন্ধ করুন' : 'কালার'}</span>
            {isColorPickerOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {isColorPickerOpen && (
          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
            {/* Two Clear Options: 1) Manual Select  2) Auto 5-min Gradual */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="display-color-mode-manual"
                onClick={() => {
                  const saved = saveDisplayColorPrefs({ mode: 'manual' });
                  setDisplayColorPrefs(saved);
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  displayColorPrefs.mode === 'manual'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] ring-1 ring-[var(--accent-primary)]/40'
                    : 'ml-glass-chip opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--text-primary)]">
                    <Palette className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                    <span>নিজে পছন্দ</span>
                  </span>
                  {displayColorPrefs.mode === 'manual' && (
                    <Check className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  )}
                </div>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  সব কালার থেকে যেকোনো একটি বেছে নিন
                </p>
              </button>

              <button
                type="button"
                data-testid="display-color-mode-auto"
                onClick={() => {
                  const saved = saveDisplayColorPrefs(
                    {
                      mode: 'auto',
                      cycleStartMs: Date.now(),
                    },
                    { syncKeyboardSkin: false }
                  );
                  setDisplayColorPrefs(saved);
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  displayColorPrefs.mode === 'auto'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] ring-1 ring-[var(--accent-primary)]/40'
                    : 'ml-glass-chip opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--text-primary)]">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                    <span>অটো (Auto)</span>
                  </span>
                  {displayColorPrefs.mode === 'auto' && (
                    <Check className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                  )}
                </div>
                <p className="text-[10px] text-[var(--text-secondary)]">
                  ৫ মিনিট পরপর ধীরে ধীরে সব কালার বদলাবে
                </p>
              </button>
            </div>

            {displayColorPrefs.mode === 'manual' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {allUnifiedColors.map((palette) => {
                  const isSelected = displayColorPrefs.manualThemeId === palette.id;
                  return (
                    <button
                      key={palette.id}
                      type="button"
                      data-testid={`display-color-swatch-${palette.id}`}
                      onClick={() => {
                        const saved = saveDisplayColorPrefs({
                          mode: 'manual',
                          manualThemeId: palette.id,
                        });
                        setDisplayColorPrefs(saved);
                        if ((palette.isDark ? 'dark' : 'light') !== theme) {
                          onToggleTheme();
                        }
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/40 bg-[var(--bg-surface-alt)]'
                          : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] hover:border-[var(--accent-primary-border)]'
                      }`}
                    >
                      <div
                        className="h-10 rounded-lg mb-2 border border-white/50 flex items-center justify-between px-2 shadow-inner"
                        style={{ background: palette.previewGradient }}
                      >
                        <span
                          className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${
                            palette.isDark
                              ? 'bg-black/40 text-white'
                              : 'bg-white/70 text-slate-900'
                          }`}
                        >
                          {palette.badgeText}
                        </span>
                        {isSelected && (
                          <span className="w-4 h-4 rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] flex items-center justify-center">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                        {palette.titleBn}
                      </p>
                      <p className="text-[10px] text-[var(--text-secondary)] truncate">
                        {palette.titleEn}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Clock className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                        ধীরে ধীরে অটো কালার পরিবর্তন চালু আছে
                      </p>
                      <p className="text-[10px] text-[var(--text-secondary)] truncate">
                        এখন: {liveResolvedPalette.fromTheme.titleBn} → পরবর্তী:{' '}
                        {liveResolvedPalette.nextTheme.titleBn}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {([5, 10] as const).map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => {
                          const saved = saveDisplayColorPrefs(
                            {
                              mode: 'auto',
                              autoIntervalMinutes: mins,
                              cycleStartMs: Date.now(),
                            },
                            { syncKeyboardSkin: false }
                          );
                          setDisplayColorPrefs(saved);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                          displayColorPrefs.autoIntervalMinutes === mins
                            ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)]'
                            : 'ml-glass-chip text-[var(--text-secondary)]'
                        }`}
                      >
                        {mins === 5 ? '৫ মিনিট' : '১০ মিনিট'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Spectrum Preview showing all display colors cycling smoothly */}
                <div className="flex items-center gap-1.5">
                  {allUnifiedColors.map((c) => {
                    const isCurrent = c.id === liveResolvedPalette.fromTheme.id;
                    const isNext = c.id === liveResolvedPalette.nextTheme.id;
                    return (
                      <div
                        key={c.id}
                        title={c.titleBn}
                        className={`flex-1 h-2.5 rounded-full transition-all border ${
                          isCurrent
                            ? 'border-[var(--accent-primary)] scale-y-125 shadow'
                            : isNext
                            ? 'border-white/70 opacity-90'
                            : 'border-white/25 opacity-60'
                        }`}
                        style={{ background: c.previewGradient }}
                      />
                    );
                  })}
                </div>
                <p className="text-[10px] text-[var(--text-muted)]">
                  অ্যাপ ডিসপ্লে ও কিবোর্ড একসাথে চোখের পলক ছাড়াই ধীরে ধীরে সব কালারে পরিবর্তিত হবে।
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2a. MOTHERLAND Glass-Skin Universal Keyboard */}
      <button
        type="button"
        data-testid="menu-glass-keyboard-btn"
        onClick={openStudio}
        className="w-full text-left ml-glass rounded-2xl p-4 flex items-center justify-between gap-3 hover:border-[var(--accent-primary-border)] transition-all cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--accent-primary)] shrink-0">
            <Keyboard className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--text-primary)] truncate">
              MOTHERLAND Glass-Skin Keyboard (কিবোর্ড)
            </p>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {activeKeyboardLang.flag} {activeKeyboardLang.nativeName} · সব দেশের ভাষা · ২২৯টি Fire ইমোজি · গ্লাস স্কিন
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold text-[var(--accent-primary)]">
            {keyboardSettings.inAppKeyboardEnabled ? 'Active' : 'Open'}
          </span>
          <ChevronRight className="w-5 h-5 text-[var(--text-muted)]" />
        </div>
      </button>

      {/* 2b. Data Saver Switch */}
      {currentUser && (
        <div className="ml-glass rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--accent-primary)] shrink-0">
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
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0 ${
              currentUser.dataSaver
                ? 'bg-[var(--accent-primary)] text-white border border-amber-300/50'
                : 'ml-glass-chip text-[var(--text-secondary)]'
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
            <div className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--accent-primary)] shrink-0">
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
              markExplicitMenuLanguagePreference();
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
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer shrink-0 ${
              translationPrefs.enabled
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] border border-amber-300/50'
                : 'ml-glass-chip text-[var(--text-secondary)]'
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
              markExplicitMenuLanguagePreference();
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

      {/* 2d. Feed Country & Region Switcher */}
      <div className="ml-glass rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl ml-glass-icon flex items-center justify-center text-lg shrink-0">
              {getCountryOption(selectedCountry).flag}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                <span>Feed Country (দেশ পরিবর্তন)</span>
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                নির্বাচিত দেশের ভিডিও ও অটো-ট্রান্সলেট ভাষা সাথে সাথে পরিবর্তিত হবে
              </p>
            </div>
          </div>
          {countrySavedNotice && (
            <span className="text-[11px] font-bold text-emerald-500 shrink-0">
              {countrySavedNotice}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <label
            htmlFor="menu-country-select"
            className="text-xs font-semibold text-[var(--text-secondary)]"
          >
            Selected Country
          </label>
          <select
            id="menu-country-select"
            data-testid="menu-country-select"
            value={selectedCountry}
            onChange={async (e) => {
              markExplicitMenuLanguagePreference();
              const nextCode = setStoredUserCountry(e.target.value);
              setSelectedCountry(nextCode);
              const syncedPrefs = syncTranslationLangWithCountry(nextCode, true);
              setCountrySavedNotice(
                `${getCountryOption(nextCode).flag} Updated · ${getLanguageShortLabel(syncedPrefs.targetLang)}`
              );
              window.setTimeout(() => setCountrySavedNotice(''), 2500);
              if (currentUser) {
                try {
                  const res = await api.updateProfile({
                    country: nextCode,
                    translationPrefs: syncedPrefs,
                  });
                  if (res?.user) onUserUpdated?.(res.user);
                } catch {
                  // Local country & translation preferences already saved
                }
              }
            }}
            className="min-h-[40px] max-w-[210px] px-3 py-1.5 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            {COUNTRY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 3. Official YouTube Account Connection Card */}
      <div className="ml-glass rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center text-red-500">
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
              className={`w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center shrink-0 ${
                isOfflineModeActive
                  ? 'text-amber-400'
                  : 'text-[var(--accent-primary)]'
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
                      : 'ml-glass-chip text-[var(--text-secondary)]'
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
            className="min-h-[36px] px-3 py-1.5 rounded-xl ml-glass-chip text-[var(--danger)] text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>সব ক্লিয়ার</span>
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

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {OFFLINE_TIER_OPTIONS.map((tier) => {
            const isSelected = offlineVault.targetPackCount === tier;
            const tierBn =
              tier === 40
                ? '৪০টি ভিডিও'
                : tier === 80
                ? '৮০টি ভিডিও'
                : tier === 180
                ? '১৮০টি ভিডিও'
                : tier === 240
                ? '২৪০টি ভিডিও'
                : tier === 400
                ? '৪০০টি ভিডিও'
                : '৫০০টি ভিডিও';
            return (
              <button
                key={tier}
                type="button"
                data-testid={`offline-pack-${tier}`}
                disabled={offlineVault.isSyncing || !isOnline}
                onClick={() => void prepareOfflinePack(tier)}
                className={`min-h-[48px] px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left transition-all cursor-pointer disabled:opacity-55 ${
                  isSelected
                    ? 'bg-[var(--accent-primary-soft)] border border-amber-400/50 text-[var(--text-primary)]'
                    : 'ml-glass-chip text-[var(--text-primary)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Download
                    className={`w-4 h-4 shrink-0 ${
                      isSelected ? 'text-[var(--accent-primary)]' : 'text-[var(--text-secondary)]'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{tierBn}</p>
                    <p className="text-[10px] text-[var(--text-secondary)] truncate">
                      {isSelected ? 'প্রস্তুত ✓' : 'অফলাইন সেভ'}
                    </p>
                  </div>
                </div>
                {isSelected && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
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
              className="w-full py-2 px-3 rounded-xl ml-glass-chip flex items-center justify-between text-xs font-bold text-[var(--text-primary)] cursor-pointer"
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
                {offlineVault.playableItems.slice(0, 60).map((item) => (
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
                          <span className="font-bold text-emerald-400">অফলাইনে প্লেযোগ্য ✓</span>
                        </div>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 shrink-0 bg-emerald-600 text-white">
                      <Play className="w-3 h-3 fill-current" />
                      <span>প্লে করুন</span>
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
          <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center mb-2">
            <Bookmark className="w-4 h-4 text-[var(--accent-primary)]" />
          </div>
          <p className="text-xs font-bold text-[var(--text-primary)]">Saved Collection</p>
          <p className="text-[10px] text-[var(--text-secondary)]">Posts &amp; saved videos</p>
        </button>

        <button
          type="button"
          onClick={onOpenFriends}
          className="ml-glass rounded-2xl p-3.5 text-left hover:border-[var(--accent-primary-border)] transition-all min-h-[78px]"
        >
          <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center mb-2">
            <Users className="w-4 h-4 text-[var(--accent-primary)]" />
          </div>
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
          <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center mb-2">
            <Bell className="w-4 h-4 text-[var(--accent-gold)]" />
          </div>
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
          <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center mb-2">
            <WaveLogo size={20} />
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
              <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center shrink-0">
                <MotherlandLiveIcon className="w-5 h-5" />
              </div>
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
              <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center shrink-0">
                <History className="w-4 h-4 text-[var(--accent-primary)]" />
              </div>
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
            <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
            <div>
              <p className="text-sm font-bold text-[var(--text-primary)]">Marketplace · Social Apps</p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                YouTube, Facebook, TikTok, Instagram
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
        </button>

        {currentUser?.role === 'owner' && (
          <button
            type="button"
            onClick={onOpenPlatformHub}
            className="w-full p-4 flex items-center justify-between text-left hover:bg-[var(--bg-surface-alt)] transition-colors min-h-[56px]"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-4 h-4 text-[var(--accent-gold)]" />
              </div>
              <div>
                <p className="text-sm font-bold text-[var(--text-primary)]">YouTube API &amp; Platform Hub</p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {youtubeKeyConnected ? 'YouTube Data API locked in Owner Vault' : 'Configure YouTube Data API key'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          </button>
        )}

        {onOpenServerManagement && currentUser?.role === 'owner' && (
          <button
            type="button"
            onClick={onOpenServerManagement}
            data-testid="menu-server-management-btn"
            className="w-full p-4 flex items-center justify-between text-left hover:bg-[var(--bg-surface-alt)] transition-colors min-h-[56px]"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center shrink-0">
                <Server className="w-4 h-4 text-[var(--accent-primary)]" />
              </div>
              <div>
                <p className="text-sm font-bold text-[var(--text-primary)]">
                  Owner Lock Vault &amp; Server Hub
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Encrypted API keys, private credentials, multi-server routing &amp; Owner chat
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
            <div className="w-9 h-9 rounded-xl ml-glass-icon flex items-center justify-center shrink-0">
              <UserPlus className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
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
