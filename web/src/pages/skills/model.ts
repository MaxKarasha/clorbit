// Pure helpers of the Skills page: group colours, filtering and sorting, short paths, the open action.
import type { SkillOpenResult, SkillRow, SkillsReport } from '@shared/api';
import { BRANCH } from '../../lib/colors';

export type SrcFilter = 'all' | 'own' | 'plugins' | 'projects';
export type SortKey = 'uses' | 'name' | 'last' | 'size';
export const SRC_FILTERS: SrcFilter[] = ['all', 'own', 'plugins', 'projects'];
export const SORT_KEYS: SortKey[] = ['uses', 'name', 'last', 'size'];

/** Group colours from the branch palette (never orange: orange means "waiting for you"). Own and claude.ai are fixed. */
export function groupColors(groups: string[]): Map<string, string> {
  const rest = [1, 2, 4, 5, 6, 7, 3].map((i) => BRANCH[i]);
  const m = new Map<string, string>([['own', BRANCH[0]], ['synced', BRANCH[3]]]);
  const others = [...new Set(groups)].filter((g) => !m.has(g)).sort((a, b) => (a.startsWith('plugin:') === b.startsWith('plugin:') ? a.localeCompare(b) : a.startsWith('plugin:') ? -1 : 1));
  others.forEach((g, i) => m.set(g, rest[i % rest.length]));
  return m;
}

export function matchesSrc(s: SkillRow, f: SrcFilter): boolean {
  if (f === 'own') return s.source.kind === 'own';
  if (f === 'plugins') return s.source.kind === 'plugin' || s.source.kind === 'synced';
  if (f === 'projects') return s.source.kind === 'project';
  return true;
}

export function filterSkills(list: SkillRow[], src: SrcFilter, q: string, sort: SortKey): SkillRow[] {
  const needle = q.trim().toLowerCase();
  const out = list.filter((s) => matchesSrc(s, src) && (!needle || `${s.qualified}\n${s.description}\n${s.source.label}`.toLowerCase().includes(needle)));
  const byName = (a: SkillRow, b: SkillRow) => a.qualified.localeCompare(b.qualified);
  const cmp: Record<SortKey, (a: SkillRow, b: SkillRow) => number> = {
    uses: (a, b) => b.uses - a.uses || (b.lastUsed ?? 0) - (a.lastUsed ?? 0) || byName(a, b),
    name: byName,
    last: (a, b) => (b.lastUsed ?? -1) - (a.lastUsed ?? -1) || byName(a, b),
    size: (a, b) => b.tokensApprox - a.tokensApprox || byName(a, b),
  };
  return out.sort(cmp[sort]);
}

/** '/Users/me/x' → '~/x' (also /home/me). */
export function shortPath(p: string): string {
  return p.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~');
}

/** The short name shown on lists and the map: the plugin prefix is shown by the group already. */
export function displayName(s: Pick<SkillRow, 'name'>): string {
  return s.name;
}

export function coOf(report: SkillsReport, id: string): { id: string; n: number }[] {
  const out: { id: string; n: number }[] = [];
  for (const [a, b, n] of report.co) {
    if (a === id) out.push({ id: b, n });
    else if (b === id) out.push({ id: a, n });
  }
  return out.sort((x, y) => y.n - x.n);
}

export async function openSkill(id: string, action: 'editor' | 'reveal', rel?: string): Promise<SkillOpenResult> {
  try {
    const r = await fetch(`/api/skills/${encodeURIComponent(id)}/open`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(rel ? { action, rel } : { action }),
    });
    if (!r.ok) return { ok: false, error: r.status === 404 ? 'not-found' : 'failed' };
    return (await r.json()) as SkillOpenResult;
  } catch {
    return { ok: false, error: 'failed' };
  }
}
