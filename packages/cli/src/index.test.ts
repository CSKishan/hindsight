import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { COMMANDS } from './commands.ts';
import { main } from './index.ts';

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (s: string) => out.push(s), err: (s: string) => err.push(s) }, out, err };
}

describe('main()', () => {
  it('--help lists every command and exits 0', async () => {
    const c = capture();
    expect(await main(['--help'], c.io)).toBe(0);
    for (const cmd of COMMANDS) expect(c.out.join('\n')).toContain(cmd.usage);
  });

  it('no arguments prints help', async () => {
    const c = capture();
    expect(await main([], c.io)).toBe(0);
    expect(c.out.join('\n')).toMatch(/Usage: hindsight <command>/);
  });

  it('unknown command exits 2', async () => {
    const c = capture();
    expect(await main(['render'], c.io)).toBe(2);
    expect(c.err.join('\n')).toMatch(/unknown command/);
  });

  it('commands exit 2 until they are implemented', async () => {
    const c = capture();
    expect(await main(['beats', 'script.md'], c.io)).toBe(2);
    expect(c.err.join('\n')).toMatch(/M1/);
  });

  it('per-command --help exits 0', async () => {
    const c = capture();
    expect(await main(['align', '--help'], c.io)).toBe(0);
    expect(c.out.join('\n')).toContain('hindsight align');
  });
});

describe('built bin', () => {
  const pkgDir = fileURLToPath(new URL('..', import.meta.url));
  const bin = fileURLToPath(new URL('../bin/hindsight.js', import.meta.url));

  beforeAll(() => {
    if (!existsSync(fileURLToPath(new URL('../dist/hindsight.js', import.meta.url)))) {
      execFileSync(process.execPath, ['build.mjs'], { cwd: pkgDir, stdio: 'ignore' });
    }
  });

  it('`hindsight --help` runs as a real process', () => {
    const r = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('Usage: hindsight <command>');
    for (const cmd of COMMANDS) expect(r.stdout).toContain(`  ${cmd.name}`);
  });
});
