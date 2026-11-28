import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { parseAss } from '../../../packages/core/test/ass-parser.ts';

const samples = (p: string) => fileURLToPath(new URL(`../../../samples/${p}`, import.meta.url));
const imagesIn = (dir: string) =>
  readdirSync(samples(`images/${dir}`))
    .filter((f) => f.endsWith('.png'))
    .sort()
    .map((f) => samples(`images/${dir}/${f}`));

interface DebugImage {
  fileName: string;
  beatId: string | null;
  mode: string;
  confidence: string;
  history: string[];
  promptText: string;
}
interface Debug {
  images(): DebugImage[];
  beats(): Array<{ id: string; number: string; text: string }>;
  info(): { duration: number; cues: number } | null;
  sync(): { frames: number; audioFrames: number; maxLag: number };
  resetSync(): void;
  audio(): HTMLAudioElement | null;
  setSpeed(v: number): void;
  t(): number;
}
const dbg = <T>(page: Page, f: (d: Debug) => T) =>
  page.evaluate((src) => {
    const fn = new Function('d', `return (${src})(d)`) as (d: Debug) => T;
    return fn((window as unknown as { __hindsight: Debug }).__hindsight);
  }, f.toString());

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const step = (page: Page, title: string) =>
  page
    .getByRole('navigation', { name: 'Steps' })
    .getByRole('button')
    .filter({ hasText: title })
    .click();

test('demo script, prompts and images go end to end with no manual mapping', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('./?debug=1');
  await page.getByTestId('script-file').setInputFiles(samples('demo/script.md'));
  await expect(page.getByTestId('beat-summary')).toContainText('60 beats in 4 acts');

  await step(page, 'Prompts');
  await page.getByRole('button', { name: 'Use the sample style block' }).click();
  await expect(page.getByTestId('prompt-preview')).toContainText('In 1871, a stone tower');

  await step(page, 'Logo');
  await page.getByRole('button', { name: 'Four quadrants' }).click();
  await expect(page.locator('#viewer-canvas')).toBeVisible();

  await step(page, 'Images');
  await page.getByTestId('image-files').setInputFiles(imagesIn('comfy-prompt'));
  await expect(page.getByRole('status')).toContainText('60 of 60 images placed (promptMatch)', {
    timeout: 30_000,
  });
  const images = await dbg(page, (d) => d.images());
  const beats = new Map((await dbg(page, (d) => d.beats())).map((b) => [b.id, b]));
  expect(images).toHaveLength(60);
  for (const img of images) {
    expect(img.mode).toBe('promptMatch');
    expect(img.confidence).toBe('high');
    // The prompt embedded in each image names its beat's spoken text.
    expect(img.promptText).toContain(beats.get(img.beatId!)!.text);
  }
  await expect(page.getByTestId('confidence').filter({ hasText: 'prompt · high' })).toHaveCount(60);
  await expect(page.getByTestId('image-summary')).toContainText('60 of 60 beats have an image');
  expect(errors).toEqual([]);
});

test('beat-number names and generator counters order themselves; the review shows confidence and flags', async ({
  page,
}) => {
  await page.goto('./?debug=1&step=images&sample=quadrants&beats=demo');
  await expect(page.getByRole('region', { name: 'Viewer' })).toBeVisible();
  await page.getByTestId('image-files').setInputFiles(imagesIn('comfy-counter'));
  await expect(page.getByRole('status')).toContainText('60 of 60 images placed (counter)', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('confidence').filter({ hasText: 'counter · medium' })).toHaveCount(
    60,
  );

  // A second batch named by beat number replaces every image and keeps the old ones in history.
  await page.getByTestId('image-files').setInputFiles(imagesIn('beat-names'));
  await expect(page.getByRole('status')).toContainText('60 replaced', { timeout: 30_000 });
  await expect(page.getByTestId('confidence').filter({ hasText: 'name · high' })).toHaveCount(60);

  // A copy of an image under another name is a duplicate, and goes to the tray.
  const dup = readFileSync(samples('images/beat-names/beat_001.png'));
  await page
    .getByTestId('image-files')
    .setInputFiles({ name: 'copy-of-first.png', mimeType: 'image/png', buffer: dup });
  await expect(page.getByTestId('image-summary')).toContainText('2 duplicates');
  await expect(page.getByRole('region', { name: 'Unassigned tray' })).toContainText(
    'copy-of-first.png',
  );

  // File-time ordering with identical times flags ties (order uncertain), on a fresh board.
  await page.goto('./?debug=1&step=images&sample=quadrants&beats=demo');
  await expect(page.getByRole('region', { name: 'Viewer' })).toBeVisible();
  const buffers = [2, 3, 4].map((n) => ({
    name: `shot ${n}.png`,
    mimeType: 'image/png',
    buffer: readFileSync(samples(`images/comfy-counter/Krea2_turbo_0000${n}_.png`)),
  }));
  await page.getByLabel('Ordering mode').selectOption('modifiedTime');
  await page.getByTestId('image-files').setInputFiles(buffers);
  await expect(page.getByTestId('image-summary')).toContainText('3 in time ties');
  await expect(page.locator('.slot[data-beat="1"] .flag.tie')).toBeVisible();
  await expect(page.locator('.slot[data-beat="1"]').getByTestId('confidence')).toHaveText(
    'time · low',
  );
  await expect(page.locator('.slot.gap')).toHaveCount(57);
});

test('replace keeps history, and history can be restored', async ({ page }) => {
  await page.goto('./?debug=1&step=images&sample=quadrants&beats=demo');
  await expect(page.getByRole('region', { name: 'Viewer' })).toBeVisible();
  await page.getByTestId('image-files').setInputFiles(imagesIn('beat-names').slice(0, 5));
  await expect(page.getByRole('status')).toContainText('5 of 5 images placed');
  const slot = page.locator('.slot[data-beat="2"]');
  await expect(slot.getByRole('img')).toHaveAttribute('alt', /beat_002\.png/);
  await slot
    .getByLabel("Replace beat 2's image")
    .setInputFiles(samples('images/comfy-counter/Krea2_turbo_00040_.png'));
  await expect(page.getByRole('status')).toContainText('beat_002.png is kept in history');
  await expect(slot.getByRole('img')).toHaveAttribute('alt', /Krea2_turbo_00040_/);
  await slot.getByRole('button', { name: 'History of beat 2 (1)' }).click();
  await slot.getByRole('button', { name: 'Restore' }).click();
  await expect(slot.getByRole('img').first()).toHaveAttribute('alt', /beat_002\.png/);
  const images = await dbg(page, (d) => d.images());
  const restored = images.find((i) => i.fileName === 'beat_002.png')!;
  expect(restored.history).toHaveLength(1);
  expect(images.find((i) => i.fileName === 'Krea2_turbo_00040_.png')!.beatId).toBeNull();
});

/** A silent 8 kHz, 8-bit mono WAV. */
function silentWav(seconds: number): Buffer {
  const rate = 8000;
  const n = rate * seconds;
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  return b;
}

test('the preview stays within one frame of the audio over 5 minutes', async ({ page }) => {
  // At 16× this takes about 20 s, but a busy machine (other tests encoding video in parallel)
  // slows audio playback, so the loop waits on the audio clock rather than a sample count.
  test.setTimeout(240_000);
  await page.goto('./?debug=1&step=voiceover&sample=quadrants&beats=demo&timing=words');
  await expect(page.getByTestId('match-rate')).toContainText('100.0%');
  await page
    .getByTestId('audio-file')
    .setInputFiles({ name: 'voiceover.wav', mimeType: 'audio/wav', buffer: silentWav(310) });
  await expect(page.getByTestId('audio-name')).toContainText('voiceover.wav · 5:10');
  // 16× so five minutes of audio play in about 20 s.
  await dbg(page, (d) => {
    d.setSpeed(16);
    d.resetSync();
  });
  await page.getByRole('button', { name: 'Play or pause' }).click();
  const samples: Array<{ t: number; audio: number }> = [];
  const deadline = Date.now() + 200_000;
  while (Date.now() < deadline) {
    const s = await page.evaluate(() => {
      const d = (window as unknown as { __hindsight: Debug }).__hindsight;
      const canvas = document.getElementById('viewer-canvas') as HTMLCanvasElement;
      return {
        t: Number(canvas.dataset.t),
        audio: d.audio()!.currentTime,
        rate: d.audio()!.playbackRate,
      };
    });
    samples.push(s);
    if (s.audio >= 300) break;
    await page.waitForTimeout(50);
  }
  expect(samples.at(-1)!.audio).toBeGreaterThanOrEqual(300);
  const stats = await dbg(page, (d) => d.sync());
  // Every frame drawn while the audio played took its time from the audio clock…
  expect(stats.audioFrames).toBeGreaterThan(300);
  // …and the audio moved less than one 60 fps frame (in real time) while a frame was drawn.
  expect(stats.maxLag / 16).toBeLessThan(1 / 60);
  // The drawn time never runs ahead of the audio. The gap seen from here also includes this test's
  // own sampling latency (reading the canvas, then the audio, across tasks), which grows when other
  // tests load the machine; the in-app measurement above is the one-frame check.
  for (const s of samples.slice(5)) {
    expect(s.t).toBeLessThanOrEqual(s.audio + 0.0005); // dataset.t is rounded to 1 ms
    expect((s.audio - s.t) / 16).toBeLessThan(0.1);
  }
});

const PRESET_IDS = [
  'clean-pill',
  'outline-bold',
  'karaoke',
  'pop-words',
  'lower-third',
  'typewriter',
  'minimal',
];

async function drawnFrame(page: Page, t: number): Promise<Buffer> {
  await page.waitForFunction((want) => {
    const c = document.getElementById('viewer-canvas');
    const root = document.documentElement;
    return (
      !!c &&
      Math.abs(Number(c.dataset.t) - want) < 0.002 &&
      c.dataset.fonts === 'ready' &&
      root.dataset.stylefonts === 'ready' &&
      document.fonts.status === 'loaded'
    );
  }, t);
  // One more frame after the fonts settle.
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const png = await page.evaluate(() =>
    (document.getElementById('viewer-canvas') as HTMLCanvasElement)
      .toDataURL('image/png')
      .slice('data:image/png;base64,'.length),
  );
  return Buffer.from(png, 'base64');
}

/** renderFrame at a fixed size (half of 1080p), once the style's fonts have loaded. */
async function goldenFrame(page: Page, t: number, aspect: '16:9' | '9:16'): Promise<Buffer> {
  await drawnFrame(page, t);
  const [w, h] = aspect === '16:9' ? [960, 540] : [540, 960];
  const b64 = await page.evaluate(
    ([tt, ww, hh]) =>
      (
        window as unknown as {
          __hindsight: { frame(t: number, w: number, h: number): Promise<string> };
        }
      ).__hindsight.frame(tt!, ww!, hh!),
    [t, w, h],
  );
  return Buffer.from(b64, 'base64');
}

for (const aspect of ['16:9', '9:16'] as const) {
  for (const id of PRESET_IDS) {
    test(`subtitle preset golden: ${id} at ${aspect}`, async ({ page }) => {
      const errors = trackErrors(page);
      // Beat 1 at 2.2 s: the 1871 label, and karaoke/typewriter mid-cue.
      await page.goto(
        `./?debug=1&sample=quadrants&beats=demo&seed=11&timing=words&t=2.2&style=${id}&aspect=${aspect}`,
      );
      const frame = await goldenFrame(page, 2.2, aspect);
      expect(frame).toMatchSnapshot(`sub-${id}-${aspect === '16:9' ? '16x9' : '9x16'}.png`);
      expect(errors).toEqual([]);
    });
  }
}

test('style editor changes show live; a custom style saves, reloads and exports', async ({
  page,
}) => {
  await page.goto('./?debug=1&step=subtitles&sample=quadrants&beats=demo&timing=words&t=2.2');
  const before = await drawnFrame(page, 2.2);
  await page.getByText('Style editor', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Case' }).selectOption('upper');
  await expect(page.getByTestId('active-style')).toHaveText('Custom (based on Clean pill)');
  await expect.poll(async () => (await drawnFrame(page, 2.2)).equals(before)).toBe(false);
  await page.getByLabel('Style name').fill('Loud pill');
  await expect(page.getByTestId('active-style')).toHaveText('Loud pill');

  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export style' }).click();
  const json = readFileSync(await (await dl).path(), 'utf8');
  expect(JSON.parse(json)).toMatchObject({
    name: 'Loud pill',
    case: 'upper',
    basedOn: 'clean-pill',
  });

  // Saved in this browser: still there after a reload.
  await page.reload();
  await step(page, 'Subtitles');
  const group = page.getByRole('group', { name: 'Subtitle styles' });
  await expect(group.getByRole('button', { name: /Loud pill/ })).toBeVisible();

  // And it imports into a browser that has never seen it.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await step(page, 'Subtitles');
  await expect(group.getByRole('button', { name: /Loud pill/ })).toHaveCount(0);
  await page
    .getByTestId('style-file')
    .setInputFiles({ name: 'loud.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  await expect(page.getByTestId('active-style')).toHaveText('Loud pill');
});

test('the Shorts safe-area guide shows over the 9:16 preview', async ({ page }) => {
  await page.goto('./?debug=1&step=subtitles&sample=quadrants&beats=demo&aspect=9:16&t=2.2');
  await expect(page.getByTestId('active-style')).toHaveText('Pop words');
  await expect(page.getByTestId('safe-area')).toHaveCount(0);
  await page.getByLabel('Show the safe-area guide').check();
  const guide = page.getByTestId('safe-area');
  await expect(guide).toBeVisible();
  await expect(guide).toContainText('Shorts UI covers the hatched area');
  const g = (await guide.locator('.sb').boundingBox())!;
  const screen = (await page.locator('.screen').boundingBox())!;
  expect(g.height / screen.height).toBeCloseTo(0.2, 1);
});

test('SRT, VTT and ASS exports open correctly', async ({ page }) => {
  await page.goto(
    './?debug=1&step=subtitles&sample=quadrants&beats=demo&timing=words&style=karaoke',
  );
  await expect(page.locator('#viewer-canvas')).toBeVisible();
  const cues = (await dbg(page, (d) => d.info()))!.cues;
  const get = async (name: string) => {
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name }).click();
    const d = await dl;
    return { file: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
  };
  const srt = await get('Export SRT');
  expect(srt.file).toBe('subtitles.srt');
  const blocks = srt.text.trim().split(/\r?\n\r?\n/);
  expect(blocks).toHaveLength(cues);
  for (const [i, b] of blocks.entries()) {
    const [n, times] = b.split(/\r?\n/);
    expect(Number(n)).toBe(i + 1);
    expect(times).toMatch(/^\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}$/);
  }
  const vtt = await get('Export VTT');
  expect(vtt.text.startsWith('WEBVTT')).toBe(true);
  expect(vtt.text.match(/-->/g)).toHaveLength(cues);
  const ass = await get('Export ASS');
  const parsed = parseAss(ass.text);
  expect(parsed.styles).toHaveLength(1);
  expect(parsed.styles[0]!.Fontname).toBe('DM Sans');
  expect(parsed.events).toHaveLength(cues);
  // Karaoke: \k timings on every event.
  expect(parsed.events.every((e) => /\\k\d+/.test(e.Text!))).toBe(true);
});
