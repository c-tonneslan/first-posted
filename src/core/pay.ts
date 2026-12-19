import type { PayInfo, PayInterval, PayRange } from './types';

// ---------------------------------------------------------------- structured fields

export interface GreenhousePayInputRange {
  min_cents: number | null;
  max_cents: number | null;
  currency_type: string | null;
  title?: string | null;
}

function intervalFromLabel(label: string): PayInterval {
  if (/hour/i.test(label)) return 'hour';
  if (/month/i.test(label)) return 'month';
  if (/week/i.test(label)) return 'week';
  if (/annual|year|salary/i.test(label)) return 'year';
  return 'unknown';
}

function validRange(min: unknown, max: unknown): min is number {
  return typeof min === 'number' && typeof max === 'number' && Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min;
}

/** Greenhouse `pay_input_ranges` (returned with `?pay_transparency=true`). Amounts are in cents. */
export function payFromGreenhouse(ranges: GreenhousePayInputRange[] | null | undefined): PayInfo | null {
  const out: PayRange[] = [];
  for (const r of ranges ?? []) {
    if (r.min_cents === null || r.max_cents === null) continue;
    const min = r.min_cents / 100;
    const max = r.max_cents / 100;
    if (!validRange(min, max)) continue;
    const label = (r.title ?? '').trim().replace(/:$/, '');
    const range: PayRange = { min, max, currency: (r.currency_type ?? '').toUpperCase(), interval: intervalFromLabel(label) };
    if (label) range.label = label;
    out.push(range);
  }
  return out.length ? { source: 'greenhouse_pay_input_ranges', ranges: out } : null;
}

export interface LeverSalaryRange {
  min?: number;
  max?: number;
  currency?: string;
  interval?: string;
}

const LEVER_INTERVALS: Record<string, PayInterval> = {
  'per-year-salary': 'year',
  'per-month-salary': 'month',
  'per-week-salary': 'week',
  'per-hour-wage': 'hour',
};

/** Lever `salaryRange`, e.g. `{ min: 196000, max: 242000, currency: "USD", interval: "per-year-salary" }`. */
export function payFromLever(sr: LeverSalaryRange | null | undefined): PayInfo | null {
  if (!sr || !validRange(sr.min, sr.max)) return null;
  const interval = LEVER_INTERVALS[sr.interval ?? ''] ?? 'unknown';
  const range: PayRange = { min: sr.min, max: sr.max!, currency: (sr.currency ?? '').toUpperCase(), interval };
  if (interval === 'unknown' && sr.interval) range.label = sr.interval;
  return { source: 'lever_salary_range', ranges: [range] };
}

export interface AshbyCompComponent {
  compensationType: string;
  interval?: string | null;
  currencyCode?: string | null;
  minValue: number | null;
  maxValue: number | null;
}

export interface AshbyCompensation {
  compensationTiers?: Array<{ title?: string | null; components: AshbyCompComponent[] }>;
  summaryComponents?: AshbyCompComponent[];
}

const ASHBY_INTERVALS: Record<string, PayInterval> = { '1 YEAR': 'year', '1 MONTH': 'month', '1 WEEK': 'week', '1 HOUR': 'hour' };

function ashbySalary(c: AshbyCompComponent, label?: string | null): PayRange | null {
  if (c.compensationType !== 'Salary' || !validRange(c.minValue, c.maxValue)) return null;
  const r: PayRange = {
    min: c.minValue,
    max: c.maxValue!,
    currency: (c.currencyCode ?? '').toUpperCase(),
    interval: ASHBY_INTERVALS[c.interval ?? ''] ?? 'unknown',
  };
  if (label?.trim()) r.label = label.trim();
  return r;
}

/**
 * Ashby `compensation` (returned with `?includeCompensation=true`). Salary
 * components only; equity, bonus and commission are left out. Employers who
 * turned off `shouldDisplayCompensationOnJobPostings` are respected: nothing is
 * shown that the job page itself hides.
 */
export function payFromAshby(comp: AshbyCompensation | null | undefined, shouldDisplay: boolean): PayInfo | null {
  if (!comp || !shouldDisplay) return null;
  const tiers = comp.compensationTiers ?? [];
  let ranges: PayRange[] = [];
  if (tiers.length > 1) {
    for (const t of tiers) for (const c of t.components) ranges.push(...[ashbySalary(c, t.title)].filter((r): r is PayRange => !!r));
  }
  if (!ranges.length) ranges = (comp.summaryComponents ?? []).map((c) => ashbySalary(c, tiers.length === 1 ? tiers[0]!.title : null)).filter((r): r is PayRange => !!r);
  return ranges.length ? { source: 'ashby_compensation', ranges: dedupe(ranges) } : null;
}

// ---------------------------------------------------------------- description text

/** Words that must appear near a range for it to count as pay. */
const PAY_CONTEXT = /\b(salary|salaries|pay|compensation|base|wages?|ote|on[- ]target|earnings|hourly|annual(?:ly)?|per (?:year|hour|annum)|range for this|pay range|pay transparency)\b/i;
/** Words right after a range that mean it is not pay (deal sizes, funding, revenue). */
const NOT_PAY_AFTER = /^\s*(?:\+|plus)?\s*(?:million|billion|mm\b|bn\b|m\b|b\b|in (?:revenue|funding|sales|arr|pipeline)|arr\b|revenue|funding|deals?\b|quota|contracts?\b|budget|accounts?\b|raised|valuation)/i;

const AMOUNT = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s?([kK])?`;
const SEP = String.raw`\s*(?:-|–|—|to|and)\s*`;
/** "$150,000 - $200,000", "$150K–$200K", "$150,000 to 200,000", "USD $45 - $55". */
/** "$28/hour to $47/hour": a unit after the first amount too. */
const FIRST_UNIT = String.raw`(?:\s?(\/\s?(?:hour|hr|year|yr|month|mo)\b))?`;
const RANGE_RE = new RegExp(String.raw`(?:(USD|CAD|AUD|US)\s?)?\$\s?${AMOUNT}${FIRST_UNIT}${SEP}(?:(?:USD|CAD|AUD|US)\s?)?\$?\s?${AMOUNT}`, 'g');

const HOURLY = /^[\s,.]*(?:usd|cad|aud)?\s*(?:\/\s?(?:hr|hour)\b|per\s+hour|an\s+hour|hourly|p\/h)/i;
const YEARLY = /^[\s,.]*(?:usd|cad|aud)?\s*(?:\/\s?(?:yr|year|annum)\b|per\s+(?:year|annum)|a\s+year|annually|annual)/i;
const MONTHLY = /^[\s,.]*(?:usd|cad|aud)?\s*(?:\/\s?(?:mo|month)\b|per\s+month|a\s+month|monthly)/i;
const CURRENCY_AFTER = /^\s*(USD|CAD|AUD)\b/;

function toNumber(digits: string, k: string | undefined): number {
  const n = Number(digits.replace(/,/g, ''));
  return k ? n * 1000 : n;
}

/**
 * Find explicit dollar pay ranges in a job description, the kind US pay
 * transparency laws require ("The base salary range for this role is $150,000
 * - $200,000"). Deliberately conservative: it only accepts
 *
 * - a range of two dollar amounts (single figures are ignored),
 * - with a pay word (salary, compensation, base, OTE, hourly, …) within 200
 *   characters before or 80 after,
 * - not followed by million/billion/ARR/revenue/funding/deals,
 * - min ≤ max ≤ 4 × min,
 * - and either a yearly amount between $15,000 and $2,000,000 or an hourly
 *   amount between $7 and $500 that the text calls hourly.
 *
 * Anything else returns nothing rather than a guess.
 */
export function extractPayFromText(text: string): PayInfo | null {
  const found: PayRange[] = [];
  for (const m of text.matchAll(RANGE_RE)) {
    const [whole, cur1, a, ak, firstUnit, b, bk] = m;
    const start = m.index;
    const end = start + whole.length;
    const after = text.slice(end, end + 60);
    if (NOT_PAY_AFTER.test(after)) continue;
    const around = text.slice(Math.max(0, start - 200), Math.min(text.length, end + 80));
    if (!PAY_CONTEXT.test(around)) continue;

    // "$150-200K": the k on the second number applies to both.
    const kA = ak ?? (bk && Number(a!.replace(/,/g, '')) < 1000 ? bk : undefined);
    const min = toNumber(a!, kA);
    const max = toNumber(b!, bk);
    if (!(min > 0 && max >= min && max <= min * 4)) continue;

    const unitText = firstUnit ? `${firstUnit} ` : after;
    let interval: PayInterval;
    if (HOURLY.test(unitText) || (firstUnit && HOURLY.test(after))) interval = 'hour';
    else if (MONTHLY.test(unitText)) interval = 'month';
    else if (YEARLY.test(unitText)) interval = 'year';
    else interval = min >= 15_000 ? 'year' : 'unknown';

    if (interval === 'year' && (min < 15_000 || max > 2_000_000)) continue;
    if (interval === 'hour' && (min < 7 || max > 500)) continue;
    if (interval === 'month' && (min < 1_000 || max > 100_000)) continue;
    if (interval === 'unknown') continue;

    const code = CURRENCY_AFTER.exec(after)?.[1] ?? (cur1 === 'US' ? 'USD' : cur1);
    found.push({ min, max, currency: code ?? '$', interval });
  }
  const ranges = dedupe(found);
  return ranges.length ? { source: 'description', ranges } : null;
}

function dedupe(ranges: PayRange[]): PayRange[] {
  const seen = new Set<string>();
  return ranges.filter((r) => {
    const k = `${r.min}|${r.max}|${r.interval}|${r.currency}|${r.label ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---------------------------------------------------------------- formatting

const INTERVAL_SUFFIX: Record<PayInterval, string> = { year: '/ year', month: '/ month', week: '/ week', hour: '/ hour', unknown: '' };

function money(n: number, currency: string, digits: number): string {
  const num = n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  switch (currency) {
    case 'USD':
    case '$':
    case '':
      return `$${num}`;
    case 'CAD':
      return `CA$${num}`;
    case 'AUD':
      return `A$${num}`;
    case 'GBP':
      return `£${num}`;
    case 'EUR':
      return `€${num}`;
    default:
      return `${num} ${currency}`;
  }
}

/** "$222,800 – $290,000 USD / year", "$47 / hour". */
export function formatPayRange(r: PayRange): string {
  // Cents on one end mean cents on both: "$53.00 – $62.50".
  const digits = r.min % 1 === 0 && r.max % 1 === 0 ? 0 : 2;
  const amount = r.min === r.max ? money(r.min, r.currency, digits) : `${money(r.min, r.currency, digits)} – ${money(r.max, r.currency, digits)}`;
  // "$" alone is ambiguous, so USD is spelled out; CA$, A$, £ and € already say which currency.
  const code = r.currency === 'USD' ? ' USD' : '';
  const suffix = INTERVAL_SUFFIX[r.interval];
  return `${amount}${code}${suffix ? ` ${suffix}` : ''}`;
}
