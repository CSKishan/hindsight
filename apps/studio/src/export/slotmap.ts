/**
 * Slot map PNG (SPEC §14 item 6): the director's view at 4096 px on the long side, with every
 * tile's beat number, the whole path and the act badges, but no camera frame.
 */
import { renderDirector } from '@hindsight/render';
import { live } from '../live.ts';
import { useStudio } from '../store.ts';

export const SLOT_MAP_SIZE = 4096;

export async function slotMapPng(): Promise<Blob | null> {
  const d = live.result?.derived;
  const project = live.project;
  if (!d || !project) return null;
  const b = d.layout.bounds;
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const pr = 4;
  const pad = 2 * 14 * pr;
  const W = bw >= bh ? SLOT_MAP_SIZE : Math.round(((SLOT_MAP_SIZE - pad) * bw) / bh + pad);
  const H = bw >= bh ? Math.round(((SLOT_MAP_SIZE - pad) * bh) / bw + pad) : SLOT_MAP_SIZE;
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Just before the pull-back: every tile visited, the whole path travelled, no wash.
  renderDirector(ctx, { ...project, pins: useStudio.getState().pins }, d, d.timeline.pullStart, {
    width: W,
    height: H,
    pixelRatio: pr,
    numbers: true,
    camera: false,
    showPath: true,
  });
  return canvas.convertToBlob({ type: 'image/png' });
}
