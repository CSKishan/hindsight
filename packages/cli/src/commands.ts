/** The pipeline commands (SPEC §9), plus render (a recipe, via the MCP bundle). Each returns an exit code: 0 OK, 1 warnings, 2 error. */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import {
  type Aspect,
  findImageStyle,
  IMAGE_STYLES,
  type ImageInput,
  type OrderMode,
  parseSettings,
  PRESETS,
  readImageSize,
  readPngText,
  runAlign,
  runBeats,
  runCheck,
  runImages,
  runPrompts,
  type Settings,
  sha1Hex,
} from '@hindsight/core';
import { CliError, guardOutputs, type Io, readText, writeText } from './io.ts';

export interface CommandInfo {
  name: string;
  usage: string;
  summary: string;
}

export const COMMANDS: readonly CommandInfo[] = [
  {
    name: 'beats',
    usage: 'hindsight beats   script.md  -o beats.csv  [--tts tts.txt] [--wpm 155]',
    summary: 'Split a script into beats; write the beat sheet and the clean TTS text.',
  },
  {
    name: 'prompts',
    usage:
      'hindsight prompts beats.csv  -o prompts.jsonl [--txt prompts.txt] [--md prompts.md] (--style style.txt | --image-style documentary) [--template tpl.txt] [--seed-salt 0]',
    summary:
      'Compose one image prompt per beat from a style (your own block or a built-in one) and the scene column.',
  },
  {
    name: 'align',
    usage:
      'hindsight align   beats.csv timings.json|subs.srt  -o beats.timed.csv  [--srt out.srt] [--vtt out.vtt] [--ass out.ass] [--style clean-pill] [--aspect 16:9|9:16] [--script script.md]',
    summary: 'Align voiceover timings to the beats and write subtitle files.',
  },
  {
    name: 'images',
    usage:
      'hindsight images  ./images  --beats beats.csv  -o mapping.csv  [--mode auto|filename|prompt|counter|time] [--start 37] [--copy-to ./renamed] [--prompts prompts.jsonl]',
    summary: 'Order a folder of generated images and map them to beats.',
  },
  {
    name: 'check',
    usage: 'hindsight check   beats.csv',
    summary: 'Report duration bands, missing scenes or images, and timing gaps.',
  },
  {
    name: 'render',
    usage: 'hindsight render  recipe.json  [--overwrite] [--strict] [--show]',
    summary:
      'Build a whole video (MP4 with sound, thumbnail, captions, project) from a recipe. Needs the MCP build and Chrome or Edge.',
  },
];

/** The MCP bundle that renders recipes: HINDSIGHT_MCP, else next to this package in the repo. */
export function mcpBundle(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.HINDSIGHT_MCP,
    join(here, '..', '..', 'mcp', 'dist', 'hindsight-mcp.js'),
  ].filter(Boolean) as string[];
  return candidates.find((c) => existsSync(c)) ?? null;
}

function render(c: Ctx): number {
  const recipe = needPos(c.positionals, 0, 'recipe (recipe.json)');
  const bundle = mcpBundle();
  if (!bundle)
    throw new CliError(
      'The renderer (packages/mcp/dist/hindsight-mcp.js) was not found. Run `pnpm build` in the Hindsight repo, or set HINDSIGHT_MCP to its path.',
    );
  const args = [bundle, 'render', resolve(c.io.cwd, recipe)];
  for (const flag of ['overwrite', 'strict', 'show'] as const)
    if (c.values[flag]) args.push(`--${flag}`);
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: c.io.cwd });
  return r.status ?? 2;
}

type Values = Record<string, string | boolean | undefined>;

interface Ctx {
  io: Io;
  values: Values;
  positionals: string[];
  json: boolean;
}

function parse(
  argv: string[],
  options: ParseArgsConfig['options'],
): { values: Values; positionals: string[] } {
  try {
    const r = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: { ...options, json: { type: 'boolean' } },
    });
    return { values: r.values as Values, positionals: r.positionals };
  } catch (e) {
    throw new CliError((e as Error).message.replace(/^TypeError \[[A-Z_]+\]: /, ''));
  }
}

const str = (v: Values, k: string) => (typeof v[k] === 'string' ? (v[k] as string) : undefined);
function need(v: Values, k: string, flag = `--${k}`): string {
  const s = str(v, k);
  if (!s) throw new CliError(`Missing ${flag}.`);
  return s;
}
function needPos(pos: string[], i: number, what: string): string {
  const p = pos[i];
  if (!p) throw new CliError(`Missing ${what}.`);
  return p;
}

/** Prints a report: human text, or JSON with --json. Returns 1 when there are warnings. */
function finish(
  c: Ctx,
  report: Record<string, unknown>,
  lines: string[],
  warnings: string[],
): number {
  if (c.json) {
    c.io.out(JSON.stringify({ ...report, warnings }, null, 2));
  } else {
    for (const l of lines) c.io.out(l);
    for (const w of warnings) c.io.err(`warning: ${w}`);
  }
  return warnings.length ? 1 : 0;
}

function settingsFrom(values: Values): Settings {
  const wpm = str(values, 'wpm');
  const input: Record<string, unknown> = {};
  if (wpm !== undefined) {
    const n = Number(wpm);
    if (!Number.isFinite(n)) throw new CliError(`--wpm must be a number (got "${wpm}").`);
    input.beats = { wpm: n };
  }
  try {
    return parseSettings(input);
  } catch {
    throw new CliError('--wpm must be between 90 and 240.');
  }
}

// ---------------------------------------------------------------- beats

function beats(c: Ctx): number {
  const script = needPos(c.positionals, 0, 'script file (script.md)');
  const out = need(c.values, 'output', '-o beats.csv');
  const tts = str(c.values, 'tts');
  guardOutputs(c.io, [script], [out, tts]);
  const step = runBeats(readText(c.io, script, 'script'), settingsFrom(c.values));
  writeText(c.io, out, step.beatsCsv);
  if (tts) writeText(c.io, tts, step.ttsTxt);
  const warnings = [
    ...step.issues.map((i) => (i.line ? `line ${i.line}: ${i.message}` : i.message)),
    ...step.warnings.map((w) => `beat ${w.number} (${w.seconds.toFixed(1)} s): ${w.message}`),
  ];
  const totalEst = step.beats.reduce((s, b) => s + b.estSeconds, 0);
  return finish(
    c,
    {
      command: 'beats',
      beats: step.beats.length,
      acts: step.acts.map((a) => a.name),
      title: step.title ?? null,
      estimatedSeconds: Math.round(totalEst),
      files: [out, tts].filter(Boolean),
    },
    [
      `${step.beats.length} beats in ${step.acts.length} act${step.acts.length === 1 ? '' : 's'}, about ${Math.round(totalEst / 60)} min estimated.`,
      `Wrote ${[out, tts].filter(Boolean).join(' and ')}.`,
    ],
    warnings,
  );
}

// ---------------------------------------------------------------- prompts

function prompts(c: Ctx): number {
  const sheet = needPos(c.positionals, 0, 'beat sheet (beats.csv)');
  const out = need(c.values, 'output', '-o prompts.jsonl');
  const txt = str(c.values, 'txt');
  const md = str(c.values, 'md');
  const stylePath = str(c.values, 'style');
  const imageStyle = str(c.values, 'image-style');
  const tplPath = str(c.values, 'template');
  if (!stylePath && !imageStyle)
    throw new CliError(
      `Give --style style.txt or --image-style <id>. Built-in styles: ${IMAGE_STYLES.map((s) => s.id).join(', ')}.`,
    );
  if (imageStyle && !findImageStyle(imageStyle))
    throw new CliError(
      `There's no image style "${imageStyle}". Built-in styles: ${IMAGE_STYLES.map((s) => s.id).join(', ')}.`,
    );
  guardOutputs(c.io, [sheet, stylePath, tplPath], [out, txt, md]);
  const settings = settingsFrom(c.values);
  const saltText = str(c.values, 'seed-salt');
  const salt = saltText === undefined ? 0 : Number(saltText);
  if (!Number.isInteger(salt) || salt < 0 || salt > 4294967295)
    throw new CliError(`--seed-salt must be a whole number from 0 (got "${saltText}").`);
  settings.prompts = { ...settings.prompts, seedSalt: salt, imageStyle: imageStyle ?? 'custom' };
  const template = tplPath ? readText(c.io, tplPath, 'template') : settings.prompts.template;
  const step = runPrompts(
    readText(c.io, sheet, 'beat sheet'),
    stylePath ? readText(c.io, stylePath, 'style block') : '',
    template,
    settings,
  );
  writeText(c.io, out, step.jsonl);
  if (txt) writeText(c.io, txt, step.txt);
  if (md) writeText(c.io, md, step.md);
  const n = step.jsonl.trim() ? step.jsonl.trim().split('\n').length : 0;
  const warnings = step.warnings.length
    ? [
        `${step.warnings.length} of ${n} beats have no scene yet; their spoken text was used instead.`,
      ]
    : [];
  const files = [out, txt, md].filter(Boolean);
  return finish(
    c,
    {
      command: 'prompts',
      prompts: n,
      missingScenes: step.warnings.length,
      imageStyle: imageStyle ?? 'custom',
      files,
    },
    [`${n} prompts. Wrote ${files.join(' and ')}.`],
    warnings,
  );
}

// ---------------------------------------------------------------- align

function align(c: Ctx): number {
  const sheet = needPos(c.positionals, 0, 'beat sheet (beats.csv)');
  const timing = needPos(c.positionals, 1, 'timing file (timings.json, .srt or .vtt)');
  const out = need(c.values, 'output', '-o beats.timed.csv');
  const srt = str(c.values, 'srt');
  const vtt = str(c.values, 'vtt');
  const ass = str(c.values, 'ass');
  const scriptPath = str(c.values, 'script');
  const aspect = (str(c.values, 'aspect') ?? '16:9') as Aspect;
  if (aspect !== '16:9' && aspect !== '9:16') throw new CliError('--aspect must be 16:9 or 9:16.');
  const styleId = str(c.values, 'style');
  if (styleId && !PRESETS.some((p) => p.id === styleId)) {
    throw new CliError(
      `Unknown --style "${styleId}". Choose one of: ${PRESETS.map((p) => p.id).join(', ')}.`,
    );
  }
  guardOutputs(c.io, [sheet, timing, scriptPath], [out, srt, vtt, ass]);
  const opts: Parameters<typeof runAlign>[3] = { timingFileName: timing, aspect };
  if (styleId) opts.styleId = styleId;
  if (scriptPath) opts.scriptText = readText(c.io, scriptPath, 'script');
  let step;
  try {
    step = runAlign(
      readText(c.io, sheet, 'beat sheet'),
      readText(c.io, timing, 'timing file'),
      settingsFrom(c.values),
      opts,
    );
  } catch (e) {
    throw new CliError((e as Error).message);
  }
  writeText(c.io, out, step.beatsCsv);
  if (srt) writeText(c.io, srt, step.srt);
  if (vtt) writeText(c.io, vtt, step.vtt);
  if (ass) writeText(c.io, ass, step.ass);
  const r = step.result;
  const warnings = [...step.notices];
  if (step.warning) warnings.push(step.warning);
  for (const u of r.unmatched) warnings.push(`beat ${u.number}: not in the voiceover: "${u.text}"`);
  for (const i of r.issues) warnings.push(i.message);
  const files = [out, srt, vtt, ass].filter(Boolean);
  const lines = [
    `Matched ${(r.matchRate * 100).toFixed(1)}% of the script (${r.matchedWords} of ${r.totalWords} words) using ${step.source === 'words' ? 'word timings' : 'subtitle cues'}.`,
    `${step.cues.length} subtitle cues.`,
  ];
  if (step.wpmActual)
    lines.push(
      `Actual pace: ${step.wpmActual} wpm. Use --wpm ${step.wpmActual} for future estimates.`,
    );
  lines.push(`Wrote ${files.join(', ')}.`);
  return finish(
    c,
    {
      command: 'align',
      matchRate: r.matchRate,
      matchedWords: r.matchedWords,
      totalWords: r.totalWords,
      source: step.source,
      cues: step.cues.length,
      wpmActual: step.wpmActual ?? null,
      unmatched: r.unmatched,
      files,
    },
    lines,
    warnings,
  );
}

// ---------------------------------------------------------------- images

const MODES: Record<string, OrderMode | 'auto'> = {
  auto: 'auto',
  filename: 'filenameBeat',
  prompt: 'promptMatch',
  counter: 'counter',
  time: 'modifiedTime',
};
const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

function images(c: Ctx): number {
  const dir = needPos(c.positionals, 0, 'image folder');
  const sheet = need(c.values, 'beats', '--beats beats.csv');
  const out = need(c.values, 'output', '-o mapping.csv');
  const promptsPath = str(c.values, 'prompts');
  const copyTo = str(c.values, 'copy-to');
  const modeArg = str(c.values, 'mode') ?? 'auto';
  const mode = MODES[modeArg];
  if (!mode) throw new CliError(`--mode must be one of ${Object.keys(MODES).join(', ')}.`);
  const dirFull = resolve(c.io.cwd, dir);
  if (!existsSync(dirFull) || !statSync(dirFull).isDirectory())
    throw new CliError(`Can't find the image folder "${dir}".`);
  if (copyTo && resolve(c.io.cwd, copyTo).toLowerCase() === dirFull.toLowerCase()) {
    throw new CliError(
      '--copy-to must be a different folder from the images. Hindsight never renames your originals.',
    );
  }
  const files = readdirSync(dirFull)
    .filter((f) => IMAGE_EXT.test(f))
    .sort();
  guardOutputs(c.io, [sheet, promptsPath, ...files.map((f) => join(dir, f))], [out]);
  if (!files.length) throw new CliError(`No images (png, jpg, webp, gif) in "${dir}".`);
  const inputs: ImageInput[] = files.map((f) => {
    const full = join(dirFull, f);
    const bytes = new Uint8Array(readFileSync(full));
    const size = readImageSize(bytes);
    const input: ImageInput = {
      fileName: f,
      lastModified: statSync(full).mtimeMs,
      width: size?.width ?? 0,
      height: size?.height ?? 0,
      sha1: sha1Hex(bytes),
    };
    if (size?.format === 'png') input.text = readPngText(bytes);
    return input;
  });
  const opts: Parameters<typeof runImages>[3] = { mode };
  const start = str(c.values, 'start');
  if (start) opts.startAt = start;
  if (promptsPath) opts.promptsJsonl = readText(c.io, promptsPath, 'prompts file');
  const step = runImages(inputs, readText(c.io, sheet, 'beat sheet'), settingsFrom(c.values), opts);
  writeText(c.io, out, step.mappingCsv);

  if (copyTo) {
    const target = resolve(c.io.cwd, copyTo);
    const clashes = step.renames.filter((r) => existsSync(join(target, r.to)));
    if (clashes.length) {
      throw new CliError(
        `"${copyTo}" already has ${clashes.length} of these files (e.g. ${clashes[0]?.to}). Use an empty folder so nothing is overwritten.`,
      );
    }
    mkdirSync(target, { recursive: true });
    for (const r of step.renames) copyFileSync(join(dirFull, r.from), join(target, r.to));
  }

  const rep = step.result.report;
  const assigned = step.result.images.filter((i) => i.beatId).length;
  const warnings: string[] = [];
  if (rep.gaps.length) warnings.push(`${rep.gaps.length} beats have no image.`);
  if (rep.extras.length) warnings.push(`${rep.extras.length} images were not assigned to a beat.`);
  if (rep.ties.length)
    warnings.push(
      `${rep.ties.length} groups of files have file times less than 1 s apart; their order is uncertain.`,
    );
  if (rep.duplicates.length)
    warnings.push(`${rep.duplicates.length} groups of identical images (same SHA-1).`);
  if (rep.wrongAspect.length)
    warnings.push(`${rep.wrongAspect.length} images are not 16:9 and will be cropped.`);
  if (rep.ambiguous.length)
    warnings.push(`${rep.ambiguous.length} embedded prompts matched no beat clearly.`);
  if (rep.replaced.length)
    warnings.push(`${rep.replaced.length} images were replaced by newer images for the same beat.`);
  const lines = [
    `${assigned} of ${files.length} images assigned to beats (mode: ${rep.modesUsed.join(' then ') || rep.primary}).`,
    `Wrote ${out}${copyTo ? ` and ${step.renames.length} renamed copies in ${copyTo}` : ''}.`,
  ];
  return finish(
    c,
    {
      command: 'images',
      images: files.length,
      assigned,
      primary: rep.primary,
      modesUsed: rep.modesUsed,
      report: rep,
      files: [out],
      copies: copyTo ? step.renames : [],
    },
    lines,
    warnings,
  );
}

// ---------------------------------------------------------------- check

function check(c: Ctx): number {
  const sheet = needPos(c.positionals, 0, 'beat sheet (beats.csv)');
  const r = runCheck(readText(c.io, sheet, 'beat sheet'), settingsFrom(c.values));
  const groups = new Map<string, string[]>();
  for (const i of r.issues) groups.set(i.code, [...(groups.get(i.code) ?? []), i.number]);
  const summary: Record<string, string> = {
    flash: 'too short (image flashes by)',
    hold: 'too long (image holds too long)',
    'missing-scene': 'without a scene or prompt',
    'missing-image': 'without an image file',
    'missing-timing': 'without timings',
    'timing-order': 'starting before the previous beat',
    'timing-overlap': 'overlapping the previous beat',
  };
  const warnings = [...groups.entries()].map(([code, nums]) => {
    const list = nums.length > 8 ? `${nums.slice(0, 8).join(', ')}, …` : nums.join(', ');
    return `${nums.length} beat${nums.length === 1 ? '' : 's'} ${summary[code]}: ${list}`;
  });
  return finish(
    c,
    { command: 'check', beats: r.beats, issues: r.issues },
    [`Checked ${r.beats} beats.`],
    warnings,
  );
}

// ---------------------------------------------------------------- dispatch

const OPTIONS: Record<string, ParseArgsConfig['options']> = {
  beats: {
    output: { type: 'string', short: 'o' },
    tts: { type: 'string' },
    wpm: { type: 'string' },
  },
  prompts: {
    output: { type: 'string', short: 'o' },
    txt: { type: 'string' },
    md: { type: 'string' },
    style: { type: 'string' },
    'image-style': { type: 'string' },
    'seed-salt': { type: 'string' },
    template: { type: 'string' },
  },
  align: {
    output: { type: 'string', short: 'o' },
    srt: { type: 'string' },
    vtt: { type: 'string' },
    ass: { type: 'string' },
    style: { type: 'string' },
    aspect: { type: 'string' },
    script: { type: 'string' },
    wpm: { type: 'string' },
  },
  images: {
    output: { type: 'string', short: 'o' },
    beats: { type: 'string' },
    mode: { type: 'string' },
    start: { type: 'string' },
    'copy-to': { type: 'string' },
    prompts: { type: 'string' },
  },
  check: { wpm: { type: 'string' } },
  render: {
    overwrite: { type: 'boolean' },
    strict: { type: 'boolean' },
    show: { type: 'boolean' },
  },
};

const RUN: Record<string, (c: Ctx) => number> = { beats, prompts, align, images, check, render };

export function runCommand(name: string, argv: string[], io: Io): number {
  const { values, positionals } = parse(argv, OPTIONS[name]);
  return (RUN[name] as (c: Ctx) => number)({ io, values, positionals, json: values.json === true });
}
