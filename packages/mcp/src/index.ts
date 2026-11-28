/**
 * hindsight-mcp: a local MCP server (stdio) that lets Claude make Hindsight videos.
 *
 * Environment:
 *   HINDSIGHT_STUDIO_DIR  the built Studio (default: the copy bundled next to this file)
 *   HINDSIGHT_BROWSER     a Chrome, Edge or Chromium executable (default: installed Chrome, then Edge)
 *   HINDSIGHT_WORKDIR     the folder relative paths resolve against (default: the working folder)
 *   HINDSIGHT_HEADED=1    show the browser window (debugging)
 *
 * Nothing listens on the network except a static file server on 127.0.0.1 for the Studio's own
 * page, and nothing is sent anywhere.
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { readRecipe, runRecipe } from './recipe.ts';
import { createServer, SERVER_VERSION } from './server.ts';
import { StudioSession } from './studio.ts';

const here = dirname(fileURLToPath(import.meta.url));
const log = (m: string) => process.stderr.write(`[hindsight-mcp] ${m}\n`);

function findStudio(): string {
  const candidates = [
    process.env.HINDSIGHT_STUDIO_DIR,
    join(here, '..', 'studio'), // packaged: packages/mcp/studio
    join(here, '..', '..', '..', 'apps', 'studio', 'dist'), // in the repo
  ].filter(Boolean) as string[];
  return resolve(
    candidates.find((c) => existsSync(join(c, 'index.html'))) ?? (candidates[0] as string),
  );
}

if (process.argv.includes('--version')) {
  process.stdout.write(`${SERVER_VERSION}\n`);
  process.exit(0);
}

const studio = new StudioSession({
  studioDir: findStudio(),
  ...(process.env.HINDSIGHT_BROWSER ? { browserPath: process.env.HINDSIGHT_BROWSER } : {}),
  headed: process.env.HINDSIGHT_HEADED === '1',
  log,
});

// `hindsight-mcp render recipe.json [--overwrite] [--strict]`: build a video without Claude.
if (process.argv[2] === 'render') {
  const args = process.argv.slice(3);
  const file = args.find((a) => !a.startsWith('--'));
  if (!file || args.includes('--help')) {
    process.stdout.write(
      'Usage: hindsight-mcp render recipe.json [--overwrite] [--strict] [--show]\n' +
        'Builds a video from a recipe (see docs/formats.md#recipe-json). Paths in the recipe are relative to it.\n',
    );
    process.exit(file ? 0 : 2);
  }
  if (args.includes('--show')) studio.setHeadedOnStart(true);
  let code: number;
  try {
    const { recipe, base } = readRecipe(resolve(file));
    if (args.includes('--overwrite')) recipe.overwrite = true;
    if (args.includes('--strict')) recipe.strict = true;
    let lastPct = -1;
    const report = await runRecipe(
      studio,
      recipe,
      base,
      (line) => process.stdout.write(`${line}\n`),
      (frame, frames) => {
        const pct = Math.floor((frame / frames) * 10) * 10;
        if (pct !== lastPct) {
          lastPct = pct;
          process.stdout.write(`  ${pct}% (frame ${frame} of ${frames})\n`);
        }
      },
    );
    for (const w of report.warnings) process.stdout.write(`Warning: ${w}\n`);
    process.stdout.write(`Done.\n${JSON.stringify(report.outputs, null, 2)}\n`);
    code = report.warnings.length ? 1 : 0;
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    code = 2;
  } finally {
    await studio.close();
  }
  process.exit(code);
}
const docs = [join(here, 'docs'), join(here, '..', '..', '..', 'docs')].find((d) =>
  existsSync(join(d, 'guide.md')),
);
const server = createServer(studio, docs ?? join(here, 'docs'));

const shutdown = async () => {
  await studio.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
process.stdin.on('close', () => void shutdown());

await server.connect(new StdioServerTransport());
log(`Hindsight MCP ${SERVER_VERSION} ready (Studio: ${findStudio()}).`);
