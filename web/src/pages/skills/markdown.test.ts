import { describe, expect, it } from 'vitest';
import { renderMarkdown, type MdInline, type MdNode } from './markdown';

const inlines = (nodes: MdNode[]): MdInline[] => {
  const out: MdInline[] = [];
  const walk = (xs: MdInline[]) => { for (const x of xs) { out.push(x); if ('kids' in x) walk(x.kids); } };
  for (const n of nodes) {
    if (n.t === 'h' || n.t === 'p' || n.t === 'quote') walk(n.kids);
    if (n.t === 'ul' || n.t === 'ol') n.items.forEach(walk);
    if (n.t === 'table') n.rows.forEach((r) => r.forEach(walk));
  }
  return out;
};

describe('renderMarkdown', () => {
  it('raw HTML stays text', () => {
    expect(renderMarkdown('<script>alert(1)</script>')).toEqual([{ t: 'p', kids: [{ t: 'text', v: '<script>alert(1)</script>' }] }]);
  });
  it('a fenced block keeps its language and text', () => {
    expect(renderMarkdown('```js\nconst a = 1;\n```')).toEqual([{ t: 'code', lang: 'js', text: 'const a = 1;' }]);
  });
  it('only http(s) links become links', () => {
    const xs = inlines(renderMarkdown('[x](javascript:alert(1)) and [y](https://example.com)'));
    const links = xs.filter((x) => x.t === 'a');
    expect(links).toEqual([{ t: 'a', href: 'https://example.com', kids: [{ t: 'text', v: 'y' }] }]);
    expect(xs.some((x) => x.t === 'text' && x.v.includes('x'))).toBe(true);
  });
  it('strips the frontmatter and parses headings, lists, inline code, bold and tables', () => {
    const md = '---\nname: a\ndescription: b\n---\n# Title\n\n- one `code`\n- **two**\n\n1. first\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
    const nodes = renderMarkdown(md);
    expect(nodes.map((n) => n.t)).toEqual(['h', 'ul', 'ol', 'table']);
    expect(nodes[0]).toEqual({ t: 'h', level: 1, kids: [{ t: 'text', v: 'Title' }] });
    expect(nodes[1]).toEqual({ t: 'ul', items: [[{ t: 'text', v: 'one ' }, { t: 'code', v: 'code' }], [{ t: 'b', kids: [{ t: 'text', v: 'two' }] }]] });
    expect(nodes[3]).toEqual({ t: 'table', rows: [[[{ t: 'text', v: 'a' }], [{ t: 'text', v: 'b' }]], [[{ t: 'text', v: '1' }], [{ t: 'text', v: '2' }]]] });
  });
});
