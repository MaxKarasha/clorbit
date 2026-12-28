import { INSIGHT_PAGES, type InsightPage, type Range } from '@shared/api';
import { pickOverview } from '@shared/insights';
import { mockSessionPageRecommendations } from './recommendations';
import { demoValue } from '../lib/demo';
import { mockAttribution, mockInsights, mockLive, mockOverview, mockSessionDetail, mockSessions } from './fixtures';
import { mockStorage } from './storage';
import { mockAbout, mockLimits, mockLimitsHistory } from './limits';
import { mockReplay } from './replay';
import { mockProcs } from './procs';
import { mockAgentChanges } from './changes';
import { mockApplied } from './applied';
import { mockSearch, mockSearchText, mockSince } from './search';
import { mockSkillDetail, mockSkillFile, mockSkills } from './skills';

/** 'YYYY-MM-DD' (local day; `end` = its last millisecond) or epoch ms. */
function tsOf(v: string | null, end: boolean, fallback: number): number {
  if (!v) return fallback;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + (end ? 1 : 0)).getTime();
    return end ? d - 1 : d;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function last90(): Range {
  const d = new Date();
  d.setDate(d.getDate() - 89);
  return { from: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, to: today() };
}

function rangeOf(q: URLSearchParams): Range {
  const to = q.get('to') ?? today();
  const from = q.get('from') ?? to;
  return { from, to };
}

/** Demo response for any GET endpoint from shared/api.ts. Text follows the current UI language. */
export function mockResolve(path: string): unknown {
  const [p, qs = ''] = path.split('?');
  const q = new URLSearchParams(qs);
  const range = rangeOf(q);
  // `?mock=scan` (or `?demo=scan`): demo mode with a history scan in progress.
  if (p === '/api/live') return mockLive(demoValue() === 'scan');
  if (p === '/api/analytics/overview') return mockOverview(range);
  if (p === '/api/analytics/attribution') return mockAttribution(range);
  if (p === '/api/analytics/sessions') return mockSessions(range, q.get('project'));
  if (p === '/api/insights/applied') return mockApplied();
  if (p === '/api/insights') {
    const page = q.get('page');
    const days = Number(q.get('unusedDays')) || undefined;
    if (page === 'session') {
      const sid = q.get('session');
      return sid ? mockSessionPageRecommendations(sid, mockSessionDetail(sid, last90())?.summary.compactions) : [];
    }
    const all = mockInsights(range, days);
    if (page === null) return all;
    if (page === 'overview') return pickOverview(all);
    return INSIGHT_PAGES.includes(page as InsightPage) ? all.filter((i) => i.pages?.includes(page as InsightPage)) : [];
  }
  if (p === '/api/limits/forecast') return mockLimits().forecast;
  if (p === '/api/about') return mockAbout();
  if (p === '/api/procs') return mockProcs();
  if (p === '/api/limits/history') {
    const now = Date.now();
    const to = tsOf(q.get('to'), true, now);
    return mockLimitsHistory(tsOf(q.get('from'), false, to - 7 * 86_400_000), to, now);
  }
  if (p === '/api/storage') return mockStorage();
  if (p === '/api/since') return mockSince(Number(q.get('ts')), last90());
  if (p === '/api/search') return mockSearch(q.get('q') ?? '', last90());
  if (p === '/api/search/text') return mockSearchText(q.get('q') ?? '', last90());
  if (p === '/api/skills') return mockSkills(range);
  const sk = p.match(/^\/api\/skills\/([^/]+)(\/file)?$/);
  if (sk) return sk[2] ? mockSkillFile(decodeURIComponent(sk[1]), q.get('rel') ?? '') : mockSkillDetail(decodeURIComponent(sk[1]), range);
  const ac = p.match(/^\/api\/session\/([^/]+)\/agent\/([^/]+)\/changes$/);
  if (ac) return mockAgentChanges(decodeURIComponent(ac[1]), decodeURIComponent(ac[2]));
  const rp = p.match(/^\/api\/session\/([^/]+)\/replay$/);
  if (rp) return mockReplay(decodeURIComponent(rp[1]));
  const m = p.match(/^\/api\/session\/(.+)$/);
  // Look the session up in the last 90 days so links from any range resolve.
  if (m) return mockSessionDetail(decodeURIComponent(m[1]), last90());
  throw new Error(`No demo data for ${p}`);
}
