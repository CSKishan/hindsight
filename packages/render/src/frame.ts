/**
 * renderFrame (SPEC §11): the one renderer for preview and export. Draw order: board and dot
 * grid, tiles in view (with visibility modes and the wash), then the screen layer (subtitles and
 * the wordmark).
 */
import {
  type CameraState,
  cameraAt,
  resolveActiveStyle,
  type ResolvedStyle,
  getPreset,
  resolveStyle,
  type SubtitleCue,
  type SubtitleStyle,
  tileVisibility,
} from '@hindsight/core';
import { cueAt, type Scene, sceneFor } from './scene.ts';
import { drawSubtitle } from './subtitles.ts';
import { drawTile } from './tiles.ts';
import { drawMosaic } from './mosaic.ts';
import { drawUniform } from './uniform.ts';
import { drawEndCard, endCardStart } from './endcard.ts';
import type { Assets, Derived, RenderContext, RenderProject, RenderTarget } from './types.ts';
import { fontStack } from './util.ts';

/** Dot-grid spacing as a share of the tile width (the mockup: 40 bu dots on 160 bu tiles). */
const DOT_STEP = 0.25;
/** The grid only draws when its on-screen spacing is at least this many CSS pixels. */
const DOT_MIN_PX = 9;

export interface FrameInfo {
  camera: CameraState;
  /** Tiles drawn after culling. */
  drawn: number;
  /** Index of the cue on screen, or -1. */
  cue: number;
}

export function renderFrame(
  ctx: RenderContext,
  project: RenderProject,
  derived: Derived,
  assets: Assets,
  t: number,
  target: RenderTarget,
): FrameInfo {
  const { settings } = project;
  const tl = derived.timeline;
  const scene = sceneFor(project, derived);
  const cam = withOverride(cameraAt(tl, t, settings), target.camera);
  const W = target.width;
  const H = target.height;
  const pr = target.pixelRatio ?? 1;
  const z = W / cam.w;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = settings.look.boardColour;
  ctx.fillRect(0, 0, W, H);

  ctx.translate(W / 2, H / 2);
  ctx.scale(z, z);
  ctx.translate(-cam.x, -cam.y);
  const visH = (cam.w * H) / W;
  if (settings.look.dotGrid) drawDots(ctx, cam, visH, z, pr, scene.tileW * DOT_STEP);

  // Cull with a one-tile margin.
  const tw = scene.tileW;
  const x0 = cam.x - cam.w / 2 - tw;
  const x1 = cam.x + cam.w / 2 + tw;
  const y0 = cam.y - visH / 2 - tw;
  const y1 = cam.y + visH / 2 + tw;
  const mode = settings.visibility.mode;
  let drawn = 0;
  const drawTiles = (c: RenderContext, wash: number, alphaScale = 1) => {
    drawn = 0;
    for (const st of scene.tiles) {
      const { tile } = st;
      if (tile.x < x0 || tile.x > x1 || tile.y < y0 || tile.y > y1) continue;
      const v = tileVisibility(tl, tile.id, t, mode);
      drawTile(c, st, settings.look, assets.images?.get(st.beat.id), {
        z,
        pr,
        alpha: v.alpha * alphaScale,
        sealed: v.sealed && cam.reveal < 0.01,
        reveal: cam.reveal,
        wash,
        quality: target.quality,
      });
      drawn++;
    }
  };
  const pull =
    tl.freeze || t <= tl.pullStart
      ? 0
      : Math.min(1, (t - tl.pullStart) / Math.max(1e-6, tl.pullEnd - tl.pullStart));
  const mosaic =
    settings.reveal.shape === 'mosaic' &&
    pull > 0 &&
    !!derived.logo &&
    drawMosaic(
      ctx,
      derived.logo,
      scene.tiles,
      assets.images,
      { W, H, z, x: cam.x, y: cam.y },
      {
        pull,
        reveal: cam.reveal,
        wash: cam.wash,
        cells: settings.reveal.mosaicCells,
        outside: settings.reveal.mosaicOutside || settings.look.boardColour,
        quality: target.quality,
        base: (c, a) => drawTiles(c, 0, a),
      },
    );
  const uniform =
    !mosaic &&
    (settings.reveal.shape === 'uniform' || settings.reveal.shape === 'mosaic') &&
    cam.reveal > 0.001 &&
    !!derived.logo &&
    drawUniform(ctx, derived.logo, { W, H, z, x: cam.x, y: cam.y }, cam.reveal, cam.wash, (c) =>
      drawTiles(c, 0),
    );
  if (!uniform && !mosaic) drawTiles(ctx, cam.wash);

  // Screen layer.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (cam.darken > 0) {
    ctx.fillStyle = `rgba(0,0,0,${cam.darken})`;
    ctx.fillRect(0, 0, W, H);
  }
  let cue = -1;
  // Resolved whether or not subtitles are drawn, so the end card sits in the same place either way.
  const style = subtitleStyle(project, tl.aspect);
  if (target.subtitles && cam.subtitles > 0) {
    cue = cueAt(derived.cues, t);
    if (style && cue >= 0) {
      const c = derived.cues[cue] as SubtitleCue;
      drawSubtitle(ctx, c, style, {
        width: W,
        height: H,
        t,
        opacity: cam.subtitles,
        actColour: actColourFor(scene, derived, c.beatId),
        showLabel: scene.firstCueOfBeat.get(c.beatId) === cue,
      });
    }
  }
  if (target.wordmark !== false) drawWordmark(ctx, project, cam.wordmark, W, H);
  const cardAt = endCardStart(derived.cues, settings.reveal, tl);
  if (t >= cardAt) {
    // Bottom-right: above the band where bottom subtitles sit (room for two lines) while they show.
    const bandTop =
      style && style.position === 'bottom'
        ? H - (style.offsetPct / 100) * H - 2 * style.lineHeight * (style.sizePct / 100) * H
        : undefined;
    drawEndCard(ctx, settings.reveal, W, H, t - cardAt, {
      imageStyle: settings.prompts.imageStyle,
      ...(bandTop !== undefined ? { bandTop } : {}),
      subtitles: cam.subtitles,
    });
  }
  ctx.restore();
  return { camera: cam, drawn, cue };
}

function withOverride(cam: CameraState, o: RenderTarget['camera']): CameraState {
  if (!o) return cam;
  const out = { ...cam };
  if (o.x !== undefined) out.x = o.x;
  if (o.y !== undefined) out.y = o.y;
  if (o.w !== undefined) out.w = o.w;
  return out;
}

/**
 * Tiles in view at t, with their on-screen width in device pixels (same culling as renderFrame).
 * The export uses it to decode full-size images only for tiles that are shown large.
 */
export function visibleTiles(
  project: RenderProject,
  derived: Derived,
  t: number,
  target: Pick<RenderTarget, 'width' | 'height'>,
): Array<{ beatId: string; screenWidth: number }> {
  const scene = sceneFor(project, derived);
  const cam = cameraAt(derived.timeline, t, project.settings);
  const z = target.width / cam.w;
  const visH = (cam.w * target.height) / target.width;
  const tw = scene.tileW;
  const out: Array<{ beatId: string; screenWidth: number }> = [];
  for (const st of scene.tiles) {
    const { tile } = st;
    if (Math.abs(tile.x - cam.x) > cam.w / 2 + tw || Math.abs(tile.y - cam.y) > visH / 2 + tw)
      continue;
    out.push({ beatId: st.beat.id, screenWidth: tile.w * z });
  }
  return out;
}

const NO_STYLES: readonly SubtitleStyle[] = [];
const styleCache = new WeakMap<object, WeakMap<object, Map<string, ResolvedStyle | null>>>();

/** The active style for the aspect: a preset or one of the project's custom styles. */
function subtitleStyle(project: RenderProject, aspect: '16:9' | '9:16'): ResolvedStyle | null {
  const styles = project.styles ?? NO_STYLES;
  let bySettings = styleCache.get(project.settings);
  if (!bySettings) {
    bySettings = new WeakMap();
    styleCache.set(project.settings, bySettings);
  }
  let m = bySettings.get(styles);
  if (!m) {
    m = new Map();
    bySettings.set(styles, m);
  }
  const hit = m.get(aspect);
  if (hit !== undefined) return hit;
  let style = resolveActiveStyle(project.settings, aspect, undefined, styles) ?? null;
  if (!style) {
    const pill = getPreset('clean-pill');
    style = pill ? resolveStyle(pill, aspect, 42) : null;
  }
  m.set(aspect, style);
  return style;
}

function actColourFor(scene: Scene, derived: Derived, beatId: string): string {
  const beat = derived.beats.find((b) => b.id === beatId);
  const act = derived.acts.find((a) => a.id === beat?.actId);
  return act?.colourHex ?? scene.tiles[0]?.actColour ?? '#f0b429';
}

function drawDots(
  c: RenderContext,
  cam: { x: number; y: number; w: number },
  visH: number,
  z: number,
  pr: number,
  step: number,
): void {
  if ((z * step) / pr < DOT_MIN_PX) return;
  const x0 = cam.x - cam.w / 2;
  const y0 = cam.y - visH / 2;
  const r = (1.2 * pr) / z;
  const pattern = dotPattern(c, step, r, z);
  if (pattern) {
    // One fill with a repeating pattern: the cost no longer grows with the number of dots.
    c.fillStyle = pattern;
    c.fillRect(x0, y0, cam.w, visH);
    return;
  }
  c.fillStyle = DOT_COLOUR;
  c.beginPath();
  for (let gx = Math.floor(x0 / step) * step; gx <= x0 + cam.w; gx += step)
    for (let gy = Math.floor(y0 / step) * step; gy <= y0 + visH; gy += step)
      c.rect(gx - r, gy - r, 2 * r, 2 * r);
  c.fill();
}

const DOT_COLOUR = 'rgba(27,35,48,0.14)';
let cell: OffscreenCanvas | null = null;

/**
 * A tile with one dot at its centre, mapped onto `step` board units so dots sit on multiples of
 * `step` (as in the path fallback). The tile is about one on-screen dot spacing in size, so it is
 * drawn close to 1:1. Null where OffscreenCanvas or DOMMatrix is missing.
 */
function dotPattern(c: RenderContext, step: number, r: number, z: number): CanvasPattern | null {
  if (typeof OffscreenCanvas !== 'function' || typeof DOMMatrix !== 'function') return null;
  const size = Math.max(8, Math.min(512, Math.round(step * z)));
  if (!cell) cell = new OffscreenCanvas(size, size);
  else if (cell.width !== size) {
    cell.width = size;
    cell.height = size;
  }
  const g = cell.getContext('2d');
  if (!g) return null;
  const k = size / step; // cell px per board unit
  const rp = r * k;
  g.clearRect(0, 0, size, size);
  g.fillStyle = DOT_COLOUR;
  g.fillRect(size / 2 - rp, size / 2 - rp, 2 * rp, 2 * rp);
  const pattern = c.createPattern(cell, 'repeat');
  if (!pattern) return null;
  pattern.setTransform(new DOMMatrix([1 / k, 0, 0, 1 / k, -step / 2, -step / 2]));
  return pattern;
}

/** The wordmark (SPEC §10.4): bottom centre, about 8.5% of the frame width, as in the mockup. */
function drawWordmark(
  c: RenderContext,
  project: RenderProject,
  opacity: number,
  W: number,
  H: number,
): void {
  const r = project.settings.reveal;
  const text = r.wordmarkText.trim();
  if (!text || opacity <= 0) return;
  let size = 0.085 * W;
  const font = (s: number) => `${r.wordmarkWeight} ${s}px ${fontStack(r.wordmarkFont)}`;
  c.save();
  c.globalAlpha = opacity;
  c.font = font(size);
  if ('letterSpacing' in c) c.letterSpacing = `${-0.02 * size}px`;
  const w = c.measureText(text).width;
  if (w > 0.9 * W) {
    size *= (0.9 * W) / w;
    c.font = font(size);
    if ('letterSpacing' in c) c.letterSpacing = `${-0.02 * size}px`;
  }
  c.fillStyle = r.wordmarkColour;
  c.textAlign = 'center';
  c.textBaseline = 'bottom';
  c.fillText(text, W / 2, H - 0.03 * W);
  c.restore();
}
