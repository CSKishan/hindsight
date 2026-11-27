/**
 * RGBA rasters without the DOM. The Studio rasterises SVG/PNG/WebP through a canvas and passes the
 * pixels in; core normalises them so the longest side is exactly 1024 px (SPEC §8.9), which makes
 * 1 board unit = 1 mask pixel.
 */
export interface RgbaImage {
  width: number;
  height: number;
  /** Row-major RGBA, unpremultiplied, 4 bytes per pixel. */
  data: Uint8Array | Uint8ClampedArray;
}

export const MASK_SIZE = 1024;

/** Scales so the longest side is `size`: area-averaging when shrinking, bilinear when enlarging. Alpha-weighted. */
export function resizeLongest(img: RgbaImage, size = MASK_SIZE): RgbaImage {
  const scale = size / Math.max(img.width, img.height);
  if (scale === 1) return img;
  const W = Math.max(1, Math.round(img.width * scale));
  const H = Math.max(1, Math.round(img.height * scale));
  const out = new Uint8Array(W * H * 4);
  const src = img.data;
  const sw = img.width;
  const sh = img.height;
  const px = (x: number, y: number) =>
    (Math.min(sh - 1, Math.max(0, y)) * sw + Math.min(sw - 1, Math.max(0, x))) * 4;

  if (scale < 1) {
    const inv = 1 / scale;
    for (let y = 0; y < H; y++) {
      const y0 = y * inv;
      const y1 = Math.min(sh, (y + 1) * inv);
      for (let x = 0; x < W; x++) {
        const x0 = x * inv;
        const x1 = Math.min(sw, (x + 1) * inv);
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let wsum = 0;
        for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy++) {
          const wy = Math.min(sy + 1, y1) - Math.max(sy, y0);
          for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx++) {
            const wx = Math.min(sx + 1, x1) - Math.max(sx, x0);
            const w = wx * wy;
            const o = px(sx, sy);
            const al = (src[o + 3] as number) * w;
            r += (src[o] as number) * al;
            g += (src[o + 1] as number) * al;
            b += (src[o + 2] as number) * al;
            a += al;
            wsum += w;
          }
        }
        const o = (y * W + x) * 4;
        if (a > 0) {
          out[o] = Math.round(r / a);
          out[o + 1] = Math.round(g / a);
          out[o + 2] = Math.round(b / a);
        }
        out[o + 3] = Math.round(a / wsum);
      }
    }
  } else {
    for (let y = 0; y < H; y++) {
      const fy = (y + 0.5) / scale - 0.5;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = (x + 0.5) / scale - 0.5;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (const [dx, dy, w] of [
          [0, 0, (1 - tx) * (1 - ty)],
          [1, 0, tx * (1 - ty)],
          [0, 1, (1 - tx) * ty],
          [1, 1, tx * ty],
        ] as const) {
          const o = px(x0 + dx, y0 + dy);
          const al = (src[o + 3] as number) * w;
          r += (src[o] as number) * al;
          g += (src[o + 1] as number) * al;
          b += (src[o + 2] as number) * al;
          a += al;
        }
        const o = (y * W + x) * 4;
        if (a > 0) {
          out[o] = Math.round(r / a);
          out[o + 1] = Math.round(g / a);
          out[o + 2] = Math.round(b / a);
        }
        out[o + 3] = Math.round(a);
      }
    }
  }
  return { width: W, height: H, data: out };
}
