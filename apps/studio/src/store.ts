/** Studio state (zustand). Derived data is computed from this by derive.ts. */
import {
  DEFAULT_SETTINGS,
  type Pin,
  type RgbaImage,
  type Settings,
  SettingsSchema,
} from '@hindsight/core';
import { create } from 'zustand';
import type { BeatsSource } from './derive.ts';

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

export type SettingsPatch = { [G in keyof Settings]?: Partial<Settings[G]> };

export interface StudioState {
  step: StepId;
  logo: LogoState | null;
  logoBusy: boolean;
  logoError: string | null;
  beatsSource: BeatsSource | null;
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
  setBeatsSource(source: BeatsSource | null): void;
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
export function mergeSettings(base: Settings, patch: SettingsPatch): Settings {
  const out = { ...base } as Record<string, unknown>;
  const shape = SettingsSchema.shape as Record<string, { parse(v: unknown): unknown }>;
  for (const [group, values] of Object.entries(patch)) {
    if (!values) continue;
    const schema = shape[group];
    if (!schema) continue;
    out[group] = schema.parse({ ...(base as Record<string, object>)[group], ...values });
  }
  return out as Settings;
}

export const useStudio = create<StudioState & StudioActions>((set, get) => ({
  step: 'script',
  logo: null,
  logoBusy: false,
  logoError: null,
  beatsSource: null,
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
  setSettings: (patch) => set({ settings: mergeSettings(get().settings, patch) }),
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
  setBeatsSource: (beatsSource) => set({ beatsSource, pins: [], t: 0, actColours: {} }),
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
