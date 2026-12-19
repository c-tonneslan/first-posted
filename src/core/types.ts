/** Which applicant tracking system a job lives on. */
export type Ats = 'greenhouse' | 'lever' | 'ashby';

/** Enough to identify one job posting through its ATS's public API. */
export interface JobRef {
  ats: Ats;
  /** Greenhouse board token, Lever company slug, or Ashby job board name. */
  board: string;
  /** Greenhouse numeric job post id (as a string), or a Lever/Ashby UUID. */
  id: string;
}

/** Where a pay range came from. Shown in the panel so the user can judge it. */
export type PaySource =
  | 'greenhouse_pay_input_ranges'
  | 'lever_salary_range'
  | 'ashby_compensation'
  | 'description';

export type PayInterval = 'year' | 'month' | 'week' | 'hour' | 'unknown';

export interface PayRange {
  min: number;
  max: number;
  /** ISO 4217 code when the source states one, e.g. "USD". */
  currency: string;
  interval: PayInterval;
  /** For Greenhouse/Ashby, the employer's own label for the range ("Annual Salary:", "US Remote"). */
  label?: string;
}

export interface PayInfo {
  source: PaySource;
  ranges: PayRange[];
}

/**
 * One posting, normalized across the three ATSes. Dates are ISO strings.
 * Only fields that every ATS's API was actually seen to return are required.
 */
export interface Posting {
  id: string;
  title: string;
  url: string;
  /**
   * Greenhouse `first_published`, Lever `createdAt`, Ashby `publishedAt`.
   * Null if the API left it out.
   */
  postedAt: string | null;
  /** Greenhouse `updated_at`. Lever and Ashby don't expose one. */
  updatedAt: string | null;
  location: string;
  /** Greenhouse `internal_job_id`: postings sharing it are the same job opening posted more than once. */
  internalJobId?: number;
}

/** The target posting, with the extra detail only fetched for the job being viewed. */
export interface PostingDetail extends Posting {
  pay: PayInfo | null;
  /** Plain-text description, used for pay extraction only; not cached in reports. */
  descriptionText?: string;
}

export type VerdictKind = 'fresh' | 'open-a-while' | 'long-open' | 'unknown';

export interface Verdict {
  kind: VerdictKind;
  label: string;
  /** A few short factual sentences, starting with the posting age. */
  summary: string;
  /** The sentences after the first, for the panel, where the age is already the headline. */
  facts: string[];
}

export interface UpdateInfo {
  updatedAt: string;
  /** Whole days between first posted and last updated. */
  daysAfterPosted: number;
  /**
   * How many postings on the board (including this one) were updated within an
   * hour of this one. A large number means a board-wide edit, not a repost.
   */
  sameHourCount: number;
  bulk: boolean;
  /** updatedAt is at least REFRESH_MIN_DAYS after postedAt and not a bulk edit. */
  refreshed: boolean;
}

export interface DuplicatePosting {
  id: string;
  title: string;
  url: string;
  location: string;
  postedAt: string | null;
  /**
   * `same-title`: same normalized title. `same-opening`: different title, same
   * Greenhouse internal_job_id. `other-level`: same title once seniority is removed.
   */
  reason: 'same-title' | 'same-opening' | 'other-level';
  /** Same Greenhouse internal_job_id as the target (any reason). */
  sameOpening: boolean;
}

export interface CompanyStats {
  /** Postings on the board, including this one. */
  openRoles: number;
  /** Postings first posted at least LONG_OPEN_DAYS (90) days ago. */
  longOpen: number;
  /** Postings with a posted date (the denominator for longOpen). */
  dated: number;
  /** Median age in days over dated postings, or null if none are dated. */
  medianAgeDays: number | null;
}

export interface JobReport {
  ref: JobRef;
  title: string;
  company: string;
  url: string;
  location: string;
  postedAt: string | null;
  ageDays: number | null;
  /** Which API field `postedAt` came from, for the panel's footnote. */
  postedField: string;
  update: UpdateInfo | null;
  duplicates: DuplicatePosting[];
  companyStats: CompanyStats;
  pay: PayInfo | null;
  verdict: Verdict;
  /** Epoch ms the report was computed at; ages are relative to this. */
  computedAt: number;
}
