/** The Studio's step sidebar (SPEC §5). `milestone` is when the step becomes functional. */
import type { StepId } from './store.ts';

/** Steps whose milestone is later than this show an "arrives in" chip. */
export const CURRENT_MILESTONE = 'M5';

export interface Step {
  id: StepId;
  title: string;
  summary: string;
  milestone: string;
}

export const STEPS: readonly Step[] = [
  {
    id: 'script',
    title: 'Script',
    summary: 'Import script.md or beats.csv, review beats and duration warnings, export tts.txt.',
    milestone: 'M5',
  },
  {
    id: 'prompts',
    title: 'Prompts',
    summary: 'Edit the style block and template, preview composed prompts, export prompts.jsonl.',
    milestone: 'M5',
  },
  {
    id: 'logo',
    title: 'Logo',
    summary: 'Upload or paste a logo, check the mask and palette, pick the background colour.',
    milestone: 'M4',
  },
  {
    id: 'layout',
    title: 'Layout and path',
    summary: 'One tile per beat, legibility score, acts, pins and the camera path.',
    milestone: 'M4',
  },
  {
    id: 'images',
    title: 'Images',
    summary: 'Bulk import with automatic ordering, then review and fix the beat mapping.',
    milestone: 'M5',
  },
  {
    id: 'voiceover',
    title: 'Voiceover and timing',
    summary: 'Load the voiceover and a timing file, and check the match rate.',
    milestone: 'M5',
  },
  {
    id: 'subtitles',
    title: 'Subtitles',
    summary: 'Presets, style editor, live preview, and SRT, VTT and ASS export.',
    milestone: 'M5',
  },
  {
    id: 'camera',
    title: 'Camera and reveal',
    summary: 'Camera fill, move durations, visibility mode, wash, wordmark and end hold.',
    milestone: 'M4',
  },
  {
    id: 'export',
    title: 'Export',
    summary: 'Render the MP4 and the secondary exports.',
    milestone: 'M6',
  },
];
