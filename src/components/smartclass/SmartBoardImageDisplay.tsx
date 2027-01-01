import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Maximize2, Minimize2, X } from 'lucide-react';
import type { ImageOverlayPayload } from '../../smartclass/types';
import { isMotherlandServerAvailable } from '../../services/offlineVideoEngine';

interface ImageHit {
  id: string;
  url: string;
  thumbnail?: string;
  title: string;
}

interface SmartBoardImageDisplayProps {
  payload: ImageOverlayPayload;
  onClose: () => void;
}

export const SmartBoardImageDisplay: React.FC<SmartBoardImageDisplayProps> = ({ payload, onClose }) => {
  const [images, setImages] = useState<ImageHit[]>([]);
  const [idx, setIdx] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [sizeMode, setSizeMode] = useState<'small' | 'medium' | 'large'>('medium');
  const [alignPos, setAlignPos] = useState<'center' | 'left' | 'right' | 'top' | 'bottom'>('center');
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const q = (payload.query || '').trim();
    if (!q || payload.action === 'move' || payload.action === 'resize' || payload.action === 'next' || payload.action === 'prev') {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFailedIds({});
    void (async () => {
      try {
        let list: ImageHit[] = [];
        try {
          const r = await fetch('/api/images/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: q }),
          });
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (r.ok && ct.includes('application/json')) {
            const json = await r.json();
            list = Array.isArray(json?.images) ? json.images : [];
          }
        } catch {
          // fallback below
        }
        if (list.length === 0) {
          const wikiRes = await fetch(
            `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
              q
            )}&gsrlimit=10&prop=imageinfo&iiprop=url|mime&iiurlwidth=800&format=json&origin=*`
          ).catch(() => null);
          if (wikiRes?.ok) {
            const wJson = await wikiRes.json().catch(() => null);
            const pages = Object.values((wJson?.query?.pages || {}) as Record<string, any>);
            list = pages
              .map((p: any) => {
                const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
                const url = String(info?.thumburl || info?.url || '').trim();
                const mime = String(info?.mime || '');
                if (!url || (mime && !mime.startsWith('image/'))) return null;
                return {
                  id: `wiki_${p.pageid || Math.random()}`,
                  url,
                  thumbnail: String(info?.thumburl || url),
                  title: String(p.title || q).replace(/^File:/i, '').replace(/\.[^.]+$/, ''),
                };
              })
              .filter(Boolean) as ImageHit[];
          }
        }
        if (cancelled) return;
        setImages(list);
        setIdx(0);
      } catch {
        // ignore
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [payload.query, payload.action]);

  useEffect(() => {
    if (payload.action === 'next') setIdx((i) => (images.length ? (i + 1) % images.length : 0));
    if (payload.action === 'prev') setIdx((i) => (images.length ? (i - 1 + images.length) % images.length : 0));
    if (payload.position) setAlignPos(payload.position);
    if (payload.size) {
      if (payload.size === 'smaller' || payload.size === 'small') setSizeMode('small');
      else if (payload.size === 'larger' || payload.size === 'large') setSizeMode('large');
      else setSizeMode('medium');
    }
    if (typeof payload.deltaX === 'number' || typeof payload.deltaY === 'number') {
      setOffset((o) => ({
        x: Math.max(-160, Math.min(160, o.x + (payload.deltaX || 0))),
        y: Math.max(-120, Math.min(120, o.y + (payload.deltaY || 0))),
      }));
    }
  }, [payload, images.length]);

  const active = images[idx] || null;
  const maxWidthClass =
    sizeMode === 'small' ? 'max-w-[340px]' : sizeMode === 'large' ? 'max-w-[820px]' : 'max-w-[560px]';
  const alignClass =
    alignPos === 'left'
      ? 'justify-start items-center pl-4'
      : alignPos === 'right'
        ? 'justify-end items-center pr-4'
        : alignPos === 'top'
          ? 'justify-center items-start pt-4'
          : alignPos === 'bottom'
            ? 'justify-center items-end pb-4'
            : 'justify-center items-center';

  const rawImgUrl = active ? (failedIds[active.id] && active.thumbnail ? active.thumbnail : active.url) : '';
  const activeSrc = !active
    ? ''
    : !isMotherlandServerAvailable() || failedIds[`proxy_${active.id}`]
      ? rawImgUrl
      : `/api/images/proxy?url=${encodeURIComponent(rawImgUrl)}${
          active.thumbnail && !failedIds[active.id] ? `&fallback=${encodeURIComponent(active.thumbnail)}` : ''
        }`;

  return (
    <div className={`w-full h-full flex ${alignClass} p-3 pointer-events-none`}>
      <div
        style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        className={`pointer-events-auto relative ${maxWidthClass} w-full bg-[#090d16]/95 border border-white/15 rounded-2xl overflow-hidden shadow-2xl transition-all duration-300`}
      >
        <div className="h-9 px-3 bg-black/50 border-b border-white/10 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-200 truncate">
            {active?.title || payload.query || 'Study Slide'}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIdx((i) => (images.length ? (i - 1 + images.length) % images.length : 0))}
              className="w-6 h-6 rounded bg-white/10 text-white flex items-center justify-center"
              aria-label="Previous image"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIdx((i) => (images.length ? (i + 1) % images.length : 0))}
              className="w-6 h-6 rounded bg-white/10 text-white flex items-center justify-center"
              aria-label="Next image"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSizeMode((s) => (s === 'large' ? 'medium' : s === 'medium' ? 'small' : 'large'))}
              className="w-6 h-6 rounded bg-white/10 text-white flex items-center justify-center"
              aria-label="Resize slide"
            >
              {sizeMode === 'large' ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-6 h-6 rounded bg-rose-600 text-white flex items-center justify-center"
              aria-label="Close slide"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="bg-black flex items-center justify-center min-h-[200px] max-h-[58vh]">
          {loading ? (
            <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
          ) : active ? (
            <img
              key={`${active.id}_${failedIds[active.id] ? 'fb' : 'main'}`}
              src={activeSrc}
              alt={active.title}
              referrerPolicy="no-referrer"
              onError={() => {
                if (!failedIds[active.id] && active.thumbnail && active.thumbnail !== active.url) {
                  setFailedIds((prev) => ({ ...prev, [active.id]: true }));
                } else if (images.length > 1 && idx < images.length - 1) {
                  setIdx((i) => i + 1);
                }
              }}
              className="w-full max-h-[56vh] object-contain"
            />
          ) : (
            <p className="text-xs text-slate-400 p-6">কোনো ছবি পাওয়া যায়নি</p>
          )}
        </div>
      </div>
    </div>
  );
};
