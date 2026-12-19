import { roleKey, titleKey } from './titles';
import type { Ats, CompanyStats, DuplicatePosting, Posting, UpdateInfo, Verdict } from './types';

export const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Verdict thresholds, in days since first posted. README "Verdict" table mirrors these. */
export const FRESH_MAX_DAYS = 30; // age < 30: Fresh
export const LONG_OPEN_DAYS = 90; // age >= 90: Long-open; in between: Open a while
/** An update at least this long after first posting is called out (Greenhouse only). */
export const REFRESH_MIN_DAYS = 30;
/** An update shared, within an hour, by at least this share of the board is a board-wide edit. */
export const BULK_SHARE = 0.1;
export const BULK_MIN_COUNT = 3;

export function ageInDays(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / DAY_MS));
}

/**
 * Other postings on the same board that look like the same job:
 *
 * - `same-opening`: Greenhouse postings with the same `internal_job_id` (one
 *   job opening posted several times, usually per location).
 * - `same-title`: the same `titleKey` (see titles.ts).
 * - `other-level`: the same role at another seniority (`roleKey` matches,
 *   `titleKey` doesn't).
 *
 * Sorted by reason, then oldest first.
 */
export function findDuplicates(target: Posting, board: Posting[]): DuplicatePosting[] {
  const tKey = titleKey(target.title, target.location);
  const rKey = roleKey(target.title, target.location);
  const out: DuplicatePosting[] = [];
  for (const p of board) {
    if (p.id === target.id) continue;
    let reason: DuplicatePosting['reason'] | null = null;
    if (target.internalJobId !== undefined && p.internalJobId === target.internalJobId) reason = 'same-opening';
    else if (titleKey(p.title, p.location) === tKey) reason = 'same-title';
    else if (roleKey(p.title, p.location) === rKey) reason = 'other-level';
    if (reason) out.push({ id: p.id, title: p.title, url: p.url, location: p.location, postedAt: p.postedAt, reason });
  }
  const order = { 'same-opening': 0, 'same-title': 1, 'other-level': 2 } as const;
  return out.sort((a, b) => order[a.reason] - order[b.reason] || (Date.parse(a.postedAt ?? '') || Infinity) - (Date.parse(b.postedAt ?? '') || Infinity));
}

export function companyStats(board: Posting[], now: number): CompanyStats {
  const ages = board.map((p) => ageInDays(p.postedAt, now)).filter((a): a is number => a !== null).sort((a, b) => a - b);
  const mid = Math.floor(ages.length / 2);
  return {
    openRoles: board.length,
    longOpen: ages.filter((a) => a >= LONG_OPEN_DAYS).length,
    dated: ages.length,
    medianAgeDays: ages.length === 0 ? null : ages.length % 2 ? ages[mid]! : Math.round((ages[mid - 1]! + ages[mid]!) / 2),
  };
}

/**
 * Greenhouse's `updated_at` changes whenever anything about a posting is
 * saved, including board-wide edits that touch every job at once (on the
 * recorded Anthropic board, 568 of 727 postings share one timestamp). So an
 * update only counts as `refreshed` when it is at least REFRESH_MIN_DAYS after
 * first posting and was not shared by a large part of the board.
 */
export function updateInfo(target: Posting, board: Posting[]): UpdateInfo | null {
  if (!target.updatedAt || !target.postedAt) return null;
  const updated = Date.parse(target.updatedAt);
  const posted = Date.parse(target.postedAt);
  if (!Number.isFinite(updated) || !Number.isFinite(posted)) return null;
  const others = board.filter((p) => p.id !== target.id && p.updatedAt && Math.abs(Date.parse(p.updatedAt) - updated) <= HOUR_MS).length;
  const sameHourCount = others + 1;
  const boardSize = Math.max(board.length, 1);
  const bulk = others >= BULK_MIN_COUNT - 1 && sameHourCount >= BULK_SHARE * boardSize;
  const daysAfterPosted = Math.max(0, Math.floor((updated - posted) / DAY_MS));
  return { updatedAt: target.updatedAt, daysAfterPosted, sameHourCount, bulk, refreshed: !bulk && daysAfterPosted >= REFRESH_MIN_DAYS };
}

/** "First published 247 days ago" etc., using each API's own word for the date. */
export function postedPhrase(ats: Ats, days: number): string {
  const when = days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days.toLocaleString('en-US')} days ago`;
  return `${ats === 'lever' ? 'Created' : 'First posted'} ${when}`;
}

export function verdictFor(ats: Ats, ageDays: number | null, duplicates: DuplicatePosting[], update: UpdateInfo | null): Verdict {
  if (ageDays === null) {
    return { kind: 'unknown', label: 'Age unknown', summary: 'The API returned no posting date for this job.' };
  }
  const sentences = [`${postedPhrase(ats, ageDays)}.`];
  const sameTitle = duplicates.filter((d) => d.reason !== 'other-level').length;
  if (sameTitle === 1) sentences.push('1 other open posting has the same title.');
  else if (sameTitle > 1) sentences.push(`${sameTitle.toLocaleString('en-US')} other open postings have the same title.`);
  if (update?.refreshed) sentences.push(`Updated ${update.daysAfterPosted.toLocaleString('en-US')} days after it was first posted.`);
  const summary = sentences.join(' ');

  if (ageDays < FRESH_MAX_DAYS) return { kind: 'fresh', label: 'Fresh', summary };
  if (ageDays < LONG_OPEN_DAYS) return { kind: 'open-a-while', label: 'Open a while', summary };
  return { kind: 'long-open', label: 'Long-open', summary };
}
