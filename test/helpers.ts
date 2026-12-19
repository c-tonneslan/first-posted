import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Fixture } from '../scripts/record-fixtures';
import { JsonClient } from '../src/core/client';
import { buildReport, type BoardIndex, type BoardStore } from '../src/core/report';
import type { JobReport } from '../src/core/types';

const here = fileURLToPath(new URL('.', import.meta.url));

export const FIXTURES = ['greenhouse__anthropic', 'greenhouse__discord', 'lever__zoox', 'lever__palantir', 'ashby__linear', 'ashby__ramp'] as const;
export type FixtureName = (typeof FIXTURES)[number];

export function loadFixture(name: FixtureName): Fixture {
  return JSON.parse(readFileSync(`${here}fixtures/${name}.json`, 'utf8')) as Fixture;
}

export function body<T>(fx: Fixture, url: string): T {
  const r = fx.responses[url];
  if (!r) throw new Error(`fixture ${fx.ats}/${fx.board} has no response for ${url}`);
  return r.body as T;
}

/** A fetch that answers from a fixture and 404s anything it has not seen. Records what was asked. */
export function replayFetch(fx: Fixture, calls: string[] = []): typeof fetch {
  return async (input) => {
    const url = new URL(String(input)).toString();
    calls.push(url);
    const rec = fx.responses[url];
    if (!rec) return new Response(JSON.stringify({ ok: false, error: 'Document not found' }), { status: 404 });
    return new Response(typeof rec.body === 'string' ? rec.body : JSON.stringify(rec.body), { status: rec.status });
  };
}

export function memoryBoardStore(): BoardStore & { stored: BoardIndex | null } {
  const store = {
    stored: null as BoardIndex | null,
    get: async () => store.stored,
    set: async (i: BoardIndex) => void (store.stored = i),
  };
  return store;
}

export function target(fx: Fixture, why: string): string {
  const t = fx.targets.find((x) => x.why === why);
  if (!t) throw new Error(`fixture ${fx.ats}/${fx.board} has no "${why}" target`);
  return t.id;
}

/** Build the report for one fixture target, at the time the fixture was recorded. */
export async function reportFor(name: FixtureName, why: string, calls: string[] = [], boards?: BoardStore): Promise<JobReport> {
  const fx = loadFixture(name);
  const client = new JsonClient({ fetch: replayFetch(fx, calls) });
  return buildReport(client, { ats: fx.ats, board: fx.board, id: target(fx, why) }, { now: Date.parse(fx.recordedAt), boards });
}

export const DAY = 86_400_000;
