// "Did it help?": for every recommendation the user marked as done, the number it was about, before and after.
// The two weeks before the mark are compared with everything since. Other changes count too, so this is an observation,
// not proof — the page says so.
import type { AppliedMetric, AppliedRecommendation, AppliedResult } from '../shared/api.ts';
import { sessionKind } from '../shared/automation';
import { isTopTier } from './recommend-agents';
import type { Store } from './store';
import type { DayBucket, FileSummary } from './types';
import { estTokens, localDate, sumT4 } from './util';

const DAY_MS = 86_400_000;
export const BEFORE_DAYS = 14;
/** Fewer than this since the mark says nothing yet. */
export const NEED = { sessions: 5, days: 3 } as const;
/** What counts as "no change": a median startup size is steady, counts per day or per session swing by themselves. */
const SAME = { steady: 0.05, noisy: 0.2 } as const;

const RULES: Record<string, AppliedMetric> = {
  'unused-plugins': 'startup', 'unused-mcp': 'startup', 'unused-own-skills': 'startup', 'duplicate-skills': 'startup',
  'hook-context': 'startup', 'hook-event-context': 'startup', 'big-instructions': 'startup', 'big-memory': 'startup',
  'startup-skill-listing': 'startup', 'startup-total': 'startup',
  'agent-startup': 'subStartup', 'agent-model': 'topModel',
  'idle-rebuilds': 'rebuilds', 'low-cache-days': 'rebuilds', 'auto-compactions': 'compactions', 'context-full': 'compactions',
  'big-outputs': 'bigResults', 'big-results-mcp': 'bigResults', 'repeated-reads': 'rereads', 'failing-tools': 'errors',
};
const PER_DAY = new Set<AppliedMetric>(['rebuilds', 'compactions', 'bigResults', 'errors', 'topModel']);

export const metricOf = (id: string): AppliedMetric | null => RULES[id.split(':')[0].replace(/@session$/, '')] ?? null;

const startup = (s: FileSummary) => estTokens(Object.values(s.startup).reduce((n, c) => n + c, 0));
function median(list: number[]): number | null {
  if (!list.length) return null;
  const l = [...list].sort((a, b) => a - b);
  const m = l.length >> 1;
  return l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2;
}

interface Window { from: number; to: number }
interface Value { value: number | null; have: number }

function measure(files: FileSummary[], metric: AppliedMetric, targets: Set<string>, w: Window): Value {
  if (!PER_DAY.has(metric)) {
    // Per session: those that started in the window and saw their own start.
    const vals: number[] = [];
    for (const s of files) {
      if (s.firstTs < w.from || s.firstTs >= w.to) continue;
      const main = s.agentId === null;
      if (metric === 'subStartup' ? main : !main) continue;
      if (metric === 'rereads') { if (s.toolCalls) vals.push(Object.values(s.reads).reduce((n, c) => n + Math.max(0, c - 1), 0)); }
      else { const t = startup(s); if (t > 0) vals.push(t); }
    }
    // Startup sizes are compared by the middle session; re-reads are rare events, so by their average.
    return { value: metric === 'rereads' ? (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null) : median(vals), have: vals.length };
  }
  // Per active day; the day of the change itself belongs to neither side.
  const from = localDate(w.from), to = localDate(w.to);
  const days = new Set<string>();
  let a = 0, b = 0;
  for (const s of files) {
    if (metric === 'bigResults') for (const r of s.bigResults) if (r.ts >= w.from && r.ts < w.to && (!targets.size || matches(r.tool, targets))) a += r.tokens;
    const typed = metric === 'topModel' && s.agentId !== null && (!targets.size || targets.has(s.meta?.agentType ?? ''));
    for (const [d, day] of Object.entries(s.days) as [string, DayBucket][]) {
      if (d < from || d > to || !day.turns) continue;
      if (metric === 'topModel') {
        if (!typed) continue;
        for (const [m, u] of Object.entries(day.models)) { const t = sumT4(u.t); b += t; if (isTopTier(m)) a += t; }
      } else if (metric === 'rebuilds') a += day.rebuilds?.write ?? 0;
      else if (metric === 'compactions') a += day.autoCompactions;
      else if (metric === 'errors') for (const [name, t] of Object.entries(day.tools)) if (!targets.size || targets.has(name)) { a += t.err ?? 0; b += t.calls; }
      days.add(d);
    }
  }
  if (!days.size) return { value: null, have: 0 };
  return { value: metric === 'topModel' || metric === 'errors' ? (b ? a / b : null) : a / days.size, have: days.size };
}

const matches = (tool: string, targets: Set<string>) => targets.has(tool) || [...targets].some((t) => tool.startsWith(`mcp__${t}__`));

export function appliedResults(store: Store, applied: AppliedRecommendation[], now = Date.now()): AppliedResult[] {
  if (!applied.length) return [];
  const earliest = Math.min(...applied.map((a) => a.at)) - BEFORE_DAYS * DAY_MS;
  const files: FileSummary[] = [];
  const automated = new Set<string>();
  for (const s of store.files.values()) {
    if (s.lastTs < earliest) continue;
    if (s.agentId === null && sessionKind({ entrypoint: s.entrypoint, promptOrigin: s.promptOrigin }) === 'automated') automated.add(s.sessionId);
    files.push(s);
  }
  // Scripts start hundreds of small sessions some days and none on others: they would drown the comparison.
  const mine = files.filter((s) => !automated.has(s.sessionId));
  return applied.map((r): AppliedResult => {
    const metric = metricOf(r.id);
    const base = { id: r.id, title: r.title, at: r.at, metric };
    if (!metric) return { ...base, status: 'unmeasured', before: null, after: null, have: 0, need: 0 };
    const targets = new Set(metric === 'topModel' || metric === 'errors' || metric === 'bigResults' ? r.targets ?? [] : []);
    const daily = PER_DAY.has(metric);
    const start = new Date(r.at);
    const midnight = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    const before = measure(mine, metric, targets, { from: r.at - BEFORE_DAYS * DAY_MS, to: daily ? midnight - 1 : r.at });
    const after = measure(mine, metric, targets, { from: daily ? midnight + DAY_MS + 7_200_000 : r.at, to: now + 1 });
    const need = daily ? NEED.days : NEED.sessions;
    const out = { ...base, before: before.value, after: after.value, have: after.have, need };
    if (before.value === null || !before.have) return { ...out, status: 'unmeasured' };
    if (after.have < need || after.value === null) return { ...out, status: 'collecting' };
    const change = before.value ? (after.value - before.value) / before.value : after.value ? 1 : 0;
    return { ...out, status: Math.abs(change) < (metric === 'startup' || metric === 'subStartup' ? SAME.steady : SAME.noisy) ? 'same' : change < 0 ? 'better' : 'worse' };
  });
}
