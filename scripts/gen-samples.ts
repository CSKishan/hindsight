/**
 * Generates every derived file in samples/ (SPEC §17 M0). Deterministic: fixed seeds, no clock.
 *
 *   pnpm samples          write the samples
 *   pnpm samples:check    regenerate into a temp folder and compare with the committed files
 *
 * Hand-written inputs (not generated): samples/demo/script.md, samples/style-blocks/*.txt,
 * samples/prompt-template.txt, samples/script-format-example.md, samples/README.md.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRng } from '@hindsight/core';
import { forEachLitCell, GLYPH_H, textWidthCells } from './lib/font.ts';
import { readMiniScript, type MiniBeat } from './lib/mini-script.ts';
import { encodePng, samePngContent } from './lib/png.ts';
import { rasterise, SHAPES, shapeToSvg } from './lib/shapes.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES = join(ROOT, 'samples');

/** Seeds, one per artefact, so changing one artefact never shifts another's stream. */
const SEED = { timings: 1871, imageNames: 7, comfySeeds: 1927 } as const;
const ACT_COLOURS = ['#e0523f', '#f0b429', '#2fa36b', '#3b7de0'];
const EXCERPT_BEATS = 10;

/** Directories wholly owned by the generator: their listing must match exactly. */
const OWNED_DIRS = ['shapes', 'images/beat-names', 'images/comfy-counter', 'images/comfy-prompt'];

type Emit = (rel: string, data: Buffer | string) => void;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pad = (n: number, w: number) => String(n).padStart(w, '0');

// ---------------------------------------------------------------- timings

interface TimedWord {
  word: string;
  start: number;
  end: number;
  score: number;
  beat: number;
}

function spokenLetters(tok: string): number {
  const alnum = tok.replace(/[^A-Za-z0-9]/g, '');
  const digits = alnum.replace(/[^0-9]/g, '').length;
  // A rough spoken length for numbers ("1871" ≈ "eighteen seventy one").
  return alnum.length - digits + digits * 4 + (digits ? 2 : 0);
}

function synthesiseWords(beats: MiniBeat[]): TimedWord[] {
  const rng = createRng(SEED.timings);
  const words: TimedWord[] = [];
  let t = 0.5;
  beats.forEach((beat, bi) => {
    const toks = beat.text.split(' ');
    toks.forEach((tok, wi) => {
      const dur = Math.max(0.12, (0.09 + 0.058 * spokenLetters(tok)) * rng.range(0.85, 1.15));
      const start = r3(t);
      const end = r3(t + dur);
      words.push({ word: tok, start, end, score: r3(rng.range(0.82, 0.99)), beat: bi });
      let gap = rng.range(0.03, 0.07);
      if (/[,;:]$/.test(tok)) gap += 0.18;
      if (/[.?!]["']?$/.test(tok)) gap += 0.38;
      const lastInBeat = wi === toks.length - 1;
      if (lastInBeat) gap += 0.45;
      if (lastInBeat && beats[bi + 1] && beats[bi + 1]?.actIndex !== beat.actIndex) gap += 0.9;
      t = end + gap;
    });
  });
  return words;
}

function wordsJson(words: TimedWord[]): string {
  // WhisperX-style: one segment per sentence (never crossing a beat).
  const segments: Array<{ start: number; end: number; text: string; words: TimedWord[] }> = [];
  let cur: TimedWord[] = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    if (!next || next.beat !== w.beat || /[.?!]["']?$/.test(w.word)) {
      segments.push({
        start: (cur[0] as TimedWord).start,
        end: w.end,
        text: cur.map((x) => x.word).join(' '),
        words: cur,
      });
      cur = [];
    }
  });
  const lines = ['{', '  "language": "en",', '  "segments": ['];
  segments.forEach((s, si) => {
    lines.push('    {');
    lines.push(`      "start": ${s.start},`);
    lines.push(`      "end": ${s.end},`);
    lines.push(`      "text": ${JSON.stringify(s.text)},`);
    lines.push('      "words": [');
    s.words.forEach((w, wi) => {
      const obj = { word: w.word, start: w.start, end: w.end, score: w.score };
      lines.push(`        ${JSON.stringify(obj)}${wi < s.words.length - 1 ? ',' : ''}`);
    });
    lines.push('      ]');
    lines.push(`    }${si < segments.length - 1 ? ',' : ''}`);
  });
  lines.push('  ]', '}');
  return lines.join('\n') + '\n';
}

function truthJson(beats: MiniBeat[], words: TimedWord[]): string {
  const out = beats.map((b, i) => {
    const ws = words.filter((w) => w.beat === i);
    return {
      index: i,
      number: String(i + 1),
      act: b.act,
      start: (ws[0] as TimedWord).start,
      end: (ws.at(-1) as TimedWord).end,
      words: ws.length,
      text: b.text,
    };
  });
  const body = out.map((o) => `    ${JSON.stringify(o)}`).join(',\n');
  return `{\n  "note": "Ground truth for samples/demo/timings.words.json. Beat start = first word start, end = last word end.",\n  "beats": [\n${body}\n  ]\n}\n`;
}

function srtTime(s: number): string {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(sec, 2)},${pad(ms % 1000, 3)}`;
}

/** Transcription-style SRT: cues of at most 42 characters that ignore beat boundaries. */
function srt(words: TimedWord[]): string {
  const cues: TimedWord[][] = [];
  let cur: TimedWord[] = [];
  const len = (ws: TimedWord[]) => ws.map((w) => w.word).join(' ').length;
  words.forEach((w) => {
    const prev = cur.at(-1);
    const breakHere =
      prev &&
      (len([...cur, w]) > 42 ||
        w.start - prev.end > 0.8 ||
        (/[.?!]["']?$/.test(prev.word) && len(cur) >= 20));
    if (breakHere) {
      cues.push(cur);
      cur = [];
    }
    cur.push(w);
  });
  if (cur.length) cues.push(cur);
  return (
    cues
      .map(
        (c, i) =>
          `${i + 1}\n${srtTime((c[0] as TimedWord).start)} --> ${srtTime((c.at(-1) as TimedWord).end)}\n${c.map((w) => w.word).join(' ')}\n`,
      )
      .join('\n') + ''
  );
}

/** Character timestamps (ElevenLabs "with timestamps" shape) for the first beats. */
function charsJson(beats: MiniBeat[], words: TimedWord[]): string {
  const ws = words.filter((w) => w.beat < EXCERPT_BEATS);
  const characters: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  ws.forEach((w, i) => {
    const chars = [...w.word];
    const step = (w.end - w.start) / chars.length;
    chars.forEach((ch, k) => {
      characters.push(ch);
      starts.push(r3(w.start + k * step));
      ends.push(k === chars.length - 1 ? w.end : r3(w.start + (k + 1) * step));
    });
    const next = ws[i + 1];
    if (next) {
      const sep = next.beat !== w.beat ? ['\n', '\n'] : [' '];
      const gapStep = (next.start - w.end) / sep.length;
      sep.forEach((ch, k) => {
        characters.push(ch);
        starts.push(r3(w.end + k * gapStep));
        ends.push(k === sep.length - 1 ? next.start : r3(w.end + (k + 1) * gapStep));
      });
    }
  });
  const text = beats
    .slice(0, EXCERPT_BEATS)
    .map((b) => b.text)
    .join('\n\n');
  if (characters.join('') !== text)
    throw new Error('Character stream does not match the excerpt text');
  const doc = {
    note: `Synthetic character timestamps for beats 1-${EXCERPT_BEATS} of samples/demo/script.md, on the same timeline as timings.words.json.`,
    alignment: {
      characters,
      character_start_times_seconds: starts,
      character_end_times_seconds: ends,
    },
  };
  return JSON.stringify(doc) + '\n';
}

// ---------------------------------------------------------------- images

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const W = 256;
const H = 144;

/** Placeholder scene: act colour at 35% over the board colour, act border, big beat number. */
function placeholder(number: number, actIndex: number, variant: number): Uint8Array {
  const px = new Uint8Array(W * H * 3);
  const act = hexToRgb(ACT_COLOURS[actIndex % ACT_COLOURS.length] as string);
  const board = hexToRgb('#fafbfc');
  const ink = hexToRgb('#151a22');
  const tint = board.map((b, i) => Math.round(b + ((act[i] as number) - b) * 0.35)) as [
    number,
    number,
    number,
  ];
  const set = (x: number, y: number, c: [number, number, number]) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    px.set(c, (y * W + x) * 3);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, tint);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (x < 4 || y < 4 || x >= W - 4 || y >= H - 4) set(x, y, act);
  const label = pad(number, 3);
  const scale = 8;
  const ox = Math.round((W - textWidthCells(label) * scale) / 2);
  const oy = Math.round((H - GLYPH_H * scale) / 2);
  forEachLitCell(label, (cx, cy) => {
    for (let y = 0; y < scale; y++)
      for (let x = 0; x < scale; x++) set(ox + cx * scale + x, oy + cy * scale + y, ink);
  });
  // Variant marker: 1–3 small squares bottom-right, so the three sets never share hashes.
  for (let v = 0; v <= variant; v++)
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) set(W - 18 - v * 12 + x, H - 18 + y, ink);
  return px;
}

function comfyGraph(prompt: string, seed: number): string {
  return JSON.stringify({
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps: 8,
        cfg: 1,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0],
      },
    },
    '4': {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: 'placeholder-model.safetensors' },
    },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: 1344, height: 768, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['4', 1] } },
    '7': {
      class_type: 'CLIPTextEncode',
      inputs: { text: 'lettering, watermark, blurry', clip: ['4', 1] },
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'render', images: ['8', 0] } },
  });
}

// ---------------------------------------------------------------- generate

function generate(emit: Emit): void {
  for (const shape of SHAPES) {
    emit(`shapes/${shape.name}.svg`, shapeToSvg(shape));
    emit(
      `shapes/${shape.name}.png`,
      encodePng({
        width: shape.width,
        height: shape.height,
        channels: 4,
        pixels: rasterise(shape),
      }),
    );
  }

  const script = readMiniScript(readFileSync(join(SAMPLES, 'demo/script.md'), 'utf8'));
  if (script.beats.length !== 60 || script.acts.length !== 4) {
    throw new Error(
      `Demo script must have 60 beats in 4 acts (has ${script.beats.length} in ${script.acts.length})`,
    );
  }
  const words = synthesiseWords(script.beats);
  emit('demo/timings.words.json', wordsJson(words));
  emit('demo/truth.beats.json', truthJson(script.beats, words));
  emit('demo/subs.srt', srt(words));
  emit('demo/timings.chars.json', charsJson(script.beats, words));

  const style = readFileSync(join(SAMPLES, 'style-blocks/mid-century-flat.txt'), 'utf8').trim();
  const nameRng = createRng(SEED.imageNames);
  const seedRng = createRng(SEED.comfySeeds);
  const usedNames = new Set<string>();
  script.beats.forEach((b, i) => {
    const n = i + 1;
    emit(
      `images/beat-names/beat_${pad(n, 3)}.png`,
      encodePng({ width: W, height: H, channels: 3, pixels: placeholder(n, b.actIndex, 0) }),
    );
    emit(
      `images/comfy-counter/Krea2_turbo_${pad(n, 5)}_.png`,
      encodePng({ width: W, height: H, channels: 3, pixels: placeholder(n, b.actIndex, 1) }),
    );
    let name: string;
    do {
      name =
        'render_' +
        Array.from({ length: 6 }, () => String.fromCharCode(97 + nameRng.int(0, 25))).join('');
    } while (usedNames.has(name));
    usedNames.add(name);
    // {style}\n\n{scene}, with the scene falling back to the beat's spoken text (SPEC §8.5).
    const prompt = `${style}\n\n${b.text}`;
    emit(
      `images/comfy-prompt/${name}.png`,
      encodePng({ width: W, height: H, channels: 3, pixels: placeholder(n, b.actIndex, 2) }, [
        ['prompt', comfyGraph(prompt, seedRng.int(0, 2 ** 31 - 1))],
      ]),
    );
  });
}

// ---------------------------------------------------------------- main

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath, d.name)).replace(/\\/g, '/'))
    .sort();
}

function writeTo(root: string): string[] {
  const written: string[] = [];
  generate((rel, data) => {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    written.push(rel);
  });
  return written;
}

function check(): number {
  const tmp = mkdtempSync(join(tmpdir(), 'hindsight-samples-'));
  const problems: string[] = [];
  try {
    const written = writeTo(tmp);
    for (const rel of written) {
      const committed = join(SAMPLES, rel);
      if (!existsSync(committed)) {
        problems.push(`missing: samples/${rel}`);
        continue;
      }
      const a = readFileSync(committed);
      const b = readFileSync(join(tmp, rel));
      const same = rel.endsWith('.png') ? samePngContent(a, b) : a.equals(b);
      if (!same) problems.push(`differs: samples/${rel}`);
    }
    for (const dir of OWNED_DIRS) {
      const expected = new Set(written.filter((r) => r.startsWith(dir + '/')));
      for (const f of listFiles(join(SAMPLES, dir))) {
        if (!expected.has(`${dir}/${f}`)) problems.push(`unexpected: samples/${dir}/${f}`);
      }
    }
    console.log(`samples:check compared ${written.length} generated files.`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error('Run "pnpm samples" to regenerate, then review and commit the changes.');
    return 1;
  }
  console.log('samples:check OK');
  return 0;
}

if (process.argv.includes('--check')) {
  process.exitCode = check();
} else {
  for (const dir of OWNED_DIRS) rmSync(join(SAMPLES, dir), { recursive: true, force: true });
  const written = writeTo(SAMPLES);
  console.log(`Wrote ${written.length} files under samples/.`);
}
