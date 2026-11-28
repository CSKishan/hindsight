import { DEFAULT_TEMPLATE, toPromptsJsonl, toPromptsTxt } from '@hindsight/core';
import { useState } from 'react';
import { loadBeatSheetText, setBeatField } from '../beats-actions.ts';
import type { DeriveResult } from '../derive.ts';
import { download } from '../files.ts';
import { DEMO_STYLE_BLOCK } from '../samples.ts';
import { useStudio } from '../store.ts';

const PLACEHOLDERS =
  '{style} {scene} {text} {label} {act} {act_colour_hex} {act_colour_name} {number} {notes}';

/** Step 2 (SPEC §5, §8.5): style block, template, per-beat preview, scenes, prompt exports. */
export function PromptsStep({ result }: { result: DeriveResult }) {
  const beats = useStudio((s) => s.beats);
  const acts = useStudio((s) => s.acts);
  const styleBlock = useStudio((s) => s.styleBlock);
  const template = useStudio((s) => s.settings.prompts.template);
  const [beatId, setBeatId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const prompts = result.prompts;
  const beat = beats.find((b) => b.id === beatId) ?? beats[0];
  const prompt = prompts.find((p) => p.beatId === beat?.id);
  const missingScene = prompts.filter((p) => p.warning).length;

  if (!beats.length) return <p className="dim">Pick the beats in step 1 first.</p>;

  return (
    <div className="stack">
      <div className="cols two">
        <div className="stack">
          <label className="stack-label" htmlFor="style-block">
            <b>Style block</b>
            <span className="dim small">One locked paragraph shared by every image.</span>
          </label>
          <textarea
            id="style-block"
            rows={6}
            value={styleBlock}
            onChange={(e) => useStudio.setState({ styleBlock: e.target.value })}
            placeholder="Mid-century flat illustration, limited palette…"
          />
          <div className="row">
            <button
              type="button"
              className="btn small-btn"
              onClick={() => useStudio.setState({ styleBlock: DEMO_STYLE_BLOCK })}
            >
              Use the sample style block
            </button>
            <label className="btn small-btn">
              Load a .txt
              <input
                type="file"
                accept=".txt,text/plain"
                className="visually-hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) useStudio.setState({ styleBlock: (await f.text()).trim() });
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <label className="stack-label" htmlFor="template">
            <b>Template</b>
            <span className="dim small mono">{PLACEHOLDERS}</span>
          </label>
          <textarea
            id="template"
            rows={3}
            value={template}
            onChange={(e) =>
              useStudio.getState().setSettings({ prompts: { template: e.target.value } })
            }
          />
          {template !== DEFAULT_TEMPLATE && (
            <button
              type="button"
              className="btn small-btn"
              onClick={() =>
                useStudio.getState().setSettings({ prompts: { template: DEFAULT_TEMPLATE } })
              }
            >
              Reset the template
            </button>
          )}
        </div>

        <div className="stack">
          <label className="row">
            <b>Preview beat</b>
            <select
              value={beat?.id ?? ''}
              aria-label="Beat to preview"
              onChange={(e) => setBeatId(e.target.value)}
            >
              {beats.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.number}. {b.text.slice(0, 50)}
                </option>
              ))}
            </select>
          </label>
          {beat && (
            <>
              <label className="stack-label" htmlFor="scene">
                <b>Scene</b>
                <span className="dim small">What the image shows. Empty uses the spoken text.</span>
              </label>
              <textarea
                id="scene"
                rows={2}
                value={beat.scene ?? ''}
                onChange={(e) => setBeatField(beat.id, 'scene', e.target.value)}
              />
              <label className="stack-label" htmlFor="override">
                <b>Prompt override</b>
                <span className="dim small">Replaces the template for this beat only.</span>
              </label>
              <textarea
                id="override"
                rows={2}
                value={beat.prompt ?? ''}
                onChange={(e) => setBeatField(beat.id, 'prompt', e.target.value)}
              />
              <div className="prompt-preview" data-testid="prompt-preview">
                {prompt?.prompt}
              </div>
              {prompt?.warning && <p className="warn-text small">{prompt.warning}</p>}
            </>
          )}
        </div>
      </div>

      <div className="row wrap">
        <label className="btn">
          Import beats.csv with scenes
          <input
            type="file"
            accept=".csv,text/csv"
            className="visually-hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const out = loadBeatSheetText(f.name, await f.text());
              setMessage({ text: out.message, error: !out.ok });
            }}
          />
        </label>
        <button
          type="button"
          className="btn"
          onClick={() =>
            download(
              'prompts.jsonl',
              toPromptsJsonl(prompts, beats, acts),
              'application/x-ndjson;charset=utf-8',
            )
          }
        >
          Export prompts.jsonl
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => download('prompts.txt', toPromptsTxt(prompts))}
        >
          Export prompts.txt
        </button>
        <span className="dim small">
          {missingScene
            ? `${missingScene} beat${missingScene === 1 ? ' has' : 's have'} no scene and use the spoken text.`
            : 'Every beat has a scene or an override.'}
        </span>
      </div>
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={message.error ? 'error' : ''}>
          {message.text}
        </p>
      )}
    </div>
  );
}
