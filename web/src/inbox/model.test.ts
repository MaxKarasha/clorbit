import { describe, expect, it } from 'vitest';
import type { AgentNode, LiveSession } from '@shared/api';
import { AWAY_MS, awaySince, queueOf, READY_MAX_MS } from './model';

const NOW = 1_800_000_000_000;
const node = (p: Partial<AgentNode> = {}): AgentNode => ({ id: 'main', type: 'main', depth: 0, status: 'idle', currentTool: null, lastText: null, children: [], ...p }) as AgentNode;
const ses = (sessionId: string, p: Partial<LiveSession>): LiveSession => ({ sessionId, alive: true, kind: 'interactive', status: 'waiting', statusSince: NOW - 1000, statusCode: 'waitingPermission', root: node(), cache: null, ...p }) as LiveSession;
const ids = (l: ReturnType<typeof queueOf>) => l.map((q) => q.s.sessionId);

describe('queueOf', () => {
  it('waiting first, the longest wait on top; then ready ones, the nearest cache expiry on top', () => {
    const cache = (min: number) => ({ at: 0, ttlMs: 1, expiresAt: NOW + min * 60_000, tokens: 1, estimated: false });
    const ready = { status: 'idle', statusCode: 'answerReady' } as const;
    expect(ids(queueOf([
      ses('r-late', { ...ready, cache: cache(50) }), ses('w-new', { statusSince: NOW - 10 }), ses('r-expired', { ...ready, cache: cache(-5) }),
      ses('w-old', { statusSince: NOW - 9000 }), ses('r-soon', { ...ready, cache: cache(3) }),
    ], NOW, false))).toEqual(['w-old', 'w-new', 'r-soon', 'r-late', 'r-expired']);
  });

  it('leaves out automated, dead, working and long-forgotten sessions', () => {
    const list = [
      ses('auto', { kind: 'automated' }), ses('dead', { alive: false }), ses('busy', { status: 'working' }),
      ses('old', { status: 'idle', statusCode: 'answerReady', statusSince: NOW - READY_MAX_MS - 1 }), ses('new', { status: 'idle', statusCode: 'justStarted' }),
    ];
    expect(queueOf(list, NOW, false)).toEqual([]);
    expect(ids(queueOf(list, NOW, true))).toEqual(['auto']);
  });

  it('shows what is asked: the question, the command, also a subagent\'s', () => {
    const [a] = queueOf([ses('a', { root: node({ status: 'waiting', currentTool: 'AskUserQuestion "Which "db"?"' }) })], NOW, false);
    expect(a).toMatchObject({ ask: 'Which "db"?', agent: null });
    const sub = node({ id: 'x', type: 'Explore', depth: 1, status: 'waiting', currentTool: 'Bash: rm -r dist' });
    const [b] = queueOf([ses('b', { root: node({ currentTool: 'Read a.ts', children: [sub] }) })], NOW, false);
    expect(b).toMatchObject({ ask: 'Bash: rm -r dist', agent: 'Explore' });
    const [c] = queueOf([ses('c', { statusCode: 'waitingInput', root: node({ currentTool: 'Read a.ts', lastText: 'Which one?' }) })], NOW, false);
    expect(c.ask).toBe('Which one?');
  });
});

it('awaySince: only after a real absence', () => {
  expect(awaySince(null, NOW)).toBeNull();
  expect(awaySince(NOW - AWAY_MS + 1, NOW)).toBeNull();
  expect(awaySince(NOW - AWAY_MS, NOW)).toBe(NOW - AWAY_MS);
  expect(awaySince(NOW + 5, NOW)).toBeNull();
});
