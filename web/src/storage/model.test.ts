import { expect, it } from 'vitest';
import type { StorageReport } from '@shared/api';
import { suggestions } from './model';

const MB = 1024 * 1024;
const report = (p: Partial<StorageReport>): StorageReport => ({
  bytes: 600 * MB, warnBytes: 500 * MB, toolDays: 30, events: { bytes: 0, rows: 0 }, history: { bytes: 0, sessions: 0, from: null }, search: { bytes: 0 }, tools: [], older: [], ...p,
});
const older = (months: number, sessions: number, mb: number) => ({ months, before: 0, sessions, frees: mb * MB });

it('one step per part, the biggest first; the longest history that still helps is kept', () => {
  const r = report({
    search: { bytes: 40 * MB }, tools: [{ days: 7, frees: 200 * MB }, { days: 14, frees: 90 * MB }, { days: 30, frees: 0 }],
    older: [older(3, 900, 300), older(6, 400, 150), older(12, 100, 60), older(24, 1, 0.1)],
  });
  expect(suggestions(r)).toEqual([
    { kind: 'events', days: 14, frees: 90 * MB }, { kind: 'history', months: 12, sessions: 100, frees: 60 * MB }, { kind: 'search', frees: 40 * MB },
  ]);
});

it('nothing that would not help', () => {
  expect(suggestions(report({ search: { bytes: MB }, tools: [{ days: 90, frees: 90 * MB }], older: [older(12, 0, 0)] }))).toEqual([]);
});
