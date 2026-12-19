import { describe, expect, it } from 'vitest';
import { CACHE_SCHEMA, HOUR_MS, MemoryArea, REPORT_TTL_MS, TtlCache } from '../src/core/cache';
import { reportFor } from './helpers';

function setup(start = 1_000_000, maxEntries = 3) {
  let now = start;
  const area = new MemoryArea();
  const cache = new TtlCache(area, { prefix: 'cache:v1:report:', now: () => now, maxEntries });
  return { area, cache, advance: (ms: number) => (now += ms) };
}

describe('TtlCache', () => {
  it('uses a 6 hour TTL', () => {
    expect(REPORT_TTL_MS).toBe(6 * HOUR_MS);
  });

  it('returns a value until the TTL passes', async () => {
    const { cache, advance } = setup();
    const storedAt = await cache.set('a', { n: 1 });
    advance(REPORT_TTL_MS - 1);
    expect(await cache.get('a', REPORT_TTL_MS)).toEqual({ value: { n: 1 }, storedAt });
    advance(2);
    expect(await cache.get('a', REPORT_TTL_MS)).toBeNull();
  });

  it('round-trips a real report', async () => {
    const { cache } = setup();
    const r = await reportFor('greenhouse__anthropic', 'id:4461450008');
    await cache.set('greenhouse:anthropic:4461450008', r);
    expect((await cache.get('greenhouse:anthropic:4461450008', REPORT_TTL_MS))?.value).toEqual(r);
  });

  it('treats other schema versions and future timestamps as misses', async () => {
    const { area, cache } = setup();
    await area.set({ 'cache:v1:report:old': { v: CACHE_SCHEMA + 1, t: 1_000_000, d: 1 } });
    await area.set({ 'cache:v1:report:future': { v: CACHE_SCHEMA, t: 9_000_000, d: 1 } });
    expect(await cache.get('old', REPORT_TTL_MS)).toBeNull();
    expect(await cache.get('future', REPORT_TTL_MS)).toBeNull();
  });

  it('evicts the oldest entries past maxEntries and clears only its own keys', async () => {
    const { area, cache, advance } = setup();
    await area.set({ features: { pay: false } });
    for (const k of ['a', 'b', 'c', 'd']) {
      await cache.set(k, k);
      advance(1);
    }
    expect(await cache.get('a', REPORT_TTL_MS)).toBeNull();
    expect((await cache.get('d', REPORT_TTL_MS))?.value).toBe('d');
    expect(await cache.clear()).toBe(3);
    expect(area.data.get('features')).toEqual({ pay: false });
  });

  it('prunes stale entries', async () => {
    const { cache, advance } = setup(1_000_000, 10);
    await cache.set('a', 1);
    advance(REPORT_TTL_MS + 1);
    await cache.set('b', 2);
    expect(await cache.prune(REPORT_TTL_MS)).toBe(1);
  });
});
