import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import { mergeWithNext, splitBeat, suggestSplit } from '../src/beats/edit.ts';
import { beatWarnings, durationBand, estimateSeconds } from '../src/beats/estimate.ts';
import { assignNumbers } from '../src/beats/numbering.ts';
import { applyReimport, diffScript } from '../src/beats/reimport.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings.ts';
import { cardinal, numberToWords } from '../src/text/numbers.ts';
import { countSpokenWords, normaliseWord } from '../src/text/normalise.ts';
import { readSample } from './helpers.ts';

const S = DEFAULT_SETTINGS;

describe('numbers', () => {
  it('reads years, cardinals, separators, ordinals and decimals', () => {
    expect(numberToWords('1998')).toBe('nineteen ninety eight');
    expect(numberToWords('1871')).toBe('eighteen seventy one');
    expect(numberToWords('1900')).toBe('nineteen hundred');
    expect(numberToWords('1905')).toBe('nineteen oh five');
    expect(numberToWords('2009')).toBe('two thousand nine');
    expect(numberToWords('2015')).toBe('twenty fifteen');
    expect(numberToWords('4,000')).toBe('four thousand');
    expect(numberToWords('112')).toBe('one hundred twelve');
    expect(numberToWords('3rd')).toBe('third');
    expect(numberToWords('20th')).toBe('twentieth');
    expect(numberToWords('1990s')).toBe('nineteen ninetys');
    expect(numberToWords('2.5')).toBe('two point five');
    expect(numberToWords('word')).toBeNull();
    expect(cardinal(1_250_000)).toBe('one million two hundred fifty thousand');
  });

  it('normalises words for alignment', () => {
    expect(normaliseWord('1998,')).toEqual(['nineteen', 'ninety', 'eight']);
    expect(normaliseWord('fishermen’s')).toEqual(['fishermens']);
    expect(normaliseWord('lantern-room')).toEqual(['lantern', 'room']);
    expect(normaliseWord('thirty-one')).toEqual(['thirty', 'one']);
    expect(normaliseWord('"Glass')).toEqual(['glass']);
    expect(normaliseWord('—')).toEqual([]);
  });
});

describe('estimates', () => {
  it('counts number words by their spoken form', () => {
    expect(countSpokenWords('In 1998, they left.')).toBe(6);
    expect(countSpokenWords('It cost 4,000 pounds')).toBe(5);
    expect(countSpokenWords('thirty-one wrecks')).toBe(2);
  });

  it('applies the formula', () => {
    // 10 words at 155 wpm + 2 sentences × 0.25 s.
    expect(
      estimateSeconds('One two three four five. Six seven eight nine ten.', S.beats),
    ).toBeCloseTo((10 / 155) * 60 + 0.5, 3);
  });

  it('assigns bands and warnings', () => {
    expect(durationBand(1.5, S.beats)).toBe('flash');
    expect(durationBand(2.5, S.beats)).toBe('short');
    expect(durationBand(4, S.beats)).toBe('ideal');
    expect(durationBand(7, S.beats)).toBe('long');
    expect(durationBand(9, S.beats)).toBe('hold');
    const demo = buildBeats(parseScript(readSample('demo/script.md')), S).beats;
    const w = beatWarnings(demo, S.beats);
    expect(w.find((x) => x.number === '13')?.code).toBe('flash');
    expect(w.find((x) => x.number === '58')?.code).toBe('hold');
  });
});

describe('split and merge', () => {
  const script =
    '## A\nFirst sentence here. Second one is here. Third is the last.\n\nNext beat.\n\n## B\nOther act.';
  const built = buildBeats(parseScript(script), S);

  it('splits at the sentence boundary nearest the middle', () => {
    const text = 'Short. A much longer middle sentence goes here. End.';
    expect(text.slice(suggestSplit(text)!)).toBe('A much longer middle sentence goes here. End.');
    const r = splitBeat(built.beats, built.acts, built.beats[0]!.id, S);
    expect(r.beats).toHaveLength(4);
    expect(r.beats[0]!.id).toBe(built.beats[0]!.id);
    expect(r.beats[1]!.id).toBe(r.affectedId);
    expect(r.beats[1]!.id).not.toBe(built.beats[0]!.id);
    expect(r.beats.map((b) => b.text).slice(0, 2)).toEqual([
      'First sentence here.',
      'Second one is here. Third is the last.',
    ]);
    expect(r.beats.map((b) => b.number)).toEqual(['1', '2', '3', '4']);
  });

  it('refuses to split a one-sentence beat', () => {
    expect(() => splitBeat(built.beats, built.acts, built.beats[1]!.id, S)).toThrow(/one sentence/);
  });

  it('merges only within an act', () => {
    const m = mergeWithNext(built.beats, built.beats[0]!.id, S);
    expect(m.beats).toHaveLength(2);
    expect(m.beats[0]!.id).toBe(built.beats[0]!.id);
    expect(m.affectedId).toBe(built.beats[1]!.id);
    expect(() => mergeWithNext(built.beats, built.beats[1]!.id, S)).toThrow(/another act/);
  });

  it('keeps emphasis through split and merge', () => {
    const b = buildBeats(parseScript('A **bold** start. And **another** end.\n\nNext.'), S);
    const s = splitBeat(b.beats, b.acts, b.beats[0]!.id, S);
    const [x, y] = s.beats;
    expect(x!.emphasis.map(([p, q]) => x!.text.slice(p, q))).toEqual(['bold']);
    expect(y!.emphasis.map(([p, q]) => y!.text.slice(p, q))).toEqual(['another']);
    const m = mergeWithNext(s.beats, x!.id, S);
    const z = m.beats[0]!;
    expect(z.emphasis.map(([p, q]) => z.text.slice(p, q))).toEqual(['bold', 'another']);
  });

  it('frozen numbering gives the split part a letter suffix', () => {
    const frozen = parseSettings({ beats: { numbering: 'frozen' } });
    const r = splitBeat(built.beats, built.acts, built.beats[0]!.id, frozen);
    expect(r.beats.map((b) => b.number)).toEqual(['1', '1a', '2', '3']);
  });
});

describe('numbering', () => {
  it('assigns letter suffixes after the previous number', () => {
    const mk = (number: string) => ({ number }) as never;
    const out = assignNumbers([mk('1'), mk(''), mk(''), mk('2'), mk('2a'), mk('')], 'frozen').map(
      (b) => b.number,
    );
    expect(out).toEqual(['1', '1a', '1b', '2', '2a', '2b']);
    expect(assignNumbers([mk(''), mk('1')], 'frozen').map((b) => b.number)).toEqual(['0a', '1']);
  });
});

describe('re-import', () => {
  const base = readSample('demo/script.md');
  const frozen = parseSettings({ beats: { numbering: 'frozen' } });
  const old = buildBeats(parseScript(base), frozen);

  it('keeps ids when 2 beats are inserted, with frozen "a" suffixes (M1 acceptance)', () => {
    const edited = base
      .replace('The masons hauled', 'A new inserted beat about the quarry.\n\nThe masons hauled')
      .replace(
        'The horn could be heard',
        'Another inserted beat about the fog horn testing.\n\nThe horn could be heard',
      );
    const parsed = parseScript(edited);
    const plan = diffScript(old.beats, parsed);
    expect(plan.counts).toEqual({ same: 60, changed: 0, added: 2, removed: 0 });
    const next = applyReimport(old.beats, old.acts, parsed, plan, frozen);
    expect(next.beats).toHaveLength(62);
    const oldIds = new Set(old.beats.map((b) => b.id));
    expect(next.beats.filter((b) => oldIds.has(b.id))).toHaveLength(60);
    const added = next.beats.filter((b) => !oldIds.has(b.id));
    expect(added.map((b) => b.number)).toEqual(['4a', '48a']);
    // Existing beats keep their numbers.
    for (const b of next.beats.filter((x) => oldIds.has(x.id))) {
      expect(b.number).toBe(old.beats.find((o) => o.id === b.id)!.number);
    }
  });

  it('marks edited beats as changed and keeps their ids, scenes and images', () => {
    const withScene = old.beats.map((b, i) =>
      i === 2 ? { ...b, scene: 'A wreck', imageFile: 'beat_003.png' } : b,
    );
    const edited = base.replace(
      'The village counted **thirty-one** wrecks in a single century.',
      'The village counted **thirty-one** wrecks in one single century.',
    );
    const parsed = parseScript(edited);
    const plan = diffScript(withScene, parsed);
    expect(plan.counts.changed).toBe(1);
    const next = applyReimport(withScene, old.acts, parsed, plan, frozen);
    expect(next.beats[2]).toMatchObject({
      id: old.beats[2]!.id,
      scene: 'A wreck',
      imageFile: 'beat_003.png',
    });
    expect(plan.message).toBe('1 changed, 0 added, 0 removed. Images stay with changed beats.');
  });

  it('handles deletes and reorders', () => {
    const blocks = base.split('\n\n');
    // Delete one beat block and move another.
    const i = blocks.findIndex((b) => b.startsWith('The tower climbed'));
    const j = blocks.findIndex((b) => b.startsWith('Ships began'));
    const moved = blocks[j]!;
    const edited = blocks.filter((_, k) => k !== i && k !== j);
    edited.splice(5, 0, moved);
    const parsed = parseScript(edited.join('\n\n'));
    const plan = diffScript(old.beats, parsed);
    expect(plan.counts.removed).toBe(1);
    expect(plan.counts.added).toBe(0);
    const movedOld = old.beats.find((b) => b.text.startsWith('Ships began'))!;
    expect(plan.pairs.some((p) => p.oldId === movedOld.id)).toBe(true);
  });

  it('renumber all re-sequences', () => {
    const out = assignNumbers(
      [{ number: '4' }, { number: '4a' }, { number: '5' }] as never,
      'renumber',
    );
    expect(out.map((b) => b.number)).toEqual(['1', '2', '3']);
  });
});
