/** Steps shared by the MCP tools and the one-command render (recipe.ts). */
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { outputDir, outputFile } from './paths.ts';
import type { StudioSession } from './studio.ts';

export type Json = Record<string, unknown>;

export const TEXT_FILES = [
  'beats.csv',
  'tts.txt',
  'prompts.jsonl',
  'prompts.md',
  'prompts.txt',
  'subtitles.srt',
  'subtitles.vtt',
  'subtitles.ass',
  'mapping.csv',
] as const;

export interface RenderOptions {
  aspect?: '16:9' | '9:16';
  resolution?: '720p' | '1080p' | '1440p' | '2160p';
  fps?: 24 | 25 | 30 | 60;
  bitrate?: number;
  start?: number;
  end?: number;
  burnSubtitles?: boolean;
}

/** Renders the video to `path` (the Studio picks MP4 or WebM; the extension follows it). */
export async function renderVideo(
  studio: StudioSession,
  path: string,
  opts: RenderOptions,
  overwrite = false,
  onProgress?: (frame: number, frames: number) => Promise<void> | void,
): Promise<Json & { saved: string }> {
  const out = outputFile(path, overwrite, '.mp4');
  let done = false;
  const progress = (async () => {
    while (!done && onProgress) {
      await new Promise((r) => setTimeout(r, 1000));
      const s = await studio
        .call<{ state: string; frame?: number; frames?: number }>('exportStatus')
        .catch(() => null);
      if (s?.state === 'running' && s.frames) await onProgress(s.frame ?? 0, s.frames);
    }
  })();
  try {
    const r = await studio.download(out, () => studio.call<Json>('exportVideo', opts));
    // The Studio picks the container; keep the extension honest.
    const name = String(r.fileName ?? '');
    let saved = out;
    if (name.endsWith('.webm') && !out.endsWith('.webm')) {
      saved = outputFile(out.replace(/\.[^.\\/]+$/, '') + '.webm', overwrite);
      renameSync(out, saved);
    }
    return { saved, ...r };
  } finally {
    done = true;
    await progress;
  }
}

export async function saveProject(studio: StudioSession, path: string, overwrite = false) {
  const out = outputFile(path, overwrite, '.hindsight');
  const r = await studio.download(out, () => studio.call<Json>('saveProject'));
  return { saved: out, bytes: r.bytes };
}

export interface ThumbnailOptions {
  layout?: 'left' | 'right' | 'center';
  title?: string;
  width?: number;
  height?: number;
}

export async function saveThumbnail(
  studio: StudioSession,
  path: string,
  opts: ThumbnailOptions,
  overwrite = false,
): Promise<{ saved: string; png: string }> {
  const out = outputFile(path, overwrite, '.png');
  const png = await studio.call<string>('thumbnail', opts);
  writeFileSync(out, Buffer.from(png, 'base64'));
  return { saved: out, png };
}

export async function exportTextFiles(
  studio: StudioSession,
  dir: string,
  files?: readonly string[],
  overwrite = false,
) {
  const folder = outputDir(dir);
  const all = await studio.call<Record<string, string | null>>('texts');
  const written: string[] = [];
  const skipped: string[] = [];
  for (const [name, body] of Object.entries(all)) {
    if (files && !files.includes(name)) continue;
    if (body === null) {
      skipped.push(name);
      continue;
    }
    const out = outputFile(join(folder, name), overwrite);
    writeFileSync(out, body);
    written.push(out);
  }
  return { written, skipped };
}
