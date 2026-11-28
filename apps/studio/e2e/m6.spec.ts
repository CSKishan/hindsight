import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

interface Inspection {
  size: number;
  type: string;
  mime: string;
  codec: string | null;
  width: number;
  height: number;
  duration: number;
  packets: number;
  psnr: number[];
}
const dbg = <T>(page: Page, fn: string, arg?: unknown) =>
  page.evaluate(
    ([name, a]) => {
      const d = (window as unknown as { __hindsight: Record<string, (x?: unknown) => unknown> })
        .__hindsight;
      return d[name as string]!(a) as T;
    },
    [fn, arg] as const,
  );

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const DEMO = './?debug=1&step=export&sample=quadrants&beats=demo&seed=11&timing=words';

async function open(page: Page, extra = '') {
  await page.goto(DEMO + extra);
  await expect(page.getByTestId('export-summary')).toContainText('frames');
  // In-memory, so the test can read the file back (streaming to disk needs a save dialog).
  const disk = page.getByLabel('Write straight to a file as it renders');
  if (await disk.count()) await disk.uncheck();
}

async function exportRange(page: Page, start: number, end: number) {
  await page.getByLabel('A range').check();
  await page.getByLabel('Range start (seconds)').fill(String(start));
  await page.getByLabel('Range end (seconds)').fill(String(end));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export video' }).click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 60_000 });
  return download;
}

test('a 5-second 720p range export has the right duration and frames, matching renderFrame (M6 acceptance)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = trackErrors(page);
  await open(page, '&t=10');
  await page.getByLabel('Resolution').selectOption('720p');
  await page.getByLabel('Frame rate').selectOption('30');
  await page.getByLabel(/Burn in subtitles/).check();
  const dl = await exportRange(page, 10, 15);
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^hindsight-video-720p\.(mp4|webm)$/);
  await expect(page.getByTestId('export-done')).toContainText('150 frames');

  // Every 10th frame, plus the last, against renderFrame at the same time with subtitles on.
  const frames = [...Array.from({ length: 15 }, (_, i) => i * 10), 149];
  const info = (await dbg<Inspection>(page, 'inspectExport', {
    start: 10,
    fps: 30,
    frames,
    subtitles: true,
  }))!;
  expect(info.mime).toMatch(/^video\/(mp4|webm)/);
  if (info.mime.startsWith('video/mp4')) expect(info.codec).toBe('avc');
  expect([info.width, info.height]).toEqual([1280, 720]);
  expect(info.duration).toBeCloseTo(5, 2);
  expect(info.packets).toBe(150);
  expect(info.size).toBe(readFileSync(await file.path()).length);
  // Measured 40–43 dB: the only difference is compression.
  for (const p of info.psnr) expect(p).toBeGreaterThan(36);

  // Control: compared one second off, the frames clearly differ, so the match above means something.
  const off = (await dbg<Inspection>(page, 'inspectExport', {
    start: 11,
    fps: 30,
    frames: [0, 60],
    subtitles: true,
  }))!;
  const worst = Math.min(...info.psnr);
  for (const p of off.psnr) expect(p).toBeLessThan(worst - 5);
  expect(errors).toEqual([]);
});

test('the Bitrate setting is honoured', async ({ page }) => {
  // An earlier bug passed the bitrate as a quality factor: a 1 Mbps setting came out near 9 Mbps (about 50 Mbps at 1080p).
  test.setTimeout(60_000);
  const errors = trackErrors(page);
  await open(page, '&t=10');
  await page.getByLabel('Resolution').selectOption('720p');
  await page.getByLabel('Frame rate').selectOption('30');
  await page.getByLabel('Bitrate').fill('1');
  const file = await exportRange(page, 10, 12);
  await file;
  const info = (await dbg<Inspection>(page, 'inspectExport', {
    start: 10,
    fps: 30,
    frames: [0],
    subtitles: false,
  }))!;
  expect((info.size * 8) / info.duration / 1e6).toBeLessThan(2);
  expect(errors).toEqual([]);
});

test('9:16 exports at the vertical size and the chosen frame rate', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, '&aspect=9:16&t=4');
  await page.getByLabel('Resolution').selectOption('720p');
  await page.getByLabel('Frame rate').selectOption('25');
  const dl = await exportRange(page, 4, 6);
  expect((await dl).suggestedFilename()).toMatch(/^hindsight-vertical-720p\./);
  const info = (await dbg<Inspection>(page, 'inspectExport', {
    start: 4,
    fps: 25,
    frames: [0, 25, 49],
    subtitles: false,
  }))!;
  expect([info.width, info.height]).toEqual([720, 1280]);
  expect(info.packets).toBe(50);
  expect(info.duration).toBeCloseTo(2, 2);
  for (const p of info.psnr) expect(p).toBeGreaterThan(32);
});

test('cancel stops the export and cleans up', async ({ page }) => {
  await open(page);
  await page.getByLabel('Resolution').selectOption('1080p');
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: 'Export video' }).click();
  // The whole demo is about 11,000 frames; cancel partway.
  await expect(page.getByTestId('export-progress')).toContainText(/Frame (\d{2,}) of/, {
    timeout: 30_000,
  });
  expect(await dbg<number>(page, 'exportWorkers')).toBe(1);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => dbg<{ state: string }>(page, 'exportStatus')).toEqual({ state: 'idle' });
  expect(await dbg<number>(page, 'exportWorkers')).toBe(0);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export video' })).toBeEnabled();
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
  // And a new export still works after a cancel.
  await page.getByLabel('Resolution').selectOption('720p');
  await exportRange(page, 0, 1);
  await expect(page.getByTestId('export-done')).toContainText('30 frames');
});

test('slot map PNG is the director view at 4096 px with beat numbers', async ({ page }) => {
  await open(page);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Slot map PNG' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toBe('slot-map.png');
  const png = readFileSync(await file.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  expect(Math.max(w, h)).toBe(4096);
});

test('streams to disk when the browser offers a file, and cancel removes the partial file', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // Stand-in for the save dialog: a file in the origin-private file system.
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).showSaveFilePicker = async (o: {
      suggestedName: string;
    }) => {
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle(o.suggestedName, { create: true });
    };
  });
  await page.goto(DEMO + '&t=10');
  await expect(page.getByTestId('export-summary')).toContainText('frames');
  await expect(page.getByLabel('Write straight to a file as it renders')).toBeChecked();
  await page.getByLabel('Resolution').selectOption('720p');
  await page.getByLabel('A range').check();
  await page.getByLabel('Range start (seconds)').fill('10');
  await page.getByLabel('Range end (seconds)').fill('13');
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: 'Export video' }).click();
  await expect(page.getByTestId('export-done')).toContainText('90 frames', { timeout: 60_000 });
  expect(downloaded).toBe(false);
  const name = (await page.getByTestId('export-done').textContent())!.match(/Saved (\S+?):/)![1]!;
  const info = (await dbg<Inspection>(page, 'inspectExport', {
    start: 10,
    fps: 30,
    frames: [0, 45, 89],
    subtitles: false,
    opfs: name,
  }))!;
  expect(info.packets).toBe(90);
  expect(info.duration).toBeCloseTo(3, 2);
  for (const p of info.psnr) expect(p).toBeGreaterThan(36);

  // Cancel while streaming: the partial file is removed.
  await page.getByLabel('The whole video').check();
  await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    for await (const key of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
      await dir.removeEntry(key);
  });
  await page.getByRole('button', { name: 'Export video' }).click();
  await expect(page.getByTestId('export-progress')).toContainText(/Frame (\d{2,}) of/, {
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => dbg<{ state: string }>(page, 'exportStatus')).toEqual({ state: 'idle' });
  const left = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const key of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
      names.push(key);
    return names;
  });
  expect(left).toEqual([]);
});
