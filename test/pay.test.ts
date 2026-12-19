import { describe, expect, it } from 'vitest';
import { greenhouse, lever, type GhJobDetail, type LeverPosting } from '../src/core/ats';
import { extractPayFromText, formatPayRange, payFromAshby, payFromGreenhouse, payFromLever } from '../src/core/pay';
import { body, loadFixture, target } from './helpers';

const ranges = (text: string) => extractPayFromText(text)?.ranges.map((r) => [r.min, r.max, r.interval, r.currency]) ?? null;

describe('extractPayFromText: accepts explicit pay ranges', () => {
  it.each([
    // Sentences copied from real descriptions in the recorded boards.
    ['The estimated salary range for this position is estimated to be $135,000 - $200,000/year.', [[135000, 200000, 'year', '$']]],
    ['The salary range for this position is estimated to be $28/hour to $47/hour.', [[28, 47, 'hour', '$']]],
    ['Salary The estimated salary range for this position is estimated to be $32 - $35/hour.', [[32, 35, 'hour', '$']]],
    ['The salary range for this position is estimated to be $5,900 - $10,500/month.', [[5900, 10500, 'month', '$']]],
    ['For US-based candidates, the expected cash compensation range for this role is $172,000–$220,000.', [[172000, 220000, 'year', '$']]],
    ['The target base salary for this position ranges from $137,300 to $166,000 in addition to equity', [[137300, 166000, 'year', '$']]],
    ['Compensation $37-43/hour This is a contract position', [[37, 43, 'hour', '$']]],
    ['the estimated base salary range for this role is $280,000-340,000 per year.', [[280000, 340000, 'year', '$']]],
    ['the estimated hourly rate for this role is $53 - $62.50 per hour, annualized to a base salary range of $110,000 - $130,000 per year.', [
      [53, 62.5, 'hour', '$'],
      [110000, 130000, 'year', '$'],
    ]],
    // Common formats seen on other boards.
    ['Base pay: $150K - $200K USD', [[150000, 200000, 'year', 'USD']]],
    ['Salary range: $150-200K', [[150000, 200000, 'year', '$']]],
    ['Pay range: US$120,000 to US$140,000', [[120000, 140000, 'year', 'USD']]],
    ['The annual base salary is between $95,000 and $120,000.', [[95000, 120000, 'year', '$']]],
    ['OTE: $180,000 — $220,000 CAD', [[180000, 220000, 'year', 'CAD']]],
  ])('%s', (text, expected) => {
    expect(ranges(text)).toEqual(expected);
  });

  it('dedupes a range repeated in the same description', () => {
    expect(ranges('Salary: $100,000 - $120,000. Again, the salary is $100,000 - $120,000.')).toEqual([[100000, 120000, 'year', '$']]);
  });
});

describe('extractPayFromText: refuses anything that is not clearly pay', () => {
  it.each([
    ['single figure', 'The base salary for this role is $150,000.'],
    ['no pay words nearby', 'We have helped customers save $100,000 - $200,000 a year on infrastructure.'],
    ['funding', 'Our compensation philosophy reflects our $100 - $200 million Series C.'],
    ['millions', 'Compensation team manages budgets of $5M - $10M.'],
    ['deal sizes', 'You will own a base of accounts with average contract values of $50,000 - $150,000 deals.'],
    ['ARR', 'Base salary competitive. You will grow a book from $1,000,000 - $3,000,000 ARR.'],
    ['revenue', 'Annual quota: carry $500,000 - $900,000 in revenue.'],
    ['implausibly wide', 'Salary range: $50,000 - $500,000.'],
    ['reversed', 'Salary range: $200,000 - $150,000.'],
    ['too small to be a salary, no unit', 'Compensation: a $500 - $1,000 home office stipend.'],
    ['hourly out of bounds', 'Pay: $1 - $3 per hour.'],
    ['other currencies are left to the structured fields', 'Salary: £60,000 - £80,000'],
    ['401(k)', 'We offer a 401(k) with matching and competitive pay.'],
    ['empty', ''],
  ])('%s', (_name, text) => {
    expect(extractPayFromText(text)).toBeNull();
  });
});

describe('structured pay from recorded responses', () => {
  it('Greenhouse pay_input_ranges (Anthropic, cents to dollars)', () => {
    const fx = loadFixture('greenhouse__anthropic');
    const job = body<GhJobDetail>(fx, greenhouse.jobUrl('anthropic', '4461450008'));
    expect(job.pay_input_ranges).toHaveLength(1);
    expect(payFromGreenhouse(job.pay_input_ranges)).toEqual({
      source: 'greenhouse_pay_input_ranges',
      ranges: [{ min: 222800, max: 290000, currency: 'USD', interval: 'year', label: 'Annual Salary' }],
    });
  });

  it('the Greenhouse description repeats the same range as pay_input_ranges', () => {
    const fx = loadFixture('greenhouse__anthropic');
    const detail = greenhouse.detail(body<GhJobDetail>(fx, greenhouse.jobUrl('anthropic', '4461450008')));
    expect(extractPayFromText(detail.descriptionText!)?.ranges[0]).toMatchObject({ min: 222800, max: 290000 });
  });

  it('Lever salaryRange, yearly and hourly (Zoox)', () => {
    const fx = loadFixture('lever__zoox');
    const list = body<LeverPosting[]>(fx, lever.boardUrl('zoox'));
    const yearly = list.find((p) => p.id === target(fx, 'structured-pay'))!;
    const hourly = list.find((p) => p.id === target(fx, 'hourly-pay'))!;
    expect(payFromLever(yearly.salaryRange)?.ranges).toEqual([{ min: 168000, max: 270000, currency: 'USD', interval: 'year' }]);
    expect(payFromLever(hourly.salaryRange)?.ranges).toEqual([{ min: 40, max: 63, currency: 'USD', interval: 'hour' }]);
  });

  it('Lever postings without salaryRange fall back to the description (Palantir)', () => {
    const fx = loadFixture('lever__palantir');
    const list = body<LeverPosting[]>(fx, lever.boardUrl('palantir'));
    for (const t of fx.targets) {
      const p = list.find((x) => x.id === t.id)!;
      expect(p.salaryRange, t.why).toBeUndefined();
      // These three postings are outside the US and state no pay; nothing must be invented.
      expect(lever.detail(p).pay, t.why).toBeNull();
    }
  });

  it('Lever unknown intervals are labelled, not guessed', () => {
    expect(payFromLever({ min: 3000, max: 4000, currency: 'USD', interval: 'bi-week-salary' })?.ranges[0]).toEqual({
      min: 3000,
      max: 4000,
      currency: 'USD',
      interval: 'unknown',
      label: 'bi-week-salary',
    });
  });

  it('Ashby compensation tiers keep their labels (Ramp)', () => {
    const fx = loadFixture('ashby__ramp');
    const jobs = body<{ jobs: Array<{ id: string; compensation: never; shouldDisplayCompensationOnJobPostings: boolean }> }>(fx, 'https://api.ashbyhq.com/posting-api/job-board/ramp?includeCompensation=true').jobs;
    const j = jobs.find((x) => x.id === target(fx, 'tiered-pay'))!;
    expect(payFromAshby(j.compensation, j.shouldDisplayCompensationOnJobPostings)?.ranges).toEqual([
      { min: 182000, max: 250000, currency: 'USD', interval: 'year', label: 'Nationwide' },
      { min: 202000, max: 278000, currency: 'USD', interval: 'year', label: 'NYC/SF' },
    ]);
  });

  it('Ashby compensation is ignored when the employer hides it on the job page', () => {
    const comp = { summaryComponents: [{ compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'USD', minValue: 1, maxValue: 2 }] };
    expect(payFromAshby(comp, false)).toBeNull();
    expect(payFromAshby(comp, true)?.ranges[0]).toMatchObject({ min: 1, max: 2 });
  });

  it('Ashby equity and commission components are not pay ranges', () => {
    const comp = { summaryComponents: [{ compensationType: 'EquityCashValue', interval: '1 YEAR', currencyCode: 'USD', minValue: null, maxValue: null }] };
    expect(payFromAshby(comp, true)).toBeNull();
  });

  it('empty or broken structured values give nothing', () => {
    expect(payFromGreenhouse([])).toBeNull();
    expect(payFromGreenhouse([{ min_cents: null, max_cents: 100, currency_type: 'USD' }])).toBeNull();
    expect(payFromGreenhouse([{ min_cents: 500, max_cents: 100, currency_type: 'USD' }])).toBeNull();
    expect(payFromLever(undefined)).toBeNull();
    expect(payFromLever({ min: 0, max: 0 })).toBeNull();
  });
});

describe('formatPayRange', () => {
  it.each([
    [{ min: 222800, max: 290000, currency: 'USD', interval: 'year' as const }, '$222,800 – $290,000 USD / year'],
    [{ min: 47, max: 47, currency: 'USD', interval: 'hour' as const }, '$47 USD / hour'],
    [{ min: 53, max: 62.5, currency: '$', interval: 'hour' as const }, '$53.00 – $62.50 / hour'],
    [{ min: 161000, max: 272000, currency: 'CAD', interval: 'year' as const }, 'CA$161,000 – CA$272,000 / year'],
    [{ min: 92000, max: 126000, currency: 'GBP', interval: 'year' as const }, '£92,000 – £126,000 / year'],
    [{ min: 50000, max: 60000, currency: 'CHF', interval: 'unknown' as const }, '50,000 CHF – 60,000 CHF'],
  ])('%j', (range, text) => {
    expect(formatPayRange(range)).toBe(text);
  });
});
