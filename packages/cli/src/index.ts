import { parseArgs } from 'node:util';
import { VERSION } from '@hindsight/core';
import { COMMANDS } from './commands.ts';

/** Exit codes (SPEC §9): 0 OK, 1 warnings printed, 2 error. */
export const EXIT = { ok: 0, warnings: 1, error: 2 } as const;

export function helpText(): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  return [
    `hindsight ${VERSION} - text and file commands for the Hindsight video pipeline`,
    '',
    'Usage: hindsight <command> [options]',
    '',
    'Commands:',
    ...COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
    '',
    'Synopsis:',
    ...COMMANDS.map((c) => `  ${c.usage}`),
    '',
    'Global options:',
    '  --json         Print machine-readable reports',
    '  -h, --help     Show this help',
    '  -v, --version  Show the version',
    '',
    'Exit codes: 0 OK, 1 warnings printed, 2 error.',
    'Hindsight never modifies source files in place; --copy-to writes copies.',
  ].join('\n');
}

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
}

const defaultIo: Io = {
  out: (s) => process.stdout.write(s + '\n'),
  err: (s) => process.stderr.write(s + '\n'),
};

export async function main(argv: string[], io: Io = defaultIo): Promise<number> {
  const parsed = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: false,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      json: { type: 'boolean' },
    },
  });
  const [name] = parsed.positionals;

  if (parsed.values.version && !name) {
    io.out(VERSION);
    return EXIT.ok;
  }
  if (!name || name === 'help') {
    io.out(helpText());
    return EXIT.ok;
  }

  const cmd = COMMANDS.find((c) => c.name === name);
  if (!cmd) {
    io.err(`hindsight: unknown command "${name}". Run "hindsight --help" for the list.`);
    return EXIT.error;
  }
  if (parsed.values.help) {
    io.out(`${cmd.summary}\n\nUsage: ${cmd.usage}`);
    return EXIT.ok;
  }
  io.err(`hindsight ${cmd.name}: not available yet (arrives in ${cmd.milestone}).`);
  return EXIT.error;
}
