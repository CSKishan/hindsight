/**
 * Logo palette (SPEC §8.9 steps 3–4): seeded k-means in Lab on a sample of up to 65,536 inside
 * pixels; k by elbow (2–8) unless fixed; clusters under 3% merge into their nearest neighbour;
 * a per-pixel palette index map for tile colour voting.
 *
 * RNG order (seed): sample draws first (only when there are more than 65,536 inside pixels),
 * then k-means++ seeding for k = 1, 2, … in increasing order.
 */
import { createRng } from '../rng.ts';
import type { PaletteEntry } from '../schema.ts';
import { deltaE2, type Lab, LabCache, rgbHex } from './colour.ts';
import type { LogoMask } from './mask.ts';
import type { RgbaImage } from './raster.ts';

export const SAMPLE_SIZE = 65536;
export const OUTSIDE = 255;

export interface LogoPalette {
  entries: PaletteEntry[];
  /** Per pixel: index into `entries`, or 255 outside the mask. */
  index: Uint8Array;
  /** Lab centroid per entry. */
  labs: Lab[];
  /** The k chosen before small clusters were merged. */
  k: number;
}

export interface PaletteOptions {
  seed: number;
  colourCount?: 'auto' | number;
}

interface Point {
  lab: Lab;
  rgb: [number, number, number];
  w: number;
}

interface KMeans {
  centres: Lab[];
  assign: Int32Array;
  sse: number;
}

function kmeans(points: Point[], k: number, rng: () => number): KMeans {
  const total = points.reduce((s, p) => s + p.w, 0);
  const centres: Lab[] = [];
  // k-means++ seeding (weighted).
  let r = rng() * total;
  let first = points[points.length - 1] as Point;
  for (const p of points) {
    r -= p.w;
    if (r <= 0) {
      first = p;
      break;
    }
  }
  centres.push([...first.lab] as Lab);
  const d2 = points.map((p) => deltaE2(p.lab, first.lab));
  while (centres.length < k) {
    const sum = points.reduce((s, p, i) => s + p.w * (d2[i] as number), 0);
    if (sum <= 1e-9) break; // fewer distinct colours than k
    let t = rng() * sum;
    let pick = points[points.length - 1] as Point;
    for (let i = 0; i < points.length; i++) {
      t -= (points[i] as Point).w * (d2[i] as number);
      if (t <= 0) {
        pick = points[i] as Point;
        break;
      }
    }
    centres.push([...pick.lab] as Lab);
    points.forEach((p, i) => {
      d2[i] = Math.min(d2[i] as number, deltaE2(p.lab, pick.lab));
    });
  }
  const assign = new Int32Array(points.length).fill(-1);
  for (let iter = 0; iter < 60; iter++) {
    let changed = false;
    points.forEach((p, i) => {
      let best = 0;
      let bd = Infinity;
      centres.forEach((c, j) => {
        const d = deltaE2(p.lab, c);
        if (d < bd) {
          bd = d;
          best = j;
        }
      });
      if (assign[i] !== best) {
        assign[i] = best;
        changed = true;
      }
    });
    const sums = centres.map(() => [0, 0, 0, 0]);
    points.forEach((p, i) => {
      const s = sums[assign[i] as number] as number[];
      s[0] = (s[0] as number) + p.lab[0] * p.w;
      s[1] = (s[1] as number) + p.lab[1] * p.w;
      s[2] = (s[2] as number) + p.lab[2] * p.w;
      s[3] = (s[3] as number) + p.w;
    });
    sums.forEach((s, j) => {
      if ((s[3] as number) > 0)
        centres[j] = [
          (s[0] as number) / (s[3] as number),
          (s[1] as number) / (s[3] as number),
          (s[2] as number) / (s[3] as number),
        ];
    });
    if (!changed) break;
  }
  let sse = 0;
  points.forEach((p, i) => {
    sse += p.w * deltaE2(p.lab, centres[assign[i] as number] as Lab);
  });
  return { centres, assign, sse };
}

/** Elbow choice of k in 2–8; 1 when the logo is effectively a single colour (rms ΔE < 5). */
export function chooseK(sse: number[], totalWeight: number): number {
  const s1 = sse[1] as number;
  if (s1 / totalWeight < 25) return 1;
  for (let k = 2; k <= 8; k++) {
    const sk = sse[k] as number;
    const next = sse[k + 1];
    if (sk / s1 < 0.04) return k;
    if (next !== undefined && (sk - next) / s1 < 0.02) return k;
  }
  return 8;
}

export function buildPalette(image: RgbaImage, mask: LogoMask, opts: PaletteOptions): LogoPalette {
  const rng = createRng(opts.seed);
  const { data } = image;
  const n = mask.width * mask.height;
  const insideIdx: number[] = [];
  for (let i = 0; i < n; i++) if (mask.inside[i]) insideIdx.push(i);

  // Sample, then compress to unique colours with weights.
  const sample: number[] =
    insideIdx.length <= SAMPLE_SIZE
      ? insideIdx
      : Array.from(
          { length: SAMPLE_SIZE },
          () => insideIdx[rng.int(0, insideIdx.length - 1)] as number,
        );
  const cache = new LabCache();
  const unique = new Map<number, Point>();
  for (const i of sample) {
    const o = i * 4;
    const r = data[o] as number;
    const g = data[o + 1] as number;
    const b = data[o + 2] as number;
    const key = (r << 16) | (g << 8) | b;
    const p = unique.get(key);
    if (p) p.w++;
    else unique.set(key, { lab: cache.get(r, g, b), rgb: [r, g, b], w: 1 });
  }
  const points = [...unique.entries()].sort((a, b) => a[0] - b[0]).map(([, p]) => p);
  const total = sample.length;

  let chosen: KMeans;
  let k: number;
  if (opts.colourCount !== undefined && opts.colourCount !== 'auto') {
    k = Math.max(1, Math.min(8, Math.round(opts.colourCount)));
    chosen = kmeans(points, k, rng.next);
  } else {
    const runs: KMeans[] = [];
    const sse: number[] = [];
    for (let kk = 1; kk <= 9; kk++) {
      const run = kmeans(points, kk, rng.next);
      runs[kk] = run;
      sse[kk] = run.sse;
    }
    k = chooseK(sse, total);
    chosen = runs[k] as KMeans;
  }

  // Cluster weights and mean RGB.
  let clusters = chosen.centres.map((lab, j) => {
    let w = 0;
    const rgb = [0, 0, 0];
    points.forEach((p, i) => {
      if (chosen.assign[i] !== j) return;
      w += p.w;
      rgb[0] = (rgb[0] as number) + p.rgb[0] * p.w;
      rgb[1] = (rgb[1] as number) + p.rgb[1] * p.w;
      rgb[2] = (rgb[2] as number) + p.rgb[2] * p.w;
    });
    return { lab, w, rgb };
  });
  clusters = clusters.filter((c) => c.w > 0);

  // Merge clusters under 3% into their nearest neighbour, smallest first.
  for (;;) {
    if (clusters.length < 2) break;
    const smallest = clusters.reduce((m, c) => (c.w < m.w ? c : m));
    if (smallest.w / total >= 0.03) break;
    const others = clusters.filter((c) => c !== smallest);
    const near = others.reduce((m, c) =>
      deltaE2(c.lab, smallest.lab) < deltaE2(m.lab, smallest.lab) ? c : m,
    );
    const w = near.w + smallest.w;
    near.lab = [0, 1, 2].map(
      (d) => ((near.lab[d] as number) * near.w + (smallest.lab[d] as number) * smallest.w) / w,
    ) as Lab;
    near.rgb = near.rgb.map((v, d) => v + (smallest.rgb[d] as number));
    near.w = w;
    clusters = others;
  }
  clusters.sort((a, b) => b.w - a.w);

  // Per-pixel index map (nearest centroid, cached per colour).
  const index = new Uint8Array(n).fill(OUTSIDE);
  const byColour = new Map<number, number>();
  const counts = new Array<number>(clusters.length).fill(0);
  for (const i of insideIdx) {
    const o = i * 4;
    const key =
      ((data[o] as number) << 16) | ((data[o + 1] as number) << 8) | (data[o + 2] as number);
    let j = byColour.get(key);
    if (j === undefined) {
      const lab = cache.get(data[o] as number, data[o + 1] as number, data[o + 2] as number);
      j = 0;
      let bd = Infinity;
      clusters.forEach((c, q) => {
        const d = deltaE2(lab, c.lab);
        if (d < bd) {
          bd = d;
          j = q;
        }
      });
      byColour.set(key, j);
    }
    index[i] = j;
    counts[j] = (counts[j] as number) + 1;
  }

  const entries: PaletteEntry[] = clusters.map((c, j) => ({
    id: `c${j + 1}`,
    hex: rgbHex(...(c.rgb.map((v) => Math.round(v / c.w)) as [number, number, number])),
    share: Math.round(((counts[j] as number) / insideIdx.length) * 10000) / 10000,
  }));
  return { entries, index, labs: clusters.map((c) => c.lab), k };
}
