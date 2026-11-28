/**
 * Subtitle layer (SPEC §12), drawn in screen pixels. M4 covers the line-based look of the
 * Clean pill preset (the mockup's caption): box, inline label chip on a beat's first cue,
 * emphasis colour, stroke, shadow, and the fade, pop and slide-up animations. Karaoke
 * highlighting, typewriter, word-by-word and the safe-area guide arrive in M5.
 */
import type { ResolvedStyle, SubtitleCue } from '@hindsight/core';
import type { RenderContext } from './types.ts';
import { fontStack, rgba } from './util.ts';

export interface SubtitleDraw {
  width: number;
  height: number;
  t: number;
  /** Layer opacity from the camera (fades out at the pull-back). */
  opacity: number;
  /** The current act's colour, for `act` colour references. */
  actColour: string;
  showLabel: boolean;
}

interface Run {
  text: string;
  emph: boolean;
}

const resolveColour = (c: string | undefined, act: string, fallback: string) =>
  !c ? fallback : c === 'act' ? act : c;

function applyCase(text: string, mode: ResolvedStyle['case']): string {
  if (mode === 'upper') return text.toUpperCase();
  if (mode === 'title') return text.replace(/\b\p{L}/gu, (m) => m.toUpperCase());
  return text;
}

/** Splits each cue line into plain and emphasis runs (ranges are in `lines.join(' ')`). */
export function lineRuns(cue: SubtitleCue): Run[][] {
  const out: Run[][] = [];
  let offset = 0;
  for (const line of cue.lines) {
    const runs: Run[] = [];
    let i = 0;
    while (i < line.length) {
      const abs = offset + i;
      const inEmph = cue.emphasis.find(([a, b]) => abs >= a && abs < b);
      let j = i + 1;
      while (j < line.length) {
        const aj = offset + j;
        const e = cue.emphasis.find(([a, b]) => aj >= a && aj < b);
        if (e !== inEmph) break;
        j++;
      }
      runs.push({ text: line.slice(i, j), emph: !!inEmph });
      i = j;
    }
    out.push(runs);
    offset += line.length + 1;
  }
  return out;
}

/** First CSS text-shadow: "x y blur colour" (lengths in px at 1080p). */
export function parseShadow(
  css: string,
): { x: number; y: number; blur: number; colour: string } | null {
  if (!css || css === 'none') return null;
  const first = css.split(/,(?![^(]*\))/)[0]?.trim() ?? '';
  const nums = [...first.matchAll(/(-?\d*\.?\d+)(px|em)?/g)].slice(0, 3);
  const colour = first.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/i)?.[0] ?? 'rgba(0,0,0,0.6)';
  const v = (k: number) => Number(nums[k]?.[1] ?? 0);
  return { x: v(0), y: v(1), blur: v(2), colour };
}

export function drawSubtitle(
  c: RenderContext,
  cue: SubtitleCue,
  style: ResolvedStyle,
  o: SubtitleDraw,
): void {
  const ms = Math.max(1, style.animMs) / 1000;
  const into = o.t - cue.start;
  const left = cue.end - o.t;
  const inP = style.animIn === 'none' ? 1 : Math.min(1, into / ms);
  const outP = style.animOut === 'none' ? 1 : Math.min(1, left / ms);
  const alpha = o.opacity * Math.max(0, Math.min(inP, outP));
  if (alpha <= 0.005) return;

  const { width: W, height: H } = o;
  let size = (style.sizePct / 100) * H;
  const runs = lineRuns(cue).map((line) =>
    line.map((r) => ({ ...r, text: applyCase(r.text, style.case) })),
  );
  const label = o.showLabel && style.showLabel && cue.label ? cue.label : '';
  const textColour = resolveColour(style.colour, o.actColour, '#ffffff');
  const emphColour = resolveColour(style.emphasisColour, o.actColour, textColour);
  const labelColour = resolveColour(style.labelColour, o.actColour, textColour);
  const boxed = style.box !== 'none';

  const measure = () => {
    c.font = `${style.weight} ${size}px ${fontStack(style.font)}`;
    if ('letterSpacing' in c) c.letterSpacing = `${style.letterSpacing * size}px`;
    const widths = runs.map((line) =>
      line.reduce((sum, r) => sum + c.measureText(r.text).width, 0),
    );
    let labelW = 0;
    if (label) {
      c.font = `600 ${0.74 * size}px ${fontStack(style.labelFont ?? 'IBM Plex Mono', 'monospace')}`;
      if ('letterSpacing' in c) c.letterSpacing = '0px';
      labelW = c.measureText(label).width + 0.6 * size;
    }
    return { widths, labelW };
  };
  let m = measure();
  const padX = boxed ? (style.boxPaddingX ?? 0) : 0;
  const padY = boxed ? (style.boxPaddingY ?? 0) : 0;
  const maxW = (style.maxWidthPct / 100) * W;
  const natural = m.labelW + Math.max(0, ...m.widths) + 2 * padX * size;
  if (natural > maxW) {
    size *= maxW / natural;
    m = measure();
  }
  const linesW = Math.max(0, ...m.widths);
  const lineH = style.lineHeight * size;
  const stripeW = style.stripe === 'act' ? 0.28 * size : 0;
  const boxW = (style.box === 'fullWidth' ? W : m.labelW + linesW + 2 * padX * size) + stripeW;
  const boxH = runs.length * lineH + 2 * padY * size;
  const off = (style.offsetPct / 100) * H;
  let boxY =
    style.position === 'top' ? off : style.position === 'middle' ? (H - boxH) / 2 : H - off - boxH;
  const inset = ((style.insetPct ?? 5) / 100) * W;
  let boxX =
    style.box === 'fullWidth'
      ? 0
      : style.align === 'left'
        ? inset
        : style.align === 'right'
          ? W - inset - boxW
          : (W - boxW) / 2;

  c.save();
  c.globalAlpha = alpha;
  // Entry animations (the exit is a fade where configured).
  if (style.animIn === 'slideUp' && inP < 1) boxY += 0.45 * size * (1 - inP);
  if (style.animIn === 'pop' && inP < 1) {
    const k = 0.85 + 0.15 * inP;
    const cx = boxX + boxW / 2;
    const cy = boxY + boxH / 2;
    c.translate(cx, cy);
    c.scale(k, k);
    c.translate(-cx, -cy);
  }

  if (boxed) {
    const radius =
      style.box === 'pill' ? (style.boxRadius ?? 0.5) * size : (style.boxRadius ?? 0.1) * size;
    c.fillStyle = rgba(style.boxColour ?? '#0f141c', style.boxOpacity ?? 0.88);
    c.beginPath();
    if (style.box === 'fullWidth') c.rect(boxX, boxY, boxW, boxH);
    else c.roundRect(boxX, boxY, boxW, boxH, radius);
    c.fill();
    if (stripeW) {
      c.save();
      c.clip();
      c.fillStyle = o.actColour;
      c.fillRect(boxX, boxY, stripeW, boxH);
      c.restore();
    }
  }
  boxX += stripeW;

  const midY = boxY + boxH / 2;
  if (label) {
    c.font = `600 ${0.74 * size}px ${fontStack(style.labelFont ?? 'IBM Plex Mono', 'monospace')}`;
    if ('letterSpacing' in c) c.letterSpacing = '0px';
    c.fillStyle = labelColour;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(label, boxX + padX * size, midY);
  }

  const shadow = parseShadow(style.shadow);
  const k1080 = H / 1080;
  c.font = `${style.weight} ${size}px ${fontStack(style.font)}`;
  if ('letterSpacing' in c) c.letterSpacing = `${style.letterSpacing * size}px`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.lineJoin = 'round';
  const linesX = boxX + padX * size + m.labelW;
  runs.forEach((line, i) => {
    const lw = m.widths[i] as number;
    let x =
      style.align === 'left'
        ? linesX
        : style.align === 'right'
          ? linesX + linesW - lw
          : linesX + (linesW - lw) / 2;
    const y = boxY + padY * size + (i + 0.5) * lineH;
    for (const r of line) {
      const w = c.measureText(r.text).width;
      if (style.strokeWidth > 0) {
        c.strokeStyle = style.strokeColour ?? '#000000';
        c.lineWidth = 2 * style.strokeWidth * k1080;
        c.strokeText(r.text, x, y);
      }
      if (shadow) {
        c.shadowColor = shadow.colour;
        c.shadowOffsetX = shadow.x * k1080;
        c.shadowOffsetY = shadow.y * k1080;
        c.shadowBlur = shadow.blur * k1080;
      }
      const emph = r.emph && style.emphasisStyle !== 'none';
      c.fillStyle = emph && style.emphasisStyle === 'colour' ? emphColour : textColour;
      c.fillText(r.text, x, y);
      c.shadowColor = 'transparent';
      if (emph && style.emphasisStyle === 'underline') {
        c.fillStyle = emphColour;
        c.fillRect(x, y + 0.42 * size, w, Math.max(1, 0.07 * size));
      }
      x += w;
    }
  });
  c.restore();
}
