import {
  beatSeed,
  checkScenes,
  DEFAULT_TEMPLATE,
  effectiveStyle,
  filenamePrefix,
  IMAGE_STYLES,
} from '@hindsight/core';
import { useMemo, useState } from 'react';
import { loadBeatSheetText, setBeatField } from '../beats-actions.ts';
import type { DeriveResult } from '../derive.ts';
import { download } from '../files.ts';
import { styleSample, StyleViewer } from '../components/StyleViewer.tsx';
import { promptFiles } from '../prompt-files.ts';
import { DEMO_STYLE_BLOCK } from '../samples.ts';
import { useStudio } from '../store.ts';

const PLACEHOLDERS =
  '{style} {medium} {look} {scene} {text} {label} {act} {act_colour_hex} {act_colour_name} {number} {notes} {composition}';

/** Step 2 (SPEC §5, §8.5): image style, template, per-beat preview, scenes, prompt exports. */
export function PromptsStep({ result }: { result: DeriveResult }) {
  const beats = useStudio((s) => s.beats);
  const styleBlock = useStudio((s) => s.styleBlock);
  const promptSettings = useStudio((s) => s.settings.prompts);
  const template = promptSettings.template;
  const eff = effectiveStyle(promptSettings, styleBlock, DEFAULT_TEMPLATE);
  const setPrompts = (patch: Partial<typeof promptSettings>) =>
    useStudio.getState().setSettings({ prompts: patch });
  const [beatId, setBeatId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const prompts = result.prompts;
  const beat = beats.find((b) => b.id === beatId) ?? beats[0];
  const prompt = prompts.find((p) => p.beatId === beat?.id);
  const missingScene = prompts.filter((p) => p.warning).length;

  if (!beats.length) return <p className="dim">Pick the beats in step 1 first.</p>;

  return (
    <div className="stack">
      <fieldset className="style-gallery" data-testid="image-style">
        <legend>Image style</legend>
        <p className="dim small">
          The look of every image. Each sample (View, or double-click, to see it full size) is the
          same scene (two founders in a 1990s garage) with the same seed, made with Krea 2 Turbo;
          only the style differs. Scenes say what each image shows, so switching the style redraws
          the whole video in another look.
        </p>
        <div className="style-cards" role="radiogroup" aria-label="Image style">
          {IMAGE_STYLES.map((s, i) => (
            <div key={s.id} className="style-card-wrap">
              <label
                className="style-card"
                data-selected={eff.style?.id === s.id || undefined}
                title="Double-click to view it larger"
                onDoubleClick={() => setViewing(i)}
              >
                <input
                  type="radio"
                  name="image-style"
                  value={s.id}
                  className="visually-hidden"
                  checked={eff.style?.id === s.id}
                  onChange={() => setPrompts({ imageStyle: s.id })}
                />
                <img
                  src={styleSample(s.id)}
                  alt=""
                  width={320}
                  height={180}
                  loading="lazy"
                  decoding="async"
                />
                <span className="style-name">{s.name}</span>
                <span className="dim small">{s.summary}</span>
              </label>
              <button
                type="button"
                className="style-view"
                aria-label={`View ${s.name} larger`}
                title="View larger"
                onClick={() => setViewing(i)}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path
                    d="M6.5 1.5a5 5 0 1 0 3.1 8.9l3.8 3.8 1.1-1.1-3.8-3.8A5 5 0 0 0 6.5 1.5Zm0 1.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Zm-.75 1.5v1.25H4.5v1.5h1.25V8.5h1.5V7.25H8.5v-1.5H7.25V4.5h-1.5Z"
                    fill="currentColor"
                  />
                </svg>
                View
              </button>
            </div>
          ))}
          <label className="style-card own" data-selected={!eff.style || undefined}>
            <input
              type="radio"
              name="image-style"
              value="custom"
              className="visually-hidden"
              checked={!eff.style}
              onChange={() => setPrompts({ imageStyle: 'custom' })}
            />
            <span className="style-own" aria-hidden="true">
              ✎
            </span>
            <span className="style-name">My own style block</span>
            <span className="dim small">Write the look yourself</span>
          </label>
        </div>
        <StyleViewer
          index={viewing}
          current={eff.style?.id ?? null}
          onIndex={setViewing}
          onUse={(id) => setPrompts({ imageStyle: id })}
        />
      </fieldset>
      <div className="cols two">
        <div className="stack">
          {eff.style ? (
            <>
              <div className="prompt-preview small" data-testid="style-preview">
                {eff.style.block}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn small-btn"
                  onClick={() => {
                    useStudio.setState({ styleBlock: eff.style?.block ?? '' });
                    setPrompts({ imageStyle: 'custom' });
                  }}
                >
                  Edit a copy as my own
                </button>
              </div>
            </>
          ) : (
            <>
              <label className="stack-label" htmlFor="style-block">
                <b>Style block</b>
                <span className="dim small">
                  One paragraph shared by every image. Start with the medium (“Cinematic documentary
                  photograph…”), then the light, palette and texture.
                </span>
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
            </>
          )}
          <label className="stack-label" htmlFor="template">
            <b>Template</b>
            <span className="dim small mono">{PLACEHOLDERS}</span>
          </label>
          <textarea
            id="template"
            rows={3}
            value={eff.template}
            onChange={(e) => setPrompts({ template: e.target.value })}
          />
          {eff.style && template === DEFAULT_TEMPLATE && (
            <p className="dim small">
              Built-in styles put the medium first, then the scene, then the look: the order Krea 2
              and similar models follow best.
            </p>
          )}
          {template !== DEFAULT_TEMPLATE && (
            <button
              type="button"
              className="btn small-btn"
              onClick={() => setPrompts({ template: DEFAULT_TEMPLATE })}
            >
              Reset the template
            </button>
          )}
          <div className="row wrap">
            <span className="dim small">
              Seeds: one per beat, the same every export
              {promptSettings.seedSalt ? ` (set ${promptSettings.seedSalt})` : ''}.
            </span>
            <button
              type="button"
              className="btn small-btn"
              title="Give every beat a different seed, for a fresh batch of images from the same prompts"
              onClick={() => setPrompts({ seedSalt: (promptSettings.seedSalt + 1) % 4294967296 })}
            >
              New seeds
            </button>
          </div>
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
              <p className="dim small mono">
                {filenamePrefix(beat.number)} · seed {beatSeed(beat.id, promptSettings.seedSalt)} ·{' '}
                {promptSettings.width}×{promptSettings.height}
              </p>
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
              promptFiles(prompts).jsonl,
              'application/x-ndjson;charset=utf-8',
            )
          }
        >
          Export prompts.jsonl
        </button>
        <button
          type="button"
          className="btn"
          title="A readable brief: each beat's spoken line, scene, file name, seed and prompt"
          onClick={() =>
            download('prompts.md', promptFiles(prompts).md, 'text/markdown;charset=utf-8')
          }
        >
          Export prompts.md
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => download('prompts.txt', promptFiles(prompts).txt)}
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
      <SceneCheckPanel onPick={setBeatId} />
    </div>
  );
}

/** The scene check: every beat should have a detailed, style-neutral scene before generating. */
function SceneCheckPanel({ onPick }: { onPick: (beatId: string) => void }) {
  const beats = useStudio((s) => s.beats);
  const check = useMemo(() => checkScenes(beats), [beats]);
  const ready = check.beats - new Set(check.issues.map((i) => i.beatId)).size;
  return (
    <details className="scene-check" open={check.errors > 0 || undefined}>
      <summary>
        <b>Scene check:</b>{' '}
        <span data-testid="scene-check">
          {check.ok
            ? `all ${check.beats} scenes are ready (about ${check.meanWords} words each).`
            : `${ready} of ${check.beats} ready · ${check.errors} to fix · ${check.warnings} to look at`}
        </span>
      </summary>
      <p className="dim small">
        A scene should be 35–90 words: subject and action, setting and period details, composition
        and light, and no style words, negatives, readable text or people’s names. The{' '}
        <a href="#help/writing/scenes-what-each-image-shows">writing guide</a> has the rules.
      </p>
      {check.issues.length > 0 && (
        <ul className="warnings" aria-label="Scene problems">
          {check.issues.slice(0, 60).map((i) => (
            <li key={`${i.beatId}-${i.code}`} className={i.severity === 'error' ? 'warn-text' : ''}>
              <button type="button" className="link" onClick={() => onPick(i.beatId)}>
                Beat {i.number}
              </button>
              : {i.message}
            </li>
          ))}
          {check.issues.length > 60 && (
            <li className="dim">…and {check.issues.length - 60} more.</li>
          )}
        </ul>
      )}
    </details>
  );
}
