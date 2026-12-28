// What a pause costs: how much more a turn pays when the prompt cache has expired.

/** A cache read as a share of the input price (Anthropic API price list, December 2026). */
export function cacheReadShare(model: string | null): number {
  const m = (model ?? '').toLowerCase();
  if (/(fable|mythos)-5-[12]/.test(m)) return 0.025;
  if (/(opus|sonnet)-5-[56]/.test(m)) return 0.05;
  return 0.1;
}

/** Writing the context again (2× the input price for the 1 h cache, 1.25× for 5 min) against reading it from the cache. */
export function rewriteFactor(model: string | null, ttlMs: number): number {
  return Math.round((ttlMs >= 3_600_000 ? 2 : 1.25) / cacheReadShare(model));
}
