import type { Settings } from '@hindsight/core';
import type { DeriveResult } from '../derive.ts';
import { useStudio } from '../store.ts';
import { Radios, Range } from './Fields.tsx';
import { JumpButtons } from './Transport.tsx';

export const VISIBILITY_OPTIONS: Array<{
  value: Settings['visibility']['mode'];
  label: string;
  hint: string;
}> = [
  {
    value: 'all',
    label: 'Already on the board',
    hint: 'The camera pans over future scenes.',
  },
  {
    value: 'appear',
    label: 'Appear on arrival',
    hint: 'The board starts blank and fills in as the story goes.',
  },
  {
    value: 'sealed',
    label: 'Sealed grey cards',
    hint: 'Future scenes are visible but greyed out until visited.',
  },
];

/** The mockup's control card: visibility, tile fill, path toggle and jump-to. */
export function Controls({ result }: { result: DeriveResult }) {
  const mode = useStudio((s) => s.settings.visibility.mode);
  const fill = useStudio((s) => s.settings.camera.fill);
  const showPath = useStudio((s) => s.showPath);
  const setSettings = useStudio((s) => s.setSettings);
  const setShowPath = useStudio((s) => s.setShowPath);
  return (
    <section className="card" aria-label="Preview controls">
      <div className="opts">
        <Radios
          legend="Tiles the camera hasn't reached"
          name="vis"
          value={mode}
          options={VISIBILITY_OPTIONS}
          setting="visibility.mode"
          onChange={(v) => setSettings({ visibility: { mode: v } })}
        />
        <fieldset>
          <legend>Camera</legend>
          <Range
            label="Tile fills"
            value={fill}
            min={0.55}
            max={1}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            hint="of the screen width. Lower values let neighbouring tiles peek in at the edges."
            setting="camera.fill"
            onChange={(v) => setSettings({ camera: { fill: v } })}
          />
          <label className="row">
            <input
              type="checkbox"
              checked={showPath}
              onChange={(e) => setShowPath(e.target.checked)}
            />
            <span>Draw the camera path in the director's view</span>
          </label>
        </fieldset>
        <fieldset>
          <legend>Jump to</legend>
          <JumpButtons result={result} />
          <small className="dim">
            Keys: Space plays or pauses, ← → step beats, Shift+← → step acts, Home and End.
          </small>
        </fieldset>
      </div>
      <div className="key" aria-label="Camera moves">
        {MOVE_KEY.map(([name, text]) => (
          <div key={name}>
            <b>{name}</b>
            {text}
          </div>
        ))}
      </div>
    </section>
  );
}

const MOVE_KEY: Array<[string, string]> = [
  ['HOLD', 'Each scene gets a slow push-in while the narration runs.'],
  ['NUDGE', 'The next scene is a neighbour. A short ease from one tile to the next.'],
  ['GLIDE', 'The next scene is a few tiles away. The camera pans across other scenes.'],
  ['SWOOP', 'At an act change the camera lifts out a little, then drops into the next act.'],
  ['PULL-BACK', 'At the end the camera rises to the whole board and the logo appears.'],
];
