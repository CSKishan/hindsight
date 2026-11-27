/** Duration estimates and bands (SPEC §8.2). */
import type { Beat } from '../schema.ts';
import type { Settings } from '../settings.ts';
import { countSentences, countSpokenWords } from '../text/normalise.ts';

export type BeatsSettings = Settings['beats'];

/** `words / wpm · 60 + pauseAfterSentence · sentences`, rounded to milliseconds. */
export function estimateSeconds(
  text: string,
  s: Pick<BeatsSettings, 'wpm' | 'pauseAfterSentence'>,
): number {
  const words = countSpokenWords(text);
  const sentences = countSentences(text);
  return Math.round(((words / s.wpm) * 60 + s.pauseAfterSentence * sentences) * 1000) / 1000;
}

export type Band = 'flash' | 'short' | 'ideal' | 'long' | 'hold';

export interface BeatWarning {
  beatId: string;
  number: string;
  code: 'flash' | 'hold';
  seconds: number;
  message: string;
}

/** The duration used for bands: real when timed, otherwise the estimate. */
export function beatSeconds(beat: Pick<Beat, 'start' | 'end' | 'estSeconds'>): number {
  return beat.start !== undefined && beat.end !== undefined
    ? beat.end - beat.start
    : beat.estSeconds;
}

export function durationBand(seconds: number, s: BeatsSettings): Band {
  if (seconds < s.warnMin) return 'flash';
  if (seconds > s.warnMax) return 'hold';
  if (seconds < s.idealMin) return 'short';
  if (seconds > s.idealMax) return 'long';
  return 'ideal';
}

export function beatWarnings(beats: Beat[], s: BeatsSettings): BeatWarning[] {
  const out: BeatWarning[] = [];
  for (const b of beats) {
    const seconds = beatSeconds(b);
    const band = durationBand(seconds, s);
    if (band === 'flash') {
      out.push({
        beatId: b.id,
        number: b.number,
        code: 'flash',
        seconds,
        message: 'Image flashes by. Merge with the next beat?',
      });
    } else if (band === 'hold') {
      out.push({
        beatId: b.id,
        number: b.number,
        code: 'hold',
        seconds,
        message: 'Image holds too long. Split at a sentence?',
      });
    }
  }
  return out;
}

/** Calibration (SPEC §8.2): the wpm that would have made the estimates match the real timings. */
export function calibrateWpm(
  beats: Beat[],
  s: Pick<BeatsSettings, 'pauseAfterSentence'>,
): number | undefined {
  let words = 0;
  let seconds = 0;
  for (const b of beats) {
    if (b.start === undefined || b.end === undefined) continue;
    words += countSpokenWords(b.text);
    seconds += b.end - b.start - s.pauseAfterSentence * Math.max(0, countSentences(b.text) - 1);
  }
  if (!words || seconds <= 0) return undefined;
  return Math.round((words / seconds) * 60);
}
