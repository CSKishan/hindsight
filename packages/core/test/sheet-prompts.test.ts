import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import { beatsFromSheet, mergeBeatSheet, readBeatSheet, writeBeatSheet } from '../src/beatsheet.ts';
import { parseCsv, writeCsv } from '../src/csv.ts';
import {
  colourName,
  composePrompt,
  composePrompts,
  filenamePrefix,
  toPromptsJsonl,
  toPromptsTxt,
} from '../src/prompts.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';
import { readSample } from './helpers.ts';

const S = DEFAULT_SETTINGS;
const demo = () => buildBeats(parseScript(readSample('demo/script.md')), S);

describe('csv', () => {
  it('handles commas, quotes and newlines', () => {
    const rows = [
      ['a', 'b,c', 'say "hi"'],
      ['line\nbreak', '', ' padded '],
    ];
    const text = writeCsv(rows);
    expect(text).toBe('a,"b,c","say ""hi"""\r\n"line\nbreak",," padded "\r\n');
    expect(parseCsv(text)).toEqual(rows);
    expect(parseCsv('\uFEFFx,y\ny,"z\r\nz"\n')).toEqual([
      ['x', 'y'],
      ['y', 'z\r\nz'],
    ]);
  });
});

describe('beat sheet', () => {
  it('round-trips with an extra column preserved (M1 acceptance)', () => {
    const { beats, acts } = demo();
    const csv = writeBeatSheet(beats, acts);
    // Simulate an LLM adding a column and filling scenes.
    const rows = parseCsv(csv);
    rows[0]!.push('mood');
    rows.slice(1).forEach((r, i) => {
      r.push(i % 2 ? 'calm' : 'tense, "dark"');
      r[7] = `Scene for beat ${i + 1}, with a comma`;
    });
    const sheet = readBeatSheet(writeCsv(rows));
    expect(sheet.extraColumns).toEqual(['mood']);
    const merged = mergeBeatSheet(beats, sheet);
    expect(merged.report).toMatchObject({ matchedBy: 'beat_id', matched: 60, unmatchedRows: [] });
    expect(merged.beats[0]!.scene).toBe('Scene for beat 1, with a comma');
    const again = writeBeatSheet(merged.beats, acts, sheet.extraColumns);
    expect(parseCsv(again)[0]).toContain('mood');
    expect(again).toBe(writeCsv(rows));
  });

  it('falls back to matching by number', () => {
    const { beats } = demo();
    const sheet = readBeatSheet('number,scene\n003,A wreck at night\n7,Stairs\n');
    const merged = mergeBeatSheet(beats, sheet);
    expect(merged.report.matchedBy).toBe('number');
    expect(merged.beats[2]!.scene).toBe('A wreck at night');
    expect(merged.beats[6]!.scene).toBe('Stairs');
  });

  it('builds beats from a sheet alone', () => {
    const { beats, acts } = demo();
    const sheet = readBeatSheet(writeBeatSheet(beats, acts));
    const back = beatsFromSheet(sheet, S);
    expect(back.beats.map((b) => b.id)).toEqual(beats.map((b) => b.id));
    expect(back.acts.map((a) => [a.name, a.colourHex])).toEqual(
      acts.map((a) => [a.name, a.colourHex]),
    );
    expect(back.beats.map((b) => b.label)).toEqual(beats.map((b) => b.label));
  });
});

describe('prompts', () => {
  const style = readSample('style-blocks/mid-century-flat.txt');

  it('composes from the template, falling back to text with a warning', () => {
    const { beats, acts } = demo();
    const p = composePrompt(beats[0]!, acts[0], style);
    expect(p.prompt).toBe(`${style.trim()}\n\n${beats[0]!.text}`);
    expect(p.warning).toMatch(/no scene/);
    const withScene = composePrompt(
      { ...beats[0]!, scene: 'A tower on a rock.' },
      acts[0],
      style,
      '{style} | {scene} | {act} | {act_colour_name} | {number} | {label}',
    );
    expect(withScene.prompt).toBe(
      `${style.trim()} | A tower on a rock. | The rock | tomato red | 1 | 1871`,
    );
    expect(withScene.warning).toBeUndefined();
    const override = composePrompt({ ...beats[0]!, prompt: 'Custom prompt' }, acts[0], style);
    expect(override).toMatchObject({ prompt: 'Custom prompt', source: 'override' });
  });

  it('writes jsonl and txt', () => {
    const { beats, acts } = demo();
    const ps = composePrompts(beats, acts, style);
    const lines = toPromptsJsonl(ps, beats, acts).trim().split('\n');
    expect(lines).toHaveLength(60);
    expect(JSON.parse(lines[36]!)).toMatchObject({
      number: '37',
      filename_prefix: 'beat_037',
      aspect: '16:9',
      act: 'The storm',
    });
    expect(toPromptsTxt(ps).trim().split('\n')).toHaveLength(60);
    expect(filenamePrefix('37a')).toBe('beat_037a');
  });

  it('names colours', () => {
    expect(colourName('#f0b429')).toBe('mustard');
    expect(colourName('#2fa36b')).toBe('green');
    expect(colourName('#3b7de0')).toBe('blue');
  });
});
