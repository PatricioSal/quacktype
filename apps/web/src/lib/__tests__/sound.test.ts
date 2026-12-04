import { afterEach, describe, expect, it, vi } from "vitest";
import { playKeyClick } from "../sound";

describe("playKeyClick", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("no-ops safely when AudioContext is unavailable in jsdom", () => {
    expect(() => playKeyClick("normal")).not.toThrow();
    expect(() => playKeyClick("error")).not.toThrow();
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

    const { playKeyClick: freshPlayKeyClick } = await import("../sound");
    expect(() => freshPlayKeyClick("normal")).not.toThrow();
    expect(resume).toHaveBeenCalledTimes(1);

    // Flush microtasks to verify no unhandled rejection occurs.
    await Promise.resolve();
  });
});
