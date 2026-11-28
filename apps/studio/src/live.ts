/**
 * The latest derive result and render project, shared with the canvases and the playback loop
 * outside React (they redraw on every frame without re-rendering components).
 */
import type { RenderProject } from '@hindsight/render';
import type { DeriveResult } from './derive.ts';

export const live: { result: DeriveResult | null; project: RenderProject | null } = {
  result: null,
  project: null,
};

const listeners = new Set<() => void>();

export function setLive(result: DeriveResult, project: RenderProject): void {
  if (live.result === result && live.project === project) return;
  live.result = result;
  live.project = project;
  for (const l of listeners) l();
}

export function onLive(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const liveDuration = () => live.result?.derived?.timeline.duration ?? 0;
