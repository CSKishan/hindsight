/**
 * Turns an uploaded, pasted or fetched logo into RGBA pixels for core (SPEC §5 step 3, §8.9).
 * SVGs are rasterised so the longest side is 1024 px; bitmaps are decoded without colour
 * conversion so a PNG gives the same pixels on every machine.
 */
import type { RgbaImage } from '@hindsight/core';

export class LogoLoadError extends Error {}

export const FETCH_FAILED =
  "That site doesn't allow downloads from other pages. Save the image and upload it instead.";
const MAX_BITMAP = 2048;
const SVG_SIZE = 1024;

export interface LoadedLogo {
  image: RgbaImage;
  previewUrl: string;
}

const isSvg = (blob: Blob, name: string) => blob.type === 'image/svg+xml' || /\.svgz?$/i.test(name);

export async function loadLogoBlob(blob: Blob, name: string): Promise<LoadedLogo> {
  if (isSvg(blob, name)) return loadSvgText(await blob.text());
  if (!/^image\/(png|webp)$/.test(blob.type) && !/\.(png|webp)$/i.test(name))
    throw new LogoLoadError('Use an SVG, PNG or WebP file.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
  } catch {
    throw new LogoLoadError("That image couldn't be read. Try saving it again as PNG or SVG.");
  }
  const scale = Math.min(1, MAX_BITMAP / Math.max(bitmap.width, bitmap.height));
  const image = toPixels(
    bitmap,
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  bitmap.close();
  return { image, previewUrl: URL.createObjectURL(blob) };
}

export async function loadSvgText(text: string): Promise<LoadedLogo> {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror'))
    throw new LogoLoadError("That isn't valid SVG. Check that it starts with <svg.");
  const vb = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const num = (v: string | null) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : NaN);
  let w = num(svg.getAttribute('width'));
  let h = num(svg.getAttribute('height'));
  if (!(w > 0 && h > 0) && vb.length === 4 && (vb[2] as number) > 0 && (vb[3] as number) > 0) {
    w = vb[2] as number;
    h = vb[3] as number;
  }
  if (!(w > 0 && h > 0)) {
    w = 1024;
    h = 1024;
  }
  if (vb.length !== 4) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const scale = SVG_SIZE / Math.max(w, h);
  const W = Math.max(1, Math.round(w * scale));
  const H = Math.max(1, Math.round(h * scale));
  svg.setAttribute('width', String(W));
  svg.setAttribute('height', String(H));
  if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new LogoLoadError("That SVG couldn't be drawn. Try exporting it again, or use a PNG.");
  }
  return { image: toPixels(img, W, H), previewUrl: url };
}

export async function loadLogoUrl(url: string): Promise<LoadedLogo & { name: string }> {
  let res: Response;
  try {
    res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new LogoLoadError(FETCH_FAILED);
  }
  if (!res.ok) throw new LogoLoadError(FETCH_FAILED);
  const blob = await res.blob();
  const name = new URL(url, location.href).pathname.split('/').pop() || 'logo';
  return { ...(await loadLogoBlob(blob, name)), name };
}

function toPixels(source: CanvasImageSource, W: number, H: number): RgbaImage {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  if (!ctx) throw new LogoLoadError('This browser cannot read images (no canvas).');
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(source, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H, { colorSpace: 'srgb' }).data;
  return { width: W, height: H, data };
}
