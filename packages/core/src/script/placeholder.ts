/**
 * Placeholder scripts: N generic beats split as evenly as possible into acts, for previewing a
 * layout before the real script exists. The remainder goes to the last acts (101 in 4 acts gives
 * 25/25/25/26).
 */
export function placeholderActSizes(n: number, acts: number): number[] {
  const k = Math.max(1, Math.min(acts, n));
  const base = Math.floor(n / k);
  const extra = n - base * k;
  return Array.from({ length: k }, (_, i) => base + (i >= k - extra ? 1 : 0));
}

export function placeholderScript(n: number, acts = 4): string {
  const sizes = placeholderActSizes(n, acts);
  const out = ['# Placeholder beats', ''];
  let k = 0;
  sizes.forEach((size, a) => {
    out.push(`## Act ${a + 1}`);
    for (let i = 0; i < size; i++) {
      k++;
      out.push(`Placeholder scene ${k}.`, '');
    }
  });
  return out.join('\n');
}
