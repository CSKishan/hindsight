/**
 * A small Markdown renderer for the bundled guides (docs/*.md): headings with GitHub-style ids,
 * paragraphs, nested lists, tables, fenced code, block quotes, and inline bold, italic, code,
 * links and line breaks. It renders React elements, never raw HTML, so guide text can't inject
 * markup. Links to other guides become in-app Help links.
 */
import { Fragment, type ReactNode } from 'react';

export interface Heading {
  level: number;
  text: string;
  id: string;
}

/** GitHub's heading anchors: lower case, punctuation removed, spaces to hyphens. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

/** Turns a link target into an app link (other guides) or leaves it as is. */
export type LinkResolver = (href: string) => { href: string; external: boolean };

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'list'; items: ListItem[]; ordered: boolean }
  | { kind: 'image'; alt: string; src: string; href?: string };

interface ListItem {
  text: string;
  children: Block[];
}

const LIST_RE = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'));

function parseBlocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^\s*```/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i] as string))
        body.push(lines[i++] as string);
      i++;
      out.push({ kind: 'code', text: body.join('\n') });
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      out.push({ kind: 'heading', level: (h[1] as string).length, text: (h[2] as string).trim() });
      i++;
      continue;
    }
    const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (img) {
      out.push({ kind: 'image', alt: img[1] as string, src: img[2] as string });
      i++;
      continue;
    }
    // A linked image: [![alt](src)](href)
    const linked = line.match(/^\[!\[([^\]]*)\]\(([^)]+)\)\]\(([^)]+)\)\s*$/);
    if (linked) {
      out.push({
        kind: 'image',
        alt: linked[1] as string,
        src: linked[2] as string,
        href: linked[3] as string,
      });
      i++;
      continue;
    }
    if (line.trim().startsWith('|') && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? '')) {
      const head = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] as string).trim().startsWith('|'))
        rows.push(splitRow(lines[i++] as string));
      out.push({ kind: 'table', head, rows });
      continue;
    }
    if (line.startsWith('>')) {
      const q: string[] = [];
      while (i < lines.length && (lines[i] as string).startsWith('>'))
        q.push((lines[i++] as string).replace(/^>\s?/, ''));
      out.push({ kind: 'quote', lines: q });
      continue;
    }
    const li = line.match(LIST_RE);
    if (li) {
      const indent = (li[1] as string).length;
      const ordered = /\d/.test(li[2] as string);
      const items: ListItem[] = [];
      while (i < lines.length) {
        const l = lines[i] as string;
        const m = l.match(LIST_RE);
        if (m && (m[1] as string).length === indent) {
          const itemLines = [m[3] as string];
          const contentIndent = indent + (m[2] as string).length + 1;
          i++;
          const child: string[] = [];
          while (i < lines.length) {
            const n = lines[i] as string;
            if (!n.trim()) {
              // A blank line ends the item unless indented content follows.
              const next = lines[i + 1] ?? '';
              if (next.search(/\S/) >= contentIndent) {
                child.push('');
                i++;
                continue;
              }
              break;
            }
            const lead = n.search(/\S/);
            if (lead >= contentIndent || (lead > indent && LIST_RE.test(n))) {
              child.push(n.slice(Math.min(lead, contentIndent)));
              i++;
            } else if (!LIST_RE.test(n) && lead > indent && child.length === 0) {
              itemLines.push(n.trim());
              i++;
            } else break;
          }
          // Continuation text before any nested block belongs to the item's own text.
          while (child.length && !LIST_RE.test(child[0] as string) && (child[0] as string).trim())
            itemLines.push((child.shift() as string).trim());
          items.push({ text: itemLines.join(' '), children: parseBlocks(child) });
          continue;
        }
        break;
      }
      out.push({ kind: 'list', items, ordered });
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      (lines[i] as string).trim() &&
      !/^(#{1,6}\s|>|\s*```|\s*([-*]|\d+\.)\s)/.test(lines[i] as string) &&
      !(lines[i] as string).trim().startsWith('|')
    )
      para.push((lines[i++] as string).trim());
    out.push({ kind: 'para', text: para.join(' ') });
  }
  return out;
}

/** Inline Markdown: **bold**, *italic*, `code`, [links](…), and two trailing spaces as a break. */
function inline(text: string, resolve: LinkResolver, key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  const re =
    /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))|(\*[^*\s][^*]*\*)|((?<![\w])_[^_\s][^_]*_(?![\w]))|(<br\s*\/?>)/g;
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const tok = m[0];
    const k = `${key}-${n++}`;
    if (tok.startsWith('`')) out.push(<code key={k}>{tok.slice(1, -1)}</code>);
    else if (tok.startsWith('**'))
      out.push(<strong key={k}>{inline(tok.slice(2, -2), resolve, k)}</strong>);
    else if (tok.startsWith('[')) {
      const lm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/) as RegExpMatchArray;
      const link = resolve(lm[2] as string);
      out.push(
        <a
          key={k}
          href={link.href}
          {...(link.external ? { target: '_blank', rel: 'noreferrer' } : {})}
        >
          {inline(lm[1] as string, resolve, k)}
        </a>,
      );
    } else if (tok.startsWith('<br')) out.push(<br key={k} />);
    else out.push(<em key={k}>{inline(tok.slice(1, -1), resolve, k)}</em>);
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderBlocks(blocks: Block[], resolve: LinkResolver, key: string): ReactNode[] {
  return blocks.map((b, i) => {
    const k = `${key}-${i}`;
    switch (b.kind) {
      case 'heading': {
        const id = slug(b.text);
        const content = inline(b.text, resolve, k);
        if (b.level === 1)
          return (
            <h1 key={k} id={id} tabIndex={-1}>
              {content}
            </h1>
          );
        if (b.level === 2)
          return (
            <h2 key={k} id={id} tabIndex={-1}>
              {content}
            </h2>
          );
        if (b.level === 3)
          return (
            <h3 key={k} id={id} tabIndex={-1}>
              {content}
            </h3>
          );
        return (
          <h4 key={k} id={id} tabIndex={-1}>
            {content}
          </h4>
        );
      }
      case 'para':
        return <p key={k}>{inline(b.text, resolve, k)}</p>;
      case 'code':
        return (
          <pre key={k} tabIndex={0}>
            <code>{b.text}</code>
          </pre>
        );
      case 'quote':
        return <blockquote key={k}>{renderBlocks(parseBlocks(b.lines), resolve, k)}</blockquote>;
      case 'image': {
        // Only images bundled with the Studio (apps/studio/public) are shown in the app.
        const link = resolve(b.src);
        if (link.external) return null;
        const img = <img src={link.href} alt={b.alt} loading="lazy" decoding="async" />;
        const target = b.href ? resolve(b.href) : null;
        return (
          <figure key={k} className="help-figure">
            {target ? (
              <a href={target.href} target="_blank" rel="noreferrer" title="Open full size">
                {img}
              </a>
            ) : (
              img
            )}
            {b.alt && <figcaption className="dim small">{b.alt}</figcaption>}
          </figure>
        );
      }
      case 'table':
        return (
          <div className="help-table" key={k} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {b.head.map((c, j) => (
                    <th key={j} scope="col">
                      {inline(c, resolve, `${k}-h${j}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, ri) => (
                  <tr key={ri}>
                    {r.map((c, j) => (
                      <td key={j}>{inline(c, resolve, `${k}-${ri}-${j}`)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'list': {
        const items = b.items.map((it, j) => (
          <li key={j}>
            {inline(it.text, resolve, `${k}-${j}`)}
            {it.children.length > 0 && (
              <Fragment>{renderBlocks(it.children, resolve, `${k}-${j}c`)}</Fragment>
            )}
          </li>
        ));
        return b.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>;
      }
      default:
        return null;
    }
  });
}

export interface ParsedDoc {
  headings: Heading[];
  render: (resolve: LinkResolver) => ReactNode[];
}

export function parseMarkdown(source: string): ParsedDoc {
  const blocks = parseBlocks(source.replace(/\r\n?/g, '\n').split('\n'));
  const headings = blocks
    .filter((b): b is Extract<Block, { kind: 'heading' }> => b.kind === 'heading')
    .map((b) => ({ level: b.level, text: b.text.replace(/[`*]/g, ''), id: slug(b.text) }));
  return { headings, render: (resolve) => renderBlocks(blocks, resolve, 'b') };
}
