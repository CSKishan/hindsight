/**
 * One-command builds: a recipe (JSON) names the inputs and outputs of a video, and `runRecipe`
 * makes it end to end in the Studio: profile, script, logo, images, voiceover, timing, music,
 * look, then the video, project, thumbnail and text files. Used by the build_video tool and by
 * `hindsight-mcp render recipe.json` (no Claude needed). Paths are relative to the recipe file.
 */
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import {
  exportTextFiles,
  type Json,
  type RenderOptions,
  renderVideo,
  saveProject,
  saveThumbnail,
  TEXT_FILES,
} from './actions.ts';
import { imageFiles, inputFile } from './paths.ts';
import type { StudioSession } from './studio.ts';

const aspect = z.enum(['16:9', '9:16']);

export const RecipeSchema = z.object({
  name: z.string().optional().describe('Project name'),
  profile: z.string().optional().describe('A channel profile (.json) applied first'),
  script: z.string().describe('script.md or beats.csv'),
  logo: z.string().describe('SVG, PNG or WebP'),
  images: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .describe('Image files or folders'),
  image_order: z
    .enum(['auto', 'filenameBeat', 'promptMatch', 'counter', 'modifiedTime', 'manual'])
    .optional(),
  timing: z.string().optional().describe('Voiceover timestamps: JSON, SRT or VTT'),
  voiceover: z.string().optional().describe('Voiceover audio'),
  music: z.string().optional().describe('Music bed audio'),
  image_style: z.string().optional().describe('A built-in image style id, or custom'),
  camera: z.enum(['calm', 'default', 'lively']).optional(),
  subtitles: z
    .object({ '16:9': z.string().optional(), '9:16': z.string().optional() })
    .optional()
    .describe('Subtitle style per aspect'),
  settings: z
    .record(z.string(), z.record(z.string(), z.unknown()))
    .optional()
    .describe('Setting groups, applied after the profile'),
  video: z
    .object({
      path: z.string(),
      aspect: aspect.optional(),
      resolution: z.enum(['720p', '1080p', '1440p', '2160p']).optional(),
      fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).optional(),
      bitrate_mbps: z.number().min(1).max(80).optional(),
      start: z.number().min(0).optional(),
      end: z.number().min(0).optional(),
      burn_subtitles: z.boolean().optional(),
    })
    .optional(),
  project: z.string().optional().describe('Where to save the .hindsight project'),
  thumbnail: z
    .object({
      path: z.string(),
      layout: z.enum(['left', 'right', 'center']).optional(),
      title: z.string().optional(),
    })
    .optional(),
  files: z
    .object({ dir: z.string(), include: z.array(z.enum(TEXT_FILES)).optional() })
    .optional()
    .describe('Text exports (subtitles, prompts…)'),
  /** Stop before rendering when something is clearly wrong (gaps, low match rate, errors). */
  strict: z.boolean().optional(),
  overwrite: z.boolean().optional(),
});

export type Recipe = z.infer<typeof RecipeSchema>;

export class RecipeError extends Error {}

export function readRecipe(path: string): { recipe: Recipe; base: string } {
  const full = inputFile(path);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(full, 'utf8'));
  } catch {
    throw new RecipeError(`${full} isn't valid JSON.`);
  }
  return { recipe: parseRecipe(raw), base: dirname(full) };
}

export function parseRecipe(raw: unknown): Recipe {
  const r = RecipeSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new RecipeError(
      `The recipe is invalid: ${i?.path.join('.') || 'a value'} ${i?.message}.`,
    );
  }
  return r.data;
}

interface Summary {
  beats: number;
  error: string | null;
  images: { total: number; onBeats: number; gaps: number };
  timing: { matchRate: number | null } | null;
  layout: { legibility: number; warnings: string[] } | null;
  video: { seconds: number } | null;
}

export interface RecipeReport {
  steps: string[];
  warnings: string[];
  outputs: Record<string, string>;
  status: Json;
}

/**
 * Runs a recipe. `base` is the folder its relative paths resolve against. `log` gets a line per
 * step; `onProgress` gets render progress.
 */
export async function runRecipe(
  studio: StudioSession,
  recipe: Recipe,
  base: string,
  log: (line: string) => void = () => undefined,
  onProgress?: (frame: number, frames: number) => Promise<void> | void,
): Promise<RecipeReport> {
  const at = (p: string) => (isAbsolute(p) ? p : resolve(base, p));
  const steps: string[] = [];
  const warnings: string[] = [];
  const outputs: Record<string, string> = {};
  const overwrite = recipe.overwrite ?? false;
  const step = (s: string) => {
    steps.push(s);
    log(s);
  };
  const check = <T extends { error?: string | null }>(r: { result?: T } | T, what: string) => {
    const res = ((r as { result?: T }).result ?? r) as T;
    if (res?.error) throw new RecipeError(`${what}: ${res.error}`);
  };

  await studio.call('newProject', recipe.name);
  step(`New project${recipe.name ? ` “${recipe.name}”` : ''}.`);
  if (recipe.profile) {
    await studio.useFiles('profile', [inputFile(at(recipe.profile))]);
    step(`Applied the profile ${recipe.profile}.`);
  }
  if (recipe.video?.aspect) {
    // The tile shape follows the video format, so set it before the layout and the images.
    await studio.call('updateSettings', { export: { aspect: recipe.video.aspect } });
    step(`Video format: ${recipe.video.aspect}.`);
  }
  const script = await studio.useFiles<{ result: { ok?: boolean; message?: string } }>(
    'script',
    [inputFile(at(recipe.script))],
    { applyChanges: true },
  );
  if (script.result.ok === false)
    throw new RecipeError(`Script: ${script.result.message ?? 'it could not be read.'}`);
  step(`Loaded the script ${recipe.script}.`);
  const logo = await studio.useFiles<{ result: { ok: boolean; error: string | null } }>('logo', [
    inputFile(at(recipe.logo)),
  ]);
  if (!logo.result.ok)
    throw new RecipeError(`Logo: ${logo.result.error ?? 'it could not be read.'}`);
  step(`Set the logo ${recipe.logo}.`);
  if (recipe.image_style) {
    await studio.call('setImageStyle', recipe.image_style);
    step(`Image style: ${recipe.image_style}.`);
  }
  if (recipe.images) {
    const list = Array.isArray(recipe.images) ? recipe.images : [recipe.images];
    const files = imageFiles(list.map(at));
    if (files.length) {
      await studio.useFiles('images', files, { mode: recipe.image_order ?? 'auto', startAt: '' });
      step(`Added ${files.length} images.`);
    } else warnings.push('No images were found in the images paths.');
  }
  if (recipe.voiceover) {
    check(await studio.useFiles('audio', [inputFile(at(recipe.voiceover))]), 'Voiceover');
    step(`Loaded the voiceover ${recipe.voiceover}.`);
  }
  if (recipe.timing) {
    check(await studio.useFiles('timing', [inputFile(at(recipe.timing))]), 'Timing');
    step(`Loaded the timings ${recipe.timing}.`);
  }
  if (recipe.music) {
    check(await studio.useFiles('music', [inputFile(at(recipe.music))]), 'Music');
    step(`Loaded the music ${recipe.music}.`);
  }
  if (recipe.camera) {
    await studio.call('cameraPreset', recipe.camera);
    step(`Camera: ${recipe.camera}.`);
  }
  for (const a of ['16:9', '9:16'] as const) {
    const id = recipe.subtitles?.[a];
    if (id) {
      await studio.call('selectSubtitleStyle', a, id);
      step(`Subtitles (${a}): ${id}.`);
    }
  }
  if (recipe.settings) {
    await studio.call('updateSettings', recipe.settings);
    step(`Applied settings: ${Object.keys(recipe.settings).join(', ')}.`);
  }

  const status = await studio.call<Summary & Json>('summary');
  if (status.error) throw new RecipeError(`The project has a problem: ${status.error}`);
  if (status.images.gaps > 0)
    warnings.push(`${status.images.gaps} of ${status.beats} beats have no image yet.`);
  if (status.timing?.matchRate !== null && status.timing && status.timing.matchRate < 90)
    warnings.push(`The voiceover matches only ${status.timing.matchRate}% of the script.`);
  if (status.layout && status.layout.legibility < 0.65)
    warnings.push(`Logo legibility is ${status.layout.legibility} (aim for 0.65 or more).`);
  for (const w of status.layout?.warnings ?? []) warnings.push(w);
  if (recipe.strict && warnings.length)
    throw new RecipeError(`Stopped before rendering (strict):\n- ${warnings.join('\n- ')}`);

  if (recipe.files) {
    const r = await exportTextFiles(studio, at(recipe.files.dir), recipe.files.include, overwrite);
    for (const f of r.written) outputs[f.split(/[\\/]/).pop() as string] = f;
    step(`Wrote ${r.written.length} text files.`);
  }
  if (recipe.thumbnail) {
    const t = recipe.thumbnail;
    const opts: Parameters<typeof saveThumbnail>[2] = { layout: t.layout ?? 'left' };
    if (t.title) opts.title = t.title;
    const r = await saveThumbnail(studio, at(t.path), opts, overwrite);
    outputs.thumbnail = r.saved;
    step(`Saved the thumbnail ${r.saved}.`);
  }
  if (recipe.video) {
    const v = recipe.video;
    const opts: RenderOptions = {};
    if (v.aspect) opts.aspect = v.aspect;
    if (v.resolution) opts.resolution = v.resolution;
    if (v.fps) opts.fps = v.fps;
    if (v.bitrate_mbps) opts.bitrate = v.bitrate_mbps;
    if (v.start !== undefined) opts.start = v.start;
    if (v.end !== undefined) opts.end = v.end;
    if (v.burn_subtitles !== undefined) opts.burnSubtitles = v.burn_subtitles;
    const ranged = v.start !== undefined || v.end !== undefined;
    step(
      ranged
        ? `Rendering ${v.start ?? 0}–${v.end ?? 'end'} s of the video…`
        : `Rendering ${status.video ? `${Math.round(status.video.seconds)} s of video` : 'the video'}…`,
    );
    const r = await renderVideo(studio, at(v.path), opts, overwrite, onProgress);
    outputs.video = r.saved;
    step(`Saved the video ${r.saved}${r.sound ? ' (with sound)' : ' (silent)'}.`);
  }
  if (recipe.project) {
    const r = await saveProject(studio, at(recipe.project), overwrite);
    outputs.project = r.saved;
    step(`Saved the project ${r.saved}.`);
  }
  return { steps, warnings, outputs, status: await studio.call<Json>('summary') };
}
