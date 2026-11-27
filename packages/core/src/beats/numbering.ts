/**
 * Beat numbering (SPEC §8.3).
 * - `renumber`: numbers follow the index ("1", "2", …).
 * - `frozen`: beats that already have a number keep it; a beat without one (inserted) takes the
 *   previous beat's base number plus the next free letter ("37a", "37b").
 */
import type { Beat } from '../schema.ts';

const NUM = /^(\d+)([a-z]*)$/;

function nextLetters(s: string): string {
  if (!s) return 'a';
  const chars = [...s];
  let i = chars.length - 1;
  while (i >= 0 && chars[i] === 'z') {
    chars[i] = 'a';
    i--;
  }
  if (i < 0) return 'a' + chars.join('');
  chars[i] = String.fromCharCode((chars[i] as string).charCodeAt(0) + 1);
  return chars.join('');
}

/**
 * @param beats beats in order; `number` is '' for beats that need one (frozen mode)
 */
export function assignNumbers(beats: Beat[], mode: 'renumber' | 'frozen'): Beat[] {
  if (mode === 'renumber') return beats.map((b, i) => ({ ...b, index: i, number: String(i + 1) }));
  const taken = new Set(beats.map((b) => b.number).filter(Boolean));
  let prev = '0';
  return beats.map((b, i) => {
    if (b.number) {
      prev = b.number;
      return { ...b, index: i };
    }
    const m = prev.match(NUM);
    const base = m ? (m[1] as string) : prev;
    let suffix = m ? (m[2] as string) : '';
    let candidate: string;
    do {
      suffix = nextLetters(suffix);
      candidate = base + suffix;
    } while (taken.has(candidate));
    taken.add(candidate);
    prev = candidate;
    return { ...b, index: i, number: candidate };
  });
}

/** Normalises a beat number for comparison: "037" → "37", "37A" → "37a". */
export function normaliseBeatNumber(n: string): string {
  const m = n
    .trim()
    .toLowerCase()
    .match(/^0*(\d+)([a-z]*)$/);
  if (!m) return n.trim().toLowerCase();
  return `${m[1] === '' ? '0' : m[1]}${m[2]}`;
}
