import { describe, expect, it } from 'vitest';
import knownLimits from '../../../../docs/known-limits.md?raw';
import { parseInline, parseMarkdown } from './markdown.ts';

describe('parseInline', () => {
  it('reads bold, code and links, and leaves the rest as text', () => {
    expect(parseInline('a **b** `c` [d](https://e.org/f) g')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'strong', children: [{ kind: 'text', text: 'b' }] },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'c' },
      { kind: 'text', text: ' ' },
      { kind: 'link', href: 'https://e.org/f', children: [{ kind: 'text', text: 'd' }] },
      { kind: 'text', text: ' g' },
    ]);
  });
});

describe('parseMarkdown', () => {
  it('reads headings, nested lists, tables and rules', () => {
    const blocks = parseMarkdown(
      [
        '# T',
        '',
        'One',
        'two.',
        '',
        '- a',
        '  - b',
        '- c',
        '',
        '| x | y |',
        '| --- | --- |',
        '| 1 | **2** |',
        '',
        '---',
      ].join('\n'),
    );
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'list', 'table', 'rule']);
    expect(blocks[1]).toEqual({ kind: 'paragraph', content: [{ kind: 'text', text: 'One two.' }] });
    const list = blocks[2];
    if (list?.kind !== 'list') throw new Error('no list');
    expect(list.items).toHaveLength(2);
    expect(list.items[0]?.children[0]?.content).toEqual([{ kind: 'text', text: 'b' }]);
    const table = blocks[3];
    if (table?.kind !== 'table') throw new Error('no table');
    expect(table.rows[0]?.[1]).toEqual([{ kind: 'strong', children: [{ kind: 'text', text: '2' }] }]);
  });

  it('reads the real Known limits file with every section and no stray markup', () => {
    const blocks = parseMarkdown(knownLimits);
    const headings = blocks.filter((b) => b.kind === 'heading').length;
    expect(headings).toBe((knownLimits.match(/^#{1,3} /gm) ?? []).length);
    expect(JSON.stringify(blocks)).not.toContain('**');
  });
});
