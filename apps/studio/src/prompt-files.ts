/** prompts.jsonl, prompts.txt and prompts.md for the current project (the Prompts step and the MCP). */
import {
  type ComposedPrompt,
  DEFAULT_TEMPLATE,
  effectiveStyle,
  promptImageSize,
  type PromptExportOptions,
  tileAspect,
  toPromptsJsonl,
  toPromptsMarkdown,
  toPromptsTxt,
} from '@hindsight/core';
import { useStudio } from './store.ts';

/** The style in use: a built-in one, or the project's own block (null). */
export function currentStyle() {
  const s = useStudio.getState();
  return effectiveStyle(s.settings.prompts, s.styleBlock, DEFAULT_TEMPLATE);
}

export function promptExportOptions(): PromptExportOptions {
  const st = useStudio.getState().settings;
  const shape = tileAspect(st);
  return {
    seedSalt: st.prompts.seedSalt,
    aspect: shape,
    ...promptImageSize(st.prompts, shape),
    imageStyle: currentStyle().style?.id ?? 'custom',
  };
}

export function promptFiles(prompts: ComposedPrompt[]) {
  const s = useStudio.getState();
  const opts = promptExportOptions();
  return {
    jsonl: toPromptsJsonl(prompts, s.beats, s.acts, opts),
    txt: toPromptsTxt(prompts),
    md: toPromptsMarkdown(prompts, s.beats, s.acts, {
      ...opts,
      style: currentStyle().style,
      title: s.script?.title ?? s.projectName,
    }),
  };
}
