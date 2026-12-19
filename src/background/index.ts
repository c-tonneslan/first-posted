/**
 * Service worker. Every API request happens here; content scripts only send
 * messages. Board lists and reports are cached in chrome.storage.local.
 */
import { REPORT_TTL_MS, TtlCache, type KeyValueArea } from '../core/cache';
import { JsonClient, serializeError } from '../core/client';
import type { Request, Result, TabMessage } from '../core/messages';
import { buildReport, resolveGreenhouseBoard, type BoardIndex, type BoardStore } from '../core/report';
import { isValidRef, refKey } from '../core/route';
import type { JobRef, JobReport } from '../core/types';

const area = chrome.storage.local as unknown as KeyValueArea;
// Bump the version in these prefixes when a cached shape changes.
const reports = new TtlCache(area, { prefix: 'cache:v1:report:', maxEntries: 300 });
// Board indexes can be a few hundred KB for big companies; keep only the most recent few.
const boards = new TtlCache(area, { prefix: 'cache:v1:board:', maxEntries: 12 });

const client = new JsonClient();

const boardStore: BoardStore = {
  async get(ats, board) {
    const hit = await boards.get<BoardIndex>(`${ats}:${board.toLowerCase()}`, REPORT_TTL_MS);
    return hit?.value ?? null;
  },
  async set(index) {
    await boards.set(`${index.ats}:${index.board.toLowerCase()}`, index);
  },
};

/** Concurrent requests for the same job (two tabs, quick re-navigation) share one fetch. */
const inflight = new Map<string, Promise<Result<JobReport>>>();

async function report(ref: JobRef, force: boolean): Promise<Result<JobReport>> {
  const key = refKey(ref);
  if (!force) {
    const hit = await reports.get<JobReport>(key, REPORT_TTL_MS);
    if (hit) return { ok: true, data: hit.value, storedAt: hit.storedAt, fromCache: true };
  }
  const running = inflight.get(key);
  if (running) return running;

  const p = (async (): Promise<Result<JobReport>> => {
    try {
      if (force) await boards.delete(`${ref.ats}:${ref.board.toLowerCase()}`);
      const data = await buildReport(client, ref, { boards: boardStore });
      const storedAt = await reports.set(key, data);
      return { ok: true, data, storedAt, fromCache: false };
    } catch (err) {
      return { ok: false, error: serializeError(err) };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

async function handle(msg: Request): Promise<unknown> {
  switch (msg.type) {
    case 'job-report':
      if (!isValidRef(msg.ref)) return { ok: false, error: { kind: 'unsupported', message: 'Not a supported job reference' } };
      return report(msg.ref, !!msg.force);
    case 'resolve-greenhouse': {
      if (!/^\d{4,15}$/.test(msg.id) || !Array.isArray(msg.boards)) {
        return { ok: false, error: { kind: 'unsupported', message: 'Not a Greenhouse job id' } };
      }
      try {
        const ref = await resolveGreenhouseBoard(client, msg.id, msg.boards.filter((b) => typeof b === 'string'));
        return { ok: true, data: ref, storedAt: Date.now(), fromCache: false } satisfies Result<JobRef | null>;
      } catch (err) {
        return { ok: false, error: serializeError(err) };
      }
    }
    case 'open-options':
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    case 'clear-cache': {
      const removed = (await reports.clear()) + (await boards.clear());
      return { ok: true, data: removed, storedAt: Date.now(), fromCache: false } satisfies Result<number>;
    }
  }
}

chrome.runtime.onMessage.addListener((msg: Request, sender, sendResponse) => {
  // Only accept messages from this extension's own pages and content scripts.
  if (sender.id !== chrome.runtime.id) return false;
  handle(msg).then(sendResponse, (err: unknown) => sendResponse({ ok: false, error: serializeError(err) }));
  return true;
});

/** Drop entries written under an older cache prefix. */
async function dropLegacyCache(): Promise<void> {
  const all = await area.get(null);
  const stale = Object.keys(all).filter((k) => k.startsWith('cache:') && !k.startsWith('cache:v1:'));
  if (stale.length) await area.remove(stale);
}

chrome.runtime.onInstalled.addListener(() => {
  void dropLegacyCache();
  void reports.prune(REPORT_TTL_MS);
  void boards.prune(REPORT_TTL_MS);
});
chrome.runtime.onStartup.addListener(() => {
  void reports.prune(REPORT_TTL_MS);
  void boards.prune(REPORT_TTL_MS);
});

/**
 * The toolbar button checks the current tab. On the three job-board sites the
 * content script is already there; anywhere else it is injected now, which the
 * `activeTab` permission allows only for this tab and only after this click.
 */
chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  void checkTab(tab.id);
});

async function checkTab(tabId: number): Promise<void> {
  const msg: TabMessage = { type: 'check-page' };
  try {
    await chrome.tabs.sendMessage(tabId, msg);
    return;
  } catch {
    // No content script in this tab yet.
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    // chrome:// pages, the Web Store and PDF viewers can't be scripted. Say so on the badge.
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#6e7781' });
    await chrome.action.setBadgeText({ tabId, text: 'n/a' });
    setTimeout(() => void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => undefined), 3000);
  }
}
