/**
 * The one seeded PRNG used everywhere in Hindsight (SPEC §8.12): mulberry32.
 *
 * Identical to `mulberry32` in reference/hindsight-mockup.html, so a given seed
 * produces the same stream as the mockup. Every consumer must draw from it in a
 * fixed, documented order to keep layout, path and frames deterministic.
 */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Convenience helpers over a single mulberry32 stream. */
export interface SeededRng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Uniform float in [min, max). */
  range(min: number, max: number): number;
  /** In-place Fisher–Yates shuffle of `arr[from..to)`; returns `arr`. */
  shuffle<T>(arr: T[], from?: number, to?: number): T[];
}

export function createRng(seed: number): SeededRng {
  const next = mulberry32(seed);
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    range: (min, max) => min + next() * (max - min),
    shuffle<T>(arr: T[], from = 0, to = arr.length): T[] {
      for (let j = to - 1; j > from; j--) {
        const k = int(from, j);
        const tmp = arr[j] as T;
        arr[j] = arr[k] as T;
        arr[k] = tmp;
      }
      return arr;
    },
  };
}
