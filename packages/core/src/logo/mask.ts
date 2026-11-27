/**
 * Logo → mask (SPEC §8.9 steps 1–2).
 *  - Meaningful alpha (more than 2% of pixels with alpha < 250): inside when alpha ≥ 128.
 *  - Otherwise: background = median border colour (or the user's choice); inside when the Lab
 *    distance from it exceeds 12.
 *  - Specks smaller than 0.1% of the image area are removed (4-connected components).
 */
import { deltaE, hexRgb, LabCache, rgbHex, rgbToLab } from './colour.ts';
import { MASK_SIZE, resizeLongest, type RgbaImage } from './raster.ts';

export interface LogoMask {
  width: number;
  height: number;
  /** 1 = inside, 0 = outside; row-major. */
  inside: Uint8Array;
  /** Number of inside pixels. */
  area: number;
  /** Inclusive pixel bounds of the inside pixels. */
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  mode: 'alpha' | 'background';
  backgroundHex?: string;
  removedSpecks: number;
}

export interface MaskOptions {
  /** Force the background colour (background mode). */
  backgroundHex?: string;
  /** Lab ΔE threshold for background mode. */
  threshold?: number;
}

export class LogoError extends Error {}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
}

export function borderMedian(img: RgbaImage): [number, number, number] {
  const { width: W, height: H, data } = img;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const add = (x: number, y: number) => {
    const o = (y * W + x) * 4;
    rs.push(data[o] as number);
    gs.push(data[o + 1] as number);
    bs.push(data[o + 2] as number);
  };
  for (let x = 0; x < W; x++) {
    add(x, 0);
    add(x, H - 1);
  }
  for (let y = 1; y < H - 1; y++) {
    add(0, y);
    add(W - 1, y);
  }
  return [median(rs), median(gs), median(bs)];
}

/** Removes 4-connected components smaller than `minSize`; returns how many were removed. */
export function removeSpecks(inside: Uint8Array, W: number, H: number, minSize: number): number {
  const label = new Int32Array(W * H);
  const stack = new Int32Array(W * H);
  let removed = 0;
  let next = 1;
  for (let start = 0; start < W * H; start++) {
    if (!inside[start] || label[start]) continue;
    const id = next++;
    let sp = 0;
    let size = 0;
    stack[sp++] = start;
    label[start] = id;
    const members: number[] = [];
    while (sp) {
      const p = stack[--sp] as number;
      size++;
      if (members.length < minSize) members.push(p);
      const x = p % W;
      const y = (p - x) / W;
      const visit = (q: number) => {
        if (inside[q] && !label[q]) {
          label[q] = id;
          stack[sp++] = q;
        }
      };
      if (x > 0) visit(p - 1);
      if (x < W - 1) visit(p + 1);
      if (y > 0) visit(p - W);
      if (y < H - 1) visit(p + W);
    }
    if (size < minSize) {
      for (const p of members) inside[p] = 0;
      removed++;
    }
  }
  return removed;
}

/** Normalises the image to 1024 px and builds the mask. Returns the resized image too (for the palette). */
export function buildMask(
  source: RgbaImage,
  opts: MaskOptions = {},
): { mask: LogoMask; image: RgbaImage } {
  if (!source.width || !source.height) throw new LogoError('The logo image is empty.');
  const image = resizeLongest(source, MASK_SIZE);
  const { width: W, height: H, data } = image;
  const n = W * H;
  const inside = new Uint8Array(n);

  let translucent = 0;
  for (let i = 0; i < n; i++) if ((data[i * 4 + 3] as number) < 250) translucent++;
  const useAlpha = !opts.backgroundHex && translucent > 0.02 * n;

  let backgroundHex: string | undefined;
  if (useAlpha) {
    for (let i = 0; i < n; i++) inside[i] = (data[i * 4 + 3] as number) >= 128 ? 1 : 0;
  } else {
    const bg = opts.backgroundHex ? hexRgb(opts.backgroundHex) : borderMedian(image);
    backgroundHex = rgbHex(...bg);
    const bgLab = rgbToLab(...bg);
    const threshold = opts.threshold ?? 12;
    const cache = new LabCache();
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if ((data[o + 3] as number) < 128) continue;
      inside[i] =
        deltaE(cache.get(data[o] as number, data[o + 1] as number, data[o + 2] as number), bgLab) >
        threshold
          ? 1
          : 0;
    }
  }

  const removedSpecks = removeSpecks(inside, W, H, Math.ceil(0.001 * n));
  let area = 0;
  let minX = W;
  let minY = H;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!inside[y * W + x]) continue;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!area) {
    throw new LogoError(
      useAlpha
        ? 'The logo has no visible pixels.'
        : "Couldn't separate the logo from its background. Pick the background colour, or upload a PNG with transparency.",
    );
  }
  const mask: LogoMask = {
    width: W,
    height: H,
    inside,
    area,
    bbox: { minX, minY, maxX, maxY },
    mode: useAlpha ? 'alpha' : 'background',
    removedSpecks,
  };
  if (backgroundHex) mask.backgroundHex = backgroundHex;
  return { mask, image };
}
