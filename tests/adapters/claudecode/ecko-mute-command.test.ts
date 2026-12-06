import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const COMMANDS = "adapters/claudecode/commands";

describe("claude /ecko-mute command file", () => {
  test("sits beside /ecko-voice and drives cli/ecko mute", () => {
    expect(readdirSync(COMMANDS).sort()).toEqual(["ecko-mode.md", "ecko-mute.md", "ecko-voice.md"]);
    expect(existsSync(join(COMMANDS, "ecko-mute.md"))).toBe(true);
    const md = readFileSync(join(COMMANDS, "ecko-mute.md"), "utf8");
    expect(md).toContain('ARGS="$ARGUMENTS"');
    expect(md).toContain('[ -n "$ARGS" ] || ARGS=toggle');
    expect(md).not.toContain('ARGS="${1:-toggle}"');
    expect(md).toContain('bash "$CLI" mute "$ARGS"');
    expect(md).toContain("cli/ecko");
    expect(md).toContain("argument-hint: [on|off|toggle|status|duration]");
    expect(md).toContain("every session on this machine");
  });

  test("forwards a non-empty argument and defaults empty input to toggle", () => {
    const root = mkdtempSync(join(tmpdir(), "ecko-claude-mute-command-"));
    try {
      const repo = join(root, "repo");
      const source = join(repo, "adapters/claudecode/commands/ecko-mute.md");
      const commands = join(root, "home/.claude/commands");
      const cli = join(repo, "cli/ecko");
      const log = join(root, "args.log");
      mkdirSync(join(repo, "adapters/claudecode/commands"), { recursive: true });
      mkdirSync(commands, { recursive: true });
      mkdirSync(join(repo, "cli"), { recursive: true });
      const md = readFileSync(join(COMMANDS, "ecko-mute.md"), "utf8");
      writeFileSync(source, md);
      symlinkSync(source, join(commands, "ecko-mute.md"));
      writeFileSync(cli, `#!/bin/bash\nprintf '%s\\n' "$@" > ${JSON.stringify(log)}\n`, { mode: 0o755 });

      for (const [argument, expected] of [["status", "mute\nstatus\n"], ["", "mute\ntoggle\n"]]) {
        const rendered = md.replaceAll("$ARGUMENTS", argument);
        const block = rendered.match(/```bash\n([\s\S]*?)\n```/)?.[1];
        if (!block) throw new Error("missing bash block");
        const result = Bun.spawnSync(["/bin/bash", "-c", block], {
          env: { HOME: join(root, "home"), PATH: "/bin:/usr/bin" },
          stdout: "pipe",
          stderr: "pipe",
        });
        expect(result.exitCode, result.stderr.toString()).toBe(0);
        expect(readFileSync(log, "utf8")).toBe(expected);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
