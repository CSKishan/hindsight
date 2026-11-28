/**
 * Image import worker (SPEC §8.8, §16: ≥ 10 images/s): SHA-1, size and PNG text chunks, plus the
 * 512 px and 128 px mips as ImageBitmaps. The full-size decode is left for export (M6).
 */
import { isPng, readImageSize, readPngText } from '@hindsight/core';

export interface ImageJob {
  id: number;
  file: Blob;
}

export interface ImageMeta {
  width: number;
  height: number;
  sha1: string;
  text?: Record<string, string>;
}

export type ImageReply =
  | {
      id: number;
      ok: true;
      meta: ImageMeta;
      levels: Array<{ width: number; height: number; bitmap: ImageBitmap }>;
    }
  | { id: number; ok: false; error: string };

const MIPS = [512, 128];

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

self.onmessage = async (e: MessageEvent<ImageJob>) => {
  const { id, file } = e.data;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const sha1 = hex(await crypto.subtle.digest('SHA-1', bytes));
    const size = readImageSize(bytes);
    const full = await createImageBitmap(file);
    const width = size?.width ?? full.width;
    const height = size?.height ?? full.height;
    const levels: Array<{ width: number; height: number; bitmap: ImageBitmap }> = [];
    for (const target of MIPS) {
      if (width <= target) continue;
      const h = Math.max(1, Math.round((height * target) / width));
      levels.push({
        width: target,
        height: h,
        bitmap: await createImageBitmap(full, {
          resizeWidth: target,
          resizeHeight: h,
          resizeQuality: 'high',
        }),
      });
    }
    // Small images keep their own size as the only preview level.
    if (!levels.length || width <= MIPS[0]!) levels.unshift({ width, height, bitmap: full });
    else full.close();
    const meta: ImageMeta = { width, height, sha1 };
    if (isPng(bytes)) {
      const text = readPngText(bytes);
      if (Object.keys(text).length) meta.text = text;
    }
    const reply: ImageReply = { id, ok: true, meta, levels };
    (self as unknown as Worker).postMessage(
      reply,
      levels.map((l) => l.bitmap),
    );
  } catch (err) {
    const reply: ImageReply = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(reply);
  }
};
