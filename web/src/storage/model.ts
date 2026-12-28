// What is worth suggesting when Clorbit's data has grown (pure).
import type { StorageReport } from '@shared/api';

export type Suggestion =
  | { kind: 'history'; months: number; sessions: number; frees: number }
  | { kind: 'events'; days: number; frees: number }
  | { kind: 'search'; frees: number };

const MB = 1024 * 1024;
const WORTH = 5 * MB;

/** At most one step per part, the biggest first. For history: the longest period kept that still frees something real. */
export function suggestions(r: StorageReport): Suggestion[] {
  const out: Suggestion[] = [];
  const old = [...r.older].sort((a, b) => b.months - a.months).find((o) => o.sessions > 0 && o.frees >= WORTH);
  if (old) out.push({ kind: 'history', months: old.months, sessions: old.sessions, frees: old.frees });
  const shorter = [...r.tools].sort((a, b) => b.days - a.days).find((x) => x.days < r.toolDays && x.frees >= WORTH);
  if (shorter) out.push({ kind: 'events', days: shorter.days, frees: shorter.frees });
  if (r.search.bytes >= WORTH) out.push({ kind: 'search', frees: r.search.bytes });
  return out.sort((a, b) => b.frees - a.frees);
}
