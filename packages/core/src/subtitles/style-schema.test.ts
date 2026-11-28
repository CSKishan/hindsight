import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings.ts';
import { findStyle, resolveActiveStyle } from './options.ts';
import { PRESETS } from './presets.ts';
import { parseStyleJson, StyleImportError } from './style-schema.ts';

describe('custom subtitle styles', () => {
  it('accepts every preset and round-trips through JSON', () => {
    const back = parseStyleJson(JSON.stringify(PRESETS));
    expect(back).toEqual(PRESETS);
  });

  it('fills missing keys from Clean pill', () => {
    const [s] = parseStyleJson('{"id":"custom-1","name":"Mine","font":"Lora","weight":600}');
    expect(s).toMatchObject({ id: 'custom-1', name: 'Mine', font: 'Lora', box: 'pill' });
  });

  it('rejects bad values with a readable message', () => {
    expect(() => parseStyleJson('not json')).toThrow(StyleImportError);
    expect(() => parseStyleJson('{"id":"x","name":"y","box":"circle"}')).toThrow(/box/);
    expect(() => parseStyleJson('{"id":"x","name":"y","colour":"red"}')).toThrow(/colour/);
  });

  it('finds custom styles before presets', () => {
    const custom = { ...PRESETS[0]!, id: 'custom-1', name: 'Mine', sizePct: 9 };
    expect(findStyle('custom-1', [custom])?.name).toBe('Mine');
    const settings = {
      ...DEFAULT_SETTINGS,
      subtitles: { ...DEFAULT_SETTINGS.subtitles, style16x9: 'custom-1' },
    };
    expect(resolveActiveStyle(settings, '16:9', undefined, [custom])?.sizePct).toBe(9);
    expect(resolveActiveStyle(settings, '16:9')).toBeUndefined();
  });
});
