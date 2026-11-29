/**
 * The Mosaic reveal plan: a grid of small cells over the logo, each showing one of the story's
 * images. Cells keep the tile shape, start as a slice of the tile under them (so the shatter
 * begins from the wall as it was) and spread the images so neighbours differ. Pure and seeded.
 */
import { createRng } from '../rng.ts';
import type { LogoArt } from './art.ts';

export interface MosaicTile {
  x: number;
  y: number;
  w: number;
  h: number;
  beatId: string;
}

export interface MosaicCell {
  /** Centre, board units. */
  x: number;
  y: number;
  /** Index into the tiles the plan was made from: the tile the cell starts as a slice of. */
  parent: number;
  /** The beat whose image the cell shows once the shatter is done. */
  beatId: string;
  /** Share of the cell inside the logo, 0–1. */
  coverage: number;
  /** Seeded 0–1, for small per-cell timing offsets. */
  jitter: number;
}

export interface MosaicPlan {
  cellW: number;
  cellH: number;
  cols: number;
  rows: number;
  cells: MosaicCell[];
}

const SAMPLES = 5;

export function planMosaic(
  art: LogoArt,
  tiles: readonly MosaicTile[],
  target: number,
  seed = 1,
): MosaicPlan {
  const empty = { cellW: 0, cellH: 0, cols: 0, rows: 0, cells: [] };
  if (!tiles.length || art.width < 1 || art.height < 1) return empty;
  // Logo bounds.
  let bx0 = art.width;
  let by0 = art.height;
  let bx1 = -1;
  let by1 = -1;
  for (let y = 0; y < art.height; y++)
    for (let x = 0; x < art.width; x++)
      if ((art.data[(y * art.width + x) * 4 + 3] as number) > 127) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
  if (bx1 < 0) return empty;
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  const first = tiles[0] as MosaicTile;
  const aspect = first.w / first.h;
  // Cells over the logo's bounding box: target counts the cells that end up inside the logo.
  let inside = 0;
  for (let i = 3; i < art.data.length; i += 4) if ((art.data[i] as number) > 127) inside++;
  const fill = Math.max(0.05, inside / (bw * bh));
  const cellW = Math.sqrt((bw * bh * aspect * fill) / Math.max(1, target));
  const cellH = cellW / aspect;
  const cols = Math.max(1, Math.ceil(bw / cellW));
  const rows = Math.max(1, Math.ceil(bh / cellH));
  const ox = bx0 + bw / 2 - (cols * cellW) / 2;
  const oy = by0 + bh / 2 - (rows * cellH) / 2;

  const covered = (cx: number, cy: number) => {
    let n = 0;
    for (let j = 0; j < SAMPLES; j++)
      for (let i = 0; i < SAMPLES; i++) {
        const x = Math.floor(cx - cellW / 2 + ((i + 0.5) * cellW) / SAMPLES);
        const y = Math.floor(cy - cellH / 2 + ((j + 0.5) * cellH) / SAMPLES);
        if (x < 0 || y < 0 || x >= art.width || y >= art.height) continue;
        if ((art.data[(y * art.width + x) * 4 + 3] as number) > 127) n++;
      }
    return n / (SAMPLES * SAMPLES);
  };

  const rng = createRng(seed);
  const beats = [...new Set(tiles.map((t) => t.beatId))];
  const uses = new Map(beats.map((b) => [b, 0]));
  const grid: string[] = [];
  const cells: MosaicCell[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = ox + (c + 0.5) * cellW;
      const y = oy + (r + 0.5) * cellH;
      // The tile under the cell's centre (nearest centre).
      let parent = 0;
      let best = Infinity;
      tiles.forEach((t, i) => {
        const d = ((t.x - x) / t.w) ** 2 + ((t.y - y) / t.h) ** 2;
        if (d < best) {
          best = d;
          parent = i;
        }
      });
      // Least-used image that differs from the left, upper and upper-right neighbours.
      const avoid = new Set<string>();
      if (c > 0) avoid.add(grid[r * cols + c - 1] as string);
      if (r > 0) {
        avoid.add(grid[(r - 1) * cols + c] as string);
        if (c > 0) avoid.add(grid[(r - 1) * cols + c - 1] as string);
        if (c + 1 < cols) avoid.add(grid[(r - 1) * cols + c + 1] as string);
      }
      let pool = beats.filter((b) => !avoid.has(b));
      if (!pool.length) pool = beats;
      const min = Math.min(...pool.map((b) => uses.get(b) as number));
      const least = pool.filter((b) => uses.get(b) === min);
      const beatId = least[Math.floor(rng.next() * least.length)] as string;
      uses.set(beatId, min + 1);
      grid.push(beatId);
      cells.push({ x, y, parent, beatId, coverage: covered(x, y), jitter: rng.next() });
    }
  return { cellW, cellH, cols, rows, cells };
}

/** The bounding box of the logo's inside pixels, in board units (null when empty). */
export function artBounds(
  art: LogoArt,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < art.height; y++)
    for (let x = 0; x < art.width; x++)
      if ((art.data[(y * art.width + x) * 4 + 3] as number) > 127) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  return maxX < 0 ? null : { minX, minY, maxX: maxX + 1, maxY: maxY + 1 };
}
