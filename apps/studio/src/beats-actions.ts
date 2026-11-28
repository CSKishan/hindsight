/** Script, beat sheet and beat edits (SPEC §5 step 1, §8.2–8.4). */
import {
  type Act,
  applyReimport,
  assignNumbers,
  type Beat,
  BeatEditError,
  beatsFromSheet,
  buildBeats,
  diffScript,
  filenamePrefix,
  mergeBeatSheet,
  mergeWithNext,
  parseScript,
  placeholderScript,
  readBeatSheet,
  splitBeat,
  toTtsText,
  writeBeatSheet,
} from '@hindsight/core';
import { live } from './live.ts';
import { type ScriptState, useStudio } from './store.ts';

const st = () => useStudio.getState();

/** Installs new beats: images of beats that no longer exist go to the tray, their pins are dropped. */
function installBeats(beats: Beat[], acts: Act[], script: ScriptState, keepColours = false) {
  const ids = new Set(beats.map((b) => b.id));
  const images = st().images.map((i) =>
    i.beatId && !ids.has(i.beatId) ? { ...i, beatId: null } : i,
  );
  const toTray = st().images.filter((i) => i.beatId && !ids.has(i.beatId)).length;
  useStudio.setState({
    beats,
    acts,
    script,
    images,
    pins: st().pins.filter((p) => ids.has(p.beatId)),
    actColours: keepColours ? st().actColours : {},
    reimport: null,
    t: 0,
    playing: false,
    notice: toTray
      ? `${toTray} image${toTray === 1 ? '' : 's'} moved to the Unassigned tray.`
      : st().notice,
  });
}

export function choosePlaceholders(count: number, acts: number): void {
  const built = buildBeats(parseScript(placeholderScript(count, acts)), st().settings);
  installBeats(built.beats, built.acts, { name: 'Placeholder beats', kind: 'placeholder' });
}

export interface LoadOutcome {
  ok: boolean;
  message: string;
  issues?: string[];
}

/**
 * Loads script.md. The first script replaces placeholder beats directly; a later one is diffed
 * against the current beats and waits for the user to apply it (SPEC §8.3).
 */
export function loadScriptText(name: string, text: string): LoadOutcome {
  const parsed = parseScript(text);
  const issues = parsed.issues.map((i) => i.message);
  if (!parsed.beats.length) return { ok: false, message: 'That script has no beats.', issues };
  const cur = st();
  if (cur.beats.length && cur.script && cur.script.kind !== 'placeholder') {
    const plan = diffScript(cur.beats, parsed);
    useStudio.setState({ reimport: { fileName: name, parsed, plan, text } });
    return { ok: true, message: plan.message, issues };
  }
  const built = buildBeats(parsed, cur.settings);
  const script: ScriptState = { name, kind: 'script', text };
  if (parsed.title) script.title = parsed.title;
  installBeats(built.beats, built.acts, script);
  return {
    ok: true,
    message: `${built.beats.length} beats in ${built.acts.length} act${built.acts.length === 1 ? '' : 's'}.`,
    issues,
  };
}

export function applyPendingReimport(): void {
  const cur = st();
  const r = cur.reimport;
  if (!r) return;
  const res = applyReimport(cur.beats, cur.acts, r.parsed, r.plan, cur.settings);
  const script: ScriptState = { ...(cur.script as ScriptState), name: r.fileName, text: r.text };
  if (r.parsed.title) script.title = r.parsed.title;
  installBeats(res.beats, res.acts, script, true);
}

export const cancelReimport = () => useStudio.setState({ reimport: null });

/**
 * Loads beats.csv. With beats already loaded it reads `scene`, `prompt` and `image_file` into them
 * (matching by beat_id, else number); otherwise the sheet becomes the beats.
 */
export function loadBeatSheetText(name: string, text: string): LoadOutcome {
  const sheet = readBeatSheet(text);
  if (!sheet.rows.length) return { ok: false, message: 'That beat sheet has no rows.' };
  const cur = st();
  if (cur.beats.length && cur.script && cur.script.kind !== 'placeholder') {
    const { beats, report } = mergeBeatSheet(cur.beats, sheet);
    useStudio.setState({
      beats,
      script: { ...cur.script, extraColumns: sheet.extraColumns },
    });
    const extra = report.unmatchedRows.length
      ? ` ${report.unmatchedRows.length} row${report.unmatchedRows.length === 1 ? '' : 's'} matched no beat.`
      : '';
    return {
      ok: true,
      message: `Read scene and prompt for ${report.matched} beats (matched by ${report.matchedBy === 'beat_id' ? 'beat id' : 'number'}).${extra}`,
    };
  }
  if (!sheet.columns.includes('text'))
    return { ok: false, message: 'Load the script first, or use a beat sheet with a text column.' };
  const { beats, acts } = beatsFromSheet(sheet, cur.settings);
  installBeats(beats, acts, { name, kind: 'sheet', extraColumns: sheet.extraColumns, text });
  return { ok: true, message: `${beats.length} beats from the beat sheet.` };
}

export function split(beatId: string): string | null {
  const cur = st();
  try {
    const r = splitBeat(cur.beats, cur.acts, beatId, cur.settings);
    useStudio.setState({ beats: r.beats });
    return null;
  } catch (e) {
    return e instanceof BeatEditError ? e.message : String(e);
  }
}

export function merge(beatId: string): string | null {
  const cur = st();
  try {
    const r = mergeWithNext(cur.beats, beatId, cur.settings);
    const ids = new Set(r.beats.map((b) => b.id));
    useStudio.setState({
      beats: r.beats,
      images: cur.images.map((i) => (i.beatId && !ids.has(i.beatId) ? { ...i, beatId: null } : i)),
      pins: cur.pins.filter((p) => ids.has(p.beatId)),
    });
    return null;
  } catch (e) {
    return e instanceof BeatEditError ? e.message : String(e);
  }
}

export function setBeatField(beatId: string, field: 'scene' | 'prompt', value: string): void {
  useStudio.setState({
    beats: st().beats.map((b) => {
      if (b.id !== beatId) return b;
      const out = { ...b };
      if (value.trim()) out[field] = value;
      else delete out[field];
      return out;
    }),
  });
}

export function setNumbering(mode: 'renumber' | 'frozen'): void {
  const cur = st();
  cur.setSettings({ beats: { numbering: mode } });
  if (mode === 'renumber') useStudio.setState({ beats: assignNumbers(cur.beats, 'renumber') });
}

export const renumberAll = () => setNumbering('renumber');

/** Beats in script order with times, image files and tiles filled in, for beats.csv. */
export function exportBeats(): Beat[] {
  const cur = st();
  const r = live.result;
  const timed = new Map(
    (r?.timeline?.ok ? r.timeline.value.beats : []).map((b) => [b.id, b] as const),
  );
  const images = new Map(cur.images.filter((i) => i.beatId).map((i) => [i.beatId as string, i]));
  const order = r?.path?.ok ? r.path.value.plan.order : null;
  return cur.beats.map((b, k) => {
    const out: Beat = { ...b };
    // start and end stay blank until a timing file exists (SPEC §8.4).
    const t = timed.get(b.id);
    if (cur.timing && t?.start !== undefined) {
      out.start = t.start;
      if (t.end !== undefined) out.end = t.end;
    }
    const img = images.get(b.id);
    if (img) out.imageFile = img.fileName;
    if (order && order[k] !== undefined) out.tileId = order[k];
    return out;
  });
}

export function beatSheetCsv(): string {
  const cur = st();
  return writeBeatSheet(exportBeats(), cur.acts, cur.script?.extraColumns);
}

export const ttsText = () => toTtsText(st().beats);

export { filenamePrefix };
