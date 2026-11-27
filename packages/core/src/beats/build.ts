/** Turns a parsed script into beats and acts with ids, numbers and estimates. */
import type { Act, Beat } from '../schema.ts';
import type { ParsedScript } from '../script/parse.ts';
import type { Settings } from '../settings.ts';
import { countSpokenWords } from '../text/normalise.ts';
import { estimateSeconds } from './estimate.ts';
import { makeActId, makeBeatId } from './ids.ts';

/** Default act colours, from the reference mockup; they cycle. */
export const ACT_COLOURS = [
  '#e0523f',
  '#f0b429',
  '#2fa36b',
  '#3b7de0',
  '#8e5bd6',
  '#e07a3f',
  '#2f9fa3',
  '#c94f7c',
];

export function buildActs(names: string[]): Act[] {
  const used = new Set<string>();
  const seen = new Map<string, number>();
  return names.map((name, i) => {
    const occ = seen.get(name) ?? 0;
    seen.set(name, occ + 1);
    return {
      id: makeActId(name, occ, used),
      name: name || `Act ${i + 1}`,
      colourHex: ACT_COLOURS[i % ACT_COLOURS.length] as string,
    };
  });
}

/** Fills `words` and `estSeconds` from the text. */
export function withEstimate<T extends Pick<Beat, 'text'>>(
  beat: T,
  s: Settings['beats'],
): T & Pick<Beat, 'words' | 'estSeconds'> {
  return { ...beat, words: countSpokenWords(beat.text), estSeconds: estimateSeconds(beat.text, s) };
}

export interface BuiltScript {
  title?: string;
  acts: Act[];
  beats: Beat[];
}

/** Fresh beats for a script seen for the first time: new ids, numbers follow the index. */
export function buildBeats(parsed: ParsedScript, settings: Settings): BuiltScript {
  const acts = buildActs(parsed.acts.map((a) => a.name));
  const used = new Set<string>();
  const occurrences = new Map<string, number>();
  const beats = parsed.beats.map((pb, index) => {
    const act = acts[pb.actIndex] as Act;
    const actName = parsed.acts[pb.actIndex]?.name ?? '';
    const key = `${actName}\u0000${pb.text}`;
    const occ = occurrences.get(key) ?? 0;
    occurrences.set(key, occ + 1);
    const beat: Beat = withEstimate(
      {
        id: makeBeatId(actName, pb.text, occ, used),
        number: String(index + 1),
        index,
        actId: act.id,
        text: pb.text,
        emphasis: pb.emphasis.map(([a, b]) => [a, b] as [number, number]),
      },
      settings.beats,
    );
    if (pb.label !== undefined) beat.label = pb.label;
    if (pb.notes !== undefined) beat.notes = pb.notes;
    return beat;
  });
  const out: BuiltScript = { acts, beats };
  if (parsed.title !== undefined) out.title = parsed.title;
  return out;
}

/** Resets `index` to array order. Numbers are handled by `assignNumbers`. */
export function reindex(beats: Beat[]): Beat[] {
  return beats.map((b, index) => (b.index === index ? b : { ...b, index }));
}
