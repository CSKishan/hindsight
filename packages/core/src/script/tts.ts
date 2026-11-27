/**
 * `tts.txt` (SPEC §8.1): the spoken text of each beat, beats separated by a blank line, acts by
 * two blank lines, no labels, notes or markup.
 */
import type { Beat } from '../schema.ts';

export function toTtsText(beats: Pick<Beat, 'text' | 'actId'>[]): string {
  let out = '';
  beats.forEach((b, i) => {
    if (i > 0) out += b.actId !== beats[i - 1]?.actId ? '\n\n\n' : '\n\n';
    out += b.text;
  });
  return out ? out + '\n' : '';
}
