import { cameraAt } from '@hindsight/core';
import { renderFrame } from '@hindsight/render';
import { useCallback, useRef } from 'react';
import { loadSample } from '../actions.ts';
import type { DeriveResult } from '../derive.ts';
import { live } from '../live.ts';
import { useStudio } from '../store.ts';
import { fitCanvas, useCanvasRedraw } from './canvas.ts';

const MOVE_NAMES: Record<string, string> = {
  hold: 'HOLD · slow push-in',
  nudge: 'NUDGE · next door',
  glide: 'GLIDE · a few tiles',
  swoop: 'SWOOP · act change',
  pullback: 'PULL-BACK',
  reveal: 'REVEAL',
};

/** What the viewer sees: renderFrame on a canvas, plus the mockup's HUD chips (not part of the video). */
export function Viewer({ result }: { result: DeriveResult }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const aspect = useStudio((s) => s.settings.export.aspect);
  const derived = result.derived;

  const draw = useCallback((canvas: HTMLCanvasElement) => {
    const { w, h, dpr } = fitCanvas(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const d = live.result?.derived;
    const project = live.project;
    if (!d || !project) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      return;
    }
    const t = useStudio.getState().t;
    renderFrame(ctx, project, d, {}, t, {
      width: w,
      height: h,
      quality: 'preview',
      subtitles: project.settings.subtitles.enabled,
      pixelRatio: dpr,
    });
    canvas.dataset.t = t.toFixed(3);
    canvas.dataset.fonts = document.documentElement.dataset.fonts ?? 'loading';
  }, []);
  useCanvasRedraw(ref, draw);

  return (
    <div className={`screen${aspect === '9:16' ? ' tall' : ''}`}>
      <canvas
        ref={ref}
        id="viewer-canvas"
        role="img"
        aria-label="The camera's view of the board"
        hidden={!derived}
      />
      {derived ? <Hud result={result} /> : <EmptyViewer result={result} />}
    </div>
  );
}

function Hud({ result }: { result: DeriveResult }) {
  const t = useStudio((s) => s.t);
  const settings = useStudio((s) => s.settings);
  const d = result.derived;
  if (!d) return null;
  const cam = cameraAt(d.timeline, t, settings);
  const beat = d.beats[cam.beat];
  const act = d.acts.find((a) => a.id === beat?.actId);
  return (
    <>
      <div className="hud tl">
        <span className="chip">
          <i style={{ background: act?.colourHex ?? '#888' }} />
          <span data-testid="act-chip">{act?.name ?? ''}</span>
        </span>
      </div>
      <div className="hud tr">
        <span className="chip mono" data-testid="move-chip">
          {MOVE_NAMES[cam.kind] ?? cam.kind}
        </span>
      </div>
    </>
  );
}

function EmptyViewer({ result }: { result: DeriveResult }) {
  const hasBeats = useStudio((s) => !!s.beatsSource);
  const hasLogo = useStudio((s) => !!s.logo);
  let text = 'Load a script and a logo to start the preview.';
  if (hasBeats && !hasLogo) text = 'Add a logo in step 3 to lay out the board.';
  if (!hasBeats && hasLogo) text = 'Pick the beats in step 1 to fill the board.';
  return (
    <div className="empty">
      {result.error ? (
        <p role="alert" className="error">
          {result.error}
        </p>
      ) : (
        <p>{text}</p>
      )}
      <button type="button" className="btn" onClick={() => void loadSample()}>
        Load the ring sample
      </button>
    </div>
  );
}
