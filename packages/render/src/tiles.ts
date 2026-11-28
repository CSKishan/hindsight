/**
 * One tile on the board (SPEC §11 item 2), drawn in board units. Placeholder drawing follows the
 * reference mockup's proportions, scaled from its 160 bu tile to the layout's tile size.
 */
import type { Settings } from '@hindsight/core';
import { coverRect, pickMip } from './mips.ts';
import type { SceneTile } from './scene.ts';
import type { ImageAsset, RenderContext } from './types.ts';
import {
  fontStack,
  INK,
  mix,
  MOCKUP_TILE_W,
  rgba,
  rgbCss,
  roundRect,
  truncate,
  wrapText,
} from './util.ts';

export interface TileDraw {
  /** Device pixels per board unit. */
  z: number;
  /** Device pixels per CSS pixel. */
  pr: number;
  alpha: number;
  sealed: boolean;
  /** Reveal progress 0–1 (placeholder content fades with it). */
  reveal: number;
  /** Wash amount 0–1, in the tile's wash colour. */
  wash: number;
  quality: 'preview' | 'final';
}

export const PLACEHOLDER_CHARS = 60;
/** On-screen tile width (CSS px) from which the beat number shows (the mockup's threshold)… */
const NUMBER_MIN_PX = 52;
/** …and from which the glyph and text show (8.5 bu text on a 160 bu tile is then about 7 px). */
const TEXT_MIN_PX = 130;

/** Wrapped placeholder lines per beat. Sizes are in board units, so they don't change with zoom. */
const lineCache = new WeakMap<SceneTile, string[]>();

function placeholderLines(c: RenderContext, st: SceneTile, s: number): string[] {
  const hit = lineCache.get(st);
  if (hit) return hit;
  const lines = wrapText(c, truncate(st.beat.text, PLACEHOLDER_CHARS), st.tile.w - 20 * s);
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] = truncate(`${shown[1]} ${lines[2]}`, (shown[1] ?? '').length);
  lineCache.set(st, shown);
  return shown;
}

export function drawTile(
  c: RenderContext,
  st: SceneTile,
  look: Settings['look'],
  image: ImageAsset | undefined,
  o: TileDraw,
): void {
  if (o.alpha <= 0.01) return;
  const { tile } = st;
  const s = tile.w / MOCKUP_TILE_W;
  const x = tile.x - tile.w / 2;
  const y = tile.y - tile.h / 2;
  const r = look.radius * s;
  const px = o.pr / o.z; // one CSS pixel in board units
  c.save();
  c.globalAlpha = o.alpha;

  if (o.sealed) {
    c.fillStyle = '#d8dbe0';
    roundRect(c, x, y, tile.w, tile.h, r);
    c.fill();
    c.strokeStyle = '#b4bac4';
    c.lineWidth = 1.3 * px;
    c.stroke();
    if ((o.z * tile.h) / o.pr > 36) {
      c.fillStyle = '#9aa2af';
      c.font = `500 ${28 * s}px ${fontStack('IBM Plex Mono', 'monospace')}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('?', tile.x, tile.y);
    }
    c.restore();
    return;
  }

  if (look.shadow) {
    c.save();
    c.shadowColor = 'rgba(15,20,28,0.18)';
    c.shadowBlur = 8 * o.pr;
    c.shadowOffsetY = 2 * o.pr;
    c.fillStyle = look.boardColour;
    roundRect(c, x, y, tile.w, tile.h, r);
    c.fill();
    c.restore();
  }

  const mip = image ? pickMip(image, tile.w * o.z, o.quality) : undefined;
  if (mip) {
    c.save();
    roundRect(c, x, y, tile.w, tile.h, r);
    c.clip();
    const src = coverRect(mip.width, mip.height, tile.w, tile.h);
    c.drawImage(mip.source, src.sx, src.sy, src.sw, src.sh, x, y, tile.w, tile.h);
    c.restore();
  } else {
    // Act colour at 35% over the board, then the wash, blended into one opaque fill.
    let fill = mix(look.boardColour, st.actColour, 0.35);
    if (o.wash > 0) fill = mix(fill, st.washColour, o.wash);
    c.fillStyle = rgbCss(fill);
    roundRect(c, x, y, tile.w, tile.h, r);
    c.fill();
    drawPlaceholderContent(c, st, s, px, o);
  }

  if (mip && o.wash > 0) {
    roundRect(c, x, y, tile.w, tile.h, r);
    c.fillStyle = rgba(st.washColour, o.wash);
    c.fill();
  }
  roundRect(c, x, y, tile.w, tile.h, r);
  c.strokeStyle = rgba(INK, look.borderOpacity * (1 - o.reveal) + 0.06);
  c.lineWidth = (1.2 * (1 - o.reveal) + 0.6) * px;
  c.stroke();
  c.restore();
}

/** Beat number, label, an image glyph and the first 60 characters of the text. */
function drawPlaceholderContent(
  c: RenderContext,
  st: SceneTile,
  s: number,
  px: number,
  o: TileDraw,
): void {
  const contentAlpha = 1 - o.reveal;
  const { tile, beat } = st;
  const onScreenW = tile.w / px; // CSS px
  if (contentAlpha <= 0.03 || onScreenW <= NUMBER_MIN_PX) return;
  const x = tile.x - tile.w / 2;
  const y = tile.y - tile.h / 2;
  const mono = fontStack('IBM Plex Mono', 'monospace');
  c.fillStyle = INK;
  c.textBaseline = 'alphabetic';
  c.globalAlpha = o.alpha * contentAlpha * 0.6;
  c.font = `500 ${7.5 * s}px ${mono}`;
  c.textAlign = 'left';
  c.fillText(`#${beat.number}`, x + 6 * s, y + 12 * s);
  if (beat.label) {
    c.textAlign = 'right';
    c.fillText(beat.label, x + tile.w - 6 * s, y + 12 * s);
  }

  // The glyph and text only once they're big enough to read.
  if (onScreenW < TEXT_MIN_PX) return;

  // Image glyph (from the mockup), a little above centre.
  const gx = tile.x;
  const gy = tile.y - 14 * s;
  c.strokeStyle = INK;
  c.lineWidth = 1.3 * px;
  c.globalAlpha = o.alpha * contentAlpha * 0.45;
  roundRect(c, gx - 16 * s, gy - 11 * s, 32 * s, 22 * s, 3 * s);
  c.stroke();
  c.beginPath();
  c.arc(gx - 7 * s, gy - 4 * s, 3 * s, 0, Math.PI * 2);
  c.moveTo(gx - 13 * s, gy + 8 * s);
  c.lineTo(gx - 3 * s, gy - 1 * s);
  c.lineTo(gx + 3 * s, gy + 4 * s);
  c.lineTo(gx + 8 * s, gy);
  c.lineTo(gx + 13 * s, gy + 8 * s);
  c.stroke();

  // Text: up to two lines, centred below the glyph.
  const size = 8.5 * s;
  c.font = `500 ${size}px ${fontStack('DM Sans')}`;
  c.textAlign = 'center';
  c.globalAlpha = o.alpha * contentAlpha * 0.78;
  const shown = placeholderLines(c, st, s);
  shown.forEach((line, i) => c.fillText(line, tile.x, tile.y + (12 + i * 11) * s));
}
