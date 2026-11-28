import {
  type Beat,
  beatSeconds,
  beatWarnings,
  durationBand,
  type ParsedBeat,
} from '@hindsight/core';
import { useMemo, useState } from 'react';
import { loadDemoScript } from '../actions.ts';
import { imageUrl } from '../assets.ts';
import {
  applyPendingReimport,
  beatSheetCsv,
  cancelReimport,
  choosePlaceholders,
  loadBeatSheetText,
  loadScriptText,
  merge,
  renumberAll,
  setNumbering,
  split,
  ttsText,
} from '../beats-actions.ts';
import type { DeriveResult } from '../derive.ts';
import { download } from '../files.ts';
import { useStudio } from '../store.ts';

const BAND_COLOUR: Record<string, string> = {
  flash: '#e0523f',
  short: '#f0b429',
  ideal: '#2fa36b',
  long: '#f0b429',
  hold: '#e0523f',
};

/** Step 1 (SPEC §5): import the script or beat sheet, review the beats, fix durations, export. */
export function ScriptStep({ result }: { result: DeriveResult }) {
  const beats = useStudio((s) => s.beats);
  const acts = useStudio((s) => s.acts);
  const script = useStudio((s) => s.script);
  const images = useStudio((s) => s.images);
  const reimport = useStudio((s) => s.reimport);
  const beatSettings = useStudio((s) => s.settings.beats);
  const [count, setCount] = useState(101);
  const [actCount, setActCount] = useState(4);
  const [message, setMessage] = useState<{ text: string; error?: boolean; issues?: string[] }>();
  const [confirmRenumber, setConfirmRenumber] = useState(false);

  // Real durations once a voiceover is aligned, estimates otherwise.
  const timed = useMemo(() => {
    const align = result.align?.ok ? result.align.value : null;
    if (!align) return beats;
    const byId = new Map(align.beats.map((b) => [b.id, b]));
    return beats.map((b) => {
      const a = byId.get(b.id);
      return a?.start !== undefined && a.end !== undefined
        ? { ...b, start: a.start, end: a.end }
        : b;
    });
  }, [beats, result.align]);
  const warnings = useMemo(
    () => new Map(beatWarnings(timed, beatSettings).map((w) => [w.beatId, w])),
    [timed, beatSettings],
  );
  const imageOf = useMemo(
    () => new Map(images.filter((i) => i.beatId).map((i) => [i.beatId as string, i])),
    [images],
  );
  const maxSeconds = Math.max(beatSettings.warnMax, ...timed.map((b) => beatSeconds(b)));

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const out = /\.csv$/i.test(file.name)
      ? loadBeatSheetText(file.name, text)
      : loadScriptText(file.name, text);
    setMessage({
      text: out.message,
      error: !out.ok,
      ...(out.issues ? { issues: out.issues } : {}),
    });
  };
  const act = (b: Beat) => acts.find((a) => a.id === b.actId);
  const flash = (err: string | null) => err && setMessage({ text: err, error: true });

  return (
    <div className="stack">
      <div
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void onFile(e.dataTransfer.files[0]);
        }}
      >
        <label className="btn">
          Import script.md or beats.csv
          <input
            type="file"
            accept=".md,.markdown,.txt,.csv,text/markdown,text/plain,text/csv"
            className="visually-hidden"
            data-testid="script-file"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        <button type="button" className="btn" onClick={() => loadDemoScript()}>
          Use the demo script
        </button>
        <span className="dim small">or</span>
        <label className="row">
          <input
            type="number"
            min={1}
            max={2000}
            value={count}
            aria-label="Number of placeholder beats"
            onChange={(e) => setCount(Math.max(1, Math.min(2000, Number(e.target.value) || 1)))}
          />
          <span>beats in</span>
          <input
            type="number"
            min={1}
            max={8}
            value={actCount}
            aria-label="Number of acts"
            onChange={(e) => setActCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
          />
          <span>acts</span>
        </label>
        <button type="button" className="btn" onClick={() => choosePlaceholders(count, actCount)}>
          Use placeholder beats
        </button>
      </div>

      {message && (
        <div role={message.error ? 'alert' : 'status'} className={message.error ? 'error' : ''}>
          <p>{message.text}</p>
          {message.issues?.length ? (
            <ul className="warnings small">
              {message.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}

      {reimport && (
        <section className="callout" aria-label="Script changes">
          <p>
            <b>{reimport.fileName}</b> differs from the current script: {reimport.plan.message}
          </p>
          <ReimportList beats={beats} parsed={reimport.parsed.beats} plan={reimport.plan} />
          <div className="row">
            <button type="button" className="btn primary" onClick={applyPendingReimport}>
              Apply changes
            </button>
            <button type="button" className="btn" onClick={cancelReimport}>
              Keep the current script
            </button>
          </div>
        </section>
      )}

      {beats.length > 0 && (
        <>
          <div className="row wrap">
            <p data-testid="beat-summary">
              <b>{script?.title ?? script?.name ?? 'Beats'}</b>: {beats.length} beats in{' '}
              {acts.length} act{acts.length === 1 ? '' : 's'}
              {warnings.size
                ? ` · ${warnings.size} duration warning${warnings.size === 1 ? '' : 's'}`
                : ''}
              .
            </p>
            <label className="row">
              <span className="dim">Numbers</span>
              <select
                value={beatSettings.numbering}
                aria-label="Beat numbering"
                onChange={(e) => setNumbering(e.target.value as 'renumber' | 'frozen')}
              >
                <option value="renumber">Follow the order</option>
                <option value="frozen">Frozen (keep filenames valid)</option>
              </select>
            </label>
            {beatSettings.numbering === 'frozen' &&
              (confirmRenumber ? (
                <span className="row">
                  <span className="small">Renumber every beat? Image filenames will change.</span>
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => {
                      renumberAll();
                      setConfirmRenumber(false);
                    }}
                  >
                    Renumber
                  </button>
                  <button
                    type="button"
                    className="btn small-btn"
                    onClick={() => setConfirmRenumber(false)}
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="btn small-btn"
                  onClick={() => setConfirmRenumber(true)}
                >
                  Renumber all
                </button>
              ))}
            <span className="spacer" />
            <button
              type="button"
              className="btn"
              onClick={() => download('beats.csv', beatSheetCsv(), 'text/csv;charset=utf-8')}
            >
              Export beats.csv
            </button>
            <button type="button" className="btn" onClick={() => download('tts.txt', ttsText())}>
              Export tts.txt
            </button>
          </div>

          <div className="table-wrap">
            <table className="beats" aria-label="Beat sheet">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Act</th>
                  <th>Text</th>
                  <th>Words</th>
                  <th>Duration</th>
                  <th>Label</th>
                  <th>Scene</th>
                  <th>Image</th>
                </tr>
              </thead>
              <tbody>
                {timed.map((b) => {
                  const secs = beatSeconds(b);
                  const band = durationBand(secs, beatSettings);
                  const w = warnings.get(b.id);
                  const img = imageOf.get(b.id);
                  const a = act(b);
                  return (
                    <tr key={b.id} data-beat={b.number} className={w ? 'warn-row' : undefined}>
                      <td className="mono">{b.number}</td>
                      <td>
                        <i className="dot" style={{ background: a?.colourHex }} />
                        {a?.name}
                      </td>
                      <td className="text">
                        <Emphasised beat={b} />
                        {w && (
                          <div className="inline-warn">
                            <span>{w.message}</span>
                            {w.code === 'hold' ? (
                              <button
                                type="button"
                                className="btn small-btn"
                                onClick={() => flash(split(b.id))}
                              >
                                Split
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn small-btn"
                                onClick={() => flash(merge(b.id))}
                              >
                                Merge with next
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="mono">{b.words}</td>
                      <td>
                        <span className="bar" title={`${band}`}>
                          <i
                            style={{
                              width: `${Math.min(100, (secs / maxSeconds) * 100)}%`,
                              background: BAND_COLOUR[band],
                            }}
                          />
                        </span>
                        <span className="mono small">
                          {secs.toFixed(1)} s{b.start !== undefined ? '' : ' est.'}
                        </span>
                      </td>
                      <td className="mono">{b.label ?? ''}</td>
                      <td className="scene">{b.prompt ? <i>prompt set</i> : (b.scene ?? '')}</td>
                      <td>
                        {img && imageUrl(img.id) ? (
                          <img className="thumb-sm" src={imageUrl(img.id)} alt={img.fileName} />
                        ) : (
                          <span className="dim small">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Emphasised({ beat }: { beat: Beat }) {
  const parts: Array<{ text: string; em: boolean }> = [];
  let at = 0;
  for (const [a, b] of [...beat.emphasis].sort((x, y) => x[0] - y[0])) {
    if (a > at) parts.push({ text: beat.text.slice(at, a), em: false });
    parts.push({ text: beat.text.slice(a, b), em: true });
    at = b;
  }
  if (at < beat.text.length) parts.push({ text: beat.text.slice(at), em: false });
  return (
    <>{parts.map((p, i) => (p.em ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}</>
  );
}

function ReimportList({
  beats,
  parsed,
  plan,
}: {
  beats: Beat[];
  parsed: ParsedBeat[];
  plan: {
    pairs: Array<{ newIndex: number; oldId: string | null; status: string }>;
    removed: string[];
  };
}) {
  const old = new Map(beats.map((b) => [b.id, b]));
  const rows = [
    ...plan.pairs
      .filter((p) => p.status !== 'same')
      .map((p) => ({
        kind: p.status,
        text: parsed[p.newIndex]?.text ?? '',
        number: p.oldId ? (old.get(p.oldId)?.number ?? '') : '',
      })),
    ...plan.removed.map((id) => ({
      kind: 'removed',
      text: old.get(id)?.text ?? '',
      number: old.get(id)?.number ?? '',
    })),
  ];
  return (
    <ul className="diff">
      {rows.slice(0, 40).map((r, i) => (
        <li key={i} className={r.kind}>
          <span className="mono tag">{r.kind}</span>
          {r.number && <span className="mono">#{r.number}</span>} {r.text}
        </li>
      ))}
      {rows.length > 40 && <li className="dim">…and {rows.length - 40} more.</li>}
    </ul>
  );
}
