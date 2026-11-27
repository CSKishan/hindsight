import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import {
  actMismatch,
  actsFromColours,
  colourRegions,
  cutIntoActs,
  regionBeatCounts,
  reorderRegions,
} from '../src/layout/acts.ts';
import { Coverage, fitTiles, trimToN } from '../src/layout/fit.ts';
import { analyseLogo, layoutLogo } from '../src/layout/logo-layout.ts';
import { matchTiles, remapPins } from '../src/layout/refit.ts';
import { deltaE, labToRgb, rgbToLab } from '../src/logo/colour.ts';
import { buildMask, removeSpecks } from '../src/logo/mask.ts';
import { buildPalette, chooseK } from '../src/logo/palette.ts';
import { resizeLongest, type RgbaImage } from '../src/logo/raster.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings.ts';
import { readSample, readSampleBytes } from './helpers.ts';
import { bestOf } from './helpers.ts';
import { decodePng } from './png.ts';

const S = DEFAULT_SETTINGS;
const SHAPES = ['ring-gap-bar', 'quadrants', 'star', 'bold-h', 'wave', 'hairline-ring'] as const;
const cache = new Map<string, ReturnType<typeof analyseLogo>>();
const shape = (name: string, seed = 11) => {
  const key = `${name}:${seed}`;
  if (!cache.has(key))
    cache.set(key, analyseLogo(decodePng(readSampleBytes(`shapes/${name}.png`)), S, seed));
  return cache.get(key)!;
};

/** Composites an RGBA image over a solid colour (drops the alpha channel). */
function flatten(img: RgbaImage, bg: [number, number, number]): RgbaImage {
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < img.width * img.height; i++) {
    const a = (img.data[i * 4 + 3] as number) / 255;
    for (let c = 0; c < 3; c++)
      data[i * 4 + c] = Math.round((img.data[i * 4 + c] as number) * a + bg[c]! * (1 - a));
    data[i * 4 + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

function solid(
  W: number,
  H: number,
  rects: Array<[number, number, number, number, [number, number, number]]>,
): RgbaImage {
  const data = new Uint8Array(W * H * 4);
  for (const [x0, y0, x1, y1, rgb] of rects) {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        data.set([...rgb, 255], (y * W + x) * 4);
      }
    }
  }
  return { width: W, height: H, data };
}

describe('colour', () => {
  it('round-trips sRGB through Lab', () => {
    const colours: Array<[number, number, number]> = [
      [0, 0, 0],
      [255, 255, 255],
      [224, 82, 63],
      [21, 26, 34],
      [47, 163, 107],
    ];
    for (const [r, g, b] of colours) expect(labToRgb(rgbToLab(r, g, b))).toEqual([r, g, b]);
    expect(deltaE(rgbToLab(255, 255, 255), rgbToLab(0, 0, 0))).toBeCloseTo(100, 1);
  });
});

describe('mask', () => {
  it('uses alpha when the logo has transparency', () => {
    const { mask } = shape('ring-gap-bar');
    expect(mask.mode).toBe('alpha');
    expect([mask.width, mask.height]).toEqual([1024, 1024]);
    // Annulus 290–440 minus a 40° wedge, plus the bar inside the hole: ≈ 337k px.
    expect(mask.area).toBeGreaterThan(330_000);
    expect(mask.area).toBeLessThan(345_000);
  });

  it('falls back to the median border colour, matching the alpha mask', () => {
    const rgba = decodePng(readSampleBytes('shapes/bold-h.png'));
    const alpha = buildMask(rgba).mask;
    const bg = buildMask(flatten(rgba, [250, 247, 240])).mask;
    expect(bg.mode).toBe('background');
    expect(bg.backgroundHex).toBe('#faf7f0');
    let diff = 0;
    for (let i = 0; i < alpha.inside.length; i++) if (alpha.inside[i] !== bg.inside[i]) diff++;
    expect(diff / alpha.area).toBeLessThan(0.01);
    // A user-chosen background works too.
    expect(buildMask(flatten(rgba, [250, 247, 240]), { backgroundHex: '#faf7f0' }).mask.area).toBe(
      bg.area,
    );
  });

  it('removes specks smaller than 0.1% of the area', () => {
    const img = solid(1000, 1000, [
      [100, 100, 600, 600, [0, 0, 0]],
      [800, 800, 820, 820, [0, 0, 0]], // 400 px < 1000
      [700, 100, 740, 140, [0, 0, 0]], // 1600 px, kept
    ]);
    const { mask } = buildMask(img, { backgroundHex: '#000000'.replace('000000', 'ffffff') });
    expect(mask.removedSpecks).toBe(1);
    const inside = new Uint8Array([1, 1, 0, 0, 0, 1]);
    expect(removeSpecks(inside, 3, 2, 2)).toBe(1);
    expect([...inside]).toEqual([1, 1, 0, 0, 0, 0]);
  });

  it('resizes so the longest side is 1024', () => {
    const r = resizeLongest(solid(512, 256, [[0, 0, 256, 256, [255, 0, 0]]]));
    expect([r.width, r.height]).toEqual([1024, 512]);
    const d = resizeLongest(solid(2048, 1024, [[0, 0, 1024, 1024, [0, 0, 255]]]));
    expect([d.width, d.height]).toEqual([1024, 512]);
    expect([...d.data.slice(0, 4)]).toEqual([0, 0, 255, 255]);
  });
});

describe('palette', () => {
  it('finds the right number of colours', () => {
    expect(shape('ring-gap-bar').palette.entries.map((e) => e.hex)).toEqual(['#151a22']);
    expect(
      shape('wave')
        .palette.entries.map((e) => e.hex)
        .sort(),
    ).toEqual(['#2fa36b', '#3b7de0']);
    const q = shape('quadrants').palette.entries;
    expect(q.map((e) => e.hex).sort()).toEqual(['#2a8c82', '#2d3a5c', '#d9622b', '#e3a92b']);
    for (const e of q) expect(e.share).toBeCloseTo(0.25, 2);
  });

  it('honours a fixed colour count and merges clusters under 3%', () => {
    const img = shape('quadrants');
    const two = buildPalette(img.image, img.mask, { seed: 3, colourCount: 2 });
    expect(two.entries).toHaveLength(2);
    // A 1% speck of a third colour merges away.
    const tiny = solid(1000, 1000, [
      [0, 0, 1000, 500, [224, 82, 63]],
      [0, 500, 1000, 1000, [47, 163, 107]],
      [0, 0, 100, 100, [59, 125, 224]],
    ]);
    const { mask, image } = buildMask(
      { ...tiny, data: tiny.data.map((v, i) => (i % 4 === 3 ? 255 : v)) },
      { backgroundHex: '#ffffff' },
    );
    expect(buildPalette(image, mask, { seed: 1, colourCount: 3 }).entries).toHaveLength(2);
  });

  it('chooses k by elbow', () => {
    expect(chooseK([0, 10, 5, 4, 3, 2, 1, 1, 1, 1], 100)).toBe(1);
    expect(chooseK([0, 1000, 30, 29, 28, 27, 26, 25, 24, 23], 10)).toBe(2);
    expect(chooseK([0, 1000, 600, 300, 20, 19, 18, 17, 16, 15], 10)).toBe(4);
  });

  it('keeps a per-pixel index map', () => {
    const { palette, mask } = shape('quadrants');
    let inside = 0;
    for (let i = 0; i < palette.index.length; i++) {
      if (mask.inside[i]) {
        expect(palette.index[i]).toBeLessThan(4);
        inside++;
      } else expect(palette.index[i]).toBe(255);
    }
    expect(inside).toBe(mask.area);
  });
});

describe('fit (M2 acceptance)', () => {
  it('gives exactly N tiles for every shape and N ∈ {50, 100, 290, 500}', () => {
    for (const s of SHAPES) {
      for (const N of [50, 100, 290, 500]) {
        const r = layoutLogo(shape(s), N, S);
        expect(r.tiles, `${s} N=${N}`).toHaveLength(N);
        expect(new Set(r.tiles.map((t) => t.id)).size).toBe(N);
        expect(r.tiles.map((t) => t.id)).toEqual([...Array(N).keys()]);
        // No two tiles overlap.
        const t = r.tiles;
        for (let i = 0; i < t.length; i++) {
          for (let j = i + 1; j < t.length; j++) {
            const a = t[i]!;
            const b = t[j]!;
            const overlap = Math.abs(a.x - b.x) < a.w - 1e-6 && Math.abs(a.y - b.y) < a.h - 1e-6;
            if (overlap) throw new Error(`${s} N=${N}: tiles ${a.id} and ${b.id} overlap`);
          }
        }
      }
    }
  });

  it('IoU ≥ 0.6 for the ring and the "H" at N ≥ 100', () => {
    for (const s of ['ring-gap-bar', 'bold-h']) {
      for (const N of [100, 290, 500])
        expect(layoutLogo(shape(s), N, S).iou, `${s} N=${N}`).toBeGreaterThanOrEqual(0.6);
    }
  });

  it('the hairline ring triggers the warning', () => {
    for (const N of [50, 100, 290]) {
      const r = layoutLogo(shape('hairline-ring'), N, S);
      expect(r.warnings.map((w) => w.code)).toContain('legibility');
      expect(r.warnings.find((w) => w.code === 'legibility')!.message).toBe(
        `This logo won't read clearly at ${N} tiles. Try more beats, a bolder mark, or fewer colours.`,
      );
    }
    for (const s of ['ring-gap-bar', 'bold-h', 'quadrants'])
      expect(layoutLogo(shape(s), 100, S).warnings).toEqual([]);
  });

  it('is deterministic per seed', () => {
    for (const s of SHAPES) {
      const a = layoutLogo(
        analyseLogo(decodePng(readSampleBytes(`shapes/${s}.png`)), S, 7),
        120,
        S,
      );
      const b = layoutLogo(
        analyseLogo(decodePng(readSampleBytes(`shapes/${s}.png`)), S, 7),
        120,
        S,
      );
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('fits N = 300 within 400 ms', () => {
    for (const s of SHAPES) {
      const a = shape(s);
      expect(
        bestOf(2, () => layoutLogo(a, 300, S)),
        s,
      ).toBeLessThan(400);
    }
  });

  it('reports revealTilePx with the final frame and warns when tiles are tiny', () => {
    const r = layoutLogo(shape('ring-gap-bar'), 100, S);
    const bw = r.bounds.maxX - r.bounds.minX;
    const bh = r.bounds.maxY - r.bounds.minY;
    const wF = Math.max(bw * 1.18, bh * 1.32 * (16 / 9));
    expect(r.revealTilePx).toBeCloseTo((r.params.tileW / wF) * 1920, 2);
    expect(layoutLogo(shape('hairline-ring'), 100, S).warnings.map((w) => w.code)).toContain(
      'tinyTiles',
    );
  });

  it('warns when a colour gets fewer than 3 tiles', () => {
    const img = solid(1000, 1000, [
      [0, 0, 1000, 920, [21, 26, 34]],
      [0, 920, 1000, 1000, [224, 82, 63]],
    ]);
    const { mask, image } = buildMask(img, { backgroundHex: '#ffffff' });
    const palette = buildPalette(image, mask, { seed: 1, colourCount: 2 });
    const opts = { ...S.layout, margin: 1.18, wordmarkSpace: 0.32 };
    const r = fitTiles(mask, 12, opts, palette);
    const red = palette.entries.find((e) => e.hex === '#e0523f')!;
    const n = r.tiles.filter((t) => t.colourId === red.id).length;
    expect(n).toBeLessThan(3);
    expect(
      r.warnings.some((w) => w.code === 'colourFewTiles' && w.message.includes('#e0523f')),
    ).toBe(true);
  });

  it('votes tile colours from the palette', () => {
    const { palette } = shape('quadrants');
    const r = layoutLogo(shape('quadrants'), 100, S);
    const counts = palette.entries.map((e) => r.tiles.filter((t) => t.colourId === e.id).length);
    for (const c of counts) expect(c).toBeGreaterThan(18);
    // Upper-right tiles are burnt orange.
    const ur = r.tiles.filter((t) => t.x > 600 && t.y < 400);
    const orange = palette.entries.find((e) => e.hex === '#d9622b')!.id;
    expect(ur.every((t) => t.colourId === orange)).toBe(true);
  });

  it('throws a clear error when N is impossible', () => {
    const { mask } = buildMask(
      solid(1000, 1000, [
        [0, 0, 2, 2, [0, 0, 0]],
        [500, 500, 540, 540, [0, 0, 0]],
      ]),
      { backgroundHex: '#ffffff' },
    );
    expect(() =>
      fitTiles(mask, 100_000, { ...S.layout, margin: 1.18, wordmarkSpace: 0.32 }),
    ).toThrow(/can't hold 100000 tiles/);
  });
});

describe('trim', () => {
  it('never leaves an island of fewer than 3 tiles', () => {
    // A row of 10 cells plus a detached pair; trimming to 10 removes the pair first.
    const grid = { w: 10, h: 5.625, pitchX: 11, pitchY: 6.5, ox: 0, oy: 0 };
    const row = Array.from({ length: 10 }, (_, i) => ({ row: 0, x: i * 11, y: 0, cov: 0.9 }));
    const pair = [
      { row: 0, x: 300, y: 0, cov: 1 },
      { row: 0, x: 311, y: 0, cov: 1 },
    ];
    const out = trimToN([...row, ...pair], grid, 10, { x: 50, y: 0 });
    expect(out).toHaveLength(10);
    expect(out.every((c) => c.x < 300)).toBe(true);
    // Removing from a chain of 5 to 3 trims the ends, never stranding 1–2 tiles in the middle.
    const chain = [0.5, 0.9, 0.4, 0.9, 0.6].map((cov, i) => ({ row: 0, x: i * 11, y: 0, cov }));
    const kept = trimToN(chain, grid, 3, { x: 22, y: 0 });
    expect(kept.map((c) => c.x)).toEqual([11, 22, 33]);
  });

  it('coverage uses the integral image', () => {
    const { mask } = buildMask(solid(1024, 1024, [[100, 100, 200, 200, [0, 0, 0]]]), {
      backgroundHex: '#ffffff',
    });
    const c = new Coverage(mask);
    expect(c.area(100, 100, 200, 200)).toBeCloseTo(10000, 6);
    expect(c.area(150, 150, 250, 250)).toBeCloseTo(2500, 6);
    expect(c.area(150.5, 100, 151.5, 101)).toBeCloseTo(1, 6);
  });
});

describe('acts', () => {
  const demo = buildBeats(parseScript(readSample('demo/script.md')), S);

  it("orders colour regions clockwise from 12 o'clock", () => {
    const { palette } = shape('quadrants');
    const r = layoutLogo(shape('quadrants'), 60, S);
    const regions = colourRegions(r, palette.entries);
    expect(regions.map((x) => x.colourHex)).toEqual(['#d9622b', '#2d3a5c', '#2a8c82', '#e3a92b']);
    expect(regions.reduce((s, x) => s + x.tileIds.length, 0)).toBe(60);
    expect(regionBeatCounts(regions)[0]).toMatch(/^Act 1: \d+ beats$/);
    expect(reorderRegions(regions, ['c9', regions[2]!.colourId]).map((x) => x.colourHex)[0]).toBe(
      '#2a8c82',
    );
  });

  it('deals beats to regions by tile count and reports the mismatch with script acts', () => {
    const { palette } = shape('quadrants');
    const r = layoutLogo(shape('quadrants'), 60, S);
    const regions = colourRegions(r, palette.entries);
    const la = actsFromColours(demo.beats, regions);
    expect(la.acts).toHaveLength(4);
    regions.forEach((reg, i) => {
      expect(la.beats.filter((b) => b.actId === la.acts[i]!.id)).toHaveLength(reg.tileIds.length);
    });
    expect(la.beats.map((b) => b.id)).toEqual(demo.beats.map((b) => b.id));
    const msgs = actMismatch(demo.acts, demo.beats, regions);
    for (const m of msgs)
      expect(m).toMatch(/^Script act '.+' has \d+ beats; region \d holds \d+\.$/);
    const single = colourRegions(
      layoutLogo(shape('ring-gap-bar'), 60, S),
      shape('ring-gap-bar').palette.entries,
    );
    expect(actMismatch(demo.acts, demo.beats, single)[0]).toBe(
      'The script has 4 acts; the logo has 1 colour region.',
    );
  });

  it('cuts a path into script-act segments with majority colours', () => {
    const r = layoutLogo(shape('quadrants'), 60, S);
    const segs = cutIntoActs(
      r.tiles.map((t) => t.id),
      r.tiles,
      demo.acts,
      demo.beats,
    );
    expect(segs.map((s) => s.tileIds.length)).toEqual([14, 17, 15, 14]);
    expect(segs.flatMap((s) => s.tileIds)).toEqual(r.tiles.map((t) => t.id));
    for (const s of segs) expect(s.colourId).toMatch(/^c\d$/);
  });
});

describe('re-fit on N change', () => {
  it('matches tiles by position, flags moved ones and remaps pins', () => {
    const a = layoutLogo(shape('bold-h'), 100, S);
    const b = layoutLogo(shape('bold-h'), 102, S);
    expect(b.tiles).toHaveLength(102);
    const m = matchTiles(a.tiles, b.tiles, Math.min(a.pitchX, b.pitchX));
    expect(m.mapping.size + m.removed.length).toBe(100);
    expect(m.mapping.size + m.moved.length).toBe(102);
    const same = matchTiles(a.tiles, a.tiles, a.pitchX);
    expect(same.moved).toEqual([]);
    const pins = [{ beatId: 'b_1', tileId: 5 }];
    expect(remapPins(pins, same).pins).toEqual(pins);
    const gone = remapPins([{ beatId: 'b_2', tileId: 999 }], same);
    expect(gone.dropped).toHaveLength(1);
  });

  it('settings validate the layout group', () => {
    expect(parseSettings({ layout: { brickOffset: 0 } }).layout.brickOffset).toBe(0);
    expect(() => parseSettings({ layout: { brickOffset: 0.3 } })).toThrow();
    expect(() => parseSettings({ palette: { colourCount: 9 } })).toThrow();
    expect(parseSettings({}).palette.colourCount).toBe('auto');
    const flat = layoutLogo(shape('bold-h'), 100, parseSettings({ layout: { brickOffset: 0 } }));
    expect(flat.tiles).toHaveLength(100);
  });
});
