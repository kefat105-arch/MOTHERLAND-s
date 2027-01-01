import React, { useEffect, useState } from 'react';
import { History, Play, Search, Tv, X, Youtube } from 'lucide-react';
import type { YouTubeOverlayPayload } from '../../smartclass/types';
import { directYouTubeService } from '../../services/directYouTubeService';

interface VideoHit {
  id: string;
  youtubeId: string;
  title: string;
  channelTitle: string;
  thumbnail: string;
}

interface SmartBoardYouTubeDisplayProps {
  payload: YouTubeOverlayPayload;
  youtubeApiKey?: string;
  onClose: () => void;
}

export const SmartBoardYouTubeDisplay: React.FC<SmartBoardYouTubeDisplayProps> = ({
  payload,
  onClose,
}) => {
  const [mode, setMode] = useState<'clean' | 'shorts' | 'full_app'>(payload.mode || 'full_app');
  const [query, setQuery] = useState<string>(payload.query || '');
  const [videos, setVideos] = useState<VideoHit[]>([]);
  const [activeVideo, setActiveVideo] = useState<VideoHit | null>(
    payload.videoId
      ? {
          id: payload.videoId,
          youtubeId: payload.videoId,
          title: payload.query || 'YouTube Class Video',
          channelTitle: 'YouTube',
          thumbnail: `https://i.ytimg.com/vi/${payload.videoId}/hqdefault.jpg`,
        }
      : null
  );
  const [history, setHistory] = useState<VideoHit[]>([]);
  const [loading, setLoading] = useState(false);

  const runSearch = async (searchQ: string, isShortsMode = mode === 'shorts') => {
    const cleanQ = searchQ.trim() || 'science experiment explanation';
    setLoading(true);
    try {
      let mapped: VideoHit[] = [];
      try {
        const qs = new URLSearchParams({
          q: cleanQ,
          maxResults: '12',
          ...(isShortsMode ? { videoDuration: 'short' } : {}),
        });
        const res = await fetch(`/api/youtube/search?${qs.toString()}`);
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('application/json')) {
          const json = await res.json();
          const raw = Array.isArray(json?.items) ? json.items : [];
          mapped = raw
            .map((it: any) => {
              const vid = String(it?.youtubeId || it?.id || '').trim();
              if (!vid) return null;
              return {
                id: vid,
                youtubeId: vid,
                title: String(it?.title || cleanQ),
                channelTitle: String(it?.channel?.title || 'YouTube Channel'),
                thumbnail:
                  String(it?.thumbnail || '') || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              };
            })
            .filter(Boolean) as VideoHit[];
        }
      } catch {
        // fallback below
      }

      if (mapped.length === 0) {
        const directRes = await directYouTubeService.searchVideos(
          cleanQ,
          '',
          12,
          isShortsMode ? 'short' : ''
        );
        mapped = (directRes.items || [])
          .filter((it) => Boolean(it.youtubeId))
          .slice(0, 12)
          .map((it) => ({
            id: String(it.youtubeId),
            youtubeId: String(it.youtubeId),
            title: String(it.title || cleanQ),
            channelTitle: String(it.channel?.title || 'YouTube Channel'),
            thumbnail: String(it.thumbnailUrl || `https://i.ytimg.com/vi/${it.youtubeId}/hqdefault.jpg`),
          }));
      }

      setVideos(mapped);
      if (mapped.length > 0 && (!activeVideo || payload.action === 'play' || payload.action === 'shorts')) {
        setActiveVideo(mapped[0]);
        setHistory((prev) => [mapped[0], ...prev.filter((v) => v.youtubeId !== mapped[0].youtubeId)].slice(0, 12));
      }
    } catch {
      // ignore transient network failure
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (payload.mode) setMode(payload.mode);
    if (payload.videoId) {
      setActiveVideo({
        id: payload.videoId,
        youtubeId: payload.videoId,
        title: payload.query || 'YouTube Video',
        channelTitle: 'YouTube',
        thumbnail: `https://i.ytimg.com/vi/${payload.videoId}/hqdefault.jpg`,
      });
    }
    if (payload.query) {
      setQuery(payload.query);
      void runSearch(payload.query, payload.mode === 'shorts');
    } else if (!payload.videoId) {
      void runSearch('bangladesh education lecture', payload.mode === 'shorts');
    }
  }, [payload.query, payload.videoId, payload.mode, payload.action]);

  const selectVideo = (v: VideoHit) => {
    setActiveVideo(v);
    setHistory((prev) => [v, ...prev.filter((it) => it.youtubeId !== v.youtubeId)].slice(0, 12));
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#0f0f12] rounded-2xl border border-white/15 overflow-hidden shadow-2xl text-white">
      {/* Header Bar */}
      <div className="h-12 px-3 bg-[#18181b] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-7 h-7 rounded-lg bg-red-600 flex items-center justify-center">
            <Youtube className="w-4 h-4 text-white" />
          </span>
          <span className="text-xs font-extrabold hidden sm:inline">YouTube SmartBoard</span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="flex-1 max-w-md flex items-center gap-1.5"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="YouTube ভিডিও খুঁজুন..."
            className="flex-1 h-8 px-3 rounded-lg bg-white/10 border border-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-red-500"
          />
          <button
            type="submit"
            className="h-8 px-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold flex items-center gap-1 shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
        </form>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMode('clean')}
            className={`h-7 px-2 rounded-lg text-[11px] font-bold ${mode === 'clean' ? 'bg-red-600 text-white' : 'bg-white/10 text-slate-300'}`}
          >
            Player
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('shorts');
              void runSearch(query || 'science shorts', true);
            }}
            className={`h-7 px-2 rounded-lg text-[11px] font-bold ${mode === 'shorts' ? 'bg-red-600 text-white' : 'bg-white/10 text-slate-300'}`}
          >
            Shorts
          </button>
          <button
            type="button"
            onClick={() => setMode('full_app')}
            className={`h-7 px-2 rounded-lg text-[11px] font-bold hidden sm:inline-flex items-center gap-1 ${mode === 'full_app' ? 'bg-red-600 text-white' : 'bg-white/10 text-slate-300'}`}
          >
            <Tv className="w-3 h-3" />
            <span>Browse</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-rose-600 flex items-center justify-center"
            aria-label="Close YouTube"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Main Video / Shorts Player */}
        <div className={`${mode === 'clean' ? 'flex-1' : 'lg:w-3/5'} bg-black flex flex-col min-h-[200px]`}>
          <div className={`relative flex-1 flex items-center justify-center ${mode === 'shorts' ? 'py-2' : ''}`}>
            {activeVideo ? (
              <iframe
                key={activeVideo.youtubeId}
                src={`https://www.youtube.com/embed/${encodeURIComponent(activeVideo.youtubeId)}?autoplay=1&rel=0`}
                title={activeVideo.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className={
                  mode === 'shorts'
                    ? 'h-full max-h-[430px] aspect-[9/16] rounded-xl border border-white/15'
                    : 'w-full h-full border-0'
                }
              />
            ) : (
              <div className="text-xs text-slate-400 flex flex-col items-center gap-2">
                <Play className="w-8 h-8 text-red-500" />
                <span>{loading ? 'ভিডিও খোঁজা হচ্ছে...' : 'যেকোনো ভিডিও বেছে নিন'}</span>
              </div>
            )}
          </div>
          {activeVideo && (
            <div className="px-3 py-2 bg-[#16161a] border-t border-white/10">
              <p className="text-xs sm:text-sm font-bold text-white line-clamp-1">{activeVideo.title}</p>
              <p className="text-[11px] text-slate-400">{activeVideo.channelTitle}</p>
            </div>
          )}
        </div>

        {/* Full Browse Queue + Watch History */}
        {mode !== 'clean' && (
          <div className="lg:w-2/5 border-t lg:border-t-0 lg:border-l border-white/10 bg-[#121216] overflow-y-auto p-2.5 space-y-2.5">
            {history.length > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 px-1">
                <History className="w-3.5 h-3.5 text-red-400" />
                <span>সাম্প্রতিক ({history.length})</span>
              </div>
            )}
            {videos.map((v) => (
              <button
                key={v.youtubeId}
                type="button"
                onClick={() => selectVideo(v)}
                className={`w-full flex items-center gap-2.5 p-2 rounded-xl text-left transition-colors ${
                  activeVideo?.youtubeId === v.youtubeId
                    ? 'bg-red-600/20 border border-red-500/45'
                    : 'bg-white/5 hover:bg-white/10 border border-transparent'
                }`}
              >
                <img
                  src={v.thumbnail}
                  alt={v.title}
                  referrerPolicy="no-referrer"
                  className="w-24 h-14 rounded-lg object-cover shrink-0 bg-black"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white line-clamp-2">{v.title}</p>
                  <p className="text-[10px] text-slate-400 truncate mt-0.5">{v.channelTitle}</p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
