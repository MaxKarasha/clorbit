// Demo data of the ⌘K palette: the demo sessions' titles, plus invented things said in them.
import type { Range, SearchReport, SearchSession, SearchTextReport, SessionSummary, SinceReport } from '@shared/api';
import { mockSessions } from './fixtures';
import { mockSkills } from './skills';

const SAID = [
  'The redirect loop came from the auth middleware: it checked the cookie before the refresh.',
  'Run pnpm db:migrate against staging first, then compare the row counts.',
  'I moved the retry logic into one helper and covered the timeout case with a test.',
  'The webhook is signed now; an invalid signature returns 401 and is logged.',
];

const card = (s: SessionSummary): SearchSession => ({ sessionId: s.sessionId, title: s.title, project: s.project, cwd: s.cwd, startedAt: s.startedAt, lastTs: s.endedAt, resumable: true });
const wordsOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);

export function mockSearch(q: string, range: Range): SearchReport {
  const words = wordsOf(q);
  const found = mockSessions(range).filter((s) => words.every((w) => `${s.title ?? ''} ${s.project} ${s.sessionId}`.toLowerCase().includes(w)));
  return {
    sessions: found.slice(0, 12).map(card), sessionsTotal: found.length,
    skills: words.length ? mockSkills(range).skills.filter((k) => words.every((w) => k.qualified.toLowerCase().includes(w))).slice(0, 6).map((k) => ({ id: k.id, name: k.qualified, group: k.source.label })) : [],
  };
}

export function mockSearchText(q: string, range: Range): SearchTextReport {
  const words = wordsOf(q);
  const sessions = mockSessions(range);
  const hits = SAID.flatMap((text, i) => {
    const s = sessions[i * 3 + 1];
    if (!s || !words.length || !words.every((w) => text.toLowerCase().includes(w))) return [];
    const at = text.toLowerCase().indexOf(words[0]);
    const snippet = `${text.slice(0, at)}\u0001${text.slice(at, at + words[0].length)}\u0002${text.slice(at + words[0].length)}`;
    return [{ sessionId: s.sessionId, ts: s.endedAt, role: 'assistant' as const, agentId: null, count: 1 + (i % 3), snippet, session: card(s) }];
  });
  return { hits, indexing: null };
}

export function mockSince(ts: number, range: Range): SinceReport {
  const list = mockSessions(range).slice(0, 5);
  return {
    since: ts, now: Date.now(), sessionsTotal: list.length, tokens: list.reduce((n, s) => n + s.total, 0), automated: { sessions: 14, tokens: 3_200_000 },
    sessions: list.map((s, i) => ({ sessionId: s.sessionId, title: s.title, project: s.project, status: i ? 'stopped' : 'idle', tokens: s.total, subagents: s.subagents, lastActivity: s.endedAt })),
  };
}
