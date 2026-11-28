/**
 * Self-hosted OFL fonts (SPEC §12.4). The CSS only declares the faces; a browser downloads a face
 * when it is first used. Canvases wait for the core faces before drawing text, and each subtitle
 * style's faces load when the style is picked (styles.ts).
 */
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import '@fontsource/dm-sans/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/900.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/archivo-black/400.css';
import '@fontsource/lora/400.css';
import '@fontsource/lora/600.css';
import '@fontsource/lora/700.css';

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
