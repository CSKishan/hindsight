/** Bulk image import, ordering and the review screen's edits (SPEC §5 step 5, §8.8). */
import {
  filenamePrefix,
  hash6,
  type ImageInput,
  type ImageRef,
  type OrderMode,
  orderImages,
  type OrderOptions,
  shiftLeft,
  shiftRight,
  slotsFrom,
  tileAspect,
  writeCsv,
} from '@hindsight/core';
import { zipSync } from 'fflate';
import { decodeImage, imageFile, storeImage } from './assets.ts';
import { live } from './live.ts';
import { useStudio } from './store.ts';

const st = () => useStudio.getState();
const MANUAL: ImageRef['order'] = { mode: 'manual', confidence: 'high' };

export interface ImportOptions {
  mode: 'auto' | OrderMode;
  /** Beat number to start sequential modes at. */
  startAt?: string;
}

export interface ImportProgress {
  done: number;
  total: number;
}

const IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;

/** Freezes numbering the first time images arrive, so filenames on disk stay valid (SPEC §8.3). */
function freezeNumbering(hadImages: boolean): string | null {
  const cur = st();
  if (hadImages || cur.settings.beats.numbering === 'frozen') return null;
  cur.setSettings({ beats: { numbering: 'frozen' } });
  return 'Beat numbers are now frozen, so image filenames stay valid. Inserted beats get letters (37a).';
}

/**
 * Reads, hashes and orders a batch. Images assigned to a beat that already has one replace it;
 * the old image goes into the new one's history.
 */
export async function importImages(
  files: File[],
  opts: ImportOptions,
  onProgress?: (p: ImportProgress) => void,
): Promise<string> {
  const list = files.filter((f) => IMAGE_RE.test(f.name) || f.type.startsWith('image/'));
  if (!list.length) return 'No images found. Use PNG, JPEG or WebP files.';
  let done = 0;
  const decoded = await Promise.all(
    list.map(async (file) => {
      try {
        const d = await decodeImage(file);
        return { file, d };
      } catch {
        return { file, d: null };
      } finally {
        onProgress?.({ done: ++done, total: list.length });
      }
    }),
  );
  const ok = decoded.filter((x) => x.d) as Array<{
    file: File;
    d: NonNullable<(typeof decoded)[number]['d']>;
  }>;
  const failed = decoded.length - ok.length;
  const inputs: ImageInput[] = ok.map(({ file, d }) => {
    const input: ImageInput = {
      fileName: file.name,
      lastModified: file.lastModified,
      width: d.meta.width,
      height: d.meta.height,
      sha1: d.meta.sha1,
    };
    if (d.meta.text) input.text = d.meta.text;
    return input;
  });

  const cur = st();
  const hadImages = cur.images.some((i) => i.beatId);
  const occupied = new Set(cur.images.filter((i) => i.beatId).map((i) => i.beatId as string));
  const orderOpts: OrderOptions = {
    mode: opts.mode,
    promptMatchMin: cur.settings.images.promptMatchMin,
    tieWindow: cur.settings.images.tieWindow,
    tile: tileAspect(cur.settings),
    beatPrompts: new Map((live.result?.prompts ?? []).map((p) => [p.beatId, p.prompt])),
    occupied,
  };
  if (opts.startAt?.trim()) orderOpts.startAt = opts.startAt.trim();
  if (opts.mode === 'manual') orderOpts.manualOrder = inputs.map((i) => i.fileName);
  const result = orderImages(inputs, cur.beats, orderOpts);

  // Keep files and mips under the new ids; skip images already in the project.
  const known = new Set(cur.images.map((i) => i.id));
  const fresh = result.images.filter((r) => !known.has(r.id));
  ok.forEach(({ file, d }) => {
    const ref = result.images.find((r) => r.fileName === file.name && r.sha1 === d.meta.sha1);
    if (ref && !known.has(ref.id)) storeImage(ref.id, file, d.asset);
  });

  // Merge: a new image for an occupied beat replaces the old one, which joins its history.
  let images = [...cur.images];
  const replaced: string[] = [];
  for (const ref of fresh) {
    if (!ref.beatId) continue;
    const old = images.find((i) => i.beatId === ref.beatId);
    if (old) {
      images = images.map((i) => (i.id === old.id ? { ...i, beatId: null } : i));
      ref.history = [old.id, ...(old.history ?? []), ...(ref.history ?? [])];
      replaced.push(old.id);
    }
  }
  images = [...images, ...fresh];
  useStudio.setState({
    images,
    imageReport: result.report,
    assetsVersion: st().assetsVersion + 1,
  });
  const frozen = freezeNumbering(hadImages);
  const assigned = fresh.filter((r) => r.beatId).length;
  const parts = [
    `${assigned} of ${list.length} image${list.length === 1 ? '' : 's'} placed (${result.report.modesUsed.join(', ') || 'none'}).`,
  ];
  if (failed) parts.push(`${failed} couldn't be read.`);
  if (replaced.length) parts.push(`${replaced.length} replaced; the old ones are in history.`);
  if (frozen) parts.push(frozen);
  return parts.join(' ');
}

/** Drops a single file on a beat: it replaces the beat's image, which is kept in history. */
export async function replaceImage(beatId: string, file: File): Promise<string> {
  const d = await decodeImage(file);
  const cur = st();
  let id = `img_${hash6(`${file.name}\u0000${d.meta.sha1}`)}`;
  for (let k = 1; cur.images.some((i) => i.id === id); k++)
    id = `img_${hash6(`${file.name}\u0000${d.meta.sha1}\u0000${k}`)}`;
  storeImage(id, file, d.asset);
  const old = cur.images.find((i) => i.beatId === beatId);
  const ref: ImageRef = {
    id,
    fileName: file.name,
    beatId,
    width: d.meta.width,
    height: d.meta.height,
    lastModified: file.lastModified,
    sha1: d.meta.sha1,
    order: MANUAL,
  };
  if (old) ref.history = [old.id, ...(old.history ?? [])];
  const hadImages = cur.images.some((i) => i.beatId);
  useStudio.setState({
    images: [
      ...cur.images.map((i) => (old && i.id === old.id ? { ...i, beatId: null, history: [] } : i)),
      ref,
    ],
    assetsVersion: cur.assetsVersion + 1,
  });
  freezeNumbering(hadImages);
  return old ? `Replaced; ${old.fileName} is kept in history.` : `${file.name} placed.`;
}

/** Puts an image on a beat. The beat's current image moves to where the image came from. */
export function assignImage(imageId: string, beatId: string): void {
  const cur = st();
  const img = cur.images.find((i) => i.id === imageId);
  if (!img || img.beatId === beatId) return;
  const from = img.beatId;
  const there = cur.images.find((i) => i.beatId === beatId);
  useStudio.setState({
    images: cur.images.map((i) => {
      if (i.id === imageId) return { ...i, beatId, order: MANUAL };
      if (there && i.id === there.id) return { ...i, beatId: from, order: MANUAL };
      return i;
    }),
  });
}

export function sendToTray(imageId: string): void {
  useStudio.setState({
    images: st().images.map((i) => (i.id === imageId ? { ...i, beatId: null } : i)),
  });
}

/** Brings back an image from a beat's history; the current one takes its place in history. */
export function restoreFromHistory(beatId: string, oldId: string): void {
  const cur = st();
  const current = cur.images.find((i) => i.beatId === beatId);
  if (!current) return;
  const rest = (current.history ?? []).filter((h) => h !== oldId);
  useStudio.setState({
    images: cur.images.map((i) => {
      if (i.id === oldId) return { ...i, beatId, order: MANUAL, history: [current.id, ...rest] };
      if (i.id === current.id) return { ...i, beatId: null, history: [] };
      return i;
    }),
  });
}

/** Bulk "shift right/left from here" for a missing or extra image (SPEC §8.8). */
export function shiftFrom(beatIndex: number, dir: 1 | -1): void {
  const cur = st();
  const slots = slotsFrom(cur.images, cur.beats);
  const r = dir > 0 ? shiftRight(slots, beatIndex) : shiftLeft(slots, beatIndex);
  const beatOf = new Map<string, string>();
  r.slots.forEach((id, k) => {
    if (id) beatOf.set(id, (cur.beats[k] as { id: string }).id);
  });
  useStudio.setState({
    images: cur.images.map((i) => {
      if (beatOf.has(i.id)) {
        const beatId = beatOf.get(i.id) as string;
        return beatId === i.beatId ? i : { ...i, beatId, order: MANUAL };
      }
      return i.beatId ? { ...i, beatId: null } : i;
    }),
  });
}

/** Images in a beat's history, and images in nobody's history, for the tray. */
export function historyIds(images: ImageRef[]): Set<string> {
  return new Set(images.flatMap((i) => (i.beatId ? (i.history ?? []) : [])));
}

export function mappingCsv(): string {
  const cur = st();
  const byBeat = new Map(cur.images.filter((i) => i.beatId).map((i) => [i.beatId as string, i]));
  const rows: string[][] = [['beat_id', 'number', 'image_file', 'order_mode', 'confidence']];
  for (const b of cur.beats) {
    const img = byBeat.get(b.id);
    rows.push([
      b.id,
      b.number,
      img?.fileName ?? '',
      img?.order.mode ?? '',
      img?.order.confidence ?? '',
    ]);
  }
  const hist = historyIds(cur.images);
  for (const img of cur.images)
    if (!img.beatId && !hist.has(img.id)) rows.push(['', '', img.fileName, 'unassigned', '']);
  return writeCsv(rows);
}

/** Renamed copies `beat_037.png` in a zip. The originals are never touched. */
export async function renamedZip(): Promise<Blob | null> {
  const cur = st();
  const entries: Record<string, Uint8Array> = {};
  for (const b of cur.beats) {
    const img = cur.images.find((i) => i.beatId === b.id);
    const file = img ? imageFile(img.id) : undefined;
    if (!img || !file) continue;
    const ext = (img.fileName.match(/\.([a-z0-9]+)$/i)?.[1] ?? 'png').toLowerCase();
    entries[`${filenamePrefix(b.number)}.${ext}`] = new Uint8Array(await file.arrayBuffer());
  }
  if (!Object.keys(entries).length) return null;
  const zip = zipSync(entries, { level: 0 });
  return new Blob([zip as BlobPart], { type: 'application/zip' });
}
