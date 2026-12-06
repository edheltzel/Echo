import { describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { resolveAudioLifecycleLogPath } from "../core/audio-log";
import { resolveCaptureStatePath } from "../core/capture-guard";
import { resolveEckoEnv } from "../core/env";
import { resolveMuteStatePath } from "../core/mute";
import { resolvePlaybackStatePath } from "../core/playback-state";
import { ttsCacheDir } from "../core/tts-cache";
import { eckoConfigPath } from "../shared/ecko-env";

const scratch = dirname(process.env.ECKO_CONFIG_FILE ?? "/");

describe("tests/preload.ts keeps every core default inside the scratch dir", () => {
  test("the preload scratch dir is a temp dir, not the operator's home", () => {
    expect(process.env.ECKO_CONFIG_FILE).toBeDefined();
    expect(scratch.startsWith(homedir())).toBe(false);
  });

  test.each([
    ["config.json", () => eckoConfigPath(homedir(), process.env)],
    ["mute state", () => resolveMuteStatePath()],
    ["capture state", () => resolveCaptureStatePath()],
    ["playback state", () => resolvePlaybackStatePath()],
    ["audio lifecycle log", () => resolveAudioLifecycleLogPath()],
    ["TTS cache", () => ttsCacheDir()],
    ["audio cache", () => resolveEckoEnv("ECKO_AUDIO_CACHE_DIR")],
    ["resolution log", () => resolveEckoEnv("ECKO_RESOLUTION_LOG")],
    ["mode state", () => resolveEckoEnv("ECKO_MODE_STATE_PATH")],
    ["banner state", () => resolveEckoEnv("ECKO_BANNER_STATE_PATH")],
    ["feedback state", () => resolveEckoEnv("ECKO_FEEDBACK_STATE_PATH")],
  ])("%s resolves under the scratch dir", (_label, resolve) => {
    const path = resolve();
    expect(typeof path).toBe("string");
    expect((path as string).startsWith(`${scratch}/`)).toBe(true);
  });

  test("no ECHO_* alias from the operator's shell survives into a test process", () => {
    expect(Object.keys(process.env).filter((name) => name.startsWith("ECHO_"))).toEqual([]);
  });
});
