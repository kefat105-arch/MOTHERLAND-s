import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  Globe,
  Loader2,
  Maximize2,
  MessageCircle,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Send,
  Share2,
  ThumbsUp,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../../api';
import { getStoredUserCountry, subscribeUserCountryChange } from '../../services/countryCatalog';
import { isMotherlandServerAvailable } from '../../services/offlineVideoEngine';
import {
  type ServerlessLiveCountryMeta,
  normalizeLiveCountryCode,
} from '../../services/serverlessLiveTvService';
import type { UserProfile } from '../../types';
import { yieldPrewarmForActivePlayback } from '../../utils/instantVideoPreloader';
import {
  clearVideoStallRecovery,
  handleVideoStallOrWait,
  isVideoRecoveringStall,
} from '../../utils/videoStallRecovery';
import { buildYouTubeEmbedUrl } from '../../utils/youtubePlayerBridge';
import { useBackHandler, useHorizontalSwipeDismiss } from '../../hooks/useBackNavigation';

export interface LiveTvStreamSource {
  url: string;
  referrer?: string;
  userAgent?: string;
  quality?: string;
}

export interface LiveTvChannelItem {
  id: string;
  name: string;
  country: string;
  countryName?: string;
  countryFlag?: string;
  categories: string[];
  logo: string;
  streamType?: 'hls' | 'youtube_live';
  streams: LiveTvStreamSource[];
  youtubeLiveQuery?: string;
  isBangla?: boolean;
  isWestBengal?: boolean;
  isCartoon?: boolean;
}

interface LiveChannelComment {
  id: string;
  channelId: string;
  userId: string;
  authorName: string;
  authorAvatar?: string;
  text: string;
  createdAt: string;
}

interface MotherlandLiveViewProps {
  currentUser: UserProfile | null;
  onBack: () => void;
  onOpenAuth: () => void;
}

const COUNTRY_NAMES: Record<string, string> = {
  BD: 'Bangladesh',
  IN: 'India',
  PK: 'Pakistan',
  NP: 'Nepal',
  US: 'United States',
  GB: 'United Kingdom',
  SA: 'Saudi Arabia',
  AE: 'UAE',
  TR: 'Turkey',
  JP: 'Japan',
  KR: 'South Korea',
  DE: 'Germany',
  FR: 'France',
  ID: 'Indonesia',
  MY: 'Malaysia',
  CA: 'Canada',
  AU: 'Australia',
  BR: 'Brazil',
  RU: 'Russia',
  IT: 'Italy',
  ES: 'Spain',
  INTL: 'Global',
};

const GUEST_FAVS_KEY = 'motherland_live_tv_favs_v1';

function buildHlsProxySrc(stream: LiveTvStreamSource): string {
  const qs = new URLSearchParams({ url: stream.url });
  if (stream.referrer) qs.set('ref', stream.referrer);
  if (stream.userAgent) qs.set('ua', stream.userAgent);
  return `/api/motherland-live/hls-proxy?${qs.toString()}`;
}

function formatCommentTime(iso: string): string {
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  } catch {
    return '';
  }
}

const ChannelLogoBadge: React.FC<{
  logo: string;
  name: string;
  sizeClass?: string;
}> = ({ logo, name, sizeClass = 'w-14 h-14' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logo]);

  const initials = useMemo(() => {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return `${words[0][0]}${words[1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase() || 'TV';
  }, [name]);

  if (!logo || imgFailed) {
    return (
      <div
        className={`${sizeClass} rounded-xl bg-gradient-to-br from-rose-600/30 to-slate-800 border border-white/15 flex items-center justify-center text-sm font-bold text-white shrink-0 select-none`}
      >
        {initials}
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl bg-white/95 p-1.5 flex items-center justify-center overflow-hidden shrink-0 shadow-sm`}
    >
      <img
        src={logo}
        alt={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-contain"
      />
    </div>
  );
};

export const MotherlandLiveView: React.FC<MotherlandLiveViewProps> = ({
  currentUser,
  onBack,
  onOpenAuth,
}) => {
  const [channels, setChannels] = useState<LiveTvChannelItem[]>([]);
  const [countries, setCountries] = useState<ServerlessLiveCountryMeta[]>([]);

  const [selectedCountry, setSelectedCountry] = useState<string>(() =>
    normalizeLiveCountryCode(currentUser?.country || getStoredUserCountry() || 'BD')
  );
  const [bdSubRegion, setBdSubRegion] = useState<'BD' | 'WB'>('BD');
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [countryPickerSearch, setCountryPickerSearch] = useState('');
  const [browseLimit, setBrowseLimit] = useState(60);
  const [switcherLimit, setSwitcherLimit] = useState(60);

  // Default null => Clean grid of the selected country's live TV channels.
  // When user clicks any channel => jumps to top 16:9 Live TV player!
  const [activeChannel, setActiveChannel] = useState<LiveTvChannelItem | null>(null);
  const [streamIndex, setStreamIndex] = useState(0);

  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // HLS Player state
  const [isBuffering, setIsBuffering] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [qualityLevels, setQualityLevels] = useState<{ index: number; label: string }[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<number>(-1);

  // YouTube-Live 24/7 broadcast resolution state (for fallback/live news stations)
  const [ytLiveVideoId, setYtLiveVideoId] = useState<string | null>(null);
  const [ytLiveLoading, setYtLiveLoading] = useState(false);
  const [ytLiveError, setYtLiveError] = useState<string | null>(null);

  // Social state (Like, Comment, Share, Save) directly below the active running video
  const [likesCount, setLikesCount] = useState(0);
  const [isLiked, setIsLiked] = useState(false);
  const [likePending, setLikePending] = useState(false);
  const [comments, setComments] = useState<LiveChannelComment[]>([]);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentPending, setCommentPending] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const activeChannelIdRef = useRef<string | null>(null);
  const userPausedRef = useRef<boolean>(false);
  const browseLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const switcherLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const [preferDirectStream, setPreferDirectStream] = useState(false);

  const liveCommentsSwipe = useHorizontalSwipeDismiss(
    () => setShowComments(false),
    showComments
  );
  useBackHandler('live-comments-panel', showComments, () => setShowComments(false), 60);
  useBackHandler('live-active-channel', Boolean(activeChannel), () => setActiveChannel(null), 20);

  useEffect(() => {
    activeChannelIdRef.current = activeChannel?.id || null;
  }, [activeChannel?.id]);

  const handleSelectCountry = useCallback((code: string) => {
    const normalized = normalizeLiveCountryCode(code);
    setSelectedCountry(normalized);
    setBdSubRegion('BD');
    setBrowseLimit(60);
    setSwitcherLimit(60);
    setCountryPickerOpen(false);
    setCountryPickerSearch('');
  }, []);

  const handleSelectBdSubRegion = useCallback((next: 'BD' | 'WB') => {
    setBdSubRegion(next);
    setBrowseLimit(60);
    setSwitcherLimit(60);
  }, []);

  // Automatically stay synced with the app's selected country
  useEffect(() => {
    if (currentUser?.country) {
      const normalized = normalizeLiveCountryCode(currentUser.country);
      setSelectedCountry(normalized);
      if (normalized !== 'BD') {
        setBdSubRegion('BD');
      }
    }
  }, [currentUser?.country]);

  useEffect(() => {
    return subscribeUserCountryChange((nextCountry) => {
      const normalized = normalizeLiveCountryCode(nextCountry);
      setSelectedCountry(normalized);
      setBdSubRegion('BD');
      setBrowseLimit(60);
      setSwitcherLimit(60);
    });
  }, []);

  const loadChannels = useCallback(async (forceRefresh = false) => {
    setIsLoadingCatalog(true);
    setCatalogError(null);
    try {
      const res = await api.getMotherlandLiveChannels(
        forceRefresh ? { refresh: '1' } : undefined
      );
      const list = Array.isArray(res.channels) ? (res.channels as LiveTvChannelItem[]) : [];
      setChannels(list);

      if (Array.isArray(res.countries) && res.countries.length > 0) {
        setCountries(res.countries);
      } else {
        const countMap = new Map<string, { name: string; flag: string; count: number }>();
        for (const ch of list) {
          const code = normalizeLiveCountryCode(ch.country);
          const prev = countMap.get(code);
          if (prev) {
            prev.count += 1;
          } else {
            countMap.set(code, {
              name: ch.countryName || COUNTRY_NAMES[code] || code,
              flag: ch.countryFlag || '🌍',
              count: 1,
            });
          }
        }
        setCountries(
          Array.from(countMap.entries())
            .map(([code, meta]) => ({ code, name: meta.name, flag: meta.flag, count: meta.count }))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        );
      }
      // Keep activeChannel synced if user refreshes while watching, otherwise stay in Browse homepage grid
      setActiveChannel((prev) => {
        if (!prev) return null;
        return list.find((c) => c.id === prev.id) || prev;
      });
    } catch (err: any) {
      setCatalogError(err?.message || 'Could not load Live TV channel directory.');
    } finally {
      setIsLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadChannels(false);
  }, [loadChannels]);

  useEffect(() => {
    let cancelled = false;
    if (currentUser) {
      api
        .getMotherlandLivePrefs()
        .then((prefs) => {
          if (!cancelled) {
            setFavoriteIds(prefs.favorites || []);
          }
        })
        .catch(() => {});
    } else {
      try {
        const rawFav = localStorage.getItem(GUEST_FAVS_KEY);
        if (rawFav) setFavoriteIds(JSON.parse(rawFav));
      } catch {
        // ignore storage errors
      }
    }
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Load social stats (likes + comments) whenever active channel changes
  useEffect(() => {
    if (!activeChannel) return;
    let cancelled = false;
    setLikesCount(0);
    setIsLiked(false);
    setComments([]);
    setShowComments(false);
    setCommentText('');

    api
      .getMotherlandLiveChannelSocial(activeChannel.id)
      .then((social) => {
        if (cancelled) return;
        setLikesCount(Number(social.likesCount || 0));
        setIsLiked(Boolean(social.isLiked));
        setComments(Array.isArray(social.comments) ? social.comments : []);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeChannel?.id]);

  // Resolve 24/7 YouTube-Live broadcast for channels with streamType === 'youtube_live'
  const resolveYoutubeLiveChannel = useCallback(async (ch: LiveTvChannelItem) => {
    const targetId = ch.id;
    setYtLiveLoading(true);
    setYtLiveError(null);
    setYtLiveVideoId(null);
    try {
      const data = await api.resolveMotherlandYoutubeLive(targetId);
      if (activeChannelIdRef.current !== targetId) return;
      if (data?.videoId) {
        setYtLiveVideoId(data.videoId);
      } else {
        setYtLiveError(`${ch.name} live broadcast is currently unavailable.`);
      }
    } catch (err: any) {
      if (activeChannelIdRef.current !== targetId) return;
      setYtLiveError(err?.message || `${ch.name} live stream is currently offline.`);
    } finally {
      if (activeChannelIdRef.current === targetId) {
        setYtLiveLoading(false);
      }
    }
  }, []);

  // Attach HLS or YouTube Live stream to the top TV player
  useEffect(() => {
    let cancelled = false;

    if (!activeChannel) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      setYtLiveVideoId(null);
      setYtLiveError(null);
      setStreamError(null);
      return;
    }

    if (activeChannel.streamType === 'youtube_live') {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      setStreamError(null);
      setIsBuffering(false);
      setQualityLevels([]);
      void resolveYoutubeLiveChannel(activeChannel);
      return () => {
        cancelled = true;
      };
    }

    // HLS stream channel
    setYtLiveVideoId(null);
    setYtLiveError(null);
    setYtLiveLoading(false);

    const video = videoRef.current;
    if (!video) return;

    const currentStream = activeChannel.streams[streamIndex] || activeChannel.streams[0];
    if (!currentStream) {
      setStreamError('No active broadcast stream available for this channel.');
      return;
    }

    const canTryDirect = currentStream.url.startsWith('https://');
    const serverUp = isMotherlandServerAvailable();
    const usingDirect = preferDirectStream || canTryDirect || !serverUp;
    const sourceUrl = usingDirect ? currentStream.url : buildHlsProxySrc(currentStream);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setStreamError(null);
    setIsBuffering(true);
    setQualityLevels([]);
    setSelectedQuality(-1);

    const handleStreamFailure = () => {
      if (cancelled) return;
      if (!usingDirect && canTryDirect) {
        setPreferDirectStream(true);
        return;
      }
      if (streamIndex + 1 < activeChannel.streams.length) {
        setPreferDirectStream(false);
        setStreamIndex((idx) => idx + 1);
      } else {
        setIsBuffering(false);
        setIsPlaying(false);
        setStreamError(
          `${activeChannel.name} stream is currently offline or geo-blocked here. Tap another channel logo below to switch.`
        );
      }
    };

    userPausedRef.current = false;
    let retryTimer: number | null = null;

    if (Hls.isSupported()) {
      let liveRecoveryTries = 0;
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        liveSyncDurationCount: 3,
        liveMaxLatencyDurationCount: 10,
        backBufferLength: 30,
        maxBufferLength: 35,
        maxMaxBufferLength: 90,
        manifestLoadingTimeOut: 15000,
        manifestLoadingMaxRetry: 8,
        levelLoadingTimeOut: 15000,
        levelLoadingMaxRetry: 8,
        fragLoadingTimeOut: 20000,
        fragLoadingMaxRetry: 10,
      });
      hlsRef.current = hls;

      hls.loadSource(sourceUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        if (cancelled) return;
        const levels = (data.levels || []).map((lvl, idx) => ({
          index: idx,
          label: lvl.height ? `${lvl.height}p` : `Stream ${idx + 1}`,
        }));
        setQualityLevels(levels);
        setIsBuffering(false);
        video.muted = isMuted;
        video.volume = volume;
        video.play().catch((err) => {
          if (err?.name === 'NotAllowedError') {
            video.muted = true;
            setIsMuted(true);
            video.play().catch(() => {});
          }
        });
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (cancelled) return;
        if (data.fatal) {
          if (liveRecoveryTries < 8) {
            liveRecoveryTries += 1;
            const delayMs = Math.min(2500, 300 * liveRecoveryTries);
            if (retryTimer !== null) window.clearTimeout(retryTimer);
            retryTimer = window.setTimeout(() => {
              retryTimer = null;
              if (cancelled) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                hls.startLoad();
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
              } else {
                hls.startLoad();
              }
            }, delayMs);
            return;
          }
          hls.destroy();
          hlsRef.current = null;
          handleStreamFailure();
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = sourceUrl;
      video.addEventListener(
        'loadedmetadata',
        () => {
          if (cancelled) return;
          setIsBuffering(false);
          video.play().catch(() => {
            video.muted = true;
            setIsMuted(true);
            video.play().catch(() => {});
          });
        },
        { once: true }
      );
      video.addEventListener('error', handleStreamFailure, { once: true });
    } else {
      setIsBuffering(false);
      setStreamError('Live HLS playback is not supported on this browser.');
    }

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      clearVideoStallRecovery(video);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore video reset errors
      }
    };
  }, [activeChannel?.id, activeChannel?.streamType, streamIndex, preferDirectStream, resolveYoutubeLiveChannel]);

  const handleSelectChannel = useCallback(
    (ch: LiveTvChannelItem) => {
      const wasBrowsing = !activeChannelIdRef.current;
      activeChannelIdRef.current = ch.id;
      userPausedRef.current = false;
      setActiveChannel(ch);
      setStreamIndex(0);
      setPreferDirectStream(false);
      setStreamError(null);
      setYtLiveError(null);
      setIsPlaying(false);

      if (currentUser) {
        api.recordMotherlandLiveRecent(ch.id).catch(() => {});
      }

      if (wasBrowsing && typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [currentUser]
  );

  const handleToggleLike = async () => {
    if (!activeChannel) return;
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    if (likePending) return;
    setLikePending(true);
    try {
      const res = await api.toggleMotherlandLiveLike(activeChannel.id);
      setLikesCount(res.likesCount);
      setIsLiked(res.isLiked);
    } catch {
      // ignore
    } finally {
      setLikePending(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChannel) return;
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    const trimmed = commentText.trim();
    if (!trimmed || commentPending) return;
    setCommentPending(true);
    try {
      const res = await api.addMotherlandLiveComment(activeChannel.id, trimmed);
      if (Array.isArray(res.comments)) {
        setComments(res.comments);
      }
      setCommentText('');
      setShowComments(true);
    } catch {
      // ignore
    } finally {
      setCommentPending(false);
    }
  };

  const handleShareChannel = async () => {
    if (!activeChannel) return;
    const shareUrl = `${window.location.origin}/?live=${encodeURIComponent(activeChannel.id)}`;
    const shareTitle = `${activeChannel.name} — Motherland live`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: `Watch ${activeChannel.name} Live on Motherland live`,
          url: shareUrl,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleToggleFavorite = async (channelId: string) => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    try {
      const res = await api.toggleMotherlandLiveFavorite(channelId);
      setFavoriteIds(res.favorites || []);
    } catch {
      // ignore
    }
  };

  const handleTogglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      userPausedRef.current = false;
      video.play().catch(() => {});
    } else {
      userPausedRef.current = true;
      video.pause();
    }
  };

  const handleToggleMute = () => {
    const video = videoRef.current;
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (video) video.muted = nextMuted;
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      if (val > 0 && isMuted) {
        videoRef.current.muted = false;
        setIsMuted(false);
      }
    }
  };

  const handleQualityChange = (lvlIndex: number) => {
    setSelectedQuality(lvlIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = lvlIndex;
    }
  };

  const handleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    } else if (videoRef.current && (videoRef.current as any).webkitEnterFullscreen) {
      (videoRef.current as any).webkitEnterFullscreen();
    }
  };

  const countryMetaMap = useMemo(() => {
    const map = new Map<string, ServerlessLiveCountryMeta>();
    for (const c of countries) {
      map.set(normalizeLiveCountryCode(c.code), c);
    }
    return map;
  }, [countries]);

  const getCountryDisplay = useCallback(
    (code: string, fallbackName?: string, fallbackFlag?: string) => {
      const norm = normalizeLiveCountryCode(code);
      const found = countryMetaMap.get(norm);
      return {
        code: norm,
        name: found?.name || fallbackName || COUNTRY_NAMES[norm] || norm,
        flag: found?.flag || fallbackFlag || '🌍',
        count: found?.count || 0,
      };
    },
    [countryMetaMap]
  );

  const filteredCountriesForModal = useMemo(() => {
    const q = countryPickerSearch.trim().toLowerCase();
    const base = [...countries].sort((a, b) => {
      const aPinned = a.code === selectedCountry ? 0 : 1;
      const bPinned = b.code === selectedCountry ? 0 : 1;
      if (aPinned !== bPinned) return aPinned - bPinned;
      return b.count - a.count || a.name.localeCompare(b.name);
    });
    if (!q) return base;
    return base.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [countries, countryPickerSearch, selectedCountry]);

  const isBangladeshSelected = normalizeLiveCountryCode(selectedCountry || 'BD') === 'BD';

  const isWestBengalMatch = useCallback((ch: LiveTvChannelItem): boolean => {
    if (normalizeLiveCountryCode(ch.country) !== 'IN') return false;
    if (ch.isWestBengal) return true;
    const text = `${ch.name} ${ch.id}`;
    if (/\b(tripura|odisha|odia|assam|gujarat|marathi|uttarakhand|kalak|taas)\b/i.test(text)) {
      return false;
    }
    return /\b(bangla|bengali|kolkata|calcutta|star\s*jalsha|jalsha|sony\s*aath|aakaash\s*aath|akaash\s*aath|abp\s*ananda|24\s*ghanta|rupashi|rupasi|tara\s*tv|sangeet\s*bangla|dhoom\s*music|rongeen|r\s*plus|ctvn|zillar\s*barta|jomjomat|sristi\s*tv)\b/i.test(
      text
    );
  }, []);

  const bdSubCounts = useMemo(() => {
    if (!isBangladeshSelected) return { bd: 0, wb: 0 };
    let bd = 0;
    let wb = 0;
    for (const ch of channels) {
      if (normalizeLiveCountryCode(ch.country) === 'BD') bd += 1;
      else if (isWestBengalMatch(ch)) wb += 1;
    }
    return { bd, wb };
  }, [channels, isBangladeshSelected, isWestBengalMatch]);

  // Show ONLY the selected country's live channels cleanly without mixing other countries
  // When Bangladesh is selected, allow switching between বাংলাদেশ (BD) and পশ্চিমবাংলা (India West Bengal)
  const filteredChannels = useMemo(() => {
    const sel = normalizeLiveCountryCode(selectedCountry || 'BD');
    if (sel === 'BD' && bdSubRegion === 'WB') {
      return channels
        .filter(isWestBengalMatch)
        .sort((a, b) => a.name.localeCompare(b.name));
    }
    return channels
      .filter((ch) => normalizeLiveCountryCode(ch.country) === sel)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [channels, selectedCountry, bdSubRegion, isWestBengalMatch]);

  // Progressive infinite-scroll pagination for Browse Mode & Watch Mode switcher
  useEffect(() => {
    const target = activeChannel ? switcherLoadMoreRef.current : browseLoadMoreRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          if (activeChannel) {
            setSwitcherLimit((n) => n + 60);
          } else {
            setBrowseLimit((n) => n + 60);
          }
        }
      },
      { rootMargin: '1600px 0px' }
    );
    obs.observe(target);
    return () => obs.disconnect();
  }, [activeChannel, filteredChannels.length, browseLimit, switcherLimit]);

  const isCurrentFav = activeChannel ? favoriteIds.includes(activeChannel.id) : false;
  const activeCountryMeta = getCountryDisplay(selectedCountry);
  const activeLocationLabel =
    isBangladeshSelected && bdSubRegion === 'WB' ? 'পশ্চিমবাংলাদেশ' : activeCountryMeta.name;
  const activeLocationFlag =
    isBangladeshSelected && bdSubRegion === 'WB' ? '🇧🇩' : activeCountryMeta.flag;

  const renderBdSubRegionToggle = (compact = false) => {
    if (!isBangladeshSelected) return null;
    return (
      <div
        data-testid="live-bd-subregion-toggle"
        className={`inline-grid grid-cols-2 gap-2 ${compact ? 'w-full' : 'w-full sm:w-auto'}`}
      >
        <button
          type="button"
          onClick={() => handleSelectBdSubRegion('BD')}
          data-testid="live-bd-option-bangladesh"
          className={`${compact ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'min-h-[40px] px-4 py-2 text-xs sm:text-sm'} rounded-xl border font-bold flex items-center justify-center gap-1.5 transition-all ${
            bdSubRegion === 'BD'
              ? 'bg-emerald-600/25 border-emerald-400 text-white shadow-sm'
              : 'ml-glass-icon-dark border-white/15 text-slate-300 hover:text-white hover:border-amber-400/45'
          }`}
        >
          <span>🇧🇩</span>
          <span>বাংলাদেশ</span>
          <span className="text-[11px] opacity-80 tabular-nums">({bdSubCounts.bd})</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectBdSubRegion('WB')}
          data-testid="live-bd-option-west-bengal"
          className={`${compact ? 'min-h-[36px] px-3 py-1.5 text-xs' : 'min-h-[40px] px-4 py-2 text-xs sm:text-sm'} rounded-xl border font-bold flex items-center justify-center gap-1.5 transition-all ${
            bdSubRegion === 'WB'
              ? 'bg-rose-600/25 border-rose-400 text-white shadow-sm'
              : 'ml-glass-icon-dark border-white/15 text-slate-300 hover:text-white hover:border-amber-400/45'
          }`}
        >
          <span>🇧🇩</span>
          <span>পশ্চিমবাংলাদেশ</span>
          <span className="text-[11px] opacity-80 tabular-nums">({bdSubCounts.wb})</span>
        </button>
      </div>
    );
  };

  const renderCountryPickerModal = () => {
    if (!countryPickerOpen) return null;
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Country"
        data-testid="live-country-picker-modal"
        className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
        onClick={() => setCountryPickerOpen(false)}
      >
        <div
          className="w-full max-w-2xl max-h-[85vh] rounded-2xl bg-[#0E121A] border border-amber-400/35 shadow-2xl flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Country · {countries.length} Countries</span>
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCountryPickerOpen(false)}
              aria-label="Close country selector"
              className="w-9 h-9 rounded-xl ml-glass-icon-dark text-slate-300 hover:text-white flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3 border-b border-white/10">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={countryPickerSearch}
                onChange={(e) => setCountryPickerSearch(e.target.value)}
                placeholder="Search country..."
                className="w-full h-10 pl-10 pr-9 rounded-xl bg-[#131720] border border-white/15 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
              {countryPickerSearch && (
                <button
                  type="button"
                  onClick={() => setCountryPickerSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
            {filteredCountriesForModal.map((co) => {
              const active = normalizeLiveCountryCode(selectedCountry) === normalizeLiveCountryCode(co.code);
              return (
                <button
                  key={co.code}
                  type="button"
                  onClick={() => handleSelectCountry(co.code)}
                  data-testid={`live-modal-country-${co.code}`}
                  className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                    active
                      ? 'bg-rose-600/20 border-rose-500 text-white'
                      : 'ml-floating-tile hover:border-amber-400/50 text-slate-200'
                  }`}
                >
                  <span className="text-xl leading-none shrink-0">{co.flag}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold truncate text-white">{co.name}</p>
                    <p className="text-[10px] text-slate-400 tabular-nums">
                      {co.count.toLocaleString()} live
                    </p>
                  </div>
                </button>
              );
            })}
            {filteredCountriesForModal.length === 0 && (
              <div className="col-span-full py-10 text-center text-xs text-slate-400">
                No country matched "{countryPickerSearch}"
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderCommentsPanel = () => {
    if (!activeChannel || !showComments) return null;
    return (
      <div
        data-testid="live-comments-panel"
        {...liveCommentsSwipe.handlers}
        style={liveCommentsSwipe.style}
        className="px-3 sm:px-4 py-3 border-t border-white/10 bg-[#0B0E14] space-y-3"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-white">
            Live Comments · {activeChannel.name}
          </span>
          <button
            type="button"
            onClick={() => setShowComments(false)}
            className="text-[11px] font-semibold text-slate-400 hover:text-white"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmitComment} className="flex items-center gap-2">
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={
              currentUser
                ? `Comment on ${activeChannel.name}...`
                : 'Sign in to write a live comment...'
            }
            className="flex-1 h-10 px-3 rounded-xl bg-[#131720] border border-white/15 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500"
          />
          <button
            type="submit"
            disabled={commentPending || (!commentText.trim() && Boolean(currentUser))}
            className="min-h-[40px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{currentUser ? 'Post' : 'Sign in'}</span>
          </button>
        </form>

        {comments.length === 0 ? (
          <p className="text-xs text-slate-400 py-1">
            No comments yet on {activeChannel.name}. Be the first to share your thoughts.
          </p>
        ) : (
          <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
            {comments.map((c) => (
              <div key={c.id} className="flex items-start gap-2.5">
                {c.authorAvatar ? (
                  <img
                    src={c.authorAvatar}
                    alt={c.authorName}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover shrink-0 bg-slate-800"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-rose-600/25 border border-rose-500/30 flex items-center justify-center text-[11px] font-bold text-white shrink-0">
                    {c.authorName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-white truncate">
                      {c.authorName}
                    </span>
                    <span className="text-[10px] text-slate-500 shrink-0">
                      {formatCommentTime(c.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5 break-words">
                    {c.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // WATCH MODE: Fixed Pinned Split View so the running Top Live Video NEVER
  // scrolls away while the user scrolls & switches channels below!
  // =========================================================================
  if (activeChannel) {
    return (
      <div
        data-testid="motherland-live-view"
        className="fixed top-[57px] inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom))] md:bottom-0 z-25 bg-[#0A0C10] text-[#F8FAFC] overflow-hidden"
      >
        <div className="max-w-7xl mx-auto h-full flex flex-col lg:grid lg:grid-cols-12">
          {/* PINNED TOP / LEFT PLAYER COLUMN */}
          <div
            ref={playerContainerRef}
            data-testid="motherland-live-player-section"
            className="flex-shrink-0 lg:col-span-7 xl:col-span-8 lg:flex lg:flex-col lg:overflow-y-auto bg-[#0E121A] border-b lg:border-b-0 lg:border-r border-white/10"
          >
            {/* Compact Watch Header Bar */}
            <div className="px-3 sm:px-4 h-11 bg-[#0B0E14] border-b border-amber-400/25 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveChannel(null)}
                data-testid="motherland-live-back-btn"
                className="min-h-[34px] px-2.5 rounded-lg ml-glass-icon-dark text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-rose-400" />
                <span>All Channels</span>
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-white truncate">
                  {activeChannel.name}
                </span>
              </div>

              <button
                type="button"
                onClick={() => loadChannels(true)}
                disabled={isLoadingCatalog}
                aria-label="Refresh channels"
                className="w-8 h-8 rounded-lg ml-glass-icon-dark text-slate-300 hover:text-white flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCatalog ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Pinned 16:9 Live TV Viewport */}
            <div className="relative w-full aspect-video max-h-[32vh] sm:max-h-[40vh] lg:max-h-[58vh] bg-black overflow-hidden shrink-0">
              {activeChannel.streamType === 'youtube_live' ? (
                <>
                  {ytLiveVideoId ? (
                    <iframe
                      key={ytLiveVideoId}
                      src={buildYouTubeEmbedUrl(ytLiveVideoId, {
                        autoplay: true,
                        controls: true,
                        mute: false,
                      })}
                      title={`${activeChannel.name} Live TV`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                      allowFullScreen
                      className="w-full h-full border-0"
                    />
                  ) : null}

                  {ytLiveLoading && (
                    <div className="absolute inset-0 bg-black/75 flex items-center justify-center pointer-events-none">
                      <Loader2 className="w-8 h-8 text-rose-500 animate-spin" />
                    </div>
                  )}

                  {ytLiveError && !ytLiveLoading && (
                    <div className="absolute inset-0 bg-[#0A0C10]/95 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                      <ChannelLogoBadge
                        logo={activeChannel.logo}
                        name={activeChannel.name}
                        sizeClass="w-12 h-12 sm:w-14 sm:h-14"
                      />
                      <div className="space-y-0.5 max-w-md">
                        <p className="text-xs sm:text-sm font-semibold text-white">{activeChannel.name}</p>
                        <p className="text-[11px] sm:text-xs text-slate-400">{ytLiveError}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => resolveYoutubeLiveChannel(activeChannel)}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                      >
                        Retry Live Broadcast
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    autoPlay
                    onPlaying={(e) => {
                      clearVideoStallRecovery(e.currentTarget);
                      userPausedRef.current = false;
                      setIsPlaying(true);
                      setIsBuffering(false);
                      setStreamError(null);
                    }}
                    onCanPlay={(e) => {
                      clearVideoStallRecovery(e.currentTarget);
                      setIsBuffering(false);
                      if (!userPausedRef.current && e.currentTarget.paused) {
                        e.currentTarget.play().catch(() => {});
                      }
                    }}
                    onTimeUpdate={(e) => {
                      clearVideoStallRecovery(e.currentTarget);
                      setIsBuffering(false);
                    }}
                    onPause={(e) => {
                      if (isVideoRecoveringStall(e.currentTarget)) return;
                      clearVideoStallRecovery(e.currentTarget);
                      if (!userPausedRef.current && !e.currentTarget.ended) {
                        handleVideoStallOrWait(e.currentTarget, {
                          isExpectedPlaying: () => !userPausedRef.current,
                        });
                        return;
                      }
                      setIsPlaying(false);
                    }}
                    onWaiting={(e) => {
                      yieldPrewarmForActivePlayback(2500);
                      handleVideoStallOrWait(e.currentTarget, {
                        isExpectedPlaying: () => !userPausedRef.current,
                      });
                    }}
                    onStalled={(e) => {
                      yieldPrewarmForActivePlayback(2500);
                      handleVideoStallOrWait(e.currentTarget, {
                        isExpectedPlaying: () => !userPausedRef.current,
                      });
                    }}
                    onClick={handleTogglePlayPause}
                    className="w-full h-full object-contain bg-black cursor-pointer"
                  />

                  {streamError && (
                    <div className="absolute inset-0 bg-[#0A0C10]/90 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                      <ChannelLogoBadge
                        logo={activeChannel.logo}
                        name={activeChannel.name}
                        sizeClass="w-12 h-12 sm:w-14 sm:h-14"
                      />
                      <div className="space-y-0.5 max-w-md">
                        <p className="text-xs sm:text-sm font-semibold text-white">{activeChannel.name}</p>
                        <p className="text-[11px] sm:text-xs text-slate-400">{streamError}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStreamError(null);
                          setPreferDirectStream(false);
                          setStreamIndex((i) => (i + 1) % Math.max(1, activeChannel.streams.length));
                        }}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
                      >
                        Retry Live Stream
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Top-Left LIVE Overlay */}
              <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md border border-white/10 pointer-events-none">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                  LIVE
                </span>
                <span className="text-[11px] font-semibold text-white truncate max-w-[160px] sm:max-w-xs">
                  {activeChannel.name}
                </span>
              </div>
            </div>

            {/* Channel Header + Playback Controls */}
            <div className="px-3 sm:px-4 py-2 flex items-center justify-between gap-2 border-t border-white/10 bg-[#131720] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <ChannelLogoBadge
                  logo={activeChannel.logo}
                  name={activeChannel.name}
                  sizeClass="w-9 h-9 sm:w-11 sm:h-11"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs sm:text-base font-bold text-white truncate">
                      {activeChannel.name}
                    </h2>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-400 shrink-0">
                      <Radio className="w-3 h-3" /> LIVE TV
                    </span>
                  </div>
                  <p className="text-[10px] sm:text-xs text-slate-400 truncate">
                    {activeChannel.countryFlag ? `${activeChannel.countryFlag} ` : ''}
                    {activeChannel.countryName || COUNTRY_NAMES[activeChannel.country] || activeChannel.country}
                    <span className="mx-1 text-slate-600">·</span>
                    <span className="capitalize">{activeChannel.categories.join(', ')}</span>
                  </p>
                </div>
              </div>

              {activeChannel.streamType !== 'youtube_live' && (
                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleTogglePlayPause}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-9 h-9 rounded-lg ml-glass-icon-dark text-white flex items-center justify-center transition-colors"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleMute}
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                    className="w-9 h-9 rounded-lg ml-glass-icon-dark text-white flex items-center justify-center transition-colors"
                  >
                    {isMuted ? (
                      <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    aria-label="Volume"
                    className="w-16 accent-rose-500 hidden sm:block cursor-pointer"
                  />

                  {qualityLevels.length > 1 && (
                    <select
                      value={selectedQuality}
                      onChange={(e) => handleQualityChange(Number(e.target.value))}
                      aria-label="Stream quality"
                      className="h-9 px-2 rounded-lg ml-glass-icon-dark text-[11px] font-semibold text-white focus:outline-none focus:border-rose-500"
                    >
                      <option value={-1} className="bg-[#131720]">
                        Auto
                      </option>
                      {qualityLevels.map((lvl) => (
                        <option key={lvl.index} value={lvl.index} className="bg-[#131720]">
                          {lvl.label}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={handleFullscreen}
                    aria-label="Fullscreen"
                    className="w-9 h-9 rounded-lg ml-glass-icon-dark text-white flex items-center justify-center transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* LIKE · COMMENT · SHARE · SAVE ACTION BAR DIRECTLY BELOW VIDEO */}
            <div className="px-3 sm:px-4 py-2 border-t border-amber-400/20 bg-[#0E121A] flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
              <button
                type="button"
                onClick={handleToggleLike}
                disabled={likePending}
                data-testid="live-like-btn"
                className={`min-h-[36px] sm:min-h-[40px] px-3 sm:px-4 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  isLiked
                    ? 'bg-rose-600/20 border-rose-500/50 text-rose-400'
                    : 'ml-glass-icon-dark text-slate-200'
                }`}
              >
                <ThumbsUp className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                <span>Like</span>
                <span className="tabular-nums opacity-85">{likesCount}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowComments((v) => !v)}
                data-testid="live-comment-btn"
                className={`min-h-[36px] sm:min-h-[40px] px-3 sm:px-4 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  showComments
                    ? 'bg-white text-[#0A0C10] border-white'
                    : 'ml-glass-icon-dark text-slate-200'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Comment</span>
                <span className="tabular-nums opacity-85">{comments.length}</span>
              </button>

              <button
                type="button"
                onClick={handleShareChannel}
                data-testid="live-share-btn"
                className="min-h-[36px] sm:min-h-[40px] px-3 sm:px-4 rounded-xl ml-glass-icon-dark text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                {shareCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Link Copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleToggleFavorite(activeChannel.id)}
                data-testid="live-save-btn"
                className={`min-h-[36px] sm:min-h-[40px] px-3 sm:px-4 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  isCurrentFav
                    ? 'bg-rose-600/20 border-rose-500/50 text-rose-400'
                    : 'ml-glass-icon-dark text-slate-200'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isCurrentFav ? 'fill-current' : ''}`} />
                <span>{isCurrentFav ? 'Saved' : 'Save'}</span>
              </button>
            </div>

            {/* Desktop inline comments inside left column */}
            <div className="hidden lg:block">{renderCommentsPanel()}</div>
          </div>

          {/* INDEPENDENTLY SCROLLABLE CHANNEL SWITCHER COLUMN (NEVER MOVES TOP VIDEO!) */}
          <div className="flex-1 min-h-0 overflow-y-auto lg:col-span-5 xl:col-span-4 px-3 sm:px-4 py-3 space-y-3 bg-[#0A0C10]">
            {/* Mobile inline comments inside scrollable lower area so pinned player stays compact */}
            <div className="lg:hidden">{renderCommentsPanel()}</div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setCountryPickerOpen(true)}
                data-testid="live-watch-country-btn"
                className="min-h-[34px] px-3 py-1 rounded-xl ml-glass-icon-dark border border-amber-400/40 text-xs font-bold text-white flex items-center gap-1.5 hover:border-amber-400/70 transition-colors shrink-0"
              >
                <Globe className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Country</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              </button>

              <span className="text-[11px] font-medium text-slate-300 truncate">
                {activeLocationFlag} {activeLocationLabel} ({filteredChannels.length.toLocaleString()})
              </span>
            </div>

            {renderBdSubRegionToggle(true)}

            {filteredChannels.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#131720] border border-white/10 text-center space-y-2.5">
                <Tv className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-xs font-semibold text-white">No live channels in {activeLocationLabel}</p>
                <button
                  type="button"
                  onClick={() => setCountryPickerOpen(true)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl ml-glass-icon-dark border border-amber-400/40 text-white text-xs font-semibold"
                >
                  Country
                </button>
              </div>
            ) : (
              <>
                <div
                  data-testid="live-channel-switcher-grid"
                  className="grid grid-cols-3 gap-2 sm:gap-2.5"
                >
                  {filteredChannels.slice(0, switcherLimit).map((ch) => {
                    const isSelected = activeChannel.id === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handleSelectChannel(ch)}
                        data-testid={`live-channel-card-${ch.id}`}
                        className={`group relative rounded-xl p-2 sm:p-2.5 flex flex-col items-center text-center gap-1.5 transition-all active:scale-[0.98] ${
                          isSelected
                            ? 'bg-rose-600/15 border border-rose-500 ring-1 ring-rose-500/40'
                            : 'ml-floating-tile hover:border-amber-400/50'
                        }`}
                      >
                        {isSelected && (
                          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                        )}

                        <ChannelLogoBadge
                          logo={ch.logo}
                          name={ch.name}
                          sizeClass="w-11 h-11 sm:w-12 sm:h-12"
                        />

                        <p
                          className={`w-full text-[11px] font-semibold truncate ${
                            isSelected ? 'text-rose-300' : 'text-white group-hover:text-rose-300'
                          }`}
                        >
                          {ch.name}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {switcherLimit < filteredChannels.length && (
                  <div ref={switcherLoadMoreRef} className="pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setSwitcherLimit((n) => n + 60)}
                      className="min-h-[36px] px-4 py-1.5 rounded-xl ml-glass-icon-dark text-xs font-semibold text-slate-200 hover:text-white"
                    >
                      Load more ({(filteredChannels.length - switcherLimit).toLocaleString()} left)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        {renderCountryPickerModal()}
      </div>
    );
  }

  // =========================================================================
  // BROWSE MODE: Clean Single-Country Grid + Only Top-Left "Country" Selector
  // =========================================================================
  return (
    <div
      data-testid="motherland-live-view"
      className="min-h-[calc(100vh-56px)] bg-[#0A0C10] text-[#F8FAFC] pb-14"
    >
      {/* Top Sticky Bar: Top-Left "Country" Button Only */}
      <div className="sticky top-0 z-30 bg-[#0A0C10]/95 backdrop-blur-md border-b border-amber-400/25">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              data-testid="motherland-live-back-btn"
              aria-label="Back to MOTHERLAND"
              className="min-w-[40px] min-h-[40px] -ml-1 rounded-xl ml-glass-icon-dark flex items-center justify-center text-slate-300 hover:text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setCountryPickerOpen(true)}
              data-testid="live-country-picker-btn"
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl ml-glass-icon-dark border border-amber-400/45 hover:border-amber-400/75 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors shrink-0"
            >
              <Globe className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Country</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-300 shrink-0" />
            </button>
          </div>

          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl ml-glass-icon-dark text-xs font-semibold text-slate-200 max-w-[180px] sm:max-w-xs">
              <span className="leading-none shrink-0">{activeLocationFlag}</span>
              <span className="truncate">{activeLocationLabel}</span>
              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                ({filteredChannels.length.toLocaleString()})
              </span>
            </div>

            <button
              type="button"
              onClick={() => loadChannels(true)}
              disabled={isLoadingCatalog}
              aria-label="Refresh channels"
              className="min-w-[40px] min-h-[40px] rounded-xl ml-glass-icon-dark text-slate-300 hover:text-white flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingCatalog ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Clean Single-Country Channel Grid */}
      <div className="max-w-7xl mx-auto px-3 sm:px-5 pt-4 space-y-4">
        {renderBdSubRegionToggle(false)}

        {catalogError && (
          <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/30 flex items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-rose-200">{catalogError}</p>
            <button
              type="button"
              onClick={() => loadChannels(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {isLoadingCatalog ? (
          <div className="grid grid-cols-3 gap-2 sm:gap-3.5 md:gap-4">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="rounded-xl sm:rounded-2xl bg-[#131720] border border-white/10 p-2 sm:p-3 flex flex-col gap-2 sm:gap-3 animate-pulse"
              >
                <div className="aspect-video w-full rounded-lg sm:rounded-xl bg-white/10" />
                <div className="h-3 sm:h-3.5 w-3/4 rounded bg-white/10" />
              </div>
            ))}
          </div>
        ) : filteredChannels.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#131720] border border-white/10 text-center space-y-3">
            <Tv className="w-9 h-9 text-slate-500 mx-auto" />
            <p className="text-sm font-semibold text-white">
              No live channels found for {activeLocationLabel}
            </p>
            <button
              type="button"
              onClick={() => setCountryPickerOpen(true)}
              className="min-h-[40px] px-4 py-2 rounded-xl ml-glass-icon-dark text-white text-xs font-semibold border border-amber-400/40"
            >
              Country
            </button>
          </div>
        ) : (
          <>
            <div
              data-testid="live-homepage-grid"
              className="grid grid-cols-3 gap-2 sm:gap-3.5 md:gap-4"
            >
              {filteredChannels.slice(0, browseLimit).map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => handleSelectChannel(ch)}
                  data-testid={`live-channel-card-${ch.id}`}
                  className="group text-left rounded-xl sm:rounded-2xl overflow-hidden ml-floating-tile hover:border-amber-400/50 transition-all active:scale-[0.99] flex flex-col min-w-0"
                >
                  <div className="relative aspect-video w-full bg-gradient-to-br from-[#171C28] via-[#10141D] to-[#0B0E14] flex items-center justify-center p-2 sm:p-5 overflow-hidden">
                    <ChannelLogoBadge
                      logo={ch.logo}
                      name={ch.name}
                      sizeClass="w-11 h-11 min-[420px]:w-14 min-[420px]:h-14 sm:w-20 sm:h-20 md:w-24 md:h-24 group-hover:scale-105 transition-transform duration-200"
                    />

                    <div className="absolute bottom-1.5 right-1.5 sm:bottom-2.5 sm:right-2.5 px-1.5 sm:px-2 py-0.5 rounded bg-rose-600 text-white text-[9px] sm:text-[10px] font-bold tracking-wide flex items-center gap-1 shadow">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                      LIVE
                    </div>
                  </div>

                  <div className="p-2 sm:p-3 flex items-center gap-2 sm:gap-3 min-w-0">
                    <div className="hidden sm:block shrink-0">
                      <ChannelLogoBadge
                        logo={ch.logo}
                        name={ch.name}
                        sizeClass="w-8 h-8 md:w-9 md:h-9"
                      />
                    </div>
                    <h3 className="text-[11px] sm:text-sm font-bold text-white group-hover:text-rose-400 transition-colors truncate">
                      {ch.name}
                    </h3>
                  </div>
                </button>
              ))}
            </div>

            {browseLimit < filteredChannels.length && (
              <div ref={browseLoadMoreRef} className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setBrowseLimit((n) => n + 60)}
                  className="min-h-[40px] px-5 py-2 rounded-xl ml-glass-icon-dark text-xs font-semibold text-slate-200 hover:text-white border border-amber-400/25"
                >
                  Load More ({(filteredChannels.length - browseLimit).toLocaleString()} left)
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {renderCountryPickerModal()}
    </div>
  );
};
