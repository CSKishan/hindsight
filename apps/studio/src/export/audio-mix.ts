/**
 * The export's soundtrack, made in the worker: the voiceover and the music bed are decoded with
 * Mediabunny (WebCodecs), resampled to 48 kHz stereo, mixed with the `audio` settings (levels,
 * ducking under the voice, fades) and handed to the encoder block by block, in step with the
 * frames. Nothing is decoded in full, so long videos stay light on memory.
 */
import {
  dbToGain,
  fillGain,
  type Interval,
  musicGainAt,
  Resampler,
  type Settings,
  speechIntervals,
} from '@hindsight/core';
import { ALL_FORMATS, AudioSample, AudioSampleSink, BlobSource, Input } from 'mediabunny';

export const MIX_RATE = 48000;
export const MIX_CHANNELS = 2;

export interface ExportAudio {
  voice?: Blob;
  music?: Blob;
  /** Timed words (voice time = video time), for ducking. */
  words: Array<{ start: number; end: number }>;
  settings: Settings['audio'];
  /** The whole video's length, for the music's fade-out. */
  videoDuration: number;
  codec: 'aac' | 'opus';
}

/** One decoded, resampled source read in blocks from a start time; the music loops. */
class Stream {
  private iter: AsyncGenerator<AudioSample, void, unknown> | null = null;
  private resampler: Resampler | null = null;
  private done = false;
  private readonly out = [new Float32Array(0), new Float32Array(0)];

  private constructor(
    private readonly input: Input,
    private readonly sink: AudioSampleSink,
    private readonly start: number,
    private readonly loop: boolean,
  ) {}

  static async open(blob: Blob, start: number, loop: boolean, what: string): Promise<Stream> {
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    if (!track) {
      input.dispose();
      throw new Error(`The ${what} has no audio this browser can read.`);
    }
    if (!(await track.canDecode())) {
      input.dispose();
      throw new Error(
        `This browser can't decode the ${what} (${track.codec ?? 'unknown codec'}). Try MP3, WAV or M4A.`,
      );
    }
    let from = start;
    if (loop) {
      const dur = await input.computeDuration().catch(() => 0);
      from = dur > 0 ? start % dur : 0;
    }
    return new Stream(input, new AudioSampleSink(track), from, loop);
  }

  /** The next n frames at MIX_RATE, stereo (reused buffers: copy before the next call). */
  async read(n: number): Promise<Float32Array[]> {
    if ((this.out[0] as Float32Array).length !== n)
      for (let c = 0; c < MIX_CHANNELS; c++) this.out[c] = new Float32Array(n);
    if (!this.iter) this.iter = this.sink.samples(this.start);
    while (!this.done && (!this.resampler || this.resampler.needed(n) > 0)) {
      const next = await (this.iter as AsyncGenerator<AudioSample, void, unknown>).next();
      if (next.done) {
        if (this.loop && this.resampler) {
          this.iter = this.sink.samples(0);
          continue;
        }
        this.done = true;
        this.resampler?.end();
        break;
      }
      const s = next.value;
      try {
        if (!this.resampler) {
          // Start mid-sample if the first one begins before our start time.
          const offset = this.start - s.timestamp;
          this.resampler = new Resampler(
            s.sampleRate,
            MIX_RATE,
            MIX_CHANNELS,
            offset * s.sampleRate,
          );
        }
        const planes: Float32Array[] = [];
        for (let c = 0; c < s.numberOfChannels; c++) {
          const p = new Float32Array(s.numberOfFrames);
          s.copyTo(p, { planeIndex: c, format: 'f32-planar' });
          planes.push(p);
        }
        this.resampler.push(planes);
      } finally {
        s.close();
      }
    }
    if (!this.resampler) {
      for (const o of this.out) o.fill(0);
      return this.out;
    }
    this.resampler.pull(this.out, n);
    return this.out;
  }

  dispose() {
    void this.iter?.return(undefined);
    this.input.dispose();
  }
}

const softClip = (x: number) => {
  const a = Math.abs(x);
  if (a <= 0.9) return x;
  return Math.sign(x) * (0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1));
};

export class Mixer {
  private readonly voiceGain: number;
  private readonly speech: Interval[];
  private gainBuf = new Float32Array(0);

  private constructor(
    private readonly a: ExportAudio,
    private readonly voice: Stream | null,
    private readonly music: Stream | null,
  ) {
    this.voiceGain = dbToGain(a.settings.voiceGain);
    this.speech = speechIntervals(a.words);
  }

  /** Null when there's nothing to mix (no voiceover or music, or both switched off). */
  static async create(a: ExportAudio, start: number): Promise<Mixer | null> {
    const wantVoice = !!a.voice && a.settings.includeVoice;
    const wantMusic = !!a.music && a.settings.includeMusic;
    if (!wantVoice && !wantMusic) return null;
    const voice = wantVoice ? await Stream.open(a.voice as Blob, start, false, 'voiceover') : null;
    try {
      const music = wantMusic ? await Stream.open(a.music as Blob, start, true, 'music') : null;
      return new Mixer(a, voice, music);
    } catch (e) {
      voice?.dispose();
      throw e;
    }
  }

  /**
   * The next `n` frames of the mix for video time `t` (seconds from the start of the video, not
   * of the range), as a sample stamped `timestamp` (seconds from the start of the file).
   */
  async block(n: number, t: number, timestamp: number): Promise<AudioSample> {
    const data = new Float32Array(n * MIX_CHANNELS);
    if (this.voice) {
      const v = await this.voice.read(n);
      for (let c = 0; c < MIX_CHANNELS; c++) {
        const src = v[c] as Float32Array;
        const o = c * n;
        for (let i = 0; i < n; i++) data[o + i] = (src[i] as number) * this.voiceGain;
      }
    }
    if (this.music) {
      const m = await this.music.read(n);
      if (this.gainBuf.length !== n) this.gainBuf = new Float32Array(n);
      fillGain(this.gainBuf, t, MIX_RATE, (x) =>
        musicGainAt(x, this.a.videoDuration, this.a.settings, this.speech),
      );
      for (let c = 0; c < MIX_CHANNELS; c++) {
        const src = m[c] as Float32Array;
        const o = c * n;
        for (let i = 0; i < n; i++)
          data[o + i] = (data[o + i] as number) + (src[i] as number) * (this.gainBuf[i] as number);
      }
    }
    for (let i = 0; i < data.length; i++) data[i] = softClip(data[i] as number);
    return new AudioSample({
      data,
      format: 'f32-planar',
      numberOfChannels: MIX_CHANNELS,
      sampleRate: MIX_RATE,
      timestamp,
    });
  }

  dispose() {
    this.voice?.dispose();
    this.music?.dispose();
  }
}
