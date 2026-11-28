import type { RenderContext } from './types.ts';

export const INK = '#1b2330';

/** Mockup tile width in board units; placeholder drawing is designed at this scale. */
export const MOCKUP_TILE_W = 160;

export function hexToRgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(4)})`;
}

export type Rgb = [number, number, number];

/** `top` composited at opacity `a` over opaque `base` (hex or RGB triples). */
export function mix(base: string | Rgb, top: string | Rgb, a: number): Rgb {
  const k = Math.max(0, Math.min(1, a));
  const p = typeof base === 'string' ? hexToRgbCached(base) : base;
  const q = typeof top === 'string' ? hexToRgbCached(top) : top;
  return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
}

export const rgbCss = (c: Rgb) =>
  `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

const rgbCache = new Map<string, Rgb>();
function hexToRgbCached(hex: string): Rgb {
  let v = rgbCache.get(hex);
  if (!v) {
    v = hexToRgb(hex);
    rgbCache.set(hex, v);
  }
  return v;
}

/** Rounded-rectangle path (arcTo, as in the mockup; works on every canvas). */
export function roundRect(
  c: RenderContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

/** Greedy word wrap with measureText. A word longer than the line is kept whole. */
export function wrapText(c: RenderContext, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (line && c.measureText(t).width > maxW) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

/** The first `n` characters, cut at a word boundary where possible, with an ellipsis when cut. */
export function truncate(text: string, n: number): string {
  if (text.length <= n) return text;
  const cut = text.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, '') + '…';
}

export const fontStack = (family: string, fallback: 'sans-serif' | 'monospace' = 'sans-serif') =>
  `"${family}", ${fallback}`;
