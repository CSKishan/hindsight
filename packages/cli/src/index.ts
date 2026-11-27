import { VERSION } from '@hindsight/core';
import { COMMANDS, runCommand } from './commands.ts';
import { CliError, type Io } from './io.ts';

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
    "  -h, --help     Show this help (or a command's help)",
    '  -v, --version  Show the version',
    '',
    'Exit codes: 0 OK, 1 warnings printed, 2 error.',
    'Hindsight never modifies source files in place: outputs must differ from inputs, and --copy-to writes copies.',
  ].join('\n');
}

const defaultIo = (): Io => ({
  out: (s) => process.stdout.write(s + '\n'),
  err: (s) => process.stderr.write(s + '\n'),
  cwd: process.cwd(),
});

export async function main(argv: string[], io: Io = defaultIo()): Promise<number> {
  const first = argv[0];
  if (first === undefined || first === 'help' || first === '--help' || first === '-h') {
    io.out(helpText());
    return EXIT.ok;
  }
  if (first === '--version' || first === '-v') {
    io.out(VERSION);
    return EXIT.ok;
  }
  const cmd = COMMANDS.find((c) => c.name === first);
  if (!cmd) {
    io.err(`hindsight: unknown command "${first}". Run "hindsight --help" for the list.`);
    return EXIT.error;
  }
  const rest = argv.slice(1);
  if (rest.includes('--help') || rest.includes('-h')) {
    io.out(`${cmd.summary}\n\nUsage: ${cmd.usage}`);
    return EXIT.ok;
  }
  try {
    return runCommand(cmd.name, rest, io);
  } catch (e) {
    if (e instanceof CliError) {
      io.err(`hindsight ${cmd.name}: ${e.message}`);
      io.err(`Usage: ${cmd.usage}`);
      return EXIT.error;
    }
    io.err(`hindsight ${cmd.name}: ${(e as Error).message}`);
    return EXIT.error;
  }
}

export type { Io };
