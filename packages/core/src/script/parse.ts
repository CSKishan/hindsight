/**
 * Script parser (SPEC §8.1).
 *
 * - First `# ` heading (before any act or beat) is the title.
 * - `## ` starts an act; its text is the act name. Without any `##` everything is one act.
 * - A blank line separates beats. Consecutive text lines join with a space.
 * - `[[text]]` is a label (not spoken). `**word**` is emphasis (range kept). `> ` lines are notes.
 * - Other Markdown is reduced to plain text: links keep their text, `*x*` / `_x_` / backticks are
 *   dropped, list bullets and extra heading hashes are removed. HTML comments are ignored.
 */

export interface ParsedBeat {
  text: string;
  emphasis: Array<[number, number]>;
  label?: string;
  notes?: string;
  actIndex: number;
  /** 1-based line of the beat's first line in the source, for messages. */
  line: number;
}

export interface ParsedAct {
  name: string;
}

export interface ParseIssue {
  line: number;
  message: string;
}

export interface ParsedScript {
  title?: string;
  acts: ParsedAct[];
  beats: ParsedBeat[];
  issues: ParseIssue[];
}

interface Inline {
  text: string;
  emphasis: Array<[number, number]>;
  labels: string[];
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Converts one line of inline Markdown to plain text, tracking emphasis ranges and labels. */
export function inlineToPlain(line: string): Inline {
  let out = '';
  const emphasis: Array<[number, number]> = [];
  const labels: string[] = [];
  let boldStart = -1;
  const push = (s: string) => {
    for (const ch of s) {
      if (/\s/.test(ch)) {
        if (out.length === 0 || out.endsWith(' ')) continue;
        out += ' ';
      } else {
        out += ch;
      }
    }
  };

  let i = 0;
  while (i < line.length) {
    const rest = line.slice(i);
    if (rest.startsWith('[[')) {
      const close = rest.indexOf(']]');
      if (close > 1) {
        labels.push(rest.slice(2, close).trim());
        i += close + 2;
        continue;
      }
    }
    if (rest.startsWith('**')) {
      if (boldStart >= 0) {
        // Close: trim a trailing space out of the range.
        const end = out.endsWith(' ') ? out.length - 1 : out.length;
        if (end > boldStart) emphasis.push([boldStart, end]);
        boldStart = -1;
      } else {
        boldStart = out.endsWith(' ') || out.length === 0 ? out.length : out.length;
      }
      i += 2;
      continue;
    }
    const link = rest.match(/^\[([^\]]+)\]\(([^)]*)\)/);
    if (link) {
      push(link[1] as string);
      i += link[0].length;
      continue;
    }
    const ch = line[i] as string;
    if (ch === '`') {
      i++;
      continue;
    }
    if (ch === '*' || ch === '_') {
      const prev = line[i - 1];
      const next = line[i + 1];
      // A marker, not part of a word like snake_case.
      if (!(isWordChar(prev) && isWordChar(next))) {
        i++;
        continue;
      }
    }
    push(ch);
    i++;
  }
  // Trim trailing space, clamping ranges.
  if (out.endsWith(' ')) out = out.slice(0, -1);
  const clamped = emphasis
    .map(([a, b]) => [Math.min(a, out.length), Math.min(b, out.length)] as [number, number])
    .filter(([a, b]) => b > a);
  return { text: out, emphasis: clamped, labels };
}

export function parseScript(source: string): ParsedScript {
  const src = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  // Comments become a marker so that a line holding only a comment disappears entirely
  // instead of turning into a blank line (which would split a beat).
  const marked = src.replace(/<!--[\s\S]*?-->/g, '\uE000');
  const lines = marked.split('\n');

  const acts: ParsedAct[] = [];
  const beats: ParsedBeat[] = [];
  const issues: ParseIssue[] = [];
  let title: string | undefined;

  let cur: { parts: Inline[]; notes: string[]; line: number } | null = null;

  const flush = () => {
    if (!cur) return;
    const { parts, notes, line } = cur;
    cur = null;
    let text = '';
    const emphasis: Array<[number, number]> = [];
    const labels: string[] = [];
    for (const p of parts) {
      if (!p.text) {
        labels.push(...p.labels);
        continue;
      }
      const offset = text ? text.length + 1 : 0;
      text = text ? `${text} ${p.text}` : p.text;
      for (const [a, b] of p.emphasis) emphasis.push([a + offset, b + offset]);
      labels.push(...p.labels);
    }
    if (!text) {
      const prev = beats.at(-1);
      if (notes.length && prev) {
        prev.notes = [prev.notes, ...notes].filter(Boolean).join('\n');
        issues.push({
          line,
          message: 'A note with no spoken text was attached to the previous beat.',
        });
      } else if (labels.length || notes.length) {
        issues.push({ line, message: 'A beat with no spoken text was ignored.' });
      }
      return;
    }
    if (acts.length === 0) acts.push({ name: '' });
    const beat: ParsedBeat = { text, emphasis, actIndex: acts.length - 1, line };
    if (labels.length) beat.label = labels.join(' · ');
    if (labels.length > 1)
      issues.push({ line, message: 'A beat has several labels; they were joined.' });
    if (notes.length) beat.notes = notes.join('\n');
    beats.push(beat);
  };

  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    if (raw.includes('\uE000') && raw.replace(/\uE000/g, '').trim() === '') return;
    const line = raw.replace(/\uE000/g, '').trim();
    if (line === '') {
      flush();
      return;
    }
    if (/^##\s+/.test(line) && !/^###/.test(line)) {
      flush();
      acts.push({ name: inlineToPlain(line.replace(/^##\s+/, '')).text });
      return;
    }
    if (
      /^#\s+/.test(line) &&
      title === undefined &&
      acts.length === 0 &&
      beats.length === 0 &&
      !cur
    ) {
      title = inlineToPlain(line.replace(/^#\s+/, '')).text;
      return;
    }
    if (/^>/.test(line)) {
      const note = inlineToPlain(line.replace(/^>\s?/, '')).text;
      if (!cur) cur = { parts: [], notes: [], line: lineNo };
      if (note) cur.notes.push(note);
      return;
    }
    const stripped = line.replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, '');
    if (!cur) cur = { parts: [], notes: [], line: lineNo };
    cur.parts.push(inlineToPlain(stripped));
  });
  flush();

  // Drop acts that ended up with no beats, re-indexing the rest.
  const used = new Set(beats.map((b) => b.actIndex));
  const remap = new Map<number, number>();
  const keptActs: ParsedAct[] = [];
  acts.forEach((a, i) => {
    if (used.has(i)) {
      remap.set(i, keptActs.length);
      keptActs.push(a);
    } else {
      issues.push({ line: 0, message: `Act "${a.name}" has no beats and was ignored.` });
    }
  });
  for (const b of beats) b.actIndex = remap.get(b.actIndex) as number;

  const out: ParsedScript = { acts: keptActs, beats, issues };
  if (title !== undefined) out.title = title;
  return out;
}
