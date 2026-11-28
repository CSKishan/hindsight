/**
 * The logo as the renderer paints it for the Uniform reveal: every inside pixel in its palette
 * colour, outside transparent, in board units (one pixel per board unit, like the mask). Using
 * the palette rather than the raw pixels keeps the colours flat and exact, without anti-aliasing
 * fringes from the source file.
 */
import type { PaletteEntry } from '../schema.ts';
import type { LogoMask } from './mask.ts';
import { OUTSIDE } from './palette.ts';

export interface LogoArt {
  width: number;
  height: number;
  /** RGBA, row-major. */
  data: Uint8ClampedArray;
}

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function buildLogoArt(
  mask: LogoMask,
  palette: { entries: PaletteEntry[]; index: Uint8Array },
): LogoArt {
  const { width, height, inside } = mask;
  const data = new Uint8ClampedArray(width * height * 4);
  const colours = palette.entries.map((e) => rgb(e.hex));
  const fallback = colours[0] ?? [32, 36, 44];
  for (let i = 0; i < inside.length; i++) {
    if (!inside[i]) continue;
    const k = palette.index[i] as number;
    const c = k !== OUTSIDE ? (colours[k] ?? fallback) : fallback;
    const o = i * 4;
    data[o] = c[0];
    data[o + 1] = c[1];
    data[o + 2] = c[2];
    data[o + 3] = 255;
  }
  return { width, height, data };
}
