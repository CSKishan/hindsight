import {
  type Aspect,
  type PerAspect,
  perAspect,
  PRESETS,
  type SubtitleStyle,
  toAss,
  toSrt,
  toVtt,
} from '@hindsight/core';
import { parseShadows } from '@hindsight/render';
import { useState } from 'react';
import { Range, Select } from '../components/Fields.tsx';
import type { DeriveResult } from '../derive.ts';
import { download } from '../files.ts';
import { useStudio } from '../store.ts';
import {
  activeStyle,
  addUserFont,
  BUNDLED_FONTS,
  deleteStyle,
  editStyle,
  importStyles,
  isPreset,
  renameStyle,
  selectStyle,
  styleJson,
} from '../styles.ts';

/** Step 7 (SPEC §5, §12): presets, the style editor, chunking, live preview and exports. */
export function SubtitlesStep({ result }: { result: DeriveResult }) {
  const aspect = useStudio((s) => s.settings.export.aspect);
  const subs = useStudio((s) => s.settings.subtitles);
  const custom = useStudio((s) => s.customStyles);
  const showSafe = useStudio((s) => s.showSafeArea);
  const acts = useStudio((s) => s.acts);
  const beats = useStudio((s) => s.beats);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const style = activeStyle(aspect);
  void subs;
  const st = useStudio.getState();
  const cues = result.cues;
  const preset = isPreset(style.id);

  const actColour = (beatId: string) => {
    const d = result.derived;
    const b = (d?.beats ?? beats).find((x) => x.id === beatId);
    return (d?.acts ?? acts).find((a) => a.id === b?.actId)?.colourHex ?? '#f0b429';
  };

  return (
    <div className="stack">
      <div className="row wrap">
        <span className="seg" role="group" aria-label="Aspect">
          {(['16:9', '9:16'] as const).map((a) => (
            <button
              key={a}
              type="button"
              className="btn"
              aria-pressed={aspect === a}
              onClick={() => st.setSettings({ export: { aspect: a } })}
            >
              {a}
            </button>
          ))}
        </span>
        <label className="row">
          <input
            type="checkbox"
            checked={showSafe}
            onChange={(e) => useStudio.setState({ showSafeArea: e.target.checked })}
          />
          <span>Show the safe-area guide</span>
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={subs.enabled}
            onChange={(e) => st.setSettings({ subtitles: { enabled: e.target.checked } })}
          />
          <span>Subtitles in the preview</span>
        </label>
      </div>

      <div className="presets" role="group" aria-label="Subtitle styles">
        {[...PRESETS, ...custom].map((p) => (
          <button
            key={p.id}
            type="button"
            className="preset"
            aria-pressed={style.id === p.id}
            onClick={() => selectStyle(aspect, p.id)}
          >
            <b>{p.name}</b>
            <span className="dim small">{p.best ?? (p.basedOn ? 'Custom' : '')}</span>
          </button>
        ))}
      </div>
      <p className="dim small">
        Each aspect keeps its own style: {aspect} uses{' '}
        <b data-testid="active-style">{style.name}</b>. Changing any setting below makes a custom
        copy.
      </p>

      {!preset && (
        <div className="row wrap">
          <label className="row">
            <span>Name</span>
            <input
              type="text"
              value={style.name}
              aria-label="Style name"
              onChange={(e) => renameStyle(style.id, e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn small-btn"
            onClick={() =>
              download(
                `${style.name.replace(/[^\w-]+/g, '-').toLowerCase()}.json`,
                styleJson(style),
                'application/json',
              )
            }
          >
            Export style
          </button>
          <button type="button" className="btn small-btn" onClick={() => deleteStyle(style.id)}>
            Delete style
          </button>
        </div>
      )}
      <div className="row wrap">
        <label className="btn small-btn">
          Import style JSON
          <input
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            data-testid="style-file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const added = importStyles(await f.text());
                if (added[0]) selectStyle(aspect, added[0].id);
                setMessage({
                  text: `Imported ${added.map((a) => a.name).join(', ')}.`,
                  error: false,
                });
              } catch (err) {
                setMessage({ text: (err as Error).message, error: true });
              }
            }}
          />
        </label>
        <label className="btn small-btn">
          Add a font (TTF, OTF, WOFF2)
          <input
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            className="visually-hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const family = await addUserFont(f);
                editStyle(aspect, { font: family });
                setMessage({ text: `Added the font ${family}.`, error: false });
              } catch (err) {
                setMessage({ text: (err as Error).message, error: true });
              }
            }}
          />
        </label>
        <span className="spacer" />
        <button
          type="button"
          className="btn"
          disabled={!cues.length}
          onClick={() => download('subtitles.srt', toSrt(cues), 'application/x-subrip')}
        >
          Export SRT
        </button>
        <button
          type="button"
          className="btn"
          disabled={!cues.length}
          onClick={() => download('subtitles.vtt', toVtt(cues, { boldEmphasis: true }), 'text/vtt')}
        >
          Export VTT
        </button>
        <button
          type="button"
          className="btn"
          disabled={!cues.length}
          onClick={() =>
            download(
              'subtitles.ass',
              toAss(cues, style, { aspect, actColour }),
              'text/x-ssa;charset=utf-8',
            )
          }
        >
          Export ASS
        </button>
      </div>
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={message.error ? 'error' : ''}>
          {message.text}
        </p>
      )}
      <p className="dim small">
        {cues.length} cues. Upload the SRT or VTT to YouTube as captions. Burn captions into the
        video only for Shorts; burned-in captions plus uploaded ones would show the text twice.
      </p>

      <details className="editor-wrap">
        <summary>Style editor</summary>
        <StyleEditor style={style} aspect={aspect} />
      </details>
    </div>
  );
}

function setPer<T>(v: PerAspect<T>, aspect: Aspect, value: T): PerAspect<T> {
  const cur16 = perAspect(v, '16:9') as T;
  const cur9 = perAspect(v, '9:16') as T;
  return aspect === '16:9' ? { '16:9': value, '9:16': cur9 } : { '16:9': cur16, '9:16': value };
}

function ColourField({
  label,
  value,
  onChange,
  allowAct = true,
}: {
  label: string;
  value: string | undefined;
  onChange: (v: string) => void;
  allowAct?: boolean;
}) {
  const isAct = value === 'act';
  return (
    <label className="row field">
      <span className="label">{label}</span>
      {allowAct && (
        <select
          value={isAct ? 'act' : 'fixed'}
          aria-label={`${label}: act or fixed`}
          onChange={(e) => onChange(e.target.value === 'act' ? 'act' : '#ffffff')}
        >
          <option value="act">Act colour</option>
          <option value="fixed">Fixed</option>
        </select>
      )}
      {!isAct && (
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value ?? '') ? value : '#ffffff'}
          aria-label={label}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}

const hexAlpha = (css: string) => {
  const m = css.match(/rgba?\(([^)]*)\)/);
  if (!m) return { hex: /^#[0-9a-f]{6}$/i.test(css) ? css : '#000000', a: 1 };
  const [r, g, b, a] = (m[1] as string).split(',').map((x) => Number(x.trim()));
  const h = (n: number | undefined) =>
    Math.round(n ?? 0)
      .toString(16)
      .padStart(2, '0');
  return { hex: `#${h(r)}${h(g)}${h(b)}`, a: a ?? 1 };
};
const rgbaOf = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a.toFixed(2)})`;
};

/** Every property of SPEC §12.3. Edits apply to the preview at once. */
function StyleEditor({ style, aspect }: { style: SubtitleStyle; aspect: Aspect }) {
  const userFonts = useStudio((s) => s.userFonts);
  const subs = useStudio((s) => s.settings.subtitles);
  const set = (patch: Partial<SubtitleStyle>) => editStyle(aspect, patch);
  const families = [...BUNDLED_FONTS.map((f) => f.family), ...userFonts.map((f) => f.family)];
  const weights = BUNDLED_FONTS.find((f) => f.family === style.font)?.weights ?? [
    400, 500, 600, 700, 800, 900,
  ];
  const shadow = parseShadows(style.shadow)[0];
  const shadowColour = hexAlpha(shadow?.colour ?? 'rgba(0,0,0,.6)');
  const setShadow = (p: { y?: number; blur?: number; hex?: string; a?: number; on?: boolean }) => {
    if (p.on === false) return set({ shadow: 'none' });
    const y = p.y ?? shadow?.y ?? 0.05;
    const blur = p.blur ?? shadow?.blur ?? 0.2;
    set({
      shadow: `0 ${y.toFixed(2)}em ${blur.toFixed(2)}em ${rgbaOf(p.hex ?? shadowColour.hex, p.a ?? shadowColour.a)}`,
    });
  };
  const num = (v: PerAspect<number> | undefined, fallback = 0) => perAspect(v, aspect) ?? fallback;

  return (
    <div className="editor" aria-label="Style editor">
      <fieldset>
        <legend>Text</legend>
        <Select
          label="Font"
          value={style.font}
          options={families.map((f) => ({ value: f, label: f }))}
          onChange={(v) => set({ font: v })}
        />
        <Select
          label="Weight"
          value={String(style.weight)}
          options={weights.map((w) => ({ value: String(w), label: String(w) }))}
          onChange={(v) => set({ weight: Number(v) })}
        />
        <Range
          label="Size"
          value={num(style.sizePct)}
          min={1}
          max={12}
          step={0.05}
          format={(v) => `${v.toFixed(2)}% of height`}
          onChange={(v) => set({ sizePct: setPer(style.sizePct, aspect, v) })}
        />
        <Select
          label="Case"
          value={style.case}
          options={[
            { value: 'asIs', label: 'As written' },
            { value: 'upper', label: 'UPPER' },
            { value: 'title', label: 'Title' },
          ]}
          onChange={(v) => set({ case: v })}
        />
        <Range
          label="Letter spacing"
          value={style.letterSpacing}
          min={-0.05}
          max={0.2}
          step={0.005}
          format={(v) => `${v.toFixed(3)} em`}
          onChange={(v) => set({ letterSpacing: v })}
        />
        <Range
          label="Line height"
          value={style.lineHeight}
          min={0.9}
          max={1.8}
          step={0.01}
          format={(v) => v.toFixed(2)}
          onChange={(v) => set({ lineHeight: v })}
        />
        <ColourField
          label="Colour"
          value={style.colour}
          allowAct={false}
          onChange={(v) => set({ colour: v })}
        />
      </fieldset>

      <fieldset>
        <legend>Emphasis and highlight</legend>
        <Select
          label="Emphasis"
          value={style.emphasisStyle}
          options={[
            { value: 'colour', label: 'Colour' },
            { value: 'underline', label: 'Underline' },
            { value: 'scale', label: 'Larger' },
            { value: 'none', label: 'None' },
          ]}
          onChange={(v) => set({ emphasisStyle: v })}
        />
        <ColourField
          label="Emphasis colour"
          value={style.emphasisColour}
          onChange={(v) => set({ emphasisColour: v })}
        />
        <Select
          label="Highlight"
          value={style.highlightMode}
          options={[
            { value: 'none', label: 'None' },
            { value: 'word', label: 'Current word (karaoke)' },
            { value: 'wordFill', label: 'Sweep' },
          ]}
          onChange={(v) => set({ highlightMode: v })}
        />
        <ColourField
          label="Highlight colour"
          value={style.highlightColour ?? 'act'}
          onChange={(v) => set({ highlightColour: v })}
        />
      </fieldset>

      <fieldset>
        <legend>Stroke and shadow</legend>
        <Range
          label="Stroke"
          value={style.strokeWidth}
          min={0}
          max={14}
          step={0.5}
          format={(v) => `${v} px at 1080p`}
          onChange={(v) => set({ strokeWidth: v })}
        />
        <ColourField
          label="Stroke colour"
          value={style.strokeColour ?? '#000000'}
          allowAct={false}
          onChange={(v) => set({ strokeColour: v })}
        />
        <label className="row">
          <input
            type="checkbox"
            checked={!!shadow}
            onChange={(e) => setShadow({ on: e.target.checked })}
          />
          <span>Shadow</span>
        </label>
        {shadow && (
          <>
            <Range
              label="Shadow blur"
              value={shadow.blur}
              min={0}
              max={0.6}
              step={0.01}
              format={(v) => `${v.toFixed(2)} em`}
              onChange={(v) => setShadow({ blur: v })}
            />
            <Range
              label="Shadow offset"
              value={shadow.y}
              min={0}
              max={0.3}
              step={0.01}
              format={(v) => `${v.toFixed(2)} em`}
              onChange={(v) => setShadow({ y: v })}
            />
            <label className="row field">
              <span className="label">Shadow colour</span>
              <input
                type="color"
                value={shadowColour.hex}
                aria-label="Shadow colour"
                onChange={(e) => setShadow({ hex: e.target.value })}
              />
            </label>
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>Box</legend>
        <Select
          label="Box"
          value={style.box}
          options={[
            { value: 'none', label: 'None' },
            { value: 'pill', label: 'Pill' },
            { value: 'bar', label: 'Bar' },
            { value: 'fullWidth', label: 'Full width' },
          ]}
          onChange={(v) => set({ box: v })}
        />
        {style.box !== 'none' && (
          <>
            <ColourField
              label="Box colour"
              value={style.boxColour ?? '#0f141c'}
              allowAct={false}
              onChange={(v) => set({ boxColour: v })}
            />
            <Range
              label="Box opacity"
              value={style.boxOpacity ?? 0.88}
              min={0}
              max={1}
              step={0.01}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => set({ boxOpacity: v })}
            />
            <Range
              label="Corner radius"
              value={style.boxRadius ?? 0.5}
              min={0}
              max={1}
              step={0.01}
              format={(v) => `${v.toFixed(2)} em`}
              onChange={(v) => set({ boxRadius: v })}
            />
            <Range
              label="Padding across"
              value={style.boxPaddingX ?? 0.75}
              min={0}
              max={2}
              step={0.01}
              format={(v) => `${v.toFixed(2)} em`}
              onChange={(v) => set({ boxPaddingX: v })}
            />
            <Range
              label="Padding down"
              value={style.boxPaddingY ?? 0.38}
              min={0}
              max={1.5}
              step={0.01}
              format={(v) => `${v.toFixed(2)} em`}
              onChange={(v) => set({ boxPaddingY: v })}
            />
          </>
        )}
        <Select
          label="Stripe"
          value={style.stripe}
          options={[
            { value: 'none', label: 'None' },
            { value: 'act', label: 'Act colour, left edge' },
          ]}
          onChange={(v) => set({ stripe: v })}
        />
      </fieldset>

      <fieldset>
        <legend>Label chip</legend>
        <label className="row">
          <input
            type="checkbox"
            checked={style.showLabel}
            onChange={(e) => set({ showLabel: e.target.checked })}
          />
          <span>Show labels such as years</span>
        </label>
        {style.showLabel && (
          <>
            <Select
              label="Position"
              value={style.labelPosition ?? 'inline-left'}
              options={[
                { value: 'inline-left', label: 'Inline, left' },
                { value: 'above', label: 'Above' },
              ]}
              onChange={(v) => set({ labelPosition: v })}
            />
            <ColourField
              label="Label colour"
              value={style.labelColour ?? 'act'}
              onChange={(v) => set({ labelColour: v })}
            />
            <Select
              label="Label font"
              value={style.labelFont ?? 'IBM Plex Mono'}
              options={families.map((f) => ({ value: f, label: f }))}
              onChange={(v) => set({ labelFont: v })}
            />
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>Layout</legend>
        <Select
          label="Position"
          value={style.position}
          options={[
            { value: 'bottom', label: 'Bottom' },
            { value: 'middle', label: 'Middle' },
            { value: 'top', label: 'Top' },
          ]}
          onChange={(v) => set({ position: v })}
        />
        <Range
          label="Offset"
          value={num(style.offsetPct)}
          min={0}
          max={45}
          step={0.5}
          format={(v) => `${v}% of height`}
          onChange={(v) => set({ offsetPct: setPer(style.offsetPct, aspect, v) })}
        />
        <Select
          label="Align"
          value={style.align}
          options={[
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Centre' },
            { value: 'right', label: 'Right' },
          ]}
          onChange={(v) => set({ align: v })}
        />
        <Range
          label="Max width"
          value={num(style.maxWidthPct)}
          min={30}
          max={100}
          step={1}
          format={(v) => `${v}%`}
          onChange={(v) => set({ maxWidthPct: setPer(style.maxWidthPct, aspect, v) })}
        />
        <Select
          label="Safe area"
          value={style.safeArea}
          options={[
            { value: 'none', label: 'None' },
            { value: 'youtube16x9', label: 'YouTube 16:9 (5% margin)' },
            { value: 'shorts9x16', label: 'Shorts 9:16' },
          ]}
          onChange={(v) => set({ safeArea: v })}
        />
      </fieldset>

      <fieldset>
        <legend>Cues and animation</legend>
        <Select
          label="Cues"
          value={style.mode}
          options={[
            { value: 'lines', label: 'Lines' },
            { value: 'words', label: 'A few words at a time' },
          ]}
          onChange={(v) => set({ mode: v })}
        />
        {style.mode === 'lines' ? (
          <>
            <Range
              label="Max characters"
              value={num(style.maxChars, aspect === '9:16' ? subs.maxChars9x16 : subs.maxChars)}
              min={10}
              max={60}
              step={1}
              onChange={(v) =>
                set({ maxChars: setPer(style.maxChars ?? subs.maxChars, aspect, v) })
              }
            />
            <Range
              label="Max lines"
              value={style.maxLines}
              min={1}
              max={3}
              step={1}
              onChange={(v) => set({ maxLines: v })}
            />
          </>
        ) : (
          <Range
            label="Words per cue"
            value={style.wordsPerCue ?? subs.wordsPerCue}
            min={1}
            max={3}
            step={1}
            onChange={(v) => set({ wordsPerCue: v })}
          />
        )}
        <Range
          label="Shortest cue"
          value={subs.minCue}
          min={0.3}
          max={3}
          step={0.1}
          format={(v) => `${v.toFixed(1)} s`}
          onChange={(v) => useStudio.getState().setSettings({ subtitles: { minCue: v } })}
        />
        <Range
          label="Longest cue"
          value={subs.maxCue}
          min={2}
          max={12}
          step={0.5}
          format={(v) => `${v.toFixed(1)} s`}
          onChange={(v) => useStudio.getState().setSettings({ subtitles: { maxCue: v } })}
        />
        <Select
          label="In"
          value={style.animIn}
          options={ANIMS}
          onChange={(v) => set({ animIn: v })}
        />
        <Select
          label="Out"
          value={style.animOut}
          options={ANIMS.filter((a) => a.value === 'none' || a.value === 'fade')}
          onChange={(v) => set({ animOut: v })}
        />
        <Range
          label="Duration"
          value={style.animMs}
          min={0}
          max={600}
          step={10}
          format={(v) => `${v} ms`}
          onChange={(v) => set({ animMs: v })}
        />
        {style.animIn === 'typewriter' && (
          <label className="row">
            <input
              type="checkbox"
              checked={!!style.caret}
              onChange={(e) => set({ caret: e.target.checked })}
            />
            <span>Blinking caret</span>
          </label>
        )}
      </fieldset>
    </div>
  );
}

const ANIMS: Array<{ value: SubtitleStyle['animIn']; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'fade', label: 'Fade' },
  { value: 'pop', label: 'Pop' },
  { value: 'slideUp', label: 'Slide up' },
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'wordByWord', label: 'Word by word' },
];
