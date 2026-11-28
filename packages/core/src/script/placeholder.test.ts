import { describe, expect, it } from 'vitest';
import { buildBeats } from '../beats/build.ts';
import { DEFAULT_SETTINGS } from '../settings.ts';
import { parseScript } from './parse.ts';
import { placeholderActSizes, placeholderScript } from './placeholder.ts';

describe('placeholder scripts', () => {
  it('splits beats evenly, remainder last', () => {
    expect(placeholderActSizes(101, 4)).toEqual([25, 25, 25, 26]);
    expect(placeholderActSizes(10, 3)).toEqual([3, 3, 4]);
    expect(placeholderActSizes(2, 4)).toEqual([1, 1]);
  });

  it('parses back to N beats in the given acts', () => {
    const built = buildBeats(parseScript(placeholderScript(101, 4)), DEFAULT_SETTINGS);
    expect(built.beats).toHaveLength(101);
    expect(built.acts).toHaveLength(4);
    expect(built.beats[100]!.text).toBe('Placeholder scene 101.');
    expect(new Set(built.beats.map((b) => b.id)).size).toBe(101);
  });
});
