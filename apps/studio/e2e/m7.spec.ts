import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { strToU8, unzipSync, zipSync, strFromU8 } from 'fflate';

const samples = (p: string) => fileURLToPath(new URL(`../../../samples/${p}`, import.meta.url));
const beatImages = () =>
  readdirSync(samples('images/beat-names'))
    .filter((f) => f.endsWith('.png'))
    .sort()
    .map((f) => samples(`images/beat-names/${f}`));

type Hooks = Record<string, (...a: unknown[]) => unknown>;
const call = <T>(page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([n, a]) =>
      (window as unknown as { __hindsight: Hooks }).__hindsight[n as string]!(
        ...(a as unknown[]),
      ) as T,
    [name, args] as const,
  );

const step = (page: Page, title: string) =>
  page
    .getByRole('navigation', { name: 'Steps' })
    .getByRole('button')
    .filter({ hasText: title })
    .click();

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

/** Builds a full project through the UI: script, style block, logo, images, timing, audio, a custom style, settings. */
async function buildProject(page: Page) {
  await page.goto('./?debug=1');
  await page.getByLabel('Project name').fill('Gull Point');
  await page.getByTestId('script-file').setInputFiles(samples('demo/script.md'));
  await expect(page.getByTestId('beat-summary')).toContainText('60 beats');
  await step(page, 'Prompts');
  await page.getByRole('button', { name: 'Use the sample style block' }).click();
  await step(page, 'Logo');
  await page.getByRole('button', { name: 'Four quadrants' }).click();
  await expect(page.getByTestId('palette').getByRole('listitem')).toHaveCount(4);
  await step(page, 'Images');
  await page.getByTestId('image-files').setInputFiles(beatImages().slice(0, 40));
  await expect(page.getByRole('status')).toContainText('40 of 40 images placed', {
    timeout: 30_000,
  });
  await step(page, 'Voiceover and timing');
  await page.getByTestId('timing-file').setInputFiles(samples('demo/timings.words.json'));
  await expect(page.getByTestId('match-rate')).toContainText('100.0%');
  await page
    .getByTestId('audio-file')
    .setInputFiles({ name: 'voiceover.wav', mimeType: 'audio/wav', buffer: silentWav(20) });
  await expect(page.getByTestId('audio-name')).toContainText('voiceover.wav');
  await step(page, 'Subtitles');
  await page.getByText('Style editor').click();
  await page.getByRole('combobox', { name: 'Case' }).selectOption('upper');
  await page.getByLabel('Style name').fill('Loud pill');
  await step(page, 'Camera and reveal');
  await page.getByRole('button', { name: 'Lively' }).click();
  await page.getByLabel('Wordmark text').fill('Gull Point');
  // Wait for the autosave (1 s after the last change).
  await expect(page.getByTestId('save-status')).toContainText('Saved in this browser', {
    timeout: 10_000,
  });
  await page.waitForTimeout(1500);
}

async function frame(page: Page, t: number): Promise<string> {
  await expect.poll(() => call<boolean>(page, 'assetsReady'), { timeout: 20_000 }).toBe(true);
  await page.waitForFunction(() => document.documentElement.dataset.stylefonts === 'ready');
  return call<string>(page, 'frame', t, 640, 360);
}

test('reload restores everything (M7 acceptance)', async ({ page }) => {
  test.setTimeout(120_000);
  await buildProject(page);
  const before = await call<string>(page, 'snapshot');
  const frameBefore = await frame(page, 12);
  await page.reload();
  await expect(page.getByLabel('Project name')).toHaveValue('Gull Point');
  await expect.poll(() => call<boolean>(page, 'assetsReady'), { timeout: 20_000 }).toBe(true);
  await expect
    .poll(async () => JSON.parse(await call<string>(page, 'snapshot')), { timeout: 20_000 })
    .toEqual(JSON.parse(before));
  expect(await frame(page, 12)).toBe(frameBefore);
  // The voiceover came back too.
  await step(page, 'Voiceover and timing');
  await expect(page.getByTestId('audio-name')).toContainText('voiceover.wav');
  await step(page, 'Camera and reveal');
  await expect(page.getByRole('button', { name: 'Lively' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('save and open in a fresh profile restores it exactly (M7 acceptance)', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await buildProject(page);
  const before = await call<string>(page, 'snapshot');
  const frameBefore = await frame(page, 12);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = await dl;
  expect(saved.suggestedFilename()).toBe('gull-point.hindsight');
  const path = await saved.path();

  const fresh = await browser.newContext();
  const page2 = await fresh.newPage();
  await page2.goto('./?debug=1');
  await expect(page2.getByTestId('save-status')).toContainText('Not saved yet');
  await page2.getByTestId('open-project').setInputFiles({
    name: 'gull-point.hindsight',
    mimeType: 'application/zip',
    buffer: readFileSync(path),
  });
  await expect(
    page2.getByRole('status').filter({ hasText: 'Opened gull-point.hindsight' }),
  ).toBeVisible({
    timeout: 20_000,
  });
  await expect.poll(() => call<boolean>(page2, 'assetsReady'), { timeout: 20_000 }).toBe(true);
  await expect
    .poll(async () => JSON.parse(await call<string>(page2, 'snapshot')), { timeout: 20_000 })
    .toEqual(JSON.parse(before));
  expect(await frame(page2, 12)).toBe(frameBefore);
  await fresh.close();
});

test('opening refuses newer or damaged files with a clear message', async ({ page }) => {
  await page.goto('./?debug=1');
  const project = {
    format: 'hindsight',
    version: 99,
    name: 'Future',
  };
  const zip = zipSync({ 'project.json': strToU8(JSON.stringify(project)) });
  await page
    .getByTestId('open-project')
    .setInputFiles({
      name: 'future.hindsight',
      mimeType: 'application/zip',
      buffer: Buffer.from(zip),
    });
  await expect(page.getByRole('status').filter({ hasText: 'newer Hindsight' })).toBeVisible();
  await page
    .getByTestId('open-project')
    .setInputFiles({
      name: 'junk.hindsight',
      mimeType: 'application/zip',
      buffer: Buffer.from('nope'),
    });
  await expect(
    page.getByRole('status').filter({ hasText: "isn't a Hindsight project" }),
  ).toBeVisible();
});

test('the saved file holds project.json, the script, logo, images, timing and voiceover', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await buildProject(page);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const entries = unzipSync(readFileSync(await (await dl).path()));
  const names = Object.keys(entries).sort();
  expect(names).toContain('project.json');
  expect(names).toContain('script/script.md');
  expect(names).toContain('logo/logo.png');
  expect(names).toContain('timing/timings.words.json');
  expect(names).toContain('audio/voiceover.wav');
  expect(names.filter((n) => n.startsWith('images/'))).toHaveLength(40);
  const project = JSON.parse(strFromU8(entries['project.json']!));
  expect(project).toMatchObject({ format: 'hindsight', version: 1, name: 'Gull Point' });
  expect(strFromU8(entries['script/script.md']!)).toBe(
    readFileSync(samples('demo/script.md'), 'utf8'),
  );
});

test('New project asks first, then clears the project and its autosave', async ({ page }) => {
  await page.goto('./?debug=1');
  await page.getByRole('button', { name: 'Use the demo script' }).click();
  await expect(page.getByTestId('beat-summary')).toContainText('60 beats');
  await expect(page.getByTestId('save-status')).toContainText('Saved in this browser', {
    timeout: 10_000,
  });
  await page.getByRole('button', { name: 'New', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Start a new project?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('beat-summary')).toBeVisible();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await dialog.getByRole('button', { name: 'Start new' }).click();
  await expect(page.getByTestId('beat-summary')).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('beat-summary')).toHaveCount(0);
});

test('camera presets: Calm, Default and Lively, and Custom once a value changes', async ({
  page,
}) => {
  await page.goto('./?debug=1&step=camera&sample=quadrants&beats=demo');
  const group = page.getByRole('group', { name: 'Camera preset' });
  await expect(group.getByRole('button', { name: 'Default' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await group.getByRole('button', { name: 'Calm' }).click();
  await expect(group.getByRole('button', { name: 'Calm' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('camera-preset')).toContainText('Slower');
  await page.getByLabel('Act-change swoop').fill('3.3');
  await expect(group.getByRole('button', { name: 'Custom' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Tooltips carry the spec's "what it does" text.
  await expect(page.locator('.field', { hasText: 'Push-in on hold' })).toHaveAttribute(
    'title',
    'Slow push-in during a hold',
  );
});
