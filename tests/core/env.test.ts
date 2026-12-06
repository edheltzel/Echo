import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseBoundedInt, primeEckoFileEnv, resolveEckoEnv } from "../../core/env";
import {
  CANONICAL_DECIMAL,
  ECKO_CONFIG_KEYS,
  MAX_CONFIG_PORT,
  MIN_CONFIG_PORT,
  eckoConfigPath,
  loadEckoConfiguration,
  loadEckoConfigurationWithStatus,
  validateEckoConfig,
} from "../../shared/ecko-env";

// parseBoundedInt is the single guard behind every numeric env override in the
// voice system (issue #25). A degenerate value (NaN / negative / below floor)
// must fall back to the documented DEFAULT, never to a value that masks a real
// outage (0ms timeout, 0 retries, threshold that opens on the first failure).
describe("parseBoundedInt - degenerate env values fall back to default", () => {
  test("valid in-range values are parsed", () => {
    expect(parseBoundedInt("30000", 15000, 1)).toBe(30000);
    expect(parseBoundedInt("3", 1, 0)).toBe(3);
  });

  test("non-numeric / undefined / empty fall back", () => {
    expect(parseBoundedInt("abc", 15000, 1)).toBe(15000);
    expect(parseBoundedInt(undefined, 15000, 1)).toBe(15000);
    expect(parseBoundedInt("", 15000, 1)).toBe(15000);
    expect(parseBoundedInt("   ", 15000, 1)).toBe(15000);
  });

  test("values below the floor fall back (negative always rejected)", () => {
    expect(parseBoundedInt("-5", 15000, 1)).toBe(15000);
    expect(parseBoundedInt("-1", 2, 1)).toBe(2);
  });

  // PORT's ceiling: an out-of-range value would throw inside Bun.serve and leave
  // launchd crash-looping the daemon. Floor 0 is deliberate for the LIVE process
  // value - PORT=0 is the tests' ephemeral-bind mode and must never fall back to
  // the real :3246. A configured 0 never reaches here; config.json validation
  // rejects it (see the PORT range test below).
  test("values above the max fall back; no max means unbounded", () => {
    expect(parseBoundedInt("99999", 3246, 0, 65535)).toBe(3246);
    expect(parseBoundedInt("65535", 3246, 0, 65535)).toBe(65535);
    expect(parseBoundedInt("0", 3246, 0, 65535)).toBe(0);
    expect(parseBoundedInt("-1", 3246, 0, 65535)).toBe(3246);
    expect(parseBoundedInt("99999", 15000, 1)).toBe(99999);
  });

  describe("call-site floors", () => {
    // timeout floor 1: 0ms would make setTimeout fire instantly → every synth
    // "times out" → false outage.
    test("EDGETTS_TIMEOUT_MS floor rejects 0", () => {
      expect(parseBoundedInt("0", 15000, 1)).toBe(15000);
      expect(parseBoundedInt("1", 15000, 1)).toBe(1);
    });

    // retries floor 0: 0 retries is a LEGITIMATE config (single attempt), so it
    // must be honored - only NaN/negative fall back.
    test("EDGETTS_SYNTH_RETRIES floor allows 0 but rejects NaN/negative", () => {
      expect(parseBoundedInt("0", 1, 0)).toBe(0);
      expect(parseBoundedInt("abc", 1, 0)).toBe(1);
      expect(parseBoundedInt("-2", 1, 0)).toBe(1);
    });

    // backoff floor 1.
    test("EDGETTS_SYNTH_BACKOFF_MS floor rejects 0", () => {
      expect(parseBoundedInt("0", 250, 1)).toBe(250);
      expect(parseBoundedInt("500", 250, 1)).toBe(500);
    });

    // threshold floor 1: 0/negative would open the breaker on (or before) the
    // first failure → masks nothing but defeats the tuning; falls back to 2.
    test("CIRCUIT_BREAKER_THRESHOLD floor rejects 0 and negative", () => {
      expect(parseBoundedInt("0", 2, 1)).toBe(2);
      expect(parseBoundedInt("-1", 2, 1)).toBe(2);
      expect(parseBoundedInt("3", 2, 1)).toBe(3);
    });
  });
});

// resolveEckoEnv is the import-pure replacement for the daemon's old
// hydrate-process.env-at-import loop (the pi-adapter "Atlas" pollution):
// config.json wins, old process values are a deprecated fallback, legacy
// dotenv values come last, and resolving NEVER writes to process.env.
describe("resolveEckoEnv - import-pure config resolution", () => {
  afterEach(() => {
    primeEckoFileEnv(undefined); // restore lazy real-file loading
    delete process.env.ECKO_ENV_TEST_KEY;
  });

  test("the resolved config layer wins over a live process value", () => {
    primeEckoFileEnv({ ECKO_ENV_TEST_KEY: "from-file" });
    process.env.ECKO_ENV_TEST_KEY = "from-process";
    expect(resolveEckoEnv("ECKO_ENV_TEST_KEY")).toBe("from-file");
  });

  test("falls back to a live process value when resolved config is absent", () => {
    primeEckoFileEnv({});
    process.env.ECKO_ENV_TEST_KEY = "from-process";
    expect(resolveEckoEnv("ECKO_ENV_TEST_KEY")).toBe("from-process");
  });

  test("an empty resolved value still wins over the live process layer", () => {
    primeEckoFileEnv({ ECKO_ENV_TEST_KEY: "" });
    process.env.ECKO_ENV_TEST_KEY = "from-process";
    expect(resolveEckoEnv("ECKO_ENV_TEST_KEY")).toBe("");
  });

  test("resolving never mutates process.env (import-purity contract)", () => {
    primeEckoFileEnv({ ECKO_ENV_TEST_KEY: "from-file" });
    expect(resolveEckoEnv("ECKO_ENV_TEST_KEY")).toBe("from-file");
    expect(process.env.ECKO_ENV_TEST_KEY).toBeUndefined();
  });

  test("reads a real env file via ECKO_ENV_PATHS (quotes stripped, first wins)", () => {
    const tmp = mkdtempSync(join(tmpdir(), "ecko-env-"));
    try {
      writeFileSync(join(tmp, "a.env"), 'ECKO_ENV_TEST_KEY="first"\n');
      writeFileSync(join(tmp, "b.env"), "ECKO_ENV_TEST_KEY=second\n");
      const saved = process.env.ECKO_ENV_PATHS;
      process.env.ECKO_ENV_PATHS = `${join(tmp, "a.env")}:${join(tmp, "b.env")}`;
      primeEckoFileEnv(undefined); // force a fresh lazy load with these paths
      try {
        expect(resolveEckoEnv("ECKO_ENV_TEST_KEY")).toBe("first");
        expect(process.env.ECKO_ENV_TEST_KEY).toBeUndefined();
      } finally {
        if (saved === undefined) delete process.env.ECKO_ENV_PATHS;
        else process.env.ECKO_ENV_PATHS = saved;
        primeEckoFileEnv(undefined);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test("reads config.json before the legacy .env migration layer", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-json-config-"));
    try {
      const configDir = join(home, ".config", "ecko");
      const configPath = eckoConfigPath(home);
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify({
        PORT: 3246,
        ECKO_VOICE_PERSONA_NAME: "Configured Ecko",
        ECKO_TTS_CACHE_MAX_BYTES: 123456,
      }));
      writeFileSync(join(configDir, ".env"), "PORT=7777\nECKO_VOICE_PERSONA_NAME=Legacy\n");

      const resolved = loadEckoConfiguration({}, home);
      expect(resolved.PORT).toBe("3246");
      expect(resolved.ECKO_VOICE_PERSONA_NAME).toBe("Configured Ecko");
      expect(resolved.ECKO_TTS_CACHE_MAX_BYTES).toBe("123456");
      expect(process.env.ECKO_VOICE_PERSONA_NAME).toBeUndefined();
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("ignores retired legacy aliases while migrating canonical values", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-retired-alias-"));
    try {
      const configDir = join(home, ".config", "ecko");
      mkdirSync(configDir, { recursive: true });
      const retiredKey = ["VOICE", "SYSTEM_", "DEFAULT_TITLE"].join("");
      writeFileSync(join(configDir, ".env"), `${retiredKey}=Old\nECKO_DEFAULT_TITLE=New\n`);
      const resolved = loadEckoConfiguration({}, home);
      expect(resolved.ECKO_DEFAULT_TITLE).toBe("New");
      expect(resolved[retiredKey]).toBeUndefined();
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("config.json overrides deprecated live values without mutating process.env", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-json-precedence-"));
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({ PORT: 3246, ECKO_VOICE_PERSONA_NAME: "File" }));
      const { env, config } = loadEckoConfigurationWithStatus(
        { PORT: "9999", ECKO_VOICE_PERSONA_NAME: "Live", ELEVENLABS_API_KEY: "secret" },
        home,
      );
      expect(env.PORT).toBe("3246");
      expect(env.ECKO_VOICE_PERSONA_NAME).toBe("File");
      expect(env.ELEVENLABS_API_KEY).toBe("secret");
      expect(config.configured).toEqual(["ECKO_VOICE_PERSONA_NAME", "PORT"]);
      expect(config.deprecatedEnvironment).toEqual(["ECKO_VOICE_PERSONA_NAME", "PORT"]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("ECKO_VOICE_PERSONA_NAME, PORT"));
      expect(process.env.PORT).not.toBe("9999");
      expect(process.env.ECKO_VOICE_PERSONA_NAME).toBeUndefined();
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("deprecated environment and dotenv fallbacks warn while third-party secrets do not", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-deprecated-env-"));
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(
        join(home, ".config", "ecko", ".env"),
        "ECKO_DEFAULT_TITLE=Legacy file\nELEVENLABS_API_KEY=file-secret\n",
      );
      const { env, config } = loadEckoConfigurationWithStatus(
        {
          ATLAS_VOICE_ID: "legacy-alias",
          ECKO_VOICE_TITLE: "Live",
          ELEVENLABS_API_KEY: "live-secret",
          PYTHON3_PATH: "/legacy/python3",
        },
        home,
      );

      expect(env.ECKO_DEFAULT_TITLE).toBe("Legacy file");
      expect(env.ECKO_VOICE_TITLE).toBe("Live");
      expect(env.ATLAS_VOICE_ID).toBe("legacy-alias");
      expect(env.ELEVENLABS_API_KEY).toBe("live-secret");
      expect(env.PYTHON3_PATH).toBe("/legacy/python3");
      expect(config.deprecatedEnvironment).toEqual([
        "ATLAS_VOICE_ID",
        "ECKO_DEFAULT_TITLE",
        "ECKO_VOICE_TITLE",
        "PYTHON3_PATH",
      ]);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("ATLAS_VOICE_ID, ECKO_DEFAULT_TITLE, ECKO_VOICE_TITLE, PYTHON3_PATH"),
      );
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining("ELEVENLABS_API_KEY"));
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  // PORT is the one key the dotenv layer must not carry: the bash surfaces read
  // only config.json + a live PORT, so a dotenv PORT would move the daemon
  // somewhere every CLI and health probe reports as down.
  test("PORT is not migrated from the legacy dotenv layer", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-dotenv-port-"));
    try {
      const configDir = join(home, ".config", "ecko");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(join(configDir, ".env"), "PORT=8888\nECKO_DEFAULT_TITLE=From dotenv\n");
      const resolved = loadEckoConfiguration({}, home);
      expect(resolved.PORT).toBeUndefined();
      expect(resolved.ECKO_DEFAULT_TITLE).toBe("From dotenv");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  // A typo or a key written by a newer Ecko must cost the user that one key,
  // never every other setting in the file.
  test("an invalid key is dropped while the rest of config.json still applies", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-partial-config-"));
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({
        ECKO_DEFAULT_TITLE: "Kept",
        ECKO_VOICE_PERSONA_NAME: "Kept too",
        NOT_AN_ECKO_KEY: "dropped",
        ELEVENLABS_API_KEY: "secret",
      }));

      const { env, config } = loadEckoConfigurationWithStatus({}, home);
      expect(env.ECKO_DEFAULT_TITLE).toBe("Kept");
      expect(env.ECKO_VOICE_PERSONA_NAME).toBe("Kept too");
      expect(env.NOT_AN_ECKO_KEY).toBeUndefined();
      expect(env.ELEVENLABS_API_KEY).toBeUndefined();
      expect(config.present).toBe(true);
      expect(config.ignored.sort()).toEqual(["ELEVENLABS_API_KEY", "NOT_AN_ECKO_KEY"]);
      expect(config.errors).toHaveLength(2);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("ECKO_CONFIG_FILE retargets the same file the writer resolves", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-config-file-"));
    try {
      const custom = join(home, "elsewhere.json");
      writeFileSync(custom, JSON.stringify({ ECKO_DEFAULT_TITLE: "From override" }));
      expect(eckoConfigPath(home, { ECKO_CONFIG_FILE: custom })).toBe(custom);
      expect(loadEckoConfiguration({ ECKO_CONFIG_FILE: custom }, home).ECKO_DEFAULT_TITLE).toBe("From override");
      // Default resolution stays deterministic - an ambient override in the
      // operator's environment must not reach a caller that did not pass it.
      expect(eckoConfigPath(home)).toBe(join(home, ".config", "ecko", "config.json"));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("schema rejects secrets, retired aliases, unknown keys, and compound values", () => {
    expect(validateEckoConfig({ ELEVENLABS_API_KEY: "secret" })).toHaveLength(1);
    expect(validateEckoConfig({ RETIRED_ECKO_DEFAULT_TITLE: "old" })).toHaveLength(1);
    expect(validateEckoConfig({ notEcko: true })).toHaveLength(1);
    expect(validateEckoConfig({ ECKO_VOICE_ID: ["voice"] })).toHaveLength(1);
    expect(validateEckoConfig({ PORT: 3246, ECKO_VOICE_ENABLED: false })).toEqual([]);
  });

  test("retired startup personalization keys do not discard valid configuration", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-retired-greeting-"));
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({
        ECHO_VOICE_CATCHPHRASE: "Atlas online.",
        ECHO_VOICE_SAY_NAME: true,
        ECKO_DEFAULT_TITLE: "Kept",
      }));

      const { env, config } = loadEckoConfigurationWithStatus({}, home);
      expect(env.ECHO_VOICE_CATCHPHRASE).toBeUndefined();
      expect(env.ECHO_VOICE_SAY_NAME).toBeUndefined();
      expect(env.ECKO_DEFAULT_TITLE).toBe("Kept");
      expect(config.retired).toEqual(["ECHO_VOICE_CATCHPHRASE", "ECHO_VOICE_SAY_NAME"]);
      expect(config.ignored).toEqual([]);
      expect(config.errors).toEqual([]);
      expect(validateEckoConfig({ ECHO_VOICE_CATCHPHRASE: "Atlas online.", ECHO_VOICE_SAY_NAME: true })).toEqual([
        "ECHO_VOICE_CATCHPHRASE is a retired Ecko configuration key and is ignored",
        "ECHO_VOICE_SAY_NAME is a retired Ecko configuration key and is ignored",
      ]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("a retired key loads quietly while an unknown key still warns", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-retired-quiet-"));
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({
        ECHO_VOICE_SAY_NAME: true,
        ECKO_DEFAULT_TITLE: "Kept",
      }));
      const quiet = loadEckoConfigurationWithStatus({}, home);
      expect(quiet.env.ECKO_DEFAULT_TITLE).toBe("Kept");
      expect(quiet.config.retired).toEqual(["ECHO_VOICE_SAY_NAME"]);
      expect(quiet.config.ignored).toEqual([]);
      expect(warn).not.toHaveBeenCalled();

      writeFileSync(eckoConfigPath(home), JSON.stringify({
        ECHO_VOICE_SAY_NAME: true,
        NOT_A_KEY: true,
        ECKO_DEFAULT_TITLE: "Kept",
      }));
      warn.mockClear();
      const mixed = loadEckoConfigurationWithStatus({}, home);
      expect(mixed.config.retired).toEqual(["ECHO_VOICE_SAY_NAME"]);
      expect(mixed.config.ignored).toEqual(["NOT_A_KEY"]);
      expect(mixed.config.errors).toEqual(["NOT_A_KEY is not an Ecko configuration key"]);
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0]?.[0]);
      expect(message).toContain("NOT_A_KEY is not an Ecko configuration key");
      expect(message).not.toContain("ECHO_VOICE_SAY_NAME");
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  // A configured port the bash surfaces cannot target is a permanent split-brain:
  // the daemon binds it, every CLI and health probe stays on 3246. 0 is the
  // sharpest case - an ephemeral bind has no address to hand a CLI at all.
  test("a configured PORT outside 1-65535 is rejected, including 0", () => {
    expect(validateEckoConfig({ PORT: 0 })).toHaveLength(1);
    expect(validateEckoConfig({ PORT: "0" })).toHaveLength(1);
    expect(validateEckoConfig({ PORT: 65536 })).toHaveLength(1);
    expect(validateEckoConfig({ PORT: -1 })).toHaveLength(1);
    expect(validateEckoConfig({ PORT: true })).toHaveLength(1);
    expect(validateEckoConfig({ PORT: "not-a-port" })).toHaveLength(1);
    expect(validateEckoConfig({ PORT: 1 })).toEqual([]);
    expect(validateEckoConfig({ PORT: "8888" })).toEqual([]);
    expect(validateEckoConfig({ PORT: 65535 })).toEqual([]);
  });

  // Every spelling below is in range for at least one reader and a different
  // port (or 0) for another: Number() reads the radix prefixes that base-10
  // parsing stops at, and bash reads a leading-zero operand as octal. Only
  // canonical decimal resolves identically in all three.
  test("a configured PORT must be canonical decimal, not another numeric spelling", () => {
    for (const port of ["0x0C9E", "0b1100100", "0o6246", "1e4", "03246", "+3246", "3246.5", " ", ""]) {
      expect(validateEckoConfig({ PORT: port })).toHaveLength(1);
    }
    // Padding is rejected in both positions. The shell reader captures the value
    // whole and cannot trim, so tolerating it on this side is what put the daemon
    // on a port every CLI surface reported as down.
    for (const port of [" 3246 ", "3246 ", " 3246", "\t3246"]) {
      expect(validateEckoConfig({ PORT: port })).toHaveLength(1);
    }
    expect(validateEckoConfig({ PORT: "3246" })).toEqual([]);
    expect(validateEckoConfig({ PORT: 3246 })).toEqual([]);
  });

  test("a PORT spelled in a radix the daemon cannot parse is dropped, not silently bound", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-hex-port-"));
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({ PORT: "0x0C9E", ECKO_DEFAULT_TITLE: "Kept" }));

      const { env, config } = loadEckoConfigurationWithStatus({}, home);
      expect(env.PORT).toBeUndefined();
      expect(env.ECKO_DEFAULT_TITLE).toBe("Kept");
      expect(config.ignored).toEqual(["PORT"]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("a configured PORT of 0 is dropped and reported, leaving the daemon on 3246", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-zero-port-"));
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({ PORT: 0, ECKO_DEFAULT_TITLE: "Kept" }));

      const { env, config } = loadEckoConfigurationWithStatus({}, home);
      expect(env.PORT).toBeUndefined();
      expect(env.ECKO_DEFAULT_TITLE).toBe("Kept");
      expect(config.ignored).toEqual(["PORT"]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  // Lockstep in BOTH directions. A schema key missing from ECKO_CONFIG_KEYS is
  // the worse half: the daemon would call the user's own documented setting "not
  // an Ecko configuration key" and drop it at runtime.
  test("the checked-in schema and ECKO_CONFIG_KEYS describe exactly the same keys", () => {
    const schema = JSON.parse(readFileSync("shared/config-schema.json", "utf8"));
    expect(schema.additionalProperties).toBe(false);
    expect(schema.properties.PORT.default).toBe(3246);
    // The declared grammar is what config.json validation enforces and what
    // scripts/ecko-port.sh accepts - all three must agree or the daemon and the
    // CLI end up on different ports. `minimum`/`maximum` are numeric keywords
    // and say nothing about the string form, so that branch carries the pattern.
    // Compared against the live regex, not a copy of it: the schema is what a
    // user validating their config with a standard tool sees, so widening the
    // grammar without widening the schema has to fail here.
    const [numeric, text] = schema.properties.PORT.anyOf;
    expect(numeric).toEqual({ type: "integer", minimum: MIN_CONFIG_PORT, maximum: MAX_CONFIG_PORT });
    expect(text).toEqual({ type: "string", pattern: CANONICAL_DECIMAL.source });
    expect(schema.properties.ELEVENLABS_API_KEY).toBeUndefined();
    for (const key of ECKO_CONFIG_KEYS) expect(schema.properties[key]).toBeDefined();
    for (const key of Object.keys(schema.properties)) expect(ECKO_CONFIG_KEYS.has(key)).toBe(true);
  });

  // The third home for the same bounds. The shell helper cannot import them, so
  // pin its literals here: a range only two of the three readers agree on is the
  // daemon and the CLI landing on different ports.
  test("scripts/ecko-port.sh enforces the same port range", () => {
    const helper = readFileSync("scripts/ecko-port.sh", "utf8");
    expect(helper).toContain(`[ "$port" -ge ${MIN_CONFIG_PORT} ]`);
    expect(helper).toContain(`[ "$port" -le ${MAX_CONFIG_PORT} ]`);
  });
});

// The default (no-argument) resolution is cached per process behind a signature
// of every ambient input. A missing input or an ambiguous encoding serves one
// environment state another state's files; a shared status object lets one
// caller corrupt what every later caller sees.
describe("Echo to Ecko compatibility - ECHO_* and ~/.config/echo for one release", () => {
  function scratchHome(prefix: string): string {
    return mkdtempSync(join(tmpdir(), prefix));
  }

  test("config.json ECHO_* keys resolve to their ECKO_* names and are reported", () => {
    const home = scratchHome("ecko-legacy-json-");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({ ECHO_VOICE_TITLE: "Old name", ECKO_DEFAULT_TITLE: "New name" }));
      const { env, config } = loadEckoConfigurationWithStatus({}, home);
      expect(env.ECKO_VOICE_TITLE).toBe("Old name");
      expect(env.ECKO_DEFAULT_TITLE).toBe("New name");
      expect(config.configured).toEqual(["ECKO_DEFAULT_TITLE", "ECKO_VOICE_TITLE"]);
      expect(config.legacyKeys).toEqual(["ECHO_VOICE_TITLE"]);
      expect(config.ignored).toEqual([]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("ECHO_VOICE_TITLE → ECKO_VOICE_TITLE"));
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("an ECKO_* key beats its ECHO_* alias in the same config.json", () => {
    const home = scratchHome("ecko-legacy-both-");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(eckoConfigPath(home), JSON.stringify({ ECHO_VOICE_ID: "old", ECKO_VOICE_ID: "new" }));
      const { env, config } = loadEckoConfigurationWithStatus({}, home);
      expect(env.ECKO_VOICE_ID).toBe("new");
      expect(config.legacyKeys).toEqual(["ECHO_VOICE_ID"]);
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("a process ECHO_* value fills its ECKO_* key and warns once as deprecated", () => {
    const home = scratchHome("ecko-legacy-env-");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { env, config } = loadEckoConfigurationWithStatus(
        { ECHO_VOICE_PERSONA_NAME: "Old", ECHO_VOICE_ID: "old-id", ECKO_VOICE_ID: "new-id" },
        home,
      );
      expect(env.ECKO_VOICE_PERSONA_NAME).toBe("Old");
      expect(env.ECKO_VOICE_ID).toBe("new-id");
      expect(config.deprecatedEnvironment).toEqual(["ECHO_VOICE_ID", "ECHO_VOICE_PERSONA_NAME", "ECKO_VOICE_ID"]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("ECHO_VOICE_PERSONA_NAME → ECKO_VOICE_PERSONA_NAME"));
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("~/.config/echo/config.json is read while ~/.config/ecko/config.json is missing", () => {
    const home = scratchHome("ecko-legacy-dir-");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      mkdirSync(join(home, ".config", "echo"), { recursive: true });
      writeFileSync(join(home, ".config", "echo", "config.json"), JSON.stringify({ ECHO_DEFAULT_TITLE: "From echo" }));
      expect(eckoConfigPath(home)).toBe(join(home, ".config", "echo", "config.json"));
      expect(loadEckoConfiguration({}, home).ECKO_DEFAULT_TITLE).toBe("From echo");

      mkdirSync(join(home, ".config", "ecko"), { recursive: true });
      writeFileSync(join(home, ".config", "ecko", "config.json"), JSON.stringify({ ECKO_DEFAULT_TITLE: "From ecko" }));
      expect(eckoConfigPath(home)).toBe(join(home, ".config", "ecko", "config.json"));
      expect(loadEckoConfiguration({}, home).ECKO_DEFAULT_TITLE).toBe("From ecko");
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("ECHO_CONFIG_FILE and ECHO_ENV_PATHS still select files", () => {
    const home = scratchHome("ecko-legacy-selectors-");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const configFile = join(home, "picked.json");
      const envFile = join(home, "picked.env");
      writeFileSync(configFile, JSON.stringify({ ECKO_DEFAULT_TITLE: "Picked" }));
      writeFileSync(envFile, "ECHO_VOICE_TITLE=Dotenv\n");
      expect(eckoConfigPath(home, { ECHO_CONFIG_FILE: configFile })).toBe(configFile);
      expect(eckoConfigPath(home, { ECHO_CONFIG_FILE: configFile, ECKO_CONFIG_FILE: join(home, "new.json") }))
        .toBe(join(home, "new.json"));
      const env = loadEckoConfiguration({ ECHO_CONFIG_FILE: configFile, ECHO_ENV_PATHS: envFile }, home);
      expect(env.ECKO_DEFAULT_TITLE).toBe("Picked");
      expect(env.ECKO_VOICE_TITLE).toBe("Dotenv");
    } finally {
      warn.mockRestore();
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("core resolveEckoEnv falls back to a live ECHO_* value", () => {
    const saved = process.env.ECHO_SAY_BIN;
    try {
      primeEckoFileEnv({}, false);
      process.env.ECHO_SAY_BIN = "/scratch/legacy-say";
      expect(resolveEckoEnv("ECKO_SAY_BIN")).toBe("/scratch/legacy-say");
      process.env.ECKO_SAY_BIN = "/scratch/new-say";
      expect(resolveEckoEnv("ECKO_SAY_BIN")).toBe("/scratch/new-say");
    } finally {
      delete process.env.ECKO_SAY_BIN;
      if (saved === undefined) delete process.env.ECHO_SAY_BIN;
      else process.env.ECHO_SAY_BIN = saved;
      primeEckoFileEnv(undefined);
    }
  });
});

describe("default-resolution cache", () => {
  function withSavedEnv(keys: string[], run: () => void): void {
    const saved = keys.map((key) => [key, process.env[key]] as const);
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      run();
    } finally {
      warn.mockRestore();
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  // HOME positions config.json and the legacy dotenv paths, so a process that
  // repoints it must get a fresh read, never the previous home's cached files.
  test("changing HOME invalidates the cached default resolution", () => {
    const dir = mkdtempSync(join(tmpdir(), "ecko-cache-home-"));
    withSavedEnv(["HOME", "ECKO_CONFIG_FILE"], () => {
      try {
        const configFile = join(dir, "config.json");
        writeFileSync(configFile, JSON.stringify({ ECKO_DEFAULT_TITLE: "First" }));
        process.env.ECKO_CONFIG_FILE = configFile;
        expect(loadEckoConfiguration().ECKO_DEFAULT_TITLE).toBe("First");

        writeFileSync(configFile, JSON.stringify({ ECKO_DEFAULT_TITLE: "Second" }));
        process.env.HOME = join(dir, "elsewhere");
        expect(loadEckoConfiguration().ECKO_DEFAULT_TITLE).toBe("Second");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  // A value that embeds another KEY= pair must not collide two different
  // environment states into one signature (the separator is NUL, which an
  // environment value can never contain - a space or "=" can).
  test("a value embedding another KEY= pair cannot collide two environment states", () => {
    withSavedEnv(["ECKO_DEFAULT_TITLE", "ECKO_VOICE_TITLE"], () => {
      process.env.ECKO_DEFAULT_TITLE = "One ECKO_VOICE_TITLE=Two";
      delete process.env.ECKO_VOICE_TITLE;
      const first = loadEckoConfigurationWithStatus();
      expect(first.env.ECKO_VOICE_TITLE).toBeUndefined();
      expect(first.config.deprecatedEnvironment).not.toContain("ECKO_VOICE_TITLE");

      process.env.ECKO_DEFAULT_TITLE = "One";
      process.env.ECKO_VOICE_TITLE = "Two";
      const second = loadEckoConfigurationWithStatus();
      expect(second.env.ECKO_VOICE_TITLE).toBe("Two");
      expect(second.config.deprecatedEnvironment).toContain("ECKO_VOICE_TITLE");
    });
  });

  // The env is copied on a cache hit for exactly this reason; the status and
  // its arrays get the same treatment or GET /health serves the corruption.
  test("mutating a returned status cannot poison the cached resolution", () => {
    withSavedEnv(["ECKO_DEFAULT_TITLE"], () => {
      process.env.ECKO_DEFAULT_TITLE = "Cached";
      const first = loadEckoConfigurationWithStatus();
      first.config.present = !first.config.present;
      first.config.path = "poisoned";
      first.config.ignored.push("POISON");
      first.config.retired.push("POISON");
      first.config.errors.push("poison");
      first.config.configured.push("POISON");
      first.config.deprecatedEnvironment.push("POISON");

      const second = loadEckoConfigurationWithStatus();
      expect(second.config).not.toBe(first.config);
      expect(second.config.path).not.toBe("poisoned");
      expect(second.config.ignored).not.toContain("POISON");
      expect(second.config.retired).not.toContain("POISON");
      expect(second.config.errors).not.toContain("poison");
      expect(second.config.configured).not.toContain("POISON");
      expect(second.config.deprecatedEnvironment).not.toContain("POISON");
    });
  });
});
