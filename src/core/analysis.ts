import { roleKey, titleKey } from './titles';
import type { Ats, CompanyStats, DuplicatePosting, Posting, UpdateInfo, Verdict } from './types';

export const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Verdict thresholds, in days since first posted. README "Verdict" table mirrors these. */
export const FRESH_MAX_DAYS = 30; // age < 30: Fresh
export const LONG_OPEN_DAYS = 90; // age >= 90: Long-open; in between: Open a while
/** An update at least this long after first posting is called out (Greenhouse only). */
export const REFRESH_MIN_DAYS = 30;
/**
 * An update is a batch edit when at least this many postings on the board
 * (including this one) were updated within an hour of it: 10% of the board,
 * but never fewer than 3 or more than 10.
 */
export const BULK_SHARE = 0.1;
export const BULK_MIN_COUNT = 3;
export const BULK_MAX_COUNT = 10;

export function bulkThreshold(boardSize: number): number {
  return Math.min(BULK_MAX_COUNT, Math.max(BULK_MIN_COUNT, Math.ceil(BULK_SHARE * boardSize)));
}

export function ageInDays(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / DAY_MS));
}

/**
 * Other postings on the same board that look like the same job:
 *
 * - `same-title`: the same `titleKey` (see titles.ts).
 * - `same-opening`: a different title, but the same Greenhouse
 *   `internal_job_id`: one job in Greenhouse published as several postings.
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
    const sameOpening = target.internalJobId !== undefined && p.internalJobId === target.internalJobId;
    let reason: DuplicatePosting['reason'] | null = null;
    if (titleKey(p.title, p.location) === tKey) reason = 'same-title';
    else if (sameOpening) reason = 'same-opening';
    else if (roleKey(p.title, p.location) === rKey) reason = 'other-level';
    if (reason) out.push({ id: p.id, title: p.title, url: p.url, location: p.location, postedAt: p.postedAt, reason, sameOpening });
  }
  const order = { 'same-title': 0, 'same-opening': 1, 'other-level': 2 } as const;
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
 * recorded Anthropic board, 570 of 727 postings were updated within the same
 * hour). So an update only counts as `refreshed` when it is at least
 * REFRESH_MIN_DAYS after first posting and was not part of a batch edit.
 */
export function updateInfo(target: Posting, board: Posting[]): UpdateInfo | null {
  if (!target.updatedAt || !target.postedAt) return null;
  const updated = Date.parse(target.updatedAt);
  const posted = Date.parse(target.postedAt);
  if (!Number.isFinite(updated) || !Number.isFinite(posted)) return null;
  const others = board.filter((p) => p.id !== target.id && p.updatedAt && Math.abs(Date.parse(p.updatedAt) - updated) <= HOUR_MS).length;
  const sameHourCount = others + 1;
  const bulk = sameHourCount >= bulkThreshold(board.length);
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
    return { kind: 'unknown', label: 'Age unknown', summary: 'The API returned no posting date for this job.', facts: [] };
  }
  const sentences = [`${postedPhrase(ats, ageDays)}.`];
  const sameTitle = duplicates.filter((d) => d.reason === 'same-title').length;
  const sameOpening = duplicates.filter((d) => d.reason === 'same-opening').length;
  if (sameTitle === 1) sentences.push('1 other open posting has the same title.');
  else if (sameTitle > 1) sentences.push(`${sameTitle.toLocaleString('en-US')} other open postings have the same title.`);
  if (sameOpening === 1) sentences.push('1 posting under another title is the same Greenhouse job.');
  else if (sameOpening > 1) sentences.push(`${sameOpening} postings under other titles are the same Greenhouse job.`);
  if (update?.refreshed) sentences.push(`Updated ${update.daysAfterPosted.toLocaleString('en-US')} days after it was first posted.`);
  const summary = sentences.join(' ');
  const facts = sentences.slice(1);

  if (ageDays < FRESH_MAX_DAYS) return { kind: 'fresh', label: 'Fresh', summary, facts };
  if (ageDays < LONG_OPEN_DAYS) return { kind: 'open-a-while', label: 'Open a while', summary, facts };
  return { kind: 'long-open', label: 'Long-open', summary, facts };
}
