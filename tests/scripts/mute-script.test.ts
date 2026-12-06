// Issue #83 - scripts/mute.sh: one-command mute control.
//
// Thin curl wrapper over POST /mute and GET /health, exercised against the
// shared ephemeral test daemon (PORT=0 harness pattern).
process.env.PORT = "0";

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TMP = mkdtempSync(join(tmpdir(), "mute-sh-"));
const MUTE_PATH = join(TMP, "mute.json");
process.env.ECHO_MUTE_STATE_PATH = MUTE_PATH;
process.env.ECHO_AUDIO_CACHE_DIR ??= join(TMP, "audio-cache");

const { readMuteState, writeMuteState } = await import("../../core/mute.ts");
const { server } = await import("../../core/server.ts");
const PORT = String((server as any).port);

async function runMute(args: string[], port: string = PORT) {
  const proc = Bun.spawn(["/bin/bash", "scripts/mute.sh", ...args], {
    env: { ...process.env, PORT: port },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

beforeEach(() => {
  if (existsSync(MUTE_PATH)) rmSync(MUTE_PATH);
});

afterAll(() => {
  rmSync(TMP, { recursive: true, force: true });
});

describe("issue #83 - scripts/mute.sh", () => {
  test("on → daemon muted indefinitely", async () => {
    const result = await runMute(["on"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: ON");
    expect(result.stdout).toMatch(/Targets:.*speaker/i);
    expect(result.stdout).toMatch(/Targets:.*microphone/i);
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: true, muted_until: null, scope: "all" });
  });

  test("on 45 → duration passes through to a deadline", async () => {
    const before = Date.now();
    const result = await runMute(["on", "45"]);
    expect(result.exitCode).toBe(0);
    const state = readMuteState(MUTE_PATH);
    expect(state.muted).toBe(true);
    const deadline = Date.parse(state.muted_until!);
    expect(deadline).toBeGreaterThanOrEqual(before + 45 * 60_000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 45 * 60_000);
  });

  test("off → daemon unmuted", async () => {
    writeMuteState({ muted: true, muted_until: null, scope: "all" });
    const result = await runMute(["off"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: OFF");
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: false, muted_until: null, scope: "all" });
  });

  test("toggle → flips current state", async () => {
    writeMuteState({ muted: true, muted_until: null, scope: "all" });
    const result = await runMute(["toggle"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: OFF");
    expect(readMuteState(MUTE_PATH).muted).toBe(false);
  });

  test("toggle all → same flip as unscoped toggle (empty-body all)", async () => {
    writeMuteState({ muted: false, muted_until: null, scope: "all" });
    const result = await runMute(["toggle", "all"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: ON");
    expect(readMuteState(MUTE_PATH).muted).toBe(true);
  });

  test("status names the standing mute a snooze returns to", async () => {
    const until = new Date(Date.now() + 30 * 60_000).toISOString();
    for (const [resume, words] of [["mic", "microphone"], ["tts", "speaker"], ["all", "speaker, microphone"]] as const) {
      writeMuteState({ muted: true, muted_until: until, scope: "all", resume }, MUTE_PATH);
      const result = await runMute(["status"]);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(`Then: back to ${words} mute`);
    }
    writeMuteState({ muted: true, muted_until: until, scope: "all" }, MUTE_PATH);
    expect((await runMute(["status"])).stdout).not.toContain("Then:");
  });

  test("status → prints Mute: ON|OFF with the active targets", async () => {
    writeMuteState({ muted: true, muted_until: null, scope: "all" });
    const result = await runMute(["status"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: ON");
    expect(result.stdout).toMatch(/Targets:.*speaker/i);
    expect(result.stdout).toMatch(/Targets:.*microphone/i);
  });

  test("on 007 → leading zeros normalized, valid JSON body, 7-minute mute", async () => {
    const result = await runMute(["on", "007"]);
    expect(result.exitCode).toBe(0);
    const state = readMuteState(MUTE_PATH);
    expect(state.muted).toBe(true);
    const deadline = Date.parse(state.muted_until!);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 7 * 60_000);
    expect(deadline).toBeGreaterThan(Date.now() + 6 * 60_000);
  });

  test("invalid minutes argument → usage error, no request", async () => {
    const result = await runMute(["on", "soon"]);
    expect(result.exitCode).not.toBe(0);
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: false, muted_until: null, scope: "all" });
  });

  test("unknown command → usage error", async () => {
    const result = await runMute(["loud"]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.toLowerCase()).toContain("usage");
  });

  test("daemon down → clear error, non-zero exit", async () => {
    // Port 1 is never the daemon; connection is refused immediately.
    const result = await runMute(["status"], "1");
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("not reachable");
    expect(result.stderr).toContain(":1");
    expect(result.stderr).toMatch(/cli\/echo doctor|echo doctor/);
    expect(result.stderr).toMatch(/start\.sh|echo install/);
    expect(result.stderr).toMatch(/config\.json/);
  });
});

describe("FM-446 - scripts/mute.sh scopes", () => {
  test("on tts → speaker mute", async () => {
    const result = await runMute(["on", "tts"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: ON");
    expect(result.stdout).toMatch(/Targets:.*speaker/i);
    expect(result.stdout).not.toMatch(/Targets:.*microphone/i);
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: true, muted_until: null, scope: "tts" });
  });

  test("on mic → mic mute, speaker flag false", async () => {
    const result = await runMute(["on", "mic"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: ON");
    expect(result.stdout).toMatch(/Targets:.*microphone/i);
    expect(result.stdout).not.toMatch(/Targets:.*speaker/i);
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: false, muted_until: null, scope: "mic" });
  });

  test("on tts 12 → timed tts mute", async () => {
    const before = Date.now();
    const result = await runMute(["on", "tts", "12"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Mute: ON");
    expect(result.stdout).toMatch(/Targets:.*speaker/i);
    expect(result.stdout).toMatch(/Until:/);
    const state = readMuteState(MUTE_PATH);
    expect(state.scope).toBe("tts");
    expect(state.muted).toBe(true);
    expect(Date.parse(state.muted_until!)).toBeGreaterThanOrEqual(before + 12 * 60_000);
  });
});

describe("FM-601 - scripts/mute.sh daemon HTTP errors", () => {
  test("HTTP 4xx → rejected message includes status, body, and a fix hint", async () => {
    const stub = Bun.serve({
      port: 0,
      fetch() {
        return new Response(
          JSON.stringify({ status: "error", message: "Invalid body: 'muted' must be a boolean" }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      },
    });
    try {
      const result = await runMute(["toggle", "all"], String(stub.port));
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain("HTTP 400");
      expect(result.stderr).toContain("Invalid body");
      expect(result.stderr).toMatch(/cli\/echo update|echo update|staged payload/);
      expect(result.stderr).not.toContain("not reachable");
    } finally {
      stub.stop(true);
    }
  });
});

describe("ATL-ECHO-SNOOZE-DASH-01 - scripts/mute.sh until", () => {
  test("until HH:MM → future muted_until, scope all, local Until line", async () => {
    const result = await runMute(["until", "23:59"]);
    expect(result.exitCode).toBe(0);
    const state = readMuteState(MUTE_PATH);
    expect(state).toMatchObject({ muted: true, scope: "all" });
    expect(Date.parse(state.muted_until!)).toBeGreaterThan(Date.now());
    expect(Date.parse(state.muted_until!) - Date.now()).toBeLessThanOrEqual(24 * 3600_000);
    expect(result.stdout).toMatch(/Until: \w{3} \d{1,2}:59 PM \(/);
  });

  // Scope pass-through (`until HH:MM tts`) is covered at the endpoint level:
  // this file's daemon bucket is already near the 10/min /mute limit.

  test("bad time → exit 2, state untouched", async () => {
    for (const bad of [["until", "25:00"], ["until", "soon"], ["until"], ["until", "10:00", "bogus"]]) {
      const result = await runMute(bad);
      expect(result.exitCode).toBe(2);
      expect(existsSync(MUTE_PATH)).toBe(false);
    }
  });
});
