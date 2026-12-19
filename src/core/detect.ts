import { parseJobUrl, refKey } from './route';
import type { JobRef } from './types';

/**
 * What the content script collects from an arbitrary page when the user clicks
 * the toolbar button. Only URLs: no page text is read.
 */
export interface PageSnapshot {
  url: string;
  iframeSrcs: string[];
  scriptSrcs: string[];
  linkHrefs: string[];
}

export type Detection =
  /** A job identified from the page URL, an embedded job iframe, or the only job link on the page. */
  | { kind: 'found'; ref: JobRef; via: 'url' | 'iframe' | 'link' }
  /**
   * A Greenhouse job id (`gh_jid`) with no board name on the page. The
   * background worker tries each candidate board against the API and keeps the
   * one that knows this job id; nothing is shown unless the API confirms it.
   */
  | { kind: 'greenhouse-id'; id: string; boards: string[] }
  | { kind: 'ambiguous'; count: number }
  | { kind: 'none' };

const GH_ID = /^\d{4,15}$/;
const SLUG = /^[a-z0-9][a-z0-9._-]{0,99}$/;

function safeUrl(s: string): URL | null {
  try {
    return new URL(s);
  } catch {
    return null;
  }
}

/** Greenhouse board token from an embed script or iframe: `...greenhouse.io/embed/job_board/js?for=airbnb`. */
function greenhouseBoardFrom(src: string): string | null {
  const u = safeUrl(src);
  if (!u || !/(^|\.)greenhouse\.io$/i.test(u.hostname)) return null;
  const board = u.searchParams.get('for');
  return board && SLUG.test(board.toLowerCase()) ? board : null;
}

/** Ashby org from an embed script: `jobs.ashbyhq.com/{org}/embed`. */
function ashbyOrgFrom(src: string): string | null {
  const u = safeUrl(src);
  if (!u || u.hostname.toLowerCase() !== 'jobs.ashbyhq.com') return null;
  const [org, embed] = u.pathname.split('/').filter(Boolean);
  return org && embed === 'embed' ? decodeURIComponent(org) : null;
}

const GENERIC_LABELS = new Set(['www', 'careers', 'career', 'jobs', 'job', 'work', 'boards', 'apply', 'join', 'about', 'company', 'en', 'us', 'app']);
const PUBLIC_SUFFIX_2 = new Set(['co.uk', 'com.au', 'co.jp', 'co.in', 'com.br', 'co.nz', 'com.sg']);

/**
 * Candidate Greenhouse board tokens from a company hostname, most likely first:
 * careers.airbnb.com -> ["airbnb"], stripe.com -> ["stripe"],
 * jobs.example.co.uk -> ["example"]. These are guesses that the background
 * worker verifies against the API before anything is shown.
 */
export function boardGuessesFromHost(hostname: string): string[] {
  const labels = hostname.toLowerCase().split('.').filter(Boolean);
  if (labels.length < 2) return [];
  const last2 = labels.slice(-2).join('.');
  const registrable = PUBLIC_SUFFIX_2.has(last2) && labels.length >= 3 ? labels.at(-3)! : labels.at(-2)!;
  const out = [registrable];
  // A brand sub-domain such as "figma.careers.example.com" is rare; keep it as a second guess.
  for (const l of labels.slice(0, -2)) if (!GENERIC_LABELS.has(l) && l !== registrable) out.push(l);
  return [...new Set(out)].filter((b) => SLUG.test(b)).slice(0, 3);
}

/**
 * Find the job on a page that isn't a hosted job board, in this order:
 *
 * 1. The page URL itself is a supported job page.
 * 2. An embedded Greenhouse application iframe (`embed/job_app?for=…&token=…`).
 * 3. A `gh_jid` query parameter, with the board token from a Greenhouse embed
 *    script or iframe on the page (`?for=board`). If there is none, candidate
 *    boards guessed from the hostname, for the background worker to verify.
 * 4. An `ashby_jid` query parameter with an Ashby embed script.
 * 5. Exactly one distinct link to a supported job page.
 */
export function detectJob(snap: PageSnapshot): Detection {
  const page = safeUrl(snap.url);
  if (!page) return { kind: 'none' };

  const direct = parseJobUrl(page);
  if (direct) return { kind: 'found', ref: direct, via: 'url' };

  for (const src of snap.iframeSrcs) {
    const ref = parseJobUrl(src);
    if (ref) return { kind: 'found', ref, via: 'iframe' };
  }

  const ghJid = page.searchParams.get('gh_jid');
  if (ghJid && GH_ID.test(ghJid)) {
    const boards = [...snap.iframeSrcs, ...snap.scriptSrcs].map(greenhouseBoardFrom).filter((b): b is string => !!b);
    if (boards.length) return { kind: 'found', ref: { ats: 'greenhouse', board: boards[0]!, id: ghJid }, via: 'iframe' };
    const guesses = boardGuessesFromHost(page.hostname);
    if (guesses.length) return { kind: 'greenhouse-id', id: ghJid, boards: guesses };
  }

  const ashbyJid = page.searchParams.get('ashby_jid');
  if (ashbyJid && /^[0-9a-f-]{36}$/i.test(ashbyJid)) {
    const org = [...snap.scriptSrcs, ...snap.iframeSrcs].map(ashbyOrgFrom).find((o): o is string => !!o);
    if (org) return { kind: 'found', ref: { ats: 'ashby', board: org, id: ashbyJid.toLowerCase() }, via: 'iframe' };
  }

  const linked = new Map<string, JobRef>();
  for (const href of snap.linkHrefs) {
    const ref = parseJobUrl(href);
    if (ref) linked.set(refKey(ref), ref);
  }
  if (linked.size === 1) return { kind: 'found', ref: [...linked.values()][0]!, via: 'link' };
  if (linked.size > 1) return { kind: 'ambiguous', count: linked.size };
  return { kind: 'none' };
}
