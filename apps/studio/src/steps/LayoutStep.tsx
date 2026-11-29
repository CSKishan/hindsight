import { actMismatch, colourRegions, reorderRegions } from '@hindsight/core';
import type { DeriveResult } from '../derive.ts';
import { useStudio } from '../store.ts';
import { Radios, Select } from '../components/Fields.tsx';

export function LayoutStep({ result }: { result: DeriveResult }) {
  const source = useStudio((s) => s.settings.acts.source);
  const legibilityWarn = useStudio((s) => s.settings.layout.legibilityWarn);
  const tileShape = useStudio((s) => s.settings.layout.tileShape);
  const aspect = useStudio((s) => s.settings.export.aspect);
  const pathOrder = useStudio((s) => s.settings.path.order);
  const seed = useStudio((s) => s.seed);
  const pins = useStudio((s) => s.pins);
  const regionOrder = useStudio((s) => s.regionOrder);
  const actColours = useStudio((s) => s.actColours);
  const st = useStudio.getState();
  const storeBeats = useStudio((s) => s.beats);
  const storeActs = useStudio((s) => s.acts);
  const beats = storeBeats.length ? { beats: storeBeats, acts: storeActs } : null;
  const analysis = result.analysis?.ok ? result.analysis.value : null;
  const layout = result.layout?.ok ? result.layout.value : null;
  const path = result.path?.ok ? result.path.value : null;
  const tl = result.timeline?.ok ? result.timeline.value.timeline : null;

  if (!beats || !analysis)
    return (
      <p className="dim">
        {!beats ? 'Pick the beats in step 1. ' : ''}
        {!analysis ? 'Add a logo in step 3. ' : ''}
        The layout has one tile per beat.
      </p>
    );

  const regions =
    layout && analysis
      ? reorderRegions(colourRegions(layout, analysis.palette.entries), regionOrder ?? [])
      : [];
  const move = (i: number, dir: -1 | 1) => {
    const ids = regions.map((r) => r.colourId);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
    st.setRegionOrder(ids);
  };
  const beatNumber = new Map(beats.beats.map((b) => [b.id, b.number]));

  return (
    <div className="stack">
      <p>
        <b data-testid="tile-count">{layout ? layout.tiles.length : beats.beats.length}</b> tiles,
        one per beat.
        {layout && (
          <>
            {' '}
            Legibility{' '}
            <b
              data-testid="legibility"
              className={layout.iou < legibilityWarn ? 'warn-text' : undefined}
            >
              {Math.round(layout.iou * 100)}%
            </b>{' '}
            (warns below {Math.round(legibilityWarn * 100)}%). At the reveal in 1080p each tile is
            about {Math.round(layout.revealTilePx)} px wide.
          </>
        )}
      </p>
      {result.layout && !result.layout.ok && (
        <p role="alert" className="error">
          {result.layout.error}
        </p>
      )}
      {layout && layout.warnings.length > 0 && (
        <ul className="warnings" aria-label="Layout warnings">
          {layout.warnings.map((w) => (
            <li key={w.code + w.message}>{w.message}</li>
          ))}
        </ul>
      )}

      <div className="cols">
        <div className="stack">
          <Radios
            legend="Acts come from"
            name="act-source"
            value={source}
            options={[
              {
                value: 'logoColours',
                label: 'Logo colours',
                hint: 'One act per colour region, clockwise from 12 o’clock.',
              },
              {
                value: 'script',
                label: 'The script',
                hint: 'The script’s acts, in order along one path.',
              },
            ]}
            setting="acts.source"
            onChange={(v) => st.setSettings({ acts: { source: v } })}
          />
          <Select
            label="Tile shape"
            value={tileShape}
            options={[
              { value: 'auto', label: `Follow the video (${aspect})` },
              { value: '16:9', label: 'Wide 16:9' },
              { value: '9:16', label: 'Tall 9:16' },
            ]}
            setting="layout.tileShape"
            onChange={(v) => st.setSettings({ layout: { tileShape: v } })}
          />
        </div>
        <fieldset>
          <legend>Act order</legend>
          {source === 'logoColours' ? (
            <>
              <ol className="acts">
                {regions.map((r, i) => (
                  <li key={r.colourId}>
                    <i style={{ background: r.colourHex }} />
                    <span>
                      Act {i + 1}: {r.tileIds.length} beats
                    </span>
                    <button
                      type="button"
                      className="btn icon"
                      aria-label={`Move act ${i + 1} earlier`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn icon"
                      aria-label={`Move act ${i + 1} later`}
                      disabled={i === regions.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      ↓
                    </button>
                  </li>
                ))}
              </ol>
              {actMismatch(beats.acts, beats.beats, regions).map((m) => (
                <p key={m} className="dim small">
                  {m}
                </p>
              ))}
              <p className="dim small">Write the script to fit these act sizes.</p>
            </>
          ) : (
            <ol className="acts">
              {(path?.acts ?? beats.acts).map((a) => (
                <li key={a.id}>
                  <input
                    type="color"
                    value={a.colourHex}
                    aria-label={`Colour of ${a.name}`}
                    onChange={(e) => st.setActColour(a.id, e.target.value)}
                  />
                  <span>
                    {a.name}: {beats.beats.filter((b) => b.actId === a.id).length} beats
                  </span>
                  {actColours[a.id] && (
                    <button
                      type="button"
                      className="btn small-btn"
                      onClick={() => st.setActColour(a.id, null)}
                    >
                      Logo colour
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </fieldset>
        <fieldset>
          <legend>Path</legend>
          <Select
            label="Order"
            value={pathOrder}
            options={[
              { value: 'auto', label: 'Auto (shortest path)' },
              { value: 'rows', label: 'Row by row' },
            ]}
            setting="path.order"
            onChange={(v) => st.setSettings({ path: { order: v } })}
          />
          {path && (
            <p data-testid="path-quality">
              Mean move {path.plan.quality.meanMovePitch.toFixed(2)} tiles ·{' '}
              {path.plan.quality.longMoves} long move
              {path.plan.quality.longMoves === 1 ? '' : 's'} · total{' '}
              {Math.round(path.plan.quality.totalPitch)} tiles
            </p>
          )}
          {result.path && !result.path.ok && (
            <p role="alert" className="error">
              {result.path.error}
            </p>
          )}
          <div className="row">
            <button type="button" className="btn" onClick={() => st.replan()}>
              Re-plan
            </button>
            <label className="row">
              <span className="dim">Seed</span>
              <input
                type="number"
                value={seed}
                aria-label="Seed"
                onChange={(e) => st.setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              />
            </label>
          </div>
        </fieldset>
      </div>

      <fieldset>
        <legend>Pins</legend>
        <p className="dim small">
          Drag a tile onto another in the director's view to swap them. Both beats are pinned to
          their new tiles.
        </p>
        {pins.length > 0 && (
          <>
            <ul className="pins" data-testid="pins">
              {pins.map((p) => (
                <li key={`${p.beatId}-${p.tileId}`}>
                  Beat {beatNumber.get(p.beatId) ?? '?'} → tile {p.tileId}
                  <button
                    type="button"
                    className="btn small-btn"
                    aria-label={`Remove the pin for beat ${beatNumber.get(p.beatId) ?? '?'}`}
                    onClick={() => st.setPins(pins.filter((q) => q !== p))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="btn small-btn" onClick={() => st.setPins([])}>
              Clear all pins
            </button>
          </>
        )}
        {path?.plan.rejectedPins.map((r) => (
          <p key={r.message} className="error small">
            {r.message}
          </p>
        ))}
      </fieldset>

      {tl && tl.issues.length > 0 && (
        <details>
          <summary>
            {tl.issues.length} timing note{tl.issues.length === 1 ? '' : 's'}
          </summary>
          <ul className="warnings">
            {tl.issues.slice(0, 50).map((i) => (
              <li key={i.code + i.beatIndex}>{i.message}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
