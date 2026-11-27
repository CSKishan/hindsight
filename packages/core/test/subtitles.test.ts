import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import type { Beat, SubtitleCue } from '../src/schema.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';
import { chunkBeat, chunkSubtitles, type ChunkOptions } from '../src/subtitles/chunk.ts';
import { karaokeDurations, toAss, toSrt, toVtt } from '../src/subtitles/formats.ts';
import { getPreset, PRESETS, resolveStyle } from '../src/subtitles/presets.ts';
import { alignBeats } from '../src/timing/align.ts';
import { parseSubtitles, parseTimingFile, timingWords } from '../src/timing/parse.ts';
import { readSample } from './helpers.ts';
import { bestOf } from './helpers.ts';

const S = DEFAULT_SETTINGS;
const LINES: ChunkOptions = {
  mode: 'lines',
  maxChars: 42,
  maxLines: 2,
  minCue: 0.8,
  maxCue: 6,
  wordsPerCue: 2,
};

function aligned() {
  const built = buildBeats(parseScript(readSample('demo/script.md')), S);
  const r = alignBeats(
    built.beats,
    timingWords(parseTimingFile(readSample('demo/timings.words.json'))),
    { source: 'words' },
  );
  return { ...built, beats: r.beats, words: r.words };
}

/** Minimal ASS parser for validation (sections, Format/field counts, times, \k totals). */
function parseAss(text: string) {
  const sections = new Map<string, string[]>();
  let cur = '';
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const sec = line.match(/^\[(.+)\]$/);
    if (sec) {
      cur = sec[1]!;
      sections.set(cur, []);
    } else if (line && !line.startsWith(';')) sections.get(cur)?.push(line);
  }
  const fields = (sectionName: string, kind: string) => {
    const lines = sections.get(sectionName) ?? [];
    const format = lines
      .find((l) => l.startsWith('Format:'))!
      .slice(7)
      .split(',')
      .map((s) => s.trim());
    return lines
      .filter((l) => l.startsWith(`${kind}:`))
      .map((l) => {
        const parts = l
          .slice(kind.length + 1)
          .trim()
          .split(',');
        const head = parts.slice(0, format.length - 1);
        const rec: Record<string, string> = {};
        format.forEach((f, i) => {
          rec[f] =
            i < format.length - 1 ? head[i]!.trim() : parts.slice(format.length - 1).join(',');
        });
        expect(parts.length).toBeGreaterThanOrEqual(format.length);
        return rec;
      });
  };
  const toSec = (t: string) => {
    const m = t.match(/^(\d+):(\d\d):(\d\d)\.(\d\d)$/);
    expect(m, `bad ASS time ${t}`).not.toBeNull();
    return Number(m![1]) * 3600 + Number(m![2]) * 60 + Number(m![3]) + Number(m![4]) / 100;
  };
  return {
    sections,
    styles: fields('V4+ Styles', 'Style'),
    events: fields('Events', 'Dialogue'),
    toSec,
  };
}

describe('chunking', () => {
  it('respects maxChars and maxLines, and never crosses a beat (§18)', () => {
    const { beats, words } = aligned();
    for (const opts of [
      LINES,
      { ...LINES, maxChars: 22 },
      { ...LINES, maxChars: 16, maxLines: 1 },
    ]) {
      const cues = chunkSubtitles(beats, words, opts);
      for (const c of cues) {
        expect(c.lines.length).toBeLessThanOrEqual(opts.maxLines);
        for (const l of c.lines) {
          // A single word longer than maxChars is the only allowed overflow.
          if (l.includes(' ')) expect(l.length).toBeLessThanOrEqual(opts.maxChars);
        }
        const beat = beats.find((b) => b.id === c.beatId)!;
        expect(beat.text.includes(c.lines.join(' '))).toBe(true);
        expect(c.start).toBeGreaterThanOrEqual(beat.start! - 1e-9);
        expect(c.end).toBeGreaterThan(c.start);
      }
      // Every beat's words appear exactly once.
      for (const b of beats) {
        expect(
          cues
            .filter((c) => c.beatId === b.id)
            .map((c) => c.lines.join(' '))
            .join(' '),
        ).toBe(b.text);
      }
      for (let i = 1; i < cues.length; i++)
        expect(cues[i]!.start).toBeGreaterThanOrEqual(cues[i - 1]!.end - 1e-9);
    }
  });

  it('never splits inside emphasis or a number group', () => {
    const beat = buildBeats(
      parseScript(
        'On 3 November 1927 the keeper said **this whole phrase must stay together** and then rested.',
      ),
      S,
    ).beats[0]!;
    const cues = chunkBeat({ ...beat, start: 0, end: 8 }, undefined, {
      ...LINES,
      maxChars: 20,
      maxLines: 1,
    });
    const joined = cues.map((c) => c.lines.join(' '));
    expect(joined.some((t) => t.includes('3 November 1927'))).toBe(true);
    // The emphasis span (39 chars) can't fit in 20, so it stays whole on its own cue.
    expect(joined.some((t) => t.includes('this whole phrase must stay together'))).toBe(true);
  });

  it('prefers punctuation and puts the longer line at the bottom', () => {
    const beat = buildBeats(
      parseScript('By midnight, the wind was tearing slates from the roofs of Gull Point.'),
      S,
    ).beats[0]!;
    const [cue] = chunkBeat({ ...beat, start: 0, end: 4 }, undefined, LINES);
    expect(cue!.lines).toHaveLength(2);
    expect(cue!.lines[0]!.length).toBeLessThanOrEqual(cue!.lines[1]!.length);
  });

  it('extends cues shorter than minCue when a merge would not fit', () => {
    const beat: Beat = {
      ...buildBeats(parseScript('Alpha beta gamma delta. Epsilon zeta eta theta.'), S).beats[0]!,
      start: 0,
      end: 4,
    };
    const times = [
      [0, 0.1],
      [0.1, 0.2],
      [0.2, 0.3],
      [0.3, 0.4],
      [2, 2.5],
      [2.5, 3],
      [3, 3.5],
      [3.5, 4],
    ];
    const words = beat.text
      .split(' ')
      .map((text, i) => ({ text, start: times[i]![0]!, end: times[i]![1]! }));
    const cues = chunkBeat(beat, words, { ...LINES, maxChars: 24, maxLines: 1 });
    expect(cues.map((c) => c.lines.join(' '))).toEqual([
      'Alpha beta gamma delta.',
      'Epsilon zeta eta theta.',
    ]);
    expect(cues[0]!.end - cues[0]!.start).toBeCloseTo(0.8, 6);
  });

  it('merges a too-short cue back when it fits', () => {
    // maxCue forces a split, leaving a 0.3 s tail that merges back into its neighbour.
    const beat: Beat = {
      ...buildBeats(parseScript('One two three four.'), S).beats[0]!,
      start: 0,
      end: 2,
    };
    const times = [
      [0, 0.5],
      [0.5, 1.0],
      [1.0, 1.7],
      [1.7, 2.0],
    ];
    const words = beat.text
      .split(' ')
      .map((text, i) => ({ text, start: times[i]![0]!, end: times[i]![1]! }));
    const cues = chunkBeat(beat, words, { ...LINES, maxCue: 1.9, minCue: 0.8 });
    for (const c of cues) expect(c.end - c.start).toBeGreaterThanOrEqual(0.8 - 1e-9);
  });

  it('splits cues longer than maxCue', () => {
    const { beats, words } = aligned();
    const cues = chunkSubtitles(beats, words, { ...LINES, maxCue: 2.5 });
    for (const c of cues)
      if ((c.words?.length ?? 0) > 1) expect(c.end - c.start).toBeLessThanOrEqual(2.5 + 0.8);
  });

  it('groups words in word mode and bridges small gaps', () => {
    const { beats, words } = aligned();
    const cues = chunkSubtitles(beats.slice(0, 3), words, {
      ...LINES,
      mode: 'words',
      wordsPerCue: 2,
    });
    for (const c of cues) expect(c.words!.length).toBeLessThanOrEqual(2);
    for (let i = 1; i < cues.length; i++) {
      const gap = cues[i]!.start - cues[i - 1]!.end;
      if (cues[i]!.beatId === cues[i - 1]!.beatId) expect(gap === 0 || gap >= 0.15).toBe(true);
    }
  });

  it('chunks the demo in under 100 ms', () => {
    const { beats, words } = aligned();
    expect(
      bestOf(3, () => {
        for (let k = 0; k < 6; k++) chunkSubtitles(beats, words, LINES);
      }),
    ).toBeLessThan(100);
  });
});

describe('formats', () => {
  const { beats, words, acts } = aligned();
  const cues = chunkSubtitles(beats, words, LINES);
  const actColour = (beatId: string) =>
    acts.find((a) => a.id === beats.find((b) => b.id === beatId)!.actId)!.colourHex;

  it('writes SRT that parses back to the same cues', () => {
    const srt = toSrt(cues);
    expect(srt).not.toMatch(/\*\*|<b>/);
    const back = parseSubtitles(srt);
    expect(back.notices).toEqual([]);
    expect(back.cues).toHaveLength(cues.length);
    back.cues.forEach((c, i) => {
      expect(c.text).toBe(cues[i]!.lines.join(' '));
      expect(c.start).toBeCloseTo(cues[i]!.start, 3);
    });
  });

  it('writes VTT, optionally with <b> emphasis', () => {
    const vtt = toVtt(cues, { boldEmphasis: true });
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt).toContain('<b>thirty-one</b>');
    const back = parseSubtitles(vtt);
    expect(back.format).toBe('vtt');
    expect(back.cues).toHaveLength(cues.length);
    expect(toVtt(cues)).not.toContain('<b>');
  });

  it('writes valid ASS for every preset at both aspects', () => {
    for (const p of PRESETS) {
      for (const aspect of ['16:9', '9:16'] as const) {
        const ass = toAss(cues, p, { aspect, actColour });
        const parsed = parseAss(ass);
        expect([...parsed.sections.keys()]).toEqual(['Script Info', 'V4+ Styles', 'Events']);
        expect(parsed.styles).toHaveLength(1);
        expect(parsed.styles[0]!.Name).toBe(p.name);
        expect(parsed.events).toHaveLength(cues.length);
        for (const e of parsed.events) {
          expect(parsed.toSec(e.End!)).toBeGreaterThanOrEqual(parsed.toSec(e.Start!));
          expect(e.Style).toBe(p.name);
          // Braces balance.
          expect((e.Text!.match(/\{/g) ?? []).length).toBe((e.Text!.match(/\}/g) ?? []).length);
        }
        const r = resolveStyle(p, aspect);
        expect(Number(parsed.styles[0]!.Fontsize)).toBe(
          Math.round((r.sizePct / 100) * (aspect === '9:16' ? 1920 : 1080)),
        );
      }
    }
  });

  it('karaoke \\k totals equal the cue duration (§18)', () => {
    const ass = toAss(cues, getPreset('karaoke')!, { aspect: '16:9', actColour });
    const parsed = parseAss(ass);
    parsed.events.forEach((e) => {
      const ks = [...e.Text!.matchAll(/\\k(\d+)/g)].map((m) => Number(m[1]));
      expect(ks.length).toBeGreaterThan(0);
      const dur = Math.round((parsed.toSec(e.End!) - parsed.toSec(e.Start!)) * 100);
      expect(Math.abs(ks.reduce((a, b) => a + b, 0) - dur)).toBeLessThanOrEqual(1);
    });
    for (const c of cues)
      expect(karaokeDurations(c).reduce((a, b) => a + b, 0)).toBe(
        Math.round((c.end - c.start) * 100),
      );
  });

  it('maps emphasis to inline colour and labels to chips', () => {
    const ass = toAss(cues, getPreset('clean-pill')!, { aspect: '16:9', actColour });
    expect(ass).toMatch(/\{\\1c&H3F52E0&\}thirty-one\{\\1c&HFFFFFF&\}/);
    expect(ass).toMatch(/1871\{\\1c&HFFFFFF&\\fnDM Sans\} {2}In 1871/);
    const upper = toAss(cues.slice(0, 1), getPreset('pop-words')!, { aspect: '9:16', actColour });
    expect(upper).toContain('IN 1871');
  });

  it('PRESETS match the reference defaults', () => {
    expect(PRESETS.map((p) => p.id)).toEqual([
      'clean-pill',
      'outline-bold',
      'karaoke',
      'pop-words',
      'lower-third',
      'typewriter',
      'minimal',
    ]);
    expect(getPreset('clean-pill')).toMatchObject({
      font: 'DM Sans',
      weight: 700,
      sizePct: { '16:9': 4.6, '9:16': 2.55 },
      boxOpacity: 0.88,
    });
    expect(getPreset('pop-words')).toMatchObject({
      mode: 'words',
      wordsPerCue: 2,
      strokeWidth: 9,
      case: 'upper',
    });
  });
});

export type { SubtitleCue };
