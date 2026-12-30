import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Palette,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import type { UserProfile } from '../../types';
import { useBackHandler } from '../../hooks/useBackNavigation';
import {
  AI_PROVIDERS,
  type AIProviderId,
} from '../../services/ai/aiProvidersRegistry';
import { AIProviderIcon } from './AIProviderIcon';
import {
  serverlessMotherlandAIEngine,
  type AIChatMessage,
  type AIConversationThread,
} from '../../services/ai/serverlessMotherlandAIEngine';
import { CanvaEmbeddedStudio, LeonardoEmbeddedStudio } from './EmbeddedAIStudioTools';
import { MadamSmartClassWorkspace } from '../smartclass/MadamSmartClassWorkspace';
import { ensureOneTimeMicrophone, releaseMicrophoneStream } from '../../utils/permissionManager';
import madamSmartClassLogo from '../../assets/images/madam_smartclass_logo_1798094423676.jpg';

interface MotherlandAIWorkspaceProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: UserProfile | null;
}

type MasterToolTab = 'master' | 'research' | 'code' | 'voice' | 'design' | 'art';

const CodeBlockView: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  const copyCode = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="my-2.5 rounded-xl overflow-hidden border border-white/10 bg-[#070B12]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-white/5 border-b border-white/10 text-[11px] text-slate-400">
        <span className="font-mono uppercase">{lang || 'code'}</span>
        <button
          type="button"
          onClick={copyCode}
          className="inline-flex items-center gap-1 text-slate-300 hover:text-white py-0.5 px-1.5 rounded whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'কপি হয়েছে' : 'কপি'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs font-mono text-emerald-200 leading-relaxed">{code}</pre>
    </div>
  );
};

function renderInlineSegments(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[12px] text-amber-200">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SafeMarkdownText: React.FC<{ content: string }> = ({ content }) => {
  const segments = useMemo(() => {
    const out: Array<{ type: 'text' | 'code'; lang?: string; body: string }> = [];
    const fenceRe = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = fenceRe.exec(content)) !== null) {
      if (m.index > last) {
        out.push({ type: 'text', body: content.slice(last, m.index) });
      }
      out.push({ type: 'code', lang: m[1] || 'text', body: m[2].replace(/\n$/, '') });
      last = m.index + m[0].length;
    }
    if (last < content.length) {
      out.push({ type: 'text', body: content.slice(last) });
    }
    return out;
  }, [content]);

  return (
    <div className="space-y-2 text-[14px] leading-relaxed text-slate-100 break-words">
      {segments.map((seg, i) => {
        if (seg.type === 'code') {
          return <CodeBlockView key={i} lang={seg.lang || 'code'} code={seg.body} />;
        }
        const lines = seg.body.split('\n');
        return (
          <div key={i} className="space-y-1.5">
            {lines.map((line, li) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={li} className="h-1" />;
              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={li} className="text-sm font-extrabold text-amber-200 pt-1">
                    {renderInlineSegments(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                return (
                  <div key={li} className="flex items-start gap-2 pl-1">
                    <span className="text-amber-300 mt-0.5 shrink-0">•</span>
                    <span>{renderInlineSegments(trimmed.slice(2))}</span>
                  </div>
                );
              }
              return <p key={li}>{renderInlineSegments(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
};

export const MotherlandAIWorkspace: React.FC<MotherlandAIWorkspaceProps> = ({
  isOpen,
  onClose,
  currentUser,
}) => {
  const [activeProviderId, setActiveProviderId] = useState<AIProviderId>('motherland');
  const [masterTab, setMasterTab] = useState<MasterToolTab>('master');
  const [isLeftDrawerOpen, setIsLeftDrawerOpen] = useState(false);
  const [threads, setThreads] = useState<AIConversationThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [inputText, setInputText] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | undefined>(undefined);
  const [attachedFileName, setAttachedFileName] = useState<string | undefined>(undefined);
  const [attachedFileText, setAttachedFileText] = useState<string | undefined>(undefined);
  const [isGenerating, setIsGenerating] = useState(false);

  // Voice Input & Neural Audio Output state
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'bn-BD' | 'en-US'>('bn-BD');
  const [voiceGender, setVoiceGender] = useState<'male' | 'female'>('male');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [showMadamSmartClass, setShowMadamSmartClass] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsBlobUrlRef = useRef<string | null>(null);

  const stopActiveTts = () => {
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.src = '';
      } catch {
        // ignore
      }
      ttsAudioRef.current = null;
    }
    if (ttsBlobUrlRef.current) {
      URL.revokeObjectURL(ttsBlobUrlRef.current);
      ttsBlobUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
  };

  const stopAllMicCapture = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setIsListeningVoice(false);
  };

  useBackHandler('motherland-ai-workspace', isOpen, () => {
    stopAllMicCapture();
    stopActiveTts();
    onClose();
  }, 45);

  const activeProvider = useMemo(
    () => AI_PROVIDERS.find((p) => p.id === activeProviderId) || AI_PROVIDERS[0],
    [activeProviderId]
  );

  const refreshThreadsForProvider = (pid: AIProviderId) => {
    const existing = serverlessMotherlandAIEngine.getThreads(pid);
    if (existing.length > 0) {
      setThreads(existing);
      setActiveThreadId(existing[0].id);
    } else {
      const created = serverlessMotherlandAIEngine.createThread(pid);
      setThreads([created]);
      setActiveThreadId(created.id);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setIsLeftDrawerOpen(false);
      stopAllMicCapture();
      stopActiveTts();
      return;
    }
    refreshThreadsForProvider(activeProviderId);
  }, [isOpen, activeProviderId]);

  useEffect(() => {
    return () => {
      stopAllMicCapture();
      stopActiveTts();
    };
  }, []);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0] || null,
    [threads, activeThreadId]
  );

  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, isGenerating, isOpen]);

  if (!isOpen) return null;

  const isCanvasWorkspace =
    (activeProviderId === 'motherland' && masterTab === 'design') || activeProvider.mode === 'canvas';
  const isArtWorkspace =
    (activeProviderId === 'motherland' && masterTab === 'art') || activeProvider.mode === 'art';
  const isVoiceModeActive = activeProviderId === 'motherland' && masterTab === 'voice';

  const handleCloseWorkspace = () => {
    stopAllMicCapture();
    stopActiveTts();
    onClose();
  };

  const openMadamSmartClassFullscreen = () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        void document.documentElement.requestFullscreen().catch(() => {});
      }
      const orientation = (window.screen as any)?.orientation;
      if (orientation?.lock) {
        void orientation.lock('landscape').catch(() => {});
      }
    } catch {}
    setShowMadamSmartClass(true);
  };

  const handleSelectProvider = (pid: AIProviderId) => {
    setActiveProviderId(pid);
    if (pid === 'motherland') {
      setMasterTab('master');
    }
    setIsLeftDrawerOpen(false);
    setAttachedImage(undefined);
    setAttachedFileName(undefined);
    setAttachedFileText(undefined);
    setVoiceNotice(null);
  };

  const handleNewChat = () => {
    stopActiveTts();
    const created = serverlessMotherlandAIEngine.createThread(activeProviderId);
    setThreads(serverlessMotherlandAIEngine.getThreads(activeProviderId));
    setActiveThreadId(created.id);
    setIsLeftDrawerOpen(false);
  };

  const handleDeleteThread = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    serverlessMotherlandAIEngine.deleteThread(id);
    refreshThreadsForProvider(activeProviderId);
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttachedFileName(file.name);
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => setAttachedImage(String(reader.result || ''));
      reader.readAsDataURL(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => setAttachedFileText(String(reader.result || '').slice(0, 6000));
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  const speakReply = async (text: string, msgId = 'live') => {
    if (speakingMsgId === msgId) {
      stopActiveTts();
      return;
    }
    stopActiveTts();
    const clean = text
      .replace(/```[\s\S]*?```/g, ' কোড ব্লক ')
      .replace(/[*#`>_]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1000);
    if (!clean) return;

    setSpeakingMsgId(msgId);
    const hasBn = /[\u0980-\u09FF]/.test(clean);
    const langCode = hasBn ? 'bn' : 'en';

    try {
      const res = await fetch('/api/tts/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          lang: langCode,
          gender: voiceGender,
        }),
      });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 128) {
          const objUrl = URL.createObjectURL(blob);
          ttsBlobUrlRef.current = objUrl;
          const audio = new Audio(objUrl);
          ttsAudioRef.current = audio;
          audio.onended = () => stopActiveTts();
          audio.onerror = () => stopActiveTts();
          await audio.play();
          return;
        }
      }
    } catch {
      // Fallback to browser SpeechSynthesis below
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = hasBn ? 'bn-BD' : 'en-US';
        u.onend = () => setSpeakingMsgId(null);
        u.onerror = () => setSpeakingMsgId(null);
        window.speechSynthesis.speak(u);
        return;
      } catch {
        // ignore
      }
    }
    setSpeakingMsgId(null);
  };

  const startRecorderFallback = async (autoSubmitAfter: boolean) => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceNotice('এই ব্রাউজারে সরাসরি মাইক্রোফোন রেকর্ডিং সমর্থিত নয়। অনুগ্রহ করে Chrome ব্যবহার করুন বা লিখে পাঠান।');
      setIsListeningVoice(false);
      return;
    }

    try {
      const stream = await ensureOneTimeMicrophone({ explicit: true });
      if (!stream) {
        setVoiceNotice('মাইক্রোফোনের অনুমতি পাওয়া যায়নি। ব্রাউজারে একবার Allow করলেই আর চাইবে না।');
        setIsListeningVoice(false);
        return;
      }
      micStreamRef.current = stream;
      audioChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        releaseMicrophoneStream(stream);
        micStreamRef.current = null;
        setIsListeningVoice(false);
        const recorded = new Blob(audioChunksRef.current, { type: mimeType.split(';')[0] });
        audioChunksRef.current = [];
        if (recorded.size < 400) return;

        setIsTranscribingAudio(true);
        setVoiceNotice(null);
        try {
          const base64Audio = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('READ_ERR'));
            reader.readAsDataURL(recorded);
          });
          const transcript = await serverlessMotherlandAIEngine.transcribeVoiceAudio(
            base64Audio,
            mimeType.split(';')[0]
          );
          if (transcript) {
            if (autoSubmitAfter) {
              void handleSend(transcript, true);
            } else {
              setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
            }
          } else {
            setVoiceNotice('কথা পরিষ্কার শোনা যায়নি, আবার একটু জোরে বলুন।');
          }
        } catch (err: any) {
          setVoiceNotice(err?.message || 'ভয়েস বুঝতে সমস্যা হয়েছে, আবার চেষ্টা করুন।');
        } finally {
          setIsTranscribingAudio(false);
        }
      };

      recorder.start();
      setIsListeningVoice(true);
      setVoiceNotice(null);
    } catch (err: any) {
      setIsListeningVoice(false);
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
        setVoiceNotice('মাইক্রোফোনের অনুমতি (Mic Permission) বন্ধ আছে বা প্রিভিউ ফ্রেমে ব্লক করা। ব্রাউজার সেটিংস থেকে Microphone Allow দিন অথবা অ্যাপটি নতুন ট্যাবে খুলুন।');
      } else {
        setVoiceNotice('ডিভাইসে কোনো মাইক্রোফোন পাওয়া যায়নি বা চালু করা যায়নি।');
      }
    }
  };

  const toggleVoiceInput = (autoSubmitAfter = isVoiceModeActive) => {
    setVoiceNotice(null);
    if (isListeningVoice) {
      stopAllMicCapture();
      return;
    }

    stopActiveTts();

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      void startRecorderFallback(autoSubmitAfter);
      return;
    }

    let finalHeard = '';
    try {
      const rec = new SR();
      rec.lang = voiceLang;
      rec.interimResults = true;
      rec.continuous = false;

      rec.onresult = (ev: any) => {
        let combined = '';
        for (let i = 0; i < ev.results.length; i++) {
          combined += String(ev.results[i][0]?.transcript || '');
        }
        finalHeard = combined.trim();
        if (!autoSubmitAfter && finalHeard) {
          setInputText(finalHeard);
        }
      };

      rec.onerror = (ev: any) => {
        const errCode = String(ev?.error || '');
        recognitionRef.current = null;
        setIsListeningVoice(false);
        if (errCode === 'network' || errCode === 'service-not-allowed' || errCode === 'language-not-supported') {
          void startRecorderFallback(autoSubmitAfter);
        } else if (errCode === 'not-allowed' || errCode === 'audio-capture') {
          setVoiceNotice('মাইক্রোফোনের অনুমতি (Mic Permission) দেওয়া হয়নি বা প্রিভিউ ফ্রেম দ্বারা ব্লক করা। অ্যাড্রেস বার থেকে Microphone Allow দিন।');
        } else if (errCode === 'no-speech') {
          setVoiceNotice('কোনো কথা শোনা যায়নি, আবার ট্যাপ করে বলুন।');
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        setIsListeningVoice(false);
        if (autoSubmitAfter && finalHeard) {
          void handleSend(finalHeard, true);
        }
      };

      recognitionRef.current = rec;
      setIsListeningVoice(true);
      rec.start();
    } catch {
      void startRecorderFallback(autoSubmitAfter);
    }
  };

  const handleSend = async (overrideText?: string, forceVoiceReply = false) => {
    const prompt = (overrideText ?? inputText).trim();
    if ((!prompt && !attachedImage && !attachedFileText) || isGenerating || !activeThread) return;

    const cleanPrompt = prompt || (attachedImage ? 'এই ছবিটি বিস্তারিত বিশ্লেষণ করো।' : 'ফাইলটি বিশ্লেষণ করো।');
    const userMsg: AIChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: cleanPrompt,
      imageDataUrl: attachedImage,
      fileName: attachedFileName,
      createdAt: new Date().toISOString(),
    };

    const imgSnap = attachedImage;
    const fileSnap = attachedFileText;
    if (!overrideText) setInputText('');
    setAttachedImage(undefined);
    setAttachedFileName(undefined);
    setAttachedFileText(undefined);

    serverlessMotherlandAIEngine.appendMessages(activeThread.id, [userMsg], cleanPrompt);
    setThreads(serverlessMotherlandAIEngine.getThreads(activeProviderId));
    setIsGenerating(true);

    const resolvedCapability: 'master' | 'research' | 'code' | 'voice' =
      forceVoiceReply || isVoiceModeActive
        ? 'voice'
        : activeProviderId === 'motherland'
        ? masterTab === 'research'
          ? 'research'
          : masterTab === 'code'
          ? 'code'
          : 'master'
        : activeProvider.mode === 'research'
        ? 'research'
        : 'master';

    try {
      const res = await serverlessMotherlandAIEngine.generateReply({
        providerId: activeProviderId,
        message: cleanPrompt,
        history: [...activeThread.messages, userMsg],
        imageDataUrl: imgSnap,
        fileText: fileSnap,
        capabilityMode: resolvedCapability,
        useSearch: resolvedCapability === 'research',
      });
      const aiMsg: AIChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        sources: res.sources,
        modelLabel: res.modelLabel,
        createdAt: new Date().toISOString(),
      };
      serverlessMotherlandAIEngine.appendMessages(activeThread.id, [aiMsg]);
      setThreads(serverlessMotherlandAIEngine.getThreads(activeProviderId));

      if (autoSpeak || forceVoiceReply || isVoiceModeActive) {
        void speakReply(aiMsg.content, aiMsg.id);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRegenerateLast = async () => {
    if (!activeThread || isGenerating) return;
    const lastUser = [...activeThread.messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    setIsGenerating(true);
    try {
      const res = await serverlessMotherlandAIEngine.generateReply({
        providerId: activeProviderId,
        message: lastUser.content,
        history: activeThread.messages.slice(0, -1),
        imageDataUrl: lastUser.imageDataUrl,
        capabilityMode: isVoiceModeActive ? 'voice' : 'master',
      });
      const aiMsg: AIChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        sources: res.sources,
        modelLabel: res.modelLabel,
        createdAt: new Date().toISOString(),
      };
      serverlessMotherlandAIEngine.replaceLastAssistantMessage(activeThread.id, aiMsg);
      setThreads(serverlessMotherlandAIEngine.getThreads(activeProviderId));
    } finally {
      setIsGenerating(false);
    }
  };

  const MASTER_MODES: Array<{ id: MasterToolTab; label: string; icon: React.ReactNode }> = [
    { id: 'master', label: 'Master (সবগুলো)', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'research', label: 'ওয়েব সার্চ', icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'code', label: 'কোড ও গণিত', icon: <Code2 className="w-3.5 h-3.5" /> },
    { id: 'voice', label: 'ভয়েস কথা', icon: <Mic className="w-3.5 h-3.5" /> },
    { id: 'design', label: 'পোস্টার ডিজাইন', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'art', label: 'এআই আর্ট', icon: <Wand2 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      data-testid="motherland-ai-workspace"
      className="fixed inset-0 z-[95] bg-[#080B12] text-slate-100 flex flex-col overflow-hidden"
    >
      {/* Top Header */}
      <header className="shrink-0 h-14 px-3 sm:px-4 bg-[#0D111A] border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleCloseWorkspace}
            aria-label="Back to MOTHERLAND"
            title="মূল অ্যাপে ফিরুন"
            className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-200 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="ai-left-pulldown-menu-btn"
            onClick={() => setIsLeftDrawerOpen((v) => !v)}
            aria-expanded={isLeftDrawerOpen}
            className="min-h-[42px] px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 inline-flex items-center gap-2 transition-colors min-w-0"
          >
            <AIProviderIcon providerId={activeProvider.id} size="sm" />
            <div className="text-left min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-white truncate flex items-center gap-1.5 whitespace-nowrap">
                <span className="truncate max-w-[150px] sm:max-w-none">{activeProvider.name}</span>
                <ChevronDown
                  className={`w-4 h-4 text-amber-300 transition-transform duration-200 shrink-0 ${
                    isLeftDrawerOpen ? 'rotate-180' : ''
                  }`}
                />
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="madam-smartclass-launcher-btn"
            onClick={openMadamSmartClassFullscreen}
            title="Madam SmartClass 3D · লাইভ স্মার্টবোর্ড ক্লাসরুম"
            className="min-h-[40px] pl-1.5 pr-2.5 py-1 rounded-xl bg-gradient-to-r from-cyan-500/20 via-teal-500/15 to-emerald-500/20 hover:from-cyan-500/30 hover:to-emerald-500/30 border border-cyan-400/50 text-xs font-extrabold text-cyan-100 inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-all shadow-[0_0_16px_rgba(34,211,238,0.18)]"
          >
            <img
              src={madamSmartClassLogo}
              alt="Madam SmartClass 3D"
              className="w-7 h-7 rounded-lg object-cover border border-cyan-300/60 shrink-0"
            />
            <span className="hidden sm:inline">Madam SmartClass 3D</span>
            <span className="sm:hidden">SmartClass</span>
          </button>

          {!isCanvasWorkspace && !isArtWorkspace && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (speakingMsgId) stopActiveTts();
                  setAutoSpeak((v) => !v);
                }}
                title={autoSpeak ? 'অটো-ভয়েস চালু আছে' : 'অটো-ভয়েস চালু করুন'}
                className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  autoSpeak || isVoiceModeActive
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                }`}
              >
                {autoSpeak || isVoiceModeActive ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                <span className="hidden md:inline">ভয়েস উত্তর</span>
              </button>

              <button
                type="button"
                onClick={handleNewChat}
                className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">নতুন চ্যাট</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleCloseWorkspace}
            aria-label="Close MOTHERLAND AI"
            className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Master AI Unified Capability Bar */}
      {activeProviderId === 'motherland' && (
        <div className="shrink-0 bg-[#0B101B] border-b border-white/10 px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {MASTER_MODES.map((m) => {
            const active = masterTab === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMasterTab(m.id);
                  if (m.id === 'voice') {
                    setAutoSpeak(true);
                  }
                }}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'bg-white/5 hover:bg-white/10 text-slate-300'
                }`}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content + Left Pull-Down Drawer */}
      <div className="relative flex-1 flex overflow-hidden">
        {isLeftDrawerOpen && (
          <>
            <div
              onClick={() => setIsLeftDrawerOpen(false)}
              className="fixed inset-x-0 bottom-0 top-14 bg-black/65 z-20 lg:hidden"
            />
            <aside
              data-testid="ai-left-drawer-panel"
              className="absolute lg:relative top-0 left-0 bottom-0 w-72 max-w-[85vw] bg-[#0D111A] border-r border-white/10 z-30 flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="p-3 border-b border-white/10 flex items-center justify-between">
                <span className="text-[11px] font-bold tracking-wider uppercase text-slate-400">
                  সব এআই ও মাস্টার মোড
                </span>
                {currentUser && (
                  <span className="text-[11px] text-amber-300 font-semibold truncate max-w-[110px]">
                    {currentUser.displayName}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
                  <button
                  type="button"
                  data-testid="madam-smartclass-drawer-btn"
                  onClick={() => {
                    setIsLeftDrawerOpen(false);
                    openMadamSmartClassFullscreen();
                  }}
                  className="w-full p-2.5 rounded-xl bg-gradient-to-r from-cyan-500/20 to-emerald-500/15 hover:from-cyan-500/30 hover:to-emerald-500/25 border border-cyan-400/45 flex items-center gap-2.5 text-left transition-all"
                >
                  <img
                    src={madamSmartClassLogo}
                    alt="Madam SmartClass 3D"
                    className="w-9 h-9 rounded-lg object-cover border border-cyan-300/60 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-white truncate">Madam SmartClass 3D</div>
                    <div className="text-[10px] text-cyan-300 truncate">লাইভ 3D ম্যাডাম ও স্মার্টবোর্ড</div>
                  </div>
                </button>

                <div className="grid grid-cols-1 gap-1">
                  {AI_PROVIDERS.map((p) => {
                    const selected = p.id === activeProviderId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`ai-provider-btn-${p.id}`}
                        onClick={() => handleSelectProvider(p.id)}
                        className={`w-full min-h-[44px] px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
                          selected
                            ? 'bg-amber-500/15 border border-amber-400/45 text-white'
                            : 'hover:bg-white/5 border border-transparent text-slate-300'
                        }`}
                      >
                        <AIProviderIcon providerId={p.id} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold truncate">{p.name}</div>
                          <div className="text-[10px] text-slate-400 truncate">{p.tagline}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {!isCanvasWorkspace && !isArtWorkspace && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-bold text-slate-400">সাম্প্রতিক চ্যাট</span>
                      <button
                        type="button"
                        onClick={handleNewChat}
                        className="text-[11px] font-bold text-amber-300 hover:text-amber-200"
                      >
                        + নতুন
                      </button>
                    </div>
                    {threads.map((thr) => (
                      <div
                        key={thr.id}
                        onClick={() => {
                          setActiveThreadId(thr.id);
                          setIsLeftDrawerOpen(false);
                        }}
                        className={`min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer text-xs ${
                          thr.id === activeThread?.id
                            ? 'bg-white/10 text-white font-semibold'
                            : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                        }`}
                      >
                        <span className="truncate">{thr.title}</span>
                        <button
                          type="button"
                          onClick={(e) => handleDeleteThread(thr.id, e)}
                          aria-label="Delete thread"
                          className="p-1 text-slate-500 hover:text-rose-400 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </>
        )}

        {/* Active Workspace View */}
        <main className="flex-1 flex flex-col overflow-hidden bg-[#080B12]">
          {isCanvasWorkspace ? (
            <div className="flex-1 overflow-y-auto">
              <CanvaEmbeddedStudio />
            </div>
          ) : isArtWorkspace ? (
            <div className="flex-1 overflow-y-auto">
              <LeonardoEmbeddedStudio />
            </div>
          ) : (
            <>
              {/* Dedicated Voice Chat Bar inside Voice Mode */}
              {isVoiceModeActive && (
                <div className="shrink-0 bg-[#0D1422] border-b border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleVoiceInput(true)}
                      disabled={isTranscribingAudio || isGenerating}
                      className={`min-h-[44px] px-4 rounded-xl font-extrabold text-xs inline-flex items-center gap-2 transition-all whitespace-nowrap shrink-0 ${
                        isListeningVoice
                          ? 'bg-rose-500 text-white shadow-lg'
                          : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                      }`}
                    >
                      {isListeningVoice ? (
                        <>
                          <MicOff className="w-4 h-4" />
                          <span>শুনছি... থামাতে চাপুন</span>
                        </>
                      ) : isTranscribingAudio ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>কথা বোঝা হচ্ছে...</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4" />
                          <span>ভয়েসে কথা বলুন</span>
                        </>
                      )}
                    </button>

                    {speakingMsgId && (
                      <button
                        type="button"
                        onClick={stopActiveTts}
                        className="min-h-[40px] px-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>কথা থামান</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setVoiceLang((l) => (l === 'bn-BD' ? 'en-US' : 'bn-BD'))}
                      className="min-h-[36px] px-2.5 rounded-lg bg-white/5 border border-white/10 text-slate-200 font-semibold whitespace-nowrap shrink-0"
                    >
                      {voiceLang === 'bn-BD' ? 'ভাষা: বাংলা' : 'Lang: English'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceGender((g) => (g === 'male' ? 'female' : 'male'))}
                      className="min-h-[36px] px-2.5 rounded-lg bg-white/5 border border-white/10 text-slate-200 font-semibold whitespace-nowrap shrink-0"
                    >
                      {voiceGender === 'male' ? 'কণ্ঠ: পুরুষ' : 'কণ্ঠ: নারী'}
                    </button>
                  </div>
                </div>
              )}

              {/* Messages Stream */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-4">
                {(!activeThread || activeThread.messages.length === 0) && (
                  <div className="max-w-2xl mx-auto pt-6 sm:pt-12 text-center space-y-6">
                    <div className="inline-flex flex-col items-center gap-3">
                      <AIProviderIcon providerId={activeProvider.id} size="md" />
                      <div>
                        <h2 className="text-xl sm:text-2xl font-black text-white">{activeProvider.name}</h2>
                        <p className="text-xs sm:text-sm text-slate-400 mt-1">{activeProvider.tagline}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                      {activeProvider.starters.map((st, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => void handleSend(st.prompt)}
                          className="min-h-[60px] p-3.5 rounded-2xl bg-[#101624] hover:bg-[#161F33] border border-white/10 transition-colors"
                        >
                          <div className="text-xs font-extrabold text-amber-300">{st.title}</div>
                          <div className="text-xs text-slate-300 mt-1 line-clamp-2">{st.prompt}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="max-w-3xl mx-auto space-y-4">
                  {(activeThread?.messages || []).map((msg, idx, arr) => {
                    const isUser = msg.role === 'user';
                    const isLastAssistant = !isUser && idx === arr.length - 1;
                    const isSpeakingThis = speakingMsgId === msg.id;
                    return (
                      <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${
                            isUser
                              ? 'bg-[#1D283A] border border-white/10 text-white'
                              : 'bg-[#0F1522] border border-white/10 text-slate-100'
                          }`}
                        >
                          {!isUser && (
                            <div className="flex items-center gap-2 mb-2">
                              <AIProviderIcon providerId={activeProvider.id} size="sm" />
                              <span className="text-xs font-extrabold text-slate-200">{activeProvider.name}</span>
                            </div>
                          )}

                          {msg.imageDataUrl && (
                            <img
                              src={msg.imageDataUrl}
                              alt={msg.fileName || 'Attachment'}
                              className="max-h-56 rounded-xl mb-2 border border-white/10 object-contain"
                            />
                          )}
                          {msg.fileName && !msg.imageDataUrl && (
                            <div className="text-[11px] font-mono text-amber-200 bg-black/30 px-2.5 py-1 rounded-lg mb-2 inline-block">
                              {msg.fileName}
                            </div>
                          )}

                          {isUser ? (
                            <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                          ) : (
                            <SafeMarkdownText content={msg.content} />
                          )}

                          {msg.sources && msg.sources.length > 0 && (
                            <div className="mt-3 pt-2.5 border-t border-white/10 space-y-1.5">
                              <div className="text-[11px] font-bold text-teal-300">তথ্যসূত্র (Sources)</div>
                              <div className="flex flex-wrap gap-1.5">
                                {msg.sources.map((src, sIdx) => (
                                  <a
                                    key={sIdx}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-sky-300"
                                  >
                                    <span>[{sIdx + 1}]</span>
                                    <span className="truncate max-w-[160px]">{src.title}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}

                          {!isUser && (
                            <div className="mt-2.5 pt-2 border-t border-white/5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(msg.content);
                                  setCopiedMsgId(msg.id);
                                  window.setTimeout(() => setCopiedMsgId(null), 1500);
                                }}
                                className="px-2 py-1 rounded-lg hover:bg-white/5 hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                {copiedMsgId === msg.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>{copiedMsgId === msg.id ? 'কপি হয়েছে' : 'কপি'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void speakReply(msg.content, msg.id)}
                                className={`px-2 py-1 rounded-lg inline-flex items-center gap-1 whitespace-nowrap ${
                                  isSpeakingThis
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'hover:bg-white/5 hover:text-white'
                                }`}
                              >
                                {isSpeakingThis ? (
                                  <Square className="w-3.5 h-3.5 fill-current" />
                                ) : (
                                  <Volume2 className="w-3.5 h-3.5" />
                                )}
                                <span>{isSpeakingThis ? 'থামান' : 'শুনুন'}</span>
                              </button>
                              {isLastAssistant && (
                                <button
                                  type="button"
                                  onClick={() => void handleRegenerateLast()}
                                  className="px-2 py-1 rounded-lg hover:bg-white/5 hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>আবার লিখুন</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {isGenerating && (
                    <div className="flex justify-start">
                      <div className="rounded-2xl px-4 py-3 bg-[#0F1522] border border-white/10 inline-flex items-center gap-2 text-xs text-slate-300">
                        <Loader2 className="w-4 h-4 animate-spin text-amber-300" />
                        <span>{activeProvider.name} উত্তর তৈরি করছে...</span>
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </div>

              {/* Composer Bar */}
              <div className="shrink-0 p-3 sm:p-4 bg-[#0D111A] border-t border-white/10">
                <div className="max-w-3xl mx-auto space-y-2">
                  {voiceNotice && (
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-200">
                      <span>{voiceNotice}</span>
                      <button
                        type="button"
                        onClick={() => setVoiceNotice(null)}
                        className="p-1 text-amber-300 hover:text-white shrink-0"
                        aria-label="Dismiss notice"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {(attachedImage || attachedFileName) && (
                    <div className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-xl p-2">
                      {attachedImage && (
                        <img src={attachedImage} alt="Preview" className="w-11 h-11 rounded-lg object-cover" />
                      )}
                      <span className="text-xs text-slate-200 truncate flex-1">{attachedFileName || 'সংযুক্ত ফাইল'}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachedImage(undefined);
                          setAttachedFileName(undefined);
                          setAttachedFileText(undefined);
                        }}
                        className="p-1.5 text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-end gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.txt,.md,.json,.csv,.js,.ts,.tsx,.py"
                      className="hidden"
                      onChange={handleFilePicked}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Attach image or document"
                      title="ছবি বা ফাইল যোগ করুন"
                      className="w-11 h-11 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-300 hover:text-white shrink-0"
                    >
                      <ImagePlus className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleVoiceInput(isVoiceModeActive)}
                      disabled={isTranscribingAudio}
                      aria-label="Voice input"
                      title={isListeningVoice ? 'রেকর্ডিং বন্ধ করুন' : 'ভয়েসে বলুন'}
                      className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                        isListeningVoice
                          ? 'bg-rose-500/25 border-rose-400 text-rose-300'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {isTranscribingAudio ? (
                        <Loader2 className="w-5 h-5 animate-spin text-amber-300" />
                      ) : isListeningVoice ? (
                        <MicOff className="w-5 h-5" />
                      ) : (
                        <Mic className="w-5 h-5" />
                      )}
                    </button>

                    <textarea
                      rows={1}
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      placeholder={`${activeProvider.name}-কে লিখুন বা মাইকে বলুন...`}
                      className="flex-1 min-h-[44px] max-h-36 px-3.5 py-2.5 rounded-xl bg-[#131A29] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 resize-none"
                    />

                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={isGenerating || (!inputText.trim() && !attachedImage && !attachedFileText)}
                      aria-label="Send message"
                      className="w-11 h-11 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 flex items-center justify-center shrink-0 transition-colors"
                    >
                      <Send className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {showMadamSmartClass && (
        <MadamSmartClassWorkspace onClose={() => setShowMadamSmartClass(false)} />
      )}
    </div>
  );
};
