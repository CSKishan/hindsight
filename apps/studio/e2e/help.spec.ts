import { expect, test } from '@playwright/test';

test('Help: open from the header, search, follow links, and return to the Studio', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?sample=quadrants&beats=demo&step=images');
  await expect(page.locator('#viewer-canvas')).toBeVisible();

  // The header mark is the tile "H" logo.
  await expect(page.locator('.brand-mark rect')).toHaveCount(8);

  await page.getByRole('banner').getByRole('link', { name: 'Help' }).click();
  await expect(page).toHaveURL(/#help\/guide$/);
  await expect(page.getByRole('heading', { name: 'User guide', level: 1 })).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Help' });
  await expect(nav.getByRole('link', { name: /Using the Studio/ })).toHaveAttribute(
    'aria-current',
    'page',
  );

  // Table of contents.
  await nav.getByRole('link', { name: 'Step 9: Export' }).click();
  await expect(page).toHaveURL(/#help\/guide\/step-9-export$/);
  await expect(page.getByRole('heading', { name: 'Step 9: Export' })).toBeInViewport();

  // Search across every guide.
  await page.getByRole('searchbox', { name: 'Search the help' }).fill('claude desktop');
  const results = page.getByRole('region', { name: 'Search results' });
  await results.getByRole('link', { name: 'Claude Desktop' }).click();
  await expect(page).toHaveURL(/#help\/mcp\/claude-desktop$/);
  await expect(page.getByRole('heading', { name: 'Claude Desktop' })).toBeInViewport();
  await expect(page.locator('.help-article pre', { hasText: 'mcpServers' })).toBeVisible();

  // Links between guides stay in the app.
  await page.getByRole('link', { name: 'the pipeline guide' }).first().click();
  await expect(page).toHaveURL(/#help\/pipeline/);

  // Back to the Studio, with the project as it was.
  await nav.getByRole('link', { name: '← Back to the Studio' }).click();
  await expect(page.locator('#viewer-canvas')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Images', level: 2 })).toBeVisible();

  // Each step's help links to its section.
  await page.getByText('How to use this step').click();
  await page.getByRole('link', { name: 'Read more in Help' }).click();
  await expect(page).toHaveURL(/#help\/guide\/step-5-images$/);
  await expect(page.getByRole('heading', { name: 'Step 5: Images' })).toBeInViewport();

  // The browser's Back button returns to the Studio; a sidebar step also leaves Help.
  await page.goBack();
  await expect(page.locator('#viewer-canvas')).toBeVisible();
  await page.getByRole('navigation', { name: 'Steps' }).getByRole('link', { name: /Help/ }).click();
  await expect(page.getByRole('heading', { name: 'User guide', level: 1 })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Steps' })
    .getByRole('button', { name: /Subtitles/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Subtitles', level: 2 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('every guide renders without raw Markdown showing', async ({ page }) => {
  for (const doc of ['guide', 'writing', 'mcp', 'pipeline', 'formats']) {
    await page.goto(`./#help/${doc}`);
    const article = page.locator('.help-article');
    await expect(article.locator('h1')).toHaveCount(1);
    // Markdown shown on purpose inside code spans and blocks doesn't count.
    const text = await article.evaluate((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('code, pre').forEach((c) => c.remove());
      document.body.appendChild(copy);
      const t = copy.innerText;
      copy.remove();
      return t;
    });
    expect(text, `${doc}: bold markers`).not.toMatch(/\*\*\w/);
    expect(text, `${doc}: link syntax`).not.toMatch(/\]\((https?:|#|\.?\/?[\w-]+\.md)/);
    expect(text, `${doc}: heading markers`).not.toMatch(/^#{1,4} /m);
    expect(text, `${doc}: table pipes`).not.toMatch(/^\|.*\|$/m);
  }
});
