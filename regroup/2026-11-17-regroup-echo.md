# Regroup: echo

Date: 2026-11-17
Source: `todo.txt` and `done.txt` (tuxedo `lsa`). Resume point: `todo.txt`.

## Last completed

- 2026-11-17 Merge PR #249 into dev (mute/mode for Jcode and Empryo), promoted to master in #276.
- 2026-11-17 Zero-touch UX docs for non-developers (#28): shipped in #272, promoted in #276. The GitHub issue is still open.
- 2026-11-16 Isolate HOME in pi/omp adapter tests, and the 6 local test failures on BigMac: fixed in #271.
- 2026-11-16 Clean up the GitButler workspace.

## Up next

- (B) ATL-633 daemon-owned notice: blocked, waiting on Ed to name the mechanism.
- (B) Auto-detect meetings (#126): blocked, waiting on Ed for a design.
- (B) Auto-quiet during desktop voice conversations: paused on two research questions (who holds the mic; how desktop-app events reach Echo).

## Remaining

- `--list-installed`: merged (#270) and promoted (#276); a release tag is still to do.
- ATL-PINE-03a notify token + 127.0.0.1 bind (`feat/notify-token-loopback`): blocked, waiting on Red-Team.
- Echo install via GAP: blocked, waiting on the GAP component API.
- Decide promotion validation (No Mistakes on dev-to-master): blocked, waiting on Ed.
- ATL-642 custom notification sounds: blocked, captain hold until release.
- Decide whether the /health limiter should trust X-Forwarded-For: not started (the localhost bind half is covered by ATL-PINE-03a).
- Decide whether to silence plain `claude -p` sessions: not started.
- Tern terminal button for mute and sound modes: not started, due 2026-12-29.
- OpenCode adapter (#17): headless greeting check still to do; it closes the agent-agnostic epic (#30).
- ATL-632 Grok as a speech provider: not started, check BigMac for local work.
- Trial Pocket TTS through the Kokoro endpoint: not started.
- Roadmap ideas VoiceBar (#180), VoiceStudio (#195), STT (#179): backlogged.

## Raw open lines

```
(B) 2026-10-09 ATL-633 Daemon-owned notice (no name yet). @waiting on Ed to name the mechanism (not AppleScript, terminal, or Herdr); then spec + issue +echo atl:633
(B) 2026-10-09 Auto detect meetings. on Ed: needs a design (what is a meeting, who detects it, mute vs hold) +echo @waiting issue:126
(B) 2026-10-09 Auto-quiet during desktop voice conversations. The Oct 7 plan is paused on two research questions (who holds the mic; how desktop-app events reach Echo). Owner: Atlas +echo @outstanding
(C) 2026-10-09 Tern terminal button to toggle Echo mute + sound modes (Tern SDK). +echo @outstanding due:2026-12-29
(C) 2026-10-19 ATL-642 Custom notification sounds. +echo atl:642 @waiting
2026-10-09 [Epic] Make the voice system agent-agnostic. +echo @inprogress issue:30
2026-10-09 Add OpenCode host adapter. +echo @inprogress issue:17
2026-10-09 ATL-632 Grok as a speech provider (xAI TTS). +echo @check atl:632
2026-10-09 Roadmap/explore: VoiceBar-class macOS surface. +echo @outstanding issue:180
2026-10-09 Roadmap/explore: VoiceStudio as a local edge-tts replacement. +echo @outstanding issue:195
2026-10-09 Roadmap: first-class speech-to-text (STT). +echo @outstanding issue:179
2026-10-15 Trial Pocket TTS through the Kokoro endpoint on an isolated daemon +echo
2026-10-17 Decide promotion validation +echo @waiting pr:https://github.com/edheltzel/Echo/pull/230
2026-10-19 Decide whether the /health limiter should stop trusting X-Forwarded-For and whether the daemon should bind localhost only +echo
2026-10-19 Decide whether to silence plain claude -p sessions outside automation +echo
2026-11-05 Add scripts/install.sh --list-installed ... and tag a release id:echo-list-installed +echo pr:https://github.com/edheltzel/Echo/pull/270
2026-11-11 ATL-PINE-03a notify token + 127.0.0.1 bind @waiting +echo
2026-11-11 Echo install via GAP @waiting on GAP component API being finished +echo
```
