import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';

const RING = './?sample=ring-gap-bar&beats=101&seed=11&debug=1';

interface Debug {
  camera(t: number): { x: number; y: number; w: number; kind: string } | null;
  directorPoint(k: number): { x: number; y: number } | null;
  info(): {
    tiles: number;
    pitchX: number;
    order: number[];
    moves: string[];
    pullStart: number;
    duration: number;
  } | null;
}

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function openRing(page: Page, extra = '') {
  await page.goto(RING + extra);
  await page.waitForFunction(
    () => !!(window as unknown as { __hindsight?: Debug }).__hindsight?.info(),
  );
}

const info = (page: Page) =>
  page.evaluate(() => (window as unknown as { __hindsight: Debug }).__hindsight.info()!);

/** Waits until the viewer has drawn time t with the fonts loaded. */
async function drawnAt(page: Page, t: number) {
  await page.waitForFunction((want) => {
    const c = document.getElementById('viewer-canvas');
    return !!c && Math.abs(Number(c.dataset.t) - want) < 0.002 && c.dataset.fonts === 'ready';
  }, t);
}

test('the ring sample moves exactly like the core golden trajectory (M3 golden, M4 parity)', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openRing(page);
  const golden = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          '../../../packages/core/test/__golden__/ring-101-seed11.camera.json',
          import.meta.url,
        ),
      ),
      'utf8',
    ),
  ) as { tiles: number; pitchX: number; order: number[]; duration: number; samples: string[] };
  const got = await info(page);
  expect(got.tiles).toBe(101);
  expect(got.pitchX).toBe(golden.pitchX);
  expect(got.order).toEqual(golden.order);
  expect(got.duration).toBeCloseTo(golden.duration, 9);

  const picks = golden.samples.filter((_, i) => i % 23 === 0);
  const cams = await page.evaluate(
    (ts) => ts.map((t) => (window as unknown as { __hindsight: Debug }).__hindsight.camera(t)!),
    picks.map((s) => Number(s.split(' ')[0])),
  );
  picks.forEach((s, i) => {
    const [, x, y, w, kind] = s.split(' ');
    const c = cams[i]!;
    expect(Math.abs(c.x - Number(x))).toBeLessThan(0.0051);
    expect(Math.abs(c.y - Number(y))).toBeLessThan(0.0051);
    expect(Math.abs(c.w - Number(w))).toBeLessThan(0.0051);
    expect(c.kind).toBe(kind);
  });
  expect(errors).toEqual([]);
});

test('transport, jump-to and keyboard shortcuts', async ({ page }) => {
  const errors = trackErrors(page);
  await openRing(page);
  const tile = page.getByTestId('now-tile');
  const move = page.getByTestId('move-chip');
  await expect(tile).toHaveText('1 / 101');

  await page.getByRole('button', { name: 'Play or pause' }).click();
  await expect(page.getByTestId('time')).not.toHaveText(/^0:00 /, { timeout: 5000 });
  await page.getByRole('button', { name: 'Play or pause' }).click();

  const jumps = page.getByRole('group', { name: 'Jump to' });
  await jumps.getByRole('button', { name: 'Nudge' }).click();
  await expect(move).toHaveText(/NUDGE/);
  await jumps.getByRole('button', { name: 'Glide' }).click();
  await expect(move).toHaveText(/GLIDE/);
  await jumps.getByRole('button', { name: 'Act change' }).click();
  await expect(move).toHaveText(/SWOOP/);
  await jumps.getByRole('button', { name: 'Pull-back' }).click();
  await expect(move).toHaveText(/PULL-BACK/);
  await jumps.getByRole('button', { name: 'Reveal' }).click();
  await expect(move).toHaveText(/REVEAL/);
  await expect(page.getByTestId('now-beat')).toHaveText('Logo reveal');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Home');
  await expect(tile).toHaveText('1 / 101');
  await page.keyboard.press('ArrowRight');
  await expect(tile).toHaveText('2 / 101');
  await page.keyboard.press('ArrowRight');
  await expect(tile).toHaveText('3 / 101');
  await page.keyboard.press('ArrowLeft');
  await expect(tile).toHaveText('2 / 101');
  // Acts are 25/25/25/26, so act 2 starts at beat 26.
  await page.keyboard.press('Shift+ArrowRight');
  await expect(tile).toHaveText('26 / 101');
  await expect(page.getByTestId('act-chip')).toHaveText('Act 2');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(tile).toHaveText('1 / 101');
  await page.keyboard.press('End');
  await expect(move).toHaveText(/REVEAL/);
  const play = page.getByRole('button', { name: 'Play or pause' });
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await expect(play).toHaveText('Pause');
  await page.keyboard.press('Space');
  await expect(play).toHaveText('Play');
  expect(errors).toEqual([]);
});

test("director's view: click seeks, drag swaps and pins", async ({ page }) => {
  const errors = trackErrors(page);
  await openRing(page);
  const point = (k: number) =>
    page.evaluate(
      (i) => (window as unknown as { __hindsight: Debug }).__hindsight.directorPoint(i)!,
      k,
    );

  const p40 = await point(40);
  await page.mouse.click(p40.x, p40.y);
  await expect(page.getByTestId('now-tile')).toHaveText('41 / 101');

  const before = (await info(page)).order;
  const a = await point(9);
  const b = await point(11);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('status')).toHaveText(/Swapped beats 10 and 12/);
  await expect
    .poll(async () => {
      const o = (await info(page)).order;
      return [o[9], o[11]];
    })
    .toEqual([before[11], before[9]]);
  await expect(page.getByTestId('pins').getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear all pins' }).click();
  await expect(page.getByTestId('pins')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('changing the tile shape lays the board out again and clears the pins', async ({ page }) => {
  const errors = trackErrors(page);
  await openRing(page);
  const point = (k: number) =>
    page.evaluate(
      (i) => (window as unknown as { __hindsight: Debug }).__hindsight.directorPoint(i)!,
      k,
    );
  const a = await point(9);
  const b = await point(11);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('pins').getByRole('listitem')).toHaveCount(2);

  await page.getByLabel('Tile shape').selectOption('9:16');
  await expect(page.getByRole('status')).toHaveText(/tiles are now 9:16.*2 pins were cleared/);
  await expect(page.getByTestId('pins')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('visibility modes change what the viewer shows', async ({ page }) => {
  await openRing(page, '&t=30');
  await drawnAt(page, 30);
  const shot = () =>
    page.evaluate(() =>
      (document.getElementById('viewer-canvas') as HTMLCanvasElement).toDataURL(),
    );
  const all = await shot();
  const controls = page.getByRole('region', { name: 'Preview controls' });
  await controls.getByLabel('Sealed grey cards').check();
  await expect.poll(shot).not.toBe(all);
  const sealed = await shot();
  await controls.getByLabel('Appear on arrival').check();
  await expect.poll(shot).not.toBe(sealed);
  await controls.getByLabel('Already on the board').check();
  await expect.poll(shot).toBe(all);
});

test('Logo step: upload an SVG, and a clear message when a URL cannot be fetched', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.goto('./?step=logo');
  await page
    .getByTestId('logo-file')
    .setInputFiles(
      fileURLToPath(new URL('../../../samples/shapes/quadrants.svg', import.meta.url)),
    );
  await expect(page.getByTestId('palette').getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('img', { name: /logo mask/ })).toBeVisible();

  await page.getByText('Paste SVG or load from a URL').click();
  await page.getByLabel('Logo URL').fill('http://127.0.0.1:9/logo.png');
  await page.getByRole('button', { name: 'Fetch' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    "That site doesn't allow downloads from other pages. Save the image and upload it instead.",
  );
  // The failed fetch logs a network error in the console; nothing else should.
  expect(errors.filter((e) => !/Failed to load resource|ERR_CONNECTION|fetch/i.test(e))).toEqual(
    [],
  );
});

test('reveal golden screenshot: wash and wordmark (M4 acceptance)', async ({ page }) => {
  const errors = trackErrors(page);
  await openRing(page, '&t=reveal');
  const { duration } = await info(page);
  // revealTime = min(duration, pullEnd + 0.8); the end hold is 4 s, so pullEnd = duration - 4.
  await drawnAt(page, duration - 4 + 0.8);
  await expect(page.getByTestId('move-chip')).toHaveText(/REVEAL/);
  // The canvas pixels only (the HUD chips are HTML on top and not part of the video).
  const png = await page.evaluate(() =>
    (document.getElementById('viewer-canvas') as HTMLCanvasElement)
      .toDataURL('image/png')
      .slice('data:image/png;base64,'.length),
  );
  expect(Buffer.from(png, 'base64')).toMatchSnapshot('ring-101-reveal.png');
  expect(errors).toEqual([]);
});
