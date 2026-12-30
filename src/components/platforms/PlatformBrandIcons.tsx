import React, { useId } from 'react';

export type PlatformAppId =
  | 'motherland_app'
  | 'youtube'
  | 'bilibili'
  | 'tiktok'
  | 'instagram'
  | 'facebook';

export interface PlatformMetaItem {
  id: PlatformAppId;
  label: string;
  accentColor: string;
}

export const PLATFORM_LAUNCH_ORDER: PlatformMetaItem[] = [
  { id: 'motherland_app', label: 'MOTHERLAND', accentColor: '#006A4E' },
  { id: 'youtube', label: 'YouTube', accentColor: '#FF0000' },
  { id: 'bilibili', label: 'Bilibili', accentColor: '#FB7299' },
  { id: 'tiktok', label: 'TikTok', accentColor: '#FE2C55' },
  { id: 'instagram', label: 'Instagram', accentColor: '#DD2A7B' },
  { id: 'facebook', label: 'Facebook', accentColor: '#1877F2' },
];

export const MotherlandBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#006A4E" />
    <circle cx="32" cy="30" r="16" fill="#F42A41" />
    {/* Simplified crisp Shaheed Minar silhouette */}
    <rect x="13" y="47" width="38" height="4" rx="1.5" fill="#FFFFFF" />
    <rect x="18" y="30" width="3.5" height="17" rx="1" fill="#FFFFFF" />
    <rect x="24" y="24" width="3.5" height="23" rx="1" fill="#FFFFFF" />
    <path d="M29.5 16.5H34.5L35 47H29L29.5 16.5Z" fill="#FFFFFF" />
    <path d="M27.5 19.5C30 17.5 34 17.5 36.5 19.5L35.5 22.5C33.8 21.2 30.2 21.2 28.5 22.5Z" fill="#FFFFFF" />
    <rect x="37" y="24" width="3.5" height="23" rx="1" fill="#FFFFFF" />
    <rect x="42.5" y="30" width="3.5" height="17" rx="1" fill="#FFFFFF" />
  </svg>
);

export const YouTubeBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect x="4" y="12" width="56" height="40" rx="12" fill="#FF0000" />
    <path d="M26 23.5L43 32L26 40.5V23.5Z" fill="#FFFFFF" />
  </svg>
);

export const BilibiliBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#FB7299" />
    {/* Bilibili TV antennas */}
    <path d="M21 15L27 21M43 15L37 21" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" />
    {/* TV body */}
    <rect x="13" y="21" width="38" height="28" rx="8" stroke="#FFFFFF" strokeWidth="4" fill="none" />
    {/* TV happy eyes */}
    <path d="M22 33L27 31M42 33L37 31" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
    {/* Small mouth */}
    <path d="M29 39.5C30.5 41 33.5 41 35 39.5" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
  </svg>
);

export const TikTokBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#0B0C10" />
    {/* Cyan offset */}
    <path
      d="M36 16V38.5C36 43.2 32.2 47 27.5 47C22.8 47 19 43.2 19 38.5C19 33.8 22.8 30 27.5 30C28.5 30 29.4 30.2 30.3 30.5V24.6C29.4 24.4 28.4 24.3 27.5 24.3C19.6 24.3 13.3 30.7 13.3 38.5C13.3 46.3 19.6 52.7 27.5 52.7C35.4 52.7 41.7 46.3 41.7 38.5V26.2C44.4 28.2 47.7 29.4 51.3 29.5V23.8C46.3 23.5 42.1 19.6 41.7 14.7H36V16Z"
      fill="#25F4EE"
      transform="translate(-1.6, -1.4)"
    />
    {/* Pink/Red offset */}
    <path
      d="M36 16V38.5C36 43.2 32.2 47 27.5 47C22.8 47 19 43.2 19 38.5C19 33.8 22.8 30 27.5 30C28.5 30 29.4 30.2 30.3 30.5V24.6C29.4 24.4 28.4 24.3 27.5 24.3C19.6 24.3 13.3 30.7 13.3 38.5C13.3 46.3 19.6 52.7 27.5 52.7C35.4 52.7 41.7 46.3 41.7 38.5V26.2C44.4 28.2 47.7 29.4 51.3 29.5V23.8C46.3 23.5 42.1 19.6 41.7 14.7H36V16Z"
      fill="#FE2C55"
      transform="translate(1.6, 1.4)"
    />
    {/* White core */}
    <path
      d="M36 16V38.5C36 43.2 32.2 47 27.5 47C22.8 47 19 43.2 19 38.5C19 33.8 22.8 30 27.5 30C28.5 30 29.4 30.2 30.3 30.5V24.6C29.4 24.4 28.4 24.3 27.5 24.3C19.6 24.3 13.3 30.7 13.3 38.5C13.3 46.3 19.6 52.7 27.5 52.7C35.4 52.7 41.7 46.3 41.7 38.5V26.2C44.4 28.2 47.7 29.4 51.3 29.5V23.8C46.3 23.5 42.1 19.6 41.7 14.7H36V16Z"
      fill="#FFFFFF"
    />
  </svg>
);

export const InstagramBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#FDF497" />
          <stop offset="10%" stopColor="#FD5949" />
          <stop offset="48%" stopColor="#D6249F" />
          <stop offset="92%" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradId})`} />
      <rect x="14" y="14" width="36" height="36" rx="10.5" stroke="#FFFFFF" strokeWidth="4" fill="none" />
      <circle cx="32" cy="32" r="8.5" stroke="#FFFFFF" strokeWidth="4" fill="none" />
      <circle cx="42.5" cy="21.5" r="2.6" fill="#FFFFFF" />
    </svg>
  );
};

export const FacebookBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect width="64" height="64" rx="16" fill="#1877F2" />
    <path
      d="M41.2 41L42.8 31H33.6V24.5C33.6 21.8 34.9 19.2 39.1 19.2H43.4V10.8C43.4 10.8 39.5 10.1 35.8 10.1C28.1 10.1 23 14.8 23 23.3V31H14.5V41H23V64H33.6V41H41.2Z"
      fill="#FFFFFF"
    />
  </svg>
);

export const PlatformBrandIcon: React.FC<{
  platform: PlatformAppId;
  className?: string;
}> = ({ platform, className = 'w-full h-full' }) => {
  switch (platform) {
    case 'motherland_app':
      return <MotherlandBrandIcon className={className} />;
    case 'youtube':
      return <YouTubeBrandIcon className={className} />;
    case 'bilibili':
      return <BilibiliBrandIcon className={className} />;
    case 'tiktok':
      return <TikTokBrandIcon className={className} />;
    case 'instagram':
      return <InstagramBrandIcon className={className} />;
    case 'facebook':
      return <FacebookBrandIcon className={className} />;
  }
};

/**
 * Single composite icon displaying all 6 authentic platform icons together:
 * Top-left: Motherland | Top-right: YouTube
 * Row 2: Bilibili | TikTok
 * Row 3: Instagram | Facebook
 */
export const UnifiedPlatformLauncherIcon: React.FC<{ className?: string }> = ({
  className = 'w-full h-full',
}) => (
  <div
    className={`grid grid-cols-2 grid-rows-3 gap-[2px] p-[3px] rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-strong)] shadow-inner ${className}`}
    aria-hidden="true"
  >
    <div className="w-full h-full rounded-[3px] overflow-hidden">
      <MotherlandBrandIcon className="w-full h-full" />
    </div>
    <div className="w-full h-full rounded-[3px] overflow-hidden">
      <YouTubeBrandIcon className="w-full h-full" />
    </div>
    <div className="w-full h-full rounded-[3px] overflow-hidden">
      <BilibiliBrandIcon className="w-full h-full" />
    </div>
    <div className="w-full h-full rounded-[3px] overflow-hidden">
      <TikTokBrandIcon className="w-full h-full" />
    </div>
    <div className="w-full h-full rounded-[3px] overflow-hidden">
      <InstagramBrandIcon className="w-full h-full" />
    </div>
    <div className="w-full h-full rounded-[3px] overflow-hidden">
      <FacebookBrandIcon className="w-full h-full" />
    </div>
  </div>
);
