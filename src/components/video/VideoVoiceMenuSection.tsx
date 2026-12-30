import React, { useState } from 'react';
import { Languages, Check, ChevronDown, ChevronRight, User } from 'lucide-react';
import {
  getAllowedVoiceLanguagesForSource,
  getVideoVoiceLabel,
  unlockVideoDubbingAudio,
  useVideoDetectedSourceLang,
  useVideoVoiceGender,
  useVideoVoiceLanguage,
  type VideoVoiceLanguage,
} from '../../services/videoVoiceDubbingService';

interface VideoVoiceLanguageMenuItemProps {
  dubKey?: string | null;
  title?: string;
  description?: string;
  creatorName?: string;
  variant?: 'glass' | 'dark';
  defaultExpanded?: boolean;
  onAfterSelect?: (lang: VideoVoiceLanguage) => void;
  onDone?: () => void;
}

const LANGUAGE_META: Record<
  VideoVoiceLanguage,
  { label: string; sublabel: string }
> = {
  bn: { label: 'বাংলা', sublabel: 'বাংলা ভাষা (Bangla Voice)' },
  hi: { label: 'হিন্দি', sublabel: 'Hindi Voice' },
  original: { label: 'Original', sublabel: 'অরিজিনাল সাউন্ড (Default)' },
};

export const VideoVoiceLanguageMenuItem: React.FC<VideoVoiceLanguageMenuItemProps> = ({
  dubKey,
  title,
  description,
  creatorName,
  variant = 'glass',
  defaultExpanded = false,
  onAfterSelect,
  onDone,
}) => {
  const sourceLang = useVideoDetectedSourceLang(dubKey, { title, description, creatorName });
  const [language, setLanguage] = useVideoVoiceLanguage(dubKey, sourceLang);
  const [gender, setGender] = useVideoVoiceGender(dubKey, { title, description, creatorName });
  const [expanded, setExpanded] = useState(defaultExpanded);

  const allowedLanguages = getAllowedVoiceLanguagesForSource(sourceLang);

  const isDark = variant === 'dark';
  const rowHoverClass = isDark ? 'hover:bg-white/10' : 'hover:bg-[var(--bg-surface-alt)]';
  const textMainClass = isDark ? 'text-slate-100' : 'text-[var(--text-primary)]';
  const textSubClass = isDark ? 'text-slate-400' : 'text-[var(--text-secondary)]';
  const activeOptionClass = isDark
    ? 'bg-emerald-500/20 text-emerald-300'
    : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]';

  return (
    <div
      className={isDark ? 'border-y border-white/10 my-0.5 py-0.5' : 'border-y border-[var(--border-subtle)] my-0.5 py-0.5'}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        data-testid="video-voice-language-toggle"
        onClick={(e) => {
          e.stopPropagation();
          setExpanded((v) => !v);
        }}
        className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 ${rowHoverClass} ${textMainClass}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Languages className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-emerald-400' : 'text-[var(--accent-primary)]'}`} />
          <span className="font-semibold truncate">Language</span>
        </span>
        <span className="flex items-center gap-1 shrink-0">
          <span
            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
              language === 'original'
                ? isDark
                  ? 'bg-white/10 text-slate-300'
                  : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)]'
                : isDark
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
            }`}
          >
            {getVideoVoiceLabel(language)}
          </span>
          {expanded ? (
            <ChevronDown className={`w-3.5 h-3.5 ${textSubClass}`} />
          ) : (
            <ChevronRight className={`w-3.5 h-3.5 ${textSubClass}`} />
          )}
        </span>
      </button>

      {expanded && (
        <div className="px-1.5 pb-1.5 space-y-1">
          {allowedLanguages.map((code) => {
            const active = language === code;
            const meta = LANGUAGE_META[code];
            return (
              <button
                key={code}
                type="button"
                data-testid={`video-voice-option-${code}`}
                onClick={(e) => {
                  e.stopPropagation();
                  unlockVideoDubbingAudio();
                  setLanguage(code);
                  onAfterSelect?.(code);
                  onDone?.();
                }}
                className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                  active ? activeOptionClass : `${rowHoverClass} ${textMainClass}`
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold text-xs leading-tight">{meta.label}</div>
                  <div className={`text-[10px] leading-tight ${active ? 'opacity-85' : textSubClass}`}>
                    {meta.sublabel}
                  </div>
                </div>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}

          {language !== 'original' && (
            <div className="pt-1 mt-1 border-t border-white/10 px-1 flex items-center justify-between gap-1">
              <span className={`text-[10px] flex items-center gap-1 ${textSubClass}`}>
                <User className="w-3 h-3" />
                <span>কণ্ঠ:</span>
              </span>
              <div className="flex items-center gap-1">
                {(['male', 'female'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      unlockVideoDubbingAudio();
                      setGender(g);
                    }}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors ${
                      gender === g
                        ? activeOptionClass
                        : `${rowHoverClass} ${textSubClass}`
                    }`}
                  >
                    {g === 'male' ? 'ছেলে' : 'মেয়ে'}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface VideoDubbingSubtitleBarProps {
  text: string;
  language: VideoVoiceLanguage;
  className?: string;
}

export const VideoDubbingSubtitleBar: React.FC<VideoDubbingSubtitleBarProps> = ({
  text,
  language,
  className = 'bottom-2 inset-x-3',
}) => {
  if (!text || language === 'original') return null;

  return (
    <div
      data-testid="video-dubbing-subtitle"
      className={`absolute z-20 pointer-events-none flex justify-center ${className}`}
    >
      <div className="max-w-full px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md border border-white/15 text-white shadow-lg flex items-center gap-1.5">
        <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 shrink-0">
          {language === 'hi' ? 'हिन्दी' : 'বাংলা'}
        </span>
        <span className="text-[11px] font-medium leading-snug line-clamp-1">{text}</span>
      </div>
    </div>
  );
};
