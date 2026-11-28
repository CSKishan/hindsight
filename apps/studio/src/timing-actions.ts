/** Voiceover audio and timing files (SPEC §5 step 6, §8.6). */
import { parseTimingFile, TimingParseError, timingWords } from '@hindsight/core';
import { attachAudio, attachMusic } from './player.ts';
import { useStudio } from './store.ts';

const st = () => useStudio.getState();

export function loadTimingFile(name: string, text: string): string | null {
  try {
    const file = parseTimingFile(text, name);
    const words = timingWords(file);
    if (!words.length) return 'That file has no timed words.';
    useStudio.setState({
      timing: {
        fileName: name,
        source: file.kind === 'words' ? 'words' : 'cues',
        words,
        notices: file.notices,
        text,
      },
      playing: false,
    });
    return null;
  } catch (e) {
    return e instanceof TimingParseError
      ? e.message
      : `Couldn't read the timing file: ${String(e)}`;
  }
}

export const clearTiming = () => useStudio.setState({ timing: null });

/** Loads the voiceover for preview. Its clock drives playback (SPEC §11). */
export async function loadAudio(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const duration = await attachAudio(url);
    const old = st().audio;
    if (old) URL.revokeObjectURL(old.url);
    useStudio.setState({ audio: { fileName: file.name, url, duration }, playing: false });
    return null;
  } catch {
    URL.revokeObjectURL(url);
    return "That audio file couldn't be played in this browser. Try MP3, WAV or M4A.";
  }
}

export function clearAudio(): void {
  const old = st().audio;
  void attachAudio(null);
  if (old) URL.revokeObjectURL(old.url);
  useStudio.setState({ audio: null, playing: false });
}

/** Loads the music bed: it loops under the voice in the preview and the export. */
export async function loadMusic(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const duration = await attachMusic(url);
    const old = st().music;
    if (old) URL.revokeObjectURL(old.url);
    useStudio.setState({ music: { fileName: file.name, url, duration }, playing: false });
    return null;
  } catch {
    URL.revokeObjectURL(url);
    return "That music file couldn't be played in this browser. Try MP3, WAV or M4A.";
  }
}

export function clearMusic(): void {
  const old = st().music;
  void attachMusic(null);
  if (old) URL.revokeObjectURL(old.url);
  useStudio.setState({ music: null, playing: false });
}

export function applyWpm(wpm: number): void {
  st().setSettings({ beats: { wpm: Math.max(90, Math.min(240, Math.round(wpm))) } });
}
