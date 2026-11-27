/** SHA-1 over bytes, pure JS (synchronous, so it works the same in Node, workers and tests). */
export function sha1Hex(data: Uint8Array): string {
  const len = data.length;
  const words = ((len + 8) >>> 6) + 1;
  const w = new Uint32Array(words * 16);
  for (let i = 0; i < len; i++)
    w[i >>> 2] = (w[i >>> 2] as number) | ((data[i] as number) << (24 - (i % 4) * 8));
  w[len >>> 2] = (w[len >>> 2] as number) | (0x80 << (24 - (len % 4) * 8));
  const bits = len * 8;
  w[words * 16 - 1] = bits >>> 0;
  w[words * 16 - 2] = Math.floor(bits / 0x100000000);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const m = new Uint32Array(80);
  for (let blk = 0; blk < words * 16; blk += 16) {
    for (let t = 0; t < 16; t++) m[t] = w[blk + t] as number;
    for (let t = 16; t < 80; t++) {
      const x =
        (m[t - 3] as number) ^ (m[t - 8] as number) ^ (m[t - 14] as number) ^ (m[t - 16] as number);
      m[t] = (x << 1) | (x >>> 31);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let t = 0; t < 80; t++) {
      let f: number;
      let k: number;
      if (t < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (t < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (t < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + (m[t] as number)) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}
