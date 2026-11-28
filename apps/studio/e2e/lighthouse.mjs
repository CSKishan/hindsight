/**
 * Accessibility gate (SPEC §17 M7): Lighthouse's accessibility category on the built Studio, for the
 * empty Studio and each step with a sample loaded. Fails when any page scores under 90.
 * Run with `pnpm a11y` after `pnpm build`.
 */
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';
import { preview } from 'vite';
import { fileURLToPath } from 'node:url';

const PORT = 4175;
const CDP = 9333;
const MIN = 0.9;
const root = fileURLToPath(new URL('..', import.meta.url));
const sample = 'sample=quadrants&beats=demo&timing=words&t=12';
const PAGES = [
  '/',
  `/?${sample}&step=script`,
  `/?${sample}&step=prompts`,
  `/?${sample}&step=logo`,
  `/?${sample}&step=layout`,
  `/?${sample}&step=images`,
  `/?${sample}&step=voiceover`,
  `/?${sample}&step=subtitles`,
  `/?${sample}&step=camera`,
  `/?${sample}&step=export`,
  '/#help/guide',
  '/#help/mcp',
];

const server = await preview({
  root,
  logLevel: 'error',
  preview: { port: PORT, strictPort: true },
});
const browser = await chromium.launch({ args: [`--remote-debugging-port=${CDP}`] });
let failed = false;
try {
  for (const path of PAGES) {
    const url = `http://localhost:${PORT}${path}`;
    const result = await lighthouse(url, {
      port: CDP,
      onlyCategories: ['accessibility'],
      output: 'json',
      logLevel: 'error',
      screenEmulation: {
        mobile: false,
        width: 1280,
        height: 900,
        deviceScaleFactor: 1,
        disabled: false,
      },
      formFactor: 'desktop',
    });
    const lhr = result?.lhr;
    const score = lhr?.categories.accessibility?.score ?? 0;
    const bad = Object.values(lhr?.audits ?? {})
      .filter((a) => a.score !== null && a.score < 1 && a.scoreDisplayMode === 'binary')
      .map((a) => `    - ${a.id}: ${a.title}`);
    console.log(`${(score * 100).toFixed(0).padStart(3)}  ${path}`);
    if (bad.length) console.log(bad.join('\n'));
    if (score < MIN) failed = true;
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
if (failed) {
  console.error(`Accessibility below ${MIN * 100} on at least one page.`);
  process.exit(1);
}
console.log(`Accessibility OK (every page ≥ ${MIN * 100}).`);
