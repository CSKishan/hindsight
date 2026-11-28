/**
 * Subtitle layer (SPEC §12), drawn in screen pixels by the same code for preview, export and the
 * burn-in. Every property of the style editor (§12.3) is honoured: font, weight, size (share of
 * frame height), case, spacing, emphasis (colour, underline, scale), word highlight (karaoke) and
 * sweep, stroke and shadows, box (pill, bar, full width) with the act stripe, the label chip
 * (inline or above), layout, the safe area, and the fade, pop, slide-up, typewriter and
 * word-by-word animations. Matches reference/hindsight-subtitles.html.
 */
import type { ResolvedStyle, SubtitleCue, WordTiming } from '@hindsight/core';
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
  /** The label chip shows on a beat's first cue only. */
  showLabel: boolean;
}

interface Token {
  text: string;
  line: number;
  emph: boolean;
  /** Index into the cue's words. */
  word: number;
  w: number;
}

interface Run {
  text: string;
  emph: boolean;
}

const resolveColour = (c: string | undefined, act: string, fallback: string) =>
  !c ? fallback : c === 'act' ? act : c;

function applyCase(text: string, mode: ResolvedStyle['case']): string {
  if (mode === 'upper') return text.toUpperCase();
  if (mode === 'title')
    return text.replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  return text;
}

/** Splits each cue line into plain and emphasis runs (ranges are in `lines.join(' ')`). */
export function lineRuns(cue: Pick<SubtitleCue, 'lines' | 'emphasis'>): Run[][] {
  const out: Run[][] = [];
  let offset = 0;
  for (const line of cue.lines) {
    const runs: Run[] = [];
    let i = 0;
    while (i < line.length) {
      const inEmph = cue.emphasis.find(([a, b]) => offset + i >= a && offset + i < b);
      let j = i + 1;
      while (j < line.length) {
        const e = cue.emphasis.find(([a, b]) => offset + j >= a && offset + j < b);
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

/** Whitespace words of each line with their emphasis flag and index into `cue.words`. */
export function cueTokens(cue: Pick<SubtitleCue, 'lines' | 'emphasis'>): Omit<Token, 'w'>[] {
  const out: Omit<Token, 'w'>[] = [];
  let offset = 0;
  let word = 0;
  cue.lines.forEach((line, li) => {
    for (const m of line.matchAll(/\S+/g)) {
      const a = offset + (m.index ?? 0);
      const b = a + m[0].length;
      out.push({
        text: m[0],
        line: li,
        emph: cue.emphasis.some(([x, y]) => x < b && y > a),
        word: word++,
      });
    }
    offset += line.length + 1;
  });
  return out;
}

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  colour: string;
}

/**
 * CSS text-shadow → shadows in pixels. `em` lengths scale with the font size; `px` lengths are at
 * 1080p and scale with the frame height (`k1080`).
 */
export function parseShadows(css: string, size = 1, k1080 = 1): Shadow[] {
  if (!css || css.trim() === 'none') return [];
  return css
    .split(/,(?![^(]*\))/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const colour = part.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/i)?.[0] ?? 'rgba(0,0,0,0.6)';
      const rest = part.replace(colour, ' ');
      const lens = [...rest.matchAll(/(-?\d*\.?\d+)(px|em)?/g)].map((m) =>
        m[2] === 'em' ? Number(m[1]) * size : Number(m[1]) * k1080,
      );
      return { x: lens[0] ?? 0, y: lens[1] ?? 0, blur: lens[2] ?? 0, colour };
    });
}

/** The first shadow, with lengths as written (kept for callers of the M4 API). */
export function parseShadow(css: string): Shadow | null {
  return parseShadows(css)[0] ?? null;
}

/** The region text must stay inside (SPEC §12.3 safe area). */
export function safeRect(
  safe: ResolvedStyle['safeArea'],
  W: number,
  H: number,
): { x0: number; y0: number; x1: number; y1: number } {
  if (safe === 'shorts9x16') return { x0: 0.05 * W, y0: 0.05 * H, x1: 0.85 * W, y1: 0.8 * H };
  if (safe === 'youtube16x9') return { x0: 0.05 * W, y0: 0.05 * H, x1: 0.95 * W, y1: 0.95 * H };
  return { x0: 0, y0: 0, x1: W, y1: H };
}

/** Times for each word of the cue: its own, or spread evenly when the cue has none. */
function wordTimes(cue: SubtitleCue, n: number): WordTiming[] {
  if (cue.words && cue.words.length >= n) return cue.words;
  const span = Math.max(0.001, cue.end - cue.start);
  return Array.from({ length: n }, (_, i) => ({
    text: '',
    start: cue.start + (span * i) / n,
    end: cue.start + (span * (i + 1)) / n,
  }));
}

export function drawSubtitle(
  c: RenderContext,
  cue: SubtitleCue,
  style: ResolvedStyle,
  o: SubtitleDraw,
): void {
  const { width: W, height: H, t } = o;
  const ms = Math.max(1, style.animMs) / 1000;
  const fadeIn = ['fade', 'pop', 'slideUp'].includes(style.animIn);
  const inP = fadeIn ? Math.min(1, Math.max(0, (t - cue.start) / ms)) : 1;
  const outP = style.animOut === 'fade' ? Math.min(1, Math.max(0, (cue.end - t) / ms)) : 1;
  const alpha = o.opacity * Math.min(inP, outP);
  if (alpha <= 0.005) return;

  const k1080 = H / 1080;
  const base = cueTokens(cue);
  if (!base.length) return;
  const times = wordTimes(cue, base.length);
  const label = o.showLabel && style.showLabel && cue.label ? cue.label : '';
  const textColour = resolveColour(style.colour, o.actColour, '#ffffff');
  const emphColour = resolveColour(style.emphasisColour, o.actColour, textColour);
  const hiColour = resolveColour(style.highlightColour, o.actColour, emphColour);
  const labelColour = resolveColour(style.labelColour, o.actColour, textColour);
  const boxed = style.box !== 'none';
  const labelFamily = fontStack(style.labelFont ?? 'IBM Plex Mono', 'monospace');
  const scaleEmph = style.emphasisStyle === 'scale' ? 1.12 : 1;

  const fontFor = (size: number, emph: boolean) =>
    `${style.weight} ${emph ? size * scaleEmph : size}px ${fontStack(style.font)}`;
  const setSpacing = (px: number) => {
    if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
  };

  let size = (style.sizePct / 100) * H;
  let tokens: Token[] = [];
  let lineW: number[] = [];
  let space = 0;
  let inlineLabelW = 0;
  const measure = () => {
    setSpacing(style.letterSpacing * size);
    c.font = fontFor(size, false);
    space = c.measureText(' ').width;
    tokens = base.map((tk) => {
      c.font = fontFor(size, tk.emph);
      const text = applyCase(tk.text, style.case);
      return { ...tk, text, w: c.measureText(text).width };
    });
    lineW = cue.lines.map((_, li) => {
      const ws = tokens.filter((tk) => tk.line === li);
      return ws.reduce((s, tk) => s + tk.w, 0) + Math.max(0, ws.length - 1) * space;
    });
    inlineLabelW = 0;
    if (label && style.labelPosition !== 'above') {
      setSpacing(0);
      c.font = `600 ${0.74 * size}px ${labelFamily}`;
      inlineLabelW = c.measureText(label).width + 0.6 * size;
    }
  };
  measure();

  const padX = boxed ? (style.boxPaddingX ?? 0) : 0;
  const padY = boxed ? (style.boxPaddingY ?? 0) : 0;
  const stripe = style.stripe === 'act';
  const safe = safeRect(style.safeArea, W, H);
  const maxW = Math.min((style.maxWidthPct / 100) * W, safe.x1 - safe.x0);
  const natural = () =>
    inlineLabelW + Math.max(0, ...lineW) + (2 * padX + (stripe ? 0.35 : 0)) * size;
  if (natural() > maxW) {
    size *= maxW / natural();
    measure();
  }
  const linesW = Math.max(0, ...lineW);
  const lineH = style.lineHeight * size;
  const leftPad = (padX + (stripe ? 0.35 : 0)) * size;
  const contentW = inlineLabelW + linesW;
  const boxW = style.box === 'fullWidth' ? W : contentW + leftPad + padX * size;
  const boxH = cue.lines.length * lineH + 2 * padY * size;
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

  // Keep the text inside the safe area (the full-width bar itself may span the frame).
  const chipH = label && style.labelPosition === 'above' ? 0.62 * size * 1.36 + 0.35 * size : 0;
  if (style.box !== 'fullWidth') {
    boxX = Math.max(safe.x0, Math.min(boxX, safe.x1 - boxW));
  }
  boxY = Math.max(safe.y0 + chipH, Math.min(boxY, safe.y1 - boxH));

  c.save();
  c.globalAlpha = alpha;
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
    const radius = (style.boxRadius ?? (style.box === 'pill' ? 0.5 : 0.1)) * size;
    c.fillStyle = rgba(style.boxColour ?? '#0f141c', style.boxOpacity ?? 0.88);
    c.beginPath();
    if (style.box === 'fullWidth') c.rect(boxX, boxY, boxW, boxH);
    else c.roundRect(boxX, boxY, boxW, boxH, radius);
    c.fill();
    if (stripe) {
      c.save();
      c.clip();
      c.fillStyle = o.actColour;
      c.fillRect(boxX, boxY, 0.28 * size, boxH);
      c.restore();
    }
  } else if (stripe) {
    c.fillStyle = o.actColour;
    c.fillRect(boxX, boxY, 0.28 * size, boxH);
  }

  // Label chip.
  if (label) {
    setSpacing(0);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    if (style.labelPosition === 'above') {
      const fs = 0.62 * size;
      c.font = `600 ${fs}px ${labelFamily}`;
      const lw = c.measureText(label).width + 1.1 * fs;
      const lh = fs * 1.36;
      const ly = boxY - 0.35 * size - lh;
      c.fillStyle = labelColour;
      c.beginPath();
      c.roundRect(boxX, ly, lw, lh, 0.15 * fs);
      c.fill();
      c.fillStyle = '#10151d';
      c.fillText(label, boxX + 0.55 * fs, ly + lh / 2);
    } else {
      c.font = `600 ${0.74 * size}px ${labelFamily}`;
      c.fillStyle = labelColour;
      c.fillText(label, boxX + leftPad, boxY + boxH / 2);
    }
  }

  // Words.
  const shadows = parseShadows(style.shadow, size, k1080);
  const linesX =
    style.box === 'fullWidth'
      ? style.align === 'left'
        ? inset
        : style.align === 'right'
          ? W - inset - linesW
          : (W - linesW) / 2
      : boxX + leftPad + inlineLabelW;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.lineJoin = 'round';
  c.miterLimit = 2;
  let caret: { x: number; y: number } | null = null;
  cue.lines.forEach((_, li) => {
    const lw = lineW[li] as number;
    let x =
      style.align === 'left'
        ? linesX
        : style.align === 'right'
          ? linesX + linesW - lw
          : linesX + (linesW - lw) / 2;
    const y = boxY + padY * size + (li + 0.5) * lineH;
    for (const tk of tokens.filter((k) => k.line === li)) {
      const wt = times[tk.word] as WordTiming;
      let text = tk.text;
      let wordAlpha = 1;
      if (style.animIn === 'typewriter') {
        if (t < wt.start) {
          x += tk.w + space;
          continue;
        }
        const frac = Math.min(1, (t - wt.start) / Math.max(0.05, wt.end - wt.start));
        text = text.slice(0, Math.max(1, Math.round(text.length * frac)));
      } else if (style.animIn === 'wordByWord') {
        wordAlpha = Math.min(1, Math.max(0, (t - wt.start) / 0.12));
        if (wordAlpha <= 0) {
          x += tk.w + space;
          continue;
        }
      }
      let colour = tk.emph && style.emphasisStyle === 'colour' ? emphColour : textColour;
      const current = t >= wt.start && t < wt.end + 0.04;
      if (style.highlightMode === 'word') {
        if (current) colour = hiColour;
        else if (t < wt.start) wordAlpha *= style.futureOpacity ?? 0.55;
      } else if (style.highlightMode === 'wordFill' && t >= wt.end) colour = hiColour;

      setSpacing(style.letterSpacing * size);
      c.font = fontFor(size, tk.emph);
      c.globalAlpha = alpha * wordAlpha;
      for (const sh of shadows) {
        c.shadowColor = sh.colour;
        c.shadowOffsetX = sh.x;
        c.shadowOffsetY = sh.y;
        c.shadowBlur = sh.blur;
        c.fillStyle = colour;
        c.fillText(text, x, y);
      }
      c.shadowColor = 'transparent';
      c.shadowBlur = 0;
      c.shadowOffsetX = 0;
      c.shadowOffsetY = 0;
      if (style.strokeWidth > 0) {
        c.strokeStyle = style.strokeColour ?? '#000000';
        c.lineWidth = 2 * style.strokeWidth * k1080;
        c.strokeText(text, x, y);
      }
      c.fillStyle = colour;
      c.fillText(text, x, y);
      if (style.highlightMode === 'wordFill' && current) {
        // Sweep: the spoken share of the current word in the highlight colour.
        const frac = Math.min(1, Math.max(0, (t - wt.start) / Math.max(0.05, wt.end - wt.start)));
        c.save();
        c.beginPath();
        c.rect(x, y - lineH, tk.w * frac, 2 * lineH);
        c.clip();
        c.fillStyle = hiColour;
        c.fillText(text, x, y);
        c.restore();
      }
      if (tk.emph && style.emphasisStyle === 'underline') {
        c.fillStyle = colour;
        c.fillRect(x, y + 0.5 * size, c.measureText(text).width, Math.max(1, 0.08 * size));
      }
      const drawnW = text === tk.text ? tk.w : c.measureText(text).width;
      caret = { x: x + drawnW, y };
      x += tk.w + space;
    }
  });

  if (style.animIn === 'typewriter' && style.caret && Math.floor(t * 2) % 2 === 0) {
    const at = caret ?? { x: linesX, y: boxY + padY * size + 0.5 * lineH };
    c.globalAlpha = alpha;
    c.fillStyle = resolveColour(style.caretColour, o.actColour, textColour);
    c.fillRect(at.x + 0.08 * size, at.y - 0.55 * size, 0.42 * size, 1.1 * size);
  }
  c.restore();
}
