/** Jump-to targets (as in the mockup) and keyboard navigation (SPEC §5). */
import { firstOfKind, type Timeline } from '@hindsight/core';

export type JumpKind = 'open' | 'nudge' | 'glide' | 'swoop' | 'pull' | 'reveal';

export const JUMPS: Array<{ kind: JumpKind; label: string }> = [
  { kind: 'open', label: 'Opening' },
  { kind: 'nudge', label: 'Nudge' },
  { kind: 'glide', label: 'Glide' },
  { kind: 'swoop', label: 'Act change' },
  { kind: 'pull', label: 'Pull-back' },
  { kind: 'reveal', label: 'Reveal' },
];

/** The reveal: the end of the pull-back plus the wordmark's fade-in (it starts 0.4 s early, lasts 1.2 s). */
export const revealTime = (tl: Timeline) => Math.min(tl.duration, tl.pullEnd + 0.8);

export function jumpTime(tl: Timeline, kind: JumpKind): number | null {
  if (kind === 'open') return Math.min(0.25, tl.duration);
  if (kind === 'pull') return tl.pullStart + 0.55 * (tl.pullEnd - tl.pullStart);
  if (kind === 'reveal') return revealTime(tl);
  const s = firstOfKind(tl, kind);
  return s ? (s.t0 + s.t1) / 2 : null;
}

/** Hold start of the beat before or after the one on screen at t. */
export function beatStep(tl: Timeline, beat: number, dir: 1 | -1, t: number): number {
  const arr = tl.arrivals;
  const visited = arr.filter((a) => Number.isFinite(a)).length;
  if (dir < 0) {
    // First press goes back to the start of the current beat, if well into it.
    const cur = beat === 0 ? 0 : (arr[beat] as number);
    if (t > cur + 0.5 && t < tl.pullStart) return cur;
    return beat <= 0 ? 0 : beat - 1 === 0 ? 0 : (arr[beat - 1] as number);
  }
  if (t >= tl.pullStart) return tl.duration;
  if (beat + 1 >= visited) return tl.pullStart;
  return arr[beat + 1] as number;
}

/** First beat of the previous or next act. */
export function actStep(
  tl: Timeline,
  actStarts: number[],
  beat: number,
  dir: 1 | -1,
  t: number,
): number {
  const at = (k: number) => (k === 0 ? 0 : (tl.arrivals[k] as number));
  let i = 0;
  actStarts.forEach((k, j) => {
    if (k <= beat) i = j;
  });
  if (dir < 0) {
    if (t > at(actStarts[i] as number) + 0.5 && t < tl.pullStart) return at(actStarts[i] as number);
    return i === 0 ? 0 : at(actStarts[i - 1] as number);
  }
  const next = actStarts[i + 1];
  if (next === undefined || !Number.isFinite(tl.arrivals[next] ?? Infinity)) return tl.pullStart;
  return at(next);
}
