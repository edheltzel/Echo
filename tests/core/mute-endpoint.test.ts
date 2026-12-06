// Issue #83 - POST /mute endpoint + /health mute block.
//
// KTD4 semantics: an explicit JSON body sets state ({"muted": bool,
// "duration_minutes"?: n}); an EMPTY body toggles (one-keystroke hotkeys need
// no state knowledge). The response always returns the resulting state
// {muted, muted_until}. Invalid bodies → 400 with state untouched.
// KTD5: /health gains an additive mute block; nothing existing changes shape.
process.env.PORT = "0";

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import * as realChildProcess from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// --- spawn stub -------------------------------------------------------------
// The /notify flood below fires an accept-time banner per request; without a
// stub those are REAL osascript banners leaking out of the test run (and
// draining across sibling test files). Nothing here needs a real subprocess.
function stubSpawn(): any {
  const child: any = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = { write() {}, end() {} };
  child.kill = () => {};
  child.pid = 4242;
  queueMicrotask(() => child.emit("exit", 0));
  return child;
}

mock.module("node:child_process", () => ({
  ...realChildProcess,
  default: (realChildProcess as any).default ?? realChildProcess,
  spawn: () => stubSpawn(),
}));

const TMP = mkdtempSync(join(tmpdir(), "mute-ep-"));
const MUTE_PATH = join(TMP, "mute.json");
process.env.ECKO_MUTE_STATE_PATH = MUTE_PATH;
process.env.ECKO_AUDIO_CACHE_DIR ??= join(TMP, "audio-cache");

const { readMuteState, writeMuteState } = await import("../../core/mute.ts");
const { server } = await import("../../core/server.ts");
const PORT = (server as any).port;

// Per-test rate-limit bucket - the shared daemon caps requests per client IP
// (10/min), and this file alone exceeds that on one bucket.
let bucket = 0;
let HEADERS: Record<string, string>;

async function postMute(body?: string): Promise<Response> {
  return fetch(`http://localhost:${PORT}/mute`, { method: "POST", headers: HEADERS, body: body ?? "" });
}

beforeEach(() => {
  HEADERS = { "Content-Type": "application/json", "x-forwarded-for": `mute-endpoint-test-${bucket++}` };
  if (existsSync(MUTE_PATH)) rmSync(MUTE_PATH);
});

afterAll(() => {
  // Never stop the shared singleton server (#47 flake). Removing TMP leaves the
  // env path pointing at a missing file = unmuted for sibling test files.
  rmSync(TMP, { recursive: true, force: true });
});

describe("issue #83 - POST /mute explicit set", () => {
  test('{"muted": true} → indefinite mute, response reflects state', async () => {
    const res = await postMute(JSON.stringify({ muted: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ muted: true, muted_until: null, scope: "all" });
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: true, muted_until: null, scope: "all" });
  });

  test('{"muted": true, "duration_minutes": 30} → deadline ≈ now+30m', async () => {
    const before = Date.now();
    const res = await postMute(JSON.stringify({ muted: true, duration_minutes: 30 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.muted).toBe(true);
    const deadline = Date.parse(body.muted_until);
    expect(deadline).toBeGreaterThanOrEqual(before + 30 * 60_000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
  });

  test('{"muted": false} while timed-muted → unmuted, deadline cleared', async () => {
    writeMuteState({ muted: true, muted_until: new Date(Date.now() + 60_000).toISOString(), scope: "all" });
    const res = await postMute(JSON.stringify({ muted: false }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ muted: false, muted_until: null, scope: "all" });
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: false, muted_until: null, scope: "all" });
  });
});

describe("issue #83 - POST /mute empty-body toggle", () => {
  test("empty body twice → toggles on then off", async () => {
    const first = await postMute();
    expect(first.status).toBe(200);
    expect((await first.json()).muted).toBe(true);
    expect(readMuteState(MUTE_PATH).muted).toBe(true);

    const second = await postMute();
    expect(second.status).toBe(200);
    expect((await second.json()).muted).toBe(false);
    expect(readMuteState(MUTE_PATH).muted).toBe(false);
  });
});

describe("issue #83 - POST /mute invalid bodies → 400, state untouched", () => {
  const cases: [string, string][] = [
    ["non-boolean muted", JSON.stringify({ muted: "yes" })],
    ["missing muted key", JSON.stringify({ duration_minutes: 30 })],
    ["negative duration", JSON.stringify({ muted: true, duration_minutes: -5 })],
    ["NaN duration", JSON.stringify({ muted: true, duration_minutes: "soon" })],
    ["malformed JSON", "{nope"],
  ];

  for (const [name, body] of cases) {
    test(name, async () => {
      writeMuteState({ muted: true, muted_until: null, scope: "all" }); // pre-existing state
      const res = await postMute(body);
      expect(res.status).toBe(400);
      const err = await res.json();
      expect(err.status).toBe("error");
      // State untouched by the rejected request.
      expect(readMuteState(MUTE_PATH)).toEqual({ muted: true, muted_until: null, scope: "all" });
    });
  }
});

describe("issue #83 - /mute reliability under load and failure", () => {
  test("/mute is NOT starved by a /notify flood (dedicated rate-limit bucket)", async () => {
    // Exhaust one client's shared bucket with 10 notify-path requests, then
    // assert /mute from the same client still succeeds. Uses a dedicated
    // x-forwarded-for so the suite-wide 'localhost' bucket is untouched.
    const floodHeaders = { "Content-Type": "application/json", "x-forwarded-for": "mute-flood-test" };
    for (let i = 0; i < 10; i++) {
      await fetch(`http://localhost:${PORT}/notify`, {
        method: "POST",
        headers: floodHeaders,
        body: JSON.stringify({ message: "flood", voice_enabled: false }),
      });
    }
    // Bucket exhausted: an 11th notify-path request is rejected...
    const starved = await fetch(`http://localhost:${PORT}/notify`, {
      method: "POST",
      headers: floodHeaders,
      body: JSON.stringify({ message: "flood", voice_enabled: false }),
    });
    expect(starved.status).toBe(429);
    // ...but the mute control still works (its own `mute:` bucket).
    const res = await fetch(`http://localhost:${PORT}/mute`, {
      method: "POST",
      headers: floodHeaders,
      body: JSON.stringify({ muted: false }),
    });
    expect(res.status).toBe(200);
  });

  test("a loopback burst of control writes never locks the operator out of unmuting", async () => {
  const headers = { "Content-Type": "application/json", "x-forwarded-for": "mute-burst-test" };
  for (let i = 0; i < 12; i++) {
    await fetch(`http://localhost:${PORT}/mute`, { method: "POST", headers, body: "" });
  }
  const res = await fetch(`http://localhost:${PORT}/mute`, {
    method: "POST",
    headers,
    body: JSON.stringify({ muted: false }),
  });
  expect(res.status).toBe(200);
  });

  test("state-write failure → 500 with error shape (incl. request_id)", async () => {
    // Point the state path UNDER a regular file so mkdirSync throws ENOTDIR -
    // a non-validation failure that must map to 500, not 400.
    const blocker = join(TMP, "not-a-dir");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(blocker, "file");
    const saved = process.env.ECKO_MUTE_STATE_PATH;
    process.env.ECKO_MUTE_STATE_PATH = join(blocker, "mute.json");
    try {
      const res = await postMute(JSON.stringify({ muted: true }));
      expect(res.status).toBe(500);
      const err = await res.json();
      expect(err.status).toBe("error");
      expect(typeof err.request_id).toBe("string");
    } finally {
      process.env.ECKO_MUTE_STATE_PATH = saved;
    }
  });

  test("400 error body carries request_id (sibling-endpoint convention)", async () => {
    const res = await postMute("{nope");
    expect(res.status).toBe(400);
    const err = await res.json();
    expect(err.status).toBe("error");
    expect(typeof err.request_id).toBe("string");
  });
});

describe("issue #83 - /health mute block", () => {
  test("shows mute state in both states; existing fields unchanged", async () => {
    const unmuted = await (await fetch(`http://localhost:${PORT}/health`, { headers: HEADERS })).json();
    expect(unmuted.status).toBe("healthy");
    expect(unmuted.mute).toEqual({ muted: false, muted_until: null, scope: "all" });

    writeMuteState({ muted: true, muted_until: null, scope: "all" });
    const muted = await (await fetch(`http://localhost:${PORT}/health`, { headers: HEADERS })).json();
    expect(muted.mute).toEqual({ muted: true, muted_until: null, scope: "all" });

    // Additive only: every pre-mute field is still present.
    for (const key of ["status", "port", "providers", "fallbackOrder", "circuit_breakers", "activeProvider"]) {
      expect(muted).toHaveProperty(key);
      expect(unmuted).toHaveProperty(key);
    }
  });
});

describe("issue #83 - persistence across module re-read", () => {
  test("state set via endpoint is re-read from disk identically", async () => {
    await postMute(JSON.stringify({ muted: true, duration_minutes: 60 }));
    const onDisk = readMuteState(MUTE_PATH);
    expect(onDisk.muted).toBe(true);
    expect(typeof onDisk.muted_until).toBe("string");
  });
});

describe("FM-446 - POST /mute scopes", () => {
  test('{"muted": true, "scope": "tts"} → speaker mute, muted stays true', async () => {
    const res = await postMute(JSON.stringify({ muted: true, scope: "tts" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ muted: true, muted_until: null, scope: "tts" });
    const health = await (await fetch(`http://localhost:${PORT}/health`, { headers: HEADERS })).json();
    expect(health.mute).toEqual({ muted: true, muted_until: null, scope: "tts" });
  });

  test('{"muted": true, "scope": "mic"} → mic mute, muted stays false', async () => {
    const res = await postMute(JSON.stringify({ muted: true, scope: "mic" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ muted: false, muted_until: null, scope: "mic" });
    const health = await (await fetch(`http://localhost:${PORT}/health`, { headers: HEADERS })).json();
    expect(health.mute.muted).toBe(false);
    expect(health.mute.scope).toBe("mic");
  });

  test('{"scope": "tts"} without muted toggles tts', async () => {
    const first = await postMute(JSON.stringify({ scope: "tts" }));
    expect(first.status).toBe(200);
    expect((await first.json()).scope).toBe("tts");
    const second = await postMute(JSON.stringify({ scope: "tts" }));
    expect((await second.json()).muted).toBe(false);
  });

  test("invalid scope → 400, state untouched", async () => {
    writeMuteState({ muted: true, muted_until: null, scope: "all" });
    const res = await postMute(JSON.stringify({ muted: true, scope: "speaker" }));
    expect(res.status).toBe(400);
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: true, muted_until: null, scope: "all" });
  });

  test("mic mute refuses capture_reservation on /notify (400) and grant (409)", async () => {
    await postMute(JSON.stringify({ muted: true, scope: "mic" }));
    const notify = await fetch(`http://localhost:${PORT}/notify`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({
        message: "ask",
        voice_enabled: true,
        capture_reservation: {
          reservation_id: `t-${crypto.randomUUID()}`,
          owner_pid: process.pid,
          lease_ms: 5_000,
        },
      }),
    });
    expect(notify.status).toBe(400);
    const notifyBody = await notify.json();
    expect(notifyBody.message).toContain("microphone is muted");

    const grant = await fetch(`http://localhost:${PORT}/notify/capture-reservations/nope/grant`, {
      method: "POST",
      headers: HEADERS,
    });
    expect(grant.status).toBe(409);
    expect((await grant.json()).error).toBe("muted");
  });

  test("mic mute still accepts ordinary /notify (202)", async () => {
    await postMute(JSON.stringify({ muted: true, scope: "mic" }));
    const res = await fetch(`http://localhost:${PORT}/notify`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ message: "still spoken", voice_enabled: false }),
    });
    expect(res.status).toBe(202);
  });
});

describe("ATL-ECHO-SNOOZE-DASH-01 - POST /mute until (absolute)", () => {
  test("future until sets muted_until (default scope all)", async () => {
    const until = new Date(Date.now() + 90 * 60_000).toISOString();
    const res = await postMute(JSON.stringify({ muted: true, until }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ muted: true, muted_until: until, scope: "all" });
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: true, muted_until: until, scope: "all" });
  });

  test("until without muted, with scope tts", async () => {
    const until = new Date(Date.now() + 60_000 * 5).toISOString();
    const res = await postMute(JSON.stringify({ until, scope: "tts" }));
    expect(res.status).toBe(200);
    expect(readMuteState(MUTE_PATH)).toEqual({ muted: true, muted_until: until, scope: "tts" });
  });

  for (const [label, body] of [
    ["past until", { muted: true, until: new Date(Date.now() - 60_000).toISOString() }],
    ["garbage until", { muted: true, until: "15:30" }],
    ["numeric until", { muted: true, until: 1234 }],
    ["until + duration", { muted: true, until: new Date(Date.now() + 3600_000).toISOString(), duration_minutes: 30 }],
    ["until + muted:false", { muted: false, until: new Date(Date.now() + 3600_000).toISOString() }],
  ] as const) {
    test(`${label} → 400, state untouched`, async () => {
      writeMuteState({ muted: true, muted_until: null, scope: "mic" }, MUTE_PATH);
      const res = await postMute(JSON.stringify(body));
      expect(res.status).toBe(400);
      expect(readMuteState(MUTE_PATH)).toEqual({ muted: false, muted_until: null, scope: "mic" });
    });
  }

  test("/health reports mute_until_local", async () => {
    const until = new Date(Date.now() + 2 * 3600_000).toISOString();
    await postMute(JSON.stringify({ muted: true, until }));
    const h = await (await fetch(`http://localhost:${PORT}/health`)).json();
    expect(h.mute.muted_until).toBe(until);
    expect(h.mute_until_local).toMatch(/\d{1,2}:\d{2}\s?[AP]M/);
  });

  test("Wake now (muted:false) clears an absolute mute", async () => {
    await postMute(JSON.stringify({ muted: true, until: new Date(Date.now() + 3600_000).toISOString() }));
    const res = await postMute(JSON.stringify({ muted: false }));
    expect(await res.json()).toEqual({ muted: false, muted_until: null, scope: "all" });
  });
});

describe("ATL-ECHO-SNOOZE-DASH-01 - same-origin write guard + dashboard", () => {
  test("cross-origin browser POST /mute → 403, state untouched", async () => {
    const res = await fetch(`http://localhost:${PORT}/mute`, {
      method: "POST",
      headers: { ...HEADERS, Origin: "http://evil.example" },
      body: JSON.stringify({ muted: true }),
    });
    expect(res.status).toBe(403);
    expect(readMuteState(MUTE_PATH).muted).toBe(false);
  });

  test("cross-origin Referer on /mode and /replay → 403", async () => {
    for (const path of ["/mode", "/replay"]) {
      const res = await fetch(`http://localhost:${PORT}${path}`, {
        method: "POST",
        headers: { ...HEADERS, Referer: "http://localhost:9999/x" },
        body: "{}",
      });
      expect(res.status).toBe(403);
    }
  });

  test("same-origin POST /mute is allowed", async () => {
    const res = await fetch(`http://localhost:${PORT}/mute`, {
      method: "POST",
      headers: { ...HEADERS, Origin: `http://localhost:${PORT}` },
      body: JSON.stringify({ muted: true }),
    });
    expect(res.status).toBe(200);
  });

  test("no-Origin /notify still 202 (hosts unchanged)", async () => {
    const res = await fetch(`http://localhost:${PORT}/notify`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ message: "host line", voice_enabled: false }),
    });
    expect(res.status).toBe(202);
  });

  test("GET / serves the dashboard page; /dashboard/config is JSON", async () => {
    const page = await fetch(`http://localhost:${PORT}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    const html = await page.text();
    expect(html).toContain("Until a time");
    expect(html).toContain("For how long");
    expect(html).toContain("Resume now");
    const cfg = await fetch(`http://localhost:${PORT}/dashboard/config`);
    expect(cfg.status).toBe(200);
    expect(await cfg.json()).toHaveProperty("present");
  });

  test("dashboard GETs with a foreign Host header are 403 (DNS rebinding)", async () => {
    for (const path of ["/", "/dashboard/config"]) {
      const res = await fetch(`http://localhost:${PORT}${path}`, { headers: { Host: `evil.example:${PORT}` } });
      expect(res.status).toBe(403);
    }
  });
});
