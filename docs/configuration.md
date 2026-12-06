# Configuration

Ecko's persistent configuration is JSON at:

    ~/.config/ecko/config.json

The complete machine-readable schema is shared/config-schema.json. The file uses canonical
Ecko key names as JSON properties so the daemon, adapters, clone-independent payload, and
shell CLI share one unambiguous format:

    {
      "PORT": 3246,
      "ECKO_VOICE_PERSONA_NAME": "Ecko",
      "ECKO_VOICE_ID": "ecko",
      "ECKO_VOICE_ENABLED": true,
      "ECKO_VOICE_SUPPRESS_SUBAGENTS": true,
      "ECKO_VOICE_SUPPRESS_CHILD_TABS": true,
      "ECKO_VOICE_GREET_ON_START": true,
      "ECKO_AUTOMATION_ENV": "NO_MISTAKES_GATE",
      "ECKO_EDGETTS_TIMEOUT_MS": 15000,
      "ECKO_TTS_CACHE_MAX_BYTES": 20000000,
      "ECKO_AUDIO_LIFECYCLE_LOG": "~/Library/Logs/ecko/audio-lifecycle.jsonl"
    }

JSON was chosen because Ecko already treats core/voices.json and its JSON schema as
authoritative configuration, and because typed booleans and numbers avoid dotenv's
string-only ambiguity. Paths beginning with ~ are passed through to the existing path
handling; use an absolute path when a tool does not expand it.

The file is optional. Missing or invalid files leave the documented defaults in effect, and
Ecko logs a warning rather than failing startup. It is read from your home directory, never
from the daemon payload, so a plain reload picks up an edit, with no re-staging. Follow
[Restart](operations.md#restart).

(A `core/voices.json` edit is the case that also needs `cli/ecko update`; see
[`operations.md`](operations.md#which-config-changes-need-a-re-stage).)

## Where Ecko keeps things

| What | Where |
| --- | --- |
| Config | `~/.config/ecko/config.json`; voices and pronunciations in `core/voices.json` and `core/pronunciations.json` |
| Daemon | LaunchAgent `com.ecko`, listening on `localhost:3246` by default |
| Voice ask | coordinator on `localhost:32468` by default; temporary reply audio in `~/Library/Caches/ecko/converse/` |
| Logs | `~/Library/Logs/ecko.log`, plus the JSONL logs under `~/Library/Logs/ecko/` |
| State | `mute.json` and the output-mode file beside it in `~/Library/Application Support/ecko/` (`ECKO_MUTE_STATE_PATH`, `ECKO_MODE_STATE_PATH`, `ECKO_BANNER_STATE_PATH`, `ECKO_FEEDBACK_STATE_PATH`); playback signal in `~/.local/state/ecko/playback-state.json` |

Muting leaves the daemon running; disabling the daemon unloads `com.ecko`. See
[Mute vs daemon disable](operations.md#mute-vs-daemon-disable).

## Precedence and secrets

For a canonical setting, resolution is:

1. The matching property in config.json.
2. A live process value, honored for one release with a deprecation warning.
3. A matching value in a legacy dotenv file, also a one-release migration fallback.

Persistent configuration always wins. Move every non-secret Ecko setting into config.json;
third-party secrets are the only supported environment configuration. Resolution remains
read-only: Ecko never copies file values into process.env, preserving the import-purity
boundary between daemon and same-process adapter code.

**PORT is the one exception to layer 3.** It is read from config.json first and a deprecated
live PORT second, never from a dotenv file. `cli/ecko`, the lifecycle scripts, and health
probes use the same order in pure bash (`scripts/ecko-port.sh`). `scripts/install.sh` migrates
an existing dotenv PORT into config.json before it probes anything, so an upgrading user
keeps the configured port.

### ELEVENLABS_API_KEY: the one secret, and where it lives

ELEVENLABS_API_KEY is the only Ecko secret, and config.json **rejects** it - a config.json
containing it has that one key dropped (see [Invalid keys](#invalid-keys)).

Its permanent home is a dotenv file, normally `~/.config/ecko/.env`:

    mkdir -p ~/.config/ecko
    echo 'ELEVENLABS_API_KEY=sk_…' >> ~/.config/ecko/.env

That is not a migration leftover - it is the supported mechanism. The installed LaunchAgent
deliberately writes only HOME and PATH into `EnvironmentVariables` (`scripts/install.sh`
`write_plist`), so the daemon gets nothing from a login shell; a dotenv file is how the key
reaches it. **Do not delete `~/.config/ecko/.env` after migrating** - migration moves the
non-secret settings out of it and leaves the file, and the key, alone. The only alternative
is a real process environment value, which means launching the daemon yourself instead of
through the LaunchAgent.

The core/voices.json value "\${ELEVENLABS_API_KEY}" is only an indirection to that value.
Do not commit .env files or put API keys in config.json.

### Invalid keys

A key that fails validation (an unknown name, a typo, a compound value, or the secret above)
is **dropped on its own**; every other setting in the file still applies. The daemon logs
one warning naming each rejected key, and reports them in the
[`GET /health` configuration audit](http-api.md#get-health):

    curl -fsS http://localhost:3246/health | jq '.config'

Properties listed in [`RETIRED_CONFIG_KEYS`](../shared/ecko-env.ts) are ignored silently
and add no validation errors. `ecko doctor` scans the file and displays an informational
`! config` row naming them; that row does not fail the run. Ecko leaves these properties
in place, including during migration, so cleanup is manual. Unknown keys still warn.

A file that is not valid JSON, or not a JSON object, cannot be partially applied: the whole
file is skipped, `valid` reads false, and the built-in defaults are used.

PAI_DIR, PAI_SETTINGS_PATH, PI_SETTINGS_PATH, PI_CODING_AGENT_DIR, OMP_EXTENSIONS_DIR,
ECKO_MCP_CONFIG_PATH, and CLAUDE_PROJECT_DIR remain host-owned runtime context or registration
path selectors. They describe a host, not Ecko behavior, so they are not copied into this file.
ECKO_ENV_PATHS and ECKO_CONFIG_FILE are internal migration/test path selectors rather than
supported settings: the first prepends extra legacy dotenv locations, and the second retargets
config.json so an isolated test or development instance can redirect both reader and writer.
ECKO_CONVERSE_MAIN is likewise test/development subprocess injection. Test-only ECKO_E2E_PORT,
ECKO_E2E_CONVERSE_PORT, ECKO_SKIP_WORKSPACE_LINK, TEST_QUESTION, and TRANSCRIPT remain harness
plumbing. HOME, PATH, XDG_CACHE_HOME, XDG_STATE_HOME, terminal identity variables, and host
session variables remain standard process context. None of these exceptions configures Ecko's
user-facing behavior.

## Schema reference

All properties are optional. Numeric values accept JSON numbers or strings and are bounded
at runtime; invalid values use the defaults below.

| Group | Properties | Defaults / notes |
| --- | --- | --- |
| Server | PORT, VOICES_PATH, PRONUNCIATIONS_PATH, ECKO_SAY_BIN, ECKO_OSASCRIPT_BIN, ECKO_AFPLAY_BIN | 3246; the two JSON files next to core/server.ts; /usr/bin/say; /usr/bin/osascript; /usr/bin/afplay |
| Developer tools | ECKO_PYTHON3_PATH | Python interpreter used by scripts/preview-voices.ts; /opt/homebrew/bin/python3 |
| Identity | ECKO_VOICE_PERSONA_NAME, ECKO_VOICE_ID, ECKO_VOICE_TITLE, ECKO_PREFERRED_NAME | [Voice precedence and the global fallback](voices.md#which-voice-a-harness-speaks); adapter defaults apply when unset. ECKO_PREFERRED_NAME is the human name for needs-input announces and stays unset unless you set it |
| Voice policy | ECKO_VOICE_ENABLED, ECKO_VOICE_GREET_ON_START, ECKO_VOICE_SPEAK_COMPLETIONS, ECKO_VOICE_SUPPRESS, ECKO_VOICE_SUPPRESS_SUBAGENTS, ECKO_VOICE_SUPPRESS_CHILD_TABS, ECKO_AUTOMATION_ENV, ECKO_TERMINAL_NOTIFICATIONS, ECKO_DEFAULT_TITLE | Voice and genuine harness startup lines are enabled by default; subagent voice is suppressed by default; automation silence defaults to NO_MISTAKES_GATE; terminal notifications default off; title defaults to Voice Notification |
| Edge TTS | ECKO_EDGETTS_TIMEOUT_MS, ECKO_EDGETTS_TIMEOUT_MAX_MS, ECKO_EDGETTS_TIMEOUT_PER_CHAR_MS, ECKO_EDGETTS_HEALTH_TIMEOUT_MS, ECKO_EDGETTS_SYNTH_RETRIES, ECKO_EDGETTS_SYNTH_BACKOFF_MS, ECKO_CIRCUIT_BREAKER_THRESHOLD | 15000, 60000, 20, 3000, 1, 250, 2; floors are in reliability.md |
| Queue | ECKO_PLAY_QUEUE_MAX_DEPTH, ECKO_PLAY_QUEUE_AGE_CAP_MS, ECKO_PLAY_QUEUE_PLAYER_TIMEOUT_MS, ECKO_AUDIO_PROCESS_TIMEOUT_MS, ECKO_NOTIFICATION_PROCESS_TIMEOUT_MS | 20, 300000, 120000, 60000, 10000 |
| Cache | ECKO_TTS_CACHE_DIR, ECKO_TTS_CACHE_MAX_BYTES, ECKO_TTS_CACHE_MAX_TEXT_CHARS, ECKO_AUDIO_CACHE_DIR | User-owned Ecko cache directories; 20 MB and 80 characters for TTS cache limits |
| Notification sounds | ECKO_SOUND_REQUEST, ECKO_SOUND_DONE, ECKO_SOUND_GENERIC | Audio files for the request, done, and generic sounds; unset uses Ecko's bundled sounds in core/sounds/. A file that fails to play falls back to a macOS system sound |
| State and logs | ECKO_MUTE_STATE_PATH, ECKO_MODE_STATE_PATH, ECKO_BANNER_STATE_PATH, ECKO_FEEDBACK_STATE_PATH, ECKO_CAPTURE_STATE_PATH, ECKO_PLAYBACK_STATE_PATH, ECKO_AUDIO_LIFECYCLE_LOG, ECKO_AUDIO_LIFECYCLE_LOG_MAX_BYTES, ECKO_RESOLUTION_LOG, ECKO_RESOLUTION_LOG_MAX_BYTES, ECKO_VOICE_EVENTS_LOG | Existing platform-specific paths (the mode, banner, and feedback files sit beside mute.json); playback signal defaults to ~/.local/state/ecko/playback-state.json; log caps default to 1 MB |
| Adapter endpoint | ECKO_DAEMON_URL, ECKO_NOTIFY_URL | Adapter-side endpoint settings; otherwise adapters use <http://localhost:3246> |
| Reserved | ECKO_VOICE_SURFACES | Schema-reserved; current runtime code does not read it |
| Voice ask (coordinator) | ECKO_CONVERSE_PORT, ECKO_CONVERSE_URL, ECKO_CONVERSE_BOOKING_LOCK, ECKO_CONVERSE_LEASE_MS, ECKO_CONVERSE_LOG_PATH | 32468 (core keeps 3246), <http://localhost:32468>, ~/.local/state/ecko/converse/booking.lock, capture + transcription budget plus slack (120000 at the shipped defaults), ~/Library/Logs/ecko-converse.log |
| Voice ask (capture, read in the calling host) | ECKO_CONVERSE_CAPTURE_DIR, ECKO_CONVERSE_MAX_CAPTURE_MS, ECKO_CONVERSE_SILENCE_MODE, ECKO_CONVERSE_SILENCE_MS, ECKO_CONVERSE_STOP_FILE, ECKO_CONVERSE_TRANSCRIBE_TIMEOUT_MS, ECKO_CONVERSE_LOCALE, ECKO_CONVERSE_STT_TIER, ECKO_CONVERSE_REC_BIN, ECKO_CONVERSE_SOX_BIN, ECKO_CONVERSE_YAP_BIN, ECKO_CONVERSE_WHISPER_BIN, ECKO_CONVERSE_WHISPER_MODEL | ~/Library/Caches/ecko/converse, 30000, standard (1500ms; today's timeout), 1500 when the numeric override is set, ~/.local/state/ecko/converse/stop, 60000, en-US, auto (yap then whisper), binaries resolved on PATH, no default model |

Settings whose behavior is not obvious from the name:

- **ECKO_SAY_BIN** points the macOS `say` fallback provider at a different executable. It is
  the last rung of the provider chain, so this is the knob for wrapping it (a logging shim, a
  routed audio device, or a no-op for a run that must stay silent). Unset means `/usr/bin/say`.

- **ECKO_OSASCRIPT_BIN** points the legacy macOS notification banner at a different executable,
  called with `-e <AppleScript>`. The smoke and e2e scripts and `bun test` point it at a no-op
  so isolated test daemons never show a banner. Unset means `/usr/bin/osascript`.

- **ECKO_AFPLAY_BIN** points macOS playback (synthesized speech clips and notification sounds) at a
  different executable, called with `-v <volume> <file>`. The smoke and e2e scripts point it at a
  no-op or a recorder so test daemons play nothing aloud. Unset means `/usr/bin/afplay`.

- **ECKO_TERMINAL_NOTIFICATIONS** (default `false`) shows each notification through the
  agent's terminal (Ghostty, WezTerm, Kitty, iTerm2) instead of the daemon's macOS banner.
  One or the other, never both. Leave it off unless your terminal actually shows its
  notifications: a terminal that accepts the bytes and shows nothing means no notification.
  Details: [native terminal visual delivery](http-api.md#native-terminal-visual-delivery).
- **ECKO_AUTOMATION_ENV** is a comma-separated string of environment variable names. If any
  listed variable has a non-whitespace value in the agent process, adapters skip their
  notifications, including startup greetings, completion lines, and needs-input announcements.
  No speech, notification sound, or native or macOS banner is delivered for those notifications.
  Names are trimmed and blank entries ignored. Unset means `NO_MISTAKES_GATE`. Example:
  `"CI_GATE, NO_MISTAKES_GATE"`. `""` disables the check, so a marker that is still set does
  not silence Ecko. No-mistakes stamps `NO_MISTAKES_GATE=1` on its agent children; this is an
  undocumented diagnostic marker and can be renamed or removed upstream. This policy does
  not silence a plain `claude -p` session that lacks a marker. It is adapter-side: direct
  HTTP callers and opt-in `ecko_ask` are unaffected. Resolution is the usual config.json
  precedence. Ecko never writes this key into `process.env`.
  Empryo passes hooks only a safe subset of its environment, so a marker reaches Ecko's Empryo
  hook only when Empryo starts with that name in `EMPRYO_HOOK_ENV`, for example
  `EMPRYO_HOOK_ENV="NO_MISTAKES_GATE"`.

- **ECKO_VOICE_SUPPRESS_CHILD_TABS** keeps tabs that Empryo's agent opened for itself silent.
  Unset or `true` means child tabs never speak; `false` lets them speak like any other tab.
  Tabs you open yourself always speak. Only the Empryo adapter reads it.

- **ECKO_PREFERRED_NAME** is the human name adapters put at the front of a
  needs-input / approval / attention line (`Ed, …`). Unset or blank stays nameless. Ecko
  never guesses a name.

- **ECKO_CONVERSE_STT_TIER** pins the transcriber to `yap` or `whisper`. When it is set, a
  missing binary reports itself rather than falling through to the other rung, so nobody is
  transcribed through a tier they did not choose. `whisper` also needs
  **ECKO_CONVERSE_WHISPER_MODEL**, since whisper.cpp ships no model. Full pipeline and the v1
  limits: [converse.md](converse.md).

- **ECKO_CONVERSE_TRANSCRIBE_TIMEOUT_MS** caps the transcription step the way
  ECKO_CONVERSE_MAX_CAPTURE_MS caps the recorder. A turn holds the capture state until it
  finishes and core skips every voice line while that state is non-idle, so an unbounded
  transcriber would mute Ecko silently. Raise it only if a large whisper model on a slow
  machine genuinely needs longer; the turn's lease is derived from it.

- **ECKO_CONVERSE_SILENCE_MODE** is the VoiceLayer-named end-of-utterance window for `ecko_ask`:
  `quick` (0.5s), `standard` (1.5s, default, today's timeout), `thoughtful` (2.5s). Implemented
  as sox trailing silence, not Silero/onnx. `ecko_ask` may pass `silence_mode` per call.
  **ECKO_CONVERSE_SILENCE_MS** still overrides the numeric window when set.

- **ECKO_CONVERSE_STOP_FILE** is the stop token for an in-flight recording. Touch it, or POST
  `/turn/:id/stop` on the coordinator, to SIGTERM the recorder and still transcribe. Default
  `~/.local/state/ecko/converse/stop`. This is not a mute scope and not a tool-call cancel.

- **PORT** must be canonical decimal, from 1 to 65535 - `3246` or `"3246"`. Digits only: no
  sign, no leading zero, no whitespace inside the quotes. Anything else is dropped as an
  invalid key (see [Invalid keys](#invalid-keys)) and Ecko uses 3246. That covers other
  numeric spellings (`"0x0C9E"`, `"1e4"`, `"03246"`) and padded ones (`" 3246 "`), because
  the daemon and the pure-bash CLI resolve those to different ports, which would leave the
  daemon listening somewhere every CLI surface reports as down. `0` means an ephemeral bind,
  which no CLI can address, so only the test harness injects it as a live process value.
  Installing normalizes a padded dotenv PORT; any other spelling the grammar rejects
  is reported by name and left unmigrated rather than written and then dropped at startup.
- **ECKO_CAPTURE_STATE_PATH** points at the capture tool's published cross-process state file
  (default `~/.local/state/voicelayer/recording-state.json`; that tool hardcodes
  `~/.local/state` and consults no XDG variable). While it reports `recording`/`transcribing`
  from a live pid, voice lines are skipped at speak time (`held-for-capture` disposition;
  the banner is unaffected). A missing or corrupt file reads as idle, and an **empty string
  disables the guard entirely**.
- **ECKO_PLAYBACK_STATE_PATH** is the playback signal Ecko writes for other processes
  (default `~/.local/state/ecko/playback-state.json`). The default hardcodes
  `~/.local/state` and does not consult `XDG_STATE_HOME`, so an external reader
  can poll one stable path. The file is
  `{ "state": "idle" | "speaking", "queue_depth": <n>, "pid": <daemon pid>, "updated_at": "<ISO>" }`.
  `queue_depth` is the queued-not-in-flight count, the same number `GET /health`
  reports as `play_queue.depth`. Ecko writes `speaking` when a queued job starts
  and `idle` when it settles, and refreshes `queue_depth` on enqueue and drop.
  A missing, corrupt, or wrong-shaped file reads as idle. A dead `pid` reads as
  idle, so a crashed daemon cannot look like it is still speaking. An **empty
  string disables writes entirely**.
- **ECKO_DAEMON_URL** is adapter-side and sets `POST /notify`, `POST /notify/personality` and
  `GET /voices` at once - and wins over `ECKO_NOTIFY_URL` for all of them - so pointing a host
  at a second instance can never split notify from the read endpoints
  (`shared/daemon-endpoints.ts`).
- **ECKO_PLAY_QUEUE_AGE_CAP_MS** sits comfortably above one line's worst-case occupancy
  (synth retries plus playback can approach ~2 min), so an ordinary slow line cannot
  mass-drop the backlog. Floors for every reliability knob:
  [`reliability.md`](reliability.md).

Voice provider mappings remain in core/voices.json, and pronunciation rules remain in
core/pronunciations.json. The configuration file controls the daemon and host-neutral
tuning around those files; it does not duplicate their provider schema. Their own reference
(the key tables, provider blocks, the ElevenLabs apiKey caveat, and the parse-error
fallback) lives in [`voices.md`](voices.md#reference-corevoicesjson).

## Upgrading from Echo

Echo is now called Ecko. Rerun the installer (`cli/ecko install` or `cli/ecko update`) once and
your setup carries over:

- **Settings.** `~/.config/echo/` is copied to `~/.config/ecko/`; the old folder is kept. Until it
  is copied, Ecko reads the old folder when the new one is missing.
- **Keys.** `ECHO_*` keys in config.json and the environment still work for one release as
  deprecated aliases of the matching `ECKO_*` key. Ecko warns once and lists them under `config`
  in `GET /health`. Rename them to `ECKO_*` before the next release.
- **Service.** The installer unloads the old `com.echo` and `com.echo.menu` LaunchAgents,
  quarantines their plists, and installs `com.ecko` and `com.ecko.menu`. The staged payload moves
  to `~/Library/Application Support/ecko/`, and the old menu bar app is removed.
- **Commands.** `cli/echo` still works for one release: it warns and runs `cli/ecko`. Host
  commands are now `/ecko-mute`, `/ecko-mode`, `/ecko-voice`, and the `ecko_ask` tool; the
  installer prunes the old `echo-*` registrations.
- **Logs** start fresh at `~/Library/Logs/ecko.log` and `~/Library/Logs/ecko/`.

## Migrating from ~/.config/ecko/.env

An upgrade does not silently discard existing settings. For one release Ecko still reads the
old dotenv locations as the lowest-priority layer and warns for every non-secret key it finds:

    paths in ECKO_ENV_PATHS (read, but never migrated; see below)
    ~/.config/ecko/.env
    ~/.config/voicesystem/.env
    ~/.env

**The installer migrates for you.** `scripts/install.sh` (and `cli/ecko install` /
`cli/ecko update`) runs `scripts/migrate-config.ts` before anything else, which copies every
canonical Ecko setting out of `~/.config/ecko/.env` and `~/.config/voicesystem/.env` into
config.json and prints exactly which keys it moved. It is:

- **Non-destructive.** A key already in config.json is never overwritten, and the dotenv file
  is never edited or deleted. A `.bak` of the previous config.json is written on every change.
- **Idempotent.** A second run finds nothing to move and prints nothing.
- **Narrow.** Only canonical schema keys move. `ELEVENLABS_API_KEY` stays put (and the report
  says so), the retired aliases below are ignored, and host-owned variables are left alone.
- **Limited to Ecko's own dotenv locations.** `~/.env` and `ECKO_ENV_PATHS` are never drained:
  `~/.env` is a shared user dotfile, not Ecko's to rewrite. Move every non-secret Ecko key there
  into config.json before the one-release fallback is removed. PORT is not read from those files.

After migration, delete migrated non-secret lines from `~/.config/ecko/.env`, but keep the file
whenever it holds `ELEVENLABS_API_KEY`.

### Deprecated environment configuration

Every canonical Ecko key in the schema is now a config.json property, not a supported
environment setting. A process or dotenv value remains a one-release compatibility fallback,
logs a warning naming the keys, and never overrides config.json. The warning fires once per
process (the daemon and long-lived hosts resolve configuration once and cache it; restart
them to pick up config.json edits) and names the canonical config.json key for each legacy
alias. `ATLAS_VOICE_*` process values
share that warning path and fall back only when the canonical config property is unset.
`VOICESYSTEM_*` is already retired and ignored rather than migrated. The preview tool's
legacy `PYTHON3_PATH` follows the same one-release warning fallback and maps to
`ECKO_PYTHON3_PATH` in config.json.

`ATLAS_VOICE_*` to canonical:

| Old name | New canonical |
| --- | --- |
| `ATLAS_VOICE_NOTIFY_URL` | `ECKO_NOTIFY_URL` |
| `ATLAS_VOICE_ID` | `ECKO_VOICE_ID` |
| `ATLAS_VOICE_TITLE` | `ECKO_VOICE_TITLE` |
| `ATLAS_VOICE_PERSONA_NAME` | `ECKO_VOICE_PERSONA_NAME` |
| `ATLAS_VOICE_ENABLED` | `ECKO_VOICE_ENABLED` |
| `ATLAS_VOICE_GREET_ON_START` | `ECKO_VOICE_GREET_ON_START` |
| `ATLAS_VOICE_SPEAK_COMPLETIONS` | `ECKO_VOICE_SPEAK_COMPLETIONS` |
| `ATLAS_VOICE_SUPPRESS` | `ECKO_VOICE_SUPPRESS` |
| `ATLAS_VOICE_SUPPRESS_SUBAGENTS` | `ECKO_VOICE_SUPPRESS_SUBAGENTS` |

Every `VOICESYSTEM_*` name maps to the `ECKO_*` name with the prefix swapped
(`VOICESYSTEM_DEFAULT_TITLE` → `ECKO_DEFAULT_TITLE`, and so on), with two convergences:
`VOICESYSTEM_NOTIFY_URL` → `ECKO_NOTIFY_URL` and `VOICESYSTEM_VOICE_ID` → `ECKO_VOICE_ID`.

To find both families across your own config:

```bash
rg -l 'ATLAS_VOICE_|VOICESYSTEM_' ~/.zshrc ~/.bashrc ~/.config/ecko/.env 2>/dev/null
```

Rewrite each match to its canonical name, put it in config.json, and
[restart the daemon](operations.md#restart).

> Filesystem default paths also moved (`…/atlas-voicesystem/…` → `…/ecko/…`) and the
> LaunchAgent label changed (`com.atlas.voicesystem` → `com.ecko`). A reinstall
> (`bash scripts/install.sh`) migrates the running service automatically - see the
> [CHANGELOG](../CHANGELOG.md).

## Port and CLI

The default daemon port is 3246 (E=3, C=2, H=4, O=6 on a phone keypad). The daemon,
cli/ecko, lifecycle scripts, adapters, smoke checks, and docs all use that default. Put a
persistent override in config.json. Test harnesses may inject PORT for isolated instances;
that compatibility path warns and cannot override config.json.

The daemon and shell surfaces read config.json first, then the deprecated test/process fallback,
with the same bounds. That keeps `cli/ecko doctor`, `status`, `mute`, and the installer's health
probe talking to the port the daemon actually bound. A rejected value falls back to 3246.

    curl -fsS http://localhost:3246/health
    curl -fsS -X POST http://localhost:3246/notify \
      -H 'Content-Type: application/json' \
      -d '{"message":"Ecko online","voice_enabled":false}'
