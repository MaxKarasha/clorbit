// GET /api/since?ts= — what happened while you were not looking at Clorbit. Computed from the summaries in memory, once
// per return to the page.
import type { LiveSnapshot, SinceReport, SinceSession } from '../shared/api.ts';
import type { Store } from './store';
import type { FileSummary } from './types';
import { tokensSince } from './live';
import { sessionTitle } from './titles';
import { projectOf, sumT4, zeroT4 } from './util';

const MAX_SESSIONS = 8;
/** A longer absence is not a "what did I miss" any more. */
export const SINCE_MAX_MS = 14 * 86_400_000;

export function sinceReport(store: Store, live: LiveSnapshot, since: number, kindOf: (id: string, main: FileSummary | null) => 'interactive' | 'automated', now = Date.now()): SinceReport {
  const from = Math.min(now, Math.max(now - SINCE_MAX_MS, since));
  const by = new Map<string, FileSummary[]>();
  for (const f of store.files.values()) {
    if (f.lastTs < from) continue;
    const l = by.get(f.sessionId);
    if (l) l.push(f); else by.set(f.sessionId, [f]);
  }
  const status = new Map(live.sessions.map((s) => [s.sessionId, s.status]));
  const out: SinceReport = { since: from, now, sessions: [], sessionsTotal: 0, tokens: 0, automated: { sessions: 0, tokens: 0 } };
  const list: SinceSession[] = [];
  for (const [id, files] of by) {
    const t = zeroT4();
    for (const f of files) tokensSince(f, from, t);
    const tokens = sumT4(t);
    const main = store.mainOf(id);
    if (kindOf(id, main) === 'automated') { out.automated.sessions++; out.automated.tokens += tokens; continue; }
    out.tokens += tokens;
    const any = main ?? files[0];
    list.push({
      sessionId: id, title: sessionTitle(main), project: projectOf(any.cwd, any.projectDir), status: status.get(id) ?? 'stopped', tokens,
      subagents: files.filter((f) => f.agentId !== null && f.firstTs >= from).length,
      lastActivity: Math.max(...files.map((f) => f.lastTs)),
    });
  }
  list.sort((a, b) => b.tokens - a.tokens || b.lastActivity - a.lastActivity);
  out.sessionsTotal = list.length;
  out.sessions = list.slice(0, MAX_SESSIONS);
  return out;
}
