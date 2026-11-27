/** Stable short ids (SPEC §8.3). */
import { normaliseText } from '../text/normalise.ts';

/** FNV-1a over UTF-16 code units, folded to 24 bits → 6 hex digits. */
export function hash6(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (((h >>> 24) ^ h) & 0xffffff).toString(16).padStart(6, '0');
}

/**
 * A beat id from `(act name, text, occurrence)`. `used` guards against collisions: on a clash
 * the id is re-hashed with a salt, deterministically.
 */
export function makeBeatId(
  actName: string,
  text: string,
  occurrence: number,
  used: Set<string>,
): string {
  const key = `${actName}\u0000${normaliseText(text).join(' ')}\u0000${occurrence}`;
  let id = `b_${hash6(key)}`;
  for (let salt = 1; used.has(id); salt++) id = `b_${hash6(`${key}\u0000${salt}`)}`;
  used.add(id);
  return id;
}

export function makeActId(name: string, occurrence: number, used: Set<string>): string {
  const key = `${name}\u0000${occurrence}`;
  let id = `a_${hash6(key)}`;
  for (let salt = 1; used.has(id); salt++) id = `a_${hash6(`${key}\u0000${salt}`)}`;
  used.add(id);
  return id;
}
