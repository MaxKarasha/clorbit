import { expect, it } from 'vitest';
import { rewriteFactor } from '../pause';

it('rewriteFactor: cache write against cache read, by model and TTL', () => {
  const H = 3_600_000;
  expect(rewriteFactor('claude-opus-5-6', H)).toBe(40);
  expect(rewriteFactor('claude-fable-5-2[1m]', H)).toBe(80);
  expect(rewriteFactor('claude-sonnet-4-6', H)).toBe(20);
  expect(rewriteFactor('claude-opus-5-5', 300_000)).toBe(25);
  expect(rewriteFactor(null, H)).toBe(20);
});
