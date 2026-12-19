import { describe, expect, it } from 'vitest';
import {
  ageInDays,
  bulkThreshold,
  companyStats,
  findDuplicates,
  FRESH_MAX_DAYS,
  LONG_OPEN_DAYS,
  REFRESH_MIN_DAYS,
  updateInfo,
  verdictFor,
} from '../src/core/analysis';
import { greenhouse, type GhBoard } from '../src/core/ats';
import type { DuplicatePosting, Posting } from '../src/core/types';
import { body, DAY, loadFixture } from './helpers';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * DAY).toISOString();

function posting(id: string, title: string, extra: Partial<Posting> = {}): Posting {
  return { id, title, url: `https://example.com/${id}`, postedAt: daysAgo(10), updatedAt: null, location: '', ...extra };
}

function ghBoard(name: 'greenhouse__anthropic' | 'greenhouse__discord'): Posting[] {
  const fx = loadFixture(name);
  return body<GhBoard>(fx, greenhouse.boardUrl(fx.board)).jobs.map(greenhouse.posting);
}

describe('verdict thresholds', () => {
  it('pins the documented values', () => {
    expect([FRESH_MAX_DAYS, LONG_OPEN_DAYS, REFRESH_MIN_DAYS]).toEqual([30, 90, 30]);
  });

  it.each([
    [0, 'fresh', 'Fresh'],
    [29, 'fresh', 'Fresh'],
    [30, 'open-a-while', 'Open a while'],
    [89, 'open-a-while', 'Open a while'],
    [90, 'long-open', 'Long-open'],
    [3967, 'long-open', 'Long-open'],
  ])('%i days -> %s', (days, kind, label) => {
    expect(verdictFor('greenhouse', days, [], null)).toMatchObject({ kind, label });
  });

  it('says "Created" for Lever, whose date is when the posting was created', () => {
    expect(verdictFor('lever', 3967, [], null).summary).toBe('Created 3,967 days ago.');
    expect(verdictFor('ashby', 1, [], null).summary).toBe('First posted yesterday.');
    expect(verdictFor('greenhouse', 0, [], null).summary).toBe('First posted today.');
  });

  it('adds repeated postings and a real refresh as facts, never as a judgement', () => {
    const dup = (reason: DuplicatePosting['reason']): DuplicatePosting => ({ id: 'x', title: 't', url: '', location: '', postedAt: null, reason, sameOpening: reason === 'same-opening' });
    const v = verdictFor('greenhouse', 247, [dup('same-title'), dup('same-title'), dup('same-opening'), dup('other-level')], {
      updatedAt: daysAgo(1),
      daysAfterPosted: 246,
      sameHourCount: 1,
      bulk: false,
      refreshed: true,
    });
    expect(v.summary).toBe('First posted 247 days ago. 2 other open postings have the same title. 1 posting under another title is the same Greenhouse job. Updated 246 days after it was first posted.');
    expect(v.summary).not.toMatch(/fake|ghost|scam/i);
    // The panel shows the age as its headline and only the remaining sentences below it.
    expect(v.facts).toEqual(['2 other open postings have the same title.', '1 posting under another title is the same Greenhouse job.', 'Updated 246 days after it was first posted.']);
    expect(verdictFor('lever', 10, [], null).facts).toEqual([]);
  });

  it('has an explicit unknown state', () => {
    expect(verdictFor('ashby', null, [], null)).toMatchObject({ kind: 'unknown', label: 'Age unknown' });
  });
});

describe('ageInDays', () => {
  it('counts whole days and tolerates bad input', () => {
    expect(ageInDays(daysAgo(247.9), NOW)).toBe(247);
    expect(ageInDays('2026-12-19T16:47:23-05:00', Date.parse('2026-12-19T22:01:31Z'))).toBe(0);
    expect(ageInDays(new Date(NOW + DAY).toISOString(), NOW)).toBe(0);
    expect(ageInDays(null, NOW)).toBeNull();
    expect(ageInDays('garbage', NOW)).toBeNull();
  });
});

describe('updateInfo (Greenhouse updated_at)', () => {
  it('uses a batch threshold of 10% of the board, between 3 and 10 postings', () => {
    expect([bulkThreshold(1), bulkThreshold(23), bulkThreshold(50), bulkThreshold(727)]).toEqual([3, 3, 5, 10]);
  });

  it('recognizes the board-wide edit on the recorded Anthropic board', () => {
    const board = ghBoard('greenhouse__anthropic');
    const ae = board.find((p) => p.id === '4461450008')!;
    expect(ae.postedAt).toBe('2024-12-20T13:53:38-05:00');
    expect(ae.updatedAt).toBe('2026-12-10T15:06:58-05:00');
    expect(updateInfo(ae, board)).toEqual({ updatedAt: ae.updatedAt, daysAfterPosted: 720, sameHourCount: 570, bulk: true, refreshed: false });
  });

  it('on real boards, most "updated long after posting" cases are batch edits', () => {
    const board = ghBoard('greenhouse__anthropic');
    const infos = board.map((p) => updateInfo(p, board)!);
    expect(board).toHaveLength(727);
    expect(infos.filter((u) => u.daysAfterPosted >= REFRESH_MIN_DAYS)).toHaveLength(466);
    expect(infos.filter((u) => u.bulk)).toHaveLength(614);
    expect(infos.filter((u) => u.refreshed)).toHaveLength(25);

    const discord = ghBoard('greenhouse__discord');
    const refreshed = discord.filter((p) => updateInfo(p, discord)!.refreshed);
    expect(refreshed.map((p) => p.title)).toEqual(['Staff Technical Program Manager, Security + IT']);
  });

  it('does not call a same-day edit a refresh', () => {
    const p = posting('1', 'Engineer', { postedAt: daysAgo(10), updatedAt: daysAgo(9.5) });
    expect(updateInfo(p, [p])).toMatchObject({ daysAfterPosted: 0, bulk: false, refreshed: false });
  });

  it('needs both dates', () => {
    expect(updateInfo(posting('1', 'x', { updatedAt: null }), [])).toBeNull();
  });
});

describe('findDuplicates', () => {
  it('sorts same title first, then same opening, then other levels, oldest first within each', () => {
    const t = posting('t', 'Senior Software Engineer', { internalJobId: 7 });
    const board = [
      t,
      posting('a', 'Software Engineer II', { postedAt: daysAgo(5) }),
      posting('b', 'Sr. Software Engineer - Remote', { postedAt: daysAgo(3) }),
      posting('c', 'Senior Software Engineer', { postedAt: daysAgo(40) }),
      posting('d', 'Platform Engineer', { internalJobId: 7 }),
      posting('e', 'Senior Product Designer'),
      posting('f', 'Senior Software Engineer', { postedAt: null, internalJobId: 7 }),
    ];
    expect(findDuplicates(t, board).map((d) => [d.id, d.reason, d.sameOpening])).toEqual([
      ['c', 'same-title', false],
      ['b', 'same-title', false],
      ['f', 'same-title', true],
      ['d', 'same-opening', true],
      ['a', 'other-level', false],
    ]);
  });

  it('finds the Applied AI Architect postings on the recorded Anthropic board', () => {
    const board = ghBoard('greenhouse__anthropic');
    const t = board.find((p) => p.id === '4461444008')!;
    const d = findDuplicates(t, board);
    expect(d.filter((x) => x.reason === 'same-title').map((x) => x.location)).toEqual(['Munich, Germany', 'London, UK', 'Milan, Italy', 'Paris, France', 'Zürich, CH', 'London, UK']);
  });

  it('a Greenhouse internal_job_id can carry different titles', () => {
    const board = ghBoard('greenhouse__anthropic');
    const t = board.find((p) => p.id === '4461450008')!;
    expect(findDuplicates(t, board)).toEqual([expect.objectContaining({ title: 'Account Executive, Startups', reason: 'same-opening', sameOpening: true })]);
  });
});

describe('companyStats', () => {
  it('counts open roles, 90+ day postings and the median age', () => {
    const board = [0, 10, 89, 90, 400].map((d, i) => posting(String(i), 'x', { postedAt: daysAgo(d) }));
    board.push(posting('n', 'undated', { postedAt: null }));
    expect(companyStats(board, NOW)).toEqual({ openRoles: 6, longOpen: 2, dated: 5, medianAgeDays: 89 });
    expect(companyStats([], NOW)).toEqual({ openRoles: 0, longOpen: 0, dated: 0, medianAgeDays: null });
  });

  it('matches the recorded Anthropic board', () => {
    const fx = loadFixture('greenhouse__anthropic');
    expect(companyStats(ghBoard('greenhouse__anthropic'), Date.parse(fx.recordedAt))).toEqual({ openRoles: 727, longOpen: 282, dated: 727, medianAgeDays: 64 });
  });
});
