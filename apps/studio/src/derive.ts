/**
 * The Studio's pipeline (SPEC §6 data flow): every stage is a pure function of its inputs and is
 * memoised on them by identity, so a change only re-runs the stages downstream of it. No DOM here,
 * so the export worker (M6) can run the same code.
 */
import {
  type Act,
  alignBeats,
  type AlignResult,
  analyseLogo,
  type Aspect,
  type Beat,
  buildTimeline,
  chunkSubtitles,
  artBounds,
  buildLogoArt,
  type ComposedPrompt,
  composeProjectPrompts,
  cueOptions,
  type FitResult,
  type LogoAnalysis,
  type LogoArt,
  layoutLogo,
  type Pin,
  type ProjectPath,
  planProjectPath,
  resolveActiveStyle,
  type RgbaImage,
  type Settings,
  type SubtitleCue,
  type SubtitleStyle,
  type Timeline,
  type WordTiming,
  withTimes,
  tileAspect,
} from '@hindsight/core';
import type { Derived } from '@hindsight/render';

/** Memoises on argument identity (Object.is), keeping the last result. */
function memo<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let last: { args: A; value: R } | null = null;
  return (...args: A) => {
    if (
      last &&
      last.args.length === args.length &&
      last.args.every((a, i) => Object.is(a, args[i]))
    )
      return last.value;
    const value = fn(...args);
    last = { args, value };
    return value;
  };
}

export type Stage<T> = { ok: true; value: T } | { ok: false; error: string };

function attempt<T>(f: () => T): Stage<T> {
  try {
    return { ok: true, value: f() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export interface TimingInput {
  source: 'words' | 'cues';
  words: WordTiming[];
}

/** Script words aligned to the voiceover's timed words (SPEC §8.6). */
export const stageAlign = memo(
  (beats: Beat[], timing: TimingInput | null): Stage<AlignResult> | null => {
    if (!timing || !beats.length) return null;
    return attempt(() => alignBeats(beats, timing.words, { source: timing.source }));
  },
);

export const stagePrompts = memo(
  (
    beats: Beat[],
    acts: Act[],
    styleBlock: string,
    prompts: Settings['prompts'],
    shape: Aspect,
  ): ComposedPrompt[] => composeProjectPrompts(beats, acts, styleBlock, prompts, shape),
);

/** The logo in its palette colours, for the Uniform reveal. */
export const stageLogoArt = memo((analysis: LogoAnalysis): LogoArt =>
  buildLogoArt(analysis.mask, analysis.palette),
);

/** Uniform lays tiles in straight rows (no brick offset), so edges line up with straight logos. */
const layoutFor = memo(
  (layout: Settings['layout'], shape: Settings['reveal']['shape']): Settings['layout'] =>
    shape !== 'free' && layout.brickOffset !== 0 ? { ...layout, brickOffset: 0 } : layout,
);

export const stageAnalysis = memo(
  (
    image: RgbaImage | null,
    colourCount: Settings['palette']['colourCount'],
    seed: number,
    backgroundHex: string | undefined,
  ): Stage<LogoAnalysis> | null => {
    if (!image) return null;
    return attempt(() =>
      analyseLogo(
        image,
        { palette: { colourCount } } as Settings,
        seed,
        backgroundHex ? { backgroundHex } : {},
      ),
    );
  },
);

export const stageLayout = memo(
  (
    analysis: LogoAnalysis,
    n: number,
    layout: Settings['layout'],
    margin: number,
    wordmarkSpace: number,
    aspect: Aspect,
  ): Stage<FitResult> =>
    attempt(() =>
      layoutLogo(analysis, n, {
        layout,
        reveal: { margin, wordmarkSpace },
        export: { aspect },
      } as Settings),
    ),
);

export const stagePath = memo(
  (
    layout: FitResult,
    analysis: LogoAnalysis,
    beats: Beat[],
    acts: Act[],
    actSettings: Settings['acts'],
    pathSettings: Settings['path'],
    seed: number,
    pins: Pin[],
    regionOrder: string[] | null,
    actColours: Record<string, string>,
  ): Stage<ProjectPath> =>
    attempt(() => {
      const input: Parameters<typeof planProjectPath>[0] = {
        layout,
        palette: analysis.palette.entries,
        beats,
        scriptActs: acts,
        settings: { acts: actSettings, path: pathSettings } as Settings,
        seed,
        pins,
        actColours,
      };
      if (regionOrder) input.regionOrder = regionOrder;
      return planProjectPath(input);
    }),
);

/**
 * Beats in script order with times: aligned times when there's a voiceover timing file, otherwise
 * estimates or fixed holds laid end to end.
 */
export const stageTimed = memo(
  (
    beats: Beat[],
    align: AlignResult | null,
    timingMode: 'estimate' | 'fixed',
    timing: Settings['timing'],
  ): Beat[] => {
    if (!beats.length) return beats;
    if (align && align.beats.every((b) => b.start !== undefined && b.end !== undefined))
      return align.beats;
    return withTimes(beats, { timing } as Settings, timingMode);
  },
);

/** The mosaic reveal frames the logo itself (it can reach past the tiles when there are few). */
const stageMosaicLayout = memo((layout: FitResult, art: LogoArt): FitResult => {
  const b = artBounds(art);
  if (!b) return layout;
  const l = layout.bounds;
  return {
    ...layout,
    bounds: {
      minX: Math.min(l.minX, b.minX),
      minY: Math.min(l.minY, b.minY),
      maxX: Math.max(l.maxX, b.maxX),
      maxY: Math.max(l.maxY, b.maxY),
    },
  };
});

/** The timeline for the path, with each beat's time taken from the timed beats by id. */
export const stageTimeline = memo(
  (
    path: ProjectPath,
    layout: FitResult,
    timed: Beat[],
    settings: Settings,
    aspect: Aspect,
  ): Stage<{ beats: Beat[]; timeline: Timeline }> =>
    attempt(() => {
      const byId = new Map(timed.map((b) => [b.id, b]));
      const beats = path.beats.map((b) => {
        const t = byId.get(b.id);
        const out: Beat = { ...b };
        if (t?.start !== undefined) out.start = t.start;
        if (t?.end !== undefined) out.end = t.end;
        if (t?.timingConfidence) out.timingConfidence = t.timingConfidence;
        return out;
      });
      const timeline = buildTimeline({ beats, path: path.plan, layout, settings, aspect });
      return { beats, timeline };
    }),
);

export const stageCues = memo(
  (
    beats: Beat[],
    words: Map<string, WordTiming[]> | undefined,
    settings: Settings,
    customStyles: SubtitleStyle[],
    aspect: Aspect,
  ): SubtitleCue[] => {
    const style = resolveActiveStyle(settings, aspect, undefined, customStyles);
    if (!style) return [];
    return chunkSubtitles(beats, words, cueOptions(style, settings));
  },
);

const stageDerived = memo(
  (
    layout: FitResult,
    path: ProjectPath,
    beats: Beat[],
    timeline: Timeline,
    cues: SubtitleCue[],
    logo: LogoArt,
  ): Derived => ({
    layout,
    path: path.plan,
    beats,
    acts: path.acts,
    timeline,
    cues,
    logo,
  }),
);

export interface DeriveInput {
  beats: Beat[];
  acts: Act[];
  styleBlock: string;
  logoImage: RgbaImage | null;
  backgroundHex: string | undefined;
  settings: Settings;
  seed: number;
  pins: Pin[];
  regionOrder: string[] | null;
  actColours: Record<string, string>;
  timingMode: 'estimate' | 'fixed';
  timing: TimingInput | null;
  customStyles: SubtitleStyle[];
}

export interface DeriveResult {
  prompts: ComposedPrompt[];
  /** Beats in script order with times (aligned, estimated or fixed). */
  timed: Beat[];
  /** Subtitle cues for the active style (exports work without a logo). */
  cues: SubtitleCue[];
  align: Stage<AlignResult> | null;
  analysis: Stage<LogoAnalysis> | null;
  layout: Stage<FitResult> | null;
  path: Stage<ProjectPath> | null;
  timeline: Stage<{ beats: Beat[]; timeline: Timeline }> | null;
  derived: Derived | null;
  /** First error from any stage, for the empty viewer. */
  error: string | null;
}

export function derive(input: DeriveInput): DeriveResult {
  const s = input.settings;
  const aspect = s.export.aspect;
  const { beats, acts } = input;
  const alignStage = stageAlign(beats, input.timing);
  const align = alignStage?.ok ? alignStage.value : null;
  const timed = stageTimed(beats, align, input.timingMode, s.timing);
  const cues = stageCues(timed, align?.words, s, input.customStyles, aspect);
  const out: DeriveResult = {
    prompts: stagePrompts(beats, acts, input.styleBlock, s.prompts, tileAspect(s)),
    timed,
    cues,
    align: alignStage,
    analysis: stageAnalysis(
      input.logoImage,
      s.palette.colourCount,
      input.seed,
      input.backgroundHex,
    ),
    layout: null,
    path: null,
    timeline: null,
    derived: null,
    error: null,
  };
  const fail = (st: { ok: false; error: string }) => {
    out.error = st.error;
    return out;
  };
  if (out.analysis && !out.analysis.ok) return fail(out.analysis);
  if (!beats.length || !out.analysis) return out;
  out.layout = stageLayout(
    out.analysis.value,
    beats.length,
    layoutFor(s.layout, s.reveal.shape),
    s.reveal.margin,
    s.reveal.wordmarkSpace,
    aspect,
  );
  if (!out.layout.ok) return fail(out.layout);
  out.path = stagePath(
    out.layout.value,
    out.analysis.value,
    beats,
    acts,
    s.acts,
    s.path,
    input.seed,
    input.pins,
    input.regionOrder,
    input.actColours,
  );
  if (!out.path.ok) return fail(out.path);
  out.timeline = stageTimeline(
    out.path.value,
    s.reveal.shape === 'mosaic'
      ? stageMosaicLayout(out.layout.value, stageLogoArt(out.analysis.value))
      : out.layout.value,
    timed,
    s,
    aspect,
  );
  if (!out.timeline.ok) return fail(out.timeline);
  out.derived = stageDerived(
    out.layout.value,
    out.path.value,
    out.timeline.value.beats,
    out.timeline.value.timeline,
    cues,
    stageLogoArt(out.analysis.value),
  );
  return out;
}
