process.env.PORT = "0";

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TMP = mkdtempSync(join(tmpdir(), "events-ep-"));
process.env.ECKO_MUTE_STATE_PATH = join(TMP, "mute.json");
process.env.ECKO_MODE_STATE_PATH = join(TMP, "mode.json");
process.env.ECKO_BANNER_STATE_PATH = join(TMP, "banner.json");
process.env.ECKO_FEEDBACK_STATE_PATH = join(TMP, "feedback.json");
process.env.ECKO_AUDIO_CACHE_DIR ??= join(TMP, "audio-cache");

const { server } = await import("../../core/server.ts");
const BASE = `http://127.0.0.1:${server.port}`;

afterAll(() => rmSync(TMP, { recursive: true, force: true }));

interface Stream {
  next(timeoutMs?: number): Promise<{ event: string; data: any }>;
  close(): void;
}

async function open(): Promise<{ res: Response; stream: Stream }> {
  const controller = new AbortController();
  const res = await fetch(`${BASE}/events`, { signal: controller.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const stream: Stream = {
    async next(timeoutMs = 3000) {
      const deadline = Date.now() + timeoutMs;
      while (true) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const lines = block.split("\n");
          const event = lines.find((l) => l.startsWith("event: "))?.slice(7);
          const data = lines.find((l) => l.startsWith("data: "))?.slice(6);
          if (!event || data === undefined) continue;
          return { event, data: JSON.parse(data) };
        }
        const left = deadline - Date.now();
        if (left <= 0) throw new Error("no event in time");
        const chunk = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no event in time")), left)),
        ]);
        if (chunk.done) throw new Error("stream ended");
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    },
    close() { controller.abort(); },
  };
  return { res, stream };
}

const post = (path: string, body: unknown) =>
  fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("GET /events", () => {
  test("sends the health state on connect", async () => {
    const { res, stream } = await open();
    try {
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      const first = await stream.next();
      expect(first.event).toBe("state");
      expect(first.data.status).toBe("healthy");
      expect(first.data.mute).toBeDefined();
      expect(first.data.feedback).toBeDefined();
    } finally {
      stream.close();
    }
  });

  test("pushes a new state after each control write", async () => {
    const { stream } = await open();
    try {
      await stream.next();
      expect((await post("/mode", { mode: "sounds" })).status).toBe(200);
      expect((await stream.next()).data.mode).toBe("sounds");
      expect((await post("/feedback", { enabled: true })).status).toBe(200);
      expect((await stream.next()).data.feedback).toEqual({ enabled: true });
      expect((await post("/banner", { enabled: false })).status).toBe(200);
      expect((await stream.next()).data.banner).toEqual({ enabled: false });
      expect((await post("/mute", { muted: true, scope: "tts" })).status).toBe(200);
      expect((await stream.next()).data.mute.scope).toBe("tts");
      await post("/mute", { muted: false });
      expect((await stream.next()).data.mute.muted).toBe(false);
      await post("/mode", { mode: "speech" });
      await stream.next();
    } finally {
      stream.close();
    }
  });

  test("a rejected write pushes nothing", async () => {
    const { stream } = await open();
    try {
      await stream.next();
      expect((await post("/mode", { mode: "loud" })).status).toBe(400);
      await expect(stream.next(1200)).rejects.toThrow("no event in time");
    } finally {
      stream.close();
    }
  });

  test("a timed mute expiring pushes the unmuted state", async () => {
    const { stream } = await open();
    try {
      await stream.next();
      writeFileSync(process.env.ECKO_MUTE_STATE_PATH!, JSON.stringify({
        muted: true, muted_until: new Date(Date.now() + 1500).toISOString(), scope: "all",
      }));
      let seen = await stream.next(3000);
      while (seen.data.mute.muted) seen = await stream.next(3000);
      expect(seen.data.mute).toEqual({ muted: false, muted_until: null, scope: "all" });
    } finally {
      stream.close();
    }
  });

  test("is loopback only and rejects a foreign Host header", async () => {
    const res = await fetch(`${BASE}/events`, { headers: { host: "evil.example" } });
    expect(res.status).toBe(403);
  });
});
