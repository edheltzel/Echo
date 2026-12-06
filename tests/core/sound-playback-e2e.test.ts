// Notification sounds and audio feedback through a real isolated daemon: the
// player binaries are scratch recorders, so the order and choice of every
// sound and spoken line is observed without a single sound reaching a speaker.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SCRATCH = mkdtempSync(join(tmpdir(), "ecko-sound-e2e-"));
const PLAYED = join(SCRATCH, "played.log");
let daemon: ReturnType<typeof Bun.spawn> | null = null;
let base = "";
let session = 0;

function recorder(name: string): string {
  const path = join(SCRATCH, `fake-${name}`);
  writeFileSync(path, `#!/bin/bash\nprintf '%s %s\\n' ${name} "$*" >> "${PLAYED}"\n`);
  chmodSync(path, 0o755);
  return path;
}

async function until(cond: () => boolean | Promise<boolean>, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await cond())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await Bun.sleep(25);
  }
}

function played(): string[] {
  try {
    return readFileSync(PLAYED, "utf-8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

async function notify(slot: string): Promise<void> {
  writeFileSync(PLAYED, "");
  const res = await post("/notify", { message: "Ecko Test engaged. Beep, boop, bop.", slot, session_id: `s${session++}` });
  expect(res.status).toBe(202);
  const before = Date.now();
  await until(async () => {
    const h = await (await fetch(`${base}/health`)).json();
    return h.play_queue.depth === 0 && h.play_queue.in_flight_ms === null && Date.now() - before > 150;
  }, 10_000, "queue drained");
}

beforeAll(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port;
  probe.stop(true);
  base = `http://localhost:${port}`;
  const voices = JSON.parse(readFileSync(join(ROOT, "core", "voices.json"), "utf-8"));
  voices.providers.edgetts.enabled = false;
  voices.defaultProvider = "say";
  voices.fallbackOrder = ["say"];
  writeFileSync(join(SCRATCH, "voices.json"), JSON.stringify(voices));
  copyFileSync(join(ROOT, "core", "pronunciations.json"), join(SCRATCH, "pronunciations.json"));
  const config: Record<string, unknown> = { PORT: port, ECKO_AUTOMATION_ENV: "", VOICES_PATH: join(SCRATCH, "voices.json") };
  for (const [key, file] of Object.entries({
    ECKO_MUTE_STATE_PATH: "mute.json", ECKO_MODE_STATE_PATH: "mode.json", ECKO_BANNER_STATE_PATH: "banner.json",
    ECKO_FEEDBACK_STATE_PATH: "feedback.json", ECKO_CAPTURE_STATE_PATH: "rec.json", ECKO_PLAYBACK_STATE_PATH: "playback.json",
    ECKO_AUDIO_CACHE_DIR: "audio-cache", ECKO_AUDIO_LIFECYCLE_LOG: "lifecycle.jsonl", ECKO_RESOLUTION_LOG: "resolution.jsonl",
    ECKO_VOICE_EVENTS_LOG: "voice-events.jsonl", ECKO_TTS_CACHE_DIR: "tts-cache",
  })) config[key] = join(SCRATCH, file);
  config.ECKO_SAY_BIN = recorder("say");
  config.ECKO_AFPLAY_BIN = recorder("afplay");
  config.ECKO_OSASCRIPT_BIN = "/usr/bin/true";
  writeFileSync(join(SCRATCH, "config.json"), JSON.stringify(config));
  daemon = Bun.spawn(["bun", join(ROOT, "core", "server.ts")], {
    env: { ...process.env, ECKO_CONFIG_FILE: join(SCRATCH, "config.json"), PORT: undefined },
    stdout: "ignore",
    stderr: "ignore",
  });
  await until(async () => (await fetch(`${base}/health`).catch(() => null))?.ok === true, 15_000, "daemon up");
}, 20_000);

afterAll(async () => {
  daemon?.kill();
  await daemon?.exited;
  rmSync(SCRATCH, { recursive: true, force: true });
});

describe("sounds mode and audio feedback, end to end", () => {
  test("sounds mode plays the slot sound and speaks nothing", async () => {
    await post("/mode", { mode: "sounds" });
    await notify("done");
    expect(played()).toHaveLength(1);
    expect(played()[0]).toMatch(/^afplay .*sounds\/done\.wav$/);
  });

  test("feedback in sounds mode does not double the sound", async () => {
    await post("/feedback", { enabled: true });
    await notify("request");
    expect(played()).toHaveLength(1);
    expect(played()[0]).toMatch(/^afplay .*sounds\/request\.wav$/);
  });

  test("feedback in speech mode plays the slot sound, then speaks", async () => {
    await post("/mode", { mode: "speech" });
    await notify("generic");
    expect(played()).toHaveLength(2);
    expect(played()[0]).toMatch(/^afplay .*sounds\/generic\.wav$/);
    expect(played()[1]).toMatch(/^say .*Ecko Test engaged/);
  });

  test("a speaker mute plays the sound instead of speaking", async () => {
    await post("/feedback", { enabled: false });
    await post("/mute", { muted: true, scope: "tts" });
    await notify("done");
    expect(played()).toHaveLength(1);
    expect(played()[0]).toMatch(/^afplay .*sounds\/done\.wav$/);
  });

  test("a full mute and silent mode make no sound at all", async () => {
    await post("/mute", { muted: true, scope: "all" });
    await notify("done");
    expect(played()).toEqual([]);
    await post("/mute", { muted: false });
    await post("/mode", { mode: "silent" });
    await notify("done");
    expect(played()).toEqual([]);
  });

  test("replay speaks in sounds mode without a sound", async () => {
    await post("/mode", { mode: "speech" });
    await notify("done");
    await post("/mode", { mode: "sounds" });
    writeFileSync(PLAYED, "");
    expect((await post("/replay", {})).status).toBe(202);
    await until(() => played().length > 0, 10_000, "replay spoken");
    await Bun.sleep(300);
    expect(played()).toHaveLength(1);
    expect(played()[0]).toMatch(/^say .*Ecko Test engaged/);
  });
});
