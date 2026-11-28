/**
 * Subtitle styles (SPEC §12.2–12.3): picking a preset per aspect, editing (which turns a preset
 * into "Custom (based on X)"), naming, deleting, JSON export and import, and fonts. Custom styles
 * are saved in this browser so they survive a reload; they also export as JSON.
 */
import {
  type Aspect,
  findStyle,
  getPreset,
  parseStyleJson,
  PRESETS,
  type SubtitleStyle,
} from '@hindsight/core';
import { useStudio } from './store.ts';

const st = () => useStudio.getState();
const KEY = 'hindsight.subtitleStyles.v1';

export function activeStyleIdFor(aspect: Aspect): string {
  const s = st().settings.subtitles;
  return aspect === '9:16' ? s.style9x16 : s.style16x9;
}

export function activeStyle(aspect: Aspect): SubtitleStyle {
  return (
    findStyle(activeStyleIdFor(aspect), st().customStyles) ??
    (getPreset('clean-pill') as SubtitleStyle)
  );
}

export function selectStyle(aspect: Aspect, id: string): void {
  st().setSettings({ subtitles: aspect === '9:16' ? { style9x16: id } : { style16x9: id } });
}

export const isPreset = (id: string) => PRESETS.some((p) => p.id === id);

function uniqueId(base: string, taken: Set<string>): string {
  let n = 1;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Applies a change to the active style; a preset becomes a new custom style first. */
export function editStyle(aspect: Aspect, patch: Partial<SubtitleStyle>): void {
  const cur = st();
  const style = activeStyle(aspect);
  if (!cur.customStyles.some((c) => c.id === style.id)) {
    const taken = new Set([...PRESETS.map((p) => p.id), ...cur.customStyles.map((c) => c.id)]);
    const custom: SubtitleStyle = {
      ...structuredClone(style),
      ...patch,
      id: uniqueId('custom', taken),
      name: `Custom (based on ${style.name})`,
      basedOn: style.id,
    };
    delete custom.best;
    useStudio.setState({ customStyles: [...cur.customStyles, custom] });
    selectStyle(aspect, custom.id);
  } else {
    useStudio.setState({
      customStyles: cur.customStyles.map((c) => (c.id === style.id ? { ...c, ...patch } : c)),
    });
  }
}

export function renameStyle(id: string, name: string): void {
  useStudio.setState({
    customStyles: st().customStyles.map((c) => (c.id === id ? { ...c, name } : c)),
  });
}

export function deleteStyle(id: string): void {
  const cur = st();
  const style = cur.customStyles.find((c) => c.id === id);
  useStudio.setState({ customStyles: cur.customStyles.filter((c) => c.id !== id) });
  for (const aspect of ['16:9', '9:16'] as const) {
    if (activeStyleIdFor(aspect) !== id) continue;
    const fallback = aspect === '9:16' ? 'pop-words' : 'clean-pill';
    selectStyle(aspect, style?.basedOn && isPreset(style.basedOn) ? style.basedOn : fallback);
  }
}

export const styleJson = (style: SubtitleStyle) => JSON.stringify(style, null, 2) + '\n';

/** Imports styles from JSON; ids that clash with presets or existing styles get a new id. */
export function importStyles(text: string): SubtitleStyle[] {
  const styles = parseStyleJson(text);
  const cur = st();
  const taken = new Set([...PRESETS.map((p) => p.id), ...cur.customStyles.map((c) => c.id)]);
  const added = styles.map((s) => {
    const id = taken.has(s.id) ? uniqueId('custom', taken) : s.id;
    taken.add(id);
    return { ...s, id };
  });
  useStudio.setState({ customStyles: [...cur.customStyles, ...added] });
  return added;
}

/** Loads saved styles and keeps saving them. Call once at start-up. */
export function persistStyles(): () => void {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) useStudio.setState({ customStyles: parseStyleJson(saved) });
  } catch {
    // A damaged entry is ignored; it is overwritten on the next change.
  }
  return useStudio.subscribe((s, prev) => {
    if (s.customStyles === prev.customStyles) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(s.customStyles));
    } catch {
      // Storage full or disabled: styles still work for this session and can be exported.
    }
  });
}

/** The bundled fonts (SPEC §12.4) and the weights shipped for each. */
export const BUNDLED_FONTS: Array<{ family: string; weights: number[] }> = [
  { family: 'DM Sans', weights: [400, 500, 600, 700] },
  { family: 'Inter', weights: [400, 500, 600, 700, 800] },
  { family: 'Montserrat', weights: [400, 600, 700, 800, 900] },
  { family: 'Bebas Neue', weights: [400] },
  { family: 'Archivo Black', weights: [400] },
  { family: 'Lora', weights: [400, 600, 700] },
  { family: 'IBM Plex Mono', weights: [400, 500, 600] },
];

/** User font files by family, so the export worker can load them too. */
export const userFontData = new Map<string, ArrayBuffer>();

/** Registers a user font file (TTF, OTF, WOFF2). The family name comes from the file name. */
export async function addUserFont(file: File): Promise<string> {
  if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('Use a TTF, OTF or WOFF2 file.');
  const family = file.name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  const data = await file.arrayBuffer();
  userFontData.set(family, data.slice(0));
  const face = new FontFace(family, data);
  await face.load();
  document.fonts.add(face);
  const cur = st();
  if (!cur.userFonts.some((f) => f.family === family))
    useStudio.setState({ userFonts: [...cur.userFonts, { family, fileName: file.name }] });
  return family;
}

/** Loads the faces a style uses before drawing with them, then redraws. */
export async function ensureStyleFonts(style: SubtitleStyle): Promise<void> {
  const faces = [`${style.weight} 32px "${style.font}"`];
  if (style.showLabel) faces.push(`600 32px "${style.labelFont ?? 'IBM Plex Mono'}"`);
  const root = document.documentElement;
  root.dataset.stylefonts = 'loading';
  await Promise.all(faces.map((f) => document.fonts.load(f).catch(() => [])));
  root.dataset.stylefonts = 'ready';
  useStudio.setState({ assetsVersion: st().assetsVersion + 1 });
}
