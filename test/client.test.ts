import { describe, expect, it } from 'vitest';
import { API_ORIGINS, ApiError, JsonClient, serializeError } from '../src/core/client';

function fakeFetch(status: number, bodyText: string, headers: Record<string, string> = {}, seen: Array<{ url: string; init?: RequestInit }> = []): typeof fetch {
  return async (input, init) => {
    seen.push({ url: String(input), init });
    return new Response(bodyText, { status, headers });
  };
}

describe('JsonClient', () => {
  it('only talks to the three ATS APIs', async () => {
    const client = new JsonClient({ fetch: fakeFetch(200, '{}') });
    expect(API_ORIGINS).toEqual(['https://boards-api.greenhouse.io', 'https://api.lever.co', 'https://api.ashbyhq.com']);
    await expect(client.get('https://example.com/x')).rejects.toThrow('Refusing to call https://example.com');
    await expect(client.get('http://api.lever.co/v0/postings/x')).rejects.toThrow('Refusing');
    await expect(client.get('https://api.lever.co.evil.example/v0')).rejects.toThrow('Refusing');
    await expect(client.get('nope')).rejects.toThrow('Not a URL');
  });

  it('sends no cookies and no referrer', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    await new JsonClient({ fetch: fakeFetch(200, '[]', {}, seen) }).get('https://api.lever.co/v0/postings/zoox?mode=json');
    expect(seen[0]!.init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  });

  it('turns 404 into not_found (Lever answers {"ok":false,"error":"Document not found"})', async () => {
    const client = new JsonClient({ fetch: fakeFetch(404, '{"ok":false,"error":"Document not found"}') });
    await expect(client.get('https://api.lever.co/v0/postings/nope?mode=json')).rejects.toMatchObject({ kind: 'not_found', status: 404 });
  });

  it('turns 429 into rate_limit with a retry time', async () => {
    const client = new JsonClient({ fetch: fakeFetch(429, '', { 'retry-after': '30' }), now: () => 1_000 });
    await expect(client.get('https://api.ashbyhq.com/posting-api/job-board/x')).rejects.toMatchObject({ kind: 'rate_limit', retryAt: 31_000 });
  });

  it('reports other statuses, non-JSON bodies and network failures', async () => {
    await expect(new JsonClient({ fetch: fakeFetch(500, 'oops') }).get('https://api.lever.co/x')).rejects.toMatchObject({ kind: 'http', status: 500 });
    await expect(new JsonClient({ fetch: fakeFetch(200, '<html>') }).get('https://api.lever.co/x')).rejects.toMatchObject({ kind: 'http' });
    const failing: typeof fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(new JsonClient({ fetch: failing }).get('https://api.lever.co/x')).rejects.toMatchObject({ kind: 'network' });
  });

  it('serializes errors for messaging', () => {
    expect(serializeError(new ApiError('not_found', 'gone', 404))).toEqual({ kind: 'not_found', message: 'gone', status: 404 });
    expect(serializeError(new Error('boom'))).toEqual({ kind: 'network', message: 'boom' });
  });
});
