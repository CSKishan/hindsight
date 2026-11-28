import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import { DEFAULT_TEMPLATE } from '../src/prompts.ts';
import { isWrongAspect } from '../src/images/order.ts';
import { moveUnit } from '../src/layout/fit.ts';
import { analyseLogo, layoutLogo } from '../src/layout/logo-layout.ts';
import { planProjectPath } from '../src/path/project-path.ts';
import { composeProjectPrompts, toPromptsJsonl } from '../src/prompts.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS, parseSettings, promptImageSize, tileAspect } from '../src/settings.ts';
import { readSample, readSampleBytes } from './helpers.ts';
import { decodePng } from './png.ts';

const wide = DEFAULT_SETTINGS;
const tall = parseSettings({ export: { aspect: '9:16' } });
const logo = () => analyseLogo(decodePng(readSampleBytes('shapes/quadrants.png')), wide, 11);

describe('tile shape follows the video format', () => {
  it('is wide for 16:9 and tall for 9:16 when set to auto, and a pinned shape wins', () => {
    expect(tileAspect(wide)).toBe('16:9');
    expect(tileAspect(tall)).toBe('9:16');
    expect(
      tileAspect(parseSettings({ export: { aspect: '9:16' }, layout: { tileShape: '16:9' } })),
    ).toBe('16:9');
    expect(tileAspect(parseSettings({ layout: { tileShape: '9:16' } }))).toBe('9:16');
  });

  it('lays out exactly N tall tiles for a 9:16 video, and N wide ones for 16:9', () => {
    const a = logo();
    for (const N of [24, 60, 150]) {
      const t = layoutLogo(a, N, tall);
      expect(t.tiles, `tall N=${N}`).toHaveLength(N);
      for (const tile of t.tiles) expect(tile.h / tile.w).toBeCloseTo(16 / 9, 3);
      const w = layoutLogo(a, N, wide);
      expect(w.tiles, `wide N=${N}`).toHaveLength(N);
      for (const tile of w.tiles) expect(tile.h / tile.w).toBeCloseTo(9 / 16, 3);
    }
  });

  it('keeps tall tiles from overlapping', () => {
    const t = layoutLogo(logo(), 80, tall).tiles;
    for (let i = 0; i < t.length; i++)
      for (let j = i + 1; j < t.length; j++) {
        const a = t[i]!;
        const b = t[j]!;
        const overlap = Math.abs(a.x - b.x) < a.w - 1e-6 && Math.abs(a.y - b.y) < a.h - 1e-6;
        if (overlap) throw new Error(`tiles ${a.id} and ${b.id} overlap`);
      }
  });

  it('pins the tile shape whatever the video format', () => {
    const pinned = parseSettings({ export: { aspect: '9:16' }, layout: { tileShape: '16:9' } });
    const tile = layoutLogo(logo(), 40, pinned).tiles[0]!;
    expect(tile.h / tile.w).toBeCloseTo(9 / 16, 3);
  });

  it('suggests a 2048×1152 image for wide tiles and 1152×2048 for tall ones', () => {
    expect(promptImageSize(wide.prompts, '16:9')).toEqual({ width: 2048, height: 1152 });
    expect(promptImageSize(tall.prompts, '9:16')).toEqual({ width: 1152, height: 2048 });
    // A size the user changed is kept.
    expect(promptImageSize({ width: 1024, height: 1024 }, '9:16')).toEqual({
      width: 1024,
      height: 1024,
    });
  });

  it('asks for a tall composition in 9:16 prompts, and leaves 16:9 prompts as they were', () => {
    const { beats, acts } = buildBeats(parseScript(readSample('demo/script.md')), wide);
    const style = { imageStyle: 'noir', template: DEFAULT_TEMPLATE };
    const w = composeProjectPrompts(beats, acts, '', style)[0]!.prompt;
    const t = composeProjectPrompts(beats, acts, '', style, '9:16')[0]!.prompt;
    expect(w).toContain('Wide 16:9 composition with one clear focal point');
    expect(t).toContain('Tall 9:16 portrait composition with one clear focal point');
    expect(t).not.toContain('16:9');
  });

  it('writes the shape and size into prompts.jsonl', () => {
    const { beats, acts } = buildBeats(parseScript(readSample('demo/script.md')), wide);
    const prompts = composeProjectPrompts(
      beats,
      acts,
      '',
      { imageStyle: 'noir', template: DEFAULT_TEMPLATE },
      '9:16',
    );
    const row = JSON.parse(
      toPromptsJsonl(prompts, beats, acts, { aspect: '9:16' }).split('\n')[0]!,
    );
    expect([row.aspect, row.width, row.height]).toEqual(['9:16', 1152, 2048]);
    const old = JSON.parse(toPromptsJsonl(prompts, beats, acts).split('\n')[0]!);
    expect([old.aspect, old.width, old.height]).toEqual(['16:9', 2048, 1152]);
  });

  it('flags images that do not match the tile shape', () => {
    expect(isWrongAspect(2048, 1152)).toBe(false);
    expect(isWrongAspect(1152, 2048)).toBe(true);
    expect(isWrongAspect(1152, 2048, '9:16')).toBe(false);
    expect(isWrongAspect(2048, 1152, '9:16')).toBe(true);
  });

  it('measures moves in the larger pitch, so a row of tall tiles is one step away', () => {
    const a = logo();
    const w = layoutLogo(a, 60, wide);
    const t = layoutLogo(a, 60, tall);
    expect(moveUnit(w)).toBe(w.pitchX);
    expect(moveUnit(t)).toBe(t.pitchY);
    const { beats, acts } = buildBeats(parseScript(readSample('demo/script.md')), wide);
    const plan = (layout: typeof w, settings: typeof wide) =>
      planProjectPath({
        layout,
        palette: a.palette.entries,
        beats,
        scriptActs: acts,
        settings,
        seed: 11,
      }).plan;
    const mean = (d: number[]) => d.reduce((x, y) => x + y, 0) / d.length;
    const pw = plan(w, wide);
    const pt = plan(t, tall);
    // Tall tiles move about as far, in tiles, as wide ones, and mostly by nudges.
    expect(mean(pt.distances)).toBeLessThan(mean(pw.distances) * 1.25);
    const nudges = (p: typeof pw) => p.moves.filter((m) => m === 'nudge').length / p.moves.length;
    expect(nudges(pt)).toBeGreaterThan(nudges(pw) * 0.8);
  });
});
