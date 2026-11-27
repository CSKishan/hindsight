/**
 * Timeline and camera (SPEC §10).
 *
 * The timeline is a list of segments — a hold on every visited tile, a move into each next tile,
 * then the pull-back and the reveal hold. `cameraAt(t)` evaluates it; the same function drives
 * preview and export.
 *
 * Continuity (§10.5): a move is never shorter than the time needed to keep every 60 fps frame
 * within 0.2·pitchX of centre travel and 5% of width change. That can lengthen a move beyond
 * its nominal duration (and shorten the hold before it); when even the whole beat interval is
 * too short, the beat is flagged.
 */
import { layOutTimings } from '../timing/align.ts';
import type { Beat, LayoutResult, MoveKind, PathResult, Tile } from '../schema.ts';
import type { Settings } from '../settings.ts';
import type { Aspect } from '../subtitles/presets.ts';
import { clamp, EASINGS, lerp, MAX_SLOPE, smoothstep } from './easing.ts';

export interface Cam {
  x: number;
  y: number;
  /** Visible width in board units. */
  w: number;
}

export type SegmentKind = 'hold' | MoveKind | 'pullback' | 'reveal';

export interface Segment {
  kind: SegmentKind;
  t0: number;
  t1: number;
  from: Cam;
  to: Cam;
  dip: number;
  /** Hold: the beat held. Move: the beat being moved to. Pull-back/reveal: the last visited beat. */
  beat: number;
}

export interface TimelineIssue {
  beatIndex: number;
  beatId: string;
  code: 'shortHold' | 'fastMove' | 'notVisited';
  message: string;
}

export interface Timeline {
  segments: Segment[];
  /** Arrival time per beat (path position); Infinity for beats the camera never visits. */
  arrivals: number[];
  /** Arrival time per tile id. */
  tileArrival: Map<number, number>;
  pullStart: number;
  pullEnd: number;
  duration: number;
  /** Camera width when holding a tile, before the push-in. */
  w0: number;
  final: Cam;
  aspect: Aspect;
  anchored: boolean;
  pitchX: number;
  issues: TimelineIssue[];
}

export interface TimelineInput {
  /** Beats in path order with `start`/`end` (see `withTimes`). */
  beats: Beat[];
  path: Pick<PathResult, 'order' | 'moves'>;
  layout: Pick<LayoutResult, 'tiles' | 'bounds' | 'pitchX'>;
  settings: Settings;
  aspect?: Aspect;
}

const FPS = 60;
const MAX_CENTRE_STEP = 0.2; // × pitchX per frame
const MAX_LOG_W_STEP = Math.log(1.05); // per frame
const SAFETY = 1.02;

/** Beats with times: as given when every beat is timed, otherwise laid out from estimates or fixed holds. */
export function withTimes(
  beats: Beat[],
  settings: Settings,
  mode: 'auto' | 'estimate' | 'fixed' = 'auto',
): Beat[] {
  const timed = beats.every((b) => b.start !== undefined && b.end !== undefined);
  if (mode === 'auto' && timed) return beats;
  return layOutTimings(beats, mode === 'fixed' ? 'fixed' : 'estimate', settings.timing.fixedHold);
}

/** Shortest move that keeps every frame within the continuity limits. */
export function minMoveDuration(
  distBu: number,
  pitchX: number,
  wFrom: number,
  wTo: number,
  dip: number,
  easing: keyof typeof MAX_SLOPE,
): number {
  const s = MAX_SLOPE[easing];
  const centre = (s * distBu) / (FPS * MAX_CENTRE_STEP * pitchX);
  const zoom =
    (Math.abs(Math.log(wTo / wFrom)) * s + Math.log(dip) * Math.PI) / (FPS * MAX_LOG_W_STEP);
  return Math.max(centre, zoom) * SAFETY;
}

export function finalFrame(
  bounds: LayoutResult['bounds'],
  settings: Settings,
  aspect: Aspect,
): Cam {
  const a = aspect === '9:16' ? 9 / 16 : 16 / 9;
  const boardW = bounds.maxX - bounds.minX;
  const boardH = bounds.maxY - bounds.minY;
  const w = Math.max(
    boardW * settings.reveal.margin,
    boardH * (1 + settings.reveal.wordmarkSpace) * a,
  );
  const visibleH = w / a;
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2 + 0.075 * visibleH,
    w,
  };
}

export function buildTimeline(input: TimelineInput): Timeline {
  const { beats, path, layout, settings } = input;
  const aspect = input.aspect ?? '16:9';
  const cam = settings.camera;
  const tm = settings.timing;
  const tileById = new Map<number, Tile>(layout.tiles.map((t) => [t.id, t]));
  const tileAt = (k: number) => tileById.get(path.order[k] as number) as Tile;
  const N = path.order.length;
  if (beats.length !== N)
    throw new Error(`The path has ${N} tiles but there are ${beats.length} beats.`);
  const tileW = tileAt(0).w;
  const w0 = tileW / (aspect === '9:16' ? cam.fillVertical : cam.fill);
  const wPushed = w0 * (1 - cam.holdPush);
  const issues: TimelineIssue[] = [];

  // Arrivals (non-decreasing).
  const arrivals: number[] = [];
  beats.forEach((b, k) => {
    const a = Math.max(0, (b.start ?? 0) + tm.arriveOffset);
    arrivals.push(Math.max(a, k ? (arrivals[k - 1] as number) : 0));
  });

  // Pull-back start, and which beats get visited.
  const anchorIdx = settings.reveal.anchorBeat
    ? beats.findIndex((b) => b.id === settings.reveal.anchorBeat)
    : -1;
  const anchored = anchorIdx >= 0;
  const last = beats.at(-1) as Beat;
  let pullStart = anchored
    ? ((beats[anchorIdx] as Beat).start ?? 0)
    : (last.end ?? (last.start ?? 0) + last.estSeconds) + settings.reveal.tailPad;
  let visited = N;
  if (anchored) {
    visited = arrivals.findIndex((a, k) => k > anchorIdx && a >= pullStart);
    if (visited < 0) visited = N;
    visited = Math.max(1, visited);
    for (let k = visited; k < N; k++) {
      issues.push({
        beatIndex: k,
        beatId: (beats[k] as Beat).id,
        code: 'notVisited',
        message: `Beat ${(beats[k] as Beat).number} plays during the reveal, so the camera doesn't visit its tile.`,
      });
      arrivals[k] = Infinity;
    }
  }
  pullStart = Math.max(pullStart, (arrivals[visited - 1] as number) + 0.05);

  // Move durations into each visited beat k ≥ 1.
  const dur: number[] = [0];
  for (let k = 1; k < visited; k++) {
    const a = tileAt(k - 1);
    const b = tileAt(k);
    const distBu = Math.hypot(b.x - a.x, b.y - a.y);
    const d = distBu / layout.pitchX;
    const kind = path.moves[k - 1] as MoveKind;
    const nominal =
      kind === 'nudge'
        ? cam.nudgeDuration
        : kind === 'swoop'
          ? cam.swoopDuration
          : Math.min(cam.glideMax, cam.glideBase + cam.glidePerPitch * d);
    const dip = kind === 'nudge' ? 1 : kind === 'swoop' ? cam.swoopDip : cam.glideDip;
    const interval = (arrivals[k] as number) - (arrivals[k - 1] as number);
    let D = Math.min(nominal, tm.maxMoveShare * interval);
    // Minimum hold: shorten the move first, down to a floor of 0.25 s.
    if (interval - D < tm.minHold) D = Math.min(D, Math.max(0.25, interval - tm.minHold));
    const need = minMoveDuration(distBu, layout.pitchX, wPushed, w0, dip, cam.easing);
    if (D < need) D = Math.min(need, interval);
    const beat = beats[k] as Beat;
    if (D < need - 1e-9) {
      issues.push({
        beatIndex: k,
        beatId: beat.id,
        code: 'fastMove',
        message: `Beat ${beat.number} comes too soon after the previous one for a smooth move.`,
      });
    } else if (interval - D < tm.minHold - 1e-9) {
      issues.push({
        beatIndex: k - 1,
        beatId: (beats[k - 1] as Beat).id,
        code: 'shortHold',
        message: `Beat ${(beats[k - 1] as Beat).number} is on screen too briefly for a steady hold.`,
      });
    }
    dur.push(D);
  }

  // Segments.
  const segments: Segment[] = [];
  const at = (k: number, w: number): Cam => {
    const t = tileAt(k);
    return { x: t.x, y: t.y, w };
  };
  for (let k = 0; k < visited; k++) {
    const holdStart = k === 0 ? 0 : (arrivals[k] as number);
    const holdEnd =
      k + 1 < visited ? (arrivals[k + 1] as number) - (dur[k + 1] as number) : pullStart;
    segments.push({
      kind: 'hold',
      t0: holdStart,
      t1: Math.max(holdStart, holdEnd),
      from: at(k, w0),
      to: at(k, wPushed),
      dip: 1,
      beat: k,
    });
    if (k + 1 < visited) {
      const kind = path.moves[k] as MoveKind;
      segments.push({
        kind,
        t0: Math.max(holdStart, holdEnd),
        t1: arrivals[k + 1] as number,
        from: at(k, wPushed),
        to: at(k + 1, w0),
        dip: kind === 'nudge' ? 1 : kind === 'swoop' ? cam.swoopDip : cam.glideDip,
        beat: k + 1,
      });
    }
  }
  const final = finalFrame(layout.bounds, settings, aspect);
  const lastTile = tileAt(visited - 1);
  // The pull-back keeps its configured length unless continuity needs longer (very large boards).
  const pullDur = Math.max(
    settings.reveal.pullDuration,
    minMoveDuration(
      Math.hypot(final.x - lastTile.x, final.y - lastTile.y),
      layout.pitchX,
      wPushed,
      final.w,
      1,
      cam.easing,
    ),
  );
  const pullEnd = pullStart + pullDur;
  segments.push({
    kind: 'pullback',
    t0: pullStart,
    t1: pullEnd,
    from: at(visited - 1, wPushed),
    to: final,
    dip: 1,
    beat: visited - 1,
  });
  segments.push({
    kind: 'reveal',
    t0: pullEnd,
    t1: pullEnd + settings.reveal.endHold,
    from: final,
    to: final,
    dip: 1,
    beat: visited - 1,
  });

  const tileArrival = new Map<number, number>();
  path.order.forEach((id, k) => tileArrival.set(id, Math.min(arrivals[k] as number, pullStart)));

  return {
    segments,
    arrivals,
    tileArrival,
    pullStart,
    pullEnd,
    duration: pullEnd + settings.reveal.endHold,
    w0,
    final,
    aspect,
    anchored,
    pitchX: layout.pitchX,
    issues,
  };
}

export interface CameraState extends Cam {
  kind: SegmentKind;
  segment: number;
  /** Progress through the segment, 0–1. */
  u: number;
  /** The beat on screen (path position). */
  beat: number;
  /** Reveal wash, 0–washStrength. */
  wash: number;
  /** Wordmark opacity, 0–1. */
  wordmark: number;
  /** Subtitle opacity, 0–1. */
  subtitles: number;
}

/** Index of the segment containing t (binary search on t0). */
export function segmentAt(tl: Timeline, t: number): number {
  let lo = 0;
  let hi = tl.segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((tl.segments[mid] as Segment).t0 <= t) lo = mid;
    else hi = mid - 1;
  }
  // Skip zero-length segments that start at t.
  while (
    lo < tl.segments.length - 1 &&
    (tl.segments[lo] as Segment).t1 <= t &&
    (tl.segments[lo + 1] as Segment).t0 <= t
  )
    lo++;
  return lo;
}

export function cameraAt(tl: Timeline, t: number, settings: Settings): CameraState {
  const time = clamp(t, 0, tl.duration);
  const i = segmentAt(tl, time);
  const s = tl.segments[i] as Segment;
  const span = s.t1 - s.t0;
  const u = span > 0 ? clamp((time - s.t0) / span, 0, 1) : 1;
  let x: number;
  let y: number;
  let w: number;
  if (s.kind === 'hold') {
    x = s.from.x;
    y = s.from.y;
    w = lerp(s.from.w, s.to.w, u);
  } else if (s.kind === 'reveal') {
    ({ x, y, w } = s.from);
  } else {
    const e = EASINGS[settings.camera.easing](u);
    x = lerp(s.from.x, s.to.x, e);
    y = lerp(s.from.y, s.to.y, e);
    w = Math.exp(
      lerp(Math.log(s.from.w), Math.log(s.to.w), e) + Math.log(s.dip) * Math.sin(Math.PI * u),
    );
  }

  let beat = s.beat;
  if (s.kind !== 'hold' && s.kind !== 'pullback' && s.kind !== 'reveal' && u < 0.5)
    beat = s.beat - 1;

  const ws = settings.reveal.washStrength;
  let wash = 0;
  if (time >= tl.pullEnd) wash = ws;
  else if (time > tl.pullStart)
    wash =
      smoothstep(clamp(((time - tl.pullStart) / (tl.pullEnd - tl.pullStart) - 0.4) / 0.5, 0, 1)) *
      ws;
  const wordmark = clamp((time - (tl.pullEnd - 0.4)) / 1.2, 0, 1);
  const subtitles = tl.anchored ? 1 : 1 - clamp((time - tl.pullStart) / 0.3, 0, 1);

  return { x, y, w, kind: s.kind, segment: i, u, beat, wash, wordmark, subtitles };
}

/** Visibility of a not-yet-reached tile (SPEC §11): alpha and whether it's a sealed card. */
export function tileVisibility(
  tl: Timeline,
  tileId: number,
  t: number,
  mode: Settings['visibility']['mode'],
): { alpha: number; sealed: boolean } {
  const arrive = tl.tileArrival.get(tileId) ?? tl.pullStart;
  if (t >= tl.pullStart) return { alpha: 1, sealed: false };
  if (mode === 'appear') return { alpha: smoothstep((t - (arrive - 0.5)) / 0.4), sealed: false };
  if (mode === 'sealed') return { alpha: 1, sealed: t < arrive - 0.25 };
  return { alpha: 1, sealed: false };
}

/** Times of the first segment of each kind (jump-to controls). */
export function firstOfKind(tl: Timeline, kind: SegmentKind): Segment | undefined {
  return tl.segments.find((s) => s.kind === kind && s.t1 > s.t0);
}
