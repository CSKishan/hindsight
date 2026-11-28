import {
  getPreset,
  PRESETS,
  resolveStyle,
  type SubtitleCue,
  buildBeats,
  buildTimeline,
  chunkSubtitles,
  cueOptions,
  parseScript,
  parseSettings,
  placeholderScript,
  planProjectPath,
  resolveActiveStyle,
  type Settings,
  type SettingsInput,
  type Tile,
  withTimes,
} from '@hindsight/core';
import { describe, expect, it } from 'vitest';
import {
  coverRect,
  type Derived,
  drawSubtitle,
  parseShadows,
  hexToRgb,
  directorTransform,
  hitTestDirector,
  type ImageAsset,
  lineRuns,
  parseShadow,
  pickMip,
  renderDirector,
  renderFrame,
  renderThumbnail,
  visibleTiles,
  type RenderContext,
  type RenderProject,
  truncate,
  VERSION,
} from './index.ts';

/** A 2D context that records calls; measureText uses 0.5 em per character. */
function mockContext() {
  const calls: Array<{ op: string; args: unknown[]; font?: string; alpha?: number }> = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', globalAlpha: 1 };
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === 'measureText')
        return (text: string) => {
          const size = Number(/(\d+(?:\.\d+)?)px/.exec(String(target.font))?.[1] ?? 10);
          return { width: text.length * size * 0.5 };
        };
      return (...args: unknown[]) => {
        calls.push({
          op: prop,
          args,
          font: String(target.font),
          alpha: Number(target.globalAlpha),
        });
      };
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as RenderContext;
  const texts = () => calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
  return { ctx, calls, texts };
}

/** A 6×4 grid board with N = 24 placeholder beats in 2 acts, fixed 4.5 s beats. */
function fixture(extra: SettingsInput = {}) {
  const settings: Settings = parseSettings({ acts: { source: 'script' }, ...extra });
  const tiles: Tile[] = [];
  const w = 160;
  const h = 90;
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 6; c++)
      tiles.push({
        id: tiles.length,
        x: c * 172 + (r % 2 ? 86 : 0),
        y: r * 100,
        w,
        h,
        coverage: 1,
        colourId: 'c1',
      });
  const bounds = {
    minX: -80,
    minY: -45,
    maxX: 5 * 172 + 86 + 80,
    maxY: 300 + 45,
  };
  const layout = { tiles, bounds, pitchX: 172, pitchY: 100 };
  const palette = [{ id: 'c1', hex: '#151a22', share: 1 }];
  const built = buildBeats(parseScript(placeholderScript(24, 2)), settings);
  built.beats[0]!.label = '1871';
  built.beats[3]!.text =
    'A long placeholder that goes on and on well past the sixty character limit.';
  const p = planProjectPath({
    layout,
    palette,
    beats: built.beats,
    scriptActs: built.acts,
    settings,
    seed: 11,
  });
  const beats = withTimes(p.beats, settings, 'fixed');
  const timeline = buildTimeline({ beats, path: p.plan, layout, settings });
  const style = resolveActiveStyle(settings, '16:9')!;
  const cues = chunkSubtitles(beats, undefined, cueOptions(style, settings));
  const derived: Derived = { layout, path: p.plan, beats, acts: p.acts, timeline, cues };
  const project: RenderProject = { settings, palette, pins: [] };
  return { derived, project, settings };
}

const target = { width: 1920, height: 1080, quality: 'preview' as const, subtitles: true };

describe('render', () => {
  it('re-exports the core version', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('fills the board first and culls tiles out of view', () => {
    const { derived, project } = fixture();
    const m = mockContext();
    const hold = renderFrame(m.ctx, project, derived, {}, 1, target);
    expect(m.calls.find((c) => c.op.startsWith('fill'))).toMatchObject({
      op: 'fillRect',
      args: [0, 0, 1920, 1080],
    });
    expect(hold.drawn).toBeGreaterThan(0);
    expect(hold.drawn).toBeLessThan(24);
    const end = renderFrame(
      mockContext().ctx,
      project,
      derived,
      {},
      derived.timeline.duration,
      target,
    );
    expect(end.drawn).toBe(24);
    expect(end.camera.kind).toBe('reveal');
  });

  it('draws placeholders with the beat number and at most 60 characters of text', () => {
    const { derived, project } = fixture();
    const k = derived.beats.findIndex((b) => b.text.startsWith('A long placeholder'));
    const m = mockContext();
    renderFrame(m.ctx, project, derived, {}, derived.timeline.arrivals[k]! + 0.5, target);
    expect(m.texts()).toContain(`#${derived.beats[k]!.number}`);
    // Placeholder body text is 8.5 bu DM Sans (the caption is much larger).
    const body = m.calls
      .filter((c) => c.op === 'fillText' && c.font!.startsWith('500 8.5px'))
      .map((c) => String(c.args[0]))
      .filter((t) => /long placeholder|sixty|character/.test(t))
      .join(' ');
    expect(body.length).toBeGreaterThan(10);
    expect(body.replace('…', '').length).toBeLessThanOrEqual(60);
    expect(truncate('a'.repeat(80), 60)).toHaveLength(61);
  });

  it('applies visibility modes, and shows every tile during the reveal', () => {
    const sealed = fixture({ visibility: { mode: 'sealed' } });
    const m = mockContext();
    renderFrame(m.ctx, sealed.project, sealed.derived, {}, 0.5, target);
    expect(m.texts()).toContain('?');
    const r = mockContext();
    renderFrame(
      r.ctx,
      sealed.project,
      sealed.derived,
      {},
      sealed.derived.timeline.duration,
      target,
    );
    expect(r.texts()).not.toContain('?');

    const appear = fixture({ visibility: { mode: 'appear' } });
    const a = mockContext();
    const t = appear.derived.timeline.arrivals[1]! - 1.5;
    renderFrame(a.ctx, appear.project, appear.derived, {}, t, target);
    // The next beat's tile is still invisible, so its number isn't drawn.
    expect(a.texts()).not.toContain(`#${appear.derived.beats[1]!.number}`);
    expect(a.texts()).toContain(`#${appear.derived.beats[0]!.number}`);
  });

  it('draws the wash and the wordmark at the reveal', () => {
    const { derived, project } = fixture({ reveal: { wordmarkText: 'Gull Point' } });
    const m = mockContext();
    const info = renderFrame(m.ctx, project, derived, {}, derived.timeline.duration, target);
    expect(info.camera.wash).toBeCloseTo(0.95, 9);
    expect(m.texts()).toContain('Gull Point');
    // Placeholder fills blend the wash in: at full wash, 95% logo ink (#151a22) over the act tint.
    const fills = new Set<string>();
    const proxy = new Proxy(m.ctx, {
      set(target, prop, value) {
        if (prop === 'fillStyle') fills.add(String(value));
        return Reflect.set(target, prop, value);
      },
    });
    renderFrame(proxy, project, derived, {}, derived.timeline.duration, target);
    const act = hexToRgb(derived.acts[0]!.colourHex);
    const board = [250, 251, 252]; // #fafbfc
    const tint = [0, 1, 2].map((i) => board[i]! + (act[i]! - board[i]!) * 0.35);
    const ink = [21, 26, 34];
    const want = `rgb(${[0, 1, 2].map((i) => Math.round(tint[i]! + (ink[i]! - tint[i]!) * 0.95)).join(',')})`;
    expect(fills).toContain(want);
    const early = mockContext();
    renderFrame(early.ctx, project, derived, {}, 1, target);
    expect(early.texts()).not.toContain('Gull Point');
  });

  it('draws the caption with its label chip on the first cue of a beat, and hides it at the pull-back', () => {
    const { derived, project } = fixture();
    const chip = (m: ReturnType<typeof mockContext>) =>
      m.calls.some((c) => c.op === 'fillText' && c.args[0] === '1871' && c.font!.startsWith('600'));
    const m = mockContext();
    const info = renderFrame(m.ctx, project, derived, {}, 0.5, target);
    expect(info.cue).toBe(0);
    expect(chip(m)).toBe(true);
    expect(m.texts().some((t) => t.includes('Placeholder scene 1'))).toBe(true);
    const off = mockContext();
    renderFrame(off.ctx, project, derived, {}, 0.5, { ...target, subtitles: false });
    expect(chip(off)).toBe(false);
    const pull = mockContext();
    renderFrame(pull.ctx, project, derived, {}, derived.timeline.pullStart + 1, target);
    const caption = (m: ReturnType<typeof mockContext>) =>
      m.calls.some((c) => c.op === 'fillText' && c.font!.startsWith('700'));
    expect(caption(m)).toBe(true);
    expect(caption(pull)).toBe(false);
  });

  it('cover-fits images and picks mips by on-screen size', () => {
    const src = (w: number) => ({ width: w }) as unknown as CanvasImageSource;
    const asset: ImageAsset = {
      width: 1920,
      height: 1080,
      levels: [
        { width: 128, height: 72, source: src(128), full: false },
        { width: 512, height: 288, source: src(512), full: false },
        { width: 1920, height: 1080, source: src(1920), full: true },
      ],
    };
    expect(pickMip(asset, 80, 'preview')!.width).toBe(128);
    expect(pickMip(asset, 120, 'preview')!.width).toBe(512);
    expect(pickMip(asset, 1500, 'preview')!.width).toBe(512);
    expect(pickMip(asset, 1500, 'final')!.width).toBe(1920);
    expect(coverRect(1000, 1000, 16, 9)).toEqual({ sx: 0, sy: 218.75, sw: 1000, sh: 562.5 });

    const { derived, project } = fixture();
    const m = mockContext();
    const images = new Map([[derived.beats[0]!.id, asset]]);
    renderFrame(m.ctx, project, derived, { images }, 1, target);
    const draw = m.calls.find((c) => c.op === 'drawImage')!;
    expect((draw.args[0] as { width: number }).width).toBe(512);
    const f = mockContext();
    renderFrame(f.ctx, project, derived, { images }, 1, { ...target, quality: 'final' });
    expect((f.calls.find((c) => c.op === 'drawImage')!.args[0] as { width: number }).width).toBe(
      1920,
    );
  });

  it('maps director clicks back to tiles', () => {
    const { derived, project } = fixture();
    const tr = directorTransform(derived, 600, 600);
    for (const tile of derived.layout.tiles) {
      const px = 300 + (tile.x - tr.cx) * tr.s;
      const py = 300 + (tile.y - tr.cy) * tr.s;
      expect(hitTestDirector(derived, tr, px, py)).toBe(tile.id);
    }
    expect(hitTestDirector(derived, tr, 1, 1)).toBeNull();
    const m = mockContext();
    renderDirector(m.ctx, { ...project, pins: [] }, derived, 10, { width: 600, height: 600 });
    // Act badges 1 and 2.
    expect(m.texts()).toEqual(['1', '2']);
  });

  it('splits cue lines into emphasis runs and parses shadows', () => {
    const runs = lineRuns({ lines: ['a big lens', 'on top'], emphasis: [[6, 10]] });
    expect(runs).toEqual([
      [
        { text: 'a big ', emph: false },
        { text: 'lens', emph: true },
      ],
      [{ text: 'on top', emph: false }],
    ]);
    expect(parseShadow('none')).toBeNull();
    expect(parseShadow('0 2px 10px rgba(0,0,0,.55)')).toEqual({
      x: 0,
      y: 2,
      blur: 10,
      colour: 'rgba(0,0,0,.55)',
    });
  });

  describe('subtitle presets (M5)', () => {
    const cue: SubtitleCue = {
      id: 1,
      beatId: 'b',
      start: 10,
      end: 13,
      lines: ['the lens was as tall', 'as a man'],
      emphasis: [[4, 8]],
      label: '1871',
      words: ['the', 'lens', 'was', 'as', 'tall', 'as', 'a', 'man'].map((text, i) => ({
        text,
        start: 10 + i * 0.3,
        end: 10.25 + i * 0.3,
      })),
    };
    const draw = (id: string, aspect: '16:9' | '9:16', t: number, showLabel = true) => {
      const m = mockContext();
      const W = aspect === '16:9' ? 1920 : 1080;
      const H = aspect === '16:9' ? 1080 : 1920;
      drawSubtitle(m.ctx, cue, resolveStyle(getPreset(id)!, aspect), {
        width: W,
        height: H,
        t,
        opacity: 1,
        actColour: '#2fa36b',
        showLabel,
      });
      return { ...m, W, H };
    };
    const filled = (m: ReturnType<typeof mockContext>) =>
      m.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));

    for (const p of PRESETS)
      for (const aspect of ['16:9', '9:16'] as const)
        it(`${p.name} draws its words at ${aspect}`, () => {
          const m = draw(p.id, aspect, 12.9);
          const words = filled(m);
          const want = p.case === 'upper' ? 'LENS' : 'lens';
          expect(words).toContain(want);
          // Text stays inside the frame and, for Shorts, out of the area the Shorts UI covers.
          for (const c of m.calls.filter((k) => k.op === 'fillText')) {
            const [, x, y] = c.args as [string, number, number];
            expect(x).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(m.H);
            if (p.safeArea === 'shorts9x16' && aspect === '9:16')
              expect(y).toBeLessThanOrEqual(0.8 * m.H);
          }
        });

    it('karaoke lights the current word in the act colour and dims words to come', () => {
      const m = mockContext();
      const fills: Array<[string, unknown, number]> = [];
      const proxy = new Proxy(m.ctx, {
        get(target, prop) {
          if (prop === 'fillText')
            return (text: string) =>
              fills.push([
                text,
                Reflect.get(target, 'fillStyle'),
                Number(Reflect.get(target, 'globalAlpha')),
              ]);
          return Reflect.get(target, prop);
        },
      });
      drawSubtitle(proxy, cue, resolveStyle(getPreset('karaoke')!, '16:9'), {
        width: 1920,
        height: 1080,
        t: 10.4, // "lens" is being spoken
        opacity: 1,
        actColour: '#2fa36b',
        showLabel: false,
      });
      expect(fills.find((f) => f[0] === 'lens')![1]).toBe('#2fa36b');
      expect(fills.find((f) => f[0] === 'the')![1]).toBe('#ffffff');
      expect(fills.find((f) => f[0] === 'man')![2]).toBeCloseTo(0.55, 9);
    });

    it('typewriter types words in sync and shows a caret', () => {
      const m = draw('typewriter', '16:9', 10.42);
      const words = filled(m);
      expect(words).toContain('the');
      expect(words.some((w) => w.length < 4 && 'lens'.startsWith(w))).toBe(true);
      expect(words).not.toContain('man');
    });

    it('lower third puts the label chip above the bar', () => {
      const m = draw('lower-third', '16:9', 11);
      const label = m.calls.find((c) => c.op === 'fillText' && c.args[0] === '1871')!;
      const firstWord = m.calls.find((c) => c.op === 'fillText' && c.args[0] === 'the')!;
      expect(label.args[2] as number).toBeLessThan(firstWord.args[2] as number);
      expect(draw('lower-third', '16:9', 11, false).texts()).not.toContain('1871');
    });

    it('pop words scales in over 120 ms', () => {
      const m = draw('pop-words', '9:16', 10.03);
      expect(m.calls.find((c) => c.op === 'scale')!.args[0] as number).toBeLessThan(1);
      expect(filled(m)).toContain('LENS');
    });

    it('parses shadows in em and px', () => {
      expect(parseShadows('0 0.05em 0.3em rgba(0,0,0,.9), 0 0 0.12em #000', 100, 2)).toEqual([
        { x: 0, y: 5, blur: 30, colour: 'rgba(0,0,0,.9)' },
        { x: 0, y: 0, blur: 12, colour: '#000' },
      ]);
      expect(parseShadows('0 2px 4px #000', 50, 2)[0]).toMatchObject({ y: 4, blur: 8 });
    });
  });

  it('lists the tiles in view with their on-screen width, as renderFrame culls them', () => {
    const { derived, project } = fixture();
    for (const t of [1, 20, derived.timeline.pullStart + 4, derived.timeline.duration]) {
      const info = renderFrame(mockContext().ctx, project, derived, {}, t, target);
      const vis = visibleTiles(project, derived, t, target);
      expect(vis).toHaveLength(info.drawn);
      const w = (derived.layout.tiles[0]!.w * 1920) / info.camera.w;
      for (const v of vis) expect(v.screenWidth).toBeCloseTo(w, 9);
    }
  });

  it('draws the slot map with numbers and no camera frame', () => {
    const { derived, project } = fixture();
    const m = mockContext();
    renderDirector(m.ctx, project, derived, derived.timeline.pullStart, {
      width: 4096,
      height: 2048,
      numbers: true,
      camera: false,
    });
    expect(m.calls.filter((c) => c.op === 'strokeRect')).toHaveLength(0);
    const numbers = m.texts().filter((x) => /^\d+$/.test(x));
    // 24 beat numbers plus the act badges 1 and 2.
    expect(numbers).toHaveLength(26);
    const withCamera = mockContext();
    renderDirector(withCamera.ctx, project, derived, 10, { width: 600, height: 600 });
    expect(withCamera.calls.filter((c) => c.op === 'strokeRect')).toHaveLength(2);
  });

  it('is deterministic', () => {
    const { derived, project } = fixture();
    const a = mockContext();
    const b = mockContext();
    renderFrame(a.ctx, project, derived, {}, 7.3, target);
    renderFrame(b.ctx, project, derived, {}, 7.3, target);
    expect(a.calls).toEqual(b.calls);
  });

  describe('Uniform reveal', () => {
    const art = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) };

    it('draws exactly like Free where it can’t composite (no OffscreenCanvas)', () => {
      const free = fixture();
      const uni = fixture({ reveal: { shape: 'uniform' } });
      const a = mockContext();
      const b = mockContext();
      const t = free.derived.timeline.duration;
      renderFrame(a.ctx, free.project, { ...free.derived, logo: art }, {}, t, target);
      renderFrame(b.ctx, uni.project, { ...uni.derived, logo: art }, {}, t, target);
      expect(b.calls).toEqual(a.calls);
    });

    it('cuts the tiles to the logo and tints them with it at the reveal, and only then', () => {
      const layers: ReturnType<typeof mockContext>[] = [];
      class FakeCanvas {
        readonly m = mockContext();
        constructor(
          public width: number,
          public height: number,
        ) {
          layers.push(this.m);
        }
        getContext() {
          return this.m.ctx;
        }
      }
      const g = globalThis as Record<string, unknown>;
      const saved = { oc: g.OffscreenCanvas, id: g.ImageData };
      g.OffscreenCanvas = FakeCanvas;
      g.ImageData = class {
        constructor(
          public data: Uint8ClampedArray,
          public width: number,
          public height: number,
        ) {}
      };
      try {
        const { derived, project } = fixture({ reveal: { shape: 'uniform' } });
        const d = { ...derived, logo: { ...art, data: new Uint8ClampedArray(64) } };
        const early = mockContext();
        renderFrame(early.ctx, project, d, {}, 1, target);
        expect(layers).toHaveLength(0);

        const end = mockContext();
        renderFrame(end.ctx, project, d, {}, d.timeline.duration, target);
        // The logo art, the tile layer and the mask layer.
        expect(layers).toHaveLength(3);
        const [, tiles, mask] = layers as [
          unknown,
          ReturnType<typeof mockContext>,
          ReturnType<typeof mockContext>,
        ];
        // Tiles go to their own layer, not the frame.
        expect(tiles.calls.some((c) => c.op === 'fill' || c.op === 'drawImage')).toBe(true);
        // The frame gets the logo underneath and the finished layer on top.
        expect(end.calls.filter((c) => c.op === 'drawImage')).toHaveLength(2);
        expect(mask.calls.some((c) => c.op === 'drawImage')).toBe(true);
        expect(tiles.ctx.globalCompositeOperation).toBe('source-over');
      } finally {
        g.OffscreenCanvas = saved.oc;
        g.ImageData = saved.id;
      }
    });
  });

  it('frames a thumbnail with the logo to one side and the title beside it', () => {
    const { derived, project } = fixture({ reveal: { wordmarkText: 'Gull Point' } });
    const left = mockContext();
    renderThumbnail(
      left.ctx,
      project,
      derived,
      {},
      {
        width: 1280,
        height: 720,
        layout: 'left',
        title: 'The Lamp at Gull Point',
      },
    );
    // The title replaces the wordmark, on the right half.
    expect(left.texts()).not.toContain('Gull Point');
    const title = left.calls.filter((c) => c.op === 'fillText');
    expect(title.map((c) => c.args[0]).join(' ')).toBe('The Lamp at Gull Point');
    expect(title.every((c) => (c.args[1] as number) > 640)).toBe(true);
    const right = mockContext();
    renderThumbnail(
      right.ctx,
      project,
      derived,
      {},
      {
        width: 1280,
        height: 720,
        layout: 'right',
        title: 'The Lamp at Gull Point',
      },
    );
    const t2 = right.calls.filter((c) => c.op === 'fillText');
    expect(t2.every((c) => (c.args[1] as number) < 640)).toBe(true);
  });
});
