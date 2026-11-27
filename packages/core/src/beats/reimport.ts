/**
 * Script re-import (SPEC §8.3). Old beats are aligned to new beats with a sequence alignment on
 * normalised text; token Jaccard ≥ 0.6 counts as the same beat ("changed" if the text differs).
 * A second pass pairs leftovers regardless of order, so moved beats keep their ids too.
 */
import type { Act, Beat } from '../schema.ts';
import type { ParsedScript } from '../script/parse.ts';
import type { Settings } from '../settings.ts';
import { jaccard, normaliseText } from '../text/normalise.ts';
import { buildActs, withEstimate } from './build.ts';
import { makeBeatId } from './ids.ts';
import { assignNumbers } from './numbering.ts';

export const SAME_BEAT_MIN = 0.6;

export type DiffStatus = 'same' | 'changed' | 'added';

export interface ReimportPair {
  newIndex: number;
  oldId: string | null;
  status: DiffStatus;
  similarity: number;
}

export interface ReimportPlan {
  pairs: ReimportPair[];
  removed: string[];
  counts: { same: number; changed: number; added: number; removed: number };
  message: string;
}

export function diffScript(oldBeats: Beat[], parsed: ParsedScript): ReimportPlan {
  const oldSets = oldBeats.map((b) => new Set(normaliseText(b.text)));
  const newSets = parsed.beats.map((b) => new Set(normaliseText(b.text)));
  const n = oldBeats.length;
  const m = parsed.beats.length;
  const sim = (i: number, j: number) =>
    oldBeats[i]?.text === parsed.beats[j]?.text
      ? 1
      : jaccard(oldSets[i] as Set<string>, newSets[j] as Set<string>);

  // DP maximising the total similarity of an order-preserving matching.
  const W = m + 1;
  const score = new Float64Array((n + 1) * W);
  const move = new Uint8Array((n + 1) * W); // 0 diag, 1 skip old, 2 skip new
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const s = sim(i - 1, j - 1);
      let best = score[(i - 1) * W + j] as number;
      let mv = 1;
      const left = score[i * W + j - 1] as number;
      if (left > best) {
        best = left;
        mv = 2;
      }
      if (s >= SAME_BEAT_MIN) {
        const diag = (score[(i - 1) * W + j - 1] as number) + s;
        if (diag > best) {
          best = diag;
          mv = 0;
        }
      }
      score[i * W + j] = best;
      move[i * W + j] = mv;
    }
  }
  const newToOld = new Array<number>(m).fill(-1);
  const oldUsed = new Array<boolean>(n).fill(false);
  for (let i = n, j = m; i > 0 && j > 0;) {
    const mv = move[i * W + j];
    if (mv === 0) {
      newToOld[j - 1] = i - 1;
      oldUsed[i - 1] = true;
      i--;
      j--;
    } else if (mv === 1) i--;
    else j--;
  }

  // Second pass: moved beats.
  const candidates: Array<[number, number, number]> = [];
  for (let j = 0; j < m; j++) {
    if (newToOld[j] !== -1) continue;
    for (let i = 0; i < n; i++) {
      if (oldUsed[i]) continue;
      const s = sim(i, j);
      if (s >= SAME_BEAT_MIN) candidates.push([s, i, j]);
    }
  }
  candidates.sort((a, b) => b[0] - a[0] || a[2] - b[2] || a[1] - b[1]);
  for (const [, i, j] of candidates) {
    if (oldUsed[i] || newToOld[j] !== -1) continue;
    newToOld[j] = i;
    oldUsed[i] = true;
  }

  const pairs: ReimportPair[] = newToOld.map((oi, j) => {
    if (oi === -1) return { newIndex: j, oldId: null, status: 'added', similarity: 0 };
    const s = sim(oi, j);
    return {
      newIndex: j,
      oldId: (oldBeats[oi] as Beat).id,
      status: (oldBeats[oi] as Beat).text === parsed.beats[j]?.text ? 'same' : 'changed',
      similarity: s,
    };
  });
  const removed = oldBeats.filter((_, i) => !oldUsed[i]).map((b) => b.id);
  const counts = {
    same: pairs.filter((p) => p.status === 'same').length,
    changed: pairs.filter((p) => p.status === 'changed').length,
    added: pairs.filter((p) => p.status === 'added').length,
    removed: removed.length,
  };
  const message = `${counts.changed} changed, ${counts.added} added, ${counts.removed} removed. Images stay with changed beats.`;
  return { pairs, removed, counts, message };
}

/**
 * Applies a plan: matched beats keep their id, number (when frozen), scene, prompt, image and
 * extra columns; timings are kept only for unchanged beats. Acts are matched by name and keep
 * their id and colour.
 */
export function applyReimport(
  oldBeats: Beat[],
  oldActs: Act[],
  parsed: ParsedScript,
  plan: ReimportPlan,
  settings: Settings,
): { beats: Beat[]; acts: Act[]; removed: string[] } {
  const fresh = buildActs(parsed.acts.map((a) => a.name));
  const actByName = new Map(oldActs.map((a) => [a.name, a]));
  const acts = fresh.map((a) => actByName.get(a.name) ?? a);
  const old = new Map(oldBeats.map((b) => [b.id, b]));
  const used = new Set(oldBeats.map((b) => b.id));
  const mode = settings.beats.numbering;

  const beats = parsed.beats.map((pb, j) => {
    const pair = plan.pairs[j] as ReimportPair;
    const act = acts[pb.actIndex] as Act;
    const prev = pair.oldId ? old.get(pair.oldId) : undefined;
    const base: Beat = withEstimate(
      {
        id: prev?.id ?? makeBeatId(act.name, pb.text, 0, used),
        number: prev?.number ?? '',
        index: j,
        actId: act.id,
        text: pb.text,
        emphasis: pb.emphasis.map(([a, b]) => [a, b] as [number, number]),
      },
      settings.beats,
    );
    if (pb.label !== undefined) base.label = pb.label;
    if (pb.notes !== undefined) base.notes = pb.notes;
    if (prev) {
      for (const k of ['scene', 'prompt', 'imageFile', 'tileId', 'extra'] as const) {
        if (prev[k] !== undefined) (base as unknown as Record<string, unknown>)[k] = prev[k];
      }
      if (pair.status === 'same') {
        if (prev.start !== undefined) base.start = prev.start;
        if (prev.end !== undefined) base.end = prev.end;
        if (prev.timingConfidence !== undefined) base.timingConfidence = prev.timingConfidence;
      }
    }
    return base;
  });
  return { beats: assignNumbers(beats, mode), acts, removed: plan.removed };
}
