/**
 * Paths for the MCP tools. Inputs must exist. Outputs never overwrite an existing file unless asked,
 * and never overwrite a file the session has read as an input (Hindsight never changes your files).
 */
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';

export class PathError extends Error {}

const inputs = new Set<string>();

/** The folder relative paths resolve against: HINDSIGHT_WORKDIR, else the server's working folder. */
export const workdir = () => resolve(process.env.HINDSIGHT_WORKDIR || process.cwd());

export function resolvePath(p: string): string {
  return isAbsolute(p) ? resolve(p) : resolve(workdir(), p);
}

export function inputFile(p: string): string {
  const full = resolvePath(p);
  if (!existsSync(full)) throw new PathError(`File not found: ${full}`);
  if (statSync(full).isDirectory()) throw new PathError(`Expected a file, got a folder: ${full}`);
  inputs.add(full.toLowerCase());
  return full;
}

const IMAGE = /\.(png|jpe?g|webp|gif)$/i;

/** Image files from a mix of files and folders (folders are read recursively, sorted by path). */
export function imageFiles(paths: string[]): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (IMAGE.test(name)) out.push(full);
    }
  };
  for (const p of paths) {
    const full = resolvePath(p);
    if (!existsSync(full)) throw new PathError(`Not found: ${full}`);
    if (statSync(full).isDirectory()) walk(full);
    else if (IMAGE.test(full)) out.push(full);
    else throw new PathError(`Not an image (PNG, JPEG, WebP or GIF): ${full}`);
  }
  for (const f of out) inputs.add(f.toLowerCase());
  return out;
}

/** An output path: refuses inputs, and existing files unless `overwrite`. Creates the folder. */
export function outputFile(p: string, overwrite = false, defaultExt?: string): string {
  let full = resolvePath(p);
  if (defaultExt && !extname(full)) full += defaultExt;
  if (inputs.has(full.toLowerCase()))
    throw new PathError(`Refusing to write over an input file: ${full}. Choose another name.`);
  if (existsSync(full) && !overwrite)
    throw new PathError(`${full} already exists. Choose another name, or set overwrite: true.`);
  mkdirSync(dirname(full), { recursive: true });
  return full;
}

export function outputDir(p: string): string {
  const full = resolvePath(p);
  mkdirSync(full, { recursive: true });
  return full;
}
