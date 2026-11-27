/**
 * Alignment of the script's spoken tokens to timed words (SPEC §8.6).
 *
 * Both sides are normalised (lowercase, no punctuation, unified apostrophes and hyphens, digits
 * expanded) and aligned globally with a banded Needleman–Wunsch: match +2, near-match (edit
 * distance ≤ 1 on tokens of 4+ letters) +1, mismatch −1, gap −1, band ±200 tokens around the
 * diagonal of estimated position.
 */
import type { Beat, WordTiming } from '../schema.ts';
import { normaliseWord, splitWords } from '../text/normalise.ts';

export interface AlignOptions {
  /** 'cues' marks every beat as interpolated (word times came from cue interpolation). */
  source: 'words' | 'cues';
  band?: number;
}

export interface UnmatchedPassage {
  beatId: string;
  number: string;
  fromWord: number;
  toWord: number;
  text: string;
}

export interface AlignIssue {
  beatId: string;
  number: string;
  message: string;
}

export interface AlignResult {
  beats: Beat[];
  /** Script words with times, per beat id, in order. Text is the script's word. */
  words: Map<string, WordTiming[]>;
  matchRate: number;
  matchedWords: number;
  totalWords: number;
  unmatched: UnmatchedPassage[];
  issues: AlignIssue[];
}

const MATCH = 2;
const NEAR = 1;
const MISMATCH = -1;
const GAP = -1;

/** True when two different strings are within one edit (insert, delete or substitute). */
function withinOneEdit(a: string, b: string): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (la > lb) i++;
    else if (lb > la) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (la - i) + (lb - j) <= 1;
}

interface Side {
  tokens: Int32Array;
}

/**
 * Banded global alignment. Returns, for each script token, the index of the timed token it is
 * matched (or near-matched) to, or -1.
 */
export function alignTokens(script: string[], timed: string[], band = 200): Int32Array {
  const dict = new Map<string, number>();
  const intern = (t: string) => {
    let id = dict.get(t);
    if (id === undefined) {
      id = dict.size;
      dict.set(t, id);
    }
    return id;
  };
  const S: Side = { tokens: Int32Array.from(script, intern) };
  const T: Side = { tokens: Int32Array.from(timed, intern) };
  const words = [...dict.keys()];
  const n = script.length;
  const m = timed.length;
  const result = new Int32Array(n).fill(-1);
  if (!n || !m) return result;

  const W = Math.max(band, Math.abs(n - m) + 50);
  const width = 2 * W + 1;
  const center = (i: number) => Math.round((i * m) / n);
  const NEG = -1e9;
  const score = new Int32Array((n + 1) * width).fill(NEG);
  const trace = new Uint8Array((n + 1) * width); // 0 diag, 1 up (script gap), 2 left (timed gap)
  const kind = new Uint8Array((n + 1) * width); // for diag: 2 match, 1 near, 0 mismatch
  const at = (i: number, j: number) => {
    const k = j - center(i) + W;
    return k < 0 || k >= width ? -1 : i * width + k;
  };
  const get = (i: number, j: number) => {
    if (j < 0) return NEG;
    const ix = at(i, j);
    return ix < 0 ? NEG : (score[ix] as number);
  };

  // Row 0.
  for (let j = 0; j <= m; j++) {
    const ix = at(0, j);
    if (ix >= 0) {
      score[ix] = j * GAP;
      trace[ix] = 2;
    }
  }
  const near = new Map<number, boolean>();
  for (let i = 1; i <= n; i++) {
    const c = center(i);
    const lo = Math.max(0, c - W);
    const hi = Math.min(m, c + W);
    const st = S.tokens[i - 1] as number;
    const sw = words[st] as string;
    for (let j = lo; j <= hi; j++) {
      const ix = at(i, j);
      if (j === 0) {
        score[ix] = i * GAP;
        trace[ix] = 1;
        continue;
      }
      const tt = T.tokens[j - 1] as number;
      let sub: number;
      let k: number;
      if (st === tt) {
        sub = MATCH;
        k = 2;
      } else {
        const key = st * 1_000_003 + tt;
        let isNear = near.get(key);
        if (isNear === undefined) {
          const tw = words[tt] as string;
          isNear = sw.length >= 4 && tw.length >= 4 && withinOneEdit(sw, tw);
          near.set(key, isNear);
        }
        sub = isNear ? NEAR : MISMATCH;
        k = isNear ? 1 : 0;
      }
      let best = get(i - 1, j - 1) + sub;
      let tr = 0;
      const up = get(i - 1, j) + GAP;
      if (up > best) {
        best = up;
        tr = 1;
      }
      const left = get(i, j - 1) + GAP;
      if (left > best) {
        best = left;
        tr = 2;
      }
      score[ix] = best;
      trace[ix] = tr;
      kind[ix] = k;
    }
  }

  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const ix = at(i, j);
    if (ix < 0) throw new Error('Alignment left the band; widen it.');
    const tr = i === 0 ? 2 : j === 0 ? 1 : (trace[ix] as number);
    if (tr === 0) {
      if ((kind[ix] as number) > 0) result[i - 1] = j - 1;
      i--;
      j--;
    } else if (tr === 1) i--;
    else j--;
  }
  return result;
}

interface ScriptWord {
  beat: number;
  word: number;
  text: string;
  /** Global character offset of the word in the concatenated script. */
  pos: number;
  tokens: number[];
}

/** Aligns beats to timed words, filling `start`, `end` and `timingConfidence`. */
export function alignBeats(beats: Beat[], timed: WordTiming[], opts: AlignOptions): AlignResult {
  // Script side.
  const sWords: ScriptWord[] = [];
  const sTokens: string[] = [];
  const sTokWord: number[] = [];
  let pos = 0;
  beats.forEach((b, bi) => {
    splitWords(b.text).forEach((w, wi) => {
      const toks = normaliseWord(w);
      const idx = sWords.length;
      sWords.push({
        beat: bi,
        word: wi,
        text: w,
        pos,
        tokens: toks.map((_, k) => sTokens.length + k),
      });
      for (const t of toks) {
        sTokens.push(t);
        sTokWord.push(idx);
      }
      pos += w.length + 1;
    });
    pos += 1;
  });

  // Timed side: split each word's time across its tokens by token length.
  const tTokens: string[] = [];
  const tTimes: Array<[number, number]> = [];
  for (const w of timed) {
    const toks = normaliseWord(w.text);
    const total = toks.reduce((s, t) => s + t.length, 0) || 1;
    let acc = 0;
    toks.forEach((t, k) => {
      const a = w.start + ((w.end - w.start) * acc) / total;
      acc += t.length;
      const b = k === toks.length - 1 ? w.end : w.start + ((w.end - w.start) * acc) / total;
      tTokens.push(t);
      tTimes.push([a, b]);
    });
  }

  const map = alignTokens(sTokens, tTokens, opts.band);

  // Per script word: matched when at least half its tokens matched.
  const wordTime: Array<[number, number] | null> = sWords.map((sw) => {
    if (!sw.tokens.length) return null;
    const hits = sw.tokens.filter((t) => (map[t] as number) >= 0);
    if (hits.length * 2 < sw.tokens.length) return null;
    const first = tTimes[map[hits[0] as number] as number] as [number, number];
    const last = tTimes[map[hits.at(-1) as number] as number] as [number, number];
    return [first[0], Math.max(first[0], last[1])];
  });
  const counted = sWords.filter((w) => w.tokens.length > 0).length;
  const matchedWords = wordTime.filter(Boolean).length;

  // Interpolate unmatched words by character position between matched neighbours.
  const known = wordTime.map((t, i) => (t ? i : -1)).filter((i) => i >= 0);
  const times: Array<[number, number]> = new Array(sWords.length);
  if (!known.length) {
    throw new Error('None of the script matched the timing file. Is it the right voiceover?');
  }
  // Average seconds per character over the matched span, for extrapolation at the edges.
  const k0 = known[0] as number;
  const k1 = known.at(-1) as number;
  const span = (sWords[k1] as ScriptWord).pos - (sWords[k0] as ScriptWord).pos;
  const rate =
    span > 0
      ? ((wordTime[k1] as [number, number])[0] - (wordTime[k0] as [number, number])[0]) / span
      : 0.07;
  let prevK = -1;
  for (let i = 0; i < sWords.length; i++) {
    const wt = wordTime[i];
    if (wt) {
      times[i] = wt;
      prevK = i;
      continue;
    }
    const nextK = known.find((k) => k > i) ?? -1;
    const sw = sWords[i] as ScriptWord;
    const a = sw.pos;
    const b = sw.pos + sw.text.length;
    if (prevK >= 0 && nextK >= 0) {
      const p = sWords[prevK] as ScriptWord;
      const q = sWords[nextK] as ScriptWord;
      const pEnd = p.pos + p.text.length;
      const tA = (times[prevK] as [number, number])[1];
      const tB = (wordTime[nextK] as [number, number])[0];
      const f = (x: number) => tA + ((tB - tA) * (x - pEnd)) / Math.max(1, q.pos - pEnd);
      times[i] = [f(a), f(b)];
    } else if (nextK >= 0) {
      const q = sWords[nextK] as ScriptWord;
      const tB = (wordTime[nextK] as [number, number])[0];
      times[i] = [Math.max(0, tB - (q.pos - a) * rate), Math.max(0, tB - (q.pos - b) * rate)];
    } else {
      const p = sWords[prevK] as ScriptWord;
      const tA = (times[prevK] as [number, number])[1];
      const pEnd = p.pos + p.text.length;
      times[i] = [tA + (a - pEnd) * rate, tA + (b - pEnd) * rate];
    }
  }

  // Beats.
  const words = new Map<string, WordTiming[]>();
  const issues: AlignIssue[] = [];
  const out: Beat[] = beats.map((b) => ({ ...b }));
  const firstWordOf = new Map<number, number>();
  const lastWordOf = new Map<number, number>();
  sWords.forEach((sw, i) => {
    if (!firstWordOf.has(sw.beat)) firstWordOf.set(sw.beat, i);
    lastWordOf.set(sw.beat, i);
    const list = words.get((beats[sw.beat] as Beat).id) ?? [];
    const [s, e] = times[i] as [number, number];
    list.push({ text: sw.text, start: round3(s), end: round3(Math.max(s, e)) });
    words.set((beats[sw.beat] as Beat).id, list);
  });
  out.forEach((b, bi) => {
    const f = firstWordOf.get(bi);
    const l = lastWordOf.get(bi);
    if (f === undefined || l === undefined) return;
    b.start = round3((times[f] as [number, number])[0]);
    b.end = round3(Math.max(b.start, (times[l] as [number, number])[1]));
    b.timingConfidence =
      opts.source === 'cues' || !wordTime[f] || !wordTime[l] ? 'interpolated' : 'aligned';
  });

  // Sanity: non-decreasing starts. Clamp tiny inversions, flag larger ones.
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1] as Beat;
    const b = out[i] as Beat;
    if (b.start === undefined || prev.start === undefined) continue;
    if (b.start < prev.start) {
      if (prev.start - b.start < 0.05) {
        b.start = prev.start;
        if (b.end !== undefined && b.end < b.start) b.end = b.start;
      } else {
        issues.push({
          beatId: b.id,
          number: b.number,
          message: `Beat ${b.number} starts ${(prev.start - b.start).toFixed(2)} s before the previous beat.`,
        });
      }
    }
  }

  // Unmatched passages: runs of unmatched words within a beat.
  const unmatched: UnmatchedPassage[] = [];
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    const first = sWords[run[0] as number] as ScriptWord;
    const last = sWords[run.at(-1) as number] as ScriptWord;
    const beat = beats[first.beat] as Beat;
    unmatched.push({
      beatId: beat.id,
      number: beat.number,
      fromWord: first.word,
      toWord: last.word,
      text: run.map((i) => (sWords[i] as ScriptWord).text).join(' '),
    });
    run = [];
  };
  sWords.forEach((sw, i) => {
    const isUnmatched = sw.tokens.length > 0 && !wordTime[i];
    const prev = run.length ? (sWords[run.at(-1) as number] as ScriptWord) : null;
    if (!isUnmatched || (prev && prev.beat !== sw.beat)) flush();
    if (isUnmatched) run.push(i);
  });
  flush();

  return {
    beats: out,
    words,
    matchRate: counted ? matchedWords / counted : 0,
    matchedWords,
    totalWords: counted,
    unmatched,
    issues,
  };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Message for a low match rate (SPEC §8.6). */
export function matchWarning(result: AlignResult, alignWarn: number): string | null {
  if (result.matchRate >= alignWarn) return null;
  const n = result.unmatched.length;
  return `The voiceover doesn't match the script in ${n} place${n === 1 ? '' : 's'}.`;
}

/** Estimated or fixed timings, laid end to end from 0 (SPEC §8.6 item 4). */
export function layOutTimings(
  beats: Beat[],
  mode: 'estimate' | 'fixed',
  fixedHold: number,
): Beat[] {
  let t = 0;
  return beats.map((b) => {
    const d = mode === 'fixed' ? fixedHold : b.estSeconds;
    const out: Beat = { ...b, start: round3(t), end: round3(t + d), timingConfidence: 'estimated' };
    t += d;
    return out;
  });
}

/** Script words with times spread evenly over each beat by character (no word timings). */
export function distributeWords(beat: Beat): WordTiming[] {
  const start = beat.start ?? 0;
  const end = beat.end ?? start + beat.estSeconds;
  const text = beat.text;
  const len = text.length || 1;
  const out: WordTiming[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    out.push({
      text: m[0],
      start: round3(start + ((end - start) * m.index) / len),
      end: round3(start + ((end - start) * (m.index + m[0].length)) / len),
    });
  }
  return out;
}
