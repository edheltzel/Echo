import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadOmpVoiceConfig } from "../../../adapters/omp/config";

describe("omp voice config - notify endpoint resolution", () => {
  test("defaults to the local daemon", () => {
    expect(loadOmpVoiceConfig({}).endpoint).toBe("http://localhost:3246/notify");
  });

  test("default adapter reads the endpoint from config.json", () => {
    const scratch = mkdtempSync(join(tmpdir(), "ecko-omp-json-config-"));
    const configFile = join(scratch, "config.json");
    const previous = process.env.ECKO_CONFIG_FILE;
    try {
      writeFileSync(configFile, JSON.stringify({ ECKO_DAEMON_URL: "http://localhost:7788" }));
      process.env.ECKO_CONFIG_FILE = configFile;
      expect(loadOmpVoiceConfig().endpoint).toBe("http://localhost:7788/notify");
    } finally {
      if (previous === undefined) delete process.env.ECKO_CONFIG_FILE;
      else process.env.ECKO_CONFIG_FILE = previous;
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("honors ECKO_NOTIFY_URL and its legacy aliases verbatim", () => {
    expect(loadOmpVoiceConfig({ ECKO_NOTIFY_URL: "http://ecko.example/notify" }).endpoint).toBe(
      "http://ecko.example/notify",
    );
    expect(
      loadOmpVoiceConfig({ ATLAS_VOICE_NOTIFY_URL: "http://legacy.example/notify" }).endpoint,
    ).toBe("http://legacy.example/notify");
  });

  test("ECKO_DAEMON_URL retargets the notify endpoint, winning over ECKO_NOTIFY_URL", () => {
    expect(loadOmpVoiceConfig({ ECKO_DAEMON_URL: "http://localhost:8899" }).endpoint).toBe(
      "http://localhost:8899/notify",
    );
    expect(
      loadOmpVoiceConfig({
        ECKO_DAEMON_URL: "http://localhost:8899",
        ECKO_NOTIFY_URL: "http://ecko.example/notify",
      }).endpoint,
    ).toBe("http://localhost:8899/notify");
  });
});
