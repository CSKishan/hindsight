/** One call from logo pixels to mask, palette and an exact-N layout. */
import { buildMask, type LogoMask, type MaskOptions } from '../logo/mask.ts';
import { buildPalette, type LogoPalette } from '../logo/palette.ts';
import type { RgbaImage } from '../logo/raster.ts';
import { type Settings, tileAspect } from '../settings.ts';
import { type FitResult, fitTiles } from './fit.ts';

export interface LogoAnalysis {
  mask: LogoMask;
  palette: LogoPalette;
  image: RgbaImage;
}

export function analyseLogo(
  img: RgbaImage,
  settings: Settings,
  seed: number,
  maskOpts: MaskOptions = {},
): LogoAnalysis {
  const { mask, image } = buildMask(img, maskOpts);
  const palette = buildPalette(image, mask, { seed, colourCount: settings.palette.colourCount });
  return { mask, palette, image };
}

export function layoutLogo(analysis: LogoAnalysis, N: number, settings: Settings): FitResult {
  return fitTiles(
    analysis.mask,
    N,
    {
      ...settings.layout,
      margin: settings.reveal.margin,
      wordmarkSpace: settings.reveal.wordmarkSpace,
      tile: tileAspect(settings),
      frame: settings.export.aspect,
    },
    analysis.palette,
  );
}
