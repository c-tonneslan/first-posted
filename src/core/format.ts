export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** "Dec 20, 2024". Dates are shown in UTC so everyone sees the same day as the API. */
export function formatDate(iso: string | null): string {
  if (!iso) return '–';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '–';
  return new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** "today", "1 day", "247 days". */
export function formatDays(days: number): string {
  return days === 0 ? 'today' : plural(days, 'day');
}

/** "Open 247 days", or "Created 247 days ago" for Lever, whose date is when the posting was created. */
export function headline(ats: 'greenhouse' | 'lever' | 'ashby', days: number): string {
  if (ats === 'lever') return days === 0 ? 'Created today' : `Created ${plural(days, 'day')} ago`;
  return days === 0 ? 'Posted today' : `Open ${plural(days, 'day')}`;
}

/** "just now", "4 min ago", "3 h ago" for cache ages. */
export function formatSince(epochMs: number, now: number): string {
  const min = Math.floor((now - epochMs) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

export function percent(part: number, whole: number): string {
  return whole === 0 ? '–' : `${Math.round((part / whole) * 100)}%`;
}
