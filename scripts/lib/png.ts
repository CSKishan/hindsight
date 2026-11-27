/**
 * Minimal PNG encoder/decoder for the sample generator (Node only).
 * Encodes 8-bit RGB or RGBA with filter type 0 on every row, plus optional tEXt chunks.
 * The decoder only needs to read files this encoder wrote; it is used by `samples:check`
 * to compare PNGs by content instead of by compressed bytes.
 */
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of buf) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([len, typeAndData, crc]);
}

/** Tab, newline, printable ASCII or printable Latin-1 (PNG tEXt rules). */
function isLatin1Text(v: string): boolean {
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (!(c === 9 || c === 10 || (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)))
      return false;
  }
  return true;
}

export interface PngImage {
  width: number;
  height: number;
  /** 3 for RGB, 4 for RGBA. */
  channels: 3 | 4;
  /** Row-major pixel bytes, `width * height * channels` long. */
  pixels: Uint8Array;
}

/** Encodes a PNG. `text` entries become tEXt chunks (Latin-1), written in the given order. */
export function encodePng(
  img: PngImage,
  text: Array<[keyword: string, value: string]> = [],
): Buffer {
  const { width, height, channels, pixels } = img;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 4 ? 6 : 2; // colour type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }

  const textChunks = text.map(([k, v]) => {
    if (/[^\x20-\x7e]/.test(k)) throw new Error(`tEXt keyword must be printable Latin-1: ${k}`);
    if (!isLatin1Text(v)) throw new Error(`tEXt value for ${k} is not Latin-1`);
    return chunk(
      'tEXt',
      Buffer.concat([Buffer.from(k, 'latin1'), Buffer.from([0]), Buffer.from(v, 'latin1')]),
    );
  });

  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    ...textChunks,
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export interface DecodedPng {
  width: number;
  height: number;
  colourType: number;
  /** Chunk types in file order (IDAT collapsed to one entry). */
  chunkTypes: string[];
  text: Array<[string, string]>;
  /** Inflated IDAT stream (filter bytes included). */
  raw: Buffer;
}

export function decodePng(buf: Buffer): DecodedPng {
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('Not a PNG');
  let off = 8;
  let width = 0;
  let height = 0;
  let colourType = 0;
  const chunkTypes: string[] = [];
  const text: Array<[string, string]> = [];
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    const crc = buf.readUInt32BE(off + 8 + len);
    if (crc !== crc32(buf.subarray(off + 4, off + 8 + len))) throw new Error(`Bad CRC in ${type}`);
    if (type !== 'IDAT' || chunkTypes.at(-1) !== 'IDAT') chunkTypes.push(type);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colourType = data[9] as number;
    } else if (type === 'tEXt') {
      const z = data.indexOf(0);
      text.push([data.toString('latin1', 0, z), data.toString('latin1', z + 1)]);
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    off += 12 + len;
  }
  return { width, height, colourType, chunkTypes, text, raw: inflateSync(Buffer.concat(idat)) };
}

/** True when two PNGs carry the same pixels and metadata, regardless of compression. */
export function samePngContent(a: Buffer, b: Buffer): boolean {
  const x = decodePng(a);
  const y = decodePng(b);
  return (
    x.width === y.width &&
    x.height === y.height &&
    x.colourType === y.colourType &&
    JSON.stringify(x.chunkTypes) === JSON.stringify(y.chunkTypes) &&
    JSON.stringify(x.text) === JSON.stringify(y.text) &&
    x.raw.equals(y.raw)
  );
}
