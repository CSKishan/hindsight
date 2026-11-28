/**
 * A video thumbnail: the finished reveal (the logo made of the video's own scenes), framed to one
 * side so there's room for a title, or centred with the title underneath.
 */
import { renderFrame } from './frame.ts';
import type { Assets, Derived, RenderContext, RenderProject } from './types.ts';
import { fontStack, wrapText } from './util.ts';

export type ThumbnailLayout = 'left' | 'right' | 'center';

export interface ThumbnailOptions {
  width: number;
  height: number;
  /** Where the logo sits; the title takes the other side ('center': below). */
  layout: ThumbnailLayout;
  title?: string;
  /** Defaults: the wordmark's font, weight and colour. */
  font?: string;
  weight?: number;
  colour?: string;
}

export function renderThumbnail(
  ctx: RenderContext,
  project: RenderProject,
  derived: Derived,
  assets: Assets,
  o: ThumbnailOptions,
): void {
  const { bounds } = derived.layout;
  const W = o.width;
  const H = o.height;
  const aspect = W / H;
  const t = derived.timeline.duration;
  const boardW = bounds.maxX - bounds.minX;
  const boardH = bounds.maxY - bounds.minY;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const title = o.title?.trim() ?? '';
  // The logo's share of the frame: about half the width beside a title, more on its own.
  const side = o.layout !== 'center';
  const widthShare = side ? 0.48 : 0.78;
  const heightShare = side ? 0.8 : title ? 0.62 : 0.8;
  const camW = Math.max(boardW / widthShare, (boardH * aspect) / heightShare);
  let x = cx;
  let y = cy;
  if (o.layout === 'left') x = cx + camW * 0.2;
  if (o.layout === 'right') x = cx - camW * 0.2;
  if (o.layout === 'center' && title) y = cy + (camW / aspect) * 0.12;
  renderFrame(ctx, project, derived, assets, t, {
    width: W,
    height: H,
    quality: 'final',
    subtitles: false,
    wordmark: false,
    camera: { x, y, w: camW },
  });
  if (!title) return;

  const r = project.settings.reveal;
  const family = o.font ?? r.wordmarkFont;
  const weight = o.weight ?? r.wordmarkWeight;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = o.colour ?? r.wordmarkColour;
  ctx.textBaseline = 'middle';
  const boxW = side ? W * 0.38 : W * 0.86;
  const boxH = side ? H * 0.74 : H * 0.24;
  const boxX = o.layout === 'left' ? W * 0.57 : o.layout === 'right' ? W * 0.05 : W * 0.07;
  const boxY = side ? (H - boxH) / 2 : H * 0.72;
  ctx.textAlign = o.layout === 'center' ? 'center' : 'left';
  // Largest size (from 16% of the height down) at which the title fits: 4 lines beside the logo,
  // 2 below it.
  let size = H * 0.16;
  let lines: string[] = [];
  for (; size > H * 0.04; size *= 0.94) {
    ctx.font = `${weight} ${size}px ${fontStack(family)}`;
    lines = wrapText(ctx, title, boxW);
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (lines.length <= (side ? 4 : 2) && lines.length * size * 1.08 <= boxH && widest <= boxW)
      break;
  }
  const lh = size * 1.08;
  const top = boxY + boxH / 2 - ((lines.length - 1) * lh) / 2;
  const x0 = o.layout === 'center' ? W / 2 : boxX;
  lines.forEach((line, i) => ctx.fillText(line, x0, top + i * lh));
  ctx.restore();
}
