/**
 * Job title normalization for spotting the same role posted more than once.
 *
 * Two keys per title:
 *
 * - `titleKey`: case, accents, punctuation, "Sr."/"Jr." spellings and
 *   location or work-mode qualifiers removed. "Senior Software Engineer -
 *   Remote (US)" and "Sr. Software Engineer" share a key. Team and
 *   specialization qualifiers are kept: "Account Executive, Enterprise" and
 *   "Account Executive, Mid-Market" are different jobs.
 * - `roleKey`: the title key with seniority removed as well, so "Software
 *   Engineer II" and "Senior Software Engineer" share one. These are shown as
 *   "other levels", never as duplicates.
 */

const ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bsr\b/g, 'senior'],
  [/\bjr\b/g, 'junior'],
  [/\bmgr\b/g, 'manager'],
  [/\bassoc\b/g, 'associate'],
  [/\bdir\b/g, 'director'],
  [/\bvp\b/g, 'vice president'],
  [/\bswe\b/g, 'software engineer'],
  [/\bsde\b/g, 'software development engineer'],
  [/\bml\b/g, 'machine learning'],
  [/\bfull stack\b/g, 'fullstack'],
  [/\bfull-stack\b/g, 'fullstack'],
  [/\bfront end\b/g, 'frontend'],
  [/\bfront-end\b/g, 'frontend'],
  [/\bback end\b/g, 'backend'],
  [/\bback-end\b/g, 'backend'],
];

/** A qualifier made only of these words is a location or work mode, not part of the role. */
const LOCATION_WORDS = new Set([
  'remote',
  'hybrid',
  'onsite',
  'on site',
  'in office',
  'in-office',
  'office',
  'flexible',
  'anywhere',
  'worldwide',
  'global',
  'us',
  'usa',
  'u s',
  'united states',
  'uk',
  'united kingdom',
  'eu',
  'europe',
  'emea',
  'apac',
  'latam',
  'amer',
  'americas',
  'north america',
  'canada',
  'india',
  'germany',
  'france',
  'japan',
  'australia',
  'singapore',
  'ireland',
  'netherlands',
  'spain',
  'brazil',
  'mexico',
  'nyc',
  'sf',
  'sf bay area',
  'bay area',
]);

const LEVEL_WORDS = new Set(['intern', 'internship', 'junior', 'mid', 'midlevel', 'senior', 'staff', 'principal', 'distinguished', 'entry', 'level', 'new', 'grad', 'graduate']);
const TRAILING_LEVEL = /^(?:i{1,3}|iv|v|[1-5]|l[1-9]|e[1-9]|ic[1-9])$/;

function basic(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[’']/g, '');
}

function squash(s: string): string {
  return s
    .replace(/[^a-z0-9+#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expand(s: string): string {
  let out = ` ${s} `;
  for (const [re, rep] of ABBREVIATIONS) out = out.replace(re, rep);
  return out.trim();
}

/** Lower-cased pieces of the posting's own location, e.g. "New York City, NY; Remote" -> ["new york city", "ny", "remote"]. */
function locationParts(location: string): Set<string> {
  return new Set(
    basic(location)
      .split(/[,;|/()\-–—]+|\bor\b|\band\b/)
      .map(squash)
      .filter((p) => p.length >= 2),
  );
}

function isLocationQualifier(q: string, own: Set<string>): boolean {
  const s = squash(q);
  if (!s) return true;
  if (LOCATION_WORDS.has(s) || own.has(s)) return true;
  // "Remote US", "US Remote", "Remote - Canada": every word is a location word.
  const words = s.split(' ');
  return words.every((w) => LOCATION_WORDS.has(w) || own.has(w));
}

/**
 * Split a title into the core and its qualifiers: text after " - ", " – ",
 * " | ", and anything in (parentheses) or [brackets]. Commas are left alone
 * because many companies use them for the team ("Applied AI Architect,
 * Industries"); comma parts are only dropped when they are a location.
 */
function qualifiers(title: string): { core: string; quals: string[] } {
  const quals: string[] = [];
  let core = title.replace(/[([]([^)\]]*)[)\]]/g, (_, inner: string) => {
    quals.push(inner);
    return ' ';
  });
  const dashParts = core.split(/\s+[-–—|]\s+|\s*\|\s*/);
  core = dashParts[0] ?? '';
  quals.push(...dashParts.slice(1));
  return { core, quals };
}

export function titleKey(title: string, location = ''): string {
  const own = locationParts(location);
  const { core, quals } = qualifiers(basic(title));
  const commaParts = core.split(',');
  const kept = [commaParts[0] ?? '', ...commaParts.slice(1).filter((p) => !isLocationQualifier(p, own))];
  const keptQuals = quals.filter((q) => !isLocationQualifier(q, own));
  return squash(expand(squash([...kept, ...keptQuals].join(' '))));
}

export function roleKey(title: string, location = ''): string {
  const words = titleKey(title, location).split(' ');
  // "Senior / Staff Engineer" and "Engineer III" both reduce to "engineer".
  while (words.length > 1 && TRAILING_LEVEL.test(words.at(-1)!)) words.pop();
  const filtered = words.filter((w, i) => !LEVEL_WORDS.has(w) && !(w === 'lead' && i === 0) && !(i > 0 && words[i - 1] === 'level' && /^\d$/.test(w)));
  return filtered.join(' ') || words.join(' ');
}
