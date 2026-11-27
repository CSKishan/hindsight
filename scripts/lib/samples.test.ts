import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readMiniScript } from './mini-script.ts';
import { decodePng, encodePng, samePngContent } from './png.ts';
import { insidePrim, SHAPES } from './shapes.ts';

const sample = (rel: string) => new URL(`../../samples/${rel}`, import.meta.url);

describe('png', () => {
  it('round-trips pixels and text chunks', () => {
    const pixels = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9]);
    const buf = encodePng({ width: 2, height: 2, channels: 3, pixels }, [['prompt', '{"a":1}']]);
    const d = decodePng(buf);
    expect([d.width, d.height, d.colourType]).toEqual([2, 2, 2]);
    expect(d.text).toEqual([['prompt', '{"a":1}']]);
    expect(d.chunkTypes).toEqual(['IHDR', 'tEXt', 'IDAT', 'IEND']);
    expect(
      samePngContent(
        buf,
        encodePng({ width: 2, height: 2, channels: 3, pixels }, [['prompt', '{"a":1}']]),
      ),
    ).toBe(true);
  });

  it('rejects non-Latin-1 tEXt', () => {
    expect(() =>
      encodePng({ width: 1, height: 1, channels: 3, pixels: new Uint8Array(3) }, [['k', '→']]),
    ).toThrow();
  });
});

describe('demo script sample', () => {
  const script = readMiniScript(readFileSync(sample('demo/script.md'), 'utf8'));

  it('has 60 beats in 4 acts', () => {
    expect(script.beats).toHaveLength(60);
    expect(script.acts).toEqual(['The rock', 'The keepers', 'The storm', 'The light goes out']);
    expect(script.title).toBe('The Lamp at Gull Point');
  });

  it('spoken text carries no markup', () => {
    for (const b of script.beats) expect(b.text).not.toMatch(/\*\*|\[\[|\]\(|<!--|^> |(^|\s)_\w/);
  });

  it('timings truth matches the beats', () => {
    const truth = JSON.parse(readFileSync(sample('demo/truth.beats.json'), 'utf8')) as {
      beats: Array<{ start: number; end: number; text: string }>;
    };
    expect(truth.beats.map((b) => b.text)).toEqual(script.beats.map((b) => b.text));
    for (let i = 1; i < truth.beats.length; i++) {
      expect(truth.beats[i]!.start).toBeGreaterThan(truth.beats[i - 1]!.end);
    }
  });
});

describe('shapes', () => {
  it('the ring gap is empty and the ring is not', () => {
    const ring = SHAPES.find((s) => s.name === 'ring-gap-bar')!;
    const annulus = ring.layers[0]!.prims[0]!;
    // 20° is inside the gap (0°–40°), 200° is on the ring.
    const at = (deg: number, r: number) =>
      [
        512 + r * Math.cos((deg * Math.PI) / 180),
        512 - r * Math.sin((deg * Math.PI) / 180),
      ] as const;
    expect(insidePrim(annulus, ...at(20, 360))).toBe(false);
    expect(insidePrim(annulus, ...at(200, 360))).toBe(true);
  });
});
