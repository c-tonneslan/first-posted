/**
 * The three public job-board APIs: URLs, the raw response shapes (only the
 * fields this extension reads), and normalizers into `Posting`.
 *
 * Every field named here was seen in real responses recorded into
 * test/fixtures/ (see scripts/record-fixtures.ts).
 */
import { htmlToText } from './html';
import {
  extractPayFromText,
  payFromAshby,
  payFromGreenhouse,
  payFromLever,
  type AshbyCompensation,
  type GreenhousePayInputRange,
  type LeverSalaryRange,
} from './pay';
import type { Ats, JobRef, PayInfo, Posting, PostingDetail } from './types';

const enc = encodeURIComponent;

// ---------------------------------------------------------------- Greenhouse

export interface GhJob {
  id: number;
  internal_job_id?: number;
  title: string;
  absolute_url: string;
  first_published?: string | null;
  updated_at?: string | null;
  location?: { name?: string | null } | null;
  company_name?: string | null;
}

export interface GhJobDetail extends GhJob {
  /** HTML, entity-encoded once more ("&lt;p&gt;"). */
  content?: string;
  pay_input_ranges?: GreenhousePayInputRange[];
}

export interface GhBoard {
  jobs: GhJob[];
}

export const greenhouse = {
  boardUrl: (board: string) => `https://boards-api.greenhouse.io/v1/boards/${enc(board)}/jobs`,
  jobUrl: (board: string, id: string) => `https://boards-api.greenhouse.io/v1/boards/${enc(board)}/jobs/${enc(id)}?pay_transparency=true`,
  posting(j: GhJob): Posting {
    const p: Posting = {
      id: String(j.id),
      title: j.title,
      url: j.absolute_url,
      postedAt: j.first_published ?? null,
      updatedAt: j.updated_at ?? null,
      location: j.location?.name ?? '',
    };
    if (typeof j.internal_job_id === 'number') p.internalJobId = j.internal_job_id;
    return p;
  },
  detail(j: GhJobDetail): PostingDetail {
    const text = j.content ? htmlToText(j.content) : '';
    const pay = payFromGreenhouse(j.pay_input_ranges) ?? (text ? extractPayFromText(text) : null);
    return { ...greenhouse.posting(j), pay, descriptionText: text };
  },
  trim(j: GhJob): GhJob {
    const t: GhJob = {
      id: j.id,
      title: j.title,
      absolute_url: j.absolute_url,
      first_published: j.first_published ?? null,
      updated_at: j.updated_at ?? null,
      location: { name: j.location?.name ?? null },
      company_name: j.company_name ?? null,
    };
    if (j.internal_job_id !== undefined) t.internal_job_id = j.internal_job_id;
    return t;
  },
};

// ---------------------------------------------------------------- Lever

export interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  /** Epoch milliseconds. */
  createdAt?: number;
  categories?: { location?: string; allLocations?: string[]; team?: string; commitment?: string };
  workplaceType?: string;
  salaryRange?: LeverSalaryRange;
  descriptionPlain?: string;
  additionalPlain?: string;
  salaryDescriptionPlain?: string;
  lists?: Array<{ text: string; content: string }>;
}

function leverText(p: LeverPosting): string {
  return [p.descriptionPlain, ...(p.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`), p.additionalPlain, p.salaryDescriptionPlain]
    .filter(Boolean)
    .join('\n');
}

export const lever = {
  boardUrl: (company: string) => `https://api.lever.co/v0/postings/${enc(company)}?mode=json`,
  jobUrl: (company: string, id: string) => `https://api.lever.co/v0/postings/${enc(company)}/${enc(id)}?mode=json`,
  posting(p: LeverPosting): Posting {
    return {
      id: p.id.toLowerCase(),
      title: p.text,
      url: p.hostedUrl,
      postedAt: typeof p.createdAt === 'number' ? new Date(p.createdAt).toISOString() : null,
      updatedAt: null,
      location: p.categories?.allLocations?.join('; ') || p.categories?.location || '',
    };
  },
  detail(p: LeverPosting): PostingDetail {
    const text = leverText(p);
    const pay = payFromLever(p.salaryRange) ?? (text ? extractPayFromText(text) : null);
    return { ...lever.posting(p), pay, descriptionText: text };
  },
  /** Board listings keep only what `posting` reads; the full text is only kept for `keepFull`. */
  trim(p: LeverPosting, keepFull = false): LeverPosting {
    if (keepFull) {
      const { id, text, hostedUrl, createdAt, categories, workplaceType, salaryRange, descriptionPlain, additionalPlain, salaryDescriptionPlain, lists } = p;
      return { id, text, hostedUrl, createdAt, categories, workplaceType, salaryRange, descriptionPlain, additionalPlain, salaryDescriptionPlain, lists } as LeverPosting;
    }
    const t: LeverPosting = { id: p.id, text: p.text, hostedUrl: p.hostedUrl };
    if (p.createdAt !== undefined) t.createdAt = p.createdAt;
    if (p.categories) t.categories = { location: p.categories.location, allLocations: p.categories.allLocations } as LeverPosting['categories'];
    return t;
  },
};

// ---------------------------------------------------------------- Ashby

export interface AshbyJob {
  id: string;
  title: string;
  jobUrl: string;
  publishedAt?: string | null;
  location?: string | null;
  secondaryLocations?: Array<{ location?: string | null }>;
  isListed?: boolean;
  isRemote?: boolean | null;
  workplaceType?: string | null;
  shouldDisplayCompensationOnJobPostings?: boolean;
  compensation?: AshbyCompensation | null;
  descriptionPlain?: string;
}

export interface AshbyBoard {
  jobs: AshbyJob[];
}

export const ashby = {
  boardUrl: (org: string) => `https://api.ashbyhq.com/posting-api/job-board/${enc(org)}?includeCompensation=true`,
  posting(j: AshbyJob): Posting {
    const secondary = (j.secondaryLocations ?? []).map((l) => l.location).filter(Boolean);
    return {
      id: j.id.toLowerCase(),
      title: j.title,
      url: j.jobUrl,
      postedAt: j.publishedAt ?? null,
      updatedAt: null,
      location: [j.location, ...secondary].filter(Boolean).join('; '),
    };
  },
  detail(j: AshbyJob): PostingDetail {
    const text = j.descriptionPlain ?? '';
    const pay: PayInfo | null = payFromAshby(j.compensation, j.shouldDisplayCompensationOnJobPostings === true) ?? (text ? extractPayFromText(text) : null);
    return { ...ashby.posting(j), pay, descriptionText: text };
  },
  trim(j: AshbyJob, keepFull = false): AshbyJob {
    const t: AshbyJob = { id: j.id, title: j.title, jobUrl: j.jobUrl, publishedAt: j.publishedAt ?? null, location: j.location ?? null };
    if (j.secondaryLocations?.length) t.secondaryLocations = j.secondaryLocations.map((l) => ({ location: l.location ?? null }));
    if (j.isListed !== undefined) t.isListed = j.isListed;
    if (keepFull) {
      t.isRemote = j.isRemote ?? null;
      t.workplaceType = j.workplaceType ?? null;
      t.shouldDisplayCompensationOnJobPostings = j.shouldDisplayCompensationOnJobPostings ?? false;
      t.compensation = j.compensation ?? null;
      t.descriptionPlain = j.descriptionPlain ?? '';
    }
    return t;
  },
};

/** Which API field `Posting.postedAt` comes from, per ATS. */
export const POSTED_FIELD: Record<Ats, string> = {
  greenhouse: 'first_published',
  lever: 'createdAt',
  ashby: 'publishedAt',
};

export const ATS_NAME: Record<Ats, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' };

/** API URLs one report needs, in request order. */
export function requestUrls(ref: JobRef): string[] {
  switch (ref.ats) {
    case 'greenhouse':
      return [greenhouse.boardUrl(ref.board), greenhouse.jobUrl(ref.board, ref.id)];
    case 'lever':
      return [lever.boardUrl(ref.board)];
    case 'ashby':
      return [ashby.boardUrl(ref.board)];
  }
}
