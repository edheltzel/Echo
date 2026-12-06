#!/bin/bash
# End-to-end adapter-boundary test against an ISOLATED daemon instance.
#
# Never touches the operator's running daemon. This script starts its own
# `core/server.ts` on its own port with every state path redirected into a
# scratch directory, asserts the instance it is about to talk to is the one it
# started, and kills only that PID. It refuses to run if anything is already
# listening on the chosen port - it will not attach to a daemon it does not own.
#
#   tests/e2e-adapters.sh              # silent (default; safe anywhere)
#   tests/e2e-adapters.sh --audible    # also speaks the test opener out loud
#   ECKO_E2E_PORT=8912 tests/e2e-adapters.sh
#
# What it proves: the daemon serves GET /voices, the Claude Code adapter reads
# persona keys over that contract (not off disk), and the Pi adapter loads and
# notifies with `@ecko/shared` resolved through its own package root.
set -euo pipefail

export ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Adapter hooks below inherit this shell. Inside a Herdr pane these would route
# their native visual delivery to the live Herdr server and pop a real notification.
unset HERDR_SOCKET_PATH HERDR_SESSION HERDR_CONFIG_PATH

# The production daemon's port. The test instance must never use it, and this
# script must never send anything there.
PRODUCTION_PORT=3246
PORT="${ECKO_E2E_PORT:-8899}"
AUDIBLE=0
[ "${1:-}" = "--audible" ] && AUDIBLE=1

# The one line every spoken test says, so anything audible is unmistakably a test.
TEST_OPENER="Ecko Test engaged. Beep, boop, bop."

if [ "$PORT" = "$PRODUCTION_PORT" ]; then
  echo "REFUSING: ECKO_E2E_PORT=$PORT is the production daemon port." >&2
  exit 1
fi

if curl -fsS --max-time 2 "http://localhost:${PORT}/health" >/dev/null 2>&1; then
  echo "REFUSING: something is already listening on :${PORT}." >&2
  echo "This test only ever talks to a daemon it started itself." >&2
  exit 1
fi

SCRATCH="$(mktemp -d)"
LOG="${SCRATCH}/daemon.log"
export ECKO_CONFIG_FILE="${SCRATCH}/config.json"

# Every piece of daemon state redirected into scratch, so the test instance can
# neither read nor rewrite the operator's real mute state, capture state, audio
# cache, lifecycle log, or voice config.
export ECKO_MUTE_STATE_PATH="${SCRATCH}/mute.json"
export ECKO_MODE_STATE_PATH="${SCRATCH}/mode.json"
export ECKO_BANNER_STATE_PATH="${SCRATCH}/banner.json"
export ECKO_FEEDBACK_STATE_PATH="${SCRATCH}/feedback.json"
export ECKO_CAPTURE_STATE_PATH="${SCRATCH}/recording-state.json"
export ECKO_PLAYBACK_STATE_PATH="${SCRATCH}/playback-state.json"
export ECKO_AUDIO_CACHE_DIR="${SCRATCH}/audio-cache"
export ECKO_AUDIO_LIFECYCLE_LOG="${SCRATCH}/audio-lifecycle.jsonl"
export ECKO_RESOLUTION_LOG="${SCRATCH}/voice-resolution.jsonl"
export ECKO_VOICE_EVENTS_LOG="${SCRATCH}/voice-events.jsonl"
export ECKO_TTS_CACHE_DIR="${SCRATCH}/tts-cache"
cp "${ROOT}/core/voices.json" "${SCRATCH}/voices.json"
export VOICES_PATH="${SCRATCH}/voices.json"
# The legacy macOS banner goes to a recorder, never /usr/bin/osascript, so the test
# daemon puts nothing on the operator's screen; a recorded line proves it.
BANNER_LOG="${SCRATCH}/banners.log"
printf '#!/bin/bash\necho banner >> "%s"\n' "$BANNER_LOG" >"${SCRATCH}/fake-osascript"
chmod +x "${SCRATCH}/fake-osascript"
AFPLAY_BIN="/usr/bin/true"
[ "$AUDIBLE" -eq 1 ] && AFPLAY_BIN="/usr/bin/afplay"

# Adapters address the daemon through this base, so both hosts under test point
# at the isolated instance rather than the default :3246. Exported canonical
# values are inline test-script plumbing; runtime configuration comes from this
# scratch file and cannot be overridden by the operator's config.
export ECKO_DAEMON_URL="http://localhost:${PORT}"
cat >"$ECKO_CONFIG_FILE" <<JSON
{
  "PORT": $PORT,
  "ECKO_AUTOMATION_ENV": "",
  "ECKO_MUTE_STATE_PATH": "$ECKO_MUTE_STATE_PATH",
  "ECKO_MODE_STATE_PATH": "$ECKO_MODE_STATE_PATH",
  "ECKO_BANNER_STATE_PATH": "$ECKO_BANNER_STATE_PATH",
  "ECKO_FEEDBACK_STATE_PATH": "$ECKO_FEEDBACK_STATE_PATH",
  "ECKO_CAPTURE_STATE_PATH": "$ECKO_CAPTURE_STATE_PATH",
  "ECKO_PLAYBACK_STATE_PATH": "$ECKO_PLAYBACK_STATE_PATH",
  "ECKO_AUDIO_CACHE_DIR": "$ECKO_AUDIO_CACHE_DIR",
  "ECKO_AUDIO_LIFECYCLE_LOG": "$ECKO_AUDIO_LIFECYCLE_LOG",
  "ECKO_RESOLUTION_LOG": "$ECKO_RESOLUTION_LOG",
  "ECKO_VOICE_EVENTS_LOG": "$ECKO_VOICE_EVENTS_LOG",
  "ECKO_TTS_CACHE_DIR": "$ECKO_TTS_CACHE_DIR",
  "VOICES_PATH": "$VOICES_PATH",
  "ECKO_DAEMON_URL": "$ECKO_DAEMON_URL",
  "ECKO_OSASCRIPT_BIN": "$SCRATCH/fake-osascript",
  "ECKO_AFPLAY_BIN": "$AFPLAY_BIN"
}
JSON

bun run "$ROOT/core/server.ts" >"$LOG" 2>&1 &
PID=$!
cleanup() {
  kill "$PID" >/dev/null 2>&1 || true
  wait "$PID" >/dev/null 2>&1 || true
  rm -rf "$SCRATCH"
}
trap cleanup EXIT

for _ in {1..40}; do
  curl -fsS "http://localhost:${PORT}/health" >/dev/null 2>&1 && break
  sleep 0.25
done

fail() { echo "FAIL: $*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# Isolation proof - run BEFORE anything is sent, audible or not.
# ---------------------------------------------------------------------------
health="$(curl -fsS "http://localhost:${PORT}/health")" || fail "test daemon never came up (see $LOG)"
reported_port="$(echo "$health" | bun -e 'const d=JSON.parse(await Bun.stdin.text()); console.log(d.port)')"
[ "$reported_port" = "$PORT" ] || fail "daemon on :${PORT} reports port ${reported_port}"
[ "$reported_port" != "$PRODUCTION_PORT" ] || fail "resolved to the production port"
kill -0 "$PID" 2>/dev/null || fail "the daemon on :${PORT} is not the process this test started"

echo "ISOLATION CONFIRMED"
echo "  test daemon pid : ${PID} (started by this script)"
echo "  test daemon port: ${PORT}  (production is :${PRODUCTION_PORT}, untouched)"
echo "  adapter target  : ${ECKO_DAEMON_URL}"
echo "  state directory : ${SCRATCH}"

# ---------------------------------------------------------------------------
# 1. The daemon serves the persona-key contract the Claude adapter now depends on.
# ---------------------------------------------------------------------------
voices="$(curl -fsS "http://localhost:${PORT}/voices")" || fail "GET /voices not served"
echo "$voices" | bun -e '
  const body = JSON.parse(await Bun.stdin.text());
  if (!Array.isArray(body.agents)) throw new Error("GET /voices: agents is not an array");
  if (body.agents.length === 0) throw new Error("GET /voices: no agents reported");
  if (!body.default_provider) throw new Error("GET /voices: no default_provider");
  console.log(`  GET /voices -> ${body.agents.length} persona keys, provider ${body.default_provider}`);
' || fail "GET /voices returned an unusable body"

# ---------------------------------------------------------------------------
# 2. Claude Code adapter: persona keys come from the daemon over HTTP.
# ---------------------------------------------------------------------------
bun -e '
  const { fetchKnownAgentKeys } = await import(`${process.env.ROOT}/adapters/claudecode/hooks/handlers/VoiceNotification.ts`);
  const keys = await fetchKnownAgentKeys();
  if (keys.size === 0) throw new Error("Claude adapter got no persona keys from the daemon");
  if (!keys.has("themis")) throw new Error("expected the daemon-reported persona keys to include themis");
  console.log(`  claudecode adapter -> ${keys.size} persona keys via GET /voices`);
' || fail "Claude Code adapter could not read persona keys over the contract"

# ---------------------------------------------------------------------------
# 3. Pi adapter: loads with @ecko/shared resolved inside its own package root,
#    and reaches the isolated daemon.
# ---------------------------------------------------------------------------
bun -e '
  const { sendNotification } = await import(`${process.env.ROOT}/adapters/pi/node_modules/@ecko/shared/notify-client.ts`);
  const result = await sendNotification(
    {
      endpoint: `${process.env.ECKO_DAEMON_URL}/notify`,
      title: "Ecko Test",
      voiceEnabled: false,
      // Keep the isolated regression from routing into the live
      // Herdr session when the test itself runs inside Herdr.
      visualContext: { env: {} },
    },
    "Ecko Test engaged. Beep, boop, bop.",
    "e2e-pi",
    "e2e-session",
  );
  if (result.status !== 202) throw new Error(`expected 202 on receipt, got ${result.status}`);
  console.log("  pi adapter -> 202 accepted (silent), @ecko/shared resolved in-package");
' || fail "Pi adapter could not notify the isolated daemon"

# ---------------------------------------------------------------------------
# 4. Jcode lifecycle hook: explicit voice line reaches the isolated daemon.
# ---------------------------------------------------------------------------
# The hook exits 0 even when it skips, so prove the notify reached the daemon.
JCODE_HOOK_EVENT=turn_end \
JCODE_HOOK_STATUS=ok \
JCODE_HOOK_LAST_ASSISTANT_TEXT=$'Done.\n\n🗣️ Ecko Test engaged. Beep, boop, bop. Jcode path silent.' \
ECKO_VOICE_ENABLED=false \
ECKO_DAEMON_URL="http://localhost:${PORT}" \
  bun run adapters/jcode/hook.ts
for _ in {1..20}; do grep -q 'source=jcode .*Notification accepted' "$LOG" && break; sleep 0.1; done
grep -q 'source=jcode .*Notification accepted' "$LOG" || fail "the Jcode hook never notified the isolated daemon"
grep -q 'source=jcode .*Notification: .*(voice: false' "$LOG" || fail "the Jcode notification was not silent"
echo "  jcode adapter -> notification accepted (silent), executable hook extracted the voice line"

# ---------------------------------------------------------------------------
# 5. OpenCode plugin: the real entry, driven by a client shaped like the v1 SDK
#    OpenCode passes (`{ path: { id } }` in, `{ data }` out). Two idles for one
#    turn fired un-awaited (as OpenCode does on an abort) reach the daemon once;
#    a streamed-chunk event never queries the session; a subagent stays quiet.
# ---------------------------------------------------------------------------
HOME="$SCRATCH" ECKO_VOICE_ENABLED=false bun -e '
  const { EckoVoice } = await import(`${process.env.ROOT}/adapters/opencode/plugin.ts`);
  const sessions = { ses_root: {}, ses_child: { parentID: "ses_root" } };
  let lookups = 0;
  const client = { session: {
    get: async ({ path }) => { lookups += 1; return { data: { id: path.id, ...sessions[path.id] } }; },
    messages: async () => ({ data: [{ info: { role: "assistant", id: "msg_e2e" },
      parts: [{ type: "text", text: "🗣️ OpenCode: Ecko Test engaged. Beep, boop, bop. OpenCode path silent." }] }] }),
  } };
  const notified = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const res = await realFetch(url, init);
    if (String(url).endsWith("/notify")) notified.push({ status: res.status, body: JSON.parse(init.body) });
    return res;
  };
  const hooks = await EckoVoice({ client, directory: process.env.HOME });
  await hooks.event({ event: { type: "message.part.delta", properties: { sessionID: "ses_root", delta: "Ech" } } });
  if (lookups !== 0) throw new Error(`a streamed chunk queried the session ${lookups} time(s)`);
  const idle = (id) => hooks.event({ event: { type: "session.idle", properties: { sessionID: id } } });
  await Promise.all([idle("ses_root"), idle("ses_root")]);
  await idle("ses_child");
  if (notified.length !== 1) throw new Error(`expected exactly 1 notify, got ${notified.length}`);
  const [{ status, body }] = notified;
  if (status !== 202) throw new Error(`expected 202, got ${status}`);
  if (body.source !== "opencode" || body.session_id !== "ses_root" || body.voice_enabled !== false) {
    throw new Error(`bad wire body ${JSON.stringify(body)}`);
  }
  console.log("  opencode plugin -> 202 once (silent); concurrent idles deduped, chunk skipped, subagent suppressed");
' || fail "OpenCode plugin did not notify the isolated daemon exactly once"

# ---------------------------------------------------------------------------
# 6. Optional audible pass - only after isolation is proven above.
# ---------------------------------------------------------------------------
if [ "$AUDIBLE" -eq 1 ]; then
  echo "  speaking on :${PORT} (test instance): \"${TEST_OPENER}\""
  code="$(curl -sS -o /dev/null -w '%{http_code}' -X POST "http://localhost:${PORT}/notify" \
    -H 'Content-Type: application/json' \
    -d "{\"message\":\"${TEST_OPENER}\",\"title\":\"Ecko Test\",\"voice_enabled\":true,\"source\":\"e2e-audible\",\"session_id\":\"e2e-audible\"}")"
  [ "$code" = "202" ] || fail "audible notify returned $code"
  # The daemon acks on receipt, then synthesizes and plays on the serial queue.
  # Poll for the recorded disposition rather than guessing at a clip length.
  played=0
  for _ in {1..60}; do
    if grep -q '"disposition":"played"' "$ECKO_AUDIO_LIFECYCLE_LOG" 2>/dev/null; then
      played=1
      break
    fi
    sleep 0.5
  done
  [ "$played" = "1" ] || fail "no playback recorded in ${ECKO_AUDIO_LIFECYCLE_LOG}"
  echo "  audible line played on :${PORT}, recorded in the isolated lifecycle log"
fi

for _ in {1..20}; do [ -s "$BANNER_LOG" ] && break; sleep 0.1; done
[ -s "$BANNER_LOG" ] || fail "no banner went through the scratch ECKO_OSASCRIPT_BIN recorder"
echo "  banners -> scratch recorder ($(wc -l <"$BANNER_LOG" | tr -d ' ') recorded), none on screen"

echo "OK adapter e2e passed on :${PORT} (production :${PRODUCTION_PORT} untouched)"
