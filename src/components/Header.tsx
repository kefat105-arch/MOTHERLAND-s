import React, { useEffect, useRef, useState } from 'react';
import { Bell, Search, Crown, UserCheck } from 'lucide-react';
import type { UserProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { WaveLogo } from './wave/WaveLogo';
import { MotherlandLogo } from './layout/MotherlandLogo';
import { MotherlandLiveIcon } from './live/MotherlandLiveIcon';
import {
  PLATFORM_LAUNCH_ORDER,
  PlatformBrandIcon,
  UnifiedPlatformLauncherIcon,
  type PlatformAppId,
} from './platforms/PlatformBrandIcons';

interface HeaderProps {
  currentUser: UserProfile | null;
  unreadNotifications: number;
  unreadMessages: number;
  activePlatform?: PlatformAppId | null;
  isMotherlandLiveActive?: boolean;
  onOpenNotifications: () => void;
  onOpenMessages: () => void;
  onOpenSearch: () => void;
  onOpenProfile: () => void;
  onOpenAuth: () => void;
  onSelectPlatform: (platform: PlatformAppId) => void;
  onOpenMotherlandLive?: () => void;
  onLogoClick: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  unreadNotifications,
  unreadMessages,
  activePlatform = null,
  isMotherlandLiveActive = false,
  onOpenNotifications,
  onOpenMessages,
  onOpenSearch,
  onOpenProfile,
  onOpenAuth,
  onSelectPlatform,
  onOpenMotherlandLive,
  onLogoClick,
}) => {
  const [launcherOpen, setLauncherOpen] = useState(false);
  const launcherWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!launcherOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (launcherWrapRef.current && !launcherWrapRef.current.contains(e.target as Node)) {
        setLauncherOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLauncherOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [launcherOpen]);

  return (
    <header
      data-testid="app-header"
      className="sticky top-0 z-40 w-full max-w-[100vw] overflow-visible bg-[var(--bg-glass)] backdrop-blur-md border-b border-amber-500/20 px-1.5 min-[375px]:px-2.5 sm:px-4 py-1.5 transition-colors shadow-[0_6px_22px_rgba(15,23,42,0.08)]"
    >
      <div className="w-full max-w-6xl mx-auto flex items-center justify-between gap-1 sm:gap-2 min-w-0">
        {/* MOTHERLAND Logo + Always-Visible Bespoke MOTHERLAND Wordmark */}
        <button
          type="button"
          onClick={() => {
            setLauncherOpen(false);
            onLogoClick();
          }}
          data-testid="header-brand-btn"
          className="flex items-center text-left min-h-[38px] sm:min-h-[44px] focus:outline-none group min-w-0 shrink"
          aria-label="MOTHERLAND Home"
        >
          <MotherlandLogo
            showText={true}
            className="gap-1.5 sm:gap-2.5"
            iconClassName="w-[28px] h-[28px] min-[375px]:w-[32px] min-[375px]:h-[32px] sm:w-[36px] sm:h-[36px]"
          />
        </button>

        {/* Action Controls */}
        <div className="flex items-center gap-[3px] min-[375px]:gap-1 sm:gap-2 shrink-0">
          {/* Motherland live (Live TV, Movies & Drama) Quick Entry */}
          {onOpenMotherlandLive && (
            <button
              type="button"
              onClick={() => {
                setLauncherOpen(false);
                onOpenMotherlandLive();
              }}
              data-testid="header-motherland-live-btn"
              title="Motherland live — Live TV"
              aria-label="Motherland live"
              className={`h-7 min-[375px]:h-8 sm:h-10 px-1.5 min-[375px]:px-2 sm:px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isMotherlandLiveActive
                  ? 'bg-rose-600 text-white border border-amber-300/60 shadow-sm'
                  : 'ml-glass-icon text-[var(--text-primary)]'
              }`}
            >
              <MotherlandLiveIcon
                className="w-4 h-4 min-[375px]:w-[17px] min-[375px]:h-[17px]"
                active={isMotherlandLiveActive}
              />
              <span className="hidden md:inline">Live TV</span>
            </button>
          )}

          {/* Always-Accessible Universal Search */}
          <button
            type="button"
            onClick={() => {
              setLauncherOpen(false);
              onOpenSearch();
            }}
            data-testid="header-search-btn"
            className="w-7 h-7 min-[375px]:w-8 min-[375px]:h-8 sm:w-10 sm:h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-primary)] shrink-0 cursor-pointer"
            title="Search videos, small videos, and creators"
            aria-label="Search"
          >
            <Search className="w-3.5 h-3.5 min-[375px]:w-4 min-[375px]:h-4 sm:w-4.5 sm:h-4.5" />
          </button>

          {/* MOTHERLAND Messenger */}
          <button
            type="button"
            onClick={() => {
              setLauncherOpen(false);
              if (currentUser) onOpenMessages();
              else onOpenAuth();
            }}
            className="relative w-7 h-7 min-[375px]:w-8 min-[375px]:h-8 sm:w-10 sm:h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-primary)] shrink-0 cursor-pointer"
            title="MOTHERLAND Messenger & Friends"
            aria-label="MOTHERLAND Messenger"
            data-testid="header-wave-btn"
          >
            <WaveLogo size={18} />
            {currentUser && unreadMessages > 0 && (
              <span
                data-testid="unread-messages-badge"
                className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 bg-[var(--accent-gold)] text-[#13161C] text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums"
              >
                {unreadMessages > 99 ? '99+' : unreadMessages}
              </span>
            )}
          </button>

          {/* Notifications */}
          <button
            type="button"
            onClick={() => {
              setLauncherOpen(false);
              if (currentUser) onOpenNotifications();
              else onOpenAuth();
            }}
            className="relative w-7 h-7 min-[375px]:w-8 min-[375px]:h-8 sm:w-10 sm:h-10 rounded-xl ml-glass-icon flex items-center justify-center text-[var(--text-primary)] shrink-0 cursor-pointer"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="w-3.5 h-3.5 min-[375px]:w-4 min-[375px]:h-4 sm:w-4.5 sm:h-4.5" />
            {currentUser && unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 bg-[var(--accent-primary)] text-[var(--accent-primary-contrast)] text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </button>

          {/* Composite 6-Platform Launcher Icon + Slim Vertical Drop-Down Rail */}
          <div ref={launcherWrapRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setLauncherOpen((prev) => !prev)}
              data-testid="header-platforms-launcher-btn"
              title="Open Platforms (Motherland, YouTube, Bilibili, TikTok, Instagram, Facebook)"
              aria-label="Open Platforms Switcher"
              aria-expanded={launcherOpen}
              className={`w-9 h-10 min-[375px]:w-10 min-[375px]:h-11 sm:w-11 sm:h-12 p-0.5 rounded-xl flex items-center justify-center transition-all active:scale-95 shrink-0 cursor-pointer ${
                launcherOpen || activePlatform
                  ? 'ml-glass-icon ring-1 ring-[var(--accent-primary)] shadow-md'
                  : 'ml-glass-icon'
              }`}
            >
              <UnifiedPlatformLauncherIcon className="w-full h-full" />
            </button>

            {launcherOpen && (
              <div
                data-testid="platform-launcher-rail"
                role="menu"
                aria-label="Platform selector"
                className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-[54px] py-2 px-1.5 rounded-2xl ml-glass-elevated shadow-2xl flex flex-col items-center gap-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150"
              >
                {PLATFORM_LAUNCH_ORDER.map((item) => {
                  const isActive = activePlatform === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-testid={`platform-rail-item-${item.id}`}
                      onClick={() => {
                        setLauncherOpen(false);
                        onSelectPlatform(item.id);
                      }}
                      title={item.label}
                      aria-label={item.label}
                      className={`w-11 h-11 rounded-xl p-1.5 flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                        isActive
                          ? 'ml-glass-icon ring-2 ring-[var(--accent-primary)] shadow-sm'
                          : 'hover:bg-[var(--bg-surface-alt)]'
                      }`}
                    >
                      <PlatformBrandIcon platform={item.id} className="w-8 h-8 rounded-lg shadow-sm" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* PWA Install Button */}
          <div className="hidden md:block">
            <PWAInstallButton variant="header" />
          </div>

          {/* Profile Shortcut OR Guest Sign In */}
          {currentUser ? (
            <button
              type="button"
              onClick={() => {
                setLauncherOpen(false);
                onOpenProfile();
              }}
              data-testid="header-profile-btn"
              className="relative w-7 h-7 min-[375px]:w-8 min-[375px]:h-8 sm:w-10 sm:h-10 rounded-xl overflow-hidden ml-glass-icon hover:ring-2 hover:ring-[var(--accent-primary)] transition-all flex items-center justify-center shrink-0 cursor-pointer"
              title={`${currentUser.displayName} — Profile`}
              aria-label="Profile"
            >
              {currentUser.avatar ? (
                <img src={currentUser.avatar} alt={currentUser.displayName} className="w-full h-full object-cover" />
              ) : (
                <UserCheck className="w-4 h-4 text-[var(--accent-primary)]" />
              )}
              {currentUser.role === 'owner' && (
                <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-[var(--accent-gold)] rounded-full flex items-center justify-center border border-[var(--bg-canvas)]">
                  <Crown className="w-2 h-2 text-[#13161C]" />
                </span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setLauncherOpen(false);
                onOpenAuth();
              }}
              data-testid="header-signin-btn"
              className="min-h-[30px] min-[375px]:min-h-[34px] sm:min-h-[40px] px-2 min-[375px]:px-2.5 sm:px-3.5 py-1 sm:py-1.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] text-[10px] min-[375px]:text-[11px] sm:text-xs font-bold shadow-sm whitespace-nowrap transition-colors shrink-0"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
