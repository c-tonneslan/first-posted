import type { JobRef } from './types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GH_ID = /^\d{4,15}$/;
/** Board tokens and company slugs seen in the wild: letters, digits, dots, dashes, underscores. */
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

function segments(pathname: string): string[] {
  return pathname
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
}

/**
 * Recognize a job page on one of the hosted job boards this extension supports.
 *
 *   job-boards.greenhouse.io/{board}/jobs/{id}
 *   boards.greenhouse.io/{board}/jobs/{id}
 *   (job-)boards.greenhouse.io/embed/job_app?for={board}&token={id}
 *   jobs.lever.co/{company}/{uuid}[/apply]
 *   jobs.ashbyhq.com/{org}/{uuid}[/application]
 *
 * Returns null for board index pages, search pages and anything else.
 */
export function parseJobUrl(input: string | URL): JobRef | null {
  let url: URL;
  try {
    url = typeof input === 'string' ? new URL(input) : input;
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  const parts = segments(url.pathname);

  if (host === 'job-boards.greenhouse.io' || host === 'boards.greenhouse.io') {
    if (parts[0] === 'embed' && parts[1] === 'job_app') {
      const board = url.searchParams.get('for') ?? '';
      const id = url.searchParams.get('token') ?? '';
      return SLUG.test(board) && GH_ID.test(id) ? { ats: 'greenhouse', board, id } : null;
    }
    const [board, jobs, id] = parts;
    if (board && jobs === 'jobs' && id && SLUG.test(board) && GH_ID.test(id)) return { ats: 'greenhouse', board, id };
    return null;
  }

  if (host === 'jobs.lever.co') {
    const [company, id, rest] = parts;
    if (company && id && SLUG.test(company) && UUID.test(id) && (rest === undefined || rest === 'apply')) {
      return { ats: 'lever', board: company, id: id.toLowerCase() };
    }
    return null;
  }

  if (host === 'jobs.ashbyhq.com') {
    const [org, id, rest] = parts;
    if (org && id && UUID.test(id) && (rest === undefined || rest === 'application') && org.length <= 100) {
      return { ats: 'ashby', board: org, id: id.toLowerCase() };
    }
    return null;
  }

  return null;
}

/** Stable key for caches and DOM hosts. Board names are case-insensitive on all three ATSes. */
export function refKey(ref: JobRef): string {
  return `${ref.ats}:${ref.board.toLowerCase()}:${ref.id.toLowerCase()}`;
}

/** The public job page for a ref, used for links in the panel. */
export function jobPageUrl(ref: JobRef): string {
  const board = encodeURIComponent(ref.board);
  switch (ref.ats) {
    case 'greenhouse':
      return `https://job-boards.greenhouse.io/${board}/jobs/${ref.id}`;
    case 'lever':
      return `https://jobs.lever.co/${board}/${ref.id}`;
    case 'ashby':
      return `https://jobs.ashbyhq.com/${board}/${ref.id}`;
  }
}

export function isValidRef(x: unknown): x is JobRef {
  if (!x || typeof x !== 'object') return false;
  const r = x as Record<string, unknown>;
  if (typeof r.board !== 'string' || typeof r.id !== 'string' || r.board.length === 0 || r.board.length > 100) return false;
  switch (r.ats) {
    case 'greenhouse':
      return SLUG.test(r.board) && GH_ID.test(r.id);
    case 'lever':
      return SLUG.test(r.board) && UUID.test(r.id);
    case 'ashby':
      return UUID.test(r.id);
    default:
      return false;
  }
}
