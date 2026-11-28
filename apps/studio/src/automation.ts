/**
 * Automation API for the MCP server (docs/mcp.md). With `?automation=1` the Studio exposes
 * `window.__hindsightApi`: the same actions as its buttons, callable with plain data. Files arrive
 * through a hidden file input that the MCP bridge fills (Playwright `setInputFiles`), so large
 * images and audio never pass through JSON. Nothing here runs unless that URL flag is set.
 */
import {
  applyCameraPreset,
  type CameraPresetId,
  cameraPresetOf,
  checkScenes,
  durationBand,
  beatSeconds,
  findStyle,
  IMAGE_STYLES,
  PRESETS,
  type SubtitleStyle,
  tileAspect,
  toAss,
  toSrt,
  toVtt,
  VERSION,
} from '@hindsight/core';
import { renderFrame } from '@hindsight/render';
import { loadDemoScript, loadLogoFile, loadSampleShape } from './actions.ts';
import { hasImage, imageAssets } from './assets.ts';
import {
  applyPendingReimport,
  beatSheetCsv,
  choosePlaceholders,
  loadBeatSheetText,
  loadScriptText,
  merge,
  setBeatField,
  split,
  ttsText,
} from './beats-actions.ts';
import { exportRange, exportSize, startExport, useExport } from './export/run.ts';
import { slotMapPng } from './export/slotmap.ts';
import { assignImage, importImages, mappingCsv, sendToTray, shiftFrom } from './image-actions.ts';
import { revealTime } from './jumps.ts';
import { live } from './live.ts';
import { jumpTo } from './player.ts';
import { newProject, openProjectFile, saveProjectFile } from './persist/project.ts';
import { mergeSettings, type SettingsPatch, useStudio } from './store.ts';
import { activeStyle, addUserFont, editStyle, importStyles, selectStyle } from './styles.ts';
import { thumbnailPng } from './export/thumbnail.ts';
import { applyProfileText, currentProfileJson } from './profile-actions.ts';
import { currentStyle, promptFiles } from './prompt-files.ts';
import { clearMusic, loadAudio, loadMusic, loadTimingFile } from './timing-actions.ts';

export const AUTOMATION_INPUT_ID = 'automation-files';

const st = () => useStudio.getState();
const frames = (n = 2) =>
  new Promise<void>((r) => {
    const step = (k: number) => (k <= 0 ? r() : requestAnimationFrame(() => step(k - 1)));
    step(n);
  });

/** Waits until React has re-derived the project and every image and font is ready. */
async function settle(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < 200; i++) {
    await frames(2);
    const s = st();
    const imagesReady = s.images.every((img) => hasImage(img.id));
    const fontsReady = document.documentElement.dataset.stylefonts !== 'loading';
    if (!s.logoBusy && imagesReady && fontsReady) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

function inputFiles(): File[] {
  const el = document.getElementById(AUTOMATION_INPUT_ID) as HTMLInputElement | null;
  return el?.files ? [...el.files] : [];
}

const beatByRef = (ref: string | number) => {
  const r = String(ref).trim();
  return st().beats.find((b) => b.id === r || b.number === r);
};

const b64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** A compact description of the project, for Claude to reason about. */
function summary() {
  const s = st();
  const r = live.result;
  const d = r?.derived;
  const align = r?.align?.ok ? r.align.value : null;
  const layout = r?.layout?.ok ? r.layout.value : null;
  const path = r?.path?.ok ? r.path.value : null;
  const timed = r?.timed ?? s.beats;
  const warnings = timed.filter((b) => {
    const band = durationBand(beatSeconds(b), s.settings.beats);
    return band === 'flash' || band === 'hold';
  }).length;
  const assigned = s.images.filter((i) => i.beatId).length;
  return {
    studioVersion: VERSION,
    name: s.projectName,
    script: s.script
      ? { name: s.script.name, kind: s.script.kind, title: s.script.title ?? null }
      : null,
    beats: s.beats.length,
    acts: (d?.acts ?? s.acts).map((a) => ({
      name: a.name,
      colour: a.colourHex,
      beats: (d?.beats ?? s.beats).filter((b) => b.actId === a.id).length,
    })),
    durationWarnings: warnings,
    pendingScriptChanges: s.reimport ? s.reimport.plan.message : null,
    styleBlock: s.styleBlock
      ? `${s.styleBlock.slice(0, 80)}${s.styleBlock.length > 80 ? '…' : ''}`
      : null,
    beatsWithoutScene: r?.prompts.filter((p) => p.warning).length ?? 0,
    sceneCheck: (() => {
      const c = checkScenes(s.beats);
      return { ok: c.ok, errors: c.errors, warnings: c.warnings, meanWords: c.meanWords };
    })(),
    logo: s.logo
      ? {
          name: s.logo.name,
          colours: r?.analysis?.ok ? r.analysis.value.palette.entries.map((p) => p.hex) : [],
        }
      : null,
    images: { total: s.images.length, onBeats: assigned, gaps: s.beats.length - assigned },
    timing: s.timing
      ? {
          file: s.timing.fileName,
          matchRate: align ? Math.round(align.matchRate * 1000) / 10 : null,
          unmatchedPassages: align?.unmatched.length ?? 0,
        }
      : null,
    voiceover: s.audio
      ? { file: s.audio.fileName, seconds: Math.round(s.audio.duration * 10) / 10 }
      : null,
    music: s.music
      ? { file: s.music.fileName, seconds: Math.round(s.music.duration * 10) / 10 }
      : null,
    sound: {
      ...s.settings.audio,
      exported: [
        s.audio && s.settings.audio.includeVoice ? 'voiceover' : null,
        s.music && s.settings.audio.includeMusic ? 'music' : null,
      ].filter(Boolean),
    },
    imageStyle: currentStyle().style?.id ?? 'custom',
    revealShape: s.settings.reveal.shape,
    wordmark: s.settings.reveal.wordmarkText,
    layout: layout
      ? {
          tiles: layout.tiles.length,
          legibility: Math.round(layout.iou * 100) / 100,
          warnings: layout.warnings.map((w) => w.message),
          revealTilePx: Math.round(layout.revealTilePx),
        }
      : null,
    path: path
      ? {
          meanMoveTiles: Math.round(path.plan.quality.meanMovePitch * 100) / 100,
          longMoves: path.plan.quality.longMoves,
          rejectedPins: path.plan.rejectedPins.map((p) => p.message),
        }
      : null,
    video: d
      ? {
          seconds: Math.round(d.timeline.duration * 100) / 100,
          pullBackStarts: Math.round(d.timeline.pullStart * 100) / 100,
          revealAt: Math.round(revealTime(d.timeline) * 100) / 100,
          notes: d.timeline.issues.slice(0, 10).map((i) => i.message),
        }
      : null,
    subtitles: {
      enabled: s.settings.subtitles.enabled,
      style16x9: activeStyle('16:9').name,
      style9x16: activeStyle('9:16').name,
      cues: r?.cues.length ?? 0,
    },
    export: s.settings.export,
    cameraPreset: cameraPresetOf(s.settings),
    error: r?.error ?? null,
  };
}

async function exportVideo(opts: {
  aspect?: '16:9' | '9:16';
  resolution?: '720p' | '1080p' | '1440p' | '2160p';
  fps?: 24 | 25 | 30 | 60;
  bitrate?: number;
  start?: number;
  end?: number;
  burnSubtitles?: boolean;
}) {
  const patch: SettingsPatch['export'] = {};
  if (opts.aspect) patch.aspect = opts.aspect;
  if (opts.resolution) patch.resolution = opts.resolution;
  if (opts.fps) patch.fps = opts.fps;
  if (opts.bitrate) patch.bitrate = opts.bitrate;
  if (opts.burnSubtitles !== undefined) patch.burnSubtitles = opts.burnSubtitles;
  patch.range =
    opts.start !== undefined || opts.end !== undefined
      ? { start: opts.start ?? 0, end: opts.end ?? Number.MAX_SAFE_INTEGER }
      : 'full';
  const before = tileAspect(st().settings);
  st().setSettings({ export: patch });
  const after = tileAspect(st().settings);
  // The tiles follow the video format, so rendering at another aspect lays the board out again.
  const notice =
    before !== after
      ? `The tiles changed from ${before} to ${after} for this video, so it uses a different layout and camera path from the ${before} preview, and images that are not ${after} are cropped.`
      : null;
  await settle();
  if (!live.result?.derived) throw new Error(live.result?.error ?? 'Add beats and a logo first.');
  const range = exportRange();
  await startExport({ toDisk: false });
  for (;;) {
    const s = useExport.getState().status;
    if (s.state === 'done')
      return {
        fileName: s.fileName,
        bytes: s.bytes,
        frames: s.frames,
        seconds: s.seconds,
        sound: s.audio,
        range,
        ...(notice ? { notice } : {}),
      };
    if (s.state === 'error') throw new Error(s.message);
    if (s.state === 'idle') throw new Error('The export was cancelled.');
    await new Promise((r) => setTimeout(r, 100));
  }
}

export const api = {
  version: VERSION,
  settle,
  summary: async () => {
    await settle();
    return summary();
  },

  newProject: async (name?: string) => {
    await newProject();
    if (name) useStudio.setState({ projectName: name });
    await settle();
    return summary();
  },
  setName: (name: string) => useStudio.setState({ projectName: name }),

  /** Files from the hidden input: 'script' | 'logo' | 'images' | 'timing' | 'audio' | 'music' | 'profile' | 'project' | 'style' | 'font' | 'styleBlock'. */
  useFiles: async (kind: string, opts: Record<string, unknown> = {}) => {
    const files = inputFiles();
    if (!files.length) throw new Error('No files were provided.');
    const first = files[0] as File;
    let result: unknown;
    switch (kind) {
      case 'script': {
        const text = await first.text();
        const out = /\.csv$/i.test(first.name)
          ? loadBeatSheetText(first.name, text)
          : loadScriptText(first.name, text);
        if (opts.applyChanges && st().reimport) applyPendingReimport();
        result = out;
        break;
      }
      case 'styleBlock':
        useStudio.setState({ styleBlock: (await first.text()).trim() });
        result = { ok: true };
        break;
      case 'logo':
        result = { ok: await loadLogoFile(first), error: st().logoError };
        break;
      case 'images': {
        const o: Parameters<typeof importImages>[1] = {
          mode: (opts.mode as Parameters<typeof importImages>[1]['mode']) ?? 'auto',
        };
        if (typeof opts.startAt === 'string' && opts.startAt) o.startAt = opts.startAt;
        result = { message: await importImages(files, o) };
        break;
      }
      case 'timing':
        result = { error: loadTimingFile(first.name, await first.text()) };
        break;
      case 'audio':
        result = { error: await loadAudio(first) };
        break;
      case 'music':
        result = { error: await loadMusic(first) };
        break;
      case 'profile':
        result = { message: applyProfileText(await first.text()) };
        break;
      case 'project':
        result = { problems: await openProjectFile(first) };
        break;
      case 'style': {
        const added = importStyles(await first.text());
        result = { added: added.map((s) => ({ id: s.id, name: s.name })) };
        break;
      }
      case 'font':
        result = { family: await addUserFont(first) };
        break;
      default:
        throw new Error(`Unknown file kind "${kind}".`);
    }
    await settle();
    return { result, summary: summary() };
  },

  loadDemoScript: async () => {
    loadDemoScript();
    await settle();
    return summary();
  },
  usePlaceholders: async (count: number, acts: number) => {
    choosePlaceholders(count, acts);
    await settle();
    return summary();
  },
  setScriptText: async (text: string, name = 'script.md', applyChanges = true) => {
    const out = loadScriptText(name, text);
    if (applyChanges && st().reimport) applyPendingReimport();
    await settle();
    return { result: out, summary: summary() };
  },
  applyScriptChanges: async () => {
    applyPendingReimport();
    await settle();
    return summary();
  },

  beats: async () => {
    await settle();
    const s = st();
    const timed = live.result?.timed ?? s.beats;
    const images = new Map(s.images.filter((i) => i.beatId).map((i) => [i.beatId as string, i]));
    const acts = new Map(s.acts.map((a) => [a.id, a.name]));
    const prompts = new Map((live.result?.prompts ?? []).map((p) => [p.beatId, p]));
    return timed.map((b) => {
      const secs = beatSeconds(b);
      return {
        id: b.id,
        number: b.number,
        act: acts.get(b.actId) ?? '',
        text: b.text,
        label: b.label ?? null,
        seconds: Math.round(secs * 100) / 100,
        timed: b.start !== undefined && !!s.timing,
        band: durationBand(secs, s.settings.beats),
        scene: b.scene ?? null,
        promptOverride: b.prompt ?? null,
        prompt: prompts.get(b.id)?.prompt ?? '',
        image: images.get(b.id)?.fileName ?? null,
      };
    });
  },
  editBeats: async (edits: {
    split?: Array<string | number>;
    merge?: Array<string | number>;
    scenes?: Array<{ beat: string | number; scene: string }>;
    prompts?: Array<{ beat: string | number; prompt: string }>;
  }) => {
    const problems: string[] = [];
    for (const e of edits.scenes ?? []) {
      const b = beatByRef(e.beat);
      if (b) setBeatField(b.id, 'scene', e.scene);
      else problems.push(`No beat ${e.beat}.`);
    }
    for (const e of edits.prompts ?? []) {
      const b = beatByRef(e.beat);
      if (b) setBeatField(b.id, 'prompt', e.prompt);
      else problems.push(`No beat ${e.beat}.`);
    }
    // Resolve ids first: splitting renumbers later beats.
    const splitIds = (edits.split ?? []).map((r) => beatByRef(r)?.id ?? `?${r}`);
    const mergeIds = (edits.merge ?? []).map((r) => beatByRef(r)?.id ?? `?${r}`);
    for (const id of splitIds) {
      if (id.startsWith('?')) problems.push(`No beat ${id.slice(1)}.`);
      else {
        const err = split(id);
        if (err) problems.push(err);
      }
    }
    for (const id of mergeIds) {
      if (id.startsWith('?')) problems.push(`No beat ${id.slice(1)}.`);
      else {
        const err = merge(id);
        if (err) problems.push(err);
      }
    }
    await settle();
    return { problems, summary: summary() };
  },
  setStyleBlock: async (text: string) => {
    useStudio.setState({ styleBlock: text.trim() });
    await settle();
    return summary();
  },
  setTemplate: (template: string) => st().setSettings({ prompts: { template } }),
  sceneCheck: (minWords?: number) => checkScenes(st().beats, minWords ? { minWords } : {}),
  imageStyles: () => [
    {
      id: 'custom',
      name: 'Your own style block',
      summary: st().styleBlock ? st().styleBlock.slice(0, 80) : '(empty)',
    },
    ...IMAGE_STYLES.map((s) => ({ id: s.id, name: s.name, summary: s.summary, block: s.block })),
  ],
  setImageStyle: async (id: string) => {
    if (id !== 'custom' && !IMAGE_STYLES.some((s) => s.id === id))
      throw new Error(
        `No image style "${id}". Styles: custom, ${IMAGE_STYLES.map((s) => s.id).join(', ')}.`,
      );
    st().setSettings({ prompts: { imageStyle: id } });
    await settle();
    return summary();
  },
  newSeeds: async () => {
    const salt = (st().settings.prompts.seedSalt + 1) % 4294967296;
    st().setSettings({ prompts: { seedSalt: salt } });
    await settle();
    return { seedSalt: salt };
  },

  profile: (name?: string, description?: string) => currentProfileJson(name, description),
  applyProfile: async (json: string) => {
    const message = applyProfileText(json);
    await settle();
    return { message, summary: summary() };
  },
  clearMusic: async () => {
    clearMusic();
    await settle();
    return summary();
  },

  /** The thumbnail as base64 PNG. */
  thumbnail: async (o: {
    layout?: 'left' | 'right' | 'center';
    title?: string;
    width?: number;
    height?: number;
  }) => {
    await settle();
    const r: Parameters<typeof thumbnailPng>[0] = { layout: o.layout ?? 'left' };
    if (o.title) r.title = o.title;
    if (o.width) r.width = o.width;
    if (o.height) r.height = o.height;
    const png = await thumbnailPng(r);
    if (!png) throw new Error(live.result?.error ?? 'Add beats and a logo first.');
    return b64(png);
  },

  setLogoSample: async (id: string) => {
    const ok = await loadSampleShape(id);
    await settle();
    return { ok, summary: summary() };
  },

  moveImage: async (fileName: string, beat: string | number | null) => {
    const img = st().images.find((i) => i.fileName === fileName);
    if (!img) throw new Error(`No image named ${fileName}.`);
    if (beat === null) sendToTray(img.id);
    else {
      const b = beatByRef(beat);
      if (!b) throw new Error(`No beat ${beat}.`);
      assignImage(img.id, b.id);
    }
    await settle();
    return summary();
  },
  shiftImages: async (fromBeat: string | number, direction: 'right' | 'left') => {
    const b = beatByRef(fromBeat);
    if (!b) throw new Error(`No beat ${fromBeat}.`);
    shiftFrom(st().beats.indexOf(b), direction === 'right' ? 1 : -1);
    await settle();
    return summary();
  },

  updateSettings: async (patch: SettingsPatch) => {
    // Validate before applying, so a bad value leaves the project unchanged.
    mergeSettings(st().settings, patch);
    st().setSettings(patch);
    await settle();
    return summary();
  },
  setTimingMode: async (mode: 'estimate' | 'fixed') => {
    st().setTimingMode(mode);
    await settle();
    return summary();
  },
  cameraPreset: async (id: CameraPresetId) => {
    st().setSettings(applyCameraPreset(st().settings, id));
    await settle();
    return summary();
  },
  setSeed: async (seed?: number) => {
    if (seed === undefined) st().replan();
    else st().setSeed(Math.max(0, Math.floor(seed)));
    await settle();
    return { seed: st().seed, summary: summary() };
  },
  subtitleStyles: () => [
    ...PRESETS.map((p) => ({ id: p.id, name: p.name, best: p.best ?? '', custom: false })),
    ...st().customStyles.map((c) => ({ id: c.id, name: c.name, best: '', custom: true })),
  ],
  selectSubtitleStyle: async (aspect: '16:9' | '9:16', id: string) => {
    if (!findStyle(id, st().customStyles)) throw new Error(`No subtitle style "${id}".`);
    selectStyle(aspect, id);
    await settle();
    return summary();
  },
  editSubtitleStyle: async (aspect: '16:9' | '9:16', patch: Partial<SubtitleStyle>) => {
    editStyle(aspect, patch);
    await settle();
    return { style: activeStyle(aspect), summary: summary() };
  },

  /** renderFrame at a fixed size as base64 PNG; `t` may be 'reveal'. */
  frame: async (t: number | 'reveal' | 'end', width: number, height: number, subtitles = true) => {
    await settle();
    const d = live.result?.derived;
    const p = live.project;
    if (!d || !p) throw new Error(live.result?.error ?? 'Add beats and a logo first.');
    const time =
      t === 'reveal' ? revealTime(d.timeline) : t === 'end' ? d.timeline.duration : Math.max(0, t);
    jumpTo(time);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas.');
    renderFrame(ctx, p, d, { images: imageAssets(st().images) }, time, {
      width,
      height,
      quality: 'final',
      subtitles,
    });
    return { t: time, png: await b64(await canvas.convertToBlob({ type: 'image/png' })) };
  },
  slotMap: async () => {
    await settle();
    const png = await slotMapPng();
    if (!png) throw new Error(live.result?.error ?? 'Add beats and a logo first.');
    return b64(png);
  },
  /** Sizes for an export, without running it. */
  exportPlan: () => {
    const s = st().settings.export;
    return { ...exportSize(s.resolution, s.aspect), range: exportRange(), settings: s };
  },
  exportVideo,
  exportStatus: () => useExport.getState().status,

  /** Text exports. */
  texts: async () => {
    await settle();
    const s = st();
    const r = live.result;
    const cues = r?.cues ?? [];
    const aspect = s.settings.export.aspect;
    const d = r?.derived;
    const actColour = (beatId: string) => {
      const b = (d?.beats ?? s.beats).find((x) => x.id === beatId);
      return (d?.acts ?? s.acts).find((a) => a.id === b?.actId)?.colourHex ?? '#f0b429';
    };
    const pf = s.beats.length ? promptFiles(r?.prompts ?? []) : null;
    return {
      'beats.csv': s.beats.length ? beatSheetCsv() : null,
      'tts.txt': s.beats.length ? ttsText() : null,
      'prompts.jsonl': pf?.jsonl ?? null,
      'prompts.md': pf?.md ?? null,
      'prompts.txt': pf?.txt ?? null,
      'subtitles.srt': cues.length ? toSrt(cues) : null,
      'subtitles.vtt': cues.length ? toVtt(cues, { boldEmphasis: true }) : null,
      'subtitles.ass': cues.length ? toAss(cues, activeStyle(aspect), { aspect, actColour }) : null,
      'mapping.csv': s.images.length ? mappingCsv() : null,
    };
  },
  /** Triggers the .hindsight download (the bridge saves it). */
  saveProject: async () => {
    await settle();
    return saveProjectFile();
  },
};

export type AutomationApi = typeof api;

export function installAutomation(): void {
  (window as unknown as { __hindsightApi: AutomationApi }).__hindsightApi = api;
}
