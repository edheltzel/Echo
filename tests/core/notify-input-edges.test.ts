process.env.PORT = "0";

import { describe, expect, test } from "bun:test";

const { server } = await import("../../core/server.ts");
const PORT = server.port;

let bucket = 0;

function post(path: string, body: string): Promise<Response> {
  return fetch(`http://localhost:${PORT}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": `notify-input-edges-${bucket++}` },
    body,
  });
}

describe("hostile notify and mute bodies", () => {
  test("a message with control characters is accepted, not a 500", async () => {
    const res = await post("/notify", JSON.stringify({ message: "a\u0000b\u0007c", title: "t\u0000", voice_enabled: false }));
    expect(res.status).toBe(202);
  });

  test("a message that is only markers is a 400, not an empty spoken line", async () => {
    expect((await post("/notify", JSON.stringify({ message: "[x] [🎯 focused]" }))).status).toBe(400);
    expect((await post("/notify/personality", JSON.stringify({ message: "[x]" }))).status).toBe(400);
  });

  test("a 404 lists every endpoint the daemon serves", async () => {
    const res = await post("/nope", "{}");
    expect(res.status).toBe(404);
    const { supported_endpoints } = await res.json();
    for (const route of ["POST /banner", "POST /feedback", "GET /events", "GET /dashboard", "GET /voices", "POST /mute", "POST /mode"]) {
      expect(supported_endpoints).toContain(route);
    }
    const text = await (await fetch(`http://localhost:${PORT}/nope`)).text();
    for (const route of ["/banner", "/feedback", "/events", "/dashboard", "/mode"]) {
      expect(text).toContain(route);
    }
  });

  test("malformed JSON on /notify is a 400", async () => {
    expect((await post("/notify", "{")).status).toBe(400);
    expect((await post("/notify/personality", "{")).status).toBe(400);
  });

  test("a JSON null body is a 400 on /notify and /mute", async () => {
    expect((await post("/notify", "null")).status).toBe(400);
    expect((await post("/notify/personality", "null")).status).toBe(400);
    expect((await post("/mute", "null")).status).toBe(400);
  });

  test("a capture reservation on a voice-disabled line is a 400", async () => {
    const res = await post("/notify", JSON.stringify({
      message: "q", voice_enabled: false,
      capture_reservation: { reservation_id: "edge-1", owner_pid: process.pid, lease_ms: 1000 },
    }));
    expect(res.status).toBe(400);
  });

  test("an out-of-range mute duration is a 400 that names the field", async () => {
    const res = await post("/mute", JSON.stringify({ muted: true, duration_minutes: 1e300 }));
    expect(res.status).toBe(400);
    expect((await res.json()).message).toContain("duration_minutes");
  });
});
