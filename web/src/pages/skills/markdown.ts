// A small, safe Markdown reader for skill instructions: headings, paragraphs, lists, quotes, fenced code, simple
// tables, inline code, bold, italic and http(s) links. Raw HTML is never interpreted: it stays text.

export type MdInline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'b'; kids: MdInline[] }
  | { t: 'i'; kids: MdInline[] }
  | { t: 'a'; href: string; kids: MdInline[] };

export type MdNode =
  | { t: 'h'; level: number; kids: MdInline[] }
  | { t: 'p'; kids: MdInline[] }
  | { t: 'quote'; kids: MdInline[] }
  | { t: 'ul' | 'ol'; items: MdInline[][] }
  | { t: 'code'; lang: string; text: string }
  | { t: 'table'; rows: MdInline[][][] }
  | { t: 'hr' };

/** Text after a leading `---` … `---` frontmatter block. */
export function stripFrontmatter(md: string): string {
  const t = md.replace(/\r\n?/g, '\n');
  const m = /^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/.exec(t);
  return m ? t.slice(m[0].length) : t;
}

function pushText(out: MdInline[], v: string) {
  if (!v) return;
  const last = out[out.length - 1];
  if (last?.t === 'text') last.v += v;
  else out.push({ t: 'text', v });
}

export function parseInline(s: string): MdInline[] {
  const out: MdInline[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '`') {
      const j = s.indexOf('`', i + 1);
      if (j > i) { out.push({ t: 'code', v: s.slice(i + 1, j) }); i = j + 1; continue; }
    }
    if ((c === '*' || c === '_') && s[i + 1] === c) {
      const j = s.indexOf(c + c, i + 2);
      if (j > i + 2) { out.push({ t: 'b', kids: parseInline(s.slice(i + 2, j)) }); i = j + 2; continue; }
    }
    if ((c === '*' || c === '_') && s[i + 1] && s[i + 1] !== ' ' && (c === '*' || i === 0 || /\W/.test(s[i - 1]))) {
      const j = s.indexOf(c, i + 1);
      if (j > i + 1 && s[j - 1] !== ' ' && (c === '*' || j + 1 >= s.length || /\W/.test(s[j + 1]))) {
        out.push({ t: 'i', kids: parseInline(s.slice(i + 1, j)) });
        i = j + 1;
        continue;
      }
    }
    if (c === '[') {
      const m = /^\[([^\]]*)\]\(([^)\s]*(?:\([^)\s]*\))?[^)\s]*)\)/.exec(s.slice(i));
      if (m) {
        const kids = parseInline(m[1]);
        if (/^https?:\/\//i.test(m[2])) out.push({ t: 'a', href: m[2], kids });
        else for (const k of kids) k.t === 'text' ? pushText(out, k.v) : out.push(k);
        i += m[0].length;
        continue;
      }
    }
    pushText(out, c);
    i++;
  }
  return out;
}

const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => parseInline(c.trim()));

export function renderMarkdown(md: string): MdNode[] {
  const lines = stripFrontmatter(md).split('\n');
  const out: MdNode[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ t: 'p', kids: parseInline(para.join(' ')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(ln);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      out.push({ t: 'code', lang: fence[2] ?? '', text: body.join('\n') });
      continue;
    }
    if (!ln.trim()) { flush(); continue; }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(ln);
    if (h) { flush(); out.push({ t: 'h', level: h[1].length, kids: parseInline(h[2]) }); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(ln)) { flush(); out.push({ t: 'hr' }); continue; }
    if (/^\s*\|.*\|\s*$/.test(ln) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const rows = [cells(ln)];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      i--;
      out.push({ t: 'table', rows });
      continue;
    }
    const li = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(ln);
    if (li) {
      flush();
      const kind = li[1] ? 'ul' : 'ol';
      const items: MdInline[][] = [];
      let cur = li[3];
      for (i++; i < lines.length; i++) {
        const n = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(lines[i]);
        if (n && (n[1] ? 'ul' : 'ol') === kind) { items.push(parseInline(cur)); cur = n[3]; continue; }
        if (n || !lines[i].trim() || !/^\s+/.test(lines[i])) break;
        cur += ' ' + lines[i].trim();
      }
      items.push(parseInline(cur));
      i--;
      out.push({ t: kind, items });
      continue;
    }
    const q = /^\s*>\s?(.*)$/.exec(ln);
    if (q) {
      flush();
      const body = [q[1]];
      while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1])) body.push(lines[++i].replace(/^\s*>\s?/, ''));
      out.push({ t: 'quote', kids: parseInline(body.join(' ')) });
      continue;
    }
    para.push(ln.trim());
  }
  flush();
  return out;
}
