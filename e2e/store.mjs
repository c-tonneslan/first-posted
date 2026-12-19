// Chrome Web Store images. Loads dist/ as an unpacked extension in Chrome for
// Testing, captures the real panel on live job pages (picked from the public
// APIs at run time, like the e2e test), and frames the captures at the store's
// sizes: screenshots 1280x800, small promo tile 440x280, marquee 1400x560.
// Writes docs/store/.
//
//   npm run store-images
//   E2E_GREENHOUSE=anthropic E2E_LEVER=zoox E2E_ASHBY=linear npm run store-images
//
// Everything is captured with a light color scheme. The job boards have no dark
// mode, and the options page would otherwise follow the machine's setting.
import puppeteer from 'puppeteer';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMBED_BOARD, pickCareerSiteJob, pickJobs } from './pick.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const out = path.join(root, 'docs', 'store');
const TIMEOUT = 90_000;
const HOST = 'first-posted-panel';

// Screenshot frame: a caption band on top, the browser viewport below. The page
// is zoomed a little so the panel's 12-14px text stays readable at store size.
const W = 1280;
const H = 800;
const BAND = 88;
const ZOOM = 1.15;
const VIEW = { width: Math.round(W / ZOOM), height: Math.round((H - BAND) / ZOOM), deviceScaleFactor: 2 * ZOOM };

const icon = `data:image/svg+xml;base64,${(await readFile(path.join(root, 'assets', 'icon.svg'))).toString('base64')}`;
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif`;
// From the icon's gradient (#1f9d7a to #0b5f7d).
const BAND_BG = 'linear-gradient(100deg, #0b5f7d 0%, #12787c 55%, #1f9d7a 100%)';
const TILE_BG = 'linear-gradient(135deg, #1f9d7a 0%, #137a79 55%, #0b5f7d 100%)';

await mkdir(out, { recursive: true });

const settle = (ms = 800) => new Promise((r) => setTimeout(r, ms));

async function shot(page) {
  return `data:image/png;base64,${await page.screenshot({ encoding: 'base64' })}`;
}

const waitForPanel = (page) =>
  page.waitForFunction(
    (id) => {
      const card = document.getElementById(id)?.shadowRoot?.querySelector('.card');
      return !!card && card.classList.contains('ok');
    },
    { timeout: TIMEOUT, polling: 250 },
    HOST,
  );

/** The job title on each board, so the frame starts just above it. */
const TITLE = { greenhouse: '.job__title', lever: '.posting-headline h2', ashby: 'h1.ashby-job-posting-heading' };

/**
 * Scroll so the job title sits 24px below the top of the viewport (or below a
 * fixed or sticky header) and the
 * panel under it is in view; if the panel would still end below the viewport,
 * scroll no further than needed to show it, title or not.
 */
function framePanel(page, ats) {
  return page.evaluate(
    (id, titleSel) => {
      const panel = document.getElementById(id).getBoundingClientRect();
      const title = document.querySelector(titleSel)?.getBoundingClientRect() ?? panel;
      // A fixed or sticky header (Lever: 110px fixed, Ashby: 100px sticky) would cover the title.
      const covered = Math.max(
        0,
        ...[...document.querySelectorAll('body *')]
          .filter((e) => ['fixed', 'sticky'].includes(getComputedStyle(e).position) && e.getBoundingClientRect().top <= 0 && e.getBoundingClientRect().height < window.innerHeight / 3)
          .map((e) => e.getBoundingClientRect().bottom),
      );
      const byTitle = title.top + window.scrollY - 24 - covered;
      const byBottom = panel.bottom + window.scrollY - window.innerHeight + 12;
      window.scrollTo(0, Math.max(0, byBottom > byTitle ? byBottom : byTitle));
    },
    HOST,
    TITLE[ats],
  );
}

/** Page-coordinate box spanning the given elements inside the panel's shadow root. Missing selectors are skipped. */
function boxOf(page, selectors, pad) {
  return page.evaluate(
    (id, selectors, pad) => {
      const sr = document.getElementById(id).shadowRoot;
      const rects = selectors.map((s) => sr.querySelector(s)).filter(Boolean).map((el) => el.getBoundingClientRect());
      if (!rects.length) throw new Error(`none of ${selectors.join(', ')} found`);
      const p = typeof pad === 'number' ? { top: pad, right: pad, bottom: pad, left: pad } : pad;
      const x = Math.min(...rects.map((r) => r.left)) - p.left + window.scrollX;
      const y = Math.min(...rects.map((r) => r.top)) - p.top + window.scrollY;
      const right = Math.max(...rects.map((r) => r.right)) + p.right + window.scrollX;
      const bottom = Math.max(...rects.map((r) => r.bottom)) + p.bottom + window.scrollY;
      return { x, y, width: right - x, height: bottom - y };
    },
    HOST,
    selectors,
    pad,
  );
}

/**
 * Crop part of the real panel for the promo tiles, at a high pixel ratio. The
 * panel is responsive, so it is narrowed first (`width` CSS px) to get a
 * shape that fits a tile without shrinking the text.
 */
async function crop(page, selectors, width) {
  await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 3 });
  await page.evaluate((id, w) => (document.getElementById(id).style.maxWidth = `${w}px`), HOST, width);
  await settle();
  // The card's own padding is 16px, so this lands on its inner edge. Less at the
  // bottom, so the divider under the last cropped element stays out.
  const clip = await boxOf(page, selectors, { top: 16, right: 16, bottom: 10, left: 16 });
  const src = `data:image/png;base64,${await page.screenshot({ encoding: 'base64', clip })}`;
  await page.evaluate((id) => (document.getElementById(id).style.maxWidth = '640px'), HOST);
  await page.setViewport(VIEW);
  return { src, width: clip.width, height: clip.height };
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function screenshotHtml(img, title, sub) {
  return `<!doctype html><html><head><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #fff; font-family: ${FONT}; }
    .band { height: ${BAND}px; display: flex; align-items: center; gap: 20px; padding: 0 36px;
      background: ${BAND_BG}; color: #fff; position: relative; z-index: 1;
      box-shadow: 0 1px 0 rgba(0,0,0,.08), 0 4px 14px rgba(5,50,60,.2); }
    .band img { width: 48px; height: 48px; flex: none; filter: drop-shadow(0 2px 4px rgba(0,0,0,.2)); }
    .text { flex: 1; min-width: 0; }
    .title { font-size: 27px; font-weight: 650; letter-spacing: -0.2px; line-height: 1.15; }
    .sub { font-size: 16px; opacity: .9; margin-top: 4px; line-height: 1.3; }
    .name { font-size: 15px; font-weight: 600; opacity: .85; white-space: nowrap; }
    .shot { display: block; width: ${W}px; height: ${H - BAND}px; object-fit: cover; object-position: top left; }
  </style></head><body>
    <div class="band"><img src="${icon}" alt=""><div class="text"><div class="title">${esc(title)}</div><div class="sub">${esc(sub)}</div></div><div class="name">First Posted</div></div>
    <img class="shot" src="${img}" alt="">
  </body></html>`;
}

/** A crop shown as a white card, sized to fit `maxW` x `maxH` without upscaling much. */
function cardImg(c, maxW, maxH) {
  const width = Math.round(Math.min(maxW, (maxH * c.width) / c.height));
  const height = Math.round((c.height * width) / c.width);
  return `<img src="${c.src}" alt="" style="display:block;width:${width}px;height:${height}px">`;
}

function promoHtml(head) {
  return `<!doctype html><html><head><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 440px; height: 280px; overflow: hidden; font-family: ${FONT}; }
    body { background: ${TILE_BG}; display: flex; align-items: center; padding: 0 20px 0 24px; gap: 18px; color: #fff; }
    .left { width: 150px; flex: none; }
    .left img { width: 60px; height: 60px; display: block; filter: drop-shadow(0 3px 6px rgba(0,0,0,.25)); }
    h1 { margin: 14px 0 8px; font-size: 30px; line-height: 1.02; font-weight: 700; letter-spacing: -0.5px; }
    p { margin: 0; font-size: 14px; line-height: 1.3; opacity: .92; }
    .card { border-radius: 12px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,30,40,.35); background: #fff; }
  </style></head><body>
    <div class="left"><img src="${icon}" alt=""><h1>First<br>Posted</h1><p>How long has this job really been open?</p></div>
    <div class="card">${cardImg(head, 228, 230)}</div>
  </body></html>`;
}

function marqueeHtml(panel) {
  return `<!doctype html><html><head><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 1400px; height: 560px; overflow: hidden; font-family: ${FONT}; }
    body { background: ${TILE_BG}; color: #fff; position: relative; }
    .copy { position: absolute; left: 72px; top: 0; bottom: 0; width: 600px; display: flex; flex-direction: column; justify-content: center; }
    .brand { display: flex; align-items: center; gap: 18px; }
    .brand img { width: 76px; height: 76px; filter: drop-shadow(0 3px 8px rgba(0,0,0,.25)); }
    h1 { margin: 0; font-size: 52px; font-weight: 700; letter-spacing: -1px; }
    .tag { margin: 26px 0 22px; font-size: 27px; line-height: 1.3; font-weight: 500; }
    ul { margin: 0; padding: 0; list-style: none; font-size: 18px; line-height: 1.4; opacity: .94; }
    li { padding-left: 26px; position: relative; margin: 7px 0; }
    li::before { content: ""; position: absolute; left: 4px; top: 9px; width: 8px; height: 8px; border-radius: 50%; background: #a7f3d0; }
    .card { position: absolute; right: 72px; top: 50%; transform: translateY(-50%); border-radius: 14px; overflow: hidden; background: #fff; box-shadow: 0 16px 40px rgba(0,30,40,.4); }
  </style></head><body>
    <div class="copy">
      <div class="brand"><img src="${icon}" alt=""><h1>First Posted</h1></div>
      <div class="tag">See how long a job has really been open, from the job board's own API.</div>
      <ul>
        <li>First-posted date and age on Greenhouse, Lever and Ashby</li>
        <li>Other open postings with the same title</li>
        <li>Pay range from the API or the job description</li>
      </ul>
    </div>
    <div class="card">${cardImg(panel, 600, 480)}</div>
  </body></html>`;
}

async function render(browser, html, width, height, file) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: path.join(out, file), type: 'png' });
  await page.close();
  console.log(`wrote docs/store/${file}`);
}

const profile = await mkdtemp(path.join(tmpdir(), 'first-posted-store-'));
const browser = await puppeteer.launch({
  headless: process.env.E2E_HEADFUL ? false : true,
  enableExtensions: [dist],
  pipe: true,
  userDataDir: profile,
  args: ['--no-first-run', '--no-default-browser-check', '--lang=en-US'],
});
try {
  const worker = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://') && t.url().endsWith('/background.js'),
    { timeout: 15_000 },
  );
  const extId = new URL(worker.url()).host;
  const extension = (await browser.extensions()).get(extId);
  const page = await browser.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await page.setViewport(VIEW);

  const [gh, lv, ab] = await pickJobs();
  const raw = {};
  const captureJob = async (job, zoom = ZOOM) => {
    console.log(`${job.ats}: ${job.title}  ${job.url}`);
    await page.setViewport({ width: Math.round(W / zoom), height: Math.round((H - BAND) / zoom), deviceScaleFactor: 2 * zoom });
    // networkidle2: Greenhouse replaces its whole <html> after hydration; let that finish first.
    await page.goto(job.url, { waitUntil: 'networkidle2', timeout: TIMEOUT });
    await waitForPanel(page);
    await settle(1500);
    await framePanel(page, job.ats);
    await settle();
    return shot(page);
  };

  raw.greenhouse = await captureJob(gh);
  const headCrop = await crop(page, ['.head', '.big', '.summary'], 300);
  const panelCrop = await crop(page, ['.head', '.rows'], 470);
  // Lever pages have a 110px fixed header and 40px titles that often wrap, and
  // their body text is already 16px, so they are captured unzoomed to fit.
  raw.lever = await captureJob(lv, 1);
  raw.ashby = await captureJob(ab);
  await page.setViewport(VIEW);

  // The toolbar button on a company career site that embeds Greenhouse.
  const embed = await pickCareerSiteJob(EMBED_BOARD);
  if (!embed) throw new Error(`${EMBED_BOARD} has no career-site posting to use`);
  console.log(`toolbar: ${embed.absolute_url}`);
  await page.goto(embed.absolute_url, { waitUntil: 'networkidle2', timeout: TIMEOUT });
  await page.triggerExtensionAction(extension);
  await waitForPanel(page);
  await settle(1500);
  raw.toolbar = await shot(page);

  // Options page, light, unzoomed like a normal browser tab.
  const opt = await browser.newPage();
  await opt.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await opt.setViewport({ width: W, height: H - BAND, deviceScaleFactor: 2 });
  await opt.goto(`chrome-extension://${extId}/options.html`);
  await opt.waitForSelector('input[data-feature="autoShow"]');
  await settle();
  raw.options = await shot(opt);

  await render(browser, screenshotHtml(raw.greenhouse, 'See how long a job has really been open', 'First-posted date from the job board API, repeated postings, and whether "updated" means anything'), W, H, '1-greenhouse.png');
  await render(browser, screenshotHtml(raw.lever, 'Dates from the API, not the page', 'On Lever: when the posting was created, other levels of the same role, and its salary range'), W, H, '2-lever.png');
  await render(browser, screenshotHtml(raw.ashby, 'Pay and repeated postings at a glance', 'On Ashby: published date, compensation, and how many of the company\'s roles are 90+ days old'), W, H, '3-ashby.png');
  await render(browser, screenshotHtml(raw.toolbar, 'Works on company career sites too', 'Click the toolbar button on pages that embed a Greenhouse job. Nothing is read until you click.'), W, H, '4-toolbar.png');
  await render(browser, screenshotHtml(raw.options, 'Private by design', 'Only talks to the Greenhouse, Lever and Ashby public APIs. No analytics, no tracking, no server.'), W, H, '5-options.png');
  await render(browser, promoHtml(headCrop), 440, 280, 'promo-small-440x280.png');
  await render(browser, marqueeHtml(panelCrop), 1400, 560, 'promo-marquee-1400x560.png');
} finally {
  await browser.close();
  await rm(profile, { recursive: true, force: true });
}
