/**
 * A script review before anything is recorded or generated: beat count, length, act balance and
 * the beats that will flash by or hold too long, with plain suggestions. Used by the MCP server's
 * check_script tool so Claude can write a script to Hindsight's format and fix it before the voice.
 */
import { buildBeats } from '../beats/build.ts';
import { beatSeconds, beatWarnings, durationBand } from '../beats/estimate.ts';
import type { Settings } from '../settings.ts';
import { parseScript } from './parse.ts';

export interface ScriptCheck {
  ok: boolean;
  title: string | null;
  beats: number;
  words: number;
  /** Estimated narration length at settings.beats.wpm. */
  seconds: number;
  acts: Array<{ name: string; beats: number; seconds: number }>;
  bands: Record<'flash' | 'short' | 'ideal' | 'long' | 'hold', number>;
  /** Beats outside the warning limits. */
  problems: Array<{ number: string; seconds: number; issue: 'flash' | 'hold'; text: string }>;
  /** Lines the parser couldn't read as intended. */
  issues: Array<{ line: number; message: string }>;
  suggestions: string[];
}

export interface ScriptCheckOptions {
  /** Target video length in minutes, if any. */
  targetMinutes?: number;
}

const excerpt = (t: string, n = 70) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export function checkScript(
  text: string,
  settings: Settings,
  opts: ScriptCheckOptions = {},
): ScriptCheck {
  const parsed = parseScript(text);
  const built = buildBeats(parsed, settings);
  const beats = built.beats;
  const bands = { flash: 0, short: 0, ideal: 0, long: 0, hold: 0 };
  let seconds = 0;
  let words = 0;
  for (const b of beats) {
    const s = beatSeconds(b);
    seconds += s;
    words += b.words;
    bands[durationBand(s, settings.beats)]++;
  }
  const acts = built.acts.map((a) => {
    const inAct = beats.filter((b) => b.actId === a.id);
    return {
      name: a.name,
      beats: inAct.length,
      seconds: Math.round(inAct.reduce((t, b) => t + beatSeconds(b), 0)),
    };
  });
  const byId = new Map(beats.map((b) => [b.id, b]));
  const problems = beatWarnings(beats, settings.beats).map((w) => ({
    number: w.number,
    seconds: Math.round(w.seconds * 10) / 10,
    issue: w.code as 'flash' | 'hold',
    text: excerpt(byId.get(w.beatId)?.text ?? ''),
  }));

  const suggestions: string[] = [];
  if (!beats.length) suggestions.push('The script has no beats. Separate beats with blank lines.');
  if (beats.length && !text.split(/\r?\n/).some((l) => /^##\s+\S/.test(l)))
    suggestions.push(
      'Add "## Act name" headings (3–5 acts). They become the video’s chapters and colour regions.',
    );
  const flash = problems.filter((p) => p.issue === 'flash');
  const hold = problems.filter((p) => p.issue === 'hold');
  if (flash.length)
    suggestions.push(
      `${flash.length} beat${flash.length > 1 ? 's' : ''} flash by (under ${settings.beats.warnMin} s): ${flash
        .slice(0, 8)
        .map((p) => p.number)
        .join(', ')}${flash.length > 8 ? '…' : ''}. Merge each with its neighbour or add a clause.`,
    );
  if (hold.length)
    suggestions.push(
      `${hold.length} beat${hold.length > 1 ? 's' : ''} hold too long (over ${settings.beats.warnMax} s): ${hold
        .slice(0, 8)
        .map((p) => p.number)
        .join(
          ', ',
        )}${hold.length > 8 ? '…' : ''}. Split each at a sentence: one image per thought.`,
    );
  for (const a of acts)
    if (a.beats > 0 && a.beats < 4)
      suggestions.push(
        `The act "${a.name}" has only ${a.beats} beat${a.beats > 1 ? 's' : ''}; give it at least 4 or merge it with a neighbour.`,
      );
  if (beats.length > 0 && beats.length < 40)
    suggestions.push(
      `${beats.length} beats is few for a logo reveal: the shape reads best with 60–250 tiles.`,
    );
  if (beats.length > 400)
    suggestions.push(
      `${beats.length} beats makes small tiles; check legibility after set_logo, or merge short beats.`,
    );
  if (opts.targetMinutes) {
    const target = opts.targetMinutes * 60;
    const diff = seconds - target;
    if (Math.abs(diff) > target * 0.1)
      suggestions.push(
        `About ${Math.round(seconds / 60)} min at ${settings.beats.wpm} wpm against a ${opts.targetMinutes}-minute target: ${diff > 0 ? 'cut' : 'add'} about ${Math.abs(Math.round((diff / 60) * settings.beats.wpm))} words.`,
      );
  }
  for (const i of parsed.issues.slice(0, 5)) suggestions.push(`Line ${i.line}: ${i.message}`);

  return {
    ok: beats.length > 0 && problems.length === 0 && parsed.issues.length === 0,
    title: built.title ?? null,
    beats: beats.length,
    words,
    seconds: Math.round(seconds),
    acts,
    bands,
    problems,
    issues: parsed.issues,
    suggestions,
  };
}
