/**
 * Subtitle style presets (SPEC §12.2–12.3). Default values are ported verbatim from the
 * `PRESETS` array in reference/hindsight-subtitles.html, which is the source of truth for preset
 * defaults (CLAUDE.md). Values that differ per aspect are `{ '16:9': x, '9:16': y }`.
 */
export type Aspect = '16:9' | '9:16';
export type PerAspect<T> = T | { '16:9': T; '9:16': T };
/** A hex colour or 'act' (the current act's colour). */
export type ColourRef = string;

export interface SubtitleStyle {
  id: string;
  name: string;
  best?: string;
  /** Custom styles: the preset they started from. */
  basedOn?: string;
  font: string;
  weight: number;
  sizePct: PerAspect<number>;
  case: 'asIs' | 'upper' | 'title';
  letterSpacing: number;
  lineHeight: number;
  colour: ColourRef;
  emphasisStyle: 'colour' | 'underline' | 'scale' | 'none';
  emphasisColour?: ColourRef;
  highlightMode: 'none' | 'word' | 'wordFill';
  highlightColour?: ColourRef;
  /** Opacity of words not yet spoken (karaoke). */
  futureOpacity?: number;
  strokeWidth: number;
  strokeColour?: string;
  /** CSS text-shadow, as in the reference ('none' for no shadow). */
  shadow: string;
  box: 'none' | 'pill' | 'bar' | 'fullWidth';
  boxColour?: string;
  boxOpacity?: number;
  /** In em. */
  boxRadius?: number;
  boxPaddingX?: number;
  boxPaddingY?: number;
  stripe: 'none' | 'act';
  showLabel: boolean;
  labelPosition?: 'inline-left' | 'above';
  labelColour?: ColourRef;
  labelFont?: string;
  caret?: boolean;
  caretColour?: ColourRef;
  position: 'bottom' | 'middle' | 'top';
  offsetPct: PerAspect<number>;
  align: 'left' | 'center' | 'right';
  insetPct?: number;
  maxWidthPct: PerAspect<number>;
  mode: 'lines' | 'words';
  maxChars?: PerAspect<number>;
  maxLines: number;
  wordsPerCue?: number;
  animIn: 'none' | 'fade' | 'pop' | 'slideUp' | 'typewriter' | 'wordByWord';
  animOut: 'none' | 'fade' | 'pop' | 'slideUp' | 'typewriter' | 'wordByWord';
  animMs: number;
  safeArea: 'none' | 'youtube16x9' | 'shorts9x16';
}

export const PRESETS: readonly SubtitleStyle[] = [
  {
    id: 'clean-pill',
    name: 'Clean pill',
    best: 'Long-form, the mockup look',
    font: 'DM Sans',
    weight: 700,
    sizePct: { '16:9': 4.6, '9:16': 2.55 },
    case: 'asIs',
    letterSpacing: 0,
    lineHeight: 1.22,
    colour: '#ffffff',
    emphasisStyle: 'colour',
    emphasisColour: 'act',
    highlightMode: 'none',
    strokeWidth: 0,
    shadow: 'none',
    box: 'pill',
    boxColour: '#0f141c',
    boxOpacity: 0.88,
    boxRadius: 0.55,
    boxPaddingX: 0.75,
    boxPaddingY: 0.38,
    stripe: 'none',
    showLabel: true,
    labelPosition: 'inline-left',
    labelColour: 'act',
    labelFont: 'IBM Plex Mono',
    position: 'bottom',
    offsetPct: { '16:9': 6, '9:16': 24 },
    align: 'center',
    maxWidthPct: 88,
    mode: 'lines',
    maxChars: { '16:9': 42, '9:16': 22 },
    maxLines: 2,
    animIn: 'fade',
    animOut: 'fade',
    animMs: 180,
    safeArea: 'youtube16x9',
  },
  {
    id: 'outline-bold',
    name: 'Outline bold',
    best: 'Busy images, classic YouTube',
    font: 'Montserrat',
    weight: 800,
    sizePct: { '16:9': 5.0, '9:16': 2.8 },
    case: 'asIs',
    letterSpacing: 0,
    lineHeight: 1.18,
    colour: '#ffffff',
    emphasisStyle: 'colour',
    emphasisColour: 'act',
    highlightMode: 'none',
    strokeWidth: 5,
    strokeColour: '#000000',
    shadow: '0 0.06em 0.18em rgba(0,0,0,.55)',
    box: 'none',
    stripe: 'none',
    showLabel: false,
    position: 'bottom',
    offsetPct: { '16:9': 7, '9:16': 24 },
    align: 'center',
    maxWidthPct: 90,
    mode: 'lines',
    maxChars: { '16:9': 40, '9:16': 20 },
    maxLines: 2,
    animIn: 'fade',
    animOut: 'fade',
    animMs: 120,
    safeArea: 'youtube16x9',
  },
  {
    id: 'karaoke',
    name: 'Karaoke',
    best: 'Long-form with word timings',
    font: 'DM Sans',
    weight: 700,
    sizePct: { '16:9': 4.6, '9:16': 2.55 },
    case: 'asIs',
    letterSpacing: 0,
    lineHeight: 1.22,
    colour: '#ffffff',
    emphasisStyle: 'underline',
    emphasisColour: '#ffffff',
    highlightMode: 'word',
    highlightColour: 'act',
    futureOpacity: 0.55,
    strokeWidth: 0,
    shadow: 'none',
    box: 'pill',
    boxColour: '#0f141c',
    boxOpacity: 0.88,
    boxRadius: 0.55,
    boxPaddingX: 0.75,
    boxPaddingY: 0.38,
    stripe: 'none',
    showLabel: true,
    labelPosition: 'inline-left',
    labelColour: 'act',
    labelFont: 'IBM Plex Mono',
    position: 'bottom',
    offsetPct: { '16:9': 6, '9:16': 24 },
    align: 'center',
    maxWidthPct: 88,
    mode: 'lines',
    maxChars: { '16:9': 42, '9:16': 22 },
    maxLines: 2,
    animIn: 'fade',
    animOut: 'fade',
    animMs: 180,
    safeArea: 'youtube16x9',
  },
  {
    id: 'pop-words',
    name: 'Pop words',
    best: 'Shorts (9:16)',
    font: 'Montserrat',
    weight: 900,
    sizePct: { '16:9': 8.2, '9:16': 4.9 },
    case: 'upper',
    letterSpacing: 0.01,
    lineHeight: 1.05,
    colour: '#ffffff',
    emphasisStyle: 'colour',
    emphasisColour: 'act',
    highlightMode: 'none',
    strokeWidth: 9,
    strokeColour: '#000000',
    shadow: '0 0.05em 0.2em rgba(0,0,0,.6)',
    box: 'none',
    stripe: 'none',
    showLabel: false,
    position: 'bottom',
    offsetPct: { '16:9': 18, '9:16': 30 },
    align: 'center',
    maxWidthPct: 86,
    mode: 'words',
    wordsPerCue: 2,
    maxLines: 2,
    animIn: 'pop',
    animOut: 'none',
    animMs: 120,
    safeArea: 'shorts9x16',
  },
  {
    id: 'lower-third',
    name: 'Lower third',
    best: 'Documentary feel, dates and places',
    font: 'DM Sans',
    weight: 600,
    sizePct: { '16:9': 3.9, '9:16': 2.3 },
    case: 'asIs',
    letterSpacing: 0,
    lineHeight: 1.25,
    colour: '#ffffff',
    emphasisStyle: 'colour',
    emphasisColour: 'act',
    highlightMode: 'none',
    strokeWidth: 0,
    shadow: 'none',
    box: 'bar',
    boxColour: '#10151d',
    boxOpacity: 0.9,
    boxRadius: 0.12,
    boxPaddingX: 0.8,
    boxPaddingY: 0.45,
    stripe: 'act',
    showLabel: true,
    labelPosition: 'above',
    labelColour: 'act',
    labelFont: 'IBM Plex Mono',
    position: 'bottom',
    offsetPct: { '16:9': 7, '9:16': 24 },
    align: 'left',
    insetPct: 5,
    maxWidthPct: { '16:9': 66, '9:16': 80 },
    mode: 'lines',
    maxChars: { '16:9': 46, '9:16': 24 },
    maxLines: 2,
    animIn: 'slideUp',
    animOut: 'fade',
    animMs: 220,
    safeArea: 'youtube16x9',
  },
  {
    id: 'typewriter',
    name: 'Typewriter',
    best: 'Tech and era-flavoured scenes',
    font: 'IBM Plex Mono',
    weight: 600,
    sizePct: { '16:9': 4.0, '9:16': 2.3 },
    case: 'asIs',
    letterSpacing: 0,
    lineHeight: 1.3,
    colour: '#f3f6ee',
    emphasisStyle: 'colour',
    emphasisColour: 'act',
    highlightMode: 'none',
    strokeWidth: 0,
    shadow: 'none',
    box: 'bar',
    boxColour: '#0b0f14',
    boxOpacity: 0.86,
    boxRadius: 0.15,
    boxPaddingX: 0.7,
    boxPaddingY: 0.4,
    stripe: 'none',
    showLabel: false,
    caret: true,
    caretColour: 'act',
    position: 'bottom',
    offsetPct: { '16:9': 6, '9:16': 24 },
    align: 'center',
    maxWidthPct: 88,
    mode: 'lines',
    maxChars: { '16:9': 40, '9:16': 20 },
    maxLines: 2,
    animIn: 'typewriter',
    animOut: 'fade',
    animMs: 0,
    safeArea: 'youtube16x9',
  },
  {
    id: 'minimal',
    name: 'Minimal',
    best: 'When the images should dominate',
    font: 'DM Sans',
    weight: 500,
    sizePct: { '16:9': 3.6, '9:16': 2.1 },
    case: 'asIs',
    letterSpacing: 0,
    lineHeight: 1.25,
    colour: '#ffffff',
    emphasisStyle: 'none',
    highlightMode: 'none',
    strokeWidth: 0,
    shadow: '0 0.05em 0.3em rgba(0,0,0,.9), 0 0 0.12em rgba(0,0,0,.8)',
    box: 'none',
    stripe: 'none',
    showLabel: false,
    position: 'bottom',
    offsetPct: { '16:9': 5, '9:16': 24 },
    align: 'center',
    maxWidthPct: 80,
    mode: 'lines',
    maxChars: { '16:9': 48, '9:16': 24 },
    maxLines: 2,
    animIn: 'fade',
    animOut: 'fade',
    animMs: 250,
    safeArea: 'youtube16x9',
  },
];

export function getPreset(id: string): SubtitleStyle | undefined {
  return PRESETS.find((p) => p.id === id);
}

export function perAspect<T>(v: PerAspect<T> | undefined, aspect: Aspect): T | undefined {
  if (v !== null && typeof v === 'object' && '16:9' in (v as object))
    return (v as { '16:9': T; '9:16': T })[aspect];
  return v as T | undefined;
}

/** A style with every per-aspect value resolved. */
export type ResolvedStyle = Omit<
  SubtitleStyle,
  'sizePct' | 'offsetPct' | 'maxWidthPct' | 'maxChars'
> & {
  sizePct: number;
  offsetPct: number;
  maxWidthPct: number;
  maxChars: number;
};

export function resolveStyle(
  style: SubtitleStyle,
  aspect: Aspect,
  fallbackMaxChars = 42,
): ResolvedStyle {
  return {
    ...style,
    sizePct: perAspect(style.sizePct, aspect) as number,
    offsetPct: perAspect(style.offsetPct, aspect) as number,
    maxWidthPct: perAspect(style.maxWidthPct, aspect) as number,
    maxChars: perAspect(style.maxChars, aspect) ?? fallbackMaxChars,
  };
}
