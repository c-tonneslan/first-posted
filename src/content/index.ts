/**
 * Content script. Runs automatically on Greenhouse, Lever and Ashby job
 * pages, and is injected into any other tab when the user clicks the toolbar
 * button (activeTab). It figures out which job the page shows, asks the
 * service worker for the report, and renders it in a shadow root.
 */
import { detectJob, type PageSnapshot } from '../core/detect';
import type { PageCheckReply, ReportResult, Request, Result, TabMessage } from '../core/messages';
import { parseJobUrl, refKey } from '../core/route';
import { DEFAULT_FEATURES, FEATURES_KEY, normalizeFeatures, type Features } from '../core/settings';
import type { JobRef } from '../core/types';
import { STYLES } from './styles';
import { panelBody, type Actions, type LoadState } from './views';

const HOST_ID = 'first-posted-panel';
/** Marks our host elements. Must not collide with the state attribute set on <html> below. */
const HOST_ATTR = 'data-first-posted-host';
/** Set on window so a second injection (toolbar click after an extension reload) doesn't start twice. */
const RUNNING = '__firstPostedRunning';

type Placement = 'inline' | 'floating';

interface Mounted {
  key: string;
  ref: JobRef | null;
  /** `url`: from the page address on a job board. `toolbar`: from a toolbar click. */
  origin: 'url' | 'toolbar';
  placement: Placement;
  /** Location (path + query) the panel belongs to; a toolbar panel is dropped when it changes. */
  location: string;
}

let features: Features = { ...DEFAULT_FEATURES };
let mounted: Mounted | null = null;
let state: LoadState = { status: 'loading' };
let alive = true;
let dismissedKey = '';
let firstSeen = 0;

// ---------------------------------------------------------------- messaging

function contextAlive(): boolean {
  try {
    return alive && !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

async function send<T>(msg: Request): Promise<T> {
  if (!contextAlive()) throw new Error('Extension context invalidated');
  return (await chrome.runtime.sendMessage(msg)) as T;
}

function load(ref: JobRef, force = false): void {
  const key = refKey(ref);
  state = { status: 'loading', ats: ref.ats };
  render();
  send<ReportResult>({ type: 'job-report', ref, force })
    .then((res) => {
      if (mounted?.key !== key) return;
      state = res?.ok ? { status: 'ok', data: res.data, storedAt: res.storedAt } : { status: 'error', ats: ref.ats, error: res?.error ?? { kind: 'network', message: 'No response from the extension' } };
      render();
    })
    .catch((err: unknown) => {
      if (!contextAlive()) return teardown();
      if (mounted?.key !== key) return;
      state = { status: 'error', ats: ref.ats, error: { kind: 'network', message: String(err) } };
      render();
    });
}

// ---------------------------------------------------------------- host element

interface HostEl extends HTMLElement {
  _root?: ShadowRoot;
}

function host(): HostEl | null {
  return document.getElementById(HOST_ID) as HostEl | null;
}

function parseRgb(color: string): [number, number, number, number] | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?/.exec(color);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null;
}

/** The first non-transparent background behind an element, falling back to white. */
function effectiveBackground(el: Element | null): string {
  for (let e = el; e; e = e.parentElement) {
    const rgb = parseRgb(getComputedStyle(e).backgroundColor);
    if (rgb && rgb[3] > 0.5) return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  }
  return 'rgb(255, 255, 255)';
}

function isDark(color: string): boolean {
  const rgb = parseRgb(color);
  if (!rgb) return false;
  const [r, g, b] = rgb.map((c) => c / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
}

/** Copy the page's font, text color and background onto the host so the panel matches the board's theme. */
function theme(el: HostEl, reference: Element): void {
  const cs = getComputedStyle(reference);
  const bg = effectiveBackground(reference);
  el.style.setProperty('--fp-font', cs.fontFamily);
  el.style.setProperty('--fp-fg', cs.color);
  el.style.setProperty('--fp-bg', bg);
  el.dataset.mode = isDark(bg) ? 'dark' : 'light';
}

function createHost(m: Mounted): HostEl {
  const el = document.createElement('div') as HostEl;
  el.id = HOST_ID;
  el.setAttribute(HOST_ATTR, '');
  el.dataset.key = m.key;
  el.dataset.placement = m.placement;
  el.dataset.origin = m.origin;
  // Inline, so page CSS that happens to match a div here can't move or squash the panel.
  el.style.cssText =
    m.placement === 'inline'
      ? 'display:block;margin:20px 0 8px;max-width:640px;height:auto;line-height:normal;'
      : 'display:block;position:fixed;right:16px;bottom:16px;z-index:2147483646;width:min(400px, calc(100vw - 32px));height:auto;margin:0;';
  const root = el.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = STYLES;
  root.appendChild(style);
  el._root = root;
  return el;
}

function removeHost(): void {
  document.querySelectorAll(`div#${HOST_ID}, div[${HOST_ATTR}]`).forEach((el) => el.remove());
}

function actions(): Actions {
  const ref = mounted?.ref;
  return {
    refresh: ref ? () => load(ref, true) : undefined,
    openOptions: () => void send({ type: 'open-options' }).catch(() => undefined),
    close: mounted?.placement === 'floating' || mounted?.origin === 'toolbar' ? close : undefined,
  };
}

function close(): void {
  dismissedKey = mounted?.key ?? '';
  mounted = null;
  removeHost();
}

function render(): void {
  const el = host();
  if (!el?._root || !mounted) return;
  while (el._root.childNodes.length > 1) el._root.lastChild!.remove();
  el._root.appendChild(panelBody(state, features, actions(), Date.now()));
  // For tests and debugging: data-first-posted-state on <html>.
  document.documentElement.dataset.firstPostedState = state.status;
}

// ---------------------------------------------------------------- placement

interface Slot {
  insert(el: HTMLElement): void;
  /** Element whose font and color the panel copies. */
  reference: Element;
  /** Left offset in px so the panel lines up with the title. */
  indent?: number;
}

/** Where the panel goes on each job board: right under the title block. */
function findSlot(ref: JobRef | null): Slot | null {
  if (!ref) return null;
  const host = location.hostname;
  if (ref.ats === 'greenhouse' && /(^|\.)greenhouse\.io$/.test(host)) {
    const header = document.querySelector('.job__header');
    if (header) return { insert: (el) => header.after(el), reference: document.querySelector('.job__location') ?? header };
    // Older Greenhouse layout.
    const classic = document.querySelector('#header .company-name, #header');
    if (classic) return { insert: (el) => classic.closest('#header')!.after(el), reference: classic };
  }
  if (ref.ats === 'lever' && host === 'jobs.lever.co') {
    const headline = document.querySelector('.posting-headline');
    if (headline) return { insert: (el) => headline.appendChild(el), reference: headline.querySelector('.posting-categories') ?? headline };
  }
  if (ref.ats === 'ashby' && host === 'jobs.ashbyhq.com') {
    const h1 = document.querySelector('h1.ashby-job-posting-heading');
    // The title sits in a fixed-height wrapper; the panel goes after the wrapper, not inside it.
    const wrapper = h1?.parentElement;
    if (h1 && wrapper) {
      const indent = Math.max(0, Math.round(h1.getBoundingClientRect().left - (wrapper.parentElement ?? wrapper).getBoundingClientRect().left));
      return { insert: (el) => wrapper.after(el), reference: wrapper.parentElement?.querySelector('[class*="_details"]') ?? h1, indent };
    }
  }
  return null;
}

function currentLocation(): string {
  return location.pathname + location.search;
}

/** Mount (or keep) the panel for a ref. Idempotent: does nothing if it's already where it belongs. */
function mount(ref: JobRef | null, origin: Mounted['origin'], initial?: LoadState): void {
  const key = ref ? refKey(ref) : `message:${initial?.status === 'message' ? initial.title : ''}`;
  const slot = findSlot(ref);
  // Job boards render the header late (Ashby is a single-page app); wait a little for it.
  if (!slot && origin === 'url' && Date.now() - firstSeen < 4000) {
    schedule(500);
    return;
  }
  const placement: Placement = slot ? 'inline' : 'floating';

  const existing = host();
  if (mounted && existing?.isConnected && mounted.key === key && mounted.placement === placement) return;

  const sameJob = mounted?.key === key;
  removeHost();
  mounted = { key, ref, origin, placement, location: currentLocation() };
  const el = createHost(mounted);
  if (slot) {
    theme(el, slot.reference);
    if (slot.indent) el.style.marginLeft = `${slot.indent}px`;
    slot.insert(el);
  } else {
    theme(el, document.body);
    document.body.appendChild(el);
  }
  if (initial) {
    state = initial;
    render();
  } else if (sameJob && state.status !== 'loading') {
    // The page re-rendered and dropped our host; put the same result back.
    render();
  } else if (ref) {
    load(ref);
  }
}

// ---------------------------------------------------------------- toolbar click

function snapshot(): PageSnapshot {
  const urls = (sel: string, attr: string) =>
    Array.from(document.querySelectorAll(sel))
      .map((e) => (e as HTMLElement & Record<string, string>)[attr] ?? '')
      .filter((u) => /^https:\/\//.test(u))
      .slice(0, 500);
  return { url: location.href, iframeSrcs: urls('iframe[src]', 'src'), scriptSrcs: urls('script[src]', 'src'), linkHrefs: urls('a[href]', 'href') };
}

function flash(): void {
  const el = host();
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

async function checkPage(): Promise<PageCheckReply> {
  dismissedKey = '';
  if (mounted && host()?.isConnected && mounted.ref) {
    flash();
    return { ok: true, outcome: 'shown' };
  }
  const snap = snapshot();
  const found = detectJob(snap);
  switch (found.kind) {
    case 'found':
      // Even on a job board, a clicked panel is a toolbar panel: it stays when auto-show is off.
      mount(found.ref, 'toolbar');
      return { ok: true, outcome: 'shown', snapshot: snap };
    case 'greenhouse-id': {
      mount(null, 'toolbar', { status: 'loading', ats: 'greenhouse' });
      const res = await send<Result<JobRef | null>>({ type: 'resolve-greenhouse', id: found.id, boards: found.boards }).catch(() => null);
      if (res?.ok && res.data) {
        removeHost();
        mounted = null;
        mount(res.data, 'toolbar');
        return { ok: true, outcome: 'shown', snapshot: snap };
      }
      mount(null, 'toolbar', {
        status: 'message',
        title: 'Greenhouse job, board not found',
        body: `This page has a Greenhouse job id (gh_jid=${found.id}) but doesn't say which board it belongs to, and the ${found.boards.length === 1 ? 'board' : 'boards'} guessed from the address (${found.boards.join(', ')}) don't have it.`,
      });
      return { ok: true, outcome: 'none', snapshot: snap };
    }
    case 'ambiguous':
      mount(null, 'toolbar', {
        status: 'message',
        title: `${found.count} jobs linked from this page`,
        body: 'Open the job you are interested in, then click the First Posted button again.',
      });
      return { ok: true, outcome: 'ambiguous', snapshot: snap };
    case 'none':
      mount(null, 'toolbar', {
        status: 'message',
        title: 'No job found on this page',
        body: 'First Posted works on Greenhouse, Lever and Ashby job pages, and on company career pages that embed a Greenhouse job or link to exactly one job.',
      });
      return { ok: true, outcome: 'none', snapshot: snap };
  }
}

// ---------------------------------------------------------------- lifecycle

let lastLocation = '';

function ensure(): void {
  if (!contextAlive()) return teardown();
  const loc = currentLocation();
  if (loc !== lastLocation) {
    lastLocation = loc;
    firstSeen = Date.now();
    // A toolbar result belongs to the page it was asked on.
    if (mounted?.origin === 'toolbar' && mounted.location !== loc) close();
  }
  if (mounted?.origin === 'toolbar') {
    if (!host()?.isConnected && mounted.ref) mount(mounted.ref, 'toolbar');
    return;
  }
  const ref = parseJobUrl(location.href);
  if (!ref || !features.autoShow) {
    if (mounted?.origin === 'url') {
      mounted = null;
      removeHost();
    }
    return;
  }
  if (refKey(ref) === dismissedKey) return;
  mount(ref, 'url');
}

let scheduled = 0;
function schedule(delay = 150): void {
  if (scheduled) return;
  scheduled = window.setTimeout(() => {
    scheduled = 0;
    ensure();
  }, delay);
}

const observer = new MutationObserver(() => schedule());
const onNav = () => schedule(0);
let fallbackTimer = 0;
const navigationApi = (window as unknown as { navigation?: EventTarget }).navigation;

function onMessage(msg: TabMessage, sender: chrome.runtime.MessageSender, sendResponse: (r: PageCheckReply) => void): boolean {
  if (sender.id !== chrome.runtime.id || msg?.type !== 'check-page') return false;
  void checkPage().then(sendResponse, () => sendResponse({ ok: true, outcome: 'none' }));
  return true;
}

function teardown(): void {
  if (!alive) return;
  alive = false;
  observer.disconnect();
  window.removeEventListener('popstate', onNav);
  navigationApi?.removeEventListener('currententrychange', onNav);
  window.clearInterval(fallbackTimer);
}

async function start(): Promise<void> {
  const w = window as unknown as Record<string, unknown>;
  if (w[RUNNING] && document.getElementById(HOST_ID)) return;
  w[RUNNING] = true;
  // A copy of this script from before an extension reload may have left a host behind.
  removeHost();

  chrome.runtime.onMessage.addListener(onMessage);
  try {
    features = normalizeFeatures((await chrome.storage.local.get(FEATURES_KEY))[FEATURES_KEY]);
  } catch {
    // Defaults are fine.
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !contextAlive() || !(FEATURES_KEY in changes)) return;
    features = normalizeFeatures(changes[FEATURES_KEY]!.newValue);
    if (mounted) render();
    ensure();
  });

  window.addEventListener('popstate', onNav);
  navigationApi?.addEventListener('currententrychange', onNav);
  // Observe the document, not <html>: Greenhouse's React hydration fails on its
  // own (with or without this extension) and replaces the whole <html> element,
  // which would leave an observer on the old one silent.
  observer.observe(document, { childList: true, subtree: true });
  fallbackTimer = window.setInterval(() => {
    if (currentLocation() !== lastLocation) ensure();
  }, 1000);
  firstSeen = Date.now();
  ensure();
}

void start();
