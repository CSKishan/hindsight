import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBeats,
  composePrompts,
  DEFAULT_SETTINGS,
  type ImageInput,
  parseScript,
  readImageSize,
  readPngText,
  runAlign,
  runImages,
  sha1Hex,
  toPromptsJsonl,
  toTtsText,
  writeBeatSheet,
} from '@hindsight/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COMMANDS } from './commands.ts';
import { main } from './index.ts';

const SAMPLES = fileURLToPath(new URL('../../../samples/', import.meta.url));
const sample = (rel: string) => join(SAMPLES, rel);
const read = (p: string) => readFileSync(p, 'utf8');

let tmp = '';
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'hindsight-cli-'));
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function run(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  return main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: tmp }).then(
    (code) => ({ code, out: out.join('\n'), err: err.join('\n') }),
  );
}

describe('help and errors', () => {
  it('--help lists every command and exits 0', async () => {
    const r = await run('--help');
    expect(r.code).toBe(0);
    for (const cmd of COMMANDS) expect(r.out).toContain(cmd.usage);
  });

  it('unknown command and missing arguments exit 2', async () => {
    expect((await run('render')).code).toBe(2);
    const r = await run('beats', sample('demo/script.md'));
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Missing -o beats.csv/);
    expect((await run('beats', 'nope.md', '-o', 'x.csv')).err).toMatch(/Can't find the script/);
    expect((await run('beats', sample('demo/script.md'), '-o', 'x.csv', '--bogus')).code).toBe(2);
  });

  it('per-command --help exits 0', async () => {
    const r = await run('align', '--help');
    expect(r.code).toBe(0);
    expect(r.out).toContain('hindsight align');
  });
});

describe('end to end on the samples (M1 acceptance)', () => {
  const settings = DEFAULT_SETTINGS;
  const script = () => read(sample('demo/script.md'));
  const style = () => read(sample('style-blocks/mid-century-flat.txt'));

  it('beats: writes the same files as the core functions', async () => {
    const r = await run('beats', sample('demo/script.md'), '-o', 'beats.csv', '--tts', 'tts.txt');
    expect(r.code).toBe(1); // beats 13 and 58 are outside the bands
    expect(r.out).toMatch(/60 beats in 4 acts/);
    expect(r.err).toMatch(/beat 13 .*flashes by/);
    expect(r.err).toMatch(/beat 58 .*holds too long/);
    const built = buildBeats(parseScript(script()), settings);
    expect(read(join(tmp, 'beats.csv'))).toBe(writeBeatSheet(built.beats, built.acts));
    expect(read(join(tmp, 'tts.txt'))).toBe(toTtsText(built.beats));
  });

  it('prompts: writes the same jsonl as the core functions', async () => {
    const r = await run(
      'prompts',
      'beats.csv',
      '-o',
      'prompts.jsonl',
      '--txt',
      'prompts.txt',
      '--style',
      sample('style-blocks/mid-century-flat.txt'),
    );
    expect(r.code).toBe(1); // no scenes yet
    expect(r.err).toMatch(/60 of 60 beats have no scene/);
    const built = buildBeats(parseScript(script()), settings);
    expect(read(join(tmp, 'prompts.jsonl'))).toBe(
      toPromptsJsonl(composePrompts(built.beats, built.acts, style()), built.beats, built.acts),
    );
    expect(read(join(tmp, 'prompts.txt')).trim().split('\n')).toHaveLength(60);
  });

  it('prompts: uses a built-in image style, a seed salt and writes prompts.md', async () => {
    const r = await run(
      'prompts',
      'beats.csv',
      '-o',
      'styled.jsonl',
      '--md',
      'styled.md',
      '--image-style',
      'oil-painting',
      '--seed-salt',
      '7',
    );
    expect(r.code).toBe(1); // no scenes yet
    const lines = read(join(tmp, 'styled.jsonl'))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { prompt: string; style: string; seed: number });
    expect(lines).toHaveLength(60);
    expect(lines[0]?.prompt.startsWith('Dramatic oil painting on canvas')).toBe(true);
    expect(lines[0]?.style).toBe('oil-painting');
    expect(read(join(tmp, 'styled.md'))).toContain('style: Oil painting (`oil-painting`)');
    const bad = await run('prompts', 'beats.csv', '-o', 'x.jsonl', '--image-style', 'nope');
    expect(bad.code).toBe(2);
    expect(bad.err).toMatch(/no image style "nope"/);
    const none = await run('prompts', 'beats.csv', '-o', 'x.jsonl');
    expect(none.code).toBe(2);
    expect(none.err).toMatch(/--image-style/);
  });

  it('align: refuses to overwrite its input', async () => {
    const r = await run('align', 'beats.csv', sample('demo/timings.words.json'), '-o', 'beats.csv');
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/never modifies files in place/);
  });

  it('align: writes the timed sheet and subtitles, same as core', async () => {
    const r = await run(
      'align',
      'beats.csv',
      sample('demo/timings.words.json'),
      '-o',
      'beats.timed.csv',
      '--srt',
      'subs.srt',
      '--vtt',
      'subs.vtt',
      '--ass',
      'subs.ass',
      '--style',
      'karaoke',
      '--script',
      sample('demo/script.md'),
    );
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Matched 100.0%/);
    const step = runAlign(
      read(join(tmp, 'beats.csv')),
      read(sample('demo/timings.words.json')),
      settings,
      {
        timingFileName: 'timings.words.json',
        styleId: 'karaoke',
        scriptText: script(),
      },
    );
    expect(read(join(tmp, 'beats.timed.csv'))).toBe(step.beatsCsv);
    expect(read(join(tmp, 'subs.srt'))).toBe(step.srt);
    expect(read(join(tmp, 'subs.vtt'))).toBe(step.vtt);
    expect(read(join(tmp, 'subs.ass'))).toBe(step.ass);
    expect(step.ass).toMatch(/\\k\d+/);
  });

  it('align: --json report and SRT input', async () => {
    const r = await run(
      'align',
      'beats.csv',
      sample('demo/subs.srt'),
      '-o',
      'beats.srt-timed.csv',
      '--json',
    );
    const rep = JSON.parse(r.out);
    expect(rep).toMatchObject({ command: 'align', matchRate: 1, source: 'cues' });
  });

  it('images: prompt chunks → mapping and renamed copies, same as core', async () => {
    const r = await run(
      'images',
      sample('images/comfy-prompt'),
      '--beats',
      'beats.csv',
      '-o',
      'mapping.csv',
      '--prompts',
      'prompts.jsonl',
      '--copy-to',
      'renamed',
    );
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/60 of 60 images assigned .*promptMatch/);
    const copies = readdirSync(join(tmp, 'renamed')).sort();
    expect(copies).toHaveLength(60);
    expect(copies[0]).toBe('beat_001.png');
    expect(copies[59]).toBe('beat_060.png');
    // Each renamed copy is byte-identical to an original whose prompt ends with its beat's text.
    const built = buildBeats(parseScript(script()), settings);
    const copy37 = new Uint8Array(readFileSync(join(tmp, 'renamed', 'beat_037.png')));
    const prompt = JSON.parse(readPngText(copy37).prompt!)['6'].inputs.text as string;
    expect(prompt.endsWith(built.beats[36]!.text)).toBe(true);
    // Identical mapping from the core function.
    const dir = sample('images/comfy-prompt');
    const inputs: ImageInput[] = readdirSync(dir)
      .filter((f) => f.endsWith('.png'))
      .sort()
      .map((f) => {
        const bytes = new Uint8Array(readFileSync(join(dir, f)));
        const size = readImageSize(bytes)!;
        return {
          fileName: f,
          lastModified: statSync(join(dir, f)).mtimeMs,
          width: size.width,
          height: size.height,
          sha1: sha1Hex(bytes),
          text: readPngText(bytes),
        };
      });
    const step = runImages(inputs, read(join(tmp, 'beats.csv')), settings, {
      mode: 'auto',
      promptsJsonl: read(join(tmp, 'prompts.jsonl')),
    });
    expect(read(join(tmp, 'mapping.csv'))).toBe(step.mappingCsv);
  });

  it('images: refuses to copy into the source folder or over existing files', async () => {
    expect(
      (
        await run(
          'images',
          sample('images/beat-names'),
          '--beats',
          'beats.csv',
          '-o',
          'm2.csv',
          '--copy-to',
          sample('images/beat-names'),
        )
      ).code,
    ).toBe(2);
    const r = await run(
      'images',
      sample('images/beat-names'),
      '--beats',
      'beats.csv',
      '-o',
      'm2.csv',
      '--copy-to',
      'renamed',
    );
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/already has 60/);
  });

  it('images: counter names and --start', async () => {
    const r = await run(
      'images',
      sample('images/comfy-counter'),
      '--beats',
      'beats.csv',
      '-o',
      'm3.csv',
      '--mode',
      'counter',
      '--start',
      '31',
      '--json',
    );
    const rep = JSON.parse(r.out);
    expect(rep.primary).toBe('counter');
    expect(rep.assigned).toBe(30); // beats 31–60
    expect(r.code).toBe(1); // 30 gaps and 30 extras
  });

  it('check: reports bands, missing scenes and images', async () => {
    const r = await run('check', 'beats.timed.csv');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/without a scene or prompt/);
    expect(r.err).toMatch(/without an image file/);
    const json = JSON.parse((await run('check', 'beats.timed.csv', '--json')).out);
    expect(json.issues.some((i: { code: string }) => i.code === 'hold')).toBe(true);
  });
});

describe('built bin', () => {
  const pkgDir = fileURLToPath(new URL('..', import.meta.url));
  const bin = fileURLToPath(new URL('../bin/hindsight.js', import.meta.url));

  beforeAll(() => {
    execFileSync(process.execPath, ['build.mjs'], { cwd: pkgDir, stdio: 'ignore' });
  });

  it('`hindsight --help` runs as a real process', () => {
    const r = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('Usage: hindsight <command>');
  });

  it('`hindsight beats` runs from the bundle', () => {
    const r = spawnSync(
      process.execPath,
      [bin, 'beats', sample('demo/script.md'), '-o', 'bundle-beats.csv'],
      { encoding: 'utf8', cwd: tmp },
    );
    expect(r.status).toBe(1);
    expect(existsSync(join(tmp, 'bundle-beats.csv'))).toBe(true);
    expect(read(join(tmp, 'bundle-beats.csv'))).toBe(read(join(tmp, 'beats.csv')));
  });
});
