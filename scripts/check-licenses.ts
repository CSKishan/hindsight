/**
 * Licence gate (CLAUDE.md, SPEC §6): dependencies must be MIT, Apache-2.0, BSD or ISC.
 *
 * - Everything that ships (production deps of every workspace package) must be allow-listed,
 *   with no exceptions.
 * - Shipped exceptions: OFL-1.1 for @fontsource/* fonts, and MPL-2.0 for mediabunny only.
 * - Build-time-only transitive tooling may use the named exceptions below, which were approved
 *   on 2026-11-28 (see docs/decisions.md). Any other licence fails the check.
 */
import { execSync } from 'node:child_process';

const ALLOWED = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD']);

/** name → licence. Dev-only, never bundled into the Studio or the CLI. */
const DEV_EXCEPTIONS: Record<string, string> = {
  lightningcss: 'MPL-2.0', // CSS transformer required by Vite 8
  'lightningcss-win32-x64-msvc': 'MPL-2.0',
  'lightningcss-linux-x64-gnu': 'MPL-2.0',
  'lightningcss-linux-x64-musl': 'MPL-2.0',
  'lightningcss-darwin-arm64': 'MPL-2.0',
  'lightningcss-darwin-x64': 'MPL-2.0',
  'caniuse-lite': 'CC-BY-4.0', // browser data, via Babel in eslint-plugin-react-hooks
  minimatch: 'BlueOak-1.0.0', // via ESLint
  '@isaacs/nonrecursive-glob-match': 'BlueOak-1.0.0',
  // Lighthouse (the accessibility gate, approved 2026-11-28): axe-core runs the audits; the BlueOak
  // packages are file utilities; the Sentry SDK backs Lighthouse's opt-in error reporting (off).
  'axe-core': 'MPL-2.0',
  glob: 'BlueOak-1.0.0',
  'graceful-fs': 'BlueOak-1.0.0',
  'lru-cache': 'BlueOak-1.0.0',
  minipass: 'BlueOak-1.0.0',
  'path-scurry': 'BlueOak-1.0.0',
  sentry: 'FSL-1.1-Apache-2.0',
};

/**
 * Fonts may ship under OFL-1.1 (SPEC §12.4, approved 2026-11-28). Only font packages, only that licence;
 * the OFL text ships with the Studio (apps/studio/public/fonts/LICENSES.txt).
 */
const isFont = (e: Entry) => e.name.startsWith('@fontsource/') && e.license === 'OFL-1.1';

/**
 * Shipped packages approved by name (owner, 2026-11-28). Mediabunny (MPL-2.0) muxes the exported
 * video; it ships unmodified, with its licence and source link (apps/studio/vite.config.ts).
 */
const SHIPPED_EXCEPTIONS: Record<string, string> = { mediabunny: 'MPL-2.0' };
const isApproved = (e: Entry) => isFont(e) || SHIPPED_EXCEPTIONS[e.name] === e.license;

interface Entry {
  name: string;
  versions: string[];
  license: string;
}

function list(args: string[]): Entry[] {
  // Fixed arguments only, so going through the shell (needed for pnpm.cmd on Windows) is safe.
  const out = execSync(`pnpm licenses list --json ${args.join(' ')}`, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const json = JSON.parse(out) as Record<string, Entry[]>;
  return Object.values(json).flat();
}

/** Accepts SPDX expressions such as "(MIT OR Apache-2.0)" when any OR-branch is allowed. */
function isAllowed(license: string): boolean {
  const parts = license.replace(/[()]/g, '').split(/\s+OR\s+/i);
  return parts.some((p) => ALLOWED.has(p.trim()));
}

const problems: string[] = [];

for (const e of list(['-r', '--prod'])) {
  if (!isAllowed(e.license) && !isApproved(e))
    problems.push(`shipped dependency ${e.name}@${e.versions.join(',')}: ${e.license}`);
}

const all = list(['-r']);
for (const e of all) {
  if (isAllowed(e.license) || isApproved(e)) continue;
  if (DEV_EXCEPTIONS[e.name] === e.license) continue;
  problems.push(
    `dev dependency ${e.name}@${e.versions.join(',')}: ${e.license} (not allow-listed)`,
  );
}

if (problems.length) {
  console.error('Licence check failed:\n  ' + problems.join('\n  '));
  console.error('Ask before adding anything that is not MIT, Apache-2.0, BSD or ISC (CLAUDE.md).');
  process.exit(1);
}
console.log(`Licence check OK (${all.length} packages).`);
