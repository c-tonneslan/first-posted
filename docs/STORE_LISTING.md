# Chrome Web Store listing

Copy-paste material for the Chrome Web Store developer dashboard. Upload the zip from `npm run zip` (`first-posted-v<version>.zip`), which is `dist/` with `manifest.json` at the root.

## Store listing tab

**Name**

```
First Posted
```

**Summary** (132 characters max; this is 126)

```
See when a Greenhouse, Lever or Ashby job was really first posted, whether it's listed more than once, and its posted pay range.
```

**Category**: Workflow & Planning

**Language**: English

**Description**

```
Job pages rarely say how long a role has been open. The job boards' own public APIs do. First Posted reads them and shows the answer on the job page, so you can decide where your applications are worth sending.

On Greenhouse, Lever and Ashby job pages, a small panel under the job title shows:

• When the job was first posted, and how many days ago ("Open 247 days"), from the API rather than the page.
• A one-line verdict: Fresh (under 30 days), Open a while (30 to 89 days) or Long-open (90 days or more).
• Greenhouse: when the posting was last updated, and whether that update was a batch edit across the whole board (most are) or specific to this job.
• Other open postings at the same company with the same title, ignoring case, punctuation and location, with links and ages. Other seniority levels of the same role are listed separately.
• How many roles the company has open, and how many of those have been open 90 days or more.
• The pay range, if the job board's API has one, or if the description states an explicit dollar range. Nothing is estimated.

It states facts. It never calls a job fake: a role can stay open for a long time for good reasons. What you do with the facts is up to you.

On company career sites that embed a Greenhouse application (links with ?gh_jid=), click the First Posted toolbar button to check the page. The extension only reads that page when you click.

Private by design:
• No analytics, no tracking, no accounts, no server, no remote code.
• It only talks to the public APIs of Greenhouse, Lever and Ashby, from the extension's background worker, without cookies.
• It never reads LinkedIn, Indeed or any other job aggregator.
• Results are cached on your device for 6 hours.

Open source under the MIT license: https://github.com/c-tonneslan/first-posted
```

### Images

All in [`docs/store/`](store/), at the exact sizes the store asks for, as 24-bit PNG with no alpha channel. The screenshots are real captures of the unpacked extension in Chrome for Testing on live job pages, in a light color scheme, with a caption band added on top; the promo tiles are built from crops of the same real panel. Regenerate them with `npm run store-images` (`e2e/store.mjs`), which picks live postings from the APIs on every run, the same way the e2e test does, so the jobs and numbers change over time.

| Store slot | File | Size | Shows |
| --- | --- | --- | --- |
| Screenshot 1 | `store/1-greenhouse.png` | 1280×800 | A long-open Greenhouse job (Anthropic) with 6 same-title postings and a batch-edit note |
| Screenshot 2 | `store/2-lever.png` | 1280×800 | A Lever posting (Zoox) created in 2016, with its salaryRange and another level of the same role |
| Screenshot 3 | `store/3-ashby.png` | 1280×800 | An Ashby posting (Linear) with compensation and a same-title posting |
| Screenshot 4 | `store/4-toolbar.png` | 1280×800 | The toolbar button on careers.airbnb.com, which embeds a Greenhouse application |
| Screenshot 5 | `store/5-options.png` | 1280×800 | The options page |
| Small promo tile | `store/promo-small-440x280.png` | 440×280 | Icon, name, and the real verdict, age and summary |
| Marquee promo tile | `store/promo-marquee-1400x560.png` | 1400×560 | Icon, name, tagline, and the real Greenhouse panel |

Upload the screenshots in that order. The numbers in them are whatever the APIs returned on the day they were captured (2026-12-19). The job pages in screenshots 1 to 4 are zoomed to 115% so the panel's text is readable at store size, except the Lever page, which is captured at 100% because its fixed header and large title wouldn't fit otherwise (its text is already 16px).

**Icon**: `public/icons/icon-128.png`

**Homepage URL**: `https://github.com/c-tonneslan/first-posted`

**Support URL**: `https://github.com/c-tonneslan/first-posted/issues`

## Privacy practices tab

**Single purpose description**

```
First Posted shows, on job posting pages hosted by Greenhouse, Lever and Ashby (and on company pages that embed them), when the job was first posted and related facts from the job board's public API: last update, other postings with the same title, the company's open roles, and the pay range.
```

**Permission justifications**

`storage`

```
Stores the user's feature toggles and a 6-hour cache of job board listings and computed reports, so revisiting a job doesn't repeat API requests. All data stays in chrome.storage.local on the user's device.
```

`activeTab`

```
When the user clicks the toolbar button on a page that is not a Greenhouse, Lever or Ashby job page (typically a company careers site), the extension needs temporary access to that one tab to look for an embedded job. This avoids asking for access to all websites.
```

`scripting`

```
Used together with activeTab, only after a toolbar click, to inject the extension's own bundled content script into the current tab. That script reads the page address and the addresses of its links, frames and scripts to find an embedded job, and shows the result.
```

Host permissions `https://boards-api.greenhouse.io/*`, `https://api.lever.co/*`, `https://api.ashbyhq.com/*`

```
These are the public, unauthenticated job board APIs the extension gets its data from. The background service worker requests a company's list of open postings and, for Greenhouse, the single posting being viewed. Greenhouse's API does not allow cross-origin requests from extensions without host permission.
```

Content script matches `https://job-boards.greenhouse.io/*`, `https://boards.greenhouse.io/*`, `https://jobs.lever.co/*`, `https://jobs.ashbyhq.com/*`

```
Needed to show the panel automatically on job pages hosted by Greenhouse, Lever and Ashby. The content script reads the page URL to know which job is open and inserts its panel; it does not read or send page content.
```

**Remote code**

```
No, I am not using remote code. All JavaScript is bundled in the package. The extension makes JSON requests to the three job board APIs and never executes code from them.
```

**Data usage**. Tick this:

- [x] **Website content**: the extension reads public job posting data from the Greenhouse, Lever and Ashby APIs for the job the user is viewing. Only the URL of the current page (and, after a toolbar click, the URLs of its links, frames and scripts) is used to decide what to fetch. Nothing is sent anywhere else.

Leave every other category unticked.

Then certify all three statements:

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL**: `https://github.com/c-tonneslan/first-posted#privacy`
