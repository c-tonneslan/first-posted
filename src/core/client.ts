import type { ErrorKind, SerializedError } from './messages';

/** The only origins this extension ever sends a request to. */
export const API_ORIGINS = ['https://boards-api.greenhouse.io', 'https://api.lever.co', 'https://api.ashbyhq.com'] as const;

export class ApiError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAt?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  toJSON(): SerializedError {
    const out: SerializedError = { kind: this.kind, message: this.message };
    if (this.status !== undefined) out.status = this.status;
    if (this.retryAt !== undefined) out.retryAt = this.retryAt;
    return out;
  }
}

export function serializeError(err: unknown): SerializedError {
  if (err instanceof ApiError) return err.toJSON();
  return { kind: 'network', message: err instanceof Error ? err.message : String(err) };
}

export interface ClientOptions {
  fetch?: typeof fetch;
  now?: () => number;
}

/**
 * A JSON GET client for the three public job-board APIs. None of them needs a
 * key. It refuses any other origin, sends no cookies, and turns 404 and 429
 * into typed errors the panel can explain.
 */
export class JsonClient {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(opts: ClientOptions = {}) {
    this.fetchImpl = opts.fetch ?? ((input, init) => fetch(input, init));
    this.now = opts.now ?? Date.now;
  }

  async get<T>(url: string): Promise<T> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`Not a URL: ${url}`);
    }
    if (!(API_ORIGINS as readonly string[]).includes(parsed.origin)) throw new Error(`Refusing to call ${parsed.origin}`);

    let res: Response;
    try {
      res = await this.fetchImpl(parsed.toString(), {
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
    } catch (err) {
      throw new ApiError('network', `Network error: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (res.ok) {
      try {
        return (await res.json()) as T;
      } catch {
        throw new ApiError('http', `${parsed.host} returned something that isn't JSON`, res.status);
      }
    }
    if (res.status === 404) throw new ApiError('not_found', `${parsed.host} has no such board or job`, 404);
    if (res.status === 429) {
      const after = Number(res.headers.get('retry-after'));
      const retryAt = this.now() + (Number.isFinite(after) && after > 0 ? after * 1000 : 60_000);
      throw new ApiError('rate_limit', `${parsed.host} is rate limiting requests`, 429, retryAt);
    }
    throw new ApiError('http', `${parsed.host} returned ${res.status}`, res.status);
  }
}
