import { describe, expect, it } from 'vitest';
import { STYLE_SAMPLE_SCENE } from './image-style-sample.ts';
import { checkScenes, properNames } from './scene-check.ts';
import type { Beat } from './schema.ts';

const beat = (number: string, scene?: string, extra: Partial<Beat> = {}): Beat => ({
  id: `b_${number}`,
  number,
  index: Number(number) - 1,
  actId: 'a1',
  text: 'In 1998 two students moved their search engine into a rented garage.',
  emphasis: [],
  words: 12,
  estSeconds: 4,
  ...(scene !== undefined ? { scene } : {}),
  ...extra,
});

const GOOD =
  'A narrow suburban street at dusk in the late 1990s, seen from across the road: a two-car garage with its roll-up door half open, warm light spilling onto the driveway, a hand-painted mailbox and a station wagon parked at the kerb. Inside, the silhouettes of two young men bend over a desk stacked with beige computer towers.';

describe('checkScenes', () => {
  it('passes detailed, style-neutral scenes, including the style sample scene', () => {
    const r = checkScenes([beat('1', GOOD), beat('2', STYLE_SAMPLE_SCENE)]);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.meanWords).toBeGreaterThan(50);
  });

  it('flags missing and thin scenes as errors', () => {
    const r = checkScenes([beat('1'), beat('2', 'Two men in a garage.')]);
    expect(r.ok).toBe(false);
    expect(r.errors).toBe(2);
    expect(r.issues.map((i) => i.code)).toEqual(['missing', 'thin']);
  });

  it('warns about style words, negatives, readable text, names, copies and spoken lines', () => {
    const pad =
      ' The room is crowded with boxes, cables, shelves of manuals and a humming fan, lit by one bulb.';
    const r = checkScenes([
      beat('1', `A cinematic, highly detailed shot of a garage office at night.${pad}${pad}`),
      beat(
        '2',
        `A garage office at night with no people in it and nothing on the walls.${pad}${pad}`,
      ),
      beat(
        '3',
        `A storefront with a sign reading “OPEN” and a big logo above the door.${pad}${pad}`,
      ),
      beat('4', `A young man resembling Larry Page sits at a desk near Menlo Park.${pad}${pad}`),
      beat('5', `A young man resembling Larry Page sits at a desk near Menlo Park.${pad}${pad}`),
      beat('6', 'In 1998 two students moved their search engine into a rented garage.', {
        text: 'In 1998 two students moved their search engine into a rented garage.',
      }),
    ]);
    const codes = r.issues.map((i) => `${i.number}:${i.code}`);
    expect(codes).toContain('1:style');
    expect(codes).toContain('2:negative');
    expect(codes).toContain('3:text');
    expect(codes).toContain('4:names');
    expect(codes).toContain('5:repeat');
    expect(codes).toContain('6:spoken');
    expect(r.issues.find((i) => i.code === 'names')?.message).toContain('Larry Page');
    expect(r.issues.find((i) => i.code === 'names')?.message).not.toContain('Menlo Park');
  });

  it('leaves beats with a full prompt override alone', () => {
    expect(checkScenes([beat('1', undefined, { prompt: 'My own prompt.' })]).ok).toBe(true);
  });
});

describe('properNames', () => {
  it('finds person-like names and possessives, not places or sentence starts', () => {
    expect(properNames('Then Larry Page smiles. Brin’s laptop sits in Silicon Valley.')).toEqual([
      'Larry Page',
    ]);
    expect(properNames('He opens Page’s notebook on the Stanford campus.')).toEqual(['Page']);
    expect(properNames('Morning light falls on Menlo Park and Palo Alto.')).toEqual(['Palo Alto']);
  });
});
