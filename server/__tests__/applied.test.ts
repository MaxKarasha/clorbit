import { describe, expect, it } from 'vitest';
import { normalizeApplied, normalizeSettings } from '../../shared/settings';
import { doneKey } from '../../shared/insights';
import { appliedResults, metricOf, NEED } from '../applied';
import { Store } from '../store';
import type { DayBucket, FileSummary } from '../types';
import { localDate } from '../util';

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 20, 15).getTime();
const AT = NOW - 6 * DAY;
let seq = 0;
const day = (p: Partial<DayBucket>): DayBucket => ({ t: [0, 0, 0, 0], turns: 1, models: {}, tools: {}, autoCompactions: 0, ...p }) as DayBucket;
function file(ts: number, p: Partial<FileSummary> & { b?: Partial<DayBucket>; chars?: number } = {}): FileSummary {
  const id = `s${seq++}`;
  const { b, chars, ...rest } = p;
  return { path: `/${id}`, sessionId: id, agentId: null, firstTs: ts, lastTs: ts, startup: chars ? { system: chars } : {}, reads: {}, toolCalls: 1, bigResults: [], days: { [localDate(ts)]: day(b ?? {}) }, entrypoint: 'cli', meta: null, ...rest } as unknown as FileSummary;
}
function storeOf(files: FileSummary[]): Store {
  const s = new Store('/none', null, { knownPlugins: [] });
  for (const f of files) s.files.set(f.path, f);
  return s;
}
const run = (files: FileSummary[], id: string, targets?: string[]) => appliedResults(storeOf(files), [{ id, at: AT, title: 'x', targets }], NOW)[0];
const many = (n: number, from: number, p: (i: number) => Parameters<typeof file>[1]) => Array.from({ length: n }, (_, i) => file(from + i * 3_600_000, p(i)));

describe('appliedResults', () => {
  it('startup context: the middle session before and after', () => {
    const before = many(6, AT - 5 * DAY, () => ({ chars: 36_000 }));
    const r = run([...before, ...many(6, AT + DAY, (i) => ({ chars: i ? 18_000 : 900_000 }))], 'unused-plugins:1');
    expect(r).toMatchObject({ metric: 'startup', status: 'better', before: 10_000, after: 5_000, have: 6 });
    expect(run([...before, ...many(6, AT + DAY, () => ({ chars: 36_500 }))], 'unused-plugins:1').status).toBe('same');
    expect(run([...before, ...many(6, AT + DAY, () => ({ chars: 60_000 }))], 'unused-plugins:1').status).toBe('worse');
  });

  it('waits for enough data, and ignores automated runs and history older than two weeks', () => {
    const before = many(6, AT - 5 * DAY, () => ({ chars: 36_000 }));
    const r = run([...before, ...many(2, AT + DAY, () => ({ chars: 18_000 })), ...many(20, AT + DAY, () => ({ chars: 1000, entrypoint: 'sdk-cli' }))], 'unused-mcp:1');
    expect(r).toMatchObject({ status: 'collecting', have: 2, need: NEED.sessions, before: 10_000 });
    expect(run(many(6, AT - 40 * DAY, () => ({ chars: 9 })), 'unused-mcp:1').status).toBe('unmeasured');
  });

  it('per active day, without the day of the change', () => {
    const b = (n: number) => ({ b: { autoCompactions: n } });
    const files = [file(AT - 3 * DAY, b(4)), file(AT - 2 * DAY, b(2)), file(AT, b(99)), file(AT + DAY, b(1)), file(AT + 2 * DAY, b(1)), file(AT + 4 * DAY, b(1))];
    expect(run(files, 'auto-compactions:1')).toMatchObject({ metric: 'compactions', status: 'better', before: 3, after: 1, have: 3 });
  });

  it('a cheaper model: only the agent types of the card count', () => {
    const agent = (ts: number, type: string, model: string) => file(ts, { agentId: `a${seq}`, meta: { agentType: type } as never, b: { models: { [model]: { t: [10, 0, 0, 0], turns: 1, last: ts } } } });
    const days = [1, 2, 3].map((d) => d * DAY);
    const files = [...days.map((d) => agent(AT - d, 'Explore', 'claude-opus-5-6')), ...days.map((d) => agent(AT + d, 'Explore', 'claude-sonnet-5-6')), ...days.map((d) => agent(AT + d, 'Plan', 'claude-opus-5-6'))];
    expect(run(files, 'agent-model:1', ['Explore'])).toMatchObject({ before: 1, after: 0, status: 'better' });
  });

  it('a rule without a number is kept, unmeasured', () => {
    expect(run([], 'permission-allow:1')).toMatchObject({ metric: null, status: 'unmeasured' });
    expect(metricOf('idle-rebuilds@session:1')).toBe('rebuilds');
  });
});

it('doneKey: a rule about sessions stays done when other sessions show up; a new unused plugin is news', () => {
  expect(doneKey('auto-compactions:aa')).toBe(doneKey('auto-compactions:bb'));
  expect(doneKey('unused-plugins:aa')).not.toBe(doneKey('unused-plugins:bb'));
});

it('settings: marks are validated, one per id, and an older base gets an empty list', () => {
  const ok = { id: 'a:1', at: 5, title: 't', targets: ['x', 3] };
  expect(normalizeApplied([ok, { id: 'a:1', at: NOW * 2, title: 7 }, { id: 'bad id' }, null, { id: 'b', at: -1 }], NOW)).toEqual([{ id: 'a:1', at: NOW, title: '' }]);
  const base = { ...normalizeSettings(null), recommendations: { unusedDays: 30, dismissed: [] } } as never;
  expect(normalizeSettings({}, base).recommendations.applied).toEqual([]);
  expect(normalizeSettings({ recommendations: { applied: [ok] } }, base, NOW).recommendations.applied).toEqual([{ id: 'a:1', at: 5, title: 't', targets: ['x'] }]);
});
