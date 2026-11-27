import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import { calibrateWpm } from '../src/beats/estimate.ts';
import { createRng } from '../src/rng.ts';
import type { WordTiming } from '../src/schema.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';
import { alignBeats, alignTokens, layOutTimings, matchWarning } from '../src/timing/align.ts';
import {
  parseSubtitles,
  parseTimingFile,
  timingWords,
  wordsFromCharacters,
} from '../src/timing/parse.ts';
import { readSample, truth } from './helpers.ts';
import { bestOf } from './helpers.ts';

const S = DEFAULT_SETTINGS;
const demo = () => buildBeats(parseScript(readSample('demo/script.md')), S);

describe('timing parsers', () => {
  it('groups characters into words', () => {
    const w = wordsFromCharacters({
      characters: ['H', 'i', ' ', 't', 'o', '.'],
      character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5],
      character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
    });
    expect(w).toEqual([
      { text: 'Hi', start: 0, end: 0.2 },
      { text: 'to.', start: 0.3, end: 0.6 },
    ]);
  });

  it('reads the sample character file (bare and wrapped)', () => {
    const f = parseTimingFile(readSample('demo/timings.chars.json'));
    expect(f).toMatchObject({ kind: 'words', format: 'chars' });
    const words = timingWords(f);
    const t = truth();
    expect(words[0]).toEqual({ text: 'In', start: t[0]!.start, end: words[0]!.end });
    const tenth = t[9]!;
    const lastWord = words.at(-1)!;
    expect(lastWord.end).toBe(tenth.end);
    const bare = parseTimingFile(
      JSON.stringify(JSON.parse(readSample('demo/timings.chars.json')).alignment),
    );
    expect(timingWords(bare)).toEqual(words);
  });

  it('reads WhisperX and plain arrays, filling missing times', () => {
    const wx = parseTimingFile(
      JSON.stringify({
        segments: [
          {
            words: [
              { word: 'a', start: 0, end: 1 },
              { word: '1998' },
              { word: 'c', start: 3, end: 4 },
            ],
          },
        ],
      }),
    );
    expect(timingWords(wx)).toEqual([
      { text: 'a', start: 0, end: 1 },
      { text: '1998', start: 1, end: 3 },
      { text: 'c', start: 3, end: 4 },
    ]);
    expect(wx.notices[0]).toMatch(/1 words/);
    const plain = parseTimingFile(JSON.stringify([{ text: 'x', start: 0.5, end: 0.9 }]));
    expect(plain).toMatchObject({ kind: 'words', format: 'array' });
    expect(() => parseTimingFile('{"foo":1}')).toThrow(/no word or character timestamps/);
  });

  it('parses SRT and VTT edge cases', () => {
    const srt =
      '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> {\\an8}there\r\n\r\nx\r\n00:00:02.400 --> 00:00:04.000\r\nsecond\r\nline\r\n\r\n3\r\n00:00:00,500 --> 00:00:00,900\r\nearly\r\n\r\n4\r\n00:00:05,000 --> 00:00:05,000\r\nzero\r\n';
    const r = parseSubtitles(srt);
    expect(r.format).toBe('srt');
    expect(r.cues).toEqual([
      { start: 0.5, end: 0.9, text: 'early' },
      { start: 1, end: 2.4, text: 'Hello there' },
      { start: 2.4, end: 4, text: 'second line' },
    ]);
    expect(r.notices.join(' ')).toMatch(/tags.*sorted.*Clipped 1.*Dropped 1/s);
    const vtt =
      'WEBVTT\n\nNOTE a note\n\nid-1\n01:02.500 --> 01:04.000 align:start position:10%\n<c.yellow>Hi</c> &amp; bye\n';
    expect(parseSubtitles(vtt)).toMatchObject({
      format: 'vtt',
      cues: [{ start: 62.5, end: 64, text: 'Hi & bye' }],
    });
  });
});

describe('alignment', () => {
  it('handles insertions, deletions and number variants', () => {
    const map = alignTokens(
      'in nineteen ninety eight they left the town'.split(' '),
      'um in nineteen ninety eight they left town'.split(' '),
    );
    expect([...map]).toEqual([1, 2, 3, 4, 5, 6, -1, 7]);
    const near = alignTokens(['colour', 'scheme'], ['color', 'scheme']);
    expect([...near]).toEqual([0, 1]);
  });

  it('matches timings.words.json 100% with beat starts within 1 ms (M1 acceptance)', () => {
    const { beats } = demo();
    const words = timingWords(parseTimingFile(readSample('demo/timings.words.json')));
    const r = alignBeats(beats, words, { source: 'words' });
    expect(r.matchRate).toBe(1);
    expect(r.unmatched).toEqual([]);
    const t = truth();
    r.beats.forEach((b, i) => {
      expect(Math.abs(b.start! - t[i]!.start)).toBeLessThan(0.001);
      expect(Math.abs(b.end! - t[i]!.end)).toBeLessThan(0.001);
      expect(b.timingConfidence).toBe('aligned');
    });
    expect(matchWarning(r, S.timing.alignWarn)).toBeNull();
  });

  it('matches the SRT with starts within 150 ms (M1 acceptance)', () => {
    const { beats } = demo();
    const words = timingWords(parseTimingFile(readSample('demo/subs.srt')));
    const r = alignBeats(beats, words, { source: 'cues' });
    expect(r.matchRate).toBe(1);
    const t = truth();
    const worst = Math.max(...r.beats.map((b, i) => Math.abs(b.start! - t[i]!.start)));
    expect(worst).toBeLessThan(0.15);
    expect(r.beats.every((b) => b.timingConfidence === 'interpolated')).toBe(true);
  });

  it('with 5% of words deleted: match rate ≥ 95% and every beat has a start (M1 acceptance)', () => {
    const { beats } = demo();
    const words = timingWords(parseTimingFile(readSample('demo/timings.words.json')));
    const rng = createRng(5);
    const firsts = truth().map((tb) => words.findIndex((w) => w.start === tb.start));
    // Exactly 5% of the words, including the first word of beats 4 and 41.
    const count = Math.floor(words.length * 0.05);
    const forced = [firsts[3]!, firsts[40]!];
    const rest = rng.shuffle(words.map((_, i) => i).filter((i) => !forced.includes(i)));
    const drop = new Set([...forced, ...rest.slice(0, count - forced.length)]);
    expect(drop.size).toBe(count);
    const kept = words.filter((_, i) => !drop.has(i));
    const r = alignBeats(beats, kept, { source: 'words' });
    expect(r.matchRate).toBeGreaterThanOrEqual(0.95);
    for (const b of r.beats) {
      expect(b.start).toBeTypeOf('number');
      expect(b.end! >= b.start!).toBe(true);
    }
    for (let i = 1; i < r.beats.length; i++)
      expect(r.beats[i]!.start!).toBeGreaterThanOrEqual(r.beats[i - 1]!.start!);
    expect(r.beats[3]!.timingConfidence).toBe('interpolated');
    expect(r.unmatched.length).toBeGreaterThan(0);
  });

  it('aligns 3,500 script words in under 1 s', () => {
    // Repeat the demo 6 times; drop the title line so later copies don't add spoken "titles".
    const once = readSample('demo/script.md').replace(/^# .*$/m, '');
    const big = Array.from({ length: 6 }, () => once).join('\n\n');
    const built = buildBeats(parseScript(big), S);
    const base = timingWords(parseTimingFile(readSample('demo/timings.words.json')));
    const last = base.at(-1)!.end + 1;
    const words: WordTiming[] = [];
    for (let k = 0; k < 6; k++)
      for (const w of base)
        words.push({ text: w.text, start: w.start + k * last, end: w.end + k * last });
    const total = built.beats.reduce((s, b) => s + b.text.split(' ').length, 0);
    expect(total).toBeGreaterThan(3500);
    const r = alignBeats(built.beats, words, { source: 'words' });
    expect(r.matchRate).toBe(1);
    expect(bestOf(2, () => alignBeats(built.beats, words, { source: 'words' }))).toBeLessThan(1000);
  });

  it('calibrates wpm and lays out estimates', () => {
    const { beats } = demo();
    const words = timingWords(parseTimingFile(readSample('demo/timings.words.json')));
    const r = alignBeats(beats, words, { source: 'words' });
    const wpm = calibrateWpm(r.beats, S.beats)!;
    expect(wpm).toBeGreaterThan(90);
    expect(wpm).toBeLessThan(240);
    const laid = layOutTimings(beats, 'estimate', 4.5);
    expect(laid[0]!.start).toBe(0);
    expect(laid[1]!.start).toBe(laid[0]!.end);
    expect(laid.every((b) => b.timingConfidence === 'estimated')).toBe(true);
    expect(layOutTimings(beats, 'fixed', 4.5)[2]!.start).toBe(9);
  });
});
