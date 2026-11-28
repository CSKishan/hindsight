import { cameraAt, PRESETS, VERSION } from '@hindsight/core';
import { directorTransform, renderFrame, type RenderProject } from '@hindsight/render';
import { hasImage, imageAssets } from './assets.ts';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { loadSample } from './actions.ts';
import { Controls } from './components/Controls.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ProjectBar } from './components/ProjectBar.tsx';
import { restoreAutosave, snapshot, startAutosave } from './persist/project.ts';
import { AUTOMATION_INPUT_ID, installAutomation } from './automation.ts';
import { Director } from './components/Director.tsx';
import { NowPanel, Transport } from './components/Transport.tsx';
import { Viewer } from './components/Viewer.tsx';
import { derive, type DeriveResult } from './derive.ts';
import { actStep, beatStep, revealTime } from './jumps.ts';
import { live, setLive } from './live.ts';
import { audioElement, jumpTo, startPlayer, syncStats, togglePlay } from './player.ts';
import { CameraStep } from './steps/CameraStep.tsx';
import { ExportStep } from './steps/ExportStep.tsx';
import { exportWorkers, useExport } from './export/run.ts';
import { ImagesStep } from './steps/ImagesStep.tsx';
import { LayoutStep } from './steps/LayoutStep.tsx';
import { LogoStep } from './steps/LogoStep.tsx';
import { PromptsStep } from './steps/PromptsStep.tsx';
import { ScriptStep } from './steps/ScriptStep.tsx';
import { SubtitlesStep } from './steps/SubtitlesStep.tsx';
import { VoiceoverStep } from './steps/VoiceoverStep.tsx';
import { STEP_HELP } from './help.ts';
import { HelpPage, helpHref, parseHelpHash } from './help/HelpPage.tsx';
import { CURRENT_MILESTONE, STEPS } from './steps.ts';
import { type StepId, useStudio } from './store.ts';
import { activeStyle, ensureStyleFonts, persistStyles, selectStyle } from './styles.ts';

function useDerived(): DeriveResult {
  const s = useStudio(
    useShallow((st) => ({
      beats: st.beats,
      acts: st.acts,
      styleBlock: st.styleBlock,
      logo: st.logo,
      settings: st.settings,
      seed: st.seed,
      pins: st.pins,
      regionOrder: st.regionOrder,
      actColours: st.actColours,
      timingMode: st.timingMode,
      timing: st.timing,
      customStyles: st.customStyles,
    })),
  );
  return derive({
    beats: s.beats,
    acts: s.acts,
    styleBlock: s.styleBlock,
    logoImage: s.logo?.image ?? null,
    backgroundHex: s.logo?.backgroundHex,
    settings: s.settings,
    seed: s.seed,
    pins: s.pins,
    regionOrder: s.regionOrder,
    actColours: s.actColours,
    timingMode: s.timingMode,
    timing: s.timing,
    customStyles: s.customStyles,
  });
}

/** Space, ← →, Shift+← →, Home and End (SPEC §5). */
function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (location.hash.startsWith('#help')) return; // reading the help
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
const automationMode =
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('automation') === '1';
let pendingT: string | null = null;

/**
 * URL parameters, for samples, tests and comparing with the references:
 * ?sample=ring-gap-bar&beats=101|demo&acts=4&seed=11&timing=words|srt&t=12.5|reveal&mode=
 * &speed=&aspect=&style=<preset id>&safe=1&step=&debug=1
 */
function useBoot(result: DeriveResult, onMessages: (m: string[]) => void) {
  useEffect(() => {
    if (booted) return;
    booted = true;
    const q = new URLSearchParams(location.search);
    const st = useStudio.getState();
    const step = q.get('step');
    if (step && STEPS.some((s) => s.id === step)) st.setStep(step as StepId);
    const aspect = q.get('aspect');
    if (aspect === '16:9' || aspect === '9:16') st.setSettings({ export: { aspect } });
    const style = q.get('style');
    if (style && PRESETS.some((p) => p.id === style))
      selectStyle(aspect === '9:16' ? '9:16' : '16:9', style);
    if (q.get('safe') === '1') useStudio.setState({ showSafeArea: true });
    const sample = q.get('sample');
    const automation = q.get('automation') === '1';
    if (automation) installAutomation();
    if (!sample && !automation) {
      // The autosave belongs to the user's own project; sample URLs neither read nor write it.
      void restoreAutosave().then((problems) => {
        if (problems?.length) onMessages(problems);
        startAutosave();
      });
    }
    if (sample) {
      const beats = q.get('beats');
      const opts: Parameters<typeof loadSample>[0] = { shape: sample };
      if (beats) opts.beats = beats === 'demo' ? 'demo' : Number(beats);
      if (q.get('acts')) opts.acts = Number(q.get('acts'));
      if (q.get('seed')) opts.seed = Number(q.get('seed'));
      const timing = q.get('timing');
      if (timing === 'words' || timing === 'srt') opts.timing = timing;
      if (!step) st.setStep('layout');
      const mode = q.get('mode');
      if (mode === 'all' || mode === 'appear' || mode === 'sealed')
        st.setSettings({ visibility: { mode } });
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
                cues: d.cues.length,
              }
            : null;
        },
        images: () =>
          useStudio.getState().images.map((i) => ({
            fileName: i.fileName,
            beatId: i.beatId,
            mode: i.order.mode,
            confidence: i.order.confidence,
            history: i.history ?? [],
            promptText: i.meta?.promptText ?? '',
          })),
        beats: () =>
          useStudio.getState().beats.map((b) => ({ id: b.id, number: b.number, text: b.text })),
        setSpeed: (v: number) => useStudio.getState().setSpeed(v),
        /** renderFrame at a fixed size, as base64 PNG (the subtitle goldens). */
        frame: async (t: number, w: number, h: number) => {
          const d = live.result?.derived;
          const p = live.project;
          if (!d || !p) return null;
          const canvas = new OffscreenCanvas(w, h);
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          const st = useStudio.getState();
          renderFrame(ctx, p, d, { images: imageAssets(st.images) }, t, {
            width: w,
            height: h,
            quality: 'preview',
            subtitles: true,
          });
          const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
          let bin = '';
          for (const b of bytes) bin += String.fromCharCode(b);
          return btoa(bin);
        },
        sync: () => ({ ...syncStats }),
        resetSync: () => {
          syncStats.frames = 0;
          syncStats.audioFrames = 0;
          syncStats.maxLag = 0;
        },
        audio: () => audioElement(),
        t: () => useStudio.getState().t,
        /** True once every image's file is decoded and the logo is in (after a restore). */
        assetsReady: () => {
          const st = useStudio.getState();
          return st.images.every((i) => hasImage(i.id)) && (!st.script || st.beats.length > 0);
        },
        /** The project as it would be saved, without the save time (e2e: restore is exact). */
        snapshot: async () => {
          const { project, blobs } = await snapshot();
          return JSON.stringify({
            ...project,
            savedAt: '',
            files: blobs.map((b) => b.path).sort(),
          });
        },
        exportStatus: () => useExport.getState().status,
        exportWorkers: () => exportWorkers(),
        /** Reads the last in-memory export back and compares frames with renderFrame. */
        inspectExport: async (opts: {
          start: number;
          fps: number;
          frames: number[];
          subtitles: boolean;
          /** Read a file streamed into the origin-private file system instead (e2e). */
          opfs?: string;
        }) => {
          const blob = opts.opfs
            ? await (
                await (await navigator.storage.getDirectory()).getFileHandle(opts.opfs)
              ).getFile()
            : useExport.getState().lastBlob;
          if (!blob) return null;
          const { inspectExport } = await import('./export/inspect.ts');
          return { size: blob.size, type: blob.type, ...(await inspectExport(blob, opts)) };
        },
      };
    }
  }, [onMessages]);
  useEffect(() => {
    const tl = result.derived?.timeline;
    if (pendingT === null || !tl) return;
    const v = pendingT;
    pendingT = null;
    jumpTo(v === 'reveal' ? revealTime(tl) : v === 'end' ? tl.duration : Number(v) || 0);
  }, [result.derived]);
}

/** Loads the active subtitle style's fonts whenever it changes. */
function useStyleFonts() {
  const aspect = useStudio((s) => s.settings.export.aspect);
  const subtitles = useStudio((s) => s.settings.subtitles);
  const custom = useStudio((s) => s.customStyles);
  useEffect(() => {
    void ensureStyleFonts(activeStyle(aspect));
  }, [aspect, subtitles, custom]);
}

/** The Help section's route, from the URL hash (#help/…), kept in sync with Back and Forward. */
function useHelpRoute() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parseHelpHash(hash);
}

export function App() {
  const step = useStudio((s) => s.step);
  const setStep = useStudio((s) => s.setStep);
  const settings = useStudio((s) => s.settings);
  const pins = useStudio((s) => s.pins);
  const customStyles = useStudio((s) => s.customStyles);
  const result = useDerived();
  const palette = result.analysis?.ok ? result.analysis.value.palette.entries : null;
  const project = useMemo<RenderProject>(
    () => ({ settings, palette: palette ?? [], pins, styles: customStyles }),
    [settings, palette, pins, customStyles],
  );
  useLayoutEffect(() => setLive(result, project), [result, project]);
  useEffect(() => startPlayer(), []);
  useEffect(() => persistStyles(), []);
  const [messages, setMessages] = useState<string[]>([]);
  useKeyboard();
  useBoot(result, setMessages);
  useStyleFonts();

  const helpRoute = useHelpRoute();
  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const active = STEPS[stepIndex] ?? STEPS[0];
  const showStage = stepIndex >= 2;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandMark />
          <h1>Hindsight Studio</h1>
        </div>
        <ProjectBar onMessages={setMessages} />
        <a className="guide-link" href={helpHref()} aria-current={helpRoute ? 'page' : undefined}>
          Help
        </a>
        <span className="version mono">v{VERSION}</span>
      </header>
      {messages.length > 0 && (
        <div className="messages" role="status">
          <ul>
            {messages.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <button type="button" className="btn small-btn" onClick={() => setMessages([])}>
            Dismiss
          </button>
        </div>
      )}

      <div className="body">
        <nav className="steps" aria-label="Steps">
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="step"
                  aria-current={!helpRoute && s.id === step ? 'step' : undefined}
                  onClick={() => {
                    setStep(s.id);
                    if (helpRoute) {
                      // Leave the Help page (a new history entry, so Back returns to it).
                      history.pushState(null, '', location.pathname + location.search);
                      window.dispatchEvent(new HashChangeEvent('hashchange'));
                    }
                  }}
                >
                  <span className="step-num mono">{i + 1}</span>
                  <span className="step-title">{s.title}</span>
                </button>
              </li>
            ))}
          </ol>
          <a
            className="step help-step"
            href={helpHref()}
            aria-current={helpRoute ? 'page' : undefined}
          >
            <span className="step-num mono" aria-hidden="true">
              ?
            </span>
            <span className="step-title">Help</span>
          </a>
        </nav>

        <main className="main">
          {helpRoute && <HelpPage route={helpRoute} />}
          {!helpRoute && active && (
            <section className="card panel" aria-labelledby="panel-title">
              <div className="cardhead">
                <h2 id="panel-title">{active.title}</h2>
                {active.milestone > CURRENT_MILESTONE && (
                  <span className="chip mono">arrives in {active.milestone}</span>
                )}
              </div>
              <StepHelp id={active.id} />
              <ErrorBoundary label={`the ${active.title} step`}>
                <StepPanel id={active.id} summary={active.summary} result={result} />
              </ErrorBoundary>
            </section>
          )}

          {!helpRoute && showStage && (
            <ErrorBoundary label="the preview">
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
            </ErrorBoundary>
          )}
        </main>
      </div>
      {automationMode && (
        <input
          type="file"
          multiple
          id={AUTOMATION_INPUT_ID}
          className="visually-hidden"
          aria-hidden="true"
          tabIndex={-1}
        />
      )}
      <footer className="foot dim">
        Fonts: DM Sans, Inter, Montserrat, Bebas Neue, Archivo Black, Lora and IBM Plex Mono, SIL
        Open Font License 1.1 (
        <a href={`${import.meta.env.BASE_URL}fonts/LICENSES.txt`}>licences</a>). No accounts, no
        servers, no tracking: everything stays in this browser.
      </footer>
    </div>
  );
}

/** The Hindsight mark: an "H" of brick-laid tiles, with the camera's tile lit (public/logo.svg). */
function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="7" fill="#151a22" />
      <g fill="#fafbfc">
        <rect x="5" y="6.5" width="6.5" height="5" rx="1.3" />
        <rect x="20.5" y="6.5" width="6.5" height="5" rx="1.3" />
        <rect x="5" y="13.5" width="6.5" height="5" rx="1.3" />
        <rect x="20.5" y="13.5" width="6.5" height="5" rx="1.3" />
        <rect x="5" y="20.5" width="6.5" height="5" rx="1.3" />
        <rect x="20.5" y="20.5" width="6.5" height="5" rx="1.3" />
      </g>
      <rect x="12.75" y="13.5" width="6.5" height="5" rx="1.3" fill="#f0b429" />
    </svg>
  );
}

function StepHelp({ id }: { id: StepId }) {
  const help = STEP_HELP[id];
  return (
    <details className="help">
      <summary>How to use this step</summary>
      <ul>
        {help.points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <a href={helpHref('guide', help.anchor)}>Read more in Help</a>
    </details>
  );
}

function StepPanel({ id, summary, result }: { id: StepId; summary: string; result: DeriveResult }) {
  switch (id) {
    case 'script':
      return <ScriptStep result={result} />;
    case 'prompts':
      return <PromptsStep result={result} />;
    case 'logo':
      return <LogoStep result={result} />;
    case 'layout':
      return <LayoutStep result={result} />;
    case 'images':
      return <ImagesStep result={result} />;
    case 'voiceover':
      return <VoiceoverStep result={result} />;
    case 'subtitles':
      return <SubtitlesStep result={result} />;
    case 'camera':
      return <CameraStep />;
    case 'export':
      return <ExportStep result={result} />;
    default:
      return <p className="dim">{summary}</p>;
  }
}
