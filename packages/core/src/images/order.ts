/**
 * Bulk image ordering (SPEC §8.8).
 *
 * Auto uses the first mode that applies to at least 90% of the files, then fills the rest with the
 * next modes in order: filenameBeat → promptMatch → counter → modifiedTime. Sequential modes
 * (counter, time, manual) map their sorted list onto beats without an image, starting at the first
 * such beat or at `startAt`.
 */
import { hash6 } from '../beats/ids.ts';
import { normaliseBeatNumber } from '../beats/numbering.ts';
import type { Beat, ImageRef, OrderMode } from '../schema.ts';
import { jaccard, normaliseText } from '../text/normalise.ts';
import { promptFromText } from './metadata.ts';

export interface ImageInput {
  fileName: string;
  lastModified: number; // ms since epoch
  width: number;
  height: number;
  sha1: string;
  /** PNG text chunks, if any. */
  text?: Record<string, string>;
}

export interface OrderOptions {
  mode?: 'auto' | OrderMode;
  /** Beat number to start sequential modes at ("37"). */
  startAt?: string;
  promptMatchMin?: number;
  /** Seconds. */
  tieWindow?: number;
  /** Prompt per beat id, for promptMatch. */
  beatPrompts?: Map<string, string>;
  /** Image file names in the user's order, for manual mode. */
  manualOrder?: string[];
  /** Beats that already have an image (sequential modes skip them). */
  occupied?: Set<string>;
  /** The tile shape images are checked against for "will be cropped" (16:9 unless set). */
  tile?: '16:9' | '9:16';
}

export interface OrderReport {
  /** The mode used for most files (auto) or the forced mode. */
  primary: OrderMode;
  modesUsed: OrderMode[];
  /** Groups of image ids whose file times are within the tie window. */
  ties: string[][];
  /** Beats without an image. */
  gaps: string[];
  /** Images not assigned to any beat. */
  extras: string[];
  /** Groups of image ids with the same SHA-1. */
  duplicates: string[][];
  /** Images outside the tile shape ± 3% ("will be cropped"). */
  wrongAspect: string[];
  /** Images whose embedded prompt matched no beat clearly. */
  ambiguous: string[];
  /** Images displaced by a newer image for the same beat (kept in the winner's history). */
  replaced: string[];
}

export interface OrderResult {
  images: ImageRef[];
  report: OrderReport;
}

const CONFIDENCE: Record<OrderMode, ImageRef['order']['confidence']> = {
  filenameBeat: 'high',
  promptMatch: 'high',
  counter: 'medium',
  modifiedTime: 'low',
  manual: 'high',
};

const stem = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

/** Beat number in a filename: `beat[_-]?(\d+[a-z]?)` anywhere, or `^(\d{1,4}[a-z]?)[_\-. ]`. */
export function beatNumberFromName(fileName: string): string | null {
  const base = fileName.replace(/^.*[\\/]/, '');
  const m =
    base.match(/beat[_-]?(\d+[a-z]?)(?![a-z0-9])/i) ?? base.match(/^(\d{1,4}[a-z]?)[_\-. ]/i);
  return m ? normaliseBeatNumber(m[1] as string) : null;
}

/** Generator counter: a shared prefix with a trailing number (`Krea2_turbo_00002_`). */
export function counterFromName(fileName: string): { prefix: string; counter: number } | null {
  const m = stem(fileName).match(/^(.*?)(\d+)_?$/);
  if (!m || !(m[1] as string)) return null;
  return { prefix: m[1] as string, counter: Number(m[2]) };
}

export function isWrongAspect(
  width: number,
  height: number,
  tile: '16:9' | '9:16' = '16:9',
): boolean {
  if (!width || !height) return false;
  return Math.abs(width / height / (tile === '9:16' ? 9 / 16 : 16 / 9) - 1) > 0.03;
}

/** Tokens common to most documents in a corpus (the shared style block), removed before matching. */
function commonTokens(docs: Array<Set<string>>, share = 0.8): Set<string> {
  const out = new Set<string>();
  if (docs.length < 5) return out;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d) df.set(t, (df.get(t) ?? 0) + 1);
  for (const [t, n] of df) if (n / docs.length >= share) out.add(t);
  return out;
}

export function orderImages(
  inputs: ImageInput[],
  beats: Beat[],
  opts: OrderOptions = {},
): OrderResult {
  const mode = opts.mode ?? 'auto';
  const minMatch = opts.promptMatchMin ?? 0.8;
  const tieMs = (opts.tieWindow ?? 1) * 1000;
  const usedIds = new Set<string>();
  const refs: ImageRef[] = inputs.map((inp) => {
    let id = `img_${hash6(`${inp.fileName}\u0000${inp.sha1}`)}`;
    for (let k = 1; usedIds.has(id); k++)
      id = `img_${hash6(`${inp.fileName}\u0000${inp.sha1}\u0000${k}`)}`;
    usedIds.add(id);
    const meta = inp.text ? promptFromText(inp.text) : {};
    const counter = counterFromName(inp.fileName);
    const ref: ImageRef = {
      id,
      fileName: inp.fileName,
      beatId: null,
      width: inp.width,
      height: inp.height,
      lastModified: inp.lastModified,
      sha1: inp.sha1,
      order: { mode: 'manual', confidence: 'low' },
    };
    const m: NonNullable<ImageRef['meta']> = {};
    if (meta.promptText) m.promptText = meta.promptText;
    if (meta.generator) m.generator = meta.generator;
    if (counter) m.counter = counter.counter;
    if (Object.keys(m).length) ref.meta = m;
    return ref;
  });

  const beatByNumber = new Map(beats.map((b) => [normaliseBeatNumber(b.number), b]));
  const assigned = new Map<string, ImageRef>(); // beatId → image
  const report: OrderReport = {
    primary: 'manual',
    modesUsed: [],
    ties: [],
    gaps: [],
    extras: [],
    duplicates: [],
    wrongAspect: [],
    ambiguous: [],
    replaced: [],
  };

  /** Assigns, letting the newest file win a contested beat; the loser goes into history. */
  const give = (ref: ImageRef, beatId: string, m: OrderMode) => {
    const current = assigned.get(beatId);
    let winner = ref;
    let loser: ImageRef | undefined;
    if (current) {
      [winner, loser] = ref.lastModified > current.lastModified ? [ref, current] : [current, ref];
    }
    winner.beatId = beatId;
    winner.order = { mode: m, confidence: CONFIDENCE[m] };
    if (loser) {
      loser.beatId = null;
      winner.history = [...(winner.history ?? []), loser.id, ...(loser.history ?? [])];
      delete loser.history;
      report.replaced.push(loser.id);
    }
    assigned.set(beatId, winner);
  };

  // Applicability.
  const counterInfo = new Map(refs.map((r) => [r.id, counterFromName(r.fileName)]));
  const prefixCount = new Map<string, number>();
  for (const c of counterInfo.values())
    if (c) prefixCount.set(c.prefix, (prefixCount.get(c.prefix) ?? 0) + 1);
  const topPrefix = [...prefixCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const applies: Record<OrderMode, (r: ImageRef) => boolean> = {
    filenameBeat: (r) => {
      const n = beatNumberFromName(r.fileName);
      return n !== null && beatByNumber.has(n);
    },
    promptMatch: (r) => !!r.meta?.promptText,
    counter: (r) => topPrefix !== undefined && counterInfo.get(r.id)?.prefix === topPrefix,
    modifiedTime: () => true,
    manual: (r) => !opts.manualOrder || opts.manualOrder.includes(r.fileName),
  };

  const AUTO: OrderMode[] = ['filenameBeat', 'promptMatch', 'counter', 'modifiedTime'];
  let sequence: OrderMode[];
  if (mode === 'auto') {
    const firstIdx = AUTO.findIndex((m) => refs.filter(applies[m]).length >= 0.9 * refs.length);
    sequence = AUTO.slice(Math.max(0, firstIdx));
  } else {
    sequence = [mode];
  }
  report.primary = sequence[0] as OrderMode;

  // Ambiguous prompt matches stay pending, so auto mode fills them with the next mode (still flagged).
  const pending = () => refs.filter((r) => r.beatId === null && !report.replaced.includes(r.id));

  for (const m of sequence) {
    const todo = pending().filter(applies[m]);
    if (!todo.length) continue;
    report.modesUsed.push(m);
    if (m === 'filenameBeat') {
      for (const r of todo)
        give(r, (beatByNumber.get(beatNumberFromName(r.fileName) as string) as Beat).id, m);
    } else if (m === 'promptMatch') {
      matchPrompts(todo, beats, opts.beatPrompts, minMatch, report, (r, beatId) =>
        give(r, beatId, m),
      );
    } else {
      let sorted: ImageRef[];
      if (m === 'counter') {
        sorted = [...todo].sort(
          (a, b) =>
            (counterInfo.get(a.id)?.counter ?? 0) - (counterInfo.get(b.id)?.counter ?? 0) ||
            a.fileName.localeCompare(b.fileName),
        );
      } else if (m === 'modifiedTime') {
        sorted = [...todo].sort(
          (a, b) => a.lastModified - b.lastModified || a.fileName.localeCompare(b.fileName),
        );
        let group: string[] = [];
        sorted.forEach((r, i) => {
          const prev = sorted[i - 1];
          if (prev && r.lastModified - prev.lastModified < tieMs) {
            if (!group.length) group.push(prev.id);
            group.push(r.id);
          } else {
            if (group.length) report.ties.push(group);
            group = [];
          }
        });
        if (group.length) report.ties.push(group);
      } else {
        const order = opts.manualOrder ?? todo.map((r) => r.fileName);
        sorted = [...todo].sort((a, b) => order.indexOf(a.fileName) - order.indexOf(b.fileName));
      }
      // Sequential fill.
      const occupied = new Set([...(opts.occupied ?? []), ...assigned.keys()]);
      let k = 0;
      if (opts.startAt !== undefined) {
        const start = beats.findIndex(
          (b) => normaliseBeatNumber(b.number) === normaliseBeatNumber(opts.startAt as string),
        );
        k = Math.max(0, start);
      } else {
        while (k < beats.length && occupied.has((beats[k] as Beat).id)) k++;
      }
      for (const r of sorted) {
        while (k < beats.length && occupied.has((beats[k] as Beat).id)) k++;
        if (k >= beats.length) break;
        const beatId = (beats[k] as Beat).id;
        give(r, beatId, m);
        occupied.add(beatId);
        k++;
      }
    }
  }

  // Report.
  const occupiedNow = new Set([...(opts.occupied ?? []), ...assigned.keys()]);
  report.gaps = beats.filter((b) => !occupiedNow.has(b.id)).map((b) => b.id);
  report.extras = refs
    .filter((r) => r.beatId === null && !report.replaced.includes(r.id))
    .map((r) => r.id);
  const bySha = new Map<string, string[]>();
  for (const r of refs) bySha.set(r.sha1, [...(bySha.get(r.sha1) ?? []), r.id]);
  report.duplicates = [...bySha.values()].filter((g) => g.length > 1);
  report.wrongAspect = refs
    .filter((r) => isWrongAspect(r.width, r.height, opts.tile))
    .map((r) => r.id);
  return { images: refs, report };
}

function matchPrompts(
  todo: ImageRef[],
  beats: Beat[],
  beatPrompts: Map<string, string> | undefined,
  minMatch: number,
  report: OrderReport,
  give: (r: ImageRef, beatId: string) => void,
) {
  const beatTexts = beats.map(
    (b) => beatPrompts?.get(b.id) ?? b.prompt ?? [b.scene, b.text].filter(Boolean).join(' '),
  );
  const beatSets = beatTexts.map((t) => new Set(normaliseText(t)));
  const imgSets = todo.map((r) => new Set(normaliseText(r.meta?.promptText ?? '')));
  const common = new Set([...commonTokens(beatSets), ...commonTokens(imgSets)]);
  const strip = (s: Set<string>) => {
    const out = new Set<string>();
    for (const t of s) if (!common.has(t)) out.add(t);
    return out.size ? out : s;
  };
  const B = beatSets.map(strip);
  todo.forEach((r, i) => {
    const I = strip(imgSets[i] as Set<string>);
    let best = -1;
    let bestS = -1;
    let second = -1;
    B.forEach((bs, j) => {
      const s = jaccard(I, bs);
      if (s > bestS) {
        second = bestS;
        bestS = s;
        best = j;
      } else if (s > second) second = s;
    });
    if (best >= 0 && bestS >= minMatch && bestS - Math.max(0, second) >= 0.1)
      give(r, (beats[best] as Beat).id);
    else report.ambiguous.push(r.id);
  });
}

// ---------------------------------------------------------------- bulk edits (review screen)

/** Per-beat image ids, in beat order (null = gap). */
export type Slots = Array<string | null>;

/** Inserts a gap at `from`, pushing images later; an image pushed off the end goes to the tray. */
export function shiftRight(slots: Slots, from: number): { slots: Slots; tray: string[] } {
  const out = [...slots.slice(0, from), null, ...slots.slice(from)];
  const off = out.pop();
  return { slots: out, tray: off ? [off] : [] };
}

/** Removes the image at `from` (to the tray), pulling later images earlier. */
export function shiftLeft(slots: Slots, from: number): { slots: Slots; tray: string[] } {
  const removed = slots[from];
  const out = [...slots.slice(0, from), ...slots.slice(from + 1), null];
  return { slots: out, tray: removed ? [removed] : [] };
}

export function swapSlots(slots: Slots, a: number, b: number): Slots {
  const out = [...slots];
  [out[a], out[b]] = [out[b] ?? null, out[a] ?? null];
  return out;
}

/** Builds slots from an ordering result. */
export function slotsFrom(images: ImageRef[], beats: Beat[]): Slots {
  const byBeat = new Map(images.filter((i) => i.beatId).map((i) => [i.beatId as string, i.id]));
  return beats.map((b) => byBeat.get(b.id) ?? null);
}
