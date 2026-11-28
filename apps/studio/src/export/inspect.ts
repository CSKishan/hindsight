/**
 * Reads an exported video back (Mediabunny demux + WebCodecs decode) and compares frames with
 * renderFrame at the same time (SPEC §17 M6 acceptance). Loaded only by the `?debug=1` hook.
 */
import { renderFrame } from '@hindsight/render';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { imageAssets } from '../assets.ts';
import { live } from '../live.ts';
import { useStudio } from '../store.ts';

export interface Inspection {
  mime: string;
  codec: string | null;
  width: number;
  height: number;
  duration: number;
  packets: number;
  /** Per compared frame: PSNR (dB) of the decoded frame against renderFrame. */
  psnr: number[];
}

function pixels(source: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
  g.drawImage(source, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

function psnr(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let se = 0;
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    for (let k = 0; k < 3; k++) {
      const d = (a[i + k] as number) - (b[i + k] as number);
      se += d * d;
    }
    n += 3;
  }
  const mse = se / n;
  return mse === 0 ? 99 : 10 * Math.log10((255 * 255) / mse);
}

export async function inspectExport(
  blob: Blob,
  opts: { start: number; fps: number; frames: number[]; subtitles: boolean },
): Promise<Inspection> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('No video track');
  const width = track.displayWidth;
  const height = track.displayHeight;
  const stats = await track.computePacketStats();
  const out: Inspection = {
    mime: await input.getMimeType(),
    codec: track.codec,
    width,
    height,
    duration: await input.computeDuration(),
    packets: stats.packetCount,
    psnr: [],
  };
  const d = live.result?.derived;
  const project = live.project;
  if (!d || !project) return out;
  const sink = new CanvasSink(track, { width, height, fit: 'fill' });
  const ref = new OffscreenCanvas(width, height);
  const rctx = ref.getContext('2d', { alpha: false }) as OffscreenCanvasRenderingContext2D;
  for (const k of opts.frames) {
    // The middle of frame k's interval, so container timestamp rounding can't pick a neighbour.
    const frame = await sink.getCanvas((k + 0.5) / opts.fps);
    if (!frame) {
      out.psnr.push(0);
      continue;
    }
    renderFrame(
      rctx,
      project,
      d,
      { images: imageAssets(useStudio.getState().images) },
      opts.start + k / opts.fps,
      { width, height, quality: 'final', subtitles: opts.subtitles },
    );
    out.psnr.push(psnr(pixels(frame.canvas, width, height), pixels(ref, width, height)));
  }
  input.dispose?.();
  return out;
}
