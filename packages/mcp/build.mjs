/**
 * Bundles the MCP server to dist/hindsight-mcp.js and copies what it needs next to it: the built
 * Studio (studio/) and the guides served as MCP resources (dist/docs/). Run after the Studio build.
 */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildNotices } from '../../scripts/notices.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const studioDist = `${root}apps/studio/dist`;

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/hindsight-mcp.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: true,
  legalComments: 'none',
  logLevel: 'info',
  // playwright-core drives the browser and ships its own driver files; keep it external.
  external: ['playwright-core'],
  banner: {
    js: [
      '#!/usr/bin/env node',
      "import { createRequire as __hmCreateRequire } from 'node:module';",
      'const require = __hmCreateRequire(import.meta.url);',
    ].join('\n'),
  },
});

mkdirSync('dist/docs', { recursive: true });
for (const doc of ['guide.md', 'pipeline.md', 'formats.md', 'mcp.md', 'writing.md'])
  if (existsSync(`${root}docs/${doc}`)) cpSync(`${root}docs/${doc}`, `dist/docs/${doc}`);

if (!existsSync(`${studioDist}/index.html`))
  throw new Error('Build the Studio first (pnpm --filter @hindsight/studio build).');
rmSync('studio', { recursive: true, force: true });
cpSync(studioDist, 'studio', { recursive: true });
writeFileSync('dist/THIRD_PARTY_NOTICES.md', buildNotices(root));
