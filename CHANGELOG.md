# Changelog

## 0.1.0

- First release.
- Panel on Greenhouse, Lever and Ashby job pages: first-posted date and age from the board's public API, a one-line verdict (Fresh, Open a while, Long-open), last updated with batch-edit detection (Greenhouse), other open postings with the same title, open roles at the company and how many are 90+ days old, and pay from structured API fields or an explicit dollar range in the description.
- Toolbar button: checks the current tab for a job, including company career pages that embed a Greenhouse application (`gh_jid`), using `activeTab` instead of access to all sites.
- Options page with per-feature toggles and a cache reset. Board listings and reports are cached for 6 hours.
