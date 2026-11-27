/**
 * Text normalisation shared by estimates, alignment, re-import matching and prompt matching.
 */
import { numberToWords } from './numbers.ts';

const EDGE_PUNCT = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** True when a whitespace token is a number such as "1998", "4,000", "3rd" or "1871,". */
export function isNumberToken(token: string): boolean {
  return numberToWords(token.replace(EDGE_PUNCT, '')) !== null;
}

/**
 * Normalises one written word to its spoken lowercase tokens (SPEC §8.6): unify apostrophes and
 * hyphens, drop punctuation, expand digits. "1998," → ["nineteen", "ninety", "eight"],
 * "fishermen's" → ["fishermens"], "lantern-room" → ["lantern", "room"].
 */
export function normaliseWord(word: string): string[] {
  const unified = word.replace(/[‘’ʼ`]/g, "'").replace(/[‐-―/]/g, '-');
  const out: string[] = [];
  for (const part of unified.split('-')) {
    const core = part.replace(EDGE_PUNCT, '');
    if (!core) continue;
    const spoken = numberToWords(core);
    if (spoken !== null) {
      out.push(...spoken.split(' '));
      continue;
    }
    const cleaned = core
      .toLowerCase()
      .replace(/'/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    if (!cleaned) continue;
    for (const t of cleaned.split(' ')) {
      const n = numberToWords(t);
      out.push(...(n !== null ? n.split(' ') : [t]));
    }
  }
  return out;
}

/** Normalised tokens for a whole text. */
export function normaliseText(text: string): string[] {
  return splitWords(text).flatMap(normaliseWord);
}

/** Whitespace tokens of a text (the "words" of SPEC §8.2). */
export function splitWords(text: string): string[] {
  const t = text.trim();
  return t ? t.split(/\s+/) : [];
}

/**
 * Word count for estimates (SPEC §8.2): whitespace tokens, where a number counts as the words
 * of its spoken form ("1998" → "nineteen ninety eight" = 3).
 */
export function countSpokenWords(text: string): number {
  let n = 0;
  for (const w of splitWords(text)) {
    const spoken = numberToWords(w.replace(EDGE_PUNCT, ''));
    n += spoken !== null ? spoken.split(' ').length : 1;
  }
  return n;
}

/** Sentence count: terminal punctuation followed by space or end. At least 1 for non-empty text. */
export function countSentences(text: string): number {
  if (!text.trim()) return 0;
  const m = text.match(/[.!?]+["'”’)\]]*(?=\s|$)/g);
  return Math.max(1, m ? m.length : 0);
}

/** Jaccard similarity of two token sets. Two empty sets count as identical. */
export function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const A = a instanceof Set ? (a as Set<string>) : new Set(a);
  const B = b instanceof Set ? (b as Set<string>) : new Set(b);
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Levenshtein distance, stopping early once it exceeds `max`. */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(
        (prev[j] as number) + 1,
        (cur[j - 1] as number) + 1,
        (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] as number;
}
