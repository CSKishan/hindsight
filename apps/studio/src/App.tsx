import { cameraAt, VERSION } from '@hindsight/core';
import { directorTransform, type RenderProject } from '@hindsight/render';
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { loadSample } from './actions.ts';
import { Controls } from './components/Controls.tsx';
import { Director } from './components/Director.tsx';
import { NowPanel, Transport } from './components/Transport.tsx';
import { Viewer } from './components/Viewer.tsx';
import { derive, type DeriveResult } from './derive.ts';
import { actStep, beatStep, revealTime } from './jumps.ts';
import { live, setLive } from './live.ts';
import { jumpTo, startPlayer, togglePlay } from './player.ts';
import { CameraStep } from './steps/CameraStep.tsx';
import { LayoutStep } from './steps/LayoutStep.tsx';
import { LogoStep } from './steps/LogoStep.tsx';
import { ScriptStep } from './steps/ScriptStep.tsx';
import { CURRENT_MILESTONE, STEPS } from './steps.ts';
import { type StepId, useStudio } from './store.ts';

function useDerived(): DeriveResult {
  const s = useStudio(
    useShallow((st) => ({
      beatsSource: st.beatsSource,
      logo: st.logo,
      settings: st.settings,
      seed: st.seed,
      pins: st.pins,
      regionOrder: st.regionOrder,
      actColours: st.actColours,
      timingMode: st.timingMode,
    })),
  );
  return derive({
    beatsSource: s.beatsSource,
    logoImage: s.logo?.image ?? null,
    backgroundHex: s.logo?.backgroundHex,
    settings: s.settings,
    seed: s.seed,
    pins: s.pins,
    regionOrder: s.regionOrder,
    actColours: s.actColours,
    timingMode: s.timingMode,
  });
}

/** Space, ← →, Shift+← →, Home and End (SPEC §5). */
function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === ' ' && el?.closest('button, summary, a')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const d = live.result?.derived;
      if (!d) return;
      const st = useStudio.getState();
      const tl = d.timeline;
      const beat = cameraAt(tl, st.t, st.settings).beat;
      const actStarts = d.beats.flatMap((b, k) =>
        k === 0 || b.actId !== d.beats[k - 1]?.actId ? [k] : [],
      );
      let handled = true;
      if (e.key === ' ') togglePlay();
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const dir = e.key === 'ArrowLeft' ? -1 : 1;
        jumpTo(
          e.shiftKey ? actStep(tl, actStarts, beat, dir, st.t) : beatStep(tl, beat, dir, st.t),
        );
      } else if (e.key === 'Home') jumpTo(0);
      else if (e.key === 'End') jumpTo(revealTime(tl));
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

let booted = false;
let pendingT: string | null = null;

/** URL parameters: ?sample=ring-gap-bar&beats=101|demo&acts=4&seed=11&t=12.5|reveal&mode=&speed=&aspect=&step=&debug=1 */
function useBoot(result: DeriveResult) {
  useEffect(() => {
    if (booted) return;
    booted = true;
    const q = new URLSearchParams(location.search);
    const st = useStudio.getState();
    const step = q.get('step');
    if (step && STEPS.some((s) => s.id === step)) st.setStep(step as StepId);
    const sample = q.get('sample');
    if (sample) {
      const beats = q.get('beats');
      const opts: Parameters<typeof loadSample>[0] = { shape: sample };
      if (beats) opts.beats = beats === 'demo' ? 'demo' : Number(beats);
      if (q.get('acts')) opts.acts = Number(q.get('acts'));
      if (q.get('seed')) opts.seed = Number(q.get('seed'));
      if (!step) st.setStep('layout');
      const mode = q.get('mode');
      if (mode === 'all' || mode === 'appear' || mode === 'sealed')
        st.setSettings({ visibility: { mode } });
      const aspect = q.get('aspect');
      if (aspect === '16:9' || aspect === '9:16') st.setSettings({ export: { aspect } });
      if (q.get('speed')) st.setSpeed(Number(q.get('speed')));
      pendingT = q.get('t');
      void loadSample(opts);
    }
    if (q.get('debug') === '1') {
      (window as unknown as Record<string, unknown>).__hindsight = {
        camera: (t: number) => {
          const d = live.result?.derived;
          return d ? cameraAt(d.timeline, t, useStudio.getState().settings) : null;
        },
        /** Client coordinates of beat k's tile in the director's view. */
        directorPoint: (k: number) => {
          const d = live.result?.derived;
          const canvas = document.getElementById('director-canvas') as HTMLCanvasElement | null;
          const tile = d?.layout.tiles.find((x) => x.id === d.path.order[k]);
          if (!d || !canvas || !tile) return null;
          const r = canvas.getBoundingClientRect();
          const dpr = canvas.width / r.width;
          const tr = directorTransform(d, canvas.width, canvas.height, dpr);
          return {
            x: r.left + (canvas.width / 2 + (tile.x - tr.cx) * tr.s) / dpr,
            y: r.top + (canvas.height / 2 + (tile.y - tr.cy) * tr.s) / dpr,
          };
        },
        info: () => {
          const d = live.result?.derived;
          return d
            ? {
                tiles: d.layout.tiles.length,
                pitchX: d.layout.pitchX,
                order: d.path.order,
                moves: d.path.moves,
                pullStart: d.timeline.pullStart,
                duration: d.timeline.duration,
              }
            : null;
        },
      };
    }
  }, []);
  useEffect(() => {
    const tl = result.derived?.timeline;
    if (pendingT === null || !tl) return;
    const v = pendingT;
    pendingT = null;
    jumpTo(v === 'reveal' ? revealTime(tl) : v === 'end' ? tl.duration : Number(v) || 0);
  }, [result.derived]);
}

export function App() {
  const step = useStudio((s) => s.step);
  const setStep = useStudio((s) => s.setStep);
  const settings = useStudio((s) => s.settings);
  const pins = useStudio((s) => s.pins);
  const result = useDerived();
  const palette = result.analysis?.ok ? result.analysis.value.palette.entries : null;
  const project = useMemo<RenderProject>(
    () => ({ settings, palette: palette ?? [], pins }),
    [settings, palette, pins],
  );
  useLayoutEffect(() => setLive(result, project), [result, project]);
  useEffect(() => startPlayer(), []);
  useKeyboard();
  useBoot(result);

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const active = STEPS[stepIndex] ?? STEPS[0];
  const showStage = stepIndex >= 2;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <h1>Hindsight Studio</h1>
        </div>
        <p className="tagline">Every scene makes sense in hindsight.</p>
        <span className="version mono">v{VERSION} · pre-alpha</span>
      </header>

      <div className="body">
        <nav className="steps" aria-label="Steps">
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="step"
                  aria-current={s.id === step ? 'step' : undefined}
                  onClick={() => setStep(s.id)}
                >
                  <span className="step-num mono">{i + 1}</span>
                  <span className="step-title">{s.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <main className="main">
          {active && (
            <section className="card panel" aria-labelledby="panel-title">
              <div className="cardhead">
                <h2 id="panel-title">{active.title}</h2>
                {active.milestone > CURRENT_MILESTONE && (
                  <span className="chip mono">
                    {active.id === 'script' ? 'full step in' : 'arrives in'} {active.milestone}
                  </span>
                )}
              </div>
              <StepPanel id={active.id} summary={active.summary} result={result} />
            </section>
          )}

          {showStage && (
            <>
              <div className="stage">
                <section className="card" aria-label="Viewer">
                  <div className="cardhead">
                    <h2>What the viewer sees</h2>
                    <span className="mono dim small">
                      {settings.export.aspect} · camera on the board
                    </span>
                  </div>
                  <Viewer result={result} />
                  {result.derived && (
                    <>
                      <Transport result={result} />
                      <NowPanel result={result} />
                    </>
                  )}
                </section>
                <section className="card" aria-label="Director's view">
                  <div className="cardhead">
                    <h2>Director's view</h2>
                    <span className="mono dim small">the viewer never sees this</span>
                  </div>
                  <Director result={result} />
                </section>
              </div>
              {result.derived && <Controls result={result} />}
            </>
          )}
        </main>
      </div>
      <footer className="foot dim">
        Fonts: DM Sans and IBM Plex Mono, SIL Open Font License 1.1 (
        <a href={`${import.meta.env.BASE_URL}fonts/LICENSES.txt`}>licences</a>). No accounts, no
        servers, no tracking: everything stays in this browser.
      </footer>
    </div>
  );
}

function StepPanel({ id, summary, result }: { id: StepId; summary: string; result: DeriveResult }) {
  switch (id) {
    case 'script':
      return <ScriptStep result={result} />;
    case 'logo':
      return <LogoStep result={result} />;
    case 'layout':
      return <LayoutStep result={result} />;
    case 'camera':
      return <CameraStep />;
    default:
      return <p className="dim">{summary}</p>;
  }
}
