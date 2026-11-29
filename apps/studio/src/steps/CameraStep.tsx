import { applyCameraPreset, CAMERA_PRESETS, cameraPresetOf, findImageStyle } from '@hindsight/core';
import { END_CARD_TEMPLATES, endCardLook } from '@hindsight/render';
import { useStudio } from '../store.ts';
import { VISIBILITY_OPTIONS } from '../components/Controls.tsx';
import { percent, Radios, Range, seconds, Select } from '../components/Fields.tsx';

export function CameraStep() {
  const s = useStudio((st) => st.settings);
  const timingMode = useStudio((st) => st.timingMode);
  const st = useStudio.getState();
  const cam = s.camera;
  const rev = s.reveal;
  const preset = cameraPresetOf(s);
  const card = endCardLook(rev, s.prompts.imageStyle);
  const styleName = findImageStyle(s.prompts.imageStyle)?.name ?? 'Custom';
  return (
    <div className="stack">
      <div className="row wrap">
        <span className="label">Camera feel</span>
        <span className="seg" role="group" aria-label="Camera preset">
          {CAMERA_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="btn"
              aria-pressed={preset === p.id}
              title={p.description}
              onClick={() => st.setSettings(applyCameraPreset(s, p.id))}
            >
              {p.name}
            </button>
          ))}
          <button type="button" className="btn" aria-pressed={preset === 'custom'} disabled>
            Custom
          </button>
        </span>
        <span className="dim small" data-testid="camera-preset">
          {preset === 'custom'
            ? 'Custom: your own move timings.'
            : CAMERA_PRESETS.find((p) => p.id === preset)?.description}
        </span>
      </div>
      <div className="cols">
        <fieldset>
          <legend>Camera</legend>
          <Range
            label="Tile fills (16:9)"
            value={cam.fill}
            min={0.55}
            max={1}
            step={0.01}
            format={percent}
            setting="camera.fill"
            onChange={(v) => st.setSettings({ camera: { fill: v } })}
          />
          <Range
            label="Tile fills (9:16)"
            value={cam.fillVertical}
            min={0.55}
            max={1}
            step={0.01}
            format={percent}
            setting="camera.fillVertical"
            onChange={(v) => st.setSettings({ camera: { fillVertical: v } })}
          />
          <Range
            label="Push-in on hold"
            value={cam.holdPush}
            min={0}
            max={0.15}
            step={0.01}
            format={percent}
            setting="camera.holdPush"
            onChange={(v) => st.setSettings({ camera: { holdPush: v } })}
          />
          <Select
            label="Easing"
            value={cam.easing}
            options={[
              { value: 'inOutCubic', label: 'In-out cubic' },
              { value: 'inOutQuad', label: 'In-out quad' },
              { value: 'inOutSine', label: 'In-out sine' },
            ]}
            setting="camera.easing"
            onChange={(v) => st.setSettings({ camera: { easing: v } })}
          />
          <Select
            label="Preview aspect"
            value={s.export.aspect}
            options={[
              { value: '16:9', label: '16:9' },
              { value: '9:16', label: '9:16' },
            ]}
            setting="export.aspect"
            onChange={(v) => st.setSettings({ export: { aspect: v } })}
          />
        </fieldset>
        <fieldset>
          <legend>Moves</legend>
          <Range
            label="Nudge"
            value={cam.nudgeDuration}
            min={0.2}
            max={3}
            step={0.1}
            format={seconds}
            setting="camera.nudgeDuration"
            onChange={(v) => st.setSettings({ camera: { nudgeDuration: v } })}
          />
          <Range
            label="Glide base"
            value={cam.glideBase}
            min={0.2}
            max={3}
            step={0.1}
            format={seconds}
            setting="camera.glideBase"
            onChange={(v) => st.setSettings({ camera: { glideBase: v } })}
          />
          <Range
            label="Glide per tile"
            value={cam.glidePerPitch}
            min={0}
            max={0.5}
            step={0.01}
            format={(v) => `${v.toFixed(2)} s`}
            setting="camera.glidePerPitch"
            onChange={(v) => st.setSettings({ camera: { glidePerPitch: v } })}
          />
          <Range
            label="Glide at most"
            value={cam.glideMax}
            min={0.5}
            max={4}
            step={0.1}
            format={seconds}
            setting="camera.glideMax"
            onChange={(v) => st.setSettings({ camera: { glideMax: v } })}
          />
          <Range
            label="Act-change swoop"
            value={cam.swoopDuration}
            min={0.5}
            max={5}
            step={0.1}
            format={seconds}
            setting="camera.swoopDuration"
            onChange={(v) => st.setSettings({ camera: { swoopDuration: v } })}
          />
          <Range
            label="Glide lift"
            value={cam.glideDip}
            min={1}
            max={4}
            step={0.1}
            format={(v) => `${v.toFixed(1)}×`}
            setting="camera.glideDip"
            onChange={(v) => st.setSettings({ camera: { glideDip: v } })}
          />
          <Range
            label="Swoop lift"
            value={cam.swoopDip}
            min={1}
            max={4}
            step={0.1}
            format={(v) => `${v.toFixed(1)}×`}
            setting="camera.swoopDip"
            onChange={(v) => st.setSettings({ camera: { swoopDip: v } })}
          />
        </fieldset>
        <Radios
          legend="Tiles the camera hasn't reached"
          name="vis-step"
          value={s.visibility.mode}
          options={VISIBILITY_OPTIONS}
          setting="visibility.mode"
          onChange={(v) => st.setSettings({ visibility: { mode: v } })}
        />
      </div>
      <div className="cols">
        <fieldset>
          <legend>Reveal</legend>
          <Select
            label="Logo shape"
            value={rev.shape}
            options={[
              { value: 'free', label: 'Free' },
              { value: 'uniform', label: 'Uniform' },
              { value: 'mosaic', label: 'Mosaic' },
            ]}
            setting="reveal.shape"
            onChange={(v) => st.setSettings({ reveal: { shape: v } })}
          />
          <p className="dim small">
            {rev.shape === 'mosaic'
              ? 'At the reveal the tiles shatter into small cells of the story’s images, cut to the logo’s exact outline. Reads sharply with few tiles (Shorts).'
              : rev.shape === 'uniform'
                ? 'Straight rows of tiles, cut to the logo’s exact outline and colours at the reveal. Best for straight-edged logos (squares, bars, letters).'
                : 'The tiles alone make the shape, in brick-laid rows. Suits curved logos.'}
          </p>
          {rev.shape === 'mosaic' && (
            <Range
              label="Mosaic cells"
              value={rev.mosaicCells}
              min={40}
              max={800}
              step={10}
              format={(v) => String(v)}
              setting="reveal.mosaicCells"
              onChange={(v) => st.setSettings({ reveal: { mosaicCells: v } })}
            />
          )}
          <Range
            label="Pull-back"
            value={rev.pullDuration}
            min={2}
            max={20}
            step={0.5}
            format={seconds}
            setting="reveal.pullDuration"
            onChange={(v) => st.setSettings({ reveal: { pullDuration: v } })}
          />
          <Range
            label="End hold"
            value={rev.endHold}
            min={0}
            max={15}
            step={0.5}
            format={seconds}
            setting="reveal.endHold"
            onChange={(v) => st.setSettings({ reveal: { endHold: v } })}
          />
          <Range
            label="Wash"
            value={rev.washStrength}
            min={0}
            max={1}
            step={0.01}
            format={percent}
            setting="reveal.washStrength"
            onChange={(v) => st.setSettings({ reveal: { washStrength: v } })}
          />
          <Select
            label="Wash colour"
            value={rev.washSource}
            options={[
              { value: 'logo', label: 'Logo colours' },
              { value: 'act', label: 'Act colours' },
            ]}
            setting="reveal.washSource"
            onChange={(v) => st.setSettings({ reveal: { washSource: v } })}
          />
          <Range
            label="Margin"
            value={rev.margin}
            min={1}
            max={2}
            step={0.01}
            format={(v) => `${v.toFixed(2)}×`}
            setting="reveal.margin"
            onChange={(v) => st.setSettings({ reveal: { margin: v } })}
          />
        </fieldset>
        <fieldset>
          <legend>Wordmark</legend>
          <label className="row field">
            <span className="label">Text</span>
            <input
              type="text"
              value={rev.wordmarkText}
              placeholder="Empty hides it"
              aria-label="Wordmark text"
              onChange={(e) => st.setSettings({ reveal: { wordmarkText: e.target.value } })}
            />
          </label>
          <label className="row field">
            <span className="label">Colour</span>
            <input
              type="color"
              value={rev.wordmarkColour}
              aria-label="Wordmark colour"
              onChange={(e) => st.setSettings({ reveal: { wordmarkColour: e.target.value } })}
            />
          </label>
          <Select
            label="Weight"
            value={String(rev.wordmarkWeight)}
            options={[
              { value: '400', label: 'Regular' },
              { value: '500', label: 'Medium' },
              { value: '700', label: 'Bold' },
            ]}
            setting="reveal.wordmarkWeight"
            onChange={(v) => st.setSettings({ reveal: { wordmarkWeight: Number(v) } })}
          />
        </fieldset>
        <fieldset>
          <legend>Ending</legend>
          <Select
            label="Ending"
            value={rev.ending}
            options={[
              { value: 'reveal', label: 'Logo reveal' },
              { value: 'freeze', label: 'Freeze (to be continued)' },
            ]}
            setting="reveal.ending"
            onChange={(v) => st.setSettings({ reveal: { ending: v } })}
          />
          {rev.ending === 'freeze' && (
            <Range
              label="Freeze hold"
              value={rev.freezeHold}
              min={0}
              max={15}
              step={0.5}
              format={seconds}
              setting="reveal.freezeHold"
              onChange={(v) => st.setSettings({ reveal: { freezeHold: v } })}
            />
          )}
          <label className="row field">
            <span className="label">End card</span>
            <input
              type="text"
              value={rev.endCardText}
              placeholder="Empty hides it"
              aria-label="End card text"
              onChange={(e) => st.setSettings({ reveal: { endCardText: e.target.value } })}
            />
          </label>
          <label className="row field">
            <span className="label">Cue word</span>
            <input
              type="text"
              value={rev.endCardCue}
              placeholder="When the voice ends"
              aria-label="End card cue word"
              onChange={(e) => st.setSettings({ reveal: { endCardCue: e.target.value } })}
            />
          </label>
          <Select
            label="Template"
            value={rev.endCardTemplate}
            options={[
              { value: 'auto', label: `Auto (${card.template.name}, from ${styleName})` },
              ...END_CARD_TEMPLATES.map((t) => ({ value: t.id, label: t.name })),
            ]}
            setting="reveal.endCardTemplate"
            onChange={(v) => st.setSettings({ reveal: { endCardTemplate: v } })}
          />
          <Select
            label="Position"
            value={rev.endCardPosition}
            options={[
              { value: 'center', label: 'Centre' },
              { value: 'bottom-right', label: 'Bottom right' },
            ]}
            setting="reveal.endCardPosition"
            onChange={(v) => st.setSettings({ reveal: { endCardPosition: v } })}
          />
          <label className="row field">
            <span className="label">Accent</span>
            <input
              type="color"
              value={card.accent.length === 7 ? card.accent : '#c8102e'}
              aria-label="End card accent colour"
              onChange={(e) => st.setSettings({ reveal: { endCardAccent: e.target.value } })}
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Peek and timing</legend>
          <label className="row">
            <input
              type="checkbox"
              checked={rev.peek}
              onChange={(e) => st.setSettings({ reveal: { peek: e.target.checked } })}
            />
            <span>Mid-video peek (a 3-second glimpse of the logo)</span>
          </label>
          {rev.peek && (
            <Range
              label="Peek at"
              value={rev.peekAt}
              min={0.1}
              max={0.9}
              step={0.05}
              format={percent}
              setting="reveal.peekAt"
              onChange={(v) => st.setSettings({ reveal: { peekAt: v } })}
            />
          )}
          <Radios
            legend="Without a voiceover"
            name="timing-mode"
            value={timingMode}
            options={[
              { value: 'estimate', label: 'Estimate from the words' },
              { value: 'fixed', label: 'Fixed hold per beat' },
            ]}
            onChange={(v) => st.setTimingMode(v)}
          />
          {timingMode === 'fixed' && (
            <Range
              label="Hold per beat"
              value={s.timing.fixedHold}
              min={1}
              max={15}
              step={0.1}
              format={seconds}
              setting="timing.fixedHold"
              onChange={(v) => st.setSettings({ timing: { fixedHold: v } })}
            />
          )}
        </fieldset>
      </div>
    </div>
  );
}
