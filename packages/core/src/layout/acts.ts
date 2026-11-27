/**
 * Acts (SPEC §8.11).
 *
 * From logo colours (default): one act per palette colour that holds tiles, ordered clockwise by
 * tile-centroid angle from 12 o'clock (around the board centre); each act's beat count is its tile
 * count. From script: the path (M3) is cut into contiguous segments sized by the script's acts,
 * and each act takes its segment's majority tile colour.
 */
import { hash6 } from '../beats/ids.ts';
import type { Act, Beat, LayoutResult, PaletteEntry, Tile } from '../schema.ts';

export interface ColourRegion {
  colourId: string;
  colourHex: string;
  tileIds: number[];
  centroid: { x: number; y: number };
  /** Clockwise from 12 o'clock around the board centre, in degrees [0, 360). */
  angle: number;
}

/** Colour regions ordered clockwise from 12 o'clock. */
export function colourRegions(
  layout: Pick<LayoutResult, 'tiles' | 'bounds'>,
  palette: PaletteEntry[],
): ColourRegion[] {
  const cx = (layout.bounds.minX + layout.bounds.maxX) / 2;
  const cy = (layout.bounds.minY + layout.bounds.maxY) / 2;
  const regions: ColourRegion[] = [];
  for (const entry of palette) {
    const tiles = layout.tiles.filter((t) => t.colourId === entry.id);
    if (!tiles.length) continue;
    const x = tiles.reduce((s, t) => s + t.x, 0) / tiles.length;
    const y = tiles.reduce((s, t) => s + t.y, 0) / tiles.length;
    // Screen y points down, so clockwise-from-up is atan2(dx, -dy).
    const angle = ((Math.atan2(x - cx, -(y - cy)) * 180) / Math.PI + 360) % 360;
    regions.push({
      colourId: entry.id,
      colourHex: entry.hex,
      tileIds: tiles.map((t) => t.id),
      centroid: { x, y },
      angle,
    });
  }
  // Tiles whose colour isn't in the palette (shouldn't happen) join the first region.
  const known = new Set(regions.flatMap((r) => r.tileIds));
  const stray = layout.tiles.filter((t) => !known.has(t.id));
  if (stray.length && regions[0]) regions[0].tileIds.push(...stray.map((t) => t.id));
  return regions.sort((a, b) => a.angle - b.angle || a.colourId.localeCompare(b.colourId));
}

/** Applies a user order (colour ids); unknown ids are ignored and missing regions keep their place at the end. */
export function reorderRegions(regions: ColourRegion[], order: string[]): ColourRegion[] {
  const byId = new Map(regions.map((r) => [r.colourId, r]));
  const out = order.map((id) => byId.get(id)).filter((r): r is ColourRegion => !!r);
  for (const r of regions) if (!out.includes(r)) out.push(r);
  return out;
}

export interface LogoActs {
  acts: Act[];
  beats: Beat[];
  /** Region index per act, in act order. */
  regions: ColourRegion[];
}

/**
 * Acts from logo colours: beats are dealt in script order to the regions, each region taking as
 * many beats as it has tiles. Act ids derive from the colour id so they stay stable across re-plans.
 */
export function actsFromColours(beats: Beat[], regions: ColourRegion[]): LogoActs {
  const acts: Act[] = regions.map((r, i) => ({
    id: `a_${hash6(`logo\u0000${r.colourId}`)}`,
    name: `Region ${i + 1}`,
    colourHex: r.colourHex,
  }));
  const out: Beat[] = [];
  let k = 0;
  regions.forEach((r, i) => {
    for (let n = 0; n < r.tileIds.length && k < beats.length; n++, k++)
      out.push({ ...(beats[k] as Beat), actId: (acts[i] as Act).id });
  });
  // More beats than tiles can't happen after a fit (N = beats); keep any leftovers in the last act.
  for (; k < beats.length; k++) out.push({ ...(beats[k] as Beat), actId: (acts.at(-1) as Act).id });
  return { acts, beats: out, regions };
}

/** Messages comparing the script's `##` acts with the logo regions (SPEC §8.11). */
export function actMismatch(scriptActs: Act[], beats: Beat[], regions: ColourRegion[]): string[] {
  const counts = scriptActs.map((a) => beats.filter((b) => b.actId === a.id).length);
  const msgs: string[] = [];
  if (scriptActs.length !== regions.length) {
    msgs.push(
      `The script has ${scriptActs.length} act${scriptActs.length === 1 ? '' : 's'}; the logo has ${regions.length} colour region${regions.length === 1 ? '' : 's'}.`,
    );
  }
  scriptActs.forEach((a, i) => {
    const r = regions[i];
    if (r && counts[i] !== r.tileIds.length) {
      msgs.push(
        `Script act '${a.name}' has ${counts[i]} beats; region ${i + 1} holds ${r.tileIds.length}.`,
      );
    }
  });
  return msgs;
}

/** "Act 1: 24 beats" lines for the Layout step (logo-colour mode). */
export function regionBeatCounts(regions: ColourRegion[]): string[] {
  return regions.map((r, i) => `Act ${i + 1}: ${r.tileIds.length} beats`);
}

export interface ScriptActSegment {
  actId: string;
  tileIds: number[];
  /** Majority tile colour of the segment (palette id). */
  colourId: string;
}

/**
 * Acts from script: cuts an ordered list of tiles (the planned path, M3) into contiguous segments
 * sized by the script's acts, each taking its majority tile colour.
 */
export function cutIntoActs(
  pathTileIds: number[],
  tiles: Tile[],
  scriptActs: Act[],
  beats: Beat[],
): ScriptActSegment[] {
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const out: ScriptActSegment[] = [];
  let k = 0;
  for (const act of scriptActs) {
    const size = beats.filter((b) => b.actId === act.id).length;
    const seg = pathTileIds.slice(k, k + size);
    k += size;
    const votes = new Map<string, number>();
    for (const id of seg) {
      const c = byId.get(id)?.colourId ?? '';
      votes.set(c, (votes.get(c) ?? 0) + 1);
    }
    const colourId =
      [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? '';
    out.push({ actId: act.id, tileIds: seg, colourId });
  }
  return out;
}
