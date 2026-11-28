import { describe, expect, it } from 'vitest';
import {
  makeProfile,
  mergeSettingsPatch,
  parseProfile,
  ProfileError,
  profileJson,
} from './profile.ts';
import { parseSettings } from './settings.ts';
import { PRESETS } from './subtitles/presets.ts';

describe('channel profiles', () => {
  const settings = mergeSettingsPatch(parseSettings({}), {
    camera: { fill: 0.7 },
    reveal: { wordmarkText: 'Google', shape: 'uniform', anchorBeat: 'b_1' },
    prompts: { imageStyle: 'noir' },
    audio: { musicGain: -20 },
    export: { range: { start: 0, end: 5 }, resolution: '1440p' },
  });

  it('round-trips the look and leaves out per-video settings', () => {
    const p = parseProfile(
      profileJson(makeProfile('Rise and Fall', settings, { styleBlock: ' Mine. ' })),
    );
    expect(p.name).toBe('Rise and Fall');
    expect(p.styleBlock).toBe('Mine.');
    expect(p.settings.camera?.fill).toBe(0.7);
    expect(p.settings.reveal?.shape).toBe('uniform');
    expect(p.settings.prompts?.imageStyle).toBe('noir');
    expect(p.settings.audio?.musicGain).toBe(-20);
    expect(p.settings.export?.resolution).toBe('1440p');
    expect(p.settings.reveal).not.toHaveProperty('wordmarkText');
    expect(p.settings.reveal).not.toHaveProperty('anchorBeat');
    expect(p.settings.export).not.toHaveProperty('range');
  });

  it('applies over another project without touching its per-video settings', () => {
    const p = parseProfile(profileJson(makeProfile('X', settings)));
    const other = mergeSettingsPatch(parseSettings({}), { reveal: { wordmarkText: 'Microsoft' } });
    const applied = mergeSettingsPatch(other, p.settings);
    expect(applied.reveal.wordmarkText).toBe('Microsoft');
    expect(applied.reveal.shape).toBe('uniform');
    expect(applied.camera.fill).toBe(0.7);
  });

  it('keeps only the custom subtitle styles in use', () => {
    const base = PRESETS[0];
    if (!base) throw new Error('no presets');
    const used = { ...base, id: 'custom-a', name: 'A' };
    const unused = { ...base, id: 'custom-b', name: 'B' };
    const s = mergeSettingsPatch(settings, { subtitles: { style16x9: 'custom-a' } });
    const p = makeProfile('X', s, { customStyles: [used, unused] });
    expect(p.subtitleStyles?.map((x) => x.id)).toEqual(['custom-a']);
  });

  it('rejects other files, bad values and unknown groups clearly', () => {
    expect(() => parseProfile('{')).toThrow(ProfileError);
    expect(() => parseProfile('{"format":"hindsight"}')).toThrow('isn’t a Hindsight profile');
    const bad = {
      format: 'hindsight-profile',
      version: 1,
      name: 'x',
      settings: { camera: { fill: 9 } },
    };
    expect(() => parseProfile(JSON.stringify(bad))).toThrow(/invalid setting/);
    const unknown = {
      format: 'hindsight-profile',
      version: 1,
      name: 'x',
      settings: { warp: { a: 1 } },
    };
    expect(() => parseProfile(JSON.stringify(unknown))).toThrow(/unknown setting groups: warp/);
    const newer = { format: 'hindsight-profile', version: 9, name: 'x', settings: {} };
    expect(() => parseProfile(JSON.stringify(newer))).toThrow(/newer Hindsight/);
  });
});
