import { VERSION as CORE_VERSION } from '@hindsight/core';

export const VERSION = CORE_VERSION;

/** A 2D context that renderFrame can draw into (on-screen or OffscreenCanvas in a worker). */
export type RenderContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface RenderTarget {
  width: number;
  height: number;
  quality: 'preview' | 'final';
  subtitles: boolean;
}

/**
 * Draws one frame at time `t` (SPEC §11). The single renderer shared by preview and export.
 * Implemented in M4; the signature is fixed now so the Studio and export worker can depend on it.
 */
export function renderFrame(
  _ctx: RenderContext,
  _project: unknown,
  _derived: unknown,
  _assets: unknown,
  _t: number,
  _target: RenderTarget,
): void {
  throw new Error('renderFrame is not implemented yet (M4).');
}
