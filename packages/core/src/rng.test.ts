import { describe, expect, it } from 'vitest';
import { createRng, mulberry32 } from './rng.ts';

/** Verbatim copy of the mockup's implementation (reference/hindsight-mockup.html). */
function mockupMulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('mulberry32', () => {
  it('matches the mockup stream for seed 11', () => {
    const ours = mulberry32(11);
    const ref = mockupMulberry32(11);
    for (let i = 0; i < 1000; i++) expect(ours()).toBe(ref());
  });

  it('is deterministic per seed and differs across seeds', () => {
    const a = Array.from({ length: 5 }, mulberry32(42));
    const b = Array.from({ length: 5 }, mulberry32(42));
    const c = Array.from({ length: 5 }, mulberry32(43));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('stays in [0, 1)', () => {
    const r = mulberry32(7);
    for (let i = 0; i < 10000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('has a pinned first value for seed 11 (golden)', () => {
    expect(mulberry32(11)()).toMatchInlineSnapshot(`0.5115870486479253`);
  });
});

describe('createRng', () => {
  it('int stays in range and shuffle is a permutation', () => {
    const rng = createRng(3);
    for (let i = 0; i < 1000; i++) {
      const v = rng.int(2, 5);
      expect(v).toBeGreaterThanOrEqual(2);
      expect(v).toBeLessThanOrEqual(5);
    }
    const arr = Array.from({ length: 20 }, (_, i) => i);
    rng.shuffle(arr);
    expect([...arr].sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it('shuffle of a window leaves the rest untouched', () => {
    const arr = Array.from({ length: 10 }, (_, i) => i);
    createRng(9).shuffle(arr, 4, 8);
    expect(arr.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(arr.slice(8)).toEqual([8, 9]);
  });
});
