/* global window, document, createImageBitmap, OffscreenCanvas */
/**
 * Renders the README's reveal GIF from the built Studio: the ring sample (N = 101, seed 11) through
 * the pull-back and reveal, at 480×270 and 12 fps, via the debug renderFrame hook.
 * Run with `pnpm --filter @hindsight/studio gif` after `pnpm build`.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import gifenc from 'gifenc';
import { preview } from 'vite';

const { applyPalette, GIFEncoder, quantize } = gifenc;

const W = 480;
const H = 270;
const FPS = 12;
const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../../../docs/reveal.gif', import.meta.url));

const server = await preview({
  root,
  logLevel: 'error',
  preview: { port: 4176, strictPort: true },
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(
    'http://localhost:4176/?sample=ring-gap-bar&beats=101&seed=11&debug=1&step=layout',
  );
  await page.waitForFunction(() => !!window.__hindsight?.info());
  await page.waitForFunction(() => document.documentElement.dataset.stylefonts === 'ready');
  const info = await page.evaluate(() => window.__hindsight.info());
  // The last two beats, the pull-back and the reveal.
  const start = info.pullStart - 6;
  const times = [];
  for (let t = start; t <= info.duration; t += 1 / FPS) times.push(t);
  const frames = [];
  for (const t of times) {
    const b64 = await page.evaluate(
      async ([tt, w, h]) => {
        const png = await window.__hindsight.frame(tt, w, h);
        const img = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${png}`)).blob(),
        );
        const c = new OffscreenCanvas(w, h);
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, w, h).data;
        let s = '';
        for (let i = 0; i < px.length; i += 0x8000)
          s += String.fromCharCode(...px.subarray(i, i + 0x8000));
        return btoa(s);
      },
      [t, W, H],
    );
    frames.push(new Uint8Array(Buffer.from(b64, 'base64')));
  }
  // One palette for the whole clip (sampled across it) keeps colours steady.
  const sample = new Uint8Array(W * H * 4 * 6);
  [0, 0.2, 0.4, 0.6, 0.8, 1].forEach((f, i) =>
    sample.set(
      frames[Math.min(frames.length - 1, Math.round(f * (frames.length - 1)))],
      i * W * H * 4,
    ),
  );
  const palette = quantize(sample, 256);
  const gif = GIFEncoder();
  frames.forEach((rgba, i) => {
    const last = i === frames.length - 1;
    gif.writeFrame(applyPalette(rgba, palette), W, H, {
      palette: i === 0 ? palette : undefined,
      delay: last ? 2500 : Math.round(1000 / FPS),
    });
  });
  gif.finish();
  writeFileSync(out, gif.bytes());
  console.log(
    `docs/reveal.gif: ${frames.length} frames, ${(gif.bytes().length / 1e6).toFixed(2)} MB`,
  );
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
