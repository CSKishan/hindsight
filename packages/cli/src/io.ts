/** File helpers for the CLI. The CLI never modifies its inputs (CLAUDE.md, SPEC §9). */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export class CliError extends Error {}

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  cwd: string;
}

export function readText(io: Io, path: string, what: string): string {
  const full = resolve(io.cwd, path);
  if (!existsSync(full)) throw new CliError(`Can't find the ${what} "${path}".`);
  return readFileSync(full, 'utf8');
}

/** Refuses to write over any of the command's inputs. */
export function guardOutputs(
  io: Io,
  inputs: Array<string | undefined>,
  outputs: Array<string | undefined>,
): void {
  const ins = new Set(
    inputs.filter(Boolean).map((p) => resolve(io.cwd, p as string).toLowerCase()),
  );
  for (const o of outputs) {
    if (!o) continue;
    if (ins.has(resolve(io.cwd, o).toLowerCase())) {
      throw new CliError(
        `"${o}" is also an input. Hindsight never modifies files in place; choose another output name (for example "${o.replace(/(\.[^.]+)?$/, '.out$1')}").`,
      );
    }
  }
}

export function writeText(io: Io, path: string, text: string): void {
  const full = resolve(io.cwd, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text, 'utf8');
}
