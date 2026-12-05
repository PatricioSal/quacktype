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

/**
 * Plays a subtle synthesized mechanical key-click via the Web Audio API.
 * Safely no-ops in SSR, jsdom, or environments without AudioContext support.
 */
export function playKeyClick(kind: "normal" | "error" = "normal"): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }

  try {
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === "error") {
      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(145, now);
      oscillator.frequency.exponentialRampToValueAtTime(85, now + 0.045);

      gain.gain.setValueAtTime(0.065, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.05);
      return;
    }

    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(310, now);
    oscillator.frequency.exponentialRampToValueAtTime(115, now + 0.028);

    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.032);
  } catch {
    // Ignore audio synthesis errors so keystrokes are never interrupted.
  }
}
