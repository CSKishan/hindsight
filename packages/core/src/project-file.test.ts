import { describe, expect, it } from 'vitest';
import { applyCameraPreset, CAMERA_PRESETS, cameraPresetOf } from './camera/presets.ts';
import {
  migrateProject,
  migrateWith,
  parseProjectJson,
  PROJECT_VERSION,
  ProjectFileError,
} from './project-file.ts';
import { DEFAULT_SETTINGS, parseSettings } from './settings.ts';
import { SETTING_HELP } from './settings-help.ts';
import { PRESETS } from './subtitles/presets.ts';

const minimal = () => ({
  format: 'hindsight',
  version: 1,
  name: 'Gull Point',
  savedAt: '2026-11-28T00:00:00.000Z',
  seed: 11,
  settings: { camera: { fill: 0.7 } },
  script: { name: 'script.md', kind: 'script', file: 'script.md' },
  beats: [
    {
      id: 'b_000001',
      number: '1',
      index: 0,
      actId: 'a_000001',
      text: 'Hello.',
      emphasis: [],
      words: 1,
      estSeconds: 0.6,
    },
  ],
  acts: [{ id: 'a_000001', name: 'One', colourHex: '#e0523f' }],
  styleBlock: '',
  pins: [],
  regionOrder: null,
  actColours: {},
  timingMode: 'estimate',
  logo: null,
  images: [],
  imageReport: null,
  timing: null,
  audio: null,
  customStyles: [{ ...PRESETS[0]!, id: 'custom-1', name: 'Mine' }],
  userFonts: [],
});

describe('project file', () => {
  it('reads a version 1 file and fills settings added since', () => {
    const p = migrateProject(minimal());
    expect(p.version).toBe(PROJECT_VERSION);
    expect(p.settings.camera.fill).toBe(0.7);
    expect(p.settings.export).toEqual(DEFAULT_SETTINGS.export);
    expect(p.customStyles[0]!.name).toBe('Mine');
  });

  it('round-trips through JSON', () => {
    const p = migrateProject(minimal());
    expect(parseProjectJson(JSON.stringify(p))).toEqual(p);
  });

  it('refuses newer, missing and foreign versions with a clear message', () => {
    expect(() => migrateProject({ ...minimal(), version: 99 })).toThrow(/newer Hindsight/);
    expect(() => migrateProject({ ...minimal(), version: undefined })).toThrow(/no valid version/);
    expect(() => migrateProject({ format: 'other', version: 1 })).toThrow(/isn't a Hindsight/);
    expect(() => parseProjectJson('{')).toThrow(ProjectFileError);
    expect(() => migrateProject({ ...minimal(), beats: [{ id: '' }] })).toThrow(/damaged: beats/);
  });

  it('upgrades step by step through the migration table', () => {
    const migrations = {
      1: (p: Record<string, unknown>) => ({ ...p, renamed: p.name }),
      2: (p: Record<string, unknown>) => ({ ...p, added: true }),
    };
    const out = migrateWith({ format: 'hindsight', version: 1, name: 'x' }, migrations, 3);
    expect(out).toMatchObject({ version: 3, renamed: 'x', added: true });
    expect(() => migrateWith({ format: 'hindsight', version: 1 }, {}, 2)).toThrow(
      /can no longer be upgraded/,
    );
  });
});

describe('camera presets', () => {
  it('recognises each preset and calls anything else custom', () => {
    expect(cameraPresetOf(DEFAULT_SETTINGS)).toBe('default');
    for (const p of CAMERA_PRESETS) {
      const s = { ...DEFAULT_SETTINGS, ...applyCameraPreset(DEFAULT_SETTINGS, p.id) };
      expect(cameraPresetOf(s)).toBe(p.id);
      // Every preset is valid settings.
      expect(parseSettings(s)).toEqual(s);
    }
    const tweaked = parseSettings({ camera: { swoopDuration: 2.5 } });
    expect(cameraPresetOf(tweaked)).toBe('custom');
  });

  it('keeps the framing when a preset is applied', () => {
    const s = parseSettings({ camera: { fill: 0.65 } });
    expect(applyCameraPreset(s, 'lively').camera.fill).toBe(0.65);
    expect(cameraPresetOf({ ...s, ...applyCameraPreset(s, 'calm') })).toBe('calm');
  });
});

describe('setting help', () => {
  it('covers every setting the Studio exposes in its camera and reveal groups', () => {
    for (const k of Object.keys(DEFAULT_SETTINGS.camera))
      expect(SETTING_HELP[`camera.${k}`]).toBeTruthy();
    for (const k of ['pullDuration', 'endHold', 'washStrength', 'peek', 'margin'])
      expect(SETTING_HELP[`reveal.${k}`]).toBeTruthy();
  });
});
