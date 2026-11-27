/** Command table for SPEC §9. Shared by --help output and dispatch. */
export interface CommandInfo {
  name: string;
  usage: string;
  summary: string;
  milestone: string;
}

export const COMMANDS: readonly CommandInfo[] = [
  {
    name: 'beats',
    usage: 'hindsight beats   script.md  -o beats.csv  [--tts tts.txt] [--wpm 155]',
    summary: 'Split a script into beats; write the beat sheet and the clean TTS text.',
    milestone: 'M1',
  },
  {
    name: 'prompts',
    usage:
      'hindsight prompts beats.csv  -o prompts.jsonl [--txt prompts.txt] --style style.txt [--template tpl.txt]',
    summary: 'Compose one image prompt per beat from a style block and the scene column.',
    milestone: 'M1',
  },
  {
    name: 'align',
    usage:
      'hindsight align   beats.csv timings.json|subs.srt  -o beats.csv  [--srt out.srt] [--vtt out.vtt] [--ass out.ass --style clean-pill]',
    summary: 'Align voiceover timings to the beats and write subtitle files.',
    milestone: 'M1',
  },
  {
    name: 'images',
    usage:
      'hindsight images  ./images  --beats beats.csv  -o mapping.csv  [--mode auto|filename|prompt|counter|time] [--start 37] [--copy-to ./renamed]',
    summary: 'Order a folder of generated images and map them to beats.',
    milestone: 'M1',
  },
  {
    name: 'check',
    usage: 'hindsight check   beats.csv',
    summary: 'Report duration bands, missing scenes, prompts or images, and timing gaps.',
    milestone: 'M1',
  },
];
