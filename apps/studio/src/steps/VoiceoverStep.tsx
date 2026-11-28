import { calibrateWpm, matchWarning } from '@hindsight/core';
import { useState } from 'react';
import type { DeriveResult } from '../derive.ts';
import { live } from '../live.ts';
import { formatTime, jumpTo } from '../player.ts';
import { DEMO_TIMINGS } from '../samples.ts';
import { useStudio } from '../store.ts';
import { applyWpm, clearAudio, clearTiming, loadAudio, loadTimingFile } from '../timing-actions.ts';

/** Step 6 (SPEC §5, §8.6): voiceover audio for preview, the timing file and the match report. */
export function VoiceoverStep({ result }: { result: DeriveResult }) {
  const audio = useStudio((s) => s.audio);
  const timing = useStudio((s) => s.timing);
  const beats = useStudio((s) => s.beats);
  const script = useStudio((s) => s.script);
  const settings = useStudio((s) => s.settings);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const align = result.align?.ok ? result.align.value : null;
  const warning = align ? matchWarning(align, settings.timing.alignWarn) : null;
  const wpm = align ? calibrateWpm(align.beats, settings.beats) : undefined;

  const jumpToBeat = (beatId: string) => {
    const d = live.result?.derived;
    if (!d) return;
    const k = d.beats.findIndex((b) => b.id === beatId);
    const a = d.timeline.arrivals[k];
    if (a !== undefined && Number.isFinite(a)) jumpTo(k === 0 ? 0 : a);
  };

  return (
    <div className="stack">
      <div className="cols two">
        <fieldset>
          <legend>Voiceover</legend>
          <p className="dim small">
            For preview only: the video is exported without audio, and its timing already matches
            the voiceover.
          </p>
          <div className="row wrap">
            <label className="btn">
              Load audio
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
                className="visually-hidden"
                data-testid="audio-file"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) setError(await loadAudio(f));
                }}
              />
            </label>
            {audio && (
              <>
                <span data-testid="audio-name">
                  {audio.fileName} · {formatTime(audio.duration)}
                </span>
                <button type="button" className="btn small-btn" onClick={clearAudio}>
                  Remove
                </button>
              </>
            )}
          </div>
          {audio && <p className="dim small">Playback now follows the audio clock.</p>}
        </fieldset>
        <fieldset>
          <legend>Timing</legend>
          <p className="dim small">
            Word or character timestamps (JSON), or SRT/VTT. Audio without timestamps can't be
            aligned in the browser: turn on timestamps in your voice tool, or run an aligner such as
            WhisperX and load its JSON.
          </p>
          <div className="row wrap">
            <label className="btn">
              Load timing file
              <input
                type="file"
                accept=".json,.srt,.vtt,application/json,text/vtt"
                className="visually-hidden"
                data-testid="timing-file"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) setError(loadTimingFile(f.name, await f.text()));
                }}
              />
            </label>
            {script?.kind === 'script' && script.title === 'The Lamp at Gull Point' && (
              <button
                type="button"
                className="btn small-btn"
                onClick={() =>
                  setError(loadTimingFile(DEMO_TIMINGS.words.name, DEMO_TIMINGS.words.text))
                }
              >
                Use the demo timings
              </button>
            )}
            {timing && (
              <>
                <span>{timing.fileName}</span>
                <button type="button" className="btn small-btn" onClick={clearTiming}>
                  Remove
                </button>
              </>
            )}
          </div>
        </fieldset>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {timing && timing.notices.length > 0 && dismissed !== timing.fileName && (
        <div className="callout small" role="status">
          <ul className="warnings">
            {timing.notices.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <button
            type="button"
            className="btn small-btn"
            onClick={() => setDismissed(timing.fileName)}
          >
            Dismiss
          </button>
        </div>
      )}

      {!beats.length && timing && <p className="dim">Load the script to align it.</p>}
      {result.align && !result.align.ok && (
        <p role="alert" className="error">
          {result.align.error}
        </p>
      )}
      {align && (
        <section className="stack" aria-label="Alignment report">
          <p data-testid="match-rate">
            Match rate <b>{(align.matchRate * 100).toFixed(1)}%</b> ({align.matchedWords} of{' '}
            {align.totalWords} script words){' '}
            {timing?.source === 'cues' ? '· word times interpolated from the cues' : ''}
          </p>
          {warning && <p className="warn-text">{warning}</p>}
          {align.unmatched.length > 0 && (
            <ul className="warnings" aria-label="Unmatched passages">
              {align.unmatched.slice(0, 30).map((u) => (
                <li key={`${u.beatId}-${u.fromWord}`}>
                  <button type="button" className="link" onClick={() => jumpToBeat(u.beatId)}>
                    Beat {u.number}
                  </button>
                  : “{u.text}”
                </li>
              ))}
            </ul>
          )}
          {align.issues.length > 0 && (
            <ul className="warnings">
              {align.issues.map((i) => (
                <li key={i.beatId + i.message}>{i.message}</li>
              ))}
            </ul>
          )}
          {wpm !== undefined && (
            <p className="row">
              <span>
                The voiceover runs at <b data-testid="wpm">{wpm} wpm</b>; estimates use{' '}
                {settings.beats.wpm}.
              </span>
              {wpm !== settings.beats.wpm && (
                <button type="button" className="btn small-btn" onClick={() => applyWpm(wpm)}>
                  Use {wpm} wpm for future estimates
                </button>
              )}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
