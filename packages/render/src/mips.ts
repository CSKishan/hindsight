import type { ImageAsset, MipLevel } from './types.ts';

/**
 * Mip choice (SPEC §11 item 5): the smallest level at least 1.25× the on-screen width. The
 * full-size level is used at final quality only. When no level is wide enough, the largest
 * allowed one is used.
 */
export function pickMip(
  asset: ImageAsset,
  onScreenWidth: number,
  quality: 'preview' | 'final',
): MipLevel | undefined {
  let levels = asset.levels.filter((l) => quality === 'final' || !l.full);
  if (!levels.length) levels = asset.levels;
  const sorted = [...levels].sort((a, b) => a.width - b.width);
  return sorted.find((l) => l.width >= 1.25 * onScreenWidth) ?? sorted.at(-1);
}

/** Source rectangle that cover-fits an image of sw×sh into a box of aspect dw/dh (centred crop). */
export function coverRect(
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const s = Math.max(dw / sw, dh / sh);
  const cw = dw / s;
  const ch = dh / s;
  return { sx: (sw - cw) / 2, sy: (sh - ch) / 2, sw: cw, sh: ch };
}
