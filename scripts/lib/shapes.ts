/**
 * Generic sample shapes (SPEC §17 M0), defined once as geometric primitives and emitted both
 * as SVG and as an antialiased RGBA PNG (longest side 1024 px, transparent background).
 * Never real company logos (SPEC §20).
 */
export type Prim =
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'poly'; pts: Array<[number, number]> }
  /** Horizontal band between y0 and y1, both offset by amp·sin(2πx/period + phase), over [0, width]. */
  | {
      kind: 'wave';
      y0: number;
      y1: number;
      amp: number;
      period: number;
      phase: number;
      width: number;
    }
  /** Annulus centred at (cx, cy), optionally missing the wedge gapFrom→gapTo (degrees, CCW from +x, y up). */
  | { kind: 'ring'; cx: number; cy: number; r0: number; r1: number; gap?: [number, number] }
  /** Pie slice from angle `from` to `to` (degrees, CCW from +x, y up; to − from < 180). */
  | { kind: 'sector'; cx: number; cy: number; r: number; from: number; to: number };

export interface Layer {
  colour: string;
  prims: Prim[];
}

export interface Shape {
  name: string;
  title: string;
  width: number;
  height: number;
  layers: Layer[];
}

function insidePoly(pts: Array<[number, number]>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] as [number, number];
    const [xj, yj] = pts[j] as [number, number];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function insidePrim(p: Prim, x: number, y: number): boolean {
  switch (p.kind) {
    case 'rect':
      return x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h;
    case 'poly':
      return insidePoly(p.pts, x, y);
    case 'wave': {
      if (x < 0 || x > p.width) return false;
      const dy = p.amp * Math.sin((2 * Math.PI * x) / p.period + p.phase);
      return y >= p.y0 + dy && y < p.y1 + dy;
    }
    case 'sector': {
      const dx = x - p.cx;
      const dy = y - p.cy;
      if (Math.hypot(dx, dy) > p.r) return false;
      const th = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
      const from = ((p.from % 360) + 360) % 360;
      const span = p.to - p.from;
      return (th - from + 360) % 360 <= span;
    }
    case 'ring': {
      const dx = x - p.cx;
      const dy = y - p.cy;
      const r = Math.hypot(dx, dy);
      if (r < p.r0 || r > p.r1) return false;
      if (!p.gap) return true;
      const th = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
      return !(th > p.gap[0] && th < p.gap[1]);
    }
  }
}

const f = (n: number) => String(Math.round(n * 100) / 100);

function primToSvg(p: Prim): string {
  switch (p.kind) {
    case 'rect':
      return `<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}"/>`;
    case 'poly':
      return `<polygon points="${p.pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}"/>`;
    case 'wave':
      return primToSvg(waveToPoly(p));
    case 'sector': {
      const at = (deg: number) => {
        const a = (deg * Math.PI) / 180;
        return `${f(p.cx + p.r * Math.cos(a))} ${f(p.cy - p.r * Math.sin(a))}`;
      };
      return `<path d="M${f(p.cx)} ${f(p.cy)}L${at(p.from)}A${f(p.r)} ${f(p.r)} 0 0 0 ${at(p.to)}Z"/>`;
    }
    case 'ring': {
      const pt = (r: number, deg: number) => {
        const a = (deg * Math.PI) / 180;
        return `${f(p.cx + r * Math.cos(a))} ${f(p.cy - r * Math.sin(a))}`;
      };
      if (!p.gap) {
        // Two half-arcs per circle; even-odd fill punches the hole.
        const circle = (r: number) =>
          `M${f(p.cx + r)} ${f(p.cy)}A${f(r)} ${f(r)} 0 1 0 ${f(p.cx - r)} ${f(p.cy)}A${f(r)} ${f(r)} 0 1 0 ${f(p.cx + r)} ${f(p.cy)}Z`;
        return `<path fill-rule="evenodd" d="${circle(p.r1)}${circle(p.r0)}"/>`;
      }
      const [g0, g1] = p.gap;
      const large = (360 - (g1 - g0)) % 360 > 180 ? 1 : 0;
      // Outer arc from g1 round (CCW on screen) to g0, then the inner arc back.
      return `<path d="M${pt(p.r1, g1)}A${f(p.r1)} ${f(p.r1)} 0 ${large} 0 ${pt(p.r1, g0)}L${pt(p.r0, g0)}A${f(p.r0)} ${f(p.r0)} 0 ${large} 1 ${pt(p.r0, g1)}Z"/>`;
    }
  }
}

export function shapeToSvg(s: Shape): string {
  const body = s.layers
    .map(
      (l) =>
        `  <g fill="${l.colour}">\n${l.prims.map((p) => `    ${primToSvg(p)}`).join('\n')}\n  </g>`,
    )
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.width}" height="${s.height}" viewBox="0 0 ${s.width} ${s.height}">\n  <title>${s.title}</title>\n${body}\n</svg>\n`;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Rasterises with 4×4 supersampling. The topmost covering layer wins per sample. */
export function rasterise(s: Shape): Uint8Array {
  const SS = 4;
  const out = new Uint8Array(s.width * s.height * 4);
  const colours = s.layers.map((l) => hexToRgb(l.colour));
  for (let py = 0; py < s.height; py++) {
    for (let px = 0; px < s.width; px++) {
      let covered = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = px + (sx + 0.5) / SS;
          const y = py + (sy + 0.5) / SS;
          for (let li = s.layers.length - 1; li >= 0; li--) {
            const layer = s.layers[li] as Layer;
            if (layer.prims.some((p) => insidePrim(p, x, y))) {
              const c = colours[li] as [number, number, number];
              covered++;
              r += c[0];
              g += c[1];
              b += c[2];
              break;
            }
          }
        }
      }
      if (covered) {
        const o = (py * s.width + px) * 4;
        out[o] = Math.round(r / covered);
        out[o + 1] = Math.round(g / covered);
        out[o + 2] = Math.round(b / covered);
        out[o + 3] = Math.round((covered / (SS * SS)) * 255);
      }
    }
  }
  return out;
}

function starPoints(cx: number, cy: number, R: number, r: number, n = 5): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const rad = i % 2 === 0 ? R : r;
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
  }
  return pts;
}

function waveToPoly(p: Extract<Prim, { kind: 'wave' }>): Prim {
  const top: Array<[number, number]> = [];
  const bottom: Array<[number, number]> = [];
  const steps = 256;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * p.width;
    const dy = p.amp * Math.sin((2 * Math.PI * x) / p.period + p.phase);
    top.push([x, p.y0 + dy]);
    bottom.push([x, p.y1 + dy]);
  }
  return { kind: 'poly', pts: [...top, ...bottom.reverse()] };
}

/** Mid-century palette (burnt orange, mustard, teal, navy), matching samples/style-blocks. */
const QUADRANT_COLOURS = ['#d9622b', '#e3a92b', '#2a8c82', '#2d3a5c'];

export const SHAPES: Shape[] = [
  {
    name: 'ring-gap-bar',
    title: 'Ring with a gap and a bar',
    width: 1024,
    height: 1024,
    layers: [
      {
        // Neutral ink, so the sample never reads as anyone's brand mark (SPEC §20).
        colour: '#151a22',
        prims: [
          { kind: 'ring', cx: 512, cy: 512, r0: 290, r1: 440, gap: [0, 40] },
          { kind: 'rect', x: 512, y: 478, w: 436, h: 93 },
        ],
      },
    ],
  },
  {
    name: 'quadrants',
    title: 'Four quadrants of a disc',
    width: 1024,
    height: 1024,
    layers: QUADRANT_COLOURS.map((colour, i) => {
      const mid = ((i * 90 + 45) * Math.PI) / 180;
      return {
        colour,
        prims: [
          {
            kind: 'sector' as const,
            cx: 512 + 14 * Math.cos(mid),
            cy: 512 - 14 * Math.sin(mid),
            r: 450,
            from: i * 90,
            to: i * 90 + 90,
          },
        ],
      };
    }),
  },
  {
    name: 'star',
    title: 'Five-pointed star',
    width: 1024,
    height: 1024,
    layers: [{ colour: '#f0b429', prims: [{ kind: 'poly', pts: starPoints(512, 540, 480, 195) }] }],
  },
  {
    name: 'bold-h',
    title: 'Bold letter H',
    width: 1024,
    height: 1024,
    layers: [
      {
        colour: '#151a22',
        prims: [
          { kind: 'rect', x: 132, y: 72, w: 240, h: 880 },
          { kind: 'rect', x: 652, y: 72, w: 240, h: 880 },
          { kind: 'rect', x: 372, y: 412, w: 280, h: 200 },
        ],
      },
    ],
  },
  {
    name: 'wave',
    title: 'Two-colour wave',
    width: 1024,
    height: 512,
    layers: [
      {
        colour: '#3b7de0',
        prims: [{ kind: 'wave', y0: 96, y1: 236, amp: 56, period: 512, phase: 0, width: 1024 }],
      },
      {
        colour: '#2fa36b',
        prims: [{ kind: 'wave', y0: 260, y1: 400, amp: 56, period: 512, phase: 0, width: 1024 }],
      },
    ],
  },
  {
    name: 'hairline-ring',
    title: 'Hairline ring (should trigger the legibility warning)',
    width: 1024,
    height: 1024,
    layers: [{ colour: '#151a22', prims: [{ kind: 'ring', cx: 512, cy: 512, r0: 434, r1: 440 }] }],
  },
];
