import { expect, test } from '@playwright/test';

const STEP_TITLES = [
  'Script',
  'Prompts',
  'Logo',
  'Layout and path',
  'Images',
  'Voiceover and timing',
  'Subtitles',
  'Camera and reveal',
  'Export',
];

test('Studio shell loads with all nine steps and no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Hindsight Studio' })).toBeVisible();

  const steps = page.getByRole('navigation', { name: 'Steps' }).getByRole('button');
  await expect(steps).toHaveText(STEP_TITLES.map((t, i) => `${i + 1}${t}`));

  await steps.filter({ hasText: 'Export' }).click();
  await expect(page.getByRole('heading', { name: 'Export', level: 2 })).toBeVisible();
  await expect(page.getByText('Load beats (step 1) and a logo (step 3) first.')).toBeVisible();

  await expect(page.getByRole('region', { name: 'Viewer' })).toBeVisible();
  await expect(page.getByRole('region', { name: "Director's view" })).toBeVisible();
  expect(errors).toEqual([]);
});
