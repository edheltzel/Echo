# To-do

Generated view of [todo.txt](todo.txt) (open tasks) and [done.txt](done.txt) (archive), managed with `tuxedo`. Synced 2026-12-06.

## Open

- [ ] Tern terminal button to toggle Echo mute + sound modes (Tern SDK). from Echo room, Oct 9. New feature request. Tern SDK research in progress, no brief yet. Mute toggles with one POST /mute; /mode has no toggle form yet +echo @outstanding due:2026-12-29
- [ ] Build EchoMeet v1 (apps/echomeet): mic-in-use + meeting-app and browser signals, renewing scope:all mute lease, login item +echo issue:126 id:echomeet-v1 [note](docs/plans/2026-11-17-echomeet-meeting-auto-mute-plan.md)
- [ ] Roadmap: first-class speech-to-text (STT). Backlogged idea +echo @outstanding issue:179
- [ ] Roadmap/explore: VoiceBar-class macOS surface. Backlogged idea +echo @outstanding issue:180
- [ ] Roadmap/explore: VoiceStudio as a local edge-tts replacement. Backlogged idea, needs-triage +echo @outstanding issue:195
- [ ] ATL-632 Grok as a speech provider (xAI TTS). On Oct 4 the xAI key "Echo" went into Echo's env file on BigMac, but there's no xAI/Grok TTS code on any GitHub branch and no issue. Check BigMac for local or uncommitted work +echo @check atl:632
- [ ] Add OpenCode host adapter. Shipped (#198/#204); greeting on by default (#219). Left: headless opencode run greeting check (needs a live session) +echo @inprogress issue:17
- [ ] [Epic] Make the voice system agent-agnostic. OpenCode is the last host; closes when #17 closes +echo @inprogress issue:30
- [ ] Trial Pocket TTS through the Kokoro endpoint on an isolated daemon +echo Ed prefers Pocket TTS over KittenTTS; Supertonic is rejected
- [ ] Decide promotion validation: #230's No Mistakes run was cancelled (pipeline rebases, breaking the merge commit). Ed to waive NM for dev-to-master promotions or name another promotion check +echo **Waiting:** [pr](https://github.com/edheltzel/Echo/pull/230)
- [ ] Decide whether the /health limiter should stop trusting X-Forwarded-For and whether the daemon should bind localhost only +echo Localhost bind answered by feat/notify-token-loopback (ATL-PINE-03a); X-Forwarded-For question still open
- [ ] Decide whether to silence plain claude -p sessions outside automation +echo
- [ ] ATL-642 Custom notification sounds. Config for custom audio files; play when a notification fires. Captain-hold until Echo is released. +echo atl:642 **Waiting:**
- [ ] Add scripts/install.sh --list-installed (print each installed adapter, exit 0 before warn_if_linked_worktree) and tag a release, so GAP can pin it id:echo-list-installed [note](/Users/ed/Developer/Atlas/GAP/docs/plans/2026-10-22-gap-breadcrumb-ledger-plan.md) +echo branch feat/list-installed (c3453d4) in No Mistakes, PR into dev [pr](https://github.com/edheltzel/Echo/pull/270) Merged #270, promoted in #276; release tag still to do v0.13.3 lacks it; 0.14.0 bump staged uncommitted in .worktrees/release-0.14.0 **Waiting:** Ed: Empryo pre-commit tsc gate fails on 85 pre-existing dev type errors
- [ ] Echo install via GAP: install.sh --list-installed + --adapter auto, tag, repin GAP **Waiting:** on GAP component API being finished +echo
- [ ] ATL-PINE-03a notify token + 127.0.0.1 bind: branch feat/notify-token-loopback pushed, PR waits on Red-Team, then captain yes via AtlasX **Waiting:** +echo
- [ ] EchoMeet v2: browser in-call URLs via Accessibility (Meet, Zoom web, Teams web) +echo issue:126 dep:echomeet-v1
- [ ] SEO: add lastmod to sitemap from git dates +echo @site
- [ ] SEO: longer intent-rich docs titles (Adapters, HTTP API, Operations) +echo @site
- [ ] SEO: landing FAQ and supported-agents section +echo @site
- [ ] Try the Echo menu bar app by hand: cli/echo update, cli/echo menubar install, click each switch and Turn Echo off/on +echo due:2026-12-05
- [ ] Ed picks the Echo command line tool name (default agent-echo; change NAME in scripts/cli-shim.sh) +echo **Waiting:** Ed decision
- [ ] Rename the npm package agent-echo to an Ecko name: check availability, deprecate agent-echo with a pointer, update the npm trusted publisher to edheltzel/Ecko +echo
- [ ] Point the Cloudflare Pages custom domain at ecko.edheltzel.codes and 301 echo.edheltzel.codes +echo
- [ ] Rename the GitHub repo to edheltzel/Ecko and update the remote +echo
- [ ] Migrate the live install to Ecko (com.ecko LaunchAgents, ~/.config/ecko) on Ed's go +echo
- [ ] Echo to Ecko across code, docs and site (plan: docs/plans/ecko-rename.md) +echo +rename

## Done

- [x] ATL-633 Daemon-owned notice (no name yet). **Waiting:** on Ed to name the mechanism (not AppleScript, terminal, or Herdr); then spec + issue +echo atl:633
- [x] Auto-quiet during desktop voice conversations. The Oct 7 plan is paused on two research questions (who holds the mic; how desktop-app events reach Echo). Owner: Atlas +echo @outstanding
- [x] Zero-touch UX docs for non-developers. Waits on #8 (delivery half moved there) +echo issue:28 dep:echo-npm-8 [pr](https://github.com/edheltzel/Echo/pull/272) **Waiting:** on Ed's merge
- [x] Publish npm package for one-command install. First published as atlas-echo, then renamed: agent-echo@0.13.3 is latest, v0.13.3 tagged on master, trusted publisher set for edheltzel/Echo publish.yml +echo issue:8 id:echo-npm-8 [pr](https://github.com/edheltzel/Echo/pull/259) [report](https://www.npmjs.com/package/agent-echo)
- [x] Roadmap/explore: published documentation site. Backlogged idea +echo @outstanding issue:181 Shipped 2026-11-06 as site/ (Nimbus) at echo.edheltzel.codes via #267/#268
- [x] 6 local test failures on BigMac (bun test 2026-10-14): Claude plugin validate, runEchoMute, omp HIL announce, 2x Pi lifecycle, 1 integration override. Compare against clean dev; no issue +echo @check [report](adapters/claudecode/plugin/.claude-plugin/plugin.json)
- [x] Prune merged remote branches. 2026-10-22: deleted 35 branches fully merged into dev (ancestor, or merged PR whose head matches the branch tip). Left 10 unmerged: gitbutler/workspace, fm/release-v0.11.0, fm/echo-voiceask-v1-build-e12, fm/echo-voiceask-v1-fixes-b1, fm/echo-config-system-port-c1, feat/voice-serialization-plan, fix/opencode-prune-config-plugin (closed PRs), cursor/fm-456-playback-state-6c32, docs/regroup-2026-10-07, feat/opencode-adapter-v011 (no PR) +echo
- [x] Add a no-mistakes axi --yes workflow line to AGENTS.md +echo [pr](https://github.com/edheltzel/Echo/pull/233)
- [x] Fix cli/echo doctor reporting a /health 429 as a foreign port owner +echo [pr](https://github.com/edheltzel/Echo/pull/233)
- [x] Fix cli/echo --help backticks being evaluated by the shell +echo [pr](https://github.com/edheltzel/Echo/pull/233)
- [x] Merge #235 and #236, then cli/echo update and bun run restart +echo [pr](https://github.com/edheltzel/Echo/pull/235) [pr](https://github.com/edheltzel/Echo/pull/236)
- [x] Verify an automation run stays silent on the live daemon. NO_MISTAKES_GATE=1 claude -p ran with no new echo.log delivery; omp -p is already silent in print mode +echo
- [x] Research Echo support for Empryo sessions (https://empryo.com/docs/). Possible through adapters/claudecode: Empryo already runs Echo's ~/.claude/settings.json hooks, but Stop reads Empryo's event log with the Claude transcript parser (empty result) and SessionStart sends source desktop/tui/headless, which the greeting skips. A separate adapters/empryo would double-fire +echo [pr](https://github.com/edheltzel/Echo/pull/241)
- [x] Add the Empryo adapter (adapters/empryo, --adapter empryo, source empryo): greeting on desktop/tui, completion from the session event log, approval/question/plan-review announcements, headless silent, child tabs behind ECHO_VOICE_SUPPRESS_CHILD_TABS; Claude Code and Codex hooks stand down under Empryo +echo
- [x] Document EMPRYO_HOOK_ENV=NO_MISTAKES_GATE so automation silence reaches Echo hooks under Empryo +echo
- [x] Isolate HOME in pi/omp adapter tests: pi-adapter, pi-project-persona and omp-hil read the operator's real ~/.pi and ~/.omp daidentity and fail on a machine with a global persona +echo [report](adapters/pi/config.ts)
- [x] Re-publish fix/global-voice-fallback: PR #244 targeted master and its review commit stripped dev work. Closed #244, reset the remote branch to a5e1e6a, fixed the /echo-voice wording. Republishing against master with --base-branch dev so the dev work stays. +echo [pr](https://github.com/edheltzel/Echo/pull/244) [pr](https://github.com/edheltzel/Echo/pull/245)
- [x] v0.13.0 released: tag on master f800126, GitHub release published, dev resynced with merge commit 7469780 after squashed promotion #248 +echo [report](https://github.com/edheltzel/Echo/releases/tag/v0.13.0)
- [x] Updated the local daemon to the staged 0.13.0 payload (versions/0.13.0, not a symlink to the checkout). com.echo healthy on :3246 +echo [report](https://github.com/edheltzel/Echo/releases/tag/v0.13.0)
- [x] Restarted com.echo. The staged 0.13.0 payload already matched the checkout file for file, so no re-stage was needed. New pid listens on :3246 and is healthy +echo
- [x] Echo mute/mode in every harness. Jcode: /echo-mute and /echo-mode skills. Empryo terminal UI: $echo-mute and $echo-mode skills (no user slash commands; Empryo issue dropped). Installed and verified on this Mac +echo
- [x] Merge PR #249 into dev (mute/mode for Jcode and Empryo). Pipeline test verdict inconclusive: host commands not driven live. Empryo $echo-mute verified live by hand; Jcode /echo-mute recognized but not run (Jcode has no working model login) on Ed [pr](https://github.com/edheltzel/Echo/pull/249) +echo **Waiting:** Rebased onto dev 2026-11-16, CI green promoted in #276
- [x] Migrate echo-site into Echo site/ with Nimbus. Shipped: PR #267 squash-merged into dev (e9dd27c), promoted in #268 (d1f172e on master). echo.edheltzel.codes now served by Pages project 'echo' (echo-dud.pages.dev, deployment 997da41c); old 'echo-site' builds disabled and echo-site-1ma.pages.dev 301s to the domain (ac006b5d); edheltzel/echo-site README updated and repo archived. Issue #181 (published docs site) can close [pr](https://github.com/edheltzel/Echo/pull/267) [pr](https://github.com/edheltzel/Echo/pull/268) issue:181 +echo
- [x] Clean up GitButler workspace: dropped empty stacks chore/release-0.13.1 and docs/readme-drop-note, deleted 17 merged local branches and 5 merged origin branches, unstaged stale index entries. Kept leftover-echo-start and leftover-pre-v011 (unmerged, no PR) +echo
- [x] Ed: merge PR #278 (tsc --noEmit clean); then retarget stacked docs prune PR #279 to dev, squash-merge, remove .worktrees/docs-prune and .worktrees/fix-types +echo **Waiting:** [pr](https://github.com/edheltzel/Echo/pull/278) [pr](https://github.com/edheltzel/Echo/pull/279)
- [x] Visual check of the landing page at phone width and desktop, dark and light +echo [note](/Users/ed/Developer/Atlas/Echo/docs/plans/2026-11-28-first-run-ux-plan.md) Checked 2026-11-30 at 390 and 1440, dark and light; fixed phone footer overlap
- [x] Add HSTS and distinct page titles to echo.edheltzel.codes +echo [note](/Users/ed/Developer/Atlas/Echo/docs/plans/2026-11-28-echo-seo-technical-audit.md) [report](docs/plans/2026-11-28-echo-seo-technical-audit.md)
- [x] Recapture the four menu bar screenshots in docs/assets/screenshots after the dropdown redesign lands +echo
- [x] Update the mute-dashboard description in site/src/docs.ts to name the menu bar +echo
- [x] Rewrite the Menu bar table in docs/mute-dashboard.md for the switch dropdown: Echo switch + status line in the header (no Turn Echo off item, no Can't reach Echo row), Unmute button in the status line, Snooze 30 minutes switch, menu stays open +echo
- [x] Promote dev → master. Merged as #223 +echo [pr](https://github.com/edheltzel/Echo/pull/223)
- [x] OpenCode adapter: runtime persona & voice. Shipped in #204; #129 closed +echo issue:129 [pr](https://github.com/edheltzel/Echo/pull/204)
- [x] Detect Herdr: stay as today if missing, talk to Herdr if present. Shipped in #133; documented in #215; #191 closed +echo issue:191 [pr](https://github.com/edheltzel/Echo/pull/215)
- [x] Route Echo notifications through Herdr with pane-aware context and focus. Herdr-first route shipped in #133; click-to-focus closed not planned; see docs/http-api.md for the limitation +echo issue:95 [pr](https://github.com/edheltzel/Echo/pull/216)
- [x] herdr socket api for agent types. Closed not planned; see docs/adapters.md for the upstream limitation +echo issue:96 [pr](https://github.com/edheltzel/Echo/pull/217)
- [x] Jev seats: interrupt/duck, mute gate, wake vs ignore. Spike delivered in #220; #194 closed; verdicts in the #220 PR history +echo issue:194 [pr](https://github.com/edheltzel/Echo/pull/220)
- [x] Publish playback state as a cross-process signal file. Shipped in #218; #106 closed +echo issue:106 [pr](https://github.com/edheltzel/Echo/pull/218)
- [x] Regroup doc branch docs/regroup-2026-10-07. Regroup record landed in #227; branch pruning remains in todo.txt +echo [pr](https://github.com/edheltzel/Echo/pull/227)
- [x] Installed daemon branch on BigMac. Verified 2026-10-15: BigMac runs payload 0.12.0 with /mode +echo
- [x] fix: keep test daemons' banners off the operator's screen. Merged as #213 +echo [pr](https://github.com/edheltzel/Echo/pull/213)
- [x] FM-352 / FM-356 Pi extension finish + RedTeam review. Merged as #174 +echo [pr](https://github.com/edheltzel/Echo/pull/174)
- [x] FM-353 Thin Claude Code plugin. Merged as #176 +echo [pr](https://github.com/edheltzel/Echo/pull/176)
- [x] FM-365 Echo extension API / surface. Merged as #177 +echo [pr](https://github.com/edheltzel/Echo/pull/177)
- [x] Promote dev to master for #226-#228. Squash-merged (not a merge commit); master ancestry restored by #231; No Mistakes run was cancelled after a failed test step, not passed +echo [pr](https://github.com/edheltzel/Echo/pull/230) [pr](https://github.com/edheltzel/Echo/pull/231)
