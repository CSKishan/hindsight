/**
 * Persistence (SPEC §15): the autosave (debounced 1 s), Save (a `.hindsight` zip download), Open,
 * and New project. The same snapshot and restore code serves all of them, so a reload, an opened
 * file and the project you saved are the same thing.
 */
import {
  type ImageRef,
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type ProjectFile,
  ProjectFileError,
  parseProjectJson,
} from '@hindsight/core';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { decodeImage, imageFile, storeImage } from '../assets.ts';
import { download } from '../files.ts';
import { live, onLive } from '../live.ts';
import { LogoLoadError, loadLogoBlob } from '../logo.ts';
import { attachAudio, attachMusic, jumpTo } from '../player.ts';
import { initialProject, type StepId, useStudio } from '../store.ts';
import { addUserFont, userFontData } from '../styles.ts';
import { clearAutosave, fileStore, readProjectJson, writeProjectJson } from './storage.ts';

const st = () => useStudio.getState();

/** A file of the project: its path inside the project and how to get its bytes. */
interface ProjectBlob {
  path: string;
  /** Changes when the content changes (autosave writes only what changed). */
  identity: string;
  get(): Promise<Blob>;
}

const clean = (name: string) => name.replace(/[\\/:*?"<>|]+/g, '_');
const ext = (name: string, fallback: string) =>
  (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? fallback).toLowerCase();

/** The project as project.json plus the files it references. */
export async function snapshot(): Promise<{ project: ProjectFile; blobs: ProjectBlob[] }> {
  const s = st();
  const blobs: ProjectBlob[] = [];
  const add = (path: string, identity: string, get: () => Promise<Blob>) => {
    blobs.push({ path, identity, get });
    return path;
  };

  let script: ProjectFile['script'] = null;
  if (s.script) {
    const { text, ...rest } = s.script;
    script = { ...rest };
    if (text !== undefined) {
      const name = clean(s.script.kind === 'sheet' ? s.script.name : s.script.name || 'script.md');
      script.file = add(
        `script/${name}`,
        `script:${text.length}:${hashText(text)}`,
        async () => new Blob([text], { type: 'text/plain' }),
      );
    }
  }

  let logo: ProjectFile['logo'] = null;
  if (s.logo) {
    const l = s.logo;
    logo = {
      name: l.name,
      file: add(`logo/logo.${ext(l.name, 'png')}`, `logo:${l.previewUrl}`, () =>
        fetch(l.previewUrl).then((r) => r.blob()),
      ),
    };
    if (l.backgroundHex) logo.backgroundHex = l.backgroundHex;
  }

  const images: ProjectFile['images'] = [];
  for (const img of s.images) {
    const file = imageFile(img.id);
    if (!file) continue;
    images.push({
      ...img,
      file: add(
        `images/${img.id}.${ext(img.fileName, 'png')}`,
        `image:${img.id}`,
        async () => file,
      ),
    });
  }

  let timing: ProjectFile['timing'] = null;
  if (s.timing) {
    const { text, ...rest } = s.timing;
    timing = { ...rest };
    if (text !== undefined)
      timing.file = add(
        `timing/${clean(s.timing.fileName)}`,
        `timing:${text.length}:${hashText(text)}`,
        async () => new Blob([text], { type: 'text/plain' }),
      );
  }

  let audio: ProjectFile['audio'] = null;
  if (s.audio) {
    const a = s.audio;
    audio = {
      fileName: a.fileName,
      duration: a.duration,
      file: add(`audio/voiceover.${ext(a.fileName, 'mp3')}`, `audio:${a.url}`, () =>
        fetch(a.url).then((r) => r.blob()),
      ),
    };
  }

  let music: ProjectFile['music'] = null;
  if (s.music) {
    const m = s.music;
    music = {
      fileName: m.fileName,
      duration: m.duration,
      file: add(`audio/music.${ext(m.fileName, 'mp3')}`, `music:${m.url}`, () =>
        fetch(m.url).then((r) => r.blob()),
      ),
    };
  }

  const userFonts: ProjectFile['userFonts'] = [];
  for (const f of s.userFonts) {
    const data = userFontData.get(f.family);
    if (!data) continue;
    userFonts.push({
      ...f,
      file: add(
        `fonts/${clean(f.fileName)}`,
        `font:${f.family}:${data.byteLength}`,
        async () => new Blob([data]),
      ),
    });
  }

  const project: ProjectFile = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    name: s.projectName,
    savedAt: new Date().toISOString(),
    seed: s.seed,
    settings: s.settings,
    script,
    beats: s.beats,
    acts: s.acts,
    styleBlock: s.styleBlock,
    pins: s.pins,
    regionOrder: s.regionOrder,
    actColours: s.actColours,
    timingMode: s.timingMode,
    logo,
    images,
    imageReport: s.imageReport,
    timing,
    audio,
    music,
    customStyles: s.customStyles,
    userFonts,
    view: {
      step: s.step,
      t: s.t,
      showPath: s.showPath,
      showSafeArea: s.showSafeArea,
      speed: s.speed,
    },
  };
  return { project, blobs };
}

/** A cheap content fingerprint for texts (FNV-1a). */
function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16);
}

/**
 * Restores a project. Files come from `getFile` (the zip or the autosave store); a missing file
 * is reported, not fatal.
 */
export async function restore(
  project: ProjectFile,
  getFile: (path: string) => Promise<Blob | undefined>,
): Promise<string[]> {
  const problems: string[] = [];
  useSaveStatus.set({ restoring: true });
  try {
    await restoreInto(project, getFile, problems);
  } finally {
    useSaveStatus.set({ restoring: false });
  }
  return problems;
}

async function restoreInto(
  project: ProjectFile,
  getFile: (path: string) => Promise<Blob | undefined>,
  problems: string[],
): Promise<void> {
  written.clear();
  const text = async (path?: string) => (path ? (await getFile(path))?.text() : undefined);
  useStudio.getState().setPlaying(false);
  await attachAudio(null);
  await attachMusic(null);
  const prevAudio = st().audio;
  if (prevAudio) URL.revokeObjectURL(prevAudio.url);
  const prevMusic = st().music;
  if (prevMusic) URL.revokeObjectURL(prevMusic.url);
  const prevLogo = st().logo;
  if (prevLogo) URL.revokeObjectURL(prevLogo.previewUrl);
  const library = st().customStyles.filter((c) => !project.customStyles.some((p) => p.id === c.id));

  const scriptText = await text(project.script?.file);
  const timingText = await text(project.timing?.file);
  const script = project.script ? { ...project.script } : null;
  if (script) {
    delete script.file;
    if (scriptText !== undefined) (script as { text?: string }).text = scriptText;
  }
  const timing = project.timing ? { ...project.timing } : null;
  if (timing) {
    delete timing.file;
    if (timingText !== undefined) (timing as { text?: string }).text = timingText;
  }
  const images: ImageRef[] = project.images.map(({ file: _file, ...ref }) => ref);

  useStudio.setState({
    ...initialProject(),
    projectName: project.name,
    seed: project.seed,
    settings: project.settings,
    script,
    beats: project.beats,
    acts: project.acts,
    styleBlock: project.styleBlock,
    pins: project.pins,
    regionOrder: project.regionOrder,
    actColours: project.actColours,
    timingMode: project.timingMode,
    images,
    imageReport: project.imageReport,
    timing,
    customStyles: [...library, ...project.customStyles],
    step: (project.view?.step as StepId | undefined) ?? 'script',
    showPath: project.view?.showPath ?? true,
    showSafeArea: project.view?.showSafeArea ?? false,
    speed: project.view?.speed ?? 1,
  });

  // Fonts first, so the first frames draw with them.
  for (const f of project.userFonts) {
    const blob = await getFile(f.file);
    if (!blob) problems.push(`The font ${f.fileName} is missing.`);
    else
      await addUserFont(new File([blob], f.fileName)).catch(() =>
        problems.push(`The font ${f.fileName} couldn't be loaded.`),
      );
  }

  if (project.logo) {
    const blob = await getFile(project.logo.file);
    if (!blob) problems.push('The logo file is missing.');
    else {
      try {
        const loaded = await loadLogoBlob(blob, project.logo.name);
        const logo: NonNullable<ReturnType<typeof st>['logo']> = {
          name: project.logo.name,
          image: loaded.image,
          previewUrl: loaded.previewUrl,
        };
        if (project.logo.backgroundHex) logo.backgroundHex = project.logo.backgroundHex;
        useStudio.setState({ logo });
      } catch (e) {
        problems.push(e instanceof LogoLoadError ? e.message : 'The logo couldn’t be read.');
      }
    }
  }

  await Promise.all(
    project.images.map(async (img) => {
      const blob = await getFile(img.file);
      if (!blob) {
        problems.push(`The image ${img.fileName} is missing.`);
        return;
      }
      const file = new File([blob], img.fileName, { lastModified: img.lastModified });
      try {
        const d = await decodeImage(file);
        storeImage(img.id, file, d.asset);
      } catch {
        problems.push(`The image ${img.fileName} couldn’t be read.`);
      }
    }),
  );
  useStudio.setState({ assetsVersion: st().assetsVersion + 1 });

  if (project.audio) {
    const blob = await getFile(project.audio.file);
    if (!blob) problems.push('The voiceover file is missing.');
    else {
      const url = URL.createObjectURL(blob);
      try {
        const duration = await attachAudio(url);
        useStudio.setState({ audio: { fileName: project.audio.fileName, url, duration } });
      } catch {
        URL.revokeObjectURL(url);
        problems.push('The voiceover couldn’t be played in this browser.');
      }
    }
  }

  if (project.music) {
    const blob = await getFile(project.music.file);
    if (!blob) problems.push('The music file is missing.');
    else {
      const url = URL.createObjectURL(blob);
      try {
        const duration = await attachMusic(url);
        useStudio.setState({ music: { fileName: project.music.fileName, url, duration } });
      } catch {
        URL.revokeObjectURL(url);
        problems.push('The music couldn’t be played in this browser.');
      }
    }
  }

  const t = project.view?.t ?? 0;
  if (t > 0) seekWhenReady(t);
}

/** Seeks once the derived timeline exists (after a restore, layout and path are recomputed). */
function seekWhenReady(t: number) {
  if (live.result?.derived) return jumpTo(t);
  const off = onLive(() => {
    if (!live.result?.derived) return;
    off();
    jumpTo(t);
  });
}

// ---------------------------------------------------------------- save, open, new

const slug = (name: string) =>
  name
    .trim()
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'project';

export async function saveProjectFile(): Promise<{ fileName: string; bytes: number }> {
  const { project, blobs } = await snapshot();
  const entries: Record<string, Uint8Array> = {
    'project.json': strToU8(JSON.stringify(project, null, 1)),
  };
  for (const b of blobs) entries[b.path] = new Uint8Array(await (await b.get()).arrayBuffer());
  // Media is already compressed; store it as is and compress only text.
  const zip = zipSync(entries, { level: 6, mem: 8 });
  const fileName = `${slug(project.name)}.hindsight`;
  download(fileName, new Blob([zip as BlobPart], { type: 'application/zip' }));
  return { fileName, bytes: zip.length };
}

export async function openProjectFile(file: Blob): Promise<string[]> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new ProjectFileError("That file isn't a Hindsight project (.hindsight).");
  }
  const json = entries['project.json'];
  if (!json)
    throw new ProjectFileError("That file isn't a Hindsight project: it has no project.json.");
  const project = parseProjectJson(strFromU8(json));
  const problems = await restore(project, async (path) => {
    const bytes = entries[path];
    return bytes ? new Blob([bytes as BlobPart]) : undefined;
  });
  await autosaveNow();
  return problems;
}

export async function newProject(): Promise<void> {
  // Let a running autosave finish first: clearing the store under it can throw NotFoundError.
  if (saving) await saving.catch(() => undefined);
  await attachAudio(null);
  await attachMusic(null);
  const cur = st();
  const library = cur.customStyles;
  // Reset the project before anything that can fail, so a failure never leaves the old
  // project in place with its files already revoked (which breaks Save later).
  written.clear();
  useStudio.setState({ ...initialProject(), customStyles: library });
  if (cur.audio) URL.revokeObjectURL(cur.audio.url);
  if (cur.music) URL.revokeObjectURL(cur.music.url);
  if (cur.logo) URL.revokeObjectURL(cur.logo.previewUrl);
  try {
    await clearAutosave();
  } catch {
    // Stale autosave files are harmless: the next autosave drops files the project no longer uses.
  }
}

// ---------------------------------------------------------------- autosave

export const useSaveStatus = (() => {
  // A tiny store of its own, so the header can show when the project was last saved.
  let state: { savedAt: number | null; error: string | null; restoring: boolean } = {
    savedAt: null,
    error: null,
    restoring: false,
  };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<typeof state>) {
      state = { ...state, ...patch };
      for (const l of listeners) l();
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
})();

/** Binary files already in the autosave store: path → identity. */
const written = new Map<string, string>();
let saving: Promise<void> | null = null;
let again = false;

export async function autosaveNow(): Promise<void> {
  if (saving) {
    again = true;
    return saving;
  }
  saving = (async () => {
    try {
      const fs = await fileStore();
      const { project, blobs } = await snapshot();
      for (const b of blobs) {
        if (written.get(b.path) === b.identity) continue;
        await fs.put(b.path, await b.get());
        written.set(b.path, b.identity);
      }
      await writeProjectJson(JSON.stringify(project));
      // Drop files the project no longer references.
      const keep = new Set(blobs.map((b) => b.path));
      for (const k of await fs.keys())
        if (!keep.has(k)) {
          await fs.remove(k);
          written.delete(k);
        }
      useSaveStatus.set({ savedAt: Date.now(), error: null });
    } catch (e) {
      useSaveStatus.set({
        error: `Autosave failed: ${e instanceof Error ? e.message : String(e)}. Use Save to keep a copy.`,
      });
    } finally {
      saving = null;
    }
    if (again) {
      again = false;
      await autosaveNow();
    }
  })();
  return saving;
}

/** Keys of the state that don't need a save on their own (playback and transient UI). */
const TRANSIENT = new Set(['t', 'playing', 'notice', 'logoBusy', 'logoError', 'assetsVersion']);

/** Saves 1 s after the last change (SPEC §15). Call once at start-up, after any restore. */
export function startAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const unsub = useStudio.subscribe((s, prev) => {
    if (useSaveStatus.get().restoring || s.playing) return;
    const changed = (Object.keys(s) as Array<keyof typeof s>).some(
      (k) => typeof s[k] !== 'function' && s[k] !== prev[k] && !TRANSIENT.has(k as string),
    );
    const stopped = prev.playing && !s.playing;
    if (!changed && !stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void autosaveNow(), 1000);
  });
  return () => {
    unsub();
    if (timer) clearTimeout(timer);
  };
}

/** Restores the autosave, if there is one. Resolves with problems to show (empty when none). */
export async function restoreAutosave(): Promise<string[] | null> {
  let json: string | undefined;
  try {
    json = await readProjectJson();
  } catch {
    return null;
  }
  if (!json) return null;
  useSaveStatus.set({ restoring: true });
  try {
    const project = parseProjectJson(json);
    const fs = await fileStore();
    const problems = await restore(project, (path) => fs.get(path));
    // Everything restored is already stored.
    const { blobs } = await snapshot();
    for (const b of blobs) written.set(b.path, b.identity);
    useSaveStatus.set({ savedAt: Date.now() });
    return problems;
  } catch (e) {
    return [
      e instanceof ProjectFileError
        ? `The autosaved project couldn't be restored: ${e.message}`
        : `The autosaved project couldn't be restored.`,
    ];
  } finally {
    useSaveStatus.set({ restoring: false });
  }
}
