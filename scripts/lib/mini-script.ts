/**
 * A deliberately small, independent reading of the script format (SPEC §8.1), used only to
 * synthesise sample timings. It is NOT the product parser (that lives in packages/core from M1);
 * keeping it separate means M1's parser is tested against an independent source of truth.
 */
export interface MiniBeat {
  index: number;
  act: string;
  actIndex: number;
  /** Spoken text: labels, notes, emphasis markers, links and comments removed. */
  text: string;
  label?: string;
}

export interface MiniScript {
  title?: string;
  acts: string[];
  beats: MiniBeat[];
}

function spoken(line: string): string {
  return line
    .replace(/\[\[[^\]]*\]\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^\w])[*_]([^*_]+)[*_](?=[^\w]|$)/g, '$1$2');
}

export function readMiniScript(src: string): MiniScript {
  const text = src.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const acts: string[] = [];
  const beats: MiniBeat[] = [];
  let title: string | undefined;
  let buf: string[] = [];
  let label: string | undefined;

  const flush = () => {
    const t = buf.join(' ').replace(/\s+/g, ' ').trim();
    if (t) {
      if (acts.length === 0) acts.push('');
      const b: MiniBeat = {
        index: beats.length,
        act: acts.at(-1) as string,
        actIndex: acts.length - 1,
        text: t,
      };
      if (label) b.label = label;
      beats.push(b);
    }
    buf = [];
    label = undefined;
  };

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') {
      flush();
    } else if (line.startsWith('## ')) {
      flush();
      acts.push(line.slice(3).trim());
    } else if (
      line.startsWith('# ') &&
      title === undefined &&
      beats.length === 0 &&
      acts.length === 0
    ) {
      title = line.slice(2).trim();
    } else if (line.startsWith('> ')) {
      // director note: not spoken
    } else {
      const m = line.match(/\[\[([^\]]*)\]\]/);
      if (m) label = m[1];
      buf.push(spoken(line));
    }
  }
  flush();
  const out: MiniScript = { acts, beats };
  if (title !== undefined) out.title = title;
  return out;
}
