import { expect, it } from 'vitest';
import type { AgentChanges, SessionDetail } from '@shared/api';
import { handoffPrompt } from './handoff';

const detail = (p: Partial<SessionDetail> = {}): SessionDetail => ({
  summary: { sessionId: 'sid-1', title: 'Fix login', cwd: '/work/app' },
  tree: { lastText: 'Done, tests are green.' },
  timeline: [
    ...Array.from({ length: 9 }, (_, i) => ({ ts: i, agentId: 'main', kind: 'prompt', label: `ask ${i}` })),
    { ts: 10, agentId: 'main', kind: 'tool', label: 'Bash: ls' },
  ],
  ...p,
}) as unknown as SessionDetail;
const file = (n: number, edits = 1) => ({ path: `src/${n}.ts`, added: n, removed: 0, edits });

it('has the goal, the last requests, changed files only, the last answer and where to look further', () => {
  const p = handoffPrompt(detail(), { files: [file(1), file(2, 0)] } as unknown as AgentChanges, 'main');
  for (const s of ['Goal: Fix login', 'Folder: /work/app', 'Branch: main', '- ask 8', '- src/1.ts (+1 −0)', 'Done, tests are green.', 'sid-1.jsonl']) expect(p).toContain(s);
  for (const s of ['ask 2', 'src/2.ts', 'Bash: ls']) expect(p).not.toContain(s);
});

it('leaves out what is unknown and caps the file list', () => {
  const p = handoffPrompt(detail({ timeline: [], tree: { lastText: null } as never }), null, null);
  expect(p).not.toMatch(/Branch|requests|Files changed|last answer/);
  const many = handoffPrompt(detail(), { files: Array.from({ length: 40 }, (_, i) => file(i)) } as unknown as AgentChanges, null);
  expect(many).toContain('and 15 more');
});
