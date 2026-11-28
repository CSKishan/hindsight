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
