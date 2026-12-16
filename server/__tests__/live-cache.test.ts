// The prompt-cache timer and limit hits of live sessions.
import { describe, expect, it } from 'vitest';
import { cacheOf, limitHitOf, limitWindowOf } from '../live';
import type { FileSummary } from '../types';

const main = (carry: Partial<FileSummary['carry']>, extra: Partial<FileSummary> = {}) => ({ carry: { lastTurnTs: 1000, ...carry }, ...extra }) as unknown as FileSummary;
const PLAN = { planDisplayName: 'Max' } as any;

describe('cacheOf', () => {
  it('uses the recorded call and TTL', () => {
    expect(cacheOf(main({ cacheTs: 5000, cacheTtl: 3_600_000 }), true, 120_000, null))
      .toEqual({ at: 5000, ttlMs: 3_600_000, expiresAt: 3_605_000, tokens: 120_000, estimated: false });
  });

  it('guesses the TTL from the plan for older summaries', () => {
    expect(cacheOf(main({}), true, 10, PLAN)).toMatchObject({ at: 1000, ttlMs: 3_600_000, estimated: true });
    expect(cacheOf(main({}), true, 10, null)).toMatchObject({ ttlMs: 300_000, estimated: true });
  });

  it('nothing for stopped sessions or without a call', () => {
    expect(cacheOf(main({ cacheTs: 5000 }), false, 10, PLAN)).toBeNull();
    expect(cacheOf(main({ lastTurnTs: 0 }), true, 10, PLAN)).toBeNull();
    expect(cacheOf(null, true, 10, PLAN)).toBeNull();
  });
});

describe('limit hits', () => {
  it('window from the message', () => {
    expect(limitWindowOf("You've hit your weekly limit · resets 5am")).toBe('7d');
    expect(limitWindowOf("You've hit your session limit · resets 3pm")).toBe('5h');
    expect(limitWindowOf('5-hour limit reached')).toBe('5h');
    expect(limitWindowOf('Claude AI usage limit reached')).toBeNull();
  });

  it('the reset time comes from the status line when it is later than the hit', () => {
    const limits = { fiveHourPct: 100, fiveHourResetsAt: 9000, sevenDayPct: 100, sevenDayResetsAt: 50_000, updatedAt: 0 } as any;
    const m = main({}, { limitHit: { ts: 10_000, text: 'weekly limit' } });
    expect(limitHitOf(m, true, limits)).toEqual({ at: 10_000, text: 'weekly limit', window: '7d', resetsAt: 50_000 });
    const s = main({}, { limitHit: { ts: 10_000, text: 'session limit' } });
    expect(limitHitOf(s, true, limits)?.resetsAt).toBeNull(); // 9000 is before the hit: a stale reading
    expect(limitHitOf(m, false, limits)).toBeNull();
  });
});
