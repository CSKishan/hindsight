/**
 * The audio mix for exports: the voiceover plus an optional music bed that dips (ducks) while the
 * voice speaks and fades in and out with the video. Pure functions of the timing words and the
 * `audio` settings, so the preview and the export make the same mix.
 */
import type { Settings } from '../settings.ts';

export interface Interval {
  start: number;
  end: number;
}

/** dB to a linear gain. */
export const dbToGain = (db: number): number => 10 ** (db / 20);

/**
 * Where the voice speaks: timed words merged into phrases. Gaps shorter than `mergeGap` seconds
 * (breaths, commas) don't count as silence, so the music doesn't pump between words.
 */
export function speechIntervals(
  words: ReadonlyArray<{ start: number; end: number }>,
  mergeGap = 0.6,
): Interval[] {
  const sorted = words
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start)
    .map((w) => ({ start: w.start, end: w.end }))
    .sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && w.start - last.end <= mergeGap) last.end = Math.max(last.end, w.end);
    else out.push({ ...w });
  }
  return out;
}

/** Index of the last interval starting at or before t (-1 if none). */
function lastStartingBefore(intervals: readonly Interval[], t: number): number {
  let lo = 0;
  let hi = intervals.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((intervals[mid] as Interval).start <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

const smooth = (x: number) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/**
 * How ducked the music is at t, 0–1: it starts dipping `attack` seconds before speech, stays down
 * while the voice speaks, and comes back over `release` seconds after it.
 */
export function duckAmount(
  intervals: readonly Interval[],
  t: number,
  attack: number,
  release: number,
): number {
  if (!intervals.length) return 0;
  const i = lastStartingBefore(intervals, t);
  let amount = 0;
  // The interval we're in or just after (release).
  if (i >= 0) {
    const cur = intervals[i] as Interval;
    if (t <= cur.end) return 1;
    amount = release > 0 ? 1 - smooth((t - cur.end) / release) : 0;
  }
  // The next one (attack).
  const next = intervals[i + 1];
  if (next) {
    const before = next.start - t;
    const a = attack > 0 ? 1 - smooth(before / attack) : before <= 0 ? 1 : 0;
    amount = Math.max(amount, a);
  }
  return Math.max(0, Math.min(1, amount));
}

/** Linear music gain at t (level, ducking and the fades), for a video `duration` seconds long. */
export function musicGainAt(
  t: number,
  duration: number,
  audio: Settings['audio'],
  intervals: readonly Interval[],
): number {
  const duck = duckAmount(intervals, t, audio.duckAttack, audio.duckRelease);
  let g = dbToGain(audio.musicGain - audio.duck * duck);
  if (audio.musicFadeIn > 0 && t < audio.musicFadeIn) g *= smooth(t / audio.musicFadeIn);
  const toEnd = duration - t;
  if (audio.musicFadeOut > 0 && toEnd < audio.musicFadeOut)
    g *= smooth(Math.max(0, toEnd) / audio.musicFadeOut);
  return Math.max(0, g);
}

/**
 * Fills `out` with a gain curve starting at time t0 (seconds), one value per frame at `rate` Hz.
 * `gainAt` is evaluated every `step` frames and interpolated linearly in between (smooth and cheap).
 */
export function fillGain(
  out: Float32Array,
  t0: number,
  rate: number,
  gainAt: (t: number) => number,
  step = 64,
): Float32Array {
  const n = out.length;
  let prev = gainAt(t0);
  for (let i = 0; i < n; i += step) {
    const j = Math.min(n, i + step);
    const next = gainAt(t0 + j / rate);
    for (let k = i; k < j; k++) out[k] = prev + ((next - prev) * (k - i)) / (j - i);
    prev = next;
  }
  return out;
}

/**
 * A streaming resampler (4-point cubic Hermite) for planar float audio: push source frames in any
 * block sizes, pull output frames at the target rate. Channels are up- or down-mixed to `channels`.
 */
export class Resampler {
  private readonly ratio: number;
  private buf: Float32Array[];
  private len = 0;
  /** Read position in source frames, relative to buf[0]; starts at 1 so there's a frame before. */
  private pos: number;
  private ended = false;

  constructor(
    readonly sourceRate: number,
    readonly targetRate: number,
    readonly channels: number,
    /** Source frames to skip first (fractional), e.g. to start mid-file. Negative inserts silence. */
    offsetFrames = 0,
  ) {
    this.ratio = sourceRate / targetRate;
    this.buf = Array.from({ length: channels }, () => new Float32Array(4096));
    // One frame of silence in front, so the first output frame has a left neighbour.
    this.len = 1;
    this.pos = 1 + offsetFrames;
  }

  /** Source frames needed before `pull(n)` can be served without running dry. */
  needed(n: number): number {
    if (this.ended) return 0;
    const last = Math.floor(this.pos + (n - 1) * this.ratio) + 3;
    return Math.max(0, last - this.len);
  }

  /** Adds planar source frames (one array per source channel, all the same length). */
  push(planes: readonly Float32Array[]): void {
    const n = planes[0]?.length ?? 0;
    if (!n) return;
    this.ensure(this.len + n);
    for (let c = 0; c < this.channels; c++) {
      const dst = this.buf[c] as Float32Array;
      if (planes.length === 1) dst.set(planes[0] as Float32Array, this.len);
      else if (c < planes.length) dst.set(planes[c] as Float32Array, this.len);
      else {
        // More output channels than source channels (and more than one source channel): average.
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (const p of planes) sum += p[i] as number;
          dst[this.len + i] = sum / planes.length;
        }
      }
    }
    this.len += n;
  }

  /** No more input: missing frames read as silence. */
  end(): void {
    this.ended = true;
  }

  /** Writes n output frames into `out` (one array per channel), returning frames written. */
  pull(out: Float32Array[], n: number, offset = 0): number {
    for (let i = 0; i < n; i++) {
      const p = this.pos;
      const k = Math.floor(p);
      const f = p - k;
      for (let c = 0; c < this.channels; c++) {
        const b = this.buf[c] as Float32Array;
        const at = (j: number) => (j >= 0 && j < this.len ? (b[j] as number) : 0);
        const y0 = at(k - 1);
        const y1 = at(k);
        const y2 = at(k + 1);
        const y3 = at(k + 2);
        const c1 = 0.5 * (y2 - y0);
        const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
        const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
        (out[c] as Float32Array)[offset + i] = ((c3 * f + c2) * f + c1) * f + y1;
      }
      this.pos += this.ratio;
    }
    this.compact();
    return n;
  }

  private ensure(size: number) {
    if (size <= (this.buf[0]?.length ?? 0)) return;
    let cap = this.buf[0]?.length ?? 4096;
    while (cap < size) cap *= 2;
    this.buf = this.buf.map((b) => {
      const nb = new Float32Array(cap);
      nb.set(b.subarray(0, this.len));
      return nb;
    });
  }

  /** Drops consumed frames, keeping one before the read position. */
  private compact() {
    const drop = Math.floor(this.pos) - 1;
    if (drop < 8192 || drop > this.len) return;
    for (const b of this.buf) b.copyWithin(0, drop, this.len);
    this.len -= drop;
    this.pos -= drop;
  }
}
