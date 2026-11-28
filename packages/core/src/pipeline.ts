/**
 * Pipeline steps over file contents (SPEC §3, §9). The CLI is a thin file-I/O layer over these,
 * and the Studio uses the same functions, so both produce identical files.
 */
import { buildBeats } from './beats/build.ts';
import { beatWarnings, type BeatWarning, calibrateWpm } from './beats/estimate.ts';
import { beatsFromSheet, readBeatSheet, writeBeatSheet } from './beatsheet.ts';
import { writeCsv } from './csv.ts';
import {
  type ImageInput,
  type OrderOptions,
  type OrderResult,
  orderImages,
} from './images/order.ts';
import { effectiveStyle } from './image-styles.ts';
import {
  composePrompts,
  DEFAULT_TEMPLATE,
  filenamePrefix,
  parsePromptsJsonl,
  toPromptsJsonl,
  toPromptsMarkdown,
  toPromptsTxt,
} from './prompts.ts';
import type { Act, Beat, OrderMode, SubtitleCue } from './schema.ts';
import { parseScript, type ParseIssue } from './script/parse.ts';
import { toTtsText } from './script/tts.ts';
import { promptImageSize, type Settings, tileAspect } from './settings.ts';
import { chunkSubtitles } from './subtitles/chunk.ts';
import { toAss, toSrt, toVtt } from './subtitles/formats.ts';
import { activeStyleId, cueOptions, resolveActiveStyle } from './subtitles/options.ts';
import { type Aspect, getPreset, PRESETS, type ResolvedStyle } from './subtitles/presets.ts';
import { alignBeats, type AlignResult, matchWarning } from './timing/align.ts';
import { parseTimingFile, timingWords } from './timing/parse.ts';

export class PipelineError extends Error {}

// ---------------------------------------------------------------- beats

export interface BeatsStep {
  beats: Beat[];
  acts: Act[];
  title?: string;
  beatsCsv: string;
  ttsTxt: string;
  warnings: BeatWarning[];
  issues: ParseIssue[];
}

export function runBeats(scriptText: string, settings: Settings): BeatsStep {
  const parsed = parseScript(scriptText);
  if (!parsed.beats.length)
    throw new PipelineError('The script has no beats. Separate beats with blank lines.');
  const built = buildBeats(parsed, settings);
  const out: BeatsStep = {
    beats: built.beats,
    acts: built.acts,
    beatsCsv: writeBeatSheet(built.beats, built.acts),
    ttsTxt: toTtsText(built.beats),
    warnings: beatWarnings(built.beats, settings.beats),
    issues: parsed.issues,
  };
  if (built.title !== undefined) out.title = built.title;
  return out;
}

// ---------------------------------------------------------------- prompts

export interface PromptsStep {
  jsonl: string;
  txt: string;
  /** A readable brief (prompts.md). */
  md: string;
  warnings: string[];
}

/**
 * Prompts from a beat sheet. With settings.prompts.imageStyle set to a built-in style, that style
 * replaces `styleBlock` (which may then be empty) and brings its own template unless `template`
 * differs from the default.
 */
export function runPrompts(
  beatsCsv: string,
  styleBlock: string,
  template: string,
  settings: Settings,
): PromptsStep {
  const sheet = readBeatSheet(beatsCsv);
  const { beats, acts } = beatsFromSheet(sheet, settings);
  const eff = effectiveStyle(
    { imageStyle: settings.prompts.imageStyle, template },
    styleBlock,
    DEFAULT_TEMPLATE,
  );
  const shape = tileAspect(settings);
  const prompts = composePrompts(beats, acts, eff.block, eff.template, shape);
  const opts = {
    seedSalt: settings.prompts.seedSalt,
    aspect: shape,
    ...promptImageSize(settings.prompts, shape),
    imageStyle: eff.style?.id ?? 'custom',
  };
  return {
    jsonl: toPromptsJsonl(prompts, beats, acts, opts),
    txt: toPromptsTxt(prompts),
    md: toPromptsMarkdown(prompts, beats, acts, { ...opts, style: eff.style }),
    warnings: prompts.filter((p) => p.warning).map((p) => p.warning as string),
  };
}

// ---------------------------------------------------------------- align

export interface AlignStepOptions {
  timingFileName?: string;
  /** Subtitle preset id for chunk sizes and ASS styling. */
  styleId?: string;
  aspect?: Aspect;
  /** The script, to recover emphasis (the beat sheet has none). */
  scriptText?: string;
}

export interface AlignStep {
  beats: Beat[];
  acts: Act[];
  cues: SubtitleCue[];
  beatsCsv: string;
  srt: string;
  vtt: string;
  ass: string;
  result: AlignResult;
  source: 'words' | 'cues';
  notices: string[];
  warning: string | null;
  wpmActual?: number;
}

export function runAlign(
  beatsCsv: string,
  timingText: string,
  settings: Settings,
  opts: AlignStepOptions = {},
): AlignStep {
  const sheet = readBeatSheet(beatsCsv);
  const fromSheet = beatsFromSheet(sheet, settings);
  const acts = fromSheet.acts;
  let beats = fromSheet.beats;
  if (opts.scriptText) {
    const fromScript = new Map(
      buildBeats(parseScript(opts.scriptText), settings).beats.map((b) => [b.id, b]),
    );
    beats = beats.map((b) => {
      const s = fromScript.get(b.id);
      return s && s.text === b.text ? { ...b, emphasis: s.emphasis } : b;
    });
  }
  const file = parseTimingFile(timingText, opts.timingFileName);
  const source = file.kind === 'words' ? 'words' : 'cues';
  const result = alignBeats(beats, timingWords(file), { source });
  beats = result.beats;
  const aspect = opts.aspect ?? '16:9';
  const style = getPreset(opts.styleId ?? activeStyleId(settings, aspect));
  if (!style)
    throw new PipelineError(
      `Unknown subtitle style "${opts.styleId}". Choose one of: ${PRESETS.map((p) => p.id).join(', ')}.`,
    );
  const r = resolveActiveStyle(settings, aspect, style.id) as ResolvedStyle;
  const cues = chunkSubtitles(beats, result.words, cueOptions(r, settings));
  const actColour = new Map(
    beats.map((b) => [b.id, acts.find((a) => a.id === b.actId)?.colourHex ?? '#ffffff']),
  );
  const out: AlignStep = {
    beats,
    acts,
    cues,
    beatsCsv: writeBeatSheet(beats, acts, sheet.extraColumns),
    srt: toSrt(cues),
    vtt: toVtt(cues),
    ass: toAss(cues, style, { aspect, actColour: (id) => actColour.get(id) ?? '#ffffff' }),
    result,
    source,
    notices: file.notices,
    warning: matchWarning(result, settings.timing.alignWarn),
  };
  const wpm = calibrateWpm(beats, settings.beats);
  if (wpm !== undefined) out.wpmActual = wpm;
  return out;
}

// ---------------------------------------------------------------- images

export interface ImagesStep {
  result: OrderResult;
  mappingCsv: string;
  /** Renamed copies: original file name → `beat_037.png`. */
  renames: Array<{ from: string; to: string }>;
}

export interface ImagesStepOptions extends Omit<OrderOptions, 'beatPrompts'> {
  promptsJsonl?: string;
}

export function runImages(
  images: ImageInput[],
  beatsCsv: string,
  settings: Settings,
  opts: ImagesStepOptions = {},
): ImagesStep {
  const { beats } = beatsFromSheet(readBeatSheet(beatsCsv), settings);
  const orderOpts: OrderOptions = {
    mode: opts.mode ?? settings.images.orderMode,
    promptMatchMin: opts.promptMatchMin ?? settings.images.promptMatchMin,
    tieWindow: opts.tieWindow ?? settings.images.tieWindow,
    tile: tileAspect(settings),
  };
  if (opts.startAt !== undefined) orderOpts.startAt = opts.startAt;
  if (opts.manualOrder) orderOpts.manualOrder = opts.manualOrder;
  if (opts.occupied) orderOpts.occupied = opts.occupied;
  if (opts.promptsJsonl) {
    orderOpts.beatPrompts = new Map(
      parsePromptsJsonl(opts.promptsJsonl).map((p) => [p.beat_id, p.prompt]),
    );
  }
  const result = orderImages(images, beats, orderOpts);
  const byBeat = new Map(result.images.filter((i) => i.beatId).map((i) => [i.beatId as string, i]));
  const rows: string[][] = [['beat_id', 'number', 'image_file', 'order_mode', 'confidence']];
  const renames: Array<{ from: string; to: string }> = [];
  for (const b of beats) {
    const img = byBeat.get(b.id);
    rows.push([
      b.id,
      b.number,
      img?.fileName ?? '',
      img?.order.mode ?? '',
      img?.order.confidence ?? '',
    ]);
    if (img) {
      const ext = (img.fileName.match(/\.([a-z0-9]+)$/i)?.[1] ?? 'png').toLowerCase();
      renames.push({ from: img.fileName, to: `${filenamePrefix(b.number)}.${ext}` });
    }
  }
  for (const id of result.report.extras) {
    const img = result.images.find((i) => i.id === id);
    if (img) rows.push(['', '', img.fileName, 'unassigned', '']);
  }
  return { result, mappingCsv: writeCsv(rows), renames };
}

// ---------------------------------------------------------------- check

export interface CheckIssue {
  code:
    | 'flash'
    | 'hold'
    | 'missing-scene'
    | 'missing-image'
    | 'missing-timing'
    | 'timing-order'
    | 'timing-overlap';
  beatId: string;
  number: string;
  message: string;
}

export function runCheck(
  beatsCsv: string,
  settings: Settings,
): { issues: CheckIssue[]; beats: number } {
  const { beats } = beatsFromSheet(readBeatSheet(beatsCsv), settings);
  const issues: CheckIssue[] = beatWarnings(beats, settings.beats).map((w) => ({
    code: w.code,
    beatId: w.beatId,
    number: w.number,
    message: `${w.message} (${w.seconds.toFixed(1)} s)`,
  }));
  const anyTimed = beats.some((b) => b.start !== undefined);
  beats.forEach((b, i) => {
    if (!b.scene && !b.prompt)
      issues.push({
        code: 'missing-scene',
        beatId: b.id,
        number: b.number,
        message: 'No scene or prompt yet.',
      });
    if (!b.imageFile)
      issues.push({
        code: 'missing-image',
        beatId: b.id,
        number: b.number,
        message: 'No image file.',
      });
    if (anyTimed && (b.start === undefined || b.end === undefined)) {
      issues.push({
        code: 'missing-timing',
        beatId: b.id,
        number: b.number,
        message: 'No start or end time.',
      });
    }
    const prev = beats[i - 1];
    if (prev?.start !== undefined && b.start !== undefined && b.start < prev.start) {
      issues.push({
        code: 'timing-order',
        beatId: b.id,
        number: b.number,
        message: 'Starts before the previous beat.',
      });
    } else if (prev?.end !== undefined && b.start !== undefined && b.start < prev.end - 0.05) {
      issues.push({
        code: 'timing-overlap',
        beatId: b.id,
        number: b.number,
        message: 'Overlaps the previous beat.',
      });
    }
  });
  return { issues, beats: beats.length };
}

export type { OrderMode };
