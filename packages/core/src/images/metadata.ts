/**
 * Image metadata without decoding pixels: dimensions (PNG, JPEG, WebP, GIF) and PNG text chunks
 * (`tEXt`, `zTXt`, `iTXt`), plus prompt extraction for ComfyUI and A1111/Forge (SPEC §8.8).
 */
import { strFromU8, unzlibSync } from 'fflate';

const latin1 = (b: Uint8Array) => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return s;
};

const u32 = (b: Uint8Array, o: number) =>
  (((b[o] as number) << 24) |
    ((b[o + 1] as number) << 16) |
    ((b[o + 2] as number) << 8) |
    (b[o + 3] as number)) >>>
  0;
const u16be = (b: Uint8Array, o: number) => ((b[o] as number) << 8) | (b[o + 1] as number);
const u16le = (b: Uint8Array, o: number) => (b[o] as number) | ((b[o + 1] as number) << 8);
const u24le = (b: Uint8Array, o: number) =>
  (b[o] as number) | ((b[o + 1] as number) << 8) | ((b[o + 2] as number) << 16);

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const isPng = (b: Uint8Array) => PNG_SIG.every((v, i) => b[i] === v);

/** PNG text chunks as keyword → text. Later chunks with the same keyword win. */
export function readPngText(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isPng(bytes)) return out;
  let off = 8;
  while (off + 8 <= bytes.length) {
    const len = u32(bytes, off);
    const type = latin1(bytes.subarray(off + 4, off + 8));
    const data = bytes.subarray(off + 8, off + 8 + len);
    try {
      if (type === 'tEXt') {
        const z = data.indexOf(0);
        if (z > 0) out[latin1(data.subarray(0, z))] = latin1(data.subarray(z + 1));
      } else if (type === 'zTXt') {
        const z = data.indexOf(0);
        if (z > 0) out[latin1(data.subarray(0, z))] = latin1(unzlibSync(data.subarray(z + 2)));
      } else if (type === 'iTXt') {
        const z = data.indexOf(0);
        if (z > 0) {
          const keyword = latin1(data.subarray(0, z));
          const compressed = data[z + 1] === 1;
          let p = z + 3;
          p = data.indexOf(0, p) + 1; // language tag
          p = data.indexOf(0, p) + 1; // translated keyword
          const body = data.subarray(p);
          out[keyword] = strFromU8(compressed ? unzlibSync(body) : body);
        }
      }
    } catch {
      // A corrupt text chunk is skipped; the image is still usable.
    }
    if (type === 'IEND' || type === 'IDAT') break; // text chunks normally precede the image data
    off += 12 + len;
  }
  return out;
}

export interface ImageSize {
  width: number;
  height: number;
  format: 'png' | 'jpeg' | 'webp' | 'gif';
}

export function readImageSize(b: Uint8Array): ImageSize | null {
  if (isPng(b) && b.length >= 24) return { width: u32(b, 16), height: u32(b, 20), format: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) {
        o++;
        continue;
      }
      const marker = b[o + 1] as number;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        o += 2;
        continue;
      }
      const len = u16be(b, o + 2);
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        return { height: u16be(b, o + 5), width: u16be(b, o + 7), format: 'jpeg' };
      }
      o += 2 + len;
    }
    return null;
  }
  if (latin1(b.subarray(0, 4)) === 'RIFF' && latin1(b.subarray(8, 12)) === 'WEBP') {
    const kind = latin1(b.subarray(12, 16));
    if (kind === 'VP8 ' && b.length >= 30)
      return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff, format: 'webp' };
    if (kind === 'VP8L' && b.length >= 25) {
      const bits =
        (b[21] as number) |
        ((b[22] as number) << 8) |
        ((b[23] as number) << 16) |
        ((b[24] as number) << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, format: 'webp' };
    }
    if (kind === 'VP8X' && b.length >= 30)
      return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1, format: 'webp' };
    return null;
  }
  if (latin1(b.subarray(0, 4)) === 'GIF8' && b.length >= 10)
    return { width: u16le(b, 6), height: u16le(b, 8), format: 'gif' };
  return null;
}

export interface PromptMeta {
  promptText?: string;
  generator?: 'comfyui' | 'a1111' | 'other';
}

interface ComfyNode {
  class_type?: string;
  inputs?: Record<string, unknown>;
}

/**
 * ComfyUI `prompt` chunk: a JSON graph. The positive prompt is the text of the text-encode node(s)
 * linked to a sampler's `positive` input; without a sampler, all text-encode nodes are used.
 */
export function comfyPrompt(json: string): string | undefined {
  let graph: Record<string, ComfyNode>;
  try {
    graph = JSON.parse(json) as Record<string, ComfyNode>;
  } catch {
    return undefined;
  }
  if (!graph || typeof graph !== 'object') return undefined;
  const nodes = Object.entries(graph);
  const textOf = (n: ComfyNode | undefined): string[] => {
    if (!n?.inputs) return [];
    const out: string[] = [];
    for (const key of ['text', 'text_g', 'text_l', 'prompt']) {
      const v = n.inputs[key];
      if (typeof v === 'string' && v.trim()) out.push(v.trim());
    }
    return out;
  };
  const positives = new Set<string>();
  for (const [, n] of nodes) {
    const pos = n.inputs?.positive;
    if (Array.isArray(pos) && typeof pos[0] === 'string') positives.add(pos[0]);
  }
  const isEncoder = (n: ComfyNode) => /TextEncode|Prompt/i.test(n.class_type ?? '');
  const texts = positives.size
    ? [...positives].flatMap((id) => textOf(graph[id]))
    : nodes.filter(([, n]) => isEncoder(n)).flatMap(([, n]) => textOf(n));
  const uniq = [...new Set(texts)];
  return uniq.length ? uniq.join('\n') : undefined;
}

/** A1111/Forge `parameters` chunk: the text before "Negative prompt:" (or before "Steps:"). */
export function a1111Prompt(params: string): string | undefined {
  const cut = params.search(/\n\s*(Negative prompt:|Steps:)/);
  const text = (cut >= 0 ? params.slice(0, cut) : params).trim();
  return text || undefined;
}

export function promptFromText(text: Record<string, string>): PromptMeta {
  if (text.prompt) {
    const p = comfyPrompt(text.prompt);
    if (p) return { promptText: p, generator: 'comfyui' };
  }
  if (text.parameters) {
    const p = a1111Prompt(text.parameters);
    if (p) return { promptText: p, generator: 'a1111' };
  }
  for (const key of ['Description', 'Comment', 'description', 'comment']) {
    if (text[key]?.trim()) return { promptText: text[key].trim(), generator: 'other' };
  }
  return {};
}
