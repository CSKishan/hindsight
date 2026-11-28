/** Studio state (zustand). Derived data is computed from this by derive.ts. */
import {
  type Act,
  type Beat,
  DEFAULT_SETTINGS,
  type ImageRef,
  mergeSettingsPatch,
  type OrderReport,
  type ParsedScript,
  type Pin,
  type ReimportPlan,
  type RgbaImage,
  type Settings,
  type SettingsPatch,
  type SubtitleStyle,
  tileAspect,
  type WordTiming,
} from '@hindsight/core';
import { create } from 'zustand';

export type StepId =
  | 'script'
  | 'prompts'
  | 'logo'
  | 'layout'
  | 'images'
  | 'voiceover'
  | 'subtitles'
  | 'camera'
  | 'export';

export interface LogoState {
  name: string;
  image: RgbaImage;
  /** An object URL of the original file, for the preview. */
  previewUrl: string;
  /** User-chosen background colour (forces background mode). */
  backgroundHex?: string;
}

export interface ScriptState {
  /** "script.md", "beats.csv", or "Placeholder beats". */
  name: string;
  kind: 'script' | 'sheet' | 'placeholder';
  title?: string;
  /** Extra beat-sheet columns to keep on export. */
  extraColumns?: string[];
  /** The original file's text, saved with the project. */
  text?: string;
}

export interface TimingState {
  fileName: string;
  source: 'words' | 'cues';
  /** Timed words from the file (cue words are interpolated by character). */
  words: WordTiming[];
  notices: string[];
  /** The original file's text, saved with the project. */
  text?: string;
}

export interface AudioState {
  fileName: string;
  url: string;
  duration: number;
}

export interface PendingReimport {
  fileName: string;
  text: string;
  parsed: ParsedScript;
  plan: ReimportPlan;
}

export type { SettingsPatch };

export interface StudioState {
  projectName: string;
  step: StepId;
  logo: LogoState | null;
  logoBusy: boolean;
  logoError: string | null;
  script: ScriptState | null;
  /** Beats and acts in script order (the project's own). */
  beats: Beat[];
  acts: Act[];
  styleBlock: string;
  images: ImageRef[];
  /** The last import's report (ties, duplicates, ambiguous prompt matches). */
  imageReport: OrderReport | null;
  /** Bumps when image bitmaps finish decoding, so canvases redraw. */
  assetsVersion: number;
  timing: TimingState | null;
  audio: AudioState | null;
  /** The music bed (mixed under the voice in exports). */
  music: AudioState | null;
  customStyles: SubtitleStyle[];
  userFonts: Array<{ family: string; fileName: string }>;
  showSafeArea: boolean;
  reimport: PendingReimport | null;
  settings: Settings;
  seed: number;
  pins: Pin[];
  regionOrder: string[] | null;
  actColours: Record<string, string>;
  timingMode: 'estimate' | 'fixed';
  /** Playback. */
  t: number;
  playing: boolean;
  speed: number;
  showPath: boolean;
  /** A short message shown under the director's view (e.g. a rejected pin). */
  notice: string | null;
}

export interface StudioActions {
  setStep(step: StepId): void;
  setSettings(patch: SettingsPatch): void;
  setLogo(logo: LogoState | null): void;
  setLogoBusy(busy: boolean, error?: string | null): void;
  setBackground(hex: string | undefined): void;
  setSeed(seed: number): void;
  replan(): void;
  setPins(pins: Pin[]): void;
  swapTiles(a: { beatId: string; tileId: number }, b: { beatId: string; tileId: number }): void;
  setRegionOrder(order: string[] | null): void;
  setActColour(actId: string, hex: string | null): void;
  setActColours(colours: Record<string, string>): void;
  setTimingMode(mode: 'estimate' | 'fixed'): void;
  seek(t: number): void;
  setPlaying(playing: boolean): void;
  setSpeed(speed: number): void;
  setShowPath(show: boolean): void;
  setNotice(notice: string | null): void;
}

export function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] as number) >>> 1;
}

/**
 * Merges a patch group by group and validates each changed group, so unchanged groups keep
 * their identity (the derive stages memoise on them).
 */
export const mergeSettings = (base: Settings, patch: SettingsPatch): Settings =>
  mergeSettingsPatch(base, patch);

/** A fresh project's state (New project resets to this). */
export function initialProject(): Omit<StudioState, 'userFonts'> {
  return {
    projectName: 'Untitled',
    step: 'script',
    logo: null,
    logoBusy: false,
    logoError: null,
    script: null,
    beats: [],
    acts: [],
    styleBlock: '',
    images: [],
    imageReport: null,
    assetsVersion: 0,
    timing: null,
    audio: null,
    music: null,
    customStyles: [],
    showSafeArea: false,
    reimport: null,
    settings: DEFAULT_SETTINGS,
    seed: randomSeed(),
    pins: [],
    regionOrder: null,
    actColours: {},
    timingMode: 'estimate',
    t: 0,
    playing: false,
    speed: 1,
    showPath: true,
    notice: null,
  };
}

/**
 * The state change for new settings. When the tile shape changes (the video format, or Tile shape), the
 * board is laid out again and tile ids name different places, so pins are cleared, with a notice.
 */
export function settingsUpdate(
  cur: Pick<StudioState, 'settings' | 'pins'>,
  settings: Settings,
): Partial<StudioState> {
  const shape = tileAspect(settings);
  if (!cur.pins.length || shape === tileAspect(cur.settings)) return { settings };
  const n = cur.pins.length;
  return {
    settings,
    pins: [],
    notice: `The tiles are now ${shape}, so the board was laid out again and ${n === 1 ? 'the pin was' : `${n} pins were`} cleared.`,
  };
}

export const useStudio = create<StudioState & StudioActions>((set, get) => ({
  projectName: 'Untitled',
  step: 'script',
  logo: null,
  logoBusy: false,
  logoError: null,
  script: null,
  beats: [],
  acts: [],
  styleBlock: '',
  images: [],
  imageReport: null,
  assetsVersion: 0,
  timing: null,
  audio: null,
  music: null,
  customStyles: [],
  userFonts: [],
  showSafeArea: false,
  reimport: null,
  settings: DEFAULT_SETTINGS,
  seed: randomSeed(),
  pins: [],
  regionOrder: null,
  actColours: {},
  timingMode: 'estimate',
  t: 0,
  playing: false,
  speed: 1,
  showPath: true,
  notice: null,

  setStep: (step) => set({ step }),
  setSettings: (patch) => set(settingsUpdate(get(), mergeSettings(get().settings, patch))),
  setLogo: (logo) => {
    const old = get().logo;
    if (old && old.previewUrl !== logo?.previewUrl) URL.revokeObjectURL(old.previewUrl);
    set({ logo, logoError: null, logoBusy: false, pins: [], regionOrder: null, t: 0 });
  },
  setLogoBusy: (busy, error = null) => set({ logoBusy: busy, logoError: error }),
  setBackground: (hex) => {
    const logo = get().logo;
    if (!logo) return;
    const next: LogoState = { ...logo };
    if (hex) next.backgroundHex = hex;
    else delete next.backgroundHex;
    set({ logo: next });
  },
  setSeed: (seed) => set({ seed }),
  replan: () => set({ seed: randomSeed() }),
  setPins: (pins) => set({ pins }),
  swapTiles: (a, b) => {
    const touched = (p: Pin) =>
      p.beatId === a.beatId ||
      p.beatId === b.beatId ||
      p.tileId === a.tileId ||
      p.tileId === b.tileId;
    set({
      pins: [
        ...get().pins.filter((p) => !touched(p)),
        { beatId: a.beatId, tileId: b.tileId },
        { beatId: b.beatId, tileId: a.tileId },
      ],
    });
  },
  setRegionOrder: (regionOrder) => set({ regionOrder }),
  setActColour: (actId, hex) => {
    const next = { ...get().actColours };
    if (hex) next[actId] = hex;
    else delete next[actId];
    set({ actColours: next });
  },
  setActColours: (actColours) => set({ actColours }),
  setTimingMode: (timingMode) => set({ timingMode }),
  seek: (t) => set({ t: Math.max(0, t) }),
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),
  setShowPath: (showPath) => set({ showPath }),
  setNotice: (notice) => set({ notice }),
}));
