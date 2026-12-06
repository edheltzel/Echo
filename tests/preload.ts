// bun test preload (wired in bunfig.toml): every test process resolves Ecko
// configuration from a scratch path, never the operator's real
// ~/.config/ecko/config.json. config.json is authoritative over live process
// values, so a real operator setting (PORT, state paths, persona) would
// otherwise override the isolation env the singleton-server tests set before
// importing core - a #47-class hazard against the live daemon. Tests that
// model config.json write their own file and point ECKO_CONFIG_FILE at it.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "ecko-test-config-"));
// ECHO_* names are one-release aliases for ECKO_* settings, so one exported in
// the operator's shell would reach core exactly like the canonical key. Tests
// that model the aliases set them themselves.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("ECHO_")) delete process.env[name];
}
process.env.ECKO_CONFIG_FILE = join(scratch, "config.json");
process.env.ECKO_AUTOMATION_ENV = "";
// The output mode is read on every dequeue; never let the operator's real
// mode.json switch in-process daemon tests to sounds-only.
process.env.ECKO_MODE_STATE_PATH = join(scratch, "mode.json");
process.env.ECKO_BANNER_STATE_PATH = join(scratch, "banner.json");
process.env.ECKO_FEEDBACK_STATE_PATH = join(scratch, "feedback.json");
// Every in-process /notify fires the legacy macOS banner; point it at a no-op so
// a test run never puts a notification on the operator's screen. Banner
// assertions compare against this value, which core captures at first import.
process.env.ECKO_OSASCRIPT_BIN = "/usr/bin/true";
// Every play-queue transition publishes playback state. Its default lives under
// homedir(), which Bun reads once at startup, so the HOME pin below cannot
// redirect it; pin the file itself.
process.env.ECKO_PLAYBACK_STATE_PATH = join(scratch, "playback-state.json");
// The same holds for every other state, cache and log default core resolves from
// homedir(): pin each one so no test that forgets its own override can read or
// write the operator's live mute, capture, cache or log files.
process.env.ECKO_MUTE_STATE_PATH = join(scratch, "mute.json");
process.env.ECKO_CAPTURE_STATE_PATH = join(scratch, "capture-state.json");
process.env.ECKO_AUDIO_CACHE_DIR = join(scratch, "audio-cache");
process.env.ECKO_AUDIO_LIFECYCLE_LOG = join(scratch, "audio-lifecycle.jsonl");
process.env.ECKO_RESOLUTION_LOG = join(scratch, "voice-resolution.jsonl");
process.env.ECKO_TTS_CACHE_DIR = join(scratch, "tts-cache");
// Every host config a reconciler or persona reader can touch (~/.claude, ~/.pi,
// ~/.omp, ~/.codex, ~/.grok, ~/.jcode, ~/.config/opencode) resolves from HOME or
// XDG_CONFIG_HOME unless one of the overrides below is set. A spawned reconciler
// inherits process.env, so a test that pins only one of its paths would otherwise
// write the rest into the operator's real home (#203's mode test rewrote the live
// OpenCode plugin link and pruned opencode.json this way). Overrides exported in
// the operator's shell would point straight back at real config, so drop them;
// a test that needs one sets it on the child it spawns.
process.env.HOME = join(scratch, "home");
process.env.XDG_CONFIG_HOME = join(scratch, "home", ".config");
for (const name of [
  "CODEX_HOME", "GROK_HOME", "JCODE_HOME", "JCODE_CONFIG_PATH", "PI_CODING_AGENT_DIR", "PI_SETTINGS_PATH",
  "PAI_SETTINGS_PATH", "OMP_EXTENSIONS_DIR", "OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR",
  "ECKO_CLAUDE_COMMANDS_DIR", "ECKO_CODEX_HOOKS_FILE", "ECKO_CODEX_SKILLS_DIR", "ECKO_GROK_HOOKS_DIR",
  "ECKO_EMPRYO_HOOKS_FILE", "ECKO_EMPRYO_SKILLS_DIR",
  "ECKO_GROK_SKILLS_DIR", "ECKO_MCP_CONFIG_PATH", "ECKO_OPENCODE_COMMANDS_DIR", "ECKO_OPENCODE_CONFIG",
  "ECKO_OPENCODE_PLUGINS_DIR",
  // Inside a Herdr pane these point adapters' native visual delivery at the live
  // Herdr server, so any test calling sendNotification would pop a real Herdr
  // notification. Tests that exercise the Herdr route inject their own context.
  "HERDR_SOCKET_PATH", "HERDR_SESSION", "HERDR_CONFIG_PATH",
]) {
  delete process.env[name];
}
