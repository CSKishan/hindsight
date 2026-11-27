/**
 * Beat sheet `beats.csv` (SPEC §8.4): the contract between pipeline steps.
 */
import { buildActs, withEstimate } from './beats/build.ts';
import { makeBeatId } from './beats/ids.ts';
import { normaliseBeatNumber } from './beats/numbering.ts';
import { parseCsvTable, writeCsvTable } from './csv.ts';
import type { Act, Beat } from './schema.ts';
import type { Settings } from './settings.ts';

export const BEAT_COLUMNS = [
  'beat_id',
  'number',
  'act',
  'act_colour_hex',
  'text',
  'label',
  'notes',
  'scene',
  'prompt',
  'words',
  'est_seconds',
  'start',
  'end',
  'image_file',
  'tile_id',
] as const;

const KNOWN = new Set<string>(BEAT_COLUMNS);

const fmtSeconds = (v: number | undefined) =>
  v === undefined ? '' : String(Math.round(v * 1000) / 1000);

/** Writes every known column, then any extra columns in the order given (or first seen). */
export function writeBeatSheet(beats: Beat[], acts: Act[], extraColumns?: string[]): string {
  const actById = new Map(acts.map((a) => [a.id, a]));
  const extras = extraColumns ?? [...new Set(beats.flatMap((b) => Object.keys(b.extra ?? {})))];
  const columns = [...BEAT_COLUMNS, ...extras.filter((c) => !KNOWN.has(c))];
  const rows = beats.map((b) => {
    const act = actById.get(b.actId);
    const row: Record<string, string> = {
      beat_id: b.id,
      number: b.number,
      act: act?.name ?? '',
      act_colour_hex: act?.colourHex ?? '',
      text: b.text,
      label: b.label ?? '',
      notes: b.notes ?? '',
      scene: b.scene ?? '',
      prompt: b.prompt ?? '',
      words: String(b.words),
      est_seconds: fmtSeconds(b.estSeconds),
      start: fmtSeconds(b.start),
      end: fmtSeconds(b.end),
      image_file: b.imageFile ?? '',
      tile_id: b.tileId === undefined ? '' : String(b.tileId),
      ...b.extra,
    };
    return row;
  });
  return writeCsvTable({ columns, rows });
}

export interface BeatSheet {
  columns: string[];
  extraColumns: string[];
  rows: Array<Record<string, string>>;
}

export function readBeatSheet(text: string): BeatSheet {
  const t = parseCsvTable(text);
  return { columns: t.columns, extraColumns: t.columns.filter((c) => !KNOWN.has(c)), rows: t.rows };
}

function rowExtras(
  row: Record<string, string>,
  extraColumns: string[],
): Record<string, string> | undefined {
  if (!extraColumns.length) return undefined;
  const o: Record<string, string> = {};
  for (const c of extraColumns) o[c] = row[c] ?? '';
  return o;
}

const optNum = (s: string | undefined) => {
  if (s === undefined || s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Builds beats and acts from a beat sheet alone (no script loaded). Missing ids are generated;
 * text, act, label and notes come from the sheet.
 */
export function beatsFromSheet(
  sheet: BeatSheet,
  settings: Settings,
): { beats: Beat[]; acts: Act[] } {
  const actNames: string[] = [];
  for (const r of sheet.rows) if (!actNames.includes(r.act ?? '')) actNames.push(r.act ?? '');
  const acts = buildActs(actNames);
  sheet.rows.forEach((r) => {
    const a = acts[actNames.indexOf(r.act ?? '')] as Act;
    if (r.act_colour_hex && /^#[0-9a-f]{6}$/i.test(r.act_colour_hex))
      a.colourHex = r.act_colour_hex.toLowerCase();
  });
  const used = new Set(sheet.rows.map((r) => r.beat_id).filter(Boolean) as string[]);
  const beats = sheet.rows.map((r, index) => {
    const act = acts[actNames.indexOf(r.act ?? '')] as Act;
    const text = r.text ?? '';
    const beat: Beat = withEstimate(
      {
        id: r.beat_id || makeBeatId(act.name, text, index, used),
        number: r.number || String(index + 1),
        index,
        actId: act.id,
        text,
        emphasis: [],
      },
      settings.beats,
    );
    applyRowFields(beat, r, sheet.extraColumns, true);
    return beat;
  });
  return { beats, acts };
}

function applyRowFields(
  beat: Beat,
  r: Record<string, string>,
  extraColumns: string[],
  textFields: boolean,
) {
  if (textFields) {
    if (r.label) beat.label = r.label;
    if (r.notes) beat.notes = r.notes;
    const start = optNum(r.start);
    const end = optNum(r.end);
    if (start !== undefined) beat.start = start;
    if (end !== undefined) beat.end = end;
    const tile = optNum(r.tile_id);
    if (tile !== undefined) beat.tileId = tile;
  }
  if (r.scene) beat.scene = r.scene;
  else delete beat.scene;
  if (r.prompt) beat.prompt = r.prompt;
  else delete beat.prompt;
  if (r.image_file) beat.imageFile = r.image_file;
  const extra = rowExtras(r, extraColumns);
  if (extra) beat.extra = extra;
}

export interface MergeReport {
  matchedBy: 'beat_id' | 'number';
  matched: number;
  unmatchedRows: number[];
}

/**
 * Reads `scene`, `prompt` and `image_file` (plus extra columns) from a sheet into existing beats,
 * matching rows by `beat_id`, or by `number` when the sheet has no ids (SPEC §8.4).
 */
export function mergeBeatSheet(
  beats: Beat[],
  sheet: BeatSheet,
): { beats: Beat[]; report: MergeReport } {
  const byId = sheet.columns.includes('beat_id') && sheet.rows.some((r) => r.beat_id);
  const key = (b: Beat) => (byId ? b.id : normaliseBeatNumber(b.number));
  const rowKey = (r: Record<string, string>) =>
    byId ? (r.beat_id ?? '') : normaliseBeatNumber(r.number ?? '');
  const index = new Map<string, number>();
  sheet.rows.forEach((r, i) => index.set(rowKey(r), i));
  const used = new Set<number>();
  const out = beats.map((b) => {
    const i = index.get(key(b));
    if (i === undefined) return b;
    used.add(i);
    const copy: Beat = { ...b };
    applyRowFields(copy, sheet.rows[i] as Record<string, string>, sheet.extraColumns, false);
    return copy;
  });
  return {
    beats: out,
    report: {
      matchedBy: byId ? 'beat_id' : 'number',
      matched: used.size,
      unmatchedRows: sheet.rows.map((_, i) => i).filter((i) => !used.has(i)),
    },
  };
}
