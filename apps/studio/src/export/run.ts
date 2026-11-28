/**
 * Export from the Studio (SPEC §14 item 1): picks the codec (H.264 MP4, else VP9 WebM, else a
 * clear message), prepares the job (derived data, image mips, fonts), runs the worker, reports
 * progress and time left, streams to disk when the browser allows it, and cleans up on cancel.
 */
import { canEncodeAudio, canEncodeVideo, Quality } from 'mediabunny';
import { MIX_CHANNELS, MIX_RATE } from './audio-mix.ts';
import { create } from 'zustand';
import { imageAssets, imageFile } from '../assets.ts';
import { download } from '../files.ts';
import { live } from '../live.ts';
import { useStudio } from '../store.ts';
import { activeStyle, userFontData } from '../styles.ts';
import { bundledFontFaces } from './fonts.ts';
import {
  type ExportAudio,
  type ExportCodec,
  type ExportImage,
  type ExportJob,
  frameCount,
  type FromWorker,
} from './types.ts';

export const RESOLUTIONS = { '720p': 720, '1080p': 1080, '1440p': 1440, '2160p': 2160 } as const;
/** In-memory exports above this warn ("Export a range instead"). */
export const MEMORY_WARN_BYTES = 1.5e9;

export interface ExportSize {
  width: number;
  height: number;
}

export function exportSize(
  resolution: keyof typeof RESOLUTIONS,
  aspect: '16:9' | '9:16',
): ExportSize {
  const short = RESOLUTIONS[resolution];
  const long = Math.round((short * 16) / 9 / 2) * 2;
  return aspect === '16:9' ? { width: long, height: short } : { width: short, height: long };
}

/** The range in seconds, clamped to the video. */
export function exportRange(): { start: number; end: number } | null {
  const d = live.result?.derived;
  if (!d) return null;
  const range = useStudio.getState().settings.export.range;
  const dur = d.timeline.duration;
  if (range === 'full') return { start: 0, end: dur };
  const start = Math.max(0, Math.min(dur, range.start));
  const end = Math.max(start + 1 / 60, Math.min(dur, range.end));
  return { start, end };
}

export type ExportStatus =
  | { state: 'idle' }
  | { state: 'running'; frame: number; frames: number; startedAt: number; codec: ExportCodec }
  | {
      state: 'done';
      bytes: number;
      fileName: string;
      seconds: number;
      frames: number;
      /** Whether the video has a soundtrack. */
      audio: boolean;
    }
  | { state: 'error'; message: string };

export const useExport = create<{ status: ExportStatus; lastBlob: Blob | null }>(() => ({
  status: { state: 'idle' },
  lastBlob: null,
}));

let worker: Worker | null = null;

/** Workers alive right now (the e2e test checks cancel cleans up). */
export const exportWorkers = () => (worker ? 1 : 0);

/** H.264 when the browser can encode it at this size, else VP9, else null. */
export async function chooseCodec(size: ExportSize, bitrate: number): Promise<ExportCodec | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const opts = { ...size, bitrate: new Quality({ bitrate }) };
  if (await canEncodeVideo('avc', opts)) return 'avc';
  if (await canEncodeVideo('vp9', opts)) return 'vp9';
  return null;
}

export const NO_ENCODER =
  "This browser can't encode video. Use a recent version of Chrome or Edge to export.";

async function copyImages(): Promise<ExportImage[]> {
  const st = useStudio.getState();
  const assets = imageAssets(st.images);
  const out: ExportImage[] = [];
  for (const img of st.images) {
    if (!img.beatId) continue;
    const asset = assets.get(img.beatId);
    const file = imageFile(img.id);
    if (!asset || !file) continue;
    out.push({
      beatId: img.beatId,
      width: asset.width,
      height: asset.height,
      levels: await Promise.all(
        asset.levels.map(async (l) => ({
          width: l.width,
          height: l.height,
          bitmap: await createImageBitmap(l.source as ImageBitmap),
        })),
      ),
      file,
    });
  }
  return out;
}

export interface StartOptions {
  /** Stream into a file the user picks (File System Access). */
  toDisk: boolean;
}

/** AAC in MP4 where the browser can encode it, else Opus (MP4 and WebM both carry it). */
export async function chooseAudioCodec(video: ExportCodec): Promise<'aac' | 'opus' | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const opts = { numberOfChannels: MIX_CHANNELS, sampleRate: MIX_RATE };
  if (video === 'avc' && (await canEncodeAudio('aac', opts))) return 'aac';
  if (await canEncodeAudio('opus', opts)) return 'opus';
  return null;
}

/** What goes into the soundtrack, or null for a silent video. */
async function exportAudio(codec: ExportCodec, videoDuration: number) {
  const s = useStudio.getState();
  const a = s.settings.audio;
  const voice = a.includeVoice && s.audio ? s.audio.url : null;
  const music = a.includeMusic && s.music ? s.music.url : null;
  if (!voice && !music) return null;
  const audioCodec = await chooseAudioCodec(codec);
  if (!audioCodec) return null;
  const blob = (url: string) => fetch(url).then((r) => r.blob());
  const out: ExportAudio = {
    words: s.timing?.words.map((w) => ({ start: w.start, end: w.end })) ?? [],
    settings: a,
    videoDuration,
    codec: audioCodec,
  };
  if (voice) out.voice = await blob(voice);
  if (music) out.music = await blob(music);
  return out;
}

export async function startExport(opts: StartOptions): Promise<void> {
  const d = live.result?.derived;
  const project = live.project;
  const range = exportRange();
  if (!d || !project || !range) return;
  if (worker) return;
  const s = useStudio.getState().settings.export;
  const size = exportSize(s.resolution, s.aspect);
  const bitrate = s.bitrate * 1e6;
  const codec = await chooseCodec(size, bitrate);
  if (!codec) {
    useExport.setState({ status: { state: 'error', message: NO_ENCODER } });
    return;
  }
  const ext = codec === 'avc' ? 'mp4' : 'webm';
  const fileName = `hindsight-${s.aspect === '9:16' ? 'vertical' : 'video'}-${s.resolution}.${ext}`;

  let handle: FileSystemFileHandle | undefined;
  if (opts.toDisk && 'showSaveFilePicker' in window) {
    try {
      handle = await (
        window as unknown as {
          showSaveFilePicker(o: object): Promise<FileSystemFileHandle>;
        }
      ).showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description: codec === 'avc' ? 'MP4 video' : 'WebM video',
            accept: { [codec === 'avc' ? 'video/mp4' : 'video/webm']: [`.${ext}`] },
          },
        ],
      });
    } catch {
      return; // The user closed the save dialog.
    }
  }

  const style = activeStyle(s.aspect);
  const job: ExportJob = {
    project,
    derived: d,
    images: await copyImages(),
    fonts: [
      ...bundledFontFaces(),
      ...[...userFontData.entries()]
        .filter(([family]) => family === style.font || family === style.labelFont)
        .map(([family, data]) => ({ family, source: data.slice(0) })),
    ],
    ...size,
    fps: s.fps,
    bitrate,
    codec,
    start: range.start,
    end: range.end,
    subtitles: s.burnSubtitles,
  };
  if (handle) job.handle = handle;
  const audio = await exportAudio(codec, d.timeline.duration);
  if (audio) job.audio = audio;

  const frames = frameCount(range.start, range.end, s.fps);
  const startedAt = performance.now();
  useExport.setState({
    status: { state: 'running', frame: 0, frames, startedAt, codec },
    lastBlob: null,
  });
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker = w;
  const finish = () => {
    w.terminate();
    if (worker === w) worker = null;
  };
  w.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data;
    if (m.type === 'progress') {
      const cur = useExport.getState().status;
      if (cur.state === 'running')
        useExport.setState({ status: { ...cur, frame: m.frame, frames: m.frames } });
    } else if (m.type === 'done') {
      finish();
      let blob: Blob | null = null;
      if (m.buffer) {
        blob = new Blob([m.buffer], { type: m.mime });
        download(fileName, blob);
      }
      useExport.setState({
        lastBlob: blob,
        status: {
          state: 'done',
          bytes: m.bytes,
          fileName: handle?.name ?? fileName,
          seconds: (performance.now() - startedAt) / 1000,
          frames: m.frames,
          audio: m.audio,
        },
      });
    } else if (m.type === 'cancelled') {
      finish();
      useExport.setState({ status: { state: 'idle' }, lastBlob: null });
    } else {
      finish();
      useExport.setState({ status: { state: 'error', message: m.message } });
    }
  };
  w.onerror = (e) => {
    finish();
    useExport.setState({ status: { state: 'error', message: e.message || 'The export failed.' } });
  };
  const transfer = job.images.flatMap((i) => i.levels.map((l) => l.bitmap));
  w.postMessage({ type: 'start', job }, transfer);
}

/** Stops the export; the worker discards everything it wrote, then exits. */
export function cancelExport(): void {
  if (!worker) return;
  const w = worker;
  w.postMessage({ type: 'cancel' });
  // If the worker is stuck (e.g. a hung encoder), stop it anyway after a moment.
  setTimeout(() => {
    if (worker === w) {
      w.terminate();
      worker = null;
      useExport.setState({ status: { state: 'idle' }, lastBlob: null });
    }
  }, 5000);
}
