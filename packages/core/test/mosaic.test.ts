import { describe, expect, it } from 'vitest';
import { buildLogoArt } from '../src/logo/art.ts';
import { planMosaic } from '../src/logo/mosaic.ts';
import { analyseLogo, layoutLogo } from '../src/layout/logo-layout.ts';
import { parseSettings } from '../src/settings.ts';
import { readSampleBytes } from './helpers.ts';
import { decodePng } from './png.ts';

const tall = parseSettings({ export: { aspect: '9:16' } });
const a = analyseLogo(decodePng(readSampleBytes('shapes/quadrants.png')), tall, 11);
const art = buildLogoArt(a.mask, a.palette);
const layout = layoutLogo(a, 24, tall);
const tiles = layout.tiles.map((t, i) => ({ x: t.x, y: t.y, w: t.w, h: t.h, beatId: `b${i}` }));

describe('mosaic reveal plan', () => {
  it('puts about the target number of cells inside the logo, in the tile shape', () => {
    for (const target of [120, 220, 400]) {
      const p = planMosaic(art, tiles, target, 7);
      const inside = p.cells.filter((c) => c.coverage >= 0.5).length;
      expect(inside, `target ${target}`).toBeGreaterThan(target * 0.8);
      expect(inside, `target ${target}`).toBeLessThan(target * 1.2);
      expect(p.cellH / p.cellW).toBeCloseTo(16 / 9, 6);
    }
  });

  it('is deterministic for a seed', () => {
    expect(planMosaic(art, tiles, 200, 7)).toEqual(planMosaic(art, tiles, 200, 7));
  });

  it('never puts the same image next to itself, and uses every image', () => {
    const p = planMosaic(art, tiles, 220, 7);
    const at = (r: number, c: number) => p.cells[r * p.cols + c]!.beatId;
    for (let r = 0; r < p.rows; r++)
      for (let c = 0; c < p.cols; c++) {
        if (c > 0) expect(at(r, c)).not.toBe(at(r, c - 1));
        if (r > 0) expect(at(r, c)).not.toBe(at(r - 1, c));
      }
    expect(new Set(p.cells.map((c) => c.beatId)).size).toBe(tiles.length);
  });

  it('gives each cell the tile under it as its parent, and coverage from the mask', () => {
    const p = planMosaic(art, tiles, 220, 7);
    for (const cell of p.cells) {
      const t = tiles[cell.parent]!;
      // Cells inside the logo sit on (or right beside) their parent tile.
      if (cell.coverage > 0.5) {
        expect(Math.abs(cell.x - t.x)).toBeLessThan(t.w);
        expect(Math.abs(cell.y - t.y)).toBeLessThan(t.h);
      }
      expect(cell.coverage).toBeGreaterThanOrEqual(0);
      expect(cell.coverage).toBeLessThanOrEqual(1);
    }
    expect(p.cells.some((c) => c.coverage === 1)).toBe(true);
    expect(p.cells.some((c) => c.coverage === 0)).toBe(true);
  });
});
