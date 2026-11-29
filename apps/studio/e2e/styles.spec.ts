import { expect, test } from '@playwright/test';

test('Image styles: pick by card, view the samples full size, step through them and use one', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?sample=quadrants&beats=demo&step=prompts');
  const cards = page.locator('.style-card img');
  await expect(cards).toHaveCount(15);

  // Picking a card switches every prompt to that style.
  await page.getByText('Oil painting', { exact: true }).click();
  await expect(page.getByTestId('prompt-preview')).toContainText('Dramatic oil painting on canvas');

  // View opens the full-size sample.
  await page.getByRole('button', { name: 'View Noir graphic novel larger' }).click();
  const viewer = page.getByRole('dialog', { name: /Noir graphic novel/ });
  await expect(viewer).toBeVisible();
  const image = page.getByTestId('style-viewer-image');
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(2048);

  // Arrows step through the styles, wrapping around.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: /Risograph print/ })).toBeVisible();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: /Art Deco poster/ })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: /Documentary photo/ })).toBeVisible();

  // "Use this style" picks it and closes; Escape closes too.
  await page.getByRole('button', { name: 'Use this style' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('prompt-preview')).toContainText(
    'Cinematic documentary photograph',
  );
  await page.getByText('Clay diorama', { exact: true }).dblclick();
  await expect(page.getByRole('dialog', { name: /Clay diorama/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});
