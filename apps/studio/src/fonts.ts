/** Self-hosted OFL fonts (SPEC §12.4). Canvases wait for them before drawing text. */
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';

const FACES = [
  '400 16px "DM Sans"',
  '500 16px "DM Sans"',
  '700 16px "DM Sans"',
  '400 16px "IBM Plex Mono"',
  '500 16px "IBM Plex Mono"',
  '600 16px "IBM Plex Mono"',
];

export const fontsReady: Promise<void> = Promise.all(FACES.map((f) => document.fonts.load(f)))
  .catch(() => undefined)
  .then(() => {
    document.documentElement.dataset.fonts = 'ready';
  });
