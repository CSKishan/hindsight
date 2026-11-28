/** Chunking options for the active subtitle style (shared by the CLI pipeline and the Studio). */
import type { Settings } from '../settings.ts';
import type { ChunkOptions } from './chunk.ts';
import { type Aspect, getPreset, type ResolvedStyle, resolveStyle } from './presets.ts';

export function activeStyleId(settings: Settings, aspect: Aspect): string {
  return aspect === '9:16' ? settings.subtitles.style9x16 : settings.subtitles.style16x9;
}

export function resolveActiveStyle(
  settings: Settings,
  aspect: Aspect,
  styleId = activeStyleId(settings, aspect),
): ResolvedStyle | undefined {
  const style = getPreset(styleId);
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
