import { describe, expect, it } from 'vitest';
import {
  beatSeed,
  effectiveStyle,
  IMAGE_STYLE_TEMPLATE,
  IMAGE_STYLES,
  splitStyleBlock,
} from './image-styles.ts';
import { STYLE_SAMPLE_SCENE, styleSamplePrompts } from './image-style-sample.ts';
import {
  composeProjectPrompts,
  DEFAULT_TEMPLATE,
  toPromptsJsonl,
  toPromptsMarkdown,
} from './prompts.ts';
import type { Act, Beat } from './schema.ts';

const act: Act = { id: 'a1', name: 'The garage', colourHex: '#3b7de0' };
const beat = (id: string, number: string, scene?: string): Beat => ({
  id,
  number,
  index: Number(number) - 1,
  actId: 'a1',
  text: 'Two students rent a garage in Menlo Park.',
  emphasis: [],
  words: 8,
  estSeconds: 3.5,
  ...(scene ? { scene } : {}),
});

describe('IMAGE_STYLES', () => {
  it('has fifteen distinct styles, each a medium sentence followed by a look', () => {
    expect(IMAGE_STYLES).toHaveLength(15);
    expect(new Set(IMAGE_STYLES.map((s) => s.id)).size).toBe(15);
    for (const s of IMAGE_STYLES) {
      const { medium, look } = splitStyleBlock(s.block);
      expect(medium.length).toBeGreaterThan(10);
      expect(look.length).toBeGreaterThan(40);
      // Prose, not negatives: "no X" does nothing at CFG 1 and can add X.
      expect(s.block).not.toMatch(/\bno (text|logo|watermark)/i);
      // Shorter than a typical scene, so the scene leads.
      expect(s.block.split(/\s+/).length).toBeLessThan(75);
    }
  });
});

describe('effectiveStyle', () => {
  it('uses the project block for custom and the built-in block and template otherwise', () => {
    const custom = effectiveStyle(
      { imageStyle: 'custom', template: DEFAULT_TEMPLATE },
      'Mine.',
      DEFAULT_TEMPLATE,
    );
    expect(custom).toEqual({ style: null, block: 'Mine.', template: DEFAULT_TEMPLATE });
    const doc = effectiveStyle(
      { imageStyle: 'documentary', template: DEFAULT_TEMPLATE },
      'Mine.',
      DEFAULT_TEMPLATE,
    );
    expect(doc.style?.id).toBe('documentary');
    expect(doc.template).toBe(IMAGE_STYLE_TEMPLATE);
    const own = effectiveStyle(
      { imageStyle: 'documentary', template: '{scene} | {style}' },
      '',
      DEFAULT_TEMPLATE,
    );
    expect(own.template).toBe('{scene} | {style}');
  });
});

describe('composeProjectPrompts', () => {
  it('puts the medium first, then the scene, then the look; switching style keeps the scene', () => {
    const scene = 'Two young men lean over a desk crowded with computer towers.';
    const beats = [beat('b_1', '1', scene)];
    const doc = composeProjectPrompts(beats, [act], '', {
      imageStyle: 'documentary',
      template: DEFAULT_TEMPLATE,
    })[0];
    const noir = composeProjectPrompts(beats, [act], '', {
      imageStyle: 'noir',
      template: DEFAULT_TEMPLATE,
    })[0];
    expect(doc?.prompt.startsWith('Cinematic documentary photograph')).toBe(true);
    expect(doc?.prompt).toContain(scene);
    expect(noir?.prompt.startsWith('High-contrast graphic novel panel')).toBe(true);
    expect(noir?.prompt).toContain(scene);
    expect(doc?.prompt.indexOf(scene)).toBeLessThan(
      doc?.prompt.indexOf('Natural, motivated light') ?? 0,
    );
  });
});

describe('seeds and exports', () => {
  it('gives each beat a stable seed that the salt changes', () => {
    expect(beatSeed('b_7f3a2c')).toBe(beatSeed('b_7f3a2c'));
    expect(beatSeed('b_7f3a2c')).not.toBe(beatSeed('b_7f3a2d'));
    expect(beatSeed('b_7f3a2c', 1)).not.toBe(beatSeed('b_7f3a2c'));
    expect(beatSeed('b_7f3a2c')).toBeGreaterThanOrEqual(0);
    expect(beatSeed('b_7f3a2c')).toBeLessThan(2 ** 32);
  });

  it('writes seed, size and style into prompts.jsonl and a readable prompts.md', () => {
    const beats = [beat('b_1', '1', 'A garage at night.'), beat('b_2', '2')];
    const prompts = composeProjectPrompts(beats, [act], '', {
      imageStyle: 'risograph',
      template: DEFAULT_TEMPLATE,
    });
    const lines = toPromptsJsonl(prompts, beats, [act], {
      seedSalt: 3,
      width: 2048,
      height: 1152,
      imageStyle: 'risograph',
    })
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines[0]).toMatchObject({
      filename_prefix: 'beat_001',
      seed: beatSeed('b_1', 3),
      width: 2048,
      height: 1152,
      style: 'risograph',
    });
    const md = toPromptsMarkdown(prompts, beats, [act], { title: 'Google' });
    expect(md).toContain('# Image prompts: Google');
    expect(md).toContain('## The garage');
    expect(md).toContain('`beat_002`');
    expect(md).toContain('_none: the spoken text is used_');
  });
});

describe('style samples', () => {
  it('draws the same scene in every style, medium first', () => {
    const samples = styleSamplePrompts();
    expect(samples.map((s) => s.id)).toEqual(IMAGE_STYLES.map((s) => s.id));
    for (const s of samples) {
      const style = IMAGE_STYLES.find((x) => x.id === s.id);
      expect(s.prompt.startsWith(splitStyleBlock(style?.block ?? '').medium)).toBe(true);
      expect(s.prompt).toContain(STYLE_SAMPLE_SCENE);
      // Within the length Krea 2 guides suggest.
      expect(s.prompt.split(/\s+/).length).toBeLessThanOrEqual(170);
    }
  });
});
