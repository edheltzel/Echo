// Global on/off switches persisted beside mute.json, read on every accept:
//   banner   - post the daemon's macOS banner (default on)
//   feedback - play the slot sound before speaking in speech mode (default off)
// Reads are tolerant: a missing or malformed file means the default.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolveMuteStatePath, writeStateFile } from "./mute";
import { resolveEchoEnv } from "./env";

export interface Switch {
  readonly name: string;
  path(): string;
  read(path?: string): boolean;
  write(enabled: boolean, path?: string): void;
}

function createSwitch(name: string, envKey: string, fallback: boolean): Switch {
  const resolvePath = () => resolveEchoEnv(envKey) ?? join(dirname(resolveMuteStatePath()), `${name}.json`);
  return {
    name,
    path: resolvePath,
    read(path = resolvePath()) {
      try {
        const enabled = JSON.parse(readFileSync(path, "utf-8"))?.enabled;
        return typeof enabled === "boolean" ? enabled : fallback;
      } catch {
        return fallback;
      }
    },
    write(enabled, path = resolvePath()) {
      writeStateFile(path, { enabled });
    },
  };
}

export const bannerSwitch = createSwitch("banner", "ECHO_BANNER_STATE_PATH", true);
export const feedbackSwitch = createSwitch("feedback", "ECHO_FEEDBACK_STATE_PATH", false);
