/** Chunking options for the active subtitle style (shared by the CLI pipeline and the Studio). */
import type { Settings } from '../settings.ts';
import type { ChunkOptions } from './chunk.ts';
import {
  type Aspect,
  getPreset,
  type ResolvedStyle,
  resolveStyle,
  type SubtitleStyle,
} from './presets.ts';

export function activeStyleId(settings: Settings, aspect: Aspect): string {
  return aspect === '9:16' ? settings.subtitles.style9x16 : settings.subtitles.style16x9;
}

/** A preset or one of the project's custom styles, by id. */
export function findStyle(
  id: string,
  custom: readonly SubtitleStyle[] = [],
): SubtitleStyle | undefined {
  return custom.find((s) => s.id === id) ?? getPreset(id);
}

export function resolveActiveStyle(
  settings: Settings,
  aspect: Aspect,
  styleId = activeStyleId(settings, aspect),
  custom: readonly SubtitleStyle[] = [],
): ResolvedStyle | undefined {
  const style = findStyle(styleId, custom);
  if (!style) return undefined;
  return resolveStyle(
    style,
    aspect,
    aspect === '9:16' ? settings.subtitles.maxChars9x16 : settings.subtitles.maxChars,
  );
}

export function cueOptions(style: ResolvedStyle, settings: Settings): ChunkOptions {
  return {
    mode: style.mode,
    maxChars: style.maxChars,
    maxLines: style.maxLines,
    minCue: settings.subtitles.minCue,
    maxCue: settings.subtitles.maxCue,
    wordsPerCue: style.wordsPerCue ?? settings.subtitles.wordsPerCue,
  };
}
