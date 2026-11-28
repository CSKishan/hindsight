/** The video thumbnail (YouTube size by default): the finished reveal with room for a title. */
import { renderThumbnail, type ThumbnailLayout } from '@hindsight/render';
import { imageAssets } from '../assets.ts';
import { live } from '../live.ts';
import { useStudio } from '../store.ts';

export interface ThumbnailRequest {
  layout: ThumbnailLayout;
  title?: string;
  width?: number;
  height?: number;
}

export async function thumbnailPng(r: ThumbnailRequest): Promise<Blob | null> {
  const d = live.result?.derived;
  const p = live.project;
  if (!d || !p) return null;
  const width = r.width ?? 1280;
  const height = r.height ?? 720;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  await document.fonts?.ready;
  const opts: Parameters<typeof renderThumbnail>[4] = { width, height, layout: r.layout };
  if (r.title?.trim()) opts.title = r.title.trim();
  renderThumbnail(ctx, p, d, { images: imageAssets(useStudio.getState().images) }, opts);
  return canvas.convertToBlob({ type: 'image/png' });
}
