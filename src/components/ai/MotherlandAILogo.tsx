import React from 'react';

interface MotherlandAILogoProps {
  onClick: () => void;
}

/**
 * Ultra-compact, icon-only floating MOTHERLAND AI emblem positioned above MENU.
 * Intentionally minimal and unobtrusive so underlying videos remain unobstructed.
 */
export const MotherlandAILogo: React.FC<MotherlandAILogoProps> = ({ onClick }) => {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="motherland-ai-floating-btn"
      aria-label="Open MOTHERLAND Master AI"
      title="MOTHERLAND AI"
      className="fixed bottom-[calc(max(0.45rem,env(safe-area-inset-bottom))+60px)] right-1.5 sm:right-3 z-[45] w-10 h-10 flex items-center justify-center bg-transparent select-none touch-manipulation group focus-visible:outline-none"
    >
      <span className="w-7 h-7 rounded-full bg-[#090D16]/70 backdrop-blur-md border border-amber-300/35 shadow-[0_4px_14px_rgba(0,0,0,0.45)] group-hover:border-amber-300/80 group-hover:bg-[#090D16]/95 group-active:scale-90 transition-all duration-150 flex items-center justify-center opacity-80 group-hover:opacity-100">
        <svg
          viewBox="0 0 32 32"
          className="w-4 h-4 transition-transform duration-200 group-hover:scale-110"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="mlMasterOrb" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FDE68A" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#EF4444" />
            </linearGradient>
            <linearGradient id="mlMasterRing" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#34D399" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
          </defs>
          {/* Sculpted orbital crescent */}
          <path
            d="M16 3.5A12.5 12.5 0 1 1 5.2 22.3"
            fill="none"
            stroke="url(#mlMasterRing)"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          {/* Inner Sovereign Diamond Star */}
          <path
            d="M16 6.5L18.4 13.6L25.5 16L18.4 18.4L16 25.5L13.6 18.4L6.5 16L13.6 13.6Z"
            fill="url(#mlMasterOrb)"
          />
          <circle cx="16" cy="16" r="1.9" fill="#090D16" />
        </svg>
      </span>
    </button>
  );
};
