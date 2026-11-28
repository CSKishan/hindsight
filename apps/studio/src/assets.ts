/**
 * Image files and their decoded mips, kept outside the store (bitmaps aren't state). The worker
 * pool decodes off the main thread; `imageAssets` maps beats to assets for renderFrame.
 */
import type { ImageRef } from '@hindsight/core';
import type { ImageAsset } from '@hindsight/render';
import type { ImageJob, ImageMeta, ImageReply } from './image-worker.ts';

interface Entry {
  file: Blob;
  asset: ImageAsset;
  url: string;
}

const entries = new Map<string, Entry>();

export function storeImage(id: string, file: Blob, asset: ImageAsset): void {
  const old = entries.get(id);
  if (old) URL.revokeObjectURL(old.url);
  entries.set(id, { file, asset, url: URL.createObjectURL(file) });
}

export const imageFile = (id: string) => entries.get(id)?.file;
export const imageUrl = (id: string) => entries.get(id)?.url;
export const hasImage = (id: string) => entries.has(id);

/** Assets by beat id, for renderFrame. */
export function imageAssets(images: ImageRef[]): Map<string, ImageAsset> {
  const out = new Map<string, ImageAsset>();
  for (const img of images) {
    if (!img.beatId) continue;
    const e = entries.get(img.id);
    if (e) out.set(img.beatId, e.asset);
  }
  return out;
}

// ---------------------------------------------------------------- worker pool

export interface DecodedImage {
  meta: ImageMeta;
  asset: ImageAsset;
}

let workers: Worker[] = [];
let nextJob = 0;
const pending = new Map<
  number,
  { resolve: (d: DecodedImage) => void; reject: (e: Error) => void }
>();

function pool(): Worker[] {
  if (workers.length) return workers;
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  workers = Array.from({ length: n }, () => {
    const w = new Worker(new URL('./image-worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<ImageReply>) => {
      const r = e.data;
      const p = pending.get(r.id);
      if (!p) return;
      pending.delete(r.id);
      if (!r.ok) return p.reject(new Error(r.error));
      p.resolve({
        meta: r.meta,
        asset: {
          width: r.meta.width,
          height: r.meta.height,
          levels: r.levels.map((l) => ({
            width: l.width,
            height: l.height,
            source: l.bitmap,
            full: false,
          })),
        },
      });
    };
    return w;
  });
  return workers;
}

export function decodeImage(file: Blob): Promise<DecodedImage> {
  const ws = pool();
  const id = nextJob++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    const job: ImageJob = { id, file };
    (ws[id % ws.length] as Worker).postMessage(job);
  });
}
