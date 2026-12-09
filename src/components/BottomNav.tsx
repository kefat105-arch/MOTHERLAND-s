import React from 'react';
import { Home, Flame, Plus, PlaySquare, Menu, BookOpen, Clapperboard } from 'lucide-react';

export type NavTab =
  | 'home'
  | 'shorts'
  | 'books'
  | 'create'
  | 'movies'
  | 'video'
  | 'menu'
  | 'profile'
  | 'youtube'
  | 'motherland_live'
  | 'games';

interface BottomNavProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  onOpenCreate: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onTabChange,
  onOpenCreate,
}) => {
  const itemClass = (isActive: boolean) =>
    `min-w-0 w-full min-h-[48px] flex flex-col items-center justify-center py-1 px-0.5 rounded-xl transition-colors touch-manipulation select-none ${
      isActive
        ? 'text-[var(--accent-primary)] font-bold'
        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
    }`;

  return (
    <nav
      aria-label="Primary bottom navigation"
      data-testid="bottom-nav"
      className="fixed bottom-0 left-0 right-0 w-full max-w-[100vw] overflow-hidden z-40 bg-[var(--bg-glass)] backdrop-blur-xl border-t border-[var(--border-subtle)] px-0.5 sm:px-2 pt-1 pb-[max(0.4rem,env(safe-area-inset-bottom))] transition-colors"
    >
      <div className="w-full max-w-2xl mx-auto grid grid-cols-7 items-center gap-0.5">
        {/* 1. HOME */}
        <button
          type="button"
          data-testid="nav-home-btn"
          onClick={() => onTabChange('home')}
          className={itemClass(activeTab === 'home')}
        >
          <Home className={`w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0 ${activeTab === 'home' ? 'stroke-[2.5px]' : 'stroke-[1.75px]'}`} />
          <span className="text-[8.5px] sm:text-[9.5px] leading-tight tracking-tight mt-0.5 truncate max-w-full">
            HOME
          </span>
        </button>

        {/* 2. SMALL VIDEO */}
        <button
          type="button"
          data-testid="nav-small-btn"
          onClick={() => onTabChange('shorts')}
          className={itemClass(activeTab === 'shorts')}
          aria-label="Small Video"
        >
          <Flame className={`w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0 ${activeTab === 'shorts' ? 'stroke-[2.5px]' : 'stroke-[1.75px]'}`} />
          <span className="text-[8.5px] sm:text-[9.5px] leading-tight tracking-tight mt-0.5 truncate max-w-full">
            SMALL
          </span>
        </button>

        {/* 3. BOOKS (Left of +) */}
        <button
          type="button"
          data-testid="nav-books-btn"
          onClick={() => onTabChange('books')}
          className={itemClass(activeTab === 'books')}
          aria-label="Books and Education"
        >
          <BookOpen className={`w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0 ${activeTab === 'books' ? 'stroke-[2.5px]' : 'stroke-[1.75px]'}`} />
          <span className="text-[8.5px] sm:text-[9.5px] leading-tight tracking-tight mt-0.5 truncate max-w-full">
            BOOKS
          </span>
        </button>

        {/* 4. CREATE (+) */}
        <button
          type="button"
          data-testid="nav-create-btn"
          onClick={onOpenCreate}
          className="min-w-0 w-full min-h-[48px] flex flex-col items-center justify-center py-0.5 touch-manipulation select-none"
          title="Create Post, Story, Upload Video, Create Small Video"
        >
          <span className="w-8 h-8 sm:w-10 sm:h-10 rounded-2xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-contrast)] border border-[var(--accent-gold-border)] flex items-center justify-center shadow-sm active:scale-95 transition-all shrink-0">
            <Plus className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.75px]" />
          </span>
          <span className="text-[8.5px] sm:text-[9px] font-bold text-[var(--accent-primary)] leading-tight tracking-tight mt-0.5 truncate max-w-full">
            CREATE
          </span>
        </button>

        {/* 5. MOVIES (Opposite / Right of +) */}
        <button
          type="button"
          data-testid="nav-movies-btn"
          onClick={() => onTabChange('movies')}
          className={itemClass(activeTab === 'movies')}
          aria-label="Movies and Drama"
        >
          <Clapperboard className={`w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0 ${activeTab === 'movies' ? 'stroke-[2.5px]' : 'stroke-[1.75px]'}`} />
          <span className="text-[8.5px] sm:text-[9.5px] leading-tight tracking-tight mt-0.5 truncate max-w-full">
            MOVIES
          </span>
        </button>

        {/* 6. VIDEO */}
        <button
          type="button"
          data-testid="nav-video-btn"
          onClick={() => onTabChange('video')}
          className={itemClass(activeTab === 'video')}
        >
          <PlaySquare className={`w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0 ${activeTab === 'video' ? 'stroke-[2.5px]' : 'stroke-[1.75px]'}`} />
          <span className="text-[8.5px] sm:text-[9.5px] leading-tight tracking-tight mt-0.5 truncate max-w-full">
            VIDEO
          </span>
        </button>

        {/* 7. MENU */}
        <button
          type="button"
          data-testid="nav-menu-btn"
          onClick={() => onTabChange('menu')}
          className={itemClass(activeTab === 'menu' || activeTab === 'profile')}
        >
          <Menu className={`w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0 ${activeTab === 'menu' || activeTab === 'profile' ? 'stroke-[2.5px]' : 'stroke-[1.75px]'}`} />
          <span className="text-[8.5px] sm:text-[9.5px] leading-tight tracking-tight mt-0.5 truncate max-w-full">
            MENU
          </span>
        </button>
      </div>
    </nav>
  );
};
