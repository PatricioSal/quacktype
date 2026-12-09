import type { SoundPack } from "@typing-game/shared";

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
    bandpassFreq?: number;
    bandpassQ?: number;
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

  if (
    options.bandpassFreq !== undefined &&
    typeof ctx.createBiquadFilter === "function"
  ) {
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(options.bandpassFreq, options.startTime);
    if (options.bandpassQ !== undefined) {
      filter.Q.setValueAtTime(options.bandpassQ, options.startTime);
    }
    oscillator.connect(filter);
    filter.connect(gain);
  } else {
    oscillator.connect(gain);
  }

  gain.connect(ctx.destination);
  oscillator.start(options.startTime);
  oscillator.stop(
    options.startTime + options.durationSec + (options.stopPaddingSec ?? 0.005),
  );
}

export const SOUND_PACK_OPTIONS: readonly {
  id: SoundPack;
  label: string;
  description: string;
  supporterOnly?: boolean;
  secret?: boolean;
}[] = [
  {
    id: "classic",
    label: "Classic",
    description: "Crisp mechanical click",
  },
  {
    id: "thocky",
    label: "Thocky",
    description: "Deep warm linear thock",
    supporterOnly: true,
  },
  {
    id: "tactile",
    label: "Tactile",
    description: "Snappy mid-range pop",
    supporterOnly: true,
  },
  {
    id: "typewriter",
    label: "Typewriter",
    description: "Vintage striker + bell",
    supporterOnly: true,
  },
  {
    id: "lofi",
    label: "Lo-Fi",
    description: "Soft muted late-night tap",
    supporterOnly: true,
  },
  {
    id: "quack",
    label: "Quack",
    description: "Secret duck flock synth",
    secret: true,
  },
];

/**
 * Plays a synthesized keystroke sound for the active sound pack via Web Audio API.
 * Safely no-ops in SSR, jsdom, or environments without AudioContext support.
 */
export function playKeyClick(
  kind: "normal" | "error" = "normal",
  pack: SoundPack = "classic",
): void {
  const ctx = getReadyAudioContext();
  if (!ctx) {
    return;
  }

  try {
    const now = ctx.currentTime;

    if (pack === "quack") {
      const jitter = 0.94 + Math.random() * 0.14;
      if (kind === "error") {
        scheduleTone(ctx, {
          type: "sawtooth",
          startFreq: 270,
          endFreq: 165,
          startTime: now,
          durationSec: 0.095,
          gainPeak: 0.06,
          bandpassFreq: 680,
          bandpassQ: 2.2,
        });
        return;
      }
      scheduleTone(ctx, {
        type: "sawtooth",
        startFreq: 520 * jitter,
        endFreq: 330 * jitter,
        startTime: now,
        durationSec: 0.07,
        gainPeak: 0.055,
        bandpassFreq: 1150 * jitter,
        bandpassQ: 2.4,
      });
      return;
    }

    if (pack === "thocky") {
      if (kind === "error") {
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 120,
          endFreq: 55,
          startTime: now,
          durationSec: 0.05,
          gainPeak: 0.08,
        });
        return;
      }
      scheduleTone(ctx, {
        type: "triangle",
        startFreq: 185,
        endFreq: 68,
        startTime: now,
        durationSec: 0.038,
        stopPaddingSec: 0.004,
        gainPeak: 0.075,
      });
      return;
    }

    if (pack === "tactile") {
      if (kind === "error") {
        scheduleTone(ctx, {
          type: "triangle",
          startFreq: 170,
          endFreq: 90,
          startTime: now,
          durationSec: 0.045,
          gainPeak: 0.065,
        });
        return;
      }
      scheduleTone(ctx, {
        type: "triangle",
        startFreq: 450,
        endFreq: 165,
        startTime: now,
        durationSec: 0.024,
        stopPaddingSec: 0.004,
        gainPeak: 0.055,
      });
      return;
    }

    if (pack === "typewriter") {
      if (kind === "error") {
        scheduleTone(ctx, {
          type: "square",
          startFreq: 210,
          endFreq: 110,
          startTime: now,
          durationSec: 0.048,
          gainPeak: 0.04,
        });
        return;
      }
      scheduleTone(ctx, {
        type: "square",
        startFreq: 860,
        endFreq: 240,
        startTime: now,
        durationSec: 0.022,
        stopPaddingSec: 0.004,
        gainPeak: 0.032,
        bandpassFreq: 1900,
        bandpassQ: 1.4,
      });
      return;
    }

    if (pack === "lofi") {
      if (kind === "error") {
        scheduleTone(ctx, {
          type: "sine",
          startFreq: 145,
          endFreq: 105,
          startTime: now,
          durationSec: 0.04,
          gainPeak: 0.045,
        });
        return;
      }
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 235,
        endFreq: 170,
        startTime: now,
        durationSec: 0.025,
        stopPaddingSec: 0.004,
        gainPeak: 0.035,
      });
      return;
    }

    // Default: "classic"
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
 * Plays a celebratory finish or unlock chime for packs with special accents
 * (`quack` double-quack, `typewriter` carriage bell).
 */
export function playFinishChime(pack: SoundPack): void {
  const ctx = getReadyAudioContext();
  if (!ctx) {
    return;
  }

  try {
    const now = ctx.currentTime;
    if (pack === "quack") {
      scheduleTone(ctx, {
        type: "sawtooth",
        startFreq: 560,
        endFreq: 360,
        startTime: now,
        durationSec: 0.085,
        gainPeak: 0.07,
        bandpassFreq: 1200,
        bandpassQ: 2.2,
      });
      scheduleTone(ctx, {
        type: "sawtooth",
        startFreq: 640,
        endFreq: 410,
        startTime: now + 0.11,
        durationSec: 0.11,
        gainPeak: 0.075,
        bandpassFreq: 1320,
        bandpassQ: 2.2,
      });
      return;
    }
    if (pack === "typewriter") {
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 1760,
        startTime: now,
        durationSec: 0.24,
        gainPeak: 0.08,
      });
    }
  } catch {
    // Ignore audio errors.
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
