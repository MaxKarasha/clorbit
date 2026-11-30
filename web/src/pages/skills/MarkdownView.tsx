// Renders the safe Markdown tree of markdown.ts as React elements (no innerHTML anywhere).
import { useMemo, type ReactNode } from 'react';
import { renderMarkdown, type MdInline } from './markdown';

function Inline({ xs }: { xs: MdInline[] }): ReactNode {
  return xs.map((x, i) => {
    switch (x.t) {
      case 'text': return x.v;
      case 'code': return <code key={i}>{x.v}</code>;
      case 'b': return <strong key={i}><Inline xs={x.kids} /></strong>;
      case 'i': return <em key={i}><Inline xs={x.kids} /></em>;
      case 'a': return <a key={i} href={x.href} target="_blank" rel="noreferrer noopener"><Inline xs={x.kids} /></a>;
    }
  });
}

export default function Markdown({ text }: { text: string }) {
  const nodes = useMemo(() => renderMarkdown(text), [text]);
  return (
    <div className="md">
      {nodes.map((n, i) => {
        switch (n.t) {
          case 'h': {
            const H = `h${Math.min(6, n.level + 1)}` as 'h2';
            return <H key={i}><Inline xs={n.kids} /></H>;
          }
          case 'p': return <p key={i}><Inline xs={n.kids} /></p>;
          case 'quote': return <blockquote key={i}><Inline xs={n.kids} /></blockquote>;
          case 'ul': return <ul key={i}>{n.items.map((it, j) => <li key={j}><Inline xs={it} /></li>)}</ul>;
          case 'ol': return <ol key={i}>{n.items.map((it, j) => <li key={j}><Inline xs={it} /></li>)}</ol>;
          case 'code': return <pre key={i} className="md__code" data-lang={n.lang || undefined}><code>{n.text}</code></pre>;
          case 'hr': return <hr key={i} />;
          case 'table':
            return (
              <div key={i} className="md__table">
                <table>
                  <thead><tr>{n.rows[0].map((c, j) => <th key={j}><Inline xs={c} /></th>)}</tr></thead>
                  <tbody>{n.rows.slice(1).map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}><Inline xs={c} /></td>)}</tr>)}</tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
