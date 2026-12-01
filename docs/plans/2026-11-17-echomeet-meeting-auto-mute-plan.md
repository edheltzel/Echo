# Plan: EchoMeet, auto-mute Echo during meetings (#126)

## Goal

Echo stays silent during video calls on Google Meet, Microsoft Teams, Zoom, Webex, or FaceTime. After the call, speech can resume once the meeting lease expires and any manual speaker mute clears. No setup beyond a one-time install.

## Prior art: Fluid Meet

FluidVoice's meeting detector (`altic-dev/FluidVoice`, `Sources/Fluid/Services/Meeting/`) solves the same detection problem and is well tested. FluidVoice is **GPL-3.0**, so Echo borrows the approach and the public facts (bundle IDs, URL shapes, timings), not the code.

What it uses:

| Signal | How | Permission |
| --- | --- | --- |
| Microphone in use | CoreAudio `kAudioDevicePropertyDeviceIsRunningSomewhere` on every input device | none |
| Which app holds audio | CoreAudio process objects (macOS 14.4+), checked against the app's real process | none |
| Known meeting app | bundle-ID list: Zoom, Teams (classic + new), Webex, FaceTime, Slack, Discord, WhatsApp, browsers | none |
| Browser call | front tab URL via Accessibility; only in-call URL shapes match (Meet room code, Zoom `/j/` and `/wc/`, Teams, Whereby, Jitsi) | Accessibility |
| Call ended (Meet) | "Leave call" vs "Rejoin" button labels | Accessibility |

Timings it settled on: mic and app signals must agree within 30 s; the app must have been frontmost within 15 s; a call ends after 60 s without the mic or 45 s of silence.

## What counts as a meeting

A known meeting app (or a browser) is using the microphone, and was frontmost within the last 15 s. Two signals must agree; one alone (a Zoom window open, or the mic in use by a dictation app) never counts.

## Who detects it

A small signed Swift helper, `EchoMeet`, not the daemon:

- CoreAudio and NSWorkspace are not reachable from Bun, and `core/` stays host-neutral.
- It runs as a login item in the user session, so it can later hold Accessibility for browser-tab detection; a LaunchAgent daemon cannot.
- It never opens the microphone. It reads whether the mic is in use, which needs no TCC grant, so the "no always-on process opens the mic" invariant holds.
- It talks to Echo through a meeting-lease operation on the local mute API. The existing manual mute and `/notify` contracts still apply.
- The same helper can carry the ATL-633 notice later, so one native app covers both.

## Mute or hold

The daemon keeps the meeting lease separate from manual mute state. An active meeting lease mutes both speaker and mic. When it expires, the current manual mute determines which outputs remain muted. Manual controls continue to set their own scope and deadline while the meeting lease is active.

1. When a meeting starts, the helper acquires a five-minute lease (`all`) and receives a lease ID.
2. Every two minutes during the meeting, the helper renews that ID. The daemon checks the ID and expiry in the same operation that extends the lease. A renewal for an expired or replaced lease leaves the current state intact.
3. When the meeting ends or the helper crashes, renewals stop and the lease expires within five minutes. The helper never writes the manual mute state.

Verify that a manual mute set before or during lease renewal retains its scope and deadline, including an indefinite mute. Also verify that a stale renewal leaves the current lease intact and that lease expiration restores the effective manual mute state.

Echo still processes and logs notifications during a meeting. `cli/echo replay` only replays lines that reached the speaker. Check `~/Library/Logs/echo.log` for notifications received while muted. [Replay contract](../http-api.md#post-replay)

## Phases

1. **v1, no extra permission:** mic-in-use + meeting-app bundle IDs (Zoom, Teams, Webex, FaceTime, Slack huddles) + browsers counted as "a browser is using the mic". Covers the five platforms in #126, with browser calls detected coarsely.
2. **v2, Accessibility:** in-call URL matching for Meet, Zoom web, Teams web, so a browser using the mic for something else does not mute Echo; Meet end detection from button labels.
3. **Later:** a per-app allow list.

## Decisions (Ed, 2026-11-17)

- **Scope:** mute everything (`scope: all`). No speech-only option in v1 or v2.
- **Browsers in v1:** yes. Any browser using the mic counts as a meeting in v1; v2 narrows it to in-call URLs.
- **Home:** `EchoMeet` lives in this repo, under `apps/echomeet/` (Swift package), built and tested in CI next to the Bun checks.

## todo.txt

- Build `EchoMeet` v1: mic-in-use + bundle IDs, renewing mute lease, login item.
- `EchoMeet` v2: browser in-call URLs via Accessibility.
