# What Ecko does

Ecko is ambient completion audio for coding agents. When a turn ends, a short line is spoken so you can keep your eyes on the work.

It is a local daemon on your Mac. Hosts do not import it. They POST JSON to `localhost:3246/notify`. A `curl` is a valid host.

This page says what Ecko is, when it speaks, when it stays quiet, and how to keep a shared office quiet. When an agent is waiting on you is [When an agent needs you](#when-an-agent-needs-you). Install and first sound live in [Hear your first spoken notification](getting-started.md). Commands live in [operations.md](operations.md). The wire contract is [http-api.md](http-api.md).

## What it is not

Ecko is not a conversation loop. It does not sit in a listen-speak-listen cycle as its core job.

Ecko is not a menu-bar recorder, a notch UI, or a global push-to-talk chrome.

Speech-to-text ships today as [voice ask](#voice-ask-speech-to-text): an agent speaks one question, you answer out loud, and your reply comes back to the agent as text, transcribed on your Mac. Each ask is one exchange, not a dictation mode or a hands-free chat.

## When it speaks

A request becomes speech only after it reaches the daemon with voice on, the runtime TTS mute is off, the output mode is `speech`, and no live capture is holding the speaker. In sounds-only mode, or with `mute tts`, the same request plays a short sound instead ([Sounds instead of speech](#sounds-instead-of-speech)).

Typical spoken lines:

- A turn-completion line from a wired host, usually the trailing `🗣️` line. Host-specific extraction is documented in each [adapter's README](../adapters/).
- A needs-input, approval, or needs-attention line from a [host with wait announcements](#when-an-agent-needs-you)
- A session-start greeting, when that host has greetings on. Startup eligibility is documented in each [adapter's README](../adapters/).
- Anything you POST yourself, including the "Hello from Ecko" smoke
- A replay of the last N lines that actually played (`cli/ecko replay [n]`, default 1, max 10). Muted lines and lines that played as a sound are not held for later replay. Replay speaks even in sounds-only mode.

If that completion line is a question, it still speaks. `speak_mode` (`announce` / `brief` / `consult` / `think`) is notify density on that line, not a new lifecycle event. `consult` is the slightly faster density for a `?` or "about to" line. Adapters never infer `think` (silence is already `voice_enabled: false`).

Subagents stay quiet by default. Headless Pi and omp runs (`json` / `print`, or `hasUI === false`) stay quiet, as do Empryo headless runs. Empryo's agent-opened tabs follow the [child-tab policy](configuration.md#schema-reference). OpenCode speaks its completion when a session goes idle, and also exposes `/ecko-mute` and `/ecko-mode`. OpenCode subagent sessions stay quiet; OpenCode has no headless check yet, so `opencode run` still speaks its completion.

## When an agent needs you

Ecko announces waits from Claude Code, Pi, oh-my-pi, and Empryo. The daemon stays host-neutral. Adapters detect the wait and POST `/notify`. Completions that happen to be questions still speak as the turn-end `🗣️` line.

The line uses `ECKO_PREFERRED_NAME` from `~/.config/ecko/config.json` when set (`Ed, …`). Unset stays nameless. Ecko never guesses a name. Persona and voice come from the requesting agent. Retries and duplicate host events for the same pending request do not speak again.

| Situation | What you hear |
| --- | --- |
| Claude Code `AskUserQuestion`, or a permission dialog (and the delayed `permission_prompt` if the PermissionRequest already spoke) | One question or approval line. `AskUserQuestion` uses the host question text. |
| Claude Code `idle_prompt` / `agent_needs_input` | `{persona} is paused and needs your attention: …` |
| Pi / omp `tool_approval_requested`, or a blocking `ui_prompt_start` | Approval, question, or attention from the host title. Ecko's own microphone-consent prompt stays quiet. |
| Empryo approval, question, or plan-review prompt | An approval line or the host's question. Hook event names: [Empryo adapter](../adapters/empryo/README.md). |
| The turn ended with a spoken question in the `🗣️` line | That completion line, at `consult` density if it contains `?` or "about to". Independent of the HIL ping. |
| OpenCode, Jcode, Grok, Codex | No dedicated wait ping. Completions still speak at turn end where those adapters are wired. |
| You want Ecko to ask *you* a question out loud | That is opt-in [`ecko_ask`](converse.md), the other direction. |

Mute, scoped mute (`tts` | `mic` | `all`), the output mode, and [daemon disable](operations.md#mute-vs-daemon-disable) apply to these lines the same as any other notify. A muted, sound-played, or capture-held line is not stored for replay.

## Sounds instead of speech

Ecko can tell you what happened with a short sound instead of a sentence. There are three sounds:

| Sound | Plays for |
| --- | --- |
| Request | An agent needs a response, an approval, or your attention |
| Done | An agent finished its turn |
| Generic | Everything else: greetings, progress lines, anything you POST without a slot |

Sounds play in two cases:

- **Sounds-only mode.** `cli/ecko mode sounds`, or the equivalent [host command](operations.md#sounds-only-mode). Ecko stops speaking notifications and plays their sound. `cli/ecko mode speech` switches back. The mode is global, survives restarts, and `cli/ecko mode status` shows it.
- **`mute tts`.** The speaker mute now swaps speech for sounds instead of going silent, in `speech` and `sounds` mode.

**Silent mode** (`cli/ecko mode silent`) keeps the banner and makes no sound at all, even under `mute tts`. Voice ask and replay still speak.

`mute all` is still total silence. A voice-ask question (`ecko_ask`) and `cli/ecko replay` always speak; they ignore the mode, and mute still silences them. Requests sent silent (`voice_enabled: false`) stay silent. Ecko ships its own three sounds; point `ECKO_SOUND_REQUEST`, `ECKO_SOUND_DONE`, or `ECKO_SOUND_GENERIC` in `~/.config/ecko/config.json` at your own files. A file that will not play falls back to a macOS system sound.

## Voice ask (speech-to-text)

Everything above is notification text-to-speech: Ecko talks to you. Voice ask is the separate speech-to-text feature, and it goes the other way. A host calls `ecko_ask` (Pi and omp through their adapters, Claude Code through `--adapter mcp`). The converse coordinator on `:32468` speaks one question, the host process records one reply with `rec`, and `yap` or `whisper-cli` transcribes it on your Mac. The transcript returns to the calling agent only. It is opt-in, needs `sox`, and is blocked by `cli/ecko mute on mic`. While a capture is live, notification speech holds (see [When it stays quiet](#when-it-stays-quiet)). Full reference: [converse.md](converse.md).

## When it stays quiet

Quiet is a feature. These are the usual reasons you hear nothing:

- LaunchAgent `com.ecko` is not loaded (`bash scripts/stop.sh` or uninstall). That is daemon disable, not mute. [operations.md](operations.md#mute-vs-daemon-disable)
- No adapter is installed, and nothing POSTed `/notify`
- Runtime mute is on for the speaker (`cli/ecko mute on`). `mute tts` plays sounds instead of speech; `mute all` is silent.
- The adapter has `ECKO_VOICE_SPEAK_COMPLETIONS` off, or greetings off
- `ECKO_VOICE_ENABLED` is false, or this request sent `voice_enabled: false`
- A subagent turn (suppressed by default)
- The agent process matches the [automation policy](configuration.md#schema-reference).
- A capture is in progress. Ecko will not talk over an open microphone. The banner can still appear.
- The play queue dropped a stale or superseded line. The request was accepted. The audio was not played.
- The host has no dedicated wait announcement. Completions still fire at turn end. [When an agent needs you](#when-an-agent-needs-you).
- Oh My Pi `/live` is talking on its own path. Muting Ecko does not stop that live voice. It only stops Ecko's completion line on top of it.

Wrong voice is not silence. A request with no `voice_id` uses the identity voice (edge `en-GB-RyanNeural`), logged as `identity-default`. If you hear macOS `say` ("Daniel"), or Ava (`en-US-AvaNeural`, the edge provider `defaultVoice`), the chain did not use identity. That path is in the getting-started troubleshooting section and in [voices.md](voices.md).

## States

These are the states a human can usefully ask about. They are not a second product. `/health` reports several of them.

| State | What you notice | How you see it |
| --- | --- | --- |
| Idle | Daemon up, nothing playing | `/health` is `"healthy"`. `play_queue.in_flight_ms` is null. Mute is off. |
| Speaking | A line is in the speaker | `play_queue.in_flight_ms` is a number. The audio-lifecycle log later records `played`. |
| Muted | Requests succeed, speaker stays off (sounds still play under `tts`) | `cli/ecko mute status`. `/health` `mute.muted` is true (`tts` or `all`). |
| Sounds only | You hear a short sound per notification, no speech | `cli/ecko mode status`. `/health` `mode` is `sounds`. Lifecycle disposition `played-sound`. |
| Silent | Banners show, nothing is audible | `cli/ecko mode status`. `/health` `mode` is `silent`. Lifecycle provider `silent`, `muted: true`. |
| Stopped | `/health` does not connect. Nothing Ecko-produced speaks. | `cli/ecko status` reports `not running`; see [Status](operations.md#status). Daemon disable, not mute. |
| Held for capture | Banner may fire, speaker waits | `/health` `capture_guard.state` is not idle. Lifecycle disposition `held-for-capture`. |
| Error | Daemon is up but degraded, or speech falls through the chain | `cli/ecko doctor` ends `DEGRADED`. `~/Library/Logs/ecko.log` and the voice-resolution log name the provider attempt. |

`202` on `/notify` means accepted, not finished speaking. A muted or capture-held line can still return success or accepted. Prove speech with your ear, then the lifecycle log if you need a machine record.

## Silence and mute

Silence is layered. Use the smallest layer that matches the room.

1. **Do not wire a host.** Core-only Ecko speaks only when something POSTs. A shared office with no adapter is already quiet.
2. **Runtime mute.** `cli/ecko mute on`, `off`, `toggle`, `status`, or a duration such as `30m`. Default scope `all` (speaker + capture booking). `tts` replaces speech with notification sounds — notifications still processed and logged. `mic` holds capture / converse / `ecko_ask` only; TTS may still speak. One daemon serves the machine, so this mutes every Ecko session at once. `/ecko-mute` on hosts that register it is the same command. Do not invent a second mute system. For sounds without muting, use sounds-only mode (`cli/ecko mode sounds`).
3. **Adapter policy.** `ECKO_VOICE_SPEAK_COMPLETIONS`, `ECKO_VOICE_GREET_ON_START`, `ECKO_VOICE_SUPPRESS`, and `ECKO_VOICE_SUPPRESS_SUBAGENTS` in `~/.config/ecko/config.json`. This is "this host should not talk," not a meeting switch.
4. **This request.** `"voice_enabled": false` is the silent smoke. Tests use it. You can too.
5. **Capture hold.** While a live pid is recording or transcribing, Ecko skips voice so the microphone does not hear the speaker.
6. **Daemon disable.** `bash scripts/stop.sh` unloads LaunchAgent `com.ecko`. Quiet because the service is down, not because mute is on. `cli/ecko uninstall` is the durable form. Commands: [operations.md](operations.md#mute-vs-daemon-disable).

Mute survives daemon restarts, deadline included. A timed mute expires on the next notification. There is no per-session mute. Any local process can unmute, because `/mute` is unauthenticated localhost, same as `/notify`.

Commands, timed snooze, and the dashboard are in [Mute, snooze, and the dashboard](mute-dashboard.md). The state file and every scope live in [operations.md](operations.md#mute), and hotkey bindings in [http-api.md](http-api.md#hotkey-bindings).

## Shared offices

Ecko is optional per install. Use runtime mute or daemon disable depending on how long the room is shared.

- Someone sat down for a meeting. Run `cli/ecko mute on`. Unmute when they leave. `30m` if you know the length.
- This machine should not talk at all today. Runtime mute indefinitely, or daemon disable: `bash scripts/stop.sh` unloads `com.ecko`. Bring it back with `bash scripts/start.sh`.
- This project should not speak. Do not install an adapter in that checkout, or turn completions off in config.
- Uninstall (`cli/ecko uninstall`) removes the LaunchAgent and the staged payload. That is removing the service, not mute. Adapter registrations are not removed. See [install-human.md](install-human.md#uninstall).

Mute is the product answer for a shared office. Daemon disable is taking the service down. Do not reach for a second mute system.

## What a host actually sends

Adapters translate host lifecycle into `POST /notify`. They add `source` and `session_id` when they have them. Notify failures are warnings in the host session, never a broken turn.

Persona and voice resolution, including the trap of sending a raw provider id, live in [voices.md](voices.md). Provider egress (edge-tts is online by default) is [providers-observability.md](providers-observability.md).
