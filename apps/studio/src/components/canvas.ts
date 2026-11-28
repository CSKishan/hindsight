/** Canvas sizing and redraw scheduling shared by the viewer and the director's view. */
import { useEffect } from 'react';
import { fontsReady } from '../fonts.ts';
import { onLive } from '../live.ts';
import { addDrawer, playerRunning } from '../player.ts';
import { useStudio } from '../store.ts';

/** Matches the backing store to the CSS size, with the device pixel ratio capped at 2 (SPEC §11). */
export function fitCanvas(canvas: HTMLCanvasElement): { w: number; h: number; dpr: number } {
  const r = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width * dpr));
  const h = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h, dpr };
}

/**
 * Calls `draw` (coalesced to one per animation frame) whenever the store or the derived data
 * changes, the canvas resizes or the fonts finish loading. During playback the player calls it
 * directly in its own frame, right after reading the clock, so the picture never lags the clock.
 */
export function useCanvasRedraw(
  ref: React.RefObject<HTMLCanvasElement | null>,
  draw: (canvas: HTMLCanvasElement) => void,
): void {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let pending = 0;
    let alive = true;
    const run = () => {
      pending = 0;
      if (alive) draw(canvas);
    };
    const schedule = () => {
      if (!pending && !playerRunning()) pending = requestAnimationFrame(run);
    };
    const removeDrawer = addDrawer(() => {
      if (alive) draw(canvas);
    });
    const unsubStore = useStudio.subscribe(schedule);
    const unsubLive = onLive(schedule);
    const ro = new ResizeObserver(schedule);
    ro.observe(canvas);
    void fontsReady.then(schedule);
    schedule();
    return () => {
      alive = false;
      if (pending) cancelAnimationFrame(pending);
      removeDrawer();
      unsubStore();
      unsubLive();
      ro.disconnect();
    };
  }, [ref, draw]);
}
