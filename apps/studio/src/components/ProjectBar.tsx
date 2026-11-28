/** Project name, Save, Open, New, and the autosave status (SPEC §15). */
import { ProfileError, ProjectFileError } from '@hindsight/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { download } from '../files.ts';
import { newProject, openProjectFile, saveProjectFile, useSaveStatus } from '../persist/project.ts';
import { applyProfileText, currentProfileJson } from '../profile-actions.ts';
import { useStudio } from '../store.ts';
import { useConfirm } from './Confirm.tsx';

const hasContent = () => {
  const s = useStudio.getState();
  return s.beats.length > 0 || !!s.logo || s.images.length > 0;
};

export function ProjectBar({ onMessages }: { onMessages: (m: string[]) => void }) {
  const name = useStudio((s) => s.projectName);
  const status = useSyncExternalStore(useSaveStatus.subscribe, useSaveStatus.get);
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, confirm] = useConfirm();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => useSaveStatus.subscribe(() => setNow(Date.now())), []);

  const saved = status.savedAt
    ? `Saved in this browser ${ago(Math.max(0, now - status.savedAt))}`
    : 'Not saved yet';

  return (
    <div className="projectbar">
      <label className="row">
        <span className="visually-hidden">Project name</span>
        <input
          type="text"
          className="project-name"
          value={name}
          aria-label="Project name"
          onChange={(e) => useStudio.setState({ projectName: e.target.value })}
        />
      </label>
      <button
        type="button"
        className="btn"
        disabled={!!busy}
        onClick={async () => {
          setBusy('Saving…');
          try {
            const r = await saveProjectFile();
            onMessages([`Saved ${r.fileName} (${(r.bytes / 1e6).toFixed(1)} MB).`]);
          } finally {
            setBusy(null);
          }
        }}
      >
        Save
      </button>
      <label className="btn">
        Open
        <input
          type="file"
          accept=".hindsight,application/zip"
          className="visually-hidden"
          data-testid="open-project"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (
              hasContent() &&
              !(await confirm(
                'Open another project?',
                'This replaces the project in the Studio. Save it first if you want to keep a copy.',
                'Open',
              ))
            )
              return;
            setBusy('Opening…');
            try {
              const problems = await openProjectFile(f);
              onMessages([`Opened ${f.name}.`, ...problems]);
            } catch (err) {
              onMessages([
                err instanceof ProjectFileError ? err.message : `Couldn't open ${f.name}.`,
              ]);
            } finally {
              setBusy(null);
            }
          }}
        />
      </label>
      <button
        type="button"
        className="btn"
        disabled={!!busy}
        onClick={async () => {
          if (
            await confirm(
              'Start a new project?',
              'This clears the script, logo, images, voiceover and settings from the Studio and from this browser’s autosave. Your saved subtitle styles stay.',
              'Start new',
            )
          ) {
            await newProject();
            onMessages([]);
          }
        }}
      >
        New
      </button>
      <button
        type="button"
        className="btn"
        title="Save this project’s look (camera, subtitles, reveal, image style, sound, export) as a channel profile"
        onClick={() =>
          download('channel.hindsight-profile.json', currentProfileJson(), 'application/json')
        }
      >
        Save profile
      </button>
      <label className="btn" title="Apply a channel profile to this project">
        Apply profile
        <input
          type="file"
          accept=".json,application/json"
          className="visually-hidden"
          data-testid="apply-profile"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              onMessages([applyProfileText(await f.text())]);
            } catch (err) {
              onMessages([err instanceof ProfileError ? err.message : `Couldn't read ${f.name}.`]);
            }
          }}
        />
      </label>
      <span className="save-status small" data-testid="save-status" aria-live="polite">
        {busy ?? status.error ?? saved}
      </span>
      {dialog}
    </div>
  );
}

function ago(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  return `${Math.round(s / 60)} min ago`;
}
