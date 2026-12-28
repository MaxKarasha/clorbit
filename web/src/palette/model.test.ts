import { describe, expect, it } from 'vitest';
import type { SearchSession } from '@shared/api';
import { buildGroups, snippetParts } from './model';

const s: SearchSession = { sessionId: 'a', title: 'Fix login', project: 'web', cwd: '/w', startedAt: 1, lastTs: 2, resumable: true };
const pages = [{ label: 'Tools', path: '/t' }, { label: 'Sessions', path: '/s' }];
const meta = { sessions: [s], sessionsTotal: 1, skills: [{ id: 'own:x', name: 'x', group: 'own' }] };

describe('buildGroups', () => {
  it('without words: recent sessions, then every page', () => {
    const g = buildGroups('', pages, 'Waiting for you', { ...meta, skills: [] }, null);
    expect(g.map((x) => [x.id, x.items.length])).toEqual([['recent', 1], ['pages', 3]]);
  });
  it('with words: only groups with matches, and the same session may be in two of them under different ids', () => {
    const g = buildGroups('login', pages, 'Waiting for you', meta, { hits: [{ sessionId: 'a', ts: 2, role: 'user', agentId: null, count: 3, snippet: 'x', session: s }], indexing: null });
    expect(g.map((x) => x.id)).toEqual(['sessions', 'skills', 'text']);
    const ids = g.flatMap((x) => x.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

it('snippetParts: odd parts are the matched words', () => {
  expect(snippetParts('a \u0001b\u0002 c')).toEqual(['a ', 'b', ' c']);
});
