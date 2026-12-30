import React from 'react';
import { AI_PROVIDERS, type AIProviderId } from '../../services/ai/aiProvidersRegistry';

export const AIProviderIcon: React.FC<{ providerId: AIProviderId; size?: 'sm' | 'md' }> = ({
  providerId,
  size = 'sm',
}) => {
  const dim = size === 'md' ? 'w-9 h-9' : 'w-7 h-7';
  const svgDim = size === 'md' ? 'w-5 h-5' : 'w-4 h-4';
  const cfg = AI_PROVIDERS.find((p) => p.id === providerId) || AI_PROVIDERS[0];

  return (
    <span
      className={`${dim} rounded-xl bg-gradient-to-br ${cfg.badgeBg} border border-white/20 flex items-center justify-center shrink-0 text-white shadow-sm`}
    >
      {providerId === 'motherland' ? (
        <svg viewBox="0 0 32 32" className={svgDim} fill="none">
          <path
            d="M16 3.5A12.5 12.5 0 1 1 5.2 22.3"
            stroke="#34D399"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M16 6.5L18.4 13.6L25.5 16L18.4 18.4L16 25.5L13.6 18.4L6.5 16L13.6 13.6Z"
            fill="#FDE68A"
          />
          <circle cx="16" cy="16" r="2" fill="#090D16" />
        </svg>
      ) : providerId === 'chatgpt' ? (
        <svg viewBox="0 0 24 24" className={svgDim} fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="7" />
          <path d="M12 5v14M5 12h14M7 7l10 10M17 7L7 17" strokeOpacity="0.7" />
        </svg>
      ) : providerId === 'gemini' ? (
        <svg viewBox="0 0 24 24" className={svgDim} fill="currentColor">
          <path d="M12 3C12 8.2 15.8 12 21 12C15.8 12 12 15.8 12 21C12 15.8 8.2 12 3 12C8.2 12 12 8.2 12 3Z" />
        </svg>
      ) : providerId === 'claude' ? (
        <svg viewBox="0 0 24 24" className={svgDim} fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9" strokeLinecap="round" />
        </svg>
      ) : providerId === 'deepseek' ? (
        <svg viewBox="0 0 24 24" className={svgDim} fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M12 4c5 0 8 3.5 8 8s-3 8-8 8-8-3.5-8-8 3-8 8-8z" />
          <path d="M8.5 12.5c1.5-2.5 5.5-2.5 7 0" strokeLinecap="round" />
        </svg>
      ) : providerId === 'perplexity' ? (
        <svg viewBox="0 0 24 24" className={svgDim} fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M12 3v18M5 8l7-5 7 5v8l-7 5-7-5V8z" strokeLinejoin="round" />
        </svg>
      ) : providerId === 'canva' ? (
        <svg viewBox="0 0 24 24" className={svgDim} fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M16 8a5 5 0 1 0 0 8" strokeLinecap="round" />
          <circle cx="12" cy="12" r="9" strokeOpacity="0.45" />
        </svg>
      ) : providerId === 'leonardo' ? (
        <svg viewBox="0 0 24 24" className={svgDim} fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M4 19L12 4l8 15H4z" strokeLinejoin="round" />
          <circle cx="12" cy="14" r="2.2" fill="currentColor" />
        </svg>
      ) : (
        <span className="text-[10px] font-black tracking-tight">{cfg.badgeText}</span>
      )}
    </span>
  );
};
