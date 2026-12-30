import type {
  GoogleOverlayPayload,
  ImageOverlayPayload,
  MapOverlayPayload,
  SmartBoardPayload,
  SmartClassConfig,
  StagePosture,
  StageZone,
  TeacherMood,
  YouTubeOverlayPayload,
} from './types';
import {
  ensureOneTimeMicrophone,
  getSharedAudioContext,
  releaseMicrophoneStream,
} from '../utils/permissionManager';

export interface LipSyncLevels {
  energy: number;
  aa: number;
  ee: number;
  oo: number;
  closed: number;
  rms: number;
  low: number;
  mid: number;
  high: number;
  isSpeaking: boolean;
}

export interface LiveClassroomCallbacks {
  onStatusChange?: (status: 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error', detail?: string) => void;
  onInputTranscript?: (text: string) => void;
  onOutputTranscript?: (text: string) => void;
  onBoardUpdate?: (payload: SmartBoardPayload) => void;
  onSvgPatch?: (patch: { reset?: boolean; targetPart?: string; chunk?: string; done?: boolean }) => void;
  onStageControl?: (ctrl: { zone?: StageZone; posture?: StagePosture; pointing?: boolean; writing?: boolean }) => void;
  onMoodUpdate?: (mood: { mood: TeacherMood; angerLevel: number; reason?: string }) => void;
  onMapOverlay?: (payload: MapOverlayPayload) => void;
  onYouTubeOverlay?: (payload: YouTubeOverlayPayload) => void;
  onImageOverlay?: (payload: ImageOverlayPayload) => void;
  onGoogleOverlay?: (payload: GoogleOverlayPayload) => void;
  onTurnComplete?: () => void;
  onSpeakingChange?: (speaking: boolean) => void;
}

function pcm16ToBase64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  const sampleCount = Math.floor(len / 2);
  const out = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export class LiveClassroomClient {
  private ws: WebSocket | null = null;
  private config: SmartClassConfig;
  private callbacks: LiveClassroomCallbacks;

  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private outputGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micProcessor: ScriptProcessorNode | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private playbackEndAtMs = 0;
  private bargeInFrames = 0;

  private micMuted = false;
  private speakerMuted = false;
  private angerBoost = 1;
  private pausedByStudent = false;
  private destroyed = false;
  private continuationTimer: number | null = null;
  private lastTurnHadStudentPause = false;
  private syntheticSpeakUntilMs = 0;
  private syntheticSeed = 0;
  private timeDomainBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));

  constructor(config: SmartClassConfig, callbacks: LiveClassroomCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  public async connect(preUnlockedOutputCtx?: AudioContext, preStream?: MediaStream): Promise<void> {
    this.destroyed = false;
    this.callbacks.onStatusChange?.('connecting');

    this.ensureOutputAudio(preUnlockedOutputCtx);
    await this.setupMicrophone(preStream);

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/live`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'config',
            personaId: this.config.personaId,
            classLevel: this.config.classLevel,
            subject: this.config.subject,
            strictMode: this.config.strictMode,
            text: `ক্লাস শুরু হয়েছে। স্টুডেন্টকে মিষ্টি করে সালাম ও শুভেচ্ছা জানিয়ে স্মার্টবোর্ডে আজকের "${this.config.subject}" ক্লাসের সংক্ষিপ্ত শিরোনাম লিখে শুরু করো।`,
          }),
        );
        this.callbacks.onStatusChange?.('connected');
        settled = true;
        resolve();
      };

      ws.onmessage = (event) => {
        this.handleServerMessage(event.data);
      };

      ws.onerror = () => {
        this.callbacks.onStatusChange?.('error', 'Live server connection error');
        if (!settled) {
          settled = true;
          reject(new Error('Live classroom WebSocket error'));
        }
      };

      ws.onclose = () => {
        if (!this.destroyed) {
          this.callbacks.onStatusChange?.('disconnected');
        }
      };
    });
  }

  private ensureOutputAudio(existingCtx?: AudioContext) {
    if (!this.outputCtx) {
      this.outputCtx = existingCtx || getSharedAudioContext(24000) || null;
    }
    if (!this.outputCtx) return;
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume().catch(() => {});
    }
    if (!this.outputGain) {
      this.outputGain = this.outputCtx.createGain();
      this.outputGain.gain.value = this.speakerMuted ? 0 : this.angerBoost;
      this.analyser = this.outputCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.42;
      this.analyserBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.timeDomainBins = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
      this.outputGain.connect(this.analyser);
      this.analyser.connect(this.outputCtx.destination);
    }
  }

  private async setupMicrophone(existingStream?: MediaStream) {
    try {
      const stream =
        existingStream ||
        (await ensureOneTimeMicrophone({
          explicit: false,
          timeoutMs: 1800,
          constraints: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        }));
      if (!stream) return;
      this.micStream = stream;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.inputCtx = new AudioCtx({ sampleRate: 16000 });
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume().catch(() => {});
      }
      this.micSource = this.inputCtx.createMediaStreamSource(stream);
      this.micProcessor = this.inputCtx.createScriptProcessor(4096, 1, 1);

      this.micProcessor.onaudioprocess = (ev) => {
        if (this.destroyed || this.micMuted || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
          return;
        }
        const channel = ev.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < channel.length; i++) {
          sum += channel[i] * channel[i];
        }
        const rms = Math.sqrt(sum / channel.length);
        const now = performance.now();

        // Echo-tail gate + 3-frame barge-in interrupt
        const isMadamSpeaking = now < this.playbackEndAtMs + 220;
        if (isMadamSpeaking) {
          if (rms > 0.05) {
            this.bargeInFrames += 1;
            if (this.bargeInFrames >= 3) {
              this.stopOutputAudio();
              this.bargeInFrames = 0;
            }
          } else {
            this.bargeInFrames = 0;
            return;
          }
        } else {
          this.bargeInFrames = 0;
        }

        if (rms > 0.008 || !isMadamSpeaking) {
          if (rms > 0.025) {
            this.clearContinuationTimer();
          }
          const b64 = pcm16ToBase64(channel);
          this.ws.send(JSON.stringify({ type: 'audio', data: b64 }));
        }
      };

      this.micSource.connect(this.micProcessor);
      this.micProcessor.connect(this.inputCtx.destination);
    } catch (err) {
      console.warn('[SmartClass] Microphone unavailable, text/upload mode stays active:', err);
    }
  }

  private handleServerMessage(raw: string) {
    try {
      const msg = JSON.parse(raw) as any;
      if (msg.type === 'audio' && msg.data) {
        this.enqueueAudio24k(msg.data);
      } else if (msg.type === 'interrupted') {
        this.stopOutputAudio();
      } else if (msg.type === 'input_transcription' && msg.text) {
        const clean = String(msg.text).trim();
        this.lastTurnHadStudentPause = /\b(stop|pause|wait|hold on)\b|থাম|থামো|একটু দাঁড়|এক মিনিট/i.test(clean);
        this.callbacks.onInputTranscript?.(clean);
      } else if (msg.type === 'output_transcription' && msg.text) {
        this.callbacks.onOutputTranscript?.(String(msg.text));
      } else if (msg.type === 'board_svg_patch') {
        this.callbacks.onSvgPatch?.({
          reset: Boolean(msg.reset),
          targetPart: msg.targetPart,
          chunk: msg.chunk || '',
        });
      } else if (msg.type === 'board_svg_done') {
        this.callbacks.onSvgPatch?.({ done: true, targetPart: msg.targetPart });
      } else if (msg.type === 'tool_call') {
        this.dispatchToolCall(msg.name, msg.args || {});
      } else if (msg.type === 'turn_complete') {
        this.callbacks.onTurnComplete?.();
        this.scheduleLectureContinuation();
      } else if (msg.type === 'error') {
        this.callbacks.onStatusChange?.('error', msg.message);
      }
    } catch (err) {
      console.warn('[SmartClass] Message parse error:', err);
    }
  }

  private dispatchToolCall(name: string, args: Record<string, any>) {
    switch (name) {
      case 'writeOnSmartBoard':
        this.callbacks.onBoardUpdate?.(args as SmartBoardPayload);
        break;
      case 'controlTeacherStage':
        this.callbacks.onStageControl?.({
          zone: args.zone,
          posture: args.posture,
          pointing: args.pointing,
          writing: args.writing,
        });
        break;
      case 'updateTeacherMood': {
        const anger = Math.max(0, Math.min(100, Number(args.angerLevel ?? 0)));
        this.angerBoost = 1 + (anger / 100) * 1.15;
        if (this.outputGain && !this.speakerMuted) {
          this.outputGain.gain.value = this.angerBoost;
        }
        this.callbacks.onMoodUpdate?.({
          mood: (args.mood as TeacherMood) || 'explaining',
          angerLevel: anger,
          reason: args.reason,
        });
        break;
      }
      case 'showSmartBoardMap':
        this.callbacks.onMapOverlay?.(args as MapOverlayPayload);
        break;
      case 'playYouTubeOnBoard':
        this.callbacks.onYouTubeOverlay?.(args as YouTubeOverlayPayload);
        break;
      case 'showSmartBoardImage':
        this.callbacks.onImageOverlay?.(args as ImageOverlayPayload);
        break;
      case 'researchOnGoogle':
        this.callbacks.onGoogleOverlay?.(args as GoogleOverlayPayload);
        break;
      default:
        break;
    }
  }

  private enqueueAudio24k(base64: string) {
    this.ensureOutputAudio();
    if (!this.outputCtx || !this.outputGain) return;

    const pcm = base64Pcm16ToFloat32(base64);
    if (!pcm.length) return;

    const buffer = this.outputCtx.createBuffer(1, pcm.length, 24000);
    buffer.getChannelData(0).set(pcm);

    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputGain);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextPlayTime);
    this.nextPlayTime = startAt + buffer.duration;
    this.playbackEndAtMs = performance.now() + (this.nextPlayTime - now) * 1000;

    this.activeSources.add(src);
    this.callbacks.onSpeakingChange?.(true);

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        this.callbacks.onSpeakingChange?.(false);
      }
    };
    src.start(startAt);
  }

  private clearContinuationTimer() {
    if (this.continuationTimer !== null) {
      window.clearTimeout(this.continuationTimer);
      this.continuationTimer = null;
    }
  }

  private scheduleLectureContinuation() {
    this.clearContinuationTimer();
    if (this.pausedByStudent || this.lastTurnHadStudentPause || this.destroyed) return;
    const waitMs = Math.max(2650, this.playbackEndAtMs - performance.now() + 2650);
    this.continuationTimer = window.setTimeout(() => {
      if (this.destroyed || this.pausedByStudent || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      if (performance.now() < this.playbackEndAtMs + 200) return;
      // Gentle continuation pulse only if lecture is mid-flow and student didn't interrupt
      this.ws.send(
        JSON.stringify({
          type: 'text',
          text: '[System: যদি আজকের ব্যাখ্যার পরবর্তী গুরুত্বপূর্ণ ধাপ বা উদাহরণ বাকি থাকে তবে সংক্ষেপে এগিয়ে নাও, অথবা স্টুডেন্টের প্রশ্ন জানতে চাও।]',
        }),
      );
    }, Math.min(waitMs, 5500));
  }

  /**
   * Speaks fallback HTTP reply through EdgeTTS (/api/teacher/speak) -> WebAudio AnalyserNode
   * so lip-sync, mouth movement, and facial expressions work identically without Live WebSocket.
   */
  public async speakViaTtsOrSynth(text: string): Promise<void> {
    const clean = text.trim();
    if (!clean || this.destroyed) return;
    this.stopOutputAudio();
    this.ensureOutputAudio();

    const estDurationMs = Math.min(22000, Math.max(2000, clean.length * 72));
    this.syntheticSeed = Math.random() * 10;

    if (!this.speakerMuted) {
      try {
        const res = await fetch('/api/teacher/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean }),
        });
        if (res.ok && !this.destroyed && this.outputCtx && this.outputGain) {
          const arr = await res.arrayBuffer();
          const decoded = await this.outputCtx.decodeAudioData(arr);
          const src = this.outputCtx.createBufferSource();
          src.buffer = decoded;
          src.connect(this.outputGain);
          const now = this.outputCtx.currentTime;
          const startAt = Math.max(now + 0.02, this.nextPlayTime);
          this.nextPlayTime = startAt + decoded.duration;
          this.playbackEndAtMs = performance.now() + (this.nextPlayTime - now) * 1000;
          this.activeSources.add(src);
          this.callbacks.onSpeakingChange?.(true);
          src.onended = () => {
            this.activeSources.delete(src);
            if (this.activeSources.size === 0) {
              this.callbacks.onSpeakingChange?.(false);
            }
          };
          src.start(startAt);
          return;
        }
      } catch {
        // Fall through to synthetic lip cadence + browser speechSynthesis
      }
    }

    // Synthetic syllabic lip-sync cadence if audio buffer failed or muted
    this.syntheticSpeakUntilMs = performance.now() + estDurationMs;
    this.callbacks.onSpeakingChange?.(true);
    try {
      if (!this.speakerMuted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(clean);
        utt.lang = /[\u0980-\u09FF]/.test(clean) ? 'bn-BD' : 'en-US';
        utt.rate = 0.98;
        utt.onend = () => {
          this.syntheticSpeakUntilMs = 0;
          this.callbacks.onSpeakingChange?.(false);
        };
        window.speechSynthesis.speak(utt);
      }
    } catch {}
  }

  public stopOutputAudio() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {}
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextPlayTime = this.outputCtx.currentTime;
    }
    this.playbackEndAtMs = 0;
    this.syntheticSpeakUntilMs = 0;
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    this.callbacks.onSpeakingChange?.(false);
  }

  public getLipSyncLevels(): LipSyncLevels {
    const nowMs = performance.now();
    const audioPlaying = this.activeSources.size > 0 || nowMs < this.playbackEndAtMs + 60;
    const synthPlaying = nowMs < this.syntheticSpeakUntilMs;

    if (!audioPlaying && synthPlaying) {
      const t = nowMs * 0.001 + this.syntheticSeed;
      const syllable = Math.max(0, Math.sin(t * 14.5) * 0.55 + Math.cos(t * 23.0) * 0.35 + 0.35);
      const pauseGate = Math.sin(t * 2.7) > -0.55 ? 1 : 0.12;
      const env = Math.min(0.92, syllable * pauseGate);
      const vowelPhase = (Math.sin(t * 4.8) + 1) * 0.5;
      const aa = env * (0.45 + 0.5 * vowelPhase);
      const ee = env * (0.3 + 0.45 * (1 - vowelPhase));
      const oo = env * Math.max(0, Math.cos(t * 6.2) * 0.6);
      const closed = Math.max(0, 1 - env * 1.45);
      return {
        energy: env,
        aa,
        ee,
        oo,
        closed,
        rms: env,
        low: aa,
        mid: ee,
        high: ee * 0.6,
        isSpeaking: true,
      };
    }

    if (!this.analyser || !audioPlaying) {
      return { energy: 0, aa: 0, ee: 0, oo: 0, closed: 1, rms: 0, low: 0, mid: 0, high: 0, isSpeaking: false };
    }

    this.analyser.getByteFrequencyData(this.analyserBins);
    this.analyser.getByteTimeDomainData(this.timeDomainBins);

    // Time-domain RMS for crisp syllabic jaw bounce
    let sqSum = 0;
    for (let i = 0; i < this.timeDomainBins.length; i++) {
      const norm = (this.timeDomainBins[i] - 128) / 128;
      sqSum += norm * norm;
    }
    const timeRms = Math.min(1, Math.sqrt(sqSum / this.timeDomainBins.length) * 3.8);

    const len = this.analyserBins.length;
    let low = 0;
    let mid = 0;
    let high = 0;
    for (let i = 0; i < len; i++) {
      const v = this.analyserBins[i] / 255;
      if (i < 10) low += v;
      else if (i < 32) mid += v;
      else high += v;
    }
    low = Math.min(1, (low / 10) * 1.65);
    mid = Math.min(1, (mid / 22) * 1.9);
    high = Math.min(1, (high / Math.max(1, len - 32)) * 2.2);

    const rms = Math.min(1, Math.max(timeRms, low * 0.55 + mid * 0.55 + high * 0.3));
    const aa = Math.min(1, timeRms * 0.65 + low * 0.75 + mid * 0.35);
    const ee = Math.min(1, mid * 0.8 + high * 0.55);
    const oo = Math.max(0, Math.min(1, low * 0.9 - high * 0.25));
    const closed = Math.max(0, 1 - rms * 1.45);
    return {
      energy: rms,
      aa,
      ee,
      oo,
      closed,
      rms,
      low,
      mid,
      high,
      isSpeaking: true,
    };
  }

  public sendText(text: string) {
    this.pausedByStudent = /\b(stop|pause|wait)\b|থাম|থামো/i.test(text);
    this.lastTurnHadStudentPause = this.pausedByStudent;
    this.clearContinuationTimer();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'text', text }));
    }
  }

  public sendImageProblem(base64DataUrl: string, mimeType: string, prompt?: string) {
    this.clearContinuationTimer();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'image', data: base64DataUrl, mimeType, prompt }));
    }
  }

  public sendMapResult(summaryText: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'text',
          text: `[Map Telemetry: ${summaryText}] এই অনুযায়ী স্টুডেন্টকে বাংলায় বুঝিয়ে বলো।`,
        }),
      );
    }
  }

  public updateConfig(next: Partial<SmartClassConfig>) {
    this.config = { ...this.config, ...next };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'config',
          personaId: this.config.personaId,
          classLevel: this.config.classLevel,
          subject: this.config.subject,
          strictMode: this.config.strictMode,
        }),
      );
    }
  }

  public setMicMuted(muted: boolean) {
    this.micMuted = muted;
  }

  public setSpeakerMuted(muted: boolean) {
    this.speakerMuted = muted;
    if (this.outputGain) {
      this.outputGain.gain.value = muted ? 0 : this.angerBoost;
    }
  }

  public disconnect() {
    this.destroyed = true;
    this.clearContinuationTimer();
    this.stopOutputAudio();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'end' }));
        }
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    if (this.micProcessor) {
      try {
        this.micProcessor.disconnect();
      } catch {}
      this.micProcessor = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {}
      this.micSource = null;
    }
    if (this.micStream) {
      releaseMicrophoneStream(this.micStream);
      this.micStream = null;
    }
    if (this.inputCtx) {
      void this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }
    // Keep shared session AudioContext intact; only disconnect our gain node
    if (this.outputGain) {
      try {
        this.outputGain.disconnect();
      } catch {}
      this.outputGain = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {}
      this.analyser = null;
    }
    this.outputCtx = null;
  }
}
