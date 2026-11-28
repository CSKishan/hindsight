import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNotices } from '../../scripts/notices.mjs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Served from the site root (Vercel). HINDSIGHT_BASE overrides it for hosting under a sub-path.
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

/** Ships the licences of bundled fonts (fonts/LICENSES.txt) and Mediabunny (licenses/mediabunny.txt). */
function fontLicences(): Plugin {
  const require = createRequire(import.meta.url);
  return {
    name: 'hindsight-font-licences',
    generateBundle() {
      const parts = FONT_PACKAGES.map((pkg) => {
        const dir = dirname(require.resolve(`${pkg}/package.json`));
        return `${pkg}\n${'='.repeat(pkg.length)}\n\n${readFileSync(join(dir, 'LICENSE'), 'utf8').trim()}\n`;
      });
      // mediabunny's exports map hides package.json, so read its folder directly.
      const mb = fileURLToPath(new URL('./node_modules/mediabunny/', import.meta.url));
      const version = (
        JSON.parse(readFileSync(join(mb, 'package.json'), 'utf8')) as { version: string }
      ).version;
      this.emitFile({
        type: 'asset',
        fileName: 'licenses/mediabunny.txt',
        source: `Mediabunny ${version} muxes exported video in Hindsight Studio. It is used unmodified under the
Mozilla Public License 2.0. Source code: https://github.com/Vanilagy/mediabunny

${readFileSync(join(mb, 'LICENSE'), 'utf8').trim()}
`,
      });
      this.emitFile({
        type: 'asset',
        fileName: 'fonts/LICENSES.txt',
        source: `Fonts bundled with Hindsight Studio. Each is licensed under the SIL Open Font License 1.1.\n\n${parts.join('\n\n')}`,
      });
    },
  };
}

/** THIRD_PARTY_NOTICES.md for everything the Studio ships (SPEC §20). */
function notices(): Plugin {
  return {
    name: 'hindsight-notices',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD_PARTY_NOTICES.md',
        source: buildNotices(fileURLToPath(new URL('../..', import.meta.url))),
      });
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), fontLicences(), notices()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  // One page that works offline after the first load: ~180 kB gzipped is fine without splitting.
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 800 },
});
