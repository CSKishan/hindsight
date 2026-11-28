/** Messages between the Studio and the export worker (SPEC §14 item 1). */
import type { Derived, RenderProject } from '@hindsight/render';
import type { ExportAudio } from './audio-mix.ts';

export type { ExportAudio };

export type ExportCodec = 'avc' | 'vp9';

export interface ExportImage {
  beatId: string;
  width: number;
  height: number;
  /** Preview mips (copies, transferred). */
  levels: Array<{ width: number; height: number; bitmap: ImageBitmap }>;
  /** The original file, decoded at full size only when a tile is shown large. */
  file: Blob;
}

export interface ExportFont {
  family: string;
  weight?: string;
  /** A URL (bundled fonts) or the file's bytes (user fonts). */
  source: string | ArrayBuffer;
}

export interface ExportJob {
  project: RenderProject;
  derived: Derived;
  images: ExportImage[];
  fonts: ExportFont[];
  width: number;
  height: number;
  fps: number;
  /** Bits per second. */
  bitrate: number;
  codec: ExportCodec;
  start: number;
  end: number;
  subtitles: boolean;
  /** The soundtrack (voiceover and music bed), if any. */
  audio?: ExportAudio;
  /** Stream straight into this file (File System Access); otherwise build in memory. */
  handle?: FileSystemFileHandle;
}

export type ToWorker = { type: 'start'; job: ExportJob } | { type: 'cancel' };

export type FromWorker =
  | { type: 'progress'; frame: number; frames: number }
  | {
      type: 'done';
      frames: number;
      bytes: number;
      mime: string;
      extension: string;
      /** Whether the file has a soundtrack. */
      audio: boolean;
      /** In-memory exports only. */
      buffer?: ArrayBuffer;
    }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };

/** Frame count and times for a range: frame i shows t = start + i / fps. */
export function frameCount(start: number, end: number, fps: number): number {
  return Math.max(1, Math.round((end - start) * fps));
}
