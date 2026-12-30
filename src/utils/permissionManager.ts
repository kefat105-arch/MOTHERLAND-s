export type AppPermissionKey = 'microphone' | 'camera' | 'geolocation' | 'fullscreen';

export type StoredPermissionDecision = 'granted' | 'denied' | 'unknown';

const STORAGE_KEY = 'motherland_permission_decisions_v1';

type DecisionMap = Partial<Record<AppPermissionKey, StoredPermissionDecision>>;

function loadDecisions(): DecisionMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDecision(key: AppPermissionKey, val: StoredPermissionDecision): void {
  if (typeof window === 'undefined') return;
  try {
    const cur = loadDecisions();
    cur[key] = val;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cur));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredPermissionDecision(key: AppPermissionKey): StoredPermissionDecision {
  return loadDecisions()[key] || 'unknown';
}

export async function queryBrowserPermission(
  name: 'microphone' | 'camera' | 'geolocation'
): Promise<PermissionState | 'unsupported'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unsupported';
  }
  try {
    const res = await navigator.permissions.query({ name: name as PermissionName });
    if (res.state === 'granted') saveDecision(name, 'granted');
    if (res.state === 'denied') saveDecision(name, 'denied');
    return res.state;
  } catch {
    return 'unsupported';
  }
}

export function isPermissionDeniedError(err: unknown): boolean {
  const name = (err as any)?.name || '';
  const msg = String((err as any)?.message || '');
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError' ||
    /denied|permission|not allowed/i.test(msg)
  );
}

// ---------------------------------------------------------------------------
// Warm Reusable Audio Stream & AudioContext (One-time Mic Allow per session)
// ---------------------------------------------------------------------------

let warmMicStream: MediaStream | null = null;
let pendingMicRequest: Promise<MediaStream | null> | null = null;
let sharedOutputAudioCtx: AudioContext | null = null;

function hasLiveTracks(stream: MediaStream | null): boolean {
  if (!stream) return false;
  const tracks = stream.getAudioTracks();
  return tracks.length > 0 && tracks.some((t) => t.readyState === 'live');
}

export function getSharedAudioContext(sampleRate = 24000): AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return undefined;
  try {
    if (!sharedOutputAudioCtx || sharedOutputAudioCtx.state === 'closed') {
      sharedOutputAudioCtx = new AudioCtx({ sampleRate });
    }
    if (sharedOutputAudioCtx.state === 'suspended') {
      void sharedOutputAudioCtx.resume().catch(() => {});
    }
    return sharedOutputAudioCtx;
  } catch {
    return undefined;
  }
}

/**
 * Ensures microphone permission is requested ONCE and reused cleanly without re-prompting.
 * Returns a fresh cloned MediaStream whose caller can safely stop its own cloned tracks
 * without losing the warm underlying permission in the session.
 */
export async function ensureOneTimeMicrophone(options?: {
  explicit?: boolean;
  timeoutMs?: number;
  constraints?: MediaTrackConstraints;
}): Promise<MediaStream | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return null;
  }

  const explicit = Boolean(options?.explicit);

  // 1. Reuse existing live session mic stream immediately (ZERO browser prompt)
  if (hasLiveTracks(warmMicStream)) {
    const cloned = warmMicStream!.clone();
    cloned.getAudioTracks().forEach((t) => {
      t.enabled = true;
    });
    return cloned;
  }

  // 2. Check browser permission API + previous denial so background auto-joins never nag repeatedly
  const browserState = await queryBrowserPermission('microphone');
  const stored = getStoredPermissionDecision('microphone');
  if (browserState === 'denied' || (!explicit && stored === 'denied' && browserState !== 'granted')) {
    return null;
  }

  // 3. Deduplicate concurrent calls
  if (pendingMicRequest) {
    const shared = await pendingMicRequest;
    return shared ? shared.clone() : null;
  }

  const audioConstraints: MediaTrackConstraints = options?.constraints || {
    channelCount: 1,
    sampleRate: 16000,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  pendingMicRequest = (async () => {
    try {
      const reqPromise = navigator.mediaDevices
        .getUserMedia({ audio: audioConstraints, video: false })
        .catch((err) => {
          if (isPermissionDeniedError(err)) {
            saveDecision('microphone', 'denied');
            throw err;
          }
          // Retry once with generic audio:true ONLY for hardware constraint mismatch, never on permission denial
          return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        });

      const stream = options?.timeoutMs
        ? await Promise.race([
            reqPromise,
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), options.timeoutMs)),
          ])
        : await reqPromise;

      if (stream) {
        warmMicStream = stream;
        saveDecision('microphone', 'granted');
        // Keep underlying warm tracks muted until active clones consume them
        warmMicStream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        return warmMicStream;
      }
      return null;
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        saveDecision('microphone', 'denied');
      }
      return null;
    } finally {
      pendingMicRequest = null;
    }
  })();

  const base = await pendingMicRequest;
  if (!base) return null;
  const cloned = base.clone();
  cloned.getAudioTracks().forEach((t) => {
    t.enabled = true;
  });
  return cloned;
}

/**
 * Stops a consumer clone cleanly while keeping the granted session microphone warm
 * so re-entering calls never triggers another permission dialog.
 */
export function releaseMicrophoneStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  if (stream === warmMicStream) {
    stream.getAudioTracks().forEach((t) => {
      t.enabled = false;
    });
    return;
  }
  stream.getTracks().forEach((t) => t.stop());
}

/**
 * One-time camera request wrapper that never fires duplicate permission popups on denial.
 */
export async function requestCameraOnce(
  constraints: MediaStreamConstraints,
  fallbackVideoOnly: MediaStreamConstraints = { video: true, audio: false }
): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera unavailable');
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    saveDecision('camera', 'granted');
    if (constraints.audio) saveDecision('microphone', 'granted');
    return stream;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      saveDecision('camera', 'denied');
      throw err;
    }
    const fallback = await navigator.mediaDevices.getUserMedia(fallbackVideoOnly);
    saveDecision('camera', 'granted');
    return fallback;
  }
}

export async function requestFullscreenOnce(el?: HTMLElement | null): Promise<void> {
  if (typeof document === 'undefined') return;
  const target = el || document.documentElement;
  if (document.fullscreenElement || !target?.requestFullscreen) return;
  try {
    await target.requestFullscreen();
    saveDecision('fullscreen', 'granted');
  } catch {
    // silently ignore user-gesture / browser fullscreen restrictions
  }
}

export function requestGeolocationOnce(
  onSuccess: PositionCallback,
  onError?: PositionErrorCallback,
  options?: PositionOptions
): void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      saveDecision('geolocation', 'granted');
      onSuccess(pos);
    },
    (err) => {
      if (err.code === err.PERMISSION_DENIED) {
        saveDecision('geolocation', 'denied');
      }
      onError?.(err);
    },
    options
  );
}
