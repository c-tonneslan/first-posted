/**
 * Shadow-DOM styles. The host's own layout (margin, width, fixed position) is
 * set as inline styles in index.ts so page stylesheets can't override it. The host element carries the page's own font, text color
 * and background (read from the job header at mount time) as custom
 * properties, and `data-mode="dark"` when that background is dark. Borders
 * and muted text are mixed from the text color, so the panel sits naturally on
 * any board theme a company picks, light or dark.
 */
export const STYLES = /* css */ `
:host {
  all: initial;
  display: block;
  --fp-fg: #1f2328;
  --fp-bg: #ffffff;
  --fp-font: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif;
  --fp-muted: color-mix(in srgb, var(--fp-fg) 68%, transparent);
  --fp-border: color-mix(in srgb, var(--fp-fg) 16%, transparent);
  --fp-subtle: color-mix(in srgb, var(--fp-fg) 4%, transparent);
  --fp-accent: #0969da;
  --fp-fresh: #1a7f37;
  --fp-fresh-bg: #dafbe1;
  --fp-while: #9a6700;
  --fp-while-bg: #fff8c5;
  --fp-long: #bc4c00;
  --fp-long-bg: #fff1e5;
  --fp-shadow: 0 1px 3px rgba(31, 35, 40, 0.12), 0 8px 24px rgba(66, 74, 83, 0.12);
}
/* Typography lives on .card, inside the shadow root: rules from the page that
   match the host element beat :host rules (Ashby sets line-height: 0 on the
   container the panel sits in), but they can't reach in here. */
.card {
  font-family: var(--fp-font);
  font-size: 14px;
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: normal;
  text-align: left;
  color: var(--fp-fg);
}
:host([data-mode='dark']) {
  --fp-accent: #4493f8;
  --fp-fresh: #3fb950;
  --fp-fresh-bg: rgba(46, 160, 67, 0.15);
  --fp-while: #d29922;
  --fp-while-bg: rgba(187, 128, 9, 0.15);
  --fp-long: #db6d28;
  --fp-long-bg: rgba(219, 109, 40, 0.15);
  --fp-shadow: 0 0 0 1px #3d444d, 0 8px 24px #010409;
}
:host([data-placement='inline']) { margin: 20px 0 8px; max-width: 640px; }
:host([data-placement='floating']) {
  position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;
  width: min(400px, calc(100vw - 32px));
}

*, *::before, *::after { box-sizing: border-box; }
a { color: var(--fp-accent); text-decoration: none; }
a:hover { text-decoration: underline; }
button { font: inherit; color: inherit; }
.icon { fill: currentColor; vertical-align: text-bottom; flex: none; }
.muted { color: var(--fp-muted); }

.card {
  border: 1px solid var(--fp-border);
  border-radius: 10px;
  padding: 14px 16px 12px;
  background: var(--fp-subtle);
}
:host([data-placement='floating']) .card {
  background: var(--fp-bg);
  box-shadow: var(--fp-shadow);
  max-height: calc(100vh - 32px);
  overflow: auto;
}

.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.brand { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.02em; color: var(--fp-muted); }
.head-right { display: inline-flex; align-items: center; gap: 6px; }
.pill {
  display: inline-flex; align-items: center; white-space: nowrap;
  font-size: 12px; font-weight: 600; line-height: 20px; padding: 0 9px; border-radius: 999px;
  border: 1px solid transparent;
}
.pill.fresh { color: var(--fp-fresh); background: var(--fp-fresh-bg); }
.pill.open-a-while { color: var(--fp-while); background: var(--fp-while-bg); }
.pill.long-open { color: var(--fp-long); background: var(--fp-long-bg); }
.pill.unknown { color: var(--fp-muted); background: var(--fp-subtle); border-color: var(--fp-border); }

.big { margin: 6px 0 0; font-size: 22px; font-weight: 650; line-height: 1.25; letter-spacing: -0.01em; }
.summary { margin: 4px 0 0; color: var(--fp-muted); font-size: 13px; }

.rows { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 12px 0 0; padding: 12px 0 0; border-top: 1px solid var(--fp-border); }
.rows dt { color: var(--fp-muted); font-size: 13px; }
.rows dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.note { display: block; color: var(--fp-muted); font-size: 12px; }
.src { color: var(--fp-muted); font-size: 12px; }
.tag { display: inline-block; font-size: 11px; font-weight: 600; line-height: 18px; padding: 0 6px; border-radius: 4px; border: 1px solid var(--fp-border); color: var(--fp-muted); margin-left: 4px; vertical-align: 1px; }

.dups { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.dups li { display: flex; gap: 8px; justify-content: space-between; font-size: 13px; }
.dups .where { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dups .age { flex: none; color: var(--fp-muted); font-variant-numeric: tabular-nums; }
details > summary { cursor: pointer; color: var(--fp-accent); font-size: 13px; list-style: none; }
details > summary::-webkit-details-marker { display: none; }

.foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--fp-border); font-size: 12px; color: var(--fp-muted); }
.foot .spacer { flex: 1; }
.link-btn { background: none; border: 0; padding: 0; color: var(--fp-accent); cursor: pointer; font-size: 12px; display: inline-flex; align-items: center; gap: 4px; }
.link-btn:hover { text-decoration: underline; }
.icon-btn { background: none; border: 0; padding: 2px; border-radius: 6px; color: var(--fp-muted); cursor: pointer; display: inline-flex; }
.icon-btn:hover { background: var(--fp-subtle); color: var(--fp-fg); }
button:focus-visible, a:focus-visible, summary:focus-visible { outline: 2px solid var(--fp-accent); outline-offset: 2px; border-radius: 4px; }

.loading .big { color: var(--fp-muted); }
.skeleton { display: block; height: 10px; border-radius: 4px; background: var(--fp-border); margin-top: 10px; width: 70%; animation: pulse 1.2s ease-in-out infinite; }
.skeleton.short { width: 40%; }
@keyframes pulse { 50% { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation: none; } }
.error .big { font-size: 15px; font-weight: 600; }

:host(.flash) .card { animation: flash 1.2s ease-out 1; }
@keyframes flash { 0% { box-shadow: 0 0 0 3px var(--fp-accent); } 100% { box-shadow: 0 0 0 0 transparent; } }
`;
