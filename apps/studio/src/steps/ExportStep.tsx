import { toAss, toSrt, toVtt } from '@hindsight/core';
import type { ThumbnailLayout } from '@hindsight/render';
import { useEffect, useState } from 'react';
import { beatSheetCsv } from '../beats-actions.ts';
import { Select } from '../components/Fields.tsx';
import { thumbnailPng } from '../export/thumbnail.ts';
import { promptFiles } from '../prompt-files.ts';
import type { DeriveResult } from '../derive.ts';
import {
  cancelExport,
  chooseCodec,
  exportRange,
  exportSize,
  MEMORY_WARN_BYTES,
  NO_ENCODER,
  RESOLUTIONS,
  startExport,
  useExport,
} from '../export/run.ts';
import { slotMapPng } from '../export/slotmap.ts';
import { frameCount } from '../export/types.ts';
import { download } from '../files.ts';
import { mappingCsv, renamedZip } from '../image-actions.ts';
import { formatTime } from '../player.ts';
import { useStudio } from '../store.ts';
import { activeStyle } from '../styles.ts';

const FPS = [24, 25, 30, 60] as const;
const canStream = typeof window !== 'undefined' && 'showSaveFilePicker' in window;

function mb(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

/** Step 9 (SPEC §5, §14): the video export and the secondary exports. */
export function ExportStep({ result }: { result: DeriveResult }) {
  const s = useStudio((st) => st.settings.export);
  const t = useStudio((st) => st.t);
  const status = useExport((e) => e.status);
  const beats = useStudio((st) => st.beats);
  const images = useStudio((st) => st.images);
  const [toDisk, setToDisk] = useState(canStream);
  const [codec, setCodec] = useState<string>('…');
  const voice = useStudio((st) => st.audio);
  const music = useStudio((st) => st.music);
  const mix = useStudio((st) => st.settings.audio);
  const scriptTitle = useStudio((st) => st.script?.title ?? '');
  const [thumbLayout, setThumbLayout] = useState<ThumbnailLayout>('left');
  const [thumbTitle, setThumbTitle] = useState(scriptTitle);
  const parts = [
    voice && mix.includeVoice ? 'voiceover' : null,
    music && mix.includeMusic ? 'music' : null,
  ].filter(Boolean);
  const soundLabel = parts.length
    ? `Sound: ${parts.join(' and ')} (AAC or Opus, 48 kHz stereo).`
    : 'No sound: load a voiceover or music in step 6 to include it.';
  const set = useStudio.getState().setSettings;
  const tl = result.derived?.timeline;
  const size = exportSize(s.resolution, s.aspect);
  const range = tl ? exportRange() : null;
  const seconds = range ? range.end - range.start : 0;
  const frames = range ? frameCount(range.start, range.end, s.fps) : 0;
  const estimate = (s.bitrate * 1e6 * seconds) / 8;
  const running = status.state === 'running';

  useEffect(() => {
    let alive = true;
    void chooseCodec(size, s.bitrate * 1e6).then((c) => {
      if (alive)
        setCodec(
          c === 'avc'
            ? 'H.264 in MP4'
            : c === 'vp9'
              ? 'VP9 in WebM (this browser has no H.264 encoder at this size)'
              : NO_ENCODER,
        );
    });
    return () => {
      alive = false;
    };
  }, [size.width, size.height, s.bitrate]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tl)
    return (
      <p className="dim">
        Load beats (step 1) and a logo (step 3) first. The video is rendered from the same frames as
        the preview.
      </p>
    );

  const cues = result.cues;
  const actColour = (beatId: string) => {
    const b = result.derived?.beats.find((x) => x.id === beatId);
    return result.derived?.acts.find((a) => a.id === b?.actId)?.colourHex ?? '#f0b429';
  };

  return (
    <div className="stack">
      <div className="cols">
        <fieldset>
          <legend>Video</legend>
          <div className="row">
            <span className="label">Aspect</span>
            <span className="seg" role="group" aria-label="Export aspect">
              {(['16:9', '9:16'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  className="btn"
                  aria-pressed={s.aspect === a}
                  disabled={running}
                  onClick={() => set({ export: { aspect: a } })}
                >
                  {a}
                </button>
              ))}
            </span>
          </div>
          <label className="row field">
            <span className="label">Resolution</span>
            <select
              value={s.resolution}
              aria-label="Resolution"
              disabled={running}
              onChange={(e) =>
                set({ export: { resolution: e.target.value as keyof typeof RESOLUTIONS } })
              }
            >
              {Object.keys(RESOLUTIONS).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <span className="dim small mono">
              {size.width}×{size.height}
            </span>
          </label>
          <label className="row field">
            <span className="label">Frame rate</span>
            <select
              value={String(s.fps)}
              aria-label="Frame rate"
              disabled={running}
              onChange={(e) =>
                set({ export: { fps: Number(e.target.value) as (typeof FPS)[number] } })
              }
            >
              {FPS.map((f) => (
                <option key={f} value={f}>
                  {f} fps
                </option>
              ))}
            </select>
          </label>
          <label className="row field">
            <span className="label">Bitrate</span>
            <input
              type="range"
              min={1}
              max={50}
              step={1}
              value={s.bitrate}
              aria-label="Bitrate"
              disabled={running}
              onChange={(e) => set({ export: { bitrate: Number(e.target.value) } })}
            />
            <span className="mono val">{s.bitrate} Mbps</span>
          </label>
        </fieldset>

        <fieldset>
          <legend>Range and captions</legend>
          <label className="radio">
            <input
              type="radio"
              name="range"
              checked={s.range === 'full'}
              disabled={running}
              onChange={() => set({ export: { range: 'full' } })}
            />
            <span>
              The whole video
              <small>{formatTime(tl.duration)}</small>
            </span>
          </label>
          <label className="radio">
            <input
              type="radio"
              name="range"
              checked={s.range !== 'full'}
              disabled={running}
              onChange={() =>
                set({
                  export: {
                    range: { start: Math.floor(t), end: Math.min(tl.duration, Math.floor(t) + 5) },
                  },
                })
              }
            />
            <span>
              A range
              <small>For checking a passage, or splitting a long video.</small>
            </span>
          </label>
          {s.range !== 'full' && (
            <div className="row wrap">
              <label className="row">
                <span>From</span>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  value={s.range.start}
                  aria-label="Range start (seconds)"
                  disabled={running}
                  onChange={(e) =>
                    set({
                      export: {
                        range: {
                          start: Number(e.target.value),
                          end: (s.range as { end: number }).end,
                        },
                      },
                    })
                  }
                />
              </label>
              <label className="row">
                <span>to</span>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  value={s.range.end}
                  aria-label="Range end (seconds)"
                  disabled={running}
                  onChange={(e) =>
                    set({
                      export: {
                        range: {
                          start: (s.range as { start: number }).start,
                          end: Number(e.target.value),
                        },
                      },
                    })
                  }
                />
                <span>s</span>
              </label>
            </div>
          )}
          <label className="row">
            <input
              type="checkbox"
              checked={s.burnSubtitles}
              disabled={running}
              onChange={(e) => set({ export: { burnSubtitles: e.target.checked } })}
            />
            <span>Burn in subtitles ({activeStyle(s.aspect).name})</span>
          </label>
          <small className="dim">
            Burn in for Shorts. For long-form, upload the VTT as captions instead; doing both shows
            the text twice.
          </small>
        </fieldset>

        <fieldset>
          <legend>Output</legend>
          <p className="small" data-testid="export-summary">
            {frames} frames · {formatTime(seconds)} · {codec} · about {mb(estimate)}
          </p>
          <p className="small dim" data-testid="export-sound">
            {soundLabel}
          </p>
          {canStream ? (
            <label className="row">
              <input
                type="checkbox"
                checked={toDisk}
                disabled={running}
                onChange={(e) => setToDisk(e.target.checked)}
              />
              <span>Write straight to a file as it renders</span>
            </label>
          ) : (
            <small className="dim">
              This browser builds the file in memory, then downloads it.
            </small>
          )}
          {!toDisk && estimate > MEMORY_WARN_BYTES && (
            <p className="warn-text small" role="alert">
              About {mb(estimate)} built in memory may not fit. Export a range instead.
            </p>
          )}
          <div className="row">
            {running ? (
              <button type="button" className="btn" onClick={cancelExport}>
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                onClick={() => void startExport({ toDisk })}
              >
                Export video
              </button>
            )}
          </div>
          <ExportProgress />
        </fieldset>
      </div>

      <fieldset>
        <legend>Other exports</legend>
        <div className="row wrap">
          <button
            type="button"
            className="btn"
            onClick={() => download('beats.csv', beatSheetCsv(), 'text/csv;charset=utf-8')}
          >
            Beat sheet
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const png = await slotMapPng();
              if (png) download('slot-map.png', png);
            }}
          >
            Slot map PNG
          </button>
          <button
            type="button"
            className="btn"
            disabled={!cues.length}
            onClick={() => download('subtitles.srt', toSrt(cues), 'application/x-subrip')}
          >
            SRT
          </button>
          <button
            type="button"
            className="btn"
            disabled={!cues.length}
            onClick={() =>
              download('subtitles.vtt', toVtt(cues, { boldEmphasis: true }), 'text/vtt')
            }
          >
            VTT
          </button>
          <button
            type="button"
            className="btn"
            disabled={!cues.length}
            onClick={() =>
              download(
                'subtitles.ass',
                toAss(cues, activeStyle(s.aspect), { aspect: s.aspect, actColour }),
                'text/x-ssa;charset=utf-8',
              )
            }
          >
            ASS
          </button>
          <button
            type="button"
            className="btn"
            disabled={!beats.length}
            onClick={() =>
              download(
                'prompts.jsonl',
                promptFiles(result.prompts).jsonl,
                'application/x-ndjson;charset=utf-8',
              )
            }
          >
            prompts.jsonl
          </button>
          <button
            type="button"
            className="btn"
            disabled={!images.length}
            onClick={() => download('mapping.csv', mappingCsv(), 'text/csv;charset=utf-8')}
          >
            mapping.csv
          </button>
          <button
            type="button"
            className="btn"
            disabled={!images.some((i) => i.beatId)}
            onClick={async () => {
              const zip = await renamedZip();
              if (zip) download('renamed-images.zip', zip);
            }}
          >
            Renamed images (zip)
          </button>
        </div>
        <small className="dim">
          Save the whole project from the header (Save) to come back to it later.
        </small>
      </fieldset>

      <fieldset>
        <legend>Thumbnail</legend>
        <p className="dim small">
          The finished reveal, built from the video’s own scenes, with room for a title.
        </p>
        <div className="row wrap">
          <Select
            label="Logo"
            value={thumbLayout}
            options={[
              { value: 'left', label: 'Left, title right' },
              { value: 'right', label: 'Right, title left' },
              { value: 'center', label: 'Centre, title below' },
            ]}
            onChange={setThumbLayout}
          />
          <label className="row field">
            <span className="label">Title</span>
            <input
              type="text"
              value={thumbTitle}
              placeholder="Optional"
              aria-label="Thumbnail title"
              onChange={(e) => setThumbTitle(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const png = await thumbnailPng({ layout: thumbLayout, title: thumbTitle });
              if (png) download('thumbnail.png', png);
            }}
          >
            Thumbnail PNG (1280×720)
          </button>
        </div>
      </fieldset>
    </div>
  );
}

function ExportProgress() {
  const status = useExport((e) => e.status);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (status.state !== 'running') return;
    const id = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(id);
  }, [status.state]);
  if (status.state === 'idle') return null;
  if (status.state === 'error')
    return (
      <p role="alert" className="error">
        {status.message}
      </p>
    );
  if (status.state === 'done')
    return (
      <p role="status" data-testid="export-done">
        Saved {status.fileName}: {status.frames} frames, {mb(status.bytes)},{' '}
        {status.audio ? 'with sound' : 'silent'}, in {formatTime(status.seconds)}.
      </p>
    );
  const share = status.frames ? status.frame / status.frames : 0;
  const elapsed = (now - status.startedAt) / 1000;
  const left = share > 0.02 ? (elapsed / share) * (1 - share) : null;
  return (
    <div className="stack">
      <div
        className="progress"
        role="progressbar"
        aria-label="Export progress"
        aria-valuemin={0}
        aria-valuemax={status.frames}
        aria-valuenow={status.frame}
      >
        <i style={{ width: `${share * 100}%` }} />
      </div>
      <p className="small mono" data-testid="export-progress">
        Frame {status.frame} of {status.frames} · {Math.round(share * 100)}%
        {left !== null ? ` · about ${formatTime(left)} left` : ''}
      </p>
    </div>
  );
}
