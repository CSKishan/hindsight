/**
 * The end card ("To be continued…"): brush-style lettering over a rough arrow in the accent
 * colour that wipes in from the left, with a little ink grain. Drawn in the screen layer, from
 * the moment the cue word is spoken (or the voice ends) to the end of the video.
 */
import type { Settings, SubtitleCue, Timeline } from '@hindsight/core';
import type { RenderContext } from './types.ts';
import { fontStack } from './util.ts';

const NUMBERS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
];
/** Lower case, letters and digits only, and a numeral as its word ("2" and "Two" match). */
const norm = (w: string) => {
  const s = w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return /^\d+$/.test(s) && Number(s) <= 10 ? (NUMBERS[Number(s)] as string) : s;
};

/** When the card comes in: the last time the cue word is spoken, or when the voice ends. */
export function endCardStart(
  cues: readonly SubtitleCue[],
  reveal: Settings['reveal'],
  tl: Timeline,
): number {
  if (!reveal.endCardText.trim()) return Infinity;
  const voiceEnd = tl.freeze ? (tl.segments.at(-1)?.t0 ?? tl.pullStart) : tl.pullStart;
  const cue = norm(reveal.endCardCue);
  if (cue)
    for (let i = cues.length - 1; i >= 0; i--) {
      const c = cues[i] as SubtitleCue;
      const words = c.words ?? [];
      for (let j = words.length - 1; j >= 0; j--)
        if (norm((words[j] as { text: string }).text) === cue)
          return (words[j] as { start: number }).start;
      if (
        !words.length &&
        c.lines
          .join(' ')
          .split(/\s+/)
          .some((w) => norm(w) === cue)
      )
        return c.start;
    }
  return voiceEnd;
}

/** Deterministic 0–1 noise. */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const ease = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return 1 - (1 - u) ** 3;
};

export function drawEndCard(
  c: RenderContext,
  reveal: Settings['reveal'],
  W: number,
  H: number,
  dt: number,
): void {
  const text = reveal.endCardText.trim();
  if (!text || dt < 0) return;
  const unit = Math.min(W, H);
  let size = 0.085 * unit;
  const font = (s: number) => `italic 800 ${s}px ${fontStack(reveal.endCardFont)}`;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.font = font(size);
  let tw = c.measureText(text).width;
  if (tw > 0.7 * W) {
    size *= (0.7 * W) / tw;
    c.font = font(size);
    tw = c.measureText(text).width;
  }
  const cx = W / 2;
  const cy = H * 0.42;
  c.translate(cx, cy);
  c.rotate(-0.075 + 0.006 * Math.sin(dt * 2.2));

  // The arrow: a rough brush band with a head, wiping in from the left.
  const bodyH = size * 1.55;
  const head = bodyH * 0.9;
  const x0 = -tw / 2 - size * 0.7;
  const x1 = tw / 2 + size * 0.3;
  const wipe = ease(dt / 0.45);
  c.save();
  c.beginPath();
  c.rect(x0 - size, -bodyH, (x1 + head - x0 + 2 * size) * wipe, bodyH * 2);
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
  c.fillStyle = reveal.endCardAccent;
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
    c.font = font(size);
    c.lineJoin = 'round';
    c.lineWidth = size * 0.16;
    c.strokeStyle = '#0d0d0f';
    c.strokeText(text, -size * 0.15, 0);
    c.fillStyle = reveal.endCardColour;
    c.fillText(text, -size * 0.15, 0);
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
  c.restore();
}
