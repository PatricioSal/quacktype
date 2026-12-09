import { afterEach, describe, expect, it, vi } from "vitest";
import { playCountdownBeep, playKeyClick } from "../sound";

describe("sound utilities", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("no-ops safely when AudioContext is unavailable in jsdom", () => {
    expect(() => playKeyClick("normal")).not.toThrow();
    expect(() => playKeyClick("error")).not.toThrow();
    expect(() => playCountdownBeep("tick")).not.toThrow();
    expect(() => playCountdownBeep("go")).not.toThrow();
  });

  it("synthesizes oscillator click when AudioContext is available", () => {
    const start = vi.fn();
    const stop = vi.fn();
    const connect = vi.fn();
    const setValueAtTime = vi.fn();
    const exponentialRampToValueAtTime = vi.fn();

    class MockAudioContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = vi.fn();
      createOscillator = vi.fn(() => ({
        type: "sine",
        frequency: { setValueAtTime, exponentialRampToValueAtTime },
        connect,
        start,
        stop,
      }));
      createGain = vi.fn(() => ({
        gain: { setValueAtTime, exponentialRampToValueAtTime },
        connect,
      }));
    }

    vi.stubGlobal("AudioContext", MockAudioContext);

    playKeyClick("normal");
    playKeyClick("error");

    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(connect).toHaveBeenCalledTimes(4);
  });

  it("synthesizes countdown tick (660 Hz) and two-tone go chime (880 -> 1320 Hz)", async () => {
    vi.resetModules();

    const oscillators: Array<{
      type: string;
      frequency: { setValueAtTime: ReturnType<typeof vi.fn> };
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
    }> = [];
    const gainSetValues = vi.fn();
    const gainRamps = vi.fn();
    const connect = vi.fn();

    class MockCountdownAudioContext {
      state = "running";
      currentTime = 1.5;
      destination = {};
      resume = vi.fn();
      createOscillator = vi.fn(() => {
        const osc = {
          type: "triangle",
          frequency: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect,
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscillators.push(osc);
        return osc;
      });
      createGain = vi.fn(() => ({
        gain: {
          setValueAtTime: gainSetValues,
          exponentialRampToValueAtTime: gainRamps,
        },
        connect,
      }));
    }

    vi.stubGlobal("AudioContext", MockCountdownAudioContext);
    const { playCountdownBeep: freshPlayCountdownBeep } = await import("../sound");

    freshPlayCountdownBeep("tick");
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0]!.type).toBe("sine");
    expect(oscillators[0]!.frequency.setValueAtTime).toHaveBeenCalledWith(660, 1.5);
    expect(gainSetValues).toHaveBeenCalledWith(0.12, 1.5);
    expect(oscillators[0]!.start).toHaveBeenCalledWith(1.5);
    expect(oscillators[0]!.stop).toHaveBeenCalledWith(expect.closeTo(1.625, 2));

    freshPlayCountdownBeep("go");
    expect(oscillators).toHaveLength(3);
    expect(oscillators[1]!.type).toBe("sine");
    expect(oscillators[1]!.frequency.setValueAtTime).toHaveBeenCalledWith(880, 1.5);
    expect(oscillators[2]!.type).toBe("sine");
    expect(oscillators[2]!.frequency.setValueAtTime).toHaveBeenCalledWith(1320, 1.6);
    expect(gainSetValues).toHaveBeenCalledWith(0.14, 1.5);
    expect(gainSetValues).toHaveBeenCalledWith(0.14, 1.6);
    expect(oscillators[2]!.stop).toHaveBeenCalledWith(expect.closeTo(1.855, 2));
  });

  it("swallows rejected AudioContext.resume() promises when suspended", async () => {
    vi.resetModules();

    const resume = vi.fn(() => Promise.reject(new Error("Autoplay blocked")));
    const start = vi.fn();
    const stop = vi.fn();
    const connect = vi.fn();
    const setValueAtTime = vi.fn();
    const exponentialRampToValueAtTime = vi.fn();

    class SuspendedAudioContext {
      state = "suspended";
      currentTime = 0;
      destination = {};
      resume = resume;
      createOscillator = vi.fn(() => ({
        type: "sine",
        frequency: { setValueAtTime, exponentialRampToValueAtTime },
        connect,
        start,
        stop,
      }));
      createGain = vi.fn(() => ({
        gain: { setValueAtTime, exponentialRampToValueAtTime },
        connect,
      }));
    }

    vi.stubGlobal("AudioContext", SuspendedAudioContext);

    const {
      playKeyClick: freshPlayKeyClick,
      playCountdownBeep: freshPlayCountdownBeep,
    } = await import("../sound");
    expect(() => freshPlayKeyClick("normal")).not.toThrow();
    expect(() => freshPlayCountdownBeep("tick")).not.toThrow();
    expect(resume).toHaveBeenCalledTimes(2);

    // Flush microtasks to verify no unhandled rejection occurs.
    await Promise.resolve();
  });
});
