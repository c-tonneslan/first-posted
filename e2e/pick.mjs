// Live postings for the e2e test and the store images. Postings expire, so
// they are picked from the public APIs on every run instead of hardcoded.
export const GREENHOUSE = process.env.E2E_GREENHOUSE ?? 'anthropic';
export const LEVER = process.env.E2E_LEVER ?? 'zoox';
export const ASHBY = process.env.E2E_ASHBY ?? 'linear';
// Company career sites: one that embeds the Greenhouse application iframe, one that renders its own page.
export const EMBED_BOARD = process.env.E2E_EMBED_BOARD ?? 'airbnb';
export const GH_JID_BOARD = process.env.E2E_GH_JID_BOARD ?? 'stripe';
export const DAY = 86_400_000;

export async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

export const ageOf = (iso) => Math.floor((Date.now() - Date.parse(iso)) / DAY);
const byOldest = (a, b) => Date.parse(a.date) - Date.parse(b.date);

/** Pick live postings. Each pick carries what the API says, for cross-checking the panel. */
export async function pickJobs() {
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

/** A Greenhouse posting whose public page is on the company's own site (`?gh_jid=`). */
export async function pickCareerSiteJob(board) {
  return (await getJson(`https://boards-api.greenhouse.io/v1/boards/${board}/jobs`)).jobs.find((j) => /gh_jid=/.test(j.absolute_url));
}
