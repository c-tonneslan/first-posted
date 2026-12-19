/**
 * A small TTL cache over a chrome.storage-like key/value area. The storage is
 * injected so tests can use an in-memory map.
 */

export interface KeyValueArea {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

/** Bump when a cached shape changes so old entries are treated as misses. */
export const CACHE_SCHEMA = 1;

export const HOUR_MS = 3_600_000;
/** Board lists and reports: postings change slowly, and ages are shown in whole days. */
export const REPORT_TTL_MS = 6 * HOUR_MS;

interface Entry<T> {
  v: number;
  t: number;
  d: T;
}

export interface CacheHit<T> {
  value: T;
  storedAt: number;
}

export interface TtlCacheOptions {
  prefix?: string;
  now?: () => number;
  /** When exceeded after a write, the oldest entries are evicted. */
  maxEntries?: number;
}

function isEntry(x: unknown): x is Entry<unknown> {
  return typeof x === 'object' && x !== null && 'v' in x && 't' in x && 'd' in x;
}

export class TtlCache {
  private readonly prefix: string;
  private readonly now: () => number;
  private readonly maxEntries: number;

  constructor(
    private readonly area: KeyValueArea,
    opts: TtlCacheOptions = {},
  ) {
    this.prefix = opts.prefix ?? 'cache:';
    this.now = opts.now ?? Date.now;
    this.maxEntries = opts.maxEntries ?? 300;
  }

  key(name: string): string {
    return this.prefix + name;
  }

  async get<T>(name: string, ttlMs: number): Promise<CacheHit<T> | null> {
    const k = this.key(name);
    const raw = (await this.area.get(k))[k];
    if (!isEntry(raw) || raw.v !== CACHE_SCHEMA) return null;
    const age = this.now() - raw.t;
    if (age < 0 || age > ttlMs) return null;
    return { value: raw.d as T, storedAt: raw.t };
  }

  async set<T>(name: string, value: T): Promise<number> {
    const t = this.now();
    const entry: Entry<T> = { v: CACHE_SCHEMA, t, d: value };
    await this.area.set({ [this.key(name)]: entry });
    await this.evictOverflow();
    return t;
  }

  async delete(name: string): Promise<void> {
    await this.area.remove(this.key(name));
  }

  /** Remove every entry this cache owns. Other keys in the area are untouched. */
  async clear(): Promise<number> {
    const keys = await this.ownKeys();
    if (keys.length) await this.area.remove(keys);
    return keys.length;
  }

  /** Drop entries older than `maxAgeMs` or written by an older schema. */
  async prune(maxAgeMs: number): Promise<number> {
    const all = await this.area.get(null);
    const now = this.now();
    const stale = Object.entries(all)
      .filter(([k]) => k.startsWith(this.prefix))
      .filter(([, v]) => !isEntry(v) || v.v !== CACHE_SCHEMA || now - v.t > maxAgeMs)
      .map(([k]) => k);
    if (stale.length) await this.area.remove(stale);
    return stale.length;
  }

  private async ownKeys(): Promise<string[]> {
    const all = await this.area.get(null);
    return Object.keys(all).filter((k) => k.startsWith(this.prefix));
  }

  private async evictOverflow(): Promise<void> {
    const all = await this.area.get(null);
    const own = Object.entries(all).filter(([k]) => k.startsWith(this.prefix));
    if (own.length <= this.maxEntries) return;
    own.sort(([, a], [, b]) => (isEntry(a) ? a.t : 0) - (isEntry(b) ? b.t : 0));
    const drop = own.slice(0, own.length - this.maxEntries).map(([k]) => k);
    await this.area.remove(drop);
  }
}

/** In-memory KeyValueArea, handy for tests and for running outside Chrome. */
export class MemoryArea implements KeyValueArea {
  readonly data = new Map<string, unknown>();

  get(keys: string | string[] | null): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    const list = keys === null ? [...this.data.keys()] : Array.isArray(keys) ? keys : [keys];
    for (const k of list) if (this.data.has(k)) out[k] = structuredClone(this.data.get(k));
    return Promise.resolve(out);
  }

  set(items: Record<string, unknown>): Promise<void> {
    for (const [k, v] of Object.entries(items)) this.data.set(k, structuredClone(v));
    return Promise.resolve();
  }

  remove(keys: string | string[]): Promise<void> {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.data.delete(k);
    return Promise.resolve();
  }
}
