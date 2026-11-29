/**
 * The Mosaic reveal: during the pull-back every tile shatters into small cells (the plan from
 * planMosaic), each cell crossfades from its slice of the tile to a whole story image, and the
 * Uniform cut then trims the cells to the logo's exact outline and tints them with its colours.
 * So the logo reads sharply however few tiles there are, and is still visibly made of the story.
 */
import { type LogoArt, type MosaicPlan, planMosaic } from '@hindsight/core';
import { coverRect, pickMip } from './mips.ts';
import type { SceneTile } from './scene.ts';
import { type BoardTransform, drawUniform } from './uniform.ts';
import type { ImageAsset, RenderContext } from './types.ts';

const cache = new WeakMap<LogoArt, { key: string; plan: MosaicPlan }>();

function planFor(art: LogoArt, tiles: readonly SceneTile[], cells: number): MosaicPlan {
  const key = `${cells}|${tiles.map((t) => `${t.tile.id}:${t.beat.id}`).join(',')}`;
  const hit = cache.get(art);
  if (hit && hit.key === key) return hit.plan;
  const plan = planMosaic(
    art,
    tiles.map((t) => ({ x: t.tile.x, y: t.tile.y, w: t.tile.w, h: t.tile.h, beatId: t.beat.id })),
    cells,
    7,
  );
  cache.set(art, { key, plan });
  return plan;
}

const smooth = (a: number, b: number, x: number) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

export interface MosaicDraw {
  /** Pull-back progress, 0–1 (drives the shatter and the swap). */
  pull: number;
  /** Reveal progress, 0–1 (drives the cut to the logo). */
  reveal: number;
  wash: number;
  cells: number;
  /** Fill outside the logo (CSS colour). */
  outside: string;
  quality: 'preview' | 'final';
  /** Draws the tiles as they were, at an opacity (they fade out as the cells take over). */
  base: (c: RenderContext, alpha: number) => void;
}

export function drawMosaic(
  ctx: RenderContext,
  art: LogoArt,
  tiles: readonly SceneTile[],
  images: Map<string, ImageAsset> | undefined,
  t: BoardTransform,
  o: MosaicDraw,
): boolean {
  const plan = planFor(art, tiles, o.cells);
  if (!plan.cells.length) return false;
  // The background goes to the outside colour as the cut comes in.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = smooth(0, 1, o.reveal);
  ctx.fillStyle = o.outside;
  ctx.fillRect(0, 0, t.W, t.H);
  ctx.restore();

  const { cellW: cw, cellH: ch } = plan;
  const onScreen = cw * t.z;
  return drawUniform(ctx, art, t, o.reveal, Math.min(o.wash, 0.55), (c) => {
    const fade = 1 - smooth(0.15, 0.5, o.pull);
    if (fade > 0) o.base(c, fade);
    for (const cell of plan.cells) {
      const st = tiles[cell.parent];
      if (!st) continue;
      // Shatter: the cells part along the grid lines, each a little after its neighbour.
      const shatter = smooth(0.1 + 0.15 * cell.jitter, 0.45 + 0.15 * cell.jitter, o.pull);
      const gap = 0.08 * shatter * (1 - smooth(0.7, 1, o.pull));
      const w = cw * (1 - gap);
      const h = ch * (1 - gap);
      const x = cell.x - w / 2;
      const y = cell.y - h / 2;
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      // Before the swap: the slice of the parent tile's image under this cell.
      const swap = smooth(0.3 + 0.2 * cell.jitter, 0.6 + 0.2 * cell.jitter, o.pull);
      const parentImg = images?.get(st.beat.id);
      if (swap < 1 && parentImg) {
        const mip = pickMip(parentImg, st.tile.w * t.z, o.quality);
        if (mip) {
          const tw = st.tile.w;
          const th = st.tile.h;
          const src = coverRect(mip.width, mip.height, tw, th);
          c.globalAlpha = 1;
          c.drawImage(
            mip.source,
            src.sx,
            src.sy,
            src.sw,
            src.sh,
            st.tile.x - tw / 2,
            st.tile.y - th / 2,
            tw,
            th,
          );
        }
      } else if (swap < 1) {
        c.fillStyle = '#1b1f27';
        c.fillRect(x, y, w, h);
      }
      // After the swap: the cell's own image, whole.
      const own = images?.get(cell.beatId);
      if (swap > 0 && own) {
        const mip = pickMip(own, onScreen, o.quality);
        if (mip) {
          const src = coverRect(mip.width, mip.height, w, h);
          c.globalAlpha = swap;
          c.drawImage(mip.source, src.sx, src.sy, src.sw, src.sh, x, y, w, h);
        }
      }
      c.restore();
    }
  });
}
