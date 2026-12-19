import { describe, expect, it } from 'vitest';
import { ashby, greenhouse, lever } from '../src/core/ats';
import { ApiError, JsonClient } from '../src/core/client';
import { formatPayRange } from '../src/core/pay';
import { buildReport, resolveGreenhouseBoard } from '../src/core/report';
import { FIXTURES, loadFixture, memoryBoardStore, replayFetch, reportFor } from './helpers';

describe('buildReport over recorded responses', () => {
  it('Greenhouse: Anthropic "Account Executive, AI Native" (long-open, batch-edited, pay_input_ranges)', async () => {
    const r = await reportFor('greenhouse__anthropic', 'id:4461450008');
    expect(r).toMatchObject({
      title: 'Account Executive, AI Native',
      company: 'Anthropic',
      postedAt: '2024-12-20T13:53:38-05:00',
      postedField: 'first_published',
      ageDays: 729,
      verdict: { kind: 'long-open', summary: 'First posted 729 days ago. 1 posting under another title is the same Greenhouse job.' },
      update: { daysAfterPosted: 720, bulk: true, refreshed: false, sameHourCount: 570 },
      companyStats: { openRoles: 727, longOpen: 282 },
    });
    expect(r.pay?.source).toBe('greenhouse_pay_input_ranges');
    expect(r.pay?.ranges.map(formatPayRange)).toEqual(['$222,800 – $290,000 USD / year']);
  });

  it('Greenhouse: the newest Anthropic posting is Fresh with no update note', async () => {
    const r = await reportFor('greenhouse__anthropic', 'newest');
    expect(r.ageDays).toBe(0);
    expect(r.verdict).toMatchObject({ kind: 'fresh', summary: 'First posted today.' });
    expect(r.update).toMatchObject({ daysAfterPosted: 0, bulk: false, refreshed: false });
  });

  it('Greenhouse: a small board (Discord)', async () => {
    const r = await reportFor('greenhouse__discord', 'oldest');
    expect(r).toMatchObject({ ageDays: 145, verdict: { kind: 'long-open' }, companyStats: { openRoles: 23, longOpen: 3, medianAgeDays: 31 } });
    expect(r.update).toMatchObject({ sameHourCount: 16, bulk: true });
    expect(r.pay?.ranges[0]).toMatchObject({ min: 248000, max: 310000, label: 'Base Salary' });
  });

  it('Lever: Zoox posting created in 2016 with salaryRange and a "Senior / Staff" sibling', async () => {
    const r = await reportFor('lever__zoox', 'structured-pay');
    expect(r).toMatchObject({
      title: 'Software Engineer - Motion Planning',
      postedAt: '2016-02-08T19:02:13.535Z',
      postedField: 'createdAt',
      ageDays: 3967,
      update: null,
      verdict: { kind: 'long-open', summary: 'Created 3,967 days ago.' },
      company: 'zoox',
      companyStats: { openRoles: 272, longOpen: 100 },
    });
    expect(r.duplicates).toEqual([expect.objectContaining({ title: 'Senior / Staff Software Engineer - Motion Planning', reason: 'other-level' })]);
    expect(r.pay).toEqual({ source: 'lever_salary_range', ranges: [{ min: 168000, max: 270000, currency: 'USD', interval: 'year' }] });
  });

  it('Lever: hourly pay (Zoox)', async () => {
    const r = await reportFor('lever__zoox', 'hourly-pay');
    expect(r.verdict.kind).toBe('open-a-while');
    expect(r.pay?.ranges.map(formatPayRange)).toEqual(['$40 – $63 USD / hour']);
  });

  it('Lever: Palantir posting created in 2009, posted in 8 cities, no pay', async () => {
    const r = await reportFor('lever__palantir', 'oldest');
    expect(r).toMatchObject({ title: 'Forward Deployed Software Engineer', ageDays: 6223, pay: null });
    expect(r.duplicates.filter((d) => d.reason === 'same-title')).toHaveLength(7);
    expect(r.verdict.summary).toBe('Created 6,223 days ago. 7 other open postings have the same title.');
    expect(r.companyStats).toEqual({ openRoles: 315, longOpen: 260, dated: 315, medianAgeDays: 541 });
  });

  it('Ashby: Linear "Senior / Staff Fullstack Engineer", published 2021, compensation hidden', async () => {
    const r = await reportFor('ashby__linear', 'oldest');
    expect(r).toMatchObject({ postedAt: '2021-04-27T20:13:45.158+00:00', postedField: 'publishedAt', ageDays: 2062, pay: null, update: null });
    expect(r.duplicates).toEqual([expect.objectContaining({ location: 'North America', reason: 'same-title' })]);
  });

  it('Ashby: compensation tiers per location (Ramp) and CAD (Ramp Canada)', async () => {
    const tiered = await reportFor('ashby__ramp', 'tiered-pay');
    expect(tiered.pay?.ranges.map((r) => `${r.label}: ${formatPayRange(r)}`)).toEqual(['Nationwide: $182,000 – $250,000 USD / year', 'NYC/SF: $202,000 – $278,000 USD / year']);
    const cad = await reportFor('ashby__ramp', 'newest');
    expect(cad.pay?.ranges.map(formatPayRange)).toEqual(['CA$161,000 – CA$272,000 / year']);
  });

  it('every fixture target produces a sane report', async () => {
    for (const name of FIXTURES) {
      const fx = loadFixture(name);
      for (const t of fx.targets) {
        const r = await reportFor(name, t.why);
        const label = `${name} ${t.why}`;
        expect(r.title.length, label).toBeGreaterThan(0);
        expect(r.ageDays, label).toBeGreaterThanOrEqual(0);
        expect(r.companyStats.openRoles, label).toBeGreaterThan(r.duplicates.length);
        expect(r.companyStats.longOpen, label).toBeLessThanOrEqual(r.companyStats.dated);
        expect(r.url, label).toMatch(/^https:\/\//);
        expect(r.duplicates.every((d) => d.id !== r.ref.id), label).toBe(true);
        for (const p of r.pay?.ranges ?? []) expect(p.max, label).toBeGreaterThanOrEqual(p.min);
      }
    }
  });
});

describe('request budget and board cache', () => {
  it('makes 2 requests for Greenhouse and 1 for Lever and Ashby', async () => {
    for (const [name, why, expected] of [
      ['greenhouse__anthropic', 'newest', 2],
      ['lever__zoox', 'newest', 1],
      ['ashby__linear', 'newest', 1],
    ] as const) {
      const calls: string[] = [];
      await reportFor(name, why, calls);
      expect(calls, name).toHaveLength(expected);
    }
  });

  it('reuses a cached board: a second Greenhouse job costs 1 request, Lever and Ashby none', async () => {
    for (const [name, a, b, expected] of [
      ['greenhouse__anthropic', 'newest', 'oldest', 1],
      ['lever__zoox', 'newest', 'hourly-pay', 0],
      ['ashby__ramp', 'newest', 'tiered-pay', 0],
    ] as const) {
      const store = memoryBoardStore();
      await reportFor(name, a, [], store);
      const calls: string[] = [];
      const r = await reportFor(name, b, calls, store);
      expect(calls, name).toHaveLength(expected);
      expect(r.pay, `${name} keeps pay from the cached board`).not.toBeNull();
    }
  });

  it('the cached board index holds no descriptions', async () => {
    const store = memoryBoardStore();
    await reportFor('lever__zoox', 'newest', [], store);
    expect(JSON.stringify(store.stored)).not.toMatch(/descriptionText|descriptionPlain/);
  });

  it('builds the request URLs the APIs expect', () => {
    expect(greenhouse.jobUrl('anthropic', '4461450008')).toBe('https://boards-api.greenhouse.io/v1/boards/anthropic/jobs/4461450008?pay_transparency=true');
    expect(lever.boardUrl('zoox')).toBe('https://api.lever.co/v0/postings/zoox?mode=json');
    expect(ashby.boardUrl('linear')).toBe('https://api.ashbyhq.com/posting-api/job-board/linear?includeCompensation=true');
    expect(lever.boardUrl('a/b')).toBe('https://api.lever.co/v0/postings/a%2Fb?mode=json');
  });
});

describe('jobs that are gone', () => {
  it('Greenhouse 404 becomes a plain explanation', async () => {
    const fx = loadFixture('greenhouse__discord');
    const client = new JsonClient({ fetch: replayFetch(fx) });
    await expect(buildReport(client, { ats: 'greenhouse', board: 'discord', id: '1234567' })).rejects.toMatchObject({
      kind: 'not_found',
      message: "This job isn't on discord's public Greenhouse board. It may have been closed, filled or unlisted.",
    });
  });

  it('Ashby: refetches a cached board once before giving up', async () => {
    const fx = loadFixture('ashby__linear');
    const calls: string[] = [];
    const client = new JsonClient({ fetch: replayFetch(fx, calls) });
    const store = memoryBoardStore();
    const missing = { ats: 'ashby' as const, board: 'linear', id: '00000000-0000-0000-0000-000000000000' };
    await expect(buildReport(client, missing, { boards: store })).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(1);
    await expect(buildReport(client, missing, { boards: store })).rejects.toMatchObject({ kind: 'not_found' });
    expect(calls).toHaveLength(2);
  });

  it('Lever: asks for the single posting when it is not in the list', async () => {
    const fx = loadFixture('lever__zoox');
    const calls: string[] = [];
    const client = new JsonClient({ fetch: replayFetch(fx, calls) });
    await expect(buildReport(client, { ats: 'lever', board: 'zoox', id: '00000000-0000-0000-0000-000000000000' })).rejects.toMatchObject({ kind: 'not_found' });
    expect(calls).toEqual([lever.boardUrl('zoox'), lever.jobUrl('zoox', '00000000-0000-0000-0000-000000000000')]);
  });
});

describe('resolveGreenhouseBoard', () => {
  it('keeps the first candidate board whose API knows the job id', async () => {
    const fx = loadFixture('greenhouse__anthropic');
    const calls: string[] = [];
    const client = new JsonClient({ fetch: replayFetch(fx, calls) });
    expect(await resolveGreenhouseBoard(client, '4461450008', ['nope', 'anthropic'])).toEqual({ ats: 'greenhouse', board: 'anthropic', id: '4461450008' });
    expect(calls).toHaveLength(2);
    expect(await resolveGreenhouseBoard(client, '4461450008', ['nope', 'other'])).toBeNull();
  });
});
