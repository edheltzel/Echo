# Rename Echo to Ecko

Owner: Home Boy (tab:main, coordinator). Every agent reports to Home Boy, never to Ed.

## Decision

The product is **Ecko**, everywhere: prose, UI strings, spoken test lines, identifiers, file names, the GitHub repo and the website domain. Machine identifiers that live on users' machines get a one-release compatibility path, the same pattern Echo already uses for deprecated env vars and the legacy `com.pai.voice-server` migration. Nothing a current user has configured may silently stop working.

## Mapping (the contract every agent follows)

| Old | New | Compatibility |
| --- | --- | --- |
| Echo (brand, prose, UI, logs, spoken lines) | Ecko | none needed |
| `echo` lowercase as a product word (`echo doctor`, "the echo daemon") | `ecko` | none |
| shell builtin `echo` in scripts | unchanged | never touch it |
| `ECHO_*` env and config.json keys | `ECKO_*` | `ECHO_*` read as deprecated aliases for one release, reported in `/health` `config` and warned once |
| `~/.config/echo/` | `~/.config/ecko/` | read the old dir when the new one is missing; installer migrates (copy, keep old) |
| `~/Library/Application Support/echo/` | `.../ecko/` | installer stages the new payload there and removes the old after a healthy reload |
| `~/Library/Logs/echo.log` and `Logs/echo/` | `ecko.log`, `Logs/ecko/` | none (logs) |
| LaunchAgents `com.echo`, `com.echo.menu` | `com.ecko`, `com.ecko.menu` | installer unloads and quarantines the old plists, like `com.pai.voice-server` |
| `cli/echo` | `cli/ecko` | `cli/echo` stays one release as a two-line wrapper that warns and execs `cli/ecko` |
| `@echo/*` workspace packages | `@ecko/*` | none (internal) |
| `shared/echo-env.ts`, `scripts/echo-port.sh`, other `echo-*` files | `ecko-*` | none (internal) |
| slash commands and skills `echo-mute`, `echo-mode`, `echo-voice`, `echo_ask` | `ecko-mute`, `ecko-mode`, `ecko-voice`, `ecko_ask` | reconcilers prune the old `echo-*` registrations |
| Swift `EchoMenu`, `EchoMenuCore`, `EchoPort`, `EchoMenu.app` | `EckoMenu`, `EckoMenuCore`, `EckoPort`, `Ecko.app` | installer removes the old app bundle |
| test line `Echo Test engaged. Beep, boop, bop.` | `Ecko Test engaged. Beep, boop, bop.` | none |
| `github.com/edheltzel/Echo` | `github.com/edheltzel/Ecko` | GitHub redirects the old URL |
| `echo.edheltzel.codes` | `ecko.edheltzel.codes` | old host 301-redirects to the new one |
| npm `agent-echo` | unchanged in this pass | follow-up task (todo.txt) |
| CHANGELOG.md, git history, released tags | unchanged | generated or historical |
| dated plans and handoffs under `docs/plans/`, `regroup/` | unchanged | historical records |

## Buckets

| Bucket | Owner | Paths |
| --- | --- | --- |
| A. Code codemod | Renamer | core, shared, adapters, cli, scripts, converse, tests, menubar sources, package.json files, .github, bunfig, tsconfig |
| B. Docs | Writer | docs/ (current guides), README.md, AGENTS.md files, ARCHITECTURE.md, CONTRIBUTING.md, SECURITY.md, CONTEXT.md, docs/adr |
| C. Website and Cloudflare | Wingman | site/, the Cloudflare Pages custom domain and redirect |
| D. Line-by-line review | Reviewers, after A lands | one per area: core+shared+converse, adapters, cli+scripts+CI, menubar, tests |
| E. GitHub repo and remote | Home Boy, last | `gh repo rename`, `git remote set-url`, repo description and homepage |

## Done when

- `git grep -i echo` shows only the shell builtin, compatibility aliases, CHANGELOG, history, and dated records.
- `bun test`, smoke, both e2e scripts, every adapter build, `swift test` and the site build pass.
- An isolated install migrates a scratch HOME with old `com.echo` plists, `~/.config/echo` and `ECHO_*` keys, and comes up healthy as Ecko.
- The live system is migrated only on Ed's go.

## Cloudflare

Account `RDM Account` (`24eb1fbf0440a5ad99e1ac81eeb5ce33`), zone `edheltzel.codes` (`bafd5eed99c0c3ccf2d2c22e09d49b34`). The Pages project is `echo` at `echo-dud.pages.dev`, Git-connected to `edheltzel/Echo` (repo id `1240599861`). It builds from `master` with root `site`. Production env: `NODE_VERSION=22.23.4`, `SITE_URL=https://echo.edheltzel.codes`.

Keep the project name `echo` and `echo-dud.pages.dev`. Pages projects cannot be renamed, and a new `ecko` project would only change the internal `*.pages.dev` host. The old `echo-site` project (`echo-site-1ma.pages.dev`, no custom domain) is a leftover. Deleting it is Ed's call.

Wingman's wrangler OAuth can write to Pages but cannot write DNS or rules, so steps 2, 3 and 6 need the dashboard or an API token with Zone DNS Edit and Zone Single Redirect Edit.

1. Done (Wingman): added `ecko.edheltzel.codes` as a custom domain on project `echo`. Its status is `pending` with "CNAME record not set". The old domain is untouched.
2. DNS: dashboard, edheltzel.codes > DNS > Records > Add record: `CNAME`, name `ecko`, target `echo-dud.pages.dev`, Proxied. API: `POST /zones/bafd5eed99c0c3ccf2d2c22e09d49b34/dns_records` with `{"type":"CNAME","name":"ecko","content":"echo-dud.pages.dev","proxied":true}`. Another route: Workers & Pages > echo > Custom domains > `ecko.edheltzel.codes` > retry or activate, which creates the CNAME itself because the zone is in the same account.
3. Wait until `GET /accounts/24eb1fbf0440a5ad99e1ac81eeb5ce33/pages/projects/echo/domains/ecko.edheltzel.codes` reports `active`, then check `curl -sI https://ecko.edheltzel.codes/` returns 200.
4. Production env: Workers & Pages > echo > Settings > Variables and Secrets > Production: set `SITE_URL` to `https://ecko.edheltzel.codes`. API: `PATCH /accounts/24eb1fbf0440a5ad99e1ac81eeb5ce33/pages/projects/echo` with `{"deployment_configs":{"production":{"env_vars":{"SITE_URL":{"type":"plain_text","value":"https://ecko.edheltzel.codes"}}}}}`. This value overrides `site/src/site.ts`. If it is left alone, the canonical URLs, sitemap, robots and OG tags keep saying echo.
5. Merge the site changes to `master` so Pages rebuilds. Do this after the GitHub rename (bucket E): the site now links to `github.com/edheltzel/Ecko`, which 404s until the repo is renamed.
6. Redirect, only after step 3 passes and the new build is live: edheltzel.codes > Rules > Redirect Rules > Create (Single Redirect). Name it `echo to ecko`. When incoming requests match a custom filter expression `(http.host eq "echo.edheltzel.codes")`, use a Dynamic redirect with expression `concat("https://ecko.edheltzel.codes", http.request.uri.path)`, status 301, Preserve query string on. API: GET `/zones/bafd5eed99c0c3ccf2d2c22e09d49b34/rulesets/phases/http_request_dynamic_redirect/entrypoint` first. Then PUT it back with the existing rules plus `{"expression":"(http.host eq \"echo.edheltzel.codes\")","action":"redirect","action_parameters":{"from_value":{"status_code":301,"target_url":{"expression":"concat(\"https://ecko.edheltzel.codes\", http.request.uri.path)"},"preserve_query_string":true}}}`. A PUT replaces every rule in that phase, so never send only the new one. Keep the `echo` CNAME proxied and leave `echo.edheltzel.codes` attached to the project: the rule runs at the edge before Pages. `site/public/_redirects` cannot do this because it only matches paths.
7. Verify: `curl -sI "https://echo.edheltzel.codes/docs/voices/?a=1"` returns 301 with `location: https://ecko.edheltzel.codes/docs/voices/?a=1`.

GitHub rename and the Pages Git link: the project stores `repo_name: Echo` next to repo id `1240599861`. After `gh repo rename Ecko`, check that the next push to `master` that touches `site/` starts a Pages build. Also check `GET /accounts/24eb1fbf0440a5ad99e1ac81eeb5ce33/pages/projects/echo` shows `source.config.repo_name`. If no build starts or the name is stale, go to Workers & Pages > echo > Settings > Build > Git repository > Manage and reconnect to `edheltzel/Ecko`, keeping branch `master`, root `site`, build `npm run build` and output `dist`. Also confirm the Cloudflare Pages GitHub App still lists the repo under GitHub > Settings > Applications.

## todo.txt

- Rename the npm package agent-echo to an Ecko name (check availability, deprecate agent-echo with a pointer, update the npm trusted publisher to edheltzel/Ecko) +echo
- Point the Cloudflare Pages custom domain at ecko.edheltzel.codes and 301 echo.edheltzel.codes +echo
- Rename the GitHub repo to edheltzel/Ecko and update the remote +echo
- Migrate the live install to Ecko (com.ecko LaunchAgents, ~/.config/ecko) on Ed's go +echo
