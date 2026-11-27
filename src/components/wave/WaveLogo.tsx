import React, { useId } from 'react';

interface WaveLogoProps {
  size?: number;
  showWordmark?: boolean;
  compact?: boolean;
  className?: string;
}

/**
 * Custom MOTHERLAND Messenger emblem.
 * Keeps WaveLogo export name for seamless integration across Header, Menu, CallOverlay, and Messenger.
 */
export const WaveLogo: React.FC<WaveLogoProps> = ({
  size = 28,
  showWordmark = false,
  compact = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `mlMsgBg-${uid}`;
  const crestId = `mlMsgCrest-${uid}`;

  return (
    <span className={`inline-flex items-center gap-2 shrink-0 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0 drop-shadow-sm"
      >
        <defs>
          <linearGradient id={bgId} x1="4" y1="3" x2="36" y2="37" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#122B46" />
            <stop offset="52%" stopColor="#1D6A68" />
            <stop offset="100%" stopColor="#268F88" />
          </linearGradient>
          <linearGradient id={crestId} x1="11" y1="11" x2="29" y2="29" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5DE9D" />
            <stop offset="100%" stopColor="#C9A25B" />
          </linearGradient>
        </defs>

        {/* Rounded Crest Container */}
        <rect
          x="2"
          y="2"
          width="36"
          height="36"
          rx="11.5"
          fill={`url(#${bgId})`}
          stroke={`url(#${crestId})`}
          strokeOpacity="0.65"
          strokeWidth="1.35"
        />

        {/* Sculptural Speech Bubble Silhouette */}
        <path
          d="M20 8.8C13.3 8.8 8.2 13.45 8.2 19.3C8.2 22.45 9.75 25.25 12.25 27.15V31.55L16.55 29.18C17.65 29.46 18.8 29.62 20 29.62C26.7 29.62 31.8 24.97 31.8 19.12C31.8 13.45 26.7 8.8 20 8.8Z"
          fill="#FFFFFF"
          fillOpacity="0.96"
        />

        {/* Inner Signal / Bolt Crest */}
        <path
          d="M14.2 21.1L18.35 16.65L21.35 19.35L25.8 15.25L21.65 20.45L18.65 17.75L14.2 21.1Z"
          fill="#1B6462"
          stroke="#1B6462"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />

        {/* Gold Spark Accent */}
        <circle cx="29.4" cy="10.4" r="2.1" fill={`url(#${crestId})`} />
      </svg>
      {showWordmark && (
        <span className="inline-flex flex-col leading-none text-left">
          <span className="font-display font-bold tracking-tight text-sm text-[var(--ml-text-primary)] whitespace-nowrap">
            {compact ? 'Messenger' : 'MOTHERLAND'}
          </span>
          {!compact && (
            <span className="text-[10px] font-semibold tracking-[0.1em] uppercase text-[var(--ml-accent-teal)]">
              Messenger · Friends &amp; Calls
            </span>
          )}
        </span>
      )}
    </span>
  );
};
