/**
 * The Uniform reveal: as the camera pulls back, the tiles are cut to the logo's exact outline and
 * tinted with its exact colours, over the logo itself (which fills the gaps between tiles). So the
 * last frame reads as the real mark, straight edges and colour boundaries included, whatever the
 * tile count. Needs OffscreenCanvas (browsers and workers); without it the Free reveal is drawn.
 */
import type { LogoArt } from '@hindsight/core';
import type { RenderContext } from './types.ts';

type Canvas2D = OffscreenCanvasRenderingContext2D;

const artCache = new WeakMap<LogoArt, OffscreenCanvas | null>();

export const canComposite = () =>
  typeof OffscreenCanvas === 'function' && typeof ImageData === 'function';

/** The logo art as a canvas (cached per art object). */
export function logoCanvas(art: LogoArt): OffscreenCanvas | null {
  if (artCache.has(art)) return artCache.get(art) ?? null;
  let out: OffscreenCanvas | null = null;
  if (canComposite()) {
    out = new OffscreenCanvas(art.width, art.height);
    const c = out.getContext('2d');
    if (c)
      c.putImageData(new ImageData(new Uint8ClampedArray(art.data), art.width, art.height), 0, 0);
    else out = null;
  }
  artCache.set(art, out);
  return out;
}

const layers: Array<OffscreenCanvas | null> = [null, null];

function layer(i: number, w: number, h: number): Canvas2D | null {
  let c = layers[i] ?? null;
  if (!c) {
    c = new OffscreenCanvas(w, h);
    layers[i] = c;
  } else if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c.getContext('2d');
}

export interface BoardTransform {
  W: number;
  H: number;
  z: number;
  x: number;
  y: number;
}

function toBoard(c: Canvas2D | RenderContext, t: BoardTransform) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.translate(t.W / 2, t.H / 2);
  c.scale(t.z, t.z);
  c.translate(-t.x, -t.y);
}

/**
 * Draws the tiles (via `drawTiles`, in board units, without their own wash) cut to the logo and
 * tinted with it. `reveal` 0–1 is how far the cut has come in; `wash` 0–1 is the tint.
 * Returns false (nothing drawn) when compositing isn't available.
 */
export function drawUniform(
  ctx: RenderContext,
  art: LogoArt,
  t: BoardTransform,
  reveal: number,
  wash: number,
  drawTiles: (c: RenderContext) => void,
): boolean {
  const logo = logoCanvas(art);
  if (!logo) return false;
  const tiles = layer(0, t.W, t.H);
  const mask = layer(1, t.W, t.H);
  if (!tiles || !mask) return false;
  const r = Math.max(0, Math.min(1, reveal));

  // The logo itself, under the tiles, appearing with the reveal.
  ctx.save();
  toBoard(ctx, t);
  ctx.globalAlpha = r;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(logo, 0, 0);
  ctx.restore();

  // The tiles on their own layer.
  tiles.setTransform(1, 0, 0, 1, 0, 0);
  tiles.globalCompositeOperation = 'source-over';
  tiles.globalAlpha = 1;
  tiles.clearRect(0, 0, t.W, t.H);
  toBoard(tiles, t);
  drawTiles(tiles);

  // Mask: everything at (1 − r), the logo at 1, so the cut comes in with the reveal.
  mask.setTransform(1, 0, 0, 1, 0, 0);
  mask.globalCompositeOperation = 'source-over';
  mask.globalAlpha = 1;
  mask.clearRect(0, 0, t.W, t.H);
  if (r < 1) {
    mask.fillStyle = `rgba(255,255,255,${1 - r})`;
    mask.fillRect(0, 0, t.W, t.H);
  }
  toBoard(mask, t);
  mask.globalCompositeOperation = 'lighter';
  mask.globalAlpha = r;
  mask.imageSmoothingEnabled = true;
  mask.imageSmoothingQuality = 'high';
  mask.drawImage(logo, 0, 0);

  tiles.setTransform(1, 0, 0, 1, 0, 0);
  tiles.globalAlpha = 1;
  tiles.globalCompositeOperation = 'destination-in';
  tiles.drawImage(mask.canvas, 0, 0);

  // The tint, in the logo's own colours, only where tiles remain.
  if (wash > 0) {
    toBoard(tiles, t);
    tiles.globalCompositeOperation = 'source-atop';
    tiles.globalAlpha = Math.min(1, wash);
    tiles.imageSmoothingEnabled = true;
    tiles.imageSmoothingQuality = 'high';
    tiles.drawImage(logo, 0, 0);
  }
  tiles.globalCompositeOperation = 'source-over';
  tiles.globalAlpha = 1;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(tiles.canvas, 0, 0);
  ctx.restore();
  return true;
}
