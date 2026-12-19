import { ATS_NAME } from '../core/ats';
import { formatDate, formatSince, headline, percent, plural } from '../core/format';
import type { SerializedError } from '../core/messages';
import { formatPayRange } from '../core/pay';
import type { Features } from '../core/settings';
import type { Ats, DuplicatePosting, JobReport, PayInfo, PaySource, UpdateInfo } from '../core/types';
import { ageInDays } from '../core/analysis';
import { h, icon, type Child } from './dom';

export type LoadState =
  | { status: 'loading'; ats?: Ats }
  | { status: 'ok'; data: JobReport; storedAt: number }
  | { status: 'error'; error: SerializedError; ats?: Ats }
  /** Toolbar results that aren't a job: nothing found, several jobs, an unconfirmed gh_jid. */
  | { status: 'message'; title: string; body: string };

export interface Actions {
  refresh?: () => void;
  openOptions: () => void;
  close?: () => void;
}

const DUPES_SHOWN = 4;

const PAY_SOURCE: Record<PaySource, string> = {
  greenhouse_pay_input_ranges: 'Greenhouse pay_input_ranges',
  lever_salary_range: 'Lever salaryRange',
  ashby_compensation: 'Ashby compensation',
  description: 'the job description text',
};

function brand(): HTMLElement {
  return h('span', { class: 'brand' }, icon('clock'), 'First Posted');
}

function head(right: Child, actions: Actions): HTMLElement {
  return h(
    'div',
    { class: 'head' },
    brand(),
    h(
      'span',
      { class: 'head-right' },
      right,
      actions.close && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close First Posted', title: 'Close', onclick: actions.close }, icon('x')),
    ),
  );
}

function foot(left: Child[], actions: Actions): HTMLElement {
  return h(
    'div',
    { class: 'foot' },
    ...left,
    h('span', { class: 'spacer' }),
    actions.refresh && h('button', { class: 'link-btn', type: 'button', onclick: actions.refresh, title: 'Ask the API again, ignoring the cache' }, icon('sync'), 'Refresh'),
    h('button', { class: 'link-btn', type: 'button', onclick: actions.openOptions }, 'Options'),
  );
}

function card(cls: string, ...children: Child[]): HTMLElement {
  return h('section', { class: `card ${cls}`, 'aria-label': 'First Posted: job posting age' }, ...children);
}

// ---------------------------------------------------------------- rows

function updatedRow(u: UpdateInfo, postedAt: string | null): Child[] {
  let note: string;
  if (u.bulk) {
    note = `${plural(u.sameHourCount - 1, 'other posting')} on this board changed within the same hour, so this is a batch edit, not a sign the job was reposted.`;
  } else if (u.refreshed) {
    note = `${plural(u.daysAfterPosted, 'day')} after it was first posted. Greenhouse doesn't say what changed.`;
  } else if (postedAt && u.daysAfterPosted === 0) {
    note = 'Same day it was posted.';
  } else {
    note = `${plural(u.daysAfterPosted, 'day')} after it was first posted.`;
  }
  return [
    h('dt', {}, 'Last updated'),
    h('dd', { 'data-row': 'updated' }, formatDate(u.updatedAt), u.refreshed && h('span', { class: 'tag' }, 'refreshed'), u.bulk && h('span', { class: 'tag' }, 'batch edit'), h('span', { class: 'note' }, note)),
  ];
}

function payRow(pay: PayInfo): Child[] {
  return [
    h('dt', {}, 'Pay'),
    h(
      'dd',
      { 'data-row': 'pay' },
      ...pay.ranges.map((r) => h('div', { class: 'pay-range' }, formatPayRange(r), r.label && h('span', { class: 'src' }, ` · ${r.label}`))),
      h('span', { class: 'note' }, `From ${PAY_SOURCE[pay.source]}.`),
    ),
  ];
}

function dupeItem(d: DuplicatePosting, now: number): HTMLElement {
  const age = ageInDays(d.postedAt, now);
  const where = d.reason === 'same-title' ? d.location || d.title : d.title + (d.location ? ` · ${d.location}` : '');
  return h(
    'li',
    {},
    h('a', { class: 'where', href: d.url, target: '_blank', rel: 'noopener noreferrer', title: `${d.title} · ${d.location}` }, where),
    h('span', { class: 'age' }, age === null ? '–' : `${age.toLocaleString('en-US')} d`),
  );
}

function dupeList(list: DuplicatePosting[], now: number): HTMLElement {
  const shown = list.slice(0, DUPES_SHOWN);
  const rest = list.slice(DUPES_SHOWN);
  return h(
    'div',
    {},
    h('ul', { class: 'dups' }, ...shown.map((d) => dupeItem(d, now))),
    rest.length > 0 && h('details', {}, h('summary', {}, `Show ${rest.length} more`), h('ul', { class: 'dups' }, ...rest.map((d) => dupeItem(d, now)))),
  );
}

function dupesRows(dupes: DuplicatePosting[], now: number): Child[] {
  const same = dupes.filter((d) => d.reason === 'same-title');
  const opening = dupes.filter((d) => d.reason === 'same-opening');
  const levels = dupes.filter((d) => d.reason === 'other-level');
  const rows: Child[] = [];
  if (!dupes.length) {
    return [h('dt', {}, 'Same title'), h('dd', { 'data-row': 'dupes' }, 'No other open posting with this title.')];
  }
  if (same.length) {
    rows.push(h('dt', {}, 'Same title'), h('dd', { 'data-row': 'dupes' }, h('span', { class: 'note' }, `${plural(same.length, 'other open posting')}, oldest first:`), dupeList(same, now)));
  }
  if (opening.length) {
    rows.push(
      h('dt', {}, 'Same job'),
      h('dd', { 'data-row': 'same-opening' }, h('span', { class: 'note' }, `Same Greenhouse job (internal_job_id), posted under ${opening.length === 1 ? 'another title' : 'other titles'}:`), dupeList(opening, now)),
    );
  }
  if (levels.length) {
    rows.push(h('dt', {}, 'Other levels'), h('dd', { 'data-row': 'levels' }, dupeList(levels, now)));
  }
  if (!same.length && !opening.length) rows.unshift(h('dt', {}, 'Same title'), h('dd', { 'data-row': 'dupes' }, 'No other open posting with this title.'));
  return rows;
}

// ---------------------------------------------------------------- panel

export function panelBody(state: LoadState, features: Features, actions: Actions, now: number): HTMLElement {
  if (state.status === 'loading') {
    return card(
      'loading',
      head(null, actions),
      h('p', { class: 'big' }, `Checking ${state.ats ? ATS_NAME[state.ats] : 'the job board'}…`),
      h('span', { class: 'skeleton' }),
      h('span', { class: 'skeleton short' }),
    );
  }

  if (state.status === 'message') {
    return card('message', head(null, actions), h('p', { class: 'big error-title' }, state.title), h('p', { class: 'summary' }, state.body));
  }

  if (state.status === 'error') {
    const e = state.error;
    const title =
      e.kind === 'not_found'
        ? 'Not on the public job board'
        : e.kind === 'rate_limit'
          ? 'The job board API asked us to slow down'
          : e.kind === 'network'
            ? 'Could not reach the job board API'
            : 'The job board API returned an error';
    const body = e.kind === 'rate_limit' && e.retryAt ? `${e.message}. Try again after ${new Date(e.retryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : e.message;
    return card('error', head(null, actions), h('p', { class: 'big error-title' }, title), h('p', { class: 'summary' }, body), foot([], actions));
  }

  const r = state.data;
  const v = r.verdict;
  const rows: Child[] = [
    h('dt', {}, r.ref.ats === 'lever' ? 'Created' : 'First posted'),
    h('dd', { 'data-row': 'posted' }, formatDate(r.postedAt), h('span', { class: 'src' }, ` · ${r.postedField}`)),
  ];
  if (features.updated && r.update) rows.push(...updatedRow(r.update, r.postedAt));
  if (features.pay) {
    if (r.pay) rows.push(...payRow(r.pay));
    else rows.push(h('dt', {}, 'Pay'), h('dd', { 'data-row': 'pay' }, h('span', { class: 'muted' }, 'Not listed in the API or found in the description.')));
  }
  if (features.duplicates) rows.push(...dupesRows(r.duplicates, r.computedAt));
  if (features.company) {
    const s = r.companyStats;
    rows.push(
      h('dt', {}, `At ${r.company}`),
      h(
        'dd',
        { 'data-row': 'company' },
        `${plural(s.openRoles, 'open role')}, ${s.longOpen.toLocaleString('en-US')} (${percent(s.longOpen, s.dated)}) open 90+ days`,
        s.medianAgeDays !== null && h('span', { class: 'note' }, `Median posting age ${plural(s.medianAgeDays, 'day')}.`),
      ),
    );
  }

  const big = r.ageDays === null ? 'Posting date unknown' : headline(r.ref.ats, r.ageDays);
  return card(
    `ok verdict-${v.kind}`,
    head(h('span', { class: `pill ${v.kind}`, title: 'Thresholds: under 30 days Fresh, 30 to 89 Open a while, 90 or more Long-open' }, v.label), actions),
    h('p', { class: 'big' }, big),
    r.ageDays === null ? h('p', { class: 'summary' }, v.summary) : v.facts.length > 0 && h('p', { class: 'summary' }, v.facts.join(' ')),
    h('dl', { class: 'rows' }, ...rows),
    foot([h('span', {}, `${ATS_NAME[r.ref.ats]} API · ${formatSince(state.storedAt, now)}`)], actions),
  );
}
