import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

const SKILL = "adapters/codex/skills/ecko-mute/SKILL.md";

describe("codex /ecko-mute skill", () => {
  test("drives bash cli/ecko mute and never Bun or POST /mute", () => {
    expect(existsSync(SKILL)).toBe(true);
    const md = readFileSync(SKILL, "utf8");
    expect(md).toContain('bash "$CLI" mute "$ARGS"');
    expect(md).not.toContain("Bun.spawn");
    expect(md).not.toMatch(/POST\s+\/mute/);
    expect(md).not.toMatch(/curl[^\n]*\/mute/);
  });
});
