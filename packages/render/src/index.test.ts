import { describe, expect, it } from 'vitest';
import { VERSION, renderFrame } from './index.ts';

describe('render scaffold', () => {
  it('exposes the core version', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('renderFrame is stubbed until M4', () => {
    expect(() =>
      renderFrame({} as never, null, null, null, 0, {
        width: 1920,
        height: 1080,
        quality: 'preview',
        subtitles: false,
      }),
    ).toThrow(/M4/);
  });
});
