#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bundle = new URL('../dist/hindsight.js', import.meta.url);
if (!existsSync(fileURLToPath(bundle))) {
  console.error('hindsight: the CLI is not built yet. Run "pnpm build" in the repo first.');
  process.exit(2);
}
const { main } = await import(bundle.href);
process.exitCode = await main(process.argv.slice(2));
