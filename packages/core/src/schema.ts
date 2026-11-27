/**
 * Data model (SPEC §7). Plain TypeScript types; runtime validation for settings lives in
 * settings.ts (Zod). Full project-file validation arrives with persistence (M7).
 */
import type { Settings } from './settings.ts';

export interface Project {
  version: 1;
  name: string;
  seed: number;
  script: { fileName: string; title?: string } | null;
  beats: Beat[];
  acts: Act[];
  timing: {
    source: 'words' | 'cues' | 'estimate' | 'fixed';
    fileName?: string;
    matchRate?: number;
    wpmActual?: number;
  };
  subtitles: { cues: SubtitleCue[]; styleId: string; customStyles: unknown[] };
  prompts: { styleBlock: string; template: string };
  logo: LogoSource | null;
  palette: PaletteEntry[];
  layout: LayoutResult | null;
  path: PathResult | null;
  pins: Pin[];
  images: ImageRef[];
  audio?: AudioRef;
  settings: Settings;
}

export interface Beat {
  /** Stable id, e.g. "b_7f3a2c"; survives script edits. */
  id: string;
  /** Display and filename number: "37", or "37a" if inserted while numbering is frozen. */
  number: string;
  /** 0-based current order. */
  index: number;
  actId: string;
  /** Spoken text, markup removed. */
  text: string;
  /** Character ranges in `text` from **…**, end exclusive. */
  emphasis: Array<[number, number]>;
  label?: string;
  notes?: string;
  scene?: string;
  /** A user/LLM-supplied prompt override (beat sheet `prompt` column). Composed prompts are not stored here. */
  prompt?: string;
  words: number;
  estSeconds: number;
  start?: number;
  end?: number;
  timingConfidence?: 'aligned' | 'interpolated' | 'estimated';
  /** Beat sheet `image_file` column, carried through the CLI pipeline. */
  imageFile?: string;
  /** Beat sheet `tile_id` column. */
  tileId?: number;
  /** Unknown beat sheet columns, preserved on round-trip. */
  extra?: Record<string, string>;
}

export interface Act {
  id: string;
  name: string;
  colourHex: string;
}

export interface WordTiming {
  text: string;
  start: number;
  end: number;
}

export interface SubtitleCue {
  id: number;
  beatId: string;
  start: number;
  end: number;
  lines: string[];
  words?: WordTiming[];
  /** Ranges in `lines.join(' ')`, end exclusive. */
  emphasis: Array<[number, number]>;
  label?: string;
}

export type OrderMode = 'filenameBeat' | 'promptMatch' | 'counter' | 'modifiedTime' | 'manual';

export interface ImageRef {
  id: string;
  fileName: string;
  beatId: string | null;
  width: number;
  height: number;
  lastModified: number;
  sha1: string;
  meta?: { promptText?: string; generator?: 'comfyui' | 'a1111' | 'other'; counter?: number };
  order: { mode: OrderMode; confidence: 'high' | 'medium' | 'low' };
  history?: string[];
}

export interface LogoSource {
  fileName: string;
  mime: string;
  width: number;
  height: number;
  backgroundHex?: string;
}
export interface PaletteEntry {
  id: string;
  hex: string;
  share: number;
}
export interface Tile {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  coverage: number;
  colourId: string;
}
export interface Warning {
  code: string;
  message: string;
}
export interface LayoutResult {
  tiles: Tile[];
  pitchX: number;
  pitchY: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  iou: number;
  revealTilePx: number;
  warnings: Warning[];
}
export interface Pin {
  beatId: string;
  tileId: number;
}
export type MoveKind = 'nudge' | 'glide' | 'swoop';
export interface PathResult {
  order: number[];
  moves: MoveKind[];
  quality: { meanMovePitch: number; longMoves: number; totalPitch: number };
}
export interface AudioRef {
  fileName: string;
  duration: number;
}
