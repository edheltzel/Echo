# HTTP API

The universal core (`core/server.ts`) listens on `localhost:3246` by default (`PORT` in config.json) and
exposes the notification API plus the voice ask's opt-in playback-status and capture-reservation
routes. See [`../ARCHITECTURE.md`](../ARCHITECTURE.md) for where this sits
in the request flow, [`../SECURITY.md`](../SECURITY.md) for the trust boundary, and
[`configuration.md`](configuration.md) for the config the server reads at startup.

**Rate limit:** 10 requests per 60s per client; exceeding it returns
`429 {"status":"error","message":"Rate limit exceeded"}`. The bucket key is the
`X-Forwarded-For` header when the caller sets one, otherwise `localhost`, so
every local caller that does not set that header shares one bucket. Carve-outs:

- `GET /health` from a loopback peer is not limited. It is a read-only diagnostic
  (`cli/ecko status`, `doctor`, `mute status`, `mode status`, install, converse)
  and must not spend the notification budget. All other `GET /health` requests have
  their own bucket at the same 10/60s, so they still cannot spend `/notify`. The
  exemption uses the socket address, not `X-Forwarded-For`. `GET /health` runs
  provider health checks, so the exemption is loopback-only.
- `POST /mute`, `/mode`, `/banner`, and `/feedback` from a loopback peer are not limited at
  all, so a notification flood or a burst of toggles from the dashboard, menu bar, and CLI can
  never lock you out of muting (#83). Like `/health`, the exemption uses the socket address;
  other peers get their own 10/60s bucket per endpoint.
- `GET /`, `/dashboard`, `/dashboard/config`, and `GET /events` are loopback-only and not limited.
- `POST /replay` - operator re-hear during a flood; abusive `n` is rejected in the handler.
- `GET /voices` - adapters read it once per turn immediately before that turn's `/notify`.
  On the shared bucket that would halve every host's notification budget and let the read
  starve the write it precedes.
- `GET /notify/<request_id>/completion` - a converse turn spends up to five of these polls,
  which would otherwise eat the notification budget they are waiting on.
- `POST /notify/capture-reservations/<reservation_id>/{grant,release}` - one of each per turn,
  and a release that gets rate-limited away leaves the reservation held and every later voice
  line silently held for capture, so the control pair never shares the polling bucket.

`POST /notify/personality` is **not** carved out: it produces speech, so it belongs on the
notification bucket the flood guard exists for.

## `POST /notify`

Primary host-neutral endpoint. Body (every field optional):

```json
{
  "title": "Voice Notification",
  "message": "Task complete",
  "voice_enabled": true,
  "voice_id": "kai",
  "voice_settings": {
    "stability": 0.5,
    "similarity_boost": 0.75,
    "style": 0.0,
    "speed": 1.0,
    "use_speaker_boost": true
  },
  "session_id": "host-session-id",
  "source": "pi",
  "speak_mode": "announce",
  "visual_delivery": "native",
  "capture_reservation": {
    "reservation_id": "t-client-known-token",
    "owner_pid": 12345,
    "lease_ms": 120000
  }
}
```

| Field | Default | Notes |
| --- | --- | --- |
| `title` | `Voice Notification` (`ECKO_DEFAULT_TITLE`) | macOS notification title |
| `message` | `"Task completed"` | The spoken/displayed text |
| `voice_enabled` | `true` | `false` = silent (notification only, no TTS, **no resolution-log event**) |
| `voice_id` | - (identity voice) | Short persona **name key** (e.g. `"themis"`), not a raw provider voice id - resolution order and traps in [`voices.md`](voices.md). `voice_name` is accepted as an alias; `voice_id` wins when both are present |
| `voice_settings` | - | Pass-through override, see below |
| `session_id`, `source` | - | Echoed into the daemon log for correlation |
| `speak_mode` | - (today's density) | Optional notify density borrowed from VoiceLayer's speak names, not a fifth TTS taxonomy. `announce` (short ping, speed ×1.10), `brief` (longer explanation, ×0.90), `consult` (checkpoint/question, ×1.05), `think` (banner only, no TTS). Omitted keeps the resolved persona speed. Invalid is `400`. Adapters fill a mode when they shape a notify; they never infer `think` (silence is already `voice_enabled: false`). Converse stays out of this field. Needs-input announcements also use ordinary `/notify`; supported hosts and behavior: [`what-ecko-does.md`](what-ecko-does.md#when-an-agent-needs-you). |
| `slot` | `generic` | Which notification sound this line earns when Ecko plays sounds instead of speech: `request` (an agent needs a response, approval, or attention), `done` (an agent finished its turn), or `generic` (everything else). Adapters set it; omitted means `generic`. Invalid is `400`. In speech mode it changes nothing. See [`POST /mode`](#post-mode) |
| `visual_delivery` | - | Only the exact value `"native"` is recognized. An adapter sets it after Herdr's `notification.show` replies `shown: true`, or after an OSC write when terminal notifications are opted in (`ECKO_TERMINAL_NOTIFICATIONS`); the daemon then skips its own macOS banner for that request. Any other value, or omitting the field, keeps the legacy banner - raw HTTP callers are unaffected |
| `capture_reservation` | - | Optional converse-only reservation: client-known `reservation_id`, positive `owner_pid`, and positive `lease_ms` (at most 300000, five minutes - a completed reservation holds every later voice line, so the daemon rejects a lease that could silence it indefinitely). It opts this request into exact completion tracking and holds the play queue for the capture owner after playback completes. Ordinary callers should omit it |

### Native terminal visual delivery

For notifications allowed by the [automation policy](configuration.md#schema-reference),
host adapters attempt visual delivery before they POST to `/notify`, in this order:

1. Herdr's `notification.show` route, when the adapter has a documented Herdr session or
   socket context and Herdr returns `shown: true`.
2. The adapter's explicitly owned controlling TTY, using the terminal protocol selected from
   its environment. Only when `ECKO_TERMINAL_NOTIFICATIONS` is true in config.json (default
   false); otherwise no bytes are written (`reason: "terminal-notifications-off"`).
3. The normal `/notify` request without `visual_delivery: "native"`; the daemon then uses its
   macOS `osascript` notification as the final visual fallback.

Herdr is one socket call: method `notification.show`, params `{title, body, sound: "none"}` (no `position`). Installed protocol 22 (`herdr api schema --json`, schema_version 1) defines `NotificationShowParams` as required `title` plus optional `body`, `position`, and `sound` (`none`, `done`, `request`). The success result is `{type: "notification_show", shown, reason}`. `NotificationShowReason` is `shown`, `disabled`, `rate_limited`, `no_foreground_client`, or `busy`. No pane, workspace, tab, or click field exists.

`tryHerdr` (`shared/terminal-notify.ts`) maps that result as follows. `shown: true` is native success (`route: "herdr"`) and stops the chain. Any other result is `unavailable`, with `reason` set to Herdr's reason string, or `"not-shown"` when the reason is missing. A socket or parse error is `failed` with the error message. No Herdr session or socket context never calls Herdr (`reason: "no-herdr-context"`). Unavailable and failed both continue to the terminal route. An opted-in terminal `shown` replaces the Herdr result. A terminal `failed` is returned alone (the Herdr reason is dropped). If the terminal route is also unavailable, the reason is `"<herdr reason>; <terminal reason>"` and the daemon still shows the AppleScript banner.

Click-to-focus is not available on this route. `notification.show` cannot name a target, and Ecko does not focus panes itself. Herdr's `keys.open_notification_target` only focuses a target Herdr already attached; Ecko cannot set it.

The native marker is an exact success contract. It is added after Herdr reports
`status: "shown"`, or after an opted-in terminal write; the daemon then suppresses its
own AppleScript banner, so each notification appears once. With terminal notifications
off (the default), the daemon banner is the one surface, and its outcome is recorded in
`/health` `visual`. Opting in trades that record for the terminal's own notification:
a terminal that accepts the bytes but shows nothing (for example, its notification
permission is off) means no notification, so turn it on only after checking your
terminal shows one. A failed, unavailable, unsupported, headless, or unproven route
preserves the daemon banner.

Supported terminal protocols and limits:

| Terminal | Route | Limit |
| --- | --- | --- |
| Ghostty | OSC 777 | Requires Ghostty terminal identity. |
| WezTerm | OSC 777 | Requires `TERM_PROGRAM_VERSION` as well as WezTerm identity. |
| Kitty | OSC 99 | Recognized route; with terminal notifications on, a successful write counts as `shown`, with no capability-query negotiation (verified live against Kitty 0.48.1). |
| iTerm2 | OSC 9 | Uses iTerm2 identity or `ITERM_SESSION_ID`; delivery is terminal-native but less structured than OSC 777/99. |
| Alacritty | Unsupported | Ecko deliberately refuses the route, even if another environment variable looks supported. |

Ecko never writes escape sequences to arbitrary `stdout` or `stderr`: adapters must provide an
explicit TTY writer, and a controlling TTY is opened only when it is actually a TTY. This keeps
hook protocols and piped/headless/SSH sessions free of terminal control bytes. When running
inside tmux, Ecko reads `allow-passthrough` and sends the tmux DCS envelope only for `on` or
`all`; it never changes the tmux setting. Verify it without changing state with:

```bash
tmux show-options -p -t "${TMUX_PANE:?}" -v allow-passthrough
```

SSH or headless runs normally have no safe local TTY and therefore use the fallback path. Native
delivery never focuses a pane or terminal: Kitty uses `a=-focus`, and the other protocols do
not send focus actions. To inspect an adapter-level result, inspect its `NotifyResult.visual`
value; it reports `shown` for a confirmed Herdr delivery or an opted-in terminal
write, plus `route` (`herdr` or `terminal`) and, for terminal delivery, the terminal name. The daemon's `/health`, `~/Library/Logs/ecko.log`, and the audio lifecycle and
voice-resolution logs remain the authoritative service diagnostics.

A macOS notification from **Script Editor** is the daemon's banner. Each notification
shows once: the daemon banner by default, Herdr when it confirms `shown: true`, or the
terminal when `ECKO_TERMINAL_NOTIFICATIONS` is on. If Herdr's UI then fails to render the
toast, that is a host-display boundary, not duplicate Ecko delivery.
For focused WezTerm diagnostics, `notification_handling="AlwaysShow"` can be supplied as a
temporary command-line override. Do not change the user's global WezTerm configuration merely
to make an acceptance screenshot pass.

Validation: `title` and `message` are each rejected with `400` when over **500 characters**,
then sanitized for speech - shell metacharacters (`` ;&|><`$\ ``) stripped, markdown
(bold/italic/inline code/headers) unwrapped, `<script` and `../` removed. A message that is
empty after sanitization, or that holds nothing but `[markers]`, is a `400`. A body that is not
a JSON object (malformed JSON, or `null`) is a `400`. Square-bracketed `[markers]` are
stripped from the spoken text.

**Emotional markers:** a `[<emoji> <name>]` marker anywhere in `message` (e.g. `[🎯 focused]`,
`[🚨 urgent]`) selects a preset that overrides `stability`/`similarity_boost` after voice
resolution. The emoji and name must agree with the server's preset table
(`EMOTIONAL_PRESETS` in `core/server.ts`; count surfaced in `/health`). Audible only on
ElevenLabs - edge-tts/kokoro consume just `speed`.

**`voice_settings` semantics:** any non-empty object switches settings to full
**pass-through** - it replaces the persona's stored settings entirely (missing fields are
filled from server defaults: stability 0.5, similarity 0.75, style 0.0, speed 1.0,
speaker-boost true), and the resolved persona mapping then contributes only the voice
name/id. `speed` is consumed by edge-tts/kokoro; the rest by ElevenLabs.

Response: `202 {"status":"accepted","message":"Notification queued","request_id":"req-…"}`.
Errors: `400 {"status":"error","message":"Invalid …","request_id":…}` for validation
failures (rejected **before** the line is queued), `500` otherwise.

### Converse playback status (opt-in)

When `capture_reservation` is present, poll
`GET /notify/<request_id>/completion` until `state` is `completed` or `failed`. A completed
response includes the caller's `capture_reservation_id`; while it is held, unrelated voice lines
are accepted but held from playback. Before opening the microphone, start its protected lease at
the actual capture grant with
`POST /notify/capture-reservations/<reservation_id>/grant`. Release it with
`POST /notify/capture-reservations/<reservation_id>/release` after capture/transcription or on
any pre-grant failure. Release is idempotent and can arrive before `/notify` acceptance, so a
lost `/notify` response cannot make the reservation unnameable. Release accepts **only** the
caller-generated `reservation_id`, never a core `request_id`: request ids come off a
predictable counter, and a release keyed on one would let any local process drop a live
microphone interlock by guessing. These routes are additive and do not change the
receipt-based `/notify` response for existing callers.

**`202` on receipt (Phase 2 serialization).** `/notify` acks as soon as the request is
validated; the macOS **banner fires immediately at accept** (it is not audio and never
waits behind playback) unless the request carries the exact `visual_delivery: "native"`
marker, in which case an adapter already delivered the visual notification through a
native terminal route and the macOS banner is skipped. Synthesis and playback of
**voice lines only** run
asynchronously from a **global serial play queue** - one voice at a time across all
sessions and hosts, a new line never starts while another plays, and the in-flight line is
never interrupted. A `voice_enabled: false` request is banner-only: it never enters the
queue and can never delay or supersede a queued voice line. Queued voice lines coalesce
newest-per-session (an older *queued* line from the same `session_id` is replaced and
recorded `superseded` - its banner already showed) and age out (`dropped-stale`) past
`ECKO_PLAY_QUEUE_AGE_CAP_MS`; a hung player is bounded by the queue's watchdog
(`ECKO_PLAY_QUEUE_PLAYER_TIMEOUT_MS`). Knobs in [`configuration.md`](configuration.md).

*Compatibility note (pre-Phase-2 callers):* the response stays 2xx, so `response.ok`
remains `true` and callers that treat any 2xx as success - including the shipped adapters,
which only log the status - are unaffected. The semantics shift from "delivered" to
"accepted": a `202` no longer means the line was spoken. True playback outcome now lives in
the audio-lifecycle log (`~/.agents/Ecko/audio-lifecycle.jsonl`), where each request's row
records a `disposition` - `played` (reached the player; carries the measured play window
unless muted), `played-sound` (the line's notification sound played instead of speech; see
[`POST /mode`](#post-mode)), `superseded`, `dropped-stale` (waited past the age cap at dequeue, or
evicted by the depth cap at enqueue - `disposition_reason` says which), or
`held-for-capture` (skipped at speak time because an external mic capture was live - see
`ECKO_CAPTURE_STATE_PATH` in [`configuration.md`](configuration.md); the banner still
showed). Voice-disabled lines are not logged (the lifecycle log records spoken lines only).

## `POST /notify/personality`

Compatibility endpoint for callers that only provide a `message`. Always voice-enabled,
default title, identity voice; same validation and response shape (success message
`"Personality notification queued"`). Lines feed the same global play queue and ack
`202` on receipt; a `session_id` here coalesces against `/notify` lines from the same
session (one queue, one key).

## Dashboard and the same-origin guard

`GET /` (and `/dashboard`) serves the local control page; `GET /dashboard/config` returns a
read-only view of `config.json` with secret-looking keys redacted. `.env` is never read. Both
answer loopback peers whose `Host` is `localhost:3246` or `127.0.0.1:3246` only (`403` otherwise, which blocks DNS rebinding). Open the page with `cli/ecko dashboard`.

`POST /mute`, `/mode`, `/banner`, `/feedback`, and `/replay` reject a browser request whose `Origin` (or, without one,
`Referer`) is not `http://localhost:3246` or `http://127.0.0.1:3246` with `403`. Requests with
neither header (CLI, curl, host adapters) are unchanged. This is a guard, not authentication.

## `POST /mute`

Runtime mute (#83, FM-446). Scopes:

- `tts` — speech only. Notifications are accepted, logged, and voice-resolved; speech is suppressed across every provider, including macOS `say`. A line with a sound slot plays its notification sound instead; converse questions and replays stay silent.
- `mic` — capture / converse / `ecko_ask` booking only. TTS may still speak. The daemon does not open the microphone; this scope refuses the capture-reservation paths Ecko already owns.
- `all` — both. This is today's mute, and the default when `scope` is omitted.

Muted TTS lines are not held for later replay: they flow through the play queue as usual and are suppressed at speak time; the `/notify` contract is unchanged. Under `tts`, a line with a slot plays its notification sound instead of speaking (see [`POST /mode`](#post-mode)); `all` stays fully silent, and converse questions stay silent under either. The resolution drop-off log tags suppressed events `"muted": true`. `mute.muted` in the response and in `/health` remains the speaker flag (`true` for `tts` and `all`). A mic-only mute reports `muted: false` with `"scope": "mic"`.

An explicit JSON body sets state; an **empty body toggles `all`** (a one-keystroke hotkey needs no state knowledge). `{ "scope": "tts" }` without `muted` toggles that scope. The response is always the resulting state:

```json
{ "muted": true, "muted_until": "2026-07-03T23:30:00.000Z", "scope": "all" }
```

- `muted` (boolean, required in a non-empty body unless toggling by `scope` alone) - target state.
- `scope` (`tts` | `mic` | `all`, optional) - omitted = `all`. Legacy `{ "muted": true }` files without `scope` read as `all`.
- `duration_minutes` (positive number, optional) - timed mute; omitted = indefinite.
- `until` (ISO 8601 string, optional) - absolute end time, stored as `muted_until`. It must be in
  the future, must be a real calendar date (`2026-02-30T09:00` is rejected), and cannot be
  combined with `duration_minutes`; any of those mistakes returns `400` and changes nothing.
  The mute auto-expires **silently** at the deadline (lazy - voice simply resumes on the
  next notification). Invalid bodies return `400` and leave state untouched.
- A timed mute set over an indefinite one records it as `resume` (`tts` | `mic` | `all`) and
  returns to it at the deadline instead of unmuting, so a snooze never lifts a standing
  microphone or speaker mute. While it runs, a snooze whose scope differs from the standing
  mute holds both (`scope: all`). Sending the same `until` again with a narrower scope edits
  the running snooze and drops a standing scope it no longer covers (the dashboard and menu
  bar microphone switch). `resume` appears in the response and in `/health` `mute` only
  when set. An explicit `{"muted": false}` clears both.

State persists across daemon restarts, deadline included, in a user-owned state file - its
location and the `ECKO_MUTE_STATE_PATH` override are in [`configuration.md`](configuration.md).
A missing or corrupt state file means unmuted - never a crash.

Day-to-day mute usage - the `scripts/mute.sh` wrapper - lives in
[`operations.md`](operations.md#mute); snooze and the dashboard in
[`mute-dashboard.md`](mute-dashboard.md). This is runtime mute. It does not unload LaunchAgent
`com.ecko`. That is `bash scripts/stop.sh`
([Mute vs daemon disable](operations.md#mute-vs-daemon-disable)).

### Hotkey bindings

The empty-body toggle is designed for one-keystroke bindings (Raycast, Apple Shortcuts,
Stream Deck - anything that can run a command or make an HTTP request):

```bash
# Raycast Script Command / Stream Deck "System: Open" / any shell binding
curl -fsS -X POST http://localhost:3246/mute

# Explicit variants
curl -fsS -X POST http://localhost:3246/mute -H 'Content-Type: application/json' \
  -d '{"muted": true, "duration_minutes": 30}'   # mute for 30 minutes
curl -fsS -X POST http://localhost:3246/mute -H 'Content-Type: application/json' \
  -d '{"muted": false}'                           # unmute now
curl -fsS -X POST http://localhost:3246/mute -H 'Content-Type: application/json' \
  -d '{"muted": true, "scope": "tts"}'            # speaker only
curl -fsS -X POST http://localhost:3246/mute -H 'Content-Type: application/json' \
  -d '{"muted": true, "scope": "mic"}'            # capture/converse only
```

In Apple Shortcuts, use **Get Contents of URL** → Method `POST` → URL
`http://localhost:3246/mute` (leave the request body empty to toggle).

## `GET /events`

Live state for the dashboard and the menu bar app, as Server-Sent Events (`text/event-stream`). Loopback only, with a local `Host` header (the same rule as the dashboard), and exempt from rate limiting.

- On connect: `event: state` with the same JSON body as `GET /health`.
- After any change to mute, mode, banner or feedback, from any client, and when a timed mute expires: another `event: state`, within about 250 ms. A rejected write sends nothing.
- Every 15 s: a `: ping` comment to keep the connection open.

No event ids and no replay. A client that reconnects gets the current state on connect.

## `POST /feedback`

Audio feedback switch, same shape as `POST /banner`: body `{"enabled": true | false}`,
response `{"enabled": …}`, `400` for anything else. When on, speech mode plays the
notification's slot sound and then speaks it. It changes nothing in `sounds` (the sound is
already the whole notification) or `silent` mode, and never adds a sound to replays or
converse questions. Default off. `feedback.enabled` in `GET /health`; persisted in
`feedback.json` beside the mute state (`ECKO_FEEDBACK_STATE_PATH` overrides it).

## `POST /banner`

Global banner switch. Body `{"enabled": true | false}`; the response is `{"enabled": …}`.
Anything else is `400` and changes nothing. When off, accepted notifications are still
logged and still speak or play their sound by the output mode; only the daemon's macOS
banner is skipped, and `GET /health` `visual.outcome` reads `disabled`. Terminal toasts
that an adapter shows before posting are not affected. The current value is
`banner.enabled` in `GET /health`. It persists in `banner.json` beside the mute state
(`ECKO_BANNER_STATE_PATH` overrides it); a missing or malformed file means on. Same-origin
write guard and its own rate-limit bucket, like `/mode`.

```bash
curl -fsS -X POST http://localhost:3246/banner -H 'Content-Type: application/json' -d '{"enabled": false}'
```

## `POST /mode`

Global output mode. `speech` (the default) speaks notifications as before. `sounds` plays
each notification's slot sound and speaks nothing. `silent` makes no sound at all: the
notification is still accepted, logged, and shown as a banner or terminal toast, and the
audio-lifecycle row records provider `silent` with `muted: true`.
Body `{"mode": "speech" | "sounds" | "silent"}`;
the response is `{"mode": …}`. Anything else is `400` and leaves the mode unchanged. The
current mode is `mode` in `GET /health`.

The choice is made when a line reaches the front of the play queue, so a switch applies to
lines already waiting, and lines the queue coalesces or ages out never sound. Rules:

- `mute all` is silent in every mode. `mute tts` plays the sound in `speech` and `sounds`; `silent` stays silent.
- A capture in progress holds sounds the same way it holds speech.
- `voice_enabled: false` and `speak_mode: think` stay silent.
- Converse questions (`capture_reservation`) and `/replay` ignore the mode and keep the speech path, including its mute.
- A line that played as a sound, or was silenced by `silent`, is not added to the replay ring.

Sounds per slot: Ecko's bundled files under `core/sounds/`, overridden per slot by
`ECKO_SOUND_REQUEST`, `ECKO_SOUND_DONE`, and `ECKO_SOUND_GENERIC` in `config.json`. A file
that is missing or fails to play falls back to a macOS system sound (`Glass`, `Hero`,
`Pop`). The audio-lifecycle log records these plays as disposition `played-sound`.

The mode persists across daemon restarts in a state file beside the mute state
(`ECKO_MODE_STATE_PATH` overrides it). A missing or malformed file means `speech`.

```bash
curl -fsS -X POST http://localhost:3246/mode -H 'Content-Type: application/json' -d '{"mode": "sounds"}'
cli/ecko mode sounds   # same, from the terminal
```

For host commands, see [Sounds-only mode](operations.md#sounds-only-mode).

## `POST /replay`

Re-speak the last N notify lines that actually reached the speaker (FM-449). Default
`n` is **1**; the ring holds at most **10**. `n` outside `1..10`, a non-integer, or a
malformed body is `400`. An empty body is `n: 1`.

Response when something is queued: `202 {"status":"accepted","message":"Replay queued","replayed":N,"available":M,"n":…,"request_id":"req-…","request_ids":[…]}`.
When the ring is empty: `200 {"status":"ok","message":"Nothing to replay","replayed":0,"available":0,…}`.

Replay does not fire a banner, does not coalesce with live sessions, and does not
re-enter the ring. It re-enqueues through the same serial play queue, so a current TTS
mute still suppresses audio. Replay always speaks, even in sounds-only mode. The TTS cache
covers repeated synthesis; this ring is process-local and starts empty after a restart.

Muted, capture-held, dropped, voice-disabled, and sound-played lines are not stored — there
is nothing later to replay. Same product truth as `/mute`: muted lines are not held for later replay.

```bash
curl -fsS -X POST http://localhost:3246/replay
curl -fsS -X POST http://localhost:3246/replay -H 'Content-Type: application/json' \
  -d '{"n": 3}'
cli/ecko replay      # last line
cli/ecko replay 3    # last three, oldest first
```

## `GET /health`

Returns `status`, `port`, `activeProvider` (= `defaultProvider`), `fallbackOrder`, provider
status, `macos_fallback_voice`, pronunciation rule count, emotional preset count, live
`play_queue` (`{depth, in_flight_ms, stalled}` - backlog, how long the current line has
been playing (null when idle), and whether the consumer has outlived its own watchdog),
`banner` (`{enabled}` - see [`POST /banner`](#post-banner)),
`feedback` (`{enabled}` - see [`POST /feedback`](#post-feedback)),
`visual` (`{route, outcome, at}` | `null` - the most recent banner attempt;
`route` is `osascript` or `native`, `outcome` is `posted`, `failed`, `spawn-error`,
`skipped`, or `disabled` (banners are off); `posted` means `osascript` exited 0, not that Notification Center
displayed it; `skipped` means the request carried `visual_delivery: "native"` so the
daemon did not try; `null` until the first accepted notification), live
`circuit_breakers` state (per-provider `open`/`failures`, plus `threshold` and
`reset_after_ms`), the current mute state (`mute: {muted, muted_until, scope, resume?}` - `muted` is the speaker flag; `scope` is `tts` | `mic` | `all`; `resume` is the standing mute a snooze returns to), the output mode (`mode`: `speech` | `sounds` | `silent`), the capture
guard (`capture_guard: {path, state}` - the resolved recording-state file and its current
reading; `state` is `idle` unless an external mic capture is live), the last-N speak ring
(`replay: {available, capacity, default_n, max_n}`), and the configuration
audit below.

Playback is also published to a cross-process signal file (default
`~/.local/state/ecko/playback-state.json`, override `ECKO_PLAYBACK_STATE_PATH`; an empty string
disables writes): `{ "state": "idle" | "speaking", "queue_depth": <n>, "pid": <daemon pid>,
"updated_at": "<ISO>" }`. `queue_depth` matches `play_queue.depth`. Readers treat a missing or
malformed file, or a dead `pid`, as idle. See [`configuration.md`](configuration.md).

`config: {path, present, valid, ignored_keys, retired_keys, errors}` reports what
`~/.config/ecko/config.json` contributed at startup: where it was resolved from, whether it
existed, and - because a key that fails validation is dropped on its own rather than
discarding the file - exactly which keys were ignored and why. `valid: false` with a
non-empty `ignored_keys` is the machine-readable form of "your config partly applied", so a
typo is discoverable without reading `~/Library/Logs/ecko.log`. `retired_keys` lists
retired properties separately from `ignored_keys` and `errors`; `valid` is true when
`errors` is empty. Retirement and cleanup behavior:
[`Invalid keys`](configuration.md#invalid-keys).

```bash
curl -fsS http://localhost:3246/health | jq '.config'
```

Full key reference and the validation rules: [`configuration.md`](configuration.md).

Each provider entry carries an **egress audit** (`getProviderStatus` in `core/server.ts`):
`enabled`, `healthy`, and `wouldEgress` (true only when the provider is *both* enabled and
makes an outbound network request when used), plus `egressTarget` when `wouldEgress` is
true. This makes the gating guarantee auditable at a glance - a disabled provider always
reports `wouldEgress: false` and omits `egressTarget`. An unhealthy provider may also include
`health_diagnostic` (`phase`, `reason`, `elapsed_ms`, `timeout_ms`, `exit_code`, `stderr`,
`command`). For edge-tts, that health diagnostic is status-only: `/notify` does not skip Edge
just because the import probe is slow or failed. The kokoro entry adds its `endpoint`; the
elevenlabs entry adds `apiKeyConfigured` (reflects only the `voices.json` `apiKey`
indirection, not the bare-env fallback - see [`configuration.md`](configuration.md)). Detail
in [`providers-observability.md`](providers-observability.md).

## `GET /voices`

Read-only projection of the daemon's resolved voice config. This is how a caller asks
"which persona keys exist?" without reading `core/voices.json` off disk - a co-located
checkout is not part of the contract, and the daemon may be running from a different clone
or a different `VOICES_PATH` than the caller can see.

```json
{ "agents": ["architect", "engineer", "themis"], "default_provider": "edgetts" }
```

| Field | Notes |
| --- | --- |
| `agents` | Sorted persona **name keys** from `voices.json` - exactly the values `/notify` resolves as `voice_id`. Never a raw provider voice id |
| `default_provider` | Same value `/health` reports as `activeProvider` |

Unlike `/health`, this route probes no provider, so it is cheap enough to call per turn, and
it has its own rate-limit bucket (see above) so a per-turn read never spends the caller's
notification budget. Adapters cache the answer per process - the Claude Code Stop hook is a
fresh process each turn, so that is one GET per turn. When the daemon is down, the 2s read
timeout precedes the notify attempt, so a fully-unreachable daemon costs the hook ~7s rather
than ~5s before it gives up.
The Claude Code adapter uses it to validate a `🗣️ <Name>:` persona tag before sending the
key, so an unknown name falls back to the DA voice instead of degrading to the daemon
default (see [`voices.md`](voices.md)). Callers must fail closed: an unreachable daemon or
an unexpected body means "no known personas", never "assume it resolves".

Adapters resolve this URL through `shared/daemon-endpoints.ts` rather than hard-coding a
port, so pointing a host at a second instance is one config.json property (`ECKO_DAEMON_URL`) -
see [`configuration.md`](configuration.md).

## Unsupported paths

Unsupported POST paths return an explicit JSON `404` with a `supported_endpoints` list; the
universal core does not expose a host-named route. (See the invariants in
[`../AGENTS.md`](../AGENTS.md).)
