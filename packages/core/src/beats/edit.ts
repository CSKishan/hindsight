/**
 * Split and merge (SPEC §8.2). Both keep ids stable: the first part keeps the id, and a new part
 * gets a new id. Numbering follows `mode` (see numbering.ts).
 */
import type { Act, Beat } from '../schema.ts';
import type { Settings } from '../settings.ts';
import { withEstimate } from './build.ts';
import { makeBeatId } from './ids.ts';
import { assignNumbers } from './numbering.ts';

export class BeatEditError extends Error {}

/** Character offsets where a new sentence starts (after `. ? !` plus closing quotes, then space). */
export function sentenceBoundaries(text: string): number[] {
  const out: number[] = [];
  const re = /[.!?]+["'”’)\]]*\s+(?=\S)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push(m.index + m[0].length);
  return out;
}

/** The sentence boundary nearest the middle of the text, or null when there is only one sentence. */
export function suggestSplit(text: string): number | null {
  const bounds = sentenceBoundaries(text);
  if (!bounds.length) return null;
  const mid = text.length / 2;
  return bounds.reduce((best, b) => (Math.abs(b - mid) < Math.abs(best - mid) ? b : best));
}

function cutEmphasis(
  emph: Array<[number, number]>,
  from: number,
  to: number,
): Array<[number, number]> {
  return emph
    .map(([a, b]) => [Math.max(a, from) - from, Math.min(b, to) - from] as [number, number])
    .filter(([a, b]) => b > a);
}

export interface EditResult {
  beats: Beat[];
  /** The new beat's id (split) or the removed beat's id (merge). */
  affectedId: string;
}

export function splitBeat(
  beats: Beat[],
  acts: Act[],
  beatId: string,
  settings: Settings,
  at?: number,
): EditResult {
  const i = beats.findIndex((b) => b.id === beatId);
  const beat = beats[i];
  if (!beat) throw new BeatEditError(`No beat ${beatId}`);
  const pos = at ?? suggestSplit(beat.text);
  if (pos === null || pos <= 0 || pos >= beat.text.length) {
    throw new BeatEditError('This beat has only one sentence, so there is nowhere to split it.');
  }
  const firstText = beat.text.slice(0, pos).trimEnd();
  const secondStart = pos + (beat.text.slice(pos).length - beat.text.slice(pos).trimStart().length);
  const secondText = beat.text.slice(secondStart);
  const actName = acts.find((a) => a.id === beat.actId)?.name ?? '';
  const used = new Set(beats.map((b) => b.id));
  const newId = makeBeatId(actName, secondText, 0, used);

  const first: Beat = withEstimate(
    { ...beat, text: firstText, emphasis: cutEmphasis(beat.emphasis, 0, firstText.length) },
    settings.beats,
  );
  delete first.start;
  delete first.end;
  delete first.timingConfidence;
  const second: Beat = withEstimate(
    {
      id: newId,
      number: '',
      index: i + 1,
      actId: beat.actId,
      text: secondText,
      emphasis: cutEmphasis(beat.emphasis, secondStart, beat.text.length),
    },
    settings.beats,
  );
  const next = [...beats.slice(0, i), first, second, ...beats.slice(i + 1)];
  return { beats: assignNumbers(next, settings.beats.numbering), affectedId: newId };
}

/** Joins a beat with the next one in the same act. The first keeps its id; the second's id is returned. */
export function mergeWithNext(beats: Beat[], beatId: string, settings: Settings): EditResult {
  const i = beats.findIndex((b) => b.id === beatId);
  const a = beats[i];
  const b = beats[i + 1];
  if (!a) throw new BeatEditError(`No beat ${beatId}`);
  if (!b) throw new BeatEditError('This is the last beat, so there is nothing to merge with.');
  if (b.actId !== a.actId)
    throw new BeatEditError('The next beat is in another act. Beats only merge within an act.');
  const offset = a.text.length + 1;
  const merged: Beat = withEstimate(
    {
      ...a,
      text: `${a.text} ${b.text}`,
      emphasis: [
        ...a.emphasis,
        ...b.emphasis.map(([x, y]) => [x + offset, y + offset] as [number, number]),
      ],
    },
    settings.beats,
  );
  if (a.label === undefined && b.label !== undefined) merged.label = b.label;
  const notes = [a.notes, b.notes].filter(Boolean).join('\n');
  if (notes) merged.notes = notes;
  if (a.start !== undefined && b.end !== undefined) merged.end = b.end;
  const next = [...beats.slice(0, i), merged, ...beats.slice(i + 2)];
  return {
    beats:
      settings.beats.numbering === 'renumber'
        ? assignNumbers(next, 'renumber')
        : next.map((x, k) => ({ ...x, index: k })),
    affectedId: b.id,
  };
}
