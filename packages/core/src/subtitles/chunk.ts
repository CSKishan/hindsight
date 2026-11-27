/**
 * Cue generation (SPEC §12.1). Cues never cross a beat boundary.
 *
 * Lines mode: cues of at most `maxLines` lines of at most `maxChars` characters. Breaks prefer
 * `. ? ! ; : ,`, then before a conjunction, then the space nearest the middle; never inside an
 * emphasis span or a number group. Two-line cues put the longer line at the bottom where possible.
 * Durations are clamped to [minCue, maxCue]: long cues split again, short ones merge within the beat.
 *
 * Words mode: cues of `wordsPerCue` words; gaps under 150 ms are bridged.
 */
import type { Beat, SubtitleCue, WordTiming } from '../schema.ts';
import { distributeWords } from '../timing/align.ts';

export interface ChunkOptions {
  mode: 'lines' | 'words';
  maxChars: number;
  maxLines: number;
  minCue: number;
  maxCue: number;
  wordsPerCue: number;
}

const CONJUNCTIONS = new Set(['and', 'but', 'so', 'because', 'which']);
const MONTHS = new Set([
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]);
const hasDigit = (w: string) => /\d/.test(w);
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

interface W {
  text: string;
  start: number;
  end: number;
  /** Character offsets in the beat text. */
  a: number;
  b: number;
}

interface Ctx {
  w: W[];
  /** allowed[i]: a break is allowed before word i (1 ≤ i < n). */
  allowed: boolean[];
  /** score[i]: preference for breaking before word i. */
  score: number[];
  opts: ChunkOptions;
}

const textLen = (c: Ctx, from: number, to: number) => (c.w[to - 1] as W).b - (c.w[from] as W).a;

function buildCtx(beat: Beat, words: WordTiming[], opts: ChunkOptions): Ctx {
  const offsets: Array<[number, number]> = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(beat.text))) offsets.push([m.index, m.index + m[0].length]);
  const w: W[] = words.map((x, i) => {
    const [a, b] = offsets[i] ?? [0, 0];
    return { text: x.text, start: x.start, end: x.end, a, b };
  });
  const n = w.length;
  const allowed: boolean[] = new Array(n).fill(true);
  const score: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const prev = w[i - 1] as W;
    const cur = w[i] as W;
    const gapPos = prev.b; // the space between the words
    const inEmphasis = beat.emphasis.some(([a, b]) => a < gapPos && b > gapPos);
    const p = bare(prev.text);
    const q = bare(cur.text);
    const numberGroup =
      (hasDigit(prev.text) && hasDigit(cur.text)) ||
      (hasDigit(prev.text) && MONTHS.has(q)) ||
      (MONTHS.has(p) && hasDigit(cur.text));
    allowed[i] = !inEmphasis && !numberGroup;
    if (/[.?!]["'”)]*$/.test(prev.text)) score[i] = 3;
    else if (/[;:]["'”)]*$/.test(prev.text)) score[i] = 2.5;
    else if (/,["'”)]*$/.test(prev.text)) score[i] = 2;
    else if (CONJUNCTIONS.has(q)) score[i] = 1.5;
  }
  return { w, allowed, score, opts };
}

/** Best way to put words [from, to) on at most `lines` lines, or null if it can't fit. */
function layoutLines(c: Ctx, from: number, to: number, lines: number): number[] | null {
  const max = c.opts.maxChars;
  const len = textLen(c, from, to);
  if (len <= max) return [];
  if (lines <= 1) return null;
  let best: { breaks: number[]; s: number } | null = null;
  for (let j = from + 1; j < to; j++) {
    if (!c.allowed[j]) continue;
    const top = textLen(c, from, j);
    if (top > max) break;
    const rest = layoutLines(c, j, to, lines - 1);
    if (!rest) continue;
    const bottom = textLen(c, j, rest.length ? (rest[0] as number) : to);
    // Prefer punctuation, then balance with the bottom line longer.
    let s = (c.score[j] as number) * 0.5 - Math.abs(top - bottom) / max;
    if (top > bottom) s -= 0.25;
    if (!best || s > best.s) best = { breaks: [j, ...rest], s };
  }
  return best ? best.breaks : null;
}

const fits = (c: Ctx, from: number, to: number) =>
  layoutLines(c, from, to, c.opts.maxLines) !== null;

/** Splits [from, to) into cue ranges by length. */
function splitByLength(c: Ctx, from: number, to: number): Array<[number, number]> {
  if (to - from <= 1 || fits(c, from, to)) return [[from, to]];
  const capacity = c.opts.maxChars * c.opts.maxLines;
  const total = textLen(c, from, to);
  const ideal = total / Math.ceil(total / (capacity * 0.92));
  let best = -1;
  let bestS = -Infinity;
  for (let j = from + 1; j < to; j++) {
    if (!c.allowed[j]) continue;
    if (!fits(c, from, j)) break;
    const s = (c.score[j] as number) - (3 * Math.abs(textLen(c, from, j) - ideal)) / ideal;
    if (s > bestS) {
      bestS = s;
      best = j;
    }
  }
  if (best < 0) {
    // The first unbreakable unit is itself too long (e.g. a long emphasis span): keep it whole
    // on its own cue and break at the first allowed position after it.
    best = from + 1;
    while (best < to && !c.allowed[best]) best++;
    if (best >= to) return [[from, to]];
  }
  return [[from, best], ...splitByLength(c, best, to)];
}

const dur = (c: Ctx, [a, b]: [number, number]) => (c.w[b - 1] as W).end - (c.w[a] as W).start;

/** Splits cues longer than maxCue at the best break near their time middle. */
function splitLong(c: Ctx, ranges: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const r of ranges) {
    const stack: Array<[number, number]> = [r];
    while (stack.length) {
      const [a, b] = stack.shift() as [number, number];
      if (b - a < 2 || dur(c, [a, b]) <= c.opts.maxCue) {
        out.push([a, b]);
        continue;
      }
      const mid = ((c.w[a] as W).start + (c.w[b - 1] as W).end) / 2;
      let best = -1;
      let bestS = -Infinity;
      for (let j = a + 1; j < b; j++) {
        const s =
          (c.allowed[j] ? 0 : -10) +
          (c.score[j] as number) * 0.3 -
          Math.abs((c.w[j] as W).start - mid);
        if (s > bestS) {
          bestS = s;
          best = j;
        }
      }
      stack.unshift([a, best], [best, b]);
    }
  }
  return out;
}

/** Merges cues shorter than minCue with a neighbour when the result still fits. */
function mergeShort(c: Ctx, ranges: Array<[number, number]>): Array<[number, number]> {
  const out = ranges.map((r) => [...r] as [number, number]);
  let changed = true;
  while (changed && out.length > 1) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const r = out[i] as [number, number];
      if (dur(c, r) >= c.opts.minCue) continue;
      const options: Array<[number, [number, number]]> = [];
      if (i > 0) options.push([i - 1, [(out[i - 1] as [number, number])[0], r[1]]]);
      if (i < out.length - 1) options.push([i, [r[0], (out[i + 1] as [number, number])[1]]]);
      const ok = options
        .filter(([, m]) => fits(c, m[0], m[1]) && dur(c, m) <= c.opts.maxCue)
        .sort((x, y) => dur(c, x[1]) - dur(c, y[1]));
      const pick = ok[0];
      if (!pick) continue;
      out.splice(pick[0], 2, pick[1]);
      changed = true;
      break;
    }
  }
  return out;
}

function emphasisFor(beat: Beat, a: number, b: number): Array<[number, number]> {
  return beat.emphasis
    .map(([x, y]) => [Math.max(x, a) - a, Math.min(y, b) - a] as [number, number])
    .filter(([x, y]) => y > x);
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Cues for one beat. `words` are the beat's script words with times (one per whitespace word). */
export function chunkBeat(
  beat: Beat,
  words: WordTiming[] | undefined,
  opts: ChunkOptions,
): Omit<SubtitleCue, 'id'>[] {
  const timed = words && words.length ? words : distributeWords(beat);
  if (!timed.length) return [];
  const c = buildCtx(beat, timed, opts);
  const n = c.w.length;
  let ranges: Array<[number, number]>;
  if (opts.mode === 'words') {
    ranges = [];
    const k = Math.max(1, Math.round(opts.wordsPerCue));
    for (let i = 0; i < n; i += k) ranges.push([i, Math.min(n, i + k)]);
  } else {
    ranges = mergeShort(c, splitLong(c, splitByLength(c, 0, n)));
  }

  const beatEnd = beat.end ?? (c.w[n - 1] as W).end;
  const cues = ranges.map(([a, b]) => {
    const first = c.w[a] as W;
    const last = c.w[b - 1] as W;
    const lineBreaks = opts.mode === 'words' ? [] : (layoutLines(c, a, b, opts.maxLines) ?? []);
    const bounds = [a, ...lineBreaks, b];
    const lines = bounds.slice(0, -1).map((s, k) => {
      const e = bounds[k + 1] as number;
      return beat.text.slice((c.w[s] as W).a, (c.w[e - 1] as W).b);
    });
    const cue: Omit<SubtitleCue, 'id'> = {
      beatId: beat.id,
      start: first.start,
      end: last.end,
      lines,
      words: c.w.slice(a, b).map((x) => ({ text: x.text, start: x.start, end: x.end })),
      emphasis: emphasisFor(beat, first.a, last.b),
    };
    if (beat.label !== undefined) cue.label = beat.label;
    return cue;
  });

  // Timing clean-up inside the beat.
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i] as Omit<SubtitleCue, 'id'>;
    const next = cues[i + 1];
    const limit = next ? next.start : Math.max(beatEnd, cue.end);
    // Too short and nothing left to merge with: extend into the gap, then back into the previous one.
    if (cue.end - cue.start < opts.minCue) cue.end = Math.min(limit, cue.start + opts.minCue);
    if (cue.end - cue.start < opts.minCue && i > 0) {
      const prev = cues[i - 1] as Omit<SubtitleCue, 'id'>;
      cue.start = Math.max(prev.end, cue.end - opts.minCue);
    }
    if (opts.mode === 'words' && next && next.start - cue.end < 0.15) cue.end = next.start;
    cue.start = r3(cue.start);
    cue.end = r3(Math.max(cue.start, cue.end));
  }
  if (opts.mode === 'words') {
    // Extensions above can move a start back towards the previous cue; bridge again.
    for (let i = 0; i < cues.length - 1; i++) {
      const a = cues[i] as Omit<SubtitleCue, 'id'>;
      const b = cues[i + 1] as Omit<SubtitleCue, 'id'>;
      if (b.start - a.end < 0.15) a.end = b.start;
    }
  }
  return cues;
}

/** Cues for all beats, numbered from 1. */
export function chunkSubtitles(
  beats: Beat[],
  wordsByBeat: Map<string, WordTiming[]> | undefined,
  opts: ChunkOptions,
): SubtitleCue[] {
  const out: SubtitleCue[] = [];
  for (const b of beats) {
    for (const cue of chunkBeat(b, wordsByBeat?.get(b.id), opts))
      out.push({ id: out.length + 1, ...cue });
  }
  // Never overlap the next beat's first cue.
  for (let i = 0; i < out.length - 1; i++) {
    const a = out[i] as SubtitleCue;
    const b = out[i + 1] as SubtitleCue;
    if (a.end > b.start) a.end = Math.max(a.start, b.start);
  }
  return out;
}
