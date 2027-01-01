import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Globe,
  Image as ImageIcon,
  MapPin,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Video,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import {
  TEACHER_PERSONAS,
  type ClassLevelId,
  type TeacherPersonaId,
} from '../../data/smartclassCurriculum';
import { useBackHandler } from '../../hooks/useBackNavigation';
import { ClassroomScene } from '../../smartclass/three/ClassroomScene';
import { LiveClassroomClient } from '../../smartclass/liveClassroomClient';
import type {
  ActiveBoardOverlay,
  ClassroomTranscriptItem,
  CopyCardPayload,
  GoogleOverlayPayload,
  ImageOverlayPayload,
  MapOverlayPayload,
  SmartBoardPayload,
  TeacherMood,
  YouTubeOverlayPayload,
} from '../../smartclass/types';
import { CallerDialerPage } from './CallerDialerPage';
import { VideoCallChatDrawer } from './VideoCallChatDrawer';
import { RotatedLandscapeKeyboard } from './RotatedLandscapeKeyboard';
import { SmartBoardGoogleDisplay } from './SmartBoardGoogleDisplay';
import { SmartBoardYouTubeDisplay } from './SmartBoardYouTubeDisplay';
import { SmartBoardMapDisplay } from './SmartBoardMapDisplay';
import { serverlessBrowserEngine } from '../../services/browser/serverlessBrowserEngine';
import { SmartBoardImageDisplay } from './SmartBoardImageDisplay';
import {
  ensureOneTimeMicrophone,
  getSharedAudioContext,
  getStoredPermissionDecision,
  releaseMicrophoneStream,
  requestFullscreenOnce,
} from '../../utils/permissionManager';

const OUTFIT_COLOR_STORAGE_KEY = 'motherland_sc_outfit_color_v1';

interface MadamSmartClassWorkspaceProps {
  onClose: () => void;
}

export const MadamSmartClassWorkspace: React.FC<MadamSmartClassWorkspaceProps> = ({ onClose }) => {
  const [stage, setStage] = useState<'dialer' | 'classroom'>('dialer');
  const [isJoining, setIsJoining] = useState(false);

  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < window.innerHeight : false,
  );

  const [personaId, setPersonaId] = useState<TeacherPersonaId>('mahbuba');
  const [classLevel, setClassLevel] = useState<ClassLevelId>('auto');
  const [subject, setSubject] = useState<string>('সব বিষয় (All Subjects)');
  const [strictMode, setStrictMode] = useState<boolean>(false);
  const [outfitColor, setOutfitColor] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem(OUTFIT_COLOR_STORAGE_KEY);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
      }
    } catch {}
    return 0x7c1d3d;
  });
  const [youtubeApiKey, setYoutubeApiKey] = useState<string>('');

  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [mediaMenuOpen, setMediaMenuOpen] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<string>('connecting');
  const [mood, setMood] = useState<TeacherMood>('happy');
  const [angerLevel, setAngerLevel] = useState(0);

  const [overlay, setOverlay] = useState<ActiveBoardOverlay>({ type: 'none' });
  const [copyCard, setCopyCard] = useState<CopyCardPayload | null>(null);
  const [copiedCard, setCopiedCard] = useState(false);
  const [transcripts, setTranscripts] = useState<ClassroomTranscriptItem[]>([]);
  const [liveCaption, setLiveCaption] = useState<string>('');

  const containerRef = useRef<HTMLDivElement>(null);
  const boardCanvasRef = useRef<HTMLCanvasElement>(null);
  const avatarCanvasRef = useRef<HTMLCanvasElement>(null);
  const problemImageInputRef = useRef<HTMLInputElement>(null);

  const sceneRef = useRef<ClassroomScene | null>(null);
  const clientRef = useRef<LiveClassroomClient | null>(null);
  const preUnlockedCtxRef = useRef<AudioContext | undefined>(undefined);
  const preStreamRef = useRef<MediaStream | undefined>(undefined);
  const customAvatarLoadedRef = useRef<boolean>(false);

  // Track viewport orientation so portrait phones smoothly rotate 90deg into widescreen landscape
  // without ever double-rotating if hardware/OS orientation already switched to landscape.
  useEffect(() => {
    const syncOrientation = () => {
      setIsPortrait(window.innerWidth < window.innerHeight);
      window.requestAnimationFrame(() => {
        sceneRef.current?.handleResize();
      });
    };
    syncOrientation();
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', syncOrientation);
    document.addEventListener('fullscreenchange', syncOrientation);
    return () => {
      window.removeEventListener('resize', syncOrientation);
      window.removeEventListener('orientationchange', syncOrientation);
      document.removeEventListener('fullscreenchange', syncOrientation);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      sceneRef.current?.handleResize();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isPortrait, stage]);

  const handleCloseAll = useCallback(() => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
      const orientation = (window.screen as any)?.orientation;
      orientation?.unlock?.();
    } catch {}
    onClose();
  }, [onClose]);

  useBackHandler('madam-smartclass-workspace', true, handleCloseAll, 60);

  const appendTranscript = useCallback(
    (sender: 'student' | 'madam' | 'system', text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setTranscripts((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.sender === sender && Date.now() - last.timestamp < 5000 && sender === 'madam') {
          const updated = [...prev];
          updated[updated.length - 1] = {
            ...last,
            text: `${last.text}${last.text.endsWith(' ') ? '' : ' '}${clean}`.trim(),
            timestamp: Date.now(),
          };
          return updated;
        }
        return [
          ...prev.slice(-80),
          { id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, sender, text: clean, timestamp: Date.now() },
        ];
      });
    },
    [],
  );

  // Sync overlay active state with 3D Madam stage choreography
  useEffect(() => {
    const hasOverlay = overlay.type !== 'none';
    sceneRef.current?.setOverlayActive(hasOverlay, 'left');
  }, [overlay]);

  // Mount ClassroomScene & LiveClassroomClient when entering classroom
  useEffect(() => {
    if (stage !== 'classroom') return;
    if (!containerRef.current || !boardCanvasRef.current || !avatarCanvasRef.current) return;

    const scene = new ClassroomScene(
      containerRef.current,
      boardCanvasRef.current,
      avatarCanvasRef.current,
    );
    sceneRef.current = scene;

    const initialPersona = TEACHER_PERSONAS.find((p) => p.id === personaId) || TEACHER_PERSONAS[0];
    void scene
      .loadAvatarUrl(initialPersona.modelUrl, {
        glasses: initialPersona.glasses,
        outfitColor,
      })
      .catch((err) => {
        console.warn('[SmartClass] Avatar load error:', err);
      });

    // Show clean chalkboard greeting on Smartboard immediately
    scene.getSmartBoard().applyBoardCommand({
      action: 'replace',
      title: 'লাইভ ক্লাসরুম',
      steps: [
        { type: 'heading', text: 'হ্যালো বাচ্চারা! সবাই চলে আসো —' },
        { type: 'text', text: 'আজ কোন অধ্যায় বুঝিয়ে দেব বলো!' },
      ],
      animationMode: 'none',
    });

    const client = new LiveClassroomClient(
      { personaId, classLevel, subject, strictMode, youtubeApiKey },
      {
        onStatusChange: (status, detail) => {
          if (status === 'error') {
            setConnectionStatus('fallback');
            setLiveCaption((prev) => {
              if (!prev) {
                void client.speakViaTtsOrSynth(initialPersona.greetingBn);
                return initialPersona.greetingBn;
              }
              return prev;
            });
            if (detail) {
              appendTranscript('system', `সংযোগ বার্তা: ${detail}`);
            }
            return;
          }
          setConnectionStatus(status);
        },
        onSpeakingChange: () => {},
        onInputTranscript: (text) => {
          appendTranscript('student', text);
        },
        onOutputTranscript: (text) => {
          setLiveCaption((prev) => `${prev} ${text}`.slice(-220).trim());
          appendTranscript('madam', text);
        },
        onBoardUpdate: (payload: SmartBoardPayload) => {
          scene.getSmartBoard().applyBoardCommand(payload);
          if (payload.copyableContent) {
            setCopyCard({
              title: payload.copyableTitle || payload.title || 'কপিযোগ্য নোট / কোড',
              content: payload.copyableContent,
            });
            setCopiedCard(false);
          }
        },
        onSvgPatch: (patch) => {
          const board = scene.getSmartBoard();
          if (patch.targetPart && patch.chunk) {
            board.editSvgPart(patch.targetPart, patch.chunk);
          } else if (patch.chunk || patch.done) {
            board.appendSvgPatch(patch.chunk || '', Boolean(patch.done));
          }
        },
        onStageControl: (ctrl) => {
          scene.setStageCommand(ctrl.zone, ctrl.posture);
        },
        onMoodUpdate: (m) => {
          setMood(m.mood);
          setAngerLevel(m.angerLevel);
          scene.updateMood(m.mood, m.angerLevel);
        },
        onMapOverlay: (payload: MapOverlayPayload) => {
          if (payload.action === 'close') {
            setOverlay({ type: 'none' });
          } else {
            setOverlay({ type: 'map', payload });
          }
        },
        onYouTubeOverlay: (payload: YouTubeOverlayPayload) => {
          if (payload.action === 'close') {
            setOverlay({ type: 'none' });
          } else {
            setOverlay({ type: 'youtube', payload });
          }
        },
        onImageOverlay: (payload: ImageOverlayPayload) => {
          if (payload.action === 'close') {
            setOverlay({ type: 'none' });
          } else {
            setOverlay({ type: 'image', payload });
          }
        },
        onGoogleOverlay: (payload: GoogleOverlayPayload) => {
          if (payload.action === 'close') {
            setOverlay({ type: 'none' });
          } else {
            setOverlay({ type: 'google', payload });
          }
        },
        onTurnComplete: () => {
          setTimeout(() => setLiveCaption(''), 4000);
        },
      },
    );

    clientRef.current = client;
    scene.setLipSyncReader(() => client.getLipSyncLevels());

    void client
      .connect(preUnlockedCtxRef.current, preStreamRef.current)
      .catch(() => {
        setConnectionStatus('fallback');
        setLiveCaption(initialPersona.greetingBn);
        appendTranscript('madam', initialPersona.greetingBn);
        void client.speakViaTtsOrSynth(initialPersona.greetingBn);
      });

    return () => {
      client.disconnect();
      clientRef.current = null;
      scene.dispose();
      sceneRef.current = null;
    };
  }, [stage]);

  // Switch teacher model if persona changes during live session (unless user uploaded custom GLB)
  useEffect(() => {
    if (stage !== 'classroom' || !sceneRef.current || customAvatarLoadedRef.current) return;
    const nextPersona = TEACHER_PERSONAS.find((p) => p.id === personaId) || TEACHER_PERSONAS[0];
    void sceneRef.current
      .loadAvatarUrl(nextPersona.modelUrl, {
        glasses: nextPersona.glasses,
        outfitColor,
      })
      .catch(() => {});
    clientRef.current?.updateConfig({ personaId, classLevel, subject, strictMode, youtubeApiKey });
  }, [personaId, classLevel, subject, strictMode, youtubeApiKey, stage]);

  // Apply dress color changes live without reloading GLB
  const handleChangeOutfitColor = useCallback((hex: number) => {
    setOutfitColor(hex);
    try {
      window.localStorage.setItem(OUTFIT_COLOR_STORAGE_KEY, String(hex));
    } catch {}
    sceneRef.current?.setOutfitColor(hex);
  }, []);

  const handleJoinClass = async () => {
    setIsJoining(true);
    try {
      void requestFullscreenOnce(document.documentElement);
      try {
        const orientation = (window.screen as any)?.orientation;
        if (orientation?.lock) {
          void orientation.lock('landscape').catch(() => {});
        }
      } catch {}

      const ctx = getSharedAudioContext(24000);
      if (ctx) {
        preUnlockedCtxRef.current = ctx;
      }

      // Request mic permission ONCE cleanly; reuses cached warm stream immediately on future calls
      const firstAsk = getStoredPermissionDecision('microphone') === 'unknown';
      const stream = await ensureOneTimeMicrophone({
        explicit: firstAsk,
        timeoutMs: firstAsk ? 3500 : 1200,
      });
      if (stream) {
        preStreamRef.current = stream;
      }
    } finally {
      setIsJoining(false);
      setStage('classroom');
    }
  };

  const handleEndCall = () => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    if (preStreamRef.current) {
      releaseMicrophoneStream(preStreamRef.current);
      preStreamRef.current = undefined;
    }
    setMediaMenuOpen(false);
    setOverlay({ type: 'none' });
    setStage('dialer');
  };

  const handleSendText = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    appendTranscript('student', clean);

    if (connectionStatus === 'connected' && clientRef.current) {
      clientRef.current.sendText(clean);
      return;
    }

    // Fallback HTTP route if Live WS unavailable + browser-direct knowledge fallback if server offline
    const applyOfflineTeacherReply = async (queryText: string) => {
      try {
        const hits = await serverlessBrowserEngine.searchWebServerless(queryText);
        const top = hits[0];
        const spokenReplyBn = top?.snippet
          ? `${top.title}: ${top.snippet.slice(0, 260)}`
          : `তুমি জানতে চেয়েছ "${queryText}" — এখন সরাসরি অফলাইন ক্লাস মোডে মূল বিষয়টি বোর্ডে দেখানো হলো।`;
        sceneRef.current?.getSmartBoard().applyBoardCommand({
          action: 'replace',
          title: top?.title || queryText,
          steps: hits
            .slice(0, 4)
            .filter((h) => Boolean(h.snippet || h.title))
            .map((h) => ({ type: 'bullet' as const, text: `${h.title}: ${h.snippet}` })),
        });
        appendTranscript('madam', spokenReplyBn);
        setLiveCaption(spokenReplyBn);
        if (clientRef.current) {
          void clientRef.current.speakViaTtsOrSynth(spokenReplyBn);
        } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(spokenReplyBn);
            utter.lang = 'bn-BD';
            window.speechSynthesis.speak(utter);
          } catch {
            // ignore TTS error
          }
        }
      } catch {
        // ignore
      }
    };

    try {
      const res = await fetch('/api/teacher/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: clean, personaId, classLevel, subject, strictMode }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) {
        await applyOfflineTeacherReply(clean);
        return;
      }
      const data = await res.json();
      if (data?.board) {
        sceneRef.current?.getSmartBoard().applyBoardCommand({ action: 'replace', ...data.board });
      }
      if (data?.spokenReplyBn) {
        appendTranscript('madam', data.spokenReplyBn);
        setLiveCaption(data.spokenReplyBn);
        void clientRef.current?.speakViaTtsOrSynth(data.spokenReplyBn);
      } else {
        await applyOfflineTeacherReply(clean);
      }
    } catch {
      await applyOfflineTeacherReply(clean);
    }
  };

  const handleUploadProblemImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      appendTranscript('student', `[ছবি পাঠানো হয়েছে: ${file.name}]`);
      if (clientRef.current && connectionStatus === 'connected') {
        clientRef.current.sendImageProblem(dataUrl, file.type || 'image/jpeg');
      } else {
        void (async () => {
          try {
            const res = await fetch('/api/teacher/ask', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                imageBase64: dataUrl,
                mimeType: file.type || 'image/jpeg',
                personaId,
                classLevel,
                subject,
                strictMode,
              }),
            });
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!res.ok || !ct.includes('application/json')) {
              const fallbackMsg = `ছবিটি পাওয়া গেছে (${file.name})। এই প্রশ্নটি টেক্সট করে লিখে দিলে আমি এখনই ধাপে ধাপে বুঝিয়ে দেবো।`;
              appendTranscript('madam', fallbackMsg);
              setLiveCaption(fallbackMsg);
              return;
            }
            const data = await res.json();
            if (data?.board) {
              sceneRef.current?.getSmartBoard().applyBoardCommand({ action: 'replace', ...data.board });
            }
            if (data?.spokenReplyBn) {
              appendTranscript('madam', data.spokenReplyBn);
              setLiveCaption(data.spokenReplyBn);
              void clientRef.current?.speakViaTtsOrSynth(data.spokenReplyBn);
            }
          } catch {
            const fallbackMsg = `ছবিটি পাওয়া গেছে (${file.name})। প্রশ্নটি লিখে পাঠাও, আমি বুঝিয়ে দিচ্ছি।`;
            appendTranscript('madam', fallbackMsg);
            setLiveCaption(fallbackMsg);
          }
        })();
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadCustomGlb = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const buf = reader.result as ArrayBuffer;
      if (!buf || !sceneRef.current) return;
      customAvatarLoadedRef.current = true;
      void sceneRef.current.loadAvatarBuffer(buf, { glasses: false }).catch(() => {});
      appendTranscript('system', `কাস্টম 3D মডেল লোড হয়েছে: ${file.name}`);
    };
    reader.readAsArrayBuffer(file);
  };

  const effectiveTopicQuery =
    subject && !subject.includes('সব বিষয়') ? subject : 'human heart science diagram';
  const effectiveYouTubeQuery =
    subject && !subject.includes('সব বিষয়') ? subject : 'science physics bangla lecture';

  return (
    <div
      data-testid="madam-smartclass-shell"
      className="fixed inset-0 z-[125] bg-[#080a0e] overflow-hidden select-none"
    >
      <div
        data-testid="madam-smartclass-rotated-viewport"
        style={
          isPortrait
            ? {
                position: 'absolute',
                top: '50%',
                left: '50%',
                width: '100dvh',
                height: '100dvw',
                transform: 'translate(-50%, -50%) rotate(90deg)',
                transformOrigin: 'center center',
              }
            : undefined
        }
        className={
          isPortrait
            ? 'overflow-hidden bg-[#080a0e]'
            : 'absolute inset-0 w-full h-full overflow-hidden bg-[#080a0e]'
        }
      >
        {stage === 'dialer' ? (
          <CallerDialerPage
            personaId={personaId}
            classLevel={classLevel}
            subject={subject}
            strictMode={strictMode}
            outfitColor={outfitColor}
            isJoining={isJoining}
            onChangePersona={(id) => {
              customAvatarLoadedRef.current = false;
              setPersonaId(id);
            }}
            onChangeClassLevel={setClassLevel}
            onChangeSubject={setSubject}
            onToggleStrictMode={setStrictMode}
            onChangeOutfitColor={handleChangeOutfitColor}
            onJoinCall={() => void handleJoinClass()}
            onClose={handleCloseAll}
          />
        ) : (
          <div
            ref={containerRef}
            data-testid="madam-smartclass-stage"
            className="absolute inset-0 bg-[#080a0e] overflow-hidden select-none"
          >
            {/* Layer z-0: Edge-to-edge Glare-Free Matte Black 2D Smartboard */}
            <canvas
              ref={boardCanvasRef}
              className="absolute inset-0 w-full h-full z-0 block"
            />

            {/* Layer z-10: Interactive Smartboard Overlays (Physically BEHIND Madam!) */}
            <div className="absolute inset-0 z-10 pointer-events-none flex items-center justify-center">
              {overlay.type === 'google' && (
                <div className="w-[94%] md:w-[76%] h-[84%] mr-auto ml-3 md:ml-8 rounded-2xl overflow-hidden shadow-2xl pointer-events-auto border border-slate-700/80">
                  <SmartBoardGoogleDisplay
                    payload={overlay.payload}
                    onOpenYouTubeUrl={(q) =>
                      setOverlay({ type: 'youtube', payload: { action: 'search', query: q, mode: 'clean' } })
                    }
                    onOpenMapUrl={(q) =>
                      setOverlay({ type: 'map', payload: { action: 'search', query: q } })
                    }
                    onClose={() => setOverlay({ type: 'none' })}
                  />
                </div>
              )}

              {overlay.type === 'youtube' && (
                <div className="w-[94%] md:w-[74%] h-[82%] mr-auto ml-3 md:ml-8 rounded-2xl overflow-hidden shadow-2xl pointer-events-auto border border-slate-700/80">
                  <SmartBoardYouTubeDisplay
                    payload={overlay.payload}
                    youtubeApiKey={youtubeApiKey}
                    onClose={() => setOverlay({ type: 'none' })}
                  />
                </div>
              )}

              {overlay.type === 'map' && (
                <div className="w-[94%] md:w-[74%] h-[82%] mr-auto ml-3 md:ml-8 rounded-2xl overflow-hidden shadow-2xl pointer-events-auto border border-slate-700/80">
                  <SmartBoardMapDisplay
                    payload={overlay.payload}
                    onMapResult={(summary) => clientRef.current?.sendMapResult(summary)}
                    onClose={() => setOverlay({ type: 'none' })}
                  />
                </div>
              )}

              {overlay.type === 'image' && (
                <div className="w-full h-full pointer-events-auto">
                  <SmartBoardImageDisplay
                    payload={overlay.payload}
                    onClose={() => setOverlay({ type: 'none' })}
                  />
                </div>
              )}
            </div>

            {/* Layer z-20: Alpha-Transparent 3D WebGL Madam Standing IN FRONT OF Overlays */}
            <canvas
              ref={avatarCanvasRef}
              className="absolute inset-0 w-full h-full z-20 pointer-events-none block"
            />

            {/* Optional subtle strict-mode anger badge only when triggered */}
            {!hudHidden && angerLevel > 25 && (
              <div className="absolute top-3 right-3 z-30 px-2.5 py-1 rounded-full bg-rose-600/30 border border-rose-400/50 text-rose-200 text-[10px] font-semibold flex items-center gap-1 backdrop-blur-md">
                <Flame className="w-3 h-3" />
                {mood.toUpperCase()} ({angerLevel}%)
              </div>
            )}

            {/* Copyable Smartboard Note / Code Card */}
            {!hudHidden && copyCard && (
              <div className="absolute top-4 left-4 z-30 max-w-sm bg-slate-950/90 backdrop-blur-md border border-cyan-500/40 rounded-2xl p-3 shadow-2xl text-xs text-slate-100">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="font-semibold text-cyan-300 truncate">{copyCard.title}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(copyCard.content);
                        setCopiedCard(true);
                        setTimeout(() => setCopiedCard(false), 1800);
                      }}
                      className="px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 flex items-center gap-1"
                    >
                      {copiedCard ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedCard ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCopyCard(null)}
                      className="px-1.5 py-1 rounded bg-slate-800 text-slate-400 hover:text-white"
                    >
                      ×
                    </button>
                  </div>
                </div>
                <pre className="whitespace-pre-wrap text-[11px] bg-slate-900/90 rounded-lg p-2 max-h-36 overflow-y-auto border border-slate-800">
                  {copyCard.content}
                </pre>
              </div>
            )}

            {/* Live Speech Caption */}
            {!hudHidden && liveCaption && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 max-w-xl px-4 py-2 rounded-xl bg-slate-950/80 backdrop-blur border border-slate-700/70 text-xs sm:text-sm text-white text-center pointer-events-none shadow-xl">
                {liveCaption}
              </div>
            )}

            {/* Compact Popover for SmartBoard Overlays triggered by the pink Video button */}
            {!hudHidden && mediaMenuOpen && (
              <div
                data-testid="smartboard-media-popover"
                className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3 py-2 rounded-full bg-[#0e1424]/95 backdrop-blur-xl border border-white/15 shadow-2xl"
              >
                <button
                  type="button"
                  data-testid="smartboard-open-google"
                  onClick={() => {
                    setMediaMenuOpen(false);
                    setOverlay((prev) =>
                      prev.type === 'google'
                        ? { type: 'none' }
                        : { type: 'google', payload: { action: 'home' } },
                    );
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                    overlay.type === 'google'
                      ? 'bg-cyan-500/25 text-cyan-300'
                      : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  Google
                </button>
                <button
                  type="button"
                  data-testid="smartboard-open-youtube"
                  onClick={() => {
                    setMediaMenuOpen(false);
                    setOverlay((prev) =>
                      prev.type === 'youtube'
                        ? { type: 'none' }
                        : {
                            type: 'youtube',
                            payload: { action: 'search', query: effectiveYouTubeQuery, mode: 'full_app' },
                          },
                    );
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                    overlay.type === 'youtube'
                      ? 'bg-rose-500/25 text-rose-300'
                      : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Youtube className="w-3.5 h-3.5" />
                  YouTube
                </button>
                <button
                  type="button"
                  data-testid="smartboard-open-map"
                  onClick={() => {
                    setMediaMenuOpen(false);
                    setOverlay((prev) =>
                      prev.type === 'map'
                        ? { type: 'none' }
                        : { type: 'map', payload: { action: 'search', query: 'Dhaka, Bangladesh' } },
                    );
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                    overlay.type === 'map'
                      ? 'bg-emerald-500/25 text-emerald-300'
                      : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Maps
                </button>
                <button
                  type="button"
                  data-testid="smartboard-open-image"
                  onClick={() => {
                    setMediaMenuOpen(false);
                    setOverlay((prev) =>
                      prev.type === 'image'
                        ? { type: 'none' }
                        : {
                            type: 'image',
                            payload: { action: 'search', query: effectiveTopicQuery },
                          },
                    );
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                    overlay.type === 'image'
                      ? 'bg-amber-500/25 text-amber-300'
                      : 'bg-slate-800/90 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  ছবি
                </button>
              </div>
            )}

            <input
              ref={problemImageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadProblemImage(f);
                e.target.value = '';
              }}
            />

            {/* Exact 7-Icon Bottom Pill Dock */}
            {!hudHidden ? (
              <div
                data-testid="smartclass-bottom-pill-dock"
                className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 sm:gap-2.5 px-3 py-2 rounded-full bg-[#0e1424]/92 backdrop-blur-xl border border-white/15 shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
              >
                {/* 1. Mic */}
                <button
                  type="button"
                  data-testid="dock-mic-btn"
                  onClick={() => {
                    const next = !micMuted;
                    setMicMuted(next);
                    clientRef.current?.setMicMuted(next);
                  }}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition ${
                    micMuted
                      ? 'bg-rose-500/25 border border-rose-500/50 text-rose-300'
                      : 'bg-[#172033] hover:bg-[#1e2940] text-lime-400'
                  }`}
                  title={micMuted ? 'মাইক্রোফোন চালু করুন' : 'মাইক্রোফোন মিউট করুন'}
                >
                  {micMuted ? <MicOff className="w-[18px] h-[18px]" /> : <Mic className="w-[18px] h-[18px]" />}
                </button>

                {/* 2. Speaker */}
                <button
                  type="button"
                  data-testid="dock-speaker-btn"
                  onClick={() => {
                    const next = !speakerMuted;
                    setSpeakerMuted(next);
                    clientRef.current?.setSpeakerMuted(next);
                  }}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition ${
                    speakerMuted
                      ? 'bg-amber-500/25 border border-amber-500/50 text-amber-300'
                      : 'bg-[#172033] hover:bg-[#1e2940] text-white'
                  }`}
                  title={speakerMuted ? 'স্পিকার চালু করুন' : 'স্পিকার মিউট করুন'}
                >
                  {speakerMuted ? (
                    <VolumeX className="w-[18px] h-[18px]" />
                  ) : (
                    <Volume2 className="w-[18px] h-[18px]" />
                  )}
                </button>

                {/* 3. End Call (Solid Bright Red) */}
                <button
                  type="button"
                  data-testid="dock-end-call-btn"
                  onClick={handleEndCall}
                  className="w-11 h-11 rounded-full bg-red-500 hover:bg-red-400 text-white flex items-center justify-center shadow-[0_0_20px_rgba(239,68,68,0.45)] transition"
                  title="কল কাটুন"
                >
                  <PhoneOff className="w-[19px] h-[19px]" />
                </button>

                {/* 4. Camera / Photo Upload */}
                <button
                  type="button"
                  data-testid="dock-camera-btn"
                  onClick={() => problemImageInputRef.current?.click()}
                  className="w-10 h-10 rounded-full bg-[#172033] hover:bg-[#1e2940] text-white flex items-center justify-center transition"
                  title="বইয়ের অংক/প্রশ্নের ছবি তুলে দেখান"
                >
                  <Camera className="w-[18px] h-[18px]" />
                </button>

                {/* 5. Smartboard Media (Google/YouTube/Maps/Image) */}
                <button
                  type="button"
                  data-testid="dock-media-btn"
                  onClick={() => setMediaMenuOpen((v) => !v)}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition ${
                    mediaMenuOpen || overlay.type !== 'none'
                      ? 'bg-pink-500/25 border border-pink-400/50 text-pink-300'
                      : 'bg-[#172033] hover:bg-[#1e2940] text-pink-400'
                  }`}
                  title="বোর্ডে ভিডিও, Google, Map ও ছবি খুলুন"
                >
                  <Video className="w-[18px] h-[18px]" />
                </button>

                {/* 6. Chat & Settings Drawer */}
                <button
                  type="button"
                  data-testid="dock-chat-btn"
                  onClick={() => {
                    setMediaMenuOpen(false);
                    setDrawerOpen((v) => !v);
                  }}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition ${
                    drawerOpen
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-[#172033] hover:bg-[#1e2940] text-sky-400'
                  }`}
                  title="চ্যাট, কুইক টপিক ও 3D মডেল সেটিংস"
                >
                  <MessageSquare className="w-[18px] h-[18px]" />
                </button>

                {/* 7. Toggle Clean View (Hide HUD) */}
                <button
                  type="button"
                  data-testid="dock-eye-btn"
                  onClick={() => {
                    setMediaMenuOpen(false);
                    setHudHidden(true);
                  }}
                  className="w-10 h-10 rounded-full bg-[#172033] hover:bg-[#1e2940] text-white flex items-center justify-center transition"
                  title="কন্ট্রোল লুকান"
                >
                  <Eye className="w-[18px] h-[18px]" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-testid="dock-eye-restore-btn"
                onClick={() => setHudHidden(false)}
                className="absolute bottom-3.5 right-4 z-30 w-10 h-10 rounded-full bg-[#0e1424]/70 hover:bg-[#0e1424] border border-white/15 text-white/70 hover:text-white flex items-center justify-center backdrop-blur-md transition"
                title="কন্ট্রোল দেখান"
              >
                <EyeOff className="w-4 h-4" />
              </button>
            )}

            {/* Chat & Settings Drawer */}
            <VideoCallChatDrawer
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              transcripts={transcripts}
              personaId={personaId}
              classLevel={classLevel}
              subject={subject}
              strictMode={strictMode}
              outfitColor={outfitColor}
              youtubeApiKey={youtubeApiKey}
              onSendMessage={(txt) => void handleSendText(txt)}
              onUploadAvatarGlb={handleUploadCustomGlb}
              onChangePersona={(id) => {
                customAvatarLoadedRef.current = false;
                setPersonaId(id);
              }}
              onChangeClassLevel={setClassLevel}
              onChangeSubject={setSubject}
              onToggleStrictMode={setStrictMode}
              onChangeOutfitColor={handleChangeOutfitColor}
              onChangeYoutubeApiKey={setYoutubeApiKey}
              onOpenLandscapeKeyboard={() => setKeyboardOpen(true)}
            />

            {/* Landscape Touch Keyboard */}
            <RotatedLandscapeKeyboard
              open={keyboardOpen}
              onClose={() => setKeyboardOpen(false)}
              onSubmit={(txt) => void handleSendText(txt)}
            />
          </div>
        )}
      </div>
    </div>
  );
};
