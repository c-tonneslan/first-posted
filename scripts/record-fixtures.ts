/**
 * Records real API responses into test/fixtures/ by running the same report
 * builder the extension uses, with a fetch wrapper that saves every response.
 *
 *   npm run record-fixtures                      # every board below
 *   npm run record-fixtures greenhouse/anthropic # just one
 *
 * Targets are picked from the live board at record time (postings expire), by
 * rule: the oldest posting, the newest, one whose title appears more than once,
 * one with structured pay. The picks are written into the fixture so the tests
 * know which jobs to build reports for.
 *
 * Board lists are trimmed to the fields the extension reads; descriptions are
 * kept only for the target postings (OpenAI's full Ashby board is ~15 MB).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { ashby, greenhouse, lever, type AshbyBoard, type AshbyJob, type GhBoard, type LeverPosting } from '../src/core/ats';
import { JsonClient } from '../src/core/client';
import { buildReport, type BoardIndex, type BoardStore } from '../src/core/report';
import { titleKey } from '../src/core/titles';
import type { Ats } from '../src/core/types';

export interface RecordedResponse {
  status: number;
  body: unknown;
}

export interface Fixture {
  recordedAt: string;
  ats: Ats;
  board: string;
  /** Job ids reports were built for, with why each was picked. */
  targets: Array<{ id: string; why: string }>;
  responses: Record<string, RecordedResponse>;
}

type Pick = 'oldest' | 'newest' | 'repeated-title' | 'structured-pay' | 'hourly-pay' | 'tiered-pay' | `id:${string}`;

const BOARDS: Array<{ ats: Ats; board: string; picks: Pick[] }> = [
  // Big board: bulk updated_at edits, internal_job_id groups, pay_input_ranges.
  { ats: 'greenhouse', board: 'anthropic', picks: ['oldest', 'newest', 'repeated-title', 'id:4461450008'] },
  // Small board.
  { ats: 'greenhouse', board: 'discord', picks: ['oldest', 'newest'] },
  // salaryRange on most postings, some hourly.
  { ats: 'lever', board: 'zoox', picks: ['structured-pay', 'hourly-pay', 'newest'] },
  // No salaryRange, pay only in the description text; postings "created" years ago.
  { ats: 'lever', board: 'palantir', picks: ['oldest', 'repeated-title', 'newest'] },
  // Small Ashby board, mostly remote, compensation on some postings.
  { ats: 'ashby', board: 'linear', picks: ['oldest', 'structured-pay', 'newest'] },
  // Compensation tiers per location, several currencies.
  { ats: 'ashby', board: 'ramp', picks: ['tiered-pay', 'repeated-title', 'newest'] },
];

interface Candidate {
  id: string;
  title: string;
  location: string;
  postedAt: string | null;
  structuredPay: boolean;
  hourly: boolean;
  tiers: number;
}

function candidates(ats: Ats, body: unknown): Candidate[] {
  switch (ats) {
    case 'greenhouse':
      return (body as GhBoard).jobs.map((j) => {
        const p = greenhouse.posting(j);
        return { id: p.id, title: p.title, location: p.location, postedAt: p.postedAt, structuredPay: false, hourly: false, tiers: 0 };
      });
    case 'lever':
      return (body as LeverPosting[]).map((j) => {
        const p = lever.posting(j);
        return { id: p.id, title: p.title, location: p.location, postedAt: p.postedAt, structuredPay: !!j.salaryRange, hourly: j.salaryRange?.interval === 'per-hour-wage', tiers: 0 };
      });
    case 'ashby':
      return (body as AshbyBoard).jobs.map((j) => {
        const p = ashby.posting(j);
        const comp = j.shouldDisplayCompensationOnJobPostings ? j.compensation : null;
        const salary = (comp?.summaryComponents ?? []).some((c) => c.compensationType === 'Salary' && c.minValue !== null);
        return { id: p.id, title: p.title, location: p.location, postedAt: p.postedAt, structuredPay: salary, hourly: false, tiers: comp?.compensationTiers?.length ?? 0 };
      });
  }
}

function choose(list: Candidate[], pick: Pick, taken: Set<string>): Candidate | undefined {
  const free = list.filter((c) => !taken.has(c.id));
  const byDate = [...free].filter((c) => c.postedAt).sort((a, b) => Date.parse(a.postedAt!) - Date.parse(b.postedAt!));
  if (pick.startsWith('id:')) return list.find((c) => c.id === pick.slice(3));
  switch (pick) {
    case 'oldest':
      return byDate[0];
    case 'newest':
      return byDate.at(-1);
    case 'structured-pay':
      return byDate.find((c) => c.structuredPay && !c.hourly);
    case 'hourly-pay':
      return byDate.find((c) => c.hourly);
    case 'tiered-pay':
      return byDate.find((c) => c.tiers > 1);
    case 'repeated-title': {
      const counts = new Map<string, number>();
      for (const c of list) counts.set(titleKey(c.title, c.location), (counts.get(titleKey(c.title, c.location)) ?? 0) + 1);
      return byDate.find((c) => (counts.get(titleKey(c.title, c.location)) ?? 0) >= 3);
    }
  }
}

function trimBoard(ats: Ats, body: unknown, keep: Set<string>): unknown {
  switch (ats) {
    case 'greenhouse':
      return { jobs: (body as GhBoard).jobs.map(greenhouse.trim) };
    case 'lever':
      return (body as LeverPosting[]).map((p) => lever.trim(p, keep.has(p.id.toLowerCase())));
    case 'ashby':
      return { jobs: (body as AshbyBoard).jobs.map((j: AshbyJob) => ashby.trim(j, keep.has(j.id.toLowerCase()))) };
  }
}

function recordingFetch(responses: Record<string, RecordedResponse>): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const res = await fetch(url, init);
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // keep text
    }
    responses[url.toString()] = { status: res.status, body };
    console.log(`  ${res.status} ${url}  (${(text.length / 1024).toFixed(0)} KB)`);
    return new Response(text, { status: res.status, headers: { 'content-type': 'application/json' } });
  };
}

async function main() {
  const only = process.argv.slice(2);
  for (const spec of BOARDS) {
    const name = `${spec.ats}/${spec.board}`;
    if (only.length && !only.includes(name)) continue;
    console.log(name);
    const responses: Record<string, RecordedResponse> = {};
    const client = new JsonClient({ fetch: recordingFetch(responses) });
    const recordedAt = new Date().toISOString();

    // Fetch the board once to choose targets; buildReport then reuses it through the store.
    const boardUrl = { greenhouse: greenhouse.boardUrl, lever: lever.boardUrl, ashby: ashby.boardUrl }[spec.ats](spec.board);
    const rawBoard = await client.get<unknown>(boardUrl);
    const list = candidates(spec.ats, rawBoard);
    const taken = new Set<string>();
    const targets: Fixture['targets'] = [];
    for (const pick of spec.picks) {
      const c = choose(list, pick, taken);
      if (!c) {
        console.log(`  (no posting matches "${pick}")`);
        continue;
      }
      taken.add(c.id);
      targets.push({ id: c.id, why: pick });
    }

    let stored: BoardIndex | null = null;
    const store: BoardStore = { get: async () => stored, set: async (i) => void (stored = i) };
    // The first report fetches the board through the recorder again, exactly as the extension would.
    delete responses[boardUrl];
    for (const t of targets) {
      const r = await buildReport(client, { ats: spec.ats, board: spec.board, id: t.id }, { now: Date.parse(recordedAt), boards: store });
      console.log(
        `  -> [${t.why}] ${r.title} | ${r.verdict.label}: ${r.verdict.summary} | dupes ${r.duplicates.length} | ` +
          `company ${r.companyStats.openRoles} open, ${r.companyStats.longOpen} 90+ days | pay ${r.pay ? r.pay.source : 'none'}` +
          (r.update ? ` | updated +${r.update.daysAfterPosted}d, same hour ${r.update.sameHourCount}${r.update.bulk ? ' (bulk)' : ''}` : ''),
      );
    }
    const keep = new Set(targets.map((t) => t.id));
    responses[boardUrl] = { status: 200, body: trimBoard(spec.ats, responses[boardUrl]?.body ?? rawBoard, keep) };

    await mkdir('test/fixtures', { recursive: true });
    const fixture: Fixture = { recordedAt, ats: spec.ats, board: spec.board, targets, responses };
    await writeFile(`test/fixtures/${spec.ats}__${spec.board}.json`, JSON.stringify(fixture, null, 1) + '\n');
  }
}

await main();
