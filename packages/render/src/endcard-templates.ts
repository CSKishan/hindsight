/**
 * End-card templates: one "To be continued…" design per built-in image style (see IMAGE_STYLES in
 * @hindsight/core), so the card looks like it belongs to the pictures. A custom style gets noir,
 * the original red brush arrow.
 *
 * Every template draws around the origin: the lettering is centred on (0, 0), and `extent` says how
 * far the design reaches past the text (in units of the font size), so the caller can place the
 * card in the centre or tuck it into a corner. Templates use only the bundled fonts and plain
 * Canvas 2D paths (no gradients or filters), so the Studio, the export worker and the Node test
 * context all draw them the same way. Noise is a fixed hash, never Math.random.
 */
import type { RenderContext } from './types.ts';
import { roundRect } from './util.ts';

export interface CardParams {
  text: string;
  /** Font size in pixels. */
  size: number;
  /** Width of the lettering at `size`. */
  tw: number;
  /** Seconds since the card came in. */
  dt: number;
  colour: string;
  accent: string;
  /** CSS font string for a size. */
  font: (size: number) => string;
}

export interface EndCardTemplate {
  id: string;
  name: string;
  /** Lettering colour, accent colour and font family (the reveal.endCard* settings override them). */
  colour: string;
  accent: string;
  family: string;
  weight: number;
  italic?: boolean;
  mono?: boolean;
  /** Draw the text in capitals. */
  upper?: boolean;
  /** How far the design reaches past the lettering, in font sizes: left, right, top, bottom. */
  extent: [number, number, number, number];
  draw: (c: RenderContext, p: CardParams) => void;
}

/** Deterministic 0–1 noise. */
export const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const ease = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return 1 - (1 - u) ** 3;
};

const easeBack = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  const k = 1.70158;
  return 1 + (k + 1) * (u - 1) ** 3 + k * (u - 1) ** 2;
};

/** Clip to a left-to-right wipe across [x0, x1]. */
function wipe(c: RenderContext, x0: number, x1: number, h: number, u: number) {
  c.beginPath();
  c.rect(x0, -h, (x1 - x0) * u, 2 * h);
  c.clip();
}

/** The lettering, fading and sliding in from the left after `delay` seconds. */
function letters(
  c: RenderContext,
  p: CardParams,
  o: {
    delay?: number;
    x?: number;
    y?: number;
    stroke?: string;
    lineWidth?: number;
    shadow?: [number, number, string];
    fill?: string;
  } = {},
) {
  const lt = ease((p.dt - (o.delay ?? 0.15)) / 0.4);
  if (lt <= 0) return;
  c.save();
  c.globalAlpha *= lt;
  c.translate((1 - lt) * -p.size * 0.6, 0);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = p.font(p.size);
  const x = o.x ?? 0;
  const y = o.y ?? 0;
  if (o.shadow) {
    c.fillStyle = o.shadow[2];
    c.fillText(p.text, x + o.shadow[0], y + o.shadow[1]);
  }
  if (o.stroke) {
    c.lineJoin = 'round';
    c.lineWidth = o.lineWidth ?? p.size * 0.12;
    c.strokeStyle = o.stroke;
    c.strokeText(p.text, x, y);
  }
  c.fillStyle = o.fill ?? p.colour;
  c.fillText(p.text, x, y);
  c.restore();
}

/** A straight arrow (shaft and triangular head) from x0 to x1 at height 0. */
function arrowPath(c: RenderContext, x0: number, x1: number, shaft: number, head: number) {
  const hx = x1 - head;
  c.beginPath();
  c.moveTo(x0, -shaft / 2);
  c.lineTo(hx, -shaft / 2);
  c.lineTo(hx, -head * 0.6);
  c.lineTo(x1, 0);
  c.lineTo(hx, head * 0.6);
  c.lineTo(hx, shaft / 2);
  c.lineTo(x0, shaft / 2);
  c.closePath();
}

/** A rectangle whose edges wobble a little (torn paper, cut card). */
function roughRect(
  c: RenderContext,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  amp: number,
  seed: number,
) {
  const n = 18;
  c.beginPath();
  for (let i = 0; i <= n; i++)
    c.lineTo(x0 + ((x1 - x0) * i) / n, y0 + (hash(seed + i) - 0.5) * amp);
  for (let i = 1; i <= 4; i++)
    c.lineTo(x1 + (hash(seed + 40 + i) - 0.5) * amp, y0 + ((y1 - y0) * i) / 4);
  for (let i = n; i >= 0; i--)
    c.lineTo(x0 + ((x1 - x0) * i) / n, y1 + (hash(seed + 80 + i) - 0.5) * amp);
  for (let i = 3; i >= 1; i--)
    c.lineTo(x0 + (hash(seed + 120 + i) - 0.5) * amp, y0 + ((y1 - y0) * i) / 4);
  c.closePath();
}

// ------------------------------------------------------------------ the designs

const noir: EndCardTemplate = {
  id: 'noir',
  name: 'Noir brush arrow',
  colour: '#F4EFE6',
  accent: '#C8102E',
  family: 'DM Sans',
  weight: 800,
  italic: true,
  extent: [1.4, 1.75, 1.3, 1.3],
  draw(c, p) {
    const { size, tw, dt } = p;
    c.rotate(-0.075 + 0.006 * Math.sin(dt * 2.2));
    // The arrow: a rough brush band with a head, wiping in from the left.
    const bodyH = size * 1.55;
    const head = bodyH * 0.9;
    const x0 = -tw / 2 - size * 0.7;
    const x1 = tw / 2 + size * 0.3;
    const w = ease(dt / 0.45);
    c.save();
    c.beginPath();
    c.rect(x0 - size, -bodyH, (x1 + head - x0 + 2 * size) * w, bodyH * 2);
    c.clip();
    c.beginPath();
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const x = x0 + ((x1 - x0) * i) / steps;
      const y = -bodyH / 2 + (hash(i) - 0.5) * size * 0.12;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.lineTo(x1, -bodyH / 2 - head * 0.35);
    c.lineTo(x1 + head, 0);
    c.lineTo(x1, bodyH / 2 + head * 0.35);
    for (let i = steps; i >= 0; i--) {
      const x = x0 + ((x1 - x0) * i) / steps;
      const y = bodyH / 2 + (hash(i + 50) - 0.5) * size * 0.12;
      c.lineTo(x, y);
    }
    // A dry-brush tail on the left.
    c.lineTo(x0 - size * 0.5, bodyH * 0.2);
    c.lineTo(x0 - size * 0.15, 0);
    c.lineTo(x0 - size * 0.6, -bodyH * 0.25);
    c.closePath();
    c.fillStyle = p.accent;
    c.shadowColor = 'rgba(0,0,0,0.55)';
    c.shadowBlur = size * 0.4;
    c.shadowOffsetY = size * 0.08;
    c.fill();
    c.restore();

    // The lettering, sliding in just behind the arrow.
    const lt = ease((dt - 0.15) / 0.4);
    if (lt > 0) {
      c.globalAlpha = lt;
      c.translate((1 - lt) * -size * 1.2, 0);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = p.font(size);
      c.lineJoin = 'round';
      c.lineWidth = size * 0.16;
      c.strokeStyle = '#0d0d0f';
      c.strokeText(p.text, -size * 0.15, 0);
      c.fillStyle = p.colour;
      c.fillText(p.text, -size * 0.15, 0);
      // Ink grain over the card.
      c.fillStyle = 'rgba(13,13,15,0.55)';
      for (let i = 0; i < 90; i++) {
        const gx = x0 + hash(i * 3.1) * (x1 + head - x0);
        const gy = (hash(i * 7.7) - 0.5) * bodyH;
        const r = size * (0.008 + 0.02 * hash(i * 1.3));
        c.beginPath();
        c.arc(gx, gy, r, 0, Math.PI * 2);
        c.fill();
      }
    }
  },
};

const documentary: EndCardTemplate = {
  id: 'documentary',
  name: 'Documentary lower third',
  colour: '#FFFFFF',
  accent: '#E2B33C',
  family: 'Inter',
  weight: 600,
  extent: [0.7, 1.5, 0.75, 0.75],
  draw(c, p) {
    const { size: s, tw } = p;
    const x0 = -tw / 2 - 0.7 * s;
    const x1 = tw / 2 + 1.5 * s;
    c.save();
    wipe(c, x0, x1, s, ease(p.dt / 0.4));
    c.fillStyle = 'rgba(10,12,16,0.8)';
    c.fillRect(x0, -0.75 * s, x1 - x0, 1.5 * s);
    c.fillStyle = p.accent;
    c.fillRect(x0, -0.75 * s, 0.14 * s, 1.5 * s);
    // A chevron pointing on.
    c.strokeStyle = p.accent;
    c.lineWidth = 0.13 * s;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const ax = tw / 2 + 0.85 * s;
    c.beginPath();
    c.moveTo(ax - 0.2 * s, -0.3 * s);
    c.lineTo(ax + 0.12 * s, 0);
    c.lineTo(ax - 0.2 * s, 0.3 * s);
    c.stroke();
    c.restore();
    letters(c, p, { x: -0.1 * s });
  },
};

const archival: EndCardTemplate = {
  id: 'archival',
  name: 'Archive tag',
  colour: '#3B2A1A',
  accent: '#8E2A1E',
  family: 'Lora',
  weight: 700,
  extent: [0.75, 1.65, 0.85, 0.85],
  draw(c, p) {
    const { size: s, tw } = p;
    const u = ease(p.dt / 0.45);
    c.globalAlpha *= u;
    c.scale(1.12 - 0.12 * u, 1.12 - 0.12 * u);
    c.rotate(-0.025);
    const x0 = -tw / 2 - 0.75 * s;
    const x1 = tw / 2 + 1.65 * s;
    roughRect(c, x0, -0.85 * s, x1, 0.85 * s, 0.09 * s, 7);
    c.fillStyle = '#E9DCC0';
    c.shadowColor = 'rgba(0,0,0,0.45)';
    c.shadowBlur = 0.3 * s;
    c.shadowOffsetY = 0.06 * s;
    c.fill();
    c.shadowColor = 'rgba(0,0,0,0)';
    // Foxing.
    for (let i = 0; i < 14; i++) {
      c.fillStyle = `rgba(120,80,40,${(0.06 + 0.1 * hash(i * 4.3)).toFixed(3)})`;
      c.beginPath();
      c.arc(
        x0 + hash(i * 2.1) * (x1 - x0),
        (hash(i * 5.9) - 0.5) * 1.5 * s,
        s * (0.04 + 0.12 * hash(i * 9.1)),
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    // A rubber-stamp double rule.
    c.strokeStyle = p.accent;
    c.globalAlpha *= 0.85;
    c.lineWidth = 0.06 * s;
    c.strokeRect(x0 + 0.18 * s, -0.66 * s, x1 - x0 - 0.36 * s, 1.32 * s);
    c.lineWidth = 0.025 * s;
    c.strokeRect(x0 + 0.3 * s, -0.54 * s, x1 - x0 - 0.6 * s, 1.08 * s);
    c.fillStyle = p.accent;
    arrowPath(c, tw / 2 + 0.3 * s, tw / 2 + 1.15 * s, 0.09 * s, 0.38 * s);
    c.fill();
    c.globalAlpha /= 0.85;
    letters(c, p, { x: -0.1 * s, delay: 0.2 });
  },
};

const midCentury: EndCardTemplate = {
  id: 'mid-century',
  name: 'Atomic pill',
  colour: '#FFF4DC',
  accent: '#2E7D78',
  family: 'Montserrat',
  weight: 800,
  extent: [0.8, 1.75, 0.8, 0.8],
  draw(c, p) {
    const { size: s, tw } = p;
    const x0 = -tw / 2 - 0.8 * s;
    const x1 = tw / 2 + 0.9 * s;
    c.save();
    wipe(c, x0 - s, x1 + 2 * s, 2 * s, ease(p.dt / 0.45));
    roundRect(c, x0, -0.7 * s, x1 - x0, 1.4 * s, 0.7 * s);
    c.fillStyle = p.accent;
    c.fill();
    // A thin offset outline, as on a 1950s sign.
    roundRect(c, x0 + 0.12 * s, -0.58 * s, x1 - x0 - 0.24 * s, 1.16 * s, 0.58 * s);
    c.strokeStyle = 'rgba(255,244,220,0.55)';
    c.lineWidth = 0.04 * s;
    c.stroke();
    c.restore();
    // An atomic star at the end, spinning in.
    const st = easeBack((p.dt - 0.2) / 0.45);
    if (st > 0) {
      c.save();
      c.translate(x1 + 0.15 * s, -0.05 * s);
      c.rotate((1 - st) * -1.5);
      c.scale(st, st);
      c.beginPath();
      const pts = 8;
      for (let i = 0; i < pts * 2; i++) {
        const r = (i % 2 ? 0.2 : 0.7) * s;
        const a = (i * Math.PI) / pts;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath();
      c.fillStyle = '#E8A33D';
      c.fill();
      c.restore();
    }
    letters(c, p, { x: -0.1 * s });
  },
};

const editorial: EndCardTemplate = {
  id: 'editorial-vector',
  name: 'Flat editorial card',
  colour: '#14213D',
  accent: '#FF6B4A',
  family: 'Archivo Black',
  weight: 400,
  extent: [0.6, 1.95, 0.75, 0.95],
  draw(c, p) {
    const { size: s, tw } = p;
    const u = ease(p.dt / 0.4);
    c.globalAlpha *= u;
    c.translate(0, (1 - u) * 0.5 * s);
    const x0 = -tw / 2 - 0.6 * s;
    const x1 = tw / 2 + 0.5 * s;
    roundRect(c, x0 + 0.18 * s, -0.57 * s, x1 - x0, 1.5 * s, 0.25 * s);
    c.fillStyle = p.colour;
    c.fill();
    roundRect(c, x0, -0.75 * s, x1 - x0, 1.5 * s, 0.25 * s);
    c.fillStyle = '#FFF8F0';
    c.fill();
    const a = ease((p.dt - 0.15) / 0.4);
    c.fillStyle = p.accent;
    arrowPath(c, x1 - 0.1 * s, x1 + (0.3 + 1.15 * a) * s, 0.36 * s, 0.7 * s);
    c.fill();
    letters(c, p, { x: -0.05 * s });
  },
};

const clay: EndCardTemplate = {
  id: 'clay-diorama',
  name: 'Clay blob',
  colour: '#FFFFFF',
  accent: '#E86A4A',
  family: 'Montserrat',
  weight: 900,
  extent: [0.75, 1.95, 0.95, 1.1],
  draw(c, p) {
    const { size: s, tw } = p;
    const k = easeBack(p.dt / 0.5);
    c.scale(Math.max(0.01, k), Math.max(0.01, k));
    const x0 = -tw / 2 - 0.75 * s;
    const x1 = tw / 2 + 0.55 * s;
    // The underside (darker), then the body, then a soft highlight.
    roundRect(c, x0, -0.8 * s, x1 - x0, 1.75 * s, 0.6 * s);
    c.fillStyle = '#9E3F2A';
    c.shadowColor = 'rgba(0,0,0,0.4)';
    c.shadowBlur = 0.35 * s;
    c.shadowOffsetY = 0.15 * s;
    c.fill();
    c.shadowColor = 'rgba(0,0,0,0)';
    roundRect(c, x0, -0.9 * s, x1 - x0, 1.65 * s, 0.6 * s);
    c.fillStyle = p.accent;
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.22)';
    c.beginPath();
    c.ellipse(x0 + 0.3 * (x1 - x0), -0.55 * s, 0.25 * (x1 - x0), 0.18 * s, 0, 0, Math.PI * 2);
    c.fill();
    // A chunky rounded arrow.
    c.strokeStyle = '#F3C14B';
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.lineWidth = 0.32 * s;
    c.beginPath();
    c.moveTo(x1 + 0.35 * s, 0);
    c.lineTo(x1 + 1.15 * s, 0);
    c.moveTo(x1 + 0.85 * s, -0.4 * s);
    c.lineTo(x1 + 1.25 * s, 0);
    c.lineTo(x1 + 0.85 * s, 0.4 * s);
    c.stroke();
    letters(c, p, { x: -0.1 * s, y: -0.08 * s, stroke: '#6B2A1C', lineWidth: 0.14 * s });
  },
};

const oil: EndCardTemplate = {
  id: 'oil-painting',
  name: 'Gilded plaque',
  colour: '#F3E3B5',
  accent: '#B8893B',
  family: 'Lora',
  weight: 700,
  extent: [0.85, 1.65, 0.85, 0.85],
  draw(c, p) {
    const { size: s, tw } = p;
    const u = ease(p.dt / 0.5);
    c.globalAlpha *= u;
    const x0 = -tw / 2 - 0.85 * s;
    const x1 = tw / 2 + 1.65 * s;
    c.fillStyle = '#2B1B12';
    c.shadowColor = 'rgba(0,0,0,0.5)';
    c.shadowBlur = 0.4 * s;
    c.shadowOffsetY = 0.1 * s;
    c.fillRect(x0, -0.85 * s, x1 - x0, 1.7 * s);
    c.shadowColor = 'rgba(0,0,0,0)';
    // Brush strokes in the varnish.
    for (let i = 0; i < 10; i++) {
      c.strokeStyle = `rgba(120,70,40,${(0.15 + 0.15 * hash(i * 3.3)).toFixed(3)})`;
      c.lineWidth = s * (0.05 + 0.08 * hash(i * 1.7));
      const y = (hash(i * 6.1) - 0.5) * 1.4 * s;
      c.beginPath();
      c.moveTo(x0 + 0.2 * s + hash(i) * s, y);
      c.lineTo(x1 - 0.2 * s - hash(i + 9) * s, y + (hash(i + 3) - 0.5) * 0.2 * s);
      c.stroke();
    }
    c.strokeStyle = p.accent;
    c.lineWidth = 0.12 * s;
    c.strokeRect(x0 + 0.06 * s, -0.79 * s, x1 - x0 - 0.12 * s, 1.58 * s);
    c.lineWidth = 0.035 * s;
    c.strokeRect(x0 + 0.24 * s, -0.61 * s, x1 - x0 - 0.48 * s, 1.22 * s);
    // Ornament diamonds at the ends.
    c.fillStyle = p.accent;
    for (const x of [x0 + 0.24 * s, x1 - 0.24 * s]) {
      c.beginPath();
      c.moveTo(x, -0.2 * s);
      c.lineTo(x + 0.14 * s, 0);
      c.lineTo(x, 0.2 * s);
      c.lineTo(x - 0.14 * s, 0);
      c.closePath();
      c.fill();
    }
    arrowPath(c, tw / 2 + 0.25 * s, tw / 2 + 1.1 * s, 0.07 * s, 0.32 * s);
    c.fill();
    letters(c, p, { x: -0.05 * s, delay: 0.25 });
  },
};

const ligne: EndCardTemplate = {
  id: 'ligne-claire',
  name: 'Comic caption',
  colour: '#1A1A1A',
  accent: '#F5D547',
  family: 'Montserrat',
  weight: 700,
  extent: [0.55, 1.95, 0.7, 0.75],
  draw(c, p) {
    const { size: s, tw } = p;
    const x0 = -tw / 2 - 0.55 * s;
    const x1 = tw / 2 + 0.45 * s;
    const u = ease(p.dt / 0.35);
    c.save();
    wipe(c, x0 - s, x1 + 2 * s, 2 * s, u);
    c.fillStyle = p.accent;
    c.fillRect(x0, -0.65 * s, x1 - x0, 1.3 * s);
    c.strokeStyle = '#111111';
    c.lineWidth = 0.07 * s;
    c.lineJoin = 'miter';
    c.strokeRect(x0, -0.65 * s, x1 - x0, 1.3 * s);
    // A clean outlined arrow.
    arrowPath(c, x1 + 0.25 * s, x1 + 1.4 * s, 0.32 * s, 0.75 * s);
    c.fillStyle = '#D9372B';
    c.fill();
    c.stroke();
    c.restore();
    letters(c, p, { x: -0.05 * s, delay: 0.1 });
  },
};

const risograph: EndCardTemplate = {
  id: 'risograph',
  name: 'Riso misprint',
  colour: '#1D3F8F',
  accent: '#FF4F9A',
  family: 'Archivo Black',
  weight: 400,
  extent: [0.65, 1.85, 0.8, 0.85],
  draw(c, p) {
    const { size: s, tw, dt } = p;
    const x0 = -tw / 2 - 0.65 * s;
    const x1 = tw / 2 + 0.5 * s;
    const u = ease(dt / 0.4);
    c.globalAlpha *= u;
    // The two drums drift into register.
    const off = (1 - u) * 0.5 * s + 0.07 * s;
    c.fillStyle = p.accent;
    c.globalAlpha *= 0.9;
    c.fillRect(x0 + off, -0.72 * s + off * 0.5, x1 - x0, 1.45 * s);
    arrowPath(c, x1 + 0.2 * s + off, x1 + 1.3 * s + off, 0.34 * s, 0.7 * s);
    c.fill();
    c.globalAlpha /= 0.9;
    // Halftone dots fading across the plate.
    c.fillStyle = p.colour;
    const step = 0.2 * s;
    for (let gx = x0 + step / 2; gx < x1; gx += step)
      for (let gy = -0.62 * s; gy < 0.7 * s; gy += step) {
        const r = step * 0.42 * Math.max(0, (gx - x0) / (x1 - x0) - 0.55);
        if (r <= 0.002 * s) continue;
        c.beginPath();
        c.arc(gx, gy, r, 0, Math.PI * 2);
        c.fill();
      }
    c.strokeStyle = p.colour;
    c.lineWidth = 0.08 * s;
    arrowPath(c, x1 + 0.2 * s, x1 + 1.3 * s, 0.34 * s, 0.7 * s);
    c.stroke();
    letters(c, p, {
      x: -0.05 * s,
      shadow: [0.06 * s, 0.05 * s, 'rgba(255,79,154,0.8)'],
      delay: 0.1,
    });
  },
};

const paperCut: EndCardTemplate = {
  id: 'paper-cut',
  name: 'Layered paper',
  colour: '#2B2B2B',
  accent: '#E9573F',
  family: 'DM Sans',
  weight: 700,
  extent: [0.75, 1.95, 0.85, 1.1],
  draw(c, p) {
    const { size: s, tw, dt } = p;
    const x0 = -tw / 2 - 0.75 * s;
    const x1 = tw / 2 + 0.55 * s;
    const layers: Array<[string, number, number]> = [
      [p.accent, 0.24, 0],
      ['#F6C85F', 0.12, 0.1],
      ['#FBF5EA', 0, 0.2],
    ];
    c.shadowColor = 'rgba(0,0,0,0.35)';
    c.shadowBlur = 0.25 * s;
    c.shadowOffsetY = 0.08 * s;
    layers.forEach(([fill, o, delay], i) => {
      const u = ease((dt - delay) / 0.35);
      if (u <= 0) return;
      c.save();
      c.globalAlpha *= u;
      c.translate(o * s, o * s + (1 - u) * -0.4 * s);
      roughRect(c, x0, -0.8 * s, x1, 0.8 * s, 0.07 * s, 30 + i * 200);
      c.fillStyle = fill;
      c.fill();
      c.restore();
    });
    // A cut-paper chevron.
    const a = ease((dt - 0.3) / 0.35);
    if (a > 0) {
      c.globalAlpha *= a;
      c.fillStyle = p.accent;
      c.beginPath();
      const ax = x1 + 0.35 * s;
      c.moveTo(ax, -0.6 * s);
      c.lineTo(ax + 0.45 * s, -0.6 * s);
      c.lineTo(ax + 1.05 * s, 0);
      c.lineTo(ax + 0.45 * s, 0.6 * s);
      c.lineTo(ax, 0.6 * s);
      c.lineTo(ax + 0.6 * s, 0);
      c.closePath();
      c.fill();
      c.globalAlpha /= a;
    }
    c.shadowColor = 'rgba(0,0,0,0)';
    letters(c, p, { x: 0.05 * s, y: 0.1 * s, delay: 0.35 });
  },
};

const ukiyoe: EndCardTemplate = {
  id: 'ukiyo-e',
  name: 'Woodblock cartouche',
  colour: '#F6EEDC',
  accent: '#B5302A',
  family: 'Lora',
  weight: 700,
  extent: [0.7, 2.05, 0.85, 1.1],
  draw(c, p) {
    const { size: s, tw, dt } = p;
    const x0 = -tw / 2 - 0.7 * s;
    const x1 = tw / 2 + 0.45 * s;
    const y0 = -0.8 * s;
    const y1 = 0.8 * s;
    const n = 0.22 * s;
    c.save();
    wipe(c, x0 - s, x1 + 3 * s, 2 * s, ease(dt / 0.5));
    // Waves under the cartouche.
    c.strokeStyle = '#1F3A5F';
    c.lineWidth = 0.06 * s;
    for (let x = x0 + 0.3 * s; x < x1; x += 0.5 * s) {
      c.beginPath();
      c.arc(x, y1 + 0.12 * s, 0.25 * s, Math.PI, 0);
      c.stroke();
    }
    // The cartouche, with notched corners and a cream inner line.
    const notched = (a: number) => {
      c.beginPath();
      c.moveTo(x0 + n + a, y0 + a);
      c.lineTo(x1 - n - a, y0 + a);
      c.arc(x1 - a, y0 + a, n, Math.PI, Math.PI / 2, true);
      c.lineTo(x1 - a, y1 - n - a);
      c.arc(x1 - a, y1 - a, n, -Math.PI / 2, Math.PI, true);
      c.lineTo(x0 + n + a, y1 - a);
      c.arc(x0 + a, y1 - a, n, 0, -Math.PI / 2, true);
      c.lineTo(x0 + a, y0 + n + a);
      c.arc(x0 + a, y0 + a, n, Math.PI / 2, 0, true);
      c.closePath();
    };
    notched(0);
    c.fillStyle = p.accent;
    c.fill();
    notched(0.12 * s);
    c.strokeStyle = 'rgba(246,238,220,0.7)';
    c.lineWidth = 0.035 * s;
    c.stroke();
    c.restore();
    // The seal, stamped on after the cartouche.
    const st = ease((dt - 0.35) / 0.25);
    if (st > 0) {
      c.save();
      c.translate(x1 + 0.95 * s, 0.05 * s);
      c.rotate(0.08);
      const k = 1.3 - 0.3 * st;
      c.scale(k, k);
      c.globalAlpha *= st;
      const h = 0.5 * s;
      c.fillStyle = '#8F1D1A';
      c.fillRect(-h, -h, 2 * h, 2 * h);
      c.strokeStyle = '#F6EEDC';
      c.lineWidth = 0.05 * s;
      c.strokeRect(-h * 0.72, -h * 0.72, h * 1.44, h * 1.44);
      // Abstract carved strokes (not a real character).
      c.lineWidth = 0.07 * s;
      c.beginPath();
      c.moveTo(-h * 0.4, -h * 0.35);
      c.lineTo(h * 0.4, -h * 0.35);
      c.moveTo(0, -h * 0.45);
      c.lineTo(0, h * 0.45);
      c.moveTo(-h * 0.4, h * 0.1);
      c.lineTo(h * 0.4, h * 0.1);
      c.moveTo(-h * 0.3, h * 0.42);
      c.lineTo(-h * 0.05, h * 0.2);
      c.stroke();
      c.restore();
    }
    letters(c, p, { x: -0.1 * s, delay: 0.2 });
  },
};

const blueprint: EndCardTemplate = {
  id: 'blueprint',
  name: 'Blueprint stamp',
  colour: '#FFFFFF',
  accent: '#1E4F91',
  family: 'IBM Plex Mono',
  weight: 600,
  mono: true,
  upper: true,
  extent: [0.75, 1.75, 0.95, 0.95],
  draw(c, p) {
    const { size: s, tw, dt } = p;
    const x0 = -tw / 2 - 0.55 * s;
    const x1 = tw / 2 + 1.55 * s;
    const y0 = -0.75 * s;
    const y1 = 0.75 * s;
    const u = ease(dt / 0.35);
    c.globalAlpha *= u;
    c.fillStyle = p.accent;
    c.fillRect(x0, y0, x1 - x0, y1 - y0);
    // Faint grid.
    c.strokeStyle = 'rgba(255,255,255,0.13)';
    c.lineWidth = 0.02 * s;
    c.beginPath();
    for (let x = x0 + 0.4 * s; x < x1; x += 0.4 * s) {
      c.moveTo(x, y0);
      c.lineTo(x, y1);
    }
    for (let y = y0 + 0.4 * s; y < y1; y += 0.4 * s) {
      c.moveTo(x0, y);
      c.lineTo(x1, y);
    }
    c.stroke();
    // White line border and corner ticks that draw out.
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = 0.045 * s;
    c.strokeRect(x0 + 0.12 * s, y0 + 0.12 * s, x1 - x0 - 0.24 * s, y1 - y0 - 0.24 * s);
    const t = 0.2 * s * ease((dt - 0.1) / 0.35);
    c.beginPath();
    for (const [cx, cy, sx, sy] of [
      [x0, y0, -1, -1],
      [x1, y0, 1, -1],
      [x0, y1, -1, 1],
      [x1, y1, 1, 1],
    ] as const) {
      c.moveTo(cx, cy);
      c.lineTo(cx + sx * t, cy);
      c.moveTo(cx, cy);
      c.lineTo(cx, cy + sy * t);
    }
    c.stroke();
    // A dimension arrow pointing on, with end ticks.
    const ax0 = tw / 2 + 0.25 * s;
    const ax1 = tw / 2 + 1.25 * s;
    c.lineWidth = 0.05 * s;
    c.beginPath();
    c.moveTo(ax0, -0.25 * s);
    c.lineTo(ax0, 0.25 * s);
    c.moveTo(ax0, 0);
    c.lineTo(ax1, 0);
    c.moveTo(ax1 - 0.25 * s, -0.17 * s);
    c.lineTo(ax1, 0);
    c.lineTo(ax1 - 0.25 * s, 0.17 * s);
    c.stroke();
    letters(c, p, { x: -0.05 * s, delay: 0.15 });
  },
};

const pixel: EndCardTemplate = {
  id: 'pixel-art',
  name: 'Pixel banner',
  colour: '#FFFFFF',
  accent: '#E83F6F',
  family: 'IBM Plex Mono',
  weight: 600,
  mono: true,
  upper: true,
  extent: [0.75, 2.15, 0.85, 1.0],
  draw(c, p) {
    const { size: s, tw, dt } = p;
    const px = Math.max(1, Math.round(0.14 * s));
    const snap = (v: number) => Math.round(v / px) * px;
    const x0 = snap(-tw / 2 - 0.75 * s);
    const x1 = snap(tw / 2 + 0.45 * s);
    const y0 = snap(-0.75 * s);
    const y1 = snap(0.75 * s);
    // Comes in in steps, like a sprite.
    const u = Math.floor(ease(dt / 0.45) * 6) / 6;
    if (u <= 0) return;
    c.save();
    wipe(c, x0 - 2 * px, x1 + 14 * px, 2 * s, u);
    const banner = (ox: number, oy: number, fill: string, inset: number) => {
      const a = x0 + ox + inset;
      const b = x1 + ox - inset;
      const t = y0 + oy + inset;
      const d = y1 + oy - inset;
      c.beginPath();
      c.moveTo(a + 2 * px, t);
      c.lineTo(b - 2 * px, t);
      c.lineTo(b - 2 * px, t + px);
      c.lineTo(b - px, t + px);
      c.lineTo(b - px, t + 2 * px);
      c.lineTo(b, t + 2 * px);
      c.lineTo(b, d - 2 * px);
      c.lineTo(b - px, d - 2 * px);
      c.lineTo(b - px, d - px);
      c.lineTo(b - 2 * px, d - px);
      c.lineTo(b - 2 * px, d);
      c.lineTo(a + 2 * px, d);
      c.lineTo(a + 2 * px, d - px);
      c.lineTo(a + px, d - px);
      c.lineTo(a + px, d - 2 * px);
      c.lineTo(a, d - 2 * px);
      c.lineTo(a, t + 2 * px);
      c.lineTo(a + px, t + 2 * px);
      c.lineTo(a + px, t + px);
      c.lineTo(a + 2 * px, t + px);
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    };
    banner(px, px, '#1B1B2F', 0);
    banner(0, 0, '#1B1B2F', 0);
    banner(0, 0, p.accent, px);
    // A highlight row along the top.
    c.fillStyle = 'rgba(255,255,255,0.3)';
    c.fillRect(x0 + 3 * px, y0 + 2 * px, x1 - x0 - 6 * px, px);
    // A blocky arrow, one square at a time.
    const ARROW = ['..#....', '..##...', '######.', '#######', '######.', '..##...', '..#....'];
    const ap = px * 1.4;
    const ax = x1 + 2 * px;
    const ay = -3.5 * ap;
    ARROW.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] !== '#') continue;
        c.fillStyle = '#1B1B2F';
        c.fillRect(ax + i * ap + px * 0.6, ay + j * ap + px * 0.6, ap, ap);
      }
    });
    ARROW.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] !== '#') continue;
        c.fillStyle = '#FFD23F';
        c.fillRect(ax + i * ap, ay + j * ap, ap, ap);
      }
    });
    c.restore();
    // Hard-shadowed lettering, no fade (pixels don't fade).
    if (dt >= 0.2) {
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = p.font(s);
      const x = snap(-0.15 * s);
      c.fillStyle = '#1B1B2F';
      c.fillText(p.text, x + px * 0.6, px * 0.6);
      c.fillStyle = p.colour;
      c.fillText(p.text, x, 0);
    }
  },
};

const watercolour: EndCardTemplate = {
  id: 'watercolour-sketch',
  name: 'Wash and pencil',
  colour: '#2F3A4A',
  accent: '#6FA8C9',
  family: 'Lora',
  weight: 700,
  extent: [0.85, 1.95, 0.95, 0.95],
  draw(c, p) {
    const { size: s, tw, dt } = p;
    const x0 = -tw / 2 - 0.75 * s;
    const x1 = tw / 2 + 0.5 * s;
    const w = ease(dt / 0.7);
    // Watercolour paper, then a soft wash built from translucent blooms.
    c.save();
    c.globalAlpha *= w;
    roughRect(c, x0 - 0.1 * s, -0.8 * s, x1 + 0.1 * s, 0.8 * s, 0.1 * s, 300);
    c.fillStyle = 'rgba(248,243,233,0.93)';
    c.shadowColor = 'rgba(0,0,0,0.3)';
    c.shadowBlur = 0.3 * s;
    c.fill();
    c.shadowColor = 'rgba(0,0,0,0)';
    for (let i = 0; i < 9; i++) {
      c.fillStyle = i === 4 ? 'rgba(231,183,160,0.3)' : p.accent;
      c.globalAlpha = w * (i === 4 ? 1 : 0.2 + 0.08 * hash(i * 2.7));
      c.beginPath();
      c.ellipse(
        x0 + (0.1 + 0.8 * hash(i * 3.9)) * (x1 - x0),
        (hash(i * 8.3) - 0.5) * 0.5 * s,
        (0.25 + 0.3 * hash(i * 1.9)) * (x1 - x0),
        (0.55 + 0.2 * hash(i * 6.6)) * s,
        (hash(i) - 0.5) * 0.3,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.restore();
    // Pencil outline, drawn twice a little off, wiping in.
    c.save();
    wipe(c, x0 - s, x1 + 2.5 * s, 2 * s, ease((dt - 0.1) / 0.6));
    c.strokeStyle = 'rgba(60,60,64,0.7)';
    c.lineWidth = 0.03 * s;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      const j = (k: number) => (hash(k + pass * 31) - 0.5) * 0.12 * s;
      c.beginPath();
      c.moveTo(x0 + j(1), -0.7 * s + j(2));
      c.lineTo(x1 + j(3), -0.72 * s + j(4));
      c.lineTo(x1 + 0.05 * s + j(5), 0.7 * s + j(6));
      c.lineTo(x0 - 0.05 * s + j(7), 0.72 * s + j(8));
      c.closePath();
      c.stroke();
    }
    // A hand-drawn arrow.
    const ax = x1 + 0.3 * s;
    const hand = () => {
      c.beginPath();
      c.moveTo(ax, 0.15 * s);
      c.quadraticCurveTo(ax + 0.6 * s, -0.35 * s, ax + 1.35 * s, -0.05 * s);
      c.moveTo(ax + 1.0 * s, -0.4 * s);
      c.lineTo(ax + 1.38 * s, -0.04 * s);
      c.lineTo(ax + 0.95 * s, 0.22 * s);
      c.stroke();
    };
    c.lineWidth = 0.16 * s;
    c.strokeStyle = 'rgba(248,243,233,0.85)';
    hand();
    c.lineWidth = 0.07 * s;
    c.strokeStyle = p.colour;
    hand();
    c.restore();
    letters(c, p, { x: -0.1 * s, delay: 0.3 });
  },
};

const artDeco: EndCardTemplate = {
  id: 'art-deco',
  name: 'Deco plaque',
  colour: '#E8C77A',
  accent: '#E8C77A',
  family: 'Bebas Neue',
  weight: 400,
  upper: true,
  extent: [1.5, 1.5, 0.85, 0.85],
  draw(c, p) {
    const { size: s, tw, dt } = p;
    const hw = tw / 2 + 0.55 * s;
    const h = 0.8 * s;
    const ch = 0.25 * s;
    const u = ease(dt / 0.5);
    // Sunburst fans at both ends, opening out.
    const fan = (cx: number, dir: 1 | -1) => {
      const rays = 9;
      c.fillStyle = p.accent;
      for (let i = 0; i < rays; i++) {
        const a0 = -Math.PI / 2 + (Math.PI * i) / rays;
        const a1 = a0 + (Math.PI / rays) * 0.55;
        c.beginPath();
        c.moveTo(cx, 0);
        const r = 0.95 * s * u;
        c.lineTo(cx + dir * Math.cos(a0) * r, Math.sin(a0) * r);
        c.lineTo(cx + dir * Math.cos(a1) * r, Math.sin(a1) * r);
        c.closePath();
        c.fill();
      }
    };
    fan(hw, 1);
    fan(-hw, -1);
    // The plaque: black with chamfered corners and a gold double rule.
    const plaque = (a: number) => {
      c.beginPath();
      c.moveTo(-hw + ch + a, -h + a);
      c.lineTo(hw - ch - a, -h + a);
      c.lineTo(hw - a, -h + ch + a);
      c.lineTo(hw - a, h - ch - a);
      c.lineTo(hw - ch - a, h - a);
      c.lineTo(-hw + ch + a, h - a);
      c.lineTo(-hw + a, h - ch - a);
      c.lineTo(-hw + a, -h + ch + a);
      c.closePath();
    };
    c.save();
    c.globalAlpha *= u;
    plaque(0);
    c.fillStyle = '#0E0E10';
    c.fill();
    c.strokeStyle = p.accent;
    c.lineWidth = 0.07 * s;
    c.stroke();
    plaque(0.16 * s);
    c.lineWidth = 0.025 * s;
    c.stroke();
    // Stepped bars over and under the lettering.
    c.fillStyle = p.accent;
    for (const sy of [-1, 1]) {
      c.fillRect(-0.9 * s, sy * 0.58 * s - 0.015 * s, 1.8 * s, 0.03 * s);
      c.fillRect(-0.5 * s, sy * 0.5 * s - 0.015 * s, 1.0 * s, 0.03 * s);
    }
    c.restore();
    letters(c, p, { y: 0.03 * s, delay: 0.25 });
  },
};

export const END_CARD_TEMPLATES: readonly EndCardTemplate[] = [
  documentary,
  archival,
  midCentury,
  editorial,
  clay,
  oil,
  ligne,
  noir,
  risograph,
  paperCut,
  ukiyoe,
  blueprint,
  pixel,
  watercolour,
  artDeco,
];

const byId = new Map(END_CARD_TEMPLATES.map((t) => [t.id, t]));

/**
 * The template in effect: `endCardTemplate` when it names one, otherwise (on 'auto') the one
 * matching the image style; anything else (a custom style) gets noir.
 */
export function endCardTemplate(template: string, imageStyle: string): EndCardTemplate {
  const id = template === 'auto' ? imageStyle : template;
  return byId.get(id) ?? noir;
}
