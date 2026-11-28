import type {
  Act,
  Beat,
  LayoutResult,
  LogoArt,
  PaletteEntry,
  PathResult,
  Pin,
  Settings,
  SubtitleCue,
  SubtitleStyle,
  Timeline,
} from '@hindsight/core';

/** A 2D context that renderFrame can draw into (on-screen, or OffscreenCanvas in a worker). */
export type RenderContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface RenderTarget {
  /** Device pixels. */
  width: number;
  height: number;
  quality: 'preview' | 'final';
  subtitles: boolean;
  /** Device pixels per CSS pixel (preview only; export uses 1). Screen-space thresholds use CSS pixels. */
  pixelRatio?: number;
  /** Overrides the camera's position or width (board units), e.g. to frame a thumbnail. */
  camera?: { x?: number; y?: number; w?: number };
  /** Draw the wordmark (default true). */
  wordmark?: boolean;
}

/** The parts of the project the renderer reads. */
export interface RenderProject {
  settings: Settings;
  palette: PaletteEntry[];
  pins?: Pin[];
  /** The project's custom subtitle styles (presets need no entry). */
  styles?: readonly SubtitleStyle[];
}

/** Outputs of the pipeline stages (all pure functions of the project; see the Studio's derive.ts). */
export interface Derived {
  layout: Pick<LayoutResult, 'tiles' | 'bounds' | 'pitchX' | 'pitchY'>;
  path: Pick<PathResult, 'order' | 'moves'>;
  /** Beats in path order, with times and the acts in effect. */
  beats: Beat[];
  acts: Act[];
  timeline: Timeline;
  cues: SubtitleCue[];
  /** The logo in its palette colours, in board units (the Uniform reveal cuts and tints to it). */
  logo?: LogoArt;
}

export interface MipLevel {
  width: number;
  height: number;
  source: CanvasImageSource;
  /** The full-size decode; used at final quality only. */
  full: boolean;
}

export interface ImageAsset {
  width: number;
  height: number;
  /** Any order. Preview uses the 512 and 128 px levels, final quality may use the full size. */
  levels: MipLevel[];
}

export interface Assets {
  /** By beat id. */
  images?: Map<string, ImageAsset>;
}
