/**
 * Bundled samples (generic shapes only, never real logos; SPEC §20). Shapes load from their PNGs,
 * which decode to the same pixels everywhere, so the Studio's layout matches core's tests.
 */
import demoScript from '../../../samples/demo/script.md?raw';
import demoSrt from '../../../samples/demo/subs.srt?raw';
import demoWords from '../../../samples/demo/timings.words.json?raw';
import styleBlock from '../../../samples/style-blocks/mid-century-flat.txt?raw';

const pngs = import.meta.glob('../../../samples/shapes/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export interface SampleShape {
  id: string;
  name: string;
  url: string;
}

const NAMES: Record<string, string> = {
  'ring-gap-bar': 'Ring with a gap',
  quadrants: 'Four quadrants',
  star: 'Star',
  'bold-h': 'Bold H',
  wave: 'Two-colour wave',
  'hairline-ring': 'Hairline ring',
};

export const SAMPLE_SHAPES: SampleShape[] = Object.keys(NAMES).map((id) => {
  const url = Object.entries(pngs).find(([k]) => k.endsWith(`/${id}.png`))?.[1] ?? '';
  return { id, name: NAMES[id] as string, url };
});

export const DEMO_SCRIPT = { name: 'The Lamp at Gull Point', text: demoScript };
export const DEMO_STYLE_BLOCK = styleBlock.trim();
export const DEMO_TIMINGS = {
  words: { name: 'timings.words.json', text: demoWords },
  srt: { name: 'subs.srt', text: demoSrt },
};

/** The mockup's act colours, used for the ring sample's placeholder acts. */
export const MOCKUP_ACT_COLOURS = ['#e0523f', '#f0b429', '#2fa36b', '#3b7de0'];
