// A timed mute (snooze) remembers the indefinite mute it replaced and returns
// to it at the deadline, so a snooze never lifts a standing mic or speaker mute.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMicMuted, isTtsMuted, readMuteState, setMuteState, setMuteUntil } from "../../core/mute.ts";

let dir = "";
let path = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mute-resume-"));
  path = join(dir, "mute.json");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function expireNow(): void {
  const stored = JSON.parse(readFileSync(path, "utf-8"));
  stored.muted_until = new Date(Date.now() - 1000).toISOString();
  writeFileSync(path, JSON.stringify(stored));
}

describe("snooze over a standing mute", () => {
  test("a mic mute survives a 30-minute snooze", () => {
    setMuteState(true, undefined, path, "mic");
    const snoozed = setMuteState(true, 30, path, "all");
    expect(snoozed.scope).toBe("all");
    expect(snoozed.resume).toBe("mic");
    expireNow();
    expect(readMuteState(path)).toEqual({ muted: false, muted_until: null, scope: "mic" });
    expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ muted: false, muted_until: null, scope: "mic" });
  });

  test("a speaker mute survives an until-time snooze", () => {
    setMuteState(true, undefined, path, "tts");
    const snoozed = setMuteUntil(new Date(Date.now() + 60_000).toISOString(), path, "all");
    expect(snoozed.resume).toBe("tts");
    expireNow();
    expect(readMuteState(path)).toEqual({ muted: true, muted_until: null, scope: "tts" });
  });

  test("snoozing again keeps the original standing mute, not the first snooze", () => {
    setMuteState(true, undefined, path, "mic");
    setMuteState(true, 30, path, "all");
    const again = setMuteState(true, 60, path, "all");
    expect(again.resume).toBe("mic");
  });

  test("a speaker snooze keeps a standing mic mute in force until it ends", () => {
    setMuteState(true, undefined, path, "mic");
    const snoozed = setMuteState(true, 30, path, "tts");
    expect(isMicMuted(snoozed)).toBe(true);
    expect(isTtsMuted(snoozed)).toBe(true);
    expect(isMicMuted(readMuteState(path))).toBe(true);
    expireNow();
    expect(readMuteState(path)).toEqual({ muted: false, muted_until: null, scope: "mic" });
  });

  test("a mic snooze keeps a standing speaker mute in force until it ends", () => {
    setMuteState(true, undefined, path, "tts");
    const snoozed = setMuteUntil(new Date(Date.now() + 60_000).toISOString(), path, "mic");
    expect(isTtsMuted(snoozed)).toBe(true);
    expect(isMicMuted(snoozed)).toBe(true);
    expireNow();
    expect(readMuteState(path)).toEqual({ muted: true, muted_until: null, scope: "tts" });
  });

  test("re-scoping the running snooze to the speaker frees the microphone it was holding", () => {
    setMuteState(true, undefined, path, "mic");
    const snoozed = setMuteState(true, 30, path, "tts");
    const rescoped = setMuteUntil(snoozed.muted_until!, path, "tts");
    expect(rescoped).toEqual({ muted: true, muted_until: snoozed.muted_until, scope: "tts" });
    expect(isMicMuted(readMuteState(path))).toBe(false);
  });

  test("re-scoping the running snooze to everything keeps the standing mute to return to", () => {
    setMuteState(true, undefined, path, "mic");
    const snoozed = setMuteState(true, 30, path, "tts");
    expect(setMuteUntil(snoozed.muted_until!, path, "all").resume).toBe("mic");
  });

  test("a speaker snooze over a standing full mute returns to the full mute", () => {
    setMuteState(true, undefined, path, "all");
    setMuteState(true, 30, path, "tts");
    expect(isMicMuted(readMuteState(path))).toBe(true);
    expireNow();
    expect(readMuteState(path)).toEqual({ muted: true, muted_until: null, scope: "all" });
  });

  test("a snooze from unmuted has no resume and ends unmuted", () => {
    const snoozed = setMuteState(true, 30, path, "all");
    expect("resume" in snoozed).toBe(false);
    expireNow();
    expect(readMuteState(path)).toEqual({ muted: false, muted_until: null, scope: "all" });
  });

  test("an explicit unmute clears the standing mute too", () => {
    setMuteState(true, undefined, path, "mic");
    setMuteState(true, 30, path, "all");
    expect(setMuteState(false, undefined, path)).toEqual({ muted: false, muted_until: null, scope: "all" });
  });

  test("an indefinite mute never carries a resume", () => {
    setMuteState(true, undefined, path, "mic");
    expect("resume" in setMuteState(true, undefined, path, "all")).toBe(false);
  });

  test("a failed state write leaves no temp file behind", () => {
    mkdirSync(path);
    expect(() => setMuteState(true, undefined, path, "all")).toThrow();
    expect(readdirSync(dir)).toEqual(["mute.json"]);
  });

  test("a garbage resume value is ignored", () => {
    writeFileSync(path, JSON.stringify({ muted: true, muted_until: new Date(Date.now() - 1000).toISOString(), scope: "all", resume: "everything" }));
    expect(readMuteState(path)).toEqual({ muted: false, muted_until: null, scope: "all" });
  });
});
