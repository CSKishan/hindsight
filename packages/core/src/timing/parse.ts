/**
 * Timing file parsers (SPEC §8.6, §8.7).
 *  - character timestamps JSON (ElevenLabs-style `alignment`, bare or wrapped)
 *  - word timestamps JSON (WhisperX `segments[].words[]` / `word_segments`, or a plain array)
 *  - SRT and VTT (cue-level; word times interpolated by character position)
 */
import type { WordTiming } from '../schema.ts';

export interface TimedCue {
  start: number;
  end: number;
  text: string;
}

export type TimingFile =
  | {
      kind: 'words';
      format: 'chars' | 'whisperx' | 'array';
      words: WordTiming[];
      notices: string[];
    }
  | { kind: 'cues'; format: 'srt' | 'vtt'; cues: TimedCue[]; notices: string[] };

export class TimingParseError extends Error {}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseTimingFile(text: string, fileName = ''): TimingFile {
  const src = text.replace(/^\uFEFF/, '');
  const head = src.trimStart();
  if (head.startsWith('{') || head.startsWith('[') || /\.json$/i.test(fileName)) {
    let json: unknown;
    try {
      json = JSON.parse(src);
    } catch (e) {
      throw new TimingParseError(`This JSON file could not be read: ${(e as Error).message}`);
    }
    return parseTimingJson(json);
  }
  const subs = parseSubtitles(src);
  return { kind: 'cues', format: subs.format, cues: subs.cues, notices: subs.notices };
}

// ---------------------------------------------------------------- JSON

interface CharAlignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

function asCharAlignment(v: unknown): CharAlignment | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  for (const cand of [o, o.alignment, o.normalized_alignment]) {
    if (cand && typeof cand === 'object') {
      const c = cand as Record<string, unknown>;
      if (
        Array.isArray(c.characters) &&
        Array.isArray(c.character_start_times_seconds) &&
        Array.isArray(c.character_end_times_seconds)
      ) {
        return c as unknown as CharAlignment;
      }
    }
  }
  return null;
}

/** Groups characters between whitespace into words. */
export function wordsFromCharacters(a: CharAlignment): WordTiming[] {
  const words: WordTiming[] = [];
  let text = '';
  let start = 0;
  let end = 0;
  const n = Math.min(
    a.characters.length,
    a.character_start_times_seconds.length,
    a.character_end_times_seconds.length,
  );
  for (let i = 0; i < n; i++) {
    const ch = a.characters[i] as string;
    if (/^\s*$/.test(ch)) {
      if (text) words.push({ text, start, end });
      text = '';
      continue;
    }
    if (!text) start = a.character_start_times_seconds[i] as number;
    text += ch;
    end = a.character_end_times_seconds[i] as number;
  }
  if (text) words.push({ text, start, end });
  return words;
}

interface LooseWord {
  word?: unknown;
  text?: unknown;
  start?: unknown;
  end?: unknown;
}

/** Fills missing word times (WhisperX omits them for some tokens) from the neighbours. */
function fillMissing(raw: LooseWord[], notices: string[]): WordTiming[] {
  const words = raw
    .map((w) => ({
      text: String(w.word ?? w.text ?? '').trim(),
      start: isNum(w.start) ? w.start : NaN,
      end: isNum(w.end) ? w.end : NaN,
    }))
    .filter((w) => w.text);
  let filled = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as WordTiming;
    if (Number.isNaN(w.start) || Number.isNaN(w.end)) {
      const prev = words
        .slice(0, i)
        .reverse()
        .find((x) => !Number.isNaN(x.end));
      const next = words.slice(i + 1).find((x) => !Number.isNaN(x.start));
      const a = prev ? prev.end : next ? next.start : 0;
      const b = next ? next.start : a;
      if (Number.isNaN(w.start)) w.start = a;
      if (Number.isNaN(w.end)) w.end = Math.max(w.start, b);
      filled++;
    }
  }
  if (filled)
    notices.push(
      `${filled} words had no timestamps; their times were filled in from their neighbours.`,
    );
  return words;
}

export function parseTimingJson(json: unknown): TimingFile {
  const notices: string[] = [];
  const chars = asCharAlignment(json);
  if (chars) return { kind: 'words', format: 'chars', words: wordsFromCharacters(chars), notices };
  if (Array.isArray(json)) {
    return {
      kind: 'words',
      format: 'array',
      words: fillMissing(json as LooseWord[], notices),
      notices,
    };
  }
  if (json && typeof json === 'object') {
    const o = json as Record<string, unknown>;
    if (Array.isArray(o.segments)) {
      const raw = (o.segments as Array<Record<string, unknown>>).flatMap((s) =>
        Array.isArray(s.words) ? (s.words as LooseWord[]) : [],
      );
      if (raw.length)
        return { kind: 'words', format: 'whisperx', words: fillMissing(raw, notices), notices };
    }
    for (const key of ['word_segments', 'words']) {
      if (Array.isArray(o[key])) {
        return {
          kind: 'words',
          format: key === 'words' ? 'array' : 'whisperx',
          words: fillMissing(o[key] as LooseWord[], notices),
          notices,
        };
      }
    }
  }
  throw new TimingParseError(
    'This JSON has no word or character timestamps. Expected character arrays (TTS with timestamps), WhisperX segments with words, or a list of {word, start, end}.',
  );
}

// ---------------------------------------------------------------- SRT / VTT

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;

function toSeconds(m: RegExpMatchArray): number {
  const h = m[1] ? Number(m[1]) : 0;
  const ms = (m[4] as string).padEnd(3, '0');
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(ms) / 1000;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Removes HTML-ish tags (`<i>`, `<c.x>`, `<00:01.000>`) and ASS override blocks (`{\an8}`). */
export function stripCueTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, ''));
}

export function parseSubtitles(text: string): {
  format: 'srt' | 'vtt';
  cues: TimedCue[];
  notices: string[];
} {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const format: 'srt' | 'vtt' = /^WEBVTT/.test(src.trimStart()) ? 'vtt' : 'srt';
  const blocks = src.split(/\n[ \t]*\n/);
  const notices: string[] = [];
  let cues: TimedCue[] = [];
  let tagged = 0;
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .filter((l, i, arr) => !(i === arr.length - 1 && l.trim() === ''));
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue;
    const [left, right = ''] = (lines[ti] as string).split('-->');
    const a = (left as string).match(TIME);
    const b = right.match(TIME);
    if (!a || !b) continue;
    const rawText = lines.slice(ti + 1).join('\n');
    const clean = stripCueTags(rawText)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join(' ');
    if (
      clean !==
      rawText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' ')
    )
      tagged++;
    cues.push({ start: toSeconds(a), end: toSeconds(b), text: clean });
  }
  if (tagged) notices.push(`Removed formatting tags from ${tagged} cues.`);

  const unsorted = cues.some((c, i) => i > 0 && c.start < (cues[i - 1] as TimedCue).start);
  if (unsorted) {
    cues = cues
      .map((c, i) => ({ c, i }))
      .sort((x, y) => x.c.start - y.c.start || x.i - y.i)
      .map((x) => x.c);
    notices.push('Cues were out of order and have been sorted.');
  }
  let clipped = 0;
  for (let i = 0; i < cues.length - 1; i++) {
    const c = cues[i] as TimedCue;
    const next = cues[i + 1] as TimedCue;
    if (c.end > next.start) {
      c.end = next.start;
      clipped++;
    }
  }
  if (clipped) notices.push(`Clipped ${clipped} overlapping cues.`);
  const before = cues.length;
  cues = cues.filter((c) => c.end > c.start && c.text);
  if (cues.length < before)
    notices.push(`Dropped ${before - cues.length} empty or zero-length cues.`);
  return { format, cues, notices };
}

/** Word times inside each cue, interpolated by character position. */
export function wordsFromCues(cues: TimedCue[]): WordTiming[] {
  const out: WordTiming[] = [];
  for (const c of cues) {
    const text = c.text;
    const len = text.length || 1;
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const a = m.index;
      const b = m.index + m[0].length;
      out.push({
        text: m[0],
        start: c.start + ((c.end - c.start) * a) / len,
        end: c.start + ((c.end - c.start) * b) / len,
      });
    }
  }
  return out;
}

/** Words from any parsed timing file. */
export function timingWords(file: TimingFile): WordTiming[] {
  return file.kind === 'words' ? file.words : wordsFromCues(file.cues);
}
