/**
 * Re-fit when the beat count changes (SPEC §8.10 step 8): tiles are matched old → new by
 * position, so pins can follow their tile and the director's view can highlight tiles that moved.
 */
import type { Pin, Tile } from '../schema.ts';

export interface TileMatch {
  /** old tile id → new tile id, for tiles that stayed (within a quarter pitch). */
  mapping: Map<number, number>;
  /** New tile ids that didn't exist before (moved or added). */
  moved: number[];
  /** Old tile ids with no counterpart. */
  removed: number[];
}

export function matchTiles(oldTiles: Tile[], newTiles: Tile[], pitch: number): TileMatch {
  const tol = 0.25 * pitch;
  const pairs: Array<[number, number, number]> = [];
  for (const o of oldTiles) {
    for (const n of newTiles) {
      const d = Math.hypot(o.x - n.x, o.y - n.y);
      if (d <= tol) pairs.push([d, o.id, n.id]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const mapping = new Map<number, number>();
  const usedNew = new Set<number>();
  for (const [, o, n] of pairs) {
    if (mapping.has(o) || usedNew.has(n)) continue;
    mapping.set(o, n);
    usedNew.add(n);
  }
  return {
    mapping,
    moved: newTiles.filter((t) => !usedNew.has(t.id)).map((t) => t.id),
    removed: oldTiles.filter((t) => !mapping.has(t.id)).map((t) => t.id),
  };
}

/** Pins follow their tile; pins whose tile vanished are returned as dropped. */
export function remapPins(pins: Pin[], match: TileMatch): { pins: Pin[]; dropped: Pin[] } {
  const kept: Pin[] = [];
  const dropped: Pin[] = [];
  for (const p of pins) {
    const t = match.mapping.get(p.tileId);
    if (t === undefined) dropped.push(p);
    else kept.push({ beatId: p.beatId, tileId: t });
  }
  return { pins: kept, dropped };
}
