/** Test-only PNG decoder (8-bit RGB/RGBA/grey, all five filter types) using node:zlib. */
import { inflateSync } from 'node:zlib';
import type { RgbaImage } from '../src/logo/raster.ts';

export function decodePng(bytes: Uint8Array): RgbaImage {
  const buf = Buffer.from(bytes);
  let off = 8;
  let width = 0;
  let height = 0;
  let colourType = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8) throw new Error('Only 8-bit PNGs');
      colourType = data[9] as number;
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const ch = colourType === 6 ? 4 : colourType === 2 ? 3 : colourType === 4 ? 2 : 1;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * ch;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)] as number;
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x] as number;
      const a = x >= ch ? (px[y * stride + x - ch] as number) : 0;
      const b = y > 0 ? (px[(y - 1) * stride + x] as number) : 0;
      const c = x >= ch && y > 0 ? (px[(y - 1) * stride + x - ch] as number) : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = (v + pred) & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * ch;
    if (ch >= 3) {
      data[i * 4] = px[s] as number;
      data[i * 4 + 1] = px[s + 1] as number;
      data[i * 4 + 2] = px[s + 2] as number;
    } else {
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = px[s] as number;
    }
    data[i * 4 + 3] = ch === 4 ? (px[s + 3] as number) : ch === 2 ? (px[s + 1] as number) : 255;
  }
  return { width, height, data };
}
