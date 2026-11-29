import { VERSION as CORE_VERSION } from '@hindsight/core';

export const VERSION = CORE_VERSION;

export type {
  Assets,
  Derived,
  ImageAsset,
  MipLevel,
  RenderContext,
  RenderProject,
  RenderTarget,
} from './types.ts';
export { renderFrame, visibleTiles, type FrameInfo } from './frame.ts';
export { renderThumbnail, type ThumbnailLayout, type ThumbnailOptions } from './thumbnail.ts';
export { drawUniform, logoCanvas } from './uniform.ts';
export { drawMosaic } from './mosaic.ts';
export { drawEndCard, endCardLook, endCardStart, type EndCardPlacement } from './endcard.ts';
export { END_CARD_TEMPLATES, endCardTemplate, type EndCardTemplate } from './endcard-templates.ts';
export {
  renderDirector,
  directorTransform,
  directorToBoard,
  hitTestDirector,
  type DirectorOptions,
  type DirectorTransform,
} from './director.ts';
export {
  cueTokens,
  drawSubtitle,
  lineRuns,
  parseShadow,
  parseShadows,
  safeRect,
} from './subtitles.ts';
export { PLACEHOLDER_CHARS } from './tiles.ts';
export { pickMip, coverRect } from './mips.ts';
export { sceneFor, cueAt } from './scene.ts';
export { truncate, rgba, hexToRgb } from './util.ts';
