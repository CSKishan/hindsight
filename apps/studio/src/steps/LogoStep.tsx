import type { LogoAnalysis } from '@hindsight/core';
import { useEffect, useRef, useState } from 'react';
import { loadLogoFile, loadLogoFromUrl, loadPastedSvg, loadSampleShape } from '../actions.ts';
import type { DeriveResult } from '../derive.ts';
import { SAMPLE_SHAPES } from '../samples.ts';
import { useStudio } from '../store.ts';

const COUNTS = ['auto', '2', '3', '4', '5', '6', '7', '8'] as const;

export function LogoStep({ result }: { result: DeriveResult }) {
  const logo = useStudio((s) => s.logo);
  const busy = useStudio((s) => s.logoBusy);
  const error = useStudio((s) => s.logoError);
  const colourCount = useStudio((s) => s.settings.palette.colourCount);
  const setSettings = useStudio((s) => s.setSettings);
  const setBackground = useStudio((s) => s.setBackground);
  const [svgText, setSvgText] = useState('');
  const [url, setUrl] = useState('');
  const [dragging, setDragging] = useState(false);
  const analysis = result.analysis?.ok ? result.analysis.value : null;

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (f) void loadLogoFile(f);
  };

  return (
    <div className="stack">
      <div
        className={`drop${dragging ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFiles(e.dataTransfer.files);
        }}
      >
        <label className="btn">
          Upload a logo
          <input
            type="file"
            accept=".svg,.png,.webp,image/svg+xml,image/png,image/webp"
            className="visually-hidden"
            data-testid="logo-file"
            onChange={(e) => onFiles(e.target.files)}
          />
        </label>
        <span className="dim">SVG, PNG or WebP. You can also drop a file here.</span>
      </div>

      <div className="row wrap" role="group" aria-label="Sample shapes">
        <span className="dim">Samples:</span>
        {SAMPLE_SHAPES.map((s) => (
          <button
            key={s.id}
            type="button"
            className="btn small-btn"
            onClick={() => void loadSampleShape(s.id)}
          >
            {s.name}
          </button>
        ))}
      </div>

      <details>
        <summary>Paste SVG or load from a URL</summary>
        <div className="stack">
          <textarea
            rows={4}
            value={svgText}
            placeholder="<svg …>…</svg>"
            aria-label="SVG markup"
            onChange={(e) => setSvgText(e.target.value)}
          />
          <div className="row">
            <button
              type="button"
              className="btn"
              disabled={!svgText.trim()}
              onClick={() => void loadPastedSvg(svgText)}
            >
              Use this SVG
            </button>
          </div>
          <div className="row">
            <input
              type="url"
              value={url}
              placeholder="https://…/logo.svg"
              aria-label="Logo URL"
              onChange={(e) => setUrl(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={!url.trim()}
              onClick={() => void loadLogoFromUrl(url.trim())}
            >
              Fetch
            </button>
          </div>
        </div>
      </details>

      {busy && <p className="dim">Reading the logo…</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {result.analysis && !result.analysis.ok && (
        <p role="alert" className="error">
          {result.analysis.error}
        </p>
      )}

      {logo && (
        <div className="logo-grid">
          <figure>
            <div className="thumb checker">
              <img src={logo.previewUrl} alt={`The uploaded logo, ${logo.name}`} />
            </div>
            <figcaption className="dim">{logo.name}</figcaption>
          </figure>
          {analysis && (
            <figure>
              <MaskPreview analysis={analysis} />
              <figcaption className="dim">
                Mask:{' '}
                {analysis.mask.mode === 'alpha'
                  ? 'from transparency'
                  : `background ${analysis.mask.backgroundHex ?? ''}`}
                {analysis.mask.removedSpecks
                  ? ` · ${analysis.mask.removedSpecks} specks removed`
                  : ''}
              </figcaption>
            </figure>
          )}
          {analysis && (
            <div className="stack">
              <h3>Palette</h3>
              <ul className="palette" data-testid="palette">
                {analysis.palette.entries.map((p) => (
                  <li key={p.id}>
                    <i style={{ background: p.hex }} />
                    <span className="mono">{p.hex}</span>
                    <span className="dim">{Math.round(p.share * 100)}%</span>
                  </li>
                ))}
              </ul>
              <label className="row">
                <span>Colours</span>
                <select
                  value={String(colourCount)}
                  aria-label="Colour count"
                  onChange={(e) =>
                    setSettings({
                      palette: {
                        colourCount: e.target.value === 'auto' ? 'auto' : Number(e.target.value),
                      },
                    })
                  }
                >
                  {COUNTS.map((c) => (
                    <option key={c} value={c}>
                      {c === 'auto' ? 'Auto' : c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="row">
                <span>Background</span>
                <input
                  type="color"
                  aria-label="Background colour"
                  value={logo.backgroundHex ?? analysis.mask.backgroundHex ?? '#ffffff'}
                  onChange={(e) => setBackground(e.target.value)}
                />
                <button
                  type="button"
                  className="btn small-btn"
                  disabled={!logo.backgroundHex}
                  onClick={() => setBackground(undefined)}
                >
                  Auto
                </button>
              </label>
              <small className="dim">
                Picking a background colour treats every pixel close to it as outside the logo.
              </small>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MaskPreview({ analysis }: { analysis: LogoAnalysis }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const { width: W, height: H, inside } = analysis.mask;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(W, H);
    for (let i = 0; i < W * H; i++) {
      const v = inside[i] ? 21 : 250;
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v + (inside[i] ? 5 : 1);
      img.data[i * 4 + 2] = v + (inside[i] ? 13 : 2);
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [analysis]);
  return (
    <div className="thumb">
      <canvas ref={ref} role="img" aria-label="The logo mask: dark is inside" />
    </div>
  );
}
