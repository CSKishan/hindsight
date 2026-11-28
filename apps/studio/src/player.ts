/** Playback clock: the wall clock times the speed (the audio clock arrives with the voiceover in M5). */
import { liveDuration } from './live.ts';
import { useStudio } from './store.ts';

let raf = 0;
let last = 0;

function tick(now: number) {
  const st = useStudio.getState();
  if (!st.playing) {
    raf = 0;
    return;
  }
  const dur = liveDuration();
  const dt = Math.min(0.1, (now - last) / 1000) * st.speed;
  last = now;
  const t = Math.min(dur, st.t + dt);
  st.seek(t);
  if (t >= dur) {
    st.setPlaying(false);
    raf = 0;
    return;
  }
  raf = requestAnimationFrame(tick);
}

export function startPlayer(): () => void {
  return useStudio.subscribe((s, prev) => {
    if (s.playing && !prev.playing) {
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(tick);
    }
  });
}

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
  st.seek(Math.min(liveDuration(), Math.max(0, t)));
}

export function formatTime(s: number): string {
  const r = Math.max(0, Math.round(s));
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
}
