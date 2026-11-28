/**
 * Built-in image styles. A beat's scene says *what* the image shows (subject, action, setting,
 * composition) and never how it's drawn; the style says *how*: the medium, rendering, palette,
 * light and texture. So one set of scenes can be re-rendered in any style.
 *
 * Written for Krea 2 Turbo (and other modern prose-trained models): natural sentences, the medium
 * first, style shorter than the scene, no negative phrasing (at CFG 1 a negative prompt does
 * nothing, and "no X" tends to add X). The first sentence of each block is its medium; the rest is
 * its look. The image-style template puts the medium first, then the scene, then the look.
 */

export interface ImageStyle {
  id: string;
  name: string;
  /** One line for pickers. */
  summary: string;
  /** First sentence: the medium. Then the look. */
  block: string;
}

/** Used with a built-in style unless the project has its own template. */
export const IMAGE_STYLE_TEMPLATE =
  '{medium} {scene}\n\n{look} Wide 16:9 composition with one clear focal point and a calm, uncluttered lower third.';

export const IMAGE_STYLES: readonly ImageStyle[] = [
  {
    id: 'documentary',
    name: 'Documentary photo',
    summary: 'Cinematic, photoreal, 35 mm',
    block:
      'Cinematic documentary photograph, shot on a full-frame camera with a 35mm lens. Natural, motivated light with soft falloff, true-to-life skin and material texture, fine film grain, a restrained teal-and-amber grade and shallow depth of field with the subject crisp. Grounded, journalistic realism.',
  },
  {
    id: 'archival',
    name: 'Archival black and white',
    summary: 'Press photo, silver grain',
    block:
      'Archival black-and-white press photograph on 35mm Tri-X film. Hard on-camera flash or window light, deep blacks and bright whites, heavy silver grain, soft corners and a slight vignette, a few dust specks. Candid, of-the-moment framing, as if found in a company archive.',
  },
  {
    id: 'mid-century',
    name: 'Mid-century flat',
    summary: '1950s poster illustration',
    block:
      '1950s mid-century modern illustration in a flat 2D vector style. Simplified angular geometric shapes without outlines, solid flat colour fills in burnt orange, mustard, teal and warm off-white, subtle paper grain, light suggested by flat colour blocks instead of shading. Strong diagonals and poster-like shapes; figures are anonymous and slightly stylised.',
  },
  {
    id: 'editorial-vector',
    name: 'Editorial vector',
    summary: 'Modern magazine explainer',
    block:
      'Modern editorial vector illustration for a business magazine feature. Clean geometric shapes, bold flat colour with soft gradients, a palette of deep navy, coral, off-white and one bright accent, crisp edges and a light grain texture. Figures with simplified faces and expressive poses, key objects slightly oversized for clarity.',
  },
  {
    id: 'clay-diorama',
    name: 'Clay diorama',
    summary: 'Tilt-shift miniature set',
    block:
      'Tilt-shift macro photograph of a handcrafted miniature diorama made of matte clay and painted wood. Isometric three-quarter view from above, soft studio light with gentle shadows, saturated toy-like colours, visible tool marks and fingerprints in the clay, edges blurred by shallow depth of field. Playful, tactile and orderly.',
  },
  {
    id: 'oil-painting',
    name: 'Oil painting',
    summary: 'Classical, dramatic light',
    block:
      'Dramatic oil painting on canvas in a classical style. Rich chiaroscuro with a warm key light against deep umber shadows, confident visible brushstrokes, impasto highlights and a varnished glow. Painterly realism with expressive faces and the gravity of a turning point in history.',
  },
  {
    id: 'ligne-claire',
    name: 'Ligne claire comic',
    summary: 'Clean-line European comic',
    block:
      'European ligne claire comic panel. Clean black ink outlines of even weight, flat bright colours without hatching, detailed and accurate backgrounds, clear readable staging, sunny primary colours on warm paper. Lively characters with simple expressive faces.',
  },
  {
    id: 'noir',
    name: 'Noir graphic novel',
    summary: 'Ink shadows, one red accent',
    block:
      'High-contrast graphic novel panel in noir ink. Heavy black shadows, stark white highlights and a single accent colour of deep red, dramatic low or high camera angles, hard light through blinds, rain-slick reflections, rough brush texture and ink spatter. Tense, cinematic and morally ambiguous.',
  },
  {
    id: 'risograph',
    name: 'Risograph print',
    summary: 'Three inks, halftone, retro',
    block:
      'Risograph print in three overprinted inks, fluorescent pink, teal and warm yellow, on cream paper. Coarse halftone dots, slight misregistration between colour layers, flat graphic shapes, grainy uneven ink density. Bold, retro, independent-zine energy.',
  },
  {
    id: 'paper-cut',
    name: 'Paper cut-out',
    summary: 'Layered card, soft shadows',
    block:
      'Handmade paper-cut illustration in which every shape, the people included, is cut from flat sheets of coloured card and stacked in layers. Crisp cut edges with soft drop shadows between layers, visible paper fibre, flat colour without painted shading, a muted palette of sage, terracotta, cream and charcoal, gentle light from the top left. Crafted, warm, storybook clarity.',
  },
];

export const findImageStyle = (id: string): ImageStyle | undefined =>
  IMAGE_STYLES.find((s) => s.id === id);

/** The style block's first sentence (the medium) and the rest (the look). */
export function splitStyleBlock(block: string): { medium: string; look: string } {
  const text = block.trim();
  const m = text.match(/^([\s\S]*?[.!?])(?:\s+|$)([\s\S]*)$/);
  if (!m) return { medium: text, look: '' };
  return { medium: (m[1] as string).trim(), look: (m[2] as string).trim() };
}

export interface EffectiveStyle {
  /** The built-in style in use, or null for the project's own block. */
  style: ImageStyle | null;
  block: string;
  template: string;
}

/**
 * What the prompts are actually built from: a built-in style replaces the project's style block,
 * and uses the image-style template unless the project changed its template from the default.
 */
export function effectiveStyle(
  prompts: { imageStyle: string; template: string },
  styleBlock: string,
  defaultTemplate: string,
): EffectiveStyle {
  const style = prompts.imageStyle === 'custom' ? undefined : findImageStyle(prompts.imageStyle);
  if (!style) return { style: null, block: styleBlock, template: prompts.template };
  const template = prompts.template === defaultTemplate ? IMAGE_STYLE_TEMPLATE : prompts.template;
  return { style, block: style.block, template };
}

/** A stable 32-bit seed per beat (FNV-1a of its id, mixed with the salt). */
export function beatSeed(beatId: string, salt = 0): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < beatId.length; i++) {
    h ^= beatId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Mix in the salt (a murmur3-style finaliser keeps nearby salts far apart).
  h ^= salt >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
