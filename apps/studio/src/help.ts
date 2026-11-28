/** In-app help for each step: a short how-to, with a link to the full guide (docs/guide.md). */
import type { StepId } from './store.ts';

export const GUIDE_URL = 'https://github.com/CSKishan/hindsight/blob/main/docs/guide.md';

export const STEP_HELP: Record<StepId, { anchor: string; points: string[] }> = {
  script: {
    anchor: 'step-1-script',
    points: [
      'Import script.md (one paragraph per beat, ## for acts) or a beats.csv, or try the demo or placeholder beats.',
      'Aim for 3–6 s per beat. Use Split on beats that hold too long and Merge with next on beats that flash by.',
      'Export tts.txt for your voice tool. Importing a changed script shows the differences before applying them.',
    ],
  },
  prompts: {
    anchor: 'step-2-prompts',
    points: [
      'Write one style block that fixes the look of every image.',
      'Pick a beat, describe its scene and check the composed prompt. A beat without a scene uses its spoken text.',
      'Export prompts.jsonl for batch generation; each line has a filename_prefix such as beat_037.',
    ],
  },
  logo: {
    anchor: 'step-3-logo',
    points: [
      'Upload, drop, paste or fetch an SVG, PNG or WebP logo.',
      'Check the mask (dark is inside) and the colours. Set the background colour or the colour count if they look wrong.',
    ],
  },
  layout: {
    anchor: 'step-4-layout-and-path',
    points: [
      'There is one tile per beat. A low legibility score means the logo will be hard to read: use fewer beats or a bolder logo.',
      'Acts come from the logo’s colours (write the script to fit the counts shown) or from the script’s ## headings.',
      'Re-plan tries another path. Drag a tile onto another in the director’s view to swap and pin them.',
    ],
  },
  images: {
    anchor: 'step-5-images',
    points: [
      'Select or drop images or a whole folder. Auto matches them by beat number, embedded prompt, counter or file time.',
      'Check the badges and flags, then drag to fix. ⟳ replaces an image and keeps the old one in history; → and ← shift a batch that is off by one.',
      'Download renamed copies (beat_037.png…). Your originals are never changed.',
    ],
  },
  voiceover: {
    anchor: 'step-6-voiceover-and-timing',
    points: [
      'Load the voiceover for preview, and its timestamps (word or character JSON, or SRT/VTT).',
      'Aim for a match rate above 90%. Click an unmatched passage to jump to it.',
    ],
  },
  subtitles: {
    anchor: 'step-7-subtitles',
    points: [
      'Pick a preset for each aspect, and change anything in the Style editor (this makes a custom style you can name and export).',
      'Show the safe-area guide for Shorts. Export SRT or VTT for YouTube captions, or burn subtitles in at export, not both.',
    ],
  },
  camera: {
    anchor: 'step-8-camera-and-reveal',
    points: [
      'Pick a camera feel (Calm, Default or Lively), or fine-tune the moves.',
      'Choose how unreached tiles look, the wash, the wordmark under the logo, and the optional mid-video peek.',
    ],
  },
  export: {
    anchor: 'step-9-export',
    points: [
      'Choose the aspect, resolution, frame rate, bitrate and range, and whether to burn in subtitles.',
      'In Chrome or Edge the video can stream straight to a file. Add the voiceover in your editor: the timing already matches.',
    ],
  },
};
