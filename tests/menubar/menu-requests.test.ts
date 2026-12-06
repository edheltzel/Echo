// Every request the menu bar emits is one the daemon accepts, and the
// following /health reads back as the menu state that request describes.
// Runs on the ephemeral PORT=0 singleton with its own scratch state files,
// never the operator's daemon.
process.env.PORT = "0";

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TMP = mkdtempSync(join(tmpdir(), "menu-requests-"));
process.env.ECKO_MUTE_STATE_PATH = join(TMP, "mute.json");
process.env.ECKO_MODE_STATE_PATH = join(TMP, "mode.json");
process.env.ECKO_AUDIO_CACHE_DIR ??= join(TMP, "audio-cache");
process.env.ECKO_TTS_CACHE_DIR ??= join(TMP, "tts-cache");
process.env.ECKO_CAPTURE_STATE_PATH = join(TMP, "capture.json");

const { server } = await import("../../core/server.ts");
const PORT = server.port;

const FIXTURES = join(import.meta.dir, "../../menubar/Tests/EckoMenuCoreTests/Fixtures");

afterAll(() => {
  rmSync(TMP, { recursive: true, force: true });
});

interface Mute { muted: boolean; scope: string; muted_until: string | null; resume?: string }
interface HealthBody {
  mode: string;
  mute: Mute;
  banner?: { enabled: boolean };
  feedback?: { enabled: boolean };
  mute_until_local: string | null;
}

let bucket = 0;

function post(path: string, body: string): Promise<Response> {
  return fetch(`http://localhost:${PORT}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": `menu-requests-${bucket}` },
    body,
  });
}

async function health(): Promise<HealthBody> {
  const res = await fetch(`http://localhost:${PORT}/health`);
  expect(res.status).toBe(200);
  return (await res.json()) as HealthBody;
}

async function reset(): Promise<void> {
  bucket++;
  expect((await post("/mute", JSON.stringify({ muted: false }))).status).toBe(200);
  expect((await post("/mode", JSON.stringify({ mode: "speech" }))).status).toBe(200);
  expect((await post("/banner", JSON.stringify({ enabled: true }))).status).toBe(200);
  expect((await post("/feedback", JSON.stringify({ enabled: false }))).status).toBe(200);
}

function requestsFor(name: string, fixture: HealthBody): { path: string; body: Record<string, unknown>; check: (after: HealthBody) => void }[] {
  const micClosed = fixture.mute.scope === "mic" || (fixture.mute.muted && fixture.mute.scope === "all");
  const speakerMuted = fixture.mute.muted && (fixture.mute.scope === "tts" || fixture.mute.scope === "all");
  const snoozed = fixture.mute.muted_until !== null;
  const audioOn = fixture.mode !== "silent";
  const feedbackOn = fixture.mode === "sounds" || (fixture.mode === "speech" && fixture.feedback?.enabled === true);
  const speechOn = fixture.mode !== "sounds";
  const until = new Date(Date.now() + 30 * 60_000).toISOString();
  const out: { path: string; body: Record<string, unknown>; check: (after: HealthBody) => void }[] = [
    {
      path: "/banner",
      body: { enabled: fixture.banner?.enabled === false },
      check: (after) => expect(after.banner).toEqual({ enabled: fixture.banner?.enabled === false }),
    },
  ];
  if (audioOn && feedbackOn) {
    out.push({
      path: "/mode",
      body: { mode: speechOn ? "sounds" : "speech" },
      check: (after) => expect(after.mode).toBe(speechOn ? "sounds" : "speech"),
    });
  }
  if (audioOn && !feedbackOn) {
    out.push(
      { path: "/feedback", body: { enabled: true }, check: (after) => expect(after.feedback).toEqual({ enabled: true }) },
      { path: "/mode", body: { mode: "speech" }, check: (after) => expect(after.mode).toBe("speech") },
    );
  }
  if (!audioOn) {
    out.push({ path: "/mode", body: { mode: "speech" }, check: (after) => expect(after.mode).toBe("speech") });
  } else {
    out.push({ path: "/mode", body: { mode: "silent" }, check: (after) => expect(after.mode).toBe("silent") });
  }
  if (micClosed && speakerMuted) {
    const body: Record<string, unknown> = { muted: true, scope: "tts" };
    if (fixture.mute.muted_until) body.until = until;
    out.push({ path: "/mute", body, check: (after) => expect(after.mute.scope).toBe("tts") });
  } else if (micClosed) {
    out.push({ path: "/mute", body: { muted: false }, check: (after) => expect(after.mute).toMatchObject({ muted: false, scope: "all" }) });
  } else {
    const body: Record<string, unknown> = { muted: true, scope: speakerMuted ? "all" : "mic" };
    if (speakerMuted && fixture.mute.muted_until) body.until = until;
    out.push({
      path: "/mute",
      body,
      check: (after) => expect(after.mute.scope).toBe(speakerMuted ? "all" : "mic"),
    });
  }
  if (snoozed && fixture.mute.resume) {
    out.push({
      path: "/mute",
      body: { muted: true, scope: fixture.mute.resume },
      check: (after) => expect(after.mute).toMatchObject({ scope: fixture.mute.resume, muted_until: null }),
    });
  } else if (snoozed) {
    out.push({ path: "/mute", body: { muted: false }, check: (after) => expect(after.mute.muted_until).toBeNull() });
  } else {
    out.push({
      path: "/mute",
      body: { muted: true, scope: "all", duration_minutes: 30 },
      check: (after) => {
        expect(after.mute).toMatchObject({ muted: true, scope: "all" });
        expect(after.mute.muted_until).not.toBeNull();
        expect(after.mute_until_local).not.toBeNull();
      },
    });
  }
  expect(out.length).toBeGreaterThan(0);
  void name;
  return out;
}

describe("menu requests against the daemon", () => {
  const fixtures = readdirSync(FIXTURES).filter((name) => name.endsWith(".json")).sort();

  test("fixtures were captured", () => {
    expect(fixtures).toContain("baseline.json");
    expect(fixtures).toContain("snooze-over-mic.json");
    expect(fixtures.length).toBeGreaterThanOrEqual(14);
  });

  for (const file of fixtures) {
    test(`${file}: each menu action is accepted and reads back`, async () => {
      const fixture = JSON.parse(readFileSync(join(FIXTURES, file), "utf8")) as HealthBody;
      for (const request of requestsFor(file, fixture)) {
        await reset();
        const res = await post(request.path, JSON.stringify(request.body));
        expect(res.status).toBe(200);
        request.check(await health());
      }
    });
  }

  test("panel-only requests are accepted and read back", async () => {
    for (const mode of ["speech", "sounds", "silent"]) {
      await reset();
      expect((await post("/mode", JSON.stringify({ mode }))).status).toBe(200);
      expect((await health()).mode).toBe(mode);
    }

    await reset();
    const morning = new Date();
    morning.setDate(morning.getDate() + 1);
    morning.setHours(9, 0, 0, 0);
    const until = morning.toISOString().replace(/\.\d{3}Z$/, "Z");
    expect((await post("/mute", JSON.stringify({ muted: true, scope: "all", until }))).status).toBe(200);
    const snoozed = await health();
    expect(snoozed.mute).toMatchObject({ muted: true, scope: "all" });
    expect(Date.parse(snoozed.mute.muted_until ?? "")).toBe(morning.getTime());

    await reset();
    expect((await post("/mute", JSON.stringify({ muted: true, scope: "all" }))).status).toBe(200);
    expect((await health()).mute).toMatchObject({ muted: true, scope: "all", muted_until: null });
    expect((await post("/mute", JSON.stringify({ muted: false }))).status).toBe(200);
    expect((await health()).mute.muted).toBe(false);

    await reset();
    const replay = await post("/replay", JSON.stringify({ n: 3 }));
    expect([200, 202]).toContain(replay.status);
    expect((await replay.json()).n).toBe(3);
  });

  test("a 500 never happens for a menu body, and a bad body is a 400 that changes nothing", async () => {
    await reset();
    const before = await health();
    expect((await post("/mode", JSON.stringify({ mode: "whisper" }))).status).toBe(400);
    expect((await post("/banner", JSON.stringify({ enabled: "no" }))).status).toBe(400);
    expect((await post("/mute", "{nope")).status).toBe(400);
    expect(await health()).toMatchObject({ mode: before.mode, mute: before.mute, banner: before.banner });
  });
});
