/**
 * Project settings (SPEC §13), validated with Zod. Every key has a default, so
 * `parseSettings({})` returns the full default set. Groups are filled in as milestones need them.
 */
import { z } from 'zod';

const num = (def: number, min?: number, max?: number) => {
  let s = z.number();
  if (min !== undefined) s = s.min(min);
  if (max !== undefined) s = s.max(max);
  return s.default(def);
};

export const BeatsSettings = z
  .object({
    wpm: num(155, 90, 240),
    pauseAfterSentence: num(0.25, 0, 1),
    idealMin: num(3, 1, 15),
    idealMax: num(6, 1, 15),
    warnMin: num(2, 0.5, 30),
    warnMax: num(8, 0.5, 30),
    numbering: z.enum(['renumber', 'frozen']).default('renumber'),
  })
  .prefault({});

export const PromptSettings = z
  .object({ template: z.string().default('{style}\n\n{scene}') })
  .prefault({});

export const TimingSettings = z
  .object({
    fixedHold: num(4.5, 1, 30),
    arriveOffset: num(-0.15, -1, 1),
    maxMoveShare: num(0.4, 0.1, 0.8),
    minHold: num(0.6, 0.2, 3),
    alignWarn: num(0.9, 0.5, 1),
  })
  .prefault({});

export const ImageSettings = z
  .object({
    orderMode: z
      .enum(['auto', 'filenameBeat', 'promptMatch', 'counter', 'modifiedTime', 'manual'])
      .default('auto'),
    promptMatchMin: num(0.8, 0.5, 1),
    tieWindow: num(1, 0, 10),
  })
  .prefault({});

export const SubtitleSettings = z
  .object({
    enabled: z.boolean().default(true),
    style16x9: z.string().default('clean-pill'),
    style9x16: z.string().default('pop-words'),
    maxChars: num(42, 10, 60),
    maxLines: num(2, 1, 3),
    maxChars9x16: num(16, 10, 60),
    maxLines9x16: num(1, 1, 3),
    minCue: num(0.8, 0.1, 10),
    maxCue: num(6, 0.5, 20),
    wordsPerCue: num(2, 1, 3),
  })
  .prefault({});

export const LayoutSettings = z
  .object({
    gapX: num(0.075, 0, 0.5),
    gapY: num(0.11, 0, 0.5),
    brickOffset: z.union([z.literal(0), z.literal(0.5)]).default(0.5),
    minCoverage: num(0.35, 0.1, 0.9),
    legibilityWarn: num(0.65, 0.3, 0.95),
  })
  .prefault({});

export const PaletteSettings = z
  .object({
    colourCount: z.union([z.literal('auto'), z.number().int().min(2).max(8)]).default('auto'),
  })
  .prefault({});

export const ActSettings = z
  .object({
    source: z.enum(['logoColours', 'script']).default('logoColours'),
  })
  .prefault({});

/** Only the reveal framing keys are needed before M3/M4; the rest arrive with the camera. */
export const RevealSettings = z
  .object({
    margin: num(1.18, 1, 3),
    wordmarkSpace: num(0.32, 0, 1),
  })
  .prefault({});

export const SettingsSchema = z.object({
  beats: BeatsSettings,
  prompts: PromptSettings,
  timing: TimingSettings,
  images: ImageSettings,
  subtitles: SubtitleSettings,
  layout: LayoutSettings,
  palette: PaletteSettings,
  acts: ActSettings,
  reveal: RevealSettings,
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsInput = z.input<typeof SettingsSchema>;

/** Validates and fills defaults. Throws a ZodError on invalid values. */
export function parseSettings(input: unknown = {}): Settings {
  return SettingsSchema.parse(input);
}

export const DEFAULT_SETTINGS: Settings = parseSettings({});
