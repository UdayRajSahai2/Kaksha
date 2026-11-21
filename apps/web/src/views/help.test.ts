/** The Help page (spec WEB-14): every in-app link in docs/help.md goes to a route that exists. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Inline, parseMarkdown } from '../lib/markdown.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

function links(nodes: readonly Inline[]): string[] {
  return nodes.flatMap((n) =>
    n.kind === 'link' ? [n.href, ...links(n.children)] : n.kind === 'strong' ? links(n.children) : [],
  );
}

describe('docs/help.md', () => {
  it('links only to routes the app has', () => {
    const routes = new Set([...read('../main.tsx').matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]));
    const blocks = parseMarkdown(read('../../../../docs/help.md'));
    const inApp = blocks
      .flatMap((b) =>
        b.kind === 'paragraph'
          ? links(b.content)
          : b.kind === 'list'
            ? b.items.flatMap(function walk(i): string[] {
                return [...links(i.content), ...i.children.flatMap(walk)];
              })
            : [],
      )
      .filter((href) => href.startsWith('/'));
    expect(inApp.length).toBeGreaterThan(0);
    for (const href of inApp) expect(routes, href).toContain(href);
  });
});
