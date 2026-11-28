import { type ImageRef, isWrongAspect, type OrderMode, tileAspect } from '@hindsight/core';
import { useMemo, useState } from 'react';
import { imageUrl } from '../assets.ts';
import type { DeriveResult } from '../derive.ts';
import { download } from '../files.ts';
import {
  assignImage,
  historyIds,
  importImages,
  mappingCsv,
  renamedZip,
  replaceImage,
  restoreFromHistory,
  sendToTray,
  shiftFrom,
} from '../image-actions.ts';
import { useStudio } from '../store.ts';

const MODES: Array<{ value: 'auto' | OrderMode; label: string }> = [
  { value: 'auto', label: 'Auto (recommended)' },
  { value: 'filenameBeat', label: 'Beat number in the name' },
  { value: 'promptMatch', label: 'Prompt inside the image' },
  { value: 'counter', label: 'Generator counter' },
  { value: 'modifiedTime', label: 'File time' },
  { value: 'manual', label: 'As selected' },
];

const MODE_SHORT: Record<OrderMode, string> = {
  filenameBeat: 'name',
  promptMatch: 'prompt',
  counter: 'counter',
  modifiedTime: 'time',
  manual: 'manual',
};

/** Files from a drop, including folders (webkitGetAsEntry). */
async function droppedFiles(dt: DataTransfer): Promise<File[]> {
  const entries = [...dt.items]
    .map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null))
    .filter(Boolean) as FileSystemEntry[];
  if (!entries.length) return [...dt.files];
  const out: File[] = [];
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) {
      out.push(await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej)));
    } else if (e.isDirectory) {
      const reader = (e as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) =>
          reader.readEntries(res, rej),
        );
        if (!batch.length) break;
        for (const c of batch) await walk(c);
      }
    }
  };
  for (const e of entries) await walk(e);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const DRAG_TYPE = 'application/x-hindsight-image';

/** Step 5 (SPEC §5, §8.8): bulk import, ordering, the review filmstrip and the exports. */
export function ImagesStep({ result }: { result: DeriveResult }) {
  const beats = useStudio((s) => s.beats);
  const images = useStudio((s) => s.images);
  const report = useStudio((s) => s.imageReport);
  const defaultMode = useStudio((s) => s.settings.images.orderMode);
  const shape = useStudio((s) => tileAspect(s.settings));
  const [mode, setMode] = useState<'auto' | OrderMode>(defaultMode);
  const [startAt, setStartAt] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  void result;

  const byBeat = useMemo(
    () => new Map(images.filter((i) => i.beatId).map((i) => [i.beatId as string, i])),
    [images],
  );
  const byId = useMemo(() => new Map(images.map((i) => [i.id, i])), [images]);
  const inHistory = useMemo(() => historyIds(images), [images]);
  const tray = images.filter((i) => !i.beatId && !inHistory.has(i.id));
  const live = images.filter((i) => i.beatId || !inHistory.has(i.id));
  const dupes = useMemo(() => {
    const count = new Map<string, number>();
    for (const i of live) count.set(i.sha1, (count.get(i.sha1) ?? 0) + 1);
    return new Set(live.filter((i) => (count.get(i.sha1) ?? 0) > 1).map((i) => i.id));
  }, [live]);
  const ties = useMemo(() => new Set(report?.ties.flat() ?? []), [report]);
  const ambiguous = useMemo(() => new Set(report?.ambiguous ?? []), [report]);
  const gaps = beats.filter((b) => !byBeat.has(b.id)).length;

  const run = async (files: File[]) => {
    if (!files.length) return;
    setBusy(`Reading 0 of ${files.length}…`);
    try {
      const opts: Parameters<typeof importImages>[1] = { mode };
      if (startAt.trim()) opts.startAt = startAt.trim();
      const msg = await importImages(files, opts, (p) =>
        setBusy(`Reading ${p.done} of ${p.total}…`),
      );
      setMessage(msg);
    } finally {
      setBusy(null);
    }
  };

  if (!beats.length) return <p className="dim">Pick the beats in step 1 first.</p>;

  const onBeatDrop = async (e: React.DragEvent, beatId: string) => {
    e.preventDefault();
    const id = e.dataTransfer.getData(DRAG_TYPE);
    if (id) return assignImage(id, beatId);
    const file = e.dataTransfer.files[0];
    if (file) setMessage(await replaceImage(beatId, file));
  };

  return (
    <div className="stack">
      <div
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => {
          if (e.dataTransfer.types.includes(DRAG_TYPE)) return;
          e.preventDefault();
          await run(await droppedFiles(e.dataTransfer));
        }}
      >
        <label className="btn">
          Select images
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            className="visually-hidden"
            data-testid="image-files"
            onChange={(e) => {
              void run([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
        <label className="btn">
          Select a folder
          <input
            type="file"
            multiple
            className="visually-hidden"
            {...({ webkitdirectory: '' } as Record<string, string>)}
            onChange={(e) => {
              void run([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
        <span className="dim small">or drop files or a folder here.</span>
        <label className="row">
          <span className="dim">Order by</span>
          <select
            value={mode}
            aria-label="Ordering mode"
            onChange={(e) => setMode(e.target.value as 'auto' | OrderMode)}
          >
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <span className="dim">Start at beat</span>
          <input
            type="text"
            value={startAt}
            placeholder="first gap"
            aria-label="Start at beat"
            style={{ width: 90 }}
            onChange={(e) => setStartAt(e.target.value)}
          />
        </label>
      </div>
      {busy && <p className="dim">{busy}</p>}
      {message && <p role="status">{message}</p>}

      {images.length > 0 && (
        <div className="row wrap" data-testid="image-summary">
          <span>
            <b>{beats.length - gaps}</b> of {beats.length} beats have an image
          </span>
          {gaps > 0 && <span className="flag gap">{gaps} gaps</span>}
          {tray.length > 0 && <span className="flag">{tray.length} unassigned</span>}
          {dupes.size > 0 && <span className="flag dup">{dupes.size} duplicates</span>}
          {ties.size > 0 && <span className="flag tie">{ties.size} in time ties</span>}
          {ambiguous.size > 0 && <span className="flag">{ambiguous.size} unclear prompts</span>}
          {live.length !== beats.length && (
            <span className="dim">
              {live.length} images for {beats.length} beats.
            </span>
          )}
          <span className="spacer" />
          <button
            type="button"
            className="btn"
            onClick={() => download('mapping.csv', mappingCsv(), 'text/csv;charset=utf-8')}
          >
            Export mapping.csv
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const zip = await renamedZip();
              if (zip) download('renamed-images.zip', zip);
            }}
          >
            Download renamed set
          </button>
        </div>
      )}

      <ol className="filmstrip" aria-label="Beats and their images">
        {beats.map((b, k) => {
          const img = byBeat.get(b.id);
          const flags = img ? imageFlags(img, ties, dupes, ambiguous, shape) : [];
          const hist = (img?.history ?? []).map((h) => byId.get(h)).filter(Boolean) as ImageRef[];
          return (
            <li
              key={b.id}
              className={`slot${img ? '' : ' gap'}`}
              data-beat={b.number}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => void onBeatDrop(e, b.id)}
            >
              <div className="slot-head">
                <span className="mono">{b.number}</span>
                {img && (
                  <span className={`badge ${img.order.confidence}`} data-testid="confidence">
                    {MODE_SHORT[img.order.mode]} · {img.order.confidence}
                  </span>
                )}
              </div>
              {img ? (
                <img
                  src={imageUrl(img.id)}
                  alt={`Beat ${b.number}: ${img.fileName}`}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, img.id)}
                />
              ) : (
                <div className="empty-slot">Drop an image</div>
              )}
              <div className="slot-text small" title={b.text}>
                {b.text}
              </div>
              {flags.length > 0 && (
                <div className="flags">
                  {flags.map((f) => (
                    <span key={f.code} className={`flag ${f.code}`} title={f.title}>
                      {f.label}
                    </span>
                  ))}
                </div>
              )}
              <div className="slot-actions">
                <button
                  type="button"
                  className="btn icon"
                  title="Shift right from here (insert a gap)"
                  aria-label={`Shift images right from beat ${b.number}`}
                  onClick={() => shiftFrom(k, 1)}
                >
                  →
                </button>
                <button
                  type="button"
                  className="btn icon"
                  title="Shift left from here (remove this image)"
                  aria-label={`Shift images left from beat ${b.number}`}
                  onClick={() => shiftFrom(k, -1)}
                >
                  ←
                </button>
                {img && (
                  <button
                    type="button"
                    className="btn icon"
                    title="Send to the tray"
                    aria-label={`Send beat ${b.number}'s image to the tray`}
                    onClick={() => sendToTray(img.id)}
                  >
                    ⤓
                  </button>
                )}
                <label className="btn icon" title="Replace (the old image is kept in history)">
                  ⟳
                  <input
                    type="file"
                    accept="image/*"
                    className="visually-hidden"
                    aria-label={`Replace beat ${b.number}'s image`}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) setMessage(await replaceImage(b.id, f));
                    }}
                  />
                </label>
                {hist.length > 0 && (
                  <button
                    type="button"
                    className="btn icon"
                    aria-expanded={openHistory === b.id}
                    aria-label={`History of beat ${b.number} (${hist.length})`}
                    onClick={() => setOpenHistory(openHistory === b.id ? null : b.id)}
                  >
                    ⏱{hist.length}
                  </button>
                )}
              </div>
              {openHistory === b.id && (
                <ul className="history" aria-label={`Earlier images for beat ${b.number}`}>
                  {hist.map((h) => (
                    <li key={h.id}>
                      {imageUrl(h.id) && <img src={imageUrl(h.id)} alt={h.fileName} />}
                      <button
                        type="button"
                        className="btn small-btn"
                        onClick={() => restoreFromHistory(b.id, h.id)}
                      >
                        Restore
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      {tray.length > 0 && (
        <section aria-label="Unassigned tray" className="tray">
          <h3>Unassigned</h3>
          <ul>
            {tray.map((img) => (
              <li key={img.id}>
                <img
                  src={imageUrl(img.id)}
                  alt={img.fileName}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, img.id)}
                />
                <span className="small">{img.fileName}</span>
                <select
                  aria-label={`Place ${img.fileName} on a beat`}
                  value=""
                  onChange={(e) => e.target.value && assignImage(img.id, e.target.value)}
                >
                  <option value="">Place on beat…</option>
                  {beats.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.number}
                      {byBeat.has(b.id) ? ' (swap)' : ''}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function imageFlags(
  img: ImageRef,
  ties: Set<string>,
  dupes: Set<string>,
  ambiguous: Set<string>,
  shape: '16:9' | '9:16',
): Array<{ code: string; label: string; title: string }> {
  const out: Array<{ code: string; label: string; title: string }> = [];
  if (ties.has(img.id))
    out.push({
      code: 'tie',
      label: 'tie',
      title: 'File times less than 1 s apart: order uncertain.',
    });
  if (dupes.has(img.id))
    out.push({ code: 'dup', label: 'duplicate', title: 'Same file content as another image.' });
  if (ambiguous.has(img.id))
    out.push({ code: 'amb', label: 'unclear', title: 'Its prompt matched no beat clearly.' });
  if (isWrongAspect(img.width, img.height, shape))
    out.push({
      code: 'crop',
      label: 'will be cropped',
      title: `${img.width}×${img.height} is not ${shape}; the tile shows the middle.`,
    });
  return out;
}
