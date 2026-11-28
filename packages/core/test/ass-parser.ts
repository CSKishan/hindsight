/**
 * Minimal ASS parser for validation (sections, Format/field counts, times), shared by the core
 * tests and the Studio's e2e export test. Throws on anything malformed. No imports, so any test
 * runner can load it.
 */
export function parseAss(text: string) {
  const sections = new Map<string, string[]>();
  let cur = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const sec = line.match(/^\[(.+)\]$/);
    if (sec) {
      cur = sec[1] as string;
      sections.set(cur, []);
    } else if (line && !line.startsWith(';')) sections.get(cur)?.push(line);
  }
  const fields = (sectionName: string, kind: string) => {
    const lines = sections.get(sectionName) ?? [];
    const formatLine = lines.find((l) => l.startsWith('Format:'));
    if (!formatLine) throw new Error(`[${sectionName}] has no Format line`);
    const format = formatLine
      .slice(7)
      .split(',')
      .map((s) => s.trim());
    return lines
      .filter((l) => l.startsWith(`${kind}:`))
      .map((l) => {
        const parts = l
          .slice(kind.length + 1)
          .trim()
          .split(',');
        if (parts.length < format.length)
          throw new Error(`${kind} has ${parts.length} fields, Format has ${format.length}: ${l}`);
        const head = parts.slice(0, format.length - 1);
        const rec: Record<string, string> = {};
        format.forEach((f, i) => {
          rec[f] =
            i < format.length - 1
              ? (head[i] as string).trim()
              : parts.slice(format.length - 1).join(',');
        });
        return rec;
      });
  };
  const toSec = (t: string) => {
    const m = t.match(/^(\d+):(\d\d):(\d\d)\.(\d\d)$/);
    if (!m) throw new Error(`bad ASS time ${t}`);
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
  };
  if (!sections.has('Script Info')) throw new Error('missing [Script Info]');
  return {
    sections,
    styles: fields('V4+ Styles', 'Style'),
    events: fields('Events', 'Dialogue'),
    toSec,
  };
}
