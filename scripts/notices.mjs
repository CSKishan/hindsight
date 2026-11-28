/**
 * THIRD_PARTY_NOTICES.md, generated at build time (SPEC §20): every production dependency of the
 * workspace (what ships in the Studio and the CLI bundle), with its licence text.
 */
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function licenceText(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return null;
  }
  const file = names.find((n) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(n));
  return file ? readFileSync(join(dir, file), 'utf8').trim() : null;
}

/** @param {string} cwd the workspace root */
export function buildNotices(cwd) {
  // Fixed arguments only, so going through the shell (needed for pnpm.cmd on Windows) is safe.
  const out = execSync('pnpm licenses list --json --prod -r', {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const byLicence = JSON.parse(out);
  const entries = Object.values(byLicence)
    .flat()
    .filter((e) => !e.name.startsWith('@types/'))
    .sort((a, b) => a.name.localeCompare(b.name));
  const parts = [
    '# Third-party notices',
    '',
    'Hindsight is MIT-licensed. It ships the following third-party packages, each under its own licence.',
    'Mediabunny (MPL-2.0) is used unmodified; its source is at https://github.com/Vanilagy/mediabunny.',
    '',
  ];
  for (const e of entries) {
    parts.push(`## ${e.name} ${e.versions.join(', ')}`, '');
    parts.push(`Licence: ${e.license}${e.homepage ? `  \nHomepage: ${e.homepage}` : ''}`, '');
    const text = licenceText(e.paths?.[0] ?? '');
    if (text) parts.push('```text', text, '```', '');
  }
  return parts.join('\n');
}
