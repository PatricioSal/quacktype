type AudioContextConstructor = typeof AudioContext;

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }

  if (sharedAudioContext) {
    return sharedAudioContext;
  }

  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor })
      .webkitAudioContext;

  if (!AudioCtx) {
    return null;
  }

  try {
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

function getReadyAudioContext(): AudioContext | null {
  const ctx = getAudioContext();
  if (!ctx) {
    return null;
  }

  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }

  return ctx;
}

function scheduleTone(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startTime: number;
    durationSec: number;
    stopPaddingSec?: number;
    gainPeak: number;
  },
): void {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();

  oscillator.type = options.type;
  oscillator.frequency.setValueAtTime(options.startFreq, options.startTime);
  if (options.endFreq !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(
      options.endFreq,
      options.startTime + options.durationSec,
    );
  }

  gain.gain.setValueAtTime(options.gainPeak, options.startTime);
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    options.startTime + options.durationSec,
  );

  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(options.startTime);
  oscillator.stop(
    options.startTime + options.durationSec + (options.stopPaddingSec ?? 0.005),
  );
}

/**
 * Plays a subtle synthesized mechanical key-click via the Web Audio API.
 * Safely no-ops in SSR, jsdom, or environments without AudioContext support.
 */
export function playKeyClick(kind: "normal" | "error" = "normal"): void {
  const ctx = getReadyAudioContext();
  if (!ctx) {
    return;
  }

  try {
    const now = ctx.currentTime;
    if (kind === "error") {
      scheduleTone(ctx, {
        type: "triangle",
        startFreq: 145,
        endFreq: 85,
        startTime: now,
        durationSec: 0.045,
        gainPeak: 0.065,
      });
      return;
    }

    scheduleTone(ctx, {
      type: "triangle",
      startFreq: 310,
      endFreq: 115,
      startTime: now,
      durationSec: 0.028,
      stopPaddingSec: 0.004,
      gainPeak: 0.05,
    });
  } catch {
    // Ignore audio synthesis errors so keystrokes are never interrupted.
  }
}

/**
 * Plays countdown tick (660 Hz sine) or race-start chime (880 Hz -> 1320 Hz two-tone)
 * via the Web Audio API. Safely no-ops in SSR, jsdom, or without AudioContext.
 */
export function playCountdownBeep(kind: "tick" | "go"): void {
  const ctx = getReadyAudioContext();
  if (!ctx) {
    return;
  }

  try {
    const now = ctx.currentTime;
    if (kind === "tick") {
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 660,
        startTime: now,
        durationSec: 0.12,
        gainPeak: 0.12,
      });
      return;
    }

    scheduleTone(ctx, {
      type: "sine",
      startFreq: 880,
      startTime: now,
      durationSec: 0.14,
      gainPeak: 0.14,
    });
    scheduleTone(ctx, {
      type: "sine",
      startFreq: 1320,
      startTime: now + 0.1,
      durationSec: 0.25,
      gainPeak: 0.14,
    });
  } catch {
    // Ignore audio synthesis errors so race countdown/start is never interrupted.
  }
}
