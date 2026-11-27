/** A tiny 5×7 bitmap font (digits and a few letters) for placeholder image numbers. */
const GLYPHS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

export const GLYPH_W = 5;
export const GLYPH_H = 7;

/** Calls `plot(x, y)` for every lit cell of `text`, with 1 cell of spacing between glyphs. */
export function forEachLitCell(text: string, plot: (x: number, y: number) => void): void {
  [...text].forEach((ch, i) => {
    const rows = GLYPHS[ch];
    if (!rows) throw new Error(`No glyph for "${ch}"`);
    rows.forEach((row, y) => {
      for (let x = 0; x < GLYPH_W; x++) if (row[x] === '1') plot(i * (GLYPH_W + 1) + x, y);
    });
  });
}

export function textWidthCells(text: string): number {
  return text.length * (GLYPH_W + 1) - 1;
}
