import { cameraAt } from '@hindsight/core';
import type { DeriveResult } from '../derive.ts';
import { JUMPS, jumpTime } from '../jumps.ts';
import { formatTime, jumpTo, togglePlay } from '../player.ts';
import { useStudio } from '../store.ts';

const SPEEDS = [1, 2, 4];

export function Transport({ result }: { result: DeriveResult }) {
  const t = useStudio((s) => s.t);
  const playing = useStudio((s) => s.playing);
  const speed = useStudio((s) => s.speed);
  const setSpeed = useStudio((s) => s.setSpeed);
  const seek = useStudio((s) => s.seek);
  const tl = result.derived?.timeline;
  const dur = tl?.duration ?? 0;
  const atEnd = dur > 0 && t >= dur - 0.01;
  return (
    <div className="controls">
      <button
        className="btn primary"
        type="button"
        aria-label="Play or pause"
        onClick={togglePlay}
        disabled={!tl}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          {playing ? (
            <path d="M3 2h3v10H3zM8 2h3v10H8z" fill="currentColor" />
          ) : (
            <path d="M3 1.5v11l9-5.5z" fill="currentColor" />
          )}
        </svg>
        <span>{playing ? 'Pause' : atEnd ? 'Replay' : 'Play'}</span>
      </button>
      <button
        className="btn"
        type="button"
        disabled={!tl}
        onClick={() => {
          seek(0);
          useStudio.getState().setPlaying(true);
        }}
      >
        Restart
      </button>
      <input
        className="seek"
        type="range"
        min={0}
        max={1000}
        value={dur ? Math.round((t / dur) * 1000) : 0}
        aria-label="Position in the video"
        disabled={!tl}
        onChange={(e) => seek((Number(e.target.value) / 1000) * dur)}
      />
      <span className="time" data-testid="time">
        {formatTime(t)} / {formatTime(dur)}
      </span>
      <span className="seg" role="group" aria-label="Playback speed">
        {SPEEDS.map((s) => (
          <button
            key={s}
            className="btn"
            type="button"
            aria-pressed={speed === s}
            onClick={() => setSpeed(s)}
          >
            {s}×
          </button>
        ))}
      </span>
    </div>
  );
}

export function NowPanel({ result }: { result: DeriveResult }) {
  const t = useStudio((s) => s.t);
  const settings = useStudio((s) => s.settings);
  const d = result.derived;
  if (!d) return null;
  const cam = cameraAt(d.timeline, t, settings);
  const beat = d.beats[cam.beat];
  const reveal = cam.kind === 'pullback' || cam.kind === 'reveal';
  return (
    <dl className="now">
      <dt>TILE</dt>
      <dd data-testid="now-tile">
        {cam.beat + 1} / {d.beats.length}
      </dd>
      <dt>BEAT</dt>
      <dd data-testid="now-beat">
        {reveal ? 'Logo reveal' : beat ? `${beat.number}. ${beat.text}` : ''}
        {!reveal && beat?.label ? ` (${beat.label})` : ''}
      </dd>
    </dl>
  );
}

export function JumpButtons({ result }: { result: DeriveResult }) {
  const tl = result.derived?.timeline;
  return (
    <div className="jumps" role="group" aria-label="Jump to">
      {JUMPS.map((j) => {
        const at = tl ? jumpTime(tl, j.kind) : null;
        return (
          <button
            key={j.kind}
            type="button"
            className="btn"
            disabled={at === null}
            onClick={() => at !== null && jumpTo(at)}
          >
            {j.label}
          </button>
        );
      })}
    </div>
  );
}
