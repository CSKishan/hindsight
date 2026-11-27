/**
 * Subtitle writers (SPEC §12.5): SRT and VTT (plain text; VTT may keep <b> for emphasis) and
 * ASS (the active style mapped to an ASS style; karaoke as \k tags; emphasis as inline overrides).
 */
import type { SubtitleCue } from '../schema.ts';
import { type Aspect, type ResolvedStyle, resolveStyle, type SubtitleStyle } from './presets.ts';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function clock(seconds: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor((ms % 3600000) / 60000))}:${pad(Math.floor((ms % 60000) / 1000))}${sep}${pad(ms % 1000, 3)}`;
}

export function toSrt(cues: SubtitleCue[]): string {
  return cues
    .map(
      (c, i) =>
        `${i + 1}\n${clock(c.start, ',')} --> ${clock(c.end, ',')}\n${c.lines.join('\n')}\n`,
    )
    .join('\n');
}

const escVtt = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Applies `wrap(segment, emphasised)` over a cue's lines using its emphasis ranges. */
function mapSegments(
  cue: SubtitleCue,
  wrap: (s: string, emph: boolean) => string,
  lineSep: string,
): string {
  let offset = 0;
  return cue.lines
    .map((line) => {
      const start = offset;
      offset += line.length + 1;
      const cuts = new Set([0, line.length]);
      for (const [a, b] of cue.emphasis) {
        if (b <= start || a >= start + line.length) continue;
        cuts.add(Math.max(0, a - start));
        cuts.add(Math.min(line.length, b - start));
      }
      const pts = [...cuts].sort((x, y) => x - y);
      let out = '';
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k] as number;
        const b = pts[k + 1] as number;
        const mid = start + (a + b) / 2;
        const emph = cue.emphasis.some(([x, y]) => x <= mid && y >= mid);
        out += wrap(line.slice(a, b), emph);
      }
      return out;
    })
    .join(lineSep);
}

export function toVtt(cues: SubtitleCue[], opts: { boldEmphasis?: boolean } = {}): string {
  const body = cues
    .map((c) => {
      const text = opts.boldEmphasis
        ? mapSegments(c, (s, e) => (e ? `<b>${escVtt(s)}</b>` : escVtt(s)), '\n')
        : escVtt(c.lines.join('\n'));
      return `${clock(c.start, '.')} --> ${clock(c.end, '.')}\n${text}\n`;
    })
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

// ---------------------------------------------------------------- ASS

/** "#rrggbb" + opacity → "&HAABBGGRR" (AA = transparency). */
export function assColour(hex: string, opacity = 1): string {
  const h = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  const alpha = Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255);
  return `&H${alpha.toString(16).padStart(2, '0')}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
}
const inlineColour = (hex: string) => assColour(hex).replace(/^&H00/, '&H') + '&';

function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  return `${Math.floor(cs / 360000)}:${pad(Math.floor((cs % 360000) / 6000))}:${pad(Math.floor((cs % 6000) / 100))}.${pad(cs % 100)}`;
}

/** Parses the first rgba()/hex colour in a CSS shadow, for ASS BackColour. */
function shadowColour(css: string): { hex: string; opacity: number } | null {
  if (!css || css === 'none') return null;
  const rgba = css.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\)/);
  if (rgba) {
    const hex =
      '#' +
      [rgba[1], rgba[2], rgba[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('');
    return { hex, opacity: rgba[4] === undefined ? 1 : Number(rgba[4]) };
  }
  const h = css.match(/#[0-9a-f]{6}/i);
  return h ? { hex: h[0], opacity: 1 } : { hex: '#000000', opacity: 0.6 };
}

function alignment(style: ResolvedStyle): number {
  const col = style.align === 'left' ? 1 : style.align === 'right' ? 3 : 2;
  const row = style.position === 'top' ? 6 : style.position === 'middle' ? 3 : 0;
  return col + row;
}

function applyCase(s: string, c: SubtitleStyle['case']): string {
  if (c === 'upper') return s.toUpperCase();
  if (c === 'title') return s.replace(/\b(\p{L})/gu, (m) => m.toUpperCase());
  return s;
}

const escAss = (s: string) => s.replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')');

export interface AssOptions {
  aspect: Aspect;
  /** The act colour for a cue (resolves 'act' colour references). */
  actColour: (beatId: string) => string;
  title?: string;
}

export const ASS_STYLE_FORMAT =
  'Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';
export const ASS_EVENT_FORMAT =
  'Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text';

/** Karaoke durations in centiseconds; they always sum to the cue duration. */
export function karaokeDurations(cue: SubtitleCue): number[] {
  const words = cue.words ?? [];
  const total = Math.round((cue.end - cue.start) * 100);
  if (!words.length) return [total];
  // Boundaries relative to the cue start: [lead-in, word starts…, end].
  const bounds = [
    0,
    ...words.map((w) => Math.min(Math.max(w.start - cue.start, 0), cue.end - cue.start)),
    cue.end - cue.start,
  ];
  const cs = bounds.map((b) => Math.round(b * 100));
  for (let i = 1; i < cs.length; i++) cs[i] = Math.max(cs[i] as number, cs[i - 1] as number);
  cs[cs.length - 1] = total;
  const out: number[] = [];
  for (let i = 1; i < cs.length; i++) out.push((cs[i] as number) - (cs[i - 1] as number));
  return out; // out[0] is the lead-in before the first word
}

export function toAss(cues: SubtitleCue[], style: SubtitleStyle, opts: AssOptions): string {
  const s = resolveStyle(style, opts.aspect);
  const [W, H] = opts.aspect === '9:16' ? [1080, 1920] : [1920, 1080];
  const fontSize = Math.round((s.sizePct / 100) * H);
  const firstAct = cues[0] ? opts.actColour(cues[0].beatId) : '#ffffff';
  const resolve = (c: string | undefined, beatId: string, fallback: string) =>
    !c ? fallback : c === 'act' ? opts.actColour(beatId) : c;
  const scale = H / 1080;

  const boxed = s.box !== 'none';
  const shadow = shadowColour(s.shadow);
  const primary = assColour(s.colour === 'act' ? firstAct : s.colour);
  const karaoke = s.highlightMode !== 'none';
  const secondary = karaoke
    ? assColour(s.colour === 'act' ? firstAct : s.colour, s.futureOpacity ?? 0.55)
    : primary;
  const outlineColour = boxed
    ? assColour(s.boxColour ?? '#000000', s.boxOpacity ?? 1)
    : assColour(s.strokeColour ?? '#000000');
  const backColour = boxed
    ? assColour(s.boxColour ?? '#000000', s.boxOpacity ?? 1)
    : shadow
      ? assColour(shadow.hex, shadow.opacity)
      : assColour('#000000', 0);
  const outline = boxed
    ? Math.round((s.boxPaddingY ?? 0.3) * fontSize)
    : Math.round(s.strokeWidth * scale);
  const shadowDepth = !boxed && shadow ? Math.max(1, Math.round(2 * scale)) : 0;
  const sidePct =
    s.align === 'left' || s.align === 'right' ? (s.insetPct ?? 5) : (100 - s.maxWidthPct) / 2;
  const marginLR = Math.round((sidePct / 100) * W);
  const marginV = Math.round((s.offsetPct / 100) * H);
  const name = style.name.replace(/,/g, ' ');

  const styleLine = [
    name,
    style.font,
    fontSize,
    primary,
    secondary,
    outlineColour,
    backColour,
    style.weight >= 600 ? -1 : 0,
    0,
    0,
    0,
    100,
    100,
    Math.round(style.letterSpacing * fontSize * 100) / 100,
    0,
    boxed ? 3 : 1,
    outline,
    shadowDepth,
    alignment(s),
    marginLR,
    marginLR,
    marginV,
    1,
  ].join(',');

  const anim = (): string => {
    const fadeIn = s.animIn === 'fade' || s.animIn === 'slideUp' ? s.animMs : 0;
    const fadeOut = s.animOut === 'fade' ? s.animMs : 0;
    let t = fadeIn || fadeOut ? `\\fad(${fadeIn},${fadeOut})` : '';
    if (s.animIn === 'pop') t += `\\fscx85\\fscy85\\t(0,${s.animMs},\\fscx100\\fscy100)`;
    return t;
  };

  const events = cues.map((cue) => {
    const act = opts.actColour(cue.beatId);
    const emphColour = resolve(style.emphasisColour, cue.beatId, act);
    const baseColour = style.colour === 'act' ? act : style.colour;
    let head = anim();
    if (style.colour === 'act') head += `\\1c${inlineColour(act)}`;
    let text: string;
    if (karaoke) {
      const ks = karaokeDurations(cue);
      const tag = s.highlightMode === 'wordFill' ? 'kf' : 'k';
      const words = cue.words ?? [];
      const lineEnds = new Set<number>();
      let count = 0;
      for (const line of cue.lines) {
        count += line.split(/\s+/).filter(Boolean).length;
        lineEnds.add(count);
      }
      text =
        (ks[0] ? `{\\${tag}${ks[0]}}` : '') +
        words
          .map(
            (w, i) =>
              `{\\${tag}${ks[i + 1]}}${escAss(applyCase(w.text, style.case))}${i < words.length - 1 ? (lineEnds.has(i + 1) ? '\\N' : ' ') : ''}`,
          )
          .join('');
    } else {
      text = mapSegments(
        cue,
        (seg, emph) => {
          const t = escAss(applyCase(seg, style.case));
          if (!emph || style.emphasisStyle === 'none') return t;
          if (style.emphasisStyle === 'underline') return `{\\u1}${t}{\\u0}`;
          if (style.emphasisStyle === 'scale')
            return `{\\fscx115\\fscy115}${t}{\\fscx100\\fscy100}`;
          return `{\\1c${inlineColour(emphColour)}}${t}{\\1c${inlineColour(baseColour)}}`;
        },
        '\\N',
      );
    }
    if (style.showLabel && cue.label) {
      const lc = inlineColour(resolve(style.labelColour, cue.beatId, act));
      const font = style.labelFont ? `\\fn${style.labelFont}` : '';
      const label = `{\\1c${lc}${font}}${escAss(cue.label)}{\\1c${inlineColour(baseColour)}\\fn${style.font}}`;
      text = style.labelPosition === 'above' ? `${label}\\N${text}` : `${label}  ${text}`;
    }
    if (head) text = `{${head}}${text}`;
    return `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},${name},,0,0,0,,${text}`;
  });

  return [
    '[Script Info]',
    `; Generated by Hindsight. Style: ${style.name} (${opts.aspect}).`,
    `Title: ${opts.title ?? 'Hindsight subtitles'}`,
    'ScriptType: v4.00+',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    '',
    '[V4+ Styles]',
    `Format: ${ASS_STYLE_FORMAT}`,
    `Style: ${styleLine}`,
    '',
    '[Events]',
    `Format: ${ASS_EVENT_FORMAT}`,
    ...events,
    '',
  ].join('\n');
}
