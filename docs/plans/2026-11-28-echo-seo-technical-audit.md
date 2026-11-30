# Echo technical SEO audit

Target: https://echo.edheltzel.codes/
Observed: 2026-11-28, approximately 17:55 UTC. Live site only.
Tools: AgriciDaniel/claude-seo v2.6.3, manual installation.

## Outcome

Overall grade: PASS WITH WARNINGS for measured scope. No Critical or High findings from the bundled transport or page checks. Homepage Lighthouse SEO: 100/100 on mobile and desktop; performance: 98 mobile, 100 desktop. These are not a complete site-wide technical score. A complete nine-category numeric score is withheld because field Core Web Vitals and IndexNow could not be verified.

18 sitemap pages checked, 846 deterministic page checks, 12 Medium and 6 Low page findings before contextual triage. Transport adds 1 Medium, 2 Low, and 2 Info findings. No Echo checkout files were edited; no commit, local build, daemon call, or IndexNow submission was performed.

## Installation and doctor

Installer reviewed before execution; release explicitly pinned using CLAUDE_SEO_TAG=v2.6.3. Installed skills under /Users/ed/.claude/skills/seo and /Users/ed/.claude/skills/seo-*; agents under /Users/ed/.claude/agents/.
Doctor: Runtime ready; manual install; Python 3.13; Chromium ready. Installer setup succeeded; no extra setup needed. Browser sandbox was enabled.

## Categories and measured evidence

| Category | Result | Checks and limitations |
| --- | --- | --- |
| Crawlability | Pass | robots.txt 200, User-agent * Allow /; declared sitemap-index.xml and child sitemap-0.xml valid; 18/18 sitemap URLs return 200; all reachable within two clicks through /docs/; largest HTML 90,764 bytes, below 2MB. |
| Indexability | Pass with metadata warning | 18/18 self-canonicals; no noindex findings or X-Robots blocking; homepage and docs overview both titled Echo. Actual Google indexation not checked through Search Console. |
| Security | Warn | TLS verified, valid until 2027-02-04; HTTP redirects 301 to HTTPS in one hop; nosniff and referrer policy present; no mixed-content findings. HSTS, CSP and framing protection missing on tested homepage. |
| URL structure | Pass | All 18 sitemap URLs clean, descriptive paths, no query strings or >100-character findings; consistent trailing slash. Only transport redirect path measured, not every possible alias. |
| Mobile | Pass, limited scope | 18/18 viewport checks pass; homepage mobile Lighthouse accessibility 100. Pixel-level overflow, touch-target geometry and content parity across mobile/desktop not independently measured. |
| Core Web Vitals | Not measured in field | CrUX reports insufficient Chrome traffic; INP unavailable. Homepage lab mobile LCP 823.6ms, CLS 0, TBT 0ms; desktop LCP 403.5ms, CLS 0.000918. TBT is not INP. |
| Structured data | Partial coverage | 17 documentation pages contain JSON-LD; no invalid JSON-LD findings. /docs/ renders WebPage and WebSite identically to raw HTML. Homepage contains no structured data. Rich Results eligibility and semantic validation not measured. |
| JS rendering | Pass for two templates | Homepage raw/rendered 223/225 words, docs overview 1311/1311. No js_gap reasons, title/canonical/robots conflicts, or new rendered-only schema types. Not every documentation page rendered. |
| IndexNow | Not measured | No server logs or ownership-key configuration supplied; absence cannot be established from ordinary HTML. No submission attempted. |

No per-category numeric scores are assigned where the full category was not measured. Lighthouse and Agent-UX scores remain separate: Agent-UX homepage heuristic is 100/100, not a technical SEO score.

## Critical issues

None detected in measured scope. No evidence of indexing blockers, broken sitemap URLs, TLS failure, mixed content or raw/rendered indexing conflicts.

## High priority

None from the bundled transport/page-check severity classifications. No PHP/version exposure signal was observed: normal response identifies Cloudflare and Astro assets; this is not a comprehensive vulnerability assessment. Back-button behavior was not independently exercised.

## Medium priority

1. Homepage https://echo.edheltzel.codes/: Strict-Transport-Security absent (transport_check.json, headers.hsts.present=false; finding hsts-missing, Medium). Add an appropriate HSTS policy after confirming host HTTPS coverage. Validate by rerunning transport_check.py; monitor the deployed response header. CSP and framing protection can share the deployment but are separate security controls, not confirmed ranking signals.
2. Homepage and https://echo.edheltzel.codes/docs/: both title elements are exactly Echo (4 characters). Eleven pages trigger the bundled title-too-short heuristic; 30 characters is not a Google requirement. Prefer distinct descriptive titles, beginning with the homepage and docs overview. Validate that page_checks.py sees intended titles and no accidental duplicates; monitor Search Console impressions and CTR rather than assuming ranking benefit.
3. https://echo.edheltzel.codes/docs/operations/: first main-content image has loading="lazy", source /_astro/wezterm-native-pi.CQLpnGgm_2jWaNY.webp. This is a bundled heuristic, not proof the image is above the fold or the LCP element. Confirm its viewport position and LCP attribution before changing loading behavior; an unchanged LCP would falsify the proposed benefit.

## Low priority

- Homepage: no Content-Security-Policy (csp-missing, Low), and no X-Frame-Options or CSP frame-ancestors (clickjacking-protection-missing, Low). Test a policy against required scripts/styles, then validate deployed headers and browser functionality.
- /docs/adapters/, /docs/http-api/, /docs/install/, /docs/operations/, /docs/voices/: article elements have 77, 76, 91, 98, 79 direct children. These are local DOM heuristics, not measured performance failures; do not restructure useful docs without a trace proving a cost.
- Homepage PSI: estimated mobile render-blocking savings 320ms, legacy Cloudflare JavaScript 10KiB, cache savings 5KiB, and forced-reflow/network-chain diagnostics. Current mobile performance is 98; prioritize only if repeat measurements show user-visible impact.
- Homepage has no schema. Appropriate WebSite/SoftwareApplication coverage is an opportunity, not an indexing requirement or guaranteed rich result.

## Informational and contextual triage

- /docs/configuration/ has two http:// links: localhost:3246 and localhost:32468. These intentionally document local services; do not convert them to HTTPS solely to satisfy links-to-http.
- www.echo.edheltzel.codes does not resolve; certificate does not cover it. This nested www alias need not exist unless intentionally supported; not an indexing failure of the actual host.
- Permissions-Policy absent (Info). No cookies returned by homepage transport check.
- robots.txt allows all crawlers, including AI search and training crawlers. This is policy, not an error; allowing them does not promise citations or traffic.

## Execution limitations

A discovery attempt for crawl_site.py returned 'script is not in the bundled runtime allowlist'; no such bundled script exists. The audit instead enumerated the validated child sitemap and invoked the bundled page_checks.py for each URL. Auxiliary Python only orchestrated commands and summarized their JSON; it did not implement replacement SEO checks. XML fetches emitted XMLParsedAsHTMLWarning from bundled metadata extraction; XML bodies were intact and sitemap_discovery independently validated the index.

## Evidence files

All raw command outputs saved in /tmp/echo-seo-technical/:
- doctor.json
- sitemap_discovery.json, sitemap-index.json, sitemap-pages.json, robots.json
- transport_check.json
- page-00.json through page-17.json and all-pages.json
- home-checks.json, home-parsed.json, home.html
- render_page.json, docs-render.json, docs-parsed.json, docs.html
- pagespeed_check.json, agent_ux_check.json
- per-command stderr files for initial parallel checks

This report is an agent synthesis of bundled evidence. The /seo technical skill is an instruction workflow, not a standalone executable that produces its own overall score or report automatically. Raw JSON outputs came from the skill's bundled scripts.
