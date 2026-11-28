/**
 * Export worker (SPEC §14 item 1). For each frame: renderFrame on an OffscreenCanvas, then
 * Mediabunny encodes it (WebCodecs; H.264 in MP4, or VP9 in WebM) with a key frame every 2 s and
 * encoder backpressure, and muxes it into memory or straight into a file on disk.
 */
import { type ImageAsset, renderFrame, visibleTiles } from '@hindsight/render';
import {
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  type StreamTargetChunk,
  WebMOutputFormat,
} from 'mediabunny';
import { Mixer, MIX_RATE } from './audio-mix.ts';
import { type ExportJob, frameCount, type FromWorker, type ToWorker } from './types.ts';

const post = (m: FromWorker, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(m, transfer);

let cancelled = false;

/** Full-size decodes, at most 24 at a time (SPEC §14: an LRU of about 24 bitmaps). */
const LRU_SIZE = 24;

async function loadFonts(job: ExportJob) {
  const fonts = (self as unknown as { fonts: FontFaceSet }).fonts;
  await Promise.all(
    job.fonts.map(async (f) => {
      const face = new FontFace(
        f.family,
        typeof f.source === 'string' ? `url(${f.source})` : f.source,
        f.weight ? { weight: f.weight } : {},
      );
      try {
        await face.load();
        fonts.add(face);
      } catch {
        // A missing face falls back like any canvas text; the export carries on.
      }
    }),
  );
}

async function run(job: ExportJob) {
  await loadFonts(job);
  const canvas = new OffscreenCanvas(job.width, job.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('This browser cannot draw in a worker (no OffscreenCanvas 2D).');

  // Assets: preview mips now, full-size decodes on demand.
  const assets = new Map<string, ImageAsset>();
  const files = new Map<string, Blob>();
  for (const img of job.images) {
    assets.set(img.beatId, {
      width: img.width,
      height: img.height,
      levels: img.levels.map((l) => ({
        width: l.width,
        height: l.height,
        source: l.bitmap,
        full: false,
      })),
    });
    files.set(img.beatId, img.file);
  }
  const full = new Map<string, ImageBitmap>(); // insertion order = recency
  const ensureFull = async (t: number) => {
    for (const v of visibleTiles(job.project, job.derived, t, job)) {
      const asset = assets.get(v.beatId);
      if (!asset) continue;
      const biggest = Math.max(0, ...asset.levels.filter((l) => !l.full).map((l) => l.width));
      if (biggest >= 1.25 * v.screenWidth || biggest >= asset.width) continue;
      let bmp = full.get(v.beatId);
      if (bmp) full.delete(v.beatId);
      else {
        bmp = await createImageBitmap(files.get(v.beatId) as Blob);
        asset.levels.push({ width: bmp.width, height: bmp.height, source: bmp, full: true });
      }
      full.set(v.beatId, bmp);
      while (full.size > LRU_SIZE) {
        const [oldId, oldBmp] = full.entries().next().value as [string, ImageBitmap];
        full.delete(oldId);
        const a = assets.get(oldId);
        if (a) a.levels = a.levels.filter((l) => !l.full);
        oldBmp.close();
      }
    }
  };

  let writable: FileSystemWritableFileStream | null = null;
  const target = job.handle
    ? new StreamTarget(
        (writable =
          await job.handle.createWritable()) as unknown as WritableStream<StreamTargetChunk>,
        { chunked: true },
      )
    : new BufferTarget();
  const format =
    job.codec === 'avc'
      ? new Mp4OutputFormat({ fastStart: job.handle ? false : 'in-memory' })
      : new WebMOutputFormat();
  const output = new Output({ format, target });
  const source = new CanvasSource(canvas, {
    codec: job.codec,
    bitrate: new Quality({ bitrate: job.bitrate }),
    keyFrameInterval: 2,
  });
  output.addVideoTrack(source, { frameRate: job.fps });

  const frames = frameCount(job.start, job.end, job.fps);
  const seconds = frames / job.fps;
  const mixer = job.audio ? await Mixer.create(job.audio, job.start) : null;
  let audioSource: AudioSampleSource | null = null;
  if (mixer && job.audio) {
    audioSource = new AudioSampleSource({
      codec: job.audio.codec,
      bitrate: new Quality({ bitrate: 192_000 }),
    });
    output.addAudioTrack(audioSource);
  }
  await output.start();

  /** Audio is written in 0.5 s blocks, kept a little ahead of the frames so the muxer interleaves. */
  const BLOCK = MIX_RATE / 2;
  const totalAudio = Math.round(seconds * MIX_RATE);
  let audioFrames = 0;
  const audioUpTo = async (t: number) => {
    if (!mixer || !audioSource) return;
    const until = Math.min(totalAudio, Math.round(t * MIX_RATE));
    while (audioFrames < until) {
      const n = Math.min(BLOCK, totalAudio - audioFrames);
      const rel = audioFrames / MIX_RATE;
      const sample = await mixer.block(n, job.start + rel, rel);
      try {
        await audioSource.add(sample);
      } finally {
        sample.close();
      }
      audioFrames += n;
    }
  };

  const cleanup = async () => {
    mixer?.dispose();
    for (const b of full.values()) b.close();
    for (const img of job.images) for (const l of img.levels) l.bitmap.close();
  };
  try {
    for (let i = 0; i < frames; i++) {
      if (cancelled) break;
      const t = job.start + i / job.fps;
      await ensureFull(t);
      renderFrame(ctx, job.project, job.derived, { images: assets }, t, {
        width: job.width,
        height: job.height,
        quality: 'final',
        subtitles: job.subtitles,
      });
      await source.add(i / job.fps, 1 / job.fps);
      await audioUpTo((i + 1) / job.fps + 0.5);
      if (i % 5 === 0 || i === frames - 1) post({ type: 'progress', frame: i + 1, frames });
    }
    if (!cancelled) await audioUpTo(seconds);
    if (cancelled) {
      await output.cancel();
      if (writable) await writable.abort().catch(() => undefined);
      if (job.handle) {
        // Remove the half-written file where the browser allows it (Chromium).
        const h = job.handle as FileSystemFileHandle & { remove?: () => Promise<void> };
        await h.remove?.().catch(() => undefined);
      }
      post({ type: 'cancelled' });
      return;
    }
    await output.finalize();
    if (target instanceof BufferTarget) {
      const buffer = target.buffer as ArrayBuffer;
      post(
        {
          type: 'done',
          frames,
          bytes: buffer.byteLength,
          mime: format.mimeType,
          extension: format.fileExtension,
          audio: !!audioSource,
          buffer,
        },
        [buffer],
      );
    } else {
      const file = await (job.handle as FileSystemFileHandle).getFile();
      post({
        type: 'done',
        frames,
        bytes: file.size,
        mime: format.mimeType,
        extension: format.fileExtension,
        audio: !!audioSource,
      });
    }
  } catch (err) {
    if (output.state !== 'canceled' && output.state !== 'finalized')
      await output.cancel().catch(() => undefined);
    if (writable) await writable.abort().catch(() => undefined);
    throw err;
  } finally {
    await cleanup();
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'cancel') {
    cancelled = true;
    return;
  }
  cancelled = false;
  run(m.job).catch((err: unknown) =>
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) }),
  );
};
