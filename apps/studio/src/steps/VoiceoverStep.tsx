import { calibrateWpm, matchWarning, settingHelp } from '@hindsight/core';
import { useState } from 'react';
import { Range, seconds } from '../components/Fields.tsx';
import type { DeriveResult } from '../derive.ts';
import { live } from '../live.ts';
import { formatTime, jumpTo } from '../player.ts';
import { DEMO_TIMINGS } from '../samples.ts';
import { useStudio } from '../store.ts';
import {
  applyWpm,
  clearAudio,
  clearMusic,
  clearTiming,
  loadAudio,
  loadMusic,
  loadTimingFile,
} from '../timing-actions.ts';

const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;

/** Step 6 (SPEC §5, §8.6): voiceover audio for preview, the timing file and the match report. */
export function VoiceoverStep({ result }: { result: DeriveResult }) {
  const audio = useStudio((s) => s.audio);
  const timing = useStudio((s) => s.timing);
  const beats = useStudio((s) => s.beats);
  const script = useStudio((s) => s.script);
  const settings = useStudio((s) => s.settings);
  const music = useStudio((s) => s.music);
  const setSettings = useStudio((s) => s.setSettings);
  const mix = settings.audio;
  const setMix = (patch: Partial<typeof mix>) => setSettings({ audio: patch });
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
            Plays with the preview and goes into the exported video, mixed with the music below.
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
      <div className="cols two">
        <fieldset>
          <legend>Music bed</legend>
          <p className="dim small">
            Loops under the voice, dips while it speaks and fades in and out with the video.
          </p>
          <div className="row wrap">
            <label className="btn">
              Load music
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
                className="visually-hidden"
                data-testid="music-file"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) setError(await loadMusic(f));
                }}
              />
            </label>
            {music && (
              <>
                <span data-testid="music-name">
                  {music.fileName} · {formatTime(music.duration)}
                </span>
                <button type="button" className="btn small-btn" onClick={clearMusic}>
                  Remove
                </button>
              </>
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>Mix</legend>
          <div className="row wrap">
            <label className="row" title={settingHelp('audio.includeVoice')}>
              <input
                type="checkbox"
                checked={mix.includeVoice}
                onChange={(e) => setMix({ includeVoice: e.target.checked })}
              />{' '}
              Voice in the video
            </label>
            <label className="row" title={settingHelp('audio.includeMusic')}>
              <input
                type="checkbox"
                checked={mix.includeMusic}
                onChange={(e) => setMix({ includeMusic: e.target.checked })}
              />{' '}
              Music in the video
            </label>
          </div>
          <Range
            label="Voice"
            value={mix.voiceGain}
            min={-24}
            max={12}
            step={0.5}
            format={db}
            setting="audio.voiceGain"
            onChange={(v) => setMix({ voiceGain: v })}
          />
          <Range
            label="Music"
            value={mix.musicGain}
            min={-48}
            max={6}
            step={0.5}
            format={db}
            setting="audio.musicGain"
            onChange={(v) => setMix({ musicGain: v })}
          />
          <Range
            label="Dip under voice"
            value={mix.duck}
            min={0}
            max={40}
            step={0.5}
            format={(v) => `−${v.toFixed(1)} dB`}
            setting="audio.duck"
            onChange={(v) => setMix({ duck: v })}
          />
          <Range
            label="Fade in"
            value={mix.musicFadeIn}
            min={0}
            max={20}
            step={0.5}
            format={seconds}
            setting="audio.musicFadeIn"
            onChange={(v) => setMix({ musicFadeIn: v })}
          />
          <Range
            label="Fade out"
            value={mix.musicFadeOut}
            min={0}
            max={30}
            step={0.5}
            format={seconds}
            setting="audio.musicFadeOut"
            onChange={(v) => setMix({ musicFadeOut: v })}
          />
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
