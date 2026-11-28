/**
 * Fitting exactly N tiles to the logo mask (SPEC §8.10).
 *
 * Coverage uses an integral image (summed-area table) sampled bilinearly at fractional tile
 * corners. At each tile width the 4×4 sub-pitch phases are tried; the width is binary-searched
 * for the largest tiles that still give ≥ N candidates, then scanned ±3% locally, keeping the
 * best IoU after trimming to exactly N.
 */
import type { LayoutResult, PaletteEntry, Tile, Warning } from '../schema.ts';
import type { LogoMask } from '../logo/mask.ts';
import { LogoError } from '../logo/mask.ts';
import { OUTSIDE } from '../logo/palette.ts';

export interface FitOptions {
  gapX: number;
  gapY: number;
  brickOffset: number;
  minCoverage: number;
  legibilityWarn: number;
  /** Reveal framing (SPEC §10.4), for revealTilePx. */
  margin: number;
  wordmarkSpace: number;
  /** The tile shape: wide 16:9 (the default) or tall 9:16. */
  tile?: '16:9' | '9:16';
  /** The video frame, for revealTilePx (the default is 16:9). */
  frame?: '16:9' | '9:16';
}

/** Tile height ÷ width. */
const tileRatio = (o: Pick<FitOptions, 'tile'>) => (o.tile === '9:16' ? 16 / 9 : 9 / 16);

/** Smallest tile width in board units (mask pixels); anything smaller can't carry an image. */
export const MIN_TILE_W = 2;

export interface FitParams {
  tileW: number;
  tileH: number;
  pitchX: number;
  pitchY: number;
  offsetX: number;
  offsetY: number;
  candidates: number;
}

export interface FitResult extends LayoutResult {
  params: FitParams;
}

interface Cell {
  row: number;
  x: number;
  y: number;
  cov: number;
}

// ---------------------------------------------------------------- integral image

export class Coverage {
  readonly sat: Float64Array;
  readonly W: number;
  readonly H: number;
  constructor(mask: LogoMask) {
    const W = mask.width;
    const H = mask.height;
    const sat = new Float64Array((W + 1) * (H + 1));
    for (let y = 1; y <= H; y++) {
      let row = 0;
      for (let x = 1; x <= W; x++) {
        row += mask.inside[(y - 1) * W + (x - 1)] as number;
        sat[y * (W + 1) + x] = (sat[(y - 1) * (W + 1) + x] as number) + row;
      }
    }
    this.sat = sat;
    this.W = W;
    this.H = H;
  }
  private at(x: number, y: number): number {
    const W1 = this.W + 1;
    const cx = Math.min(this.W, Math.max(0, x));
    const cy = Math.min(this.H, Math.max(0, y));
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(this.W, x0 + 1);
    const y1 = Math.min(this.H, y0 + 1);
    const tx = cx - x0;
    const ty = cy - y0;
    const s = this.sat;
    const a = s[y0 * W1 + x0] as number;
    const b = s[y0 * W1 + x1] as number;
    const c = s[y1 * W1 + x0] as number;
    const d = s[y1 * W1 + x1] as number;
    return a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + d * tx * ty;
  }
  /** Inside area within [x0, x1) × [y0, y1), fractional coordinates allowed. */
  area(x0: number, y0: number, x1: number, y1: number): number {
    return this.at(x1, y1) - this.at(x0, y1) - this.at(x1, y0) + this.at(x0, y0);
  }
}

// ---------------------------------------------------------------- grid

interface Grid {
  w: number;
  h: number;
  pitchX: number;
  pitchY: number;
  ox: number;
  oy: number;
}

function gridFor(w: number, o: FitOptions, phaseX: number, phaseY: number): Grid {
  const h = o.tile === '9:16' ? (w * 16) / 9 : (w * 9) / 16;
  const pitchX = w * (1 + o.gapX);
  const pitchY = h * (1 + o.gapY);
  return { w, h, pitchX, pitchY, ox: phaseX * pitchX, oy: phaseY * pitchY };
}

function cells(cov: Coverage, mask: LogoMask, g: Grid, o: FitOptions, minCoverage: number): Cell[] {
  const { minX, minY, maxX, maxY } = mask.bbox;
  const out: Cell[] = [];
  const area = g.w * g.h;
  const r0 = Math.floor((minY - g.h / 2 - g.oy) / g.pitchY);
  const r1 = Math.ceil((maxY + 1 + g.h / 2 - g.oy) / g.pitchY);
  for (let r = r0; r <= r1; r++) {
    const y = g.oy + r * g.pitchY;
    const shift = ((r % 2) + 2) % 2 ? o.brickOffset * g.pitchX : 0;
    const c0 = Math.floor((minX - g.w / 2 - g.ox - shift) / g.pitchX);
    const c1 = Math.ceil((maxX + 1 + g.w / 2 - g.ox - shift) / g.pitchX);
    for (let c = c0; c <= c1; c++) {
      const x = g.ox + shift + c * g.pitchX;
      const a = cov.area(x - g.w / 2, y - g.h / 2, x + g.w / 2, y + g.h / 2) / area;
      if (a >= minCoverage) out.push({ row: r, x, y, cov: Math.min(1, a) });
    }
  }
  return out;
}

function iouOf(cs: Array<{ cov: number }>, tileArea: number, maskArea: number): number {
  let inter = 0;
  for (const c of cs) inter += c.cov * tileArea;
  const union = maskArea + cs.length * tileArea - inter;
  return union > 0 ? inter / union : 0;
}

interface Eval {
  grid: Grid;
  cells: Cell[];
  iou: number;
}

/** Best phase at width w: max IoU among phases with ≥ N candidates, else max count. */
function evaluate(cov: Coverage, mask: LogoMask, w: number, N: number, o: FitOptions): Eval {
  let best: Eval | null = null;
  let most: Eval | null = null;
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const grid = gridFor(w, o, i / 4, j / 4);
      const cs = cells(cov, mask, grid, o, o.minCoverage);
      const e: Eval = { grid, cells: cs, iou: iouOf(cs, grid.w * grid.h, mask.area) };
      if (cs.length >= N && (!best || e.iou > best.iou)) best = e;
      if (!most || cs.length > most.cells.length) most = e;
    }
  }
  return best ?? (most as Eval);
}

// ---------------------------------------------------------------- trim

function neighbours(cs: Cell[], g: Grid): number[][] {
  const byRow = new Map<number, number[]>();
  cs.forEach((c, i) => byRow.set(c.row, [...(byRow.get(c.row) ?? []), i]));
  const tol = g.pitchX * 1.01;
  return cs.map((c, i) => {
    const out: number[] = [];
    for (const dr of [-1, 0, 1]) {
      for (const j of byRow.get(c.row + dr) ?? []) {
        if (j !== i && Math.abs((cs[j] as Cell).x - c.x) <= tol) out.push(j);
      }
    }
    return out;
  });
}

/** Size of the alive component containing `start`, counting up to `cap`. */
function componentSize(start: number, alive: Uint8Array, nb: number[][], cap: number): number {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length && seen.size < cap) {
    const p = stack.pop() as number;
    for (const q of nb[p] as number[]) {
      if (alive[q] && !seen.has(q)) {
        seen.add(q);
        stack.push(q);
      }
    }
  }
  return seen.size;
}

/**
 * Removes the lowest-coverage candidates (ties: farthest from the mask centroid first) until N
 * remain, never leaving an island of fewer than 3 tiles. Existing tiny islands go first.
 */
export function trimToN(
  cs: Cell[],
  g: Grid,
  N: number,
  centroid: { x: number; y: number },
): Cell[] {
  const nb = neighbours(cs, g);
  const alive = new Uint8Array(cs.length).fill(1);
  let count = cs.length;

  // Existing islands under 3 tiles, smallest first, while we can afford to drop them.
  const comp = new Int32Array(cs.length).fill(-1);
  const comps: number[][] = [];
  cs.forEach((_, i) => {
    if (comp[i] !== -1) return;
    const members = [i];
    comp[i] = comps.length;
    for (let k = 0; k < members.length; k++) {
      for (const q of nb[members[k] as number] as number[]) {
        if (comp[q] === -1) {
          comp[q] = comps.length;
          members.push(q);
        }
      }
    }
    comps.push(members);
  });
  for (const members of comps
    .filter((m) => m.length < 3)
    .sort((a, b) => a.length - b.length || (a[0] as number) - (b[0] as number))) {
    if (count - members.length < N) break;
    for (const m of members) alive[m] = 0;
    count -= members.length;
  }

  const dist = (c: Cell) => Math.hypot(c.x - centroid.x, c.y - centroid.y);
  const order = cs
    .map((c, i) => i)
    .filter((i) => alive[i])
    .sort(
      (a, b) =>
        (cs[a] as Cell).cov - (cs[b] as Cell).cov ||
        dist(cs[b] as Cell) - dist(cs[a] as Cell) ||
        a - b,
    );

  const safeToRemove = (i: number) => {
    alive[i] = 0;
    const ok = (nb[i] as number[]).every((q) => !alive[q] || componentSize(q, alive, nb, 3) >= 3);
    alive[i] = 1;
    return ok;
  };

  let pending = order;
  while (count > N && pending.length) {
    const skipped: number[] = [];
    let progress = false;
    for (const i of pending) {
      if (count <= N) break;
      if (!alive[i]) continue;
      if (safeToRemove(i)) {
        alive[i] = 0;
        count--;
        progress = true;
      } else skipped.push(i);
    }
    pending = skipped;
    if (!progress) {
      // Nothing can go without stranding a small island: fall back to plain order.
      for (const i of pending) {
        if (count <= N) break;
        alive[i] = 0;
        count--;
      }
      break;
    }
  }
  return cs.filter((_, i) => alive[i]);
}

// ---------------------------------------------------------------- fit

function maskCentroid(mask: LogoMask): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  const W = mask.width;
  for (let i = 0; i < mask.inside.length; i++) {
    if (!mask.inside[i]) continue;
    sx += (i % W) + 0.5;
    sy += Math.floor(i / W) + 0.5;
  }
  return { x: sx / mask.area, y: sy / mask.area };
}

function voteColour(
  mask: LogoMask,
  index: Uint8Array | null,
  entries: PaletteEntry[],
  c: { x: number; y: number },
  g: Grid,
): string {
  if (!index || !entries.length) return entries[0]?.id ?? 'c1';
  const counts = new Array<number>(entries.length).fill(0);
  const vote = (px: number, py: number) => {
    const x = Math.floor(px);
    const y = Math.floor(py);
    if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return;
    const v = index[y * mask.width + x] as number;
    if (v !== OUTSIDE) counts[v] = (counts[v] as number) + 1;
  };
  for (let j = 0; j < 7; j++)
    for (let i = 0; i < 12; i++)
      vote(c.x - g.w / 2 + ((i + 0.5) / 12) * g.w, c.y - g.h / 2 + ((j + 0.5) / 7) * g.h);
  if (counts.every((n) => n === 0)) {
    for (let y = Math.floor(c.y - g.h / 2); y < c.y + g.h / 2; y++)
      for (let x = Math.floor(c.x - g.w / 2); x < c.x + g.w / 2; x++) vote(x, y);
  }
  let best = 0;
  counts.forEach((n, i) => {
    if (n > (counts[best] as number)) best = i;
  });
  return (entries[best] as PaletteEntry).id;
}

export function revealTilePx(
  tileW: number,
  bounds: LayoutResult['bounds'],
  margin: number,
  wordmarkSpace: number,
  frameW = 1920,
  aspect = 16 / 9,
): number {
  const boardW = bounds.maxX - bounds.minX;
  const boardH = bounds.maxY - bounds.minY;
  const wF = Math.max(boardW * margin, boardH * (1 + wordmarkSpace) * aspect);
  return (tileW / wF) * frameW;
}

export function fitTiles(
  mask: LogoMask,
  N: number,
  opts: FitOptions,
  palette?: { entries: PaletteEntry[]; index: Uint8Array } | null,
): FitResult {
  if (!Number.isInteger(N) || N < 1)
    throw new LogoError('There must be at least one beat to lay out.');
  const cov = new Coverage(mask);
  const g = tileRatio(opts);
  const w0 = Math.sqrt(mask.area / (N * g * (1 + opts.gapX) * (1 + opts.gapY)));

  const cantHold = () =>
    new LogoError(`This logo can't hold ${N} tiles. Try fewer beats or a bolder mark.`);
  if (w0 < MIN_TILE_W) throw cantHold();
  const enough = (w: number) => evaluate(cov, mask, w, N, opts).cells.length >= N;
  let lo = w0;
  while (!enough(lo)) {
    lo /= 1.6;
    if (lo < MIN_TILE_W) throw cantHold();
  }
  let hi = Math.max(lo * 1.6, w0 * 1.5);
  while (enough(hi)) hi *= 1.6;
  for (let it = 0; it < 26 && hi - lo > lo * 1e-4; it++) {
    const mid = (lo + hi) / 2;
    if (enough(mid)) lo = mid;
    else hi = mid;
  }

  const centroid = maskCentroid(mask);
  let best: { e: Eval; tiles: Cell[]; iou: number } | null = null;
  for (let s = -6; s <= 6; s++) {
    const w = lo * (1 + (0.03 * s) / 6);
    const e = evaluate(cov, mask, w, N, opts);
    if (e.cells.length < N) continue;
    const tiles = trimToN(e.cells, e.grid, N, centroid);
    const iou = iouOf(tiles, e.grid.w * e.grid.h, mask.area);
    if (!best || iou > best.iou + 1e-12) best = { e, tiles, iou };
  }
  if (!best)
    throw new LogoError(`This logo can't hold ${N} tiles. Try fewer beats or a bolder mark.`);

  const grid = best.e.grid;
  const sorted = [...best.tiles].sort((a, b) => a.row - b.row || a.x - b.x);
  const entries = palette?.entries ?? [];
  const tiles: Tile[] = sorted.map((c, id) => ({
    id,
    x: round(c.x),
    y: round(c.y),
    w: round(grid.w),
    h: round(grid.h),
    coverage: round(c.cov),
    colourId: voteColour(mask, palette?.index ?? null, entries, c, grid),
  }));
  const bounds = {
    minX: round(Math.min(...sorted.map((c) => c.x)) - grid.w / 2),
    minY: round(Math.min(...sorted.map((c) => c.y)) - grid.h / 2),
    maxX: round(Math.max(...sorted.map((c) => c.x)) + grid.w / 2),
    maxY: round(Math.max(...sorted.map((c) => c.y)) + grid.h / 2),
  };
  const iou = round(best.iou);
  const vertical = opts.frame === '9:16';
  const revealPx = round(
    vertical
      ? revealTilePx(grid.w, bounds, opts.margin, opts.wordmarkSpace, 1080, 9 / 16)
      : revealTilePx(grid.w, bounds, opts.margin, opts.wordmarkSpace),
  );
  const warnings: Warning[] = [];
  if (iou < opts.legibilityWarn) {
    warnings.push({
      code: 'legibility',
      message: `This logo won't read clearly at ${N} tiles. Try more beats, a bolder mark, or fewer colours.`,
    });
  }
  if (revealPx < 24)
    warnings.push({ code: 'tinyTiles', message: 'Tiles will be tiny at the reveal.' });
  for (const e of entries) {
    const n = tiles.filter((t) => t.colourId === e.id).length;
    if (n === 0) {
      warnings.push({
        code: 'colourFewTiles',
        message: `Colour ${e.hex} gets no tiles and won't show.`,
      });
    } else if (n < 3) {
      warnings.push({
        code: 'colourFewTiles',
        message: `Colour ${e.hex} only gets ${n} tile${n === 1 ? '' : 's'} and will barely show.`,
      });
    }
  }
  return {
    tiles,
    pitchX: round(grid.pitchX),
    pitchY: round(grid.pitchY),
    bounds,
    iou,
    revealTilePx: revealPx,
    warnings,
    params: {
      tileW: round(grid.w),
      tileH: round(grid.h),
      pitchX: round(grid.pitchX),
      pitchY: round(grid.pitchY),
      offsetX: round(grid.ox),
      offsetY: round(grid.oy),
      candidates: best.e.cells.length,
    },
  };
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * The unit camera and path moves are measured in: the larger of the two pitches. For wide tiles it is
 * pitchX, as it always was; for tall tiles it is pitchY, so a step to the next row counts as one tile
 * (in pitchX a row of tall tiles is about 1.8 tiles away, and every vertical step became a long glide).
 */
export function moveUnit(layout: { pitchX: number; pitchY?: number }): number {
  return Math.max(layout.pitchX, layout.pitchY ?? 0);
}
