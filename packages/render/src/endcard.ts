/**
 * The end card ("To be continued…"), drawn in the screen layer from the moment the cue word is
 * spoken (or the voice ends) to the end of the video, through any pull-back. Its design is a
 * template (endcard-templates.ts), by default the one matching the image style.
 */
import { END_CARD_DEFAULTS, type Settings, type SubtitleCue, type Timeline } from '@hindsight/core';
import type { RenderContext } from './types.ts';
import { fontStack } from './util.ts';
import { endCardTemplate } from './endcard-templates.ts';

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

export interface EndCardPlacement {
  /** The image style id ('auto' templates follow it). */
  imageStyle?: string;
  /** Bottom-right only: the top of the subtitle band in pixels; the card sits above it while subtitles show. */
  bandTop?: number;
  /** Bottom-right only: subtitle opacity (0–1); as subtitles fade the card glides down into the corner. */
  subtitles?: number;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The colours and font in effect: the template's own unless the setting was changed. */
export function endCardLook(reveal: Settings['reveal'], imageStyle = 'custom') {
  const tpl = endCardTemplate(reveal.endCardTemplate, imageStyle);
  return {
    template: tpl,
    colour: same(reveal.endCardColour, END_CARD_DEFAULTS.colour)
      ? tpl.colour
      : reveal.endCardColour,
    accent: same(reveal.endCardAccent, END_CARD_DEFAULTS.accent)
      ? tpl.accent
      : reveal.endCardAccent,
    family: same(reveal.endCardFont, END_CARD_DEFAULTS.font) ? tpl.family : reveal.endCardFont,
  };
}

/**
 * Draws the end card `dt` seconds after it came in, in the screen layer. Centred: large, a little
 * above the middle. Bottom-right: in the bottom-right corner; while subtitles show it sits above their
 * band, and it glides down into the corner as they fade (both formats).
 */
export function drawEndCard(
  c: RenderContext,
  reveal: Settings['reveal'],
  W: number,
  H: number,
  dt: number,
  placement: EndCardPlacement = {},
): void {
  const raw = reveal.endCardText.trim();
  if (!raw || dt < 0) return;
  const look = endCardLook(reveal, placement.imageStyle);
  const tpl = look.template;
  const text = tpl.upper ? raw.toUpperCase() : raw;
  const stack = fontStack(look.family, tpl.mono ? 'monospace' : 'sans-serif');
  const font = (s: number) => `${tpl.italic ? 'italic ' : ''}${tpl.weight} ${s}px ${stack}`;
  const unit = Math.min(W, H);
  const corner = reveal.endCardPosition === 'bottom-right';
  const tall = H > W;
  const [el, er, , eb] = tpl.extent;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  let size = 0.085 * unit;
  c.font = font(size);
  let tw = c.measureText(text).width;
  let cx: number;
  let cy: number;
  if (!corner) {
    if (tw > 0.7 * W) {
      size *= (0.7 * W) / tw;
      c.font = font(size);
      tw = c.measureText(text).width;
    }
    cx = W / 2;
    cy = H * 0.42;
  } else {
    // Fit the whole design (lettering and its extent) into a share of the width.
    const maxW = (tall ? 0.78 : 0.45) * W;
    const full = tw + (el + er) * size;
    if (full > maxW) {
      size *= maxW / full;
      c.font = font(size);
      tw = c.measureText(text).width;
    }
    const safeRight = 0.96 * W;
    const cornerY = 0.95 * H;
    const above = Math.min(cornerY, placement.bandTop ?? cornerY) - 0.02 * H;
    const s = Math.min(1, Math.max(0, placement.subtitles ?? 1));
    const e = s * s * (3 - 2 * s);
    const bottom = cornerY + (above - cornerY) * e;
    cx = safeRight - tw / 2 - er * size;
    cy = bottom - eb * size;
  }
  c.translate(cx, cy);
  tpl.draw(c, { text, size, tw, dt, colour: look.colour, accent: look.accent, font });
  c.restore();
}
