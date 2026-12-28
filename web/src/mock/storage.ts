import type { StorageReport } from '@shared/api';
import { monthsAgo } from '@shared/settings';

const MB = 1024 * 1024;

/** Demo figures of Settings → Storage. */
export function mockStorage(now = Date.now()): StorageReport {
  return {
    bytes: 148 * MB, warnBytes: 500 * MB, toolDays: 14,
    events: { bytes: 82 * MB, rows: 176_000 }, history: { bytes: 48 * MB, sessions: 2140, from: monthsAgo(14, now) }, search: { bytes: 13 * MB },
    tools: [{ days: 7, frees: 41 * MB }, { days: 14, frees: 0 }, { days: 30, frees: 0 }, { days: 90, frees: 0 }],
    older: [[3, 1480, 34], [6, 900, 21], [12, 160, 4], [24, 0, 0]].map(([months, sessions, mb]) => ({ months, before: monthsAgo(months, now), sessions, frees: mb * MB })),
  };
}
