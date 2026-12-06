# Website feature update: remaining work

Short plan for the site/ tab. The bulk of the site update already landed from Home Boy's brief; this lists only what is left after the docs pass that added screenshots to README.md and docs/mute-dashboard.md.

## Overview

| What | Where | Status |
| --- | --- | --- |
| Dashboard screenshots (light, dark, mobile dark, snoozed) | `docs/assets/screenshots/dashboard-*.png` | Ready |
| Menu bar screenshots (normal, voice muted, snoozed, Echo not answering) | `docs/assets/screenshots/menubar*.png` | Waiting: the dropdown redesign must land first, then recapture |
| Docs pages that now show screenshots | `README.md` (Overview), `docs/mute-dashboard.md` | Ready; the build bundles the images |
| Publish list | `site/src/docs.ts` | One description to update, below |

## Pages

- **/docs/ (README.md, Overview).** New section "Control it from the menu bar or the dashboard" with a two-image table (`menubar.png`, `dashboard-light.png`). Nothing to do on the site side; check that the table of images renders without overflow on a phone.
- **/docs/mute-dashboard/ (docs/mute-dashboard.md).** Four menu bar states in a table, light and dark dashboard side by side, and the snoozed dashboard. Check mobile layout of the four-column image table.
- **Landing page (`site/src/pages/index.astro`).** If it shows a product image, use `dashboard-light.png` and `dashboard-dark.png` and switch them with the site theme (`localStorage["echo-theme"]`), and add `menubar.png` once it is recaptured. Copy assets into `site/public/` only if the landing page cannot import them from `docs/assets/`.

## Publish list (`site/src/docs.ts`)

- No new pages and no URL changes, so no `public/_redirects` entries.
- Update the `mute-dashboard` description so it names the menu bar, for example: "Mute or snooze Echo for the whole machine, switch to sounds only, and control it from the menu bar app or the local dashboard page."

## Checks

From `site/`: `npm run lint:docs`, `npm run build`, `npm run check:dist`, `npm run check:toc`, and a look at both pages at phone width in light and dark.

## todo.txt

- Recapture the four menu bar screenshots after the dropdown redesign lands +echo
- Update the mute-dashboard description in site/src/docs.ts to name the menu bar +echo
- Check the screenshot tables on /docs/ and /docs/mute-dashboard/ at phone width +echo
