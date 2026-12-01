```
███████╗ ██████╗██╗  ██╗ ██████╗
██╔════╝██╔════╝██║  ██║██╔═══██╗
█████╗  ██║     ███████║██║   ██║
██╔══╝  ██║     ██╔══██║██║   ██║
███████╗╚██████╗██║  ██║╚██████╔╝
╚══════╝ ╚═════╝╚═╝  ╚═╝ ╚═════╝
```

# Echo

**Hear your agents.**

Coding agents finish in silence. You find out they are waiting only when you look back at the terminal.

Echo speaks a short line when an agent finishes its turn. It runs as one local daemon on your Mac, and any host that can POST JSON can use it.

Supported hosts also announce when they cannot continue without you ([when an agent needs you](docs/what-echo-does.md#when-an-agent-needs-you)). With [voice ask](docs/converse.md), an agent can ask you a question and hear your spoken answer.

open source · local daemon · macOS · Bun

## Three steps

Requires macOS and [Bun](https://bun.sh/). The guided tutorial, including "I heard nothing," is [Hear your first spoken notification](docs/getting-started.md).

Echo listens on `localhost:3246`. The default provider, Microsoft Edge TTS, sends notification text to Microsoft for synthesis. To keep speech on your Mac, disable the cloud providers and use macOS `say` or a local Kokoro server. [Provider settings for local speech](docs/providers-observability.md#provider-egress-gating)

**1. Install the core**

```bash
npx agent-echo install --adapter none
```

Or from a clone: `git clone https://github.com/edheltzel/Echo.git && cd Echo && cli/echo install --adapter none`.

The output ends with `OK echo is healthy on :3246`.

**2. Turn the volume up**

Set your Mac's output volume to a level you can hear.

**3. Hear "Hello from Echo"**

```bash
curl -X POST http://localhost:3246/notify \
  -H 'Content-Type: application/json' \
  -d '{"message":"Hello from Echo"}'
```

You should hear "Hello from Echo" and see JSON with `"status":"accepted"`. A line went in. Speech came out. `202` means the daemon took the line, not that playback has finished.

Then check the install:

```bash
cli/echo doctor          # one row per check, ends in Result: READY
```

Installed with npm? Run `npx agent-echo doctor`.

## Wire your agent

Wiring a host is optional. Pick yours and run its command:

| Host | Command |
| --- | --- |
| Claude Code | `cli/echo install --adapter claudecode` |
| Codex | `cli/echo install --adapter codex` |
| Pi | `cli/echo install --adapter pi` |
| Empryo | `cli/echo install --adapter empryo` |

For an npm install, use `npx agent-echo install --adapter <id>` with the same adapter ID.

All hosts, with what each one installs, are in [How to install Echo](docs/install-human.md). See [what gets installed](docs/install-human.md#what-gets-installed) for the full list of [supported hosts](docs/install-human.md#what-gets-installed).

## Commands after that

```bash
cli/echo doctor          # one row per check, ends in Result: READY
cli/echo mute on         # also: off | toggle | status | 30m | on tts | on mic
cli/echo replay          # last spoken line; `replay 3` for last three
curl -fsS http://localhost:3246/health
```

For those CLI commands, npm users can use `npx agent-echo` in place of `cli/echo`. With `agent-echo` 0.13.3, `cli/echo mute until 15:30` and `cli/echo dashboard` require a checkout install.

`doctor` is the "did my install work" check. Mute is the shared-office switch (`tts` speaker, `mic` capture, `all` both). Replay re-speaks lines that actually played. The same `curl` you just ran is the notify path every adapter uses.

You can also run the aliases in [package.json](package.json) from the repo root with
`npm run <script>`, `pnpm run <script>`, `bun run <script>`, or Vite+ (`vp run <script>`).
Bun is still required for Echo's TypeScript execution. See the
[runner flag rules and install script name](AGENTS.md#quick-commands) before passing options.
For service restarts, see [Restart](docs/operations.md#restart).

## Without Echo / with Echo

Ambient completion audio, not a conversation loop.

| Without Echo | With Echo |
| --- | --- |
| The turn ends and the room stays quiet. | The completion line is spoken when the agent is done. |
| You notice the wait only when you look at the terminal. | You hear that completion line from across the desk. |
| The agent is blocked on a permission UI inside the turn. | [Hosts with needs-input support](docs/what-echo-does.md#when-an-agent-needs-you) announce the wait. |
| Each host, if it notifies at all, does it a different way. | One daemon on `:3246` for Claude Code, Pi, oh-my-pi, Codex, and a `curl`. |

Prefer typing? Leave the adapter off. Already installed, and someone just sat down nearby? Mute it:

```bash
cli/echo mute on
```

That silences Echo audio on the whole machine, not one session. Notifications still arrive and are logged. The daemon stays up. It does not stop Oh My Pi live chat, which speaks on its own path. See [Silence and mute](docs/what-echo-does.md#silence-and-mute) for layers, timed mute, and what still makes sound. To unload LaunchAgent `com.echo`, see [Mute vs daemon disable](docs/operations.md#mute-vs-daemon-disable).

## Hosts

Empryo and the other [supported hosts](docs/install-human.md#what-gets-installed) can speak through Echo, as can a raw HTTP caller. The three steps above use `curl` only.

## Two voice features

Echo has two separate voice features. They use different ports, different dependencies, and different mute scopes.

| | Notifications (text-to-speech) | Voice ask (speech-to-text) |
| --- | --- | --- |
| Direction | Echo talks to you | An agent asks you one question, and your spoken reply comes back as text |
| Surface | `POST /notify` on `:3246` (the daemon) | `echo_ask` through the converse coordinator on `:32468` |
| Needs | Echo core only | `sox` (`rec`) plus `yap` or `whisper-cli`, and macOS mic permission |
| Mute | `cli/echo mute on tts` swaps speech for sounds | `cli/echo mute on mic` blocks capture |
| Docs | [What Echo does](docs/what-echo-does.md), [voices](docs/voices.md) | [Voice ask](docs/converse.md) |

Speech-to-text ships today as voice ask. An agent asks you one question out loud, you answer by voice, and the reply is transcribed on your Mac and handed back to the agent. Each ask is one exchange (one question, one reply), not a conversation loop or a dictation mode. Install `sox` plus `yap` or `whisper-cli` to turn it on; see [Voice ask](docs/converse.md).

## Architecture

```mermaid
flowchart LR
  ClaudeCode[Claude Code adapter] --> Notify[/POST /notify/]
  Pi[Pi / oh-my-pi adapter] --> Notify
  Curl[Scripts / curl] --> Notify

  subgraph Core[Universal core]
    Notify --> Providers[Provider chain]
    Health[/GET /health/]
    Config[voices.json + pronunciations.json]
    Providers --> Config
  end

  Providers --> Edge[edge-tts]
  Providers --> Eleven[ElevenLabs]
  Providers --> Kokoro[Kokoro]
  Providers --> Say[macOS say]
```

The universal core is in `core/`. Host lifecycle lives in an adapter that calls `POST /notify`. The core does not import Claude Code, Pi, or any other host.

## Next

New to Echo? Stay in [Hear your first spoken notification](docs/getting-started.md). Want a coding agent to do the setup? Point it at [docs/install-agent.md](docs/install-agent.md).

See [How to install Echo](docs/install-human.md) for each host's setup and the optional voice-ask tool.

Mute is machine-wide. See operations for each host's [mute command](docs/operations.md#mute)
and [output-mode command](docs/operations.md#sounds-only-mode). See [Mute, snooze, and the dashboard](docs/mute-dashboard.md)
and [Silence and mute](docs/what-echo-does.md#silence-and-mute) for what they affect.
Mute vs taking the service down: [Mute vs daemon disable](docs/operations.md#mute-vs-daemon-disable).

| I want to… | Read |
| --- | --- |
| Hear my first notification (tutorial) | [docs/getting-started.md](docs/getting-started.md) |
| Understand what Echo does, when it speaks, and when it stays quiet | [docs/what-echo-does.md](docs/what-echo-does.md) |
| Know when the agent is waiting on me | [docs/what-echo-does.md#when-an-agent-needs-you](docs/what-echo-does.md#when-an-agent-needs-you) |
| Install adapters, move the repo, uninstall | [docs/install-human.md](docs/install-human.md) |
| Start, stop, restart, mute vs daemon disable, update after a pull, read logs | [docs/operations.md](docs/operations.md#mute-vs-daemon-disable) |
| Mute, snooze until a time, switch to sounds, or open the local dashboard | [docs/mute-dashboard.md](docs/mute-dashboard.md) |
| Configure Echo, migrate dotenv settings, and inspect the schema | [docs/configuration.md](docs/configuration.md) |
| Install via an agent-runnable checklist | [docs/install-agent.md](docs/install-agent.md) |
| Look up the HTTP API | [docs/http-api.md](docs/http-api.md) |
| Change or add voices | [docs/voices.md](docs/voices.md) |
| Understand provider egress and the resolution log | [docs/providers-observability.md](docs/providers-observability.md) |
| Tune reliability and the circuit breaker | [docs/reliability.md](docs/reliability.md) |
| See required and optional dependencies | [docs/dependencies.md](docs/dependencies.md) |
| Write or wire a host adapter | [docs/adapters.md](docs/adapters.md) |
| Ask one question out loud and read the spoken reply | [docs/converse.md](docs/converse.md) |
| Develop against a second instance | [docs/development.md](docs/development.md) |
| Contribute | [CONTRIBUTING.md](CONTRIBUTING.md) |
