import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// GitHub Pages serves the Studio from /<repo>/; CI sets HINDSIGHT_BASE=/hindsight/.
const base = process.env.HINDSIGHT_BASE ?? '/';

const FONT_PACKAGES = [
  '@fontsource/dm-sans',
  '@fontsource/inter',
  '@fontsource/montserrat',
  '@fontsource/bebas-neue',
  '@fontsource/archivo-black',
  '@fontsource/lora',
  '@fontsource/ibm-plex-mono',
];

/** Ships the OFL text of every bundled font as fonts/LICENSES.txt (SPEC §20). */
function fontLicences(): Plugin {
  const require = createRequire(import.meta.url);
  return {
    name: 'hindsight-font-licences',
    generateBundle() {
      const parts = FONT_PACKAGES.map((pkg) => {
        const dir = dirname(require.resolve(`${pkg}/package.json`));
        return `${pkg}\n${'='.repeat(pkg.length)}\n\n${readFileSync(join(dir, 'LICENSE'), 'utf8').trim()}\n`;
      });
      this.emitFile({
        type: 'asset',
        fileName: 'fonts/LICENSES.txt',
        source: `Fonts bundled with Hindsight Studio. Each is licensed under the SIL Open Font License 1.1.\n\n${parts.join('\n\n')}`,
      });
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), fontLicences()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  // One page that works offline after the first load: ~180 kB gzipped is fine without splitting.
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 800 },
});
