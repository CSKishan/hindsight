/**
 * Plans the camera path for a project, for either act source (SPEC §8.11, §8.12):
 *  - logoColours: one act per colour region (clockwise from 12 o'clock, or a user order); beats
 *    are dealt to regions by tile count, and each act's path stays inside its region.
 *  - script: one global path over all tiles, cut into segments sized by the script's acts; each
 *    act takes its segment's majority tile colour.
 */
import { actsFromColours, colourRegions, cutIntoActs, reorderRegions } from '../layout/acts.ts';
import type { Act, Beat, LayoutResult, PaletteEntry, Pin } from '../schema.ts';
import type { Settings } from '../settings.ts';
import { moveUnit } from '../layout/fit.ts';
import { type PlanResult, planPath } from './plan.ts';

export interface ProjectPathInput {
  layout: Pick<LayoutResult, 'tiles' | 'bounds' | 'pitchX'> & Partial<Pick<LayoutResult, 'pitchY'>>;
  palette: PaletteEntry[];
  beats: Beat[];
  scriptActs: Act[];
  settings: Settings;
  seed: number;
  pins?: Pin[];
  /** Logo-colour mode: colour ids in the user's act order. */
  regionOrder?: string[];
  /** Per-act start tile chosen by the user, by act index. */
  startTiles?: Array<number | undefined>;
  /** Script mode: act colours the user picked (act id → hex); others take the majority tile colour. */
  actColours?: Record<string, string>;
}

export interface ProjectPath {
  plan: PlanResult;
  /** The acts in effect (regions, or the script's acts with segment colours). */
  acts: Act[];
  /** Beats with `actId` pointing into `acts`. */
  beats: Beat[];
  source: Settings['acts']['source'];
}

export function planProjectPath(input: ProjectPathInput): ProjectPath {
  const { layout, palette, beats, scriptActs, settings, seed } = input;
  const base = {
    tiles: layout.tiles,
    pitchX: moveUnit(layout),
    beatIds: beats.map((b) => b.id),
    seed,
    settings: settings.path,
  };
  const pins = input.pins ?? [];

  if (settings.acts.source === 'logoColours') {
    let regions = colourRegions(layout, palette);
    if (input.regionOrder) regions = reorderRegions(regions, input.regionOrder);
    const dealt = actsFromColours(beats, regions);
    const plan = planPath({
      ...base,
      pins,
      acts: regions.map((r, i) => {
        const a = { id: (dealt.acts[i] as Act).id, size: r.tileIds.length, tileIds: r.tileIds } as {
          id: string;
          size: number;
          tileIds: number[];
          startTileId?: number;
        };
        const start = input.startTiles?.[i];
        if (start !== undefined) a.startTileId = start;
        return a;
      }),
    });
    return { plan, acts: dealt.acts, beats: dealt.beats, source: 'logoColours' };
  }

  const sizes = scriptActs.map((a) => ({
    id: a.id,
    size: beats.filter((b) => b.actId === a.id).length,
  }));
  const first = input.startTiles?.[0];
  const plan = planPath({
    ...base,
    pins,
    acts: sizes.map((s, i) => (i === 0 && first !== undefined ? { ...s, startTileId: first } : s)),
  });
  const segs = cutIntoActs(plan.order, layout.tiles, scriptActs, beats);
  const colour = new Map(palette.map((p) => [p.id, p.hex]));
  const acts = scriptActs.map((a, i) => ({
    ...a,
    colourHex: input.actColours?.[a.id] ?? colour.get(segs[i]?.colourId ?? '') ?? a.colourHex,
  }));
  return { plan, acts, beats, source: 'script' };
}
