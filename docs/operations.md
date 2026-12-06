# Operations

How to run Ecko day to day: start, stop, restart, status, logs, health, updating, and
recovering after a repo move. Mute vs taking the service down is
[Mute vs daemon disable](#mute-vs-daemon-disable). First sound is
[`getting-started.md`](getting-started.md). Why Ecko speaks or stays quiet:
[`what-ecko-does.md`](what-ecko-does.md). Installing a host is
[`install-human.md`](install-human.md). A second instance for development:
[`development.md`](development.md).

Service identity:

- LaunchAgent label: `com.ecko`
- Plist: `~/Library/LaunchAgents/com.ecko.plist`
- Log: `~/Library/Logs/ecko.log`

Installed with npm? Run `npx agent-echo <command>` wherever this page says `cli/ecko <command>`;
it needs no clone and no repo root. From a clone, run `cli/ecko …` from the repo root. Start,
stop, and restart are scripts, not `cli/ecko` commands; under npm run them from the installed
copy, for example `bash "$(npx agent-echo where)/scripts/restart.sh"`.

## Update

Installed with npm, one command fetches the newest release, re-stages the daemon, and reloads it:

```bash
npx agent-echo@latest update
```

Your settings in `~/.config/ecko/config.json` are preserved. For a failed reload, see the
[payload rollback behavior](#update-after-a-git-pull).

From a clone, see [Update after a `git pull`](#update-after-a-git-pull).

## Mute vs daemon disable

Runtime mute leaves the daemon up. **Daemon disable** takes LaunchAgent `com.ecko` down.
VoiceLayer **kill-switch** / **daemon-disable** (env `DISABLE_VOICELAYER`, or a flag file
such as `/tmp/.voicelayer-daemon-disabled`) is that second thing, not mute. Ecko has no
disable-flag file.

| You want | Ecko name | Command | Effect |
| --- | --- | --- | --- |
| Speaker off, daemon still serving | Runtime mute | `cli/ecko mute on` | Audio off. Notifications still accepted and logged. `/health` answers. |
| Machine quiet because the service is down | Stop (unload) | `bash scripts/stop.sh` | Unloads LaunchAgent `com.ecko`. Bring it back with `bash scripts/start.sh`. |
| Remove the service | Uninstall | `cli/ecko uninstall` | Unloads `com.ecko` and deletes the staged payload. Logs and `~/.config/ecko/config.json` stay. |

`cli/ecko` wraps mute, doctor, update, and uninstall. Start and stop are `scripts/start.sh`
and `scripts/stop.sh`. To reload the loaded service, see [Restart](#restart).
Never broad-kill whatever owns port `3246`.

## The everyday four

`cli/ecko` is the stable human surface; the scripts below it stay available and are what it
calls. In the order you need them:

1. **Install or update** - `cli/ecko install --adapter <host>` the first time or to rewire an
   adapter. For npm and clone updates, see [Update](#update).
2. **Check health** - `cli/ecko doctor`. See [Doctor](#doctor).
3. **Runtime mute** - `cli/ecko mute on|off|toggle|status` or a duration like `30m`, or `until 15:30` (local time; tomorrow if past).
   Optional scope `tts`, `mic`, or `all` (default `all`). Daemon stays up. Inside a harness, `/ecko-mute` is the same command (`$ecko-mute` in Codex and Empryo).
   See [Mute](#mute). `cli/ecko dashboard` opens the local control page at
   `http://localhost:3246/` (status, snooze by date and time or duration, Wake now, mode, replay).
4. **Set the persona** - `/ecko-voice [name] [voice]` inside the project, in your host.
   See [`voices.md`](voices.md#per-project-persona--voice-local-override).

## Doctor

```bash
cli/ecko doctor
```

The canonical "did my install work" check. It prints one row per check - platform, `bun`,
converse dependencies, staged payload version, LaunchAgent, service, health, providers, and
adapter registrations - plus a config row when retired properties are present
([retirement and cleanup rules](configuration.md#invalid-keys)). A healthy run ends with:

```
Result: READY
```

A failing row prints its own recovery command indented underneath it, and the run ends with
`Result: DEGRADED - fix the ✗ rows above, then rerun: ecko doctor`, exiting non-zero. The
`payload` row reports which daemon payload is staged.

If `/health` returns HTTP `429`, doctor reports a healthy, rate-limited service only when
`launchctl` lists a running PID for `com.ecko` and `lsof` identifies that PID as the port's
only listener. This warning allows `READY` if the other checks pass; retry in a minute.
Without that ownership evidence, doctor reports `Ecko health unverified` and `DEGRADED`.
Provider health is not checked on a rate-limited response.

## Start

```bash
bash scripts/start.sh
```

Prints `OK ecko started on :3246`. If the service is already loaded it says so and exits;
if the plist is missing it tells you to run `scripts/install.sh` first.

## Stop

```bash
bash scripts/stop.sh
```

This unloads LaunchAgent `com.ecko`. That is **daemon disable**: the machine is quiet because
the service is down. Runtime mute is a different switch
([Mute vs daemon disable](#mute-vs-daemon-disable)).

Prints `OK ecko stopped`. If Ecko's port is still in use afterwards, the script warns and
deliberately does **not** kill the owner - it may belong to another service. Never
broad-kill whatever owns that port.

## Restart

```bash
bun run restart
```

The `restart` package script restarts the loaded LaunchAgent in place through
`launchctl kickstart`. Follow it with [Health](#health) to confirm it is ready.
If the service is unloaded, use [Start](#start) first. This reloads the staged payload, so
a source or `voices.json` change needs `cli/ecko update` (see
[Update after a `git pull`](#update-after-a-git-pull)).

## Status

```bash
cli/ecko status
```

Shows a read-only terminal dashboard from `GET /health`, local installation metadata, and
host registration files. `bash scripts/status.sh` is the same command.

| Section | What it shows |
| --- | --- |
| Daemon | Whether the daemon answers on the configured port, whether `com.ecko` is loaded, and warnings about still-loaded legacy services. |
| Output | Mute scope and deadline when active (including microphone-only mute), output mode, active provider, waiting queue depth, and capture state. |
| Providers | `ok` for enabled, healthy providers, `unhealthy` for enabled providers that fail their health check, and `off` for disabled providers. |
| Harnesses | Detected Ecko registrations for each shipped harness, including MCP, with the registration path when detected. This does not verify that the host can load the adapter; use [Doctor](#doctor) for installation checks. |
| Install | The npm source copy's package name, version, and path when present, otherwise a checkout indicator; configuration validity and ignored or retired keys reported by the daemon. |

When the daemon is offline, harness registrations and local source information remain visible;
daemon-derived fields, including configuration validity, show `unavailable`. Missing Bun or an
unreadable health response also makes parsed fields unavailable. Color is enabled only on a
terminal and can be disabled with `NO_COLOR=1`.

An offline snapshot exits zero. A received health response exits nonzero unless it can be
parsed and reports `healthy`. Use [Doctor](#doctor) for the overall readiness result, and
[Logs](#logs) to inspect recent log lines.

## Health

```bash
curl -fsS http://localhost:3246/health
```

Returns JSON containing `"status":"healthy"`. Every command on this page uses the port
from `config.json` through `scripts/ecko-port.sh`, defaulting to `3246`; a live `PORT` is a
deprecated one-release fallback that warns and cannot override config.json - isolated
instances point `ECKO_CONFIG_FILE` at a scratch config instead. The CLI does not discover
arbitrary listeners. See [`configuration.md`](configuration.md).

## Verify a native terminal notification

`curl -X POST /notify` is a raw HTTP caller, so it intentionally exercises the legacy macOS
notification fallback. Native delivery belongs to a host adapter: the adapter tries Herdr,
then a safe controlling TTY (Ghostty/WezTerm OSC 777, Kitty OSC 99, or iTerm2 OSC 9), and only
sets `visual_delivery: "native"` after one of those routes reports success. The daemon then
skips its AppleScript banner exactly once. See [`http-api.md`](http-api.md#native-terminal-visual-delivery)
for terminal limits, tmux passthrough, SSH/headless behavior, and the adapter-level diagnostic.

Inside Herdr (an adapter sees `HERDR_SOCKET_PATH`, or `HERDR_SESSION` under the Herdr config
directory), the toast goes through Herdr's `notification.show` with `sound: "none"`, so Ecko's
voice or sound stays the only audio Ecko adds. Outside Herdr nothing changes. Herdr still plays
its own agent-state chime for background workspaces; to hear only Ecko, turn it off in Herdr's
`config.toml` with `ui.sound.enabled = false`, or per agent (`[ui.sound.agents] claude = "off"`).
Ecko never edits Herdr config.

Run a direct adapter-client smoke from the adapter package root and from the terminal that owns
the adapter's TTY (not from a pipe, SSH headless shell, or hook-protocol stdout):

```bash
cd adapters/pi
bun -e '
import { sendNotification } from "@ecko/shared/notify-client.ts";
import { nativeContextFromAdapterContext } from "@ecko/shared/terminal-notify.ts";
const id = `terminal-check-${Date.now()}`;
const result = await sendNotification(
  { endpoint: "http://localhost:3246/notify", title: "Ecko native check", voiceEnabled: false },
  "Ecko native terminal check",
  "terminal-check",
  id,
  undefined,
  nativeContextFromAdapterContext({}, process.env, id, true),
);
console.log(JSON.stringify({ status: result.status, visual: result.visual, body: result.body }, null, 2));
'
```

The expected HTTP status is `202`. Confirm `visual.status` is `"shown"` and its route is
`"herdr"` or `"terminal"`; an unavailable result means the request correctly retained the
legacy fallback. Verify service state with `cli/ecko doctor`, `cli/ecko status`, and
`curl -fsS http://localhost:3246/health`. A spoken check uses the ordinary `/notify` request
with `voice_enabled: true`; verify its eventual `played` disposition in the audio-lifecycle
log because `202` means accepted, not finished speaking.

### Verified WezTerm capture

For a visual acceptance test, run the adapter smoke from a real WezTerm TTY. If the terminal
is focused and its notification policy suppresses focused-pane notifications, use a temporary
isolated process with a test-only Ecko config selector; do not edit the global WezTerm config:

```bash
mkdir -p ~/.config/ecko
cat > ~/.config/ecko/wezterm-test.json <<'JSON'
{"ECKO_VOICE_ENABLED":false,"ECKO_VOICE_GREET_ON_START":true,"ECKO_VOICE_SPEAK_COMPLETIONS":false}
JSON
/Applications/WezTerm.app/Contents/MacOS/wezterm \
  --config 'notification_handling="AlwaysShow"' \
  start --always-new-process --no-auto-connect --cwd "$PWD" -- \
  env ECKO_CONFIG_FILE="$HOME/.config/ecko/wezterm-test.json" \
  HERDR_SOCKET_PATH=/dev/null PI_OFFLINE=1 \
  pi --no-session --offline --no-tools -e "$PWD/adapters/pi/index.ts"
rm ~/.config/ecko/wezterm-test.json
```

The rollout capture was made from the real terminal path with WezTerm
`20260716-195552-76b606ec` on macOS, Ecko `0.7.1` staged payload (the then-current release;
native-delivery behavior is unchanged in v0.10.0), and Pi `0.82.1`. The adapter
selected terminal-native WezTerm OSC 777 delivery (`visual: {status: "shown", route:
"terminal", terminal: "wezterm"}`); the exact native marker suppressed the AppleScript
fallback. The temporary window was closed after capture and the global WezTerm configuration
was unchanged.

![Real WezTerm native notification](assets/notifications/wezterm-native-pi.png)

*Real native terminal notification captured from Pi: title `Ecko WezTerm`, message `Native
WezTerm capture`. The image is deliberately cropped to the notification and contains no
unrelated terminal content.*

If a voice test is not heard, check the host output device and volume before diagnosing Ecko:
an accepted line played to an unexpected output route, or at a very low volume, sounds exactly
like silence. Switch to a known-audible output, resend the test, and restore your settings.

## Logs

- Server log: `~/Library/Logs/ecko.log` - `cli/ecko logs` prints the last 40 lines,
  `cli/ecko logs -n 200` prints up to the cap, and `tail -f` follows it live.

`cli/ecko why` prints whether the daemon is answering, the mute state, the output
mode, and the last banner attempt (`route`, `outcome`, `at` from `/health`).
`unavailable` means no notification has been accepted since the daemon started.
`posted` means `osascript` exited 0, not that Notification Center displayed it.

`cli/ecko notify "text"` sends one banner-only probe (`voice_enabled: false`), so
it never speaks. It refuses to send unless `/health` answers.
- Voice-resolution log: `~/Library/Logs/ecko/voice-resolution.jsonl` - records how each
  notification's requested voice resolved, including fallbacks and provider diagnostics
  (`phase`, `reason`, timeout, exit code, stderr). Details in
  [`providers-observability.md`](providers-observability.md).

## Mute

The guided version, with timed snooze and the local dashboard, is
[Mute, snooze, and the dashboard](mute-dashboard.md). This section is the command reference.

Runtime mute turns the audio and/or the microphone booking off while notifications are still
accepted, processed, and logged. The daemon stays up. To unload `com.ecko`, use
[Stop](#stop). Why the layers exist, including shared offices:
[`what-ecko-does.md`](what-ecko-does.md#silence-and-mute). `cli/ecko mute` is the command:

```bash
cli/ecko mute status     # Mute: ON|OFF plus Targets (speaker / microphone)
cli/ecko mute on         # mute all (speaker + mic) indefinitely
cli/ecko mute on tts     # speaker only; notifications still accepted
cli/ecko mute on mic     # capture / converse / ecko_ask only; TTS may still speak
cli/ecko mute off        # unmute now
cli/ecko mute toggle     # flip the all-scope switch
cli/ecko mute toggle all # same as toggle; empty POST /mute so older payloads still accept it
cli/ecko mute 30m        # timed all; `1h` and a bare number of minutes also work
cli/ecko mute 30m tts    # timed speaker mute
cli/ecko mute until 15:30 # mute to that local time; tomorrow if it has already passed
```

Each command prints an unambiguous status (`Mute: ON` or `Mute: OFF`) and the targets that
are held. Mic-only mute still prints `Mute: ON` / `Targets: microphone` even though
`/health.mute.muted` stays `false` (that flag is speaker-only). A timed mute adds an `Until:`
line. Mute state survives daemon restarts, deadline included - the state-file location and
its `ECKO_MUTE_STATE_PATH` override are in [`configuration.md`](configuration.md). A timed
mute expires silently: voice simply resumes on the next notification.

If the daemon is down or the configured port is wrong, the CLI says so in plain language
(connection refused vs HTTP 4xx/5xx), names `:PORT` and `~/.config/ecko/config.json`, and
prints a recovery: `cli/ecko doctor`, `bash scripts/start.sh`, or `cli/ecko update` when
the running payload rejected the body.

**Mute is machine-wide, not per session.** One Ecko daemon serves the whole machine on the
configured port (default `:3246`), so muting it applies to *every* agent, script,
and terminal that speaks or asks through it - not only the session you typed the command in. Any other
agent can unmute it just as easily. `cli/ecko mute status` is the way to find out which state
you are actually in. There is one mute system: scopes `tts`, `mic`, and `all` are keys on
that same switch, not a second mute path.

**Mute only silences audio Ecko produced.** In v0.10.0, live chat (Oh My Pi `/live`) speaks
through its own audio path and keeps talking while Ecko is muted; muting Ecko removes the
spoken completion line layered on top of it, not the live voice itself.

**Host command.** Claude Code, Pi, omp, Grok, Jcode, and OpenCode expose
`/ecko-mute [on|off|toggle|status|duration]`. Claude Code's mute plugin is the same CLI
at `/ecko:ecko-mute` (plugin skills are always namespaced); bare `/ecko-mute` stays the
installer command. Codex and Empryo use the skill `$ecko-mute`; Empryo's terminal UI has no
user-defined slash commands. All use the same `cli/ecko mute` path. Empty args → `toggle`.
Harnesses do not POST `/mute`.

### The underlying script

`cli/ecko mute` wraps `scripts/mute.sh`, which wraps `POST /mute` on the configured port. It
takes minutes rather than a duration string, and remains available:

```bash
bash scripts/mute.sh status
bash scripts/mute.sh on        # indefinite all
bash scripts/mute.sh on tts    # speaker only
bash scripts/mute.sh on mic    # capture/converse only
bash scripts/mute.sh on 30     # 30 minutes, all
bash scripts/mute.sh off
bash scripts/mute.sh toggle    # same as an empty POST /mute (all)
```

For an isolated test instance, point `ECKO_CONFIG_FILE` at a scratch config containing `PORT`.
The `/mute` endpoint contract and one-keystroke hotkey bindings (Raycast, Apple Shortcuts,
Stream Deck) are in [`http-api.md`](http-api.md).

### Sounds-only mode

Sounds-only mode replaces spoken notifications with a short sound: request (an agent needs
you), done (an agent finished), or generic (everything else). It is global and survives
restarts. `/ecko-mode` in Claude Code, Pi, omp, Grok, Jcode, and OpenCode is the same command;
Codex and Empryo use the skill `$ecko-mode`:

```bash
cli/ecko mode status     # Mode: speech|sounds|silent
cli/ecko mode sounds     # play notification sounds, no speech
cli/ecko mode silent     # banners only, no speech and no sounds
cli/ecko mode speech     # speak again (default)
cli/ecko banner off      # no macOS banner; speech or sounds still follow the mode
cli/ecko banner on
cli/ecko feedback on     # speech mode: play the notification sound, then speak
cli/ecko feedback off    # speak only (default)
```

`mute tts` also swaps speech for sounds; `mute all` stays silent. What plays when, and how
to use your own sound files: [`what-ecko-does.md`](what-ecko-does.md#sounds-instead-of-speech).

## Replay

`cli/ecko replay [n]` re-speaks the last N lines that actually played (default 1, max 10).
Muted, capture-held, dropped, voice-disabled, and sound-played lines are not stored. Replay
speaks even in sounds-only mode. It uses the same
play queue as `/notify` and does not fire a new banner.

```bash
cli/ecko replay      # last spoken line
cli/ecko replay 3    # last three, oldest first
bash scripts/replay.sh 2
```

The wire contract is [`http-api.md`](http-api.md#post-replay).

## Update after a `git pull`

Bun runs the TypeScript sources directly - there is no build step. **But the daemon runs
from a staged payload copy** (`~/Library/Application Support/ecko/payload/versions/<v>`), not the
checkout, so editing `core/`/`shared/` and merely restarting keeps running the *old* payload.
To pick up daemon-source or config changes, re-stage:

```bash
cli/ecko update                          # re-stage the payload from this checkout + reload
cli/ecko install --adapter claudecode    # first install, or to (re)wire a host adapter
```

Adapter choices and setup: [How to install Ecko](install-human.md).

- Daemon source or config change (`core/`, `shared/`, `core/voices.json`) → `cli/ecko update`.
- Adapter-only change (`adapters/`, registration behavior) → rerun the installer with your
  adapter; it is idempotent and re-reconciles every other installed adapter too.

A re-stage is reversible: the payload that was running is kept aside until the reloaded
daemon answers `/health`. If it does not, the installer repoints `current` back at that copy
and reloads it, so a bad update leaves you on the daemon you had rather than a crash-looping
one, and exits 1 with the log path. It re-checks health after the restore too, and says
`ROLLBACK INCOMPLETE` rather than claiming success if even the old payload stays down.

## Which config changes need a re-stage

The daemon reads all three of its config files once at startup, but they do **not** live in the
same place:

- `~/.config/ecko/config.json` is resolved from your home directory, never from the payload.
  Edit it and reload - `launchctl kickstart -k "gui/$UID/com.ecko"` is enough; no re-stage.
- `core/voices.json` and `core/pronunciations.json` are resolved next to the running
  `core/server.ts`, which is **the payload copy**. Editing the checkout's copy has no effect
  until you re-stage: edit, then `cli/ecko update` (it re-stages and reloads).

## Moved or renamed the repo?

The daemon no longer cares: its LaunchAgent points at the clone-independent payload, so a
checkout move or removal leaves the running service untouched. Only the **adapter
registrations** still point at the checkout and get stranded by a move. Rerun the installer
once with any `--adapter` value - it re-reconciles every installed adapter registration (and
re-stages the payload from the new location):

```bash
cli/ecko update
```

To audit without changing anything (`cli/ecko doctor` wraps this and explains each row):

```bash
bash scripts/install.sh --check      # or: cli/ecko doctor
```

Exit 0 when everything is current; exit 3 with `Stale paths found` on stderr when
anything is stale (a deleted payload shows as a dead plist path). `--check` prints
one section per harness (`Checking <name>`), with `[x]` / `[\]` / `[ ]` for
complete, partial, and missing LaunchAgent, workspace link, and adapter
registration. The harness name is bold palette cyan on a color TTY.
`cli/ecko doctor` agrees
on the verdict but not the number: it folds this check into its `registrations` row and
exits **1** (`Result: DEGRADED`) for the same state, so scripts should test for non-zero
rather than a specific code. Three caveats: `--check` verifies the plist's server path and
working directory but not the embedded `bun` binary path (after relocating a Bun install,
rerun the installer); it checks only that paths still *resolve*, never that the staged
payload's contents match this checkout, so a payload staged from older source at the same
version reports current (re-stage with `cli/ecko update` after editing `core/`/`shared/`);
and per-adapter exit codes fold into the aggregate 0/3 result - the full per-adapter
exit-code contract lives in [`adapters.md`](adapters.md).

## Uninstall

```bash
bash scripts/uninstall.sh          # or: cli/ecko uninstall  (--check previews it)
```

Durable daemon disable: removes the LaunchAgent **and the daemon payload**. Prefer
[Stop](#stop) if you only want `com.ecko` down until the next `scripts/start.sh`. Logs
(`~/Library/Logs/ecko.log`) and persona config (`~/.config/ecko/config.json`) stay. Adapter
registrations are **not** removed:
Claude Code hook entries in `~/.claude/settings.json`, the `ecko-mute.md` and `ecko-voice.md`
symlinks in `~/.claude/commands/`, the `ecko-converse` MCP server in `~/.claude.json`,
[Jcode hooks and skill links](../adapters/jcode/README.md), Grok Build's
`~/.grok/hooks/ecko-voice.json`, the Pi `packages` entry in `~/.pi/agent/settings.json`, and the
omp `ecko-voice` symlink in `~/.omp/agent/extensions/` all survive. So do the
[Codex hooks and skills](../adapters/codex/README.md#ownership),
[OpenCode plugin and command links](../adapters/opencode/README.md), and
[Empryo hooks and skill links](../adapters/empryo/README.md). There is no deregistration tool;
remove those entries by hand before deleting the repo directory, or hosts will keep pointing
at dead paths.

## Legacy services

The installer migrates the old `com.pai.voice-server` and `com.atlas.voicesystem`
LaunchAgents onto `com.ecko` (it unloads them and quarantines their plists as
`~/Library/LaunchAgents/<label>.plist.migrated-<timestamp>`), then prints a summary of what it
migrated, the new log path, and each quarantined plist. Do not reload them; if `status.sh`
warns that one is still loaded, rerun the installer.

The legacy services are retired, not a rollback target: the quarantined plists are kept for
reference only and must never be reloaded. To back out of Ecko itself, run `cli/ecko uninstall`
(see [Uninstall](#uninstall)). A failed install or update already restores the previous Ecko
payload on its own when the new one does not pass its health check.
