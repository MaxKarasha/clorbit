// What the palette lists for the words typed so far (pure; the component only draws it).
import type { SearchReport, SearchSession, SearchTextReport } from '@shared/api';

export type Item =
  | { kind: 'page'; id: string; label: string; path: string }
  | { kind: 'session'; id: string; s: SearchSession; snippet?: string; count?: number; ts: number }
  | { kind: 'queue'; id: 'queue'; label: string }
  | { kind: 'skill'; id: string; label: string; group: string; skill: string };

export interface Group { id: 'pages' | 'recent' | 'sessions' | 'skills' | 'text'; items: Item[] }

const session = (prefix: string, s: SearchSession): Item => ({ kind: 'session', id: `${prefix}:${s.sessionId}`, s, ts: s.lastTs });

export function buildGroups(q: string, pages: { label: string; path: string }[], queueLabel: string, meta: SearchReport | null, text: SearchTextReport | null): Group[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const pageItems: Item[] = pages
    .filter((p) => words.every((w) => p.label.toLowerCase().includes(w)))
    .map((p) => ({ kind: 'page', id: `page:${p.path}`, ...p }));
  if (words.every((w) => queueLabel.toLowerCase().includes(w))) pageItems.unshift({ kind: 'queue', id: 'queue', label: queueLabel });
  const sessions = (meta?.sessions ?? []).map((s) => session('s', s));
  if (!words.length) return [{ id: 'recent' as const, items: sessions }, { id: 'pages' as const, items: pageItems }].filter((g) => g.items.length);
  return [
    { id: 'pages' as const, items: pageItems },
    { id: 'sessions' as const, items: sessions },
    { id: 'skills' as const, items: (meta?.skills ?? []).map((k): Item => ({ kind: 'skill', id: `k:${k.id}`, label: k.name, group: k.group, skill: k.id })) },
    { id: 'text' as const, items: (text?.hits ?? []).map((h): Item => ({ kind: 'session', id: `t:${h.sessionId}`, s: h.session, snippet: h.snippet, count: h.count, ts: h.ts })) },
  ].filter((g) => g.items.length);
}

/** Splits a snippet at its U+0001 / U+0002 marks: odd parts are matches. */
export const snippetParts = (s: string): string[] => s.split(/[\u0001\u0002]/);
