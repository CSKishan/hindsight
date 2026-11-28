/**
 * The sample scene behind the image-style previews: one style-neutral scene (written by the scene
 * rules in docs/writing.md) rendered in every built-in style, so the styles can be compared side by
 * side. The preview images in apps/studio/public/styles/ were generated from these prompts.
 */
import { IMAGE_STYLES } from './image-styles.ts';
import { composeProjectPrompts, DEFAULT_TEMPLATE } from './prompts.ts';
import type { Act, Beat } from './schema.ts';

export const STYLE_SAMPLE_SCENE =
  'Two young founders work late in a cramped suburban garage turned office in the late 1990s. One leans over a workbench crowded with beige computer towers and tangled cables, pointing at a glowing monitor; the other stands beside him holding a coffee mug, studying a corkboard covered in pinned paper notes. A single bare bulb hangs overhead, the roll-up door is half open to a quiet street at dusk, and cardboard boxes are stacked along the walls. Seen from the doorway at eye level.';

/** The seed used for every preview, so only the style differs. */
export const STYLE_SAMPLE_SEED = 20261128;

/** The full prompt for each built-in style, from the sample scene. */
export function styleSamplePrompts(): Array<{ id: string; name: string; prompt: string }> {
  const beat: Beat = {
    id: 'b_sample',
    number: '1',
    index: 0,
    actId: 'a1',
    text: 'Two students turned a garage into the first office.',
    emphasis: [],
    words: 9,
    estSeconds: 3.5,
    scene: STYLE_SAMPLE_SCENE,
  };
  const act: Act = { id: 'a1', name: 'The garage', colourHex: '#3b7de0' };
  return IMAGE_STYLES.map((s) => ({
    id: s.id,
    name: s.name,
    prompt:
      composeProjectPrompts([beat], [act], '', { imageStyle: s.id, template: DEFAULT_TEMPLATE })[0]
        ?.prompt ?? '',
  }));
}
