import { parseSettings, type SubtitleCue, type Timeline } from '@hindsight/core';
import { describe, expect, it } from 'vitest';
import { endCardStart } from './endcard.ts';

const cue = (start: number, words: Array<[string, number]>): SubtitleCue => ({
  id: start,
  beatId: 'b',
  start,
  end: start + 2,
  lines: [words.map((w) => w[0]).join(' ')],
  words: words.map(([text, s]) => ({ text, start: s, end: s + 0.3 })),
  emphasis: [],
});
const tl = { freeze: true, pullStart: 40, segments: [{ t0: 37, t1: 40 }] } as unknown as Timeline;

describe('end card timing', () => {
  const cues = [
    cue(10, [
      ['Part', 10],
      ['one.', 10.4],
    ]),
    cue(35, [
      ['in', 35],
      ['Part', 35.3],
      ['Two.', 35.7],
    ]),
  ];
  it('comes in on the last time the cue word is spoken', () => {
    const r = parseSettings({
      reveal: { endCardText: 'To be continued…', endCardCue: 'two' },
    }).reveal;
    expect(endCardStart(cues, r, tl)).toBeCloseTo(35.7, 6);
    const p = parseSettings({
      reveal: { endCardText: 'To be continued…', endCardCue: 'Part' },
    }).reveal;
    expect(endCardStart(cues, p, tl)).toBeCloseTo(35.3, 6);
    // Speech-to-text often writes numbers as digits.
    const digits = [
      cue(35, [
        ['in', 35],
        ['part', 35.3],
        ['2.', 35.7],
      ]),
    ];
    expect(endCardStart(digits, r, tl)).toBeCloseTo(35.7, 6);
  });
  it('comes in when the voice ends without a cue, and never without text', () => {
    const r = parseSettings({ reveal: { endCardText: 'To be continued…' } }).reveal;
    expect(endCardStart(cues, r, tl)).toBe(37);
    expect(endCardStart(cues, parseSettings({}).reveal, tl)).toBe(Infinity);
  });
});
