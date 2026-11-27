import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import { parseScript } from '../src/script/parse.ts';
import { toTtsText } from '../src/script/tts.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';
import { readSample, truth } from './helpers.ts';
import { bestOf } from './helpers.ts';

const emphasised = (text: string, ranges: Array<[number, number]>) =>
  ranges.map(([a, b]) => text.slice(a, b));

describe('parseScript', () => {
  it('reads acts, beats, labels, emphasis and notes', () => {
    const p = parseScript(
      [
        '# Title here',
        '',
        '## Stanford',
        'In 1996, two students set out. [[1996]]',
        '',
        'Larry called it **BackRub**, a **crawler**.',
        '> Close-up: a cluttered desk.',
        '',
        '## The garage',
        'Second act text.',
      ].join('\n'),
    );
    expect(p.title).toBe('Title here');
    expect(p.acts.map((a) => a.name)).toEqual(['Stanford', 'The garage']);
    expect(p.beats).toHaveLength(3);
    expect(p.beats[0]).toMatchObject({
      text: 'In 1996, two students set out.',
      label: '1996',
      actIndex: 0,
    });
    const b = p.beats[1]!;
    expect(b.text).toBe('Larry called it BackRub, a crawler.');
    expect(emphasised(b.text, b.emphasis)).toEqual(['BackRub', 'crawler']);
    expect(b.notes).toBe('Close-up: a cluttered desk.');
    expect(p.beats[2]!.actIndex).toBe(1);
  });

  it('treats everything as one act without ##', () => {
    const p = parseScript('One.\n\nTwo.\n');
    expect(p.acts).toEqual([{ name: '' }]);
    expect(p.beats.map((b) => b.actIndex)).toEqual([0, 0]);
  });

  it('reduces stray Markdown and ignores HTML comments', () => {
    const p = parseScript(
      'See the [village museum](https://x.org) and _Wren_ with *just* `code`, snake_case kept.\n<!-- hidden -->\nSame beat continues.\n\n<!--\nmulti\nline\n-->\nNext beat.',
    );
    expect(p.beats.map((b) => b.text)).toEqual([
      'See the village museum and Wren with just code, snake_case kept. Same beat continues.',
      'Next beat.',
    ]);
  });

  it('handles CRLF and a BOM', () => {
    const p = parseScript('\uFEFF## A\r\nFirst **bold** beat.\r\n\r\nSecond.\r\n');
    expect(p.beats.map((b) => b.text)).toEqual(['First bold beat.', 'Second.']);
    expect(emphasised(p.beats[0]!.text, p.beats[0]!.emphasis)).toEqual(['bold']);
  });

  it('keeps emphasis ranges right across joined lines', () => {
    const p = parseScript('Line one has **this**\nand line two has **that** too.');
    const b = p.beats[0]!;
    expect(emphasised(b.text, b.emphasis)).toEqual(['this', 'that']);
  });
});

describe('demo script', () => {
  const parsed = parseScript(readSample('demo/script.md'));
  const built = buildBeats(parsed, DEFAULT_SETTINGS);

  it('gives 60 beats and 4 acts (M1 acceptance)', () => {
    expect(built.beats).toHaveLength(60);
    expect(built.acts).toHaveLength(4);
    expect(built.title).toBe('The Lamp at Gull Point');
  });

  it('matches the independently generated truth text', () => {
    expect(built.beats.map((b) => b.text)).toEqual(truth().map((t) => t.text));
  });

  it('has unique, stable ids', () => {
    const ids = built.beats.map((b) => b.id);
    expect(new Set(ids).size).toBe(60);
    expect(
      buildBeats(parseScript(readSample('demo/script.md')), DEFAULT_SETTINGS).beats.map(
        (b) => b.id,
      ),
    ).toEqual(ids);
    for (const id of ids) expect(id).toMatch(/^b_[0-9a-f]{6}$/);
  });

  it('tts.txt contains no markup (M1 acceptance)', () => {
    const tts = toTtsText(built.beats);
    expect(tts).not.toMatch(/\*\*|\[\[|\]\]|\]\(|<!--|^>|^#/m);
    expect(tts).not.toMatch(/(^|\s)[_*]\w|\w[_*](\s|$)/);
    // Beats separated by a blank line, acts by two.
    expect(tts.split('\n\n\n')).toHaveLength(4);
    expect(tts.split(/\n\n+/)).toHaveLength(60);
  });

  it('parses 3,500 words in under 50 ms', () => {
    const big = Array.from({ length: 6 }, () => readSample('demo/script.md')).join('\n\n');
    const b = buildBeats(parseScript(big), DEFAULT_SETTINGS);
    expect(b.beats.reduce((s, x) => s + x.text.split(' ').length, 0)).toBeGreaterThan(3500);
    expect(bestOf(3, () => buildBeats(parseScript(big), DEFAULT_SETTINGS))).toBeLessThan(50);
  });
});
