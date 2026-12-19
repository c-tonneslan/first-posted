// End-to-end check: loads dist/ as an unpacked extension in Chrome for Testing
// (new headless mode), picks live job postings from the three public APIs
// (postings expire, so nothing is hardcoded), opens their real job pages,
// asserts the panel shows the same dates the API returns, exercises the
// toolbar button on company career sites, and saves README screenshots.
//
//   npm run e2e
//   E2E_GREENHOUSE=anthropic E2E_LEVER=zoox E2E_ASHBY=linear npm run e2e
//   E2E_HEADFUL=1 npm run e2e        # watch it
import puppeteer from 'puppeteer';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const shots = path.join(root, 'docs', 'screenshots');
const GREENHOUSE = process.env.E2E_GREENHOUSE ?? 'anthropic';
const LEVER = process.env.E2E_LEVER ?? 'zoox';
const ASHBY = process.env.E2E_ASHBY ?? 'linear';
// Company career sites: one that embeds the Greenhouse application iframe, one that renders its own page.
const EMBED_BOARD = process.env.E2E_EMBED_BOARD ?? 'airbnb';
const GH_JID_BOARD = process.env.E2E_GH_JID_BOARD ?? 'stripe';
const TIMEOUT = 60_000;
const DAY = 86_400_000;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

const ageOf = (iso) => Math.floor((Date.now() - Date.parse(iso)) / DAY);
const byOldest = (a, b) => Date.parse(a.date) - Date.parse(b.date);

/** Pick live postings. Each pick carries what the API says, for cross-checking the panel. */
async function pickJobs() {
  const gh = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${GREENHOUSE}/jobs`)).jobs;
  const titleCount = new Map();
  for (const j of gh) titleCount.set(j.title.trim().toLowerCase(), (titleCount.get(j.title.trim().toLowerCase()) ?? 0) + 1);
  const ghAll = gh.map((j) => ({ j, date: j.first_published })).filter((x) => x.date).sort(byOldest);
  // A long-open posting whose title appears more than once shows every part of the panel.
  const ghPick = ghAll.find((x) => ageOf(x.date) >= 90 && titleCount.get(x.j.title.trim().toLowerCase()) >= 2) ?? ghAll[0];

  const lv = await getJson(`https://api.lever.co/v0/postings/${LEVER}?mode=json`);
  const lvAll = lv.map((p) => ({ p, date: new Date(p.createdAt).toISOString() })).sort(byOldest);
  const lvPick = lvAll.find((x) => x.p.salaryRange) ?? lvAll[0];

  const ab = (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${ASHBY}?includeCompensation=true`)).jobs;
  const abAll = ab.map((j) => ({ j, date: j.publishedAt })).filter((x) => x.date).sort(byOldest);
  const hasComp = (j) => j.shouldDisplayCompensationOnJobPostings && (j.compensation?.summaryComponents ?? []).some((c) => c.compensationType === 'Salary' && c.minValue);
  const abPick = abAll.find((x) => hasComp(x.j)) ?? abAll[0];

  return [
    {
      ats: 'greenhouse',
      board: GREENHOUSE,
      url: `https://job-boards.greenhouse.io/${GREENHOUSE}/jobs/${ghPick.j.id}`,
      title: ghPick.j.title,
      date: ghPick.date,
      boardSize: gh.length,
      bigRe: /^(Open [\d,]+ days?|Posted today)$/,
    },
    {
      ats: 'lever',
      board: LEVER,
      url: lvPick.p.hostedUrl,
      title: lvPick.p.text,
      date: lvPick.date,
      boardSize: lv.length,
      payMin: lvPick.p.salaryRange?.min,
      bigRe: /^(Created [\d,]+ days? ago|Created today)$/,
    },
    {
      ats: 'ashby',
      board: ASHBY,
      url: abPick.j.jobUrl,
      title: abPick.j.title,
      date: abPick.date,
      boardSize: ab.filter((j) => j.isListed !== false).length,
      payMin: hasComp(abPick.j) ? abPick.j.compensation.summaryComponents.find((c) => c.compensationType === 'Salary').minValue : undefined,
      bigRe: /^(Open [\d,]+ days?|Posted today)$/,
    },
  ];
}

const profile = await mkdtemp(path.join(tmpdir(), 'first-posted-e2e-'));
await mkdir(shots, { recursive: true });

const browser = await puppeteer.launch({
  headless: process.env.E2E_HEADFUL ? false : true, // true = Chrome's new headless mode
  enableExtensions: [dist],
  pipe: true,
  userDataDir: profile,
  args: ['--no-first-run', '--no-default-browser-check', '--lang=en-US'],
});

const panel = (page) =>
  page.evaluate(() => {
    const host = document.getElementById('first-posted-panel');
    const sr = host?.shadowRoot;
    const card = sr?.querySelector('.card');
    if (!card) return null;
    const row = (name) => sr.querySelector(`[data-row="${name}"]`)?.textContent.replace(/\s+/g, ' ').trim() ?? null;
    return {
      hosts: document.querySelectorAll('#first-posted-panel').length,
      placement: host.dataset.placement,
      origin: host.dataset.origin,
      mode: host.dataset.mode,
      state: [...card.classList].find((c) => ['ok', 'error', 'message', 'loading'].includes(c)),
      pill: sr.querySelector('.pill')?.textContent ?? null,
      big: sr.querySelector('.big')?.textContent ?? null,
      summary: sr.querySelector('.summary')?.textContent ?? null,
      posted: row('posted'),
      updated: row('updated'),
      pay: row('pay'),
      dupes: row('dupes'),
      company: row('company'),
      foot: sr.querySelector('.foot')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      // Smallest rendered row label height: catches page CSS leaking in and collapsing lines.
      minRowHeight: Math.min(...[...sr.querySelectorAll('dt')].map((e) => e.getBoundingClientRect().height)),
    };
  });

const waitForPanel = (page, timeout = TIMEOUT) =>
  page.waitForFunction(
    () => {
      const card = document.getElementById('first-posted-panel')?.shadowRoot?.querySelector('.card');
      return !!card && !card.classList.contains('loading');
    },
    { timeout, polling: 250 },
  );

async function clipTo(page, selector, { top = 0, pad = 24 } = {}) {
  const box = await page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    return { y: r.top + window.scrollY, height: r.height };
  });
  return { x: 0, y: top, width: page.viewport().width, height: Math.ceil(box.y + box.height + pad - top) };
}

const settle = (ms = 700) => new Promise((r) => setTimeout(r, ms));

try {
  console.log(`Chrome ${await browser.version()}`);
  const worker = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://') && t.url().endsWith('/background.js'),
    { timeout: 15_000 },
  );
  const extId = new URL(worker.url()).host;
  check('extension service worker started', true, extId);
  const extension = (await browser.extensions()).get(extId);

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });

  // ---------------------------------------------------------------- options page
  await page.goto(`chrome-extension://${extId}/options.html`);
  await page.waitForSelector('input[data-feature="autoShow"]');
  const toggles = await page.$$eval('input[data-feature]', (els) => els.map((e) => [e.dataset.feature, e.checked]));
  check('options page lists 5 feature toggles, all on by default', toggles.length === 5 && toggles.every(([, c]) => c), JSON.stringify(toggles));
  await page.setViewport({ width: 800, height: 900, deviceScaleFactor: 2 });
  await page.screenshot({ path: path.join(shots, 'options.png'), fullPage: true });
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });

  // ---------------------------------------------------------------- the three job boards
  const jobs = await pickJobs();
  for (const job of jobs) {
    console.log(`\n${job.ats}: ${job.title}\n  ${job.url}\n  API date ${job.date} (${ageOf(job.date)} days), ${job.boardSize} postings on the board`);
    await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    await waitForPanel(page);
    await settle();
    const p = await panel(page);
    console.log(`  ${JSON.stringify(p)}`);
    const shownDays = Number((/([\d,]+) days?/.exec(p?.big ?? '')?.[1] ?? (/today/.test(p?.big ?? '') ? '0' : 'NaN')).replace(/,/g, ''));
    const apiDays = ageOf(job.date);
    const expectedLabel = apiDays < 30 ? 'Fresh' : apiDays < 90 ? 'Open a while' : 'Long-open';
    check(`[${job.ats}] panel renders inline under the job title, exactly once`, p?.state === 'ok' && p.placement === 'inline' && p.hosts === 1, `${p?.state} ${p?.placement} hosts=${p?.hosts}`);
    check(`[${job.ats}] panel text is laid out, not collapsed by the page's CSS`, (p?.minRowHeight ?? 0) >= 14, `smallest row ${p?.minRowHeight}px`);
    check(`[${job.ats}] headline age matches the API date`, job.bigRe.test(p?.big ?? '') && Math.abs(shownDays - apiDays) <= 1, `"${p?.big}" vs ${apiDays} days from the API`);
    check(`[${job.ats}] verdict follows the documented thresholds`, p?.pill === expectedLabel, `${p?.pill}, expected ${expectedLabel}`);
    const apiDate = new Date(job.date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
    check(`[${job.ats}] posted row shows the API date and field`, (p?.posted ?? '').startsWith(apiDate) && /first_published|createdAt|publishedAt/.test(p?.posted ?? ''), p?.posted);
    const openRoles = Number((/^([\d,]+) open roles?/.exec(p?.company ?? '')?.[1] ?? 'NaN').replace(/,/g, ''));
    check(`[${job.ats}] company context counts the board's open roles`, Math.abs(openRoles - job.boardSize) <= 2 && /open 90\+ days/.test(p?.company ?? ''), `${p?.company} vs ${job.boardSize} from the API`);
    check(`[${job.ats}] duplicates row is present`, !!p?.dupes, p?.dupes);
    if (job.payMin) {
      check(`[${job.ats}] pay row shows the structured range`, (p?.pay ?? '').includes(`$${job.payMin.toLocaleString('en-US')}`), p?.pay);
    } else {
      check(`[${job.ats}] pay row is present`, !!p?.pay, p?.pay);
    }
    if (job.ats === 'greenhouse') check('[greenhouse] last-updated row is present', !!p?.updated, p?.updated);
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(300);
    await page.screenshot({ path: path.join(shots, `${job.ats}.png`), clip: await clipTo(page, '#first-posted-panel') });
  }

  // ---------------------------------------------------------------- simulated dark board theme
  // None of the three hosted boards has a dark mode, but companies can theme
  // their boards. Make the Greenhouse page dark and check the panel follows.
  const gh = jobs[0];
  // Wait for the network to go quiet: Greenhouse replaces the whole <html> element
  // after its React hydration fails, which would also drop an injected style tag.
  await page.goto(gh.url, { waitUntil: 'networkidle2', timeout: TIMEOUT });
  await waitForPanel(page);
  await settle(1500);
  await page.addStyleTag({ content: 'html, body, main, .job-post-container { background: #0d1117 !important; color: #e6edf3 !important; } .job__header *, .job__location, .job__description * { color: #e6edf3 !important; }' });
  await page.evaluate(() => document.getElementById('first-posted-panel')?.remove());
  await page.waitForFunction(() => document.getElementById('first-posted-panel')?.dataset.mode === 'dark', { timeout: 10_000 }).catch(() => undefined);
  await waitForPanel(page);
  await settle();
  const dark = await panel(page);
  check('panel switches to dark styling on a dark board theme (simulated)', dark?.mode === 'dark' && dark.state === 'ok', `mode=${dark?.mode}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(shots, 'greenhouse-dark-simulated.png'), clip: await clipTo(page, '#first-posted-panel') });

  // ---------------------------------------------------------------- options take effect live
  const opts = await browser.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html`);
  await opts.waitForSelector('input[data-feature="pay"]');
  await opts.$eval('input[data-feature="pay"]', (el) => el.click());
  await page.bringToFront();
  await page.waitForFunction(() => !document.getElementById('first-posted-panel')?.shadowRoot?.querySelector('[data-row="pay"]'), { timeout: 10_000 }).catch(() => undefined);
  const noPay = await panel(page);
  check('turning off "Pay range" in the options hides it on an open job page', noPay?.state === 'ok' && noPay.pay === null, `pay=${noPay?.pay}`);
  await opts.$eval('input[data-feature="pay"]', (el) => el.click());
  await opts.close();
  // Background tabs get no animation frames, which stalls clicks; make sure the job tab is in front.
  await page.bringToFront();

  // ---------------------------------------------------------------- Ashby soft navigation
  await page.goto(`https://jobs.ashbyhq.com/${ASHBY}`, { waitUntil: 'networkidle2', timeout: TIMEOUT });
  const listedHosts = await page.evaluate(() => document.querySelectorAll('#first-posted-panel').length);
  const link = await page.$(`a[href*="/${ASHBY}/"][href*="-"]`);
  if (link) {
    await page.evaluate(() => (window.__fpMarker = 1));
    await link.evaluate((a) => a.click());
    await waitForPanel(page);
    const soft = await page.evaluate(() => window.__fpMarker === 1);
    const p = await panel(page);
    check('Ashby: no panel on the board list, then one after clicking into a job', listedHosts === 0 && p?.state === 'ok' && p.hosts === 1, `${soft ? 'soft' : 'full'} navigation to ${page.url()}`);
  } else {
    check('Ashby: board list has job links', false, 'no job link found');
  }

  // ---------------------------------------------------------------- toolbar button on company career sites
  const embedJob = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${EMBED_BOARD}/jobs`)).jobs.find((j) => /gh_jid=/.test(j.absolute_url));
  if (embedJob) {
    console.log(`\nembedded Greenhouse: ${embedJob.absolute_url}`);
    await page.goto(embedJob.absolute_url, { waitUntil: 'networkidle2', timeout: TIMEOUT });
    const before = await page.evaluate(() => !!document.getElementById('first-posted-panel'));
    await page.triggerExtensionAction(extension);
    await waitForPanel(page);
    await settle();
    const p = await panel(page);
    console.log(`  ${JSON.stringify(p)}`);
    check(
      `toolbar click on ${new URL(embedJob.absolute_url).hostname} finds the embedded Greenhouse job (activeTab)`,
      !before && p?.state === 'ok' && p.placement === 'floating' && p.origin === 'toolbar' && Math.abs(Number((/([\d,]+) days?/.exec(p.big ?? '')?.[1] ?? '0').replace(/,/g, '')) - ageOf(embedJob.first_published)) <= 1,
      `${p?.big}; API says ${ageOf(embedJob.first_published)} days`,
    );
    await page.screenshot({ path: path.join(shots, 'toolbar-embedded.png') });
  } else {
    check(`${EMBED_BOARD} has a gh_jid career page`, false);
  }

  const jidJob = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${GH_JID_BOARD}/jobs`)).jobs.find((j) => /gh_jid=/.test(j.absolute_url));
  if (jidJob) {
    console.log(`\ngh_jid without embed: ${jidJob.absolute_url}`);
    await page.goto(jidJob.absolute_url, { waitUntil: 'networkidle2', timeout: TIMEOUT });
    await page.triggerExtensionAction(extension);
    await waitForPanel(page);
    const p = await panel(page);
    check(`toolbar click on ${new URL(jidJob.absolute_url).hostname} confirms the board through the API`, p?.state === 'ok' && (p.big ?? '').length > 0, `${p?.state}: ${p?.big}`);
  }

  await page.goto('https://example.com/', { waitUntil: 'domcontentloaded' });
  await page.triggerExtensionAction(extension);
  await waitForPanel(page, 15_000);
  const none = await panel(page);
  check('toolbar click on a page without a job says so', none?.state === 'message' && /No job found/.test(none.big ?? ''), none?.big);
} catch (err) {
  check('e2e run completed without exceptions', false, err?.stack ?? String(err));
} finally {
  await browser.close();
  await rm(profile, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
