/**
 * The project file (SPEC §7, §15): `project.json` inside a `.hindsight` zip, and the autosave.
 * Binary files (logo, images, voiceover, fonts, the original script and timing files) are stored
 * next to it and referenced by path.
 *
 * Versions: every file carries `version`. `migrateProject` upgrades older versions one step at a
 * time and refuses versions it doesn't know, with a clear message. Derived data (palette, layout,
 * path, timeline, cues) is not stored: it is recomputed deterministically from the project.
 */
import { z } from 'zod';
import type { Act, Beat, ImageRef, Pin, WordTiming } from './schema.ts';
import { parseSettings, type Settings } from './settings.ts';
import { SubtitleStyleSchema } from './subtitles/style-schema.ts';
import type { SubtitleStyle } from './subtitles/presets.ts';
import type { OrderReport } from './images/order.ts';

export const PROJECT_VERSION = 1;
export const PROJECT_FORMAT = 'hindsight';

export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  version: typeof PROJECT_VERSION;
  name: string;
  savedAt: string;
  seed: number;
  settings: Settings;
  script: {
    name: string;
    kind: 'script' | 'sheet' | 'placeholder';
    title?: string;
    extraColumns?: string[];
    /** Path of the original script.md or beats.csv. */
    file?: string;
  } | null;
  beats: Beat[];
  acts: Act[];
  styleBlock: string;
  pins: Pin[];
  regionOrder: string[] | null;
  actColours: Record<string, string>;
  timingMode: 'estimate' | 'fixed';
  logo: { name: string; file: string; backgroundHex?: string } | null;
  images: Array<ImageRef & { file: string }>;
  imageReport: OrderReport | null;
  timing: {
    fileName: string;
    source: 'words' | 'cues';
    words: WordTiming[];
    notices: string[];
    file?: string;
  } | null;
  audio: { fileName: string; duration: number; file: string } | null;
  /** The music bed (added after 1.0; absent in older files). */
  music?: { fileName: string; duration: number; file: string } | null;
  customStyles: SubtitleStyle[];
  userFonts: Array<{ family: string; fileName: string; file: string }>;
  /** Where the user was: restored on reload, harmless to ignore. */
  view?: { step: string; t: number; showPath: boolean; showSafeArea: boolean; speed: number };
}

export class ProjectFileError extends Error {}

const obj = z.record(z.string(), z.unknown());
const BeatShape = z.looseObject({
  id: z.string().min(1),
  number: z.string(),
  index: z.number(),
  actId: z.string(),
  text: z.string(),
  emphasis: z.array(z.tuple([z.number(), z.number()])),
  words: z.number(),
  estSeconds: z.number(),
});
const ActShape = z.object({ id: z.string(), name: z.string(), colourHex: z.string() });
const ImageShape = z.looseObject({
  id: z.string().min(1),
  fileName: z.string(),
  beatId: z.string().nullable(),
  width: z.number(),
  height: z.number(),
  lastModified: z.number(),
  sha1: z.string(),
  order: z.object({
    mode: z.enum(['filenameBeat', 'promptMatch', 'counter', 'modifiedTime', 'manual']),
    confidence: z.enum(['high', 'medium', 'low']),
  }),
  file: z.string(),
});

const V1 = z.object({
  format: z.literal(PROJECT_FORMAT),
  version: z.literal(1),
  name: z.string(),
  savedAt: z.string(),
  seed: z.number().int().nonnegative(),
  settings: obj,
  script: z
    .looseObject({ name: z.string(), kind: z.enum(['script', 'sheet', 'placeholder']) })
    .nullable(),
  beats: z.array(BeatShape),
  acts: z.array(ActShape),
  styleBlock: z.string(),
  pins: z.array(z.object({ beatId: z.string(), tileId: z.number() })),
  regionOrder: z.array(z.string()).nullable(),
  actColours: z.record(z.string(), z.string()),
  timingMode: z.enum(['estimate', 'fixed']),
  logo: z.looseObject({ name: z.string(), file: z.string() }).nullable(),
  images: z.array(ImageShape),
  imageReport: obj.nullable(),
  timing: z
    .looseObject({
      fileName: z.string(),
      source: z.enum(['words', 'cues']),
      words: z.array(z.object({ text: z.string(), start: z.number(), end: z.number() })),
      notices: z.array(z.string()),
    })
    .nullable(),
  audio: z.object({ fileName: z.string(), duration: z.number(), file: z.string() }).nullable(),
  music: z
    .object({ fileName: z.string(), duration: z.number(), file: z.string() })
    .nullable()
    .optional(),
  customStyles: z.array(SubtitleStyleSchema),
  userFonts: z.array(z.object({ family: z.string(), fileName: z.string(), file: z.string() })),
  view: z
    .object({
      step: z.string(),
      t: z.number(),
      showPath: z.boolean(),
      showSafeArea: z.boolean(),
      speed: z.number(),
    })
    .optional(),
});

/** One step per version: MIGRATIONS[n] turns a version-n file into version n + 1. */
export type Migration = (project: Record<string, unknown>) => Record<string, unknown>;
export const MIGRATIONS: Record<number, Migration> = {};

/** Applies migrations from the file's version up to `current`. Exported for tests. */
export function migrateWith(
  raw: unknown,
  migrations: Record<number, Migration>,
  current: number,
): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new ProjectFileError("That file isn't a Hindsight project.");
  let p = raw as Record<string, unknown>;
  if (p.format !== PROJECT_FORMAT)
    throw new ProjectFileError("That file isn't a Hindsight project.");
  const v = p.version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1)
    throw new ProjectFileError('This project file has no valid version, so it can’t be opened.');
  if (v > current)
    throw new ProjectFileError(
      `This project was saved by a newer Hindsight (file version ${v}). Update the Studio to open it.`,
    );
  for (let n = v; n < current; n++) {
    const step = migrations[n];
    if (!step)
      throw new ProjectFileError(`This project's file version ${v} can no longer be upgraded.`);
    p = { ...step(p), version: n + 1 };
  }
  return p;
}

/** Validates and upgrades a parsed project.json. Settings get defaults for keys added since. */
export function migrateProject(raw: unknown): ProjectFile {
  const p = migrateWith(raw, MIGRATIONS, PROJECT_VERSION);
  const r = V1.safeParse(p);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new ProjectFileError(
      `The project file is damaged: ${issue?.path.join('.') || 'a value'} ${issue?.message ?? 'is invalid'}.`,
    );
  }
  let settings: Settings;
  try {
    settings = parseSettings(r.data.settings);
  } catch {
    throw new ProjectFileError('The project file is damaged: its settings are invalid.');
  }
  return { ...(r.data as unknown as ProjectFile), settings };
}

export function parseProjectJson(text: string): ProjectFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectFileError('The project file is damaged: project.json isn’t valid JSON.');
  }
  return migrateProject(raw);
}
