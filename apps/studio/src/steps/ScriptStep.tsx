import { useState } from 'react';
import { chooseBeats, demoBeats } from '../actions.ts';
import type { DeriveResult } from '../derive.ts';
import { useStudio } from '../store.ts';

/**
 * M4 stand-in for the Script step: choose which beats fill the board. The full step (import,
 * beat sheet, warnings, split/merge, re-import diff) arrives in M5.
 */
export function ScriptStep({ result }: { result: DeriveResult }) {
  const source = useStudio((s) => s.beatsSource);
  const [count, setCount] = useState(source?.kind === 'placeholder' ? source.count : 101);
  const [acts, setActs] = useState(source?.kind === 'placeholder' ? source.acts : 4);
  const beats = result.beats?.ok ? result.beats.value : null;
  return (
    <div className="stack">
      <p className="dim">
        The full Script step (import, beat sheet, warnings, split and merge) arrives in M5. For now,
        pick the beats that fill the board.
      </p>
      <div className="row wrap">
        <button type="button" className="btn" onClick={() => chooseBeats(demoBeats())}>
          Use the demo script (60 beats)
        </button>
      </div>
      <div className="row wrap">
        <label className="row">
          <span>Placeholder beats</span>
          <input
            type="number"
            min={1}
            max={2000}
            value={count}
            aria-label="Number of placeholder beats"
            onChange={(e) => setCount(Math.max(1, Math.min(2000, Number(e.target.value) || 1)))}
          />
        </label>
        <label className="row">
          <span>in</span>
          <input
            type="number"
            min={1}
            max={8}
            value={acts}
            aria-label="Number of acts"
            onChange={(e) => setActs(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
          />
          <span>acts</span>
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => chooseBeats({ kind: 'placeholder', count, acts })}
        >
          Use placeholder beats
        </button>
      </div>
      {beats && (
        <p data-testid="beat-summary">
          {source?.kind === 'script' ? source.name : 'Placeholder beats'}: {beats.beats.length}{' '}
          beats in {beats.acts.length} act{beats.acts.length === 1 ? '' : 's'} (
          {beats.acts
            .map((a) => `${a.name}: ${beats.beats.filter((b) => b.actId === a.id).length}`)
            .join(', ')}
          ).
        </p>
      )}
      {result.beats && !result.beats.ok && (
        <p role="alert" className="error">
          {result.beats.error}
        </p>
      )}
    </div>
  );
}
