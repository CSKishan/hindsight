import { describe, expect, it } from 'vitest';
import { buildActs, buildBeats } from '../src/beats/build.ts';
import {
  buildTimeline,
  cameraAt,
  finalFrame,
  firstOfKind,
  minMoveDuration,
  type Timeline,
  tileVisibility,
  withTimes,
} from '../src/camera/timeline.ts';
import { EASINGS } from '../src/camera/easing.ts';
import { analyseLogo, layoutLogo } from '../src/layout/logo-layout.ts';
import { planPath } from '../src/path/plan.ts';
import { planProjectPath } from '../src/path/project-path.ts';
import type { Act, Beat, Pin } from '../src/schema.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS, parseSettings, type Settings } from '../src/settings.ts';
import { bestOf, readSample, readSampleBytes, truth } from './helpers.ts';
import { decodePng } from './png.ts';

const S = DEFAULT_SETTINGS;
const SCRIPT = parseSettings({ acts: { source: 'script' } });
const analyses = new Map<string, ReturnType<typeof analyseLogo>>();
const logo = (name: string) => {
  if (!analyses.has(name))
    analyses.set(name, analyseLogo(decodePng(readSampleBytes(`shapes/${name}.png`)), S, 11));
  return analyses.get(name)!;
};

/** N synthetic beats split into script acts of the given sizes. */
function synthBeats(sizes: number[]): { beats: Beat[]; acts: Act[] } {
  const acts = buildActs(sizes.map((_, i) => `Act ${i + 1}`));
  const beats: Beat[] = [];
  sizes.forEach((n, a) => {
    for (let i = 0; i < n; i++) {
      const k = beats.length;
      beats.push({
        id: `b_${k}`,
        number: String(k + 1),
        index: k,
        actId: acts[a]!.id,
        text: `Beat ${k + 1}.`,
        emphasis: [],
        words: 2,
        estSeconds: 4.5,
      });
    }
  });
  return { beats, acts };
}

function project(shape: string, sizes: number[], settings: Settings, seed = 11, pins: Pin[] = []) {
  const N = sizes.reduce((a, b) => a + b, 0);
  const a = logo(shape);
  const layout = layoutLogo(a, N, settings);
  const { beats, acts } = synthBeats(sizes);
  const p = planProjectPath({
    layout,
    palette: a.palette.entries,
    beats,
    scriptActs: acts,
    settings,
    seed,
    pins,
  });
  return { layout, ...p };
}

function timeline(
  shape: string,
  sizes: number[],
  settings: Settings,
  mode: 'fixed' | 'estimate' = 'fixed',
  seed = 11,
): { tl: Timeline; pitchX: number } {
  const p = project(shape, sizes, settings, seed);
  const beats = withTimes(p.beats, settings, mode);
  const tl = buildTimeline({ beats, path: p.plan, layout: p.layout, settings });
  return { tl, pitchX: p.layout.pitchX };
}

/** Max per-frame centre step (in pitch) and width change ratio, at 60 fps over the whole timeline. */
function continuity(tl: Timeline, settings: Settings) {
  let maxStep = 0;
  let maxRatio = 0;
  let prev = cameraAt(tl, 0, settings);
  for (let f = 1; f <= Math.ceil(tl.duration * 60); f++) {
    const c = cameraAt(tl, f / 60, settings);
    maxStep = Math.max(maxStep, Math.hypot(c.x - prev.x, c.y - prev.y) / tl.pitchX);
    maxRatio = Math.max(maxRatio, Math.abs(c.w / prev.w - 1));
    prev = c;
  }
  return { maxStep, maxRatio };
}

describe('path (M3 acceptance)', () => {
  const cases: Array<[string, number[]]> = [
    ['ring-gap-bar', [25, 25, 25, 26]],
    ['quadrants', [14, 17, 15, 14]],
    ['bold-h', [70, 80, 70, 70]],
    ['star', [50]],
  ];

  it('is a permutation of all tiles, in both act modes', () => {
    for (const [shape, sizes] of cases) {
      for (const settings of [S, SCRIPT]) {
        const p = project(shape, sizes, settings);
        const ids = p.layout.tiles.map((t) => t.id);
        expect([...p.plan.order].sort((x, y) => x - y)).toEqual(ids);
        expect(p.plan.moves).toHaveLength(ids.length - 1);
      }
    }
  });

  it('keeps acts contiguous', () => {
    for (const [shape, sizes] of cases) {
      // Logo colours: each act's positions are exactly its region's tiles.
      const p = project(shape, sizes, S);
      const runs = p.plan.actOf.filter((a, i) => i === 0 || a !== p.plan.actOf[i - 1]);
      expect(runs).toEqual([...new Set(p.plan.actOf)]);
      const tileColour = new Map(p.layout.tiles.map((t) => [t.id, t.colourId]));
      for (let k = 0; k < p.plan.order.length; k++) {
        const colours = new Set(
          p.plan.order
            .filter((_, i) => p.plan.actOf[i] === p.plan.actOf[k])
            .map((id) => tileColour.get(id)),
        );
        expect(colours.size).toBe(1);
      }
      // Script acts: contiguous segments of the script's sizes.
      const q = project(shape, sizes, SCRIPT);
      const counts = sizes.map((_, a) => q.plan.actOf.filter((x) => x === a).length);
      expect(counts).toEqual(sizes);
      expect(q.plan.actOf).toEqual([...q.plan.actOf].sort((x, y) => x - y));
    }
  });

  it('honours pins by beat id and rejects conflicts', () => {
    const base = project('bold-h', [30, 30, 30, 31], SCRIPT);
    const ids = base.beats.map((b) => b.id);
    const pins: Pin[] = [
      { beatId: ids[0]!, tileId: 60 },
      { beatId: ids[10]!, tileId: 3 },
      { beatId: ids[50]!, tileId: 100 },
      { beatId: ids[120]!, tileId: 7 },
      { beatId: ids[10]!, tileId: 9 }, // beat pinned twice
      { beatId: ids[11]!, tileId: 3 }, // tile pinned twice
      { beatId: 'b_gone', tileId: 1 }, // unknown beat
      { beatId: ids[12]!, tileId: 9999 }, // unknown tile
    ];
    const p = project('bold-h', [30, 30, 30, 31], SCRIPT, 11, pins);
    expect(p.plan.order[0]).toBe(60);
    expect(p.plan.order[10]).toBe(3);
    expect(p.plan.order[50]).toBe(100);
    expect(p.plan.order[120]).toBe(7);
    expect(p.plan.rejectedPins.map((r) => r.message)).toEqual([
      'Beat 11 is pinned to two tiles; only the first pin is kept.',
      'Tile 3 is pinned to two beats; only the first pin is kept.',
      'Pin ignored: beat b_gone no longer exists.',
      'Pin ignored: tile 9999 no longer exists.',
    ]);
    expect([...p.plan.order].sort((x, y) => x - y)).toEqual(p.layout.tiles.map((t) => t.id));
  });

  it('rejects a pin to a tile in another colour region', () => {
    const p0 = project('quadrants', [14, 17, 15, 14], S);
    const act0 = p0.plan.order.filter((_, i) => p0.plan.actOf[i] === 0);
    const act1 = p0.plan.order.filter((_, i) => p0.plan.actOf[i] === 1);
    const pins: Pin[] = [
      { beatId: p0.beats[2]!.id, tileId: act0[5]! },
      { beatId: p0.beats[3]!.id, tileId: act1[0]! },
    ];
    const p = project('quadrants', [14, 17, 15, 14], S, 11, pins);
    expect(p.plan.order[2]).toBe(act0[5]);
    expect(p.plan.rejectedPins).toHaveLength(1);
    expect(p.plan.rejectedPins[0]!.message).toMatch(
      /^Beat 4 is in act 1, but tile \d+ is in act 2's colour region\.$/,
    );
  });

  it('assigns move kinds and quality metrics', () => {
    const p = project('ring-gap-bar', [25, 25, 25, 26], SCRIPT);
    p.plan.moves.forEach((m, i) => {
      const actChange = p.plan.actOf[i] !== p.plan.actOf[i + 1];
      const d = p.plan.distances[i]!;
      expect(m).toBe(actChange ? 'swoop' : d <= 1.7 ? 'nudge' : 'glide');
    });
    expect(p.plan.moves.filter((m) => m === 'swoop')).toHaveLength(3);
    const q = p.plan.quality;
    expect(q.totalPitch).toBeCloseTo(
      p.plan.distances.reduce((a, b) => a + b, 0),
      3,
    );
    expect(q.meanMovePitch).toBeCloseTo(q.totalPitch / 100, 3);
    expect(q.longMoves).toBe(p.plan.distances.filter((d) => d > 4).length);
    // Hop jitter gives a mix of nudges and glides.
    expect(p.plan.moves.filter((m) => m === 'glide').length).toBeGreaterThan(5);
    expect(p.plan.moves.filter((m) => m === 'nudge').length).toBeGreaterThan(30);
  });

  it('is deterministic per seed, and the seed matters', () => {
    const a = project('star', [50, 50], S, 11).plan;
    const b = project('star', [50, 50], S, 11).plan;
    const c = project('star', [50, 50], S, 12).plan;
    expect(a).toEqual(b);
    expect(a.order).not.toEqual(c.order);
    const noJitter = project('star', [50, 50], parseSettings({ path: { hopWindow: 1 } }), 11).plan;
    expect(noJitter.quality.totalPitch).toBeLessThan(a.quality.totalPitch);
  });

  it('starts at the top-left tile and continues near the previous act', () => {
    const p = project('quadrants', [14, 17, 15, 14], S);
    const t = new Map(p.layout.tiles.map((x) => [x.id, x]));
    const act0 = p.layout.tiles.filter((x) =>
      p.plan.order.slice(0, p.plan.actOf.filter((a) => a === 0).length).includes(x.id),
    );
    const minX = Math.min(...act0.map((x) => x.x));
    const minY = Math.min(...act0.map((x) => x.y));
    const start = t.get(p.plan.order[0]!)!;
    for (const x of act0)
      expect(Math.hypot(start.x - minX, start.y - minY)).toBeLessThanOrEqual(
        Math.hypot(x.x - minX, x.y - minY) + 1e-9,
      );
  });

  it('plans N = 300 within 200 ms', () => {
    const a = logo('bold-h');
    const layout = layoutLogo(a, 300, S);
    const { beats } = synthBeats([300]);
    const ms = bestOf(2, () =>
      planPath({
        tiles: layout.tiles,
        pitchX: layout.pitchX,
        beatIds: beats.map((b) => b.id),
        acts: [{ id: 'a', size: 300 }],
        seed: 11,
        settings: S.path,
      }),
    );
    expect(ms).toBeLessThan(200);
  });
});

describe('timeline', () => {
  it('follows the spec durations for comfortable beats', () => {
    const { tl } = timeline('ring-gap-bar', [25, 25, 25, 26], SCRIPT);
    // Fixed timing: beat k starts at 4.5k, arrives at 4.5k − 0.15 (beat 0 at 0).
    expect(tl.arrivals[0]).toBe(0);
    expect(tl.arrivals[3]).toBeCloseTo(4.5 * 3 - 0.15, 9);
    for (const s of tl.segments) {
      // D = min(kind duration, 0.4 · interval); every interval here is 4.5 s → cap 1.8 s.
      if (s.kind === 'nudge') expect(s.t1 - s.t0).toBeCloseTo(0.8, 6);
      if (s.kind === 'swoop') expect(s.t1 - s.t0).toBeCloseTo(Math.min(2.0, 0.4 * 4.5), 6);
      if (s.kind === 'glide') {
        const d = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) / tl.pitchX;
        const nominal = Math.min(1.8, 0.9 + 0.12 * d, 0.4 * 4.5);
        expect(s.t1 - s.t0).toBeCloseTo(
          Math.max(
            nominal,
            minMoveDuration(d * tl.pitchX, tl.pitchX, s.from.w, s.to.w, s.dip, 'inOutCubic'),
          ),
          6,
        );
      }
      if (s.kind === 'hold') expect(s.to.w / s.from.w).toBeCloseTo(0.95, 9);
    }
    // Pull-back starts at the last beat's end + 0.5 s and lasts 8 s; then a 4 s end hold.
    expect(tl.pullStart).toBeCloseTo(101 * 4.5 + 0.5, 9);
    expect(tl.pullEnd - tl.pullStart).toBe(8);
    expect(tl.duration).toBeCloseTo(tl.pullEnd + 4, 9);
    expect(tl.issues).toEqual([]);
  });

  it('caps moves at maxMoveShare and shortens them for the minimum hold', () => {
    const p = project('bold-h', [40], S);
    const beats = p.beats.map((b, k) => ({ ...b, start: k * 1.5, end: k * 1.5 + 1.5 }));
    const tl = buildTimeline({ beats, path: p.plan, layout: p.layout, settings: S });
    // 1.5 s beats: nudges are capped at 0.4 · 1.5 = 0.6 s (the first interval is 1.35 s: beat 0 arrives at 0).
    for (const s of tl.segments.filter((x) => x.kind === 'nudge' && x.beat > 1))
      expect(s.t1 - s.t0).toBeCloseTo(
        Math.max(
          0.6,
          minMoveDuration(
            Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y),
            tl.pitchX,
            s.from.w,
            s.to.w,
            1,
            'inOutCubic',
          ),
        ),
        6,
      );
    // 0.9 s beats: the move is cut to interval − minHold (0.3 s) unless continuity needs longer.
    const fast = p.beats.map((b, k) => ({ ...b, start: k * 0.9, end: k * 0.9 + 0.9 }));
    const tl2 = buildTimeline({ beats: fast, path: p.plan, layout: p.layout, settings: S });
    const holds = tl2.segments.filter((x) => x.kind === 'hold').slice(0, -1);
    expect(Math.min(...holds.map((h) => h.t1 - h.t0))).toBeGreaterThan(0);
  });

  it('flags beats that are too short', () => {
    const p = project('bold-h', [20], S);
    const beats = p.beats.map((b, k) => ({ ...b, start: k * 0.4, end: k * 0.4 + 0.4 }));
    const tl = buildTimeline({ beats, path: p.plan, layout: p.layout, settings: S });
    expect(tl.issues.some((i) => i.code === 'shortHold' || i.code === 'fastMove')).toBe(true);
  });

  it('frames the reveal and fades wash, wordmark and subtitles', () => {
    const { tl } = timeline('ring-gap-bar', [101], S);
    const p = project('ring-gap-bar', [101], S);
    expect(tl.final).toEqual(finalFrame(p.layout.bounds, S, '16:9'));
    const b = p.layout.bounds;
    const wF = Math.max((b.maxX - b.minX) * 1.18, (b.maxY - b.minY) * 1.32 * (16 / 9));
    expect(tl.final.w).toBeCloseTo(wF, 9);
    expect(tl.final.y).toBeCloseTo((b.minY + b.maxY) / 2 + 0.075 * wF * (9 / 16), 9);
    const at = (t: number) => cameraAt(tl, t, S);
    expect(at(tl.pullStart - 0.01).wash).toBe(0);
    expect(at(tl.pullStart + 8 * 0.4).wash).toBeCloseTo(0, 9);
    expect(at(tl.pullStart + 8 * 0.65).wash).toBeCloseTo(0.5 * 0.95, 6);
    expect(at(tl.pullEnd + 1).wash).toBe(0.95);
    expect(at(tl.pullEnd - 0.4).wordmark).toBe(0);
    expect(at(tl.pullEnd + 0.2).wordmark).toBeCloseTo(0.5, 9);
    expect(at(tl.pullEnd + 0.8).wordmark).toBeCloseTo(1, 9);
    expect(at(tl.pullEnd + 2).wordmark).toBe(1);
    expect(at(tl.pullStart).subtitles).toBe(1);
    expect(at(tl.pullStart + 0.3).subtitles).toBe(0);
    const end = at(tl.duration);
    expect([end.x, end.y, end.w]).toEqual([tl.final.x, tl.final.y, tl.final.w]);
    expect(firstOfKind(tl, 'pullback')!.t0).toBe(tl.pullStart);
  });

  it('anchors the pull-back to a beat and keeps subtitles up', () => {
    const p = project('bold-h', [60], S);
    const timed = withTimes(p.beats, S, 'fixed');
    const settings = parseSettings({ reveal: { anchorBeat: timed[57]!.id } });
    const tl = buildTimeline({ beats: timed, path: p.plan, layout: p.layout, settings });
    expect(tl.anchored).toBe(true);
    expect(tl.pullStart).toBeCloseTo(timed[57]!.start!, 9);
    expect(tl.issues.filter((i) => i.code === 'notVisited').map((i) => i.beatIndex)).toEqual([
      58, 59,
    ]);
    expect(cameraAt(tl, tl.pullStart + 1, settings).subtitles).toBe(1);
  });

  it('uses fillVertical for 9:16', () => {
    const p = project('bold-h', [60], S);
    const tl = buildTimeline({
      beats: withTimes(p.beats, S, 'fixed'),
      path: p.plan,
      layout: p.layout,
      settings: S,
      aspect: '9:16',
    });
    expect(tl.w0).toBeCloseTo(p.layout.tiles[0]!.w / 0.92, 9);
    expect(tl.final.w).toBeCloseTo(finalFrame(p.layout.bounds, S, '9:16').w, 9);
  });

  it('applies visibility modes', () => {
    const { tl } = timeline('star', [50], S);
    const id = 20;
    const k = [...tl.tileArrival.entries()].find(([t]) => t === id)![1];
    expect(tileVisibility(tl, id, k - 1, 'all')).toEqual({ alpha: 1, sealed: false });
    expect(tileVisibility(tl, id, k - 1, 'appear').alpha).toBe(0);
    expect(tileVisibility(tl, id, k - 0.1, 'appear').alpha).toBe(1);
    expect(tileVisibility(tl, id, k - 0.3, 'sealed').sealed).toBe(true);
    expect(tileVisibility(tl, id, k - 0.2, 'sealed').sealed).toBe(false);
    expect(tileVisibility(tl, id, tl.pullStart + 1, 'sealed')).toEqual({ alpha: 1, sealed: false });
  });

  it('eases like the mockup', () => {
    expect(EASINGS.inOutCubic(0.25)).toBeCloseTo(4 * 0.25 ** 3, 12);
    expect(EASINGS.inOutCubic(0.5)).toBeCloseTo(0.5, 12);
    expect(EASINGS.inOutSine(0.5)).toBeCloseTo(0.5, 12);
  });
});

describe('continuity (M3 acceptance, SPEC §10.5)', () => {
  const cases: Array<[string, string, number[], Settings, 'fixed' | 'estimate']> = [
    ['ring N=101, script acts, fixed', 'ring-gap-bar', [25, 25, 25, 26], SCRIPT, 'fixed'],
    ['quadrants N=60, logo acts (swoops), fixed', 'quadrants', [60], S, 'fixed'],
    ['H N=290, estimates', 'bold-h', [70, 80, 70, 70], SCRIPT, 'estimate'],
    ['wave N=100, 9:16-independent', 'wave', [100], S, 'fixed'],
  ];
  for (const [label, shape, sizes, settings, mode] of cases) {
    it(`holds for ${label}`, () => {
      const { tl } = timeline(shape, sizes, settings, mode);
      const r = continuity(tl, settings);
      expect(r.maxStep).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(r.maxRatio).toBeLessThanOrEqual(0.05 + 1e-9);
    });
  }

  it('holds for the demo script with its real (aligned) timings', () => {
    const built = buildBeats(parseScript(readSample('demo/script.md')), S);
    const t = truth();
    const beats = built.beats.map((b, i) => ({ ...b, start: t[i]!.start, end: t[i]!.end }));
    const a = logo('quadrants');
    const layout = layoutLogo(a, 60, SCRIPT);
    const p = planProjectPath({
      layout,
      palette: a.palette.entries,
      beats,
      scriptActs: built.acts,
      settings: SCRIPT,
      seed: 11,
    });
    const tl = buildTimeline({ beats: p.beats, path: p.plan, layout, settings: SCRIPT });
    const r = continuity(tl, SCRIPT);
    expect(r.maxStep).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(r.maxRatio).toBeLessThanOrEqual(0.05 + 1e-9);
  });
});

describe('golden camera trajectory (M3 acceptance)', () => {
  it('ring at N = 101 with seed 11', async () => {
    const settings = SCRIPT;
    const p = project('ring-gap-bar', [25, 25, 25, 26], settings, 11);
    const beats = withTimes(p.beats, settings, 'fixed');
    const tl = buildTimeline({ beats, path: p.plan, layout: p.layout, settings });
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const samples: Array<[number, number, number, number, string]> = [];
    for (let f = 0; f <= Math.round(tl.duration * 5); f++) {
      const t = f / 5;
      const c = cameraAt(tl, t, settings);
      samples.push([r2(t), r2(c.x), r2(c.y), r2(c.w), c.kind]);
    }
    const golden = {
      what: 'Camera (x, y, w in board units) sampled at 5 fps. Ring sample, N = 101, seed 11, script acts 25/25/25/26, fixed 4.5 s beats, 16:9.',
      tiles: p.layout.tiles.length,
      pitchX: p.layout.pitchX,
      order: p.plan.order,
      moves: p.plan.moves,
      quality: p.plan.quality,
      pullStart: tl.pullStart,
      duration: tl.duration,
      samples: samples.map((s) => s.join(' ')),
    };
    await expect(JSON.stringify(golden, null, 1) + '\n').toMatchFileSnapshot(
      '__golden__/ring-101-seed11.camera.json',
    );

    // A picture of the same trajectory for people (open the SVG in a browser).
    const tileRects = p.layout.tiles
      .map(
        (t) =>
          `<rect x="${(t.x - t.w / 2).toFixed(1)}" y="${(t.y - t.h / 2).toFixed(1)}" width="${t.w.toFixed(1)}" height="${t.h.toFixed(1)}" rx="5" fill="${['#e0523f', '#f0b429', '#2fa36b', '#3b7de0'][p.plan.actOf[p.plan.order.indexOf(t.id)]!]}" fill-opacity="0.35"/>`,
      )
      .join('\n');
    const pos = new Map(p.layout.tiles.map((t) => [t.id, t]));
    const pathD = p.plan.order
      .map((id, i) => `${i ? 'L' : 'M'}${pos.get(id)!.x.toFixed(1)} ${pos.get(id)!.y.toFixed(1)}`)
      .join(' ');
    const centre = samples
      .filter((s) => s[4] !== 'reveal')
      .map((s, i) => `${i ? 'L' : 'M'}${s[1]} ${s[2]}`)
      .join(' ');
    const frames = tl.segments
      .filter((s) => s.kind === 'hold' && s.beat % 10 === 0)
      .map(
        (s) =>
          `<rect x="${(s.from.x - s.from.w / 2).toFixed(1)}" y="${(s.from.y - (s.from.w * 9) / 32).toFixed(1)}" width="${s.from.w.toFixed(1)}" height="${((s.from.w * 9) / 16).toFixed(1)}" fill="none" stroke="#151a22" stroke-width="3"/>`,
      )
      .join('\n');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${p.layout.bounds.minX - 40} ${p.layout.bounds.minY - 40} ${p.layout.bounds.maxX - p.layout.bounds.minX + 80} ${p.layout.bounds.maxY - p.layout.bounds.minY + 80}" width="900">
<title>Ring N=101 seed 11: tiles by act, planned path (grey), camera centre (black), camera frame every 10th beat</title>
<rect x="-1000" y="-1000" width="4000" height="4000" fill="#fafbfc"/>
${tileRects}
<path d="${pathD}" fill="none" stroke="#9aa2af" stroke-width="3" stroke-dasharray="8 6"/>
<path d="${centre}" fill="none" stroke="#151a22" stroke-width="2"/>
${frames}
</svg>
`;
    await expect(svg).toMatchFileSnapshot('__golden__/ring-101-seed11.camera.svg');
  });
});

describe('mid-video peek (SPEC §11 item 3)', () => {
  const PEEK = parseSettings({ acts: { source: 'script' }, reveal: { peek: true } });

  it('is off by default and changes nothing then', () => {
    const { tl } = timeline('ring-gap-bar', [25, 25, 25, 26], SCRIPT);
    expect(tl.peek).toBeNull();
  });

  it('sits inside one hold near peekAt, with the wash at 50% at its peak', () => {
    const { tl } = timeline('ring-gap-bar', [25, 25, 25, 26], PEEK);
    const pk = tl.peek!;
    expect(pk.t1 - pk.t0).toBeCloseTo(3, 9);
    const hold = tl.segments.find((s) => s.kind === 'hold' && s.beat === pk.beat)!;
    expect(pk.t0).toBeGreaterThanOrEqual(hold.t0);
    expect(pk.t1).toBeLessThanOrEqual(hold.t1);
    expect(Math.abs((pk.t0 + pk.t1) / 2 - 0.5 * tl.pullStart)).toBeLessThan(4.5);
    const mid = cameraAt(tl, (pk.t0 + pk.t1) / 2, PEEK);
    expect(mid.wash).toBeCloseTo(0.5 * PEEK.reveal.washStrength, 6);
    expect(mid.w).toBeGreaterThan(5 * tl.w0);
    expect(mid.beat).toBe(pk.beat);
    // Back on the tile afterwards.
    const after = cameraAt(tl, pk.t1 + 0.01, PEEK);
    expect(after.w).toBeLessThan(tl.w0);
    expect(cameraAt(tl, pk.t0 - 0.01, PEEK).wash).toBe(0);
  });

  for (const [label, shape, sizes] of [
    ['ring N=101', 'ring-gap-bar', [25, 25, 25, 26]],
    ['H N=290', 'bold-h', [70, 80, 70, 70]],
  ] as const) {
    it(`keeps continuity on the ${label}`, () => {
      const { tl } = timeline(shape, [...sizes], PEEK);
      expect(tl.peek!.amount).toBeGreaterThan(0.5);
      const r = continuity(tl, PEEK);
      expect(r.maxStep).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(r.maxRatio).toBeLessThanOrEqual(0.05 + 1e-9);
    });
  }

  it('shortens or skips the peek when no hold is long enough', () => {
    const fast = parseSettings({
      acts: { source: 'script' },
      reveal: { peek: true },
      timing: { fixedHold: 2.6 },
    });
    const { tl } = timeline('ring-gap-bar', [25, 25, 25, 26], fast);
    expect(tl.peek!.t1 - tl.peek!.t0).toBeLessThan(3);
    expect(tl.issues.some((i) => i.code === 'peekShort')).toBe(true);
    const tooFast = parseSettings({
      acts: { source: 'script' },
      reveal: { peek: true },
      timing: { fixedHold: 1.5 },
    });
    const r = timeline('ring-gap-bar', [25, 25, 25, 26], tooFast);
    expect(r.tl.peek).toBeNull();
    expect(r.tl.issues.some((i) => i.code === 'peekSkipped')).toBe(true);
  });

  it('reports reveal progress separately from the wash', () => {
    const s = parseSettings({ acts: { source: 'script' }, reveal: { washStrength: 0 } });
    const { tl } = timeline('ring-gap-bar', [25, 25, 25, 26], s);
    const end = cameraAt(tl, tl.pullEnd + 0.5, s);
    expect(end.reveal).toBe(1);
    expect(end.wash).toBe(0);
  });
});

describe('freeze ending (a Part I that ends on a cliffhanger)', () => {
  it('has no pull-back: the last beat holds, pushes in and darkens', () => {
    const S = parseSettings({ reveal: { ending: 'freeze', freezeHold: 3 } });
    const { tl } = timeline('quadrants', [5, 5], S);
    expect(tl.freeze).toBe(true);
    expect(tl.segments.some((s) => s.kind === 'pullback' || s.kind === 'reveal')).toBe(false);
    const last = tl.segments.at(-1)!;
    expect(last.kind).toBe('hold');
    expect(last.t1 - last.t0).toBeCloseTo(3, 6);
    expect(tl.duration).toBeCloseTo(last.t1, 6);
    const end = cameraAt(tl, tl.duration, S);
    expect(end.reveal).toBe(0);
    expect(end.wordmark).toBe(0);
    expect(end.subtitles).toBe(1);
    expect(end.darken).toBeGreaterThan(0.4);
    expect(end.w).toBeLessThan(cameraAt(tl, last.t0, S).w);
    expect(cameraAt(tl, last.t0 - 0.5, S).darken).toBe(0);
  });
});

describe('row-by-row path order', () => {
  const ROWS = parseSettings({ acts: { source: 'script' }, path: { order: 'rows' } });
  const ROWS_LOGO = parseSettings({ path: { order: 'rows' } });
  /** A plain 4 × 3 grid of tall tiles (a Short's grid logo), ids shuffled so order is not free. */
  const grid = () => {
    const ids = [7, 2, 11, 0, 5, 9, 1, 4, 10, 3, 8, 6];
    return ids.map((id, i) => ({
      id,
      x: (i % 3) * 120 + 60,
      y: Math.floor(i / 3) * 220 + 110,
      w: 100,
      h: 200,
      coverage: 1,
      colourId: 'c0',
    }));
  };
  const plan = (pins: Pin[] = [], seed = 11) => {
    const tiles = grid();
    return planPath({
      tiles,
      pitchX: 120,
      acts: [{ id: 'a', size: tiles.length }],
      beatIds: tiles.map((_, i) => `b_${i}`),
      pins,
      seed,
      settings: ROWS.path,
    });
  };

  it('goes row by row, each row left to right, from the top-left tile', () => {
    expect(plan().order).toEqual([7, 2, 11, 0, 5, 9, 1, 4, 10, 3, 8, 6]);
    // Each row starts at its leftmost tile (not a snake): the wraps go back left.
    const p = plan();
    expect(p.moves.filter((m) => m === 'nudge')).toHaveLength(8);
    expect(p.quality.longMoves).toBe(0);
  });

  it('is deterministic and ignores the seed', () => {
    expect(plan([], 11).order).toEqual(plan([], 11).order);
    expect(plan([], 99).order).toEqual(plan([], 11).order);
  });

  it('still honours pins', () => {
    const p = plan([{ beatId: 'b_0', tileId: 6 }]);
    expect(p.order[0]).toBe(6);
    // The tile that was first moves to the pinned tile's old place; the rest keep row order.
    expect(p.order).toEqual([6, 2, 11, 0, 5, 9, 1, 4, 10, 3, 8, 7]);
  });

  it('orders real layouts by rows in both act modes, and keeps acts contiguous', () => {
    for (const settings of [ROWS, ROWS_LOGO]) {
      const p = project('quadrants', [14, 17, 15, 14], settings);
      const byId = new Map(p.layout.tiles.map((t) => [t.id, t]));
      expect([...p.plan.order].sort((x, y) => x - y)).toEqual(p.layout.tiles.map((t) => t.id));
      if (settings === ROWS) {
        const first = byId.get(p.plan.order[0]!)!;
        const minY = Math.min(...p.layout.tiles.map((t) => t.y));
        expect(first.y - minY).toBeLessThan(first.h / 2);
        for (let k = 1; k < p.plan.order.length; k++) {
          const a = byId.get(p.plan.order[k - 1]!)!;
          const b = byId.get(p.plan.order[k]!)!;
          // Either along the row to the right, or down to a later row.
          if (Math.abs(b.y - a.y) <= a.h / 2) expect(b.x).toBeGreaterThan(a.x);
          else expect(b.y).toBeGreaterThan(a.y);
        }
      }
    }
  });

  it('keeps continuity through the row wraps with no fast-move flags (9:16)', () => {
    const settings = parseSettings({
      acts: { source: 'script' },
      path: { order: 'rows' },
      export: { aspect: '9:16' },
      reveal: { shape: 'uniform' },
    });
    for (const [shape, n] of [
      ['quadrants', 24],
      ['wave', 40],
    ] as const) {
      const p = project(shape, [n], settings);
      const beats = withTimes(p.beats, settings, 'fixed');
      const tl = buildTimeline({ beats, path: p.plan, layout: p.layout, settings, aspect: '9:16' });
      expect(tl.issues.filter((i) => i.code === 'fastMove')).toEqual([]);
      const r = continuity(tl, settings);
      expect(r.maxStep).toBeLessThanOrEqual(0.2 + 1e-9);
      expect(r.maxRatio).toBeLessThanOrEqual(0.05 + 1e-9);
    }
  });
});
