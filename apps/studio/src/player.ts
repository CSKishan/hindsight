/**
 * Playback clock (SPEC §11): the voiceover's `currentTime` while it plays, otherwise the wall
 * clock times the speed (also after the voiceover ends, through the reveal). Each animation frame
 * reads the clock once, stores it and draws every canvas with it, so the preview can't drift from
 * the audio.
 */
import { dbToGain, type Interval, musicGainAt, speechIntervals } from '@hindsight/core';
import { liveDuration } from './live.ts';
import { useStudio } from './store.ts';

let raf = 0;
let last = 0;
let audio: HTMLAudioElement | null = null;
/** The music bed: loops, follows the clock, and ducks under the voice like the export. */
let music: HTMLAudioElement | null = null;
const drawers = new Set<() => void>();

let speechCache: { words: unknown; iv: Interval[] } | null = null;
function speech(): Interval[] {
  const words = useStudio.getState().timing?.words ?? [];
  if (speechCache?.words !== words) speechCache = { words, iv: speechIntervals(words) };
  return speechCache.iv;
}

/** Sets the preview's voice and music levels for time t (the export's mix, capped at full volume). */
function applyMix(t: number) {
  const a = useStudio.getState().settings.audio;
  if (audio) audio.volume = a.includeVoice ? Math.min(1, dbToGain(a.voiceGain)) : 0;
  if (music)
    music.volume = a.includeMusic ? Math.min(1, musicGainAt(t, liveDuration(), a, speech())) : 0;
}

/** Keeps the music at t (looped), playing or not. */
function syncMusic(t: number, play: boolean) {
  if (!music || !Number.isFinite(music.duration) || music.duration <= 0) return;
  const want = t % music.duration;
  if (Math.abs(music.currentTime - want) > 0.25) music.currentTime = want;
  music.playbackRate = useStudio.getState().speed;
  if (play && music.paused)
    void music.play().catch(() => {
      // Autoplay refused: the preview carries on without music.
    });
  if (!play) music.pause();
}

/** Sync measurements for the e2e test: how far the audio clock moved while a frame was drawn. */
export const syncStats = { frames: 0, maxLag: 0, audioFrames: 0 };

export function addDrawer(fn: () => void): () => void {
  drawers.add(fn);
  return () => drawers.delete(fn);
}

export const playerRunning = () => raf !== 0;

const audioCovers = (t: number) =>
  !!audio && Number.isFinite(audio.duration) && t < audio.duration - 0.02;

function tick(now: number) {
  const st = useStudio.getState();
  if (!st.playing) {
    raf = 0;
    audio?.pause();
    music?.pause();
    return;
  }
  const dur = liveDuration();
  let t: number;
  const fromAudio = !!audio && !audio.paused && !audio.ended;
  if (fromAudio && audio) t = audio.currentTime;
  else t = st.t + Math.min(0.1, (now - last) / 1000) * st.speed;
  last = now;
  t = Math.min(dur, t);
  st.seek(t);
  applyMix(t);
  syncMusic(t, t < dur);
  for (const d of drawers) d();
  syncStats.frames++;
  if (fromAudio && audio) {
    syncStats.audioFrames++;
    syncStats.maxLag = Math.max(syncStats.maxLag, Math.abs(audio.currentTime - t));
  }
  if (t >= dur) {
    st.setPlaying(false);
    raf = 0;
    for (const d of drawers) d();
    return;
  }
  raf = requestAnimationFrame(tick);
}

function startAudio(t: number) {
  if (!audio || !audioCovers(t)) return;
  audio.currentTime = t;
  audio.playbackRate = useStudio.getState().speed;
  void audio.play().catch(() => {
    // Autoplay refused: the wall clock carries on.
  });
}

export function startPlayer(): () => void {
  return useStudio.subscribe((s, prev) => {
    if (s.playing && !prev.playing) {
      last = performance.now();
      startAudio(s.t);
      if (!raf) raf = requestAnimationFrame(tick);
    } else if (!s.playing && prev.playing) {
      audio?.pause();
      music?.pause();
    }
    if (s.speed !== prev.speed && audio) audio.playbackRate = s.speed;
    if (s.speed !== prev.speed && music) music.playbackRate = s.speed;
  });
}

/** Attaches the music bed (null detaches it). Resolves with its duration. */
export function attachMusic(url: string | null): Promise<number> {
  music?.pause();
  if (!url) {
    music = null;
    return Promise.resolve(0);
  }
  const el = new Audio();
  el.preload = 'auto';
  el.loop = true;
  return new Promise((resolve, reject) => {
    el.onloadedmetadata = () => {
      music = el;
      resolve(el.duration);
    };
    el.onerror = () => reject(new Error('audio'));
    el.src = url;
  });
}

/** Attaches the voiceover (null detaches it). Resolves with its duration. */
export function attachAudio(url: string | null): Promise<number> {
  audio?.pause();
  if (!url) {
    audio = null;
    return Promise.resolve(0);
  }
  const el = new Audio();
  el.preload = 'auto';
  return new Promise((resolve, reject) => {
    el.onloadedmetadata = () => {
      audio = el;
      resolve(el.duration);
    };
    el.onerror = () => reject(new Error('audio'));
    el.src = url;
  });
}

/** The audio element, for tests (playbackRate) and the debug hook. */
export const audioElement = () => audio;

export function togglePlay(): void {
  const st = useStudio.getState();
  if (st.playing) return st.setPlaying(false);
  const dur = liveDuration();
  if (!dur) return;
  if (st.t >= dur - 0.01) st.seek(0);
  st.setPlaying(true);
}

/** Seeks and pauses (jumps, keyboard, director clicks). */
export function jumpTo(t: number): void {
  const st = useStudio.getState();
  st.setPlaying(false);
  const to = Math.min(liveDuration(), Math.max(0, t));
  if (audio && audioCovers(to)) audio.currentTime = to;
  syncMusic(to, false);
  st.seek(to);
}

/** Seeks without pausing (the seek bar). */
export function seekTo(t: number): void {
  const st = useStudio.getState();
  const to = Math.min(liveDuration(), Math.max(0, t));
  if (audio) {
    if (audioCovers(to)) {
      audio.currentTime = to;
      if (st.playing && audio.paused) startAudio(to);
    } else audio.pause();
  }
  syncMusic(to, st.playing);
  st.seek(to);
}

export function formatTime(s: number): string {
  const r = Math.max(0, Math.round(s));
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}
