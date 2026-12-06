# How to install Ecko

This is the how-to for wiring Claude Code, Pi, oh-my-pi, and the other hosts after Ecko
already speaks. If you have not heard "Hello from Ecko" yet, start with
[Hear your first spoken notification](getting-started.md). Read [What Ecko does](what-ecko-does.md)
for when it speaks and how mute works in a shared office.

## Pick your host

| Host | Command | What you get |
| --- | --- | --- |
| Claude Code | `cli/ecko install --adapter claudecode` | Lifecycle hooks speak, plus `/ecko-voice`, `/ecko-mute`, and `/ecko-mode` slash commands. |
| Jcode | `cli/ecko install --adapter jcode` | `🗣️` completion lines speak through lifecycle hooks; `/ecko-mute` and `/ecko-mode` are skills. |
| Grok Build | `cli/ecko install --adapter grok` | Lifecycle hooks speak turn completions; `/ecko-mute` and `/ecko-mode` are skills. |
| Codex | `cli/ecko install --adapter codex` | Hooks speak turn completions and opt-in session starts; mute and mode are the skills `$ecko-mute` and `$ecko-mode`. |
| Pi | `cli/ecko install --adapter pi` | Session start and `🗣️` completion lines speak. |
| oh-my-pi (omp) | `cli/ecko install --adapter omp` | Same behavior as Pi, in its own package. |
| MCP (Claude Code) | `cli/ecko install --adapter mcp` | The voice-ask tool `ecko_ask`. |
| OpenCode | `cli/ecko install --adapter opencode` | An OpenCode plugin plus the `/ecko-mute` and `/ecko-mode` commands. |
| Empryo | `cli/ecko install --adapter empryo` | Hooks speak the greeting, turn completions, and approval, question, and plan-review prompts; mute and mode are the skills `$ecko-mute` and `$ecko-mode`. |

No host yet? `cli/ecko install --adapter none` installs the core only. Any process can then POST to `/notify`.

## What gets installed

The installer writes a macOS LaunchAgent for the universal core server and optionally registers one host adapter:

- **Core only** - any process can POST to `/notify`.
- **Claude Code adapter** - lifecycle hooks speak, with `/ecko-voice`, `/ecko-mute`, and `/ecko-mode`
  slash commands. A mute and mode plugin at `adapters/claudecode/plugin/` is optional
  (`/ecko:ecko-mute`, `/ecko:ecko-mode`; bare `/ecko-mute` and `/ecko-mode` stay the installer
  commands) and does not replace this install.
- **Jcode adapter** - explicit `🗣️` completion lines speak through Jcode lifecycle hooks; `/ecko-mute` and `/ecko-mode` are skills.
- **Pi adapter** - Pi session start and `🗣️` completion lines speak.
- **oh-my-pi (omp) adapter** - the omp counterpart of the Pi adapter; same behavior, its own package.
- **Grok Build adapter** - Grok Build lifecycle hooks speak turn completions; `/ecko-mute` and `/ecko-mode` are skills.
- **Codex adapter** - Codex lifecycle hooks speak turn completions and opt-in session starts; mute and mode are the skills `$ecko-mute` and `$ecko-mode`.
- **MCP adapter** - gives Claude Code the voice-ask tool (Pi and omp already have it).
- **OpenCode adapter** - OpenCode plugin plus the `/ecko-mute` and `/ecko-mode` commands.
- **Empryo adapter** - Empryo lifecycle hooks speak the session greeting, turn completions, and approval, question, and plan-review prompts; mute and mode are the skills `$ecko-mute` and `$ecko-mode`.

## Prerequisites

- macOS - the installer writes a LaunchAgent (Linux is best-effort for manual server runs only; see `docs/dependencies.md`).
- [Bun](https://bun.sh/).

Voice notifications need nothing else. The optional one-shot voice ask has a hard recorder
dependency, `sox`, and needs one local transcriber. For the recommended macOS 26 path:

```bash
brew install sox  # provides the required `rec` command
brew install yap  # on-device transcription
```

A local `whisper-cli` plus a model can replace `yap`, but not `sox`. Optional voice providers,
host adapters, and the Whisper setup are described in `docs/dependencies.md`.

## Install from npm

```bash
npx agent-echo install --adapter none    # or --adapter claudecode, codex, empryo, ...
```

npx runs the package from a temporary cache, so `agent-echo install` first copies Ecko to
`~/Library/Application Support/ecko/source` and installs from that copy. Host adapters
register paths into it, which keeps them working after the npx cache is cleared. Every other
command runs that installed copy: `npx agent-echo doctor`, `npx agent-echo status`,
`npx agent-echo mute on`. Upgrade with `npx agent-echo@latest update`. `npx agent-echo where`
prints the installed source directory. `agent-echo uninstall` removes the daemon and its
payload but keeps the source directory, because adapter registrations still point into it.

Bun is still required; the installer stops with an install hint when it is missing. The rest of
this page shows `cli/ecko` from a clone. Under npm, use `npx agent-echo` in its place.

## Install core only

```bash
cli/ecko install --adapter none          # or: bash scripts/install.sh --adapter none
```

`cli/ecko` is the stable human surface and delegates to `scripts/install.sh`; either form
works. This writes a neutral LaunchAgent (`com.ecko`) and starts the server on
`localhost:3246`.

You should see:

```
OK ecko is healthy on :3246
```

If the installer prints `Voice server did not respond` instead, open the log at `~/Library/Logs/ecko.log`.

If it refuses with `Port 3246 is occupied but not answering Ecko's /health`, something is holding the port without serving Ecko - either a wedged Ecko daemon (see [Restart](operations.md#restart)) or an unrelated process (stop it and rerun). Ecko never kills the port owner. `cli/ecko doctor` reports the same state with a recovery command per row.

## Add the Claude Code adapter

```bash
cli/ecko install --adapter claudecode    # or: bash scripts/install.sh --adapter claudecode
```

This installs the same core server, re-applies Claude Code hook registrations through
`adapters/claudecode/restore-hooks.ts`, and reconciles the `ecko-voice.md`, `ecko-mute.md`, and
`ecko-mode.md` symlinks in `~/.claude/commands/` through `adapters/claudecode/reconcile-commands.ts`.
The reconciler preserves a non-Ecko file or symlink occupying any of those command names and aborts
the install instead of overwriting it.

A mute and mode Claude Code plugin also lives at `adapters/claudecode/plugin/`. It is not a
substitute for this install: hooks stay on `restore-hooks.ts`, and the plugin does not
write a LaunchAgent. Load it with `claude --plugin-dir adapters/claudecode/plugin` after
`claude plugin validate adapters/claudecode/plugin --strict`. Claude namespaces plugin
skills, so the plugin commands are `/ecko:ecko-mute` and `/ecko:ecko-mode`. Bare `/ecko-mute`
and `/ecko-mode` stay the installer commands from this step. They run `cli/ecko mute` and `cli/ecko mode`.

## Add the Pi adapter

```bash
cli/ecko install --adapter pi
```

The equivalent underlying command is:

```bash
bash scripts/install.sh --adapter pi
```

This installs the core server, then registers `adapters/pi/` as a Pi package and reconciles the registration so no stale entry survives.

Inside Pi, `/voice-status` shows adapter configuration. `/ecko-mute` toggles the same machine-wide mute as `cli/ecko mute`.

To prove the install without launching Pi's TUI: `bash scripts/prove-pi.sh`. Checklist: [`../adapters/pi/README.md`](../adapters/pi/README.md#prove-pi).

## Add the oh-my-pi (omp) adapter

```bash
cli/ecko install --adapter omp
```

The equivalent underlying command is:

```bash
bash scripts/install.sh --adapter omp
```

This installs the core server and registers `adapters/omp/` with oh-my-pi by maintaining a single `ecko-voice` symlink in `~/.omp/agent/extensions/`. It requires the `omp` CLI on your PATH. Per-project persona and voice overrides read omp's own `.omp/config.yml` - see [`../adapters/omp/README.md`](../adapters/omp/README.md).

The installer only ever touches the `ecko-voice` entry. If something other than Ecko already occupies that name, the install aborts before changing anything - see `docs/adapters.md` for the ownership rules.

## Add the Grok Build adapter

```bash
cli/ecko install --adapter grok
```

The equivalent underlying command is:

```bash
bash scripts/install.sh --adapter grok
```

This installs the core server and registers one Ecko-owned file at
`~/.grok/hooks/ecko-voice.json` (global hooks are always trusted). It requires the `grok`
CLI on your PATH. Sibling hook files in that directory are never modified.

## Add the Codex adapter

```bash
cli/ecko install --adapter codex
```

The equivalent underlying command is:

```bash
bash scripts/install.sh --adapter codex
```

This installs the core server and reconciles Ecko-owned `SessionStart` and `Stop` hooks in the
project's `.codex/hooks.json` when it exists, or in `~/.codex/hooks.json` otherwise. It requires
the `codex` CLI on your PATH.

## Add the Empryo adapter

```bash
cli/ecko install --adapter empryo
```

The equivalent underlying command is:

```bash
bash scripts/install.sh --adapter empryo
```

This installs the core server and reconciles Ecko-owned `SessionStart`, `Stop`, and
`Notification` hooks in `~/.empryo/hooks.json`. It requires the `empryo` CLI on your PATH.
Empryo also runs Claude Code and Codex hook files; those Ecko hooks stay quiet under Empryo, so
nothing speaks twice. See [`adapters/empryo/README.md`](../adapters/empryo/README.md).

## Add the voice-ask tool (Claude Code)

```bash
cli/ecko install --adapter mcp
```

The equivalent underlying command is:

```bash
bash scripts/install.sh --adapter mcp
```

This registers the `ecko-converse` MCP server in `~/.claude.json`, which gives Claude Code the
`ecko_ask` tool: Ecko speaks a question and returns what you say back. Pi and omp get the same
tool from their existing adapters, so they need no extra install step.

Ecko owns only the `ecko-converse` server name; if something else already holds it, the install
aborts before changing anything. The adapter install checks `sox` and `rec` before changing host
state, but a missing recorder produces a warning rather than blocking the notification install.
Treat voice ask as not installed until `brew install sox` has supplied both commands and the check
passes; a missing `rec` is refused before capture begins. `cli/ecko doctor` repeats the check later.

The first ask needs macOS microphone permission, and on the measured Pi/omp path the prompt names
your terminal application rather than Ecko; Claude Code's stdio MCP ancestry is still unverified.
[`converse.md`](converse.md#before-you-enable-it) is the single source for the permission and
attribution conditions, Ecko's lack of a per-question prompt, the recording lifecycle and cleanup
guarantee, and provider egress.

## Moved or renamed the repo directory?

The daemon is unaffected - it runs from a staged copy under `~/Library/Application Support/ecko/payload`, not from the checkout. Only adapter registrations still point at the repo, so rerun the installer once (any `--adapter` value) to re-reconcile them. To see what's stale without changing anything:

```bash
bash scripts/install.sh --check      # or: cli/ecko doctor
```

Full detail, including what `--check` does and does not verify: `docs/operations.md`.

## Verify the install

```bash
cli/ecko doctor
```

This is the canonical "did my install work" check. It prints one row per check and ends with:

```
Result: READY
```

Any failing row prints its own recovery command underneath, and the run ends with
`Result: DEGRADED` and a non-zero exit. The `payload` row reports the staged daemon version; see
[Doctor](operations.md#doctor) for the detailed check contract and current-release example.

To hear a line, use the audible smoke in
[Hear your first spoken notification](getting-started.md).
A silent HTTP check is:

```bash
curl -fsS http://localhost:3246/health
```

Day-to-day start, stop, restart, and status live in [operations.md](operations.md).

### Next steps

1. Hear it: [Hear your first spoken notification](getting-started.md).
2. Pick a voice: [Choose voices (audition)](#choose-voices-audition), then `cli/ecko update`.
3. Give a project its own name and voice: [Give a project its own persona](#give-a-project-its-own-persona).
4. Learn the quiet switches: [Silence Ecko temporarily](#silence-ecko-temporarily).

Install from the main checkout, not a git worktree. The daemon runs from its own copy, but
adapter registrations point at the checkout and break when a worktree is removed; the installer
warns when it detects one.

## Choose voices (audition)

Pick voices by ear with `bun scripts/preview-voices.ts` before editing `core/voices.json`. Commands, the full flag table, and how to apply your choice live in `docs/voices.md`.

## Silence Ecko temporarily

```bash
cli/ecko mute on         # also: off | toggle | status
cli/ecko mute 30m        # timed; `1h` works too. Voice resumes by itself.
```

Audio off, notifications still accepted. Mute is machine-wide and only covers audio Ecko
produced. The daemon stays up. To unload `com.ecko` (daemon disable), `bash scripts/stop.sh`.
See [Silence and mute](what-ecko-does.md#silence-and-mute) for layers and what
still makes sound. Commands: [operations.md](operations.md#mute-vs-daemon-disable).

## Give a project its own persona

Inside the repo, in your host (Claude Code, Pi, or omp):

```text
/ecko-voice [name] [voice]
```

This auditions edge-tts voices and merge-writes a `daidentity` block into that project's own
config, preserving every other setting; it takes effect on the next session there.
For the global fallback, use [`cli/ecko voice`](voices.md#which-voice-a-harness-speaks).

## Uninstall

```bash
bash scripts/uninstall.sh          # or: cli/ecko uninstall  (--check previews it)
```

This removes the neutral LaunchAgent and the staged daemon payload (durable daemon disable),
preserving logs, your persona config, and repo files. Prefer `bash scripts/stop.sh` if you
only want `com.ecko` down until the next `scripts/start.sh`.

It does **not** remove adapter registrations - they survive uninstall, and there is no deregistration tool, so remove them by hand before deleting the repo directory. Which entries, and where: `docs/operations.md`.

## Operations

After a `git pull`, run `cli/ecko update` to re-stage the daemon payload from the checkout;
restarting alone keeps the old payload running. Start, stop, restart, status, logs, mute vs
daemon disable, and repo-move recovery are covered in
[`operations.md`](operations.md#mute-vs-daemon-disable).

## Development

For local development without disturbing the production service, use `docs/development.md`.
