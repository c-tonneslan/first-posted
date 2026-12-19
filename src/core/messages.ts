import type { PageSnapshot } from './detect';
import type { JobRef, JobReport } from './types';

export type ErrorKind = 'not_found' | 'rate_limit' | 'http' | 'network' | 'unsupported';

export interface SerializedError {
  kind: ErrorKind;
  message: string;
  status?: number;
  /** Epoch ms after which a rate-limited API can be tried again. */
  retryAt?: number;
}

/** Messages from content scripts and the options page to the service worker. */
export type Request =
  | { type: 'job-report'; ref: JobRef; force?: boolean }
  /** A `gh_jid` page with no board name: try each candidate board and report the one the API confirms. */
  | { type: 'resolve-greenhouse'; id: string; boards: string[] }
  | { type: 'open-options' }
  | { type: 'clear-cache' };

/** Messages from the service worker to a tab's content script. */
export type TabMessage = { type: 'check-page' };

export interface PageCheckReply {
  ok: true;
  /** What the content script did with the click. */
  outcome: 'shown' | 'searching' | 'none' | 'ambiguous';
  snapshot?: PageSnapshot;
}

export type Result<T> =
  | { ok: true; data: T; storedAt: number; fromCache: boolean }
  | { ok: false; error: SerializedError };

export type ReportResult = Result<JobReport>;
