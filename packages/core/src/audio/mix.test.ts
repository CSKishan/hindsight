import { describe, expect, it } from 'vitest';
import { parseSettings } from '../settings.ts';
import { dbToGain, duckAmount, fillGain, musicGainAt, Resampler, speechIntervals } from './mix.ts';

describe('speechIntervals', () => {
  it('merges words separated by short gaps and keeps real pauses', () => {
    const iv = speechIntervals([
      { start: 2, end: 2.4 },
      { start: 0, end: 0.3 },
      { start: 0.5, end: 0.9 },
      { start: 2.5, end: 3 },
    ]);
    expect(iv).toEqual([
      { start: 0, end: 0.9 },
      { start: 2, end: 3 },
    ]);
  });
});

describe('duckAmount', () => {
  const iv = [{ start: 10, end: 20 }];
  it('is fully ducked during speech and free well away from it', () => {
    expect(duckAmount(iv, 15, 0.5, 1)).toBe(1);
    expect(duckAmount(iv, 5, 0.5, 1)).toBe(0);
    expect(duckAmount(iv, 25, 0.5, 1)).toBe(0);
  });
  it('ramps before speech (attack) and after it (release)', () => {
    const before = duckAmount(iv, 9.75, 0.5, 1);
    const after = duckAmount(iv, 20.5, 0.5, 1);
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(1);
    expect(after).toBeCloseTo(0.5, 5);
  });
});

describe('musicGainAt', () => {
  const audio = parseSettings({}).audio;
  const iv = [{ start: 5, end: 50 }];
  it('sits at the music level with no voice, and lower under the voice', () => {
    expect(musicGainAt(60, 120, audio, iv)).toBeCloseTo(dbToGain(audio.musicGain), 6);
    expect(musicGainAt(20, 120, audio, iv)).toBeCloseTo(dbToGain(audio.musicGain - audio.duck), 6);
  });
  it('fades in from silence and out to silence', () => {
    expect(musicGainAt(0, 120, audio, [])).toBe(0);
    expect(musicGainAt(120, 120, audio, [])).toBe(0);
    expect(musicGainAt(audio.musicFadeIn / 2, 120, audio, [])).toBeGreaterThan(0);
  });
});

describe('fillGain', () => {
  it('interpolates between evaluation points', () => {
    const out = fillGain(new Float32Array(128), 0, 64, (t) => t, 64);
    expect(out[0]).toBeCloseTo(0, 6);
    expect(out[32]).toBeCloseTo(0.5, 5);
    expect(out[64]).toBeCloseTo(1, 5);
  });
});

describe('Resampler', () => {
  it('keeps a constant signal constant across rates and channels', () => {
    const r = new Resampler(44100, 48000, 2);
    r.push([new Float32Array(44100).fill(0.5)]);
    const out = [new Float32Array(4800), new Float32Array(4800)];
    r.pull(out, 4800);
    // Skip the first frames (the leading silence frame ramps in).
    expect(out[0]?.[100]).toBeCloseTo(0.5, 5);
    expect(out[1]?.[4000]).toBeCloseTo(0.5, 5);
  });

  it('preserves a sine wave’s frequency', () => {
    const src = 44100;
    const dst = 48000;
    const f = 440;
    const r = new Resampler(src, dst, 1);
    const n = src;
    const sine = new Float32Array(n);
    for (let i = 0; i < n; i++) sine[i] = Math.sin((2 * Math.PI * f * i) / src);
    r.push([sine]);
    const out = [new Float32Array(dst / 2)];
    r.pull(out, dst / 2);
    let maxErr = 0;
    for (let i = 1000; i < dst / 2; i++) {
      const expected = Math.sin((2 * Math.PI * f * i) / dst);
      maxErr = Math.max(maxErr, Math.abs((out[0]?.[i] as number) - expected));
    }
    expect(maxErr).toBeLessThan(0.01);
  });

  it('starts mid-file with a positive offset and pads with a negative one', () => {
    const ramp = new Float32Array(1000).map((_, i) => i / 1000);
    const later = new Resampler(1000, 1000, 1, 500);
    later.push([ramp]);
    const a = [new Float32Array(10)];
    later.pull(a, 10);
    expect(a[0]?.[0]).toBeCloseTo(0.5, 6);

    const padded = new Resampler(1000, 1000, 1, -5);
    padded.push([ramp.map(() => 1)]);
    const b = [new Float32Array(10)];
    padded.pull(b, 10);
    expect(b[0]?.[0]).toBe(0);
    expect(b[0]?.[8]).toBeCloseTo(1, 6);
  });

  it('reports how many source frames a pull needs', () => {
    const r = new Resampler(48000, 48000, 1);
    expect(r.needed(100)).toBeGreaterThanOrEqual(100);
    r.push([new Float32Array(200)]);
    expect(r.needed(100)).toBe(0);
  });
});
