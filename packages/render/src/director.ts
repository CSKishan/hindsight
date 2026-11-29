/**
 * Director's view (SPEC §11): the whole board, tiles coloured by act (pale until visited), the
 * travelled path solid and the path ahead dashed, the camera rectangle, act badges, pin locks and
 * long-move flags. Styling follows the reference mockup. Also used for the slot map PNG (M6).
 */
import { cameraAt, moveUnit, type Tile } from '@hindsight/core';
import { sceneFor } from './scene.ts';
import type { Derived, RenderContext, RenderProject } from './types.ts';
import { fontStack, INK, MOCKUP_TILE_W, rgba, roundRect } from './util.ts';

export interface DirectorOptions {
  width: number;
  height: number;
  pixelRatio?: number;
  showPath?: boolean;
  /** Tile under the pointer. */
  hoverTile?: number | null;
  /** Drag in progress: the tile picked up and the tile it would swap with. */
  dragFrom?: number | null;
  dragOver?: number | null;
  /** Draw beat numbers on every tile (slot map). */
  numbers?: boolean;
  /** Draw the camera rectangle (off for the slot map). */
  camera?: boolean;
}

export interface DirectorTransform {
  /** Device pixels per board unit. */
  s: number;
  /** Board point at the canvas centre. */
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export function directorTransform(
  derived: Pick<Derived, 'layout'>,
  width: number,
  height: number,
  pixelRatio = 1,
): DirectorTransform {
  const b = derived.layout.bounds;
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const pad = 14 * pixelRatio;
  const s = Math.max(1e-6, Math.min((width - 2 * pad) / bw, (height - 2 * pad) / bh));
  return { s, cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, width, height };
}

/** Board coordinates of a canvas point (device pixels). */
export function directorToBoard(tr: DirectorTransform, px: number, py: number) {
  return { x: tr.cx + (px - tr.width / 2) / tr.s, y: tr.cy + (py - tr.height / 2) / tr.s };
}

/** The tile under a canvas point (device pixels), or null. */
export function hitTestDirector(
  derived: Pick<Derived, 'layout'>,
  tr: DirectorTransform,
  px: number,
  py: number,
): number | null {
  const p = directorToBoard(tr, px, py);
  let best: Tile | null = null;
  let bestD = Infinity;
  for (const t of derived.layout.tiles) {
    if (Math.abs(p.x - t.x) > t.w / 2 || Math.abs(p.y - t.y) > t.h / 2) continue;
    const d = Math.hypot(p.x - t.x, p.y - t.y);
    if (d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best ? best.id : null;
}

export function renderDirector(
  ctx: RenderContext,
  project: RenderProject,
  derived: Derived,
  t: number,
  o: DirectorOptions,
): DirectorTransform {
  const { settings } = project;
  const scene = sceneFor(project, derived);
  const tl = derived.timeline;
  const cam = cameraAt(tl, t, settings);
  const pr = o.pixelRatio ?? 1;
  const tr = directorTransform(derived, o.width, o.height, pr);
  const { s } = tr;
  const px = 1 / s; // one device pixel in board units
  const rv = cam.reveal;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = settings.look.boardColour;
  ctx.fillRect(0, 0, o.width, o.height);
  ctx.translate(o.width / 2, o.height / 2);
  ctx.scale(s, s);
  ctx.translate(-tr.cx, -tr.cy);

  // Tiles.
  for (const st of scene.tiles) {
    const { tile } = st;
    const k = tile.w / MOCKUP_TILE_W;
    const visited = t >= (tl.arrivals[st.k] ?? Infinity) - 0.3;
    const base = visited ? 0.62 : 0.17;
    const lifted = o.dragFrom === tile.id;
    ctx.globalAlpha = lifted ? 0.45 : 1;
    roundRect(
      ctx,
      tile.x - tile.w / 2 + 2 * k,
      tile.y - tile.h / 2 + 2 * k,
      tile.w - 4 * k,
      tile.h - 4 * k,
      6 * k,
    );
    ctx.fillStyle = rgba(st.actColour, base + (0.95 - base) * rv);
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.3 * (1 - rv));
    ctx.lineWidth = pr * px;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const pos = (k: number) => scene.tiles[k]?.tile ?? { x: 0, y: 0, w: 0, h: 0 };
  const cur = Math.max(0, Math.min(scene.tiles.length - 1, cam.beat));

  if (o.showPath !== false && scene.tiles.length > 1) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(21,26,34,.7)';
    ctx.lineWidth = 1.4 * pr * px;
    ctx.beginPath();
    for (let k = 0; k <= cur; k++) {
      const p = pos(k);
      if (k === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.setLineDash([6 * pr * px, 5 * pr * px]);
    ctx.strokeStyle = 'rgba(21,26,34,.3)';
    ctx.lineWidth = 1.3 * pr * px;
    ctx.beginPath();
    ctx.moveTo(pos(cur).x, pos(cur).y);
    for (let k = cur + 1; k < scene.tiles.length; k++) ctx.lineTo(pos(k).x, pos(k).y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Long-move flags: moves longer than path.maxMove pitches.
    const limit = settings.path.maxMove * moveUnit(derived.layout);
    ctx.strokeStyle = '#e0523f';
    ctx.fillStyle = '#e0523f';
    for (let k = 1; k < scene.tiles.length; k++) {
      const a = pos(k - 1);
      const b = pos(k);
      if (Math.hypot(b.x - a.x, b.y - a.y) <= limit) continue;
      // Row order: the wrap from a row's end to the next row's start is expected, not flagged.
      if (settings.path.order === 'rows' && b.y - a.y > Math.min(a.h, b.h) / 2 && b.x < a.x)
        continue;
      ctx.lineWidth = 2 * pr * px;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const f = 7 * pr * px;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx, my - 2 * f);
      ctx.lineTo(mx + 1.4 * f, my - 1.5 * f);
      ctx.lineTo(mx, my - f);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 1.2 * pr * px;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx, my - 2 * f);
      ctx.stroke();
    }
  }

  // Current tile, hover and drag target.
  const outline = (tile: Tile, colour: string, width: number, dash?: number[]) => {
    const k = tile.w / MOCKUP_TILE_W;
    if (dash) ctx.setLineDash(dash.map((d) => d * pr * px));
    ctx.strokeStyle = colour;
    ctx.lineWidth = width * pr * px;
    roundRect(ctx, tile.x - tile.w / 2, tile.y - tile.h / 2, tile.w, tile.h, 6 * k);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (rv < 0.5 && o.camera !== false) outline(pos(cur) as Tile, '#151a22', 2.4);
  const hover = o.hoverTile != null ? scene.byTileId.get(o.hoverTile) : undefined;
  if (hover && o.dragFrom == null) outline(hover.tile, '#3b7de0', 2, [4, 3]);
  const over = o.dragOver != null ? scene.byTileId.get(o.dragOver) : undefined;
  if (over && o.dragOver !== o.dragFrom) outline(over.tile, '#3b7de0', 3);

  // Camera rectangle.
  if (o.camera !== false) drawCamera();
  ctx.restore();
  function drawCamera() {
    const aspect = tl.aspect === '9:16' ? 9 / 16 : 16 / 9;
    const ch = cam.w / aspect;
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.fillRect(cam.x - cam.w / 2, cam.y - ch / 2, cam.w, ch);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6 * pr * px;
    ctx.strokeRect(cam.x - cam.w / 2, cam.y - ch / 2, cam.w, ch);
    ctx.strokeStyle = '#151a22';
    ctx.lineWidth = 2.6 * pr * px;
    ctx.strokeRect(cam.x - cam.w / 2, cam.y - ch / 2, cam.w, ch);
  }

  // Screen-space marks: beat numbers, pin locks and act badges.
  const toScreen = (x: number, y: number) => ({
    x: o.width / 2 + (x - tr.cx) * s,
    y: o.height / 2 + (y - tr.cy) * s,
  });
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (o.numbers) {
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const st of scene.tiles) {
      const p = toScreen(st.tile.x, st.tile.y);
      const size = Math.max(6, Math.min(st.tile.h * s * 0.42, st.tile.w * s * 0.3));
      ctx.font = `500 ${size}px ${fontStack('IBM Plex Mono', 'monospace')}`;
      ctx.fillText(st.beat.number, p.x, p.y);
    }
  }
  const beatPos = new Map(derived.beats.map((b, k) => [b.id, k]));
  for (const pin of project.pins ?? []) {
    const st = scene.byTileId.get(pin.tileId);
    if (!st || beatPos.get(pin.beatId) !== st.k) continue;
    const p = toScreen(st.tile.x + st.tile.w / 2, st.tile.y - st.tile.h / 2);
    drawLock(ctx, p.x - 5 * pr, p.y + 5 * pr, 4.5 * pr);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${11 * pr}px ${fontStack('IBM Plex Mono', 'monospace')}`;
  scene.actStarts.forEach((k, i) => {
    const tile = pos(k);
    // With beat numbers on (slot map) the badge sits in the tile's corner, clear of the number.
    const corner = o.numbers ? 11 * pr : 0;
    const c = toScreen(tile.x - tile.w / 2, tile.y - tile.h / 2);
    const p = o.numbers ? { x: c.x + corner, y: c.y + corner } : toScreen(tile.x, tile.y);
    ctx.fillStyle = '#151a22';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 9 * pr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(i + 1), p.x, p.y + 0.5 * pr);
  });
  ctx.restore();
  return tr;
}

/** A small padlock centred at (x, y) with body half-width r. */
function drawLock(c: RenderContext, x: number, y: number, r: number): void {
  c.save();
  c.fillStyle = '#151a22';
  c.strokeStyle = '#151a22';
  c.lineWidth = r * 0.45;
  c.beginPath();
  c.arc(x, y - r * 0.35, r * 0.62, Math.PI, 0);
  c.stroke();
  c.beginPath();
  c.roundRect(x - r, y - r * 0.4, 2 * r, 1.5 * r, r * 0.3);
  c.fill();
  c.restore();
}
