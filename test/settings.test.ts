import { describe, expect, it } from 'vitest';
import { headline, formatDate, formatSince, percent } from '../src/core/format';
import { DEFAULT_FEATURES, normalizeFeatures } from '../src/core/settings';

describe('settings', () => {
  it('turns everything on by default and ignores junk', () => {
    expect(Object.values(DEFAULT_FEATURES).every(Boolean)).toBe(true);
    expect(normalizeFeatures({ pay: false, duplicates: 'no', extra: true })).toEqual({ ...DEFAULT_FEATURES, pay: false });
    expect(normalizeFeatures(null)).toEqual(DEFAULT_FEATURES);
  });
});

describe('format', () => {
  it('headline uses "Created" for Lever', () => {
    expect(headline('greenhouse', 247)).toBe('Open 247 days');
    expect(headline('ashby', 1)).toBe('Open 1 day');
    expect(headline('greenhouse', 0)).toBe('Posted today');
    expect(headline('lever', 3967)).toBe('Created 3,967 days ago');
  });

  it('dates are shown in UTC', () => {
    expect(formatDate('2024-12-20T13:53:38-05:00')).toBe('Dec 20, 2024');
    expect(formatDate('2026-12-19T22:30:00-05:00')).toBe('Dec 20, 2026');
    expect(formatDate(null)).toBe('–');
  });

  it('cache ages and percentages', () => {
    expect(formatSince(0, 30_000)).toBe('just now');
    expect(formatSince(0, 5 * 60_000)).toBe('5 min ago');
    expect(formatSince(0, 3 * 3_600_000)).toBe('3 h ago');
    expect(percent(282, 727)).toBe('39%');
    expect(percent(1, 0)).toBe('–');
  });
});
