/** Lookups derived once per `Derived` object and cached (renderFrame runs every frame). */
import type { Act, Beat, PaletteEntry, SubtitleCue, Tile } from '@hindsight/core';
import type { Derived, RenderProject } from './types.ts';

export interface SceneTile {
  tile: Tile;
  /** Path position (= beat index in `derived.beats`). */
  k: number;
  beat: Beat;
  actIndex: number;
  actColour: string;
  /** Colour the tile takes on at the reveal (logo colour or act colour). */
  washColour: string;
}

export interface Scene {
  tiles: SceneTile[];
  byTileId: Map<number, SceneTile>;
  /** Act index per path position. */
  actOf: number[];
  /** Path position of each act's first beat. */
  actStarts: number[];
  /** First cue index of each beat id (the label chip shows on a beat's first cue only). */
  firstCueOfBeat: Map<string, number>;
  tileW: number;
}

const cache = new WeakMap<Derived, Map<string, Scene>>();

export function sceneFor(project: RenderProject, derived: Derived): Scene {
  const key = `${project.settings.reveal.washSource}|${paletteKey(project.palette)}`;
  let byKey = cache.get(derived);
  if (!byKey) {
    byKey = new Map();
    cache.set(derived, byKey);
  }
  const hit = byKey.get(key);
  if (hit) return hit;
  const scene = buildScene(project, derived);
  byKey.set(key, scene);
  return scene;
}

const paletteKey = (p: PaletteEntry[]) => p.map((e) => `${e.id}${e.hex}`).join(',');

function buildScene(project: RenderProject, derived: Derived): Scene {
  const { layout, path, beats, acts } = derived;
  const tileById = new Map(layout.tiles.map((t) => [t.id, t]));
  const actIndex = new Map(acts.map((a, i) => [a.id, i]));
  const logoColour = new Map(project.palette.map((p) => [p.id, p.hex]));
  const useAct = project.settings.reveal.washSource === 'act';
  const tiles: SceneTile[] = [];
  const actOf: number[] = [];
  const actStarts: number[] = [];
  path.order.forEach((id, k) => {
    const tile = tileById.get(id);
    const beat = beats[k];
    if (!tile || !beat) return;
    const ai = actIndex.get(beat.actId) ?? 0;
    actOf[k] = ai;
    if (k === 0 || ai !== actOf[k - 1]) actStarts.push(k);
    const actColour = (acts[ai] as Act | undefined)?.colourHex ?? '#9aa2af';
    tiles.push({
      tile,
      k,
      beat,
      actIndex: ai,
      actColour,
      washColour: useAct ? actColour : (logoColour.get(tile.colourId) ?? actColour),
    });
  });
  const firstCueOfBeat = new Map<string, number>();
  derived.cues.forEach((c: SubtitleCue, i) => {
    if (!firstCueOfBeat.has(c.beatId)) firstCueOfBeat.set(c.beatId, i);
  });
  return {
    tiles,
    byTileId: new Map(tiles.map((t) => [t.tile.id, t])),
    actOf,
    actStarts,
    firstCueOfBeat,
    tileW: layout.tiles[0]?.w ?? 1,
  };
}

/** Index of the cue showing at t, or -1 (cues are sorted and don't overlap). */
export function cueAt(cues: SubtitleCue[], t: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((cues[mid] as SubtitleCue).start <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found < 0) return -1;
  return t < (cues[found] as SubtitleCue).end ? found : -1;
}
