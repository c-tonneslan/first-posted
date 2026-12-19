<p align="center">
  <img src="assets/icon.svg" width="88" height="88" alt="First Posted icon">
</p>

<h1 align="center">First Posted</h1>

<p align="center">
  <b>See how long a job has really been open before you spend an evening on the application.</b>
</p>

<p align="center">
  <a href="https://github.com/c-tonneslan/first-posted/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/c-tonneslan/first-posted/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/manifest-v3-4c1">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

First Posted is a Chrome extension that adds a small panel to job pages hosted by Greenhouse, Lever and Ashby. It shows when the job was first posted and how many days ago, according to the job board's own public API rather than the page. It also shows whether the same title is posted more than once at the company, how many of the company's open roles are 90+ days old, when a Greenhouse posting was last updated (and whether that update was really about this job), and the pay range when the API or the description states one.

![First Posted panel on a Greenhouse job page: open 729 days, 6 other postings with the same title](docs/screenshots/greenhouse.png)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/lever.png" alt="Panel on a Lever job page"></td>
    <td width="50%"><img src="docs/screenshots/ashby.png" alt="Panel on an Ashby job page"></td>
  </tr>
  <tr>
    <td align="center"><sub>Lever: a posting created in 2016, with its salaryRange</sub></td>
    <td align="center"><sub>Ashby: published 332 days ago, with compensation</sub></td>
  </tr>
</table>

<sub>All screenshots are real: they were captured by the end-to-end test (`npm run e2e`) with the unpacked extension loaded in headless Chrome for Testing, against live job pages picked from the APIs at run time, on 2026-12-19.</sub>

## Why this exists

I'm looking for a job, and the first thing I want to know about a listing is how long it has been up. A role that opened last week and a role that has sat on the board for two years are very different bets, but job pages almost never say which one you are looking at. Some show "posted 3 days ago" because the listing was bumped; most show nothing.

The applicant tracking systems behind most tech job boards do know, and three of the biggest publish it in unauthenticated JSON APIs: Greenhouse's `first_published`, Lever's `createdAt` and Ashby's `publishedAt`. I recorded six real boards on 2026-12-19 (these are the test fixtures):

| Board | Open postings | Open 90+ days | Median age |
| --- | ---: | ---: | ---: |
| Anthropic (Greenhouse) | 727 | 282 (39%) | 64 days |
| Discord (Greenhouse) | 23 | 3 (13%) | 31 days |
| Zoox (Lever) | 272 | 100 (37%) | 65 days |
| Palantir (Lever) | 315 | 260 (83%) | 541 days |
| Linear (Ashby) | 32 | 17 (53%) | 135 days |
| Ramp (Ashby) | 183 | 57 (31%) | 51 days |

A long-open posting is not proof of anything. Some roles are evergreen (Palantir posts the same engineering roles in many cities and keeps them up for years), some are hard to fill, and some are still open because the company stopped looking without taking the posting down. First Posted doesn't try to tell those apart and never calls a job fake. It puts the dates on the page so you can weigh them yourself.

## What it shows

On a job page, right under the title:

- **Age**: "Open 247 days" from the first-posted date, or "Created 3,967 days ago" on Lever (see [why Lever says "Created"](#what-the-numbers-mean)).
- **Verdict**: *Fresh*, *Open a while* or *Long-open*, from the [thresholds below](#verdict-thresholds), plus one or two factual sentences about repeated postings.
- **First posted** date and the API field it came from.
- **Last updated** (Greenhouse only), with a *batch edit* tag when many postings on the board changed in the same hour, or a *refreshed* tag when only this job was updated at least 30 days after posting. See [What "last updated" means](#what-last-updated-means).
- **Same title**: other open postings at the company with the same title once case, punctuation, abbreviations and location qualifiers are ignored, oldest first, with links and ages. Postings that are the same Greenhouse job under another title, and the same role at other seniority levels, are listed separately.
- **Company context**: open roles on the board, how many are 90+ days old, and the median age.
- **Pay**: from Greenhouse `pay_input_ranges`, Lever `salaryRange` or Ashby `compensation`, or else an explicit dollar range in the description. If there is none, it says so. See [Pay](#pay).

The panel copies the page's font and text color, and switches to a dark style when the board's background is dark. None of the three hosted boards has a dark mode, but companies can theme their boards; the e2e test checks this by darkening a Greenhouse page with injected CSS:

<p><img src="docs/screenshots/greenhouse-dark-simulated.png" width="640" alt="Panel on a Greenhouse page darkened by the e2e test"></p>

**Toolbar button.** Clicking the First Posted button checks the current tab. That covers company career sites that embed a Greenhouse application form (`careers.example.com/jobs/123?gh_jid=123`), which are common, without the extension needing access to every website. See [Permissions](#permissions).

<p><img src="docs/screenshots/toolbar-embedded.png" width="640" alt="Floating panel on careers.airbnb.com after clicking the toolbar button"></p>

**Options page**: a toggle per feature (including "show automatically", so the panel only appears when you click the button), and a cache reset.

<p><img src="docs/screenshots/options.png" width="480" alt="Options page"></p>

## What the numbers mean

Everything comes from the public job board APIs. Nothing is scraped from the job page, and nothing is estimated.

| Shown | Greenhouse | Lever | Ashby |
| --- | --- | --- | --- |
| Request | `GET boards-api.greenhouse.io/v1/boards/{board}/jobs`, then `…/jobs/{id}?pay_transparency=true` | `GET api.lever.co/v0/postings/{company}?mode=json` | `GET api.ashbyhq.com/posting-api/job-board/{org}?includeCompensation=true` |
| Age and verdict | now − `first_published` | now − `createdAt` (epoch ms) | now − `publishedAt` |
| Last updated | `updated_at`, compared with every other posting's `updated_at` | not available | not available |
| Same title | `title` and `location.name` of every posting on the board | `text` and `categories.allLocations` / `categories.location` | `title`, `location` and `secondaryLocations` |
| Same Greenhouse job | postings sharing `internal_job_id` | n/a | n/a |
| Open roles, 90+ days, median age | every posting in the board list | every posting in the list | every posting with `isListed` not false |
| Pay | `pay_input_ranges` (`min_cents`, `max_cents`, `currency_type`, `title`), else the description (`content`) | `salaryRange` (`min`, `max`, `currency`, `interval`), else `descriptionPlain`, `lists`, `additionalPlain`, `salaryDescriptionPlain` | `compensation.compensationTiers` / `summaryComponents` with `compensationType: "Salary"`, only if `shouldDisplayCompensationOnJobPostings` is true; else `descriptionPlain` |

Each of these fields was seen in real responses, which are recorded in [`test/fixtures/`](test/fixtures/).

Notes on the dates:

- **Greenhouse `first_published`** is when the posting was first published. If a company deletes a posting and creates a new one, the new one starts from zero; that is what the "Same title" list is for.
- **Lever `createdAt`** is when the posting was created in Lever, which can be before it went live, and is kept when an old posting is reopened. Zoox has an open posting created in February 2016 and Palantir one from December 2009. Because "open for 16 years" would overstate what the field says, the Lever headline reads "Created N days ago" instead of "Open N days".
- **Ashby `publishedAt`** is when the posting was published. Ashby's public API has no update date.
- Ages are whole days. Dates are shown in UTC, so they match the API, not your time zone.

### Verdict thresholds

Days since first posted (Lever: since created). The values live in [`src/core/analysis.ts`](src/core/analysis.ts) and the tests pin them.

| Verdict | Rule |
| --- | --- |
| **Fresh** | under **30** days |
| **Open a while** | **30** to **89** days |
| **Long-open** | **90** days or more |
| **Age unknown** | the API returned no date |

Repeated postings and refreshes are added to the sentence under the verdict as facts ("6 other open postings have the same title."). They don't change the label.

### What "last updated" means

Greenhouse's `updated_at` looked like the obvious signal for a reposted or bumped job. In the data it mostly isn't: it changes whenever anything about a posting is saved, including edits that touch every job on the board at once. On the recorded Anthropic board, 570 of 727 postings were updated within the same hour on 2026-12-10, and Stripe, GitLab and Databricks showed the same pattern when I checked them.

So First Posted compares each posting's `updated_at` with every other posting on the board:

- **Batch edit**: at least 10% of the board, but no fewer than 3 and no more than 10 postings (including this one), were updated within an hour of it. The panel says how many, and that this is not a sign the job was reposted.
- **Refreshed**: otherwise, if the update came at least **30 days** after first posting. The panel says how many days, and that Greenhouse doesn't say what changed.
- Anything else is shown as a plain date.

On the recorded Anthropic board, 466 postings were updated 30+ days after first posting; 441 of those were batch edits, which leaves 25 shown as refreshed. On Discord's board it is 1 of 9.

### Same title

Titles are compared by a normalized key ([`src/core/titles.ts`](src/core/titles.ts), with tests in [`test/titles.test.ts`](test/titles.test.ts)):

1. Lower-case, strip accents, `&` → `and`, punctuation → spaces.
2. Expand a few abbreviations: `Sr` → senior, `Jr` → junior, `Mgr`, `VP`, `SWE`, `SDE`, `ML`, and full stack / front end / back end spellings.
3. Drop qualifiers after ` - `, ` – `, ` | `, or in parentheses or brackets, when they are only a location or work mode (`Remote`, `US`, `EMEA`, `Hybrid`, a country, or a place named in the posting's own location). Comma parts are only dropped when they name the posting's own location, because many companies use commas for the team: "Account Executive, Enterprise" and "Account Executive, Mid-Market" stay different.
4. Seniority is kept, so "Software Engineer II" and "Senior Software Engineer" are not duplicates. They appear under **Other levels**, which compares titles with seniority words (`intern`, `junior`, `senior`, `staff`, `principal`, `new grad`, a leading `lead`) and trailing levels (`II`, `3`, `L5`) removed.

Greenhouse postings that share an `internal_job_id` are one job in Greenhouse published more than once. They can have different titles: on the recorded Anthropic board, "Account Executive, AI Native" and "Account Executive, Startups" share one. Those are shown under **Same job**.

### Pay

Structured fields first, in the employer's own words:

- Greenhouse `pay_input_ranges` (cents, converted to dollars), labelled with its `title`, e.g. "Annual Salary".
- Lever `salaryRange`, with `interval` mapped: `per-year-salary` → / year, `per-hour-wage` → / hour, `per-month-salary`, `per-week-salary`. An interval I haven't seen is shown as is, not guessed.
- Ashby salary components, one line per compensation tier with the tier's title ("NYC/SF", "Nationwide"). Equity, bonus and commission are left out. If the employer turned off `shouldDisplayCompensationOnJobPostings`, nothing is shown, so the panel never reveals more than the job page does.

Otherwise, [`extractPayFromText`](src/core/pay.ts) looks for an explicit dollar range of the kind US pay-transparency laws require. It is deliberately conservative and accepts a range only when all of these hold:

- two dollar amounts with `-`, `–`, `—`, `to` or `and` between them (`$150,000 - $200,000`, `$150K–$200K`, `$150-200K`, `$28/hour to $47/hour`); a single figure is ignored;
- a pay word (salary, compensation, base, pay, wage, OTE, hourly, annual, per year, …) within 200 characters before or 80 after;
- not followed by million, billion, M, B, ARR, revenue, funding, deals, quota or similar;
- min ≤ max ≤ 4 × min;
- yearly between $15,000 and $2,000,000, hourly between $7 and $500 (only when the text says hourly), monthly between $1,000 and $100,000. A range under $15,000 with no stated unit is dropped.

Only `$` amounts are read from text; other currencies come only from structured fields. "$" alone is shown as "$", not assumed to be USD.

As a one-off check on 2026-12-19 (not part of the test suite), I ran the extractor over 2,118 postings from seven Lever boards (741 postings) and five Ashby boards (1,377). Where a posting had both structured pay and a range in its text, the two agreed in 36 cases; in 11 they differed because the text lists other figures (a different location tier, or the hourly equivalent of a salary), which is why structured fields win. It also found a range in 334 postings that had no structured pay. Many of those repeat the same boilerplate, so I read the 30 left after removing repeats (from Zoox, Ro, Palantir, Linear and Notion), and all 30 were the employer's stated pay range.

### Real examples

The fixture targets, recorded on 2026-12-19:

| Job | Board | First posted | Verdict | Same title | Pay |
| --- | --- | --- | --- | --- | --- |
| Account Executive, AI Native | Anthropic (Greenhouse) | 2024-12-20 (729 days) | Long-open | none; 1 more posting is the same Greenhouse job | $222,800 – $290,000 USD / year |
| Applied AI Architect, Industries | Anthropic (Greenhouse) | 2024-12-20 (729 days) | Long-open | 6 (Munich, London ×2, Milan, Paris, Zürich) | $240,000 – $315,000 USD / year |
| Software Engineer - Motion Planning | Zoox (Lever) | created 2016-02-08 (3,967 days) | Long-open | none; 1 other level | $168,000 – $270,000 USD / year |
| Forward Deployed Software Engineer | Palantir (Lever) | created 2009-12-05 (6,223 days) | Long-open | 7 | none |
| Product Manager | Linear (Ashby) | 2026-01-21 (331 days) | Long-open | 1 (Europe) | $204,000 – $252,000 USD / year, US Remote |
| Customer Activation Manager &#124; Enterprise | Ramp (Ashby) | 2025-03-27 (631 days) | Long-open | none | two tiers: Nationwide, NYC/SF |
| QA Automation Engineer, Oracle ERP | Discord (Greenhouse) | 2026-12-15 (4 days) | Fresh | none | $156,000 – $175,500 USD / year |

### Limitations

- **Only Greenhouse, Lever and Ashby.** Workday, iCIMS, SmartRecruiters, Workable and others are not supported. LinkedIn and Indeed are deliberately not read at all: their terms forbid it, and they don't expose these dates anyway.
- **EU-hosted boards** (`job-boards.eu.greenhouse.io`, `jobs.eu.lever.co`) use different API hosts that I haven't verified, so they aren't supported.
- **A deleted and recreated posting starts from zero.** No API exposes a posting's history. The "Same title" list catches the case where the old one is still up; it can't see postings that were taken down.
- **Lever's `createdAt` is not a publish date** (see above), and Ashby has no update date, so "Last updated" is Greenhouse only.
- **Title matching is heuristic.** Two different roles with the same generic title ("Software Engineer") at a big company are listed as the same title; check the locations and links. A location qualifier I don't recognize keeps two postings apart.
- **Batch-edit detection needs a board.** On a board with very few postings, a batch of 2 can't be told apart from two unrelated edits; the minimum is 3.
- **Big boards are big downloads.** Lever and Ashby return every posting with its full description in one response: OpenAI's Ashby board was about 15 MB and Palantir's Lever board about 6 MB on 2026-12-19. The extension keeps only a trimmed index (no descriptions) in its cache, so it is downloaded at most once per board every 6 hours.
- **Ashby has no public single-job endpoint**, so an Ashby job that is unlisted, or newer than the cached board, causes one extra board request before the panel says it isn't on the board.
- **Toolbar detection on company sites** works when the page has a Greenhouse application iframe or embed script, an Ashby embed script with `ashby_jid`, or exactly one link to a supported job page. For a `gh_jid` with no embed (stripe.com renders its own job pages), up to 3 board names are guessed from the hostname and each is checked against the API; only a board that returns the job is used. A company whose board name doesn't match its domain can't be found this way.
- **Job board page layouts change.** The panel is placed by each board's current class names (`.job__header`, `.posting-headline`, `h1.ashby-job-posting-heading`). If one stops matching, the panel falls back to a floating card instead of disappearing.
- **Cached results can be up to 6 hours old.** The footer says when the data was fetched; Refresh asks again.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Feature toggles, and the 6-hour cache of board indexes and reports, in `chrome.storage.local`. |
| Host access to `boards-api.greenhouse.io`, `api.lever.co`, `api.ashbyhq.com` | The background worker's only data sources. Greenhouse doesn't send CORS headers, so an extension can't read it without host permission. |
| Content script on `job-boards.greenhouse.io`, `boards.greenhouse.io`, `jobs.lever.co`, `jobs.ashbyhq.com` | To show the panel automatically on hosted job pages. It reads the page URL and inserts the panel; it doesn't read or send page content. |
| `activeTab` | Temporary access to the current tab only, only after you click the toolbar button. This is how company career sites are supported without "read and change all your data on all websites". |
| `scripting` | Paired with `activeTab`: injects the extension's own bundled content script into that tab after the click. |

No other permissions. In particular, no `<all_urls>`, no `tabs`, no `history`, no `cookies`.

## Install

### From source

```sh
git clone https://github.com/c-tonneslan/first-posted.git
cd first-posted
npm ci
npm run build        # outputs dist/
```

Open `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and choose the `dist/` folder. `npm run watch` rebuilds on save; click the reload icon on `chrome://extensions` to pick up changes.

Requires Chrome 116 or newer. Other Chromium browsers that support Manifest V3 should work but are untested.

## Privacy

- **No analytics, no tracking, no accounts, no remote code.** The extension has no server.
- **Requests go only to the three job board APIs**, from the background service worker, with no cookies and no referrer. The client refuses any other origin (there is a test for this).
- **Other websites are only read after you click the toolbar button**, and then only the page's address and the addresses of its links, frames and scripts.
- **Cached data** (trimmed board indexes and computed reports, no descriptions) is kept in `chrome.storage.local` for 6 hours. "Clear cached results" in the options deletes it.

## Architecture

```mermaid
flowchart LR
  subgraph Tab["Job page tab"]
    CS["Content script<br/>URL / embed detection,<br/>shadow-DOM panel"]
  end
  subgraph Ext["Extension"]
    SW["Service worker<br/>message router, in-flight de-dup,<br/>toolbar click (activeTab)"]
    Core["src/core (pure TypeScript)<br/>ATS adapters · titles · pay · analysis · report"]
    Cache[("chrome.storage.local<br/>6h board index + report cache<br/>feature toggles")]
    Opt["Options page"]
  end
  APIs[("boards-api.greenhouse.io<br/>api.lever.co<br/>api.ashbyhq.com")]

  CS -- "runtime.sendMessage {job-report}" --> SW
  SW -- "report or typed error" --> CS
  SW -- "tabs.sendMessage {check-page}" --> CS
  SW <--> Cache
  SW --> Core
  SW -- "fetch, no cookies" --> APIs
  Opt -- "toggles" --> Cache
  Opt -- "clear cache" --> SW
```

- **`src/core/`** holds all logic and has no `chrome.*` dependency. The service worker, the fixture recorder and the tests all use it.
- **`src/background/`** is the only place that talks to the network.
- **`src/content/`** finds the job (from the URL, or from the page's embeds after a toolbar click), mounts the panel in a shadow root under the title, and re-mounts it when the page re-renders. It observes the whole document, not `<html>`: Greenhouse's React hydration fails on its own (with or without this extension) and replaces the `<html>` element after load, which silently stopped an earlier version's observer.
- **Requests per job**: Greenhouse 2 (board list, then the job for pay and description), Lever 1, Ashby 1. A second job on a board already cached costs Greenhouse 1 request and Lever and Ashby none, since their lists include pay.

**Bundler: esbuild**, the same setup as [merge-odds](https://github.com/c-tonneslan/merge-odds): three entry points, IIFE bundles for the content script and options page, an ES module for the service worker ([`scripts/build.mjs`](scripts/build.mjs)).

## Development

| Command | What it does |
| --- | --- |
| `npm run build` | Bundle into `dist/` |
| `npm run watch` | Rebuild on change |
| `npm test` | Vitest unit tests (recorded fixtures, no network) |
| `npm run lint` / `npm run typecheck` | ESLint, `tsc --noEmit` |
| `npm run check` | All four of the above |
| `npm run e2e` | Build, launch Chrome for Testing in new headless mode with the extension loaded, pick live postings from each API, open their job pages, check the panel against the API's dates and counts, click the toolbar button on two company career sites and a page with no job, and write the screenshots in `docs/screenshots/` |
| `npm run store-images` | Build, then capture the Chrome Web Store screenshots and promo tiles into `docs/store/` from live job pages (see [docs/STORE_LISTING.md](docs/STORE_LISTING.md#images)) |
| `npm run record-fixtures` | Re-record `test/fixtures/` from the live APIs (`npm run record-fixtures -- greenhouse/anthropic` for one board) |
| `npm run icons` | Rasterize `assets/icon.svg` into `public/icons/` |
| `npm run zip` | Package `dist/` as `first-posted-v<version>.zip` |

**Tests.** The unit tests run on real responses recorded from six boards: Greenhouse (Anthropic, Discord), Lever (Zoox, Palantir) and Ashby (Linear, Ramp). Target postings are picked by rule at record time (oldest, newest, a repeated title, structured or hourly or tiered pay) because postings expire. Board lists are trimmed to the fields the extension reads, and descriptions are kept only for the target postings. The recorder runs the same report builder as the extension, so the fixtures contain exactly the requests it makes.

**e2e.** Postings are chosen from the live APIs on every run, so the test doesn't break when a job closes, and its assertions compare the panel with what the API said a moment earlier. Override the boards with `E2E_GREENHOUSE`, `E2E_LEVER`, `E2E_ASHBY`, `E2E_EMBED_BOARD` and `E2E_GH_JID_BOARD`. The toolbar button is clicked with Puppeteer's `page.triggerExtensionAction`, so the `activeTab` path is exercised for real.

**CI** runs lint, typecheck, tests and build on every push and PR. Pushing a `v*` tag runs the same checks, zips `dist/` and attaches it to a GitHub Release.

## Contributing

Issues and PRs are welcome.

1. Open an issue first for anything bigger than a bug fix, such as another ATS.
2. Keep logic in `src/core/` and cover it with a test. If it depends on API data, record a fixture rather than hand-writing JSON, and don't document a field you haven't seen in a real response.
3. Run `npm run check` before pushing. If you touch the content script, run `npm run e2e` too.
4. Changing a threshold means updating the tables above and the threshold test in the same PR.

## License

[MIT](LICENSE). Icons in the panel are Octicons, © GitHub, Inc., used under the MIT license.
