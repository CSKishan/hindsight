import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildNotices } from '../../scripts/notices.mjs';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/hindsight.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
});

// The bundle inlines core's dependencies, so their licences ship with it.
writeFileSync(
  'dist/THIRD_PARTY_NOTICES.md',
  buildNotices(fileURLToPath(new URL('../..', import.meta.url))),
);
