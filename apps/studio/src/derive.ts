/**
 * The Studio's pipeline (SPEC §6 data flow): every stage is a pure function of its inputs and is
 * memoised on them by identity, so a change only re-runs the stages downstream of it. No DOM here,
 * so the export worker (M6) can run the same code.
 */
import {
  type Act,
  analyseLogo,
  type Aspect,
  type Beat,
  buildBeats,
  buildTimeline,
  chunkSubtitles,
  cueOptions,
  type LogoAnalysis,
  layoutLogo,
  parseScript,
  type Pin,
  type ProjectPath,
  placeholderScript,
  planProjectPath,
  resolveActiveStyle,
  type RgbaImage,
  type Settings,
  type SubtitleCue,
  type Timeline,
  withTimes,
} from '@hindsight/core';
import type { Derived } from '@hindsight/render';
import type { FitResult } from '@hindsight/core';

export type BeatsSource =
  | { kind: 'placeholder'; count: number; acts: number }
  | { kind: 'script'; name: string; text: string };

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

export const stageBeats = memo(
  (
    source: BeatsSource | null,
    beatSettings: Settings['beats'],
  ): Stage<{
    beats: Beat[];
    acts: Act[];
  }> | null => {
    if (!source) return null;
    return attempt(() => {
      const text =
        source.kind === 'placeholder' ? placeholderScript(source.count, source.acts) : source.text;
      const built = buildBeats(parseScript(text), { beats: beatSettings } as Settings);
      if (!built.beats.length) throw new Error('The script has no beats.');
      return { beats: built.beats, acts: built.acts };
    });
  },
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
  ): Stage<FitResult> =>
    attempt(() =>
      layoutLogo(analysis, n, {
        layout,
        reveal: { margin, wordmarkSpace },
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

export const stageTimeline = memo(
  (
    path: ProjectPath,
    layout: FitResult,
    timingMode: 'estimate' | 'fixed',
    settings: Settings,
    aspect: Aspect,
  ): Stage<{ beats: Beat[]; timeline: Timeline }> =>
    attempt(() => {
      const beats = withTimes(path.beats, settings, timingMode);
      const timeline = buildTimeline({ beats, path: path.plan, layout, settings, aspect });
      return { beats, timeline };
    }),
);

export const stageCues = memo(
  (beats: Beat[], subtitles: Settings['subtitles'], settings: Settings, aspect: Aspect) => {
    const style = resolveActiveStyle(settings, aspect);
    if (!style) return [] as SubtitleCue[];
    // M4 renders word-mode presets as Clean pill, so cue them as lines too.
    const opts = cueOptions(style, settings);
    if (opts.mode === 'words') opts.mode = 'lines';
    void subtitles;
    return chunkSubtitles(beats, undefined, opts);
  },
);

const stageDerived = memo(
  (
    layout: FitResult,
    path: ProjectPath,
    beats: Beat[],
    timeline: Timeline,
    cues: SubtitleCue[],
  ): Derived => ({
    layout,
    path: path.plan,
    beats,
    acts: path.acts,
    timeline,
    cues,
  }),
);

export interface DeriveInput {
  beatsSource: BeatsSource | null;
  logoImage: RgbaImage | null;
  backgroundHex: string | undefined;
  settings: Settings;
  seed: number;
  pins: Pin[];
  regionOrder: string[] | null;
  actColours: Record<string, string>;
  timingMode: 'estimate' | 'fixed';
}

export interface DeriveResult {
  beats: Stage<{ beats: Beat[]; acts: Act[] }> | null;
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
  const out: DeriveResult = {
    beats: stageBeats(input.beatsSource, s.beats),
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
  if (out.beats && !out.beats.ok) return fail(out.beats);
  if (out.analysis && !out.analysis.ok) return fail(out.analysis);
  if (!out.beats || !out.analysis) return out;
  const { beats, acts } = out.beats.value;
  out.layout = stageLayout(
    out.analysis.value,
    beats.length,
    s.layout,
    s.reveal.margin,
    s.reveal.wordmarkSpace,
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
  out.timeline = stageTimeline(out.path.value, out.layout.value, input.timingMode, s, aspect);
  if (!out.timeline.ok) return fail(out.timeline);
  const cues = stageCues(out.timeline.value.beats, s.subtitles, s, aspect);
  out.derived = stageDerived(
    out.layout.value,
    out.path.value,
    out.timeline.value.beats,
    out.timeline.value.timeline,
    cues,
  );
  return out;
}
