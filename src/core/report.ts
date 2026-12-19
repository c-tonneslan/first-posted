import { ageInDays, companyStats, findDuplicates, updateInfo, verdictFor } from './analysis';
import { ashby, ATS_NAME, greenhouse, lever, POSTED_FIELD, type AshbyBoard, type GhBoard, type GhJobDetail, type LeverPosting } from './ats';
import { ApiError, type JsonClient } from './client';
import { jobPageUrl } from './route';
import type { Ats, JobRef, JobReport, PayInfo, Posting, PostingDetail } from './types';

/** A posting in a cached board index. Lever and Ashby lists carry pay, so it is computed once per board. */
export interface IndexedPosting extends Posting {
  pay?: PayInfo | null;
}

/** Everything the extension keeps about a board: no descriptions, just what the panel needs. */
export interface BoardIndex {
  ats: Ats;
  board: string;
  /** Greenhouse `company_name`; Lever and Ashby don't return one, so it is the board name there. */
  company: string;
  postings: IndexedPosting[];
}

/** Optional cache for board indexes, so a second job on the same board skips the big list request. */
export interface BoardStore {
  get(ats: Ats, board: string): Promise<BoardIndex | null>;
  set(index: BoardIndex): Promise<void>;
}

export interface BuildOptions {
  now?: number;
  boards?: BoardStore;
}

function notListed(ref: JobRef): ApiError {
  return new ApiError(
    'not_found',
    `This job isn't on ${ref.board}'s public ${ATS_NAME[ref.ats]} board. It may have been closed, filled or unlisted.`,
    404,
  );
}

async function orNotListed<T>(ref: JobRef, p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (err) {
    throw err instanceof ApiError && err.kind === 'not_found' ? notListed(ref) : err;
  }
}

function stripDetail(d: PostingDetail): IndexedPosting {
  const rest: IndexedPosting & { descriptionText?: string } = { ...d };
  delete rest.descriptionText;
  return rest;
}

async function loadBoard(client: JsonClient, ref: JobRef): Promise<BoardIndex> {
  switch (ref.ats) {
    case 'greenhouse': {
      const data = await client.get<GhBoard>(greenhouse.boardUrl(ref.board));
      const jobs = data.jobs ?? [];
      return { ats: 'greenhouse', board: ref.board, company: jobs.find((j) => j.company_name)?.company_name ?? ref.board, postings: jobs.map(greenhouse.posting) };
    }
    case 'lever': {
      const data = await client.get<LeverPosting[]>(lever.boardUrl(ref.board));
      return { ats: 'lever', board: ref.board, company: ref.board, postings: (Array.isArray(data) ? data : []).map((p) => stripDetail(lever.detail(p))) };
    }
    case 'ashby': {
      const data = await client.get<AshbyBoard>(ashby.boardUrl(ref.board));
      const jobs = (data.jobs ?? []).filter((j) => j.isListed !== false);
      return { ats: 'ashby', board: ref.board, company: ref.board, postings: jobs.map((j) => stripDetail(ashby.detail(j))) };
    }
  }
}

/**
 * Build the panel's report for one job. Requests, at most:
 *
 * - Greenhouse: the board list, then the job with `?pay_transparency=true`.
 * - Lever: the board list (it includes salaryRange and descriptions). If the
 *   job isn't in it, the single posting.
 * - Ashby: the board list. There is no public single-job endpoint.
 *
 * With a BoardStore, a cached board list is reused, so Lever and Ashby need no
 * request at all for a second job on the same board, and Greenhouse needs one.
 */
export async function buildReport(client: JsonClient, ref: JobRef, opts: BuildOptions = {}): Promise<JobReport> {
  const now = opts.now ?? Date.now();
  let index = (await opts.boards?.get(ref.ats, ref.board)) ?? null;
  let fresh = false;
  if (!index) {
    index = await loadBoard(client, ref);
    fresh = true;
    await opts.boards?.set(index);
  }

  let target: IndexedPosting | undefined = index.postings.find((p) => p.id === ref.id);
  let pay: PayInfo | null = target?.pay ?? null;

  if (ref.ats === 'greenhouse') {
    const detail = greenhouse.detail(await orNotListed(ref, client.get<GhJobDetail>(greenhouse.jobUrl(ref.board, ref.id))));
    target = { ...detail };
    pay = detail.pay;
  } else if (!target && ref.ats === 'lever') {
    // Not in the list: either unlisted, or the cached list is older than the job.
    const p = await orNotListed(ref, client.get<LeverPosting>(lever.jobUrl(ref.board, ref.id)));
    const detail = lever.detail(p);
    target = detail;
    pay = detail.pay;
  } else if (!target && ref.ats === 'ashby' && !fresh) {
    // The cached list may predate this job; fetch it once more before giving up.
    index = await loadBoard(client, ref);
    await opts.boards?.set(index);
    target = index.postings.find((p) => p.id === ref.id);
    pay = target?.pay ?? null;
  }
  if (!target) throw notListed(ref);

  // The board list is the comparison set; make sure the target is in it exactly once.
  const board = [...index.postings.filter((p) => p.id !== target.id), target];
  const ageDays = ageInDays(target.postedAt, now);
  const duplicates = findDuplicates(target, board);
  const update = ref.ats === 'greenhouse' ? updateInfo(target, board) : null;

  return {
    ref,
    title: target.title,
    company: index.company,
    url: target.url || jobPageUrl(ref),
    location: target.location,
    postedAt: target.postedAt,
    ageDays,
    postedField: POSTED_FIELD[ref.ats],
    update,
    duplicates,
    companyStats: companyStats(board, now),
    pay,
    verdict: verdictFor(ref.ats, ageDays, duplicates, update),
    computedAt: now,
  };
}

/** For `gh_jid` pages without a board name: the first candidate board whose API knows this job id. */
export async function resolveGreenhouseBoard(client: JsonClient, id: string, boards: string[]): Promise<JobRef | null> {
  for (const board of boards.slice(0, 3)) {
    try {
      await client.get<GhJobDetail>(greenhouse.jobUrl(board, id));
      return { ats: 'greenhouse', board, id };
    } catch (err) {
      if (err instanceof ApiError && err.kind === 'not_found') continue;
      throw err;
    }
  }
  return null;
}
