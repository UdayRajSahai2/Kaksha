/**
 * Known limits and Data sources in the app (spec LIM-01, LIM-02), rendered from the
 * repository's docs/known-limits.md and docs/data-sources.md at build time, so the two can
 * never disagree. Relative links point at the files on GitHub.
 */
import type { ReactNode } from 'react';
import dataSources from '../../../../docs/data-sources.md?raw';
import knownLimits from '../../../../docs/known-limits.md?raw';
import { type Block, type Inline, type ListItem, parseMarkdown } from '../lib/markdown.ts';

const REPO_DOCS = 'https://github.com/UdayRajSahai2/Kaksha/blob/main/docs/';
const DOCS = { limits: knownLimits, sources: dataSources } as const;

function href(target: string): string {
  if (/^https?:\/\//.test(target)) return target;
  return new URL(target, REPO_DOCS).toString();
}

function inline(nodes: readonly Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${n.kind}-${i}`;
    switch (n.kind) {
      case 'text':
        return n.text;
      case 'strong':
        return <strong key={key}>{inline(n.children)}</strong>;
      case 'code':
        return <code key={key}>{n.text}</code>;
      case 'link':
        return (
          <a key={key} href={href(n.href)} target="_blank" rel="noopener noreferrer">
            {inline(n.children)}
          </a>
        );
      default:
        return null;
    }
  });
}

function list(items: readonly ListItem[]): ReactNode {
  return (
    <ul>
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a static document; items never reorder.
        <li key={i}>
          {inline(item.content)}
          {item.children.length > 0 ? list(item.children) : null}
        </li>
      ))}
    </ul>
  );
}

function block(b: Block, i: number): ReactNode {
  switch (b.kind) {
    case 'heading':
      // The page title is the h1; the file's own headings step down one level.
      return b.level === 1 ? null : b.level === 2 ? (
        <h2 key={i}>{inline(b.content)}</h2>
      ) : (
        <h3 key={i}>{inline(b.content)}</h3>
      );
    case 'paragraph':
      return <p key={i}>{inline(b.content)}</p>;
    case 'list':
      return <div key={i}>{list(b.items)}</div>;
    case 'table':
      return (
        <div key={i} className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {b.head.map((c, j) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a static document.
                  <th key={j} scope="col">
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a static document.
                <tr key={r}>
                  {row.map((c, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a static document.
                    <td key={j}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'rule':
      return <hr key={i} />;
    default:
      return null;
  }
}

export function DocPage({ doc, title }: { readonly doc: keyof typeof DOCS; readonly title: string }) {
  const blocks = parseMarkdown(DOCS[doc]);
  return (
    <main className="container main doc-page">
      <h1 className="page-title">{title}</h1>
      <article className="prose">{blocks.map(block)}</article>
      <footer className="footer">
        <div className="footer__inner">
          <p>
            The same text as{' '}
            <a
              href={href(doc === 'limits' ? 'known-limits.md' : 'data-sources.md')}
              target="_blank"
              rel="noopener noreferrer"
            >
              docs/{doc === 'limits' ? 'known-limits.md' : 'data-sources.md'}
            </a>{' '}
            in the repository, built into the app.
          </p>
        </div>
      </footer>
    </main>
  );
}
