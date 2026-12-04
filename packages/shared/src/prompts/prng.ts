/**
 * Deterministic unsigned 32-bit Mulberry32 PRNG returning floats in [0, 1).
 * Normalizes any input seed via `seed >>> 0` so 0, negative numbers, and
 * 0xffffffff all behave identically across JavaScript runtimes.
 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;

  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
