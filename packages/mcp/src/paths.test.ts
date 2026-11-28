import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { imageFiles, inputFile, outputFile, resolvePath } from './paths.ts';

const dir = mkdtempSync(join(tmpdir(), 'hindsight-paths-'));
afterEach(() => {
  delete process.env.HINDSIGHT_WORKDIR;
});

describe('MCP paths', () => {
  it('resolves relative paths against HINDSIGHT_WORKDIR', () => {
    process.env.HINDSIGHT_WORKDIR = dir;
    expect(resolvePath('a/b.mp4')).toBe(join(dir, 'a', 'b.mp4'));
  });

  it('requires inputs to exist and refuses to write over them', () => {
    const f = join(dir, 'script.md');
    writeFileSync(f, 'Hi.');
    expect(() => inputFile(join(dir, 'missing.md'))).toThrow(/File not found/);
    expect(inputFile(f)).toBe(f);
    expect(() => outputFile(f, true)).toThrow(/input file/);
  });

  it('refuses existing outputs unless overwrite, adds a default extension and makes folders', () => {
    const existing = join(dir, 'out.png');
    writeFileSync(existing, '');
    expect(() => outputFile(existing)).toThrow(/already exists/);
    expect(outputFile(existing, true)).toBe(existing);
    expect(outputFile(join(dir, 'new', 'video'), false, '.mp4')).toBe(
      join(dir, 'new', 'video.mp4'),
    );
  });

  it('collects images from folders, sorted, and rejects other files', () => {
    const imgs = join(dir, 'imgs');
    outputFile(join(imgs, 'x'));
    writeFileSync(join(imgs, 'b.png'), '');
    writeFileSync(join(imgs, 'a.jpg'), '');
    writeFileSync(join(imgs, 'notes.txt'), '');
    expect(imageFiles([imgs]).map((p) => basename(p))).toEqual(['a.jpg', 'b.png']);
    expect(() => imageFiles([join(imgs, 'notes.txt')])).toThrow(/Not an image/);
  });
});
