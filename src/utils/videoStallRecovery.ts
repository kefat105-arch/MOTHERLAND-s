// Gentle, non-destructive video playback stall recovery.
// Never wipes decoded buffers (no video.load()), never re-seeks currentTime mid-stream,
// and never forces video.muted = true. Only resumes play() when the browser pauses unexpectedly.

interface StallWatchState {
  timer: number | null;
  lastTime: number;
  lastSrc: string;
}

const stallStates = new WeakMap<HTMLVideoElement, StallWatchState>();
const recoveringVideos = new WeakSet<HTMLVideoElement>();

export function isVideoRecoveringStall(video: HTMLVideoElement | null | undefined): boolean {
  if (!video) return false;
  return recoveringVideos.has(video);
}

function getState(video: HTMLVideoElement): StallWatchState {
  const src = video.currentSrc || video.getAttribute('src') || '';
  let st = stallStates.get(video);
  if (!st) {
    st = { timer: null, lastTime: 0, lastSrc: src };
    stallStates.set(video, st);
  } else if (st.lastSrc !== src) {
    if (st.timer !== null) window.clearTimeout(st.timer);
    st.timer = null;
    st.lastSrc = src;
  }
  return st;
}

export function clearVideoStallRecovery(video: HTMLVideoElement | null): void {
  if (!video) return;
  const st = stallStates.get(video);
  if (st && st.timer !== null) {
    window.clearTimeout(st.timer);
    st.timer = null;
  }
}

function safeResumePlay(video: HTMLVideoElement, onRecovered?: () => void): void {
  if (!video.isConnected || video.ended) return;
  recoveringVideos.add(video);
  video
    .play()
    .then(() => {
      onRecovered?.();
    })
    .catch(() => {
      // Preserve existing audio/mute state; never forcibly mute mid-playback.
    })
    .finally(() => {
      window.setTimeout(() => {
        recoveringVideos.delete(video);
      }, 250);
    });
}

export function handleVideoStallOrWait(
  video: HTMLVideoElement | null,
  options?: {
    isExpectedPlaying?: () => boolean;
    onRecovered?: () => void;
  }
): void {
  if (!video || !video.isConnected || recoveringVideos.has(video) || video.ended) return;
  if (options?.isExpectedPlaying && !options.isExpectedPlaying()) return;

  if (video.paused && video.readyState >= 2) {
    safeResumePlay(video, options?.onRecovered);
  }

  const st = getState(video);
  if (st.timer !== null) return;

  st.lastTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;

  // Multi-stage gentle check after natural buffer catch-up: nudge play() cleanly whenever browser left it paused
  const scheduleCheck = (delayMs: number, remaining: number) => {
    st.timer = window.setTimeout(() => {
      st.timer = null;
      if (!video.isConnected || recoveringVideos.has(video) || video.ended) return;
      if (options?.isExpectedPlaying && !options.isExpectedPlaying()) return;

      const nowTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      if (Math.abs(nowTime - st.lastTime) > 0.12 && !video.paused && video.readyState >= 3) {
        return;
      }

      if (video.paused && video.readyState >= 2) {
        safeResumePlay(video, options?.onRecovered);
        return;
      }

      if (remaining > 0) {
        scheduleCheck(1400, remaining - 1);
      }
    }, delayMs);
  };

  scheduleCheck(650, 3);
}
