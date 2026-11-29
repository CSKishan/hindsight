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
import { moveUnit } from '../layout/fit.ts';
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
  code: 'shortHold' | 'fastMove' | 'notVisited' | 'peekShort' | 'peekSkipped';
  message: string;
}

/**
 * The optional mid-video peek (SPEC §11 item 3): a short pull-back inside one hold, with the wash
 * at 50%. The camera widens towards the final frame by `amount` (0–1, in log width) and comes
 * back; `amount` is as large as continuity (§10.5) allows.
 */
export interface Peek {
  t0: number;
  t1: number;
  /** Path position of the beat held during the peek. */
  beat: number;
  amount: number;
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
  /** The move unit (see moveUnit): pitchX for wide tiles, pitchY for tall ones. */
  pitchX: number;
  peek: Peek | null;
  issues: TimelineIssue[];
  /** reveal.ending 'freeze': no pull-back; the last beat holds and darkens to the end. */
  freeze?: boolean;
}

export interface TimelineInput {
  /** Beats in path order with `start`/`end` (see `withTimes`). */
  beats: Beat[];
  path: Pick<PathResult, 'order' | 'moves'>;
  layout: Pick<LayoutResult, 'tiles' | 'bounds' | 'pitchX'> & Partial<Pick<LayoutResult, 'pitchY'>>;
  settings: Settings;
  aspect?: Aspect;
}

const FPS = 60;
const MAX_CENTRE_STEP = 0.2; // × pitchX per frame
const MAX_LOG_W_STEP = Math.log(1.05); // per frame
const SAFETY = 1.02;
/** Length of the mid-video peek, and the shortest hold that may still carry a shortened one. */
export const PEEK_SECONDS = 3;
const PEEK_MIN_SECONDS = 1.5;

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
    // Room for the wordmark below the logo, in proportion to wordmarkSpace (0.32 by default).
    y: (bounds.minY + bounds.maxY) / 2 + 0.075 * visibleH * (settings.reveal.wordmarkSpace / 0.32),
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
  const t0 = tileAt(0);
  // Moves are measured in the larger pitch (see moveUnit): pitchX for wide tiles, pitchY for tall ones.
  const unit = moveUnit(layout);
  // A tall tile in a wide frame (a pinned tile shape) is fitted by its height instead of its width.
  const tileW = t0.h > t0.w && aspect === '16:9' ? (t0.h * 16) / 9 : t0.w;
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
    const d = distBu / unit;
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
    const need = minMoveDuration(distBu, unit, wPushed, w0, dip, cam.easing);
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
  const tileArrival = new Map<number, number>();
  path.order.forEach((id, k) => tileArrival.set(id, Math.min(arrivals[k] as number, pullStart)));

  if (settings.reveal.ending === 'freeze') {
    // No pull-back: the last beat keeps pushing in slowly while the end card plays.
    const end = pullStart + settings.reveal.freezeHold;
    segments.push({
      kind: 'hold',
      t0: pullStart,
      t1: end,
      from: at(visited - 1, wPushed),
      to: at(visited - 1, wPushed * 0.93),
      dip: 1,
      beat: visited - 1,
    });
    return {
      segments,
      arrivals,
      tileArrival,
      pullStart: end,
      pullEnd: end,
      duration: end,
      w0,
      final,
      aspect,
      anchored,
      pitchX: unit,
      peek: null,
      issues,
      freeze: true,
    };
  }

  const lastTile = tileAt(visited - 1);
  // The pull-back keeps its configured length unless continuity needs longer (very large boards).
  const pullDur = Math.max(
    settings.reveal.pullDuration,
    minMoveDuration(
      Math.hypot(final.x - lastTile.x, final.y - lastTile.y),
      unit,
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

  const peek = settings.reveal.peek
    ? planPeek(segments, pullStart, final, unit, settings, beats, issues)
    : null;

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
    pitchX: unit,
    peek,
    issues,
  };
}

/** The camera during a peek: `b` of the way (in log width) from the base camera to the final frame. */
function peekCam(base: Cam, final: Cam, b: number): Cam {
  if (b <= 0) return base;
  const w = Math.exp(lerp(Math.log(base.w), Math.log(final.w), b));
  // The centre follows the widening, so the held tile stays in view on the way out.
  const c = final.w > base.w ? (w - base.w) / (final.w - base.w) : b;
  return { x: lerp(base.x, final.x, c), y: lerp(base.y, final.y, c), w };
}

/** sin²(πu): 0 at both ends with zero slope, 1 in the middle. */
const peekProfile = (u: number) => Math.sin(Math.PI * clamp(u, 0, 1)) ** 2;

function planPeek(
  segments: Segment[],
  pullStart: number,
  final: Cam,
  pitchX: number,
  settings: Settings,
  beats: Beat[],
  issues: TimelineIssue[],
): Peek | null {
  const holds = segments.filter((s) => s.kind === 'hold' && s.t1 > s.t0);
  if (!holds.length) return null;
  const target = settings.reveal.peekAt * pullStart;
  const dist = (s: Segment) => Math.abs((s.t0 + s.t1) / 2 - target);
  // Only holds near peekAt (within 15% of the video) qualify, so the peek stays mid-video.
  const nearest = holds.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  const near = holds.filter((s) => s === nearest || dist(s) <= 0.15 * pullStart);
  const long = near.filter((s) => s.t1 - s.t0 >= PEEK_SECONDS);
  let hold: Segment;
  let len = PEEK_SECONDS;
  if (long.length) {
    hold = long.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  } else {
    hold = near.reduce((a, b) => (b.t1 - b.t0 > a.t1 - a.t0 ? b : a));
    len = hold.t1 - hold.t0;
    const beat = beats[hold.beat] as Beat;
    if (len < PEEK_MIN_SECONDS) {
      issues.push({
        beatIndex: hold.beat,
        beatId: beat.id,
        code: 'peekSkipped',
        message: 'No hold is long enough for the mid-video peek, so it is skipped.',
      });
      return null;
    }
    issues.push({
      beatIndex: hold.beat,
      beatId: beat.id,
      code: 'peekShort',
      message: `No hold lasts ${PEEK_SECONDS} s, so the peek is shortened to ${len.toFixed(1)} s on beat ${beat.number}.`,
    });
  }
  const mid = (hold.t0 + hold.t1) / 2;
  const t0 = mid - len / 2;
  const t1 = mid + len / 2;
  const baseAt = (t: number): Cam => {
    const u = (t - hold.t0) / (hold.t1 - hold.t0);
    return { x: hold.from.x, y: hold.from.y, w: lerp(hold.from.w, hold.to.w, u) };
  };
  // Largest amount whose every 60 fps frame stays within the continuity limits.
  const frames = Math.ceil(len * FPS);
  const ok = (amount: number) => {
    let prev = peekCam(baseAt(t0), final, 0);
    for (let f = 1; f <= frames; f++) {
      const t = Math.min(t1, t0 + f / FPS);
      const cur = peekCam(baseAt(t), final, amount * peekProfile((t - t0) / len));
      if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > (MAX_CENTRE_STEP * pitchX) / SAFETY)
        return false;
      if (Math.abs(Math.log(cur.w / prev.w)) > MAX_LOG_W_STEP / SAFETY) return false;
      prev = cur;
    }
    return true;
  };
  let lo = 0;
  let hi = 1;
  if (ok(1)) lo = 1;
  else
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      if (ok(m)) lo = m;
      else hi = m;
    }
  return { t0, t1, beat: hold.beat, amount: lo };
}

export interface CameraState extends Cam {
  kind: SegmentKind;
  segment: number;
  /** Progress through the segment, 0–1. */
  u: number;
  /** The beat on screen (path position). */
  beat: number;
  /** Reveal progress, 0–1 (the wash before `washStrength` is applied). Placeholder text fades with it. */
  reveal: number;
  /** Wash, 0–washStrength (50% of it at the peak of a mid-video peek). */
  wash: number;
  /** Wordmark opacity, 0–1. */
  wordmark: number;
  /** Subtitle opacity, 0–1. */
  subtitles: number;
  /** Darkening of the picture, 0–1 (the freeze ending). */
  darken: number;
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
  let reveal = 0;
  if (time >= tl.pullEnd) reveal = 1;
  else if (time > tl.pullStart)
    reveal = smoothstep(
      clamp(((time - tl.pullStart) / (tl.pullEnd - tl.pullStart) - 0.4) / 0.5, 0, 1),
    );
  let wash = reveal * ws;
  const pk = tl.peek;
  if (pk && time > pk.t0 && time < pk.t1) {
    const p = peekProfile((time - pk.t0) / (pk.t1 - pk.t0));
    ({ x, y, w } = peekCam({ x, y, w }, tl.final, pk.amount * p));
    wash = 0.5 * ws * p;
  }
  if (tl.freeze) {
    // The freeze hold is the last segment; darken over its second half.
    const hold = tl.segments.at(-1) as Segment;
    const span2 = hold.t1 - hold.t0;
    const darken = span2 > 0 ? 0.45 * smoothstep(clamp((time - hold.t0) / span2, 0, 1)) : 0;
    return {
      x,
      y,
      w,
      kind: s.kind,
      segment: i,
      u,
      beat,
      reveal: 0,
      wash: 0,
      wordmark: 0,
      subtitles: 1,
      darken,
    };
  }
  const wordmark = clamp((time - (tl.pullEnd - 0.4)) / 1.2, 0, 1);
  const subtitles = tl.anchored ? 1 : 1 - clamp((time - tl.pullStart) / 0.3, 0, 1);

  return {
    x,
    y,
    w,
    kind: s.kind,
    segment: i,
    u,
    beat,
    reveal,
    wash,
    wordmark,
    subtitles,
    darken: 0,
  };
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
