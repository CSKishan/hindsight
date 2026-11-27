import { VERSION } from '@hindsight/core';
import { useState } from 'react';
import { STEPS } from './steps.ts';

export function App() {
  const [activeId, setActiveId] = useState(STEPS[0]?.id ?? '');
  const active = STEPS.find((s) => s.id === activeId) ?? STEPS[0];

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
            {STEPS.map((step, i) => (
              <li key={step.id}>
                <button
                  type="button"
                  className="step"
                  aria-current={step.id === activeId ? 'step' : undefined}
                  onClick={() => setActiveId(step.id)}
                >
                  <span className="step-num mono">{i + 1}</span>
                  <span className="step-title">{step.title}</span>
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
                <span className="chip mono">arrives in {active.milestone}</span>
              </div>
              <p className="dim">{active.summary}</p>
            </section>
          )}

          <div className="stage">
            <section className="card" aria-label="Viewer">
              <div className="cardhead">
                <h2>What the viewer sees</h2>
                <span className="mono dim small">16:9</span>
              </div>
              <div className="screen">
                <p className="empty">Load a script and a logo to start the preview.</p>
              </div>
            </section>
            <section className="card" aria-label="Director's view">
              <div className="cardhead">
                <h2>Director's view</h2>
                <span className="mono dim small">the viewer never sees this</span>
              </div>
              <div className="director">
                <p className="empty">The board and camera path appear here.</p>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
