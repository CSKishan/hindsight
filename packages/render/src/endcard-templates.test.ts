import { IMAGE_STYLES, parseSettings } from '@hindsight/core';
import { describe, expect, it } from 'vitest';
import { drawEndCard, endCardLook } from './endcard.ts';
import { END_CARD_TEMPLATES, endCardTemplate } from './endcard-templates.ts';
import type { RenderContext } from './types.ts';

/** A context that records calls; measureText uses 0.5 em per character. */
function mock() {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const state: Record<string, unknown> = { font: '10px sans-serif', globalAlpha: 1 };
  const ctx = new Proxy(state, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      if (prop === 'measureText')
        return (text: string) => {
          const size = Number(/(\d+(?:\.\d+)?)px/.exec(String(target.font))?.[1] ?? 10);
          return { width: text.length * size * 0.5 };
        };
      return (...args: unknown[]) => calls.push({ op: prop, args });
    },
    set(target, prop: string, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as RenderContext;
  return { ctx, calls, state };
}

const BUNDLED = [
  'DM Sans',
  'Inter',
  'Montserrat',
  'Bebas Neue',
  'Archivo Black',
  'Lora',
  'IBM Plex Mono',
];

describe('end-card templates', () => {
  it('has one template per built-in image style, in bundled fonts', () => {
    expect(END_CARD_TEMPLATES.map((t) => t.id).sort()).toEqual(
      IMAGE_STYLES.map((s) => s.id).sort(),
    );
    for (const t of END_CARD_TEMPLATES) expect(BUNDLED).toContain(t.family);
  });

  it('follows the image style on auto, and falls back to noir', () => {
    expect(endCardTemplate('auto', 'pixel-art').id).toBe('pixel-art');
    expect(endCardTemplate('auto', 'custom').id).toBe('noir');
    expect(endCardTemplate('blueprint', 'pixel-art').id).toBe('blueprint');
    expect(endCardTemplate('nope', 'custom').id).toBe('noir');
  });

  it('lets the colour settings override a template only when changed', () => {
    const r = parseSettings({ reveal: { endCardText: 'x' } }).reveal;
    const look = endCardLook(r, 'blueprint');
    expect([look.colour, look.accent, look.family]).toEqual([
      '#FFFFFF',
      '#1E4F91',
      'IBM Plex Mono',
    ]);
    const o = parseSettings({ reveal: { endCardText: 'x', endCardAccent: '#00ff00' } }).reveal;
    expect(endCardLook(o, 'blueprint').accent).toBe('#00ff00');
    expect(endCardLook(o, 'blueprint').colour).toBe('#FFFFFF');
    // Noir (a custom style) keeps today's look.
    const n = endCardLook(r, 'custom');
    expect([n.colour, n.accent, n.family]).toEqual(['#F4EFE6', '#C8102E', 'DM Sans']);
  });

  for (const t of END_CARD_TEMPLATES)
    it(`${t.id} draws in both positions and formats without throwing`, () => {
      for (const position of ['center', 'bottom-right'] as const)
        for (const [W, H] of [
          [1080, 1920],
          [1920, 1080],
        ] as const)
          for (const dt of [0, 0.1, 0.3, 0.6, 2]) {
            const m = mock();
            const reveal = parseSettings({
              reveal: {
                endCardText: 'To be continued…',
                endCardTemplate: t.id,
                endCardPosition: position,
              },
            }).reveal;
            drawEndCard(m.ctx, reveal, W, H, dt, { bandTop: H * 0.62 });
            expect(m.calls.length).toBeGreaterThan(0);
            expect(m.calls.filter((c) => c.op === 'save').length).toBe(
              m.calls.filter((c) => c.op === 'restore').length,
            );
            if (dt >= 2) {
              const text = m.calls.find((c) => c.op === 'fillText');
              expect(String(text?.args[0]).toLowerCase()).toBe('to be continued…');
            }
          }
    });

  it('places bottom-right in the corner, above the subtitle band while subtitles show', () => {
    for (const [W, H] of [
      [1080, 1920],
      [1920, 1080],
    ] as const) {
      const reveal = parseSettings({
        reveal: { endCardText: 'To be continued…', endCardPosition: 'bottom-right' },
      }).reveal;
      const band = H * 0.6;
      const place = (subtitles: number) => {
        const m = mock();
        drawEndCard(m.ctx, reveal, W, H, 2, { bandTop: band, subtitles });
        const tr = m.calls.find((c) => c.op === 'translate')!.args as [number, number];
        const size = Number(/(\d+(?:\.\d+)?)px/.exec(String(m.state.font))?.[1]);
        const tpl = endCardTemplate('auto', 'custom');
        const tw = 'To be continued…'.length * size * 0.5;
        return {
          right: tr[0] + tw / 2 + tpl.extent[1] * size,
          left: tr[0] - tw / 2 - tpl.extent[0] * size,
          bottom: tr[1] + tpl.extent[3] * size,
        };
      };
      const shown = place(1);
      expect(shown.bottom).toBeCloseTo(band - 0.02 * H, 6);
      expect(shown.right).toBeCloseTo(0.96 * W, 6);
      expect(shown.left).toBeGreaterThan(0.04 * W);
      const gone = place(0);
      expect(gone.bottom).toBeCloseTo(0.95 * H, 6);
      expect(gone.right).toBeCloseTo(0.96 * W, 6);
    }
  });
});
