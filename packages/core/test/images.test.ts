import { readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildBeats } from '../src/beats/build.ts';
import { a1111Prompt, comfyPrompt, readImageSize, readPngText } from '../src/images/metadata.ts';
import {
  beatNumberFromName,
  counterFromName,
  type ImageInput,
  orderImages,
  shiftLeft,
  shiftRight,
  slotsFrom,
  swapSlots,
} from '../src/images/order.ts';
import { sha1Hex } from '../src/images/sha1.ts';
import { composePrompts } from '../src/prompts.ts';
import { parseScript } from '../src/script/parse.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';
import { readSample, readSampleBytes, samplePath } from './helpers.ts';

const S = DEFAULT_SETTINGS;
const demo = () => buildBeats(parseScript(readSample('demo/script.md')), S);

function loadFolder(dir: string, mtime?: (name: string, i: number) => number): ImageInput[] {
  return readdirSync(samplePath(dir))
    .filter((f) => f.endsWith('.png'))
    .map((f, i) => {
      const bytes = readSampleBytes(`${dir}/${f}`);
      const size = readImageSize(bytes)!;
      return {
        fileName: f,
        lastModified: mtime ? mtime(f, i) : statSync(samplePath(`${dir}/${f}`)).mtimeMs,
        width: size.width,
        height: size.height,
        sha1: sha1Hex(bytes),
        text: readPngText(bytes),
      };
    });
}

function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
}
const png = (...chunks: Buffer[]) =>
  new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', Buffer.from([0, 0, 1, 0, 0, 0, 0, 144, 8, 2, 0, 0, 0])),
      ...chunks,
    ]),
  );

describe('sha1', () => {
  it('matches Node crypto', () => {
    for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(1000)]) {
      expect(sha1Hex(new TextEncoder().encode(s))).toBe(createHash('sha1').update(s).digest('hex'));
    }
    const bytes = readSampleBytes('images/beat-names/beat_001.png');
    expect(sha1Hex(bytes)).toBe(createHash('sha1').update(bytes).digest('hex'));
  });
});

describe('PNG metadata', () => {
  it('reads tEXt, zTXt and iTXt', () => {
    const t = png(
      chunk('tEXt', Buffer.concat([Buffer.from('a\0'), Buffer.from('plain', 'latin1')])),
      chunk('zTXt', Buffer.concat([Buffer.from('b\0\0'), deflateSync(Buffer.from('zipped text'))])),
      chunk('iTXt', Buffer.concat([Buffer.from('c\0\0\0en\0C\0'), Buffer.from('ünïcode', 'utf8')])),
      chunk(
        'iTXt',
        Buffer.concat([Buffer.from('d\0\x01\0\0\0'), deflateSync(Buffer.from('zipped ü', 'utf8'))]),
      ),
      chunk('IEND', Buffer.alloc(0)),
    );
    expect(readPngText(t)).toEqual({ a: 'plain', b: 'zipped text', c: 'ünïcode', d: 'zipped ü' });
    expect(readImageSize(t)).toEqual({ width: 256, height: 144, format: 'png' });
  });

  it('extracts ComfyUI positive prompts and A1111 parameters', () => {
    const graph = JSON.stringify({
      '3': { class_type: 'KSampler', inputs: { positive: ['6', 0], negative: ['7', 0] } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'a red lighthouse' } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry' } },
    });
    expect(comfyPrompt(graph)).toBe('a red lighthouse');
    expect(
      comfyPrompt(
        JSON.stringify({ '1': { class_type: 'CLIPTextEncode', inputs: { text: 'only' } } }),
      ),
    ).toBe('only');
    expect(a1111Prompt('a cat on a mat\nNegative prompt: dogs\nSteps: 20')).toBe('a cat on a mat');
    expect(a1111Prompt('no negative\nSteps: 20, Sampler: Euler')).toBe('no negative');
  });

  it('reads JPEG, WebP and GIF sizes', () => {
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 90, 0, 160, 3, 0, 0, 0,
    ]);
    expect(readImageSize(jpeg)).toEqual({ width: 160, height: 90, format: 'jpeg' });
    const vp8x = new Uint8Array(30);
    vp8x.set(Buffer.from('RIFF'), 0);
    vp8x.set(Buffer.from('WEBPVP8X'), 8);
    vp8x.set([255, 6, 0], 24); // 1920 - 1 = 1919 = 0x77f
    vp8x[24] = 0x7f;
    vp8x[25] = 0x07;
    vp8x.set([0x37, 0x04, 0], 27); // 1080 - 1 = 1079 = 0x437
    expect(readImageSize(vp8x)).toEqual({ width: 1920, height: 1080, format: 'webp' });
    const gif = new Uint8Array([...Buffer.from('GIF89a'), 64, 0, 36, 0]);
    expect(readImageSize(gif)).toEqual({ width: 64, height: 36, format: 'gif' });
  });
});

describe('naming patterns', () => {
  it('finds beat numbers but not generator counters', () => {
    expect(beatNumberFromName('beat_037.png')).toBe('37');
    expect(beatNumberFromName('my-beat-12a-final.png')).toBe('12a');
    expect(beatNumberFromName('Beat037.webp')).toBe('37');
    expect(beatNumberFromName('037_lighthouse.png')).toBe('37');
    expect(beatNumberFromName('12 scene.jpg')).toBe('12');
    expect(beatNumberFromName('Krea2_turbo_00042_.png')).toBeNull();
    expect(beatNumberFromName('00042_.png')).toBeNull();
    expect(beatNumberFromName('render_abc.png')).toBeNull();
    expect(counterFromName('Krea2_turbo_00002_.png')).toEqual({
      prefix: 'Krea2_turbo_',
      counter: 2,
    });
    expect(counterFromName('render_abc.png')).toBeNull();
  });
});

describe('ordering (M1 acceptance)', () => {
  const { beats, acts } = demo();

  it('beat_### → filenameBeat with high confidence', () => {
    const r = orderImages(loadFolder('images/beat-names'), beats);
    expect(r.report.primary).toBe('filenameBeat');
    expect(r.report.gaps).toEqual([]);
    expect(r.report.extras).toEqual([]);
    for (const img of r.images) {
      const beat = beats.find((b) => b.id === img.beatId)!;
      expect(img.fileName).toBe(`beat_${beat.number.padStart(3, '0')}.png`);
      expect(img.order).toEqual({ mode: 'filenameBeat', confidence: 'high' });
    }
  });

  it('counter names → counter order', () => {
    // File times reversed, to prove the counter wins.
    const r = orderImages(
      loadFolder('images/comfy-counter', (_, i) => 1e12 - i * 5000),
      beats,
    );
    expect(r.report.primary).toBe('counter');
    beats.forEach((b, i) => {
      const img = r.images.find((x) => x.beatId === b.id)!;
      expect(img.fileName).toBe(`Krea2_turbo_${String(i + 1).padStart(5, '0')}_.png`);
      expect(img.order.confidence).toBe('medium');
    });
  });

  it('PNG prompt chunks → promptMatch with all 60 correct', () => {
    const style = readSample('style-blocks/mid-century-flat.txt');
    const prompts = new Map(composePrompts(beats, acts, style).map((p) => [p.beatId, p.prompt]));
    const imgs = loadFolder('images/comfy-prompt', () => 1e12);
    const r = orderImages(imgs, beats, { beatPrompts: prompts });
    expect(r.report.primary).toBe('promptMatch');
    expect(r.report.ambiguous).toEqual([]);
    let correct = 0;
    for (const img of r.images) {
      const beat = beats.find((b) => b.id === img.beatId)!;
      // The generator embeds the beat's spoken text after the style block.
      if (img.meta!.promptText!.endsWith(beat.text)) correct++;
      expect(img.order).toEqual({ mode: 'promptMatch', confidence: 'high' });
    }
    expect(correct).toBe(60);
    // Works without the composed prompts too (beat text only; the shared style block is ignored).
    const bare = orderImages(imgs, beats);
    expect(
      bare.images.filter(
        (i) => i.beatId && i.meta!.promptText!.endsWith(beats.find((b) => b.id === i.beatId)!.text),
      ),
    ).toHaveLength(60);
  });

  it('shuffled lastModified with ties → ties flagged', () => {
    const base = 1_700_000_000_000;
    // Beat i is written at 4 s intervals, except pairs written 300 ms apart.
    const imgs = loadFolder(
      'images/beat-names',
      (_, i) => base + i * 4000 - (i % 10 === 1 ? 3700 : 0),
    ).map((x) => ({
      ...x,
      fileName: `scene-${x.sha1.slice(0, 8)}.png`,
    }));
    const shuffled = [...imgs].reverse();
    const r = orderImages(shuffled, beats, { mode: 'modifiedTime' });
    expect(r.report.primary).toBe('modifiedTime');
    expect(r.report.ties).toHaveLength(6);
    for (const g of r.report.ties) expect(g).toHaveLength(2);
    expect(r.images.every((i) => i.order.confidence === 'low')).toBe(true);
    // Sorted by time, so beat k gets the image written k-th.
    const first = r.images.find((i) => i.beatId === beats[0]!.id)!;
    expect(first.lastModified).toBe(base);
  });
});

describe('ordering details (§18)', () => {
  const { beats } = demo();
  const folder = () => loadFolder('images/beat-names');

  it('rejects an ambiguous prompt match', () => {
    const imgs = folder()
      .slice(0, 2)
      .map((x, i) => ({
        ...x,
        fileName: `x${i}.png`,
        text: { parameters: 'Somebody counting along' },
      }));
    const r = orderImages(imgs, beats, { mode: 'promptMatch' });
    expect(r.report.ambiguous).toHaveLength(2);
    expect(r.images.every((i) => i.beatId === null)).toBe(true);
  });

  it('flags duplicates, gaps, extras and wrong aspect', () => {
    const imgs = folder().slice(0, 5);
    const dup = { ...imgs[0]!, fileName: 'copy.png', lastModified: 0 };
    const tall = {
      ...imgs[1]!,
      fileName: 'beat_070.png',
      width: 1080,
      height: 1920,
      sha1: 'f'.repeat(40),
    };
    const r = orderImages([...imgs, dup, tall], beats, { mode: 'filenameBeat' });
    expect(r.report.duplicates).toHaveLength(1);
    expect(r.report.gaps).toHaveLength(55);
    expect(r.report.extras).toHaveLength(2); // copy.png (no number) and beat_070 (no such beat)
    expect(r.report.wrongAspect).toHaveLength(1);
  });

  it('newest file wins a contested beat; the other goes to history', () => {
    const [a] = folder();
    const older = { ...a!, fileName: 'beat_001_v1.png', lastModified: 1000, sha1: '1'.repeat(40) };
    const newer = { ...a!, fileName: 'beat_001_v2.png', lastModified: 2000, sha1: '2'.repeat(40) };
    const r = orderImages([older, newer], beats);
    const win = r.images.find((i) => i.beatId === beats[0]!.id)!;
    expect(win.fileName).toBe('beat_001_v2.png');
    expect(win.history).toEqual([r.images.find((i) => i.fileName === 'beat_001_v1.png')!.id]);
    expect(r.report.replaced).toHaveLength(1);
  });

  it('imports in batches with start-at-beat and skips beats that have images', () => {
    const imgs = loadFolder('images/comfy-counter').slice(0, 5);
    const r = orderImages(imgs, beats, { startAt: '37' });
    expect(r.images.map((i) => beats.find((b) => b.id === i.beatId)!.number)).toEqual([
      '37',
      '38',
      '39',
      '40',
      '41',
    ]);
    const occupied = new Set(beats.slice(0, 3).map((b) => b.id));
    const r2 = orderImages(imgs, beats, { occupied });
    expect(beats.find((b) => b.id === r2.images[0]!.beatId)!.number).toBe('4');
  });

  it('fills the rest with the next mode in auto', () => {
    const imgs = folder();
    imgs[59] = { ...imgs[59]!, fileName: 'untitled.png' };
    const r = orderImages(imgs, beats);
    expect(r.report.primary).toBe('filenameBeat');
    expect(r.report.modesUsed).toEqual(['filenameBeat', 'modifiedTime']);
    expect(r.images.find((i) => i.fileName === 'untitled.png')!.beatId).toBe(beats[59]!.id);
  });

  it('shift right/left and swap', () => {
    const slots = ['a', 'b', null, 'c'];
    expect(shiftRight(slots, 1)).toEqual({ slots: ['a', null, 'b', null], tray: ['c'] });
    expect(shiftLeft(slots, 0)).toEqual({ slots: ['b', null, 'c', null], tray: ['a'] });
    expect(swapSlots(slots, 0, 3)).toEqual(['c', 'b', null, 'a']);
    const r = orderImages(folder().slice(0, 2), beats);
    expect(slotsFrom(r.images, beats).slice(0, 3)).toEqual([
      r.images[0]!.id,
      r.images[1]!.id,
      null,
    ]);
  });
});
