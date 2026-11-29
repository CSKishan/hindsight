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
  .object({
    template: z.string().default('{style}\n\n{scene}'),
    /** A built-in image style id (see IMAGE_STYLES), or 'custom' for the project's own style block. */
    imageStyle: z.string().default('custom'),
    /** Changes every beat's seed at once (a fresh batch of images from the same prompts). */
    seedSalt: z.number().int().min(0).max(4294967295).default(0),
    /** Image size suggested to the generator in prompts.jsonl (Krea 2: 2048×1152 for 16:9). */
    width: z.number().int().min(256).max(8192).default(2048),
    height: z.number().int().min(256).max(8192).default(1152),
  })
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
    /**
     * The shape of every tile and image. 'auto' follows the video format (export.aspect), so a
     * 9:16 video gets tall tiles and tall images; '16:9' or '9:16' pins it.
     */
    tileShape: z.enum(['auto', '16:9', '9:16']).default('auto'),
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

export const RevealSettings = z
  .object({
    pullDuration: num(8, 1, 30),
    endHold: num(4, 0, 30),
    tailPad: num(0.5, 0, 10),
    /** Beat id: start the pull-back at this beat's start (narration continues over the reveal). */
    anchorBeat: z.string().nullable().default(null),
    washStrength: num(0.95, 0, 1),
    washSource: z.enum(['logo', 'act']).default('logo'),
    margin: num(1.18, 1, 3),
    wordmarkSpace: num(0.32, 0, 1),
    wordmarkText: z.string().default(''),
    wordmarkFont: z.string().default('DM Sans'),
    wordmarkWeight: num(700, 100, 900),
    wordmarkColour: z.string().default('#151a22'),
    peek: z.boolean().default(false),
    peekAt: num(0.5, 0.1, 0.9),
    /**
     * free: the tiles alone make the shape (brick rows, edges follow the tiles).
     * uniform: straight rows, and at the reveal the tiles are cut to the logo's exact outline and
     * take its exact colours, so the logo reads as the real mark.
     */
    shape: z.enum(['free', 'uniform', 'mosaic']).default('free'),
    /**
     * mosaic: at the reveal every tile shatters into small cells, each showing one of the story's
     * images, tinted with the logo inside it and faded to `mosaicOutside` outside it. The logo
     * reads sharply whatever the tile count (Shorts have few tiles).
     */
    mosaicCells: num(220, 40, 800),
    /** Colour outside the logo in the mosaic; empty uses the board colour. */
    mosaicOutside: z.string().default(''),
    /**
     * reveal: the camera pulls back to the logo. freeze: no pull-back; the last beat holds with a
     * slow push and a darken for `freezeHold` seconds (a Part I that ends on a cliffhanger).
     */
    ending: z.enum(['reveal', 'freeze']).default('reveal'),
    freezeHold: num(3, 0, 15),
    /** End card text ("To be continued…"); empty shows no card. */
    endCardText: z.string().default(''),
    /** The spoken word that brings the card in (its last occurrence); empty: when the voice ends. */
    endCardCue: z.string().default(''),
    endCardColour: z.string().default('#F4EFE6'),
    endCardAccent: z.string().default('#C8102E'),
    endCardFont: z.string().default('DM Sans'),
    /**
     * The end card's design: 'auto' follows prompts.imageStyle (a custom style gets the noir brush
     * arrow), or a template id (one per built-in image style). The colour, accent and font above
     * override the template's own only when changed from their defaults.
     */
    endCardTemplate: z.string().default('auto'),
    /** Where the card sits: centred, or in the bottom-right corner (above the subtitles while they show). */
    endCardPosition: z.enum(['center', 'bottom-right']).default('center'),
  })
  .prefault({});

export const PathSettings = z
  .object({
    hopWindow: num(4, 1, 12),
    nudgeMax: num(1.7, 0.5, 5),
    maxMove: num(4, 1, 20),
    /**
     * auto: the shortest path (nearest neighbour, 2-opt, hop jitter). rows: row by row, each row
     * left to right from the top-left tile, so the final pull-back shows the order the story took.
     */
    order: z.enum(['auto', 'rows']).default('auto'),
  })
  .prefault({});

export const CameraSettings = z
  .object({
    fill: num(0.78, 0.55, 1),
    fillVertical: num(0.92, 0.55, 1),
    holdPush: num(0.05, 0, 0.15),
    nudgeDuration: num(0.8, 0.1, 5),
    glideBase: num(0.9, 0.1, 5),
    glidePerPitch: num(0.12, 0, 1),
    glideMax: num(1.8, 0.1, 6),
    swoopDuration: num(2.0, 0.1, 6),
    glideDip: num(1.3, 1, 4),
    swoopDip: num(2.3, 1, 4),
    easing: z.enum(['inOutCubic', 'inOutQuad', 'inOutSine']).default('inOutCubic'),
  })
  .prefault({});

export const VisibilitySettings = z
  .object({ mode: z.enum(['all', 'appear', 'sealed']).default('all') })
  .prefault({});

export const LookSettings = z
  .object({
    boardColour: z.string().default('#fafbfc'),
    dotGrid: z.boolean().default(true),
    /** Corner radius in board units at the mockup's tile scale (a 160 bu wide tile); scales with the tile. */
    radius: num(5, 0, 40),
    borderOpacity: num(0.15, 0, 1),
    shadow: z.boolean().default(false),
  })
  .prefault({});

export const ExportSettings = z
  .object({
    aspect: z.enum(['16:9', '9:16']).default('16:9'),
    resolution: z.enum(['720p', '1080p', '1440p', '2160p']).default('1080p'),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).default(30),
    /** Mbps. */
    bitrate: num(8, 1, 80),
    range: z
      .union([z.literal('full'), z.object({ start: z.number().min(0), end: z.number().min(0) })])
      .default('full'),
    burnSubtitles: z.boolean().default(false),
  })
  .prefault({});

export const AudioSettings = z
  .object({
    /** Put the voiceover in the exported video. */
    includeVoice: z.boolean().default(true),
    /** Put the music bed in the exported video. */
    includeMusic: z.boolean().default(true),
    /** dB. */
    voiceGain: num(0, -24, 12),
    /** dB, the music level with no voice. */
    musicGain: num(-16, -48, 6),
    /** dB the music drops while the voice speaks. */
    duck: num(10, 0, 40),
    /** Seconds the music takes to dip before speech, and to come back after it. */
    duckAttack: num(0.25, 0, 3),
    duckRelease: num(0.8, 0, 5),
    /** Seconds of music fade at the start and the end of the video. */
    musicFadeIn: num(1.5, 0, 20),
    musicFadeOut: num(3, 0, 30),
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
  path: PathSettings,
  camera: CameraSettings,
  visibility: VisibilitySettings,
  reveal: RevealSettings,
  look: LookSettings,
  export: ExportSettings,
  audio: AudioSettings,
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsInput = z.input<typeof SettingsSchema>;

/** The shape of each tile and image: the layout setting, or the video format when it is 'auto'. */
export function tileAspect(s: {
  layout: { tileShape: 'auto' | '16:9' | '9:16' };
  export: { aspect: '16:9' | '9:16' };
}): '16:9' | '9:16' {
  return s.layout.tileShape === 'auto' ? s.export.aspect : s.layout.tileShape;
}

/** The image size Krea 2 suggests per shape (about 2.4 megapixels). */
export const IMAGE_SIZE = {
  '16:9': { width: 2048, height: 1152 },
  '9:16': { width: 1152, height: 2048 },
} as const;

/**
 * The size suggested to the image generator: the project's own size when it was changed from the
 * default 2048×1152, otherwise the default for the tile shape.
 */
export function promptImageSize(
  prompts: { width: number; height: number },
  shape: '16:9' | '9:16',
): { width: number; height: number } {
  const custom = prompts.width !== 2048 || prompts.height !== 1152;
  return custom ? { width: prompts.width, height: prompts.height } : { ...IMAGE_SIZE[shape] };
}

/** Validates and fills defaults. Throws a ZodError on invalid values. */
export function parseSettings(input: unknown = {}): Settings {
  return SettingsSchema.parse(input);
}

export const DEFAULT_SETTINGS: Settings = parseSettings({});

/** The end card's default lettering colour, accent and font (an unchanged value lets the template's own show). */
export const END_CARD_DEFAULTS = {
  colour: DEFAULT_SETTINGS.reveal.endCardColour,
  accent: DEFAULT_SETTINGS.reveal.endCardAccent,
  font: DEFAULT_SETTINGS.reveal.endCardFont,
} as const;
