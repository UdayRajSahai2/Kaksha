/**
 * A small Markdown reader for the Known limits and Data sources pages (spec LIM-01, LIM-02),
 * which render docs/known-limits.md and docs/data-sources.md so the app and the repository
 * can never disagree. It covers the subset those files use: headings, paragraphs, bulleted
 * lists nested by two spaces, pipe tables, horizontal rules, and inline bold, code and links.
 * It returns a tree, not HTML: the page builds React elements from it, so nothing is ever
 * injected as raw markup.
 */

export type Inline =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'strong'; readonly children: readonly Inline[] }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'link'; readonly href: string; readonly children: readonly Inline[] };

export type ListItem = { readonly content: readonly Inline[]; readonly children: readonly ListItem[] };

export type Block =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3; readonly content: readonly Inline[] }
  | { readonly kind: 'paragraph'; readonly content: readonly Inline[] }
  | { readonly kind: 'list'; readonly items: readonly ListItem[] }
  | {
      readonly kind: 'table';
      readonly head: readonly (readonly Inline[])[];
      readonly rows: readonly (readonly Inline[][])[];
    }
  | { readonly kind: 'rule' };

const INLINE = /(\*\*(.+?)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))/;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let rest = text;
  while (rest.length > 0) {
    const m = INLINE.exec(rest);
    if (m === null) {
      out.push({ kind: 'text', text: rest });
      break;
    }
    if (m.index > 0) out.push({ kind: 'text', text: rest.slice(0, m.index) });
    if (m[2] !== undefined) out.push({ kind: 'strong', children: parseInline(m[2]) });
    else if (m[4] !== undefined) out.push({ kind: 'code', text: m[4] });
    else if (m[6] !== undefined && m[7] !== undefined)
      out.push({ kind: 'link', href: m[7], children: parseInline(m[6]) });
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => parseInline(c.trim()));

function parseList(lines: readonly string[], indent: number): ListItem[] {
  const items: { content: Inline[]; childLines: string[] }[] = [];
  for (const line of lines) {
    const own = new RegExp(`^ {${indent}}- (.*)$`).exec(line);
    if (own?.[1] !== undefined) items.push({ content: parseInline(own[1]), childLines: [] });
    else items.at(-1)?.childLines.push(line);
  }
  return items.map((i) => ({ content: i.content, children: parseList(i.childLines, indent + 2) }));
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      i++;
      continue;
    }
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      blocks.push({
        kind: 'heading',
        level: heading[1].length as 1 | 2 | 3,
        content: parseInline(heading[2]),
      });
      i++;
    } else if (/^-{3,}\s*$/.test(line)) {
      blocks.push({ kind: 'rule' });
      i++;
    } else if (line.startsWith('- ')) {
      const listLines: string[] = [];
      while (i < lines.length && /^( *)- |^ {2,}\S/.test(lines[i] ?? '')) listLines.push(lines[i++] ?? '');
      blocks.push({ kind: 'list', items: parseList(listLines, 0) });
    } else if (line.startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').startsWith('|')) tableLines.push(lines[i++] ?? '');
      const [head = '', , ...body] = tableLines;
      blocks.push({ kind: 'table', head: cells(head), rows: body.map(cells) });
    } else {
      const para: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim() !== '' && !/^(#|- |\||-{3,})/.test(lines[i] ?? '')) {
        para.push((lines[i++] ?? '').trim());
      }
      blocks.push({ kind: 'paragraph', content: parseInline(para.join(' ')) });
    }
  }
  return blocks;
}
