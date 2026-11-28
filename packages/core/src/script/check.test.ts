import { describe, expect, it } from 'vitest';
import { parseSettings } from '../settings.ts';
import { checkScript } from './check.ts';

const settings = parseSettings({});
const sentence = 'Two students rented a garage and filled it with borrowed computers.';

describe('checkScript', () => {
  it('reports beats, acts, length and a clean bill for a well-formed script', () => {
    const acts = ['Stanford', 'The garage', 'Empire', 'Reckoning'];
    const text = `# Google\n\n${acts
      .map((a) => `## ${a}\n\n${Array.from({ length: 12 }, () => sentence).join('\n\n')}`)
      .join('\n\n')}\n`;
    const r = checkScript(text, settings, { targetMinutes: 3 });
    expect(r.title).toBe('Google');
    expect(r.beats).toBe(48);
    expect(r.acts.map((a) => a.beats)).toEqual([12, 12, 12, 12]);
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.seconds).toBeGreaterThan(100);
  });

  it('flags beats that flash by or hold too long, and missing acts', () => {
    const long = Array.from({ length: 5 }, () => sentence).join(' ');
    const r = checkScript(`Yes.\n\n${long}\n\n${sentence}\n`, settings);
    expect(r.ok).toBe(false);
    expect(r.problems.map((p) => p.issue)).toEqual(['flash', 'hold']);
    expect(r.suggestions.join(' ')).toMatch(/## Act name/);
    expect(r.suggestions.join(' ')).toMatch(/flash by/);
    expect(r.suggestions.join(' ')).toMatch(/hold too long/);
  });

  it('compares the length with a target', () => {
    const r = checkScript(
      `## One\n\n${Array.from({ length: 60 }, () => sentence).join('\n\n')}`,
      settings,
      {
        targetMinutes: 12,
      },
    );
    expect(r.suggestions.join(' ')).toMatch(/12-minute target: add about/);
  });
});
