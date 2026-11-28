/**
 * The Help section: the repository's guides (docs/*.md), bundled and rendered in the app, with a
 * table of contents and search. Routes are hashes, so sections can be linked and the browser's
 * Back button works: #help, #help/guide, #help/guide/step-5-images.
 */
import { useEffect, useMemo, useState } from 'react';
import formatsMd from '../../../../docs/formats.md?raw';
import guideMd from '../../../../docs/guide.md?raw';
import mcpMd from '../../../../docs/mcp.md?raw';
import pipelineMd from '../../../../docs/pipeline.md?raw';
import writingMd from '../../../../docs/writing.md?raw';
import { type LinkResolver, parseMarkdown, slug } from './markdown.tsx';

const REPO = 'https://github.com/CSKishan/hindsight/blob/main/';

export const DOCS = [
  {
    id: 'guide',
    file: 'guide.md',
    title: 'Using the Studio',
    blurb: 'Every step, control and shortcut',
    source: guideMd,
  },
  {
    id: 'writing',
    file: 'writing.md',
    title: 'Writing scripts and scenes',
    blurb: 'Beats, acts, scenes, image styles, Krea 2',
    source: writingMd,
  },
  {
    id: 'mcp',
    file: 'mcp.md',
    title: 'Making videos with Claude',
    blurb: 'The MCP server: setup, tools, examples',
    source: mcpMd,
  },
  {
    id: 'pipeline',
    file: 'pipeline.md',
    title: 'From script to video',
    blurb: 'Voice, timing and image tools',
    source: pipelineMd,
  },
  {
    id: 'formats',
    file: 'formats.md',
    title: 'File formats',
    blurb: 'Every file Hindsight reads and writes',
    source: formatsMd,
  },
] as const;

export type DocId = (typeof DOCS)[number]['id'];

export interface HelpRoute {
  doc: DocId;
  anchor: string | null;
}

/** `#help/<doc>/<anchor>` → route; anything else → null (the Studio). */
export function parseHelpHash(hash: string): HelpRoute | null {
  const m = hash.match(/^#help(?:\/([\w-]+))?(?:\/([^?#]+))?$/);
  if (!m) return null;
  const doc = (DOCS.find((d) => d.id === m[1])?.id ?? 'guide') as DocId;
  return { doc, anchor: m[2] ? decodeURIComponent(m[2]) : null };
}

export const helpHref = (doc: DocId = 'guide', anchor?: string) =>
  `#help/${doc}${anchor ? `/${encodeURIComponent(anchor)}` : ''}`;

const parsed = Object.fromEntries(DOCS.map((d) => [d.id, parseMarkdown(d.source)])) as Record<
  DocId,
  ReturnType<typeof parseMarkdown>
>;

function resolver(current: DocId): LinkResolver {
  return (href) => {
    if (/^https?:/i.test(href)) return { href, external: true };
    // Files the Studio itself serves (e.g. the image-style samples).
    const asset = href.match(/(?:^|\/)apps\/studio\/public\/(.+)$/);
    if (asset) return { href: `${import.meta.env.BASE_URL}${asset[1]}`, external: false };
    if (href.startsWith('#')) return { href: helpHref(current, href.slice(1)), external: false };
    const m = href.match(/(?:^|\/)([\w-]+)\.md(?:#(.+))?$/);
    const doc = m && DOCS.find((d) => d.file === `${m[1]}.md`);
    if (doc) return { href: helpHref(doc.id, m?.[2]), external: false };
    // Anything else in the repo (CHANGELOG.md, scripts…) opens on GitHub.
    return { href: REPO + href.replace(/^(\.\.\/)+/, '').replace(/^\.\//, ''), external: true };
  };
}

/** Search: headings and the paragraph text under them, across every guide. */
const sections = DOCS.flatMap((d) => {
  const out: Array<{ doc: DocId; docTitle: string; id: string; title: string; body: string }> = [];
  let cur: (typeof out)[number] | null = null;
  for (const line of d.source.split('\n')) {
    const h = line.match(/^(#{2,3})\s+(.*)$/);
    if (h) {
      cur = {
        doc: d.id,
        docTitle: d.title,
        id: slug(h[2] as string),
        title: (h[2] as string).replace(/[`*]/g, ''),
        body: '',
      };
      out.push(cur);
    } else if (cur) cur.body += ` ${line}`;
  }
  return out;
});

export function HelpPage({ route }: { route: HelpRoute }) {
  const doc = DOCS.find((d) => d.id === route.doc) ?? DOCS[0];
  const page = parsed[doc.id];
  const [query, setQuery] = useState('');
  const content = useMemo(() => page.render(resolver(doc.id)), [page, doc.id]);
  const toc = page.headings.filter((h) => h.level === 2 || h.level === 3);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const words = q.split(/\s+/);
    return sections
      .map((s) => {
        const title = s.title.toLowerCase();
        const body = s.body.toLowerCase();
        if (!words.every((w) => title.includes(w) || body.includes(w))) return null;
        return { s, score: words.filter((w) => title.includes(w)).length };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.s);
  }, [query]);

  // Scroll to the anchor (or the top) when the route changes.
  useEffect(() => {
    const el = route.anchor ? document.getElementById(route.anchor) : null;
    if (el) {
      el.scrollIntoView({ block: 'start' });
      el.focus({ preventScroll: true });
    } else window.scrollTo({ top: 0 });
  }, [route.doc, route.anchor]);

  return (
    <div className="help-page">
      <nav className="help-nav card" aria-label="Help">
        <a className="btn small-btn back" href="#">
          ← Back to the Studio
        </a>
        <label className="help-search">
          <span className="visually-hidden">Search the help</span>
          <input
            type="search"
            placeholder="Search the help…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {query.trim().length >= 2 && (
          <div className="help-results" role="region" aria-label="Search results">
            {results.length ? (
              <ul>
                {results.map((r) => (
                  <li key={`${r.doc}-${r.id}`}>
                    <a href={helpHref(r.doc, r.id)} onClick={() => setQuery('')}>
                      {r.title}
                    </a>
                    <span className="dim small"> · {r.docTitle}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dim small">Nothing matches “{query.trim()}”.</p>
            )}
          </div>
        )}
        <ul className="help-docs">
          {DOCS.map((d) => (
            <li key={d.id}>
              <a href={helpHref(d.id)} aria-current={d.id === doc.id ? 'page' : undefined}>
                <b>{d.title}</b>
                <span className="dim small">{d.blurb}</span>
              </a>
            </li>
          ))}
        </ul>
        <h2 className="help-toc-title">On this page</h2>
        <ul className="help-toc">
          {toc.map((h) => (
            <li key={h.id} className={h.level === 3 ? 'sub' : undefined}>
              <a
                href={helpHref(doc.id, h.id)}
                aria-current={route.anchor === h.id ? 'location' : undefined}
              >
                {h.text}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <article className="help-article card" aria-label={doc.title}>
        {content}
        <p className="dim small help-source">
          This page is{' '}
          <a href={REPO + 'docs/' + doc.file} target="_blank" rel="noreferrer">
            docs/{doc.file}
          </a>{' '}
          in the Hindsight repository.
        </p>
      </article>
    </div>
  );
}
