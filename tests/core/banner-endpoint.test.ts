// POST /banner + GET /health `banner` and `visual`: the daemon end of
// `cli/echo banner` and the menu bar's Notifications switch. Runs on the
// ephemeral PORT=0 singleton with its own scratch banner file.
process.env.PORT = "0";

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import * as realChildProcess from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitFor } from "./poll";

let bannerSpawns = 0;

mock.module("node:child_process", () => ({
  ...realChildProcess,
  default: "default" in realChildProcess ? realChildProcess.default : realChildProcess,
  spawn: (_command: string, args: string[] = []) => {
    if (String(args[1]).includes("display notification")) bannerSpawns++;
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      stdin: { write() {}, end() {} },
      kill() {},
      pid: 4242,
    });
    queueMicrotask(() => child.emit("exit", 0));
    return child;
  },
}));

const TMP = mkdtempSync(join(tmpdir(), "banner-ep-"));
const BANNER_PATH = join(TMP, "banner.json");
process.env.ECHO_BANNER_STATE_PATH = BANNER_PATH;
process.env.ECHO_FEEDBACK_STATE_PATH = join(TMP, "feedback.json");
process.env.ECHO_AUDIO_CACHE_DIR ??= join(TMP, "audio-cache");

const { server } = await import("../../core/server.ts");
const PORT = server.port;

let bucket = 0;
let client = "";

beforeEach(() => {
  client = `banner-endpoint-test-${bucket++}`;
  bannerSpawns = 0;
  if (existsSync(BANNER_PATH)) rmSync(BANNER_PATH);
});

afterAll(() => {
  rmSync(TMP, { recursive: true, force: true });
});

function post(path: string, body: string): Promise<Response> {
  return fetch(`http://localhost:${PORT}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": client },
    body,
  });
}

async function health(): Promise<Record<string, any>> {
  const res = await fetch(`http://localhost:${PORT}/health`);
  return (await res.json()) as Record<string, any>;
}

describe("POST /banner", () => {
  test("off persists, /health reports it, and a notify skips the banner as disabled", async () => {
    const res = await post("/banner", JSON.stringify({ enabled: false }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: false });
    expect(JSON.parse(readFileSync(BANNER_PATH, "utf-8"))).toEqual({ enabled: false });
    expect((await health()).banner).toEqual({ enabled: false });

    expect((await post("/notify", JSON.stringify({ message: "quiet", voice_enabled: false }))).status).toBe(202);
    const h = await health();
    expect(h.visual?.outcome).toBe("disabled");
    expect(bannerSpawns).toBe(0);
  });

  test("on posts the banner and /health records posted", async () => {
    await post("/banner", JSON.stringify({ enabled: true }));
    expect((await post("/notify", JSON.stringify({ message: "loud", voice_enabled: false }))).status).toBe(202);
    await waitFor(() => bannerSpawns === 1);
    await Bun.sleep(20);
    expect((await health()).visual?.outcome).toBe("posted");
    expect((await health()).banner).toEqual({ enabled: true });
  });

  test("a missing file reads as on; a non-boolean body is a 400 and changes nothing", async () => {
    expect((await health()).banner).toEqual({ enabled: true });
    expect((await post("/banner", JSON.stringify({ enabled: "no" }))).status).toBe(400);
    expect((await post("/banner", "{nope")).status).toBe(400);
    expect(existsSync(BANNER_PATH)).toBe(false);
  });

  test("POST /feedback persists and /health reports it", async () => {
    const res = await post("/feedback", JSON.stringify({ enabled: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ enabled: true });
    expect((await health()).feedback).toEqual({ enabled: true });
    await post("/feedback", JSON.stringify({ enabled: false }));
    expect((await health()).feedback).toEqual({ enabled: false });
    expect((await post("/feedback", JSON.stringify({ enabled: 1 }))).status).toBe(400);
  });

  test("a cross-origin write is rejected", async () => {
    const res = await fetch(`http://localhost:${PORT}/banner`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ enabled: false }),
    });
    expect(res.status).toBe(403);
    expect(existsSync(BANNER_PATH)).toBe(false);
  });
});
