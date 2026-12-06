import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type EckoEnvironment = Record<string, string | undefined>;
export type EckoConfigValue = string | number | boolean;

/** Parse the boolean spellings accepted by adapter and CLI configuration. */
export function parseEckoBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === undefined || value === null) return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on", "y"].includes(normalized)) return true;
  if (["0", "false", "no", "off", "n", ""].includes(normalized)) return false;
  return fallback;
}

export const ECKO_CONFIG_PATH_PARTS = [".config", "ecko", "config.json"] as const;
export const LEGACY_ECHO_CONFIG_PATH_PARTS = [".config", "echo", "config.json"] as const;

// Keep this list in lockstep with shared/config-schema.json. The schema is the
// durable format contract; this set prevents an accidental secret or host-owned
// setting from being treated as Ecko configuration at runtime.
export const ECKO_CONFIG_KEYS = new Set([
  "PORT", "VOICES_PATH", "PRONUNCIATIONS_PATH",
  "ECKO_VOICE_PERSONA_NAME", "ECKO_VOICE_ID", "ECKO_VOICE_TITLE", "ECKO_PYTHON3_PATH",
  "ECKO_PREFERRED_NAME", "ECKO_VOICE_ENABLED", "ECKO_VOICE_GREET_ON_START",
  "ECKO_VOICE_SPEAK_COMPLETIONS", "ECKO_VOICE_SUPPRESS", "ECKO_VOICE_SUPPRESS_SUBAGENTS",
  "ECKO_VOICE_SUPPRESS_CHILD_TABS", "ECKO_AUTOMATION_ENV", "ECKO_TERMINAL_NOTIFICATIONS",
  "ECKO_DEFAULT_TITLE",
  "ECKO_EDGETTS_TIMEOUT_MS", "ECKO_EDGETTS_TIMEOUT_MAX_MS", "ECKO_EDGETTS_TIMEOUT_PER_CHAR_MS",
  "ECKO_EDGETTS_HEALTH_TIMEOUT_MS", "ECKO_EDGETTS_SYNTH_RETRIES", "ECKO_EDGETTS_SYNTH_BACKOFF_MS",
  "ECKO_CIRCUIT_BREAKER_THRESHOLD", "ECKO_PLAY_QUEUE_MAX_DEPTH", "ECKO_PLAY_QUEUE_AGE_CAP_MS",
  "ECKO_PLAY_QUEUE_PLAYER_TIMEOUT_MS", "ECKO_AUDIO_PROCESS_TIMEOUT_MS",
  "ECKO_NOTIFICATION_PROCESS_TIMEOUT_MS", "ECKO_TTS_CACHE_DIR", "ECKO_TTS_CACHE_MAX_BYTES",
  "ECKO_TTS_CACHE_MAX_TEXT_CHARS", "ECKO_AUDIO_CACHE_DIR", "ECKO_MUTE_STATE_PATH", "ECKO_MODE_STATE_PATH", "ECKO_BANNER_STATE_PATH", "ECKO_FEEDBACK_STATE_PATH",
  "ECKO_SOUND_REQUEST", "ECKO_SOUND_DONE", "ECKO_SOUND_GENERIC",
  "ECKO_CAPTURE_STATE_PATH", "ECKO_PLAYBACK_STATE_PATH", "ECKO_AUDIO_LIFECYCLE_LOG", "ECKO_AUDIO_LIFECYCLE_LOG_MAX_BYTES",
  "ECKO_RESOLUTION_LOG", "ECKO_RESOLUTION_LOG_MAX_BYTES", "ECKO_VOICE_EVENTS_LOG",
  "ECKO_DAEMON_URL", "ECKO_NOTIFY_URL", "ECKO_VOICE_SURFACES",
  // The macOS fallback speaker and the legacy banner, so each can be pointed at a
  // wrapper or a no-op instead of /usr/bin/say, /usr/bin/osascript, and /usr/bin/afplay.
  "ECKO_SAY_BIN", "ECKO_OSASCRIPT_BIN", "ECKO_AFPLAY_BIN",
  // ecko-converse (one-shot voice ask). Only the coordinator reads PORT/URL and
  // the booking lock; the rest are read in the calling host's process, where the
  // capture actually happens.
  "ECKO_CONVERSE_PORT", "ECKO_CONVERSE_URL", "ECKO_CONVERSE_BOOKING_LOCK",
  "ECKO_CONVERSE_LEASE_MS", "ECKO_CONVERSE_LOG_PATH", "ECKO_CONVERSE_CAPTURE_DIR", "ECKO_CONVERSE_MAX_CAPTURE_MS",
  "ECKO_CONVERSE_SILENCE_MS", "ECKO_CONVERSE_SILENCE_MODE", "ECKO_CONVERSE_STOP_FILE",
  "ECKO_CONVERSE_TRANSCRIBE_TIMEOUT_MS",
  "ECKO_CONVERSE_LOCALE", "ECKO_CONVERSE_STT_TIER",
  "ECKO_CONVERSE_REC_BIN", "ECKO_CONVERSE_SOX_BIN", "ECKO_CONVERSE_YAP_BIN",
  "ECKO_CONVERSE_WHISPER_BIN", "ECKO_CONVERSE_WHISPER_MODEL",
]);

// Canonical keys Ecko used to write and no longer reads. An old config.json may
// still contain them; they are harmless and must not warn on every host start.
export const RETIRED_CONFIG_KEYS: Record<string, true> = {
  ECHO_VOICE_CATCHPHRASE: true,
  ECHO_VOICE_SAY_NAME: true,
};

export function retiredConfigKeyMessage(key: string): string {
  return `${key} is a retired Ecko configuration key and is ignored`;
}

// Alias names are rejected by config.json validation, so the deprecation
// warning must point each one at the canonical key the user has to write
// instead. Keep this table in step with docs/configuration.md.
export const DEPRECATED_ENV_ALIAS_CANONICAL: Record<string, string> = {
  ATLAS_VOICE_NOTIFY_URL: "ECKO_NOTIFY_URL",
  ATLAS_VOICE_ID: "ECKO_VOICE_ID",
  ATLAS_VOICE_TITLE: "ECKO_VOICE_TITLE",
  ATLAS_VOICE_PERSONA_NAME: "ECKO_VOICE_PERSONA_NAME",
  ATLAS_VOICE_ENABLED: "ECKO_VOICE_ENABLED",
  ATLAS_VOICE_GREET_ON_START: "ECKO_VOICE_GREET_ON_START",
  ATLAS_VOICE_SPEAK_COMPLETIONS: "ECKO_VOICE_SPEAK_COMPLETIONS",
  ATLAS_VOICE_SUPPRESS: "ECKO_VOICE_SUPPRESS",
  ATLAS_VOICE_SUPPRESS_SUBAGENTS: "ECKO_VOICE_SUPPRESS_SUBAGENTS",
  // Developer-tool compatibility alias; config.json uses ECKO_PYTHON3_PATH.
  PYTHON3_PATH: "ECKO_PYTHON3_PATH",
};

const LEGACY_KEY_PREFIX = "ECHO_";
const CANONICAL_KEY_PREFIX = "ECKO_";
const PATH_SELECTOR_KEYS = new Set(["ECKO_CONFIG_FILE", "ECKO_ENV_PATHS"]);

/** The ECKO_* key a one-release ECHO_* spelling stands for, or undefined. */
export function canonicalEckoKey(key: string): string | undefined {
  if (!key.startsWith(LEGACY_KEY_PREFIX)) return undefined;
  const canonical = CANONICAL_KEY_PREFIX + key.slice(LEGACY_KEY_PREFIX.length);
  return ECKO_CONFIG_KEYS.has(canonical) || PATH_SELECTOR_KEYS.has(canonical) ? canonical : undefined;
}

/** The ECHO_* spelling still accepted for a canonical ECKO_* key, or undefined. */
export function legacyEchoKey(key: string): string | undefined {
  if (!key.startsWith(CANONICAL_KEY_PREFIX)) return undefined;
  return ECKO_CONFIG_KEYS.has(key) || PATH_SELECTOR_KEYS.has(key)
    ? LEGACY_KEY_PREFIX + key.slice(CANONICAL_KEY_PREFIX.length)
    : undefined;
}

for (const key of ECKO_CONFIG_KEYS) {
  const legacy = legacyEchoKey(key);
  if (legacy) DEPRECATED_ENV_ALIAS_CANONICAL[legacy] = key;
}

export const DEPRECATED_ENV_ALIASES = new Set(Object.keys(DEPRECATED_ENV_ALIAS_CANONICAL));

/** Copy each ECHO_* value onto its ECKO_* key when the canonical key is unset. */
function applyLegacyEchoAliases(env: EckoEnvironment): EckoEnvironment {
  for (const key of Object.keys(env)) {
    const canonical = canonicalEckoKey(key);
    if (canonical && env[key] !== undefined && env[canonical] === undefined) env[canonical] = env[key];
  }
  return env;
}

/** Read a raw environment value under its ECKO_* name, then its one-release ECHO_* alias. */
export function eckoEnvValue(env: EckoEnvironment, key: string): string | undefined {
  const value = env[key];
  if (value !== undefined) return value;
  const legacy = legacyEchoKey(key);
  return legacy === undefined ? undefined : env[legacy];
}

function isDeprecatedEnvironmentKey(key: string): boolean {
  return ECKO_CONFIG_KEYS.has(key) || DEPRECATED_ENV_ALIASES.has(key);
}

export function deprecatedEckoEnvironmentKeys(env: EckoEnvironment): string[] {
  return Object.keys(env)
    .filter((key) => env[key] !== undefined && isDeprecatedEnvironmentKey(key))
    .sort((left, right) => left.localeCompare(right));
}

export function warnDeprecatedEckoEnvironment(keys: string[], configPath: string): void {
  if (keys.length === 0) return;
  const renames = keys
    .filter((key) => DEPRECATED_ENV_ALIAS_CANONICAL[key] !== undefined)
    .map((key) => `${key} → ${DEPRECATED_ENV_ALIAS_CANONICAL[key]}`);
  const aliasGuidance = renames.length > 0
    ? ` Legacy alias names are not config.json keys; use the canonical key: ${renames.join(", ")}.`
    : "";
  console.warn(
    `⚠️  Ecko environment configuration is deprecated: ${keys.join(", ")}. ` +
      `Move these settings to ${configPath}; config.json values take precedence.` +
      aliasGuidance +
      " Third-party secrets remain environment-only.",
  );
}

// Retired in this release: an old alias left in a dotenv file is ignored rather
// than migrated, so the canonical name is the only thing that can configure Ecko.
const RETIRED_ALIAS_PREFIX = "VOICESYSTEM_";

// PORT is deliberately NOT migrated from the dotenv layer. The bash surfaces
// (scripts/ecko-port.sh) read only config.json and a live PORT, and a second
// dotenv parser in bash could only drift from this one - so honoring a dotenv
// PORT here would put the daemon on a port every CLI, lifecycle script and
// health probe reports as down. scripts/migrate-config.ts moves an existing
// dotenv PORT into config.json, where both sides read it.
const DOTENV_EXCLUDED_KEYS = new Set(["PORT"]);

/** Reported by GET /health so an ignored key is visible without reading the log. */
export interface EckoConfigStatus {
  path: string;
  present: boolean;
  /** Keys rejected by validation; accepted settings still apply. Excludes retired keys. */
  ignored: string[];
  /** Retired keys Ecko itself no longer reads. Harmless; not a validation failure. */
  retired: string[];
  errors: string[];
  /** Canonical keys accepted from config.json; used to preserve precedence in core. */
  configured: string[];
  /** Ecko settings supplied through the one-release environment compatibility layer. */
  deprecatedEnvironment: string[];
  /** ECHO_* names in config.json read for one release as their ECKO_* keys. */
  legacyKeys: string[];
}

/**
 * Resolve the configuration file path. `env` defaults to an EMPTY object, not
 * process.env, so the default answer is deterministic; pass process.env at the
 * call site that wants the ECKO_CONFIG_FILE test/dev override honored. Reader
 * and writer share this one resolver so they can never target different files.
 */
export function eckoConfigPath(homeDir: string = homedir(), env: EckoEnvironment = {}): string {
  const selected = eckoEnvValue(env, "ECKO_CONFIG_FILE");
  if (selected) return selected;
  const current = join(homeDir, ...ECKO_CONFIG_PATH_PARTS);
  const legacy = join(homeDir, ...LEGACY_ECHO_CONFIG_PATH_PARTS);
  return !existsSync(current) && existsSync(legacy) ? legacy : current;
}

function isConfigPrimitive(value: unknown): value is EckoConfigValue {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

// A configured port has to be one the pure-bash surfaces can target too: they
// resolve it without any of the daemon's fallback logic, so a value only the
// daemon accepts leaves every CLI, lifecycle script and health probe on 3246
// while the daemon listens elsewhere - permanently. `0` (ephemeral bind) is the
// clearest case, which is why it is rejected here and stays a live-process-only
// test mode. Keep these bounds in step with shared/config-schema.json and the
// range check in scripts/ecko-port.sh.
export const MIN_CONFIG_PORT = 1;
export const MAX_CONFIG_PORT = 65535;

// One value, three readers: this validator, `parseInt(_, 10)` in core/server.ts,
// and the sed capture plus bash arithmetic in scripts/ecko-port.sh. Each
// understands a different superset - `Number()` reads `0x0C9E` as 3230 where
// base-10 parsing stops at 0, bash reads a leading-zero operand as octal
// (`03246` → 1702), and a padded `" 3457 "` is a port to one reader and nothing
// to another - so the grammar is kept small enough that all three can mirror it
// exactly: digits only, no sign, no leading zero, no surrounding whitespace.
// Anything else resolves to 3246 everywhere. The same rule is spelled out in
// shared/config-schema.json and scripts/ecko-port.sh, and every reader is held
// to it by tests/scripts/port-grammar.test.ts.
export const CANONICAL_DECIMAL = /^[1-9][0-9]*$/;

function parseConfigPort(entry: EckoConfigValue): number | null {
  if (typeof entry === "boolean") return null;
  const text = String(entry);
  return CANONICAL_DECIMAL.test(text) ? Number(text) : null;
}

/** Per-key diagnostics; loading handles retired keys separately without errors. */
function validateEckoConfigEntry(key: string, entry: unknown): string | null {
  if (key === "ELEVENLABS_API_KEY") {
    return "ELEVENLABS_API_KEY is a secret and must not be stored in config.json";
  }
  if (RETIRED_CONFIG_KEYS[key] === true) return retiredConfigKeyMessage(key);
  if (!ECKO_CONFIG_KEYS.has(key)) return `${key} is not an Ecko configuration key`;
  if (!isConfigPrimitive(entry)) return `${key} must be a string, number, or boolean`;
  if (key === "PORT") {
    const port = parseConfigPort(entry);
    if (port === null || port < MIN_CONFIG_PORT || port > MAX_CONFIG_PORT) {
      return `PORT must be plain digits from ${MIN_CONFIG_PORT} to ${MAX_CONFIG_PORT} ` +
        "(no sign, leading zero, or surrounding whitespace)";
    }
  }
  return null;
}

/** Return schema violations without throwing, so a bad user file cannot stop startup. */
export function validateEckoConfig(value: unknown): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return ["configuration must be a JSON object"];
  }

  const errors: string[] = [];
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const error = validateEckoConfigEntry(key, entry);
    if (error) errors.push(error);
  }
  return errors;
}

/**
 * Read config.json, dropping rejected and retired keys. An unknown key
 * (a typo, or a setting written by a newer Ecko) must not revert every other
 * setting to its built-in default - the ignored keys and their reasons are
 * reported through EckoConfigStatus and surfaced in GET /health. A key Ecko
 * itself retired is dropped the same way, but it is not an error and does not warn.
 */
function readJsonConfig(path: string): { values: Record<string, EckoConfigValue>; status: EckoConfigStatus } {
  const status: EckoConfigStatus = {
    path,
    present: false,
    ignored: [],
    retired: [],
    errors: [],
    configured: [],
    deprecatedEnvironment: [],
    legacyKeys: [],
  };
  if (!existsSync(path)) return { values: {}, status };
  status.present = true;

  let contents: string;
  try {
    contents = readFileSync(path, "utf8");
  } catch {
    status.errors.push("file exists but could not be read");
    console.warn(`⚠️  Could not read Ecko config at ${path}; using defaults`);
    return { values: {}, status };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    status.errors.push("file is not valid JSON");
    console.warn(`⚠️  Failed to load Ecko config at ${path}; using defaults`);
    return { values: {}, status };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    status.errors.push("configuration must be a JSON object");
    console.warn(`⚠️  Invalid Ecko config at ${path}: ${status.errors[0]}`);
    return { values: {}, status };
  }

  const values: Record<string, EckoConfigValue> = {};
  const entries = parsed as Record<string, unknown>;
  for (const [key, entry] of Object.entries(entries)) {
    if (RETIRED_CONFIG_KEYS[key] === true) {
      status.retired.push(key);
      continue;
    }
    const canonical = canonicalEckoKey(key);
    const error = validateEckoConfigEntry(canonical ?? key, entry);
    if (error) {
      status.ignored.push(key);
      status.errors.push(canonical ? error.replace(canonical, key) : error);
      continue;
    }
    if (canonical) {
      status.legacyKeys.push(key);
      if (!Object.hasOwn(entries, canonical)) values[canonical] = entry as EckoConfigValue;
      continue;
    }
    values[key] = entry as EckoConfigValue;
  }
  status.legacyKeys.sort((left, right) => left.localeCompare(right));

  if (status.errors.length > 0) {
    console.warn(
      `⚠️  Ignoring ${status.ignored.length} key(s) in ${path}: ${status.errors.join("; ")}. ` +
        "Every other setting in the file still applies.",
    );
  }
  if (status.legacyKeys.length > 0) {
    const renames = status.legacyKeys.map((key) => `${key} → ${canonicalEckoKey(key)}`);
    console.warn(
      `⚠️  ${path} uses Echo key names that Ecko reads for one more release: ${renames.join(", ")}. ` +
        "Rename them to keep these settings.",
    );
  }
  return { values, status };
}

/**
 * The one dotenv parser: the daemon's fallback layer and the migration tool
 * share it. Best-effort by contract - a file that exists but cannot be read
 * (permissions, or a directory at that path) yields no keys rather than
 * throwing, because this runs during daemon startup and inside install
 * preflight, where an exception is a dead service or a failed install.
 */
export function parseDotenvFile(path: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  if (!existsSync(path)) return parsed;
  let contents: string;
  try {
    contents = readFileSync(path, "utf8");
  } catch {
    console.warn(`⚠️  Could not read ${path}; skipping it`);
    return parsed;
  }
  for (const line of contents.split("\n")) {
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!key || !value || key.startsWith("#") || parsed[key] !== undefined) continue;
    parsed[key] = value;
  }
  return parsed;
}

/** The dotenv locations scripts/migrate-config.ts drains into config.json, in precedence order. */
export function legacyEckoEnvPaths(homeDir: string = homedir()): string[] {
  return [
    join(homeDir, ".config", "ecko", ".env"),
    join(homeDir, ".config", "echo", ".env"),
    join(homeDir, ".config", "voicesystem", ".env"),
  ];
}

function loadLegacyEnvFiles(
  env: EckoEnvironment,
  homeDir: string,
  deprecatedEnvironment: Set<string>,
): EckoEnvironment {
  const envPaths = [
    ...(eckoEnvValue(env, "ECKO_ENV_PATHS")?.split(":").filter(Boolean) ?? []),
    ...legacyEckoEnvPaths(homeDir),
    join(homeDir, ".env"),
  ];

  for (const envPath of envPaths) {
    // The .env reader is migration-only (plus the permanent home for
    // ELEVENLABS_API_KEY, the one secret config.json rejects). It retains the
    // old first-file-wins behavior but never overwrites a process value.
    for (const [key, value] of Object.entries(parseDotenvFile(envPath))) {
      if (key.startsWith(RETIRED_ALIAS_PREFIX)) continue;
      if (DOTENV_EXCLUDED_KEYS.has(key)) continue;
      if (env[key] === undefined) {
        env[key] = value;
        if (isDeprecatedEnvironmentKey(key)) deprecatedEnvironment.add(key);
      }
    }
  }
  return env;
}

export interface EckoConfigurationLoadOptions {
  /**
   * Extra live environment inspected only for deprecation reporting, never
   * resolved into the result. Core passes process.env here: its live fallbacks
   * deliberately stay out of the cached file layer, but the one deprecation
   * warning must still name them.
   */
  reportEnvironment?: EckoEnvironment;
}

let cachedDefaultResolution:
  | { signature: string; env: EckoEnvironment; config: EckoConfigStatus }
  | undefined;

// Every ambient input the default (no-argument) resolution depends on. Any
// change to an Ecko-relevant live value - a test pointing ECKO_CONFIG_FILE at
// its own scratch file or repointing HOME at a scratch home, a deprecated
// fallback set or cleared - produces a new signature and a fresh read, so
// caching never makes injection nondeterministic. HOME positions both the
// config.json path and the legacy dotenv paths (homedir() reads it on POSIX),
// and NUL is the one separator an environment value can never contain.
function defaultResolutionSignature(): string {
  const parts = [
    `HOME=${process.env.HOME ?? ""}`,
    `ECKO_CONFIG_FILE=${process.env.ECKO_CONFIG_FILE ?? ""}`,
    `ECKO_ENV_PATHS=${process.env.ECKO_ENV_PATHS ?? ""}`,
    `ECHO_CONFIG_FILE=${process.env.ECHO_CONFIG_FILE ?? ""}`,
    `ECHO_ENV_PATHS=${process.env.ECHO_ENV_PATHS ?? ""}`,
    `ELEVENLABS_API_KEY=${process.env.ELEVENLABS_API_KEY ?? ""}`,
  ];
  for (const key of deprecatedEckoEnvironmentKeys(process.env)) {
    parts.push(`${key}=${process.env[key]}`);
  }
  return parts.join("\0");
}

function resolveEckoConfiguration(
  env: EckoEnvironment,
  homeDir: string,
  options: EckoConfigurationLoadOptions,
): { env: EckoEnvironment; config: EckoConfigStatus } {
  const deprecatedEnvironment = new Set(deprecatedEckoEnvironmentKeys(env));
  for (const key of deprecatedEckoEnvironmentKeys(options.reportEnvironment ?? {})) {
    deprecatedEnvironment.add(key);
  }
  const { values, status } = readJsonConfig(eckoConfigPath(homeDir, env));
  status.configured = Object.keys(values).sort((left, right) => left.localeCompare(right));
  const resolved = applyLegacyEchoAliases(
    loadLegacyEnvFiles(applyLegacyEchoAliases({ ...env }), homeDir, deprecatedEnvironment),
  );

  // Persistent Ecko configuration is authoritative. Old environment values are
  // accepted for one release only and cannot silently override config.json.
  for (const [key, value] of Object.entries(values)) resolved[key] = String(value);

  status.deprecatedEnvironment = [...deprecatedEnvironment].sort((left, right) => left.localeCompare(right));
  warnDeprecatedEckoEnvironment(status.deprecatedEnvironment, status.path);
  return { env: resolved, config: status };
}

/**
 * Resolve Ecko configuration and report what the config file contributed.
 * Precedence: config.json, deprecated live process/explicit env object, then
 * legacy .env. The compatibility layers keep one upgrade from silently
 * breaking existing setups; third-party secrets remain environment-only.
 *
 * A default (no-argument) call is cached per process: long-lived hosts resolve
 * configuration on every agent event, and re-reading the files plus re-warning
 * each time turned one deprecated setting into a warning per event. Explicit
 * arguments always resolve fresh.
 */
export function loadEckoConfigurationWithStatus(
  env?: EckoEnvironment,
  homeDir?: string,
  options?: EckoConfigurationLoadOptions,
): { env: EckoEnvironment; config: EckoConfigStatus } {
  const cacheable = env === undefined && homeDir === undefined && options === undefined;
  if (!cacheable) {
    return resolveEckoConfiguration(env ?? { ...process.env }, homeDir ?? homedir(), options ?? {});
  }
  const signature = defaultResolutionSignature();
  if (cachedDefaultResolution?.signature !== signature) {
    cachedDefaultResolution = {
      signature,
      ...resolveEckoConfiguration({ ...process.env }, homedir(), {}),
    };
  }
  // Copy the env and status so one caller's mutation cannot leak into the next.
  return {
    env: { ...cachedDefaultResolution.env },
    config: copyConfigStatus(cachedDefaultResolution.config),
  };
}

function copyConfigStatus(status: EckoConfigStatus): EckoConfigStatus {
  return {
    ...status,
    ignored: [...status.ignored],
    retired: [...status.retired],
    errors: [...status.errors],
    configured: [...status.configured],
    deprecatedEnvironment: [...status.deprecatedEnvironment],
    legacyKeys: [...status.legacyKeys],
  };
}

/** Resolve Ecko configuration without mutating process.env. */
export function loadEckoConfiguration(
  env?: EckoEnvironment,
  homeDir?: string,
): EckoEnvironment {
  return loadEckoConfigurationWithStatus(env, homeDir).env;
}

/**
 * Resolve the Claude Code VoiceGate policy. Missing or malformed values keep
 * subagent voice silent so an upgrade can never turn an anti-flood guard on by
 * accident; `false` is the explicit opt-in.
 */
export function shouldSuppressSubagentVoice(
  env: EckoEnvironment = loadEckoConfiguration(),
): boolean {
  return parseEckoBoolean(env.ECKO_VOICE_SUPPRESS_SUBAGENTS, true);
}

/** Comma-separated env names. Unset means the no-mistakes diagnostic marker. Empty disables. */
export const DEFAULT_AUTOMATION_ENV = "NO_MISTAKES_GATE";

export function automationEnvNames(configured: string | undefined): string[] {
  const raw = configured === undefined ? DEFAULT_AUTOMATION_ENV : configured;
  return raw.split(",").map((name) => name.trim()).filter((name) => name.length > 0);
}

/**
 * True when the agent process carries any configured automation marker.
 * Names come from resolved config (config.json wins). Values are read from
 * `env` (the live process), never written back into it.
 */
export function isAutomationSession(
  env: EckoEnvironment = process.env,
  config: EckoEnvironment = loadEckoConfiguration(),
): boolean {
  return automationEnvNames(config.ECKO_AUTOMATION_ENV).some((name) => {
    const value = env[name];
    return typeof value === "string" && value.trim().length > 0;
  });
}

// Compatibility name for adapters and extensions written against the Stage 1
// API. It now means "resolved Ecko configuration", not just dotenv parsing.
export const loadEckoEnvironment = loadEckoConfiguration;
/**
 * True when Empryo is running this hook. Empryo also executes Claude Code and
 * Codex hook files, so those adapters stand down and the Empryo adapter speaks.
 * Empryo sets EMPRYO_PROJECT_DIR for every hook it runs; its shell tool does not.
 */
export function isEmpryoHookProcess(env: EckoEnvironment = process.env): boolean {
  const value = env.EMPRYO_PROJECT_DIR;
  return typeof value === "string" && value.trim().length > 0;
}
