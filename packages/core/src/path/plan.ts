/**
 * Camera path planning (SPEC §8.12). Path position k holds beat k.
 *
 *  1. Start tile: first act → nearest its region's top-left (or the user's choice); later acts →
 *     nearest the previous act's last tile.
 *  2. Nearest-neighbour ordering in pitch units.
 *  3. 2-opt on the open path (start fixed), up to 2000 improving moves.
 *  4. Hop jitter: windows of `hopWindow` shuffled with the seeded RNG, then one 2-opt sweep that
 *     only accepts reversals that reduce the number of long moves.
 *  5. Pins: each pinned tile is swapped into its beat's position, then a local 2-opt that never
 *     moves a pinned position. Conflicting pins are rejected with a message.
 *  6. Move kinds and 7. quality metrics.
 *
 * RNG order (seed): jitter windows act by act, window by window, left to right.
 *
 * `path.order: 'rows'` replaces steps 2–4 with a raster order: the top row left to right, then
 * each next row from its leftmost tile (not a snake), so beat 1 is the top-left tile. No RNG is
 * consumed. Pins still swap into place, but the local 2-opt after them is skipped.
 */
import { createRng, type SeededRng } from '../rng.ts';
import type { MoveKind, PathResult, Pin, Tile } from '../schema.ts';
import type { Settings } from '../settings.ts';

export type PathSettings = Settings['path'];

export interface PathAct {
  id: string;
  /** Number of beats (= tiles) in this act. */
  size: number;
  /** Logo-colour mode: the act's region tiles. Script mode: omitted (one global path is cut by size). */
  tileIds?: number[];
  /** User-chosen start tile. */
  startTileId?: number;
}

export interface PlanInput {
  tiles: Tile[];
  pitchX: number;
  acts: PathAct[];
  /** Beat ids in order (index = path position). */
  beatIds: string[];
  pins?: Pin[];
  seed: number;
  settings: PathSettings;
}

export interface RejectedPin {
  pin: Pin;
  message: string;
}

export interface PlanResult extends PathResult {
  /** Act index per path position. */
  actOf: number[];
  /** Distance (pitch units) of each move; moves[i] / distances[i] go from position i to i + 1. */
  distances: number[];
  rejectedPins: RejectedPin[];
}

export class PathError extends Error {}

// ---------------------------------------------------------------- helpers

/**
 * Internally every path holds tile *indices* (0…N−1 in the tiles array), with a precomputed
 * distance matrix in pitch units; ids are restored at the end.
 */
interface Ctx {
  n: number;
  xs: Float64Array;
  ys: Float64Array;
  D: Float64Array;
}

function makeCtx(tiles: Tile[], pitch: number): Ctx {
  const n = tiles.length;
  const xs = Float64Array.from(tiles, (t) => t.x);
  const ys = Float64Array.from(tiles, (t) => t.y);
  const D = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d =
        Math.hypot((xs[i] as number) - (xs[j] as number), (ys[i] as number) - (ys[j] as number)) /
        pitch;
      D[i * n + j] = d;
      D[j * n + i] = d;
    }
  }
  return { n, xs, ys, D };
}

const dist = (c: Ctx, a: number, b: number) => c.D[a * c.n + b] as number;

/** Nearest index to a point (ties → lower index). */
function nearestTo(c: Ctx, x: number, y: number, ids: Iterable<number>): number {
  let best = -1;
  let bd = Infinity;
  for (const i of ids) {
    const d = Math.hypot((c.xs[i] as number) - x, (c.ys[i] as number) - y);
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && i < best)) {
      bd = d;
      best = i;
    }
  }
  return best;
}

function nearestNeighbour(c: Ctx, start: number, ids: number[]): number[] {
  const left = new Set(ids);
  left.delete(start);
  const out = [start];
  let cur = start;
  while (left.size) {
    let best = -1;
    let bd = Infinity;
    for (const i of left) {
      const d = dist(c, cur, i);
      if (d < bd - 1e-12 || (Math.abs(d - bd) <= 1e-12 && i < best)) {
        bd = d;
        best = i;
      }
    }
    cur = best;
    left.delete(cur);
    out.push(cur);
  }
  return out;
}

function reverse(a: number[], i: number, j: number) {
  while (i < j) {
    const t = a[i] as number;
    a[i] = a[j] as number;
    a[j] = t;
    i++;
    j--;
  }
}

/** Distance change of reversing a[i..j] in an open path (i ≥ 1). */
function delta(c: Ctx, a: number[], i: number, j: number): number {
  const prev = a[i - 1] as number;
  const next = a[j + 1];
  let before = dist(c, prev, a[i] as number);
  let after = dist(c, prev, a[j] as number);
  if (next !== undefined) {
    before += dist(c, a[j] as number, next);
    after += dist(c, a[i] as number, next);
  }
  return after - before;
}

/** 2-opt to convergence or `limit` improving moves. `allowed(i, j)` restricts reversals. */
function twoOpt(
  c: Ctx,
  a: number[],
  limit: number,
  allowed: (i: number, j: number) => boolean = () => true,
): number {
  let moves = 0;
  let improved = true;
  while (improved && moves < limit) {
    improved = false;
    for (let i = 1; i < a.length - 1 && moves < limit; i++) {
      for (let j = i + 1; j < a.length && moves < limit; j++) {
        if (!allowed(i, j)) continue;
        if (delta(c, a, i, j) < -1e-9) {
          reverse(a, i, j);
          moves++;
          improved = true;
        }
      }
    }
  }
  return moves;
}

/** One sweep accepting only reversals that reduce the number of long moves. */
function longMoveSweep(c: Ctx, a: number[], maxMove: number) {
  const long = (x: number, y: number | undefined) =>
    y !== undefined && dist(c, x, y) > maxMove ? 1 : 0;
  for (let i = 1; i < a.length - 1; i++) {
    for (let j = i + 1; j < a.length; j++) {
      const prev = a[i - 1] as number;
      const next = a[j + 1];
      const before = long(prev, a[i]) + long(a[j] as number, next);
      const after = long(prev, a[j]) + long(a[i] as number, next);
      if (after < before) reverse(a, i, j);
    }
  }
}

function jitter(a: number[], hop: number, rng: SeededRng) {
  if (hop < 2) return;
  for (let s = 1; s < a.length; s += hop) rng.shuffle(a, s, Math.min(a.length, s + hop));
}

/**
 * Raster order: rows top to bottom (tiles whose centres are within half a tile height share a
 * row), each row left to right.
 */
export function rasterOrder(c: Pick<Ctx, 'xs' | 'ys'>, ids: number[], rowTol: number): number[] {
  const byY = [...ids].sort((a, b) => (c.ys[a] as number) - (c.ys[b] as number) || a - b);
  const rows: number[][] = [];
  let rowY = -Infinity;
  for (const i of byY) {
    const y = c.ys[i] as number;
    if (!rows.length || y - rowY > rowTol) {
      rows.push([]);
      rowY = y;
    }
    (rows.at(-1) as number[]).push(i);
  }
  return rows.flatMap((r) => r.sort((a, b) => (c.xs[a] as number) - (c.xs[b] as number) || a - b));
}

function orderAct(
  c: Ctx,
  ids: number[],
  start: number,
  settings: PathSettings,
  rng: SeededRng,
  rowTol: number,
): number[] {
  if (settings.order === 'rows') {
    // Raster order; a chosen start tile rotates it so the path still runs row by row from there.
    const r = rasterOrder(c, ids, rowTol);
    const at = r.indexOf(start);
    return at > 0 ? [...r.slice(at), ...r.slice(0, at)] : r;
  }
  const a = nearestNeighbour(c, start, ids);
  twoOpt(c, a, 2000);
  jitter(a, Math.round(settings.hopWindow), rng);
  longMoveSweep(c, a, settings.maxMove);
  return a;
}

// ---------------------------------------------------------------- plan

export function planPath(input: PlanInput): PlanResult {
  const { tiles, acts, settings } = input;
  const N = tiles.length;
  const total = acts.reduce((s, a) => s + a.size, 0);
  if (total !== N) throw new PathError(`The acts hold ${total} beats but there are ${N} tiles.`);
  if (input.beatIds.length !== N)
    throw new PathError(`There are ${input.beatIds.length} beats but ${N} tiles.`);
  const c = makeCtx(tiles, input.pitchX);
  const indexOf = new Map(tiles.map((t, i) => [t.id, i]));
  const toIndex = (id: number) => {
    const i = indexOf.get(id);
    if (i === undefined) throw new PathError(`Unknown tile ${id}.`);
    return i;
  };
  const rng = createRng(input.seed);
  const rows = settings.order === 'rows';
  const rowTol = 0.5 * Math.min(...tiles.map((t) => t.h));
  const logoMode = acts.every((a) => a.tileIds);

  let order: number[] = [];
  const actOf: number[] = [];
  if (logoMode) {
    acts.forEach((act, ai) => {
      const ids = (act.tileIds as number[]).map(toIndex);
      if (ids.length !== act.size)
        throw new PathError(
          `Act ${ai + 1} has ${act.size} beats but its region has ${ids.length} tiles.`,
        );
      let start: number;
      const chosen = act.startTileId !== undefined ? indexOf.get(act.startTileId) : undefined;
      if (chosen !== undefined && ids.includes(chosen)) start = chosen;
      else if (rows) start = rasterOrder(c, ids, rowTol)[0] as number;
      else if (order.length) {
        const last = order.at(-1) as number;
        start = nearestTo(c, c.xs[last] as number, c.ys[last] as number, ids);
      } else {
        start = nearestTo(
          c,
          Math.min(...ids.map((i) => c.xs[i] as number)),
          Math.min(...ids.map((i) => c.ys[i] as number)),
          ids,
        );
      }
      order.push(...orderAct(c, ids, start, settings, rng, rowTol));
      for (let k = 0; k < act.size; k++) actOf.push(ai);
    });
  } else {
    const ids = tiles.map((_, i) => i);
    const first = acts[0]?.startTileId !== undefined ? indexOf.get(acts[0].startTileId) : undefined;
    const start =
      first !== undefined
        ? first
        : rows
          ? (rasterOrder(c, ids, rowTol)[0] as number)
          : nearestTo(
              c,
              Math.min(...tiles.map((t) => t.x)),
              Math.min(...tiles.map((t) => t.y)),
              ids,
            );
    order = orderAct(c, ids, start, settings, rng, rowTol);
    acts.forEach((act, ai) => {
      for (let k = 0; k < act.size; k++) actOf.push(ai);
    });
  }

  // Pins.
  const rejectedPins: RejectedPin[] = [];
  const beatIndex = new Map(input.beatIds.map((id, i) => [id, i]));
  const pinned = new Set<number>();
  const usedTiles = new Set<number>();
  const usedBeats = new Set<string>();
  for (const pin of input.pins ?? []) {
    const k = beatIndex.get(pin.beatId);
    if (k === undefined) {
      rejectedPins.push({ pin, message: `Pin ignored: beat ${pin.beatId} no longer exists.` });
      continue;
    }
    const ti = indexOf.get(pin.tileId);
    if (ti === undefined) {
      rejectedPins.push({ pin, message: `Pin ignored: tile ${pin.tileId} no longer exists.` });
      continue;
    }
    if (usedBeats.has(pin.beatId)) {
      rejectedPins.push({
        pin,
        message: `Beat ${k + 1} is pinned to two tiles; only the first pin is kept.`,
      });
      continue;
    }
    if (usedTiles.has(pin.tileId)) {
      rejectedPins.push({
        pin,
        message: `Tile ${pin.tileId} is pinned to two beats; only the first pin is kept.`,
      });
      continue;
    }
    const p = order.indexOf(ti);
    if (logoMode && actOf[p] !== actOf[k]) {
      rejectedPins.push({
        pin,
        message: `Beat ${k + 1} is in act ${(actOf[k] as number) + 1}, but tile ${pin.tileId} is in act ${(actOf[p] as number) + 1}'s colour region.`,
      });
      continue;
    }
    if (pinned.has(p)) {
      rejectedPins.push({
        pin,
        message: `Tile ${pin.tileId} is already held in place by another pin.`,
      });
      continue;
    }
    order[p] = order[k] as number;
    order[k] = ti;
    pinned.add(k);
    usedTiles.add(pin.tileId);
    usedBeats.add(pin.beatId);
  }
  if (pinned.size && !rows) {
    const near = (i: number, j: number) =>
      [...pinned].some((q) => Math.abs(i - q) <= 8 || Math.abs(j - q) <= 8);
    const actRange = (i: number, j: number) => actOf[i] === actOf[j] && actOf[i - 1] === actOf[i];
    const allowed = (i: number, j: number) => {
      if (!near(i, j) || !actRange(i, j)) return false;
      for (const q of pinned) if (q >= i && q <= j) return false;
      return true;
    };
    twoOpt(c, order, 2000, allowed);
  }

  // Moves and quality.
  const distances: number[] = [];
  const moves: MoveKind[] = [];
  /** Row order: the moves from a row's end to the next row's start, expected to be long. */
  let wraps = 0;
  for (let i = 0; i < order.length - 1; i++) {
    const a = order[i] as number;
    const b = order[i + 1] as number;
    const d = dist(c, a, b);
    distances.push(round(d));
    moves.push(actOf[i] !== actOf[i + 1] ? 'swoop' : d <= settings.nudgeMax ? 'nudge' : 'glide');
    if (rows && d > settings.maxMove && isRowWrap(c, a, b, rowTol)) wraps++;
  }
  const totalPitch = distances.reduce((s, d) => s + d, 0);
  return {
    order: order.map((i) => (tiles[i] as Tile).id),
    moves,
    quality: {
      meanMovePitch: round(distances.length ? totalPitch / distances.length : 0),
      longMoves: distances.filter((d) => d > settings.maxMove).length - wraps,
      totalPitch: round(totalPitch),
    },
    actOf,
    distances,
    rejectedPins,
  };
}

/** A move down to a later row that goes back left (the start of the next row in row order). */
export function isRowWrap(
  c: Pick<Ctx, 'xs' | 'ys'>,
  a: number,
  b: number,
  rowTol: number,
): boolean {
  return (
    (c.ys[b] as number) - (c.ys[a] as number) > rowTol && (c.xs[b] as number) < (c.xs[a] as number)
  );
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;
