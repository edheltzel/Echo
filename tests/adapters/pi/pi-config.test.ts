import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadPiVoiceConfig,
  shouldSuppressVoice,
} from "../../../adapters/pi/config";
import { edgeRateFromSpeed } from "../../../core/edge-rate";
import { loadEckoEnvironment } from "../../../shared/ecko-env";

describe("Pi voice config", () => {
  test("uses safe defaults without host-specific settings", () => {
    const config = loadPiVoiceConfig({});
    expect(config.endpoint).toBe("http://localhost:3246/notify");
    expect(config.title).toBe("Pi Notification");
    expect(config.voiceEnabled).toBe(true);
    expect(config.personaName).toBe("Pi");
    expect(config.greetOnSessionStart).toBe(true);
  });

  test("default adapter reads config.json instead of process configuration", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-pi-json-config-"));
    const configFile = join(home, "config.json");
    const previous = process.env.ECKO_CONFIG_FILE;
    try {
      writeFileSync(configFile, JSON.stringify({
        ECKO_VOICE_PERSONA_NAME: "Configured",
        ECKO_VOICE_SUPPRESS: true,
      }));
      process.env.ECKO_CONFIG_FILE = configFile;

      expect(loadPiVoiceConfig().personaName).toBe("Configured");
      expect(shouldSuppressVoice({ mode: "tui", hasUI: true })).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.ECKO_CONFIG_FILE;
      else process.env.ECKO_CONFIG_FILE = previous;
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("loads persistent adapter identity through the shared compatibility resolver", () => {
    const home = mkdtempSync(join(tmpdir(), "ecko-pi-config-"));
    try {
      const configDir = join(home, ".config", "ecko");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(
        join(configDir, ".env"),
        'ECKO_VOICE_PERSONA_NAME=Atlas\nECHO_VOICE_CATCHPHRASE="Atlas online and standing by."\n',
      );

      const fromFile = loadPiVoiceConfig(loadEckoEnvironment({}, home));
      expect(fromFile.personaName).toBe("Atlas");

      const fromProcess = loadPiVoiceConfig(loadEckoEnvironment(
        { ECKO_VOICE_PERSONA_NAME: "Override" },
        home,
      ));
      expect(fromProcess.personaName).toBe("Override");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("defaults voice_id to the pi persona (distinct Pi voice, #76)", () => {
    // Resolves to agents.pi in core/voices.json (en-GB-RyanNeural), not the identity default.
    expect(loadPiVoiceConfig({}).voiceId).toBe("pi");
    // Explicitly injected values remain supported by the unit seam.
    expect(loadPiVoiceConfig({ ECKO_VOICE_ID: "custom" }).voiceId).toBe("custom");
  });

  test("default voice_id resolves against core/voices.json agents (cross-boundary contract, #76)", async () => {
    // Renaming/removing the agents.pi entry would silently revert Pi to the identity
    // voice at runtime while literal-string tests stay green - bind the two halves.
    const voices = await Bun.file(new URL("../../../core/voices.json", import.meta.url)).json();
    const defaultVoiceId = loadPiVoiceConfig({}).voiceId!;
    expect(Object.keys(voices.agents)).toContain(defaultVoiceId);
    expect(voices.agents[defaultVoiceId].edgetts.voice).toBe("en-GB-RyanNeural");
    // Speed 0.92 must convert to edge-tts rate -8% exactly (#81) - bind the data
    // to the daemon's conversion so a speed edit can't silently change the rate.
    expect(voices.agents[defaultVoiceId].edgetts.speed).toBe(0.92);
    expect(edgeRateFromSpeed(voices.agents[defaultVoiceId].edgetts.speed)).toBe("-8%");
  });

  test("suppresses headless run modes (Pi subagents run `pi --mode json -p`)", () => {
    expect(shouldSuppressVoice({ hasUI: false }, {})).toBe(true);
    expect(shouldSuppressVoice({ mode: "json" }, {})).toBe(true);
    expect(shouldSuppressVoice({ mode: "print" }, {})).toBe(true);
  });

  test("speaks in interactive run modes with a real UI", () => {
    expect(shouldSuppressVoice({ mode: "tui", hasUI: true }, {})).toBe(false);
    expect(shouldSuppressVoice({ mode: "rpc", hasUI: true }, {})).toBe(false);
  });

  test("supports emergency suppression regardless of run mode", () => {
    expect(shouldSuppressVoice({ mode: "tui", hasUI: true }, { ECKO_VOICE_SUPPRESS: "true" })).toBe(true);
  });

  test("reads canonical ECKO_* names first", () => {
    const config = loadPiVoiceConfig({
      ECKO_NOTIFY_URL: "http://ecko.example/notify",
      ECKO_VOICE_TITLE: "Ecko Title",
      ECKO_VOICE_ID: "voice-ecko",
      ECKO_VOICE_PERSONA_NAME: "Ecko",
    });
    expect(config.endpoint).toBe("http://ecko.example/notify");
    expect(config.title).toBe("Ecko Title");
    expect(config.voiceId).toBe("voice-ecko");
    expect(config.personaName).toBe("Ecko");
  });

  test("ECKO_DAEMON_URL retargets the notify endpoint, winning over ECKO_NOTIFY_URL", () => {
    // The adapter resolves through @ecko/shared/daemon-endpoints, so pointing a host
    // at a second instance (an isolated test daemon) is one variable, not a call site.
    expect(loadPiVoiceConfig({ ECKO_DAEMON_URL: "http://localhost:8899" }).endpoint).toBe(
      "http://localhost:8899/notify",
    );
    expect(
      loadPiVoiceConfig({
        ECKO_DAEMON_URL: "http://localhost:8899",
        ECKO_NOTIFY_URL: "http://ecko.example/notify",
      }).endpoint,
    ).toBe("http://localhost:8899/notify");
  });

  test("still honors deprecated legacy names through the injection seam", () => {
    // Old ATLAS_VOICE_* names keep working when the canonical ECKO_* name is unset.
    const config = loadPiVoiceConfig({
      ATLAS_VOICE_NOTIFY_URL: "http://legacy.example/notify",
      ATLAS_VOICE_TITLE: "Legacy Title",
    });
    expect(config.endpoint).toBe("http://legacy.example/notify");
    expect(config.title).toBe("Legacy Title");
    // Canonical wins over a legacy name when both are present.
    expect(
      loadPiVoiceConfig({ ECKO_VOICE_ID: "ecko-id", ATLAS_VOICE_ID: "atlas-id" }).voiceId,
    ).toBe("ecko-id");
    // Persona default is unchanged when no override is set.
    expect(loadPiVoiceConfig({}).personaName).toBe("Pi");
    // Emergency suppression also honors the legacy name.
    expect(shouldSuppressVoice({ mode: "tui", hasUI: true }, { ATLAS_VOICE_SUPPRESS: "true" })).toBe(true);
  });
});
